//! The ops of `shares` (../chia_shares.rs) with the wallet and the chain:
//! making a company's shares, looking up whose they are and who holds them,
//! and sending some of them on.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::future::Future;
use std::hash::Hash;
use std::sync::{LazyLock, Mutex};

use chia_bls::SecretKey;
use chia_protocol::{Bytes32, Coin};
use chia_sdk_driver::{CatInfo, CatLayer, Layer, Puzzle};
use clvm_traits::ToClvm;
use clvmr::Allocator;
use futures_util::future::join_all;

use super::founding::{code_of, made_by, Founded, Making, Plan, ALL_UNITS};
use super::marks::{self, named, under_code, under_company, under_line, Mark, Word, MARKS_LIE_AT};
use super::proof;
use super::*;
use crate::chia_chain::{ChainAccess, ChainError, CoinListing, CoinRecord, PagedRecords, PuzzleAndSolution};
use crate::chia_faucet::{records_from, records_named, MAX_FAUCET_PAGES};
use crate::chia_offer::desk::{chain_silent, told, whole, Desk, Refused, MAX_UNIT_COINS};
use crate::chia_offer::form::{counter, ensure_pays, handed_over, worked_through, Purse, Side, Sold, COIN_FEE, UNIT_FEE};
use crate::chia_offer::MOST_AMOUNT;
use crate::chia_pay::PAY_WINDOW_BLOCKS;
use crate::chia_publish::{our_puzzle_hash, ParkedInput};
use crate::chia_resolve::{fetch_coin_spend, parse_hex32};
use crate::chia_wallet::{address_to_puzzle_hash, receive_address};
use crate::house_bytes::b64url;

/// How deep in the chain something lies before it is remembered: no block that
/// deep is ever taken back.
const KEPT_BLOCKS: u32 = 32;

fn is_deep(height: u32, peak: u32) -> bool {
    peak >= height.saturating_add(KEPT_BLOCKS)
}

/// How many marks are read for one question. Anybody can leave some under any
/// name, and each takes a few questions of its own. Those that were read are
/// remembered, so the next try gets further.
pub(super) const MOST_MARKS: usize = 64;

/// How many spends are read for one question that say whether coins are units.
/// Anybody can send coins there that only look like it.
pub(super) const MOST_SPENDS: usize = 128;

/// How many sales `sales` tells of at most, the last ones.
pub(super) const MOST_SALES: usize = 200;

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
    /// What the spend of a coin left under a company's name, if it did.
    marks: Known<Bytes32, Option<There>>,
    /// Whether a coin that lies where units would is one.
    units: Known<Bytes32, bool>,
    /// How many units of a kind lay at an address after a block.
    held: Known<(Bytes32, Bytes32, u32), u64>,
    /// What the units went for in a coin that was handed over, and when, if
    /// they were sold.
    sales: Known<Bytes32, Option<Sale>>,
}

#[cfg(test)]
impl Seen {
    /// This coin was sold: nobody has to ask for it.
    pub(super) fn sold(&self, coin: Bytes32, sale: Sale) {
        self.sales.keep(coin, Some(sale));
    }
}

/// What one spend left under a company's name, and where on the chain.
#[derive(Clone)]
struct There {
    mark: Mark,
    /// The address of the wallet that left it.
    from: Bytes32,
    /// …with shares, if it made some.
    founded: Option<Founded>,
    height: u32,
    /// The time in that block, unix seconds.
    at: u64,
}

impl There {
    fn founding(self) -> Option<Founding> {
        self.founded.map(|founded| Founding { asset: hex::encode(founded.asset), height: self.height, at: self.at })
    }

    fn marked(&self, units: u64) -> Marked {
        let asset = self.founded.as_ref().map(|founded| hex::encode(founded.asset));
        Marked { line: b64url(self.mark.line.as_ref()), height: self.height, at: self.at, from: hex::encode(self.from), units, asset }
    }
}

/// The marks under one name that are still to be read, in their order: first
/// the one in the earliest block, and of two in one block the one whose coin
/// has the lower id. So everybody comes to the same answer.
struct Heap {
    /// The block that each is in, and the coin that made it.
    marks: VecDeque<(u32, Bytes32)>,
    makers: HashMap<Bytes32, CoinRecord>,
    /// There may be more than these.
    partial: bool,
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
            "have" => self.have(client, req).await.map(|(home, address, have)| SharesReply { home: Some(home), address: Some(address), have: Some(have), ..done }),
            "held" => self.held(client, req).await.map(|(height, held)| SharesReply { height: Some(height), held: Some(held), ..done }),
            "was" => self.was(client, req).await.map(|(height, was)| SharesReply { height: Some(height), was: Some(was), ..done }),
            "sales" => self.sales(client, req).await.map(|(height, sales, more)| SharesReply { height: Some(height), sales: Some(sales), more, ..done }),
            "weigh" => self.weigh(client, req).await.map(|cost| SharesReply { cost: Some(cost), ..done }),
            "send" => self.send(client, req).await.map(|(sent, unanswered)| SharesReply { sent: Some(sent), unanswered, ..done }),
            "ready" => self.ready(client, req).await.map(|cost| SharesReply { cost: Some(cost), ..done }),
            "decide" => self.decide(client, req).await.map(|(cost, unanswered)| SharesReply { cost: Some(cost), unanswered, ..done }),
            "decided" => self.decided(client, req).await.map(|(height, mark, held)| SharesReply { height: Some(height), mark, held, ..done }),
            "marks" => self.marks(client, req).await.map(|(height, marks, more)| SharesReply { height: Some(height), marks: Some(marks), more, ..done }),
            "prove" => self.prove(req).map(|proof| SharesReply { proof: Some(proof), ..done }),
            "proven" => self.proven(req).map(|proven| SharesReply { proven: Some(proven), ..done }),
            other => Err(Refused::new(OfferWhy::Refused, format!("unknown shares op {other:?}"))),
        };
        result.unwrap_or_else(|no| SharesReply { reach: no.reach, ..SharesReply::fail(self.desk.net, &req.op, no.why, no.words) })
    }

    async fn check(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<Cost, Refused> {
        let _gate = self.desk.turn(client).await?;
        let (plan, ..) = self.planned(client, req).await?;
        Ok(plan.cost())
    }

    async fn found(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Sent, Option<String>), Refused> {
        let wallet = self.desk.wallet()?;
        let _gate = self.desk.turn(client).await?;
        let (plan, word, from, peak) = self.planned(client, req).await?;
        let fee = plan.cost().fee;
        ensure_shown(fee, req)?;
        let bundle = plan.made(wallet, &word, from.coin, peak, peak.saturating_add(PAY_WINDOW_BLOCKS))?;
        let unanswered = self.desk.send(client, wallet, bundle, vec![from.parked()]).await?;
        let asset = hex::encode(made_by(from.coin.coin_id()));
        println!("⛓️📜 shares: making {} as {asset}, fee {fee}{}", plan.code, told(&unanswered));
        Ok((Sent { asset, amount: ALL_UNITS, fee }, unanswered))
    }

    /// What `req` would found, the word that it takes, the coin of the wallet
    /// to make it out of, and the chain's height, once nothing was found that
    /// speaks against it. The caller holds the lease's gate.
    async fn planned(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Plan, Word, From, u32), Refused> {
        let wallet = self.desk.wallet()?;
        let (plan, word) = (Plan::of(self.desk.net, req)?, Word::of(self.desk.net, req)?);
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let mut left = MOST_MARKS;
        if self.by(client, &plan, peak, &mut left).await?.is_some() {
            return Err(Refused::new(OfferWhy::Refused, "the shares of this company are made already"));
        }
        if self.named(client, &plan.code, peak, &mut left).await?.is_some() {
            return Err(Refused::new(OfferWhy::Taken, format!("another company's shares go by the name {} already", plan.code)));
        }
        // None is there, but this wallet may have sent one.
        for (under, what) in [(plan.filed, "the shares of this company"), (under_code(self.desk.net, &plan.code), "shares by this short name")] {
            if !self.desk.lease.held_writes_under_locked(under).is_empty() {
                return Err(Refused::new(OfferWhy::Busy, format!("{what} are being made already")));
            }
        }
        // (One coin, since the units are known by the coin that made them.)
        let from = self.one_coin(client, wallet, plan.cost().total).await?;
        Ok((plan, word, from, peak))
    }

    /// The smallest coin of the wallet that holds `needed` mojos.
    async fn one_coin(&self, client: &impl ChainAccess, wallet: &SecretKey, needed: u64) -> Result<From, Refused> {
        let view = self.desk.view(client, wallet).await?;
        let Some(coin) = view.spendable.iter().filter(|c| c.amount >= needed).min_by_key(|c| (c.amount, c.coin_id())) else {
            whole(view.partial)?;
            let reach = view.spendable.iter().map(|c| c.amount).max().unwrap_or_default();
            let words = format!("this takes one coin of {needed} mojos, and the largest that your wallet can spend right now holds {reach}");
            return Err(Refused::short(u128::from(reach), words));
        };
        Ok(From { coin: *coin, seen_at: view.seen_at.get(&coin.coin_id()).copied() })
    }

    /// The founding that is just what `req` says, and the one that has its
    /// short name.
    async fn founded(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Option<Founding>, Option<Founding>), Refused> {
        let plan = Plan::of(self.desk.net, req)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let mut left = MOST_MARKS;
        let founded = self.by(client, &plan, peak, &mut left).await?;
        let first = self.named(client, &plan.code, peak, &mut left).await?;
        Ok((peak, founded.and_then(There::founding), first.and_then(There::founding)))
    }

    async fn code(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Option<Founding>), Refused> {
        let code = code_of(&req.code)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let first = self.named(client, code, peak, &mut { MOST_MARKS }).await?;
        Ok((peak, first.and_then(There::founding)))
    }

    /// The first founding that is just `plan`.
    async fn by(&self, client: &impl ChainAccess, plan: &Plan, peak: u32, left: &mut usize) -> Result<Option<There>, Refused> {
        self.first(client, plan.filed, peak, left, |there| there.founded.as_ref().is_some_and(|founded| plan.is(founded))).await
    }

    /// The founding that has the short name `code`.
    async fn named(&self, client: &impl ChainAccess, code: &str, peak: u32, left: &mut usize) -> Result<Option<There>, Refused> {
        self.first(client, under_code(self.desk.net, code), peak, left, |there| there.founded.as_ref().is_some_and(|founded| founded.code == code)).await
    }

    /// The first thing that `is_it`, of what was left under `hint`. `left`:
    /// how many marks may still be read.
    async fn first(&self, client: &impl ChainAccess, hint: Bytes32, peak: u32, left: &mut usize, is_it: impl Fn(&There) -> bool) -> Result<Option<There>, Refused> {
        let mut heap = self.under(client, hint, peak, *left).await?;
        loop {
            match self.next(client, &mut heap, peak, left).await? {
                Some(there) if !is_it(&there) => {}
                last => return Ok(last),
            }
        }
    }

    /// All marks under `hint`, and the coins that made the next `most` of
    /// them that were not read yet.
    async fn under(&self, client: &impl ChainAccess, hint: Bytes32, peak: u32, most: usize) -> Result<Heap, Refused> {
        // (What was sent to an address of that name is listed as well.)
        let (records, partial) = listed(peak, |cursor| client.coin_records_by_hint(hint, None, true, cursor)).await?;
        let marks: BTreeSet<(u32, Bytes32)> = records.iter().filter(|r| r.coin.puzzle_hash == MARKS_LIE_AT).map(|r| (r.confirmed_block_index, r.coin.parent_coin_info)).collect();
        let unread: Vec<Bytes32> = marks.iter().map(|(_, by)| *by).filter(|by| self.seen.marks.get(by).is_none()).take(most).collect();
        let makers = if unread.is_empty() { HashMap::new() } else { records_named(client, unread).await.map_err(chain_silent)?.0 };
        Ok(Heap { marks: marks.into_iter().collect(), makers, partial })
    }

    /// The next thing in `heap`, None once there is nothing left in it. `Err`
    /// too where there may be more than could be read now.
    async fn next(&self, client: &impl ChainAccess, heap: &mut Heap, peak: u32, left: &mut usize) -> Result<Option<There>, Refused> {
        while let Some((height, by)) = heap.marks.pop_front() {
            let there = match self.seen.marks.get(&by) {
                Some(known) => known,
                None if *left == 0 => return Err(chain_silent("the chain has more marks under this name than can be read at once: try again")),
                None => {
                    *left -= 1;
                    let maker = heap.makers.get(&by).ok_or_else(|| chain_silent("a coin is missing"))?.coin;
                    let there = self.read(client, maker, height).await?;
                    if is_deep(height, peak) {
                        self.seen.marks.keep(by, there.clone());
                    }
                    there
                }
            };
            if there.is_some() {
                return Ok(there);
            }
        }
        whole(heap.partial)?;
        Ok(None)
    }

    /// What the spend of `maker` in the block at `height` left, if it did.
    async fn read(&self, client: &impl ChainAccess, maker: Coin, height: u32) -> Result<Option<There>, Refused> {
        let first = fetch_coin_spend(client, maker.coin_id(), height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
        let Some(mark) = Mark::read(maker, &first) else {
            return Ok(None);
        };
        let founded = match Making::read(self.desk.net, maker, &first) {
            Some(making) => self.finished(client, making, height).await?,
            None => None,
        };
        let at = client.block_time(height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a block with a spend in it shows no time"))?;
        Ok(Some(There { mark, from: maker.puzzle_hash, founded, height, at }))
    }

    /// The founding that `making` is the first half of, if the other one is
    /// in the same block.
    async fn finished(&self, client: &impl ChainAccess, making: Making, height: u32) -> Result<Option<Founded>, Refused> {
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
        Ok(making.finished(&second))
    }

    /// The word in `req`, and the company it is for.
    fn word(&self, req: &SharesRequest) -> Result<(Bytes32, Word), Refused> {
        let company = named(&req.company, "company")?;
        Ok((company, Word::of(self.desk.net, req)?))
    }

    async fn ready(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<Cost, Refused> {
        let _gate = self.desk.turn(client).await?;
        self.undecided(client, req).await?;
        Ok(marks::cost())
    }

    async fn decide(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Cost, Option<String>), Refused> {
        let wallet = self.desk.wallet()?;
        let _gate = self.desk.turn(client).await?;
        let (company, word, from, peak) = self.undecided(client, req).await?;
        let cost = marks::cost();
        ensure_shown(cost.fee, req)?;
        let bundle = marks::left(self.desk.net, wallet, company, &word, from.coin, peak, peak.saturating_add(PAY_WINDOW_BLOCKS))?;
        let unanswered = self.desk.send(client, wallet, bundle, vec![from.parked()]).await?;
        println!("⛓️📜 shares: a decision goes to the chain, fee {}{}", cost.fee, told(&unanswered));
        Ok((cost, unanswered))
    }

    /// The word in `req` that something is decided, its company, the coin of
    /// the wallet to say so with, and the chain's height, once it is known
    /// that it would count there, and is not there yet. The caller holds the
    /// lease's gate.
    async fn undecided(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(Bytes32, Word, From, u32), Refused> {
        let wallet = self.desk.wallet()?;
        let (company, word) = self.word(req)?;
        let asset = id(&req.asset)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        if self.left(client, req, asset, &word.line, &word.by, peak).await?.is_some() {
            return Err(Refused::new(OfferWhy::Refused, "this is decided already"));
        }
        if !self.desk.lease.held_writes_under_locked(under_line(self.desk.net, word.line)).is_empty() {
            return Err(Refused::new(OfferWhy::Busy, "this is being decided already"));
        }
        if self.counted(client, asset, &[our_puzzle_hash(wallet)], peak, peak).await?[0] < UNITS {
            return Err(Refused::new(OfferWhy::Refused, "only a wallet with a share in it can say that"));
        }
        let from = self.one_coin(client, wallet, marks::cost().total).await?;
        Ok((company, word, from, peak))
    }

    /// The first mark for `line` that `by` signed for `req.company`, and that a
    /// wallet left which had a share right after it. So whoever decides
    /// something and tells nobody has left a mark that everybody can tell from
    /// those of people who have nothing to say there.
    async fn left(&self, client: &impl ChainAccess, req: &SharesRequest, asset: Bytes32, line: &Bytes32, by: &Bytes32, peak: u32) -> Result<Option<(There, u64)>, Refused> {
        let mut left = MOST_MARKS;
        let mut heap = self.under(client, under_line(self.desk.net, *line), peak, left).await?;
        while let Some(there) = self.next(client, &mut heap, peak, &mut left).await? {
            if there.mark.line != *line || !there.mark.is_by(self.desk.net, &req.company, *by) {
                continue;
            }
            let units = self.counted(client, asset, &[there.from], there.height, peak).await?[0];
            if units >= UNITS {
                return Ok(Some((there, units)));
            }
        }
        Ok(None)
    }

    /// Where the chain has it that `req.line` is decided, and what lay at each
    /// of `req.homes` right after that.
    async fn decided(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Option<Marked>, Option<Vec<u64>>), Refused> {
        named(&req.company, "company")?;
        let (line, by) = (named(&req.line, "line of a book")?, named(&req.by, "player")?);
        let (asset, homes) = (id(&req.asset)?, all_ids(&req.homes, SHARES as usize, "addresses")?);
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let Some((there, units)) = self.left(client, req, asset, &line, &by, peak).await? else {
            return Ok((peak, None, None));
        };
        let held = self.counted(client, asset, &homes, there.height, peak).await?;
        Ok((peak, Some(there.marked(units)), Some(held)))
    }

    /// All that the chain has for the company, each line once, as far as it
    /// could be read now, and why that may not be all. (Without `req.asset`
    /// only the foundings: nobody has shares of nothing.)
    async fn marks(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Vec<Marked>, Option<String>), Refused> {
        let (company, by) = (named(&req.company, "company")?, named(&req.by, "player")?);
        let asset = Some(&req.asset).filter(|asset| !asset.is_empty()).map(|asset| id(asset)).transpose()?;
        let filed = under_company(self.desk.net, company);
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let mut left = MOST_MARKS;
        let mut heap = self.under(client, filed, peak, left).await?;
        let mut marks: Vec<Marked> = Vec::new();
        let more = loop {
            let there = match self.next(client, &mut heap, peak, &mut left).await {
                Ok(Some(there)) => there,
                Ok(None) => break None,
                Err(no) => break Some(no.words),
            };
            // A founding counts only by the word of whoever founded the company,
            // and what somebody decided only if they had a share. (Whoever has
            // none left it for nothing, and so did somebody who copied it.)
            if there.mark.filed != filed || (there.founded.is_some() && !there.mark.is_by(self.desk.net, &req.company, by)) {
                continue;
            }
            let units = match asset {
                Some(asset) => self.counted(client, asset, &[there.from], there.height, peak).await.map(|units| units[0]),
                None => Ok(0),
            };
            let marked = match units {
                Ok(units) => there.marked(units),
                Err(no) => break Some(no.words),
            };
            let counts = marked.asset.is_some() || marked.units >= UNITS;
            if counts && !marks.iter().any(|known| (&known.line, known.asset.is_some()) == (&marked.line, marked.asset.is_some())) {
                marks.push(marked);
            }
        };
        Ok((peak, marks, more))
    }

    async fn have(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(String, String, Vec<Holding>), Refused> {
        let wallet = self.desk.wallet()?;
        let home = our_puzzle_hash(wallet);
        let assets = all_ids(&req.assets, MOST_ASSETS, "kinds of units")?;
        let mut have = Vec::with_capacity(assets.len());
        for asset in assets {
            // (What a flood of false coins pushes out of the list is not
            // counted: there is no less than this.)
            let (mut coins, _) = records_from(client, lie_at(asset, home), UNITS).await.map_err(chain_silent)?;
            coins.retain(|r| !r.spent);
            let real = self.real(client, asset, coins.iter()).await?;
            let units = units_in(&coins, &real).map_err(chain_silent)?;
            let sum = |of: &mut dyn Iterator<Item = &&CoinRecord>| of.map(|r| r.coin.amount).sum();
            let free = |r: &&&CoinRecord| !self.desk.lease.is_taken(&r.coin.coin_id());
            have.push(Holding { units: sum(&mut units.iter()), free: sum(&mut units.iter().filter(free)) });
        }
        Ok((hex::encode(home), receive_address(self.desk.net, wallet), have))
    }

    async fn held(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Vec<u64>), Refused> {
        let asset = id(&req.asset)?;
        let homes = all_ids(&req.homes, SHARES as usize, "addresses")?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let at = req.at.unwrap_or(peak);
        Ok((at, self.counted(client, asset, &homes, at, peak).await?))
    }

    /// The same after a block of its own for each of them, `req.ats`, as far as
    /// it can be told now. (Anybody can have the page ask about any wallet, and
    /// so none of them holds up the others.)
    async fn was(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Vec<Option<u64>>), Refused> {
        let asset = id(&req.asset)?;
        let homes = all_ids(&req.homes, SHARES as usize, "addresses")?;
        if homes.len() != req.ats.len() {
            return Err(Refused::new(OfferWhy::Refused, "name one block for each address"));
        }
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let then: Vec<(Bytes32, u32)> = homes.into_iter().zip(req.ats.iter().copied()).collect();
        Ok((peak, self.counts(client, asset, &then, peak).await?.into_iter().map(Result::ok).collect()))
    }

    /// How many units of `asset` lay at each of `homes` after the block `at`.
    /// (As of that one block for all of them, whatever else comes while they
    /// are asked for: what goes from one to another is counted once.)
    async fn counted(&self, client: &impl ChainAccess, asset: Bytes32, homes: &[Bytes32], at: u32, peak: u32) -> Result<Vec<u64>, Refused> {
        let then: Vec<(Bytes32, u32)> = homes.iter().map(|home| (*home, at)).collect();
        self.counts(client, asset, &then, peak).await?.into_iter().map(|units| units.map_err(chain_silent)).collect()
    }

    /// How many units of `asset` lay at each of these addresses after the block
    /// that stands with it, or why that cannot be told now.
    async fn counts(&self, client: &impl ChainAccess, asset: Bytes32, then: &[(Bytes32, u32)], peak: u32) -> Result<Vec<Result<u64, String>>, Refused> {
        let mut told: HashMap<(Bytes32, u32), Result<u64, String>> = HashMap::new();
        let mut others: Vec<(Bytes32, u32)> = Vec::new();
        for one @ (home, at) in then {
            match self.seen.held.get(&(asset, *home, *at)) {
                Some(units) => drop(told.insert(*one, Ok(units))),
                None if *at > peak => drop(told.insert(*one, Err(NOT_YET.to_string()))),
                None if others.contains(one) => {}
                None => others.push(*one),
            }
        }
        // All coins there first, and then whether they are units, so that
        // holders whose coins came out of one spend share the question.
        let mut there: Vec<((Bytes32, u32), Vec<CoinRecord>)> = Vec::new();
        for some in others.chunks(AT_ONCE) {
            let lists = some.iter().map(|(home, at)| listed(*at, |cursor| client.coin_records_by_puzzle_hash(lie_at(asset, *home), UNITS, true, cursor)));
            for (one, listed) in some.iter().zip(join_all(lists).await) {
                let (mut coins, partial) = listed?;
                coins.retain(|r| r.confirmed_block_index <= one.1 && !(r.spent && r.spent_block_index <= one.1));
                match whole(partial) {
                    Ok(()) => there.push((*one, coins)),
                    Err(no) => drop(told.insert(*one, Err(no.words))),
                }
            }
        }
        let real = self.real(client, asset, there.iter().flat_map(|(_, coins)| coins)).await?;
        for (one @ (home, at), coins) in there {
            let units = units_in(&coins, &real).map(|units| units.iter().map(|r| r.coin.amount).sum());
            if let (Ok(units), true) = (&units, is_deep(at, peak)) {
                self.seen.held.keep((asset, home, at), *units);
            }
            told.insert(one, units);
        }
        Ok(then.iter().map(|one| told[one].clone()).collect())
    }

    /// Which of `coins` are units of `asset`, by their ids, and which are not.
    /// All of them lie where such units would, but anybody can send other coins
    /// there. Units come out of units and out of nothing else, so the spend that
    /// made a coin tells. (It is missing for those that are too many to be
    /// looked into now, the last ones.)
    async fn real(&self, client: &impl ChainAccess, asset: Bytes32, coins: impl Iterator<Item = &CoinRecord> + Clone) -> Result<HashMap<Bytes32, bool>, Refused> {
        let mut units: HashMap<Bytes32, bool> = HashMap::new();
        let mut makers: Vec<(Bytes32, u32)> = Vec::new();
        let mut named: HashSet<Bytes32> = HashSet::new();
        for record in coins.clone() {
            let id = record.coin.coin_id();
            if let Some(known) = self.seen.units.get(&id) {
                units.insert(id, known);
            } else if named.insert(record.coin.parent_coin_info) {
                makers.push((record.coin.parent_coin_info, record.confirmed_block_index));
            }
        }
        makers.truncate(MOST_SPENDS);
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
                for coin in coins.clone().map(|r| r.coin).filter(|c| c.parent_coin_info == *maker) {
                    self.seen.units.keep(coin.coin_id(), real);
                    units.insert(coin.coin_id(), real);
                }
            }
        }
        Ok(units)
    }

    /// What units of `req.asset` were sold for, the last sales first, as far as
    /// it could be read now, and why that may not be all. (What goes through an
    /// offer is handed over in a coin of its own, and the spend that made it
    /// names the price: what the seller signed, or the puzzle of a lot.)
    async fn sales(&self, client: &impl ChainAccess, req: &SharesRequest) -> Result<(u32, Vec<Sale>, Option<String>), Refused> {
        let asset = id(&req.asset)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (mut handed, partial) = listed(peak, |cursor| client.coin_records_by_puzzle_hash(counter(asset), UNITS, true, cursor)).await?;
        handed.sort_by_key(|r| (std::cmp::Reverse(r.confirmed_block_index), r.coin.coin_id()));
        let mut more = whole(partial).err().map(|no| no.words);
        let (mut sales, mut left) = (Vec::new(), MOST_SPENDS);
        for some in handed.chunks(AT_ONCE) {
            if sales.len() >= MOST_SALES {
                break;
            }
            let unread: Vec<&CoinRecord> = some.iter().filter(|r| self.seen.sales.get(&r.coin.coin_id()).is_none()).take(left).collect();
            left -= unread.len();
            let mut read: HashMap<Bytes32, Option<Sale>> = unread.iter().map(|r| r.coin.coin_id()).zip(self.sold(client, asset, &unread).await?).collect();
            for record in some {
                let id = record.coin.coin_id();
                match self.seen.sales.get(&id).or_else(|| read.remove(&id)) {
                    Some(sale) => {
                        if is_deep(record.confirmed_block_index, peak) {
                            self.seen.sales.keep(id, sale);
                        }
                        sales.extend(sale);
                    }
                    None => more = Some("the chain has more sales than can be read at once: try again".to_string()),
                }
            }
        }
        sales.truncate(MOST_SALES);
        Ok((peak, sales, more))
    }

    /// What was paid for each of `handed`, coins that somebody put on the
    /// counter: None for one that nobody sold.
    async fn sold(&self, client: &impl ChainAccess, asset: Bytes32, handed: &[&CoinRecord]) -> Result<Vec<Option<Sale>>, Refused> {
        if handed.is_empty() {
            return Ok(Vec::new());
        }
        let (makers, judged) = records_named(client, handed.iter().map(|r| r.coin.parent_coin_info).collect()).await.map_err(chain_silent)?;
        let read = |r: &CoinRecord| {
            let (maker, height, units) = (makers.get(&r.coin.parent_coin_info).map(|r| r.coin), r.confirmed_block_index, r.coin.amount);
            async move {
                let Some(maker) = maker else {
                    // (What a block pays its farmer comes out of no coin.)
                    return if judged.is_some_and(|judged| judged < height) { Err(chain_silent("a coin is missing")) } else { Ok(None) };
                };
                let spend = fetch_coin_spend(client, maker.coin_id(), height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
                let Some(Sold { price, .. }) = crate::chia_offer::sold(maker, &spend, asset).filter(|sold| sold.units == units) else {
                    return Ok(None);
                };
                let at = client.block_time(height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a block with a spend in it shows no time"))?;
                Ok(Some(Sale { height, at, units, price }))
            }
        };
        join_all(handed.iter().map(|r| read(r))).await.into_iter().collect()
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
        let (asset, to) = (id(&req.asset)?, address(self.desk.net, &req.to)?);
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
        named(&req.company, "company")?;
        if !proof::is_name(&req.who) {
            return Err(Refused::new(OfferWhy::Refused, format!("{:?} is no player", req.who)));
        }
        Ok(proof::signed(self.desk.net, wallet, &req.company, &req.who))
    }

    fn proven(&self, req: &SharesRequest) -> Result<Vec<Option<String>>, Refused> {
        named(&req.company, "company")?;
        if req.claims.len() > SHARES as usize {
            return Err(Refused::new(OfferWhy::Refused, format!("name {SHARES} claims at most")));
        }
        Ok(req.claims.iter().map(|claim| proof::address_of(self.desk.net, &req.company, claim).map(hex::encode)).collect())
    }
}

/// The coin of the wallet that something is made out of.
struct From {
    coin: Coin,
    /// The height it was seen confirmed at.
    seen_at: Option<u32>,
}

impl From {
    /// …as the lease parks it.
    fn parked(&self) -> ParkedInput {
        ParkedInput { coin_id: self.coin.coin_id(), seen_at: self.seen_at }
    }
}

/// Units on their way to an address.
struct Parcel {
    asset: Bytes32,
    to: Bytes32,
    purse: Purse,
    fee: u64,
    inputs: Vec<ParkedInput>,
}

const NOT_YET: &str = "the chain's nodes have not come to that block yet";

/// Those of `coins` that are units, by what [`Shares::real`] found, or why that
/// cannot be told of all of them yet.
fn units_in<'a>(coins: &'a [CoinRecord], real: &HashMap<Bytes32, bool>) -> Result<Vec<&'a CoinRecord>, String> {
    let mut units = Vec::new();
    for record in coins {
        match real.get(&record.coin.coin_id()) {
            Some(true) => units.push(record),
            Some(false) => {}
            None => return Err("the chain has more coins there than can be looked into at once: try again".to_string()),
        }
    }
    Ok(units)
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
            return Err(chain_silent(NOT_YET));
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

/// Where `to` is: a wallet's address as people pass it on (`txch1…`), or what
/// lies behind it (hex).
fn address(net: ChiaNet, to: &str) -> Result<Bytes32, Refused> {
    parse_hex32(to).or_else(|| address_to_puzzle_hash(net, to.trim()).ok()).ok_or_else(|| Refused::new(OfferWhy::Refused, format!("{to:?} is no address on {}", net.name())))
}

/// `Err` when the network takes more than the player was shown.
fn ensure_shown(fee: u64, req: &SharesRequest) -> Result<(), Refused> {
    if fee > req.fee {
        return Err(Refused::new(OfferWhy::Other, format!("the network takes {fee} mojos for it, more than you were shown")));
    }
    Ok(())
}
