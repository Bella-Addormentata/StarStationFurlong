//! A lot: an offer that several can take, each a part of it (Chia's own
//! standard for that, CHIP-0052). Units for test coins, at one price for each
//! of them, up to an end. What a lot says, writing one, reading one that may
//! come from anybody, and the spends of whoever buys a part or takes the rest
//! back. Nothing here asks the chain.
//!
//! **On the chain** the units lie in a coin of the lot's own. Anybody may
//! spend it who pays the seller for the units they take, and the rest goes to
//! the next coin of the same kind, by the puzzle, with nobody signing. The
//! seller may spend it at any time, with their signature: that is how they
//! take the rest back, and the only way for them to have it after the end.
//!
//! **Before the first sale** nothing is on the chain. The seller signs the
//! spend that makes that coin, and the first buyer sends it along with their
//! own. It holds only in a block that has the first sale in it as well, so
//! nobody can lock the seller's units up without buying some. Until then the
//! units are in the seller's wallet, and a lot that nobody bought from is
//! over at its end like any other offer.
//!
//! Reading is as strict as for other offers (form.rs).

use anyhow::{anyhow, bail, ensure, Result};
use chia_bls::{SecretKey, Signature};
use chia_protocol::{Bytes32, Coin, CoinSpend, SpendBundle};
use chia_puzzle_types::cat::CatSolution;
use chia_puzzle_types::standard::StandardSolution;
use chia_puzzle_types::{CoinProof, DeriveSynthetic, LineageProof};
use chia_sdk_driver::{
    Action, PartialOffer, PartialOfferAsset, PartialOfferBundle, PartialOfferInfo, Puzzle, SpendContext, SpendWithConditions,
    StandardLayer, PARTIAL_OFFER_HINT_PUZZLE_HASH,
};
use chia_sdk_types::puzzles::P2OneOfManySolution;
use chia_sdk_types::{Condition, Conditions, MerkleProof};
use clvm_traits::{clvm_list, FromClvm};
use clvmr::NodePtr;
use sha2::{Digest, Sha256};
use std::num::NonZeroU64;

use super::form::{counter, ensure_pays, ensure_trade, is_long, plain_conditions, plain_spend, worked_through, Purse, Side, Sold, Taken, COIN_FEE, MAX_SELLER_COINS, UNIT_FEE};
use super::{text, Terms, LEAST_COINS_MOJOS};
use crate::chia_chain::PuzzleAndSolution;
use crate::chia_faucet::GIVE_FEE_PER_COIN;
use crate::chia_network::ChiaNet;
use crate::chia_publish::{our_puzzle_hash, sign_spends_of};

/// In how many parts a lot can be sold at most. Whoever wants to know what is
/// left of one follows it from sale to sale.
pub(super) const MOST_PARTS: u64 = 100;

/// What the network takes for a spend of the lot's own coin, whose puzzle is
/// that of units and three more.
pub(super) const LOT_FEE: u64 = 3 * GIVE_FEE_PER_COIN;

/// A lot as it was read, and found to say what [`Lot::terms`] says and nothing
/// else.
#[derive(Debug, Clone)]
pub(super) struct Lot {
    /// The SHA-256 of the text, hex.
    pub(super) id: String,
    /// All of it: units, for that many test coins.
    pub(super) give: Side,
    pub(super) want: Side,
    /// How many units a buyer has to take at least.
    pub(super) least: u64,
    /// The end, unix seconds.
    pub(super) ends: u64,
    /// The seller's coins that it is made out of.
    pub(super) coins: Vec<Coin>,
    /// The one of them whose spend makes the lot's own coin.
    pub(super) lead: Coin,
    /// That coin. It is on the chain only once somebody has bought a part.
    pub(super) first: PartialOffer,
    asset: Bytes32,
    bundle: PartialOfferBundle,
}

/// What a spend did to a lot's own coin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step {
    /// Somebody bought `units` for `price`. They were handed over in the coin
    /// `handed`, and the rest lies in `rest`, if there is any.
    Sold { units: u64, price: u64, handed: Coin, rest: Option<PartialOffer> },
    /// The seller took it back.
    Back,
}

/// The lot of `give` out of `purse`, `wallet`'s, for `want` to the wallet's own
/// address, up to `ends`, in parts of `least` units or more: its text.
pub(super) fn made(net: ChiaNet, wallet: &SecretKey, purse: Purse, give: Side, want: Side, least: u64, ends: u64) -> Result<String> {
    let mut ctx = SpendContext::new();
    let info = terms_on_chain(our_puzzle_hash(wallet), give, want, least, ends)?;
    let memos = info.creation_memos(&mut ctx)?;
    let put_in = Action::send(give.id(), info.p2_puzzle_hash(), give.amount, memos);
    let spends = purse.spend_under(&mut ctx, wallet, None, &[put_in], |out| {
        let made = out.cats.values().flatten().find(|unit| unit.coin.puzzle_hash == info.puzzle_hash()).ok_or_else(|| anyhow!("no coin was made for the lot"))?;
        // Only with the first sale in the same block.
        Ok(Conditions::new().assert_concurrent_spend(made.coin.coin_id()).assert_before_seconds_absolute(ends))
    })?;
    let signed = sign_spends_of(net, &[wallet], spends)?;
    let bundle = PartialOfferBundle::from_maker_spend_bundle(&mut ctx, signed, info)?.to_spend_bundle(&mut ctx)?;
    text::written(&bundle, text::PARTS)
}

/// `Err` unless `give` for `want` can be a lot whose buyers take `least` units
/// at least.
pub(super) fn ensure_lot(give: Side, want: Side, least: u64) -> Result<()> {
    terms_on_chain(Bytes32::default(), give, want, least, 0).map(drop)
}

/// A lot as the chain's puzzle has it.
fn terms_on_chain(seller: Bytes32, give: Side, want: Side, least: u64, ends: u64) -> Result<PartialOfferInfo> {
    let (Some(asset), None) = (give.asset, want.asset) else { bail!("only units can be sold in parts, and for test coins") };
    let some = |amount: u64| NonZeroU64::new(amount).ok_or_else(|| anyhow!("nobody can take nothing"));
    let info = PartialOfferInfo::from_amounts(
        PartialOfferAsset::Cat { asset_id: asset, hidden_puzzle_hash: None },
        PartialOfferAsset::Xch,
        seller,
        some(give.amount)?,
        some(want.amount)?,
    )
    .with_expiration(ends);
    let least_price = info.requested_amount(least).ok_or_else(|| anyhow!("its smallest part costs too much"))?;
    let info = info.with_min_requested_amount(some(least_price)?);
    ensure_parts(&info, give, want, least)?;
    Ok(info)
}

/// `Err` unless a lot of `give` for `want` can be sold in parts of `least`
/// units or more, in so many of them at most, down to the last unit.
fn ensure_parts(info: &PartialOfferInfo, give: Side, want: Side, least: u64) -> Result<()> {
    ensure!((1..=give.amount).contains(&least), "its smallest part is one unit at least, and all of it at most");
    ensure!(give.amount / least <= MOST_PARTS, "it could be sold in {} parts, and {MOST_PARTS} are the most", give.amount / least);
    ensure!(info.min_requested_amount.get() >= LEAST_COINS_MOJOS, "its smallest part costs {LEAST_COINS_MOJOS} mojos at least");
    // The puzzle rounds down what a payment buys. Where a unit costs a mojo
    // or more, every number of units has a price that buys just them.
    ensure!(want.amount >= give.amount, "a unit costs one mojo at least");
    Ok(())
}

/// What the spend `spend` of `coin` bought, if that was a lot's own coin,
/// anybody's: the coin as the puzzle has it, and what was paid. None: its
/// seller took it back. `Err` for any other coin.
///
/// Nobody signs for what such a coin is told: whoever buys writes it. So only
/// that is read which the puzzles look at (as in `plain_spend`), and handed on
/// to the library as it would have written it.
fn purchase(coin: Coin, spend: &PuzzleAndSolution) -> Result<Option<(PartialOffer, u64)>> {
    let mut ctx = SpendContext::new();
    let (reveal, told) = (ctx.alloc(&spend.puzzle_reveal)?, ctx.alloc(&spend.solution)?);
    let puzzle = Puzzle::parse(&ctx, reveal);
    ensure!(Bytes32::from(puzzle.curried_puzzle_hash()) == coin.puzzle_hash, "that is the spend of another coin");
    // What the units' own puzzle passes on: a proof, which of the lot's two
    // puzzles it is, and what that one is told. For a sale that is which coin
    // it is, and then the price.
    let ((_, (of_two, (told, _))), _) = <((NodePtr, (NodePtr, (NodePtr, NodePtr))), NodePtr)>::from_clvm(&*ctx, told)?;
    let (_, (price, _)) = <(NodePtr, (NodePtr, NodePtr))>::from_clvm(&*ctx, told)?;
    let told = clvm_list!(proof_of(coin), price, (), ());
    let told = P2OneOfManySolution::new(MerkleProof::new(0, Vec::new()), of_two, told);
    let told = ctx.alloc(&by_itself(coin, None, told))?;
    Ok(PartialOffer::parse(&ctx, coin, puzzle, told, Some(PartialOfferAsset::Xch))?)
}

/// What a coin of units is told that is spent with no others beside it: `proof`,
/// where it came from, and `told` for its inner puzzle.
fn by_itself<T>(coin: Coin, proof: Option<LineageProof>, told: T) -> CatSolution<T> {
    let (prev_coin_id, next_coin_proof) = (coin.coin_id(), proof_of(coin));
    CatSolution { inner_puzzle_solution: told, lineage_proof: proof, prev_coin_id, this_coin_info: coin, next_coin_proof, prev_subtotal: 0, extra_delta: 0 }
}

/// `coin`, as something is told of it that nobody checks here.
fn proof_of(coin: Coin) -> CoinProof {
    CoinProof { parent_coin_info: coin.parent_coin_info, inner_puzzle_hash: coin.puzzle_hash, amount: coin.amount }
}

/// The coin of a lot that the spend `spend` of `coin` bought from, if it was
/// one.
pub(super) fn own_coin(coin: Coin, spend: &PuzzleAndSolution) -> Option<PartialOffer> {
    purchase(coin, spend).ok()?.map(|(at, _)| at)
}

/// The text of the lot that began in the coin `first`, out of what the chain
/// has of it: `spend` is that of `lead`, the seller's coin which it came out
/// of. Nobody's signature is in it, as none is needed for what is left. (And
/// the wallet signs nothing for it: whoever answers for the chain may have
/// made it up.)
pub(super) fn written_again(first: &PartialOffer, lead: Coin, spend: &PuzzleAndSolution) -> Result<String> {
    let mut ctx = SpendContext::new();
    let sellers = CoinSpend::new(lead, spend.puzzle_reveal.clone(), spend.solution.clone());
    // (Whoever bought first wrote that as well, see `purchase`.)
    let signed = plain_spend(&mut ctx, &sellers)?.signed;
    let told = ctx.alloc(&spend.solution)?;
    let (_, (proof, _)) = <(NodePtr, (Option<LineageProof>, NodePtr))>::from_clvm(&*ctx, told)?;
    let told = by_itself(lead, proof, StandardSolution { original_public_key: None, delegated_puzzle: signed, solution: () });
    let sellers = CoinSpend::new(lead, spend.puzzle_reveal.clone(), ctx.serialize(&told)?);
    let unsigned = SpendBundle::new(vec![sellers], Signature::default());
    let bundle = PartialOfferBundle::from_maker_spend_bundle(&mut ctx, unsigned, first.info)?.to_spend_bundle(&mut ctx)?;
    text::written(&bundle, text::PARTS)
}

/// How much of `at` a payment of `price` releases, and the coin of the rest.
fn released(at: &PartialOffer, price: u64) -> (u64, Option<PartialOffer>) {
    let rest = at.child(price);
    (at.coin.amount - rest.map_or(0, |rest| rest.coin.amount), rest)
}

/// Which units of `asset` the spend `spend` of `coin` sold, if it is on the
/// chain and the coin was that of a lot, whatever program wrote it. The
/// puzzle itself lets none of them go unless its seller is paid, so no block
/// without the payment can hold it.
pub(super) fn sold(coin: Coin, spend: &PuzzleAndSolution, asset: Bytes32) -> Option<Sold> {
    let (at, price) = purchase(coin, spend).ok()??;
    let trade = (at.info.offered_asset, at.info.requested_asset);
    let is_it = trade == (PartialOfferAsset::Cat { asset_id: asset, hidden_puzzle_hash: None }, PartialOfferAsset::Xch);
    is_it.then(|| Sold { units: released(&at, price).0, price })
}

impl Lot {
    pub(super) fn terms(&self) -> Terms {
        Terms { give: self.give.goods(), want: self.want.goods(), ends: Some(self.ends), least: Some(self.least) }
    }

    /// Read the lot `text`. `Err` says what is wrong with it.
    pub(super) fn read(text: &str) -> Result<Self> {
        let bundle = text::read(text.trim(), text::PARTS)?;
        ensure!(bundle.coin_spends.len() <= MAX_SELLER_COINS + 1, "it spends too many coins");
        ensure!(!bundle.coin_spends.iter().any(is_long), "it says too much");
        let mut ctx = SpendContext::new();
        // The seller's coins first, by hand (as in form.rs): the library runs
        // the puzzles that it reads.
        let (mut coins, mut homes, mut ends) = (Vec::new(), Vec::new(), None::<u64>);
        for spend in bundle.coin_spends.iter().filter(|s| s.coin.puzzle_hash != PARTIAL_OFFER_HINT_PUZZLE_HASH) {
            let plain = plain_spend(&mut ctx, spend)?;
            coins.push(spend.coin);
            homes.push(plain.home);
            for condition in plain_conditions(&ctx, plain.signed)? {
                if let Condition::AssertBeforeSecondsAbsolute(end) = condition {
                    ends = Some(ends.map_or(end.seconds, |e| e.min(end.seconds)));
                }
            }
        }
        let bundle = PartialOfferBundle::from_spend_bundle(&mut ctx, &bundle).map_err(|e| anyhow!("it cannot be read: {e}"))?;
        let first = *bundle.partial_offer();
        let lead = *coins.iter().find(|coin| coin.coin_id() == first.coin.parent_coin_info).ok_or_else(|| anyhow!("it does not say what it is made out of"))?;
        let PartialOfferInfo { offered_asset, requested_asset, maker_puzzle_hash, required_fee, expiration, .. } = first.info;
        // (Units with a hidden puzzle can be taken back by whoever made them.)
        let PartialOfferAsset::Cat { asset_id: asset, hidden_puzzle_hash: None } = offered_asset else { bail!("it does not give plain units") };
        ensure!(requested_asset == PartialOfferAsset::Xch, "it does not ask for test coins");
        ensure!(required_fee.is_none(), "it asks for a fee of its own");
        let end = expiration.ok_or_else(|| anyhow!("it has no end"))?;
        ensure!(ends == Some(end), "its first sale has another end than the others");
        ensure!(homes.iter().all(|home| *home == maker_puzzle_hash), "what is left of it would go to somebody else");
        let give = Side { asset: Some(asset), amount: first.coin.amount };
        let price = first.info.requested_amount(give.amount).ok_or_else(|| anyhow!("its price is too high"))?;
        let want = Side { asset: None, amount: price };
        ensure_trade(&give, &want)?;
        // (Another program may ask for a payment that buys no whole unit.)
        let paid = first.info.min_requested_amount.get();
        let least = first.info.offered_amount(paid).ok_or_else(|| anyhow!("its smallest part is too large"))?;
        let least = if first.info.requested_amount(least).is_some_and(|price| price >= paid) { least } else { least.saturating_add(1) };
        ensure_parts(&first.info, give, want, least)?;
        let id = hex::encode(Sha256::digest(text.trim().as_bytes()));
        Ok(Self { id, give, want, least, ends: end, coins, lead, first, asset, bundle })
    }

    /// The spend that the seller signed, by itself.
    #[cfg(test)]
    pub(super) fn sellers_half(&self) -> SpendBundle {
        self.bundle.spend_bundle().clone()
    }

    /// Whether the lot is `wallet`'s own: made out of units of its. (Then it
    /// pays into it as well, which [`Lot::read`] has seen to.)
    pub(super) fn is_of(&self, wallet: &SecretKey) -> bool {
        let home = self.give.puzzle_hash_at(our_puzzle_hash(wallet));
        self.coins.iter().all(|coin| coin.puzzle_hash == home)
    }

    /// What `units` of it cost, in mojos. None: more than there are coins.
    pub(super) fn price_of(&self, units: u64) -> Option<u64> {
        self.first.info.requested_amount(units)
    }

    /// Whether `units` can be bought out of `left`: as many as a buyer has to
    /// take, and with none left after them that nobody could buy.
    pub(super) fn has_part(&self, units: u64, left: u64) -> bool {
        units >= self.least && left.checked_sub(units).is_some_and(|rest| rest == 0 || rest >= self.least)
    }

    /// Whether the spend of the lead made the lot's own coin. If not, the
    /// seller took the lot back before anybody had bought from it.
    pub(super) fn is_opened_by(&self, spend: &PuzzleAndSolution) -> bool {
        let coin = self.first.coin;
        crate::chia_resolve::created_coins(spend).is_ok_and(|made| made.iter().any(|out| (out.puzzle_hash, out.amount) == (coin.puzzle_hash, coin.amount)))
    }

    /// What became of the lot's own coin `at`, by its spend on the chain.
    pub(super) fn step(&self, at: &PartialOffer, spend: &PuzzleAndSolution) -> Result<Step> {
        let Some((_, price)) = purchase(at.coin, spend)? else {
            return Ok(Step::Back);
        };
        let (units, rest) = released(at, price);
        Ok(Step::Sold { units, price, handed: Coin::new(at.coin.coin_id(), counter(self.asset), units), rest })
    }

    /// The network's fee for buying a part with `ours` coins: out of the
    /// lot's own coin once it is there (`opened`), or for making it as well.
    pub(super) fn fee(&self, opened: bool, ours: usize) -> u64 {
        let opening = if opened { 0 } else { UNIT_FEE * self.coins.len() as u64 };
        // The lot's coin, what it hands over, our coins, and the payment.
        opening + LOT_FEE + UNIT_FEE + COIN_FEE * (ours as u64 + 1)
    }

    /// `wallet` buys `units` with `purse`: the whole trade, signed, and worked
    /// through by Chia's own rules at the height `peak`. `at`: the lot's own
    /// coin, once it is there. `last`: the block from which no more can hold
    /// it.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn bought(&self, net: ChiaNet, wallet: &SecretKey, purse: Purse, at: Option<PartialOffer>, units: u64, fee: u64, peak: u32, last: u32) -> Result<Taken> {
        let price = self.price_of(units).ok_or_else(|| anyhow!("that costs too much"))?;
        let mut ctx = SpendContext::new();
        let filled = match at {
            None => self.bundle.fill(&mut ctx, price)?,
            Some(at) => at.fill(&mut ctx, price)?,
        };
        let mut actions = filled.actions();
        actions.push(Action::fee(fee));
        let conditions = Conditions::new().assert_before_height_absolute(last);
        let spends = purse.spend(&mut ctx, wallet, Some(&filled.offer), &actions, conditions)?;
        let bundle = filled.offer.take(sign_spends_of(net, &[wallet], spends)?);
        let found = worked_through(net, &bundle, peak)?;
        ensure_pays(&found, fee, 0)?;
        let at = at.unwrap_or(self.first).coin.coin_id();
        let handed = Coin::new(at, counter(self.asset), units).coin_id();
        let home = self.give.puzzle_hash_at(our_puzzle_hash(wallet));
        // (That can only be a mistake of ours or of the library's: what a lot
        // hands over was read before. But it is the player's money.)
        let paid = |to: Bytes32, amount: u64| found.spends.iter().filter(|s| s.create_coin.iter().any(|(there, held, _)| (*there, *held) == (to, amount))).map(|s| s.coin_id).collect::<Vec<_>>();
        ensure!(paid(home, units) == [handed], "what it gives does not arrive");
        Ok(Taken { bundle, got: Coin::new(handed, home, units), fee })
    }

    /// Work a sale of its smallest part through with a wallet that does not
    /// exist, as for any other offer (form.rs). (To sell all that is left asks
    /// for less: there is no rest to go on.) `at`: the lot's own coin, once it
    /// is there. What the seller signed is not needed any more then, and not
    /// looked at.
    pub(super) fn tried(&self, net: ChiaNet, peak: u32, at: Option<PartialOffer>) -> Result<()> {
        let nobody = SecretKey::from_seed(&Sha256::digest(b"ssf: a wallet that takes offers only to try them"));
        let price = self.price_of(self.least).ok_or_else(|| anyhow!("that costs too much"))?;
        let fee = self.fee(at.is_some(), 1);
        let coin = Coin::new(Bytes32::new([1; 32]), our_puzzle_hash(&nobody), price + fee);
        let purse = Purse { coins: vec![coin], units: Vec::new() };
        self.bought(net, &nobody, purse, at, self.least, fee, peak, peak.saturating_add(crate::chia_pay::PAY_WINDOW_BLOCKS)).map(drop)
    }

    /// `wallet`, the seller, takes the rest `at` back, whole, and pays `fee`
    /// out of `purse`: the spend, and the coin that comes back.
    pub(super) fn rest_back(&self, net: ChiaNet, wallet: &SecretKey, at: PartialOffer, purse: Purse, fee: u64) -> Result<(SpendBundle, Coin)> {
        let mut ctx = SpendContext::new();
        let us = our_puzzle_hash(wallet);
        let hint = ctx.hint(us)?;
        let mut home = Conditions::new().create_coin(us, at.coin.amount, hint);
        // Tied to the coins that pay for it, both ways.
        for coin in &purse.coins {
            home = home.assert_concurrent_spend(coin.coin_id());
        }
        let signed = StandardLayer::new(wallet.public_key().derive_synthetic()).spend_with_conditions(&mut ctx, home)?;
        at.claw_back(&mut ctx, signed)?;
        let with_it = Conditions::new().assert_concurrent_spend(at.coin.coin_id());
        let spends = purse.spend(&mut ctx, wallet, None, &[Action::fee(fee)], with_it)?;
        let bundle = sign_spends_of(net, &[wallet], spends)?;
        Ok((bundle, Coin::new(at.coin.coin_id(), self.give.puzzle_hash_at(us), at.coin.amount)))
    }
}
