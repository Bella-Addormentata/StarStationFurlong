//! The chain-access seam (#231 P7 / TODO #13 — S‑0).
//!
//! Every chain read and every push the node makes goes through [`ChainAccess`]:
//! the presence reader and the beat watcher (`chia_resolve`, `chia_watch`), the
//! publisher and its wallet lease (`chia_publish`), the faucet dish
//! (`chia_faucet`) and the craps fairness records (`chia_craps_fair`). The one
//! place the node chooses HOW it reaches the chain is [`connect`] (money
//! paths) and [`connect_carrier`] (the presence lane).
//!
//! Since S‑0 step 2 the only implementation is the PEER LANE
//! ([`crate::chia_peer_lane::PeerLane`]): Chia full-node peers over the
//! light-wallet protocol, as plan §6 and §14 ratified (#231 D1). The testnet11
//! HTTPS gateway that step 1 put behind this trait is gone with it, and
//! `chia-sdk-coinset` has left `Cargo.toml` (Dorkmo, 2026‑10‑12: removed
//! outright, no fallback); nothing the shipped node runs can name coinset.org.
//!
//! The trait speaks the node's vocabulary, not a transport's:
//!   - a LISTING ([`CoinListing`]) is the records found plus whether the source
//!     cut it short and the cursor to continue it with — the two facts every
//!     caller already pages on; a listing cut short with no cursor stays
//!     visible as such (the wallet lease and the wallet read it as incomplete);
//!   - a failure is either [`ChainError::Unanswered`] (no authoritative answer:
//!     a transport failure, or peers that do not agree — the request may or
//!     may not have reached the chain, so a push may be live) or
//!     [`ChainError::Refused`] (the source answered and said no, with its
//!     reason, so a refused push spent nothing). `push_parked` keeps its two
//!     outcomes apart on exactly that distinction (#245 review, round 14).
//!
//! Two shapes changed with the peer lane, because the wallet protocol has them
//! differently: a spend comes back as its puzzle reveal and solution
//! ([`PuzzleAndSolution`]; the callers never read the coin), and the mempool
//! question is asked by handing the spend bundle over again
//! ([`ChainAccess::spend_live`]; plan §14 (6): there is no mempool query).

use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock};

use chia_protocol::{Bytes32, Coin, Program, SpendBundle};

use crate::chia_peer::Network;
use crate::chia_peer_lane::{Lane, PeerLane, Trust};

/// One coin as the chain lists it: the coin, the height of the block that
/// confirmed it, and whether (and at which height) it was spent.
/// `spent_block_index` is 0 while the coin is unspent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoinRecord {
    pub coin: Coin,
    pub confirmed_block_index: u32,
    pub spent: bool,
    pub spent_block_index: u32,
}

/// One page of a coin listing. `truncated` says the source cut the listing
/// short; `next_cursor` is where it continues, when the source offers one. A
/// listing both cut short and without a cursor is incomplete with no way to go
/// on — each caller decides what that means for it (the wallet lease keeps its
/// coins parked, the wallet reports the listing partial, the resolver treats
/// the listing as ended and re-reads next beat). `judged_at` is the chain height
/// the records are the coins' states as of (in the peer lane, the lowest
/// knowledge height among the answering peers); `None` from a source that
/// cannot date its answers. The wallet lease frees a coin a complete listing
/// leaves out only when that height reaches the one the coin was seen
/// confirmed at: a pair of peers still syncing, standing below it, knows
/// nothing of the coin and says nothing about its spend.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CoinListing {
    pub records: Vec<CoinRecord>,
    pub truncated: bool,
    pub next_cursor: Option<String>,
    pub judged_at: Option<u32>,
}

/// The records gathered across a listing's pages. The chain pages by a coin's
/// LATEST change, not by its creation: a coin listed unspent on an early page
/// comes again, spent, on a later one when the chain moved on between the two
/// requests. Folding each page in by coin id keeps the later record, so a
/// caller that follows a cursor neither holds a coin the chain has since
/// spent nor sees one coin twice. Spent coins must be asked for, or the later
/// record never arrives.
#[derive(Debug, Default)]
pub struct PagedRecords {
    by_id: HashMap<Bytes32, CoinRecord>,
}

impl PagedRecords {
    /// Fold one page in: a coin listed before is replaced by its later record.
    pub fn fold(&mut self, page: Vec<CoinRecord>) {
        for record in page {
            self.by_id.insert(record.coin.coin_id(), record);
        }
    }

    /// Every coin once, in the order a single page has: by confirming height,
    /// then id.
    pub fn into_records(self) -> Vec<CoinRecord> {
        let mut records: Vec<CoinRecord> = self.by_id.into_values().collect();
        records.sort_by(|a, b| (a.confirmed_block_index, a.coin.coin_id()).cmp(&(b.confirmed_block_index, b.coin.coin_id())));
        records
    }
}

/// A spend as the chain serves it: the puzzle that was revealed and the
/// solution it ran with. Everything the node reads out of a spend (the
/// `create_coin` memos) comes from running these two.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PuzzleAndSolution {
    pub puzzle_reveal: Program,
    pub solution: Program,
}

/// Why a chain request failed.
#[derive(Debug)]
pub enum ChainError {
    /// No authoritative answer: a transport failure (a timeout above all), or
    /// peers that did not agree. The request may have reached the chain all
    /// the same — a push may be live in the mempool.
    Unanswered(anyhow::Error),
    /// The source answered and refused, with its reason. It holds nothing of
    /// the request: a refused push spent nothing.
    Refused(String),
}

impl std::fmt::Display for ChainError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unanswered(e) => write!(f, "unanswered ({e:#})"),
            Self::Refused(why) => write!(f, "refused ({why})"),
        }
    }
}

impl std::error::Error for ChainError {}

/// What the node asks of the chain. Nine operations, one per thing a call
/// site does. The write-side operations (`coin_records_by_names`,
/// `transaction_block`, `block_time`, `spend_live`, `push_tx`) have callers
/// only in a `chia-publish` build; the trait keeps one shape in both builds so an
/// implementation is written once.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub trait ChainAccess: Send + Sync {
    /// Coins whose creating spend carried `hint` as a memo, confirmed at
    /// `start_height` or later (every height when `None`), spent ones included
    /// when `include_spent`, continuing an earlier listing at `cursor`.
    fn coin_records_by_hint(
        &self,
        hint: Bytes32,
        start_height: Option<u32>,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send;

    /// Coins at `puzzle_hash` that hold `min_amount` mojos or more (0 lists
    /// every coin), spent ones included when `include_spent`, continuing an
    /// earlier listing at `cursor`. The source leaves the smaller coins out
    /// before it counts a page. Anybody can pay coins to an address, so a
    /// caller that has no use for a coin under some size names that size
    /// here, and coins it could never use do not fill the pages its listing
    /// follows (`chia_faucet::dish_unspent`).
    fn coin_records_by_puzzle_hash(
        &self,
        puzzle_hash: Bytes32,
        min_amount: u64,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send;

    /// The coins named by id, spent ones included when `include_spent`,
    /// continuing an earlier listing at `cursor`.
    fn coin_records_by_names(
        &self,
        names: Vec<Bytes32>,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send;

    /// The spend of `coin_id` in the block at `height`: its puzzle reveal and
    /// solution. `None` when the source has no such spend (an unknown coin, or
    /// one unspent at that height).
    fn puzzle_and_solution(
        &self,
        coin_id: Bytes32,
        height: u32,
    ) -> impl Future<Output = Result<Option<PuzzleAndSolution>, ChainError>> + Send;

    /// The height of the chain's current peak.
    fn peak_height(&self) -> impl Future<Output = Result<u32, ChainError>> + Send;

    /// The first transaction block from height `from` to height `to`, by the
    /// headers there; `None` when no block of them is one. Only a transaction
    /// block carries spends, and a height a spend must land before is
    /// compared with the last of them below the block it would land in,
    /// never with the peak.
    fn transaction_block(&self, from: u32, to: u32) -> impl Future<Output = Result<Option<u32>, ChainError>> + Send;

    /// The time in the block at `height`, unix seconds; `None` for a block
    /// that is no transaction block, which carries none.
    fn block_time(&self, height: u32) -> impl Future<Output = Result<Option<u64>, ChainError>> + Send;

    /// Whether a spend pushed earlier is still live: `bundle` is handed to the
    /// mempool again (the wallet protocol has no mempool query; plan §14 (6)).
    /// `Ok(true)`: the mempool holds it, or took it back; `Ok(false)`: the
    /// mempool refuses it now, so the spend is dead — its inputs went to
    /// another spend, or the bundle no longer passes — and will never land.
    fn spend_live(&self, bundle: SpendBundle) -> impl Future<Output = Result<bool, ChainError>> + Send;

    /// Hand `bundle` to the mempool. `Ok` means accepted; [`ChainError::Refused`]
    /// means the source said no and nothing was spent; [`ChainError::Unanswered`]
    /// means the outcome is unknown and the bundle may be live.
    fn push_tx(&self, bundle: SpendBundle) -> impl Future<Output = Result<(), ChainError>> + Send;
}

/// The chain the node reads and writes through: the peer lane.
pub type Chain = PeerLane;

/// The process's one lane: its pins and mode come from the environment
/// (`SSF_CHIA_PEERS`, `SSF_CHIA_PIN_ONLY`), its known-good peers from
/// `chia_peers.json`. Connections open on the first request and are shared by
/// every handle. It binds what [`lane_binding`] names for the node's network.
/// ⛓️ While Chia is off on this computer (`SSF_NO_CHIA_LANE`, or the Chia
/// switch in the SpacePhone's Network settings, chia_strict.rs) it is built
/// closed ([`lane_for`]): no pins, no store, every request refused. Whether
/// Chia is off is asked when the lane is first touched (the startup line);
/// an in-game off made later closes it ([`close_lane`]).
static LANE: LazyLock<Arc<Lane>> = LazyLock::new(|| Arc::new(lane_for(crate::chia_network::net(), crate::chia_strict::off_source())));

/// The process's lane on `net`: closed while `off` names what holds Chia
/// off, which reads nothing from the environment and names no peer store;
/// otherwise from the environment, with the network's store, as before.
fn lane_for(net: crate::chia_network::ChiaNet, off: Option<crate::chia_strict::OffSource>) -> Lane {
    let (peers, store) = lane_binding(net);
    match off {
        Some(source) => Lane::closed(peers, crate::chia_strict::source_words(source)),
        None => Lane::from_env(peers, store),
    }
}

/// ⛓️ Close the process's lane, for Chia turned off in the SpacePhone's
/// Network settings (chia_strict.rs, the `/api/chia/lane` route): once this
/// returns, every connection the lane dialled is closed and every request
/// after is refused ([`Lane::close`]). The in-game off holds Chia off before
/// it calls this, so a lane first touched here is built closed.
pub async fn close_lane() {
    LANE.close().await
}

/// The peer network a lane on `net` binds and where its peer store lives:
/// `chia_peers.json` at the data root on testnet11, where it always was, and
/// in `chia-mainnet/` on mainnet, so the two networks never share peers.
/// Pure, so a test can pin it for both.
fn lane_binding(net: crate::chia_network::ChiaNet) -> (Network, PathBuf) {
    (Network::of(net), net.path(crate::chia_peer_lane::STORE_FILE))
}

#[cfg(test)]
thread_local! {
    /// Tests only: how many chain clients this thread built ([`connect`],
    /// [`connect_carrier`], through [`money_on`] and [`carrier_on`]), so a
    /// test can show a path answered without one. Per thread, so tests
    /// running beside it do not count.
    pub(crate) static CLIENTS_BUILT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
fn count_client() {
    CLIENTS_BUILT.with(|n| n.set(n.get() + 1));
}

/// Chain access for MONEY paths (plan §14 (5)): two peers must agree, or the
/// pin decides in pin-only mode. The publisher's wallet and lease, the faucet
/// and the craps fairness lane construct this. No I/O happens here.
pub fn connect() -> Chain {
    money_on(LANE.clone())
}

/// Chain access for the PRESENCE lane (plan §14 (5)): the first reachable
/// peer. The resolver and the watcher construct this: their records are
/// signed and sealed, so the chain is only their carrier.
pub fn connect_carrier() -> Chain {
    carrier_on(LANE.clone())
}

/// The money handle on `lane`: [`connect`] on the process's lane.
fn money_on(lane: Arc<Lane>) -> Chain {
    #[cfg(test)]
    count_client();
    PeerLane::new(lane, Trust::Agreed)
}

/// The carrier handle on `lane`: [`connect_carrier`] on the process's lane.
fn carrier_on(lane: Arc<Lane>) -> Chain {
    #[cfg(test)]
    count_client();
    PeerLane::new(lane, Trust::Carrier)
}

/// One line for the startup log: which peers, which posture.
pub fn describe() -> String {
    LANE.describe()
}

/// The startup warnings for pins on another port than the network's
/// ([`crate::chia_peer_lane::pin_port_warnings`]).
pub fn pin_warnings() -> Vec<String> {
    LANE.pin_port_warnings()
}

/// Chains for tests: no socket is ever opened. [`testing::Unanswering`] answers
/// nothing (every request fails as [`ChainError::Unanswered`], what unreachable
/// peers produce). Tests run against this mock or the mock full node in
/// `chia_peer`, never a host.
#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    /// A chain that never answers: every request is [`ChainError::Unanswered`].
    pub(crate) struct Unanswering;

    fn silence() -> ChainError {
        ChainError::Unanswered(anyhow::anyhow!("nothing listens (test chain)"))
    }

    impl ChainAccess for Unanswering {
        fn coin_records_by_hint(
            &self,
            _hint: Bytes32,
            _start_height: Option<u32>,
            _include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn coin_records_by_puzzle_hash(
            &self,
            _puzzle_hash: Bytes32,
            _min_amount: u64,
            _include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn coin_records_by_names(
            &self,
            _names: Vec<Bytes32>,
            _include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn puzzle_and_solution(
            &self,
            _coin_id: Bytes32,
            _height: u32,
        ) -> impl Future<Output = Result<Option<PuzzleAndSolution>, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn peak_height(&self) -> impl Future<Output = Result<u32, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn transaction_block(&self, _from: u32, _to: u32) -> impl Future<Output = Result<Option<u32>, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn block_time(&self, _height: u32) -> impl Future<Output = Result<Option<u64>, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn spend_live(&self, _bundle: SpendBundle) -> impl Future<Output = Result<bool, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn push_tx(&self, _bundle: SpendBundle) -> impl Future<Output = Result<(), ChainError>> + Send {
            async { Err(silence()) }
        }
    }

    /// A spend whose puzzle is `1` (it returns its solution) and whose
    /// solution is one CREATE_COIN (opcode 51) per output given, in order:
    /// its puzzle hash, its amount and its memos.
    pub(crate) fn spend_creating(outputs: &[(Bytes32, u64, Vec<chia_protocol::Bytes>)]) -> PuzzleAndSolution {
        use clvm_traits::ToClvm;
        // One CREATE_COIN as CLVM lays it out: (51 puzzle_hash amount memos).
        type CreateCoin = (u8, (Bytes32, (u64, (Vec<chia_protocol::Bytes>, ()))));
        let mut a = clvmr::Allocator::new();
        let conditions: Vec<CreateCoin> =
            outputs.iter().map(|(puzzle_hash, amount, memos)| (51u8, (*puzzle_hash, (*amount, (memos.clone(), ()))))).collect();
        let solution = conditions.to_clvm(&mut a).unwrap();
        let solution = Program::from(clvmr::serde::node_to_bytes(&a, solution).unwrap());
        PuzzleAndSolution { puzzle_reveal: Program::from(vec![1u8]), solution }
    }

    /// The spend of `coin`'s parent that makes `coin` with `[hint, memo]` as
    /// its memos, as every write's spend makes its coin ([`spend_creating`]).
    pub(crate) fn memo_spend(coin: &Coin, hint: Bytes32, memo: &[u8]) -> PuzzleAndSolution {
        let memos = vec![chia_protocol::Bytes::new(hint.to_vec()), chia_protocol::Bytes::new(memo.to_vec())];
        spend_creating(&[(coin.puzzle_hash, coin.amount, memos)])
    }

    /// A chain that answers listings from a script: the pages in order,
    /// whatever the key or cursor asked for, then nothing. It keeps whether
    /// each listing asked for spent coins, the coins each lookup by name
    /// asked for (`asked_names`, in the order asked), and how many bundles
    /// were handed to it (`sent`: a liveness question or a push, both
    /// unanswered, save a liveness question given its answer by
    /// [`Scripted::with_liveness`]). The peak is answered only when one was given
    /// ([`Scripted::with_peak`]), and a coin's spend only when it was scripted
    /// ([`Scripted::with_spend`], [`Scripted::with_no_spend`]), whatever the
    /// height asked; each coin and height a spend was asked for is kept
    /// (`asked_spends`), in order. A transaction block is found only among
    /// those given ([`Scripted::with_transaction_blocks`]), each range asked
    /// kept (`asked_headers`). Everything else is unanswered.
    pub(crate) struct Scripted {
        pages: std::sync::Mutex<std::collections::VecDeque<CoinListing>>,
        pub(crate) asked_spent: std::sync::Mutex<Vec<bool>>,
        /// The smallest amount each listing by puzzle hash asked for. The
        /// pages are the script's own whatever was asked: a test that wants
        /// the small coins left out scripts pages without them.
        pub(crate) asked_min: std::sync::Mutex<Vec<u64>>,
        pub(crate) asked_names: std::sync::Mutex<Vec<Vec<Bytes32>>>,
        pub(crate) sent: std::sync::atomic::AtomicUsize,
        peak: Option<u32>,
        live: Option<bool>,
        spends: HashMap<Bytes32, Option<PuzzleAndSolution>>,
        pub(crate) asked_spends: std::sync::Mutex<Vec<(Bytes32, u32)>>,
        transaction_blocks: Option<Vec<u32>>,
        pub(crate) asked_headers: std::sync::Mutex<Vec<(u32, u32)>>,
    }

    impl Scripted {
        pub(crate) fn new(pages: Vec<CoinListing>) -> Self {
            Self {
                pages: std::sync::Mutex::new(pages.into()),
                asked_spent: std::sync::Mutex::new(Vec::new()),
                asked_min: std::sync::Mutex::new(Vec::new()),
                asked_names: std::sync::Mutex::new(Vec::new()),
                sent: std::sync::atomic::AtomicUsize::new(0),
                peak: None,
                live: None,
                spends: HashMap::new(),
                asked_spends: std::sync::Mutex::new(Vec::new()),
                transaction_blocks: None,
                asked_headers: std::sync::Mutex::new(Vec::new()),
            }
        }

        /// The same chain, whose transaction blocks are the ones at
        /// `heights`, lowest first, and no others.
        pub(crate) fn with_transaction_blocks(self, heights: impl IntoIterator<Item = u32>) -> Self {
            Self { transaction_blocks: Some(heights.into_iter().collect()), ..self }
        }

        /// The same chain, answering `peak` as its peak height.
        pub(crate) fn with_peak(self, peak: u32) -> Self {
            Self { peak: Some(peak), ..self }
        }

        /// The same chain, answering every liveness question with `live`:
        /// the bundle is in a mempool again, or every peer refused it for
        /// good.
        pub(crate) fn with_liveness(self, live: bool) -> Self {
            Self { live: Some(live), ..self }
        }

        /// The same chain, answering `spend` as the spend of `coin`.
        pub(crate) fn with_spend(mut self, coin: Bytes32, spend: PuzzleAndSolution) -> Self {
            self.spends.insert(coin, Some(spend));
            self
        }

        /// The same chain, answering that `coin` has no spend (a full node's
        /// rejection: not spent in the block at that height).
        pub(crate) fn with_no_spend(mut self, coin: Bytes32) -> Self {
            self.spends.insert(coin, None);
            self
        }

        fn page(&self, include_spent: bool) -> Result<CoinListing, ChainError> {
            self.asked_spent.lock().unwrap().push(include_spent);
            self.pages.lock().unwrap().pop_front().ok_or_else(silence)
        }
    }

    impl ChainAccess for Scripted {
        fn coin_records_by_hint(
            &self,
            _hint: Bytes32,
            _start_height: Option<u32>,
            include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            let page = self.page(include_spent);
            async move { page }
        }

        fn coin_records_by_puzzle_hash(
            &self,
            _puzzle_hash: Bytes32,
            min_amount: u64,
            include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            self.asked_min.lock().unwrap().push(min_amount);
            let page = self.page(include_spent);
            async move { page }
        }

        fn coin_records_by_names(
            &self,
            names: Vec<Bytes32>,
            include_spent: bool,
            _cursor: Option<String>,
        ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
            self.asked_names.lock().unwrap().push(names);
            let page = self.page(include_spent);
            async move { page }
        }

        fn puzzle_and_solution(
            &self,
            coin_id: Bytes32,
            height: u32,
        ) -> impl Future<Output = Result<Option<PuzzleAndSolution>, ChainError>> + Send {
            self.asked_spends.lock().unwrap().push((coin_id, height));
            let spend = self.spends.get(&coin_id).cloned().ok_or_else(silence);
            async move { spend }
        }

        fn peak_height(&self) -> impl Future<Output = Result<u32, ChainError>> + Send {
            let peak = self.peak.ok_or_else(silence);
            async move { peak }
        }

        fn transaction_block(&self, from: u32, to: u32) -> impl Future<Output = Result<Option<u32>, ChainError>> + Send {
            self.asked_headers.lock().unwrap().push((from, to));
            let found = self.transaction_blocks.as_ref().map(|all| all.iter().copied().find(|h| (from..=to).contains(h))).ok_or_else(silence);
            async move { found }
        }

        fn block_time(&self, _height: u32) -> impl Future<Output = Result<Option<u64>, ChainError>> + Send {
            async { Err(silence()) }
        }

        fn spend_live(&self, _bundle: SpendBundle) -> impl Future<Output = Result<bool, ChainError>> + Send {
            self.sent.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let live = self.live.ok_or_else(silence);
            async move { live }
        }

        fn push_tx(&self, _bundle: SpendBundle) -> impl Future<Output = Result<(), ChainError>> + Send {
            self.sent.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            async { Err(silence()) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_coin_listed_again_on_a_later_page_keeps_its_later_record() {
        let coin = |seed: u8| Coin::new(Bytes32::new([seed; 32]), Bytes32::new([9u8; 32]), u64::from(seed));
        let rec = |c: Coin, height: u32, spent: Option<u32>| CoinRecord { coin: c, confirmed_block_index: height, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) };
        let mut gathered = PagedRecords::default();
        gathered.fold(vec![rec(coin(2), 85, None), rec(coin(1), 80, None)]);
        gathered.fold(vec![rec(coin(1), 80, Some(101)), rec(coin(3), 101, None)]);
        let records = gathered.into_records();
        assert_eq!(records.iter().map(|r| (r.coin.amount, r.spent)).collect::<Vec<_>>(), vec![(1, true), (2, false), (3, false)]);
    }

    #[test]
    fn the_two_failures_read_apart() {
        let unanswered = ChainError::Unanswered(anyhow::anyhow!("connection refused"));
        let refused = ChainError::Refused("fee too low".to_string());
        assert_eq!(unanswered.to_string(), "unanswered (connection refused)");
        assert_eq!(refused.to_string(), "refused (fee too low)");
    }

    #[tokio::test]
    async fn the_reader_takes_any_chain_and_treats_silence_as_a_miss() {
        // The call sites are generic over the seam: the resolver's two helpers
        // run against the test chain with no socket opened, and an unanswered
        // chain is a missed beat (`None`) or an error naming the silence.
        let chain = testing::Unanswering;
        assert_eq!(crate::chia_resolve::peak_height(&chain).await, None);
        let err = crate::chia_resolve::fetch_coin_spend(&chain, Bytes32::new([1u8; 32]), 7).await.unwrap_err();
        assert!(err.to_string().contains("unanswered"), "{err}");
    }

    /// Against a lane of its own, so no test reads `SSF_CHIA_PEERS` or
    /// `SSF_CHIA_PIN_ONLY` through the process's lane. The handles are the
    /// helpers [`connect`] and [`connect_carrier`] call.
    #[test]
    fn the_two_handles_carry_their_trust_without_opening_anything() {
        let lane = Arc::new(Lane::new(Network::testnet11(), vec![], false, None));
        let built = CLIENTS_BUILT.with(|n| n.get());
        assert_eq!(money_on(lane.clone()).trust(), Trust::Agreed);
        assert_eq!(carrier_on(lane.clone()).trust(), Trust::Carrier);
        assert_eq!(CLIENTS_BUILT.with(|n| n.get()), built + 2, "each handle is counted on its thread");
        assert!(lane.describe().contains("testnet11"));
    }

    /// The process's lane binds its network: on testnet11 the peer store
    /// stays where it always was, and on mainnet it lives in mainnet's own
    /// folder. Read from the pure binding, so nothing is read from the
    /// environment.
    #[test]
    fn the_process_lane_binds_its_network_and_that_networks_peer_store() {
        use crate::chia_network::ChiaNet;
        let (net, store) = lane_binding(ChiaNet::Testnet11);
        assert_eq!(net, Network::testnet11());
        assert_eq!(net.id, "testnet11");
        assert_eq!(store, std::path::Path::new("chia_peers.json"));
        let (net, store) = lane_binding(ChiaNet::Mainnet);
        assert_eq!(net, Network::mainnet());
        assert_eq!((net.id.as_str(), net.port), ("mainnet", 8444));
        assert_eq!(store, std::path::Path::new("chia-mainnet").join("chia_peers.json"));
        for chia_net in ChiaNet::ALL {
            let lane = Lane::new(lane_binding(chia_net).0, vec![], false, None);
            assert!(lane.describe().starts_with(chia_net.id()), "{}", lane.describe());
        }
    }

    /// ⛓️ While Chia is off (`SSF_NO_CHIA_LANE`, or the in-game switch) the
    /// process's lane is built closed on either network: no pin, no peer
    /// store, and its startup line says so and why (the lane's own tests
    /// show a closed lane refuses every request). The closed branch reads
    /// nothing from the environment.
    #[test]
    fn the_process_lane_is_built_closed_while_chia_is_off() {
        use crate::chia_network::ChiaNet;
        use crate::chia_strict::{source_words, OffSource};
        for chia_net in ChiaNet::ALL {
            for source in [OffSource::Env, OffSource::Setting] {
                let lane = lane_for(chia_net, Some(source));
                assert!(lane.is_closed(), "{chia_net:?}");
                assert_eq!(lane.store_path(), None, "no chia_peers.json on {chia_net:?}");
                assert_eq!(lane.pin_count(), 0, "SSF_CHIA_PEERS is not read");
                assert!(lane.pin_port_warnings().is_empty());
                let line = lane.describe();
                assert!(line.starts_with(&format!("off. Chia is off on this computer ({}): ", source_words(source))), "{line}");
            }
        }
    }
}
