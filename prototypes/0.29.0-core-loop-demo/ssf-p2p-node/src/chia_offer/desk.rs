//! The ops of `offer` (../chia_offer.rs) with the wallet and the chain:
//! making an offer, looking one over, taking it, taking one's own back, and
//! what became of them.

use std::collections::HashMap;
use std::future::Future;

use anyhow::Result;
use chia_bls::SecretKey;
use chia_protocol::{Bytes32, Coin, SpendBundle};
use chia_sdk_driver::{Cat, CatInfo};

use super::form::{called_back, ensure_trade, made, units_of, Offered, Purse, Side, COIN_FEE, MAX_SELLER_COINS, UNIT_FEE};
use super::kept::{Book, Own, MAX_STANDING};
use super::parts::Lot;
use super::*;
use crate::chia_chain::{ChainAccess, ChainError, CoinListing, CoinRecord, PagedRecords};
use crate::chia_faucet::{give_reach, pick_give_coins, records_named, unspent_at, wallet_view_on, FaucetCoin, WalletView, MAX_FAUCET_PAGES};
use crate::chia_publish::{our_puzzle_hash, push_parked_with, refusal_names, refusal_waits, ParkedInput, Payer, PushError, WalletLease};
use crate::chia_resolve::{created_coins, fetch_coin_spend, LeaseWord};

/// How deep in the chain something lies before it is remembered: no block that
/// deep is ever taken back.
const KEPT_BLOCKS: u32 = 32;

pub(crate) fn is_deep(height: u32, peak: u32) -> bool {
    peak >= height.saturating_add(KEPT_BLOCKS)
}

/// How long an offer still has to stand to be taken: a spend that goes out
/// now is in a block a minute or so later.
pub(super) const TAKE_SECS: u64 = 2 * 60;

/// The most coins of units that go into taking one offer, or to one address.
/// Each is asked where it comes from first ([`Desk::unit`]), one after the
/// other.
pub(crate) const MAX_UNIT_COINS: usize = 16;

/// How many coins that only look like units are passed over for one spend.
/// Anybody can send a wallet such coins, and only the chain can tell.
const MAX_FALSE_UNITS: usize = 32;

/// Why an op did nothing: the kind for the page, and the words.
#[derive(Debug)]
pub(crate) struct Refused {
    pub(crate) why: OfferWhy,
    pub(crate) reach: Option<u64>,
    pub(crate) words: String,
}

impl Refused {
    pub(crate) fn new(why: OfferWhy, words: impl Into<String>) -> Self {
        Self { why, reach: None, words: words.into() }
    }

    pub(crate) fn short(reach: u128, words: String) -> Self {
        Self { why: OfferWhy::Short, reach: Some(u64::try_from(reach).unwrap_or(u64::MAX).min(MOST_AMOUNT)), words }
    }
}

impl From<anyhow::Error> for Refused {
    fn from(e: anyhow::Error) -> Self {
        Refused::new(OfferWhy::Refused, format!("{e:#}"))
    }
}

/// The player was told that it costs less.
pub(super) fn costs_more(fee: u64) -> Refused {
    Refused::new(OfferWhy::Other, format!("the network takes {fee} mojos for it by now, more than you were shown"))
}

/// The chain did not answer a question that nothing can be done without.
pub(crate) fn chain_silent(e: impl std::fmt::Display) -> Refused {
    let words = e.to_string();
    Refused::new(OfferWhy::Chain, if words.starts_with("the chain") { words } else { format!("the chain could not be asked: {words}") })
}

/// An offer of either kind, as it was read.
#[derive(Clone)]
pub(super) enum Said {
    Whole(Box<Offered>),
    Lot(Box<Lot>),
}

impl Said {
    /// None: the text is no offer.
    pub(super) fn read(offer: &str) -> Option<Self> {
        if text::is_in_parts(offer) {
            Lot::read(offer).ok().map(|lot| Said::Lot(Box::new(lot)))
        } else {
            Offered::read(offer).ok().map(|offered| Said::Whole(Box::new(offered)))
        }
    }
}

/// Where this node makes, takes and looks at offers.
pub(crate) struct Desk<'a> {
    pub(crate) net: ChiaNet,
    /// None: no wallet is on, and offers can only be looked at.
    pub(crate) wallet: Option<&'a SecretKey>,
    pub(crate) no_wallet: &'a (dyn Fn() -> String + Sync),
    pub(crate) lease: &'a WalletLease,
    pub(crate) book: &'a Book,
    /// The time, unix seconds.
    pub(crate) now: &'a (dyn Fn() -> u64 + Sync),
}

impl Desk<'_> {
    pub(super) async fn answer(&self, client: &impl ChainAccess, req: &OfferRequest) -> OfferReply {
        let done = OfferReply { op: req.op.clone(), ok: true, net: self.net.id().to_string(), ..OfferReply::default() };
        let result = match req.op.as_str() {
            "weigh" => self.weigh(client, req).await.map(|holds| OfferReply { holds: Some(holds), ..done }),
            "make" => self.make(client, req).await.map(|(offer, holds)| OfferReply { offer: Some(offer), holds: Some(holds), ..done }),
            "check" => self.check(client, req).await.map(|offer| OfferReply { offer: Some(offer), ..done }),
            "take" => self.take(client, req).await.map(|(sent, unanswered)| OfferReply { sent: Some(sent), unanswered, ..done }),
            "back" => self.back(client, req).await.map(|(sent, unanswered)| OfferReply { sent: Some(sent), unanswered, ..done }),
            "look" => self.look(client, req).await.map(|seen| OfferReply { seen: Some(seen), ..done }),
            "splash" => Ok(OfferReply { splash: Some(self.splash(req).await), ..done }),
            "show" => self.show(req).await.map(|splash| OfferReply { splash: Some(splash), ..done }),
            "heard" => self.heard(req).map(|outside| OfferReply { outside: Some(outside), ..done }),
            other => Err(Refused::new(OfferWhy::Refused, format!("unknown offer op {other:?}"))),
        };
        result.unwrap_or_else(|no| OfferReply { reach: no.reach, ..OfferReply::fail(self.net, &req.op, no.why, no.words) })
    }

    pub(crate) fn wallet(&self) -> Result<&SecretKey, Refused> {
        self.wallet.ok_or_else(|| Refused::new(OfferWhy::Off, (self.no_wallet)()))
    }

    /// Wait until no other spend of the wallet is being put together, and
    /// keep it so until the answer is let go. What became of the earlier ones
    /// is asked first.
    pub(crate) async fn turn(&self, client: &impl ChainAccess) -> Result<tokio::sync::MutexGuard<'_, ()>, Refused> {
        let gate = self.lease.lock().await;
        self.lease.ensure_open().map_err(anyhow::Error::from)?;
        self.lease.reconcile(client).await;
        Ok(gate)
    }

    /// Whether the offer is this wallet's own: it is made out of its coins.
    /// (Anybody can write one that pays into it.)
    fn is_ours(&self, offered: &Offered) -> bool {
        self.wallet.is_some_and(|wallet| {
            let home = offered.give.puzzle_hash_at(our_puzzle_hash(wallet));
            offered.coins.iter().all(|coin| coin.puzzle_hash == home)
        })
    }

    async fn weigh(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<u64, Refused> {
        let _gate = self.turn(client).await?;
        Ok(self.stock(client, req).await?.holds)
    }

    /// What an offer of `req.give` for `req.want`, up to `req.ends`, is made
    /// out of. The caller holds the lease's gate.
    async fn stock(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<Stock, Refused> {
        let wallet = self.wallet()?;
        let (give, want) = sides(req)?;
        ensure_trade(&give, &want)?;
        if req.least > 0 {
            super::parts::ensure_lot(give, want, req.least)?;
        }
        let now = (self.now)();
        if req.ends < now + LEAST_OFFER_SECS || req.ends > now + MOST_OFFER_SECS {
            let words = format!("an offer stands for {} minutes at least and {} days at most", LEAST_OFFER_SECS / 60, MOST_OFFER_SECS / 86_400);
            return Err(Refused::new(OfferWhy::Refused, words));
        }
        if self.standing(client, now).await? >= MAX_STANDING {
            return Err(Refused::new(OfferWhy::Refused, format!("{MAX_STANDING} offers of yours stand already")));
        }
        let purse = match give.asset {
            None => {
                let view = self.view(client, wallet).await?;
                let Some(coins) = pick(&view.spendable, give.amount, MAX_SELLER_COINS) else {
                    whole(view.partial)?;
                    let words = format!("your wallet can offer less than that right now, out of {MAX_SELLER_COINS} coins at most");
                    return Err(Refused::short(reach(&view.spendable, MAX_SELLER_COINS), words));
                };
                Purse { coins, units: Vec::new() }
            }
            Some(asset) => Purse { coins: Vec::new(), units: self.units(client, wallet, asset, give.amount, MAX_SELLER_COINS).await?.0 },
        };
        let holds = purse.all().iter().map(|c| u128::from(c.amount)).sum::<u128>().min(u128::from(MOST_AMOUNT)) as u64;
        Ok(Stock { give, want, purse, holds })
    }

    /// Make an offer of `req.give` for `req.want`, up to `req.ends`, and lock
    /// the coins that lie in it. Nothing goes to the chain.
    async fn make(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<(OfferRead, u64), Refused> {
        let wallet = self.wallet()?;
        let _gate = self.turn(client).await?;
        let Stock { give, want, purse, holds } = self.stock(client, req).await?;
        if holds > req.holds {
            return Err(Refused::new(OfferWhy::Other, format!("{holds} of it would lie still for it by now, more than you were shown")));
        }
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let coins = purse.all();
        // What leaves this node is what it would take from others.
        let (text, read) = if req.least > 0 {
            let text = super::parts::made(self.net, wallet, purse, give, want, req.least, req.ends)?;
            let lot = Lot::read(&text)?;
            lot.tried(self.net, peak, None)?;
            (text, OfferRead { id: lot.id.clone(), terms: lot.terms(), own: true, text: None, fee: None, left: None, cost: None })
        } else {
            let text = made(self.net, wallet, purse, give, want, req.ends)?;
            let offered = Offered::read(&text)?;
            offered.tried(self.net, peak)?;
            (text, read_out(&offered, true))
        };
        let own = Own { text: text.clone(), coins: coins.iter().map(|c| hex::encode(c.coin_id())).collect(), ends: req.ends, lot: req.least > 0 };
        self.book
            .keep(self.lease, own, (self.now)())
            .map_err(|e| Refused::new(OfferWhy::Refused, format!("the offer could not be saved on this computer, so it was not made ({e})")))?;
        println!("⛓️🤝 offer: made one of {} coin(s), {}", coins.len(), read.id);
        Ok((OfferRead { text: Some(text), ..read }, holds))
    }

    /// How many of this node's offers can still be taken. The chain is asked
    /// only once that could be too many.
    async fn standing(&self, client: &impl ChainAccess, now: u64) -> Result<usize, Refused> {
        let own: Vec<Said> = self.book.own().iter().filter(|own| own.ends > now).filter_map(|own| Said::read(&own.text)).collect();
        if own.len() < MAX_STANDING {
            return Ok(own.len());
        }
        let mut standing = 0;
        for some in own.chunks(MAX_OFFERS_ASKED) {
            // (One that the chain gives no answer about may well be.)
            standing += self.all_seen(client, some).await?.iter().filter(|seen| seen.as_ref().is_none_or(|seen| seen.word == OfferWord::Open)).count();
        }
        Ok(standing)
    }

    /// What the offer `req.text` says, once it was found that it can be
    /// taken: by its own words, and by the chain's.
    async fn check(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<OfferRead, Refused> {
        if text::is_in_parts(&req.text) {
            return self.check_lot(client, req).await;
        }
        let offered = Offered::read(&req.text)?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let tried = offered.tried(self.net, peak)?;
        self.ensure_stands(client, &offered).await?;
        let own = self.is_ours(&offered);
        // Each coin that goes into it costs. Which ones do is known only here.
        let costs = match self.wallet {
            None => None,
            Some(wallet) if own => {
                let (records, _) = self.records(client, &offered.coins).await?;
                Some(self.homeward(client, wallet, &offered.give, &offered.coins, &records).await)
            }
            Some(wallet) => Some(self.payment(client, wallet, &offered).await),
        };
        let fee = match costs {
            Some(Ok((_, fee, _))) => fee,
            Some(Err(no)) if !matches!(no.why, OfferWhy::Empty | OfferWhy::Busy | OfferWhy::Short) => return Err(no),
            // (For the units that lie in it, and with one coin beside them.)
            _ if own => UNIT_FEE * offered.coins.len() as u64 + COIN_FEE,
            _ => tried.fee,
        };
        Ok(OfferRead { fee: Some(fee), ..read_out(&offered, own) })
    }

    /// `Err` unless the offer can still be taken.
    async fn ensure_stands(&self, client: &impl ChainAccess, offered: &Offered) -> Result<(), Refused> {
        let seen = self.seen(client, std::slice::from_ref(offered)).await?.remove(0)?;
        let words = match seen.word {
            OfferWord::Open if offered.ends.is_none_or(|end| end >= (self.now)().saturating_add(TAKE_SECS)) => return Ok(()),
            OfferWord::Open | OfferWord::Ended => "this offer has ended",
            OfferWord::Landing | OfferWord::Paid => "somebody has taken this offer",
            OfferWord::Back => "whoever made this offer has taken it back",
            OfferWord::Unknown => "the chain does not know the coins of this offer",
        };
        Err(Refused::new(OfferWhy::Gone, words))
    }

    /// Take the offer `req.text`, which the player was shown as `req.give`
    /// for `req.want`.
    async fn take(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<(OfferSent, Option<String>), Refused> {
        if text::is_in_parts(&req.text) {
            return self.take_part(client, req).await;
        }
        let wallet = self.wallet()?;
        let shown = sides(req)?;
        let offered = Offered::read(&req.text)?;
        if (offered.give, offered.want) != shown {
            return Err(Refused::new(OfferWhy::Other, "this offer is not the one that you were shown"));
        }
        if self.is_ours(&offered) {
            return Err(Refused::new(OfferWhy::Refused, "this offer is your own: take it back instead"));
        }
        let _gate = self.turn(client).await?;
        if self.lease.is_sending(&offered.lead.coin_id()) {
            return Err(Refused::new(OfferWhy::Busy, "you are taking this offer already"));
        }
        self.ensure_stands(client, &offered).await?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (purse, fee, inputs) = self.payment(client, wallet, &offered).await?;
        if fee > req.fee {
            return Err(costs_more(fee));
        }
        let taken = offered.taken(self.net, wallet, purse, fee, peak, peak.saturating_add(crate::chia_pay::PAY_WINDOW_BLOCKS))?;
        let unanswered = self.send(client, wallet, taken.bundle, inputs).await?;
        println!("⛓️🤝 offer: taking {}, fee {fee}{}", offered.id, told(&unanswered));
        let goods = Side { asset: offered.give.asset, amount: taken.got.amount }.goods();
        Ok((OfferSent { coin: hex::encode(taken.got.coin_id()), goods, fee: taken.fee, after: None }, unanswered))
    }

    /// What `wallet` puts into taking `offered`: its coins, the network's fee
    /// out of them, and each coin as the lease parks it.
    async fn payment(&self, client: &impl ChainAccess, wallet: &SecretKey, offered: &Offered) -> Result<(Purse, u64, Vec<ParkedInput>), Refused> {
        let Some(asset) = offered.want.asset else {
            // (Each of our coins pays its own fee on top.)
            let (coins, inputs) = self.coins(client, wallet, offered.want.amount.saturating_add(offered.fee(0, 0))).await?;
            let fee = offered.fee(coins.len(), 0);
            return Ok((Purse { coins, units: Vec::new() }, fee, inputs));
        };
        let (units, mut inputs) = self.units(client, wallet, asset, offered.want.amount, MAX_UNIT_COINS).await?;
        let fee = offered.fee(units.len(), 0);
        if offered.pays_the_fee() {
            return Ok((Purse { coins: Vec::new(), units }, fee, inputs));
        }
        let (coins, paying) = self.fee_coins(client, wallet, fee).await?;
        inputs.extend(paying);
        let fee = offered.fee(units.len(), coins.len());
        Ok((Purse { coins, units }, fee, inputs))
    }

    /// Take this wallet's own offer `req.text` back: its coins go to the
    /// wallet itself, whole, and nobody can take it from then on.
    async fn back(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<(OfferSent, Option<String>), Refused> {
        if text::is_in_parts(&req.text) {
            return self.lot_back(client, req).await;
        }
        let wallet = self.wallet()?;
        let offered = Offered::read(&req.text)?;
        if !self.is_ours(&offered) {
            return Err(Refused::new(OfferWhy::Refused, "this offer is not yours"));
        }
        let _gate = self.turn(client).await?;
        if self.lease.is_sending(&offered.lead.coin_id()) {
            return Err(Refused::new(OfferWhy::Busy, "you are taking this offer back already"));
        }
        let (records, judged) = self.records(client, &offered.coins).await?;
        match self.word(client, &offered, &records, judged).await?.word {
            OfferWord::Open => {}
            OfferWord::Landing | OfferWord::Paid => return Err(Refused::new(OfferWhy::Gone, "somebody has taken this offer")),
            OfferWord::Ended => return Err(Refused::new(OfferWhy::Gone, "this offer has ended: its coins are free again")),
            OfferWord::Back => return Err(Refused::new(OfferWhy::Gone, "this offer was taken back already")),
            OfferWord::Unknown => return Err(Refused::new(OfferWhy::Gone, "the chain does not know the coins of this offer")),
        }
        self.bring_home(client, wallet, &offered.id, &offered.give, &offered.coins, &records, req.fee).await
    }

    /// Send `coins`, `wallet`'s own that lie in the offer `id` of `give`, back
    /// to the wallet itself, for a fee of `most` at most: nobody can take the
    /// offer from then on. The caller holds the lease's gate.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn bring_home(
        &self,
        client: &impl ChainAccess,
        wallet: &SecretKey,
        id: &str,
        give: &Side,
        coins: &[Coin],
        records: &HashMap<Bytes32, CoinRecord>,
        most: u64,
    ) -> Result<(OfferSent, Option<String>), Refused> {
        let home = give.puzzle_hash_at(our_puzzle_hash(wallet));
        let (purse, fee, inputs) = self.homeward(client, wallet, give, coins, records).await?;
        if fee > most {
            return Err(costs_more(fee));
        }
        let held: u128 = coins.iter().map(|coin| u128::from(coin.amount)).sum();
        let returns = held - if give.asset.is_none() { u128::from(fee) } else { 0 };
        let bundle = called_back(self.net, wallet, purse, fee)?;
        let returns = bundle
            .coin_spends
            .iter()
            .filter_map(|spend| {
                let run = crate::chia_chain::PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() };
                let out = created_coins(&run).ok()?.into_iter().find(|out| out.puzzle_hash == home && u128::from(out.amount) == returns)?;
                Some(Coin::new(spend.coin.coin_id(), out.puzzle_hash, out.amount))
            })
            .next()
            .ok_or_else(|| Refused::new(OfferWhy::Refused, "its coins would not come back whole"))?;
        let unanswered = self.send(client, wallet, bundle, inputs).await?;
        println!("⛓️🤝 offer: taking {id} back, fee {fee}{}", told(&unanswered));
        let goods = Side { asset: give.asset, amount: returns.amount }.goods();
        Ok((OfferSent { coin: hex::encode(returns.coin_id()), goods, fee, after: None }, unanswered))
    }

    /// What goes into a spend that brings `lying`, `wallet`'s own coins of
    /// what an offer gives, back to it: as in [`Desk::payment`]. The coins
    /// themselves are as `records` has them.
    pub(super) async fn homeward(
        &self,
        client: &impl ChainAccess,
        wallet: &SecretKey,
        give: &Side,
        lying: &[Coin],
        records: &HashMap<Bytes32, CoinRecord>,
    ) -> Result<(Purse, u64, Vec<ParkedInput>), Refused> {
        let confirmed = |coin: &Coin| records.get(&coin.coin_id()).map(|r| r.confirmed_block_index);
        let mut inputs: Vec<ParkedInput> = lying.iter().map(|coin| ParkedInput { coin_id: coin.coin_id(), seen_at: confirmed(coin) }).collect();
        let Some(asset) = give.asset else {
            return Ok((Purse { coins: lying.to_vec(), units: Vec::new() }, COIN_FEE * lying.len() as u64, inputs));
        };
        let mut units = Vec::new();
        for coin in lying {
            let known = FaucetCoin { coin: *coin, confirmed_height: confirmed(coin).unwrap_or_default() };
            units.push(self.unit(client, wallet, asset, &known).await?.ok_or_else(|| Refused::new(OfferWhy::Refused, "its coins are no units"))?);
        }
        let fee = UNIT_FEE * units.len() as u64;
        let (coins, paying) = self.fee_coins(client, wallet, fee).await?;
        inputs.extend(paying);
        let fee = fee + COIN_FEE * coins.len() as u64;
        Ok((Purse { coins, units }, fee, inputs))
    }

    /// Park our coins and send the spend: `Some(why)` when the chain did not
    /// say whether it took it. The caller holds the lease's gate.
    pub(crate) async fn send(&self, client: &impl ChainAccess, wallet: &SecretKey, bundle: SpendBundle, inputs: Vec<ParkedInput>) -> Result<Option<String>, Refused> {
        match push_parked_with(self.lease, client, Payer::of(wallet), bundle, inputs).await {
            Ok(()) => Ok(None),
            Err(PushError::Unanswered(e)) => Ok(Some(format!("{e:#}"))),
            Err(PushError::Rejected(why)) if refusal_waits(&why).is_some() => Err(Refused::new(OfferWhy::Chain, PushError::Rejected(why).to_string())),
            Err(PushError::Rejected(why)) if too_late(&why) => {
                Err(Refused::new(OfferWhy::Gone, format!("somebody else was faster, and you paid nothing ({})", refusal_names(&why))))
            }
            Err(no) => Err(Refused::new(OfferWhy::Refused, no.to_string())),
        }
    }

    /// What became of the offers `req.offers`, in their order, or of this
    /// node's own. (Anybody can write anything on the market's board, so what
    /// is no offer holds up none of the others.)
    async fn look(&self, client: &impl ChainAccess, req: &OfferRequest) -> Result<Vec<Option<OfferSeen>>, Refused> {
        if req.offers.len() > MAX_OFFERS_ASKED {
            return Err(Refused::new(OfferWhy::Refused, format!("name {MAX_OFFERS_ASKED} offers at most")));
        }
        if !req.offers.is_empty() {
            let read: Vec<Option<Said>> = req.offers.iter().map(|text| Said::read(text)).collect();
            let offers: Vec<Said> = read.iter().flatten().cloned().collect();
            let mut seen = self.all_seen(client, &offers).await?.into_iter();
            return Ok(read.iter().map(|offered| offered.as_ref().and_then(|_| seen.next().flatten())).collect());
        }
        // (The book is read with the wallet, and would be empty without.)
        let wallet = self.wallet()?;
        // (What this does not find now, it looks for again the next time.)
        let _ = self.find_lots(client, wallet).await;
        let (mut texts, mut offers) = (Vec::new(), Vec::new());
        for own in self.book.own() {
            if let Some(offered) = Said::read(&own.text) {
                texts.push(own.text);
                offers.push(offered);
            }
        }
        let mut seen = Vec::with_capacity(offers.len());
        for some in offers.chunks(MAX_OFFERS_ASKED) {
            seen.extend(self.all_seen(client, some).await?);
        }
        Ok(seen.into_iter().zip(texts).filter_map(|(seen, text)| Some(Some(OfferSeen { text: Some(text), ..seen? }))).collect())
    }

    /// The word on each of `offers`, of both kinds, in their order. None: the
    /// chain gives no answer about that one, which keeps nobody from hearing
    /// of the others. `Err`: it gives none at all.
    async fn all_seen(&self, client: &impl ChainAccess, offers: &[Said]) -> Result<Vec<Option<OfferSeen>>, Refused> {
        let whole: Vec<Offered> = offers.iter().filter_map(|said| if let Said::Whole(offered) = said { Some((**offered).clone()) } else { None }).collect();
        let lots: Vec<&Lot> = offers.iter().filter_map(|said| if let Said::Lot(lot) = said { Some(&**lot) } else { None }).collect();
        let (mut whole, mut lots) = (self.seen(client, &whole).await?.into_iter(), self.lots_seen(client, &lots).await.into_iter());
        let words: Vec<_> = offers.iter().filter_map(|said| if let Said::Whole(_) = said { whole.next() } else { lots.next() }).collect();
        if !words.is_empty() && words.iter().all(Result::is_err) {
            client.peak_height().await.map_err(chain_silent)?;
        }
        Ok(words.into_iter().map(Result::ok).collect())
    }

    /// The word on each of `offers`, in their order.
    async fn seen(&self, client: &impl ChainAccess, offers: &[Offered]) -> Result<Vec<Result<OfferSeen, Refused>>, Refused> {
        let known: Vec<Option<OfferSeen>> = offers.iter().map(|o| self.book.settled(&o.id)).collect();
        let open: Vec<Offered> = offers.iter().zip(&known).filter(|(_, known)| known.is_none()).map(|(o, _)| o.clone()).collect();
        let coins: Vec<Coin> = open.iter().flat_map(|o| o.coins.clone()).collect();
        let (records, judged) = if open.is_empty() { Default::default() } else { self.records(client, &coins).await? };
        let mut seen = Vec::with_capacity(offers.len());
        for (offered, known) in offers.iter().zip(known) {
            seen.push(match known {
                Some(known) => Ok(known),
                None => self.word(client, offered, &records, judged).await,
            });
        }
        Ok(seen)
    }

    /// `coins`, the sellers', as the chain has them, and the height it says so
    /// at.
    pub(super) async fn records(&self, client: &impl ChainAccess, coins: &[Coin]) -> Result<(HashMap<Bytes32, CoinRecord>, u32), Refused> {
        let mut ids: Vec<Bytes32> = coins.iter().map(Coin::coin_id).collect();
        ids.sort();
        ids.dedup();
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (records, judged) = records_named(client, ids).await.map_err(chain_silent)?;
        Ok((records, judged.map_or(peak, |j| j.min(peak))))
    }

    /// The word on one offer, whose coins the chain has as `records` at the
    /// height `judged`.
    async fn word(&self, client: &impl ChainAccess, offered: &Offered, records: &HashMap<Bytes32, CoinRecord>, judged: u32) -> Result<OfferSeen, Refused> {
        let lead = offered.lead.coin_id();
        let of = |word| OfferSeen { id: offered.id.clone(), word, moving: false, got: false, height: None, terms: offered.terms(), left: None, apart: None, parts: None, text: None };
        if offered.coins.iter().any(|coin| !records.contains_key(&coin.coin_id())) {
            return Ok(of(OfferWord::Unknown));
        }
        let deep = |height: u32| judged >= height.saturating_add(PAID_BLOCKS);
        if let Some(height) = records.get(&lead).filter(|r| r.spent).map(|r| r.spent_block_index) {
            let spend = fetch_coin_spend(client, lead, height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
            if offered.is_sold_by(&spend) {
                let got = self.came_to_us(client, offered, height).await?;
                let seen = OfferSeen { got, height: Some(height), ..of(if deep(height) { OfferWord::Paid } else { OfferWord::Landing }) };
                if deep(height) && self.wallet.is_some() {
                    self.book.settle(&seen);
                }
                return Ok(seen);
            }
        }
        // Not sold: ended is ended, wherever its coins went since.
        if offered.ends.is_some_and(|end| (self.now)() >= end.saturating_add(ENDED_SECS)) {
            return Ok(of(OfferWord::Ended));
        }
        let gone = offered.coins.iter().filter_map(|coin| records.get(&coin.coin_id())).filter(|r| r.spent).map(|r| r.spent_block_index).min();
        if let Some(height) = gone {
            return Ok(OfferSeen { moving: !deep(height), ..of(OfferWord::Back) });
        }
        Ok(OfferSeen { moving: self.lease.is_sending(&lead), ..of(OfferWord::Open) })
    }

    /// Whether what the offer gave went to this wallet, in the block it was
    /// taken in.
    async fn came_to_us(&self, client: &impl ChainAccess, offered: &Offered, height: u32) -> Result<bool, Refused> {
        let Some(wallet) = self.wallet else {
            return Ok(false);
        };
        let home = offered.give.puzzle_hash_at(our_puzzle_hash(wallet));
        let spend = fetch_coin_spend(client, offered.handed.coin_id(), height).await.map_err(chain_silent)?;
        Ok(match spend {
            Some(spend) => created_coins(&spend)?.iter().any(|out| out.puzzle_hash == home),
            None => false,
        })
    }

    /// The wallet's test coins, `Err` when none is free.
    pub(crate) async fn view(&self, client: &impl ChainAccess, wallet: &SecretKey) -> Result<WalletView, Refused> {
        let view = wallet_view_on(self.lease, client, wallet).await.map_err(chain_silent)?;
        if view.owned.is_empty() {
            whole(view.partial)?;
            return Err(Refused::new(OfferWhy::Empty, "your wallet is empty"));
        }
        if view.spendable.is_empty() {
            return Err(Refused::new(OfferWhy::Busy, self.lease.why_held(view.owned.iter())));
        }
        Ok(view)
    }

    /// The wallet's test coins that pay `amount` and their own fees
    /// ([`COIN_FEE`] each), and each as the lease parks it.
    pub(super) async fn coins(&self, client: &impl ChainAccess, wallet: &SecretKey, amount: u64) -> Result<(Vec<Coin>, Vec<ParkedInput>), Refused> {
        let view = self.view(client, wallet).await?;
        let reach = give_reach(&view.spendable);
        // The coins of a spend that the lease let go go first, as for a gift.
        let let_go = |c: &Coin| self.lease.lease_word(&c.coin_id()) == LeaseWord::Dropped;
        let Some((coins, _)) = pick_give_coins(view.spendable, amount, let_go) else {
            whole(view.partial)?;
            return Err(Refused::short(reach, format!("your wallet can pay {reach} mojos right now, its own fee aside, and this takes {amount}")));
        };
        let inputs = coins.iter().map(|c| ParkedInput { coin_id: c.coin_id(), seen_at: view.seen_at.get(&c.coin_id()).copied() }).collect();
        Ok((coins, inputs))
    }

    /// [`Desk::coins`] for the network's fee alone, beside units.
    pub(crate) async fn fee_coins(&self, client: &impl ChainAccess, wallet: &SecretKey, fee: u64) -> Result<(Vec<Coin>, Vec<ParkedInput>), Refused> {
        self.coins(client, wallet, fee).await.map_err(|no| match no.why {
            OfferWhy::Empty | OfferWhy::Busy | OfferWhy::Short => Refused { reach: None, words: format!("the network's fee is paid in test coins: {}", no.words), ..no },
            _ => no,
        })
    }

    /// Coins of `wallet` that hold `amount` units of `asset` together, `most`
    /// of them at most, and each as the lease parks it.
    pub(crate) async fn units(&self, client: &impl ChainAccess, wallet: &SecretKey, asset: Bytes32, amount: u64, most: usize) -> Result<(Vec<Cat>, Vec<ParkedInput>), Refused> {
        let home: Bytes32 = CatInfo::new(asset, None, our_puzzle_hash(wallet)).puzzle_hash().into();
        let listing = unspent_at(client, home).await.map_err(chain_silent)?;
        let owned: Vec<FaucetCoin> = listing.coins.into_iter().filter(|c| !self.book.is_no_units(&c.coin.coin_id())).collect();
        if owned.is_empty() {
            whole(listing.partial)?;
            return Err(Refused::new(OfferWhy::Empty, "your wallet holds none of these units"));
        }
        let mut free: Vec<FaucetCoin> = owned.iter().cloned().filter(|c| !self.lease.is_taken(&c.coin.coin_id())).collect();
        if free.is_empty() {
            return Err(Refused::new(OfferWhy::Busy, self.lease.why_held(owned.iter().map(|c| &c.coin))));
        }
        let mut found: HashMap<Bytes32, Cat> = HashMap::new();
        let mut false_ones = 0;
        while false_ones <= MAX_FALSE_UNITS {
            let coins: Vec<Coin> = free.iter().map(|c| c.coin).collect();
            let Some(picked) = pick(&coins, amount, most) else {
                whole(listing.partial)?;
                let reach = reach(&coins, most);
                return Err(Refused::short(reach, format!("your wallet can hand over {reach} of these units right now, out of {most} coins at most")));
            };
            let known = |c: &Coin| free.iter().find(|f| f.coin == *c).cloned().expect("picked out of these");
            let Some(next) = picked.iter().find(|c| !found.contains_key(&c.coin_id())).map(known) else {
                let units = picked.iter().map(|c| found[&c.coin_id()]).collect();
                let inputs = picked.iter().map(|c| ParkedInput { coin_id: c.coin_id(), seen_at: Some(known(c).confirmed_height) }).collect();
                return Ok((units, inputs));
            };
            match self.unit(client, wallet, asset, &next).await? {
                Some(unit) => {
                    found.insert(next.coin.coin_id(), unit);
                }
                // It only looks like units: nobody can spend it.
                None => {
                    free.retain(|f| f.coin != next.coin);
                    false_ones += 1;
                }
            }
        }
        // (The next try passes over these, and gets further.)
        Err(Refused::new(OfferWhy::Refused, "your wallet holds many coins that only look like these units; try again"))
    }

    /// `known`, which lies where units of `asset` in `wallet` would, with the
    /// proof that a spend of them has to bring: who their parent was. None when
    /// it is none.
    async fn unit(&self, client: &impl ChainAccess, wallet: &SecretKey, asset: Bytes32, known: &FaucetCoin) -> Result<Option<Cat>, Refused> {
        let parent = known.coin.parent_coin_info;
        let (records, _) = records_named(client, vec![parent]).await.map_err(chain_silent)?;
        // (Only what a block pays its farmer has no parent.)
        let Some(parent) = records.get(&parent).map(|r| r.coin) else {
            return Ok(None);
        };
        let spend = fetch_coin_spend(client, parent.coin_id(), known.confirmed_height).await.map_err(chain_silent)?.ok_or_else(|| chain_silent("a spend is missing"))?;
        let Some(parent) = units_of(parent, &spend, asset).map_err(chain_silent)? else {
            self.book.found_no_units(known.coin.coin_id());
            return Ok(None);
        };
        Ok(Some(Cat::new(known.coin, Some(parent.child_lineage_proof()), CatInfo::new(asset, None, our_puzzle_hash(wallet)))))
    }
}

/// What an offer is made out of.
struct Stock {
    give: Side,
    want: Side,
    purse: Purse,
    /// How much the coins in the purse hold. They all lie still for it.
    holds: u64,
}

/// `Err` when a listing of the wallet's coins was cut short: what is missing
/// in it may be there all the same.
pub(crate) fn whole(partial: bool) -> Result<(), Refused> {
    if partial {
        return Err(chain_silent("the chain gave only a part of its answer"));
    }
    Ok(())
}

pub(crate) const NOT_YET: &str = "the chain's nodes have not come to that block yet";

/// A list of coins as of the block at `at` or a later one, all its pages
/// together, and whether some may be missing in it.
pub(crate) async fn listed<F>(at: u32, page: impl Fn(Option<String>) -> F) -> Result<(Vec<CoinRecord>, bool), Refused>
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

/// An offer's terms for an answer.
fn read_out(offered: &Offered, own: bool) -> OfferRead {
    OfferRead { id: offered.id.clone(), terms: offered.terms(), own, text: None, fee: None, left: None, cost: None }
}

/// Both sides of what a request names.
pub(super) fn sides(req: &OfferRequest) -> Result<(Side, Side), Refused> {
    let (Some(give), Some(want)) = (&req.give, &req.want) else {
        return Err(Refused::new(OfferWhy::Refused, "name what the offer gives, and what for"));
    };
    Ok((Side::of(give)?, Side::of(want)?))
}

/// The coins to put `amount` together from, `most` of them at most: some that
/// hold just that, so that nothing else lies still or changes hands with it,
/// or the smallest one that holds it by itself, or else the largest ones.
fn pick(free: &[Coin], amount: u64, most: usize) -> Option<Vec<Coin>> {
    let mut coins = free.to_vec();
    coins.sort_by_key(|c| (c.amount, c.coin_id()));
    if let Some(just) = just(&coins, amount, most) {
        return Some(just);
    }
    if let Some(one) = coins.iter().find(|c| c.amount >= amount) {
        return Some(vec![*one]);
    }
    let mut picked = Vec::new();
    let mut held: u128 = 0;
    for coin in coins.into_iter().rev().take(most) {
        held += u128::from(coin.amount);
        picked.push(coin);
        if held >= u128::from(amount) {
            return Some(picked);
        }
    }
    None
}

/// Those of `coins`, the smallest first, that hold just `amount` together, if
/// it comes out so with the largest that still fits, again and again. For the
/// shares of a company, as their holders first have them, it always does
/// (`chia_shares/founding.rs`, `pieces`).
fn just(coins: &[Coin], amount: u64, most: usize) -> Option<Vec<Coin>> {
    let mut left = amount;
    let mut picked = Vec::new();
    for coin in coins.iter().rev() {
        if left == 0 || picked.len() == most {
            break;
        }
        if (1..=left).contains(&coin.amount) {
            left -= coin.amount;
            picked.push(*coin);
        }
    }
    (left == 0).then_some(picked)
}

/// The most that [`pick`] can put together.
fn reach(free: &[Coin], most: usize) -> u128 {
    let mut amounts: Vec<u64> = free.iter().map(|c| c.amount).collect();
    amounts.sort_unstable_by(|a, b| b.cmp(a));
    amounts.iter().take(most).map(|a| u128::from(*a)).sum()
}

/// Whether the peers refused a spend because another one has a coin of it, in
/// a block or on its way into one. (Of our own coins none has: the lease
/// would know.)
fn too_late(why: &str) -> bool {
    ["DOUBLE_SPEND", "MEMPOOL_CONFLICT"].iter().any(|taken| why.contains(taken))
}

pub(crate) fn told(unanswered: &Option<String>) -> String {
    unanswered.as_ref().map_or_else(String::new, |why| format!(" (went out, not answered: {why})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn as_little_as_can_be_goes_with_it() {
        let coins = |amounts: &[u64]| -> Vec<Coin> { (0u8..).zip(amounts).map(|(n, amount)| Coin::new(Bytes32::new([n; 32]), Bytes32::default(), *amount)).collect() };
        for (amounts, amount, most, want) in [
            (&[5, 3, 9][..], 8, 8, Some(&[5, 3][..])), // just that
            (&[5, 2, 20, 9], 8, 8, Some(&[9])),        // the smallest that holds it by itself
            (&[5, 2, 4, 1], 8, 8, Some(&[5, 2, 1])),
            (&[5, 2, 4], 8, 8, Some(&[5, 4])), // the largest
            (&[1, 1, 1, 9], 3, 3, Some(&[1, 1, 1])),
            (&[1, 1, 1, 9], 3, 2, Some(&[9])), // no more than so many
            (&[1, 1, 1], 3, 2, None),
            (&[5, 2], 8, 8, None),
        ] {
            let picked = pick(&coins(amounts), amount, most).map(|coins| coins.iter().map(|c| c.amount).collect::<Vec<_>>());
            assert_eq!(picked.as_deref(), want, "{amount} out of {amounts:?}");
        }
    }
}
