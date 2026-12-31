//! Lots (`parts.rs`, `parts_desk.rs`) between several wallets on a chain that
//! checks them (`ledger.rs`), and every way to cheat with one that came to
//! mind.

use std::num::NonZeroU64;

use chia_protocol::{Bytes, Bytes32, Coin, CoinSpend, SpendBundle};
use chia_puzzle_types::cat::CatSolution;
use chia_puzzle_types::offer::{NotarizedPayment, Payment, SettlementPaymentsSolution};
use chia_puzzle_types::{DeriveSynthetic, LineageProof};
use chia_sdk_driver::{
    Action, AssetInfo, Cat, CatInfo, Id, PartialOffer, PartialOfferAsset, PartialOfferInfo, Puzzle, Relation, RequestedPayments, SpendContext,
    Spends, StandardLayer, PARTIAL_OFFER_HINT_PUZZLE_HASH,
};
use chia_sdk_types::puzzles::{P2OneOfManySolution, PartialOfferPrice, PartialOfferSolution};
use chia_sdk_types::Conditions;
use clvmr::NodePtr;

use super::desk::TAKE_SECS;
use super::form::{counter, Offered, Sold, COIN_FEE, MAX_SELLER_COINS, UNIT_FEE};
use super::kept::{Book, Own, MAX_STANDING};
use super::ledger::{By, Ledger, BLOCK_SECS};
use super::parts::{written_again, Lot, Step, LOT_FEE};
use super::tests::{all_seen, as_the_chain_takes_it, coins, huge, mint, mint_as, mint_for, told, units, why, with_item, with_more, Folder, Player};
use super::*;
use crate::chia_chain::ChainAccess;
use crate::chia_pay::PAY_WINDOW_BLOCKS;
use crate::chia_publish::sign_spends_of;

const T11: ChiaNet = ChiaNet::Testnet11;
const TXCH: u64 = 1_000_000_000_000;
const HOUR: u64 = 3600;
/// A share, as companies have a hundred of them…
const SHARE: u64 = 1_000;
/// …and what one costs here.
const PRICE: u64 = TXCH / 50;

impl Player {
    /// A lot of `give` shares for [`PRICE`] each, in parts of `least` of them
    /// or more, for an hour.
    async fn make_lot(&self, chain: &Ledger, asset: Bytes32, give: u64, least: u64) -> OfferRead {
        self.make_lot_for(chain, asset, give, least, HOUR).await
    }

    /// …for `secs`.
    async fn make_lot_for(&self, chain: &Ledger, asset: Bytes32, give: u64, least: u64, secs: u64) -> OfferRead {
        let (give, want) = (units(asset, give * SHARE), coins(give * PRICE));
        let ask = |op: &str, holds: u64| serde_json::json!({"op": op, "give": give, "want": want, "least": least * SHARE, "ends": chain.time() + secs, "holds": holds});
        let told = self.ask(chain, ask("weigh", 0)).await;
        assert!(told.ok, "{told:?}");
        let reply = self.ask(chain, ask("make", told.holds.unwrap())).await;
        assert!(reply.ok, "{reply:?}");
        assert_eq!(reply.holds, told.holds);
        reply.offer.unwrap()
    }

    async fn check_part(&self, chain: &Ledger, text: &str, shares: u64) -> OfferReply {
        self.ask(chain, serde_json::json!({"op": "check", "text": text, "part": shares * SHARE})).await
    }

    /// Buy so many shares out of a lot, for what they cost and what the
    /// network takes, as the player is told both before.
    async fn buy(&self, chain: &Ledger, text: &str, shares: u64) -> OfferReply {
        let told = self.check_part(chain, text, shares).await;
        if !told.ok {
            return told;
        }
        let told = told.offer.unwrap();
        // (Of their own they are told what it costs to take it back.)
        assert_eq!(told.cost, (!told.own).then_some(shares * PRICE));
        let (part, cost) = (Goods { amount: shares * SHARE, ..told.terms.give }, coins(shares * PRICE));
        let reply = self.take_for(chain, text, part, cost, told.fee.unwrap()).await;
        if let Some(sent) = &reply.sent {
            assert_eq!((sent.goods.amount, Some(sent.fee)), (shares * SHARE, told.fee));
        }
        reply
    }
}

/// ann with a hundred shares in one coin, and three more players with test
/// coins.
fn a_seller_and_three_buyers() -> (Ledger, Player, [Player; 3], Bytes32) {
    let (chain, ann, buyers) = (Ledger::new(), Player::new(1), [2, 3, 4].map(Player::new));
    let asset = mint(&chain, &ann, &[100 * SHARE]);
    for buyer in &buyers {
        chain.give(buyer.home(), TXCH);
    }
    (chain, ann, buyers, asset)
}

/// Whether every wallet finds `coin` that knows no more than its address: units
/// are listed under it only by the hint on them.
async fn is_listed(chain: &Ledger, who: &Player, coin: &str) -> bool {
    let listed = chain.coin_records_by_hint(who.home(), None, false, None).await.unwrap().records;
    listed.iter().any(|r| hex::encode(r.coin.coin_id()) == coin)
}

/// Three buyers empty a lot, one after the other. Each has what they paid for,
/// the seller has all their coins, and everybody sees at every step what is
/// left.
#[tokio::test]
async fn three_buyers_empty_a_lot() {
    let (chain, ann, buyers, asset) = a_seller_and_three_buyers();
    let made = ann.make_lot(&chain, asset, 20, 2).await;
    let text = made.text.clone().unwrap();
    assert!(text.starts_with("partial1"));
    assert_eq!(made.terms, Terms { give: units(asset, 20 * SHARE), want: coins(20 * PRICE), ends: Some(chain.time() + HOUR), least: Some(2 * SHARE) });
    let seen = buyers[0].look(&chain, &text).await;
    assert_eq!((&seen.id, seen.word, seen.left, seen.apart.is_some(), &seen.parts), (&made.id, OfferWord::Open, Some(20 * SHARE), false, &Some(vec![])));
    assert_eq!(buyers[0].look(&chain, &format!("\n {text} ")).await, seen, "however somebody pastes it");
    assert_eq!(chain.waiting(), 0, "nothing has gone to the chain");

    let mut parts: Vec<Part> = Vec::new();
    for (buyer, shares, left) in [(&buyers[0], 5, 15), (&buyers[1], 7, 8), (&buyers[2], 8, 0)] {
        let told = buyer.check_part(&chain, &text, shares).await.offer.unwrap();
        assert_eq!((told.cost, told.left, told.own), (Some(shares * PRICE), Some((left + shares) * SHARE), false));
        let sent = buyer.buy(&chain, &text, shares).await.sent.unwrap();
        assert!(buyer.look(&chain, &text).await.moving && !ann.look(&chain, &text).await.moving, "only the buyer knows of it");
        assert_eq!(why(&buyer.buy(&chain, &text, 2).await), OfferWhy::Busy, "one at a time");
        chain.farm(0);
        assert_eq!(sent.after, Some(parts.len()));
        parts.push(Part { amount: shares * SHARE, cost: shares * PRICE, height: chain.height(), landing: true, coin: None });
        let ours = Part { coin: Some(sent.coin.clone()), ..parts.last().unwrap().clone() };
        let word = if left > 0 { OfferWord::Open } else { OfferWord::Landing };
        for who in [&ann, buyer] {
            let seen = who.look(&chain, &text).await;
            assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.moving), (word, Some(left * SHARE), left > 0, false));
            assert_eq!(seen.got, std::ptr::eq(who, buyer));
            let last = if seen.got { &ours } else { parts.last().unwrap() };
            let mut seen = seen.parts.unwrap();
            assert_eq!((seen.pop().as_ref(), seen.as_slice()), (Some(last), &parts[..parts.len() - 1]));
        }
        assert_eq!((chain.held(buyer.home_of(asset)), chain.held(buyer.home())), (shares * SHARE, TXCH - shares * PRICE - sent.fee));
        assert!(is_listed(&chain, buyer, &sent.coin).await);
    }
    // Each part is paid for good some blocks after it was sold, and all of it
    // once the last is.
    let landing = async || ann.look(&chain, &text).await.parts.unwrap().iter().map(|part| part.landing).collect::<Vec<_>>();
    chain.farm(PAID_BLOCKS - 4);
    for (word, still) in [(OfferWord::Landing, [true, true, true]), (OfferWord::Landing, [false, true, true]), (OfferWord::Landing, [false, false, true]), (OfferWord::Paid, [false; 3])] {
        assert_eq!((ann.word(&chain, &text).await, landing().await), (word, still.to_vec()));
        chain.farm(0);
    }
    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (80 * SHARE, 20 * PRICE));
    assert_eq!(why(&buyers[0].buy(&chain, &text, 2).await), OfferWhy::Gone);
}

/// What is left after a sale lies in a coin of its own. The seller brings it
/// home whenever they like, and after the end it is the only way to have it.
#[tokio::test]
async fn the_rest_comes_home() {
    for after_the_end in [false, true] {
        let (chain, ann, [ben, ..], asset) = a_seller_and_three_buyers();
        let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
        assert!(ben.buy(&chain, &text, 5).await.ok);
        chain.farm(0);
        assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (80 * SHARE, 5 * PRICE), "the other eighty are free");
        if after_the_end {
            chain.wait(HOUR);
            assert_eq!(why(&ben.buy(&chain, &text, 5).await), OfferWhy::Gone);
            chain.wait(ENDED_SECS);
        }
        let seen = ann.look(&chain, &text).await;
        let word = if after_the_end { OfferWord::Ended } else { OfferWord::Open };
        assert_eq!((seen.word, seen.left, seen.apart.is_some()), (word, Some(15 * SHARE), true));

        let told = ann.check(&chain, &text).await.offer.unwrap();
        assert_eq!((told.own, told.left, told.fee), (true, Some(15 * SHARE), Some(LOT_FEE + COIN_FEE)));
        let no = ben.back(&chain, &text).await;
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("this offer is not yours")));
        assert_eq!(why(&ann.back_for(&chain, &text, told.fee.unwrap() - 1).await), OfferWhy::Other);
        let sent = ann.back_for(&chain, &text, told.fee.unwrap()).await.sent.unwrap();
        assert_eq!((sent.goods, Some(sent.fee)), (units(asset, 15 * SHARE), told.fee));
        assert!(ann.look(&chain, &text).await.moving);
        assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Busy);
        chain.farm(0);
        for who in [&ann, &ben] {
            let seen = who.look(&chain, &text).await;
            assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.height), (OfferWord::Back, Some(15 * SHARE), false, Some(chain.height())));
            assert_eq!(seen.parts.unwrap().len(), 1);
        }
        assert_eq!(chain.unspent(ann.home_of(asset)).iter().filter(|c| hex::encode(c.coin_id()) == sent.coin).count(), 1);
        assert!(is_listed(&chain, &ann, &sent.coin).await);
        assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (95 * SHARE, 5 * PRICE - sent.fee));
        for no in [ann.check(&chain, &text).await, ann.back(&chain, &text).await] {
            assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("this offer was taken back already")));
        }
        assert_eq!(why(&ben.buy(&chain, &text, 5).await), OfferWhy::Gone);
    }
}

/// ⛓️ A sale that Chia undoes takes the later ones with it: they were out of
/// what it had left. Each buyer pays for what they have in the end, and the
/// seller has the rest.
#[tokio::test]
async fn a_sale_that_is_undone_takes_the_later_ones_with_it() {
    for forgotten in [false, true] {
        let (chain, ann, [ben, cid, dee], asset) = a_seller_and_three_buyers();
        let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
        let mut fees = Vec::new();
        for (buyer, shares) in [(&ben, 5), (&cid, 7)] {
            fees.push(buyer.buy(&chain, &text, shares).await.sent.unwrap().fee);
            chain.farm(0);
        }
        chain.farm(PAID_BLOCKS - 3);
        for buyer in [&ben, &cid] {
            buyer.settle(&chain).await;
        }
        let state = async |who: &Player| {
            let seen = who.look(&chain, &text).await;
            (seen.word, seen.left.unwrap() / SHARE, seen.apart.is_some(), seen.parts.unwrap().into_iter().map(|part| (part.amount / SHARE, part.landing, part.coin.is_some())).collect::<Vec<_>>())
        };
        assert_eq!(state(&cid).await, (OfferWord::Open, 8, true, vec![(5, true, false), (7, true, true)]));
        chain.undo(PAID_BLOCKS, forgotten);
        for who in [&ann, &ben, &cid] {
            assert_eq!(state(who).await, (OfferWord::Open, 20, false, vec![]));
        }
        if forgotten {
            // Cid's computer is the first to notice. What he bought from isn't
            // there any more, so that is over, and he can buy again.
            for _ in 0..2 {
                cid.settle(&chain).await;
                chain.farm(0);
            }
            assert!(!cid.lease.outgoing_pending() && chain.waiting() == 0);
            for _ in 0..2 {
                ben.settle(&chain).await;
                chain.farm(0);
            }
            assert_eq!(state(&cid).await, (OfferWord::Open, 15, true, vec![(5, true, false)]));
            fees[1] = cid.buy(&chain, &text, 7).await.sent.unwrap().fee;
        }
        // (Everybody had both, otherwise: they are in the next block.)
        chain.farm(0);
        assert_eq!(state(&ann).await, (OfferWord::Open, 8, true, vec![(5, true, false), (7, true, false)]));
        dee.buy(&chain, &text, 8).await.sent.unwrap();
        chain.farm(PAID_BLOCKS);
        assert_eq!(state(&ann).await, (OfferWord::Paid, 0, false, vec![(5, false, false), (7, false, false), (8, false, false)]));
        assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (80 * SHARE, 20 * PRICE));
        for ((buyer, shares), fee) in [(&ben, 5), (&cid, 7)].into_iter().zip(fees) {
            assert_eq!((chain.held(buyer.home_of(asset)), chain.held(buyer.home())), (shares * SHARE, TXCH - shares * PRICE - fee));
        }
    }
}

/// A lot that nobody bought from is an offer like any other: taken back with
/// a spend of the seller's coins, and over by itself at its end.
#[tokio::test]
async fn a_lot_that_nobody_bought_from_never_was_on_the_chain() {
    let (chain, ann, [ben, ..], asset) = a_seller_and_three_buyers();
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    let lead: Coin = chain.unspent(ann.home_of(asset))[0];
    assert!(ann.lease.is_on_offer(&lead.coin_id()));
    let no = ben.back(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("this offer is not yours")));
    // (Bringing it home takes a test coin.)
    assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Empty);
    assert_eq!(ann.check(&chain, &text).await.offer.unwrap().fee, Some(UNIT_FEE + COIN_FEE));
    chain.give(ann.home(), TXCH);
    let sent = ann.back(&chain, &text).await.sent.unwrap();
    assert_eq!((sent.goods, sent.fee), (units(asset, 100 * SHARE), UNIT_FEE + COIN_FEE));
    assert!(ann.look(&chain, &text).await.moving);
    // (Until it is deep enough its block may be undone, and a sale be in the
    // next one.)
    for (more, moving) in [(0, true), (PAID_BLOCKS - 2, true), (0, false)] {
        chain.farm(more);
        for who in [&ann, &ben] {
            let seen = who.look(&chain, &text).await;
            assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.moving), (OfferWord::Back, Some(20 * SHARE), false, moving));
        }
    }

    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    chain.wait(HOUR + ENDED_SECS);
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.left, seen.apart.is_some()), (OfferWord::Ended, Some(20 * SHARE), false));
    for no in [ann.check(&chain, &text).await, ann.back(&chain, &text).await] {
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("this offer has ended: its coins are free again")));
    }
    assert_eq!(why(&ben.buy(&chain, &text, 1).await), OfferWhy::Gone);
}

/// 🕰 The end of a lot is the chain's to keep, not the buyer's: that of its
/// first sale and that of every later one.
#[tokio::test]
async fn an_ended_lot_is_worth_nothing() {
    for opened in [false, true] {
        let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
        let made = ann.make_lot(&chain, asset, 20, 1).await;
        let (text, ends) = (made.text.unwrap(), made.terms.ends.unwrap());
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        // Signed in time, and sent too late.
        chain.wait(ends - chain.time() - 10 * BLOCK_SECS);
        assert!(ben.again().buy(&chain, &text, 5).await.ok);
        let late = chain.drop_waiting().remove(0);
        chain.wait(ends - chain.time() - BLOCK_SECS);
        assert!(chain.time() < ends && chain.judge(&late).is_ok(), "until the last block, {opened}");
        assert_eq!(ben.word(&chain, &text).await, OfferWord::Open);
        for no in [ben.check_part(&chain, &text, 5).await, ben.take(&chain, &text, units(asset, 5 * SHARE), coins(5 * PRICE)).await] {
            assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("this offer has ended")), "no block may come in time, {opened}");
        }
        chain.wait(BLOCK_SECS);
        assert!(chain.time() >= ends);
        assert_eq!(chain.push(late), Err("ASSERT_BEFORE_SECONDS_ABSOLUTE_FAILED".into()), "{opened}");
        assert_eq!(ann.word(&chain, &text).await, OfferWord::Open, "clocks differ: not said before every clock says so");
        chain.wait(ENDED_SECS);
        assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Ended, OfferWord::Ended));
    }
    // (That the first of these came in time is by more than a block.)
    assert!(TAKE_SECS >= 2 * BLOCK_SECS);
}

/// A purchase that never landed is over after some blocks. Its coin is free
/// again then, and what it would have bought can be bought.
#[tokio::test]
async fn a_purchase_that_got_lost_is_over() {
    for opened in [false, true] {
        let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
        let text = ann.make_lot_for(&chain, asset, 20, 1, 24 * HOUR).await.text.unwrap();
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        assert!(ben.buy(&chain, &text, 5).await.ok);
        let lost = chain.drop_waiting().remove(0);
        chain.farm(PAY_WINDOW_BLOCKS - 2);
        assert!(chain.judge(&lost).is_ok() && ben.look(&chain, &text).await.moving, "until the last block, {opened}");
        chain.farm(0);
        assert_eq!(chain.judge(&lost).unwrap_err(), "ASSERT_BEFORE_HEIGHT_ABSOLUTE_FAILED", "{opened}");
        chain.farm(10);
        ben.settle(&chain).await;
        assert!(!ben.lease.outgoing_pending() && !ben.look(&chain, &text).await.moving);
        assert!(ben.buy(&chain, &text, 5).await.ok, "{opened}");
    }
}

/// What is asked about a chain that never had the coins that a lot is made out
/// of, or not all of them.
#[tokio::test]
async fn a_lot_out_of_coins_that_the_chain_never_had() {
    let (chain, ann, [ben, ..], _) = a_seller_and_three_buyers();
    let shares = mint_as(&chain, &ann, &[10 * SHARE, 11 * SHARE], None);
    let asset = shares[0].info.asset_id;
    // (Nobody can sign for a coin that never was. That is not looked at before
    // somebody wants to buy.)
    let of = |units: &[Cat]| {
        let draft = Draft::new(&ann, units, 20, chain.time() + HOUR);
        draft.text_of(SpendBundle::new(draft.spends().0, Default::default()))
    };
    let elsewhere = Ledger::new();
    elsewhere.give(ben.home(), TXCH);
    let not_there = Cat::new(Coin::new(Bytes32::new([7; 32]), shares[1].coin.puzzle_hash, shares[1].coin.amount), shares[1].lineage_proof, shares[1].info);
    assert_eq!(ben.word(&chain, &of(&shares)).await, OfferWord::Open);
    for (chain, text) in [(&elsewhere, of(&shares)), (&chain, of(&[shares[0], not_there]))] {
        let seen = ben.look(chain, &text).await;
        assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.moving), (OfferWord::Unknown, Some(0), false, false));
        let taken = ben.take(chain, &text, units(asset, 5 * SHARE), coins(5 * PRICE)).await;
        for no in [ben.check_part(chain, &text, 5).await, taken, ann.check(chain, &text).await, ann.back(chain, &text).await] {
            assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("the chain does not know the coins of this offer")));
        }
    }
}

/// 🏁 Two buyers press at the same moment, before the first sale or after it,
/// and meet in one mempool or in the block: one has what they paid for, the
/// other pays nothing, is told so, and can buy from what is left.
#[tokio::test]
async fn two_buyers_press_at_the_same_moment() {
    for (meet_in_the_block, opened) in [(false, false), (true, false), (false, true), (true, true)] {
        let (chain, ann, [ben, cid, dan], asset) = a_seller_and_three_buyers();
        let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
        if opened {
            assert!(dan.buy(&chain, &text, 3).await.ok);
            chain.farm(0);
        }
        let sold = if opened { 3 } else { 0 };
        assert!(ben.buy(&chain, &text, 5).await.ok);
        let on_its_way = chain.mempool().remove(0);
        if meet_in_the_block {
            chain.drop_waiting();
        }
        assert!(cid.buy(&chain, &text, 7).await.ok, "nobody told that node of ben's");
        assert!(cid.look(&chain, &text).await.moving);
        if meet_in_the_block {
            chain.jump_the_queue(on_its_way);
        }
        chain.farm(0);
        let what = format!("{meet_in_the_block} {opened}");
        assert_eq!(chain.held(cid.home()), TXCH, "{what}: not even a fee");
        for who in [&ben, &cid] {
            let seen = who.look(&chain, &text).await;
            assert_eq!((seen.word, seen.left, seen.got), (OfferWord::Open, Some((15 - sold) * SHARE), std::ptr::eq(who, &ben)), "{what}");
        }
        // cid's coin is free again, and cid buys out of what is left.
        cid.settle(&chain).await;
        assert!(!cid.look(&chain, &text).await.moving);
        assert!(cid.buy(&chain, &text, 7).await.ok, "{what}");
        chain.farm(0);
        assert_eq!((chain.held(ben.home_of(asset)), chain.held(cid.home_of(asset))), (5 * SHARE, 7 * SHARE), "{what}");
        assert_eq!((ann.look(&chain, &text).await.left, chain.held(ann.home())), (Some((8 - sold) * SHARE), (12 + sold) * PRICE), "{what}");
    }
}

/// Somebody buys as the seller takes the rest back: the chain has one of the
/// two, and both nodes say the same of it.
#[tokio::test]
async fn a_part_bought_as_the_rest_is_taken_back_goes_one_way() {
    for (opened, sold) in [(false, false), (false, true), (true, false), (true, true)] {
        let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
        chain.give(ann.home(), TXCH);
        let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        let left = if opened { 16 } else { 20 };
        assert!(ann.back(&chain, &text).await.ok);
        let backs = chain.drop_waiting().remove(0);
        assert!(ben.buy(&chain, &text, 3).await.ok);
        let bens = chain.drop_waiting().remove(0);
        for bundle in if sold { [backs, bens] } else { [bens, backs] } {
            chain.jump_the_queue(bundle);
        }
        chain.farm(PAID_BLOCKS);
        // (ann sees by the chain alone that ben was faster.)
        chain.be_vague(true);
        ann.settle(&chain).await;
        chain.be_vague(false);
        ben.settle(&chain).await;
        for who in [&ann, &ben] {
            let seen = who.look(&chain, &text).await;
            let (word, left) = if sold { (OfferWord::Open, left - 3) } else { (OfferWord::Back, left) };
            assert_eq!((seen.word, seen.left, seen.moving, seen.apart.is_some()), (word, Some(left * SHARE), false, sold), "{opened} {sold}");
        }
        assert_eq!(chain.held(ben.home_of(asset)), if sold { 3 * SHARE } else { 0 });
        assert!(sold || chain.held(ben.home()) == TXCH, "ben paid nothing");
        assert!(chain.unspent(ann.home()).iter().chain(&chain.unspent(ben.home())).all(|c| !ann.lease.is_taken(&c.coin_id()) && !ben.lease.is_taken(&c.coin_id())));
        if sold {
            // And ann, who still wants it back, asks again.
            assert!(ann.back(&chain, &text).await.ok);
            chain.farm(0);
            assert_eq!(ann.word(&chain, &text).await, OfferWord::Back);
        }
        let away = if opened { 4 } else { 0 } + if sold { 3 } else { 0 };
        assert_eq!(chain.held(ann.home_of(asset)), (100 - away) * SHARE, "{opened} {sold}");
    }
}

/// Whoever buys a part or takes a lot back does not send the same again while
/// that is on its way, whatever else is in their wallet.
#[tokio::test]
async fn nobody_does_the_same_twice_at_a_time() {
    for opened in [false, true] {
        let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
        for who in [&ann, &ben] {
            chain.give(who.home(), TXCH);
            chain.give(who.home(), TXCH);
        }
        let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        assert!(ben.buy(&chain, &text, 5).await.ok);
        let no = ben.buy(&chain, &text, 5).await;
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Busy, Some("you are buying from this offer already")), "{opened}");
        chain.drop_waiting();
        assert!(ann.back(&chain, &text).await.ok);
        let no = ann.back(&chain, &text).await;
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Busy, Some("you are taking this offer back already")), "{opened}");
    }
}

/// Whoever has too little is told what a part costs, and what the network takes
/// for it with one coin.
#[tokio::test]
async fn an_empty_wallet_is_told_what_a_part_costs() {
    let (chain, ann, [_, cid, _], asset) = a_seller_and_three_buyers();
    let nobody = Player::new(9);
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    for opened in [false, true] {
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        let told = nobody.check_part(&chain, &text, 5).await.offer.unwrap();
        let fee = if opened { 0 } else { UNIT_FEE } + LOT_FEE + UNIT_FEE + 2 * COIN_FEE;
        assert_eq!((told.cost, told.fee), (Some(5 * PRICE), Some(fee)));
        assert_eq!(why(&nobody.buy(&chain, &text, 5).await), OfferWhy::Empty);
    }
}

/// A lot counts among the offers of a wallet that stand, until all of it is
/// sold.
#[tokio::test]
async fn a_wallet_has_so_many_lots_and_no_more() {
    let (chain, ann, [ben, ..], _) = a_seller_and_three_buyers();
    let asset = mint(&chain, &ann, &[20 * SHARE, 30 * SHARE, 40 * SHARE]);
    let other = ann.make_lot(&chain, asset, 40, 1).await.text.unwrap();
    let made = ann.make_lot(&chain, asset, 20, 1).await;
    let text = made.text.unwrap();
    // (Here they are all the same one, but for the first and the last.)
    for text in std::iter::repeat_n(&text, MAX_STANDING - 1).chain([&other]) {
        ann.book.keep(&ann.lease, Own { text: text.clone(), coins: Vec::new(), ends: made.terms.ends.unwrap(), lot: true }, chain.time()).unwrap();
    }
    let next = || ann.ask(&chain, serde_json::json!({"op": "weigh", "give": units(asset, SHARE), "want": coins(PRICE), "ends": chain.time() + HOUR, "holds": 0}));
    for (shares, stand) in [(5, true), (15, true), (0, false)] {
        let no = next().await;
        assert_eq!((no.ok, no.error.as_deref()), (!stand, stand.then_some("32 offers of yours stand already")), "{shares}");
        if shares > 0 {
            ben.settle(&chain).await;
            assert!(ben.buy(&chain, &text, shares).await.ok);
            chain.farm(0);
        }
    }
    // While the chain says nothing of one, it may stand still.
    chain.hide_the_spend(Some(Lot::read(&text).unwrap().lead.coin_id()));
    assert_eq!(next().await.error.as_deref(), Some("32 offers of yours stand already"));
}

/// As many as the seller said at least, and never so that some are left that
/// nobody could buy.
#[tokio::test]
async fn a_buyer_takes_as_many_as_a_lot_lets_them() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    let text = ann.make_lot(&chain, asset, 20, 4).await.text.unwrap();
    let asked = |units: u64| serde_json::json!({"op": "check", "text": text, "part": units});
    let told = |reply: OfferReply| (reply.why, reply.reach.map(|left| left / SHARE), reply.offer.and_then(|offer| offer.cost));
    for (shares, left) in [(20, 20), (4, 20), (7, 20), (16, 20), (10, 10), (6, 10), (4, 10), (5, 10)] {
        if left == 10 && ben.look(&chain, &text).await.left == Some(20 * SHARE) {
            assert!(cid.buy(&chain, &text, 10).await.ok);
            chain.farm(0);
        }
        assert_eq!(told(ben.check_part(&chain, &text, shares).await), (None, None, Some(shares * PRICE)), "{shares} of {left}");
    }
    for (shares, kind, left) in [(1, OfferWhy::Refused, None), (3, OfferWhy::Refused, None), (7, OfferWhy::Fewer, Some(10)), (9, OfferWhy::Fewer, Some(10)), (11, OfferWhy::Fewer, Some(10))] {
        assert_eq!(told(ben.check_part(&chain, &text, shares).await), (Some(kind), left, None), "{shares}");
        // Whatever the page thought was left.
        let taken = ben.take(&chain, &text, units(asset, shares * SHARE), coins(shares * PRICE)).await;
        assert_eq!(told(taken), (Some(kind), left, None), "{shares}");
    }
    // To the unit: a share and a bit costs a share and a bit.
    assert_eq!(told(ben.ask(&chain, asked(4 * SHARE + 1)).await), (None, None, Some(4 * PRICE + PRICE / SHARE)));
    assert_eq!(told(ben.ask(&chain, asked(4 * SHARE - 1)).await).0, Some(OfferWhy::Refused));
    // None named: what is left, and no price of it.
    let read = ben.ask(&chain, asked(0)).await.offer.unwrap();
    assert_eq!((read.left, read.cost, read.fee, read.own), (Some(10 * SHARE), None, None, false));
    // What the player was shown is what they get, or nothing.
    for (give, want) in [
        (units(asset, 5 * SHARE), coins(5 * PRICE - 1)),
        (units(asset, 5 * SHARE), coins(5 * PRICE + 1)),
        (units(asset, 5 * SHARE + 1), coins(5 * PRICE)),
        (units(Bytes32::new([7; 32]), 5 * SHARE), coins(5 * PRICE)),
        (units(asset, 5 * SHARE), units(asset, 5 * PRICE)),
        (coins(5 * PRICE), units(asset, 5 * SHARE)),
    ] {
        assert_eq!(why(&ben.take(&chain, &text, give, want).await), OfferWhy::Other);
    }
    assert_eq!(why(&ann.take(&chain, &text, units(asset, 5 * SHARE), coins(5 * PRICE)).await), OfferWhy::Refused, "it is ann's own");
    let fee = ben.check_part(&chain, &text, 5).await.offer.unwrap().fee.unwrap();
    assert_eq!(why(&ben.take_for(&chain, &text, units(asset, 5 * SHARE), coins(5 * PRICE), fee - 1).await), OfferWhy::Other, "nor for more to the network");
    assert_eq!(chain.waiting(), 0, "nothing was sent");
    // A lot is made for parts that somebody can buy.
    let ask = |op: &str, give: Goods, want: Goods, least: u64| serde_json::json!({"op": op, "give": give, "want": want, "least": least, "ends": chain.time() + HOUR, "holds": MOST_AMOUNT});
    for (give, want, least, words) in [
        (units(asset, 20), coins(20 * PRICE), 21, "all of it at most"),
        (units(asset, 20 * SHARE), coins(20 * PRICE), SHARE / 10, "it could be sold in 200 parts"),
        (units(asset, 20 * SHARE), coins(20 * LEAST_COINS_MOJOS), SHARE - 1, "its smallest part costs"),
        (units(asset, 80 * SHARE), coins(80 * SHARE - 1), 80 * SHARE, "an offer names"),
        (coins(PRICE), units(asset, 5), LEAST_COINS_MOJOS, "only units can be sold in parts"),
    ] {
        for op in ["weigh", "make"] {
            let no = ann.again().ask(&chain, ask(op, give.clone(), want.clone(), least)).await;
            assert_eq!(why(&no), OfferWhy::Refused, "{op}: {no:?}");
            assert!(no.error.as_ref().unwrap().contains(words), "{op}: {no:?}");
        }
    }
}

/// A lot of `who`'s as somebody could write it who has a wallet and a
/// compiler: `new` is what this node writes, to be changed from there.
struct Draft<'a> {
    who: &'a Player,
    units: Vec<Cat>,
    amount: u64,
    info: PartialOfferInfo,
    /// Only together with the first sale.
    with_a_sale: bool,
    /// What the seller's own spend says about the end.
    ends: Vec<u64>,
    beside: Conditions,
    /// The letters in a note to a coin that comes back to the seller.
    note: usize,
    /// The address that the lot's own coin is listed under, if not the
    /// seller's.
    listed_under: Option<Bytes32>,
    /// What the text says of the lot, if not what was signed.
    says: Option<PartialOfferInfo>,
}

fn mojos(amount: u64) -> NonZeroU64 {
    NonZeroU64::new(amount).unwrap()
}

impl<'a> Draft<'a> {
    fn new(who: &'a Player, units: &[Cat], shares: u64, ends: u64) -> Self {
        let asset = units[0].info;
        let info = PartialOfferInfo::from_amounts(
            PartialOfferAsset::Cat { asset_id: asset.asset_id, hidden_puzzle_hash: asset.hidden_puzzle_hash },
            PartialOfferAsset::Xch,
            who.home(),
            mojos(shares * SHARE),
            mojos(shares * PRICE),
        )
        .with_expiration(ends)
        .with_min_requested_amount(mojos(PRICE));
        Self { who, units: units.to_vec(), amount: shares * SHARE, info, with_a_sale: true, ends: vec![ends], beside: Conditions::new(), note: 0, listed_under: None, says: None }
    }

    /// The seller's spends, and the lot's own coin.
    fn spends(&self) -> (Vec<CoinSpend>, Coin) {
        let mut ctx = SpendContext::new();
        let mut spends = Spends::new(self.who.home());
        for unit in &self.units {
            spends.add(*unit);
        }
        let asset = self.units[0].info.asset_id;
        let memos = match self.listed_under {
            Some(address) => ctx.hint(address),
            None => self.info.creation_memos(&mut ctx),
        }
        .unwrap();
        let mut actions = vec![Action::send(Id::Existing(asset), self.info.p2_puzzle_hash(), self.amount, memos)];
        if self.note > 0 {
            let note = ctx.memos(&[Bytes::new(vec![0; self.note])]).unwrap();
            actions.push(Action::send(Id::Existing(asset), self.who.home(), 1, note));
        }
        let deltas = spends.apply(&mut ctx, &actions).unwrap();
        let own = spends.outputs.cats[&Id::Existing(asset)][0].coin;
        let mut conditions = self.beside.clone();
        if self.with_a_sale {
            conditions = conditions.assert_concurrent_spend(own.coin_id());
        }
        for end in &self.ends {
            conditions = conditions.assert_before_seconds_absolute(*end);
        }
        spends.conditions.required = conditions;
        let keys = [(self.who.home(), self.who.key.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
        (ctx.take(), own)
    }

    fn signed(&self) -> SpendBundle {
        sign_spends_of(T11, &[&self.who.key], self.spends().0).unwrap()
    }

    fn text(&self) -> String {
        self.text_of(self.signed())
    }

    fn text_of(&self, mut bundle: SpendBundle) -> String {
        let own = self.spends().1;
        let mut ctx = SpendContext::new();
        let hint = self.says.unwrap_or(self.info).alloc_hint(&mut ctx, None).unwrap();
        let place = Coin::new(own.parent_coin_info, PARTIAL_OFFER_HINT_PUZZLE_HASH, own.amount);
        bundle.coin_spends.push(CoinSpend::new(place, ctx.serialize(&hint).unwrap(), ctx.serialize(&()).unwrap()));
        text::written(&bundle, text::PARTS).unwrap()
    }
}

/// `text` with its spends changed, as anybody can who passes it on.
fn tampered(text: &str, change: impl FnOnce(&mut SpendBundle)) -> String {
    let mut bundle = text::read(text, text::PARTS).unwrap();
    change(&mut bundle);
    text::written(&bundle, text::PARTS).unwrap()
}

/// 🃏 Lots that are not what they look like. Each is refused as it is looked
/// over and as somebody tries to buy from it, before anything is sent.
#[tokio::test]
async fn a_false_lot_is_refused_before_anything_is_sent() {
    let (chain, ann, [ben, cid, _], _) = a_seller_and_three_buyers();
    let shares = mint_as(&chain, &ann, &[100 * SHARE], None);
    let asset = shares[0].info.asset_id;
    let worthless = mint_as(&chain, &ann, &[100 * SHARE], None);
    let on_a_string = mint_as(&chain, &ann, &[100 * SHARE], Some(Bytes32::new([0x4b; 32])));
    let ends = chain.time() + HOUR;
    let draft = || Draft::new(&ann, &shares, 20, ends);
    let honest = draft().text();
    let read = ben.check(&chain, &honest).await.offer.unwrap();
    assert_eq!(read.terms, Terms { give: units(asset, 20 * SHARE), want: coins(20 * PRICE), ends: Some(ends), least: Some(SHARE) }, "by hand, too");
    let made = ann.again().make_lot(&chain, asset, 20, 1).await;
    assert_eq!(made.terms, read.terms);

    let of_the_asset = |asset_id: Bytes32| PartialOfferAsset::Cat { asset_id, hidden_puzzle_hash: None };
    let says = |change: fn(&mut PartialOfferInfo)| {
        let mut info = draft().info;
        change(&mut info);
        Draft { says: Some(info), ..draft() }.text()
    };
    let signs = |change: fn(&mut PartialOfferInfo)| {
        let mut draft = draft();
        change(&mut draft.info);
        draft.text()
    };
    let ghost = {
        // A coin that lies where units would, and came from no units.
        let coin = chain.give(ann.home_of(asset), 5_000 * SHARE);
        let proof = LineageProof { parent_parent_coin_info: Bytes32::new([7; 32]), parent_inner_puzzle_hash: ann.home(), parent_amount: 5_000 * SHARE };
        Draft::new(&ann, &[Cat::new(coin, Some(proof), CatInfo::new(asset, None, ann.home()))], 20, ends)
    };
    let dust = {
        let mut dust = Draft::new(&ann, &mint_as(&chain, &ann, &[TXCH], None), TXCH / 10 / SHARE, ends);
        (dust.info.price, dust.info.min_requested_amount) = (PartialOfferPrice::new(mojos(2), mojos(1)), mojos(TXCH / 100));
        dust
    };
    let nine = mint_as(&chain, &ann, &[1, 2, 3, 4, 5, 6, 7, 8, 9].map(|n| n * SHARE), None);
    let hint_of = |text: &str| text::read(text, text::PARTS).unwrap().coin_spends.pop().unwrap();
    let other_signature = Draft { ends: vec![ends + 1], info: draft().info.with_expiration(ends + 1), ..draft() }.signed().aggregated_signature;

    let cheats = [
        ("its price is another", says(|i| i.price = PartialOfferPrice::new(mojos(1), mojos(PRICE / SHARE / 10))), "it cannot be read"),
        ("its smallest part is another", says(|i| i.min_requested_amount = mojos(5 * PRICE)), "it cannot be read"),
        ("its end is another", says(|i| i.expiration = i.expiration.map(|end| end + 60)), "it cannot be read"),
        ("the money goes to somebody else", says(|i| i.maker_puzzle_hash = Player::new(3).home()), "it cannot be read"),
        ("it is of another company", Draft { says: Some(PartialOfferInfo { offered_asset: of_the_asset(asset), ..Draft::new(&ann, &worthless, 20, ends).info }), ..Draft::new(&ann, &worthless, 20, ends) }.text(), "it cannot be read"),
        ("there are fewer in it", tampered(&honest, |b| b.coin_spends[1].coin.amount = 40 * SHARE), "it cannot be read"),
        ("nobody signed it", tampered(&honest, |b| b.aggregated_signature = Default::default()), "it cannot be taken"),
        ("somebody else signed it", tampered(&honest, |b| b.aggregated_signature = other_signature), "it cannot be taken"),
        ("its units come from nowhere", ghost.text_of(SpendBundle::new(ghost.spends().0, draft().signed().aggregated_signature)), "it cannot be read"),
        ("whoever made its units can take them back", Draft::new(&ann, &on_a_string, 20, ends).text(), "its units can be taken back by whoever made them"),
        ("it asks for units", signs(|i| i.requested_asset = PartialOfferAsset::Cat { asset_id: Bytes32::new([9; 32]), hidden_puzzle_hash: None }), "it does not ask for test coins"),
        ("it asks for a fee of its own", signs(|i| i.required_fee = Some(1)), "it asks for a fee of its own"),
        ("it has no end", signs(|i| i.expiration = None), "it has no end"),
        ("nobody could be the first", Draft { ends: vec![ends - 60], ..draft() }.text(), "its first sale has another end"),
        ("the first could buy later than the others", Draft { ends: vec![ends + 60], ..draft() }.text(), "its first sale has another end"),
        ("the first could buy at any time", Draft { ends: vec![], ..draft() }.text(), "its first sale has another end"),
        ("nobody could be the first, by the first of two ends", Draft { ends: vec![ends - 60, ends], ..draft() }.text(), "its first sale has another end"),
        ("nobody could be the first, by the second", Draft { ends: vec![ends, ends - 60], ..draft() }.text(), "its first sale has another end"),
        ("what is left goes to somebody else", signs(|i| i.maker_puzzle_hash = Player::new(3).home()), "what is left of it would go to somebody else"),
        ("its smallest part is all of it and more", signs(|i| i.min_requested_amount = mojos(20 * PRICE + 1)), "all of it at most"),
        ("it comes in no end of parts", signs(|i| i.min_requested_amount = mojos(PRICE / 10)), "it could be sold in 200 parts"),
        ("it costs next to nothing", signs(|i| (i.price, i.min_requested_amount) = (PartialOfferPrice::new(mojos(1), mojos(1_000)), mojos(1_000 * SHARE))), "an offer names"),
        ("its smallest part costs next to nothing", signs(|i| (i.price, i.min_requested_amount) = (PartialOfferPrice::new(mojos(1), mojos(LEAST_COINS_MOJOS / SHARE)), mojos(LEAST_COINS_MOJOS - 1))), "its smallest part costs"),
        ("its units cost next to nothing", dust.text(), "a unit costs one mojo at least"),
        ("its price is more than anybody can count", signs(|i| i.price = PartialOfferPrice::new(mojos(1), mojos(MOST_AMOUNT))), "too high"),
        ("it is made out of nine coins", Draft::new(&ann, &nine, 45, ends).text(), "it spends too many coins"),
        ("it holds only later", Draft { beside: Conditions::new().assert_height_absolute(chain.height() + 20), ..draft() }.text(), "it says more than"),
        ("somebody else has to sign", Draft { beside: Conditions::new().agg_sig_me(ann.key.public_key().derive_synthetic(), vec![1].into()), ..draft() }.text(), "it says more than"),
        ("it waits for a coin of somebody else's", Draft { beside: Conditions::new().assert_concurrent_spend(Bytes32::new([5; 32])), ..draft() }.text(), "it cannot be taken"),
        ("it waits for a word that nobody says", Draft { beside: Conditions::new().assert_puzzle_announcement(Bytes32::new([5; 32])), ..draft() }.text(), "it cannot be taken"),
        ("it says a lot", Draft { note: 6_500, ..draft() }.text(), "it costs more to check"),
        ("it says no end of things", Draft { note: 9_000, ..draft() }.text(), "it says too much"),
        ("its puzzle has no end", tampered(&honest, |b| b.coin_spends[0].puzzle_reveal = SpendContext::new().serialize(&Bytes::new(vec![7; 9_000])).unwrap()), "it says too much"),
        ("it does not say what it is", tampered(&honest, |b| drop(b.coin_spends.pop())), "it cannot be read"),
        ("it says so twice", tampered(&honest, |b| b.coin_spends.push(hint_of(&honest))), "it cannot be read"),
        ("it is made out of nothing", tampered(&honest, |b| drop(b.coin_spends.remove(0))), "it does not say what it is made out of"),
        ("it is made out of something else", tampered(&honest, |b| b.coin_spends[0] = Draft::new(&ann, &worthless, 20, ends).signed().coin_spends.remove(0)), "it does not say what it is made out of"),
        ("it is a whole offer by another name", {
            let whole = ann.again().make(&chain, units(asset, 20 * SHARE), coins(20 * PRICE)).await.text.unwrap();
            text::written(&text::read(&whole, text::WHOLE).unwrap(), text::PARTS).unwrap()
        }, "it is not made out of a plain wallet"),
    ];
    for (what, text, words) in &cheats {
        let checked = ben.check_part(&chain, text, 5).await;
        assert_eq!(why(&checked), OfferWhy::Refused, "{what}");
        assert!(checked.error.as_ref().unwrap().contains(words), "{what}: {checked:?}");
        // Whatever the player was told that it says.
        let taken = ben.take(&chain, text, units(asset, 5 * SHARE), coins(5 * PRICE)).await;
        assert!(matches!(why(&taken), OfferWhy::Refused | OfferWhy::Other), "{what}: {taken:?}");
        assert_eq!(chain.waiting(), 0, "{what}: nothing was sent");
        // And on the board it is nothing, or one that nobody can buy from.
        let _ = cid.ask(&chain, serde_json::json!({"op": "look", "offers": [text]})).await.seen.unwrap();
    }
    // A lot by its other name is no offer either.
    let other = text::written(&text::read(&honest, text::PARTS).unwrap(), text::WHOLE).unwrap();
    assert_eq!(why(&ben.check(&chain, &other).await), OfferWhy::Refused);
}

/// What the lot's own coin is told as somebody buys: the coin that it hands
/// over, by its puzzle hash and its amount, among other things.
type Told = PartialOfferSolution<(Bytes32, (u64, NodePtr)), NodePtr, NodePtr>;

/// `bundle` with something else said to the lot's own coin `own`. Nobody has
/// to sign for that.
fn told_otherwise(bundle: &SpendBundle, own: Coin, change: impl FnOnce(&mut Told)) -> SpendBundle {
    let mut changed = bundle.clone();
    let spend = changed.coin_spends.iter_mut().find(|s| s.coin == own).expect("the lot's own coin is spent");
    let mut ctx = SpendContext::new();
    let solution = ctx.alloc(&spend.solution).unwrap();
    let mut whole: CatSolution<P2OneOfManySolution<NodePtr, Told>> = ctx.extract(solution).unwrap();
    change(&mut whole.inner_puzzle_solution.solution);
    spend.solution = ctx.serialize(&whole).unwrap();
    changed
}

/// Where a lot's own coin lies by now.
pub(crate) fn own_coin(chain: &Ledger, text: &str) -> PartialOffer {
    let lot = Lot::read(text).unwrap();
    let mut at = lot.first;
    while chain.spent_at(at.coin.coin_id()).is_some() {
        let Step::Sold { rest: Some(rest), .. } = lot.step(&at, &chain.spent(at.coin.coin_id()).1).unwrap() else { panic!("something is left") };
        at = rest;
    }
    at
}

/// 🕵 Whoever sees a purchase on its way can neither take it apart, nor turn
/// what it gives to themselves, nor have more of the lot for the same money.
#[tokio::test]
async fn nobody_in_between_can_help_themselves_to_a_part() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    let thief = Player::new(66).home();
    let settlement = AssetInfo::new().settlement_puzzle_hash(None).unwrap();
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    for opened in [false, true] {
        if opened {
            assert!(cid.buy(&chain, &text, 4).await.ok);
            chain.farm(0);
        }
        let own = own_coin(&chain, &text).coin;
        assert!(ben.again().buy(&chain, &text, 5).await.ok);
        let honest = chain.drop_waiting().remove(0);
        assert!(chain.judge(&honest).is_ok());
        assert_eq!(told_otherwise(&honest, own, |_| ()), honest);
        for (what, cheat) in [
            ("the shares go to the thief", told_otherwise(&honest, own, |told| told.create_coin_rest.as_mut().unwrap().0 = thief)),
            ("nothing is handed over", told_otherwise(&honest, own, |told| told.create_coin_rest = None)),
            ("more is handed over", told_otherwise(&honest, own, |told| told.create_coin_rest.as_mut().unwrap().1 .0 += SHARE)),
            ("less is handed over", told_otherwise(&honest, own, |told| told.create_coin_rest.as_mut().unwrap().1 .0 -= SHARE)),
            ("more is taken out for the same money", told_otherwise(&honest, own, |told| {
                told.other_asset_amount += PRICE;
                told.create_coin_rest.as_mut().unwrap().1 .0 += SHARE;
            })),
            ("less is taken out for the same money", told_otherwise(&honest, own, |told| {
                told.other_asset_amount -= PRICE;
                told.create_coin_rest.as_mut().unwrap().1 .0 -= SHARE;
            })),
            ("it is another coin", told_otherwise(&honest, own, |told| told.my_proof.amount += SHARE)),
            ("it goes on as another lot", told_otherwise(&honest, own, |told| told.my_proof.inner_puzzle_hash = thief)),
        ] {
            assert!(chain.judge(&cheat).is_err(), "{what}, {opened}");
        }
        let mut stolen = 0;
        for at in 0..honest.coin_spends.len() {
            let mut less = honest.clone();
            less.coin_spends.remove(at);
            assert!(chain.judge(&less).is_err(), "without spend {at}, {opened}");
            // …or with one that pays somebody else.
            let mut turned = honest.clone();
            let spend = &mut turned.coin_spends[at];
            let mut ctx = SpendContext::new();
            let (reveal, solution) = (ctx.alloc(&spend.puzzle_reveal).unwrap(), ctx.alloc(&spend.solution).unwrap());
            let puzzle = Puzzle::parse(&ctx, reveal);
            let turn = |solution: SettlementPaymentsSolution| {
                let payments = solution.notarized_payments.into_iter().map(|n| {
                    let to = n.payments.into_iter().map(|p| Payment::new(thief, p.amount, p.memos)).collect();
                    NotarizedPayment::new(n.nonce, to)
                });
                SettlementPaymentsSolution::new(payments.collect())
            };
            if spend.coin.puzzle_hash == settlement {
                let theirs = turn(ctx.extract(solution).unwrap());
                spend.solution = ctx.serialize(&theirs).unwrap();
            } else if let Some(unit) = Cat::parse(&ctx, spend.coin, puzzle, solution).unwrap().filter(|unit| unit.cat.info.p2_puzzle_hash == settlement) {
                let theirs = turn(ctx.extract(unit.p2_solution).unwrap());
                let theirs = ctx.alloc(&theirs).unwrap();
                let mut whole: CatSolution<NodePtr> = ctx.extract(solution).unwrap();
                whole.inner_puzzle_solution = theirs;
                spend.solution = ctx.serialize(&whole).unwrap();
            } else {
                continue;
            }
            stolen += 1;
            assert_ne!(turned, honest);
            assert!(chain.judge(&turned).is_err(), "spend {at} pays the thief, {opened}");
        }
        assert_eq!(stolen, 2, "what it gives, and what is paid for it");
        // The seller's half by itself opens nothing: no units lie still that
        // nobody has bought from.
        if !opened {
            assert!(chain.judge(&Lot::read(&text).unwrap().sellers_half()).unwrap_err().contains("AssertConcurrentSpendFailed"));
        }
    }
    // Only the seller takes the rest back.
    let lot = Lot::read(&text).unwrap();
    let at = own_coin(&chain, &text);
    let thief = Player::new(66);
    let purse = super::form::Purse { coins: vec![chain.give(thief.home(), TXCH)], units: Vec::new() };
    assert!(lot.rest_back(T11, &thief.key, at, purse, LOT_FEE + COIN_FEE).is_err());
}

/// 🖊 Whoever buys a part writes what the lot's own coin is told, and at the
/// first sale what the seller's coin is told as well. Whoever passes the
/// seller's own transaction on could write it anew, too: nobody signs for more
/// of it than one thing. However that was done, everybody sees what was sold,
/// and where the rest is.
#[tokio::test]
async fn however_it_is_written_everybody_sees_where_the_rest_is() {
    let (chain, ann, [ben, ..], asset) = a_seller_and_three_buyers();
    chain.give(ann.home(), TXCH);
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    let lot = Lot::read(&text).unwrap();
    assert!(ben.buy(&chain, &text, 5).await.ok);
    let bought = chain.mempool().remove(0);
    let ways = as_the_chain_takes_it(&chain, &bought, lot.lead);
    assert!(ways.len() > 20, "{}", ways.len());
    for spend in ways {
        assert!(lot.is_opened_by(&spend), "{}", hex::encode(spend.solution));
        let again = written_again(&lot.first, lot.lead, &spend).and_then(|text| Lot::read(&text));
        let again = again.unwrap_or_else(|e| panic!("{e}: {}", hex::encode(spend.solution)));
        assert_eq!((again.lead, again.first, again.terms()), (lot.lead, lot.first, lot.terms()));
    }
    let (own, rest) = (lot.first, lot.first.child(5 * PRICE).unwrap());
    let handed = Coin::new(own.coin.coin_id(), counter(asset), 5 * SHARE);
    let ways = as_the_chain_takes_it(&chain, &bought, own.coin);
    assert!(ways.len() > 20, "{}", ways.len());
    for spend in ways {
        let said = (lot.step(&own, &spend).ok(), super::sold(own.coin, &spend, asset), super::parts::own_coin(own.coin, &spend).map(|at| at.info));
        let sold = Step::Sold { units: 5 * SHARE, price: 5 * PRICE, handed, rest: Some(rest) };
        assert_eq!(said, (Some(sold), Some(Sold { units: 5 * SHARE, price: 5 * PRICE }), Some(own.info)), "{}", hex::encode(spend.solution));
    }
    chain.farm(0);
    assert!(ann.back(&chain, &text).await.ok);
    let ways = as_the_chain_takes_it(&chain, &chain.mempool()[0], rest.coin);
    assert!(ways.len() > 20, "{}", ways.len());
    for spend in ways {
        assert_eq!((lot.step(&rest, &spend).ok(), super::sold(rest.coin, &spend, asset)), (Some(Step::Back), None), "{}", hex::encode(spend.solution));
    }
}

/// `bundle` with something odd said to its coin `of`, in every place where the
/// chain takes that.
fn oddly_told(bundle: &SpendBundle, of: Coin) -> SpendBundle {
    told(bundle, of, |ctx, told| {
        let told = [0, 1, 3, 4].into_iter().fold(told, |told, at| with_item(ctx, told, &[at], with_more));
        let told = with_item(ctx, told, &[5], huge);
        with_more(ctx, told)
    })
}

/// …and if that is a lot's own coin, in those of its puzzle as well: what the
/// price stands in, and which of the two puzzles it is, which only the last bit
/// says.
fn oddly_bought(bundle: &SpendBundle, own: Coin) -> SpendBundle {
    let bundle = told(bundle, own, |ctx, told| with_item(ctx, told, &[0, 2], with_more));
    oddly_told(&told(&bundle, own, |ctx, told| with_item(ctx, told, &[0, 0, 0], huge)), own)
}

/// Whatever program somebody buys with, and whoever writes a transaction anew
/// on its way: everybody knows what is left, and the seller has it.
#[tokio::test]
async fn whatever_program_buys_the_rest_is_the_sellers() {
    let (chain, ann, [ben, cid, dan], asset) = a_seller_and_three_buyers();
    chain.give(ann.home(), TXCH);
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    let lot = Lot::read(&text).unwrap();
    assert!(ben.buy(&chain, &text, 5).await.ok);
    let bought = oddly_told(&chain.drop_waiting().remove(0), lot.lead);
    chain.push(oddly_bought(&bought, lot.first.coin)).unwrap();
    chain.farm(0);
    // cid's program has the shares go home at once.
    let at = own_coin(&chain, &text);
    chain.push(oddly_bought(&by_hand(&chain, &cid, at, 4 * PRICE, cid.home(), 4), at.coin)).unwrap();
    chain.farm(0);
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(cid.home_of(asset)), chain.held(at.coin.puzzle_hash)), (5 * SHARE, 4 * SHARE, 11 * SHARE));
    for who in [&ann, &ben, &cid, &dan] {
        let seen = who.look(&chain, &text).await;
        let parts = seen.parts.unwrap().iter().map(|part| (part.amount / SHARE, part.cost / PRICE, part.coin.is_some())).collect::<Vec<_>>();
        assert_eq!((seen.word, seen.left, parts), (OfferWord::Open, Some(11 * SHARE), vec![(5, 5, std::ptr::eq(who, &ben)), (4, 4, false)]));
    }
    // Others buy from it, and the seller finds it with the 24 words alone.
    assert_eq!(dan.buy(&chain, &text, 2).await.sent.unwrap().after, Some(2));
    chain.farm(0);
    let again = ann.again();
    let found = own_lots(&chain, &again).await.remove(0);
    assert_eq!((found.word, found.left, found.terms), (OfferWord::Open, Some(9 * SHARE), lot.terms()));
    let rest = own_coin(&chain, &text).coin;
    assert!(again.back(&chain, &found.text.unwrap()).await.ok);
    chain.push(oddly_bought(&chain.drop_waiting().remove(0), rest)).unwrap();
    chain.farm(0);
    assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Back, OfferWord::Back));

    // All that came home is for sale like any other. And who pays for five of
    // the last three has those three, and the seller has the money.
    ann.settle(&chain).await;
    let next = ann.make_lot(&chain, asset, 89, 1).await.text.unwrap();
    assert_eq!(Lot::read(&next).unwrap().coins.len(), 2, "what lay beside, and the rest");
    ben.settle(&chain).await;
    chain.give(ben.home(), 2 * TXCH);
    assert!(ben.buy(&chain, &next, 86).await.ok);
    chain.farm(0);
    let (last, before) = (own_coin(&chain, &next), chain.held(ann.home()));
    chain.push(by_hand(&chain, &cid, last, 5 * PRICE, cid.home(), 3)).unwrap();
    chain.farm(0);
    let seen = ann.look(&chain, &next).await;
    let part = seen.parts.unwrap().pop().unwrap();
    assert_eq!((seen.word, seen.left, part.amount, part.cost), (OfferWord::Landing, Some(0), 3 * SHARE, 5 * PRICE));
    assert_eq!((chain.held(ann.home()) - before, chain.held(cid.home_of(asset)), chain.held(ann.home_of(asset))), (5 * PRICE, 7 * SHARE, 0));
}

/// ⚛️ A purchase is one: no part of it could be in a block without the rest,
/// not even for somebody who had every signature by itself.
#[tokio::test]
async fn no_part_of_a_purchase_stands_alone() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let asset = mint(&chain, &ann, &[10 * SHARE, 11 * SHARE]);
    for _ in 0..3 {
        chain.give(ben.home(), 3 * PRICE);
    }
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    // (Whoever farms a block can put spends into it that pay no fee.)
    let stands = |spends: &[CoinSpend]| {
        let judged = chain.judge(&sign_spends_of(T11, &[&ann.key, &ben.key], spends.to_vec()).unwrap());
        judged.is_ok() || judged.unwrap_err() == "INVALID_FEE_LOW_FEE"
    };
    // First the seller's two coins, the lot's, what it hands over, two of the
    // buyer's and the payment; then the lot's and those after it.
    for spends in [7, 5] {
        let buyer = ben.again();
        assert!(buyer.buy(&chain, &text, 5).await.ok);
        let whole = chain.drop_waiting().remove(0);
        assert_eq!(whole.coin_spends.len(), spends);
        assert!(whole.coin_spends.iter().filter(|s| s.coin.puzzle_hash == ben.home()).all(|s| buyer.lease.is_taken(&s.coin.coin_id())), "all parked");
        assert!(stands(&whole.coin_spends));
        for part in 1..(1u32 << spends) - 1 {
            let some = whole.coin_spends.iter().enumerate().filter(|(at, _)| part & (1 << at) != 0).map(|(_, s)| s.clone()).collect::<Vec<_>>();
            assert!(!stands(&some), "{part:b} of {spends}");
        }
        chain.push(whole).unwrap();
        chain.farm(0);
        chain.give(ben.home(), 5 * PRICE);
    }
    // As the rest comes home, too.
    chain.give(ann.home(), TXCH);
    assert!(ann.back(&chain, &text).await.ok);
    let whole = chain.drop_waiting().remove(0);
    assert_eq!((whole.coin_spends.len(), stands(&whole.coin_spends)), (2, true));
    for alone in whole.coin_spends {
        assert!(!stands(std::slice::from_ref(&alone)), "{:?}", alone.coin);
    }
}

/// `who` pays for `parts` of lots, each a lot's own coin and how many shares,
/// all in one go, but only `payments` of those times. What the coins hand over
/// goes to `who`.
fn bought_at_once(chain: &Ledger, who: &Player, parts: &[(PartialOffer, u64)], payments: usize) -> SpendBundle {
    let mut ctx = SpendContext::new();
    let mut offers: Vec<_> = parts.iter().map(|(at, shares)| at.fill(&mut ctx, shares * PRICE).unwrap().offer).collect();
    let mut spends = Spends::new(who.home());
    spends.add(chain.give(who.home(), TXCH));
    let mut actions = Vec::new();
    for (n, offer) in offers.iter().enumerate() {
        spends.add(offer.offered_coins().clone());
        if n < payments {
            actions.extend(offer.requested_payments().actions());
        }
    }
    actions.push(Action::fee(30 * COIN_FEE));
    let deltas = spends.apply(&mut ctx, &actions).unwrap();
    let keys = [(who.home(), who.key.public_key().derive_synthetic())].into_iter().collect();
    spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
    let theirs = sign_spends_of(T11, &[&who.key], ctx.take()).unwrap();
    let mut whole = offers.remove(0);
    for offer in offers {
        whole.extend(offer).unwrap();
    }
    whole.take(theirs)
}

/// Two parts for the same price are two payments: of two lots, and of one
/// whose rest is bought from in the same block.
#[tokio::test]
async fn one_payment_does_not_buy_two_parts() {
    let (chain, ann, [ben, cid, _], _) = a_seller_and_three_buyers();
    let asset = mint(&chain, &ann, &[20 * SHARE, 30 * SHARE]);
    let lots = [ann.make_lot(&chain, asset, 20, 1).await.text.unwrap(), ann.make_lot(&chain, asset, 30, 1).await.text.unwrap()];
    for text in &lots {
        assert!(cid.buy(&chain, text, 1).await.ok);
        chain.farm(0);
        cid.settle(&chain).await;
    }
    let [one, other] = [own_coin(&chain, &lots[0]), own_coin(&chain, &lots[1])];
    let next = one.child(5 * PRICE).unwrap();
    for parts in [[(one, 5), (other, 5)], [(one, 5), (next, 5)]] {
        assert!(chain.judge(&bought_at_once(&chain, &ben, &parts, 2)).is_ok());
        assert!(chain.judge(&bought_at_once(&chain, &ben, &parts, 1)).is_err());
    }
}

/// `who` pays `price` for what comes out of `at`, with a program that has these
/// `shares` handed over to the puzzle `to` right away. (Nobody signs for that,
/// so ours does not.)
fn by_hand(chain: &Ledger, who: &Player, at: PartialOffer, price: u64, to: Bytes32, shares: u64) -> SpendBundle {
    let mut ctx = SpendContext::new();
    // (The library lets nobody pay for more than what is left.)
    let offer = at.fill(&mut ctx, shares * PRICE).unwrap().offer;
    let mut spends = Spends::new(who.home());
    spends.add(chain.give(who.home(), TXCH));
    let mut pays = RequestedPayments::new();
    pays.xch.push(at.notarized_payment(&mut ctx, price).unwrap());
    let mut actions = pays.actions();
    actions.push(Action::fee(20 * COIN_FEE));
    let deltas = spends.apply(&mut ctx, &actions).unwrap();
    let keys = [(who.home(), who.key.public_key().derive_synthetic())].into_iter().collect();
    spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
    let whole = offer.take(sign_spends_of(T11, &[&who.key], ctx.take()).unwrap());
    told_otherwise(&whole, at.coin, |told| {
        told.other_asset_amount = price;
        told.create_coin_rest.as_mut().unwrap().0 = to;
    })
}

/// Somebody buys a part and gives it to the lot: it lies where the rest does,
/// under the same terms. The rest is still what it was, and nobody has
/// anything of the seller's for it.
#[tokio::test]
async fn what_somebody_puts_into_a_lot_is_not_taken_for_the_rest() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    assert!(cid.buy(&chain, &text, 4).await.ok);
    chain.farm(0);
    // ben pays for five, and has them handed over to the lot.
    let at = own_coin(&chain, &text);
    chain.push(by_hand(&chain, &ben, at, 5 * PRICE, at.info.p2_puzzle_hash(), 5)).unwrap();
    chain.farm(0);
    assert_eq!(chain.held(at.coin.puzzle_hash), 16 * SHARE, "the rest, and what ben put there");
    for who in [&ann, &ben, &cid] {
        let seen = who.look(&chain, &text).await;
        assert_eq!((seen.word, seen.left), (OfferWord::Open, Some(11 * SHARE)));
        let sold = seen.parts.unwrap();
        assert_eq!((sold.len(), sold[1].amount, sold[1].cost, sold[1].coin.is_some()), (2, 5 * SHARE, 5 * PRICE, false));
    }
    // Both lie there by one spend, and a payment is named by that: so one
    // payment empties both. ben has paid for five twice by then, and has ten.
    let rest = at.child(5 * PRICE).unwrap();
    let given = PartialOffer::new(Coin::new(at.coin.coin_id(), at.coin.puzzle_hash, 5 * SHARE), rest.lineage_proof, at.info);
    let before = chain.held(ann.home());
    chain.push(bought_at_once(&chain, &ben, &[(rest, 5), (given, 5)], 1)).unwrap();
    chain.farm(0);
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ann.home()) - before), (10 * SHARE, 5 * PRICE));
    assert_eq!((ann.look(&chain, &text).await.left, chain.held(ann.home())), (Some(6 * SHARE), 14 * PRICE), "fourteen were sold, and paid for");
}

/// What somebody paid for a part is read off the spend of the lot's own coin,
/// whoever looks. What else becomes of a lot was no sale.
#[tokio::test]
async fn the_chain_says_what_a_part_went_for() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    let other = Bytes32::new([9; 32]);
    chain.give(ann.home(), TXCH);
    let sold = |coin: Coin, asset: Bytes32| super::sold(coin, &chain.spent(coin.coin_id()).1, asset).map(|sold| (sold.units, sold.price));
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    let lot = Lot::read(&text).unwrap();
    for (buyer, shares) in [(&ben, 5), (&cid, 7)] {
        let at = own_coin(&chain, &text).coin;
        assert!(buyer.buy(&chain, &text, shares).await.ok);
        chain.farm(0);
        assert_eq!((sold(at, asset), sold(at, other)), (Some((shares * SHARE, shares * PRICE)), None));
    }
    assert_eq!(sold(lot.lead, asset), None, "that made the lot");
    let rest = own_coin(&chain, &text).coin;
    assert!(ann.back(&chain, &text).await.ok);
    chain.farm(0);
    assert_eq!(sold(rest, asset), None, "that was taken back");
    // The spend of another coin says nothing of this one.
    assert!(super::sold(lot.lead, &chain.spent(lot.first.coin.coin_id()).1, asset).is_none());
    let mixed_up = lot.step(&lot.first, &chain.spent(lot.lead.coin_id()).1).unwrap_err();
    assert!(mixed_up.to_string().contains("another coin"), "nor that it was taken back: {mixed_up}");

    // Lots that other programs wrote, by the spend that fills them.
    let of = |asset_id: Bytes32, hidden_puzzle_hash: Option<Bytes32>| PartialOfferAsset::Cat { asset_id, hidden_puzzle_hash };
    let (ours, coins) = (of(asset, None), PartialOfferAsset::Xch);
    for (what, gives, wants, sells) in [
        ("units for test coins", ours, coins, Some((5 * SHARE, 5 * PRICE))),
        ("units for others", ours, of(other, None), None),
        ("other units", of(other, None), coins, None),
        ("units that can be taken back", of(asset, Some(other)), coins, None),
        ("test coins", coins, coins, None),
        ("test coins for units", coins, ours, None),
    ] {
        let info = PartialOfferInfo::from_amounts(gives, wants, ann.home(), mojos(20 * SHARE), mojos(20 * PRICE));
        let proof = LineageProof { parent_parent_coin_info: other, parent_inner_puzzle_hash: ann.home(), parent_amount: 20 * SHARE };
        let at = PartialOffer::new(Coin::new(other, info.puzzle_hash(), 20 * SHARE), (gives != coins).then_some(proof), info);
        let mut ctx = SpendContext::new();
        let spend = at.fill_spend(&mut ctx, 5 * PRICE).unwrap();
        let spend = crate::chia_chain::PuzzleAndSolution { puzzle_reveal: ctx.serialize(&spend.puzzle).unwrap(), solution: ctx.serialize(&spend.solution).unwrap() };
        assert_eq!(super::sold(at.coin, &spend, asset).map(|sold| (sold.units, sold.price)), sells, "{what}");
    }
}

/// Another program may put the units onto the chain right away. They lie apart
/// then before anybody has bought, and the seller can bring them home.
#[tokio::test]
async fn a_lot_that_was_opened_without_a_sale() {
    let (chain, ann, [ben, ..], _) = a_seller_and_three_buyers();
    let shares = mint_as(&chain, &ann, &[100 * SHARE], None);
    let asset = shares[0].info.asset_id;
    chain.give(ann.home(), TXCH);
    for buys in [false, true] {
        let units_of_ann = chain.unspent(ann.home_of(asset)).into_iter().map(|coin| chain.unit(coin)).collect::<Vec<_>>();
        let draft = Draft { with_a_sale: false, ..Draft::new(&ann, &units_of_ann, 20, chain.time() + HOUR) };
        let text = draft.text();
        let half = Lot::read(&text).unwrap().sellers_half();
        // (Its own fee is nothing: a farmer has to like it.)
        let coin = chain.give(ann.home(), TXCH);
        let mut ctx = SpendContext::new();
        let mut spends = Spends::new(ann.home());
        spends.add(coin);
        let deltas = spends.apply(&mut ctx, &[Action::fee(10 * COIN_FEE)]).unwrap();
        let keys = [(ann.home(), ann.key.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
        let fee = sign_spends_of(T11, &[&ann.key], ctx.take()).unwrap();
        chain.push(SpendBundle::aggregate(&[half, fee])).unwrap();
        chain.farm(0);
        let seen = ben.look(&chain, &text).await;
        assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.parts), (OfferWord::Open, Some(20 * SHARE), true, Some(vec![])));
        if buys {
            assert!(ben.buy(&chain, &text, 5).await.ok);
            chain.farm(0);
        }
        chain.wait(HOUR + ENDED_SECS);
        assert_eq!(ann.word(&chain, &text).await, OfferWord::Ended);
        assert!(ann.again().back(&chain, &text).await.ok);
        chain.farm(0);
        // (Nobody bought, it has ended, and nothing lies apart: it is over.)
        let seen = ann.look(&chain, &text).await;
        assert_eq!((seen.word, seen.apart.is_some()), (if buys { OfferWord::Back } else { OfferWord::Ended }, false));
        assert_eq!(chain.held(ann.home_of(asset)), if buys { 95 } else { 100 } * SHARE);
    }
}

/// What is left of a lot lies in a coin that only its text leads to. So the
/// text is kept until that has come home, across a restart, and whatever else
/// is offered since.
#[tokio::test]
async fn a_restart_forgets_no_rest() {
    let (chain, ann, [ben, ..], _) = a_seller_and_three_buyers();
    let asset = mint(&chain, &ann, &[100 * SHARE, 30 * SHARE]);
    chain.give(ann.home(), TXCH);
    let dir = Folder::new();
    ann.book.restore(&dir.file(), &ann.lease);
    let bought_from = ann.make_lot(&chain, asset, 30, 1).await.text.unwrap();
    let left_alone = ann.make_lot(&chain, asset, 100, 1).await.text.unwrap();
    assert!(ben.buy(&chain, &bought_from, 5).await.ok);
    chain.wait(HOUR + ENDED_SECS);
    let ann = ann.again();
    ann.book.restore(&dir.file(), &ann.lease);
    let seen = own_lots(&chain, &ann).await;
    let said = seen.iter().map(|s| (s.text.as_ref().unwrap(), s.word, s.left.unwrap() / SHARE, s.apart.is_some())).collect::<Vec<_>>();
    assert_eq!(said, [(&left_alone, OfferWord::Ended, 100, false), (&bought_from, OfferWord::Ended, 25, true)]);

    // Seventy more, long over. What lies apart makes room for none of them.
    let ann = ann.again();
    ann.book.restore(&dir.file(), &ann.lease);
    assert_eq!(kept_among_many(&ann), [bought_from.clone()], "the other one had nothing to bring home");
    // Once it is home, and deep in the chain, it is like any other.
    assert!(ann.back(&chain, &bought_from).await.ok);
    chain.farm(0);
    assert_eq!(ann.word(&chain, &bought_from).await, OfferWord::Back);
    assert_eq!(kept_among_many(&ann), [bought_from.clone()], "a block can be taken back");
    chain.farm(40);
    let ann = ann.again();
    ann.book.restore(&dir.file(), &ann.lease);
    assert_eq!(ann.word(&chain, &bought_from).await, OfferWord::Back);
    assert!(kept_among_many(&ann).is_empty());
    assert_eq!(chain.held(ann.home_of(asset)), 125 * SHARE);
}

/// The texts of `who`'s own lots, the latest first, once all of them have ended
/// and seventy other offers after them.
fn kept_among_many(who: &Player) -> Vec<String> {
    for n in 0..70 {
        who.book.keep(&who.lease, Own { text: format!("{n}"), coins: Vec::new(), ends: 0, lot: false }, u64::MAX).unwrap();
    }
    who.book.own().into_iter().map(|own| own.text).filter(|text| text.starts_with("partial1")).collect()
}

/// How deep something lies is counted from the block that the answers are of,
/// not from the latest that anybody has heard of.
#[tokio::test]
async fn nothing_is_for_good_before_the_node_that_answers_says_so() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    chain.give(ann.home(), TXCH);
    let text = ann.make_lot_for(&chain, asset, 20, 1, 24 * HOUR).await.text.unwrap();
    // The second time the first sale lies so deep that it is not read again.
    for buyer in [&ben, &cid] {
        assert!(buyer.buy(&chain, &text, 5).await.ok);
        chain.farm(PAID_BLOCKS);
        for behind in [1, 0] {
            chain.fall_behind(By::Id, behind);
            assert_eq!(ann.look(&chain, &text).await.parts.unwrap().pop().unwrap().landing, behind > 0);
        }
        chain.farm(40);
        ann.look(&chain, &text).await;
    }
    // One that comes back before anybody has bought from it is kept until that
    // lies deep.
    let other = ann.make_lot_for(&chain, asset, 10, 1, 24 * HOUR).await.text.unwrap();
    assert!(ann.back(&chain, &other).await.ok);
    chain.farm(32);
    for behind in [1, 0] {
        chain.fall_behind(By::Id, behind);
        assert_eq!(ann.word(&chain, &other).await, OfferWord::Back);
        assert_eq!(kept_among_many(&ann).contains(&other), behind > 0);
    }
}

/// What this node says of its own offers, the lots among them.
async fn own_lots(chain: &Ledger, who: &Player) -> Vec<OfferSeen> {
    let own = all_seen(who.ask(chain, serde_json::json!({"op": "look"})).await);
    own.into_iter().filter(|seen| seen.parts.is_some()).collect()
}

/// Whoever has the 24 words has the rest of a lot, too. The texts were on
/// another computer, or the file with them is gone: what the chain shows is
/// enough to find what is left, and to bring it home.
#[tokio::test]
async fn what_is_left_is_found_again_with_the_wallet_alone() {
    let (chain, ann, [ben, cid, dan]) = (Ledger::new(), Player::new(1), [2, 3, 4].map(Player::new));
    let asset = mint(&chain, &ann, &[9 * SHARE, 11 * SHARE, 40 * SHARE, 50 * SHARE, 60 * SHARE]);
    for who in [&ann, &ben, &cid, &dan] {
        chain.give(who.home(), 2 * TXCH);
    }
    let mut texts = Vec::new();
    for give in [20, 40, 50] {
        texts.push(ann.make_lot(&chain, asset, give, 1).await.text.unwrap());
    }
    assert_eq!(Lot::read(&texts[0]).unwrap().coins.len(), 2, "out of two coins");
    for (buyer, text, shares) in [(&ben, 0, 5), (&cid, 0, 3), (&ben, 1, 40), (&dan, 2, 7)] {
        buyer.settle(&chain).await;
        assert!(buyer.buy(&chain, &texts[text], shares).await.ok);
        chain.farm(0);
    }
    // The last one of them is taken back, and one more is made that nobody
    // buys from.
    assert!(ann.back(&chain, &texts[2]).await.ok);
    chain.farm(0);
    ann.settle(&chain).await;
    ann.make_lot(&chain, asset, 9, 1).await;
    let known = own_lots(&chain, &ann).await;
    assert_eq!(known.iter().map(|seen| (seen.left.unwrap() / SHARE, seen.apart.is_some())).collect::<Vec<_>>(), [(9, false), (43, false), (0, false), (12, true)]);

    // Another computer, that has looked for the lots of another wallet before
    // somebody typed the 24 words in. (Whatever the chain does not want to say
    // yet, it asks again.)
    let mut again = Player::new(9);
    assert_eq!(own_lots(&chain, &again).await, []);
    again.key = ann.key.clone();
    for (by, blocks) in [(By::Hint, 1), (By::Address, 20)] {
        chain.fall_behind(by, blocks);
        assert_eq!(own_lots(&chain, &again).await, []);
        chain.fall_behind(by, 0);
    }
    for hidden in [Lot::read(&texts[0]).unwrap().lead.coin_id(), Lot::read(&texts[0]).unwrap().first.coin.coin_id()] {
        chain.hide_the_spend(Some(hidden));
        assert_eq!(own_lots(&chain, &again).await, []);
        chain.hide_the_spend(None);
    }
    // (A list that is cut short proves nothing: it goes on looking.)
    chain.cut_short(&[By::Hint]);
    assert_eq!(own_lots(&chain, &again).await, []);
    chain.cut_short(&[By::Address]);
    for _ in 0..2 {
        let found = own_lots(&chain, &again).await;
        chain.cut_short(&[]);
        let [found] = &found[..] else { panic!("{found:?}") };
        let first = known.last().unwrap();
        assert_eq!((&found.terms, found.word, found.left, &found.apart, &found.parts), (&first.terms, OfferWord::Open, first.left, &first.apart, &first.parts));
        assert_ne!(found.text, first.text, "without a signature");
        let told = again.check(&chain, found.text.as_ref().unwrap()).await.offer.unwrap();
        assert_eq!((told.own, told.left, told.fee), (true, Some(12 * SHARE), Some(LOT_FEE + COIN_FEE)));
    }
    let text = own_lots(&chain, &again).await.remove(0).text.unwrap();
    assert_eq!(kept_among_many(&again), [text.clone()], "it is kept like one that was made here");
    // It is the wallet's own only. Whoever has the text can buy from it.
    assert_eq!(own_lots(&chain, &ben.again()).await, []);
    dan.settle(&chain).await;
    let sent = dan.buy(&chain, &text, 2).await.sent.unwrap();
    assert_eq!(sent.after, Some(2));
    chain.farm(0);
    let before = chain.held(ann.home_of(asset));
    assert!(again.back(&chain, &text).await.ok);
    chain.farm(0);
    assert_eq!((again.word(&chain, &text).await, chain.held(ann.home_of(asset)) - before), (OfferWord::Back, 10 * SHARE));
    // At home it is like any other, and nobody has to look for it. All that is
    // asked is, once, which coins ever came to ann, and of the three that were
    // sold from whether something lies there still.
    let last = ann.again();
    for lists in [1 + 3, 0] {
        let before = (chain.lists(), chain.asked());
        assert_eq!(own_lots(&chain, &last).await, []);
        assert_eq!((chain.lists() - before.0, chain.asked() - before.1), (lists, 0));
    }
}

/// Somebody else's lot that pays into this wallet is not its own, and heaps of
/// coins that only look like it take a few looks more.
#[tokio::test]
async fn what_others_file_under_an_address_hides_nothing() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    chain.give(ann.home(), TXCH);
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    assert!(cid.buy(&chain, &text, 4).await.ok);
    chain.farm(0);
    // ben sells shares by hand: for test coins that go to ann, and for some
    // that go to ben, out of a coin that is listed under ann's address.
    for (pays, listed_under) in [(ann.home(), None), (ben.home(), Some(ann.home()))] {
        let bens = mint_as(&chain, &ben, &[100 * SHARE], None);
        let mut draft = Draft { listed_under, ..Draft::new(&ben, &bens, 20, chain.time() + HOUR) };
        draft.info.maker_puzzle_hash = pays;
        let from = bens[0].coin;
        let proof = LineageProof { parent_parent_coin_info: from.parent_coin_info, parent_inner_puzzle_hash: ben.home(), parent_amount: from.amount };
        let first = PartialOffer::new(draft.spends().1, Some(proof), draft.info);
        chain.push(SpendBundle::aggregate(&[draft.signed(), bought_at_once(&chain, &cid, &[(first, 5)], 1)])).unwrap();
        chain.farm(0);
        assert_eq!(chain.held(first.coin.puzzle_hash), 15 * SHARE);
        assert!(chain.coin_records_by_hint(ann.home(), None, true, None).await.unwrap().records.iter().any(|r| r.coin == first.coin), "ann's node will see it");
    }
    // And somebody has no end of coins listed under ann's address.
    let mut ctx = SpendContext::new();
    let mut spends = Vec::new();
    let mut made = Conditions::new();
    let from = chain.give(ben.home(), TXCH);
    let key = StandardLayer::new(ben.key.public_key().derive_synthetic());
    let many = super::parts_desk::MOST_SOUGHT as u64 + 1;
    for n in 1..=many {
        made = made.create_coin(ben.home(), n, ctx.hint(ann.home()).unwrap());
        key.spend(&mut ctx, Coin::new(from.coin_id(), ben.home(), n), Conditions::new().reserve_fee(n)).unwrap();
    }
    let paid = many * (many + 1) / 2;
    key.spend(&mut ctx, from, made.reserve_fee(TXCH - paid)).unwrap();
    spends.extend(ctx.take());
    chain.push(sign_spends_of(T11, &[&ben.key], spends).unwrap()).unwrap();
    chain.farm(0);
    // (The second time the chain says nothing about one of them.)
    for hidden in [None, Some(Coin::new(from.coin_id(), ben.home(), 1).coin_id())] {
        chain.hide_the_spend(hidden);
        let again = ann.again();
        assert_eq!(own_lots(&chain, &again).await, [], "not all was looked into");
        for _ in 0..2 {
            let found = own_lots(&chain, &again).await;
            assert_eq!(found.iter().map(|seen| (seen.left, seen.apart.is_some())).collect::<Vec<_>>(), [(Some(16 * SHARE), true)]);
        }
    }
}

/// A sale that lies deep in the chain is read once. One that a block could
/// still take back is read again.
#[tokio::test]
async fn sales_long_past_are_not_read_again() {
    let (chain, ann, buyers, asset) = a_seller_and_three_buyers();
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    for buyer in &buyers {
        assert!(buyer.buy(&chain, &text, 2).await.ok);
        chain.farm(0);
    }
    let asked = async |who: &Player| {
        let before = chain.asked();
        let seen = who.look(&chain, &text).await;
        assert_eq!((seen.left, seen.parts.unwrap().len()), (Some(14 * SHARE), 3));
        chain.asked() - before
    };
    // The seller's spend, and of each sale the lot's and what it handed over.
    assert_eq!((asked(&ann).await, asked(&ann).await), (7, 7));
    chain.farm(29);
    // (The first of them is 32 deep by now, the last one 30.)
    assert_eq!((asked(&ann).await, asked(&ann).await), (7, 4));
    chain.farm(1);
    assert_eq!((asked(&ann).await, asked(&ann).await), (4, 0));
    // (A node that has not come that far knows nothing of the coin that is
    // left by then. That says nothing of it.)
    chain.fall_behind(By::Id, 40);
    assert_eq!(ann.ask(&chain, serde_json::json!({"op": "look", "offers": [text]})).await.seen, Some(vec![None]));
    chain.fall_behind(By::Id, 0);
    // Whether it was us who bought is known only with the wallet on.
    let (lease, book) = (crate::chia_publish::WalletLease::new(), Book::default());
    for (wallet, got) in [(None, 0), (Some(&buyers[1].key), 1)] {
        let desk = super::desk::Desk { net: T11, wallet, no_wallet: &|| "turn the wallet on".into(), lease: &lease, book: &book, now: &|| chain.time() };
        let req = serde_json::from_value(serde_json::json!({"op": "look", "offers": [text]})).unwrap();
        let seen = all_seen(desk.answer(&chain, &req).await).remove(0);
        assert_eq!((seen.got, seen.parts.unwrap().iter().filter(|part| part.coin.is_some()).count()), (got > 0, got));
    }
}

/// The chain gives no answer about one of several, of either kind: nothing is
/// said of that one, and everybody hears of the others.
#[tokio::test]
async fn one_that_nothing_is_known_of_hides_no_other() {
    let (chain, ann, [ben, cid, _], _) = a_seller_and_three_buyers();
    let asset = mint(&chain, &ann, &[20 * SHARE, 30 * SHARE, 40 * SHARE, 50 * SHARE]);
    let mut offers = Vec::new();
    for give in [20, 30] {
        let text = ann.make(&chain, units(asset, give * SHARE), coins(PRICE)).await.text.unwrap();
        assert!(ben.take(&chain, &text, units(asset, give * SHARE), coins(PRICE)).await.ok);
        offers.push((Offered::read(&text).unwrap().lead, text, OfferWord::Landing));
        let text = ann.make_lot(&chain, asset, give + 20, 1).await.text.unwrap();
        chain.farm(0);
        ben.settle(&chain).await;
        assert!(ben.buy(&chain, &text, 5).await.ok);
        chain.farm(0);
        ben.settle(&chain).await;
        offers.push((Lot::read(&text).unwrap().lead, text, OfferWord::Open));
    }
    for (hidden, (coin, text, _)) in offers.iter().enumerate() {
        chain.hide_the_spend(Some(coin.coin_id()));
        for who in [&ann, &cid] {
            let texts: Vec<&String> = offers.iter().map(|(_, text, _)| text).collect();
            let seen = who.ask(&chain, serde_json::json!({"op": "look", "offers": texts})).await.seen.unwrap();
            let said: Vec<_> = seen.iter().map(|seen| seen.as_ref().map(|seen| seen.word)).collect();
            assert_eq!(said, offers.iter().enumerate().map(|(n, (.., word))| (n != hidden).then_some(*word)).collect::<Vec<_>>());
            // (Also by itself. That is no chain that gives no answer.)
            let look = serde_json::json!({"op": "look", "offers": [text]});
            assert_eq!(who.ask(&chain, look.clone()).await.seen, Some(vec![None]));
            chain.go_silent(true);
            assert_eq!(why(&who.ask(&chain, look).await), OfferWhy::Chain);
            chain.go_silent(false);
        }
        // Of the seller's own the others are named, too.
        let own = all_seen(ann.ask(&chain, serde_json::json!({"op": "look"})).await);
        assert_eq!((own.len(), own.iter().any(|seen| seen.text.as_ref() == Some(text))), (3, false));
    }
}

/// A chain that does not answer, or that has not heard yet of what another
/// node of it has told: nothing is said that is not known.
#[tokio::test]
async fn a_chain_that_knows_less_is_not_taken_for_an_answer() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    chain.give(ann.home(), TXCH);
    let text = ann.make_lot(&chain, asset, 20, 1).await.text.unwrap();
    let lead = Lot::read(&text).unwrap().lead.coin_id();
    assert!(ben.buy(&chain, &text, 5).await.ok);
    chain.farm(0);
    let look = serde_json::json!({"op": "look", "offers": [text]});
    let all_silent = async |is_all: bool| {
        for who in [&ann, &ben, &cid] {
            let reply = who.ask(&chain, look.clone()).await;
            assert_eq!((reply.why, reply.seen), if is_all { (Some(OfferWhy::Chain), None) } else { (None, Some(vec![None])) });
        }
        assert_eq!(why(&cid.check_part(&chain, &text, 5).await), OfferWhy::Chain);
        assert_eq!(why(&cid.take(&chain, &text, units(asset, 5 * SHARE), coins(5 * PRICE)).await), OfferWhy::Chain);
        assert_eq!(why(&ann.check(&chain, &text).await), OfferWhy::Chain);
        assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Chain);
        assert_eq!(chain.waiting(), 0);
    };
    chain.go_silent(true);
    all_silent(true).await;
    chain.go_silent(false);
    for hidden in [lead, Lot::read(&text).unwrap().first.coin.coin_id()] {
        chain.hide_the_spend(Some(hidden));
        all_silent(false).await;
        chain.hide_the_spend(None);
    }
    // A node that is one block behind still sees the lot as it was, and what
    // is bought there loses the race.
    chain.fall_behind(By::Id, 1);
    let seen = cid.look(&chain, &text).await;
    assert_eq!((seen.word, seen.left, seen.apart.is_some()), (OfferWord::Open, Some(20 * SHARE), false));
    let late = cid.buy(&chain, &text, 5).await;
    assert_eq!(why(&late), OfferWhy::Gone, "{late:?}");
    assert!(late.error.unwrap().contains("you paid nothing"));
    chain.fall_behind(By::Id, 0);
    cid.settle(&chain).await;
    assert!(cid.buy(&chain, &text, 5).await.ok);
    // What went out unanswered may be on its way.
    chain.farm(0);
    chain.lose_the_next_answer();
    let reply = ann.back(&chain, &text).await;
    assert!(reply.ok && reply.unanswered.is_some() && reply.sent.is_some(), "{reply:?}");
    assert!(ann.look(&chain, &text).await.moving);
    chain.farm(0);
    assert_eq!(ann.word(&chain, &text).await, OfferWord::Back);
    assert_eq!(chain.held(ann.home_of(asset)), 90 * SHARE);
}

/// Every fee is enough for what it pays for, with as many coins on both sides
/// as there may be, and the longest text is well under what is read.
#[tokio::test]
async fn the_longest_lot_fits_well_and_every_fee_is_enough() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let (theirs, ours) = (MAX_SELLER_COINS as u64, crate::chia_faucet::MAX_GIVE_INPUTS as u64);
    // (No two coins of one spend can be the same.)
    let asset = mint(&chain, &ann, &(1..=theirs).map(|n| 10 * SHARE + n).collect::<Vec<_>>());
    chain.give(ann.home(), TXCH);
    for _ in 0..ours {
        chain.give(ben.home(), PRICE + COIN_FEE);
    }
    let text = ann.make_lot(&chain, asset, 10 * theirs, 1).await.text.unwrap();
    assert!((text::MAX_TEXT / 3..text::MAX_TEXT / 2).contains(&text.len()), "{}", text.len());
    let enough = |fee: u64, what: &str| {
        let bundle = chain.mempool().remove(0);
        let cost = chain.judge(&bundle).unwrap().cost;
        println!("{what}: {} spends cost {cost}: {:.1} mojos each", bundle.coin_spends.len(), fee as f64 / cost as f64);
        assert!(fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{what}: {cost}");
    };
    // First with the coins that it is made out of, then without.
    for what in ["the first", "the next"] {
        for shares in [1, ours - 1] {
            let sent = ben.again().buy(&chain, &text, shares).await.sent.unwrap_or_else(|| panic!("{what} {shares}"));
            enough(sent.fee, &format!("{what} buys {shares}"));
            chain.drop_waiting();
        }
        let sent = ann.again().back(&chain, &text).await.sent.unwrap();
        enough(sent.fee, &format!("taken back instead of {what}"));
        chain.drop_waiting();
        assert!(ben.again().buy(&chain, &text, 1).await.ok);
        chain.farm(0);
        for _ in 0..2 {
            chain.give(ben.home(), PRICE + COIN_FEE);
        }
    }
}

/// Another program can leave fewer than anybody may buy: what the puzzle asks
/// for is a payment of so much, whatever is left after it. Then only the seller
/// can have them.
#[tokio::test]
async fn a_rest_that_nobody_can_buy_goes_home() {
    let (chain, ann, [ben, cid, _], asset) = a_seller_and_three_buyers();
    let text = ann.make_lot(&chain, asset, 20, 4).await.text.unwrap();
    assert!(cid.buy(&chain, &text, 10).await.ok);
    chain.farm(0);
    chain.push(bought_at_once(&chain, &ben, &[(own_coin(&chain, &text), 7)], 1)).unwrap();
    chain.farm(0);
    assert_eq!(chain.held(ben.home_of(asset)), 7 * SHARE);
    for shares in [0, 3, 4] {
        let no = cid.check_part(&chain, &text, shares).await;
        assert_eq!(why(&no), OfferWhy::Gone, "{shares}: {no:?}");
        assert!(no.error.unwrap().contains("fewer of it are left"));
    }
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.left, seen.apart.is_some(), seen.terms.least), (OfferWord::Open, Some(3 * SHARE), true, Some(4 * SHARE)));
    assert!(ann.back(&chain, &text).await.ok);
    chain.farm(0);
    assert_eq!((ann.word(&chain, &text).await, chain.held(ann.home_of(asset))), (OfferWord::Back, 83 * SHARE));
}

/// What the page asks and is told, letter for letter.
#[tokio::test]
async fn the_page_reads_every_answer_about_a_lot() {
    let (chain, ann, [ben, ..], asset) = a_seller_and_three_buyers();
    let hex_id = hex::encode(asset);
    let ends = chain.time() + HOUR;
    let of = |amount: u64| format!(r#"{{"asset":"{hex_id}","amount":{amount}}}"#);
    let (give, want) = (of(20_000), format!(r#"{{"amount":{}}}"#, 20 * PRICE));
    let ask = async |who: &Player, json: String| serde_json::to_string(&who.ask(&chain, serde_json::from_str(&json).unwrap()).await).unwrap();
    let made = ask(&ann, format!(r#"{{"op":"make","give":{give},"want":{want},"least":2000,"ends":{ends},"holds":100000}}"#)).await;
    let made_read: serde_json::Value = serde_json::from_str(&made).unwrap();
    let (id, text) = (made_read["offer"]["id"].as_str().unwrap(), made_read["offer"]["text"].as_str().unwrap());
    let terms = format!(r#""give":{give},"want":{want},"ends":{ends},"least":2000"#);
    assert_eq!(made, format!(r#"{{"op":"make","ok":true,"net":"testnet11","holds":100000,"offer":{{"id":"{id}",{terms},"own":true,"text":"{text}"}}}}"#));
    let look = format!(r#"{{"op":"look","offers":["{text}","partial1nonsense"]}}"#);
    let seen = |rest: String| format!(r#"{{"op":"look","ok":true,"net":"testnet11","seen":[{{"id":"{id}",{rest}}},null]}}"#);
    assert_eq!(ask(&ben, look.clone()).await, seen(format!(r#""word":"open",{terms},"left":20000,"parts":[]"#)));

    let fee = UNIT_FEE + LOT_FEE + UNIT_FEE + 2 * COIN_FEE;
    let cost = 5 * PRICE;
    assert_eq!(
        ask(&ben, format!(r#"{{"op":"check","text":"{text}","part":5000}}"#)).await,
        format!(r#"{{"op":"check","ok":true,"net":"testnet11","offer":{{"id":"{id}",{terms},"fee":{fee},"left":20000,"cost":{cost}}}}}"#)
    );
    let sent = ask(&ben, format!(r#"{{"op":"take","text":"{text}","give":{},"want":{{"amount":{cost}}},"fee":{fee}}}"#, of(5_000))).await;
    let coin = serde_json::from_str::<serde_json::Value>(&sent).unwrap()["sent"]["coin"].as_str().unwrap().to_string();
    assert_eq!(sent, format!(r#"{{"op":"take","ok":true,"net":"testnet11","sent":{{"coin":"{coin}","asset":"{hex_id}","amount":5000,"fee":{fee},"after":0}}}}"#));
    assert_eq!(ask(&ben, look.clone()).await, seen(format!(r#""word":"open","moving":true,{terms},"left":20000,"parts":[]"#)));
    chain.farm(0);
    let height = chain.height();
    let part = |coin: String| format!(r#"{{"amount":5000,"cost":{cost},"height":{height},"landing":true{coin}}}"#);
    let rest = hex::encode(Lot::read(text).unwrap().first.child(cost).unwrap().coin.coin_id());
    assert_eq!(ask(&ben, look.clone()).await, seen(format!(r#""word":"open","got":true,{terms},"left":15000,"apart":"{rest}","parts":[{}]"#, part(format!(r#","coin":"{coin}""#)))));
    assert_eq!(ask(&ann, look).await, seen(format!(r#""word":"open",{terms},"left":15000,"apart":"{rest}","parts":[{}]"#, part(String::new()))));
    assert_eq!(
        ask(&ben, format!(r#"{{"op":"check","text":"{text}","part":16000}}"#)).await,
        r#"{"op":"check","ok":false,"net":"testnet11","error":"only 15000 are left","why":"fewer","reach":15000}"#
    );
    let fee = LOT_FEE + COIN_FEE;
    let back = ask(&ann, format!(r#"{{"op":"back","text":"{text}","fee":{fee}}}"#)).await;
    let coin = serde_json::from_str::<serde_json::Value>(&back).unwrap()["sent"]["coin"].as_str().unwrap().to_string();
    assert_eq!(back, format!(r#"{{"op":"back","ok":true,"net":"testnet11","sent":{{"coin":"{coin}","asset":"{hex_id}","amount":15000,"fee":{fee}}}}}"#));
}

// ── Stories ──────────────────────────────────────────────────────────────────

/// How many stories are told at every run of the tests.
const STORIES: u64 = 4;

/// Whatever happens to a lot, everybody gets what was agreed.
#[tokio::test]
async fn whatever_happens_to_a_lot_everybody_gets_what_was_agreed() {
    let mut sold = 0;
    for seed in 0..STORIES {
        sold += story(seed).await;
    }
    assert!(sold >= 4 * STORIES, "{sold} parts were sold");
}

/// Four players make lots, buy parts of each other's and bring the rest home
/// at random, some of them at the same time, some spends get lost, the latest
/// blocks are undone, computers are started again, or are new ones that know
/// the 24 words and nothing else. In the end everybody has exactly what the
/// sales on the chain say, less the fees that they were told, all nodes say
/// the same of every lot, and nothing lies apart that nobody can bring home.
/// How many parts were sold.
async fn story(seed: u64) -> u64 {
    use rand::{rngs::StdRng, seq::SliceRandom, Rng, SeedableRng};
    let mut dice = StdRng::seed_from_u64(seed);
    let chain = Ledger::new();
    let mut players: Vec<Player> = (1..=4).map(Player::new).collect();
    let mut folders: Vec<Folder> = players.iter().map(|_| Folder::new()).collect();
    for (player, folder) in players.iter().zip(&folders) {
        player.book.restore(&folder.file(), &player.lease);
    }
    let shares: Vec<(&Player, u64)> = players.iter().flat_map(|p| [(p, 20 * SHARE), (p, 40 * SHARE)]).collect();
    let asset = mint_for(&chain, &players[0], &shares, None)[0].info.asset_id;
    for player in &players {
        for part in 1..=4 {
            chain.give(player.home(), part * TXCH);
        }
    }
    // (What everybody begins with is not undone.)
    chain.farm(PAID_BLOCKS);
    let purse = |who: &Player| [chain.held(who.home()), chain.held(who.home_of(asset))].map(i128::from);
    let mut due: Vec<[i128; 2]> = players.iter().map(purse).collect();
    // (Who made it, and its text. What was sent: by whom, and what they were
    // told.)
    let mut lots: Vec<(usize, String)> = Vec::new();
    let (mut bought, mut backs): (Vec<(usize, OfferSent)>, Vec<(usize, OfferSent)>) = Default::default();
    let mut unsent: Vec<SpendBundle> = Vec::new();
    for _ in 0..60 {
        let who = dice.gen_range(0..players.len());
        match dice.gen_range(0..15) {
            0..=1 => {
                let give = dice.gen_range(1..=30);
                let least = dice.gen_range(1..=give.min(6));
                let ask = |op: &str, holds: u64| {
                    let ends = chain.time() + HOUR;
                    players[who].ask(&chain, serde_json::json!({"op": op, "give": units(asset, give * SHARE), "want": coins(give * PRICE), "least": least * SHARE, "ends": ends, "holds": holds}))
                };
                let told = ask("weigh", 0).await;
                let reply = ask("make", told.holds.unwrap_or(0)).await;
                assert_eq!((told.ok, told.why, told.holds, told.error), (reply.ok, reply.why, reply.holds, reply.error), "seed {seed}");
                if let Some(text) = reply.offer.and_then(|offer| offer.text) {
                    // (A new computer may write the very offer again that the
                    // one before had made.)
                    if !lots.iter().any(|(_, known)| *known == text) {
                        lots.push((who, text));
                    }
                }
            }
            2..=8 => {
                // Mostly one of the latest.
                let latest = lots.len().saturating_sub(3);
                let Some((maker, text)) = lots[latest..].choose(&mut dice) else { continue };
                // Now and then nobody else has heard of it yet.
                if dice.gen_bool(0.3) {
                    unsent.append(&mut chain.drop_waiting());
                }
                let reply = players[who].buy(&chain, text, dice.gen_range(1..12)).await;
                if let Some(sent) = reply.sent {
                    assert_ne!(who, *maker);
                    bought.push((who, sent));
                }
            }
            9 => {
                let Some((_, text)) = lots.choose(&mut dice) else { continue };
                if let Some(sent) = players[who].back(&chain, text).await.sent {
                    backs.push((who, sent));
                }
            }
            10 => {
                // (As for whole offers: the lease has a file of its own.)
                if players[who].lease.outgoing_pending() {
                    continue;
                }
                if dice.gen_bool(0.3) {
                    folders[who] = Folder::new();
                }
                let again = players[who].again();
                again.book.restore(&folders[who].file(), &again.lease);
                players[who] = again;
            }
            11 => chain.undo(dice.gen_range(1..=PAID_BLOCKS), dice.gen_bool(0.5)),
            _ => {
                for bundle in unsent.drain(..) {
                    chain.jump_the_queue(bundle);
                }
                chain.farm(dice.gen_range(0..3));
                for player in &players {
                    player.settle(&chain).await;
                }
            }
        }
    }
    for bundle in unsent.drain(..) {
        chain.jump_the_queue(bundle);
    }
    // (What was in an undone block, whoever sent it sends again.)
    for _ in 0..3 {
        chain.farm(30);
        for player in &players {
            player.settle(&chain).await;
        }
    }
    // Everybody brings home what lies apart, by what their own node says once
    // it was started again.
    for who in 0..players.len() {
        assert!(!players[who].lease.outgoing_pending(), "seed {seed}: nothing is waited for any more");
        let again = players[who].again();
        again.book.restore(&folders[who].file(), &again.lease);
        players[who] = again;
        let player = &players[who];
        for own in all_seen(player.ask(&chain, serde_json::json!({"op": "look"})).await).iter().filter(|own| own.apart.is_some()) {
            chain.give(player.home(), TXCH);
            due[who][0] += i128::from(TXCH);
            let sent = player.back(&chain, own.text.as_ref().unwrap()).await.sent.unwrap_or_else(|| panic!("seed {seed}: it comes home"));
            backs.push((who, sent));
            chain.farm(40);
            player.settle(&chain).await;
        }
    }
    let mut sold = 0;
    for (maker, text) in &lots {
        let mut said = Vec::new();
        let mut got = Vec::new();
        for (who, player) in players.iter().enumerate() {
            let seen = player.look(&chain, text).await;
            assert!(seen.apart.is_none() && !seen.moving, "seed {seed}: all is home");
            let mut parts = seen.parts.unwrap();
            for part in &mut parts {
                got.extend(part.coin.take().map(|coin| (who, coin, part.clone())));
            }
            said.push((seen.word, seen.left, parts));
        }
        assert!(said.iter().all(|s| *s == said[0]), "seed {seed}: {said:?}");
        let (word, left, parts) = &said[0];
        let terms = Lot::read(text).unwrap().terms();
        let away: u64 = parts.iter().map(|part| part.amount).sum();
        // (Its coins came out of a block that was undone, for good.)
        if !Lot::read(text).unwrap().coins.iter().all(|coin| chain.knows(coin.coin_id())) {
            assert_eq!((*word, *left, got.len()), (OfferWord::Unknown, Some(0), 0), "seed {seed}");
            continue;
        }
        assert_eq!((terms.give.amount - away, parts.iter().map(|p| p.cost).sum::<u64>()), (left.unwrap(), away * PRICE / SHARE));
        assert_eq!(*word == OfferWord::Paid, *left == Some(0), "seed {seed}: {word:?}");
        assert!(matches!(word, OfferWord::Paid | OfferWord::Back | OfferWord::Ended | OfferWord::Open), "seed {seed}: {word:?}");
        // Each part has one buyer, who was told of that very coin.
        assert_eq!(got.len(), parts.len(), "seed {seed}");
        for (who, coin, part) in got {
            sold += 1;
            let (_, sent) = bought.iter().find(|(by, sent)| (*by, &sent.coin) == (who, &coin)).unwrap();
            assert_eq!(sent.goods.amount, part.amount);
            due[*maker][0] += i128::from(part.cost);
            due[*maker][1] -= i128::from(part.amount);
            due[who][0] -= i128::from(part.cost + sent.fee);
            due[who][1] += i128::from(part.amount);
        }
    }
    // (Sent again after its block was undone, it makes the same coin.)
    backs.sort_by(|(_, a), (_, b)| a.coin.cmp(&b.coin));
    backs.dedup_by(|(_, a), (_, b)| a.coin == b.coin);
    for (who, sent) in &backs {
        if chain.knows(crate::chia_resolve::parse_hex32(&sent.coin).unwrap()) {
            due[*who][0] -= i128::from(sent.fee);
        }
    }
    for (who, player) in players.iter().enumerate() {
        assert_eq!(purse(player), due[who], "seed {seed}: player {who}");
    }
    sold
}
