//! ChiaHub's writers: each record goes out as a spend-to-self carrying
//! `[hint, ciphertext]` memos. It began as C1 Slice 4, the room-key-sealed v1
//! presence record, whose writer is gone (stage 4 design §13 row 12): this
//! node writes nothing under a room key. What it writes is its listing under
//! its contact key, its knocks and, where turned on, its beacon.
//!
//! Two keys, two roles (this is the whole design):
//!   - the IROH secret key SIGNS the record (identity + authorship — a
//!     resolver dials the `node_id` inside it), via the shipped `chia_lane` crypto;
//!   - a CHIA BLS secret key signs the spend that carries the sealed record
//!     as memos. It is a burner key of the record's own, which the lobby dish
//!     gives one mojo in the same bundle (`claim_write`), and never the SSF
//!     wallet's key (stage 4 design §13 row 12).
//!
//! The lobby dish pays the farmers, for every write alike: since December 2026
//! they leave out of their blocks what pays under 4 mojos for each unit of
//! its cost. The mojo stays with the burner key. Every SDK call was checked
//! against the crates' own source (audit surfaces B/C/D).
//! Behind the `chia-publish` feature; runtime-gated by the SSF wallet switch at the
//! caller (chia_wallet_switch.rs: the Bank's TURN ON, or `SSF_CHIA_LANE=1`).
//!
//! N8 (#231): nothing is published under a room's key, public space or not.
//! The page's Chia Mesh switch, which armed a private room's v1 record on a
//! test network, is gone with that record's writer.
#![cfg(feature = "chia-publish")]

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use chia_bls::{aggregate, sign, PublicKey, SecretKey, Signature};
use chia_protocol::{Bytes, Bytes32, Coin, CoinSpend, SpendBundle};
use chia_traits::Streamable;
use chia_puzzle_types::standard::StandardArgs;
use chia_puzzle_types::DeriveSynthetic;
use crate::chia_chain::{ChainAccess, ChainError};
use chia_sdk_driver::{SpendContext, StandardLayer};
use chia_sdk_signer::{AggSigConstants, RequiredSignature};
use chia_sdk_types::Conditions;
use clvmr::Allocator;
use serde::{Deserialize, Serialize};

use crate::chia_contact::InboundVerified;
use crate::chia_knock::{KnockBook, KnockRequest, SentKnock};
use crate::chia_resolve::{LeaseWord, WriteCoins};
use crate::chia_lane::{self, AddrEntry, BeaconV2, KnockV2, PresenceV2, ERA_BLOCKS, ERA_SECS, KIND_KNOCK, KIND_PRESENCE};
use crate::chia_rooms::ChiaRoomCap;

/// What a spend of [`build_publish_bundle`]'s pays the farmers: as much as
/// one the lobby dish pays for, which costs them more
/// (`chia_faucet::FEE_MOJOS`).
const PUBLISH_FEE: u64 = crate::chia_faucet::FEE_MOJOS;

/// The standard puzzle hash our coins are locked to (from the synthetic key).
pub fn our_puzzle_hash(chia_sk: &SecretKey) -> Bytes32 {
    let synthetic_pk: PublicKey = chia_sk.public_key().derive_synthetic();
    StandardArgs::curry_tree_hash(synthetic_pk).into()
}

/// A spend pushed a moment ago may not show on the chain yet (its coins still
/// unspent, the mempool item not indexed): parked coins younger than this are
/// not asked about. Testnet11 confirms in about a block (18.75 s).
pub const RECONCILE_GRACE: Duration = Duration::from_secs(20);

/// Pages of `get_coin_records_by_names` a reconciliation follows (one HTTPS
/// call each). Parked coins number a handful; a listing still cut short after
/// this many pages is treated as INCOMPLETE and settles nothing it left out.
pub const MAX_RECONCILE_PAGES: usize = 8;

/// 🔒 Wallet spend lease (#245 review). Every spend from OUR wallet — the
/// heartbeat's writers, the
/// craps fairness hook's commit and reveal (`chia_craps_fair`), the faucet
/// dish's GIVE (`chia_faucet`) — selects its coins, builds and pushes while
/// holding `gate`, and parks the coin ids it consumes in `pending` BEFORE the
/// push leaves (see [`push_parked`]). Until a pushed spend confirms, the chain
/// still lists its coins as unspent, so a second spend started in that window
/// would pick the same coin and die in the mempool as a double-spend; with the
/// lease it skips them. (The heartbeat's one-publish-per-tick rule serialized
/// its own publishes; this covers every writer.)
///
/// Parked before, not after, the push (#245 review, round 9): a push that
/// fails on the TRANSPORT (a timeout above all) is indeterminate — the chain
/// may hold the bundle — and a coin parked only on success would be free for
/// the next writer to select while its spend sits in the mempool. So the
/// inputs are parked first; an explicit REJECTION from the chain (it holds
/// nothing of the spend) hands them back at once, a transport error leaves
/// them parked for the reconciliation below to settle.
///
/// A parked coin is released by what the chain and the mempool say, not by a
/// timer (#245 review, round 7: a spend can wait in the mempool for longer
/// than any fixed window). [`WalletLease::reconcile`], run by every
/// writer under the lease before it selects and by the dish's status read,
/// releases a coin whose spend CONFIRMED (the chain lists it spent: it is
/// gone) or was DROPPED (still unspent on chain, and no longer in the mempool
/// or past the block its bundle ends at, [`ran_out`]: it is free again), and
/// keeps one whose spend still waits in the mempool, however long that
/// takes. A coin the listing does not mention at all is
/// released only when that listing is complete AND judged at a height the
/// coin was already seen confirmed at (#271 review, round 17): two peers
/// still syncing, standing below the coin's creation, know nothing of it,
/// and their silence must not free a coin whose spend may be live on the
/// chain ahead of them. So every parking records where its coins were seen
/// ([`ParkedInput`]).
///
/// Coins are parked PER SPEND (#245 review, round 11): a spend bundle is
/// atomic — the chain confirms every one of its inputs or none, the mempool
/// holds all of them or none — so reconciliation asks the mempool ONCE per
/// spend, not once per coin. A GIVE paid from a wallet dusted into hundreds
/// of coins is then one lookup under the lease, not hundreds in a row.
///
/// The faucet dish's TAKE is the one spend INTO our wallet: it runs under
/// `gate` too (its "is my wallet empty" courtesy check, coin pick and push are
/// one critical section) and records in `incoming` the faucet coin its claim
/// spent. Until that claim confirms the chain still shows the wallet empty, so
/// without the marker a second TAKE in that window would pass the courtesy
/// check and draw another mojo from another ready coin (#245 review, round 3).
/// The gift reads as landing exactly while that coin is parked: confirmed, it
/// is in the wallet and the owned-coins check takes over; dropped, the wallet
/// is still empty and the dish may be asked again.
///
/// The parking OUTLIVES the process (#245 review, round 17): every change is
/// written to `wallet_lease.json` beside the wallet's identity, and the next run
/// takes it back before any writer selects a coin ([`WalletLease::restore`]).
/// A spend can sit in the mempool across a restart while the chain
/// still lists its inputs unspent and the wallet empty; a lease that started
/// empty would let a writer reselect those inputs, or a second TAKE draw
/// another mojo while the first claim is still live. Restored spends are
/// reconciled like any other, after a fresh grace.
///
/// The file is AUTHORITATIVE, so the lease fails closed around it (#245
/// review, round 19): a lease file that exists but cannot be read SEALS the
/// lease (no spend leaves until the file is fixed or removed and the node
/// restarted, since the spends it described may still be live), and a
/// parking that cannot be written is taken back and its spend is not sent,
/// since a restart would forget it. The file is only ever over-parked, never
/// under: a release that fails to save is logged and the next change saves
/// it, and a restored coin the chain has long settled is released by the
/// first reconciliation.
///
/// Every parking records WHO PAYS for its spend (stage 4 design §4.4): its
/// [`Payer`], kept beside the spend's bundle and written with it. The wait
/// the lease imposes exists so that one payer never has two records for one
/// era in flight, and that reason holds per payer, not across them:
/// [`WalletLease::outgoing_pending_for`] asks it of one payer's spends, and
/// every caller in this build asks it that way: a burner writer of its own
/// burner key (design §13, PRs 9 and 10), the lobby dish of the SSF wallet's
/// ([`wallet_spending`]).
pub struct WalletLease {
    gate: tokio::sync::Mutex<()>,
    /// The coins of this wallet that lie in offers of its own (chia_offer.rs),
    /// and until when, unix seconds: whoever takes the offer spends them, so
    /// nothing else here may ([`WalletLease::is_on_offer`]). The offers' own
    /// file keeps them across a restart.
    on_offer: std::sync::Mutex<HashMap<Bytes32, u64>>,
    pending: std::sync::Mutex<HashMap<Bytes32, Parked>>,
    /// The spend bundle each parked spend pushed, and who pays for it, by
    /// spend number: what the liveness question hands the peers again
    /// (`ChainAccess::spend_live`), since the peer protocol has no mempool
    /// query (plan §14 (6)). Attached in the same write as the parking
    /// ([`WalletLease::park_with_bundle_as`]).
    bundles: std::sync::Mutex<HashMap<u64, Pushed>>,
    incoming: std::sync::Mutex<Option<Bytes32>>,
    /// The money address's payer, as [`WalletLease::restore`] was told: whose
    /// a parking with no payer recorded is (stage 4 design §4.4). `None` until
    /// a restore names it; such a parking then counts for every payer.
    money: std::sync::Mutex<Option<Payer>>,
    /// Spend numbers handed out so far (see [`Parking`]).
    spends: std::sync::atomic::AtomicU64,
    /// The last spend a reconciliation asked the mempool about: the next pass
    /// starts its probe window after it (see [`mempool_probes`]).
    probe_cursor: std::sync::atomic::AtomicU64,
    /// Where the parking is written after every change, once
    /// [`WalletLease::restore`] named the file (none: in memory only, as in
    /// tests). Held across a snapshot and its write, so the file always holds
    /// the latest parking.
    store: std::sync::Mutex<Option<std::path::PathBuf>>,
    /// Why no spend may leave: the previous run's lease file exists but could
    /// not be read (see [`WalletLease::restore`]). Nothing parks, and nothing
    /// is written over the file.
    sealed: std::sync::Mutex<Option<String>>,
    /// Why a reconciliation released each coin (#231 P6b, #272 review round
    /// 2): the knock and beacon verdicts ask ([`WalletLease::lease_word`]),
    /// since an unspent input is dead only on the word that the peers refused
    /// its spend. This run's memory only — the file carries the parking, not
    /// the verdicts — and bounded ([`MAX_RELEASES_REMEMBERED`]).
    released: std::sync::Mutex<HashMap<Bytes32, LeaseWord>>,
    /// Spends released as SPENT that the chain has not yet settled
    /// [`crate::chia_knock::SETTLED_DEPTH`] deep (#272 review round 10), by
    /// spend number: their inputs, the height the chain listed them spent at,
    /// and the bundle. A reorganization can drop the block that confirmed a
    /// spend; its inputs then read unspent again and a knock or beacon it
    /// carried returns to PENDING — with the bundle forgotten at the release,
    /// nothing could push the spend again, the writer waited on it for the
    /// rest of the era, and a writer selecting the freed coin raced the spend
    /// the mempool took back. So a spend released as spent is SETTLING: not
    /// parked (its coins are spent, the wallet's next coin is the one it
    /// created), but kept with its bundle in the lease file, its coins never
    /// selected ([`WalletLease::is_taken`]), until a listing finds its inputs
    /// spent SETTLED_DEPTH deep at the listing's own judged height — and
    /// parked AGAIN, under its own number and bundle, the moment a listing
    /// judged at or past the spent height lists an input unspent, so the
    /// liveness probe pushes the spend again ([`mempool_probes`]) and the
    /// chain or the mempool settles it anew ([`settling_step`]). Bounded
    /// ([`MAX_SETTLING`]).
    settling: std::sync::Mutex<BTreeMap<u64, Settling>>,
    /// T4's memory (stage 4 design §4.3), by payer: the wait drawn for a
    /// payer that found another payer's spend landed ([`SpacedUntil`],
    /// [`WalletLease::spacing`]). This run's memory only: the file carries
    /// the settling spends, from which a restart draws again, so the fewest
    /// blocks hold across one and only the draw is new. Bounded
    /// ([`MAX_SPACED`]).
    spacing: std::sync::Mutex<HashMap<(Bytes32, bool), SpacedUntil>>,
    /// The lease's records of its own spends at its burners' addresses
    /// (stage 4 design §10): what tells a spend of ours from one by another
    /// copy of this station ([`OwnSpends`]). Written with the parking, in the
    /// same save.
    own: std::sync::Mutex<OwnSpends>,
    /// The spends parked as LIST ME's ([`Resend::WhileListed`]: a listing's
    /// write or a knock's), by spend number. A spend keeps its number from
    /// its parking through settling and back, so the mark needs no place in
    /// those records: it is asked of the number wherever the bundle would go
    /// to the peers again ([`WalletLease::sends_again`]). Saved with the
    /// parking, in the same write, for the spends the file still holds.
    /// Every spend of a file that keeps no marks, an older build's, is
    /// here too ([`WalletLease::load`]): what it was is not on record.
    listed: std::sync::Mutex<BTreeSet<u64>>,
    /// The node's LIST ME switch, asked at each reconciliation
    /// ([`WalletLease::ask_list_me`]): whether it is on now. `None` until
    /// the node names it, and a lease not told sends no bundle of LIST ME's
    /// again, as one whose switch is off.
    list_me: std::sync::Mutex<Option<ListMeAsk>>,
}

/// How the lease asks the node's LIST ME switch whether it is on
/// ([`WalletLease::ask_list_me`]).
type ListMeAsk = Box<dyn Fn() -> bool + Send + Sync>;

/// When a parked spend's saved bundle may go to the peers again, as the
/// liveness question of a reconciliation hands it to them
/// ([`mempool_probes`]) and as a spend parked again after its block went.
///
/// A bundle handed to the peers again is a broadcast: if every mempool had
/// dropped it, that is what puts the write back on its way. So a write the
/// player's LIST ME allowed (stage 4 design §4.5 (6)) is sent again only
/// while LIST ME is still on. Turned off, the spend stays parked with its
/// bundle and its coins stay reserved; the chain's own word still settles
/// it (a coin of its spent or gone), and the question is asked again once
/// LIST ME is back on.
///
/// The cost, taken knowingly: a write the mempools dropped, whose LIST ME
/// was then turned off, stays parked until the chain settles it, its bundle
/// runs out ([`ran_out`]) or LIST ME is turned on again, since before its end
/// only the peers can say it is dead and asking them sends it. Its payer
/// writes nothing meanwhile, which for a listing's key or a knock's is what
/// off means.
///
/// A spend an older build parked carries no word of which it was: that
/// build kept no marks, and on a test network it wrote the listing and the
/// knocks whatever the player said. So every spend of a lease file with no
/// marks in it is held as LIST ME's ([`WalletLease::load`]), a beacon's or
/// a dish's among them: none of them can be told from a listing's, and one
/// held back wrongly costs only the wait above, where one sent wrongly is a
/// write the player stopped.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Resend {
    /// Whatever LIST ME says: the beacon's writes (their own switch,
    /// chia_beacon_switch.rs), the dish's and every other spend.
    Always,
    /// Only while LIST ME is on: the listing's writes and the knocks'.
    WhileListed,
}

/// Coins the lease remembers its own spends consumed at most
/// ([`WalletLease`]'s `own`); past it the oldest is forgotten. The records
/// take every burner's coins, not the listing's alone: in an era, one coin
/// for each gift the fuse allows (`claim_write::MAX_GIFTS_PER_ERA`: one a
/// write, whoever writes, though one built again after it ran out or lost its
/// dish coin adds another), and the coins
/// adopted at a look ([`WalletLease::foreign_spends`]), which only another
/// copy's spends add to. They are asked about the listing key of the era
/// being written and about the listing mark still judged, this era's or
/// the last one's, so what a station's own writes push out is of eras
/// before those. Were a coin of this era's pushed out all the same, the
/// next look would tell of it as another copy's.
pub const MAX_OWN_SPENDS: usize = 256;

/// The lease's records of its own spends (stage 4 design §10, "the new
/// verdict tells ours from foreign by the lease's records"): every coin a
/// spend it parked consumed at its payer's own address, for a payer that is
/// not the money address's. Those are a burner's coins: the gift g each
/// write spends (and, of a version up to v0.56.0, the coin a rewrite spent
/// back to its key), not the dish coin the write claims, which sits at the
/// dish's address and is anyone's to claim. A coin spent at the listing's
/// key that these records
/// do not hold was spent by another holder of the key: another copy of this
/// station, from a cloned folder or the same words.
///
/// Kept in the lease file beside the parking and saved with it, in the same
/// write, so a spend that left is never missing here. A file an older build
/// wrote holds none of it; what its saved bundles spent is taken as recorded
/// ([`WalletLease::load`]) and the rest is adopted at the first look
/// ([`WalletLease::foreign_spends`]). Bounded ([`MAX_OWN_SPENDS`]).
#[derive(Clone, Default, PartialEq, Eq)]
struct OwnSpends {
    /// Whether a listing's write has compared its key's spent coins with
    /// these records yet. Until one has, the records may be short of what
    /// this station spent before they were kept (an older build's spends, a
    /// lease file removed), so the first look adopts every spent coin it
    /// finds and tells of none. Set back when the two hours of a pause for
    /// another copy of this station end ([`WalletLease::watch_afresh`]), so
    /// that what that copy spent during them is adopted too.
    watching: bool,
    /// The coins, oldest first, each with whether it is known to have been
    /// spent by exactly one spend of ours: `false` for a coin a second spend
    /// of ours parked too (a write built again from the coin of one the
    /// peers dropped), one taken from a saved bundle at a restart, or one
    /// adopted. Only a coin that reads `true` can have been lost to another
    /// copy when it is spent and the one write that spent it is not there
    /// ([`WalletLease::spent_once`]).
    coins: VecDeque<(Bytes32, bool)>,
}

/// What [`OwnSpends::note`] changed, for [`OwnSpends::take_back`].
enum Noted {
    /// The coin was held, with this flag.
    Held(bool),
    /// The coin was new, and pushed out this one, the oldest, if the records
    /// were full.
    New(Option<(Bytes32, bool)>),
}

/// The count and the watch, and no coin: a coin id of a burner's goes in no
/// line, a debug one included.
impl std::fmt::Debug for OwnSpends {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OwnSpends").field("watching", &self.watching).field("coins", &self.coins.len()).finish()
    }
}

impl OwnSpends {
    fn at(&self, coin: &Bytes32) -> Option<usize> {
        self.coins.iter().position(|(known, _)| known == coin)
    }

    /// Record `coin`, `once` as [`OwnSpends`]'s `coins` tells it, and return
    /// what that changed. A coin already held is no longer one spend's
    /// alone, whatever `once` says.
    fn note(&mut self, coin: Bytes32, once: bool) -> Noted {
        if let Some(at) = self.at(&coin) {
            return Noted::Held(std::mem::replace(&mut self.coins[at].1, false));
        }
        let pushed_out = if self.coins.len() >= MAX_OWN_SPENDS { self.coins.pop_front() } else { None };
        self.coins.push_back((coin, once));
        Noted::New(pushed_out)
    }

    /// Take back what [`OwnSpends::note`] did to `coin`, given what it
    /// returned: the parking it belonged to was not saved, so its spend never
    /// left. Several are taken back newest first, which leaves the records
    /// as they were, the oldest ones a full record pushed out included.
    fn take_back(&mut self, coin: &Bytes32, noted: Noted) {
        let Some(at) = self.at(coin) else { return };
        match noted {
            Noted::Held(once) => self.coins[at].1 = once,
            Noted::New(pushed_out) => {
                self.coins.remove(at);
                if let Some(oldest) = pushed_out {
                    self.coins.push_front(oldest);
                }
            }
        }
    }
}

/// The coins `bundle` spends at its payer's own address
/// ([`OwnSpends`]): none for the money address's payer, `money`, whose
/// coins no burner's key can spend and whose spends the records leave out.
fn own_inputs(bundle: &SpendBundle, payer: Payer, money: Option<Payer>) -> Vec<Bytes32> {
    if money == Some(payer) {
        return Vec::new();
    }
    bundle.coin_spends.iter().filter(|cs| cs.coin.puzzle_hash == payer.0).map(|cs| cs.coin.coin_id()).collect()
}

/// A spend released as spent, kept until the chain settles it (see
/// [`WalletLease`]'s `settling`).
#[derive(Clone, Debug, PartialEq, Eq)]
struct Settling {
    coins: Vec<ParkedInput>,
    /// The height the chain listed its inputs spent at (the latest, when they
    /// differ) as of the LAST listing: a listing that names another height
    /// moves it, and the depth is measured from there (round 11).
    spent_at: u32,
    bundle: SpendBundle,
    /// Who pays for the spend, as it was parked ([`Pushed`]): it goes back
    /// into the parking with the bundle should the block go.
    payer: Option<Payer>,
}

/// Who pays for a spend the lease parks (stage 4 design §4.4): the puzzle
/// hash of the key that signs the spend and pays for it, the address that
/// key's coins are locked to ([`our_puzzle_hash`]). It is the key whose next
/// write must wait for this spend, not the address of an input: a TAKE's
/// input is the dish's coin and its payer the money address it pays into
/// (`chia_faucet`'s claim), and a burner's write spends a dish coin and the
/// gift g with the burner as its payer ([`Payer::of_burner`]).
///
/// Outside this module a `Payer` comes from a key alone ([`Payer::of`] for
/// a wallet key, [`Payer::of_burner`] for a burner's):
/// there is no `Default`, no `From<Bytes32>` and no public constructor from
/// bytes, so a coin id or a hint, `Bytes32`s both, can never be passed as a
/// payer by mistake. The lease builds one from the hex its own file holds. It
/// holds a puzzle hash only, which is public, and its `Debug` shows that hash
/// and nothing else.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Payer(Bytes32);

impl Payer {
    /// The payer `key` is: the standard puzzle hash of its synthetic key.
    pub fn of(key: &SecretKey) -> Payer {
        Payer(our_puzzle_hash(key))
    }

    /// The payer a burner is: its puzzle hash, the address its 1-mojo coin
    /// sits at, so its writes wait on its own spends alone (stage 4 design
    /// §4.4). It lives here, not in `chia_burner`, whose pin scan lists every
    /// line there that builds a key or reads its secret; this one asks the
    /// key for its public puzzle hash alone, so that list stays as it is.
    pub fn of_burner(key: &crate::chia_burner::BurnerKey) -> Payer {
        Payer(key.puzzle_hash())
    }

    /// The puzzle hash, hex, as the lease file writes it and the marks file
    /// it: the presence mark, the beacon mark and a knock entry name their
    /// write's payer by this text (stage 4 design §4.4); the hint rule (§8.3,
    /// PR 10) compares the presence mark's as text. Read-only on purpose: no mark parses
    /// it back into a `Payer`, since outside this module that would be a new
    /// constructor from bytes.
    pub fn hex(&self) -> String {
        hex::encode(self.0)
    }
}

/// What a parked spend pushed, and who pays for it (see [`WalletLease`]'s
/// `bundles`). One record, so the payer goes wherever the bundle goes: in
/// with the parking, out with its release, into settling and back. `payer`
/// is `None` for a spend an older node parked, whose file named none: such a
/// spend is the money address's (stage 4 design §4.4).
#[derive(Clone, Debug, PartialEq, Eq)]
struct Pushed {
    bundle: SpendBundle,
    payer: Option<Payer>,
}

/// A write the lease holds under a hint ([`WalletLease::held_writes_under`]):
/// the coins it is judged by (stage 4 design §4.4), the lease's number for
/// its spend, the record its coin carries, the payer filed for the spend
/// (`None`: none was filed, which is the money address's), and the height
/// the chain listed its inputs spent at once it is settling (`None` while it
/// is parked).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HeldWrite {
    pub coins: WriteCoins,
    pub spend: u64,
    pub record: Vec<u8>,
    pub payer: Option<Payer>,
    pub spent_at: Option<u32>,
}

impl HeldWrite {
    /// The write spend number `spend` makes under `hint` with `bundle`, its
    /// parked inputs `inputs`, or `None` if no spend in the bundle makes a
    /// coin carrying the hint and a record. Its parent is the coin whose spend
    /// makes that coin, which the coin names; its parked input is the first
    /// coin the bundle spends that the lease holds for it: the same coin for
    /// a write from one coin, the dish coin F for a burner's write, whose
    /// parent is the gift g (§4.1).
    fn of(spend: u64, inputs: &[Bytes32], bundle: &SpendBundle, payer: Option<Payer>, spent_at: Option<u32>, hint: Bytes32) -> Option<HeldWrite> {
        let (parent, record) = bundle.coin_spends.iter().find_map(|cs| {
            let run = crate::chia_chain::PuzzleAndSolution { puzzle_reveal: cs.puzzle_reveal.clone(), solution: cs.solution.clone() };
            let record = crate::chia_resolve::extract_ciphertext(&run, hint).ok().flatten()?;
            Some((cs.coin.coin_id(), record))
        })?;
        let parked = bundle.coin_spends.iter().map(|cs| cs.coin.coin_id()).find(|id| inputs.contains(id))?;
        Some(HeldWrite { coins: WriteCoins { parent, parked }, spend, record, payer, spent_at })
    }
}

/// Does `bundle` spend a coin at `puzzle_hash`? What
/// [`WalletLease::parks_spend_at`] asks of each saved bundle.
fn spends_at(bundle: &SpendBundle, puzzle_hash: Bytes32) -> bool {
    bundle.coin_spends.iter().any(|cs| cs.coin.puzzle_hash == puzzle_hash)
}

/// Settling spends kept at most (#272 review round 10): past it the oldest
/// is forgotten, with a log line, as a release forgot every spend before —
/// a bound on the file, reached only if the chain cannot be read for as long
/// as it takes a node to make this many spends.
pub const MAX_SETTLING: usize = 64;

/// Release verdicts remembered at most; past it the memory starts afresh (a
/// forgotten verdict reads as [`LeaseWord::Unknown`], which kills nothing).
pub const MAX_RELEASES_REMEMBERED: usize = 4096;

/// T4 (stage 4 design §4.3): the fewest blocks between a spend of one
/// payer of this node landing and the next push of another, and the most a
/// push waits for it. The wait is drawn between the two, once for a payer
/// and a landing ([`spacing_due`]): a fixed 32 would itself tie one
/// station's writes together, 33 blocks apart every time.
pub const SPACING_MIN_BLOCKS: u32 = 32;
pub const SPACING_MAX_BLOCKS: u32 = 64;

/// How long a spend still in flight holds the other payers' writes (T4):
/// [`SPACING_MAX_BLOCKS`] blocks at the chain's 18.75 s a block, the "about
/// 20 minutes" a knock may wait (design owner question 9). It is time, not
/// blocks, since the lease knows when it parked a spend and not the height;
/// once the spend lands the lease reads the height the chain spent it at,
/// and the wait is counted in blocks from there. A spend stuck in a mempool
/// for longer holds only its own payer (§10, a stuck spend).
pub const SPACING_IN_FLIGHT_HOLD: Duration = Duration::from_secs(20 * 60);

/// Payers whose spacing is remembered at most ([`WalletLease`]'s
/// `spacing`); past it the one due earliest is forgotten. A node's payers
/// in an era are its listing's key, its knocks' and the beacon's, and the
/// lobby dish funds at most `claim_write::MAX_GIFTS_PER_ERA` of them.
pub const MAX_SPACED: usize = 64;

/// What the lease holds of the spends other payers of this node paid for,
/// as T4 asks of it for one payer ([`WalletLease::other_spends`]).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct OtherSpends {
    /// One is parked, and was parked less than [`SPACING_IN_FLIGHT_HOLD`]
    /// ago: pushed, restored from the lease file, or parked again after a
    /// reorganization took its block.
    pub in_flight: bool,
    /// The latest height the chain spent a settling one at.
    pub landed: Option<u32>,
}

/// Which of this node's other payers a push is spaced from (T4,
/// [`WalletLease::spacing_from`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SpacedFrom {
    /// Every other payer of the node: the rule (stage 4 design §4.3), and
    /// what [`WalletLease::spacing`] asks.
    Every,
    /// Every other payer's spend but the node's own listing's and its
    /// knocks', which are LIST ME's by the lease's mark: a knock the player
    /// waits for (`crate::chia_knock::KnockAsks`). So the SSF wallet's
    /// (`money`) and the beacon's key's (`beacon`) hold it, which are named
    /// here for a lease file that kept no marks and holds every spend as
    /// LIST ME's; so does a spend with no payer on file, which may be
    /// either's; and so does a beacon that another wallet's key wrote,
    /// before that wallet was replaced under the same lease file. It does
    /// not wait behind the node's own listing or another knock of its own. Beside
    /// one of those it shows that the two writes are one computer's, which
    /// the owner accepted for this knock (2026-12-23). Beside the beacon
    /// it would show whose: the beacon writes the node id in the clear, so
    /// a knock that lands with it is that node's knock to anyone who
    /// looks. Beside a spend of the wallet's it would tie the knock to the
    /// wallet's address.
    Only { money: Payer, beacon: Payer },
}

impl SpacedFrom {
    /// Whether a spend `paid_by` paid for (none: no payer is on file for
    /// it) holds a push that is spaced this way. `list_mes`: the lease
    /// holds it as LIST ME's, a listing's write or a knock's
    /// ([`Resend::WhileListed`]).
    fn counts(self, paid_by: Option<Payer>, list_mes: bool) -> bool {
        match self {
            SpacedFrom::Every => true,
            SpacedFrom::Only { money, beacon } => !list_mes || paid_by.is_none_or(|payer| payer == money || payer == beacon),
        }
    }

    /// The half of the kept waits' key that tells the two ways apart
    /// ([`WalletLease`]'s `spacing`): a wait drawn for a landing one way
    /// says nothing of the other, which may not count that landing at all.
    fn only(self) -> bool {
        self != SpacedFrom::Every
    }
}

/// What T4 keeps for a payer that waits on another payer's landed spend:
/// the landing its wait was drawn for, the first block the payer may push
/// at, and whether the agreed peak was seen to reach that block (`met`,
/// [`WalletLease::spacing_met`]). It outlives the lease's settling record of
/// that spend, which goes once the spend is
/// [`crate::chia_knock::SETTLED_DEPTH`] deep, so a wait drawn longer than
/// that is still kept. A wait that was met stays on record with its
/// landing, so the same landing draws no second wait while its settling
/// record lasts, and holds nothing: the payer's later writes are not asked
/// the peak for it again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct SpacedUntil {
    pub landed: u32,
    pub due: u32,
    pub met: bool,
}

/// T4's step for one payer (stage 4 design §4.3): what is kept for it once
/// the lease shows the latest landing of another payer's spend at `landed`
/// (none: no such spend is settling), given what was `kept` before. A
/// landing newer than the one kept draws a wait, `draw()` blocks cut to
/// [`SPACING_MIN_BLOCKS`]..=[`SPACING_MAX_BLOCKS`], and the payer is due
/// that many blocks after it, never earlier than it was already due, and
/// that wait is not yet met. The same landing, or an older one (a
/// reorganization moved the block down), draws nothing, so asking every
/// tick never shortens or lengthens the wait, and a wait already met stays
/// met. With no landing the kept wait stands.
pub(crate) fn spacing_due(kept: Option<SpacedUntil>, landed: Option<u32>, draw: impl FnOnce() -> u32) -> Option<SpacedUntil> {
    match (kept, landed) {
        (Some(k), Some(la)) if la <= k.landed => Some(k),
        (kept, Some(la)) => {
            let wait = draw().clamp(SPACING_MIN_BLOCKS, SPACING_MAX_BLOCKS);
            let due = la.saturating_add(wait).max(kept.map_or(0, |k| k.due));
            Some(SpacedUntil { landed: la, due, met: false })
        }
        (kept, None) => kept,
    }
}

/// What T4 says of a payer's next push ([`WalletLease::spacing`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Spacing {
    /// Nothing holds it.
    Clear,
    /// Another payer's spend is still in flight ([`OtherSpends::in_flight`]).
    InFlight,
    /// It may push from this block on: the agreed peak decides.
    Due(u32),
}

/// A parked coin: when, by which spend (see [`Parking`]), and the height it
/// was seen confirmed at when selected (`None`: unknown, as for a coin an
/// older node parked), which decides whether a listing that leaves it out
/// can free it ([`settle`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Parked {
    at: Instant,
    spend: u64,
    seen_at: Option<u32>,
}

/// An input a spend consumes, with the height its coin was seen confirmed at
/// as the listing that selected it reported (our wallet's coins, the faucet
/// coin a TAKE claims). A bare coin id parks with no height: such a coin is
/// never freed on a listing's silence alone (#271 review, round 17).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ParkedInput {
    pub coin_id: Bytes32,
    pub seen_at: Option<u32>,
}

impl From<Bytes32> for ParkedInput {
    fn from(coin_id: Bytes32) -> Self {
        Self { coin_id, seen_at: None }
    }
}

impl From<(Bytes32, u32)> for ParkedInput {
    fn from((coin_id, seen_at): (Bytes32, u32)) -> Self {
        Self { coin_id, seen_at: Some(seen_at) }
    }
}

/// One spend's parking: its number, unique for the life of the process, and
/// the coins it consumes. The NUMBER is what a verdict or a rejection releases,
/// so a coin parked again by a later spend (a new number) keeps its marker
/// whatever an older verdict says — compare-and-release (#245 review, round 8).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parking {
    spend: u64,
    coins: Vec<Bytes32>,
}

/// A parked spend old enough to ask the chain about, with the bundle it
/// pushed (none for a spend parked by an older node that kept no bundle: such
/// a spend is settled by the chain alone, never by the liveness question).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DueSpend {
    pub spend: u64,
    pub coins: Vec<ParkedInput>,
    pub bundle: Option<SpendBundle>,
    /// Who pays for it, as parked (`None`: no payer recorded, as for every
    /// spend an older node parked): carried into settling with the bundle
    /// when the spend is released as spent, and read nowhere else.
    pub payer: Option<Payer>,
}

/// The parking on disk (see [`WalletLease::restore`]): the parked coins with
/// their spend numbers, the spend counter, and the faucet coin a claim spent.
#[derive(serde::Serialize, serde::Deserialize, Debug, Default, PartialEq, Eq)]
struct LeaseFile {
    v: u32,
    spends: u64,
    parked: Vec<ParkedCoin>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    incoming: Option<String>,
    /// The bundles behind the parked spends (hex of their wire bytes), since
    /// S‑0 step 2; absent in files older nodes wrote.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    bundles: Vec<ParkedBundle>,
    /// The spends released as spent and not yet settled SETTLED_DEPTH deep,
    /// with their bundles (#272 review round 10); absent in older files.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    settling: Vec<SettlingSpend>,
    /// The lease's records of its own spends at its burners' addresses
    /// (stage 4 design §10, [`OwnSpends`]): whether a listing's write has
    /// looked at them yet, and the coins. Absent in files older builds
    /// wrote, and the file stays version 1 as for a payer: an older build
    /// reads the file and skips both.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    own_watching: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    own_spends: Vec<OwnSpend>,
    /// The parked and settling spends that are LIST ME's
    /// ([`Resend::WhileListed`]), by number: written by every build that
    /// keeps the marks, with none to name as with some. Absent in a file an
    /// older build wrote, and in one an older build wrote over this build's
    /// (it reads the file and skips this, as for a payer). Such a file does
    /// not say what its spends were, and [`WalletLease::load`] holds every
    /// one of them as LIST ME's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    list_me: Option<Vec<u64>>,
}

/// One coin of [`OwnSpends`] as the lease file keeps it.
#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
struct OwnSpend {
    coin: String,
    /// Known to have been spent by exactly one spend of ours; left out when
    /// it is not.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    once: bool,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
struct SettlingSpend {
    spend: u64,
    /// The height the chain listed the inputs spent at.
    spent_at: u32,
    coins: Vec<SettlingCoin>,
    /// Hex of the bundle's wire bytes.
    bundle: String,
    /// Who pays for the spend, as on [`ParkedBundle`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    payer: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
struct SettlingCoin {
    coin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    seen_at: Option<u32>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
struct ParkedCoin {
    coin: String,
    spend: u64,
    /// The height the coin was seen confirmed at (since #271 review, round
    /// 17); absent in files older nodes wrote, whose coins a listing's
    /// silence then never frees.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    seen_at: Option<u32>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
struct ParkedBundle {
    spend: u64,
    bundle: String,
    /// Who pays for the spend: its [`Payer`]'s puzzle hash, hex (stage 4
    /// design §4.4). Absent in files older nodes wrote, whose spends are the
    /// money address's. The file stays version 1: no record of it denies
    /// unknown fields, so an older node reads the file and skips this one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    payer: Option<String>,
}

/// Write `bytes` to `path` as a whole: into a temporary file beside it, then a
/// rename over the destination, which `std::fs::rename` replaces on every
/// platform (on Windows through `MOVEFILE_REPLACE_EXISTING`). Windows can still
/// refuse that rename while another process holds the destination open (a
/// sharing violation); then the file is rewritten in place rather than left
/// stale: a stale parking would silently forget live spends, a torn one is
/// unreadable and the startup log says so (#245 review, round 18).
///
/// 🔒 Owner-only on Unix, the temporary and the fallback too
/// (`private_file::write_private_replacing`): the file holds whole signed
/// bundles and the addresses that paid for them.
fn write_replacing(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    crate::private_file::write_private_replacing(path, bytes)
}

fn parse_coin_id(hex_id: &str) -> Option<Bytes32> {
    let bytes: [u8; 32] = hex::decode(hex_id).ok()?.try_into().ok()?;
    Some(Bytes32::new(bytes))
}

/// A payer as the lease file writes it ([`Payer::hex`]): `Ok(None)` when the
/// entry names none, as no entry an older node wrote does; `Err` with the
/// text when it is not 32 bytes of hex.
fn parse_payer(hex_payer: Option<&str>) -> Result<Option<Payer>, &str> {
    match hex_payer {
        None => Ok(None),
        Some(text) => parse_coin_id(text).map(|ph| Some(Payer(ph))).ok_or(text),
    }
}

/// The process-wide lease: one wallet per node, so one lease.
pub static WALLET_LEASE: std::sync::LazyLock<WalletLease> = std::sync::LazyLock::new(WalletLease::new);

/// Whether the lobby dish reads a spend from the SSF wallet as still
/// confirming (`chia_faucet::FaucetStatus::spending`, which keeps the
/// browser's GIVING… pending and words the note): the spends the wallet's
/// payer `money` pays for ([`WalletLease::outgoing_pending_for`], stage 4
/// design §4.4), a spend with no payer recorded among them. What decides is
/// the payer, not the input: the listing's spends from P(e), each knock's
/// from its own key K(h) and the beacon's from B, of a lobby dish coin each,
/// are not the wallet's, and a GIVE spends the wallet's own free coins,
/// picked under the lease, so giving never waits on them.
pub fn wallet_spending(lease: &WalletLease, money: Payer) -> bool {
    lease.outgoing_pending_for(money)
}

impl WalletLease {
    pub fn new() -> Self {
        Self {
            gate: tokio::sync::Mutex::new(()),
            on_offer: std::sync::Mutex::new(HashMap::new()),
            pending: std::sync::Mutex::new(HashMap::new()),
            bundles: std::sync::Mutex::new(HashMap::new()),
            incoming: std::sync::Mutex::new(None),
            money: std::sync::Mutex::new(None),
            spends: std::sync::atomic::AtomicU64::new(0),
            probe_cursor: std::sync::atomic::AtomicU64::new(0),
            store: std::sync::Mutex::new(None),
            sealed: std::sync::Mutex::new(None),
            released: std::sync::Mutex::new(HashMap::new()),
            settling: std::sync::Mutex::new(BTreeMap::new()),
            spacing: std::sync::Mutex::new(HashMap::new()),
            own: std::sync::Mutex::new(OwnSpends::default()),
            listed: std::sync::Mutex::new(BTreeSet::new()),
            list_me: std::sync::Mutex::new(None),
        }
    }

    /// Name the node's LIST ME switch: `on` says whether it is on when
    /// asked, and is asked at each reconciliation, so a turn holds from the
    /// next one. Until this is called the lease sends no bundle of LIST
    /// ME's again ([`Resend::WhileListed`]).
    pub fn ask_list_me(&self, on: impl Fn() -> bool + Send + Sync + 'static) {
        *self.list_me.lock().unwrap() = Some(Box::new(on));
    }

    /// Whether LIST ME is on now, by the switch the node named.
    fn list_me_on(&self) -> bool {
        self.list_me.lock().unwrap().as_ref().is_some_and(|on| on())
    }

    /// Whether `spend`'s saved bundle may go to the peers again, with LIST
    /// ME on or off as `list_me_on` says ([`Resend`]).
    fn sends_again(&self, spend: u64, list_me_on: bool) -> bool {
        list_me_on || !self.listed.lock().unwrap().contains(&spend)
    }

    /// Hold the guard across select → build → push.
    pub async fn lock(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.gate.lock().await
    }

    /// Park the coins a spend is ABOUT to consume, before its push leaves (see
    /// [`push_parked`]). The returned [`Parking`] hands exactly this parking
    /// back on an explicit rejection; a transport error keeps it. `Err` means
    /// NOTHING is parked and the spend must not leave: the lease is sealed, or
    /// the parking could not be saved and a restart would forget the spend
    /// (#245 review, round 19). Pushes park through [`Self::park_with_bundle_as`],
    /// which saves the bundle and its payer in the same write; the
    /// bundle-less form, which records no payer either (an older node's
    /// parking), serves the lease tests.
    #[cfg(test)]
    pub fn park<I: Into<ParkedInput>>(&self, coin_ids: impl IntoIterator<Item = I>) -> Result<Parking, LeaseError> {
        self.park_at(coin_ids, Instant::now())
    }

    #[cfg(test)]
    pub fn park_at<I: Into<ParkedInput>>(&self, coin_ids: impl IntoIterator<Item = I>, now: Instant) -> Result<Parking, LeaseError> {
        self.park_with_bundle_at(coin_ids, None, now)
    }

    /// Park the coins a spend is about to consume AND keep its bundle, in ONE
    /// write of the lease file, so reconciliation can ask the peers whether
    /// the spend is still live ([`ChainAccess::spend_live`]) after any
    /// restart. A parking saved before its bundle would, after a crash between
    /// the two writes, hold the wallet's coins with no bundle to ask about
    /// until an outside spend settled them. The spend's `payer` (stage 4
    /// design §4.4) goes into the same write, beside the bundle. `Err` means
    /// nothing is parked or kept and the spend must not leave. Every push
    /// parks through [`WalletLease::park_with_bundle_as`]; this form, which
    /// always sends its bundle again, serves the lease tests.
    #[cfg(test)]
    pub fn park_with_bundle<I: Into<ParkedInput>>(
        &self,
        coin_ids: impl IntoIterator<Item = I>,
        bundle: &SpendBundle,
        payer: Payer,
    ) -> Result<Parking, LeaseError> {
        self.park_with_bundle_as(coin_ids, bundle, payer, Resend::Always)
    }

    /// [`WalletLease::park_with_bundle`], saying when the bundle may go to
    /// the peers again ([`Resend`]): the mark goes into the same write as
    /// the parking, so no spend of LIST ME's is ever parked without it.
    pub fn park_with_bundle_as<I: Into<ParkedInput>>(
        &self,
        coin_ids: impl IntoIterator<Item = I>,
        bundle: &SpendBundle,
        payer: Payer,
        resend: Resend,
    ) -> Result<Parking, LeaseError> {
        self.park_pushed_at(coin_ids, Some((bundle, payer)), resend, Instant::now())
    }

    /// [`WalletLease::park_with_bundle`] at a given instant; `pushed` is the
    /// bundle and its payer, which a parking keeps together or not at all
    /// (none: the tests' bare parking, an older node's). For the lease tests.
    #[cfg(test)]
    fn park_with_bundle_at<I: Into<ParkedInput>>(
        &self,
        coin_ids: impl IntoIterator<Item = I>,
        pushed: Option<(&SpendBundle, Payer)>,
        now: Instant,
    ) -> Result<Parking, LeaseError> {
        self.park_pushed_at(coin_ids, pushed, Resend::Always, now)
    }

    /// The parking itself, for [`WalletLease::park_with_bundle_as`] and
    /// [`WalletLease::park_with_bundle_at`].
    fn park_pushed_at<I: Into<ParkedInput>>(
        &self,
        coin_ids: impl IntoIterator<Item = I>,
        pushed: Option<(&SpendBundle, Payer)>,
        resend: Resend,
        now: Instant,
    ) -> Result<Parking, LeaseError> {
        self.ensure_open()?;
        let spend = self.spends.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
        if resend == Resend::WhileListed {
            self.listed.lock().unwrap().insert(spend);
        }
        let inputs: Vec<ParkedInput> = coin_ids.into_iter().map(Into::into).collect();
        let coins: Vec<Bytes32> = inputs.iter().map(|input| input.coin_id).collect();
        {
            let mut pending = self.pending.lock().unwrap();
            for input in &inputs {
                pending.insert(input.coin_id, Parked { at: now, spend, seen_at: input.seen_at });
            }
        }
        // What the spend consumes at its payer's own address goes into the
        // lease's records of its own spends (stage 4 design §10), in the same
        // save as the parking: a spend that leaves is never missing there.
        let mut noted: Vec<(Bytes32, Noted)> = Vec::new();
        if let Some((bundle, payer)) = pushed {
            self.bundles.lock().unwrap().insert(spend, Pushed { bundle: bundle.clone(), payer: Some(payer) });
            let money = *self.money.lock().unwrap();
            let mut own = self.own.lock().unwrap();
            for coin in own_inputs(bundle, payer, money) {
                noted.push((coin, own.note(coin, true)));
            }
        }
        if let Err(e) = self.persist() {
            // Not saved, so not sent: take the parking and its bundle (with its
            // payer) back whole (by the spend number, as a rejection would) and
            // let the caller refuse the spend. The number is used up, so no
            // later spend shares it. Its coins leave the records of our own
            // spends too, since it spent nothing.
            self.pending.lock().unwrap().retain(|_, parked| parked.spend != spend);
            self.bundles.lock().unwrap().remove(&spend);
            self.listed.lock().unwrap().remove(&spend);
            let mut own = self.own.lock().unwrap();
            for (coin, change) in noted.into_iter().rev() {
                own.take_back(&coin, change);
            }
            return Err(LeaseError::Unsaved(e));
        }
        Ok(Parking { spend, coins })
    }

    /// `Err` while the lease is sealed (see [`WalletLease::restore`]). Every
    /// writer checks this right after taking the gate, so it refuses before it
    /// reads the chain and names the reason at once; [`WalletLease::park`]
    /// checks it again, so nothing leaves regardless.
    pub fn ensure_open(&self) -> Result<(), LeaseError> {
        match self.sealed.lock().unwrap().as_ref() {
            Some(why) => Err(LeaseError::Sealed(why.clone())),
            None => Ok(()),
        }
    }

    /// The chain REJECTED the spend outright, so it holds nothing of it and
    /// the coins are free again (compare-and-release, see [`Parking`]). The
    /// spend consumed nothing, so a coin it alone was recorded for leaves
    /// the lease's records of its own spends too (stage 4 design §10): were
    /// it left there, a spend of that coin by another copy of this station,
    /// which is as likely as anything to be why the peers refused ours,
    /// would read as our own. A coin an earlier spend of ours was recorded
    /// for stays, since that spend may yet land.
    pub fn unpark(&self, parking: &Parking) {
        let refused = self.bundles.lock().unwrap().get(&parking.spend).cloned();
        if let Some(Pushed { bundle, payer: Some(payer) }) = refused {
            let money = *self.money.lock().unwrap();
            let mut own = self.own.lock().unwrap();
            for coin in own_inputs(&bundle, payer, money) {
                if let Some(at) = own.at(&coin).filter(|at| own.coins[*at].1) {
                    own.coins.remove(at);
                }
            }
        }
        self.release(&[parking.spend]);
    }

    /// A coin some pushed spend consumed, as far as the chain and the mempool
    /// have told us (see [`WalletLease::reconcile`]): skip it when selecting.
    /// Only a verdict clears it, never the clock (#245 review, round 10): a
    /// spend can wait in the mempool for hours, so an eviction on elapsed
    /// time would free a coin whose spend is still live — the very
    /// double-spend, or second gift, the lease exists to prevent. A chain
    /// that cannot be asked keeps the coin parked, fail closed; a chain that
    /// is down can take no spend either, so nothing is lost meanwhile.
    pub fn is_pending(&self, coin_id: &Bytes32) -> bool {
        self.pending.lock().unwrap().contains_key(coin_id)
    }

    /// Record the faucet coin a claim is ABOUT to spend: the gift INTO our
    /// wallet is landing for as long as that coin stays parked. `Err` means the
    /// marker is not set (the lease is sealed, or the marker could not be
    /// saved) and the claim must not leave, like a parking that failed.
    pub fn mark_incoming(&self, faucet_coin: Bytes32) -> Result<(), LeaseError> {
        self.ensure_open()?;
        let previous = self.incoming.lock().unwrap().replace(faucet_coin);
        if let Err(e) = self.persist() {
            *self.incoming.lock().unwrap() = previous;
            return Err(LeaseError::Unsaved(e));
        }
        Ok(())
    }

    /// Does the TAKE marker name `coin`, whether or not a spend still parks
    /// it? It only reads. [`WalletLease::incoming_pending`] is what clears
    /// the marker, and only when it next runs, so a TAKE the peers refused or
    /// the mempool dropped can leave the marker naming a dish coin that is
    /// free again, one [`WalletLease::is_taken`] no longer names. A burner
    /// that parked that coin would read to `incoming_pending` as the TAKE's
    /// gift still landing, and to [`WalletLease::outgoing_pending_for`] as no
    /// spend of ours. So the claim-and-write leaves the marker's coin alone,
    /// as it leaves a taken coin alone, and the marker stays as it is, for
    /// testnet TAKE (stage 4 design §4.4).
    pub fn is_incoming_marker(&self, coin: &Bytes32) -> bool {
        *self.incoming.lock().unwrap() == Some(*coin)
    }

    /// Is `coin` parked — consumed by a spend the chain and the mempool have
    /// not settled yet?
    pub fn is_parked(&self, coin: &Bytes32) -> bool {
        self.pending.lock().unwrap().contains_key(coin)
    }

    /// The lease's word on `coin` (#231 P6b, #272 review round 2): parked,
    /// spent and still settling (kept in the file, so this word outlives a
    /// restart; round 10), released as spent or as dropped by a reconciliation
    /// of THIS run, or unknown. A coin parked again by a later spend reads as
    /// parked, whatever an older release said.
    pub fn lease_word(&self, coin: &Bytes32) -> LeaseWord {
        if self.is_parked(coin) {
            return LeaseWord::Parked;
        }
        if self.is_settling(coin) {
            return LeaseWord::Spent;
        }
        self.released.lock().unwrap().get(coin).copied().unwrap_or(LeaseWord::Unknown)
    }

    /// Is `coin` an input of a spend released as spent that the chain has not
    /// settled SETTLED_DEPTH deep yet (#272 review round 10)?
    pub fn is_settling(&self, coin: &Bytes32) -> bool {
        self.settling.lock().unwrap().values().any(|s| s.coins.iter().any(|c| c.coin_id == *coin))
    }

    /// Does the lease still hold spend number `spend` — its inputs parked (the
    /// push in flight, or in a mempool) or settling (included, not yet
    /// SETTLED_DEPTH deep)? What a knock or beacon verdict asks before reading
    /// an input listed spent with no child under the hint as the coin's going
    /// to ANOTHER spend of ours (#272 review round 12): the two lookups behind
    /// that verdict are separate requests, and a reorganization between them
    /// lists the input spent by this very spend while the hint's listing, made
    /// on the new fork, lacks its child. The lease pushes such a spend again;
    /// a write forgotten meanwhile would lose its clock and be written again
    /// beside the first. Numbers outlive a restart with the file.
    pub fn holds_spend(&self, spend: u64) -> bool {
        self.pending.lock().unwrap().values().any(|p| p.spend == spend) || self.settling.lock().unwrap().contains_key(&spend)
    }

    /// The number of the spend `coin` is parked under, if any: what a writer
    /// keeps beside its write once the push left (round 12).
    pub fn spend_of(&self, coin: &Bytes32) -> Option<u64> {
        self.pending.lock().unwrap().get(coin).map(|p| p.spend)
    }

    /// Must a writer leave `coin` alone when selecting? Parked, or settling
    /// (round 10): a coin the chain listed spent can read unspent again after
    /// a reorganization, and then the spend that consumed it is parked again
    /// and pushed again by the lease — never taken by a new write, which would
    /// race it in the mempool.
    ///
    /// Or on offer (chia_offer.rs): somebody else may spend it at any moment,
    /// and a write that took it would end the offer.
    pub fn is_taken(&self, coin: &Bytes32) -> bool {
        self.is_pending(coin) || self.is_settling(coin) || self.is_on_offer(coin)
    }

    /// Does `coin` lie in an offer of this wallet's that still stands?
    pub fn is_on_offer(&self, coin: &Bytes32) -> bool {
        self.on_offer.lock().unwrap().get(coin).is_some_and(|until| *until > crate::chia_resolve::unix_now())
    }

    /// Why none of `coins`, the wallet's, can be spent just now, for the player.
    pub fn why_held<'c>(&self, mut coins: impl Iterator<Item = &'c Coin>) -> &'static str {
        if coins.any(|coin| self.is_on_offer(&coin.coin_id())) {
            "all of it lies in offers of yours that still stand, or in a spend that is still confirming"
        } else {
            "a spend from your wallet is still confirming (about a minute)"
        }
    }

    /// The coins that lie in offers from now on, each with the time that it is
    /// free again, in place of those that did.
    pub fn put_on_offer(&self, coins: HashMap<Bytes32, u64>) {
        *self.on_offer.lock().unwrap() = coins;
    }

    /// Is a spend of `coin`, this wallet's or anybody's, in a bundle that this
    /// lease still waits for? Whoever takes an offer sends the seller's spends
    /// along with their own, and only their own coins are parked for it.
    pub fn is_sending(&self, coin: &Bytes32) -> bool {
        self.bundles.lock().unwrap().values().any(|pushed| pushed.bundle.coin_spends.iter().any(|s| s.coin.coin_id() == *coin))
    }

    /// Remember why coins were released, for [`WalletLease::lease_word`].
    fn remember(&self, words: &[(Bytes32, LeaseWord)]) {
        let mut released = self.released.lock().unwrap();
        if released.len() + words.len() > MAX_RELEASES_REMEMBERED {
            released.clear();
        }
        for (coin, word) in words {
            released.insert(*coin, *word);
        }
    }

    /// A spend from OUR wallet is still settling: a coin is parked other than
    /// the faucet coin a claim spent (the dish's coin, not ours; that one is
    /// [`WalletLease::incoming_pending`]). Read from the lease, never inferred
    /// from a wallet listing: a flood of outputs can cut the listing short of
    /// the parked coin, and a GIVE would then read as settled while its spend
    /// is still live in the mempool (#245 review, round 16). Every caller
    /// asks it of one payer ([`WalletLease::outgoing_pending_for`]) since the
    /// SSF wallet stopped paying for the Phone Book's writes; this form, of
    /// every payer at once, serves the lease tests.
    #[cfg(test)]
    pub fn outgoing_pending(&self) -> bool {
        let incoming = *self.incoming.lock().unwrap();
        self.pending.lock().unwrap().keys().any(|id| Some(*id) != incoming)
    }

    /// A spend paid by `payer` is still settling: a coin is parked by a spend
    /// whose payer is `payer` (stage 4 design §4.4), the question of
    /// [`WalletLease::outgoing_pending`] asked of one payer's spends. A spend
    /// with no payer recorded (one an older node parked, or a test's bare
    /// parking) is the money address's, the one [`WalletLease::restore`]
    /// named; until a restore names it, such a spend counts for every payer,
    /// fail closed, as the global check counts it. A SETTLING spend counts no
    /// more than it does there: its coins are spent in a block, and the payer's
    /// next write spends none of them; a reorganization that drops the block
    /// parks it again, and then it counts.
    ///
    /// The faucet coin a claim spent (the `incoming` marker) is left out, as
    /// the global check leaves it out, but only while the spend parking it is
    /// the money address's or names no payer, as every TAKE's does (its payer
    /// is the money address it pays into). The marker is cleared only when
    /// [`WalletLease::incoming_pending`] next reads it, so once the peers
    /// refused a TAKE or the mempool dropped it, the marker can still name a
    /// dish coin that is free again, and a spend that parks that coin under
    /// another payer counts for that payer. With the money address named and
    /// every payer it or none, this is `outgoing_pending` exactly.
    ///
    /// It can under-report a payer whose record was lost. Coins are only ever
    /// over-parked, but a payer can be lost, and then the money address
    /// over-holds while the payer that really paid under-holds: an older node
    /// rewrote the file without payers (a rollback, design §8 (6)); a save
    /// left out a bundle the wire could not encode, and its payer with it
    /// ([`WalletLease::snapshot`]); or an older node parked the spend before
    /// payers were filed, as it parked every beacon spend. So it must never be
    /// a writer's only guard: the writer keeps a second one, its own mark's
    /// gating or a bundle of its own recognised by its outputs, and the coins
    /// [`WalletLease::is_taken`] holds stay out of its reach whatever this
    /// says. Callers hold the gate after a reconciliation.
    ///
    /// The claim-and-write's writer asks it of the burner it writes for
    /// (`claim_write::burner_write_with`, design §13 row 9): before any
    /// write, and through [`WalletLease::holds_for`] while the chain shows no
    /// coin of a write of that burner's that landed. The
    /// listing's writer from P(e) (row 10, [`publish_node_presence_with`])
    /// is that writer, and asks it of P(e) so, and of the SSF wallet's payer
    /// as well before P(e)'s first write (`claim_write::BurnerWait::MoneyInFlight`).
    /// The knock's writer from K(h) ([`publish_knock_with`],
    /// `claim_write::knock_write_with`) asks it of K(h)'s payer alone, and
    /// the beacon's writer from B ([`publish_beacon_with`],
    /// `claim_write::beacon_write_with`) asks it of B, the payer an older
    /// version's beacon wallet key names too, so a beacon that version paid
    /// for from B's funded coin holds this one's. Its second guard is the
    /// burner's own puzzle hash, which no payer record can lose: a saved
    /// bundle that spends a coin there ([`WalletLease::parks_spend_at`],
    /// [`WalletLease::holds_spend_at`]). A stale marker is kept off a
    /// burner's parking, since
    /// `incoming_pending` reads the marker's coin alone and would read a
    /// burner's parking of it as a gift still landing: that writer never
    /// lets a burner claim the marker's coin
    /// ([`WalletLease::is_incoming_marker`]), so the lease file gains no
    /// field for it.
    pub fn outgoing_pending_for(&self, payer: Payer) -> bool {
        let incoming = *self.incoming.lock().unwrap();
        let money = *self.money.lock().unwrap();
        let pending = self.pending.lock().unwrap();
        let pushed = self.bundles.lock().unwrap();
        pending.iter().any(|(id, parked)| {
            let paid_by = pushed.get(&parked.spend).and_then(|p| p.payer).or(money);
            let landing = Some(*id) == incoming && (paid_by.is_none() || paid_by == money);
            !landing && paid_by.is_none_or(|recorded| recorded == payer)
        })
    }

    /// Does the lease hold a spend paid by `payer`, parked or settling? It is
    /// the gift rule's question (stage 4 design §5.2: a key is funded only
    /// while no bundle for it is held). Parked spends are asked through
    /// [`WalletLease::outgoing_pending_for`]. A settling spend counts when
    /// its payer is `payer`, and one with no payer recorded counts as a
    /// parked one does there: the money address's, or every payer's until a
    /// restore names it. A key that has had a write land, and so holds a coin
    /// of 1 mojo, waits on parked spends alone; one that has not waits on
    /// settling ones too. If a stranger's claim of the dish coin lands where
    /// ours would have, the lease reads our bundle's input as spent and keeps
    /// the bundle settling, while the burner holds no coin. That bundle is
    /// judged dead only once the dish coin is settled SETTLED_DEPTH deep, and
    /// only then is the key funded again (§10, a lost race), never while a
    /// reorganization could still bring our bundle back.
    pub fn holds_for(&self, payer: Payer) -> bool {
        if self.outgoing_pending_for(payer) {
            return true;
        }
        let money = *self.money.lock().unwrap();
        self.settling.lock().unwrap().values().any(|s| s.payer.or(money).is_none_or(|recorded| recorded == payer))
    }

    /// Does a parked spend's saved bundle spend a coin at `puzzle_hash`? A
    /// burner's every bundle spends exactly one coin at the burner's puzzle
    /// hash (R1, stage 4 design §4.2), the gift g it claims. So this
    /// recognises a burner's write in flight by
    /// the bundle itself, whatever payer was filed for it or lost since
    /// ([`WalletLease::outgoing_pending_for`] names the ways one is lost),
    /// and the burner writer waits on it as on its payer's parked spends. A
    /// parked spend whose bundle was not saved is not seen here; its coins
    /// still are, by [`WalletLease::is_taken`].
    pub fn parks_spend_at(&self, puzzle_hash: Bytes32) -> bool {
        let pending = self.pending.lock().unwrap();
        let pushed = self.bundles.lock().unwrap();
        pending.values().any(|parked| pushed.get(&parked.spend).is_some_and(|p| spends_at(&p.bundle, puzzle_hash)))
    }

    /// [`WalletLease::parks_spend_at`], or a settling spend's bundle spends a
    /// coin at `puzzle_hash`: the gift rule's question asked of the burner's
    /// puzzle hash rather than of its payer (stage 4 design §5.2, a key is
    /// funded only while no bundle for it is held), as
    /// [`WalletLease::holds_for`] asks it of the payer. A settling spend
    /// always keeps its bundle, so none is missed.
    pub fn holds_spend_at(&self, puzzle_hash: Bytes32) -> bool {
        self.parks_spend_at(puzzle_hash) || self.settling.lock().unwrap().values().any(|s| spends_at(&s.bundle, puzzle_hash))
    }

    /// Does a bundle the lease holds, parked or settling, spend `coin`? What
    /// the gift fuse asks before it takes a gift for lost
    /// (`claim_write::GiftFuse`): the bundle that would make that coin spends
    /// it as well, so while the lease holds the bundle the chain has not
    /// judged it.
    pub(crate) fn holds_spend_of(&self, coin: &Bytes32) -> bool {
        let spends = |bundle: &SpendBundle| bundle.coin_spends.iter().any(|cs| cs.coin.coin_id() == *coin);
        self.bundles.lock().unwrap().values().any(|p| spends(&p.bundle)) || self.settling.lock().unwrap().values().any(|s| spends(&s.bundle))
    }

    /// What the lease holds of the spends OTHER payers paid for, as T4 asks
    /// it for `payer`, whose coins sit at `puzzle_hash` (stage 4 design §4.3:
    /// two pushes from different payers of one node land at least 32 blocks
    /// apart). A spend is `payer`'s own, and not counted, when the payer
    /// filed for it is `payer`, or its saved bundle spends a coin at
    /// `puzzle_hash`, which no lost payer record can hide
    /// ([`WalletLease::parks_spend_at`]). Every other spend counts, whoever
    /// paid: another burner, the SSF wallet (a GIVE, a
    /// test hook), a claim into it (a TAKE, the `incoming` marker's coin
    /// among them, which lands on the chain like any spend), and a spend
    /// with no payer filed, which is the SSF wallet's or unknown, fail
    /// closed.
    ///
    /// A parked one counts as in flight for [`SPACING_IN_FLIGHT_HOLD`] from
    /// its parking as of `now`, and a settling one by the height the chain
    /// spent it at. A parked spend an older node left with no bundle keeps
    /// no settling record once it lands, so its landing is not seen here.
    /// Callers hold the gate after a reconciliation, which reads a spend
    /// that landed as settling once it is due ([`RECONCILE_GRACE`] after its
    /// parking) and the chain could be read; until then such a spend is
    /// still parked here and counts as in flight, which holds the other
    /// payers too. A spend the peers refuse as spent already, landed since
    /// the reconciliation's listing was read, is read from the chain again
    /// before it is let go ([`second_word`]), so its landing is kept.
    ///
    /// This is the rule's form, every other payer's, which the tests ask
    /// by name; the writers ask [`WalletLease::other_spends_from`].
    #[cfg(test)]
    pub(crate) fn other_spends(&self, payer: Payer, puzzle_hash: Bytes32, now: Instant) -> OtherSpends {
        self.other_spends_from(payer, puzzle_hash, SpacedFrom::Every, now)
    }

    /// [`WalletLease::other_spends`] of the spends `from` names
    /// ([`SpacedFrom`]): every other payer's for the rule, and for a knock
    /// the player waits for all of them but the node's own listings and
    /// knocks. A spend that is `payer`'s own is never counted, whichever
    /// way.
    pub(crate) fn other_spends_from(&self, payer: Payer, puzzle_hash: Bytes32, from: SpacedFrom, now: Instant) -> OtherSpends {
        // Read first and its lock given back, so none is held while the
        // others are taken. A spend parked since is not in it, and holds.
        let list_mes = self.listed.lock().unwrap().clone();
        let own = |paid_by: Option<Payer>, bundle: Option<&SpendBundle>| paid_by == Some(payer) || bundle.is_some_and(|b| spends_at(b, puzzle_hash));
        let counts = |spend: u64, paid_by: Option<Payer>, bundle: Option<&SpendBundle>| !own(paid_by, bundle) && from.counts(paid_by, list_mes.contains(&spend));
        let in_flight = {
            let pending = self.pending.lock().unwrap();
            let pushed = self.bundles.lock().unwrap();
            pending.values().any(|parked| {
                let spend = pushed.get(&parked.spend);
                counts(parked.spend, spend.and_then(|p| p.payer), spend.map(|p| &p.bundle)) && now.saturating_duration_since(parked.at) < SPACING_IN_FLIGHT_HOLD
            })
        };
        let landed = self.settling.lock().unwrap().iter().filter(|(spend, s)| counts(**spend, s.payer, Some(&s.bundle))).map(|(_, s)| s.spent_at).max();
        OtherSpends { in_flight, landed }
    }

    /// T4 for `payer`'s next push (stage 4 design §4.3), as the lease reads
    /// at `now`: held while another payer's spend is in flight; otherwise
    /// due from the block its wait gives ([`spacing_due`], drawn from `rng`
    /// once for a payer and a landing, and kept in this run's memory); and
    /// clear when no other payer's spend landed that this payer still waits
    /// on: none landed, or the wait drawn for the latest was met
    /// ([`WalletLease::spacing_met`]). The caller compares
    /// [`Spacing::Due`]'s block with the agreed peak, and says so once the
    /// peak has reached it. Callers hold the gate after a reconciliation
    /// ([`WalletLease::other_spends`]).
    ///
    /// The rule's form, from every other payer, which the tests ask by
    /// name; the writers ask [`WalletLease::spacing_from`].
    #[cfg(test)]
    pub(crate) fn spacing<R: rand::Rng + ?Sized>(&self, payer: Payer, puzzle_hash: Bytes32, now: Instant, rng: &mut R) -> Spacing {
        self.spacing_from(payer, puzzle_hash, SpacedFrom::Every, now, rng)
    }

    /// [`WalletLease::spacing`] from the spends `from` names
    /// ([`SpacedFrom`], [`WalletLease::other_spends_from`]). The wait kept
    /// for a payer is kept per way: a wait drawn behind a landing that
    /// this way does not count holds nothing this way, so a knock that
    /// waited its turn before the player asked for its room goes on by
    /// the spends that still count, and by those alone.
    pub(crate) fn spacing_from<R: rand::Rng + ?Sized>(&self, payer: Payer, puzzle_hash: Bytes32, from: SpacedFrom, now: Instant, rng: &mut R) -> Spacing {
        let others = self.other_spends_from(payer, puzzle_hash, from, now);
        let key = (payer.0, from.only());
        let mut kept = self.spacing.lock().unwrap();
        let until = spacing_due(kept.get(&key).copied(), others.landed, || rng.gen_range(SPACING_MIN_BLOCKS..=SPACING_MAX_BLOCKS));
        if let Some(until) = until {
            if kept.len() >= MAX_SPACED && !kept.contains_key(&key) {
                if let Some(earliest) = kept.iter().min_by_key(|(key, k)| (k.due, **key)).map(|(key, _)| *key) {
                    kept.remove(&earliest);
                }
            }
            kept.insert(key, until);
        }
        match until {
            _ if others.in_flight => Spacing::InFlight,
            Some(until) if !until.met => Spacing::Due(until.due),
            _ => Spacing::Clear,
        }
    }

    /// The agreed peak has reached `block`, the block [`WalletLease::spacing`]
    /// gave `payer` as due: the wait kept for it is met. It holds nothing
    /// from here on, and the payer's later writes are not asked the peak
    /// for it, which a chain that cannot give one would otherwise fail
    /// ([`claim_write::BurnerWait::PeakUnavailable`]) with nothing left to
    /// wait for. A landing newer than the one it was drawn for draws a new
    /// wait ([`spacing_due`]). A wait due later than `block` is not met by
    /// it.
    ///
    /// The rule's form, which the tests ask by name; the writers ask
    /// [`WalletLease::spacing_met_from`].
    #[cfg(test)]
    pub(crate) fn spacing_met(&self, payer: Payer, block: u32) {
        self.spacing_met_from(payer, SpacedFrom::Every, block);
    }

    /// [`WalletLease::spacing_met`] for the wait [`WalletLease::spacing_from`]
    /// gave `payer` from the spends `from` names.
    pub(crate) fn spacing_met_from(&self, payer: Payer, from: SpacedFrom, block: u32) {
        if let Some(kept) = self.spacing.lock().unwrap().get_mut(&(payer.0, from.only())) {
            if kept.due <= block {
                kept.met = true;
            }
        }
    }

    /// The writes the lease holds under `hint`, newest first, parked with
    /// their saved bundles or settling: the spends whose bundles make a coin
    /// carrying `hint` as its first memo and a record beside it, as every
    /// memo write does ([`crate::chia_resolve::extract_ciphertext`]). The
    /// lease saves a spend's bundle and payer in the same write as its
    /// parking, before the push, and keeps a settling spend's until the
    /// chain settles it [`crate::chia_knock::SETTLED_DEPTH`] deep, so a
    /// write is found here for that long whatever became of the mark or the
    /// knock entry that filed it ([`lost_listing_mark`], [`lost_knock_entry`]).
    /// A parked spend whose bundle was not saved is not seen, and neither is
    /// one the lease has forgotten. One inbox hint can hold more than one
    /// write: the knocks to two hosts whose cards name one contact key are
    /// written under one hint, each from a key of its own ([`knock_slot`]),
    /// so the knock's filing is given them all, files this host's own first,
    /// and otherwise the newest of the other payer's it must not write
    /// beside ([`lost_knock_entry`]).
    ///
    /// They are read under the lease's gate ([`Self::lock`]), taken for the
    /// whole read and given back before it returns. The lease keeps a spend
    /// in one of two maps, the parking or the settling spends, and moves it
    /// from one to the other a map at a time: a reconciliation that finds a
    /// settling spend's block gone takes it out of the settling spends
    /// before it parks it again ([`Self::retire`]). The lobby dish's
    /// handlers reconcile on their own tasks beside the heartbeat, so a read
    /// of the two maps without the gate could fall between the two steps
    /// and miss a write the lease holds, and the writer it is asked for
    /// would then write beside it under the same hint (stage 4 design §8.3).
    /// Under the gate the read is one view of the lease, since every change
    /// to the parking while the node runs is made under it: every caller of
    /// [`push_parked_with`] but the lease's own tests parks and hands back
    /// under it, every reconciliation, and so every [`Self::retire`], runs
    /// under it, and the restore when the wallet is turned on takes it. The
    /// restore at startup does not, and runs before the heartbeat and the
    /// watcher are started. Once the gate is given back the view can only
    /// age, and for the callers here that is enough. Between this read and
    /// their writer taking the gate again, nothing parks a write under a
    /// listing's or a knock's hint but the heartbeat, which is the caller
    /// and writes one at a time, and a reconciliation only moves or forgets
    /// the spends the view saw. So no write the view missed is held when the
    /// writer is asked. A knock's writer does not rest on that alone: under
    /// the gate it writes under, it reads the lease again and does not write
    /// beside a write of the SSF wallet's under its hint
    /// (`claim_write::BurnerWait::MoneyUnderHint`). The gate is a `tokio`
    /// mutex, which is not reentrant: a caller that already holds it, as
    /// that writer does, would wait on itself here forever, so it reads
    /// through [`Self::held_writes_under_locked`] instead.
    pub(crate) async fn held_writes_under(&self, hint: Bytes32) -> Vec<HeldWrite> {
        let _gate = self.lock().await;
        self.held_writes_under_locked(hint)
    }

    /// The newest of the writes the lease holds under `hint`
    /// ([`Self::held_writes_under`]), read the same way, under the lease's
    /// gate, which the caller must not hold: the listing's lookup
    /// ([`lost_listing_mark`]), since only this node's listing writes under
    /// its hint.
    pub(crate) async fn held_write_under(&self, hint: Bytes32) -> Option<HeldWrite> {
        self.held_writes_under(hint).await.into_iter().next()
    }

    /// [`Self::held_writes_under`]'s read, for a caller that holds the
    /// lease's gate ([`Self::lock`]), as a knock's writer does
    /// (`claim_write::knock_write_with`): the read is one view of the lease
    /// only under the gate, since it reads the parking and the settling
    /// spends one after the other.
    pub(crate) fn held_writes_under_locked(&self, hint: Bytes32) -> Vec<HeldWrite> {
        // A spend's number, the inputs the lease parks for it, its bundle,
        // its payer, and the height the chain spent it at once it settles.
        type Held = (u64, Vec<Bytes32>, SpendBundle, Option<Payer>, Option<u32>);
        let mut held: Vec<Held> = Vec::new();
        {
            let pending = self.pending.lock().unwrap();
            let pushed = self.bundles.lock().unwrap();
            for (spend, p) in pushed.iter() {
                let inputs: Vec<Bytes32> = pending.iter().filter(|(_, parked)| parked.spend == *spend).map(|(id, _)| *id).collect();
                if !inputs.is_empty() {
                    held.push((*spend, inputs, p.bundle.clone(), p.payer, None));
                }
            }
        }
        for (spend, s) in self.settling.lock().unwrap().iter() {
            held.push((*spend, s.coins.iter().map(|c| c.coin_id).collect(), s.bundle.clone(), s.payer, Some(s.spent_at)));
        }
        held.sort_by_key(|(spend, ..)| std::cmp::Reverse(*spend));
        held.into_iter().filter_map(|(spend, inputs, bundle, payer, spent_at)| HeldWrite::of(spend, &inputs, &bundle, payer, spent_at, hint)).collect()
    }

    /// A gift to our wallet is still landing: the wallet is not empty even
    /// though the chain does not list the coin yet.
    pub fn incoming_pending(&self) -> bool {
        let coin = *self.incoming.lock().unwrap();
        match coin {
            Some(id) if self.is_pending(&id) => true,
            Some(_) => {
                *self.incoming.lock().unwrap() = None;
                self.persist_or_log("the gift settled");
                false
            }
            None => false,
        }
    }

    /// The parked spends old enough to ask the chain about, each with the
    /// coins it parked (sorted), oldest spend first.
    pub fn due_at(&self, now: Instant) -> Vec<DueSpend> {
        let pending = self.pending.lock().unwrap();
        let mut by_spend: BTreeMap<u64, Vec<ParkedInput>> = BTreeMap::new();
        for (id, parked) in pending.iter() {
            if now.duration_since(parked.at) >= RECONCILE_GRACE {
                by_spend.entry(parked.spend).or_default().push(ParkedInput { coin_id: *id, seen_at: parked.seen_at });
            }
        }
        let bundles = self.bundles.lock().unwrap();
        by_spend
            .into_iter()
            .map(|(spend, mut coins)| {
                coins.sort_by_key(|c| c.coin_id);
                let pushed = bundles.get(&spend);
                DueSpend { spend, coins, bundle: pushed.map(|p| p.bundle.clone()), payer: pushed.and_then(|p| p.payer) }
            })
            .collect()
    }

    /// Forget the coins the given spends parked. A coin parked AGAIN by a later
    /// spend in the meantime (a new spend of a coin the chain had let go) carries
    /// that spend's number and stays, whatever a stale verdict says. A release
    /// the file cannot take is logged: it then over-parks a settled coin until
    /// the next change saves, or a restart reconciles it away; never under.
    /// The forget path — a rejection's hand-back ([`WalletLease::unpark`]) and
    /// the lease tests; a reconciliation retires through [`WalletLease::retire`],
    /// which keeps a spend released as SPENT settling (round 10).
    pub fn release(&self, spends: &[u64]) {
        self.retire(spends, Vec::new(), &[], &[], &[], Instant::now());
    }

    /// What a reconciliation decided, in ONE write of the file (#272 review
    /// round 10): `released` spends leave the parking (compare-and-release, as
    /// [`WalletLease::release`]); those among them released as spent with a
    /// bundle, `settling`, are kept settling under their numbers; `reparked`
    /// settling spends go back into the parking under theirs, with a fresh
    /// grace and their bundle and payer, never over a NEWER marker of the same
    /// coin (a coin a later spend took meanwhile keeps that spend's marker; a
    /// re-parked spend none of whose coins is free again is forgotten, its
    /// bundle and payer with it, so no bundle parks no coin and no payer
    /// outlives its spend); `reclocked` settling spends take the height the chain
    /// now lists them spent at (round 11); `done` settling spends are forgotten.
    fn retire(&self, released: &[u64], settling: Vec<(u64, Settling)>, reparked: &[u64], reclocked: &[(u64, u32)], done: &[u64], now: Instant) {
        let back: Vec<(u64, Settling)> = {
            let mut kept = self.settling.lock().unwrap();
            for spend in done {
                kept.remove(spend);
            }
            for (spend, height) in reclocked {
                if let Some(s) = kept.get_mut(spend) {
                    s.spent_at = *height;
                }
            }
            let back = reparked.iter().filter_map(|spend| kept.remove(spend).map(|s| (*spend, s))).collect();
            kept.extend(settling);
            while kept.len() > MAX_SETTLING {
                if let Some((oldest, _)) = kept.pop_first() {
                    eprintln!(
                        "⛓️ wallet lease: more than {MAX_SETTLING} spends settling; the oldest, #{oldest}, is forgotten before the chain settled it"
                    );
                }
            }
            back
        };
        {
            let mut pending = self.pending.lock().unwrap();
            pending.retain(|_, parked| !released.contains(&parked.spend));
            let mut bundles = self.bundles.lock().unwrap();
            bundles.retain(|spend, _| !released.contains(spend));
            for (spend, s) in back {
                let mut parked_any = false;
                for c in &s.coins {
                    if let std::collections::hash_map::Entry::Vacant(slot) = pending.entry(c.coin_id) {
                        slot.insert(Parked { at: now, spend, seen_at: c.seen_at });
                        parked_any = true;
                    }
                }
                if parked_any {
                    bundles.insert(spend, Pushed { bundle: s.bundle, payer: s.payer });
                }
            }
        }
        self.persist_or_log("a release");
    }

    /// Take the parking the previous run left in `path`, and keep writing the
    /// parking there from now on (#245 review, round 17). Restored spends get
    /// a FRESH grace before reconciliation asks about them (round 18): a
    /// restart can fall inside the first grace, before the peers' mempool
    /// index has the spend, and a probe then would read its inputs unspent
    /// and absent and free them while the spend is live. The chain and the
    /// mempool then settle them exactly as they would have without the
    /// restart. The spend counter continues above the restored numbers, so a
    /// new spend never shares one with a restored verdict (compare-and-release
    /// stays sound).
    ///
    /// A missing file is a first run. A file that EXISTS but cannot be read or
    /// parsed SEALS the lease (round 19): the spends it described may still be
    /// live in the mempool, so a lease that started empty would let a writer
    /// reselect their inputs, or a second TAKE draw another mojo. Nothing
    /// parks until the operator fixes or removes the file and restarts the
    /// node, and nothing is written over it meanwhile (it is left for
    /// recovery); the log at startup says so.
    ///
    /// `money` is the payer of the wallet this file belongs to (stage 4
    /// design §4.4): the file lives beside that wallet's identity and is
    /// restored as the wallet loads, so a parking it holds with no payer
    /// recorded, as every parking an older node wrote, is that wallet's. It
    /// is a puzzle hash, public, and it is named before the file is read, so
    /// a lease the file seals knows it too.
    pub fn restore(&self, path: &std::path::Path, money: Payer) {
        *self.money.lock().unwrap() = Some(money);
        let read = match std::fs::read(path) {
            Ok(bytes) => {
                // 🔒 A file an older build wrote was left to the umask, and
                // one the lease then seals is never rewritten: tightened
                // here, whatever it holds. A failure is said and changes
                // nothing else.
                if let Err(e) = crate::private_file::tighten_private(path) {
                    eprintln!("⛓️ wallet lease: could not make {} readable by its owner only ({e})", path.display());
                }
                match serde_json::from_slice::<LeaseFile>(&bytes) {
                    Ok(file) => self
                        .load(&file, Instant::now())
                        .map(|counts| (file.spends, counts, file.list_me.is_none()))
                        .map_err(|e| format!("{} holds a {e}", path.display())),
                    Err(e) => Err(format!("{} is unreadable ({e})", path.display())),
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((0, (0, 0), false)),
            Err(e) => Err(format!("cannot read {}: {e}", path.display())),
        };
        match read {
            Ok((_, (0, 0), _)) => {}
            Ok((spends, (parked, settling), unmarked)) => println!(
                "⛓️ wallet lease: {parked} coin(s) still parked and {settling} spend(s) still settling from the last run (spends up to #{spends}); the chain and the mempool settle them{}",
                if unmarked {
                    ". An older build wrote the file, which does not say which spends were a listing's or a knock's: none of them is sent again while LIST ME is off"
                } else {
                    ""
                }
            ),
            Err(why) => {
                eprintln!(
                    "⛓️ wallet lease: {why}. SEALED: no spend leaves this node until the file is fixed or removed and the node restarted, since the spends it recorded may still be live"
                );
                *self.sealed.lock().unwrap() = Some(why);
                return;
            }
        }
        *self.store.lock().unwrap() = Some(path.to_path_buf());
    }

    /// Merge a stored parking into the lease (see [`WalletLease::restore`]):
    /// how many coins it parked and how many spends it had settling (round
    /// 10: each numbered inside the counter and neither parked nor listed
    /// twice, with inputs, a spent height and a readable bundle). Checked
    /// WHOLE before anything is taken, so a
    /// file that fails any check leaves the lease untouched and seals it: what
    /// it recorded is unknown, not forgotten. The checks (#245 review, round
    /// 21): the version this node writes; every coin id well formed and listed
    /// once; every spend number in `1..=spends`, so the counter the lease
    /// continues from really is above every restored number — a file whose
    /// counter had fallen behind its entries would hand a new spend a restored
    /// number, and one verdict would then release both (compare-and-release
    /// relies on the numbers being distinct). Every payer a bundle or a
    /// settling spend names is well formed too (stage 4 design §4.4), parsed
    /// in the same check; one that names none is the money address's.
    ///
    /// A parked spend whose saved bundle pays no fee is let go here. Every
    /// spend up to v0.56.0 was one, and Chia's farmers have left them out of
    /// their blocks since December 2026, while a mempool with room still
    /// takes them: the peers would call such a spend live for ever, and its
    /// coin, and the key that paid for it, would wait on it as long. Its
    /// coins read as dropped ([`LeaseWord::Dropped`]), so a write it carried
    /// is made again with a fee, and a GIVE made after one that was let go
    /// spends the same coins (`chia_faucet::pick_give_coins`): should a full
    /// node still hold the old one, the chain can never take both. One that
    /// is settling landed, and stays.
    fn load(&self, file: &LeaseFile, now: Instant) -> Result<(usize, usize), String> {
        if file.v != 1 {
            return Err(format!("version {} this node does not read (it writes version 1)", file.v));
        }
        let mut parked = Vec::with_capacity(file.parked.len());
        let mut seen = HashSet::with_capacity(file.parked.len());
        for entry in &file.parked {
            let id = parse_coin_id(&entry.coin).ok_or_else(|| format!("malformed parked coin id {:?}", entry.coin))?;
            if entry.spend == 0 || entry.spend > file.spends {
                return Err(format!(
                    "parked coin {:?} numbered #{} outside its spend counter #{} (spends run 1..=counter)",
                    entry.coin, entry.spend, file.spends
                ));
            }
            if !seen.insert(id) {
                return Err(format!("parked coin {:?} listed twice", entry.coin));
            }
            parked.push((id, entry.spend, entry.seen_at));
        }
        let incoming = match file.incoming.as_deref() {
            Some(hex_id) => Some(parse_coin_id(hex_id).ok_or_else(|| format!("malformed incoming coin id {hex_id:?}"))?),
            None => None,
        };
        let mut bundles = Vec::with_capacity(file.bundles.len());
        for entry in &file.bundles {
            if !parked.iter().any(|(_, spend, _)| *spend == entry.spend) {
                return Err(format!("bundle for spend #{} that parks no coin", entry.spend));
            }
            let bytes = hex::decode(&entry.bundle).map_err(|e| format!("malformed bundle for spend #{}: {e}", entry.spend))?;
            let bundle = SpendBundle::from_bytes(&bytes).map_err(|e| format!("unreadable bundle for spend #{}: {e}", entry.spend))?;
            let payer = parse_payer(entry.payer.as_deref()).map_err(|bad| format!("malformed payer {bad:?} for spend #{}", entry.spend))?;
            bundles.push((entry.spend, Pushed { bundle, payer }));
        }
        let mut settling: Vec<(u64, Settling)> = Vec::with_capacity(file.settling.len());
        for entry in &file.settling {
            if entry.spend == 0 || entry.spend > file.spends {
                return Err(format!(
                    "settling spend #{} outside its spend counter #{} (spends run 1..=counter)",
                    entry.spend, file.spends
                ));
            }
            if parked.iter().any(|(_, spend, _)| *spend == entry.spend) || settling.iter().any(|(spend, _)| *spend == entry.spend) {
                return Err(format!("settling spend #{} listed as parked too, or twice", entry.spend));
            }
            if entry.coins.is_empty() || entry.spent_at == 0 {
                return Err(format!("settling spend #{} with no inputs or no spent height", entry.spend));
            }
            let mut coins = Vec::with_capacity(entry.coins.len());
            for c in &entry.coins {
                let coin_id = parse_coin_id(&c.coin).ok_or_else(|| format!("malformed settling coin id {:?}", c.coin))?;
                coins.push(ParkedInput { coin_id, seen_at: c.seen_at });
            }
            let bytes = hex::decode(&entry.bundle).map_err(|e| format!("malformed bundle for settling spend #{}: {e}", entry.spend))?;
            let bundle = SpendBundle::from_bytes(&bytes).map_err(|e| format!("unreadable bundle for settling spend #{}: {e}", entry.spend))?;
            let payer =
                parse_payer(entry.payer.as_deref()).map_err(|bad| format!("malformed payer {bad:?} for settling spend #{}", entry.spend))?;
            settling.push((entry.spend, Settling { coins, spent_at: entry.spent_at, bundle, payer }));
        }
        // The records of our own spends (stage 4 design §10). They hold no
        // live spend, so a malformed coin id among them seals nothing: the
        // records are left out whole, and with them the word that a listing
        // looked, so the next look adopts what it finds.
        let own_file: Option<Vec<(Bytes32, bool)>> =
            file.own_spends.iter().map(|entry| parse_coin_id(&entry.coin).map(|coin| (coin, entry.once))).collect();
        if own_file.is_none() {
            eprintln!("⛓️ wallet lease: its records of this station's own spends hold a malformed coin id; they start afresh");
        }
        // What the saved bundles spend at their payers' own addresses is ours
        // too, recorded or not: a file an older build wrote has no records.
        let money = *self.money.lock().unwrap();
        let mut own_saved: Vec<Bytes32> = Vec::new();
        for (bundle, payer) in bundles
            .iter()
            .map(|(_, pushed)| (&pushed.bundle, pushed.payer))
            .chain(settling.iter().map(|(_, s)| (&s.bundle, s.payer)))
        {
            if let Some(payer) = payer {
                own_saved.extend(own_inputs(bundle, payer, money));
            }
        }
        {
            let mut own = self.own.lock().unwrap();
            if let Some(coins) = own_file {
                own.watching |= file.own_watching;
                for (coin, once) in coins {
                    if own.at(&coin).is_none() {
                        own.note(coin, once);
                    }
                }
            }
            for coin in own_saved {
                if own.at(&coin).is_none() {
                    own.note(coin, false);
                }
            }
        }
        let unpaid: HashSet<u64> =
            bundles.iter().filter(|(_, pushed)| crate::chia_resolve::bundle_fee(&pushed.bundle.coin_spends) == Some(0)).map(|(spend, _)| *spend).collect();
        if !unpaid.is_empty() {
            println!(
                "⛓️ wallet lease: {} spend(s) an older version sent paid no fee, which Chia's farmers no longer take: let go, and their coins are free again",
                unpaid.len()
            );
            let words: Vec<(Bytes32, LeaseWord)> =
                parked.iter().filter(|(_, spend, _)| unpaid.contains(spend)).map(|(id, ..)| (*id, LeaseWord::Dropped)).collect();
            self.remember(&words);
            parked.retain(|(_, spend, _)| !unpaid.contains(spend));
            bundles.retain(|(spend, _)| !unpaid.contains(spend));
        }
        {
            let mut pending = self.pending.lock().unwrap();
            for (id, spend, seen_at) in &parked {
                pending.entry(*id).or_insert(Parked { at: now, spend: *spend, seen_at: *seen_at });
            }
            let mut kept = self.bundles.lock().unwrap();
            for (spend, pushed) in bundles {
                kept.entry(spend).or_insert(pushed);
            }
        }
        let settling_count = settling.len();
        // LIST ME's marks, for the spends the file holds: a number it holds
        // no spend for marks nothing, and is left out.
        //
        // 📖 A file with no marks in it at all is an older build's, and says
        // nothing of what its spends were. On a test network such a build
        // wrote the listing and the knocks with no word from the player,
        // and a spend of theirs still parked here would go to the peers
        // again after an UNLIST ME. None can be told from a beacon's or a
        // dish's, so every spend the file holds is marked ([`Resend`]), and
        // the next save names them.
        {
            let mut listed = self.listed.lock().unwrap();
            match &file.list_me {
                Some(marked) => {
                    for spend in marked {
                        if parked.iter().any(|(_, held, _)| held == spend) || settling.iter().any(|(held, _)| held == spend) {
                            listed.insert(*spend);
                        }
                    }
                }
                None => {
                    listed.extend(parked.iter().map(|(_, spend, _)| *spend));
                    listed.extend(settling.iter().map(|(spend, _)| *spend));
                }
            }
        }
        {
            let mut kept = self.settling.lock().unwrap();
            for (spend, s) in settling {
                kept.entry(spend).or_insert(s);
            }
        }
        self.spends.fetch_max(file.spends, std::sync::atomic::Ordering::Relaxed);
        if let Some(incoming) = incoming {
            *self.incoming.lock().unwrap() = Some(incoming);
        }
        Ok((parked.len(), settling_count))
    }

    /// Write the parking to the store, if [`WalletLease::restore`] named one:
    /// after every change, synchronously, through a temporary file and a
    /// rename, so the file on disk is always a whole snapshot. In memory only
    /// (no store named, as in tests) there is nothing to do. The changes that
    /// ADD parking treat a failed write as fatal to their spend (see
    /// [`WalletLease::park`]); the ones that remove it log it
    /// ([`WalletLease::persist_or_log`]).
    fn persist(&self) -> std::io::Result<()> {
        let store = self.store.lock().unwrap();
        let Some(path) = store.as_ref() else { return Ok(()) };
        let bytes = serde_json::to_vec_pretty(&self.snapshot()).map_err(std::io::Error::other)?;
        write_replacing(path, &bytes)
    }

    /// Save after a change that only REMOVES parking: a failed write leaves the
    /// file over-parked (a coin the chain has settled), which the next change
    /// rewrites and a restart reconciles away. Never under-parked, so it is
    /// safe to log and carry on.
    fn persist_or_log(&self, change: &str) {
        if let Err(e) = self.persist() {
            eprintln!(
                "⛓️ wallet lease: could not save the parking after {change}: {e}; the file keeps the previous parking until the next change saves"
            );
        }
    }

    fn snapshot(&self) -> LeaseFile {
        let incoming = (*self.incoming.lock().unwrap()).map(hex::encode);
        let pending = self.pending.lock().unwrap();
        let mut parked: Vec<ParkedCoin> =
            pending.iter().map(|(id, p)| ParkedCoin { coin: hex::encode(id), spend: p.spend, seen_at: p.seen_at }).collect();
        parked.sort_by(|a, b| (a.spend, &a.coin).cmp(&(b.spend, &b.coin)));
        // A bundle the wire cannot encode is left out, and its payer with it:
        // its coins stay parked, and after a restart its spend counts as the
        // money address's (see `outgoing_pending_for`, on a payer lost).
        let mut bundles: Vec<ParkedBundle> = self
            .bundles
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(spend, pushed)| {
                pushed.bundle.to_bytes().ok().map(|bytes| ParkedBundle {
                    spend: *spend,
                    bundle: hex::encode(bytes),
                    payer: pushed.payer.map(|p| p.hex()),
                })
            })
            .collect();
        bundles.sort_by_key(|b| b.spend);
        let settling: Vec<SettlingSpend> = self
            .settling
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(spend, s)| {
                s.bundle.to_bytes().ok().map(|bytes| SettlingSpend {
                    spend: *spend,
                    spent_at: s.spent_at,
                    coins: s.coins.iter().map(|c| SettlingCoin { coin: hex::encode(c.coin_id), seen_at: c.seen_at }).collect(),
                    bundle: hex::encode(bytes),
                    payer: s.payer.map(|p| p.hex()),
                })
            })
            .collect();
        let (own_watching, own_spends) = {
            let own = self.own.lock().unwrap();
            (own.watching, own.coins.iter().map(|(coin, once)| OwnSpend { coin: hex::encode(coin), once: *once }).collect())
        };
        // LIST ME's marks of the spends this snapshot holds, parked or
        // settling: the mark of a spend the lease let go has nothing left to
        // hold back.
        let list_me: Vec<u64> = self
            .listed
            .lock()
            .unwrap()
            .iter()
            .copied()
            .filter(|spend| parked.iter().any(|p| p.spend == *spend) || settling.iter().any(|s| s.spend == *spend))
            .collect();
        LeaseFile {
            v: 1,
            spends: self.spends.load(std::sync::atomic::Ordering::Relaxed),
            parked,
            incoming,
            bundles,
            settling,
            own_watching,
            own_spends,
            list_me: Some(list_me),
        }
    }

    /// Compare the spent coins the chain lists at a listing's key, `spent`,
    /// with the lease's records of its own spends (stage 4 design §10), and
    /// return the ones no spend of this lease consumed: spent by another
    /// holder of the key, which is another copy of this station. The caller
    /// hands every spent coin of a WHOLE listing of the key, of any amount:
    /// only the key's holders can spend a coin there, whoever paid it in.
    ///
    /// Each coin is told of once: the ones returned are adopted into the
    /// records and saved, so the next look is silent about them and the
    /// writer goes on. The first look under a lease file tells of none: the
    /// records may be short of what this station spent before they were
    /// kept (an older build's spends, a lease file removed), so it adopts
    /// every spent coin and only starts the watch. A save that fails is
    /// logged, and the adoption holds in memory; the file then reads as
    /// before, and a restart tells of the same coins once more, which the
    /// pause counts once by the coin it was told of.
    ///
    /// The records are all this goes by, so a spend of this station's own
    /// that they do not hold reads as another copy's, once: after a lease
    /// file put back from an earlier copy of itself (a restored backup, or a
    /// save a power cut lost), after a spend that was in a mempool when the
    /// lease file was lost or that an older build's lease let go as dropped
    /// and that landed after all, and after a push every peer refused
    /// ([`WalletLease::unpark`] takes its record back) that a peer relayed
    /// all the same. Each costs one pause, and no money. A station stopped
    /// between this adoption's save and the pause's own loses the telling:
    /// the coins are adopted, and nothing pauses for them.
    pub fn foreign_spends(&self, spent: &[Bytes32]) -> Vec<Bytes32> {
        let (first_look, unknown) = {
            let mut own = self.own.lock().unwrap();
            let unknown: Vec<Bytes32> = spent.iter().filter(|coin| own.at(coin).is_none()).copied().collect();
            let first_look = !own.watching;
            if unknown.is_empty() && !first_look {
                return Vec::new();
            }
            own.watching = true;
            for coin in &unknown {
                own.note(*coin, false);
            }
            (first_look, unknown)
        };
        self.persist_or_log("a look at a listing key's spent coins");
        if first_look {
            Vec::new()
        } else {
            unknown
        }
    }

    /// Did exactly one spend of this lease consume `coin`, as far as its
    /// records of its own spends go (stage 4 design §10)? What the listing's
    /// verdict asks of a write's one coin once the chain lists it spent with
    /// the write's own coin nowhere: with one spend of ours alone on the
    /// coin, the spend that took it was not ours. `false` for a coin a
    /// second spend of ours parked, one taken from a saved bundle or
    /// adopted, and one the records never held or have forgotten, since any
    /// of those leaves "another spend of ours" possible.
    pub fn spent_once(&self, coin: &Bytes32) -> bool {
        let own = self.own.lock().unwrap();
        own.at(coin).is_some_and(|at| own.coins[at].1)
    }

    /// Start the watch on a listing key's spent coins afresh, and save: the
    /// next look ([`WalletLease::foreign_spends`]) is a first look again,
    /// which adopts every spent coin it is shown and tells of none. What
    /// the records hold stays. The heartbeat asks this once when the two
    /// hours of a pause for another copy of this station end
    /// ([`renew_watch`], stage 4 design §10): what that copy spent before
    /// then was what the pause was for, and only a spend it makes after the
    /// listing's next write counts as a second time. `Err` when the save
    /// failed: the file still says the watch is the old one, which a
    /// restart would look with, so the caller holds its writes and asks
    /// again.
    pub fn watch_afresh(&self) -> std::io::Result<()> {
        self.own.lock().unwrap().watching = false;
        self.persist()
    }

    /// Settle the parked spends against the chain and the mempool: ask the
    /// chain about every spend past the grace, then release what [`settle`]
    /// says — and judge the spends still SETTLING by the same listing
    /// ([`settling_step`], round 10). Lookups that fail leave their spends
    /// parked, FAIL CLOSED: a coin stays parked until the chain gives an
    /// authoritative answer, however long that takes; nothing here is decided
    /// by the clock. Callers hold the lease gate (every writer does; the
    /// dish's status read takes it for this), and `release` is
    /// compare-and-release besides, so a verdict can never remove a marker
    /// parked after it was formed.
    pub async fn reconcile(&self, client: &impl ChainAccess) {
        self.reconcile_at(crate::chia_network::net(), client, Instant::now()).await
    }

    /// Whether a reconciliation on `net` asks the peers about a parked
    /// spend `payer` pays for, which sends its saved bundle to them again
    /// ([`mempool_probes`]). On a test network, about every spend.
    ///
    /// Off one (stage 4 design §4.5), never about a spend the SSF wallet's
    /// payer pays for, or one with no payer recorded, which is the wallet's
    /// too ([`WalletLease::restore`]): such a spend is one no build sends
    /// there any more, parked by an older build, a memo spend the wallet
    /// paid (§4.5 (1)) or a TAKE into it (§4.5 (4), (5)). A spend any other
    /// key pays for is a burner's, the one kind of memo spend this build
    /// does send off a test network (§13 row 10), and it is asked about as
    /// on a test network. Left out, a burner's bundle that the mempools
    /// dropped would keep its input parked until another spend took that
    /// coin or the bundle ran out ([`ran_out`]), and its key would wait on it
    /// at every later write ([`claim_write::BurnerWait::Held`]). A lease
    /// not told its wallet's payer cannot tell the two kinds apart, and
    /// asks about none.
    ///
    /// "Any other key" reads history, and holds by it: the refusal of
    /// §4.5 (1) is older than the payer's record, so no build has filed
    /// the SSF wallet, this one or one minted before it, as the payer of
    /// a spend off a test network. A build that let a wallet pay there
    /// would make a spend of an earlier wallet's read as a burner's here,
    /// and would have to change this rule first.
    fn asks_the_peers(&self, net: crate::chia_network::ChiaNet, payer: Option<Payer>) -> bool {
        net.is_test() || matches!((payer, *self.money.lock().unwrap()), (Some(paid_by), Some(wallet)) if paid_by != wallet)
    }

    /// [`WalletLease::reconcile`] on `net` at a given instant (the tests'
    /// network and clock).
    pub(crate) async fn reconcile_at(&self, net: crate::chia_network::ChiaNet, client: &impl ChainAccess, now: Instant) {
        let due = self.due_at(now);
        let settling: Vec<(u64, Settling)> = self.settling.lock().unwrap().iter().map(|(spend, s)| (*spend, s.clone())).collect();
        if due.is_empty() && settling.is_empty() {
            return;
        }
        // The settling spends' inputs ride the same listing.
        let mut coins: Vec<Bytes32> = due.iter().flat_map(|d| d.coins.iter().map(|c| c.coin_id)).collect();
        coins.extend(settling.iter().flat_map(|(_, s)| s.coins.iter().map(|c| c.coin_id)));
        coins.sort();
        coins.dedup();
        // One listing for every parked coin, paged like every chain listing:
        // follow the cursor, and if it is still cut short at the cap (or
        // truncated with no cursor), the listing is INCOMPLETE and a spend with
        // a coin it left out is kept. A complete listing settles the coins it
        // leaves out only from the height it was judged at (the lowest over
        // its pages; none, once a page came undated): see [`settle`].
        let mut records = Vec::new();
        let mut cursor: Option<String> = None;
        let mut pages = 0usize;
        let mut judged_at: Option<u32> = None;
        let mut undated = false;
        let complete = loop {
            let listing = match client.coin_records_by_names(coins.clone(), true, cursor.take()).await {
                Ok(listing) => listing,
                Err(e) => {
                    eprintln!("⛓️ wallet lease: coin lookup {e}; parked coins stay parked");
                    return;
                }
            };
            pages += 1;
            records.extend(listing.records);
            match listing.judged_at {
                Some(height) => judged_at = Some(judged_at.map_or(height, |lowest| lowest.min(height))),
                None => undated = true,
            }
            let truncated = listing.truncated;
            match listing.next_cursor {
                Some(next) if truncated => {
                    if pages >= MAX_RECONCILE_PAGES {
                        break false;
                    }
                    cursor = Some(next);
                }
                _ => break !truncated,
            }
        };
        let mut spent_on_chain: HashMap<Bytes32, bool> = records.iter().map(|r| (r.coin.coin_id(), r.spent)).collect();
        let mut spent_heights: HashMap<Bytes32, u32> =
            records.iter().filter(|r| r.spent).map(|r| (r.coin.coin_id(), r.spent_block_index)).collect();
        // The height the listing was judged at for a coin it NAMES (its spent
        // flag stands as of it, cut short or not), and for one it leaves out
        // (which says nothing unless the listing ran to its end).
        let judged = if undated { None } else { judged_at };
        let judged_complete = if complete { judged } else { None };
        // A spend the chain has closed at its end is dead by the chain's word
        // alone ([`ran_out`]), whoever pays for it and whatever LIST ME says:
        // its bundle does not go to the peers again, since one that saw it
        // before may answer so whatever became of it.
        let mut in_mempool: HashMap<u64, Option<bool>> =
            ran_out(client, &due, &spent_on_chain, judged).await.into_iter().map(|spend| (spend, Some(false))).collect();
        // One liveness question per other spend the chain still lists unspent
        // in full (see `mempool_probes`): its bundle goes to the peers again,
        // and their acks say whether it is live (in a mempool, or taken back)
        // or dead (refused everywhere, so it will never land).
        //
        // 🛑 Off a test network the SSF wallet's saved bundles never go out
        // again, and a burner's do ([`WalletLease::asks_the_peers`]): the
        // spends left out stay parked until the chain lists a coin of
        // theirs spent or gone, or they run out, as any spend the peers are
        // not asked about.
        let after = self.probe_cursor.load(std::sync::atomic::Ordering::Relaxed);
        //
        // 📖 And no bundle of LIST ME's goes out again while LIST ME is off
        // ([`Resend::WhileListed`]), on any network: its spend stays parked
        // the same way.
        let list_me_on = self.list_me_on();
        let asked: Vec<DueSpend> = due
            .iter()
            .filter(|d| !in_mempool.contains_key(&d.spend) && self.asks_the_peers(net, d.payer) && self.sends_again(d.spend, list_me_on))
            .cloned()
            .collect();
        let probes = mempool_probes(&asked, &spent_on_chain, after);
        if let Some((last, _)) = probes.last() {
            self.probe_cursor.store(*last, std::sync::atomic::Ordering::Relaxed);
        }
        for (spend, bundle) in probes {
            let live = match client.spend_live(bundle).await {
                Ok(live) => Some(live),
                Err(e) => {
                    eprintln!("⛓️ wallet lease: liveness of spend #{spend} {e}; spend stays parked");
                    None
                }
            };
            in_mempool.insert(spend, live);
        }
        // A spend called dead is not let go on that word alone: the chain is
        // read once more first ([`second_word`]). A block that took
        // the spend after the listing above was read makes every peer refuse
        // its bundle as a double spend, which reads as dead though the spend
        // landed, and released so it would keep no settling record: T4 would
        // then not know of the landing (stage 4 design §4.3).
        let refused: Vec<Bytes32> = due
            .iter()
            .filter(|d| in_mempool.get(&d.spend).copied().flatten() == Some(false))
            .flat_map(|d| d.coins.iter().map(|c| c.coin_id))
            .collect();
        if !refused.is_empty() {
            let again: Option<HashMap<Bytes32, Option<u32>>> = match client.coin_records_by_names(refused, true, None).await {
                Ok(listing) => Some(listing.records.iter().map(|r| (r.coin.coin_id(), r.spent.then_some(r.spent_block_index))).collect()),
                Err(e) => {
                    eprintln!("⛓️ wallet lease: coin lookup after the peers' refusal {e}; the refused spends stay parked");
                    None
                }
            };
            second_word(&due, again.as_ref(), &mut in_mempool, &mut spent_on_chain, &mut spent_heights);
        }
        let released = settle(&due, &spent_on_chain, &in_mempool, judged_complete);
        let mut words = release_words(&due, &released, &spent_on_chain, &in_mempool);
        // One that another spend outran is over: it is not kept settling, or
        // its other coins, unspent, would read as a reorganization, and be
        // parked again and again.
        let overtaken: Vec<&DueSpend> = due.iter().filter(|d| released.contains(&d.spend) && outrun(&d.coins, &spent_on_chain, &spent_heights, judged)).collect();
        for d in &overtaken {
            println!("⛓️ wallet lease: another spend took a coin of spend #{}; its other coins are free", d.spend);
            words.extend(d.coins.iter().filter(|c| spent_on_chain.get(&c.coin_id) == Some(&false)).map(|c| (c.coin_id, LeaseWord::Dropped)));
        }
        // Round 10: a spend released as SPENT keeps its bundle SETTLING, under
        // the height the chain spent its inputs at, until a listing finds them
        // spent SETTLED_DEPTH deep; one released on the peers' refusal, or on
        // the listing's silence, or parked by an older node without a bundle,
        // is forgotten as before.
        let now_settling: Vec<(u64, Settling)> = due
            .iter()
            .filter(|d| released.contains(&d.spend) && !overtaken.iter().any(|o| o.spend == d.spend))
            .filter_map(|d| {
                let bundle = d.bundle.clone()?;
                let spent_at = d.coins.iter().filter_map(|c| spent_heights.get(&c.coin_id).copied()).max()?;
                Some((d.spend, Settling { coins: d.coins.clone(), spent_at, bundle, payer: d.payer }))
            })
            .collect();
        let mut reparked = Vec::new();
        let mut reclocked: Vec<(u64, u32)> = Vec::new();
        let mut done = Vec::new();
        for (spend, s) in &settling {
            let inputs: Vec<(Option<bool>, Option<u32>)> =
                s.coins.iter().map(|c| (spent_on_chain.get(&c.coin_id).copied(), c.seen_at)).collect();
            // Where this listing says the spend stands now (round 11): the
            // latest height it names any input spent at.
            let current = s.coins.iter().filter_map(|c| spent_heights.get(&c.coin_id).copied()).max();
            match settling_step(s.spent_at, current, &inputs, judged, judged_complete) {
                SettlingStep::Keep => {}
                SettlingStep::Repark => {
                    println!(
                        "⛓️ wallet lease: the block that spent spend #{spend}'s coins at height {} is gone (a reorganization); parked again, {}",
                        s.spent_at,
                        if !self.asks_the_peers(net, s.payer) {
                            "for the chain to settle (no spend is sent again here)"
                        } else if !self.sends_again(*spend, list_me_on) {
                            "for the chain to settle (LIST ME is off, so its spend is not sent again)"
                        } else {
                            "to be pushed again"
                        }
                    );
                    reparked.push(*spend);
                }
                SettlingStep::Reclock(height) => {
                    println!(
                        "⛓️ wallet lease: the chain moved the block that spent spend #{spend}'s coins from height {} to {height} (a reorganization); settling from there",
                        s.spent_at
                    );
                    reclocked.push((*spend, height));
                }
                SettlingStep::Done(spent) => {
                    if spent {
                        // Final: the word SPENT outlives the settling record for
                        // this run, as a release's word does.
                        words.extend(s.coins.iter().map(|c| (c.coin_id, LeaseWord::Spent)));
                    } else {
                        println!("⛓️ wallet lease: spend #{spend}'s coins are on no chain the peers know; forgotten");
                    }
                    done.push(*spend);
                }
            }
        }
        if !released.is_empty() || !reparked.is_empty() || !reclocked.is_empty() || !done.is_empty() {
            self.remember(&words);
            self.retire(&released, now_settling, &reparked, &reclocked, &done, now);
        }
    }
}

/// What a reconciliation does with a spend released as spent and not yet
/// settled (see [`WalletLease`]'s `settling`, #272 review round 10).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SettlingStep {
    /// Nothing decided: judged again next pass.
    Keep,
    /// An input reads UNSPENT on a listing judged at or past the height it
    /// was spent at: the block that held the spend is gone. The spend is
    /// parked again under its number and bundle, so the liveness probe pushes
    /// it again and no writer selects the coin meanwhile.
    Repark,
    /// The listing names the inputs spent at another height: a reorganization
    /// moved the block that holds the spend, with no tick in between seeing
    /// the inputs unspent (round 11). The record follows, and the depth is
    /// measured from the block that holds the spend now.
    Reclock(u32),
    /// Final — `true`: every input spent [`crate::chia_knock::SETTLED_DEPTH`]
    /// deep at the listing's judged height; `false`: the inputs are on no
    /// chain the peers know, absent from a complete listing judged at or past
    /// their own confirmation, so there is nothing to settle and nothing to
    /// push again.
    Done(bool),
}

/// Judge a settling spend, recorded spent at `spent_at`, by a listing:
/// `current` is the latest height the listing names any of its inputs spent
/// at (`None`: none spent), `inputs` each input's spent flag where the listing
/// names it (`None`: absent) with the height the coin was seen confirmed at
/// when selected; `judged` the height the listing was judged at (`None`:
/// undated), `judged_complete` the same only when the listing ran to its end.
/// A listing judged below the spent height, or undated, lists the inputs
/// unspent without proving the block gone (peers behind it); one cut short
/// says nothing of the coins it left out; a coin whose height is unknown is
/// never freed on silence. The depth is measured from the block the listing
/// says holds the spend NOW, never from the first inclusion (round 11: a
/// reorganization can move the block with no tick in between seeing the
/// inputs unspent). Nothing here is decided by the clock.
pub fn settling_step(
    spent_at: u32,
    current: Option<u32>,
    inputs: &[(Option<bool>, Option<u32>)],
    judged: Option<u32>,
    judged_complete: Option<u32>,
) -> SettlingStep {
    if judged.is_some_and(|j| j >= spent_at) && inputs.iter().any(|(spent, _)| *spent == Some(false)) {
        return SettlingStep::Repark;
    }
    let height = current.unwrap_or(spent_at);
    let final_word = |spent: Option<bool>, seen: Option<u32>| match spent {
        Some(true) => judged.is_some_and(|j| crate::chia_knock::settled(height, j)),
        Some(false) => false,
        None => judged_complete.is_some_and(|j| seen.is_some_and(|seen| j >= seen)),
    };
    if !inputs.is_empty() && inputs.iter().all(|(spent, seen)| final_word(*spent, *seen)) {
        return SettlingStep::Done(inputs.iter().all(|(spent, _)| *spent == Some(true)));
    }
    match current {
        Some(moved) if moved != spent_at => SettlingStep::Reclock(moved),
        _ => SettlingStep::Keep,
    }
}

/// Push `bundle`, which consumes `inputs`, with the inputs PARKED FIRST (#245
/// review, round 9). The three outcomes of a push, and what each leaves:
///   - accepted (`Ok`): the inputs stay parked until the chain or the mempool
///     settles the spend ([`WalletLease::reconcile`]);
///   - refused by the chain source ([`ChainError::Refused`], surfaced as
///     [`PushError::Rejected`]): it holds nothing of the spend, so the inputs
///     are handed back at once;
///   - a transport error (a timeout above all, [`ChainError::Unanswered`],
///     surfaced as [`PushError::Unanswered`]): INDETERMINATE — the request may
///     have reached the chain and the spend
///     may be in the mempool while the chain still lists the inputs unspent —
///     so the inputs stay parked and reconciliation settles them (dropped: free
///     again after the grace; landed: gone with the confirmation).
/// Parking only on success, as the writers first did, left the third case
/// free for the next writer to select and double-spend. The two errors are
/// told apart so a caller answering a user can say which happened: only a
/// rejection proves that nothing was spent (#245 review, round 14).
///
/// Callers hold the lease gate. For the dish's TAKE the input is the FAUCET
/// coin, not ours: parking it keeps a second TAKE off it the same way.
///
/// `payer` is who pays for the spend ([`Payer`], stage 4 design §4.4),
/// parked with it in the same write: the key that signs it, or for the
/// dish's TAKE, which no key signs, the money address it pays into. A
/// required argument with no default, on every way to park outside the
/// tests, so no caller parks a spend without saying whose it is.
pub async fn push_parked<I: Into<ParkedInput>>(
    client: &impl ChainAccess,
    payer: Payer,
    bundle: SpendBundle,
    inputs: impl IntoIterator<Item = I>,
) -> Result<(), PushError> {
    push_parked_with(&WALLET_LEASE, client, payer, bundle, inputs).await
}

/// [`push_parked`] against a given lease (the process-wide one in production;
/// tests bring their own). The parking comes FIRST and must be saved: a lease
/// that cannot park (sealed, or its file unwritable) means the spend never
/// leaves, since a restart would forget it (#245 review, round 19). Each
/// input carries the height its coin was seen confirmed at when the caller
/// has it ([`ParkedInput`]); a bare coin id parks without one.
pub async fn push_parked_with<I: Into<ParkedInput>>(
    lease: &WalletLease,
    client: &impl ChainAccess,
    payer: Payer,
    bundle: SpendBundle,
    inputs: impl IntoIterator<Item = I>,
) -> Result<(), PushError> {
    push_parked_as(lease, client, payer, Resend::Always, bundle, inputs).await
}

/// [`push_parked_with`], saying when the saved bundle may go to the peers
/// again ([`Resend`]): [`Resend::WhileListed`] for a listing's write and a
/// knock's, which the player's LIST ME allowed and which stop being sent
/// with it.
pub async fn push_parked_as<I: Into<ParkedInput>>(
    lease: &WalletLease,
    client: &impl ChainAccess,
    payer: Payer,
    resend: Resend,
    bundle: SpendBundle,
    inputs: impl IntoIterator<Item = I>,
) -> Result<(), PushError> {
    let parking = lease.park_with_bundle_as(inputs, &bundle, payer, resend).map_err(PushError::NotSent)?;
    match client.push_tx(bundle).await {
        Ok(()) => Ok(()),
        Err(ChainError::Refused(why)) => {
            lease.unpark(&parking);
            Err(PushError::Rejected(why))
        }
        Err(ChainError::Unanswered(e)) => Err(PushError::Unanswered(e)),
    }
}

/// How a push through [`push_parked`] failed, and what it left behind.
#[derive(Debug)]
pub enum PushError {
    /// The chain source refused the spend (its reason inside; the text gives
    /// it without the peers' addresses, or says that the chain is busy or
    /// slow, [`refusal_names`], [`refusal_waits`]): it holds nothing of the
    /// spend, and the inputs were handed back. Nothing was
    /// spent, so the action can be refused outright and tried again.
    Rejected(String),
    /// The chain source did not answer (a timeout, a dropped connection): the bundle
    /// may be in the mempool all the same, so the inputs stay parked until
    /// reconciliation settles the spend. NOT a refusal: a caller that reported
    /// it as one would let its user spend again, from other coins, while the
    /// first spend is still live.
    Unanswered(anyhow::Error),
    /// The spend never left: the lease would not park its inputs (see
    /// [`LeaseError`]), so nothing is parked and nothing was pushed. Like a
    /// rejection, the action can be refused outright (#245 review, round 19).
    NotSent(LeaseError),
}

impl std::fmt::Display for PushError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Rejected(reason) => match refusal_waits(reason) {
                Some(wait) => f.write_str(wait.words()),
                None => write!(f, "push_tx rejected: {}", refusal_names(reason)),
            },
            Self::Unanswered(e) => write!(
                f,
                "push_tx unanswered: {e:#} (the coins it spends stay parked until the chain or the mempool settles them)"
            ),
            Self::NotSent(e) => write!(f, "spend not sent: {e}"),
        }
    }
}

impl std::error::Error for PushError {}

/// Why the lease would not take a parking (see [`WalletLease::park`]): either
/// way nothing is parked and the spend must not leave.
#[derive(Debug)]
pub enum LeaseError {
    /// The previous run's lease file exists but could not be read, so what it
    /// parked is unknown (see [`WalletLease::restore`]). Only the operator
    /// clears this: the file is the one record of spends that may still be
    /// live.
    Sealed(String),
    /// The parking could not be written to the lease file, so a restart would
    /// forget the spend. Nothing was parked; the spend is not sent.
    Unsaved(std::io::Error),
}

impl std::fmt::Display for LeaseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Sealed(why) => write!(
                f,
                "the wallet lease is sealed ({why}); fix or remove wallet_lease.json and restart the node before it spends again"
            ),
            Self::Unsaved(e) => write!(f, "the wallet lease could not be saved ({e}), so the spend was not sent"),
        }
    }
}

impl std::error::Error for LeaseError {}

/// How deep the transaction block that closed a spend at its end must be
/// before the lease lets the spend go ([`ran_out`]): a reorganisation that
/// took the block away would open the spend again.
pub const RUN_OUT_MARGIN: u32 = 10;

/// The due spends that have run out. A block can hold a bundle while the
/// last transaction block below it is under the bundle's end
/// ([`crate::chia_resolve::bundle_ends`]), and blocks that are none can
/// follow one for a while, so the peak's height alone never says that a
/// spend is over. What does is a transaction block at the end or past it,
/// which the headers show ([`ChainAccess::transaction_block`]),
/// [`RUN_OUT_MARGIN`] blocks under the height the listing was `judged` at,
/// with every input of the spend unspent on that listing. Then no block can
/// hold it any more, and every mempool has let it go, so its coins are free.
/// A spend whose headers cannot be read waits for the next pass, and one
/// that names no end never runs out.
async fn ran_out(
    client: &impl ChainAccess,
    due: &[DueSpend],
    spent_on_chain: &HashMap<Bytes32, bool>,
    judged: Option<u32>,
) -> Vec<u64> {
    let Some(deep) = judged.and_then(|judged| judged.checked_sub(RUN_OUT_MARGIN)) else { return Vec::new() };
    let mut past: Vec<(u32, u64)> = due
        .iter()
        .filter(|d| !d.coins.is_empty() && d.coins.iter().all(|c| spent_on_chain.get(&c.coin_id) == Some(&false)))
        .filter_map(|d| Some((crate::chia_resolve::bundle_ends(&d.bundle.as_ref()?.coin_spends)?, d.spend)))
        .filter(|(ends, _)| *ends <= deep)
        .collect();
    past.sort_unstable();
    // The block that closed the latest end closed every earlier one too, so
    // one question is enough as a rule.
    while let Some((latest, _)) = past.last().copied() {
        match client.transaction_block(latest, deep).await {
            Ok(Some(_)) => break,
            Ok(None) => past.retain(|(ends, _)| *ends < latest),
            Err(e) => {
                eprintln!("⛓️ wallet lease: whether spends past their end have run out {e}; they stay parked");
                past.clear();
            }
        }
    }
    past.into_iter().map(|(_, spend)| spend).collect()
}

/// How many spends one reconciliation asks the peers about (one re-push
/// each); the rest wait for the next pass. Spends in flight are one per writer
/// action, so the bound is rarely reached, and it keeps a pass under the lease
/// short whatever is parked (#245 review, round 11).
pub const MAX_MEMPOOL_PROBES: usize = 8;

/// Which due spends need the peers' word on liveness, and the bundle to ask
/// with: a spend EVERY input of which the chain still lists unspent, and whose
/// bundle the lease kept. One with a spent input is settled without the
/// question (confirmed, or dead to another spend of that coin); one with an
/// input the listing left out is settled by whether the listing was complete;
/// one without a bundle (parked by an older node) waits for the chain. One
/// probe per spend, at most [`MAX_MEMPOOL_PROBES`].
///
/// The window ROTATES (#245 review, round 13): it opens at the first eligible
/// spend numbered above `after` — the last spend the previous pass asked about
/// — and wraps around to the oldest, so when more spends wait in the mempool
/// than one pass covers, every later spend is still reached on a later pass
/// and none is starved of the verdict that would release its coins.
pub fn mempool_probes(
    due: &[DueSpend],
    spent_on_chain: &HashMap<Bytes32, bool>,
    after: u64,
) -> Vec<(u64, SpendBundle)> {
    let eligible: Vec<(u64, SpendBundle)> = due
        .iter()
        .filter(|d| !d.coins.is_empty() && d.coins.iter().all(|c| spent_on_chain.get(&c.coin_id) == Some(&false)))
        .filter_map(|d| d.bundle.as_ref().map(|b| (d.spend, b.clone())))
        .collect();
    let start = eligible.iter().position(|(spend, _)| *spend > after).unwrap_or(0);
    eligible[start..]
        .iter()
        .chain(eligible[..start].iter())
        .cloned()
        .take(MAX_MEMPOOL_PROBES)
        .collect()
}

/// The chain's second word on the spends the peers called dead or that ran
/// out ([`ran_out`]; `in_mempool` holds `Some(false)` for each), before any
/// is released on that word: `again` is a second listing of those spends'
/// inputs, read after the peers answered (each coin it names, with the
/// height it was
/// spent at, or none for one unspent; `None`: it could not be read).
///
/// The first listing named every input of such a spend unspent. A block
/// that took the spend between that listing and the question makes every
/// peer refuse the bundle as a double spend, which is a final refusal, and
/// the spend would be released as dropped and forgotten though it landed.
/// So where the second listing names an input spent, the chain's word
/// stands for it: [`settle`] releases the spend as spent, and it is kept
/// settling under that height, as any spend that landed. The peers' word
/// stands only for a spend whose every input the second listing still names
/// unspent. A spend the second listing could not be read for, or leaves an
/// input out of, is unasked again (`None`), so it stays parked and the next
/// pass judges it from its own listing.
pub fn second_word(
    due: &[DueSpend],
    again: Option<&HashMap<Bytes32, Option<u32>>>,
    in_mempool: &mut HashMap<u64, Option<bool>>,
    spent_on_chain: &mut HashMap<Bytes32, bool>,
    spent_heights: &mut HashMap<Bytes32, u32>,
) {
    let refused: Vec<&DueSpend> = due.iter().filter(|d| in_mempool.get(&d.spend).copied().flatten() == Some(false)).collect();
    for d in refused {
        let Some(again) = again else {
            in_mempool.insert(d.spend, None);
            continue;
        };
        let spent: Vec<(Bytes32, u32)> = d.coins.iter().filter_map(|c| again.get(&c.coin_id).copied().flatten().map(|at| (c.coin_id, at))).collect();
        if !spent.is_empty() {
            for (coin, at) in spent {
                spent_on_chain.insert(coin, true);
                spent_heights.insert(coin, at);
            }
        } else if !d.coins.iter().all(|c| again.contains_key(&c.coin_id)) {
            in_mempool.insert(d.spend, None);
        }
    }
}

/// Which parked spends to release, from what the chain and the mempool said.
/// Per spend: any input SPENT on chain → the spend confirmed (or lost that coin
/// to another spend, which kills ours), so it is released and its other coins
/// are free or gone. An input the listing does not mention → gone only if the
/// listing was COMPLETE and judged at or above the height that input was seen
/// confirmed at (`judged_at`; `None` for a listing cut short or undated): the
/// chain, read where the coin was known to stand, has no such coin, so no live
/// spend of it and nothing to double-spend. Kept when the listing was cut
/// short, which says nothing about what it left out; when it was judged
/// below that height (two peers still syncing know nothing of a coin created
/// above their view, while its spend may be live on the chain ahead of them,
/// #271 review, round 17); or when the input's height is unknown (parked by
/// an older node). Every input UNSPENT → the peers decide, or the end its
/// bundle names ([`ran_out`]): the spend is dead (`Some(false)`) → released;
/// live, or not asked (`None`) → stays parked.
pub fn settle(
    due: &[DueSpend],
    spent_on_chain: &HashMap<Bytes32, bool>,
    in_mempool: &HashMap<u64, Option<bool>>,
    judged_at: Option<u32>,
) -> Vec<u64> {
    due.iter()
        .filter(|d| {
            let states: Vec<(Option<bool>, Option<u32>)> =
                d.coins.iter().map(|c| (spent_on_chain.get(&c.coin_id).copied(), c.seen_at)).collect();
            if states.iter().any(|(s, _)| *s == Some(true)) {
                return true;
            }
            if states.iter().any(|(s, _)| s.is_none()) {
                let Some(judged) = judged_at else { return false };
                return states.iter().filter(|(s, _)| s.is_none()).all(|(_, seen)| seen.is_some_and(|seen| judged >= seen));
            }
            in_mempool.get(&d.spend).copied().flatten() == Some(false)
        })
        .map(|d| d.spend)
        .collect()
}

/// Did ANOTHER spend take a coin out of `coins`, the inputs of one of ours? A
/// block takes all inputs of a spend or none, so ours is not the one that
/// landed when the listing, judged at or past the height it names one input
/// spent at, still names another one unspent. It never can land now, short of
/// a reorganization, and even then the coins are only ours. That is how a
/// player's taking back of an offer ends when somebody took the offer first
/// (chia_offer.rs): the coin that was on offer is spent, and the one that was
/// to pay the fee is not.
fn outrun(coins: &[ParkedInput], spent_on_chain: &HashMap<Bytes32, bool>, spent_heights: &HashMap<Bytes32, u32>, judged: Option<u32>) -> bool {
    coins.iter().any(|c| spent_heights.get(&c.coin_id).is_some_and(|spent_at| judged.is_some_and(|j| j >= *spent_at)))
        && coins.iter().any(|c| spent_on_chain.get(&c.coin_id) == Some(&false))
}

/// Why each coin of the spends [`settle`] released goes: SPENT when the chain
/// listed an input of its spend spent, DROPPED when every input was unspent and
/// the peers refused the bundle or it ran out. A spend released on the
/// listing's silence
/// alone (its coins absent at a height they were known at) gets no word — such
/// a coin reads as unknown, which kills nothing (#231 P6b, #272 review round 2).
pub fn release_words(
    due: &[DueSpend],
    released: &[u64],
    spent_on_chain: &HashMap<Bytes32, bool>,
    in_mempool: &HashMap<u64, Option<bool>>,
) -> Vec<(Bytes32, LeaseWord)> {
    let mut out = Vec::new();
    for d in due.iter().filter(|d| released.contains(&d.spend)) {
        let word = if d.coins.iter().any(|c| spent_on_chain.get(&c.coin_id) == Some(&true)) {
            LeaseWord::Spent
        } else if in_mempool.get(&d.spend).copied().flatten() == Some(false) {
            LeaseWord::Dropped
        } else {
            continue;
        };
        out.extend(d.coins.iter().map(|c| (c.coin_id, word)));
    }
    out
}

impl Default for WalletLease {
    fn default() -> Self {
        Self::new()
    }
}

/// Find our largest UNSPENT coin — the one to spend-to-self — skipping coins a
/// spend is already pending for, or settling ([`WalletLease::is_taken`]: a
/// coin the chain listed spent can read unspent again after a reorganization,
/// and the lease then parks and pushes its spend again rather than a writer
/// taking it), with the height it was seen confirmed at, which its parking
/// records. `None` if unfunded.
///
/// Every page of the listing is read, up to the bound every wallet listing
/// shares (`chia_faucet::MAX_FAUCET_PAGES`): the first page can hold only
/// parked coins while a free one sits on the next, and a one-page read then
/// called a funded wallet unfunded (#245 review, round 9).
pub async fn find_spendable_coin(
    client: &impl ChainAccess,
    puzzle_hash: Bytes32,
) -> Result<Option<crate::chia_faucet::FaucetCoin>> {
    find_spendable_coin_on(&WALLET_LEASE, client, puzzle_hash).await
}

/// [`find_spendable_coin`] against a given lease: the process-wide one in
/// production, a test's own on the mock chain. The coins skipped are the
/// ones `lease` holds, so a writer on that lease never takes a coin its own
/// spends still hold.
pub async fn find_spendable_coin_on(
    lease: &WalletLease,
    client: &impl ChainAccess,
    puzzle_hash: Bytes32,
) -> Result<Option<crate::chia_faucet::FaucetCoin>> {
    let listing = crate::chia_faucet::unspent_at(client, puzzle_hash).await?;
    let mut coins: Vec<crate::chia_faucet::FaucetCoin> =
        listing.coins.into_iter().filter(|c| !lease.is_taken(&c.coin.coin_id())).collect();
    if coins.is_empty() && listing.partial {
        eprintln!(
            "⛓️ wallet: no free coin in the first {} pages at {puzzle_hash}; the listing was cut short, so there may be one further on",
            crate::chia_faucet::MAX_FAUCET_PAGES
        );
    }
    // Largest first — the recreated coin keeps the most value for future republishes.
    coins.sort_by_key(|c| std::cmp::Reverse(c.coin.amount));
    Ok(coins.into_iter().next())
}

/// Why the SSF wallet's keys pay for no memo spend on `net`, or `None` on a
/// test network (stage 4 design §4.5 (1)). A memo spend paid by the wallet
/// makes the money coin the parent of the record, so whoever paid RECEIVE
/// is tied to what it pays for. No Phone Book write is the wallet's on any
/// network: the listing, the knocks and the beacon are each written from a
/// key of their own that the lobby dish funds (§13 rows 10 and 12). So the
/// refusal stops no arm of the heartbeat. It is the answer of the one memo
/// builder that still signs with the wallet's key
/// ([`build_publish_bundle`], [`refuse_money_memo`]), which a test network's
/// craps fairness hook alone reaches. The text says what the wallet does
/// not pay for, never whether the node is listed.
pub fn money_memo_refusal(net: crate::chia_network::ChiaNet) -> Option<String> {
    (!net.is_test()).then(|| format!("on {} the SSF wallet pays for no Phone Book write", net.name()))
}

/// The log line for [`money_memo_refusal`], said once per process
/// ([`refuse_money_memo`]): what the node writes off a test network, where
/// the SSF wallet pays for none of it. The listing and the knocks from keys
/// of their own while the player's LIST ME is on (`chia_listing`, stage 4
/// design §4.5 (6)), never a room record (§4.5 (2)), and the beacon from a
/// key of its own where it is turned on. Whether LIST ME is on is that
/// switch's own line.
pub fn money_memo_line(net: crate::chia_network::ChiaNet) -> Option<String> {
    (!net.is_test()).then(|| {
        format!(
            "⛓️ ChiaHub: on {} the SSF wallet pays for no chain write. This node's listing and knocks, while LIST ME is on, and its beacon, where it is lit (the SpacePhone's Network settings, or SSF_CHIA_BEACON=1), are each written from a key of their own that the lobby dish funds. No room record is written there. It still reads the chain.",
            net.name()
        )
    })
}

/// A memo spend refused off a test network: its text is
/// [`money_memo_refusal`]'s.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MoneyMemoRefused(pub String);

impl std::fmt::Display for MoneyMemoRefused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for MoneyMemoRefused {}

/// [`money_memo_refusal`] at a write: `Err` off a test network, and the
/// first refusal in the process logs [`money_memo_line`]. The one memo
/// builder that signs with the SSF wallet's key asks it first
/// ([`build_publish_bundle`]), so no memo spend leaves that key off a test
/// network. The other memo builder, a burner's
/// (`claim_write::build_burner_bundle`, stage 4 design §4.2), does not ask
/// it: it signs with a `BurnerKey` alone and has no network check of its
/// own. What reaches that one is the heartbeat's own arms, on every
/// network: the beacon from B where the operator turned the beacon on, and
/// the listing from P(e) and each knock from K(h) while the player's LIST
/// ME is on (§4.5 (6), `chia_listing`), and on a test network the
/// claim-and-write's self-test hook. The heartbeat asks this once at its
/// start, for the line alone: it holds none of its arms.
pub fn refuse_money_memo(net: crate::chia_network::ChiaNet) -> Result<(), MoneyMemoRefused> {
    static SAID: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let Some(why) = money_memo_refusal(net) else { return Ok(()) };
    if !SAID.swap(true, std::sync::atomic::Ordering::Relaxed) {
        if let Some(line) = money_memo_line(net) {
            println!("{line}");
        }
    }
    Err(MoneyMemoRefused(why))
}

/// Build the SIGNED SpendBundle: spend `coin` back to our own puzzle hash
/// less [`PUBLISH_FEE`], carrying MEMOS = `( hint ciphertext )` (a proper
/// 2-element CLVM list). `Err` for a coin that fee would leave nothing of.
/// Signed for `net` with the synthetic BLS key. The builder of
/// every memo spend the SSF wallet's key pays for, so off a test network it
/// refuses ([`refuse_money_memo`]) before it signs anything. Since stage 4
/// PR 12 no Phone Book write is built here: what is left is a test
/// network's craps fairness hook (`chia_craps_fair`). The other memo
/// builder is a burner's (`claim_write::build_burner_bundle`), which signs
/// with a `BurnerKey` only and lays its memos out as this one does; the
/// listing, the knocks and the beacon are all its.
pub fn build_publish_bundle(
    net: crate::chia_network::ChiaNet,
    chia_sk: &SecretKey,
    coin: Coin,
    hint: Bytes32,
    ciphertext: Bytes,
) -> Result<SpendBundle> {
    refuse_money_memo(net)?;
    let synthetic_sk: SecretKey = chia_sk.derive_synthetic();
    let synthetic_pk: PublicKey = synthetic_sk.public_key();
    let our_ph: Bytes32 = StandardArgs::curry_tree_hash(synthetic_pk).into();

    if coin.amount <= PUBLISH_FEE {
        return Err(anyhow!("a coin of {} mojos cannot pay the fee of {PUBLISH_FEE}", coin.amount));
    }

    let mut ctx = SpendContext::new();
    // MEMOS value = ( hint . ( ciphertext . () ) ) == proper list [hint, ciphertext].
    // The trailing `()` makes it a true 2-element list (not an improper cons pair).
    let memos = ctx
        .memos(&(hint, (ciphertext, ())))
        .map_err(|e| anyhow!("alloc memos: {e:?}"))?;
    let conditions = Conditions::new().create_coin(our_ph, coin.amount - PUBLISH_FEE, memos).reserve_fee(PUBLISH_FEE);
    StandardLayer::new(synthetic_pk)
        .spend(&mut ctx, coin, conditions)
        .map_err(|e| anyhow!("standard-layer spend: {e:?}"))?;
    sign_standard_spends(net, chia_sk, ctx.take())
}

/// A write's bundle carrying `body` under `hint`, built by
/// [`build_publish_bundle`], and the digest its mark keeps of the memo it
/// carries ([`crate::chia_resolve::memo_digest`]): `body` is the spend's
/// second memo byte for byte, the one a reader opens and the writer's verdict
/// checks ([`crate::chia_resolve::child_under_hint`]). The two are made in
/// one place so the digest saved is the one the chain serves
/// (`a_writes_memo_digest_is_the_one_its_readers_take_from_its_spend`): a
/// digest of anything else would make each write of ours a stale row to its
/// own verdict, and have it written again and again. No writer of this build
/// calls it: the listing, the knocks and the beacon are written from burner
/// keys, whose builder is `claim_write`'s. It serves the tests, which write
/// with it what an older build's SSF wallet wrote (with a fee, which that
/// one's did not pay).
#[cfg(test)]
pub fn memo_bundle(net: crate::chia_network::ChiaNet, chia_sk: &SecretKey, coin: Coin, hint: Bytes32, body: Vec<u8>) -> Result<(SpendBundle, Bytes32)> {
    let memo = crate::chia_resolve::memo_digest(&body);
    let bundle = build_publish_bundle(net, chia_sk, coin, hint, Bytes::new(body))?;
    Ok((bundle, memo))
}

/// Sign standard-puzzle coin spends with our SYNTHETIC key for `net` (its
/// consensus constants give the AGG_SIG additional data, so a spend signed
/// for one network is not valid on another) and bundle them. Shared by the
/// presence publisher and the faucet dish's GIVE spend.
pub fn sign_standard_spends(net: crate::chia_network::ChiaNet, chia_sk: &SecretKey, coin_spends: Vec<CoinSpend>) -> Result<SpendBundle> {
    sign_spends_of(net, &[chia_sk], coin_spends)
}

/// [`sign_standard_spends`] for coins of several of our keys: each spend is
/// signed with the one of `chia_sks` whose synthetic key it asks for. A
/// spend that asks for any other is refused, and nothing is signed.
pub fn sign_spends_of(net: crate::chia_network::ChiaNet, chia_sks: &[&SecretKey], coin_spends: Vec<CoinSpend>) -> Result<SpendBundle> {
    let synthetic: Vec<(PublicKey, SecretKey)> = chia_sks
        .iter()
        .map(|sk| {
            let synthetic_sk: SecretKey = sk.derive_synthetic();
            (synthetic_sk.public_key(), synthetic_sk)
        })
        .collect();
    let mut allocator = Allocator::new();
    let constants = AggSigConstants::from(net.constants());
    let required = RequiredSignature::from_coin_spends(&mut allocator, &coin_spends, &constants)
        .map_err(|e| anyhow!("required signatures: {e:?}"))?;
    let mut sigs: Vec<Signature> = Vec::new();
    for req in &required {
        match req {
            RequiredSignature::Bls(bls) => {
                // Standard-puzzle coins require the SYNTHETIC key; chia_bls::sign
                // augments with sk.public_key(), so sign with the synthetic sk.
                let Some((_, synthetic_sk)) = synthetic.iter().find(|(pk, _)| *pk == bls.public_key) else {
                    return Err(anyhow!(
                        "spend requires an unexpected signer key {:?}",
                        bls.public_key
                    ));
                };
                sigs.push(sign(synthetic_sk, bls.message()));
            }
            RequiredSignature::Secp(_) => {
                return Err(anyhow!("unexpected secp signature on a standard spend"));
            }
        }
    }
    let aggregated: Signature = aggregate(&sigs);
    Ok(SpendBundle::new(coin_spends, aggregated))
}

// ── The heartbeat's pace ─────────────────────────────────────────────────────

/// Retry cadence after a FAILED write (the chain unread, no mojo ready in the
/// lobby dish) — frequent enough to pick the write up within minutes, sparse
/// enough not to spam logs.
const HEARTBEAT_RETRY_SECS: u64 = 5 * 60;
/// Loop tick — how often the heartbeat's arms are checked for due writes.
const HEARTBEAT_TICK_SECS: u64 = 60;

// ── #231 P6a: the PER-NODE presence publisher ────────────────────────────────
// One record per node per era, under the node's contact key, with the chain as
// the clock: written once when a new era begins (or the node comes online in
// it) and again when the PUBLIC address set or a reachability flag changes —
// debounced, at most MAX_NODE_WRITES_PER_ERA times an era. Idle writes nothing.
// That is the rule of when a write is due (node_publish_why). The listing's
// step keeps its budget and its debounce and times each write: an era's
// first write goes out at the era's secret slot, after a late start, or at
// once for a station not listed last era, and a change after a jitter
// (stage 4 design §4.3, burner_listing_step).
// The mark of what was written persists in `publish_marks.json` and is set only
// after the push succeeded, so a restart never doubles a write; a failed push
// (no mojo ready in the lobby dish, the peers down) retries on the heartbeat's retry
// cadence. Presence goes first in a tick, before the knocks and the beacon
// (one spend per tick, see the heartbeat's doc comment).

pub const NODE_MARK_FILE: &str = "publish_marks.json";
/// Address-change republishes an era may carry (the once-per-era write excluded).
pub const MAX_NODE_WRITES_PER_ERA: u32 = 8;
/// An address change republishes no sooner than this after the last write.
pub const ADDR_CHANGE_DEBOUNCE_SECS: u64 = 10 * 60;
/// No publish in the last blocks of an era: a spend pushed there could confirm
/// in the next era and be filed under a hint it is not valid for. The guard
/// budgets for how old the agreed height may be
/// ([`crate::chia_resolve::PEAK_MAX_AGE_SECS`], 90 s, about five blocks at
/// 18.75 s each, plus the announcement's own age, at most
/// [`crate::chia_peer_lane::PEAK_FRESH_AGREED`] for an agreed read: eight)
/// AND for how far it may trail the chain: an agreed height is the LOWER of
/// the pair's, up to [`crate::chia_peer_lane::MAX_PEAK_LAG`] blocks behind
/// the higher peer, so a cached height a minute old could otherwise still
/// pass the guard while the chain had entered the next era, and the write be
/// signed for the era before.
pub const ERA_GUARD_BLOCKS: u32 = 8 + crate::chia_peer_lane::MAX_PEAK_LAG;
/// A write the watcher has not seen confirmed on chain after this long is
/// tried again: the peers' acceptance puts a spend in the mempool, and a
/// spend can still be dropped from it. The wallet lease keeps a
/// retry from touching a coin whose spend is still pending, and the
/// listing's writer spends no OTHER coin of its key beside a pending one
/// either: while a spend of the listing key's is in flight or settling, the
/// retry waits (`claim_write::BurnerWait`).
pub const PRESENCE_CONFIRM_TIMEOUT_SECS: u64 = 30 * 60;
/// T2 of stage 4 design §4.3, coming online late: a run whose first agreed
/// peak in an era is already at or past the listing's slot writes the era's
/// first listing after a delay of 0 to this many blocks, about an hour at
/// 18.75 s a block, drawn once for the era ([`ListingClock`]). A run that
/// comes back from an absence ([`AWAY_GAP_BLOCKS`]) with that write's block
/// passed draws the delay afresh.
pub const LATE_START_MAX_BLOCKS: u32 = 192;
/// 🕳️ T2 for a run that was away: how many blocks may lie between two
/// agreed peaks a slot's clock is shown before the run counts as having
/// been away in between: a machine that slept, a lane that was cut off, a
/// listing that was switched off. About ten minutes, well above the
/// heartbeat's one-minute tick and the 90 seconds an agreed peak may age.
/// Back from an absence with its slot (or its late start) passed, a clock
/// draws a late start from the peak it came back at ([`note_peak`]): a
/// write on the first tick after waking would date the waking on the chain.
pub const AWAY_GAP_BLOCKS: u32 = 32;
/// T3 of §4.3, an address or flag change: once the debounce has passed
/// ([`ADDR_CHANGE_DEBOUNCE_SECS`], counted from the last write), the change
/// is written after a further 0 to
/// this many blocks, about ten minutes, drawn once for each new address set
/// ([`ListingClock`]).
pub const CHANGE_JITTER_MAX_BLOCKS: u32 = 32;
/// How many blocks before the era guard ([`ERA_GUARD_BLOCKS`]) a late start
/// (T2) ends at the latest ([`late_due_at`]). A delay drawn near the era's
/// end would otherwise fall in the guard, where nothing is written, and the
/// era would go without its listing; cut to end here, the write still has
/// this many blocks, about ten heartbeat ticks of a minute each, to go out.
pub const LATE_GUARD_MARGIN_BLOCKS: u32 = 32;

/// The Phone Book's words while the era's first listing from a burner key
/// waits for its slot (T1, stage 4 design §4.3), which falls in the era's
/// first day ([`crate::chia_burner::SLOT_BLOCKS`]). Last era's listing is
/// still read then, and the readout shows it listed ([`listing_readout`])
/// once the chain has read it back with the live addresses
/// ([`presence_state_with`]); one the peers accepted but the chain never
/// showed reads outdated beside these words.
const LISTING_SLOT_WORDS: &str = "this edition's listing goes out at a random time in its first day";
/// The words while it waits a late start (T2), at most
/// [`LATE_START_MAX_BLOCKS`] blocks, about an hour.
const LISTING_LATE_WORDS: &str = "this edition's listing goes out at a random time within about an hour";
/// The words while a change waits (T3): the debounce, at most ten minutes
/// from now, then at most [`CHANGE_JITTER_MAX_BLOCKS`] blocks, about ten
/// more.
const LISTING_CHANGE_WORDS: &str = "the new listing goes out at a random time within about 20 minutes";
/// The words while a listing that is due waits for a knock the player waits
/// for ([`AwaitedKnocks`]): at most the half hour a room is waited for. Which
/// of the three, [`behind_a_knock_words`] says.
const LISTING_BEHIND_A_KNOCK_WORDS: &str = "a knock for a room you asked for goes first; your listing goes out in its turn after it";
/// The same while friends still find last week's listing.
const LISTING_BEHIND_A_KNOCK_STILL_WORDS: &str = "a knock for a room you asked for goes first; your listing goes out in its turn after it, and last week's listing still works";
/// The same for one that was sent and is due again, its write being lost.
const LISTING_BEHIND_A_KNOCK_AGAIN_WORDS: &str = "a knock for a room you asked for goes first; your listing is sent again in its turn after it";
/// Why the readout gives no new listing although the address set changed:
/// the era's write budget ([`MAX_NODE_WRITES_PER_ERA`]) is spent. The next
/// era's first write goes out at its slot, not as the era begins (§4.3).
const BURNER_BUDGET_SPENT_WORDS: &str = "this edition's write budget is spent; the next listing goes out in the next edition";
/// Why a listing pending past its timeout is not written again: the lease
/// still holds its spend ([`node_publish_why`]). It names no payer: the
/// spend held may be the burner's or, in the era a station moved to burner
/// keys, the SSF wallet's (§8.3).
const BURNER_SPEND_LIVE_WORDS: &str = "the listing's last spend is still in flight, so it is not written again; the chain settles it";

/// What the node last wrote for its own presence.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct NodePublishMark {
    pub era: u64,
    /// Writes in `era` so far (1 = the era's first).
    pub writes: u32,
    /// [`addrs_signature`] of the published address set.
    pub addrs_sig: String,
    /// Unix seconds of the last successful push.
    pub last_at: u64,
    /// The hint written under, hex (what the operator can look up).
    pub hint: String,
    /// The watcher read this write back from the chain (or no watcher runs,
    /// in which case the peers' acceptance is all there is). Until then
    /// the write is pending and is retried after [`PRESENCE_CONFIRM_TIMEOUT_SECS`].
    #[serde(default)]
    pub confirmed: bool,
    /// 📖 The watcher read this exact write back from the chain. `confirmed`
    /// also ends the retries when no watcher runs (the peers' acceptance is
    /// all there is then); this flag is set by a chain read alone, and it is
    /// what the Phone Book's solid green stands for. A mark an older build
    /// saved reads as not yet seen until the watcher's next read of our key.
    #[serde(default)]
    pub chain_seen: bool,
    /// The parent of the record's own coin, hex: the coin whose spend made the
    /// coin carrying the record under the hint, which is how the write is
    /// found again ([`crate::chia_resolve::child_under_hint`]). It is the
    /// gift g, and `parked` names the dish coin F the spend consumed (stage 4
    /// design §4.1, §4.4). In a mark an older version saved it can also be the
    /// input the spend consumed: of a write the SSF wallet paid for, and of a
    /// burner's rewrite up to v0.56.0, which spent the burner's own coin.
    /// Empty in a mark an older node still wrote: nothing to judge, the
    /// watcher's read alone confirms.
    #[serde(default)]
    pub coin_id: String,
    /// The digest of the memo the write carried, hex
    /// ([`crate::chia_resolve::memo_digest`] of its ciphertext): the coin
    /// under the hint confirms the write only if its output carries that
    /// memo ([`crate::chia_resolve::child_under_hint`]), so the same coin
    /// made again by another write of ours from the input is told apart. A
    /// digest of public chain data: it holds no key material. Empty in a mark
    /// an older node wrote, which is judged by its hint alone.
    #[serde(default)]
    pub memo: String,
    /// The height the record's coin was read back at, 0 while pending: a
    /// listing judged at or past it that lacks the coin says the block that
    /// held it is gone; one judged below it says nothing.
    #[serde(default)]
    pub confirmed_height: u32,
    /// A lookup on the agreed lane found the coin unmoved
    /// [`crate::chia_knock::SETTLED_DEPTH`] blocks deep: final, judged no more.
    /// Until then a seen mark is judged again each tick, as a beacon is (#272
    /// round 9): a shallow reorganization can drop the block that confirmed
    /// it, and the Phone Book's solid green would stand on a listing no longer
    /// on chain for the rest of the era.
    #[serde(default)]
    pub settled: bool,
    /// The wallet lease's number for the spend: while the lease holds it, an
    /// input listed spent with no coin under the hint is a fork between the
    /// two lookups, not another write of ours
    /// ([`crate::chia_resolve::write_standing`]). `None` in an older mark.
    #[serde(default)]
    pub spend: Option<u64>,
    /// The node id (signer) the record was written as. With `hint` this binds
    /// the mark to the identity that produced it: a mark left by a replaced
    /// `contact.key` or `iroh_node_id.key` satisfies nothing, since readers
    /// look under the new hint and reject the old signer.
    #[serde(default)]
    pub node_id: Option<String>,
    /// The on-chain input the wallet lease parked for the write's spend, hex,
    /// which the input's spent height and the lease's word are read at
    /// ([`WriteCoins::filed`]): the dish coin F, where `coin_id` is the gift
    /// g, and the same coin as `coin_id` for a write of one coin, as older
    /// versions made (stage 4 design §4.1, §4.4). Empty in a mark an older
    /// node still wrote, whose one coin is both.
    #[serde(default)]
    pub parked: String,
    /// Who paid for the write, as the lease parked its spend: the payer's
    /// [`Payer::hex`] text, the paying key's ([`Payer::of`]) for a write the
    /// SSF wallet pays for and the burner's ([`Payer::of_burner`]) for a
    /// burner's, for the hint rule to compare as text and never parse back
    /// (stage 4 design §4.4, §8.3, PR 10). Every write this build files names
    /// one. `None` in a mark an older node wrote, which counts as paid by the
    /// money address.
    #[serde(default)]
    pub payer: Option<String>,
}

impl NodePublishMark {
    /// The mark a presence write leaves once its push returned: pending until
    /// the chain's own word — the mark's lookup confirms it (or voids it),
    /// with or without the watcher, which only ever read back the marks of
    /// older nodes — and naming what that lookup judges it by: its coins (its
    /// parent and its parked input, stage 4 design §4.4), its hint, the
    /// digest of its memo and the lease's number for its spend; and its
    /// payer, the one the lease parked the spend under.
    pub fn written(era: u64, writes: u32, addrs_sig: String, last_at: u64, hint: Bytes32, write: &MemoWrite, node_id: String) -> Self {
        NodePublishMark {
            era,
            writes,
            addrs_sig,
            last_at,
            hint: hex::encode(hint.to_bytes()),
            confirmed: false,
            chain_seen: false,
            coin_id: hex::encode(write.coins.parent.to_bytes()),
            memo: hex::encode(write.memo.to_bytes()),
            confirmed_height: 0,
            settled: false,
            spend: write.spend,
            node_id: Some(node_id),
            parked: hex::encode(write.coins.parked.to_bytes()),
            payer: Some(write.payer.hex()),
        }
    }

    /// A missing or unreadable file is "never published" (one early republish
    /// at worst: spend-to-self is idempotent in effect).
    pub fn load(path: &std::path::Path) -> Option<Self> {
        let bytes = std::fs::read(path).ok()?;
        let _ = crate::chia_contact::tighten_private(path); // 0600 like every node file
        serde_json::from_slice(&bytes).ok()
    }

    pub fn save(&self, path: &std::path::Path) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        crate::chia_contact::write_private(path, &bytes)
    }

    /// Is this mark still to be judged by the chain's word: of this era, as
    /// this node id, not yet settled, and naming the coin to look up?
    pub fn unsettled_for(&self, era: u64, node_id: &str) -> bool {
        self.era == era && self.node_id.as_deref() == Some(node_id) && !self.settled && !self.coin_id.is_empty()
    }

    /// Is this the mark of a void write ([`NodePublishMark::voided`]): no
    /// coin and no spend to judge, pending from no time at all, never
    /// confirmed? Nothing of its era stands on chain for it. A mark an older
    /// node saved names no coin either, but dates its write.
    pub fn is_void(&self) -> bool {
        self.coin_id.is_empty() && self.spend.is_none() && self.last_at == 0 && !self.confirmed && !self.chain_seen
    }

    /// The mark after its write is void (the spend ran out, the mempool
    /// dropped it or another claim took its dish coin, or it confirmed
    /// outside its era): nothing on chain, so pending from no time at all,
    /// which makes the next write due at once. The era and the address
    /// signature stay, so a changed address set is still told from an
    /// unchanged one, and the era's write count gives the write back: it
    /// cost nothing, and a few hours of a busy or a slow chain, on which one
    /// write after another runs out, would otherwise use up the budget and
    /// leave the station off the Phone Book until the next era. Its
    /// coins go with the write, its parked input as well as its coin id; its
    /// payer stays, as its hint does: the hint rule (stage 4 design §8.3)
    /// must still see who wrote under this era's hint once that write died.
    pub fn voided(&self) -> Self {
        NodePublishMark {
            writes: self.writes.saturating_sub(1),
            last_at: 0,
            confirmed: false,
            chain_seen: false,
            coin_id: String::new(),
            memo: String::new(),
            confirmed_height: 0,
            settled: false,
            spend: None,
            parked: String::new(),
            ..self.clone()
        }
    }
}

/// The listing arm's word for one tick: the player's LIST ME as it is now
/// (`listed`, `chia_listing::ListMe::listed`), and only where the run may
/// list at all (`may_list`: [`findable_enabled`] and a durable contact
/// key). `None` when either is missing, so the arm does not run and its
/// writers, which take the word, are not reached. `SSF_CHIA_FINDABLE=0`
/// still wins: no switch turns the listing on against it (stage 4 design
/// §4.5 (6)).
fn findable_now(listed: Option<&crate::chia_listing::Listed>, may_list: bool) -> Option<&crate::chia_listing::Listed> {
    listed.filter(|_| may_list)
}

/// D4 shape: a publishing node is findable unless told otherwise. Since
/// LIST ME (`chia_listing`), "told otherwise" is this variable at `0` or
/// the player's switch off; the variable wins.
pub fn findable_enabled() -> bool {
    std::env::var("SSF_CHIA_FINDABLE").ok().as_deref() != Some("0")
}

/// Inside the era's last [`ERA_GUARD_BLOCKS`]: wait for the new era.
pub fn era_guard(peak: u32) -> bool {
    peak % ERA_BLOCKS >= ERA_BLOCKS - ERA_GUARD_BLOCKS
}

/// Was `mark` written as the identity we are now: under this `hint` (contact
/// key + era) and signed by this `node_id`? A same-era mark from another
/// identity is as good as none — readers look under the new hint and reject
/// the old signer — so a replaced key publishes again at once.
pub fn mark_is_ours(mark: &NodePublishMark, hint: &str, node_id: &str) -> bool {
    mark.hint == hint && mark.node_id.as_deref() == Some(node_id)
}

/// Does the watcher's latest sighting of our own record (`seen_issued_at`: the
/// signed `issued_at` of the newest record of ours read back, 0 = none yet)
/// confirm this mark? Only the EXACT write counts: the mark's `last_at` is the
/// `issued_at` it was published with, so an older record of the same era,
/// re-read inside the cursor overlap, never confirms a newer write that may
/// still be pending or dropped. A mark the chain already showed back needs
/// nothing; one only the peers accepted (no watcher ran when it was written)
/// is still confirmed the first time the chain shows it. 📖 A mark that names
/// its coin is never confirmed here: its own lookup ([`presence_standing`],
/// judged by [`presence_step`]) confirms it, with the height the Phone Book's
/// green then stands on. The watcher's sighting is of the write, not of the
/// chain's current word, so once a reorganization returned such a mark to
/// pending it would set the green back at height 0, which no later absence
/// could take down ([`crate::chia_resolve::HintChild::gone_since`] says nothing
/// of a height 0), and the clock's retry would be stopped with it.
pub fn mark_confirmed_by(mark: &NodePublishMark, seen_issued_at: u64) -> bool {
    mark.coin_id.is_empty() && !mark.chain_seen && seen_issued_at != 0 && seen_issued_at == mark.last_at
}

/// Is a presence write due ([`node_publish_why`])? The listing's step asks
/// that rule which arm makes it so; this yes or no serves the tests' tables.
#[cfg(test)]
pub fn node_publish_due(
    mark: Option<&NodePublishMark>,
    era: u64,
    addrs_sig: &str,
    now: u64,
    hint: &str,
    node_id: &str,
    spend_held: bool,
) -> bool {
    node_publish_why(mark, era, addrs_sig, now, hint, node_id, spend_held).is_some()
}

/// Why a presence write is due ([`node_publish_why`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PresenceDue {
    /// No write of ours in this era yet: no mark, a mark of another era, or
    /// one another identity left ([`mark_is_ours`]).
    FirstOfEra,
    /// This era's write is still unconfirmed after
    /// [`PRESENCE_CONFIRM_TIMEOUT_SECS`], and the lease no longer holds its
    /// spend: the mempool may have dropped it.
    Retry,
    /// The signed address set changed and the debounce
    /// ([`ADDR_CHANGE_DEBOUNCE_SECS`]) has passed since the last write.
    Change,
}

/// Why a presence write is due, naming the arm that makes it so, or `None`
/// when none does. One is always due for a new era (or none ever), and for
/// a mark another identity left ([`mark_is_ours`]). Within an era: when the
/// last write is still unconfirmed after [`PRESENCE_CONFIRM_TIMEOUT_SECS`]
/// (the spend may have been dropped) — unless the wallet lease still holds
/// that write's spend (`spend_held`: its input parked, or included and
/// settling), since the spend is then live, pushed again by the lease or
/// settled by the chain, and a second listing would stand beside the first
/// for a write of the era's budget (📖 #334 review: a listing a
/// reorganization returned to pending past the window, its spend still
/// settling on the lease's view of the chain; the publish gate alone lets a
/// settling spend's listing be written again, since it refuses only while a
/// coin is parked) — or when the signed address set changed and the
/// debounce has passed, a new listing whatever the lease holds; either way
/// only while the era's write budget is not spent. An unconfirmed write
/// past its timeout is a [`PresenceDue::Retry`] even when the address set
/// changed too, since the retry writes the live set all the same. The
/// listing's gates ([`burner_listing_step`]) keep this budget, timeout and
/// debounce by asking it, and time each reason in their own way: a new
/// era's first write does not go out at once but at its slot (stage 4
/// design §4.3).
pub fn node_publish_why(
    mark: Option<&NodePublishMark>,
    era: u64,
    addrs_sig: &str,
    now: u64,
    hint: &str,
    node_id: &str,
    spend_held: bool,
) -> Option<PresenceDue> {
    let changed = |m: &NodePublishMark| m.addrs_sig != addrs_sig && now.saturating_sub(m.last_at) >= ADDR_CHANGE_DEBOUNCE_SECS;
    match mark {
        None => Some(PresenceDue::FirstOfEra),
        Some(m) if m.era != era => Some(PresenceDue::FirstOfEra),
        Some(m) if !mark_is_ours(m, hint, node_id) => Some(PresenceDue::FirstOfEra),
        Some(m) if m.writes >= 1 + MAX_NODE_WRITES_PER_ERA => None,
        Some(m) if !m.confirmed && !spend_held && now.saturating_sub(m.last_at) >= PRESENCE_CONFIRM_TIMEOUT_SECS => Some(PresenceDue::Retry),
        Some(m) => changed(m).then_some(PresenceDue::Change),
    }
}

/// The first block of era `era`.
fn era_start(era: u64) -> u64 {
    era.saturating_mul(u64::from(ERA_BLOCKS))
}

/// The era the heartbeat judges the listing on record by this tick
/// ([`presence_step`]), or `None` when it judges nothing: this era's while
/// it is unsettled ([`NodePublishMark::unsettled_for`]), and last era's
/// while it is unsettled, since it reads listed while this era's first
/// write waits for its slot or its late start ([`ListingHold::LastEra`],
/// stage 4 design §4.3): a shallow reorganization that drops it after the
/// era turned takes the green with it, and a station whose listing readers
/// no longer find writes at once ([`has_last_era_listing`]).
pub(crate) fn listing_judged_era(mark: Option<&NodePublishMark>, era: u64, node_id: &str) -> Option<u64> {
    let m = mark?;
    if m.unsettled_for(era, node_id) {
        return Some(era);
    }
    let last = era.checked_sub(1)?;
    m.unsettled_for(last, node_id).then_some(last)
}

/// Was this station listed last era, as the newcomer exception of stage 4
/// design §4.3 (T1) asks: is `mark` a write of era `era - 1`, ours under
/// that era's hint `last_hint` and as `node_id` ([`mark_is_ours`]), and
/// confirmed or read back from the chain? Readers scan the current era and
/// the one before, so such a listing is still found while this era's waits
/// for its slot. Anything else, era 0 among it, is a station with no listing
/// a reader would find, which writes at once. The marks file keeps one mark,
/// so a lost or unreadable file reads as not listed.
fn has_last_era_listing(mark: Option<&NodePublishMark>, era: u64, last_hint: &str, node_id: &str) -> bool {
    mark.is_some_and(|m| era.checked_sub(1) == Some(m.era) && mark_is_ours(m, last_hint, node_id) && (m.confirmed || m.chain_seen))
}

/// Does last era's listing still work, as the listing's failure words
/// say of it ([`listing_failure_words`], stage 4 design §10)? It does while
/// the mark on record is that listing ([`has_last_era_listing`]) and it
/// carries the live address set `sig`, up to the inbound flag a new era
/// clears ([`sig_without_inbound`]), as the held *listed* readout asks
/// ([`presence_state_with`]). After a change of address, last era's listing
/// is still read, but it sends readers to where the station no longer is.
fn last_week_still_works(mark: Option<&NodePublishMark>, era: u64, last_hint: &str, node_id: &str, sig: &str) -> bool {
    has_last_era_listing(mark, era, last_hint, node_id) && mark.is_some_and(|m| sig_without_inbound(&m.addrs_sig) == sig_without_inbound(sig))
}

/// Who paid for a listing, as the hint rule (stage 4 design §8.3) and its
/// words tell payers apart. A mark names its payer as [`Payer::hex`] text,
/// which is compared as text and never parsed back.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PaidBy {
    /// The SSF wallet: a mark naming the money key's payer text, or naming
    /// none, as a mark an older node saved does (§8.3: it counts as paid by
    /// the money address).
    Money,
    /// This wallet's listing burner for the era, P(e) (§3.2).
    Burner,
    /// Any other key: a wallet's that is no longer this node's, or a burner
    /// of another root.
    Other,
}

/// The class of a mark's `payer` text, against the money key's text `money`
/// and this era's listing burner's text `burner` (`None` where it was not
/// derived).
fn paid_by(payer: Option<&str>, money: &str, burner: Option<&str>) -> PaidBy {
    match payer {
        None => PaidBy::Money,
        Some(p) if p == money => PaidBy::Money,
        Some(p) if burner == Some(p) => PaidBy::Burner,
        Some(_) => PaidBy::Other,
    }
}

/// The hint rule (stage 4 design §8.3): one hint never has two payers, so a
/// listing is not written under this era's hint `era_hint` by a payer other
/// than the one that already wrote under it this era. It is keyed on the era,
/// the hint and the payer alone, never the node id: P(e) is derived from the
/// hint, so a mark another node id left under the same hint (a replaced
/// `iroh_node_id.key`, the contact key kept) joins the two payers as well.
/// It gives the class of the payer that holds the write, or `None` when the
/// write may go out.
///
/// The writer is this era's listing burner `burner`, and any mark of
/// another payer holds it: the SSF wallet's, which a station that moved to
/// burner keys in the middle of an era still has (an older version paid for
/// listings from the wallet on a test network), an older node's that names
/// none, or another key's. The hold lasts until the next era, whose new
/// hint has no payer yet.
pub(crate) fn hint_rule_holds(mark: Option<&NodePublishMark>, era: u64, era_hint: &str, money: &str, burner: Option<&str>) -> Option<PaidBy> {
    let m = mark.filter(|m| m.era == era && m.hint == era_hint)?;
    let by = paid_by(m.payer.as_deref(), money, burner);
    (by != PaidBy::Burner).then_some(by)
}

/// What the listing arm does this tick ([`burner_listing_step`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ListingStep {
    /// Write the listing now.
    Write,
    /// Nothing is due.
    Idle,
    /// A write is due later, at the time the reason gives.
    Wait(ListingWait),
    /// A write would be due, but the hint rule ([`hint_rule_holds`]) holds
    /// it until the next era: this era's listing was paid by this payer.
    HeldByHint(PaidBy),
}

/// What a listing written from burner keys waits for (stage 4 design §4.3).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ListingWait {
    /// T1: the era's slot, while last era's listing is still read.
    Slot,
    /// T2: a late start, drawn because this run first saw the era at or past
    /// its slot, or came back from an absence with the write's block passed.
    LateStart,
    /// T3: an address or flag change, waiting its debounce and jitter.
    Change,
}

/// What the listing's readout holds the Phone Book's state to
/// ([`listing_readout`], [`presence_state_with`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ListingHold {
    /// Nothing: the state is the listing on record's own ([`presence_state`]).
    Nothing,
    /// Last era's listing stands in for this era's while the era's first
    /// write from a burner key waits for its slot or its late start (stage 4
    /// design §4.3, T1 and T2).
    LastEra,
    /// The hint rule holds the next write (§8.3), and this era's listing on
    /// record is void ([`NodePublishMark::is_void`]): no listing of this era
    /// stands, so it is not *sent*, and none is coming before the next era.
    Unlanded,
}

/// This era's listing as its mark would have filed it, rebuilt from the
/// write the lease still holds under the era's hint, when the mark on record
/// does not name it and the hint rule (stage 4 design §8.3) would hold the
/// listing's next write on it. The heartbeat files it in place of the mark
/// on record.
///
/// The heartbeat files a listing's mark once its push returns, and the lease
/// parks the write's spend, with its bundle and payer, before the push. A
/// node that stops between the two, or whose marks file is lost or cannot
/// be read, keeps the write in its lease (parked, then settling until the
/// chain settles it [`crate::chia_knock::SETTLED_DEPTH`] deep,
/// [`WalletLease::held_write_under`]) and an older mark, or none, or this
/// era's mark of an earlier write that died ([`NodePublishMark::is_void`]),
/// which names no write at all. If that write was another payer's (the SSF
/// wallet's, from a version that still paid for listings on a test network,
/// or a wallet's that was replaced in the middle of the era, its lease
/// kept), this era's listing burner would write under the same hint beside
/// it, the link the hint rule is there to prevent, and a wait for the spend
/// to land would only put that write off. So the lost mark is filed again:
/// the era, the hint and the payer the lease parked the spend under (`None`
/// when none was filed, which counts as the SSF wallet's), the coins, the
/// record's digest and the spend's number, and the address set, the date
/// and the node id the record itself carries, opened under `ck`
/// ([`chia_lane::open_v2`]). The era's write count goes on from a void
/// mark of this era on record, which gave its own write back
/// ([`NodePublishMark::voided`]), as the writer counts it: the void mark's
/// count and this write, when the
/// void mark names the record's node id. Otherwise it is the floor, 1,
/// since a lost mark's count is not on chain. The mark's reader then judges
/// the write as any other ([`presence_step`]), and the hint rule holds the
/// burner's write until the next era. A mark of this era under this hint
/// that names a write is the one on record, and nothing is filed over it.
/// Over a void one, a write the chain spent in a block of another era is
/// not filed: it is the write the mark was voided for, confirmed outside
/// its era ([`presence_step`]), still settling, and filing it again would
/// only void it again. With no mark of this era it is filed all the same,
/// and voided: its coin is on chain under the hint, so the void mark's
/// payer keeps the hint rule.
///
/// `money` and `burner` are the hint rule's ([`hint_rule_holds`]): `burner`
/// gives this wallet's listing burner's payer text for the rebuilt mark,
/// asked only once a write is found. A write the rule would not hold on,
/// this station's own P(e)'s, is left to the burner's rules. A write the
/// lease has forgotten, or whose bundle was not saved, is not found: a
/// marks file lost after the chain settled the era's write leaves nothing
/// to rebuild from here.
///
/// The lease is read under its gate ([`WalletLease::held_write_under`]),
/// so the caller must not hold it. With a mark of this era on record that
/// names a write, nothing is read, and the step returns at once without
/// waiting on the gate.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn lost_listing_mark(
    lease: &WalletLease,
    mark: Option<&NodePublishMark>,
    net: crate::chia_network::ChiaNet,
    ck: &[u8; 32],
    era: u64,
    money: &str,
    burner: impl FnOnce(&NodePublishMark) -> String,
) -> Option<NodePublishMark> {
    let hint = Bytes32::new(chia_lane::derive_ck_hint(net, ck, era));
    let era_hint = hex::encode(hint.to_bytes());
    let on_record = mark.filter(|m| m.era == era && m.hint == era_hint);
    if on_record.is_some_and(|m| !m.is_void()) {
        return None;
    }
    let held = lease.held_write_under(hint).await?;
    if on_record.is_some() && held.spent_at.is_some_and(|h| chia_lane::era_of(h) != era) {
        return None;
    }
    let plain = chia_lane::open_v2(net, ck, KIND_PRESENCE, era, &held.record).ok()?;
    let record = chia_lane::decode_presence_v2(&plain, era).ok()?;
    let node_id = record.node_id.to_string();
    let writes = on_record.filter(|m| m.node_id.as_deref() == Some(node_id.as_str())).map_or(1, |m| m.writes.saturating_add(1));
    let found = NodePublishMark {
        era,
        writes,
        addrs_sig: addrs_signature(&record.addrs),
        last_at: record.issued_at,
        hint: era_hint,
        confirmed: false,
        chain_seen: false,
        coin_id: hex::encode(held.coins.parent.to_bytes()),
        memo: hex::encode(crate::chia_resolve::memo_digest(&held.record).to_bytes()),
        confirmed_height: 0,
        settled: false,
        spend: Some(held.spend),
        node_id: Some(node_id),
        parked: hex::encode(held.coins.parked.to_bytes()),
        payer: held.payer.map(|p| p.hex()),
    };
    let burner = burner(&found);
    hint_rule_holds(Some(&found), era, &found.hint, money, Some(burner.as_str())).map(|_| found)
}

/// T2's due block (stage 4 design §4.3): `d` blocks after `first_peak`, the
/// first agreed peak this run saw in era `era`, but no later than
/// [`LATE_GUARD_MARGIN_BLOCKS`] before the era guard ([`ERA_GUARD_BLOCKS`]),
/// so that a late start drawn near the era's end still leaves the write a
/// window of several ticks. A first peak already that close to the guard is
/// due at once; inside the guard nothing is written that era
/// ([`era_guard`]).
fn late_due_at(first_peak: u32, d: u32, era: u64) -> u64 {
    let guard_start = era_start(era) + u64::from(ERA_BLOCKS - ERA_GUARD_BLOCKS);
    let first = u64::from(first_peak);
    let latest = guard_start.saturating_sub(u64::from(LATE_GUARD_MARGIN_BLOCKS)).max(first);
    (first + u64::from(d)).min(latest)
}

/// The agreed peak a slot's clock counts an era from, and the late start
/// drawn for it (T2). It is the first one this run saw in the era, with a
/// late start if that was at or past the era's slot; or, for a run that
/// came back from an absence with its write's block passed, the peak it
/// came back at, with a late start drawn then ([`note_peak`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct FirstPeak {
    era: u64,
    peak: u32,
    late: Option<u32>,
}

/// Notes `peak`, an agreed peak in era `era`, on a slot's clock: `first`
/// is the clock's [`FirstPeak`], `last` the last agreed peak it was shown,
/// and `slot` the blocks into the era its write is due at (T1, T5).
/// - The first peak the run sees in an era is kept, with a late start of 0
///   to [`LATE_START_MAX_BLOCKS`] blocks drawn for it if it is at or past
///   the slot (T2).
/// - A later peak of the era changes nothing, unless the run was away
///   since the last one (more than [`AWAY_GAP_BLOCKS`] blocks between the
///   two) and the block its write was due at has passed meanwhile: the
///   slot, or the end of a late start already drawn. The late start is
///   then drawn afresh, counted from this peak. Without that, a machine
///   that saw the era before its slot and slept past it would write on its
///   first tick awake.
///
/// The clock cannot tell whether the era's write is still owed. That is
/// its callers' to know: the slot's wait is asked only for an era's first
/// write, so a draw made after that write went out holds nothing.
fn note_peak<R: rand::Rng + ?Sized>(first: &mut Option<FirstPeak>, last: &mut Option<u32>, era: u64, peak: u32, slot: u64, rng: &mut R) {
    let slot_at = era_start(era).saturating_add(slot);
    let now = u64::from(peak);
    let away = last.is_some_and(|l| now > u64::from(l) + u64::from(AWAY_GAP_BLOCKS));
    *last = Some(peak);
    let late = match first.filter(|f| f.era == era) {
        None => now >= slot_at,
        Some(FirstPeak { peak: counted_from, late: Some(d), .. }) if away && now >= late_due_at(counted_from, d, era) => true,
        Some(FirstPeak { late: None, .. }) if away && now >= slot_at => true,
        Some(_) => return,
    };
    *first = Some(FirstPeak { era, peak, late: late.then(|| rng.gen_range(0..=LATE_START_MAX_BLOCKS)) });
}

/// A change waiting its jitter (T3): the address set it is for (with the
/// inbound flag cleared before the era's first write, [`sig_without_inbound`]),
/// the era, the first peak at which it was due, and the jitter drawn then.
#[derive(Clone, Debug, PartialEq, Eq)]
struct ChangeSeen {
    era: u64,
    sig: String,
    due_peak: u32,
    jitter: u32,
}

/// This era's listing burner's payer text, kept for the era and the hint it
/// was derived for.
struct BurnerPayerText {
    era: u64,
    hint: String,
    payer: String,
}

/// What the listing's gates remember between ticks
/// ([`burner_listing_step`]): the first agreed peak this run saw in the era
/// and its late start (T2), the change waiting its jitter (T3), and the era's
/// listing burner's payer text, so that P(e) is derived once an era. It lives
/// in memory for one run: a restart draws again. Only the slot survives a
/// restart, since it is derived from the root (stage 4 design §4.3). It has
/// no `Debug`, since it holds P(e)'s payer text, a puzzle hash no log line
/// prints but the audit's own, with SSF_CHIA_AUDIT=1, which derive it
/// themselves ([`AuditBook::listing`]).
#[derive(Default)]
pub(crate) struct ListingClock {
    first: Option<FirstPeak>,
    /// The last agreed peak the clock was shown, in whatever era: what an
    /// absence is told by ([`note_peak`]).
    last_peak: Option<u32>,
    change: Option<ChangeSeen>,
    burner: Option<BurnerPayerText>,
}

impl ListingClock {
    /// Notes `peak`, an agreed peak in era `era`, whose listing's slot is
    /// `slot` blocks into the era ([`note_peak`]). The first one this run
    /// sees in an era is kept, with a late start drawn for it if it is at
    /// or past the slot (T2); later peaks of the era change nothing, but
    /// for a run back from an absence with the write's block passed, which
    /// draws a late start from the peak it came back at. A new era also
    /// drops a change of another era, so a change pending at the boundary
    /// does not fire on the new era's first tick.
    fn see_peak<R: rand::Rng + ?Sized>(&mut self, era: u64, peak: u32, slot: u64, rng: &mut R) {
        if self.change.as_ref().is_some_and(|c| c.era != era) {
            self.change = None;
        }
        note_peak(&mut self.first, &mut self.last_peak, era, peak, slot, rng);
    }

    /// What the era's first write still waits for at `peak` (T1, T2), or
    /// `None` once it is due: the slot, `slot` blocks into era `era`, unless
    /// a late start was drawn for the era ([`late_due_at`]).
    fn slot_wait(&self, era: u64, peak: u32, slot: u64) -> Option<ListingWait> {
        let peak = u64::from(peak);
        match self.first.filter(|f| f.era == era) {
            Some(FirstPeak { peak: first, late: Some(d), .. }) => (peak < late_due_at(first, d, era)).then_some(ListingWait::LateStart),
            _ => (peak < era_start(era).saturating_add(slot)).then_some(ListingWait::Slot),
        }
    }

    /// Whether the change to the address set `changed` (`None`: no change)
    /// goes out at `peak` (T3). `due` says the debounce has passed and the
    /// budget allows a write. The jitter is drawn at the first peak at which
    /// a change to this set is due, and the change goes out that many blocks
    /// later; a change to another set, or in another era, draws again. No
    /// change, or one not yet due, forgets the clock.
    fn change_due<R: rand::Rng + ?Sized>(&mut self, era: u64, changed: Option<&str>, due: bool, peak: u32, rng: &mut R) -> bool {
        let Some(sig) = changed.filter(|_| due) else {
            self.change = None;
            return false;
        };
        let seen = match self.change.take() {
            Some(c) if c.era == era && c.sig == sig => c,
            _ => ChangeSeen { era, sig: sig.to_owned(), due_peak: peak, jitter: rng.gen_range(0..=CHANGE_JITTER_MAX_BLOCKS) },
        };
        let go = u64::from(peak) >= u64::from(seen.due_peak) + u64::from(seen.jitter);
        self.change = Some(seen);
        go
    }

    /// The payer text of `root`'s listing burner for era `era` under the
    /// contact key `ck`, P(e) (§3.2), derived once for the era and its hint
    /// `hint` and kept for later ticks; a new era or hint derives it again.
    fn burner_payer(&mut self, root: &crate::chia_burner::BurnerRoot, ck: &[u8; 32], era: u64, hint: &str) -> String {
        match &self.burner {
            Some(b) if b.era == era && b.hint == hint => b.payer.clone(),
            _ => {
                let payer = Payer::of_burner(&root.presence(ck, era)).hex();
                self.burner = Some(BurnerPayerText { era, hint: hint.to_owned(), payer: payer.clone() });
                payer
            }
        }
    }
}

/// What the listing's step is judged by, one tick's worth: the mark on
/// record, the agreed era and peak, the time, the live address set, this
/// era's and last era's hints, our node id, whether the lease still holds
/// the mark's spend, the SSF wallet's payer text, and the root and contact
/// key the era's slot and listing burner come from.
pub(crate) struct ListingFacts<'a> {
    mark: Option<&'a NodePublishMark>,
    era: u64,
    peak: u32,
    now: u64,
    sig: &'a str,
    hint: &'a str,
    /// Era `era - 1`'s hint (any text in era 0, which has no era before it).
    last_hint: &'a str,
    node_id: &'a str,
    spend_held: bool,
    money: &'a str,
    root: &'a crate::chia_burner::BurnerRoot,
    ck: &'a [u8; 32],
}

/// The listing's step (stage 4 design §4.3, §8.3), at most one random draw
/// for the era's late start and one for each new address set, from `rng`:
/// 1. The era's slot is `root.slot(KIND_PRESENCE, era)` blocks into the era
///    (T1), and the era's listing burner P(e) is the root's
///    ([`ListingClock`] derives it once an era).
/// 2. With this era's listing of ours on record, the rewrite rule decides
///    ([`node_publish_why`]): a retry goes out at once, and a change
///    once its debounce has passed and then its jitter (T3); a changed set
///    still inside the debounce waits.
/// 3. Otherwise this is the era's first write. A station not listed last era
///    ([`has_last_era_listing`]) writes at once, the newcomer exception of T1.
/// 4. A station listed last era writes at its slot, or after a late start if
///    this run first saw the era at or past the slot (T2). A real change to
///    its address set before then takes the slot's place: last era's set and
///    the live one are compared with the inbound flag cleared
///    ([`sig_without_inbound`]), since a new era clears it (T3).
///
/// Last, the hint rule ([`hint_rule_holds`]) holds any write, and any
/// change waiting, under a hint another payer already wrote under this era.
pub(crate) fn burner_listing_step<R: rand::Rng + ?Sized>(clock: &mut ListingClock, f: &ListingFacts<'_>, rng: &mut R) -> ListingStep {
    let slot = f.root.slot(KIND_PRESENCE, f.era);
    let burner = clock.burner_payer(f.root, f.ck, f.era, f.hint);
    clock.see_peak(f.era, f.peak, slot, rng);
    let step = match f.mark {
        Some(m) if m.era == f.era && mark_is_ours(m, f.hint, f.node_id) => {
            match node_publish_why(f.mark, f.era, f.sig, f.now, f.hint, f.node_id, f.spend_held) {
                Some(PresenceDue::Change) => {
                    if clock.change_due(f.era, Some(f.sig), true, f.peak, rng) {
                        ListingStep::Write
                    } else {
                        ListingStep::Wait(ListingWait::Change)
                    }
                }
                Some(PresenceDue::Retry | PresenceDue::FirstOfEra) => ListingStep::Write,
                None => {
                    clock.change = None;
                    if m.addrs_sig != f.sig && m.writes < 1 + MAX_NODE_WRITES_PER_ERA {
                        ListingStep::Wait(ListingWait::Change)
                    } else {
                        ListingStep::Idle
                    }
                }
            }
        }
        Some(m) if has_last_era_listing(f.mark, f.era, f.last_hint, f.node_id) => {
            let live = sig_without_inbound(f.sig);
            let changed = (sig_without_inbound(&m.addrs_sig) != live).then_some(live);
            let due = changed.is_some() && f.now.saturating_sub(m.last_at) >= ADDR_CHANGE_DEBOUNCE_SECS;
            if clock.change_due(f.era, changed.as_deref(), due, f.peak, rng) {
                ListingStep::Write
            } else {
                match clock.slot_wait(f.era, f.peak, slot) {
                    None => ListingStep::Write,
                    Some(_) if changed.is_some() => ListingStep::Wait(ListingWait::Change),
                    Some(wait) => ListingStep::Wait(wait),
                }
            }
        }
        _ => ListingStep::Write,
    };
    match step {
        ListingStep::Write | ListingStep::Wait(ListingWait::Change) => match hint_rule_holds(f.mark, f.era, f.hint, f.money, Some(&burner)) {
            Some(by) => ListingStep::HeldByHint(by),
            None => step,
        },
        other => other,
    }
}

/// The Phone Book's words for a listing step that waits or is held, or
/// `None` for one that writes or has nothing due. A hold names the class of
/// the payer that holds it and nothing it has not checked (§8.3); the next
/// era's listing goes out from its own key.
fn listing_wait_words(step: ListingStep) -> Option<&'static str> {
    match step {
        ListingStep::Wait(ListingWait::Slot) => Some(LISTING_SLOT_WORDS),
        ListingStep::Wait(ListingWait::LateStart) => Some(LISTING_LATE_WORDS),
        ListingStep::Wait(ListingWait::Change) => Some(LISTING_CHANGE_WORDS),
        ListingStep::HeldByHint(PaidBy::Money) => {
            Some("this edition's listing was paid by the SSF wallet and stays as it is: one hint never has two payers; the next edition's listing goes out from its own key")
        }
        ListingStep::HeldByHint(PaidBy::Burner | PaidBy::Other) => {
            Some("this edition's listing was paid by another key and stays as it is: one hint never has two payers; the next edition's listing goes out from its own key")
        }
        ListingStep::Write | ListingStep::Idle => None,
    }
}

/// The Phone Book's words for a hold (§8.3) while this era's listing on
/// record is void ([`NodePublishMark::is_void`]): the mempool dropped its
/// write, or it confirmed outside its era, so it is not in the book, and the
/// hint rule still keeps this era's listing burner off the era's hint. Like
/// the hold's words ([`listing_wait_words`]) they name the class of the
/// payer that holds it and nothing they have not checked.
fn unlanded_hold_words(by: PaidBy) -> &'static str {
    match by {
        PaidBy::Money => "this edition's listing, paid by the SSF wallet, did not make it into the book; one hint never has two payers, so the next edition's goes out from its own key",
        PaidBy::Burner | PaidBy::Other => {
            "this edition's listing, paid by another key, did not make it into the book; one hint never has two payers, so the next edition's goes out from its own key"
        }
    }
}

/// The Phone Book's readout of the listing arm: the one text the readout
/// gives beside the state, and what it holds the state to
/// ([`ListingHold`]). The text is the first that applies: why the step
/// waits or is held ([`listing_wait_words`], or [`unlanded_hold_words`] for
/// a hold on a void listing, `void`), the last failed attempt's words
/// (`node_last_error`; in their place, while a write that is due is held for a
/// knock the player waits for, [`behind_a_knock_words`]), the era's write
/// budget spent although the address set changed (`budget_spent`), and the
/// lease still holding the spend of a listing pending past its timeout
/// (`spend_live`).
///
/// Last era's listing reads as listed ([`ListingHold::LastEra`]) while the
/// era's first write waits for its slot or its late start (T1, T2). The
/// step waits for either only when last era's listing is ours and confirmed
/// or read back ([`has_last_era_listing`]), and readers still find it then,
/// since they scan the current era and the one before. Once the write is
/// due, a failing write reads as outdated, with the words of the failure
/// ([`listing_failure_words`], which say so where last week's listing still
/// works). A hold by the hint rule on this era's listing on record that is
/// void (`void`, [`NodePublishMark::is_void`]) reads as outdated, not sent
/// ([`ListingHold::Unlanded`]): no write of this era stands, and the hold
/// keeps one from going out before the next era.
pub(crate) fn listing_readout(step: ListingStep, void: bool, node_last_error: Option<&str>, budget_spent: bool, spend_live: bool) -> (Option<String>, ListingHold) {
    let wait = match step {
        ListingStep::HeldByHint(by) if void => Some(unlanded_hold_words(by)),
        _ => listing_wait_words(step),
    };
    let why_not = wait.or(node_last_error).or(budget_spent.then_some(BURNER_BUDGET_SPENT_WORDS)).or(spend_live.then_some(BURNER_SPEND_LIVE_WORDS));
    let hold = match step {
        ListingStep::Wait(ListingWait::Slot | ListingWait::LateStart) => ListingHold::LastEra,
        ListingStep::HeldByHint(_) if void => ListingHold::Unlanded,
        _ => ListingHold::Nothing,
    };
    (why_not.map(str::to_owned), hold)
}

/// The Phone Book's words for a listing that is due while a knock the player
/// waits for goes before it ([`AwaitedKnocks`]), as they fit beside the state
/// that the readout gives such a listing. One on record that reads *sent*
/// ([`presence_state`]) is due again because its write was lost, so it is not
/// said to go out only now. And where friends still find last week's listing
/// ([`last_week_still_works`]) that is said, as [`listing_failure_words`] says
/// it: the state reads *outdated* meanwhile.
fn behind_a_knock_words(mark: Option<&NodePublishMark>, era: u64, hint: &str, last_hint: &str, node_id: &str, sig: &str) -> &'static str {
    let ours = mark.is_some_and(|m| mark_is_ours(m, hint, node_id));
    if presence_state(mark, ours, Some(era), sig) == crate::ChiaPresenceState::Sent {
        LISTING_BEHIND_A_KNOCK_AGAIN_WORDS
    } else if last_week_still_works(mark, era, last_hint, node_id, sig) {
        LISTING_BEHIND_A_KNOCK_STILL_WORDS
    } else {
        LISTING_BEHIND_A_KNOCK_WORDS
    }
}

/// The address set a presence record carries: the node's live addresses
/// filtered to PUBLIC, internet-routable ones (the same judge the dialer uses,
/// so a LAN or CGNAT address never leaves the machine), in canonical order,
/// at most eight, each with the measured flags of its family.
pub fn public_addr_entries(live_addrs: &[String], inbound: &InboundVerified, peak: u32, now: u64) -> Vec<AddrEntry> {
    // Every public address first, canonical order and duplicates removed, and
    // only then the record's cap: a duplicate or the endpoint's listing order
    // never costs a slot or shifts the signature.
    let mut entries: Vec<AddrEntry> = crate::chia_public_addrs(live_addrs)
        .into_iter()
        .map(|addr| AddrEntry { addr, flags: inbound.flags_for(addr.is_ipv6(), peak, now) })
        .collect();
    chia_lane::sort_addr_entries(&mut entries);
    entries.truncate(chia_lane::MAX_V2_ADDRS);
    entries
}

/// The "did anything change" fingerprint of an address set: addresses AND flags.
pub fn addrs_signature(entries: &[AddrEntry]) -> String {
    entries.iter().map(|e| format!("{}/{}", e.addr, e.flags)).collect::<Vec<_>>().join(",")
}

/// `sig`, an [`addrs_signature`], with [`chia_lane::FLAG_INBOUND_VERIFIED`]
/// cleared on every address. The flag is measured within an era, so a new
/// era clears it until an inbound connection is seen again; before the era's
/// first listing from a burner key, last era's address set is compared with
/// the live one this way, so that the flag the new era cleared is no change
/// and the slot still decides (stage 4 design §4.3, T1 and T3). An item that
/// does not parse as an address and its flags is kept as it is.
pub fn sig_without_inbound(sig: &str) -> String {
    if sig.is_empty() {
        return String::new();
    }
    sig.split(',')
        .map(|item| match item.rsplit_once('/').and_then(|(addr, flags)| Some((addr, flags.parse::<u8>().ok()?))) {
            Some((addr, flags)) => format!("{addr}/{}", flags & !chia_lane::FLAG_INBOUND_VERIFIED),
            None => item.to_owned(),
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// 📖 What the top bar's phone book shows: the listing on record (`mark`,
/// `ours` per [`mark_is_ours`]) judged against the agreed era (`None` while no
/// peak is agreed) and the live address signature. No listing of ours is
/// *unlisted*; one that names this era and these addresses is *listed* once the
/// watcher read it back from the chain (`chain_seen`), *sent* until then, the
/// peers' acceptance alone included (a node with the watcher off never gets
/// past *sent*); anything else of ours (an older era, other addresses, no era
/// to judge by) is *outdated*: the node once stood in the book, and the
/// publisher is on its way to the new listing.
pub fn presence_state(
    mark: Option<&NodePublishMark>,
    ours: bool,
    era: Option<u64>,
    addrs_sig: &str,
) -> crate::ChiaPresenceState {
    use crate::ChiaPresenceState::*;
    match (mark, era) {
        (None, _) => Unlisted,
        (Some(_), _) if !ours => Unlisted,
        (Some(_), None) => Outdated,
        (Some(m), Some(era)) if m.era == era && m.addrs_sig == addrs_sig => {
            if m.chain_seen {
                Listed
            } else {
                Sent
            }
        }
        (Some(_), Some(_)) => Outdated,
    }
}

/// 📖 [`presence_state`], held as the listing's readout says (`hold`,
/// [`listing_readout`]). With [`ListingHold::LastEra`], which the readout
/// gives only while the era's first write waits for its slot or its late
/// start (stage 4 design §4.3, T1 and
/// T2), a mark of ours from the era before that the watcher read back from
/// the chain (`chain_seen`), with the live address set up to the inbound
/// flag a new era clears ([`sig_without_inbound`]), is *listed*: readers
/// scan the current era and the one before, so it is the listing they find.
/// The heartbeat judges it by its own era until it settles
/// ([`listing_judged_era`]), so a reorganization that drops it clears its
/// `chain_seen`, and it is no longer held.
/// One the peers accepted but the watcher never read back is not held:
/// *listed* is the chain's word alone, as it is for this era's. With
/// [`ListingHold::Unlanded`], which the readout gives while the hint rule
/// holds the next write and this era's listing on record is void, a mark
/// that would read *sent* is *outdated*: no write of this era stands, and
/// none is coming before the next era. Anything else is [`presence_state`]'s
/// word, and so is everything with [`ListingHold::Nothing`]: there the
/// readout is as it always was.
pub fn presence_state_with(
    mark: Option<&NodePublishMark>,
    ours: bool,
    era: Option<u64>,
    addrs_sig: &str,
    hold: ListingHold,
) -> crate::ChiaPresenceState {
    use crate::ChiaPresenceState::*;
    match (mark, era) {
        (Some(m), Some(era))
            if hold == ListingHold::LastEra
                && ours
                && era.checked_sub(1) == Some(m.era)
                && m.chain_seen
                && sig_without_inbound(&m.addrs_sig) == sig_without_inbound(addrs_sig) =>
        {
            Listed
        }
        _ => match (hold, presence_state(mark, ours, era, addrs_sig)) {
            (ListingHold::Unlanded, Sent) => Outdated,
            (_, state) => state,
        },
    }
}

/// 📖 [`presence_status_with`] holding nothing ([`ListingHold::Nothing`]):
/// the readout whenever no first write of an era is waiting, which is the
/// readout as it was before burner keys. Only the tests call it, to pin
/// that readout and that a hold changes nothing else.
#[cfg(test)]
pub fn presence_status(
    mark: Option<&NodePublishMark>,
    hint: Option<&str>,
    node_id: &str,
    era: Option<u64>,
    addrs_sig: &str,
    public_addrs: usize,
    error: Option<&str>,
) -> crate::ChiaPresence {
    presence_status_with(mark, hint, node_id, era, addrs_sig, public_addrs, error, ListingHold::Nothing)
}

/// 📖 The whole readout the fingerprint carries ([`crate::ChiaPresence`]):
/// [`presence_state_with`] with the figures the browser's tooltip names. A
/// listing is ours by its signer, and, when it names the agreed era, by this
/// era's `hint` too ([`mark_is_ours`]): the hint is era-bound, so last era's
/// listing can only be judged by who signed it, and it is exactly the stale
/// listing the grey book stands for. `error` is the last failed attempt's
/// text, or why nothing can be written right now ([`listing_readout`]).
///
/// With [`ListingHold::LastEra`], last era's listing
/// read back from the chain is *listed* while this era's waits for its slot
/// or its late start (stage 4 design §4.3). That listing is ours by its
/// signer, as any listing of an era before the agreed one is, and the
/// figures are its own: `listed_era` is the era before, `confirmed` is the
/// chain's read, and `current` holds, since it is the listing in force. With
/// [`ListingHold::Unlanded`] a void listing of this era held by the hint
/// rule is *outdated*, and not `current`, and where it would otherwise read
/// *sent* (this era's, with the live address set) the readout says so
/// (`unlanded`), so that the page does not read an outdated listing of this
/// era as a change of address. With [`ListingHold::Nothing`] the
/// readout is the one it always was, word for word ([`presence_state`]'s
/// state).
#[allow(clippy::too_many_arguments)]
pub fn presence_status_with(
    mark: Option<&NodePublishMark>,
    hint: Option<&str>,
    node_id: &str,
    era: Option<u64>,
    addrs_sig: &str,
    public_addrs: usize,
    error: Option<&str>,
    hold: ListingHold,
) -> crate::ChiaPresence {
    let ours = mark.is_some_and(|m| match (hint, era) {
        (Some(h), Some(e)) if m.era == e => mark_is_ours(m, h, node_id),
        _ => m.node_id.as_deref() == Some(node_id),
    });
    let state = presence_state_with(mark, ours, era, addrs_sig, hold);
    let unlanded = hold == ListingHold::Unlanded && presence_state(mark, ours, era, addrs_sig) == crate::ChiaPresenceState::Sent;
    let on_record = mark.filter(|_| ours);
    crate::ChiaPresence {
        state,
        era: era.unwrap_or(0),
        listed_era: on_record.map_or(0, |m| m.era),
        last_at: on_record.map_or(0, |m| m.last_at),
        confirmed: on_record.is_some_and(|m| m.chain_seen),
        current: matches!(state, crate::ChiaPresenceState::Listed | crate::ChiaPresenceState::Sent),
        public_addrs: u32::try_from(public_addrs).unwrap_or(u32::MAX),
        error: error.map(str::to_owned),
        unlanded,
    }
}

/// The listing for `era` written from this wallet's listing burner P(e)
/// (stage 4 design §3.2, §4.1), on a given lease, gift fuse, network, chain,
/// instant and random source (the tests' own on the mock chain): the record
/// encoded, signed (iroh key) and sealed for `era` on `net`
/// ([`presence_memo`]), written by the listing's writer
/// (`claim_write::listing_write_with`) under the gift rules and the fuse
/// (§5.2). That writer stops with `claim_write::ForeignSpend` when the
/// chain shows that another copy of this station spent a coin of P(e)
/// (§10), which the heartbeat answers with its pause ([`ForeignPause`]). Each
/// write claims a lobby dish coin in its own bundle, which funds P(e) with
/// the gift g and pays the farmers. The
/// write names P(e) as its payer ([`Payer::of_burner`]), which the mark
/// files for the hint rule (§8.3), and the money key pays for nothing.
/// Returns the hint written under and what the write left behind
/// ([`MemoWrite`]): an unanswered push is a write all the same, its input
/// parked and the bundle perhaps in a mempool, so the caller files it as
/// pending and lets the chain's word settle it ([`presence_step`]), as the
/// knock's and the beacon's writers do.
///
/// `root` must be `net`'s ([`crate::chia_burner::BurnerRoot::net`]): P(e)
/// is derived under the listing hint of the root's network and the record is
/// written under `net`'s, and the two are the same hint only on the same
/// network (§3.5). A root of another network is refused before the lease or
/// the chain is asked anything, so nothing is parked or sent.
///
/// `money` is the SSF wallet's payer ([`Payer::of`] its key). While the lease
/// parks a spend it pays for, the era's first write from P(e) waits
/// (`claim_write::BurnerWait::MoneyInFlight`), and goes out once that spend
/// lands; a rewrite, of a P(e) that has had a write land, does not wait on
/// it. The wait does
/// not decide the hint: a spend in flight that is this era's listing,
/// pushed from the SSF wallet by a version that still paid for listings
/// there, just before a stop that never saved its mark, would still have
/// P(e) write beside it once it lands, two payers under one hint (§8.3).
/// The heartbeat keeps that from happening before it asks for a write, by
/// filing the lost mark again from the write the lease holds under the hint
/// ([`lost_listing_mark`]), on which the hint rule holds the step
/// ([`burner_listing_step`]).
#[allow(clippy::too_many_arguments)]
async fn publish_node_presence_with<R: rand::Rng + ?Sized + Send>(
    lease: &WalletLease,
    fuse: &std::sync::Mutex<claim_write::GiftFuse>,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    at: Instant,
    root: &crate::chia_burner::BurnerRoot,
    money: Payer,
    iroh_sk: &iroh::SecretKey,
    ck: &[u8; 32],
    era: u64,
    entries: &[AddrEntry],
    now_unix: u64,
    rng: &mut R,
) -> Result<(Bytes32, MemoWrite)> {
    anyhow::ensure!(
        root.net() == net,
        "the listing's burner root is for {} and this write is on {}; nothing is written",
        root.net().name(),
        net.name()
    );
    let (hint, sealed) = presence_memo(net, iroh_sk, ck, era, entries, now_unix)?;
    let key = root.presence(ck, era);
    let write = claim_write::listing_write_with(lease, fuse, net, client, at, &key, era, hint, move |_| Ok(sealed), rng, money).await?;
    Ok((hint, write))
}

/// [`publish_node_presence_with`] on the node's own lease and gift fuse
/// ([`WALLET_LEASE`], `claim_write::GIFT_FUSE`), the money lane's chain
/// ([`crate::chia_chain::connect`], two agreeing peers, as the burner's
/// writer takes it: stage 4 design §10), the wall clock and the OS random
/// source: the listing the heartbeat writes, from P(e) (§4.3, §13 rows 10
/// and 12). No test calls it: its lease, fuse and chain are the process's.
/// It has no network check of its own: on every network it is reached with
/// the word of the player's LIST ME (`_listed`, `chia_listing::Listed`,
/// §4.5 (6)), which only a switch that is on gives.
#[allow(clippy::too_many_arguments)]
async fn publish_burner_presence(
    net: crate::chia_network::ChiaNet,
    root: &crate::chia_burner::BurnerRoot,
    money: Payer,
    iroh_sk: &iroh::SecretKey,
    ck: &[u8; 32],
    era: u64,
    entries: &[AddrEntry],
    now_unix: u64,
    _listed: &crate::chia_listing::Listed,
) -> Result<(Bytes32, MemoWrite)> {
    let client = crate::chia_chain::connect();
    publish_node_presence_with(&WALLET_LEASE, &claim_write::GIFT_FUSE, net, &client, Instant::now(), root, money, iroh_sk, ck, era, entries, now_unix, &mut rand::rngs::OsRng)
        .await
}

/// What a presence write files for `era` on `net`: the hint, `ck`'s listing
/// hint on `net`, and the memo, the record encoded, signed (iroh key) and
/// sealed under `ck` on `net`. Both are `net`'s (stage 4 design §3.5:
/// mainnet's carry the network tag). It touches no chain, so chia_resolve's
/// tests file what it gives in a mock chain and read it back on each
/// network.
pub fn presence_memo(
    net: crate::chia_network::ChiaNet,
    iroh_sk: &iroh::SecretKey,
    ck: &[u8; 32],
    era: u64,
    entries: &[AddrEntry],
    now: u64,
) -> Result<(Bytes32, Vec<u8>)> {
    let record = PresenceV2 {
        era,
        node_id: iroh_sk.public(),
        kx_pk: crate::chia_contact::kx_public(&crate::chia_contact::kx_era_secret(iroh_sk, era)),
        issued_at: now,
        expires_at: now + 2 * ERA_SECS,
        addrs: entries.to_vec(),
    };
    let plain = chia_lane::encode_presence_v2(&record, iroh_sk)?;
    let sealed = chia_lane::seal_v2(net, ck, KIND_PRESENCE, era, &plain)?;
    Ok((Bytes32::new(chia_lane::derive_ck_hint(net, ck, era)), sealed))
}

/// What an era-bound write left behind: the coins it is found and judged by,
/// whether the peers acknowledged the push, and the payer its spend was
/// parked under. An unanswered push (`acked` false) is a write all the same
/// — its input is parked and the bundle may be in a mempool — so the knock,
/// beacon and presence writers file it as pending, like an acknowledged one,
/// and let the chain settle it (#272 review; the presence writer since the
/// Phone Book icon's follow-up, which gave its mark the coin to judge).
pub struct MemoWrite {
    /// The coins the write is found and judged by (stage 4 design §4.4): its
    /// `parent`, which the write's own coin names under its hint and which a
    /// mark files as its `coin_id`, and its `parked` input, which the lease
    /// holds, the mark files beside it, and the verdict's spent-height and
    /// lease lookups ask about. One coin for a spend-to-self of one coin
    /// ([`WriteCoins::one`]): the INPUT it consumed. A burner's write
    /// (`claim_write::build_burner_bundle`) has two: the gift g as its parent
    /// and the dish coin F as its parked input.
    pub coins: WriteCoins,
    pub acked: bool,
    /// The lease's number for the spend (#272 review round 12), kept beside
    /// the write so its verdicts can ask whether the lease still holds it
    /// ([`WalletLease::holds_spend`]). `None` only if the input was not parked
    /// once the push returned, which the lease does not allow.
    pub spend: Option<u64>,
    /// The digest of the memo the write carries
    /// ([`crate::chia_resolve::memo_digest`] of its body, the ciphertext that
    /// is its coin's second memo, made with its bundle by [`memo_bundle`]),
    /// kept on its mark so the verdict confirms
    /// the write only by a coin whose output carries it — not by the same
    /// coin made again by another write of ours from the input. A digest of
    /// public chain data: it holds no key material.
    pub memo: Bytes32,
    /// The payer the lease parked the spend under, whose next write waits on
    /// this one (stage 4 design §4.4): [`Payer::of_burner`] the burner key
    /// that wrote it, although the dish coin F it parked is not at the
    /// burner's address. A write an older version paid
    /// for from the SSF wallet's keys names [`Payer::of`] the paying key:
    /// the wallet's for a listing and a knock, the beacon wallet's for the
    /// beacon, which is B's key, so its two forms name one payer. Every
    /// write names one. The marks file its hex ([`Payer::hex`]) beside the
    /// coins, for the hint rule to read (design §8.3).
    pub payer: Payer,
}

// ── #231 P6b: knocks and beacons ─────────────────────────────────────────────

/// The variable that chose who paid for a test network's Phone Book writes
/// until stage 4 PR 12 (design §8 (2), §13 rows 9 and 12): at `0` the SSF
/// wallet's own coin paid for the listing and the knocks, at the wallet's
/// address. It is no longer read. Burner keys are the only keys a listing,
/// a knock or a beacon is written with, on every network, and a node
/// started with the variable set says so once ([`burners_env_note`]).
pub const BURNERS_ENV: &str = "SSF_CHIA_BURNERS";

/// The line said once a wallet loads on a test network (stage 4 design §8
/// (2)): what burner keys do in this build. The Phone Book listing written
/// from the wallet's listing burner P(e), funded by the lobby dish, at its
/// slot, after a late start or at once for a newcomer (§4.3,
/// [`burner_listing_step`]); each knock written from its own burner key
/// K(h), funded the same way, once per host and room per edition, since
/// K(h) is one key per host and inbox hint, the host's for one room's lane
/// in one era ([`knock_burner`]), and it writes once (§3.2, §4.1, the knock
/// row, [`publish_knock_with`]); the knock rule of §5.2
/// ([`knock_attempt_counts`]), under which a knock that only waits, for a
/// dish coin, for the fuse once the edition's
/// `claim_write::MAX_GIFTS_PER_ERA` gifts are given, for a spend still
/// settling or for an unread, busy or slow chain ([`chain_wait`]), uses none
/// of its attempts; the beacon,
/// where it is lit (chia_beacon_switch.rs), written from its key B as a burner
/// key, funded the same way, from its slot or
/// after a late start (§4.1, the beacon rows; §4.3 T5, [`beacon_arm_due`]);
/// and the claim-and-write self-test hook ([`claim_write_selftest`]).
///
/// `None` off a test network: there [`money_memo_line`] says once what the
/// node writes, the beacon is the player's to light (chia_beacon_switch.rs,
/// off there until then), and the listing and the knocks are
/// the player's too (LIST ME, `chia_listing`, §4.5 (6), off there until
/// turned on). It reads no environment.
pub fn burners_line(net: crate::chia_network::ChiaNet) -> Option<String> {
    net.is_test().then(|| {
        format!(
            "⛓️ ChiaHub burners: on for {}. The Phone Book listing is written from a burner key the lobby dish funds, and goes out in each edition's first day, within about an hour of coming online after it, or at once for a station not listed last edition. Each knock is written from a burner key of its own, funded the same way, once per host and room per edition: a knock's key that has written is never written again. A knock that only waits (no mojo ready in the lobby dish, the edition's {} gifts given, a spend still settling, the chain unread, busy or slow) uses none of its {MAX_KNOCK_ATTEMPTS} attempts and is tried again in {} minutes. Where the beacon is lit (the SpacePhone's Network settings, or SSF_CHIA_BEACON=1) it is written from a key of its own, funded the same way, in each edition's first day or within about an hour of coming online after it. SSF_CHIA_CLAIM_WRITE_TEST=1 runs one claim-and-write from the lobby dish at startup. The dish pays the farmers' fee of each write. The SSF wallet pays for none of these writes.",
            net.name(),
            claim_write::MAX_GIFTS_PER_ERA,
            HEARTBEAT_RETRY_SECS / 60
        )
    })
}

/// What a node started with [`BURNERS_ENV`] set says once a wallet loads
/// (`raw` is the variable as the process holds it, `None` when it is not
/// set): the variable is no longer read, whatever it holds and on every
/// network. Before stage 4 PR 12, `0` on a test network had the SSF wallet
/// pay for the listing and the knocks at its own address; a run that still
/// sets it must not be left thinking so. It reads no environment itself,
/// so its test asks it every value.
pub fn burners_env_note(raw: Option<&std::ffi::OsStr>) -> Option<String> {
    raw.map(|_| {
        format!("⛓️ ChiaHub: {BURNERS_ENV} is set and is no longer read. Burner keys, which the lobby dish funds, are the only keys this node writes its Phone Book listing, its knocks and its beacon with, on every network. The SSF wallet pays for none of them.")
    })
}

/// #231 P6b/D7: a beacon is an entry point to the WELCOME room and nothing
/// else (#272 review round 3): a newcomer dialing it joins that room through
/// it, and a room this node does not serve has no doc to answer a sync with
/// and nobody to relay to. So the beacon is written only while this node
/// SERVES the welcome room — a local browser bound it, or it came back served
/// from disk — known here by the bundled key its cap carries. And only once
/// the room itself is here: a computer that waits for it like the newcomer
/// has nothing to let them in with.
pub fn serves_welcome_room(hub: &crate::SharedHub) -> bool {
    let welcome: Vec<String> = hub
        .chia_rooms
        .lock()
        .unwrap()
        .iter()
        .filter(|(_, cap)| crate::chia_rooms::is_bundled_room_key(&cap.room_key))
        .map(|(room, _)| room.clone())
        .collect();
    let rooms = hub.rooms.lock().unwrap();
    welcome.iter().any(|room| rooms.get(room).is_some_and(|r| r.served && r.is_here))
}

const CTX_BEACON_WALLET: &str = "ssf-chia-beacon-wallet-v1";
/// Where the beacon's last write is remembered, 0600 like every node file.
pub const BEACON_MARK_FILE: &str = "beacon_mark.json";
/// Where a network's last beacon push is dated, 0600 and beside its beacon
/// mark: the date the beacon guard still finds when the mark is gone
/// ([`date_beacon_push`]).
pub const BEACON_PUSHED_FILE: &str = "beacon_pushed.json";
/// Attempts of a knock that failed to leave before the request is dropped;
/// it is asked for again later (`crate::chia_knock::ASKED_AGAIN`). A knock is
/// written from its own burner key K(h) (stage 4 design §5.2),
/// and one that only waits ([`is_typed_wait`]: K(h)'s spend in flight or
/// settling, its listing cut short, no dish coin ready, the edition's gifts
/// all given, the lease not parking, the chain unread, or busy or slow
/// ([`chain_wait`])) is none, and the
/// knock arm tries again after [`HEARTBEAT_RETRY_SECS`] ([`knock_paced`]);
/// one that waits its turn after another write of this node (§4.3 T4,
/// [`spaced`]) is none either, and is tried again at the arm's next tick;
/// every other failure, a push the peers refused for the write itself among
/// them, is one ([`knock_attempt_counts`]). A knock
/// withdrawn at spend time ([`Withdrawn`]), or found already written by its
/// own key (`claim_write::AlreadyKnocked`, §4.1, the knock row), uses none
/// either way: it is dropped with one line, not tried again
/// ([`knock_not_written`]).
pub const MAX_KNOCK_ATTEMPTS: u8 = 3;

/// Whether `e` is a wait rather than a failure (stage 4 design §5.2, §10):
/// somewhere in its chain is one of the typed reasons a write did not go
/// out although nothing about the write is wrong, so the same write tried
/// later can go out. They are:
/// - `claim_write::BurnerWait`: a burner's every wait (its spend in flight
///   or settling, its listing cut short, no peak, no dish coin ready, the
///   fuse blown, its turn after another payer's write of this node, and
///   for the listing's first write a spend of the SSF wallet's in flight);
/// - `chia_faucet::ClaimToError::NoCoinReady` and `PeakUnavailable`: a dry
///   or griefed dish, or no peak to judge it by;
/// - [`LeaseError`] and [`PushError::NotSent`]: the lease sealed, or not
///   parking the spend, so nothing left;
/// - a failed chain read: a [`ChainError`], or a coin listing that failed
///   (`chia_faucet::CoinLookupFailed`);
/// - a push every peer refused only because the chain takes no write of
///   ours just now ([`chain_wait`]).
///
/// Nothing else is a wait: a push refused for any other reason
/// ([`PushError::Rejected`], a lost race among them), a body that could not
/// be built or sealed, a builder's error or a broken burner rule
/// (`claim_write::BurnerRule`), a refused claim, and anything untyped. Nor
/// is a knock whose own key already wrote (`claim_write::AlreadyKnocked`,
/// §4.1, the knock row), which is no `BurnerWait`: tried again, it reads the
/// same records under the same key. It never reaches [`knock_failed`], which
/// would count it as an attempt and queue it again: [`knock_not_written`]
/// drops it first.
fn is_typed_wait(e: &anyhow::Error) -> bool {
    use crate::chia_faucet::{ClaimToError, CoinLookupFailed};
    e.chain().any(|cause| {
        cause.is::<claim_write::BurnerWait>()
            || matches!(cause.downcast_ref::<ClaimToError>(), Some(ClaimToError::NoCoinReady | ClaimToError::PeakUnavailable))
            || cause.is::<LeaseError>()
            || matches!(cause.downcast_ref::<PushError>(), Some(PushError::NotSent(_)))
            || cause.is::<ChainError>()
            || cause.is::<CoinLookupFailed>()
    }) || chain_wait(e).is_some()
}

/// What a full node answers a push whose fee its full mempool will not take:
/// one under 5 mojos per unit of cost, which no write of this build pays, and
/// one no better than what it would have to let go (stage 4 design §10,
/// Mempool full).
const MEMPOOL_FULL: [&str; 2] = ["INVALID_FEE_TOO_CLOSE_TO_ZERO", "INVALID_FEE_LOW_FEE"];

/// What a full node answers every push while it is behind the chain, or while
/// its newest transaction block is over seven minutes old, as it is for
/// minutes at a time on a chain that makes few blocks.
const TAKES_NO_WRITES: &str = "NO_TRANSACTIONS_WHILE_SYNCING";

/// Why the chain takes no write of ours just now ([`chain_wait`]). Nothing is
/// wrong with the write: made again later, it can go out.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChainWait {
    /// The peers' mempools are full, and what they hold pays more
    /// ([`MEMPOOL_FULL`]).
    Busy,
    /// A peer takes no write from anyone until the next block
    /// ([`TAKES_NO_WRITES`]).
    Slow,
}

impl ChainWait {
    /// How a log line names it, in place of the peers' own reasons: no key,
    /// hash or address.
    fn words(self) -> &'static str {
        match self {
            ChainWait::Busy => "the chain is busy (its mempools are full, and what they hold pays more)",
            ChainWait::Slow => "the chain is slow (its nodes take no write until the next block)",
        }
    }

    /// How the Phone Book says it of the listing.
    fn sentence(self) -> &'static str {
        match self {
            ChainWait::Busy => "The chain is busy. Your listing waits for room.",
            ChainWait::Slow => "The chain is slow right now and takes no new writes. Your listing waits for its next block.",
        }
    }
}

/// Why a push every peer refused with `reason` only has to wait, or `None`
/// when a peer refused it for the write itself. `reason` is the peers'
/// reasons as the lane joins them, one per peer, separated by "; "
/// (`chia_peer_lane::push_verdict`). It is a wait only when every one of
/// them names [`MEMPOOL_FULL`] or [`TAKES_NO_WRITES`]: any other, a final
/// one such as a lost race's DOUBLE_SPEND or a policy one such as
/// UNKNOWN_UNSPENT, says the push may fail for more than the chain's state.
pub(crate) fn refusal_waits(reason: &str) -> Option<ChainWait> {
    let mut wait = ChainWait::Busy;
    for peer in reason.split("; ") {
        if peer.contains(TAKES_NO_WRITES) {
            wait = ChainWait::Slow;
        } else if !MEMPOOL_FULL.iter().any(|full| peer.contains(full)) {
            return None;
        }
    }
    Some(wait)
}

/// Why the write that failed with `e` only has to wait for the chain
/// ([`refusal_waits`]): somewhere in its chain is a [`PushError::Rejected`]
/// for that alone. Its inputs were handed back and nothing was paid, so it
/// is a wait ([`is_typed_wait`]): the arm tries again on its retry cadence,
/// and a knock keeps its attempts, since at three ticks an attempt a few
/// minutes of a busy or a slow chain would end it.
fn chain_wait(e: &anyhow::Error) -> Option<ChainWait> {
    e.chain().find_map(|cause| match cause.downcast_ref::<PushError>() {
        Some(PushError::Rejected(why)) => refusal_waits(why),
        _ => None,
    })
}

/// The peers' reasons for refusing a push (`reason`, as the lane joins them:
/// "address: REASON", one per peer, "; " between) without their addresses,
/// each reason once: what a log line and the Phone Book may show.
pub(crate) fn refusal_names(reason: &str) -> String {
    let mut names: Vec<&str> = Vec::new();
    for peer in reason.split("; ") {
        let name = peer.split_once(": ").map_or(peer, |(_, why)| why);
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names.join("; ")
}

/// The beacon arm's line for the era `era` beacon's write that failed with
/// `e`. The lobby dish funds the beacon's key, so the line asks for no
/// funding: a push refused because the chain is busy or slow
/// ([`chain_wait`]) says the beacon waits and that waiting costs nothing
/// (stage 4 design §10, Mempool full), another wait ([`is_typed_wait`]) says
/// it waits, and anything else that it failed, each in its own text. The arm tries again on its
/// retry cadence after every one but T4's wait ([`spaced`]), whose line
/// says the beacon waits its turn and is tried again at each tick; the
/// beacon keeps no count of attempts. The burner's waits, the lane's
/// refusals and the lease's errors name no key, puzzle hash or address, so
/// neither does the line.
fn beacon_failure_line(era: u64, e: &anyhow::Error) -> String {
    let retry = HEARTBEAT_RETRY_SECS / 60;
    if let Some(wait) = chain_wait(e) {
        format!("⛓️ ChiaHub beacon: the era {era} beacon waits — {}; waiting costs nothing (retry in {retry} min)", wait.words())
    } else if spaced(e) {
        format!("⛓️ ChiaHub beacon: the era {era} beacon waits its turn: {e:#} (tried again at each tick)")
    } else {
        let verb = if is_typed_wait(e) { "waits" } else { "failed" };
        format!("⛓️ ChiaHub beacon: the era {era} beacon {verb}: {e:#} (retry in {retry} min)")
    }
}

/// Whether `e` says the lobby dish had no coin ready for a burner's gift
/// (stage 4 design §10, Dish dry or griefed): somewhere in its chain is
/// `claim_write::BurnerWait::NoCoinReady`, as the burner's writer gives it,
/// or the claim's own `chia_faucet::ClaimToError::NoCoinReady`.
fn dish_dry(e: &anyhow::Error) -> bool {
    use crate::chia_faucet::ClaimToError;
    e.chain().any(|cause| {
        matches!(cause.downcast_ref::<claim_write::BurnerWait>(), Some(claim_write::BurnerWait::NoCoinReady))
            || matches!(cause.downcast_ref::<ClaimToError>(), Some(ClaimToError::NoCoinReady))
    })
}

/// Whether `e` says the era's first listing from P(e) waits on a spend the
/// SSF wallet pays for, still parked (stage 4 design §8.3, the crash window):
/// somewhere in its chain is `claim_write::BurnerWait::MoneyInFlight`.
fn money_in_flight(e: &anyhow::Error) -> bool {
    e.chain().any(|cause| matches!(cause.downcast_ref::<claim_write::BurnerWait>(), Some(claim_write::BurnerWait::MoneyInFlight)))
}

/// The peers' reasons for refusing the push that failed with `e`, without
/// their addresses ([`refusal_names`]), if every peer refused it.
fn push_refused(e: &anyhow::Error) -> Option<String> {
    e.chain().find_map(|cause| match cause.downcast_ref::<PushError>() {
        Some(PushError::Rejected(why)) => Some(refusal_names(why)),
        _ => None,
    })
}

/// The Phone Book's words for a listing from a burner key that failed with
/// `e` (stage 4 design §10). A dry dish ([`dish_dry`]) and a busy or slow
/// chain ([`chain_wait`]) get §10's own sentences, which say that the station
/// tries again and, where `last_week` says last era's listing is still read,
/// that it still works. A first write waiting on a spend of the SSF wallet's
/// ([`money_in_flight`], §8.3) says it goes out once that spend lands, in
/// the same way, and a push the peers refused for the write itself says so
/// with their reasons ([`refusal_names`]). Every other failure reads as its
/// own text (`{e:#}`), as the readout always gave it: another wait of the
/// burner's, the lease's errors. None of the sentences names a key, a hash
/// or an address.
fn listing_failure_words(e: &anyhow::Error, last_week: bool) -> String {
    if dish_dry(e) {
        let still = if last_week { " Last week's listing still works." } else { "" };
        format!("The lobby dish has no mojo ready. Your station tries again every few minutes.{still}")
    } else if let Some(wait) = chain_wait(e) {
        let still = if last_week { ", and last week's listing still works" } else { "" };
        format!("{} Waiting costs nothing{still}.", wait.sentence())
    } else if let Some(why) = push_refused(e) {
        let still = if last_week { " Last week's listing still works." } else { "" };
        format!("The chain refused your listing ({why}). Your station tries again in a few minutes.{still}")
    } else if money_in_flight(e) {
        let still = if last_week { " Last week's listing still works." } else { "" };
        format!("A spend from the SSF wallet is still on its way. Your listing goes out once it lands.{still}")
    } else if spaced(e) {
        let still = if last_week { " Last week's listing still works." } else { "" };
        format!("Your station's Chia writes go out some minutes apart. Your listing goes out in its turn. Waiting costs nothing.{still}")
    } else {
        format!("{e:#}")
    }
}

/// The coin the listing's write stopped for, when it stopped because another
/// copy of this station spent a coin of the listing's key (stage 4 design
/// §10): somewhere in `e`'s chain is `claim_write::ForeignSpend`. It is no
/// wait ([`is_typed_wait`]) and no failure of the write either: the
/// heartbeat counts it on the pause ([`ForeignPause::note`]), whose words
/// take the readout's place, and keeps no failure text for it.
fn foreign_spend(e: &anyhow::Error) -> Option<Bytes32> {
    e.chain().find_map(|cause| cause.downcast_ref::<claim_write::ForeignSpend>()).map(|foreign| foreign.coin)
}

/// The listing arm's log line for the era `era` listing's write that failed
/// with `e`. A wait ([`is_typed_wait`]) says the listing waits, and a push
/// refused because the chain is busy or slow ([`chain_wait`]) says so in its
/// own words ([`ChainWait::words`]) and that waiting costs nothing (stage 4
/// design §10, Mempool full): it paid nothing, and the arm tries again on
/// its retry cadence, as after every failure. T4's wait
/// ([`spaced`]) says the listing waits its turn and is tried again at each
/// tick, with no rest. A write stopped for a spend by another copy of this
/// station ([`foreign_spend`], §10) was not written, and names no retry:
/// the pause's own line follows it. Anything else failed, in its own text.
/// The burner's waits, the lane's refusals and the lease's errors name no
/// key, puzzle hash or address of the burner, so neither does the line.
fn listing_failure_line(era: u64, e: &anyhow::Error) -> String {
    let retry = HEARTBEAT_RETRY_SECS / 60;
    if foreign_spend(e).is_some() {
        format!("⛓️ ChiaHub presence: the era {era} listing was not written: {e:#}")
    } else if let Some(wait) = chain_wait(e) {
        format!("⛓️ ChiaHub presence: the era {era} listing waits — {}; waiting costs nothing (retry in {retry} min)", wait.words())
    } else if spaced(e) {
        format!("⛓️ ChiaHub presence: the era {era} listing waits its turn: {e:#} (tried again at each tick)")
    } else {
        let verb = if is_typed_wait(e) { "waits" } else { "failed" };
        format!("⛓️ ChiaHub presence: the era {era} listing {verb}: {e:#} (retry in {retry} min)")
    }
}

/// Whether a knock that failed with `e` uses one of its
/// [`MAX_KNOCK_ATTEMPTS`]. A wait ([`is_typed_wait`]) does not, and every
/// other failure does. That is how this node reads "only a push the peers
/// refused counts" (stage 4 design §5.2): a dry dish, an unread chain or a
/// busy one never ends a knock, while a request that can never leave, such as one to
/// a host card whose key cannot be sealed to, is still dropped after its
/// attempts, instead of being tried for ever.
fn knock_attempt_counts(e: &anyhow::Error) -> bool {
    !is_typed_wait(e)
}

/// Whether `e` is T4's wait (stage 4 design §4.3): somewhere in its chain
/// is `claim_write::BurnerWait::Spaced`, a burner's write held so that it
/// lands at least 32 blocks from another payer's of this node. It is a
/// typed wait ([`is_typed_wait`]), so it is no knock attempt, and it keeps
/// the tick, so the arms keep their order while one waits (listing, then
/// knock, then beacon, then the rooms). Unlike every other wait, the arm
/// that met it does not rest for the retry cadence ([`paced_from`]): the
/// write is due at a block, at most [`SPACING_MAX_BLOCKS`] after the other
/// payer's spend landed, and a rest of [`HEARTBEAT_RETRY_SECS`] could put
/// it a quarter as much again past that block.
///
/// So while one burner's write waits its turn, the arms after it get no
/// tick: neither the knocks behind a waiting listing, but for one the
/// player waits for, which is tried before it ([`AwaitedKnocks`]), nor
/// the beacon and its mark's judging. The wait is the
/// other spend's time in flight, at most [`SPACING_IN_FLIGHT_HOLD`], and
/// then 32 to 64 blocks, so about 40 minutes at the longest behind one
/// spend, and each write queued behind it waits its own turn after it:
/// several knocks go out one at a time (design owner question 9). A spend
/// of the SSF wallet's, which is not spaced itself, starts such a wait
/// each time it goes out.
fn spaced(e: &anyhow::Error) -> bool {
    e.chain().any(|cause| matches!(cause.downcast_ref::<claim_write::BurnerWait>(), Some(claim_write::BurnerWait::Spaced)))
}

/// What an arm's retry cadence counts from after a try at `tried` that
/// ended in `done`: `tried`, or nothing after T4's wait ([`spaced`]), so
/// the arm tries again at its next tick.
fn paced_from<T>(tried: Instant, done: &Result<T>) -> Option<Instant> {
    match done {
        Err(e) if spaced(e) => None,
        _ => Some(tried),
    }
}

/// The line an arm prints after a try that did not write: `line`, unless
/// the try met T4's wait (`waits`, [`spaced`]) and `line` is the line the
/// arm said for its try before, so a run of ticks at which one write waits
/// its turn says so once and not at every tick. `said` is the arm's own
/// memory: the line of its last try if that met T4's wait, and nothing
/// after any other outcome (a write, with no `line`, among them), so the
/// next run is said again. The line names what waits (the listing's and the
/// beacon's era, the knock's host and room), so another write's wait is
/// another line and is said, whatever was said before it.
fn said_once(said: &mut Option<String>, line: Option<String>, waits: bool) -> Option<String> {
    if !waits {
        *said = None;
        return line;
    }
    if *said == line {
        return None;
    }
    said.clone_from(&line);
    line
}

/// Whether the knock arm may try at `now`, the last knock that waited having
/// waited at `wait` ([`knock_attempt_counts`]): at once if none did, and
/// otherwise once [`HEARTBEAT_RETRY_SECS`] have passed, so a wait does not
/// take every tick from the beacon and the rooms (stage 4 design §5.2:
/// attempts are paced by the retry). T4's wait is the one that does not
/// rest the arm ([`knock_not_written`] leaves `wait` as it was): a knock
/// waiting its turn is tried at every tick and takes each one ([`spaced`]).
fn knock_paced(wait: Option<Instant>, now: Instant) -> bool {
    wait.is_none_or(|at| now.duration_since(at) >= Duration::from_secs(HEARTBEAT_RETRY_SECS))
}

/// 🚪 When the knock arm last rested ([`knock_paced`]), kept apart for
/// the knocks the player waits for (`crate::knock_awaited`) and for all
/// the others. Most of a node's knocks are the background's, for the
/// rooms it keeps warm, and one of them that only waited, as a rule for a
/// coin of the lobby dish, rests the arm for [`HEARTBEAT_RETRY_SECS`].
/// A knock the player has just asked for is not held by that rest: it is
/// tried at its first tick, and the arm rests for it only after a wait of its
/// own. Nothing else is written in that rest either ([`AwaitedKnocks`]).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct KnockRests {
    /// Since a knock the player waits for only waited.
    awaited: Option<Instant>,
    /// Since any other knock only waited.
    others: Option<Instant>,
}

impl KnockRests {
    /// The rest the arm goes by at a tick: the awaited knocks' own while
    /// one of them is the arm's to try (`awaited`, [`AwaitedKnocks::next`]),
    /// which it then tries alone (`chia_knock::next_request`); else the
    /// others'.
    fn of(&self, awaited: bool) -> Option<Instant> {
        if awaited {
            self.awaited
        } else {
            self.others
        }
    }

    /// The same rest, for the try of a knock of that kind to begin or end.
    fn of_mut(&mut self, awaited: bool) -> &mut Option<Instant> {
        if awaited {
            &mut self.awaited
        } else {
            &mut self.others
        }
    }
}

/// What the knock arm does with `req` once its knock failed with `e` at
/// `now`, on the heartbeat's own `queue` and `wait` (stage 4 design §5.2).
/// A wait ([`knock_attempt_counts`]) keeps its attempts and goes back in
/// the queue, and the arm rests from `now` (`wait`, which [`knock_paced`]
/// reads). Every other failure uses an attempt: the request goes back in
/// the queue while it has attempts left and is dropped after its
/// [`MAX_KNOCK_ATTEMPTS`]th, `wait` left as it was. Each case says so in
/// the log, in `e`'s own text.
fn knock_failed(mut req: KnockRequest, e: &anyhow::Error, now: Instant, queue: &mut std::collections::VecDeque<KnockRequest>, wait: &mut Option<Instant>) {
    if !knock_attempt_counts(e) {
        *wait = Some(now);
        eprintln!(
            "⛓️ ChiaHub knock: knock on {} for room {} waits: {e:#} — not an attempt; tried again in {} min",
            short(&req.host),
            req.room,
            HEARTBEAT_RETRY_SECS / 60
        );
        queue.push_back(req);
        return;
    }
    req.attempts = req.attempts.saturating_add(1);
    if req.attempts < MAX_KNOCK_ATTEMPTS {
        eprintln!("⛓️ ChiaHub knock: knock on {} for room {} failed: {e:#} (retry next tick)", short(&req.host), req.room);
        queue.push_back(req);
    } else {
        eprintln!(
            "⛓️ ChiaHub knock: knock on {} for room {} failed {} times: {e:#} — dropped, and {}",
            short(&req.host),
            req.room,
            req.attempts,
            crate::chia_knock::ASKED_AGAIN
        );
    }
}

/// The first `claim_write::AlreadyKnocked` in `e`'s chain, if any: a knock
/// whose own key K(h) already wrote this era (stage 4 design §4.1, the knock
/// row: K(h) is never spent again). It is read through the whole chain, so
/// a writer's context around it still finds it.
fn already_knocked(e: &anyhow::Error) -> Option<&claim_write::AlreadyKnocked> {
    e.chain().find_map(|cause| cause.downcast_ref::<claim_write::AlreadyKnocked>())
}

/// The one line the knock arm prints for a knock that is not written and is
/// not tried again, or `None` for every other error, which goes to
/// [`knock_failed`] ([`knock_not_written`]). There are two such knocks:
/// - one [`Withdrawn`] at spend time (#272 review round 5): the room's word
///   changed while the spend was prepared. Its line is the one the knock arm
///   always gave it, word for word, and it is read as the arm always read
///   it, from the error itself;
/// - one whose own key K(h) already wrote this era
///   (`claim_write::AlreadyKnocked`, stage 4 design §4.1, the knock row; §9:
///   a coin K(h) wrote means "already knocked"). It uses no attempt, and this
///   run does not knock on that host again this era ([`ChainKnocked`]); a
///   restart reads the key's coins again and gets the same answer.
///
/// Each line names the host by its shortened node id ([`short`]) and the
/// room, and no key, puzzle hash or address: `AlreadyKnocked`'s text names
/// none.
fn knock_dropped_line(req: &KnockRequest, e: &anyhow::Error) -> Option<String> {
    if e.downcast_ref::<Withdrawn>().is_some() {
        return Some(format!(
            "⛓️ ChiaHub knock: not knocking on {} for room {} — {e} (the room's word changed while the spend was prepared)",
            short(&req.host),
            req.room
        ));
    }
    already_knocked(e).map(|already| {
        format!(
            "⛓️ ChiaHub knock: not knocking on {} for room {} — {already} (no attempt used; this host is not knocked on again this era by this run)",
            short(&req.host),
            req.room
        )
    })
}

/// The hosts this run found its own knock already written to in one era
/// (`claim_write::AlreadyKnocked`, stage 4 design §9), so that the knock arm
/// skips them for the rest of that era ([`knock_skipped`]): the knock is asked
/// for again (`crate::chia_knock::ASKED_AGAIN`), and without this each request
/// would read K(h)'s coins again only to find the same answer. It is per host,
/// whatever the room, as the knock book's rule of one knock per host per era
/// is (`KnockBook::knocked_this_era`, §5.2). RAM only, like the queue: a
/// restart reads the key's coins once more. It holds one era at a time, and
/// a note for another era forgets the one before. A note is not judged again
/// within the era: a reorganization that later takes away the records that
/// answered (§10, Reorg) does not bring the host back before the era ends.
#[derive(Debug, Default, PartialEq, Eq)]
struct ChainKnocked {
    era: u64,
    hosts: HashSet<String>,
}

impl ChainKnocked {
    /// Note that `host`'s knock in `era` was already written by its own key.
    /// A note for another era than the one held forgets that era's hosts.
    fn note(&mut self, host: &str, era: u64) {
        if era != self.era {
            self.era = era;
            self.hosts.clear();
        }
        self.hosts.insert(host.to_string());
    }

    /// Whether `host` was noted in `era`.
    fn holds(&self, host: &str, era: u64) -> bool {
        self.era == era && self.hosts.contains(host)
    }
}

/// Whether the knock arm skips a queued request to `host` in `era` without
/// trying it: the knock book holds a knock on that host this era
/// (`KnockBook::knocked_this_era`, one knock per host per era, stage 4
/// design §5.2), or this run found that host's knock already written by its
/// own key ([`ChainKnocked`]). Either way it is per host, whatever the room.
fn knock_skipped(book: &KnockBook, found: &ChainKnocked, host: &str, era: u64) -> bool {
    book.knocked_this_era(host, era) || found.holds(host, era)
}

/// Why the knock arm drops a queued request without trying it
/// ([`knock_drop`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum KnockDrop {
    /// The room no longer uses cards: its toggle was turned, or the
    /// browser declared the room public.
    NoCards,
    /// The host was knocked on this era already ([`knock_skipped`]).
    Knocked,
    /// The two are linked in the room meanwhile: a link by any path
    /// cancels the knock.
    Linked,
}

/// What the knock arm asks of a queued request before it tries it (stage
/// 4 design §5.2): the room still uses cards (`uses_cards`), the host was
/// not knocked on this era already (`knocked`), and the two are not
/// linked meanwhile (`linked`). The first of the three that fails is why
/// the request is dropped; `None` for a request that stands.
fn knock_drop(uses_cards: bool, knocked: bool, linked: bool) -> Option<KnockDrop> {
    match (uses_cards, knocked, linked) {
        (false, _, _) => Some(KnockDrop::NoCards),
        (true, true, _) => Some(KnockDrop::Knocked),
        (true, false, true) => Some(KnockDrop::Linked),
        (true, false, false) => None,
    }
}

/// [`knock_drop`] of a knock on `host` for `room` in `era`, on the hub's word
/// of the moment (`found`: [`ChainKnocked`]), and for one that stands the key
/// of its room, which the knock is written under. Asked by the knock arm of
/// the request it takes, and by [`awaited_knocks`] of every knock the player
/// waits for, queued or still to come from a running dial, so that nothing is
/// held for one the arm would drop. Each of the hub's locks is taken and given
/// back in its turn.
fn knock_stands(hub: &crate::SharedHub, found: &ChainKnocked, room: &str, host: &str, era: u64) -> Result<[u8; 32], KnockDrop> {
    let cap = hub.chia_rooms.lock().unwrap().get(room).cloned().filter(|c| c.may_use_cards());
    let knocked = knock_skipped(&hub.knocks.lock().unwrap(), found, host, era);
    let linked = host.parse::<iroh::PublicKey>().is_ok_and(|pk| crate::linked_in_room(hub, room, &pk));
    match (knock_drop(cap.is_some(), knocked, linked), cap) {
        (None, Some(cap)) => Ok(cap.room_key),
        (why, _) => Err(why.unwrap_or(KnockDrop::NoCards)),
    }
}

/// What the knock arm does with `req` once its knock in `era` was not
/// written, with `e`, at `now`, on the heartbeat's own `queue`, `wait` and
/// `found` (stage 4 design §5.2). A knock withdrawn at spend time, or one
/// whose own key already wrote ([`knock_dropped_line`]), is dropped with its
/// one line: it is not queued again, it uses no attempt, and the arm's rest
/// (`wait`) is left as it was. One already written also notes its host in
/// `found`, so the arm skips that host for the rest of the era
/// ([`knock_skipped`]). Every other error goes to [`knock_failed`], exactly
/// as before.
///
/// A knock that met T4's wait ([`spaced`], stage 4 design §4.3: "waiting is
/// not a knock attempt") goes back to the FRONT of the queue, its attempts
/// as they were and the arm's rest as it was, so the arm tries it again at
/// its next tick and it goes out at its due block, in its place. Its line
/// is returned, not printed, for the arm to say once for a run of such
/// ticks ([`said_once`]); every other case returns none.
///
/// `claim_write::AlreadyKnocked` is no typed wait ([`is_typed_wait`]), and
/// [`knock_failed`] would count it as an attempt and queue it again, to read
/// the same records under the same key: so it is caught here, before
/// [`knock_failed`].
fn knock_not_written(
    req: KnockRequest,
    e: &anyhow::Error,
    era: u64,
    now: Instant,
    queue: &mut std::collections::VecDeque<KnockRequest>,
    wait: &mut Option<Instant>,
    found: &mut ChainKnocked,
) -> Option<String> {
    if spaced(e) {
        let line = format!(
            "⛓️ ChiaHub knock: knock on {} for room {} waits its turn: {e:#} — not an attempt; tried again at each tick",
            short(&req.host),
            req.room
        );
        queue.push_front(req);
        return Some(line);
    }
    let Some(line) = knock_dropped_line(&req, e) else {
        knock_failed(req, e, now, queue, wait);
        return None;
    };
    if already_knocked(e).is_some() {
        found.note(&req.host, era);
    }
    println!("{line}");
    None
}

/// The line the knock arm prints once a knock for `host` in `room` is
/// written in `era` under `hint`, its push acknowledged (`acked`) or
/// unanswered. A knock is written from its own burner key K(h) (stage 4
/// design §4.1, the knock row), and the line says so at its end, as the
/// listing's line names its edition's key. It names the host by its
/// shortened node id ([`short`]) and the hint by its first 16 hex digits,
/// and no key, puzzle hash or address: who paid is said by kind alone.
fn knock_sent_line(acked: bool, host: &str, room: &str, era: u64, hint: Bytes32) -> String {
    let hint_hex = hex::encode(hint.to_bytes());
    format!(
        "⛓️ ChiaHub knock: {} on {} for room {room} in era {era} · inbox hint {} — both sides dial on the confirmation height · from its own burner key",
        if acked { "knocked" } else { "knock pushed, unanswered (filed as pending; the chain's word settles it)" },
        short(host),
        &hint_hex[..16]
    )
}

/// The beacon's own key B, which is never the key of a sealed record: a
/// clear-text node id must never share coin lineage with the sealed records
/// (D7). The lobby dish funds each of its writes, as it funds every
/// burner's (stage 4 design §5.1), and no coin of B's ever parents a sealed
/// record: a gift to B is spent only to B, by the beacon (R3 in §4.2). An older
/// version called it the beacon wallet's key and had it funded SEPARATELY,
/// and a coin sent to it then is B's still. It is blake3 of the WALLET
/// key (m/12381/8444/2/0,
/// chia_wallet.rs) then `from_seed`, so no second secret is kept, and
/// deliberately off every m/12381/8444/2/* path, so Sage and the Chia wallet
/// restoring the node's 24 words never see or co-spend beacon coins (only
/// Star Station brings the beacon back from the words). Its address changes
/// with every re-mint.
pub fn beacon_wallet_key(chia_sk: &SecretKey) -> SecretKey {
    // The copy of the wallet key's bytes and the beacon key's whole seed are
    // wiped when they go out of scope, as chia_burner.rs wipes what a
    // burner's derivation passes through. The bytes hashed are the same, so
    // the key and its address are what they always were.
    let wallet = zeroize::Zeroizing::new(chia_sk.to_bytes());
    let seed = zeroize::Zeroizing::new(blake3::derive_key(CTX_BEACON_WALLET, &wallet[..]));
    SecretKey::from_seed(&seed[..])
}

/// What the beacon last wrote.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct BeaconMark {
    pub era: u64,
    pub last_at: u64,
    pub hint: String,
    #[serde(default)]
    pub node_id: Option<String>,
    /// The parent of the beacon's own coin, hex: the coin whose spend made the
    /// coin carrying the beacon under the hint, which is how the write is
    /// found again ([`crate::chia_resolve::child_under_hint`]). It is the
    /// gift g, and `parked` names the dish coin F the spend consumed (stage 4
    /// design §4.1, §4.4). For a beacon an older version wrote from a coin of
    /// B's own it is also the input the spend consumed.
    #[serde(default)]
    pub coin_id: String,
    /// The digest of the memo the beacon carried, hex
    /// ([`crate::chia_resolve::memo_digest`]): only a coin whose output
    /// carries it confirms the beacon, not the same coin made again by
    /// another write of ours from its input. A digest of public chain data:
    /// it holds no key material. Empty in a mark an older node wrote, which
    /// is judged by its hint alone.
    #[serde(default)]
    pub memo: String,
    /// The beacon's own coin was read back under the era's hint. Until then
    /// the write is PENDING (#272 review): the peers' acceptance puts a spend
    /// in a mempool, and a spend can still be dropped from it. A
    /// pending mark is settled by the chain's word — confirmed, or dead and
    /// then written again — never by the clock, and never written over.
    #[serde(default)]
    pub confirmed: bool,
    /// The height the beacon's own coin was read back at, 0 while pending
    /// (#272 review round 9): a listing judged at or past it that lacks the
    /// coin says the block that held it is gone; one judged below it says
    /// nothing. 0 too in a mark written before the height was kept: judged
    /// again from the start.
    #[serde(default)]
    pub confirmed_height: u32,
    /// A lookup on the agreed lane found the beacon's coin unmoved
    /// [`crate::chia_knock::SETTLED_DEPTH`] blocks deep: final, judged no more
    /// (round 9). Until then a confirmed mark is judged again each tick, as a
    /// knock is: a shallow reorganization can drop the block that confirmed
    /// it, and a mark final at its first inclusion would leave the node
    /// without a beacon for the rest of the era, restart or not.
    #[serde(default)]
    pub settled: bool,
    /// The wallet lease's number for the beacon's spend (#272 review round
    /// 12): while the lease holds it, an input listed spent with no coin under
    /// the hint is a fork between the two lookups, not another write of ours
    /// ([`crate::chia_resolve::write_standing`]). `None` in a mark an older
    /// node wrote.
    #[serde(default)]
    pub spend: Option<u64>,
    /// The on-chain input the wallet lease parked for the beacon's spend,
    /// hex, as the presence mark files it ([`NodePublishMark::parked`]): the
    /// same coin as `coin_id` for every write but a burner's first, whose
    /// `coin_id` is the gift g and whose parked input is the dish coin F.
    /// Empty in a mark an older node wrote, whose one coin is both.
    #[serde(default)]
    pub parked: String,
    /// Who paid for the beacon, as the lease parked its spend: the payer's
    /// [`Payer::hex`] text, the beacon wallet's ([`Payer::of`] its key) for a
    /// beacon it pays for and the burner's for a burner's, filed to be
    /// compared as text and never parsed back (stage 4 design §4.4, PR 10).
    /// Every beacon this build files names one. `None` in a mark an older
    /// node wrote, whose beacon the beacon wallet paid for.
    #[serde(default)]
    pub payer: Option<String>,
}

impl BeaconMark {
    /// The mark a beacon write leaves once its push returned: pending until
    /// the chain's word, naming what its lookup judges it by — its coins (its
    /// parent and its parked input, stage 4 design §4.4), its hint, the
    /// digest of its memo and the lease's number for its spend — and its
    /// payer, the one the lease parked the spend under.
    pub fn written(era: u64, last_at: u64, hint: Bytes32, write: &MemoWrite, node_id: String) -> Self {
        BeaconMark {
            era,
            last_at,
            hint: hex::encode(hint.to_bytes()),
            node_id: Some(node_id),
            coin_id: hex::encode(write.coins.parent.to_bytes()),
            memo: hex::encode(write.memo.to_bytes()),
            confirmed: false,
            confirmed_height: 0,
            settled: false,
            spend: write.spend,
            parked: hex::encode(write.coins.parked.to_bytes()),
            payer: Some(write.payer.hex()),
        }
    }

    pub fn load(path: &std::path::Path) -> Option<Self> {
        let bytes = std::fs::read(path).ok()?;
        let _ = crate::chia_contact::tighten_private(path);
        serde_json::from_slice(&bytes).ok()
    }

    pub fn save(&self, path: &std::path::Path) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        crate::chia_contact::write_private(path, &bytes)
    }

    /// Judged this tick (#272 review round 9): a mark of this era, as this
    /// identity, naming a coin, that no lookup has settled yet — pending, or
    /// confirmed and not yet found [`crate::chia_knock::SETTLED_DEPTH`] deep.
    pub fn unsettled_for(&self, era: u64, node_id: &str) -> bool {
        self.era == era && self.node_id.as_deref() == Some(node_id) && !self.settled && !self.coin_id.is_empty()
    }
}

/// Once per era, as this node id: a new era, no mark, or a mark another
/// identity left. A mark of this era and identity holds whether confirmed or
/// still pending — it is judged by [`beacon_step`] on the chain's word, and
/// the heartbeat clears it (so the beacon is due again) only on the word that
/// the write is dead, or confirmed outside its era.
pub fn beacon_due(mark: Option<&BeaconMark>, era: u64, node_id: &str) -> bool {
    match mark {
        None => true,
        Some(m) => m.era != era || m.node_id.as_deref() != Some(node_id),
    }
}

/// How recent the other network's beacon mark in this data folder must be
/// to hold this network's beacon back (stage 4 design §4.5 (7)): 14 days,
/// which is also how long a beacon says it lives ([`beacon_memo`]'s
/// `expires_at`).
const BEACON_GUARD_SECS: u64 = 2 * ERA_SECS;

/// What the beacon guard found of the other network's beacon in this data
/// folder ([`read_other_beacon`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum OtherBeacon {
    /// No mark there: this folder holds no beacon of the other network's.
    None,
    /// A mark dated this time, in unix seconds: its `last_at` when it
    /// parses, and otherwise the time the file last changed, which no
    /// beacon it recorded is later than.
    At(u64),
    /// Something is at the mark's path that can be neither read nor dated.
    Unreadable,
}

/// The network whose beacon in this data folder holds `net`'s beacon back
/// (stage 4 design §4.5 (7)): the beacon carries the node id in the clear,
/// and `iroh_node_id.key` is shared by every network, so one node's beacons
/// on two networks link its two chains. The match names every network, so a
/// third one does not build until its pair is decided.
fn other_beacon_net(net: crate::chia_network::ChiaNet) -> crate::chia_network::ChiaNet {
    use crate::chia_network::ChiaNet;
    match net {
        ChiaNet::Testnet11 => ChiaNet::Mainnet,
        ChiaNet::Mainnet => ChiaNet::Testnet11,
    }
}

/// The first file the beacon guard reads on `net`: the other network's
/// beacon mark ([`other_beacon_net`], [`BEACON_MARK_FILE`]), relative to the
/// data folder as every node file is. Never `net`'s own mark.
fn other_beacon_mark(net: crate::chia_network::ChiaNet) -> std::path::PathBuf {
    other_beacon_net(net).path(BEACON_MARK_FILE)
}

/// The second file the beacon guard reads on `net`: the other network's
/// dated beacon push ([`BEACON_PUSHED_FILE`], [`date_beacon_push`]), beside
/// its mark. Never `net`'s own.
fn other_beacon_pushed(net: crate::chia_network::ChiaNet) -> std::path::PathBuf {
    other_beacon_net(net).path(BEACON_PUSHED_FILE)
}

/// What the other network's two beacon files in the data folder `data` say
/// together to the guard on `net`, with the file that says it: its beacon
/// mark ([`other_beacon_mark`]) and its dated push
/// ([`other_beacon_pushed`]), each read without changing it
/// ([`read_other_beacon`]). A file that cannot be read or dated decides,
/// the mark first; otherwise the later date decides, the mark's when the
/// two are the same; and with neither file there, there is no beacon, and
/// the file named is the mark.
fn other_beacon(data: &std::path::Path, net: crate::chia_network::ChiaNet) -> (std::path::PathBuf, OtherBeacon) {
    let weight = |seen: OtherBeacon| match seen {
        OtherBeacon::None => (0, 0),
        OtherBeacon::At(at) => (1, at),
        OtherBeacon::Unreadable => (2, 0),
    };
    let (mark, pushed) = (data.join(other_beacon_mark(net)), data.join(other_beacon_pushed(net)));
    let (of_mark, of_push) = (read_other_beacon(&mark), read_other_beacon(&pushed));
    if weight(of_push) > weight(of_mark) {
        (pushed, of_push)
    } else {
        (mark, of_mark)
    }
}

/// What [`BEACON_PUSHED_FILE`] holds: when a beacon push of its network was
/// last made, in unix seconds. The field has the beacon mark's name, so one
/// reader dates both files ([`read_other_beacon`]).
#[derive(Serialize, Deserialize)]
struct BeaconPushed {
    last_at: u64,
}

/// Dates a beacon push of this network at `at` (unix seconds) in the
/// network's own [`BEACON_PUSHED_FILE`] at `path`. The file then holds `at`,
/// or the date it held when that is the later one: the date only moves
/// forward. A file there that is no dated push is dated by when it last
/// changed, as the guard dates it, and replaced. One that can be neither
/// read nor dated is an error, and so is a write that fails (the folder is
/// not there, the disk is full): whoever asked then sends nothing.
///
/// Why the file is kept (stage 4 design §4.5 (7)). The guard holds one
/// network's beacon back for 14 days after the other's, since both carry
/// this node's id in the clear. The beacon mark alone does not always show
/// a network's last beacon. It is saved after the push, so a stop between
/// the two leaves a beacon with no mark. And it is removed when its beacon
/// is judged dead or confirmed outside its era ([`BeaconStep::Forget`]),
/// and a beacon confirmed outside its era is on the chain. So each network
/// dates its push here before the bundle is built
/// ([`beacon_on_path`]), and a mark's date is carried here before the mark
/// is removed ([`forget_beacon_mark`]) or replaced by the next write's
/// ([`date_beacon_push_over`]). The node never moves the date back and
/// never removes the file.
///
/// What the date is, and what the guard keeps by it. `at` is the time the
/// try's beacon is issued at, the same value its memo carries
/// ([`beacon_memo`]), and the memo's expiry is [`BEACON_GUARD_SECS`] after
/// it: the guard's 14 days are a beacon's lifetime. So when the guard lets
/// one network's beacon out, every beacon the other network may have
/// handed a peer is past the expiry it carries, and a reader, which takes
/// no beacon past its expiry (`chia_resolve::decode_beacon_for`), holds an
/// unexpired beacon of this node id from one network at most. That is also
/// why the date never moves back: a push dated ahead by a clock that was
/// wrong made a beacon that carries that date.
///
/// What the guard does not keep: when a block takes a beacon in. A bundle
/// the lease hands the peers again ([`WalletLease::asks_the_peers`]) is
/// the same bundle, with the dates it was issued with, so a block can take
/// it in later than this file says, and the file's date is not moved for
/// it. A reader takes it only from a block of its era and before its
/// expiry; the chain shows the node id in the later block all the same.
///
/// What the file costs: a push dated here that did not leave after all
/// (the lease would not park it, every peer refused it, the node stopped
/// in between), or that never landed, still holds the other network's
/// beacon back for 14 days, and a node whose pushes keep failing dates
/// each try, so the other network waits 14 days from the last of them.
/// That is the guard's side to err on, and it touches only a data folder
/// that beacons on both networks. And a network's own beacon now needs
/// this file written: where it cannot be (a full disk, a read-only
/// folder), the beacon is not sent until it can.
fn date_beacon_push(path: &std::path::Path, at: u64) -> std::io::Result<()> {
    let at = match read_other_beacon(path) {
        OtherBeacon::None => at,
        OtherBeacon::At(held) => held.max(at),
        OtherBeacon::Unreadable => return Err(std::io::Error::other("it is there but can be neither read nor dated")),
    };
    let bytes = serde_json::to_vec(&BeaconPushed { last_at: at }).map_err(std::io::Error::other)?;
    crate::chia_contact::write_private(path, &bytes)
}

/// Dates a beacon try's push at `at` in the network's dated push at
/// `pushed` ([`date_beacon_push`]), and no earlier than the network's own
/// beacon mark at `mark` is dated ([`read_other_beacon`], which reads it
/// without changing it). The write that follows replaces that mark: the
/// heartbeat saves the new one over it, and never through
/// [`forget_beacon_mark`]. A mark this build wrote is dated no later than
/// the push on file, which was dated before its beacon left. A mark an
/// older build wrote has no dated push beside it, and where the clock ran
/// ahead when it was written and has been put right since, its date is
/// later than `at`: saved over with nothing kept, that date would be on
/// neither file, and the other network's guard would open 14 days after
/// this write while the beacon the old mark recorded still carries the
/// later date. A mark that can be neither read nor dated is an error, as
/// a dated push that cannot be is, and nothing is dated.
fn date_beacon_push_over(pushed: &std::path::Path, mark: &std::path::Path, at: u64) -> std::io::Result<()> {
    let at = match read_other_beacon(mark) {
        OtherBeacon::None => at,
        OtherBeacon::At(held) => held.max(at),
        OtherBeacon::Unreadable => return Err(std::io::Error::other("this network's beacon mark is there but can be neither read nor dated")),
    };
    date_beacon_push(pushed, at)
}

/// Removes the beacon mark at `mark`, whose beacon was written at `last_at`,
/// once the chain's word forgets it ([`BeaconStep::Forget`]). The date is
/// carried into the network's dated push at `pushed` first
/// ([`date_beacon_push`]), so the other network's guard still finds it, and
/// the mark is removed only then: a mark an older build wrote has no dated
/// push beside it. If the date cannot be saved the mark is left where it
/// is, for the guard to read, and the error comes back. A mark that is
/// already gone is no error.
fn forget_beacon_mark(mark: &std::path::Path, pushed: &std::path::Path, last_at: u64) -> std::io::Result<()> {
    date_beacon_push(pushed, last_at)?;
    match std::fs::remove_file(mark) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// What a beacon file at `path` says of its date ([`OtherBeacon`]): the
/// other network's beacon mark or its dated push, for the guard, or this
/// network's own dated push, for [`date_beacon_push`]. It is
/// read without changing it: the bytes are read as they are, never through
/// [`BeaconMark::load`], which tightens the file's mode, a change to another
/// network's file. Only `last_at` is parsed, so a mark any build wrote is
/// read. Nothing at the path, or a path that runs through something that is
/// no folder, is no beacon. A file that is there but does not parse, or
/// cannot be read, is dated by when it last changed, which is no earlier
/// than any beacon it recorded, so the guard fails closed. A path that
/// cannot even be dated is [`OtherBeacon::Unreadable`], and the guard
/// refuses on it.
fn read_other_beacon(path: &std::path::Path) -> OtherBeacon {
    #[derive(Deserialize)]
    struct LastAt {
        last_at: u64,
    }
    let absent = |e: &std::io::Error| matches!(e.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory);
    match std::fs::read(path) {
        Ok(bytes) => {
            if let Ok(mark) = serde_json::from_slice::<LastAt>(&bytes) {
                return OtherBeacon::At(mark.last_at);
            }
        }
        Err(e) if absent(&e) => return OtherBeacon::None,
        Err(_) => {}
    }
    match std::fs::metadata(path).and_then(|m| m.modified()) {
        Ok(changed) => match changed.duration_since(std::time::UNIX_EPOCH) {
            Ok(since) => OtherBeacon::At(since.as_secs()),
            Err(_) => OtherBeacon::Unreadable,
        },
        Err(e) if absent(&e) => OtherBeacon::None,
        Err(_) => OtherBeacon::Unreadable,
    }
}

/// The beacon guard (stage 4 design §4.5 (7)): why `net`'s beacon is not
/// written at `now_unix`, given what the other network's beacon files say
/// (`seen`, and `file` the one that says it: its mark or its dated push,
/// [`other_beacon`]; the lines call either the record of that network's
/// last beacon), or `None` when it may be. A file dated less than
/// [`BEACON_GUARD_SECS`] ago refuses, and so does one dated ahead of
/// `now_unix`, with a line of its own that says a clock was wrong: the
/// guard holds until 14 days after the date either way, since a beacon
/// pushed under that date carries it. One exactly 14 days old does not
/// refuse. A file that cannot be read or dated refuses too. Any mark
/// counts, pending or confirmed, whatever node id it names. The lines name
/// the two networks and the file, and no key, puzzle hash or address.
fn beacon_guard(net: crate::chia_network::ChiaNet, file: &std::path::Path, seen: OtherBeacon, now_unix: u64) -> Option<String> {
    let (other, days) = (other_beacon_net(net), BEACON_GUARD_SECS / 86_400);
    match seen {
        OtherBeacon::None => None,
        OtherBeacon::At(at) if now_unix.saturating_sub(at) >= BEACON_GUARD_SECS => None,
        OtherBeacon::At(at) if at > now_unix => Some(format!(
            "⛓️ ChiaHub beacon: not written on {} while this data folder's last {} beacon ({}) is dated ahead of this computer's clock, which was wrong when that file was written or is wrong now: both beacons carry this node's id in the clear, so the two chains would be linked (stage 4 design §4.5 (7)); it goes out {days} days after that date",
            net.name(),
            other.name(),
            file.display()
        )),
        OtherBeacon::At(_) => Some(format!(
            "⛓️ ChiaHub beacon: not written on {} while this data folder's last {} beacon ({}) is less than {days} days old: both beacons carry this node's id in the clear, so the two chains would be linked (stage 4 design §4.5 (7)); it goes out once that beacon is {days} days old",
            net.name(),
            other.name(),
            file.display()
        )),
        OtherBeacon::Unreadable => Some(format!(
            "⛓️ ChiaHub beacon: not written on {}: this data folder's record of its last {} beacon ({}) is there but cannot be read, so it may hold a beacon of the last {days} days, which would link the two chains (stage 4 design §4.5 (7)); it is read again at each try",
            net.name(),
            other.name(),
            file.display()
        )),
    }
}

/// What the beacon's slot gate remembers between ticks
/// ([`beacon_arm_due`]): the first agreed peak this run saw in the era, and
/// the late start drawn for it when it was at or past the beacon's slot
/// (stage 4 design §4.3: T5's slot, with T2's late start, since the beacon
/// carries the node id in the clear and a write at the first reachable tick
/// would mark when the station came online). It lives in memory for one
/// run: a restart draws again, and only the slot survives it, derived from
/// the root.
#[derive(Default, Debug)]
pub(crate) struct BeaconClock {
    first: Option<FirstPeak>,
    /// The last agreed peak the clock was shown: what an absence is told
    /// by ([`note_peak`]).
    last_peak: Option<u32>,
}

impl BeaconClock {
    /// Notes `peak`, an agreed peak in era `era`, whose beacon slot is
    /// `slot` blocks into the era ([`note_peak`]). The first one this run
    /// sees in an era is kept, with a late start of 0 to
    /// [`LATE_START_MAX_BLOCKS`] blocks drawn for it if it is at or past
    /// the slot; later peaks of the era change nothing, but for a run back
    /// from an absence with the beacon's block passed, which draws a late
    /// start from the peak it came back at.
    fn see_peak<R: rand::Rng + ?Sized>(&mut self, era: u64, peak: u32, slot: u64, rng: &mut R) {
        note_peak(&mut self.first, &mut self.last_peak, era, peak, slot, rng);
    }

    /// Whether the beacon's slot is open at `peak` in era `era`: from the
    /// slot, `slot` blocks into the era, or, when a late start was drawn
    /// for the era, from its due block ([`late_due_at`], which ends it
    /// before the era guard).
    fn open(&self, era: u64, peak: u32, slot: u64) -> bool {
        let peak = u64::from(peak);
        match self.first.filter(|f| f.era == era) {
            Some(FirstPeak { peak: first, late: Some(d), .. }) => peak >= late_due_at(first, d, era),
            _ => peak >= era_start(era).saturating_add(slot),
        }
    }
}

/// T5 (stage 4 design §4.3): whether the beacon's slot is open at `peak` in
/// era `era`. The beacon is due no earlier than slot(3, e) blocks into its
/// era, the slot `root` gives, or after the late start `clock` drew for a
/// run that first saw the era past that slot ([`BeaconClock`]).
fn beacon_slot_open(root: &crate::chia_burner::BurnerRoot, clock: &BeaconClock, era: u64, peak: u32) -> bool {
    clock.open(era, peak, root.slot(chia_lane::KIND_BEACON, era))
}

/// What the beacon arm knows when it asks whether the beacon is due
/// ([`beacon_arm_due`]).
struct BeaconFacts<'a> {
    /// This node accepted an unsolicited direct inbound connection this era.
    reachable: bool,
    /// This node serves the welcome room ([`serves_welcome_room`]).
    serves_welcome: bool,
    /// The retry cadence has passed since the last try.
    retry_ok: bool,
    /// The pause for another copy of this station holds (stage 4 design
    /// §10, [`ForeignPause`]).
    paused: bool,
    /// The root the beacon's slot comes from.
    root: &'a crate::chia_burner::BurnerRoot,
    mark: Option<&'a BeaconMark>,
    era: u64,
    peak: u32,
    node_id: &'a str,
}

/// Notes a tick's agreed peak on the beacon's clock. The heartbeat calls it
/// as soon as it has the tick's peak, before the listing's or a knock's arm
/// can take the tick (one spend per tick), so the era's first peak is the
/// first one this run saw (stage 4 design §4.3 T2) and not the first one
/// the beacon's own arm was reached on: a run that saw the era before the
/// beacon's slot then draws no late start, and one that saw it past the
/// slot counts its late start from that first peak, however many ticks the
/// other arms took. With no agreed peak (0) nothing is noted.
fn beacon_sees_peak<R: rand::Rng + ?Sized>(clock: &mut BeaconClock, root: &crate::chia_burner::BurnerRoot, peak: u32, rng: &mut R) {
    if peak > 0 {
        let era = chia_lane::era_of(peak);
        clock.see_peak(era, peak, root.slot(chia_lane::KIND_BEACON, era), rng);
    }
}

/// Whether the beacon arm tries a write this tick: no pause for another
/// copy of this station, reachable, serving the welcome room, the retry
/// cadence passed, no beacon of this era as this node id on record
/// ([`beacon_due`]), and the era's beacon slot open ([`beacon_slot_open`]).
/// The network is not asked: B writes as a burner key on every network
/// (stage 4 design §13 rows 10 and 12), and the beacon is the operator's to
/// turn on. The heartbeat has noted the tick's peak on `clock` by then
/// ([`beacon_sees_peak`]); it is noted here again, whatever else holds,
/// which changes nothing once the era's first peak is kept, so the rule is
/// whole for a caller that noted none.
fn beacon_arm_due<R: rand::Rng + ?Sized>(clock: &mut BeaconClock, f: &BeaconFacts<'_>, rng: &mut R) -> bool {
    clock.see_peak(f.era, f.peak, f.root.slot(chia_lane::KIND_BEACON, f.era), rng);
    !f.paused && f.reachable && f.serves_welcome && f.retry_ok && beacon_due(f.mark, f.era, f.node_id) && beacon_slot_open(f.root, clock, f.era, f.peak)
}

/// #231 P6b: the standing of a pending beacon mark — the lease's word on its
/// input FIRST (#272 review round 2: a beacon confirming after the chain was
/// read but before the lease reconciled read as dropped), then its own coin
/// under the era's hint and its input's spent flag
/// ([`crate::chia_resolve::write_standing`]), with whether a listing run to its
/// end and judged at or past the mark's confirmation lacked the coin
/// ([`crate::chia_resolve::HintChild::gone_since`], round 9: the block that
/// confirmed it is gone). `None` when the chain could not be asked this tick,
/// or the mark names no coin (nothing to judge). The lease is asked in the
/// same breath whether it still holds the mark's spend (round 12), so an
/// input listed spent with no coin under the hint by a fork between the two
/// lookups reads pending, not dead. The coin under the hint confirms the
/// beacon only if its output carries the memo whose digest the mark keeps
/// (an older node's mark keeps none: its hint alone).
pub async fn beacon_standing(client: &impl ChainAccess, mark: &BeaconMark) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
    beacon_standing_on(&WALLET_LEASE, crate::chia_network::net(), client, mark).await
}

/// [`beacon_standing`] against a given lease on `net` (the tests' own). The
/// mark's coins ([`WriteCoins::filed`]: its `coin_id` and the `parked` input
/// beside it, one coin in a mark an older node saved) and its hint are
/// parsed first, so a mark that names no coin, or a malformed coin, parked
/// input or hint, is `None` (nothing to judge) before the lease or the chain
/// is asked; a memo digest it does not keep, or keeps malformed, is none, and
/// the coin is judged by its hint alone.
async fn beacon_standing_on(
    lease: &WalletLease,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    mark: &BeaconMark,
) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
    let coins = WriteCoins::filed(&mark.coin_id, &mark.parked)?;
    let hint = crate::chia_resolve::parse_hex32(&mark.hint)?;
    let memo = crate::chia_resolve::parse_hex32(&mark.memo);
    write_standing_on(lease, net, client, coins, hint, memo, mark.spend, mark.confirmed_height, "beacon").await
}

/// 📖 The chain's word on this node's presence write ([`beacon_standing`] for
/// the listing the Phone Book's icon stands on): its standing, and whether a
/// listing judged past the height it was confirmed at lacks its coin.
pub async fn presence_standing(client: &impl ChainAccess, mark: &NodePublishMark) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
    presence_standing_on(&WALLET_LEASE, crate::chia_network::net(), client, mark).await
}

/// [`presence_standing`] against a given lease on `net` (the tests' own),
/// the mark read as [`beacon_standing_on`] reads a beacon's.
async fn presence_standing_on(
    lease: &WalletLease,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    mark: &NodePublishMark,
) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
    let coins = WriteCoins::filed(&mark.coin_id, &mark.parked)?;
    let hint = crate::chia_resolve::parse_hex32(&mark.hint)?;
    let memo = crate::chia_resolve::parse_hex32(&mark.memo);
    write_standing_on(lease, net, client, coins, hint, memo, mark.spend, mark.confirmed_height, "presence").await
}

/// A write's standing against `lease` on `net` (the process-wide ones in
/// production; tests bring their own, and read no environment): the lease's
/// word on the write's input and whether it still holds `spend`, then the
/// write's own coin under `hint` — carrying the memo of digest `memo`, when
/// the mark keeps one ([`crate::chia_resolve::child_under_hint`]) — and the
/// input's spent height, judged
/// together by [`crate::chia_resolve::write_standing`], with whether a
/// listing judged past `confirmed_height` lacks the coin; `None` when the
/// chain could not be asked. Each lookup asks about its own coin of the write
/// (stage 4 design §4.4): the lease's word and the spent height about
/// `coins.parked`, the input the lease parked for the spend, and the hint
/// lookup about `coins.parent`, which the write's own coin names as its
/// parent. For a spend-to-self of one coin ([`WriteCoins::one`]) the two
/// are that coin, so every lookup is the one it always was, in the order it
/// always ran: the lease first (#272 review round 2), then the hint, then
/// the input. For a burner's write (`claim_write::build_burner_bundle`)
/// the hint lookup asks about the gift g and the other two about the dish
/// coin F, in the same order.
#[allow(clippy::too_many_arguments)]
async fn write_standing_on(
    lease: &WalletLease,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    coins: WriteCoins,
    hint: Bytes32,
    memo: Option<Bytes32>,
    spend: Option<u64>,
    confirmed_height: u32,
    what: &str,
) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
    let spends: Vec<u64> = spend.into_iter().collect();
    let (words, held) = lease_standing_on(lease, net, client, &[coins.parked], &spends).await;
    let word = words.get(&coins.parked).copied().unwrap_or(LeaseWord::Unknown);
    let ours = spend.is_some_and(|s| held.contains(&s));
    let child = match crate::chia_resolve::child_under_hint(client, hint, coins.parent, memo).await {
        Ok(child) => child,
        Err(e) => {
            eprintln!("⛓️ ChiaHub {what}: could not read under the {what} hint: {e:#}");
            return None;
        }
    };
    let spent_at = match crate::chia_resolve::spent_heights(client, vec![coins.parked]).await {
        Ok(spent) => spent.into_iter().find(|(c, _)| *c == coins.parked).map(|(_, h)| h),
        Err(e) => {
            eprintln!("⛓️ ChiaHub {what}: could not read the {what}'s input: {e:#}");
            return None;
        }
    };
    Some((crate::chia_resolve::write_standing(&child, spent_at, word, ours).for_coins(coins), child.gone_since(confirmed_height)))
}

/// The listing's standing as the lease's records of its own spends tell it
/// (stage 4 design §10, "the new verdict tells ours from foreign by the
/// lease's records"), and the coin it was lost by when another copy of this
/// station took it. `word` is the chain's word on `mark`
/// ([`presence_standing`]). A write dead because its coin went to another
/// spend is retold as dead to another copy
/// ([`crate::chia_resolve::DEAD_FOREIGN`]) when all of this holds: the
/// mark's write was paid for by this station's listing burner for the
/// mark's era, as its words and contact key make that key now
/// (`own_burner`, [`own_listing_burner`]), the
/// mark's write is of one coin (a rewrite of a version up to v0.56.0: the
/// parked coin of every write since is the dish's, which anyone may claim),
/// and exactly one spend of `lease`
/// ever consumed that coin ([`WalletLease::spent_once`]), the mark's own.
/// The coin is spent and that one spend's coin is nowhere, so the spend
/// that took it was not ours, and only a holder of the listing's key could
/// make it.
///
/// Every other word is returned as it came, with no coin: a mark the SSF
/// wallet paid for (its coins are not in those records), and a coin a
/// second spend of ours parked too, where "another spend of ours" stays
/// possible. So is the word on a mark another key
/// paid for, as a write made before `contact.key` or the wallet was
/// replaced leaves on record until this station's next write: whoever
/// still holds that key is no copy of the station this is now, and the
/// pause is for the listing keys of now alone ([`ForeignPause::load`]). The
/// beacon's mark and a knock's entry never come here: twins on the same
/// words share those keys (§3.3), and a spend of theirs by a twin is no
/// fault.
pub(crate) fn listing_word(
    lease: &WalletLease,
    mark: &NodePublishMark,
    own_burner: &str,
    word: Option<(crate::chia_resolve::WriteStanding, bool)>,
) -> (Option<(crate::chia_resolve::WriteStanding, bool)>, Option<Bytes32>) {
    let only_ours = Some(own_burner)
        .filter(|own| mark.payer.as_deref() == Some(*own))
        .and_then(|_| WriteCoins::filed(&mark.coin_id, &mark.parked))
        .filter(|coins| coins.parent == coins.parked && lease.spent_once(&coins.parked))
        .map(|coins| coins.parked);
    match (word, only_ours) {
        (Some((standing, gone)), Some(coin)) => {
            let told = standing.by_another_copy();
            let lost_by = told.is_foreign().then_some(coin);
            (Some((told, gone)), lost_by)
        }
        (word, _) => (word, None),
    }
}

/// The pause for another copy of this station that holds at era `era` and
/// the unix time `now` ([`ForeignPause::holds`], stage 4 design §10), with
/// the log's line printed when it is not the one last said
/// ([`ForeignPause::say`]). The two hours are kept to this clock first
/// ([`ForeignPause::keep_time`]). With no era agreed (`None`) nothing is
/// asked and nothing holds: no era-bound write goes out then anyway.
fn paused_now(pause: &mut ForeignPause, era: Option<u64>, now: u64) -> Option<Paused> {
    let era = era?;
    pause.keep_time(now);
    if let Some(line) = pause.say(era, now) {
        eprintln!("{line}");
    }
    pause.holds(era, now)
}

/// The listing's readout ([`listing_readout`]) while the pause for another
/// copy of this station holds (`paused`, stage 4 design §10): the pause's
/// own words ([`Paused::words`]) in place of the readout's, since they are
/// what the owner must act on, and the held state as the readout gave it.
/// With no pause it is the readout, untouched.
fn paused_readout(paused: Option<Paused>, readout: (Option<String>, ListingHold)) -> (Option<String>, ListingHold) {
    match paused {
        Some(paused) => (Some(paused.words().to_owned()), readout.1),
        None => readout,
    }
}

/// The context of [`pause_keys`].
const CTX_PAUSE_KEYS: &str = "ssf-chia-foreign-pause-keys-v1";

/// The text a pause for another copy of this station is bound to
/// ([`ForeignPause::load`], stage 4 design §10): the same for the same
/// wallet words, contact key and network, and for no others, since those
/// are what the listing's keys come from (§3.2). It is a digest of the
/// address of the listing key of the last era a number can name
/// ([`PAUSE_KEYS_ERA`]), which no chain reaches, so no coin of ours ever
/// sits there; it is one-way besides, kept in the pause's file alone, and
/// printed nowhere.
fn pause_keys(root: &crate::chia_burner::BurnerRoot, ck: &[u8; 32]) -> String {
    hex::encode(blake3::derive_key(CTX_PAUSE_KEYS, &root.presence(ck, PAUSE_KEYS_ERA).puzzle_hash().to_vec()))
}

/// The era whose listing key [`pause_keys`] is made from: one no listing is
/// written in.
const PAUSE_KEYS_ERA: u64 = u64::MAX;

/// Start the lease's watch on the listing key's spent coins afresh once the
/// two hours of a pause for another copy of this station have ended (stage
/// 4 design §10; [`ForeignPause::watch_due`]). The heartbeat asks every
/// tick, before the listing's arm, so the first write after the pause looks
/// with a fresh watch: it adopts what the other copy spent while the pause
/// ran, which is what the pause was for, and stops for none of it. The
/// lease first, then the pause's own record of it: a stop between the two
/// does it once more at the next start, and never leaves it undone. A
/// fresh watch the lease could not save is not recorded as done: the pause
/// holds on ([`ForeignPause::holds`]), so no write looks with a watch a
/// restart would find as it was, and the next tick asks again. `true` when
/// it was done now.
fn renew_watch(lease: &WalletLease, pause: &mut ForeignPause, now: u64) -> bool {
    pause.keep_time(now);
    if !pause.watch_due(now) {
        return false;
    }
    match lease.watch_afresh() {
        Ok(()) => {
            pause.watch_renewed();
            true
        }
        Err(e) => {
            eprintln!("⛓️ ChiaHub: the fresh watch after the pause for another copy of this station could not be saved ({e}); the pause holds until it is");
            false
        }
    }
}

/// Whether the listing's write goes out this tick, the peak's age aside:
/// the listing's step says write, the retry cadence of the last try has run
/// (`retry_ok`), and no pause for another copy of this station holds
/// (`paused`, stage 4 design §10). The pause holds a write that is due and
/// changes nothing else: the step is what it was, so the readout still
/// knows which listing stands.
fn listing_due(step: ListingStep, retry_ok: bool, paused: Option<Paused>) -> bool {
    step == ListingStep::Write && retry_ok && paused.is_none()
}

/// Whether the knock arm takes this tick, the peak's age aside: a request
/// waits, a peak is agreed and is not in the era's guard blocks, T4's wait
/// of the last try has run (`paced`, [`knock_paced`]), and no pause for
/// another copy of this station holds (`paused`, stage 4 design §10). Under
/// the pause a request stays queued and goes out once the pause is over.
fn knock_arm_open(waiting: bool, peak: u32, paced: bool, paused: Option<Paused>) -> bool {
    waiting && peak > 0 && !era_guard(peak) && paced && paused.is_none()
}

/// 🚪 The knocks the player waits for, as the heartbeat finds them at a tick
/// ([`awaited_knocks`]): those for a room a page said they wait for in the
/// last half hour, which a page has open and which nobody this node is linked
/// to there has brought yet (`crate::knock_awaited`).
///
/// While there is one, queued or still to come from a dial that runs, it is
/// the one thing written: neither the listing goes out, nor the beacon (which
/// asks only with LIST ME on, since no knock is written without it), nor
/// another of the queue's knocks. One spend goes out per tick, in the order
/// listing, knock, beacon, and the lobby dish gives each of its coins once in
/// 32 blocks. With one coin in the dish whatever went before such a knock
/// would put it about ten minutes back, for a room somebody is standing in
/// front of; a beacon would hold it by T4 as well, which it waits behind like
/// any other write ([`SpacedFrom::Only`]); and a knock on the same host for
/// another room would be that host's one knock of the era. The listing goes
/// out at a later tick, 32 to 64 blocks behind the knock, as it would behind
/// any other write, and the Phone Book says so meanwhile
/// ([`behind_a_knock_words`]).
///
/// **Still to come.** A dial that nobody answers takes about five minutes to
/// run out of routes, and up to eight where the chain knows addresses to try,
/// and asks for its knock only then. LET FRIENDS FIND ME (the page's
/// findMe.ts) offers to turn LIST ME on half a minute after an invite was
/// pasted, and a newcomer's listing is due at the publisher's first tick after
/// that: in the middle of that dial.
///
/// **Their order** is that of the computers in the room's pass, which begins
/// with the one it was made on: the friend's who has just sent it, and so the
/// one most likely to be on (`chia_knock::KnockAsks::place`). One that comes
/// later in it waits while a dial still runs to one before it. A computer that
/// the pass does not name comes last, and holds nothing before its knock is
/// queued. Where the player waits for two rooms the places of the two passes
/// count alike, since one coin pays for one knock in ten minutes: whoever made
/// either invite is likelier to be on than somebody it names besides.
///
/// Every hold ends with the knock's writing, with the third failed try of it
/// ([`MAX_KNOCK_ATTEMPTS`]), and at the latest with the half hour
/// (`chia_knock::AWAITED_FOR_SECS`). A dial that ends in no knock counts as
/// one that may while it runs: the watcher's own holds and those on a beacon's
/// node, three minutes each (`crate::chia_watch::HOLD_WINDOW`).
#[derive(Debug, Default, PartialEq, Eq)]
struct AwaitedKnocks {
    /// There is one, queued or still to come.
    any: bool,
    /// The queued one that is tried next, by its room and its host; none
    /// while only a dial runs, or while one runs to a computer before it.
    next: Option<(String, String)>,
}

impl AwaitedKnocks {
    /// From those in the queue (`queued`, in its order: the place of the
    /// computer in the pass of the room, the room and the host) and the
    /// places of those a running dial may still ask for (`to_come`).
    fn of(queued: &[(usize, String, String)], to_come: &[usize]) -> Self {
        let first = queued.iter().min_by_key(|(place, _, _)| *place);
        let coming = to_come.iter().min();
        Self {
            any: first.is_some() || coming.is_some(),
            next: first.filter(|(place, _, _)| coming.is_none_or(|before| place <= before)).map(|(_, room, host)| (room.clone(), host.clone())),
        }
    }

    /// Whether `req` is the one that is tried next.
    fn is_next(&self, req: &KnockRequest) -> bool {
        self.next.as_ref().is_some_and(|(room, host)| *room == req.room && *host == req.host)
    }
}

/// 🚪 The knocks the player waits for at this tick ([`AwaitedKnocks`]) that
/// the knock arm would write in `era` ([`knock_stands`], with `found`): a
/// request it would drop untried, its host knocked on this era already or its
/// room no longer one that uses cards, holds nothing. Those still to come are
/// one for each computer that is being dialed and each room that waits for it
/// (`crate::rooms_waiting_on`), whatever room the dial is for: a dial asks for
/// its knock in all of them. With the watcher off no knock is queued
/// (`crate::start_publisher`), so nothing is held for one.
///
/// The dials are read before the queue: a dial queues its knock before it
/// gives its claim back, so one that ends meanwhile is seen in the one or in
/// the other. Each of the hub's locks is given back before the next is taken.
fn awaited_knocks(hub: &crate::SharedHub, found: &ChainKnocked, era: u64) -> AwaitedKnocks {
    if !hub.knock_publishing.load(std::sync::atomic::Ordering::Relaxed) {
        return AwaitedKnocks::default();
    }
    let stands = |room: &str, host: &str| knock_stands(hub, found, room, host, era).is_ok();
    let place = |room: &str, host: &str| hub.knock_asks.lock().unwrap().place(room, host);
    let dialing: Vec<String> = hub.dialing.lock().unwrap().iter().map(|peer| peer.to_string()).collect();
    let queue: Vec<KnockRequest> = hub.knock_queue.lock().unwrap().iter().cloned().collect();
    let queued: Vec<(usize, String, String)> = queue
        .into_iter()
        .filter(|req| crate::knock_awaited(hub, &req.room) && stands(&req.room, &req.host))
        .map(|req| (place(&req.room, &req.host), req.room, req.host))
        .collect();
    let to_come: Vec<usize> = dialing
        .iter()
        .flat_map(|host| crate::rooms_waiting_on(hub, host).into_iter().map(move |room| (room, host)))
        .filter(|(room, host)| stands(room, host))
        .map(|(room, host)| place(&room, host))
        .collect();
    AwaitedKnocks::of(&queued, &to_come)
}

/// 🚪 Queue the knocks that were asked for while this node could write none,
/// LIST ME or the SSF wallet being off (`chia_knock::KnockAsks::keep`):
/// called by the heartbeat at a tick with LIST ME on, so the first tick
/// after the player turns it on, or after the publisher starts with it
/// on. Only those asked for in the last half hour are queued, and only
/// for a room a page has open now (`crate::rooms_open_here`): the player
/// may have taken the pass off the list since, and LIST ME turned on for
/// another reason is no word for that room. The knock arm then asks of
/// each what it asks of any request (the room still uses cards, the host
/// was not knocked on this era, the two are not linked meanwhile). The
/// count queued.
fn queue_kept_knocks(hub: &crate::SharedHub) -> usize {
    // Without the watcher a written knock is never judged or dialed on,
    // so none is queued (`crate::start_publisher`), a kept one neither. It is
    // left where it is: the log has said of it that it is not queued, and
    // says so again once it is new (`crate::keep_knock`).
    if !hub.knock_publishing.load(std::sync::atomic::Ordering::Relaxed) {
        return 0;
    }
    let open = crate::rooms_open_here(hub);
    let kept = hub.knock_asks.lock().unwrap().take_kept(crate::chia_knock::Moment::now(), |room| open.contains(room));
    let mut queue = hub.knock_queue.lock().unwrap();
    kept.into_iter().map(|req| crate::chia_knock::enqueue(&mut queue, req)).filter(|queued| *queued).count()
}

/// The payer text of this station's listing burner for the era of `mark`,
/// P(e) (stage 4 design §3.2), as the wallet's words (`root`) and the
/// contact key `ck` make that key now: what a mark must name as its payer
/// for the loss of its coin to be another copy's ([`listing_word`]). The
/// text is a puzzle hash, which no log line prints but the audit's own,
/// with SSF_CHIA_AUDIT=1 ([`AuditBook::listing`]).
fn own_listing_burner(root: &crate::chia_burner::BurnerRoot, ck: &[u8; 32], mark: &NodePublishMark) -> String {
    Payer::of_burner(&root.presence(ck, mark.era)).hex()
}

/// The listing's standing as the lease's records tell it ([`listing_word`]),
/// with a write lost to another copy of this station counted on the pause
/// by the coin it was lost by ([`ForeignPause::note_made`], stage 4 design
/// §10): in `era`, the era the chain is in now, at the unix time `now`, as
/// a write made when the mark says it was (`last_at`). A write made before
/// the two hours of a pause ended was lost in the time that pause is for,
/// however late the chain's word on it comes, and counts nothing more.
/// Returns the word, and whether the write was lost to another copy.
fn listing_verdict(
    lease: &WalletLease,
    pause: &mut ForeignPause,
    mark: &NodePublishMark,
    own_burner: &str,
    word: Option<(crate::chia_resolve::WriteStanding, bool)>,
    era: u64,
    now: u64,
) -> (Option<(crate::chia_resolve::WriteStanding, bool)>, bool) {
    let (word, lost_by) = listing_word(lease, mark, own_burner, word);
    if let Some(coin) = lost_by {
        pause.note_made(era, now, coin, mark.last_at);
    }
    (word, lost_by.is_some())
}

/// What the log says comes next for a listing found void. One lost to
/// another copy of this station (`lost`) waits for the pause to end while a
/// pause holds (`paused`, stage 4 design §10); with none holding (the coin
/// was counted before, and its pause is over) it is written again like any
/// other. Otherwise this era's listing is written again, and last era's
/// leaves this era's due at once.
fn after_void_words(lost: bool, paused: Option<Paused>, this_era: bool) -> &'static str {
    if lost && paused.is_some() {
        "its next write waits for the pause to end"
    } else if this_era {
        "writing it again"
    } else {
        "this edition's listing is due at once, as for a station not listed last edition"
    }
}

/// What the Phone Book keeps of a listing's write that failed with `e`, the
/// readout's text until a write goes through. A write stopped because
/// another copy of this station spent a coin of the listing's key
/// ([`foreign_spend`], stage 4 design §10) is counted on the pause by that
/// coin, in era `era` at the unix time `now`, and keeps no text: the
/// pause's words take the readout from here, and no failure text is kept to
/// outlast them. Any other failure keeps §10's words
/// ([`listing_failure_words`], with `last_week` as
/// [`last_week_still_works`] gives it).
fn listing_not_written(pause: &mut ForeignPause, e: &anyhow::Error, last_week: bool, era: u64, now: u64) -> Option<String> {
    match foreign_spend(e) {
        Some(coin) => {
            pause.note(era, now, coin);
            None
        }
        None => Some(listing_failure_words(e, last_week)),
    }
}

/// 📖 What the heartbeat does with a judged presence mark ([`presence_step`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PresenceStep {
    /// Nothing new: judged again next tick.
    Keep,
    /// The mark changed — confirmed, moved, settled, or pending again: save it.
    Save(NodePublishMark),
    /// The write is void, for the reason given: the mark keeps its era and
    /// addresses but forgets the write and takes it off the era's count
    /// ([`NodePublishMark::voided`]), which makes the listing due again at
    /// once.
    Void(String),
}

/// 📖 Judge a presence mark by the chain's word (`word`: [`presence_standing`]'s,
/// `None` when the chain could not be asked) against `era`, the current one,
/// and `peak`, the agreed peak — [`beacon_step`]'s rules for the listing the
/// Phone Book's icon stands on. A confirmed write is `chain_seen` (solid
/// green) and judged again until a lookup finds its coin
/// [`crate::chia_knock::SETTLED_DEPTH`] deep, at the agreed peak and at the
/// lookup's own judged height alike ([`crate::chia_knock::settled_by`]); the
/// chain moving its block moves the mark; a listing judged at or past its
/// block that lacks the coin returns it to pending — the green goes, the spend
/// may land again, and the clock's retry ([`node_publish_why`]) asks the lease,
/// which refuses while it still holds the spend; a listing judged below the
/// block, or undated, decides nothing. Dead on the lease's word, or confirmed
/// outside its era, the write is void and the listing due again, and the
/// era's write budget has it back. Nothing here is decided by the clock.
pub fn presence_step(
    mark: &NodePublishMark,
    word: Option<(crate::chia_resolve::WriteStanding, bool)>,
    era: u64,
    peak: u32,
) -> PresenceStep {
    use crate::chia_resolve::WriteStanding;
    match word {
        None => PresenceStep::Keep,
        Some((WriteStanding::Confirmed { height, .. }, _)) if chia_lane::era_of(height) != era => {
            PresenceStep::Void(format!("confirmed at height {height}, outside its era — readers will not take it"))
        }
        Some((WriteStanding::Confirmed { height, .. }, _)) if !mark.chain_seen || mark.confirmed_height != height => {
            PresenceStep::Save(NodePublishMark { confirmed: true, chain_seen: true, confirmed_height: height, settled: false, ..mark.clone() })
        }
        Some((WriteStanding::Confirmed { height, seen_at }, _)) if crate::chia_knock::settled_by(height, peak, seen_at) => {
            PresenceStep::Save(NodePublishMark { settled: true, ..mark.clone() })
        }
        Some((WriteStanding::Confirmed { .. }, _)) => PresenceStep::Keep,
        Some((WriteStanding::Dead(why), _)) => PresenceStep::Void(format!("never landed — {why}")),
        Some((WriteStanding::Pending, true)) if mark.chain_seen => {
            PresenceStep::Save(NodePublishMark { confirmed: false, chain_seen: false, confirmed_height: 0, settled: false, ..mark.clone() })
        }
        Some((WriteStanding::Pending, _)) => PresenceStep::Keep,
    }
}

/// What the heartbeat does with a judged beacon mark (#272 review round 9).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BeaconStep {
    /// Nothing new: judged again next tick.
    Keep,
    /// The mark changed — confirmed, moved, settled, or pending again: save it.
    Save(BeaconMark),
    /// The write is void, for the reason given: forget the mark, the beacon is
    /// due again.
    Forget(String),
}

/// Judge a beacon mark by the chain's word (`word`: [`beacon_standing`]'s,
/// `None` when the chain could not be asked) against `era`, the current one,
/// and `peak`, the agreed peak. A confirmed mark is judged again until a
/// lookup finds its coin unmoved [`crate::chia_knock::SETTLED_DEPTH`] deep —
/// at the agreed peak and at the lookup's own judged height alike, an undated
/// lookup settling nothing ([`crate::chia_knock::settled_by`], round 10) — as
/// a knock is ([`crate::chia_knock::coin_word`]): the chain moving the block
/// that holds it moves the mark; a listing judged at or past its block that
/// lacks the coin returns the mark to PENDING — the spend may land again, and
/// the wallet lease pushes a bundle it still holds parked again when its input
/// reads unspent — and only the lease's word that the spend is dead, or its
/// coin gone to another write of ours, frees the era for a replacement
/// ([`crate::chia_resolve::write_standing`]); a listing judged below the block,
/// or undated, decides nothing. A beacon confirmed outside its era is void.
/// Nothing here is decided by the clock.
pub fn beacon_step(mark: &BeaconMark, word: Option<(crate::chia_resolve::WriteStanding, bool)>, era: u64, peak: u32) -> BeaconStep {
    use crate::chia_resolve::WriteStanding;
    match word {
        None => BeaconStep::Keep,
        Some((WriteStanding::Confirmed { height, .. }, _)) if chia_lane::era_of(height) != era => {
            BeaconStep::Forget(format!("confirmed at height {height}, outside its era — readers will not take it"))
        }
        Some((WriteStanding::Confirmed { height, .. }, _)) if !mark.confirmed || mark.confirmed_height != height => {
            BeaconStep::Save(BeaconMark { confirmed: true, confirmed_height: height, settled: false, ..mark.clone() })
        }
        Some((WriteStanding::Confirmed { height, seen_at }, _)) if crate::chia_knock::settled_by(height, peak, seen_at) => {
            BeaconStep::Save(BeaconMark { settled: true, ..mark.clone() })
        }
        Some((WriteStanding::Confirmed { .. }, _)) => BeaconStep::Keep,
        Some((WriteStanding::Dead(why), _)) => BeaconStep::Forget(format!("never landed — {why}")),
        Some((WriteStanding::Pending, true)) if mark.confirmed => {
            BeaconStep::Save(BeaconMark { confirmed: false, confirmed_height: 0, settled: false, ..mark.clone() })
        }
        Some((WriteStanding::Pending, _)) => BeaconStep::Keep,
    }
}

/// Settle the lease's parked spends against the chain now (under the gate),
/// then give the lease's word on each of `coins` ([`WalletLease::lease_word`])
/// and which of `spends` it still holds — parked or settling
/// ([`WalletLease::holds_spend`], #272 review round 12) — read in the same
/// breath, so the two answers describe one state. For the knock and beacon
/// verdicts, which would otherwise wait for the next writer to reconcile;
/// asked BEFORE the chain lookups, so a write confirming in between is seen
/// by them (#272 review round 2).
pub async fn lease_standing(client: &impl ChainAccess, coins: &[Bytes32], spends: &[u64]) -> (HashMap<Bytes32, LeaseWord>, HashSet<u64>) {
    lease_standing_on(&WALLET_LEASE, crate::chia_network::net(), client, coins, spends).await
}

/// [`lease_standing`] against a given lease on `net` (the tests' lease and
/// network): the gate held across the reconciliation and the two reads, as
/// [`WalletLease::reconcile`] runs it.
async fn lease_standing_on(
    lease: &WalletLease,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    coins: &[Bytes32],
    spends: &[u64],
) -> (HashMap<Bytes32, LeaseWord>, HashSet<u64>) {
    let _gate = lease.lock().await;
    lease.reconcile_at(net, client, Instant::now()).await;
    (
        coins.iter().map(|c| (*c, lease.lease_word(c))).collect(),
        spends.iter().copied().filter(|s| lease.holds_spend(*s)).collect(),
    )
}

/// Why a knock was not written after all (#272 review round 5): what allowed
/// it when it was queued no longer holds at SPEND time. Told apart from a
/// failure by the publisher, which drops the request instead of retrying it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Withdrawn(pub &'static str);

impl std::fmt::Display for Withdrawn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Withdrawn {}

/// What a knock on a room's host may leave with, decided at SPEND time from
/// the room's LIVE cap (#272 review round 5): nothing, when the room no longer
/// uses cards (gone public, its switch off, the cap gone) or the two linked
/// meanwhile; otherwise a knock, carrying our contact key only where our card
/// may be handed out at all ([`ChiaRoomCap::hands_out_own_card`]).
pub fn knock_leave(
    cap: Option<&ChiaRoomCap>,
    linked: bool,
    key_durable: bool,
    share_enabled: bool,
    contact_key: &[u8; 32],
) -> Result<Option<[u8; 32]>, Withdrawn> {
    let Some(cap) = cap.filter(|c| c.may_use_cards()) else {
        return Err(Withdrawn("the room no longer uses cards"));
    };
    if linked {
        return Err(Withdrawn("the two are linked meanwhile"));
    }
    Ok(cap.hands_out_own_card(key_durable, share_enabled).then_some(*contact_key))
}

/// The endpoint's addresses as it knows them now, as text (F3 rule: hints
/// are live data, not a boot-time snapshot): what the listing is built from
/// each tick, and what a knock's reply addresses are built from when its
/// spend is made.
fn live_addrs(iroh_ep: &iroh::Endpoint) -> Vec<String> {
    iroh_ep.addr().ip_addrs().filter(|sock| !sock.ip().is_unspecified()).map(|sock| sock.to_string()).collect()
}

/// What a knock carries of its writer beside the node id, as the room's word
/// stands at spend time: the contact key where the card may be handed out
/// ([`knock_leave`]), and the addresses the host can dial back
/// ([`knock_reply_addrs`]). A knock written from a bare contact key's word
/// (`From`) carries no address, which is the knock of before the reply
/// addresses.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct KnockCarry {
    pub ck: Option<[u8; 32]>,
    pub reply: Vec<std::net::SocketAddr>,
}

impl From<Option<[u8; 32]>> for KnockCarry {
    fn from(ck: Option<[u8; 32]>) -> Self {
        Self { ck, reply: Vec::new() }
    }
}

/// The reply addresses a knock carries: the node's live addresses filtered to
/// PUBLIC, internet-routable ones by the judge the listing uses
/// ([`public_addr_entries`]: a LAN or CGNAT address never leaves the
/// machine), in the listing's canonical order (IPv6 first), each once, and
/// as many as a knock for one room has slots for
/// ([`chia_lane::MAX_KNOCK_REPLY_ADDRS`]). A host this node knocks on at its
/// first visit has nothing else to dial back by: the contact key stays home
/// until the room is known private ([`knock_leave`]), and the node id alone
/// finds an address only through the DHT. They ride inside the knock's seal,
/// so only the host reads them, and they tell it what this node's own dial
/// to the host shows it anyway.
pub fn knock_reply_addrs(live_addrs: &[String]) -> Vec<std::net::SocketAddr> {
    let mut entries: Vec<AddrEntry> = crate::chia_public_addrs(live_addrs).into_iter().map(|addr| AddrEntry { addr, flags: 0 }).collect();
    chia_lane::sort_addr_entries(&mut entries);
    entries.truncate(chia_lane::MAX_KNOCK_REPLY_ADDRS);
    entries.into_iter().map(|e| e.addr).collect()
}

/// It runs [`knock_on_path`] on the process-wide lease and gift fuse
/// ([`WALLET_LEASE`], `claim_write::GIFT_FUSE`), the process's money lane
/// (two agreeing peers, as the burner's writer takes it: stage 4 design
/// §10), the wall clock and the OS random source: the knock the heartbeat
/// writes (§13 rows 10 and 12), from its own burner key K(h), once. Its one
/// caller passes the process's network, which the lease and the bundle
/// were always written on, and which the keys were made for. Building the
/// lane's handle first reads nothing ([`crate::chia_chain::connect`] does
/// no I/O). No test calls it: its lease, fuse and chain are the process's.
/// A knock is a Phone Book write, so on every network it is reached with
/// the word of the player's LIST ME (`_listed`, `chia_listing::Listed`,
/// stage 4 design §4.5 (6)), which only a switch that is on gives.
/// `awaited`: the player waits for the knock's room ([`awaited_knocks`]),
/// so the knock does not wait behind the node's own listing or its other
/// knocks ([`knock_on_path`]).
#[allow(clippy::too_many_arguments)]
pub async fn publish_knock(
    net: crate::chia_network::ChiaNet,
    keys: &PublisherKeys,
    iroh_sk: &iroh::SecretKey,
    gate: &tokio::sync::Mutex<()>,
    leave: impl FnOnce() -> Result<KnockCarry, Withdrawn>,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    now: u64,
    awaited: bool,
    _listed: &crate::chia_listing::Listed,
) -> Result<KnockDone> {
    let client = crate::chia_chain::connect();
    knock_on_path(&WALLET_LEASE, &claim_write::GIFT_FUSE, net, &client, Instant::now, keys, iroh_sk, gate, leave, req, room_key, era, now, awaited, &mut rand::rngs::OsRng).await
}

/// What the knock arm made of a request it tried ([`knock_on_path`]).
pub(crate) enum KnockDone {
    /// A knock the lease still holds under the request's inbox hint, written
    /// before a stop that lost its entry, filed again from the lease
    /// ([`lost_knock_entry`]): the knock book's entry for it. Nothing was
    /// written.
    Refiled(SentKnock),
    /// The knock was written under `hint`, from its own burner key K(h):
    /// `write`.
    Written { hint: Bytes32, write: MemoWrite },
}

/// What the knock arm makes of `req` in `era`, a request it did not skip
/// ([`knock_skipped`]), on a given lease, gift fuse, network, chain, clock
/// and random source (the tests' own on the mock chain): every step
/// the arm takes from the request to the write, so the heartbeat decides
/// nothing between them (stage 4 design §13 row 10). Whether the arm runs
/// at all is the player's LIST ME, asked by the heartbeat before this step
/// (§4.5 (6)). The keys are the publisher's (`keys`, [`PublisherKeys`]),
/// which hold no wallet key.
///
/// First the writes the lease still holds under the knock's inbox hint
/// ([`knock_hint`], [`WalletLease::held_writes_under`]) are asked of
/// [`lost_knock_entry`], with the payer of this host's own K(h)
/// ([`knock_burner`], of the keys' root, [`PublisherKeys::root`]) and the
/// SSF wallet's. The lease is read under its gate, so a spend a
/// reconciliation is moving meanwhile is not missed, and the gate is given
/// back before the writer takes it. An entry it files is
/// [`KnockDone::Refiled`], and nothing is written under the hint, so the
/// SSF wallet, where an older version's knock is still held, and a burner
/// never both write under it while the lease holds the first write (§8.3,
/// the crash window). Otherwise the knock is written from K(h), once
/// ([`publish_knock_with`], at the instant `now` gives when it is called).
/// An error comes back as the writer gave it, for [`knock_not_written`].
///
/// `awaited`: the player waits for the knock's room. Such a knock is
/// spaced from every other spend but the node's own listings and knocks,
/// so from the SSF wallet's and the beacon key's (§4.3 T4,
/// [`SpacedFrom::Only`]): the writer is handed the beacon's payer, a
/// puzzle hash, and that word with it. Every other knock is handed none,
/// and waits behind every other payer of the node.
#[allow(clippy::too_many_arguments)]
async fn knock_on_path<R: rand::Rng + ?Sized + Send>(
    lease: &WalletLease,
    fuse: &std::sync::Mutex<claim_write::GiftFuse>,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    now: impl FnOnce() -> Instant,
    keys: &PublisherKeys,
    iroh_sk: &iroh::SecretKey,
    gate: &tokio::sync::Mutex<()>,
    leave: impl FnOnce() -> Result<KnockCarry, Withdrawn>,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    now_unix: u64,
    awaited: bool,
    rng: &mut R,
) -> Result<KnockDone> {
    let hint = knock_hint(net, req, room_key, era);
    let money = keys.money_payer();
    let ahead = awaited.then(|| Payer::of_burner(keys.beacon()));
    // Read under the lease's gate and given back here, before the writer
    // below takes the gate again (a `tokio` mutex, not reentrant).
    let held = lease.held_writes_under(hint).await;
    let own = || Payer::of_burner(&knock_burner(keys.root(), net, req, room_key, era));
    if let Some(entry) = lost_knock_entry(held, own, &money, req, hint, era, now_unix) {
        return Ok(KnockDone::Refiled(entry));
    }
    let (hint, write) = publish_knock_with(lease, fuse, net, client, now(), keys.root(), money, ahead, iroh_sk, gate, leave, req, room_key, era, now_unix, rng).await?;
    Ok(KnockDone::Written { hint, write })
}

/// The knock for `req` in `era` written from its own burner key K(h) (stage
/// 4 design §3.2, §4.1, the knock row), on a given lease, gift fuse,
/// network, chain, instant and random source (the tests' own on the mock
/// chain): K(h) is `root`'s knock key for the knock's inbox hint h
/// ([`knock_hint`]) bound to the host's node id ([`knock_burner`],
/// [`knock_slot`]), so two hosts whose cards name one contact key, and so
/// share h, each get a knock from a key of their own, and the knock is
/// written under h by the knock's writer (`claim_write::knock_write_with`)
/// under the gift rules and the fuse (§5.2). K(h) writes once: its one
/// write claims a lobby dish coin F in its own bundle, which funds it with
/// the gift g, and the knock is sealed to g, its coin's parent. The seal is
/// made under `gate`,
/// after the lease and coin lookups (#272 review round 5), with `leave`
/// asked there, so a room's word that changed while the spend was prepared
/// is seen ([`Withdrawn`]). A key that already wrote is
/// `claim_write::AlreadyKnocked`, and nothing is written. The write names
/// K(h) as its payer ([`Payer::of_burner`]), which the knock book files
/// beside its coins ([`sent_knock_of`]), and the money key pays for
/// nothing. The knock waits on a spend of the SSF wallet's only as it waits
/// on any other payer's of this node, for its turn (§4.3 T4,
/// `claim_write::BurnerWait::Spaced`), and its payer `money` is asked of the
/// knock's hint alone (below). With `ahead`, the beacon's payer, it waits
/// for its turn behind every spend but the node's own listings and knocks
/// ([`SpacedFrom::Only`]): a knock the player waits for
/// ([`knock_on_path`]).
///
/// `root` must be `net`'s ([`crate::chia_burner::BurnerRoot::net`]): K(h)
/// is derived from the inbox hint of the root's network and the knock is
/// written under `net`'s, and the two are the same hint only on the same
/// network (§3.5). A root of another network is refused before the lease or
/// the chain is asked anything, so nothing is parked or sent.
///
/// A knock the SSF wallet wrote under the same hint, in a version that
/// still paid for knocks on a test network, before a restart that lost its
/// entry (§8.3, the crash window) is kept from a burner beside it
/// by the knock arm's step before it asks for a write ([`knock_on_path`]),
/// which files the entry again from the write the lease holds under the
/// hint ([`lost_knock_entry`]). The writer checks it again under the gate
/// it writes under: a write `money`, the SSF wallet's payer, paid for, or
/// one with no payer filed, held under the hint is
/// `claim_write::BurnerWait::MoneyUnderHint`, a wait, and nothing is
/// written.
#[allow(clippy::too_many_arguments)]
async fn publish_knock_with<R: rand::Rng + ?Sized + Send>(
    lease: &WalletLease,
    fuse: &std::sync::Mutex<claim_write::GiftFuse>,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    at: Instant,
    root: &crate::chia_burner::BurnerRoot,
    money: Payer,
    ahead: Option<Payer>,
    iroh_sk: &iroh::SecretKey,
    gate: &tokio::sync::Mutex<()>,
    leave: impl FnOnce() -> Result<KnockCarry, Withdrawn>,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    now_unix: u64,
    rng: &mut R,
) -> Result<(Bytes32, MemoWrite)> {
    anyhow::ensure!(
        root.net() == net,
        "the knock's burner root is for {} and this write is on {}; nothing is written",
        root.net().name(),
        net.name()
    );
    let hint = knock_hint(net, req, room_key, era);
    let key = knock_burner(root, net, req, room_key, era);
    let write = claim_write::knock_write_with(
        lease,
        fuse,
        net,
        client,
        at,
        &key,
        era,
        hint,
        Some(gate),
        move |parent| {
            let carry = leave()?;
            knock_memo_with(net, iroh_sk, req, room_key, era, parent, &carry, now_unix)
        },
        rng,
        money,
        ahead,
    )
    .await?;
    Ok((hint, write))
}

/// The hint a knock for `req` is filed under in `era` on `net`: the host's
/// inbox hint for the lane of `room_key`, on `net` (stage 4 design §3.5:
/// mainnet's carries the network tag).
pub fn knock_hint(net: crate::chia_network::ChiaNet, req: &KnockRequest, room_key: &[u8; 32], era: u64) -> Bytes32 {
    let lane = chia_lane::derive_lane_token(room_key);
    Bytes32::new(chia_lane::derive_inbox_hint(net, &req.ck_host, &lane, era))
}

/// The blake3 `derive_key` context of a knock's slot ([`knock_slot`]).
const KNOCK_SLOT_CONTEXT: &str = "ssf-chia-knock-slot-v1";

/// The slot a knock's burner key is derived from ([`knock_burner`]), in
/// §3.1's sense (the Slots table: what one key serves), not §3.2's timing
/// slot(k, e) (`crate::chia_burner::BurnerRoot::slot`): the
/// knock's inbox hint `hint` ([`knock_hint`]) bound to `host`, the node id
/// of the host it is for (`KnockRequest::host`, the text the knock book and
/// `ChainKnocked` key by), as `blake3::derive_key("ssf-chia-knock-slot-v1",
/// hint ‖ host)`. The hint is a fixed 32 bytes, so the host's text follows
/// it with no length before it and no two pairs give the same message.
///
/// Stage 4 design §3.2 derives K(h) from the hint alone, which §3.1's Slots
/// table justifies as one key per host per era. But the hint comes from the
/// host's contact key, and a card never proves that key belongs to one node
/// alone (`chia_watch`, P6a): two signed cards, two node ids, can name one
/// contact key, and neither may shadow the other. With one key per hint, a
/// knock to one of them would make the other's read as already knocked
/// (`claim_write::AlreadyKnocked`), its key having written once. Bound to
/// the node id, each host has a key of its own under the shared hint, as
/// each had a knock of its own from the SSF wallet on main, while the
/// knock is still written under the hint itself, so readers are unchanged.
/// The slot is public material, as the hint is: it goes into the root's
/// keyed hash as the hint did, and a reader who cannot derive the root
/// learns nothing from it. Two burners of ours under one inbox hint read on
/// chain as two knockers, which is what the hint already shows of anyone
/// who knocks there; what §8.3 forbids is the SSF wallet beside a burner.
/// [`lost_knock_entry`], and the knock's writer under its own gate
/// (`claim_write::BurnerWait::MoneyUnderHint`), keep it so while the lease
/// holds the first write, until the chain settles it
/// [`crate::chia_knock::SETTLED_DEPTH`] deep. After that, under a hint two
/// hosts share, nothing here keeps a burner's knock to one host off a hint
/// the SSF wallet wrote under for the other earlier in the era (a station
/// updated in the middle of it from a version whose wallet paid): the
/// knock book's entries carry their hint and payer, but
/// no check reads them, and §8's hint rule for knocks rests on one host
/// per hint ("the money address has not knocked on that host this era").
pub(crate) fn knock_slot(hint: Bytes32, host: &str) -> [u8; 32] {
    let mut material = Vec::with_capacity(32 + host.len());
    material.extend_from_slice(&hint.to_bytes());
    material.extend_from_slice(host.as_bytes());
    blake3::derive_key(KNOCK_SLOT_CONTEXT, &material)
}

/// K(h), the burner key the knock for `req` in `era` on `net` is written
/// from (stage 4 design §3.2, §4.1's knock row): `root`'s knock key
/// ([`crate::chia_burner::BurnerRoot::knock`]) for the knock's slot, its
/// inbox hint bound to the host's node id ([`knock_slot`]), so one key per
/// host and room per era. Every knock to a host is keyed here: the knock's
/// writer ([`publish_knock_with`]) and the knock arm's step,
/// whose crash-window filing tells this host's own held write by it
/// ([`knock_on_path`], [`lost_knock_entry`]), so the two can never drift
/// apart. The claim-and-write self-test derives a knock-kind key of its own
/// from its test hint (`claim_write::claim_write_selftest`), which is no
/// host's knock and is never written under an inbox hint.
pub(crate) fn knock_burner(
    root: &crate::chia_burner::BurnerRoot,
    net: crate::chia_network::ChiaNet,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
) -> crate::chia_burner::BurnerKey {
    root.knock(&knock_slot(knock_hint(net, req, room_key, era), &req.host), era)
}

/// The audit's line for a knock's key (stage 4 design §11,
/// [`AuditBook::knock`]), from what the knock arm's step made of `req` in
/// `era` on `net` (`done`, [`knock_on_path`]). A line names a knock key
/// only once the run knows the key has written:
/// - a knock just written from its own key K(h): the write's own payer;
/// - a knock the lease still holds, filed again
///   ([`KnockDone::Refiled`]), whose entry names this host's K(h) of `root`
///   ([`knock_burner`]) as its payer;
/// - a knock the chain shows that K(h) already wrote
///   (`claim_write::AlreadyKnocked`), as one an earlier run wrote reads
///   when it is asked for again with its entry gone from the knock book.
///   With the entry there the arm skips the request before the step
///   ([`knock_skipped`]), and nothing is named.
///
/// Nothing for a knock that waited, failed or was withdrawn, since its key
/// holds nothing; nothing for one filed again that the SSF wallet paid for
/// (an older version's, on a test network), which has no knock key; nothing
/// a second time for a key ([`AuditBook::knock`]); and nothing with the
/// audit off, where no key is derived.
fn audit_knock(
    book: &mut AuditBook,
    root: &crate::chia_burner::BurnerRoot,
    net: crate::chia_network::ChiaNet,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    done: &Result<KnockDone>,
) -> Option<String> {
    if !book.on() {
        return None;
    }
    let own = || Payer::of_burner(&knock_burner(root, net, req, room_key, era));
    let payer = match done {
        Ok(KnockDone::Written { write, .. }) => write.payer,
        Ok(KnockDone::Refiled(entry)) => Some(own()).filter(|own| entry.payer.as_deref() == Some(own.hex().as_str()))?,
        Err(e) if e.downcast_ref::<claim_write::AlreadyKnocked>().is_some() => own(),
        _ => return None,
    };
    book.knock(net, era, payer)
}

/// The knock book's entry for a knock written for `req` in `era` under
/// `hint`, pushed at `pushed_at`: pending, its clock not started, naming what
/// the watcher's lookup judges it by — its coins (its parent as its coin id,
/// which with the hint names the entry in the book, and its parked input
/// beside it: stage 4 design §4.4), its hint, the digest of its memo and the
/// lease's number for its spend — and its payer, the one the lease parked
/// the spend under.
pub fn sent_knock_of(req: &KnockRequest, era: u64, hint: Bytes32, write: &MemoWrite, pushed_at: u64) -> SentKnock {
    SentKnock {
        host: req.host.clone(),
        room: req.room.clone(),
        era,
        hint: hex::encode(hint.to_bytes()),
        coin_id: hex::encode(write.coins.parent.to_bytes()),
        memo: hex::encode(write.memo.to_bytes()),
        pushed_at,
        confirmed_height: 0,
        last_rendezvous: 0,
        settled: false,
        spend: write.spend,
        parked: hex::encode(write.coins.parked.to_bytes()),
        payer: Some(write.payer.hex()),
    }
}

/// The knock book's entry for a knock the lease still holds under `hint`,
/// the inbox hint of `req` in `era` ([`knock_hint`]), whose entry a stop
/// lost: `held` is every write the lease holds under it, newest first
/// ([`WalletLease::held_writes_under`]), parked with its saved bundle or
/// settling, and none when it holds none. The heartbeat saves
/// `knocks.json` after the push returns, while the lease parks the spend and
/// saves its bundle before the push (stage 4 design §4.4), so a node that
/// stops in between restarts with the knock in its lease and not in its
/// book. K(h)'s own knock would then read as already written
/// (`claim_write::AlreadyKnocked`) and never be filed, so this node would
/// never dial the host at its confirmation height. And a knock the SSF
/// wallet paid for, from a version that still paid for knocks on a test
/// network, would get K(h)'s knock beside it under the same inbox hint, the
/// link §8.3 forbids. So the entry is filed again, exactly as
/// [`sent_knock_of`] files a write: the request's host and room, the era
/// and the hint, the write's parent as its coin id and its parked input
/// beside it (the gift g and the dish coin F for a burner's write,
/// §4.1), the digest of the record its coin carries, the lease's number for
/// its spend, the payer the lease parked it under (`None` when none was
/// filed, which counts as the SSF wallet's), and `now_unix` as the time it
/// was pushed. The arm then writes nothing for the request, uses none of
/// its attempts, and the book's rule of one knock per host per era holds
/// the host from then on.
///
/// `own` gives the payer of this host's own knock key K(h)
/// ([`knock_burner`]), and `money` is the SSF wallet's. `own` is asked only
/// when a write is held. The newest held write K(h) paid for is filed
/// before any other: it is this host's own knock, whose dial-back the entry
/// keeps, and its key would only read `claim_write::AlreadyKnocked` once it
/// lands.
///
/// Otherwise the newest held write `money` paid for, or with no payer
/// filed (the SSF wallet's too), is filed: K(h) must not write beside the
/// SSF wallet (§8.3). A held write another payer paid for is not filed, and
/// this host's own knock is written beside it: under an inbox hint two
/// hosts share, since their cards name one contact key, it is the other
/// host's knock, from that host's own key ([`knock_slot`]), and the two
/// stand side by side as any two knockers' under one hint do. It is told by
/// its payer alone, so a payer the lease filed that is neither K(h) nor
/// `money`, such as the SSF wallet of another identity whose lease file was
/// kept, is taken for another host's burner, and K(h) writes beside it.
///
/// A knock is sealed to the host it is for, which the lease cannot read. So
/// under an inbox hint two hosts share, a held write the SSF wallet paid
/// for is filed for each of them the arm asks for while the lease holds it,
/// whichever host it went to, since neither host's K(h) may write beside
/// it. Such an entry dials the host at the other knock's height. A write
/// the lease has forgotten, or whose bundle was not saved, is not found,
/// and nothing is filed: the window is closed for as long as the lease
/// remembers the spend, until the chain settles it
/// [`crate::chia_knock::SETTLED_DEPTH`] deep.
///
/// The knock arm's step asks it ([`knock_on_path`]) on every network,
/// since knocks are written on each while the player's LIST ME is on, and
/// only for a request the arm does not skip ([`knock_skipped`]): a host the
/// book holds a knock on this era already has its entry.
pub(crate) fn lost_knock_entry(held: impl IntoIterator<Item = HeldWrite>, own: impl FnOnce() -> Payer, money: &Payer, req: &KnockRequest, hint: Bytes32, era: u64, now_unix: u64) -> Option<SentKnock> {
    let held: Vec<HeldWrite> = held.into_iter().collect();
    if held.is_empty() {
        return None;
    }
    let own = Some(own());
    let by_the_wallet = |w: &&HeldWrite| w.payer.is_none_or(|paid_by| paid_by == *money);
    let held = held.iter().find(|w| w.payer == own).or_else(|| held.iter().find(by_the_wallet))?;
    Some(SentKnock {
        host: req.host.clone(),
        room: req.room.clone(),
        era,
        hint: hex::encode(hint.to_bytes()),
        coin_id: hex::encode(held.coins.parent.to_bytes()),
        memo: hex::encode(crate::chia_resolve::memo_digest(&held.record).to_bytes()),
        pushed_at: now_unix,
        confirmed_height: 0,
        last_rendezvous: 0,
        settled: false,
        spend: Some(held.spend),
        parked: hex::encode(held.coins.parked.to_bytes()),
        payer: held.payer.map(|p| p.hex()),
    })
}

/// The line the knock arm prints when it files `req`'s knock in `era` again
/// from the write the lease still holds under its inbox hint
/// ([`lost_knock_entry`], stage 4 design §8.3). It names the host by its
/// shortened node id ([`short`]), the room and the era, and neither who
/// paid nor any key, puzzle hash or address, as the listing's line for a
/// lost mark names no payer.
fn lost_knock_line(req: &KnockRequest, era: u64) -> String {
    format!(
        "⛓️ ChiaHub knock: the wallet lease still holds the era {era} knock on {} for room {}, written before a restart that lost its entry — filed again, and no second knock is written to the host (no attempt used)",
        short(&req.host),
        req.room
    )
}

/// The memo a knock for `req` carries on `net` once its input coin `input`
/// is known: the knock naming the room's lane id and what the writer hands
/// out of itself (`carry`: its contact key where its card may go, and the
/// addresses to dial it back at), signed (iroh key), and sealed to the
/// host's card key on `net` with `input` as the carrier's parent and the
/// room's lane token (stage 4 design §3.5). It touches no chain, so
/// chia_resolve's tests file what it gives under [`knock_hint`] in a mock
/// chain and read it back on each network.
#[allow(clippy::too_many_arguments)]
pub fn knock_memo_with(
    net: crate::chia_network::ChiaNet,
    iroh_sk: &iroh::SecretKey,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    input: Bytes32,
    carry: &KnockCarry,
    now: u64,
) -> Result<Vec<u8>> {
    let lane = chia_lane::derive_lane_token(room_key);
    let rooms = vec![chia_lane::room_lane_id(&req.room)];
    let knock = KnockV2 { era, from: iroh_sk.public(), ck_from: carry.ck, issued_at: now, expires_at: now + 2 * ERA_SECS, rooms, reply: carry.reply.clone() };
    let plain = chia_lane::encode_knock_v2(&knock, iroh_sk)?;
    chia_lane::seal_to_kx(net, &req.kx_host, KIND_KNOCK, era, &input.to_bytes(), &lane, &plain)
}

/// [`knock_memo_with`] for a knock that carries no reply address: the knock
/// of before them, which the tests of the seal, the hint and the readers
/// were written on.
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub fn knock_memo(
    net: crate::chia_network::ChiaNet,
    iroh_sk: &iroh::SecretKey,
    req: &KnockRequest,
    room_key: &[u8; 32],
    era: u64,
    input: Bytes32,
    ck_from: Option<[u8; 32]>,
    now: u64,
) -> Result<Vec<u8>> {
    knock_memo_with(net, iroh_sk, req, room_key, era, input, &KnockCarry::from(ck_from), now)
}

/// What the beacon arm made of a due try ([`beacon_on_path`]).
pub(crate) enum BeaconDone {
    /// The beacon guard refused, with its line ([`beacon_guard`]): nothing
    /// was written and the chain was asked nothing.
    Guarded(String),
    /// The beacon was written under `hint`, from its key B as a burner key:
    /// `write`.
    Written { hint: Bytes32, write: MemoWrite },
}

/// This era's beacon ([`beacon_on_path`]) on the node's own lease and gift
/// fuse ([`WALLET_LEASE`], `claim_write::GIFT_FUSE`), the money lane's
/// chain, the wall clock and the OS random source, in the node's own data
/// folder (the working folder every node file's path is relative to, so
/// the empty path): the heartbeat's beacon arm, with the publisher's keys
/// (`keys`).
pub(crate) async fn publish_beacon(net: crate::chia_network::ChiaNet, keys: &PublisherKeys, iroh_sk: &iroh::SecretKey, era: u64, now: u64) -> Result<BeaconDone> {
    let client = crate::chia_chain::connect();
    beacon_on_path(&WALLET_LEASE, &claim_write::GIFT_FUSE, net, &client, Instant::now, keys, iroh_sk, std::path::Path::new(""), era, now, &mut rand::rngs::OsRng).await
}

/// What the beacon arm makes of a due try in `era`, on a given lease, gift
/// fuse, network, chain, clock and random source (the tests' own on the
/// mock chain): every step the arm takes from the try to the write, so the
/// heartbeat decides nothing between them (stage 4 design §13 row 10). The
/// keys are the publisher's (`keys`, [`PublisherKeys`]), which hold no
/// wallet key.
///
/// First the beacon guard (§4.5 (7)): the other network's beacon mark and
/// its dated push in the data folder `data` ([`other_beacon`] of `net`,
/// never `net`'s own files) are read without changing them, and one less
/// than 14 days old, or one that cannot be read, refuses the beacon
/// ([`beacon_guard`]). A guarded try is [`BeaconDone::Guarded`] with the
/// guard's line: the lease is not asked for its gate and the chain is asked
/// nothing.
///
/// Then this network's own push is dated, for the other network's guard
/// ([`date_beacon_push_over`] in `net`'s [`BEACON_PUSHED_FILE`] in `data`,
/// no earlier than `net`'s own beacon mark there, which the write
/// replaces), as the writer's last step before its bundle is built: after
/// every wait, since a try that only waits sends nothing and dates nothing,
/// and before the push, so no beacon leaves that the file does not date. If
/// the date cannot be saved the write stops there, with nothing built,
/// parked, sent or counted.
///
/// The beacon is written from B as a burner key, the keys' own
/// ([`PublisherKeys::beacon`], [`publish_beacon_with`], at the instant
/// `now` gives when it is called), funded by the lobby dish for its first
/// write. An error comes back as the writer gave it, for
/// [`beacon_failure_line`]. Keys of another network than `net` are refused
/// before the writer is reached, as the listing's and the knock's root is.
#[allow(clippy::too_many_arguments)]
async fn beacon_on_path<R: rand::Rng + ?Sized + Send>(
    lease: &WalletLease,
    fuse: &std::sync::Mutex<claim_write::GiftFuse>,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    now: impl FnOnce() -> Instant,
    keys: &PublisherKeys,
    iroh_sk: &iroh::SecretKey,
    data: &std::path::Path,
    era: u64,
    now_unix: u64,
    rng: &mut R,
) -> Result<BeaconDone> {
    let (other_file, other) = other_beacon(data, net);
    if let Some(line) = beacon_guard(net, &other_file, other, now_unix) {
        return Ok(BeaconDone::Guarded(line));
    }
    let pushed = data.join(net.path(BEACON_PUSHED_FILE));
    let mark = data.join(net.path(BEACON_MARK_FILE));
    let dated = move || date_beacon_push_over(&pushed, &mark, now_unix).map_err(|e| anyhow!("this network's {BEACON_PUSHED_FILE} could not be saved ({e}), so the beacon was not sent"));
    anyhow::ensure!(
        keys.net() == net,
        "the beacon's burner root is for {} and this write is on {}; nothing is written",
        keys.net().name(),
        net.name()
    );
    let (hint, write) = publish_beacon_with(lease, fuse, net, client, now(), keys.beacon(), iroh_sk, era, now_unix, dated, rng).await?;
    Ok(BeaconDone::Written { hint, write })
}

/// This era's beacon written from its key B as a burner key (stage 4 design
/// §4.1, the two beacon rows), on a given lease, gift fuse, network, chain,
/// instant and random source: the node id in the clear under the era's
/// public hint on `net` ([`beacon_memo`]), by the beacon's writer
/// (`claim_write::beacon_write_with`). Every era's write claims a lobby dish
/// coin in its own bundle, which pays the farmers' fee, and B's older coins
/// stay where they are. It is spaced from every other
/// payer's spend, as every burner's write is (§4.3 T4,
/// `claim_write::BurnerWait::Spaced`). The write names B as its
/// payer ([`Payer::of_burner`]), the payer the beacon wallet's key names
/// too, which the beacon mark files beside its coins ([`BeaconMark::written`]).
///
/// `dated` is asked once, when the writer has what it writes from and is
/// about to build its bundle (the writer's `body`: after its waits, before
/// the push), and an error from it ends the write there: the arm's step
/// dates the push with it ([`beacon_on_path`]).
#[allow(clippy::too_many_arguments)]
async fn publish_beacon_with<R: rand::Rng + ?Sized + Send>(
    lease: &WalletLease,
    fuse: &std::sync::Mutex<claim_write::GiftFuse>,
    net: crate::chia_network::ChiaNet,
    client: &impl ChainAccess,
    at: Instant,
    key: &crate::chia_burner::BurnerKey,
    iroh_sk: &iroh::SecretKey,
    era: u64,
    now_unix: u64,
    dated: impl FnOnce() -> Result<()>,
    rng: &mut R,
) -> Result<(Bytes32, MemoWrite)> {
    let (hint, plain) = beacon_memo(net, iroh_sk, era, now_unix)?;
    let body = move |_| dated().map(|()| plain);
    let write = claim_write::beacon_write_with(lease, fuse, net, client, at, key, era, hint, body, rng).await?;
    Ok((hint, write))
}

/// The beacon guard's line for a try's outcome `done`, said once: the line
/// of a guarded try ([`BeaconDone::Guarded`]) when it is not the line last
/// said (`said`), so a run of refusals for one reason prints once and a
/// refusal for another reason prints again. Any try that reached a writer,
/// written or failed, forgets the line, so a later refusal is said again.
fn beacon_guard_note(said: &mut Option<String>, done: &Result<BeaconDone>) -> Option<String> {
    match done {
        Ok(BeaconDone::Guarded(line)) if said.as_ref() == Some(line) => None,
        Ok(BeaconDone::Guarded(line)) => {
            *said = Some(line.clone());
            Some(line.clone())
        }
        _ => {
            *said = None;
            None
        }
    }
}

/// Whether a beacon try's outcome used the tick's one spend (stage 4 design
/// §4.3: one spend per tick). A write did, and so did a failure, whose
/// writer may have pushed. A guarded try pushed nothing and asked the chain
/// nothing, so the tick goes on to the rooms' own records.
fn beacon_took_the_tick(done: &Result<BeaconDone>) -> bool {
    !matches!(done, Ok(BeaconDone::Guarded(_)))
}

/// The line the beacon arm prints once the era `era` beacon is written
/// under the hint whose hex is `hint_hex`, its push acknowledged (`acked`)
/// or unanswered. The beacon is written from its key as a burner key (stage
/// 4 design §4.1, the beacon rows), and the line says so at its end, as the
/// knock's line does. It names the hint by its first 16 hex digits, and no
/// key, puzzle hash or address.
fn beacon_sent_line(acked: bool, era: u64, hint_hex: &str) -> String {
    format!(
        "⛓️ ChiaHub beacon: {} for era {era} · hint {} — pending until its own coin is read back · from its own burner key",
        if acked { "published" } else { "pushed, unanswered" },
        &hint_hex[..hint_hex.len().min(16)]
    )
}

/// What a beacon write files for `era` on `net`: the hint, the era's public
/// beacon hint on `net` (stage 4 design §3.5: mainnet's carries the network
/// tag), and the memo, the beacon signed (iroh key) and in the clear. It
/// touches no chain, so chia_resolve's tests file what it gives in a mock
/// chain and read it back on each network.
pub fn beacon_memo(net: crate::chia_network::ChiaNet, iroh_sk: &iroh::SecretKey, era: u64, now: u64) -> Result<(Bytes32, Vec<u8>)> {
    let beacon = BeaconV2 { era, node_id: iroh_sk.public(), issued_at: now, expires_at: now + 2 * ERA_SECS };
    let plain = chia_lane::encode_beacon_v2(&beacon, iroh_sk)?;
    Ok((Bytes32::new(chia_lane::derive_beacon_hint(net, era)), plain.to_vec()))
}

/// The publisher's heartbeat: every tick ([`HEARTBEAT_TICK_SECS`]) it looks
/// at this node's own writes in turn, the listing under its contact key
/// (#231 P6a), the knocks queued for hosts no path reaches (P6b) and, where
/// it is turned on, the beacon, and sends the first one that is due. A
/// failed write is tried again after [`HEARTBEAT_RETRY_SECS`].
///
/// It began as Slice 6, the publisher of a v1 presence record under each
/// armed room's key. That writer is gone (stage 4 design §13 row 12): no
/// record is written under a room key. A room's cap is still read here,
/// to ask whether the room uses cards before a knock on a host there, and
/// whether this node serves the welcome room before a beacon.
///
/// At most ONE spend leaves per tick: sequential spends inside one ~19 s block
/// window would double-spend the same coin (the recreated coin only becomes
/// findable once its block confirms). Every failure is log-and-continue;
/// the lane never affects the mesh.
pub async fn heartbeat_loop(
    hub: crate::SharedHub,
    iroh_ep: iroh::Endpoint,
    iroh_sk: iroh::SecretKey,
    keys: PublisherKeys,
) {
    // ⛓️ Chia off on this computer (chia_strict.rs) is asked first: no
    // wallet loads then and the Bank's TURN ON is refused, so this loop is
    // started only by a turn that was under way when Chia was turned off in
    // the game, and then it says and reads nothing, not even the money line
    // below (which says the node still reads the chain). Each tick asks
    // again, for a wallet loaded before an in-game off.
    if crate::chia_strict::strict() {
        return;
    }
    // The network is the process's, as it is for the files, the lease and
    // the peers this loop uses. The keys are made for it (`main.rs`,
    // `start_publisher`); keys made for another network would bring that
    // network's root, so the loop does not run with them.
    let net = crate::chia_network::net();
    let keys = match keys.for_net(net) {
        Ok(keys) => keys,
        Err(why) => {
            eprintln!("⚠️  ChiaHub heartbeat: {why}; the publisher is not started.");
            return;
        }
    };
    // 🛑 Off a test network the SSF wallet's key pays for no memo spend
    // (stage 4 design §4.5 (1)): asked once here for its line alone, which
    // says once what the node writes there. It holds no arm: no arm's
    // write is the wallet's, on any network.
    let _ = refuse_money_memo(net);
    // Every arm writes from burner keys, on every network (§13 rows 10 and
    // 12). The listing from this wallet's listing burner P(e) at its slot
    // (stage 4 design §4.3, [`burner_listing_step`]), each knock from its
    // own burner key K(h), once (§4.1, the knock row), and the beacon from
    // its key B as a burner key, funded by the lobby dish, from its slot
    // (§4.1, the beacon rows; §4.3 T5), with the knock rule (§5.2) and the
    // words the knock and beacon lines give a wait or a busy chain (§10).
    // Whether the listing's and the knocks' arms run at all is the
    // player's LIST ME, asked at every tick below (§4.5 (6)).
    //
    // The root the listing's burners and their slots come from, the
    // knocks' keys (§3.2) and the beacon's slot (§4.3 T5): the keys' own
    // ([`PublisherKeys::root`]). A slot is drawn and a key made only in an
    // arm that runs, so with LIST ME off none is for the listing or a
    // knock, on any network; the pause's file below is the one thing read
    // for the listing's keys before then.
    let root: &crate::chia_burner::BurnerRoot = keys.root();
    // The SSF wallet's payer text, as the marks file it, for the hint rule
    // (§8.3). A puzzle hash: the keys hold no wallet key.
    let money_payer = keys.money_payer().hex();
    // What the listing's gates remember between ticks: the era's first
    // peak and its late start, a change waiting its jitter, and P(e)'s payer
    // text. No line prints it or anything in it: the audit's lines, with
    // SSF_CHIA_AUDIT=1, derive the listing's keys themselves
    // ([`AuditBook::listing`]).
    let mut listing_clock = ListingClock::default();
    // The sign-off review's audit (stage 4 design §11), off unless
    // SSF_CHIA_AUDIT=1: what it has named this run, so the listing's keys
    // and each knock's key are named once ([`AuditBook`]). The beacon's key
    // is named where the wallet loads with the beacon lit (main.rs
    // `announce_wallet`), or where it is lit later (`turn_beacon`). The
    // book is made from the process's switch and from nothing else
    // (`audit::tests::every_audit_line_is_printed_behind_the_processs_switch`).
    let mut audit = AuditBook::new(audit_enabled());
    // The pause for another copy of this station writing its listing (stage
    // 4 design §10): counted by the listing's verdict and its writer below,
    // and asked by the listing's, the knock's and the beacon's arms. Kept
    // in its file, for the listing keys of these words and this contact key
    // alone ([`pause_keys`]). The file is read here whatever LIST ME says:
    // a pause counted while the station listed still holds its beacon after
    // the player turned the listing off.
    let mut foreign_pause = ForeignPause::load(&net.path(FOREIGN_PAUSE_FILE), &pause_keys(root, &hub.contact_key));
    // #231 P6a: the per-node presence state. The mark is what was WRITTEN (on
    // disk, set on push success); the attempt instant paces retries after a
    // failure; the guard flag logs the end-of-era pause once.
    let mark_file = crate::chia_network::net().path(NODE_MARK_FILE);
    let mark_path = mark_file.as_path();
    let mut node_mark: Option<NodePublishMark> = NodePublishMark::load(mark_path);
    let self_id = iroh_sk.public().to_string();
    let mut node_attempt: Option<Instant> = None;
    // 📖 The last failed attempt's text, for the top bar's phone book; cleared
    // by the next successful write.
    let mut node_last_error: Option<String> = None;
    let mut era_guard_logged = false;
    let peak_client = crate::chia_chain::connect();
    // The era clock for a signed write is the AGREED peak (§14 (5)). The
    // watcher's peak in `hub.chia_peak` is one carrier peer's word: enough to
    // time reads and the inbound marks, not to pick the era a spend is filed
    // under, since a peer lying about the height would file the record where
    // no reader looks. Read within `PEAK_MAX_AGE_SECS`, it serves the next ticks.
    let mut agreed_peak = crate::chia_resolve::ChainPeak::default();
    // Findable by the environment's word (`SSF_CHIA_FINDABLE` is not `0`)
    // AND holding a durable contact key: a key for this run only is never
    // published under, since the record would outlive it and contradict the
    // node's one-key identity. Both are the run's; the player's LIST ME is
    // asked at each tick ([`findable_now`]).
    let may_list = findable_enabled() && hub.contact_key_durable;
    if findable_enabled() && !hub.contact_key_durable {
        println!("⛓️ ChiaHub presence: no durable contact key — per-node presence is not published this run");
    }
    if let Some(m) = &node_mark {
        println!(
            "⛓️ ChiaHub presence: last written in era {} (write {}, hint {}, {})",
            m.era,
            m.writes,
            &m.hint[..m.hint.len().min(16)],
            if m.chain_seen {
                "read back from the chain"
            } else if m.confirmed {
                "accepted by the peers"
            } else {
                "awaiting confirmation"
            }
        );
    }
    // #231 P6b/D7: the beacon role, where it is lit — its own payer, its own
    // mark. Its key B is the key and payer the beacon wallet had before
    // burner keys, so a mark and the lease's records from then carry over.
    // B is the keys' own ([`PublisherKeys::beacon`]), made when the
    // publisher starts. Whether it is lit is the hub's switch
    // (chia_beacon_switch.rs: the player's, the network's default where it
    // was never turned, or `SSF_CHIA_BEACON=1`), asked
    // at each tick below, so the mark is read here whatever it says now: a
    // beacon lit later in the run is judged by the mark of its era.
    let beacon_mark_file = crate::chia_network::net().path(BEACON_MARK_FILE);
    let beacon_mark_path = beacon_mark_file.as_path();
    // Where this network's beacon pushes are dated for the other network's
    // guard (§4.5 (7)): written by the arm's step before each push
    // ([`beacon_on_path`]), and here only when a mark is forgotten.
    let beacon_pushed_file = crate::chia_network::net().path(BEACON_PUSHED_FILE);
    let beacon_pushed_path = beacon_pushed_file.as_path();
    let mut beacon_mark: Option<BeaconMark> = BeaconMark::load(beacon_mark_path);
    let mut beacon_attempt: Option<Instant> = None;
    // What the beacon's slot gate remembers between ticks: the era's first
    // peak and its late start (§4.3 T5, T2).
    let mut beacon_clock = BeaconClock::default();
    // The beacon guard's line last said (§4.5 (7)), so a run of refusals
    // prints once ([`beacon_guard_note`]).
    let mut beacon_guard_said: Option<String> = None;
    // When the last knock only waited (`knock_failed`): the knock arm
    // rests for the retry cadence from then (`knock_paced`), the knocks
    // the player waits for on a rest of their own (`KnockRests`).
    let mut knock_wait = KnockRests::default();
    // The line of each arm's last try, if that met T4's wait (§4.3,
    // `spaced`), so it is said once for a run of such ticks (`said_once`).
    let mut listing_said: Option<String> = None;
    let mut knock_said: Option<String> = None;
    let mut beacon_said: Option<String> = None;
    // The hosts this run found its knock already written to this era by the
    // knock's own key (`ChainKnocked`, `knock_not_written`), skipped for the
    // rest of the era.
    let mut chain_knocked = ChainKnocked::default();
    let mut welcome_warned = false;
    if let (true, Some(m)) = (hub.beacon.on(), &beacon_mark) {
        println!(
            "⛓️ ChiaHub beacon: last written in era {} (hint {}, {})",
            m.era,
            &m.hint[..m.hint.len().min(16)],
            if m.settled {
                "settled"
            } else if m.confirmed {
                "confirmed, judged again until a lookup finds it settled"
            } else {
                "awaiting confirmation"
            }
        );
    }
    let knocks_file = crate::chia_network::net().path(crate::chia_knock::KNOCKS_FILE);
    let knocks_path = knocks_file.as_path();
    loop {
        tokio::time::sleep(Duration::from_secs(HEARTBEAT_TICK_SECS)).await;
        // ⛓️ Chia off on this computer (chia_strict.rs): no read or write
        // this tick.
        if crate::chia_strict::strict() {
            continue;
        }
        // Live addresses (F3 rule: hints are live data, not a boot-time snapshot).
        let addrs: Vec<String> = live_addrs(&iroh_ep);
        // No early exit on an empty address list here: the per-node record may
        // carry ZERO addresses (the codec allows it), and a node that lost its
        // last address must say so, or its peers keep dialing the old ones until
        // the record expires. The room publisher below still skips an empty set.

        // The era is the chain's clock as the agreed lane sees it: the last
        // agreed peak while it is fresh, else one agreed read now, shared back
        // so the inbound marks and the watcher's next tick have it (an agreed
        // height serves them at least as well as a carrier's; the carrier's
        // never serves here). Height and read time travel as one snapshot
        // (`ChainPeak`), so a stale height is never judged by a newer time. No
        // agreed peak, no write. Read only when something era-bound may be
        // written this tick.
        let now_unix = crate::chia_resolve::unix_now();
        // Once the two hours of a pause for another copy of this station
        // have ended (§10), the lease's watch starts afresh, before the
        // listing's arm below writes again ([`renew_watch`]).
        // Under the lease's gate, as every writer saves the lease: the
        // save is then of no parking half made by another task.
        if foreign_pause.watch_due(now_unix) {
            let _gate = WALLET_LEASE.lock().await;
            if renew_watch(&WALLET_LEASE, &mut foreign_pause, now_unix) {
                println!("⛓️ ChiaHub: the listing key's spent coins are watched afresh after the pause; what the other copy wrote during it is not counted a second time");
            }
        }
        // 📖 The player's LIST ME for this network (chia_listing.rs, stage
        // 4 design §4.5 (6)), asked anew at every tick, so a turn in the
        // SpacePhone's Network settings holds from the next one. Its word is
        // what the listing's and the knocks' writers below are handed; with
        // none, neither arm runs. The knocks rung 6 queued before a turn to
        // off are dropped with it (the route drops them too): the player's
        // word covers them, and one asked for later is kept for the next turn
        // to on.
        let listed: Option<crate::chia_listing::Listed> = hub.list_me.listed();
        if listed.is_none() {
            hub.knock_queue.lock().unwrap().clear();
        } else {
            // 🚪 On, and this run writes: the knocks asked for while it was
            // off, or while no publisher ran, are queued now, for the rooms
            // the game has open ([`queue_kept_knocks`]).
            let kept = queue_kept_knocks(&hub);
            if kept > 0 {
                println!("⛓️ ChiaHub knock: {kept} knock(s) asked for before this node could write one are queued now");
            }
        }
        let findable = findable_now(listed.as_ref(), may_list);
        // Tell the watcher to read our own key every beat for as long as we
        // may write it, rooms and peers or not: that read is what confirms
        // a write.
        hub.presence_publishing.store(findable.is_some(), std::sync::atomic::Ordering::Relaxed);
        if findable.is_none() {
            // No listing is kept up this tick, so none is read out: after a
            // turn to off the row says the switch's word (`chia_listing`),
            // not the listing this node was keeping up before it.
            hub.presence_status.lock().unwrap().take();
        }
        let knock_waiting = !hub.knock_queue.lock().unwrap().is_empty();
        // 🔦 The beacon switch (chia_beacon_switch.rs), asked anew at every
        // tick, so a turn in the SpacePhone's Network settings holds from
        // the next one. Put out, the arm's last look is shown no longer.
        let beacon_on = hub.beacon.on();
        if !beacon_on {
            hub.beacon_status.lock().unwrap().take();
        }
        let mut peak = agreed_peak.fresh(now_unix).unwrap_or(0);
        if peak == 0 && (findable.is_some() || knock_waiting || beacon_on) {
            peak = crate::chia_resolve::peak_height(&peak_client).await.unwrap_or(0);
            if peak > 0 {
                agreed_peak = crate::chia_resolve::ChainPeak::new(peak, now_unix);
                *hub.chia_peak.lock().unwrap() = agreed_peak;
            }
        }
        // The beacon's clock sees the tick's agreed peak here, before the
        // listing's or a knock's arm can take the tick (§4.3 T2: the first
        // agreed peak this run saw in the era), not only on the ticks that
        // reach the beacon's own arm (`beacon_sees_peak`).
        if beacon_on {
            beacon_sees_peak(&mut beacon_clock, root, peak, &mut rand::rngs::OsRng);
            // 🔦 And a look of another edition is shown no longer from the
            // first tick whose agreed peak is in a new one, whether or not
            // this tick reaches the beacon's own arm: the listing's or a
            // knock's arm may take it, for a run of ticks, and the page
            // would go on reading the last edition's beacon as this one's.
            if peak > 0 {
                drop_other_eras_look(&mut hub.beacon_status.lock().unwrap(), chia_lane::era_of(peak));
            }
        }
        // Every era-bound write of this tick (presence, knock, beacon) is
        // signed for the era of that peak, and the era guard's budget
        // ([`ERA_GUARD_BLOCKS`]) counts the peak's age from its read; the
        // tick's lookups (a mark's standing, the lease's reconciliation) run
        // several requests between the read and a write. So right before each
        // write the peak's age is read again: aged out meanwhile, the write
        // could be signed for an era the chain has left, and is held for the
        // next tick, which reads the peak anew (#334 review).
        let peak_aged = |what: &str| -> bool {
            let aged = agreed_peak.fresh(crate::chia_resolve::unix_now()).is_none();
            if aged {
                println!("⛓️ ChiaHub {what}: the agreed peak aged out during this tick's lookups — holding this write for the next tick");
            }
            aged
        };

        // ── #231 P6a: the node's OWN presence first (priority over room publishes) ──
        if let Some(listed) = findable {
            // The watcher read THIS write back from the chain (the record's
            // signed issued_at is the mark's push time): confirmed, nothing
            // more to retry, and seen on chain, which is what the top bar's
            // phone book turns solid green on (the peers' acceptance alone is
            // not). An older record of ours re-read inside the cursor overlap
            // names another issued_at and confirms nothing. A read of the
            // chain, not a write, so it is recorded whatever the peak says.
            // 📖 Only a mark an older node wrote, naming no coin, is confirmed
            // this way: one that names its coin is judged by its own lookup
            // below, which also records the height the green stands on
            // ([`mark_confirmed_by`] says why the watcher must not).
            if let Some(m) = node_mark.as_mut() {
                let seen_at = hub.presence_confirmed_at.load(std::sync::atomic::Ordering::Relaxed);
                if mark_confirmed_by(m, seen_at) {
                    let first_word = !m.confirmed;
                    m.confirmed = true;
                    m.chain_seen = true;
                    if let Err(e) = m.save(mark_path) {
                        eprintln!("⛓️ ChiaHub presence: could not save {NODE_MARK_FILE}: {e}");
                    }
                    println!(
                        "⛓️ ChiaHub presence: the era {} write is {} on chain",
                        m.era,
                        if first_word { "confirmed" } else { "read back" }
                    );
                }
            }
            // The era and hint of a write this tick, when a peak is agreed; the
            // live address set either way, since the phone book's readout
            // judges the listing on record against it.
            let era_now = (peak > 0).then(|| chia_lane::era_of(peak));
            // 📖 The chain's own word on the listing, as for a beacon (#272
            // round 9): a mark of this era not yet settled is judged each tick
            // — pending, it is confirmed (solid green) or dead (void, written
            // again); confirmed, it is judged until a lookup finds its coin
            // SETTLED_DEPTH deep, and a listing judged past its block that
            // lacks the coin returns it to pending, the green with it. Marked
            // final at its first sighting, a listing a shallow reorganization
            // dropped would show green for the rest of the era. Last era's
            // listing is judged by its own era too, until it settles, while
            // it stands in for this era's ([`listing_judged_era`]).
            if let Some(now) = era_now {
                let judged = listing_judged_era(node_mark.as_ref(), now, &self_id);
                if let (Some(era), Some(m)) = (judged, node_mark.clone()) {
                    // A rewrite whose coin went to a
                    // spend that was not ours was lost to another copy of
                    // this station (§10, [`listing_verdict`]): counted on
                    // the pause by that coin, in the era the chain is in
                    // now. Only a mark this station's listing key of now
                    // paid for is read that way: one a replaced contact
                    // key or wallet left is another key's.
                    let own_burner = own_listing_burner(root, &hub.contact_key, &m);
                    let (word, lost) = listing_verdict(&WALLET_LEASE, &mut foreign_pause, &m, &own_burner, presence_standing(&peak_client, &m).await, now, now_unix);
                    match presence_step(&m, word, era, peak) {
                        PresenceStep::Keep => {}
                        PresenceStep::Void(why) => {
                            let next = after_void_words(lost, paused_now(&mut foreign_pause, Some(now), now_unix), era == now);
                            println!("⛓️ ChiaHub presence: the era {era} listing {why}; {next}");
                            let void = m.voided();
                            if let Err(e) = void.save(mark_path) {
                                eprintln!("⛓️ ChiaHub presence: could not save {NODE_MARK_FILE}: {e}");
                            }
                            node_mark = Some(void);
                            // The write is due at once, so the retry cadence
                            // of the attempt it followed does not hold it: the
                            // era guard and the write budget still do.
                            node_attempt = None;
                        }
                        PresenceStep::Save(mark) => {
                            if mark.settled {
                                println!(
                                    "⛓️ ChiaHub presence: the era {era} listing stands at height {} — found unmoved {} blocks deep, final",
                                    mark.confirmed_height,
                                    crate::chia_knock::SETTLED_DEPTH
                                );
                            } else if !mark.chain_seen {
                                println!(
                                    "⛓️ ChiaHub presence: the block that confirmed the era {era} listing at height {} is gone (a reorganization) — waiting for the chain's word again",
                                    m.confirmed_height
                                );
                            } else if m.chain_seen && m.confirmed_height != 0 {
                                println!(
                                    "⛓️ ChiaHub presence: the chain moved the era {era} listing from height {} to {} (a reorganization)",
                                    m.confirmed_height, mark.confirmed_height
                                );
                            } else {
                                println!(
                                    "⛓️ ChiaHub presence: the era {era} listing is confirmed on chain at height {} — judged again until a lookup finds it {} blocks deep",
                                    mark.confirmed_height,
                                    crate::chia_knock::SETTLED_DEPTH
                                );
                            }
                            if let Err(e) = mark.save(mark_path) {
                                eprintln!("⛓️ ChiaHub presence: could not save {NODE_MARK_FILE}: {e}");
                            }
                            node_mark = Some(mark);
                        }
                    }
                }
            }
            // The hint this era's listing is filed under on this network
            // (§3.5), for the mark and the Phone Book's row alike.
            let hint_now = era_now.map(|era| hex::encode(chia_lane::derive_ck_hint(net, &hub.contact_key, era)));
            // 🔎 Under the audit switch alone (§11): the address of this
            // era's listing key, and at the run's first asking those of the
            // eras before it, each said once ([`AuditBook::listing`]).
            // Without the switch no line names a burner.
            if let Some(era) = era_now {
                for line in audit.listing(root, &hub.contact_key, era) {
                    println!("{line}");
                }
            }
            let inbound = hub.inbound_verified.lock().unwrap().clone();
            let entries = public_addr_entries(&addrs, &inbound, peak, now_unix);
            let sig = addrs_signature(&entries);
            // This era's listing, written by another payer before a restart
            // that lost its mark (the mark on record is older, void, or
            // none), filed again from the write the lease still holds under
            // the era's hint ([`lost_listing_mark`]), so that the hint rule
            // (§8.3) holds the burner's write for the rest of the era: the
            // SSF wallet's, from a version that still paid for listings on
            // a test network, or a replaced wallet's. The write is found
            // parked or settling alike. The line names no payer.
            if let Some(era) = era_now {
                let found =
                    lost_listing_mark(&WALLET_LEASE, node_mark.as_ref(), net, &hub.contact_key, era, &money_payer, |m| listing_clock.burner_payer(root, &hub.contact_key, era, &m.hint)).await;
                if let Some(mark) = found {
                    println!(
                        "⛓️ ChiaHub presence: the wallet lease still holds the era {era} listing, written before a restart that lost its mark — filed again; one hint never has two payers, so this edition's listing stays as it is"
                    );
                    if let Err(e) = mark.save(mark_path) {
                        eprintln!("⛓️ ChiaHub presence: could not save {NODE_MARK_FILE}: {e}");
                    }
                    node_mark = Some(mark);
                }
            }
            // The listing's spend still on the lease (its input parked, or
            // included and settling): live, so the clock's retry writes
            // nothing beside it ([`node_publish_why`]). Read after the lookup
            // above reconciled the lease.
            let spend_held = node_mark.as_ref().and_then(|m| m.spend).is_some_and(|s| WALLET_LEASE.holds_spend(s));
            // Last era's hint (§3.5): the newcomer exception (T1) and the
            // failure words ask whether last era's listing was ours. Era 0
            // has no era before it, and no listing of last era matches the
            // empty text.
            let last_hint = era_now
                .and_then(|era| era.checked_sub(1))
                .map(|last| hex::encode(chia_lane::derive_ck_hint(net, &hub.contact_key, last)))
                .unwrap_or_default();
            // What the listing arm does this tick ([`ListingStep`]), for the
            // write below and the Phone Book's readout. Nothing is due
            // inside the era guard or with no era agreed, where the readout
            // gives no wait words and holds no listing ([`listing_readout`]).
            let mut step = ListingStep::Idle;
            let mut behind_a_knock = false;
            let mut spent_this_tick = false;
            if peak > 0 && era_guard(peak) {
                if !era_guard_logged {
                    println!("⛓️ ChiaHub presence: the era ends within {ERA_GUARD_BLOCKS} blocks — holding this write for the new era");
                    era_guard_logged = true;
                }
            } else if let (Some(era), Some(era_hint)) = (era_now, hint_now.as_deref()) {
                era_guard_logged = false;
                // The listing's gates (§4.3, §8.3), asked every tick,
                // whatever the retry cadence says, so the clock sees the
                // first peak this run sees in the era.
                step = burner_listing_step(
                    &mut listing_clock,
                    &ListingFacts {
                        mark: node_mark.as_ref(),
                        era,
                        peak,
                        now: now_unix,
                        sig: &sig,
                        hint: era_hint,
                        last_hint: &last_hint,
                        node_id: &self_id,
                        spend_held,
                        money: &money_payer,
                        root,
                        ck: &hub.contact_key,
                    },
                    &mut rand::rngs::OsRng,
                );
                let retry_ok = node_attempt
                    .map(|t| t.elapsed() >= Duration::from_secs(HEARTBEAT_RETRY_SECS))
                    .unwrap_or(true);
                // The pause for another copy of this station (§10) holds a
                // write that is due; the step is what it was, so the readout
                // below still knows which listing stands.
                let paused = paused_now(&mut foreign_pause, Some(era), now_unix);
                // 🚪 A knock the player waits for goes before it, also while
                // the dial that may end in one still runs
                // ([`AwaitedKnocks`]). The queue is read here and not at the
                // tick's start (`knock_waiting`): the lookups above take
                // seconds, and a knock asked for during them waits as any
                // other does.
                let waited_for = awaited_knocks(&hub, &chain_knocked, era);
                behind_a_knock = waited_for.any;
                let due = listing_due(step, retry_ok, paused) && !waited_for.any;
                // Due, and the peak not aged out during the lookups above.
                if due && !peak_aged("presence") {
                    let tried = Instant::now();
                    let written = publish_burner_presence(net, root, keys.money_payer(), &iroh_sk, &hub.contact_key, era, &entries, now_unix, listed).await;
                    // The retry cadence counts from this try, save after
                    // T4's wait, which is tried again at the next tick
                    // (`paced_from`) and said once for a run of such ticks.
                    node_attempt = paced_from(tried, &written);
                    let failed = written.as_ref().err().map(|e| listing_failure_line(era, e));
                    let say = said_once(&mut listing_said, failed, written.as_ref().err().is_some_and(spaced));
                    match written {
                        Ok((hint, write)) => {
                            let writes = match &node_mark {
                                Some(m) if m.era == era && mark_is_ours(m, era_hint, &self_id) => m.writes + 1,
                                _ => 1,
                            };
                            // 📖 Pending until the chain's own word.
                            let mark = NodePublishMark::written(era, writes, sig.clone(), now_unix, hint, &write, self_id.clone());
                            if let Err(e) = mark.save(mark_path) {
                                eprintln!("⛓️ ChiaHub presence: could not save {NODE_MARK_FILE}: {e}");
                            }
                            // The line names who paid by kind alone: no key,
                            // puzzle hash or address of the burner.
                            println!(
                                "⛓️ ChiaHub presence: {} for era {era} (write {writes}) · {} public addr(s) · hint {} — pending until its own coin is read back · from this edition's burner key",
                                if write.acked { "published" } else { "pushed, unanswered" },
                                entries.len(),
                                &mark.hint[..16]
                            );
                            node_mark = Some(mark);
                            node_last_error = None;
                        }
                        Err(e) => {
                            if let Some(line) = say {
                                eprintln!("{line}");
                            }
                            // A write stopped for another copy of this
                            // station's spend (§10) is counted on the pause
                            // and keeps no text ([`listing_not_written`]).
                            // Otherwise §10's words. Last week's listing
                            // still works only while the mark on record is
                            // last era's listing of ours with the live
                            // addresses: once this era's is written, the
                            // file no longer says, and after a change of
                            // address it sends readers to the old ones.
                            node_last_error = listing_not_written(&mut foreign_pause, &e, last_week_still_works(node_mark.as_ref(), era, &last_hint, &self_id, &sig), era, now_unix);
                        }
                    }
                    spent_this_tick = true;
                }
            }
            // 📖 Mirror the readout for the loopback fingerprint, whichever
            // branch ran: the SpacePhone's top bar polls it each minute. The
            // text beside it is why the step waits or is held, the last failed
            // attempt's, or the one reason a stale listing stays stale with no
            // attempt at all: the era's write budget is spent (the browser
            // words the missing peak itself).
            let budget_spent = era_now.is_some_and(|era| {
                node_mark.as_ref().is_some_and(|m| {
                    m.era == era && m.writes >= 1 + MAX_NODE_WRITES_PER_ERA && (m.addrs_sig != sig || !m.confirmed)
                })
            });
            // …or the lease still holds the spend of a listing pending past
            // the clock's window, which is why it is not written again.
            let spend_live = spend_held
                && era_now.is_some_and(|era| {
                    node_mark.as_ref().is_some_and(|m| m.era == era && !m.confirmed && now_unix.saturating_sub(m.last_at) >= PRESENCE_CONFIRM_TIMEOUT_SECS)
                });
            // This era's listing on record is void: its write was dropped,
            // or it confirmed outside its era. Under a hold by the hint rule
            // it reads outdated (§8.3).
            let void = era_now.is_some_and(|era| node_mark.as_ref().is_some_and(|m| m.era == era && m.is_void()));
            // The text and the held state come from the listing's readout
            // ([`listing_readout`]).
            // While the pause for another copy of this station holds (§10),
            // its words are the text ([`paused_readout`]).
            let last_try = match (era_now, hint_now.as_deref()) {
                (Some(era), Some(hint)) if step == ListingStep::Write && behind_a_knock => Some(behind_a_knock_words(node_mark.as_ref(), era, hint, &last_hint, &self_id, &sig)),
                _ => node_last_error.as_deref(),
            };
            let (why_not, hold) = paused_readout(
                paused_now(&mut foreign_pause, era_now, now_unix),
                listing_readout(step, void, last_try, budget_spent, spend_live),
            );
            let status = presence_status_with(
                node_mark.as_ref(),
                hint_now.as_deref(),
                &self_id,
                era_now,
                &sig,
                entries.len(),
                why_not.as_deref(),
                hold,
            );
            *hub.presence_status.lock().unwrap() = Some(status);
            if spent_this_tick {
                continue; // one spend per tick — see the doc comment
            }
        }

        // ── #231 P6b: one KNOCK per tick, after presence and before the room
        // publishes (priority presence > knock > beacon). A queued request is
        // still honoured only if its room still allows cards (the toggle may
        // have flipped, the browser may have declared the room public), the
        // host was not knocked on this era already (the book's word, or this
        // run's finding that the knock's own key wrote: `knock_skipped`), and
        // the two are not linked meanwhile (a link by any path cancels the
        // knock): `knock_stands`. Era-bound like presence: no write without
        // a peak, inside the era's guard blocks, or on a peak the presence
        // lookups above let age out.
        // The pause for another copy of this station (§10) holds the knocks
        // too: a request stays queued and goes out once the pause is over.
        // 📖 And the arm opens only with LIST ME's word for this tick, which
        // its writer is handed: with it off the queue was emptied above, so
        // nothing is read or said for a knock.
        let knock_paused = paused_now(&mut foreign_pause, (peak > 0).then(|| chia_lane::era_of(peak)), now_unix);
        // 🚪 While the player waits for a knock, that one is tried and no
        // other, or none while a dial may still ask for one that goes before
        // it ([`AwaitedKnocks`]). It is tried on a rest of its own
        // ([`KnockRests`]): the rest that a background knock's wait began does
        // not hold it, and the writer is told which kind it writes.
        let waited_for = awaited_knocks(&hub, &chain_knocked, chia_lane::era_of(peak));
        // The queue as it stands now, not at the tick's start: a request a
        // dial queued during this tick's lookups is this tick's to try.
        let queued_now = !hub.knock_queue.lock().unwrap().is_empty();
        let knock_open = listed.as_ref().filter(|_| knock_arm_open(queued_now, peak, knock_paced(knock_wait.of(waited_for.next.is_some()), Instant::now()), knock_paused) && !peak_aged("knock"));
        if let Some(listed) = knock_open {
            let era = chia_lane::era_of(peak);
            let next = loop {
                let Some((req, awaited)) = crate::chia_knock::next_request(&mut hub.knock_queue.lock().unwrap(), |req| waited_for.is_next(req), !waited_for.any) else { break None };
                match knock_stands(&hub, &chain_knocked, &req.room, &req.host, era) {
                    Ok(room_key) => break Some((req, room_key, awaited)),
                    Err(KnockDrop::NoCards) => println!("⛓️ ChiaHub knock: not knocking on {} for room {} — the room no longer uses cards", short(&req.host), req.room),
                    Err(KnockDrop::Knocked | KnockDrop::Linked) => {}
                }
            };
            // No knock to try: none waits its turn, so the next wait is said.
            if next.is_none() {
                knock_said = None;
            }
            if let Some((req, room_key, awaited)) = next {
                // The line of a try that met T4's wait (`knock_not_written`).
                let mut waits_its_turn: Option<String> = None;
                // The room's word is read AGAIN at spend time, under the card
                // gate, after the lease and coin lookups (#272 review round 5):
                // a cap turning the room public or its switch off meanwhile
                // withdraws the knock, and our contact key rides in it only
                // where our card may be handed out at all (round 4: the node's
                // own Share Card switch on, a durable key, the room KNOWN
                // private — a private pass's word admits its cards, not ours).
                // A bare knock still names our node id, which the host dials
                // back through the DHT.
                // Our public addresses ride in it wherever the knock itself
                // may go ([`knock_reply_addrs`]): a first visit's knock has no
                // contact key to give, and the host dials back at these with
                // no DHT. They are read at spend time too, not from this
                // tick's snapshot: the tick's lookups and writes come between
                // the two, a knock is written once per host per era, and one
                // that named addresses the node had just lost would leave a
                // first visit's host nothing to dial for the rest of the era.
                let leave = {
                    let hub = hub.clone();
                    let iroh_ep = iroh_ep.clone();
                    let (room, host) = (req.room.clone(), req.host.clone());
                    move || {
                        let cap = hub.chia_rooms.lock().unwrap().get(&room).cloned();
                        let linked = host.parse::<iroh::PublicKey>().is_ok_and(|pk| crate::linked_in_room(&hub, &room, &pk));
                        knock_leave(cap.as_ref(), linked, hub.contact_key_durable, crate::chia_contact::share_card_enabled(), &hub.contact_key)
                            .map(|ck| KnockCarry { ck, reply: knock_reply_addrs(&live_addrs(&iroh_ep)) })
                    }
                };
                // The arm's whole step from here to the write is one seam
                // (`knock_on_path`). A knock the lease still holds under
                // this request's inbox hint, written before a stop that lost
                // its entry (stage 4 design §8.3, the crash window), is filed
                // again from the lease, with no attempt used and nothing new
                // written for the request, and its line names no key: this
                // host's own first; else one the SSF wallet paid for, in a
                // version that still paid for knocks on a test network.
                // Another host's burner knock under a hint the two hosts'
                // cards share is left beside this host's. Otherwise the
                // knock is written from its own key K(h), once (§4.1, the
                // knock row: a key that already wrote is
                // `claim_write::AlreadyKnocked`), paid for by no key of the
                // wallet's and never beside the SSF wallet's knock under the
                // hint (`claim_write::BurnerWait::MoneyUnderHint`).
                let done = publish_knock(net, &keys, &iroh_sk, &hub.card_gate, leave, &req, &room_key, era, now_unix, awaited, listed).await;
                // 🔎 Under the audit switch alone (§11): the address of this
                // knock's key, once the step shows the key has written, by
                // this write, by the write the lease still holds or by the
                // chain's word ([`audit_knock`]). Said after the step's own
                // line. Without the switch no line names it.
                let audit_line = audit_knock(&mut audit, root, net, &req, &room_key, era, &done);
                match done {
                    Ok(KnockDone::Refiled(entry)) => {
                        println!("{}", lost_knock_line(&req, era));
                        let mut book = hub.knocks.lock().unwrap();
                        book.record_sent(entry);
                        if let Err(e) = book.save(knocks_path) {
                            eprintln!("⛓️ ChiaHub knock: could not save {}: {e}", crate::chia_knock::KNOCKS_FILE);
                        }
                    }
                    Ok(KnockDone::Written { hint, write }) => {
                        *knock_wait.of_mut(awaited) = None;
                        println!("{}", knock_sent_line(write.acked, &req.host, &req.room, era, hint));
                        // 🚪 Said for the sign-off review (§10 row 8): this
                        // knock may stand beside the listing or another knock.
                        if awaited {
                            println!("⛓️ ChiaHub knock: the player waits for room {}: that knock did not wait behind this node's own listing or its other knocks, only behind its other spends", req.room);
                        }
                        // Filed whether or not the push was answered: an
                        // unanswered knock may be in a mempool with its coin
                        // parked, and only a filed knock gets its confirmation
                        // clock, or is forgotten on the chain's word that it
                        // died — unfiled, it would be knocked again beside the
                        // first (#272 review).
                        let mut book = hub.knocks.lock().unwrap();
                        book.record_sent(sent_knock_of(&req, era, hint, &write, now_unix));
                        if let Err(e) = book.save(knocks_path) {
                            eprintln!("⛓️ ChiaHub knock: could not save {}: {e}", crate::chia_knock::KNOCKS_FILE);
                        }
                    }
                    // A knock withdrawn at spend time, or already written by
                    // its own key, is dropped with its line; every other
                    // error is a wait or an attempt used, back in the queue
                    // or dropped, as `knock_failed` says
                    // (`knock_not_written`).
                    //
                    // One that met T4's wait is back at the queue's front
                    // with its line, said below once for a run of such
                    // ticks (`said_once`).
                    Err(e) => {
                        waits_its_turn = knock_not_written(req, &e, era, Instant::now(), &mut hub.knock_queue.lock().unwrap(), knock_wait.of_mut(awaited), &mut chain_knocked);
                    }
                }
                if let Some(line) = audit_line {
                    println!("{line}");
                }
                let waits = waits_its_turn.is_some();
                if let Some(line) = said_once(&mut knock_said, waits_its_turn, waits) {
                    eprintln!("{line}");
                }
                continue; // one spend per tick
            }
        }

        // ── #231 P6b/D7: the BEACON, once per era, only while this node has
        // accepted an unsolicited direct inbound connection this era (the
        // measured bit: a beacon that cannot be reached is noise), paid by its
        // own key B, which the lobby dish funds, from its slot.
        if beacon_on && peak > 0 && !era_guard(peak) {
            let era = chia_lane::era_of(peak);
            // A mark of this era not yet settled is judged by the chain's
            // word first (#272 review rounds 1 and 9): pending, it is
            // confirmed, or dead (the mempool dropped the spend, or its
            // coin went to another write) and the beacon due again;
            // confirmed, it is judged until a lookup finds its coin
            // SETTLED_DEPTH deep — the chain moving its block moves the
            // mark, and a listing judged past its block that lacks the
            // coin returns it to pending, with no replacement until the
            // lease's word that the spend is dead. Marked final at the
            // peers' acceptance, or at its first inclusion, a dropped
            // beacon would leave this node undiscoverable for the rest of
            // the era, restart or not.
            if let Some(m) = beacon_mark.as_ref().filter(|m| m.unsettled_for(era, &self_id)).cloned() {
                match beacon_step(&m, beacon_standing(&peak_client, &m).await, era, peak) {
                    BeaconStep::Keep => {}
                    BeaconStep::Forget(why) => {
                        println!("⛓️ ChiaHub beacon: the era {era} beacon {why}; writing it again");
                        beacon_mark = None;
                        // The mark's date goes on record before the mark
                        // does, for the other network's guard (§4.5 (7),
                        // [`forget_beacon_mark`]).
                        if let Err(e) = forget_beacon_mark(beacon_mark_path, beacon_pushed_path, m.last_at) {
                            eprintln!("⛓️ ChiaHub beacon: could not forget {BEACON_MARK_FILE} ({e}); the file is left as it is");
                        }
                    }
                    BeaconStep::Save(mark) => {
                        if mark.settled {
                            println!(
                                "⛓️ ChiaHub beacon: the era {era} beacon stands at height {} — found unmoved {} blocks deep, final",
                                mark.confirmed_height,
                                crate::chia_knock::SETTLED_DEPTH
                            );
                        } else if !mark.confirmed {
                            println!(
                                "⛓️ ChiaHub beacon: the block that confirmed the era {era} beacon at height {} is gone (a reorganization) — waiting for the chain's word again",
                                m.confirmed_height
                            );
                        } else if m.confirmed && m.confirmed_height != 0 {
                            println!(
                                "⛓️ ChiaHub beacon: the chain moved the era {era} beacon from height {} to {} (a reorganization)",
                                m.confirmed_height, mark.confirmed_height
                            );
                        } else {
                            println!(
                                "⛓️ ChiaHub beacon: the era {era} beacon is confirmed on chain at height {} — judged again until a lookup finds it {} blocks deep",
                                mark.confirmed_height,
                                crate::chia_knock::SETTLED_DEPTH
                            );
                        }
                        if let Err(e) = mark.save(beacon_mark_path) {
                            eprintln!("⛓️ ChiaHub beacon: could not save {BEACON_MARK_FILE}: {e}");
                        }
                        beacon_mark = Some(mark);
                    }
                }
            }
            let inbound = hub.inbound_verified.lock().unwrap().clone();
            let reachable = inbound.flags_for(false, peak, now_unix) != 0 || inbound.flags_for(true, peak, now_unix) != 0;
            let retry_ok = beacon_attempt
                .map(|t| t.elapsed() >= Duration::from_secs(HEARTBEAT_RETRY_SECS))
                .unwrap_or(true);
            // A beacon leads to the welcome room: none is written while
            // this node does not serve it (#272 review round 3), or still
            // waits for it.
            let serves_welcome = serves_welcome_room(&hub);
            if !serves_welcome && !welcome_warned {
                eprintln!(
                    "⛓️ ChiaHub beacon: not advertising — this node does not serve the welcome room, or still waits for it (a beacon is an entry point to it; once the game has been in the welcome room and the room has come in, the node keeps it)"
                );
                welcome_warned = true;
            }
            // Whether a write is tried this tick is one pure step
            // (`beacon_arm_due`), the era's beacon slot among its
            // conditions (§4.3 T5), after a late start for a run that
            // first saw the era past that slot.
            let facts = BeaconFacts {
                reachable,
                serves_welcome,
                retry_ok,
                paused: paused_now(&mut foreign_pause, Some(era), now_unix).is_some(),
                root,
                mark: beacon_mark.as_ref(),
                era,
                peak,
                node_id: &self_id,
            };
            let due = beacon_arm_due(&mut beacon_clock, &facts, &mut rand::rngs::OsRng);
            // 🚪 Not while the player waits for a knock, which would wait behind
            // the beacon ([`AwaitedKnocks`]). With LIST ME off none is
            // written, and the beacon waits for none.
            let due = due && !(listed.is_some() && awaited_knocks(&hub, &chain_knocked, era).any);
            // What this look found, for the page (the fingerprint's
            // `chia_beacon`): why a lit beacon is or is not written yet.
            *hub.beacon_status.lock().unwrap() = Some(beacon_status(era, reachable, serves_welcome, beacon_mark.as_ref(), &self_id));
            // Due, and the peak not aged out during the lookups above.
            if due && !peak_aged("beacon") {
                let tried = Instant::now();
                // The arm's whole step from here to the write is one seam
                // (`beacon_on_path`): the guard first (§4.5 (7)), then the
                // beacon's writer with the key it writes from, which dates
                // the push for the other network's guard before it builds
                // its bundle.
                let done = publish_beacon(net, &keys, &iroh_sk, era, now_unix).await;
                // Paced from this try, save after T4's wait (`paced_from`),
                // whose line is said once for a run of such ticks.
                beacon_attempt = paced_from(tried, &done);
                let failed = done.as_ref().err().map(|e| beacon_failure_line(era, e));
                let say = said_once(&mut beacon_said, failed, done.as_ref().err().is_some_and(spaced));
                if let Some(line) = beacon_guard_note(&mut beacon_guard_said, &done) {
                    eprintln!("{line}");
                }
                let took_the_tick = beacon_took_the_tick(&done);
                match done {
                    // Nothing was pushed and the chain was asked nothing:
                    // the try is paced as any other.
                    Ok(BeaconDone::Guarded(_)) => {}
                    Ok(BeaconDone::Written { hint, write }) => {
                        let mark = BeaconMark::written(era, now_unix, hint, &write, self_id.clone());
                        if let Err(e) = mark.save(beacon_mark_path) {
                            eprintln!("⛓️ ChiaHub beacon: could not save {BEACON_MARK_FILE}: {e}");
                        }
                        println!("{}", beacon_sent_line(write.acked, era, &mark.hint));
                        beacon_mark = Some(mark);
                        *hub.beacon_status.lock().unwrap() = Some(beacon_status(era, reachable, serves_welcome, beacon_mark.as_ref(), &self_id));
                    }
                    Err(_) => {
                        if let Some(line) = say {
                            eprintln!("{line}");
                        }
                    }
                }
                if took_the_tick {
                    continue; // one spend per tick
                }
            }
        }
    }
}

/// What the beacon's arm found at one look, for the page
/// (chia_beacon_switch.rs `BeaconStatus`): the edition, the two things a
/// beacon waits for, and whether this node's beacon of this edition was
/// sent and read back (`mark`: the mark as the arm holds it; one of another
/// edition or another node id says nothing of this one). Pure.
fn beacon_status(era: u64, reachable: bool, serves_welcome: bool, mark: Option<&BeaconMark>, node_id: &str) -> crate::chia_beacon_switch::BeaconStatus {
    let own = mark.filter(|m| m.era == era && m.node_id.as_deref() == Some(node_id));
    crate::chia_beacon_switch::BeaconStatus { era, reachable, serves_welcome, sent: own.is_some(), confirmed: own.is_some_and(|m| m.confirmed) }
}

/// The beacon arm's last look, as the page is shown it, at a tick whose
/// agreed peak is in `era`: a look of another edition says nothing of this
/// one, and is dropped (the page then says the node has not looked at this
/// edition yet, until the arm's next look). One of this edition stays. Pure.
fn drop_other_eras_look(status: &mut Option<crate::chia_beacon_switch::BeaconStatus>, era: u64) {
    if status.as_ref().is_some_and(|s| s.era != era) {
        *status = None;
    }
}

/// The first characters of a node id, for the log.
fn short(node_id: &str) -> &str {
    &node_id[..node_id.len().min(16)]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The network the lease tests reconcile on, unless they name another.
    const T11: crate::chia_network::ChiaNet = crate::chia_network::ChiaNet::Testnet11;

    /// The payers the lease tests park under (stage 4 design §4.4): the
    /// money address a lease is restored with, the beacon's (a key of the
    /// node's own that is not the wallet's), and a burner's. Fixed puzzle
    /// hashes: no key is made.
    fn money() -> Payer {
        Payer(Bytes32::new([0xa0; 32]))
    }

    fn beacon() -> Payer {
        Payer(Bytes32::new([0xb0; 32]))
    }

    fn burner() -> Payer {
        Payer(Bytes32::new([0xc0; 32]))
    }

    /// `coin`, one of `sk`'s, spent under `conditions` and signed: a real
    /// bundle for the lease, which reads what it pays and where it ends.
    fn spend_under(sk: &SecretKey, coin: Coin, conditions: Conditions) -> SpendBundle {
        let mut ctx = SpendContext::new();
        StandardLayer::new(sk.public_key().derive_synthetic()).spend(&mut ctx, coin, conditions).unwrap();
        sign_standard_spends(T11, sk, ctx.take()).unwrap()
    }

    fn cap(key: u8, public_room: Option<bool>) -> ChiaRoomCap {
        ChiaRoomCap { room_key: [key; 32], share_card: true, public_room, seq: 0, restored: false, pass_private: false, prefetch: false, commons: false }
    }

    #[test]
    fn a_knock_leaves_on_the_rooms_word_at_spend_time() {
        // #272 review round 5: the word read when the knock was queued may be
        // stale by the time the lease and coin lookups are done; the spend
        // asks again, and a withdrawn knock is not a failed one.
        let ck = [7u8; 32];
        let private = cap(1, Some(false));
        assert_eq!(knock_leave(Some(&private), false, true, true, &ck), Ok(Some(ck)), "known private, sharing: the key rides");
        assert_eq!(knock_leave(Some(&private), false, false, true, &ck), Ok(None), "a key not kept across restarts: a bare knock");
        assert_eq!(knock_leave(Some(&private), false, true, false, &ck), Ok(None), "the node's own switch off: a bare knock");
        let first_visit = ChiaRoomCap { public_room: None, pass_private: true, ..private.clone() };
        assert_eq!(knock_leave(Some(&first_visit), false, true, true, &ck), Ok(None), "a private pass admits its cards, not ours: bare");
        let gone = Err(Withdrawn("the room no longer uses cards"));
        assert_eq!(knock_leave(Some(&ChiaRoomCap { public_room: Some(true), ..private.clone() }), false, true, true, &ck), gone, "gone public meanwhile");
        assert_eq!(knock_leave(Some(&ChiaRoomCap { share_card: false, ..private.clone() }), false, true, true, &ck), gone, "its switch turned off meanwhile");
        assert_eq!(knock_leave(None, false, true, true, &ck), gone, "the cap gone");
        assert_eq!(knock_leave(Some(&private), true, true, true, &ck), Err(Withdrawn("the two are linked meanwhile")));
        let err: anyhow::Error = Withdrawn("x").into();
        assert!(err.downcast_ref::<Withdrawn>().is_some(), "the publisher tells a withdrawn knock from a failed one");
    }

    /// A first visit's knock has no contact key to give (the test above:
    /// "a private pass admits its cards, not ours"), so what its host dials
    /// back by is the addresses the knock carries: the node's public ones as
    /// the listing would name them, IPv6 first, each once, as many as a
    /// knock for one room has slots for, and never a LAN, link-local or
    /// documentation address.
    #[test]
    fn a_knocks_reply_addresses_are_the_nodes_public_ones_in_the_listings_order() {
        let live: Vec<String> = vec![
            "192.168.1.5:44442".into(),
            "8.8.8.8:44442".into(),
            "[fe80::1]:44442".into(),
            "[2001:4860:4860::8888]:44442".into(),
            "8.8.8.8:44442".into(),
            "203.0.113.9:44442".into(),
            "[2001:4860:4860::8844]:44442".into(),
        ];
        let reply = knock_reply_addrs(&live);
        let want: Vec<std::net::SocketAddr> =
            ["[2001:4860:4860::8844]:44442", "[2001:4860:4860::8888]:44442", "8.8.8.8:44442"].iter().map(|a| a.parse().unwrap()).collect();
        assert_eq!(reply, want, "public only, IPv6 first, the duplicate once");
        let listed: Vec<std::net::SocketAddr> = public_addr_entries(&live, &InboundVerified::default(), 0, 0).into_iter().map(|e| e.addr).collect();
        assert_eq!(reply, listed, "the addresses the listing names, in its order");
        let many: Vec<String> = (1..=12u8).map(|i| format!("8.8.{i}.8:44442")).collect();
        assert_eq!(knock_reply_addrs(&many).len(), chia_lane::MAX_KNOCK_REPLY_ADDRS, "no more than a one-room knock has slots for");
        assert!(knock_reply_addrs(&[]).is_empty(), "a node with no address says none");
        assert_eq!(KnockCarry::from(Some([7u8; 32])), KnockCarry { ck: Some([7u8; 32]), reply: vec![] }, "a contact key's word alone carries no address");
    }

    #[test]
    fn node_presence_is_written_once_per_era_then_only_on_debounced_changes() {
        let now = 1_791_700_000u64;
        assert!(node_publish_due(None, 5, "a", now, "h", "n", false), "never written: due");
        let mark = NodePublishMark {
            era: 5,
            writes: 1,
            addrs_sig: "a".into(),
            last_at: now,
            hint: "h".into(),
            confirmed: true,
            chain_seen: true,
            coin_id: String::new(),
            memo: String::new(),
            confirmed_height: 0,
            settled: false,
            spend: None,
            node_id: Some("n".into()),
            parked: String::new(),
            payer: None,
        };
        assert!(!node_publish_due(Some(&mark), 5, "a", now + 3600, "h", "n", false), "same era, same addresses: idle writes nothing");
        // A mark another identity left (a replaced contact or node key) satisfies
        // nothing: its record sits under another hint, or carries a signer readers reject.
        assert!(node_publish_due(Some(&mark), 5, "a", now + 1, "other-hint", "n", false), "another contact key: due at once");
        assert!(node_publish_due(Some(&mark), 5, "a", now + 1, "h", "other-node", false), "another node key: due at once");
        assert!(node_publish_due(Some(&mark), 6, "a", now + 1, "h", "n", false), "a new era: due at once");
        assert!(!node_publish_due(Some(&mark), 5, "b", now + ADDR_CHANGE_DEBOUNCE_SECS - 1, "h", "n", false), "changed, but inside the debounce");
        assert!(node_publish_due(Some(&mark), 5, "b", now + ADDR_CHANGE_DEBOUNCE_SECS, "h", "n", false), "changed, debounce passed");
        let spent = NodePublishMark { writes: 1 + MAX_NODE_WRITES_PER_ERA, ..mark.clone() };
        assert!(!node_publish_due(Some(&spent), 5, "b", now + 3600, "h", "n", false), "the era's change budget is spent");
        assert!(node_publish_due(Some(&spent), 6, "b", now + 3600, "h", "n", false), "…until the next era");
        // A write the chain never showed back is retried after the timeout —
        // and not before, so a spend still waiting in the mempool is left alone.
        let pending = NodePublishMark { confirmed: false, chain_seen: false, ..mark.clone() };
        assert!(!node_publish_due(Some(&pending), 5, "a", now + PRESENCE_CONFIRM_TIMEOUT_SECS - 1, "h", "n", false), "pending, inside the window");
        assert!(node_publish_due(Some(&pending), 5, "a", now + PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", false), "pending too long: retry");
        assert!(node_publish_due(Some(&pending), 5, "b", now + ADDR_CHANGE_DEBOUNCE_SECS, "h", "n", false), "pending, but the addresses changed: the change rule still applies");
        let pending_spent = NodePublishMark { confirmed: false, chain_seen: false, writes: 1 + MAX_NODE_WRITES_PER_ERA, ..mark.clone() };
        assert!(!node_publish_due(Some(&pending_spent), 5, "a", now + 2 * PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", false), "retries spend the same era budget");
        // 📖 The clock's retry writes nothing while the lease still holds the
        // write's spend (parked, or included and settling): the spend is live,
        // and a second listing would stand beside the first for a write of the
        // era's budget. Changed addresses, or a new era, are a new listing all
        // the same.
        assert!(!node_publish_due(Some(&pending), 5, "a", now + 2 * PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", true), "pending past the window, spend held: the lease pushes it again or the chain settles it");
        assert!(node_publish_due(Some(&pending), 5, "b", now + ADDR_CHANGE_DEBOUNCE_SECS, "h", "n", true), "…but changed addresses are listed anew");
        assert!(node_publish_due(Some(&pending), 6, "a", now + 1, "h", "n", true), "…and a new era is a new listing");
        assert!(!node_publish_due(Some(&mark), 5, "a", now + 3600, "h", "n", true), "a confirmed listing's settling spend changes nothing");
        // Confirmation names the exact write: the record carrying the mark's own
        // issued_at, not any record of ours from the same era.
        assert!(mark_confirmed_by(&pending, now), "the record published at the mark's time confirms it");
        assert!(!mark_confirmed_by(&pending, now - 1), "an older record of ours (same era) confirms nothing");
        assert!(!mark_confirmed_by(&pending, 0), "nothing read back yet");
        assert!(!mark_confirmed_by(&mark, now), "a mark the chain showed back needs nothing");
        // No watcher ran when the write went out: the peers' acceptance ended
        // the retries (confirmed) but the chain never showed it (not seen), so
        // the first read that does still counts.
        let accepted = NodePublishMark { chain_seen: false, ..mark.clone() };
        assert!(mark_confirmed_by(&accepted, now), "accepted by the peers alone: the chain's first word still confirms it");
        // 📖 A mark that names its coin is confirmed by its own lookup, never
        // by the watcher's sighting of the write.
        assert!(!mark_confirmed_by(&NodePublishMark { coin_id: "c".into(), ..pending.clone() }, now), "coin-backed: the lookup confirms it");
        assert!(!node_publish_due(Some(&accepted), 5, "a", now + 2 * PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", false), "…and it is not retried meanwhile");
        let legacy: NodePublishMark = serde_json::from_str(r#"{"era":5,"writes":1,"addrs_sig":"a","last_at":1,"hint":""}"#).unwrap();
        assert!(!legacy.confirmed, "a mark file without the field reads as unconfirmed");
        assert!(!legacy.chain_seen, "…and as not yet seen on chain");
        assert!(!mark_is_ours(&legacy, "", "n"), "a mark without a node id is nobody's");
    }

    /// One call of [`node_publish_due`] in
    /// `node_presence_is_written_once_per_era_then_only_on_debounced_changes`,
    /// with the reason it is due (`why`, `None` when it is not).
    struct DueCase {
        what: &'static str,
        mark: Option<NodePublishMark>,
        era: u64,
        sig: &'static str,
        now: u64,
        hint: &'static str,
        node: &'static str,
        held: bool,
        why: Option<PresenceDue>,
    }

    /// Every case of `node_presence_is_written_once_per_era_then_only_on_debounced_changes`
    /// that asks [`node_publish_due`], in its order, and one more: a pending
    /// write past its timeout whose addresses also changed is a retry.
    fn node_publish_cases() -> Vec<DueCase> {
        use PresenceDue::*;
        let now = 1_791_700_000u64;
        let mark = NodePublishMark {
            era: 5,
            writes: 1,
            addrs_sig: "a".into(),
            last_at: now,
            hint: "h".into(),
            confirmed: true,
            chain_seen: true,
            coin_id: String::new(),
            memo: String::new(),
            confirmed_height: 0,
            settled: false,
            spend: None,
            node_id: Some("n".into()),
            parked: String::new(),
            payer: None,
        };
        let spent = NodePublishMark { writes: 1 + MAX_NODE_WRITES_PER_ERA, ..mark.clone() };
        let pending = NodePublishMark { confirmed: false, chain_seen: false, ..mark.clone() };
        let pending_spent = NodePublishMark { confirmed: false, chain_seen: false, writes: 1 + MAX_NODE_WRITES_PER_ERA, ..mark.clone() };
        let accepted = NodePublishMark { chain_seen: false, ..mark.clone() };
        let (debounce, timeout) = (ADDR_CHANGE_DEBOUNCE_SECS, PRESENCE_CONFIRM_TIMEOUT_SECS);
        let case = |what, mark: Option<&NodePublishMark>, era, sig, now, hint, node, held, why| DueCase { what, mark: mark.cloned(), era, sig, now, hint, node, held, why };
        vec![
            case("never written", None, 5, "a", now, "h", "n", false, Some(FirstOfEra)),
            case("same era, same addresses", Some(&mark), 5, "a", now + 3600, "h", "n", false, None),
            case("another contact key", Some(&mark), 5, "a", now + 1, "other-hint", "n", false, Some(FirstOfEra)),
            case("another node key", Some(&mark), 5, "a", now + 1, "h", "other-node", false, Some(FirstOfEra)),
            case("a new era", Some(&mark), 6, "a", now + 1, "h", "n", false, Some(FirstOfEra)),
            case("changed, inside the debounce", Some(&mark), 5, "b", now + debounce - 1, "h", "n", false, None),
            case("changed, debounce passed", Some(&mark), 5, "b", now + debounce, "h", "n", false, Some(Change)),
            case("the budget spent", Some(&spent), 5, "b", now + 3600, "h", "n", false, None),
            case("the budget spent, the next era", Some(&spent), 6, "b", now + 3600, "h", "n", false, Some(FirstOfEra)),
            case("pending, inside the window", Some(&pending), 5, "a", now + timeout - 1, "h", "n", false, None),
            case("pending too long", Some(&pending), 5, "a", now + timeout, "h", "n", false, Some(Retry)),
            case("pending, changed", Some(&pending), 5, "b", now + debounce, "h", "n", false, Some(Change)),
            case("pending, the budget spent", Some(&pending_spent), 5, "a", now + 2 * timeout, "h", "n", false, None),
            case("pending past the window, spend held", Some(&pending), 5, "a", now + 2 * timeout, "h", "n", true, None),
            case("pending, spend held, changed", Some(&pending), 5, "b", now + debounce, "h", "n", true, Some(Change)),
            case("pending, spend held, a new era", Some(&pending), 6, "a", now + 1, "h", "n", true, Some(FirstOfEra)),
            case("confirmed, spend held", Some(&mark), 5, "a", now + 3600, "h", "n", true, None),
            case("accepted by the peers alone", Some(&accepted), 5, "a", now + 2 * timeout, "h", "n", false, None),
            case("pending too long, changed", Some(&pending), 5, "b", now + timeout, "h", "n", false, Some(Retry)),
        ]
    }

    /// [`node_publish_why`] is [`node_publish_due`] arm for arm: due exactly
    /// when it names a reason, and the reason is the arm's.
    #[test]
    fn node_publish_why_gives_the_reason_node_publish_due_gives() {
        for c in node_publish_cases() {
            let why = node_publish_why(c.mark.as_ref(), c.era, c.sig, c.now, c.hint, c.node, c.held);
            assert_eq!(why, c.why, "{}", c.what);
            assert_eq!(node_publish_due(c.mark.as_ref(), c.era, c.sig, c.now, c.hint, c.node, c.held), why.is_some(), "{}", c.what);
        }
    }

    /// The inbound flag (bit 0 of an address's flags) is cleared on every
    /// address and nothing else changes: other bits stay, and an item that
    /// does not parse is kept as it is.
    #[test]
    fn sig_without_inbound_clears_only_the_inbound_flag() {
        for (sig, want) in [
            ("", ""),
            ("198.51.100.7:4444/1", "198.51.100.7:4444/0"),
            ("198.51.100.7:4444/0", "198.51.100.7:4444/0"),
            ("[2001:db8::1]:4444/3", "[2001:db8::1]:4444/2"),
            ("a:1/1,b:2/0", "a:1/0,b:2/0"),
            ("a:1/255", "a:1/254"),
            ("garbage", "garbage"),
            ("x/notanumber", "x/notanumber"),
            ("x/256", "x/256"),
        ] {
            assert_eq!(sig_without_inbound(sig), want, "{sig:?}");
        }
        let entry = |addr: &str, flags| AddrEntry { addr: addr.parse().unwrap(), flags };
        let flagged = [entry("[2001:db8::1]:4444", chia_lane::FLAG_INBOUND_VERIFIED), entry("198.51.100.7:4444", 0)];
        let cleared = [entry("[2001:db8::1]:4444", 0), entry("198.51.100.7:4444", 0)];
        assert_eq!(sig_without_inbound(&addrs_signature(&flagged)), addrs_signature(&cleared), "what addrs_signature writes");
    }

    /// The listing's gates (stage 4 design §4.3, §8.3) for one
    /// wallet on testnet11: its root, a contact key, and the payer texts of
    /// its money key and listing burners. The keys are made from fixed seeds;
    /// nothing reads the process's network or environment.
    struct Gates {
        wallet: SecretKey,
        root: crate::chia_burner::BurnerRoot,
        ck: [u8; 32],
        money: String,
    }

    /// The node id the gate tests' marks are written as.
    const GATE_NODE: &str = "our-node";
    /// The time the gate tests start at.
    const GATE_NOW: u64 = 1_791_700_000;

    impl Gates {
        fn new() -> Gates {
            use crate::chia_burner::{BurnerRoot, MoneyKey};
            let wallet = SecretKey::from_seed(&[61u8; 32]);
            let root = BurnerRoot::of(&MoneyKey::new(wallet.clone()), T11);
            let money = Payer::of(&wallet).hex();
            Gates { wallet, root, ck: [62u8; 32], money }
        }

        /// Era `era`'s listing hint, hex, as the heartbeat gives it.
        fn hint(&self, era: u64) -> String {
            hex::encode(chia_lane::derive_ck_hint(T11, &self.ck, era))
        }

        /// The payer text of era `era`'s listing burner, P(e).
        fn burner(&self, era: u64) -> String {
            Payer::of_burner(&self.root.presence(&self.ck, era)).hex()
        }

        /// Era `era`'s listing slot, in blocks into the era.
        fn slot(&self, era: u64) -> u64 {
            self.root.slot(KIND_PRESENCE, era)
        }

        /// The first era from `from` whose slot and the next era's are at
        /// least `min` blocks from either end of the first day, so that a
        /// test can stand before and after each.
        fn era_with_slots(&self, from: u64, min: u64) -> u64 {
            let fits = |era: u64| (min..crate::chia_burner::SLOT_BLOCKS - min).contains(&self.slot(era));
            (from..).find(|&era| fits(era) && fits(era + 1)).unwrap()
        }

        /// A listing of ours for `era` with the address set `sig`, written at
        /// `last_at`, confirmed and read back, paid by `payer`.
        fn mark(&self, era: u64, sig: &str, last_at: u64, payer: Option<String>) -> NodePublishMark {
            NodePublishMark {
                era,
                writes: 1,
                addrs_sig: sig.into(),
                last_at,
                hint: self.hint(era),
                confirmed: true,
                chain_seen: true,
                coin_id: String::new(),
                memo: String::new(),
                confirmed_height: 0,
                settled: false,
                spend: None,
                node_id: Some(GATE_NODE.into()),
                parked: String::new(),
                payer,
            }
        }

        /// One tick of the listing's step at `peak`, in the era it falls
        /// in, at `now`, with the live address set `sig` and the lease
        /// holding no spend of the mark's.
        fn step(&self, clock: &mut ListingClock, mark: Option<&NodePublishMark>, peak: u32, now: u64, sig: &str, rng: &mut StdRng) -> ListingStep {
            self.tick(clock, mark, (peak, now, sig, false), rng)
        }

        /// [`Gates::step`], with `spend_held` saying whether the lease still
        /// holds the mark's spend.
        fn tick(&self, clock: &mut ListingClock, mark: Option<&NodePublishMark>, (peak, now, sig, spend_held): (u32, u64, &str, bool), rng: &mut StdRng) -> ListingStep {
            let era = chia_lane::era_of(peak);
            let hint = self.hint(era);
            let last_hint = era.checked_sub(1).map(|e| self.hint(e)).unwrap_or_default();
            let facts = ListingFacts {
                mark,
                era,
                peak,
                now,
                sig,
                hint: &hint,
                last_hint: &last_hint,
                node_id: GATE_NODE,
                spend_held,
                money: &self.money,
                root: &self.root,
                ck: &self.ck,
            };
            burner_listing_step(clock, &facts, rng)
        }
    }

    /// Block `into` of era `era`.
    fn block(era: u64, into: u64) -> u32 {
        u32::try_from(era_start(era) + into).unwrap()
    }

    fn seeded(seed: u64) -> StdRng {
        use rand::SeedableRng;
        StdRng::seed_from_u64(seed)
    }

    use rand::rngs::StdRng;

    /// T1's exception for a newcomer (stage 4 design §4.3): a station with no
    /// listing of its own last era that a reader would find writes at its
    /// next tick, whatever its slot, and draws no late start. That is no
    /// mark, last era's write unconfirmed and unread, or written as another
    /// node id or under another hint, a write of the era before last, and
    /// any station in era 0. A station listed last era waits.
    #[test]
    fn a_station_with_no_listing_of_its_own_last_edition_writes_at_once_whatever_its_slot() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (peak, sig) = (block(e, 1), "198.51.100.7:4444/0");
        let last = g.mark(e - 1, sig, GATE_NOW - 3600, Some(g.burner(e - 1)));
        let rows = [
            ("no mark at all", None),
            ("last era's write neither confirmed nor read back", Some(NodePublishMark { confirmed: false, chain_seen: false, ..last.clone() })),
            ("last era's write as another node id", Some(NodePublishMark { node_id: Some("old-node".into()), ..last.clone() })),
            ("last era's write under another hint (the contact key replaced)", Some(NodePublishMark { hint: "another contact key's hint".into(), ..last.clone() })),
            ("a confirmed write of the era before last", Some(g.mark(e - 2, sig, GATE_NOW - 3600, Some(g.burner(e - 2))))),
        ];
        for (what, mark) in &rows {
            let mut clock = ListingClock::default();
            assert_eq!(g.step(&mut clock, mark.as_ref(), peak, GATE_NOW, sig, &mut seeded(1)), ListingStep::Write, "{what}");
            assert_eq!(clock.first.map(|f| f.late), Some(None), "{what}: before the slot, no late start is drawn");
        }
        assert_eq!(g.step(&mut ListingClock::default(), None, 0, GATE_NOW, sig, &mut seeded(1)), ListingStep::Write, "era 0 has no era before it");
        for (what, listed) in [
            ("confirmed and read back", last.clone()),
            ("read back only", NodePublishMark { confirmed: false, ..last.clone() }),
            ("confirmed only", NodePublishMark { chain_seen: false, ..last.clone() }),
        ] {
            assert_eq!(g.step(&mut ListingClock::default(), Some(&listed), peak, GATE_NOW, sig, &mut seeded(1)), ListingStep::Wait(ListingWait::Slot), "listed last era, {what}: the slot");
        }
    }

    /// T1 (stage 4 design §4.3): a station listed last era writes the era's
    /// first listing at its slot, `root.slot(KIND_PRESENCE, era)` blocks into
    /// the era, and not before; a run that first sees the era before the slot
    /// draws no late start.
    #[test]
    fn a_station_listed_last_edition_waits_for_its_slot_and_writes_at_it() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (slot, sig) = (g.slot(e), "198.51.100.7:4444/0");
        // A step that took another kind's slot or another era's would be
        // told by these.
        assert_ne!(slot, g.root.slot(chia_lane::KIND_BEACON, e), "the beacon's slot is another");
        assert_ne!(slot, g.slot(e - 1), "last era's slot is another");
        let last = g.mark(e - 1, sig, GATE_NOW - 3600, Some(g.burner(e - 1)));
        let (mut clock, mut rng) = (ListingClock::default(), seeded(2));
        for into in [10, slot - 1] {
            assert_eq!(g.step(&mut clock, Some(&last), block(e, into), GATE_NOW, sig, &mut rng), ListingStep::Wait(ListingWait::Slot), "{into} blocks in");
        }
        // A run that stays up is shown a peak every tick: the write stays
        // due, tick after tick, until it has gone out.
        for into in [slot, slot + 3, slot + 3 + u64::from(AWAY_GAP_BLOCKS)] {
            assert_eq!(g.step(&mut clock, Some(&last), block(e, into), GATE_NOW, sig, &mut rng), ListingStep::Write, "{into} blocks in");
        }
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: block(e, 10), late: None }), "the first peak this run saw in the era is kept");
    }

    /// 🕳️ T2 for a run that was away (docs/TDD/ChiaLanePrivacy.md §5): a
    /// machine that saw the era before its slot and slept past it does not
    /// write on its first tick awake, which would date the waking on the
    /// chain. Shown a peak more than [`AWAY_GAP_BLOCKS`] after the last one,
    /// with the slot passed meanwhile, the clock draws a late start of at
    /// most [`LATE_START_MAX_BLOCKS`] from the peak it came back at. An
    /// absence that ends before the slot draws nothing, and neither does a
    /// run that stayed up across it. A late start slept past is drawn again.
    #[test]
    fn a_run_back_from_an_absence_with_its_slot_passed_waits_a_late_start_from_the_peak_it_came_back_at() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (slot, sig) = (g.slot(e), "198.51.100.7:4444/0");
        let last = g.mark(e - 1, sig, GATE_NOW - 3600, Some(g.burner(e - 1)));
        let gap = u64::from(AWAY_GAP_BLOCKS);
        let woke = block(e, slot + 300);
        // Saw the era ten blocks in, slept, woke 300 blocks past the slot.
        let slept = |seed: u64| {
            let mut clock = ListingClock::default();
            assert_eq!(g.step(&mut clock, Some(&last), block(e, 10), GATE_NOW, sig, &mut seeded(seed)), ListingStep::Wait(ListingWait::Slot));
            let step = g.step(&mut clock, Some(&last), woke, GATE_NOW, sig, &mut seeded(seed));
            (clock, step)
        };
        let draws: Vec<u32> = (0..200).map(|seed| slept(seed).0.first.and_then(|f| f.late).expect("back past the slot: a late start is drawn")).collect();
        assert!(draws.iter().all(|&d| d <= LATE_START_MAX_BLOCKS), "{draws:?}");
        assert!(draws.iter().collect::<HashSet<_>>().len() > 16, "the draw follows the random source: {draws:?}");
        let seed = (0..200u64).find(|&s| draws[s as usize] >= 2).unwrap();
        let d = draws[seed as usize];
        let (mut clock, step) = slept(seed);
        assert_eq!(step, ListingStep::Wait(ListingWait::LateStart), "not on the first tick awake");
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: woke, late: Some(d) }), "counted from the peak it came back at");
        let mut other = seeded(999);
        assert_eq!(g.step(&mut clock, Some(&last), woke + d - 1, GATE_NOW, sig, &mut other), ListingStep::Wait(ListingWait::LateStart), "the block before");
        assert_eq!(g.step(&mut clock, Some(&last), woke + d, GATE_NOW, sig, &mut other), ListingStep::Write, "{d} blocks after waking");
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: woke, late: Some(d) }), "ticks of a run that is up draw nothing more");
        // A write of zero delay goes out at once: the draw includes it.
        let zero = (0..200u64).find(|&s| draws[s as usize] == 0).map(slept);
        assert!(zero.is_none_or(|(_, step)| step == ListingStep::Write));

        // The bound: a peak exactly the gap after the last one is a run
        // that stayed up, one block more is an absence.
        for (after, away) in [(gap, false), (gap + 1, true)] {
            let mut clock = ListingClock::default();
            let mut rng = seeded(seed);
            g.step(&mut clock, Some(&last), block(e, slot - 1), GATE_NOW, sig, &mut rng);
            g.step(&mut clock, Some(&last), block(e, slot - 1 + after), GATE_NOW, sig, &mut rng);
            assert_eq!(clock.first.is_some_and(|f| f.late.is_some()), away, "{after} blocks between two peaks across the slot");
            assert_eq!(clock.first.map(|f| f.peak), Some(block(e, if away { slot - 1 + after } else { slot - 1 })));
        }
        // An absence that ends before the slot: the slot is still ahead,
        // and the write goes out at it.
        let mut clock = ListingClock::default();
        let mut rng = seeded(seed);
        for (into, want) in [(10, ListingStep::Wait(ListingWait::Slot)), (slot - 1, ListingStep::Wait(ListingWait::Slot)), (slot, ListingStep::Write)] {
            assert_eq!(g.step(&mut clock, Some(&last), block(e, into), GATE_NOW, sig, &mut rng), want, "{into} blocks in");
        }
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: block(e, 10), late: None }), "no late start drawn");
        // Up at the slot with the write still owed (a push that failed,
        // say), then away: back, it waits again.
        g.step(&mut clock, Some(&last), block(e, slot + 5), GATE_NOW, sig, &mut rng);
        let back = block(e, slot + 5 + gap + 1);
        g.step(&mut clock, Some(&last), back, GATE_NOW, sig, &mut rng);
        assert!(clock.first.is_some_and(|f| f.peak == back && f.late.is_some()), "{:?}", clock.first);

        // A late start slept past is drawn again, from the new waking; one
        // not yet due when the run comes back is kept.
        let first = block(e, slot + 50);
        let mut late = ListingClock::default();
        g.step(&mut late, Some(&last), first, GATE_NOW, sig, &mut seeded(seed));
        let d1 = late.first.and_then(|f| f.late).expect("first seen past the slot");
        if d1 > AWAY_GAP_BLOCKS + 1 {
            g.step(&mut late, Some(&last), first + d1 - 1, GATE_NOW, sig, &mut other);
            assert_eq!(late.first, Some(FirstPeak { era: e, peak: first, late: Some(d1) }), "back before it was due: kept");
        }
        let again = first + d1 + AWAY_GAP_BLOCKS + 1;
        g.step(&mut late, Some(&last), again, GATE_NOW, sig, &mut other);
        assert!(late.first.is_some_and(|f| f.peak == again && f.late.is_some_and(|d| d <= LATE_START_MAX_BLOCKS)), "{:?}", late.first);

        // The next era starts its own count: its first peak, before its
        // slot, draws nothing, however long the run was away.
        let mut next = ListingClock::default();
        let this = g.mark(e, sig, GATE_NOW, Some(g.burner(e)));
        g.step(&mut next, Some(&last), block(e, 10), GATE_NOW, sig, &mut other);
        g.step(&mut next, Some(&this), block(e + 1, 10), GATE_NOW + ERA_SECS, sig, &mut other);
        assert_eq!(next.first, Some(FirstPeak { era: e + 1, peak: block(e + 1, 10), late: None }));
    }

    /// T2 (stage 4 design §4.3): a run whose first agreed peak in the era is
    /// past the slot draws a late start of at most [`LATE_START_MAX_BLOCKS`]
    /// once for the era, and writes when it has passed. Another tick, with
    /// another source of randomness, keeps the draw; the next era draws again,
    /// and so does a restart, whose clock is new.
    #[test]
    fn a_run_that_first_sees_an_edition_past_its_slot_waits_a_late_start_of_at_most_192_blocks_drawn_once() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (slot, sig) = (g.slot(e), "198.51.100.7:4444/0");
        let last = g.mark(e - 1, sig, GATE_NOW - 3600, Some(g.burner(e - 1)));
        let first = block(e, slot + 50);
        let draws: Vec<u32> = (0..200)
            .map(|seed| {
                let mut clock = ListingClock::default();
                g.step(&mut clock, Some(&last), first, GATE_NOW, sig, &mut seeded(seed));
                clock.first.and_then(|f| f.late).expect("a late start is drawn")
            })
            .collect();
        assert!(draws.iter().all(|&d| d <= LATE_START_MAX_BLOCKS), "{draws:?}");
        assert!(draws.iter().any(|&d| d != draws[0]), "the draws differ");
        let seed = (0..200u64).find(|&s| draws[s as usize] > 0).unwrap();
        let d = draws[seed as usize];
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&last), first, GATE_NOW, sig, &mut seeded(seed)), ListingStep::Wait(ListingWait::LateStart));
        let mut other = seeded(999);
        assert_eq!(g.step(&mut clock, Some(&last), first + d - 1, GATE_NOW, sig, &mut other), ListingStep::Wait(ListingWait::LateStart), "the block before");
        assert_eq!(g.step(&mut clock, Some(&last), first + d, GATE_NOW, sig, &mut other), ListingStep::Write, "{d} blocks after the first peak");
        assert_eq!(clock.first.and_then(|f| f.late), Some(d), "another source of randomness keeps the draw");

        let this = g.mark(e, sig, GATE_NOW, Some(g.burner(e)));
        let next_first = block(e + 1, g.slot(e + 1) + 50);
        g.step(&mut clock, Some(&this), next_first, GATE_NOW + ERA_SECS, sig, &mut other);
        let next = clock.first.unwrap();
        assert_eq!((next.era, next.peak), (e + 1, next_first), "the next era's first peak");
        assert!(next.late.is_some_and(|d| d <= LATE_START_MAX_BLOCKS), "drawn again for the next era: {next:?}");
        let mut early = ListingClock::default();
        assert_eq!(g.step(&mut early, Some(&this), block(e + 1, 10), GATE_NOW + ERA_SECS, sig, &mut other), ListingStep::Wait(ListingWait::Slot));
        assert_eq!(early.first.and_then(|f| f.late), None, "first seen before its slot: none drawn");

        let mut restarted = ListingClock::default();
        g.step(&mut restarted, Some(&last), first + d, GATE_NOW, sig, &mut seeded(seed + 1));
        assert!(restarted.first.and_then(|f| f.late).is_some_and(|d| d <= LATE_START_MAX_BLOCKS), "a restart draws again");
    }

    /// T2's late start ends [`LATE_GUARD_MARGIN_BLOCKS`] before the era guard
    /// at the latest, so the write keeps a window of several ticks outside
    /// it, and a first peak already that close to the guard is due at once.
    #[test]
    fn a_late_start_ends_a_margin_before_the_era_guard_and_is_due_at_once_inside_that_margin() {
        let e = 8;
        let guard = era_start(e) + u64::from(ERA_BLOCKS - ERA_GUARD_BLOCKS);
        let latest = guard - u64::from(LATE_GUARD_MARGIN_BLOCKS);
        let peak = |b: u64| u32::try_from(b).unwrap();
        let early = block(e, 100);
        assert_eq!(late_due_at(early, 0, e), u64::from(early));
        assert_eq!(late_due_at(early, LATE_START_MAX_BLOCKS, e), u64::from(early) + 192, "a delay that ends well before the guard is kept");
        let before = peak(latest - 100);
        assert_eq!(late_due_at(before, 50, e), latest - 50);
        assert_eq!(late_due_at(before, LATE_START_MAX_BLOCKS, e), latest, "cut to end the margin before the guard");
        assert_eq!(late_due_at(peak(latest), LATE_START_MAX_BLOCKS, e), latest, "at the margin: due at once");
        let near = peak(guard - 20);
        assert_eq!(late_due_at(near, LATE_START_MAX_BLOCKS, e), u64::from(near), "inside the margin: due at once");
        assert!(!era_guard(peak(latest)) && !era_guard(peak(guard - 1)) && era_guard(peak(guard)), "a window of the margin outside the guard");
        let clock = ListingClock { first: Some(FirstPeak { era: e, peak: before, late: Some(LATE_START_MAX_BLOCKS) }), ..ListingClock::default() };
        assert_eq!(clock.slot_wait(e, peak(latest - 1), 0), Some(ListingWait::LateStart));
        assert_eq!(clock.slot_wait(e, peak(latest), 0), None, "the clock reads the cut due block");
    }

    /// T3 (stage 4 design §4.3) after the era's first write: a changed
    /// address set waits the SSF wallet's debounce, counted from the last
    /// write, and then a jitter of at most [`CHANGE_JITTER_MAX_BLOCKS`],
    /// drawn at the first peak at which it is due. A newer set draws again
    /// from its own first due peak, and the mark's own set back is nothing to
    /// write, the clock forgotten.
    #[test]
    fn an_address_change_waits_the_debounce_and_a_jitter_of_at_most_32_blocks_drawn_once_per_new_address_set() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (old, new, newer) = ("198.51.100.7:4444/0", "203.0.113.9:4444/0", "203.0.113.10:4444/0");
        let mark = g.mark(e, old, GATE_NOW, Some(g.burner(e)));
        let (p, due) = (block(e, 3000), GATE_NOW + ADDR_CHANGE_DEBOUNCE_SECS);
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&mark), p, due - 1, new, &mut seeded(3)), ListingStep::Wait(ListingWait::Change), "inside the debounce");
        assert!(clock.change.is_none(), "no jitter is drawn before the change is due");
        let jitters: Vec<u32> = (0..200)
            .map(|seed| {
                let mut clock = ListingClock::default();
                g.step(&mut clock, Some(&mark), p, due, new, &mut seeded(seed));
                clock.change.expect("a jitter is drawn once the change is due").jitter
            })
            .collect();
        assert!(jitters.iter().all(|&j| j <= CHANGE_JITTER_MAX_BLOCKS), "{jitters:?}");
        assert!(jitters.iter().any(|&j| j != jitters[0]), "the jitters differ");
        let seed = (0..200u64).find(|&s| jitters[s as usize] > 0).unwrap();
        let j = jitters[seed as usize];
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&mark), p, due, new, &mut seeded(seed)), ListingStep::Wait(ListingWait::Change), "due, the jitter ahead");
        let mut other = seeded(999);
        assert_eq!(g.step(&mut clock, Some(&mark), p + j - 1, due + 600, new, &mut other), ListingStep::Wait(ListingWait::Change), "the block before");
        assert_eq!(g.step(&mut clock, Some(&mark), p + j, due + 600, new, &mut other), ListingStep::Write, "{j} blocks after it was due");
        let q = p + j;
        g.step(&mut clock, Some(&mark), q, due + 900, newer, &mut other);
        assert_eq!(clock.change.as_ref().map(|c| (c.sig.as_str(), c.due_peak)), Some((newer, q)), "a newer set: drawn again from its own first due peak");
        assert_eq!(g.step(&mut clock, Some(&mark), q + 1, due + 960, old, &mut other), ListingStep::Idle, "the mark's own set: nothing to write");
        assert!(clock.change.is_none(), "…and the clock forgotten");
    }

    /// T3's clock belongs to its era (stage 4 design §4.3): a change still
    /// waiting its jitter as an era ends is not carried into the next. At a
    /// tick of the new era the mark is last era's listing, and the same
    /// changed set is a change before the slot, drawn again from that tick,
    /// so it does not go out on the old era's draw.
    #[test]
    fn a_change_still_waiting_its_jitter_as_the_edition_ends_is_drawn_again_in_the_next() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (old, new) = ("198.51.100.7:4444/0", "203.0.113.9:4444/0");
        let mark = g.mark(e, old, GATE_NOW, Some(g.burner(e)));
        let p = block(e, u64::from(ERA_BLOCKS - ERA_GUARD_BLOCKS) - 3);
        let due = GATE_NOW + ADDR_CHANGE_DEBOUNCE_SECS;
        let left = u32::try_from(era_start(e + 1) - u64::from(p)).unwrap();
        let seed = (0..200u64)
            .find(|&s| {
                let mut clock = ListingClock::default();
                g.step(&mut clock, Some(&mark), p, due, new, &mut seeded(s));
                clock.change.is_some_and(|c| c.jitter > left)
            })
            .expect("a jitter that outlasts the era");
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&mark), p, due, new, &mut seeded(seed)), ListingStep::Wait(ListingWait::Change), "drawn, and waiting as the era ends");
        let j = clock.change.as_ref().map(|c| c.jitter).unwrap();
        let q = block(e + 1, 40);
        assert!(u64::from(q) >= u64::from(p) + u64::from(j), "the old draw would be due by then");
        let step = g.step(&mut clock, Some(&mark), q, due + 3600, new, &mut seeded(seed + 1));
        let seen = clock.change.as_ref().expect("the change is due: a jitter is drawn");
        assert_eq!((seen.era, seen.due_peak), (e + 1, q), "the new era's own draw, from its own tick");
        assert_eq!(step, if seen.jitter == 0 { ListingStep::Write } else { ListingStep::Wait(ListingWait::Change) });
    }

    /// Stage 4 design §4.3: last era's listing reads listed while this
    /// era's first write waits for its slot, so the heartbeat judges it by
    /// its own era until it settles, as it does this era's. (With the SSF
    /// wallet paying, an older build did not judge it once the era turned.)
    #[test]
    fn last_weeks_listing_is_judged_by_its_own_era_until_it_settles() {
        let mark = NodePublishMark {
            era: 7,
            writes: 1,
            addrs_sig: "a:1/0".into(),
            last_at: 1_791_700_000,
            hint: "h7".into(),
            coin_id: "11".repeat(32),
            confirmed: true,
            chain_seen: true,
            spend: Some(3),
            node_id: Some("n".into()),
            ..NodePublishMark::default()
        };
        assert_eq!(listing_judged_era(Some(&mark), 7, "n"), Some(7), "this era's");
        assert_eq!(listing_judged_era(Some(&mark), 8, "n"), Some(7), "last era's, by its own era");
        assert_eq!(listing_judged_era(Some(&mark), 9, "n"), None, "two eras back: not read, not judged");
        assert_eq!(listing_judged_era(Some(&mark), 8, "another"), None, "another node id's");
        assert_eq!(listing_judged_era(Some(&NodePublishMark { settled: true, ..mark.clone() }), 8, "n"), None, "settled");
        assert_eq!(listing_judged_era(Some(&mark.voided()), 8, "n"), None, "void: nothing to judge");
        assert_eq!(listing_judged_era(Some(&NodePublishMark { era: 0, ..mark.clone() }), 0, "n"), Some(0));
        assert_eq!(listing_judged_era(None, 8, "n"), None);
        // Whoever paid for it: a listing an older build's SSF wallet wrote
        // last era is judged like a burner's.
        for payer in [None, Some("a0".repeat(32))] {
            assert_eq!(listing_judged_era(Some(&NodePublishMark { payer, ..mark.clone() }), 8, "n"), Some(7));
        }
    }

    /// Stage 4 design §10: the listing's failure words say that last
    /// week's listing still works only while the mark on record is last
    /// era's listing of ours, confirmed or read back, with the live address
    /// set, the inbound flag a new era clears aside. After a change of
    /// address that listing is still read, but it sends readers to the old
    /// addresses.
    #[test]
    fn last_weeks_listing_still_works_only_while_it_carries_the_live_addresses() {
        let g = Gates::new();
        let e = 8;
        let (sig, cleared, moved) = ("198.51.100.7:4444/1", "198.51.100.7:4444/0", "203.0.113.9:4444/0");
        let last_hint = g.hint(e - 1);
        let last = g.mark(e - 1, sig, GATE_NOW - 3600, Some(g.burner(e - 1)));
        let works = |mark: &NodePublishMark, live: &str| last_week_still_works(Some(mark), e, &last_hint, GATE_NODE, live);
        assert!(works(&last, sig), "the same set");
        assert!(works(&last, cleared), "the inbound flag the new era cleared");
        assert!(!works(&last, moved), "a changed set: it sends readers to the old address");
        assert!(has_last_era_listing(Some(&last), e, &last_hint, GATE_NODE), "though it is still last era's listing");
        assert!(!works(&NodePublishMark { confirmed: false, chain_seen: false, ..last.clone() }, sig), "never confirmed nor read back");
        assert!(!works(&g.mark(e, sig, GATE_NOW, Some(g.burner(e))), sig), "this era's listing on record");
        assert!(!last_week_still_works(None, e, &last_hint, GATE_NODE, sig), "nothing on record");
    }

    /// Before the era's first write, last era's address set and the live one
    /// are compared with the inbound flag cleared (stage 4 design §4.3): the
    /// flag the new era cleared is no change, and the slot decides. A real
    /// change takes the slot's place once its debounce and jitter have
    /// passed, and the flag turning on again on the changed set is the same
    /// change, not a new draw. A change still inside its debounce waits as a
    /// change.
    #[test]
    fn before_the_slot_the_inbound_flag_the_new_edition_cleared_is_no_change_and_a_real_change_takes_the_slots_place() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let slot = g.slot(e);
        let last = g.mark(e - 1, "198.51.100.7:4444/1", GATE_NOW - 3600, Some(g.burner(e - 1)));
        let p = block(e, 5);
        let (mut clock, mut rng) = (ListingClock::default(), seeded(4));
        assert_eq!(g.step(&mut clock, Some(&last), p, GATE_NOW, "198.51.100.7:4444/0", &mut rng), ListingStep::Wait(ListingWait::Slot), "only the flag the new era cleared");
        assert!(clock.change.is_none());
        let moved = "203.0.113.9:4444/0";
        let at_first = g.step(&mut clock, Some(&last), p, GATE_NOW, moved, &mut rng);
        let j = clock.change.as_ref().map(|c| c.jitter).expect("an hour since the last write: due, a jitter drawn");
        assert_eq!(at_first, if j == 0 { ListingStep::Write } else { ListingStep::Wait(ListingWait::Change) });
        g.step(&mut clock, Some(&last), p, GATE_NOW + 60, "203.0.113.9:4444/1", &mut rng);
        assert_eq!(clock.change.as_ref().map(|c| (c.due_peak, c.jitter)), Some((p, j)), "the flag on again on the changed set: the same change");
        assert_eq!(g.step(&mut clock, Some(&last), p + j, GATE_NOW + 120, moved, &mut rng), ListingStep::Write, "after its jitter");
        assert!(u64::from(p + j) < era_start(e) + slot, "well before the slot");
        // Last era's write ten minutes less a minute ago: the change waits
        // the rest of the debounce, counted from that write, before any
        // jitter is drawn, at a peak past every jitter as well.
        let recent = NodePublishMark { last_at: GATE_NOW - 60, ..last.clone() };
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&recent), p, GATE_NOW, moved, &mut rng), ListingStep::Wait(ListingWait::Change), "inside the debounce");
        assert!(clock.change.is_none(), "no jitter is drawn inside the debounce");
        let later = p + CHANGE_JITTER_MAX_BLOCKS + 1;
        assert_eq!(g.step(&mut clock, Some(&recent), later, GATE_NOW + ADDR_CHANGE_DEBOUNCE_SECS - 61, moved, &mut rng), ListingStep::Wait(ListingWait::Change), "still inside it");
        assert!(clock.change.is_none());
        g.step(&mut clock, Some(&recent), later, GATE_NOW + ADDR_CHANGE_DEBOUNCE_SECS - 60, moved, &mut rng);
        assert_eq!(clock.change.as_ref().map(|c| c.due_peak), Some(later), "due once the debounce has passed, drawn there");
    }

    /// Stage 4 design §12, Migration: a listing of this era that the SSF
    /// wallet paid for, or an older node's that names no payer, holds the
    /// burner's rewrites, a change and a retry alike, until the next era,
    /// and a change waiting is shown held as well. In the next era the same
    /// mark is last era's listing: the era's first write waits for its slot
    /// with the same address set (or one differing only in the inbound flag),
    /// and goes out as a change after its jitter with a changed one.
    #[test]
    fn a_burner_rewrite_after_a_money_paid_listing_of_this_edition_is_held_until_the_next_edition() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (old, flagged, new) = ("198.51.100.7:4444/0", "198.51.100.7:4444/1", "203.0.113.9:4444/0");
        let held = ListingStep::HeldByHint(PaidBy::Money);
        let mut rng = seeded(5);
        for (what, payer) in [("an older node's mark, naming no payer", None), ("the SSF wallet's", Some(g.money.clone()))] {
            let mark = g.mark(e, old, GATE_NOW, payer);
            let p = block(e, 3000);
            assert_eq!(g.step(&mut ListingClock::default(), Some(&mark), p, GATE_NOW + ADDR_CHANGE_DEBOUNCE_SECS, new, &mut rng), held, "{what}: a debounced change");
            assert_eq!(g.step(&mut ListingClock::default(), Some(&mark), p, GATE_NOW + 1, new, &mut rng), held, "{what}: a change inside its debounce");
            let pending = NodePublishMark { confirmed: false, chain_seen: false, ..mark.clone() };
            assert_eq!(g.step(&mut ListingClock::default(), Some(&pending), p, GATE_NOW + PRESENCE_CONFIRM_TIMEOUT_SECS, old, &mut rng), held, "{what}: the timeout's retry");
            assert_eq!(hint_rule_holds(Some(&mark), e, &g.hint(e), &g.money, Some(&g.burner(e))), Some(PaidBy::Money), "{what}");
            assert_eq!(g.step(&mut ListingClock::default(), Some(&mark), p, GATE_NOW + 3600, old, &mut rng), ListingStep::Idle, "{what}: nothing due");

            let (next, slot) = (e + 1, g.slot(e + 1));
            let later = GATE_NOW + ERA_SECS;
            for sig in [old, flagged] {
                let mut clock = ListingClock::default();
                assert_eq!(g.step(&mut clock, Some(&mark), block(next, slot - 1), later, sig, &mut rng), ListingStep::Wait(ListingWait::Slot), "{what}, {sig}: the next era's slot");
                assert_eq!(g.step(&mut clock, Some(&mark), block(next, slot), later, sig, &mut rng), ListingStep::Write, "{what}, {sig}: written at it");
            }
            let mut clock = ListingClock::default();
            let first = g.step(&mut clock, Some(&mark), block(next, 5), later, new, &mut rng);
            let j = clock.change.as_ref().map(|c| u64::from(c.jitter)).unwrap();
            assert_eq!(first, if j == 0 { ListingStep::Write } else { ListingStep::Wait(ListingWait::Change) }, "{what}: a changed set");
            assert_eq!(g.step(&mut clock, Some(&mark), block(next, 5 + j), later, new, &mut rng), ListingStep::Write, "{what}: after its jitter");
        }
    }

    /// The hint rule is keyed on the era, the hint and the payer, never the
    /// node id (stage 4 design §8.3): a listing of this
    /// era under this hint that another node id wrote (the node key replaced,
    /// the contact key kept) holds the era's first write if another payer
    /// paid for it, and does not if this wallet's own listing burner did. One
    /// under another hint (the contact key replaced) holds nothing.
    #[test]
    fn the_hint_rule_holds_by_the_era_the_hint_and_the_payer_never_by_the_node_id() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (peak, sig) = (block(e, 5), "198.51.100.7:4444/0");
        let swapped = Payer::of(&SecretKey::from_seed(&[63u8; 32])).hex();
        let another = |payer: Option<String>| NodePublishMark { node_id: Some("old-node".into()), ..g.mark(e, sig, GATE_NOW - 60, payer) };
        let mut rng = seeded(6);
        for (what, payer, step) in [
            ("an older node's mark, naming no payer", None, ListingStep::HeldByHint(PaidBy::Money)),
            ("the SSF wallet's", Some(g.money.clone()), ListingStep::HeldByHint(PaidBy::Money)),
            ("another wallet's", Some(swapped), ListingStep::HeldByHint(PaidBy::Other)),
            ("this wallet's own listing burner's", Some(g.burner(e)), ListingStep::Write),
        ] {
            assert_eq!(g.step(&mut ListingClock::default(), Some(&another(payer)), peak, GATE_NOW, sig, &mut rng), step, "another node id, {what}");
        }
        let replaced = NodePublishMark { hint: "another contact key's hint".into(), ..another(None) };
        assert_eq!(g.step(&mut ListingClock::default(), Some(&replaced), peak, GATE_NOW, sig, &mut rng), ListingStep::Write, "under another hint: at once");
    }

    /// The listing's step keeps the rewrite budget, the confirmation timeout
    /// and the voided-write rules: a changed set with the era's budget spent is
    /// nothing to write, and forgets the change clock; a pending listing
    /// whose spend the lease holds waits for the chain; a voided write of
    /// this era is written again at once if this era's listing burner paid
    /// for it, and held if the SSF wallet did. Before the slot, a change
    /// still inside its debounce gives way to the slot when the slot comes
    /// first.
    #[test]
    fn the_burner_listing_step_keeps_the_budget_the_held_spend_and_the_voided_retry_and_the_slot_can_come_before_a_change() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let (old, new) = ("198.51.100.7:4444/0", "203.0.113.9:4444/0");
        let p = block(e, 3000);
        let mut rng = seeded(7);
        let spent = NodePublishMark { writes: 1 + MAX_NODE_WRITES_PER_ERA, ..g.mark(e, old, GATE_NOW, Some(g.burner(e))) };
        let mut clock = ListingClock { change: Some(ChangeSeen { era: e, sig: new.into(), due_peak: p, jitter: 3 }), ..ListingClock::default() };
        assert_eq!(g.step(&mut clock, Some(&spent), p + 10, GATE_NOW + 3600, new, &mut rng), ListingStep::Idle, "the budget spent");
        assert!(clock.change.is_none(), "…and the change clock forgotten");

        let pending = NodePublishMark { confirmed: false, chain_seen: false, spend: Some(4), ..g.mark(e, old, GATE_NOW, Some(g.burner(e))) };
        let late = GATE_NOW + 2 * PRESENCE_CONFIRM_TIMEOUT_SECS;
        assert_eq!(g.tick(&mut ListingClock::default(), Some(&pending), (p, late, old, true), &mut rng), ListingStep::Idle, "the lease holds its spend");
        assert_eq!(g.tick(&mut ListingClock::default(), Some(&pending), (p, late, old, false), &mut rng), ListingStep::Write, "…and once it no longer does, a retry");

        let voided = g.mark(e, old, GATE_NOW, Some(g.burner(e))).voided();
        assert_eq!(g.step(&mut ListingClock::default(), Some(&voided), p, GATE_NOW + 60, old, &mut rng), ListingStep::Write, "voided, this era's burner's");
        let voided_money = g.mark(e, old, GATE_NOW, Some(g.money.clone())).voided();
        assert_eq!(g.step(&mut ListingClock::default(), Some(&voided_money), p, GATE_NOW + 60, old, &mut rng), ListingStep::HeldByHint(PaidBy::Money), "voided, the SSF wallet's");

        let slot = g.slot(e);
        let recent = g.mark(e - 1, old, GATE_NOW - 60, Some(g.burner(e - 1)));
        let mut clock = ListingClock::default();
        assert_eq!(g.step(&mut clock, Some(&recent), block(e, slot - 1), GATE_NOW, new, &mut rng), ListingStep::Wait(ListingWait::Change), "a change inside its debounce");
        assert!(clock.change.is_none(), "no jitter is drawn inside the debounce");
        assert_eq!(g.step(&mut clock, Some(&recent), block(e, slot), GATE_NOW + 60, new, &mut rng), ListingStep::Write, "the slot comes first");
        assert!(clock.change.is_none(), "…and still none drawn");
    }

    /// The era's listing burner's payer text is derived once an era and
    /// served from the clock after that (stage 4 design §3.2), and derived
    /// again for a new era or a new hint. The step compares the mark's payer
    /// with this era's text: a clock that had derived last era's would hold
    /// this era's own burner's listing.
    #[test]
    fn the_listing_clock_derives_each_editions_listing_burner_once_and_again_for_the_next() {
        let g = Gates::new();
        let e = g.era_with_slots(8, 100);
        let mut clock = ListingClock::default();
        assert_eq!(clock.burner_payer(&g.root, &g.ck, e, &g.hint(e)), g.burner(e));
        clock.burner.as_mut().unwrap().payer = "kept".into();
        assert_eq!(clock.burner_payer(&g.root, &g.ck, e, &g.hint(e)), "kept", "served from the clock for the era");
        assert_eq!(clock.burner_payer(&g.root, &g.ck, e + 1, &g.hint(e + 1)), g.burner(e + 1), "derived again for the next era");
        assert_ne!(g.burner(e), g.burner(e + 1));
        let ck = [64u8; 32];
        let other_hint = hex::encode(chia_lane::derive_ck_hint(T11, &ck, e + 1));
        assert_eq!(clock.burner_payer(&g.root, &ck, e + 1, &other_hint), Payer::of_burner(&g.root.presence(&ck, e + 1)).hex(), "derived again for a new hint");

        let sig = "198.51.100.7:4444/0";
        let mut clock = ListingClock::default();
        let mut rng = seeded(8);
        g.step(&mut clock, None, block(e - 1, 10), GATE_NOW - ERA_SECS, sig, &mut rng);
        let voided = g.mark(e, sig, GATE_NOW, Some(g.burner(e))).voided();
        assert_eq!(g.step(&mut clock, Some(&voided), block(e, 3000), GATE_NOW, sig, &mut rng), ListingStep::Write, "this era's burner, not last era's");
        let stale = g.mark(e, sig, GATE_NOW, Some(g.burner(e - 1))).voided();
        assert_eq!(g.step(&mut clock, Some(&stale), block(e, 3000), GATE_NOW, sig, &mut rng), ListingStep::HeldByHint(PaidBy::Other), "last era's burner is another key");
    }

    /// Stage 4 design §10's Phone Book sentences for a listing from a
    /// burner key: a dry dish and a busy chain, the first write's wait on
    /// a spend of the SSF wallet's (§8.3), and its turn among the station's
    /// writes (§4.3 T4), each with and without the word
    /// that last era's listing still works. Every other failure reads as its
    /// own text, a lost race and the burner's other waits among them. None of
    /// them sends the page to the Bank, whose cue is "unfunded".
    #[test]
    fn the_listings_failures_say_what_section_10_says() {
        use super::claim_write::BurnerWait;
        use crate::chia_faucet::ClaimToError;
        let dry = "The lobby dish has no mojo ready. Your station tries again every few minutes.";
        let mut said = Vec::new();
        for e in [anyhow::Error::from(BurnerWait::NoCoinReady), ClaimToError::NoCoinReady.into(), anyhow::Error::from(BurnerWait::NoCoinReady).context("presence")] {
            assert_eq!(listing_failure_words(&e, true), format!("{dry} Last week's listing still works."), "{e:#}");
            assert_eq!(listing_failure_words(&e, false), dry, "{e:#}");
            said.extend([listing_failure_words(&e, true), listing_failure_words(&e, false)]);
        }
        let busy = "The chain is busy. Your listing waits for room.";
        let slow = "The chain is slow right now and takes no new writes. Your listing waits for its next block.";
        let refused = |why: &str| anyhow::Error::from(PushError::Rejected(why.into())).context("presence");
        for (e, sentence) in [(refused(FULL), busy), (refused("a: INVALID_FEE_LOW_FEE"), busy), (refused(SYNCING), slow)] {
            assert_eq!(listing_failure_words(&e, true), format!("{sentence} Waiting costs nothing, and last week's listing still works."), "{e:#}");
            assert_eq!(listing_failure_words(&e, false), format!("{sentence} Waiting costs nothing."), "{e:#}");
            said.extend([listing_failure_words(&e, true), listing_failure_words(&e, false)]);
        }
        // A push the peers refused for the write itself: their reasons, each
        // once, and none of their addresses.
        for (why, names) in [("a: DOUBLE_SPEND", "DOUBLE_SPEND"), ("a: DOUBLE_SPEND; b: DOUBLE_SPEND", "DOUBLE_SPEND"), (LOST_AND_FULL, "DOUBLE_SPEND; INVALID_FEE_TOO_CLOSE_TO_ZERO")] {
            let told = format!("The chain refused your listing ({names}). Your station tries again in a few minutes.");
            assert_eq!(listing_failure_words(&refused(why), true), format!("{told} Last week's listing still works."));
            assert_eq!(listing_failure_words(&refused(why), false), told);
            said.extend([listing_failure_words(&refused(why), true), listing_failure_words(&refused(why), false)]);
        }
        let landing = "A spend from the SSF wallet is still on its way. Your listing goes out once it lands.";
        for e in [anyhow::Error::from(BurnerWait::MoneyInFlight), anyhow::Error::from(BurnerWait::MoneyInFlight).context("presence")] {
            assert_eq!(listing_failure_words(&e, true), format!("{landing} Last week's listing still works."), "{e:#}");
            assert_eq!(listing_failure_words(&e, false), landing, "{e:#}");
            said.extend([listing_failure_words(&e, true), listing_failure_words(&e, false)]);
        }
        // T4's wait (§4.3): the station's writes go out some minutes apart.
        let turn = "Your station's Chia writes go out some minutes apart. Your listing goes out in its turn. Waiting costs nothing.";
        for e in [anyhow::Error::from(BurnerWait::Spaced), anyhow::Error::from(BurnerWait::Spaced).context("presence")] {
            assert_eq!(listing_failure_words(&e, true), format!("{turn} Last week's listing still works."), "{e:#}");
            assert_eq!(listing_failure_words(&e, false), turn, "{e:#}");
            said.extend([listing_failure_words(&e, true), listing_failure_words(&e, false)]);
        }
        let others: Vec<anyhow::Error> = vec![
            BurnerWait::Held.into(),
            BurnerWait::PeakUnavailable.into(),
            BurnerWait::FuseBlown { era: 8 }.into(),
            ClaimToError::PeakUnavailable.into(),
        ];
        for e in &others {
            for last_week in [true, false] {
                assert_eq!(listing_failure_words(e, last_week), format!("{e:#}"), "its own text");
            }
        }
        assert_eq!(listing_failure_words(&BurnerWait::Held.into(), false), BurnerWait::Held.to_string());
        for words in &said {
            assert!(!words.to_lowercase().contains("unfunded") && words.chars().count() < 160, "{words}");
        }
    }

    /// Every wait and hold of the listing step has its Phone Book words, and
    /// a write or nothing due has none. A hold names the class of the payer
    /// that holds it, and says the next era's listing goes out from its own
    /// key; none of the words says the next one goes out as the new era
    /// starts, and none names the SSF wallet as the next writer. Every text
    /// is under 160 characters, which the page shows whole, and none sends
    /// it to the Bank.
    #[test]
    fn every_listing_wait_has_its_words_and_a_write_has_none() {
        use ListingStep::*;
        assert_eq!(listing_wait_words(Wait(ListingWait::Slot)), Some(LISTING_SLOT_WORDS));
        assert_eq!(listing_wait_words(Wait(ListingWait::LateStart)), Some(LISTING_LATE_WORDS));
        assert_eq!(listing_wait_words(Wait(ListingWait::Change)), Some(LISTING_CHANGE_WORDS));
        assert_eq!(listing_wait_words(Write), None);
        assert_eq!(listing_wait_words(Idle), None);
        let held = |by| listing_wait_words(HeldByHint(by)).unwrap();
        assert!(held(PaidBy::Money).contains("paid by the SSF wallet"));
        for by in [PaidBy::Other, PaidBy::Burner] {
            assert!(held(by).contains("paid by another key"), "{by:?}");
        }
        let mut all = vec![LISTING_SLOT_WORDS, LISTING_LATE_WORDS, LISTING_CHANGE_WORDS, BURNER_BUDGET_SPENT_WORDS, BURNER_SPEND_LIVE_WORDS];
        all.extend([LISTING_BEHIND_A_KNOCK_WORDS, LISTING_BEHIND_A_KNOCK_STILL_WORDS, LISTING_BEHIND_A_KNOCK_AGAIN_WORDS]);
        for by in [PaidBy::Money, PaidBy::Burner, PaidBy::Other] {
            assert!(held(by).ends_with("the next edition's listing goes out from its own key"), "{by:?}");
            assert!(unlanded_hold_words(by).ends_with("the next edition's goes out from its own key"), "{by:?}");
            all.extend([held(by), unlanded_hold_words(by)]);
        }
        for words in all {
            assert!(words.chars().count() < 160, "{words}");
            assert!(!words.to_lowercase().contains("unfunded"), "{words}");
            assert!(!words.contains("when the new edition starts"), "{words}");
            assert!(!words.contains("the SSF wallet writes"), "{words}");
        }
    }

    /// The Phone Book's readout of the listing arm. A wait's or a hold's
    /// words come before the last error, then the budget's and the held
    /// spend's own words. Last era's listing reads as listed only while the
    /// step waits for its slot or its late start, and a hold on a void
    /// listing of this era reads as not landed.
    #[test]
    fn the_listing_readout_puts_a_wait_before_an_error_and_holds_last_editions_listing_only_while_the_step_waits_its_slot() {
        use ListingStep::*;
        for (step, words, holds) in [
            (Wait(ListingWait::Slot), LISTING_SLOT_WORDS, true),
            (Wait(ListingWait::LateStart), LISTING_LATE_WORDS, true),
            (Wait(ListingWait::Change), LISTING_CHANGE_WORDS, false),
        ] {
            let hold = if holds { ListingHold::LastEra } else { ListingHold::Nothing };
            for void in [false, true] {
                assert_eq!(listing_readout(step, void, Some("push_tx rejected"), true, true), (Some(words.into()), hold), "{step:?} {void}");
                assert_eq!(listing_readout(step, void, None, false, false), (Some(words.into()), hold), "{step:?} {void}");
            }
        }
        for step in [Write, Idle] {
            for void in [false, true] {
                assert_eq!(listing_readout(step, void, Some("push_tx rejected"), true, true), (Some("push_tx rejected".into()), ListingHold::Nothing), "{step:?} {void}");
                assert_eq!(listing_readout(step, void, None, true, true), (Some(BURNER_BUDGET_SPENT_WORDS.into()), ListingHold::Nothing), "{step:?} {void}");
                assert_eq!(listing_readout(step, void, None, false, true), (Some(BURNER_SPEND_LIVE_WORDS.into()), ListingHold::Nothing), "{step:?} {void}");
                assert_eq!(listing_readout(step, void, None, false, false), (None, ListingHold::Nothing), "{step:?} {void}");
            }
        }

        // A hold by the hint rule: its words first. On a void listing of
        // this era they are its own, which claim nothing stays, and the
        // state is held to outdated (§8.3).
        for by in [PaidBy::Money, PaidBy::Other] {
            let held = HeldByHint(by);
            let words = unlanded_hold_words(by);
            assert!(words.contains("did not make it into the book") && !words.contains("stays as it is"), "{words}");
            assert_eq!(words.contains("paid by the SSF wallet"), by == PaidBy::Money, "{words}");
            assert_eq!(listing_readout(held, true, Some("push_tx rejected"), true, true), (Some(words.into()), ListingHold::Unlanded), "{by:?}");
            assert_eq!(listing_readout(held, false, Some("push_tx rejected"), true, true), (listing_wait_words(held).map(str::to_owned), ListingHold::Nothing), "{by:?}");
            assert_eq!(listing_readout(held, false, None, false, false), (listing_wait_words(held).map(str::to_owned), ListingHold::Nothing), "{by:?}");
        }
    }

    /// 📖 The phone book in the top bar: green while this era's listing with
    /// these addresses is confirmed, green outline while it is only sent, grey
    /// once a listing of ours has gone stale, nothing while none is ours.
    #[test]
    fn the_phone_book_readout_follows_the_listing_on_record() {
        use crate::ChiaPresenceState::*;
        let now = 1_791_700_000u64;
        let mark = NodePublishMark {
            era: 5,
            writes: 1,
            addrs_sig: "a".into(),
            last_at: now,
            hint: "h".into(),
            confirmed: true,
            chain_seen: true,
            coin_id: String::new(),
            memo: String::new(),
            confirmed_height: 0,
            settled: false,
            spend: None,
            node_id: Some("n".into()),
            parked: String::new(),
            payer: None,
        };
        assert_eq!(presence_state(None, false, Some(5), "a"), Unlisted, "never written");
        assert_eq!(presence_state(Some(&mark), true, Some(5), "a"), Listed, "this era, these addresses, read back from the chain");
        let pending = NodePublishMark { confirmed: false, chain_seen: false, ..mark.clone() };
        assert_eq!(presence_state(Some(&pending), true, Some(5), "a"), Sent, "pushed, not read back yet");
        let accepted = NodePublishMark { chain_seen: false, ..mark.clone() };
        assert_eq!(presence_state(Some(&accepted), true, Some(5), "a"), Sent, "the peers' acceptance alone (the watcher off) is sent, not listed");
        let accepted_status = presence_status(Some(&accepted), Some("h"), "n", Some(5), "a", 2, None);
        assert_eq!((accepted_status.state, accepted_status.confirmed, accepted_status.current), (Sent, false, true));
        assert_eq!(presence_state(Some(&mark), true, Some(6), "a"), Outdated, "a new era: the listing is last week's");
        assert_eq!(presence_state(Some(&mark), true, Some(5), "b"), Outdated, "the addresses changed");
        assert_eq!(presence_state(Some(&mark), true, None, "a"), Outdated, "no agreed peak to judge the era by");
        assert_eq!(presence_state(Some(&mark), false, Some(5), "a"), Unlisted, "another identity's mark is nobody's listing");

        // The whole readout: the figures the tooltip names, and who the mark belongs to.
        let listed = presence_status(Some(&mark), Some("h"), "n", Some(5), "a", 2, None);
        assert_eq!(
            listed,
            crate::ChiaPresence { state: Listed, era: 5, listed_era: 5, last_at: now, confirmed: true, current: true, public_addrs: 2, error: None, unlanded: false }
        );
        let stale = presence_status(Some(&mark), Some("h6"), "n", Some(6), "a", 2, None);
        assert_eq!(stale.state, Outdated, "a new era brings a new hint, so last era's listing is ours by its signer: the grey book");
        assert_eq!((stale.era, stale.listed_era, stale.current), (6, 5, false));
        let replaced = presence_status(Some(&mark), Some("other-hint"), "n", Some(5), "a", 2, None);
        assert_eq!(replaced.state, Unlisted, "same era, another contact key: that mark sits under a hint nobody looks under");
        let stale = presence_status(Some(&mark), None, "n", None, "", 1, Some("no agreed chain peak yet"));
        assert_eq!(stale.state, Outdated, "without an era (no peak) the signer alone says it is ours");
        assert_eq!((stale.era, stale.listed_era, stale.last_at, stale.confirmed, stale.current), (0, 5, now, true, false));
        assert_eq!(stale.error.as_deref(), Some("no agreed chain peak yet"));
        let other = presence_status(Some(&mark), Some("h"), "other-node", Some(5), "a", 2, Some("chia wallet unfunded"));
        assert_eq!(other.state, Unlisted);
        assert_eq!((other.listed_era, other.last_at, other.confirmed), (0, 0, false), "another identity's figures are not reported as ours");
        assert_eq!(other.error.as_deref(), Some("chia wallet unfunded"));
        let changed = presence_status(Some(&pending), Some("h"), "n", Some(5), "b", 3, None);
        assert_eq!((changed.state, changed.current, changed.confirmed, changed.public_addrs), (Outdated, false, false, 3));
    }

    /// 📖 The words of a listing that is due while a knock the player waits for
    /// goes first fit the state they stand beside. A first listing, and one
    /// whose addresses changed, go out after the knock. One whose write was
    /// lost reads as sent, so it is sent again. And last edition's, which reads
    /// as outdated by then, still works where friends find these addresses in
    /// it: the inbound flag the new edition cleared is no change.
    #[test]
    fn a_listing_behind_a_knock_says_what_becomes_of_it() {
        use crate::ChiaPresenceState::*;
        let mark = NodePublishMark {
            era: 7,
            writes: 1,
            addrs_sig: "a:1/1".into(),
            last_at: 1_791_700_000,
            hint: "h7".into(),
            confirmed: true,
            chain_seen: true,
            node_id: Some("n".into()),
            ..NodePublishMark::default()
        };
        let row = |mark: Option<&NodePublishMark>, era: u64, node_id: &str, sig: &str| {
            let (hint, last_hint) = (format!("h{era}"), format!("h{}", era - 1));
            let words = behind_a_knock_words(mark, era, &hint, &last_hint, node_id, sig);
            (presence_status(mark, Some(&hint), node_id, Some(era), sig, 1, Some(words)).state, words)
        };
        assert_eq!(row(None, 7, "n", "a:1/1"), (Unlisted, LISTING_BEHIND_A_KNOCK_WORDS), "never listed");
        assert_eq!(row(Some(&mark), 7, "another", "a:1/1"), (Unlisted, LISTING_BEHIND_A_KNOCK_WORDS), "another node's mark is no listing of ours");
        assert_eq!(row(Some(&mark), 7, "n", "b:1/1"), (Outdated, LISTING_BEHIND_A_KNOCK_WORDS), "the addresses changed");
        assert_eq!(row(Some(&mark.voided()), 7, "n", "a:1/1"), (Sent, LISTING_BEHIND_A_KNOCK_AGAIN_WORDS), "its write was lost");
        assert_eq!(row(Some(&mark), 8, "n", "a:1/0"), (Outdated, LISTING_BEHIND_A_KNOCK_STILL_WORDS), "last week's is still found");
        assert_eq!(row(Some(&mark), 8, "n", "b:1/0"), (Outdated, LISTING_BEHIND_A_KNOCK_WORDS), "last week's, with addresses that are gone");
        assert_eq!(row(Some(&mark), 9, "n", "a:1/0"), (Outdated, LISTING_BEHIND_A_KNOCK_WORDS), "nobody looks two weeks back");
    }

    /// 📖 Last edition's listing read back from the
    /// chain still reads as listed, with its own figures, while this
    /// edition's waits for its slot or its late start (stage 4 design §4.3):
    /// the inbound flag the new edition cleared is no change. A real change of
    /// addresses, a listing never read back, an older one, another identity's
    /// or no edition to judge by reads as before, and without the hold every
    /// readout is what it was before burner keys, word for word.
    #[test]
    fn last_editions_listing_reads_listed_while_this_editions_waits_for_its_slot_and_outdated_otherwise() {
        use crate::ChiaPresenceState::*;
        let now = 1_791_700_000u64;
        let last = NodePublishMark {
            era: 7,
            writes: 1,
            addrs_sig: "a:1/1".into(),
            last_at: now,
            hint: "h7".into(),
            confirmed: true,
            chain_seen: true,
            node_id: Some("n".into()),
            ..NodePublishMark::default()
        };
        let busy = Some("the chain is busy");
        let held = presence_status_with(Some(&last), Some("h8"), "n", Some(8), "a:1/0", 2, busy, ListingHold::LastEra);
        assert_eq!(
            held,
            crate::ChiaPresence {
                state: Listed,
                era: 8,
                listed_era: 7,
                last_at: now,
                confirmed: true,
                current: true,
                public_addrs: 2,
                error: busy.map(str::to_owned),
                unlanded: false,
            },
            "last edition's listing is the one in force, and the text beside it is carried as given"
        );
        let unheld = presence_status_with(Some(&last), Some("h8"), "n", Some(8), "a:1/0", 2, busy, ListingHold::Nothing);
        assert_eq!((unheld.state, unheld.listed_era, unheld.confirmed, unheld.current), (Outdated, 7, true, false), "no hold: last edition's listing is stale");
        assert_eq!(unheld, presence_status(Some(&last), Some("h8"), "n", Some(8), "a:1/0", 2, busy), "no hold: the readout as it always was");
        assert_eq!(presence_state_with(Some(&last), false, Some(8), "a:1/0", ListingHold::LastEra), Unlisted, "a mark that is not ours is held for nobody");
        assert_eq!(presence_state_with(None, false, Some(8), "a:1/0", ListingHold::LastEra), Unlisted, "nothing on record");

        let accepted = NodePublishMark { chain_seen: false, ..last.clone() };
        let pending = NodePublishMark { confirmed: false, chain_seen: false, ..last.clone() };
        let older = NodePublishMark { era: 6, hint: "h6".into(), ..last.clone() };
        let sent = NodePublishMark { era: 8, hint: "h8".into(), addrs_sig: "a:1/0".into(), confirmed: false, chain_seen: false, ..last.clone() };
        for (mark, node, era, sig, want, why) in [
            (&last, "n", Some(8), "a:1/1", Listed, "the inbound flag already measured again this edition"),
            (&last, "n", Some(8), "b:2/0", Outdated, "a real change of address set"),
            (&last, "n", Some(8), "a:1/2", Outdated, "a flag other than the inbound one changed"),
            (&accepted, "n", Some(8), "a:1/0", Outdated, "accepted by the peers but never read back from the chain"),
            (&pending, "n", Some(8), "a:1/0", Outdated, "never confirmed at all"),
            (&older, "n", Some(8), "a:1/0", Outdated, "two editions old: readers no longer scan it"),
            (&last, "other-node", Some(8), "a:1/0", Unlisted, "another identity's listing"),
            (&last, "n", None, "a:1/0", Outdated, "no agreed peak to judge the edition by"),
            (&last, "n", Some(7), "a:1/1", Listed, "its own edition: listed as always"),
            (&last, "n", Some(7), "a:1/0", Outdated, "its own edition: the hold relaxes no compare of this edition's listing"),
            (&sent, "n", Some(8), "a:1/0", Sent, "this edition's own listing is judged as always"),
        ] {
            let hint = era.map(|e| format!("h{e}"));
            let status = presence_status_with(Some(mark), hint.as_deref(), node, era, sig, 2, None, ListingHold::LastEra);
            assert_eq!(status.state, want, "{why}");
            assert_eq!(status.current, matches!(want, Listed | Sent), "{why}");
            assert_eq!(
                presence_status_with(Some(mark), hint.as_deref(), node, era, sig, 2, None, ListingHold::Nothing),
                presence_status(Some(mark), hint.as_deref(), node, era, sig, 2, None),
                "{why}: no hold, the readout as it always was"
            );
        }
    }

    /// 📖 Stage 4 design §8.3: a void listing of this era that the hint rule
    /// holds reads as outdated, not sent, since no write of the era stands
    /// and none is coming before the next era; its figures are its own.
    /// Without the hold it reads sent, as it always did, and the hold
    /// changes no state but *sent*. A mark an older node saved, which names
    /// no coin but dates its write, is not void.
    #[test]
    fn a_void_listing_held_by_the_hint_rule_reads_outdated_not_sent() {
        use crate::ChiaPresenceState::*;
        let written = NodePublishMark {
            era: 8,
            writes: 1,
            addrs_sig: "a:1/0".into(),
            last_at: 1_791_700_000,
            hint: "h8".into(),
            coin_id: "11".repeat(32),
            spend: Some(3),
            node_id: Some("n".into()),
            payer: Some("the SSF wallet's".into()),
            ..NodePublishMark::default()
        };
        let void = written.voided();
        assert!(void.is_void() && !written.is_void());
        assert!(!NodePublishMark { coin_id: String::new(), spend: None, ..written.clone() }.is_void(), "an older node's mark dates its write");
        let held = presence_status_with(Some(&void), Some("h8"), "n", Some(8), "a:1/0", 2, None, ListingHold::Unlanded);
        assert_eq!((held.state, held.current, held.listed_era, held.confirmed), (Outdated, false, 8, false), "{held:?}");
        assert!(held.unlanded, "the readout says why a listing of this edition with these addresses is outdated");
        let moved = presence_status_with(Some(&void), Some("h8"), "n", Some(8), "b:2/0", 2, None, ListingHold::Unlanded);
        assert_eq!((moved.state, moved.unlanded), (Outdated, false), "the addresses changed too: that is the page's reason, and it is true");
        let unheld = presence_status_with(Some(&void), Some("h8"), "n", Some(8), "a:1/0", 2, None, ListingHold::Nothing);
        assert_eq!((unheld.state, unheld.current, unheld.unlanded), (Sent, true, false), "no hold: sent, as always");
        for hold in [ListingHold::Nothing, ListingHold::LastEra] {
            assert!(!presence_status_with(Some(&written), Some("h8"), "n", Some(8), "a:1/0", 2, None, hold).unlanded, "{hold:?}");
        }
        let theirs = presence_status_with(Some(&void), Some("h8"), "another", Some(8), "a:1/0", 2, None, ListingHold::Unlanded);
        assert_eq!((theirs.state, theirs.unlanded), (Unlisted, false), "not ours: nothing of ours to say did not land");
        assert_eq!(unheld, presence_status(Some(&void), Some("h8"), "n", Some(8), "a:1/0", 2, None));
        let seen = NodePublishMark { confirmed: true, chain_seen: true, ..written.clone() };
        assert_eq!(presence_state_with(Some(&seen), true, Some(8), "a:1/0", ListingHold::Unlanded), Listed, "only sent is changed");
        assert_eq!(presence_state_with(Some(&void), true, Some(8), "b:2/0", ListingHold::Unlanded), Outdated);
        assert_eq!(presence_state_with(Some(&void), false, Some(8), "a:1/0", ListingHold::Unlanded), Unlisted);
    }

    /// 📖 The listing the Phone Book's icon stands on follows the chain's word
    /// as a beacon does: confirmed and judged again until settled, pending
    /// again when its block goes, void and written again when it never landed;
    /// the era's write budget survives a void.
    #[test]
    fn a_listing_is_judged_until_a_lookup_settles_it_and_pending_again_when_its_block_goes() {
        use crate::chia_knock::SETTLED_DEPTH;
        use crate::chia_resolve::WriteStanding::{Confirmed, Dead, Pending};
        let era = 5u64;
        let h0 = 5 * ERA_BLOCKS;
        let now = 1_791_700_000u64;
        let found = |height: u32, seen_at: Option<u32>| Confirmed { height, seen_at };
        let pending = NodePublishMark {
            era,
            writes: 3,
            addrs_sig: "a".into(),
            last_at: now,
            hint: "h".into(),
            confirmed: false,
            chain_seen: false,
            coin_id: "c".into(),
            memo: "m".into(),
            confirmed_height: 0,
            settled: false,
            spend: Some(7),
            node_id: Some("n".into()),
            parked: String::new(),
            payer: None,
        };
        assert!(pending.unsettled_for(era, "n"));
        assert!(!pending.unsettled_for(era, "other") && !pending.unsettled_for(era + 1, "n"));
        assert!(!NodePublishMark { coin_id: String::new(), ..pending.clone() }.unsettled_for(era, "n"), "no coin: nothing to judge");
        // No word from the chain, or a pending write still pending: nothing.
        assert_eq!(presence_step(&pending, None, era, h0 + 50), PresenceStep::Keep);
        assert_eq!(presence_step(&pending, Some((Pending, false)), era, h0 + 50), PresenceStep::Keep);
        assert_eq!(presence_state(Some(&pending), true, Some(era), "a"), crate::ChiaPresenceState::Sent, "pending: a green outline");
        // Confirmed: seen on chain (solid green), the height kept, judged again.
        let PresenceStep::Save(confirmed) = presence_step(&pending, Some((found(h0 + 40, Some(h0 + 50)), false)), era, h0 + 50) else { panic!("confirmed: saved") };
        assert_eq!((confirmed.confirmed, confirmed.chain_seen, confirmed.confirmed_height, confirmed.settled), (true, true, h0 + 40, false));
        assert_eq!(presence_state(Some(&confirmed), true, Some(era), "a"), crate::ChiaPresenceState::Listed);
        assert!(confirmed.unsettled_for(era, "n"), "young: judged again");
        assert!(!node_publish_due(Some(&confirmed), era, "a", now + 3600, "h", "n", false));
        // Found where the mark says, young: nothing yet; deep enough: settled, final.
        assert_eq!(presence_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH - 1)), false)), era, h0 + 40 + SETTLED_DEPTH - 1), PresenceStep::Keep);
        let PresenceStep::Save(settled) = presence_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH)), false)), era, h0 + 40 + SETTLED_DEPTH) else { panic!("settled: saved") };
        assert!(settled.settled && settled.chain_seen && !settled.unsettled_for(era, "n"));
        assert_eq!(presence_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH - 1)), false)), era, h0 + 40 + SETTLED_DEPTH), PresenceStep::Keep, "the peak is deep enough, the peers answering were not");
        assert_eq!(presence_step(&confirmed, Some((found(h0 + 40, None), false)), era, h0 + 100), PresenceStep::Keep, "undated: no depth is proved");
        // Moved by a reorganization: the mark follows, unsettled again.
        let PresenceStep::Save(moved) = presence_step(&confirmed, Some((found(h0 + 42, Some(h0 + 100)), false)), era, h0 + 100) else { panic!("moved: saved") };
        assert_eq!((moved.confirmed_height, moved.settled, moved.chain_seen), (h0 + 42, false, true));
        // The block is gone, by a listing judged past it: pending again — the
        // green goes, the spend may land again, and the clock's retry asks the
        // lease (which refuses while it still holds the spend) …
        let PresenceStep::Save(again) = presence_step(&confirmed, Some((Pending, true)), era, h0 + 100) else { panic!("gone: saved") };
        assert_eq!((again.confirmed, again.chain_seen, again.confirmed_height, again.settled), (false, false, 0, false));
        assert_eq!(presence_state(Some(&again), true, Some(era), "a"), crate::ChiaPresenceState::Sent, "no longer on chain: no longer solid green");
        assert!(again.unsettled_for(era, "n"));
        assert!(node_publish_due(Some(&again), era, "a", now + PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", false), "pending again past the window, spend released: written again on the clock");
        assert!(!node_publish_due(Some(&again), era, "a", now + PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", true), "…but not while the lease still holds the spend: it lands again or dies, and the chain's word decides");
        // The next heartbeats: the watcher's sighting of the write (its
        // issued_at is still the mark's last_at) does not set the green back —
        // at height 0 no later absence could take it down, and the clock's
        // retry would stop with it; the lookup alone confirms, with its height.
        assert!(!mark_confirmed_by(&again, now), "a stale sighting resurrects nothing");
        assert!(!mark_confirmed_by(&pending, now), "nor does a fresh one confirm a coin-backed mark: its lookup does");
        assert_eq!(presence_step(&again, Some((Pending, true)), era, h0 + 101), PresenceStep::Keep, "still absent: still pending");
        assert!(node_publish_due(Some(&again), era, "a", now + PRESENCE_CONFIRM_TIMEOUT_SECS, "h", "n", false), "…and still due on the clock once the lease lets the spend go");
        let PresenceStep::Save(back) = presence_step(&again, Some((found(h0 + 60, Some(h0 + 102)), false)), era, h0 + 102) else { panic!("landed again: saved") };
        assert_eq!((back.chain_seen, back.confirmed_height), (true, h0 + 60), "landed again: green, at the new height");
        // … but a listing judged below the block, or undated, is no such word.
        assert_eq!(presence_step(&confirmed, Some((Pending, false)), era, h0 + 100), PresenceStep::Keep, "peers behind the confirmation: nothing is decided");
        // Dead on the lease's word, or confirmed outside its era: the write is
        // void, the listing due at once, and the era's budget has it back.
        let PresenceStep::Void(why) = presence_step(&again, Some((Dead("the mempool dropped it"), false)), era, h0 + 100) else { panic!("dead: void") };
        assert!(why.contains("the mempool dropped it"), "{why}");
        assert!(matches!(presence_step(&pending, Some((found(h0 - 1, Some(h0 + 100)), false)), era, h0 + 100), PresenceStep::Void(why) if why.contains("outside its era")));
        let void = confirmed.voided();
        assert_eq!((void.era, void.addrs_sig.as_str(), void.hint.as_str()), (era, "a", "h"), "the era and the addresses stay");
        assert_eq!(void.writes, 2, "the era's budget has the write back: it cost nothing");
        assert_eq!(NodePublishMark { writes: 0, ..confirmed.clone() }.voided().writes, 0, "never under nothing");
        assert_eq!((void.last_at, void.confirmed, void.chain_seen, void.coin_id.as_str(), void.confirmed_height, void.settled, void.spend), (0, false, false, "", 0, false, None));
        assert_eq!((confirmed.memo.as_str(), void.memo.as_str()), ("m", ""), "the write's memo digest goes with the write");
        assert!(!void.unsettled_for(era, "n"), "nothing left to judge");
        assert!(node_publish_due(Some(&void), era, "a", now, "h", "n", false), "void: due at once");
        let spent_void = NodePublishMark { writes: 1 + MAX_NODE_WRITES_PER_ERA, ..void.clone() };
        assert!(!node_publish_due(Some(&spent_void), era, "a", now, "h", "n", false), "…unless the era's budget is spent");
        assert_eq!(presence_state(Some(&void), true, Some(era), "a"), crate::ChiaPresenceState::Sent, "void but ours and current: on its way again");
        // Across a restart: the file keeps the coin, the height and the
        // settlement; a mark written before they were kept names no coin and
        // is left to the watcher's read, as before.
        let kept: NodePublishMark = serde_json::from_slice(&serde_json::to_vec(&confirmed).unwrap()).unwrap();
        assert_eq!(kept, confirmed);
        let old: NodePublishMark = serde_json::from_str(r#"{"era":5,"writes":1,"addrs_sig":"a","last_at":1,"hint":"h","confirmed":true,"chain_seen":true,"node_id":"n"}"#).unwrap();
        assert!(old.coin_id.is_empty() && old.memo.is_empty() && old.confirmed_height == 0 && !old.settled && old.spend.is_none());
        assert!(!old.unsettled_for(era, "n"), "no coin to look up: not judged");
        assert!(mark_confirmed_by(&NodePublishMark { chain_seen: false, ..old.clone() }, 1), "…the watcher's read confirms it, as before");
    }

    #[test]
    fn era_guard_holds_the_last_blocks_of_an_era() {
        assert!(!era_guard(0));
        assert!(!era_guard(ERA_BLOCKS - ERA_GUARD_BLOCKS - 1));
        assert!(era_guard(ERA_BLOCKS - ERA_GUARD_BLOCKS));
        assert!(era_guard(ERA_BLOCKS - 1));
        assert!(!era_guard(ERA_BLOCKS));
        assert!(era_guard(3 * ERA_BLOCKS - 1));
    }

    #[test]
    fn a_release_remembers_why_and_the_lease_answers_parked_spent_dropped_or_unknown() {
        let coin = |seed: u8| Bytes32::new([seed; 32]);
        let due = vec![
            DueSpend { spend: 1, coins: vec![coin(1).into(), coin(2).into()], bundle: None, payer: None },
            DueSpend { spend: 2, coins: vec![coin(3).into()], bundle: None, payer: None },
            DueSpend { spend: 3, coins: vec![(coin(4), 50).into()], bundle: None, payer: None },
            DueSpend { spend: 4, coins: vec![coin(5).into()], bundle: None, payer: None },
        ];
        let spent: HashMap<Bytes32, bool> = [(coin(1), true), (coin(2), false), (coin(3), false), (coin(5), false)].into_iter().collect();
        let mempool: HashMap<u64, Option<bool>> = [(2, Some(false)), (4, Some(true))].into_iter().collect();
        // Spend 1 confirmed (one input spent), spend 2 was refused everywhere,
        // spend 3's coin is absent at a height it was known at, spend 4 is live.
        let released = settle(&due, &spent, &mempool, Some(60));
        assert_eq!(released, vec![1, 2, 3]);
        let words = release_words(&due, &released, &spent, &mempool);
        assert_eq!(
            words,
            vec![(coin(1), LeaseWord::Spent), (coin(2), LeaseWord::Spent), (coin(3), LeaseWord::Dropped)],
            "the silent release of spend 3 gets no word"
        );
        let lease = WalletLease::new();
        let bundle = SpendBundle::new(vec![], chia_bls::Signature::default());
        let parking = lease.park_with_bundle([coin(9)], &bundle, money()).unwrap();
        lease.remember(&words);
        assert_eq!(lease.lease_word(&coin(9)), LeaseWord::Parked);
        assert_eq!(lease.lease_word(&coin(1)), LeaseWord::Spent);
        assert_eq!(lease.lease_word(&coin(2)), LeaseWord::Spent, "every coin of a confirmed spend is spent to the lease");
        assert_eq!(lease.lease_word(&coin(3)), LeaseWord::Dropped);
        assert_eq!(lease.lease_word(&coin(4)), LeaseWord::Unknown, "released on silence: unknown");
        assert_eq!(lease.lease_word(&coin(5)), LeaseWord::Unknown, "still due, never parked here: unknown");
        // A coin parked again by a later spend reads as parked over its old word.
        let _again = lease.park_with_bundle([coin(3)], &bundle, money()).unwrap();
        assert_eq!(lease.lease_word(&coin(3)), LeaseWord::Parked);
        lease.unpark(&parking);
        assert_eq!(lease.lease_word(&coin(9)), LeaseWord::Unknown, "handed back by a rejection: no verdict, unknown");
        // The memory is bounded: past the cap it starts afresh.
        let many: Vec<(Bytes32, LeaseWord)> = (0..MAX_RELEASES_REMEMBERED).map(|i| (Bytes32::new([(i % 251) as u8, (i / 251) as u8, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), LeaseWord::Dropped)).collect();
        lease.remember(&many);
        assert_eq!(lease.lease_word(&coin(1)), LeaseWord::Unknown, "the old verdicts went with the reset");
        assert_eq!(lease.lease_word(&many[0].0), LeaseWord::Dropped);
    }

    /// A spend of two coins, one of which another spend took: it is over, and
    /// the other coin is free. It used to be kept settling, read as gone in a
    /// reorganization a tick later, and parked again, without an end.
    #[tokio::test]
    async fn a_spend_that_another_one_overtook_lets_its_other_coins_go_for_good() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let [offered, paying] = [91u8, 92].map(|seed| Coin::new(Bytes32::new([seed; 32]), Bytes32::new([2u8; 32]), 1));
        let (a, b) = (offered.coin_id(), paying.coin_id());
        let listing = |of_a: Option<u32>, of_b: Option<u32>, judged_at: u32| {
            let records = [(offered, of_a), (paying, of_b)]
                .map(|(coin, at)| CoinRecord { coin, confirmed_block_index: 900, spent: at.is_some(), spent_block_index: at.unwrap_or(0) })
                .to_vec();
            Scripted::new(vec![CoinListing { records, truncated: false, next_cursor: None, judged_at: Some(judged_at) }])
        };
        let bundle = SpendBundle::new(vec![], Signature::default());
        let later = Instant::now() + RECONCILE_GRACE + Duration::from_secs(1);
        let parked = || {
            let lease = WalletLease::new();
            lease.park_with_bundle([(a, 900), (b, 900)], &bundle, money()).unwrap();
            lease
        };
        let lease = parked();
        for tick in 1..=3 {
            lease.reconcile_at(crate::chia_network::ChiaNet::Testnet11, &listing(Some(1000), None, 1000 + tick), later).await;
            assert!(!lease.is_taken(&a) && !lease.is_taken(&b), "tick {tick}");
            assert_eq!((lease.lease_word(&a), lease.lease_word(&b)), (LeaseWord::Spent, LeaseWord::Dropped), "tick {tick}");
        }
        // Judged below the block that took the one, a listing says nothing of
        // the other: the next one does.
        let lease = parked();
        lease.reconcile_at(crate::chia_network::ChiaNet::Testnet11, &listing(Some(1000), None, 999), later).await;
        assert!(lease.is_taken(&b));
        for judged_at in [1001, 1002, 1003] {
            lease.reconcile_at(crate::chia_network::ChiaNet::Testnet11, &listing(Some(1000), None, judged_at), later + RECONCILE_GRACE * judged_at).await;
        }
        assert!(!lease.is_taken(&b));
        // Our own landed: both are spent, and kept until that is settled.
        let lease = parked();
        lease.reconcile_at(crate::chia_network::ChiaNet::Testnet11, &listing(Some(1000), Some(1000), 1001), later).await;
        assert!(lease.is_settling(&a) && lease.is_settling(&b));
    }

    #[test]
    fn a_pending_beacon_mark_holds_until_the_chain_settles_it() {
        assert!(beacon_due(None, 5, "n"), "never written: due");
        let pending = BeaconMark { era: 5, last_at: 1, hint: "h".into(), node_id: Some("n".into()), coin_id: "c".into(), memo: "m".into(), confirmed: false, confirmed_height: 0, settled: false, spend: None, parked: String::new(), payer: None };
        assert!(!beacon_due(Some(&pending), 5, "n"), "pending: the chain's word settles it, not a second write");
        let confirmed = BeaconMark { confirmed: true, ..pending.clone() };
        assert!(!beacon_due(Some(&confirmed), 5, "n"));
        assert!(beacon_due(Some(&confirmed), 6, "n"), "a new era");
        assert!(beacon_due(Some(&confirmed), 5, "other"), "another identity's mark");
        // A mark file from before the fields reads as pending with no coin to judge.
        let legacy: BeaconMark = serde_json::from_str(r#"{"era":5,"last_at":1,"hint":"h","node_id":"n"}"#).unwrap();
        assert!(!legacy.confirmed);
        assert!(legacy.coin_id.is_empty());
        assert!(legacy.memo.is_empty(), "no memo digest: judged by its hint alone");
        let round: BeaconMark = serde_json::from_slice(&serde_json::to_vec(&pending).unwrap()).unwrap();
        assert_eq!(round, pending);
    }

    #[test]
    fn a_beacon_is_judged_until_a_lookup_settles_it_and_pending_again_when_its_block_goes() {
        // #272 review round 9: a mark final at its first inclusion left the
        // node without a beacon for the rest of the era when a shallow
        // reorganization dropped that block. The mark now follows the chain's
        // word as a knock does, keeps what it learned across a restart, and
        // frees the era for a replacement only on the word that the spend is
        // dead.
        use crate::chia_knock::SETTLED_DEPTH;
        use crate::chia_resolve::WriteStanding::{Confirmed, Dead, Pending};
        let era = 5u64;
        let h0 = 5 * ERA_BLOCKS;
        let found = |height: u32, seen_at: Option<u32>| Confirmed { height, seen_at };
        let pending = BeaconMark { era, last_at: 1, hint: "h".into(), node_id: Some("n".into()), coin_id: "c".into(), memo: "m".into(), confirmed: false, confirmed_height: 0, settled: false, spend: None, parked: String::new(), payer: None };
        assert!(pending.unsettled_for(era, "n"));
        assert!(!pending.unsettled_for(era, "other") && !pending.unsettled_for(era + 1, "n"));
        assert!(!BeaconMark { coin_id: String::new(), ..pending.clone() }.unsettled_for(era, "n"), "no coin: nothing to judge");
        // No word from the chain, or a pending write still pending: nothing.
        assert_eq!(beacon_step(&pending, None, era, h0 + 50), BeaconStep::Keep);
        assert_eq!(beacon_step(&pending, Some((Pending, false)), era, h0 + 50), BeaconStep::Keep);
        // Confirmed: the height is kept, the mark judged again.
        let BeaconStep::Save(confirmed) = beacon_step(&pending, Some((found(h0 + 40, Some(h0 + 50)), false)), era, h0 + 50) else { panic!("confirmed: saved") };
        assert_eq!((confirmed.confirmed, confirmed.confirmed_height, confirmed.settled), (true, h0 + 40, false));
        assert!(confirmed.unsettled_for(era, "n"), "young: judged again");
        assert!(!beacon_due(Some(&confirmed), era, "n"));
        // Found where the mark says, young: nothing yet; deep enough: settled, final.
        assert_eq!(beacon_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH - 1)), false)), era, h0 + 40 + SETTLED_DEPTH - 1), BeaconStep::Keep);
        let BeaconStep::Save(settled) = beacon_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH)), false)), era, h0 + 40 + SETTLED_DEPTH) else { panic!("settled: saved") };
        assert!(settled.settled && !settled.unsettled_for(era, "n"));
        // Round 10: the lookup's word reaches only as deep as the peers that
        // gave it stood; the agreed peak alone proves nothing of the coin.
        assert_eq!(beacon_step(&confirmed, Some((found(h0 + 40, Some(h0 + 40 + SETTLED_DEPTH - 1)), false)), era, h0 + 40 + SETTLED_DEPTH), BeaconStep::Keep, "the peak is deep enough, the peers answering are not");
        assert_eq!(beacon_step(&confirmed, Some((found(h0 + 40, None), false)), era, h0 + 100), BeaconStep::Keep, "undated: no depth is proved");
        // Moved by a reorganization: the mark follows, unsettled again.
        let BeaconStep::Save(moved) = beacon_step(&confirmed, Some((found(h0 + 42, Some(h0 + 100)), false)), era, h0 + 100) else { panic!("moved: saved") };
        assert_eq!((moved.confirmed_height, moved.settled), (h0 + 42, false));
        // The block is gone, by a listing judged past it: pending again — no
        // replacement is written, the spend may land again …
        let BeaconStep::Save(again) = beacon_step(&confirmed, Some((Pending, true)), era, h0 + 100) else { panic!("gone: saved") };
        assert_eq!((again.confirmed, again.confirmed_height, again.settled), (false, 0, false));
        assert!(!beacon_due(Some(&again), era, "n"), "pending again: the era is not free for a replacement");
        assert!(again.unsettled_for(era, "n"));
        // … but a listing judged below the block, or undated, is no such word.
        assert_eq!(beacon_step(&confirmed, Some((Pending, false)), era, h0 + 100), BeaconStep::Keep, "peers behind the confirmation: nothing is decided");
        // Dead on the lease's word, or confirmed outside its era: the mark
        // goes and the beacon is due again.
        assert!(matches!(beacon_step(&again, Some((Dead("the mempool dropped it"), false)), era, h0 + 100), BeaconStep::Forget(why) if why.contains("the mempool dropped it")));
        assert!(matches!(beacon_step(&pending, Some((found(h0 - 1, Some(h0 + 100)), false)), era, h0 + 100), BeaconStep::Forget(why) if why.contains("outside its era")));
        // Across a restart: the file keeps the height and the settlement, and a
        // mark written before they were kept (round 1's shape) is judged again.
        let kept: BeaconMark = serde_json::from_slice(&serde_json::to_vec(&confirmed).unwrap()).unwrap();
        assert_eq!(kept, confirmed);
        assert!(kept.unsettled_for(era, "n"));
        let old: BeaconMark = serde_json::from_str(r#"{"era":5,"last_at":1,"hint":"h","node_id":"n","coin_id":"c","confirmed":true}"#).unwrap();
        assert!(old.confirmed && old.confirmed_height == 0 && !old.settled && old.unsettled_for(era, "n"), "final at its first inclusion no more: judged again");
        let BeaconStep::Save(learned) = beacon_step(&old, Some((found(h0 + 40, Some(h0 + 50)), false)), era, h0 + 50) else { panic!("the height is learned") };
        assert_eq!(learned.confirmed_height, h0 + 40);
        assert_eq!(beacon_step(&old, Some((Pending, false)), era, h0 + 50), BeaconStep::Keep, "with no height kept, no listing can say its block is gone");
    }

    #[test]
    fn a_stale_peak_stays_inside_the_era_guard() {
        // The publisher trusts a cached peak this old at most, the agreed read
        // behind it an announcement at most PEAK_FRESH_AGREED old, and that
        // peak is the lower of an agreed pair's, up to MAX_PEAK_LAG behind the
        // higher: those seconds of blocks and that lag together still leave
        // end-of-era guard blocks to spare. Peers at ERA-9 and ERA-3 give an
        // agreed height of ERA-9, inside the guard.
        let secs_per_block = ERA_SECS / u64::from(ERA_BLOCKS);
        let age_secs = crate::chia_resolve::PEAK_MAX_AGE_SECS + crate::chia_peer_lane::PEAK_FRESH_AGREED.as_secs();
        let cache_blocks = u32::try_from(age_secs.div_ceil(secs_per_block)).unwrap();
        let lag = crate::chia_peer_lane::MAX_PEAK_LAG;
        assert!(ERA_GUARD_BLOCKS > cache_blocks + lag, "{ERA_GUARD_BLOCKS} blocks against {cache_blocks} of cache age and {lag} of lag");
        assert!(era_guard(ERA_BLOCKS - 9), "an agreed height six behind a peer at ERA-3 is held");
    }

    #[test]
    fn public_addr_entries_keep_public_sorted_flagged_and_capped() {
        let now = 1_791_700_000u64;
        let peak = 10 * ERA_BLOCKS + 5;
        let mut inbound = InboundVerified::default();
        inbound.note(false, peak, now);
        // Real global unicast addresses: the public-address judge drops the
        // documentation ranges (TEST-NET, 2001:db8::/32) along with LAN ones.
        let live: Vec<String> = vec![
            "192.168.1.5:4444".into(),
            "8.8.8.8:4444".into(),
            "[fe80::1]:4444".into(),
            "[2001:4860:4860::8888]:4445".into(),
            "8.8.8.8:4444".into(),
            "203.0.113.9:4444".into(),
        ];
        let entries = public_addr_entries(&live, &inbound, peak, now);
        assert_eq!(entries.len(), 2, "LAN, link-local, TEST-NET and the duplicate are gone");
        assert!(entries[0].addr.is_ipv6(), "IPv6 first");
        assert_eq!(entries[0].flags, 0, "IPv6 never accepted an unsolicited inbound");
        assert_eq!(entries[1].flags, chia_lane::FLAG_INBOUND_VERIFIED, "IPv4 did, this era");
        let sig_a = addrs_signature(&entries);
        let later = public_addr_entries(&live, &inbound, 11 * ERA_BLOCKS, now);
        assert_ne!(addrs_signature(&later), sig_a, "a flag going stale in the next era is an address change");
        let many: Vec<String> = (0..12).map(|i| format!("1.1.1.{i}:1")).collect();
        assert_eq!(public_addr_entries(&many, &inbound, peak, now).len(), chia_lane::MAX_V2_ADDRS);
        // Duplicates never cost a slot: nine distinct addresses listed behind
        // eight copies of the first still fill all eight slots, all distinct.
        let mut padded: Vec<String> = vec!["1.1.1.0:1".to_string(); 8];
        padded.extend((0..9).map(|i| format!("1.1.1.{i}:1")));
        let filled = public_addr_entries(&padded, &inbound, peak, now);
        assert_eq!(filled.len(), chia_lane::MAX_V2_ADDRS);
        let distinct: std::collections::HashSet<_> = filled.iter().map(|e| e.addr).collect();
        assert_eq!(distinct.len(), chia_lane::MAX_V2_ADDRS, "canonicalized before the cap");
        assert_eq!(public_addr_entries(&["10.0.0.1:1".to_string()], &inbound, peak, now), vec![]);
    }

    #[test]
    fn wallet_lease_parks_spent_coins_until_the_chain_or_mempool_settles_them() {
        let lease = WalletLease::new();
        let a = Bytes32::new([1u8; 32]);
        let b = Bytes32::new([2u8; 32]);
        let t0 = Instant::now();
        assert!(!lease.is_pending(&a));
        let parking = lease.park_at([a], t0).unwrap();
        assert!(lease.is_pending(&a));
        assert!(!lease.is_pending(&b));
        // No timer releases it, however long the spend waits in the mempool:
        // only the chain/mempool verdict does (release).
        assert!(lease.due_at(t0 + Duration::from_secs(5)).is_empty(), "inside the grace: not asked yet");
        assert_eq!(lease.due_at(t0 + RECONCILE_GRACE), vec![DueSpend { spend: parking.spend, coins: vec![a.into()], bundle: None, payer: None }]);
        lease.release(&[parking.spend]);
        assert!(!lease.is_pending(&a));
        lease.park_at([b], t0).unwrap();
        assert!(lease.is_pending(&b), "no eviction on elapsed time: parked until a verdict");
    }

    #[test]
    fn a_stale_verdict_cannot_release_a_coin_parked_again_since() {
        let lease = WalletLease::new();
        let a = Bytes32::new([1u8; 32]);
        let t0 = Instant::now();
        let first = lease.park_at([a], t0).unwrap();
        // A verdict formed for the first parking…
        let verdict: Vec<u64> = lease.due_at(t0 + RECONCILE_GRACE).iter().map(|d| d.spend).collect();
        assert_eq!(verdict, vec![first.spend]);
        // …while a writer saw the coin released and spent it again.
        lease.release(&[first.spend]);
        let second = lease.park_at([a], t0 + Duration::from_secs(30)).unwrap();
        // The stale verdict lands: the fresh marker stays.
        lease.release(&verdict);
        assert!(lease.is_pending(&a));
        // The verdict formed for the new parking does release it.
        let later: Vec<u64> = lease.due_at(t0 + Duration::from_secs(60)).iter().map(|d| d.spend).collect();
        assert_eq!(later, vec![second.spend]);
        lease.release(&later);
        assert!(!lease.is_pending(&a));
    }

    #[test]
    fn inputs_are_parked_before_dispatch_and_only_an_explicit_rejection_frees_them() {
        let lease = WalletLease::new();
        let a = Bytes32::new([7u8; 32]);
        let b = Bytes32::new([8u8; 32]);
        let t0 = Instant::now();
        // Parked the moment the writer commits to the spend, before any push.
        let parking = lease.park_at([a, b], t0).unwrap();
        assert!(lease.is_pending(&a) && lease.is_pending(&b));
        // A transport error leaves the parking alone (push_parked calls nothing):
        // both coins stay parked and come due for reconciliation after the grace,
        // as ONE spend.
        let due = lease.due_at(t0 + RECONCILE_GRACE);
        assert_eq!(due, vec![DueSpend { spend: parking.spend, coins: vec![a.into(), b.into()], bundle: None, payer: None }]);
        // An explicit rejection hands exactly this parking back.
        lease.unpark(&parking);
        assert!(!lease.is_pending(&a) && !lease.is_pending(&b));
        // …but never a NEWER parking of the same coin: a later writer's spend of
        // a coin the chain rejected the first time keeps its marker.
        let first = lease.park_at([a], t0).unwrap();
        lease.unpark(&first);
        let _second = lease.park_at([a], t0 + Duration::from_secs(1)).unwrap();
        lease.unpark(&first); // stale: the first spend's rejection, arriving late
        assert!(lease.is_pending(&a));
    }

    #[tokio::test]
    async fn an_unanswered_push_is_not_a_rejection_and_keeps_its_inputs_parked() {
        // The chain never answers (the test chain says so, as unreachable peers or
        // a timeout would): the outcome is INDETERMINATE, not a refusal.
        let client = crate::chia_chain::testing::Unanswering;
        let coin = Bytes32::new([42u8; 32]);
        let bundle = SpendBundle::new(vec![], chia_bls::Signature::default());
        let outcome = tokio::time::timeout(Duration::from_secs(20), push_parked(&client, money(), bundle, [coin]))
            .await
            .expect("the test chain answers at once");
        assert!(matches!(outcome, Err(PushError::Unanswered(_))), "{outcome:?}");
        // The coin stays parked for reconciliation to settle, and the error says
        // so: it is what a caller passes on when it cannot tell its user that
        // nothing happened (#245 review, round 14).
        assert!(WALLET_LEASE.is_pending(&coin));
        let text = outcome.unwrap_err().to_string();
        assert!(text.contains("unanswered") && text.contains("stay parked"), "{text}");
    }

    #[test]
    fn a_parking_and_its_bundle_land_in_one_write() {
        let path = std::env::temp_dir().join(format!("ssf-lease-one-write-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let ours = Bytes32::new([5u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let parking = lease.park_with_bundle([ours], &bundle, money()).unwrap();
        let file: LeaseFile = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(file.parked.len(), 1, "the coin is parked");
        assert_eq!(file.bundles.len(), 1, "and its bundle is in the same file, from the same write");
        assert_eq!(file.bundles[0].spend, parking.spend);
        // Restored after a crash, the spend still carries the bundle to ask the peers with.
        let again = WalletLease::new();
        again.restore(&path, money());
        let due = again.due_at(Instant::now() + RECONCILE_GRACE + Duration::from_secs(1));
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].bundle.as_ref().map(|b| b.name()), Some(bundle.name()));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn settle_releases_confirmed_and_dropped_spends_and_keeps_the_waiting_ones() {
        let id = |n: u8| Bytes32::new([n; 32]);
        // Every coin was seen confirmed at height 90 when selected, except
        // spend 8's, parked by an older node that recorded no height.
        let spend = |n: u64, coins: &[Bytes32]| DueSpend {
            spend: n,
            coins: coins.iter().map(|c| ParkedInput { coin_id: *c, seen_at: Some(90) }).collect(),
            bundle: Some(SpendBundle::new(vec![], Signature::default())),
            payer: None,
        };
        // 1 confirmed (its input spent); 2 dropped (unspent, gone from the
        // mempool); 3 waiting (unspent, in the mempool); 4 unknown (unspent,
        // mempool not asked); 5 never existed (not listed); 6 a three-input
        // GIVE, all unspent and dropped; 7 one input unspent, one not listed;
        // 8 not listed, its height unknown.
        let mut due = vec![
            spend(1, &[id(1)]),
            spend(2, &[id(2)]),
            spend(3, &[id(3)]),
            spend(4, &[id(4)]),
            spend(5, &[id(5)]),
            spend(6, &[id(6), id(7), id(8)]),
            spend(7, &[id(9), id(10)]),
        ];
        let mut unknown_height = spend(8, &[id(11)]);
        unknown_height.coins[0].seen_at = None;
        due.push(unknown_height);
        let spent_on_chain: HashMap<Bytes32, bool> = [
            (id(1), true), (id(2), false), (id(3), false), (id(4), false),
            (id(6), false), (id(7), false), (id(8), false), (id(9), false),
        ]
        .into_iter()
        .collect();
        // One probe per spend whose inputs are all unspent, with its bundle;
        // the three-input spend is ONE question, not three.
        let probes = mempool_probes(&due, &spent_on_chain, 0);
        assert_eq!(probes.iter().map(|(n, _)| *n).collect::<Vec<u64>>(), vec![2, 3, 4, 6]);
        // A spend whose bundle the lease never kept is not asked about.
        let mut bare = due.clone();
        bare[1].bundle = None;
        assert_eq!(mempool_probes(&bare, &spent_on_chain, 0).iter().map(|(n, _)| *n).collect::<Vec<u64>>(), vec![3, 4, 6]);
        let in_mempool: HashMap<u64, Option<bool>> =
            [(2, Some(false)), (3, Some(true)), (4, None), (6, Some(false))].into_iter().collect();
        // A complete listing judged at 100, above where the missing coins were
        // seen confirmed: they are gone (5, 7). The coin of unknown height (8)
        // is never freed on silence alone.
        let mut released = settle(&due, &spent_on_chain, &in_mempool, Some(100));
        released.sort();
        assert_eq!(released, vec![1, 2, 5, 6, 7]);
        // A listing cut short says nothing about the coins it left out: a spend
        // with one of them stays.
        let mut released = settle(&due, &spent_on_chain, &in_mempool, None);
        released.sort();
        assert_eq!(released, vec![1, 2, 6]);
        // Complete, but judged below the height the coins were seen confirmed
        // at: a pair of peers still syncing knows nothing of them, so nothing
        // missing is freed. Judged exactly there, it is.
        let mut released = settle(&due, &spent_on_chain, &in_mempool, Some(80));
        released.sort();
        assert_eq!(released, vec![1, 2, 6]);
        let mut released = settle(&due, &spent_on_chain, &in_mempool, Some(90));
        released.sort();
        assert_eq!(released, vec![1, 2, 5, 6, 7]);
        // The probes are bounded per pass, and the window rotates: a pass opens
        // after the last spend the previous one asked about and wraps around, so
        // with more spends waiting than one pass covers, none is starved.
        let many: Vec<DueSpend> = (20..30u64).map(|n| spend(n, &[id(n as u8)])).collect();
        let all_unspent: HashMap<Bytes32, bool> = (20..30u8).map(|n| (id(n), false)).collect();
        let ids = |probes: Vec<(u64, SpendBundle)>| probes.into_iter().map(|(n, _)| n).collect::<Vec<u64>>();
        let first = ids(mempool_probes(&many, &all_unspent, 0));
        assert_eq!(first, (20..28).collect::<Vec<u64>>());
        let second = ids(mempool_probes(&many, &all_unspent, 27));
        assert_eq!(second, vec![28, 29, 20, 21, 22, 23, 24, 25]);
        assert_eq!(ids(mempool_probes(&many, &all_unspent, 29))[0], 20, "past the last: wraps to the oldest");
        // A spend that needs no probe is skipped by the rotation as well.
        let mut one_spent = all_unspent.clone();
        one_spent.insert(id(28), true);
        assert_eq!(ids(mempool_probes(&many, &one_spent, 27)), vec![29, 20, 21, 22, 23, 24, 25, 26]);
    }

    #[test]
    fn a_landing_gift_reads_as_pending_while_its_faucet_coin_is_parked() {
        let lease = WalletLease::new();
        let faucet_coin = Bytes32::new([9u8; 32]);
        let t0 = Instant::now();
        assert!(!lease.incoming_pending());
        let claim = lease.park_at([faucet_coin], t0).unwrap();
        lease.mark_incoming(faucet_coin).unwrap();
        // A second TAKE sees it landing, however long the claim waits…
        assert!(lease.incoming_pending());
        // …until the chain or the mempool settles the claim (confirmed: the gift
        // is in the wallet; dropped: the wallet is still empty and may ask again).
        lease.release(&[claim.spend]);
        assert!(!lease.incoming_pending());
    }

    /// 🔒 The lease file holds whole signed bundles and the addresses that
    /// paid for them (docs/TDD/ChiaLanePrivacy.md §9): it is written
    /// owner-only, its temporary too, and a file an older build left to the
    /// umask is tightened when it is restored. One the lease then seals is
    /// tightened as well, since nothing writes over it, and is otherwise
    /// left as it was for recovery. Unix only, where the mode is the rule.
    #[cfg(unix)]
    #[test]
    fn the_lease_file_is_owner_only_and_tightened_when_restored() {
        use std::os::unix::fs::PermissionsExt;
        let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        let broaden = |p: &std::path::Path| std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o644)).unwrap();
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-mode-{}", rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let first = WalletLease::new();
        first.restore(&path, money());
        first.park([Bytes32::new([5u8; 32])]).unwrap();
        assert_eq!(mode(&path), 0o600, "written owner-only");
        assert!(!dir.join("wallet_lease.json.tmp").exists(), "through a temporary that became the file");
        // An older build's file, and a later change's rewrite of it.
        broaden(&path);
        first.park([Bytes32::new([6u8; 32])]).unwrap();
        assert_eq!(mode(&path), 0o600, "a broader file is replaced by an owner-only one");
        // An older build's file, met at a restart.
        broaden(&path);
        let second = WalletLease::new();
        second.restore(&path, money());
        assert!(second.is_pending(&Bytes32::new([5u8; 32])) && second.ensure_open().is_ok());
        assert_eq!(mode(&path), 0o600, "tightened as it is restored");
        // A file the lease cannot read seals it, and is never written over.
        std::fs::write(&path, b"{not json").unwrap();
        broaden(&path);
        let sealed = WalletLease::new();
        sealed.restore(&path, money());
        assert!(sealed.ensure_open().is_err());
        assert_eq!(mode(&path), 0o600, "a file that seals the lease is tightened too");
        assert_eq!(std::fs::read(&path).unwrap(), b"{not json", "and left as it was for recovery");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_parking_outlives_a_restart() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let ours = Bytes32::new([5u8; 32]);
        let faucet_coin = Bytes32::new([6u8; 32]);
        // First run: nothing on disk yet; a give and a claim park their coins.
        let first = WalletLease::new();
        first.restore(&path, money());
        assert!(!path.exists() && first.ensure_open().is_ok());
        let on_disk = || std::fs::read_to_string(&path).unwrap();
        let give = first.park([ours]).unwrap();
        assert!(on_disk().contains(&hex::encode(ours)));
        // Every later change replaces the file, not only the first write.
        first.park([faucet_coin]).unwrap();
        first.mark_incoming(faucet_coin).unwrap();
        let disk = on_disk();
        assert!(disk.contains(&hex::encode(faucet_coin)) && disk.contains("\"incoming\""), "{disk}");
        // Second run (a restart): the lease starts empty and takes the parking back…
        let second = WalletLease::new();
        assert!(!second.is_pending(&ours));
        second.restore(&path, money());
        assert!(second.is_pending(&ours) && second.is_pending(&faucet_coin));
        assert!(second.outgoing_pending() && second.incoming_pending());
        // …due for reconciliation after a FRESH grace (a restart can fall inside
        // the first one, before the peers' mempool has the spend), under
        // their old spend numbers…
        assert!(second.due_at(Instant::now()).is_empty());
        let due: Vec<u64> = second.due_at(Instant::now() + RECONCILE_GRACE).iter().map(|d| d.spend).collect();
        assert_eq!(due, vec![give.spend, give.spend + 1]);
        // …and new spends are numbered above them, so no verdict is confused.
        let later = second.park([Bytes32::new([7u8; 32])]).unwrap();
        assert!(later.spend > give.spend + 1);
        // A verdict releases a restored spend and the file follows: a third run
        // no longer sees it, while the claim still landing is still there.
        second.release(&[give.spend]);
        assert!(!on_disk().contains(&hex::encode(ours)));
        let third = WalletLease::new();
        third.restore(&path, money());
        assert!(!third.is_pending(&ours) && third.is_pending(&faucet_coin) && third.incoming_pending());
        // A file that exists but cannot be read SEALS the lease (round 19): the
        // spends it held may be live, so nothing parks and no spend leaves, and
        // the file is left as it is for the operator, never written over.
        let one = hex::encode([1u8; 32]);
        let empty_bundle = hex::encode(SpendBundle::new(vec![], Signature::default()).to_bytes().unwrap());
        let broken: Vec<String> = vec![
            "not json".to_string(),
            r#"{"v":1,"spends":3,"parked":[{"coin":"zz","spend":3}]}"#.to_string(),
            // Checked whole (round 21): a version this node does not write, a
            // spend numbered beyond the counter (a new spend would share it), a
            // zero spend number, a coin listed twice.
            r#"{"v":2,"spends":1,"parked":[]}"#.to_string(),
            format!(r#"{{"v":1,"spends":0,"parked":[{{"coin":"{one}","spend":1}}]}}"#),
            format!(r#"{{"v":1,"spends":2,"parked":[{{"coin":"{one}","spend":0}}]}}"#),
            format!(r#"{{"v":1,"spends":2,"parked":[{{"coin":"{one}","spend":1}},{{"coin":"{one}","spend":2}}]}}"#),
            // Round 10: a settling spend outside the counter, one parked too,
            // one with no inputs, one with no spent height, one with an
            // unreadable bundle.
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":2,"spent_at":5,"coins":[{{"coin":"{one}"}}],"bundle":"{empty_bundle}"}}]}}"#),
            format!(r#"{{"v":1,"spends":1,"parked":[{{"coin":"{one}","spend":1}}],"settling":[{{"spend":1,"spent_at":5,"coins":[{{"coin":"{one}"}}],"bundle":"{empty_bundle}"}}]}}"#),
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":5,"coins":[],"bundle":"{empty_bundle}"}}]}}"#),
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":0,"coins":[{{"coin":"{one}"}}],"bundle":"{empty_bundle}"}}]}}"#),
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":5,"coins":[{{"coin":"{one}"}}],"bundle":"zz"}}]}}"#),
            // Stage 4 design §4.4: a malformed payer on a parked spend's
            // bundle, and on a settling spend.
            format!(r#"{{"v":1,"spends":1,"parked":[{{"coin":"{one}","spend":1}}],"bundles":[{{"spend":1,"bundle":"{empty_bundle}","payer":"zz"}}]}}"#),
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":5,"coins":[{{"coin":"{one}"}}],"bundle":"{empty_bundle}","payer":"zz"}}]}}"#),
        ];
        for text in &broken {
            let bytes = text.as_bytes();
            std::fs::write(&path, bytes).unwrap();
            let sealed = WalletLease::new();
            sealed.restore(&path, money());
            assert!(matches!(sealed.ensure_open(), Err(LeaseError::Sealed(_))), "{}", String::from_utf8_lossy(bytes));
            assert!(!sealed.is_pending(&faucet_coin) && !sealed.incoming_pending());
            // Checked whole before anything is taken (round 21): the broken
            // file's own coin and spend are not half restored either.
            assert!(!sealed.is_taken(&Bytes32::new([1u8; 32])) && !sealed.holds_spend(1), "{}", String::from_utf8_lossy(bytes));
            assert!(matches!(sealed.park([ours]), Err(LeaseError::Sealed(_))));
            assert!(matches!(sealed.mark_incoming(faucet_coin), Err(LeaseError::Sealed(_))));
            assert!(!sealed.is_pending(&ours) && !sealed.incoming_pending());
            assert_eq!(std::fs::read(&path).unwrap(), bytes, "the broken file is left for recovery");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_parking_that_cannot_be_saved_is_taken_back_and_its_spend_never_leaves() {
        // The store sits in a directory that does not exist, so every write fails.
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-missing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("wallet_lease.json");
        let lease = WalletLease::new();
        lease.restore(&path, money()); // a missing file is a first run: the store is named, nothing is sealed
        assert!(lease.ensure_open().is_ok());
        let ours = Bytes32::new([8u8; 32]);
        let faucet_coin = Bytes32::new([9u8; 32]);
        assert!(matches!(lease.park([ours]), Err(LeaseError::Unsaved(_))));
        assert!(!lease.is_pending(&ours), "a parking that was not saved is not kept either");
        assert!(matches!(lease.mark_incoming(faucet_coin), Err(LeaseError::Unsaved(_))));
        assert!(!lease.incoming_pending());
        // Through push_parked the spend is NOT SENT: the chain is never asked
        // (had it been, the test chain would have read unanswered).
        let client = crate::chia_chain::testing::Unanswering;
        let bundle = SpendBundle::new(vec![], chia_bls::Signature::default());
        let outcome = push_parked_with(&lease, &client, money(), bundle, [ours]).await;
        assert!(matches!(outcome, Err(PushError::NotSent(LeaseError::Unsaved(_)))), "{outcome:?}");
        assert!(!lease.is_pending(&ours));
        let text = outcome.unwrap_err().to_string();
        assert!(text.contains("not sent") && text.contains("could not be saved"), "{text}");
        // Once the directory exists the next parking saves, and goes through.
        std::fs::create_dir_all(&dir).unwrap();
        let parking = lease.park([ours]).unwrap();
        assert!(lease.is_pending(&ours) && std::fs::read_to_string(&path).unwrap().contains(&hex::encode(ours)));
        lease.unpark(&parking);
        assert!(!lease.is_pending(&ours));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_settling_spend_is_parked_again_or_settled_by_the_listings_judged_height() {
        // #272 review round 10: the pure judgment behind the lease's settling set.
        use crate::chia_knock::SETTLED_DEPTH;
        use SettlingStep::*;
        let d = SETTLED_DEPTH;
        let one = |spent: Option<bool>| vec![(spent, Some(900u32))];
        let spent_at = |h: u32| (Some(h), one(Some(true)));
        // Unspent again.
        assert_eq!(settling_step(1000, None, &one(Some(false)), Some(1000), Some(1000)), Repark, "unspent, judged at the spend itself: the block is gone");
        assert_eq!(settling_step(1000, None, &one(Some(false)), Some(1000), None), Repark, "cut short or not: the coin is named");
        assert_eq!(settling_step(1000, None, &one(Some(false)), Some(999), Some(999)), Keep, "peers behind the spend list it unspent and prove nothing");
        assert_eq!(settling_step(1000, None, &one(Some(false)), None, None), Keep, "undated: nothing is said");
        // Spent where the record says.
        let (cur, inputs) = spent_at(1000);
        assert_eq!(settling_step(1000, cur, &inputs, Some(1000 + d - 1), None), Keep, "spent, not deep enough");
        assert_eq!(settling_step(1000, cur, &inputs, Some(1000 + d), None), Done(true), "spent SETTLED_DEPTH deep at the judged height: final, cut short or not");
        assert_eq!(settling_step(1000, cur, &inputs, None, None), Keep, "undated: no depth is proved");
        // Spent in ANOTHER block (round 11): a reorganization moved the spend
        // with no tick in between seeing the inputs unspent. The record moves,
        // and the depth is measured from the block that holds the spend now.
        let (cur, inputs) = spent_at(1031);
        assert_eq!(settling_step(1000, cur, &inputs, Some(1032), Some(1032)), Reclock(1031), "deep from the first inclusion, one block from the new: moved, not settled");
        assert_eq!(settling_step(1000, cur, &inputs, Some(1031 + d - 1), None), Reclock(1031));
        assert_eq!(settling_step(1000, cur, &inputs, Some(1031 + d), None), Done(true), "deep from the block that holds it now");
        assert_eq!(settling_step(1031, cur, &inputs, Some(1031 + d - 1), None), Keep, "already re-clocked: nothing new");
        // Absent.
        assert_eq!(settling_step(1000, None, &one(None), Some(950), Some(950)), Done(false), "on no chain the peers know, past the coin's own confirmation");
        assert_eq!(settling_step(1000, None, &one(None), Some(950), None), Keep, "absent from a listing cut short: nothing is said");
        assert_eq!(settling_step(1000, None, &one(None), Some(899), Some(899)), Keep, "absent below its confirmation: peers behind it");
        assert_eq!(settling_step(1000, None, &[(None, None)], Some(5000), Some(5000)), Keep, "no height known for the coin: never freed on silence");
        // Several inputs.
        assert_eq!(settling_step(1000, Some(1000), &[(Some(true), Some(900)), (Some(false), Some(900))], Some(1000), Some(1000)), Repark, "one input back unspent: parked again, the probe decides");
        assert_eq!(settling_step(1000, Some(1005), &[(Some(true), Some(900)), (Some(false), Some(900))], Some(5000), Some(5000)), Repark, "however deep the other stands, and wherever it moved");
        assert_eq!(settling_step(1000, Some(1000), &[(Some(true), Some(900)), (None, Some(900))], Some(1000 + d), Some(1000 + d)), Done(false), "one spent deep, one on no chain: nothing left to settle");
        assert_eq!(settling_step(1000, Some(1000), &[(Some(true), Some(900)), (None, Some(900))], Some(1000 + d), None), Keep, "the absent one unjudged by a listing cut short");
        assert_eq!(settling_step(1000, None, &[], Some(5000), Some(5000)), Keep, "no inputs: nothing to judge");
    }

    #[tokio::test]
    async fn the_lease_holds_a_spend_by_number_while_parked_or_settling() {
        // #272 review round 12: a knock or beacon verdict reads its input
        // spent with no child under the hint as the coin's going to ANOTHER
        // spend of ours — but the two lookups behind it are separate requests,
        // and a reorganization between them lists the input spent by the
        // write's OWN spend while the hint's listing, on the new fork, lacks
        // its child. The writer keeps the lease's number for its spend, and
        // while the lease holds that number (parked, or settling) the write is
        // pending, never dead: the lease pushes the spend again.
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_knock::SETTLED_DEPTH;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-holds-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let ours = Coin::new(Bytes32::new([4u8; 32]), Bytes32::new([2u8; 32]), 7);
        let id = ours.coin_id();
        let listing = |spent: Option<u32>, judged_at: Option<u32>| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours.clone(), confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at,
            }])
        };
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        assert!(!lease.holds_spend(1) && lease.spend_of(&id).is_none(), "nothing parked: no spend is held");
        let parking = lease.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        let n = parking.spend;
        assert_eq!(lease.spend_of(&id), Some(n), "the writer learns its spend's number from the parking");
        assert!(lease.holds_spend(n) && !lease.holds_spend(n + 1));
        // Included: released as spent, settling — still held.
        let t1 = t0 + RECONCILE_GRACE;
        lease.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(lease.is_settling(&id) && lease.holds_spend(n));
        assert_eq!(lease.spend_of(&id), None, "settling is not parked");
        // Across a restart, by the same number.
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(again.holds_spend(n), "the number outlives the restart with the settling record");
        // The block gone: parked again under its number — held.
        again.reconcile_at(T11, &listing(None, Some(1000)), t1).await;
        assert!(again.is_parked(&id) && again.holds_spend(n));
        assert_eq!(again.spend_of(&id), Some(n));
        // Landed anew and settled SETTLED_DEPTH deep: forgotten — held no more.
        let t2 = t1 + RECONCILE_GRACE;
        again.reconcile_at(T11, &listing(Some(1005), Some(1006)), t2).await;
        assert!(again.holds_spend(n));
        again.reconcile_at(T11, &listing(Some(1005), Some(1005 + SETTLED_DEPTH)), t2).await;
        assert!(!again.holds_spend(n) && !again.is_taken(&id));
        // A spend released on the peers' refusal is held no more either.
        let other = WalletLease::new();
        let p = other.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        assert!(other.holds_spend(p.spend));
        other.release(&[p.spend]);
        assert!(!other.holds_spend(p.spend) && other.spend_of(&id).is_none());
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn a_spend_parked_before_chia_was_turned_off_stays_parked_until_the_next_normal_start() {
        // ⛓️ Design §6: with Chia off (SSF_NO_CHIA_LANE) no wallet loads, so
        // no lease is restored, and the lane is closed: a lookup made against
        // it is refused before any peer is asked, which keeps the coin parked
        // and leaves the lease file as the last run wrote it. The next start
        // without the switch restores the parking and the chain settles it.
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_peer_lane::{Lane, PeerLane, Trust};
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-chia-off-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let ours = Coin::new(Bytes32::new([6u8; 32]), Bytes32::new([2u8; 32]), 7);
        let id = ours.coin_id();
        let bundle = SpendBundle::new(vec![], Signature::default());
        // A normal run parks a spend and stops before it settles.
        let before = WalletLease::new();
        before.restore(&path, money());
        before.park_with_bundle_at([(id, 900)], Some((&bundle, money())), Instant::now()).unwrap();
        let written = std::fs::read(&path).unwrap();
        // Chia off: the parking, asked about against the closed lane past
        // every grace, stays as it was, on disk too.
        let off = WalletLease::new();
        off.restore(&path, money());
        let later = Instant::now() + RECONCILE_GRACE * 3;
        assert_eq!(off.due_at(later).len(), 1, "the spend is due a lookup, so the lane is asked");
        let closed = PeerLane::new(std::sync::Arc::new(Lane::closed(crate::chia_peer::Network::testnet11(), "SSF_NO_CHIA_LANE")), Trust::Agreed);
        off.reconcile_at(T11, &closed, later).await;
        assert!(off.is_parked(&id) && off.outgoing_pending(), "still parked: a refused lookup decides nothing");
        assert_eq!(std::fs::read(&path).unwrap(), written, "the lease file is as the last normal run left it");
        // The next normal start: restored, the chain lists the input spent.
        let next = WalletLease::new();
        next.restore(&path, money());
        assert!(next.is_parked(&id));
        let spent = Scripted::new(vec![CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: true, spent_block_index: 1000 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1001),
        }]);
        next.reconcile_at(T11, &spent, Instant::now() + RECONCILE_GRACE * 3).await;
        assert!(!next.is_parked(&id) && next.is_settling(&id), "settled by the chain's word");
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn a_spent_spend_keeps_its_bundle_settling_and_is_parked_again_when_its_block_goes() {
        // #272 review round 10: the chain listed a knock's input spent, the
        // lease released the spend and forgot its bundle; a reorganization
        // then dropped the block, the knock returned to pending with nothing
        // left to push it again, and the freed coin was the next writer's to
        // take while the mempool may have taken the spend back.
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_knock::SETTLED_DEPTH;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-settling-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let ours = Coin::new(Bytes32::new([1u8; 32]), Bytes32::new([2u8; 32]), 7);
        let id = ours.coin_id();
        let listing = |spent: Option<u32>, judged_at: Option<u32>| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours.clone(), confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at,
            }])
        };
        let empty = |truncated: bool, judged_at: Option<u32>| Scripted::new(vec![CoinListing { records: vec![], truncated, next_cursor: None, judged_at }]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let parking = lease.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        assert!(lease.is_taken(&id));
        // Past the grace the chain lists the input spent at 1000: the spend is
        // released as spent — its coin no longer parked, the wallet not
        // spending — but kept SETTLING with its bundle, in the file, and its
        // coin is no writer's to take.
        let t1 = t0 + RECONCILE_GRACE;
        lease.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(!lease.is_parked(&id) && lease.is_settling(&id) && lease.is_taken(&id));
        assert_eq!(lease.lease_word(&id), LeaseWord::Spent);
        assert!(!lease.outgoing_pending(), "settling is not spending: the wallet's next coin is the one the spend created");
        let on_disk = || serde_json::from_slice::<LeaseFile>(&std::fs::read(&path).unwrap()).unwrap();
        let file = on_disk();
        assert!(file.parked.is_empty() && file.bundles.is_empty());
        assert_eq!(file.settling.len(), 1);
        assert_eq!((file.settling[0].spend, file.settling[0].spent_at, file.settling[0].coins[0].seen_at), (parking.spend, 1000, Some(900)));
        // Across a restart the settlement is still open, with the word.
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(again.is_settling(&id) && !again.is_parked(&id) && again.is_taken(&id));
        assert_eq!(again.lease_word(&id), LeaseWord::Spent, "the word outlives the restart");
        // Peers behind the spend list the input unspent, an undated listing
        // lists it so, a listing finds it spent but not deep enough, a listing
        // cut short leaves it out: nothing is decided by any of them.
        again.reconcile_at(T11, &listing(None, Some(999)), t1).await;
        again.reconcile_at(T11, &listing(None, None), t1).await;
        again.reconcile_at(T11, &listing(Some(1000), Some(1000 + SETTLED_DEPTH - 1)), t1).await;
        again.reconcile_at(T11, &empty(true, Some(5000)), t1).await;
        assert!(again.is_settling(&id) && !again.is_parked(&id));
        // Unspent on a listing judged at the spend: the block is gone. The
        // spend is parked again under its own number, with its bundle, due
        // after a fresh grace for the liveness probe to push it again; the
        // coin stays no writer's to take.
        again.reconcile_at(T11, &listing(None, Some(1000)), t1).await;
        assert!(again.is_parked(&id) && !again.is_settling(&id) && again.is_taken(&id));
        assert_eq!(again.lease_word(&id), LeaseWord::Parked);
        assert!(again.outgoing_pending());
        assert!(again.due_at(t1).is_empty(), "a fresh grace");
        let due = again.due_at(t1 + RECONCILE_GRACE);
        assert_eq!(due.len(), 1);
        assert_eq!((due[0].spend, due[0].bundle.as_ref().map(|b| b.name())), (parking.spend, Some(bundle.name())));
        let file = on_disk();
        assert_eq!((file.parked.len(), file.bundles.len(), file.settling.len()), (1, 1, 0));
        assert_eq!((file.parked[0].spend, file.bundles[0].spend), (parking.spend, parking.spend));
        // Landed again, in another block: settling anew from that height …
        let t2 = t1 + RECONCILE_GRACE;
        again.reconcile_at(T11, &listing(Some(1005), Some(1006)), t2).await;
        assert!(again.is_settling(&id) && !again.is_parked(&id));
        assert_eq!(on_disk().settling[0].spent_at, 1005);
        // … moved to yet another block by a reorganization no tick saw the
        // input unspent in between (round 11): the record follows, in the file
        // too, and a listing deep enough from the OLD height settles nothing …
        again.reconcile_at(T11, &listing(Some(1020), Some(1021)), t2).await;
        assert!(again.is_settling(&id) && !again.is_parked(&id));
        assert_eq!(on_disk().settling[0].spent_at, 1020, "re-clocked to the block that holds it now");
        again.reconcile_at(T11, &listing(Some(1020), Some(1005 + SETTLED_DEPTH)), t2).await;
        assert!(again.is_settling(&id), "deep from the first inclusion, shallow from the block that holds it: still settling");
        // … across a restart …
        let third = WalletLease::new();
        third.restore(&path, money());
        assert!(third.is_settling(&id) && !third.is_parked(&id));
        assert_eq!(third.lease_word(&id), LeaseWord::Spent);
        // … and found spent SETTLED_DEPTH deep from there, at the listing's own height: final.
        third.reconcile_at(T11, &listing(Some(1020), Some(1020 + SETTLED_DEPTH)), t2).await;
        assert!(!third.is_settling(&id) && !third.is_parked(&id) && !third.is_taken(&id));
        assert_eq!(third.lease_word(&id), LeaseWord::Spent, "this run remembers the settlement");
        assert!(on_disk().settling.is_empty());
        // A settling spend whose input is on no chain the peers know — absent
        // from a complete listing judged past the coin's own confirmation — has
        // nothing left to settle or to push: forgotten.
        let other = WalletLease::new();
        other.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        other.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(other.is_settling(&id));
        other.reconcile_at(T11, &empty(false, Some(899)), t1).await;
        assert!(other.is_settling(&id), "absent below its confirmation: peers behind it");
        other.reconcile_at(T11, &empty(false, Some(950)), t1).await;
        assert!(!other.is_settling(&id) && !other.is_parked(&id));
        // A spend released as spent WITHOUT a bundle (parked by an older node)
        // has nothing to push again: forgotten at the release, as before.
        let bare = WalletLease::new();
        bare.park_at([(id, 900)], t0).unwrap();
        bare.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(!bare.is_settling(&id) && !bare.is_parked(&id));
        assert_eq!(bare.lease_word(&id), LeaseWord::Spent);
        // A coin a LATER spend took meanwhile keeps that spend's marker when
        // the older spend is parked again (compare-and-release); an older
        // spend none of whose coins is free again is forgotten, bundle and all.
        let raced = WalletLease::new();
        let old = raced.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        raced.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        let newer = raced.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t1).unwrap();
        assert!(raced.is_parked(&id) && raced.is_settling(&id));
        raced.reconcile_at(T11, &listing(None, Some(1000)), t1).await;
        assert!(raced.is_parked(&id) && !raced.is_settling(&id));
        let due = raced.due_at(t1 + RECONCILE_GRACE);
        assert_eq!(due.iter().map(|d| d.spend).collect::<Vec<u64>>(), vec![newer.spend], "the newer marker stands");
        assert!(old.spend < newer.spend && !raced.snapshot().bundles.iter().any(|b| b.spend == old.spend), "no bundle parks no coin");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 🛑 Stage 4 design §4.5 (1): off a test network no saved bundle the
    /// SSF wallet paid for goes out again. A mainnet node left with a memo
    /// spend of the SSF wallet's parked, one that pays the farmers (what an
    /// older build's listing or knock did not, so it is let go at the start,
    /// `a_restart_lets_go_what_an_older_version_sent_unpaid`),
    /// filed here under the wallet's payer (one filed
    /// with no payer, as the builds that wrote there filed every spend, is
    /// kept back by the same rule, which the test named below walks),
    /// restarts on this one: reconciliation asks the
    /// chain and never hands the bundle to a peer, neither as the liveness
    /// question nor once its block is gone and the spend is parked again.
    /// The coin stays parked until the chain lists it spent. A test network
    /// asks the peers as before. A burner key's bundle is another matter,
    /// and is sent again on every network
    /// (`off_a_test_network_the_lease_asks_the_peers_about_a_burners_spend_and_never_about_the_wallets`).
    #[tokio::test]
    async fn off_a_test_network_the_lease_sends_no_saved_bundle_of_the_ssf_wallets_again() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_network::ChiaNet;
        use std::sync::atomic::Ordering::Relaxed;
        let sk = SecretKey::from_seed(&[12u8; 32]);
        let ours = Coin::new(Bytes32::new([6u8; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000);
        let id = ours.coin_id();
        // The memo spend: built here on testnet11, since mainnet's builder
        // refuses it, and signed for each network.
        let memo = build_publish_bundle(ChiaNet::Testnet11, &sk, ours, Bytes32::new([4u8; 32]), Bytes::new(vec![1, 2, 3])).unwrap();
        let listing = |spent: Option<u32>, judged_at: u32| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at: Some(judged_at),
            }])
        };
        for net in ChiaNet::ALL {
            let bundle = sign_standard_spends(net, &sk, memo.coin_spends.clone()).unwrap();
            let asks = usize::from(net.is_test());
            let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-resend-{net:?}-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("wallet_lease.json");
            let _ = std::fs::remove_file(&path);
            // The run before parked the spend with its bundle, and stopped.
            let before = WalletLease::new();
            before.restore(&path, money());
            before.park_with_bundle([(id, 900)], &bundle, money()).unwrap();
            // This build takes the parking back; past the grace the chain
            // lists the input unspent.
            let lease = WalletLease::new();
            lease.restore(&path, money());
            let t1 = Instant::now() + RECONCILE_GRACE;
            let chain = listing(None, 1000);
            lease.reconcile_at(net, &chain, t1).await;
            assert_eq!(chain.sent.load(Relaxed), asks, "{net:?}: the liveness question");
            assert!(lease.is_parked(&id), "{net:?}: asked and unanswered, or not asked, the coin stays parked");
            // Included, then its block gone: parked again, and still sent
            // again on a test network only.
            lease.reconcile_at(net, &listing(Some(1000), 1001), t1).await;
            assert!(lease.is_settling(&id), "{net:?}");
            lease.reconcile_at(net, &listing(None, 1000), t1).await;
            assert!(lease.is_parked(&id), "{net:?}: parked again");
            let t2 = t1 + RECONCILE_GRACE;
            let chain = listing(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(chain.sent.load(Relaxed), asks, "{net:?}: the spend parked again");
            assert!(lease.is_parked(&id), "{net:?}");
            // The chain's word still settles it.
            lease.reconcile_at(net, &listing(Some(1005), 1006), t2).await;
            assert!(!lease.is_parked(&id) && lease.is_settling(&id), "{net:?}");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn our_own_spends_read_as_spending_from_the_lease_not_from_a_listing() {
        let lease = WalletLease::new();
        let ours = Bytes32::new([3u8; 32]);
        let faucet_coin = Bytes32::new([4u8; 32]);
        let t0 = Instant::now();
        assert!(!lease.outgoing_pending());
        // A claim parks the dish's coin, not ours: landing, not spending.
        let claim = lease.park_at([faucet_coin], t0).unwrap();
        lease.mark_incoming(faucet_coin).unwrap();
        assert!(lease.incoming_pending() && !lease.outgoing_pending());
        // A give parks a coin of ours: spending, whatever a wallet listing shows
        // (one cut short may never reach the parked coin).
        let give = lease.park_at([ours], t0).unwrap();
        assert!(lease.outgoing_pending());
        lease.release(&[claim.spend]);
        assert!(lease.outgoing_pending() && !lease.incoming_pending());
        lease.release(&[give.spend]);
        assert!(!lease.outgoing_pending());
    }

    /// Stage 4 design §4.4: a spend's payer is the key that pays for it, by
    /// the puzzle hash its coins are locked to.
    #[test]
    fn a_payer_is_the_puzzle_hash_its_key_pays_from() {
        let sk = SecretKey::from_seed(&[21u8; 32]);
        assert_eq!(Payer::of(&sk), Payer(our_puzzle_hash(&sk)));
        assert_eq!(Payer::of(&sk).hex(), hex::encode(our_puzzle_hash(&sk)), "the file names it by that hash");
        assert_ne!(Payer::of(&beacon_wallet_key(&sk)), Payer::of(&sk), "the beacon pays from a key of its own (D7): another payer");
        assert_ne!(Payer::of(&SecretKey::from_seed(&[22u8; 32])), Payer::of(&sk));
        // B is one payer in every version: written from as a burner key, or
        // by an older version as the beacon wallet's key, its spends and
        // marks name the same payer, so the lease's records and the beacon
        // mark carry over an update.
        let b = crate::chia_burner::MoneyKey::new(sk.clone()).beacon();
        assert_eq!(Payer::of_burner(&b), Payer::of(&beacon_wallet_key(&sk)), "B pays as the beacon wallet does");
        assert_ne!(Payer::of_burner(&b), Payer::of(&sk), "and never as the SSF wallet");
    }

    /// Stage 4 design §4.4: the payer lands in the parking's one write, beside
    /// its bundle, in a file that stays version 1, and a restart takes it back
    /// with the parking.
    #[test]
    fn a_payer_is_saved_with_its_parking_and_restored_after_a_restart() {
        let path = std::env::temp_dir().join(format!("ssf-lease-payer-saved-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let id = Bytes32::new([31u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let parking = lease.park_with_bundle([(id, 900)], &bundle, beacon()).unwrap();
        let file: LeaseFile = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(file.v, 1, "the field is additive: still version 1");
        assert_eq!((file.parked.len(), file.bundles.len()), (1, 1));
        assert_eq!(
            (file.bundles[0].spend, file.bundles[0].payer.clone()),
            (parking.spend, Some(beacon().hex())),
            "the payer is in the same write as the coin and its bundle"
        );
        assert!(lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(money()));
        // Restored after a restart: the spend still holds its own payer's
        // writes, and no other payer's.
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(again.outgoing_pending_for(beacon()), "the payer outlives the restart with its parking");
        assert!(!again.outgoing_pending_for(money()) && !again.outgoing_pending_for(burner()));
        assert!(again.outgoing_pending(), "the global check counts it whatever its payer");
        let due = again.due_at(Instant::now() + RECONCILE_GRACE + Duration::from_secs(1));
        assert_eq!(due.iter().map(|d| (d.spend, d.payer)).collect::<Vec<_>>(), vec![(parking.spend, Some(beacon()))]);
        let _ = std::fs::remove_file(&path);
    }

    /// A coin of 1 mojo at `payer`'s own address, the `n`th.
    fn coin_at(payer: Payer, n: u8) -> Coin {
        Coin::new(Bytes32::new([n; 32]), payer.0, 1)
    }

    /// A bundle that spends `coins`, as the lease reads one: unsigned, and
    /// never pushed.
    fn spending(coins: &[Coin]) -> SpendBundle {
        let nil = || chia_protocol::Program::from(vec![0x80u8]);
        SpendBundle::new(coins.iter().map(|coin| CoinSpend::new(*coin, nil(), nil())).collect(), Signature::default())
    }

    /// A folder of the test's own for a lease file, and the file's path.
    fn lease_folder(tag: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("ssf-lease-{tag}-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        (dir, path)
    }

    fn lease_file(path: &std::path::Path) -> LeaseFile {
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    /// Stage 4 design §10, "by the lease's records": every coin a parked
    /// spend consumes at its payer's own address is recorded in the parking's
    /// own write, for every payer but the money address's. A burner's first
    /// write records the gift g and not the dish coin F, which sits at the
    /// dish. The file stays version 1, and an older build reads it.
    #[test]
    fn the_lease_records_what_its_spends_consume_at_their_payers_own_address() {
        let (dir, path) = lease_folder("own-spends");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let dish = Coin::new(Bytes32::new([1u8; 32]), Bytes32::new([0xd0; 32]), 10);
        let (g, c, b, m) = (coin_at(burner(), 2), coin_at(burner(), 3), coin_at(beacon(), 4), coin_at(money(), 5));
        // A burner's write: F at the dish, g at the burner. The lease parks F.
        let first = lease.park_with_bundle([(dish.coin_id(), 900)], &spending(&[dish, g]), burner()).unwrap();
        let file = lease_file(&path);
        assert_eq!(file.v, 1, "the fields are additive: still version 1");
        assert_eq!(file.own_spends, vec![OwnSpend { coin: hex::encode(g.coin_id()), once: true }], "g, in the same write as the parking");
        assert_eq!((file.parked.len(), file.own_watching), (1, false), "no listing has looked yet");
        assert!(lease.spent_once(&g.coin_id()));
        assert!(!lease.spent_once(&dish.coin_id()), "the dish coin is anyone's to claim, and is not recorded");
        // A rewrite, the beacon's write, and a spend of the SSF wallet's.
        lease.release(&[first.spend]);
        lease.park_with_bundle([(c.coin_id(), 901)], &spending(&[c]), burner()).unwrap();
        lease.park_with_bundle([(b.coin_id(), 902)], &spending(&[b]), beacon()).unwrap();
        lease.park_with_bundle([(m.coin_id(), 903)], &spending(&[m]), money()).unwrap();
        let recorded: Vec<String> = lease_file(&path).own_spends.into_iter().map(|own| own.coin).collect();
        assert_eq!(recorded, [g, c, b].map(|coin| hex::encode(coin.coin_id())), "oldest first; the money address's spend is left out");
        assert!(lease.spent_once(&c.coin_id()) && lease.spent_once(&b.coin_id()) && !lease.spent_once(&m.coin_id()));
        // A coin at another payer's address in a burner's bundle is not the
        // burner's own.
        let other = coin_at(beacon(), 6);
        lease.park_with_bundle([(other.coin_id(), 904)], &spending(&[other]), burner()).unwrap();
        assert!(!lease.spent_once(&other.coin_id()));
        // An older build reads the file, skipping what it does not know.
        let bytes = std::fs::read(&path).unwrap();
        let old: before_payers::LeaseFile = serde_json::from_slice(&bytes).expect("an older build reads it");
        assert_eq!(old.v, 1);
        // A restart takes the records back, flags and order as they were.
        let again = WalletLease::new();
        again.restore(&path, money());
        assert_eq!(again.snapshot().own_spends, lease.snapshot().own_spends);
        assert!(again.spent_once(&g.coin_id()) && again.spent_once(&c.coin_id()));
        // A parking with no bundle (an older node's) records nothing.
        let bare = WalletLease::new();
        bare.park([Bytes32::new([9u8; 32])]).unwrap();
        assert_eq!(bare.snapshot().own_spends, vec![]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A coin two spends of ours parked is no longer one spend's alone: a
    /// write built again from the coin of one the peers dropped. The first
    /// may yet land, so "another spend of ours" stays possible for it
    /// ([`WalletLease::spent_once`]).
    #[test]
    fn a_coin_a_second_spend_of_ours_parks_is_no_longer_one_spends_alone() {
        let (dir, path) = lease_folder("own-twice");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let c = coin_at(burner(), 3);
        let first = lease.park_with_bundle([(c.coin_id(), 900)], &spending(&[c]), burner()).unwrap();
        assert!(lease.spent_once(&c.coin_id()));
        lease.release(&[first.spend]); // the peers dropped it
        assert!(lease.spent_once(&c.coin_id()), "a release forgets nothing of it");
        lease.park_with_bundle([(c.coin_id(), 900)], &spending(&[c]), burner()).unwrap();
        assert!(!lease.spent_once(&c.coin_id()), "two spends of ours on one coin");
        assert_eq!(lease_file(&path).own_spends, vec![OwnSpend { coin: hex::encode(c.coin_id()), once: false }], "listed once, and saved so");
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(!again.spent_once(&c.coin_id()), "across a restart too");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A parking that cannot be saved is taken back whole, its records of
    /// our own spends with it: the spend never left.
    #[test]
    fn a_parking_that_cannot_be_saved_leaves_the_records_of_our_own_spends_as_they_were() {
        let (dir, path) = lease_folder("own-unsaved");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let (known, new) = (coin_at(burner(), 3), coin_at(burner(), 4));
        let first = lease.park_with_bundle([(known.coin_id(), 900)], &spending(&[known]), burner()).unwrap();
        lease.release(&[first.spend]);
        let before = lease.snapshot().own_spends;
        assert_eq!(before, vec![OwnSpend { coin: hex::encode(known.coin_id()), once: true }]);
        // The folder goes: no later write of the file can be made.
        std::fs::remove_dir_all(&dir).unwrap();
        let unsaved = lease.park_with_bundle([(known.coin_id(), 900), (new.coin_id(), 901)], &spending(&[known, new]), burner());
        assert!(matches!(unsaved, Err(LeaseError::Unsaved(_))), "{unsaved:?}");
        assert_eq!(lease.snapshot().own_spends, before, "the coin it added is gone, and the one it shared is one spend's alone again");
        assert!(lease.spent_once(&known.coin_id()) && !lease.spent_once(&new.coin_id()));
        assert!(!lease.is_parked(&known.coin_id()) && !lease.is_parked(&new.coin_id()));
    }

    /// A spend every peer refused consumed nothing: a coin it alone was
    /// recorded for leaves the records, so a spend of that coin by another
    /// copy of this station, the likeliest reason for the refusal, is not
    /// taken for ours. A coin an earlier spend of ours was recorded for
    /// stays, since that spend may yet land.
    #[test]
    fn a_refused_spends_coin_leaves_the_records_unless_an_earlier_spend_of_ours_shares_it() {
        let (dir, path) = lease_folder("own-refused");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        assert_eq!(lease.foreign_spends(&[]), vec![], "the first look: the watch starts");
        let (c, d) = (coin_at(burner(), 3), coin_at(burner(), 4));
        let refused = lease.park_with_bundle([(c.coin_id(), 900)], &spending(&[c]), burner()).unwrap();
        assert!(lease.spent_once(&c.coin_id()));
        assert_eq!(lease_file(&path).own_spends, vec![OwnSpend { coin: hex::encode(c.coin_id()), once: true }], "saved with the parking");
        lease.unpark(&refused);
        assert!(!lease.spent_once(&c.coin_id()) && !lease.is_parked(&c.coin_id()));
        assert_eq!(lease_file(&path).own_spends, vec![], "and gone from the file with the release");
        assert_eq!(lease.foreign_spends(&[c.coin_id()]), vec![c.coin_id()], "spent after all: not by us");
        // An earlier spend of ours on the coin, dropped: its record stays
        // when a second spend of the coin is refused.
        let dropped = lease.park_with_bundle([(d.coin_id(), 900)], &spending(&[d]), burner()).unwrap();
        lease.release(&[dropped.spend]);
        let refused = lease.park_with_bundle([(d.coin_id(), 900)], &spending(&[d]), burner()).unwrap();
        lease.unpark(&refused);
        assert_eq!(lease.foreign_spends(&[d.coin_id()]), vec![], "the first spend may have landed: ours, as far as the records go");
        assert!(!lease.spent_once(&d.coin_id()));
        // A stale rejection, its spend long released, takes nothing back.
        let e = coin_at(burner(), 5);
        let first = lease.park_with_bundle([(e.coin_id(), 900)], &spending(&[e]), burner()).unwrap();
        lease.release(&[first.spend]);
        lease.unpark(&first);
        assert!(lease.spent_once(&e.coin_id()), "no bundle of that number is held any more");
        // The SSF wallet's refused spend had no record to take back.
        let m = coin_at(money(), 6);
        let refused = lease.park_with_bundle([(m.coin_id(), 900)], &spending(&[m]), money()).unwrap();
        lease.unpark(&refused);
        assert!(!lease.is_parked(&m.coin_id()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §10: the listing's look at its key's spent coins. The
    /// first look under a lease file adopts whatever it is shown and tells
    /// of nothing; after it, a spent coin the records do not hold is told of
    /// once, and the watch and what it adopted outlive a restart.
    #[test]
    fn the_first_look_adopts_and_each_later_look_tells_of_a_foreign_coin_once() {
        let (dir, path) = lease_folder("own-look");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let id = |n: u8| Bytes32::new([n; 32]);
        let ours = coin_at(burner(), 3);
        lease.park_with_bundle([(ours.coin_id(), 900)], &spending(&[ours]), burner()).unwrap();
        // Spends this station made before the records were kept (an older
        // build, a lease file removed): adopted, not told of.
        assert_eq!(lease.foreign_spends(&[id(1), id(2), ours.coin_id()]), vec![], "the first look tells of nothing");
        let file = lease_file(&path);
        assert!(file.own_watching, "and the watch is saved");
        assert_eq!(file.own_spends.len(), 3);
        assert!(!lease.spent_once(&id(1)), "an adopted coin is no spend of ours that the lease parked");
        assert!(lease.spent_once(&ours.coin_id()), "one it parked is untouched by the look");
        assert_eq!(lease.foreign_spends(&[id(1), id(2), ours.coin_id()]), vec![], "the same coins again: nothing");
        // Another copy spends: told of once, in the order given.
        assert_eq!(lease.foreign_spends(&[id(1), id(7), ours.coin_id(), id(8)]), vec![id(7), id(8)]);
        assert_eq!(lease.foreign_spends(&[id(1), id(7), ours.coin_id(), id(8)]), vec![], "told of once");
        assert_eq!(lease.foreign_spends(&[]), vec![]);
        // Across a restart: still watching, and what was adopted is known.
        let again = WalletLease::new();
        again.restore(&path, money());
        assert_eq!(again.foreign_spends(&[id(1), id(2), id(7), id(8), ours.coin_id()]), vec![]);
        assert_eq!(again.foreign_spends(&[id(9)]), vec![id(9)], "no first look after a restart");
        // A first look that is shown nothing still starts the watch.
        let empty = WalletLease::new();
        assert_eq!(empty.foreign_spends(&[]), vec![]);
        assert_eq!(empty.foreign_spends(&[id(1)]), vec![id(1)]);
        // A sealed lease writes nothing over its file.
        let sealed_path = dir.join("sealed.json");
        std::fs::write(&sealed_path, b"not a lease").unwrap();
        let sealed = WalletLease::new();
        sealed.restore(&sealed_path, money());
        assert_eq!(sealed.foreign_spends(&[id(1)]), vec![]);
        assert_eq!(std::fs::read(&sealed_path).unwrap(), b"not a lease");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A lease file an older build wrote keeps no records. What its saved
    /// bundles spend at their payers' own addresses, parked or settling, is
    /// taken as recorded, never as one spend's alone; the watch has not
    /// started, so the first look adopts the rest. Records with a malformed
    /// coin id start afresh and seal nothing.
    #[test]
    fn a_restart_takes_what_the_saved_bundles_spend_as_ours_and_malformed_records_start_afresh() {
        let (dir, path) = lease_folder("own-restart");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let (parked, settling, wallet) = (coin_at(burner(), 3), coin_at(beacon(), 4), coin_at(money(), 5));
        lease.park_with_bundle([(parked.coin_id(), 900)], &spending(&[parked]), burner()).unwrap();
        let landed = lease.park_with_bundle([(settling.coin_id(), 901)], &spending(&[settling]), beacon()).unwrap();
        lease.park_with_bundle([(wallet.coin_id(), 902)], &spending(&[wallet]), money()).unwrap();
        // The beacon's spend landed: settling, with its bundle.
        let settled = Settling { coins: vec![ParkedInput { coin_id: settling.coin_id(), seen_at: Some(901) }], spent_at: 1000, bundle: spending(&[settling]), payer: Some(beacon()) };
        lease.retire(&[landed.spend], vec![(landed.spend, settled)], &[], &[], &[], Instant::now());
        // As an older build left it: no records, no watch.
        let mut file = lease_file(&path);
        assert_eq!((file.bundles.len(), file.settling.len(), file.own_spends.len()), (2, 1, 2));
        file.own_spends.clear();
        file.own_watching = false;
        let old = dir.join("older.json");
        std::fs::write(&old, serde_json::to_vec(&file).unwrap()).unwrap();
        assert!(!String::from_utf8(std::fs::read(&old).unwrap()).unwrap().contains("own_"), "an older build's file names neither field");
        let upgraded = WalletLease::new();
        upgraded.restore(&old, money());
        upgraded.ensure_open().expect("an older build's file is read");
        let recorded = upgraded.snapshot();
        assert_eq!(
            recorded.own_spends,
            Vec::from([parked, settling].map(|coin| OwnSpend { coin: hex::encode(coin.coin_id()), once: false })),
            "the parked bundle's coin and the settling one's, never as one spend's alone; the SSF wallet's is left out"
        );
        assert!(!recorded.own_watching && !upgraded.spent_once(&parked.coin_id()));
        // A file that says it watches, with a bundle whose coin its records
        // lack: the bundle's coin is ours all the same.
        file.own_watching = true;
        std::fs::write(&old, serde_json::to_vec(&file).unwrap()).unwrap();
        let watching = WalletLease::new();
        watching.restore(&old, money());
        assert_eq!(watching.foreign_spends(&[parked.coin_id(), settling.coin_id()]), vec![], "known from the saved bundles");
        assert_eq!(watching.foreign_spends(&[wallet.coin_id()]), vec![wallet.coin_id()], "the money address's coin is in no record");
        // Malformed records: left out whole, the watch with them, and the
        // lease is not sealed: its parking is taken as it stands.
        file.own_spends = vec![OwnSpend { coin: hex::encode(parked.coin_id()), once: true }, OwnSpend { coin: "zz".into(), once: true }];
        std::fs::write(&old, serde_json::to_vec(&file).unwrap()).unwrap();
        let afresh = WalletLease::new();
        afresh.restore(&old, money());
        afresh.ensure_open().expect("malformed records seal nothing");
        assert!(afresh.is_parked(&parked.coin_id()) && afresh.is_settling(&settling.coin_id()), "the parking is restored");
        assert!(!afresh.snapshot().own_watching, "the watch starts again at the next look");
        assert!(!afresh.spent_once(&parked.coin_id()), "known from its bundle alone");
        assert_eq!(afresh.foreign_spends(&[Bytes32::new([7u8; 32])]), vec![], "a first look again");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The records are bounded: past [`MAX_OWN_SPENDS`] the oldest coin is
    /// forgotten, and a coin taken back leaves the others in their order.
    #[test]
    fn the_records_of_our_own_spends_forget_the_oldest_past_their_bound() {
        let id = |n: usize| {
            let mut bytes = [0u8; 32];
            bytes[..8].copy_from_slice(&(n as u64).to_be_bytes());
            Bytes32::new(bytes)
        };
        let mut own = OwnSpends::default();
        for n in 0..MAX_OWN_SPENDS {
            assert!(matches!(own.note(id(n), true), Noted::New(None)));
        }
        assert_eq!(own.coins.len(), MAX_OWN_SPENDS);
        assert!(own.at(&id(0)).is_some());
        let full = own.clone();
        let over = own.note(id(MAX_OWN_SPENDS), true);
        assert!(matches!(over, Noted::New(Some(oldest)) if oldest == (id(0), true)), "the oldest is the one pushed out");
        assert_eq!(own.coins.len(), MAX_OWN_SPENDS, "bounded");
        assert!(own.at(&id(0)).is_none() && own.at(&id(1)).is_some());
        // A coin held already is not added again, and loses `once`.
        assert!(matches!(own.note(id(5), true), Noted::Held(true)));
        let again = own.note(id(5), true);
        assert!(matches!(again, Noted::Held(false)));
        assert_eq!(own.coins.len(), MAX_OWN_SPENDS);
        // Taken back, newest first: what was there before is there again,
        // the coin a full record pushed out included, in its place.
        own.take_back(&id(5), again);
        own.take_back(&id(5), Noted::Held(true));
        assert_eq!(own.coins[own.at(&id(5)).unwrap()], (id(5), true));
        own.take_back(&id(MAX_OWN_SPENDS), over);
        assert!(own == full, "as it was before the coin past the bound");
        own.take_back(&id(MAX_OWN_SPENDS), Noted::New(None)); // gone already: nothing
        assert!(own == full);
        // Its Debug gives the count and names no coin.
        let debug = format!("{own:?}");
        assert!(debug.contains(&MAX_OWN_SPENDS.to_string()) && !debug.contains(&hex::encode(id(5))), "{debug}");
        assert_eq!(own.coins.front().map(|(coin, _)| *coin), Some(id(0)), "the oldest is back at the front");
        assert_eq!(own.coins.back().map(|(coin, _)| *coin), Some(id(MAX_OWN_SPENDS - 1)), "and the others keep their order");
    }

    /// Stage 4 design §10, the verdict's side: a listing's rewrite dead
    /// because its one coin went to another spend is told as lost to another
    /// copy of this station only for a mark this station's listing key of
    /// now paid for, and only when the lease's records hold exactly one
    /// spend of that coin, the write's own.
    #[test]
    fn a_listings_death_is_another_copys_only_by_the_leases_records_of_its_one_coin() {
        use crate::chia_resolve::{WriteStanding, DEAD_DISH_CLAIMED, DEAD_DROPPED, DEAD_FOREIGN, DEAD_OTHER_SPEND};
        use WriteStanding::{Confirmed, Dead, Pending};
        let (dir, path) = lease_folder("listing-word");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let (once, twice, wallet, g) = (coin_at(burner(), 3), coin_at(burner(), 4), coin_at(money(), 5), coin_at(burner(), 6));
        let dish = Coin::new(Bytes32::new([1u8; 32]), Bytes32::new([0xd0; 32]), 10);
        let park = |coin: Coin, payer: Payer| {
            let parking = lease.park_with_bundle([(coin.coin_id(), 900)], &spending(&[coin]), payer).unwrap();
            lease.release(&[parking.spend]);
        };
        park(once, burner());
        park(twice, burner());
        park(twice, burner());
        park(wallet, money());
        let first = lease.park_with_bundle([(dish.coin_id(), 900)], &spending(&[dish, g]), burner()).unwrap();
        lease.release(&[first.spend]);
        // The listing burner this station writes from now, as a payer's text,
        // and the marks it paid for.
        let ours = burner().hex();
        let own = ours.as_str();
        let mark = |coin_id: Bytes32, parked: Option<Bytes32>| NodePublishMark {
            coin_id: hex::encode(coin_id),
            parked: parked.map(hex::encode).unwrap_or_default(),
            payer: Some(burner().hex()),
            ..Default::default()
        };
        let other_spend = || Some((Dead(DEAD_OTHER_SPEND), false));
        let rewrite = mark(once.coin_id(), Some(once.coin_id()));
        // The one case: a rewrite our listing burner paid for, whose coin one
        // spend of ours ever consumed.
        assert_eq!(listing_word(&lease, &rewrite, own, other_spend()), (Some((Dead(DEAD_FOREIGN), false)), Some(once.coin_id())));
        assert_eq!(
            listing_word(&lease, &mark(once.coin_id(), None), own, Some((Dead(DEAD_OTHER_SPEND), true))),
            (Some((Dead(DEAD_FOREIGN), true)), Some(once.coin_id())),
            "a mark that files its one coin once is the same write, and the lookup's other word is kept"
        );
        // A mark another key paid for, as a write made before the contact key
        // or the wallet was replaced leaves on record: the lease still holds
        // its one spend of the coin, but whoever took the coin holds a key
        // this station no longer writes from. The same mark read by a station
        // whose key is another now, and a mark that names no payer, as an
        // older build's does, are no different.
        let theirs = beacon().hex();
        for (what, m, own_burner) in [
            ("paid by another key", NodePublishMark { payer: Some(theirs.clone()), ..rewrite.clone() }, own),
            ("paid by the SSF wallet", NodePublishMark { payer: Some(money().hex()), ..rewrite.clone() }, own),
            ("naming no payer", NodePublishMark { payer: None, ..rewrite.clone() }, own),
            ("our key is another now", rewrite.clone(), theirs.as_str()),
        ] {
            assert!(lease.spent_once(&once.coin_id()), "{what}: the records alone would tell it");
            assert_eq!(listing_word(&lease, &m, own_burner, other_spend()), (other_spend(), None), "{what}");
        }
        // Every other word on that mark passes through as it came. One that
        // already reads dead to another copy (the last) still names the
        // coin; the others name none.
        for word in [
            None,
            Some((Pending, false)),
            Some((Pending, true)),
            Some((Confirmed { height: 1000, seen_at: Some(1001) }, false)),
            Some((Dead(DEAD_DROPPED), false)),
            Some((Dead(DEAD_DISH_CLAIMED), false)),
            Some((Dead(DEAD_FOREIGN), false)),
        ] {
            let through = (word.clone(), word.as_ref().and_then(|(standing, _)| standing.is_foreign().then_some(once.coin_id())));
            assert_eq!(listing_word(&lease, &rewrite, own, word), through);
        }
        // Coins the records do not hold as one spend's alone: two spends of
        // ours, the SSF wallet's, a coin never parked, and the dish coin of
        // a write as this version makes it, judged by two coins.
        for (what, m) in [
            ("two spends of ours", mark(twice.coin_id(), Some(twice.coin_id()))),
            ("the SSF wallet's coin", mark(wallet.coin_id(), None)),
            ("a coin the lease never parked", mark(Bytes32::new([7u8; 32]), None)),
            ("a write as this version makes it: g and the dish coin", mark(g.coin_id(), Some(dish.coin_id()))),
            ("two coins, the parked one recorded once", mark(g.coin_id(), Some(once.coin_id()))),
            ("a mark that names no coin", NodePublishMark { payer: Some(burner().hex()), ..Default::default() }),
            ("a malformed coin", NodePublishMark { coin_id: "zz".into(), payer: Some(burner().hex()), ..Default::default() }),
        ] {
            assert_eq!(m.payer.as_deref(), Some(own), "{what}: our key paid for it");
            assert_eq!(listing_word(&lease, &m, own, other_spend()), (other_spend(), None), "{what}");
        }
        assert!(lease.spent_once(&g.coin_id()), "g is recorded once, but a write is not judged by it");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The readout under the pause for another copy (stage 4 design §10):
    /// the pause's words take the text and the held state stays; with no
    /// pause the readout is untouched.
    #[test]
    fn the_pause_for_another_copy_takes_the_readouts_text_and_keeps_its_hold() {
        use foreign_pause::{PAUSED_NEXT_EDITION_WORDS, PAUSED_TWO_HOURS_WORDS};
        let readouts = [
            (None, ListingHold::Nothing),
            (Some("push_tx rejected".to_string()), ListingHold::Nothing),
            (Some(LISTING_SLOT_WORDS.to_string()), ListingHold::LastEra),
            (Some("held".to_string()), ListingHold::Unlanded),
        ];
        for readout in readouts {
            assert_eq!(paused_readout(None, readout.clone()), readout);
            assert_eq!(paused_readout(Some(Paused::TwoHours { until: 9 }), readout.clone()), (Some(PAUSED_TWO_HOURS_WORDS.to_string()), readout.1));
            assert_eq!(paused_readout(Some(Paused::UntilNextEra), readout.clone()), (Some(PAUSED_NEXT_EDITION_WORDS.to_string()), readout.1));
        }
        // What the arms ask each tick: nothing with no era agreed, and the
        // pause that holds otherwise.
        let mut pause = ForeignPause::in_memory();
        assert_eq!(paused_now(&mut pause, Some(7), 1_000), None);
        assert!(pause.note(7, 1_000, Bytes32::new([1u8; 32])));
        assert_eq!(paused_now(&mut pause, None, 1_000), None, "no era agreed: nothing is asked");
        assert_eq!(paused_now(&mut pause, Some(7), 1_000), Some(Paused::TwoHours { until: 1_000 + foreign_pause::FOREIGN_PAUSE_SECS }));
        let over = 1_000 + foreign_pause::FOREIGN_PAUSE_SECS;
        assert!(paused_now(&mut pause, Some(7), over).is_some(), "held until the lease's watch is afresh");
        assert!(renew_watch(&WalletLease::new(), &mut pause, over));
        assert_eq!(paused_now(&mut pause, Some(7), over), None);
        // Counted while the clock stood a day ahead: asked with the clock
        // right again, the two hours run from now, and the watch is not
        // due until they end.
        let (mut ahead, mut renewing) = (ForeignPause::in_memory(), ForeignPause::in_memory());
        for pause in [&mut ahead, &mut renewing] {
            assert!(pause.note(7, 1_000 + 24 * 3600, Bytes32::new([2u8; 32])));
        }
        let from_now = Some(Paused::TwoHours { until: over });
        assert_eq!(paused_now(&mut ahead, Some(7), 1_000), from_now);
        assert!(!renew_watch(&WalletLease::new(), &mut renewing, 1_000));
        assert_eq!(renewing.holds(7, over - 1), from_now, "the watch's asker keeps the clock too");
        assert!(renew_watch(&WalletLease::new(), &mut renewing, over));
    }

    /// A listing's write stopped for a spend by another copy of this station
    /// (stage 4 design §10) is told apart from every wait and failure: it is
    /// no wait, its line names no retry and no coin, and the coin it stopped
    /// for is found however deep the error is wrapped.
    #[test]
    fn a_write_stopped_for_another_copys_spend_is_no_wait_and_names_no_retry() {
        let coin = Bytes32::new([0x5a; 32]);
        let stopped = anyhow::Error::from(claim_write::ForeignSpend { coin });
        let wrapped = anyhow::Error::from(claim_write::ForeignSpend { coin }).context("presence");
        for e in [&stopped, &wrapped] {
            assert_eq!(foreign_spend(e), Some(coin));
            assert!(!is_typed_wait(e) && !spaced(e) && !dish_dry(e) && push_refused(e).is_none(), "neither a wait nor a refusal");
            let line = listing_failure_line(7, e);
            assert!(line.starts_with("⛓️ ChiaHub presence: the era 7 listing was not written: "), "{line}");
            assert!(!line.contains("retry") && !line.contains(&hex::encode(coin)), "{line}");
            assert!(!format!("{e:?}").contains(&hex::encode(coin)), "its Debug names no coin");
        }
        for other in [anyhow!("push_tx rejected"), anyhow::Error::from(claim_write::BurnerWait::Held), anyhow::Error::from(claim_write::AlreadyKnocked)] {
            assert_eq!(foreign_spend(&other), None, "{other:#}");
        }
        let held = anyhow::Error::from(claim_write::BurnerWait::Held);
        assert!(listing_failure_line(7, &held).contains("(retry in 5 min)"), "a wait keeps its retry");
    }

    /// Stage 4 design §10, the gates: a pause for another copy of this
    /// station holds a listing that is due and a knock arm that is open,
    /// and with no pause each goes out exactly when it did before.
    #[test]
    fn a_pause_for_another_copy_holds_a_due_listing_and_an_open_knock_arm_and_nothing_else_changes() {
        let pauses = [Some(Paused::TwoHours { until: 9 }), Some(Paused::UntilNextEra)];
        let steps = [
            ListingStep::Write,
            ListingStep::Idle,
            ListingStep::Wait(ListingWait::Slot),
            ListingStep::Wait(ListingWait::LateStart),
            ListingStep::Wait(ListingWait::Change),
            ListingStep::HeldByHint(PaidBy::Money),
            ListingStep::HeldByHint(PaidBy::Burner),
        ];
        let mut due_once = 0;
        for step in steps {
            for retry_ok in [false, true] {
                let before = step == ListingStep::Write && retry_ok;
                assert_eq!(listing_due(step, retry_ok, None), before, "{step:?} {retry_ok}");
                due_once += usize::from(before);
                for paused in pauses {
                    assert!(!listing_due(step, retry_ok, paused), "{step:?} {retry_ok} {paused:?}");
                }
            }
        }
        assert_eq!(due_once, 1, "one row of the table writes");
        // The knock arm: a peak mid-era, none, and one in the era's guard.
        let (mid, guarded) = (5 * ERA_BLOCKS + 100, 6 * ERA_BLOCKS - 1);
        assert!(!era_guard(mid) && era_guard(guarded));
        let mut open_once = 0;
        for waiting in [false, true] {
            for peak in [0, mid, guarded] {
                for paced in [false, true] {
                    let before = waiting && peak == mid && paced;
                    assert_eq!(knock_arm_open(waiting, peak, paced, None), before, "{waiting} {peak} {paced}");
                    open_once += usize::from(before);
                    for paused in pauses {
                        assert!(!knock_arm_open(waiting, peak, paced, paused), "{waiting} {peak} {paced} {paused:?}");
                    }
                }
            }
        }
        assert_eq!(open_once, 1, "one row of the table knocks");
    }

    /// Stage 4 design §10, the verdict's side as the heartbeat runs it: a
    /// rewrite lost to another copy of this station is counted on the pause
    /// by its coin, once, in the era the chain is in; any other word counts
    /// nothing; and the log's next words wait for the pause only while one
    /// holds.
    #[test]
    fn a_listing_lost_to_another_copy_is_counted_on_the_pause_by_its_coin_and_no_other_verdict_is() {
        use crate::chia_resolve::{WriteStanding, DEAD_DROPPED, DEAD_FOREIGN, DEAD_OTHER_SPEND};
        use foreign_pause::FOREIGN_PAUSE_SECS;
        use WriteStanding::{Dead, Pending};
        let (dir, path) = lease_folder("listing-verdict");
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let (first, second, twice) = (coin_at(burner(), 3), coin_at(burner(), 4), coin_at(burner(), 5));
        for coin in [first, second, twice, twice] {
            let parking = lease.park_with_bundle([(coin.coin_id(), 900)], &spending(&[coin]), burner()).unwrap();
            lease.release(&[parking.spend]);
        }
        let (ours, theirs) = (burner().hex(), beacon().hex());
        let own = ours.as_str();
        let rewrite =
            |coin: Coin| NodePublishMark { coin_id: hex::encode(coin.coin_id()), parked: hex::encode(coin.coin_id()), payer: Some(burner().hex()), ..Default::default() };
        let other_spend = || Some((Dead(DEAD_OTHER_SPEND), false));
        let (era, t0) = (7u64, 1_700_000_000u64);
        let two_hours = Some(Paused::TwoHours { until: t0 + FOREIGN_PAUSE_SECS });
        let mut pause = ForeignPause::in_memory();
        // Nothing is counted for a word that is not a loss to another copy.
        for (what, mark, own_burner, word) in [
            ("pending", rewrite(first), own, Some((Pending, false))),
            ("dropped", rewrite(first), own, Some((Dead(DEAD_DROPPED), false))),
            ("the chain could not be asked", rewrite(first), own, None),
            ("two spends of ours on the coin", rewrite(twice), own, other_spend()),
            // A write made before the contact key or the wallet was
            // replaced: another key paid for it, and no pause is raised
            // under the keys of now for whoever still holds that one.
            ("a mark another key paid for", NodePublishMark { payer: Some(theirs.clone()), ..rewrite(first) }, own, other_spend()),
            ("our key is another now", rewrite(first), theirs.as_str(), other_spend()),
        ] {
            assert_eq!(listing_verdict(&lease, &mut pause, &mark, own_burner, word.clone(), era, t0), (word, false), "{what}");
            assert_eq!(pause.holds(era, t0), None, "{what}");
        }
        // The loss: retold, and counted as the era's first.
        assert_eq!(listing_verdict(&lease, &mut pause, &rewrite(first), own, other_spend(), era, t0), (Some((Dead(DEAD_FOREIGN), false)), true));
        assert_eq!(pause.holds(era, t0), two_hours);
        // The same coin judged again, as on a tick before the mark is void:
        // still a loss, and counted no second time, during the two hours or
        // after them.
        assert!(listing_verdict(&lease, &mut pause, &rewrite(first), own, other_spend(), era, t0 + 60).1);
        assert_eq!(pause.holds(era, t0 + 60), two_hours);
        assert!(listing_verdict(&lease, &mut pause, &rewrite(first), own, other_spend(), era, t0 + FOREIGN_PAUSE_SECS).1);
        assert!(renew_watch(&lease, &mut pause, t0 + FOREIGN_PAUSE_SECS));
        assert_eq!(pause.holds(era, t0 + FOREIGN_PAUSE_SECS), None, "the two hours are over, and the coin is not counted again");
        // What the log says comes next: the pause, only while one holds.
        let waits = "its next write waits for the pause to end";
        let again = "writing it again";
        assert_eq!(after_void_words(true, two_hours, true), waits);
        assert_eq!(after_void_words(true, Some(Paused::UntilNextEra), false), waits);
        assert_eq!(after_void_words(true, None, true), again, "lost, but its pause is over: written again");
        assert_eq!(after_void_words(false, two_hours, true), again, "dead for another reason while a pause holds");
        let last_era = after_void_words(false, None, false);
        assert!(last_era.starts_with("this edition's listing is due at once"), "{last_era}");
        assert_eq!(after_void_words(true, None, false), last_era);
        // A write made before the two hours ended and learned lost after
        // them (the node was off meanwhile) was lost in the same time: a
        // loss, and no second count, in this era or the next.
        let early = coin_at(burner(), 6);
        let parking = lease.park_with_bundle([(early.coin_id(), 900)], &spending(&[early]), burner()).unwrap();
        lease.release(&[parking.spend]);
        let made_before = NodePublishMark { last_at: t0 + FOREIGN_PAUSE_SECS - 1, ..rewrite(early) };
        assert!(listing_verdict(&lease, &mut pause, &made_before, own, other_spend(), era + 1, t0 + FOREIGN_PAUSE_SECS + 30).1);
        assert_eq!(pause.holds(era, t0 + FOREIGN_PAUSE_SECS + 30), None);
        assert_eq!(pause.holds(era + 1, t0 + FOREIGN_PAUSE_SECS + 30), None);
        // Another write, made after the two hours and lost: the era's second.
        let made_after = NodePublishMark { last_at: t0 + FOREIGN_PAUSE_SECS, ..rewrite(second) };
        assert!(listing_verdict(&lease, &mut pause, &made_after, own, other_spend(), era, t0 + FOREIGN_PAUSE_SECS + 60).1);
        assert_eq!(pause.holds(era, t0 + FOREIGN_PAUSE_SECS + 60), Some(Paused::UntilNextEra));
        assert_eq!(pause.holds(era + 1, t0 + FOREIGN_PAUSE_SECS + 60), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §10, the writer's side as the heartbeat runs it: a
    /// write stopped for another copy's spend is counted on the pause by the
    /// coin it stopped for and keeps no failure text; every other failure
    /// keeps its words and counts nothing.
    #[test]
    fn a_write_stopped_for_another_copy_is_counted_on_the_pause_and_keeps_no_failure_text() {
        use foreign_pause::FOREIGN_PAUSE_SECS;
        let (era, t0) = (7u64, 1_700_000_000u64);
        let mut pause = ForeignPause::in_memory();
        // Other failures: their words, as before, and nothing counted.
        let held = anyhow::Error::from(claim_write::BurnerWait::Held);
        let refused = anyhow!("push_tx rejected");
        for (e, last_week) in [(&held, false), (&held, true), (&refused, false), (&refused, true)] {
            assert_eq!(listing_not_written(&mut pause, e, last_week, era, t0), Some(listing_failure_words(e, last_week)));
        }
        assert_eq!(pause.holds(era, t0), None);
        // The stop, however deep it is wrapped.
        let coin = Bytes32::new([0x5a; 32]);
        let stopped = anyhow::Error::from(claim_write::ForeignSpend { coin }).context("presence");
        assert_eq!(listing_not_written(&mut pause, &stopped, true, era, t0), None, "the pause's words take the readout");
        assert_eq!(pause.holds(era, t0), Some(Paused::TwoHours { until: t0 + FOREIGN_PAUSE_SECS }));
        // The same coin stopped for again (a restart that lost the lease's
        // save of the telling): no text, and no second count.
        assert_eq!(listing_not_written(&mut pause, &stopped, true, era, t0 + FOREIGN_PAUSE_SECS), None);
        assert!(renew_watch(&WalletLease::new(), &mut pause, t0 + FOREIGN_PAUSE_SECS));
        assert_eq!(pause.holds(era, t0 + FOREIGN_PAUSE_SECS), None);
        // Another coin after the two hours: the era's second.
        let again = anyhow::Error::from(claim_write::ForeignSpend { coin: Bytes32::new([0x5b; 32]) });
        assert_eq!(listing_not_written(&mut pause, &again, false, era, t0 + FOREIGN_PAUSE_SECS + 1), None);
        assert_eq!(pause.holds(era, t0 + FOREIGN_PAUSE_SECS + 1), Some(Paused::UntilNextEra));
    }

    /// Stage 4 design §10: one episode of another copy is one time. When
    /// the two hours end, the lease's watch starts afresh, once: the next
    /// look adopts what the other copy spent while the pause ran and tells
    /// of none of it, the records it held stay, and only a spend after that
    /// look is told of, and counted as the era's second.
    #[test]
    fn when_the_two_hours_end_the_watch_starts_afresh_once_and_what_was_spent_meanwhile_is_not_counted_again() {
        use foreign_pause::FOREIGN_PAUSE_SECS;
        let (dir, path) = lease_folder("renew-watch");
        let pause_path = dir.join(FOREIGN_PAUSE_FILE);
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let id = |n: u8| Bytes32::new([n; 32]);
        let ours = coin_at(burner(), 3);
        let parking = lease.park_with_bundle([(ours.coin_id(), 900)], &spending(&[ours]), burner()).unwrap();
        lease.release(&[parking.spend]);
        let (era, t0) = (7u64, 1_700_000_000u64);
        let mut pause = ForeignPause::load(&pause_path, "5c");
        // Nothing counted: nothing is due, and the watch is not touched.
        assert_eq!(lease.foreign_spends(&[ours.coin_id()]), vec![], "the first look");
        assert!(!renew_watch(&lease, &mut pause, t0));
        assert!(lease_file(&path).own_watching);
        // The other copy spends: told, counted, two hours.
        assert_eq!(lease.foreign_spends(&[ours.coin_id(), id(7)]), vec![id(7)]);
        assert!(pause.note(era, t0, id(7)));
        for during in [t0, t0 + 1, t0 + FOREIGN_PAUSE_SECS - 1] {
            assert!(!renew_watch(&lease, &mut pause, during), "not while the two hours run");
        }
        assert!(lease_file(&path).own_watching);
        // They end: afresh, saved by both, and once.
        let records = lease_file(&path).own_spends.len();
        let over = t0 + FOREIGN_PAUSE_SECS;
        assert_eq!(pause.holds(era, over), Some(Paused::TwoHours { until: over }), "the pause holds until the watch is afresh");
        assert!(renew_watch(&lease, &mut pause, over));
        let file = lease_file(&path);
        assert!(!file.own_watching, "the lease's file says the next look is a first one");
        assert_eq!(file.own_spends.len(), records, "what the records hold stays");
        assert!(lease.spent_once(&ours.coin_id()));
        assert!(!renew_watch(&lease, &mut pause, over) && !renew_watch(&lease, &mut pause, over + 600), "done once");
        assert!(!ForeignPause::load(&pause_path, "5c").watch_due(over), "and not again after a restart");
        // What the other copy spent meanwhile is adopted, not told of.
        assert_eq!(lease.foreign_spends(&[ours.coin_id(), id(7), id(8), id(9)]), vec![]);
        assert_eq!(pause.holds(era, over), None);
        // A spend of its own after that look is the era's second.
        assert_eq!(lease.foreign_spends(&[ours.coin_id(), id(7), id(8), id(9), id(10)]), vec![id(10)]);
        assert!(pause.note(era, over + 600, id(10)));
        assert_eq!(pause.holds(era, over + 600), Some(Paused::UntilNextEra));
        assert!(!renew_watch(&lease, &mut pause, over + 600), "nothing to renew for a pause until the next era");
        // A stop between the lease's fresh watch and the pause's record of
        // it: done once more at the next start, never left undone.
        let (lease_b_path, pause_b_path) = (dir.join("b.json"), dir.join("b-pause.json"));
        let lease_b = WalletLease::new();
        lease_b.restore(&lease_b_path, money());
        assert_eq!(lease_b.foreign_spends(&[]), vec![]);
        let mut pause_b = ForeignPause::load(&pause_b_path, "5c");
        assert!(pause_b.note(era, t0, id(7)));
        lease_b.watch_afresh().unwrap();
        assert_eq!(lease_b.foreign_spends(&[id(8)]), vec![], "the fresh look, before the stop");
        assert!(lease_file(&lease_b_path).own_watching);
        let mut restarted = ForeignPause::load(&pause_b_path, "5c");
        assert!(renew_watch(&lease_b, &mut restarted, over), "the pause never recorded it: done once more");
        assert!(!lease_file(&lease_b_path).own_watching);
        // A fresh watch the lease cannot save is not taken as done: a
        // restart would look with the old watch and count the same time
        // again. The pause holds, and it is asked again until it is saved.
        let gone = dir.join("gone");
        let (lease_c, mut pause_c) = (WalletLease::new(), ForeignPause::in_memory());
        lease_c.restore(&gone.join("wallet_lease.json"), money());
        assert!(pause_c.note(era, t0, id(7)));
        assert!(!renew_watch(&lease_c, &mut pause_c, over), "the lease's folder is gone: nothing saved");
        assert_eq!(pause_c.holds(era, over + 3600), Some(Paused::TwoHours { until: over }), "so the pause holds, however long");
        assert!(!listing_due(ListingStep::Write, true, pause_c.holds(era, over + 3600)));
        std::fs::create_dir_all(&gone).unwrap();
        assert!(renew_watch(&lease_c, &mut pause_c, over + 3660), "saved at a later tick");
        assert!(!lease_file(&gone.join("wallet_lease.json")).own_watching);
        assert_eq!(pause_c.holds(era, over + 3660), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The text a pause is bound to ([`pause_keys`]): one for the same
    /// words, contact key and network, another for any other, and never an
    /// address.
    #[test]
    fn a_pause_is_bound_to_the_words_the_contact_key_and_the_network_and_names_no_address() {
        use crate::chia_burner::{BurnerRoot, MoneyKey};
        let root = |seed: u8, net| BurnerRoot::of(&MoneyKey::new(SecretKey::from_seed(&[seed; 32])), net);
        let (ck, other_ck) = ([17u8; 32], [18u8; 32]);
        let keys = pause_keys(&root(9, T11), &ck);
        assert_eq!(keys, pause_keys(&root(9, T11), &ck), "the same every run");
        assert_ne!(keys, pause_keys(&root(9, T11), &other_ck), "another contact key");
        assert_ne!(keys, pause_keys(&root(10, T11), &ck), "other words");
        assert_ne!(keys, pause_keys(&root(9, crate::chia_network::ChiaNet::Mainnet), &ck), "another network");
        let address = root(9, T11).presence(&ck, u64::MAX).puzzle_hash();
        assert_eq!(keys, hex::encode(blake3::derive_key("ssf-chia-foreign-pause-keys-v1", &address.to_vec())), "a digest of the listing address of an era no chain reaches");
        assert_eq!(keys.len(), 64);
        assert_ne!(keys, hex::encode(address), "not the address itself");
        assert_ne!(keys, hex::encode(blake3::derive_key("ssf-chia-foreign-pause-keys-v1", &root(9, T11).presence(&ck, 0).puzzle_hash().to_vec())), "nor of era 0's, a live key on a new chain");
    }

    /// Stage 4 design §4.4 with #272 review round 10: the payer goes wherever
    /// the bundle goes — settling when the spend is included, back into the
    /// parking when its block goes, forgotten with the spend once it is
    /// settled — and a re-parked spend none of whose coins is free leaves
    /// neither.
    #[tokio::test]
    async fn a_payer_rides_its_spend_through_settling_and_parking_again() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_knock::SETTLED_DEPTH;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-payer-rides-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let ours = Coin::new(Bytes32::new([32u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let listing = |spent: Option<u32>, judged_at: Option<u32>| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at,
            }])
        };
        let on_disk = || serde_json::from_slice::<LeaseFile>(&std::fs::read(&path).unwrap()).unwrap();
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let parking = lease.park_with_bundle_at([(id, 900)], Some((&bundle, beacon())), t0).unwrap();
        // Included: settling with its bundle and its payer, in the file too.
        let t1 = t0 + RECONCILE_GRACE;
        lease.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(lease.is_settling(&id));
        assert!(!lease.outgoing_pending_for(beacon()), "settling is not spending, for its payer as for the global check");
        let file = on_disk();
        assert!(file.bundles.is_empty());
        assert_eq!((file.settling.len(), file.settling[0].payer.clone()), (1, Some(beacon().hex())), "the payer is kept settling with its bundle");
        // Across a restart, the block gone: parked again under its own number,
        // bundle and payer.
        let again = WalletLease::new();
        again.restore(&path, money());
        again.reconcile_at(T11, &listing(None, Some(1000)), t1).await;
        assert!(again.is_parked(&id));
        assert!(again.outgoing_pending_for(beacon()) && !again.outgoing_pending_for(money()), "parked again, it holds its own payer's writes alone");
        let file = on_disk();
        assert_eq!(
            file.bundles.iter().map(|b| (b.spend, b.payer.clone())).collect::<Vec<_>>(),
            vec![(parking.spend, Some(beacon().hex()))],
            "the payer goes back into the parking with the bundle"
        );
        // Landed again: settling anew, the payer carried from the parking …
        let t2 = t1 + RECONCILE_GRACE;
        again.reconcile_at(T11, &listing(Some(1005), Some(1006)), t2).await;
        assert!(again.is_settling(&id));
        assert_eq!(on_disk().settling[0].payer, Some(beacon().hex()));
        // … and settled SETTLED_DEPTH deep: forgotten, its payer with it.
        again.reconcile_at(T11, &listing(Some(1005), Some(1005 + SETTLED_DEPTH)), t2).await;
        assert!(!again.is_taken(&id) && !again.outgoing_pending_for(beacon()));
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("payer"), "no payer outlives its spend: {text}");
        // A newer spend, of another payer, took the coin meanwhile: the old
        // spend parked again finds no coin free, and leaves neither bundle nor
        // payer (no bundle parks no coin, round 10).
        let raced = WalletLease::new();
        raced.park_with_bundle_at([(id, 900)], Some((&bundle, beacon())), t0).unwrap();
        raced.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        let newer = raced.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t1).unwrap();
        raced.reconcile_at(T11, &listing(None, Some(1000)), t1).await;
        assert!(raced.is_parked(&id) && !raced.is_settling(&id));
        assert_eq!(
            raced.snapshot().bundles.iter().map(|b| (b.spend, b.payer.clone())).collect::<Vec<_>>(),
            vec![(newer.spend, Some(money().hex()))],
            "the newer marker stands with its own payer"
        );
        assert!(raced.outgoing_pending_for(money()) && !raced.outgoing_pending_for(beacon()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4: "a parking without the field counts as the money
    /// address". The file an older node wrote — a spend parked with its
    /// bundle (S-0 step 2), one parked before bundles were kept (no bundle,
    /// no height), a TAKE with the marker, a settling spend — loads, and
    /// every spend in it is the wallet's own, the one the restore named; no
    /// save fills a payer in.
    #[tokio::test]
    async fn a_lease_file_without_payers_loads_and_its_spends_count_as_the_money_address() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-no-payers-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let (give, old, take) = (Bytes32::new([41u8; 32]), Bytes32::new([42u8; 32]), Bytes32::new([43u8; 32]));
        let settled = Coin::new(Bytes32::new([44u8; 32]), Bytes32::new([2u8; 32]), 1);
        let bundle = hex::encode(SpendBundle::new(vec![], Signature::default()).to_bytes().unwrap());
        let (give_hex, old_hex, take_hex, settled_hex) = (hex::encode(give), hex::encode(old), hex::encode(take), hex::encode(settled.coin_id()));
        let text = format!(
            r#"{{"v":1,"spends":4,"parked":[{{"coin":"{give_hex}","spend":1,"seen_at":900}},{{"coin":"{old_hex}","spend":2}},{{"coin":"{take_hex}","spend":3,"seen_at":900}}],"incoming":"{take_hex}","bundles":[{{"spend":1,"bundle":"{bundle}"}},{{"spend":3,"bundle":"{bundle}"}}],"settling":[{{"spend":4,"spent_at":1000,"coins":[{{"coin":"{settled_hex}","seen_at":900}}],"bundle":"{bundle}"}}]}}"#
        );
        std::fs::write(&path, &text).unwrap();
        let on_disk = || std::fs::read_to_string(&path).unwrap();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        assert!(lease.ensure_open().is_ok(), "a file without payers loads");
        assert!(lease.is_parked(&give) && lease.is_parked(&old) && lease.is_parked(&take) && lease.is_settling(&settled.coin_id()));
        assert!(lease.incoming_pending(), "the TAKE still lands");
        assert!(lease.outgoing_pending());
        assert!(lease.outgoing_pending_for(money()), "its spends are the money address's");
        assert!(!lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(burner()), "…and no other payer's");
        // A change saves the file, and no payer is filled in: the file
        // round-trips as the older node wrote it.
        lease.release(&[1]);
        assert!(!on_disk().contains("payer"), "{}", on_disk());
        assert!(lease.outgoing_pending_for(money()), "the spend parked with no bundle, so with no payer, is the money address's");
        assert!(!lease.outgoing_pending_for(beacon()));
        // Its block gone, the settling spend is parked again: still the
        // money address's.
        let gone = Scripted::new(vec![CoinListing {
            records: vec![CoinRecord { coin: settled, confirmed_block_index: 900, spent: false, spent_block_index: 0 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1000),
        }]);
        lease.reconcile_at(T11, &gone, Instant::now()).await;
        assert!(lease.is_parked(&settled.coin_id()), "parked again");
        lease.release(&[2]);
        assert!(lease.outgoing_pending_for(money()) && !lease.outgoing_pending_for(beacon()), "parked again, it is the money address's");
        assert!(!on_disk().contains("payer"), "{}", on_disk());
        // With only the TAKE left parked, it is left out by the global check
        // and by the money address's own alike.
        lease.release(&[4]);
        assert!(lease.is_parked(&take) && lease.incoming_pending());
        assert!(!lease.outgoing_pending() && !lease.outgoing_pending_for(money()) && !lease.outgoing_pending_for(beacon()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4: the field is additive and the file stays version
    /// 1; any other version still seals, as it always did (round 21), payers
    /// or not.
    #[test]
    fn the_lease_file_stays_version_1_and_a_version_2_file_still_seals() {
        let path = std::env::temp_dir().join(format!("ssf-lease-payer-v1-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let id = Bytes32::new([51u8; 32]);
        let lease = WalletLease::new();
        lease.restore(&path, money());
        lease.park_with_bundle([id], &SpendBundle::new(vec![], Signature::default()), beacon()).unwrap();
        let snapshot = lease.snapshot();
        assert_eq!((snapshot.v, snapshot.bundles[0].payer.clone()), (1, Some(beacon().hex())));
        let mut v2 = serde_json::to_value(&snapshot).unwrap();
        v2["v"] = serde_json::Value::from(2);
        let bytes = serde_json::to_vec(&v2).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        let sealed = WalletLease::new();
        sealed.restore(&path, money());
        assert!(matches!(sealed.ensure_open(), Err(LeaseError::Sealed(why)) if why.contains("version 2")));
        assert!(!sealed.is_taken(&id) && !sealed.outgoing_pending_for(beacon()));
        assert_eq!(std::fs::read(&path).unwrap(), bytes, "left for recovery");
        let _ = std::fs::remove_file(&path);
    }

    /// Stage 4 design §4.4 with #245 review rounds 19 and 21: a payer that is
    /// not 32 bytes of hex, on a parked spend's bundle or on a settling spend,
    /// seals the lease, checked with the rest of the file before anything is
    /// taken, and the file is left for recovery. The control: the same file
    /// with a well-formed payer loads.
    #[test]
    fn a_malformed_payer_seals_the_lease() {
        let path = std::env::temp_dir().join(format!("ssf-lease-payer-malformed-{}.json", std::process::id()));
        let one = Bytes32::new([1u8; 32]);
        let coin = hex::encode(one);
        let bundle = hex::encode(SpendBundle::new(vec![], Signature::default()).to_bytes().unwrap());
        let parked = |payer: &str| {
            format!(r#"{{"v":1,"spends":1,"parked":[{{"coin":"{coin}","spend":1}}],"bundles":[{{"spend":1,"bundle":"{bundle}","payer":"{payer}"}}]}}"#)
        };
        let settling = |payer: &str| {
            format!(r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":5,"coins":[{{"coin":"{coin}"}}],"bundle":"{bundle}","payer":"{payer}"}}]}}"#)
        };
        // A file shape: the file's text around a payer, and where the seal names it.
        type Shape<'a> = (&'a dyn Fn(&str) -> String, &'a str);
        let shapes: [Shape<'_>; 2] = [(&parked, "for spend #1"), (&settling, "for settling spend #1")];
        let too_long = hex::encode([0xa0u8; 33]);
        for (file, what) in shapes {
            for bad in ["zz", "a0a0", too_long.as_str()] {
                let text = file(bad);
                std::fs::write(&path, &text).unwrap();
                let sealed = WalletLease::new();
                sealed.restore(&path, money());
                let Err(LeaseError::Sealed(why)) = sealed.ensure_open() else { panic!("{text}: not sealed") };
                assert!(why.contains("malformed payer") && why.contains(what), "{why}");
                assert!(!sealed.is_taken(&one) && !sealed.holds_spend(1), "nothing of the file is taken: {text}");
                assert!(matches!(sealed.park([one]), Err(LeaseError::Sealed(_))));
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text, "left for recovery");
            }
            std::fs::write(&path, file(&beacon().hex())).unwrap();
            let open = WalletLease::new();
            open.restore(&path, money());
            assert!(open.ensure_open().is_ok() && open.holds_spend(1), "{what}: a well-formed payer loads");
        }
        let _ = std::fs::remove_file(&path);
    }

    /// The lease file's records as they stood before payers were filed
    /// (origin/main at 2dd11e34, before stage 4 PR 7): the same serde
    /// attributes, and no `payer`. An older node reads this build's file into
    /// these, and writes them back.
    mod before_payers {
        #[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
        pub(super) struct LeaseFile {
            pub(super) v: u32,
            pub(super) spends: u64,
            pub(super) parked: Vec<ParkedCoin>,
            #[serde(default, skip_serializing_if = "Option::is_none")]
            pub(super) incoming: Option<String>,
            #[serde(default, skip_serializing_if = "Vec::is_empty")]
            pub(super) bundles: Vec<ParkedBundle>,
            #[serde(default, skip_serializing_if = "Vec::is_empty")]
            pub(super) settling: Vec<SettlingSpend>,
        }

        #[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
        pub(super) struct SettlingSpend {
            pub(super) spend: u64,
            pub(super) spent_at: u32,
            pub(super) coins: Vec<SettlingCoin>,
            pub(super) bundle: String,
        }

        #[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
        pub(super) struct SettlingCoin {
            pub(super) coin: String,
            #[serde(default, skip_serializing_if = "Option::is_none")]
            pub(super) seen_at: Option<u32>,
        }

        #[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
        pub(super) struct ParkedCoin {
            pub(super) coin: String,
            pub(super) spend: u64,
            #[serde(default, skip_serializing_if = "Option::is_none")]
            pub(super) seen_at: Option<u32>,
        }

        #[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq, Eq)]
        pub(super) struct ParkedBundle {
            pub(super) spend: u64,
            pub(super) bundle: String,
        }
    }

    /// What an older node keeps of a lease file this build wrote: everything
    /// but the payers.
    fn without_payers(file: &LeaseFile) -> before_payers::LeaseFile {
        use before_payers as old;
        old::LeaseFile {
            v: file.v,
            spends: file.spends,
            parked: file.parked.iter().map(|c| old::ParkedCoin { coin: c.coin.clone(), spend: c.spend, seen_at: c.seen_at }).collect(),
            incoming: file.incoming.clone(),
            bundles: file.bundles.iter().map(|b| old::ParkedBundle { spend: b.spend, bundle: b.bundle.clone() }).collect(),
            settling: file
                .settling
                .iter()
                .map(|s| old::SettlingSpend {
                    spend: s.spend,
                    spent_at: s.spent_at,
                    coins: s.coins.iter().map(|c| old::SettlingCoin { coin: c.coin.clone(), seen_at: c.seen_at }).collect(),
                    bundle: s.bundle.clone(),
                })
                .collect(),
        }
    }

    /// Stage 4 design §4.4 and §8 (6): an older node reads a file this build
    /// wrote — it denies no unknown field — with every coin, spend number,
    /// bundle, settling spend, the counter and the marker, and what it writes
    /// back has no payer. Restored by this build after such a rollback, every
    /// coin is still held (nothing under-parked) and every spend is the money
    /// address's: the beacon's spend among them, whose payer was lost.
    #[tokio::test]
    async fn an_older_node_reads_a_lease_file_with_payers_and_loses_nothing_it_knew() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-older-reader-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let settles = Coin::new(Bytes32::new([61u8; 32]), Bytes32::new([2u8; 32]), 1);
        let (beacons, wallets, take) = (Bytes32::new([62u8; 32]), Bytes32::new([63u8; 32]), Bytes32::new([64u8; 32]));
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        lease.park_with_bundle_at([(settles.coin_id(), 900)], Some((&bundle, beacon())), t0).unwrap();
        let included = Scripted::new(vec![CoinListing {
            records: vec![CoinRecord { coin: settles, confirmed_block_index: 900, spent: true, spent_block_index: 1000 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1001),
        }]);
        lease.reconcile_at(T11, &included, t0 + RECONCILE_GRACE).await;
        assert!(lease.is_settling(&settles.coin_id()));
        lease.park_with_bundle([(beacons, 900)], &bundle, beacon()).unwrap();
        lease.park_with_bundle([wallets], &bundle, money()).unwrap();
        lease.park_with_bundle([take], &bundle, money()).unwrap();
        lease.mark_incoming(take).unwrap();
        let written = std::fs::read(&path).unwrap();
        let ours: LeaseFile = serde_json::from_slice(&written).unwrap();
        assert!(ours.bundles.iter().all(|b| b.payer.is_some()) && ours.settling.iter().all(|s| s.payer.is_some()), "this build names every payer");
        let theirs: before_payers::LeaseFile = serde_json::from_slice(&written).unwrap();
        assert_eq!(theirs, without_payers(&ours), "an older node reads all it knew");
        assert_eq!((theirs.parked.len(), theirs.bundles.len(), theirs.settling.len(), theirs.incoming.is_some()), (3, 3, 1, true));
        let rolled_back = serde_json::to_vec_pretty(&theirs).unwrap();
        assert!(!String::from_utf8_lossy(&rolled_back).contains("payer"), "what it writes back names no payer");
        std::fs::write(&path, &rolled_back).unwrap();
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(again.ensure_open().is_ok());
        for coin in [settles.coin_id(), beacons, wallets, take] {
            assert!(again.is_taken(&coin), "every coin is still held after the rollback");
        }
        assert!(again.outgoing_pending_for(money()));
        assert!(!again.outgoing_pending_for(beacon()), "the payer lost in the rollback: the beacon's spend reads as the money address's");
        assert_eq!(again.outgoing_pending(), lease.outgoing_pending(), "the global check is the same either side of the rollback");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Forward compatibility, which the payer itself relies on: no record of
    /// the lease file denies unknown fields, so a field a later build adds, at
    /// the top or in any entry, is skipped and the file loads with every spend
    /// and payer it holds.
    #[test]
    fn a_lease_file_field_this_node_does_not_know_is_ignored() {
        let path = std::env::temp_dir().join(format!("ssf-lease-later-field-{}.json", std::process::id()));
        let (parked, settles) = (Bytes32::new([71u8; 32]), Bytes32::new([72u8; 32]));
        let (parked_hex, settles_hex, payer) = (hex::encode(parked), hex::encode(settles), beacon().hex());
        let bundle = hex::encode(SpendBundle::new(vec![], Signature::default()).to_bytes().unwrap());
        let text = format!(
            r#"{{"v":1,"spends":2,"later":1,"parked":[{{"coin":"{parked_hex}","spend":1,"later":1}}],"bundles":[{{"spend":1,"bundle":"{bundle}","payer":"{payer}","later":1}}],"settling":[{{"spend":2,"spent_at":5,"coins":[{{"coin":"{settles_hex}","later":1}}],"bundle":"{bundle}","payer":"{payer}","later":1}}]}}"#
        );
        std::fs::write(&path, &text).unwrap();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        assert!(lease.ensure_open().is_ok(), "an unknown field seals nothing");
        assert!(lease.is_parked(&parked) && lease.is_settling(&settles) && lease.holds_spend(1) && lease.holds_spend(2));
        assert!(lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(money()));
        let snapshot = lease.snapshot();
        assert_eq!((snapshot.bundles[0].payer.clone(), snapshot.settling[0].payer.clone()), (Some(payer.clone()), Some(payer)));
        let _ = std::fs::remove_file(&path);
    }

    /// Stage 4 design §4.4: "two records for one era from one payer" holds per
    /// payer. Each payer waits on its own parked spends; a spend with no payer
    /// recorded is the money address's; the TAKE is nobody's to wait for; a
    /// settling spend holds nobody until its block goes; and a lease no
    /// restore told the money address holds every payer on a payer-less
    /// parking, fail closed.
    #[tokio::test]
    async fn outgoing_pending_for_holds_each_payer_on_its_own_parked_spends() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-per-payer-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let beacons = Coin::new(Bytes32::new([81u8; 32]), Bytes32::new([2u8; 32]), 1);
        let a = beacons.coin_id();
        let (m, l, t) = (Bytes32::new([82u8; 32]), Bytes32::new([83u8; 32]), Bytes32::new([84u8; 32]));
        let listing = |spent: Option<u32>, judged_at: u32| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: beacons, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at: Some(judged_at),
            }])
        };
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let t1 = t0 + RECONCILE_GRACE;
        let lease = WalletLease::new();
        lease.restore(&path, money());
        // Parked at once: the beacon's spend (the only one due at t1), the
        // wallet's, one an older node parked with no payer, and a TAKE.
        lease.park_with_bundle_at([(a, 900)], Some((&bundle, beacon())), t0).unwrap();
        let wallets = lease.park_with_bundle_at([m], Some((&bundle, money())), t1).unwrap();
        let older = lease.park_at([l], t1).unwrap();
        lease.park_with_bundle_at([t], Some((&bundle, money())), t1).unwrap();
        lease.mark_incoming(t).unwrap();
        assert!(lease.outgoing_pending_for(beacon()) && lease.outgoing_pending_for(money()) && lease.outgoing_pending());
        assert!(!lease.outgoing_pending_for(burner()), "a payer with nothing parked waits for nothing");
        lease.release(&[wallets.spend]);
        assert!(lease.outgoing_pending_for(money()), "the spend with no payer recorded is the money address's");
        lease.release(&[older.spend]);
        assert!(!lease.outgoing_pending_for(money()), "the TAKE is left out, as the global check leaves it out");
        assert!(lease.outgoing_pending() && lease.outgoing_pending_for(beacon()), "the beacon's spend still holds the global check and its own payer");
        // The beacon's spend included: settling, which holds nobody.
        lease.reconcile_at(T11, &listing(Some(1000), 1001), t1).await;
        assert!(lease.is_settling(&a));
        assert!(!lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending());
        // Its block gone: parked again, under its payer, across a restart too.
        lease.reconcile_at(T11, &listing(None, 1000), t1).await;
        assert!(lease.is_parked(&a) && lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(money()));
        let again = WalletLease::new();
        again.restore(&path, money());
        assert!(again.outgoing_pending_for(beacon()) && !again.outgoing_pending_for(money()) && !again.outgoing_pending_for(burner()));
        // Never restored: a parking with no payer recorded holds every payer,
        // and one that names its payer holds that payer alone.
        let unnamed = WalletLease::new();
        unnamed.park_at([l], t0).unwrap();
        assert!(unnamed.outgoing_pending_for(beacon()) && unnamed.outgoing_pending_for(burner()) && unnamed.outgoing_pending_for(money()));
        let named = WalletLease::new();
        named.park_with_bundle_at([m], Some((&bundle, beacon())), t0).unwrap();
        assert!(named.outgoing_pending_for(beacon()) && !named.outgoing_pending_for(burner()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4 at the lobby dish: the dish reads as still
    /// confirming only a spend the SSF wallet pays for (or one with no payer
    /// recorded, an older node's), never a burner's or the beacon's, and
    /// never a claim's coin, which is the dish's own, landing.
    #[test]
    fn wallet_spending_counts_the_wallets_own_spends_and_no_other_keys() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-spending-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let bundle = SpendBundle::new(vec![], Signature::default());
        let empty = restored_in(&dir, "empty");
        assert!(!wallet_spending(&empty, money()), "nothing parked");
        for (name, payer, on) in [("burner", burner(), false), ("beacon", beacon(), false), ("money", money(), true)] {
            let lease = restored_in(&dir, name);
            lease.park_with_bundle_at([Bytes32::new([0x91; 32])], Some((&bundle, payer)), Instant::now()).unwrap();
            assert_eq!(wallet_spending(&lease, money()), on, "a spend the {name} pays for");
            assert!(lease.outgoing_pending(), "which the lease holds, whoever pays");
        }
        let older = restored_in(&dir, "older");
        older.park_at([Bytes32::new([0x92; 32])], Instant::now()).unwrap();
        assert!(wallet_spending(&older, money()), "a spend with no payer recorded is the wallet's");
        let claim = restored_in(&dir, "claim");
        let gift = Bytes32::new([0x93; 32]);
        claim.park_with_bundle_at([gift], Some((&bundle, money())), Instant::now()).unwrap();
        claim.mark_incoming(gift).unwrap();
        assert!(!wallet_spending(&claim, money()), "a claim's coin is the dish's, landing, not a spend of ours");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A lease restored from a file of its own in `dir`, the money address
    /// named.
    fn restored_in(dir: &std::path::Path, name: &str) -> WalletLease {
        let path = dir.join(format!("{name}.json"));
        let _ = std::fs::remove_file(&path);
        let lease = WalletLease::new();
        lease.restore(&path, money());
        lease
    }

    /// A bundle that spends one coin at `puzzle_hash`, and that coin's id:
    /// what the lease reads of a saved bundle ([`spends_at`]). Nothing runs
    /// it.
    fn spend_at(puzzle_hash: Bytes32, parent: u8) -> (SpendBundle, Bytes32) {
        let coin = Coin::new(Bytes32::new([parent; 32]), puzzle_hash, 1);
        let nil = || chia_protocol::Program::from(vec![0x80u8]);
        (SpendBundle::new(vec![CoinSpend::new(coin, nil(), nil())], Signature::default()), coin.coin_id())
    }

    /// A lease restored from a file of its own in `dir` that holds `spends`
    /// settling: for each, the height the chain spent it at, the payer filed
    /// for it, if any, and its bundle. They are numbered from 1 in order.
    fn settling_lease(dir: &std::path::Path, name: &str, spends: &[(u32, Option<Payer>, &SpendBundle)]) -> WalletLease {
        let entries: Vec<String> = spends
            .iter()
            .enumerate()
            .map(|(i, (spent_at, payer, bundle))| {
                let payer = payer.map_or(String::new(), |p| format!(r#","payer":"{}""#, p.hex()));
                let (coin, bundle) = (hex::encode([0x40 + i as u8; 32]), hex::encode(bundle.to_bytes().unwrap()));
                format!(r#"{{"spend":{},"spent_at":{spent_at},"coins":[{{"coin":"{coin}"}}],"bundle":"{bundle}"{payer}}}"#, i + 1)
            })
            .collect();
        let path = dir.join(format!("{name}.json"));
        std::fs::write(&path, format!(r#"{{"v":1,"spends":{},"parked":[],"settling":[{}]}}"#, spends.len(), entries.join(","))).unwrap();
        let lease = WalletLease::new();
        lease.restore(&path, money());
        assert!(lease.ensure_open().is_ok(), "the file loads");
        lease
    }

    /// T4's step for one payer (stage 4 design §4.3: a push that would land
    /// within 32 blocks of another payer's waits 32 to 64 blocks). A landing
    /// draws a wait once and the payer is due that many blocks after it;
    /// the same landing asked about again, an older one, or none (its
    /// record settled and gone) draws nothing and keeps the wait; a newer
    /// landing draws again from its own height and never brings the due
    /// block forward. A draw outside 32..=64 is cut to it, and the top of
    /// the height's range does not wrap. A wait that was met stays met for
    /// the landing it was drawn for, and a newer landing's wait is not met.
    #[test]
    fn a_landing_draws_a_payers_wait_once_between_32_and_64_blocks_and_a_newer_one_never_brings_it_forward() {
        let never = || -> u32 { panic!("nothing is drawn") };
        assert_eq!(spacing_due(None, None, never), None, "nothing kept, nothing landed");
        let first = spacing_due(None, Some(1000), || 40).expect("a landing draws");
        assert_eq!(first, SpacedUntil { landed: 1000, due: 1040, met: false });
        assert_eq!(spacing_due(Some(first), Some(1000), never), Some(first), "the same landing, at every tick");
        assert_eq!(spacing_due(Some(first), Some(990), never), Some(first), "an older one: a block moved down");
        assert_eq!(spacing_due(Some(first), None, never), Some(first), "its record settled and gone: the wait stands");
        assert_eq!(spacing_due(Some(first), Some(1001), || 64), Some(SpacedUntil { landed: 1001, due: 1065, met: false }), "a newer landing draws from its own height");
        let long = SpacedUntil { landed: 1000, due: 1064, met: false };
        assert_eq!(spacing_due(Some(long), Some(1001), || 32), Some(SpacedUntil { landed: 1001, due: 1064, met: false }), "and never brings the due block forward");
        let met = SpacedUntil { met: true, ..first };
        for landed in [Some(1000), Some(990), None] {
            assert_eq!(spacing_due(Some(met), landed, never), Some(met), "met, and {landed:?} asked about again: it stays met and draws nothing");
        }
        assert_eq!(spacing_due(Some(met), Some(1001), || 32), Some(SpacedUntil { landed: 1001, due: 1040, met: false }), "a newer landing's wait is not met, and never due earlier");
        for (draw, wait) in [(0, 32), (31, 32), (32, 32), (33, 33), (63, 63), (64, 64), (65, 64), (u32::MAX, 64)] {
            assert_eq!(spacing_due(None, Some(5), || draw), Some(SpacedUntil { landed: 5, due: 5 + wait, met: false }), "a draw of {draw}");
        }
        assert_eq!(spacing_due(None, Some(u32::MAX - 3), || 32).map(|k| k.due), Some(u32::MAX), "no wrap at the top");
        assert_eq!((SPACING_MIN_BLOCKS, SPACING_MAX_BLOCKS), (32, 64), "§4.3 T4");
        assert_eq!(SPACING_MIN_BLOCKS, crate::chia_knock::SETTLED_DEPTH, "a settling record lasts at least the fewest blocks");
        assert_eq!(SPACING_IN_FLIGHT_HOLD, Duration::from_secs(20 * 60), "about 20 minutes: 64 blocks at 18.75 s");
    }

    /// What T4 counts as another payer's spend (stage 4 design §4.3 and
    /// §11 row 8: one node's writes from different payers are at least 32
    /// blocks apart). Parked, each counts as in flight: a spend the SSF
    /// wallet pays for, the beacon's, one an older node parked with no
    /// bundle and no payer, and a claim into the SSF wallet. The asker's own
    /// does not, by the payer filed for it or, where that record was lost,
    /// by its saved bundle spending a coin at the asker's puzzle hash; a
    /// bundle with no payer filed that spends elsewhere is another's, fail
    /// closed. A parked spend counts for 20 minutes from its parking and no
    /// longer, though it still holds its own payer. Settling, the others'
    /// latest landing is given, the asker's own left out in both ways.
    #[test]
    fn t4_counts_every_spend_the_lease_holds_but_the_askers_own_in_flight_for_twenty_minutes_and_landed_at_its_height() {
        let dir = std::env::temp_dir().join(format!("ssf-lease-other-spends-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let t0 = Instant::now();
        let (me, mine_at) = (burner(), Bytes32::new([0xc1; 32]));
        let asks = |lease: &WalletLease, at: Instant| lease.other_spends(me, mine_at, at);
        let plain = SpendBundle::new(vec![], Signature::default());
        let coin = |n: u8| Bytes32::new([n; 32]);
        let flying = OtherSpends { in_flight: true, landed: None };

        assert_eq!(asks(&restored_in(&dir, "empty"), t0), OtherSpends::default(), "nothing held");
        for (name, payer) in [("money", money()), ("beacon", beacon())] {
            let lease = restored_in(&dir, name);
            lease.park_with_bundle_at([coin(1)], Some((&plain, payer)), t0).unwrap();
            assert_eq!(asks(&lease, t0), flying, "a spend the {name} pays for");
        }
        let own = restored_in(&dir, "own");
        own.park_with_bundle_at([coin(1)], Some((&plain, me)), t0).unwrap();
        assert_eq!(asks(&own, t0), OtherSpends::default(), "the asker's own spend is not another's");
        let older = restored_in(&dir, "older");
        older.park_at([coin(1)], t0).unwrap();
        assert_eq!(asks(&older, t0), flying, "no bundle and no payer: another's, fail closed");
        let take = restored_in(&dir, "take");
        take.park_with_bundle_at([coin(2)], Some((&plain, money())), t0).unwrap();
        take.mark_incoming(coin(2)).unwrap();
        assert_eq!(asks(&take, t0), flying, "a claim into the SSF wallet lands on the chain like any spend");

        // The payer record lost (a rollback to an older build and back):
        // the bundle itself says whose it is.
        let (at_mine, mine_coin) = spend_at(mine_at, 3);
        let (elsewhere, their_coin) = spend_at(Bytes32::new([0xd1; 32]), 4);
        for (what, bundle, parked, counted) in [("at the asker's puzzle hash", &at_mine, mine_coin, false), ("elsewhere", &elsewhere, their_coin, true)] {
            let wrote = restored_in(&dir, "wrote");
            wrote.park_with_bundle_at([parked], Some((bundle, beacon())), t0).unwrap();
            let mut file = wrote.snapshot();
            file.bundles[0].payer = None;
            let lost = WalletLease::new();
            lost.load(&file, t0).unwrap();
            assert_eq!(asks(&lost, t0).in_flight, counted, "a bundle with no payer filed that spends {what}");
        }

        // For 20 minutes from its parking, to the instant.
        let held = restored_in(&dir, "held");
        held.park_with_bundle_at([coin(5)], Some((&plain, money())), t0).unwrap();
        assert!(asks(&held, t0 + SPACING_IN_FLIGHT_HOLD - Duration::from_millis(1)).in_flight);
        assert_eq!(asks(&held, t0 + SPACING_IN_FLIGHT_HOLD), OtherSpends::default(), "stuck for 20 minutes: it holds the other payers no longer");
        assert!(held.outgoing_pending_for(money()), "and its own payer still (§10, a stuck spend)");
        let ahead = restored_in(&dir, "ahead");
        ahead.park_with_bundle_at([coin(6)], Some((&plain, money())), t0 + Duration::from_secs(5)).unwrap();
        assert!(asks(&ahead, t0).in_flight, "parked after the instant asked about: in flight");

        // Settling: the others' latest landing.
        let landed = settling_lease(&dir, "landed", &[(1000, Some(money()), &plain), (1010, Some(beacon()), &plain), (1020, Some(me), &plain), (1030, None, &at_mine)]);
        assert_eq!(asks(&landed, t0), OtherSpends { in_flight: false, landed: Some(1010) }, "the asker's own left out, by its payer and by its bundle");
        assert_eq!(landed.other_spends(beacon(), beacon().0, t0).landed, Some(1030), "for the beacon: the burner's, though no payer is filed for it");
        assert_eq!(landed.other_spends(money(), money().0, t0).landed, Some(1030));
        let unnamed = settling_lease(&dir, "unnamed", &[(1040, None, &elsewhere), (1000, Some(money()), &plain)]);
        assert_eq!(asks(&unnamed, t0).landed, Some(1040), "one with no payer filed, spending elsewhere, is another's");
        let mine_alone = settling_lease(&dir, "mine", &[(1000, Some(me), &plain)]);
        assert_eq!(asks(&mine_alone, t0), OtherSpends::default(), "a rewrite is never spaced from the payer's own last write");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// T4 on the lease (stage 4 design §4.3). A payer with only its own
    /// spend held is clear, and nothing is drawn. Behind another payer's
    /// spend in flight it is held, with no wait drawn, for 20 minutes. Once
    /// that spend has landed, its wait is drawn from the random source once,
    /// 32 to 64 blocks past the landing, and every later ask gives the same
    /// block and draws nothing; each payer draws its own. The block drawn
    /// outlives the settling record, which goes at 32 blocks deep. A later
    /// landing of another payer's holds the payer again, and its new block
    /// is never earlier. A restart forgets the draw and keeps the landing,
    /// from which it draws again, so the fewest blocks hold across it. The
    /// waits kept are bounded: past the bound the one due earliest is
    /// forgotten.
    #[tokio::test]
    async fn a_payer_is_held_behind_anothers_spend_in_flight_then_due_at_a_block_drawn_once_that_outlives_the_settling_record() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use rand::{Rng, RngCore};
        let dir = std::env::temp_dir().join(format!("ssf-lease-spacing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let plain = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let me = burner();
        let same = |a: &StdRng, b: &StdRng| a.clone().next_u64() == b.clone().next_u64();
        let mut rng = seeded(1);

        let clear = restored_in(&dir, "clear");
        clear.park_with_bundle_at([Bytes32::new([1; 32])], Some((&plain, me)), t0).unwrap();
        assert_eq!(clear.spacing(me, me.0, t0, &mut rng), Spacing::Clear, "its own spend does not space it");
        assert!(same(&rng, &seeded(1)) && clear.spacing.lock().unwrap().is_empty(), "nothing drawn or kept");

        let flying = restored_in(&dir, "flying");
        flying.park_with_bundle_at([Bytes32::new([2; 32])], Some((&plain, money())), t0).unwrap();
        assert_eq!(flying.spacing(me, me.0, t0, &mut rng), Spacing::InFlight);
        assert_eq!(flying.spacing(me, me.0, t0 + SPACING_IN_FLIGHT_HOLD - Duration::from_millis(1), &mut rng), Spacing::InFlight);
        assert_eq!(flying.spacing(me, me.0, t0 + SPACING_IN_FLIGHT_HOLD, &mut rng), Spacing::Clear, "a stuck spend holds only its own payer");
        assert_eq!(flying.spacing(money(), money().0, t0, &mut rng), Spacing::Clear, "and never spaces its own payer");
        assert!(same(&rng, &seeded(1)), "no wait is drawn for a spend that has not landed");

        // Landed at 1000: drawn once, from the random source.
        let landed = settling_lease(&dir, "landed", &[(1000, Some(money()), &plain)]);
        let Spacing::Due(due) = landed.spacing(me, me.0, t0, &mut rng) else { panic!("due at a block") };
        assert_eq!(due, 1000 + seeded(1).gen_range(SPACING_MIN_BLOCKS..=SPACING_MAX_BLOCKS), "the wait follows the random source");
        assert!((1032..=1064).contains(&due), "{due}");
        let drawn = rng.clone();
        for _ in 0..4 {
            assert_eq!(landed.spacing(me, me.0, t0, &mut rng), Spacing::Due(due), "the same block at every tick");
        }
        assert!(same(&rng, &drawn), "and nothing more drawn");
        assert_eq!(landed.spacing(money(), money().0, t0, &mut rng), Spacing::Clear, "the payer that landed is not spaced from itself");
        assert!(same(&rng, &drawn));
        let Spacing::Due(beacons) = landed.spacing(beacon(), beacon().0, t0, &mut rng) else { panic!("due at a block") };
        assert!((1032..=1064).contains(&beacons) && !same(&rng, &drawn), "each payer draws its own wait");

        // 32 blocks deep the settling record goes; the block drawn stays.
        landed.retire(&[], Vec::new(), &[], &[], &[1], t0);
        assert_eq!(landed.other_spends(me, me.0, t0), OtherSpends::default(), "settled: the lease holds the spend no longer");
        assert_eq!(landed.spacing(me, me.0, t0, &mut rng), Spacing::Due(due), "the wait drawn outlives the record");

        // The beacon's spend goes out and lands at 1010: held again, and
        // never due earlier than before.
        let beacons_coin = Coin::new(Bytes32::new([81u8; 32]), Bytes32::new([2u8; 32]), 1);
        landed.park_with_bundle_at([(beacons_coin.coin_id(), 900)], Some((&plain, beacon())), t0).unwrap();
        assert_eq!(landed.spacing(me, me.0, t0, &mut rng), Spacing::InFlight, "another's spend in flight holds it, whatever block it was due at");
        let listing = Scripted::new(vec![CoinListing {
            records: vec![CoinRecord { coin: beacons_coin, confirmed_block_index: 900, spent: true, spent_block_index: 1010 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1011),
        }]);
        landed.reconcile_at(T11, &listing, t0 + RECONCILE_GRACE).await;
        assert!(landed.is_settling(&beacons_coin.coin_id()), "landed at 1010");
        let Spacing::Due(next) = landed.spacing(me, me.0, t0, &mut rng) else { panic!("due at a block") };
        assert!(next >= due && (1042..=1074.max(due)).contains(&next), "32 to 64 blocks past the new landing, and never earlier than before: {next} after {due}");
        assert_eq!(landed.spacing(beacon(), beacon().0, t0, &mut rng), Spacing::Due(beacons), "the beacon's own landing does not move the beacon's wait");

        // A restart: the draw is forgotten, the landing is not.
        let again = WalletLease::new();
        again.restore(&dir.join("landed.json"), money());
        assert!(again.spacing.lock().unwrap().is_empty(), "this run's memory only");
        let Spacing::Due(redrawn) = again.spacing(me, me.0, t0, &mut seeded(2)) else { panic!("due at a block") };
        assert!((1042..=1074).contains(&redrawn), "drawn again from the landing the file kept: {redrawn}");

        // Bounded, and every draw inside 32..=64, both ends reached.
        let bounded = settling_lease(&dir, "bounded", &[(500, Some(money()), &plain)]);
        let payer_n = |n: u16| {
            let mut bytes = [0xe0u8; 32];
            bytes[..2].copy_from_slice(&n.to_be_bytes());
            Payer(Bytes32::new(bytes))
        };
        let mut dues = Vec::new();
        for n in 0..MAX_SPACED as u16 {
            let Spacing::Due(due) = bounded.spacing(payer_n(n), payer_n(n).0, t0, &mut rng) else { panic!("due at a block") };
            dues.push((due, payer_n(n).0));
        }
        assert_eq!(bounded.spacing.lock().unwrap().len(), MAX_SPACED);
        assert_eq!(bounded.spacing(payer_n(7), payer_n(7).0, t0, &mut rng), Spacing::Due(dues[7].0), "one already kept is asked again at the bound");
        assert_eq!(bounded.spacing.lock().unwrap().len(), MAX_SPACED, "and forgets nobody");
        let earliest = *dues.iter().min().unwrap();
        let newcomer = payer_n(1000);
        assert!(matches!(bounded.spacing(newcomer, newcomer.0, t0, &mut rng), Spacing::Due(_)));
        {
            let kept = bounded.spacing.lock().unwrap();
            assert_eq!(kept.len(), MAX_SPACED, "bounded");
            assert!(!kept.contains_key(&(earliest.1, false)) && kept.contains_key(&(newcomer.0, false)), "the one due earliest is forgotten");
            assert_eq!(dues.iter().filter(|(_, key)| kept.contains_key(&(*key, false))).count(), MAX_SPACED - 1, "and no other");
        }
        let mut waits = std::collections::BTreeSet::new();
        for n in 2000..2600u16 {
            let Spacing::Due(due) = bounded.spacing(payer_n(n), payer_n(n).0, t0, &mut rng) else { panic!("due at a block") };
            waits.insert(due - 500);
        }
        assert_eq!((waits.first().copied(), waits.last().copied()), (Some(SPACING_MIN_BLOCKS), Some(SPACING_MAX_BLOCKS)), "every wait in 32..=64, both ends drawn");
        assert_eq!(bounded.spacing.lock().unwrap().len(), MAX_SPACED);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// T4 for a knock the player waits for ([`SpacedFrom::Only`]). The
    /// node's own listing and its other knocks, LIST ME's by the lease's
    /// mark, hold it neither in flight nor landed. Every other spend holds
    /// it as it holds any push: the SSF wallet's, the beacon's, one with no
    /// payer on file, and the beacon of a wallet that was replaced since,
    /// whose key is neither of the two it is handed. The wait drawn for it
    /// is kept apart from the rule's wait for the same key: one the key
    /// drew behind a listing, before the player asked for its room, holds
    /// nothing once they have, and behind the beacon's landing a wait is
    /// drawn of its own, 32 to 64 blocks. Met, it is asked no more, and
    /// the rule's wait is met by its own block alone.
    #[test]
    fn a_knock_the_player_waits_for_is_spaced_from_every_spend_but_the_listings_and_the_knocks() {
        use rand::RngCore;
        let dir = std::env::temp_dir().join(format!("ssf-lease-awaited-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let plain = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let me = burner();
        let (listing, knock) = (Payer(Bytes32::new([0xd0; 32])), Payer(Bytes32::new([0xd1; 32])));
        let only = SpacedFrom::Only { money: money(), beacon: beacon() };
        let same = |a: &StdRng, b: &StdRng| a.clone().next_u64() == b.clone().next_u64();
        let mut rng = seeded(1);

        // The beacon's key of the wallet this node had before, whose spend
        // the lease file still holds.
        let before = Payer(Bytes32::new([0xd2; 32]));

        // Which spends hold a push: marked as LIST ME's, and not.
        for list_mes in [true, false] {
            assert!([Some(listing), Some(beacon()), None].iter().all(|paid_by| SpacedFrom::Every.counts(*paid_by, list_mes)));
            assert!(only.counts(Some(money()), list_mes) && only.counts(Some(beacon()), list_mes), "the SSF wallet's and the beacon's do, in a file that kept no marks too");
            assert!(only.counts(None, list_mes), "and one with no payer on file, which may be either's");
        }
        assert!(!only.counts(Some(listing), true) && !only.counts(Some(knock), true), "the node's own listing and its other knocks do not");
        assert!(only.counts(Some(before), false), "the beacon of a wallet that was replaced since does");
        assert!(only.only() && !SpacedFrom::Every.only());

        // In flight, each parked as its writer parks it.
        for (name, payer, resend, held) in [
            ("the listing", listing, Resend::WhileListed, false),
            ("another knock", knock, Resend::WhileListed, false),
            ("the SSF wallet", money(), Resend::Always, true),
            ("the beacon", beacon(), Resend::Always, true),
            ("the beacon of the wallet before", before, Resend::Always, true),
        ] {
            let lease = restored_in(&dir, "flying");
            lease.park_pushed_at([Bytes32::new([1; 32])], Some((&plain, payer)), resend, t0).unwrap();
            assert_eq!(lease.other_spends_from(me, me.0, only, t0).in_flight, held, "a spend {name} pays for");
            assert_eq!(lease.spacing_from(me, me.0, only, t0, &mut rng), if held { Spacing::InFlight } else { Spacing::Clear }, "{name}");
            assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::InFlight, "by the rule {name} holds it");
        }
        let older = restored_in(&dir, "older");
        older.park_at([Bytes32::new([1; 32])], t0).unwrap();
        assert_eq!(older.spacing_from(me, me.0, only, t0, &mut rng), Spacing::InFlight, "no bundle and no payer: fail closed");
        assert!(same(&rng, &seeded(1)), "no wait is drawn for a spend that has not landed");

        // Landed: the listing at 1000 and another knock at 1005.
        let landed = settling_lease(&dir, "landed", &[(1000, Some(listing), &plain), (1005, Some(knock), &plain)]);
        assert_eq!(landed.other_spends_from(me, me.0, only, t0), OtherSpends::default());
        assert_eq!(landed.other_spends(me, me.0, t0).landed, Some(1005));
        let Spacing::Due(ruled) = landed.spacing(me, me.0, t0, &mut rng) else { panic!("due at a block by the rule") };
        assert!((1037..=1069).contains(&ruled), "{ruled}");
        let drawn = rng.clone();
        assert_eq!(landed.spacing_from(me, me.0, only, t0, &mut rng), Spacing::Clear, "clear, though the rule's wait for the key is kept");
        assert!(same(&rng, &drawn), "and nothing is drawn");
        assert_eq!(landed.spacing(me, me.0, t0, &mut rng), Spacing::Due(ruled), "the rule's wait stands for a knock nobody waits for");

        // The beacon's landing at 1010 holds it, and the later knock's at
        // 1020 does not: 32 to 64 blocks past the beacon's, drawn once,
        // and kept beside the rule's wait.
        let beside = settling_lease(&dir, "beside", &[(1000, Some(listing), &plain), (1010, Some(beacon()), &plain), (1020, Some(knock), &plain)]);
        assert_eq!(beside.other_spends_from(me, me.0, only, t0).landed, Some(1010));
        assert_eq!(beside.other_spends(me, me.0, t0).landed, Some(1020));
        let Spacing::Due(due) = beside.spacing_from(me, me.0, only, t0, &mut rng) else { panic!("due at a block") };
        assert!((1042..=1074).contains(&due), "{due}");
        let Spacing::Due(by_rule) = beside.spacing(me, me.0, t0, &mut rng) else { panic!("due at a block") };
        assert!((1052..=1084).contains(&by_rule), "{by_rule}");
        let drawn = rng.clone();
        for _ in 0..3 {
            assert_eq!(beside.spacing_from(me, me.0, only, t0, &mut rng), Spacing::Due(due), "the same block at every tick");
        }
        assert!(same(&rng, &drawn), "and nothing more drawn");
        assert_eq!(beside.spacing.lock().unwrap().len(), 2, "one wait each way");

        // Met this way: clear this way from here on. The rule's wait is as
        // it was, and is met by its own block.
        beside.spacing_met_from(me, only, due - 1);
        assert_eq!(beside.spacing_from(me, me.0, only, t0, &mut rng), Spacing::Due(due), "a peak short of the block meets nothing");
        beside.spacing_met_from(me, only, due);
        assert_eq!(beside.spacing_from(me, me.0, only, t0, &mut rng), Spacing::Clear);
        assert_eq!(beside.spacing(me, me.0, t0, &mut rng), Spacing::Due(by_rule), "the rule's wait is not met by it");
        beside.spacing_met(me, by_rule);
        assert_eq!(beside.spacing(me, me.0, t0, &mut rng), Spacing::Clear);

        // The wallet's landing, and one with no payer on file.
        let wallets = settling_lease(&dir, "wallets", &[(2000, Some(money()), &plain), (2010, Some(listing), &plain)]);
        assert_eq!(wallets.other_spends_from(me, me.0, only, t0).landed, Some(2000));
        let unnamed = settling_lease(&dir, "unnamed", &[(3000, None, &plain), (3010, Some(knock), &plain)]);
        assert_eq!(unnamed.other_spends_from(me, me.0, only, t0).landed, Some(3000), "fail closed");

        // The landing of a beacon the wallet before wrote, in a lease file
        // that names the listing alone as LIST ME's, as this version's
        // does: read by the new wallet's node, it holds the knock.
        let marked = {
            settling_lease(&dir, "marked", &[(5000, Some(before), &plain), (5010, Some(listing), &plain)]);
            let path = dir.join("marked.json");
            let file = std::fs::read_to_string(&path).unwrap();
            let mut file: serde_json::Value = serde_json::from_str(&file).unwrap();
            file["list_me"] = serde_json::json!([2]);
            std::fs::write(&path, file.to_string()).unwrap();
            let lease = WalletLease::new();
            lease.restore(&path, money());
            assert!(lease.ensure_open().is_ok(), "the file loads");
            lease
        };
        assert_eq!(marked.other_spends_from(me, me.0, only, t0).landed, Some(5000));
        let Spacing::Due(due) = marked.spacing_from(me, me.0, only, t0, &mut rng) else { panic!("due at a block") };
        assert!((5032..=5064).contains(&due), "{due}");

        // The asker's own spend is never counted, either way.
        let mine = settling_lease(&dir, "mine", &[(4000, Some(me), &plain)]);
        assert_eq!(mine.other_spends_from(me, me.0, only, t0), OtherSpends::default());
        assert_eq!(mine.spacing_from(me, me.0, only, t0, &mut rng), Spacing::Clear);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The knocks the player waits for ([`AwaitedKnocks`]): the one that is
    /// tried next is on the computer that stands first in the room's pass, not
    /// the one that was queued first, and one that comes later in it waits
    /// while a dial still runs to one before it. While there is any, a running
    /// dial that may ask for one among them, nothing else is written.
    #[test]
    fn the_computer_the_pass_names_first_is_knocked_on_first() {
        let knock = |place: usize, room: &str, host: &str| (place, room.to_string(), host.to_string());
        let next = |room: &str, host: &str| AwaitedKnocks { any: true, next: Some((room.to_string(), host.to_string())) };
        let (friend, owner, unnamed) = (knock(0, "r", "friend"), knock(1, "r", "owner"), knock(usize::MAX, "r", "unnamed"));
        assert_eq!(AwaitedKnocks::of(&[], &[]), AwaitedKnocks { any: false, next: None }, "nobody waits: everything as ever");

        // Queued: the pass's order, and one it does not name last.
        assert_eq!(AwaitedKnocks::of(&[unnamed.clone(), owner.clone(), friend.clone()], &[]), next("r", "friend"));
        assert_eq!(AwaitedKnocks::of(&[unnamed.clone(), owner.clone()], &[]), next("r", "owner"));
        assert_eq!(AwaitedKnocks::of(std::slice::from_ref(&unnamed), &[]), next("r", "unnamed"));
        // The dial to the friend's computer still runs, and the others' have
        // ended: theirs wait, and so does everything else.
        let held = AwaitedKnocks { any: true, next: None };
        assert_eq!(AwaitedKnocks::of(&[], &[0]), held);
        assert_eq!(AwaitedKnocks::of(&[owner.clone(), unnamed.clone()], &[1, 0]), held);
        // It is queued: no dial to a later one holds it, and none to the same
        // computer, begun anew meanwhile.
        assert_eq!(AwaitedKnocks::of(&[owner, friend.clone()], &[0, 1]), next("r", "friend"));
        // Two rooms are waited for: of two that stand alike the one queued
        // first, and neither waits for the other's dial.
        let another = knock(0, "s", "another friend");
        assert_eq!(AwaitedKnocks::of(&[another.clone(), friend.clone()], &[]), next("s", "another friend"));
        assert_eq!(AwaitedKnocks::of(&[friend, another], &[0]), next("r", "friend"));

        let request = |room: &str, host: &str| KnockRequest { room: room.into(), host: host.into(), ck_host: [7; 32], kx_host: [8; 32], attempts: 2 };
        let friends = next("r", "friend");
        assert!(friends.is_next(&request("r", "friend")));
        assert!(!friends.is_next(&request("s", "friend")) && !friends.is_next(&request("r", "owner")));
        assert!(!held.is_next(&request("r", "owner")) && !AwaitedKnocks::default().is_next(&request("r", "friend")));
    }

    /// The knock arm's rest is kept by kind ([`KnockRests`]). A background
    /// knock that only waited, as most do for a coin of the lobby dish,
    /// rests the arm for the others and not for a knock the player waits
    /// for: that one is tried at its first tick. The arm rests for it by a
    /// wait of its own; and once it is written, the others' rest is where it
    /// stood.
    #[test]
    fn a_knock_the_player_waits_for_is_not_held_by_the_rest_another_knocks_wait_began() {
        let t0 = Instant::now();
        let mid_era = ERA_BLOCKS + 100;
        let later = |secs: u64| t0 + Duration::from_secs(secs);
        let open = |rests: &KnockRests, awaited: bool, now: Instant| knock_arm_open(true, mid_era, knock_paced(rests.of(awaited), now), None);
        let mut rests = KnockRests::default();
        assert!(open(&rests, false, t0) && open(&rests, true, t0), "nothing waited yet");

        // A background knock only waits: the arm rests, for the others.
        *rests.of_mut(false) = Some(t0);
        assert!(!open(&rests, false, later(60)), "the others rest for the retry cadence");
        assert!(open(&rests, true, later(60)), "a knock the player asks for a minute later is tried at its first tick");

        // It waits in its turn: the arm rests for it by its own clock.
        *rests.of_mut(true) = Some(later(60));
        assert!(!open(&rests, true, later(60 + HEARTBEAT_RETRY_SECS - 1)));
        assert!(open(&rests, true, later(60 + HEARTBEAT_RETRY_SECS)), "tried again once its own rest has run");
        assert!(!open(&rests, false, later(HEARTBEAT_RETRY_SECS - 1)));
        assert!(open(&rests, false, later(HEARTBEAT_RETRY_SECS)), "the others' rest runs from their own wait");

        // Written: its rest ends, and the others' is left as it stood.
        *rests.of_mut(true) = None;
        assert_eq!(rests, KnockRests { awaited: None, others: Some(t0) });
    }

    /// What the knock arm asks of a queued request before it tries it
    /// ([`knock_drop`]), in the order the arm always asked: the room's
    /// cards, the era's one knock for the host, the link. A request that
    /// fails one is dropped untried, and nothing is held for it
    /// ([`awaited_knocks`]).
    #[test]
    fn a_queued_knock_stands_while_its_room_uses_cards_its_host_was_not_knocked_on_and_the_two_are_not_linked() {
        assert_eq!(knock_drop(true, false, false), None, "it stands");
        for (knocked, linked) in [(false, false), (false, true), (true, false), (true, true)] {
            assert_eq!(knock_drop(false, knocked, linked), Some(KnockDrop::NoCards), "the room's word first: {knocked} {linked}");
        }
        assert_eq!(knock_drop(true, true, false), Some(KnockDrop::Knocked));
        assert_eq!(knock_drop(true, true, true), Some(KnockDrop::Knocked), "the era's knock before the link");
        assert_eq!(knock_drop(true, false, true), Some(KnockDrop::Linked));
    }

    /// The chain's second word on a spend the peers refused for good
    /// ([`second_word`]). Named spent by the second listing, the spend is
    /// the chain's to settle: the coin reads spent at that height, so
    /// [`settle`] releases the spend as spent, whatever the peers said. Named
    /// unspent in every input, it is the peers' to settle, as before. With
    /// the second listing unread, or an input left out of it, the spend is
    /// unasked again and stays parked. A spend the peers did not refuse is
    /// left as it was, whatever the second listing names.
    #[test]
    fn a_refused_spend_is_released_as_dropped_only_when_the_chain_read_again_still_names_every_input_unspent() {
        let coin = |n: u8| Bytes32::new([n; 32]);
        let due_of = |spend: u64, coins: &[u8]| DueSpend { spend, coins: coins.iter().map(|n| ParkedInput { coin_id: coin(*n), seen_at: Some(900) }).collect(), bundle: None, payer: None };
        let due = vec![due_of(1, &[1]), due_of(2, &[2, 3]), due_of(3, &[4]), due_of(4, &[5, 6]), due_of(5, &[7]), due_of(6, &[8])];
        let first: HashMap<Bytes32, bool> = (1..=8).map(|n| (coin(n), false)).collect();
        let asked: HashMap<u64, Option<bool>> = [(1, Some(false)), (2, Some(false)), (3, Some(false)), (4, Some(false)), (5, Some(true)), (6, None)].into();
        // Spend 1: its coin spent at 1001. Spend 2: one of two spent at 1002.
        // Spend 3: unspent still. Spend 4: one input left out. Spends 5 and
        // 6, not refused: named spent, and left alone.
        let again: HashMap<Bytes32, Option<u32>> =
            [(coin(1), Some(1001)), (coin(2), None), (coin(3), Some(1002)), (coin(4), None), (coin(5), None), (coin(7), Some(1003)), (coin(8), Some(1003))].into();

        let (mut in_mempool, mut spent_on_chain, mut spent_heights) = (asked.clone(), first.clone(), HashMap::new());
        second_word(&due, Some(&again), &mut in_mempool, &mut spent_on_chain, &mut spent_heights);
        assert_eq!(in_mempool, [(1, Some(false)), (2, Some(false)), (3, Some(false)), (4, None), (5, Some(true)), (6, None)].into(), "an input left out: unasked, so it stays parked");
        let spent: HashMap<Bytes32, bool> = (1..=8).map(|n| (coin(n), n == 1 || n == 3)).collect();
        assert_eq!(spent_on_chain, spent, "the chain's word for the coins it names spent, of the refused spends alone");
        assert_eq!(spent_heights, [(coin(1), 1001), (coin(3), 1002)].into());
        let mut released = settle(&due, &spent_on_chain, &in_mempool, Some(1003));
        released.sort();
        assert_eq!(released, vec![1, 2, 3], "landed, landed, and dead");
        let words: HashMap<Bytes32, LeaseWord> = release_words(&due, &released, &spent_on_chain, &in_mempool).into_iter().collect();
        assert_eq!(words, [(coin(1), LeaseWord::Spent), (coin(2), LeaseWord::Spent), (coin(3), LeaseWord::Spent), (coin(4), LeaseWord::Dropped)].into());

        // The second listing unread: every refused spend is unasked again.
        let (mut in_mempool, mut spent_on_chain, mut spent_heights) = (asked.clone(), first.clone(), HashMap::new());
        second_word(&due, None, &mut in_mempool, &mut spent_on_chain, &mut spent_heights);
        assert_eq!(in_mempool, [(1, None), (2, None), (3, None), (4, None), (5, Some(true)), (6, None)].into());
        assert_eq!((spent_on_chain, spent_heights), (first, HashMap::new()));
        assert_eq!(settle(&due, &(1..=8).map(|n| (coin(n), false)).collect(), &in_mempool, Some(1003)), Vec::<u64>::new(), "nothing is let go");
    }

    /// A spend that landed between the reconciliation's listing and its
    /// liveness question is not forgotten (stage 4 design §4.3 T4 measures
    /// the other payers' wait from its landing). The listing names its coin
    /// unspent; the peers then refuse its bundle for good, as they refuse a
    /// spend the chain has just taken; the chain, read again, names the coin
    /// spent at 1001. The spend is released as spent and kept settling at
    /// that height, and another payer is spaced from it. Read again and still
    /// unspent, the spend is dropped, as before, and spaces nobody. With the
    /// second listing unread, or silent on the coin, the spend stays parked,
    /// in flight to the other payers, and a later pass that finds it spent
    /// keeps it settling. A spend the peers call live is not asked about
    /// twice, and off a test network a lease that was not told its wallet's
    /// payer asks about no spend at all.
    #[tokio::test]
    async fn a_spend_the_chain_took_after_the_leases_listing_was_read_is_kept_settling_at_the_height_read_again() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let plain = SpendBundle::new(vec![], Signature::default());
        let ours = Coin::new(Bytes32::new([93u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let t0 = Instant::now();
        let me = burner();
        let page = |spent: Option<u32>, judged_at: u32| CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(judged_at),
        };
        let silent = |judged_at: u32| CoinListing { records: vec![], truncated: false, next_cursor: None, judged_at: Some(judged_at) };
        let parked = || {
            let lease = WalletLease::new();
            lease.park_with_bundle_at([(id, 900)], Some((&plain, beacon())), t0).unwrap();
            lease
        };
        let due = t0 + RECONCILE_GRACE;

        // Landed after the listing: the chain's second word keeps it.
        let lease = parked();
        let chain = Scripted::new(vec![page(None, 1000), page(Some(1001), 1001)]).with_liveness(false);
        lease.reconcile_at(T11, &chain, due).await;
        assert_eq!(*chain.asked_names.lock().unwrap(), vec![vec![id], vec![id]], "the listing, and the chain read again after the refusal");
        assert_eq!(chain.sent.load(std::sync::atomic::Ordering::Relaxed), 1, "one liveness question");
        assert!(lease.is_settling(&id) && !lease.is_parked(&id), "released as spent, and kept settling");
        assert_eq!(lease.lease_word(&id), LeaseWord::Spent);
        assert_eq!(lease.other_spends(me, me.0, due), OtherSpends { in_flight: false, landed: Some(1001) }, "T4 reads the landing");
        assert!(matches!(lease.spacing(me, me.0, due, &mut seeded(1)), Spacing::Due(block) if (1033..=1065).contains(&block)));

        // Dead: every input still unspent when read again.
        let lease = parked();
        let chain = Scripted::new(vec![page(None, 1000), page(None, 1001)]).with_liveness(false);
        lease.reconcile_at(T11, &chain, due).await;
        assert_eq!(chain.asked_names.lock().unwrap().len(), 2);
        assert!(!lease.is_settling(&id) && !lease.is_parked(&id), "let go");
        assert_eq!(lease.lease_word(&id), LeaseWord::Dropped);
        assert_eq!(lease.spacing(me, me.0, due, &mut seeded(1)), Spacing::Clear, "it never landed: it spaces nobody");

        // The second listing unread, or silent on the coin: parked still.
        for (what, second) in [("unread", None), ("silent on the coin", Some(silent(1001)))] {
            let lease = parked();
            let chain = Scripted::new(std::iter::once(page(None, 1000)).chain(second).collect()).with_liveness(false);
            lease.reconcile_at(T11, &chain, due).await;
            assert_eq!(chain.asked_names.lock().unwrap().len(), 2, "{what}");
            assert!(lease.is_parked(&id) && !lease.is_settling(&id), "{what}: not let go on the peers' word alone");
            assert_eq!(lease.spacing(me, me.0, due, &mut seeded(1)), Spacing::InFlight, "{what}: in flight to the other payers");
            lease.reconcile_at(T11, &Scripted::new(vec![page(Some(1001), 1002)]), due).await;
            assert!(lease.is_settling(&id), "{what}: the next pass finds it spent");
            assert_eq!(lease.other_spends(me, me.0, due).landed, Some(1001), "{what}");
        }

        // Live, or not asked: one listing, and the spend stays parked.
        let lease = parked();
        let chain = Scripted::new(vec![page(None, 1000), page(Some(1001), 1001)]).with_liveness(true);
        lease.reconcile_at(T11, &chain, due).await;
        assert_eq!((chain.asked_names.lock().unwrap().len(), chain.sent.load(std::sync::atomic::Ordering::Relaxed)), (1, 1), "live: the chain is not read again");
        assert!(lease.is_parked(&id));
        let lease = parked();
        let chain = Scripted::new(vec![page(None, 1000), page(Some(1001), 1001)]).with_liveness(false);
        lease.reconcile_at(crate::chia_network::ChiaNet::Mainnet, &chain, due).await;
        assert_eq!((chain.asked_names.lock().unwrap().len(), chain.sent.load(std::sync::atomic::Ordering::Relaxed)), (1, 0), "off a test network no bundle goes out again from a lease not told its wallet's payer");
        assert!(lease.is_parked(&id));
    }

    /// ⏳ A spend is let go once the chain has closed it at the end its
    /// bundle names ([`ran_out`]): a transaction block there or past it,
    /// [`RUN_OUT_MARGIN`] blocks under a listing that still names every input
    /// unspent, read twice. Its bundle goes to no peer again: one that saw it
    /// before may answer that it has it, whatever became of it. So it holds
    /// where a bundle never goes out again, a spend of the SSF wallet's off a
    /// test network and one of LIST ME's with LIST ME off, which would
    /// otherwise wait for ever.
    ///
    /// Until then nothing is let go: a block below the margin, no transaction
    /// block at the end or past it however far the chain is, one not yet deep
    /// enough, headers no peer answers for, a listing with no date, a second
    /// listing unread, or one that shows the input spent after all, which
    /// keeps the spend settling. And a spend that names no end never runs out.
    #[tokio::test]
    async fn a_spend_is_let_go_once_a_transaction_block_closed_it_at_its_end() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_network::ChiaNet;
        let dir = std::env::temp_dir().join(format!("ssf-lease-ran-out-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let sk = SecretKey::from_seed(&[0x21; 32]);
        let ours = Coin::new(Bytes32::new([97u8; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1);
        let id = ours.coin_id();
        let pays = Conditions::new().create_coin(our_puzzle_hash(&sk), 1, chia_puzzle_types::Memos::None).reserve_fee(PUBLISH_FEE);
        const ENDS: u32 = 1_056;
        let ending = spend_under(&sk, ours, pays.clone().assert_before_height_absolute(ENDS));
        let endless = spend_under(&sk, ours, pays);
        let page = |spent: Option<u32>, judged_at: Option<u32>| CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
            truncated: false,
            next_cursor: None,
            judged_at,
        };
        let t0 = Instant::now();
        let due = t0 + RECONCILE_GRACE;
        let mut names = 0u32;
        // A lease told the wallet's payer whose node has LIST ME off.
        let mut parked = |bundle: &SpendBundle, payer: Payer, resend: Resend| {
            names += 1;
            let lease = restored_in(&dir, &format!("lease-{names}"));
            lease.ask_list_me(|| false);
            lease.park_pushed_at([(id, 900)], Some((bundle, payer)), resend, t0).unwrap();
            lease
        };
        let asked = |chain: &Scripted| (chain.asked_names.lock().unwrap().len(), chain.sent.load(std::sync::atomic::Ordering::Relaxed));
        let headers = |chain: &Scripted| chain.asked_headers.lock().unwrap().clone();
        // A chain whose every block is a transaction block.
        let every = || 1..=ENDS + 10 * ERA_BLOCKS;

        let out = Some(ENDS + RUN_OUT_MARGIN);
        for net in ChiaNet::ALL {
            for (payer, resend) in [(money(), Resend::Always), (burner(), Resend::Always), (burner(), Resend::WhileListed)] {
                let lease = parked(&ending, payer, resend);
                let what = format!("{net:?}, {payer:?}, {resend:?}");
                // One block short of the margin: the peers are asked where
                // they ever are, and the spend stays parked.
                let chain = Scripted::new(vec![page(None, out.map(|h| h - 1))]).with_liveness(true).with_transaction_blocks(every());
                lease.reconcile_at(net, &chain, due).await;
                let asks = usize::from(resend == Resend::Always && (net.is_test() || payer != money()));
                assert_eq!((asked(&chain), headers(&chain)), ((1, asks), vec![]), "{what}: not run out yet, and no header read for it");
                assert!(lease.is_parked(&id), "{what}: held");
                // Past the margin with no transaction block at the end or
                // past it (the last one a block under it, the next not deep
                // enough), or none the peers would show: the next block of
                // that kind may still take the spend.
                let far = ENDS + 100;
                let gap = Scripted::new(vec![page(None, Some(far))]).with_transaction_blocks([ENDS - 1, far - RUN_OUT_MARGIN + 1]);
                let silent = Scripted::new(vec![page(None, Some(far))]);
                for (why, chain) in [("a gap", gap.with_liveness(true)), ("unanswered", silent.with_liveness(true))] {
                    lease.reconcile_at(net, &chain, due).await;
                    assert_eq!((asked(&chain), headers(&chain)), ((1, asks), vec![(ENDS, far - RUN_OUT_MARGIN)]), "{what}, {why}: not run out");
                    assert!(lease.is_parked(&id), "{what}, {why}: held");
                }
                // Run out: let go though every peer would call it live.
                let chain = Scripted::new(vec![page(None, out), page(None, out)]).with_liveness(true).with_transaction_blocks(every());
                lease.reconcile_at(net, &chain, due).await;
                assert_eq!((asked(&chain), headers(&chain)), ((2, 0), vec![(ENDS, ENDS)]), "{what}: the chain read twice, no bundle sent");
                assert!(!lease.is_taken(&id), "{what}: the coin is free");
                assert_eq!(lease.lease_word(&id), LeaseWord::Dropped, "{what}: its write reads as never landed");
            }
        }

        // Run out by the first listing, spent by the second: it landed.
        let lease = parked(&ending, burner(), Resend::Always);
        lease.reconcile_at(T11, &Scripted::new(vec![page(None, out), page(Some(ENDS), out)]).with_transaction_blocks(every()), due).await;
        assert!(lease.is_settling(&id) && !lease.is_parked(&id));
        assert_eq!(lease.lease_word(&id), LeaseWord::Spent);
        assert_eq!(lease.other_spends(money(), money().0, due).landed, Some(ENDS));
        // The second listing unread, or the first undated: nothing is let go.
        for (what, pages) in [("unread", vec![page(None, out)]), ("undated", vec![page(None, None), page(None, None)])] {
            let lease = parked(&ending, burner(), Resend::WhileListed);
            lease.reconcile_at(T11, &Scripted::new(pages).with_transaction_blocks(every()), due).await;
            assert!(lease.is_parked(&id), "{what}");
        }
        // No end: held as long as the peers are not asked, or call it live.
        let far = Some(ENDS + 10 * ERA_BLOCKS);
        for resend in [Resend::Always, Resend::WhileListed] {
            let lease = parked(&endless, burner(), resend);
            let chain = Scripted::new(vec![page(None, far), page(None, far)]).with_liveness(true).with_transaction_blocks(every());
            lease.reconcile_at(T11, &chain, due).await;
            assert_eq!((asked(&chain), headers(&chain)), ((1, usize::from(resend == Resend::Always)), vec![]), "{resend:?}");
            assert!(lease.is_parked(&id), "{resend:?}: it never runs out");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Several spends past their ends: the block that closed the latest end
    /// closed the earlier ones too, so one question settles them all. While
    /// no transaction block has come at the latest end, the earlier ones are
    /// asked about on their own, and only the spends a block closed go.
    #[tokio::test]
    async fn the_transaction_block_that_closed_the_latest_end_closes_the_earlier_ones() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let sk = SecretKey::from_seed(&[0x21; 32]);
        let coins: Vec<Coin> = (0..3u8).map(|n| Coin::new(Bytes32::new([98 + n; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1)).collect();
        let ends = [1_056u32, 1_060, 1_064];
        let bundles: Vec<SpendBundle> = coins
            .iter()
            .zip(ends)
            .map(|(coin, end)| {
                let pays = Conditions::new().create_coin(our_puzzle_hash(&sk), 1, chia_puzzle_types::Memos::None).reserve_fee(PUBLISH_FEE);
                spend_under(&sk, *coin, pays.assert_before_height_absolute(end))
            })
            .collect();
        let judged = 1_080;
        let page = || CoinListing {
            records: coins.iter().map(|coin| CoinRecord { coin: *coin, confirmed_block_index: 900, spent: false, spent_block_index: 0 }).collect(),
            truncated: false,
            next_cursor: None,
            judged_at: Some(judged),
        };
        let deep = judged - RUN_OUT_MARGIN;
        for (what, at, asked, gone) in [
            ("one block past them all", 1_066, vec![(1_064, deep)], 3),
            ("one between the first end and the second", 1_058, vec![(1_064, deep), (1_060, deep), (1_056, deep)], 1),
            ("one below them all", 1_055, vec![(1_064, deep), (1_060, deep), (1_056, deep)], 0),
        ] {
            let lease = WalletLease::new();
            let t0 = Instant::now();
            for (coin, bundle) in coins.iter().zip(&bundles) {
                lease.park_pushed_at([(coin.coin_id(), 900)], Some((bundle, burner())), Resend::Always, t0).unwrap();
            }
            let chain = Scripted::new(vec![page(), page()]).with_liveness(true).with_transaction_blocks([at]);
            lease.reconcile_at(T11, &chain, t0 + RECONCILE_GRACE).await;
            assert_eq!(*chain.asked_headers.lock().unwrap(), asked, "{what}");
            let free = coins.iter().filter(|coin| !lease.is_taken(&coin.coin_id())).count();
            assert_eq!(free, gone, "{what}: let go");
            assert!(coins.iter().skip(gone).all(|coin| lease.is_parked(&coin.coin_id())), "{what}: the earliest ends first");
        }
    }

    /// 💸 What a version up to v0.56.0 sent paid the farmers nothing, and
    /// since December 2026 they leave such a spend out of their blocks while
    /// a mempool with room still holds it: the peers would call it live for
    /// ever, and its coin and its key would wait as long. So a restart on
    /// this version lets go every parked spend that pays nothing, whoever
    /// paid for it: its coin is free, its write reads as never landed, so it
    /// is made again with a fee, and the next save has forgotten it. One that
    /// pays stays parked, and one that landed stays settling, paid or not.
    #[tokio::test]
    async fn a_restart_lets_go_what_an_older_version_sent_unpaid() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let dir = std::env::temp_dir().join(format!("ssf-lease-unpaid-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let sk = SecretKey::from_seed(&[0x22; 32]);
        let ph = our_puzzle_hash(&sk);
        let coin = |n: u8| Coin::new(Bytes32::new([n; 32]), ph, PUBLISH_FEE + 1);
        let paying = |coin: Coin, fee: u64| {
            let conditions = Conditions::new().create_coin(ph, coin.amount - fee, chia_puzzle_types::Memos::None);
            let bundle = spend_under(&sk, coin, conditions);
            assert_eq!(crate::chia_resolve::bundle_fee(&bundle.coin_spends), Some(fee));
            bundle
        };
        let before = restored_in(&dir, "lease");
        let t0 = Instant::now();
        let (landed, wallets, burners, paid) = (coin(1), coin(2), coin(3), coin(4));
        before.park_with_bundle_at([(landed.coin_id(), 900)], Some((&paying(landed, 0), burner())), t0).unwrap();
        let spent = CoinListing {
            records: vec![CoinRecord { coin: landed, confirmed_block_index: 900, spent: true, spent_block_index: 1000 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1001),
        };
        before.reconcile_at(T11, &Scripted::new(vec![spent]), t0 + RECONCILE_GRACE).await;
        assert!(before.is_settling(&landed.coin_id()));
        for (coin, fee, payer) in [(wallets, 0, money()), (burners, 0, burner()), (paid, PUBLISH_FEE, burner())] {
            before.park_with_bundle_at([(coin.coin_id(), 900)], Some((&paying(coin, fee), payer)), t0).unwrap();
        }
        assert!([wallets, burners, paid].iter().all(|c| before.is_parked(&c.coin_id())), "all three parked when the older version stopped");

        let path = dir.join("lease.json");
        let after = WalletLease::new();
        after.restore(&path, money());
        for unpaid in [wallets, burners] {
            assert!(!after.is_taken(&unpaid.coin_id()), "free again");
            assert_eq!(after.lease_word(&unpaid.coin_id()), LeaseWord::Dropped, "its write reads as never landed");
        }
        assert!(after.is_parked(&paid.coin_id()) && after.lease_word(&paid.coin_id()) == LeaseWord::Parked, "one that pays may still land");
        assert!(after.is_settling(&landed.coin_id()), "one that landed is on chain, paid or not");
        assert!(!after.outgoing_pending_for(money()) && after.outgoing_pending_for(burner()), "the wallet waits on nothing");
        // The next save has forgotten them.
        after.persist().unwrap();
        let file: LeaseFile = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!((file.parked.len(), file.bundles.len(), file.settling.len()), (1, 1, 1));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §13 row 10: off a test network burner keys are the
    /// only keys that write, so a burner's parked spend is the one kind a
    /// reconciliation there asks the peers about
    /// ([`WalletLease::asks_the_peers`]). The rule over every network and
    /// payer first: on a test network every spend is asked about; off one,
    /// a spend some key other than the wallet's paid for, and none at all by
    /// a lease that was not told the wallet's payer, which cannot tell the
    /// two kinds apart.
    ///
    /// Then the reconciliation itself on mainnet. A burner's spend the
    /// mempools dropped is sent again, refused, read again and let go, so
    /// its key can write again; before, it stayed parked for good. One the
    /// peers still hold stays parked. The SSF wallet's spend is never sent
    /// again there (§4.5), whatever the peers would say, and stays parked;
    /// the control is the same spend on testnet11, which is asked about.
    #[tokio::test]
    async fn off_a_test_network_the_lease_asks_the_peers_about_a_burners_spend_and_never_about_the_wallets() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_network::ChiaNet;
        let dir = std::env::temp_dir().join(format!("ssf-lease-asks-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();

        let (told, untold) = (restored_in(&dir, "told"), WalletLease::new());
        let mut asked_off_a_test_network = 0;
        for net in ChiaNet::ALL {
            for (who, payer) in [("no payer", None), ("the wallet", Some(money())), ("the beacon's key", Some(beacon())), ("a burner", Some(burner()))] {
                let a_burners = payer.is_some_and(|paid_by| paid_by != money());
                assert_eq!(told.asks_the_peers(net, payer), net.is_test() || a_burners, "{who} on {net:?}");
                assert_eq!(untold.asks_the_peers(net, payer), net.is_test(), "{who} on {net:?}, the wallet's payer not told");
                asked_off_a_test_network += u32::from(!net.is_test() && told.asks_the_peers(net, payer));
            }
        }
        assert_eq!(asked_off_a_test_network, 2, "the beacon's key and a burner, on mainnet");

        let plain = SpendBundle::new(vec![], Signature::default());
        let ours = Coin::new(Bytes32::new([94u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let t0 = Instant::now();
        let due = t0 + RECONCILE_GRACE;
        let page = |judged_at: u32| CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: false, spent_block_index: 0 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(judged_at),
        };
        let parked = |name: &str, payer: Payer| {
            let lease = restored_in(&dir, name);
            lease.park_with_bundle_at([(id, 900)], Some((&plain, payer)), t0).unwrap();
            lease
        };
        let counts = |chain: &Scripted| (chain.asked_names.lock().unwrap().len(), chain.sent.load(std::sync::atomic::Ordering::Relaxed));
        let dead = || Scripted::new(vec![page(1000), page(1001)]).with_liveness(false);

        for (name, payer) in [("beacon", beacon()), ("burner", burner())] {
            let lease = parked(name, payer);
            let chain = dead();
            lease.reconcile_at(ChiaNet::Mainnet, &chain, due).await;
            assert_eq!(counts(&chain), (2, 1), "{name}: sent again, and the chain read again after the refusal");
            assert!(!lease.is_parked(&id) && !lease.is_settling(&id), "{name}: let go");
            assert_eq!(lease.lease_word(&id), LeaseWord::Dropped, "{name}");

            let lease = parked(&format!("{name}-live"), payer);
            let chain = Scripted::new(vec![page(1000)]).with_liveness(true);
            lease.reconcile_at(ChiaNet::Mainnet, &chain, due).await;
            assert_eq!(counts(&chain), (1, 1), "{name}: asked, and live");
            assert!(lease.is_parked(&id), "{name}: a live spend stays parked");
        }

        let lease = parked("wallet", money());
        let chain = dead();
        lease.reconcile_at(ChiaNet::Mainnet, &chain, due).await;
        assert_eq!(counts(&chain), (1, 0), "the wallet's bundle never goes out again off a test network");
        assert!(lease.is_parked(&id), "and its coin waits for the chain");

        let lease = parked("wallet-on-testnet11", money());
        let chain = dead();
        lease.reconcile_at(T11, &chain, due).await;
        assert_eq!(counts(&chain), (2, 1), "the control: on a test network the wallet's spend is asked about");
        assert_eq!(lease.lease_word(&id), LeaseWord::Dropped);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 📖 Stage 4 design §4.5 (6): what LIST ME allowed stops being sent
    /// with it. A listing's write or a knock's is parked as LIST ME's
    /// ([`Resend::WhileListed`]), and the liveness question, which hands a
    /// parked spend's saved bundle to the peers again, leaves it out while
    /// the switch is off: a bundle every mempool dropped would otherwise
    /// be put back on its way after the player said stop. On both
    /// networks, for a burner's spend (which is asked about everywhere,
    /// the test above); the wallet's own on mainnet is never asked about
    /// in any case. The spend stays parked, its coin reserved, and the
    /// chain's word still settles it. A spend parked without the mark (the
    /// beacon's, which has its own setting) is asked about as ever. A
    /// lease whose node named no switch sends no bundle of LIST ME's
    /// either.
    #[tokio::test]
    async fn while_list_me_is_off_the_lease_sends_no_saved_bundle_of_a_listing_or_a_knock_again() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_network::ChiaNet;
        use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
        let dir = std::env::temp_dir().join(format!("ssf-lease-list-me-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let plain = SpendBundle::new(vec![], Signature::default());
        let ours = Coin::new(Bytes32::new([95u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let page = |spent: Option<u32>, judged_at: u32| CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(judged_at),
        };
        let sent = |chain: &Scripted| chain.sent.load(Relaxed);
        let live = |spent: Option<u32>, judged_at: u32| Scripted::new(vec![page(spent, judged_at)]).with_liveness(true);
        let switched = |lease: &WalletLease| {
            let on = std::sync::Arc::new(AtomicBool::new(false));
            let asked = on.clone();
            lease.ask_list_me(move || asked.load(Relaxed));
            on
        };

        for net in ChiaNet::ALL {
            let name = format!("listed-{}", net.id());
            let lease = restored_in(&dir, &name);
            let on = switched(&lease);
            let t0 = Instant::now();
            let parking = lease.park_pushed_at([(id, 900)], Some((&plain, burner())), Resend::WhileListed, t0).unwrap();
            assert!(std::fs::read_to_string(dir.join(format!("{name}.json"))).unwrap().contains(&format!("\"list_me\": [\n    {}\n  ]", parking.spend)));
            let t1 = t0 + RECONCILE_GRACE;

            // LIST ME off: the chain is read, the bundle stays here.
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t1).await;
            assert_eq!(sent(&chain), 0, "{net:?}: off, nothing goes to the peers again");
            assert!(lease.is_parked(&id), "{net:?}: and the coin stays parked");

            // Nor after a restart with the switch off, nor by a lease whose
            // node named no switch: the mark is in the file.
            for told in [true, false] {
                let again = WalletLease::new();
                again.restore(&dir.join(format!("{name}.json")), money());
                if told {
                    switched(&again);
                }
                let chain = live(None, 1000);
                again.reconcile_at(net, &chain, Instant::now() + RECONCILE_GRACE).await;
                assert_eq!(sent(&chain), 0, "{net:?}: restarted, told {told}");
                assert!(again.is_parked(&id), "{net:?}");
            }

            // Its block gone after it landed: parked again, and still not sent.
            lease.reconcile_at(net, &live(Some(1000), 1001), t1).await;
            assert!(lease.is_settling(&id), "{net:?}: the chain's word settles it, asked or not");
            lease.reconcile_at(net, &live(None, 1000), t1).await;
            assert!(lease.is_parked(&id), "{net:?}: parked again");
            let t2 = t1 + RECONCILE_GRACE;
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(sent(&chain), 0, "{net:?}: parked again under its number, which still carries the mark");

            // LIST ME back on: asked like any burner's spend.
            on.store(true, Relaxed);
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(sent(&chain), 1, "{net:?}: on again, the liveness question is asked");
            assert!(lease.is_parked(&id), "{net:?}: live, so parked");
            // And off again holds from the next reconciliation.
            on.store(false, Relaxed);
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(sent(&chain), 0, "{net:?}");

            // The beacon's spend carries no mark: asked whatever LIST ME says.
            let beacons = restored_in(&dir, &format!("beacon-{}", net.id()));
            switched(&beacons);
            beacons.park_with_bundle_at([(id, 900)], Some((&plain, beacon())), t0).unwrap();
            assert!(std::fs::read_to_string(dir.join(format!("beacon-{}.json", net.id()))).unwrap().contains("\"list_me\": []"), "no mark, and the file says so");
            let chain = live(None, 1000);
            beacons.reconcile_at(net, &chain, t1).await;
            assert_eq!(sent(&chain), 1, "{net:?}: the beacon has its own setting");
        }

        // A parking that could not be saved takes its mark back with it,
        // and a mark for a spend the file does not hold marks nothing.
        let unsaved = WalletLease::new();
        *unsaved.store.lock().unwrap() = Some(dir.join("no-such-folder").join("lease.json"));
        assert!(matches!(unsaved.park_pushed_at([(id, 900)], Some((&plain, burner())), Resend::WhileListed, Instant::now()), Err(LeaseError::Unsaved(_))));
        assert!(unsaved.listed.lock().unwrap().is_empty());
        let stray = dir.join("stray.json");
        std::fs::write(&stray, r#"{"v":1,"spends":7,"parked":[],"list_me":[3,7]}"#).unwrap();
        let loaded = WalletLease::new();
        loaded.restore(&stray, money());
        assert!(loaded.listed.lock().unwrap().is_empty() && loaded.sealed.lock().unwrap().is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 📖 A lease file an older build wrote keeps no LIST ME marks, and on
    /// a test network that build wrote the listing and the knocks with no
    /// word from the player. What each of its spends was is not on record,
    /// so every one is held as LIST ME's ([`WalletLease::load`]): none goes
    /// to the peers again while the switch is off, parked or settling when
    /// the older build stopped, and each does once it is on. The next save
    /// names them, so they stay marked through later restarts. A file this
    /// build wrote says which spends it marks, with none to name as with
    /// some, and a spend it does not name is sent as ever.
    #[tokio::test]
    async fn an_older_builds_lease_file_has_every_spend_held_as_list_mes() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_network::ChiaNet;
        use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
        let dir = std::env::temp_dir().join(format!("ssf-lease-older-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let plain = SpendBundle::new(vec![], Signature::default());
        let ours = Coin::new(Bytes32::new([96u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let page = |spent: Option<u32>, judged_at: u32| CoinListing {
            records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(judged_at),
        };
        let sent = |chain: &Scripted| chain.sent.load(Relaxed);
        let live = |spent: Option<u32>, judged_at: u32| Scripted::new(vec![page(spent, judged_at)]).with_liveness(true);
        let switched = |lease: &WalletLease| {
            let on = std::sync::Arc::new(AtomicBool::new(false));
            let asked = on.clone();
            lease.ask_list_me(move || asked.load(Relaxed));
            on
        };
        // The file as an older build left it: the same, with no marks in it.
        let older = |from: &std::path::Path, to: &std::path::Path| {
            let mut file: LeaseFile = serde_json::from_slice(&std::fs::read(from).unwrap()).unwrap();
            assert!(file.list_me.take().is_some(), "this build always says which spends it marks");
            std::fs::write(to, serde_json::to_vec_pretty(&file).unwrap()).unwrap();
            assert!(!std::fs::read_to_string(to).unwrap().contains("list_me"));
        };

        for net in ChiaNet::ALL {
            // A spend parked with its bundle and no mark, as a beacon's is.
            let name = format!("wrote-{}", net.id());
            let wrote = restored_in(&dir, &name);
            let parking = wrote.park_with_bundle_at([(id, 900)], Some((&plain, burner())), Instant::now()).unwrap();
            let own_file = dir.join(format!("{name}.json"));
            assert!(std::fs::read_to_string(&own_file).unwrap().contains("\"list_me\": []"));

            // This build's file: the spend is not LIST ME's, and is asked
            // about with the switch off.
            let own = WalletLease::new();
            own.restore(&own_file, money());
            switched(&own);
            let chain = live(None, 1000);
            own.reconcile_at(net, &chain, Instant::now() + RECONCILE_GRACE).await;
            assert_eq!(sent(&chain), 1, "{net:?}: this build's file names no mark for it");

            // The older build's: held, with the switch off or never named.
            let older_file = dir.join(format!("older-{}.json", net.id()));
            older(&own_file, &older_file);
            for told in [true, false] {
                let lease = WalletLease::new();
                lease.restore(&older_file, money());
                if told {
                    switched(&lease);
                }
                let chain = live(None, 1000);
                lease.reconcile_at(net, &chain, Instant::now() + RECONCILE_GRACE).await;
                assert_eq!(sent(&chain), 0, "{net:?}: an older build's spend, told {told}");
                assert!(lease.is_parked(&id), "{net:?}: and its coin stays parked");
            }

            // The next save names it, the chain's word still settles it, and
            // a block gone after it landed parks it again unsent.
            let lease = WalletLease::new();
            lease.restore(&older_file, money());
            let on = switched(&lease);
            let t1 = Instant::now() + RECONCILE_GRACE;
            lease.reconcile_at(net, &live(Some(1000), 1001), t1).await;
            assert!(lease.is_settling(&id), "{net:?}");
            assert!(
                std::fs::read_to_string(&older_file).unwrap().contains(&format!("\"list_me\": [\n    {}\n  ]", parking.spend)),
                "{net:?}: saved by this build, the file names the mark"
            );
            lease.reconcile_at(net, &live(None, 1000), t1).await;
            assert!(lease.is_parked(&id), "{net:?}: parked again");
            let t2 = t1 + RECONCILE_GRACE;
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(sent(&chain), 0, "{net:?}: parked again, and still held");

            // LIST ME on: asked like any other spend.
            on.store(true, Relaxed);
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t2).await;
            assert_eq!(sent(&chain), 1, "{net:?}: on, the liveness question is asked");

            // A spend the older build left settling is held the same way
            // once its block is gone.
            let landed = restored_in(&dir, &format!("landed-{}", net.id()));
            landed.park_with_bundle_at([(id, 900)], Some((&plain, burner())), Instant::now()).unwrap();
            landed.reconcile_at(net, &live(Some(1000), 1001), Instant::now() + RECONCILE_GRACE).await;
            assert!(landed.is_settling(&id), "{net:?}");
            let settling_file = dir.join(format!("older-settling-{}.json", net.id()));
            older(&dir.join(format!("landed-{}.json", net.id())), &settling_file);
            let lease = WalletLease::new();
            lease.restore(&settling_file, money());
            switched(&lease);
            let t1 = Instant::now() + RECONCILE_GRACE;
            lease.reconcile_at(net, &live(None, 1000), t1).await;
            assert!(lease.is_parked(&id), "{net:?}: its block gone, parked again");
            let chain = live(None, 1000);
            lease.reconcile_at(net, &chain, t1 + RECONCILE_GRACE).await;
            assert_eq!(sent(&chain), 0, "{net:?}: a spend an older build left settling");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A wait the agreed peak has met holds nothing (T4, stage 4 design
    /// §4.3). Told that the peak reached the block drawn
    /// ([`WalletLease::spacing_met`]), the lease gives the payer clear from
    /// then on, so its later writes are not asked the peak again; a block
    /// short of the one drawn meets nothing, and neither does the word for
    /// another payer. The landing stays on record, so while its settling
    /// record lasts it draws no second wait. Another payer's spend in flight
    /// still holds the payer, and once that spend lands, a wait is drawn for
    /// the new landing, not met.
    #[tokio::test]
    async fn a_wait_the_peak_has_met_holds_nothing_until_a_newer_landing_draws_another() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use rand::RngCore;
        let dir = std::env::temp_dir().join(format!("ssf-lease-spacing-met-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let plain = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let me = burner();
        let same = |a: &StdRng, b: &StdRng| a.clone().next_u64() == b.clone().next_u64();
        let mut rng = seeded(3);
        let lease = settling_lease(&dir, "met", &[(1000, Some(money()), &plain)]);
        let Spacing::Due(due) = lease.spacing(me, me.0, t0, &mut rng) else { panic!("due at a block") };
        let drawn = rng.clone();

        lease.spacing_met(me, due - 1);
        assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::Due(due), "a block short of the one drawn meets nothing");
        lease.spacing_met(beacon(), due);
        assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::Due(due), "nor does another payer's word");
        lease.spacing_met(me, due);
        for _ in 0..3 {
            assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::Clear, "met: nothing holds the payer");
        }
        assert_eq!(lease.other_spends(me, me.0, t0).landed, Some(1000), "the landing is still settling");
        assert_eq!(lease.spacing.lock().unwrap().get(&(me.0, false)).copied(), Some(SpacedUntil { landed: 1000, due, met: true }), "and stays on record");
        assert!(same(&rng, &drawn), "so it draws no second wait");

        // Another payer's spend goes out: in flight it holds the payer, met
        // or not, and landed at 1010 it draws a wait of its own.
        let beacons_coin = Coin::new(Bytes32::new([83u8; 32]), Bytes32::new([2u8; 32]), 1);
        lease.park_with_bundle_at([(beacons_coin.coin_id(), 900)], Some((&plain, beacon())), t0).unwrap();
        assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::InFlight);
        let listing = Scripted::new(vec![CoinListing {
            records: vec![CoinRecord { coin: beacons_coin, confirmed_block_index: 900, spent: true, spent_block_index: 1010 }],
            truncated: false,
            next_cursor: None,
            judged_at: Some(1011),
        }]);
        lease.reconcile_at(T11, &listing, t0 + RECONCILE_GRACE).await;
        assert!(lease.is_settling(&beacons_coin.coin_id()), "landed at 1010");
        let Spacing::Due(next) = lease.spacing(me, me.0, t0, &mut rng) else { panic!("a newer landing holds the payer again") };
        assert!(next >= due && next >= 1042 && next <= 1074.max(due), "32 to 64 blocks past the new landing, never earlier than before: {next} after {due}");
        assert!(!same(&rng, &drawn), "drawn for the new landing");
        lease.spacing_met(me, next);
        assert_eq!(lease.spacing(me, me.0, t0, &mut rng), Spacing::Clear);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §13 row 7, "changes behaviour: none yet": the global
    /// check every writer of this build asks is today's whatever the payers,
    /// and with the money address named and every payer it or none, the
    /// money address's own check gives that same answer in every state the
    /// lease can be in. A beacon-paid spend is where the two part: the global
    /// check still holds the wallet's writes on it, as today.
    #[tokio::test]
    async fn outgoing_pending_still_counts_every_parked_spend_whatever_its_payer() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-identity-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ours = Coin::new(Bytes32::new([91u8; 32]), Bytes32::new([2u8; 32]), 1);
        let id = ours.coin_id();
        let faucet = Bytes32::new([92u8; 32]);
        let listing = |spent: Option<u32>, judged_at: u32| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at: Some(judged_at),
            }])
        };
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let row = |name: &'static str, lease: &WalletLease| (name, lease.outgoing_pending(), lease.outgoing_pending_for(money()));
        let mut rows = Vec::new();
        rows.push(row("empty", &restored_in(&dir, "empty")));
        let legacy = restored_in(&dir, "legacy");
        legacy.park_at([id], t0).unwrap();
        rows.push(row("legacy", &legacy));
        let paid = restored_in(&dir, "paid");
        paid.park_with_bundle_at([id], Some((&bundle, money())), t0).unwrap();
        rows.push(row("money-paid", &paid));
        let take = restored_in(&dir, "take");
        take.park_with_bundle_at([faucet], Some((&bundle, money())), t0).unwrap();
        take.mark_incoming(faucet).unwrap();
        rows.push(row("take", &take));
        let legacy_take = restored_in(&dir, "legacy-take");
        legacy_take.park_at([faucet], t0).unwrap();
        legacy_take.mark_incoming(faucet).unwrap();
        rows.push(row("legacy take", &legacy_take));
        take.park_with_bundle_at([id], Some((&bundle, money())), t0).unwrap();
        rows.push(row("take and give", &take));
        let settling = restored_in(&dir, "settling");
        settling.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        settling.reconcile_at(T11, &listing(Some(1000), 1001), t0 + RECONCILE_GRACE).await;
        assert!(settling.is_settling(&id));
        rows.push(row("settling", &settling));
        settling.reconcile_at(T11, &listing(None, 1000), t0 + RECONCILE_GRACE).await;
        assert!(settling.is_parked(&id));
        rows.push(row("re-parked", &settling));
        let beacons = restored_in(&dir, "beacon");
        beacons.park_with_bundle_at([id], Some((&bundle, beacon())), t0).unwrap();
        rows.push(row("beacon-paid", &beacons));
        assert_eq!(
            rows,
            vec![
                ("empty", false, false),
                ("legacy", true, true),
                ("money-paid", true, true),
                ("take", false, false),
                ("legacy take", false, false),
                ("take and give", true, true),
                ("settling", false, false),
                ("re-parked", true, true),
                ("beacon-paid", true, false),
            ]
        );
        for (name, global, own) in &rows {
            if *name != "beacon-paid" {
                assert_eq!(global, own, "{name}: every payer the money address's or none, the two checks agree");
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The gift landing (#245 review round 3) is no payer's to wait for: a
    /// TAKE of this build, parked under the money address it pays into, and
    /// one an older node parked with no payer read alike.
    #[test]
    fn a_landing_gift_counts_for_no_payers_writes() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-landing-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let faucet = Bytes32::new([93u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        for (name, payer) in [("this build's TAKE", Some(money())), ("an older node's TAKE", None)] {
            let lease = restored_in(&dir, name);
            match payer {
                Some(payer) => lease.park_with_bundle([faucet], &bundle, payer).map(|_| ()),
                None => lease.park([faucet]).map(|_| ()),
            }
            .unwrap();
            lease.mark_incoming(faucet).unwrap();
            assert!(lease.incoming_pending(), "{name}: the gift is landing");
            assert!(!lease.outgoing_pending() && !lease.outgoing_pending_for(money()), "{name}: not the wallet spending");
            assert!(!lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(burner()), "{name}: nor any other payer");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The TAKE marker is cleared only when `incoming_pending` next reads it
    /// (the dish's claim and status read do), so a TAKE the mempool dropped,
    /// or the peers refused, can leave it naming a dish coin that is free
    /// again. Stage 4 design §4.4: a spend that then parks that coin under
    /// ANOTHER payer is that payer's to wait for, marker or not.
    #[test]
    fn a_stale_take_marker_leaves_out_no_other_payers_spend() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-stale-marker-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let faucet = Bytes32::new([95u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let lease = restored_in(&dir, "lease");
        let take = lease.park_with_bundle([faucet], &bundle, money()).unwrap();
        lease.mark_incoming(faucet).unwrap();
        lease.release(&[take.spend]);
        assert_eq!(*lease.incoming.lock().unwrap(), Some(faucet), "nothing read the marker since: it still names the coin");
        let first_write = lease.park_with_bundle([faucet], &bundle, burner()).unwrap();
        assert!(lease.outgoing_pending_for(burner()), "the burner's parked spend holds the burner's writes");
        assert!(!lease.outgoing_pending_for(money()) && !lease.outgoing_pending_for(beacon()), "…and nobody else's");
        // The global check and the landing read are today's: they read the
        // marker's coin alone, whoever parked it, which is why the
        // claim-and-write (PR 9) keeps the marker off a burner's parking.
        assert!(!lease.outgoing_pending() && lease.incoming_pending());
        lease.release(&[first_write.spend]);
        assert!(!lease.outgoing_pending_for(burner()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4: a burner pays for its own writes, by its puzzle
    /// hash: a payer of its own, not the money address's, and each slot's
    /// burner another payer.
    #[test]
    fn a_burners_payer_is_its_puzzle_hash_and_not_the_moneys() {
        use crate::chia_burner::{BurnerRoot, MoneyKey};
        let wallet = SecretKey::from_seed(&[1u8; 32]);
        let root = BurnerRoot::of(&MoneyKey::new(wallet.clone()), T11);
        let key = root.presence(&[2u8; 32], 0);
        assert_eq!(Payer::of_burner(&key), Payer(key.puzzle_hash()));
        assert_eq!(Payer::of_burner(&key).hex(), hex::encode(key.puzzle_hash()), "the file names it by that hash");
        assert_ne!(Payer::of_burner(&key), Payer::of(&wallet), "a burner is not the money address");
        assert_ne!(Payer::of_burner(&key), Payer::of_burner(&root.presence(&[2u8; 32], 1)), "the next era's burner");
        assert_ne!(Payer::of_burner(&key), Payer::of_burner(&root.knock(&[2u8; 32], 0)), "a knock's burner");
    }

    /// Stage 4 design §4.4 and §13 row 9: the TAKE marker can outlive its
    /// TAKE's parking and name a dish coin that is free again, and the
    /// claim-and-write keeps that coin from every burner's claim, since its
    /// pick leaves out what `is_taken` or `is_incoming_marker` names.
    /// Reading the marker clears nothing; once `incoming_pending` clears it,
    /// the coin is a dish coin like any other.
    #[test]
    fn a_stale_take_marker_keeps_its_dish_coin_from_any_burners_claim() {
        use crate::chia_faucet::{pick_ready_coin, FaucetCoin, FaucetParams};
        use rand::SeedableRng;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-stale-marker-claim-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let params = FaucetParams::lobby(T11);
        let dish = |n: u8| FaucetCoin { coin: Coin::new(Bytes32::new([n; 32]), params.puzzle_hash(), 10 * params.price()), confirmed_height: 100 };
        let (marked, free) = (dish(98), dish(99));
        let faucet = marked.coin.coin_id();
        let bundle = SpendBundle::new(vec![], Signature::default());
        let lease = restored_in(&dir, "lease");
        let take = lease.park_with_bundle([faucet], &bundle, money()).unwrap();
        lease.mark_incoming(faucet).unwrap();
        assert!(lease.is_taken(&faucet) && lease.is_incoming_marker(&faucet), "while the TAKE is parked, both name its coin");
        lease.release(&[take.spend]);
        assert!(lease.is_incoming_marker(&faucet), "the TAKE gone, the marker still names its coin");
        assert!(!lease.is_taken(&faucet), "…which the lease no longer holds");
        assert!(!lease.is_incoming_marker(&free.coin.coin_id()));
        assert_eq!(*lease.incoming.lock().unwrap(), Some(faucet), "a read clears nothing");
        let taken = |id: &Bytes32| lease.is_taken(id) || lease.is_incoming_marker(id);
        let coins = [marked, free.clone()];
        let mut rng = rand::rngs::StdRng::seed_from_u64(9);
        for _ in 0..64 {
            assert_eq!(pick_ready_coin(&coins, &params, 200, taken, &mut rng), Some(&free), "never the marker's coin");
        }
        assert!(!lease.incoming_pending(), "nothing parks it, so no gift is landing, and this read clears the marker");
        assert!(!lease.is_incoming_marker(&faucet) && !lease.is_taken(&faucet));
        let picked: HashSet<Bytes32> =
            (0..64).filter_map(|_| pick_ready_coin(&coins, &params, 200, taken, &mut rng)).map(|c| c.coin.coin_id()).collect();
        assert!(picked.contains(&faucet), "cleared, it is a dish coin like any other");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §5.2 and §10: a key is funded only while no bundle for
    /// it is held, parked or settling. A burner's spend held settling (its
    /// dish coin listed spent, whether by our bundle or by a stranger's claim
    /// at the same height) holds the burner's next gift, though not a
    /// rewrite (`outgoing_pending_for`), and holds no other payer's; settled
    /// SETTLED_DEPTH deep, it holds nothing. A settling spend that names no
    /// payer is the money address's once a restore names it, and every
    /// payer's until then, as a parked one is.
    #[tokio::test]
    async fn a_payers_settling_spend_holds_its_next_gift_and_no_one_elses() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_knock::SETTLED_DEPTH;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-holds-for-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let dish = Coin::new(Bytes32::new([96u8; 32]), Bytes32::new([2u8; 32]), 10);
        let id = dish.coin_id();
        let listing = |spent: Option<u32>, judged_at: Option<u32>| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: dish, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at,
            }])
        };
        let bundle = SpendBundle::new(vec![], Signature::default());
        let t0 = Instant::now();
        let lease = restored_in(&dir, "lease");
        lease.park_with_bundle_at([(id, 900)], Some((&bundle, burner())), t0).unwrap();
        assert!(lease.holds_for(burner()) && lease.outgoing_pending_for(burner()), "parked: it holds the gift and the rewrite");
        assert!(!lease.holds_for(beacon()) && !lease.holds_for(money()));
        let t1 = t0 + RECONCILE_GRACE;
        lease.reconcile_at(T11, &listing(Some(1000), Some(1001)), t1).await;
        assert!(lease.is_settling(&id));
        assert!(lease.holds_for(burner()), "settling: the burner's next gift waits on it");
        assert!(!lease.outgoing_pending_for(burner()), "…and a rewrite does not");
        assert!(!lease.holds_for(beacon()) && !lease.holds_for(money()), "nobody else's");
        lease.reconcile_at(T11, &listing(Some(1000), Some(1000 + SETTLED_DEPTH - 1)), t1).await;
        assert!(lease.holds_for(burner()), "not yet SETTLED_DEPTH deep");
        lease.reconcile_at(T11, &listing(Some(1000), Some(1000 + SETTLED_DEPTH)), t1).await;
        assert!(!lease.is_taken(&id) && !lease.holds_for(burner()), "settled: the key may be funded again");

        // A settling spend an older node filed, with no payer.
        let settled = Coin::new(Bytes32::new([97u8; 32]), Bytes32::new([2u8; 32]), 1);
        let text = format!(
            r#"{{"v":1,"spends":1,"parked":[],"settling":[{{"spend":1,"spent_at":1000,"coins":[{{"coin":"{}","seen_at":900}}],"bundle":"{}"}}]}}"#,
            hex::encode(settled.coin_id()),
            hex::encode(bundle.to_bytes().unwrap())
        );
        let unnamed = WalletLease::new();
        unnamed.load(&serde_json::from_str(&text).unwrap(), t0).unwrap();
        assert!(unnamed.is_settling(&settled.coin_id()));
        for payer in [money(), beacon(), burner()] {
            assert!(unnamed.holds_for(payer), "{payer:?}: no money address named, so it holds every payer, fail closed");
            assert!(!unnamed.outgoing_pending_for(payer), "{payer:?}");
        }
        let path = dir.join("older.json");
        std::fs::write(&path, &text).unwrap();
        let named = WalletLease::new();
        named.restore(&path, money());
        assert!(named.is_settling(&settled.coin_id()) && named.holds_for(money()), "the money address's, once a restore names it");
        assert!(!named.holds_for(beacon()) && !named.holds_for(burner()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §8.3, the crash window's lookup
    /// ([`WalletLease::held_write_under`]): the write the lease holds under
    /// a hint is read under the lease's gate, as its holder leaves the
    /// lease. A memo write is parked, then settling. While the gate is held
    /// the read does not return, and the holder reconciles the lease against
    /// a chain that lost the write's block, so the spend goes back into the
    /// parking ([`WalletLease::retire`], which takes it out of the settling
    /// spends before it parks it again). Once the gate is given back the read
    /// returns the write, parked again. A read that did not wait on the gate
    /// could fall between those two steps and find no write at all.
    #[tokio::test]
    async fn the_write_held_under_a_hint_is_read_under_the_leases_gate() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        let sk = SecretKey::from_seed(&[0x5c; 32]);
        let ours = Coin::new(Bytes32::new([0x5d; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000);
        let (id, hint) = (ours.coin_id(), Bytes32::new([0x5e; 32]));
        let bundle = build_publish_bundle(T11, &sk, ours, hint, Bytes::new(vec![1, 2, 3])).unwrap();
        let listing = |spent: Option<u32>, judged_at: u32| {
            Scripted::new(vec![CoinListing {
                records: vec![CoinRecord { coin: ours, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }],
                truncated: false,
                next_cursor: None,
                judged_at: Some(judged_at),
            }])
        };
        let lease = WalletLease::new();
        let t0 = Instant::now();
        lease.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap();
        let t1 = t0 + RECONCILE_GRACE;
        lease.reconcile_at(T11, &listing(Some(1000), 1001), t1).await;
        assert!(lease.is_settling(&id));
        let settling = lease.held_write_under(hint).await.expect("held while it settles");
        assert_eq!((settling.coins, settling.payer, settling.spent_at), (WriteCoins::one(id), Some(money()), Some(1000)));

        let gate = lease.lock().await;
        let mut read = std::pin::pin!(lease.held_write_under(hint));
        assert!(tokio::time::timeout(Duration::from_millis(100), &mut read).await.is_err(), "the read waits while the gate is held");
        lease.reconcile_at(T11, &listing(None, 1000), t1).await;
        assert!(lease.is_parked(&id), "the write's block gone: parked again");
        drop(gate);
        let parked = tokio::time::timeout(Duration::from_secs(5), read).await.expect("the gate given back, the read returns");
        assert_eq!(parked, Some(HeldWrite { spent_at: None, ..settling }), "the write as the gate's holder left it: parked again");
    }

    /// Stage 4 design §8.3, the crash window's lookup
    /// ([`WalletLease::held_writes_under`]): the lease's gate is held for the
    /// whole read, through the parking and the settling spends both, not
    /// only taken before it. A thread beside the reads moves a settling memo
    /// write back into the parking and out to settling again, over and over
    /// ([`WalletLease::retire`], as a reconciliation does that finds the
    /// write's block gone and then finds it again), and only while it holds
    /// the gate, so whenever the gate is free the write is settling. A read
    /// that holds the gate throughout never misses it. One that gave the gate
    /// back between the two maps could read the parking before a move and
    /// the settling spends during one, and find no write at all. The thread
    /// tries the gate again and again, so it takes it soon after it is free,
    /// and keeps the write parked a while each time. The reads run on the
    /// test's own thread, and go on until the thread has moved the write
    /// many times between them, or until a time limit: each gives the
    /// processor up once its read is done, and the thread does between its
    /// tries, so the two take turns even where one processor serves both.
    /// The check is one-sided: the write moves only under the gate, so a
    /// read that holds it can never miss, however the threads are scheduled,
    /// and how often the write moved is no part of it.
    #[tokio::test]
    async fn the_write_held_under_a_hint_is_read_whole_under_the_leases_gate_while_another_thread_moves_it() {
        use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
        let sk = SecretKey::from_seed(&[0x68; 32]);
        let ours = Coin::new(Bytes32::new([0x69; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000);
        let (id, hint) = (ours.coin_id(), Bytes32::new([0x6a; 32]));
        let bundle = build_publish_bundle(T11, &sk, ours, hint, Bytes::new(vec![1, 2, 3])).unwrap();
        let settling = move |bundle: &SpendBundle| Settling { coins: vec![ParkedInput { coin_id: id, seen_at: Some(900) }], spent_at: 1000, bundle: bundle.clone(), payer: Some(money()) };
        let lease = std::sync::Arc::new(WalletLease::new());
        let t0 = Instant::now();
        let spend = lease.park_with_bundle_at([(id, 900)], Some((&bundle, money())), t0).unwrap().spend;
        lease.retire(&[spend], vec![(spend, settling(&bundle))], &[], &[], &[], t0);
        assert!(lease.is_settling(&id) && !lease.is_parked(&id), "settling while the gate is free");

        let (stop, moves) = (std::sync::Arc::new(AtomicBool::new(false)), std::sync::Arc::new(AtomicU64::new(0)));
        let mover = {
            let (lease, stop, moves) = (lease.clone(), stop.clone(), moves.clone());
            std::thread::spawn(move || {
                let mut tries = 0u32;
                while !stop.load(Ordering::Relaxed) {
                    let Ok(gate) = lease.gate.try_lock() else {
                        // Mostly a spin, so the gate is taken soon after it
                        // is free; now and then the processor is given up,
                        // so a reader that shares it can finish its read.
                        tries = tries.wrapping_add(1);
                        if tries & 63 == 0 {
                            std::thread::yield_now();
                        } else {
                            std::hint::spin_loop();
                        }
                        continue;
                    };
                    lease.retire(&[], Vec::new(), &[spend], &[], &[], t0);
                    // Parked again a while, under the gate.
                    std::thread::sleep(Duration::from_micros(20));
                    lease.retire(&[spend], vec![(spend, settling(&bundle))], &[], &[], &[], t0);
                    drop(gate);
                    moves.fetch_add(1, Ordering::Relaxed);
                    std::thread::yield_now();
                }
            })
        };
        let limit = Instant::now() + Duration::from_secs(20);
        let (mut reads, mut missed) = (0u32, 0u32);
        while reads < 2_000 || (moves.load(Ordering::Relaxed) < 500 && Instant::now() < limit) {
            let held = lease.held_writes_under(hint).await;
            if !held.iter().any(|w| w.spend == spend) {
                missed += 1;
            }
            reads += 1;
            // The gate is free again here: the mover's turn, where one
            // processor serves both threads.
            std::thread::yield_now();
        }
        stop.store(true, Ordering::Relaxed);
        mover.join().expect("the mover ends");
        let moves = moves.load(Ordering::Relaxed);
        assert_eq!(missed, 0, "{missed} of {reads} reads found no write while it was moved {moves} times");
        assert!(lease.is_settling(&id), "settling once the mover gave the gate back");
    }

    /// [`lost_listing_mark`] returns at once, without waiting on the lease's
    /// gate, where it has nothing to read: with a mark of this era on record
    /// that names a write. While another holds the gate it answers at once
    /// then, on every network. With no such mark the
    /// step does wait for the gate, and answers once it is given back, on
    /// every network: off a test network too since LIST ME, where the
    /// heartbeat asks it only while the player's LIST ME is on and listings
    /// are written (with it off the listing's arm does not run, so that
    /// beat waits on nothing here).
    #[tokio::test]
    async fn a_lost_listing_marks_step_waits_on_the_leases_gate_only_where_it_reads_the_lease() {
        use crate::chia_network::ChiaNet;
        let (lease, ck, era) = (WalletLease::new(), [0x76; 32], 3);
        let gate = lease.lock().await;
        let soon = Duration::from_secs(5);
        for net in ChiaNet::ALL {
            let on_record = NodePublishMark { era, hint: hex::encode(chia_lane::derive_ck_hint(net, &ck, era)), last_at: 1_700_000_000, ..Default::default() };
            assert!(!on_record.is_void());
            let named = tokio::time::timeout(soon, lost_listing_mark(&lease, Some(&on_record), net, &ck, era, "", |_| String::new())).await;
            assert_eq!(named, Ok(None), "a mark on record that names a write, on {net:?}: no wait on the gate");
        }
        let mut reads: Vec<_> = ChiaNet::ALL.into_iter().map(|net| (net, Box::pin(lost_listing_mark(&lease, None, net, &ck, era, "", |_| String::new())))).collect();
        assert!(reads.iter().any(|(net, _)| !net.is_test()) && reads.iter().any(|(net, _)| net.is_test()), "a test network and one that is none");
        for (net, read) in &mut reads {
            assert!(tokio::time::timeout(Duration::from_millis(100), read).await.is_err(), "no mark on {net:?}: the lease is read, under its gate");
        }
        drop(gate);
        for (net, read) in reads {
            assert_eq!(tokio::time::timeout(soon, read).await, Ok(None), "the gate given back on {net:?}: nothing held, nothing rebuilt");
        }
    }

    /// The writes the lease holds under one hint come newest first, by the
    /// lease's number for their spends, parked or settling alike
    /// ([`WalletLease::held_writes_under`]), and the one write the
    /// listing's lookup takes is the newest ([`WalletLease::held_write_under`]):
    /// a listing written twice under its hint in one era, its first write
    /// settling, rebuilds its lost mark from the second ([`lost_listing_mark`]),
    /// and a knock's filing goes through them newest first
    /// ([`lost_knock_entry`]). Three memo writes under one hint, the middle
    /// one settling, are listed newest first, though the lease keeps the
    /// parked and the settling ones apart; a write under another hint is not
    /// listed.
    #[tokio::test]
    async fn the_writes_held_under_a_hint_are_listed_newest_first_parked_or_settling() {
        let sk = SecretKey::from_seed(&[0x6b; 32]);
        let hint = Bytes32::new([0x6c; 32]);
        let coins: Vec<Coin> = [0x6d, 0x6e, 0x71, 0x72].iter().map(|&b| Coin::new(Bytes32::new([b; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000)).collect();
        let lease = WalletLease::new();
        let t0 = Instant::now();
        let mut spends = Vec::new();
        for (n, coin) in coins.iter().enumerate() {
            let under = if n == 3 { Bytes32::new([0x73; 32]) } else { hint };
            let bundle = build_publish_bundle(T11, &sk, *coin, under, Bytes::new(vec![n as u8])).unwrap();
            let spend = lease.park_with_bundle_at([(coin.coin_id(), 900)], Some((&bundle, money())), t0).unwrap().spend;
            if n == 1 {
                let settling = Settling { coins: vec![ParkedInput { coin_id: coin.coin_id(), seen_at: Some(900) }], spent_at: 1000, bundle, payer: Some(money()) };
                lease.retire(&[spend], vec![(spend, settling)], &[], &[], &[], t0);
            }
            spends.push(spend);
        }
        assert!(spends.windows(2).all(|w| w[0] < w[1]), "numbered in the order parked: {spends:?}");
        assert!(lease.is_parked(&coins[0].coin_id()) && lease.is_settling(&coins[1].coin_id()) && lease.is_parked(&coins[2].coin_id()));

        let held = lease.held_writes_under(hint).await;
        assert_eq!(held.iter().map(|w| w.spend).collect::<Vec<_>>(), vec![spends[2], spends[1], spends[0]], "newest first, the settling one among them");
        assert_eq!(held.iter().map(|w| w.spent_at).collect::<Vec<_>>(), vec![None, Some(1000), None]);
        assert_eq!(held.iter().map(|w| w.record.clone()).collect::<Vec<_>>(), vec![vec![2], vec![1], vec![0]], "each its own record");
        let newest = lease.held_write_under(hint).await.expect("held");
        assert_eq!(newest, held[0], "the newest");
    }

    /// Stage 4 design §4.4: a push parks its spend under the payer it names,
    /// before the push leaves (round 9) and in the parking's one write; a
    /// parking the file cannot take parks nothing for that payer either.
    #[tokio::test]
    async fn a_push_parks_its_spend_under_the_payer_it_names() {
        use crate::chia_chain::testing::Unanswering;
        let dir = std::env::temp_dir().join(format!("ssf-wallet-lease-push-payer-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wallet_lease.json");
        let _ = std::fs::remove_file(&path);
        let coin = Bytes32::new([94u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let lease = WalletLease::new();
        lease.restore(&path, money());
        let outcome = push_parked_with(&lease, &Unanswering, beacon(), bundle.clone(), [coin]).await;
        assert!(matches!(outcome, Err(PushError::Unanswered(_))), "{outcome:?}");
        assert!(lease.is_parked(&coin) && lease.outgoing_pending_for(beacon()) && !lease.outgoing_pending_for(money()));
        let file: LeaseFile = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(file.bundles.iter().map(|b| b.payer.clone()).collect::<Vec<_>>(), vec![Some(beacon().hex())], "the file names the payer the push named");
        let unsaved = WalletLease::new();
        unsaved.restore(&dir.join("missing").join("wallet_lease.json"), money());
        let outcome = push_parked_with(&unsaved, &Unanswering, beacon(), bundle, [coin]).await;
        assert!(matches!(outcome, Err(PushError::NotSent(LeaseError::Unsaved(_)))), "{outcome:?}");
        assert!(!unsaved.is_taken(&coin) && !unsaved.outgoing_pending_for(beacon()));
        assert!(unsaved.snapshot().bundles.is_empty(), "the bundle and its payer were taken back with the parking");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A listing of one page, run to its end, judged at `judged_at`.
    fn page_of(records: Vec<crate::chia_chain::CoinRecord>, judged_at: Option<u32>) -> crate::chia_chain::CoinListing {
        crate::chia_chain::CoinListing { records, truncated: false, next_cursor: None, judged_at }
    }

    /// The memo every write [`standing`] judges carries: its mark keeps the
    /// digest, and its parent's spend makes its coin with it
    /// ([`written_by`]).
    const WRITE_MEMO: &[u8] = b"the write";

    /// The spend of `child`'s parent that made `child` under `hint` carrying
    /// [`WRITE_MEMO`].
    fn written_by(child: &Coin, hint: Bytes32) -> crate::chia_chain::PuzzleAndSolution {
        crate::chia_chain::testing::memo_spend(child, hint, WRITE_MEMO)
    }

    /// The standing [`write_standing_on`] gives on testnet11 against `chain`
    /// for a write under `hint` carrying [`WRITE_MEMO`], confirmed at
    /// `confirmed` (0: pending).
    async fn standing(
        lease: &WalletLease,
        chain: &crate::chia_chain::testing::Scripted,
        coins: WriteCoins,
        hint: Bytes32,
        spend: Option<u64>,
        confirmed: u32,
    ) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
        let memo = Some(crate::chia_resolve::memo_digest(WRITE_MEMO));
        write_standing_on(lease, T11, chain, coins, hint, memo, spend, confirmed, "test").await
    }

    /// The standing exactly as `write_standing_of` gave it before the verdict
    /// split (stage 4 PR 7), against a given lease: one coin asked of the
    /// lease, the hint and the names listing alike, in that order — the hint
    /// lookup taking the memo digest it takes since ([`WRITE_MEMO`]'s).
    async fn standing_before_the_split(
        lease: &WalletLease,
        chain: &crate::chia_chain::testing::Scripted,
        coin: Bytes32,
        hint: Bytes32,
        spend: Option<u64>,
        confirmed: u32,
    ) -> Option<(crate::chia_resolve::WriteStanding, bool)> {
        let spends: Vec<u64> = spend.into_iter().collect();
        let (word, held): (LeaseWord, HashSet<u64>) = {
            let _gate = lease.lock().await;
            lease.reconcile_at(T11, chain, Instant::now()).await;
            (lease.lease_word(&coin), spends.iter().copied().filter(|s| lease.holds_spend(*s)).collect())
        };
        let ours = spend.is_some_and(|s| held.contains(&s));
        let child = crate::chia_resolve::child_under_hint(chain, hint, coin, Some(crate::chia_resolve::memo_digest(WRITE_MEMO))).await.ok()?;
        let spent_at = crate::chia_resolve::spent_heights(chain, vec![coin]).await.ok()?.into_iter().find(|(c, _)| *c == coin).map(|(_, h)| h);
        Some((crate::chia_resolve::write_standing(&child, spent_at, word, ours), child.gone_since(confirmed)))
    }

    /// Stage 4 design §4.4: a write is FOUND under its hint by its parent, the
    /// coin its own coin names, and JUDGED by its parked input, the coin the
    /// lease holds: the spent height and the lease's word are that input's,
    /// never the parent's. One coin for a spend-to-self of one coin; a
    /// burner's write (`claim_write`'s) has the gift g as its parent
    /// and the dish coin as its parked input, as here.
    #[tokio::test]
    async fn a_write_is_found_by_its_parent_and_judged_by_its_parked_input() {
        use crate::chia_chain::{testing::Scripted, CoinRecord};
        use crate::chia_resolve::WriteStanding::{Confirmed, Dead, Pending};
        let gift = Coin::new(Bytes32::new([101u8; 32]), Bytes32::new([2u8; 32]), 1);
        let dish = Coin::new(Bytes32::new([102u8; 32]), Bytes32::new([3u8; 32]), 1);
        let split = WriteCoins { parent: gift.coin_id(), parked: dish.coin_id() };
        let (parent, parked) = (split.parent, split.parked);
        let hint = Bytes32::new([103u8; 32]);
        let child_of = |parent: Bytes32| CoinRecord { coin: Coin::new(parent, Bytes32::new([4u8; 32]), 1), confirmed_block_index: 1000, spent: false, spent_block_index: 0 };
        let input = |coin: Coin, spent: Option<u32>| CoinRecord { coin, confirmed_block_index: 900, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) };
        let bundle = SpendBundle::new(vec![], Signature::default());
        // Found by its parent: the child under the hint names the gift, whose
        // spend made it carrying the write.
        let by_gift = written_by(&child_of(parent).coin, hint);
        let chain = Scripted::new(vec![page_of(vec![child_of(parent)], Some(1001)), page_of(vec![], Some(1001))]).with_spend(parent, by_gift.clone());
        assert_eq!(standing(&WalletLease::new(), &chain, split, hint, None, 0).await, Some((Confirmed { height: 1000, seen_at: Some(1001) }, false)));
        assert_eq!(*chain.asked_spends.lock().unwrap(), vec![(parent, 1000)], "the gift's spend, at the child's height");
        let chain = Scripted::new(vec![page_of(vec![child_of(parent)], Some(1001)), page_of(vec![], Some(1001))]);
        assert_eq!(
            standing(&WalletLease::new(), &chain, WriteCoins::one(parked), hint, None, 0).await,
            Some((Pending, false)),
            "looked for by the dish coin, the gift's child is not found"
        );
        // The spent height is the parked input's, and the names listing asks
        // for it alone.
        let chain = Scripted::new(vec![page_of(vec![], Some(1001)), page_of(vec![input(dish, Some(1000))], Some(1001))]);
        assert_eq!(standing(&WalletLease::new(), &chain, split, hint, None, 0).await, Some((Dead("its dish coin went to another claim"), false)));
        assert_eq!(*chain.asked_names.lock().unwrap(), vec![vec![parked]], "the names listing asks about the parked input");
        let chain = Scripted::new(vec![page_of(vec![], Some(1001)), page_of(vec![input(gift, Some(1000)), input(dish, None)], Some(1001))]);
        assert_eq!(
            standing(&WalletLease::new(), &chain, split, hint, None, 0).await,
            Some((Pending, false)),
            "the gift spent says nothing of the write: every write spends it"
        );
        // The lease's word is the parked input's.
        let dropped = WalletLease::new();
        dropped.remember(&[(parked, LeaseWord::Dropped)]);
        let chain = Scripted::new(vec![page_of(vec![], Some(1001)), page_of(vec![], Some(1001))]);
        assert_eq!(standing(&dropped, &chain, split, hint, None, 0).await, Some((Dead("the mempool dropped it"), false)));
        let elsewhere = WalletLease::new();
        elsewhere.remember(&[(parent, LeaseWord::Dropped)]);
        let chain = Scripted::new(vec![page_of(vec![], Some(1001)), page_of(vec![], Some(1001))]);
        assert_eq!(standing(&elsewhere, &chain, split, hint, None, 0).await, Some((Pending, false)), "a word on the gift is no word on the write");
        // The lease holding the write's own spend still counts (round 12).
        let held = WalletLease::new();
        let parking = held.park_with_bundle([(parked, 900)], &bundle, burner()).unwrap();
        let chain = Scripted::new(vec![page_of(vec![], Some(1001)), page_of(vec![input(dish, Some(1000))], Some(1001))]);
        assert_eq!(
            standing(&held, &chain, split, hint, Some(parking.spend), 0).await,
            Some((Pending, false)),
            "spent with no child while the lease holds the spend: a fork between the lookups"
        );
        // In the order the lookups always ran (round 2): the lease's
        // reconciliation first — a settling spend is asked about on every
        // pass — then the hint, then the names listing. Asked in another
        // order, a page lands in another lookup and the verdict changes.
        let t0 = Instant::now();
        let settling = WalletLease::new();
        let parking = settling.park_with_bundle_at([(parked, 900)], Some((&bundle, burner())), t0).unwrap();
        settling.reconcile_at(T11, &Scripted::new(vec![page_of(vec![input(dish, Some(1000))], Some(1001))]), t0 + RECONCILE_GRACE).await;
        assert!(settling.is_settling(&parked));
        let chain = Scripted::new(vec![
            page_of(vec![input(dish, Some(1000))], Some(1001)),
            page_of(vec![child_of(parent)], Some(1001)),
            page_of(vec![input(dish, Some(1000))], Some(1001)),
        ])
        .with_spend(parent, by_gift);
        assert_eq!(
            standing(&settling, &chain, split, hint, Some(parking.spend), 0).await,
            Some((Confirmed { height: 1000, seen_at: Some(1001) }, false))
        );
        assert_eq!(*chain.asked_names.lock().unwrap(), vec![vec![parked], vec![parked]], "the lease's listing, then the input's, both of the parked input");
        assert!(settling.is_settling(&parked), "asked first, the lease decided nothing new");
    }

    /// Stage 4 design §13 row 7, "changes behaviour: none yet": for a write
    /// of one coin, as every write is but a burner's first, the verdict is
    /// the one the lookup gave before the split, through every branch of
    /// `write_standing`, `gone_since`, and a failed lookup.
    #[tokio::test]
    async fn a_write_of_one_coin_is_judged_exactly_as_before() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use crate::chia_resolve::WriteStanding::{self, Confirmed, Dead, Pending};
        /// How the lease stands before the lookups: knowing nothing of the
        /// coin, holding its spend (parked a moment ago, so not yet due a
        /// lookup of its own), or having released it as dropped.
        #[derive(Clone, Copy)]
        enum Before {
            Fresh,
            Holding,
            Released,
        }
        let ours = Coin::new(Bytes32::new([111u8; 32]), Bytes32::new([2u8; 32]), 1);
        let c = ours.coin_id();
        let hint = Bytes32::new([112u8; 32]);
        let bundle = SpendBundle::new(vec![], Signature::default());
        let child = CoinRecord { coin: Coin::new(c, Bytes32::new([4u8; 32]), 1), confirmed_block_index: 1000, spent: false, spent_block_index: 0 };
        let spent = CoinRecord { coin: ours, confirmed_block_index: 900, spent: true, spent_block_index: 1000 };
        // The write's own spend, which made the child carrying it: on both
        // sides, so the row that lists the child confirms it either side.
        let by_ours = written_by(&child.coin, hint);
        let chain_of = |pages: Vec<CoinListing>| Scripted::new(pages).with_spend(c, by_ours.clone());
        let cut = CoinListing { records: vec![], truncated: true, next_cursor: None, judged_at: Some(1001) };
        let empty = |judged_at: u32| page_of(vec![], Some(judged_at));
        // A row: its name, the lease before the lookups, the pages, the height
        // the write stood confirmed at, and the verdict it gets either side of
        // the split.
        type Row = (&'static str, Before, Vec<CoinListing>, u32, Option<(WriteStanding, bool)>);
        let rows: Vec<Row> = vec![
            ("found", Before::Fresh, vec![page_of(vec![child], Some(1001)), page_of(vec![spent.clone()], Some(1001))], 0, Some((Confirmed { height: 1000, seen_at: Some(1001) }, false))),
            ("cut short", Before::Fresh, vec![cut, empty(1001)], 0, Some((Pending, false))),
            ("absent, spent and held", Before::Holding, vec![empty(1001), page_of(vec![spent.clone()], Some(1001))], 0, Some((Pending, false))),
            ("absent, spent, judged at the spend", Before::Fresh, vec![empty(1000), page_of(vec![spent.clone()], Some(1001))], 0, Some((Dead("its coin went to another spend of ours"), false))),
            ("absent, spent, judged below it", Before::Fresh, vec![empty(999), page_of(vec![spent], Some(999))], 0, Some((Pending, false))),
            ("absent and dropped", Before::Released, vec![empty(1001), empty(1001)], 0, Some((Dead("the mempool dropped it"), false))),
            ("absent and parked", Before::Holding, vec![empty(1001), empty(1001)], 0, Some((Pending, false))),
            ("absent and unknown", Before::Fresh, vec![empty(1001), empty(1001)], 0, Some((Pending, false))),
            ("gone since its confirmation", Before::Fresh, vec![empty(1001), empty(1001)], 1000, Some((Pending, true))),
            ("absent below its confirmation", Before::Fresh, vec![empty(999), empty(999)], 1000, Some((Pending, false))),
            ("the names lookup fails", Before::Fresh, vec![empty(1001)], 0, None),
            ("the hint lookup fails", Before::Fresh, vec![], 0, None),
        ];
        for (name, before, pages, confirmed, want) in rows {
            let lease_as = || {
                let lease = WalletLease::new();
                let spend = match before {
                    Before::Fresh => None,
                    Before::Holding => Some(lease.park_with_bundle([(c, 900)], &bundle, money()).unwrap().spend),
                    Before::Released => {
                        lease.remember(&[(c, LeaseWord::Dropped)]);
                        None
                    }
                };
                (lease, spend)
            };
            let (now_lease, now_spend) = lease_as();
            let now = standing(&now_lease, &chain_of(pages.clone()), WriteCoins::one(c), hint, now_spend, confirmed).await;
            let (then_lease, then_spend) = lease_as();
            let then = standing_before_the_split(&then_lease, &chain_of(pages), c, hint, then_spend, confirmed).await;
            assert_eq!(now, then, "{name}: as before the split");
            assert_eq!(now, want, "{name}");
        }
    }

    /// The memo check at the beacon and presence verdicts: each reads the
    /// digest its mark keeps, and its coin under the hint confirms it only if
    /// the input's spend made that coin carrying the hint and that memo. The
    /// coin made again by another write of ours from the input — under
    /// another hint, or under the same with another memo — still listed under
    /// the mark's hint (a row an orphaned block left) is a stale row: not
    /// confirmed, and, its input spent and the lease holding no spend of it,
    /// its coin went to another spend of ours. A mark an older node saved
    /// keeps no digest, and is judged by its hint alone; a malformed digest
    /// is none.
    #[tokio::test]
    async fn the_beacon_and_presence_verdicts_confirm_a_write_only_by_the_memo_its_mark_keeps() {
        use crate::chia_chain::{testing::Scripted, CoinRecord};
        use crate::chia_resolve::WriteStanding::{Confirmed, Dead};
        let input = Coin::new(Bytes32::new([141u8; 32]), Bytes32::new([2u8; 32]), 1);
        let (hint, other_hint) = (Bytes32::new([142u8; 32]), Bytes32::new([143u8; 32]));
        let made = Coin::new(input.coin_id(), Bytes32::new([4u8; 32]), 1);
        let payer = Payer::of(&SecretKey::from_seed(&[144u8; 32]));
        let write = MemoWrite { coins: WriteCoins::one(input.coin_id()), acked: true, spend: None, memo: crate::chia_resolve::memo_digest(b"our write"), payer };
        // The coin listed under the hint, then the input spent at its height;
        // the input's spend carried `carried` under `carried_hint`.
        let chain = |carried_hint: Bytes32, carried: &[u8]| {
            Scripted::new(vec![
                page_of(vec![CoinRecord { coin: made, confirmed_block_index: 1000, spent: false, spent_block_index: 0 }], Some(1001)),
                page_of(vec![CoinRecord { coin: input, confirmed_block_index: 900, spent: true, spent_block_index: 1000 }], Some(1001)),
            ])
            .with_spend(input.coin_id(), crate::chia_chain::testing::memo_spend(&made, carried_hint, carried))
        };
        let confirmed = Some((Confirmed { height: 1000, seen_at: Some(1001) }, false));
        let elsewhere = Some((Dead("its coin went to another spend of ours"), false));
        let beacon = BeaconMark::written(5, 1, hint, &write, "n".into());
        let presence = NodePublishMark::written(5, 1, "a".into(), 1, hint, &write, "n".into());
        let ours = beacon.memo.clone();
        assert_eq!(presence.memo, ours);
        let rows: Vec<(String, Bytes32, &[u8], _, &str)> = vec![
            (ours.clone(), hint, &b"our write"[..], confirmed.clone(), "its own memo"),
            (ours.clone(), other_hint, &b"our write"[..], elsewhere.clone(), "the coin made again under another hint"),
            (ours, hint, &b"another write"[..], elsewhere.clone(), "the coin made again under this hint with another memo"),
            (String::new(), hint, &b"another write"[..], confirmed.clone(), "an older node's mark: the hint alone"),
            (String::new(), other_hint, &b"our write"[..], elsewhere, "an older node's mark still tells another hint apart"),
            ("zz".into(), hint, &b"another write"[..], confirmed, "a malformed digest is none"),
        ];
        for (memo, carried_hint, carried, want, why) in rows {
            let on = chain(carried_hint, carried);
            assert_eq!(beacon_standing_on(&WalletLease::new(), T11, &on, &BeaconMark { memo: memo.clone(), ..beacon.clone() }).await, want, "beacon: {why}");
            assert_eq!(*on.asked_spends.lock().unwrap(), vec![(input.coin_id(), 1000)], "beacon: {why}");
            let on = chain(carried_hint, carried);
            assert_eq!(presence_standing_on(&WalletLease::new(), T11, &on, &NodePublishMark { memo, ..presence.clone() }).await, want, "presence: {why}");
        }
    }

    /// The digest a write's mark keeps, made with its bundle ([`memo_bundle`],
    /// the one place a writer the SSF wallet's keys pay for makes it; the
    /// burner builder makes its own the same way,
    /// `claim_write::build_burner_bundle`), is the digest of the memo its
    /// readers take from its spend ([`crate::chia_resolve::extract_ciphertext`])
    /// and of the second memo of the output the writer's verdict reads
    /// ([`crate::chia_resolve::output_memos`] of the coin the write makes). A
    /// digest of anything else, or a memo laid out otherwise by the builder,
    /// would have every write the SSF wallet's keys pay for judged a stale
    /// row of its own coin, and written again.
    #[test]
    fn a_writes_memo_digest_is_the_one_its_readers_take_from_its_spend() {
        use crate::chia_network::ChiaNet;
        let sk = SecretKey::from_seed(&[14u8; 32]);
        let coin = Coin::new(Bytes32::new([153u8; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000);
        let hint = Bytes32::new([154u8; 32]);
        let body = b"a sealed write".to_vec();
        let (bundle, memo) = memo_bundle(ChiaNet::Testnet11, &sk, coin, hint, body.clone()).unwrap();
        assert_eq!(bundle, build_publish_bundle(ChiaNet::Testnet11, &sk, coin, hint, Bytes::new(body)).unwrap(), "the one builder's bundle");
        assert_eq!(bundle.coin_spends.len(), 1);
        let spend = crate::chia_chain::PuzzleAndSolution {
            puzzle_reveal: bundle.coin_spends[0].puzzle_reveal.clone(),
            solution: bundle.coin_spends[0].solution.clone(),
        };
        let read = crate::chia_resolve::extract_ciphertext(&spend, hint).unwrap().expect("a reader opens the memo under the hint");
        assert_eq!(memo, crate::chia_resolve::memo_digest(&read), "the digest of what a reader opens");
        let ours = Coin::new(coin.coin_id(), our_puzzle_hash(&sk), coin.amount - PUBLISH_FEE);
        let memos = crate::chia_resolve::output_memos(&spend, ours.puzzle_hash, ours.amount).unwrap().expect("the spend makes the write's coin");
        assert_eq!(memos.len(), 2, "[hint, memo]");
        assert_eq!(memos[0].as_ref(), hint.as_ref());
        assert_eq!(memo, crate::chia_resolve::memo_digest(memos[1].as_ref()), "the digest of the memo the verdict reads");
        assert!(ChiaNet::ALL.iter().filter(|net| !net.is_test()).all(|net| memo_bundle(*net, &sk, coin, hint, vec![1]).is_err()), "off a test network, refused as the builder refuses");
    }

    /// 💸 A memo spend the SSF wallet's key pays for
    /// ([`build_publish_bundle`]) pays the farmers [`PUBLISH_FEE`], reserved
    /// so that nobody it passes can take it, for the largest record there is
    /// too: at least 6 mojos per unit of cost under the rules before the
    /// second hard fork and after it, where farmers ask 4 and a full pool 5.
    /// A coin that would be left with nothing pays for none.
    #[test]
    fn a_memo_spend_of_the_ssf_wallets_pays_the_farmers_whatever_it_carries() {
        use crate::chia_lane::{KX_SEAL_OVERHEAD, RECORD_V2_LEN};
        let sk = SecretKey::from_seed(&[0x23; 32]);
        let hint = Bytes32::new([0x24; 32]);
        let coin = |amount: u64| Coin::new(Bytes32::new([0x25; 32]), our_puzzle_hash(&sk), amount);
        for len in [0, 64, RECORD_V2_LEN + KX_SEAL_OVERHEAD] {
            for amount in [PUBLISH_FEE + 1, u64::MAX] {
                let body = Bytes::new((0..len).map(|i| (i * 7 + 13) as u8).collect::<Vec<_>>());
                let bundle = build_publish_bundle(T11, &sk, coin(amount), hint, body).unwrap();
                assert_eq!(crate::chia_resolve::bundle_fee(&bundle.coin_spends), Some(PUBLISH_FEE));
                let cost = chia_sdk_driver::spend_bundle_cost(&bundle.coin_spends, T11.constants(), None).unwrap();
                assert!(PUBLISH_FEE >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{len} bytes from {amount}: {cost}");
            }
        }
        for amount in [0, 1, PUBLISH_FEE] {
            let why = build_publish_bundle(T11, &sk, coin(amount), hint, Bytes::new(vec![1])).unwrap_err().to_string();
            assert_eq!(why, format!("a coin of {amount} mojos cannot pay the fee of {PUBLISH_FEE}"));
        }
    }

    /// A mark keeps the digest of its write's memo from the moment the write
    /// files it — presence, beacon and sent knock alike, beside its coins, its
    /// payer and the lease's number for the spend — and keeps it across a
    /// restart; a void presence mark forgets it with the write, its coins
    /// with it, and keeps its payer (stage 4 design §4.4, §8.3). A write the
    /// SSF wallet's keys pay for files its one coin as its parked input too,
    /// and the paying key as its payer, never none.
    #[test]
    fn each_mark_keeps_its_writes_memo_digest_and_a_void_one_forgets_it() {
        let payer = Payer::of(&SecretKey::from_seed(&[150u8; 32]));
        let write = MemoWrite { coins: WriteCoins::one(Bytes32::new([151u8; 32])), acked: false, spend: Some(9), memo: crate::chia_resolve::memo_digest(b"memo"), payer };
        let (hint, coin, digest) = (Bytes32::new([152u8; 32]), hex::encode([151u8; 32]), hex::encode(write.memo));
        let presence = NodePublishMark::written(5, 2, "a".into(), 100, hint, &write, "n".into());
        assert_eq!(
            presence,
            NodePublishMark {
                era: 5,
                writes: 2,
                addrs_sig: "a".into(),
                last_at: 100,
                hint: hex::encode(hint),
                confirmed: false,
                chain_seen: false,
                coin_id: coin.clone(),
                memo: digest.clone(),
                confirmed_height: 0,
                settled: false,
                spend: Some(9),
                node_id: Some("n".into()),
                parked: coin.clone(),
                payer: Some(payer.hex()),
            }
        );
        let void = presence.voided();
        assert_eq!(
            (void.memo.as_str(), void.coin_id.as_str(), void.parked.as_str(), void.spend),
            ("", "", "", None),
            "void: the write forgotten, its memo digest and its coins with it"
        );
        assert_eq!(void.hint, presence.hint, "the hint stays, as the era and the addresses do");
        assert_eq!(void.payer, Some(payer.hex()), "…and so does the payer, for the hint rule");
        let beacon = BeaconMark::written(5, 100, hint, &write, "n".into());
        assert_eq!(
            beacon,
            BeaconMark {
                era: 5,
                last_at: 100,
                hint: hex::encode(hint),
                node_id: Some("n".into()),
                coin_id: coin.clone(),
                memo: digest.clone(),
                confirmed: false,
                confirmed_height: 0,
                settled: false,
                spend: Some(9),
                parked: coin.clone(),
                payer: Some(payer.hex()),
            }
        );
        let req = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [2u8; 32], attempts: 1 };
        let knock = sent_knock_of(&req, 5, hint, &write, 100);
        assert_eq!(
            knock,
            SentKnock {
                host: "H".into(),
                room: "r".into(),
                era: 5,
                hint: hex::encode(hint),
                coin_id: coin.clone(),
                memo: digest,
                pushed_at: 100,
                confirmed_height: 0,
                last_rendezvous: 0,
                settled: false,
                spend: Some(9),
                parked: coin,
                payer: Some(payer.hex()),
            }
        );
        // Across a restart, each file keeps it.
        assert_eq!(serde_json::from_slice::<NodePublishMark>(&serde_json::to_vec(&presence).unwrap()).unwrap(), presence);
        assert_eq!(serde_json::from_slice::<BeaconMark>(&serde_json::to_vec(&beacon).unwrap()).unwrap(), beacon);
        assert_eq!(serde_json::from_slice::<SentKnock>(&serde_json::to_vec(&knock).unwrap()).unwrap(), knock);
    }

    /// Stage 4 design §4.1 and §4.4: a burner's write is filed by its
    /// gift g as the coin, its dish coin F as the parked input and the burner
    /// as the payer — presence, beacon and sent knock alike — and each mark
    /// reads back as exactly the coins the write is judged by, across a
    /// restart too. The burner is another payer than the money address. A
    /// void presence mark forgets g and F with the write, and keeps the
    /// burner as its payer.
    #[test]
    fn each_mark_files_a_burners_first_write_by_its_gift_its_dish_coin_and_the_burner_as_payer() {
        use crate::chia_burner::{BurnerRoot, MoneyKey};
        let wallet = SecretKey::from_seed(&[16u8; 32]);
        let key = BurnerRoot::of(&MoneyKey::new(wallet.clone()), T11).presence(&[17u8; 32], 5);
        let (g, f) = (Bytes32::new([155u8; 32]), Bytes32::new([156u8; 32]));
        let write = MemoWrite { coins: WriteCoins { parent: g, parked: f }, acked: true, spend: Some(11), memo: crate::chia_resolve::memo_digest(b"a burner's write"), payer: Payer::of_burner(&key) };
        let (hint, gift, dish, burner) = (Bytes32::new([157u8; 32]), hex::encode(g), hex::encode(f), Payer::of_burner(&key).hex());
        assert_ne!(burner, Payer::of(&wallet).hex(), "the burner, not the money address");
        let presence = NodePublishMark::written(5, 1, "a".into(), 100, hint, &write, "n".into());
        let beacon = BeaconMark::written(5, 100, hint, &write, "n".into());
        let req = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [2u8; 32], attempts: 1 };
        let knock = sent_knock_of(&req, 5, hint, &write, 100);
        let filed = [
            ("presence", &presence.coin_id, &presence.parked, &presence.payer),
            ("beacon", &beacon.coin_id, &beacon.parked, &beacon.payer),
            ("knock", &knock.coin_id, &knock.parked, &knock.payer),
        ];
        for (what, coin_id, parked, payer) in filed {
            assert_eq!((coin_id.as_str(), parked.as_str(), payer.as_deref()), (gift.as_str(), dish.as_str(), Some(burner.as_str())), "{what}");
            assert_eq!(WriteCoins::filed(coin_id, parked), Some(write.coins), "{what}: read back as the coins the write is judged by");
        }
        // Across a restart, each file keeps both.
        assert_eq!(serde_json::from_slice::<NodePublishMark>(&serde_json::to_vec(&presence).unwrap()).unwrap(), presence);
        assert_eq!(serde_json::from_slice::<BeaconMark>(&serde_json::to_vec(&beacon).unwrap()).unwrap(), beacon);
        assert_eq!(serde_json::from_slice::<SentKnock>(&serde_json::to_vec(&knock).unwrap()).unwrap(), knock);
        // Void: the write's coins go, its payer stays.
        let void = presence.voided();
        assert_eq!((void.coin_id.as_str(), void.parked.as_str()), ("", ""), "void: g and F forgotten with the write");
        assert_eq!(void.payer.as_deref(), Some(burner.as_str()), "the burner stays as its payer");
        assert_eq!(WriteCoins::filed(&void.coin_id, &void.parked), None, "nothing left to judge");
    }

    /// Stage 4 design §4.4 and §8 (3), (6): a `publish_marks.json` and a
    /// `beacon_mark.json` in the shape the build before this one writes
    /// (its coin, no parked input, no payer) load, with no parked input and
    /// no payer, and read back as their one coin, the parent and the parked
    /// input alike, so they are judged exactly as before.
    #[test]
    fn a_mark_an_older_node_saved_has_no_parked_input_or_payer_and_is_read_back_as_its_one_coin() {
        let dir = std::env::temp_dir().join(format!("ssf-older-marks-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let coin = Bytes32::new([158u8; 32]);
        let (coin_id, hint, memo) = (hex::encode(coin), "9f".repeat(32), "a0".repeat(32));
        let presence_path = dir.join(NODE_MARK_FILE);
        let presence_file = format!(
            r#"{{
  "era": 5,
  "writes": 2,
  "addrs_sig": "a",
  "last_at": 100,
  "hint": "{hint}",
  "confirmed": false,
  "chain_seen": false,
  "coin_id": "{coin_id}",
  "memo": "{memo}",
  "confirmed_height": 0,
  "settled": false,
  "spend": 9,
  "node_id": "n"
}}"#
        );
        std::fs::write(&presence_path, presence_file).unwrap();
        let presence = NodePublishMark::load(&presence_path).expect("an older node's presence mark loads");
        assert_eq!(
            presence,
            NodePublishMark {
                era: 5,
                writes: 2,
                addrs_sig: "a".into(),
                last_at: 100,
                hint: hint.clone(),
                confirmed: false,
                chain_seen: false,
                coin_id: coin_id.clone(),
                memo: memo.clone(),
                confirmed_height: 0,
                settled: false,
                spend: Some(9),
                node_id: Some("n".into()),
                parked: String::new(),
                payer: None,
            }
        );
        assert_eq!(WriteCoins::filed(&presence.coin_id, &presence.parked), Some(WriteCoins::one(coin)), "presence: its one coin is both");
        let beacon_path = dir.join(BEACON_MARK_FILE);
        let beacon_file = format!(
            r#"{{
  "era": 5,
  "last_at": 100,
  "hint": "{hint}",
  "node_id": "n",
  "coin_id": "{coin_id}",
  "memo": "{memo}",
  "confirmed": true,
  "confirmed_height": 1000,
  "settled": false,
  "spend": 9
}}"#
        );
        std::fs::write(&beacon_path, beacon_file).unwrap();
        let beacon = BeaconMark::load(&beacon_path).expect("an older node's beacon mark loads");
        assert_eq!(
            beacon,
            BeaconMark {
                era: 5,
                last_at: 100,
                hint,
                node_id: Some("n".into()),
                coin_id,
                memo,
                confirmed: true,
                confirmed_height: 1000,
                settled: false,
                spend: Some(9),
                parked: String::new(),
                payer: None,
            }
        );
        assert_eq!(WriteCoins::filed(&beacon.coin_id, &beacon.parked), Some(WriteCoins::one(coin)), "beacon: its one coin is both");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4: a mark whose parked input is malformed has
    /// nothing to judge, as one whose coin is malformed: the presence and
    /// beacon verdicts are `None` before the lease or the chain is asked, and
    /// never fall back to the one coin: for a burner's write that never
    /// lands, the lease and the spent height would then be asked about a gift
    /// the lease never parked and no chain holds, and the write would read
    /// pending for ever instead of dead. Filed whole, the same marks are
    /// looked up.
    #[tokio::test]
    async fn a_mark_whose_parked_input_is_malformed_is_not_judged_and_the_chain_is_not_asked() {
        use crate::chia_chain::testing::Scripted;
        let payer = Payer::of(&SecretKey::from_seed(&[159u8; 32]));
        let coins = WriteCoins { parent: Bytes32::new([160u8; 32]), parked: Bytes32::new([161u8; 32]) };
        let write = MemoWrite { coins, acked: true, spend: Some(3), memo: crate::chia_resolve::memo_digest(b"memo"), payer };
        let hint = Bytes32::new([162u8; 32]);
        let presence = NodePublishMark::written(5, 1, "a".into(), 100, hint, &write, "n".into());
        let beacon = BeaconMark::written(5, 100, hint, &write, "n".into());
        let asked = |chain: &Scripted| (chain.asked_spent.lock().unwrap().len(), chain.asked_names.lock().unwrap().len(), chain.asked_spends.lock().unwrap().len());
        for parked in ["zz", "0011"] {
            let chain = Scripted::new(vec![]);
            assert_eq!(presence_standing_on(&WalletLease::new(), T11, &chain, &NodePublishMark { parked: parked.into(), ..presence.clone() }).await, None, "presence: {parked}");
            assert_eq!(beacon_standing_on(&WalletLease::new(), T11, &chain, &BeaconMark { parked: parked.into(), ..beacon.clone() }).await, None, "beacon: {parked}");
            assert_eq!(asked(&chain), (0, 0, 0), "{parked}: the chain is not asked");
        }
        // Filed whole, each is looked up: a chain that answers nothing gives
        // no verdict this tick, once it was asked.
        let chain = Scripted::new(vec![]);
        assert_eq!(presence_standing_on(&WalletLease::new(), T11, &chain, &presence).await, None);
        assert_ne!(asked(&chain), (0, 0, 0), "presence: looked up");
        let chain = Scripted::new(vec![]);
        assert_eq!(beacon_standing_on(&WalletLease::new(), T11, &chain, &beacon).await, None);
        assert_ne!(asked(&chain), (0, 0, 0), "beacon: looked up");
    }

    /// 🛑 Stage 4 design §4.5 (1): the builder of every memo spend the SSF
    /// wallet's keys pay for refuses off a test network, before it signs,
    /// whichever of them pays (the money key, or the beacon key made from
    /// it). The burner builder, `claim_write::build_burner_bundle`, signs
    /// with a burner key alone and has no such refusal: its callers' gates
    /// are the operator's beacon switch and the player's LIST ME (§4.5
    /// (6)). A test
    /// network builds the spend as before. The refusal says what the wallet
    /// does not pay for, and the log line names what is written there and
    /// from which keys.
    #[test]
    fn off_a_test_network_the_ssf_wallet_pays_for_no_memo_spend() {
        use crate::chia_network::ChiaNet;
        let money = SecretKey::from_seed(&[12u8; 32]);
        let beacon = beacon_wallet_key(&money);
        let hint = Bytes32::new([4u8; 32]);
        for net in ChiaNet::ALL {
            for sk in [&money, &beacon] {
                let coin = Coin::new(Bytes32::new([3u8; 32]), our_puzzle_hash(sk), PUBLISH_FEE + 1000);
                let built = build_publish_bundle(net, sk, coin, hint, Bytes::new(vec![1, 2, 3]));
                if net.is_test() {
                    let bundle = built.unwrap();
                    assert_eq!(bundle.coin_spends.len(), 1, "{net:?}");
                    assert_eq!(money_memo_refusal(net), None);
                    assert_eq!(money_memo_line(net), None);
                    assert!(refuse_money_memo(net).is_ok());
                } else {
                    let err = built.unwrap_err();
                    let refused = err.downcast_ref::<MoneyMemoRefused>().expect("refused by the rule, not by a failed build");
                    // It says what the wallet does not pay for, and nothing
                    // of whether the node lists: that is LIST ME's to say.
                    assert_eq!(refused.0, "on Chia mainnet the SSF wallet pays for no Phone Book write");
                    assert_eq!(err.to_string(), refused.0);
                    assert_eq!(refuse_money_memo(net), Err(refused.clone()), "asked again, the same answer");
                }
            }
        }
        // The line says what is written there and by which key: the
        // listing and the knocks while LIST ME is on, the beacon where it is
        // turned on, each from a key of its own, and no room record. It does
        // not say the node only reads, nor whether LIST ME is on: the
        // switch has its own line (`chia_listing::start_line`).
        let line = money_memo_line(ChiaNet::Mainnet).unwrap();
        assert_eq!(
            line,
            "⛓️ ChiaHub: on Chia mainnet the SSF wallet pays for no chain write. This node's listing and knocks, while LIST ME is on, and its beacon, where it is lit (the SpacePhone's Network settings, or SSF_CHIA_BEACON=1), are each written from a key of their own that the lobby dish funds. No room record is written there. It still reads the chain."
        );
        assert!(!line.contains("only reads") && !line.contains("until burner keys") && !line.contains("yet"), "{line}");
        // The refusal is short enough for a row of the page to repeat whole
        // (phoneBook.ts ERROR_MAX cuts a node's text past 180 characters),
        // and neither claims nor denies a listing.
        let why = money_memo_refusal(ChiaNet::Mainnet).unwrap();
        assert!(why.chars().count() <= 160 && !why.contains('\u{2014}'), "{why}");
        assert!(!why.contains("not listed") && !why.contains("yet") && !why.contains("writes no"), "{why}");
    }

    /// ⛓️ A spend signed for one network is signed over that network's
    /// AGG_SIG data: it verifies under its own constants and fails the
    /// RequiredSignature check under the other's.
    #[test]
    fn a_spend_signed_for_one_network_fails_under_the_others_constants() {
        use crate::chia_network::ChiaNet;
        let sk = SecretKey::from_seed(&[11u8; 32]);
        let coin = Coin::new(Bytes32::new([3u8; 32]), our_puzzle_hash(&sk), PUBLISH_FEE + 1000);
        let hint = Bytes32::new([4u8; 32]);
        let verifies = |bundle: &SpendBundle, under: ChiaNet| {
            let mut a = Allocator::new();
            let constants = AggSigConstants::from(under.constants());
            let required = RequiredSignature::from_coin_spends(&mut a, &bundle.coin_spends, &constants).unwrap();
            assert!(!required.is_empty(), "a standard spend asks for a signature");
            let pairs: Vec<(PublicKey, Vec<u8>)> = required
                .iter()
                .map(|r| match r {
                    RequiredSignature::Bls(bls) => (bls.public_key, bls.message()),
                    RequiredSignature::Secp(_) => panic!("no secp on a standard spend"),
                })
                .collect();
            chia_bls::aggregate_verify(&bundle.aggregated_signature, pairs)
        };
        // The memo spend is built on testnet11 only (mainnet refuses it,
        // `off_a_test_network_the_ssf_wallet_pays_for_no_memo_spend`), so its
        // coin spends are signed for each network by the shared signer, the
        // part that takes the network.
        let t11 = build_publish_bundle(ChiaNet::Testnet11, &sk, coin, hint, Bytes::new(vec![1, 2, 3])).unwrap();
        for signed in ChiaNet::ALL {
            let bundle = sign_standard_spends(signed, &sk, t11.coin_spends.clone()).unwrap();
            for under in ChiaNet::ALL {
                assert_eq!(verifies(&bundle, under), signed == under, "signed for {signed:?}, checked under {under:?}");
            }
        }
        assert_eq!(sign_standard_spends(ChiaNet::Testnet11, &sk, t11.coin_spends.clone()).unwrap(), t11, "the builder signs as the signer does");
        let main = sign_standard_spends(ChiaNet::Mainnet, &sk, t11.coin_spends.clone()).unwrap();
        assert_eq!(t11.coin_spends, main.coin_spends, "the same spend; only the signature differs");
        assert_ne!(t11.aggregated_signature, main.aggregated_signature);
    }

    /// Stage 4 design §8 (2), §13 row 12: burner keys are the only keys the
    /// publisher writes with, on every network, and nothing turns them off.
    /// On a test network the start line says what they do in this build:
    /// the listing and each knock written from burner keys of their own, a
    /// knock once per host and room per edition, the waits that use no
    /// attempt, a busy chain among them, and the beacon, where it is on,
    /// written from a key of its own that the lobby dish funds. It says who
    /// pays the farmers, and ends by saying the SSF wallet pays for none of
    /// them. Off a
    /// test network that line is not said: [`money_memo_line`] says there
    /// what the node writes.
    ///
    /// `SSF_CHIA_BURNERS` is no longer read. A node started with it set says
    /// so once, in the same words whatever it holds and on every network,
    /// `0` among them, which on a test network used to move the writes to
    /// the wallet's own address. Unset, nothing is said. No environment is
    /// read.
    #[test]
    fn burner_keys_are_the_only_keys_and_the_old_variable_is_said_to_be_unread() {
        use crate::chia_network::ChiaNet;
        use std::ffi::OsStr;
        const ON: &str = "⛓️ ChiaHub burners: on for testnet11. The Phone Book listing is written from a burner key the lobby dish funds, and goes out in each edition's first day, within about an hour of coming online after it, or at once for a station not listed last edition. Each knock is written from a burner key of its own, funded the same way, once per host and room per edition: a knock's key that has written is never written again. A knock that only waits (no mojo ready in the lobby dish, the edition's 32 gifts given, a spend still settling, the chain unread, busy or slow) uses none of its 3 attempts and is tried again in 5 minutes. Where the beacon is lit (the SpacePhone's Network settings, or SSF_CHIA_BEACON=1) it is written from a key of its own, funded the same way, in each edition's first day or within about an hour of coming online after it. SSF_CHIA_CLAIM_WRITE_TEST=1 runs one claim-and-write from the lobby dish at startup. The dish pays the farmers' fee of each write. The SSF wallet pays for none of these writes.";
        assert_eq!(burners_line(ChiaNet::Testnet11).as_deref(), Some(ON));
        for net in ChiaNet::ALL {
            let line = burners_line(net);
            assert_eq!(line.is_some(), net.is_test(), "said on a test network alone ({net:?})");
            if let Some(line) = line {
                assert!(line.contains(net.name()), "{line}");
                assert!(!line.contains(BURNERS_ENV) && !line.contains("=0"), "no variable turns them off: {line}");
                assert!(line.ends_with("The SSF wallet pays for none of these writes."), "{line}");
            }
        }
        const NOTE: &str = "⛓️ ChiaHub: SSF_CHIA_BURNERS is set and is no longer read. Burner keys, which the lobby dish funds, are the only keys this node writes its Phone Book listing, its knocks and its beacon with, on every network. The SSF wallet pays for none of them.";
        assert_eq!(burners_env_note(None), None, "unset: nothing is said");
        for raw in ["0", "1", "", "true", "false", "yes", "no", "off", " 0", "0 ", "00"] {
            assert_eq!(burners_env_note(Some(OsStr::new(raw))).as_deref(), Some(NOTE), "{raw:?}");
        }
        #[cfg(unix)]
        {
            use std::os::unix::ffi::OsStrExt;
            for raw in [&[0xffu8][..], &[b'0', 0xff][..]] {
                assert_eq!(burners_env_note(Some(OsStr::from_bytes(raw))).as_deref(), Some(NOTE), "not UTF-8 ({raw:?})");
            }
        }
        assert!(NOTE.contains(BURNERS_ENV), "the note names the variable");
    }

    /// Stage 4 design §4.5 (6): the listing arm's word for a tick
    /// ([`findable_now`]) is LIST ME's, and only where the run may list at
    /// all. With the switch off there is none, whatever the run allows; and
    /// with `SSF_CHIA_FINDABLE=0` or a contact key for this run only
    /// (`may_list` false) the switch's word is not passed on, so the
    /// variable still wins over a LIST ME that is on.
    #[test]
    fn the_listing_arm_runs_only_with_list_mes_word_and_where_the_run_may_list() {
        let word = crate::chia_listing::Listed::for_test();
        assert!(findable_now(Some(&word), true).is_some(), "LIST ME on, and the run may list");
        assert!(findable_now(Some(&word), false).is_none(), "SSF_CHIA_FINDABLE=0 (or no durable contact key) wins over LIST ME");
        for may_list in [false, true] {
            assert!(findable_now(None, may_list).is_none(), "LIST ME off: no word, may list {may_list}");
        }
    }

    /// Two peers' refusals of one push, as the lane joins them: both
    /// mempools full, both nodes taking none until the next block, and a
    /// lost race told by one peer beside a full mempool.
    const FULL: &str = "a: INVALID_FEE_TOO_CLOSE_TO_ZERO; b: INVALID_FEE_LOW_FEE";
    const SYNCING: &str = "a: NO_TRANSACTIONS_WHILE_SYNCING; b: NO_TRANSACTIONS_WHILE_SYNCING";
    const LOST_AND_FULL: &str = "a: DOUBLE_SPEND; b: INVALID_FEE_TOO_CLOSE_TO_ZERO";

    /// The [`knock_failures`] rows of a push every peer refused only because
    /// the chain takes no write just now ([`chain_wait`]): waits.
    const BUSY: &str = "a push every peer refused for its fee, the chain busy";
    const SLOW: &str = "a push every peer refused until the next block, the chain slow";

    /// Real errors of each kind a knock can fail with, as the code that
    /// fails makes them where a test can reach it: the waits of stage 4
    /// design §5.2 first, then the failures. The chain's are read from a
    /// chain that answers nothing, the lease's from a lease sealed by an
    /// unreadable file and one whose file cannot be saved, the dish's from
    /// `claim_to`, and the seal's from a host card whose key is a low-order
    /// point. The burner writer's waits and a push the peers refused are
    /// their own values, of the types its seam returns them as: chain_tests
    /// drives the seam to every wait but `PeakUnavailable`, which
    /// claim_write's own tests reach on a chain with no peak, and to a push
    /// every peer refused. A broken burner rule is the rule checker's own
    /// refusal (`check_burner_spends`), since the seam builds only from
    /// inputs that keep the rules. Three of the pushes refused carry two
    /// peers' reasons, joined as the lane joins them: both for the fee,
    /// which is the chain being busy ([`BUSY`], §10), both until the next
    /// block, which is the chain being slow ([`SLOW`]), and one for each of a
    /// lost race and the fee. The first two are waits, the third is not.
    ///
    /// Last come the drops: the knocks that are not written and are never
    /// tried again ([`knock_not_written`]). One is a room's word withdrawn at
    /// spend time, as [`knock_leave`] gives it for a room with no cap
    /// ([`Withdrawn`]). The other is a knock whose own key already wrote this
    /// era, the knock writer's own value (`claim_write::AlreadyKnocked`, of
    /// the type its seam returns it as), which claim_write's own tests drive
    /// the writer to.
    async fn knock_failures(test: &str) -> (KnockErrors, KnockErrors, KnockErrors) {
        use super::claim_write::{check_burner_spends, AlreadyKnocked, BurnerRule, BurnerWait};
        use crate::chia_chain::testing::{Scripted, Unanswering};
        use crate::chia_faucet::{claim_to, ClaimToError};
        use rand::SeedableRng;
        let nobody = Bytes32::new([0xc1; 32]);
        let mut rng = rand::rngs::StdRng::seed_from_u64(9);
        let dir = std::env::temp_dir().join(format!("ssf-knock-attempts-{test}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let sealed = WalletLease::new();
        std::fs::write(dir.join("sealed.json"), b"not a lease").unwrap();
        sealed.restore(&dir.join("sealed.json"), money());
        let unsaved = WalletLease::new();
        unsaved.restore(&dir.join("missing").join("wallet_lease.json"), money());
        let empty = || SpendBundle::new(vec![], chia_bls::Signature::default());
        let coin = Bytes32::new([0xc2; 32]);
        let empty_dish = crate::chia_chain::CoinListing { records: vec![], truncated: false, next_cursor: None, judged_at: None };
        let host = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts: 0 };
        let iroh_sk = iroh::SecretKey::from_bytes(&[5u8; 32]);

        let waits: Vec<(&'static str, anyhow::Error)> = vec![
            ("a burner's spend in flight", BurnerWait::Held.into()),
            ("a burner's bundle settling", BurnerWait::Settling.into()),
            ("a burner's listing cut short", BurnerWait::ListingCutShort.into()),
            ("a knock's key unread, its listing or its parents' lookup cut short", BurnerWait::KnockKeyUnread.into()),
            ("no peak for a burner's gift", BurnerWait::PeakUnavailable.into()),
            ("no lobby coin for a burner", BurnerWait::NoCoinReady.into()),
            ("the fuse blown", BurnerWait::FuseBlown { era: 3 }.into()),
            ("a burner's first write behind the SSF wallet's spend", BurnerWait::MoneyInFlight.into()),
            ("a knock's key beside the SSF wallet's knock under its hint", BurnerWait::MoneyUnderHint.into()),
            ("no dish coin ready", claim_to(T11, &Scripted::new(vec![empty_dish]).with_peak(200), nobody, |_| false, &mut rng).await.unwrap_err()),
            ("no peak for the dish", claim_to(T11, &Unanswering, nobody, |_| false, &mut rng).await.unwrap_err()),
            ("the dish's listing unread", claim_to(T11, &Scripted::new(vec![]).with_peak(200), nobody, |_| false, &mut rng).await.unwrap_err()),
            ("the lease sealed", sealed.ensure_open().unwrap_err().into()),
            ("the lease sealed, at the push", push_parked_with(&sealed, &Unanswering, money(), empty(), [coin]).await.unwrap_err().into()),
            ("the lease unsaved, at the push", push_parked_with(&unsaved, &Unanswering, money(), empty(), [coin]).await.unwrap_err().into()),
            ("the wallet's listing unread", find_spendable_coin_on(&WalletLease::new(), &Unanswering, Bytes32::new([0xa1; 32])).await.unwrap_err()),
            ("the peak unread", Unanswering.peak_height().await.unwrap_err().into()),
            ("a wait under a context", anyhow::Error::from(BurnerWait::NoCoinReady).context("knock on H")),
            (BUSY, PushError::Rejected(FULL.into()).into()),
            (SLOW, PushError::Rejected(SYNCING.into()).into()),
        ];
        let failures: Vec<(&'static str, anyhow::Error)> = vec![
            ("a push every peer refused, a lost race", PushError::Rejected("addr: DOUBLE_SPEND".into()).into()),
            ("a push one peer refused as spent and one for its fee", PushError::Rejected(LOST_AND_FULL.into()).into()),
            ("a host card whose key cannot be sealed to", knock_memo(T11, &iroh_sk, &host, &[6u8; 32], 0, coin, None, 1_791_700_000).unwrap_err()),
            ("a burner rule the bundle breaks", check_burner_spends(T11, nobody, &[]).unwrap_err().into()),
            ("a burner paying more than itself", BurnerRule::R5.into()),
            ("a claim the dish refuses", ClaimToError::Refused("no claim here").into()),
            ("an untyped error", anyhow!("memo alloc failed")),
        ];
        let drops: Vec<(&'static str, anyhow::Error)> = vec![
            (WITHDRAWN, anyhow::Error::from(knock_leave(None, false, true, true, &[0; 32]).unwrap_err())),
            (ALREADY_KNOCKED, AlreadyKnocked.into()),
        ];
        let _ = std::fs::remove_dir_all(&dir);
        (waits, failures, drops)
    }

    /// One list of [`knock_failures`]: each row names what failed, and holds
    /// the error.
    type KnockErrors = Vec<(&'static str, anyhow::Error)>;

    /// The [`knock_failures`] drop of a room's word withdrawn at spend time.
    const WITHDRAWN: &str = "a room's word withdrawn at spend time";

    /// The [`knock_failures`] drop of a knock whose own key already wrote
    /// this era.
    const ALREADY_KNOCKED: &str = "a knock's key that already wrote this era";

    /// Stage 4 design §5.2: a knock that only waits (a burner's spend in
    /// flight or settling, no dish coin, the lease not parking, the chain
    /// unread, busy or slow) uses no attempt, and every other failure uses
    /// one, a push the peers refused for the write itself and a host card
    /// that can never be sealed to among them, so a request that can never
    /// leave is still dropped after its attempts. A push refused for its fee
    /// by every peer, or until the next block, is the chain busy or slow and
    /// a wait: at one attempt a tick, three minutes of it would end the knock.
    /// No other row reads so, the push one peer refused as spent among them.
    /// A knock withdrawn at spend time, or whose own key already wrote, is
    /// neither a wait nor a failure: it is dropped with its own line, and no
    /// wait or failure is.
    #[tokio::test]
    async fn a_knock_that_only_waits_uses_no_attempt_and_every_other_failure_uses_one() {
        let (waits, failures, drops) = knock_failures("attempts").await;
        let host = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts: 0 };
        let named = |list: &[(&str, anyhow::Error)], name: &str| list.iter().find(|(what, _)| *what == name).map(|(_, e)| format!("{e:#}")).unwrap();
        assert!(named(&failures, "a host card whose key cannot be sealed to").contains("low-order point"), "the seal's own error");
        assert!(named(&waits, "the dish's listing unread").starts_with("coin lookup: unanswered"), "the listing's own error");
        assert_eq!(named(&waits, BUSY), "the chain is busy (its mempools are full, and what they hold pays more)");
        assert_eq!(named(&waits, SLOW), "the chain is slow (its nodes take no write until the next block)");
        for (what, e) in &waits {
            assert!(is_typed_wait(e), "{what} is a wait: {e:#}");
            assert!(!knock_attempt_counts(e), "{what} uses no attempt: {e:#}");
            let chains = match *what {
                BUSY => Some(ChainWait::Busy),
                SLOW => Some(ChainWait::Slow),
                _ => None,
            };
            assert_eq!(chain_wait(e), chains, "{what}: {e:#}");
        }
        for (what, e) in &failures {
            assert!(!is_typed_wait(e), "{what} is no wait: {e:#}");
            assert!(knock_attempt_counts(e), "{what} uses an attempt: {e:#}");
        }
        for (what, e) in &drops {
            assert!(!is_typed_wait(e), "{what} is no wait: {e:#}");
            assert!(knock_dropped_line(&host, e).is_some(), "{what} is dropped with its line: {e:#}");
        }
        for (what, e) in waits.iter().chain(&failures) {
            assert_eq!(knock_dropped_line(&host, e), None, "{what} is not dropped: {e:#}");
        }
    }

    /// Stage 4 design §10, Mempool full: a push every peer refused for its
    /// fee, under either of the names a full mempool gives, waits for a busy
    /// chain; one that every peer refused so, or because it takes no write
    /// until the next block, any of them, waits for a slow one. One peer's
    /// reason or two joined as the lane joins them, and read under a writer's
    /// context. A refusal in which any peer gave another reason is no wait: a
    /// lost race's DOUBLE_SPEND, a peer behind the input's block, a mempool
    /// conflict, or no reason at all. Nor is anything but a refusal: another
    /// wait, a push unanswered or not sent, or an untyped error naming the
    /// code. What a line or the Phone Book shows of a refusal names each
    /// reason once and no peer's address.
    #[test]
    fn a_push_refused_for_its_fee_or_until_the_next_block_waits_for_the_chain_and_nothing_else_does() {
        use super::claim_write::BurnerWait;
        use ChainWait::*;
        for (reason, waits, names) in [
            ("203.0.113.5:58444: INVALID_FEE_TOO_CLOSE_TO_ZERO", Some(Busy), "INVALID_FEE_TOO_CLOSE_TO_ZERO"),
            ("[2001:db8::5]:58444: INVALID_FEE_LOW_FEE", Some(Busy), "INVALID_FEE_LOW_FEE"),
            (FULL, Some(Busy), "INVALID_FEE_TOO_CLOSE_TO_ZERO; INVALID_FEE_LOW_FEE"),
            (SYNCING, Some(Slow), "NO_TRANSACTIONS_WHILE_SYNCING"),
            ("a: NO_TRANSACTIONS_WHILE_SYNCING; b: INVALID_FEE_LOW_FEE", Some(Slow), "NO_TRANSACTIONS_WHILE_SYNCING; INVALID_FEE_LOW_FEE"),
            ("a: INVALID_FEE_LOW_FEE; b: NO_TRANSACTIONS_WHILE_SYNCING", Some(Slow), "INVALID_FEE_LOW_FEE; NO_TRANSACTIONS_WHILE_SYNCING"),
            (LOST_AND_FULL, None, "DOUBLE_SPEND; INVALID_FEE_TOO_CLOSE_TO_ZERO"),
            ("a: INVALID_FEE_TOO_CLOSE_TO_ZERO; b: DOUBLE_SPEND", None, "INVALID_FEE_TOO_CLOSE_TO_ZERO; DOUBLE_SPEND"),
            ("a: NO_TRANSACTIONS_WHILE_SYNCING; b: UNKNOWN_UNSPENT", None, "NO_TRANSACTIONS_WHILE_SYNCING; UNKNOWN_UNSPENT"),
            ("a: INVALID_FEE_TOO_CLOSE_TO_ZERO; b: MEMPOOL_CONFLICT", None, "INVALID_FEE_TOO_CLOSE_TO_ZERO; MEMPOOL_CONFLICT"),
            ("203.0.113.5:58444: DOUBLE_SPEND; [2001:db8::5]:58444: DOUBLE_SPEND", None, "DOUBLE_SPEND"),
            ("", None, ""),
        ] {
            assert_eq!(refusal_waits(reason), waits, "{reason:?}");
            assert_eq!(refusal_names(reason), names, "{reason:?}");
            let e = anyhow::Error::from(PushError::Rejected(reason.into())).context("presence");
            assert_eq!((chain_wait(&e), is_typed_wait(&e)), (waits, waits.is_some()), "{reason:?}, under a writer's context");
            assert_eq!(push_refused(&e).as_deref(), Some(names), "{reason:?}");
            let said = format!("{e:#}");
            assert_eq!(said, format!("presence: {}", waits.map_or(format!("push_tx rejected: {names}"), |w| w.words().to_string())));
            assert!(!said.contains("203.0.113.5") && !said.contains("2001:db8"), "no peer's address: {said}");
        }
        let others: Vec<(&str, anyhow::Error)> = vec![
            ("a burner's bundle settling", BurnerWait::Settling.into()),
            ("a push unanswered", PushError::Unanswered(anyhow!("timed out")).into()),
            ("a push not sent", PushError::NotSent(LeaseError::Sealed("unreadable".into())).into()),
            ("no lobby coin for a burner", BurnerWait::NoCoinReady.into()),
            ("an untyped error naming the code", anyhow!("x: INVALID_FEE_TOO_CLOSE_TO_ZERO")),
        ];
        for (what, e) in &others {
            assert_eq!((chain_wait(e), push_refused(e)), (None, None), "{what}: {e:#}");
        }
    }

    /// The beacon arm's failure line (stage 4 design §10). The lobby dish
    /// funds the beacon's key, so no line asks for funding: a push refused
    /// because the chain is busy or slow says the beacon waits and that waiting
    /// costs nothing, naming no peer's reason; a wait says it waits;
    /// anything else says it failed. (An older build's line, for a beacon
    /// its own wallet paid for, said that wallet is funded separately.)
    #[test]
    fn the_beacon_line_says_a_wait_waits_and_asks_for_no_funding() {
        let busy = anyhow::Error::from(PushError::Rejected(FULL.into())).context("beacon");
        let slow = anyhow::Error::from(PushError::Rejected(SYNCING.into())).context("beacon");
        let lost = anyhow::Error::from(PushError::Rejected("a: DOUBLE_SPEND; b: DOUBLE_SPEND".into())).context("beacon");
        let waits: Vec<anyhow::Error> = vec![
            claim_write::BurnerWait::NoCoinReady.into(),
            claim_write::BurnerWait::Held.into(),
            claim_write::BurnerWait::Settling.into(),
            claim_write::BurnerWait::FuseBlown { era: 7 }.into(),
        ];
        assert_eq!(
            beacon_failure_line(7, &busy),
            "⛓️ ChiaHub beacon: the era 7 beacon waits — the chain is busy (its mempools are full, and what they hold pays more); waiting costs nothing (retry in 5 min)"
        );
        assert_eq!(
            beacon_failure_line(7, &slow),
            "⛓️ ChiaHub beacon: the era 7 beacon waits — the chain is slow (its nodes take no write until the next block); waiting costs nothing (retry in 5 min)"
        );
        assert_eq!(beacon_failure_line(7, &lost), format!("⛓️ ChiaHub beacon: the era 7 beacon failed: {lost:#} (retry in 5 min)"), "a lost race failed");
        for e in &waits {
            assert_eq!(beacon_failure_line(7, e), format!("⛓️ ChiaHub beacon: the era 7 beacon waits: {e:#} (retry in 5 min)"), "a wait waits: {e:#}");
        }
        // T4's wait is tried again at each tick, and says so.
        let spaced = beacon_failure_line(7, &claim_write::BurnerWait::Spaced.into());
        assert_eq!(
            spaced,
            "⛓️ ChiaHub beacon: the era 7 beacon waits its turn: another write of this station went out a few minutes ago or is still in flight; this one goes out in its turn, some minutes after it (tried again at each tick)"
        );
        for line in waits.iter().chain([&busy, &slow, &lost]).map(|e| beacon_failure_line(7, e)).chain([spaced]) {
            assert!(!line.contains("funded separately") && !line.contains("fund "), "no line asks for funding: {line}");
        }
    }

    /// The beacon arm's success line says at its end that the beacon's own
    /// burner key wrote it, and nowhere else. It names the hint by its
    /// first 16 hex digits and no key, puzzle hash or address.
    #[test]
    fn the_beacons_sent_line_says_at_its_end_that_its_own_burner_key_wrote_it() {
        let hint = "0123456789abcdef".repeat(4);
        assert_eq!(
            beacon_sent_line(true, 7, &hint),
            "⛓️ ChiaHub beacon: published for era 7 · hint 0123456789abcdef — pending until its own coin is read back · from its own burner key"
        );
        assert_eq!(
            beacon_sent_line(false, 7, &hint),
            "⛓️ ChiaHub beacon: pushed, unanswered for era 7 · hint 0123456789abcdef — pending until its own coin is read back · from its own burner key"
        );
        for acked in [true, false] {
            let line = beacon_sent_line(acked, 7, &hint);
            assert_eq!(line.matches("burner").count(), 1, "{line}");
            assert!(!line.contains(&hint[16..]), "the hint is cut to 16 digits: {line}");
        }
        assert_eq!(
            beacon_sent_line(true, 7, "abcd"),
            "⛓️ ChiaHub beacon: published for era 7 · hint abcd — pending until its own coin is read back · from its own burner key",
            "a short hint is not cut past its end"
        );
    }

    /// The facts of a beacon try with everything the arm's rule asks for in
    /// place, under `g`'s root, in era `era` at `peak`.
    fn beacon_facts(g: &Gates, era: u64, peak: u32) -> BeaconFacts<'_> {
        BeaconFacts { reachable: true, serves_welcome: true, retry_ok: true, paused: false, root: &g.root, mark: None, era, peak, node_id: GATE_NODE }
    }

    /// T5 (stage 4 design §4.3): the beacon's slot opens slot(3, e) blocks
    /// into its era and stays open, for a run that saw the era before the
    /// slot. The slot is the same from a root made again from the same
    /// wallet, as after a restart, and is not the listing's.
    #[test]
    fn the_beacon_slot_opens_at_slot_3_and_stays_open() {
        use crate::chia_burner::{BurnerRoot, MoneyKey};
        let g = Gates::new();
        let clock = BeaconClock::default();
        let slot = |e: u64| g.root.slot(chia_lane::KIND_BEACON, e);
        let eras: Vec<u64> = (8u64..).filter(|&e| slot(e) >= 1).take(3).collect();
        for &e in &eras {
            let s = slot(e);
            assert!(!beacon_slot_open(&g.root, &clock, e, block(e, s - 1)), "era {e}: the block before the slot");
            for into in [s, s + 1, u64::from(ERA_BLOCKS - ERA_GUARD_BLOCKS) - 1] {
                assert!(beacon_slot_open(&g.root, &clock, e, block(e, into)), "era {e}: {into} blocks in");
            }
            let again = BurnerRoot::of(&MoneyKey::new(g.wallet.clone()), T11);
            assert_eq!(again.slot(chia_lane::KIND_BEACON, e), s, "era {e}: the same after a restart");
        }
        assert!((8u64..40).any(|e| slot(e) != g.slot(e)), "the beacon's slot is not the listing's");
    }

    /// T5 with T2's late start (stage 4 design §4.3): the beacon carries the
    /// node id in the clear, so a run that first sees an era past the
    /// beacon's slot does not write at its first tick. It draws a late start
    /// of 0 to [`LATE_START_MAX_BLOCKS`] blocks, once for the era, and the
    /// beacon is due that many blocks after the first peak, cut to end
    /// before the era guard ([`late_due_at`]). A run that saw the era before
    /// the slot draws none and waits for the slot. A new era draws again.
    #[test]
    fn a_beacon_whose_run_first_saw_the_era_past_its_slot_waits_a_late_start_drawn_once_an_era() {
        use crate::chia_burner::SLOT_BLOCKS;
        let g = Gates::new();
        let slot = |e: u64| g.root.slot(chia_lane::KIND_BEACON, e);
        let fits = |e: u64| (100..SLOT_BLOCKS - 100).contains(&slot(e));
        let e = (8u64..).find(|&e| fits(e) && fits(e + 1)).unwrap();
        let s = slot(e);

        let mut early = BeaconClock::default();
        let mut rng = seeded(1);
        assert!(!beacon_arm_due(&mut early, &beacon_facts(&g, e, block(e, 10)), &mut rng), "before the slot");
        assert_eq!(early.first, Some(FirstPeak { era: e, peak: block(e, 10), late: None }), "seen before the slot: no late start");
        assert!(!beacon_arm_due(&mut early, &beacon_facts(&g, e, block(e, s - 1)), &mut rng), "the block before the slot");
        assert!(beacon_arm_due(&mut early, &beacon_facts(&g, e, block(e, s)), &mut rng), "at the slot");
        assert_eq!(early.first.map(|f| f.peak), Some(block(e, 10)), "a later peak of the era changes nothing");

        let first = block(e, s + 50);
        let late_of = |seed: u64| {
            let mut clock = BeaconClock::default();
            let due = beacon_arm_due(&mut clock, &beacon_facts(&g, e, first), &mut seeded(seed));
            (clock, due)
        };
        let draws: Vec<u32> = (0..64).map(|seed| late_of(seed).0.first.and_then(|f| f.late).expect("past the slot: a late start is drawn")).collect();
        assert!(draws.iter().all(|&d| d <= LATE_START_MAX_BLOCKS), "{draws:?}");
        assert!(draws.iter().collect::<HashSet<_>>().len() > 8, "the draw follows the random source: {draws:?}");
        let seed = (0..64).find(|&seed| draws[seed as usize] >= 2).unwrap();
        let (mut clock, due_at_first) = late_of(seed);
        let d = draws[seed as usize];
        assert!(!due_at_first, "not at the first peak, {d} blocks before it is due");
        let mut other = seeded(999);
        assert!(!beacon_arm_due(&mut clock, &beacon_facts(&g, e, first + d - 1), &mut other), "the block before");
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: first, late: Some(d) }), "drawn once: a later peak of the era draws nothing");
        assert!(beacon_arm_due(&mut clock, &beacon_facts(&g, e, first + d), &mut other), "{d} blocks after the first peak");
        // The peak is noted whatever else holds: a tick that is not due
        // for another reason still fixes the era's first peak and its draw.
        let mut unreachable = BeaconClock::default();
        let not_due = BeaconFacts { reachable: false, ..beacon_facts(&g, e, first) };
        assert!(!beacon_arm_due(&mut unreachable, &not_due, &mut seeded(seed)), "not reachable: not due");
        assert_eq!(unreachable.first, Some(FirstPeak { era: e, peak: first, late: Some(d) }), "noted, and its late start drawn, on a tick that was not due");
        // At the slot itself a first peak draws too: at or past it.
        let mut at_slot = BeaconClock::default();
        beacon_arm_due(&mut at_slot, &beacon_facts(&g, e, block(e, s)), &mut seeded(seed));
        assert!(at_slot.first.is_some_and(|f| f.late.is_some()), "a first peak at the slot draws a late start");

        // A late start drawn near the era's end is cut to end the margin
        // before the guard, as the listing's is.
        let latest = era_start(e) + u64::from(ERA_BLOCKS - ERA_GUARD_BLOCKS - LATE_GUARD_MARGIN_BLOCKS);
        let before = u32::try_from(latest - 5).unwrap();
        let near_end = BeaconClock { first: Some(FirstPeak { era: e, peak: before, late: Some(LATE_START_MAX_BLOCKS) }), ..BeaconClock::default() };
        assert!(!beacon_slot_open(&g.root, &near_end, e, before + 4), "the block before the cut");
        assert!(beacon_slot_open(&g.root, &near_end, e, before + 5), "due the margin before the guard, not 192 blocks on");

        // A new era draws again, or draws nothing when it is seen before its slot.
        let next = block(e + 1, slot(e + 1) + 50);
        assert!(!beacon_slot_open(&g.root, &clock, e + 1, block(e + 1, slot(e + 1) - 1)), "last era's late start does not open the next era's slot");
        beacon_arm_due(&mut clock, &beacon_facts(&g, e + 1, next), &mut other);
        assert!(clock.first.is_some_and(|f| f.era == e + 1 && f.peak == next && f.late.is_some_and(|d| d <= LATE_START_MAX_BLOCKS)), "drawn again for the next era: {clock:?}");
        let mut turned = late_of(seed).0;
        beacon_arm_due(&mut turned, &beacon_facts(&g, e + 1, block(e + 1, 10)), &mut other);
        assert_eq!(turned.first, Some(FirstPeak { era: e + 1, peak: block(e + 1, 10), late: None }), "seen before its slot: none drawn");
    }

    /// 🕳️ The beacon's clock tells an absence as the listing's does
    /// ([`note_peak`]): the beacon names the node id in the clear, so a run
    /// that saw the era before the beacon's slot and came back past it
    /// waits a late start counted from the peak it came back at, and does
    /// not write on its first reachable tick awake. A run that stayed up
    /// writes at the slot.
    #[test]
    fn a_beacon_back_from_an_absence_with_its_slot_passed_waits_a_late_start_from_the_peak_it_came_back_at() {
        use crate::chia_burner::SLOT_BLOCKS;
        let g = Gates::new();
        let slot = |e: u64| g.root.slot(chia_lane::KIND_BEACON, e);
        let e = (8u64..).find(|&e| (100..SLOT_BLOCKS - 500).contains(&slot(e))).unwrap();
        let s = slot(e);
        let woke = block(e, s + 300);
        let slept = |seed: u64| {
            let mut clock = BeaconClock::default();
            assert!(!beacon_arm_due(&mut clock, &beacon_facts(&g, e, block(e, 10)), &mut seeded(seed)), "before the slot");
            let due = beacon_arm_due(&mut clock, &beacon_facts(&g, e, woke), &mut seeded(seed));
            (clock, due)
        };
        let draws: Vec<u32> = (0..64).map(|seed| slept(seed).0.first.and_then(|f| f.late).expect("back past the slot: a late start is drawn")).collect();
        assert!(draws.iter().all(|&d| d <= LATE_START_MAX_BLOCKS), "{draws:?}");
        assert!(draws.iter().collect::<HashSet<_>>().len() > 8, "the draw follows the random source: {draws:?}");
        let seed = (0..64u64).find(|&seed| draws[seed as usize] >= 2).unwrap();
        let d = draws[seed as usize];
        let (mut clock, due_on_waking) = slept(seed);
        assert!(!due_on_waking, "not on the first tick awake");
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: woke, late: Some(d) }), "counted from the peak it came back at");
        let mut other = seeded(999);
        assert!(!beacon_arm_due(&mut clock, &beacon_facts(&g, e, woke + d - 1), &mut other), "the block before");
        assert!(beacon_arm_due(&mut clock, &beacon_facts(&g, e, woke + d), &mut other), "{d} blocks after waking");

        // A run that stayed up across the slot, a peak every gap at most.
        let mut up = BeaconClock::default();
        let mut rng = seeded(seed);
        assert!(!beacon_arm_due(&mut up, &beacon_facts(&g, e, block(e, s - 1)), &mut rng));
        assert!(beacon_arm_due(&mut up, &beacon_facts(&g, e, block(e, s - 1 + u64::from(AWAY_GAP_BLOCKS))), &mut rng), "the gap itself is no absence");
        assert_eq!(up.first, Some(FirstPeak { era: e, peak: block(e, s - 1), late: None }));
        // One block more is an absence.
        let mut away = BeaconClock::default();
        beacon_sees_peak(&mut away, &g.root, block(e, s - 1), &mut rng);
        beacon_sees_peak(&mut away, &g.root, block(e, s + u64::from(AWAY_GAP_BLOCKS)), &mut rng);
        assert!(away.first.is_some_and(|f| f.peak == block(e, s + u64::from(AWAY_GAP_BLOCKS)) && f.late.is_some()), "{away:?}");
    }

    /// T2's first peak is the first one the run saw, not the first tick the
    /// beacon's arm was reached on (stage 4 design §4.3): the heartbeat
    /// notes each tick's peak before the listing's or a knock's arm can
    /// take the tick ([`beacon_sees_peak`]). A run that saw the era before
    /// the beacon's slot on a tick another arm took draws no late start,
    /// and is due at the slot; the same later tick with nothing noted
    /// before it would have drawn one. A run that saw the era past the slot
    /// counts its late start from that first peak, not from the first tick
    /// its arm reached. With no agreed peak nothing is noted.
    #[test]
    fn the_beacon_clock_notes_a_peak_on_a_tick_another_arm_took() {
        use crate::chia_burner::SLOT_BLOCKS;
        let g = Gates::new();
        let slot = |e: u64| g.root.slot(chia_lane::KIND_BEACON, e);
        let e = (8u64..).find(|&e| (100..SLOT_BLOCKS - 100).contains(&slot(e))).unwrap();
        let s = slot(e);
        let past = block(e, s + 3);
        // A seed whose late start, drawn at `past`, would not be over there.
        let seed = (0..64u64)
            .find(|&seed| {
                let mut unnoted = BeaconClock::default();
                !beacon_arm_due(&mut unnoted, &beacon_facts(&g, e, past), &mut seeded(seed)) && unnoted.first.is_some_and(|f| f.late.is_some_and(|d| d >= 2))
            })
            .expect("a seed that draws a late start of 2 blocks or more");

        // Seen before the slot, on a tick the listing's arm took: no late
        // start, so the beacon is due on the first tick past the slot.
        let mut clock = BeaconClock::default();
        beacon_sees_peak(&mut clock, &g.root, block(e, s - 2), &mut seeded(seed));
        assert_eq!(clock.first, Some(FirstPeak { era: e, peak: block(e, s - 2), late: None }), "noted before the slot: no late start");
        assert!(beacon_arm_due(&mut clock, &beacon_facts(&g, e, past), &mut seeded(seed)), "due past the slot, with no late start");

        // Seen past the slot on ticks other arms took: the late start runs
        // from that first peak, and later ticks' peaks change nothing.
        let first = block(e, s + 50);
        let mut late = BeaconClock::default();
        beacon_sees_peak(&mut late, &g.root, first, &mut seeded(seed));
        let d = late.first.and_then(|f| f.late).expect("past the slot: a late start is drawn");
        beacon_sees_peak(&mut late, &g.root, first + 40, &mut seeded(seed + 1));
        assert_eq!(late.first, Some(FirstPeak { era: e, peak: first, late: Some(d) }), "a later tick's peak changes nothing");
        assert!(d >= 2, "the seed's draw: {d}");
        assert!(!beacon_arm_due(&mut late, &beacon_facts(&g, e, first + d - 1), &mut seeded(seed + 2)), "the block before it is due");
        assert!(beacon_arm_due(&mut late, &beacon_facts(&g, e, first + d), &mut seeded(seed + 2)), "{d} blocks after the first peak the run saw");

        // A new era's peak is noted for that era.
        beacon_sees_peak(&mut late, &g.root, block(e + 1, 0), &mut seeded(seed));
        assert_eq!(late.first.map(|f| (f.era, f.peak)), Some((e + 1, block(e + 1, 0))), "the next era's first peak");

        // With no agreed peak nothing is noted.
        let mut untouched = BeaconClock::default();
        beacon_sees_peak(&mut untouched, &g.root, 0, &mut seeded(seed));
        assert_eq!((untouched.first, untouched.last_peak), (None, None));
    }

    /// What the page is shown of a lit beacon: the two conditions as they
    /// stand, and "sent" and "confirmed" only from a mark of this era under
    /// this node's own id. A mark of another era, or one another node id
    /// wrote from this folder, says nothing of this week's beacon.
    #[test]
    fn the_beacons_status_counts_only_this_eras_mark_under_this_node() {
        let mark = |era: u64, node: Option<&str>, confirmed: bool| BeaconMark { era, node_id: node.map(str::to_string), confirmed, ..Default::default() };
        let st = |m: Option<&BeaconMark>| beacon_status(7, true, false, m, "me");
        let none = st(None);
        assert_eq!((none.era, none.reachable, none.serves_welcome, none.sent, none.confirmed), (7, true, false, false, false));
        let flipped = beacon_status(7, false, true, None, "me");
        assert_eq!((flipped.reachable, flipped.serves_welcome), (false, true), "each condition is its own word");
        let pending = st(Some(&mark(7, Some("me"), false)));
        assert_eq!((pending.sent, pending.confirmed), (true, false), "sent, not yet read back");
        let landed = st(Some(&mark(7, Some("me"), true)));
        assert_eq!((landed.sent, landed.confirmed), (true, true));
        for (m, why) in [
            (mark(6, Some("me"), true), "last era's beacon"),
            (mark(8, Some("me"), true), "a mark from ahead"),
            (mark(7, Some("another"), true), "another node id's beacon"),
            (mark(7, None, true), "a mark that names no node"),
        ] {
            let s = st(Some(&m));
            assert_eq!((s.sent, s.confirmed), (false, false), "{why}");
        }
    }

    /// #440 review: after an era change the listing's or a knock's arm can
    /// take the tick before the beacon's own arm looks, and the last era's
    /// look ("sent, on the chain") must not be shown as this edition's.
    #[test]
    fn a_look_of_another_era_is_shown_no_longer_and_one_of_this_era_stays() {
        let look = |era: u64| beacon_status(era, true, true, Some(&BeaconMark { era, node_id: Some("me".to_string()), confirmed: true, ..Default::default() }), "me");
        // Last era's look, confirmed: gone at the first tick of the new era.
        let mut status = Some(look(6));
        assert!(status.is_some_and(|s| s.sent && s.confirmed));
        drop_other_eras_look(&mut status, 7);
        assert!(status.is_none(), "the page must not read era 6's beacon as era 7's");
        // This era's look stays, through any number of ticks.
        let mut status = Some(look(7));
        drop_other_eras_look(&mut status, 7);
        drop_other_eras_look(&mut status, 7);
        assert!(status.is_some_and(|s| s.era == 7 && s.sent && s.confirmed));
        // A look from ahead (the peers' agreed peak fell back an era) is no look of this era either.
        let mut status = Some(look(8));
        drop_other_eras_look(&mut status, 7);
        assert!(status.is_none());
        // No look: none.
        let mut status = None;
        drop_other_eras_look(&mut status, 7);
        assert!(status.is_none());
    }

    /// Whether the beacon arm tries a write, over every combination of what
    /// its rule asks for, the mark on record and the slot: reachable,
    /// serving the welcome room, the retry cadence passed, no beacon of
    /// this era as this node id on record, and the era's beacon slot open.
    /// The network is no part of it: the SSF wallet pays for no beacon
    /// anywhere, so its refusal off a test network holds nothing back
    /// (stage 4 design §13 rows 10 and 12). The pause for another copy of
    /// this station (§10) holds it whatever else is so.
    #[test]
    fn the_beacon_arm_is_due_from_its_slot_whatever_the_network() {
        let g = Gates::new();
        let e = (8u64..).find(|&e| g.root.slot(chia_lane::KIND_BEACON, e) >= 1).unwrap();
        let s = g.root.slot(chia_lane::KIND_BEACON, e);
        let mark = |era: u64, node: &str| BeaconMark { era, node_id: Some(node.into()), ..Default::default() };
        let marks = [None, Some(mark(e, GATE_NODE)), Some(mark(e - 1, GATE_NODE)), Some(mark(e, "another-node"))];
        let (mut rows, mut dues) = (0, 0);
        for bits in 0u8..16 {
            let (reachable, serves_welcome, retry_ok, paused) = (bits & 1 != 0, bits & 2 != 0, bits & 4 != 0, bits & 8 != 0);
            for m in &marks {
                for at_slot in [false, true] {
                    let peak = block(e, if at_slot { s } else { s - 1 });
                    let asked = reachable && serves_welcome && retry_ok && beacon_due(m.as_ref(), e, GATE_NODE);
                    let f = BeaconFacts { reachable, serves_welcome, retry_ok, paused, root: &g.root, mark: m.as_ref(), era: e, peak, node_id: GATE_NODE };
                    // A run that saw the era at its first block and stayed
                    // up, shown a peak two blocks before the slot at the
                    // latest: no late start.
                    let mut clock = BeaconClock::default();
                    clock.see_peak(e, block(e, 0), s, &mut seeded(1));
                    clock.see_peak(e, block(e, s.saturating_sub(2)), s, &mut seeded(1));
                    let want = asked && !paused && at_slot;
                    assert_eq!(
                        beacon_arm_due(&mut clock, &f, &mut seeded(2)),
                        want,
                        "reachable {reachable}, welcome {serves_welcome}, retry {retry_ok}, paused {paused}, mark {m:?}, at the slot {at_slot}"
                    );
                    rows += 1;
                    dues += u32::from(want);
                }
            }
        }
        assert_eq!(rows, 16 * 4 * 2);
        assert_eq!(dues, 3, "never under the pause, and with three of the four marks, at the slot");
        // The same rule under a root of every network, for a run that saw
        // the era before its slot and stayed up.
        for net in crate::chia_network::ChiaNet::ALL {
            let root = crate::chia_burner::BurnerRoot::of(&crate::chia_burner::MoneyKey::new(g.wallet.clone()), net);
            let e = (8u64..).find(|&e| root.slot(chia_lane::KIND_BEACON, e) >= 2).unwrap();
            let s = root.slot(chia_lane::KIND_BEACON, e);
            let mut clock = BeaconClock::default();
            clock.see_peak(e, block(e, 0), s, &mut seeded(1));
            clock.see_peak(e, block(e, s - 2), s, &mut seeded(1));
            let at = |into: u64| BeaconFacts { reachable: true, serves_welcome: true, retry_ok: true, paused: false, root: &root, mark: None, era: e, peak: block(e, into), node_id: GATE_NODE };
            assert!(!beacon_arm_due(&mut clock, &at(s - 1), &mut seeded(2)), "{net:?}: not before its slot");
            assert!(beacon_arm_due(&mut clock, &at(s), &mut seeded(2)), "{net:?}: due at its slot");
        }
    }

    /// Stage 4 design §4.5 (7): the beacon guard on both networks. The
    /// other network's mark dated less than 14 days ago refuses the beacon,
    /// one dated in the future among them; one exactly 14 days old, or
    /// older, does not; no mark does not. A mark that cannot be read or
    /// dated refuses, with its own line. The lines name the two networks
    /// and the file, and no key, puzzle hash or address.
    #[test]
    fn the_beacon_guard_refuses_while_the_other_networks_beacon_mark_is_under_14_days_old() {
        use crate::chia_network::ChiaNet;
        assert_eq!(BEACON_GUARD_SECS, 2 * ERA_SECS, "a beacon's lifetime");
        assert_eq!(BEACON_GUARD_SECS, 14 * 86_400);
        let now = GATE_NOW;
        for net in ChiaNet::ALL {
            let other = other_beacon_net(net);
            assert_ne!(other, net, "{net:?}");
            assert_eq!(other_beacon_net(other), net, "{net:?}: the two networks pair");
            let file = other_beacon_mark(net);
            let recent = format!(
                "⛓️ ChiaHub beacon: not written on {} while this data folder's last {} beacon ({}) is less than 14 days old: both beacons carry this node's id in the clear, so the two chains would be linked (stage 4 design §4.5 (7)); it goes out once that beacon is 14 days old",
                net.name(),
                other.name(),
                file.display()
            );
            let ahead = format!(
                "⛓️ ChiaHub beacon: not written on {} while this data folder's last {} beacon ({}) is dated ahead of this computer's clock, which was wrong when that file was written or is wrong now: both beacons carry this node's id in the clear, so the two chains would be linked (stage 4 design §4.5 (7)); it goes out 14 days after that date",
                net.name(),
                other.name(),
                file.display()
            );
            let unreadable = format!(
                "⛓️ ChiaHub beacon: not written on {}: this data folder's record of its last {} beacon ({}) is there but cannot be read, so it may hold a beacon of the last 14 days, which would link the two chains (stage 4 design §4.5 (7)); it is read again at each try",
                net.name(),
                other.name(),
                file.display()
            );
            assert_eq!(beacon_guard(net, &file, OtherBeacon::None, now), None, "{net:?}: no mark");
            for at in [0, now - 10 * ERA_SECS, now - BEACON_GUARD_SECS - 1, now - BEACON_GUARD_SECS] {
                assert_eq!(beacon_guard(net, &file, OtherBeacon::At(at), now), None, "{net:?}: 14 days old or older goes out ({at})");
            }
            for at in [now - BEACON_GUARD_SECS + 1, now - 1, now] {
                assert_eq!(beacon_guard(net, &file, OtherBeacon::At(at), now).as_deref(), Some(recent.as_str()), "{net:?}: under 14 days old ({at})");
            }
            for at in [now + 1, now + 10 * ERA_SECS, u64::MAX] {
                assert_eq!(beacon_guard(net, &file, OtherBeacon::At(at), now).as_deref(), Some(ahead.as_str()), "{net:?}: dated ahead of the clock ({at})");
            }
            assert_eq!(beacon_guard(net, &file, OtherBeacon::Unreadable, now).as_deref(), Some(unreadable.as_str()), "{net:?}: unreadable");
            for line in [&recent, &ahead, &unreadable] {
                let longest_hex = line.split(|c: char| !c.is_ascii_hexdigit()).map(str::len).max().unwrap_or(0);
                assert!(longest_hex < 64 && !line.contains("xch1"), "no key, hash or address: {line}");
            }
        }
        let file = std::path::Path::new("mark.json");
        assert_eq!(
            beacon_guard(ChiaNet::Testnet11, file, OtherBeacon::At(now), now).as_deref(),
            Some("⛓️ ChiaHub beacon: not written on testnet11 while this data folder's last Chia mainnet beacon (mark.json) is less than 14 days old: both beacons carry this node's id in the clear, so the two chains would be linked (stage 4 design §4.5 (7)); it goes out once that beacon is 14 days old")
        );
        assert_eq!(
            beacon_guard(ChiaNet::Mainnet, file, OtherBeacon::Unreadable, now).as_deref(),
            Some("⛓️ ChiaHub beacon: not written on Chia mainnet: this data folder's record of its last testnet11 beacon (mark.json) is there but cannot be read, so it may hold a beacon of the last 14 days, which would link the two chains (stage 4 design §4.5 (7)); it is read again at each try")
        );
    }

    /// The files the beacon guard reads are the other network's beacon mark
    /// and its dated push in this data folder, never this network's own: on
    /// testnet11 the mainnet folder's two files, on mainnet the two at the
    /// folder's root. `ChiaNet::path` reads no file and no process network.
    #[test]
    fn the_beacon_guard_reads_the_other_networks_mark_and_never_this_networks_own() {
        use crate::chia_network::ChiaNet;
        for net in ChiaNet::ALL {
            assert_eq!(other_beacon_mark(net), other_beacon_net(net).path(BEACON_MARK_FILE), "{net:?}");
            assert_ne!(other_beacon_mark(net), net.path(BEACON_MARK_FILE), "{net:?}: not its own mark");
            assert_eq!(other_beacon_pushed(net), other_beacon_net(net).path(BEACON_PUSHED_FILE), "{net:?}");
            assert_ne!(other_beacon_pushed(net), net.path(BEACON_PUSHED_FILE), "{net:?}: not its own dated push");
            assert_ne!(other_beacon_pushed(net), other_beacon_mark(net), "{net:?}: two files");
        }
        assert_eq!(other_beacon_mark(ChiaNet::Testnet11), std::path::Path::new("chia-mainnet").join("beacon_mark.json"));
        assert_eq!(other_beacon_mark(ChiaNet::Mainnet), std::path::PathBuf::from("beacon_mark.json"));
        assert_eq!(other_beacon_pushed(ChiaNet::Testnet11), std::path::Path::new("chia-mainnet").join("beacon_pushed.json"));
        assert_eq!(other_beacon_pushed(ChiaNet::Mainnet), std::path::PathBuf::from("beacon_pushed.json"));
    }

    /// The other network's beacon mark is read as it lies and never changed:
    /// its bytes and its mode are left as they were, where
    /// [`BeaconMark::load`] would tighten the mode. A mark gives its
    /// `last_at`, an older build's shorter mark too. Nothing at the path, or
    /// a path that runs through a file, is no beacon. A file that is no
    /// mark, and a folder at the path, are dated by when they last changed,
    /// read here from the file's own metadata. A path that cannot be read or
    /// dated is unreadable. It runs in a folder of its own, never a data
    /// folder.
    #[test]
    fn the_other_networks_beacon_mark_is_read_without_changing_it() {
        let dir = std::env::temp_dir().join(format!("ssf-other-beacon-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let changed = |p: &std::path::Path| std::fs::metadata(p).unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        let path = dir.join("beacon_mark.json");
        assert_eq!(read_other_beacon(&path), OtherBeacon::None, "no file");

        let mark = BeaconMark { era: 3, last_at: 1_700_000_000, hint: "ab".into(), node_id: Some("n".into()), confirmed: true, ..Default::default() };
        let bytes = serde_json::to_vec_pretty(&mark).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        }
        assert_eq!(read_other_beacon(&path), OtherBeacon::At(1_700_000_000), "a mark this build writes");
        assert_eq!(std::fs::read(&path).unwrap(), bytes, "its bytes are unchanged");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&path), 0o644, "its mode is unchanged");
            // The control: the mark's own loader tightens the file it reads.
            let copy = dir.join("copy.json");
            std::fs::copy(&path, &copy).unwrap();
            std::fs::set_permissions(&copy, std::fs::Permissions::from_mode(0o644)).unwrap();
            assert_eq!(BeaconMark::load(&copy), Some(mark.clone()));
            assert_eq!(mode(&copy), 0o600, "the control: BeaconMark::load changes the mode");
        }

        std::fs::write(&path, br#"{"era":2,"last_at":1690000000,"hint":"cd"}"#).unwrap();
        assert_eq!(read_other_beacon(&path), OtherBeacon::At(1_690_000_000), "an older build's mark");
        std::fs::write(&path, br#"{"last_at":5,"a_field_of_a_later_build":[1,2]}"#).unwrap();
        assert_eq!(read_other_beacon(&path), OtherBeacon::At(5), "a later build's mark");

        for junk in [&b"{"[..], b"", br#"{"era":1}"#, br#"{"last_at":"soon"}"#] {
            std::fs::write(&path, junk).unwrap();
            assert_eq!(read_other_beacon(&path), OtherBeacon::At(changed(&path)), "no mark, dated by its last change: {:?}", String::from_utf8_lossy(junk));
            assert_eq!(std::fs::read(&path).unwrap(), junk, "unchanged");
        }
        assert!(changed(&path) > 1_700_000_000, "the file's own date is a real one");

        let folder = dir.join("a-folder");
        std::fs::create_dir(&folder).unwrap();
        assert_eq!(read_other_beacon(&folder), OtherBeacon::At(changed(&folder)), "a folder at the path is dated, not read as no beacon");
        assert_eq!(read_other_beacon(&path.join("beacon_mark.json")), OtherBeacon::None, "a path through a file: nothing is there");
        assert_eq!(read_other_beacon(&dir.join("missing-folder").join("beacon_mark.json")), OtherBeacon::None, "a path through a missing folder");
        assert_eq!(read_other_beacon(&dir.join("a\0b")), OtherBeacon::Unreadable, "a path that cannot be read or dated");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A folder of its own for a test of the beacon's files, with mainnet's
    /// folder in it as a node's data folder has. Never a data folder.
    fn beacon_files_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("ssf-beacon-files-{tag}-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(dir.join(crate::chia_network::MAINNET_DIR)).unwrap();
        dir
    }

    /// Stage 4 design §4.5 (7): the guard reads the other network's beacon
    /// mark and its dated push together ([`other_beacon`]), on both
    /// networks. With neither there, there is no beacon. With one, it
    /// decides. With both, the later date decides, the mark's when the two
    /// are the same, and the file named is the one that decided. A file that
    /// is no dated push is dated by its last change. This network's own two
    /// files are never read. A file that can be neither read nor dated
    /// decides over any date, the mark first. The guard's line on a dated
    /// push alone, as a push leaves whose mark was never saved, names that
    /// file.
    #[test]
    fn the_beacon_guard_takes_the_later_of_the_other_networks_mark_and_its_dated_push() {
        use crate::chia_network::ChiaNet;
        let now = GATE_NOW;
        let changed = |p: &std::path::Path| std::fs::metadata(p).unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        for net in ChiaNet::ALL {
            let dir = beacon_files_dir("guard");
            let (mark, pushed) = (dir.join(other_beacon_mark(net)), dir.join(other_beacon_pushed(net)));
            // What is at the path goes first, a link to itself among it.
            let put = |path: &std::path::Path, at: Option<u64>| {
                let _ = std::fs::remove_file(path);
                if let Some(at) = at {
                    std::fs::write(path, format!(r#"{{"last_at":{at}}}"#)).unwrap();
                }
            };
            for (of_mark, of_push, by_push, want) in [
                (None, None, false, OtherBeacon::None),
                (Some(5), None, false, OtherBeacon::At(5)),
                (None, Some(5), true, OtherBeacon::At(5)),
                (None, Some(0), true, OtherBeacon::At(0)),
                (Some(5), Some(9), true, OtherBeacon::At(9)),
                (Some(9), Some(5), false, OtherBeacon::At(9)),
                (Some(7), Some(7), false, OtherBeacon::At(7)),
                (Some(u64::MAX), Some(now), false, OtherBeacon::At(u64::MAX)),
            ] {
                put(&mark, of_mark);
                put(&pushed, of_push);
                let file = if by_push { &pushed } else { &mark };
                assert_eq!(other_beacon(&dir, net), (file.clone(), want), "{net:?}: mark {of_mark:?}, dated push {of_push:?}");
            }

            // This network's own two files say nothing to its own guard.
            put(&mark, None);
            put(&pushed, None);
            for own in [BEACON_MARK_FILE, BEACON_PUSHED_FILE] {
                put(&dir.join(net.path(own)), Some(now));
            }
            assert_eq!(other_beacon(&dir, net), (mark.clone(), OtherBeacon::None), "{net:?}: its own files are not read");

            // A dated push alone holds the beacon back for its 14 days.
            put(&pushed, Some(now - BEACON_GUARD_SECS + 1));
            let (file, seen) = other_beacon(&dir, net);
            assert_eq!((&file, seen), (&pushed, OtherBeacon::At(now - BEACON_GUARD_SECS + 1)), "{net:?}");
            let line = beacon_guard(net, &file, seen, now).expect("under 14 days old");
            assert!(line.contains(&pushed.display().to_string()) && !line.contains(&mark.display().to_string()), "{net:?}: the line names the dated push: {line}");
            // An old mark beside it changes nothing, and a newer mark is the one named.
            put(&mark, Some(now - 10 * ERA_SECS));
            assert_eq!(other_beacon(&dir, net), (pushed.clone(), OtherBeacon::At(now - BEACON_GUARD_SECS + 1)), "{net:?}");
            put(&mark, Some(now - 1));
            let (file, seen) = other_beacon(&dir, net);
            assert_eq!((&file, seen), (&mark, OtherBeacon::At(now - 1)), "{net:?}");
            assert!(beacon_guard(net, &file, seen, now).is_some_and(|line| line.contains(&mark.display().to_string())), "{net:?}");
            // Both 14 days old: the beacon may go out.
            put(&mark, Some(now - BEACON_GUARD_SECS));
            put(&pushed, Some(now - BEACON_GUARD_SECS));
            let (file, seen) = other_beacon(&dir, net);
            assert_eq!(beacon_guard(net, &file, seen, now), None, "{net:?}: both 14 days old");

            // A file that is no dated push is dated by its last change, which
            // is later than an old mark.
            put(&mark, Some(5));
            std::fs::write(&pushed, b"not a dated push").unwrap();
            assert_eq!(other_beacon(&dir, net), (pushed.clone(), OtherBeacon::At(changed(&pushed))), "{net:?}");
            assert_eq!(std::fs::read(&pushed).unwrap(), b"not a dated push", "{net:?}: read, never changed");

            // A file that can be neither read nor dated decides. A link to
            // itself is one: reading and dating it both fail, whoever runs.
            #[cfg(unix)]
            {
                let looped = |path: &std::path::Path| {
                    let _ = std::fs::remove_file(path);
                    std::os::unix::fs::symlink(path, path).unwrap();
                };
                put(&mark, Some(u64::MAX));
                looped(&pushed);
                assert_eq!(other_beacon(&dir, net), (pushed.clone(), OtherBeacon::Unreadable), "{net:?}: the dated push unreadable, over any date");
                looped(&mark);
                assert_eq!(other_beacon(&dir, net), (mark.clone(), OtherBeacon::Unreadable), "{net:?}: both unreadable, the mark named");
                put(&pushed, Some(u64::MAX));
                assert_eq!(other_beacon(&dir, net), (mark.clone(), OtherBeacon::Unreadable), "{net:?}: the mark unreadable, over any date");
                let (file, seen) = other_beacon(&dir, net);
                assert!(beacon_guard(net, &file, seen, now).is_some_and(|line| line.contains("cannot be read")), "{net:?}");
            }
            let _ = std::fs::remove_dir_all(&dir);
            // A data folder whose own path cannot be read: the mark first.
            let nowhere = std::path::Path::new("a\0b");
            assert_eq!(other_beacon(nowhere, net), (nowhere.join(other_beacon_mark(net)), OtherBeacon::Unreadable), "{net:?}");
        }
    }

    /// The beacon's dated push ([`date_beacon_push`]): one small private
    /// file holding when a beacon push of its network was last made. The
    /// date only moves forward: an earlier one, as a clock set back gives,
    /// changes nothing. A file there that is no dated push is dated by its
    /// last change and replaced. Where the date cannot be saved (no folder,
    /// a folder at the path, a path that can be neither read nor dated) the
    /// error comes back, and nothing is left behind.
    #[test]
    fn a_beacon_push_is_dated_in_a_private_file_and_the_date_only_moves_forward() {
        let dir = beacon_files_dir("dated");
        let changed = |p: &std::path::Path| std::fs::metadata(p).unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        let names = |dir: &std::path::Path| {
            let mut names: Vec<String> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
            names.sort();
            names
        };
        for folder in [dir.clone(), dir.join(crate::chia_network::MAINNET_DIR)] {
            let path = folder.join(BEACON_PUSHED_FILE);
            date_beacon_push(&path, 1_700_000_000).unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), br#"{"last_at":1700000000}"#, "what the file holds");
            assert_eq!(read_other_beacon(&path), OtherBeacon::At(1_700_000_000), "and the guard reads it");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600, "private");
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
            }
            for (at, held) in [(1_700_000_500, 1_700_000_500), (1_700_000_500, 1_700_000_500), (1_700_000_499, 1_700_000_500), (1_600_000_000, 1_700_000_500), (0, 1_700_000_500), (1_700_000_501, 1_700_000_501)] {
                date_beacon_push(&path, at).unwrap();
                assert_eq!(read_other_beacon(&path), OtherBeacon::At(held), "dated {at}");
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600, "a broader file is made private again");
            }

            // No dated push at the path: dated by its last change, and replaced.
            std::fs::write(&path, b"not a dated push").unwrap();
            let last_change = changed(&path);
            assert!(last_change > 1_700_000_501, "a real date");
            date_beacon_push(&path, 5).unwrap();
            assert_eq!(read_other_beacon(&path), OtherBeacon::At(last_change), "the later of the file's date and the push's");
            assert_eq!(std::fs::read(&path).unwrap(), format!(r#"{{"last_at":{last_change}}}"#).into_bytes(), "a dated push now");
            std::fs::write(&path, b"not a dated push").unwrap();
            date_beacon_push(&path, u64::MAX - 1).unwrap();
            assert_eq!(read_other_beacon(&path), OtherBeacon::At(u64::MAX - 1));
            assert_eq!(names(&folder).iter().filter(|name| name.contains(BEACON_PUSHED_FILE)).count(), 1, "no temporary is left: {:?}", names(&folder));
        }

        // Nowhere to save it.
        let missing = dir.join("missing-folder");
        assert!(date_beacon_push(&missing.join(BEACON_PUSHED_FILE), 1).is_err(), "no folder");
        assert!(!missing.exists(), "and none is made");
        let a_folder = dir.join("a-folder");
        std::fs::create_dir(&a_folder).unwrap();
        assert!(date_beacon_push(&a_folder, u64::MAX).is_err(), "a folder at the path");
        assert!(a_folder.is_dir(), "left as it is");
        let err = date_beacon_push(&dir.join("a\0b"), 1).unwrap_err();
        assert_eq!(err.to_string(), "it is there but can be neither read nor dated");
        #[cfg(unix)]
        {
            let looped = dir.join("looped.json");
            std::os::unix::fs::symlink(&looped, &looped).unwrap();
            assert_eq!(date_beacon_push(&looped, 1).unwrap_err().to_string(), "it is there but can be neither read nor dated");
            assert!(std::fs::symlink_metadata(&looped).unwrap().file_type().is_symlink(), "left as it is");
        }
        assert!(names(&dir).iter().all(|name| !name.ends_with(".tmp")), "no temporary is left: {:?}", names(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A beacon try dates its push no earlier than the mark its write
    /// replaces ([`date_beacon_push_over`]). With no mark, or one dated
    /// behind the try, the date is the try's. A mark dated ahead of it, as
    /// an older build's is where the clock ran ahead and was put right, has
    /// no dated push beside it: its date is the one saved, so it outlasts
    /// the mark, and a later try does not move it back. A later date already
    /// on file is kept. A mark that does not parse is dated by when it last
    /// changed, as the guard dates it. One that can be neither read nor
    /// dated is an error, and nothing is dated. The mark is never changed.
    #[test]
    fn a_beacon_push_is_dated_no_earlier_than_the_mark_its_write_replaces() {
        let dir = beacon_files_dir("over");
        let (mark, pushed) = (dir.join(BEACON_MARK_FILE), dir.join(BEACON_PUSHED_FILE));
        let now = 1_700_000_000;
        let mark_at = |at: u64| serde_json::to_vec_pretty(&BeaconMark { era: 3, last_at: at, hint: "ab".into(), node_id: Some("n".into()), confirmed: true, ..Default::default() }).unwrap();

        date_beacon_push_over(&pushed, &mark, now).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now), "no mark: the try's own time");
        std::fs::write(&mark, mark_at(now - 5)).unwrap();
        date_beacon_push_over(&pushed, &mark, now + 10).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now + 10), "a mark dated behind the try");

        // An older build's mark, dated ahead of the clock, and no dated push.
        std::fs::remove_file(&pushed).unwrap();
        let ahead = mark_at(now + 500);
        std::fs::write(&mark, &ahead).unwrap();
        date_beacon_push_over(&pushed, &mark, now + 20).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now + 500), "the mark's date, which its beacon carries");
        assert_eq!(std::fs::read(&mark).unwrap(), ahead, "the mark is read, never changed");
        // The heartbeat saves the new write's mark over it: the later date
        // is still on file, and the next try does not move it back.
        std::fs::write(&mark, mark_at(now + 20)).unwrap();
        date_beacon_push_over(&pushed, &mark, now + 30).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now + 500), "it outlasts the mark");
        date_beacon_push_over(&pushed, &mark, now + 600).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now + 600), "and moves forward with a later try");

        // A mark that does not parse is dated by when it last changed.
        std::fs::remove_file(&pushed).unwrap();
        std::fs::write(&mark, b"not a mark").unwrap();
        let OtherBeacon::At(changed) = read_other_beacon(&mark) else { panic!("dated by its last change") };
        assert!(changed > now, "the wall clock is past the test's dates");
        date_beacon_push_over(&pushed, &mark, now).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(changed));

        // A mark that can be neither read nor dated: an error, and nothing
        // is dated.
        std::fs::remove_file(&pushed).unwrap();
        let unreadable = dir.join("a\0b");
        assert_eq!(read_other_beacon(&unreadable), OtherBeacon::Unreadable);
        let e = date_beacon_push_over(&pushed, &unreadable, now).unwrap_err();
        assert_eq!(e.to_string(), "this network's beacon mark is there but can be neither read nor dated");
        assert!(!pushed.exists(), "nothing is dated");
        date_beacon_push(&pushed, now + 900).unwrap();
        assert!(date_beacon_push_over(&pushed, &unreadable, now + 950).is_err());
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now + 900), "and a date on file is left as it was");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A beacon mark the chain's word forgets ([`BeaconStep::Forget`]) is
    /// removed only once its date is in the network's dated push
    /// ([`forget_beacon_mark`]): a beacon confirmed outside its edition is on
    /// the chain, and the other network's guard still has to find it. A mark
    /// an older build wrote has no dated push beside it, and gets one. A
    /// later date already on file is kept. A mark that is already gone is no
    /// error, and the date is still carried. Where the date cannot be saved
    /// the mark stays, bytes and all, for the guard to read; where the mark
    /// cannot be removed the date is saved all the same.
    #[test]
    fn a_forgotten_beacon_marks_date_is_carried_into_the_dated_push_before_the_mark_is_removed() {
        use crate::chia_network::ChiaNet;
        let dir = beacon_files_dir("forget");
        let (mark, pushed) = (dir.join(BEACON_MARK_FILE), dir.join(BEACON_PUSHED_FILE));
        let a_mark = serde_json::to_vec_pretty(&BeaconMark { era: 3, last_at: 1_700_000_000, hint: "ab".into(), node_id: Some("n".into()), confirmed: true, ..Default::default() }).unwrap();

        std::fs::write(&mark, &a_mark).unwrap();
        assert_eq!(other_beacon(&dir, ChiaNet::Mainnet), (mark.clone(), OtherBeacon::At(1_700_000_000)), "mainnet's guard reads the mark at the folder's root");
        forget_beacon_mark(&mark, &pushed, 1_700_000_000).unwrap();
        assert!(!mark.exists(), "the mark is removed");
        assert_eq!(other_beacon(&dir, ChiaNet::Mainnet), (pushed.clone(), OtherBeacon::At(1_700_000_000)), "and mainnet's guard still finds its date");

        date_beacon_push(&pushed, 1_700_000_900).unwrap();
        std::fs::write(&mark, &a_mark).unwrap();
        forget_beacon_mark(&mark, &pushed, 1_700_000_100).unwrap();
        assert_eq!((mark.exists(), read_other_beacon(&pushed)), (false, OtherBeacon::At(1_700_000_900)), "a later date on file is kept");
        std::fs::write(&mark, &a_mark).unwrap();
        forget_beacon_mark(&mark, &pushed, 1_700_001_000).unwrap();
        assert_eq!((mark.exists(), read_other_beacon(&pushed)), (false, OtherBeacon::At(1_700_001_000)), "an earlier one moves forward");
        forget_beacon_mark(&mark, &pushed, 1_700_002_000).unwrap();
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(1_700_002_000), "a mark already gone is no error");

        // The date cannot be saved: the mark stays.
        std::fs::write(&mark, &a_mark).unwrap();
        let nowhere = dir.join("missing-folder").join(BEACON_PUSHED_FILE);
        assert!(forget_beacon_mark(&mark, &nowhere, 1_700_003_000).is_err());
        assert_eq!(std::fs::read(&mark).unwrap(), a_mark, "the mark is left as it was");
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(1_700_002_000), "and the date on file is untouched");

        // The mark cannot be removed (a folder is at its path): an error,
        // with the date saved first.
        std::fs::remove_file(&mark).unwrap();
        std::fs::create_dir(&mark).unwrap();
        assert!(forget_beacon_mark(&mark, &pushed, 1_700_004_000).is_err());
        assert!(mark.is_dir());
        assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(1_700_004_000));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A write as a beacon try gives it back, for the tests of the arm's
    /// pure steps: its values are read by none of them.
    fn some_beacon_write() -> Result<BeaconDone> {
        let write = MemoWrite { coins: WriteCoins::one(Bytes32::new([2; 32])), acked: true, spend: Some(1), memo: Bytes32::new([3; 32]), payer: beacon() };
        Ok(BeaconDone::Written { hint: Bytes32::new([1; 32]), write })
    }

    /// The beacon guard's line is said once for a run of refusals, again
    /// when the refusal's reason changes, and again after any try that
    /// reached a writer, written or failed.
    #[test]
    fn the_beacon_guards_line_is_said_once_for_a_run_of_refusals_and_again_after_a_try_that_reached_a_writer() {
        let guarded = |line: &str| -> Result<BeaconDone> { Ok(BeaconDone::Guarded(line.to_string())) };
        let failed = || -> Result<BeaconDone> { Err(anyhow!("a writer's error")) };
        let (a, b) = ("the other network's mark is recent", "the other network's mark cannot be read");
        let mut said = None;
        let notes: Vec<Option<String>> = [guarded(a), guarded(a), failed(), guarded(a)].iter().map(|done| beacon_guard_note(&mut said, done)).collect();
        assert_eq!(notes, vec![Some(a.to_string()), None, None, Some(a.to_string())], "once, then again after a try that reached a writer");
        assert_eq!(beacon_guard_note(&mut said, &guarded(a)), None, "the same refusal again");
        assert_eq!(beacon_guard_note(&mut said, &guarded(b)).as_deref(), Some(b), "another reason is said");
        assert_eq!(beacon_guard_note(&mut said, &guarded(b)), None);
        assert_eq!(beacon_guard_note(&mut said, &guarded(a)).as_deref(), Some(a), "and the first again when it comes back");
        assert_eq!(beacon_guard_note(&mut said, &some_beacon_write()), None, "a write says no guard line");
        assert_eq!(said, None, "and forgets the one last said");
        assert_eq!(beacon_guard_note(&mut said, &guarded(a)).as_deref(), Some(a), "a refusal after a write is said again");
    }

    /// One spend per tick (stage 4 design §4.3): a beacon try that reached a
    /// writer used the tick, written or failed. A guarded try pushed nothing
    /// and asked the chain nothing, so the tick goes on to the rooms.
    #[test]
    fn a_guarded_beacon_try_does_not_take_the_tick_and_every_other_try_does() {
        assert!(!beacon_took_the_tick(&Ok(BeaconDone::Guarded("refused".into()))));
        assert!(beacon_took_the_tick(&some_beacon_write()));
        assert!(beacon_took_the_tick(&Err(anyhow!("a writer's error"))));
        assert!(beacon_took_the_tick(&Err(claim_write::BurnerWait::Spaced.into())), "a wait is the writer's answer too, T4's among them");
    }

    /// The listing arm's failure line. A wait says the listing waits, a
    /// push refused because the chain is busy or slow says so and that waiting
    /// costs nothing, naming no peer's reason (stage 4 design §10), and
    /// anything else failed, in its own text. A listing spaced from another
    /// payer's write (§4.3 T4) waits its turn and names no retry cadence,
    /// since it is tried again at each tick.
    #[test]
    fn the_listing_line_says_a_listing_waits_or_failed() {
        use super::claim_write::BurnerWait;
        let busy = anyhow::Error::from(PushError::Rejected(FULL.into())).context("presence");
        let slow = anyhow::Error::from(PushError::Rejected(SYNCING.into())).context("presence");
        let lost = anyhow::Error::from(PushError::Rejected(LOST_AND_FULL.into())).context("presence");
        let dry = anyhow::Error::from(BurnerWait::NoCoinReady).context("presence");
        let behind = anyhow::Error::from(BurnerWait::MoneyInFlight);
        let untyped = anyhow!("memo alloc failed");
        assert_eq!(
            listing_failure_line(7, &busy),
            "⛓️ ChiaHub presence: the era 7 listing waits — the chain is busy (its mempools are full, and what they hold pays more); waiting costs nothing (retry in 5 min)"
        );
        assert_eq!(
            listing_failure_line(7, &slow),
            "⛓️ ChiaHub presence: the era 7 listing waits — the chain is slow (its nodes take no write until the next block); waiting costs nothing (retry in 5 min)"
        );
        for e in [&dry, &behind] {
            assert!(is_typed_wait(e));
            assert_eq!(listing_failure_line(7, e), format!("⛓️ ChiaHub presence: the era 7 listing waits: {e:#} (retry in 5 min)"));
        }
        for e in [&lost, &untyped] {
            assert_eq!(listing_failure_line(7, e), format!("⛓️ ChiaHub presence: the era 7 listing failed: {e:#} (retry in 5 min)"));
        }
        // T4's wait is tried again at each tick, and says so.
        let turn = anyhow::Error::from(BurnerWait::Spaced).context("presence");
        assert_eq!(
            listing_failure_line(7, &turn),
            "⛓️ ChiaHub presence: the era 7 listing waits its turn: presence: another write of this station went out a few minutes ago or is still in flight; this one goes out in its turn, some minutes after it (tried again at each tick)"
        );
        for e in [&busy, &slow, &lost, &dry, &behind, &untyped, &turn] {
            assert!(!listing_failure_line(7, e).contains("publish for era"), "no line is the SSF wallet's old one: {e:#}");
        }
    }

    /// A knock that waited rests the knock arm for the retry cadence, not a
    /// tick (stage 4 design §5.2): the beacon and the rooms keep their ticks.
    #[test]
    fn a_knock_that_waits_is_paced_by_the_retry_cadence() {
        let t0 = Instant::now();
        assert!(knock_paced(None, t0), "no knock waited: the arm runs");
        assert!(!knock_paced(Some(t0), t0), "just waited");
        assert!(!knock_paced(Some(t0), t0 + Duration::from_secs(HEARTBEAT_RETRY_SECS - 1)));
        assert!(knock_paced(Some(t0), t0 + Duration::from_secs(HEARTBEAT_RETRY_SECS)), "the retry cadence has passed");
        assert_eq!(HEARTBEAT_RETRY_SECS, 300);
    }

    /// T4's wait (stage 4 design §4.3) is told from every other error a
    /// writer gives: only `claim_write::BurnerWait::Spaced`, bare or under a
    /// writer's context, is it. It is a typed wait, so it is no knock
    /// attempt. No other wait, failure or drop of a knock reads as it.
    #[tokio::test]
    async fn only_the_spaced_wait_reads_as_spaced_and_it_is_a_typed_wait_and_no_attempt() {
        use super::claim_write::BurnerWait;
        let bare = anyhow::Error::from(BurnerWait::Spaced);
        let wrapped = anyhow::Error::from(BurnerWait::Spaced).context("knock on H").context("the arm");
        for e in [&bare, &wrapped] {
            assert!(spaced(e) && is_typed_wait(e), "{e:#}");
            assert!(!knock_attempt_counts(e), "waiting is not a knock attempt: {e:#}");
            assert!(chain_wait(e).is_none() && !money_in_flight(e), "{e:#}");
        }
        let (waits, failures, drops) = knock_failures("spaced").await;
        for (what, e) in waits.iter().chain(&failures).chain(&drops) {
            assert!(!spaced(e), "{what}: {e:#}");
        }
        assert!(!spaced(&anyhow!("{}", BurnerWait::Spaced)), "its words alone, untyped, are not it");
    }

    /// The arm's pacing and its line around T4's wait (stage 4 design §4.3:
    /// a push that would break the spacing waits 32 to 64 blocks). A try
    /// that met it does not start the retry cadence, so the arm tries again
    /// at its next tick and the write goes out at its due block; every other
    /// outcome, a write, another wait or a failure, counts the cadence from
    /// the try. And the wait is said at the first of a run of tries that met
    /// it, not at every tick: any other outcome ends the run, and the next
    /// such wait is said again. Every other failure's line is said at every
    /// try, and a wait whose line is another's (the next era's listing, the
    /// next knock) is said though the arm's last try waited too.
    #[test]
    fn a_spaced_try_starts_no_retry_cadence_and_is_said_once_for_a_run_of_ticks() {
        use super::claim_write::BurnerWait;
        let tried = Instant::now();
        let wait = |w: BurnerWait| -> Result<()> { Err(w.into()) };
        assert_eq!(paced_from(tried, &wait(BurnerWait::Spaced)), None, "tried again at the next tick");
        assert_eq!(paced_from(tried, &wait(BurnerWait::Spaced).map_err(|e| e.context("presence"))), None, "under a writer's context too");
        assert_eq!(paced_from(tried, &Ok(())), Some(tried), "a write is paced");
        for other in [BurnerWait::NoCoinReady, BurnerWait::Held, BurnerWait::Settling, BurnerWait::MoneyInFlight, BurnerWait::PeakUnavailable, BurnerWait::FuseBlown { era: 1 }] {
            assert_eq!(paced_from(tried, &wait(other)), Some(tried), "every other wait rests the arm: {other}");
        }
        assert_eq!(paced_from::<()>(tried, &Err(anyhow!("a writer's error"))), Some(tried), "a failure is paced");

        // What an arm says over a run of tries: (the try's line, whether it
        // met T4's wait) and whether the line is said.
        let tries: [(Option<&str>, bool, bool); 12] = [
            (Some("era 4 waits its turn"), true, true),
            (Some("era 4 waits its turn"), true, false),
            (Some("era 4 waits its turn"), true, false),
            (Some("era 4 failed"), false, true),
            (Some("era 4 failed"), false, true),
            (Some("era 4 waits its turn"), true, true),
            (None, false, false),
            (Some("era 4 waits its turn"), true, true),
            (Some("era 4 waits its turn"), true, false),
            (Some("era 5 waits its turn"), true, true),
            (Some("era 5 waits its turn"), true, false),
            (Some("era 4 waits its turn"), true, true),
        ];
        let mut said = None;
        for (n, (line, waits, says)) in tries.into_iter().enumerate() {
            let line = line.map(str::to_string);
            assert_eq!(said_once(&mut said, line.clone(), waits), line.clone().filter(|_| says), "try {n}");
            assert_eq!(said, line.filter(|_| waits), "try {n}: the memory is the line of a try that waited, and nothing after any other");
        }
    }

    /// The knock arm's handling of a knock that met T4's wait (stage 4
    /// design §4.3: "waiting is not a knock attempt"): it goes back to the
    /// FRONT of the queue, ahead of the requests behind it, with its
    /// attempts as they were, on its first attempt or its last; the arm's
    /// rest is left as it was, so the arm tries it again at its next tick;
    /// no host is noted; and its line comes back for the arm to say once. It
    /// names the host's shortened node id and the room, no key, and says it
    /// is no attempt.
    #[test]
    fn a_spaced_knock_goes_back_to_the_front_of_the_queue_with_no_attempt_used_and_no_rest() {
        use super::claim_write::BurnerWait;
        use std::collections::VecDeque;
        let host = "0123456789abcdef0123";
        let req = |attempts: u8| KnockRequest { room: "r".into(), host: host.into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts };
        let other = KnockRequest { room: "s".into(), host: "G".into(), ck_host: [2u8; 32], kx_host: [0u8; 32], attempts: 1 };
        let (rested, now) = (Instant::now(), Instant::now() + Duration::from_secs(1));
        let line = "⛓️ ChiaHub knock: knock on 0123456789abcdef for room r waits its turn: another write of this station went out a few minutes ago or is still in flight; this one goes out in its turn, some minutes after it — not an attempt; tried again at each tick";
        let e = anyhow::Error::from(BurnerWait::Spaced);
        for attempts in [0, MAX_KNOCK_ATTEMPTS - 1] {
            for wait in [None, Some(rested)] {
                let (mut queue, mut rest, mut found) = (VecDeque::from([other.clone()]), wait, ChainKnocked::default());
                let said = knock_not_written(req(attempts), &e, 4, now, &mut queue, &mut rest, &mut found);
                let case = format!("attempts {attempts}, wait {wait:?}");
                assert_eq!(said.as_deref(), Some(line), "{case}");
                assert_eq!(queue, VecDeque::from([req(attempts), other.clone()]), "{case}: at the front, its attempts as they were");
                assert_eq!(rest, wait, "{case}: the arm's rest as it was");
                assert_eq!(found, ChainKnocked::default(), "{case}: no host noted");
            }
        }
        // Every other error returns no line: the arm has nothing to say once.
        let (mut queue, mut rest, mut found) = (VecDeque::new(), None, ChainKnocked::default());
        assert_eq!(knock_not_written(req(0), &BurnerWait::NoCoinReady.into(), 4, now, &mut queue, &mut rest, &mut found), None);
        assert_eq!((queue, rest), (VecDeque::from([req(0)]), Some(now)), "another wait: at the back, the arm resting");
    }

    /// The knock arm's handling of a failed knock (stage 4 design §5.2), as
    /// the heartbeat applies it to its queue and its pacing: a wait goes
    /// back in the queue with its attempts as they were and rests the arm
    /// from now; every other failure uses an attempt, goes back while it has
    /// attempts left, is dropped after its last, and leaves the arm's rest
    /// as it was.
    #[tokio::test]
    async fn a_knock_that_waits_goes_back_in_the_queue_and_one_that_failed_uses_an_attempt() {
        use std::collections::VecDeque;
        let (waits, failures, _) = knock_failures("arm").await;
        let req = |attempts: u8| KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts };
        let (rested, now) = (Instant::now(), Instant::now() + Duration::from_secs(1));
        let last = MAX_KNOCK_ATTEMPTS - 1;
        let after = |attempts: u8, e: &anyhow::Error, wait: Option<Instant>| {
            let (mut queue, mut wait) = (VecDeque::new(), wait);
            knock_failed(req(attempts), e, now, &mut queue, &mut wait);
            (queue, wait)
        };
        for (what, e) in &waits {
            for attempts in [0, last] {
                assert_eq!(after(attempts, e, None), (VecDeque::from([req(attempts)]), Some(now)), "{what}: back in the queue, its attempts kept, the arm resting");
                assert_eq!(after(attempts, e, Some(rested)), (VecDeque::from([req(attempts)]), Some(now)), "{what}: and the rest counted from this try");
            }
        }
        for (what, e) in &failures {
            assert_eq!(after(0, e, Some(rested)), (VecDeque::from([req(1)]), Some(rested)), "{what}: an attempt");
            assert_eq!(after(last, e, None), (VecDeque::new(), None), "{what}: dropped after its last attempt");
        }
    }

    /// Stage 4 design §5.2 and §4.1's knock row: a knock withdrawn at spend
    /// time, or one whose own key already wrote this era, is dropped with
    /// one line. It uses no attempt, leaves the arm's rest and the rest of
    /// the queue as they were, and is never queued again, on its first
    /// attempt or its last. Only the one already
    /// written notes its host for the era, and a writer's context around it
    /// still finds it. Neither is a wait. The withdrawn line is the one the
    /// knock arm always printed, word for word, and neither line names more
    /// than the host's shortened node id and the room.
    #[tokio::test]
    async fn a_knock_withdrawn_or_already_written_is_dropped_with_one_line_uses_no_attempt_and_is_never_queued_again() {
        use std::collections::VecDeque;
        let (_, _, drops) = knock_failures("dropped").await;
        assert_eq!(drops.iter().map(|(what, _)| *what).collect::<Vec<_>>(), [WITHDRAWN, ALREADY_KNOCKED]);
        let host = "0123456789abcdef0123";
        let req = |attempts: u8| KnockRequest { room: "r".into(), host: host.into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts };
        let other = KnockRequest { room: "s".into(), host: "G".into(), ck_host: [2u8; 32], kx_host: [0u8; 32], attempts: 1 };
        let (rested, now) = (Instant::now(), Instant::now() + Duration::from_secs(1));
        let withdrawn = "⛓️ ChiaHub knock: not knocking on 0123456789abcdef for room r — the room no longer uses cards (the room's word changed while the spend was prepared)";
        let written = "⛓️ ChiaHub knock: not knocking on 0123456789abcdef for room r — a knock on this host for this room already went out this era from its own key, and a knock's key writes once (no attempt used; this host is not knocked on again this era by this run)";
        let wrapped = anyhow::Error::from(super::claim_write::AlreadyKnocked).context("x");
        let rows = [(WITHDRAWN, &drops[0].1, withdrawn, false), (ALREADY_KNOCKED, &drops[1].1, written, true), ("already written, under a context", &wrapped, written, true)];
        for (what, e, line, noted) in rows {
            assert!(!is_typed_wait(e), "{what} is no wait: {e:#}");
            assert_eq!(knock_dropped_line(&req(0), e).as_deref(), Some(line), "{what}");
            for attempts in [0, MAX_KNOCK_ATTEMPTS - 1] {
                for wait in [None, Some(rested)] {
                    let (mut queue, mut rest, mut found) = (VecDeque::from([other.clone()]), wait, ChainKnocked::default());
                    knock_not_written(req(attempts), e, 4, now, &mut queue, &mut rest, &mut found);
                    let case = format!("{what}, attempts {attempts}, wait {wait:?}");
                    assert_eq!(queue, VecDeque::from([other.clone()]), "{case}: not queued again, the rest of the queue as it was");
                    assert_eq!(rest, wait, "{case}: the arm's rest as it was");
                    assert_eq!(found.holds(host, 4), noted, "{case}: noted only if already written");
                    assert!(!found.holds(host, 5) && !found.holds("G", 4), "{case}: that host, that era");
                }
            }
        }
    }

    /// Every other error a knock fails with goes to [`knock_failed`] exactly
    /// as before (stage 4 design §5.2): no drop line, the same queue, with
    /// the same attempts, and the same rest of the arm as `knock_failed`
    /// leaves on its own, waits and failures alike, on a first attempt or a
    /// last. No host is noted.
    #[tokio::test]
    async fn every_other_knock_error_goes_to_knock_failed_exactly_as_before() {
        use std::collections::VecDeque;
        let (waits, failures, _) = knock_failures("failed").await;
        let req = |attempts: u8| KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts };
        let other = KnockRequest { room: "s".into(), host: "G".into(), ck_host: [2u8; 32], kx_host: [0u8; 32], attempts: 1 };
        let (rested, now) = (Instant::now(), Instant::now() + Duration::from_secs(1));
        for (what, e) in waits.iter().chain(&failures) {
            assert_eq!(knock_dropped_line(&req(0), e), None, "{what}: {e:#}");
            for attempts in [0, MAX_KNOCK_ATTEMPTS - 1] {
                for wait in [None, Some(rested)] {
                    let (mut queue, mut rest, mut found) = (VecDeque::from([other.clone()]), wait, ChainKnocked::default());
                    knock_not_written(req(attempts), e, 4, now, &mut queue, &mut rest, &mut found);
                    let (mut alone, mut alone_rest) = (VecDeque::from([other.clone()]), wait);
                    knock_failed(req(attempts), e, now, &mut alone, &mut alone_rest);
                    let case = format!("{what}, attempts {attempts}, wait {wait:?}");
                    assert_eq!((queue, rest), (alone, alone_rest), "{case}: as knock_failed leaves it");
                    assert_eq!(found, ChainKnocked::default(), "{case}: no host noted");
                }
            }
        }
    }

    /// Stage 4 design §8.3, the crash window, for knocks
    /// ([`lost_knock_entry`]): with no write held under the knock's hint
    /// nothing is filed, and K(h) is not asked for. A held write is filed
    /// when the SSF wallet paid for it (an older build's knock, still on
    /// the lease when this one starts), when no payer was filed (the SSF
    /// wallet's too), or when this host's own K(h) did, and one another
    /// burner paid for (another host's knock, under a hint the two hosts
    /// share) is not: this host's own knock is written beside it. This
    /// host's own K(h)'s write is filed before any other under the hint. A
    /// write held settling is filed as a parked one is. An entry filed is
    /// the write whole, as `sent_knock_of` files one: the request's host
    /// and room, the era and the hint, the parent as its coin id and the
    /// parked input beside it, the digest of the record, the lease's number
    /// for the spend, the payer as the lease filed it, the time given, and
    /// a clock not started.
    #[test]
    fn a_knock_the_lease_holds_under_its_hint_is_filed_again_unless_another_hosts_burner_paid_for_it() {
        let req = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts: 0 };
        let (hint, now_unix) = (Bytes32::new([5; 32]), 1_700_000_000);
        let wallet = SecretKey::from_seed(&[9; 32]);
        let money = Payer::of(&wallet);
        let root = crate::chia_burner::BurnerRoot::of(&crate::chia_burner::MoneyKey::new(wallet.clone()), crate::chia_network::ChiaNet::Testnet11);
        let knock = Payer::of_burner(&root.knock(&knock_slot(hint, "H"), 4));
        let theirs = Payer::of_burner(&root.knock(&knock_slot(hint, "G"), 4));
        let held = |payer: Option<Payer>, spent_at: Option<u32>| HeldWrite {
            coins: WriteCoins { parent: Bytes32::new([2; 32]), parked: Bytes32::new([3; 32]) },
            spend: 7,
            record: b"a sealed knock".to_vec(),
            payer,
            spent_at,
        };
        let filed = |payer: Option<Payer>| SentKnock {
            host: "H".into(),
            room: "r".into(),
            era: 4,
            hint: hex::encode([5u8; 32]),
            coin_id: hex::encode([2u8; 32]),
            memo: hex::encode(crate::chia_resolve::memo_digest(b"a sealed knock").to_bytes()),
            pushed_at: now_unix,
            confirmed_height: 0,
            last_rendezvous: 0,
            settled: false,
            spend: Some(7),
            parked: hex::encode([3u8; 32]),
            payer: payer.map(|p| p.hex()),
        };
        // This host's own K(h), when the filing may ask for it.
        let own = |may: bool| {
            move || {
                assert!(may, "K(h) asked for with no write held under the hint");
                knock
            }
        };
        assert_eq!(lost_knock_entry(None, own(false), &money, &req, hint, 4, now_unix), None, "nothing held");
        assert_eq!(lost_knock_entry(Vec::new(), own(false), &money, &req, hint, 4, now_unix), None, "nothing held");
        let rows = [(Some(money), "the SSF wallet", true), (None, "no payer filed", true), (Some(knock), "this host's K(h)", true), (Some(theirs), "another host's K(h)", false)];
        for (paid_by, who, files) in rows {
            for spent_at in [None, Some(12)] {
                let got = lost_knock_entry(Some(held(paid_by, spent_at)), own(true), &money, &req, hint, 4, now_unix);
                assert_eq!(got, files.then(|| filed(paid_by)), "paid by {who}, spent at {spent_at:?}");
            }
        }

        // Several writes under one hint, newest first. This host's own is
        // found behind a newer one another host's key paid for (a stop lost
        // the older entry, and the other host's knock went out meanwhile),
        // and is filed before one the SSF wallet paid for; with no own
        // write, the SSF wallet's is found behind another host's.
        let newer = |payer: Option<Payer>| HeldWrite { spend: 9, coins: WriteCoins { parent: Bytes32::new([8; 32]), parked: Bytes32::new([8; 32]) }, ..held(payer, None) };
        let stack = [
            (vec![newer(Some(theirs)), held(Some(knock), None)], Some(knock), "its own, behind another host's"),
            (vec![newer(Some(money)), held(Some(knock), None)], Some(knock), "its own, before the SSF wallet's"),
            (vec![newer(Some(theirs)), held(Some(money), None)], Some(money), "the SSF wallet's, behind another host's"),
            (vec![newer(Some(theirs)), held(None, None)], None, "no payer filed, behind another host's"),
        ];
        for (writes, paid_by, what) in stack {
            let got = lost_knock_entry(writes, own(true), &money, &req, hint, 4, now_unix);
            assert_eq!(got, Some(filed(paid_by)), "{what}");
        }
        // Two writes that qualify alike, neither this host's own, on the SSF
        // wallet's side (one of them with no payer filed): the newer is the
        // one filed.
        let third = Payer::of_burner(&root.knock(&knock_slot(hint, "F"), 4));
        let newest = |payer: Option<Payer>| SentKnock { coin_id: hex::encode([8u8; 32]), parked: hex::encode([8u8; 32]), spend: Some(9), ..filed(payer) };
        let alike = [
            (vec![newer(Some(money)), held(None, None)], Some(money), "the newer of two on the SSF wallet's side"),
            (vec![newer(None), held(Some(money), None)], None, "the newer of two on the SSF wallet's side, with no payer filed"),
        ];
        for (writes, paid_by, what) in alike {
            let got = lost_knock_entry(writes, own(true), &money, &req, hint, 4, now_unix);
            assert_eq!(got, Some(newest(paid_by)), "{what}");
        }
        let others = vec![newer(Some(theirs)), held(Some(third), None)];
        assert_eq!(lost_knock_entry(others, own(true), &money, &req, hint, 4, now_unix), None, "two other hosts' burners': none of its own to file");
    }

    /// The slot a knock's burner key is derived from ([`knock_slot`],
    /// [`knock_burner`]): the inbox hint bound to the host's node id, so two
    /// hosts under one hint have two slots and two keys, one host has the
    /// same slot and key again, and another hint gives another. It is
    /// `blake3::derive_key("ssf-chia-knock-slot-v1", hint ‖ host)`, pinned
    /// here as a vector, and so is the key K the zero-entropy mnemonic's
    /// testnet11 root derives for a knock end to end, from the request to
    /// the key ([`knock_hint`], then the slot): a change to the slot's
    /// context, its order or its encoding of the host moves every knock key.
    #[test]
    fn a_knocks_slot_binds_its_inbox_hint_to_the_hosts_node_id() {
        use crate::chia_burner::{BurnerRoot, MoneyKey};
        let (hint, other_hint) = (Bytes32::new([0x51; 32]), Bytes32::new([0x52; 32]));
        let (a, b) = ("host-a", "host-b");
        assert_eq!(knock_slot(hint, a), knock_slot(hint, a), "one host, one slot");
        assert_ne!(knock_slot(hint, a), knock_slot(hint, b), "two hosts under one hint");
        assert_ne!(knock_slot(hint, a), knock_slot(other_hint, a), "one host under two hints");
        assert_ne!(knock_slot(hint, a), hint.to_bytes(), "not the hint itself");
        let mut message = hint.to_bytes().to_vec();
        message.extend_from_slice(a.as_bytes());
        assert_eq!(knock_slot(hint, a), blake3::derive_key("ssf-chia-knock-slot-v1", &message), "the hint, then the host's text");
        assert_eq!(
            hex::encode(knock_slot(Bytes32::new([0u8; 32]), "H")),
            "caf5704dbd04c8432272aaf7475251c7c82a100cb3ef5f90332f6e40596e7ccf",
            "the pinned slot of the zero hint and the host \"H\""
        );

        let words = bip39::Mnemonic::from_entropy(&[0u8; 32]).expect("32 bytes of entropy make 24 words");
        let money = MoneyKey::new(crate::chia_wallet::keys_from_mnemonic(&words).wallet);
        let root = BurnerRoot::of(&money, crate::chia_network::ChiaNet::Testnet11);
        let net = crate::chia_network::ChiaNet::Testnet11;
        let req = |host: &str| KnockRequest { room: "r".into(), host: host.into(), ck_host: [0x22; 32], kx_host: [0u8; 32], attempts: 0 };
        let (to_a, to_b) = (req(a), req(b));
        let room_key = [0x33; 32];
        assert_eq!(knock_hint(net, &to_a, &room_key, 0), knock_hint(net, &to_b, &room_key, 0), "one contact key, one inbox hint");
        let (k_a, k_b) = (knock_burner(&root, net, &to_a, &room_key, 0), knock_burner(&root, net, &to_b, &room_key, 0));
        assert_ne!(k_a.public_key(), k_b.public_key(), "a key each");
        assert_ne!(k_a.puzzle_hash(), k_b.puzzle_hash());
        assert_eq!(k_a.public_key(), knock_burner(&root, net, &to_a, &room_key, 0).public_key(), "the same key again");
        assert_eq!(k_a.public_key(), root.knock(&knock_slot(knock_hint(net, &to_a, &room_key, 0), a), 0).public_key(), "the root's knock key of the slot");
        assert_ne!(k_a.public_key(), root.knock(&knock_hint(net, &to_a, &room_key, 0).to_bytes(), 0).public_key(), "not the key of the hint alone");
        assert_ne!(k_a.public_key(), knock_burner(&root, net, &to_a, &room_key, 1).public_key(), "another era");
        assert_eq!(
            hex::encode(k_a.public_key().to_bytes()),
            "808ab6289b5951c2969f6c3a08e8d5aced7dd28d84998021fac5120fbfea542ed596e63375bc6280fc78c06db5876f35",
            "the pinned K of the zero mnemonic for host-a, contact key 0x22.., room key 0x33.., era 0, on testnet11"
        );
    }

    /// The line a knock written is said in ([`knock_sent_line`]),
    /// acknowledged or unanswered: it says at its end that the knock's own
    /// burner key K(h) wrote it (stage 4 design §4.1, the knock row), and
    /// names the host by its shortened node id alone and the hint by its
    /// first 16 hex digits alone.
    #[test]
    fn a_sent_knocks_line_says_its_own_burner_key_wrote_it() {
        let host = "0123456789abcdef0123";
        let hint = Bytes32::new(std::array::from_fn(|i| i as u8));
        let lines = [
            (
                true,
                "⛓️ ChiaHub knock: knocked on 0123456789abcdef for room r in era 4 · inbox hint 0001020304050607 — both sides dial on the confirmation height · from its own burner key",
            ),
            (
                false,
                "⛓️ ChiaHub knock: knock pushed, unanswered (filed as pending; the chain's word settles it) on 0123456789abcdef for room r in era 4 · inbox hint 0001020304050607 — both sides dial on the confirmation height · from its own burner key",
            ),
        ];
        for (acked, want) in lines {
            let line = knock_sent_line(acked, host, "r", 4, hint);
            assert_eq!(line, want, "acked {acked}");
            assert!(!line.contains(host), "acked {acked}: the host's node id beyond its first 16 characters: {line}");
            assert!(!line.contains(&hex::encode(&hint.to_bytes()[..9])), "acked {acked}: the hint beyond its first 16 hex digits: {line}");
        }
    }

    /// The line a knock filed again from the lease is said in
    /// ([`lost_knock_line`], stage 4 design §8.3): one line naming the
    /// host's shortened node id, the room and the era, and neither who paid
    /// nor anything of the write's.
    #[test]
    fn a_knock_filed_again_from_the_lease_is_said_in_one_line_that_names_no_payer() {
        let req = KnockRequest { room: "r".into(), host: "0123456789abcdef0123".into(), ck_host: [1u8; 32], kx_host: [0u8; 32], attempts: 0 };
        let line = lost_knock_line(&req, 4);
        assert_eq!(
            line,
            "⛓️ ChiaHub knock: the wallet lease still holds the era 4 knock on 0123456789abcdef for room r, written before a restart that lost its entry — filed again, and no second knock is written to the host (no attempt used)"
        );
        assert!(!line.contains('\n'), "one line");
        assert!(!line.contains(&req.host), "the host's node id beyond its first 16 characters");
    }

    /// A host this run found its knock already written to is skipped for
    /// the rest of that era, and only that host and that era: a note in a
    /// new era forgets the one before (stage 4 design §9; RAM only).
    #[test]
    fn a_host_the_chain_shows_knocked_is_skipped_for_the_rest_of_that_era_only() {
        let mut found = ChainKnocked::default();
        assert!(!found.holds("H", 0), "nothing noted");
        found.note("H", 4);
        assert!(found.holds("H", 4));
        assert!(!found.holds("G", 4), "another host");
        assert!(!found.holds("H", 5), "another era");
        assert!(!found.holds("H", 3), "an era before");
        found.note("G", 4);
        assert!(found.holds("H", 4) && found.holds("G", 4), "two hosts in one era");
        found.note("X", 5);
        assert!(found.holds("X", 5));
        assert!(!found.holds("H", 4) && !found.holds("G", 4), "the new era forgot the old one");
        assert!(!found.holds("H", 5), "a host of the old era is not carried into the new one");
    }

    /// The knock arm skips a queued request when the knock book holds a
    /// knock on that host this era, or this run found that host's knock
    /// already written by its own key, in any room (stage 4 design §5.2,
    /// §9). Another host, or another era, is not skipped.
    #[test]
    fn a_queued_knock_is_skipped_for_a_host_the_book_or_this_run_shows_knocked_this_era() {
        let sent = SentKnock {
            host: "B".into(),
            room: "r".into(),
            era: 4,
            hint: "00".into(),
            coin_id: "00".into(),
            memo: String::new(),
            pushed_at: 1,
            confirmed_height: 0,
            last_rendezvous: 0,
            settled: false,
            spend: None,
            parked: String::new(),
            payer: None,
        };
        let empty = KnockBook::default();
        let booked = KnockBook { sent: vec![sent], inbox: vec![] };
        let none = ChainKnocked::default();
        let mut found = ChainKnocked::default();
        found.note("C", 4);
        let rows: [(&str, &KnockBook, &ChainKnocked, &str, u64, bool); 8] = [
            ("nothing known", &empty, &none, "C", 4, false),
            ("the chain's word alone", &empty, &found, "C", 4, true),
            ("the chain's word, another era", &empty, &found, "C", 5, false),
            ("the chain's word, another host", &empty, &found, "D", 4, false),
            ("the book's word alone", &booked, &none, "B", 4, true),
            ("the book's word, another era", &booked, &none, "B", 5, false),
            ("the book's word, another host", &booked, &none, "D", 4, false),
            ("the chain's word beside the book's", &booked, &found, "C", 4, true),
        ];
        for (what, book, chain, host, era, skipped) in rows {
            assert_eq!(knock_skipped(book, chain, host, era), skipped, "{what}: {host} in era {era}");
        }
    }
}

/// The claim-and-write's bundle builder, the rules R1 to R7 it checks over
/// a burner's spends, the writer that pushes it under the gift rules and
/// the fuse, and its self-test on a real test network (stage 4 design §4.1,
/// §4.2, §5.2, §13 row 9).
mod claim_write;
pub(crate) use claim_write::claim_write_selftest;

/// The pause for another copy of this station writing its listing (stage 4
/// design §10, "Burner spent elsewhere"): its clock, its file and its words.
mod foreign_pause;
use foreign_pause::{ForeignPause, Paused, FOREIGN_PAUSE_FILE};

/// The sign-off review's audit switch (stage 4 design §11, "Inputs"):
/// `SSF_CHIA_AUDIT=1` has the log name the address of each key the station
/// writes its listing, its knocks and its beacon from, and never a key.
mod audit;
use audit::AuditBook;
pub use audit::{audit, audit_enabled, beacon_lit_line as audit_beacon_lit_line, wallet_lines as audit_wallet_lines};

/// What the publisher holds of the SSF wallet (stage 4 design §3.4): the
/// burner root, the beacon's key and the wallet's payer, which is a puzzle
/// hash. The heartbeat is handed these and no wallet key, on any network.
/// The node's hub still holds the wallet key for the Bank, and no
/// code here reads it (`keys.rs` says what that does and does not give).
mod keys;
pub use keys::PublisherKeys;

/// The writers and readers above, end to end through the real lane on the
/// mock chain (stage 4 design §12).
#[cfg(test)]
mod chain_tests;
