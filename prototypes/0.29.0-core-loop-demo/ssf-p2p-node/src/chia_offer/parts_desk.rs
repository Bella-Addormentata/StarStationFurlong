//! The ops of `offer` with lots (parts.rs): where one is by now, buying a part
//! of it, and bringing the rest home.
//!
//! Nothing on the chain says "this lot is there now". What is known is the
//! coin that it began in. So it is followed from there: a sale names what was
//! bought, and its spend makes the next coin, up to the one that nobody has
//! spent. What lies deep enough is remembered ([`Trail`]).

use chia_bls::SecretKey;
use chia_protocol::{Bytes32, Coin};
use chia_sdk_driver::PartialOffer;
use futures_util::future::join_all;

use super::desk::{chain_silent, costs_more, is_deep, listed, sides, told, Desk, Refused, TAKE_SECS};
use super::form::{Purse, Side};
use super::kept::Own;
use super::parts::{own_coin, written_again, Lot, Step, LOT_FEE};
use super::*;
use crate::chia_chain::{ChainAccess, CoinRecord};
use crate::chia_faucet::records_named;
use crate::chia_publish::{our_puzzle_hash, ParkedInput};
use crate::chia_resolve::{created_coins, fetch_coin_spend};

/// How many lots are followed at the same time.
const AT_ONCE: usize = 8;

/// How many coins are looked into at one go that a forgotten lot may have
/// begun in. Anybody can have such coins listed under any address. Those that
/// were looked into are remembered, so the next look gets further.
pub(super) const MOST_SOUGHT: usize = 64;

/// Where the units of a lot lie that were not sold yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum At {
    /// In the seller's own coins: nobody has bought from it.
    Home,
    /// In the lot's own coin, which is there since this block.
    Apart(PartialOffer, u32),
    /// Nowhere: all are sold, the last of them in this block.
    Sold(u32),
    /// Back in the seller's wallet, since this block.
    Back(u32),
    /// The chain does not know the coins that it is made out of.
    Unknown,
}

/// The way that a lot has gone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Trail {
    pub(super) parts: Vec<Part>,
    pub(super) at: At,
}

impl Desk<'_> {
    /// Where `lot` is by now, and the height that the chain says so at.
    async fn follow(&self, client: &impl ChainAccess, lot: &Lot) -> Result<(Trail, u32), Refused> {
        let mut judged = client.peak_height().await.map_err(chain_silent)?;
        let mut trail = self.book.trail(&lot.id).unwrap_or(Trail { parts: Vec::new(), at: At::Home });
        if trail.at == At::Home {
            let (records, by) = self.records(client, &lot.coins).await?;
            judged = by.min(judged);
            let spent = |coin: &Coin| records.get(&coin.coin_id()).filter(|r| r.spent).map(|r| r.spent_block_index);
            if lot.coins.iter().any(|coin| !records.contains_key(&coin.coin_id())) {
                trail.at = At::Unknown;
            } else if let Some(height) = lot.coins.iter().filter_map(spent).min() {
                // (One that was not in the block of the first sale went
                // elsewhere, and there can be no first sale without it.)
                trail.at = match spent(&lot.lead) {
                    Some(sold) if lot.is_opened_by(&self.spend(client, lot.lead.coin_id(), sold).await?) => At::Apart(lot.first, sold),
                    _ => At::Back(height),
                };
            }
        }
        while let At::Apart(at, _) = trail.at {
            let id = at.coin.coin_id();
            let (records, by) = records_named(client, vec![id]).await.map_err(chain_silent)?;
            judged = by.map_or(judged, |by| by.min(judged));
            // (A node that is behind the one that told of the sale.)
            let record = records.get(&id).ok_or_else(|| chain_silent("a coin is missing"))?;
            if !record.spent {
                break;
            }
            let height = record.spent_block_index;
            trail.at = match lot.step(&at, &self.spend(client, id, height).await?).map_err(chain_silent)? {
                Step::Back => At::Back(height),
                Step::Sold { units, price, handed, rest } => {
                    let coin = self.arrived(client, lot, handed, height).await?.map(hex::encode);
                    trail.parts.push(Part { amount: units, cost: price, height, landing: false, coin });
                    rest.map_or(At::Sold(height), |rest| At::Apart(rest, height))
                }
            };
            // (Without a wallet nobody knows whether it was us who bought.)
            if is_deep(height, judged) && self.wallet.is_some() {
                self.book.remember(&lot.id, &trail);
            }
        }
        Ok((trail, judged))
    }

    async fn spend(&self, client: &impl ChainAccess, coin: Bytes32, height: u32) -> Result<crate::chia_chain::PuzzleAndSolution, Refused> {
        fetch_coin_spend(client, coin, height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))
    }

    /// The coin that came to this wallet out of `handed`, which a sale handed
    /// over in the block at `height`, if it was this one that bought.
    async fn arrived(&self, client: &impl ChainAccess, lot: &Lot, handed: Coin, height: u32) -> Result<Option<Bytes32>, Refused> {
        let Some(wallet) = self.wallet else {
            return Ok(None);
        };
        let home = lot.give.puzzle_hash_at(our_puzzle_hash(wallet));
        // (Another program may hand over in another way: then it was not us.)
        let Some(spend) = fetch_coin_spend(client, handed.coin_id(), height).await.map_err(chain_silent)? else {
            return Ok(None);
        };
        let came = created_coins(&spend)?.into_iter().find(|out| out.puzzle_hash == home);
        Ok(came.map(|out| Coin::new(handed.coin_id(), out.puzzle_hash, out.amount).coin_id()))
    }

    /// The word on each of `lots`, in their order.
    pub(super) async fn lots_seen(&self, client: &impl ChainAccess, lots: &[&Lot]) -> Vec<Result<OfferSeen, Refused>> {
        let mut seen = Vec::with_capacity(lots.len());
        for some in lots.chunks(AT_ONCE) {
            seen.extend(join_all(some.iter().map(|lot| self.lot_seen(client, lot))).await);
        }
        seen
    }

    async fn lot_seen(&self, client: &impl ChainAccess, lot: &Lot) -> Result<OfferSeen, Refused> {
        let (mut trail, judged) = self.follow(client, lot).await?;
        let is_landing = |height: u32| judged < height.saturating_add(PAID_BLOCKS);
        for part in &mut trail.parts {
            part.landing = is_landing(part.height);
        }
        // (No block can open it any more: the first sale has the same end.)
        let ended = (self.now)() >= lot.ends.saturating_add(ENDED_SECS);
        let (word, height) = match trail.at {
            At::Sold(height) if is_landing(height) => (OfferWord::Landing, Some(height)),
            At::Sold(height) => (OfferWord::Paid, Some(height)),
            At::Home | At::Apart(..) if ended => (OfferWord::Ended, None),
            At::Home | At::Apart(..) => (OfferWord::Open, None),
            // Not sold: ended is ended, wherever its coins went since.
            At::Back(_) if ended && trail.parts.is_empty() => (OfferWord::Ended, None),
            At::Back(height) => (OfferWord::Back, Some(height)),
            At::Unknown => (OfferWord::Unknown, None),
        };
        let over = match trail.at {
            At::Sold(height) | At::Back(height) => is_deep(height, judged),
            At::Home => ended,
            At::Apart(..) | At::Unknown => false,
        };
        if over {
            self.book.is_over(&lot.id);
        }
        let apart = match trail.at {
            At::Apart(at, _) => Some(at.coin.coin_id()),
            _ => None,
        };
        let there = apart.or((trail.at == At::Home).then(|| lot.lead.coin_id()));
        Ok(OfferSeen {
            id: lot.id.clone(),
            word,
            moving: there.is_some_and(|coin| self.lease.is_sending(&coin)) || (word == OfferWord::Back && height.is_some_and(is_landing)),
            got: trail.parts.iter().any(|part| part.coin.is_some()),
            height,
            terms: lot.terms(),
            left: Some(left_of(lot, &trail)),
            apart: apart.map(hex::encode),
            parts: Some(trail.parts),
            text: None,
        })
    }

    /// Find what is left of lots of `wallet`'s that the book does not know:
    /// they were made with the same 24 words on another computer, or the file
    /// with their texts is gone. The chain leads there: the coin that a lot
    /// began in is listed under its seller's address, and what is left lies
    /// where that one did. Looked for in every run, until all of that was seen
    /// once.
    pub(super) async fn find_lots(&self, client: &impl ChainAccess, wallet: &SecretKey) -> Result<(), Refused> {
        let us = our_puzzle_hash(wallet);
        if self.book.is_searched(us) {
            return Ok(());
        }
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (records, partial) = listed(peak, |cursor| client.coin_records_by_hint(us, None, true, cursor)).await?;
        let known: Vec<Coin> = self.book.own().iter().filter(|own| own.lot).filter_map(|own| Lot::read(&own.text).ok()).map(|lot| lot.first.coin).collect();
        // (The first sale was in the block that made the coin. What else comes
        // to a wallet lies there for a while.)
        let is_it = |r: &CoinRecord| r.spent_block_index == r.confirmed_block_index;
        let mut firsts: Vec<CoinRecord> = records.into_iter().filter(|r| is_it(r) && !known.contains(&r.coin) && !self.book.is_sought(&r.coin.coin_id())).collect();
        firsts.sort_by_key(|r| (std::cmp::Reverse(r.confirmed_block_index), r.coin.coin_id()));
        let mut is_all = !partial && firsts.len() <= MOST_SOUGHT;
        for some in firsts[..firsts.len().min(MOST_SOUGHT)].chunks(AT_ONCE) {
            for (first, lot) in some.iter().zip(join_all(some.iter().map(|first| self.lot_again(client, first))).await) {
                match lot {
                    Ok(lot) => self.book.found(lot, first.coin.coin_id()),
                    Err(_) => is_all = false,
                }
            }
        }
        if is_all {
            self.book.searched(us);
        }
        Ok(())
    }

    /// The lot that began in the coin `first`, which is listed under this
    /// wallet's address, if it is one and something is left of it.
    async fn lot_again(&self, client: &impl ChainAccess, first: &CoinRecord) -> Result<Option<Own>, Refused> {
        let (coin, height) = (first.coin, first.spent_block_index);
        let (there, partial) = listed(height, |cursor| client.coin_records_by_puzzle_hash(coin.puzzle_hash, 0, true, cursor)).await?;
        if !partial && there.iter().all(|r| r.spent) {
            return Ok(None);
        }
        let Some(first) = own_coin(coin, &self.spend(client, coin.coin_id(), height).await?) else {
            return Ok(None);
        };
        let (records, _) = records_named(client, vec![coin.parent_coin_info]).await.map_err(chain_silent)?;
        let lead = records.get(&coin.parent_coin_info).ok_or_else(|| chain_silent("a coin is missing"))?.coin;
        let spend = self.spend(client, lead.coin_id(), height).await?;
        // (One that somebody else made is none that can be read: a lot is
        // listed under the address that it pays, and that is the one whose
        // coins it was made out of.)
        let Ok((text, lot)) = written_again(&first, lead, &spend).and_then(|text| Lot::read(&text).map(|lot| (text, lot))) else {
            return Ok(None);
        };
        let (trail, _) = self.follow(client, &lot).await?;
        Ok(matches!(trail.at, At::Apart(..)).then(|| Own { text, coins: Vec::new(), ends: lot.ends, lot: true }))
    }

    /// The lot's own coin if it is there, how many units are left, and how
    /// many parts were sold before. `Err` unless some can still be bought.
    async fn standing_lot(&self, client: &impl ChainAccess, lot: &Lot) -> Result<(Option<PartialOffer>, u64, usize), Refused> {
        let (trail, _) = self.follow(client, lot).await?;
        let gone = |words: &str| Err(Refused::new(OfferWhy::Gone, words));
        let ended = lot.ends < (self.now)().saturating_add(TAKE_SECS);
        match trail.at {
            At::Sold(_) => gone("all of it has been bought"),
            At::Back(_) => gone("whoever made this offer has taken it back"),
            At::Unknown => gone("the chain does not know the coins of this offer"),
            _ if ended => gone("this offer has ended"),
            // (Another program lets somebody leave as few as that.)
            At::Apart(at, _) if at.coin.amount < lot.least => gone("fewer of it are left than a buyer has to take"),
            At::Home => Ok((None, lot.give.amount, 0)),
            At::Apart(at, _) => Ok((Some(at), at.coin.amount, trail.parts.len())),
        }
    }

    /// What the lot `req.text` says and how much of it is left, once it was
    /// found that some can still be bought. With a `part`: what that costs, and
    /// the network's fee for it. Of this wallet's own: the fee for bringing
    /// what is left home.
    pub(super) async fn check_lot(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<OfferRead, Refused> {
        let lot = Lot::read(&req.text)?;
        let own = self.wallet.is_some_and(|wallet| lot.is_of(wallet));
        let read = OfferRead { id: lot.id.clone(), terms: lot.terms(), own, text: None, fee: None, left: None, cost: None };
        if let (Some(wallet), true) = (self.wallet, own) {
            let (trail, _) = self.follow(client, &lot).await?;
            self.ensure_there(&lot, &trail)?;
            let fee = match self.way_home(client, wallet, &lot, &trail).await {
                Ok(way) => way.fee,
                Err(no) if matches!(no.why, OfferWhy::Empty | OfferWhy::Busy | OfferWhy::Short) => way_home_fee(&lot, &trail),
                Err(no) => return Err(no),
            };
            return Ok(OfferRead { fee: Some(fee), left: Some(left_of(&lot, &trail)), ..read });
        }
        let (at, left, _) = self.standing_lot(client, &lot).await?;
        lot.tried(self.net, client.peak_height().await.map_err(chain_silent)?, at)?;
        if req.part == 0 {
            return Ok(OfferRead { left: Some(left), ..read });
        }
        ensure_part(&lot, req.part, left)?;
        let cost = lot.price_of(req.part).ok_or_else(|| Refused::new(OfferWhy::Refused, "that costs too much"))?;
        let fee = match self.wallet {
            None => None,
            Some(wallet) => match self.purchase(client, wallet, &lot, at.is_some(), cost).await {
                Ok((_, fee, _)) => Some(fee),
                Err(no) if matches!(no.why, OfferWhy::Empty | OfferWhy::Busy | OfferWhy::Short) => Some(lot.fee(at.is_some(), 1)),
                Err(no) => return Err(no),
            },
        };
        Ok(OfferRead { fee, left: Some(left), cost: Some(cost), ..read })
    }

    /// What `wallet` puts into buying a part of `lot` that costs `cost`: as in
    /// `payment`.
    async fn purchase(&self, client: &impl ChainAccess, wallet: &SecretKey, lot: &Lot, opened: bool, cost: u64) -> Result<(Purse, u64, Vec<ParkedInput>), Refused> {
        // (Each of our coins pays its own fee on top.)
        let (coins, inputs) = self.coins(client, wallet, cost.saturating_add(lot.fee(opened, 0))).await?;
        let fee = lot.fee(opened, coins.len());
        Ok((Purse { coins, units: Vec::new() }, fee, inputs))
    }

    /// Buy `req.give` for `req.want` out of the lot `req.text`.
    pub(super) async fn take_part(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<(OfferSent, Option<String>), Refused> {
        let wallet = self.wallet()?;
        let (part, cost) = sides(req)?;
        let lot = Lot::read(&req.text)?;
        if part.asset != lot.give.asset || cost.asset.is_some() || lot.price_of(part.amount) != Some(cost.amount) {
            return Err(Refused::new(OfferWhy::Other, "this offer is not the one that you were shown"));
        }
        if lot.is_of(wallet) {
            return Err(Refused::new(OfferWhy::Refused, "this offer is your own: take it back instead"));
        }
        let _gate = self.turn(client).await?;
        let (at, left, after) = self.standing_lot(client, &lot).await?;
        if self.lease.is_sending(&at.map_or(lot.lead, |at| at.coin).coin_id()) {
            return Err(Refused::new(OfferWhy::Busy, "you are buying from this offer already"));
        }
        ensure_part(&lot, part.amount, left)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (purse, fee, inputs) = self.purchase(client, wallet, &lot, at.is_some(), cost.amount).await?;
        if fee > req.fee {
            return Err(costs_more(fee));
        }
        let last = peak.saturating_add(crate::chia_pay::PAY_WINDOW_BLOCKS);
        let taken = lot.bought(self.net, wallet, purse, at, part.amount, fee, peak, last)?;
        let unanswered = self.send(client, wallet, taken.bundle, inputs).await?;
        println!("⛓️🤝 offer: buying {} out of {}, fee {fee}{}", part.amount, lot.id, told(&unanswered));
        Ok((OfferSent { coin: hex::encode(taken.got.coin_id()), goods: part.goods(), fee: taken.fee, after: Some(after) }, unanswered))
    }

    /// The coin that has to be spent to bring what is left of this wallet's
    /// own `lot` home. `Err`: there is nothing to bring.
    fn ensure_there(&self, lot: &Lot, trail: &Trail) -> Result<Bytes32, Refused> {
        let words = match trail.at {
            At::Apart(at, _) => return Ok(at.coin.coin_id()),
            At::Home if (self.now)() < lot.ends.saturating_add(ENDED_SECS) => return Ok(lot.lead.coin_id()),
            At::Home => "this offer has ended: its coins are free again",
            At::Sold(_) => "all of it has been bought",
            At::Back(_) => "this offer was taken back already",
            At::Unknown => "the chain does not know the coins of this offer",
        };
        Err(Refused::new(OfferWhy::Gone, words))
    }

    /// What brings what is left of `lot`, `wallet`'s own, home, once it lies
    /// in a coin of its own or before.
    async fn way_home(&self, client: &impl ChainAccess, wallet: &SecretKey, lot: &Lot, trail: &Trail) -> Result<WayHome, Refused> {
        match trail.at {
            At::Apart(at, since) => {
                let (coins, mut inputs) = self.fee_coins(client, wallet, LOT_FEE).await?;
                let fee = LOT_FEE + super::form::COIN_FEE * coins.len() as u64;
                inputs.push(ParkedInput { coin_id: at.coin.coin_id(), seen_at: Some(since) });
                Ok(WayHome { fee, rest: Some((at, Purse { coins, units: Vec::new() }, inputs)) })
            }
            _ => {
                let (records, _) = self.records(client, &lot.coins).await?;
                let (_, fee, _) = self.homeward(client, wallet, &lot.give, &lot.coins, &records).await?;
                Ok(WayHome { fee, rest: None })
            }
        }
    }

    /// Bring what is left of this wallet's own lot `req.text` home: nobody can
    /// buy from it any more then.
    pub(super) async fn lot_back(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<(OfferSent, Option<String>), Refused> {
        let wallet = self.wallet()?;
        let lot = Lot::read(&req.text)?;
        if !lot.is_of(wallet) {
            return Err(Refused::new(OfferWhy::Refused, "this offer is not yours"));
        }
        let _gate = self.turn(client).await?;
        let (trail, _) = self.follow(client, &lot).await?;
        let there = self.ensure_there(&lot, &trail)?;
        if self.lease.is_sending(&there) {
            return Err(Refused::new(OfferWhy::Busy, "you are taking this offer back already"));
        }
        let way = self.way_home(client, wallet, &lot, &trail).await?;
        let Some((at, purse, inputs)) = way.rest else {
            let (records, _) = self.records(client, &lot.coins).await?;
            return self.bring_home(client, wallet, &lot.id, &lot.give, &lot.coins, &records, req.fee).await;
        };
        if way.fee > req.fee {
            return Err(costs_more(way.fee));
        }
        let (bundle, comes) = lot.rest_back(self.net, wallet, at, purse, way.fee)?;
        let unanswered = self.send(client, wallet, bundle, inputs).await?;
        println!("⛓️🤝 offer: taking the rest of {} back, fee {}{}", lot.id, way.fee, told(&unanswered));
        let goods = Side { asset: lot.give.asset, amount: comes.amount }.goods();
        Ok((OfferSent { coin: hex::encode(comes.coin_id()), goods, fee: way.fee, after: None }, unanswered))
    }
}

/// What it takes to bring the rest of a lot home.
struct WayHome {
    fee: u64,
    /// Once it lies in a coin of its own: that, what pays, and each as the
    /// lease parks it.
    rest: Option<(PartialOffer, Purse, Vec<ParkedInput>)>,
}

/// The fee for it where the wallet has nothing to pay it with: with one coin.
fn way_home_fee(lot: &Lot, trail: &Trail) -> u64 {
    let units = if matches!(trail.at, At::Apart(..)) { LOT_FEE } else { super::form::UNIT_FEE * lot.coins.len() as u64 };
    units + super::form::COIN_FEE
}

/// How many units of `lot` are left to buy, or to take back.
fn left_of(lot: &Lot, trail: &Trail) -> u64 {
    match trail.at {
        At::Home => lot.give.amount,
        At::Apart(at, _) => at.coin.amount,
        At::Back(_) if trail.parts.is_empty() => lot.give.amount,
        At::Back(_) => lot.give.amount - trail.parts.iter().map(|part| part.amount).sum::<u64>(),
        At::Sold(_) | At::Unknown => 0,
    }
}

/// `Err` unless `units` can be bought out of the `left` ones of `lot`.
fn ensure_part(lot: &Lot, units: u64, left: u64) -> Result<(), Refused> {
    if lot.has_part(units, left) {
        return Ok(());
    }
    if units < lot.least {
        return Err(Refused::new(OfferWhy::Refused, format!("a buyer takes {} at least", lot.least)));
    }
    let words = if units > left { format!("only {left} are left") } else { format!("of the {left} that are left, that would leave fewer than the {} that a buyer has to take", lot.least) };
    Err(Refused { why: OfferWhy::Fewer, reach: Some(left), words })
}
