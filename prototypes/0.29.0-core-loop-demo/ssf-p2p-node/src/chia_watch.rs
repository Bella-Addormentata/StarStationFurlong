//! The P1 WATCHER (#231): the symmetric trigger, the block beat and the hold
//! window — what turns "a record exists on chain" into "two nodes behind NATs
//! link", with zero new spends and no live infrastructure.
//!
//! Every node that holds a room key (any room the local browser opened that is
//! not public space, N8/D6) polls that room's hints on the BLOCK BEAT: a read
//! happens when the chain's peak crosses a multiple of `SSF_CHIA_BEAT_BLOCKS`
//! (default 32 blocks ≈ 10 min), four times less often while the room already
//! has a peer. Both sides therefore read within the same ~10 min window after a
//! new record confirms, and both dial — the SYMMETRIC TRIGGER: the host dials
//! the joiner back, so whichever side's NAT is the kinder one carries the link.
//!
//! Each unknown node id with public addresses gets a HOLD: a dial repeated every
//! `HOLD_PERIOD` for `HOLD_WINDOW` (15 s × 180 s), which rides out the other
//! side's own hold starting a few beats later and keeps both sides' NAT pinholes
//! warm. A hold that fails puts the target in a cooldown; a fresh own record
//! confirming on chain (the peer will see US at its next beat) clears the
//! room's cooldowns so the dance restarts in step.
//!
//! A cooldown ends on the BLOCK CLOCK where one is known: the chain's heights
//! are cut into hold slots of `HOLD_SLOT_BLOCKS`, shifted per pair of nodes
//! ([`hold_slot`]), and a target whose hold failed is tried again once the
//! pair's next slot has begun. Both nodes of a pair compute the same slots, so
//! after a break that brings no new record (a restart at the same addresses)
//! the two retry within a tick of each other and their hold windows overlap.
//! Two timers of `TARGET_COOLDOWN` started at different moments never meet
//! except by luck: in the two-computer drill of 2026-11-11 a restarted host
//! and its guest held for each other every 14 minutes, three minutes at a
//! time, and missed each other every time. Without a chain height the timer
//! still rules, as before.
//!
//! N5′ (#231 first follow-up): cached addresses are re-dialed first; the chain
//! is read only on the beat. `SSF_CHIA_WATCH=0` turns the watcher off — and
//! with it the knocks this node would write (`chia_knock::knocks_available`,
//! #272 review round 14): a sent knock is judged and dialed from here.
//!
//! #231 P6a: the same beat and hold now serve the PER-NODE presence records
//! (record v2): every peer whose contact card sits in `peers.json` has its own
//! hints (this era and the last) read on the beat, and its freshest record is
//! planned into holds in the private rooms it was met in. Our own record is
//! read too, so seeing it confirm restarts the dance exactly as a room record
//! did. The watcher also publishes the chain peak it saw (`hub.chia_peak`:
//! height and read time as one snapshot), the era clock for the inbound marks.
//! The presence publisher reads its era from the AGREED lane instead: one
//! carrier peer's height is not what a signed write is filed under.
//!
//! Pure pieces ([`BeatSchedule`], [`plan_holds`]) are unit-tested; the loop
//! itself is thin glue over them, the reader and `main::hold_dial`.
#![cfg(feature = "chia-read")]

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chia_protocol::Bytes32;

use crate::chia_knock::{DialBack, InboxKnock, SentKnock};
use crate::chia_lane::{self, ChiaPresenceRecord};
use crate::chia_network::ChiaNet;
use crate::chia_resolve::{self, FoundRecord, HintCursor, LeaseWord, WriteCoins, WriteStanding};

/// Blocks per beat: reads align to peak heights that are multiples of this.
/// 32 blocks ≈ 10 min at testnet11's ~18.75 s block time. `SSF_CHIA_BEAT_BLOCKS`.
pub const DEFAULT_BEAT_BLOCKS: u32 = 32;
/// A room that already has a peer reads this many times less often.
pub const CONNECTED_BEAT_MULTIPLIER: u32 = 4;
/// How often the loop wakes to check the beat and the cache (seconds).
pub const WATCH_TICK_SECS: u64 = 60;
/// Hold window: one dial attempt every `HOLD_PERIOD` for `HOLD_WINDOW`.
pub const HOLD_PERIOD: Duration = Duration::from_secs(15);
pub const HOLD_WINDOW: Duration = Duration::from_secs(180);
/// Concurrent holds per room (each is a dial task with open sockets).
pub const MAX_HOLDS_PER_ROOM: usize = 4;
/// A target whose hold failed is left alone this long (per room), when no
/// chain height says where the pair's hold slots are ([`Cooldown`]).
pub const TARGET_COOLDOWN: Duration = Duration::from_secs(10 * 60);
/// Blocks per hold slot: with a chain height known, a target whose hold
/// failed is tried again when the pair's next slot begins ([`hold_slot`]).
/// 32 blocks is about the ten minutes of [`TARGET_COOLDOWN`]. A constant, not
/// the beat (`SSF_CHIA_BEAT_BLOCKS` may differ between two nodes): both sides
/// of a pair must cut the chain the same way.
pub const HOLD_SLOT_BLOCKS: u32 = 32;
/// Distinct contact keys read per watcher tick, at most (two hint scans each).
/// The address book holds up to `MAX_PEERS` (512) peers — a private-room member
/// can leave one card per node identity it cycles through — so the chain load
/// per tick is bounded here, well below the book's cap, and the keys take turns
/// through the whole book, the longest-waiting first.
pub const MAX_CK_READS_PER_TICK: usize = 8;

/// The block beat: when does a room (or a contact key, or our own key) read
/// its hints? Entries are keyed by [`room_sched_key`], [`ck_sched_key`] and
/// [`SELF_SCHED_KEY`], three disjoint shapes: a room id is a free string, so a
/// room that happened to be named like another entry could otherwise take its
/// beat and keep that read from ever falling due.
#[derive(Debug, Default)]
pub struct BeatSchedule {
    beat_blocks: u32,
    /// Peak height at the last read, per schedule key.
    last_read: HashMap<String, u32>,
}

impl BeatSchedule {
    pub fn new(beat_blocks: u32) -> Self {
        Self { beat_blocks: beat_blocks.max(1), last_read: HashMap::new() }
    }

    /// Blocks per beat from `SSF_CHIA_BEAT_BLOCKS`, else the default.
    pub fn from_env() -> Self {
        let blocks = std::env::var("SSF_CHIA_BEAT_BLOCKS")
            .ok()
            .and_then(|s| s.trim().parse::<u32>().ok())
            .filter(|b| *b > 0)
            .unwrap_or(DEFAULT_BEAT_BLOCKS);
        Self::new(blocks)
    }

    /// A read is due the first time a key is seen and whenever the peak has
    /// crossed into a new beat since the key's last read. A connected room's
    /// beats are `CONNECTED_BEAT_MULTIPLIER` times longer. Records the read.
    ///
    /// A peak a little below the last one is a neighbour that lags, and waits
    /// for its turn. One more than a whole beat below it says the last one was
    /// wrong (the height is one full node's word): reading on from there
    /// again is due at once, where waiting for the chain to reach a height it
    /// never had would end this key's reads until the game is restarted.
    pub fn due(&mut self, key: &str, peak_height: u32, connected: bool) -> bool {
        let stride = self.beat_blocks * if connected { CONNECTED_BEAT_MULTIPLIER } else { 1 };
        let due = match self.last_read.get(key) {
            None => true,
            Some(&last) if peak_height > last => peak_height / stride != last / stride,
            Some(&last) => last - peak_height > stride,
        };
        if due {
            self.last_read.insert(key.to_string(), peak_height);
        }
        due
    }

    pub fn forget(&mut self, key: &str) {
        self.last_read.remove(key);
    }

    /// Peak height at the last read of `key`, if it was ever read.
    pub fn last_read_of(&self, key: &str) -> Option<u32> {
        self.last_read.get(key).copied()
    }

    /// Drop every schedule entry `gone` says is gone (P6a: peers that left the
    /// address book, keyed `ck:<contact key hex>`).
    pub fn forget_where(&mut self, gone: impl Fn(&str) -> bool) {
        self.last_read.retain(|key, _| !gone(key));
    }
}

/// The hold slot the pair of nodes `a` and `b` is in at chain height `peak`.
/// The same number on both sides, whichever of the two asks: the heights are
/// cut every [`HOLD_SLOT_BLOCKS`], shifted by an offset taken from the two
/// node ids in a fixed order. The shift spreads the pairs over the slot's
/// length, so a node with many contacts does not start all its retries at one
/// block (a room runs [`MAX_HOLDS_PER_ROOM`] holds at a time, and a retry that
/// waits for a free place starts late, out of step with its peer). The ids
/// enter as key bytes where they parse, so two spellings of one key give one
/// answer. Nothing secret is in it: the slots of a pair follow from the two
/// node ids and the chain's height.
pub fn hold_slot(a: &str, b: &str, peak: u32) -> u64 {
    use sha2::{Digest, Sha256};
    let key_bytes = |id: &str| id.parse::<iroh::PublicKey>().map(|k| k.as_bytes().to_vec()).unwrap_or_else(|_| id.as_bytes().to_vec());
    let (a, b) = (key_bytes(a), key_bytes(b));
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    let mut h = Sha256::new();
    h.update(b"ssf-hold-slot-v1");
    h.update((lo.len() as u32).to_be_bytes());
    h.update(&lo);
    h.update(&hi);
    let d = h.finalize();
    let offset = u32::from_be_bytes([d[0], d[1], d[2], d[3]]) % HOLD_SLOT_BLOCKS;
    (u64::from(peak) + u64::from(offset)) / u64::from(HOLD_SLOT_BLOCKS)
}

/// How long a target whose hold failed is left alone (per room).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cooldown {
    /// The timer's end: [`TARGET_COOLDOWN`] after the hold ended. It rules
    /// whenever the block clock cannot (no height at the hold's end, or none
    /// now).
    pub until: Instant,
    /// The pair's hold slot the hold ended in ([`hold_slot`]), when a fresh
    /// chain height was known then.
    pub slot: Option<u64>,
}

impl Cooldown {
    /// A cooldown for a hold that just ended at `now`, in the pair's slot
    /// `slot` when the chain's height was known.
    pub fn started(now: Instant, slot: Option<u64>) -> Self {
        Self { until: now + TARGET_COOLDOWN, slot }
    }

    /// Is the target still left alone at `now`, the pair standing in
    /// `slot_now` (`None`: no chain height this tick)? On the block clock the
    /// target is free once the pair's next slot has begun, which may be
    /// sooner than the timer and is the same moment for both sides. The timer
    /// decides when either slot is unknown, and it bounds the block clock:
    /// a height that was wrong when the hold ended (one carrier peer's word,
    /// perhaps far ahead of the chain) keeps no target waiting longer than
    /// twice [`TARGET_COOLDOWN`].
    pub fn holds(&self, slot_now: Option<u64>, now: Instant) -> bool {
        match (self.slot, slot_now) {
            (Some(ended_in), Some(current)) => current <= ended_in && now < self.until + TARGET_COOLDOWN,
            _ => self.until > now,
        }
    }
}

/// One hold to start: a node id and the public addresses to dial it at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HoldCandidate {
    pub node_id: String,
    pub addrs: Vec<SocketAddr>,
}

/// What the planner knows about a room right now.
pub struct PlanContext<'a> {
    pub self_id: &'a str,
    /// Node ids already connected in this room.
    pub connected: &'a HashSet<String>,
    /// Node ids with a dial in flight (any path).
    pub dialing: &'a HashSet<String>,
    /// Node id -> the cooldown its last failed hold left (this room).
    pub cooldowns: &'a HashMap<String, Cooldown>,
    /// The chain's height as read this tick, when it was read: what puts the
    /// cooldowns on the block clock ([`Cooldown::holds`]).
    pub peak: Option<u32>,
    /// Holds currently running for this room.
    pub active_holds: usize,
    /// Hold slots kept free for the rendezvous dial-backs due in this room
    /// that found none last tick (#272 review round 11): the record planners
    /// run around the dial-back planner each tick and refilled every slot a
    /// finished hold freed before it ran, so with enough cached peers rotating
    /// through their cooldowns a due knocker with no cached record never got
    /// its dial-back. A starved dial-back reserves its slot for the next tick.
    pub reserved: usize,
    pub now_unix: u64,
    pub now: Instant,
}

/// The symmetric trigger's decision: which records in `records` (one per node,
/// freshest first) deserve a hold right now. Skips ourselves, connected peers,
/// in-flight dials, cooled-down targets, expired records and records with no
/// dialable public address; caps the result by the room's free hold slots,
/// less the slots reserved for due dial-backs ([`PlanContext::reserved`]).
pub fn plan_holds(
    records: &[ChiaPresenceRecord],
    ctx: &PlanContext<'_>,
    addr_filter: &dyn Fn(&[String]) -> Vec<SocketAddr>,
) -> Vec<HoldCandidate> {
    let free = MAX_HOLDS_PER_ROOM.saturating_sub(ctx.active_holds.saturating_add(ctx.reserved));
    let mut ranked: Vec<&ChiaPresenceRecord> = records.iter().collect();
    ranked.sort_by_key(|r| std::cmp::Reverse(r.issued_at));
    let mut out = Vec::new();
    let mut taken: HashSet<&str> = HashSet::new();
    for r in ranked {
        if out.len() >= free {
            break;
        }
        if r.node_id == ctx.self_id
            || ctx.connected.contains(&r.node_id)
            || ctx.dialing.contains(&r.node_id)
            || !taken.insert(r.node_id.as_str())
        {
            continue;
        }
        if r.expires_at != 0 && r.expires_at < ctx.now_unix {
            continue;
        }
        let slot_now = ctx.peak.map(|peak| hold_slot(ctx.self_id, &r.node_id, peak));
        if ctx.cooldowns.get(&r.node_id).is_some_and(|c| c.holds(slot_now, ctx.now)) {
            continue;
        }
        let addrs = addr_filter(&r.addrs);
        if addrs.is_empty() {
            continue;
        }
        out.push(HoldCandidate { node_id: r.node_id.clone(), addrs });
    }
    out
}

/// What a room remembers between beats.
#[derive(Default)]
struct RoomCache {
    /// Freshest verified record per node id (ours included).
    records: HashMap<String, FoundRecord>,
    /// Confirmed height of our own freshest record, to notice a NEW one.
    own_height: u32,
}

impl RoomCache {
    /// Merge a read's records: per node the newest signed time wins, and on an
    /// equal signed second the higher confirmation height — the same order as
    /// `rank_and_dedupe`, so a page that arrives late cannot put an older
    /// same-second record (and its stale addresses) back. Returns true when OUR
    /// OWN record appeared at a height not seen before — the signal that peers
    /// will see us at their next beat.
    fn merge(&mut self, found: Vec<FoundRecord>, self_id: &str) -> bool {
        let mut fresh_own = false;
        for f in chia_resolve::rank_and_dedupe(found) {
            if f.record.node_id == self_id && f.confirmed_height > self.own_height {
                self.own_height = f.confirmed_height;
                fresh_own = true;
            }
            let newer = match self.records.get(&f.record.node_id) {
                Some(prev) => {
                    (f.record.issued_at, f.confirmed_height) > (prev.record.issued_at, prev.confirmed_height)
                }
                None => true,
            };
            if newer {
                self.records.insert(f.record.node_id.clone(), f);
            }
        }
        fresh_own
    }

    fn live_records(&self, now_unix: u64) -> Vec<ChiaPresenceRecord> {
        self.records
            .values()
            .filter(|f| f.record.expires_at == 0 || f.record.expires_at >= now_unix)
            .map(|f| f.record.clone())
            .collect()
    }
}

/// State shared with the hold tasks: cooldowns and the live hold count.
#[derive(Default)]
pub struct WatchShared {
    /// (room, node id) -> the cooldown the target's last failed hold left.
    pub cooldowns: Mutex<HashMap<(String, String), Cooldown>>,
    /// room -> holds in flight.
    pub active: Mutex<HashMap<String, usize>>,
    /// room -> hold slots kept free for due rendezvous dial-backs that found
    /// none last tick (see [`PlanContext::reserved`]); rewritten by every tick
    /// that planned dial-backs on an agreed peak.
    pub reserved: Mutex<HashMap<String, usize>>,
}

/// Is the watcher enabled? `SSF_CHIA_WATCH=0` is the kill switch.
pub fn watch_enabled() -> bool {
    std::env::var("SSF_CHIA_WATCH").ok().as_deref() != Some("0")
}

/// #231 P6b: settle the wallet lease's parked spends against the chain, then
/// give the lease's word on each of `coins` ([`LeaseWord`]) and which of
/// `spends` it still holds — parked, or settling (#272 review round 12): what
/// a knock's standing needs beside the chain's lookups
/// ([`chia_resolve::write_standing`]).
#[cfg(feature = "chia-publish")]
async fn lease_standing(client: &impl crate::chia_chain::ChainAccess, coins: &[Bytes32], spends: &[u64]) -> (HashMap<Bytes32, LeaseWord>, HashSet<u64>) {
    crate::chia_publish::lease_standing(client, coins, spends).await
}

/// A read-only build has no lease: its word on every coin is unknown, which
/// kills nothing — a knock it finds pending (another build's) stays pending
/// until the chain confirms it, its coin goes to another spend, or two eras
/// pass (#272 review round 2) — and it holds no spend.
#[cfg(not(feature = "chia-publish"))]
async fn lease_standing(_client: &impl crate::chia_chain::ChainAccess, coins: &[Bytes32], _spends: &[u64]) -> (HashMap<Bytes32, LeaseWord>, HashSet<u64>) {
    (coins.iter().map(|c| (*c, LeaseWord::Unknown)).collect(), HashSet::new())
}

/// The coins each knock we sent filed ([`WriteCoins::filed`]): its coin id
/// as the parent and its parked input beside it, one per entry in book order
/// (stage 4 design §4.4). An entry with no parked input, as an older node
/// wrote them, files its one coin; `None` where the entry's coin id or
/// parked input is malformed. The hint is not read here, so an entry with
/// good coins and a bad hint files its coins all the same, and its verdict
/// is the malformed one.
fn filed_coins(pending: &[SentKnock]) -> Vec<Option<WriteCoins>> {
    pending.iter().map(|k| WriteCoins::filed(&k.coin_id, &k.parked)).collect()
}

/// What the wallet lease and the names listing are asked about for the
/// knocks we sent (stage 4 design §4.4): the PARKED input of every entry that
/// filed coins ([`filed_coins`]), in book order, a coin two entries share
/// listed twice (#272 review round 4). With the parent and the parked input
/// one coin, these are the coins this batch always asked about, in the same
/// order; the hint lookup asks about each entry's parent instead
/// ([`sent_knock_standing`]).
fn parked_inputs(filed: &[Option<WriteCoins>]) -> Vec<Bytes32> {
    filed.iter().flatten().map(|c| c.parked).collect()
}

/// #231 P6b: the standing of one knock we sent, from the batch's answers:
/// whether a listing run to its end and judged at or past the height it stood
/// confirmed at lacks it ([`chia_resolve::HintChild::gone_since`], #272 review
/// round 9), and its standing ([`chia_resolve::write_standing`]). Its own coin
/// is looked for under `hint` by its `coins.parent`, carrying the memo of
/// digest `memo` when the entry keeps one ([`chia_resolve::child_under_hint`]:
/// the knock the host opens, not the same coin made again by the next write
/// from the input), and the input's spent
/// height (`spent`) and the lease's word (`words`) are read at its
/// `coins.parked` (stage 4 design §4.4); `held` holds the batch's spends the
/// lease still holds (round 12). A knock found by one coin and parked at
/// another, a burner's write, that died because its parked coin was
/// spent lost the dish coin to another claim, and is told so
/// ([`WriteStanding::for_coins`]). `Err` when the hint could not be read:
/// nothing is judged for it this tick.
#[allow(clippy::too_many_arguments)]
async fn sent_knock_standing(
    client: &impl crate::chia_chain::ChainAccess,
    coins: WriteCoins,
    hint: Bytes32,
    memo: Option<Bytes32>,
    confirmed_height: u32,
    spend: Option<u64>,
    spent: &[(Bytes32, u32)],
    words: &HashMap<Bytes32, LeaseWord>,
    held: &HashSet<u64>,
) -> anyhow::Result<(bool, WriteStanding)> {
    let child = chia_resolve::child_under_hint(client, hint, coins.parent, memo).await?;
    let spent_at = spent.iter().find(|(c, _)| *c == coins.parked).map(|(_, h)| *h);
    let lease = words.get(&coins.parked).copied().unwrap_or(LeaseWord::Unknown);
    let ours = spend.is_some_and(|s| held.contains(&s));
    Ok((child.gone_since(confirmed_height), chia_resolve::write_standing(&child, spent_at, lease, ours).for_coins(coins)))
}

/// One verdict on a knock we sent: the entry's coin id and hint, its own
/// text, as the knock book matches it (#272 review round 4: two entries can
/// share a coin), its era, the height it stood confirmed at (0: pending),
/// whether a listing run to its end and judged at or past that height lacked
/// the write (a cut listing, or one judged below it by peers behind the
/// block, says nothing — round 9), and the standing.
type SentVerdict = (String, String, u64, u32, bool, WriteStanding);

/// #231 P6b: the verdicts on the knocks we sent, `pending` in book order,
/// `filed` holding the coins each entry filed, one per entry
/// ([`filed_coins`]). The lease is asked FIRST (`lease`, given the batch's
/// parked inputs and spends: [`lease_standing`]), so a knock confirming
/// before the chain's lookups is seen by them (#272 review round 2); then the
/// names listing, in one call for the batch, about the same parked inputs
/// ([`parked_inputs`]); then each entry's hint, in book order, about its
/// parent ([`sent_knock_standing`]): the coins of stage 4 design §4.4. An
/// entry whose coin id, parked input or hint is malformed is dead; one whose
/// hint could not be read gets no verdict, and is judged again next tick. The
/// memo digest an entry keeps is the one its coin's output must carry; an
/// entry that keeps none (an older node's) or a malformed one is judged by
/// its hint alone.
/// `Err` when the names listing could not be read: nothing is judged this tick.
async fn sent_knock_verdicts<L, Asked>(
    client: &impl crate::chia_chain::ChainAccess,
    pending: &[SentKnock],
    filed: &[Option<WriteCoins>],
    lease: L,
) -> anyhow::Result<Vec<SentVerdict>>
where
    L: FnOnce(Vec<Bytes32>, Vec<u64>) -> Asked,
    Asked: std::future::Future<Output = (HashMap<Bytes32, LeaseWord>, HashSet<u64>)>,
{
    let coins = parked_inputs(filed);
    let spends: Vec<u64> = pending.iter().filter_map(|k| k.spend).collect();
    let (words, held) = lease(coins.clone(), spends).await;
    let spent = chia_resolve::spent_heights(client, coins).await?;
    let mut verdicts: Vec<SentVerdict> = Vec::new();
    for (k, filed) in pending.iter().zip(filed) {
        let (Some(write), Some(hint)) = (*filed, chia_resolve::parse_hex32(&k.hint)) else {
            verdicts.push((k.coin_id.clone(), k.hint.clone(), k.era, k.confirmed_height, false, WriteStanding::Dead("its entry in the knock book is malformed")));
            continue;
        };
        let memo = chia_resolve::parse_hex32(&k.memo);
        match sent_knock_standing(client, write, hint, memo, k.confirmed_height, k.spend, &spent, &words, &held).await {
            Ok((gone, standing)) => verdicts.push((k.coin_id.clone(), k.hint.clone(), k.era, k.confirmed_height, gone, standing)),
            Err(e) => eprintln!("⛓️ ChiaHub knock: could not read under our knock's inbox hint: {e:#}"),
        }
    }
    Ok(verdicts)
}

/// The watcher: beat-aligned reads for every readable room, then holds for
/// every unknown member the records describe. Never affects the mesh when the
/// chain is unreachable — it just waits for the next tick.
pub async fn watch_loop(hub: crate::SharedHub, iroh_ep: iroh::Endpoint) {
    let self_id = iroh_ep.id().to_string();
    // The presence lane: records are signed and sealed, so the first reachable
    // peer carries them (plan §14 (5)).
    let client = crate::chia_chain::connect_carrier();
    // #231 P6b: the knock verdicts (confirmed, dead) are judged on the AGREED
    // lane, like the writes they settle: a knock forgotten on one peer's word
    // would be knocked again beside the first.
    let agreed = crate::chia_chain::connect();
    let mut sched = BeatSchedule::from_env();
    let mut cursors: HashMap<(String, [u8; 32]), HintCursor> = HashMap::new();
    let mut cache: HashMap<String, RoomCache> = HashMap::new();
    let shared = Arc::new(WatchShared::default());
    let mut peak_failure_logged = false;
    // #231 P6a: per-node presence state — cursors per contact-key hint, the
    // freshest record per peer, and the height our own record was last seen at.
    let mut ck_cursors: HashMap<[u8; 32], HintCursor> = HashMap::new();
    // Our own key's read keeps cursors of its own: a peer whose card claims OUR
    // contact key (a reuse the signer routing supports) is read under the same
    // hint by the grouped read, and a shared cursor would let the self-read
    // consume that peer's records first and leave the grouped read nothing.
    let mut self_cursors: HashMap<[u8; 32], HintCursor> = HashMap::new();
    // Per peer: the contact key the record was read under, and the record.
    let mut node_cache: HashMap<String, ([u8; 32], FoundRecord)> = HashMap::new();
    let mut own_ck_height: u32 = 0;
    // #231 P6b: our inbox (knocks sealed to our card key), one cursor per hint,
    // and the knock book's two clocks (confirmations we wait for, dial-backs due).
    let mut inbox_cursors: HashMap<[u8; 32], HintCursor> = HashMap::new();
    // Where each knock read says its knocker can be dialed back
    // (`KnockV2::reply`), by knocker: the newest knock's word and when it was
    // issued. A knocker on its first visit hands out no contact key, so these
    // are all its dial-back has without the DHT. In memory only: a restart
    // reads the inbox again from empty cursors and fills it again, and no file
    // on this computer names a knocker's address.
    let mut knock_reply: HashMap<String, (u64, Vec<SocketAddr>)> = HashMap::new();
    let kx_secret = crate::chia_contact::kx_card_secret(&hub.secret_key);
    // The network the node runs on: its own state files, and the network
    // whose contact-key and inbox hints the v2 reads below take and whose v2
    // seals they open (stage 4 design §3.5). The v1 room reads take none: a
    // v1 hint is the room key's and the day's alone, the same bytes on every
    // chain, since §3.5 tags only the v2 hints, the AADs and the dish, and no
    // node writes a v1 record off a test network (§4.5 (2)). So off a test
    // network none is read either (`chia_resolve::reads_v1`): the reads could
    // find nothing, and would show a full node this station's private rooms.
    let net = crate::chia_network::net();
    let reads_v1 = chia_resolve::reads_v1(net);
    if !reads_v1 {
        println!("⛓️ ChiaHub watcher: no room-keyed (v1) record is read on {}, where none is written", net.name());
    }
    let knocks_file = net.path(crate::chia_knock::KNOCKS_FILE);
    let knocks_path = knocks_file.as_path();
    println!(
        "⛓️ ChiaHub watcher on: reads every {} blocks per room (×{} while connected), hold {}s × {}s, {} holds/room",
        sched.beat_blocks,
        CONNECTED_BEAT_MULTIPLIER,
        HOLD_PERIOD.as_secs(),
        HOLD_WINDOW.as_secs(),
        MAX_HOLDS_PER_ROOM
    );
    loop {
        tokio::time::sleep(Duration::from_secs(WATCH_TICK_SECS)).await;
        // ⛓️ Chia off on this computer (chia_strict.rs): no read this tick.
        if crate::chia_strict::strict() {
            continue;
        }

        // Rooms we may read: every cap that is not public space (N8/D6).
        let readable: Vec<(String, [u8; 32])> = hub
            .chia_rooms
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, cap)| cap.may_read())
            .map(|(room, cap)| (room.clone(), cap.room_key))
            .collect();
        let gone: Vec<String> = cache
            .keys()
            .filter(|room| !readable.iter().any(|(r, _)| r == *room))
            .cloned()
            .collect();
        for room in &gone {
            cache.remove(room);
            sched.forget(&room_sched_key(room));
        }
        // Keep only the cursors of hints still in play: this tick's three scan
        // epochs of each readable room. A hint that rotated out of
        // `scan_epochs` is never read again, so its cursor (and up to SEEN_CAP
        // coin ids) would otherwise sit in memory for the life of the node —
        // three more per room every day.
        let now_unix = chia_resolve::unix_now();
        let live_hints: HashSet<(String, [u8; 32])> = readable
            .iter()
            .flat_map(|(room, key)| {
                chia_resolve::scan_epochs(now_unix)
                    .into_iter()
                    .map(move |e| (room.clone(), chia_lane::derive_hint(key, e)))
            })
            .collect();
        cursors.retain(|k, _| live_hints.contains(k));
        // #231 P6a: the peers whose contact cards we hold (node id, ck, rooms met in).
        let peers = hub.peers.lock().unwrap().with_ck();
        // A record stays cached only while its peer is in the book under the
        // SAME contact key: a newer card that rotates the key evicts the old
        // key's record, so holds follow the key the peer now publishes under.
        node_cache.retain(|node, (ck, _)| peers.iter().any(|(n, k, _)| n == node && k == ck));
        // Distinct contact keys and the node ids that claim each (see below).
        let mut by_ck: HashMap<[u8; 32], Vec<String>> = HashMap::new();
        for (node_id, ck, _) in &peers {
            by_ck.entry(*ck).or_default().push(node_id.clone());
        }
        let live_ck_keys: HashSet<String> = by_ck.keys().map(ck_sched_key).collect();
        sched.forget_where(|key| key.starts_with(CK_SCHED_PREFIX) && !live_ck_keys.contains(key));
        // Nothing to read for, unless the publisher may have written OUR record:
        // then the own-key read below must run every beat, since it is what
        // confirms the write (a fresh node has no rooms or cards yet, and an
        // unconfirmed write is retried every confirmation timeout).
        let self_publishing = hub.presence_publishing.load(std::sync::atomic::Ordering::Relaxed);
        // #231 P6b: the rooms whose inbox we read — where we hand out our card
        // (a knocker needs it to seal to us) and only with a durable contact
        // key (nobody holds a card of a key that changes every start).
        let inbox_rooms: Vec<(String, [u8; 32])> = if hub.contact_key_durable {
            hub.chia_rooms
                .lock()
                .unwrap()
                .iter()
                .filter(|(_, cap)| cap.may_use_cards())
                .map(|(room, cap)| (room.clone(), cap.room_key))
                .collect()
        } else {
            Vec::new()
        };
        let knocks_live = {
            let book = hub.knocks.lock().unwrap();
            !book.sent.is_empty() || !book.inbox.is_empty()
        };
        // A readable room is something to read for only where its v1
        // records are read (`reads_v1`): off a test network the watcher asks
        // no full node at all for a station with rooms and nothing else. (The
        // welcome room's beacons are not its business: `beacon_fallback` in
        // main.rs.)
        let v1_rooms = reads_v1 && !readable.is_empty();
        if !v1_rooms && peers.is_empty() && !self_publishing && inbox_rooms.is_empty() && !knocks_live {
            continue;
        }

        // One peak-height call per tick drives every room's beat.
        let peak = match chia_resolve::peak_height(&client).await {
            Some(h) => {
                peak_failure_logged = false;
                *hub.chia_peak.lock().unwrap() = chia_resolve::ChainPeak::new(h, chia_resolve::unix_now());
                h
            }
            None => {
                if !peak_failure_logged {
                    eprintln!("⛓️ ChiaHub watcher: chain peak unavailable — keeping the last beat, dialing from cache only");
                    peak_failure_logged = true;
                }
                0
            }
        };
        for (room, room_key) in readable.iter().cloned() {
            let (connected, dialing) = snapshot_peers(&hub, &room);
            let rc = cache.entry(room.clone()).or_default();

            // Beat-aligned chain read (skipped when the peak is unknown, and
            // off a test network: `reads_v1`).
            if reads_v1 && peak > 0 && sched.due(&room_sched_key(&room), peak, !connected.is_empty()) {
                let mut found = Vec::new();
                for e in chia_resolve::scan_epochs(now_unix) {
                    let hint = chia_lane::derive_hint(&room_key, e);
                    let cursor = cursors.entry((room.clone(), hint)).or_default();
                    match chia_resolve::read_hint(&client, Bytes32::new(hint), &room_key, now_unix, cursor).await {
                        Ok(f) => found.extend(f),
                        Err(err) => eprintln!("⛓️ ChiaHub watcher: read for room {room} (epoch {e}) failed: {err:#}"),
                    }
                }
                let n = found.len();
                if rc.merge(found, &self_id) {
                    // Our own record just confirmed: peers see us at their next
                    // beat, so restart the dance with everyone in this room.
                    shared.cooldowns.lock().unwrap().retain(|(r, _), _| r != &room);
                    println!("⛓️ ChiaHub watcher: own presence confirmed for room {room} at height {} — cooldowns cleared", rc.own_height);
                }
                if n > 0 {
                    println!("⛓️ ChiaHub watcher: room {room} beat at height {peak} — {n} record(s) read, {} member(s) known", rc.records.len());
                }
            }

            // Plan from the cache every tick (N5′: cached addresses first).
            let records = rc.live_records(now_unix);
            if records.is_empty() {
                continue;
            }
            let cooldowns = room_cooldowns(&shared, &room);
            let active_holds = shared.active.lock().unwrap().get(&room).copied().unwrap_or(0);
            let reserved = shared.reserved.lock().unwrap().get(room.as_str()).copied().unwrap_or(0);
            let ctx = PlanContext {
                self_id: &self_id,
                connected: &connected,
                dialing: &dialing,
                cooldowns: &cooldowns,
                peak: (peak > 0).then_some(peak),
                active_holds,
                reserved,
                now_unix,
                now: Instant::now(),
            };
            for cand in plan_holds(&records, &ctx, &crate::chia_public_dial_addrs) {
                spawn_hold(&hub, &iroh_ep, &shared, &room, cand, "room record");
            }
        }

        // ── #231 P6a: per-node presence — the peers whose contact cards we hold ──
        // One read per DISTINCT contact key per beat (four times less often while
        // every node claiming it is connected somewhere), records routed to the
        // peer whose node id SIGNED them: a card never proves a key belongs to
        // one node alone (a member who learned another member's key can claim
        // it in its own card), so the key only locates the hint and the
        // signature decides whose record it is; two claimants of one key both
        // get their own records, neither can shadow the other. Our own record
        // goes first: seeing it confirm tells the publisher the write landed
        // and clears every cooldown, since the peers see us at their next beat.
        // 🕳️ It is read only while the publisher may write it
        // (`self_publishing`: LIST ME on, a listing to keep up, its writer
        // not refused). A station that does not list has no write to
        // confirm, and the read would only show a full node which listing
        // hint goes with this address (docs/TDD/ChiaLanePrivacy.md §3). A
        // build with no publisher never reads it.
        // Only the chain reads need the peak; the holds planned from the cached
        // records (further below) run without one, as the room records' do.
        if peak > 0 {
            let own_ck = hub.contact_key;
            if self_publishing && sched.due(SELF_SCHED_KEY, peak, false) {
                match chia_resolve::read_ck(net, &client, &own_ck, peak, now_unix, &mut self_cursors).await {
                    Ok(found) => {
                        if let Some(newest) = found
                            .iter()
                            .filter(|f| f.record.node_id == self_id)
                            .max_by_key(|f| (f.record.issued_at, f.confirmed_height))
                        {
                            // The exact write, not just its era: the publisher
                            // matches this against the push time in its mark.
                            hub.presence_confirmed_at.store(newest.record.issued_at, std::sync::atomic::Ordering::Relaxed);
                            if newest.confirmed_height > own_ck_height {
                                own_ck_height = newest.confirmed_height;
                                shared.cooldowns.lock().unwrap().clear();
                                println!(
                                    "⛓️ ChiaHub watcher: own presence confirmed at height {} (era {}) — cooldowns cleared",
                                    newest.confirmed_height,
                                    chia_lane::era_of(newest.confirmed_height)
                                );
                            }
                        }
                    }
                    Err(err) => eprintln!("⛓️ ChiaHub watcher: read of our own presence failed: {err:#}"),
                }
            }
            let mut live_ck_hints: HashSet<[u8; 32]> = chia_resolve::live_ck_hints(net, &own_ck, peak).into_iter().collect();
            for ck in by_ck.keys() {
                live_ck_hints.extend(chia_resolve::live_ck_hints(net, ck, peak));
            }
            // Bounded and fair: at most MAX_CK_READS_PER_TICK keys per tick, the
            // longest-waiting first. A key passed over keeps its turn (its beat
            // is not recorded) and comes before the others next tick.
            let mut reads = 0usize;
            for ck in ck_read_order(&by_ck, &sched) {
                if reads >= MAX_CK_READS_PER_TICK {
                    break;
                }
                let nodes = &by_ck[&ck];
                // The slower cadence only when EVERY claimant is connected
                // somewhere: a member who reuses another's key in its own card
                // and stays connected must not slow that node's reads.
                let connected_all = nodes.iter().all(|n| !rooms_connected_to(&hub, n).is_empty());
                if !sched.due(&ck_sched_key(&ck), peak, connected_all) {
                    continue;
                }
                reads += 1;
                match chia_resolve::read_ck(net, &client, &ck, peak, now_unix, &mut ck_cursors).await {
                    Ok(found) => {
                        for f in chia_resolve::rank_and_dedupe(found) {
                            // Routed by signer; a record signed by nobody who
                            // claims this key is noise under the hint.
                            let Some(node_id) = nodes.iter().find(|n| **n == f.record.node_id) else { continue };
                            let newer = node_cache
                                .get(node_id)
                                .map(|(_, p)| (f.record.issued_at, f.confirmed_height) > (p.record.issued_at, p.confirmed_height))
                                .unwrap_or(true);
                            if newer {
                                println!(
                                    "⛓️ ChiaHub watcher: presence of {} read — era record at height {}, {} public addr(s)",
                                    &node_id[..node_id.len().min(16)],
                                    f.confirmed_height,
                                    crate::chia_public_dial_addrs(&f.record.addrs).len()
                                );
                                node_cache.insert(node_id.clone(), (ck, f));
                            }
                        }
                    }
                    Err(err) => eprintln!(
                        "⛓️ ChiaHub watcher: read of a contact key's presence failed ({} claimant(s)): {err:#}",
                        nodes.len()
                    ),
                }
            }
            ck_cursors.retain(|hint, _| live_ck_hints.contains(hint));
            self_cursors.retain(|hint, _| live_ck_hints.contains(hint));

            // ── #231 P6b: our INBOX — one read per sharing room per beat. A knock
            // names the knocker (signed), the room (by lane id, matched to the
            // room the hint was read for) and, when the knocker is findable, its
            // contact key, filed so its presence is read by key. The knock's
            // confirmation height starts the rendezvous clock on our side — the
            // clock both sides dial by, so the read is an AGREED one (plan §14
            // (5)): one carrier peer naming another height in the same era
            // would put us on another schedule than the knocker, and the coin
            // is never read again to correct it (#272 review round 3).
            let mut live_inbox: HashSet<[u8; 32]> = HashSet::new();
            for (room, room_key) in &inbox_rooms {
                live_inbox.extend(chia_resolve::live_inbox_hints(net, &own_ck, room_key, peak));
                if !sched.due(&inbox_sched_key(room), peak, false) {
                    continue;
                }
                match chia_resolve::read_inbox(net, &agreed, &kx_secret, &own_ck, room_key, room, peak, now_unix, &mut inbox_cursors).await {
                    Ok(found) => {
                        for f in found {
                            let from = f.item.from.to_string();
                            if from == self_id {
                                continue;
                            }
                            // Its reply addresses, whether or not the book takes the
                            // knock as new: after a restart the book already holds it
                            // and this map is empty.
                            let first_word = !knock_reply.contains_key(&from);
                            if knock_reply.get(&from).is_none_or(|(issued_at, _)| *issued_at <= f.item.issued_at) {
                                knock_reply.insert(from.clone(), (f.item.issued_at, f.item.reply.clone()));
                            }
                            let new = {
                                let mut book = hub.knocks.lock().unwrap();
                                let new = book.record_inbox(InboxKnock {
                                    from: from.clone(),
                                    room: room.clone(),
                                    era: f.item.era,
                                    confirmed_height: f.confirmed_height,
                                    coin_id: hex::encode(f.coin_id.to_bytes()),
                                    last_rendezvous: f.confirmed_height,
                                    settled: false,
                                });
                                if new {
                                    if let Err(e) = book.save(knocks_path) {
                                        eprintln!("⛓️ ChiaHub inbox: could not save {}: {e}", crate::chia_knock::KNOCKS_FILE);
                                    }
                                }
                                new
                            };
                            if !new {
                                // Once per knocker per start: the line that
                                // shows a restarted host has the knock's reply
                                // addresses again (they are kept in memory
                                // only), which no other line says.
                                if first_word {
                                    println!(
                                        "⛓️ ChiaHub inbox: a knock of {} for room {room} read again (the knock book holds its knock) · {} reply addr(s) in the knock",
                                        short(&from),
                                        f.item.reply.len()
                                    );
                                }
                                continue;
                            }
                            println!(
                                "⛓️ ChiaHub inbox: {} knocked for room {room} (confirmed at height {}) — dialing it back on the schedule · {} reply addr(s) in the knock",
                                short(&from),
                                f.confirmed_height,
                                f.item.reply.len()
                            );
                            if let Some(ck) = f.item.ck_from {
                                let mut book = hub.peers.lock().unwrap();
                                if book.record_knock(&from, &ck, room, f.item.issued_at, now_unix) {
                                    let _ = book.save(std::path::Path::new(crate::chia_contact::PEERS_FILE));
                                }
                            }
                        }
                    }
                    Err(err) => eprintln!("⛓️ ChiaHub inbox: read for room {room} failed: {err:#}"),
                }
            }
            inbox_cursors.retain(|hint, _| live_inbox.contains(hint));
            sched.forget_where(|key| {
                key.starts_with(INBOX_SCHED_PREFIX) && !inbox_rooms.iter().any(|(r, _)| inbox_sched_key(r) == key)
            });
            // ── #231 P6b: the knock book's own clock is an AGREED peak (plan
            // §14 (5)): pruning and planning forget or move rendezvous state,
            // and one carrier peer naming a future height would otherwise
            // empty the book or skip every boundary (#272 review round 2). No
            // agreed peak this tick: nothing is pruned, nothing is planned; the
            // reads above ran on the carrier's peak as before.
            let knocks_in_book = {
                let book = hub.knocks.lock().unwrap();
                !book.sent.is_empty() || !book.inbox.is_empty()
            };
            let knock_peak: Option<u32> = if knocks_in_book { chia_resolve::peak_height(&agreed).await } else { None };
            // 0 when there is none: nothing comes due at 0, nothing is marked.
            let kpeak = knock_peak.unwrap_or(0);

            // ── #231 P6b: the knocks WE sent — each pending one judged by the
            // chain's word (every tick while one is pending: the first boundary
            // is ten blocks after the confirmation): its own coin under the
            // host's inbox hint confirms it; an input gone to another spend, or
            // unspent and dropped on the wallet lease's word, means the knock
            // never landed: it is forgotten, and queued again while its era
            // lasts (`knock_again`). The input's spent flag alone proves nothing (#272
            // review): a dropped knock's coin is the next write's input. The
            // lease is asked FIRST, the chain after, so a knock confirming in
            // between is seen by the lookups and never read as dropped. Each
            // verdict names its entry by coin id AND hint (#272 review round
            // 4): a dropped knock's input is released to the next write, which
            // may be another knock, so two entries can share a coin. An input
            // spent with no child under the hint is the coin's going to another
            // write of ours only while the lease no longer holds the knock's
            // own spend (round 12): the two lookups are separate requests, and
            // a reorganization between them lists the input spent by the knock
            // itself while the hint's listing, on the new fork, lacks it — the
            // lease pushes the spend again, and the knock stays pending. A knock
            // CONFIRMED less than SETTLED_DEPTH blocks ago is judged again too
            // (#272 review round 7): a reorganization can move the block that
            // holds it (the clock follows) or drop it (pending again, nobody
            // dialed, until the chain's word) — the host's side does the same
            // with the knocks it read, below. Each lookup asks about its own
            // coin of the knock (stage 4 design §4.4): the lease and the names
            // listing about its parked input, the hint lookup about its
            // parent (sent_knock_verdicts), as the entry filed them
            // (filed_coins): one coin for a knock the SSF wallet pays for,
            // while a burner's knock files its gift g and its dish coin F.
            let pending = hub.knocks.lock().unwrap().unsettled_sent(knock_peak);
            if !pending.is_empty() {
                let filed = filed_coins(&pending);
                let lane = &agreed;
                let lease = move |coins: Vec<Bytes32>, spends: Vec<u64>| async move { lease_standing(lane, &coins, &spends).await };
                let mut lost: Vec<(&SentKnock, &'static str)> = Vec::new();
                match sent_knock_verdicts(&agreed, &pending, &filed, lease).await {
                    Ok(verdicts) => {
                        let mut book = hub.knocks.lock().unwrap();
                        let mut changed = false;
                        for (coin_hex, hint_hex, era, was, gone, standing) in verdicts {
                            match standing {
                                WriteStanding::Confirmed { height, .. } if chia_lane::era_of(height) != era => {
                                    println!("⛓️ ChiaHub knock: our knock confirmed at height {height}, outside era {era} — the host will not read it; forgotten, and {}", crate::chia_knock::ASKED_AGAIN);
                                    changed |= book.drop_sent(&coin_hex, &hint_hex);
                                }
                                WriteStanding::Confirmed { height, seen_at } => {
                                    if book.confirm_sent(&coin_hex, &hint_hex, height) {
                                        if was == 0 {
                                            println!("⛓️ ChiaHub knock: our knock confirmed at height {height} — dialing the host on the schedule from here");
                                        } else {
                                            println!("⛓️ ChiaHub knock: the chain moved our knock from height {was} to {height} (a reorganization) — the schedule follows");
                                        }
                                        changed = true;
                                    } else if knock_peak.is_some_and(|p| crate::chia_knock::settled_by(height, p, seen_at)) && book.settle_sent(&coin_hex, &hint_hex) {
                                        // Found where the book says, SETTLED_DEPTH deep at the
                                        // agreed peak AND at the height the lookup's own peers
                                        // stood (round 10: peers behind the peak prove it only
                                        // as deep as they see it, an undated lookup no depth),
                                        // by THIS lookup: final. Age alone never settles it
                                        // (#272 review round 8).
                                        changed = true;
                                    }
                                }
                                WriteStanding::Dead(why) => {
                                    changed |= book.drop_sent(&coin_hex, &hint_hex);
                                    lost.extend(pending.iter().filter(|k| k.coin_id == coin_hex && k.hint == hint_hex).map(|k| (k, why)));
                                }
                                WriteStanding::Pending if gone => {
                                    // Confirmed last tick, under no block now by a
                                    // listing judged past the one that held it: that
                                    // block is gone. Its spend may land again; until
                                    // the chain says, nobody is dialed.
                                    if book.unconfirm_sent(&coin_hex, &hint_hex) {
                                        println!("⛓️ ChiaHub knock: the block that confirmed our knock at height {was} is gone (a reorganization) — waiting for the chain's word again");
                                        changed = true;
                                    }
                                }
                                WriteStanding::Pending => {}
                            }
                        }
                        if changed {
                            let _ = book.save(knocks_path);
                        }
                    }
                    Err(e) => eprintln!("⛓️ ChiaHub knock: could not read our knocks' confirmation: {e:#}"),
                }
                // The knock arm asks again whether the room still takes
                // knocks, whether we are linked by now and whether LIST ME is
                // on; without a publisher nothing would read the queue.
                for (knock, why) in lost {
                    let keys = hub.peers.lock().unwrap().card_keys_of(&knock.host);
                    let again = hub.knock_publishing.load(std::sync::atomic::Ordering::Relaxed)
                        && crate::chia_knock::knock_again(knock, knock_peak, keys)
                            .is_some_and(|req| crate::chia_knock::enqueue(&mut hub.knock_queue.lock().unwrap(), req));
                    let next = if again { "knocking again".to_string() } else { format!("forgotten, and {}", crate::chia_knock::ASKED_AGAIN) };
                    println!("⛓️ ChiaHub knock: our knock on {} for room {} never landed — {why}; {next}", short(&knock.host), knock.room);
                }
            }
            // ── #231 P6b: the knocks READ, until settled (#272 review round
            // 7): the coin that carried each is looked up again on the agreed
            // lane until a lookup finds it unmoved SETTLED_DEPTH deep, at the
            // agreed peak and at the lookup's own judged height alike (round 8:
            // age alone proves nothing; round 10: nor does a peak the answering
            // peers have not reached) — moved by a reorganization, its clock
            // follows (the knocker's does the same above), or the knock is void
            // when the move left its era; gone — on a listing judged at or past
            // its block (round 9: peers behind it know nothing of the coin) —
            // nobody is dialed back for it, and the inbox files it afresh
            // should its spend land again.
            if let Some(agreed_peak) = knock_peak {
                let young = hub.knocks.lock().unwrap().unsettled_inbox();
                if !young.is_empty() {
                    let coins: Vec<Bytes32> = young.iter().filter_map(|k| chia_resolve::parse_hex32(&k.coin_id)).collect();
                    match chia_resolve::coin_heights(&agreed, coins).await {
                        Ok(Some(heights)) => {
                            let mut book = hub.knocks.lock().unwrap();
                            let mut changed = false;
                            for k in &young {
                                let Some(coin) = chia_resolve::parse_hex32(&k.coin_id) else {
                                    changed |= book.drop_inbox(&k.coin_id); // malformed: on no chain
                                    continue;
                                };
                                use crate::chia_knock::CoinWord;
                                let found = heights.found.iter().find(|(c, _)| *c == coin).map(|(_, h)| *h);
                                match crate::chia_knock::coin_word(found, heights.judged_at, k.confirmed_height, agreed_peak) {
                                    CoinWord::Settled => {
                                        // Where the book says, deep enough, by THIS lookup: final (round 8).
                                        if book.settle_inbox(&k.coin_id) {
                                            changed = true;
                                        }
                                    }
                                    // Where the book says, young: asked again next tick. Or on no
                                    // page of a listing judged below the knock's block (round 9):
                                    // peers behind it know nothing of the coin; nothing is decided.
                                    CoinWord::Unmoved | CoinWord::Unjudged => {}
                                    CoinWord::MovedTo(h) => match book.reclock_inbox(&k.coin_id, h) {
                                        crate::chia_knock::InboxMove::Reclocked => {
                                            println!(
                                                "⛓️ ChiaHub inbox: the chain moved {}'s knock from height {} to {h} (a reorganization) — the schedule follows",
                                                short(&k.from),
                                                k.confirmed_height
                                            );
                                            changed = true;
                                        }
                                        crate::chia_knock::InboxMove::Dropped => {
                                            println!(
                                                "⛓️ ChiaHub inbox: the chain moved {}'s knock from height {} to {h}, outside its era (a reorganization) — void, as the knocker's own rule says; forgotten",
                                                short(&k.from),
                                                k.confirmed_height
                                            );
                                            changed = true;
                                        }
                                        crate::chia_knock::InboxMove::Unchanged => {}
                                    },
                                    CoinWord::Gone => {
                                        if book.drop_inbox(&k.coin_id) {
                                            println!(
                                                "⛓️ ChiaHub inbox: the block that held {}'s knock (height {}) is gone (a reorganization) — not dialing it back unless it lands again",
                                                short(&k.from),
                                                k.confirmed_height
                                            );
                                            // Its spend may land again under the SAME coin id, at
                                            // any height: the hint's cursor must examine that id
                                            // again, and the room's inbox read come forward (round 8).
                                            if let Some((_, room_key)) = inbox_rooms.iter().find(|(r, _)| *r == k.room) {
                                                forget_inbox_coin(net, &mut inbox_cursors, &mut sched, &own_ck, room_key, &k.room, k.era, coin.to_bytes());
                                            }
                                            changed = true;
                                        }
                                    }
                                }
                            }
                            if changed {
                                let _ = book.save(knocks_path);
                            }
                        }
                        // Cut short: nothing is said of the coins it did not reach.
                        Ok(None) => {}
                        Err(e) => eprintln!("⛓️ ChiaHub inbox: could not look the young knocks' coins up again: {e:#}"),
                    }
                }
            }
            if let Some(agreed_peak) = knock_peak {
                let mut book = hub.knocks.lock().unwrap();
                if book.prune(agreed_peak) > 0 {
                    let _ = book.save(knocks_path);
                }
            }
            // A knocker's reply addresses are kept only while the book holds a
            // knock of its. Here, after every step of this tick that takes a
            // read knock out of the book (dropped or void by the chain's word
            // above, pruned with its era just now), so they go in the same
            // tick as its last knock: the ticks after may be idle ones that
            // never come this far.
            forget_reply_of_gone_knockers(&mut knock_reply, &hub.knocks.lock().unwrap().inbox);

            // ── #231 P6b: RENDEZVOUS — every dial-back whose boundary fell since
            // the last, on both sides: the knocker toward the host, the host
            // toward the knocker, in the knock's room. Addresses come from the
            // target's freshest presence when we hold its key, and, toward a
            // knocker, from the reply addresses its knock carried
            // ([`dialback_addrs`]): a knocker on its first visit hands out no
            // key. The places left go to the addresses that a call to the
            // target would go to (`crate::called_at`). iroh asks the DHT for
            // the node id besides, whatever it is handed.
            // Only in a room this node still holds and still shares cards in
            // (a room gone public dials nobody back), never a linked target,
            // never past the room's hold slots. A boundary is planned (its
            // clock moved up) only once its hold started, or when it is moot;
            // one the room had no slot for, or whose target another dial
            // already claims, stays due and comes first next tick (#272 review),
            // and one the room had no slot for keeps the next slot a finished
            // hold frees from the record planners (round 11), which otherwise
            // refilled every slot ahead of it, tick after tick.
            let due = hub.knocks.lock().unwrap().due_dialbacks(kpeak);
            let mut planned: Vec<DialBack> = Vec::new();
            let mut starved: HashMap<String, usize> = HashMap::new();
            for d in due {
                let Ok(target_pub) = d.target.parse::<iroh::PublicKey>() else {
                    planned.push(d); // never dialable: not retried every tick
                    continue;
                };
                let held = hub.rooms.lock().unwrap().contains_key(&d.room);
                let sharing = hub.chia_rooms.lock().unwrap().get(&d.room).is_some_and(|c| c.may_use_cards());
                if !held || !sharing || crate::linked_in_room(&hub, &d.room, &target_pub) {
                    planned.push(d); // moot at this boundary
                    continue;
                }
                if shared.active.lock().unwrap().get(&d.room).copied().unwrap_or(0) >= MAX_HOLDS_PER_ROOM {
                    *starved.entry(d.room.clone()).or_default() += 1; // no slot: still due, and the next free one is kept for it
                    continue;
                }
                // Only a knocker's own knock says where to dial it back: when WE
                // knocked, the host's listing does, and it has none while its
                // LIST ME is off. Then what a page or the mesh last named it
                // with is all there is short of the DHT.
                let said = if d.we_knocked { None } else { knock_reply.get(&d.target).map(|(issued_at, reply)| (*issued_at, reply.as_slice())) };
                let called_at = crate::called_at(&hub, &iroh_ep, &target_pub);
                let addrs = dialback_addrs(node_cache.get(&d.target).map(|(_, f)| (f.record.issued_at, f.record.addrs.as_slice())), said, &called_at);
                let source = if d.we_knocked { "knock rendezvous: we knocked" } else { "knock rendezvous: they knocked" };
                if spawn_hold(&hub, &iroh_ep, &shared, &d.room, HoldCandidate { node_id: d.target.clone(), addrs }, source) {
                    planned.push(d);
                }
            }
            if knock_peak.is_some() {
                // Planned on an agreed peak: the reservations are this tick's
                // word (none due, none kept). Without one nothing was due here,
                // and last tick's reservations stand.
                *shared.reserved.lock().unwrap() = starved;
            }
            if !planned.is_empty() {
                let mut book = hub.knocks.lock().unwrap();
                let mut changed = false;
                for d in &planned {
                    changed |= book.mark_dialed(d, kpeak);
                }
                if changed {
                    let _ = book.save(knocks_path);
                }
            }
        }
        // Holds: each peer's freshest cached record, in the readable rooms it was
        // met in and is not connected to — with or without a chain peak this
        // tick, like the room records above: an outage stops the reads, not the
        // dialing from what was already read.
        for (node_id, _ck, met_in) in &peers {
            let Some((_, found)) = node_cache.get(node_id) else { continue };
            if found.record.expires_at != 0 && found.record.expires_at < now_unix {
                continue;
            }
            let connected_in = rooms_connected_to(&hub, node_id);
            let record = vec![found.record.clone()];
            for room in met_in {
                // Only a room this node still holds (served or relayed) and
                // may read: a hold is bound to a room, and one bound to a
                // room that is gone would end at once as "linked".
                let held = hub.rooms.lock().unwrap().contains_key(room);
                if !held || !readable.iter().any(|(r, _)| r == room) || connected_in.contains(room) {
                    continue;
                }
                let (connected, dialing) = snapshot_peers(&hub, room);
                let cooldowns = room_cooldowns(&shared, room);
                let active_holds = shared.active.lock().unwrap().get(room).copied().unwrap_or(0);
                let reserved = shared.reserved.lock().unwrap().get(room.as_str()).copied().unwrap_or(0);
                let ctx = PlanContext {
                    self_id: &self_id,
                    connected: &connected,
                    dialing: &dialing,
                    cooldowns: &cooldowns,
                    peak: (peak > 0).then_some(peak),
                    active_holds,
                    reserved,
                    now_unix,
                    now: Instant::now(),
                };
                for cand in plan_holds(&record, &ctx, &crate::chia_public_dial_addrs) {
                    spawn_hold(&hub, &iroh_ep, &shared, room, cand, "contact key");
                }
            }
        }
        // Forget peers that failed three windows in a row with no success
        // for a week (their card is stale; a new one arrives if we meet).
        let pruned = {
            let mut book = hub.peers.lock().unwrap();
            let n = book.prune(now_unix);
            if n > 0 {
                let _ = book.save(std::path::Path::new(crate::chia_contact::PEERS_FILE));
            }
            n
        };
        if pruned > 0 {
            println!("⛓️ ChiaHub watcher: forgot {pruned} unreachable peer(s) from the address book");
        }
    }
}

/// Start one hold for `cand` in `room`: claims the dial single-flight here (not
/// inside the task) so the same target cannot be planned twice before its task
/// starts, counts it against the room's hold slots, and on failure puts the
/// target in cooldown. The outcome is also noted in the address book when the
/// target is a peer whose card we hold, read off the room (a hold cut short by
/// the room's removal notes nothing; `source` names what found it, for the log).
/// Returns whether the hold started: false when the target is already being
/// dialed by another path (its claim is taken) or its id does not parse.
fn spawn_hold(
    hub: &crate::SharedHub,
    iroh_ep: &iroh::Endpoint,
    shared: &Arc<WatchShared>,
    room: &str,
    cand: HoldCandidate,
    source: &str,
) -> bool {
    let Ok(target_pub) = cand.node_id.parse::<iroh::PublicKey>() else { return false };
    if !hub.dialing.lock().unwrap().insert(target_pub) {
        return false;
    }
    *shared.active.lock().unwrap().entry(room.to_string()).or_insert(0) += 1;
    // The height beside it, while one is fresh: it is how two nodes' logs are
    // laid side by side (a pair's hold slots, a knock's set heights).
    let at_height = hub.chia_peak.lock().unwrap().fresh(chia_resolve::unix_now()).map(|h| format!(" · chain height {h}")).unwrap_or_default();
    println!(
        "⛓️ ChiaHub watcher: holding for {} in room {room} at {} public addr(s) ({source}){at_height}",
        &cand.node_id[..cand.node_id.len().min(16)],
        cand.addrs.len()
    );
    let hub_h = hub.clone();
    let ep_h = iroh_ep.clone();
    let shared_h = shared.clone();
    let room_h = room.to_string();
    let self_id = iroh_ep.id().to_string();
    tokio::spawn(async move {
        let ok = crate::hold_dial(
            hub_h.clone(),
            ep_h,
            room_h.clone(),
            target_pub,
            cand.node_id.clone(),
            cand.addrs,
            crate::TIER_INTRODUCED,
            None,
        )
        .await;
        // Released the way every dial is: the claim goes, the pinhole grace stays.
        crate::release_dial(&hub_h, target_pub);
        if let Some(n) = shared_h.active.lock().unwrap().get_mut(&room_h) {
            *n = n.saturating_sub(1);
        }
        // The outcome is read off the room, not off `ok`: a hold that ended
        // because the room went away made no contact and met no failure.
        let linked = crate::linked_in_room(&hub_h, &room_h, &target_pub);
        if linked || !ok {
            let now = chia_resolve::unix_now();
            let mut book = hub_h.peers.lock().unwrap();
            if book.peers.contains_key(&cand.node_id) {
                if linked {
                    book.note_ok(&cand.node_id, now);
                } else {
                    book.note_fail(&cand.node_id, now);
                }
                let _ = book.save(std::path::Path::new(crate::chia_contact::PEERS_FILE));
            }
        }
        if !ok {
            // The pair's slot as the hold ends, from the height the watcher
            // (or the publisher) last read, while that is fresh: the retry
            // then waits for the pair's next slot, as the other side's does.
            let slot = hub_h.chia_peak.lock().unwrap().fresh(chia_resolve::unix_now()).map(|peak| hold_slot(&self_id, &cand.node_id, peak));
            shared_h.cooldowns.lock().unwrap().insert((room_h, cand.node_id), Cooldown::started(Instant::now(), slot));
        }
    });
    true
}

/// Where a rendezvous dials its target: the addresses of the target's
/// freshest presence record when we hold its contact key (`listing`), and
/// the reply addresses its knock carried when it is the knocker (`knock`),
/// each with the time its writer signed it at. Both are the target's own
/// word, so the NEWER one is taken whole and the older one fills what is
/// left of the cap, each address once: a listing cached from before an
/// address change never crowds out the addresses a later knock named, nor
/// the other way round (a tie goes to the listing, the word that is written
/// again when the addresses change). Judged and capped as every hold's
/// addresses are ([`crate::chia_public_addrs`], [`crate::CHIA_DIAL_ADDR_CAP`]:
/// public and internet-routable only, at most eight, so a knock cannot
/// point a dial at a LAN or loopback address), then IPv6 first. A knocker on
/// its first visit has no listing we can read (it hands out no contact key
/// before it knows the room is private), and its knock's word is then all
/// that it has said itself.
///
/// 📞 The addresses that a call to the target would go to (`called_at`:
/// `crate::called_at`) fill the places that are left; IPv6 still goes first.
/// They reach a host with LIST ME off, of whom the chain says nothing, and who
/// has no record on the DHT either: without them this side of the hold sends
/// nothing, and our router stays shut to the host's side of it. While a
/// computer was called for as long as it was named, those calls opened it.
fn dialback_addrs(listing: Option<(u64, &[String])>, knock: Option<(u64, &[SocketAddr])>, called_at: &[SocketAddr]) -> Vec<SocketAddr> {
    let public = |addrs: &[SocketAddr]| crate::chia_public_addrs(&addrs.iter().map(|addr| addr.to_string()).collect::<Vec<_>>());
    let knock_newer = matches!((listing, knock), (Some((listed_at, _)), Some((knocked_at, _))) if knocked_at > listed_at);
    let of_listing: Vec<SocketAddr> = listing.map(|(_, addrs)| crate::chia_public_addrs(addrs)).unwrap_or_default();
    let of_knock: Vec<SocketAddr> = knock.map(|(_, addrs)| public(addrs)).unwrap_or_default();
    let (newer, older) = if knock_newer { (of_knock, of_listing) } else { (of_listing, of_knock) };
    let mut kept: Vec<SocketAddr> = Vec::new();
    for addr in newer.into_iter().chain(older).chain(public(called_at)) {
        if kept.len() == crate::CHIA_DIAL_ADDR_CAP {
            break;
        }
        if !kept.contains(&addr) {
            kept.push(addr);
        }
    }
    kept.sort_by_key(|addr| addr.is_ipv4());
    kept
}

/// Keep reply addresses only of the knockers the knock book still holds a
/// read knock of (`inbox`): a knock pruned with its era, dropped or made void
/// by the chain's word takes its knocker's addresses with it, unless another
/// knock of the same knocker is still in the book.
fn forget_reply_of_gone_knockers(knock_reply: &mut HashMap<String, (u64, Vec<SocketAddr>)>, inbox: &[InboxKnock]) {
    knock_reply.retain(|from, _| inbox.iter().any(|k| &k.from == from));
}

/// The order contact keys are offered a read in this tick: never-read keys
/// first, then by the peak height of their last read (longest waiting first),
/// ties broken by the key bytes so the order is stable.
fn ck_read_order(by_ck: &HashMap<[u8; 32], Vec<String>>, sched: &BeatSchedule) -> Vec<[u8; 32]> {
    let mut keys: Vec<[u8; 32]> = by_ck.keys().copied().collect();
    keys.sort_by_key(|ck| {
        let last = sched.last_read_of(&ck_sched_key(ck));
        (last.is_some(), last.unwrap_or(0), *ck)
    });
    keys
}

/// The beat entry of a contact key: the WHOLE key, so two keys that share a
/// prefix (a member who knows another's key can mint one) never share an entry
/// and shadow each other's reads.
fn ck_sched_key(ck: &[u8; 32]) -> String {
    format!("{CK_SCHED_PREFIX}{}", hex::encode(ck))
}
const CK_SCHED_PREFIX: &str = "ck:";

/// The beat entry of the read of our own contact key.
const SELF_SCHED_KEY: &str = "self";

/// #231 P6b: the beat entry of a room's inbox read.
/// #231 P6b (#272 review round 8): a knock read from the inbox left the chain
/// (its block reorganized away) and its entry went; its spend may land again
/// under the SAME coin id, at any height — and the hint's cursor still lists
/// that id as examined, so the listing would skip it: for good below the height
/// examined, until the next cycle clears the set above it. The id is forgotten
/// and the room's inbox read falls due at the next tick instead of the next
/// beat. The hint is `net`'s (stage 4 design §3.5), the one it was read under.
#[allow(clippy::too_many_arguments)]
fn forget_inbox_coin(
    net: ChiaNet,
    cursors: &mut HashMap<[u8; 32], HintCursor>,
    sched: &mut BeatSchedule,
    own_ck: &[u8; 32],
    room_key: &[u8; 32],
    room: &str,
    era: u64,
    coin: [u8; 32],
) {
    let lane = chia_lane::derive_lane_token(room_key);
    let hint = chia_lane::derive_inbox_hint(net, own_ck, &lane, era);
    if let Some(cursor) = cursors.get_mut(&hint) {
        cursor.seen.remove(&coin);
    }
    sched.forget(&inbox_sched_key(room));
}

const INBOX_SCHED_PREFIX: &str = "inbox:";
fn inbox_sched_key(room: &str) -> String {
    format!("{INBOX_SCHED_PREFIX}{room}")
}

/// The first characters of a node id, for the log.
fn short(node_id: &str) -> &str {
    &node_id[..node_id.len().min(16)]
}

/// The beat entry of a room record read. Room ids are free strings, so the
/// prefix keeps a room named `self` or `ck:…` from taking another entry's beat.
fn room_sched_key(room: &str) -> String {
    format!("room:{room}")
}

/// The rooms `node_id` is connected in right now.
fn rooms_connected_to(hub: &crate::SharedHub, node_id: &str) -> HashSet<String> {
    let Ok(key) = node_id.parse::<iroh::PublicKey>() else { return HashSet::new() };
    hub.rooms
        .lock()
        .unwrap()
        .iter()
        .filter(|(_, r)| r.remote_peers.contains_key(&key))
        .map(|(id, _)| id.clone())
        .collect()
}

/// The cooldowns of `room`'s targets, by node id.
fn room_cooldowns(shared: &WatchShared, room: &str) -> HashMap<String, Cooldown> {
    shared.cooldowns.lock().unwrap().iter().filter(|((r, _), _)| r == room).map(|((_, node), c)| (node.clone(), *c)).collect()
}

/// Node ids connected in `room`, and node ids with a dial in flight (global).
fn snapshot_peers(hub: &crate::SharedHub, room: &str) -> (HashSet<String>, HashSet<String>) {
    let connected = hub
        .rooms
        .lock()
        .unwrap()
        .get(room)
        .map(|r| r.remote_peers.keys().map(|k| k.to_string()).collect())
        .unwrap_or_default();
    let dialing = hub.dialing.lock().unwrap().iter().map(|k| k.to_string()).collect();
    (connected, dialing)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(node: &str, issued_at: u64, expires_at: u64, addrs: &[&str]) -> ChiaPresenceRecord {
        ChiaPresenceRecord {
            kx_pk: None,
            addr_flags: vec![],
            v: 1,
            node_id: node.to_string(),
            addrs: addrs.iter().map(|s| s.to_string()).collect(),
            relay_urls: vec![],
            issued_at,
            expires_at,
        }
    }

    fn parse_all(addrs: &[String]) -> Vec<SocketAddr> {
        addrs.iter().filter_map(|s| s.parse().ok()).collect()
    }

    /// A rendezvous dial-back's addresses: the knocker's listing when we
    /// hold its key and what its knock said, public ones only and each once,
    /// the newer of the two words whole and the older filling what the cap
    /// leaves. A first visit's knocker has no listing we can read, and its
    /// knock's word alone gives the host something to dial with the DHT off;
    /// with neither there is nothing, as before the reply addresses.
    #[test]
    fn a_dial_back_takes_the_newer_word_whole_then_fills_from_the_older() {
        let sa = |s: &str| s.parse::<SocketAddr>().unwrap();
        let listing: Vec<String> = vec!["8.8.8.8:44442".into(), "[2001:4860:4860::8888]:44442".into(), "192.168.1.9:44442".into()];
        let knock = vec![sa("[2001:4860:4860::8844]:44452"), sa("8.8.8.8:44442"), sa("8.8.4.4:44452"), sa("10.0.0.7:44452"), sa("127.0.0.1:44452")];
        assert_eq!(
            dialback_addrs(None, Some((50, &knock)), &[]),
            vec![sa("[2001:4860:4860::8844]:44452"), sa("8.8.8.8:44442"), sa("8.8.4.4:44452")],
            "a first visit: the knock's public addresses, IPv6 first, never a LAN or loopback one"
        );
        assert_eq!(
            dialback_addrs(Some((60, &listing)), Some((50, &knock)), &[]),
            vec![sa("[2001:4860:4860::8888]:44442"), sa("[2001:4860:4860::8844]:44452"), sa("8.8.8.8:44442"), sa("8.8.4.4:44452")],
            "the listing newer: its addresses first within each family, the address they share once"
        );
        assert_eq!(
            dialback_addrs(Some((50, &listing)), Some((60, &knock)), &[]),
            vec![sa("[2001:4860:4860::8844]:44452"), sa("[2001:4860:4860::8888]:44442"), sa("8.8.8.8:44442"), sa("8.8.4.4:44452")],
            "the knock newer: its addresses first within each family"
        );
        assert_eq!(dialback_addrs(Some((50, &listing)), Some((50, &knock)), &[]), dialback_addrs(Some((60, &listing)), Some((50, &knock)), &[]), "a tie goes to the listing");
        assert_eq!(dialback_addrs(Some((50, &listing)), None, &[]), crate::chia_public_dial_addrs(&listing), "the listing alone: what a hold dialed before");
        assert!(dialback_addrs(None, None, &[]).is_empty(), "neither: nothing to dial but the node id");
        assert!(dialback_addrs(None, Some((50, &[])), &[]).is_empty(), "a knock that carried none says nothing");
        let many: Vec<SocketAddr> = (1..=12u8).map(|i| sa(&format!("8.8.{i}.8:44442"))).collect();
        assert_eq!(dialback_addrs(None, Some((50, &many)), &[]).len(), 8, "capped as every hold's addresses are");
        // A listing cached from before an address change, full to the cap,
        // and a later knock that names where the knocker is now: the cap
        // cuts the older word, never the newer one.
        let full: Vec<String> = (1..=8u8).map(|i| format!("[2001:4860:4860::{i}]:44442")).collect();
        let moved = vec![sa("[2001:4860:4860::99]:44452"), sa("8.8.4.4:44452")];
        let dial = dialback_addrs(Some((50, &full)), Some((60, &moved)), &[]);
        assert_eq!(dial.len(), 8);
        assert!(moved.iter().all(|addr| dial.contains(addr)), "both of the newer knock's addresses are dialed");
        assert_eq!(dial[0], moved[0], "its IPv6 address first");
        assert_eq!(dial[7], moved[1], "its IPv4 address after every IPv6 one");
        assert_eq!(dial[1..7], full[..6].iter().map(|s| sa(s)).collect::<Vec<_>>()[..], "the older listing fills the six places left");
        // The same two the other way round in time: the listing is the newer
        // word and fills the cap by itself.
        assert_eq!(dialback_addrs(Some((60, &full)), Some((50, &moved)), &[]), full.iter().map(|s| sa(s)).collect::<Vec<_>>());
    }

    /// 📞 The addresses a call would go to get the places that the target's own
    /// words leave, each once, public ones only, and an IPv6 one of them is
    /// dialed first like every other. For a host whose LIST ME is off they are
    /// all there is.
    #[test]
    fn a_dial_back_goes_where_a_call_would_in_the_places_left() {
        let sa = |s: &str| s.parse::<SocketAddr>().unwrap();
        let called_at = vec![sa("8.8.4.4:44442"), sa("192.168.1.9:44442"), sa("[2001:4860:4860::8844]:44442"), sa("127.0.0.1:44442"), sa("8.8.8.8:44442")];
        assert_eq!(
            dialback_addrs(None, None, &called_at),
            vec![sa("[2001:4860:4860::8844]:44442"), sa("8.8.4.4:44442"), sa("8.8.8.8:44442")],
            "no listing and no knock of its own: these alone, never a LAN or loopback one"
        );
        let listing: Vec<String> = vec!["8.8.8.8:44442".into()];
        assert_eq!(
            dialback_addrs(Some((50, &listing)), None, &called_at),
            vec![sa("[2001:4860:4860::8844]:44442"), sa("8.8.8.8:44442"), sa("8.8.4.4:44442")],
            "the listing's first within its family, the address they share once"
        );
        let full: Vec<String> = (1..=8u8).map(|i| format!("[2001:4860:4860::{i}]:44442")).collect();
        assert_eq!(dialback_addrs(Some((50, &full)), None, &called_at), dialback_addrs(Some((50, &full)), None, &[]), "a listing that fills the places leaves none");
        let seven = &full[..7];
        assert_eq!(dialback_addrs(Some((50, seven)), None, &called_at).last(), Some(&sa("[2001:4860:4860::8844]:44442")), "and one that leaves a place has it filled");
        // The target's two words together leave two places: both keep all of
        // theirs, the newer one's first.
        let older: Vec<String> = (1..=3u8).map(|i| format!("9.9.9.{i}:44442")).collect();
        let newer = [sa("1.1.1.1:44452"), sa("1.0.0.1:44452"), sa("8.8.8.8:44452")];
        assert_eq!(
            dialback_addrs(Some((50, &older)), Some((60, &newer)), &called_at),
            [vec![sa("[2001:4860:4860::8844]:44442")], newer.to_vec(), older.iter().map(|addr| sa(addr)).collect(), vec![sa("8.8.4.4:44442")]].concat()
        );
    }

    /// 📞 Every dial-back is handed those addresses, whichever side knocked,
    /// and they are what the book of calls knows, without the ones that the
    /// target cannot be at. Read from the sources, since the watcher's loop
    /// plans the dial-backs itself.
    #[test]
    fn a_dial_back_is_handed_the_addresses_of_a_call() {
        let source = include_str!("chia_watch.rs").replace("\r\n", "\n");
        // Joined here so that this test's own lines are not counted.
        let known = ["let called_at = crate::called_at", "&hub, &iroh_ep, &target_pub);\n"].join("(");
        let handed = ["let addrs = dialback_addrs", "node_cache.get(&d.target).map(|(_, f)| (f.record.issued_at, f.record.addrs.as_slice())), said, &called_at);\n"].join("(");
        assert_eq!(source.matches(&[known, handed].join("                ")).count(), 1, "one place plans them");
        let main = include_str!("main.rs").replace("\r\n", "\n");
        assert_eq!(main.matches("\npub(crate) fn called_at(hub: &SharedHub, iroh_ep: &IrohEndpoint, target: &PublicKey) -> Vec<SocketAddr> {\n    ruled_out_for(hub, iroh_ep, target).left(&hub.calls.known_at(target))\n}\n").count(), 1);
    }

    /// The reply addresses live as long as the book holds a read knock of
    /// their knocker, and no longer: the last knock gone (pruned with its
    /// era, dropped or void), they are gone with it.
    #[test]
    fn reply_addresses_go_with_their_knockers_last_knock() {
        let sa = |s: &str| s.parse::<SocketAddr>().unwrap();
        let read = |from: &str, coin: &str| InboxKnock { from: from.into(), room: "r".into(), era: 7, confirmed_height: 100, coin_id: coin.into(), last_rendezvous: 100, settled: false };
        let mut knock_reply: HashMap<String, (u64, Vec<SocketAddr>)> = HashMap::new();
        knock_reply.insert("alice".into(), (50, vec![sa("8.8.8.8:44442")]));
        knock_reply.insert("bob".into(), (60, vec![sa("8.8.4.4:44442")]));
        let mut inbox = vec![read("alice", "a1"), read("alice", "a2"), read("bob", "b1")];
        forget_reply_of_gone_knockers(&mut knock_reply, &inbox);
        assert_eq!(knock_reply.len(), 2, "both still have a knock in the book");
        inbox.retain(|k| k.coin_id != "a1" && k.coin_id != "b1");
        forget_reply_of_gone_knockers(&mut knock_reply, &inbox);
        assert!(knock_reply.contains_key("alice"), "another knock of alice's is still in the book");
        assert!(!knock_reply.contains_key("bob"), "bob's only knock is gone, and his addresses with it");
        forget_reply_of_gone_knockers(&mut knock_reply, &[]);
        assert!(knock_reply.is_empty(), "an empty book keeps no address");
    }

    #[test]
    fn beat_is_due_on_first_sight_then_once_per_beat() {
        let mut s = BeatSchedule::new(32);
        assert!(s.due("r", 1_000, false), "first sight reads");
        assert!(!s.due("r", 1_010, false), "same beat: no read");
        assert!(!s.due("r", 1_023, false));
        assert!(s.due("r", 1_024, false), "peak crossed 32·32 = 1024");
        assert!(!s.due("r", 1_024, false), "already read at this beat");
        assert!(!s.due("r", 1_000, false), "a peak a little way back is a neighbour that lags");
    }

    /// The height is one full node's word. One that names a height far past
    /// the chain's must not end the reads for good: the next honest height,
    /// more than a beat below it, is read at and counted from again. A
    /// connected room's beat is longer, and so is the way back it allows.
    #[test]
    fn a_height_the_chain_never_had_does_not_stop_the_reads() {
        for (connected, beat) in [(false, 32), (true, 32 * CONNECTED_BEAT_MULTIPLIER)] {
            let mut s = BeatSchedule::new(32);
            assert!(s.due("r", 5_130_000, connected));
            assert!(s.due("r", u32::MAX, connected), "a full node's wild word is read at");
            assert!(s.due("r", 5_130_001, connected), "and so is the next honest height");
            assert_eq!(s.last_read_of("r"), Some(5_130_001), "the count goes on from there");
            assert!(!s.due("r", 5_130_001, connected));
            assert!(!s.due("r", 5_130_001 - beat, connected), "a whole beat behind still lags");
            assert!(s.due("r", 5_130_001 - beat - 1, connected), "more than one does not");
        }
        let mut s = BeatSchedule::new(32);
        assert!(s.due("r", 10, false));
        assert!(!s.due("r", 0, false), "no height at all is no reason near genesis");
    }

    #[test]
    fn connected_rooms_read_four_times_less_often() {
        let mut s = BeatSchedule::new(32);
        assert!(s.due("r", 1_024, true));
        assert!(!s.due("r", 1_056, true), "32 blocks later: still inside the 128-block connected beat");
        assert!(!s.due("r", 1_120, true));
        assert!(s.due("r", 1_152, true), "128-block boundary crossed");
        let mut other = BeatSchedule::new(32);
        assert!(other.due("x", 1_024, false));
        assert!(other.due("x", 1_056, false), "the same gap reads when unconnected");
    }

    #[test]
    fn contact_keys_take_turns_never_read_first_then_longest_waiting() {
        let mut sched = BeatSchedule::new(32);
        let (a, b, c) = ([1u8; 32], [2u8; 32], [3u8; 32]);
        let by_ck: HashMap<[u8; 32], Vec<String>> = [a, b, c].into_iter().map(|k| (k, vec![format!("n{}", k[0])])).collect();
        assert!(sched.due(&ck_sched_key(&a), 1000, false));
        assert!(sched.due(&ck_sched_key(&b), 500, false));
        assert_eq!(ck_read_order(&by_ck, &sched), vec![c, b, a], "never read first, then the longest waiting");
        assert!(MAX_CK_READS_PER_TICK >= 1);
        let mut twin = a;
        twin[31] ^= 1;
        assert_ne!(ck_sched_key(&a), ck_sched_key(&twin), "a key sharing a's first bytes has its own beat entry");
    }

    #[test]
    fn a_dropped_inbox_coin_is_examined_again_and_the_read_falls_due() {
        // #272 review round 8: the inbox entry of a knock whose block
        // reorganized away is dropped; the same spend landing again carries the
        // same coin id, which the hint's cursor had marked examined.
        let (own_ck, room_key) = ([1u8; 32], [2u8; 32]);
        let lane = chia_lane::derive_lane_token(&room_key);
        // On each network: the hint forgotten is that network's own (§3.5).
        for net in ChiaNet::ALL {
            let hint = chia_lane::derive_inbox_hint(net, &own_ck, &lane, 3);
            let other = chia_lane::derive_inbox_hint(net, &own_ck, &lane, 2);
            let coin = [9u8; 32];
            let mut cursors: HashMap<[u8; 32], HintCursor> = HashMap::new();
            cursors.entry(hint).or_default().seen.extend([coin, [8u8; 32]]);
            cursors.entry(other).or_default().seen.insert(coin);
            let mut sched = BeatSchedule::new(32);
            assert!(sched.due(&inbox_sched_key("r"), 1_000, false));
            assert!(!sched.due(&inbox_sched_key("r"), 1_001, false), "read this beat already");
            forget_inbox_coin(net, &mut cursors, &mut sched, &own_ck, &room_key, "r", 3, coin);
            assert!(!cursors[&hint].seen.contains(&coin), "{net:?}: the coin is examined again");
            assert!(cursors[&hint].seen.contains(&[8u8; 32]), "{net:?}: the others stay examined");
            assert!(cursors[&other].seen.contains(&coin), "{net:?}: another era's hint is another cursor");
            assert!(sched.due(&inbox_sched_key("r"), 1_001, false), "{net:?}: the room's inbox read falls due at once");
        }
    }

    #[test]
    fn env_beat_falls_back_to_default() {
        let s = BeatSchedule::new(0);
        assert_eq!(s.beat_blocks, 1, "zero is clamped, never a division by zero");
        assert_eq!(BeatSchedule::new(DEFAULT_BEAT_BLOCKS).beat_blocks, 32);
    }

    /// The watcher asks a full node for the station's own listing hints
    /// only while the publisher may write the listing (LIST ME on): the
    /// one read of our own contact key in this file sits behind the
    /// publisher's word, and a beat is spent on it only then. Read from
    /// the source, since the read is in the watcher's loop itself.
    #[test]
    fn the_own_listing_is_read_only_while_the_publisher_may_write_it() {
        let source = include_str!("chia_watch.rs");
        // Joined here so that this test's own lines are not counted.
        let due = ["sched.due(SELF_SCHED_KEY", " peak, false)"].join(",");
        let read = ["read_ck(net, &client, &own_ck", " peak, now_unix, &mut self_cursors)"].join(",");
        assert_eq!(source.matches(&due).count(), 1, "one place spends the own key's beat");
        assert_eq!(source.matches(&format!("if self_publishing && {due} {{")).count(), 1, "and it asks the publisher's word first");
        assert_eq!(source.matches(&read).count(), 1, "one read of our own key");
        let gate = source.find(&due).unwrap();
        let own_read = source.find(&read).unwrap();
        assert!(gate < own_read && !source[gate..own_read].contains('}'), "the read is the gate's first statement");
        // The flag is the publisher's: on only while it may write the listing.
        let flag = ["hub.presence_publishing", "load("].join(".");
        assert_eq!(source.matches(&flag).count(), 1);
    }

    /// Off a test network the watcher asks a full node for no room-keyed
    /// (v1) hint: this file's one read of a room hint sits behind
    /// `chia_resolve::reads_v1`, and a station with rooms and nothing else
    /// to read for stays idle there. Read from the source, since the read
    /// is in the watcher's loop itself.
    #[test]
    fn room_hints_are_read_only_where_v1_records_are() {
        let source = include_str!("chia_watch.rs");
        // Joined here so that this test's own lines are not counted.
        let read = ["chia_resolve::read_hint", "&client, Bytes32::new(hint), &room_key, now_unix, cursor)"].join("(");
        let gate = ["if reads_v1 && peak > 0 && sched.due(&room_sched_key(&room)", " peak, !connected.is_empty()) {"].join(",");
        assert_eq!(source.matches(&read).count(), 1, "one read of a room hint");
        assert_eq!(source.matches(&["read_hint", "&client"].join("(")).count(), 1, "and no other read through the watcher's carrier");
        assert_eq!(source.matches(&gate).count(), 1, "behind the rule");
        let (g, r) = (source.find(&gate).unwrap(), source.find(&read).unwrap());
        assert!(g < r && !source[g..r].contains('}'), "the read is inside the gate's block");
        // The rule is the resolver's, asked once for the node's own network.
        let rule = ["let reads_v1 = chia_resolve::reads_v1", "net);"].join("(");
        assert_eq!(source.matches(&rule).count(), 1);
        // Rooms alone are nothing to read for where v1 is not read.
        let idle = ["let v1_rooms = reads_v1 && !readable.is_empty()", "\n        if !v1_rooms && peers.is_empty()"].join(";");
        assert_eq!(source.matches(&idle).count(), 1, "the idle rule counts rooms only where v1 is read");
    }

    #[test]
    fn schedule_keys_of_rooms_own_key_and_contact_keys_never_collide() {
        // Room ids are free strings: a room named like another entry must not
        // take its beat, or that read would never fall due again.
        let ck = [7u8; 32];
        let ck_key = ck_sched_key(&ck);
        for name in ["self", "ck:self", ck_key.as_str(), "room:x"] {
            assert_ne!(room_sched_key(name), SELF_SCHED_KEY);
            assert_ne!(room_sched_key(name), ck_key);
        }
        assert_ne!(SELF_SCHED_KEY, ck_key);
        let mut s = BeatSchedule::new(32);
        assert!(s.due(&room_sched_key("self"), 1_000, false));
        assert!(s.due(&room_sched_key(&ck_key), 1_000, false));
        assert!(s.due(SELF_SCHED_KEY, 1_000, false), "the own-key read is still due after those rooms read");
        assert!(s.due(&ck_key, 1_000, false), "and so is the contact key's");
        // Forgetting a room leaves the contact key's entry and our own alone.
        s.forget(&room_sched_key(&ck_key));
        assert!(!s.due(&ck_key, 1_000, false));
        assert!(!s.due(SELF_SCHED_KEY, 1_000, false));
    }

    #[test]
    fn planner_skips_self_connected_dialing_cooled_expired_and_addressless() {
        let now = Instant::now();
        let now_unix = 1_000_000u64;
        let connected: HashSet<String> = ["bob".to_string()].into_iter().collect();
        let dialing: HashSet<String> = ["carol".to_string()].into_iter().collect();
        let cooldown: HashMap<String, Cooldown> = [("dave".to_string(), Cooldown { until: now + Duration::from_secs(60), slot: None })].into_iter().collect();
        let records = vec![
            rec("me", 900_000, 0, &["198.51.100.1:1"]),
            rec("bob", 900_000, 0, &["198.51.100.2:1"]),
            rec("carol", 900_000, 0, &["198.51.100.3:1"]),
            rec("dave", 900_000, 0, &["198.51.100.4:1"]),
            rec("erin", 900_000, now_unix - 1, &["198.51.100.5:1"]),
            rec("frank", 900_000, 0, &[]),
            rec("grace", 950_000, 0, &["[2001:db8::7]:1", "198.51.100.7:1"]),
            rec("heidi", 910_000, 0, &["198.51.100.8:1"]),
        ];
        let ctx = PlanContext {
            self_id: "me",
            connected: &connected,
            dialing: &dialing,
            cooldowns: &cooldown,
            peak: None,
            active_holds: 0,
            reserved: 0,
            now_unix,
            now,
        };
        let plan = plan_holds(&records, &ctx, &parse_all);
        let ids: Vec<&str> = plan.iter().map(|c| c.node_id.as_str()).collect();
        assert_eq!(ids, vec!["grace", "heidi"], "freshest signed time first, everyone else skipped");
        assert_eq!(plan[0].addrs.len(), 2);
    }

    #[test]
    fn planner_respects_free_hold_slots_and_expired_cooldowns() {
        let now = Instant::now();
        let empty: HashSet<String> = HashSet::new();
        // Six records, "f" the freshest. Its cooldown EXPIRED a second ago.
        let expired: HashMap<String, Cooldown> = [("f".to_string(), Cooldown { until: now - Duration::from_secs(1), slot: None })].into_iter().collect();
        let records: Vec<ChiaPresenceRecord> = (0..6)
            .map(|i| rec(&format!("{}", (b'a' + i) as char), 1_000 + i as u64, 0, &["198.51.100.9:1"]))
            .collect();
        let ctx = PlanContext {
            self_id: "me",
            connected: &empty,
            dialing: &empty,
            cooldowns: &expired,
            peak: None,
            active_holds: MAX_HOLDS_PER_ROOM - 1,
            reserved: 0,
            now_unix: 5,
            now,
        };
        let plan = plan_holds(&records, &ctx, &parse_all);
        assert_eq!(plan.len(), 1, "one free slot -> one hold");
        assert_eq!(plan[0].node_id, "f", "an expired cooldown no longer blocks the freshest record");
        // The same target still COOLING is skipped and the next freshest takes the slot.
        let cooling: HashMap<String, Cooldown> = [("f".to_string(), Cooldown { until: now + Duration::from_secs(60), slot: None })].into_iter().collect();
        let ctx_cooling = PlanContext { cooldowns: &cooling, ..ctx };
        let plan = plan_holds(&records, &ctx_cooling, &parse_all);
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].node_id, "e", "a live cooldown skips 'f'; 'e' is next");
        // No free slot: nothing, whatever the records say. All slots free: the cap holds.
        let ctx_full = PlanContext { active_holds: MAX_HOLDS_PER_ROOM, ..ctx };
        assert!(plan_holds(&records, &ctx_full, &parse_all).is_empty());
        let ctx_free = PlanContext { active_holds: 0, ..ctx_full };
        let ids: Vec<String> = plan_holds(&records, &ctx_free, &parse_all).into_iter().map(|c| c.node_id).collect();
        assert_eq!(ids.len(), MAX_HOLDS_PER_ROOM, "never more holds than the per-room cap");
        assert_eq!(ids[0], "f", "freshest first, its expired cooldown ignored");
    }

    #[test]
    fn both_nodes_of_a_pair_cut_the_chain_into_the_same_hold_slots() {
        let ids: Vec<String> = (0..12).map(|_| iroh::SecretKey::generate().public().to_string()).collect();
        let mut offsets: HashSet<u32> = HashSet::new();
        for pair in ids.chunks(2) {
            let (a, b) = (&pair[0], &pair[1]);
            // The slot's first height at or after 1,000, found from one side.
            let first = (1_000u32..1_000 + HOLD_SLOT_BLOCKS).find(|h| hold_slot(a, b, *h) != hold_slot(a, b, *h - 1)).expect("a boundary in every slot's length");
            offsets.insert(first % HOLD_SLOT_BLOCKS);
            for h in first..first + 3 * HOLD_SLOT_BLOCKS {
                assert_eq!(hold_slot(a, b, h), hold_slot(b, a, h), "the same slot whichever side asks");
                let steps = u64::from((h - first) / HOLD_SLOT_BLOCKS);
                assert_eq!(hold_slot(a, b, h), hold_slot(a, b, first) + steps, "one slot every HOLD_SLOT_BLOCKS, no more and no less");
            }
        }
        assert!(offsets.len() > 1, "pairs do not all start their slots at the same block");
        // Ids that are no keys still give both sides one answer.
        assert_eq!(hold_slot("alice", "bob", 77), hold_slot("bob", "alice", 77));
        // The top of the height range does not wrap.
        assert!(hold_slot("alice", "bob", u32::MAX) >= hold_slot("alice", "bob", u32::MAX - HOLD_SLOT_BLOCKS));
    }

    #[test]
    fn a_failed_hold_is_tried_again_when_the_pairs_next_slot_begins_whatever_the_timer_says() {
        // The drill of 2026-11-11: a host restarted at the same addresses, so
        // no new record told either side to dial. Each side's hold failed at
        // its own moment and was retried one timer later: 14 minutes apart on
        // both, three minutes at a time, never overlapping. On the block clock
        // both retry when the pair's next slot begins.
        let now = Instant::now();
        let (host, guest) = (iroh::SecretKey::generate().public().to_string(), iroh::SecretKey::generate().public().to_string());
        let empty: HashSet<String> = HashSet::new();
        let first = (5_000u32..5_000 + HOLD_SLOT_BLOCKS).find(|h| hold_slot(&host, &guest, *h) != hold_slot(&host, &guest, *h - 1)).unwrap();
        // The host's hold ended 3 blocks into the slot, the guest's 20 blocks in
        // (seven minutes later): each notes the slot it ended in.
        let host_ended = Cooldown::started(now, Some(hold_slot(&host, &guest, first + 3)));
        let guest_ended = Cooldown::started(now + Duration::from_secs(7 * 60), Some(hold_slot(&guest, &host, first + 20)));
        assert_eq!(host_ended.slot, guest_ended.slot, "both ended in the same slot of the pair");
        let plans = |me: &str, them: &str, cooled: Cooldown, peak: Option<u32>, at: Instant| {
            let cooldowns: HashMap<String, Cooldown> = [(them.to_string(), cooled)].into_iter().collect();
            let records = vec![rec(them, 900_000, 0, &["198.51.100.4:1"])];
            let ctx = PlanContext { self_id: me, connected: &empty, dialing: &empty, cooldowns: &cooldowns, peak, active_holds: 0, reserved: 0, now_unix: 1_000_000, now: at };
            !plan_holds(&records, &ctx, &parse_all).is_empty()
        };
        let next = first + HOLD_SLOT_BLOCKS;
        // Still in the slot: neither side dials, though the host's timer has run out.
        let late = now + TARGET_COOLDOWN + Duration::from_secs(60);
        assert!(!plans(&host, &guest, host_ended, Some(next - 1), late), "the timer alone does not start the host's retry");
        assert!(!plans(&guest, &host, guest_ended, Some(next - 1), late));
        // The next slot's first block: both dial, the guest well before its timer ends.
        assert!(late < guest_ended.until, "the guest's own timer would still be running");
        assert!(plans(&host, &guest, host_ended, Some(next), late), "the host retries as the slot begins");
        assert!(plans(&guest, &host, guest_ended, Some(next), late), "and so does the guest, at the same block");
        // A slot begun seconds after the hold ended starts the retry at once.
        assert!(plans(&host, &guest, host_ended, Some(next), now + Duration::from_secs(5)));
    }

    #[test]
    fn a_cooldown_falls_back_to_its_timer_and_never_waits_on_a_wrong_height_for_long() {
        let now = Instant::now();
        let before = now + TARGET_COOLDOWN - Duration::from_secs(1);
        let after = now + TARGET_COOLDOWN + Duration::from_secs(1);
        // No height when the hold ended: the timer, whatever the height is now.
        let unslotted = Cooldown::started(now, None);
        assert!(unslotted.holds(Some(9), before) && unslotted.holds(None, before));
        assert!(!unslotted.holds(Some(9), after) && !unslotted.holds(None, after));
        // A slot on record, no height this tick (an outage): the timer.
        let slotted = Cooldown::started(now, Some(40));
        assert!(slotted.holds(None, before));
        assert!(!slotted.holds(None, after));
        // Both known: the slot decides, earlier or later than the timer.
        assert!(slotted.holds(Some(40), after), "the same slot: wait, though the timer ran out");
        assert!(!slotted.holds(Some(41), now), "the next slot: go, though the timer just started");
        // A height far ahead of the chain when the hold ended (one carrier
        // peer's word): the real chain never reaches that slot, and the wait
        // ends at twice the cooldown.
        let wrong = Cooldown::started(now, Some(u64::MAX / 2));
        assert!(wrong.holds(Some(41), now + 2 * TARGET_COOLDOWN - Duration::from_secs(1)));
        assert!(!wrong.holds(Some(41), now + 2 * TARGET_COOLDOWN));
    }

    #[test]
    fn a_starved_dialback_keeps_the_next_free_slot_from_the_record_planners() {
        // #272 review round 11: the room-record planner runs before the
        // dial-back planner each tick and the contact-card planner after it,
        // and both fill the same hold slots; with cached peers rotating through
        // their cooldowns they refilled every slot a finished hold freed, and a
        // due knocker with no cached record never got its dial-back. A dial-back
        // that found no slot reserves one: the planners leave it free until the
        // dial-back takes it.
        let now = Instant::now();
        let empty: HashSet<String> = HashSet::new();
        let none: HashMap<String, Cooldown> = HashMap::new();
        let records: Vec<ChiaPresenceRecord> = (0..6)
            .map(|i| rec(&format!("{}", (b'a' + i) as char), 1_000 + i as u64, 0, &["198.51.100.9:1"]))
            .collect();
        let ctx = |active_holds: usize, reserved: usize| PlanContext {
            self_id: "me",
            connected: &empty,
            dialing: &empty,
            cooldowns: &none,
            peak: None,
            active_holds,
            reserved,
            now_unix: 5,
            now,
        };
        // Tick 1: nothing reserved, the planner fills every slot; the dial-back finds none and reserves one.
        assert_eq!(plan_holds(&records, &ctx(0, 0), &parse_all).len(), MAX_HOLDS_PER_ROOM);
        // Tick 2: a hold finished, but the slot is the dial-back's: the planner leaves it.
        assert!(plan_holds(&records, &ctx(MAX_HOLDS_PER_ROOM - 1, 1), &parse_all).is_empty(), "the freed slot is kept for the dial-back");
        // Two freed, one reserved: one for the planner.
        assert_eq!(plan_holds(&records, &ctx(MAX_HOLDS_PER_ROOM - 2, 1), &parse_all).len(), 1);
        // Two dial-backs starved: two kept.
        assert!(plan_holds(&records, &ctx(MAX_HOLDS_PER_ROOM - 2, 2), &parse_all).is_empty());
        // A reservation larger than the room never underflows.
        assert!(plan_holds(&records, &ctx(0, MAX_HOLDS_PER_ROOM + 3), &parse_all).is_empty());
        // The dial-back planned (or moot): nothing reserved, the planner fills again.
        assert_eq!(plan_holds(&records, &ctx(MAX_HOLDS_PER_ROOM - 1, 0), &parse_all).len(), 1);
    }

    #[test]
    fn cache_merge_keeps_newest_signed_time_and_flags_fresh_own_record() {
        let mk = |node: &str, issued: u64, height: u32| FoundRecord {
            record: rec(node, issued, 0, &["198.51.100.1:1"]),
            coin_id: Bytes32::new([height as u8; 32]),
            confirmed_height: height,
            hint: Bytes32::new([0u8; 32]),
        };
        let mut c = RoomCache::default();
        assert!(c.merge(vec![mk("me", 10, 100), mk("bob", 10, 100)], "me"), "first own record is fresh");
        assert!(!c.merge(vec![mk("me", 10, 100)], "me"), "same own record again is not");
        assert!(c.merge(vec![mk("me", 20, 140)], "me"), "a newer own record is");
        c.merge(vec![mk("bob", 5, 200)], "me");
        assert_eq!(c.records["bob"].record.issued_at, 10, "an older signed time never replaces a newer one, whatever its height");
        c.merge(vec![mk("bob", 30, 90)], "me");
        assert_eq!(c.records["bob"].record.issued_at, 30);
        // Same signed second: the higher confirmation height wins, as in
        // rank_and_dedupe — a page arriving late cannot restore stale addresses.
        c.merge(vec![mk("bob", 30, 80)], "me");
        assert_eq!(c.records["bob"].confirmed_height, 90, "same second, lower height: the cached one stays");
        c.merge(vec![mk("bob", 30, 95)], "me");
        assert_eq!(c.records["bob"].confirmed_height, 95, "same second, higher height: replaced");
        assert_eq!(c.live_records(0).len(), 2);
    }

    fn sent_knock(coin_id: &str, hint: &str, spend: Option<u64>) -> SentKnock {
        SentKnock {
            host: "H".into(),
            room: "r".into(),
            era: 3,
            hint: hint.into(),
            coin_id: coin_id.into(),
            memo: String::new(),
            pushed_at: 100,
            confirmed_height: 0,
            last_rendezvous: 0,
            settled: false,
            spend,
            parked: String::new(),
            payer: None,
        }
    }

    fn page_of(records: Vec<crate::chia_chain::CoinRecord>, judged_at: Option<u32>) -> crate::chia_chain::CoinListing {
        crate::chia_chain::CoinListing { records, truncated: false, next_cursor: None, judged_at }
    }

    /// Stage 4 design §4.4: a knock we sent is FOUND under its hint by its
    /// parent and JUDGED by its parked input — the spent height and the
    /// lease's word the batch gathered are read at the parked input, never at
    /// the parent — and a hint that cannot be read judges nothing.
    #[tokio::test]
    async fn a_sent_knock_is_found_by_its_parent_and_judged_by_its_parked_input() {
        use crate::chia_chain::{testing::Scripted, CoinRecord};
        use chia_protocol::Coin;
        use WriteStanding::{Confirmed, Dead, Pending};
        let (parent, parked) = (Bytes32::new([121u8; 32]), Bytes32::new([122u8; 32]));
        let split = WriteCoins { parent, parked };
        let hint = Bytes32::new([123u8; 32]);
        let child_of = |parent: Bytes32| CoinRecord { coin: Coin::new(parent, Bytes32::new([4u8; 32]), 1), confirmed_block_index: 1000, spent: false, spent_block_index: 0 };
        // The parent's spend made the child carrying the knock.
        let memo = chia_resolve::memo_digest(b"the knock");
        let found = || Scripted::new(vec![page_of(vec![child_of(parent)], Some(1001))]).with_spend(parent, crate::chia_chain::testing::memo_spend(&child_of(parent).coin, hint, b"the knock"));
        let absent = || Scripted::new(vec![page_of(vec![], Some(1001))]);
        let none: HashMap<Bytes32, LeaseWord> = HashMap::new();
        let unheld: HashSet<u64> = HashSet::new();
        let judge = |chain: Scripted, coins: WriteCoins, confirmed: u32, spend: Option<u64>, spent: Vec<(Bytes32, u32)>, words: HashMap<Bytes32, LeaseWord>, held: HashSet<u64>| async move {
            sent_knock_standing(&chain, coins, hint, Some(memo), confirmed, spend, &spent, &words, &held).await.ok()
        };
        // Found by its parent.
        assert_eq!(judge(found(), split, 0, None, vec![], none.clone(), unheld.clone()).await, Some((false, Confirmed { height: 1000, seen_at: Some(1001) })));
        assert_eq!(
            judge(found(), WriteCoins::one(parked), 0, None, vec![], none.clone(), unheld.clone()).await,
            Some((false, Pending)),
            "looked for by the parked input, the parent's child is not found"
        );
        // The spent height is the parked input's.
        assert_eq!(
            judge(absent(), split, 0, None, vec![(parked, 1000)], none.clone(), unheld.clone()).await,
            Some((false, Dead("its dish coin went to another claim")))
        );
        assert_eq!(judge(absent(), split, 0, None, vec![(parent, 1000)], none.clone(), unheld.clone()).await, Some((false, Pending)), "the parent spent says nothing of the knock");
        // The lease's word is the parked input's.
        let word_at = |coin: Bytes32| HashMap::from([(coin, LeaseWord::Dropped)]);
        assert_eq!(judge(absent(), split, 0, None, vec![], word_at(parked), unheld.clone()).await, Some((false, Dead("the mempool dropped it"))));
        assert_eq!(judge(absent(), split, 0, None, vec![], word_at(parent), unheld.clone()).await, Some((false, Pending)), "a word on the parent is no word on the knock");
        // The lease holding the knock's own spend still counts (#272 review round 12).
        assert_eq!(judge(absent(), split, 0, Some(7), vec![(parked, 1000)], none.clone(), HashSet::from([7])).await, Some((false, Pending)));
        assert_eq!(
            judge(absent(), split, 0, Some(8), vec![(parked, 1000)], none.clone(), HashSet::from([7])).await,
            Some((false, Dead("its dish coin went to another claim"))),
            "another spend held is not this knock's"
        );
        // Gone since its confirmation (round 9), and a hint that cannot be read.
        assert_eq!(judge(absent(), split, 1000, None, vec![], none.clone(), unheld.clone()).await, Some((true, Pending)));
        assert_eq!(judge(Scripted::new(vec![]), split, 0, None, vec![], none.clone(), unheld.clone()).await, None);
    }

    /// Stage 4 design §13 row 7, "changes behaviour: none yet": for a knock
    /// of one coin, as every knock of this build is, the standing is the one
    /// the loop's inline lookup gave before the split, through every branch.
    #[tokio::test]
    async fn a_sent_knock_of_one_coin_is_judged_exactly_as_before() {
        use crate::chia_chain::{testing::Scripted, CoinListing, CoinRecord};
        use chia_protocol::Coin;
        let coin = Bytes32::new([131u8; 32]);
        let hint = Bytes32::new([132u8; 32]);
        let child = CoinRecord { coin: Coin::new(coin, Bytes32::new([4u8; 32]), 1), confirmed_block_index: 1000, spent: false, spent_block_index: 0 };
        // The coin's spend, which made the child carrying the knock: on both
        // chains, so the row that lists the child confirms it either side.
        let memo = chia_resolve::memo_digest(b"the knock");
        let spend_of_coin = crate::chia_chain::testing::memo_spend(&child.coin, hint, b"the knock");
        let chain_of = |pages: Vec<CoinListing>| Scripted::new(pages).with_spend(coin, spend_of_coin.clone());
        let cut = CoinListing { records: vec![], truncated: true, next_cursor: None, judged_at: Some(1001) };
        let empty = |judged_at: u32| page_of(vec![], Some(judged_at));
        let dropped = HashMap::from([(coin, LeaseWord::Dropped)]);
        let parked = HashMap::from([(coin, LeaseWord::Parked)]);
        let none: HashMap<Bytes32, LeaseWord> = HashMap::new();
        // A row: its name, the hint pages, the height the knock stood
        // confirmed at, its spend, and the batch's spent heights, lease words
        // and held spends.
        type Row = (&'static str, Vec<CoinListing>, u32, Option<u64>, Vec<(Bytes32, u32)>, HashMap<Bytes32, LeaseWord>, HashSet<u64>);
        let rows: Vec<Row> = vec![
            ("found", vec![page_of(vec![child], Some(1001))], 0, None, vec![(coin, 1000)], none.clone(), HashSet::new()),
            ("cut short", vec![cut], 0, None, vec![], none.clone(), HashSet::new()),
            ("absent, spent and held", vec![empty(1001)], 0, Some(7), vec![(coin, 1000)], none.clone(), HashSet::from([7])),
            ("absent, spent, judged at the spend", vec![empty(1000)], 0, Some(7), vec![(coin, 1000)], none.clone(), HashSet::new()),
            ("absent, spent, judged below it", vec![empty(999)], 0, None, vec![(coin, 1000)], none.clone(), HashSet::new()),
            ("absent and dropped", vec![empty(1001)], 0, None, vec![], dropped, HashSet::new()),
            ("absent and parked", vec![empty(1001)], 0, None, vec![], parked, HashSet::new()),
            ("absent and unknown", vec![empty(1001)], 0, None, vec![], none.clone(), HashSet::new()),
            ("gone since its confirmation", vec![empty(1001)], 1000, None, vec![], none.clone(), HashSet::new()),
            ("absent below its confirmation", vec![empty(999)], 1000, None, vec![], none.clone(), HashSet::new()),
            ("the hint lookup fails", vec![], 0, None, vec![], none, HashSet::new()),
        ];
        for (name, pages, confirmed, spend, spent, words, held) in rows {
            let now = sent_knock_standing(&chain_of(pages.clone()), WriteCoins::one(coin), hint, Some(memo), confirmed, spend, &spent, &words, &held).await.ok();
            if name == "found" {
                assert_eq!(now, Some((false, WriteStanding::Confirmed { height: 1000, seen_at: Some(1001) })), "the child found, by its parent's spend");
            }
            // The loop's body before the split, verbatim but for the log line
            // and the memo the hint lookup takes since.
            let chain = chain_of(pages);
            let before = match chia_resolve::child_under_hint(&chain, hint, coin, Some(memo)).await {
                Ok(child) => {
                    let spent_at = spent.iter().find(|(c, _)| *c == coin).map(|(_, h)| *h);
                    let lease = words.get(&coin).copied().unwrap_or(LeaseWord::Unknown);
                    let ours = spend.is_some_and(|s| held.contains(&s));
                    let gone = child.gone_since(confirmed);
                    Some((gone, chia_resolve::write_standing(&child, spent_at, lease, ours)))
                }
                Err(_) => None,
            };
            assert_eq!(now, before, "{name}");
        }
    }

    /// Stage 4 design §4.4: each entry files its coins, in book order, `None`
    /// for a malformed coin id, and the batch's list is each entry's parked
    /// input, a coin two entries share listed twice — for knocks of one coin,
    /// exactly the list the batch made before the split — and an entry whose
    /// hint alone is malformed still files its coins, as before.
    #[test]
    fn each_knock_files_its_coins_and_the_batch_lists_their_parked_inputs_in_book_order() {
        let (a, b) = ("aa".repeat(32), "bb".repeat(32));
        let hint = "cc".repeat(32);
        let pending = vec![
            sent_knock(&a, &hint, Some(1)),
            sent_knock(&b, "zz", Some(2)),
            sent_knock("zz", &hint, Some(3)),
            sent_knock(&a, &hint, None),
        ];
        let filed = filed_coins(&pending);
        let (ca, cb) = (Bytes32::new([0xaa; 32]), Bytes32::new([0xbb; 32]));
        assert_eq!(filed, vec![Some(WriteCoins::one(ca)), Some(WriteCoins::one(cb)), None, Some(WriteCoins::one(ca))]);
        let before: Vec<Bytes32> = pending.iter().filter_map(|k| chia_resolve::parse_hex32(&k.coin_id)).collect();
        assert_eq!(parked_inputs(&filed), before);
        assert_eq!(parked_inputs(&filed), vec![ca, cb, ca]);
        // A split write is listed by its parked input alone.
        let (p, q) = (Bytes32::new([0x11; 32]), Bytes32::new([0x22; 32]));
        assert_eq!(parked_inputs(&[Some(WriteCoins { parent: p, parked: q }), None, Some(WriteCoins::one(ca))]), vec![q, ca]);
        // Entries that file their parked input beside their coin: the coin
        // filed twice is one coin, as a knock the SSF wallet pays for files
        // it; another coin files the pair, and the batch lists it by its
        // parked input; a malformed parked input files nothing, never the one
        // coin, so its entry is dead as malformed.
        let (g, f) = ("11".repeat(32), "22".repeat(32));
        let filing = vec![
            SentKnock { parked: a.clone(), ..sent_knock(&a, &hint, Some(4)) },
            SentKnock { parked: f, ..sent_knock(&g, &hint, Some(5)) },
            SentKnock { parked: "zz".into(), ..sent_knock(&b, &hint, Some(6)) },
            SentKnock { parked: "0011".into(), ..sent_knock(&a, &hint, None) },
        ];
        let filed = filed_coins(&filing);
        assert_eq!(filed, vec![Some(WriteCoins::one(ca)), Some(WriteCoins { parent: p, parked: q }), None, None]);
        assert_eq!(parked_inputs(&filed), vec![ca, q]);
    }

    /// The batch's lease, for the tests: its word is `Dropped` on `dropped`
    /// and unknown on every other coin it is asked about, and of the spends
    /// it is asked about it holds `held` alone. `asked` keeps what each ask
    /// named, and how many listings the chain had been asked by then.
    struct ScriptedLease {
        dropped: Bytes32,
        held: u64,
        asked: Mutex<Vec<LeaseAsk>>,
    }

    /// One ask of the lease: the coins and the spends it named, and how many
    /// listings the chain had been asked before it.
    type LeaseAsk = (Vec<Bytes32>, Vec<u64>, usize);

    impl ScriptedLease {
        fn new(dropped: Bytes32, held: u64) -> Self {
            Self { dropped, held, asked: Mutex::new(Vec::new()) }
        }

        fn answer(&self, chain: &crate::chia_chain::testing::Scripted, coins: &[Bytes32], spends: &[u64]) -> (HashMap<Bytes32, LeaseWord>, HashSet<u64>) {
            self.asked.lock().unwrap().push((coins.to_vec(), spends.to_vec(), chain.asked_spent.lock().unwrap().len()));
            let word = |c: &Bytes32| if *c == self.dropped { LeaseWord::Dropped } else { LeaseWord::Unknown };
            (coins.iter().map(|c| (*c, word(c))).collect(), spends.iter().copied().filter(|s| *s == self.held).collect())
        }
    }

    /// An input `seed` names, and the coin its spend makes under a hint.
    fn input(seed: u8) -> chia_protocol::Coin {
        chia_protocol::Coin::new(Bytes32::new([seed; 32]), Bytes32::new([9u8; 32]), 1)
    }

    fn child_record(parent: Bytes32, height: u32) -> crate::chia_chain::CoinRecord {
        crate::chia_chain::CoinRecord { coin: chia_protocol::Coin::new(parent, Bytes32::new([4u8; 32]), 1), confirmed_block_index: height, spent: false, spent_block_index: 0 }
    }

    fn spent_record(coin: chia_protocol::Coin, height: u32) -> crate::chia_chain::CoinRecord {
        crate::chia_chain::CoinRecord { coin, confirmed_block_index: 900, spent: true, spent_block_index: height }
    }

    /// Stage 4 design §4.4, the batch itself: for knocks whose parent and
    /// parked input differ, as a burner's knock files them (its gift g and
    /// its dish coin F), the batch is fed by the coins each entry filed
    /// ([`filed_coins`]). The lease is asked first, before any listing, and
    /// with the names listing in one call about the parked inputs, in book
    /// order; each hint is asked about its entry's parent. So a parked input
    /// listed spent kills its knock, the lease's word on a parked input is
    /// its knock's word, and the lease holding the knock's own spend keeps it
    /// pending (#272 review round 12).
    /// A malformed entry is dead, its coins asked about only when its coin id
    /// and its parked input are good; a hint that cannot be read judges
    /// nothing; a names listing that cannot be read judges the batch not at
    /// all.
    #[tokio::test]
    async fn the_sent_knocks_batch_asks_the_lease_and_names_by_parked_input_and_each_hint_by_parent() {
        use crate::chia_chain::testing::Scripted;
        use WriteStanding::{Confirmed, Dead, Pending};
        let hint = Bytes32::new([0xcc; 32]);
        let hint_hex = hex::encode(hint);
        let split = |n: u8| WriteCoins { parent: Bytes32::new([0x40 + n; 32]), parked: input(n).coin_id() };
        let (k1, k2, k3, k4, k7) = (split(1), split(2), split(3), split(4), split(7));
        let c5 = input(5).coin_id();
        // A split knock's entry, filing its parent and its parked input.
        let split_knock = |coins: WriteCoins, spend: Option<u64>| SentKnock { parked: hex::encode(coins.parked), ..sent_knock(&hex::encode(coins.parent), &hint_hex, spend) };
        // The first knock keeps the digest of its memo, which its coin carries.
        let first = SentKnock { memo: hex::encode(chia_resolve::memo_digest(b"knock 1")), ..split_knock(k1, Some(1)) };
        let pending = vec![
            first,
            split_knock(k2, None),
            split_knock(k3, None),
            split_knock(k4, Some(4)),
            sent_knock(&hex::encode(c5), "zz", Some(5)),
            sent_knock("zz", &hint_hex, Some(6)),
            // A good coin id and hint beside a malformed parked input.
            SentKnock { parked: "zz".into(), ..sent_knock(&hex::encode(input(6).coin_id()), &hint_hex, Some(7)) },
            split_knock(k7, None),
        ];
        let filed = filed_coins(&pending);
        assert_eq!(filed, vec![Some(k1), Some(k2), Some(k3), Some(k4), Some(WriteCoins::one(c5)), None, None, Some(k7)], "the coins each entry filed");
        let made = child_record(k1.parent, 1000).coin;
        let chain = Scripted::new(vec![
            // The names listing: the second and the fourth knock's parked inputs spent.
            page_of(vec![spent_record(input(2), 1000), spent_record(input(4), 1000)], Some(1001)),
            // The hints, in book order: the first knock's coin, under its parent.
            page_of(vec![child_record(k1.parent, 1000)], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
            // None for the last knock: its hint cannot be read.
        ])
        .with_spend(k1.parent, crate::chia_chain::testing::memo_spend(&made, hint, b"knock 1"));
        let lease = ScriptedLease::new(k3.parked, 4);
        let verdicts = sent_knock_verdicts(&chain, &pending, &filed, |coins, spends| std::future::ready(lease.answer(&chain, &coins, &spends))).await.unwrap();
        let parked = vec![k1.parked, k2.parked, k3.parked, k4.parked, c5, k7.parked];
        assert_eq!(*lease.asked.lock().unwrap(), vec![(parked.clone(), vec![1, 4, 5, 6, 7], 0)], "the lease, first, about the parked inputs");
        assert_eq!(*chain.asked_names.lock().unwrap(), vec![parked], "the names listing, once, about the parked inputs");
        let verdict = |k: &SentKnock, standing: WriteStanding| (k.coin_id.clone(), k.hint.clone(), k.era, k.confirmed_height, false, standing);
        assert_eq!(
            verdicts,
            vec![
                verdict(&pending[0], Confirmed { height: 1000, seen_at: Some(1001) }),
                verdict(&pending[1], Dead("its dish coin went to another claim")),
                verdict(&pending[2], Dead("the mempool dropped it")),
                verdict(&pending[3], Pending),
                verdict(&pending[4], Dead("its entry in the knock book is malformed")),
                verdict(&pending[5], Dead("its entry in the knock book is malformed")),
                verdict(&pending[6], Dead("its entry in the knock book is malformed")),
            ]
        );
        // A names listing that cannot be read: the lease was still asked first.
        let silent = Scripted::new(vec![]);
        let lease = ScriptedLease::new(k3.parked, 4);
        assert!(sent_knock_verdicts(&silent, &pending, &filed, |coins, spends| std::future::ready(lease.answer(&silent, &coins, &spends))).await.is_err());
        assert_eq!(lease.asked.lock().unwrap().len(), 1);
        assert_eq!(*silent.asked_spent.lock().unwrap(), vec![true], "the names listing alone, no hint");
    }

    /// The batch before the split, verbatim but for the log lines, the
    /// lease's seam and the memo digest the hint lookup takes since: `None`
    /// where the names listing could not be read.
    async fn sent_knocks_judged_before_the_split(
        agreed: &crate::chia_chain::testing::Scripted,
        lease: &ScriptedLease,
        pending: &[SentKnock],
    ) -> Option<Vec<SentVerdict>> {
        let coins: Vec<Bytes32> = pending.iter().filter_map(|k| chia_resolve::parse_hex32(&k.coin_id)).collect();
        let spends: Vec<u64> = pending.iter().filter_map(|k| k.spend).collect();
        let (words, held) = lease.answer(agreed, &coins, &spends);
        match chia_resolve::spent_heights(agreed, coins.clone()).await {
            Ok(spent) => {
                let mut verdicts: Vec<(String, String, u64, u32, bool, WriteStanding)> = Vec::new();
                for k in pending {
                    let (Some(coin), Some(hint)) = (chia_resolve::parse_hex32(&k.coin_id), chia_resolve::parse_hex32(&k.hint)) else {
                        verdicts.push((k.coin_id.clone(), k.hint.clone(), k.era, k.confirmed_height, false, WriteStanding::Dead("its entry in the knock book is malformed")));
                        continue;
                    };
                    let child = match chia_resolve::child_under_hint(agreed, hint, coin, chia_resolve::parse_hex32(&k.memo)).await {
                        Ok(child) => child,
                        Err(_) => continue,
                    };
                    let spent_at = spent.iter().find(|(c, _)| *c == coin).map(|(_, h)| *h);
                    let lease = words.get(&coin).copied().unwrap_or(LeaseWord::Unknown);
                    let ours = k.spend.is_some_and(|s| held.contains(&s));
                    let gone = child.gone_since(k.confirmed_height);
                    verdicts.push((k.coin_id.clone(), k.hint.clone(), k.era, k.confirmed_height, gone, chia_resolve::write_standing(&child, spent_at, lease, ours)));
                }
                Some(verdicts)
            }
            Err(_) => None,
        }
    }

    /// Stage 4 design §13 row 7, "changes behaviour: none yet": for knocks
    /// of one coin, as every knock of this build is, the batch asks the
    /// lease, the names listing and each hint what it asked before the split,
    /// in the same order, and gives the same verdicts, through every branch:
    /// found, spent elsewhere, dropped, held, a coin two entries share, a
    /// malformed hint or coin id, gone since its confirmation, a hint that
    /// cannot be read, and a names listing that cannot be read.
    #[tokio::test]
    async fn the_sent_knocks_batch_of_one_coin_knocks_asks_and_judges_exactly_as_before() {
        use crate::chia_chain::testing::Scripted;
        use WriteStanding::{Confirmed, Dead, Pending};
        let (hint, other_hint) = (hex::encode([0xcc; 32]), hex::encode([0xdd; 32]));
        let coin = |n: u8| input(n).coin_id();
        let mut gone = sent_knock(&hex::encode(coin(8)), &hint, None);
        gone.confirmed_height = 1000;
        let pending = vec![
            sent_knock(&hex::encode(coin(1)), &hint, Some(1)),
            sent_knock(&hex::encode(coin(2)), &hint, Some(2)),
            sent_knock(&hex::encode(coin(3)), &hint, None),
            sent_knock(&hex::encode(coin(4)), &hint, Some(4)),
            sent_knock(&hex::encode(coin(2)), &other_hint, Some(5)),
            sent_knock(&hex::encode(coin(6)), "zz", None),
            sent_knock("zz", &hint, Some(7)),
            gone,
            sent_knock(&hex::encode(coin(9)), &hint, None),
        ];
        let pages = vec![
            page_of(vec![spent_record(input(2), 1000), spent_record(input(4), 1000)], Some(1001)),
            page_of(vec![child_record(coin(1), 1000)], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
            page_of(vec![], Some(1001)),
        ];
        // The first knock's coin's spend made the child carrying the knock,
        // on both chains.
        let first_spend = crate::chia_chain::testing::memo_spend(&child_record(coin(1), 1000).coin, Bytes32::new([0xcc; 32]), b"knock 1");
        let chain_of = |pages: Vec<crate::chia_chain::CoinListing>| Scripted::new(pages).with_spend(coin(1), first_spend.clone());
        // The script as above, then a chain whose names listing cannot be read.
        for (pages, read) in [(pages, true), (vec![], false)] {
            let (chain, earlier) = (chain_of(pages.clone()), chain_of(pages));
            let (lease, earlier_lease) = (ScriptedLease::new(coin(3), 4), ScriptedLease::new(coin(3), 4));
            let now = sent_knock_verdicts(&chain, &pending, &filed_coins(&pending), |coins, spends| std::future::ready(lease.answer(&chain, &coins, &spends))).await.ok();
            let before = sent_knocks_judged_before_the_split(&earlier, &earlier_lease, &pending).await;
            assert_eq!(now.is_some(), read);
            assert_eq!(now, before);
            assert_eq!(*lease.asked.lock().unwrap(), *earlier_lease.asked.lock().unwrap());
            assert_eq!(*chain.asked_names.lock().unwrap(), *earlier.asked_names.lock().unwrap());
            assert_eq!(*chain.asked_spent.lock().unwrap(), *earlier.asked_spent.lock().unwrap());
            assert_eq!(*chain.asked_spends.lock().unwrap(), *earlier.asked_spends.lock().unwrap());
            if let Some(verdicts) = now {
                let standings: Vec<(bool, WriteStanding)> = verdicts.into_iter().map(|(_, _, _, _, gone, standing)| (gone, standing)).collect();
                assert_eq!(
                    standings,
                    vec![
                        (false, Confirmed { height: 1000, seen_at: Some(1001) }),
                        (false, Dead("its coin went to another spend of ours")),
                        (false, Dead("the mempool dropped it")),
                        (false, Pending),
                        (false, Dead("its coin went to another spend of ours")),
                        (false, Dead("its entry in the knock book is malformed")),
                        (false, Dead("its entry in the knock book is malformed")),
                        (true, Pending),
                    ],
                    "every branch is taken, and the last knock, its hint unread, is judged next tick"
                );
            }
        }
    }

    /// The memo check at the knock verdict: the batch reads the digest each
    /// entry keeps, and an entry's coin under its hint confirms the knock only
    /// if the input's spend made that coin carrying the hint and that memo —
    /// the knock the host opens. The coin made again by the next write from
    /// the input (another knock, to another host, under another hint; or
    /// under the same hint with another memo) still listed under this knock's
    /// hint — a row an orphaned block left — is a stale row: not confirmed,
    /// and, its input spent and the lease holding no spend of it, its coin
    /// went to another spend of ours, so the knock is dropped and knocked
    /// again. An entry an older node wrote keeps no digest and is judged by
    /// its hint alone; a malformed digest is none.
    #[tokio::test]
    async fn a_sent_knock_is_confirmed_only_by_the_memo_its_entry_keeps() {
        use WriteStanding::{Confirmed, Dead};
        /// The verdicts on one knock of `input(1)` under `hint` whose entry
        /// keeps `memo`, its input listed spent at 1000 and its coin listed
        /// under the hint, made by a spend that carried `carried` under
        /// `carried_hint`; and the spends asked for.
        async fn judged(hint: Bytes32, memo: &str, carried_hint: Bytes32, carried: &[u8]) -> (Vec<(bool, WriteStanding)>, Vec<(Bytes32, u32)>) {
            let coin = input(1);
            let made = child_record(coin.coin_id(), 1000).coin;
            let chain = crate::chia_chain::testing::Scripted::new(vec![
                page_of(vec![spent_record(coin, 1000)], Some(1001)),
                page_of(vec![child_record(coin.coin_id(), 1000)], Some(1001)),
            ])
            .with_spend(coin.coin_id(), crate::chia_chain::testing::memo_spend(&made, carried_hint, carried));
            let pending = vec![SentKnock { memo: memo.into(), ..sent_knock(&hex::encode(coin.coin_id()), &hex::encode(hint), None) }];
            let lease = ScriptedLease::new(Bytes32::new([0u8; 32]), 0);
            let verdicts = sent_knock_verdicts(&chain, &pending, &filed_coins(&pending), |coins, spends| std::future::ready(lease.answer(&chain, &coins, &spends))).await.unwrap();
            let asked = chain.asked_spends.lock().unwrap().clone();
            (verdicts.into_iter().map(|(_, _, _, _, gone, standing)| (gone, standing)).collect(), asked)
        }
        let (hint, other_hint) = (Bytes32::new([0xcc; 32]), Bytes32::new([0xdd; 32]));
        let ours = hex::encode(chia_resolve::memo_digest(b"our knock"));
        let once = vec![(input(1).coin_id(), 1000)];
        let confirmed = vec![(false, Confirmed { height: 1000, seen_at: Some(1001) })];
        let elsewhere = vec![(false, Dead("its coin went to another spend of ours"))];
        assert_eq!(judged(hint, &ours, hint, b"our knock").await, (confirmed.clone(), once.clone()), "its own memo");
        assert_eq!(judged(hint, &ours, other_hint, b"our knock").await, (elsewhere.clone(), once.clone()), "the coin made again under another hint");
        assert_eq!(judged(hint, &ours, hint, b"another knock").await, (elsewhere.clone(), once.clone()), "the coin made again under this hint with another memo");
        assert_eq!(judged(hint, "", hint, b"another knock").await, (confirmed.clone(), once.clone()), "an older node's entry: the hint alone");
        assert_eq!(judged(hint, "", other_hint, b"our knock").await, (elsewhere, once.clone()), "an older node's entry still tells another hint apart");
        assert_eq!(judged(hint, "zz", hint, b"another knock").await, (confirmed, once), "a malformed digest is none");
    }
}
