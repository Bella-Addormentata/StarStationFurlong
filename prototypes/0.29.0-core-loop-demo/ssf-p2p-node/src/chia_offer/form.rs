//! What an offer says: writing one, reading one that may come from anybody,
//! and the spend of whoever takes it. Nothing here asks the chain.
//!
//! Reading is strict. An offer here is one good for one other, out of plain
//! coins of one wallet, up to an end or without one, and with nothing beside
//! it. Anything else an offer can say on Chia (several goods, a fee of its
//! own, coins that are not ready yet, units that whoever made them can take
//! back) is refused rather than left out of what the player is shown. One that
//! is made here always has an end. Other wallets make some without.

use anyhow::{anyhow, bail, ensure, Result};
use chia_bls::SecretKey;
use chia_consensus::owned_conditions::OwnedSpendBundleConditions;
use chia_consensus::spendbundle_validation::{get_flags_for_height_and_constants, validate_clvm_and_signature};
use chia_protocol::{Bytes, Bytes32, Coin, CoinSpend, SpendBundle};
use chia_puzzle_types::offer::{NotarizedPayment, Payment};
use chia_puzzle_types::{DeriveSynthetic, LineageProof, Memos};
use chia_sdk_driver::{
    Action, AssetInfo, Cat, CatAssetInfo, CatInfo, CatLayer, Id, Layer, Offer, Outputs, Puzzle, Relation, RequestedPayments, SpendContext,
    Spends, StandardLayer, MIN_FEE_PER_COST,
};
use chia_sdk_types::{Condition, Conditions};
use clvm_traits::{FromClvm, MatchByte, ToClvm};
use clvmr::{Allocator, NodePtr};
use sha2::{Digest, Sha256};

use super::{text, Goods, Terms, LEAST_COINS_MOJOS, MOST_AMOUNT};
use crate::chia_chain::PuzzleAndSolution;
use crate::chia_faucet::GIVE_FEE_PER_COIN;
use crate::chia_network::ChiaNet;
use crate::chia_publish::{our_puzzle_hash, sign_spends_of};

/// The most coins the seller's side may spend. A wallet in smaller change
/// than that has to be put together first.
pub(super) const MAX_SELLER_COINS: usize = 8;

/// The most bytes in one puzzle or solution of an offer. The longest puzzle
/// here, units in a standard wallet, is under 2,000.
const MAX_PROGRAM: usize = 8_000;

/// The most that the whole trade may cost the chain to check, which is also
/// what this computer spends on it before it says so: twice what one with the
/// most coins on both sides comes to
/// (`the_longest_offer_fits_well_and_every_fee_is_enough`).
const MAX_COST: u64 = 500_000_000;

/// What the network takes for each spend of test coins in the trade, as for
/// a payment…
pub(crate) const COIN_FEE: u64 = GIVE_FEE_PER_COIN;
/// …and for each of units, whose puzzle is a good deal longer.
pub(crate) const UNIT_FEE: u64 = 2 * GIVE_FEE_PER_COIN;

/// One side of a trade, as the node counts it. No asset: test coins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Side {
    pub(crate) asset: Option<Bytes32>,
    pub(crate) amount: u64,
}

impl Side {
    pub(super) fn of(goods: &Goods) -> Result<Self> {
        let asset = match &goods.asset {
            None => None,
            Some(hex_id) => {
                let bytes: [u8; 32] = hex::decode(hex_id).ok().and_then(|b| b.try_into().ok()).ok_or_else(|| anyhow!("{hex_id:?} names no units"))?;
                Some(Bytes32::new(bytes))
            }
        };
        Ok(Self { asset, amount: goods.amount })
    }

    pub(super) fn goods(&self) -> Goods {
        Goods { asset: self.asset.map(hex::encode), amount: self.amount }
    }

    /// The least and the most of it that an offer may name.
    fn ensure_fair(&self) -> Result<()> {
        let least = if self.asset.is_none() { LEAST_COINS_MOJOS } else { 1 };
        ensure!(self.amount >= least, "an offer names {least} {} at least", self.unit());
        ensure!(self.amount <= MOST_AMOUNT, "an offer names {MOST_AMOUNT} {} at most", self.unit());
        Ok(())
    }

    fn unit(&self) -> &'static str {
        if self.asset.is_none() {
            "mojos"
        } else {
            "units"
        }
    }

    pub(super) fn id(&self) -> Id {
        self.asset.map_or(Id::Xch, Id::Existing)
    }

    /// Where on the chain it lies that belongs to the address `to`.
    pub(super) fn puzzle_hash_at(&self, to: Bytes32) -> Bytes32 {
        self.asset.map_or(to, |asset| CatInfo::new(asset, None, to).puzzle_hash().into())
    }

    /// What the network takes for spending one coin of it.
    pub(super) fn fee(&self) -> u64 {
        if self.asset.is_none() {
            COIN_FEE
        } else {
            UNIT_FEE
        }
    }
}

/// `give` for `want`, both of them something an offer can name.
pub(super) fn ensure_trade(give: &Side, want: &Side) -> Result<()> {
    give.ensure_fair()?;
    want.ensure_fair()?;
    ensure!(give.asset != want.asset, "an offer gives one thing for another, not for more of the same");
    Ok(())
}

/// Coins of one wallet that go into a trade.
#[derive(Debug, Clone, Default)]
pub(crate) struct Purse {
    pub(crate) coins: Vec<Coin>,
    pub(crate) units: Vec<Cat>,
}

impl Purse {
    pub(super) fn all(&self) -> Vec<Coin> {
        self.coins.iter().copied().chain(self.units.iter().map(|unit| unit.coin)).collect()
    }

    /// The spends of `wallet`'s coins that do `actions` under `conditions`,
    /// tied to each other: the chain takes all of them or none. What is left
    /// over goes back to the wallet.
    pub(super) fn spend(self, ctx: &mut SpendContext, wallet: &SecretKey, beside: Option<&Offer>, actions: &[Action], conditions: Conditions) -> Result<Vec<CoinSpend>> {
        self.spend_under(ctx, wallet, beside, actions, |_| Ok(conditions))
    }

    /// …where the conditions depend on the coins that come of it.
    pub(super) fn spend_under(
        self,
        ctx: &mut SpendContext,
        wallet: &SecretKey,
        beside: Option<&Offer>,
        actions: &[Action],
        conditions: impl FnOnce(&Outputs) -> Result<Conditions>,
    ) -> Result<Vec<CoinSpend>> {
        let us = our_puzzle_hash(wallet);
        let mut spends = Spends::new(us);
        if let Some(offer) = beside {
            spends.add(offer.offered_coins().clone());
        }
        for coin in self.coins {
            spends.add(coin);
        }
        for unit in self.units {
            spends.add(unit);
        }
        let deltas = spends.apply(ctx, actions)?;
        spends.conditions.required = conditions(&spends.outputs)?;
        let keys = [(us, wallet.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(ctx, &deltas, Relation::AssertConcurrent, &keys)?;
        Ok(ctx.take())
    }
}

/// The offer of `give` out of `purse`, `wallet`'s, for `want` to the wallet's
/// own address, up to `ends`: its text. What the purse holds more comes back
/// to the wallet as somebody takes it.
pub(super) fn made(net: ChiaNet, wallet: &SecretKey, purse: Purse, give: Side, want: Side, ends: u64) -> Result<String> {
    let mut ctx = SpendContext::new();
    let us = our_puzzle_hash(wallet);
    // The payment is named by the coins it is for, so that no payment can
    // count for two offers.
    let nonce = Offer::nonce(purse.all().iter().map(Coin::coin_id).collect());
    let mut asked = RequestedPayments::new();
    asked.fungible_mut(want.asset).push(payment(&mut ctx, nonce, us, want.amount)?);
    let mut info = AssetInfo::new();
    if let Some(asset) = want.asset {
        info.insert_cat(asset, CatAssetInfo::new(None))?;
    }
    let conditions = Conditions::new().extend(asked.assertions(&mut ctx, &info)?).assert_before_seconds_absolute(ends);
    let said = if give.asset.is_some() && want.asset.is_none() { price_tag(&mut ctx, want.amount, nonce)? } else { Memos::None };
    let hand_over = Action::send(give.id(), settlement(None), give.amount, said);
    let spends = purse.spend(&mut ctx, wallet, None, &[hand_over], conditions)?;
    let signed = sign_spends_of(net, &[wallet], spends)?;
    let bundle = Offer::from_input_spend_bundle(&mut ctx, signed, asked, info)?.to_spend_bundle(&mut ctx)?;
    text::written(&bundle, text::WHOLE)
}

/// `amount` to the address `to`, by the name `nonce`. (The hint lets another
/// wallet with the same 24 words find units that came in this way; for test
/// coins it changes nothing.)
fn payment(ctx: &mut SpendContext, nonce: Bytes32, to: Bytes32, amount: u64) -> Result<NotarizedPayment> {
    let hint = ctx.hint(to)?;
    Ok(NotarizedPayment::new(nonce, vec![Payment::new(to, amount, hint)]))
}

/// What the coin that is handed over has written on it where units go for test
/// coins: their price, and the name of the payment. So the seller's own spend
/// shows the whole sale to whoever looks for past ones ([`sold`]).
fn price_tag(ctx: &mut SpendContext, price: u64, nonce: Bytes32) -> Result<Memos> {
    Ok(ctx.memos(&[Bytes::new(price.to_be_bytes().to_vec()), Bytes::from(nonce)])?)
}

/// Units that went for test coins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Sold {
    pub(crate) units: u64,
    /// What was paid for all of them, in mojos.
    pub(crate) price: u64,
}

/// Which units of `asset` the spend `spend` of `coin` sold, if it is on the
/// chain and the offer was one that [`made`] wrote. Its owner signed that they
/// were paid that price, so no block without the payment can hold it: what the
/// tag says alone counts for nothing.
pub(super) fn sold(coin: Coin, spend: &PuzzleAndSolution, asset: Bytes32) -> Option<Sold> {
    let mut ctx = SpendContext::new();
    let spend = CoinSpend::new(coin, spend.puzzle_reveal.clone(), spend.solution.clone());
    let Plain { of, home, signed } = plain_spend(&mut ctx, &spend).ok()?;
    if of != Some(CatInfo::new(asset, None, home)) {
        return None;
    }
    let does = plain_conditions(&ctx, signed).ok()?;
    let mut handed = does.iter().filter_map(|condition| match condition {
        Condition::CreateCoin(out) if out.puzzle_hash == settlement(None) => Some(out),
        _ => None,
    });
    let (Some(handed), None) = (handed.next(), handed.next()) else { return None };
    let [price, nonce] = &memos_of(&ctx, handed.memos)?[..] else { return None };
    let price = u64::from_be_bytes(price.as_ref().try_into().ok()?);
    let mut paid = RequestedPayments::new();
    paid.fungible_mut(None).push(payment(&mut ctx, nonce.as_ref().try_into().ok()?, home, price).ok()?);
    let paid = paid.assertions(&mut ctx, &AssetInfo::new()).ok()?;
    let is_paid = does.iter().any(|condition| matches!(condition, Condition::AssertPuzzleAnnouncement(said) if paid.contains(said)));
    is_paid.then_some(Sold { units: handed.amount, price })
}

/// Where units of `asset` lie as they are handed over: nobody can sell some
/// through an offer without a coin there.
pub(crate) fn counter(asset: Bytes32) -> Bytes32 {
    settlement(Some(asset))
}

/// The puzzle that whoever takes an offer pays into, and is paid out of: it
/// belongs to nobody, and says on the chain what it paid.
fn settlement(asset: Option<Bytes32>) -> Bytes32 {
    let bare = AssetInfo::new().settlement_puzzle_hash(None).expect("that of test coins needs no asset");
    Side { asset, amount: 0 }.puzzle_hash_at(bare)
}

/// An offer as it was read, and found to say what [`Offered::terms`] says and
/// nothing else. Whether it can be taken is for [`Offered::tried`] to say,
/// and for the chain.
#[derive(Debug, Clone)]
pub(super) struct Offered {
    /// The SHA-256 of the text, hex.
    pub(super) id: String,
    pub(super) give: Side,
    pub(super) want: Side,
    /// The end, unix seconds, if it has one.
    pub(super) ends: Option<u64>,
    /// The seller's coins that it spends.
    pub(super) coins: Vec<Coin>,
    /// The one of them whose spend names the payment.
    pub(super) lead: Coin,
    /// The coin that it hands over. It is on the chain only once somebody has
    /// taken the offer.
    pub(super) handed: Coin,
    /// What the seller's wallet signed for that coin, by its tree hash. It
    /// asks for the word that the payment was made, so no block without the
    /// payment can hold it.
    signed: Bytes32,
    /// What the seller's coins leave to the farmers by themselves.
    left: u64,
    bundle: SpendBundle,
}

impl Offered {
    pub(super) fn terms(&self) -> Terms {
        Terms { give: self.give.goods(), want: self.want.goods(), ends: self.ends, least: None }
    }

    /// Read the offer `text`. `Err` says what is wrong with it.
    pub(super) fn read(text: &str) -> Result<Self> {
        let bundle = text::read(text.trim(), text::WHOLE)?;
        ensure!(bundle.coin_spends.len() <= MAX_SELLER_COINS + 1, "it spends too many coins");
        ensure!(!bundle.coin_spends.iter().any(is_long), "it says too much");
        let mut ctx = SpendContext::new();
        // The seller's coins first, by hand: the library runs the puzzles it
        // reads, and only the plain ones are sure to be done quickly.
        let mut coins = Vec::new();
        let mut asserted = Vec::new();
        let mut ends: Option<u64> = None;
        for spend in bundle.coin_spends.iter().filter(|s| s.coin.parent_coin_info != Bytes32::default()) {
            coins.push(spend.coin);
            let signed = signed_for(&mut ctx, spend)?;
            let signed_hash = Bytes32::from(ctx.tree_hash(signed));
            for condition in plain_conditions(&ctx, signed)? {
                match condition {
                    Condition::AssertPuzzleAnnouncement(said) => asserted.push((said.announcement_id, spend.coin, signed_hash)),
                    Condition::AssertBeforeSecondsAbsolute(end) => ends = Some(ends.map_or(end.seconds, |e| e.min(end.seconds))),
                    _ => {}
                }
            }
        }
        let offer = Offer::from_spend_bundle(&mut ctx, &bundle).map_err(|e| anyhow!("it cannot be read: {e}"))?;
        let offered = offer.offered_coins();
        let handed: Vec<(Option<Bytes32>, Coin)> =
            offered.xch.iter().map(|coin| (None, *coin)).chain(offered.cats.iter().flat_map(|(id, cats)| cats.iter().map(|cat| (Some(*id), cat.coin)))).collect();
        let [(given, handed)] = handed[..] else { bail!("it does not give one thing") };
        let asked: Vec<(Option<Bytes32>, &NotarizedPayment)> = offer.requested_payments().fungible().collect();
        let [(wanted, asked)] = asked[..] else { bail!("it does not ask for one thing") };
        let [payment] = &asked.payments[..] else { bail!("it asks for more than one payment") };
        for asset in given.iter().chain(wanted.iter()) {
            // Whoever made such units can take them back from anybody.
            ensure!(offer.asset_info().cat(*asset).is_some_and(|info| info.hidden_puzzle_hash.is_none()), "its units can be taken back by whoever made them");
        }
        let (give, want) = (Side { asset: given, amount: handed.amount }, Side { asset: wanted, amount: payment.amount });
        ensure_trade(&give, &want)?;
        // (This counts things that are neither coins nor units, too.)
        let payment_said = offer.requested_payments().assertions(&mut ctx, offer.asset_info())?;
        let [payment_said] = &payment_said[..] else { bail!("it asks for more than one payment") };
        let (_, lead, signed) =
            *asserted.iter().find(|(said, _, _)| *said == payment_said.announcement_id).ok_or_else(|| anyhow!("the seller did not sign for that payment"))?;
        let left = u64::try_from(offer.fee()?).map_err(|_| anyhow!("it gives more than its coins hold"))?;
        let id = hex::encode(Sha256::digest(text.trim().as_bytes()));
        Ok(Self { id, give, want, ends, coins, lead, handed, signed, left, bundle })
    }

    /// Whether `spend`, the lead's as the chain has it, is this offer taken.
    /// It is if the seller's wallet signed for the coin what it signed in
    /// this offer: that asks for the payment, so the payment was made in that
    /// very block. A coin spent in any other way was not sold.
    pub(super) fn is_sold_by(&self, spend: &PuzzleAndSolution) -> bool {
        let mut ctx = SpendContext::new();
        let spend = CoinSpend::new(self.lead, spend.puzzle_reveal.clone(), spend.solution.clone());
        signed_for(&mut ctx, &spend).is_ok_and(|signed| Bytes32::from(ctx.tree_hash(signed)) == self.signed)
    }

    /// The network's fee for taking it with `ours` coins of the thing asked
    /// for and `paying` coins that only pay the fee.
    pub(super) fn fee(&self, ours: usize, paying: usize) -> u64 {
        // The seller's coins, what they hand over, ours, and the payment.
        self.give.fee() * (self.coins.len() as u64 + 1) + self.want.fee() * (ours as u64 + 1) + COIN_FEE * paying as u64
    }

    /// Whether the fee comes out of what the offer gives: when that is test
    /// coins. Whoever pays with units then needs no coin of their own.
    pub(super) fn pays_the_fee(&self) -> bool {
        self.give.asset.is_none()
    }

    /// How many test coins of their own whoever takes it needs, with `fee`.
    pub(super) fn coins_needed(&self, fee: u64) -> u64 {
        match (self.want.asset, self.pays_the_fee()) {
            (None, _) => self.want.amount.saturating_add(fee),
            (Some(_), true) => 0,
            (Some(_), false) => fee,
        }
    }

    /// `wallet` takes it with `purse`: the whole trade, signed, and worked
    /// through by Chia's own rules at the height `peak`. `last`: the block
    /// from which no more can hold it.
    pub(super) fn taken(&self, net: ChiaNet, wallet: &SecretKey, purse: Purse, fee: u64, peak: u32, last: u32) -> Result<Taken> {
        ensure!(!self.pays_the_fee() || self.give.amount > fee, "what it gives does not pay for the spend");
        let mut ctx = SpendContext::new();
        let offer = Offer::from_spend_bundle(&mut ctx, &self.bundle)?;
        let mut actions = offer.requested_payments().actions();
        actions.push(Action::fee(fee));
        let conditions = Conditions::new().assert_before_height_absolute(last);
        let spends = purse.spend(&mut ctx, wallet, Some(&offer), &actions, conditions)?;
        let bundle = offer.take(sign_spends_of(net, &[wallet], spends)?);
        let found = worked_through(net, &bundle, peak)?;
        // What it gives comes to this wallet, all of it but the fee.
        let amount = if self.pays_the_fee() { self.give.amount - fee } else { self.give.amount };
        let home = self.give.puzzle_hash_at(our_puzzle_hash(wallet));
        let handed = self.handed.coin_id();
        let arrives = found.spends.iter().any(|s| s.coin_id == handed && matches!(&s.create_coin[..], [(to, held, _)] if *to == home && *held == amount));
        // By what was read, both of these hold. Here the spend itself says so.
        ensure_pays(&found, fee, self.left)?;
        ensure!(arrives, "what it gives does not arrive");
        Ok(Taken { bundle, got: Coin::new(handed, home, amount), fee })
    }

    /// Work the whole trade through with a wallet that does not exist but has
    /// all it takes: what cannot be taken by that one, nobody can take. It
    /// covers the seller's signature, where their units come from, the sums
    /// and the end. Whether the coins are there, only the chain can say. The
    /// fee is what it takes with one coin of each thing.
    pub(super) fn tried(&self, net: ChiaNet, peak: u32) -> Result<Taken> {
        let nobody = SecretKey::from_seed(&Sha256::digest(b"ssf: a wallet that takes offers only to try them"));
        let us = our_puzzle_hash(&nobody);
        let separate_fee = self.want.asset.is_some() && !self.pays_the_fee();
        let fee = self.fee(1, usize::from(separate_fee));
        let mut purse = Purse::default();
        let coins = self.coins_needed(fee);
        if coins > 0 {
            purse.coins.push(Coin::new(Bytes32::new([1; 32]), us, coins));
        }
        if let Some(asset) = self.want.asset {
            let info = CatInfo::new(asset, None, us);
            let before = Coin::new(Bytes32::new([1; 32]), info.puzzle_hash().into(), self.want.amount);
            let proof = LineageProof { parent_parent_coin_info: before.parent_coin_info, parent_inner_puzzle_hash: us, parent_amount: before.amount };
            purse.units.push(Cat::new(Coin::new(before.coin_id(), before.puzzle_hash, before.amount), Some(proof), info));
        }
        self.taken(net, &nobody, purse, fee, peak, peak.saturating_add(crate::chia_pay::PAY_WINDOW_BLOCKS))
    }
}

/// Whether a spend in an offer is longer than any that it needs.
pub(super) fn is_long(spend: &CoinSpend) -> bool {
    spend.puzzle_reveal.len() > MAX_PROGRAM || spend.solution.len() > MAX_PROGRAM
}

/// An offer and its other half: what goes to the chain.
#[derive(Debug, Clone)]
pub(super) struct Taken {
    pub(super) bundle: SpendBundle,
    /// The coin that comes to the wallet that took it.
    pub(super) got: Coin,
    pub(super) fee: u64,
}

/// `wallet` spends all of `purse` back to itself: whatever was offered with
/// one of its coins can no longer be taken.
pub(super) fn called_back(net: ChiaNet, wallet: &SecretKey, purse: Purse, fee: u64) -> Result<SpendBundle> {
    let mut ctx = SpendContext::new();
    let spends = purse.spend(&mut ctx, wallet, None, &[Action::fee(fee)], Conditions::new())?;
    sign_spends_of(net, &[wallet], spends)
}

/// `what` out of `purse`, `wallet`'s, to the address `to`. What the purse
/// holds more comes back to the wallet. `last`: the block from which no more
/// can hold it.
pub(crate) fn handed_over(net: ChiaNet, wallet: &SecretKey, purse: Purse, what: Side, to: Bytes32, fee: u64, last: u32) -> Result<SpendBundle> {
    let mut ctx = SpendContext::new();
    // The hint lets the wallet that it goes to find it.
    let hint = ctx.hint(to)?;
    let actions = [Action::send(what.id(), to, what.amount, hint), Action::fee(fee)];
    let spends = purse.spend(&mut ctx, wallet, None, &actions, Conditions::new().assert_before_height_absolute(last))?;
    sign_spends_of(net, &[wallet], spends)
}

/// Chia's own check of a whole transaction, signature and all, by the rules
/// of the height `peak`.
pub(crate) fn worked_through(net: ChiaNet, bundle: &SpendBundle, peak: u32) -> Result<OwnedSpendBundleConditions> {
    let constants = net.constants();
    let flags = get_flags_for_height_and_constants(peak, constants);
    let (found, _) = validate_clvm_and_signature(bundle, MAX_COST, constants, flags, std::time::Duration::from_secs(10)).map_err(|e| anyhow!("it cannot be taken: {e:?}"))?;
    Ok(found)
}

/// `Err` unless a transaction leaves the farmers `fee`, with `left` beside it,
/// and that is what they ask for its checking or more.
pub(crate) fn ensure_pays(found: &OwnedSpendBundleConditions, fee: u64, left: u64) -> Result<()> {
    ensure!(found.removal_amount - found.addition_amount == u128::from(fee) + u128::from(left), "the sums do not come out");
    ensure!(u128::from(fee) >= u128::from(found.cost) * u128::from(MIN_FEE_PER_COST + 1), "it costs more to check than its fee is for");
    Ok(())
}

/// What the owner of a plain wallet signed for its coin in `spend`
/// ([`plain_spend`]).
fn signed_for(ctx: &mut SpendContext, spend: &CoinSpend) -> Result<NodePtr> {
    Ok(plain_spend(ctx, spend)?.signed)
}

/// A spend of a plain wallet's coin.
pub(crate) struct Plain {
    /// Which units the coin is, None for test coins, …
    pub(crate) of: Option<CatInfo>,
    /// …the address that it belongs to…
    pub(super) home: Bytes32,
    /// …and what its owner signed: the puzzle that says what becomes of it,
    /// not run.
    pub(crate) signed: NodePtr,
}

/// `spend`, of test coins or of units, as it is read. One of any other form is
/// refused.
///
/// Whoever puts a trade together writes what all the coins in it are told,
/// those of the other side as well, and a signature is for one thing in there
/// alone. So nothing else is read here than what the puzzles look at: in every
/// other place the chain takes anything, and somebody may have written it so
/// that the other side cannot read what became of their coins.
pub(crate) fn plain_spend(ctx: &mut SpendContext, spend: &CoinSpend) -> Result<Plain> {
    let odd = || anyhow!("it is not made out of a plain wallet");
    let (reveal, told) = (ctx.alloc(&spend.puzzle_reveal).map_err(|_| odd())?, ctx.alloc(&spend.solution).map_err(|_| odd())?);
    let puzzle = Puzzle::parse(ctx, reveal);
    ensure!(Bytes32::from(puzzle.curried_puzzle_hash()) == spend.coin.puzzle_hash, "it spends a coin that is another");
    let (of, inner, told) = match CatInfo::parse(ctx, puzzle).map_err(|_| odd())? {
        Some((units, inner)) => {
            let inner = inner.ok_or_else(|| anyhow!("its units can be taken back by whoever made them"))?;
            let (told, _) = <(NodePtr, NodePtr)>::from_clvm(&**ctx, told).map_err(|_| odd())?;
            (Some(units), inner, told)
        }
        None => (None, puzzle, told),
    };
    StandardLayer::parse_puzzle(ctx, inner).map_err(|_| odd())?.ok_or_else(odd)?;
    // (Something in the first place would be the key for a puzzle that is
    // hidden in the wallet's own, and then nobody signed.)
    let ((), (signed, _)) = <((), (NodePtr, NodePtr))>::from_clvm(&**ctx, told).map_err(|_| odd())?;
    Ok(Plain { of, home: inner.curried_puzzle_hash().into(), signed })
}

/// `coin`, whose spend this is, as the units of `asset` that it was, if it was
/// some. Then all that came out of it are such units as well: their puzzle sees
/// to that. (It is not run, and what it was told is not read, see
/// [`plain_spend`]. Its hash is in the coin's id, and that id in those of the
/// coins that came out of it.) `Err` for the spend of another coin.
pub(crate) fn units_of(coin: Coin, spend: &PuzzleAndSolution, asset: Bytes32) -> Result<Option<Cat>> {
    let mut allocator = Allocator::new();
    let reveal = spend.puzzle_reveal.to_clvm(&mut allocator)?;
    let puzzle = Puzzle::parse(&allocator, reveal);
    ensure!(Bytes32::from(puzzle.curried_puzzle_hash()) == coin.puzzle_hash, "the chain gave the spend of another coin");
    let units = CatLayer::<Puzzle>::parse_puzzle(&allocator, puzzle).ok().flatten().filter(|units| units.asset_id == asset);
    // (Where they can be taken back by whoever made them, that is a part of
    // the inner puzzle here.)
    Ok(units.map(|units| Cat::new(coin, None, CatInfo::new(asset, None, units.inner_puzzle.curried_puzzle_hash().into()))))
}

/// What a coin has written on it.
pub(crate) fn memos_of(ctx: &SpendContext, memos: Memos) -> Option<Vec<Bytes>> {
    let Memos::Some(memos) = memos else { return None };
    Vec::<Bytes>::from_clvm(&**ctx, memos).ok()
}

/// The conditions that `puzzle` gives, where they are written out in it as
/// they stand. `Err` for one that has to be run to know, and where one of
/// them is of a kind that is not known here.
pub(crate) fn written_out(allocator: &Allocator, puzzle: NodePtr) -> Result<Vec<Condition>> {
    let odd = || anyhow!("what it does is not written out");
    let (_, conditions) = <(MatchByte<1>, NodePtr)>::from_clvm(allocator, puzzle).map_err(|_| odd())?;
    let conditions = Vec::<Condition>::from_clvm(allocator, conditions).map_err(|_| odd())?;
    ensure!(!conditions.iter().any(|condition| matches!(condition, Condition::Other(_))), odd());
    Ok(conditions)
}

/// The conditions in what somebody `signed`, which are written there as they
/// stand. Refused if they are to be worked out, or if they say more than an
/// offer has to: such as that it holds only from some block on, or that
/// somebody else signs too.
pub(super) fn plain_conditions(allocator: &Allocator, signed: NodePtr) -> Result<Vec<Condition>> {
    let conditions = written_out(allocator, signed).map_err(|_| anyhow!("it is not made out of a plain wallet"))?;
    let known = |condition: &Condition| {
        matches!(
            condition,
            Condition::CreateCoin(_)
                | Condition::AssertPuzzleAnnouncement(_)
                | Condition::AssertBeforeSecondsAbsolute(_)
                // A fee of the seller's own.
                | Condition::ReserveFee(_)
                // What ties the seller's coins to each other, here and in
                // other wallets.
                | Condition::AssertConcurrentSpend(_)
                | Condition::CreateCoinAnnouncement(_)
                | Condition::AssertCoinAnnouncement(_)
        )
    };
    ensure!(conditions.iter().all(known), "it says more than what it gives, what for, and until when");
    Ok(conditions)
}
