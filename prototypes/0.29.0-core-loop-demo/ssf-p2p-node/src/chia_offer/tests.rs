//! Offers between several wallets on a chain that checks them
//! (`ledger.rs`), and every way to cheat with one that came to mind.

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use chia_bls::SecretKey;
use chia_protocol::{Bytes, Bytes32, Coin, CoinSpend, SpendBundle};
use chia_puzzle_types::offer::{NotarizedPayment, Payment, SettlementPaymentsSolution};
use chia_puzzle_types::{DeriveSynthetic, LineageProof, Memos};
use chia_sdk_driver::{
    Action, AssetInfo, Cat, CatAssetInfo, CatInfo, HashedPtr, Id, NftAssetInfo, Offer, Puzzle, Relation, RequestedPayments, SpendContext, Spends, StandardLayer,
};
use chia_sdk_types::Conditions;
use clvm_traits::FromClvm;
use clvmr::{NodePtr, SExp};

use super::desk::{Desk, MAX_UNIT_COINS};
use super::form::{sold, units_of, Offered, Sold, COIN_FEE, MAX_SELLER_COINS, UNIT_FEE};
use super::kept::{Book, Own, MAX_SETTLED, MAX_STANDING};
use super::ledger::{By, Ledger, BLOCK_SECS};
use super::*;
use crate::chia_chain::PuzzleAndSolution;
use crate::chia_publish::{our_puzzle_hash, sign_spends_of, WalletLease};

const T11: ChiaNet = ChiaNet::Testnet11;
const TXCH: u64 = 1_000_000_000_000;
const HALF: u64 = TXCH / 2;
const HOUR: u64 = 3600;

/// One wallet on a computer of its own.
pub(crate) struct Player {
    pub(crate) key: SecretKey,
    pub(crate) lease: WalletLease,
    pub(crate) book: Book,
}

impl Player {
    pub(crate) fn new(seed: u8) -> Self {
        Self { key: SecretKey::from_seed(&[seed; 32]), lease: WalletLease::new(), book: Book::default() }
    }

    /// The same wallet, started again with nothing in memory.
    pub(crate) fn again(&self) -> Self {
        Self { key: self.key.clone(), lease: WalletLease::new(), book: Book::default() }
    }

    pub(crate) fn home(&self) -> Bytes32 {
        our_puzzle_hash(&self.key)
    }

    pub(crate) fn home_of(&self, asset: Bytes32) -> Bytes32 {
        CatInfo::new(asset, None, self.home()).puzzle_hash().into()
    }

    pub(crate) async fn ask(&self, chain: &Ledger, json: serde_json::Value) -> OfferReply {
        let req: OfferRequest = serde_json::from_value(json).unwrap();
        let now = chain.time();
        let desk = Desk { net: T11, wallet: Some(&self.key), no_wallet: &|| "no wallet".into(), lease: &self.lease, book: &self.book, now: &move || now };
        desk.answer(chain, &req).await
    }

    pub(super) async fn make(&self, chain: &Ledger, give: Goods, want: Goods) -> OfferRead {
        self.make_of(chain, give, want).await.0
    }

    /// An offer, and how much lies still for it: as much as the player was
    /// told before it was made.
    pub(super) async fn make_of(&self, chain: &Ledger, give: Goods, want: Goods) -> (OfferRead, u64) {
        let ends = chain.time() + HOUR;
        let told = self.ask(chain, serde_json::json!({"op": "weigh", "give": give, "want": want, "ends": ends})).await;
        assert!(told.ok && told.offer.is_none(), "{told:?}");
        let reply = self.ask(chain, serde_json::json!({"op": "make", "give": give, "want": want, "ends": ends, "holds": told.holds})).await;
        assert!(reply.ok, "{reply:?}");
        assert_eq!(reply.holds, told.holds);
        (reply.offer.unwrap(), reply.holds.unwrap())
    }

    async fn make_now(self, chain: &Ledger, give: Goods, want: Goods) -> String {
        self.make(chain, give, want).await.text.unwrap()
    }

    pub(super) async fn check(&self, chain: &Ledger, text: &str) -> OfferReply {
        self.ask(chain, serde_json::json!({"op": "check", "text": text})).await
    }

    pub(super) async fn take(&self, chain: &Ledger, text: &str, give: Goods, want: Goods) -> OfferReply {
        self.take_for(chain, text, give, want, MOST_AMOUNT).await
    }

    pub(super) async fn take_for(&self, chain: &Ledger, text: &str, give: Goods, want: Goods, fee: u64) -> OfferReply {
        self.ask(chain, serde_json::json!({"op": "take", "text": text, "give": give, "want": want, "fee": fee})).await
    }

    /// Take an offer of the terms that it says.
    async fn take_it(&self, chain: &Ledger, text: &str) -> OfferReply {
        let terms = Offered::read(text).unwrap().terms();
        self.take(chain, text, terms.give, terms.want).await
    }

    pub(super) async fn back(&self, chain: &Ledger, text: &str) -> OfferReply {
        self.back_for(chain, text, MOST_AMOUNT).await
    }

    pub(super) async fn back_for(&self, chain: &Ledger, text: &str, fee: u64) -> OfferReply {
        self.ask(chain, serde_json::json!({"op": "back", "text": text, "fee": fee})).await
    }

    pub(super) async fn look(&self, chain: &Ledger, text: &str) -> OfferSeen {
        let reply = self.ask(chain, serde_json::json!({"op": "look", "offers": [text]})).await;
        assert!(reply.ok, "{reply:?}");
        all_seen(reply).remove(0)
    }

    pub(super) async fn word(&self, chain: &Ledger, text: &str) -> OfferWord {
        self.look(chain, text).await.word
    }

    /// A minute later the lease asks the chain what became of its spends.
    pub(crate) async fn settle(&self, chain: &Ledger) {
        self.lease.reconcile_at(T11, chain, Instant::now() + chain.went_by() + Duration::from_secs(60)).await;
    }
}

pub(super) fn coins(amount: u64) -> Goods {
    Goods { asset: None, amount }
}

pub(super) fn units(asset: Bytes32, amount: u64) -> Goods {
    Goods { asset: Some(hex::encode(asset)), amount }
}

/// The word on each of the offers that it was asked for.
pub(super) fn all_seen(reply: OfferReply) -> Vec<OfferSeen> {
    reply.seen.unwrap().into_iter().map(Option::unwrap).collect()
}

pub(super) fn why(reply: &OfferReply) -> OfferWhy {
    assert!(!reply.ok, "{reply:?}");
    assert!(reply.error.as_ref().is_some_and(|words| !words.is_empty()));
    reply.why.unwrap()
}

impl Ledger {
    /// A coin of units with the proof that a spend of it has to bring.
    pub(crate) fn unit(&self, coin: Coin) -> Cat {
        let (parent, spend) = self.spent(coin.parent_coin_info);
        let mut ctx = SpendContext::new();
        let (reveal, solution) = (ctx.alloc(&spend.puzzle_reveal).unwrap(), ctx.alloc(&spend.solution).unwrap());
        let puzzle = Puzzle::parse(&ctx, reveal);
        Cat::parse_children(&mut ctx, parent, puzzle, solution).unwrap().unwrap().into_iter().find(|c| c.coin == coin).unwrap()
    }
}

/// Units that nobody else has, made by `by` in a coin for each of `shares`.
/// Whoever knows what `hidden` stands for can take them back.
pub(super) fn mint_for(chain: &Ledger, by: &Player, shares: &[(&Player, u64)], hidden: Option<Bytes32>) -> Vec<Cat> {
    let mut ctx = SpendContext::new();
    let total: u64 = shares.iter().map(|(_, amount)| amount).sum();
    let coin = chain.give(by.home(), total + 10 * COIN_FEE);
    let mut out = Conditions::new();
    for (to, amount) in shares {
        out = out.create_coin(to.home(), *amount, ctx.hint(to.home()).unwrap());
    }
    let (issue, made) = Cat::single_issuance(&mut ctx, coin.coin_id(), hidden, total, out).unwrap();
    StandardLayer::new(by.key.public_key().derive_synthetic()).spend(&mut ctx, coin, issue).unwrap();
    chain.push(sign_spends_of(T11, &[&by.key], ctx.take()).unwrap()).unwrap();
    chain.farm(0);
    made
}

pub(super) fn mint_as(chain: &Ledger, to: &Player, amounts: &[u64], hidden: Option<Bytes32>) -> Vec<Cat> {
    mint_for(chain, to, &amounts.iter().map(|amount| (to, *amount)).collect::<Vec<_>>(), hidden)
}

pub(super) fn mint(chain: &Ledger, to: &Player, amounts: &[u64]) -> Bytes32 {
    mint_as(chain, to, amounts, None)[0].info.asset_id
}

/// ann with a hundred units in one coin and no test coins, and ben with two
/// coins of 1 TXCH.
fn a_seller_and_a_buyer() -> (Ledger, Player, Player, Bytes32) {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let asset = mint(&chain, &ann, &[100]);
    chain.give(ben.home(), TXCH);
    chain.give(ben.home(), TXCH);
    (chain, ann, ben, asset)
}

/// Units for test coins, from the listing to the money: both sides have
/// exactly what the offer said, the fee is the one that `check` named, and
/// every word on the way is true.
#[tokio::test]
async fn units_change_hands_for_coins() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let (made, holds) = ann.make_of(&chain, units(asset, 3), coins(HALF)).await;
    let text = made.text.clone().unwrap();
    assert!(text.starts_with("offer1"));
    assert_eq!((holds, made.own), (100, true), "one coin holds all hundred, and lies still whole");

    let checked = ben.check(&chain, &text).await.offer.unwrap();
    assert_eq!((checked.id, checked.own), (made.id.clone(), false));
    assert_eq!(checked.terms, Terms { give: units(asset, 3), want: coins(HALF), ends: Some(chain.time() + HOUR), least: None });
    assert!(ann.check(&chain, &text).await.offer.unwrap().own);
    assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Open, OfferWord::Open));
    assert_eq!(chain.waiting(), 0, "nothing has gone to the chain");

    let sent = ben.take_it(&chain, &text).await.sent.unwrap();
    assert_eq!((Some(sent.fee), sent.goods), (checked.fee, units(asset, 3)));
    let seen = ben.look(&chain, &text).await;
    assert_eq!((seen.word, seen.moving, seen.got), (OfferWord::Open, true, false), "on its way");
    assert!(!ann.look(&chain, &text).await.moving, "ann's node knows nothing of it yet");
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Busy, "once is enough");

    chain.farm(0);
    let landed = chain.height();
    let seen = ben.look(&chain, &text).await;
    assert_eq!((seen.word, seen.got, seen.height), (OfferWord::Landing, true, Some(landed)));
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.got, seen.height), (OfferWord::Landing, false, Some(landed)));
    chain.farm(PAID_BLOCKS - 2);
    assert_eq!(ann.word(&chain, &text).await, OfferWord::Landing);
    chain.farm(0);
    assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Paid, OfferWord::Paid));

    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (97, HALF));
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ben.home())), (3, 2 * TXCH - HALF - sent.fee));
    assert_eq!(chain.unspent(ben.home_of(asset)).iter().map(|c| hex::encode(c.coin_id())).collect::<Vec<_>>(), [sent.coin]);

    // The last word is kept: nobody asks the chain for that spend again.
    let asked = chain.asked();
    assert_eq!((ann.word(&chain, &text).await, chain.asked()), (OfferWord::Paid, asked));
    let own = all_seen(ann.ask(&chain, serde_json::json!({"op": "look"})).await);
    assert_eq!((own.len(), own[0].word, own[0].text.as_ref()), (1, OfferWord::Paid, Some(&text)));
}

/// Test coins for units. Whoever hands over the units needs no test coin of
/// their own: the network's fee comes out of what they get.
#[tokio::test]
async fn coins_change_hands_for_units() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let (made, holds) = ben.make_of(&chain, coins(HALF), units(asset, 40)).await;
    assert_eq!(holds, TXCH);
    let text = made.text.unwrap();
    let fee = ann.check(&chain, &text).await.offer.unwrap().fee.unwrap();
    assert_eq!(chain.held(ann.home()), 0);
    let sent = ann.take_it(&chain, &text).await.sent.unwrap();
    assert_eq!((sent.goods, sent.fee), (coins(HALF - fee), fee));
    chain.farm(PAID_BLOCKS);
    assert_eq!((ben.word(&chain, &text).await, ann.look(&chain, &text).await.got), (OfferWord::Paid, true));
    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (60, HALF - fee));
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ben.home())), (40, 2 * TXCH - HALF));
}

/// Units for other units: the fee is paid beside them, in test coins.
#[tokio::test]
async fn units_change_hands_for_other_units() {
    let (chain, ann, ben, shares) = a_seller_and_a_buyer();
    let ore = mint(&chain, &ben, &[7, 5]);
    let had = chain.held(ben.home());
    let text = ann.make(&chain, units(shares, 100), units(ore, 12)).await.text.unwrap();
    let fee = ben.check(&chain, &text).await.offer.unwrap().fee.unwrap();
    let sent = ben.take_it(&chain, &text).await.sent.unwrap();
    assert_eq!((sent.goods, sent.fee, fee), (units(shares, 100), fee, 5 * UNIT_FEE + COIN_FEE), "with two coins of ore");
    chain.farm(0);
    assert_eq!((chain.held(ann.home_of(shares)), chain.held(ann.home_of(ore))), (0, 12));
    assert_eq!((chain.held(ben.home_of(shares)), chain.held(ben.home_of(ore)), chain.held(ben.home())), (100, 0, had - sent.fee));

    // Without a test coin there is nothing to pay the fee with.
    let cid = Player::new(3);
    let few = mint(&chain, &cid, &[5]);
    let text = ann.make(&chain, units(ore, 5), units(few, 5)).await.text.unwrap();
    let no = cid.take_it(&chain, &text).await;
    assert_eq!(why(&no), OfferWhy::Empty);
    assert!(no.error.unwrap().contains("the network's fee is paid in test coins"));
}

/// A coin goes into an offer whole, and lies still in it. The player is told
/// how much that is before there is an offer, and no more lies still than they
/// were told, whatever has become of their coins meanwhile.
#[tokio::test]
async fn no_more_lies_still_than_the_player_was_told() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint_as(&chain, &ann, &[7, 100], None);
    let asset = shares[0].info.asset_id;
    chain.give(ann.home(), 2 * TXCH);
    let ask = |op: &str, give: Goods, holds: Option<u64>| {
        let want = if give.asset.is_some() { coins(HALF) } else { units(asset, 1) };
        let mut asked = serde_json::json!({"op": op, "give": give, "want": want, "ends": chain.time() + HOUR});
        if let Some(holds) = holds {
            asked["holds"] = holds.into();
        }
        ann.ask(&chain, asked)
    };
    for (amount, holds) in [(1, 7), (7, 7), (8, 100), (100, 100), (101, 107)] {
        let told = ask("weigh", units(asset, amount), None).await;
        assert_eq!((told.ok, told.holds, told.offer), (true, Some(holds), None), "{amount}");
    }
    assert_eq!(ask("weigh", coins(HALF), None).await.holds, Some(2 * TXCH));
    let nothing_lies_still = || ann.book.own().is_empty() && shares.iter().all(|unit| !ann.lease.is_taken(&unit.coin.coin_id()));
    assert!(nothing_lies_still() && chain.waiting() == 0, "nothing was made by asking");
    let no = ask("weigh", units(asset, 108), None).await;
    assert_eq!((why(&no), no.reach, no.holds), (OfferWhy::Short, Some(107), None));

    // The smaller coin has gone meanwhile.
    ann.lease.put_on_offer([(shares[0].coin.coin_id(), u64::MAX)].into());
    for holds in [Some(7), Some(99), None] {
        let no = ask("make", units(asset, 5), holds).await;
        assert_eq!((why(&no), no.holds, no.offer.is_some()), (OfferWhy::Other, None, false));
        assert_eq!(no.error.as_deref(), Some("100 of it would lie still for it by now, more than you were shown"));
    }
    ann.lease.put_on_offer(Default::default());
    assert!(nothing_lies_still(), "nor by trying");
    let made = ask("make", units(asset, 5), Some(100)).await;
    assert_eq!((made.ok, made.holds), (true, Some(7)), "less than that is as good");
    assert!(ben.check(&chain, &made.offer.unwrap().text.unwrap()).await.ok);
}

/// 🏁 Two buyers race for one offer: one gets it, the other pays nothing,
/// whether they meet in one mempool or in the block.
#[tokio::test]
async fn two_buyers_race_and_one_pays_nothing() {
    for meet_in_the_block in [false, true] {
        let (chain, ann, ben, asset) = a_seller_and_a_buyer();
        let cid = Player::new(3);
        chain.give(cid.home(), TXCH);
        let text = ann.make(&chain, units(asset, 100), coins(HALF)).await.text.unwrap();
        let bens = ben.take_it(&chain, &text).await.sent.unwrap();
        let on_its_way = chain.mempool().remove(0);
        if meet_in_the_block {
            chain.drop_waiting();
            let cids = cid.take_it(&chain, &text).await;
            assert!(cids.ok, "nobody told that node of ben's: {cids:?}");
            chain.jump_the_queue(on_its_way);
        } else {
            // A full node keeps the later one, in case the first is not taken.
            assert!(cid.take_it(&chain, &text).await.ok);
            assert!(cid.look(&chain, &text).await.moving);
            assert_eq!(chain.mempool(), [on_its_way]);
        }
        chain.farm(PAID_BLOCKS);
        cid.settle(&chain).await;
        let (won, lost) = (ben.look(&chain, &text).await, cid.look(&chain, &text).await);
        assert_eq!((won.word, won.got), (OfferWord::Paid, true));
        assert_eq!((lost.word, lost.got, lost.moving), (OfferWord::Paid, false, false));
        assert_eq!((chain.held(cid.home()), chain.held(cid.home_of(asset))), (TXCH, 0), "not even a fee");
        assert_eq!((chain.held(ben.home()), chain.held(ben.home_of(asset))), (2 * TXCH - HALF - bens.fee, 100));
        // And cid's coin is free again: it pays for the next one.
        let text = ben.make(&chain, units(asset, 1), coins(HALF)).await.text.unwrap();
        assert!(cid.take_it(&chain, &text).await.ok);
    }
}

/// Coins on offer are left out of everything else this wallet pays, across a
/// restart too, until the offer has ended.
#[tokio::test]
async fn coins_on_offer_are_spent_by_nothing_else() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let [small, large] = [HALF, 2 * TXCH].map(|amount| chain.give(ann.home(), amount));
    let dir = Folder::new();
    ann.book.restore(&dir.file(), &ann.lease);
    // The smallest coin that does goes into it.
    let (first, holds) = ann.make_of(&chain, coins(HALF), units(asset, 1)).await;
    assert_eq!(holds, HALF);
    assert!(ann.lease.is_taken(&small.coin_id()) && !ann.lease.is_taken(&large.coin_id()));
    let (second, holds) = ann.make_of(&chain, coins(HALF), units(asset, 2)).await;
    assert_eq!(holds, 2 * TXCH);
    assert!(ann.lease.is_taken(&large.coin_id()));
    let no = ann.ask(&chain, serde_json::json!({"op": "make", "give": coins(HALF), "want": units(asset, 3), "ends": chain.time() + HOUR})).await;
    assert_eq!(why(&no), OfferWhy::Busy);
    assert!(no.error.unwrap().contains("offers of yours that still stand"));
    // Started again, it still knows.
    let ann = ann.again();
    assert!(!ann.lease.is_taken(&small.coin_id()));
    ann.book.restore(&dir.file(), &ann.lease);
    assert!(ann.lease.is_taken(&small.coin_id()) && ann.lease.is_taken(&large.coin_id()));
    let own = all_seen(ann.ask(&chain, serde_json::json!({"op": "look"})).await);
    assert_eq!(own.iter().map(|o| o.text.clone()).collect::<Vec<_>>(), [second.text, first.text], "the latest first");
    // A payment between players finds nothing to pay with either.
    let view = crate::chia_faucet::wallet_view_on(&ann.lease, &chain, &ann.key).await.unwrap();
    assert_eq!((view.owned.len(), view.spendable.len()), (2, 0));
    // Once they have ended, its coins are free by themselves.
    let mut kept: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.file()).unwrap()).unwrap();
    for offer in kept["offers"].as_array_mut().unwrap() {
        offer["ends"] = (crate::chia_resolve::unix_now() - ENDED_SECS).into();
    }
    std::fs::write(dir.file(), kept.to_string()).unwrap();
    let ann = ann.again();
    ann.book.restore(&dir.file(), &ann.lease);
    assert!(!ann.lease.is_taken(&small.coin_id()) && !ann.lease.is_taken(&large.coin_id()));
    drop(ben);
}

/// A folder of a test's own.
pub(super) struct Folder(std::path::PathBuf);
impl Folder {
    pub(super) fn new() -> Self {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let path = std::env::temp_dir().join(format!("ssf-offers-{}-{}", std::process::id(), MADE.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }
    pub(super) fn file(&self) -> std::path::PathBuf {
        self.0.join(OFFERS_FILE)
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

// ── Cheating ─────────────────────────────────────────────────────────────────

/// An offer put together by hand, by somebody who does not keep to the rules:
/// `units` or `coins` of `who`'s for a payment to them, and whatever a test
/// changes in it.
struct Draft<'a> {
    who: &'a Player,
    /// Whom the payment goes to instead.
    pays: Option<&'a Player>,
    coins: Vec<Coin>,
    units: Vec<Cat>,
    give: Vec<(Option<Bytes32>, u64)>,
    want: Vec<(Option<Bytes32>, u64)>,
    /// Whoever holds the key to it can take the units back that it asks for.
    hidden: Option<Bytes32>,
    ends: Vec<u64>,
    beside: Conditions,
    signs_for_the_payment: bool,
    /// Asks for an NFT on top.
    with_a_picture: bool,
    /// The letters in a note to a coin that comes back to them.
    note: usize,
}

impl<'a> Draft<'a> {
    fn new(who: &'a Player, units: &[Cat], amount: u64, price: u64, ends: u64) -> Self {
        Self {
            who,
            pays: None,
            coins: Vec::new(),
            units: units.to_vec(),
            give: vec![(Some(units[0].info.asset_id), amount)],
            want: vec![(None, price)],
            hidden: None,
            ends: vec![ends],
            beside: Conditions::new(),
            signs_for_the_payment: true,
            with_a_picture: false,
            note: 0,
        }
    }

    fn text(self) -> String {
        let mut ctx = SpendContext::new();
        let settlement = AssetInfo::new().settlement_puzzle_hash(None).unwrap();
        let ids = self.coins.iter().map(Coin::coin_id).chain(self.units.iter().map(|c| c.coin.coin_id())).collect();
        let nonce = Offer::nonce(ids);
        let (mut asked, mut info) = (RequestedPayments::new(), AssetInfo::new());
        for (asset, amount) in &self.want {
            asked.fungible_mut(*asset).push(NotarizedPayment::new(nonce, vec![Payment::new(self.pays.unwrap_or(self.who).home(), *amount, Memos::None)]));
            if let Some(asset) = asset {
                info.insert_cat(*asset, CatAssetInfo::new(self.hidden)).unwrap();
            }
        }
        if self.with_a_picture {
            let (picture, puzzle) = (Bytes32::new([0x99; 32]), Bytes32::new([0x98; 32]));
            asked.nfts.insert(picture, vec![NotarizedPayment::new(nonce, vec![Payment::new(self.who.home(), 1, Memos::None)])]);
            let metadata = HashedPtr::from_ptr(&ctx, clvmr::NodePtr::NIL);
            info.insert_nft(picture, NftAssetInfo::new(metadata, puzzle, puzzle, 0)).unwrap();
        }
        let mut spends = Spends::new(self.who.home());
        for coin in self.coins {
            spends.add(coin);
        }
        for unit in self.units {
            spends.add(unit);
        }
        let mut conditions = self.beside;
        if self.signs_for_the_payment {
            conditions = conditions.extend(asked.assertions(&mut ctx, &info).unwrap());
        }
        for end in self.ends {
            conditions = conditions.assert_before_seconds_absolute(end);
        }
        spends.conditions.required = conditions;
        let mut give: Vec<Action> = self.give.iter().map(|(asset, amount)| Action::send(asset.map_or(Id::Xch, Id::Existing), settlement, *amount, Memos::None)).collect();
        if self.note > 0 {
            let note = ctx.memos(&[chia_protocol::Bytes::new(vec![0; self.note])]).unwrap();
            give.push(Action::send(self.give[0].0.map_or(Id::Xch, Id::Existing), self.who.home(), 1, note));
        }
        let deltas = spends.apply(&mut ctx, &give).unwrap();
        let keys = [(self.who.home(), self.who.key.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
        let signed = sign_spends_of(T11, &[&self.who.key], ctx.take()).unwrap();
        let offer = Offer::from_input_spend_bundle(&mut ctx, signed, asked, info).unwrap();
        text::written(&offer.to_spend_bundle(&mut ctx).unwrap(), text::WHOLE).unwrap()
    }
}

/// `amount` out of `units`, `who`'s, for `price` and without an end, as other
/// wallets make them.
pub(super) fn without_an_end(who: &Player, units: &[Cat], amount: u64, price: u64) -> String {
    Draft { ends: Vec::new(), ..Draft::new(who, units, amount, price, 0) }.text()
}

/// `text` with its spends changed, as anybody can who passes it on.
fn tampered(text: &str, change: impl FnOnce(&mut SpendBundle)) -> String {
    let mut bundle = text::read(text, text::WHOLE).unwrap();
    change(&mut bundle);
    text::written(&bundle, text::WHOLE).unwrap()
}

/// The solution of a settlement coin that makes these payments.
fn paying(payments: Vec<NotarizedPayment>) -> chia_protocol::Program {
    SpendContext::new().serialize(&SettlementPaymentsSolution::new(payments)).unwrap()
}

/// 🃏 Offers that are not what they look like. Each is refused as it is
/// looked over and as somebody tries to take it, before anything is sent.
#[tokio::test]
async fn a_false_offer_is_refused_before_anything_is_sent() {
    let (chain, ann, ben, _) = a_seller_and_a_buyer();
    let cid = Player::new(3);
    let shares = mint_as(&chain, &ann, &[100, 60], None);
    let asset = shares[0].info.asset_id;
    let other = mint_as(&chain, &ann, &[100], None);
    let hidden = Bytes32::new([0x4b; 32]);
    let on_a_string = mint_as(&chain, &ann, &[100], Some(hidden));
    let ends = chain.time() + HOUR;
    let draft = || Draft::new(&ann, &shares[..1], 5, HALF, ends);
    let honest = draft().text();
    assert!(ben.check(&chain, &honest).await.ok, "by hand, too");

    let to = |who: &Player, amount| {
        let nonce = Offer::nonce(vec![shares[0].coin.coin_id()]);
        paying(vec![NotarizedPayment::new(nonce, vec![Payment::new(who.home(), amount, Memos::None)])])
    };
    let ghost = {
        // A coin that lies where units would, and came from no units.
        let coin = chain.give(ann.home_of(asset), 5_000);
        let proof = LineageProof { parent_parent_coin_info: Bytes32::new([7; 32]), parent_inner_puzzle_hash: ann.home(), parent_amount: 5_000 };
        let mut ctx = SpendContext::new();
        let mut spends = Spends::new(ann.home());
        spends.add(Cat::new(coin, Some(proof), CatInfo::new(asset, None, ann.home())));
        let deltas = spends.apply(&mut ctx, &[Action::send(Id::Existing(asset), AssetInfo::new().settlement_puzzle_hash(None).unwrap(), 5, Memos::None)]).unwrap();
        let keys = [(ann.home(), ann.key.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(&mut ctx, &deltas, Relation::None, &keys).unwrap();
        ctx.take().remove(0)
    };
    let both = {
        let payment = |who: &Player| Payment::new(who.home(), HALF, Memos::None);
        paying(vec![NotarizedPayment::new(Offer::nonce(vec![shares[0].coin.coin_id()]), vec![payment(&ann), payment(&cid)])])
    };
    let crumbs = mint_as(&chain, &ann, &[1, 2, 3, 4, 5, 6, 7, 8, 9], None);
    let crumb = crumbs[0].info.asset_id;
    let small = chain.give(ann.home(), TXCH);
    let of_coins = |amount| Draft { coins: vec![small], units: Vec::new(), give: vec![(None, amount)], want: vec![(Some(asset), 5)], ..draft() };
    assert!(Offered::read(&of_coins(HALF).text()).is_ok());

    let cheats = [
        ("the payment goes to somebody else", tampered(&honest, |b| b.coin_spends[0].solution = to(&cid, HALF)), "the seller did not sign for that payment"),
        ("the price is another", tampered(&honest, |b| b.coin_spends[0].solution = to(&ann, HALF / 5)), "the seller did not sign for that payment"),
        ("the seller never asked for the payment", Draft { signs_for_the_payment: false, ..draft() }.text(), "the seller did not sign for that payment"),
        ("nobody signed it", tampered(&honest, |b| b.aggregated_signature = Default::default()), "it cannot be taken"),
        ("somebody else signed it", tampered(&honest, |b| b.aggregated_signature = text::read(&Draft::new(&ann, &other, 5, HALF, ends).text(), text::WHOLE).unwrap().aggregated_signature), "it cannot be taken"),
        ("its units come from nowhere", tampered(&honest, |b| b.coin_spends[1] = ghost), "it cannot be read"),
        ("whoever made its units can take them back", Draft::new(&ann, &on_a_string, 5, HALF, ends).text(), "its units can be taken back"),
        ("it asks for units that can be taken back", Draft { want: vec![(Some(other[0].info.asset_id), 5)], hidden: Some(hidden), ..draft() }.text(), "its units can be taken back"),
        ("it asks for two things", Draft { want: vec![(None, HALF), (Some(other[0].info.asset_id), 1)], ..draft() }.text(), "it does not ask for one thing"),
        ("it asks for two payments", Draft { want: vec![(None, HALF), (None, HALF + 1)], ..draft() }.text(), "it does not ask for one thing"),
        ("it pays two addresses", tampered(&honest, |b| b.coin_spends[0].solution = both), "it asks for more than one payment"),
        ("it gives two things", Draft { coins: vec![small], give: vec![(Some(asset), 5), (None, HALF)], ..draft() }.text(), "it does not give one thing"),
        ("it gives units for the same units", Draft { want: vec![(Some(asset), 6)], ..draft() }.text(), "not for more of the same"),
        ("it makes more than it holds", Draft { beside: Conditions::new().create_coin(cid.home(), TXCH, Memos::None), ..of_coins(HALF) }.text(), "it gives more than its coins hold"),
        ("it holds only later", Draft { beside: Conditions::new().assert_height_absolute(chain.height() + 20), ..draft() }.text(), "it says more than"),
        ("it ends at some block", Draft { beside: Conditions::new().assert_before_height_absolute(chain.height() + 1_000), ..draft() }.text(), "it says more than"),
        ("it hangs on a coin's age", Draft { beside: Conditions::new().assert_height_relative(100), ..draft() }.text(), "it says more than"),
        ("somebody else has to sign", Draft { beside: Conditions::new().agg_sig_me(ann.key.public_key().derive_synthetic(), vec![1].into()), ..draft() }.text(), "it says more than"),
        ("it waits for a word that nobody says", Draft { beside: Conditions::new().assert_puzzle_announcement(Bytes32::new([5; 32])), ..draft() }.text(), "it cannot be taken"),
        ("it waits for a coin of somebody else's", Draft { beside: Conditions::new().assert_concurrent_spend(Bytes32::new([5; 32])), ..draft() }.text(), "it cannot be taken"),
        ("it asks for a thing that is one of a kind", Draft { with_a_picture: true, ..draft() }.text(), "it asks for more than one payment"),
        ("it is made out of nine coins", Draft { units: crumbs, give: vec![(Some(crumb), 9)], ..draft() }.text(), "it spends too many coins"),
        ("it says a lot", Draft { note: 3_500, ..draft() }.text(), "it costs more to check"),
        ("it says no end of things", Draft { note: 9_000, ..draft() }.text(), "it says too much"),
        ("its price is next to nothing", Draft { want: vec![(None, 1)], ..draft() }.text(), "at least"),
        ("it gives next to nothing", of_coins(1).text(), "at least"),
        ("its price is more than anybody can count", Draft { want: vec![(None, MOST_AMOUNT + 1)], ..draft() }.text(), "at most"),
    ];
    for (what, text, words) in &cheats {
        let checked = ben.check(&chain, text).await;
        assert_eq!(why(&checked), OfferWhy::Refused, "{what}");
        assert!(checked.error.as_ref().unwrap().contains(words), "{what}: {checked:?}");
        // Whatever the player was told that it says.
        let taken = ben.take(&chain, text, units(asset, 5), coins(HALF)).await;
        assert!(matches!(why(&taken), OfferWhy::Refused | OfferWhy::Other), "{what}: {taken:?}");
        assert_eq!(chain.waiting(), 0, "{what}: nothing was sent");
    }
    // Of two ends, the first is the one that counts.
    let twice = Draft { ends: vec![ends, ends - 60, ends + 60], ..draft() }.text();
    assert_eq!(ben.check(&chain, &twice).await.offer.unwrap().terms.ends, Some(ends - 60));
}

/// This game makes none without an end, but other wallets do. Such an offer
/// stands until somebody takes it, or its seller spends its coins.
#[tokio::test]
async fn an_offer_without_an_end_stands_until_it_is_taken_or_taken_back() {
    let (chain, ann, ben, _) = a_seller_and_a_buyer();
    let shares = mint_as(&chain, &ann, &[100, 60], None);
    let asset = shares[0].info.asset_id;
    let offers = [&shares[..1], &shares[1..]].map(|lying| without_an_end(&ann, lying, 5, HALF));
    chain.wait(400 * 24 * HOUR);
    for text in &offers {
        let read = ben.check(&chain, text).await.offer.unwrap();
        assert_eq!((read.terms.ends, serde_json::to_value(&read).unwrap().get("ends")), (None, None));
        assert_eq!((read.terms.give, read.terms.want), (units(asset, 5), coins(HALF)));
        assert_eq!(ben.word(&chain, text).await, OfferWord::Open);
    }
    let before = chain.held(ann.home());
    assert!(ben.take_it(&chain, &offers[0]).await.ok);
    chain.farm(PAID_BLOCKS);
    assert_eq!((ben.word(&chain, &offers[0]).await, chain.held(ben.home_of(asset))), (OfferWord::Paid, 5));
    assert_eq!(chain.held(ann.home()), before + HALF);
    // (It costs test coins, and ann has some by now.)
    assert!(ann.back(&chain, &offers[1]).await.ok);
    chain.farm(PAID_BLOCKS);
    assert_eq!(ben.word(&chain, &offers[1]).await, OfferWord::Back);
    assert_eq!(why(&ben.take_it(&chain, &offers[1]).await), OfferWhy::Gone);
}

/// Coins that are not a plain wallet's are refused by their form, before
/// their puzzles run: one could be written to take for ever.
#[tokio::test]
async fn an_offer_out_of_anything_but_a_plain_wallet_is_not_run() {
    use chia_puzzle_types::standard::StandardSolution;
    use chia_sdk_driver::Layer;
    use clvm_traits::clvm_quote;
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    chain.give(ann.home(), TXCH);
    let honest = ann.make(&chain, coins(HALF), units(asset, 5)).await.text.unwrap();
    let seller = text::read(&honest, text::WHOLE).unwrap().coin_spends[1].clone();
    let layer = StandardLayer::new(ann.key.public_key().derive_synthetic());
    let with = |build: &dyn Fn(&mut SpendContext) -> StandardSolution<clvmr::NodePtr, clvmr::NodePtr>| {
        let mut ctx = SpendContext::new();
        let solution = build(&mut ctx);
        let solution = layer.construct_solution(&mut ctx, solution).unwrap();
        CoinSpend { solution: ctx.serialize(&solution).unwrap(), ..seller.clone() }
    };
    // A puzzle that gives back whatever it is handed, for one that names its
    // conditions; and the wallet's own key, for a puzzle hidden in it.
    let handed = with(&|ctx| {
        let list = ctx.alloc(&Conditions::new().assert_before_seconds_absolute(chain.time() + HOUR)).unwrap();
        StandardSolution { original_public_key: None, delegated_puzzle: ctx.alloc(&1).unwrap(), solution: list }
    });
    let hidden = with(&|ctx| {
        let named = ctx.alloc(&clvm_quote!(Conditions::new())).unwrap();
        StandardSolution { original_public_key: Some(ann.key.public_key()), delegated_puzzle: named, solution: clvmr::NodePtr::NIL }
    });
    let bare = {
        let mut ctx = SpendContext::new();
        let puzzle = ctx.alloc(&clvm_quote!(Conditions::new().create_coin(ben.home(), HALF, Memos::None))).unwrap();
        let coin = chain.give(ctx.tree_hash(puzzle).into(), TXCH);
        CoinSpend::new(coin, ctx.serialize(&puzzle).unwrap(), ctx.serialize(&()).unwrap())
    };
    let elsewhere = CoinSpend { coin: Coin::new(seller.coin.parent_coin_info, ben.home(), TXCH), ..seller.clone() };
    for (what, spend, words) in [
        ("handed", handed, "not made out of a plain wallet"),
        ("hidden", hidden, "not made out of a plain wallet"),
        ("bare", bare, "not made out of a plain wallet"),
        ("elsewhere", elsewhere, "a coin that is another"),
    ] {
        let no = ben.check(&chain, &tampered(&honest, |b| b.coin_spends[1] = spend)).await;
        assert_eq!(why(&no), OfferWhy::Refused, "{what}");
        assert!(no.error.as_ref().unwrap().contains(words), "{what}: {no:?}");
    }
}

/// A share of another company is another good, whatever a listing says of it.
#[tokio::test]
async fn a_false_share_is_not_what_the_player_was_shown() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let worthless = mint(&chain, &ann, &[100]);
    let text = ann.make(&chain, units(worthless, 10), coins(HALF)).await.text.unwrap();
    assert_eq!(ben.check(&chain, &text).await.offer.unwrap().terms.give, units(worthless, 10), "it says so itself");
    for (give, want) in [
        (units(asset, 10), coins(HALF)),
        (units(worthless, 11), coins(HALF)),
        (units(worthless, 10), coins(HALF - 1)),
        (units(worthless, 10), units(asset, HALF)),
        (coins(HALF), units(worthless, 10)),
    ] {
        assert_eq!(why(&ben.take(&chain, &text, give, want).await), OfferWhy::Other);
    }
    assert_eq!(chain.waiting(), 0);
}

/// Nobody buys of themselves. But an offer that pays into a wallet is not
/// that wallet's by it: it is a present.
#[tokio::test]
async fn an_offer_is_whose_coins_lie_in_it() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    chain.give(ann.home(), TXCH);
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let no = ann.take_it(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("this offer is your own: take it back instead")));
    assert_eq!(chain.waiting(), 0);
    ann.lease.put_on_offer(Default::default());
    let shares = [chain.unit(chain.unspent(ann.home_of(asset))[0])];
    let present = Draft { pays: Some(&ben), ..Draft::new(&ann, &shares, 5, HALF, chain.time() + HOUR) }.text();
    assert!(!ben.check(&chain, &present).await.offer.unwrap().own);
    assert_eq!(why(&ben.back(&chain, &present).await), OfferWhy::Refused);
    let sent = ben.take_it(&chain, &present).await.sent.unwrap();
    chain.farm(0);
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ben.home())), (5, 2 * TXCH - sent.fee));
    assert_eq!((ann.look(&chain, &present).await.got, ben.look(&chain, &present).await.got), (false, true));
}

/// Taking an offer back: the coins come home whole but for the fee, and
/// nobody can take it after that.
#[tokio::test]
async fn an_offer_taken_back_is_gone() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    // Units: the fee needs a test coin beside them.
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let no = ann.back(&chain, &text).await;
    assert_eq!(why(&no), OfferWhy::Empty);
    assert!(no.error.unwrap().contains("the network's fee is paid in test coins"));
    chain.give(ann.home(), TXCH);
    let no = ben.back(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("this offer is not yours")));
    let sent = ann.back(&chain, &text).await.sent.unwrap();
    assert!(ann.lease.is_taken(&chain.unspent(ann.home())[0].coin_id()), "nothing else spends the coin for the fee");
    assert_eq!(sent.goods, units(asset, 100));
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.moving), (OfferWord::Open, true), "until it is on the chain, it can be taken");
    assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Busy);
    // (Until it is deep enough its block may be undone, and a sale be in the
    // next one.)
    for (more, moving) in [(0, true), (PAID_BLOCKS - 2, true), (0, false)] {
        chain.farm(more);
        ann.settle(&chain).await;
        for who in [&ann, &ben] {
            assert_eq!(who.look(&chain, &text).await, OfferSeen { word: OfferWord::Back, moving, ..seen.clone() });
            assert_eq!(why(&who.check(&chain, &text).await), OfferWhy::Gone);
        }
    }
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Gone);
    assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Gone);
    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (100, TXCH - sent.fee));
    assert_eq!(hex::encode(chain.unspent(ann.home_of(asset))[0].coin_id()), sent.coin);

    // Test coins: out of themselves. And they are free again right away.
    let (made, holds) = ann.make_of(&chain, coins(HALF), units(asset, 3)).await;
    let text = made.text.unwrap();
    let sent = ann.back(&chain, &text).await.sent.unwrap();
    assert_eq!(sent.goods, coins(holds - sent.fee));
    let no = ann.back(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Busy, Some("you are taking this offer back already")));
    chain.farm(0);
    ann.settle(&chain).await;
    assert_eq!(ann.word(&chain, &text).await, OfferWord::Back);
    assert_eq!(ann.make_of(&chain, coins(HALF), units(asset, 3)).await.1, holds - sent.fee);
}

/// ⛓️ Chia can undo its latest blocks, and what was in them never was, then.
/// The buyer's node sends it again. Until that is in a block, everybody hears
/// that the offer stands.
#[tokio::test]
async fn a_sale_that_is_undone_goes_out_again() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let sent = ben.take_it(&chain, &text).await.sent.unwrap();
    chain.farm(PAID_BLOCKS - 1);
    ben.settle(&chain).await;
    assert_eq!((ann.word(&chain, &text).await, ben.look(&chain, &text).await.got), (OfferWord::Landing, true));
    chain.undo(PAID_BLOCKS, true);
    for who in [&ann, &ben] {
        let seen = who.look(&chain, &text).await;
        assert_eq!((seen.word, seen.moving, seen.got, seen.height), (OfferWord::Open, false, false, None));
    }
    ben.settle(&chain).await;
    let seen = ben.look(&chain, &text).await;
    assert_eq!((seen.word, seen.moving), (OfferWord::Open, true), "his node has noticed");
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Busy);
    chain.farm(0);
    ben.settle(&chain).await;
    assert_eq!(chain.waiting(), 1, "and sent it again");
    chain.farm(0);
    let landed = chain.height();
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.height), (OfferWord::Landing, Some(landed)));
    chain.farm(PAID_BLOCKS - 1);
    assert_eq!((ann.word(&chain, &text).await, ben.look(&chain, &text).await.got), (OfferWord::Paid, true));
    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (97, HALF));
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ben.home())), (3, 2 * TXCH - HALF - sent.fee));
}

/// …and so an offer that was taken back can be sold after all.
#[tokio::test]
async fn taken_back_is_not_for_good_before_it_is_deep_enough() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    chain.give(ann.home(), TXCH);
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    assert!(ann.back(&chain, &text).await.ok);
    chain.farm(PAID_BLOCKS - 1);
    ann.settle(&chain).await;
    let seen = ann.look(&chain, &text).await;
    assert_eq!((seen.word, seen.moving), (OfferWord::Back, true));
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Gone);
    chain.undo(PAID_BLOCKS, true);
    // Her computer is off, and nobody else has her spend.
    assert!(ben.take_it(&chain, &text).await.ok);
    chain.farm(PAID_BLOCKS);
    for _ in 0..3 {
        ann.settle(&chain).await;
        chain.farm(0);
    }
    assert!(!ann.lease.outgoing_pending(), "it is over, and the coin for the fee free again");
    assert_eq!((ann.word(&chain, &text).await, ben.look(&chain, &text).await.got), (OfferWord::Paid, true));
    assert_eq!((chain.held(ann.home_of(asset)), chain.held(ann.home())), (97, TXCH + HALF));
}

/// What it costs to take one back is said before, and it never costs more than
/// the player was told: one spend for each coin that lies in it.
#[tokio::test]
async fn taking_one_back_costs_what_was_said() {
    let (chain, ann) = (Ledger::new(), Player::new(1));
    let asset = mint(&chain, &ann, &[40, 30, 20]);
    let of_units = ann.make(&chain, units(asset, 80), coins(HALF)).await.text.unwrap();
    let said = |reply: OfferReply| reply.offer.map(|offer| (offer.own, offer.fee.unwrap())).unwrap();
    assert_eq!(said(ann.check(&chain, &of_units).await), (true, 3 * UNIT_FEE + COIN_FEE), "with nothing to pay it from yet");
    for _ in 0..3 {
        chain.give(ann.home(), 2 * UNIT_FEE + 2 * COIN_FEE);
    }
    let fee = 3 * UNIT_FEE + 2 * COIN_FEE;
    assert_eq!(said(ann.check(&chain, &of_units).await), (true, fee), "out of two small coins");
    chain.give(ann.home(), TXCH);
    chain.give(ann.home(), TXCH);
    let of_coins = ann.make(&chain, coins(TXCH + HALF), units(asset, 3)).await.text.unwrap();
    for (text, fee) in [(of_units, fee), (of_coins, 2 * COIN_FEE)] {
        assert_eq!(said(ann.check(&chain, &text).await), (true, fee));
        let no = ann.back_for(&chain, &text, fee - 1).await;
        assert_eq!((why(&no), chain.waiting()), (OfferWhy::Other, 0));
        assert_eq!(ann.back_for(&chain, &text, fee).await.sent.unwrap().fee, fee);
        chain.farm(0);
        ann.settle(&chain).await;
        assert_eq!(ann.word(&chain, &text).await, OfferWord::Back);
    }
}

/// Somebody takes the offer as the seller takes it back: the chain has one of
/// the two, and both nodes say the same of it.
#[tokio::test]
async fn an_offer_taken_as_it_is_taken_back_goes_one_way() {
    for sold in [false, true] {
        let (chain, ann, ben, asset) = a_seller_and_a_buyer();
        chain.give(ann.home(), TXCH);
        let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
        assert!(ann.back(&chain, &text).await.ok);
        let backs = chain.drop_waiting().remove(0);
        assert!(ben.take_it(&chain, &text).await.ok);
        let bens = chain.drop_waiting().remove(0);
        for bundle in if sold { [backs, bens] } else { [bens, backs] } {
            chain.jump_the_queue(bundle);
        }
        chain.farm(PAID_BLOCKS);
        for who in [&ann, &ben] {
            who.settle(&chain).await;
            let seen = who.look(&chain, &text).await;
            assert_eq!((seen.word, seen.moving), (if sold { OfferWord::Paid } else { OfferWord::Back }, false), "{sold}");
        }
        assert_eq!(chain.held(ben.home_of(asset)), if sold { 3 } else { 0 });
        assert!(sold || chain.held(ben.home()) == 2 * TXCH, "ben paid nothing");
        assert!(!sold || chain.held(ann.home()) == TXCH + HALF, "ann paid no fee");
        // And the coin that was to pay ann's fee is free again for good.
        for _ in 0..3 {
            ann.settle(&chain).await;
            assert!(!ann.lease.outgoing_pending());
            assert!(chain.unspent(ann.home()).iter().all(|c| !ann.lease.is_taken(&c.coin_id())), "{sold}");
            chain.farm(20);
        }
    }
}

/// 🕰 The end of an offer is the chain's to keep, not the buyer's.
#[tokio::test]
async fn an_ended_offer_is_worth_nothing() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let ends = chain.time() + 12 * BLOCK_SECS;
    let made = ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 3), "want": coins(HALF), "ends": ends, "holds": 100})).await;
    let text = made.offer.unwrap().text.unwrap();
    // Signed in time, and sent too late.
    assert!(ben.again().take_it(&chain, &text).await.ok);
    let late = chain.drop_waiting().remove(0);
    chain.wait(ends - chain.time() - BLOCK_SECS);
    assert!(chain.time() < ends && chain.judge(&late).is_ok(), "until the last block");
    assert_eq!(ben.word(&chain, &text).await, OfferWord::Open);
    let no = ben.take_it(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("this offer has ended")), "no block may come in time");
    chain.wait(BLOCK_SECS);
    assert!(chain.time() >= ends);
    assert_eq!(chain.push(late), Err("ASSERT_BEFORE_SECONDS_ABSOLUTE_FAILED".into()));
    assert_eq!(why(&ben.check(&chain, &text).await), OfferWhy::Gone);
    assert_eq!(ann.word(&chain, &text).await, OfferWord::Open, "clocks differ: not said before every clock says so");
    chain.wait(ENDED_SECS);
    assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Ended, OfferWord::Ended));
    let no = ann.back(&chain, &text).await;
    assert!(why(&no) == OfferWhy::Gone && no.error.unwrap().contains("its coins are free again"));
    // Its coins go elsewhere later. Nobody took it, and it was not taken back.
    chain.push(gone(&ann, &chain, asset)).unwrap();
    chain.farm(PAID_BLOCKS);
    assert_eq!(ben.word(&chain, &text).await, OfferWord::Ended);
}

/// A spend of all of `whose` units to somebody else.
fn gone(whose: &Player, chain: &Ledger, asset: Bytes32) -> SpendBundle {
    let mut ctx = SpendContext::new();
    let mut spends = Spends::new(whose.home());
    for coin in chain.unspent(whose.home_of(asset)) {
        spends.add(chain.unit(coin));
    }
    spends.add(chain.give(whose.home(), TXCH));
    let all = chain.held(whose.home_of(asset));
    let deltas = spends.apply(&mut ctx, &[Action::send(Id::Existing(asset), Bytes32::new([9; 32]), all, Memos::None), Action::fee(10 * COIN_FEE)]).unwrap();
    let keys = [(whose.home(), whose.key.public_key().derive_synthetic())].into_iter().collect();
    spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
    sign_spends_of(T11, &[&whose.key], ctx.take()).unwrap()
}

/// How long and how often an offer may be made.
#[tokio::test]
async fn an_offer_stands_for_minutes_to_days() {
    let (chain, ann, _, asset) = a_seller_and_a_buyer();
    let ask = |op: &str, ends: u64| ann.ask(&chain, serde_json::json!({"op": op, "give": units(asset, 1), "want": coins(HALF), "ends": ends, "holds": 100}));
    let now = chain.time();
    for ends in [0, now, now + LEAST_OFFER_SECS - 1, now + MOST_OFFER_SECS + 1, u64::MAX] {
        let (told, made) = (ask("weigh", ends).await, ask("make", ends).await);
        assert_eq!((why(&told), why(&made), &told.error), (OfferWhy::Refused, OfferWhy::Refused, &made.error), "{ends}");
    }
    for ends in [now + LEAST_OFFER_SECS, now + MOST_OFFER_SECS] {
        assert_eq!(ask("weigh", ends).await.holds, Some(100));
    }
    assert!(!ann.lease.is_taken(&chain.unspent(ann.home_of(asset))[0].coin_id()), "nothing is locked for an offer that was not made");
    assert!(ann.book.own().is_empty());
    assert!(ask("make", now + LEAST_OFFER_SECS).await.ok);
    let (chain, ann, _, asset) = a_seller_and_a_buyer();
    assert!(ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 1), "want": coins(HALF), "ends": chain.time() + MOST_OFFER_SECS, "holds": 100})).await.ok);
}

/// 🚜 Whoever farms the block, or listens to the mempool, sees both halves of
/// a trade. They can take neither apart, nor turn what it gives to
/// themselves.
#[tokio::test]
async fn nobody_in_between_can_help_themselves() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let thief = Player::new(66);
    let settlement = AssetInfo::new().settlement_puzzle_hash(None).unwrap();
    for (give, want, taker, maker) in [(units(asset, 3), coins(HALF), &ben, &ann), (coins(HALF), units(asset, 3), &ann, &ben)] {
        let text = maker.make(&chain, give, want).await.text.unwrap();
        assert!(taker.again().take_it(&chain, &text).await.ok);
        let honest = chain.drop_waiting().remove(0);
        assert!(chain.judge(&honest).is_ok());
        let offered = Offered::read(&text).unwrap();
        let mut stolen = 0;
        for at in 0..honest.coin_spends.len() {
            // Without one of the spends…
            let mut less = honest.clone();
            less.coin_spends.remove(at);
            assert!(chain.judge(&less).is_err(), "without spend {at}");
            // …or with one that pays somebody else.
            let mut turned = honest.clone();
            let spend = &mut turned.coin_spends[at];
            let mut ctx = SpendContext::new();
            let (reveal, solution) = (ctx.alloc(&spend.puzzle_reveal).unwrap(), ctx.alloc(&spend.solution).unwrap());
            let puzzle = Puzzle::parse(&ctx, reveal);
            let turn = |solution: SettlementPaymentsSolution| {
                let payments = solution.notarized_payments.into_iter().map(|n| {
                    let to = n.payments.into_iter().map(|p| Payment::new(thief.home(), p.amount, p.memos)).collect();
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
                let mut whole: chia_puzzle_types::cat::CatSolution<clvmr::NodePtr> = ctx.extract(solution).unwrap();
                whole.inner_puzzle_solution = theirs;
                spend.solution = ctx.serialize(&whole).unwrap();
            } else {
                continue;
            }
            stolen += 1;
            assert_ne!(turned, honest);
            assert!(chain.judge(&turned).is_err(), "spend {at} pays the thief");
        }
        assert_eq!(stolen, 2, "what it gives, and what is paid for it");
        // The seller's half by itself, with nobody paying.
        let mut alone = text::read(&text, text::WHOLE).unwrap();
        alone.coin_spends.retain(|s| s.coin.parent_coin_info != Bytes32::default());
        assert!(chain.judge(&alone).is_err());
        assert_eq!(offered.coins.len(), alone.coin_spends.len());
        maker.lease.put_on_offer(Default::default());
    }
}

/// `list` with `change` made to one of its items, or to one in that: `way` says
/// which, from the outside in…
pub(crate) fn with_item(ctx: &mut SpendContext, list: NodePtr, way: &[usize], change: fn(&mut SpendContext, NodePtr) -> NodePtr) -> NodePtr {
    let Some((&at, inside)) = way.split_first() else {
        return change(ctx, list);
    };
    let (first, rest) = <(NodePtr, NodePtr)>::from_clvm(&**ctx, list).unwrap();
    let changed = match at.checked_sub(1) {
        None => (with_item(ctx, first, inside, change), rest),
        Some(at) => (first, with_item(ctx, rest, &[&[at], inside].concat(), change)),
    };
    ctx.alloc(&changed).unwrap()
}

/// …and with more behind its last one, so that it does not even end as lists
/// do.
pub(crate) fn with_more(ctx: &mut SpendContext, list: NodePtr) -> NodePtr {
    let Ok((first, rest)) = <(NodePtr, NodePtr)>::from_clvm(&**ctx, list) else {
        return ctx.alloc(&("and more", 7)).unwrap();
    };
    let rest = with_more(ctx, rest);
    ctx.alloc(&(first, rest)).unwrap()
}

/// More than any number that computers count with. It ends as the number does
/// that was there: of some, a puzzle looks at the last bits only.
pub(crate) fn huge(ctx: &mut SpendContext, was: NodePtr) -> NodePtr {
    let last = match ctx.sexp(was) {
        SExp::Atom => ctx.atom(was).as_ref().last().copied().unwrap_or(0),
        SExp::Pair(..) => 0,
    };
    ctx.alloc(&Bytes::new([&[16][..], &[0; 11], &[last]].concat())).unwrap()
}

/// `bundle`, where its coin `of` is told something else.
pub(crate) fn told(bundle: &SpendBundle, of: Coin, change: impl Fn(&mut SpendContext, NodePtr) -> NodePtr) -> SpendBundle {
    let mut bundle = bundle.clone();
    let spend = bundle.coin_spends.iter_mut().find(|spend| spend.coin == of).expect("it is spent in there");
    let mut ctx = SpendContext::new();
    let told = ctx.alloc(&spend.solution).unwrap();
    let told = change(&mut ctx, told);
    spend.solution = ctx.serialize(&told).unwrap();
    bundle
}

/// What a coin is `told`, written otherwise in one place: for every place but
/// `kept`, in some ways each.
fn otherwise(ctx: &mut SpendContext, told: NodePtr, kept: NodePtr) -> Vec<NodePtr> {
    if told == kept {
        return Vec::new();
    }
    let mut others = vec![NodePtr::NIL, ctx.alloc(&1).unwrap(), huge(ctx, told), with_more(ctx, NodePtr::NIL)];
    match ctx.sexp(told) {
        SExp::Atom => {
            let longer = [&[0], ctx.atom(told).as_ref()].concat();
            others.push(ctx.alloc(&Bytes::new(longer)).unwrap());
        }
        SExp::Pair(first, rest) => {
            others.extend(otherwise(ctx, first, kept).into_iter().map(|first| ctx.new_pair(first, rest).unwrap()));
            others.extend(otherwise(ctx, rest, kept).into_iter().map(|rest| ctx.new_pair(first, rest).unwrap()));
        }
    }
    others
}

/// The ways to write what `bundle` tells its coin `of`, some units, that the
/// chain takes, too, and that spend. (Nobody signs for more of it than one
/// thing, and in many places no puzzle looks at it.)
pub(crate) fn as_the_chain_takes_it(chain: &Ledger, bundle: &SpendBundle, of: Coin) -> Vec<PuzzleAndSolution> {
    let mut ctx = SpendContext::new();
    let spend = |bundle: &SpendBundle| bundle.coin_spends.iter().find(|spend| spend.coin == of).unwrap().clone();
    let honest = ctx.alloc(&spend(bundle).solution).unwrap();
    // The puzzle in there is long, and its hash is in what the owner signed or
    // in the coin's own puzzle: there can be no other.
    let ((_, (named, _)), _) = <((NodePtr, (NodePtr, NodePtr)), NodePtr)>::from_clvm(&*ctx, honest).unwrap();
    let ways = otherwise(&mut ctx, honest, named).into_iter().map(|way| ctx.serialize(&way).unwrap().into_inner()).collect::<BTreeSet<_>>();
    // (In some places that is what was there before.)
    let honest = spend(bundle).solution.into_inner();
    let ways = ways.into_iter().filter(|way| *way != honest).map(chia_protocol::Program::from).collect::<Vec<_>>();
    let bundles = ways.into_iter().map(|way| told(bundle, of, |ctx, _| ctx.alloc(&way).unwrap()));
    bundles.filter(|bundle| chain.judge(bundle).is_ok()).map(|bundle| spend(&bundle)).map(|s| PuzzleAndSolution { puzzle_reveal: s.puzzle_reveal, solution: s.solution }).collect()
}

/// 🖊 Whoever takes an offer puts the whole trade together, and so they write
/// what the seller's coins are told, too. However they do that, everybody sees
/// that the offer was taken and what for, and the seller has what is left of
/// their units.
#[tokio::test]
async fn however_the_buyer_writes_it_a_sale_is_a_sale() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    assert!(ben.take_it(&chain, &text).await.ok);
    let (honest, offered) = (chain.drop_waiting().remove(0), Offered::read(&text).unwrap());
    let lead = offered.lead;
    let ways = as_the_chain_takes_it(&chain, &honest, lead);
    assert!(ways.len() > 20, "{}", ways.len());
    for spend in ways {
        let said = (offered.is_sold_by(&spend), sold(lead, &spend, asset), units_of(lead, &spend, asset).unwrap().is_some());
        assert_eq!(said, (true, Some(Sold { units: 3, price: HALF }), true), "{}", hex::encode(spend.solution));
    }

    // All of it at once: the sum, what the coin is, and more in every list.
    let odd = told(&honest, lead, |ctx, told| {
        let told = [0, 1, 3, 4].into_iter().fold(told, |told, at| with_item(ctx, told, &[at], with_more));
        let told = with_item(ctx, told, &[5], huge);
        with_more(ctx, told)
    });
    chain.push(odd).unwrap();
    chain.farm(0);
    assert_eq!((ann.word(&chain, &text).await, ben.look(&chain, &text).await.got), (OfferWord::Landing, true));
    ann.settle(&chain).await;
    let rest = ann.make(&chain, units(asset, 97), coins(HALF)).await.text.unwrap();
    assert!(ben.take_it(&chain, &rest).await.ok);
    chain.farm(0);
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ann.home())), (100, TXCH));
}

/// ⚛️ A trade is one: no part of it could be in a block without the rest, not
/// even for somebody who had every signature by itself. So nobody loses a
/// coin over it that buys nothing.
#[tokio::test]
async fn no_part_of_a_trade_stands_alone() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint(&chain, &ann, &[60, 61]);
    let ore = mint(&chain, &ben, &[60, 61]);
    for who in [&ann, &ben] {
        chain.give(who.home(), HALF);
        chain.give(who.home(), HALF);
    }
    for (give, want, spends) in [
        // Two coins of the seller's and two of the buyer's; then the fee is
        // a coin of its own.
        (units(shares, 100), coins(3 * HALF / 2), 6),
        (units(shares, 5), units(ore, 100), 6),
        (coins(3 * HALF / 2), units(ore, 5), 5),
    ] {
        let text = ann.again().make(&chain, give, want).await.text.unwrap();
        let buyer = ben.again();
        assert!(buyer.take_it(&chain, &text).await.ok);
        let whole = chain.drop_waiting().remove(0);
        assert_eq!(whole.coin_spends.len(), spends);
        let homes = [ben.home(), ben.home_of(ore)];
        assert!(whole.coin_spends.iter().filter(|s| homes.contains(&s.coin.puzzle_hash)).all(|s| buyer.lease.is_taken(&s.coin.coin_id())), "all parked");
        let signed = |spends: Vec<CoinSpend>| sign_spends_of(T11, &[&ann.key, &ben.key], spends).unwrap();
        assert!(chain.judge(&signed(whole.coin_spends.clone())).is_ok());
        for part in 1..(1u32 << spends) - 1 {
            let some = whole.coin_spends.iter().enumerate().filter(|(at, _)| part & (1 << at) != 0).map(|(_, s)| s.clone()).collect();
            assert!(chain.judge(&signed(some)).is_err(), "{part:b} of {spends}");
        }
    }
}

/// Two offers for the same price are two payments.
#[tokio::test]
async fn one_payment_does_not_buy_two_offers() {
    let (chain, ann, ben, _) = a_seller_and_a_buyer();
    let shares = mint_as(&chain, &ann, &[10, 20], None);
    let asset = shares[0].info.asset_id;
    let two = [ann.make(&chain, units(asset, 10), coins(HALF)).await.text.unwrap(), ann.make(&chain, units(asset, 20), coins(HALF)).await.text.unwrap()];
    let mut ctx = SpendContext::new();
    let bundles = two.each_ref().map(|t| text::read(t, text::WHOLE).unwrap());
    let offers = bundles.each_ref().map(|b| Offer::from_spend_bundle(&mut ctx, b).unwrap());
    for pay_both in [false, true] {
        let mut spends = Spends::new(ben.home());
        for offer in &offers {
            spends.add(offer.offered_coins().clone());
        }
        for coin in chain.unspent(ben.home()) {
            spends.add(coin);
        }
        let mut actions = offers[0].requested_payments().actions();
        if pay_both {
            actions.extend(offers[1].requested_payments().actions());
        }
        actions.push(Action::fee(20 * COIN_FEE));
        let deltas = spends.apply(&mut ctx, &actions).unwrap();
        let keys = [(ben.home(), ben.key.public_key().derive_synthetic())].into_iter().collect();
        spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
        let bens = sign_spends_of(T11, &[&ben.key], ctx.take()).unwrap();
        let mut whole = offers[0].clone();
        whole.extend(offers[1].clone()).unwrap();
        assert_eq!(chain.judge(&whole.take(bens)).is_ok(), pay_both);
    }
}

/// XOPTrader's lesson: an offer whose coins are gone was not sold by that.
/// Nor by a seller who hands its coins over for nothing, to let it look so.
#[tokio::test]
async fn only_the_payment_makes_a_sale() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 100), coins(HALF)).await.text.unwrap();
    let handed = Offered::read(&text).unwrap().handed;
    let settlement = AssetInfo::new().settlement_puzzle_hash(None).unwrap();
    let mut ctx = SpendContext::new();
    let mut spends = Spends::new(ann.home());
    spends.add(chain.unit(chain.unspent(ann.home_of(asset))[0]));
    spends.add(chain.give(ann.home(), TXCH));
    let deltas = spends.apply(&mut ctx, &[Action::send(Id::Existing(asset), settlement, 100, Memos::None), Action::fee(10 * COIN_FEE)]).unwrap();
    let keys = [(ann.home(), ann.key.public_key().derive_synthetic())].into_iter().collect();
    spends.finish_with_keys(&mut ctx, &deltas, Relation::AssertConcurrent, &keys).unwrap();
    chain.push(sign_spends_of(T11, &[&ann.key], ctx.take()).unwrap()).unwrap();
    chain.farm(PAID_BLOCKS);
    assert_eq!(chain.unspent(handed.puzzle_hash), [handed], "the very coin that a sale would have made");
    assert_eq!((ann.word(&chain, &text).await, ben.word(&chain, &text).await), (OfferWord::Back, OfferWord::Back));
}

/// One take on its way does not hold up another.
#[tokio::test]
async fn two_offers_can_be_taken_at_once() {
    let (chain, ann, ben, _) = a_seller_and_a_buyer();
    let asset = mint(&chain, &ann, &[10, 20]);
    let first = ann.make(&chain, units(asset, 10), coins(HALF)).await.text.unwrap();
    let second = ann.make(&chain, units(asset, 20), coins(HALF)).await.text.unwrap();
    assert!(ben.take_it(&chain, &first).await.ok);
    assert!(ben.look(&chain, &first).await.moving && !ben.look(&chain, &second).await.moving);
    assert!(ben.take_it(&chain, &second).await.ok);
    chain.farm(0);
    assert!(ben.look(&chain, &first).await.got && ben.look(&chain, &second).await.got);
    assert_eq!((chain.held(ben.home_of(asset)), chain.held(ann.home())), (30, TXCH));
}

/// Two offers of the same coins for the same price: whoever takes the one has
/// not taken the other, though the payment is the same.
#[tokio::test]
async fn of_two_offers_with_the_same_coins_one_is_sold() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let both = [3, 5].map(|amount| ann.again().make_now(&chain, units(asset, amount), coins(HALF)));
    let [three, five] = both;
    let (three, five) = (three.await, five.await);
    assert_eq!(Offered::read(&three).unwrap().lead, Offered::read(&five).unwrap().lead);
    assert!(ben.take_it(&chain, &three).await.ok);
    chain.farm(PAID_BLOCKS);
    for who in [&ann, &ben] {
        assert_eq!((who.word(&chain, &three).await, who.word(&chain, &five).await), (OfferWord::Paid, OfferWord::Back));
    }
}

/// Anybody can write anything on the market's board. What is no offer, or one
/// that nobody could take, keeps nobody from what became of the others.
#[tokio::test]
async fn what_is_no_offer_holds_up_none_of_the_others() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let mut cut = text.clone();
    cut.truncate(text.len() / 2);
    let endless = "offer1".to_string() + &"q".repeat(text::MAX_TEXT);
    let asked = [cut.as_str(), &text, "", "3 shares, cheap!", &text, &endless];
    let words = |reply: OfferReply| reply.seen.unwrap().into_iter().map(|seen| seen.map(|seen| seen.word)).collect::<Vec<_>>();
    let look = || ben.ask(&chain, serde_json::json!({"op": "look", "offers": asked}));
    assert_eq!(words(look().await), [None, Some(OfferWord::Open), None, None, Some(OfferWord::Open), None]);
    assert!(ben.take_it(&chain, &text).await.ok);
    chain.farm(0);
    assert_eq!(words(look().await), [None, Some(OfferWord::Landing), None, None, Some(OfferWord::Landing), None]);
    // Where all of it is nonsense, the chain is not even asked.
    chain.go_silent(true);
    assert_eq!(words(ben.ask(&chain, serde_json::json!({"op": "look", "offers": ["a", "b"]})).await), [None, None]);
}

/// What is asked about a chain that never had such coins.
#[tokio::test]
async fn an_offer_out_of_coins_that_the_chain_never_had() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let elsewhere = Ledger::new();
    elsewhere.give(ben.home(), TXCH);
    assert_eq!(ben.word(&elsewhere, &text).await, OfferWord::Unknown);
    for no in [ben.check(&elsewhere, &text).await, ben.take_it(&elsewhere, &text).await, ann.back(&elsewhere, &text).await] {
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Gone, Some("the chain does not know the coins of this offer")));
    }
}

/// How the peers turn a spend away is told apart: too late, too busy, wrong.
/// Nothing stays locked by it.
#[tokio::test]
async fn a_take_that_is_turned_away_costs_nothing() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    for (word, kind) in [
        ("DOUBLE_SPEND", OfferWhy::Gone),
        ("MEMPOOL_CONFLICT", OfferWhy::Gone),
        ("INVALID_FEE_LOW_FEE", OfferWhy::Chain),
        ("GENERATOR_RUNTIME_ERROR", OfferWhy::Refused),
    ] {
        chain.turn_away(Some(word));
        let no = ben.take_it(&chain, &text).await;
        assert_eq!(why(&no), kind, "{word}: {no:?}");
        assert_eq!(no.error.as_ref().unwrap().contains("somebody else was faster, and you paid nothing"), kind == OfferWhy::Gone, "{no:?}");
        assert!(!ben.lease.outgoing_pending() && no.sent.is_none(), "{word}");
    }
    chain.turn_away(None);
    assert!(ben.take_it(&chain, &text).await.ok);
}

/// A spend that never landed is over after some blocks. The next one spends
/// a coin of it, so that the two can never both be paid.
#[tokio::test]
async fn a_take_that_got_lost_is_over_and_its_coin_goes_first() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let made = ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 3), "want": coins(HALF), "ends": chain.time() + 24 * HOUR, "holds": 100})).await;
    let text = made.offer.unwrap().text.unwrap();
    assert!(ben.take_it(&chain, &text).await.ok);
    let lost = chain.drop_waiting().remove(0);
    let bens = |bundle: &SpendBundle| bundle.coin_spends.iter().map(|s| s.coin).find(|c| c.puzzle_hash == ben.home()).unwrap();
    let height = chain.height();
    let last = chain.judge(&lost).unwrap().before_height_absolute;
    assert_eq!(last, Some(height + crate::chia_pay::PAY_WINDOW_BLOCKS), "no block takes it later than that");
    chain.farm(crate::chia_pay::PAY_WINDOW_BLOCKS + 10);
    assert!(Offered::read(&text).unwrap().ends.is_some_and(|end| chain.time() < end));
    ben.settle(&chain).await;
    assert!(!ben.lease.outgoing_pending() && !ben.look(&chain, &text).await.moving);
    // Coins that would be picked before it otherwise.
    for amount in [HALF + TXCH / 4, 3 * TXCH, 5 * TXCH] {
        chain.give(ben.home(), amount);
    }
    assert!(ben.take_it(&chain, &text).await.ok);
    assert_eq!(bens(&chain.mempool()[0]), bens(&lost));
}

/// So many offers at a time, and no more, until one of them is over.
#[tokio::test]
async fn a_wallet_has_so_many_offers_and_no_more() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let made = ann.make(&chain, units(asset, 3), coins(HALF)).await;
    let text = made.text.unwrap();
    chain.give(ann.home(), TXCH);
    let own = || Own { text: text.clone(), coins: Vec::new(), ends: made.terms.ends.unwrap(), lot: false };
    for _ in 1..MAX_STANDING {
        ann.book.keep(&ann.lease, own(), chain.time()).unwrap();
    }
    let next = |op: &str| ann.ask(&chain, serde_json::json!({"op": op, "give": coins(HALF), "want": units(asset, 1), "ends": chain.time() + HOUR, "holds": TXCH}));
    for op in ["weigh", "make"] {
        let no = next(op).await;
        assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("32 offers of yours stand already")), "{op}");
    }
    // (Here they are all the same one.)
    assert!(ben.take_it(&chain, &text).await.ok);
    chain.farm(0);
    assert!(next("make").await.ok);
    // The player is told of all of them, whatever came after.
    let own = all_seen(ann.ask(&chain, serde_json::json!({"op": "look"})).await);
    assert_eq!((own.len(), own[0].word, own[32].word), (33, OfferWord::Open, OfferWord::Landing));
    // And the page asks about so many at a time.
    let look = |many: usize| ben.ask(&chain, serde_json::json!({"op": "look", "offers": vec![&text; many]}));
    assert_eq!(why(&look(MAX_OFFERS_ASKED + 1).await), OfferWhy::Refused);
    assert_eq!(all_seen(look(MAX_OFFERS_ASKED).await).len(), MAX_OFFERS_ASKED);
}

/// An offer that could not be saved is none: a restart would forget which
/// coins lie in it.
#[tokio::test]
async fn an_offer_that_cannot_be_saved_is_not_made() {
    let (chain, ann, _, asset) = a_seller_and_a_buyer();
    let dir = Folder::new();
    ann.book.restore(&dir.file().join("nowhere").join(OFFERS_FILE), &ann.lease);
    let no = ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 1), "want": coins(HALF), "ends": chain.time() + HOUR, "holds": 100})).await;
    assert!(why(&no) == OfferWhy::Refused && no.error.unwrap().contains("could not be saved on this computer"));
    assert!(ann.book.own().is_empty() && !ann.lease.is_taken(&chain.unspent(ann.home_of(asset))[0].coin_id()));
}

/// What gives less than the network takes for the trade is no trade.
#[tokio::test]
async fn an_offer_that_does_not_pay_for_its_own_spend() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint(&chain, &ann, &[1, 2, 3, 4, 5, 6, 7, 8]);
    chain.give(ben.home(), TXCH);
    let text = ben.make(&chain, coins(LEAST_COINS_MOJOS), units(shares, 36)).await.text.unwrap();
    assert!(ann.check(&chain, &text).await.ok, "with one coin of units it would");
    let no = ann.take_it(&chain, &text).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("what it gives does not pay for the spend")));
}

/// Coins that only look like units, which anybody can send, are passed over.
#[tokio::test]
async fn false_units_in_the_wallet_are_passed_over() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    for amount in [40, 5_000] {
        chain.give(ann.home_of(asset), amount);
    }
    // One mojo each is all that they cost.
    let mut ctx = SpendContext::new();
    let coin = chain.give(ben.home(), TXCH);
    let dust = Conditions::new().create_coin(ann.home_of(asset), 41, ctx.hint(ann.home()).unwrap()).create_coin(ann.home_of(asset), 90_000, Memos::None);
    StandardLayer::new(ben.key.public_key().derive_synthetic()).spend(&mut ctx, coin, dust).unwrap();
    chain.push(sign_spends_of(T11, &[&ben.key], ctx.take()).unwrap()).unwrap();
    chain.farm(0);
    let (made, holds) = ann.make_of(&chain, units(asset, 40), coins(HALF)).await;
    assert_eq!(holds, 100, "the real one");
    assert!(ben.take_it(&chain, &made.text.unwrap()).await.ok);
    let no = ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 40), "want": coins(HALF), "ends": chain.time() + HOUR})).await;
    assert_eq!((why(&no), no.reach), (OfferWhy::Short, Some(0)));
    // But not without an end: each is a question to the chain. The next try
    // knows them, and gets to the real ones.
    chain.farm(0);
    let mut ctx = SpendContext::new();
    let coin = chain.give(ben.home(), TXCH);
    let dust = (0..40).fold(Conditions::new(), |dust, n| dust.create_coin(ann.home_of(asset), 1_000_000 + n, Memos::None));
    StandardLayer::new(ben.key.public_key().derive_synthetic()).spend(&mut ctx, coin, dust).unwrap();
    chain.push(sign_spends_of(T11, &[&ben.key], ctx.take()).unwrap()).unwrap();
    chain.farm(0);
    let ann = ann.again();
    let ask = || ann.ask(&chain, serde_json::json!({"op": "make", "give": units(asset, 90), "want": coins(HALF), "ends": chain.time() + HOUR}));
    let no = ask().await;
    assert!(why(&no) == OfferWhy::Refused && no.error.unwrap().contains("only look like these units; try again"));
    let no = ask().await;
    assert_eq!((why(&no), no.reach), (OfferWhy::Short, Some(60)));
}

/// Each coin that goes into a trade costs, and a wallet has what it has. The
/// player is told the fee that it comes to, and pays no more than that.
#[tokio::test]
async fn the_player_pays_the_fee_that_they_were_shown() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint(&chain, &ann, &[6, 7]);
    chain.give(ben.home(), TXCH);
    let text = ben.make(&chain, coins(HALF), units(shares, 10)).await.text.unwrap();
    // cid has none of them: what it would be at least.
    let least = Player::new(3).check(&chain, &text).await.offer.unwrap().fee.unwrap();
    let fee = ann.check(&chain, &text).await.offer.unwrap().fee.unwrap();
    assert_eq!((least, fee), (2 * COIN_FEE + 2 * UNIT_FEE, 2 * COIN_FEE + 3 * UNIT_FEE));
    let no = ann.take_for(&chain, &text, coins(HALF), units(shares, 10), fee - 1).await;
    assert!(why(&no) == OfferWhy::Other && no.error.unwrap().contains("more than you were shown"));
    assert_eq!((chain.waiting(), ann.lease.outgoing_pending()), (0, false));
    let sent = ann.take_for(&chain, &text, coins(HALF), units(shares, 10), fee).await.sent.unwrap();
    assert_eq!((sent.fee, sent.goods), (fee, coins(HALF - fee)));
}

/// A wallet that the chain listed only a part of is not called empty, nor
/// too poor.
#[tokio::test]
async fn a_part_of_a_wallet_is_not_taken_for_all_of_it() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let asset = mint(&chain, &ann, &[50, 60]);
    chain.give(ann.home(), HALF);
    chain.give(ann.home(), TXCH);
    let none = mint(&chain, &ben, &[1]);
    chain.push(gone(&ben, &chain, none)).unwrap();
    chain.farm(0);
    chain.cut_short(&[By::Address]);
    let make = |who: &Player, give: Goods| {
        let asked = serde_json::json!({"op": "make", "give": give, "want": if give.asset.is_some() { coins(HALF) } else { units(asset, 1) }, "ends": chain.time() + HOUR, "holds": MOST_AMOUNT});
        serde_json::from_value::<OfferRequest>(asked).map(|asked| (who.again(), asked)).unwrap()
    };
    for (who, give, why_not) in [
        (&ann, units(asset, 100), Some(OfferWhy::Chain)),
        (&ann, coins(TXCH + HALF), Some(OfferWhy::Chain)),
        (&ben, units(none, 1), Some(OfferWhy::Chain)),
        // What was listed will do.
        (&ann, units(asset, 10), None),
    ] {
        let (who, asked) = make(who, give.clone());
        let now = chain.time();
        let desk = Desk { net: T11, wallet: Some(&who.key), no_wallet: &String::new, lease: &who.lease, book: &who.book, now: &move || now };
        assert_eq!(desk.answer(&chain, &asked).await.why, why_not, "{give:?}");
    }
    // Nor does anybody hear a fee that was not worked out.
    chain.cut_short(&[]);
    let text = ann.make(&chain, units(asset, 10), coins(HALF)).await.text.unwrap();
    chain.cut_short(&[By::Address]);
    assert_eq!(why(&ben.check(&chain, &text).await), OfferWhy::Chain);
}

/// What is known of an offer stands, whatever the node learns, and forgets,
/// while it looks at the others.
#[tokio::test]
async fn a_known_word_is_not_lost_while_others_are_looked_at() {
    let (chain, ann, ben, _) = a_seller_and_a_buyer();
    let asset = mint(&chain, &ann, &[10, 20]);
    let mut texts = Vec::new();
    for amount in [10, 20] {
        texts.push(ann.make(&chain, units(asset, amount), coins(HALF)).await.text.unwrap());
        assert!(ben.take_it(&chain, texts.last().unwrap()).await.ok);
    }
    chain.farm(PAID_BLOCKS);
    let known = ben.look(&chain, &texts[1]).await;
    assert_eq!(known.word, OfferWord::Paid);
    for n in 1..MAX_SETTLED {
        ben.book.settle(&OfferSeen { id: n.to_string(), ..known.clone() });
    }
    let seen = all_seen(ben.ask(&chain, serde_json::json!({"op": "look", "offers": texts})).await);
    assert_eq!(seen.iter().map(|s| s.word).collect::<Vec<_>>(), [OfferWord::Paid, OfferWord::Paid]);
}

/// 📏 The network's fee covers what each kind of trade costs to check, with
/// one coin and with as many as there can be, and the longest offer stays
/// well under the longest text that is read.
#[tokio::test]
async fn the_longest_offer_fits_well_and_every_fee_is_enough() {
    let (chain, mut ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let (theirs, ours, coins_of_ours) = (MAX_SELLER_COINS as u64, MAX_UNIT_COINS as u64, crate::chia_faucet::MAX_GIVE_INPUTS as u64);
    // (No two coins of one spend can be the same.)
    let shares = mint(&chain, &ann, &(1..=theirs).map(|n| 1_000 + n).collect::<Vec<_>>());
    let ore = mint(&chain, &ben, &(1..=ours).map(|n| 1_000 + n).collect::<Vec<_>>());
    for _ in 0..theirs {
        chain.give(ann.home(), HALF);
    }
    for _ in 0..coins_of_ours {
        chain.give(ben.home(), HALF);
    }
    let mut longest = 0;
    for (give, want) in [
        (units(shares, 1), coins(HALF / 2)),
        (units(shares, 1_000 * theirs), coins(HALF / 2)),
        (units(shares, 1), coins((coins_of_ours - 1) * HALF)),
        (units(shares, 1), units(ore, 1)),
        (units(shares, 1_000 * theirs), units(ore, 1_000 * ours)),
        (coins(HALF / 2), units(ore, 1)),
        (coins(theirs * HALF), units(ore, 1)),
        (coins(theirs * HALF), units(ore, 1_000 * ours)),
    ] {
        let text = ann.make(&chain, give.clone(), want.clone()).await.text.unwrap();
        longest = longest.max(text.len());
        let what = format!("{give:?} for {want:?}, {} letters", text.len());
        assert!(ben.check(&chain, &text).await.ok, "{what}");
        let sent = ben.again().take_it(&chain, &text).await.sent.unwrap_or_else(|| panic!("{what}"));
        let bundle = chain.drop_waiting().remove(0);
        let cost = chain.judge(&bundle).unwrap().cost;
        println!("{} letters, {} spends cost {cost}: {:.1} mojos each", text.len(), bundle.coin_spends.len(), sent.fee as f64 / cost as f64);
        assert!(sent.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{what}: {cost}");
        // Taking it back pays enough as well.
        let back = ann.again().back(&chain, &text).await.sent.unwrap();
        let cost = chain.judge(&chain.drop_waiting().remove(0)).unwrap().cost;
        assert!(back.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{what}, back: {cost}");
        ann = ann.again();
    }
    assert!((text::MAX_TEXT / 3..text::MAX_TEXT / 2).contains(&longest), "{longest}");
}

/// A chain that does not answer: nothing is said that is not known, and what
/// went out may be on its way.
#[tokio::test]
async fn a_silent_chain_is_not_taken_for_an_answer() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    chain.go_silent(true);
    assert_eq!(why(&ben.check(&chain, &text).await), OfferWhy::Chain);
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Chain);
    assert_eq!(why(&ann.back(&chain, &text).await), OfferWhy::Chain);
    assert_eq!(why(&ben.ask(&chain, serde_json::json!({"op": "look", "offers": [text]})).await), OfferWhy::Chain);
    for op in ["weigh", "make"] {
        let asked = serde_json::json!({"op": op, "give": coins(HALF), "want": units(asset, 3), "ends": chain.time() + HOUR, "holds": TXCH});
        assert_eq!(why(&ben.ask(&chain, asked).await), OfferWhy::Chain, "{op}");
    }
}

/// A take that went out unanswered may be on its way: the node says so, waits
/// for the chain's word, and starts no second one.
#[tokio::test]
async fn a_take_that_nobody_answers_may_have_gone_out() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    chain.lose_the_next_answer();
    let reply = ben.take_it(&chain, &text).await;
    assert!(reply.ok && reply.unanswered.is_some() && reply.sent.is_some(), "{reply:?}");
    assert!(ben.look(&chain, &text).await.moving);
    assert_eq!(why(&ben.take_it(&chain, &text).await), OfferWhy::Busy);
    chain.farm(0);
    assert!(ben.look(&chain, &text).await.got);
}

/// What the page asks and is told, letter for letter.
#[tokio::test]
async fn the_page_reads_every_answer() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let hex_id = hex::encode(asset);
    let told = ann.ask(&chain, serde_json::json!({"op": "weigh", "give": {"asset": hex_id, "amount": 3}, "want": {"amount": HALF}, "ends": chain.time() + HOUR})).await;
    assert_eq!(serde_json::to_string(&told).unwrap(), r#"{"op":"weigh","ok":true,"net":"testnet11","holds":100}"#);
    let reply = ann.ask(&chain, serde_json::json!({"op": "make", "give": {"asset": hex_id, "amount": 3}, "want": {"amount": HALF}, "ends": chain.time() + HOUR, "holds": 100})).await;
    let offer = reply.offer.clone().unwrap();
    let ends = chain.time() + HOUR;
    let (id, text) = (offer.id, offer.text.unwrap());
    let terms = format!(r#""give":{{"asset":"{hex_id}","amount":3}},"want":{{"amount":{HALF}}},"ends":{ends}"#);
    assert_eq!(
        serde_json::to_string(&reply).unwrap(),
        format!(r#"{{"op":"make","ok":true,"net":"testnet11","holds":100,"offer":{{"id":"{id}",{terms},"own":true,"text":"{text}"}}}}"#)
    );
    let fee = UNIT_FEE * 2 + COIN_FEE * 2;
    assert_eq!(
        serde_json::to_string(&ben.check(&chain, &text).await).unwrap(),
        format!(r#"{{"op":"check","ok":true,"net":"testnet11","offer":{{"id":"{id}",{terms},"fee":{fee}}}}}"#)
    );
    let reply = ben.take_it(&chain, &text).await;
    let coin = reply.sent.clone().unwrap().coin;
    assert_eq!(
        serde_json::to_string(&reply).unwrap(),
        format!(r#"{{"op":"take","ok":true,"net":"testnet11","sent":{{"coin":"{coin}","asset":"{hex_id}","amount":3,"fee":{fee}}}}}"#)
    );
    let asked = serde_json::json!({"op": "look", "offers": [text, "offer1nonsense"]});
    assert_eq!(
        serde_json::to_string(&ben.ask(&chain, asked.clone()).await).unwrap(),
        format!(r#"{{"op":"look","ok":true,"net":"testnet11","seen":[{{"id":"{id}","word":"open","moving":true,{terms}}},null]}}"#)
    );
    chain.farm(0);
    let height = chain.height();
    assert_eq!(
        serde_json::to_string(&ben.ask(&chain, asked).await).unwrap(),
        format!(r#"{{"op":"look","ok":true,"net":"testnet11","seen":[{{"id":"{id}","word":"landing","got":true,"height":{height},{terms}}},null]}}"#)
    );
    let no = ben.ask(&chain, serde_json::json!({"op": "sell"})).await;
    assert_eq!(serde_json::to_string(&no).unwrap(), r#"{"op":"sell","ok":false,"net":"testnet11","error":"unknown offer op \"sell\"","why":"refused"}"#);
}

/// Without a wallet an offer can be looked over all the same.
#[tokio::test]
async fn a_node_without_a_wallet_only_looks() {
    let (chain, ann, ben, asset) = a_seller_and_a_buyer();
    let text = ann.make(&chain, units(asset, 3), coins(HALF)).await.text.unwrap();
    let (lease, book) = (WalletLease::new(), Book::default());
    let desk = Desk { net: T11, wallet: None, no_wallet: &|| "turn the wallet on".into(), lease: &lease, book: &book, now: &|| 0 };
    let ask = |json: serde_json::Value| serde_json::from_value::<OfferRequest>(json).unwrap();
    let none = desk.answer(&chain, &ask(serde_json::json!({"op": "look"}))).await;
    assert_eq!((none.ok, none.error.as_deref()), (false, Some("turn the wallet on")), "not that there are none");
    let sides = serde_json::json!({"text": text, "give": units(asset, 3), "want": coins(HALF), "ends": 9});
    for (op, ok) in [("check", true), ("look", true), ("weigh", false), ("make", false), ("take", false), ("back", false)] {
        let mut asked = sides.clone();
        asked["op"] = op.into();
        if op == "look" {
            asked["offers"] = serde_json::json!([text]);
        }
        let reply = desk.answer(&chain, &ask(asked)).await;
        assert_eq!((reply.ok, reply.error.as_deref()), (ok, (!ok).then_some("turn the wallet on")), "{op}");
    }
    // What it cannot tell, whether it was us who bought, it does not keep for
    // when the wallet is on.
    assert!(ben.take_it(&chain, &text).await.ok);
    chain.farm(PAID_BLOCKS);
    for (wallet, got) in [(None, false), (Some(&ben.key), true)] {
        let seen = all_seen(Desk { wallet, ..desk }.answer(&chain, &ask(serde_json::json!({"op": "look", "offers": [text]}))).await);
        assert_eq!((seen[0].word, seen[0].got), (OfferWord::Paid, got));
    }
}

// ── Stories ──────────────────────────────────────────────────────────────────

/// How many stories are told at every run of the tests.
const STORIES: u64 = 4;

/// Whatever happens, everybody gets what was agreed.
#[tokio::test]
async fn whatever_happens_everybody_gets_what_was_agreed() {
    let mut sold = 0;
    for seed in 0..STORIES {
        sold += story(seed).await;
    }
    assert!(sold >= 2 * STORIES, "{sold} offers were sold");
}

/// Four players make, take and take back offers of two kinds of units and
/// test coins at random, some of them at the same time, some spends get lost,
/// computers are started again, the latest blocks are undone. In the end
/// everybody has exactly what the offers that were paid say, less the fees
/// that they were told, and all nodes say the same of every offer. How many
/// were sold.
async fn story(seed: u64) -> u64 {
    use rand::{rngs::StdRng, seq::SliceRandom, Rng, SeedableRng};
    let mut sold = 0;
    let mut dice = StdRng::seed_from_u64(seed);
    let chain = Ledger::new();
    let mut players: Vec<Player> = (1..=4).map(Player::new).collect();
    let folders: Vec<Folder> = players.iter().map(|_| Folder::new()).collect();
    for (player, folder) in players.iter().zip(&folders) {
        player.book.restore(&folder.file(), &player.lease);
    }
    let kinds = [0, 1].map(|n| {
        let shares: Vec<(&Player, u64)> = players.iter().flat_map(|p| [(p, 20 + n), (p, 40 + n)]).collect();
        mint_for(&chain, &players[n as usize], &shares, None)[0].info.asset_id
    });
    for player in &players {
        for part in 1..=4 {
            chain.give(player.home(), part * TXCH);
        }
    }
    // (What everybody begins with is not undone.)
    chain.farm(PAID_BLOCKS);
    // What a player has: test coins, and units of both kinds.
    let purse = |who: &Player| [chain.held(who.home()), chain.held(who.home_of(kinds[0])), chain.held(who.home_of(kinds[1]))].map(i128::from);
    let mut due: Vec<[i128; 3]> = players.iter().map(purse).collect();
    // (Who made it, its text, and what each buyer who tried was told.)
    let mut offers: Vec<(usize, String, Vec<(usize, OfferSent)>)> = Vec::new();
    let mut backs: Vec<(usize, usize, OfferSent)> = Vec::new();
    let mut unsent: Vec<SpendBundle> = Vec::new();
    for _ in 0..40 {
        let who = dice.gen_range(0..players.len());
        let goods = |dice: &mut StdRng| match dice.gen_range(0..4) {
            0 => units(kinds[0], dice.gen_range(1..40)),
            1 => units(kinds[1], dice.gen_range(1..40)),
            _ => coins(dice.gen_range(1..20) * TXCH / 10),
        };
        match dice.gen_range(0..13) {
            0..=2 => {
                let (give, want) = (goods(&mut dice), goods(&mut dice));
                let ends = chain.time() + dice.gen_range(2 * LEAST_OFFER_SECS..HOUR);
                let ask = |op: &str, holds: u64| players[who].ask(&chain, serde_json::json!({"op": op, "give": give, "want": want, "ends": ends, "holds": holds}));
                let told = ask("weigh", 0).await;
                let reply = ask("make", told.holds.unwrap_or(0)).await;
                assert_eq!((told.ok, told.why, told.holds, told.error), (reply.ok, reply.why, reply.holds, reply.error), "seed {seed}");
                if let Some(offer) = reply.offer {
                    offers.push((who, offer.text.unwrap(), Vec::new()));
                }
            }
            3..=7 => {
                // Mostly one of the latest.
                let latest = offers.len().saturating_sub(4);
                let Some((maker, text, takers)) = offers[latest..].choose_mut(&mut dice) else { continue };
                // Now and then nobody else has heard of it yet.
                if dice.gen_bool(0.3) {
                    unsent.append(&mut chain.drop_waiting());
                }
                let reply = players[who].take_it(&chain, text).await;
                if let Some(sent) = reply.sent {
                    assert_ne!(who, *maker);
                    takers.push((who, sent));
                }
            }
            8 => {
                let Some(at) = (!offers.is_empty()).then(|| dice.gen_range(0..offers.len())) else { continue };
                if let Some(sent) = players[who].back(&chain, &offers[at].1).await.sent {
                    assert_eq!(who, offers[at].0);
                    backs.push((at, who, sent));
                }
            }
            9 => {
                let (path, again) = (folders[who].file(), players[who].again());
                // (The lease has a file of its own, which other tests are
                // about: what waits here is waited for.)
                if players[who].lease.outgoing_pending() {
                    continue;
                }
                again.book.restore(&path, &again.lease);
                players[who] = again;
            }
            10 => chain.undo(dice.gen_range(1..=PAID_BLOCKS), dice.gen_bool(0.5)),
            _ => {
                for bundle in unsent.drain(..) {
                    chain.jump_the_queue(bundle);
                }
                chain.farm(dice.gen_range(0..4));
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
    assert!(players.iter().all(|player| !player.lease.outgoing_pending()), "seed {seed}: nothing is waited for any more");
    let is_there = |sent: &OfferSent| chain.knows(crate::chia_resolve::parse_hex32(&sent.coin).unwrap());
    let column = |goods: &Goods| goods.asset.as_ref().map_or(0, |id| 1 + kinds.iter().position(|k| hex::encode(k) == *id).unwrap());
    for (at, (maker, text, takers)) in offers.iter().enumerate() {
        let mut words = Vec::new();
        let mut got = Vec::new();
        for (who, player) in players.iter().enumerate() {
            let seen = player.look(&chain, text).await;
            got.extend(seen.got.then_some(who));
            words.push(seen.word);
        }
        assert!(words.iter().all(|w| *w == words[0]), "seed {seed}: {words:?}");
        let terms = Offered::read(text).unwrap().terms();
        if words[0] == OfferWord::Paid {
            sold += 1;
            let [buyer] = got[..] else { panic!("seed {seed}: one buyer, not {got:?}") };
            let (_, sent) = takers.iter().find(|(who, sent)| *who == buyer && is_there(sent)).unwrap();
            due[*maker][column(&terms.give)] -= i128::from(terms.give.amount);
            due[*maker][column(&terms.want)] += i128::from(terms.want.amount);
            due[buyer][column(&terms.give)] += i128::from(terms.give.amount);
            due[buyer][column(&terms.want)] -= i128::from(terms.want.amount);
            due[buyer][0] -= i128::from(sent.fee);
        } else {
            assert!(got.is_empty());
            // (Its coins came out of a block that was undone, for good.)
            let is_lost = !Offered::read(text).unwrap().coins.iter().all(|coin| chain.knows(coin.coin_id()));
            assert!(matches!((words[0], is_lost), (OfferWord::Back | OfferWord::Ended, false) | (OfferWord::Unknown, true)), "seed {seed}: {words:?}");
            // Taken back on the chain, that costs its fee.
            if let Some((_, who, sent)) = backs.iter().find(|(of, _, sent)| *of == at && is_there(sent)) {
                due[*who][0] -= i128::from(sent.fee);
            }
        }
    }
    for (who, player) in players.iter().enumerate() {
        assert_eq!(purse(player), due[who], "seed {seed}: player {who}");
    }
    sold
}
