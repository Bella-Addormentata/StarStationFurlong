//! The peer lane: the node's chain access over Chia full-node peers
//! (#231 D1; sovereign plan §6, §14 "chain access posture" conditions (1)–(6)).
//! S‑0 step 2: every chain read and push now goes here; the HTTPS gateway is
//! gone (step 3, same change — Dorkmo 2026‑10‑12: removed outright, no
//! fallback). One connection is [`crate::chia_peer::PeerConn`]; this module
//! chooses WHICH peers answer and what their answers are worth.
//!
//! Two trust levels, chosen per call site (§14 (5)):
//!   - [`Trust::Carrier`]: the first reachable peer. For the presence lane
//!     (the resolver and the watcher): its records are signed and sealed, so
//!     the chain is only their carrier and a lying peer can at most withhold.
//!   - [`Trust::Agreed`]: two peers must answer alike, or the verdict is
//!     NON‑FINAL (surfaced as [`ChainError::Unanswered`], which every money
//!     path already treats as "no answer, keep what you hold"). The publisher's
//!     wallet, the faucet and the craps fairness lane take this. Chia's own
//!     labels for it: a single peer is a trusted‑node claim, two agreeing
//!     peers a trusted‑set claim; nothing about what the chain CONTAINS is
//!     trustless here (§14 (3)).
//!
//! The peer set (§14 (1), (2)):
//!   - PINS, `SSF_CHIA_PEERS=host[:port],…`: the player's own full node, or one
//!     they trust. A pin is always consulted and counts toward the two; by
//!     default it must agree with one public peer from another network group
//!     (so at most three pin addresses connect, one place kept for that peer);
//!     `SSF_CHIA_PIN_ONLY=1` makes the pin's verdict final alone (and dials no
//!     public peer at all); set with no pin, it leaves nobody to ask, and
//!     every request fails until one is named ([`PIN_ONLY_NO_PIN_WORDS`]).
//!     An unreachable pin is a non‑final verdict on money
//!     paths, never a silent fall‑back to public peers; the presence lane may
//!     still read from public peers meanwhile. A pin that is down is dialled
//!     again after [`PIN_RETRY_AFTER`] whether or not another pin is up: the
//!     missing one may be the pin whose network group the pair needs. Two
//!     pins naming one node (a host and its address, say) are one pin, and a
//!     connection reached through public discovery to an address a pin
//!     resolves to counts as the pin from then on.
//!   - PUBLIC peers come from three sources: the DNS introducer (fresh this
//!     run; asked only when the stored and gossiped candidates fall short:
//!     nothing queued that the next dial could try (a queue the full pool
//!     holds no pair for counts as nothing), or a money request without a
//!     pin that has no fresh peer yet; at most every [`INTRODUCE_EVERY`],
//!     sooner only after a lookup that named nobody, or, every
//!     [`INTRODUCE_WANTING`], for a money request without a pin while no
//!     fresh peer is connected; a stored or gossiped peer it names this run
//!     counts as fresh from then on, up to the per-source cap below and never
//!     the last stored or gossiped peer the lane knows while another fresh
//!     peer is at hand, so a second source stays to pair with),
//!     `RequestPeers` gossip from a connected
//!     peer (asked once; again after [`GOSSIP_RETRY`] if the request failed,
//!     and again [`GOSSIP_AGAIN`] after an answer once nothing queued is
//!     left to dial, since a full node answers each request with a new random
//!     sample of its address book and few of the addresses in one take a
//!     connection; [`gossip_take`] says which addresses of an answer are
//!     queued),
//!     and the store of known‑good peers kept in `chia_peers.json`
//!     across runs; whatever the three name, only a public, internet-routable
//!     address is queued (the node's own address judge, as for a presence
//!     record), so a stranger's word never has the node probe its own
//!     network, and a private address reaches the lane as a pin alone. Two agreeing
//!     peers must come from DISTINCT sources and distinct network groups
//!     (IPv4 /16, IPv6 /32; an IPv4‑mapped IPv6 address is its IPv4 address),
//!     and one of them must be fresh (a pin or the introducer), so a poisoned
//!     store cannot make an eclipse stick; an address keeps every source
//!     that names it, and a connection two sources named may stand for
//!     either in a pair, once, so a cold start whose peers gossip only the
//!     introducer's own addresses pairs all the same. Two connections are
//!     two nodes: the lane holds one connection per full node, told by the
//!     certificate it presents ([`crate::chia_peer::Identity`]), so a
//!     dual-stack node reached at both its addresses, or a pin found again
//!     under a public alias, holds one place and casts one vote. Their listings are judged over
//!     the changes both have reached ([`settle_pages`]: taken as of the lower
//!     peak, cut to the changes between the request's start and the lower
//!     page boundary), so a peer a block ahead, or one that cut a page at its
//!     item limit, does not read as a disagreement; a coin only the peer
//!     ahead has seen, or one a peer has not got to yet (a page the peer
//!     ahead cut short, a capped coin-state lookup), is unknown rather than
//!     absent and leaves the lookup incomplete; no listing or coin-state
//!     lookup counts, cursor or none, until every peer standing above the
//!     height judged has shown the header there, and every peer whose view
//!     stood above the height the pages were taken as of has shown the
//!     header at THAT height too; and every page, finished or cut, is dated
//!     by a peak that stood still across the request, header and height
//!     alike, and reaches no further than it (a page past a stale
//!     announcement is asked for again). A listing resumed from its cursor first has every
//!     peer show the header at the height the earlier pages were judged at,
//!     so a reorg above the boundary that spares the boundary header starts
//!     the listing over rather than losing a coin whose spend it undid; pages
//!     whose views stand more than [`MAX_PEAK_LAG`] blocks apart are not
//!     judged; and a peer that answers the coin request but not the header
//!     request after it is let go. Hinted listings differ honestly too: a
//!     full node never deletes a hint row, so a coin a new fork made again
//!     under another hint stays listed under the old one by the nodes that
//!     took the orphaned block alone. Coins one peer lists under a hint and
//!     the other leaves out are settled by their ids and their parents'
//!     spends, asked of both peers alike and judged only once each peer, in
//!     one window its announced peak stands still across, has served the
//!     spends and shown it still stands on the chain the listing was taken
//!     as of ([`settle_disputed`]): a coin the spend made under the hint, as
//!     a block runs the spend and a full node reads its hint ([`hints_made`]),
//!     is kept and the peer that left it out let go (unless the coin is one
//!     of the block its page is dated by, or changed above it, which a full
//!     node's own lag explains); a coin whose making no peer serves is left
//!     out and the peer that listed it let go; any other is a stale row,
//!     left out, nobody let go; a pin is never let go, and a difference in
//!     what the peers say of the coins is a disagreement like any other.
//!     One settling takes at most [`MAX_DISPUTED_PARENTS`] spends and
//!     [`MAX_DISPUTED_COINS`] coins; more leave the read without a verdict.
//!     It asks each peer for each spend once a window, in at most
//!     [`PEAK_SETTLE_ATTEMPTS`] windows, so at most
//!     [`MAX_DISPUTED_PARENTS`] × [`PEAK_SETTLE_ATTEMPTS`] spend requests a
//!     peer a page, and 2 × [`PEAK_SETTLE_ATTEMPTS`] header requests.
//!     One source holds at most
//!     [`PER_SOURCE_CAP`] of the [`MAX_CONNS`] connections, and a full pool
//!     holding no pair in step (none by source and group, or every one out
//!     of step) lets a connection go (a redundant one first, never a pin;
//!     not while every pin lags the pool) for a candidate whose source AND
//!     network group would complete one, so a peer can come to break the
//!     tie; a pool with room whose only dialable candidates are
//!     introducer peers kept out by that cap (three connected introducer
//!     peers that know nobody) lets one of them go, one already asked for
//!     gossip, so a waiting one can bring its own, and it rejoins the queue
//!     after [`RETRY_AFTER`]. A stored peer that disagrees with a verdict,
//!     or with a pin, is evicted; so is a public peer whose announced peak
//!     stands more than [`MAX_PEAK_LAG`] blocks behind a height two OTHER
//!     peers in distinct network groups both reach, or alone that far ahead
//!     of a height two such peers agree on, in step with each other (one
//!     peer's announcement, inflated or not, condemns nobody; two peers in
//!     one network group corroborate nothing between them; and two peers
//!     still catching up, far from each other, say nothing against the one
//!     at the tip); the
//!     two peers of an agreed pair must be within that lag of each other, or
//!     the pair is passed over, non-final, for one without either of them,
//!     while discovery looks for a peer to break the tie. A peer that stops
//!     answering, or whose connection drops, returns to the queue and is
//!     dialled again after [`RECONNECT_AFTER`]; pins keep their own retry. An
//!     address that fails [`MAX_DIAL_FAILURES`] dials in a row is given up,
//!     and a full queue drops such an address for a newcomer, so dead
//!     addresses cannot shut fresh ones out; a full queue of untried
//!     addresses admits a newcomer of a source and network group it lacks,
//!     in place of one it holds twice over.
//!   - Every connection passes the header‑0 genesis binding before it counts
//!     (`chia_peer.rs`, §14 (4)), and so does the check that the full node
//!     was not left behind by the network, as one is that never took Chia's
//!     second hard fork (`PeerConn::check_tip`): two of those agree with each
//!     other on a chain that ended, and would let a living one go for
//!     standing alone ahead of them. A peak announced more than
//!     [`crate::chia_peer::PEAK_STALE`] ago is checked against the chain
//!     before it is reported, more than [`PEAK_FRESH_AGREED`] ago for an
//!     agreed read, the publisher's era clock; and a connection whose peak
//!     has not moved for [`STILL_LIMIT`] is let go, whatever it proves and
//!     however often it announces that height again, so one the network
//!     leaves behind while it is connected is dialled again and checked. The
//!     peers that answer, a carrier's one or an agreed pair, are remembered
//!     in the store.
//!   - The pool lock is held for choosing and bookkeeping alone; dials,
//!     introducer lookups and gossip requests run with it released, one
//!     requester at a time, so a presence read with a live peer is answered
//!     while a money read is out finding its second one.
//!
//! The mempool delta (§14 (6)): the wallet protocol has no mempool query, so
//! `spend_live` hands the parked spend bundle to the peers AGAIN and reads
//! their `TransactionAck`: accepted or pending means the spend is live (and in
//! the mempool once more if it had been dropped); refused by every peer, it
//! is dead (and its coins come free) only when EVERY peer's refusal is final
//! — the bundle itself can never land ([`refusal_is_final`]) — since a
//! refusal for fee or load says nothing about a copy an earlier peer may
//! still hold: one such refusal among them leaves no verdict, and the coins
//! stay parked. `push_tx` reads the same acks, once.
//!
//! What this lane does NOT do yet, by plan: weight‑proof light sync (header
//! trust stays trusted‑set), inclusion proofs (PR D), coin‑state subscriptions
//! in place of polling, and the per‑claim trust labels on the local API
//! (PR D). The two‑machine drill (#231 P4) is the first run against testnet11.

use std::collections::{HashMap, HashSet, VecDeque};
use std::future::Future;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::anyhow;
use chia_protocol::{
    Bytes, Bytes32, CoinState, CoinStateFilters, RejectBlockHeaders, RejectCoinState, RejectHeaderRequest, RejectPuzzleSolution,
    RejectPuzzleState, RejectStateReason, RequestBlockHeader, RequestBlockHeaders, RequestCoinState, RequestPeers,
    RequestPuzzleSolution, RequestPuzzleState, RespondBlockHeader, RespondBlockHeaders, RespondCoinState, RespondPeers,
    RespondPuzzleSolution, RespondPuzzleState, SendTransaction, SpendBundle, TransactionAck,
};
use chia_consensus::conditions::{parse_args, Condition};
use chia_consensus::consensus_constants::ConsensusConstants;
use chia_consensus::flags::ConsensusFlags;
use chia_consensus::opcodes::{parse_opcode, CREATE_COIN};
use chia_consensus::spendbundle_validation::get_flags_for_height_and_constants;
use clvm_traits::ToClvm;
use clvmr::reduction::Reduction;
use clvmr::{run_program, Allocator, ChiaDialect};
use futures_util::future::join_all;
use rand::seq::SliceRandom;

use crate::chia_chain::{ChainAccess, ChainError, CoinListing, CoinRecord, PuzzleAndSolution};
use crate::chia_peer::{
    canonical, group_of, Group, Network, Peak, PeerConn, Readers, Source, Sources, Unfit, CONNECT_TIMEOUT, HEADERS_AT_ONCE,
    PEAK_STALE, PEAK_WAIT,
};

/// Known-good public peers, kept across runs (beside the node's other files).
pub const STORE_FILE: &str = "chia_peers.json";
/// How many the store keeps (freshest success first).
pub const STORE_CAP: usize = 64;
/// Live connections the lane holds at most.
pub const MAX_CONNS: usize = 4;
/// Addresses queued to try, at most.
pub const CANDIDATE_CAP: usize = 256;
/// Candidates dialled at once.
pub const PARALLEL_DIALS: usize = 4;
/// Rounds of dialling one request may spend before it gives up (the peers the
/// last round reaches are still judged). Eight rounds of three dials are two
/// dozen addresses a request: on testnet11 about one gossiped address in a
/// hundred took a connection (live check, 2026-11-10), so a second peer is
/// several requests away, and half as many rounds made it twice as many.
pub const MAX_ROUNDS: usize = 8;
/// How long one request may spend dialling before it gives up, whatever
/// rounds are left: eight rounds of addresses that answer nothing end at
/// [`crate::chia_peer::DIAL_TIMEOUT`] each, inside this, while addresses that
/// take the connection and then stall (each later stage has
/// [`CONNECT_TIMEOUT`] of its own) do not hold a request for minutes. The
/// dial under way when it runs out is finished and judged; a round that ran
/// out of it waiting, for its turn at discovery or for its refill's lookups
/// and gossip answers, starts no dial.
pub const DISCOVERY_BUDGET: Duration = Duration::from_secs(40);
/// How long a public address that failed or disagreed is left alone.
pub const RETRY_AFTER: Duration = Duration::from_secs(600);
/// How long a pin that failed is left alone (its owner may be restarting it).
pub const PIN_RETRY_AFTER: Duration = Duration::from_secs(60);
/// How long a public peer that stopped answering, or whose connection dropped,
/// waits in the queue before it is dialled again (a brief outage, not a fault).
pub const RECONNECT_AFTER: Duration = Duration::from_secs(30);
/// Failed dials in a row after which a public address is given up rather than
/// queued again (a pin is resolved and retried on its own schedule).
pub const MAX_DIAL_FAILURES: u8 = 3;
/// How often the introducer is asked again while peers are wanted.
pub const INTRODUCE_EVERY: Duration = Duration::from_secs(1800);
/// How soon it is asked again after a lookup that named nobody (DNS down, the
/// machine offline): a first run has nothing else to try.
pub const INTRODUCE_RETRY: Duration = Duration::from_secs(60);
/// How soon it is asked again by a money request without a pin that still has
/// no fresh peer connected. Only the introducer can supply one, each answer is
/// another handful of its addresses, and on a thin network most of a handful
/// take no connection: at [`INTRODUCE_EVERY`] a node whose one introducer peer
/// had gone stood four stored and gossiped peers strong and answered no chain
/// read for 83 minutes, until the third answer happened to name two of the
/// peers it was connected to (two-computer drill, 2026-11-11).
pub const INTRODUCE_WANTING: Duration = Duration::from_secs(300);
/// How long a connection whose gossip request failed waits before it is asked
/// again (a request that failed says nothing about the peer's address book).
pub const GOSSIP_RETRY: Duration = Duration::from_secs(60);
/// How soon a connection that answered a gossip request may be asked again,
/// once nothing it or anyone named is left to dial. A full node answers each
/// request with a new random sample of its address book (chia-blockchain
/// 2.7.4, `AddressManager.get_peers_`: at most 1,000 addresses, 23% of the
/// book) and takes ten such requests a minute from a peer
/// (`rate_limit_numbers.py`, `request_peers`); this asks two a minute at most.
pub const GOSSIP_AGAIN: Duration = Duration::from_secs(30);
/// Connections one public source may hold at once: one slot always stays for
/// another source, so four introducer peers cannot fill the pool and shut
/// gossip and the store out of the agreed pair (§14 (2)).
pub const PER_SOURCE_CAP: usize = MAX_CONNS - 1;
/// Addresses taken from one introducer answer or one gossip answer.
pub const ADDRS_PER_ANSWER: usize = 32;
/// Addresses read of one gossip answer at most (a full node sends up to
/// 1,000); the rest of a longer answer is not looked at.
pub const GOSSIP_READ: usize = 1024;
/// Requests one coin-state lookup may spend when a peer answers for fewer ids
/// than it was asked (Chia caps a request at its response-item limit and
/// echoes the ids it took).
pub const STATE_ROUNDS: usize = 8;
/// Requests tried for a page or lookup that is dated by the peer's announced
/// peak, which must stand still across the request (an announcement landing
/// between the answer and its reading would date older states a block too
/// late), before the peer is reported unanswered.
pub const PEAK_SETTLE_ATTEMPTS: usize = 3;
/// A peer this many blocks or more behind another is lagging: its verdict is
/// non-final rather than agreed at the common height.
pub const MAX_PEAK_LAG: u32 = 6;
/// The most spends (a parent, at the height its children were made) one
/// settling of a hinted listing page's one-sided coins fetches of each peer,
/// once in each window it is asked in ([`anchored`]), and runs, once each
/// ([`settle_disputed`]): the first this many in (parent, height) order,
/// their coins taken up to [`MAX_DISPUTED_COINS`].
/// More leave the other coins unsettled and the read without a verdict: the
/// coins taken are judged all the same, and the public peers found at
/// fault among them let go; when none is, the connections of the pair's
/// public peers are all dropped (back to the queue, neither cooled for long
/// nor forgotten), the lister's and the other's alike, a pin's never, since
/// nothing settled tells which of them lists the rows a fork left behind
/// and which hides what the chain made. So a flood of stale rows costs a
/// read its answer and never lets a peer go, nor costs more than this many
/// spend runs a page, and this many spend requests of each peer in each of
/// the at most [`PEAK_SETTLE_ATTEMPTS`] windows its spends and its chain
/// are asked in ([`anchored`]): at most this many × [`PEAK_SETTLE_ATTEMPTS`]
/// of each peer a page.
pub const MAX_DISPUTED_PARENTS: usize = 16;
/// The most one-sided coins one settling of a hinted listing page asks of
/// each peer by id and judges ([`settle_disputed`]): those of the first
/// [`MAX_DISPUTED_PARENTS`] spends and those at the hint's own puzzle hash,
/// in (parent, height, id) order. The other peer's page sets how many coins
/// are one-sided, and a 2.7.4 node answers at most 100,000 ids a lookup to
/// a wallet peer (`max_subscribe_response_items`), echoing the ids it took:
/// a lookup of every coin one lying page can list would leave an honest
/// peer short after [`STATE_ROUNDS`] requests, and so silent, a pin too,
/// while the liar answered every id at once. Far below that limit, an
/// honest node answers the lookup in one request; more coins leave the rest
/// unsettled and the read without a verdict, as spends past
/// [`MAX_DISPUTED_PARENTS`] do.
pub const MAX_DISPUTED_COINS: usize = 1024;
/// An agreed peak read trusts an announcement this old at most; older, the
/// peer is asked whether the chain has moved past its peak
/// ([`Lane::prove_current`]). The agreed height is the publisher's era clock:
/// with the publisher's 90 s cache (`chia_resolve::PEAK_MAX_AGE_SECS`) and
/// this, the height it writes under is at most two minutes behind the chain,
/// under seven blocks, inside the era guard's budget (`ERA_GUARD_BLOCKS`:
/// eight blocks for age, [`MAX_PEAK_LAG`] for the pair's lag). A peer that
/// answers requests but stopped announcing peaks would otherwise serve a
/// height up to [`PEAK_STALE`] old, and the chain could cross an era boundary
/// unseen, the record signed for the era before and rejected by its readers.
/// A carrier read keeps the longer threshold: its records are signed and
/// sealed, their era read from them.
pub const PEAK_FRESH_AGREED: Duration = Duration::from_secs(30);
/// How long [`Lane::prove_current`] waits for the higher announcement a peer
/// owes once it has served the block above its last one: the chain moved
/// during the check, and the peer's announcement of it arrives before, or a
/// moment after, its answer (#271 review, round 23).
pub const PEAK_GRACE: Duration = Duration::from_secs(1);
/// How long a connection's peak may stand at one height before the
/// connection is let go ([`Lane::prove_current`]). A block comes every 19
/// seconds or so, and an hour without one has a cause: the full node was left
/// behind (by a fork it does not know, or cut off from its own peers), or the
/// whole chain rests. In the first case another full node takes the place,
/// and the old one is refused at its next dial once its newest block is a day
/// old (`chia_peer::STALE_AFTER`). In the second nothing is lost: the dial
/// after the wait finds the same height.
pub const STILL_LIMIT: Duration = Duration::from_secs(3600);

/// So many blocks in a row hold a transaction block, wherever they begin.
/// A block is none only when its signage point came no later than the last
/// transaction block's infusion: it is infused within that block's sub-slot
/// or the next one, and a sub-slot holds 128 blocks at most (Chia's
/// `MAX_SUB_SLOT_BLOCKS`). One comes about every third block, so the first
/// few headers show it as a rule, and [`transaction_block_on`] asks for no
/// more than this.
pub const TRANSACTION_BLOCK_WITHIN: u32 = 256;

/// What a call site needs of a verdict (see the module notes).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trust {
    /// The first reachable peer: the presence lane.
    Carrier,
    /// Two agreeing peers (or the pin, in pin-only mode): money paths.
    Agreed,
}

/// A handle on the process's lane at one trust level. Cheap to clone; every
/// handle shares the connections.
#[derive(Clone)]
pub struct PeerLane {
    lane: Arc<Lane>,
    trust: Trust,
}

impl PeerLane {
    pub fn new(lane: Arc<Lane>, trust: Trust) -> Self {
        Self { lane, trust }
    }

    #[cfg(test)]
    pub fn trust(&self) -> Trust {
        self.trust
    }
}

/// The connections, the addresses still to try, and the store.
pub struct Lane {
    net: Network,
    pins: Vec<String>,
    /// Pin-only mode, as the operator asked for it: the pins' verdict is
    /// final alone, and no public peer is dialled. With no pin there is
    /// nobody to ask: every request fails ([`PIN_ONLY_NO_PIN_WORDS`]), and
    /// the startup warnings say so ([`pin_port_warnings`]).
    pin_only: bool,
    store_path: Option<PathBuf>,
    tls: tokio::sync::OnceCell<Arc<rustls::ClientConfig>>,
    /// The pool: held for choosing and bookkeeping alone, never across a dial,
    /// a lookup or a gossip request, so a presence read with a live peer is
    /// answered while a money read is out finding its second one.
    state: tokio::sync::Mutex<LaneState>,
    /// Discovery (pins, refill, dial) runs under this, one requester at a
    /// time: two requests short of a peer do not dial the same addresses
    /// twice, and the second chooses from what the first brought in.
    discovery: tokio::sync::Mutex<()>,
    /// ⛓️ Chia is off on this computer (chia_strict.rs): every request is
    /// refused before it dials, resolves or reads anything ([`Lane::closed`],
    /// [`Lane::close`]). Never cleared: a lane once closed stays closed. A
    /// watch, so the network work under way ([`Lane::while_open`],
    /// [`Lane::dial_batch`]) learns of the close the moment it happens, and
    /// so does every reader of the lane's connections ([`Lane::readers`]).
    closed: tokio::sync::watch::Sender<bool>,
    /// Every reader the lane's dials start, counted from just before it
    /// starts until its half of the socket is gone, each stopping at the
    /// close signal by itself, whoever holds its connection ([`Readers`]):
    /// [`Lane::close`] waits for none to be left.
    readers: Readers,
    /// Held for reading by each name lookup and gossip request under way
    /// ([`Lane::while_open`]), and by each dial batch from its first dial to
    /// the end of its admission ([`Lane::dial_batch`]): one guard each, never
    /// one inside another, since tokio's lock is write-preferring and a
    /// second read guard asked for while [`Lane::close`] waits for the write
    /// side would never come. close() takes it for writing, so it returns
    /// only once none is left running.
    in_flight: tokio::sync::RwLock<()>,
    /// ⛓️ What held Chia off when the lane was built closed
    /// ([`Lane::closed`]), for its startup line; `None` for a lane built
    /// open, closed or not since.
    off_why: Option<&'static str>,
    /// How long one request may spend dialling ([`DISCOVERY_BUDGET`]; tests
    /// set their own).
    budget: Duration,
    /// Every dial's outcome as it comes (tests).
    #[cfg(test)]
    dialled: tokio::sync::watch::Sender<Vec<Dialled>>,
}

/// One dial's outcome as [`Lane::dialled`] records it (tests): the address,
/// and the connection by a weak handle, so the record keeps none of them
/// open, or why the dial failed.
#[cfg(test)]
type Dialled = (SocketAddr, Result<std::sync::Weak<PeerConn>, String>);

#[derive(Default)]
struct LaneState {
    conns: Vec<Arc<PeerConn>>,
    candidates: VecDeque<Candidate>,
    /// Addresses not to dial before the instant.
    cooling: HashMap<SocketAddr, Instant>,
    /// When the introducer may be asked again (`None`: now).
    introduce_after: Option<Instant>,
    /// When a money request without a pin that has no fresh peer connected
    /// may ask it again, ahead of `introduce_after` ([`INTRODUCE_WANTING`]
    /// after an answer that named somebody; `None`: not ahead of it).
    introduce_sooner: Option<Instant>,
    /// When the pins may be dialled again after failing (`None`: now).
    pin_retry_after: Option<Instant>,
    /// What the last pin dial learnt: how many pin connections the pins can
    /// give (their resolved addresses, up to the pins' share of the pool).
    /// `None` before the first dial, or while a pin does not resolve: the pins
    /// count as short then.
    pin_target: Option<usize>,
    /// Connections asked for gossip, and when each may be asked again
    /// ([`Asked`]).
    gossiped: HashMap<SocketAddr, Asked>,
    /// How many closes are under way off the lock ([`close_later`]): of
    /// connections let go, and of those the pool held when the lane closed.
    /// [`Lane::close`] waits for none to be left, so every call waits for
    /// them all, one made while another runs or after one was cancelled
    /// included.
    closing: tokio::sync::watch::Sender<usize>,
    /// Why the last agreed choice found no pair in step, when it found pairs
    /// at all ([`Lane::choose_in_step`]): the request's final error says so.
    out_of_step: Option<String>,
    /// Why the last full node that took a connection could not be read, when
    /// it says something of this version of the game or of this computer too
    /// ([`Unfit`]); forgotten once one can be. A request that finds nobody to
    /// ask names it.
    unfit: Option<Unfit>,
    /// The same for the pins alone, until one can be read: an agreed read
    /// waits for them whoever else can be read, so it names their reason.
    pin_unfit: Option<Unfit>,
    store_loaded: bool,
    known: Vec<StoredPeer>,
    /// Tests only: judge discovered addresses as the node does, admitting
    /// public, internet-routable ones alone. Off, every address a test's mock
    /// full node or pure case names is admitted, loopback and documentation
    /// ranges included.
    #[cfg(test)]
    public_only: bool,
}

/// A connection asked for gossip, and when it may be asked again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Asked {
    /// It answered, or its request is out: asked again after the instant
    /// ([`GOSSIP_AGAIN`]), and only once nothing queued is left to dial. A
    /// request abandoned on the way (its requester gave up) is one of these
    /// too, so the connection is asked again all the same.
    Answered(Instant),
    /// The request failed: asked again after the instant ([`GOSSIP_RETRY`]),
    /// whatever is queued.
    Failed(Instant),
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Candidate {
    addr: SocketAddr,
    /// Every source that named the address, and the one it is held under.
    sources: Sources,
    /// Dials that failed in a row; [`MAX_DIAL_FAILURES`] gives the address up.
    failures: u8,
}

impl Candidate {
    fn new(addr: SocketAddr, source: Source) -> Self {
        Self { addr, sources: Sources::of(source), failures: 0 }
    }

    /// The source the address is held under ([`Sources::under`]).
    fn source(&self) -> Source {
        self.sources.under()
    }
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq, Eq)]
struct StoredPeer {
    addr: String,
    last_ok: u64,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Default)]
struct StoreFile {
    v: u32,
    peers: Vec<StoredPeer>,
}

/// `SSF_CHIA_PEERS=host[:port],…`: the operator's pinned full nodes.
pub fn pins_from_env() -> Vec<String> {
    std::env::var("SSF_CHIA_PEERS")
        .ok()
        .map(|v| v.split(',').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect())
        .unwrap_or_default()
}

/// `SSF_CHIA_PIN_ONLY=1`: the pins' verdict is final alone, and no public peer
/// is dialled, whether or not a pin is named ([`PIN_ONLY_NO_PIN_WORDS`]).
pub fn pin_only_from_env() -> bool {
    std::env::var("SSF_CHIA_PIN_ONLY")
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "on" | "yes"))
}

/// 🕳️ Why every request fails in pin-only mode with no pin
/// (`SSF_CHIA_PIN_ONLY` set, `SSF_CHIA_PEERS` naming no full node): the
/// operator asked that only their own full node be asked, and named none.
/// It fails shut: a slip in the setup of a privacy switch must not show
/// public full nodes everything the station reads
/// (docs/TDD/ChiaLanePrivacy.md §3, §8).
pub const PIN_ONLY_NO_PIN_WORDS: &str = "SSF_CHIA_PIN_ONLY is set and SSF_CHIA_PEERS names no full node, so no full node is asked";

fn unanswered(why: String) -> ChainError {
    ChainError::Unanswered(anyhow!("{why}"))
}

fn unix_now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

impl Lane {
    /// The node's lane: pins and pin-only mode from the environment, the store
    /// at `store_path` (the network's own [`STORE_FILE`], `ChiaNet::path`).
    pub fn from_env(net: Network, store_path: PathBuf) -> Self {
        Self::new(net, pins_from_env(), pin_only_from_env(), Some(store_path))
    }

    pub fn new(net: Network, pins: Vec<String>, pin_only: bool, store_path: Option<PathBuf>) -> Self {
        let closed = tokio::sync::watch::Sender::new(false);
        let readers = Readers::new(closed.subscribe());
        Self {
            net,
            pins,
            pin_only,
            store_path,
            tls: tokio::sync::OnceCell::new(),
            state: tokio::sync::Mutex::new(LaneState::default()),
            discovery: tokio::sync::Mutex::new(()),
            closed,
            readers,
            in_flight: tokio::sync::RwLock::new(()),
            off_why: None,
            budget: DISCOVERY_BUDGET,
            #[cfg(test)]
            dialled: tokio::sync::watch::Sender::new(Vec::new()),
        }
    }

    /// ⛓️ The lane while Chia is off on this computer at the start
    /// (chia_strict.rs), `why` naming what holds it off for the startup line
    /// (chia_strict::source_words): closed from the start, with no pins and
    /// no store path, so it never resolves a pin, never reads or writes
    /// `chia_peers.json`, and refuses every request before it does anything
    /// else ([`Self::peers_for`]).
    pub fn closed(net: Network, why: &'static str) -> Self {
        let lane = Self { off_why: Some(why), ..Self::new(net, vec![], false, None) };
        lane.closed.send_replace(true);
        lane
    }

    /// Whether Chia is off for this lane ([`Self::closed`], [`Self::close`]).
    pub fn is_closed(&self) -> bool {
        *self.closed.borrow()
    }

    /// The peer store this lane reads and writes, if any (tests).
    #[cfg(test)]
    pub fn store_path(&self) -> Option<&Path> {
        self.store_path.as_deref()
    }

    /// How many pins this lane holds (tests).
    #[cfg(test)]
    pub fn pin_count(&self) -> usize {
        self.pins.len()
    }

    /// Close the lane while it runs, for Chia turned off at once. Once this
    /// returns, no connection the lane dialled is open, and no dial, name
    /// lookup or gossip request of the lane's is running:
    ///   - every request is refused as on a [`Self::closed`] lane, one that
    ///     was waiting for the pool when the lane closed included: it is
    ///     refused once it has the pool, before it takes a connection
    ///     ([`Self::choose_now`], [`Self::stand_in`]);
    ///   - every connection the lane dialled is closed or dropped, its
    ///     reader gone: those the pool held and those let go before, each
    ///     closed off the lock in a task of its own that is waited for
    ///     ([`close_later`], [`PeerConn::close`]); those a dial batch had
    ///     reached, closed as the batch is taken in and waited for before
    ///     the batch ends ([`Self::dial_batch`]); and those of a batch
    ///     dropped before it ended (its caller gave up on it), dropped with
    ///     it, never taken in. Whoever holds a connection, its reader stops
    ///     at the close by itself, or was aborted with the connection, and
    ///     this waits until every reader the lane started is gone, each at
    ///     its task's next turn, its half of the socket first ([`Readers`]).
    ///     Each connection reads dead, so no frame is written to one, apart
    ///     from one a request was already writing when the lane closed, and
    ///     a request waiting on one, for its sink or for an answer, is told
    ///     it closed (a websocket close is given up after
    ///     [`crate::chia_peer::CLOSE_TIMEOUT`] on a peer that stopped
    ///     reading). Its socket goes with the last handle on it, at once
    ///     unless a request still holds one; nothing queued is dialled;
    ///   - no dial, name lookup or gossip request of the lane's is running:
    ///     each one out has been abandoned ([`Self::while_open`],
    ///     [`Self::dial_batch`]). A dial abandoned sends nothing more, neither
    ///     its Chia handshake nor its binding header request: its socket is
    ///     dropped, its reader, if it had one yet, stopped and waited for
    ///     first ([`PeerConn::connect_until`]). A name the system resolver was
    ///     already looking up may still be looked up there, its answer unread.
    ///
    /// A discovery under way asks nothing more, queues nothing it learnt,
    /// and the peer store is not written again. A dial still waiting for the
    /// lane's first certificate is not waited for, and does not leave once
    /// the certificate is there ([`Self::dial_batch`]). Every call gives the
    /// same promise: one made while another closes the lane, or after one
    /// was cancelled, returns only once the closes the first started have
    /// ended, since they run as tasks of their own that no caller holds, and
    /// are counted until they end ([`LaneState::closing`]), and once every
    /// reader is gone, counted the same way ([`Readers`]). It is for Chia
    /// turned off in the SpacePhone's Network settings while the node runs
    /// (chia_chain::close_lane); a start with Chia off builds the lane
    /// closed instead ([`Self::closed`]).
    pub async fn close(&self) {
        // The flag first: a request that has the pool next is refused there,
        // and the network work under way is abandoned.
        self.closed.send_replace(true);
        let mut closing = {
            let mut state = self.state.lock().await;
            state.candidates.clear();
            state.gossiped.clear();
            let held: Vec<Arc<PeerConn>> = state.conns.drain(..).collect();
            for peer in held {
                close_later(&mut state, peer);
            }
            state.closing.subscribe()
        };
        // Off the pool lock, which a dial batch holding its guard may still
        // need to take its connections in. Every dial batch, lookup and
        // gossip request under way holds the read side until it has ended,
        // and each ends at the close signal, a batch once the connections it
        // reached are closed: the write side is had once none is left. One
        // that starts later sees the flag.
        drop(self.in_flight.write().await);
        // Then every close off the lock, the pool's included, each bounded
        // (CLOSE_TIMEOUT): none is left once the count is back to zero, its
        // handle on the connection gone first ([`Closing`]).
        let _ = closing.wait_for(|under_way| *under_way == 0).await;
        // Last, every reader the lane started, whoever holds its connection,
        // a request or nobody (a dial batch dropped before it took its
        // connections in): each stopped at the flag by itself, or was
        // aborted with its connection, and goes at its next turn, its half of
        // the socket first ([`Readers`]). Neither the pool nor the in-flight
        // guard is held here, and a reader takes neither.
        self.readers.gone().await;
    }

    /// Seed addresses to try, each with its source (tests).
    #[cfg(test)]
    pub fn with_candidates(self, seeds: Vec<(SocketAddr, Source)>) -> Self {
        {
            let mut state = self.state.try_lock().expect("fresh lane");
            for (addr, source) in seeds {
                state.candidates.push_back(Candidate::new(canonical(addr), source));
            }
        }
        self
    }

    /// Let the pins, the cooling addresses and the failed gossip requests be
    /// tried again at once (tests).
    #[cfg(test)]
    pub async fn expire_pin_cooldown(&self) {
        let mut state = self.state.lock().await;
        state.pin_retry_after = None;
        state.cooling.clear();
        state.gossiped.retain(|_, asked| matches!(asked, Asked::Answered(_)));
    }

    /// Let every connection that answered a gossip request be asked again at
    /// once, when nothing queued is left to dial (tests).
    #[cfg(test)]
    pub async fn expire_gossip_wait(&self) {
        let mut state = self.state.lock().await;
        let now = Instant::now();
        for asked in state.gossiped.values_mut() {
            if matches!(asked, Asked::Answered(_)) {
                *asked = Asked::Answered(now);
            }
        }
    }

    /// Give a request `budget` to spend dialling instead of
    /// [`DISCOVERY_BUDGET`] (tests).
    #[cfg(test)]
    pub fn with_budget(mut self, budget: Duration) -> Self {
        self.budget = budget;
        self
    }

    /// Reuse a TLS configuration (tests share one certificate).
    #[cfg(test)]
    pub fn with_tls(self, tls: Arc<rustls::ClientConfig>) -> Self {
        let _ = self.tls.set(tls);
        self
    }

    /// One line for the startup log.
    pub fn describe(&self) -> String {
        if self.is_closed() {
            format!(
                "off. {}{}: no {} full node is asked, and the peer store is neither read nor written",
                crate::chia_strict::OFF_WORDS,
                self.off_why.map(|why| format!(" ({why})")).unwrap_or_default(),
                self.net.id
            )
        } else if self.pin_only && self.pins.is_empty() {
            format!(
                "no {} full node. SSF_CHIA_PIN_ONLY is set and SSF_CHIA_PEERS names none: nothing is asked, and the peer store is neither read nor written, until a pin is named",
                self.net.id
            )
        } else if self.pins.is_empty() {
            format!(
                "{} full nodes via {} and peer gossip; money paths need two agreeing peers",
                self.net.id,
                self.net.introducers.join(", ")
            )
        } else if self.pin_only {
            format!(
                "{} pinned full node(s) {} ONLY (SSF_CHIA_PIN_ONLY): their verdict is final alone, labelled trusted-node",
                self.net.id,
                self.pins.join(", ")
            )
        } else {
            format!(
                "{} pinned full node(s) {} plus one public peer; money paths need the pin and a public peer to agree",
                self.net.id,
                self.pins.join(", ")
            )
        }
    }

    /// The startup warnings for this lane's pins ([`pin_port_warnings`]):
    /// pin-only mode with no pin asks nobody, and that is said.
    pub fn pin_port_warnings(&self) -> Vec<String> {
        pin_port_warnings(&self.pins, self.pin_only, &self.net)
    }

    async fn tls(&self) -> Result<Arc<rustls::ClientConfig>, ChainError> {
        self.tls
            .get_or_try_init(|| async {
                tokio::task::spawn_blocking(crate::chia_peer::tls_client_config)
                    .await
                    .map_err(|e| anyhow!("tls setup task: {e}"))?
            })
            .await
            .cloned()
            .map_err(|e| ChainError::Unanswered(anyhow!("peer tls: {e:#}")))
    }

    /// How long `addr` is still left alone before it is dialled again, if at
    /// all (tests): up to [`RETRY_AFTER`] for a peer let go, up to
    /// [`RECONNECT_AFTER`] for one whose connection was dropped.
    #[cfg(test)]
    pub(crate) async fn cooling_for(&self, addr: SocketAddr) -> Option<Duration> {
        let state = self.state.lock().await;
        state.cooling.get(&canonical(addr)).map(|until| until.saturating_duration_since(Instant::now()))
    }

    /// Whether the peer store keeps `addr` as known-good (tests): what the
    /// lane writes to `chia_peers.json`, kept whether or not it has a path.
    #[cfg(test)]
    pub(crate) async fn stores(&self, addr: SocketAddr) -> bool {
        let state = self.state.lock().await;
        state.known.iter().any(|p| p.addr == canonical(addr).to_string())
    }

    /// Live connections right now (tests).
    #[cfg(test)]
    pub async fn live_count(&self) -> usize {
        let mut state = self.state.lock().await;
        self.reap(&mut state);
        state.conns.len()
    }

    /// The peers a `trust` verdict is taken from, dialling as needed. The pool
    /// lock is taken for choosing and bookkeeping only, never held across a
    /// dial, a lookup or a gossip request: a presence read with a live peer
    /// is answered while a money read is out looking for its second one.
    /// Discovery itself (pins, refill, dial) runs under [`Lane::discovery`],
    /// one requester at a time, so two requests short of a peer do not dial
    /// the same addresses twice; the second chooses from what the first
    /// brought in.
    ///
    /// ⛓️ A closed lane refuses here, before anything else (chia_strict.rs):
    /// every request reaches the network only through this, so no pin is
    /// resolved, no store read, no introducer asked and no peer dialled. The
    /// refusal is [`ChainError::Refused`], since no peer was asked: a fresh
    /// push refused so spent nothing, and a spend already parked stays parked
    /// (its lookups fail).
    ///
    /// 🕳️ Pin-only mode with no pin fails here too, right after
    /// ([`PIN_ONLY_NO_PIN_WORDS`]): as [`ChainError::Unanswered`], the answer
    /// a pin that cannot be reached gives.
    async fn peers_for(&self, trust: Trust) -> Result<Vec<Arc<PeerConn>>, ChainError> {
        self.refuse_if_closed()?;
        let pinned = !self.pins.is_empty();
        // 🕳️ Pin-only mode with no pin: nobody to ask. The operator asked
        // that no public full node be asked, so none is: the request fails
        // here, as it does while a pin cannot be reached, before the store
        // is read, an introducer asked or a peer dialled.
        if self.pin_only && !pinned {
            return Err(unanswered(PIN_ONLY_NO_PIN_WORDS.to_string()));
        }
        let started = Instant::now();
        let spent = || started.elapsed() >= self.budget;
        // One pass more than there are dial rounds: the peers the LAST round
        // reached are judged like any other before the request gives up.
        for round in 0..=MAX_ROUNDS {
            // Closed while this request was out discovering: no further round.
            self.refuse_if_closed()?;
            // Pins are dialled BEFORE any public peer is accepted, and again
            // whenever their cooldown has passed while one is missing. A live
            // pin does not stand in for a down one: the missing pin may be the
            // one whose network group the pair needs, and the carrier would
            // otherwise ride a public fallback for as long as that lives. A
            // carrier does not wait for a requester already out discovering
            // (that one dials the pins first too): it reads from the pool.
            if pinned && self.pins_due().await {
                match trust {
                    Trust::Agreed => {
                        let _discovering = self.discovery.lock().await;
                        if self.pins_due().await {
                            self.dial_pins().await;
                        }
                    }
                    Trust::Carrier => {
                        if let Ok(_discovering) = self.discovery.try_lock() {
                            if self.pins_due().await {
                                self.dial_pins().await;
                            }
                        }
                    }
                }
            }
            if let Some(set) = self.choose_now(trust).await? {
                return Ok(set);
            }
            if self.pin_only || round == MAX_ROUNDS || spent() {
                // Nothing public is ever dialled in pin-only mode; otherwise
                // the dial rounds are spent, or the time a request may spend
                // on them ([`DISCOVERY_BUDGET`]).
                break;
            }
            let _discovering = self.discovery.lock().await;
            // The pool may have changed while this request waited its turn: a
            // choice from it spares the dial.
            if let Some(set) = self.choose_now(trust).await? {
                return Ok(set);
            }
            // The wait for the turn counts against the request's time, and
            // so does the refill below (a name lookup, a gossip answer that
            // is slow to come): out of time after either, no dial is started.
            if spent() {
                break;
            }
            self.refill(trust).await;
            if spent() {
                // What the refill changed without a dial is still chosen
                // from: the next pass chooses, and stops there if it cannot.
                continue;
            }
            // A refill can change the pool without a dial (a connected stored
            // peer the introducer named is fresh now), so the round is spent
            // only when there was nothing to dial AND nothing new to choose.
            if !self.dial().await {
                let state = self.state.lock().await;
                if self.choose(&state, trust, &[]).is_none() {
                    break;
                }
            }
        }
        let state = self.state.lock().await;
        self.refuse_if_closed()?;
        let connected = state.conns.len();
        // Nobody to ask, and the last full node reached said why: a game too
        // old for its network, or a computer whose clock is wrong, is told
        // so instead of hearing that nobody is there.
        if let Some(unfit) = state.unfit.filter(|_| connected == 0) {
            return Err(unanswered(format!("no full-node peer can be read; the last one reached was refused because {unfit}")));
        }
        Err(unanswered(match (trust, state.out_of_step.as_deref()) {
            (Trust::Carrier, _) => "no full-node peer reachable".to_string(),
            (Trust::Agreed, Some(why)) => format!("no two full-node peers in step: {why}"),
            (Trust::Agreed, None) => format!(
                "fewer than two agreeing full-node peers reachable ({connected} connected; two are needed, from distinct sources and networks, one of them a pin or the introducer)"
            ),
        }))
    }

    /// Are the pins due a dial: fewer live than they can give, and their
    /// retry cooldown passed?
    async fn pins_due(&self) -> bool {
        let state = self.state.lock().await;
        self.pins_short(&state) && state.pin_retry_after.is_none_or(|at| Instant::now() >= at)
    }

    /// [`ChainError::Refused`] with [`crate::chia_strict::OFF_WORDS`] while
    /// the lane is closed.
    fn refuse_if_closed(&self) -> Result<(), ChainError> {
        if self.is_closed() {
            Err(ChainError::Refused(crate::chia_strict::OFF_WORDS.to_string()))
        } else {
            Ok(())
        }
    }

    /// Run `work`, network work the lane starts (a name lookup, a gossip
    /// request), unless the lane closes first: `None` when it is closed
    /// already or closes meanwhile, `work` then dropped where it stands. The
    /// read side of [`Lane::in_flight`] is held throughout and the flag read
    /// under it, so [`Self::close`] either waits for this or this sees the
    /// flag. Never called under another guard of it, nor from a dial batch,
    /// which holds one of its own ([`Self::dial_batch`]).
    async fn while_open<F: Future>(&self, work: F) -> Option<F::Output> {
        let _running = self.in_flight.read().await;
        tokio::select! {
            biased;
            () = self.closing() => None,
            out = work => Some(out),
        }
    }

    /// Ready once the lane is closed: at once on a lane closed already.
    fn closing(&self) -> impl Future<Output = ()> + Send + '_ {
        let mut closed = self.closed.subscribe();
        async move {
            let _ = closed.wait_for(|closed| *closed).await;
        }
    }

    /// A choice from the pool as it stands: dead connections reaped,
    /// outliers let go before an agreed verdict, then [`Self::choose_in_step`].
    /// `Err` when every pin is down on a money path (§14 (1): a pin that does
    /// not answer makes money paths non-final; it is never quietly replaced
    /// by public peers), or when the pins stand out of step, or the lane is
    /// closed.
    async fn choose_now(&self, trust: Trust) -> Result<Option<Vec<Arc<PeerConn>>>, ChainError> {
        let mut guard = self.state.lock().await;
        // Closed while this waited for the pool: close() sets the flag before
        // it queues for the pool, so a request queued ahead of it has the
        // pool first, and is refused here before it takes a connection.
        self.refuse_if_closed()?;
        let state = &mut *guard;
        self.reap(state);
        if trust == Trust::Agreed {
            self.let_outliers_go(state);
        }
        if let Some(set) = self.choose_in_step(state, trust)? {
            return Ok(Some(set));
        }
        if !self.pins.is_empty() && trust == Trust::Agreed && !state.conns.iter().any(|c| c.source() == Source::Pin) {
            // A pin that was reached and could not be read said why.
            let why = match state.pin_unfit {
                Some(unfit) => format!("cannot be read, the last one reached was refused because {unfit}"),
                None => "are unreachable".to_string(),
            };
            return Err(unanswered(format!(
                "the pinned full node(s) {} {why}; money paths stay non-final until one answers",
                self.pins.join(", ")
            )));
        }
        Ok(None)
    }

    /// Before an agreed verdict, a public peer out of step with the pool is
    /// let go ([`outlier`]). One whose announced peak stands more than
    /// [`MAX_PEAK_LAG`] blocks below a height two OTHER peers in distinct
    /// network groups both reach lags: its answers describe an older chain
    /// state, so a match between it and a current peer would not mean what
    /// an agreement should. One that far above a height two such peers
    /// agree on, in step with each other, with no peer in another group
    /// anywhere near its own height, stands alone ahead of everything two
    /// independent peers agree on (an inflated announcement, or one node
    /// ahead of a lagging pair; let go and dialled again after
    /// [`RETRY_AFTER`], it is back either way). Two peers that both stand
    /// below it but far from each other agree on nothing: they are two
    /// nodes still catching up, and the lower of them is the one that goes,
    /// as lagging. Nothing is let go on one peer's word, and two peers
    /// in one network group (one host on two ports, say) corroborate nothing
    /// between them, so a pool of two, or of one group against one peer,
    /// lets nobody go here: a gap inside the chosen pair is then non-final
    /// ([`pair_in_step`]) and discovery goes on for a peer that can break the
    /// tie. Pins stay; a lagging pin makes the verdict non-final there and in
    /// [`Lane::peak`]. Heights are compared by saturating arithmetic: an
    /// announcement is an untrusted `u32` and may sit at the top of the
    /// range (#271 review, round 21).
    fn let_outliers_go(&self, state: &mut LaneState) {
        let announced: Vec<(SocketAddr, Group, u32)> =
            state.conns.iter().filter_map(|c| c.peak_now().map(|p| (c.addr(), c.group(), p.height))).collect();
        let outliers: Vec<(Arc<PeerConn>, String)> = state
            .conns
            .iter()
            .filter(|c| c.source() != Source::Pin)
            .filter_map(|c| outlier(&announced, c.addr(), c.group(), c.peak_now()?.height).map(|why| (c.clone(), why)))
            .collect();
        for (peer, why) in outliers {
            self.let_go(state, &peer, RETRY_AFTER, &why);
        }
    }

    /// Does every live pin lag the pool: stand more than [`MAX_PEAK_LAG`]
    /// blocks below a height two OTHER peers in distinct network groups both
    /// reach ([`corroborated`])? Such a pin makes money paths non-final until
    /// it catches up (§14 (1)), and no peer dialled meanwhile could pair with
    /// it: one at its height would lag the pool the same and be let go
    /// ([`Self::let_outliers_go`]), so [`Self::dial`] lets nobody go to make
    /// room for one. `false` without a live pin, or with one whose peak is
    /// not known yet.
    fn pins_lag(&self, state: &LaneState) -> bool {
        let announced: Vec<(SocketAddr, Group, u32)> =
            state.conns.iter().filter_map(|c| c.peak_now().map(|p| (c.addr(), c.group(), p.height))).collect();
        let mut pins = state.conns.iter().filter(|c| c.source() == Source::Pin).peekable();
        pins.peek().is_some()
            && pins.all(|pin| {
                let others: Vec<(SocketAddr, Group, u32)> = announced.iter().copied().filter(|(a, _, _)| *a != pin.addr()).collect();
                pin.peak_now().zip(corroborated(&others)).is_some_and(|(p, reference)| reference.saturating_sub(p.height) > MAX_PEAK_LAG)
            })
    }

    /// [`Self::choose`], and for an agreed verdict a pair in step
    /// ([`pair_in_step`]). The pairs the pool offers are gone through twice:
    /// first setting aside the lower peer of each pair out of step (the
    /// common case, one peer behind), then the higher, since an inflated
    /// announcement first in line would otherwise hide every pair without it;
    /// a pin out of step is set aside like any other, so another pin gets its
    /// turn with the public peer, or the pin its turn with another public
    /// peer. Nobody is let go here: which of two peers is wrong, one peer's
    /// word cannot tell ([`Self::let_outliers_go`] lets a peer go on two
    /// independent peers' word). `Ok(None)`: no pair in step; when there were
    /// pairs at all, the first gap is noted in [`LaneState::out_of_step`] for
    /// the request's final error, and discovery goes on for a peer to break
    /// the tie (a lagging pin stays non-final throughout: §14 (1)).
    fn choose_in_step(&self, state: &mut LaneState, trust: Trust) -> Result<Option<Vec<Arc<PeerConn>>>, ChainError> {
        if trust == Trust::Carrier {
            return Ok(self.choose(state, trust, &[]));
        }
        let mut first_gap: Option<String> = None;
        for pass in 0..2 {
            let mut set_aside: Vec<SocketAddr> = Vec::new();
            while let Some(set) = self.choose(state, trust, &set_aside) {
                match pair_in_step(&set) {
                    Ok(()) => {
                        state.out_of_step = None;
                        return Ok(Some(set));
                    }
                    Err(gap) => {
                        first_gap.get_or_insert_with(|| gap.describe());
                        set_aside.push(if pass == 0 { gap.low.addr() } else { gap.high.addr() });
                    }
                }
            }
        }
        state.out_of_step = first_gap;
        Ok(None)
    }

    /// Take a public connection out of the pool: logged with `why`, cooling
    /// for `after`, back in the queue for a later dial, closed off the lock.
    fn let_go(&self, state: &mut LaneState, peer: &Arc<PeerConn>, after: Duration, why: &str) {
        if !unpool(state, peer) {
            close_later(state, peer.clone());
            return;
        }
        eprintln!("⛓️ chain peers: {} ({}) let go: {why}", peer.addr(), peer.source().label());
        requeue(state, peer, after);
        close_later(state, peer.clone());
    }

    /// Connections that died on their own (the peer closed, the reader
    /// failed, a write failed) leave the pool and return to the queue, to be
    /// dialled again after [`RECONNECT_AFTER`]. Each is closed too: one whose
    /// write failed still has its reader.
    fn reap(&self, state: &mut LaneState) {
        let now = Instant::now();
        state.cooling.retain(|_, until| now < *until);
        let (alive, dead): (Vec<Arc<PeerConn>>, Vec<Arc<PeerConn>>) = state.conns.drain(..).partition(|c| c.alive());
        state.conns = alive;
        for peer in dead {
            state.gossiped.remove(&peer.addr());
            requeue(state, &peer, RECONNECT_AFTER);
            close_later(state, peer);
        }
    }

    /// The connections a `trust` verdict would be taken from, the addresses
    /// in `excluding` left out of the choice (a pin out of step, kept
    /// connected but not chosen: [`Self::choose_in_step`]).
    fn choose(&self, state: &LaneState, trust: Trust, excluding: &[SocketAddr]) -> Option<Vec<Arc<PeerConn>>> {
        let conns: Vec<&Arc<PeerConn>> = state.conns.iter().filter(|c| !excluding.contains(&c.addr())).collect();
        match trust {
            Trust::Carrier => {
                let pin = conns.iter().find(|c| c.source() == Source::Pin);
                pin.or_else(|| conns.first()).map(|c| vec![(*c).clone()])
            }
            Trust::Agreed => {
                let facts: Vec<(Sources, Group)> = conns.iter().map(|c| (c.sources(), c.group())).collect();
                let picked = pick_agreed(&facts, !self.pins.is_empty(), self.pin_only)?;
                Some(picked.into_iter().map(|i| conns[i].clone()).collect())
            }
        }
    }

    /// Are fewer pin connections live than the pins can give? So before the
    /// first dial, and while a pin does not resolve.
    fn pins_short(&self, state: &LaneState) -> bool {
        let up = state.conns.iter().filter(|c| c.source() == Source::Pin).count();
        state.pin_target.is_none_or(|target| up < target)
    }

    /// Resolve and dial every pin not connected, up to the pins' share of the
    /// pool. A pin outranks any public connection for a slot (the public
    /// connections that make room go back in the queue, so a pin dial that
    /// fails costs the lane no peer); a pin that fails
    /// is left alone for [`PIN_RETRY_AFTER`] (its owner may be restarting it)
    /// and tried again, whether or not another pin is up. The pool is locked
    /// for the bookkeeping between the network waits (resolving, dialling),
    /// never across one.
    async fn dial_pins(&self) {
        if self.is_closed() {
            return;
        }
        // Outside pin-only mode one place is kept for the public peer the
        // agreement needs, however many addresses the pins resolve to.
        let pin_cap = if self.pin_only { MAX_CONNS } else { MAX_CONNS - 1 };
        let mut named: Vec<Vec<SocketAddr>> = Vec::with_capacity(self.pins.len());
        for pin in &self.pins {
            // Closed while the pins resolve: no further name is looked up,
            // and the lookup out is abandoned.
            let Some(addrs) = self.while_open(resolve_pin(pin, self.net.port)).await else { return };
            named.push(addrs);
        }
        let mut targets: VecDeque<Candidate> = {
            let mut guard = self.state.lock().await;
            let state = &mut *guard;
            let now = Instant::now();
            let mut pins_up = state.conns.iter().filter(|c| c.source() == Source::Pin).count();
            let mut resolved: HashSet<SocketAddr> = HashSet::new();
            let mut unresolved = 0;
            let mut targets = Vec::new();
            for (pin, addrs) in self.pins.iter().zip(named) {
                if addrs.is_empty() {
                    unresolved += 1;
                }
                for addr in addrs {
                    if !resolved.insert(addr) {
                        // Two pins naming one node (a host and its address, say).
                        continue;
                    }
                    if let Some(conn) = state.conns.iter().find(|c| c.addr() == addr) {
                        // Reached through public discovery while the pin did not
                        // resolve: the operator's node all the same, so it counts
                        // as the pin from here on, within the pins' share.
                        if pins_up < pin_cap && conn.promote(Source::Pin) {
                            pins_up += 1;
                            eprintln!("⛓️ chain peers: {addr} now counts as a pin: {pin} resolves to it");
                        }
                        continue;
                    }
                    if !state.cooling.get(&addr).is_some_and(|until| now < *until) {
                        targets.push(Candidate::new(addr, Source::Pin));
                    }
                }
            }
            // What the pins can give; a pin that did not resolve keeps them short.
            state.pin_target = (unresolved == 0).then_some(pin_cap.min(resolved.len()));
            if targets.is_empty() {
                state.pin_retry_after = self.pins_short(state).then(|| now + PIN_RETRY_AFTER);
                return;
            }
            targets.into()
        };
        // The cap is on LIVE pin connections, not on the addresses tried: a
        // batch that fails is followed by the next, so a reachable address
        // listed behind unreachable ones is still reached in this call.
        loop {
            if self.is_closed() {
                return;
            }
            let batch: Vec<Candidate> = {
                let mut guard = self.state.lock().await;
                let state = &mut *guard;
                let pins_up = state.conns.iter().filter(|c| c.source() == Source::Pin).count();
                let want = pin_cap.saturating_sub(pins_up).min(targets.len());
                if want == 0 {
                    break;
                }
                let batch: Vec<Candidate> = targets.drain(..want).collect();
                while state.conns.len() + batch.len() > MAX_CONNS {
                    // The newest public connection makes room and goes back in
                    // the queue, cooling briefly: a pin dial that then fails has
                    // not cost the lane a peer the pair may still need.
                    let Some(peer) = state.conns.iter().rev().find(|c| c.source() != Source::Pin).cloned() else { break };
                    self.let_go(state, &peer, RECONNECT_AFTER, "making room for a pin");
                }
                batch
            };
            self.dial_batch(batch, PIN_RETRY_AFTER).await;
        }
        // Still short (an address failed, or a pin did not resolve): the next
        // try waits for the cooldown, a live pin or not.
        let mut guard = self.state.lock().await;
        let state = &mut *guard;
        state.pin_retry_after = self.pins_short(state).then(|| Instant::now() + PIN_RETRY_AFTER);
    }

    /// Top up the candidate queue: the store once; the introducer only when
    /// the quieter sources fall short (nothing stored or gossiped left to
    /// dial, or a money request without a pin that has no fresh peer yet,
    /// which the store and gossip can never supply) and it is due (its last
    /// answer used up and [`INTRODUCE_EVERY`] passed, or [`INTRODUCE_RETRY`]
    /// after an answer that named nobody, or [`INTRODUCE_WANTING`] for that
    /// money request while no fresh peer is connected); and gossip from every connection
    /// not yet asked, from one whose request failed once [`GOSSIP_RETRY`] has
    /// passed, and from one that answered once nothing queued is left to dial
    /// and [`GOSSIP_AGAIN`] has passed ([`gossip_take`] says what an answer
    /// adds). The interval holds across requests and dial rounds
    /// alike: while the introducer cools down, the queued, stored and
    /// gossiped candidates are what there is to try. The lookup and the
    /// gossip requests run with the pool unlocked; what they bring is merged
    /// in afterwards.
    async fn refill(&self, trust: Trust) {
        if self.is_closed() {
            return;
        }
        let (introduce, unasked) = {
            let mut guard = self.state.lock().await;
            let state = &mut *guard;
            // Closed while this waited for the pool: the store is not read and
            // the emptied queue stays empty.
            if self.is_closed() {
                return;
            }
            if !state.store_loaded {
                state.store_loaded = true;
                state.known = self.store_path.as_deref().map(load_store).unwrap_or_default();
                let stored: Vec<Candidate> = state
                    .known
                    .iter()
                    .filter_map(|p| p.addr.parse::<SocketAddr>().ok())
                    .map(|addr| Candidate::new(addr, Source::Store))
                    .collect();
                push_candidates(state, stored);
            }
            let now = Instant::now();
            // "Ready" is a queued candidate the next dial could actually try: not
            // cooling, not connected, and one the pool has a place for (under its
            // source's cap or by rotation; in a full pool holding no pair in
            // step, one whose swap would pair by source and group). A queue
            // the full pool holds no pair for (every peer and candidate in one
            // network group, say) is no reason to leave the introducer unasked
            // once it is due.
            let connected: HashSet<SocketAddr> = state.conns.iter().map(|c| c.addr()).collect();
            let pooled: Vec<(Sources, Group, bool)> =
                state.conns.iter().map(|c| (c.sources(), c.group(), state.gossiped.contains_key(&c.addr()))).collect();
            let pinned = !self.pins.is_empty();
            let paired = matches!(self.choose_in_step(state, Trust::Agreed), Ok(Some(_)));
            let ready = state.candidates.iter().any(|c| {
                !connected.contains(&c.addr)
                    && !state.cooling.get(&c.addr).is_some_and(|until| now < *until)
                    && tryable(&pooled, (c.sources, group_of(c.addr)), paired, pinned, self.pin_only)
            });
            let need_fresh = trust == Trust::Agreed && self.pins.is_empty() && !state.conns.iter().any(|c| c.source().is_fresh());
            // No veto for introducer candidates still queued: those are cooling
            // after failed dials, and only the deadline and the need decide.
            // Due at its interval, or sooner for a request that needs a fresh
            // peer and has none connected: nothing queued, stored or gossiped
            // can supply that one, however much of it there is to try.
            let due = state.introduce_after.is_none_or(|at| now >= at) || (need_fresh && state.introduce_sooner.is_some_and(|at| now >= at));
            let introduce = !self.net.introducers.is_empty() && due && (need_fresh || !ready);
            // A connection is asked for gossip when it never was; again once
            // a failed request's wait has passed; and again after an answer,
            // once nothing queued is left to dial and [`GOSSIP_AGAIN`] has
            // passed. A full node answers each request with a new random
            // sample of its address book, and on a thin network the first
            // sample seldom names a peer that takes a connection: asked once
            // and never again, the lane had tried its 32 addresses and then
            // stood a peer short for good (live check, 2026-11-10).
            let unasked: Vec<Arc<PeerConn>> = state
                .conns
                .iter()
                .filter(|c| match state.gossiped.get(&c.addr()) {
                    None => true,
                    Some(Asked::Failed(at)) => now >= *at,
                    Some(Asked::Answered(at)) => !ready && now >= *at,
                })
                .cloned()
                .collect();
            // Marked asked before the requests leave, so no other requester
            // asks the same peers meanwhile.
            for conn in &unasked {
                state.gossiped.insert(conn.addr(), Asked::Answered(now + GOSSIP_AGAIN));
            }
            (introduce, unasked)
        };
        let found = if introduce {
            let mut found = Vec::new();
            for name in &self.net.introducers {
                // Closed meanwhile: no further introducer, and no peer, is
                // asked, and the lookup out is abandoned.
                let lookup = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::lookup_host(format!("{name}:{}", self.net.port)));
                let Some(looked_up) = self.while_open(lookup).await else { return };
                match looked_up {
                    Ok(Ok(addrs)) => found.extend(addrs),
                    Ok(Err(e)) => eprintln!("⛓️ chain peers: introducer {name}: {e}"),
                    Err(_) => eprintln!("⛓️ chain peers: introducer {name}: lookup timed out"),
                }
            }
            found.shuffle(&mut rand::thread_rng());
            found.truncate(ADDRS_PER_ANSWER);
            Some(found)
        } else {
            None
        };
        let mut gossip: Vec<(Arc<PeerConn>, Option<Vec<(SocketAddr, u64)>>)> = Vec::with_capacity(unasked.len());
        for conn in unasked {
            // Closed meanwhile: no further peer is asked, and the request out
            // is abandoned.
            let Some(answered) = self.while_open(conn.request::<RespondPeers, _>(RequestPeers::new())).await else { return };
            let answer = match answered {
                // Each address with the time the peer says it last saw it;
                // which of them are taken is chosen with the pool in hand,
                // below ([`gossip_take`]).
                Ok(answer) => Some(
                    answer
                        .peer_list
                        .iter()
                        .take(GOSSIP_READ)
                        .filter_map(|p| p.host.parse::<IpAddr>().ok().map(|ip| (canonical(SocketAddr::new(ip, p.port)), p.timestamp)))
                        .filter(|(a, _)| !a.ip().is_unspecified() && a.port() != 0)
                        .collect(),
                ),
                Err(e) => {
                    eprintln!("⛓️ chain peers: {} gossip: {e:#} (asked again in {} s)", conn.addr(), GOSSIP_RETRY.as_secs());
                    None
                }
            };
            gossip.push((conn, answer));
        }
        let mut guard = self.state.lock().await;
        let state = &mut *guard;
        // Closed while the answers came in: nothing they name is queued, and
        // the introducer's next turn is left as it was.
        if self.is_closed() {
            return;
        }
        if let Some(found) = found {
            let n = found.len();
            let now = Instant::now();
            state.introduce_after = Some(now + if n == 0 { INTRODUCE_RETRY } else { INTRODUCE_EVERY });
            state.introduce_sooner = (n > 0).then(|| now + INTRODUCE_WANTING);
            push_candidates(state, found.into_iter().map(|addr| Candidate::new(addr, Source::Introducer)).collect());
            eprintln!("⛓️ chain peers: the introducer named {n} full nodes");
        }
        for (conn, answer) in gossip {
            match answer {
                Some(named) => {
                    let n = named.len();
                    let held: HashSet<SocketAddr> = state.conns.iter().map(|c| c.addr()).chain(state.candidates.iter().map(|c| c.addr)).collect();
                    let dialable: Vec<(SocketAddr, u64)> = named.into_iter().filter(|(addr, _)| admitted(state, *addr)).collect();
                    let (known, taken) = gossip_take(dialable, &held, unix_now(), &mut rand::thread_rng());
                    eprintln!("⛓️ chain peers: {} gossiped {n} full nodes: {} taken to try, {} known already", conn.addr(), taken.len(), known.len());
                    push_candidates(state, known.into_iter().chain(taken).map(|addr| Candidate::new(addr, Source::Gossip)).collect());
                }
                None => {
                    state.gossiped.insert(conn.addr(), Asked::Failed(Instant::now() + GOSSIP_RETRY));
                }
            }
        }
    }

    /// Dial the next few candidates, sources not yet connected first (fresh
    /// ones ahead), no source past [`PER_SOURCE_CAP`]. A full pool holding no
    /// pair in step ([`Self::choose_in_step`]) first lets one public
    /// connection the pair can spare go when a candidate whose source and
    /// group would pair is waiting ([`replaceable`]), so a peer can be
    /// dialled to break the tie, unless every pin lags the pool
    /// ([`Self::pins_lag`]); a pool with room holding none, whose only
    /// dialable candidates are introducer peers the cap keeps out, lets one
    /// connected introducer peer go for the first of them
    /// ([`Self::rotation`]). `false` when there was nothing to dial.
    /// The batch is chosen under the pool lock, then dialled with it released
    /// and taken in under it again ([`Self::dial_batch`]).
    async fn dial(&self) -> bool {
        if self.is_closed() {
            return false;
        }
        let batch: Vec<Candidate> = {
            let mut guard = self.state.lock().await;
            let state = &mut *guard;
            let connected: HashSet<SocketAddr> = state.conns.iter().map(|c| c.addr()).collect();
            let now = Instant::now();
            let mut ready: Vec<Candidate> = Vec::new();
            let mut later: VecDeque<Candidate> = VecDeque::new();
            for cand in state.candidates.drain(..) {
                if connected.contains(&cand.addr) {
                    continue;
                }
                if state.cooling.get(&cand.addr).is_some_and(|until| now < *until) {
                    later.push_back(cand);
                } else {
                    ready.push(cand);
                }
            }
            let have: HashSet<Source> = state.conns.iter().map(|c| c.source()).collect();
            let groups: HashSet<Group> = state.conns.iter().map(|c| c.group()).collect();
            // Does the pool hold a pair in step? Holding none is what a swap
            // or a rotation below is for. By source and group alone, a pool
            // whose every pair stood out of step counted as paired, and a
            // queued peer that could have broken the tie waited for good
            // (#271 review, round 22).
            let paired = matches!(self.choose_in_step(state, Trust::Agreed), Ok(Some(_)));
            let mut first: Option<Candidate> = None;
            if state.conns.len() >= MAX_CONNS {
                // A full pool holding no pair in step makes room for the first
                // candidate that could complete one, by source AND network group
                // (its height is known once it is reached), letting go a
                // connection the pair can spare (a redundant one first, never a
                // pin), which waits in the queue; that candidate is dialled
                // first. Not while every pin lags the pool: no peer dialled
                // could pair with such a pin (one at its height would lag the
                // pool the same), and money paths are non-final until it
                // catches up (§14 (1)).
                let facts: Vec<(Sources, Group)> = state.conns.iter().map(|c| (c.sources(), c.group())).collect();
                let pinned = !self.pins.is_empty();
                let swap = if !paired && !self.pins_lag(state) {
                    ready.iter().enumerate().find_map(|(ci, c)| {
                        replaceable(&facts, (c.sources, group_of(c.addr)), pinned, self.pin_only).map(|i| (ci, i))
                    })
                } else {
                    None
                };
                match swap {
                    Some((ci, i)) => {
                        let peer = state.conns[i].clone();
                        let why = match state.out_of_step.as_deref() {
                            Some(gap) => format!("making room for a peer that can say which side of a gap is right ({gap})"),
                            None => "making room for a peer that completes a pair".to_string(),
                        };
                        self.let_go(state, &peer, RETRY_AFTER, &why);
                        // Queued again by `let_go`, cooling: it waits with the others.
                        later.extend(state.candidates.drain(..));
                        first = Some(ready.remove(ci));
                    }
                    None => {
                        state.candidates = ready.into_iter().chain(later).collect();
                        return false;
                    }
                }
            }
            // Among equals, an address never dialled goes before one that
            // failed before: on a thin network nearly every gossiped address
            // fails, and their second and third tries would otherwise stand
            // ahead of every address gossip named since.
            ready.sort_by_key(|c| (have.contains(&c.source()), groups.contains(&group_of(c.addr)), !c.source().is_fresh(), c.failures));
            if first.is_none() {
                if let Some(i) = self.rotation(state, paired, &ready) {
                    let peer = state.conns[i].clone();
                    self.let_go(state, &peer, RETRY_AFTER, "making room for a waiting introducer peer and its gossip");
                    // Queued again by `let_go`, cooling: it waits with the others.
                    later.extend(state.candidates.drain(..));
                }
            }
            if let Some(cand) = first {
                ready.insert(0, cand);
            }
            let mut per_source: HashMap<Source, usize> = HashMap::new();
            for c in &state.conns {
                *per_source.entry(c.source()).or_default() += 1;
            }
            let room = MAX_CONNS - state.conns.len();
            let mut batch: Vec<Candidate> = Vec::new();
            let mut rest: Vec<Candidate> = Vec::new();
            for cand in ready {
                let held = per_source.entry(cand.source()).or_default();
                if batch.len() < PARALLEL_DIALS.min(room) && *held < PER_SOURCE_CAP {
                    *held += 1;
                    batch.push(cand);
                } else {
                    rest.push(cand);
                }
            }
            state.candidates = rest.into_iter().chain(later).collect();
            if batch.is_empty() {
                return false;
            }
            batch
        };
        self.dial_batch(batch, RETRY_AFTER).await;
        true
    }

    /// Dial a batch and take it in ([`Self::admit`]): one piece of network
    /// work from its first dial to the end of its admission, under ONE read
    /// guard of [`Lane::in_flight`], so [`Self::close`] returns only once
    /// every connection the batch reached is in the pool (which close()
    /// empties and closes) or closed here and waited for, unless the batch
    /// is dropped first (below). Every dial the lane makes goes through here
    /// (pins, [`Self::dial_pins`]; the queue, [`Self::dial`]); a closed lane
    /// makes none. The guard is taken with neither the pool locked nor
    /// another guard held, and nothing under it takes another: no lookup or
    /// gossip request runs inside a batch, and no batch inside one. close()
    /// lets the pool go before it waits for the write side, so a batch
    /// holding its guard can still take the pool.
    ///
    /// A batch dropped before it ends (its caller gave up on it while it
    /// waited for its dials, for the pool or for its closes) lets the guard
    /// go with it, and drops every connection it held, never taken in.
    /// Nothing here waits for those: the lane counts each reader from just
    /// before it starts until its half of the socket is gone ([`Readers`]),
    /// the reader of each dropped connection is aborted with it, and
    /// close() waits for that count, so a dropped batch leaves no reader
    /// past close() either.
    ///
    /// The lane's first certificate is waited for before the guard, so a
    /// dial still waiting for it is not waited for by close(), and the flag
    /// is read under the guard, so such a dial does not leave once the
    /// certificate is there: close() either waits for this batch or this
    /// sees the flag.
    async fn dial_batch(&self, batch: Vec<Candidate>, cool_for: Duration) {
        if batch.is_empty() || self.is_closed() {
            return;
        }
        let tls = match self.tls().await {
            Ok(tls) => tls,
            Err(e) => {
                eprintln!("⛓️ chain peers: {e}");
                return;
            }
        };
        let running = self.in_flight.read().await;
        if self.is_closed() {
            return;
        }
        let reached = self.connect_all(tls, batch).await;
        let unpooled = {
            let mut state = self.state.lock().await;
            self.admit(&mut state, reached, cool_for)
        };
        // Off the pool lock, each bounded (CLOSE_TIMEOUT); the last handles
        // on them go before the guard does.
        join_all(unpooled.iter().map(|peer| peer.close())).await;
        drop(unpooled);
        drop(running);
    }

    /// The dials of a batch, in parallel with the pool unlocked: each
    /// candidate with its connection, or why it failed. Only
    /// [`Self::dial_batch`] calls this, under its guard, so no dial takes a
    /// guard of its own: each is raced against the close signal alone, and
    /// starts its reader in the lane's count ([`Readers`]). A
    /// dial out when the lane closes is abandoned wherever it stands (TCP,
    /// TLS, the websocket upgrade, the Chia handshake or the binding header
    /// request), nothing of it left once its outcome is in
    /// ([`PeerConn::connect_until`]), its outcome the off reason
    /// ([`crate::chia_strict::OFF_WORDS`]).
    async fn connect_all(&self, tls: Arc<rustls::ClientConfig>, batch: Vec<Candidate>) -> Vec<(Candidate, anyhow::Result<Arc<PeerConn>>)> {
        let dials = batch.into_iter().map(|cand| {
            let tls = tls.clone();
            async move {
                let result = PeerConn::connect_until(cand.addr, cand.sources, &self.net, tls, self.closing(), Some(&self.readers))
                    .await
                    .unwrap_or_else(|| Err(anyhow::Error::msg(crate::chia_strict::OFF_WORDS)));
                #[cfg(test)]
                self.dialled.send_modify(|dialled| {
                    dialled.push((cand.addr, result.as_ref().map(Arc::downgrade).map_err(|e| format!("{e:#}"))));
                });
                (cand, result)
            }
        });
        join_all(dials).await
    }

    /// Take a batch's outcome into the pool: one connection per address, one
    /// per NODE (plan §14 (2): the same certificate under another address is
    /// the same full node reached again, whatever network group that address
    /// is in, so it could not stand for the second peer of an agreed pair; a
    /// pin reached again under a public alias keeps the pin's connection, the
    /// alias making room for it, and any other newcomer is the alias and is
    /// set aside like a failed dial, the sources that named it lent to the
    /// connection kept), and none past [`MAX_CONNS`] (the pool
    /// may have filled meanwhile); a failed address cools for `cool_for`,
    /// leaves the store and, unless it is a pin or has failed too often, waits
    /// in the queue for another try ([`Self::aside`]). What it lets go of an
    /// open lane is closed off the lock ([`close_later`]). A lane closed
    /// while the batch was out keeps none of it: every connection the batch
    /// reached is handed back, for [`Self::dial_batch`] to close and wait for
    /// before its guard goes.
    #[must_use]
    fn admit(&self, state: &mut LaneState, reached: Vec<(Candidate, anyhow::Result<Arc<PeerConn>>)>, cool_for: Duration) -> Vec<Arc<PeerConn>> {
        if self.is_closed() {
            return reached.into_iter().filter_map(|(_, result)| result.ok()).collect();
        }
        let now = Instant::now();
        for (cand, result) in reached {
            match result {
                Ok(conn) => {
                    if state.conns.iter().any(|c| c.addr() == cand.addr) {
                        // One connection per address, whoever dialled it twice;
                        // the sources that named this dial hold for the one kept.
                        push_candidates(state, cand.sources.iter().map(|s| Candidate::new(cand.addr, s)).collect());
                        close_later(state, conn);
                        continue;
                    }
                    if let Some(twin) = state.conns.iter().find(|c| c.identity() == conn.identity()).cloned() {
                        if cand.source() == Source::Pin && twin.source() != Source::Pin {
                            eprintln!(
                                "⛓️ chain peers: {} ({}) is the pinned node {} under another address: the pin takes its place",
                                twin.addr(),
                                twin.source().label(),
                                cand.addr
                            );
                            if unpool(state, &twin) {
                                close_later(state, twin.clone());
                            }
                            self.aside(state, Candidate { addr: twin.addr(), sources: twin.sources(), failures: 0 }, now + cool_for);
                        } else {
                            eprintln!(
                                "⛓️ chain peers: {} ({}) is {} ({}) under another address: one node, one connection",
                                cand.addr,
                                cand.source().label(),
                                twin.addr(),
                                twin.source().label()
                            );
                            // What named the alias named the node: the connection
                            // kept stands for those sources too, promoted or named
                            // by them as `push_candidates` does for a connected
                            // address the introducer names. A warm start whose
                            // stored IPv4 peers the introducer answers under IPv6
                            // would otherwise hold a pool with no fresh source, and
                            // no pair, for as long as the introducer stays unasked
                            // (#271 review, round 23).
                            push_candidates(state, cand.sources.iter().map(|s| Candidate::new(twin.addr(), s)).collect());
                            close_later(state, conn);
                            self.aside(state, cand, now + cool_for);
                            continue;
                        }
                    }
                    state.unfit = None;
                    if cand.source() == Source::Pin {
                        state.pin_unfit = None;
                    }
                    if state.conns.len() < MAX_CONNS {
                        eprintln!("⛓️ chain peers: {} ({}) connected", cand.addr, cand.source().label());
                        state.conns.push(conn);
                    } else {
                        close_later(state, conn);
                    }
                }
                Err(e) => {
                    eprintln!("⛓️ chain peers: {} ({}): {e:#}", cand.addr, cand.source().label());
                    if let Some(unfit) = e.downcast_ref::<Unfit>() {
                        state.unfit = Some(*unfit);
                        if cand.source() == Source::Pin {
                            state.pin_unfit = Some(*unfit);
                        }
                    }
                    self.aside(state, cand, now + cool_for);
                }
            }
        }
        Vec::new()
    }

    /// A dial that came to nothing (the address failed, or reached a node
    /// already connected under another address): the address cools until
    /// `until`, leaves the store, and unless it is a pin (resolved and retried
    /// on the pins' own schedule) or has come to nothing [`MAX_DIAL_FAILURES`]
    /// times in a row, waits in the queue for another try.
    fn aside(&self, state: &mut LaneState, cand: Candidate, until: Instant) {
        state.cooling.insert(cand.addr, until);
        self.forget(state, cand.addr);
        if cand.source() == Source::Pin {
            return;
        }
        let failures = cand.failures + 1;
        if failures < MAX_DIAL_FAILURES {
            push_candidates(state, vec![Candidate { failures, ..cand }]);
        } else {
            eprintln!("⛓️ chain peers: {} ({}) given up after {failures} dials that came to nothing", cand.addr, cand.source().label());
        }
    }

    /// In a pool with room holding no pair in step (`paired`), whose every
    /// dialable candidate waits only on [`PER_SOURCE_CAP`], the connection to
    /// let go so the first waiting introducer peer can be dialled and asked
    /// for gossip: three connected introducer peers that know nobody would
    /// otherwise hold their cap for good, and the second source a pair needs
    /// would never be found. Among that source's connections, each already
    /// asked for gossip and never a pin, one whose network group another
    /// connection shares first, then the newest; one per dial round. `None`
    /// when nothing waits, when the pool holds a pair in step, or when the
    /// waiting candidates are stored or gossiped peers: those cannot bring
    /// the fresh peer such a pool lacks, only the introducer can.
    fn rotation(&self, state: &LaneState, paired: bool, ready: &[Candidate]) -> Option<usize> {
        let cand = ready.first()?;
        if state.conns.len() >= MAX_CONNS || !cand.source().is_fresh() || paired {
            return None;
        }
        let held = state.conns.iter().filter(|c| c.source() == cand.source()).count();
        if held < PER_SOURCE_CAP || ready.iter().any(|c| c.source() != cand.source()) {
            return None;
        }
        let mut groups: HashMap<Group, usize> = HashMap::new();
        for c in &state.conns {
            *groups.entry(c.group()).or_default() += 1;
        }
        state
            .conns
            .iter()
            .enumerate()
            .filter(|(_, c)| c.source() == cand.source() && c.source() != Source::Pin && state.gossiped.contains_key(&c.addr()))
            .max_by_key(|(_, c)| groups[&c.group()])
            .map(|(i, _)| i)
    }

    fn forget(&self, state: &mut LaneState, addr: SocketAddr) {
        let before = state.known.len();
        state.known.retain(|p| p.addr != addr.to_string());
        if state.known.len() != before {
            self.save_store(state);
        }
    }

    /// Write the store; never once the lane is closed (a verdict that was in
    /// flight when it closed remembers nothing).
    fn save_store(&self, state: &LaneState) {
        let Some(path) = self.store_path.as_deref() else { return };
        if self.is_closed() {
            return;
        }
        let file = StoreFile { v: 1, peers: state.known.clone() };
        if let Err(e) = write_store(path, &file) {
            eprintln!("⛓️ chain peers: could not save {}: {e}", path.display());
        }
    }

    /// Remember the public peers of a verdict as known-good: an agreed pair's,
    /// or the one peer that answered a carrier (a presence-only session would
    /// otherwise never fill the store and start every run from the
    /// introducer; restored as stored peers, they are no fresher than before,
    /// so a money read still needs the introducer or a pin). Only the
    /// connections still in the pool, so a verdict that overlapped an eviction
    /// (another request found the same peers disagreeing) restores nothing.
    async fn note_good(&self, peers: &[Arc<PeerConn>]) {
        let mut state = self.state.lock().await;
        let now = unix_now();
        let mut changed = false;
        let pooled: Vec<Arc<PeerConn>> = peers
            .iter()
            .filter(|p| p.source() != Source::Pin && state.conns.iter().any(|c| Arc::ptr_eq(c, p)))
            .cloned()
            .collect();
        for peer in &pooled {
            let addr = peer.addr().to_string();
            match state.known.iter_mut().find(|p| p.addr == addr) {
                Some(entry) => {
                    if now.saturating_sub(entry.last_ok) >= 60 {
                        entry.last_ok = now;
                        changed = true;
                    }
                }
                None => {
                    state.known.push(StoredPeer { addr, last_ok: now });
                    changed = true;
                }
            }
        }
        if changed {
            state.known.sort_by_key(|p| std::cmp::Reverse(p.last_ok));
            state.known.truncate(STORE_CAP);
            self.save_store(&state);
        }
    }

    /// Let the public peers of a failed verdict go: closed, forgotten by the
    /// store, not dialled again for a while. Pins stay (§14 (2): a stored peer
    /// that disagrees with a pin is the one evicted).
    async fn evict(&self, peers: &[Arc<PeerConn>], why: &str) {
        let mut state = self.state.lock().await;
        let until = Instant::now() + RETRY_AFTER;
        for peer in peers.iter().filter(|p| p.source() != Source::Pin) {
            if !unpool(&mut state, peer) {
                // Gone from the pool already: a verdict on that connection says
                // nothing about whoever holds its address now.
                close_later(&mut state, peer.clone());
                continue;
            }
            eprintln!("⛓️ chain peers: {} ({}) let go: {why}", peer.addr(), peer.source().label());
            state.cooling.insert(peer.addr(), until);
            self.forget(&mut state, peer.addr());
            close_later(&mut state, peer.clone());
        }
    }

    /// Drop one connection that stopped answering; it returns to the queue
    /// and is dialled again after [`RECONNECT_AFTER`] (a pin on its own
    /// schedule).
    async fn drop_conn(&self, peer: &Arc<PeerConn>) {
        let mut state = self.state.lock().await;
        if unpool(&mut state, peer) {
            requeue(&mut state, peer, RECONNECT_AFTER);
        }
        close_later(&mut state, peer.clone());
    }

    /// The connections still alive (tests); one found dead here returns to
    /// the queue like any dropped peer.
    #[cfg(test)]
    pub(crate) async fn live_conns(&self) -> Vec<Arc<PeerConn>> {
        let mut state = self.state.lock().await;
        self.reap(&mut state);
        state.conns.clone()
    }

    /// A live connection other than `first` for a carrier whose first peer
    /// went silent; one found dead here returns to the queue like any
    /// dropped peer. Refused once the lane is closed, checked with the pool
    /// in hand as in [`Self::choose_now`].
    async fn stand_in(&self, first: SocketAddr) -> Result<Option<Arc<PeerConn>>, ChainError> {
        let mut state = self.state.lock().await;
        self.refuse_if_closed()?;
        self.reap(&mut state);
        Ok(state.conns.iter().find(|c| c.addr() != first).cloned())
    }

    /// Run `op` on the peers `trust` names and judge the answers: the carrier
    /// takes the first answer (one retry on another peer when the first is
    /// silent); the agreed verdict needs every peer to answer alike.
    async fn ask<T, F, Fut>(&self, what: &str, trust: Trust, op: F) -> Result<T, ChainError>
    where
        T: PartialEq + Send,
        F: Fn(Arc<PeerConn>) -> Fut + Send + Sync,
        Fut: Future<Output = Result<T, ChainError>> + Send,
    {
        self.ask_by(what, trust, op, |answers: Vec<(Arc<PeerConn>, T)>| {
            let mut values: Vec<T> = answers.into_iter().map(|(_, v)| v).collect();
            let alike = values.iter().all(|v| *v == values[0]);
            std::future::ready(Ok::<_, ChainError>(alike.then(|| values.swap_remove(0))))
        })
        .await
    }

    /// [`Self::ask`] with its own notion of agreement: `settle` turns the
    /// peers' answers (one per peer, every one of them Ok, each with the peer
    /// that gave it, so it may ask the peers one more thing) into the verdict,
    /// `None` when they do not agree, or an error when that could not be told.
    /// A carrier's one answer is settled alone.
    async fn ask_by<T, U, F, Fut, S, SFut>(&self, what: &str, trust: Trust, op: F, settle: S) -> Result<U, ChainError>
    where
        T: Send,
        U: Send,
        F: Fn(Arc<PeerConn>) -> Fut + Send + Sync,
        Fut: Future<Output = Result<T, ChainError>> + Send,
        S: Fn(Vec<(Arc<PeerConn>, T)>) -> SFut + Send + Sync,
        SFut: Future<Output = Result<Option<U>, ChainError>> + Send,
    {
        let peers = self.peers_for(trust).await?;
        match trust {
            Trust::Carrier => {
                let first = peers[0].clone();
                let answered = match op(first.clone()).await {
                    Ok(v) => (first, v),
                    Err(ChainError::Refused(why)) => return Err(ChainError::Refused(why)),
                    Err(ChainError::Unanswered(e)) => {
                        self.drop_conn(&first).await;
                        match self.stand_in(first.addr()).await? {
                            Some(next) => {
                                let v = op(next.clone()).await?;
                                (next, v)
                            }
                            None => return Err(ChainError::Unanswered(e)),
                        }
                    }
                };
                let (peer, answer) = answered;
                let settled = settle(vec![(peer.clone(), answer)]).await?.ok_or_else(|| unanswered(format!("{what}: the peer's answer could not be settled")))?;
                self.note_good(&[peer]).await;
                Ok(settled)
            }
            Trust::Agreed => {
                let answers = join_all(peers.iter().cloned().map(|p| op(p))).await;
                self.verdict(what, &peers, answers, settle).await
            }
        }
    }

    async fn verdict<T: Send, U: Send, SFut>(
        &self,
        what: &str,
        peers: &[Arc<PeerConn>],
        answers: Vec<Result<T, ChainError>>,
        settle: impl FnOnce(Vec<(Arc<PeerConn>, T)>) -> SFut + Send,
    ) -> Result<U, ChainError>
    where
        SFut: Future<Output = Result<Option<U>, ChainError>> + Send,
    {
        let mut oks: Vec<(Arc<PeerConn>, T)> = Vec::new();
        let mut refusals: Vec<String> = Vec::new();
        let mut silences: Vec<String> = Vec::new();
        let mut silent: Vec<Arc<PeerConn>> = Vec::new();
        for (peer, answer) in peers.iter().zip(answers) {
            match answer {
                Ok(v) => oks.push((peer.clone(), v)),
                Err(ChainError::Refused(why)) => refusals.push(format!("{}: {why}", peer.addr())),
                Err(ChainError::Unanswered(e)) => {
                    silences.push(format!("{}: {e:#}", peer.addr()));
                    silent.push(peer.clone());
                }
            }
        }
        if !silences.is_empty() {
            for peer in &silent {
                self.drop_conn(peer).await;
            }
            return Err(unanswered(format!("{what}: {} of {} peers unanswered ({})", silences.len(), peers.len(), silences.join("; "))));
        }
        if oks.len() == peers.len() {
            if let Some(settled) = settle(oks).await? {
                self.note_good(peers).await;
                return Ok(settled);
            }
            self.evict(peers, "disagreed on a verdict").await;
            return Err(unanswered(format!(
                "{what}: the {} peers disagree, so the verdict is non-final; the public peers among them are let go",
                peers.len()
            )));
        }
        if refusals.len() == peers.len() {
            return Err(ChainError::Refused(refusals.join("; ")));
        }
        self.evict(peers, "split verdict").await;
        Err(unanswered(format!("{what}: split verdict, non-final ({} refused: {})", refusals.len(), refusals.join("; "))))
    }

    /// The peak as `trust` sees it. Agreed: every peer's announced peak must
    /// name one chain — at the lowest height among them, the peers ahead must
    /// serve the same header hash; a peer further behind than
    /// [`MAX_PEAK_LAG`] blocks makes the verdict non-final; and an
    /// announcement older than [`PEAK_FRESH_AGREED`] is checked against the
    /// chain first ([`PEAK_STALE`] for a carrier), since the agreed height is
    /// the publisher's era clock. So is a peak that has stood at one height
    /// for [`STILL_LIMIT`], however fresh its announcement: a peer that
    /// announces that height again and again keeps it fresh.
    async fn peak(&self, trust: Trust) -> Result<u32, ChainError> {
        let peers = self.peers_for(trust).await?;
        let fresh_for = match trust {
            Trust::Carrier => PEAK_STALE,
            Trust::Agreed => PEAK_FRESH_AGREED,
        };
        let mut peaks: Vec<(Arc<PeerConn>, Peak)> = Vec::new();
        for peer in &peers {
            match peer.wait_peak(PEAK_WAIT).await {
                Some(announced) => {
                    let old = peer.peak_age().is_some_and(|age| age > fresh_for);
                    let still = peer.still_for().is_some_and(|still| still > STILL_LIMIT);
                    let peak = if old || still { self.prove_current(peer, announced).await? } else { announced };
                    peaks.push((peer.clone(), peak));
                }
                None => {
                    self.drop_conn(peer).await;
                    return Err(unanswered(format!("{} announced no peak within {}s", peer.addr(), PEAK_WAIT.as_secs())));
                }
            }
        }
        let (low_peer, low) = peaks.iter().min_by_key(|(_, p)| p.height).cloned().expect("at least one peer");
        for (peer, peak) in &peaks {
            if peak.height == low.height {
                if peak.header_hash != low.header_hash {
                    self.evict(&peers, "disagreed on the peak header").await;
                    return Err(unanswered(format!("peers disagree on the header at height {}; non-final", low.height)));
                }
                continue;
            }
            let lag = peak.height - low.height;
            if lag > MAX_PEAK_LAG {
                // The pair was in step when chosen; an announcement since has
                // parted them. Nobody is let go on the other's word alone
                // (`let_outliers_go` does that, on two independent peers'
                // word, before the next choice): non-final until they agree.
                let fate = if low_peer.source() == Source::Pin {
                    "non-final until the pinned node catches up"
                } else {
                    "non-final until another peer says which is right"
                };
                return Err(unanswered(format!(
                    "{} lags {lag} blocks behind {} (height {} against {}); {fate}",
                    low_peer.addr(),
                    peer.addr(),
                    low.height,
                    peak.height
                )));
            }
            let header = peer
                .request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(low.height))
                .await;
            match header {
                Err(e) => {
                    self.drop_conn(peer).await;
                    return Err(unanswered(format!("{}: header at {}: {e:#}", peer.addr(), low.height)));
                }
                Ok(Err(_)) => {
                    // Let go like a peer that did not answer: kept, it would be
                    // first in line for the next read too, and refuse again,
                    // with a peer in step waiting beside it (#271 review,
                    // round 22). Dialled again after `RECONNECT_AFTER`.
                    self.drop_conn(peer).await;
                    return Err(unanswered(format!("{} would not serve the header at {}; the connection is let go", peer.addr(), low.height)));
                }
                Ok(Ok(answer)) => {
                    if answer.header_block.header_hash() != low.header_hash {
                        self.evict(&peers, "disagreed on the peak header").await;
                        return Err(unanswered(format!(
                            "peers disagree on the header at height {} ({} against {}); non-final",
                            low.height,
                            peer.addr(),
                            low_peer.addr()
                        )));
                    }
                }
            }
        }
        self.note_good(&peers).await;
        Ok(low.height)
    }

    /// A peak announced too long ago for the read ([`Self::peak`]), or one
    /// that has stood at its height for [`STILL_LIMIT`], is checked before it
    /// counts: the peer is asked for the header one block above it. No such
    /// block means the chain really has not moved (a quiet stretch), and the
    /// announcement is fresh again. A header means the chain has moved past
    /// the announcement: when the peer announced a higher peak meanwhile, or
    /// does within [`PEAK_GRACE`], the chain moved during the check and the
    /// peer relayed it, so that announcement is the one that counts (#271
    /// review, round 23); otherwise, as with no answer at all, the connection
    /// stopped relaying peaks (stalled, or half-open), so it is let go and the
    /// request is non-final until a live peer answers. A peak at the top of
    /// the `u32` range has no block above it to ask for: the announcement is
    /// not credible, and the connection is let go the same. Nor does a peak
    /// that has stood at one height for [`STILL_LIMIT`] count any more,
    /// though no block stands above it: a full node the network left behind
    /// proves its peak for ever, so the connection is let go and dialled
    /// again after [`RETRY_AFTER`], where the dial's own checks judge it.
    /// Returns the peak to judge by: the one given, or the newer one.
    async fn prove_current(&self, peer: &Arc<PeerConn>, peak: Peak) -> Result<Peak, ChainError> {
        let Some(above) = peak.height.checked_add(1) else {
            self.drop_conn(peer).await;
            return Err(unanswered(format!(
                "{}'s peak announcement names the highest representable height ({}), which is not credible; the connection is let go",
                peer.addr(),
                peak.height
            )));
        };
        let answer = peer.request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(above)).await;
        match answer {
            Ok(Err(_)) => {
                if let Some(still) = peer.still_for().filter(|still| *still > STILL_LIMIT) {
                    let why = format!("no block above height {} for {} minutes", peak.height, still.as_secs() / 60);
                    self.let_go(&mut *self.state.lock().await, peer, RETRY_AFTER, &why);
                    return Err(unanswered(format!("{}: {why}; the connection is let go", peer.addr())));
                }
                peer.touch_peak();
                Ok(peak)
            }
            Ok(Ok(_)) => {
                if let Some(moved) = peer.wait_peak_past(peak.height, PEAK_GRACE).await {
                    peer.touch_peak();
                    return Ok(moved);
                }
                self.drop_conn(peer).await;
                Err(unanswered(format!(
                    "{}'s peak announcement (height {}) is stale: the chain has moved past it and the peer did not say so; the connection is let go",
                    peer.addr(),
                    peak.height
                )))
            }
            Err(e) => {
                self.drop_conn(peer).await;
                Err(unanswered(format!("{}: stale peak and no answer to a header request ({e:#}); the connection is let go", peer.addr())))
            }
        }
    }

    /// Hand `bundle` to the money peers and collect their acks.
    async fn acks(&self, bundle: SpendBundle) -> Result<Vec<AckOutcome>, ChainError> {
        let peers = self.peers_for(Trust::Agreed).await?;
        let sends = peers.iter().cloned().map(|peer| {
            let bundle = bundle.clone();
            async move {
                let ack = peer.request::<TransactionAck, _>(SendTransaction::new(bundle)).await;
                (peer, ack)
            }
        });
        let mut outcomes = Vec::new();
        for (peer, ack) in join_all(sends).await {
            match ack {
                Ok(ack) => outcomes.push(AckOutcome::from_ack(peer.addr(), &ack)),
                Err(e) => {
                    self.drop_conn(&peer).await;
                    outcomes.push(AckOutcome::Silent(format!("{}: {e:#}", peer.addr())));
                }
            }
        }
        Ok(outcomes)
    }
}

/// What one peer said to a spend bundle.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AckOutcome {
    /// `SUCCESS` (in the mempool) or `PENDING` (queued until its inputs confirm).
    Accepted,
    /// `FAILED`, with the full node's reason.
    Failed(String),
    /// No ack.
    Silent(String),
}

impl AckOutcome {
    fn from_ack(addr: SocketAddr, ack: &TransactionAck) -> Self {
        match ack.status {
            1 | 2 => AckOutcome::Accepted,
            status => AckOutcome::Failed(format!(
                "{addr}: {}",
                ack.error.clone().unwrap_or_else(|| format!("status {status}"))
            )),
        }
    }
}

/// A push: accepted anywhere is accepted (the mempool spreads it); refused
/// everywhere is refused, with the reasons; anything else is unknown.
pub(crate) fn push_verdict(outcomes: &[AckOutcome]) -> Result<(), ChainError> {
    if outcomes.iter().any(|o| *o == AckOutcome::Accepted) {
        return Ok(());
    }
    let failed: Vec<&str> = outcomes.iter().filter_map(|o| if let AckOutcome::Failed(w) = o { Some(w.as_str()) } else { None }).collect();
    if failed.len() == outcomes.len() {
        return Err(ChainError::Refused(failed.join("; ")));
    }
    Err(unanswered(format!("push: {} of {} peers did not ack ({})", outcomes.len() - failed.len(), outcomes.len(), describe(outcomes))))
}

/// Is a spend pushed earlier still live? Accepted anywhere: yes (it is in a
/// mempool again). Refused everywhere: dead only when EVERY peer's refusal is
/// FINAL — the bundle itself can never land — since a refusal for fee or load,
/// or for an input the peer does not know (a peer behind the input's creation
/// block), says nothing about a copy an earlier peer may still hold, and one
/// peer's final word against another's policy refusal is no evidence either
/// (a dishonest peer could claim a double spend). Such a verdict stays unknown
/// and the coins stay parked (release only with evidence). Else unknown.
pub(crate) fn live_verdict(outcomes: &[AckOutcome]) -> Result<bool, ChainError> {
    if outcomes.iter().any(|o| *o == AckOutcome::Accepted) {
        return Ok(true);
    }
    if outcomes.iter().all(|o| matches!(o, AckOutcome::Failed(_))) {
        if outcomes.iter().all(|o| matches!(o, AckOutcome::Failed(why) if refusal_is_final(why))) {
            return Ok(false);
        }
        return Err(unanswered(format!(
            "spend liveness: refused, but not by every peer for a reason final on the bundle itself, so it may still be live elsewhere ({})",
            describe(outcomes)
        )));
    }
    Err(unanswered(format!("spend liveness: not every peer acked ({})", describe(outcomes))))
}

/// Whether a full node's reason for refusing a bundle says the bundle can
/// NEVER land (an input already spent, a condition that fails, a bad
/// signature, a malformed spend), as against its own policy or state (a fee
/// too low for a full mempool, "seen before", not synced, a node too busy to
/// validate it in time, a timelock not yet reached, an input it does not
/// know: `UNKNOWN_UNSPENT` is what a node that has not reached the input's
/// creation block says of a perfectly live spend, and the liveness peers are
/// chosen afresh, so two lagging replacements could say it together while
/// the spend sits in a mempool elsewhere; #271 review, round 19). The names
/// are chia-blockchain's `Err` codes as `TransactionAck.error` spells them;
/// an unknown reason is not final. Two of the policy refusals are read
/// further elsewhere: a push every peer refused for its fee, or because it
/// takes none until the next block, waits for the chain, in
/// `chia_publish`'s `refusal_waits` (stage 4 design §10).
pub(crate) fn refusal_is_final(reason: &str) -> bool {
    const FINAL: &[&str] = &[
        "DOUBLE_SPEND",
        // Assertions on the spend's own coins and announcements fail for good.
        "ASSERT_MY_COIN_ID_FAILED",
        "ASSERT_MY_PARENT_ID_FAILED",
        "ASSERT_MY_PUZZLEHASH_FAILED",
        "ASSERT_MY_AMOUNT_FAILED",
        "ASSERT_MY_BIRTH_SECONDS_FAILED",
        "ASSERT_MY_BIRTH_HEIGHT_FAILED",
        // A coin or puzzle announcement the bundle asserts and none of its
        // own spends makes: a mempool judges each bundle on its own, so it
        // can never be made. Chia has one code for both assertions (12).
        "ASSERT_ANNOUNCE_CONSUMED_FAILED",
        "ASSERT_CONCURRENT_SPEND_FAILED",
        "ASSERT_CONCURRENT_PUZZLE_FAILED",
        "ASSERT_EPHEMERAL_FAILED",
        // A "before" timelock that failed is past for good; a plain timelock
        // (ASSERT_SECONDS_*, ASSERT_HEIGHT_*) can still pass and is NOT here.
        "ASSERT_BEFORE_",
        "MINTING_COIN",
        "RESERVE_FEE_CONDITION_FAILED",
        "COIN_AMOUNT_",
        "DUPLICATE_OUTPUT",
        "BAD_AGGREGATE_SIGNATURE",
        "INVALID_CONDITION",
        // Not INVALID_SPEND_BUNDLE: it is a busy node's soft refusal.
        // `full_node.py` answers a pre-validation timeout with it (as
        // `mempool_manager.py` does a validation that ran too long) and does
        // not remember the bundle, so a good one is refused with it. It is
        // final only for shapes SSF never builds: an empty bundle, too many
        // atoms or pairs for its cost, a cost of zero, and the fast-forward
        // singleton checks (one effective spend id twice, no spend that is
        // not fast-forward).
        "INVALID_COIN_SOLUTION",
        "GENERATOR_RUNTIME_ERROR",
        "WRONG_PUZZLE_HASH",
        "BLOCK_COST_EXCEEDS_MAX",
    ];
    FINAL.iter().any(|code| reason.contains(code))
}

fn describe(outcomes: &[AckOutcome]) -> String {
    outcomes
        .iter()
        .map(|o| match o {
            AckOutcome::Accepted => "accepted".to_string(),
            AckOutcome::Failed(w) => format!("failed {w}"),
            AckOutcome::Silent(w) => format!("silent {w}"),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Which connected peers may form an agreed verdict (plan §14 (1), (2)).
/// `peers` are (sources, group) per connection: a [`Source`], or every source
/// that named the address ([`Sources`]). With pins: the pin alone in pin-only
/// mode, else the pin plus one public peer from another group. Without: two
/// peers standing for distinct sources, in distinct groups, the first of them
/// for a fresh source (the introducer this run); a connection two sources
/// named may stand for either, once, so three introducer peers whose gossip
/// names only one another still pair (#271 review, round 20). Two connections
/// are two nodes: the lane admits one connection per certificate identity
/// (`admit`), so a dual-stack node under two addresses casts one vote.
pub(crate) fn pick_agreed<S: Into<Sources> + Copy>(peers: &[(S, Group)], pinned: bool, pin_only: bool) -> Option<Vec<usize>> {
    let peers: Vec<(Sources, Group)> = peers.iter().map(|(s, g)| ((*s).into(), *g)).collect();
    if pinned {
        let mut pins = peers.iter().enumerate().filter(|(_, (s, _))| s.under() == Source::Pin).map(|(i, _)| i);
        let first = pins.next()?;
        if pin_only {
            return Some(vec![first]);
        }
        // Any live pin may pair with a public peer outside its own group.
        for pin in std::iter::once(first).chain(pins) {
            if let Some(public) = peers.iter().position(|(s, g)| s.under() != Source::Pin && *g != peers[pin].1) {
                return Some(vec![pin, public]);
            }
        }
        return None;
    }
    for (i, (sa, ga)) in peers.iter().enumerate() {
        for fresh in sa.iter().filter(|s| s.is_fresh()) {
            for (j, (sb, gb)) in peers.iter().enumerate() {
                if i != j && gb != ga && sb.iter().any(|s| s != fresh) {
                    return Some(vec![i, j]);
                }
            }
        }
    }
    None
}

/// In a full pool holding no pair in step, the connection to let go
/// so that `cand`, once connected, completes one: among the connections that
/// are not pins, a redundant one first (its source held twice), newest
/// first, the first whose removal makes [`pick_agreed`] succeed with `cand` in
/// its place. `None` when no single swap would help.
pub(crate) fn replaceable<S: Into<Sources> + Copy>(facts: &[(S, Group)], cand: (S, Group), pinned: bool, pin_only: bool) -> Option<usize> {
    let facts: Vec<(Sources, Group)> = facts.iter().map(|(s, g)| ((*s).into(), *g)).collect();
    let cand: (Sources, Group) = (cand.0.into(), cand.1);
    let mut held: HashMap<Source, usize> = HashMap::new();
    for (sources, _) in &facts {
        *held.entry(sources.under()).or_default() += 1;
    }
    let mut order: Vec<usize> = (0..facts.len()).rev().filter(|&i| facts[i].0.under() != Source::Pin).collect();
    order.sort_by_key(|&i| held[&facts[i].0.under()] < 2);
    order.into_iter().find(|&i| {
        let mut trial: Vec<(Sources, Group)> = facts.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, f)| *f).collect();
        trial.push(cand);
        pick_agreed(&trial, pinned, pin_only).is_some()
    })
}

/// Could the next dial try a candidate of `cand`'s source and network group,
/// against the connections `pooled` (source, group, asked for gossip yet)?
/// With room in the pool: when its source is under [`PER_SOURCE_CAP`], or a
/// rotation could make room (a fresh candidate, a connection of its source
/// already asked for gossip; [`Lane::rotation`]). In a full pool: only when
/// the pool holds no pair in step (`paired`, by [`Lane::choose_in_step`]:
/// none by source and group, or every one out of step) and the swap
/// [`replaceable`] names would pair by source and group.
/// [`Lane::refill`] asks the introducer when nothing queued passes: a
/// full pool and a queue all in one network group would otherwise keep it
/// unasked for good, however long ago it last answered.
pub(crate) fn tryable<S: Into<Sources> + Copy>(pooled: &[(S, Group, bool)], cand: (S, Group), paired: bool, pinned: bool, pin_only: bool) -> bool {
    let facts: Vec<(Sources, Group)> = pooled.iter().map(|(s, g, _)| ((*s).into(), *g)).collect();
    let cand: (Sources, Group) = (cand.0.into(), cand.1);
    if facts.len() >= MAX_CONNS {
        return !paired && replaceable(&facts, cand, pinned, pin_only).is_some();
    }
    let under = cand.0.under();
    let held = facts.iter().filter(|(s, _)| s.under() == under).count();
    held < PER_SOURCE_CAP || (under.is_fresh() && facts.iter().zip(pooled).any(|((s, _), (_, _, asked))| s.under() == under && under != Source::Pin && *asked))
}

/// Does a peer announcing `height` stand out of step with the rest of the
/// pool? `announced` holds (address, network group, announced height) for
/// every connection with a known peak, the peer itself among them or not.
///
/// It lags when it stands more than [`MAX_PEAK_LAG`] blocks below the
/// others' corroborated height, the highest height two of them in distinct
/// network groups both reach ([`corroborated`]): two independent peers each
/// say the chain is at least that long.
///
/// It stands alone ahead when it is more than that above the highest
/// height two of the others in distinct groups agree on, in step with each
/// other ([`agreed_height`]), with no peer in another group within the lag
/// of its own height. That two others both reach a height says nothing
/// against a peer above it; only two that agree where the tip is do. Two
/// peers below it and far from each other are two nodes still catching up,
/// and judged by what they both reach they let the one node at the tip go:
/// on testnet11 the pool's first three peers were two such nodes, 285,000
/// and 128,000 blocks behind, and the introducer's one node in step, which
/// was let go for ten minutes and left the pool no fresh peer to pair with
/// (the second live check, 2026-11-10).
///
/// With no two others in distinct groups there is no corroboration and no
/// outlier: one peer's word condemns nobody, and two peers in one group
/// (one host on two ports, say) corroborate nothing between them (#271
/// review, round 21). The reason, or `None`.
pub(crate) fn outlier(announced: &[(SocketAddr, Group, u32)], addr: SocketAddr, group: Group, height: u32) -> Option<String> {
    let others: Vec<(SocketAddr, Group, u32)> = announced.iter().copied().filter(|(a, _, _)| *a != addr).collect();
    let reference = corroborated(&others)?;
    if reference.saturating_sub(height) > MAX_PEAK_LAG {
        return Some(format!("lags {} blocks behind the height two other peers reach", reference - height));
    }
    let agreed = agreed_height(&others)?;
    let near = others.iter().any(|(_, g, h)| *g != group && h.saturating_add(MAX_PEAK_LAG) >= height);
    if height.saturating_sub(agreed) > MAX_PEAK_LAG && !near {
        return Some(format!(
            "announces height {height}, {} blocks above the height two other peers agree on, and no peer elsewhere comes near it",
            height - agreed
        ));
    }
    None
}

/// The highest height two of `peers` in distinct network groups both reach;
/// `None` with fewer than two groups among them.
pub(crate) fn corroborated(peers: &[(SocketAddr, Group, u32)]) -> Option<u32> {
    highest_shared(peers, |_, _| true)
}

/// The highest height two of `peers` in distinct network groups agree on:
/// the lower of two announced heights within [`MAX_PEAK_LAG`] of each other,
/// which is what a pair in step is ([`pair_in_step`]). `None` when no two in
/// distinct groups stand that close.
pub(crate) fn agreed_height(peers: &[(SocketAddr, Group, u32)]) -> Option<u32> {
    highest_shared(peers, |a, b| a.abs_diff(b) <= MAX_PEAK_LAG)
}

/// The highest height two of `peers` in distinct network groups both reach,
/// among the pairs whose two heights pass `counts`.
fn highest_shared(peers: &[(SocketAddr, Group, u32)], counts: impl Fn(u32, u32) -> bool) -> Option<u32> {
    let mut best: Option<u32> = None;
    for (i, (_, ga, ha)) in peers.iter().enumerate() {
        for (_, gb, hb) in &peers[i + 1..] {
            let both = (*ha).min(*hb);
            if gb != ga && counts(*ha, *hb) && best.is_none_or(|b| both > b) {
                best = Some(both);
            }
        }
    }
    best
}

/// Two peers of an agreed pair whose announced peaks stand more than
/// [`MAX_PEAK_LAG`] blocks apart ([`pair_in_step`]).
struct Gap {
    low: Arc<PeerConn>,
    low_height: u32,
    high: Arc<PeerConn>,
    high_height: u32,
}

impl Gap {
    fn describe(&self) -> String {
        let lag = self.high_height - self.low_height;
        let (low, high) = (self.low.addr(), self.high.addr());
        let (lh, hh) = (self.low_height, self.high_height);
        if self.low.source() == Source::Pin {
            format!("{low} (pinned, height {lh}) lags {lag} blocks behind {high} (height {hh}); non-final until the pinned node catches up")
        } else if self.high.source() == Source::Pin {
            format!("{high} (pinned, height {hh}) stands {lag} blocks ahead of {low} (height {lh}); non-final until another peer says which is right")
        } else {
            format!("{low} (height {lh}) and {high} (height {hh}) stand {lag} blocks apart; non-final until another peer says which is right")
        }
    }
}

/// The two peers of an agreed pair must announce peaks within
/// [`MAX_PEAK_LAG`] of each other, or the verdict is non-final. Nobody is let
/// go here: one peer's word cannot tell which of the two is wrong
/// ([`Lane::let_outliers_go`] lets a peer go on two independent peers' word),
/// so the pair is passed over and [`Lane::choose_in_step`] chooses again
/// without one of them.
fn pair_in_step(pair: &[Arc<PeerConn>]) -> Result<(), Gap> {
    let mut known: Vec<(&Arc<PeerConn>, u32)> = pair.iter().filter_map(|c| c.peak_now().map(|p| (c, p.height))).collect();
    if known.len() < 2 {
        return Ok(());
    }
    known.sort_by_key(|(_, height)| *height);
    let (low, low_height) = known[0];
    let (high, high_height) = known[known.len() - 1];
    if high_height - low_height <= MAX_PEAK_LAG {
        return Ok(());
    }
    Err(Gap { low: low.clone(), low_height, high: high.clone(), high_height })
}

/// Take exactly `peer` out of the pool, never a later connection to the same
/// address (a request that slept through a reconnect holds a stale handle),
/// clearing its gossip marker. False when it was not pooled any more.
fn unpool(state: &mut LaneState, peer: &Arc<PeerConn>) -> bool {
    let Some(i) = state.conns.iter().position(|c| Arc::ptr_eq(c, peer)) else { return false };
    state.conns.remove(i);
    state.gossiped.remove(&peer.addr());
    true
}

/// Put a public peer whose connection is gone back in the queue, not to be
/// dialled before `after`. Pins are resolved afresh on their own schedule.
fn requeue(state: &mut LaneState, peer: &PeerConn, after: Duration) {
    if peer.source() == Source::Pin {
        return;
    }
    state.cooling.insert(peer.addr(), Instant::now() + after);
    push_candidates(state, vec![Candidate { addr: peer.addr(), sources: peer.sources(), failures: 0 }]);
}

/// Close a connection off the lane's lock: the websocket close is bounded,
/// but no caller waits on a peer that stopped reading. The close is a task
/// of its own, counted in [`LaneState::closing`] until it ends
/// ([`Closing`]), so [`Lane::close`] waits for it, and no caller that gives
/// up can stop it or lose it.
fn close_later(state: &mut LaneState, peer: Arc<PeerConn>) {
    tokio::spawn(Closing::start(&state.closing, peer).run());
}

/// One close off the lock ([`close_later`]), counted from its start until it
/// is dropped, however its task ends: its handle on the connection goes
/// first, then the count, so a [`Lane::close`] that finds none left finds no
/// handle of theirs either.
struct Closing {
    peer: Option<Arc<PeerConn>>,
    under_way: tokio::sync::watch::Sender<usize>,
}

impl Closing {
    fn start(under_way: &tokio::sync::watch::Sender<usize>, peer: Arc<PeerConn>) -> Self {
        under_way.send_modify(|n| *n += 1);
        Self { peer: Some(peer), under_way: under_way.clone() }
    }

    async fn run(self) {
        if let Some(peer) = &self.peer {
            peer.close().await;
        }
    }
}

impl Drop for Closing {
    fn drop(&mut self) {
        drop(self.peer.take());
        self.under_way.send_modify(|n| *n -= 1);
    }
}

/// What one gossip answer adds: `named` holds each address with the time the
/// peer says it last saw it, `held` the addresses the lane already has,
/// connected or queued. First, every address of the answer the lane holds
/// already: gossip names it too now, so a connection the introducer named may
/// stand for gossip in a pair ([`push_candidates`], [`pick_agreed`]). A full
/// node answers with up to 1,000 addresses, and looking for those among the
/// few taken to dial alone would seldom find one. Second, at most
/// [`ADDRS_PER_ANSWER`] addresses new to the lane, to dial in this order:
/// half are the ones the peer saw most recently (a full node stamps anew the
/// peers it dialled itself and still holds, chia-blockchain 2.7.4
/// `update_peer_timestamp_on_message`, so a late stamp should mark an address
/// likelier to take a connection: read in the source, not measured; an
/// address stamped in the future counts as seen now), the other half drawn
/// at random from the rest, so a peer's timestamps alone do not decide every
/// address tried. An address the answer repeats counts once.
fn gossip_take(named: Vec<(SocketAddr, u64)>, held: &HashSet<SocketAddr>, now: u64, rng: &mut impl rand::Rng) -> (Vec<SocketAddr>, Vec<SocketAddr>) {
    let mut seen: HashSet<SocketAddr> = HashSet::new();
    let mut known: Vec<SocketAddr> = Vec::new();
    let mut new: Vec<(SocketAddr, u64)> = Vec::new();
    for (addr, at) in named {
        if !seen.insert(addr) {
            continue;
        }
        if held.contains(&addr) {
            known.push(addr);
        } else {
            new.push((addr, at.min(now)));
        }
    }
    // Shuffled first, so addresses stamped alike come in no order of the
    // peer's choosing; the sort is stable.
    new.shuffle(rng);
    new.sort_by_key(|(_, at)| std::cmp::Reverse(*at));
    let recent = (ADDRS_PER_ANSWER / 2).min(new.len());
    let mut rest = new.split_off(recent);
    rest.shuffle(rng);
    rest.truncate(ADDRS_PER_ANSWER - recent);
    (known, new.into_iter().chain(rest).map(|(addr, _)| addr).collect())
}

/// Queue candidates not yet known. An address already queued or connected is
/// not queued again (one address, one vote), but every source that names it
/// is remembered ([`Sources`]: a connection two sources named may stand for
/// either in a pair, so three introducer peers whose gossip names only one
/// another still pair), and a fresh mention of it relabels it: a stored or
/// gossiped peer the introducer names this run counts as an introducer peer
/// from then on, so a warm start whose store already holds everything the
/// introducer answers can still form an agreed pair; no more
/// of them than [`PER_SOURCE_CAP`], as with dials, and never the last stored
/// or gossiped peer among connections and queue while a fresh peer is at
/// hand or named in the same answer (two stored peers the introducer names
/// in full would both turn introducer, one source, with no pair to be made
/// until gossip adds another), so a second source stays to pair with. A full
/// queue admits a newcomer in place of the queued address that has failed the
/// most dials, so dead addresses cannot shut new ones out; a queue full of
/// addresses that never failed admits a newcomer of a source and network group
/// it holds none of, in place of one it holds twice over, and otherwise keeps
/// what it has; except that of the two sorts a pair needs (an address the
/// introducer names, a stored or gossiped one), a newcomer of the sort the
/// queue holds fewer of always finds a place among the other, and never loses
/// one to it ([`displaceable`]). Whatever named it, an
/// address off the public internet (loopback, LAN, link-local, carrier-grade
/// NAT: [`public`]) is set aside, never queued; only a pin may name one.
fn push_candidates(state: &mut LaneState, mut new: Vec<Candidate>) {
    for cand in &mut new {
        cand.addr = canonical(cand.addr);
    }
    let named = new.len();
    new.retain(|c| admitted(state, c.addr));
    if new.len() < named {
        eprintln!("⛓️ chain peers: {} of the {named} addresses named are not public and are set aside", named - new.len());
    }
    for i in 0..new.len() {
        let cand = Candidate { ..new[i] };
        // A relabelling never takes the last stored or gossiped peer away
        // while a fresh peer is at hand, or named in this very answer: two
        // stored peers the introducer names in full would both turn
        // introducer, one source, with no pair to be made until gossip adds
        // another. Named alone, with nothing fresh anywhere, the last one
        // does turn fresh: only the introducer can make a peer fresh, while
        // gossip brings a second source back any time.
        let unfresh = state.conns.iter().filter(|c| !c.source().is_fresh()).count() + state.candidates.iter().filter(|c| !c.source().is_fresh()).count();
        let fresh_elsewhere = state.conns.iter().any(|c| c.source().is_fresh() && c.addr() != cand.addr)
            || state.candidates.iter().any(|c| c.source().is_fresh() && c.addr != cand.addr)
            || new[i + 1..].iter().any(|c| c.source().is_fresh() && c.addr != cand.addr);
        let keep_last = unfresh <= 1 && fresh_elsewhere;
        if let Some(conn) = state.conns.iter().find(|c| c.addr() == cand.addr) {
            // Promotion respects the per-source cap like a dial does: were
            // every connection relabelled introducer, no pair (two sources)
            // could form, no swap would complete one, and a full pool would
            // hold still for good.
            let held = state.conns.iter().filter(|c| c.source() == cand.source()).count();
            let last = !conn.source().is_fresh() && keep_last;
            if held < PER_SOURCE_CAP && !last && conn.promote(cand.source()) {
                eprintln!("⛓️ chain peers: {} now counts as {}: the introducer named it this run", cand.addr, cand.source().label());
            } else if conn.add_source(cand.source()) {
                // Held under its first source still, the connection may stand
                // for this one in a pair ([`pick_agreed`]): on a cold start
                // whose peers gossip only the introducer's own addresses, that
                // is the second source the pair needs.
                eprintln!("⛓️ chain peers: {} ({}) is named by {} too", cand.addr, conn.source().label(), cand.source().label());
            }
            continue;
        }
        if let Some(queued) = state.candidates.iter_mut().find(|c| c.addr == cand.addr) {
            if cand.source() == Source::Introducer && !queued.source().is_fresh() && !keep_last {
                queued.sources.promote(Source::Introducer);
            } else {
                queued.sources.add(cand.source());
            }
            continue;
        }
        if state.candidates.len() < CANDIDATE_CAP {
            state.candidates.push_back(cand);
        } else if cand.failures == 0 {
            if let Some(i) = displaceable(&state.candidates, &cand) {
                state.candidates.remove(i);
                state.candidates.push_back(cand);
            }
        }
    }
}

/// Which queued address a newcomer may take the place of when the queue is
/// full. A pair needs a fresh peer (one the introducer named this run) and a
/// stored or gossiped one, so the queue must not lose either sort to the
/// other: a newcomer of the sort the queue holds FEWER of always finds a
/// place among the other sort, and never the other way round. Among its own
/// sort a newcomer is judged as an equal (below).
///
/// Judged all alike, the two sorts starved each other. A full pool of stored
/// and gossiped peers dials nothing but a candidate that would complete a
/// pair ([`Lane::dial`]), so the untried gossip it keeps collecting is never
/// taken out of the queue by a dial: that gossip pushed out the introducer's
/// addresses cooling after a failed dial (the most failed go first), and a
/// queue it had filled with addresses of all different kinds refused whatever
/// the introducer named next. A node stood so for 83 minutes, four peers
/// connected and no chain read answered: the introducer named six addresses
/// twice in that time and not one was dialled (two-computer drill,
/// 2026-11-11). The mirror case is a queue of nothing but the introducer's
/// addresses, none of which can pair with a pool in their own network group:
/// the gossiped address from elsewhere that could must get in too.
///
/// Among the places a newcomer may take: the one that has failed the most
/// dials, if any has failed, so dead addresses cannot shut new ones out; else
/// the last queued address of a source and network group the queue holds
/// twice or more. A newcomer of the scarcer sort with neither takes the last
/// address of the other sort. An equal gets that redundant place only when it
/// brings a source and network group the queue holds none of: a queue full of
/// untried addresses all in one network group would otherwise shut out the
/// one candidate from elsewhere that could complete a pair for as long as
/// none of them is dialled, and money requests would stay unanswered with a
/// usable peer in hand. `None`: the queue keeps what it has.
fn displaceable(queue: &VecDeque<Candidate>, cand: &Candidate) -> Option<usize> {
    let fresh = cand.source().is_fresh();
    let alike = queue.iter().filter(|c| c.source().is_fresh() == fresh).count();
    // The newcomer's sort is the scarcer one: its places are the other sort's.
    let scarce = alike < queue.len() - alike;
    let open = |c: &Candidate| (c.source().is_fresh() == fresh) != scarce;
    if let Some(worst) = queue.iter().filter(|c| open(c)).map(|c| c.failures).max().filter(|f| *f > 0) {
        return queue.iter().position(|c| open(c) && c.failures == worst);
    }
    let kind = |c: &Candidate| (c.source(), group_of(c.addr));
    let mut held: HashMap<(Source, Group), usize> = HashMap::new();
    for c in queue {
        *held.entry(kind(c)).or_default() += 1;
    }
    let redundant = queue.iter().rposition(|c| open(c) && held[&kind(c)] > 1);
    if scarce {
        return redundant.or_else(|| queue.iter().rposition(|c| open(c)));
    }
    if queue.iter().any(|c| kind(c) == kind(cand)) {
        return None;
    }
    redundant
}

/// Is a discovered address one the lane may dial? Only a public,
/// internet-routable one ([`crate::ipv4_is_public`], [`crate::ipv6_is_public`]:
/// the judges a presence record's addresses pass). The introducer, a
/// gossiping peer and the store name addresses the lane cannot vouch for, and
/// a loopback, LAN, link-local or carrier-grade NAT address among them would
/// have the node probe its own network, or the operator's, on a stranger's
/// word. A pin is the operator's own word: resolved and dialled by
/// [`Lane::dial_pins`], it never passes here. (A mapped IPv6 address has been
/// made its IPv4 address by [`canonical`] first; both judges reject it alike.)
fn public(addr: SocketAddr) -> bool {
    match addr.ip() {
        IpAddr::V4(ip) => crate::ipv4_is_public(ip),
        IpAddr::V6(ip) => crate::ipv6_is_public(ip),
    }
}

/// [`public`], unless the test admits every address ([`LaneState::public_only`]
/// off: its mock full nodes listen on loopback).
#[cfg(test)]
fn admitted(state: &LaneState, addr: SocketAddr) -> bool {
    !state.public_only || public(addr)
}

#[cfg(not(test))]
fn admitted(_: &LaneState, addr: SocketAddr) -> bool {
    public(addr)
}

/// What a pin says about its port, read the way [`resolve_pin`] reads it.
#[derive(Debug, PartialEq, Eq)]
enum PinPort {
    /// A bare IP or host name: it takes the network's port.
    None,
    /// `ip:port`, `[v6]:port` or `host:port`.
    Port(u16),
    /// Text after the last `:` that is not a port number, such as
    /// `host:84444` or `host:8444x`. [`resolve_pin`] adds the
    /// network's port after it, and that name never resolves.
    Unreadable,
}

fn pin_port(pin: &str) -> PinPort {
    if let Ok(addr) = pin.parse::<SocketAddr>() {
        return PinPort::Port(addr.port());
    }
    if pin.parse::<IpAddr>().is_ok() {
        return PinPort::None;
    }
    match pin.rsplit_once(':') {
        Some((host, p)) if !host.contains(':') => match p.parse::<u16>() {
            Ok(port) => PinPort::Port(port),
            Err(_) => PinPort::Unreadable,
        },
        // `[v6]:port` that did not read as an address above: [`resolve_pin`]
        // adds a second port after it, so it never resolves either.
        Some((host, _)) if host.starts_with('[') && host.ends_with(']') => PinPort::Unreadable,
        _ => PinPort::None,
    }
}

/// One startup warning for each pin that names a port other than `net`'s.
/// The port alone does not decide the network: the handshake and the
/// genesis check do, so a pin forwarded to another port can still serve
/// `net`, and the line says only that a full node of another network there
/// is refused. A pin whose port cannot be read gets its own line, since it
/// never connects. In pin-only mode with no pin on the network's port, no
/// other peer is dialed: each line then says chain writes will fail when
/// every pin's port is unreadable, and that they work only if a pin on
/// another port serves `net` otherwise. A pin without a port takes the
/// network's and never warns.
///
/// Pin-only mode with no pin at all asks nobody ([`PIN_ONLY_NO_PIN_WORDS`]):
/// the operator set it to keep the station's requests on a full node of
/// their own, so a missing or mistyped `SSF_CHIA_PEERS` must not send them
/// to public full nodes instead. One line says that every chain read and
/// write fails until a pin is named, and how to undo either setting
/// (docs/TDD/ChiaLanePrivacy.md §8).
///
/// Pure, so a test can run it for both networks.
pub fn pin_port_warnings(pins: &[String], pin_only: bool, net: &Network) -> Vec<String> {
    if pin_only && pins.is_empty() {
        return vec![format!(
            "⛓️ Chain lane: SSF_CHIA_PIN_ONLY is set, but SSF_CHIA_PEERS names no full node, so no {} full node is asked at all: every chain read and write fails until a pin is named. Name your own full node in SSF_CHIA_PEERS, or unset SSF_CHIA_PIN_ONLY to ask public full nodes.",
            net.id
        )];
    }
    let flagged: Vec<(&String, PinPort)> = pins
        .iter()
        .map(|pin| (pin, pin_port(pin)))
        .filter(|(_, port)| match port {
            PinPort::None => false,
            PinPort::Port(p) => *p != net.port,
            PinPort::Unreadable => true,
        })
        .collect();
    let stranded = pin_only && !pins.is_empty() && flagged.len() == pins.len();
    let unreachable = stranded && flagged.iter().all(|(_, port)| matches!(port, PinPort::Unreadable));
    flagged
        .into_iter()
        .map(|(pin, port)| {
            let mut line = match port {
                PinPort::Port(port) => format!(
                    "⛓️ Chain lane: the pin {pin} names port {port}, not {}'s port {}. If a full node of another network answers there, the handshake refuses it.",
                    net.id, net.port
                ),
                _ => format!("⛓️ Chain lane: the pin {pin} names a port this node cannot read, so it never connects."),
            };
            if unreachable {
                line.push_str(" SSF_CHIA_PIN_ONLY dials no other peer, so chain writes will fail.");
            } else if stranded {
                line.push_str(&format!(
                    " SSF_CHIA_PIN_ONLY dials no other peer, so chain writes work only if a pin on another port serves {}.",
                    net.id
                ));
            }
            line
        })
        .collect()
}

/// A pin as typed: `ip:port`, a bare IP (the network's port), or a host name
/// with or without a port.
pub(crate) async fn resolve_pin(pin: &str, port: u16) -> Vec<SocketAddr> {
    if let Ok(addr) = pin.parse::<SocketAddr>() {
        return vec![canonical(addr)];
    }
    if let Ok(ip) = pin.parse::<IpAddr>() {
        return vec![canonical(SocketAddr::new(ip, port))];
    }
    let has_port = pin.rsplit_once(':').is_some_and(|(host, p)| !host.contains(':') && p.parse::<u16>().is_ok());
    let target = if has_port { pin.to_string() } else { format!("{pin}:{port}") };
    match tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::lookup_host(target)).await {
        Ok(Ok(addrs)) => addrs.map(canonical).collect(),
        Ok(Err(e)) => {
            eprintln!("⛓️ chain peers: pin {pin}: {e}");
            vec![]
        }
        Err(_) => {
            eprintln!("⛓️ chain peers: pin {pin}: lookup timed out");
            vec![]
        }
    }
}

fn load_store(path: &Path) -> Vec<StoredPeer> {
    match std::fs::read(path) {
        Ok(bytes) => {
            // 🔒 A file an older build wrote was left to the umask; it names
            // the full nodes this station used. Tightened as it is read; a
            // failure is said and the peers are still taken.
            if let Err(e) = crate::private_file::tighten_private(path) {
                eprintln!("⛓️ chain peers: could not make {} readable by its owner only ({e})", path.display());
            }
            match serde_json::from_slice::<StoreFile>(&bytes) {
                Ok(file) if file.v == 1 => file.peers,
                Ok(file) => {
                    eprintln!("⛓️ chain peers: {} is version {}, which this node does not read; starting empty", path.display(), file.v);
                    vec![]
                }
                Err(e) => {
                    eprintln!("⛓️ chain peers: {} unreadable ({e}); starting empty", path.display());
                    vec![]
                }
            }
        }
        Err(_) => vec![],
    }
}

/// Write the store whole, through a temporary and a rename, owner-only on
/// Unix (`private_file::write_private_replacing`).
fn write_store(path: &Path, file: &StoreFile) -> std::io::Result<()> {
    let bytes = serde_json::to_vec_pretty(file).map_err(std::io::Error::other)?;
    crate::private_file::write_private_replacing(path, &bytes)
}

/// A listing's continuation: the height and header hash the next
/// `RequestPuzzleState` resumes from (what the full node answered last), then
/// the height the pages so far were judged at (the lowest peak among the
/// peers) and the header there, which every peer shows again before the
/// listing resumes ([`listing_on`]): a reorg above the boundary that spares
/// the boundary header would otherwise go unseen, and a coin whose spend it
/// undid, its latest change moved back before the boundary, would be on no
/// page at all, the listing finishing complete without it.
pub(crate) fn encode_cursor(height: u32, header_hash: Bytes32, knowledge: u32, knowledge_hash: Bytes32) -> String {
    format!("{height}:{header_hash}:{knowledge}:{knowledge_hash}")
}

pub(crate) fn decode_cursor(cursor: &str) -> Result<(u32, Bytes32, u32, Bytes32), ChainError> {
    let hash = |s: &str| -> Option<Bytes32> {
        let bytes: [u8; 32] = hex::decode(s).ok()?.try_into().ok()?;
        Some(Bytes32::new(bytes))
    };
    let parsed = (|| match cursor.split(':').collect::<Vec<&str>>().as_slice() {
        [height, header_hash, knowledge, knowledge_hash] => {
            Some((height.parse::<u32>().ok()?, hash(header_hash)?, knowledge.parse::<u32>().ok()?, hash(knowledge_hash)?))
        }
        _ => None,
    })();
    parsed.ok_or_else(|| ChainError::Refused(format!("listing cursor not understood: {cursor:?}")))
}

/// Coin states as the seam lists them: confirmed coins only, from
/// `min_height` up, spent ones when asked, in height then id order so two
/// peers' listings compare.
pub(crate) fn records_from(states: Vec<CoinState>, include_spent: bool, min_height: Option<u32>) -> Vec<CoinRecord> {
    let mut records: Vec<CoinRecord> = states
        .into_iter()
        .filter_map(|s| {
            let created = s.created_height?;
            if min_height.is_some_and(|min| created < min) || (!include_spent && s.spent_height.is_some()) {
                return None;
            }
            Some(CoinRecord {
                coin: s.coin,
                confirmed_block_index: created,
                spent: s.spent_height.is_some(),
                spent_block_index: s.spent_height.unwrap_or(0),
            })
        })
        .collect();
    records.sort_by(|a, b| (a.confirmed_block_index, a.coin.coin_id()).cmp(&(b.confirmed_block_index, b.coin.coin_id())));
    records.dedup_by(|a, b| a.coin == b.coin);
    records
}

/// One peer's raw answer to a listing, before the pair is judged: the coins
/// whose latest change lies in (`since`, `height`] (`height` its peak for a
/// finished listing, the page boundary otherwise; `since` the block the
/// request started after, `None` from genesis), the header hash there,
/// whether it has more to say, `knowledge`, the height the peer's view stood
/// at when it made the page (`height` for a finished page, its announced
/// peak for one cut at the item limit, which the page reaches no further
/// than; either way a peak that stood still across the request, header and
/// height alike) with the header there
/// (`knowledge_hash`), and for a coin-state lookup `pending`, the ids the
/// peer never got to.
#[derive(Debug, Clone)]
pub(crate) struct Page {
    pub states: Vec<CoinState>,
    pub height: u32,
    pub header_hash: Bytes32,
    pub finished: bool,
    pub knowledge: u32,
    pub knowledge_hash: Bytes32,
    pub since: Option<u32>,
    pub pending: Vec<Bytes32>,
}

/// What settling the peers' pages gives: the listing; the height the pages
/// were judged at (the lowest boundary among them) and the header there,
/// with the pages (by index) whose peer stands above that height and has
/// not shown the header there yet; and the height the pages were taken AS
/// OF (the lowest knowledge among them) and the header there, with the pages
/// whose peer's view stood above it and whose own boundary does not name
/// the header there (a page cut at that very height does, and is compared
/// on the spot). Each is to be asked for its header before the listing is
/// trusted, cursor or none ([`confirmed`]): two peers may share the boundary
/// header and every record while standing on different chains above the
/// boundary, and the listing is dated by the height taken as of (#271
/// review, round 18).
pub(crate) struct Settled {
    pub listing: CoinListing,
    pub at: (u32, Bytes32),
    pub unverified: Vec<usize>,
    pub knowledge_at: (u32, Bytes32),
    pub unverified_knowledge: Vec<usize>,
    /// The coins some pages list and others leave out where they would be,
    /// left out of `listing` meanwhile: only a hinted listing's
    /// ([`settle_hinted_pages`]), to be settled by their ids and their
    /// parents' spends ([`settle_disputed`]); any other verdict has none.
    pub disputed: Vec<Disputed>,
}

/// A coin some peers' pages list and others leave out where it would be
/// (a finished page, or one cut by a peer that knows no more than the
/// lowest knowledge): its record, as every page that lists it gives it, the
/// pages (by index) that list it, and those that leave it out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Disputed {
    pub record: CoinRecord,
    pub listed_by: Vec<usize>,
    pub missing_from: Vec<usize>,
}

/// Judge the peers' pages of one listing together. Two honest peers need not
/// cut a listing at the same block, nor stand at the same peak: one hits its
/// response-item limit earlier, one is a block or two ahead, and a record in
/// either gap would read as a disagreement and evict a healthy peer. A page
/// holds the coins whose latest change lies in (since, height], as the peer
/// knew them at `knowledge`; so every page is first taken as of the LOWEST
/// knowledge (coins created above it left out, spends above it not yet seen)
/// and then cut to the changes after the latest start and up to the lowest
/// height (a change the lower peak undoes falls back before the start, where
/// an earlier page already told of the coin); what remains must match, coin
/// by coin. A coin missing from a page CUT SHORT by a peer that knows more
/// than the lowest knowledge is unknown there, not absent: that peer may
/// have seen it change above the cut and kept it for a later page. Such a
/// coin is left out and the listing comes back cut short with no cursor,
/// since a cursor past it would lose the coin on that peer's word alone. Any
/// other absence is a disagreement, as is a differing record, another
/// header at the lowest height, or another header at the lowest knowledge
/// among the pages that stand there (or cut their page there); a page above
/// the lowest height is to show the header there ([`Settled::unverified`]),
/// and a page whose view stood above the lowest knowledge the header THERE
/// ([`Settled::unverified_knowledge`]), before the listing counts, cursor or
/// none, since a peer on another fork may hold the very same coins: two
/// pages may share the boundary header and every record while their peers
/// stand on different chains above the boundary, and the listing is dated
/// by the lowest knowledge. The
/// listing is complete when a page at the lowest height is finished and
/// nothing was left out above the lowest knowledge: a coin only the peer
/// ahead has seen leaves the listing INCOMPLETE (cut short, no cursor), not
/// absent, since the wallet lease takes a parked input absent from a complete
/// listing for gone. Otherwise the listing continues from the lowest height.
pub(crate) fn settle_pages(pages: &[Page], include_spent: bool, min_height: Option<u32>) -> Option<Settled> {
    settle_hinted_pages(pages, include_spent, min_height).filter(|settled| settled.disputed.is_empty())
}

/// [`settle_pages`] for a hinted listing: a coin some pages list and others
/// leave out where it would be is not a disagreement yet but
/// [`Settled::disputed`], left out of the listing until it is settled by its
/// id and its parent's spend ([`settle_disputed`]), since a full node never
/// deletes a hint row and only the nodes that took an orphaned block keep
/// its rows. Every other difference is a disagreement as in
/// [`settle_pages`]: a record two pages give otherwise above all.
pub(crate) fn settle_hinted_pages(pages: &[Page], include_spent: bool, min_height: Option<u32>) -> Option<Settled> {
    let low = pages.iter().min_by_key(|p| p.height)?;
    let (height, header_hash) = (low.height, low.header_hash);
    if pages.iter().any(|p| p.height == height && p.header_hash != header_hash) {
        return None;
    }
    let knowledge = pages.iter().map(|p| p.knowledge).min()?;
    let knowledge_hash = pages.iter().find(|p| p.knowledge == knowledge)?.knowledge_hash;
    if pages.iter().any(|p| p.knowledge == knowledge && p.knowledge_hash != knowledge_hash) {
        return None;
    }
    if names_another_header_at(pages, knowledge, knowledge_hash) {
        return None;
    }
    let since = pages.iter().filter_map(|p| p.since).max();
    let finished = pages.iter().any(|p| p.height == height && p.finished);
    let hidden = hides_a_coin(pages, knowledge);
    let lists: Vec<Vec<CoinRecord>> = pages
        .iter()
        .map(|p| {
            let states: Vec<CoinState> = as_of(p.states.clone(), knowledge)
                .into_iter()
                .filter(|s| changed_at(s) <= height && since.is_none_or(|from| changed_at(s) > from))
                .collect();
            records_from(states, include_spent, min_height)
        })
        .collect();
    let Agreement { records, left_out: unknown, one_sided: disputed } = agreed(&lists, |i, _| !pages[i].finished && pages[i].knowledge > knowledge, true)?;
    let judged_at = Some(knowledge);
    let listing = if unknown {
        CoinListing { records, truncated: true, next_cursor: None, judged_at }
    } else if !finished {
        CoinListing { records, truncated: true, next_cursor: Some(encode_cursor(height, header_hash, knowledge, knowledge_hash)), judged_at }
    } else {
        CoinListing { records, truncated: hidden, next_cursor: None, judged_at }
    };
    Some(Settled {
        listing,
        at: (height, header_hash),
        unverified: above(pages, height),
        knowledge_at: (knowledge, knowledge_hash),
        unverified_knowledge: ahead_of(pages, knowledge),
        disputed,
    })
}

/// The pages (by index) whose peer stands above `height`: to show the header
/// there before the verdict counts.
fn above(pages: &[Page], height: u32) -> Vec<usize> {
    pages.iter().enumerate().filter(|(_, p)| p.height > height).map(|(i, _)| i).collect()
}

/// The pages (by index) whose peer's view stood above `knowledge`, the
/// height the pages were taken as of, and whose boundary is not that height:
/// to show the header there before the verdict counts (a page cut at that
/// very height names the header itself, [`names_another_header_at`]).
fn ahead_of(pages: &[Page], knowledge: u32) -> Vec<usize> {
    pages.iter().enumerate().filter(|(_, p)| p.knowledge > knowledge && p.height != knowledge).map(|(i, _)| i).collect()
}

/// Does a page whose view stood above `knowledge` carry, as its boundary,
/// another header at that height than `knowledge_hash`? A disagreement found
/// without asking.
fn names_another_header_at(pages: &[Page], knowledge: u32, knowledge_hash: Bytes32) -> bool {
    pages.iter().any(|p| p.knowledge > knowledge && p.height == knowledge && p.header_hash != knowledge_hash)
}

/// [`settle_pages`] for coin-state lookups, which carry no cursor and whose
/// answers are the coins' states as the peer knew them at `knowledge`, under
/// the peak it announced there: judged as of the lowest knowledge, where the
/// peers must stand on one header (another header at that height is a
/// disagreement, and a peer above it is to show the header it serves there,
/// [`Settled::unverified`], before the lookup counts); a coin a peer never
/// got to ([`Page::pending`], its lookup capped) is unknown there, not
/// absent, and left out; cut short when any peer's lookup was, or when a
/// coin created above that knowledge had to be left out.
pub(crate) fn settle_states(pages: &[Page], include_spent: bool) -> Option<Settled> {
    let low = pages.iter().min_by_key(|p| p.height)?;
    let (height, header_hash) = (low.height, low.header_hash);
    if pages.iter().any(|p| p.height == height && p.header_hash != header_hash) {
        return None;
    }
    let knowledge = pages.iter().map(|p| p.knowledge).min()?;
    let knowledge_hash = pages.iter().find(|p| p.knowledge == knowledge)?.knowledge_hash;
    if pages.iter().any(|p| p.knowledge == knowledge && p.knowledge_hash != knowledge_hash) {
        return None;
    }
    if names_another_header_at(pages, knowledge, knowledge_hash) {
        return None;
    }
    let finished = pages.iter().all(|p| p.finished);
    let hidden = hides_a_coin(pages, knowledge);
    let lists: Vec<Vec<CoinRecord>> = pages.iter().map(|p| records_from(as_of(p.states.clone(), knowledge), include_spent, None)).collect();
    let Agreement { records, left_out: unknown, .. } = agreed(&lists, |i, id| pages[i].pending.contains(id), false)?;
    let listing = CoinListing { records, truncated: !finished || hidden || unknown, next_cursor: None, judged_at: Some(knowledge) };
    Some(Settled {
        listing,
        at: (height, header_hash),
        unverified: above(pages, height),
        knowledge_at: (knowledge, knowledge_hash),
        unverified_knowledge: ahead_of(pages, knowledge),
        disputed: vec![],
    })
}

/// What [`agreed`] makes of the peers' lists: the records every list gives
/// alike, in the first list's (height, id) order; whether any coin had to be
/// left out as unknown; and, when asked for, the one-sided coins.
struct Agreement {
    records: Vec<CoinRecord>,
    left_out: bool,
    one_sided: Vec<Disputed>,
}

/// The records every list gives alike, and whether any coin had to be left
/// out as unknown: a coin missing from list `i` is unknown when
/// `unknown(i, &id)` says so, else its absence is a difference, unless
/// `one_sided`, when the coin is left out of the records and comes back
/// [`Disputed`], with the lists that left it out. `None` on any other
/// difference, a record two lists give otherwise above all. The records keep
/// the first list's (height, id) order.
fn agreed(lists: &[Vec<CoinRecord>], unknown: impl Fn(usize, &Bytes32) -> bool, one_sided: bool) -> Option<Agreement> {
    let first = lists.first()?;
    let by_id: Vec<HashMap<Bytes32, &CoinRecord>> = lists.iter().map(|l| l.iter().map(|r| (r.coin.coin_id(), r)).collect()).collect();
    let mut ids: Vec<Bytes32> = by_id.iter().flat_map(|m| m.keys().copied()).collect();
    ids.sort_unstable();
    ids.dedup();
    let mut left_out = false;
    let mut keep: HashSet<Bytes32> = HashSet::new();
    let mut disputed: Vec<Disputed> = Vec::new();
    for id in ids {
        let mut seen: Option<&CoinRecord> = None;
        let mut everywhere = true;
        let mut listed_by: Vec<usize> = Vec::new();
        let mut missing_from: Vec<usize> = Vec::new();
        for (i, m) in by_id.iter().enumerate() {
            match m.get(&id) {
                Some(r) => {
                    match seen {
                        Some(s) if s != *r => return None,
                        _ => seen = Some(*r),
                    }
                    listed_by.push(i);
                }
                None if unknown(i, &id) => everywhere = false,
                None if one_sided => missing_from.push(i),
                None => return None,
            }
        }
        match seen {
            Some(record) if !missing_from.is_empty() => disputed.push(Disputed { record: record.clone(), listed_by, missing_from }),
            _ if everywhere => {
                keep.insert(id);
            }
            _ => left_out = true,
        }
    }
    let records = first.iter().filter(|r| keep.contains(&r.coin.coin_id())).cloned().collect();
    Some(Agreement { records, left_out, one_sided: disputed })
}

/// Does taking the pages as of `knowledge` leave a coin out that a peer has
/// seen created above it?
fn hides_a_coin(pages: &[Page], knowledge: u32) -> bool {
    pages.iter().any(|p| p.states.iter().any(|s| s.created_height.is_some_and(|h| h > knowledge)))
}

/// The height of a coin state's latest change: its spend, else its creation.
fn changed_at(s: &CoinState) -> u32 {
    s.created_height.unwrap_or(0).max(s.spent_height.unwrap_or(0))
}

/// The coin states as the chain stood at `height`: coins created above it
/// are not there yet, spends above it have not happened.
fn as_of(states: Vec<CoinState>, height: u32) -> Vec<CoinState> {
    states
        .into_iter()
        .filter(|s| !s.created_height.is_some_and(|h| h > height))
        .map(|mut s| {
            if s.spent_height.is_some_and(|h| h > height) {
                s.spent_height = None;
            }
            s
        })
        .collect()
}

/// Have every peer whose page stands above the height the pages were judged
/// at show the header there, and every peer whose view stood above the
/// height they were taken as of the header there too, before any verdict
/// counts: a peer on another
/// fork holding the very same coins would otherwise pass as agreeing, and,
/// when a cursor goes out, hand the pair one the other side rejects as a
/// reorg one request later. Another header, or none, is a disagreement; a
/// peer that does not answer leaves the verdict unanswered and is closed, so
/// it leaves the pool at the next reap and returns to the queue: a connection
/// that answers coin requests but not the header request after them would
/// otherwise stay pooled and be chosen again and again. A carrier's lone
/// answer has nobody to ask.
async fn confirmed(lane: &Lane, answers: &[(Arc<PeerConn>, Page)], settled: Settled) -> Result<Option<CoinListing>, ChainError> {
    let Settled { listing, at, unverified, knowledge_at, unverified_knowledge, .. } = settled;
    let mut checks: Vec<(usize, u32, Bytes32)> = unverified.into_iter().map(|i| (i, at.0, at.1)).collect();
    for i in unverified_knowledge {
        // One request where the two heights are one (a finished page at the
        // lowest boundary sets the knowledge there).
        if !checks.contains(&(i, knowledge_at.0, knowledge_at.1)) {
            checks.push((i, knowledge_at.0, knowledge_at.1));
        }
    }
    for (i, height, hash) in checks {
        let peer = &answers[i].0;
        match peer.request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(height)).await {
            Ok(Ok(answer)) if answer.header_block.header_hash() == hash => {}
            Ok(_) => {
                eprintln!("⛓️ chain peers: {} does not have the header at height {height} the other peers' pages stand on", peer.addr());
                return Ok(None);
            }
            Err(e) => {
                eprintln!("⛓️ chain peers: {} gave no answer to a header request ({e:#}); the connection is let go", peer.addr());
                close_later(&mut *lane.state.lock().await, peer.clone());
                return Err(ChainError::Unanswered(e));
            }
        }
    }
    Ok(Some(listing))
}

/// The peers' pages must describe views within [`MAX_PEAK_LAG`] blocks of
/// each other, as their announced peaks had to be when the pair was chosen
/// ([`Lane::pair_in_step`]): a peer can advance during a lookup, or finish a
/// page at a height it never announced, and pages that far apart are not
/// judged (taken as of the lower view, blocks of changes the lower peer never
/// saw would be undone on the other's word alone); the verdict is non-final,
/// nobody evicted.
fn in_step(pages: &[Page]) -> Result<(), ChainError> {
    let (Some(low), Some(high)) = (pages.iter().map(|p| p.knowledge).min(), pages.iter().map(|p| p.knowledge).max()) else { return Ok(()) };
    let gap = high - low;
    if gap > MAX_PEAK_LAG {
        return Err(unanswered(format!("the peers' views are {gap} blocks apart (heights {low} and {high}); the pages are not judged, non-final")));
    }
    Ok(())
}

/// Settle the peers' listing pages ([`settle_pages`]), their views in step
/// ([`in_step`]), and have the peers ahead show the header at the height
/// judged ([`confirmed`]). A listing under `hint` is settled as a hinted one
/// ([`settle_hinted_pages`]): the coins some pages list and others leave out
/// are settled after the headers, on the same peers and on the chain the
/// pages were taken as of ([`settle_disputed`]), so a pair whose pages stand
/// on two chains is let go before anything more is asked of it. A listing
/// the peers agree on costs no request more. Any other listing has no such
/// coin to settle: one would be a disagreement, never a coin left out of the
/// listing.
async fn settle_listing(
    lane: &Lane,
    answers: Vec<(Arc<PeerConn>, Page)>,
    include_spent: bool,
    min_height: Option<u32>,
    hint: Option<Bytes32>,
) -> Result<Option<CoinListing>, ChainError> {
    let pages: Vec<Page> = answers.iter().map(|(_, p)| p.clone()).collect();
    in_step(&pages)?;
    let settled = match hint {
        Some(_) => settle_hinted_pages(&pages, include_spent, min_height),
        None => settle_pages(&pages, include_spent, min_height),
    };
    let Some(mut settled) = settled else { return Ok(None) };
    let disputed = std::mem::take(&mut settled.disputed);
    let anchor = settled.knowledge_at;
    let Some(listing) = confirmed(lane, &answers, settled).await? else { return Ok(None) };
    match hint {
        _ if disputed.is_empty() => Ok(Some(listing)),
        Some(hint) => settle_disputed(lane, &answers, hint, anchor, disputed, listing).await,
        None => Ok(None),
    }
}

/// Settle the coins of a hinted listing that some peers' pages list and
/// others leave out ([`settle_hinted_pages`]), on the peers that gave the
/// pages, once they have shown their headers ([`confirmed`]), and on the
/// chain the pages were taken as of: `anchor`, the lowest knowledge among
/// the pages and the header there. A full node never deletes a hint row
/// (`hint_store.py`), and a coin's id does not depend on its memo: a coin a
/// new fork made again under another hint stays listed under the old one by
/// every node that took the orphaned block, and only by those, which anyone
/// who can compute the hint can bring about with one spend in a block that
/// happens to be orphaned. Two honest peers then differ, and neither is to
/// be let go for it. But every block a node takes files a row for each coin
/// it makes under a hint (`full_node.py`, `add_hints`), so a page that
/// leaves out a coin the chain made under the hint hid it, but for the
/// moment a 2.7.4 node's rows and coins lag the height its page is dated
/// by: it files a block's rows only after it has committed the block and
/// moved its peak, and reads that peak after it has queried its coins
/// (`request_puzzle_state`), so a finished page can lack the coins of the
/// block it is dated by; and a page cut short is dated by the node's
/// announcement, which follows the block's post-processing, while its
/// coins are the coin store's, a block ahead, so a coin spent in that block
/// has moved past the cut. So a page is held to a coin it left out only
/// when the coin was made below the height the page is dated by and, by
/// that peer's own lookup, changed nowhere above it.
///
/// One settling takes the coins of the first [`MAX_DISPUTED_PARENTS`]
/// spends that made them (a parent, at the height its children were
/// created at, in (parent, height) order) and the coins at the hint's own
/// puzzle hash, which a listing lists with no spend made under the hint, at
/// most [`MAX_DISPUTED_COINS`] coins in all, in (parent, height, id) order
/// ([`to_settle`]): the other peer's page sets how many coins are one-sided,
/// and the lookup asks for every coin taken. So:
///   1. every peer is asked for the coins taken by id, in one lookup
///      ([`lookup_on`]: asked again, once, when it is dated below the
///      anchor and the peer then announces a peak at or above it);
///   2. every peer, in one window its announced peak stands still across
///      ([`anchored`]), is asked for the spends that made the coins, one
///      request per spend, unless the lookup has told the verdict already
///      (a peer refused it, or gave a coin otherwise than the pages that
///      list it, or dated it below the anchor), and then shows it still
///      stands on the anchor's chain; nothing any peer said in either round
///      is judged before every peer's window stands: an answer from another
///      chain (a reorganisation after the lookup) would read as a
///      disagreement, or a coin made again at the same height under another
///      memo would be judged by the new fork's spend beside the old fork's
///      listing, and a fork that came during the spends and was overtaken
///      by the anchor's own chain before the headers moves the peak inside
///      the window, so the spends are asked again;
///   3. each peer must give each coin by id, as of the anchor's height, as
///      the pages that list it do: a peer that denies one, or gives another
///      record, disagrees, and so do peers one of which refuses the lookup
///      the other answers;
///   4. every spend fetched must be served alike by every peer, all of them
///      compared before anything more is made of any, whatever their order:
///      another spend, or none beside one, disagrees;
///   5. each spend the peers serve is run once, as its block ran it
///      ([`hints_made`]), and each coin taken is judged:
///        * a coin whose output in that spend a full node files under the
///          hint, or whose own puzzle hash is the hint, is kept: the chain
///          made it under the hint, so the pages that left it out hid it,
///          and each is at fault unless the lag above explains its page
///          (the coin made at or above the height the page is dated by, or
///          changed above it by that peer's lookup), when it is only logged;
///        * a coin whose spend no peer serves is left out: an honest node
///          lists a coin under a hint only once a spend on its chain made it
///          so (a reward coin carries no memo), and serves that spend, so the
///          pages that listed it are at fault;
///        * any other is a stale row: left out, nobody at fault and nothing
///          logged, since every read of the hint meets it again for the rest
///          of its era.
///
/// When the peers at fault are every peer of the pair, `Ok(None)`: a
/// disagreement, the caller lets the public peers go as for any other
/// ([`Lane::verdict`]). Otherwise the public peers among them are let go
/// ([`Lane::evict`], which spares a pin, and leaves [`Lane::note_good`]
/// nothing of theirs to keep), and, when every one-sided coin was taken,
/// the listing comes back with the kept coins in it, in height then id
/// order. Coins left untaken leave the read without a verdict: the coins
/// taken are judged all the same and the public peers at fault among them
/// let go; when none is at fault, every public peer of the pair has its
/// connection dropped (back to the queue, neither cooled for long nor
/// forgotten), a pin's never, so a lister and a hider alike leave the
/// pair, and neither can veto every read of a hint at the cost of an
/// honest connection alone.
///
/// No verdict, and nobody let go, when:
///   * a peer does not answer a round, leaves ids of the lookup unanswered,
///     after [`STATE_ROUNDS`] requests or at the first request that answers
///     none of those left ([`states_on`]; an honest node answers up to
///     100,000 ids a request to a wallet peer, `max_subscribe_response_items`,
///     far more than [`MAX_DISPUTED_COINS`]), or cannot serve its spends and
///     show its chain in one window its peak stands still across, in
///     [`PEAK_SETTLE_ATTEMPTS`] windows ([`anchored`]): each such peer is
///     silent, its connection dropped, a pin's too, as a silent peer's of
///     any request is;
///   * a peer's chain moved off the anchor ([`anchored`]): the public peers
///     whose chain moved have their connections dropped (a liar that tells
///     one story in the listing and another in the rounds pays a connection
///     for its veto), a pin's never;
///   * every peer refuses the lookup, which no honest node does: the public
///     peers' connections are dropped, a pin's never ([`answered`]);
///   * an agreed spend does not run, makes no such coin, or stands at a fork
///     whose two sides make other coins of it ([`hints_made`]): the peers and
///     the chain agree, and the fault is the reading's.
///
/// What the lane cannot tell from hiding: a node that takes several blocks
/// at once (a sync batch) files their rows after all of them, a page read
/// across two blocks taken in quick succession may lack the rows of the
/// one below its peak, and a node stopped between a block and its rows
/// never files them; a page of such a node that leaves out a coin of those
/// blocks has that node let go as a hider, where main let both peers go
/// for any one-sided coin. And a liar can leave out a coin of the block its
/// page is dated by, or give it by id spent above that block, and stay:
/// the coin is kept either way, so that changes no answer. Last, a node's
/// announcements lag the chain it answers from by its post-processing of a
/// block, so two reorganisations both inside that lag, one to a fork its
/// spends are served from and one back to the anchor's chain before its
/// headers are, move no peak the lane has heard of, and are not seen.
///
/// What one page's settling costs, at most: of each peer, 2 ×
/// [`STATE_ROUNDS`] × [`PEAK_SETTLE_ATTEMPTS`] coin-state requests for the
/// lookup, each for at most [`MAX_DISPUTED_COINS`] ids, and a wait of up to
/// [`PEAK_GRACE`] between its two tries; [`MAX_DISPUTED_PARENTS`] ×
/// [`PEAK_SETTLE_ATTEMPTS`] spend requests and 2 × [`PEAK_SETTLE_ATTEMPTS`]
/// header requests, in at most [`PEAK_SETTLE_ATTEMPTS`] windows; of the
/// lane, [`MAX_DISPUTED_PARENTS`] spend runs, of the spends of the window
/// that stood, each within the block's cost, off the async workers. A
/// hinted read pays that once per page it follows: up to
/// `chia_resolve::MAX_PAGES_PER_POLL` pages for the readers, and up to
/// `chia_faucet::MAX_FAUCET_PAGES` for the craps fairness lane, eight
/// either way. A peer listing real coins outside the hint, which no answer
/// tells from stale rows, costs a read at most that and changes no answer
/// it gives: when every such coin is taken its rows are left out, nobody
/// let go; otherwise the read has none, and every public connection of the
/// pair is dropped, its own and the other's alike, a pin's never.
async fn settle_disputed(
    lane: &Lane,
    answers: &[(Arc<PeerConn>, Page)],
    hint: Bytes32,
    anchor: (u32, Bytes32),
    disputed: Vec<Disputed>,
    mut listing: CoinListing,
) -> Result<Option<CoinListing>, ChainError> {
    let peers: Vec<Arc<PeerConn>> = answers.iter().map(|(peer, _)| peer.clone()).collect();
    let knowledge = anchor.0;
    const LOOKUP: &str = "the lookup by id of one-sided coins";

    // The coins this settling takes, and the spends that made them.
    let one_sided = disputed.len();
    let mut every_spend: Vec<(Bytes32, u32)> =
        disputed.iter().filter(|d| d.record.coin.puzzle_hash != hint).map(|d| (d.record.coin.parent_coin_info, d.record.confirmed_block_index)).collect();
    every_spend.sort_unstable();
    every_spend.dedup();
    let all_spends = every_spend.len();
    let (disputed, spends) = to_settle(disputed, hint);
    let untaken = one_sided - disputed.len();

    // 1. The coins by id.
    let ids: Vec<Bytes32> = disputed.iter().map(|d| d.record.coin.coin_id()).collect();
    let lookups = join_all(peers.iter().map(|peer| lookup_on(peer.clone(), lane.net.clone(), ids.clone(), knowledge))).await;
    // A lookup leaving ids unanswered is silence, as one with no answer is:
    // every silent peer of either kind is dropped before the read returns.
    let mut short: Vec<String> = Vec::new();
    for (peer, lookup) in peers.iter().zip(&lookups) {
        if let Ok(page) = lookup {
            if !page.pending.is_empty() {
                lane.drop_conn(peer).await;
                short.push(format!("{} answered for {} of the {} coins asked by id", peer.addr(), ids.len() - page.pending.len(), ids.len()));
            }
        }
    }
    let silent = heard(lane, &peers, LOOKUP, &lookups).await;
    if !short.is_empty() {
        let also = match &silent {
            Err(ChainError::Unanswered(e)) => format!("; and {e:#}"),
            Err(e) => format!("; and {e}"),
            Ok(()) => String::new(),
        };
        return Err(unanswered(format!(
            "coins by hint: {} while one-sided coins were settled; non-final, nobody let go, those connections dropped{also}",
            short.join("; ")
        )));
    }
    silent?;
    // Each lookup's records as of the anchor's height; `None` for one
    // refused, or dated below the anchor (a chain that moved, [`anchored`]).
    let given: Vec<Option<HashMap<Bytes32, CoinRecord>>> = lookups
        .iter()
        .map(|lookup| match lookup {
            Ok(page) if page.knowledge >= knowledge => Some(
                records_from(as_of(page.states.clone(), knowledge), true, None).into_iter().map(|r| (r.coin.coin_id(), r)).collect(),
            ),
            _ => None,
        })
        .collect();
    // Each lookup's own latest change of each coin, above the anchor too.
    let changed: Vec<HashMap<Bytes32, u32>> = lookups
        .iter()
        .map(|lookup| lookup.as_ref().map(|page| page.states.iter().map(|s| (s.coin.coin_id(), changed_at(s))).collect()).unwrap_or_default())
        .collect();
    let alike = given.iter().all(|records| records.as_ref().is_some_and(|records| disputed.iter().all(|d| records.get(&d.record.coin.coin_id()) == Some(&d.record))));

    // 2. Each peer, in one window its peak stands still across, serves the
    // spends that made them, unless the lookup has told the verdict, and
    // shows it still stands on the anchor's chain, before anything any peer
    // said is judged.
    let lookup_peaks: Vec<Option<(u32, Bytes32)>> = lookups.iter().map(|l| l.as_ref().ok().map(|page| (page.knowledge, page.knowledge_hash))).collect();
    let asked: &[(Bytes32, u32)] = if alike { &spends } else { &[] };
    let served = anchored(lane, &peers, anchor, &lookup_peaks, asked).await?;

    // 3. The lookup judged.
    let Some(_) = answered(lane, &peers, LOOKUP, lookups).await? else { return Ok(None) };
    for (peer, records) in peers.iter().zip(&given) {
        let Some(records) = records else { continue };
        if let Some(d) = disputed.iter().find(|d| records.get(&d.record.coin.coin_id()) != Some(&d.record)) {
            let id = d.record.coin.coin_id();
            match records.get(&id) {
                None => eprintln!("⛓️ chain peers: {} denies coin {id} by id, which a listing under hint {hint} gives", peer.addr()),
                Some(_) => eprintln!("⛓️ chain peers: {} gives coin {id} by id otherwise than a listing under hint {hint} does", peer.addr()),
            }
            return Ok(None);
        }
    }
    if !alike {
        // Unreached: a lookup that told the verdict was judged above.
        return Err(unanswered("coins by hint: the one-sided coins' lookup was judged without its verdict; non-final, nobody let go".to_string()));
    }

    // 4. The spends judged, every one of them compared first.
    for (j, &(parent, height)) in spends.iter().enumerate() {
        if let Some(i) = (1..served.len()).find(|&i| served[i][j] != served[0][j]) {
            eprintln!("⛓️ chain peers: {} serves the spend of {parent} at height {height} otherwise than {}", peers[i].addr(), peers[0].addr());
            return Ok(None);
        }
    }

    // 5. Each spend every peer serves run once, off the async workers: one
    // spend may hold a block's worth of CLVM, and a page may name up to
    // MAX_DISPUTED_PARENTS of them.
    let consensus = lane.net.consensus;
    let to_run: Vec<(usize, PuzzleAndSolution, u32)> =
        spends.iter().enumerate().filter_map(|(j, &(_, height))| served[0][j].clone().map(|spend| (j, spend, height))).collect();
    let runs = tokio::task::spawn_blocking(move || to_run.into_iter().map(|(j, spend, height)| (j, hints_made(&spend, height, consensus))).collect::<Vec<_>>())
        .await
        .map_err(|e| unanswered(format!("coins by hint: the spends that made one-sided coins could not be run ({e}); non-final, nobody let go")))?;
    let mut made: HashMap<(Bytes32, u32), HashMap<(Bytes32, u64), Bytes>> = HashMap::with_capacity(spends.len());
    for (j, run) in runs {
        let (parent, height) = spends[j];
        match run {
            Ok(outputs) => {
                made.insert((parent, height), outputs);
            }
            Err(e) => {
                return Err(unanswered(format!(
                    "coins by hint: the spend of {parent} at height {height} the peers serve does not tell its coins ({e:#}); non-final, nobody let go"
                )))
            }
        }
    }
    let unserved: HashSet<(Bytes32, u32)> = spends.iter().enumerate().filter(|&(j, _)| served[0][j].is_none()).map(|(_, &spend)| spend).collect();

    let mut at_fault = vec![false; peers.len()];
    let addrs = |at: &[usize]| at.iter().map(|&i| peers[i].addr().to_string()).collect::<Vec<_>>().join(", ");
    for d in disputed {
        let coin = d.record.coin;
        let spend = (coin.parent_coin_info, d.record.confirmed_block_index);
        let kept = if coin.puzzle_hash == hint {
            true
        } else if unserved.contains(&spend) {
            eprintln!(
                "⛓️ chain peers: {} listed coin {} under hint {hint}, though no peer serves the spend of its parent {} at height {} that made it, as a node listing it would; the coin is left out",
                addrs(&d.listed_by),
                coin.coin_id(),
                spend.0,
                spend.1
            );
            for &i in &d.listed_by {
                at_fault[i] = true;
            }
            continue;
        } else if let Some(outputs) = made.get(&spend) {
            match outputs.get(&(coin.puzzle_hash, coin.amount)) {
                Some(filed) => filed.as_ref() == hint.as_ref(),
                None => {
                    return Err(unanswered(format!(
                        "coins by hint: the spend the peers serve for the parent of coin {} makes no such coin; non-final, nobody let go",
                        coin.coin_id()
                    )))
                }
            }
        } else {
            // Unreached: every coin taken away from the hint's puzzle hash
            // has its spend among those fetched (`to_settle`).
            return Err(unanswered(format!("coins by hint: coin {} was taken without its spend; non-final, nobody let go", coin.coin_id())));
        };
        if kept {
            // The page left it out where it should have held it: the coin
            // made below the height the page is dated by and, by the peer's
            // own lookup, changed nowhere above it.
            let (hid, lagged): (Vec<usize>, Vec<usize>) = d.missing_from.iter().partition(|&&i| {
                let dated = answers[i].1.knowledge;
                d.record.confirmed_block_index < dated && changed[i].get(&coin.coin_id()).is_some_and(|&at| at <= dated)
            });
            if !hid.is_empty() {
                eprintln!(
                    "⛓️ chain peers: {} left coin {} out of its listing under hint {hint}, though its record and its parent's spend show the chain made it under that hint; the coin is kept",
                    addrs(&hid),
                    coin.coin_id()
                );
            }
            if !lagged.is_empty() {
                eprintln!(
                    "⛓️ chain peers: {} left coin {} out of its listing under hint {hint}, a coin of the block its page is dated by or changed above it, which a full node's own lag explains; the coin is kept, nobody held to it",
                    addrs(&lagged),
                    coin.coin_id()
                );
            }
            for i in hid {
                at_fault[i] = true;
            }
            listing.records.push(d.record);
        }
    }

    // The verdict.
    let faulty: Vec<Arc<PeerConn>> = peers.iter().zip(&at_fault).filter(|(_, at)| **at).map(|(peer, _)| peer.clone()).collect();
    if faulty.len() == peers.len() {
        return Ok(None);
    }
    lane.evict(&faulty, "its listing under a hint hid a coin the chain made under it, or listed one whose making no peer serves").await;
    if untaken > 0 {
        if faulty.is_empty() {
            for peer in peers.iter().filter(|peer| peer.source() != Source::Pin) {
                lane.drop_conn(peer).await;
            }
        }
        let past = if all_spends > MAX_DISPUTED_PARENTS {
            format!("made by {all_spends} spends, more than the {MAX_DISPUTED_PARENTS}")
        } else {
            format!("more than the {MAX_DISPUTED_COINS}")
        };
        return Err(unanswered(format!(
            "coins by hint: {one_sided} coins some peers list and others leave out, {past} one listing settles; non-final, {}",
            if faulty.is_empty() { "nobody at fault among those settled, the public peers' connections dropped" } else { "the public peers found at fault among those settled let go" }
        )));
    }
    listing.records.sort_by_key(|r| (r.confirmed_block_index, r.coin.coin_id()));
    Ok(Some(listing))
}

/// The one-sided coins one settling takes ([`settle_disputed`]), in
/// (parent, height, id) order, and the spends that made those of them away
/// from `hint`'s own puzzle hash, in (parent, height) order: every coin at
/// that puzzle hash and every coin of the first [`MAX_DISPUTED_PARENTS`]
/// spends, up to [`MAX_DISPUTED_COINS`] coins.
fn to_settle(mut disputed: Vec<Disputed>, hint: Bytes32) -> (Vec<Disputed>, Vec<(Bytes32, u32)>) {
    disputed.sort_by_key(|d| (d.record.coin.parent_coin_info, d.record.confirmed_block_index, d.record.coin.coin_id()));
    let mut spends: Vec<(Bytes32, u32)> = Vec::new();
    let mut taken: Vec<Disputed> = Vec::new();
    for d in disputed {
        if taken.len() == MAX_DISPUTED_COINS {
            break;
        }
        let spend = (d.record.coin.parent_coin_info, d.record.confirmed_block_index);
        if d.record.coin.puzzle_hash != hint && spends.last() != Some(&spend) {
            if spends.len() == MAX_DISPUTED_PARENTS {
                continue;
            }
            spends.push(spend);
        }
        taken.push(d);
    }
    (taken, spends)
}

/// [`states_on`] for a settling ([`settle_disputed`]), dated at or above
/// `knowledge`, the height the listing was taken as of, where the peer can
/// date it so. A 2.7.4 node dates a finished page by its chain's peak
/// (`request_puzzle_state`) and announces that peak to wallets only once
/// the block is post-processed (`peak_post_processing_2`), so a lookup
/// answered meanwhile is dated by its last announcement, below the
/// listing's height. Such a lookup is asked again, once, when the peer
/// announces a peak at or above `knowledge` within [`PEAK_GRACE`]; one
/// still dated below it shows a chain that moved off the listing's
/// ([`anchored`]).
async fn lookup_on(peer: Arc<PeerConn>, net: Network, ids: Vec<Bytes32>, knowledge: u32) -> Result<Page, ChainError> {
    let page = states_on(peer.clone(), net.clone(), ids.clone()).await?;
    if page.knowledge >= knowledge || peer.wait_peak_past(knowledge - 1, PEAK_GRACE).await.is_none() {
        return Ok(page);
    }
    states_on(peer, net, ids).await
}

/// What [`anchored`] finds of one peer.
enum Anchor {
    /// It stands on the anchor's chain, and the spends it served (in the
    /// order asked; `None` for one it does not serve) came from it.
    Held(Vec<Option<PuzzleAndSolution>>),
    /// Its chain moved off it: why.
    Moved(String),
    /// It did not serve the spends, or did not show where it stands.
    Silent(anyhow::Error),
}

/// The spends `spends` (a parent, at the height its children were made) of
/// each peer, served from the chain a listing was taken as of (`anchor`:
/// the lowest knowledge among its pages and the header there), and does
/// each peer still stand on that chain, after the lookup of
/// [`settle_disputed`] and before any answer of theirs is judged? Asked of
/// each peer in one window its announced peak stands still across, from
/// the first spend request to the last header answer (its peak alike
/// before and after, header and height): first the spends, every one at
/// once, then the header at the anchor's height, which must be the
/// anchor's, and, when the peak the window stands on is not the one the
/// peer's lookup page was dated by (`lookups`, from [`states_on`]; `None`
/// for a lookup refused), the header at the lookup peak's height, which
/// must still be the lookup peak's, so the chain the lookup was answered
/// from holds the listing's block too. A header hash fixes its ancestry,
/// and a peak never comes back to a block it left, since the chain it left
/// for was heavier: no peak announced inside the window, the spends came
/// from the chain the headers show, and a fork that came during the spends
/// and was overtaken by the anchor's own chain before the headers moved
/// the peak in between. A window the peak moved in is asked again, spends
/// and headers alike, up to [`PEAK_SETTLE_ATTEMPTS`] windows, and a peer
/// whose peak moves in every one is silent: a liar flapping its peak pays a
/// connection for it, and an honest node's peak seldom moves twice running
/// in a window well under a second long. A spend request with no answer is
/// silence too. A lookup page still dated below the anchor's height once
/// asked again ([`lookup_on`]) has moved off it: the peer cannot show its
/// view reached the listing's block, and is asked nothing more. At most
/// `spends.len()` spend requests and two header requests a window. What a
/// window cannot see: a node's announcements lag the chain it answers from
/// by its post-processing of a block, so two reorganisations both inside
/// that lag (a fork its spends are served from, then the anchor's chain
/// back before its headers are) move no peak the lane has heard of.
///
/// The spends each peer served in the window that stood, in the peers'
/// order, when every peer stands there. Otherwise no verdict, and nobody
/// let go: a silent peer's connection is dropped, a pin's too, as any
/// request's silent peer's is, and so is a public peer's whose chain moved,
/// a pin's never.
async fn anchored(
    lane: &Lane,
    peers: &[Arc<PeerConn>],
    anchor: (u32, Bytes32),
    lookups: &[Option<(u32, Bytes32)>],
    spends: &[(Bytes32, u32)],
) -> Result<Vec<Vec<Option<PuzzleAndSolution>>>, ChainError> {
    let checks = join_all(peers.iter().zip(lookups).map(|(peer, &lookup)| anchor_on(peer, anchor, lookup, spends))).await;
    let mut served = Vec::with_capacity(peers.len());
    let mut moved: Vec<String> = Vec::new();
    let mut silent: Vec<String> = Vec::new();
    for (peer, check) in peers.iter().zip(checks) {
        match check {
            Anchor::Held(theirs) => served.push(theirs),
            Anchor::Moved(why) => {
                if peer.source() != Source::Pin {
                    lane.drop_conn(peer).await;
                }
                moved.push(why);
            }
            Anchor::Silent(e) => {
                lane.drop_conn(peer).await;
                silent.push(format!("{}: {e:#}", peer.addr()));
            }
        }
    }
    if moved.is_empty() && silent.is_empty() {
        return Ok(served);
    }
    let mut why = Vec::new();
    if !moved.is_empty() {
        why.push(format!("the chain moved off the listing's block at height {} ({})", anchor.0, moved.join("; ")));
    }
    if !silent.is_empty() {
        why.push(format!("{} of {} peers did not show their chain, or the spends on it ({})", silent.len(), peers.len(), silent.join("; ")));
    }
    Err(unanswered(format!(
        "coins by hint: {} while one-sided coins were settled; non-final, nobody let go, the public connections that moved and every silent one dropped",
        why.join("; ")
    )))
}

/// [`anchored`] of one peer.
async fn anchor_on(peer: &Arc<PeerConn>, anchor: (u32, Bytes32), lookup: Option<(u32, Bytes32)>, spends: &[(Bytes32, u32)]) -> Anchor {
    if let Some((height, _)) = lookup.filter(|&(height, _)| height < anchor.0) {
        return Anchor::Moved(format!("{}'s lookup by id is dated at height {height}, below it", peer.addr()));
    }
    for _ in 0..PEAK_SETTLE_ATTEMPTS {
        let Some(before) = peer.peak_now() else {
            return Anchor::Silent(anyhow!("it announced no peak to show its chain by"));
        };
        // The spends first, then the headers that show the chain they came
        // from, all inside the window.
        let mut served = Vec::with_capacity(spends.len());
        for answer in join_all(spends.iter().map(|&(parent, height)| spend_on(peer.clone(), parent, height))).await {
            match answer {
                Ok(spend) => served.push(spend),
                Err(e) => return Anchor::Silent(anyhow!("it gave no answer to the spends that made one-sided coins: {e}")),
            }
        }
        let mut asks = vec![anchor];
        if let Some(lookup) = lookup.filter(|&lookup| lookup != (before.height, before.header_hash)) {
            asks.push(lookup);
        }
        let mut moved = None;
        for (height, hash) in asks {
            match peer.request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(height)).await {
                Ok(Ok(answer)) if answer.header_block.header_hash() == hash => {}
                Ok(_) => {
                    moved = Some(format!("{} no longer has the header at height {height} it stood on", peer.addr()));
                    break;
                }
                Err(e) => return Anchor::Silent(e),
            }
        }
        if peer.peak_now() == Some(before) {
            return match moved {
                None => Anchor::Held(served),
                Some(why) => Anchor::Moved(why),
            };
        }
    }
    let what = if spends.is_empty() { "its chain" } else { "its spends and its chain" };
    Anchor::Silent(anyhow!("its announced peak moved during each of {PEAK_SETTLE_ATTEMPTS} checks of {what}"))
}

/// The coins `spend` makes, by puzzle hash and amount, each with the hint a
/// full node files it under (empty for none), the spend run as the block at
/// `height`, where the coins were made, ran it ([`hints_by`]).
///
/// A fork changes the rules. A block goes by the height of the last
/// transaction block before its signage point, which lies a few blocks below
/// its own, and which its height alone does not tell. So a block at a fork's
/// height, or less than `max_sub_slot_blocks` (128, far more than lie between
/// the two) above it, may have gone by the rules of either side, and its
/// spend is run by both. What both make counts. So does what one makes
/// where the spend does not run by the other: every spend asked for here ran
/// in its block. Where both run it and make other coins, or file them under
/// other hints, there is no telling, and that is an `Err`: testnet11's second
/// hard fork, say, gives the keccak256 operator (op 62) a meaning outside the
/// softfork guard, where it returned nil before, and a spend may branch on it.
///
/// `Err`, too, when the spend does not run within the block's cost, or its
/// result is no list of conditions a block would carry.
fn hints_made(spend: &PuzzleAndSolution, height: u32, consensus: &ConsensusConstants) -> anyhow::Result<HashMap<(Bytes32, u64), Bytes>> {
    #[cfg(test)]
    {
        *SPEND_RUNS.lock().unwrap().entry(spend.solution.to_vec()).or_default() += 1;
    }
    let above = get_flags_for_height_and_constants(height, consensus);
    let below = get_flags_for_height_and_constants(height.saturating_sub(consensus.max_sub_slot_blocks), consensus);
    let made = hints_by(spend, above, consensus);
    if below == above {
        return made;
    }
    match (made, hints_by(spend, below, consensus)) {
        (Ok(after), Ok(before)) if after != before => {
            Err(anyhow!("its block stands so near a fork that the rules of either side may have run it, and they make other coins of it"))
        }
        (Ok(made), _) | (Err(_), Ok(made)) => Ok(made),
        (Err(e), Err(_)) => Err(e),
    }
}

/// What [`hints_made`] says of `spend` run by the rules `flags` name, those
/// block validation runs a block's spends and parses their conditions under
/// (`get_flags_for_height_and_constants`): `clvmr::run_program` under
/// `ChiaDialect::new(flags)`, at most the block's cost
/// (`max_block_cost_clvm`), and each CREATE_COIN parsed under the same flags
/// (`chia_consensus::conditions::parse_args`, the parse the full node's hint
/// store is filled from, `hint_management.py`): the hint is the first element
/// of its memos when that is an atom of 32 bytes or fewer, whatever follows
/// it. Never a wallet's run: `chia_sdk_types::run_puzzle` enables keccak256
/// outside the guard at every height (and runs the debug dialect in debug
/// builds), so a spend branching on that operator would make its output with
/// one first memo for the lane and another for the node's hint store.
///
/// The readers' memo parse ([`crate::chia_resolve::created_coins`]) reads
/// no memo where the list does not read as atoms throughout, nor an output
/// whose CREATE_COIN takes more arguments than the memos, which a block may
/// carry; the listing is the full node's, so the lane judges a row by the
/// full node's rule.
fn hints_by(spend: &PuzzleAndSolution, flags: ConsensusFlags, consensus: &ConsensusConstants) -> anyhow::Result<HashMap<(Bytes32, u64), Bytes>> {
    use chia_consensus::validation_error::{first, next, rest};
    let mut a = Allocator::new();
    let puzzle = spend.puzzle_reveal.to_clvm(&mut a).map_err(|e| anyhow!("the puzzle reveal: {e:?}"))?;
    let solution = spend.solution.to_clvm(&mut a).map_err(|e| anyhow!("the solution: {e:?}"))?;
    let Reduction(_, mut conditions) = run_program(&mut a, &ChiaDialect::new(flags.to_clvm_flags()), puzzle, solution, consensus.max_block_cost_clvm)
        .map_err(|e| anyhow!("the puzzle does not run: {e:?}"))?;
    let mut made = HashMap::new();
    let invalid = |e: chia_consensus::validation_error::ValidationErr| anyhow!("its conditions: {e:?}");
    while let Some((condition, more)) = next(&a, conditions).map_err(invalid)? {
        conditions = more;
        if parse_opcode(&a, first(&a, condition).map_err(invalid)?, flags) != Some(CREATE_COIN) {
            continue;
        }
        let Condition::CreateCoin(puzzle_hash, amount, hint) = parse_args(&a, rest(&a, condition).map_err(invalid)?, CREATE_COIN, flags).map_err(invalid)? else {
            continue;
        };
        let puzzle_hash = Bytes32::new(<[u8; 32]>::try_from(a.atom(puzzle_hash).as_ref())?);
        if made.insert((puzzle_hash, amount), Bytes::new(a.atom(hint).as_ref().to_vec())).is_some() {
            return Err(anyhow!("it makes the coin of puzzle hash {puzzle_hash} and amount {amount} twice"));
        }
    }
    Ok(made)
}

/// How many times [`hints_made`] has run each spend, by its solution's
/// bytes (tests: a settling runs each spend once, however many coins it
/// made).
#[cfg(test)]
pub(crate) static SPEND_RUNS: std::sync::LazyLock<std::sync::Mutex<HashMap<Vec<u8>, usize>>> = std::sync::LazyLock::new(Default::default);

/// Every peer that gave no answer to one more request of a settling
/// ([`settle_disputed`]) has its connection dropped, each one, a pin's too,
/// as [`Lane::verdict`] drops a silent peer of the request itself: no
/// verdict when there is one.
async fn heard<T>(lane: &Lane, peers: &[Arc<PeerConn>], what: &str, results: &[Result<T, ChainError>]) -> Result<(), ChainError> {
    let mut silences = Vec::new();
    for (peer, result) in peers.iter().zip(results) {
        if let Err(ChainError::Unanswered(e)) = result {
            lane.drop_conn(peer).await;
            silences.push(format!("{}: {e:#}", peer.addr()));
        }
    }
    if silences.is_empty() {
        return Ok(());
    }
    Err(unanswered(format!(
        "coins by hint: {} of {} peers gave no answer to {what} ({}); non-final, nobody let go",
        silences.len(),
        peers.len(),
        silences.join("; ")
    )))
}

/// The answers the peers give one more request of a settling
/// ([`settle_disputed`]), judged as [`Lane::verdict`] judges theirs to the
/// request itself: a peer that does not answer is silent ([`heard`]), and
/// there is no verdict; some refusing what others answer is a split verdict
/// (`Ok(None)`: the caller lets the public peers go); every one refusing, as
/// no honest node refuses these, is no verdict, the public peers'
/// connections dropped, a pin's never (a pin dropped is dialled again at
/// once, into the same pair); otherwise the answers, in the peers' order.
async fn answered<T>(lane: &Lane, peers: &[Arc<PeerConn>], what: &str, results: Vec<Result<T, ChainError>>) -> Result<Option<Vec<T>>, ChainError> {
    heard(lane, peers, what, &results).await?;
    let mut oks = Vec::new();
    let mut refusals = Vec::new();
    for (peer, result) in peers.iter().zip(results) {
        match result {
            Ok(v) => oks.push(v),
            Err(ChainError::Refused(why)) => refusals.push(format!("{}: {why}", peer.addr())),
            // None is left (heard).
            Err(ChainError::Unanswered(e)) => return Err(ChainError::Unanswered(e)),
        }
    }
    if refusals.is_empty() {
        return Ok(Some(oks));
    }
    if oks.is_empty() {
        for peer in peers.iter().filter(|peer| peer.source() != Source::Pin) {
            lane.drop_conn(peer).await;
        }
        return Err(unanswered(format!(
            "coins by hint: every peer refused {what} ({}); non-final, nobody let go, the public peers' connections dropped",
            refusals.join("; ")
        )));
    }
    eprintln!("⛓️ chain peers: {what} refused by some peers and answered by others ({})", refusals.join("; "));
    Ok(None)
}

/// [`settle_listing`] for coin-state lookups ([`settle_states`]).
async fn settle_names(lane: &Lane, answers: Vec<(Arc<PeerConn>, Page)>, include_spent: bool) -> Result<Option<CoinListing>, ChainError> {
    let pages: Vec<Page> = answers.iter().map(|(_, p)| p.clone()).collect();
    in_step(&pages)?;
    let Some(settled) = settle_states(&pages, include_spent) else { return Ok(None) };
    confirmed(lane, &answers, settled).await
}

/// One peer's listing under `keys` (puzzle hashes, read as hints too when
/// `hinted`): `RequestPuzzleState` from `cursor`, else from the block before
/// `min_height` (its header fetched first, so a watcher's incremental scan
/// asks only for what changed since; the peer rejecting that start as a
/// reorg sends the listing back to genesis), else from genesis. ONE protocol
/// page: a peer with more to say leaves the listing cut short with a cursor,
/// and the caller's page budget (`chia_resolve::MAX_PAGES_PER_POLL`,
/// `chia_faucet::MAX_FAUCET_PAGES`, `chia_publish::MAX_RECONCILE_PAGES`)
/// decides how far to follow; no second budget hides beneath it. The page
/// comes back raw, spent coins included: [`settle_pages`] judges the peers'
/// pages together and filters afterwards.
async fn listing_on(
    peer: Arc<PeerConn>,
    net: Network,
    keys: Vec<Bytes32>,
    hinted: bool,
    min_height: Option<u32>,
    cursor: Option<String>,
) -> Result<Page, ChainError> {
    let mut from_header = false;
    let mut anchor: Option<(u32, Bytes32)> = None;
    let (mut previous, mut header_hash) = match cursor {
        None => match min_height {
            Some(min) if min > 0 => match start_before(&peer, min).await {
                Some(start) => {
                    from_header = true;
                    start
                }
                None => (None, net.genesis),
            },
            _ => (None, net.genesis),
        },
        Some(cursor) => {
            let (height, hash, knowledge, knowledge_hash) = decode_cursor(&cursor)?;
            anchor = Some((knowledge, knowledge_hash));
            (Some(height), hash)
        }
    };
    // Spent coins are always asked for: the pages are judged as of one
    // height, and a peer ahead of it would otherwise hide a coin spent in the
    // gap that the other peer still lists. The caller's choice is applied by
    // [`settle_pages`].
    let filters = CoinStateFilters::new(true, true, hinted, 0);
    let mut attempts = 0;
    let page = loop {
        let before = peer.peak_now();
        let page = peer
            .request_fallible::<RespondPuzzleState, RejectPuzzleState, _>(RequestPuzzleState::new(
                keys.clone(),
                previous,
                header_hash,
                filters.clone(),
                false,
            ))
            .await
            .map_err(ChainError::Unanswered)?;
        if let Some((knowledge, knowledge_hash)) = anchor {
            // The pages before this one were judged as of `knowledge`. A reorg
            // above the boundary since then, the boundary header surviving,
            // would have this page list the changes past the boundary on the
            // new chain, where a coin whose spend the reorg undid has its
            // latest change back before the boundary: on no page at all, the
            // listing finishing complete without it. So the peer shows the
            // header at that height, asked AFTER the page and inside the peak
            // bracket below, so a reorg during any attempt is seen (a check
            // before the page alone would miss one landing between the two);
            // another header, or none, and the listing is refused, to start
            // over.
            match peer.request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(knowledge)).await {
                Ok(Ok(answer)) if answer.header_block.header_hash() == knowledge_hash => {}
                Ok(_) => {
                    return Err(ChainError::Refused(format!(
                        "the chain reorganised above the listing's cursor (height {}): {} no longer has the header at {knowledge} the earlier pages were judged under; the listing starts over",
                        previous.unwrap_or(0),
                        peer.addr()
                    )))
                }
                Err(e) => return Err(ChainError::Unanswered(e)),
            }
        }
        match page {
            Ok(page) => {
                // The peer's announced peak must stand still across the
                // request, header and height alike, finished page or not. A
                // page cut at the item limit says nothing about how far the
                // peer's view reached; its announced peak does, if it stood
                // still (an announcement landing between the answer and this
                // line would date the page a block late; a new block at the
                // same height would mix two chains into one page). A finished
                // page is dated by the peer's own word, the peak it names, and
                // needs no announcement. A 2.7.4 node queries its coins first
                // and reads that peak after (`request_puzzle_state`), and
                // announces a block to wallets only once it has
                // post-processed it, filing its hint rows among the rest: so a
                // finished page can lack the coins, or the hint rows, of the
                // block it is dated by, which no bracket of announcements
                // shows ([`settle_disputed`] holds no page to a coin of that
                // block). A peak that moved during the request may have put
                // another chain's coins under the header named, and the page
                // is asked for again.
                let after = peer.peak_now();
                if before == after {
                    match after {
                        _ if page.is_finished => {
                            break Page {
                                knowledge: page.height,
                                knowledge_hash: page.header_hash,
                                states: page.coin_states,
                                height: page.height,
                                header_hash: page.header_hash,
                                finished: true,
                                since: previous,
                                pending: vec![],
                            };
                        }
                        Some(peak) if page.height <= peak.height => {
                            break Page {
                                states: page.coin_states,
                                height: page.height,
                                header_hash: page.header_hash,
                                finished: false,
                                knowledge: peak.height,
                                knowledge_hash: peak.header_hash,
                                since: previous,
                                pending: vec![],
                            };
                        }
                        // The page reaches past the peak announced: the peer
                        // answered from a block its announcement has not
                        // reached here yet (it follows on the same connection,
                        // a moment behind). Dated by the stale announcement, a
                        // coin created between the two would be left out as
                        // of it while a cursor at the boundary passed it for
                        // good, and a funded wallet would read as empty. The
                        // page is asked for again once the announcement has
                        // caught up (#271 review, round 18).
                        Some(_) => {}
                        None => return Err(unanswered(format!("{} announced no peak to date its listing by", peer.addr()))),
                    }
                }
                attempts += 1;
                if attempts >= PEAK_SETTLE_ATTEMPTS {
                    return Err(unanswered(format!(
                        "{}: its announced peak moved, or lay below its own page, during each of {attempts} listing requests",
                        peer.addr()
                    )));
                }
            }
            Err(reject) if from_header && reject.reason == RejectStateReason::Reorg => {
                // The block before `min_height` is not on the peer's chain any
                // more: the listing starts over from genesis, once.
                from_header = false;
                previous = None;
                header_hash = net.genesis;
            }
            Err(reject) => return Err(ChainError::Refused(format!("coin listing rejected: {:?}", reject.reason))),
        }
    };
    Ok(page)
}

/// Where an incremental listing starts: the block before `min_height` and its
/// header hash as the peer serves it, or `None` (start from genesis) when the
/// peer will not serve it.
async fn start_before(peer: &Arc<PeerConn>, min_height: u32) -> Option<(Option<u32>, Bytes32)> {
    let before = min_height.checked_sub(1)?;
    match peer.request_fallible::<RespondBlockHeader, RejectHeaderRequest, _>(RequestBlockHeader::new(before)).await {
        Ok(Ok(answer)) => Some((Some(before), answer.header_block.header_hash())),
        _ => None,
    }
}

/// One peer's states for the coins named. The peer echoes the ids it answered
/// for (a request is capped at its response-item limit); the rest are asked
/// again, and a lookup still short after [`STATE_ROUNDS`] requests, or one the
/// peer makes no progress on, is cut short with no cursor, which every caller
/// treats as incomplete (the wallet lease keeps its coins parked); the ids it
/// never got to travel as [`Page::pending`], unknown rather than absent when
/// the peers' answers are judged.
async fn states_on(peer: Arc<PeerConn>, net: Network, names: Vec<Bytes32>) -> Result<Page, ChainError> {
    let mut seen: HashSet<Bytes32> = HashSet::new();
    let names: Vec<Bytes32> = names.into_iter().filter(|id| seen.insert(*id)).collect();
    let mut attempts = 0;
    loop {
        // The answers are dated by the peer's announced peak, which must stand
        // still across the whole lookup, header and height alike: an
        // announcement landing between an answer and its reading would date
        // older states a block too late, and a new block at the same height
        // would mix two chains into one snapshot.
        let Some(before) = peer.peak_now() else {
            return Err(unanswered(format!("{} announced no peak to date its coin states by", peer.addr())));
        };
        let mut wanted = names.clone();
        let mut states: Vec<CoinState> = Vec::new();
        let mut finished = false;
        for _ in 0..STATE_ROUNDS {
            let answer = peer
                .request_fallible::<RespondCoinState, RejectCoinState, _>(RequestCoinState::new(wanted.clone(), None, net.genesis, false))
                .await
                .map_err(ChainError::Unanswered)?;
            let answer = match answer {
                Ok(answer) => answer,
                Err(reject) => return Err(ChainError::Refused(format!("coin states rejected: {:?}", reject.reason))),
            };
            let echoed: HashSet<Bytes32> = answer.coin_ids.iter().copied().collect();
            states.extend(answer.coin_states);
            let left = wanted.len();
            wanted.retain(|id| !echoed.contains(id));
            if wanted.is_empty() {
                finished = true;
                break;
            }
            if wanted.len() == left {
                // No progress: the peer answers for none of what is left.
                break;
            }
        }
        if peer.peak_now() == Some(before) {
            return Ok(Page {
                states,
                height: before.height,
                header_hash: before.header_hash,
                finished,
                knowledge: before.height,
                knowledge_hash: before.header_hash,
                since: None,
                pending: wanted,
            });
        }
        attempts += 1;
        if attempts >= PEAK_SETTLE_ATTEMPTS {
            return Err(unanswered(format!("{}: its peak moved during each of {attempts} coin-state lookups", peer.addr())));
        }
    }
}

/// One peer's puzzle reveal and solution for a spend.
async fn spend_on(peer: Arc<PeerConn>, coin_id: Bytes32, height: u32) -> Result<Option<PuzzleAndSolution>, ChainError> {
    let answer = peer
        .request_fallible::<RespondPuzzleSolution, RejectPuzzleSolution, _>(RequestPuzzleSolution::new(coin_id, height))
        .await
        .map_err(ChainError::Unanswered)?;
    Ok(answer.ok().map(|r| PuzzleAndSolution { puzzle_reveal: r.response.puzzle, solution: r.response.solution }))
}

/// The first transaction block one peer's headers show from height `from` to
/// `to`, with its header hash, so two peers agree only on the same block.
/// They are asked for by range, a few at a time, as the dial asks for the
/// newest ones that carry a time (`check_tip` in `chia_peer.rs`).
async fn transaction_block_on(peer: Arc<PeerConn>, from: u32, to: u32) -> Result<Option<(u32, Bytes32)>, ChainError> {
    let to = to.min(from.saturating_add(TRANSACTION_BLOCK_WITHIN - 1));
    let mut start = from;
    while start <= to {
        let end = to.min(start.saturating_add(HEADERS_AT_ONCE - 1));
        let headers = peer
            .request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(start, end, false))
            .await
            .map_err(ChainError::Unanswered)?
            .map_err(|_| unanswered(format!("{} would not serve the headers from {start} to {end}", peer.addr())))?
            .header_blocks;
        if let Some((height, header)) = (start..=end).zip(&headers).find(|(_, header)| header.foliage_transaction_block.is_some()) {
            return Ok(Some((height, header.header_hash())));
        }
        let Some(next) = end.checked_add(1) else { break };
        start = next;
    }
    Ok(None)
}

impl ChainAccess for PeerLane {
    fn coin_records_by_hint(
        &self,
        hint: Bytes32,
        start_height: Option<u32>,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let net = self.lane.net.clone();
        async move {
            let lane = &*self.lane;
            lane.ask_by(
                "coins by hint",
                self.trust,
                move |peer| listing_on(peer, net.clone(), vec![hint], true, start_height, cursor.clone()),
                move |answers| settle_listing(lane, answers, include_spent, start_height, Some(hint)),
            )
            .await
        }
    }

    fn coin_records_by_puzzle_hash(
        &self,
        puzzle_hash: Bytes32,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let net = self.lane.net.clone();
        async move {
            let lane = &*self.lane;
            lane.ask_by(
                "coins by puzzle hash",
                self.trust,
                move |peer| listing_on(peer, net.clone(), vec![puzzle_hash], false, None, cursor.clone()),
                move |answers| settle_listing(lane, answers, include_spent, None, None),
            )
            .await
        }
    }

    fn coin_records_by_names(
        &self,
        names: Vec<Bytes32>,
        include_spent: bool,
        _cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let net = self.lane.net.clone();
        async move {
            let lane = &*self.lane;
            lane.ask_by(
                "coins by id",
                self.trust,
                move |peer| states_on(peer, net.clone(), names.clone()),
                move |answers| settle_names(lane, answers, include_spent),
            )
            .await
        }
    }

    fn puzzle_and_solution(
        &self,
        coin_id: Bytes32,
        height: u32,
    ) -> impl Future<Output = Result<Option<PuzzleAndSolution>, ChainError>> + Send {
        async move { self.lane.ask("puzzle and solution", self.trust, move |peer| spend_on(peer, coin_id, height)).await }
    }

    fn peak_height(&self) -> impl Future<Output = Result<u32, ChainError>> + Send {
        async move { self.lane.peak(self.trust).await }
    }

    fn transaction_block(&self, from: u32, to: u32) -> impl Future<Output = Result<Option<u32>, ChainError>> + Send {
        async move {
            let found = self.lane.ask("transaction block", self.trust, move |peer| transaction_block_on(peer, from, to)).await?;
            Ok(found.map(|(height, _)| height))
        }
    }

    fn spend_live(&self, bundle: SpendBundle) -> impl Future<Output = Result<bool, ChainError>> + Send {
        async move { live_verdict(&self.lane.acks(bundle).await?) }
    }

    fn push_tx(&self, bundle: SpendBundle) -> impl Future<Output = Result<(), ChainError>> + Send {
        async move { push_verdict(&self.lane.acks(bundle).await?) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chia_peer::mock::{header_at, headers_by_range, reply, spawn, spawn_as, spawn_on, Handler, MockNode};
    use crate::chia_peer::{tls_client_config, DIAL_TIMEOUT};
    use chia_protocol::{Coin, Message, NewPeakWallet, NodeType, Program, PuzzleSolutionResponse, TimestampedPeerInfo};
    use chia_traits::Streamable;
    use std::sync::{LazyLock, Mutex};

    fn genesis() -> Bytes32 {
        Bytes32::new([7u8; 32])
    }

    fn net() -> Network {
        Network {
            id: "mocknet".to_string(),
            genesis: genesis(),
            port: 0,
            introducers: vec![],
            consensus: &chia_sdk_types::TESTNET11_CONSTANTS,
            hard_fork2: None,
            stale_after: None,
        }
    }

    static TLS: LazyLock<Arc<rustls::ClientConfig>> = LazyLock::new(|| tls_client_config().unwrap());

    fn coin(seed: u8) -> Coin {
        Coin::new(Bytes32::new([seed; 32]), Bytes32::new([seed.wrapping_add(1); 32]), u64::from(seed))
    }

    fn state(seed: u8, created: u32, spent: Option<u32>) -> CoinState {
        CoinState::new(coin(seed), spent, Some(created))
    }

    /// A full node answering listings with `states`, spends with a fixed
    /// reveal, pushes with `ack` (status, error), headers above 0 with the
    /// deterministic header at that height, and gossip with `gossip`.
    fn node(states: Vec<CoinState>, ack: (u8, Option<&'static str>), gossip: Vec<SocketAddr>) -> Handler {
        Arc::new(move |m: &Message| match m.msg_type {
            chia_protocol::ProtocolMessageTypes::RequestPuzzleState => {
                let req = RequestPuzzleState::from_bytes(&m.data).unwrap();
                vec![reply(&RespondPuzzleState::new(req.puzzle_hashes, 100, header_at(100, genesis()).header_hash(), true, states.clone()))]
            }
            chia_protocol::ProtocolMessageTypes::RequestCoinState => {
                let req = RequestCoinState::from_bytes(&m.data).unwrap();
                let named: Vec<CoinState> = states.iter().filter(|s| req.coin_ids.contains(&s.coin.coin_id())).cloned().collect();
                vec![reply(&RespondCoinState::new(req.coin_ids, named))]
            }
            chia_protocol::ProtocolMessageTypes::RequestPuzzleSolution => {
                let req = RequestPuzzleSolution::from_bytes(&m.data).unwrap();
                vec![reply(&RespondPuzzleSolution::new(PuzzleSolutionResponse::new(
                    req.coin_name,
                    req.height,
                    Program::from(vec![0x80u8]),
                    Program::from(vec![0x80u8]),
                )))]
            }
            chia_protocol::ProtocolMessageTypes::SendTransaction => {
                let tx = SendTransaction::from_bytes(&m.data).unwrap();
                vec![reply(&TransactionAck::new(tx.transaction.name(), ack.0, ack.1.map(String::from)))]
            }
            chia_protocol::ProtocolMessageTypes::RequestBlockHeader => {
                let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                vec![reply(&RespondBlockHeader::new(header_at(req.height, genesis())))]
            }
            chia_protocol::ProtocolMessageTypes::RequestPeers => vec![reply(&RespondPeers::new(
                gossip.iter().map(|a| TimestampedPeerInfo::new(a.ip().to_string(), a.port(), 1)).collect(),
            ))],
            _ => vec![],
        })
    }

    async fn full_node(states: Vec<CoinState>, ack: (u8, Option<&'static str>), peak: Option<Peak>) -> MockNode {
        spawn("mocknet", NodeType::FullNode, genesis(), peak, node(states, ack, vec![])).await
    }

    fn peak_at(height: u32) -> Peak {
        Peak { height, header_hash: header_at(height, genesis()).header_hash() }
    }

    /// A full node that honours `previous_height`: the coins changed after
    /// it, cut at `boundary` while that lies ahead (an unfinished page, named
    /// by `boundary_hash` when given: a node on another fork), else through
    /// height 100, finished.
    fn paged(states: Vec<CoinState>, boundary: Option<u32>, boundary_hash: Option<Bytes32>) -> Handler {
        paged_to(states, 100, boundary, boundary_hash)
    }

    /// [`paged`] for a node whose chain ends at `top`.
    fn paged_to(states: Vec<CoinState>, top: u32, boundary: Option<u32>, boundary_hash: Option<Bytes32>) -> Handler {
        let base = node(states.clone(), (1, None), vec![]);
        Arc::new(move |m: &Message| {
            if m.msg_type != chia_protocol::ProtocolMessageTypes::RequestPuzzleState {
                return base(m);
            }
            let req = RequestPuzzleState::from_bytes(&m.data).unwrap();
            let since = req.previous_height.unwrap_or(0);
            let changed = |s: &CoinState| s.created_height.unwrap_or(0).max(s.spent_height.unwrap_or(0));
            let cut = boundary.filter(|b| *b > since).unwrap_or(top);
            let page: Vec<CoinState> = states.iter().filter(|s| changed(s) > since && changed(s) <= cut).cloned().collect();
            let hash = boundary_hash.filter(|_| Some(cut) == boundary).unwrap_or_else(|| header_at(cut, genesis()).header_hash());
            vec![reply(&RespondPuzzleState::new(req.puzzle_hashes, cut, hash, cut == top, page))]
        })
    }

    /// A full node answering a coin-state request for its first `cap` ids only.
    fn capped(states: Vec<CoinState>, cap: usize) -> Handler {
        let base = node(states.clone(), (1, None), vec![]);
        Arc::new(move |m: &Message| {
            if m.msg_type != chia_protocol::ProtocolMessageTypes::RequestCoinState {
                return base(m);
            }
            let req = RequestCoinState::from_bytes(&m.data).unwrap();
            let ids: Vec<Bytes32> = req.coin_ids.iter().take(cap).copied().collect();
            let named: Vec<CoinState> = states.iter().filter(|s| ids.contains(&s.coin.coin_id())).cloned().collect();
            vec![reply(&RespondCoinState::new(ids, named))]
        })
    }

    /// How many headers a mock node was asked for: one at connect (the genesis
    /// binding at height 0), then one per header it had to show.
    fn headers_asked(node: &MockNode) -> usize {
        node.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestBlockHeader).count()
    }

    fn lane(seeds: Vec<(SocketAddr, Source)>, pins: Vec<String>, pin_only: bool, store: Option<PathBuf>) -> Arc<Lane> {
        Arc::new(Lane::new(net(), pins, pin_only, store).with_candidates(seeds).with_tls(TLS.clone()))
    }

    fn temp_store(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ssf-chia-peers-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join(STORE_FILE)
    }

    fn bundle() -> SpendBundle {
        SpendBundle::new(vec![], chia_bls::G2Element::default())
    }

    /// A loopback address that accepts a connection and then says nothing:
    /// a dial of it waits the connect timeout out, as a dial of an
    /// unresponsive public peer would. The count is of connections accepted.
    async fn black_hole() -> (SocketAddr, Arc<std::sync::atomic::AtomicUsize>, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let accepted = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = accepted.clone();
        let keeper = tokio::spawn(async move {
            let mut held = Vec::new();
            loop {
                let Ok((socket, _)) = listener.accept().await else { break };
                held.push(socket);
                count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            }
        });
        (addr, accepted, keeper)
    }

    /// The pool lock is not held across a dial: a money read short of its
    /// second peer, waiting on a gossiped address that accepts and then says
    /// nothing, does not keep a presence read from the live peer the pool
    /// already has.
    #[tokio::test]
    async fn a_presence_read_is_answered_while_a_money_read_is_out_dialling() {
        let (hole, accepted, keeper) = black_hole().await;
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![], (1, None), vec![hole])).await;
        let lane = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        assert_eq!(lane.peak(Trust::Carrier).await.unwrap(), 100, "the presence peer is connected");
        let money = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.peak(Trust::Agreed).await })
        };
        // The money read is out dialling once the black hole holds its connection.
        let waited = tokio::time::timeout(Duration::from_secs(5), async {
            while accepted.load(std::sync::atomic::Ordering::SeqCst) == 0 {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await;
        assert!(waited.is_ok(), "the money read dialled the gossiped address");
        let presence = tokio::time::timeout(Duration::from_secs(3), lane.peak(Trust::Carrier)).await;
        assert_eq!(presence.expect("answered while the money read is out dialling").unwrap(), 100);
        assert!(!money.is_finished(), "the money read is still waiting on its dial");
        money.abort();
        keeper.abort();
    }

    /// A coin lookup is dated by the lowest height among the answering peers,
    /// so a caller can tell a listing judged below where it saw a coin
    /// confirmed (the wallet lease frees nothing on such a listing's silence)
    /// from one judged above it.
    #[tokio::test]
    async fn a_coin_lookup_is_dated_by_the_peers_lowest_height() {
        let a = full_node(vec![], (1, None), Some(peak_at(95))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert!(got.records.is_empty() && !got.truncated, "neither peer knows the coin: a complete, empty listing");
        assert_eq!(got.judged_at, Some(95), "dated by the lower peer's height");
    }

    /// The first transaction block of a range is the one both peers' headers
    /// show there, asked for eight at a time from the start of the range and
    /// no further than a stretch that surely holds one
    /// ([`TRANSACTION_BLOCK_WITHIN`], two sub-slots' blocks by Chia's own
    /// limit). Peers that show different ones are no verdict.
    #[tokio::test]
    async fn a_transaction_block_counts_when_both_peers_show_the_same_one() {
        for consensus in [&*chia_sdk_types::TESTNET11_CONSTANTS, &*chia_sdk_types::MAINNET_CONSTANTS] {
            assert_eq!(TRANSACTION_BLOCK_WITHIN, 2 * consensus.max_sub_slot_blocks);
        }
        let every = |nth: u32| -> Handler {
            let headers = headers_by_range(2_000, move |height| (height % nth == 0).then_some(1));
            let rest = node(vec![], (1, None), vec![]);
            Arc::new(move |m: &Message| if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeaders { headers(m) } else { rest(m) })
        };
        let spawned = |nth: u32| spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(2_000)), every(nth));
        let asked = |node: &MockNode| node.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestBlockHeaders).count();

        let (a, b) = (spawned(300).await, spawned(300).await);
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        assert_eq!(money.transaction_block(1_197, 2_000).await.unwrap(), Some(1_200), "in the first eight");
        assert_eq!((asked(&a), asked(&b)), (1, 1));
        assert_eq!(money.transaction_block(1_000, 2_000).await.unwrap(), Some(1_200), "in the twenty-sixth");
        assert_eq!((asked(&a), asked(&b)), (27, 27));
        assert_eq!(money.transaction_block(1_201, 1_499).await.unwrap(), None, "none before the next");
        assert_eq!(money.transaction_block(1_501, 2_000).await.unwrap(), None, "none within the stretch looked at");
        assert_eq!((asked(&a), asked(&b)), (91, 91), "two stretches of 256 blocks, eight at a time");
        assert_eq!(money.transaction_block(5, 4).await.unwrap(), None, "no block to ask for");
        assert_eq!((asked(&a), asked(&b)), (91, 91));

        let (c, d) = (spawned(300).await, spawned(299).await);
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let err = PeerLane::new(lane_cd, Trust::Agreed).transaction_block(1_190, 2_000).await.unwrap_err();
        assert!(matches!(&err, ChainError::Unanswered(e) if e.to_string().contains("disagree")), "{err}");
    }

    /// A loopback address no full node answers at: every connection is closed
    /// the moment it is accepted, so a dial fails at once. The listener stays
    /// bound for the test's duration (the task holds it), so the port cannot
    /// be handed to another test's mock node meanwhile, which a port merely
    /// bound and released could be.
    async fn closed() -> SocketAddr {
        vacancy().await.addr
    }

    /// A [`closed`] address a mock node can take over later (a pin coming
    /// back up): [`Vacancy::release`] drops the listener an instant before the
    /// mock binds the same address.
    struct Vacancy {
        addr: SocketAddr,
        keeper: tokio::task::JoinHandle<()>,
    }

    impl Vacancy {
        async fn release(self) -> SocketAddr {
            self.keeper.abort();
            let _ = self.keeper.await;
            self.addr
        }
    }

    async fn vacancy() -> Vacancy {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let keeper = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                drop(stream);
            }
        });
        Vacancy { addr, keeper }
    }

    #[tokio::test]
    async fn two_agreeing_peers_make_a_final_listing_and_are_remembered() {
        let states = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)];
        let a = full_node(states.clone(), (1, None), Some(peak_at(100))).await;
        let b = full_node(states, (1, None), Some(peak_at(100))).await;
        let store = temp_store("agree");
        let _ = std::fs::remove_file(&store);
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, Some(store.clone()));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_hint(Bytes32::new([9u8; 32]), Some(85), true, None).await.unwrap();
        assert_eq!(
            got.records.iter().map(|r| (r.coin.amount, r.confirmed_block_index, r.spent)).collect::<Vec<_>>(),
            vec![(1, 90, false), (3, 95, false)],
            "from height 85 up, in height order; the coin confirmed at 80 is left out"
        );
        assert!(!got.truncated && got.next_cursor.is_none());
        // Spent ones out when not asked for.
        let unspent = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, None).await.unwrap();
        assert_eq!(unspent.records.iter().map(|r| r.coin.amount).collect::<Vec<_>>(), vec![1, 3]);
        let by_id = money.coin_records_by_names(vec![coin(2).coin_id()], true, None).await.unwrap();
        assert_eq!(by_id.records.len(), 1);
        assert!(by_id.records[0].spent && by_id.records[0].spent_block_index == 85);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        assert!(money.puzzle_and_solution(coin(1).coin_id(), 90).await.unwrap().is_some());
        // Both public peers are now known-good.
        let saved: StoreFile = serde_json::from_slice(&std::fs::read(&store).unwrap()).unwrap();
        let mut addrs: Vec<String> = saved.peers.iter().map(|p| p.addr.clone()).collect();
        addrs.sort();
        let mut want = vec![a.addr.to_string(), b.addr.to_string()];
        want.sort();
        assert_eq!(addrs, want);
        assert_eq!(lane.live_count().await, 2);
        let _ = std::fs::remove_file(&store);
    }

    #[tokio::test]
    async fn disagreeing_peers_are_non_final_and_let_go() {
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, Some(99))], (1, None), Some(peak_at(100))).await;
        let store = temp_store("disagree");
        let _ = std::fs::remove_file(&store);
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Store)], vec![], false, Some(store.clone()));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(matches!(&err, ChainError::Unanswered(e) if e.to_string().contains("disagree")), "{err}");
        assert_eq!(lane.live_count().await, 0, "both public peers were let go");
        assert!(!store.exists() || serde_json::from_slice::<StoreFile>(&std::fs::read(&store).unwrap()).unwrap().peers.is_empty());
        // The carrier does not mind: the first reachable peer answers.
        let carrier = PeerLane::new(lane.clone(), Trust::Carrier);
        let _ = std::fs::remove_file(&store);
        // Cooling keeps the two addresses off the dial list, so the carrier has nobody.
        let err = carrier.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("no full-node peer"), "{err}");
    }

    /// PROBE BRANCH ONLY: the lane in the form it ships, on the real testnet11,
    /// for half an hour, starting from a saved list that names two full nodes
    /// nobody updated. It only reads.
    #[tokio::test]
    async fn live_lane_against_testnet11() {
        use crate::chia_network::ChiaNet;
        use crate::chia_peer::Unfit;
        use chia_protocol::{RequestCostInfo, RequestFeeEstimates, RespondCostInfo, RespondFeeEstimates};
        if std::env::var("SSF_LIVE_PROBE").is_err() {
            return;
        }
        let minutes: u64 = std::env::var("SSF_LIVE_MINUTES").ok().and_then(|m| m.parse().ok()).unwrap_or(30);
        let net = Network::of(ChiaNet::Testnet11);
        let t0 = Instant::now();
        macro_rules! say {
            ($($arg:tt)*) => { println!("LIVE {:5.0}s {}", t0.elapsed().as_secs_f32(), format!($($arg)*)) };
        }

        // 1. The full nodes there are, found as the lane finds them: by the
        //    introducer's names, then by the gossip of those it can read.
        let mut queue: VecDeque<SocketAddr> = VecDeque::new();
        let mut known: HashSet<SocketAddr> = HashSet::new();
        for name in &net.introducers {
            match tokio::net::lookup_host(format!("{name}:{}", net.port)).await {
                Ok(addrs) => {
                    for addr in addrs.map(canonical) {
                        if known.insert(addr) {
                            queue.push_back(addr);
                        }
                    }
                }
                Err(e) => say!("the introducer: {e}"),
            }
        }
        say!("the introducer names {} addresses", known.len());
        let mut frozen: Vec<(SocketAddr, String)> = Vec::new();
        let mut tally: std::collections::BTreeMap<&'static str, usize> = Default::default();
        let mut asked = 0;
        while !queue.is_empty() && t0.elapsed() < Duration::from_secs(240) {
            let batch: Vec<SocketAddr> = std::iter::from_fn(|| queue.pop_front()).take(24).collect();
            let dials = batch.into_iter().map(|addr| {
                let net = &net;
                async move { (addr, PeerConn::connect(addr, Source::Introducer, net, TLS.clone()).await) }
            });
            for (addr, dialled) in join_all(dials).await {
                let kind = match dialled {
                    Ok(conn) => {
                        if asked < 12 {
                            asked += 1;
                            if let Ok(gossip) = conn.request::<RespondPeers, _>(RequestPeers::new()).await {
                                for p in gossip.peer_list.iter().take(200) {
                                    let Ok(ip) = p.host.parse::<IpAddr>() else { continue };
                                    let found = canonical(SocketAddr::new(ip, p.port));
                                    if known.len() < 400 && p.port == net.port && known.insert(found) {
                                        queue.push_back(found);
                                    }
                                }
                            }
                        }
                        "can be read"
                    }
                    Err(e) => match e.downcast_ref::<Unfit>() {
                        Some(why @ Unfit::BeforeFork { .. }) => {
                            frozen.push((addr, why.to_string()));
                            "stands at the fork"
                        }
                        Some(why @ Unfit::Stale { .. }) => {
                            frozen.push((addr, why.to_string()));
                            "its newest block is old"
                        }
                        Some(Unfit::HelloRefused) => "refused the hello",
                        None => "no answer",
                    },
                };
                *tally.entry(kind).or_default() += 1;
            }
        }
        say!("of {} addresses: {tally:?}", known.len());
        let mut groups = HashSet::new();
        let two: Vec<&(SocketAddr, String)> = frozen.iter().filter(|(a, _)| groups.insert(crate::chia_peer::group_of(*a))).take(2).collect();
        for (addr, why) in &two {
            say!("saved for the start: {addr}, refused because: {why}");
        }

        // 2. The lane as the game starts it, its saved list naming those two.
        let store = std::env::temp_dir().join(format!("ssf-probe-{}.json", rand::random::<u64>()));
        let saved = StoreFile { v: 1, peers: two.iter().map(|(a, _)| StoredPeer { addr: a.to_string(), last_ok: unix_now() }).collect() };
        std::fs::write(&store, serde_json::to_vec(&saved).unwrap()).unwrap();
        let bad: HashSet<SocketAddr> = frozen.iter().map(|(a, _)| *a).collect();
        let lane = Arc::new(Lane::new(net, vec![], false, Some(store.clone())));
        let carrier = PeerLane::new(lane.clone(), Trust::Carrier);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let ph = |name: &str| -> Option<Bytes32> { Some(Bytes32::new(hex::decode(std::env::var(name).ok()?).ok()?.try_into().ok()?)) };
        let new_dish = crate::chia_faucet::FaucetParams::lobby(ChiaNet::Testnet11).puzzle_hash();
        let old_dish = ph("T11_OLD_DISH_PH");
        let started = Instant::now();
        let (mut first_one, mut first_two) = (None, None);
        let (mut good, mut failed, mut held_bad, mut peers) = (0usize, 0usize, 0usize, HashSet::new());
        let mut heights: Vec<(f32, u32)> = Vec::new();
        let mut looked = false;
        let mut round = 0u32;
        while started.elapsed() < Duration::from_secs(60 * minutes) {
            let one = carrier.peak_height().await;
            if one.is_ok() && first_one.is_none() {
                first_one = Some(started.elapsed());
            }
            let two = money.peak_height().await;
            match &two {
                Ok(height) => {
                    good += 1;
                    if first_two.is_none() {
                        first_two = Some(started.elapsed());
                        say!("the first word of one node came after {:.1} s, of two after {:.1} s", first_one.unwrap_or_default().as_secs_f32(), started.elapsed().as_secs_f32());
                    }
                    heights.push((started.elapsed().as_secs_f32(), *height));
                }
                Err(_) => failed += 1,
            }
            let conns = lane.live_conns().await;
            for c in &conns {
                peers.insert(c.addr());
                held_bad += usize::from(bad.contains(&c.addr()));
            }
            // Often while the lane finds its feet, then once a minute.
            if round < 6 || round % 3 == 0 || two.is_err() {
                let held: Vec<String> = conns.iter().map(|c| format!("{:?}", c.peak_now().map(|p| p.height))).collect();
                say!("one says {one:?}, two say {two:?}; held: {}", held.join(" "));
            }
            if two.is_ok() && (!looked || round % 30 == 0) {
                for (name, dish) in [("new", Some(new_dish)), ("old", old_dish)] {
                    let Some(dish) = dish else { continue };
                    let began = Instant::now();
                    match money.coin_records_by_puzzle_hash(dish, true, None).await {
                        Ok(found) => {
                            let unspent: Vec<u64> = found.records.iter().filter(|r| !r.spent).map(|r| r.coin.amount).collect();
                            say!(
                                "the {name} lobby dish: {} coins ever, {} unspent holding {} mojos, last spent at {:?} ({:.1} s)",
                                found.records.len(),
                                unspent.len(),
                                unspent.iter().sum::<u64>(),
                                found.records.iter().map(|r| r.spent_block_index).max(),
                                began.elapsed().as_secs_f32()
                            );
                            if let Some(last) = found.records.iter().filter(|r| r.spent).max_by_key(|r| r.spent_block_index).filter(|_| !looked) {
                                let spend = money.puzzle_and_solution(last.coin.coin_id(), last.spent_block_index).await;
                                say!("  its last claim's puzzle and solution: {}", match spend { Ok(Some(_)) => "read".to_string(), Ok(None) => "none".to_string(), Err(e) => e.to_string() });
                            }
                        }
                        Err(e) => say!("the {name} lobby dish: {e}"),
                    }
                }
                // What each full node thinks a spend must pay to land soon.
                for c in &conns {
                    match c.request::<RespondFeeEstimates, _>(RequestFeeEstimates::new(vec![unix_now() + 60, unix_now() + 600, unix_now() + 1200])).await {
                        Ok(answer) => say!(
                            "  a node's guess of the fee, mojos per unit of cost, for 1, 10 and 20 minutes: {:?} {}",
                            answer.estimates.estimates.iter().map(|e| e.estimated_fee_rate.mojos_per_clvm_cost).collect::<Vec<_>>(),
                            answer.estimates.error.clone().unwrap_or_default()
                        ),
                        Err(e) => say!("  a node's guess of the fee: {e:#}"),
                    }
                    // How full its mempool is: whether what pays little has room.
                    match c.request::<RespondCostInfo, _>(RequestCostInfo {}).await {
                        Ok(i) => say!(
                            "  its mempool: cost {} of {} ({:.2} %, {:.2} blocks full), fees {} mojos, {:.1} for each unit of cost; when full it asks {}",
                            i.mempool_cost,
                            i.max_mempool_cost,
                            100.0 * i.mempool_cost as f64 / i.max_mempool_cost.max(1) as f64,
                            i.mempool_cost as f64 / i.max_block_cost.max(1) as f64,
                            i.mempool_fee,
                            i.mempool_fee as f64 / i.mempool_cost.max(1) as f64,
                            i.bump_fee_per_cost
                        ),
                        Err(e) => say!("  its mempool: {e:#}"),
                    }
                }
                if !looked {
                    // Every beacon anybody ever wrote, week by week: the hint is
                    // public (chia_lane::derive_beacon_hint), only counts are said.
                    let peak = two.as_ref().copied().unwrap_or(0);
                    let mut all = Vec::new();
                    for era in 150..=crate::chia_lane::era_of(peak) {
                        let hint = Bytes32::new(crate::chia_lane::derive_beacon_hint(ChiaNet::Testnet11, era));
                        match money.coin_records_by_hint(hint, None, true, None).await {
                            Ok(l) => all.push(format!("{era}:{}", l.records.len())),
                            Err(e) => all.push(format!("{era}:{e}")),
                        }
                    }
                    say!("beacons on the chain, week by week: {}", all.join(" "));
                    // The newest blocks as one node's headers show them: which carry
                    // transactions, how full those are and what they pay; then the
                    // same first transaction block by the word of two nodes, as the
                    // lease asks for it.
                    let (from, to) = (peak.saturating_sub(600), peak.saturating_sub(1));
                    let mut carry: Vec<(u32, u64, u64)> = Vec::new();
                    let mut start = from;
                    while let Some(c) = conns.first().filter(|_| start <= to) {
                        let end = to.min(start + 31);
                        match c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(start, end, false)).await {
                            Ok(Ok(r)) => carry.extend((start..=end).zip(&r.header_blocks).filter_map(|(h, b)| b.transactions_info.as_ref().map(|i| (h, i.cost, i.fees)))),
                            Ok(Err(_)) => say!("  the headers from {start} to {end}: refused"),
                            Err(e) => say!("  the headers from {start} to {end}: {e:#}"),
                        }
                        start = end + 1;
                    }
                    let gap = carry.windows(2).map(|w| w[1].0 - w[0].0).max();
                    let block = 11_000_000_000u64;
                    let busy: Vec<&(u32, u64, u64)> = carry.iter().filter(|(_, cost, _)| *cost > 0).collect();
                    say!(
                        "of the {} newest blocks {} carry transactions, at most {gap:?} apart; {} of them hold a spend, the fullest {:.1} % full, all together {:.1} % full",
                        to - from + 1,
                        carry.len(),
                        busy.len(),
                        100.0 * busy.iter().map(|b| b.1).max().unwrap_or(0) as f64 / block as f64,
                        100.0 * busy.iter().map(|b| b.1 as f64).sum::<f64>() / (block as f64 * carry.len().max(1) as f64)
                    );
                    for (h, cost, fees) in busy.iter().rev().take(30) {
                        say!("  block {h}: cost {cost} ({:.1} % full), fees {fees}, {:.1} mojos for each unit of cost", 100.0 * *cost as f64 / block as f64, *fees as f64 / *cost as f64);
                    }
                    for back in [500u32, 200, 60] {
                        let began = Instant::now();
                        let start = peak.saturating_sub(back);
                        let agreed = money.transaction_block(start, peak.saturating_sub(10)).await;
                        let seen = carry.iter().map(|b| b.0).find(|h| *h >= start);
                        say!("the first transaction block from {start} on: two nodes say {agreed:?}, the headers show {seen:?} ({:.1} s)", began.elapsed().as_secs_f32());
                        assert_eq!(agreed.ok().flatten(), seen, "the lease's question and one node's headers agree");
                    }
                }
                looked = true;
            }
            round += 1;
            tokio::time::sleep(Duration::from_secs(if round < 6 { 5 } else { 20 })).await;
        }
        let pace = match (heights.first(), heights.last()) {
            (Some((t1, h1)), Some((t2, h2))) if h2 > h1 => format!("{} blocks in {:.0} s, one every {:.0} s", h2 - h1, t2 - t1, (t2 - t1) / (h2 - h1) as f32),
            _ => "no two heights".to_string(),
        };
        let kept: usize = serde_json::from_slice::<StoreFile>(&std::fs::read(&store).unwrap()).map(|f| f.peers.iter().filter(|p| p.addr.parse::<SocketAddr>().is_ok_and(|a| bad.contains(&a))).count()).unwrap_or(usize::MAX);
        say!("SUM: {good} reads by two nodes, {failed} without an answer; {} full nodes held in all, {held_bad} times one of the frozen; {kept} frozen in the saved list at the end; the chain: {pace}", peers.len());
        let _ = std::fs::remove_file(&store);
        assert!(good > 0 && held_bad == 0, "read by two nodes, never by a frozen one");
    }

    /// PROBE BRANCH ONLY: waits until the new lobby dish holds a coin that pays
    /// for a write, by the word of two full nodes each time. It only reads.
    #[tokio::test]
    async fn live_watch_of_the_new_dish() {
        use crate::chia_network::ChiaNet;
        if std::env::var("SSF_DISH_WATCH").is_err() {
            return;
        }
        let minutes: u64 = std::env::var("SSF_LIVE_MINUTES").ok().and_then(|m| m.parse().ok()).unwrap_or(240);
        let store = std::env::temp_dir().join(format!("ssf-dish-{}.json", rand::random::<u64>()));
        let lane = Arc::new(Lane::new(Network::of(ChiaNet::Testnet11), vec![], false, Some(store.clone())));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let dish = crate::chia_faucet::FaucetParams::lobby(ChiaNet::Testnet11).puzzle_hash();
        let price = crate::chia_faucet::GIFT_MOJOS + crate::chia_faucet::FEE_MOJOS;
        let t0 = Instant::now();
        let (mut last, mut said, mut filled, mut stood) = (String::new(), None::<Instant>, false, None::<u32>);
        while !filled && t0.elapsed() < Duration::from_secs(60 * minutes) {
            let peak = money.peak_height().await;
            // How old the newest transaction block is: a full node takes no write
            // while that is over seven minutes.
            let mut age = None;
            if let (Ok(peak), Some(c)) = (&peak, lane.live_conns().await.first()) {
                if let Ok(Ok(r)) = c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(peak.saturating_sub(15), *peak, false)).await {
                    age = r.header_blocks.iter().filter_map(|b| b.foliage_transaction_block.as_ref().map(|f| f.timestamp)).max().map(|t| unix_now().saturating_sub(t));
                }
            }
            let word = match money.coin_records_by_puzzle_hash(dish, true, None).await {
                Ok(found) => {
                    let unspent: Vec<(u64, u32)> = found.records.iter().filter(|r| !r.spent).map(|r| (r.coin.amount, r.confirmed_block_index)).collect();
                    filled = unspent.iter().any(|(amount, _)| *amount >= price);
                    format!("{} coins ever, unspent (mojos, height): {unspent:?}", found.records.len())
                }
                Err(e) => format!("no answer: {e}"),
            };
            let at = peak.ok();
            if word != last || (at.is_some() && at != stood) || said.is_none_or(|at| at.elapsed() > Duration::from_secs(300)) {
                println!("DISH {:6.0}s peak {at:?}, newest transaction block {age:?} s old; the new dish: {word}", t0.elapsed().as_secs_f32());
                (last, said, stood) = (word, Some(Instant::now()), at.or(stood));
            }
            if !filled {
                tokio::time::sleep(Duration::from_secs(if t0.elapsed() < Duration::from_secs(60) { 5 } else { 30 })).await;
            }
        }
        let _ = std::fs::remove_file(&store);
        println!("DISH {}", if filled { "FILLED" } else { "still empty" });
        assert!(filled, "the new dish holds nothing yet");
    }

    /// PROBE BRANCH ONLY: has the faucet that filled the old lobby dish paid
    /// anybody since the fork? The change of a payment is followed forward, coin
    /// by coin. It only reads, and it says counts and heights alone.
    #[tokio::test]
    async fn live_has_the_faucet_paid_since_the_fork() {
        use crate::chia_network::ChiaNet;
        use chia_protocol::{CoinState, RequestChildren, RespondChildren};
        if std::env::var("SSF_FAUCET_TRACE").is_err() {
            return;
        }
        const FORK: u32 = 5_086_000;
        let store = std::env::temp_dir().join(format!("ssf-trace-{}.json", rand::random::<u64>()));
        let lane = Arc::new(Lane::new(Network::of(ChiaNet::Testnet11), vec![], false, Some(store.clone())));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let old_dish = Bytes32::new(hex::decode(std::env::var("T11_OLD_DISH_PH").unwrap()).unwrap().try_into().unwrap());
        let t0 = Instant::now();
        let found = loop {
            match money.coin_records_by_puzzle_hash(old_dish, true, None).await {
                Ok(found) => break found,
                Err(e) if t0.elapsed() > Duration::from_secs(400) => panic!("{e}"),
                Err(_) => tokio::time::sleep(Duration::from_secs(5)).await,
            }
        };
        let own: HashSet<Bytes32> = found.records.iter().map(|r| r.coin.coin_id()).collect();
        let fillings: Vec<_> = found.records.iter().filter(|r| !own.contains(&r.coin.parent_coin_info)).collect();
        println!("TRACE the old dish was filled {} times, at heights {:?}; the peak is {:?}", fillings.len(), fillings.iter().map(|r| r.confirmed_block_index).collect::<Vec<_>>(), money.peak_height().await.ok());
        let children = |coin: Bytes32| {
            let lane = lane.clone();
            async move {
                for _ in 0..3 {
                    for c in &lane.live_conns().await {
                        if let Ok(r) = c.request::<RespondChildren, _>(RequestChildren::new(coin)).await {
                            if !r.coin_states.is_empty() {
                                return Some(r.coin_states);
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
                None
            }
        };
        let mut told: HashSet<Bytes32> = HashSet::new();
        for (n, filling) in fillings.iter().enumerate() {
            let mut start = filling.coin.parent_coin_info;
            // A person's wallet may stand between the faucet and the dish, so the
            // payment is also followed back, a few coins at most.
            for back in 0..5 {
                if !told.insert(start) {
                    println!("TRACE filling {}: the same payer as before", n + 1);
                    break;
                }
                let (mut coin, mut steps, mut since, mut last, mut holds) = (start, 0u32, 0u32, None::<u32>, 0u64);
                let mut paid: Vec<u64> = Vec::new();
                let mut addresses: Vec<Bytes32> = Vec::new();
                let end = loop {
                    let Some(made): Option<Vec<CoinState>> = children(coin).await else { break "no answer" };
                    steps += 1;
                    let at = made.iter().filter_map(|c| c.created_height).max();
                    last = at.or(last);
                    since += u32::from(at.is_some_and(|h| h > FORK));
                    let Some(next) = made.iter().filter(|c| c.coin.puzzle_hash != old_dish).max_by_key(|c| c.coin.amount) else { break "it kept nothing" };
                    paid.extend(made.iter().filter(|c| c.coin != next.coin).map(|c| c.coin.amount));
                    holds = next.coin.amount;
                    if !addresses.contains(&next.coin.puzzle_hash) {
                        addresses.push(next.coin.puzzle_hash);
                    }
                    if next.spent_height.is_none() {
                        break "its change is unspent since";
                    }
                    if steps >= 6000 || t0.elapsed() > Duration::from_secs(1500) {
                        break "not followed further";
                    }
                    coin = next.coin.coin_id();
                };
                if steps >= 50 {
                    let mut lately: Vec<u64> = paid.iter().rev().take(60).copied().collect();
                    lately.sort_unstable();
                    let rule = lately.get(lately.len() / 2).copied().unwrap_or(0);
                    println!(
                        "TRACE filling {}: a faucet {back} coins back: {steps} payments followed, {since} of them since the fork, the last at height {last:?} ({end}); it pays {:.4} TXCH as a rule and this coin holds {:.0} TXCH",
                        n + 1,
                        rule as f64 / 1e12,
                        holds as f64 / 1e12
                    );
                    // The words it writes beside a payment, which name the faucet.
                    let mut words: Vec<String> = Vec::new();
                    if let Ok(Some(spend)) = money.puzzle_and_solution(filling.coin.parent_coin_info, filling.confirmed_block_index).await {
                        for run in spend.solution.as_ref().split(|b| !(32..127).contains(b)).filter(|run| run.len() >= 5) {
                            let word = String::from_utf8_lossy(run).chars().take(40).collect::<String>();
                            if word.chars().filter(|c| c.is_ascii_alphabetic()).count() * 10 >= word.len() * 7 && words.len() < 6 {
                                words.push(word);
                            }
                        }
                    }
                    println!("TRACE filling {}:   the words beside the payment: {words:?}", n + 1);
                    // What its addresses saw since the fork, the newest last.
                    let (mut made, mut spent, mut in_all) = (Vec::new(), Vec::new(), 0u64);
                    for ph in &addresses {
                        if let Ok(found) = money.coin_records_by_puzzle_hash(*ph, true, None).await {
                            for r in &found.records {
                                if r.confirmed_block_index > FORK {
                                    made.push(r.confirmed_block_index);
                                }
                                if r.spent && r.spent_block_index > FORK {
                                    spent.push(r.spent_block_index);
                                } else if !r.spent {
                                    in_all += r.coin.amount;
                                }
                            }
                        }
                    }
                    made.sort_unstable();
                    spent.sort_unstable();
                    spent.dedup();
                    println!(
                        "TRACE filling {}:   its {} addresses since the fork: {} coins made, the newest at {:?}; coins spent in {} blocks, the last ten {:?}; unspent of these {:.0} TXCH",
                        n + 1,
                        addresses.len(),
                        made.len(),
                        made.last(),
                        spent.len(),
                        spent.iter().rev().take(10).collect::<Vec<_>>(),
                        in_all as f64 / 1e12
                    );
                    for height in [Some(FORK), last, made.last().copied(), spent.last().copied()].into_iter().flatten() {
                        for c in &lane.live_conns().await {
                            if let Ok(Ok(r)) = c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(height, height + 12, false)).await {
                                if let Some(at) = r.header_blocks.iter().find_map(|b| b.foliage_transaction_block.as_ref().map(|f| f.timestamp)) {
                                    println!("TRACE filling {}:   block {height} was made {:.1} hours ago", n + 1, unix_now().saturating_sub(at) as f64 / 3600.0);
                                    break;
                                }
                            }
                        }
                    }
                    break;
                }
                println!("TRACE filling {}: {back} coins back stands a small wallet, no faucet", n + 1);
                match money.coin_records_by_names(vec![start], true, None).await.ok().and_then(|f| f.records.first().map(|r| r.coin.parent_coin_info)) {
                    Some(parent) => start = parent,
                    None => break,
                }
            }
        }
        let _ = std::fs::remove_file(&store);
        println!("TRACE done after {:.0} s", t0.elapsed().as_secs_f32());
    }

    /// PROBE BRANCH ONLY: has the community's faucet, which writes its name beside
    /// each payment, paid anybody in the newest blocks? It only reads.
    #[tokio::test]
    async fn live_payments_of_the_community_faucet_lately() {
        use crate::chia_network::ChiaNet;
        use chia_protocol::{RejectAdditionsRequest, RequestAdditions, RespondAdditions};
        if std::env::var("SSF_FAUCET_TRACE").is_err() {
            return;
        }
        let store = std::env::temp_dir().join(format!("ssf-lately-{}.json", rand::random::<u64>()));
        let lane = Arc::new(Lane::new(Network::of(ChiaNet::Testnet11), vec![], false, Some(store.clone())));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let t0 = Instant::now();
        let peak = loop {
            match money.peak_height().await {
                Ok(peak) => break peak,
                Err(e) if t0.elapsed() > Duration::from_secs(400) => panic!("{e}"),
                Err(_) => tokio::time::sleep(Duration::from_secs(5)).await,
            }
        };
        let (mut end, mut asked, mut blocks, mut candidates, mut lookups) = (peak, 0u32, 0u32, 0u32, 0u32);
        let mut oldest = None::<u64>;
        let mut found: Vec<(u32, u64, u64)> = Vec::new();
        // Payments of exactly half a coin, which a third faucet says it makes:
        // the height, how long ago, a short mark of who paid, and any words.
        let mut halves: Vec<(u32, u64, String, Vec<String>)> = Vec::new();
        while blocks < 1700 && asked < 1200 && found.len() < 30 && t0.elapsed() < Duration::from_secs(1100) {
            let start = end.saturating_sub(31);
            let mut headers = None;
            for c in &lane.live_conns().await {
                if let Ok(Ok(r)) = c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(start, end, false)).await {
                    headers = Some(r.header_blocks);
                    break;
                }
            }
            let Some(headers) = headers else {
                tokio::time::sleep(Duration::from_secs(3)).await;
                let _ = money.peak_height().await;
                continue;
            };
            for (height, header) in (start..=end).zip(&headers).collect::<Vec<_>>().into_iter().rev() {
                blocks += 1;
                let Some(at) = header.foliage_transaction_block.as_ref().map(|f| f.timestamp) else { continue };
                oldest = Some(at);
                if header.transactions_info.as_ref().is_none_or(|i| i.cost == 0) {
                    continue;
                }
                asked += 1;
                let mut made = None;
                for c in &lane.live_conns().await {
                    if let Ok(Ok(r)) = c.request_fallible::<RespondAdditions, RejectAdditionsRequest, _>(RequestAdditions::new(height, None, None)).await {
                        made = Some(r.coins);
                        break;
                    }
                }
                for coin in made.into_iter().flatten().flat_map(|(_, coins)| coins) {
                    if coin.amount == 500_000_000_000 && halves.len() < 40 {
                        let (mut mark, mut words) = (String::from("?"), Vec::new());
                        if let Ok(Some(spend)) = money.puzzle_and_solution(coin.parent_coin_info, height).await {
                            use std::hash::{Hash, Hasher};
                            let mut h = std::collections::hash_map::DefaultHasher::new();
                            spend.puzzle_reveal.as_ref().hash(&mut h);
                            mark = format!("{:06x}", h.finish() & 0xff_ffff);
                            for run in spend.solution.as_ref().split(|b| !(32..127).contains(b)).filter(|run| run.len() >= 5) {
                                let word = String::from_utf8_lossy(run).chars().take(30).collect::<String>();
                                if word.chars().filter(|c| c.is_ascii_alphabetic()).count() * 10 >= word.len() * 8 && words.len() < 3 {
                                    words.push(word);
                                }
                            }
                        }
                        halves.push((height, unix_now().saturating_sub(at), mark, words));
                        continue;
                    }
                    if ![1u64, 2, 3, 5, 10, 20].iter().any(|n| coin.amount == n * 1_000_000_000_000) {
                        continue;
                    }
                    candidates += 1;
                    if lookups >= 150 {
                        continue;
                    }
                    lookups += 1;
                    if let Ok(Some(spend)) = money.puzzle_and_solution(coin.parent_coin_info, height).await {
                        if spend.solution.as_ref().windows(13).any(|w| w == b"XCHDEV_FAUCET") {
                            found.push((height, coin.amount / 1_000_000_000_000, unix_now().saturating_sub(at)));
                        }
                    }
                }
            }
            end = start - 1;
        }
        let _ = std::fs::remove_file(&store);
        println!(
            "TRACE the newest {blocks} blocks, back to {:.1} hours ago: {asked} hold spends, {candidates} coins of a round amount, {lookups} looked at",
            oldest.map_or(0.0, |at| unix_now().saturating_sub(at) as f64 / 3600.0)
        );
        println!("TRACE coins of exactly 0.5 TXCH (height, hours ago, who paid, words): {:?}", halves.iter().map(|(h, s, m, w)| (*h, (*s as f64 / 360.0).round() / 10.0, m, w)).collect::<Vec<_>>());
        println!("TRACE the community faucet's payments among them (height, TXCH, hours ago): {:?}", found.iter().map(|(h, n, s)| (*h, *n, (*s as f64 / 360.0).round() / 10.0)).collect::<Vec<_>>());
        println!("TRACE done after {:.0} s", t0.elapsed().as_secs_f32());
    }

    /// PROBE BRANCH ONLY: who paid exactly half a coin lately? A third faucet
    /// says that it gives that much. The coin of each payer is followed back,
    /// spend by spend. It only reads, and it says counts, amounts and heights
    /// alone.
    #[tokio::test]
    async fn live_who_paid_half_a_coin_lately() {
        use crate::chia_network::ChiaNet;
        use chia_protocol::{Coin, CoinState, RejectAdditionsRequest, RequestAdditions, RequestChildren, RespondAdditions, RespondChildren};
        if std::env::var("SSF_HALF_TRACE").is_err() {
            return;
        }
        let store = std::env::temp_dir().join(format!("ssf-half-{}.json", rand::random::<u64>()));
        let lane = Arc::new(Lane::new(Network::of(ChiaNet::Testnet11), vec![], false, Some(store.clone())));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let t0 = Instant::now();
        let peak = loop {
            match money.peak_height().await {
                Ok(peak) => break peak,
                Err(e) if t0.elapsed() > Duration::from_secs(400) => panic!("{e}"),
                Err(_) => tokio::time::sleep(Duration::from_secs(5)).await,
            }
        };
        let (mut end, mut asked, mut blocks) = (peak, 0u32, 0u32);
        let mut oldest = None::<u64>;
        let mut halves: Vec<(u32, u64, Coin)> = Vec::new();
        while blocks < 1700 && asked < 1200 && halves.len() < 24 && t0.elapsed() < Duration::from_secs(900) {
            let start = end.saturating_sub(31);
            let mut headers = None;
            for c in &lane.live_conns().await {
                if let Ok(Ok(r)) = c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(start, end, false)).await {
                    headers = Some(r.header_blocks);
                    break;
                }
            }
            let Some(headers) = headers else {
                tokio::time::sleep(Duration::from_secs(3)).await;
                let _ = money.peak_height().await;
                continue;
            };
            for (height, header) in (start..=end).zip(&headers).collect::<Vec<_>>().into_iter().rev() {
                blocks += 1;
                let Some(at) = header.foliage_transaction_block.as_ref().map(|f| f.timestamp) else { continue };
                oldest = Some(at);
                if header.transactions_info.as_ref().is_none_or(|i| i.cost == 0) {
                    continue;
                }
                asked += 1;
                for c in &lane.live_conns().await {
                    if let Ok(Ok(r)) = c.request_fallible::<RespondAdditions, RejectAdditionsRequest, _>(RequestAdditions::new(height, None, None)).await {
                        halves.extend(r.coins.into_iter().flat_map(|(_, coins)| coins).filter(|coin| coin.amount == 500_000_000_000).map(|coin| (height, at, coin)));
                        break;
                    }
                }
            }
            end = start - 1;
        }
        println!(
            "HALF the newest {blocks} blocks, back to {:.1} hours ago: {asked} hold spends, {} coins of exactly 0.5 TXCH",
            oldest.map_or(0.0, |at| unix_now().saturating_sub(at) as f64 / 3600.0),
            halves.len()
        );
        let children = |coin: Bytes32| {
            let lane = lane.clone();
            async move {
                for _ in 0..3 {
                    for c in &lane.live_conns().await {
                        if let Ok(r) = c.request::<RespondChildren, _>(RequestChildren::new(coin)).await {
                            if !r.coin_states.is_empty() {
                                return Some(r.coin_states);
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
                None
            }
        };
        let mut seen: std::collections::HashMap<Bytes32, usize> = std::collections::HashMap::new();
        for (n, (height, at, coin)) in halves.iter().enumerate() {
            let (mut payer, mut spends) = (coin.parent_coin_info, Vec::<(u32, Vec<f64>)>::new());
            let mut end = "not followed further";
            for _ in 0..40 {
                if t0.elapsed() > Duration::from_secs(1500) {
                    break;
                }
                if let Some(other) = seen.insert(payer, n).filter(|other| *other != n) {
                    println!("HALF {}: after {} spends back it meets the coins behind number {}: one wallet, or one faucet behind both", n + 1, spends.len(), other + 1);
                    end = "met";
                    break;
                }
                let Some(made): Option<Vec<CoinState>> = children(payer).await else {
                    end = "no answer";
                    break;
                };
                let mut amounts: Vec<f64> = made.iter().map(|c| c.coin.amount as f64 / 1e12).collect();
                amounts.sort_by(f64::total_cmp);
                spends.push((made.iter().filter_map(|c| c.created_height).max().unwrap_or(0), amounts));
                match money.coin_records_by_names(vec![payer], true, None).await.ok().and_then(|f| f.records.first().map(|r| r.coin.parent_coin_info)) {
                    Some(parent) => payer = parent,
                    None => {
                        end = "its first coin is reached, or no answer";
                        break;
                    }
                }
            }
            let gave = spends.iter().filter(|(_, made)| made.iter().any(|a| (a - 0.5).abs() < 1e-9)).count();
            println!(
                "HALF {}: height {height}, {:.1} hours ago; {} spends followed back ({end}), {gave} of them made a coin of exactly 0.5 TXCH; the oldest at height {:?}",
                n + 1,
                unix_now().saturating_sub(*at) as f64 / 3600.0,
                spends.len(),
                spends.last().map(|(h, _)| *h)
            );
            for (h, made) in spends.iter().take(10) {
                println!("HALF {}:   height {h}: made {:?} TXCH", n + 1, made.iter().take(8).collect::<Vec<_>>());
            }
            // A faucet makes the same payment again and again. Somebody who got 2
            // coins from the community's faucet and passes half a one on does not.
            let again = spends.iter().take(10).filter(|(_, made)| made.iter().any(|a| (a - 0.5).abs() < 1e-9)).count();
            println!("HALF {}: {}", n + 1, if again >= 3 { "A FAUCET'S WAY: its last ten spends gave half a coin three times or more" } else { "a person's payment, no faucet" });
        }
        let _ = std::fs::remove_file(&store);
        println!("HALF done after {:.0} s", t0.elapsed().as_secs_f32());
    }

    /// PROBE BRANCH ONLY, never to merge: Chia mainnet as this node's chain lane
    /// sees it, and the coins in the mainnet lobby dish, by the word of two full
    /// nodes each time. It only reads. `SSF_MAINNET_LOOK` says what it waits
    /// for: `reads` (three agreed answers) or `ready` (a coin that pays for a
    /// write now).
    #[tokio::test]
    async fn live_look_at_the_mainnet_dish() {
        use crate::chia_network::ChiaNet;
        let Ok(wants) = std::env::var("SSF_MAINNET_LOOK") else { return };
        let minutes: u64 = std::env::var("SSF_LIVE_MINUTES").ok().and_then(|m| m.parse().ok()).unwrap_or(5);
        let store = std::env::temp_dir().join(format!("ssf-mainnet-{}.json", rand::random::<u64>()));
        let lane = Arc::new(Lane::new(Network::of(ChiaNet::Mainnet), vec![], false, Some(store.clone())));
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let dish = crate::chia_faucet::FaucetParams::lobby(ChiaNet::Mainnet);
        let address = dish.address(ChiaNet::Mainnet).to_string();
        println!("LOOK the mainnet dish is {} ... {}", &address[..12], &address[address.len() - 8..]);
        let price = crate::chia_faucet::GIFT_MOJOS + crate::chia_faucet::FEE_MOJOS;
        let t0 = Instant::now();
        let (mut last, mut said, mut reads, mut done, mut writes) = (String::new(), None::<Instant>, 0u32, false, 0u64);
        while !done && t0.elapsed() < Duration::from_secs(60 * minutes) {
            let peak = money.peak_height().await;
            let mut age = None;
            if let (Ok(peak), Some(c)) = (&peak, lane.live_conns().await.first()) {
                if let Ok(Ok(r)) = c.request_fallible::<RespondBlockHeaders, RejectBlockHeaders, _>(RequestBlockHeaders::new(peak.saturating_sub(15), *peak, false)).await {
                    age = r.header_blocks.iter().filter_map(|b| b.foliage_transaction_block.as_ref().map(|f| f.timestamp)).max().map(|t| unix_now().saturating_sub(t));
                }
            }
            let word = match money.coin_records_by_puzzle_hash(dish.puzzle_hash(), true, None).await {
                Ok(found) => {
                    reads += 1;
                    let unspent: Vec<(u64, u32)> = found.records.iter().filter(|r| !r.spent).map(|r| (r.coin.amount, r.confirmed_block_index)).collect();
                    let ready = peak.as_ref().is_ok_and(|peak| unspent.iter().any(|(amount, at)| *amount >= price && peak.saturating_sub(*at) >= crate::chia_faucet::GAP_BLOCKS));
                    done = if wants == "ready" { ready } else { reads >= 3 && peak.is_ok() };
                    writes = unspent.iter().map(|(amount, _)| amount / price).sum::<u64>();
                    format!("{} coins ever, unspent (mojos, height): {unspent:?}, one pays now: {ready}", found.records.len())
                }
                Err(e) => format!("no answer: {e}"),
            };
            if word != last || done || said.is_none_or(|at| at.elapsed() > Duration::from_secs(60)) {
                println!("LOOK {:5.0}s peak {:?}, newest transaction block {age:?} s old, {} full nodes held; the dish: {word}", t0.elapsed().as_secs_f32(), peak.ok(), lane.live_conns().await.len());
                (last, said) = (word, Some(Instant::now()));
            }
            if !done {
                tokio::time::sleep(Duration::from_secs(10)).await;
            }
        }
        let _ = std::fs::remove_file(&store);
        println!("LOOK the mainnet dish still pays {writes} writes");
        println!("LOOK {}", if done { "DONE" } else { "NOT YET" });
        assert!(done, "mainnet does not show {wants} yet");
    }

    #[tokio::test]
    async fn the_carrier_takes_one_peer_where_money_paths_need_two() {
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        let carrier = PeerLane::new(lane.clone(), Trust::Carrier);
        assert_eq!(carrier.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        assert_eq!(carrier.peak_height().await.unwrap(), 100);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
    }

    #[tokio::test]
    async fn two_peers_from_one_source_do_not_agree_but_gossip_brings_a_second_source() {
        // A and B both came from the introducer: one source, so no verdict —
        // until A gossips C, a second source in another group.
        let c = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(4, 50, None)], (1, None), vec![c.addr])).await;
        let b = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        assert!(lane.live_count().await >= 2);
        assert!(c.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::RequestCoinState), "the gossiped peer took part");
    }

    #[tokio::test]
    async fn a_pin_decides_alone_in_pin_only_mode_and_an_unreachable_pin_blocks_money_paths() {
        let pin = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let only = lane(vec![], vec![pin.addr.to_string()], true, None);
        let money = PeerLane::new(only.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        assert_eq!(only.live_count().await, 1, "no public peer is dialled in pin-only mode");

        // A pin nobody listens on: money paths are non-final, whatever public peers exist.
        let closed = closed().await;
        let public = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let pinned = lane(vec![(public.addr, Source::Introducer)], vec![closed.to_string()], false, None);
        let err = PeerLane::new(pinned.clone(), Trust::Agreed).peak_height().await.unwrap_err();
        assert!(err.to_string().contains("pinned"), "{err}");
        // The presence lane may still read from the public peer meanwhile.
        assert_eq!(PeerLane::new(pinned.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
    }

    #[tokio::test]
    async fn a_pin_and_a_public_peer_agree_from_different_groups() {
        let pin = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let public = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(public.addr, Source::Introducer)], vec![pin.addr.to_string()], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let seen_pin = pin.seen.lock().unwrap().clone();
        assert!(seen_pin.contains(&chia_protocol::ProtocolMessageTypes::Handshake));
    }

    #[tokio::test]
    async fn the_peak_settles_on_the_common_header_or_stays_non_final() {
        // B is one block ahead and serves A's peak header at 100: agreed at 100.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(101))).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        assert_eq!(PeerLane::new(lane_ab.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        assert!(b.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestBlockHeader).count() >= 2);

        // C is far ahead of the pinned A: a pin is never let go, so the lag
        // itself is the verdict, non-final. (A lagging public peer is let go
        // instead; see the laggard test below.)
        let c = full_node(vec![], (1, None), Some(peak_at(100 + MAX_PEAK_LAG + 1))).await;
        let a2 = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane_ac = lane(vec![(c.addr, Source::Gossip)], vec![a2.addr.to_string()], false, None);
        let err = PeerLane::new(lane_ac.clone(), Trust::Agreed).peak_height().await.unwrap_err();
        assert!(err.to_string().contains("lags"), "{err}");
        assert_eq!(lane_ac.live_count().await, 2, "the pin stays whatever its peak");

        // D claims height 100 under another header hash: disagreement.
        let d = full_node(vec![], (1, None), Some(Peak { height: 100, header_hash: Bytes32::new([3u8; 32]) })).await;
        let a3 = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane_ad = lane(vec![(a3.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let err = PeerLane::new(lane_ad.clone(), Trust::Agreed).peak_height().await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(lane_ad.live_count().await, 0);
    }

    #[tokio::test]
    async fn pushes_and_liveness_follow_the_acks() {
        let ok_a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let ok_b = full_node(vec![], (2, None), Some(peak_at(100))).await;
        let accepted = PeerLane::new(lane(vec![(ok_a.addr, Source::Introducer), (ok_b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        accepted.push_tx(bundle()).await.unwrap();
        assert!(accepted.spend_live(bundle()).await.unwrap());

        let no_a = full_node(vec![], (3, Some("DOUBLE_SPEND")), Some(peak_at(100))).await;
        let no_b = full_node(vec![], (3, Some("DOUBLE_SPEND")), Some(peak_at(100))).await;
        let refused = PeerLane::new(lane(vec![(no_a.addr, Source::Introducer), (no_b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        match refused.push_tx(bundle()).await {
            Err(ChainError::Refused(why)) => assert!(why.contains("DOUBLE_SPEND"), "{why}"),
            other => panic!("{other:?}"),
        }
        assert!(!refused.spend_live(bundle()).await.unwrap(), "refused everywhere: the spend is dead");

        let mixed = PeerLane::new(lane(vec![(ok_a.addr, Source::Introducer), (no_b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        mixed.push_tx(bundle()).await.unwrap();
        assert!(mixed.spend_live(bundle()).await.unwrap(), "accepted anywhere: live");
    }

    #[tokio::test]
    async fn peers_that_do_not_know_an_input_leave_a_spend_parked() {
        // The liveness question goes to whichever pair is live now, not to
        // the pair that took the push. Two replacements behind the input's
        // creation block refuse the bundle with UNKNOWN_UNSPENT: the coin is
        // unknown to THEM while the spend may sit in a mempool elsewhere, so
        // the verdict is unknown (the wallet lease keeps the inputs parked),
        // not dead. One peer that knows the input and calls the spend a
        // double spend, beside one that does not know it, is no evidence
        // either.
        let behind_a = full_node(vec![], (3, Some("UNKNOWN_UNSPENT")), Some(peak_at(100))).await;
        let behind_b = full_node(vec![], (3, Some("UNKNOWN_UNSPENT")), Some(peak_at(100))).await;
        let lagging = PeerLane::new(lane(vec![(behind_a.addr, Source::Introducer), (behind_b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        let err = lagging.spend_live(bundle()).await.unwrap_err();
        assert!(matches!(err, ChainError::Unanswered(_)), "{err}");
        assert!(err.to_string().contains("UNKNOWN_UNSPENT"), "{err}");

        let knows = full_node(vec![], (3, Some("DOUBLE_SPEND")), Some(peak_at(100))).await;
        let mixed = PeerLane::new(lane(vec![(knows.addr, Source::Introducer), (behind_b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        let err = mixed.spend_live(bundle()).await.unwrap_err();
        assert!(matches!(err, ChainError::Unanswered(_)), "{err}");
    }

    #[tokio::test]
    async fn four_introducer_peers_leave_room_for_a_gossiped_second_source() {
        // Four peers from one source would fill the pool and never agree; the
        // per-source cap keeps a slot, and A's gossip brings C, another source.
        let c = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(4, 50, None)], (1, None), vec![c.addr])).await;
        let b = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let d = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let e = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let seeds = vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer), (d.addr, Source::Introducer), (e.addr, Source::Introducer)];
        let lane = lane(seeds, vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        let conns = lane.live_conns().await;
        assert!(conns.len() <= MAX_CONNS);
        assert!(conns.iter().filter(|c| c.source() == Source::Introducer).count() <= PER_SOURCE_CAP, "one source never holds the whole pool");
        assert!(conns.iter().any(|c| c.source() == Source::Gossip), "the gossiped peer got a slot");
        assert!(c.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::RequestCoinState), "and took part in the verdict");
    }

    #[tokio::test]
    async fn three_introducer_peers_that_know_nobody_make_room_for_one_that_gossips_a_second_source() {
        // A, B and D came from the introducer and gossip nobody; E, from the
        // introducer too, waits behind the per-source cap and would gossip C,
        // the second source the pair needs. Without rotation the three would
        // hold their cap for good and every money request would fail.
        let c = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let a = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let d = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let e = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(4, 50, None)], (1, None), vec![c.addr])).await;
        let seeds = vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer), (d.addr, Source::Introducer), (e.addr, Source::Introducer)];
        let lane = lane(seeds, vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        let conns = lane.live_conns().await;
        assert!(conns.len() <= MAX_CONNS);
        assert!(conns.iter().filter(|p| p.source() == Source::Introducer).count() <= PER_SOURCE_CAP, "the cap holds");
        assert!(conns.iter().any(|p| p.addr() == e.addr), "the waiting introducer peer got a slot");
        assert!(conns.iter().any(|p| p.addr() == c.addr && p.source() == Source::Gossip), "and its gossip brought the second source");
        assert!(c.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::RequestCoinState), "which took part in the verdict");
        let gone: Vec<SocketAddr> = [a.addr, b.addr, d.addr].into_iter().filter(|x| !conns.iter().any(|p| p.addr() == *x)).collect();
        assert_eq!(gone.len(), 1, "exactly one of the three that knew nobody was let go: {gone:?}");
        let state = lane.state.lock().await;
        assert!(state.cooling.contains_key(&gone[0]), "it cools before another dial");
        assert!(state.candidates.iter().any(|q| q.addr == gone[0]), "and waits in the queue, to be asked for gossip again");
    }

    #[tokio::test]
    async fn a_cold_start_whose_gossip_names_only_the_introducers_peers_still_pairs() {
        // No pin, no store: the introducer names A, B and C, and each of the
        // three gossips those same three addresses and nobody else. Were a
        // second naming of a connected address thrown away, the pool would
        // hold one source for as long as discovery kept answering alike, and
        // every money request would fail with three healthy peers in three
        // network groups connected. Each address keeps every source that
        // named it instead, and the pair stands one connection for the
        // introducer and another for gossip.
        let everyone: Arc<std::sync::Mutex<Vec<SocketAddr>>> = Arc::new(std::sync::Mutex::new(Vec::new()));
        let gossiping_everyone = |everyone: Arc<std::sync::Mutex<Vec<SocketAddr>>>| -> Handler {
            let base = node(vec![state(4, 50, None)], (1, None), vec![]);
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers {
                    let named = everyone.lock().unwrap().iter().map(|a| TimestampedPeerInfo::new(a.ip().to_string(), a.port(), 1)).collect();
                    vec![reply(&RespondPeers::new(named))]
                } else {
                    base(m)
                }
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), gossiping_everyone(everyone.clone())).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), gossiping_everyone(everyone.clone())).await;
        let c = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), gossiping_everyone(everyone.clone())).await;
        *everyone.lock().unwrap() = vec![a.addr, b.addr, c.addr];
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer), (c.addr, Source::Introducer)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        let conns = lane.live_conns().await;
        assert_eq!(conns.len(), 3, "the three stay connected: {:?}", conns.iter().map(|p| p.addr()).collect::<Vec<_>>());
        assert!(conns.iter().all(|p| p.source() == Source::Introducer), "each is held under the introducer, which named it first");
        assert!(conns.iter().all(|p| p.sources().named_by(Source::Gossip)), "and remembers that gossip named it too");
        for n in [&a, &b, &c] {
            assert!(n.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::RequestPeers), "{} was asked for gossip", n.addr);
        }
        assert!(lane.state.lock().await.candidates.is_empty(), "a connected address is never queued again");
    }

    #[tokio::test]
    async fn peers_cutting_a_listing_at_different_blocks_still_agree() {
        // The same history on both: A serves it in one page through height
        // 100; B hits its item limit at 92 and finishes on a second request.
        // Coin 4 was created at 80 and spent at 95: its latest change is past
        // the cut, so B's first page leaves it out while A's page has it
        // spent; judged over the changes up to 92 the pages agree, A shows the
        // header the cursor names, and the second request brings the rest.
        // Nobody is evicted.
        let history = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None), state(4, 80, Some(95))];
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history.clone(), None, None)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history, Some(92), None)).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let first = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert_eq!(
            first.records.iter().map(|r| (r.coin.amount, r.confirmed_block_index, r.spent)).collect::<Vec<_>>(),
            vec![(2, 80, true), (1, 90, false)],
            "as of height 92: the coin confirmed at 95 is not there yet"
        );
        assert!(first.truncated);
        assert_eq!(decode_cursor(first.next_cursor.as_deref().unwrap()).unwrap(), (92, header_at(92, genesis()).header_hash(), 100, header_at(100, genesis()).header_hash()));
        assert_eq!(headers_asked(&a), 2, "the binding at 0, then the header at 92");
        let rest = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, first.next_cursor).await.unwrap();
        assert_eq!(
            rest.records.iter().map(|r| (r.coin.amount, r.confirmed_block_index, r.spent)).collect::<Vec<_>>(),
            vec![(4, 80, true), (3, 95, false)],
            "the changes past 92: the spend of coin 4 and the new coin 3"
        );
        assert!(!rest.truncated && rest.next_cursor.is_none());
        assert_eq!(lane.live_count().await, 2, "two honest peers, both kept");
    }

    #[tokio::test]
    async fn a_cursor_goes_out_only_when_every_peer_shows_its_header() {
        // B cuts its page at 92 on another fork: same coins, another header
        // there. A, asked for the header at 92, shows the real one, so the
        // pair disagrees now rather than handing out a cursor A would reject
        // as a reorg one request later.
        let history = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)];
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history.clone(), None, None)).await;
        let fork = Bytes32::new([0xAB; 32]);
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history, Some(92), Some(fork))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(headers_asked(&a), 2, "the binding at 0, then the header at 92");
        assert_eq!(lane.live_count().await, 0, "both public peers let go");
    }

    #[tokio::test]
    async fn a_coin_only_the_peer_ahead_has_seen_leaves_the_lookup_incomplete() {
        // A stands at 100 and lists the coin created there; B stands at 99
        // and has never seen it. Taken as of 99 both answers are empty, but
        // the lookup is cut short rather than complete, so the wallet lease
        // keeps a spend of that coin parked instead of taking the coin for gone.
        let a = full_node(vec![state(7, 100, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(99))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(7).coin_id()], true, None).await.unwrap();
        assert!(got.records.is_empty(), "nothing both peers have seen");
        assert!(got.truncated && got.next_cursor.is_none(), "incomplete, not complete-and-absent");
        assert_eq!(lane.live_count().await, 2, "neither peer is at fault");
    }

    #[tokio::test]
    async fn a_peak_that_moves_during_a_lookup_dates_it_again_or_leaves_it_unanswered() {
        // A announces a new peak together with its first coin-state answer:
        // read after the answer, that peak would date states computed a block
        // earlier a block late. The lookup is asked again and dated by a peak
        // that stood still; a peer whose peak moves on every try is reported
        // unanswered rather than judged.
        let bump = |every: bool| -> Handler {
            let base = node(vec![state(1, 90, None)], (1, None), vec![]);
            let calls = Arc::new(std::sync::atomic::AtomicU32::new(0));
            Arc::new(move |m: &Message| {
                let mut out = Vec::new();
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestCoinState {
                    let n = calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if every || n == 0 {
                        let height = 101 + n;
                        out.push(reply(&NewPeakWallet::new(header_at(height, genesis()).header_hash(), height, 0, 0)));
                    }
                }
                out.extend(base(m));
                out
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), bump(false)).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let settled_lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(settled_lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        let asked = a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestCoinState).count();
        assert_eq!(asked, 2, "asked again once the peak had moved");
        assert_eq!(settled_lane.live_count().await, 2);

        let restless = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), bump(true)).await;
        let d = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let restless_lane = lane(vec![(restless.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let restless_money = PeerLane::new(restless_lane.clone(), Trust::Agreed);
        let err = restless_money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap_err();
        assert!(err.to_string().contains("moved"), "{err}");
        let asked = restless.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestCoinState).count();
        assert_eq!(asked, PEAK_SETTLE_ATTEMPTS, "every try was spent");
    }

    #[test]
    fn pages_are_judged_over_the_changes_both_peers_have_reached() {
        let hash = |h: u32| header_at(h, genesis()).header_hash();
        let page = |states: Vec<CoinState>, height: u32, finished: bool, knowledge: u32| Page {
            states,
            height,
            header_hash: hash(height),
            finished,
            knowledge,
            knowledge_hash: hash(knowledge),
            since: None,
            pending: vec![],
        };
        let amounts = |l: &CoinListing| l.records.iter().map(|r| (r.coin.amount, r.spent)).collect::<Vec<_>>();
        // One peer a block ahead sees a spend the other does not yet: taken as
        // of 100 both agree, and the listing is complete.
        let behind = page(vec![state(1, 90, None), state(2, 80, None)], 100, true, 100);
        let ahead = page(vec![state(1, 90, None), state(2, 80, Some(101))], 101, true, 101);
        let settled = settle_pages(&[behind.clone(), ahead], true, None).unwrap();
        assert_eq!(amounts(&settled.listing), vec![(2, false), (1, false)]);
        assert!(!settled.listing.truncated && settled.listing.next_cursor.is_none());
        assert_eq!((settled.at, settled.unverified), ((100, hash(100)), vec![1]), "complete, yet the peer ahead is to show the header at 100");
        assert_eq!((settled.knowledge_at, settled.unverified_knowledge), ((100, hash(100)), vec![1]), "the same header: asked once");
        // A coin only the peer ahead has seen: the listing is cut short, not complete without it.
        let newer = page(vec![state(1, 90, None), state(2, 80, None), state(3, 101, None)], 101, true, 101);
        let settled = settle_pages(&[behind.clone(), newer], true, None).unwrap();
        assert_eq!(amounts(&settled.listing), vec![(2, false), (1, false)]);
        assert!(settled.listing.truncated && settled.listing.next_cursor.is_none(), "incomplete, no cursor");
        // A page cut at 92 by a peer that knows the whole history (coin 4 was
        // spent at 95, so its latest change is past the cut and it is not on
        // the page) against a finished page through 100: the changes up to 92
        // agree, the listing continues from 92, and the finished peer must
        // show the header there before the cursor goes out.
        let whole = page(vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None), state(4, 80, Some(95))], 100, true, 100);
        let cut = page(vec![state(1, 90, None), state(2, 80, Some(85))], 92, false, 100);
        let settled = settle_pages(&[whole.clone(), cut.clone()], true, None).unwrap();
        assert_eq!(amounts(&settled.listing), vec![(2, true), (1, false)]);
        assert!(settled.listing.truncated);
        assert_eq!(settled.at, (92, hash(92)));
        assert_eq!(settled.unverified, vec![0], "the finished peer stands above 92");
        // The same cut by a peer whose view stopped at 93, before the spend:
        // it lists coin 4 unspent, and the whole page, taken as of 93, agrees.
        let lagging_cut = page(vec![state(1, 90, None), state(2, 80, Some(85)), state(4, 80, None)], 92, false, 93);
        let settled = settle_pages(&[whole.clone(), lagging_cut], true, None).unwrap();
        let mut got: Vec<u64> = settled.listing.records.iter().map(|r| r.coin.amount).collect();
        got.sort_unstable();
        assert_eq!(got, vec![1, 2, 4]);
        // Two pages cut at 92 alike, one peer's view at 100 and the other's
        // at 101: judged as of 100, where the peer at 101 is to show the
        // header, its boundary telling nothing of it.
        let level = page(vec![state(1, 90, None), state(2, 80, Some(85))], 92, false, 100);
        let higher = page(vec![state(1, 90, None), state(2, 80, Some(85))], 92, false, 101);
        let settled = settle_pages(&[level.clone(), higher], true, None).unwrap();
        assert_eq!((settled.at, settled.unverified), ((92, hash(92)), vec![]), "the boundaries agree");
        assert_eq!((settled.knowledge_at, settled.unverified_knowledge), ((100, hash(100)), vec![1]), "the peer at 101 is to show the header at 100");
        // A page cut at the very height judged names the header there
        // itself: nothing to ask, and another header there is a disagreement.
        let cut_at_100 = page(vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)], 100, false, 103);
        let settled = settle_pages(&[level.clone(), cut_at_100.clone()], true, None).unwrap();
        assert_eq!((settled.at, settled.unverified), ((92, hash(92)), vec![1]));
        assert_eq!((settled.knowledge_at, settled.unverified_knowledge), ((100, hash(100)), vec![]), "its boundary header is the header at 100");
        let elsewhere_at_100 = Page { header_hash: Bytes32::new([0xAB; 32]), ..cut_at_100 };
        assert!(settle_pages(&[level, elsewhere_at_100], true, None).is_none());
        // Two pages cut at 92 naming different headers there: no verdict.
        let fork = Page { header_hash: Bytes32::new([0xAB; 32]), ..cut.clone() };
        assert!(settle_pages(&[cut.clone(), fork], true, None).is_none());
        // A real difference below the common height is still no verdict.
        let other = page(vec![state(1, 90, None), state(2, 81, None)], 100, true, 100);
        assert!(settle_pages(&[behind, other], true, None).is_none());
        // Coin-state lookups: a coin created above the lower peak is hidden, so the lookup is cut short.
        let seen = page(vec![state(7, 100, None)], 100, true, 100);
        let unseen = page(vec![], 99, true, 99);
        let states = settle_states(&[seen, unseen], true).unwrap();
        assert!(states.listing.records.is_empty() && states.listing.truncated && states.listing.next_cursor.is_none());
        assert_eq!((states.at, states.unverified), ((99, hash(99)), vec![0]), "judged at 99 under the lower peer's header, which the peer at 100 is to show");
        // A continuation after 92 judged with a peer a block behind: the peer
        // at 100 lists coin 5 (created at 90, spent at 100); the peer at 99
        // does not, the latest change it knows of (90) lying before the start.
        // Taken as of 99 the spend is undone and the coin falls back before
        // 92, where an earlier page told of it: left out, the pages agree.
        let ahead = Page { since: Some(92), ..page(vec![state(5, 90, Some(100))], 100, true, 100) };
        let behind_too = Page { since: Some(92), ..page(vec![], 99, true, 99) };
        let settled = settle_pages(&[ahead, behind_too], true, None).unwrap();
        assert!(settled.listing.records.is_empty() && !settled.listing.truncated, "nothing changed in (92, 99]");
        // The peer ahead cut its page at 92 and keeps coin 6, spent at 100 on
        // its chain, for a later page; the peer behind, finished at 99, lists
        // it unspent. Unknown on the cut page, not absent: left out, the
        // listing cut short with no cursor, and no verdict against either.
        let finished_behind = page(vec![state(6, 80, None)], 99, true, 99);
        let cut_ahead = page(vec![], 92, false, 100);
        let settled = settle_pages(&[finished_behind.clone(), cut_ahead], true, None).unwrap();
        assert!(settled.listing.records.is_empty() && settled.listing.truncated && settled.listing.next_cursor.is_none());
        // The same cut page from a peer that knows no more than the other:
        // the coin would be on it, so its absence is a disagreement.
        let cut_level = page(vec![], 92, false, 99);
        assert!(settle_pages(&[finished_behind, cut_level], true, None).is_none());
        // Coin-state lookups: a coin a capped lookup never got to is unknown
        // there and the lookup is cut short, not disagreed; a finished lookup
        // that lacks it disagrees.
        let all = page(vec![state(1, 90, None), state(2, 80, None)], 100, true, 100);
        let capped = Page { pending: vec![coin(2).coin_id()], ..page(vec![state(1, 90, None)], 100, false, 100) };
        let states = settle_states(&[all.clone(), capped], true).unwrap();
        assert_eq!(amounts(&states.listing), vec![(1, false)]);
        assert!(states.listing.truncated);
        // Two lookups at one height on different headers: the same coins on another fork disagree.
        let other_header = Page { header_hash: Bytes32::new([0xAB; 32]), ..all.clone() };
        assert!(settle_states(&[all.clone(), other_header], true).is_none());
        let short = page(vec![state(1, 90, None)], 100, true, 100);
        assert!(settle_states(&[all, short], true).is_none());
    }

    #[tokio::test]
    async fn a_continuation_judged_with_a_peer_a_block_behind_leaves_out_what_an_earlier_page_told() {
        // From the cursor at 92: A, at 100, lists coin 5 (created at 90, spent
        // at 100); B, at 99, has nothing to say, the coin's latest change it
        // knows of (90) lying before the start. Taken as of 99 the spend is
        // undone and the coin falls back before 92, so the pages agree on an
        // empty continuation and both peers stay.
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(vec![state(5, 90, Some(100))], None, None)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(99)), paged_to(vec![state(5, 90, None)], 99, None, None)).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let cursor = encode_cursor(92, header_at(92, genesis()).header_hash(), 99, header_at(99, genesis()).header_hash());
        let rest = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, Some(cursor)).await.unwrap();
        assert!(rest.records.is_empty(), "{:?}", rest.records);
        assert!(!rest.truncated && rest.next_cursor.is_none());
        assert_eq!(lane.live_count().await, 2, "both honest peers kept");
    }

    #[tokio::test]
    async fn a_coin_the_peer_ahead_keeps_for_a_later_page_is_unknown_not_absent() {
        // A, finished at 99, lists coin 6 unspent. B, at 100, saw it spent
        // there and cuts its first page at 92, so the coin is not on it: B
        // keeps it for the page after. Neither peer is wrong; the coin is
        // unknown on B's page, the listing comes back cut short with no
        // cursor, and both peers stay.
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(99)), paged_to(vec![state(6, 80, None)], 99, None, None)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(vec![state(6, 80, Some(100))], Some(92), None)).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert!(got.records.is_empty(), "{:?}", got.records);
        assert!(got.truncated && got.next_cursor.is_none(), "incomplete, no cursor");
        assert_eq!(lane.live_count().await, 2, "no verdict against either peer");
    }

    #[tokio::test]
    async fn a_capped_coin_state_lookup_leaves_the_rest_unknown_not_disagreed() {
        // Nine coins asked for: A answers for all nine at once; B answers for
        // one id per request and runs out of rounds with one to go. The ninth
        // is unknown on B's side, not absent: the eight both answered for come
        // back, the lookup is cut short, and nobody is evicted.
        let history: Vec<CoinState> = (1u8..=9).map(|n| state(n, 50 + u32::from(n), None)).collect();
        let a = full_node(history.clone(), (1, None), Some(peak_at(100))).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), capped(history.clone(), 1)).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let names: Vec<Bytes32> = history.iter().map(|s| s.coin.coin_id()).collect();
        let got = money.coin_records_by_names(names, true, None).await.unwrap();
        assert_eq!(got.records.len(), STATE_ROUNDS, "one id per round");
        assert!(got.truncated && got.next_cursor.is_none());
        assert_eq!(lane.live_count().await, 2);
    }

    #[tokio::test]
    async fn a_peak_renamed_at_the_same_height_during_a_lookup_is_asked_again() {
        // A stood on another header at height 100, and its first answer comes
        // with a new peak at the SAME height, B's header: a same-height reorg
        // between the two readings (onto B's chain, so the two then agree).
        // Height alone would pass it; the lookup is asked again and dated by a
        // peak that stood still, header and all. The same for a listing page
        // cut at its item limit.
        let renamed = |kind: chia_protocol::ProtocolMessageTypes, base: Handler| -> Handler {
            let calls = Arc::new(std::sync::atomic::AtomicU32::new(0));
            Arc::new(move |m: &Message| {
                let mut out = Vec::new();
                if m.msg_type == kind && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 {
                    out.push(reply(&NewPeakWallet::new(header_at(100, genesis()).header_hash(), 100, 0, 0)));
                }
                out.extend(base(m));
                out
            })
        };
        let one = vec![state(1, 90, None)];
        let elsewhere = Peak { height: 100, header_hash: Bytes32::new([0xAB; 32]) };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(elsewhere), renamed(chia_protocol::ProtocolMessageTypes::RequestCoinState, node(one.clone(), (1, None), vec![]))).await;
        let b = full_node(one, (1, None), Some(peak_at(100))).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        let asked = a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestCoinState).count();
        assert_eq!(asked, 2, "asked again once the peak had changed header");
        assert_eq!(lane_ab.live_count().await, 2);

        let history = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)];
        let c = spawn("mocknet", NodeType::FullNode, genesis(), Some(elsewhere), renamed(chia_protocol::ProtocolMessageTypes::RequestPuzzleState, paged(history.clone(), Some(92), None))).await;
        let d = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history, None, None)).await;
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_cd.clone(), Trust::Agreed);
        let first = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert!(first.truncated && first.next_cursor.is_some());
        let asked = c.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count();
        assert_eq!(asked, 2, "the cut page was asked for again");
        assert_eq!(lane_cd.live_count().await, 2);
    }

    #[test]
    fn a_discovered_address_off_the_public_internet_is_never_queued() {
        // The introducer, gossip and the store name addresses the lane cannot
        // vouch for: a loopback, LAN, link-local, carrier-grade NAT or
        // documentation address among them, mapped into IPv6 or not, is set
        // aside, so a stranger's word never has the node probe its own
        // network. The dialer reads the queue alone, so what is set aside is
        // never dialled; only a pin may name such an address, and pins are
        // resolved and dialled on their own, never queued here.
        let mut state = LaneState { public_only: true, ..LaneState::default() };
        let shady = [
            "127.0.0.1:58444",
            "10.0.0.7:58444",
            "192.168.1.9:58444",
            "172.16.0.2:58444",
            "169.254.1.1:58444",
            "100.64.0.1:58444",
            "0.0.0.0:58444",
            "203.0.113.5:58444",
            "[::1]:58444",
            "[fe80::1]:58444",
            "[fd00::1]:58444",
            "[::ffff:10.0.0.7]:58444",
            "[2001:db8::1]:58444",
        ];
        for (i, addr) in shady.iter().enumerate() {
            let source = [Source::Introducer, Source::Gossip, Source::Store][i % 3];
            push_candidates(&mut state, vec![Candidate::new(addr.parse().unwrap(), source)]);
        }
        assert!(state.candidates.is_empty(), "{:?}", state.candidates);
        let public: Vec<SocketAddr> = ["1.2.3.4:58444", "[2001:4860::8888]:58444", "[::ffff:5.6.7.8]:58444"].iter().map(|a| a.parse().unwrap()).collect();
        push_candidates(&mut state, public.iter().map(|addr| Candidate::new(*addr, Source::Gossip)).collect());
        let queued: Vec<SocketAddr> = state.candidates.iter().map(|c| c.addr).collect();
        assert_eq!(queued, vec![public[0], public[1], "5.6.7.8:58444".parse().unwrap()], "public addresses queued, the mapped one as its IPv4");
        // The tests' own mock full nodes listen on loopback: without the judge they are admitted.
        let mut lax = LaneState::default();
        push_candidates(&mut lax, vec![Candidate::new("127.0.0.1:58444".parse().unwrap(), Source::Gossip)]);
        assert_eq!(lax.candidates.len(), 1);
    }

    #[tokio::test]
    async fn a_peer_ahead_on_another_fork_with_the_same_coins_is_a_disagreement() {
        // B stands two blocks above A and lists the very same coins, but the
        // header it serves at A's height is another chain's. Agreement on the
        // coins alone would take B's word for A's chain; the pair disagrees,
        // for a finished listing (no cursor to tell by) and a coin-state
        // lookup alike. On one chain, the header shown, the same two heights
        // agree.
        let forked = |base: Handler, at: u32| -> Handler {
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height == at {
                        return vec![reply(&RespondBlockHeader::new(header_at(at, Bytes32::new([0xAB; 32]))))];
                    }
                }
                base(m)
            })
        };
        let history = vec![state(1, 90, None), state(2, 80, Some(85))];
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged_to(history.clone(), 100, None, None)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(102)), forked(paged_to(history.clone(), 102, None, None), 100)).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(headers_asked(&b), 2, "the binding at 0, then the header at 100");
        assert_eq!(lane_ab.live_count().await, 0, "both public peers let go");

        let c = full_node(history.clone(), (1, None), Some(peak_at(100))).await;
        let d = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(102)), forked(node(history.clone(), (1, None), vec![]), 100)).await;
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_cd.clone(), Trust::Agreed);
        let err = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(headers_asked(&d), 2, "the binding at 0, then the header at 100");
        assert_eq!(lane_cd.live_count().await, 0);

        let e = full_node(history.clone(), (1, None), Some(peak_at(100))).await;
        let f = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(102)), paged_to(history, 102, None, None)).await;
        let lane_ef = lane(vec![(e.addr, Source::Introducer), (f.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ef.clone(), Trust::Agreed);
        let got = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert_eq!(got.records.len(), 2);
        assert!(!got.truncated && got.next_cursor.is_none());
        assert_eq!(headers_asked(&f), 2, "F showed the header at 100");
        assert_eq!(headers_asked(&e), 1, "E, at the height judged, had nothing to show beyond the binding");
        let got = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        assert_eq!(lane_ef.live_count().await, 2);
    }

    #[tokio::test]
    async fn a_peer_ahead_shows_the_header_at_the_height_the_pages_are_taken_as_of() {
        // A and B both cut their pages at 92 on one header, A's view at 100
        // and B's at 101. The pages are taken as of 100, B's included, so B is
        // to show the header at 100 although its boundary says nothing of it:
        // on another chain there (the same coins, the same boundary header)
        // the pair disagrees; on the same chain the cursor goes out, B having
        // shown the header at 100 and A, at the height judged, nothing beyond
        // the binding.
        let forked = |base: Handler, at: u32| -> Handler {
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height == at {
                        return vec![reply(&RespondBlockHeader::new(header_at(at, Bytes32::new([0xAB; 32]))))];
                    }
                }
                base(m)
            })
        };
        let history = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)];
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history.clone(), Some(92), None)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(101)), forked(paged_to(history.clone(), 101, Some(92), None), 100)).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(headers_asked(&b), 2, "the binding at 0, then the header at 100");
        assert_eq!(lane_ab.live_count().await, 0, "both public peers let go");

        let c = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged(history.clone(), Some(92), None)).await;
        let d = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(101)), paged_to(history, 101, Some(92), None)).await;
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_cd.clone(), Trust::Agreed);
        let first = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert!(first.truncated);
        assert_eq!(decode_cursor(first.next_cursor.as_deref().unwrap()).unwrap(), (92, header_at(92, genesis()).header_hash(), 100, header_at(100, genesis()).header_hash()));
        assert_eq!(headers_asked(&d), 2, "the binding at 0, then the header at 100");
        assert_eq!(headers_asked(&c), 1, "nothing beyond the binding");
        assert_eq!(lane_cd.live_count().await, 2);
    }

    #[tokio::test]
    async fn a_page_reaching_past_the_announced_peak_waits_for_the_announcement() {
        // A's announcement stands at 100 while it answers from a chain
        // beyond: its page, cut at 105, reaches past the peak it would be
        // dated by. Taken as of 100, coin 3 (created at 102) would be left
        // out while B's boundary at 103 went out as the cursor, passing the
        // coin for good: a funded wallet reading as empty. The page is asked
        // for again; A's announcement catches up with the second request
        // (106, read before that answer, so the attempt is spent on a moved
        // peak), and the third page is dated by 106 and judged as of B's
        // 104, coin 3 on it. C, whose announcement never catches up, leaves
        // the listing unanswered: non-final, and C is let go to be dialled
        // again later, as a peer whose peak never stands still is; D stays.
        let history = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 102, None), state(4, 110, None)];
        let catching_up = |base: Handler| -> Handler {
            let calls = Arc::new(std::sync::atomic::AtomicU32::new(0));
            Arc::new(move |m: &Message| {
                let mut out = Vec::new();
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPuzzleState && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 1 {
                    out.push(reply(&NewPeakWallet::new(header_at(106, genesis()).header_hash(), 106, 0, 0)));
                }
                out.extend(base(m));
                out
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), catching_up(paged_to(history.clone(), 106, Some(105), None))).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(104)), paged_to(history.clone(), 104, Some(103), None)).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        let first = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        let mut amounts: Vec<u64> = first.records.iter().map(|r| r.coin.amount).collect();
        amounts.sort_unstable();
        assert_eq!(amounts, vec![1, 2, 3], "coin 3, created at 102, is on the page judged as of 104");
        assert!(first.truncated);
        assert_eq!(decode_cursor(first.next_cursor.as_deref().unwrap()).unwrap(), (103, header_at(103, genesis()).header_hash(), 104, header_at(104, genesis()).header_hash()));
        let asked = a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count();
        assert_eq!(asked, 3, "the stale page, the page under a moved peak, the page taken");
        assert_eq!(headers_asked(&a), 3, "the binding at 0, the header at 103 and the header at 104");
        assert_eq!(lane_ab.live_count().await, 2);

        let c = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged_to(history.clone(), 106, Some(105), None)).await;
        let d = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(104)), paged_to(history, 104, Some(103), None)).await;
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_cd.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("below its own page"), "{err}");
        let asked = c.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count();
        assert_eq!(asked, PEAK_SETTLE_ATTEMPTS, "every try was spent");
        assert_eq!(lane_cd.live_count().await, 1, "C let go as any peer whose page cannot be dated, D kept");
    }

    #[tokio::test]
    async fn a_finished_page_made_while_the_peak_moved_is_asked_again() {
        // A announces a new peak together with its finished page. The page
        // names the peak the node read before it queried its coins, and a
        // reorg in between would put another chain's coins under that header;
        // the page is asked for again and taken once the peak stood still. A
        // peer whose peak moves on every try is reported unanswered rather
        // than judged.
        let bump = |every: bool| -> Handler {
            let base = node(vec![state(1, 90, None)], (1, None), vec![]);
            let calls = Arc::new(std::sync::atomic::AtomicU32::new(0));
            Arc::new(move |m: &Message| {
                let mut out = Vec::new();
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPuzzleState {
                    let n = calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if every || n == 0 {
                        let height = 101 + n;
                        out.push(reply(&NewPeakWallet::new(header_at(height, genesis()).header_hash(), height, 0, 0)));
                    }
                }
                out.extend(base(m));
                out
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), bump(false)).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let settled_lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(settled_lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        assert!(!got.truncated && got.next_cursor.is_none());
        let asked = a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count();
        assert_eq!(asked, 2, "the finished page was asked for again once the peak had moved");
        assert_eq!(settled_lane.live_count().await, 2);

        let restless = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), bump(true)).await;
        let d = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let restless_lane = lane(vec![(restless.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let restless_money = PeerLane::new(restless_lane.clone(), Trust::Agreed);
        let err = restless_money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("moved"), "{err}");
        let asked = restless.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count();
        assert_eq!(asked, PEAK_SETTLE_ATTEMPTS, "every try was spent");
    }

    #[tokio::test]
    async fn a_peak_announced_at_the_top_of_the_range_breaks_no_arithmetic() {
        // A peak height is an untrusted u32. Announced at u32::MAX beside
        // another announcement to measure against, it used to overflow the lag
        // arithmetic (a panic under overflow checks, a wrong verdict without);
        // the peer at 100 is the one that lags, and the pair at the top agrees.
        // Stale, such a peak has no block above it to ask for: the announcement
        // is not credible and the connection is let go.
        let top = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(u32::MAX))).await;
        let near = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(u32::MAX - 2))).await;
        let behind = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane_three = lane(vec![(top.addr, Source::Introducer), (near.addr, Source::Gossip), (behind.addr, Source::Store)], vec![], false, None);
        let money = PeerLane::new(lane_three.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), u32::MAX - 2, "the agreed peak is the lower of the pair at the top");
        assert_eq!(lane_three.live_count().await, 2, "the peer at 100 lags and is let go");

        let lane_top = lane(vec![(top.addr, Source::Introducer)], vec![], false, None);
        let carrier = PeerLane::new(lane_top.clone(), Trust::Carrier);
        assert_eq!(carrier.peak_height().await.unwrap(), u32::MAX);
        for conn in lane_top.live_conns().await {
            conn.mark_peak_stale();
        }
        let err = carrier.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("not credible"), "{err}");
        assert_eq!(lane_top.live_count().await, 0, "the connection is let go");
    }

    #[tokio::test]
    async fn a_reorg_above_the_cursor_boundary_starts_the_listing_over() {
        // Coin 4, created at 80 and spent at 100, is not on the page through 92
        // (its latest change lies past the cut). Both peers then reorganise to
        // a chain ending at 99 on which the spend never happened: header 92
        // survives, so the resumed request would list the changes past 92, coin
        // 4 (latest change 80) not among them, and the listing would finish
        // complete without it, an unspent coin gone from the wallet's view. The
        // cursor names the height the first page was judged at (100) and the
        // header there; the peers no longer have it, so the resumed listing is
        // refused and the next one starts over, coin 4 back and unspent.
        let history = vec![state(1, 90, None), state(4, 80, Some(100))];
        let undone = vec![state(1, 90, None), state(4, 80, None)];
        let reorged = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let reorgable = || -> Handler {
            let before = paged(history.clone(), Some(92), None);
            let after = paged_to(undone.clone(), 99, None, None);
            let reorged = reorged.clone();
            Arc::new(move |m: &Message| {
                if !reorged.load(std::sync::atomic::Ordering::SeqCst) {
                    return before(m);
                }
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height > 99 {
                        return vec![reply(&RejectHeaderRequest::new(req.height))];
                    }
                }
                after(m)
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), reorgable()).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), reorgable()).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let first = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, None).await.unwrap();
        assert_eq!(first.records.iter().map(|r| r.coin.amount).collect::<Vec<_>>(), vec![1], "coin 4's spend lies past the cut");
        assert!(first.truncated);
        let cursor = first.next_cursor.clone().unwrap();
        assert_eq!(
            decode_cursor(&cursor).unwrap(),
            (92, header_at(92, genesis()).header_hash(), 100, header_at(100, genesis()).header_hash()),
            "the cursor names the boundary and the height the page was judged at"
        );
        reorged.store(true, std::sync::atomic::Ordering::SeqCst);
        let err = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, Some(cursor)).await.unwrap_err();
        assert!(matches!(err, ChainError::Refused(_)) && err.to_string().contains("reorganised"), "{err}");
        assert_eq!(lane.live_count().await, 2, "a reorg is nobody's fault");
        let again = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, None).await.unwrap();
        let mut amounts: Vec<u64> = again.records.iter().map(|r| r.coin.amount).collect();
        amounts.sort_unstable();
        assert_eq!(amounts, vec![1, 4], "started over, coin 4 is back, unspent");
        assert!(!again.truncated && again.next_cursor.is_none());
    }

    #[tokio::test]
    async fn pages_from_views_too_far_apart_are_not_judged() {
        // Both peers announced 100 when the pair was chosen, but B's finished
        // page stands at a height it never announced, more than MAX_PEAK_LAG
        // above A's. Taken as of 100 the pages would agree; they are not
        // judged, the verdict is non-final, and nobody is evicted.
        let history = vec![state(1, 90, None)];
        let a = full_node(history.clone(), (1, None), Some(peak_at(100))).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), paged_to(history, 100 + MAX_PEAK_LAG + 4, None, None)).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("apart"), "{err}");
        assert_eq!(lane.live_count().await, 2, "a non-final verdict evicts nobody");
    }

    #[tokio::test]
    async fn a_peer_that_stops_answering_header_requests_is_let_go() {
        // B answers the coin request but not the header request that follows
        // (a message of another kind is no answer). The verdict is non-final
        // and B leaves the pool, so the next request does not run into it again.
        let history = vec![state(1, 90, None)];
        let mute_headers = |base: Handler| -> Handler {
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height > 0 {
                        return vec![reply(&RespondPeers::new(vec![]))];
                    }
                }
                base(m)
            })
        };
        let a = full_node(history.clone(), (1, None), Some(peak_at(100))).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(102)), mute_headers(paged_to(history, 102, None, None))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(matches!(err, ChainError::Unanswered(_)), "{err}");
        // The close runs off the lane's lock; let it start.
        tokio::task::yield_now().await;
        let live = lane.live_conns().await;
        assert_eq!(live.len(), 1, "the peer that gave no answer is gone from the pool");
        assert_eq!(live[0].addr(), a.addr);
    }

    #[tokio::test]
    async fn a_reorg_after_the_cursor_check_still_starts_the_listing_over() {
        // As in a_reorg_above_the_cursor_boundary_starts_the_listing_over, but
        // the peers reorganise the moment the resumed request reaches them: a
        // header check made before the request would pass on the old chain and
        // the page come from the new one, coin 4's undone spend lost. The
        // header is asked for after the page, inside the peak bracket, so the
        // listing is refused all the same.
        let history = vec![state(1, 90, None), state(4, 80, Some(100))];
        let undone = vec![state(1, 90, None), state(4, 80, None)];
        let flipping = || -> Handler {
            let before = paged(history.clone(), Some(92), None);
            let after = paged_to(undone.clone(), 99, None, None);
            let reorged = Arc::new(std::sync::atomic::AtomicBool::new(false));
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPuzzleState {
                    let req = RequestPuzzleState::from_bytes(&m.data).unwrap();
                    if req.previous_height == Some(92) {
                        reorged.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                }
                if !reorged.load(std::sync::atomic::Ordering::SeqCst) {
                    return before(m);
                }
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height > 99 {
                        return vec![reply(&RejectHeaderRequest::new(req.height))];
                    }
                }
                after(m)
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), flipping()).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), flipping()).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let first = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, None).await.unwrap();
        assert!(first.truncated);
        let err = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, first.next_cursor).await.unwrap_err();
        assert!(matches!(err, ChainError::Refused(_)) && err.to_string().contains("reorganised"), "{err}");
        assert_eq!(lane.live_count().await, 2);
        let again = money.coin_records_by_puzzle_hash(Bytes32::new([9u8; 32]), false, None).await.unwrap();
        let mut amounts: Vec<u64> = again.records.iter().map(|r| r.coin.amount).collect();
        amounts.sort_unstable();
        assert_eq!(amounts, vec![1, 4], "started over, coin 4 is back, unspent");
    }

    #[tokio::test]
    async fn a_lagging_pin_does_not_block_a_healthy_one() {
        // Pin A lags ten blocks; pin B and the public peer stand at 110. The
        // pair tried first, A with the public peer, is out of step, and a pin
        // is never let go; the choice is made again without A, and B pairs
        // with the public peer. A stays connected, to catch up.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(110))).await;
        let public = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(110))).await;
        let lane = lane(vec![(public.addr, Source::Introducer)], vec![a.addr.to_string(), b.addr.to_string()], false, None);
        // A carrier read connects the pins; A is put first, so the agreed
        // choice tries it first, whatever order the dials finished in.
        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        {
            let mut state = lane.state.lock().await;
            assert_eq!(state.conns.len(), 2, "both pins connected");
            state.conns.sort_by_key(|c| c.addr() != a.addr);
        }
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 110, "B and the public peer agree");
        let got = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        assert_eq!(lane.live_count().await, 3, "the lagging pin stays connected");
    }

    #[tokio::test]
    async fn a_carrier_only_session_fills_the_store_for_the_next_run() {
        // A presence-only session reads from one peer at a time; the peers that
        // answer are remembered all the same, so the next run starts from the
        // store rather than the introducer. Restored as a stored peer, A is no
        // fresher than before.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("carrier-store");
        let _ = std::fs::remove_file(&store);
        let first_run = lane(vec![(a.addr, Source::Introducer)], vec![], false, Some(store.clone()));
        let carrier = PeerLane::new(first_run.clone(), Trust::Carrier);
        assert_eq!(carrier.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        assert_eq!(load_store(&store).iter().map(|p| p.addr.clone()).collect::<Vec<_>>(), vec![a.addr.to_string()], "the carrier's peer is remembered");

        let second_run = lane(vec![], vec![], false, Some(store.clone()));
        assert_eq!(PeerLane::new(second_run.clone(), Trust::Carrier).peak_height().await.unwrap(), 100, "served from the store, no seeds");
        let conns = second_run.live_conns().await;
        assert_eq!(conns.len(), 1);
        assert_eq!(conns[0].source(), Source::Store);
        assert_eq!(load_store(&store).len(), 1, "a peak read remembers the peer too");
    }

    #[tokio::test]
    async fn an_agreed_peak_read_checks_an_announcement_older_than_half_a_minute() {
        // Both peers answer requests but announced their peak a minute ago. A
        // carrier read takes the announcement (its threshold is PEAK_STALE);
        // an agreed read, the publisher's era clock, asks for the block above
        // it first. The default mock serves it, so the chain moved on
        // unannounced: the stalled connection is let go, the read non-final.
        // A quiet chain (no block above) keeps its peak and the announcement
        // counts as fresh again.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        for conn in lane_ab.live_conns().await {
            conn.backdate_peak(PEAK_FRESH_AGREED + Duration::from_secs(30));
        }
        assert_eq!(PeerLane::new(lane_ab.clone(), Trust::Carrier).peak_height().await.unwrap(), 100, "a carrier read keeps a minute-old announcement");
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("stale"), "{err}");
        assert!(lane_ab.live_count().await < 2, "the stalled connection is let go");

        let quiet = |base: Handler| -> Handler {
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height > 100 {
                        return vec![reply(&RejectHeaderRequest::new(req.height))];
                    }
                }
                base(m)
            })
        };
        let c = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), quiet(node(vec![], (1, None), vec![]))).await;
        let d = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), quiet(node(vec![], (1, None), vec![]))).await;
        let lane_cd = lane(vec![(c.addr, Source::Introducer), (d.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_cd.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        for conn in lane_cd.live_conns().await {
            conn.backdate_peak(PEAK_FRESH_AGREED + Duration::from_secs(30));
        }
        assert_eq!(money.peak_height().await.unwrap(), 100, "a quiet chain keeps its peak");
        assert!(lane_cd.live_conns().await.iter().all(|c| c.peak_age().is_some_and(|age| age < PEAK_FRESH_AGREED)), "the announcements count as fresh again");
    }

    #[tokio::test]
    async fn two_stored_peers_the_introducer_names_in_full_keep_one_source_between_them() {
        // A warm start from a two-peer store, no pin: the introducer is asked
        // before the first dial (nothing fresh yet) and names both. Were both
        // relabelled, the pool would hold one source and no pair; the last
        // stored peer keeps its label, queued or connected alike, and the
        // money request is answered. (Named alone, with nothing fresh anywhere,
        // a stored peer still turns fresh:
        // a_queued_stored_candidate_the_introducer_names_becomes_fresh.)
        let a = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Store), (b.addr, Source::Store)], vec![], false, None);
        {
            let mut state = lane.state.lock().await;
            let named = vec![a.addr, b.addr].into_iter().map(|addr| Candidate::new(addr, Source::Introducer)).collect();
            push_candidates(&mut state, named);
            let sources: Vec<Source> = state.candidates.iter().map(|c| c.source()).collect();
            assert_eq!(sources, vec![Source::Introducer, Source::Store], "one relabelled, the last stored peer kept");
        }
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
        // Connected now, named again: the stored peer still keeps its label.
        {
            let mut state = lane.state.lock().await;
            let named = vec![a.addr, b.addr].into_iter().map(|addr| Candidate::new(addr, Source::Introducer)).collect();
            push_candidates(&mut state, named);
        }
        let conns = lane.live_conns().await;
        assert_eq!(conns.iter().filter(|p| p.source() == Source::Store).count(), 1, "the last stored connection is not relabelled");
        assert_eq!(conns.iter().filter(|p| p.source() == Source::Introducer).count(), 1);
        assert!(conns.iter().all(|p| p.sources().named_by(Source::Introducer) && p.sources().named_by(Source::Store)), "both remember both sources");
    }

    #[tokio::test]
    async fn the_introducer_naming_every_pooled_peer_promotes_no_more_than_the_cap() {
        // A warm start after a failed introducer lookup: three stored peers
        // and one gossiped fill the pool, none fresh, so no pair forms. The
        // introducer then names all four. Were all four relabelled, the pool
        // would hold one source only and no swap could pair it; the cap holds
        // for promotions as for dials, one connection keeps its source, and
        // the next request is answered.
        let mut nodes = Vec::new();
        for _ in 0..4 {
            nodes.push(full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await);
        }
        let seeds = vec![(nodes[0].addr, Source::Store), (nodes[1].addr, Source::Store), (nodes[2].addr, Source::Store), (nodes[3].addr, Source::Gossip)];
        let lane = lane(seeds, vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert!(money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.is_err(), "no fresh peer: no pair");
        assert_eq!(lane.live_count().await, 4, "the four connected all the same");
        {
            let mut state = lane.state.lock().await;
            let named = nodes.iter().map(|n| Candidate::new(n.addr, Source::Introducer)).collect();
            push_candidates(&mut state, named);
        }
        let conns = lane.live_conns().await;
        assert_eq!(conns.iter().filter(|p| p.source() == Source::Introducer).count(), PER_SOURCE_CAP, "promoted up to the cap");
        assert_eq!(conns.iter().filter(|p| p.source() != Source::Introducer).count(), 1, "one keeps its source");
        let got = money.coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
        assert_eq!(got.records.len(), 1);
    }

    #[test]
    fn a_candidate_the_pool_is_full_against_does_not_count_as_ready() {
        // Four connections and a candidate all in one /16: no swap completes
        // a pair, so nothing queued can be tried and the introducer is due.
        let g = |a: &str| group_of(a.parse().unwrap());
        let one = g("203.0.113.1:58444");
        let full = vec![(Source::Introducer, one, true), (Source::Introducer, one, true), (Source::Introducer, one, true), (Source::Gossip, one, true)];
        assert!(!tryable(&full, (Source::Introducer, one), false, false, false), "same group: the swap would not pair");
        assert!(tryable(&full, (Source::Introducer, g("198.51.100.1:58444")), false, false, false), "another group: swapped in, it pairs with the gossiped peer");
        // A full pool that pairs by source and group but stands out of step
        // swaps too, for a peer that can break the tie; one holding a pair in
        // step swaps nobody out (#271 review, round 22).
        let two = g("198.51.100.1:58444");
        let spread = vec![(Source::Introducer, one, true), (Source::Introducer, one, true), (Source::Gossip, two, true), (Source::Store, two, true)];
        assert!(tryable(&spread, (Source::Store, g("192.0.2.1:58444")), false, false, false), "out of step: a peer from a third group may break the tie");
        assert!(!tryable(&spread, (Source::Store, g("192.0.2.1:58444")), true, false, false), "in step: nothing to swap for");
        // With room, the source cap decides; a rotation counts as room for an introducer peer.
        let three = vec![(Source::Introducer, one, true); 3];
        assert!(tryable(&three, (Source::Introducer, one), false, false, false), "an introducer peer asked for gossip can rotate out");
        assert!(tryable(&three, (Source::Gossip, one), false, false, false), "a gossiped peer has the free place");
        let unasked = vec![(Source::Introducer, one, false); 3];
        assert!(!tryable(&unasked, (Source::Introducer, one), false, false, false), "nothing to rotate yet");
        let stored = vec![(Source::Store, one, true); 3];
        assert!(!tryable(&stored, (Source::Store, one), false, false, false), "no rotation among stored peers: only the introducer brings a fresh one");
    }

    #[tokio::test]
    async fn public_peers_displaced_for_a_pin_retry_are_queued_again() {
        // One live pin, two pins that do not answer, three public peers: the
        // retry of the two dead pins makes room for them and fails. The two
        // public peers it displaced are queued again, and when the last
        // public peer is gone they are the ones that give the pin its pair.
        let live = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let (dead1, dead2) = (closed().await, closed().await);
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let c = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let seeds = vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer), (c.addr, Source::Introducer)];
        let lane = lane(seeds, vec![live.addr.to_string(), dead1.to_string(), dead2.to_string()], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        assert_eq!(lane.live_count().await, 4, "the pin and three public peers");
        lane.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100, "the pin retry fails; the pair stands");
        let conns = lane.live_conns().await;
        assert_eq!(conns.len(), 2, "two public peers made room for the two pin dials");
        let displaced: Vec<SocketAddr> = [a.addr, b.addr, c.addr].into_iter().filter(|x| !conns.iter().any(|p| p.addr() == *x)).collect();
        assert_eq!(displaced.len(), 2);
        {
            let state = lane.state.lock().await;
            for addr in &displaced {
                assert!(state.candidates.iter().any(|q| q.addr == *addr), "{addr} is queued again");
                assert!(state.cooling.contains_key(addr), "{addr} cools before it is dialled again");
            }
        }
        // The remaining public peer goes; the displaced ones are what is left to pair with.
        let last = conns.into_iter().find(|p| p.source() != Source::Pin).unwrap();
        lane.drop_conn(&last).await;
        lane.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let conns = lane.live_conns().await;
        assert!(conns.iter().any(|p| displaced.contains(&p.addr())), "a displaced peer is back in the pool");
    }

    #[tokio::test]
    async fn two_peers_out_of_step_wait_for_a_third_to_say_which_is_right() {
        // `ahead` (introducer) and `behind` (gossip) stand seven blocks apart:
        // one word against another, so neither is let go and the pair is
        // passed over, non-final. `ahead` gossips C, which agrees with it:
        // against two independent peers `behind` lags, is let go, and `ahead`
        // and C settle the read, all within one request.
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100 + MAX_PEAK_LAG + 1))).await;
        let ahead = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100 + MAX_PEAK_LAG + 1)), node(vec![state(1, 90, None)], (1, None), vec![c.addr])).await;
        let behind = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let broken = lane(vec![(ahead.addr, Source::Introducer), (behind.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(broken.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);
        let live: Vec<SocketAddr> = broken.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&ahead.addr) && live.contains(&c.addr), "{live:?}");
        assert!(!live.contains(&behind.addr), "the lagging peer is let go once two independent peers contradict it: {live:?}");
        {
            let state = broken.state.lock().await;
            assert!(state.cooling.contains_key(&behind.addr) && state.candidates.iter().any(|q| q.addr == behind.addr), "and waits in the queue");
        }

        // With nobody to break the tie, both stay and the read is non-final.
        let ahead2 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100 + MAX_PEAK_LAG + 1))).await;
        let behind2 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let tied = lane(vec![(ahead2.addr, Source::Introducer), (behind2.addr, Source::Gossip)], vec![], false, None);
        let err = PeerLane::new(tied.clone(), Trust::Agreed).coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap_err();
        assert!(err.to_string().contains("apart"), "{err}");
        assert_eq!(tied.live_count().await, 2, "neither is let go on the other's word");
    }

    #[tokio::test]
    async fn two_peers_still_catching_up_do_not_outvote_the_one_at_the_tip() {
        // As on testnet11 in the second live check (2026-11-10): `low`
        // (introducer) and `mid` (gossip) are still catching up, out of step
        // with the tip and with each other, and `tip` (introducer) is the one
        // node in step with the chain. Judged by the height `low` and `mid`
        // both reach, `tip` stood alone ahead and was let go for
        // [`RETRY_AFTER`], and the pool was left with no fresh peer in step.
        // The two agree on nothing, so `tip` stays; `low` lags behind what
        // the other two both reach and goes. `tip` gossips C, which agrees
        // with it: against the two of them `mid` lags and goes too, and
        // `tip` and C settle the read, all within one request.
        let far = MAX_PEAK_LAG + 1;
        let (low_at, mid_at, tip_at) = (100, 100 + far, 100 + 2 * far);
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(tip_at))).await;
        let tip = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(tip_at)), node(vec![state(1, 90, None)], (1, None), vec![c.addr])).await;
        let low = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(low_at))).await;
        let mid = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(mid_at))).await;
        let lane = lane(vec![(low.addr, Source::Introducer), (mid.addr, Source::Gossip), (tip.addr, Source::Introducer)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);
        let live: Vec<SocketAddr> = lane.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&tip.addr) && live.contains(&c.addr), "the node at the tip and the peer it named settle the read: {live:?}");
        assert!(!live.contains(&low.addr) && !live.contains(&mid.addr), "the two still catching up are let go: {live:?}");
        let state = lane.state.lock().await;
        assert!(!state.cooling.contains_key(&tip.addr), "the node at the tip was never let go");
        assert!(state.cooling.contains_key(&low.addr) && state.cooling.contains_key(&mid.addr), "and the other two wait their turn again");
    }

    #[tokio::test]
    async fn an_inflated_peak_from_a_third_peer_condemns_no_honest_peer() {
        // Two honest peers agree at 100; a third announces a height far above.
        // Alone ahead of a height two independent peers reach, the third is the
        // one let go; the honest pair stays and settles.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let liar = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100 + MAX_PEAK_LAG + 1))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip), (liar.addr, Source::Store)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        let conns = lane.live_conns().await;
        assert!(conns.iter().any(|c| c.addr() == a.addr) && conns.iter().any(|c| c.addr() == b.addr), "both honest peers stay");
        assert!(!conns.iter().any(|c| c.addr() == liar.addr), "the announcer alone ahead is let go");
    }

    #[tokio::test]
    async fn an_inflated_introducer_first_in_line_hides_no_honest_pair() {
        // A, from the introducer, announces a height far above B (introducer
        // too) and C (gossip), who agree. A is first in line for a pair, so
        // (A, C) is tried first and is out of step. Evicting C on A's word,
        // then failing for want of a pair, would have destroyed the honest
        // pair and let A do it again to every replacement. A stands alone
        // above a height two independent peers reach: A is the one let go,
        // and B and C settle the read.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100 + MAX_PEAK_LAG + 1))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Introducer), (c.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        let live: Vec<SocketAddr> = lane.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&b.addr) && live.contains(&c.addr), "the honest pair stays: {live:?}");
        assert!(!live.contains(&a.addr), "the inflated announcer is let go: {live:?}");
        let state = lane.state.lock().await;
        assert!(state.cooling.contains_key(&a.addr) && state.candidates.iter().any(|q| q.addr == a.addr), "and waits in the queue, to be dialled again later");
    }

    #[tokio::test]
    async fn two_inflated_announcers_on_one_host_corroborate_nothing() {
        // L1 and L2 listen on one port at two loopback addresses: one network
        // group (the pool's stand-in for one host), both announcing a height
        // far above H1 (introducer) and H2 (gossip), who agree. Taking the
        // second-highest announcement as the pool's reference would have let
        // the pair on one host evict both honest peers and block every money
        // read. One group is one voice: against H1 and H2, two independent
        // peers, each announcer stands alone ahead and is let go; H1 and H2
        // settle the read.
        let inflated = Some(peak_at(100 + MAX_PEAK_LAG + 1));
        let l1 = full_node(vec![state(1, 90, None)], (1, None), inflated).await;
        let l2 = spawn_on(SocketAddr::from(([127, 0, 0, 2], l1.addr.port())), "mocknet", NodeType::FullNode, genesis(), inflated, node(vec![state(1, 90, None)], (1, None), vec![])).await;
        assert_eq!(group_of(l1.addr), group_of(l2.addr), "one network group");
        let h1 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let h2 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(l1.addr, Source::Introducer), (h1.addr, Source::Introducer), (l2.addr, Source::Gossip), (h2.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        let live: Vec<SocketAddr> = lane.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&h1.addr) && live.contains(&h2.addr), "the honest pair stays: {live:?}");
        assert!(!live.contains(&l1.addr) && !live.contains(&l2.addr), "both announcers on the one host are let go: {live:?}");
    }

    #[tokio::test]
    async fn a_full_pool_out_of_step_with_its_pin_makes_room_for_a_peer_that_can_break_the_tie() {
        // The pin stands at `ahead`, three public peers in distinct groups at
        // 100, and the pool is full: every pair is out of step, and nobody is
        // an outlier on the others' word (the three corroborate 100 among
        // themselves, and a pin is never let go). A fourth public peer at
        // `ahead` waits in the queue. Judged by source and group alone the
        // pool paired, so nothing was ever swapped in and every money read
        // failed, for good (#271 review, round 22). Holding no pair in step,
        // the pool lets one public peer the pair can spare go and dials the
        // queued one: it corroborates the pin, the two lagging peers are let
        // go on two independent peers' word, and the read settles.
        let ahead = 100 + MAX_PEAK_LAG + 4;
        let pin = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let x = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let y = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let z = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let w = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let seeds = vec![(x.addr, Source::Introducer), (y.addr, Source::Gossip), (z.addr, Source::Store), (w.addr, Source::Gossip)];
        let pinned = lane(seeds, vec![pin.addr.to_string()], false, None);
        let money = PeerLane::new(pinned.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), ahead);
        let live: Vec<SocketAddr> = pinned.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&pin.addr) && live.contains(&w.addr), "the pin and the peer that corroborates it stay: {live:?}");
        assert!(!live.contains(&z.addr), "the newest public peer made room: {live:?}");
        assert!(!live.contains(&x.addr) && !live.contains(&y.addr), "the lagging peers are let go on two independent peers' word: {live:?}");
        let state = pinned.state.lock().await;
        for addr in [x.addr, y.addr, z.addr] {
            assert!(state.cooling.contains_key(&addr) && state.candidates.iter().any(|q| q.addr == addr), "{addr} waits in the queue");
        }
    }

    #[tokio::test]
    async fn nothing_is_let_go_to_dial_for_a_lagging_pin() {
        // The pin stands at 100, three public peers in distinct groups at
        // `ahead`, a fourth at `ahead` queued. The pin lags a height two
        // independent peers reach: money paths are non-final until it catches
        // up (§14 (1)), and a peer at its height would lag the pool the same,
        // so no connection is let go to dial one and the queued peer waits.
        let ahead = 100 + MAX_PEAK_LAG + 4;
        let pin = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let x = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let y = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let z = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let w = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let seeds = vec![(x.addr, Source::Introducer), (y.addr, Source::Gossip), (z.addr, Source::Store), (w.addr, Source::Gossip)];
        let pinned = lane(seeds, vec![pin.addr.to_string()], false, None);
        let err = PeerLane::new(pinned.clone(), Trust::Agreed).peak_height().await.unwrap_err();
        assert!(err.to_string().contains("pinned node catches up"), "{err}");
        let live: Vec<SocketAddr> = pinned.live_conns().await.iter().map(|p| p.addr()).collect();
        assert_eq!(live.len(), 4, "{live:?}");
        assert!(!live.contains(&w.addr), "the queued peer was not dialled: {live:?}");
        let state = pinned.state.lock().await;
        assert!(state.cooling.is_empty(), "nothing was let go");
        assert!(state.candidates.iter().any(|q| q.addr == w.addr), "and the queued peer still waits");
    }

    #[tokio::test]
    async fn introducer_peers_on_one_host_lagging_a_gossiped_peer_make_room_for_a_tie_breaker() {
        // Three introducer peers on one port at three loopback addresses (one
        // network group) stand at 100, a gossiped peer elsewhere at `ahead`,
        // and a fourth introducer peer at `ahead` in its own group waits
        // behind the introducer's cap. Nobody is an outlier: three peers in
        // one group corroborate nothing against the one, and the one stands
        // within reach of nothing two others agree on. Every pair is out of
        // step and the pool is full: without the swap, the read failed for
        // good (#271 review, round 22). The newest introducer peer makes room,
        // the fourth corroborates the gossiped peer, the two lagging introducer
        // peers are let go, and the read settles on the two at `ahead`.
        let ahead = 100 + MAX_PEAK_LAG + 4;
        let i1 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let i2 = spawn_on(SocketAddr::from(([127, 0, 0, 2], i1.addr.port())), "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![])).await;
        let i3 = spawn_on(SocketAddr::from(([127, 0, 0, 3], i1.addr.port())), "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![])).await;
        assert_eq!(group_of(i1.addr), group_of(i3.addr), "one network group");
        let g = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let i4 = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(ahead))).await;
        let seeds = vec![(i1.addr, Source::Introducer), (i2.addr, Source::Introducer), (i3.addr, Source::Introducer), (g.addr, Source::Gossip), (i4.addr, Source::Introducer)];
        let lane = lane(seeds, vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), ahead);
        let live: Vec<SocketAddr> = lane.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(live.contains(&g.addr) && live.contains(&i4.addr), "the two at the corroborated height stay: {live:?}");
        assert!(!live.contains(&i1.addr) && !live.contains(&i2.addr) && !live.contains(&i3.addr), "the three on one host are gone: {live:?}");
    }

    #[tokio::test]
    async fn a_peer_that_will_not_show_the_common_header_is_let_go() {
        // R, a few blocks ahead of A and in step with it, is asked for its
        // header at A's height, to show the two name one chain, and refuses.
        // Kept, R would be first in line for every later read and refuse each
        // time, with C, in step with A, waiting beside it (#271 review, round
        // 22). R is let go like a peer that did not answer, and the next read
        // settles on A and C.
        let near = 100 + MAX_PEAK_LAG / 2;
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let refusing: Handler = {
            let base = node(vec![state(1, 90, None)], (1, None), vec![]);
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height > 0 {
                        return vec![reply(&RejectHeaderRequest::new(req.height))];
                    }
                }
                base(m)
            })
        };
        let r = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(near)), refusing).await;
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (r.addr, Source::Gossip), (c.addr, Source::Store)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("would not serve"), "{err}");
        let live: Vec<SocketAddr> = lane.live_conns().await.iter().map(|p| p.addr()).collect();
        assert!(!live.contains(&r.addr), "the refusing peer is let go: {live:?}");
        {
            let state = lane.state.lock().await;
            assert!(state.cooling.contains_key(&r.addr) && state.candidates.iter().any(|q| q.addr == r.addr), "and waits in the queue");
        }
        assert_eq!(money.peak_height().await.unwrap(), 100, "the next read settles on the two peers in step");
    }

    #[tokio::test]
    async fn an_alias_the_introducer_names_lends_its_source_to_the_connection_kept() {
        // A warm start: A (stored) and C (gossiped) are connected, no fresh
        // source among them, so no pair. The introducer then names `twin`, A's
        // other address presenting A's certificate. One node is one
        // connection, so the twin is closed and set aside, but what the
        // introducer said about the node holds for the connection kept: A
        // stands for the introducer too, and the read pairs A and C. Closing
        // the alias with its source lost left the pool stored-and-gossiped
        // only, with the introducer not asked again for half an hour (#271
        // review, round 23).
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let twin = spawn_as("127.0.0.1:0".parse().unwrap(), a.cert.clone(), "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![])).await;
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let warm = lane(vec![(a.addr, Source::Store), (c.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(warm.clone(), Trust::Agreed);
        assert!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.is_err(), "no fresh source: no pair");
        assert_eq!(warm.live_count().await, 2);
        {
            let mut state = warm.state.lock().await;
            push_candidates(&mut state, vec![Candidate::new(twin.addr, Source::Introducer)]);
        }
        assert_eq!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);
        let conns = warm.live_conns().await;
        let live: Vec<SocketAddr> = conns.iter().map(|p| p.addr()).collect();
        assert!(live.len() == 2 && live.contains(&a.addr) && live.contains(&c.addr), "one node, one connection: the alias is closed: {live:?}");
        let kept = conns.iter().find(|p| p.addr() == a.addr).unwrap();
        assert!(kept.sources().named_by(Source::Introducer), "the introducer's naming of the node holds for the connection kept");
        let state = warm.state.lock().await;
        assert!(state.cooling.contains_key(&twin.addr), "the alias cools like a failed dial");
    }

    #[tokio::test]
    async fn a_peak_announced_while_its_staleness_is_probed_is_taken_not_punished() {
        // A's announcement has aged past the agreed freshness, so the read asks
        // A for the header one above it. The chain moves just then: A
        // announces 101 and then serves the header at 101. A relays peaks
        // after all, so it stays and its new announcement is the one judged;
        // with B at 100 beside it the read settles at 100 (#271 review, round
        // 23). A healthy peer was let go here before, with a reconnect
        // cooldown, for a race it did not lose.
        let moving: Handler = {
            let base = node(vec![], (1, None), vec![]);
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestBlockHeader {
                    let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                    if req.height == 101 {
                        let header = header_at(101, genesis());
                        return vec![reply(&chia_protocol::NewPeakWallet::new(header.header_hash(), 101, 0, 0)), reply(&RespondBlockHeader::new(header))];
                    }
                }
                base(m)
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), moving).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane_ab = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane_ab.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        for conn in lane_ab.live_conns().await {
            if conn.addr() == a.addr {
                conn.backdate_peak(PEAK_FRESH_AGREED + Duration::from_secs(30));
            }
        }
        assert_eq!(money.peak_height().await.unwrap(), 100, "the pair holds, B at 100 the lower peak");
        let conns = lane_ab.live_conns().await;
        assert_eq!(conns.len(), 2, "nobody is let go");
        let kept = conns.iter().find(|c| c.addr() == a.addr).expect("A stays");
        assert_eq!(kept.peak_now().map(|p| p.height), Some(101), "A's new announcement is on file");
        assert!(kept.peak_age().is_some_and(|age| age < PEAK_FRESH_AGREED), "and counts as fresh");
    }

    #[tokio::test]
    async fn one_node_under_two_addresses_holds_one_connection_and_casts_one_vote() {
        // `twin` presents A's certificate at another address (a dual-stack
        // node reached at its IPv4 and its IPv6 address, say): another network
        // group, another source, the same node. The second connection is
        // closed and its address set aside like a failed dial, so the pair's
        // second vote has to come from somebody else: the read fails with the
        // one node alone and settles once C, another node, is at hand.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let twin = spawn_as("127.0.0.1:0".parse().unwrap(), a.cert.clone(), "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![])).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (twin.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap_err();
        assert!(matches!(err, ChainError::Unanswered(_)), "{err}");
        let conns = lane.live_conns().await;
        assert_eq!(conns.iter().map(|p| p.addr()).collect::<Vec<_>>(), vec![a.addr], "one node, one connection");
        let shown = PeerConn::connect(twin.addr, Source::Gossip, &net(), TLS.clone()).await.unwrap();
        assert_eq!(shown.identity(), conns[0].identity(), "the twin shows A's identity");
        {
            let state = lane.state.lock().await;
            assert!(state.cooling.contains_key(&twin.addr), "the alias cools like a failed dial");
            assert!(state.candidates.iter().any(|q| q.addr == twin.addr && q.failures == 1), "and is queued as one that came to nothing once");
        }
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        lane.state.lock().await.candidates.push_back(Candidate::new(c.addr, Source::Gossip));
        assert_eq!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);
        assert!(c.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::RequestCoinState), "the other node took part");
        assert_eq!(lane.live_count().await, 2);
    }

    #[tokio::test]
    async fn a_pin_found_again_under_a_public_alias_is_not_its_own_cross_check() {
        // The operator pins A; public discovery names `twin`, A's other
        // address, presenting A's certificate. Pinned, the pair is the pin
        // plus a public peer from another group, and the twin would have been
        // that peer. One node is one connection: the twin is set aside and the
        // read waits for C, somebody else.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let twin = spawn_as("127.0.0.1:0".parse().unwrap(), a.cert.clone(), "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![])).await;
        let pinned = lane(vec![(twin.addr, Source::Introducer)], vec![a.addr.to_string()], false, None);
        let money = PeerLane::new(pinned.clone(), Trust::Agreed);
        let err = money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap_err();
        assert!(matches!(err, ChainError::Unanswered(_)), "{err}");
        let conns = pinned.live_conns().await;
        assert_eq!(conns.iter().map(|p| (p.addr(), p.source())).collect::<Vec<_>>(), vec![(a.addr, Source::Pin)], "the pin stands, its alias is set aside");
        let c = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        pinned.state.lock().await.candidates.push_back(Candidate::new(c.addr, Source::Gossip));
        assert_eq!(money.coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);

        // Reached before the pin (a stored or gossiped address first), the
        // alias makes room for the pin instead of standing in its way.
        let later = lane(vec![], vec![a.addr.to_string()], false, None);
        later.state.lock().await.conns.push(PeerConn::connect(twin.addr, Source::Introducer, &net(), TLS.clone()).await.unwrap());
        let d = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        later.state.lock().await.candidates.push_back(Candidate::new(d.addr, Source::Gossip));
        assert_eq!(PeerLane::new(later.clone(), Trust::Agreed).coin_records_by_names(vec![coin(1).coin_id()], true, None).await.unwrap().records.len(), 1);
        let live: Vec<(SocketAddr, Source)> = later.live_conns().await.iter().map(|p| (p.addr(), p.source())).collect();
        assert!(live.contains(&(a.addr, Source::Pin)) && live.contains(&(d.addr, Source::Gossip)), "{live:?}");
        assert!(!live.iter().any(|(x, _)| *x == twin.addr), "the alias made room for the pin: {live:?}");
    }

    #[tokio::test]
    async fn a_cooling_introducer_candidate_does_not_block_the_next_lookup() {
        // The introducer's earlier answer named only a dead address, cooling in
        // the queue; its interval has passed, and "127.0.0.1" (standing in for
        // the introducer) now names a live replacement.
        let closed = closed().await;
        let fresh = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: fresh.addr.port(), ..net() };
        let lane = Arc::new(
            Lane::new(net, vec![], false, None)
                .with_candidates(vec![(closed, Source::Introducer), (b.addr, Source::Gossip)])
                .with_tls(TLS.clone()),
        );
        {
            let mut state = lane.state.lock().await;
            state.cooling.insert(closed, Instant::now() + RETRY_AFTER);
            state.introduce_after = Some(Instant::now());
        }
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        let conns = lane.live_conns().await;
        assert!(conns.iter().any(|c| c.addr() == fresh.addr && c.source() == Source::Introducer), "the replacement the lookup named was dialled");
    }

    #[tokio::test]
    async fn a_stale_peak_is_checked_against_the_chain_before_it_counts() {
        // The default mock serves any header: asked for the block above its
        // announced peak it answers, so the announcement was stale.
        let moved = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane_m = lane(vec![(moved.addr, Source::Introducer)], vec![], false, None);
        let carrier = PeerLane::new(lane_m.clone(), Trust::Carrier);
        assert_eq!(carrier.peak_height().await.unwrap(), 100);
        for conn in lane_m.live_conns().await {
            conn.mark_peak_stale();
        }
        let err = carrier.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("stale"), "{err}");
        assert_eq!(lane_m.live_count().await, 0, "the stalled connection is let go");

        // A quiet chain: no block above the peak, so the announcement is fresh again.
        let quiet_handler: Handler = Arc::new(|m: &Message| match m.msg_type {
            chia_protocol::ProtocolMessageTypes::RequestBlockHeader => {
                let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                if req.height > 100 {
                    vec![reply(&RejectHeaderRequest::new(req.height))]
                } else {
                    vec![reply(&RespondBlockHeader::new(header_at(req.height, genesis())))]
                }
            }
            _ => vec![],
        });
        let quiet = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), quiet_handler).await;
        let lane_q = lane(vec![(quiet.addr, Source::Introducer)], vec![], false, None);
        let carrier_q = PeerLane::new(lane_q.clone(), Trust::Carrier);
        assert_eq!(carrier_q.peak_height().await.unwrap(), 100);
        for conn in lane_q.live_conns().await {
            conn.mark_peak_stale();
        }
        assert_eq!(carrier_q.peak_height().await.unwrap(), 100, "a quiet chain keeps its peak");
        let conns = lane_q.live_conns().await;
        assert_eq!(conns.len(), 1);
        assert!(conns[0].peak_age().is_some_and(|age| age < PEAK_STALE), "the announcement counts as fresh again");

        // An hour at one height is no quiet chain any more: whatever the peer
        // proves, the connection is let go, for the dial that follows to judge.
        conns[0].backdate_move(STILL_LIMIT - Duration::from_secs(60));
        conns[0].mark_peak_stale();
        assert_eq!(carrier_q.peak_height().await.unwrap(), 100, "just under the hour it still counts");
        conns[0].backdate_move(STILL_LIMIT + Duration::from_secs(60));
        conns[0].mark_peak_stale();
        let err = carrier_q.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("no block above height 100 for 61 minutes"), "{err}");
        assert_eq!(lane_q.live_count().await, 0, "let go");
        let state = lane_q.state.lock().await;
        assert!(state.cooling.get(&quiet.addr).is_some_and(|until| *until > Instant::now() + RETRY_AFTER / 2), "and left alone for a while");
        assert!(state.candidates.iter().any(|c| c.addr == quiet.addr), "but dialled again after it");
    }

    /// A peer that announces one height again and again keeps its
    /// announcement fresh, and none of them moves the height: once it has
    /// stood for the hour the peer is asked, and let go, all the same.
    #[tokio::test]
    async fn a_peer_that_keeps_announcing_one_height_is_let_go_after_the_hour_too() {
        // It announces its height again before every answer.
        let repeating: Handler = Arc::new(|m: &Message| match m.msg_type {
            chia_protocol::ProtocolMessageTypes::RequestBlockHeader => {
                let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                let again = reply(&NewPeakWallet::new(peak_at(100).header_hash, 100, 0, 0));
                if req.height > 100 {
                    vec![again, reply(&RejectHeaderRequest::new(req.height))]
                } else {
                    vec![again, reply(&RespondBlockHeader::new(header_at(req.height, genesis())))]
                }
            }
            _ => vec![],
        });
        let node = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), repeating).await;
        for trust in [Trust::Carrier, Trust::Agreed] {
            // The one pin of a pin-only lane answers either kind of read.
            let lane = lane(vec![], vec![node.addr.to_string()], true, None);
            let reads = PeerLane::new(lane.clone(), trust);
            assert_eq!(reads.peak_height().await.unwrap(), 100, "{trust:?}");
            let conn = lane.live_conns().await[0].clone();
            let stood = STILL_LIMIT - Duration::from_secs(60);
            conn.backdate_move(stood);
            conn.mark_peak_stale();
            assert_eq!(reads.peak_height().await.unwrap(), 100, "{trust:?}: just under the hour it still counts");
            assert!(conn.still_for().is_some_and(|still| still >= stood), "{trust:?}: the same height announced again is no move");
            conn.backdate_move(STILL_LIMIT + Duration::from_secs(60));
            assert!(conn.peak_age().is_some_and(|age| age < PEAK_FRESH_AGREED), "{trust:?}: its announcement is fresh");
            let err = reads.peak_height().await.unwrap_err();
            assert!(err.to_string().contains("no block above height 100 for 61 minutes"), "{trust:?}: {err}");
            assert_eq!(lane.live_count().await, 0, "{trust:?}: let go");
        }
    }

    /// Every full node reached refuses this node's hello, as they do on a
    /// game that does not know their fork: the request's error says that,
    /// not that nobody is there. Once a full node can be read, the reason is
    /// forgotten.
    #[tokio::test]
    async fn a_game_too_old_for_the_network_is_told_so() {
        use crate::chia_peer::mock::{spawn_with, Manner};
        let refusing = Manner { knows_fork: true, hangs_up: Some(crate::chia_peer::REFUSED_CODE) };
        let a = spawn_with(&net(), refusing, Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        let b = spawn_with(&net(), refusing, Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        for trust in [Trust::Carrier, Trust::Agreed] {
            let err = PeerLane::new(lane.clone(), trust).peak_height().await.unwrap_err();
            assert!(matches!(err, ChainError::Unanswered(_)), "no verdict on anything, so a parked spend stays parked: {err}");
            assert!(err.to_string().contains("this version of the game may be too old for the Chia network"), "{trust:?}: {err}");
        }
        let healthy = full_node(vec![], (1, None), Some(peak_at(100))).await;
        push_candidates(&mut *lane.state.lock().await, vec![Candidate::new(healthy.addr, Source::Gossip)]);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        assert_eq!(lane.state.lock().await.unfit, None);
        let err = PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap_err();
        assert!(err.to_string().contains("fewer than two agreeing"), "one that can be read is there: {err}");
    }

    /// A pin that hangs up on the hello was reached: an agreed read, which
    /// waits for the pins, says why it cannot be read, also while a public
    /// peer can be. Once a pin can be read, the reason is forgotten.
    #[tokio::test]
    async fn a_pin_that_cannot_be_read_is_named_with_its_reason() {
        use crate::chia_peer::mock::{spawn_with, Manner};
        let refusing = Manner { knows_fork: true, hangs_up: Some(crate::chia_peer::REFUSED_CODE) };
        let old = spawn_with(&net(), refusing, Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        for pin_only in [true, false] {
            let lane = lane(vec![(public.addr, Source::Introducer)], vec![old.addr.to_string()], pin_only, None);
            let carrier = PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await;
            assert_eq!(carrier.is_ok(), !pin_only, "beside the pin, the public peer can be read: {carrier:?}");
            let err = PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap_err();
            assert!(matches!(err, ChainError::Unanswered(_)), "no verdict on anything, so a parked spend stays parked: {err}");
            assert!(err.to_string().contains("the pinned full node(s)"), "pin only {pin_only}: {err}");
            assert!(err.to_string().contains("this version of the game may be too old for the Chia network"), "pin only {pin_only}: {err}");
            assert!(!err.to_string().contains("unreachable"), "pin only {pin_only}: {err}");
        }

        // Of two pins, dialled together, the second can be read.
        let healthy = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let both = lane(vec![], vec![old.addr.to_string(), healthy.addr.to_string()], true, None);
        assert_eq!(PeerLane::new(both.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        assert_eq!(both.state.lock().await.pin_unfit, None);
    }

    #[tokio::test]
    async fn an_unreachable_pin_is_dialled_again_once_its_cooldown_passes() {
        let vacancy = vacancy().await;
        let closed = vacancy.addr;
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(public.addr, Source::Introducer)], vec![closed.to_string()], false, None);
        let carrier = PeerLane::new(lane.clone(), Trust::Carrier);
        assert_eq!(carrier.peak_height().await.unwrap(), 100, "the carrier reads from the public peer while the pin is down");
        // The pin comes up on its address. Until its cooldown passes the public
        // connection keeps serving and the pin is left alone...
        let pin = crate::chia_peer::mock::spawn_on(vacancy.release().await, "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        assert_eq!(carrier.peak_height().await.unwrap(), 100);
        assert!(!pin.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::Handshake), "not dialled while cooling down");
        // ...and once it has, the pin is dialled before the public peer is used again.
        lane.expire_pin_cooldown().await;
        assert_eq!(carrier.peak_height().await.unwrap(), 100);
        assert!(pin.seen.lock().unwrap().contains(&chia_protocol::ProtocolMessageTypes::Handshake), "the recovered pin was dialled");
        assert!(lane.live_conns().await.iter().any(|c| c.source() == Source::Pin));
    }

    #[tokio::test]
    async fn an_incremental_listing_starts_at_the_block_before_the_minimum() {
        let starts: Arc<Mutex<Vec<Option<u32>>>> = Arc::new(Mutex::new(vec![]));
        let seen_starts = starts.clone();
        let handler: Handler = Arc::new(move |m: &Message| match m.msg_type {
            chia_protocol::ProtocolMessageTypes::RequestPuzzleState => {
                let req = RequestPuzzleState::from_bytes(&m.data).unwrap();
                seen_starts.lock().unwrap().push(req.previous_height);
                vec![reply(&RespondPuzzleState::new(
                    req.puzzle_hashes,
                    100,
                    header_at(100, genesis()).header_hash(),
                    true,
                    vec![state(1, 90, None)],
                ))]
            }
            chia_protocol::ProtocolMessageTypes::RequestBlockHeader => {
                let req = RequestBlockHeader::from_bytes(&m.data).unwrap();
                vec![reply(&RespondBlockHeader::new(header_at(req.height, genesis())))]
            }
            _ => vec![],
        });
        let n = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), handler).await;
        let carrier = PeerLane::new(lane(vec![(n.addr, Source::Introducer)], vec![], false, None), Trust::Carrier);
        let hint = Bytes32::new([9u8; 32]);
        assert_eq!(carrier.coin_records_by_hint(hint, Some(85), true, None).await.unwrap().records.len(), 1);
        assert_eq!(carrier.coin_records_by_hint(hint, None, true, None).await.unwrap().records.len(), 1);
        assert_eq!(carrier.coin_records_by_hint(hint, Some(0), true, None).await.unwrap().records.len(), 1);
        assert_eq!(
            *starts.lock().unwrap(),
            vec![Some(84), None, None],
            "from height 85 the request names block 84; no minimum, or 0, starts at genesis"
        );
    }

    #[test]
    fn a_full_pool_makes_room_for_the_candidate_that_completes_a_pair() {
        use Source::{Gossip as G, Introducer as I, Pin as P, Store as S};
        // Distinct IPv4 /16s.
        let g = |n: u8| group_of(SocketAddr::from(([10, n, 0, 1], 58444)));
        // Three introducer peers and a gossip peer in one /16: a gossip peer
        // from another /16 completes a pair once a redundant introducer goes.
        let one_group = [(I, g(1)), (I, g(1)), (I, g(1)), (G, g(1))];
        assert_eq!(replaceable(&one_group, (G, g(2)), false, false), Some(2), "the newest redundant introducer");
        assert_eq!(replaceable(&one_group, (I, g(2)), false, false), Some(2), "an introducer from another group pairs with the gossip peer");
        assert_eq!(replaceable(&one_group, (G, g(1)), false, false), None, "the same group helps nobody");
        // A pin and three introducer peers in its /16: room for one elsewhere.
        let pinned = [(P, g(1)), (I, g(1)), (I, g(1)), (I, g(1))];
        assert_eq!(replaceable(&pinned, (I, g(2)), true, false), Some(3));
        assert_eq!(replaceable(&pinned, (S, g(1)), true, false), None);
        // Every source once, all in one group: the newest public peer goes.
        let spread = [(P, g(1)), (I, g(1)), (G, g(1)), (S, g(1))];
        assert_eq!(replaceable(&spread, (G, g(2)), true, false), Some(3));
        // Pins are never the ones let go.
        assert_eq!(replaceable(&[(P, g(1)), (P, g(2))], (I, g(3)), true, false), None);
    }

    #[tokio::test]
    async fn pins_behind_unreachable_addresses_are_still_reached() {
        let mut pins = Vec::new();
        for _ in 0..3 {
            pins.push(closed().await.to_string());
        }
        let healthy = full_node(vec![], (1, None), Some(peak_at(100))).await;
        pins.push(healthy.addr.to_string());
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let mixed = lane(vec![(public.addr, Source::Introducer)], pins.clone(), false, None);
        assert_eq!(PeerLane::new(mixed.clone(), Trust::Agreed).peak_height().await.unwrap(), 100, "the fourth pin address is reached in the same call");
        assert_eq!(mixed.live_conns().await.iter().filter(|c| c.source() == Source::Pin).count(), 1);
        // Pin-only mode with the reachable address fifth in the list.
        let mut five = pins;
        five.insert(0, closed().await.to_string());
        let only = lane(vec![], five, true, None);
        assert_eq!(PeerLane::new(only.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        assert_eq!(only.live_conns().await.len(), 1);
    }

    #[tokio::test]
    async fn peers_that_drop_out_are_dialled_again_after_a_cooldown() {
        // Two peers answer, then their connections die, as in a brief outage.
        // With nothing left to discover the lane still finds them again once
        // the cooldown passes, because dropped peers return to the queue.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        for conn in lane.live_conns().await {
            conn.close().await;
        }
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        {
            let state = lane.state.lock().await;
            assert_eq!(state.candidates.len(), 2, "both peers are queued again");
            assert!(state.candidates.iter().all(|c| state.cooling.contains_key(&c.addr)), "and cooling");
        }
        lane.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100, "dialled again once the cooldown passed");
        assert_eq!(lane.live_conns().await.len(), 2);
    }

    #[tokio::test]
    async fn a_peer_that_refused_the_dial_keeps_its_place_in_the_queue() {
        let vacancy = vacancy().await;
        let closed = vacancy.addr;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(closed, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert!(money.peak_height().await.is_err());
        assert!(lane.state.lock().await.candidates.iter().any(|c| c.addr == closed), "the failed dial keeps its place");
        let _late = crate::chia_peer::mock::spawn_on(vacancy.release().await, "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        lane.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100, "dialled again once it came up");
    }

    #[test]
    fn only_a_final_refusal_kills_a_spend() {
        assert!(refusal_is_final("203.0.113.5:58444: DOUBLE_SPEND"));
        assert!(refusal_is_final("x: ASSERT_MY_COIN_ID_FAILED"));
        assert!(refusal_is_final("x: ASSERT_ANNOUNCE_CONSUMED_FAILED"), "either announcement assertion, as a full node names it");
        assert!(refusal_is_final("x: ASSERT_BEFORE_HEIGHT_ABSOLUTE_FAILED"), "a 'before' timelock that failed is past for good");
        assert!(refusal_is_final("x: BAD_AGGREGATE_SIGNATURE"));
        assert!(!refusal_is_final("x: ASSERT_HEIGHT_RELATIVE_FAILED"), "a timelock can still pass");
        assert!(!refusal_is_final("x: UNKNOWN_UNSPENT"), "a peer behind the input's creation block says so of a live spend");
        assert!(!refusal_is_final("x: ASSERT_SECONDS_ABSOLUTE_FAILED"));
        assert!(!refusal_is_final("x: INVALID_FEE_TOO_CLOSE_TO_ZERO"));
        assert!(!refusal_is_final("x: ALREADY_INCLUDING_TRANSACTION"));
        assert!(!refusal_is_final("x: MEMPOOL_CONFLICT"));
        assert!(!refusal_is_final("x: INVALID_SPEND_BUNDLE"), "a node too busy to validate a good bundle in time refuses it so");
        assert!(!refusal_is_final("x: status 3"));
    }

    #[test]
    fn candidates_are_kept_under_one_spelling() {
        let mut state = LaneState::default();
        let native: SocketAddr = "203.0.113.5:58444".parse().unwrap();
        let mapped: SocketAddr = "[::ffff:203.0.113.5]:58444".parse().unwrap();
        push_candidates(&mut state, vec![Candidate::new(mapped, Source::Gossip)]);
        push_candidates(&mut state, vec![Candidate::new(native, Source::Introducer)]);
        assert_eq!(state.candidates.len(), 1, "the mapped spelling and the native one are one address");
        assert_eq!(state.candidates[0].addr, native);
    }

    #[tokio::test]
    async fn four_reachable_pins_leave_a_place_for_the_public_peer() {
        let mut pins = Vec::new();
        let mut nodes = Vec::new();
        for _ in 0..4 {
            let node = full_node(vec![], (1, None), Some(peak_at(100))).await;
            pins.push(node.addr.to_string());
            nodes.push(node);
        }
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(public.addr, Source::Introducer)], pins, false, None);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        let conns = lane.live_conns().await;
        assert!(conns.len() <= MAX_CONNS);
        assert_eq!(conns.iter().filter(|c| c.source() == Source::Pin).count(), MAX_CONNS - 1, "one place is kept for a public peer");
        assert!(conns.iter().any(|c| c.addr() == public.addr), "and the public peer took it");
    }

    #[tokio::test]
    async fn a_warm_start_dials_the_store_first_and_asks_the_introducer_only_for_a_fresh_peer() {
        // The store knows A and B; "127.0.0.1" stands in for the introducer and
        // names A again (the network's port is A's). A presence read is served
        // from the store without a lookup; a money read needs a fresh peer, so
        // the introducer is asked, and A, named this run, counts as fresh
        // although the store queued it first.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("warm");
        let now = unix_now();
        let known = vec![StoredPeer { addr: a.addr.to_string(), last_ok: now }, StoredPeer { addr: b.addr.to_string(), last_ok: now }];
        write_store(&store, &StoreFile { v: 1, peers: known }).unwrap();
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: a.addr.port(), ..net() };
        let lane = Arc::new(Lane::new(net, vec![], false, Some(store)).with_tls(TLS.clone()));

        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        assert!(lane.state.lock().await.introduce_after.is_none(), "the store served the presence read; the introducer was not asked");

        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        assert!(lane.state.lock().await.introduce_after.is_some(), "a money read without a pin needs a fresh peer: the introducer was asked");
        let conns = lane.live_conns().await;
        let source_of = |addr: SocketAddr| conns.iter().find(|c| c.addr() == addr).map(|c| c.source());
        assert_eq!(source_of(a.addr), Some(Source::Introducer), "named by the introducer this run, A counts as fresh");
        assert_eq!(source_of(b.addr), Some(Source::Store));
    }

    #[tokio::test]
    async fn a_pin_and_a_stored_peer_settle_a_money_read_without_the_introducer() {
        let pin = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let stored = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let store = temp_store("pinned-warm");
        write_store(&store, &StoreFile { v: 1, peers: vec![StoredPeer { addr: stored.addr.to_string(), last_ok: unix_now() }] }).unwrap();
        // Port 1 is nobody's: an introducer answer would be dialled and fail,
        // and the lookup would leave its mark on `introduce_after`.
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: 1, ..net() };
        let lane = Arc::new(Lane::new(net, vec![pin.addr.to_string()], false, Some(store)).with_tls(TLS.clone()));
        assert_eq!(PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        assert!(lane.state.lock().await.introduce_after.is_none(), "the pin and the stored peer agreed; the introducer was not asked");
    }

    /// 🔒 `chia_peers.json` names the full nodes this station used
    /// (docs/TDD/ChiaLanePrivacy.md §9): it is written owner-only, and a
    /// file an older build left to the umask is tightened when it is
    /// loaded, its peers taken as before. Unix only, where the mode is the
    /// rule.
    #[cfg(unix)]
    #[test]
    fn the_peer_store_is_owner_only_and_tightened_when_loaded() {
        use std::os::unix::fs::PermissionsExt;
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        let store = temp_store("owner-only");
        let _ = std::fs::remove_file(&store);
        let peers = || vec![StoredPeer { addr: "203.0.113.5:58444".to_string(), last_ok: 7 }];
        write_store(&store, &StoreFile { v: 1, peers: peers() }).unwrap();
        assert_eq!(mode(&store), 0o600, "written owner-only");
        assert!(!store.with_file_name(format!("{STORE_FILE}.tmp")).exists(), "through a temporary that became the file");
        std::fs::set_permissions(&store, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(load_store(&store).iter().map(|p| p.addr.clone()).collect::<Vec<_>>(), vec!["203.0.113.5:58444".to_string()]);
        assert_eq!(mode(&store), 0o600, "tightened as it is loaded");
        // A later save replaces a broader file with an owner-only one.
        std::fs::set_permissions(&store, std::fs::Permissions::from_mode(0o644)).unwrap();
        write_store(&store, &StoreFile { v: 1, peers: peers() }).unwrap();
        assert_eq!(mode(&store), 0o600);
        let _ = std::fs::remove_file(&store);
    }

    #[test]
    fn a_queued_stored_candidate_the_introducer_names_becomes_fresh() {
        let mut state = LaneState::default();
        let addr: SocketAddr = "203.0.113.5:58444".parse().unwrap();
        push_candidates(&mut state, vec![Candidate::new(addr, Source::Store)]);
        push_candidates(&mut state, vec![Candidate::new(addr, Source::Introducer)]);
        assert_eq!(state.candidates.len(), 1, "one address, one vote");
        assert_eq!(state.candidates[0].source(), Source::Introducer);
        // Nothing moves away from fresh: a later gossiped mention does not
        // relabel it, but is remembered, so connected it may stand for gossip.
        push_candidates(&mut state, vec![Candidate::new(addr, Source::Gossip)]);
        assert_eq!(state.candidates.len(), 1);
        assert_eq!(state.candidates[0].source(), Source::Introducer);
        assert!(state.candidates[0].sources.named_by(Source::Gossip));
        assert_eq!(state.candidates[0].sources.iter().collect::<Vec<_>>(), vec![Source::Introducer, Source::Store, Source::Gossip]);
    }

    #[test]
    fn a_lone_stored_candidate_named_beside_newcomers_keeps_its_source() {
        // The introducer names the one stored peer AND a newcomer: the
        // newcomer is fresh, so the stored peer stays the second source the
        // pair needs instead of turning introducer too.
        let mut state = LaneState::default();
        let x: SocketAddr = "203.0.113.5:58444".parse().unwrap();
        let y: SocketAddr = "198.51.100.7:58444".parse().unwrap();
        push_candidates(&mut state, vec![Candidate::new(x, Source::Store)]);
        push_candidates(&mut state, vec![Candidate::new(x, Source::Introducer), Candidate::new(y, Source::Introducer)]);
        let sources: Vec<(SocketAddr, Source)> = state.candidates.iter().map(|c| (c.addr, c.source())).collect();
        assert_eq!(sources, vec![(x, Source::Store), (y, Source::Introducer)]);
    }

    #[test]
    fn verdicts_on_acks_without_a_socket() {
        let failed = || AckOutcome::Failed("x: INVALID_FEE_TOO_CLOSE_TO_ZERO".to_string());
        let dead = || AckOutcome::Failed("x: DOUBLE_SPEND".to_string());
        let silent = || AckOutcome::Silent("y: timed out".to_string());
        assert!(push_verdict(&[AckOutcome::Accepted, silent()]).is_ok());
        assert!(matches!(push_verdict(&[failed(), failed()]), Err(ChainError::Refused(w)) if w.contains("INVALID_FEE")));
        assert!(matches!(push_verdict(&[failed(), silent()]), Err(ChainError::Unanswered(_))));
        assert_eq!(live_verdict(&[AckOutcome::Accepted, failed()]).unwrap(), true);
        assert_eq!(live_verdict(&[dead(), dead()]).unwrap(), false);
        assert!(live_verdict(&[failed(), dead()]).is_err(), "a final refusal from one peer alone does not settle it");
        assert!(live_verdict(&[dead(), silent()]).is_err());
        assert!(live_verdict(&[failed(), failed()]).is_err(), "policy refusals alone leave the spend parked");
        assert!(live_verdict(&[failed(), silent()]).is_err());
        assert!(live_verdict(&[silent()]).is_err());
    }

    #[test]
    fn the_agreed_pair_needs_distinct_sources_and_groups_and_one_fresh_peer() {
        let g = |n: u16| group_of(SocketAddr::from(([127, 0, 0, 1], n)));
        // Two introducer peers: one source, no verdict.
        assert_eq!(pick_agreed(&[(Source::Introducer, g(1)), (Source::Introducer, g(2))], false, false), None);
        // Introducer + store, different groups: the pair.
        assert_eq!(pick_agreed(&[(Source::Store, g(1)), (Source::Introducer, g(2))], false, false), Some(vec![1, 0]));
        // Same group: no.
        assert_eq!(pick_agreed(&[(Source::Store, g(1)), (Source::Introducer, g(1))], false, false), None);
        // Store + gossip without anything fresh: no.
        assert_eq!(pick_agreed(&[(Source::Store, g(1)), (Source::Gossip, g(2))], false, false), None);
        // An address two sources named stands for either, once per connection:
        // introducer peers whose gossip names only one another pair, the one
        // standing for the introducer first; one connection, one group, or
        // nothing fresh among the sources, and they do not.
        let both = |g| (Sources::of(Source::Introducer).with(Source::Gossip), g);
        let only = |s, g| (Sources::of(s), g);
        assert_eq!(pick_agreed(&[both(g(1)), both(g(2)), both(g(3))], false, false), Some(vec![0, 1]));
        assert_eq!(pick_agreed(&[both(g(1)), only(Source::Introducer, g(2))], false, false), Some(vec![1, 0]), "the one gossip named too stands for gossip");
        assert_eq!(pick_agreed(&[both(g(1)), both(g(1))], false, false), None, "one group");
        assert_eq!(pick_agreed(&[both(g(1))], false, false), None, "one connection, one vote");
        assert_eq!(pick_agreed(&[(Sources::of(Source::Store).with(Source::Gossip), g(1)), (Sources::of(Source::Store).with(Source::Gossip), g(2))], false, false), None, "nothing fresh");
        assert_eq!(pick_agreed(&[(Sources::of(Source::Pin).with(Source::Introducer), g(1)), both(g(2))], true, false), Some(vec![0, 1]), "a pin the introducer names too is the pin");
        // Pinned: the pin plus a public peer from another group; pin-only: the pin alone.
        let peers = [(Source::Gossip, g(1)), (Source::Pin, g(2)), (Source::Store, g(2))];
        assert_eq!(pick_agreed(&peers, true, false), Some(vec![1, 0]));
        assert_eq!(pick_agreed(&peers, true, true), Some(vec![1]));
        assert_eq!(pick_agreed(&[(Source::Gossip, g(1)), (Source::Introducer, g(2))], true, false), None, "pinned but the pin is not connected");
        assert_eq!(pick_agreed(&[(Source::Pin, g(2)), (Source::Store, g(2))], true, false), None, "the public peer shares the pin's group");
        // Two pins: the public peer shares the first pin's group, the second pin pairs with it.
        assert_eq!(pick_agreed(&[(Source::Pin, g(1)), (Source::Pin, g(2)), (Source::Introducer, g(1))], true, false), Some(vec![1, 2]));
        assert_eq!(pick_agreed(&[(Source::Pin, g(1)), (Source::Pin, g(2)), (Source::Introducer, g(1))], true, true), Some(vec![0]), "pin-only: the first pin alone");
    }

    #[test]
    fn an_outlier_is_told_by_two_independent_peers_never_by_one_or_by_one_group() {
        let at = |n: u16| SocketAddr::from(([127, 0, 0, 1], n));
        let g = |n: u16| group_of(at(n));
        let peer = |n: u16, h: u32| (at(n), g(n), h);
        let far = MAX_PEAK_LAG + 1;
        // Two honest peers at 100 in distinct groups: a third announcing far
        // above stands alone ahead, a fourth far below lags; the honest ones stay.
        let pool = [peer(1, 100), peer(2, 100), peer(3, 100 + far), peer(4, 100 - far)];
        assert!(outlier(&pool, at(3), g(3), 100 + far).is_some_and(|w| w.contains("above")));
        assert!(outlier(&pool, at(4), g(4), 100 - far).is_some_and(|w| w.contains("lags")));
        assert_eq!(outlier(&pool, at(1), g(1), 100), None);
        assert_eq!(outlier(&pool, at(2), g(2), 100), None);
        // Two peers alone: neither condemns the other.
        let two = [peer(1, 100), peer(2, 1000)];
        assert_eq!(outlier(&two, at(1), g(1), 100), None);
        assert_eq!(outlier(&two, at(2), g(2), 1000), None);
        // Two announcers in ONE group (one port at two loopback addresses: one
        // host) corroborate nothing against an honest peer; the honest peer
        // and another, in distinct groups, corroborate against each of them.
        let host = |ip: [u8; 4], h: u32| (SocketAddr::from((ip, 7)), group_of(SocketAddr::from((ip, 7))), h);
        let one_group = [host([127, 0, 0, 1], 1000), host([127, 0, 0, 2], 1000), peer(3, 100), peer(4, 100)];
        assert_eq!(one_group[0].1, one_group[1].1, "one group");
        assert_eq!(outlier(&one_group[..3], one_group[2].0, one_group[2].1, 100), None, "two peers in one group corroborate nothing");
        assert_eq!(outlier(&one_group, one_group[2].0, one_group[2].1, 100), None);
        assert!(outlier(&one_group, one_group[0].0, one_group[0].1, 1000).is_some_and(|w| w.contains("above")), "two independent peers corroborate against each announcer");
        assert!(outlier(&one_group, one_group[1].0, one_group[1].1, 1000).is_some());
        // A peer far ahead beside another far ahead in a distinct group is not
        // alone: the pair behind is the one that lags.
        let camps = [peer(1, 1000), peer(2, 1000), peer(3, 100), peer(4, 100)];
        assert_eq!(outlier(&camps, at(1), g(1), 1000), None);
        assert!(outlier(&camps, at(3), g(3), 100).is_some_and(|w| w.contains("lags")));
        // The top of the range breaks no arithmetic.
        let top = [peer(1, u32::MAX), peer(2, u32::MAX - 2), peer(3, 100)];
        assert_eq!(outlier(&top, at(1), g(1), u32::MAX), None);
        assert!(outlier(&top, at(3), g(3), 100).is_some_and(|w| w.contains("lags")));
        assert_eq!(corroborated(&[peer(1, 5)]), None);
        assert_eq!(corroborated(&[host([127, 0, 0, 1], 5), host([127, 0, 0, 2], 9)]), None, "one group");
        assert_eq!(corroborated(&[peer(1, 5), peer(2, 9), peer(3, 7)]), Some(7));
        // What two peers agree on is the lower of two heights in step, in
        // distinct groups; what they both reach needs no such closeness.
        assert_eq!(agreed_height(&[peer(1, 5), peer(2, 5 + MAX_PEAK_LAG)]), Some(5), "in step at the lag itself");
        assert_eq!(agreed_height(&[peer(1, 5), peer(2, 5 + far)]), None, "out of step");
        assert_eq!(corroborated(&[peer(1, 5), peer(2, 5 + far)]), Some(5));
        assert_eq!(agreed_height(&[host([127, 0, 0, 1], 5), host([127, 0, 0, 2], 5)]), None, "one group agrees with nobody");
        assert_eq!(agreed_height(&[peer(1, 5), peer(2, 5), peer(3, 900), peer(4, 901)]), Some(900), "the highest such pair");
    }

    /// The second live check's pool on testnet11 (2026-11-10), by its
    /// heights: two nodes still catching up, far below the tip and far from
    /// each other, and the introducer's one node at the tip. The two agree
    /// on nothing, so the node at the tip is let go on no word of theirs;
    /// the lower of them lags behind what the other two both reach, and
    /// goes. Once two peers at the tip stand beside it, the other goes the
    /// same way. A pair that does agree, in step with each other, still
    /// lets a lone announcer far above it go.
    #[test]
    fn two_peers_still_catching_up_agree_on_nothing_against_the_one_at_the_tip() {
        let at = |n: u16| SocketAddr::from(([127, 0, 0, 1], n));
        let g = |n: u16| group_of(at(n));
        let peer = |n: u16, h: u32| (at(n), g(n), h);
        let (low, mid, tip) = (4_661_567, 4_817_783, 4_946_177);
        let pool = [peer(1, low), peer(2, mid), peer(3, tip)];
        assert_eq!(outlier(&pool, at(3), g(3), tip), None, "the node at the tip stays");
        assert!(outlier(&pool, at(1), g(1), low).is_some_and(|w| w.contains("lags 156216 blocks")), "the lower of the two lags");
        assert_eq!(outlier(&pool, at(2), g(2), mid), None, "the other stays until two peers stand above it");
        let later = [peer(2, mid), peer(3, tip), peer(4, tip - 1), peer(5, tip)];
        assert!(outlier(&later, at(2), g(2), mid).is_some_and(|w| w.contains("lags")));
        for n in [3, 4, 5] {
            let h = later.iter().find(|p| p.0 == at(n)).unwrap().2;
            assert_eq!(outlier(&later, at(n), g(n), h), None, "peer {n} at the tip stays");
        }
        // Just out of step is enough to agree on nothing…
        let far = MAX_PEAK_LAG + 1;
        let apart = [peer(1, 100), peer(2, 100 + far), peer(3, 100 + 2 * far)];
        assert_eq!(outlier(&apart, at(3), g(3), 100 + 2 * far), None);
        // …and two in step still tell a lone announcer above them.
        let agreeing = [peer(1, 100), peer(2, 100 + MAX_PEAK_LAG), peer(3, 100 + MAX_PEAK_LAG + far)];
        assert!(outlier(&agreeing, at(3), g(3), 100 + MAX_PEAK_LAG + far).is_some_and(|w| w.contains("above the height two other peers agree on")));
    }

    #[test]
    fn cursors_round_trip_and_bad_ones_are_refused() {
        let hash = Bytes32::new([0xabu8; 32]);
        let other = Bytes32::new([0xcdu8; 32]);
        let cursor = encode_cursor(4242, hash, 4300, other);
        assert_eq!(decode_cursor(&cursor).unwrap(), (4242, hash, 4300, other));
        let two_fields = format!("4242:{hash}");
        for bad in ["", "4242", "x:ab", "4242:abcd", "4242:zz", two_fields.as_str(), "4242:abcd:4300:abcd"] {
            assert!(matches!(decode_cursor(bad), Err(ChainError::Refused(_))), "{bad:?}");
        }
    }

    #[test]
    fn records_keep_confirmed_coins_from_the_height_up_in_order_and_once() {
        let states = vec![state(3, 95, None), state(1, 90, None), state(2, 80, Some(85)), CoinState::new(coin(5), None, None), state(1, 90, None)];
        let all = records_from(states.clone(), true, None);
        assert_eq!(all.iter().map(|r| r.coin.amount).collect::<Vec<_>>(), vec![2, 1, 3], "height order, the unconfirmed one out, duplicates once");
        let from_90 = records_from(states.clone(), true, Some(90));
        assert_eq!(from_90.iter().map(|r| r.coin.amount).collect::<Vec<_>>(), vec![1, 3]);
        let unspent = records_from(states, false, None);
        assert_eq!(unspent.iter().map(|r| r.coin.amount).collect::<Vec<_>>(), vec![1, 3]);
    }

    #[tokio::test]
    async fn a_missing_pin_is_dialled_again_while_another_pin_is_live() {
        // Two pins, one down. A money read settles on the live pin and the
        // public peer, but the missing pin is still wanted: it is dialled again
        // once its cooldown passes, not before, although a pin is up (the one
        // that is down may be the pin whose network group a pair needs).
        let first = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let second = vacancy().await;
        let second_addr = second.addr;
        let pinned = lane(vec![(public.addr, Source::Introducer)], vec![first.addr.to_string(), second_addr.to_string()], false, None);
        let money = PeerLane::new(pinned.clone(), Trust::Agreed);
        let pins_up = |conns: Vec<Arc<PeerConn>>| conns.iter().filter(|c| c.source() == Source::Pin).count();
        assert_eq!(money.peak_height().await.unwrap(), 100);
        assert_eq!(pins_up(pinned.live_conns().await), 1);
        let _second = spawn_on(second.release().await, "mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![], (1, None), vec![])).await;
        assert_eq!(money.peak_height().await.unwrap(), 100);
        assert_eq!(pins_up(pinned.live_conns().await), 1, "the cooldown holds: a live pin is no reason to hurry");
        pinned.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100);
        assert_eq!(pins_up(pinned.live_conns().await), 2, "the missing pin is dialled again once the cooldown passes");
    }

    #[tokio::test]
    async fn a_peer_reached_in_the_last_dial_round_is_used() {
        // Dead addresses ahead of one live peer, enough that the live one is
        // dialled only in the last round: the request still uses it rather
        // than reporting nobody reachable with a connection open.
        let live = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let mut seeds = Vec::new();
        for _ in 0..PER_SOURCE_CAP * (MAX_ROUNDS - 1) {
            seeds.push((closed().await, Source::Gossip));
        }
        seeds.push((live.addr, Source::Gossip));
        let queue = lane(seeds, vec![], false, None);
        assert_eq!(PeerLane::new(queue.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        assert_eq!(queue.live_conns().await.len(), 1);
    }

    #[tokio::test]
    async fn a_peer_evicted_for_disagreeing_is_asked_for_gossip_again_when_it_returns() {
        // The introducer names A; A gossips B; B contradicts A once, so both
        // are let go. Named by the introducer again, A answers alike now and
        // must be asked for gossip again, or B is never found and no pair forms.
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let agreeing = node(vec![state(1, 90, None)], (1, None), vec![]);
        let contradicting = node(vec![state(1, 90, Some(99))], (1, None), vec![]);
        let once: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPuzzleState && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 {
                contradicting(m)
            } else {
                agreeing(m)
            }
        });
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), once).await;
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), node(vec![state(1, 90, None)], (1, None), vec![b.addr])).await;
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: a.addr.port(), ..net() };
        let found = Arc::new(Lane::new(net, vec![], false, None).with_tls(TLS.clone()));
        let money = PeerLane::new(found.clone(), Trust::Agreed);
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("disagree"), "{err}");
        assert_eq!(found.live_conns().await.len(), 0);
        found.state.lock().await.introduce_after = None;
        found.expire_pin_cooldown().await;
        assert_eq!(
            money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(),
            1,
            "A's gossip brought B back for the pair"
        );
        assert_eq!(found.live_conns().await.len(), 2);
    }

    #[tokio::test]
    async fn a_dead_connection_the_carrier_fallback_finds_is_queued_again() {
        // Two peers are up and one connection dies. The carrier's search for a
        // stand-in finds it dead, and the peer returns to the queue for a later
        // dial like any dropped peer, rather than vanishing from the lane.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let pool = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        assert_eq!(PeerLane::new(pool.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        let conns = pool.live_conns().await;
        assert_eq!(conns.len(), 2);
        let dead = conns.iter().find(|c| c.addr() == b.addr).unwrap().clone();
        dead.close().await;
        for _ in 0..100 {
            if !dead.alive() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(!dead.alive());
        assert_eq!(pool.live_conns().await.len(), 1);
        let state = pool.state.lock().await;
        assert!(state.candidates.iter().any(|c| c.addr == b.addr), "found dead, the peer is queued again");
        assert!(state.cooling.contains_key(&b.addr), "and cooling");
    }

    #[tokio::test]
    async fn an_address_that_keeps_failing_the_dial_is_given_up() {
        let dead = closed().await;
        let stubborn = lane(vec![(dead, Source::Gossip)], vec![], false, None);
        let carrier = PeerLane::new(stubborn.clone(), Trust::Carrier);
        for failures in 1..=MAX_DIAL_FAILURES {
            assert!(carrier.peak_height().await.is_err());
            {
                let state = stubborn.state.lock().await;
                if failures < MAX_DIAL_FAILURES {
                    assert_eq!(state.candidates.front().map(|c| c.failures), Some(failures), "queued again, its failures counted");
                } else {
                    assert!(state.candidates.is_empty(), "given up after {MAX_DIAL_FAILURES} failed dials");
                }
            }
            stubborn.expire_pin_cooldown().await;
        }
    }

    #[tokio::test]
    async fn a_full_queue_of_failed_addresses_makes_room_for_a_newcomer() {
        // The queue is full of addresses cooling after a failed dial. A
        // newcomer takes one of their places, and the next request reaches it.
        // A queue full of addresses that never failed keeps what it has
        // against a newcomer of a source and network group it already holds,
        // but admits one from elsewhere in place of a redundant address.
        let live = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let crowded = lane(vec![], vec![], false, None);
        {
            let mut state = crowded.state.lock().await;
            let until = Instant::now() + RETRY_AFTER;
            for n in 0..CANDIDATE_CAP {
                let addr = SocketAddr::from(([10, 0, (n / 256) as u8, (n % 256) as u8], 58444));
                state.candidates.push_back(Candidate::new(addr, Source::Gossip));
                state.cooling.insert(addr, until);
            }
            let same_group = SocketAddr::from(([10, 0, 1, 1], 58444));
            push_candidates(&mut state, vec![Candidate::new(same_group, Source::Gossip)]);
            assert!(!state.candidates.iter().any(|c| c.addr == same_group), "nothing queued has failed and the queue holds its group, so nothing makes room");
            let elsewhere = SocketAddr::from(([10, 1, 0, 1], 58444));
            push_candidates(&mut state, vec![Candidate::new(elsewhere, Source::Gossip)]);
            assert_eq!(state.candidates.len(), CANDIDATE_CAP, "the queue stays at its cap");
            assert!(state.candidates.iter().any(|c| c.addr == elsewhere), "a newcomer from another network group takes a redundant address's place");
            for c in state.candidates.iter_mut() {
                c.failures = 1;
            }
            push_candidates(&mut state, vec![Candidate::new(live.addr, Source::Gossip)]);
            assert_eq!(state.candidates.len(), CANDIDATE_CAP, "the queue stays at its cap");
            assert!(state.candidates.iter().any(|c| c.addr == live.addr), "the newcomer took a failed address's place");
        }
        assert_eq!(PeerLane::new(crowded.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
    }

    /// A loopback address nothing listens on, one network group each
    /// (loopback groups by port): the untried gossip a thin network fills the
    /// queue with.
    fn untried(n: usize) -> SocketAddr {
        SocketAddr::from(([127, 0, 0, 1], 20_000 + n as u16))
    }

    #[test]
    fn a_full_queue_always_has_a_place_for_an_address_the_introducer_names() {
        // 256 untried gossiped addresses of 256 network groups: nothing has
        // failed and no kind is held twice, so the queue keeps what it has
        // against one more gossiped address. The introducer's address gets
        // in all the same, and so does the next one, of the same network
        // group as the first.
        let mut state = LaneState::default();
        for n in 0..CANDIDATE_CAP {
            state.candidates.push_back(Candidate::new(untried(n), Source::Gossip));
        }
        let more = untried(CANDIDATE_CAP);
        push_candidates(&mut state, vec![Candidate::new(more, Source::Gossip)]);
        assert!(!state.candidates.iter().any(|c| c.addr == more), "gossip from one more group finds no place: nothing queued is redundant");
        let named = SocketAddr::from(([127, 0, 0, 1], 30_000));
        let twin = SocketAddr::from(([127, 0, 0, 2], 30_000));
        assert_eq!(group_of(named), group_of(twin));
        push_candidates(&mut state, vec![Candidate::new(named, Source::Introducer), Candidate::new(twin, Source::Introducer)]);
        assert_eq!(state.candidates.len(), CANDIDATE_CAP, "the queue stays at its cap");
        assert!(state.candidates.iter().any(|c| c.addr == named) && state.candidates.iter().any(|c| c.addr == twin), "both of the introducer's addresses are queued");
        assert_eq!(state.candidates.iter().filter(|c| c.source() == Source::Gossip).count(), CANDIDATE_CAP - 2, "each in place of a gossiped one");
        assert!(state.candidates.iter().any(|c| c.addr == untried(0)), "the last gossiped addresses made room, not the first");
    }

    #[test]
    fn gossip_never_takes_the_place_of_an_address_the_introducer_named() {
        // The introducer's address failed a dial and cools in a full queue.
        // Untried gossip keeps arriving: it may take the place of gossip that
        // failed, or of redundant gossip, never of the one address that could
        // complete a pair.
        let mut state = LaneState::default();
        let named = SocketAddr::from(([127, 0, 0, 1], 30_000));
        state.candidates.push_back(Candidate { failures: 2, ..Candidate::new(named, Source::Introducer) });
        for n in 1..CANDIDATE_CAP {
            state.candidates.push_back(Candidate::new(untried(n), Source::Gossip));
        }
        let first = untried(CANDIDATE_CAP);
        push_candidates(&mut state, vec![Candidate::new(first, Source::Gossip)]);
        assert!(state.candidates.iter().any(|c| c.addr == named), "the failed introducer address keeps its place");
        assert!(!state.candidates.iter().any(|c| c.addr == first), "and with no gossip failed or redundant, the newcomer finds none");
        state.candidates.iter_mut().find(|c| c.addr == untried(7)).unwrap().failures = 1;
        push_candidates(&mut state, vec![Candidate::new(first, Source::Gossip)]);
        assert!(state.candidates.iter().any(|c| c.addr == first) && !state.candidates.iter().any(|c| c.addr == untried(7)), "failed gossip makes room for it");
        assert!(state.candidates.iter().any(|c| c.addr == named), "the introducer's address is still queued");
        assert_eq!(state.candidates.len(), CANDIDATE_CAP);
        // A queue of nothing but fresh addresses treats a fresh newcomer as
        // it treats equals: the most failed makes room.
        let mut fresh_only = LaneState::default();
        for n in 0..CANDIDATE_CAP {
            fresh_only.candidates.push_back(Candidate::new(untried(n), Source::Introducer));
        }
        fresh_only.candidates[3].failures = 1;
        push_candidates(&mut fresh_only, vec![Candidate::new(named, Source::Introducer)]);
        assert!(fresh_only.candidates.iter().any(|c| c.addr == named) && !fresh_only.candidates.iter().any(|c| c.addr == untried(3)));
    }

    #[test]
    fn a_queue_full_of_the_introducers_addresses_still_takes_a_gossiped_one() {
        // The mirror of the drill's stall: every queued address is the
        // introducer's, untried, all in one network group, the pool's own, so
        // none can pair with it. The gossiped address from elsewhere that
        // could is the scarce sort here, and gets in; so does the next. Once
        // the queue holds as many of one sort as of the other, each keeps to
        // its own places.
        let mut state = LaneState::default();
        let crowd = |n: usize| SocketAddr::from(([10, 9, (n / 256) as u8, (n % 256) as u8], 58444));
        for n in 0..CANDIDATE_CAP {
            state.candidates.push_back(Candidate::new(crowd(n), Source::Introducer));
        }
        let elsewhere = |n: u8| SocketAddr::from(([10, 20 + n, 0, 1], 58444));
        push_candidates(&mut state, vec![Candidate::new(elsewhere(0), Source::Gossip), Candidate::new(elsewhere(1), Source::Store)]);
        assert_eq!(state.candidates.len(), CANDIDATE_CAP, "the queue stays at its cap");
        assert!(state.candidates.iter().any(|c| c.addr == elsewhere(0)) && state.candidates.iter().any(|c| c.addr == elsewhere(1)), "the scarce sort gets in");
        assert_eq!(state.candidates.iter().filter(|c| c.source() == Source::Introducer).count(), CANDIDATE_CAP - 2, "each in place of one of the introducer's");
        // And an introducer address named now does not push them out again:
        // its own sort is the plentiful one, and holds its kind already.
        let late = SocketAddr::from(([10, 9, 200, 1], 58444));
        push_candidates(&mut state, vec![Candidate::new(late, Source::Introducer)]);
        assert!(!state.candidates.iter().any(|c| c.addr == late), "an equal of a kind the queue holds finds no place");
        assert!(state.candidates.iter().any(|c| c.addr == elsewhere(0)) && state.candidates.iter().any(|c| c.addr == elsewhere(1)), "and the two from elsewhere stay");
        // Half and half: neither sort is scarce, neither takes from the other.
        let mut even = LaneState::default();
        for n in 0..CANDIDATE_CAP / 2 {
            even.candidates.push_back(Candidate::new(untried(n), Source::Introducer));
            even.candidates.push_back(Candidate::new(untried(1000 + n), Source::Gossip));
        }
        for source in [Source::Introducer, Source::Gossip] {
            let newcomer = untried(5000);
            push_candidates(&mut even, vec![Candidate::new(newcomer, source)]);
            assert!(!even.candidates.iter().any(|c| c.addr == newcomer), "{source:?}: nothing of its own sort has failed or is redundant");
        }
    }

    #[tokio::test]
    async fn a_full_pool_with_no_fresh_peer_pairs_once_the_introducer_names_a_live_one() {
        // The drill's stall (2026-11-11): four stored and gossiped peers
        // connected, none the introducer named this run, so no money read is
        // answered; a queue full of untried gossip the full pool never dials.
        // When the introducer is due and names a live peer, that peer must be
        // queued, a connection let go for it, and the pair formed.
        let stored_a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let stored_b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let gossiped_a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let gossiped_b = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let fresh = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: fresh.addr.port(), ..net() };
        let lane = Arc::new(
            Lane::new(net, vec![], false, None)
                .with_candidates(vec![
                    (stored_a.addr, Source::Store),
                    (gossiped_a.addr, Source::Gossip),
                    (gossiped_b.addr, Source::Gossip),
                    (stored_b.addr, Source::Store),
                ])
                .with_tls(TLS.clone()),
        );
        // The introducer answered a while ago: not due for this request.
        lane.state.lock().await.introduce_after = Some(Instant::now() + INTRODUCE_EVERY);
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("4 connected"), "{err}");
        {
            let mut state = lane.state.lock().await;
            assert!(state.candidates.is_empty(), "nothing is left to dial: {:?}", state.candidates.iter().map(|c| c.addr).collect::<Vec<_>>());
            for n in 0..CANDIDATE_CAP {
                state.candidates.push_back(Candidate::new(untried(n), Source::Gossip));
            }
        }
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("4 connected"), "a full pool that cannot pair dials no gossip: {err}");
        assert_eq!(lane.state.lock().await.candidates.len(), CANDIDATE_CAP, "so the queue stays full");
        // Due now, as a money request with no fresh peer makes it after
        // INTRODUCE_WANTING.
        lane.state.lock().await.introduce_sooner = Some(Instant::now());
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let conns = lane.live_conns().await;
        assert!(conns.iter().any(|c| c.addr() == fresh.addr && c.source() == Source::Introducer), "the peer the introducer named was dialled");
        assert_eq!(conns.len(), MAX_CONNS, "in place of one of the four");
    }

    #[tokio::test]
    async fn the_introducer_is_asked_sooner_only_by_a_money_read_with_no_fresh_peer() {
        let stored = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let gossiped = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let fresh = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let net = Network { introducers: vec!["127.0.0.1".to_string()], port: fresh.addr.port(), ..net() };
        let lane = Arc::new(
            Lane::new(net, vec![], false, None).with_candidates(vec![(stored.addr, Source::Store), (gossiped.addr, Source::Gossip)]).with_tls(TLS.clone()),
        );
        let regular = Instant::now() + INTRODUCE_EVERY;
        {
            let mut state = lane.state.lock().await;
            state.introduce_after = Some(regular);
            state.introduce_sooner = Some(Instant::now() + INTRODUCE_WANTING);
        }
        let money = PeerLane::new(lane.clone(), Trust::Agreed);
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("2 connected"), "not due yet, sooner or later: {err}");
        lane.state.lock().await.introduce_sooner = Some(Instant::now());
        // A presence read has its peer and needs no fresh one: it does not
        // ask, due or not.
        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        assert_eq!(lane.state.lock().await.introduce_after, Some(regular), "the presence read left the introducer alone");
        // The money read does, and its answer sets both waits anew.
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let state = lane.state.lock().await;
        assert!(state.conns.iter().any(|c| c.addr() == fresh.addr && c.source() == Source::Introducer));
        let (after, sooner) = (state.introduce_after.unwrap(), state.introduce_sooner.unwrap());
        assert!(after > regular && sooner < after, "asked now: the interval starts again, with the sooner turn ahead of it");
        drop(state);
        // With its fresh peer connected, the sooner turn is nobody's: a money
        // read that lost its second peer waits for the interval (gossip and
        // the store can supply a second source; only a fresh one needs the
        // introducer).
        {
            let mut guard = lane.state.lock().await;
            let state = &mut *guard;
            for peer in state.conns.clone().into_iter().filter(|c| !c.source().is_fresh()) {
                lane.let_go(state, &peer, RETRY_AFTER, "the test takes the second source away");
            }
            state.introduce_sooner = Some(Instant::now());
        }
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("1 connected"), "{err}");
        assert_eq!(lane.state.lock().await.introduce_after, Some(after), "a pool with its fresh peer does not ask sooner");
    }

    #[tokio::test]
    async fn pins_naming_one_node_twice_count_once() {
        // Three spellings of one node ahead of a distinct pin: the node is
        // dialled once and the distinct pin still gets its place, so the pins'
        // share of the pool is not spent on one node.
        let one = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let other = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let mapped = format!("[::ffff:{}]:{}", one.addr.ip(), one.addr.port());
        let pins = vec![one.addr.to_string(), mapped, one.addr.to_string(), other.addr.to_string()];
        let twice = lane(vec![(public.addr, Source::Introducer)], pins, false, None);
        assert_eq!(PeerLane::new(twice.clone(), Trust::Agreed).peak_height().await.unwrap(), 100);
        let conns = twice.live_conns().await;
        let pin_addrs: Vec<SocketAddr> = conns.iter().filter(|c| c.source() == Source::Pin).map(|c| c.addr()).collect();
        assert_eq!(pin_addrs.len(), 2, "one connection per node: {pin_addrs:?}");
        assert!(pin_addrs.contains(&one.addr) && pin_addrs.contains(&other.addr));
        assert_eq!(twice.state.lock().await.pin_target, Some(2));
    }

    #[tokio::test]
    async fn a_pin_reached_through_public_discovery_counts_as_the_pin_once_it_resolves() {
        // The pin did not resolve at first (the state a failed lookup leaves:
        // no pin target, a retry pending) and the carrier reached the same
        // node through gossip. When the pin resolves to that live connection,
        // the connection counts as the pin: money reads have their pin, and
        // no second connection to the node is opened.
        let own = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let public = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let recovered = lane(vec![(own.addr, Source::Gossip), (public.addr, Source::Introducer)], vec![own.addr.to_string()], false, None);
        {
            let mut state = recovered.state.lock().await;
            state.pin_target = None;
            state.pin_retry_after = Some(Instant::now() + PIN_RETRY_AFTER);
        }
        assert_eq!(PeerLane::new(recovered.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        let money = PeerLane::new(recovered.clone(), Trust::Agreed);
        let err = money.peak_height().await.unwrap_err();
        assert!(err.to_string().contains("unreachable"), "{err}");
        recovered.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let conns = recovered.live_conns().await;
        assert_eq!(conns.len(), 2, "no second connection to the node");
        assert!(conns.iter().any(|c| c.addr() == own.addr && c.source() == Source::Pin), "the gossiped connection is the pin now");
    }

    #[tokio::test]
    async fn a_failed_gossip_request_is_asked_again_later() {
        // A's first answer to RequestPeers is not a peer list, so a money read
        // finds no second source. A is not asked again at once, but once the
        // retry delay has passed it gossips B and the pair forms.
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let base = node(vec![state(1, 90, None)], (1, None), vec![b.addr]);
        let flaky: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 {
                vec![reply(&RespondBlockHeader::new(header_at(1, genesis())))]
            } else {
                base(m)
            }
        });
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), flaky).await;
        let retrying = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        let money = PeerLane::new(retrying.clone(), Trust::Agreed);
        let asked = || a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPeers).count();
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert!(matches!(retrying.state.lock().await.gossiped.get(&a.addr), Some(Asked::Failed(_))), "marked to ask again later, not never");
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert_eq!(asked(), 1, "not asked again before the delay");
        retrying.expire_pin_cooldown().await;
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1, "asked again, A's gossip brought B");
        assert_eq!(asked(), 2);
    }

    #[tokio::test]
    async fn a_peer_whose_gossip_named_nobody_reachable_is_asked_again_once_nothing_is_left_to_dial() {
        // The live check of 2026-11-10 on testnet11: the first peer's gossip
        // named 32 addresses, none took a connection, and the lane never
        // asked it again, so every money read stood a peer short for good.
        // A's first answer names addresses nobody answers at; its later ones
        // name B.
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let dead = vec![closed().await, closed().await];
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let first = node(vec![state(1, 90, None)], (1, None), dead.clone());
        let later = node(vec![state(1, 90, None)], (1, None), vec![b.addr]);
        let two_answers: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 {
                first(m)
            } else {
                later(m)
            }
        });
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), two_answers).await;
        let thin = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        let money = PeerLane::new(thin.clone(), Trust::Agreed);
        let asked = || a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPeers).count();
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert_eq!(asked(), 1, "asked once in the request that used its answer up");
        {
            let state = thin.state.lock().await;
            assert!(matches!(state.gossiped.get(&a.addr), Some(Asked::Answered(_))), "marked to ask again, not never");
            assert!(dead.iter().all(|d| state.cooling.contains_key(d)), "both addresses were dialled and cool");
        }
        let err = money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert_eq!(asked(), 1, "not asked again before its wait has passed");
        thin.expire_gossip_wait().await;
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1, "asked again, A's second answer brought B");
        assert_eq!(asked(), 2);
    }

    #[tokio::test]
    async fn a_peer_that_answered_is_not_asked_again_while_an_address_waits_to_be_dialled() {
        // A new sample is for a queue that ran dry: while something queued can
        // still be dialled, nobody is asked for more, however long ago it
        // answered; and once asked, a peer has its wait again.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let waiting = closed().await;
        let lane = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        let asked = || a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPeers).count();
        lane.refill(Trust::Agreed).await;
        assert_eq!(asked(), 1, "a connection never asked is asked");
        lane.expire_gossip_wait().await;
        lane.state.lock().await.candidates.push_back(Candidate::new(waiting, Source::Gossip));
        lane.refill(Trust::Agreed).await;
        assert_eq!(asked(), 1, "an address is left to dial: nobody is asked for more");
        lane.state.lock().await.cooling.insert(waiting, Instant::now() + RETRY_AFTER);
        lane.refill(Trust::Agreed).await;
        assert_eq!(asked(), 2, "the only address queued is cooling, so nothing is left to dial: asked again");
        lane.refill(Trust::Agreed).await;
        assert_eq!(asked(), 2, "and not again before its wait has passed");
    }

    #[tokio::test]
    async fn an_address_never_dialled_is_tried_before_one_that_failed() {
        // Three addresses that failed a dial before stand ahead of three
        // never tried in the queue; the pool has three places. The next round
        // dials the three never tried.
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        let failed = [closed().await, closed().await, closed().await];
        let untried = [closed().await, closed().await, closed().await];
        {
            let mut state = lane.state.lock().await;
            for addr in failed {
                state.candidates.push_back(Candidate { failures: 1, ..Candidate::new(addr, Source::Gossip) });
            }
            for addr in untried {
                state.candidates.push_back(Candidate::new(addr, Source::Gossip));
            }
        }
        assert!(lane.dial().await);
        let dialled: HashSet<SocketAddr> = lane.dialled.borrow().iter().map(|(addr, _)| *addr).filter(|addr| *addr != a.addr).collect();
        assert_eq!(dialled, untried.into_iter().collect::<HashSet<_>>());
    }

    #[tokio::test]
    async fn a_request_out_of_time_dials_no_further() {
        // The dial rounds a request may spend are bounded in time too
        // ([`DISCOVERY_BUDGET`]): with none left, a money read a peer short
        // gives up without a dial, B still queued for the next request.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let hurried = Arc::new(
            Lane::new(net(), vec![], false, None)
                .with_candidates(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)])
                .with_tls(TLS.clone())
                .with_budget(Duration::ZERO),
        );
        let err = PeerLane::new(hurried.clone(), Trust::Agreed).coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert!(hurried.dialled.borrow().is_empty(), "nothing was dialled");
        assert_eq!(hurried.state.lock().await.candidates.len(), 2, "both wait for a request with time to spend");
    }

    #[tokio::test]
    async fn a_request_whose_time_ran_out_waiting_its_turn_dials_no_further() {
        // Discovery is one requester at a time, and the wait for the turn is
        // the request's own time: a money read that got its turn after its
        // time had run out dials nobody, A and B still queued.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let budget = Duration::from_millis(200);
        let waiting = Arc::new(
            Lane::new(net(), vec![], false, None)
                .with_candidates(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)])
                .with_tls(TLS.clone())
                .with_budget(budget),
        );
        let turn = waiting.discovery.lock().await;
        let money = PeerLane::new(waiting.clone(), Trust::Agreed);
        let (read, ()) = tokio::join!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None), async {
            // Another requester holds the turn for twice the request's time.
            tokio::time::sleep(budget * 2).await;
            drop(turn);
        });
        let err = read.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert!(waiting.dialled.borrow().is_empty(), "nothing was dialled");
        let state = waiting.state.lock().await;
        assert_eq!(state.candidates.len(), 2, "both wait for a request with time to spend");
        // Nor was a refill started, which could ask the introducer and every
        // peer for addresses: its first act is to read the store.
        assert!(!state.store_loaded, "no refill was started");
    }

    #[tokio::test]
    async fn a_request_whose_time_ran_out_in_the_refill_dials_no_further() {
        // A takes the connection at once and is then slow to answer the
        // gossip request: the time a request may spend runs out while its
        // refill waits for the answer, so B, which the answer names, is
        // queued and left for the next request.
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let budget = Duration::from_millis(400);
        let answers = node(vec![state(1, 90, None)], (1, None), vec![b.addr]);
        let slow_gossip: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers {
                // The answer leaves once twice the request's time has passed,
                // whatever thread the mock answers on.
                std::thread::sleep(budget * 2);
            }
            answers(m)
        });
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), slow_gossip).await;
        let slow = Arc::new(
            Lane::new(net(), vec![], false, None).with_candidates(vec![(a.addr, Source::Introducer)]).with_tls(TLS.clone()).with_budget(budget),
        );
        let err = PeerLane::new(slow.clone(), Trust::Agreed).coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap_err();
        assert!(err.to_string().contains("fewer than two"), "{err}");
        assert_eq!(slow.dialled.borrow().iter().map(|(addr, _)| *addr).collect::<Vec<_>>(), vec![a.addr], "only A was dialled");
        let state = slow.state.lock().await;
        assert!(state.candidates.iter().any(|c| c.addr == b.addr), "B is queued for the next request");
        assert!(!state.cooling.contains_key(&b.addr), "and was not tried");
    }

    #[test]
    fn the_dial_rounds_of_unanswered_addresses_fit_the_time_a_request_may_spend() {
        // What the two constants are for: a request whose every address
        // answers nothing still gets all its rounds, and a dial of such an
        // address ends before the later stages' bound would.
        assert!(DIAL_TIMEOUT * MAX_ROUNDS as u32 <= DISCOVERY_BUDGET);
        assert!(DIAL_TIMEOUT < CONNECT_TIMEOUT);
        // Two requests a minute at most, a fifth of what a 2.7.4 full node
        // takes (ten a minute) before it drops the peer for flooding.
        assert!(GOSSIP_AGAIN >= Duration::from_secs(30));
    }

    #[test]
    fn a_gossip_answer_adds_what_the_lane_holds_and_a_bounded_choice_of_the_rest() {
        let addr = |n: u16| SocketAddr::from(([198, 51, (n / 256) as u8, (n % 256) as u8], 58444));
        let mut rng = rand::thread_rng();
        // 200 addresses, the n-th last seen at time n; the lane holds three.
        let named: Vec<(SocketAddr, u64)> = (0..200).map(|n| (addr(n), u64::from(n))).collect();
        let held: HashSet<SocketAddr> = [addr(5), addr(150), addr(199)].into_iter().collect();
        let (known, taken) = gossip_take(named.clone(), &held, 1_000, &mut rng);
        assert_eq!(known, vec![addr(5), addr(150), addr(199)], "every address the lane holds, wherever it stands in the answer");
        assert_eq!(taken.len(), ADDRS_PER_ANSWER, "and no more new ones than the cap");
        let recent: Vec<SocketAddr> = (183..=198).rev().map(addr).collect();
        assert_eq!(taken[..ADDRS_PER_ANSWER / 2], recent[..], "first the ones the peer saw most recently, newest first");
        let rest = &taken[ADDRS_PER_ANSWER / 2..];
        assert!(rest.iter().all(|a| !recent.contains(a) && !held.contains(a)), "then others the lane does not hold");
        assert_eq!(taken.iter().collect::<HashSet<_>>().len(), taken.len(), "none twice");
        // The other half is drawn at random from all the rest, not the next
        // most recent: sixteen of 181 all falling among the newest sixteen of
        // them has no chance worth the name.
        assert!(rest.iter().any(|a| *a < addr(167)), "the second half reaches past the next most recent");

        // Fewer new addresses than the cap: all are taken; one named twice counts once.
        let few: Vec<(SocketAddr, u64)> = vec![(addr(1), 10), (addr(2), 30), (addr(1), 50), (addr(3), 20)];
        let (known, taken) = gossip_take(few, &HashSet::new(), 1_000, &mut rng);
        assert!(known.is_empty());
        assert_eq!(taken, vec![addr(2), addr(3), addr(1)], "newest first, the repeat's first mention counted");

        // A timestamp ahead of the clock counts as now: among forty addresses
        // seen now, the one stamped ahead is not first every time.
        let ahead = addr(999);
        let crowd: Vec<(SocketAddr, u64)> = std::iter::once((ahead, u64::MAX)).chain((0..40).map(|n| (addr(n), 1_000))).collect();
        let firsts: HashSet<SocketAddr> = (0..64).map(|_| gossip_take(crowd.clone(), &HashSet::new(), 1_000, &mut rng).1[0]).collect();
        assert!(firsts.len() > 1, "an address stamped in the future does not outrank the ones seen now");
    }

    #[tokio::test]
    async fn a_capped_coin_state_reply_is_followed_until_every_id_is_answered() {
        // Chia caps a coin-state request at its response-item limit and echoes
        // the ids it took. A peer answering one id per request is asked again
        // for the rest until every id is answered; a peer answering none of
        // what is left leaves the listing cut short with no cursor, which the
        // wallet lease treats as incomplete (its coins stay parked).
        let states = vec![state(1, 90, None), state(2, 80, Some(85)), state(3, 95, None)];
        let capped = |cap: usize| -> Handler {
            let states = states.clone();
            let base = node(states.clone(), (1, None), vec![]);
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestCoinState {
                    let req = RequestCoinState::from_bytes(&m.data).unwrap();
                    let taken: Vec<Bytes32> = req.coin_ids.iter().take(cap).copied().collect();
                    let named: Vec<CoinState> = states.iter().filter(|s| taken.contains(&s.coin.coin_id())).cloned().collect();
                    vec![reply(&RespondCoinState::new(taken, named))]
                } else {
                    base(m)
                }
            })
        };
        let names: Vec<Bytes32> = states.iter().map(|s| s.coin.coin_id()).collect();
        let asked = |n: &MockNode| n.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestCoinState).count();
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), capped(1)).await;
        let b = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), capped(1)).await;
        let money = PeerLane::new(lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        let listing = money.coin_records_by_names(names.clone(), true, None).await.unwrap();
        assert_eq!(listing.records.len(), 3);
        assert!(!listing.truncated);
        assert_eq!((asked(&a), asked(&b)), (3, 3), "one request per id the peers took");
        let mute = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), capped(0)).await;
        let mute_too = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), capped(0)).await;
        let money = PeerLane::new(lane(vec![(mute.addr, Source::Introducer), (mute_too.addr, Source::Gossip)], vec![], false, None), Trust::Agreed);
        let listing = money.coin_records_by_names(names, true, None).await.unwrap();
        assert!(listing.records.is_empty() && listing.truncated && listing.next_cursor.is_none(), "cut short with no way to go on");
        assert_eq!(asked(&mute), 1, "no progress, no second request");
    }

    #[tokio::test]
    async fn a_listing_is_one_protocol_page_with_a_cursor_for_the_rest() {
        // A peer with more to say ends its page unfinished: the listing is one
        // page, cut short with a cursor at the page's height and header, and
        // the caller's page budget decides how far to follow.
        let states = vec![state(1, 90, None)];
        let unfinished: Handler = {
            let states = states.clone();
            let base = node(states.clone(), (1, None), vec![]);
            Arc::new(move |m: &Message| {
                if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPuzzleState {
                    let req = RequestPuzzleState::from_bytes(&m.data).unwrap();
                    vec![reply(&RespondPuzzleState::new(req.puzzle_hashes, 100, header_at(100, genesis()).header_hash(), false, states.clone()))]
                } else {
                    base(m)
                }
            })
        };
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), unfinished).await;
        let carrier = PeerLane::new(lane(vec![(a.addr, Source::Introducer)], vec![], false, None), Trust::Carrier);
        let listing = carrier.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap();
        assert_eq!(listing.records.len(), 1);
        assert!(listing.truncated);
        assert_eq!(decode_cursor(listing.next_cursor.as_ref().unwrap()).unwrap(), (100, header_at(100, genesis()).header_hash(), 100, header_at(100, genesis()).header_hash()));
        assert_eq!(
            a.seen.lock().unwrap().iter().filter(|t| **t == chia_protocol::ProtocolMessageTypes::RequestPuzzleState).count(),
            1,
            "one page per listing"
        );
    }

    #[tokio::test]
    async fn a_late_success_cannot_restore_an_evicted_peer() {
        // Two requests overlap: one evicts the public peers for disagreeing,
        // the other had matching answers and records its success afterwards.
        // Only connections still in the pool are remembered, so the store
        // stays empty.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("late-success");
        let _ = std::fs::remove_file(&store);
        let pool = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, Some(store.clone()));
        let money = PeerLane::new(pool.clone(), Trust::Agreed);
        assert_eq!(money.coin_records_by_hint(Bytes32::new([9u8; 32]), None, true, None).await.unwrap().records.len(), 1);
        let conns = pool.live_conns().await;
        assert_eq!(pool.state.lock().await.known.len(), 2, "both remembered");
        pool.evict(&conns, "disagreed (test)").await;
        pool.note_good(&conns).await;
        assert!(pool.state.lock().await.known.is_empty(), "a late success restores nothing");
        assert!(!store.exists() || serde_json::from_slice::<StoreFile>(&std::fs::read(&store).unwrap()).unwrap().peers.is_empty());
    }

    #[tokio::test]
    async fn a_stale_handle_cannot_drop_a_replacement_connection() {
        // A request that slept through a reconnect still holds the old
        // connection; dropping or evicting through that handle must not touch
        // the replacement now holding the address.
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("stale-handle");
        let _ = std::fs::remove_file(&store);
        let pool = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, Some(store.clone()));
        let money = PeerLane::new(pool.clone(), Trust::Agreed);
        assert_eq!(money.peak_height().await.unwrap(), 100);
        let old = pool.live_conns().await.into_iter().find(|c| c.addr() == a.addr).unwrap();
        pool.drop_conn(&old).await;
        pool.expire_pin_cooldown().await;
        assert_eq!(money.peak_height().await.unwrap(), 100, "dialled again");
        let new = pool.live_conns().await.into_iter().find(|c| c.addr() == a.addr).unwrap();
        assert!(!Arc::ptr_eq(&old, &new));
        pool.drop_conn(&old).await;
        pool.evict(&[old.clone()], "stale verdict (test)").await;
        assert!(pool.live_conns().await.iter().any(|c| Arc::ptr_eq(c, &new)), "the replacement stays pooled");
        let state = pool.state.lock().await;
        assert!(!state.cooling.contains_key(&a.addr), "and its address is not cooling");
        assert!(state.known.iter().any(|p| p.addr == a.addr.to_string()), "nor forgotten");
    }

    #[tokio::test]
    async fn pins_are_read_as_typed() {
        assert_eq!(resolve_pin("203.0.113.5:8444", 58444).await, vec!["203.0.113.5:8444".parse().unwrap()]);
        assert_eq!(resolve_pin("203.0.113.5", 58444).await, vec!["203.0.113.5:58444".parse().unwrap()]);
        assert_eq!(resolve_pin("2001:db8::1", 58444).await, vec!["[2001:db8::1]:58444".parse().unwrap()]);
        assert_eq!(resolve_pin("[2001:db8::1]:8444", 58444).await, vec!["[2001:db8::1]:8444".parse().unwrap()]);
        let local = resolve_pin("localhost:1234", 58444).await;
        assert!(local.iter().all(|a| a.port() == 1234 && a.ip().is_loopback()), "{local:?}");
    }

    /// Pins on another port than the network's get one warning line each,
    /// on either network. The line never claims such a pin is on another
    /// network, since a forwarded port can serve this one. Pin-only mode with
    /// no pin on the right port says chain writes work only if one of them
    /// serves the network, and says they will fail only when no pin's port
    /// can be read. A pin without a port never warns.
    #[test]
    fn a_pin_on_another_networks_port_is_warned_about() {
        let pins = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        for (net, other) in [(Network::testnet11(), 8444u16), (Network::mainnet(), 58444u16)] {
            let right = net.port;
            assert!(pin_port_warnings(&[], false, &net).is_empty(), "no pins, nothing to say");
            // Pin-only asked for with no pin asks nobody, and one line
            // says so, with the way out of either setting.
            assert_eq!(
                pin_port_warnings(&[], true, &net),
                vec![format!(
                    "⛓️ Chain lane: SSF_CHIA_PIN_ONLY is set, but SSF_CHIA_PEERS names no full node, so no {} full node is asked at all: every chain read and write fails until a pin is named. Name your own full node in SSF_CHIA_PEERS, or unset SSF_CHIA_PIN_ONLY to ask public full nodes.",
                    net.id
                )]
            );
            let ok = pins(&["203.0.113.5", "localhost", &format!("203.0.113.6:{right}"), &format!("[2001:db8::1]:{right}")]);
            assert!(pin_port_warnings(&ok, false, &net).is_empty(), "{}", net.id);
            assert!(pin_port_warnings(&ok, true, &net).is_empty(), "{}", net.id);

            let mixed = pins(&[&format!("203.0.113.5:{other}"), "203.0.113.6", &format!("localhost:{other}")]);
            let lines = pin_port_warnings(&mixed, true, &net);
            assert_eq!(lines.len(), 2, "one line per wrong pin: {lines:?}");
            assert_eq!(
                lines[0],
                format!(
                    "⛓️ Chain lane: the pin 203.0.113.5:{other} names port {other}, not {}'s port {right}. If a full node of another network answers there, the handshake refuses it.",
                    net.id
                )
            );
            assert!(lines[1].contains(&format!("the pin localhost:{other} names")), "{}", lines[1]);
            assert!(lines.iter().all(|l| !l.contains("SSF_CHIA_PIN_ONLY")), "a pin on the right port is left: {lines:?}");

            let stranded = pins(&[&format!("203.0.113.5:{other}"), &format!("[2001:db8::1]:{other}")]);
            let lines = pin_port_warnings(&stranded, true, &net);
            assert_eq!(lines.len(), 2);
            let only_if = format!(" SSF_CHIA_PIN_ONLY dials no other peer, so chain writes work only if a pin on another port serves {}.", net.id);
            assert!(lines.iter().all(|l| l.ends_with(&only_if)), "a forwarded port may still serve this network: {lines:?}");
            assert!(lines.iter().all(|l| !l.contains("will fail")), "{lines:?}");
            let lines = pin_port_warnings(&stranded, false, &net);
            assert!(lines.iter().all(|l| !l.contains("SSF_CHIA_PIN_ONLY")), "public peers still answer: {lines:?}");
            assert!(lines.iter().chain(pin_port_warnings(&stranded, true, &net).iter()).all(|l| !l.contains('\u{2014}')));
        }
        // A port that cannot be read never connects, so it is warned about
        // and does not count as a pin on the network's port.
        for net in [Network::testnet11(), Network::mainnet()] {
            let unreadable = |pin: &str| format!("⛓️ Chain lane: the pin {pin} names a port this node cannot read, so it never connects.");
            for bad in ["203.0.113.5:84444", "host:58444x", "[2001:db8::1]:84444"] {
                assert_eq!(pin_port_warnings(&pins(&[bad]), false, &net), vec![unreadable(bad)], "{bad} on {}", net.id);
                assert_eq!(
                    pin_port_warnings(&pins(&[bad]), true, &net),
                    vec![format!("{} SSF_CHIA_PIN_ONLY dials no other peer, so chain writes will fail.", unreadable(bad))],
                    "{bad} on {}",
                    net.id
                );
            }
            let other = if net.port == 8444 { 58444 } else { 8444 };
            let mixed = pins(&["203.0.113.5:84444", &format!("203.0.113.6:{other}")]);
            let lines = pin_port_warnings(&mixed, true, &net);
            assert_eq!(lines.len(), 2, "{lines:?}");
            assert!(lines[0].starts_with(&unreadable("203.0.113.5:84444")), "{}", lines[0]);
            assert!(lines[1].contains(&format!("names port {other}")), "{}", lines[1]);
            assert!(
                lines.iter().all(|l| l.ends_with(&format!("so chain writes work only if a pin on another port serves {}.", net.id))),
                "the readable pin on another port may still serve this network: {lines:?}"
            );
            let all_bad = pins(&["203.0.113.5:84444", "host:58444x"]);
            let lines = pin_port_warnings(&all_bad, true, &net);
            assert_eq!(lines.len(), 2, "{lines:?}");
            assert!(lines.iter().all(|l| l.ends_with("so chain writes will fail.")), "no pin can connect: {lines:?}");
            let lines = pin_port_warnings(&mixed, false, &net);
            assert!(lines.iter().all(|l| !l.contains("SSF_CHIA_PIN_ONLY")), "{lines:?}");
            let with_good = pins(&["host:58444x", &format!("203.0.113.6:{}", net.port)]);
            assert_eq!(pin_port_warnings(&with_good, true, &net), vec![unreadable("host:58444x")], "a pin on the right port is left");
        }
        assert_eq!(pin_port("203.0.113.5:84444"), PinPort::Unreadable);
        assert_eq!(pin_port("host:58444x"), PinPort::Unreadable);
        assert_eq!(pin_port("localhost"), PinPort::None);
        assert_eq!(pin_port("2001:db8::1"), PinPort::None);
        assert_eq!(pin_port("[2001:db8::1]:8444"), PinPort::Port(8444));
        assert_eq!(pin_port("localhost:1234"), PinPort::Port(1234));

        // The lane says the same of its own pins.
        let lane = Lane::new(Network::mainnet(), pins(&["203.0.113.5:58444"]), true, None);
        assert_eq!(lane.pin_port_warnings(), pin_port_warnings(&pins(&["203.0.113.5:58444"]), true, &Network::mainnet()));
        assert_eq!(lane.pin_port_warnings().len(), 1);
    }

    #[test]
    fn the_lane_describes_its_posture() {
        let public = Lane::new(Network::testnet11(), vec![], false, None);
        assert!(public.describe().contains("two agreeing peers"));
        let pinned = Lane::new(Network::testnet11(), vec!["10.0.0.2".to_string()], false, None);
        assert!(pinned.describe().contains("plus one public peer"));
        let only = Lane::new(Network::testnet11(), vec!["10.0.0.2".to_string()], true, None);
        assert!(only.describe().contains("ONLY"));
        // Pin-only without a pin is no public posture: nobody is asked,
        // and the lane's startup line and warnings both say so.
        let none = Lane::new(Network::testnet11(), vec![], true, None);
        assert!(none.pin_only);
        assert_eq!(
            none.describe(),
            "no testnet11 full node. SSF_CHIA_PIN_ONLY is set and SSF_CHIA_PEERS names none: nothing is asked, and the peer store is neither read nor written, until a pin is named"
        );
        assert!(!none.describe().contains("introducer") && !none.describe().contains("gossip"), "{}", none.describe());
        assert_eq!(none.pin_port_warnings(), pin_port_warnings(&[], true, &Network::testnet11()));
        assert_eq!(none.pin_port_warnings().len(), 1);
        assert!(public.pin_port_warnings().is_empty() && only.pin_port_warnings().is_empty());
        let _ = Mutex::new(());
    }

    /// Every operation of the seam on `chain`, each with its error (`None`
    /// when it was answered).
    async fn every_op(chain: &PeerLane) -> Vec<(&'static str, Option<ChainError>)> {
        let id = Bytes32::new([9u8; 32]);
        vec![
            ("coins by hint", chain.coin_records_by_hint(id, None, true, None).await.err()),
            ("coins by puzzle hash", chain.coin_records_by_puzzle_hash(id, true, None).await.err()),
            ("coins by id", chain.coin_records_by_names(vec![id], true, None).await.err()),
            ("puzzle and solution", chain.puzzle_and_solution(id, 7).await.err()),
            ("peak", chain.peak_height().await.err()),
            ("spend live", chain.spend_live(bundle()).await.err()),
            ("push", chain.push_tx(bundle()).await.err()),
        ]
    }

    /// Each answer is the closed lane's refusal, word for word.
    fn all_off(answers: Vec<(&'static str, Option<ChainError>)>) {
        for (what, err) in answers {
            match err {
                Some(ChainError::Refused(why)) => assert_eq!(why, crate::chia_strict::OFF_WORDS, "{what}"),
                other => panic!("{what}: {other:?}"),
            }
        }
    }

    /// 🕳️ Pin-only mode with no pin fails shut. No public full node is
    /// asked, though one is queued, another is in the peer store and the
    /// introducer has a name to look up (one this machine answers itself,
    /// so a lane that did ask would ask no outside host). Every operation
    /// fails, at both trust levels, with the words that name the two
    /// settings; nothing is dialled, the store is neither read nor
    /// rewritten. The same peers with pin-only unset answer, so the test
    /// would see a lane that fell back to them.
    #[tokio::test]
    async fn pin_only_mode_with_no_pin_asks_no_full_node() {
        let queued = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let stored = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("pin-only-no-pin");
        write_store(&store, &StoreFile { v: 1, peers: vec![StoredPeer { addr: stored.addr.to_string(), last_ok: unix_now() }] }).unwrap();
        let before = std::fs::read(&store).unwrap();
        let shut = Arc::new(
            Lane::new(Network { introducers: vec!["localhost".to_string()], ..net() }, vec![], true, Some(store.clone()))
                .with_candidates(vec![(queued.addr, Source::Introducer)])
                .with_tls(TLS.clone()),
        );
        assert!(shut.pin_only && shut.pins.is_empty() && !shut.is_closed());
        for trust in [Trust::Carrier, Trust::Agreed] {
            for (what, err) in every_op(&PeerLane::new(shut.clone(), trust)).await {
                match err {
                    Some(ChainError::Unanswered(why)) => assert_eq!(why.to_string(), PIN_ONLY_NO_PIN_WORDS, "{what}"),
                    other => panic!("{what}: {other:?}"),
                }
            }
        }
        {
            let state = shut.state.lock().await;
            assert!(!state.store_loaded && state.known.is_empty(), "the store was never read");
            assert!(state.introduce_after.is_none(), "the introducer was never asked");
            assert!(state.conns.is_empty() && state.pin_target.is_none(), "nothing connected");
        }
        assert!(shut.dialled.borrow().is_empty(), "nothing dialled");
        assert_eq!(std::fs::read(&store).unwrap(), before, "chia_peers.json is as it was");

        // Pin-only unset: the same queued peer and the same store answer.
        let open = lane(vec![(queued.addr, Source::Introducer)], vec![], false, Some(store.clone()));
        assert_eq!(PeerLane::new(open.clone(), Trust::Carrier).peak_height().await.unwrap(), 100);
        assert!(open.live_count().await >= 1, "a public peer was dialled");
        let _ = std::fs::remove_file(&store);
    }

    /// ⛓️ Chia off (`SSF_NO_CHIA_LANE`): a closed lane has no pins and no
    /// store path on either network, and refuses every operation at both
    /// trust levels before it reads the store or asks the introducer (here a
    /// name this machine answers itself, so a lane that did ask would ask no
    /// outside host).
    #[tokio::test]
    async fn a_closed_lane_refuses_everything_and_touches_no_file() {
        for net in [Network::testnet11(), Network::mainnet()] {
            let lane = Lane::closed(net.clone(), "SSF_NO_CHIA_LANE");
            assert!(lane.is_closed());
            assert!(lane.pins.is_empty() && !lane.pin_only && lane.store_path.is_none(), "no pin, no chia_peers.json");
            assert!(lane.pin_port_warnings().is_empty());
            assert!(lane.describe().starts_with("off. Chia is off on this computer (SSF_NO_CHIA_LANE)"), "{}", lane.describe());
            assert!(lane.describe().contains(&net.id), "{}", lane.describe());
            assert!(lane.describe().ends_with("the peer store is neither read nor written"), "{}", lane.describe());
        }
        let lane = Arc::new(Lane::closed(Network { introducers: vec!["localhost".to_string()], ..net() }, "SSF_NO_CHIA_LANE"));
        for trust in [Trust::Carrier, Trust::Agreed] {
            all_off(every_op(&PeerLane::new(lane.clone(), trust)).await);
        }
        let state = lane.state.lock().await;
        assert!(!state.store_loaded && state.known.is_empty(), "the store was never read");
        assert!(state.introduce_after.is_none(), "the introducer was never asked");
        assert!(state.conns.is_empty() && state.candidates.is_empty() && state.pin_target.is_none(), "nothing dialled");
    }

    /// A lane closed before its first request, though it holds a pin, a
    /// queued peer and a store path, dials nothing and writes no store.
    #[tokio::test]
    async fn a_lane_closed_before_its_first_request_dials_nothing_and_writes_no_store() {
        let (hole, accepted, keeper) = black_hole().await;
        let store = temp_store("closed-early");
        let _ = std::fs::remove_file(&store);
        let lane = lane(vec![(hole, Source::Introducer)], vec![hole.to_string()], false, Some(store.clone()));
        lane.close().await;
        for trust in [Trust::Carrier, Trust::Agreed] {
            all_off(every_op(&PeerLane::new(lane.clone(), trust)).await);
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(accepted.load(std::sync::atomic::Ordering::SeqCst), 0, "no connection reached the pin or the queued peer");
        assert!(!store.exists(), "no chia_peers.json");
        assert_eq!(lane.live_count().await, 0);
        keeper.abort();
    }

    /// A dial waiting for the lane's first certificate when the lane closes
    /// (here the certificate is held back by a gate) does not leave once the
    /// certificate is there.
    #[tokio::test]
    async fn a_dial_waiting_for_the_first_certificate_when_the_lane_closes_does_not_leave() {
        let (hole, accepted, keeper) = black_hole().await;
        let lane = Arc::new(Lane::new(net(), vec![], false, None).with_candidates(vec![(hole, Source::Introducer)]));
        let (cert_tx, cert_rx) = tokio::sync::oneshot::channel::<Arc<rustls::ClientConfig>>();
        let gate = {
            let lane = lane.clone();
            tokio::spawn(async move {
                let _ = lane.tls.get_or_try_init(|| async { cert_rx.await.map_err(|_| anyhow!("gate")) }).await;
            })
        };
        tokio::time::sleep(Duration::from_millis(20)).await;
        let dial = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.dial().await })
        };
        let waiting = tokio::time::timeout(Duration::from_secs(5), async {
            while !lane.state.lock().await.candidates.is_empty() {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await;
        assert!(waiting.is_ok() && !dial.is_finished(), "the dial took its batch and waits for the certificate");
        lane.close().await;
        let _ = cert_tx.send(TLS.clone());
        gate.await.unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(accepted.load(std::sync::atomic::Ordering::SeqCst), 0, "no dial left after the close");
        tokio::time::timeout(Duration::from_secs(5), dial).await.expect("the dial ends").unwrap();
        assert_eq!(lane.live_count().await, 0);
        keeper.abort();
    }

    /// Closing a lane that is in use (Chia turned off at once) lets its live
    /// connections go, refuses every request after it, asks its peers
    /// nothing more and leaves the store as it was.
    #[tokio::test]
    async fn closing_a_running_lane_lets_its_connections_go_and_asks_nothing_more() {
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let store = temp_store("closed-running");
        let _ = std::fs::remove_file(&store);
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, Some(store.clone()));
        assert_eq!(PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap(), 100, "two peers agree");
        let conns = lane.live_conns().await;
        assert_eq!(conns.len(), 2);
        let stored = std::fs::read(&store).expect("the agreed pair is remembered");
        lane.close().await;
        assert!(lane.is_closed());
        assert_eq!(lane.live_count().await, 0, "the pool is empty at once");
        let gone = tokio::time::timeout(Duration::from_secs(5), async {
            while conns.iter().any(|c| c.alive()) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await;
        assert!(gone.is_ok(), "both connections closed");
        let asked = |n: &MockNode| n.seen.lock().unwrap().len();
        let before = (asked(&a), asked(&b));
        for trust in [Trust::Carrier, Trust::Agreed] {
            all_off(every_op(&PeerLane::new(lane.clone(), trust)).await);
        }
        assert_eq!((asked(&a), asked(&b)), before, "nothing more asked of either peer");
        assert_eq!(std::fs::read(&store).unwrap(), stored, "the store is not written again");
        let _ = std::fs::remove_file(&store);
    }

    /// ⛓️ The in-game off (chia_strict.rs, the `/api/chia/lane?on=0` route)
    /// on a lane in use, with the lane's close as the route passes it
    /// (chia_chain::close_lane, here on a lane of the test's own): by the
    /// time the turn answers, the switch is saved, every connection is
    /// closed, the pool is empty and every request is refused, and the
    /// peers are asked nothing more.
    #[tokio::test]
    async fn the_in_game_off_answers_once_its_lane_is_closed_and_refusing() {
        use crate::chia_strict::{LaneSwitch, OffSource, Saved, LANE_FILE};
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap(), 100, "two peers agree");
        let conns = lane.live_conns().await;
        assert_eq!(conns.len(), 2);
        let dir = std::env::temp_dir().join(format!("ssf-lane-off-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let switch = LaneSwitch::read(false, dir.join(LANE_FILE));
        assert!(!switch.strict());
        let turned = switch.turn(false, 1_762_150_000, || lane.close()).await;
        assert_eq!(turned.status, "200 OK");
        assert_eq!(switch.off_source(), Some(OffSource::Setting));
        assert_eq!(crate::chia_strict::saved_of(&dir.join(LANE_FILE)), Saved::Off);
        assert!(lane.is_closed());
        assert!(conns.iter().all(|c| !c.alive()), "every connection is closed when the turn answers");
        assert_eq!(lane.live_count().await, 0, "the pool is empty");
        let asked = |n: &MockNode| n.seen.lock().unwrap().len();
        let before = (asked(&a), asked(&b));
        for trust in [Trust::Carrier, Trust::Agreed] {
            all_off(every_op(&PeerLane::new(lane.clone(), trust)).await);
        }
        assert_eq!((asked(&a), asked(&b)), before, "nothing more asked of either peer");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A refill waiting for the pool when the lane closes (close() has set
    /// the flag and waits behind it) reads no store and queues nothing.
    #[tokio::test]
    async fn a_refill_waiting_for_the_pool_when_the_lane_closes_reads_no_store() {
        let store = temp_store("closed-waiting");
        let lane = lane(vec![], vec![], false, Some(store.clone()));
        let held = lane.state.lock().await;
        let refill = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.refill(Trust::Agreed).await })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        let close = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.close().await })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(lane.is_closed() && !refill.is_finished(), "the refill waits for the pool, the close behind it");
        drop(held);
        tokio::time::timeout(Duration::from_secs(5), refill).await.expect("the refill ends").unwrap();
        tokio::time::timeout(Duration::from_secs(5), close).await.expect("the close ends").unwrap();
        let state = lane.state.lock().await;
        assert!(!state.store_loaded, "the store was not read after the close");
        assert!(state.candidates.is_empty() && state.gossiped.is_empty());
    }

    /// A refill already out when the lane closes (here: the introducer
    /// answered and the one peer holds its gossip answer back) takes in
    /// nothing either answer named: the queue the close emptied stays empty
    /// and the introducer's next turn is left as it was. The introducer is a
    /// name this machine answers itself.
    #[tokio::test]
    async fn a_refill_out_when_the_lane_closes_queues_nothing_it_learnt() {
        let (asked_tx, mut asked_rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let base = node(vec![], (1, None), vec![]);
        let silent: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers {
                let _ = asked_tx.send(());
                return vec![];
            }
            base(m)
        });
        let a = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), silent).await;
        let lane = Arc::new(
            Lane::new(Network { introducers: vec!["localhost".to_string()], ..net() }, vec![], false, None)
                .with_candidates(vec![(a.addr, Source::Introducer)])
                .with_tls(TLS.clone()),
        );
        assert!(lane.dial().await);
        assert_eq!(lane.live_count().await, 1, "the peer is connected, not yet asked for gossip");
        let refill = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.refill(Trust::Agreed).await })
        };
        let out = tokio::time::timeout(Duration::from_secs(5), asked_rx.recv()).await;
        assert!(out.is_ok(), "the refill asked the introducer and waits on the peer's gossip");
        lane.close().await;
        tokio::time::timeout(Duration::from_secs(5), refill).await.expect("the refill ends once the lane closes").unwrap();
        let state = lane.state.lock().await;
        assert!(state.candidates.is_empty(), "nothing the introducer named is queued");
        assert!(state.introduce_after.is_none(), "the introducer's answer is not taken in");
        assert!(state.conns.is_empty() && state.gossiped.is_empty(), "nor the failed gossip request");
    }

    /// [`every_op`] with each operation on a task of its own, so that each
    /// can be left waiting for the pool.
    fn spawn_every_op(chain: &PeerLane) -> Vec<(&'static str, tokio::task::JoinHandle<Option<ChainError>>)> {
        let id = Bytes32::new([9u8; 32]);
        ["coins by hint", "coins by puzzle hash", "coins by id", "puzzle and solution", "peak", "spend live", "push"]
            .into_iter()
            .map(|what| {
                let chain = chain.clone();
                let task = tokio::spawn(async move {
                    match what {
                        "coins by hint" => chain.coin_records_by_hint(id, None, true, None).await.err(),
                        "coins by puzzle hash" => chain.coin_records_by_puzzle_hash(id, true, None).await.err(),
                        "coins by id" => chain.coin_records_by_names(vec![id], true, None).await.err(),
                        "puzzle and solution" => chain.puzzle_and_solution(id, 7).await.err(),
                        "peak" => chain.peak_height().await.err(),
                        "spend live" => chain.spend_live(bundle()).await.err(),
                        _ => chain.push_tx(bundle()).await.err(),
                    }
                });
                (what, task)
            })
            .collect()
    }

    /// Let every task spawned so far run until it waits (the test runtime
    /// is single-threaded: a task yielding lets the others run first).
    async fn let_tasks_run() {
        for _ in 0..4 {
            tokio::task::yield_now().await;
        }
    }

    /// A request already waiting for the pool when the lane closes is
    /// refused once it has the pool, before it takes a connection. close()
    /// sets the flag and then queues for the pool behind the request
    /// (tokio's mutex is FIFO), so the request has the pool first. Every
    /// operation at both trust levels waits so, and a carrier's stand-in
    /// for a silent peer: each gets the off reason, neither peer is asked
    /// anything, and the connections the pool held read closed once close()
    /// returns.
    #[tokio::test]
    async fn a_request_waiting_for_the_pool_when_the_lane_closes_takes_no_connection() {
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        assert_eq!(PeerLane::new(lane.clone(), Trust::Agreed).peak_height().await.unwrap(), 100, "two peers agree");
        let conns = lane.live_conns().await;
        assert_eq!(conns.len(), 2);
        let asked = |n: &MockNode| n.seen.lock().unwrap().len();
        let before = (asked(&a), asked(&b));
        let held = lane.state.lock().await;
        let mut waiting = spawn_every_op(&PeerLane::new(lane.clone(), Trust::Carrier));
        waiting.extend(spawn_every_op(&PeerLane::new(lane.clone(), Trust::Agreed)));
        let stand_in = {
            let (lane, first) = (lane.clone(), a.addr);
            tokio::spawn(async move { lane.stand_in(first).await.err() })
        };
        let_tasks_run().await;
        let close = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.close().await })
        };
        let_tasks_run().await;
        assert!(lane.is_closed(), "the close has set the flag");
        assert!(
            waiting.iter().all(|(_, task)| !task.is_finished()) && !stand_in.is_finished() && !close.is_finished(),
            "every request waits for the pool, the close behind them"
        );
        drop(held);
        let mut answers = Vec::new();
        for (what, task) in waiting {
            answers.push((what, tokio::time::timeout(Duration::from_secs(5), task).await.expect("answered").unwrap()));
        }
        answers.push(("stand-in", tokio::time::timeout(Duration::from_secs(5), stand_in).await.expect("answered").unwrap()));
        all_off(answers);
        tokio::time::timeout(Duration::from_secs(5), close).await.expect("the close ends").unwrap();
        assert!(conns.iter().all(|c| !c.alive()), "the connections the pool held read closed once close() returns");
        assert_eq!((asked(&a), asked(&b)), before, "neither peer was asked anything");
    }

    /// A dial out when the lane closes is abandoned, and close() returns
    /// only once it has ended. Here the dial's peer is a relay that takes
    /// its TLS hello and holds the handshake there. close() returns with the
    /// handshake still held, the dial ends with the off reason, and its
    /// socket is closed: let on to a real full node afterwards, the relay
    /// has nothing more from it, so no Chia handshake or header request
    /// reaches the node.
    #[tokio::test]
    async fn closing_the_lane_abandons_a_dial_in_flight_and_waits_for_it() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let node = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (hello_tx, hello_rx) = tokio::sync::oneshot::channel::<()>();
        let (on_tx, on_rx) = tokio::sync::oneshot::channel::<()>();
        let upstream = node.addr;
        let relay = tokio::spawn(async move {
            let (client, _) = listener.accept().await.unwrap();
            let (mut from_client, mut to_client) = client.into_split();
            // The dial's first TLS record, its ClientHello, read whole.
            let mut head = [0u8; 5];
            from_client.read_exact(&mut head).await.unwrap();
            let mut hello = vec![0u8; usize::from(u16::from_be_bytes([head[3], head[4]]))];
            from_client.read_exact(&mut hello).await.unwrap();
            let _ = hello_tx.send(());
            // The handshake is held here until the test lets it on.
            let _ = on_rx.await;
            let (mut from_node, mut to_node) = tokio::net::TcpStream::connect(upstream).await.unwrap().into_split();
            to_node.write_all(&head).await.unwrap();
            to_node.write_all(&hello).await.unwrap();
            let back = tokio::spawn(async move {
                let _ = tokio::io::copy(&mut from_node, &mut to_client).await;
            });
            // Whatever the dial writes after its hello goes on to the node,
            // counted, until its socket closes.
            let mut more = 0;
            let mut buf = [0u8; 4096];
            while let Ok(n @ 1..) = from_client.read(&mut buf).await {
                more += n;
                if to_node.write_all(&buf[..n]).await.is_err() {
                    break;
                }
            }
            back.abort();
            more
        });
        let lane = lane(vec![], vec![], false, None);
        let dial = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.dial_batch(vec![Candidate::new(addr, Source::Introducer)], RETRY_AFTER).await })
        };
        tokio::time::timeout(Duration::from_secs(5), hello_rx).await.expect("the dial sent its hello").unwrap();
        assert!(!dial.is_finished(), "the dial waits on the held handshake");
        tokio::time::timeout(Duration::from_secs(5), lane.close()).await.expect("close() returns while the handshake is held");
        assert!(dial.is_finished(), "close() returned once the dial had ended");
        dial.await.unwrap();
        let reached = lane.dialled.borrow().clone();
        assert_eq!(reached.len(), 1);
        match &reached[0].1 {
            Err(e) => assert_eq!(e, crate::chia_strict::OFF_WORDS),
            Ok(_) => panic!("the dial connected to {}", reached[0].0),
        }
        let _ = on_tx.send(());
        let more = tokio::time::timeout(Duration::from_secs(5), relay).await.expect("the dial's socket is closed").unwrap();
        assert_eq!(more, 0, "nothing written after the hello");
        assert!(node.seen.lock().unwrap().is_empty(), "no Chia message reached the node");
    }

    /// A loopback relay to `upstream`, for one dialler: everything passes
    /// both ways, and once the dialler's socket closes the relay ends, with
    /// how many bytes the dialler wrote.
    async fn relay_to(upstream: SocketAddr) -> (SocketAddr, tokio::task::JoinHandle<usize>) {
        let (addr, _, relay) = counted_relay_to(upstream).await;
        (addr, relay)
    }

    /// [`relay_to`], with how many bytes the dialler has written so far, as
    /// the relay reads them.
    async fn counted_relay_to(upstream: SocketAddr) -> (SocketAddr, Arc<std::sync::atomic::AtomicUsize>, tokio::task::JoinHandle<usize>) {
        use std::sync::atomic::Ordering::SeqCst;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let so_far = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = so_far.clone();
        let relay = tokio::spawn(async move {
            let (client, _) = listener.accept().await.unwrap();
            let (mut from_client, mut to_client) = client.into_split();
            let (mut from_node, mut to_node) = tokio::net::TcpStream::connect(upstream).await.unwrap().into_split();
            let back = tokio::spawn(async move {
                let _ = tokio::io::copy(&mut from_node, &mut to_client).await;
            });
            let (mut written, mut on) = (0, true);
            let mut buf = [0u8; 4096];
            while let Ok(n @ 1..) = from_client.read(&mut buf).await {
                written += n;
                counted.store(written, SeqCst);
                on = on && to_node.write_all(&buf[..n]).await.is_ok();
            }
            back.abort();
            written
        });
        (addr, so_far, relay)
    }

    /// Until the lane's record of its dials ([`Lane::dialled`]) holds an
    /// outcome for `addr`, and that outcome.
    async fn outcome_of(lane: &Lane, addr: SocketAddr) -> Result<std::sync::Weak<PeerConn>, String> {
        let mut dialled = lane.dialled.subscribe();
        let seen = tokio::time::timeout(Duration::from_secs(5), dialled.wait_for(|d| d.iter().any(|(a, _)| *a == addr)))
            .await
            .expect("the dial comes to an outcome")
            .unwrap();
        seen.iter().find(|(a, _)| *a == addr).map(|(_, outcome)| outcome.clone()).unwrap()
    }

    /// Until `node` has read a frame of `kind`.
    async fn node_reads(node: &MockNode, kind: chia_protocol::ProtocolMessageTypes) {
        let read = tokio::time::timeout(Duration::from_secs(5), async {
            while !node.seen.lock().unwrap().contains(&kind) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await;
        assert!(read.is_ok(), "the node reads {kind:?}");
    }

    /// A dial batch is one piece of work from its first dial to the end of
    /// its admission (#372 review, round 3): close() returns only once every
    /// connection the batch reached is closed, though the batch's other dial
    /// was still out, so the connection had not been taken in yet. Here one
    /// dial reaches a full node and the other a node that holds the Chia
    /// handshake, each through a relay that sees the dialler's socket.
    /// close() comes while that handshake is held. Once it returns (read in
    /// the task that called it, before any other task runs: the test's own
    /// body is polled only after the tasks queued), the connection the batch
    /// reached reads closed and nothing of it is left (its reader gone, its
    /// socket dropped), and the held dial ended with the off reason. The
    /// node sees the socket close, asked nothing more; the held dial's
    /// socket is closed too, nothing sent after its handshake.
    #[tokio::test]
    async fn closing_the_lane_closes_what_a_dial_batch_reached_before_it_returns() {
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let (via_a, relay_a) = relay_to(a.addr).await;
        let b = crate::chia_peer::mock::spawn_mute().await;
        let (via_b, relay_b) = relay_to(b.addr).await;
        let lane = lane(vec![], vec![], false, None);
        let batch = {
            let lane = lane.clone();
            let dials = vec![Candidate::new(via_a, Source::Introducer), Candidate::new(via_b, Source::Gossip)];
            tokio::spawn(async move { lane.dial_batch(dials, RETRY_AFTER).await })
        };
        let reached = outcome_of(&lane, via_a).await.expect("the first dial connects");
        node_reads(&b, chia_protocol::ProtocolMessageTypes::Handshake).await;
        assert!(!batch.is_finished(), "the batch waits on the held handshake, its connection not taken in");
        let asked = a.seen.lock().unwrap().clone();
        assert!(reached.upgrade().is_some_and(|conn| conn.alive()), "the connection is live while the batch is out");
        let closing = {
            let (lane, reached) = (lane.clone(), reached.clone());
            tokio::spawn(async move {
                lane.close().await;
                let held = lane.dialled.borrow().iter().find(|(addr, _)| *addr == via_b).map(|(_, outcome)| outcome.clone());
                (reached.upgrade().map(|conn| conn.alive()), held)
            })
        };
        let (left, held) = tokio::time::timeout(Duration::from_secs(5), closing).await.expect("close() returns while the handshake is held").unwrap();
        assert_ne!(left, Some(true), "the connection the batch reached reads closed once close() returns");
        assert_eq!(left, None, "and nothing of it is left: its reader gone, its socket dropped");
        match held {
            Some(Err(e)) => assert_eq!(e, crate::chia_strict::OFF_WORDS),
            Some(Ok(_)) => panic!("the held dial connected"),
            None => panic!("close() returned with the held dial still out"),
        }
        assert!(batch.is_finished(), "close() returned once the batch had ended");
        batch.await.unwrap();
        let wrote = tokio::time::timeout(Duration::from_secs(5), relay_a).await.expect("the node sees the socket close").unwrap();
        assert!(wrote > 0, "the dial reached the node through the relay");
        assert_eq!(*a.seen.lock().unwrap(), asked, "nothing more asked of the node");
        tokio::time::timeout(Duration::from_secs(5), relay_b).await.expect("the held dial's socket is closed").unwrap();
        assert_eq!(*b.seen.lock().unwrap(), vec![chia_protocol::ProtocolMessageTypes::Handshake], "nothing sent after the handshake");
        assert_eq!(lane.live_count().await, 0);
    }

    /// A dial batch holding its guard when the lane closes cannot hold
    /// close() up for good: close() lets the pool go before it waits for the
    /// write side, and nothing inside a batch asks for a guard of its own
    /// (tokio's lock is write-preferring, so one asked for there would never
    /// come). Here the batch has reached its node and waits for the pool,
    /// which the test holds, with a gossip request out under a guard of its
    /// own beside it; close() sets the flag and queues for the pool behind
    /// the batch. Let go, the pool goes to the batch first, and close()
    /// returns within the bound, every connection closed once it does (read
    /// in the task that called it): the batch's and the pooled one asked for
    /// gossip.
    #[tokio::test]
    async fn a_dial_batch_holding_its_guard_when_the_lane_closes_cannot_hold_close_up() {
        let (asked_tx, mut asked_rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let base = node(vec![], (1, None), vec![]);
        let silent: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers {
                let _ = asked_tx.send(());
                return vec![];
            }
            base(m)
        });
        let p = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), silent).await;
        let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
        let (via_a, relay_a) = relay_to(a.addr).await;
        let lane = lane(vec![(p.addr, Source::Introducer)], vec![], false, None);
        assert!(lane.dial().await);
        let pooled = lane.live_conns().await;
        assert_eq!(pooled.len(), 1, "one peer pooled, not yet asked for gossip");
        let refill = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.refill(Trust::Agreed).await })
        };
        let out = tokio::time::timeout(Duration::from_secs(5), asked_rx.recv()).await;
        assert!(out.is_ok(), "the refill waits on the pooled peer's gossip");
        let held = lane.state.lock().await;
        let batch = {
            let lane = lane.clone();
            tokio::spawn(async move { lane.dial_batch(vec![Candidate::new(via_a, Source::Gossip)], RETRY_AFTER).await })
        };
        let reached = outcome_of(&lane, via_a).await.expect("the batch's dial connects");
        let_tasks_run().await;
        let close = {
            let (lane, reached, pooled) = (lane.clone(), reached.clone(), pooled[0].clone());
            tokio::spawn(async move {
                lane.close().await;
                (reached.upgrade().map(|conn| conn.alive()), pooled.alive())
            })
        };
        let_tasks_run().await;
        assert!(lane.is_closed(), "the close has set the flag");
        assert!(!batch.is_finished() && !close.is_finished(), "the batch waits for the pool, the close behind it");
        drop(held);
        let (left, pooled_alive) = tokio::time::timeout(Duration::from_secs(5), close).await.expect("close() returns").unwrap();
        assert_ne!(left, Some(true), "the batch's connection reads closed once close() returns");
        assert_eq!(left, None, "and nothing of it is left");
        assert!(!pooled_alive, "the pooled connection reads closed");
        assert!(batch.is_finished() && refill.is_finished(), "neither the batch nor the gossip request outlives close()");
        batch.await.unwrap();
        refill.await.unwrap();
        tokio::time::timeout(Duration::from_secs(5), relay_a).await.expect("the batch's node sees the socket close").unwrap();
        let state = lane.state.lock().await;
        assert!(state.conns.is_empty() && state.candidates.is_empty(), "nothing taken in");
    }

    /// Every close() gives the same promise (#372 review): a call
    /// made while another closes the lane, or after one was cancelled,
    /// returns only once every close the first started has ended, none of
    /// the lane's handles on the connection left. Here the pooled
    /// connection's close waits for the sink, which the test holds as a write
    /// stuck on a peer that stopped reading would. The second close() does
    /// not return while that close waits; let go, it returns with the
    /// connection closed, its reader gone, and only the test's own handle on
    /// it (read in the task that called it, as it returns).
    #[tokio::test]
    async fn a_second_close_waits_for_the_closes_the_first_started() {
        for cancel_first in [false, true] {
            let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
            let lane = lane(vec![(a.addr, Source::Introducer)], vec![], false, None);
            assert!(lane.dial().await);
            let conn = {
                let pooled = lane.live_conns().await;
                assert_eq!(pooled.len(), 1, "one peer pooled");
                pooled[0].clone()
            };
            let stuck = conn.hold_sink().await;
            let first = {
                let lane = lane.clone();
                tokio::spawn(async move { lane.close().await })
            };
            let started = tokio::time::timeout(Duration::from_secs(5), async {
                while conn.alive() {
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
            })
            .await;
            assert!(started.is_ok(), "the first close() has the connection closing");
            let first = if cancel_first {
                first.abort();
                assert!(first.await.unwrap_err().is_cancelled(), "the first close() was cancelled");
                None
            } else {
                Some(first)
            };
            let second = {
                let (lane, conn) = (lane.clone(), Arc::downgrade(&conn));
                tokio::spawn(async move {
                    lane.close().await;
                    let conn = conn.upgrade().expect("the test holds the connection");
                    (conn.closed_for_test(), Arc::strong_count(&conn))
                })
            };
            let_tasks_run().await;
            assert!(!second.is_finished(), "cancel_first {cancel_first}: the second close() waits for the close the first started");
            drop(stuck);
            let (closed, handles) = tokio::time::timeout(Duration::from_secs(5), second).await.expect("the second close() returns").unwrap();
            assert!(closed, "cancel_first {cancel_first}: the connection is closed, its reader gone, once the second close() returns");
            assert_eq!(handles, 2, "cancel_first {cancel_first}: no handle of the lane's is left on it, only the test's and the one read");
            if let Some(first) = first {
                tokio::time::timeout(Duration::from_secs(5), first).await.expect("the first close() returns").unwrap();
            }
            assert_eq!(lane.live_count().await, 0);
        }
    }

    /// Where [`a_dial_batch_dropped_before_admission_leaves_no_reader_past_close`]
    /// drops the batch.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum DroppedAt {
        /// Its one dial connected, it waits for the pool, which the test holds.
        Pool,
        /// One dial connected, the other is held at the Chia handshake, so
        /// the batch still waits in its dials.
        Handshake,
    }

    /// A dial batch dropped before its connections are taken in (its caller
    /// gave up on it) leaves no reader past close() (#372 review, round 4).
    /// Dropped, a connection only has its reader aborted, and the batch's
    /// guard goes with it, so close() found nothing to wait for and could
    /// return before the runtime dropped the aborted reader task, which
    /// still held its half of the socket. The batch runs in the test's own
    /// task, so it is dropped where it stands: waiting for the pool, or
    /// waiting in its dials on a second dial the node holds at the Chia
    /// handshake. close() follows at once, with no turn for any other task
    /// between, and runs unconstrained by the runtime's budget, so only a
    /// wait of its own lets the aborted readers go. Once it returns (read
    /// before any other task runs) the reader of the connection the batch
    /// reached is gone (its done watch reads closed) and the lane counts no
    /// reader; each node then sees its socket close, with nothing written
    /// after close() returned.
    #[tokio::test]
    async fn a_dial_batch_dropped_before_admission_leaves_no_reader_past_close() {
        use std::sync::atomic::Ordering::SeqCst;
        for at in [DroppedAt::Pool, DroppedAt::Handshake] {
            let a = full_node(vec![], (1, None), Some(peak_at(100))).await;
            let (via_a, wrote_a, relay_a) = counted_relay_to(a.addr).await;
            let b = crate::chia_peer::mock::spawn_mute().await;
            let lane = lane(vec![], vec![], false, None);
            let mut dials = vec![Candidate::new(via_a, Source::Introducer)];
            let held = if at == DroppedAt::Handshake {
                let (via_b, wrote_b, relay_b) = counted_relay_to(b.addr).await;
                dials.push(Candidate::new(via_b, Source::Gossip));
                Some((wrote_b, relay_b))
            } else {
                None
            };
            let pool = (at == DroppedAt::Pool).then(|| lane.state.try_lock().expect("a fresh lane's pool"));
            let mut batch = Box::pin(lane.dial_batch(dials, RETRY_AFTER));
            let reached = tokio::select! {
                () = &mut batch => panic!("{at:?}: the batch ended"),
                reached = outcome_of(&lane, via_a) => reached.expect("the first dial connects"),
            };
            match at {
                DroppedAt::Pool => {
                    assert!(futures_util::FutureExt::now_or_never(&mut batch).is_none(), "the batch waits for the pool");
                }
                DroppedAt::Handshake => tokio::select! {
                    () = &mut batch => panic!("the batch ended"),
                    () = node_reads(&b, chia_protocol::ProtocolMessageTypes::Handshake) => {}
                },
            }
            let done = {
                let conn = reached.upgrade().expect("the batch holds the connection it reached");
                assert!(conn.alive(), "{at:?}: the connection is live while the batch is out");
                conn.reader_done_for_test()
            };
            let asked = a.seen.lock().unwrap().clone();
            drop(batch);
            assert!(reached.upgrade().is_none(), "{at:?}: the dropped batch held the last handle on the connection");
            drop(pool);
            let closed = tokio::time::timeout(Duration::from_secs(5), tokio::task::unconstrained(lane.close())).await;
            let (gone, counted, wrote) = (done.has_changed().is_err(), lane.readers.running(), wrote_a.load(SeqCst));
            assert!(closed.is_ok(), "{at:?}: close() returns");
            assert!(gone, "{at:?}: the reader of the connection the batch reached is gone once close() returns");
            assert_eq!(counted, 0, "{at:?}: the lane counts no reader once close() returns");
            let total = tokio::time::timeout(Duration::from_secs(5), relay_a).await.expect("the node sees the socket close").unwrap();
            assert_eq!(total, wrote, "{at:?}: nothing written after close() returned");
            assert_eq!(*a.seen.lock().unwrap(), asked, "{at:?}: nothing more asked of the node");
            if let Some((wrote_b, relay_b)) = held {
                let wrote = wrote_b.load(SeqCst);
                let total = tokio::time::timeout(Duration::from_secs(5), relay_b).await.expect("the held dial's socket is closed").unwrap();
                assert_eq!(total, wrote, "nothing written by the held dial after close() returned");
                assert_eq!(*b.seen.lock().unwrap(), vec![chia_protocol::ProtocolMessageTypes::Handshake], "nothing sent after the handshake");
            }
            let state = lane.state.lock().await;
            assert!(state.conns.is_empty(), "{at:?}: nothing taken in");
        }
    }

    /// A reader of the lane's stops at the close by itself, whoever holds
    /// its connection (#372 review, round 4): close() waits for every reader
    /// the lane started, so a connection held outside the pool, with no
    /// close of the lane's under way for it, can neither hold close() up for
    /// good nor outlive it. Here the lane dialled a node, and the connection
    /// left the pool with no close (taken out by the test, as any way the
    /// lane might drop one), held by the test and by a request waiting for an
    /// answer the node never gives. close() returns within the bound, and
    /// once it does (read in the task that called it) the reader is gone and
    /// the lane counts none; the connection reads closed, the request is
    /// told so, and the socket goes once the last handle on it does.
    #[tokio::test]
    async fn a_reader_of_the_lane_held_outside_the_pool_stops_at_close() {
        let (asked_tx, mut asked_rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let base = node(vec![], (1, None), vec![]);
        let silent: Handler = Arc::new(move |m: &Message| {
            if m.msg_type == chia_protocol::ProtocolMessageTypes::RequestPeers {
                let _ = asked_tx.send(());
                return vec![];
            }
            base(m)
        });
        let p = spawn("mocknet", NodeType::FullNode, genesis(), Some(peak_at(100)), silent).await;
        let (via_p, relay_p) = relay_to(p.addr).await;
        let lane = lane(vec![(via_p, Source::Introducer)], vec![], false, None);
        assert!(lane.dial().await);
        let conn = {
            let mut state = lane.state.lock().await;
            assert_eq!(state.conns.len(), 1, "one peer pooled");
            state.conns.remove(0)
        };
        let done = conn.reader_done_for_test();
        let asking = {
            let conn = conn.clone();
            tokio::spawn(async move { conn.request::<RespondPeers, _>(RequestPeers::new()).await })
        };
        let out = tokio::time::timeout(Duration::from_secs(5), asked_rx.recv()).await;
        assert!(out.is_ok(), "the node reads the request, and answers nothing");
        assert_eq!(lane.readers.running(), 1, "the lane counts the reader it started");
        let closing = {
            let lane = lane.clone();
            tokio::spawn(async move {
                lane.close().await;
                (done.has_changed().is_err(), lane.readers.running())
            })
        };
        let (gone, counted) = tokio::time::timeout(Duration::from_secs(5), closing).await.expect("close() returns").unwrap();
        assert!(gone, "the reader of the connection held outside the pool is gone once close() returns");
        assert_eq!(counted, 0, "and the lane counts none");
        assert!(!conn.alive(), "the connection reads closed");
        let err = tokio::time::timeout(Duration::from_secs(5), asking).await.expect("the request ends").unwrap().unwrap_err().to_string();
        assert!(err.contains("closed while waiting"), "the waiting request is told: {err}");
        drop(conn);
        tokio::time::timeout(Duration::from_secs(5), relay_p).await.expect("the socket goes with the last handle on it").unwrap();
    }

    /// Where a round of [`the_close_promises_hold_with_workers_in_parallel`]
    /// closes the lane, by the round's number.
    #[derive(Clone, Copy, Debug)]
    enum CloseAt {
        /// At once, the work just spawned.
        Spawned,
        /// After a few yields of the test's own task.
        Yielded,
        /// After a sleep of a few milliseconds.
        Slept,
        /// Once a dial has an outcome.
        Dialled,
        /// Once a presence read has been answered.
        Answered,
    }

    impl CloseAt {
        fn of(round: usize) -> Self {
            [Self::Spawned, Self::Yielded, Self::Slept, Self::Dialled, Self::Answered][round % 5]
        }
    }

    /// The close() promises hold with workers in parallel (#372 review). The
    /// regressions above run on the test's single-threaded runtime, each
    /// holding one order of steps still; this runs on four workers, so the
    /// lane's tasks run at once and their order is the scheduler's. Each of
    /// twenty rounds builds a lane that knows two full nodes, spawns every
    /// operation at both trust levels, a presence read, a refill, a dial
    /// batch whose one dial a node holds at the Chia handshake and a
    /// carrier's stand-in, and closes the lane at a point the round chooses
    /// ([`CloseAt`]). Just before close(), the test takes hold of every
    /// connection a dial has reached, as a request holds one, and takes one
    /// out of the pool, if there is one, with no close of the lane's under
    /// way for it; in odd rounds it drops the dial batch where it stands, its
    /// dial's reader aborted with it. Once close() returns, within its bound
    /// (read in the task that called it): the lane counts no reader, so every
    /// reader its dials started is gone, its done watch closed before its
    /// count ([`Readers`]); every connection a dial reached that is still
    /// held, by the test or anyone, reads closed, its done watch closed; and
    /// the pool is empty. Then every task ends within its bound, no dial has
    /// an outcome after close() returned, and the count and the pool are
    /// still empty. A pass shows the promises held in the orders these rounds
    /// happened to run; it is not one of the deterministic regressions, which
    /// stay as they are. Each round is bounded, so a hang fails the test.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn the_close_promises_hold_with_workers_in_parallel() {
        let a = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(1, 90, None)], (1, None), Some(peak_at(100))).await;
        let mute = crate::chia_peer::mock::spawn_mute().await;
        for round in 0..20 {
            let at = CloseAt::of(round);
            let ended = tokio::time::timeout(Duration::from_secs(30), async {
                let lane = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
                let mut requests = spawn_every_op(&PeerLane::new(lane.clone(), Trust::Carrier));
                requests.extend(spawn_every_op(&PeerLane::new(lane.clone(), Trust::Agreed)));
                let (answered_tx, mut answered) = tokio::sync::mpsc::unbounded_channel::<()>();
                let mut work: Vec<(&'static str, tokio::task::JoinHandle<()>)> = Vec::new();
                let presence = PeerLane::new(lane.clone(), Trust::Carrier);
                work.push((
                    "presence read",
                    tokio::spawn(async move {
                        if presence.peak_height().await.is_ok() {
                            let _ = answered_tx.send(());
                        }
                    }),
                ));
                let refill = lane.clone();
                work.push(("refill", tokio::spawn(async move { refill.refill(Trust::Agreed).await })));
                let batch = {
                    let (lane, dials) = (lane.clone(), vec![Candidate::new(mute.addr, Source::Gossip)]);
                    tokio::spawn(async move { lane.dial_batch(dials, RETRY_AFTER).await })
                };
                let (stand_in, first) = (lane.clone(), a.addr);
                work.push((
                    "stand-in",
                    tokio::spawn(async move {
                        let _ = stand_in.stand_in(first).await;
                    }),
                ));
                match at {
                    CloseAt::Spawned => {}
                    CloseAt::Yielded => {
                        for _ in 0..=round % 7 {
                            tokio::task::yield_now().await;
                        }
                    }
                    CloseAt::Slept => tokio::time::sleep(Duration::from_millis(1 + (round % 4) as u64)).await,
                    CloseAt::Dialled => {
                        let mut dialled = lane.dialled.subscribe();
                        let _ = tokio::time::timeout(Duration::from_secs(5), dialled.wait_for(|d| !d.is_empty())).await;
                    }
                    CloseAt::Answered => {
                        let _ = tokio::time::timeout(Duration::from_secs(5), answered.recv()).await;
                    }
                }
                // Every connection a dial has reached so far, held by the test
                // across close() as a request holds one, and one taken out of
                // the pool with no close of the lane's under way for it (as any
                // way the lane might drop one): each reader stops all the same.
                let reached = |lane: &Lane| -> Vec<Arc<PeerConn>> {
                    lane.dialled.borrow().iter().filter_map(|(_, outcome)| outcome.as_ref().ok()?.upgrade()).collect()
                };
                let outside = reached(&lane);
                let taken = lane.state.lock().await.conns.pop();
                // In odd rounds the dial batch is dropped where it stands (its
                // caller gave up on it), its dial's reader aborted with it.
                let dropped = round % 2 == 1;
                if dropped {
                    batch.abort();
                }
                let closed = tokio::time::timeout(Duration::from_secs(10), lane.close()).await;
                let counted = lane.readers.running();
                let dials = lane.dialled.borrow().len();
                let held: Vec<Arc<PeerConn>> = outside.into_iter().chain(taken).chain(reached(&lane)).collect();
                assert!(closed.is_ok(), "round {round} ({at:?}): close() returns within its bound");
                assert_eq!(counted, 0, "round {round} ({at:?}): the lane counts no reader once close() returns");
                for conn in &held {
                    assert!(!conn.alive(), "round {round} ({at:?}): {} reads closed once close() returns", conn.addr());
                    assert!(
                        conn.reader_done_for_test().has_changed().is_err(),
                        "round {round} ({at:?}): the reader of {} is gone once close() returns",
                        conn.addr()
                    );
                }
                drop(held);
                assert!(lane.state.lock().await.conns.is_empty(), "round {round} ({at:?}): the pool is empty once close() returns");
                for (what, task) in requests {
                    tokio::time::timeout(Duration::from_secs(10), task).await.unwrap_or_else(|_| panic!("round {round} ({at:?}): {what} ends")).unwrap();
                }
                for (what, task) in work {
                    tokio::time::timeout(Duration::from_secs(10), task).await.unwrap_or_else(|_| panic!("round {round} ({at:?}): the {what} ends")).unwrap();
                }
                match tokio::time::timeout(Duration::from_secs(10), batch).await {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) => assert!(dropped && e.is_cancelled(), "round {round} ({at:?}): the dial batch: {e}"),
                    Err(_) => panic!("round {round} ({at:?}): the dial batch ends"),
                }
                assert_eq!(lane.dialled.borrow().len(), dials, "round {round} ({at:?}): no dial has an outcome after close() returned");
                assert_eq!(lane.readers.running(), 0, "round {round} ({at:?}): still no reader once every task has ended");
                assert_eq!(lane.live_count().await, 0, "round {round} ({at:?}): the pool is still empty");
            })
            .await;
            assert!(ended.is_ok(), "round {round} ({at:?}) ends within its bound");
        }
    }

    /// A spend of `conditions` at the puzzle `1`, which returns its solution:
    /// the conditions as built in `a`.
    fn spend_of(build: impl FnOnce(&mut Allocator) -> Vec<clvmr::NodePtr>) -> PuzzleAndSolution {
        let mut a = Allocator::new();
        let conditions = build(&mut a);
        let list = conditions.to_clvm(&mut a).unwrap();
        PuzzleAndSolution { puzzle_reveal: Program::from(vec![1u8]), solution: Program::from(clvmr::serde::node_to_bytes(&a, list).unwrap()) }
    }

    /// The hint a coin is filed under is the one consensus reads, which the
    /// full node's hint store is filled from: the first element of the
    /// CREATE_COIN's memos when it is an atom of 32 bytes or fewer, whatever
    /// follows it, in the list or after the memos argument (a block may
    /// carry either); none when that element is a pair or a longer atom, or
    /// there are no memos. A condition whose opcode is no CREATE_COIN to
    /// consensus (51 written with a redundant leading zero) makes nothing,
    /// and other conditions are passed over.
    #[test]
    fn a_spends_outputs_are_filed_under_the_first_memo_atom_consensus_reads_whatever_follows_it() {
        use clvm_traits::clvm_list;
        let ph = Bytes32::new([3u8; 32]);
        let h = Bytes32::new([4u8; 32]);
        let spend = spend_of(|a| {
            vec![
                clvm_list!(51, ph, 1u64, clvm_list!(h, Bytes::new(vec![7u8]))).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 2u64, clvm_list!(h, clvm_list!(1))).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 3u64, (h, 5)).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 4u64, clvm_list!(h), 9).to_clvm(a).unwrap(),
                clvm_list!(Bytes::new(vec![0, 51]), ph, 5u64, clvm_list!(h)).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 6u64, clvm_list!(clvm_list!(h))).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 7u64, clvm_list!(Bytes::new(vec![4u8; 33]))).to_clvm(a).unwrap(),
                clvm_list!(51, ph, 8u64).to_clvm(a).unwrap(),
                clvm_list!(73, 100u64).to_clvm(a).unwrap(),
            ]
        });
        let made = hints_made(&spend, 1, &chia_sdk_types::TESTNET11_CONSTANTS).unwrap();
        let hinted = Bytes::new(h.to_vec());
        let none = Bytes::new(vec![]);
        let want: HashMap<(Bytes32, u64), Bytes> = [
            ((ph, 1), hinted.clone()),
            ((ph, 2), hinted.clone()),
            ((ph, 3), hinted.clone()),
            ((ph, 4), hinted),
            ((ph, 6), none.clone()),
            ((ph, 7), none.clone()),
            ((ph, 8), none),
        ]
        .into_iter()
        .collect();
        assert_eq!(made, want);

        let twice = spend_of(|a| vec![clvm_list!(51, ph, 1u64).to_clvm(a).unwrap(), clvm_list!(51, ph, 1u64, clvm_list!(h)).to_clvm(a).unwrap()]);
        assert!(hints_made(&twice, 1, &chia_sdk_types::TESTNET11_CONSTANTS).is_err(), "a spend that makes one coin twice is none a block carries");
        let no_list = PuzzleAndSolution { puzzle_reveal: Program::from(vec![1u8]), solution: Program::from(vec![5u8]) };
        assert!(hints_made(&no_list, 1, &chia_sdk_types::TESTNET11_CONSTANTS).is_err(), "conditions that are no list");
    }

    /// `(a (i (op (q . 1)) (q . (q . ((51 ph 1 (other))))) (q . (q . ((51 ph 1 (filed)))))) 1)`
    /// for `op` 62 (keccak256) or 63 (sha256tree), as the fidelity script
    /// builds it with chia's `Program.to`: the coin of puzzle hash `[3; 32]`
    /// and amount 1 made under the memo `[5; 32]` when `op` returns an atom,
    /// under `[4; 32]` when it returns nil. Solved by nil.
    fn branching_on(op: u8) -> PuzzleAndSolution {
        let then = format!("ffff33ffa0{}ff01ffffa0{}808080", "03".repeat(32), "05".repeat(32));
        let otherwise = format!("ffff33ffa0{}ff01ffffa0{}808080", "03".repeat(32), "04".repeat(32));
        let puzzle = format!("ff02ffff03ffff{op:02x}ffff010180ffff01ff01{then}ffff01ff01{otherwise}80ff0180");
        PuzzleAndSolution { puzzle_reveal: Program::from(hex::decode(puzzle).unwrap()), solution: Program::from(vec![0x80u8]) }
    }

    /// The first memo of the coin `spend` makes at puzzle hash `[3; 32]` and
    /// amount 1, run under `ChiaDialect::new(flags)`.
    fn filed_by(spend: &PuzzleAndSolution, flags: clvmr::chia_dialect::ClvmFlags) -> Bytes32 {
        let mut a = Allocator::new();
        let puzzle = spend.puzzle_reveal.to_clvm(&mut a).unwrap();
        let solution = spend.solution.to_clvm(&mut a).unwrap();
        let Reduction(_, conditions) = run_program(&mut a, &ChiaDialect::new(flags), puzzle, solution, u64::MAX / 2).unwrap();
        let bytes = clvmr::serde::node_to_bytes(&a, conditions).unwrap();
        memo_of(&bytes)
    }

    /// The memo of `((51 ph 1 (memo)))` serialized: the 32 bytes before its
    /// three closing nils.
    fn memo_of(bytes: &[u8]) -> Bytes32 {
        assert_eq!(&bytes[bytes.len() - 3..], &[0x80u8; 3]);
        Bytes32::new(bytes[bytes.len() - 35..bytes.len() - 3].try_into().unwrap())
    }

    /// The keccak256 operator (62) outside the softfork guard is an unknown
    /// operator until hard fork 2 enables it there, for which the library's
    /// own constants hold no height, returning nil: a spend branching
    /// on `(keccak256 (q . 1))` takes the nil branch in a block, and the full
    /// node files its output under that branch's memo, `[4; 32]`
    /// (chia_rs 0.48's `run_block_generator2` and `additions_and_removals`
    /// at heights 3,000,000 and 9,000,000; the reviewer's fidelity script
    /// `keccak.py`). The lane reads the same, on either network. A wallet's
    /// run (`chia_sdk_types::run_puzzle`, keccak256 enabled outside the
    /// guard) takes the other branch, `[5; 32]`: what the lane read before.
    #[test]
    fn a_spend_branching_on_keccak256_outside_the_guard_files_its_output_where_a_block_run_does() {
        let spend = branching_on(62);
        let (filed, other) = (Bytes32::new([4u8; 32]), Bytes32::new([5u8; 32]));
        for consensus in [&chia_sdk_types::TESTNET11_CONSTANTS, &chia_sdk_types::MAINNET_CONSTANTS] {
            for height in [1, 3_000_000, 9_000_000] {
                let made = hints_made(&spend, height, consensus).unwrap();
                assert_eq!(made.get(&(Bytes32::new([3u8; 32]), 1)).map(|h| h.to_vec()), Some(filed.to_vec()), "height {height}");
            }
        }
        let mut a = Allocator::new();
        let (puzzle, solution) = (spend.puzzle_reveal.to_clvm(&mut a).unwrap(), spend.solution.to_clvm(&mut a).unwrap());
        let wallet = chia_sdk_types::run_puzzle(&mut a, puzzle, solution).unwrap();
        let wallet = clvmr::serde::node_to_bytes(&a, wallet).unwrap();
        assert_eq!(memo_of(&wallet), other, "a wallet's run takes the other branch");
        assert_eq!(filed_by(&spend, clvmr::chia_dialect::ClvmFlags::ENABLE_KECCAK_OPS_OUTSIDE_GUARD), other);
    }

    /// The same for the sha256tree operator (63) outside the guard, which
    /// no fork enables yet, hard fork 2 included: the nil branch, `[4; 32]`,
    /// as a block runs it (the same chia_rs 0.48 runs); with the operator
    /// enabled, the other.
    #[test]
    fn a_spend_branching_on_sha256tree_outside_the_guard_files_its_output_where_a_block_run_does() {
        let spend = branching_on(63);
        let (filed, other) = (Bytes32::new([4u8; 32]), Bytes32::new([5u8; 32]));
        for consensus in [&chia_sdk_types::TESTNET11_CONSTANTS, &chia_sdk_types::MAINNET_CONSTANTS] {
            for height in [1, 3_000_000, 9_000_000] {
                let made = hints_made(&spend, height, consensus).unwrap();
                assert_eq!(made.get(&(Bytes32::new([3u8; 32]), 1)).map(|h| h.to_vec()), Some(filed.to_vec()), "height {height}");
            }
        }
        assert_eq!(filed_by(&spend, clvmr::chia_dialect::ClvmFlags::empty()), filed);
        assert_eq!(filed_by(&spend, clvmr::chia_dialect::ClvmFlags::ENABLE_SHA256_TREE), other, "with the operator enabled, the other branch");
    }

    /// testnet11's second hard fork, by the game's own constants. Which rules
    /// ran a spend in the fork's first blocks nobody can tell from the
    /// block's height, so there it is run by both: one that branches on
    /// keccak256 tells nothing, one that only one side's rules run went by
    /// those, and one that makes the same by both is read as anywhere else.
    /// Below the fork and well above it each goes by the one side's rules.
    #[test]
    fn a_spend_in_a_forks_first_blocks_counts_only_as_both_sides_or_the_one_that_runs_it_make_it() {
        let net = crate::chia_network::ChiaNet::Testnet11;
        let consensus = net.constants();
        let fork = net.hard_fork2().unwrap();
        let clear = fork + consensus.max_sub_slot_blocks;
        // The memo each files the coin of puzzle hash [3; 32] and amount 1 under.
        let filed = |spend: &PuzzleAndSolution, height: u32| -> anyhow::Result<Vec<u8>> {
            Ok(hints_made(spend, height, consensus)?.get(&(Bytes32::new([3u8; 32]), 1)).expect("the coin").to_vec())
        };
        let (old, new) = (vec![4u8; 32], vec![5u8; 32]);

        let branching = branching_on(62);
        assert_eq!(filed(&branching, fork - 1).unwrap(), old, "below the fork keccak256 is nil");
        assert_eq!(filed(&branching, clear).unwrap(), new, "well above it, a hash");
        for height in [fork, fork + 1, clear - 1] {
            let err = filed(&branching, height).unwrap_err();
            assert!(err.to_string().contains("so near a fork"), "{height}: {err}");
        }

        // The same with one branch raising, `(x)`, in place of making a coin.
        let made = |memo: &str| format!("ffff01ff01ffff33ffa0{}ff01ffffa0{}808080", "03".repeat(32), memo.repeat(32));
        let raising = "ffff01ff0880".to_string();
        let one_sided = |then: String, otherwise: String| PuzzleAndSolution {
            puzzle_reveal: Program::from(hex::decode(format!("ff02ffff03ffff3effff010180{then}{otherwise}80ff0180")).unwrap()),
            solution: Program::from(vec![0x80u8]),
        };
        let only_after = one_sided(made("05"), raising.clone());
        let only_before = one_sided(raising, made("04"));
        assert!(filed(&only_after, fork - 1).is_err(), "no block below the fork carries it");
        assert!(filed(&only_before, clear).is_err(), "nor one well above it this one");
        for height in [fork, fork + 1, clear - 1] {
            assert_eq!(filed(&only_after, height).unwrap(), new, "{height}: it ran, so by the new rules");
            assert_eq!(filed(&only_before, height).unwrap(), old, "{height}: it ran, so by the old ones");
        }

        // No fork gives sha256tree a meaning outside the guard yet.
        let same = branching_on(63);
        for height in [fork - 1, fork, clear - 1, clear] {
            assert_eq!(filed(&same, height).unwrap(), old, "{height}: both sides make the same");
        }
    }

    /// One settling takes every coin at the hint's own puzzle hash and the
    /// coins of the first [`MAX_DISPUTED_PARENTS`] spends in (parent,
    /// height) order, whatever order the pages gave them in, a spend being a
    /// parent at one height, and never more than [`MAX_DISPUTED_COINS`]
    /// coins, even of one spend.
    #[test]
    fn a_settling_takes_the_coins_at_the_hint_and_those_of_the_first_spends_up_to_the_coin_limit() {
        let (hint, other) = (Bytes32::new([0xee; 32]), Bytes32::new([0xdd; 32]));
        let one_sided = |parent: u8, height: u32, puzzle_hash: Bytes32, amount: u64| Disputed {
            record: CoinRecord {
                coin: Coin::new(Bytes32::new([parent; 32]), puzzle_hash, amount),
                confirmed_block_index: height,
                spent: false,
                spent_block_index: 0,
            },
            listed_by: vec![0],
            missing_from: vec![1],
        };
        let mut coins: Vec<Disputed> = (0..20u8).rev().map(|p| one_sided(p, 5, other, 1)).collect();
        coins.push(one_sided(3, 6, other, 1));
        coins.push(one_sided(3, 5, other, 2));
        coins.push(one_sided(200, 5, hint, 1));
        coins.push(one_sided(201, 9, hint, 2));
        let (taken, spends) = to_settle(coins, hint);
        let mut want: Vec<(Bytes32, u32)> = (0..15u8).map(|p| (Bytes32::new([p; 32]), 5)).collect();
        want.push((Bytes32::new([3; 32]), 6));
        want.sort_unstable();
        assert_eq!(spends, want, "the first sixteen spends, parent 3 at two heights two of them");
        assert_eq!(spends.len(), MAX_DISPUTED_PARENTS);
        assert_eq!(taken.len(), 19, "their seventeen coins and both coins at the hint");
        assert!(taken.iter().all(|d| d.record.coin.puzzle_hash == hint || want.contains(&(d.record.coin.parent_coin_info, d.record.confirmed_block_index))));
        let order: Vec<(Bytes32, u32, Bytes32)> = taken.iter().map(|d| (d.record.coin.parent_coin_info, d.record.confirmed_block_index, d.record.coin.coin_id())).collect();
        assert!(order.windows(2).all(|w| w[0] < w[1]), "in (parent, height, id) order");

        let many: Vec<Disputed> = (0..MAX_DISPUTED_COINS as u64 + 5).map(|n| one_sided(7, 8, other, n)).collect();
        let (taken, spends) = to_settle(many, hint);
        assert_eq!(spends, vec![(Bytes32::new([7; 32]), 8)]);
        assert_eq!(taken.len(), MAX_DISPUTED_COINS, "one spend's coins, cut at the coin limit");
        let at_hint: Vec<Disputed> = (0..MAX_DISPUTED_COINS as u64 + 5).map(|n| one_sided(9, 8, hint, n)).collect();
        let (taken, spends) = to_settle(at_hint, hint);
        assert!(spends.is_empty());
        assert_eq!(taken.len(), MAX_DISPUTED_COINS, "coins at the hint, cut at the coin limit too");
    }

    /// The answers to one more request of a settling are judged as a
    /// verdict's are: every peer that does not answer has its connection
    /// dropped, not only the first; a refusal beside an answer is a split
    /// verdict, with nobody dropped here (the caller lets them go); a
    /// refusal beside a silence is no verdict, the silent peer dropped; and
    /// every peer refusing is no verdict, each public peer dropped (both,
    /// here; never a pin, as the mock chain's
    /// `every_node_refusing_the_lookup_by_id_drops_the_public_peer_and_never_the_pin`
    /// shows).
    #[tokio::test]
    async fn a_settlings_answers_drop_every_silent_peer_and_split_on_a_refusal_beside_an_answer() {
        let a = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let b = full_node(vec![state(4, 50, None)], (1, None), Some(peak_at(100))).await;
        let silent = || Err::<u8, _>(unanswered("timed out".to_string()));
        let refused = || Err::<u8, _>(ChainError::Refused("rejected".to_string()));
        let pooled = |lane: Arc<Lane>| async move {
            PeerLane::new(lane.clone(), Trust::Agreed).coin_records_by_names(vec![coin(4).coin_id()], true, None).await.unwrap();
            let peers = lane.live_conns().await;
            assert_eq!(peers.len(), 2);
            peers
        };

        let one = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let peers = pooled(one.clone()).await;
        assert!(matches!(answered(&one, &peers, "x", vec![Ok(1), Ok(2)]).await, Ok(Some(v)) if v == vec![1, 2]));
        assert!(matches!(answered(&one, &peers, "x", vec![Ok(1), refused()]).await, Ok(None)), "a split verdict");
        assert_eq!(one.live_count().await, 2, "nobody dropped for it here");
        assert!(matches!(answered(&one, &peers, "x", vec![refused(), silent()]).await, Err(ChainError::Unanswered(_))));
        assert_eq!(one.live_conns().await.iter().map(|p| p.addr()).collect::<Vec<_>>(), vec![peers[0].addr()], "the silent peer is dropped");

        let two = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let peers = pooled(two.clone()).await;
        assert!(matches!(answered(&two, &peers, "x", vec![silent(), silent()]).await, Err(ChainError::Unanswered(_))));
        assert_eq!(two.live_count().await, 0, "both silent peers are dropped");

        let three = lane(vec![(a.addr, Source::Introducer), (b.addr, Source::Gossip)], vec![], false, None);
        let peers = pooled(three.clone()).await;
        assert!(matches!(answered(&three, &peers, "x", vec![refused(), refused()]).await, Err(ChainError::Unanswered(_))));
        assert_eq!(three.live_count().await, 0, "both refusing public peers are dropped");
    }
}
