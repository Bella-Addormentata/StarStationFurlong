//! Tests only: a small chain that really checks what it is sent, by Chia's
//! own rules (`validate_clvm_and_signature`), and keeps coins, blocks, a
//! clock and a mempool of its own. A trade that goes through here is one that
//! the test network takes, and a cheat that is refused here is refused there.

use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;
use std::time::Duration;

use chia_consensus::owned_conditions::OwnedSpendBundleConditions;
use chia_consensus::spendbundle_validation::{get_flags_for_height_and_constants, validate_clvm_and_signature};
use chia_protocol::{Bytes32, Coin, SpendBundle};

use crate::chia_chain::{ChainAccess, ChainError, CoinListing, CoinRecord, PuzzleAndSolution};
use crate::chia_network::ChiaNet;

const T11: ChiaNet = ChiaNet::Testnet11;

/// How long a block takes here, seconds.
pub(crate) const BLOCK_SECS: u64 = 50;

/// The block that everything begins with. The test network is past its forks
/// there.
const FIRST: u32 = 6_000_000;

/// What coins are asked for by.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum By {
    Address,
    Hint,
    Id,
}

#[derive(Default)]
struct State {
    height: u32,
    /// The time in the last block.
    time: u64,
    coins: HashMap<Bytes32, CoinRecord>,
    /// What each coin is filed under, by the first memo that it was made with.
    hints: HashMap<Bytes32, Bytes32>,
    spends: HashMap<Bytes32, PuzzleAndSolution>,
    mempool: Vec<SpendBundle>,
    /// What was in the blocks since the first one, and in which.
    settled: Vec<(u32, SpendBundle)>,
    /// Bundles that lost to one in the mempool. A full node keeps such a one
    /// and tries it again after the next block (its "conflict cache").
    queued: Vec<SpendBundle>,
    given: u32,
    /// How many questions about one spend were asked…
    asked: usize,
    /// …and how many for a list of coins.
    lists: usize,
    silent: bool,
    /// Nobody says whether a spend that was sent is still good.
    vague: bool,
    lost: bool,
    turned_away: Option<&'static str>,
    cut_short: Vec<By>,
    /// An address with more coins than nodes list.
    crowded: Option<Bytes32>,
    /// By how many blocks the nodes are behind that are asked for coins so.
    behind: HashMap<By, u32>,
    /// The coin whose spend no node wants to know.
    hidden: Option<Bytes32>,
    /// A block comes as soon as the next list of coins was given.
    block_comes: bool,
}

pub(crate) struct Ledger(Mutex<State>);

impl Ledger {
    /// An empty chain whose time is now.
    pub(crate) fn new() -> Self {
        Self(Mutex::new(State { height: FIRST, time: crate::chia_resolve::unix_now(), ..State::default() }))
    }

    pub(crate) fn height(&self) -> u32 {
        self.0.lock().unwrap().height
    }

    pub(crate) fn time(&self) -> u64 {
        self.0.lock().unwrap().time
    }

    /// How much of it went by since the first block.
    pub(crate) fn went_by(&self) -> Duration {
        Duration::from_secs(u64::from(self.height() - FIRST) * BLOCK_SECS)
    }

    /// A coin out of nowhere, as farming makes one.
    pub(crate) fn give(&self, to: Bytes32, amount: u64) -> Coin {
        let mut state = self.0.lock().unwrap();
        state.given += 1;
        let mut parent = [0xfa; 32];
        parent[..4].copy_from_slice(&state.given.to_be_bytes());
        let coin = Coin::new(Bytes32::new(parent), to, amount);
        let height = state.height;
        state.coins.insert(coin.coin_id(), CoinRecord { coin, confirmed_block_index: height, spent: false, spent_block_index: 0 });
        coin
    }

    /// A block with everything in the mempool that can still be in one, and
    /// `more` empty ones after it.
    pub(crate) fn farm(&self, more: u32) {
        let mut state = self.0.lock().unwrap();
        for bundle in std::mem::take(&mut state.mempool) {
            // (By the block before, as the chain does.)
            if let Ok(found) = state.judge(&bundle) {
                state.settle(&bundle, &found);
                let at = state.height + 1;
                state.settled.push((at, bundle));
            }
        }
        state.height += 1;
        state.time += BLOCK_SECS;
        for bundle in std::mem::take(&mut state.queued) {
            if state.judge(&bundle).is_ok() {
                state.mempool.push(bundle);
            }
        }
        state.height += more;
        state.time += u64::from(more) * BLOCK_SECS;
    }

    /// The latest `blocks` are undone, and a longer chain goes on from the one
    /// before them, by a block that nothing is in. What was in them waits
    /// again; `forgotten`, only whoever sent it still has it.
    pub(crate) fn undo(&self, blocks: u32, forgotten: bool) {
        let mut state = self.0.lock().unwrap();
        let State { height, time, coins, hints, spends, mempool, settled, .. } = &mut *state;
        let last = height.saturating_sub(blocks).max(FIRST);
        coins.retain(|_, r| r.confirmed_block_index <= last);
        for record in coins.values_mut().filter(|r| r.spent_block_index > last) {
            (record.spent, record.spent_block_index) = (false, 0);
        }
        spends.retain(|id, _| coins.get(id).is_some_and(|r| r.spent));
        hints.retain(|id, _| coins.contains_key(id));
        let undone = settled.split_off(settled.partition_point(|(at, _)| *at <= last));
        if !forgotten {
            mempool.splice(..0, undone.into_iter().map(|(_, bundle)| bundle));
        }
        *height += 1;
        *time += BLOCK_SECS;
    }

    /// Let `secs` go by.
    pub(crate) fn wait(&self, secs: u64) {
        self.farm(u32::try_from(secs.div_ceil(BLOCK_SECS)).unwrap().saturating_sub(1));
    }

    /// What `bundle` would come to at the next block, or the word that a full
    /// node refuses it with.
    pub(crate) fn judge(&self, bundle: &SpendBundle) -> Result<OwnedSpendBundleConditions, String> {
        self.0.lock().unwrap().judge(bundle)
    }

    pub(crate) fn waiting(&self) -> usize {
        self.0.lock().unwrap().mempool.len()
    }

    /// The bundles in the mempool, which everybody can read.
    pub(crate) fn mempool(&self) -> Vec<SpendBundle> {
        self.0.lock().unwrap().mempool.clone()
    }

    /// Take the bundles out of the mempool, as when nobody passes them on.
    pub(crate) fn drop_waiting(&self) -> Vec<SpendBundle> {
        std::mem::take(&mut self.0.lock().unwrap().mempool)
    }

    /// Put `bundle` at the head of the mempool whatever else is in there: it
    /// came to whoever farms the next block by another way, and earlier.
    pub(crate) fn jump_the_queue(&self, bundle: SpendBundle) {
        self.0.lock().unwrap().mempool.insert(0, bundle);
    }

    pub(crate) fn asked(&self) -> usize {
        self.0.lock().unwrap().asked
    }

    pub(crate) fn lists(&self) -> usize {
        self.0.lock().unwrap().lists
    }

    pub(crate) fn go_silent(&self, silent: bool) {
        self.0.lock().unwrap().silent = silent;
    }

    /// Say nothing to whoever asks if a spend can still land. What the chain
    /// has can be asked as ever.
    pub(crate) fn be_vague(&self, vague: bool) {
        self.0.lock().unwrap().vague = vague;
    }

    /// Take the next spend that is sent, and say nothing.
    pub(crate) fn lose_the_next_answer(&self) {
        self.0.lock().unwrap().lost = true;
    }

    /// Turn every spend away that is sent, with these words.
    pub(crate) fn turn_away(&self, with: Option<&'static str>) {
        self.0.lock().unwrap().turned_away = with;
    }

    /// Answer with a part of every list of coins that is asked for `by` one
    /// of these: the first coin alone.
    pub(crate) fn cut_short(&self, by: &[By]) {
        self.0.lock().unwrap().cut_short = by.to_vec();
    }

    /// …and of what lies at this address.
    pub(crate) fn crowd(&self, address: Option<Bytes32>) {
        self.0.lock().unwrap().crowded = address;
    }

    /// Answer those who ask for coins `by` this as nodes do that have not
    /// heard of the latest `blocks`.
    pub(crate) fn fall_behind(&self, by: By, blocks: u32) {
        self.0.lock().unwrap().behind.insert(by, blocks);
    }

    /// Say of the spend of this coin that there is none.
    pub(crate) fn hide_the_spend(&self, of: Option<Bytes32>) {
        self.0.lock().unwrap().hidden = of;
    }

    /// Farm a block as soon as the next list of coins at an address was given.
    pub(crate) fn farm_after_a_list(&self) {
        self.0.lock().unwrap().block_comes = true;
    }

    /// Whether there ever was such a coin.
    pub(crate) fn knows(&self, id: Bytes32) -> bool {
        self.0.lock().unwrap().coins.contains_key(&id)
    }

    /// All unspent coins at `puzzle_hash` together.
    pub(crate) fn held(&self, puzzle_hash: Bytes32) -> u64 {
        self.0.lock().unwrap().coins.values().filter(|r| !r.spent && r.coin.puzzle_hash == puzzle_hash).map(|r| r.coin.amount).sum()
    }

    /// …and all that were unspent after the block at `height`.
    pub(crate) fn held_at(&self, puzzle_hash: Bytes32, height: u32) -> u64 {
        let there = |r: &&CoinRecord| r.coin.puzzle_hash == puzzle_hash && r.confirmed_block_index <= height && !(r.spent && r.spent_block_index <= height);
        self.0.lock().unwrap().coins.values().filter(there).map(|r| r.coin.amount).sum()
    }

    pub(crate) fn unspent(&self, puzzle_hash: Bytes32) -> Vec<Coin> {
        let mut coins: Vec<Coin> = self.0.lock().unwrap().coins.values().filter(|r| !r.spent && r.coin.puzzle_hash == puzzle_hash).map(|r| r.coin).collect();
        coins.sort_by_key(|c| (c.amount, c.coin_id()));
        coins
    }

    /// A coin that was spent, and its spend.
    pub(crate) fn spent(&self, id: Bytes32) -> (Coin, PuzzleAndSolution) {
        let state = self.0.lock().unwrap();
        (state.coins[&id].coin, state.spends[&id].clone())
    }

    /// The block that a coin was spent in.
    pub(crate) fn spent_at(&self, id: Bytes32) -> Option<u32> {
        self.0.lock().unwrap().coins.get(&id).filter(|r| r.spent).map(|r| r.spent_block_index)
    }

    /// Send a bundle as a full node takes it: one that another in its mempool
    /// stands against is queued, and that is no refusal.
    fn pass(&self, bundle: SpendBundle) -> Result<(), String> {
        match self.push(bundle.clone()) {
            Err(why) if why == "MEMPOOL_CONFLICT" => {
                let mut state = self.0.lock().unwrap();
                if !state.queued.iter().any(|b| b.name() == bundle.name()) {
                    state.queued.push(bundle);
                }
                Ok(())
            }
            other => other,
        }
    }

    /// Send a bundle past the node, as anybody can.
    pub(crate) fn push(&self, bundle: SpendBundle) -> Result<(), String> {
        let mut state = self.0.lock().unwrap();
        state.judge(&bundle)?;
        let spends = |b: &SpendBundle| b.coin_spends.iter().map(|s| s.coin.coin_id()).collect::<Vec<_>>();
        let ours = spends(&bundle);
        if state.mempool.iter().any(|b| b.name() != bundle.name() && spends(b).iter().any(|id| ours.contains(id))) {
            return Err("MEMPOOL_CONFLICT".into());
        }
        if !state.mempool.iter().any(|b| b.name() == bundle.name()) {
            state.mempool.push(bundle);
        }
        Ok(())
    }

    fn listing(&self, by: By, include_spent: bool, wanted: impl Fn(&CoinRecord) -> bool) -> Result<CoinListing, ChainError> {
        let mut state = self.0.lock().unwrap();
        state.lists += 1;
        if state.silent {
            return Err(silence());
        }
        let known = state.height - state.behind.get(&by).copied().unwrap_or(0);
        let as_known = |r: &CoinRecord| match r.spent_block_index {
            at if at > known => CoinRecord { spent: false, spent_block_index: 0, ..r.clone() },
            _ => r.clone(),
        };
        let mut records: Vec<CoinRecord> = state.coins.values().filter(|r| r.confirmed_block_index <= known && wanted(r)).map(as_known).filter(|r| include_spent || !r.spent).collect();
        records.sort_by_key(|r| (r.confirmed_block_index, r.coin.coin_id()));
        let truncated = state.cut_short.contains(&by) || records.iter().any(|r| state.crowded == Some(r.coin.puzzle_hash));
        if truncated {
            records.truncate(1);
        }
        Ok(CoinListing { records, truncated, next_cursor: None, judged_at: Some(known) })
    }
}

fn silence() -> ChainError {
    ChainError::Unanswered(anyhow::anyhow!("nobody listens (test chain)"))
}

impl State {
    fn judge(&self, bundle: &SpendBundle) -> Result<OwnedSpendBundleConditions, String> {
        let constants = T11.constants();
        let flags = get_flags_for_height_and_constants(self.height, constants);
        let (found, _) = validate_clvm_and_signature(bundle, constants.max_block_cost_clvm, constants, flags, Duration::from_secs(20)).map_err(|e| format!("{e:?}"))?;
        let made: Vec<Bytes32> = found.spends.iter().flat_map(|s| s.create_coin.iter().map(|(to, amount, _)| Coin::new(s.coin_id, *to, *amount).coin_id())).collect();
        for spend in &found.spends {
            match self.coins.get(&spend.coin_id) {
                Some(record) if record.spent => return Err("DOUBLE_SPEND".into()),
                None if !made.contains(&spend.coin_id) => return Err("UNKNOWN_UNSPENT".into()),
                _ => {}
            }
        }
        if found.before_seconds_absolute.is_some_and(|end| self.time >= end) {
            return Err("ASSERT_BEFORE_SECONDS_ABSOLUTE_FAILED".into());
        }
        if found.before_height_absolute.is_some_and(|end| self.height >= end) {
            return Err("ASSERT_BEFORE_HEIGHT_ABSOLUTE_FAILED".into());
        }
        if found.height_absolute > self.height || found.seconds_absolute > self.time {
            return Err("ASSERT_HEIGHT_ABSOLUTE_FAILED".into());
        }
        let fee = found.removal_amount - found.addition_amount;
        if fee < u128::from(found.cost) * u128::from(chia_sdk_driver::MIN_FEE_PER_COST) {
            return Err("INVALID_FEE_LOW_FEE".into());
        }
        Ok(found)
    }

    fn settle(&mut self, bundle: &SpendBundle, found: &OwnedSpendBundleConditions) {
        for spend in &found.spends {
            for (to, amount, hint) in &spend.create_coin {
                let coin = Coin::new(spend.coin_id, *to, *amount);
                if let Some(hint) = hint.as_ref().and_then(|hint| Bytes32::try_from(hint.as_ref()).ok()) {
                    self.hints.insert(coin.coin_id(), hint);
                }
                self.coins.insert(coin.coin_id(), CoinRecord { coin, confirmed_block_index: self.height + 1, spent: false, spent_block_index: 0 });
            }
        }
        for spend in &bundle.coin_spends {
            let id = spend.coin.coin_id();
            let record = self.coins.get_mut(&id).expect("judged to be there");
            (record.spent, record.spent_block_index) = (true, self.height + 1);
            self.spends.insert(id, PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() });
        }
    }
}

impl ChainAccess for Ledger {
    fn coin_records_by_hint(
        &self,
        hint: Bytes32,
        start_height: Option<u32>,
        include_spent: bool,
        _cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let filed: Vec<Bytes32> = self.0.lock().unwrap().hints.iter().filter(|(_, under)| **under == hint).map(|(id, _)| *id).collect();
        // (A full node takes what lies at an address of that name for filed
        // under it as well.)
        let is_there = |r: &CoinRecord| filed.contains(&r.coin.coin_id()) || r.coin.puzzle_hash == hint;
        let listing = self.listing(By::Hint, include_spent, |r| r.confirmed_block_index >= start_height.unwrap_or(0) && is_there(r));
        async move { listing }
    }

    fn coin_records_by_puzzle_hash(
        &self,
        puzzle_hash: Bytes32,
        min_amount: u64,
        include_spent: bool,
        _cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let listing = self.listing(By::Address, include_spent, |r| r.coin.puzzle_hash == puzzle_hash && r.coin.amount >= min_amount);
        let comes = std::mem::take(&mut self.0.lock().unwrap().block_comes);
        if comes {
            self.farm(0);
        }
        async move { listing }
    }

    fn coin_records_by_names(
        &self,
        names: Vec<Bytes32>,
        include_spent: bool,
        _cursor: Option<String>,
    ) -> impl Future<Output = Result<CoinListing, ChainError>> + Send {
        let listing = self.listing(By::Id, include_spent, |r| names.contains(&r.coin.coin_id()));
        async move { listing }
    }

    fn puzzle_and_solution(&self, coin_id: Bytes32, height: u32) -> impl Future<Output = Result<Option<PuzzleAndSolution>, ChainError>> + Send {
        let mut state = self.0.lock().unwrap();
        state.asked += 1;
        let there = state.hidden != Some(coin_id) && state.coins.get(&coin_id).is_some_and(|r| r.spent && r.spent_block_index == height);
        let spend = if state.silent { Err(silence()) } else { Ok(state.spends.get(&coin_id).filter(|_| there).cloned()) };
        async move { spend }
    }

    fn peak_height(&self) -> impl Future<Output = Result<u32, ChainError>> + Send {
        let state = self.0.lock().unwrap();
        let peak = if state.silent { Err(silence()) } else { Ok(state.height) };
        async move { peak }
    }

    fn transaction_block(&self, from: u32, to: u32) -> impl Future<Output = Result<Option<u32>, ChainError>> + Send {
        async move { Ok((from <= to).then_some(from)) }
    }

    fn block_time(&self, height: u32) -> impl Future<Output = Result<Option<u64>, ChainError>> + Send {
        let state = self.0.lock().unwrap();
        let time = match state.height.checked_sub(height) {
            Some(ago) if !state.silent => Ok(Some(state.time - u64::from(ago) * BLOCK_SECS)),
            _ => Err(silence()),
        };
        async move { time }
    }

    fn spend_live(&self, bundle: SpendBundle) -> impl Future<Output = Result<bool, ChainError>> + Send {
        let says_nothing = {
            let state = self.0.lock().unwrap();
            state.silent || state.vague
        };
        let live = if says_nothing { Err(silence()) } else { Ok(self.pass(bundle).is_ok()) };
        async move { live }
    }

    fn push_tx(&self, bundle: SpendBundle) -> impl Future<Output = Result<(), ChainError>> + Send {
        let (silent, lost, turned_away) = {
            let mut state = self.0.lock().unwrap();
            (state.silent, std::mem::take(&mut state.lost), state.turned_away)
        };
        let pushed = || turned_away.map_or_else(|| self.pass(bundle), |why| Err(why.into()));
        let taken = if silent { Err(silence()) } else { pushed().map_err(|why| ChainError::Refused(format!("a peer: {why}"))) };
        let taken = if lost { Err(silence()) } else { taken };
        async move { taken }
    }
}
