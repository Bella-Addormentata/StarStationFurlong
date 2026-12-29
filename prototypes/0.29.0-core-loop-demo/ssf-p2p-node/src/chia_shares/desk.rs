//! The ops of `shares` (../chia_shares.rs) with the wallet and the chain:
//! making a company's shares, looking up whose they are and who holds them,
//! and sending some of them on.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::future::Future;
use std::hash::Hash;
use std::sync::{LazyLock, Mutex};

use chia_protocol::{Bytes32, Coin};
use chia_sdk_driver::{CatInfo, CatLayer, Layer, Puzzle};
use clvm_traits::ToClvm;
use clvmr::Allocator;
use futures_util::future::join_all;

use super::founding::{code_of, id_of, made_by, under_code, Founded, Making, Plan, ALL_UNITS, MARKS_LIE_AT};
use super::proof;
use super::*;
use crate::chia_chain::{ChainAccess, ChainError, CoinListing, CoinRecord, PagedRecords, PuzzleAndSolution};
use crate::chia_faucet::{records_from, records_named, MAX_FAUCET_PAGES};
use crate::chia_offer::desk::{chain_silent, told, whole, Desk, Refused, MAX_UNIT_COINS};
use crate::chia_offer::form::{ensure_pays, handed_over, worked_through, Purse, Side, COIN_FEE, UNIT_FEE};
use crate::chia_offer::MOST_AMOUNT;
use crate::chia_pay::PAY_WINDOW_BLOCKS;
use crate::chia_publish::{our_puzzle_hash, ParkedInput};
use crate::chia_resolve::{fetch_coin_spend, parse_hex32};

/// How deep in the chain something lies before it is remembered: no block that
/// deep is ever taken back.
const KEPT_BLOCKS: u32 = 32;

/// How many marks are read for one question. Anybody can leave some under any
/// name, and each takes a few questions of its own. Those that were read are
/// remembered, so the next try gets further.
pub(super) const MOST_MARKS: usize = 64;

/// How many spends are read for one question that say whether coins are units.
/// Anybody can send coins there that only look like it.
pub(super) const MOST_SPENDS: usize = 128;

/// How many questions of one kind go to the chain at the same time.
const AT_ONCE: usize = 8;

/// The most kinds of units that one `have` may name.
const MOST_ASSETS: usize = 32;

/// Things that the chain said and will never say otherwise. It starts over
/// when it is full.
struct Known<K, V>(Mutex<HashMap<K, V>>);

impl<K, V> Default for Known<K, V> {
    fn default() -> Self {
        Self(Mutex::default())
    }
}

impl<K: Eq + Hash, V: Clone> Known<K, V> {
    const MOST: usize = 10_000;

    fn get(&self, key: &K) -> Option<V> {
        self.0.lock().unwrap().get(key).cloned()
    }

    fn keep(&self, key: K, value: V) {
        let mut known = self.0.lock().unwrap();
        if known.len() >= Self::MOST {
            known.clear();
        }
        known.insert(key, value);
    }
}

/// What this run has read of the chain already.
#[derive(Default)]
pub(super) struct Seen {
    /// What a coin that left a mark founded, if it did.
    foundings: Known<Bytes32, Option<There>>,
    /// Whether a coin that lies where units would is one.
    units: Known<Bytes32, bool>,
}

/// A founding, and where it is on the chain.
#[derive(Clone)]
struct There {
    founded: Founded,
    height: u32,
    /// The time in that block, unix seconds.
    at: u64,
}

impl There {
    fn told(self) -> Founding {
        Founding { asset: hex::encode(self.founded.asset), height: self.height, at: self.at }
    }
}

pub(super) static SEEN: LazyLock<Seen> = LazyLock::new(Seen::default);

/// Where this node makes a company's shares and looks them up: the wallet's
/// own desk, which its offers are made at, and what was read already.
pub(super) struct Shares<'a> {
    pub(super) desk: Desk<'a>,
    pub(super) seen: &'a Seen,
}

impl Shares<'_> {
    pub(super) async fn answer(&self, client: &impl ChainAccess, req: &SharesRequest) -> SharesReply {
        let done = SharesReply { op: req.op.clone(), ok: true, net: self.desk.net.id().to_string(), ..SharesReply::default() };
        let result = match req.op.as_str() {
            "check" => self.check(client, req).await.map(|cost| SharesReply { cost: Some(cost), ..done }),
            "found" => self.found(client, req).await.map(|(sent, unanswered)| SharesReply { sent: Some(sent), unanswered, ..done }),
            "founded" => self.founded(client, req).await.map(|(height, founding, first)| SharesReply { height: Some(height), founding, first, ..done }),
            "code" => self.code(client, req).await.map(|(height, first)| SharesReply { height: Some(height), first, ..done }),
            "have" => self.have(client, req).await.map(|(home, have)| SharesReply { home: Some(home), have: Some(have), ..done }),
            "held" => self.held(client, req).await.map(|(height, held)| SharesReply { height: Some(height), held: Some(held), ..done }),
            "weigh" => self.weigh(client, req).await.map(|cost| SharesReply { cost: Some(cost), ..done }),
            "send" => self.send(client, req).await.map(|(sent, unanswered)| SharesReply { sent: Some(sent), unanswered, ..done }),
            "prove" => self.prove(req).map(|proof| SharesReply { proof: Some(proof), ..done }),
            "proven" => self.proven(req).map(|proven| SharesReply { proven: Some(proven), ..done }),
            other => Err(Refused::new(OfferWhy::Refused, format!("unknown shares op {other:?}"))),
        };
        result.unwrap_or_else(|no| SharesReply { reach: no.reach, ..SharesReply::fail(self.desk.net, &req.op, no.why, no.words) })
    }

    async fn check(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<Cost, Refused> {
        let _gate = self.desk.turn(client).await?;
        let (plan, _, _) = self.ready(client, req).await?;
        Ok(plan.cost())
    }

    async fn found(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Sent, Option<String>), Refused> {
        let wallet = self.desk.wallet()?;
        let _gate = self.desk.turn(client).await?;
        let (plan, from, peak) = self.ready(client, req).await?;
        let fee = plan.cost().fee;
        ensure_shown(fee, req)?;
        let bundle = plan.made(self.desk.net, wallet, from.coin, peak, peak.saturating_add(PAY_WINDOW_BLOCKS))?;
        let input = ParkedInput { coin_id: from.coin.coin_id(), seen_at: from.seen_at };
        let unanswered = self.desk.send(client, wallet, bundle, vec![input]).await?;
        let asset = hex::encode(made_by(from.coin.coin_id()));
        println!("⛓️📜 shares: making {} as {asset}, fee {fee}{}", plan.code, told(&unanswered));
        Ok((Sent { asset, amount: ALL_UNITS, fee }, unanswered))
    }

    /// What `req` would found, the coin of the wallet to make it out of, and
    /// the chain's height, once nothing was found that speaks against it. The
    /// caller holds the lease's gate.
    async fn ready(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Plan, From, u32), Refused> {
        let wallet = self.desk.wallet()?;
        let plan = Plan::of(self.desk.net, req)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let mut left = MOST_MARKS;
        if self.by(client, &plan, peak, &mut left).await?.is_some() {
            return Err(Refused::new(OfferWhy::Refused, "the shares of this company are made already"));
        }
        if self.named(client, &plan.code, peak, &mut left).await?.is_some() {
            return Err(Refused::new(OfferWhy::Taken, format!("another company's shares go by the name {} already", plan.code)));
        }
        // None is there, but this wallet may have sent one.
        for (under, what) in [(plan.company, "the shares of this company"), (under_code(self.desk.net, &plan.code), "shares by this short name")] {
            if !self.desk.lease.held_writes_under_locked(under).is_empty() {
                return Err(Refused::new(OfferWhy::Busy, format!("{what} are being made already")));
            }
        }
        let view = self.desk.view(client, wallet).await?;
        let needed = plan.cost().total;
        // (One coin, since the units are known by the coin that made them.)
        let Some(coin) = view.spendable.iter().filter(|c| c.amount >= needed).min_by_key(|c| (c.amount, c.coin_id())) else {
            whole(view.partial)?;
            let reach = view.spendable.iter().map(|c| c.amount).max().unwrap_or_default();
            let words = format!("this takes one coin of {needed} mojos, and the largest that your wallet can spend right now holds {reach}");
            return Err(Refused::short(u128::from(reach), words));
        };
        let from = From { coin: *coin, seen_at: view.seen_at.get(&coin.coin_id()).copied() };
        Ok((plan, from, peak))
    }

    /// The founding that is just what `req` says, and the one that has its
    /// short name.
    async fn founded(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Option<Founding>, Option<Founding>), Refused> {
        let plan = Plan::of(self.desk.net, req)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let mut left = MOST_MARKS;
        let founded = self.by(client, &plan, peak, &mut left).await?;
        let first = self.named(client, &plan.code, peak, &mut left).await?;
        Ok((peak, founded.map(There::told), first.map(There::told)))
    }

    async fn code(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Option<Founding>), Refused> {
        let code = code_of(&req.code)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let first = self.named(client, code, peak, &mut { MOST_MARKS }).await?;
        Ok((peak, first.map(There::told)))
    }

    /// The first founding that is just `plan`.
    async fn by(&self, client: &impl ChainAccess, plan: &Plan, peak: u32, left: &mut usize) -> Result<Option<There>, Refused> {
        self.first(client, plan.company, peak, left, |founded| plan.is(founded)).await
    }

    /// The founding that has the short name `code`.
    async fn named(&self, client: &impl ChainAccess, code: &str, peak: u32, left: &mut usize) -> Result<Option<There>, Refused> {
        self.first(client, under_code(self.desk.net, code), peak, left, |founded| founded.code == code).await
    }

    /// The first founding that `is_it`, among those that left a mark under
    /// `hint`. First is the one in the earliest block, and of two in one block
    /// the one whose coin has the lower id: a rule that everybody comes to the
    /// same answer by. `left`: how many marks may still be read.
    async fn first(&self, client: &impl ChainAccess, hint: Bytes32, peak: u32, left: &mut usize, is_it: impl Fn(&Founded) -> bool) -> Result<Option<There>, Refused> {
        // The block that each mark is in, and the coin that made it. (What was
        // sent to an address of that name is listed as well.)
        let (records, partial) = listed(peak, |cursor| client.coin_records_by_hint(hint, None, true, cursor)).await?;
        let marks: BTreeSet<(u32, Bytes32)> = records.iter().filter(|r| r.coin.puzzle_hash == MARKS_LIE_AT).map(|r| (r.confirmed_block_index, r.coin.parent_coin_info)).collect();
        let unread: Vec<Bytes32> = marks.iter().map(|(_, by)| *by).filter(|by| self.seen.foundings.get(by).is_none()).take(*left).collect();
        let makers = if unread.is_empty() { HashMap::new() } else { records_named(client, unread).await.map_err(chain_silent)?.0 };
        for (height, by) in marks {
            let there = match self.seen.foundings.get(&by) {
                Some(known) => known,
                None if *left == 0 => return Err(chain_silent("the chain has more marks under this name than can be read at once: try again")),
                None => {
                    *left -= 1;
                    let maker = makers.get(&by).ok_or_else(|| chain_silent("a coin is missing"))?.coin;
                    let there = self.read(client, maker, height).await?;
                    if peak >= height.saturating_add(KEPT_BLOCKS) {
                        self.seen.foundings.keep(by, there.clone());
                    }
                    there
                }
            };
            if let Some(there) = there.filter(|there| is_it(&there.founded)) {
                return Ok(Some(there));
            }
        }
        whole(partial)?;
        Ok(None)
    }

    /// What the spend of `maker` in the block at `height` founded, if it did.
    async fn read(&self, client: &impl ChainAccess, maker: Coin, height: u32) -> Result<Option<There>, Refused> {
        let first = fetch_coin_spend(client, maker.coin_id(), height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
        let Some(making) = Making::read(self.desk.net, maker, &first) else {
            return Ok(None);
        };
        // Was the coin with the units spent in that block? A node that does
        // not know the spend says the same as one that knows of none.
        let id = making.made.coin_id();
        let (records, judged) = records_named(client, vec![id]).await.map_err(chain_silent)?;
        match records.get(&id) {
            Some(made) if made.spent && made.spent_block_index == height => {}
            None if judged.is_some_and(|judged| judged < height) => return Err(chain_silent("a coin is missing")),
            _ => return Ok(None),
        }
        let second = fetch_coin_spend(client, id, height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
        let Some(founded) = making.finished(&second) else {
            return Ok(None);
        };
        let at = client.block_time(height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a block with a spend in it shows no time"))?;
        Ok(Some(There { founded, height, at }))
    }

    async fn have(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(String, Vec<Holding>), Refused> {
        let home = our_puzzle_hash(self.desk.wallet()?);
        let assets = all_ids(&req.assets, MOST_ASSETS, "kinds of units")?;
        let mut have = Vec::with_capacity(assets.len());
        for asset in assets {
            // (What a flood of false coins pushes out of the list is not
            // counted: there is no less than this.)
            let (mut coins, _) = records_from(client, lie_at(asset, home), UNITS).await.map_err(chain_silent)?;
            coins.retain(|r| !r.spent);
            let units = self.real(client, asset, coins).await?;
            let sum = |of: &mut dyn Iterator<Item = &CoinRecord>| of.map(|r| r.coin.amount).sum();
            let free = |r: &&CoinRecord| !self.desk.lease.is_taken(&r.coin.coin_id());
            have.push(Holding { units: sum(&mut units.iter()), free: sum(&mut units.iter().filter(free)) });
        }
        Ok((hex::encode(home), have))
    }

    async fn held(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Vec<u64>), Refused> {
        let asset = id(&req.asset)?;
        let homes = all_ids(&req.homes, SHARES as usize, "addresses")?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let at = req.at.unwrap_or(peak);
        if at > peak {
            return Err(chain_silent("the chain has no such block yet"));
        }
        // As of that one block for all of them, whatever else comes while they
        // are asked for: what goes from one to another is counted once.
        let there = |r: &CoinRecord| r.confirmed_block_index <= at && !(r.spent && r.spent_block_index <= at);
        // All coins there first, and then whether they are units, so that
        // holders whose coins came out of one spend share the question.
        let mut coins = Vec::new();
        for some in homes.chunks(AT_ONCE) {
            let lists = some.iter().map(|home| listed(at, |cursor| client.coin_records_by_puzzle_hash(lie_at(asset, *home), UNITS, true, cursor)));
            for listed in join_all(lists).await {
                let (records, partial) = listed?;
                whole(partial)?;
                coins.extend(records.into_iter().filter(there));
            }
        }
        let units = self.real(client, asset, coins).await?;
        let held = homes.iter().map(|home| units.iter().filter(|r| r.coin.puzzle_hash == lie_at(asset, *home)).map(|r| r.coin.amount).sum()).collect();
        Ok((at, held))
    }

    /// Those of `coins` that are units of `asset`. All of them lie where such
    /// units would, but anybody can send other coins there. Units come out of
    /// units and out of nothing else, so the spend that made a coin tells.
    async fn real(&self, client: &impl ChainAccess, asset: Bytes32, coins: Vec<CoinRecord>) -> Result<Vec<CoinRecord>, Refused> {
        let mut units: HashMap<Bytes32, bool> = HashMap::new();
        let mut makers: BTreeMap<Bytes32, u32> = BTreeMap::new();
        for record in &coins {
            let id = record.coin.coin_id();
            match self.seen.units.get(&id) {
                Some(known) => drop(units.insert(id, known)),
                None => drop(makers.insert(record.coin.parent_coin_info, record.confirmed_block_index)),
            }
        }
        let unread = makers.len().saturating_sub(MOST_SPENDS);
        let makers: Vec<(Bytes32, u32)> = makers.into_iter().take(MOST_SPENDS).collect();
        for some in makers.chunks(AT_ONCE) {
            let (records, judged) = records_named(client, some.iter().map(|(id, _)| *id).collect()).await.map_err(chain_silent)?;
            let spends = join_all(some.iter().map(|(id, height)| fetch_coin_spend(client, *id, *height))).await;
            for ((maker, height), spend) in some.iter().zip(spends) {
                let real = match records.get(maker) {
                    Some(record) => is_unit(record.coin, &spend.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?, asset),
                    None if judged.is_some_and(|judged| judged < *height) => return Err(chain_silent("a coin is missing")),
                    // What a block pays its farmer comes out of no coin.
                    None => false,
                };
                for coin in coins.iter().map(|r| r.coin).filter(|c| c.parent_coin_info == *maker) {
                    self.seen.units.keep(coin.coin_id(), real);
                    units.insert(coin.coin_id(), real);
                }
            }
        }
        if unread > 0 {
            return Err(chain_silent("the chain has more coins there than can be looked into at once: try again"));
        }
        Ok(coins.into_iter().filter(|r| units.get(&r.coin.coin_id()).copied().unwrap_or(false)).collect())
    }

    async fn weigh(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<Cost, Refused> {
        let _gate = self.desk.turn(client).await?;
        let parcel = self.parcel(client, req).await?;
        Ok(Cost { fee: parcel.fee, total: parcel.fee })
    }

    async fn send(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Sent, Option<String>), Refused> {
        let (net, wallet) = (self.desk.net, self.desk.wallet()?);
        let _gate = self.desk.turn(client).await?;
        let Parcel { asset, to, purse, fee, inputs } = self.parcel(client, req).await?;
        ensure_shown(fee, req)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let bundle = handed_over(net, wallet, purse, Side { asset: Some(asset), amount: req.amount }, to, fee, peak.saturating_add(PAY_WINDOW_BLOCKS))?;
        let found = worked_through(net, &bundle, peak)?;
        ensure_pays(&found, fee, 0)?;
        let there = lie_at(asset, to);
        if !found.spends.iter().any(|s| s.create_coin.iter().any(|(to, amount, _)| (*to, *amount) == (there, req.amount))) {
            return Err(Refused::new(OfferWhy::Refused, "they would not arrive"));
        }
        let unanswered = self.desk.send(client, wallet, bundle, inputs).await?;
        println!("⛓️📜 shares: sending {} of {asset}, fee {fee}{}", req.amount, told(&unanswered));
        Ok((Sent { asset: hex::encode(asset), amount: req.amount, fee }, unanswered))
    }

    /// What `req` would send, put together. The caller holds the lease's
    /// gate.
    async fn parcel(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<Parcel, Refused> {
        let wallet = self.desk.wallet()?;
        let (asset, to) = (id(&req.asset)?, id(&req.to)?);
        if to == MARKS_LIE_AT {
            return Err(Refused::new(OfferWhy::Refused, "nobody has the key to that address"));
        }
        if to == our_puzzle_hash(wallet) {
            return Err(Refused::new(OfferWhy::Refused, "that is this wallet's own address"));
        }
        if !(1..=MOST_AMOUNT).contains(&req.amount) {
            return Err(Refused::new(OfferWhy::Refused, format!("name 1 unit at least, and {MOST_AMOUNT} at most")));
        }
        let (units, mut inputs) = self.desk.units(client, wallet, asset, req.amount, MAX_UNIT_COINS).await?;
        let fee = UNIT_FEE * units.len() as u64;
        let (coins, paying) = self.desk.fee_coins(client, wallet, fee).await?;
        inputs.extend(paying);
        let fee = fee + COIN_FEE * coins.len() as u64;
        Ok(Parcel { asset, to, purse: Purse { coins, units }, fee, inputs })
    }

    fn prove(&self, req: &SharesRequest) -> Result<Proof, Refused> {
        let wallet = self.desk.wallet()?;
        ensure_company(&req.company)?;
        if !proof::is_name(&req.who) {
            return Err(Refused::new(OfferWhy::Refused, format!("{:?} is no player", req.who)));
        }
        Ok(proof::signed(self.desk.net, wallet, &req.company, &req.who))
    }

    fn proven(&self, req: &SharesRequest) -> Result<Vec<Option<String>>, Refused> {
        ensure_company(&req.company)?;
        if req.claims.len() > SHARES as usize {
            return Err(Refused::new(OfferWhy::Refused, format!("name {SHARES} claims at most")));
        }
        Ok(req.claims.iter().map(|claim| proof::address_of(self.desk.net, &req.company, claim).map(hex::encode)).collect())
    }
}

/// The coin that a founding is made out of.
struct From {
    coin: Coin,
    /// The height it was seen confirmed at.
    seen_at: Option<u32>,
}

/// Units on their way to an address.
struct Parcel {
    asset: Bytes32,
    to: Bytes32,
    purse: Purse,
    fee: u64,
    inputs: Vec<ParkedInput>,
}

/// A list of coins as of the block at `at` or a later one, all its pages
/// together, and whether some may be missing in it.
async fn listed<F>(at: u32, page: impl Fn(Option<String>) -> F) -> Result<(Vec<CoinRecord>, bool), Refused>
where
    F: Future<Output = Result<CoinListing, ChainError>>,
{
    let mut gathered = PagedRecords::default();
    let mut cursor = None;
    let mut partial = true;
    for _ in 0..MAX_FAUCET_PAGES {
        let page = page(cursor.take()).await.map_err(chain_silent)?;
        if page.judged_at.is_some_and(|judged| judged < at) {
            return Err(chain_silent("the chain's nodes have not come to that block yet"));
        }
        gathered.fold(page.records);
        match page.next_cursor {
            Some(next) if page.truncated => cursor = Some(next),
            _ => {
                partial = page.truncated;
                break;
            }
        }
    }
    Ok((gathered.into_records(), partial))
}

/// Where on the chain units of `asset` lie that belong to the address `home`.
fn lie_at(asset: Bytes32, home: Bytes32) -> Bytes32 {
    CatInfo::new(asset, None, home).puzzle_hash().into()
}

/// Whether `coin`, whose spend this is, was units of `asset`. Then all that
/// came out of it are as well. (The puzzle is not run: its hash is in the
/// coin's id, and the coin's id in those of the coins that it made.)
pub(super) fn is_unit(coin: Coin, spend: &PuzzleAndSolution, asset: Bytes32) -> bool {
    let mut allocator = Allocator::new();
    let Ok(reveal) = spend.puzzle_reveal.to_clvm(&mut allocator) else {
        return false;
    };
    let puzzle = Puzzle::parse(&allocator, reveal);
    let layer = CatLayer::<Puzzle>::parse_puzzle(&allocator, puzzle);
    Bytes32::from(puzzle.curried_puzzle_hash()) == coin.puzzle_hash && layer.is_ok_and(|layer| layer.is_some_and(|units| units.asset_id == asset))
}

fn id(hex_id: &str) -> Result<Bytes32, Refused> {
    parse_hex32(hex_id).ok_or_else(|| Refused::new(OfferWhy::Refused, format!("{hex_id:?} is no id on Chia")))
}

fn all_ids(ids: &[String], most: usize, of: &str) -> Result<Vec<Bytes32>, Refused> {
    if ids.len() > most {
        return Err(Refused::new(OfferWhy::Refused, format!("name {most} {of} at most")));
    }
    ids.iter().map(|hex_id| id(hex_id)).collect()
}

fn ensure_company(company: &str) -> Result<(), Refused> {
    id_of(company).map(|_| ()).ok_or_else(|| Refused::new(OfferWhy::Refused, format!("{company:?} is no company")))
}

/// `Err` when the network takes more than the player was shown.
fn ensure_shown(fee: u64, req: &SharesRequest) -> Result<(), Refused> {
    if fee > req.fee {
        return Err(Refused::new(OfferWhy::Other, format!("the network takes {fee} mojos for it, more than you were shown")));
    }
    Ok(())
}
