//! A company's shares on a chain that checks what it is sent
//! (chia_offer/ledger.rs), and every way to cheat with them that came to
//! mind.

use std::collections::HashMap;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chia_protocol::{Bytes, Bytes32, Coin, SpendBundle};
use chia_puzzle_types::cat::GenesisByCoinIdTailArgs;
use chia_puzzle_types::offer::{NotarizedPayment, Payment, SettlementPaymentsSolution};
use chia_puzzle_types::standard::StandardSolution;
use chia_puzzle_types::{DeriveSynthetic, Memos};
use chia_sdk_driver::{AssetInfo, Cat, CatInfo, CatSpend, Layer, Puzzle, RequestedPayments, SettlementLayer, Spend, SpendContext, SpendWithConditions, StandardLayer};
use chia_sdk_types::conditions::RunCatTail;
use chia_sdk_types::puzzles::{P2OneOfManySolution, PartialOfferSolution};
use chia_sdk_types::{Condition, Conditions};
use clvm_traits::clvm_quote;
use clvm_utils::ToTreeHash;
use clvmr::NodePtr;
use serde_json::{json, Value};

use super::desk::{Seen, Shares, MOST_MARKS, MOST_SALES, MOST_SPENDS};
use super::founding::{made_by, Making, ALL_UNITS};
use super::marks::{under_code, under_company, under_line, COMPANYS, MARKS_FEE, MARKS_LIE_AT, OTHERS};
use super::*;
use crate::chia_chain::ChainAccess;
use crate::chia_offer::desk::Desk;
use crate::chia_offer::form::{counter, units_of, COIN_FEE, UNIT_FEE};
use crate::chia_offer::ledger::{By, Ledger};
use crate::chia_offer::parts_tests::own_coin;
use crate::chia_offer::tests::{told, with_more, Player};
use crate::chia_offer::{MOST_AMOUNT, PAID_BLOCKS};
use crate::chia_pay::PAY_WINDOW_BLOCKS;
use crate::chia_publish::sign_spends_of;

const T11: ChiaNet = ChiaNet::Testnet11;
const TXCH: u64 = 1_000_000_000_000;

/// A player's node: the wallet, and what this run has read.
struct Node {
    of: Player,
    seen: Seen,
}

impl Node {
    fn new(seed: u8) -> Self {
        Self { of: Player::new(seed), seen: Seen::default() }
    }

    /// One whose wallet holds `amount` mojos in one coin.
    fn with(chain: &Ledger, seed: u8, amount: u64) -> Self {
        let node = Self::new(seed);
        chain.give(node.of.home(), amount);
        node
    }

    fn home(&self) -> String {
        hex::encode(self.of.home())
    }

    async fn ask(&self, chain: &Ledger, json: Value) -> SharesReply {
        self.ask_with(chain, Some(&self.of.key), json).await
    }

    async fn ask_with(&self, chain: &Ledger, wallet: Option<&chia_bls::SecretKey>, json: Value) -> SharesReply {
        let req: SharesRequest = serde_json::from_value(json).unwrap();
        let now = chain.time();
        let desk = Desk { net: T11, wallet, no_wallet: &|| "no wallet".into(), lease: &self.of.lease, book: &self.of.book, now: &move || now };
        Shares { desk, seen: &self.seen }.answer(chain, &req).await
    }

    async fn found(&self, chain: &Ledger, way: &Way) -> SharesReply {
        self.ask(chain, way.ask("found")).await
    }

    async fn founded(&self, chain: &Ledger, way: &Way) -> SharesReply {
        let mut asked = way.ask("founded");
        asked["sig"] = json!(""); // (nobody but the founder has that)
        let reply = self.ask(chain, asked).await;
        assert!(reply.ok, "{reply:?}");
        reply
    }
}

/// A player's key and signature under a line of a company's book, as the page
/// signs it for the chain. (`by` stands for the player.)
fn word(by: u8, company: [u8; 32], line: [u8; 32]) -> ([u8; 32], [u8; 64]) {
    let key = iroh::SecretKey::from_bytes(&[by; 32]);
    let text = format!("ssf-company-mark:v1\ntestnet11\n{}\n{}", URL_SAFE_NO_PAD.encode(company), URL_SAFE_NO_PAD.encode(line));
    (*key.public().as_bytes(), key.sign(text.as_bytes()).to_bytes())
}

/// A founding as a company's book has it.
#[derive(Clone)]
struct Way {
    company: [u8; 32],
    line: [u8; 32],
    by: u8,
    code: &'static str,
    hands: Vec<(String, u64)>,
}

impl Way {
    fn of(company: u8, code: &'static str, hands: &[(&Node, u64)]) -> Self {
        Self { company: [company; 32], line: [company + 100; 32], by: company, code, hands: hands.iter().map(|(who, shares)| (who.home(), *shares)).collect() }
    }

    fn ask(&self, op: &str) -> Value {
        let hands: Vec<Value> = self.hands.iter().map(|(to, shares)| json!({"to": to, "shares": shares})).collect();
        let (by, sig) = word(self.by, self.company, self.line);
        json!({
            "op": op, "company": URL_SAFE_NO_PAD.encode(self.company), "line": URL_SAFE_NO_PAD.encode(self.line), "by": URL_SAFE_NO_PAD.encode(by),
            "sig": URL_SAFE_NO_PAD.encode(sig), "code": self.code, "hands": hands, "fee": TXCH
        })
    }

    /// What the company's mark says.
    fn says(&self) -> Vec<Vec<u8>> {
        let (_, sig) = word(self.by, self.company, self.line);
        vec![under_company(T11, Bytes32::new(self.company)).to_vec(), self.line.to_vec(), sig.to_vec()]
    }
}

fn why(reply: &SharesReply) -> OfferWhy {
    assert!(!reply.ok, "{reply:?}");
    assert!(reply.error.as_ref().is_some_and(|words| !words.is_empty()));
    reply.why.unwrap()
}

/// How many units a Chia wallet finds that looks for what is there for the
/// address of `node`: it knows no company.
async fn shown(chain: &Ledger, node: &Node) -> u64 {
    let home = node.of.home();
    chain.coin_records_by_hint(home, None, false, None).await.unwrap().records.iter().filter(|r| r.coin.puzzle_hash != home).map(|r| r.coin.amount).sum()
}

/// From the founder's click to the shares in both wallets: the cost is the
/// one that was shown, and everybody who knows the company or its short name
/// finds the same shares.
#[tokio::test]
async fn a_company_gets_its_hundred_shares() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::new(2), Node::new(3));
    let larger = chain.give(ann.of.home(), 3 * TXCH);
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);

    let cost = ann.ask(&chain, way.ask("check")).await.cost.unwrap();
    assert_eq!(cost.total, 100_000 + 3 + cost.fee);
    assert_eq!(chain.waiting(), 0, "nothing has gone to the chain");
    let sent = ann.found(&chain, &way).await.sent.unwrap();
    assert_eq!((sent.amount, sent.fee), (100_000, cost.fee));
    let reply = cid.founded(&chain, &way).await;
    assert_eq!((reply.founding, reply.first), (None, None), "on its way is not there");
    assert_eq!(why(&ann.found(&chain, &way).await), OfferWhy::Busy, "once is enough");

    chain.farm(0);
    let shares = Founding { asset: sent.asset.clone(), height: chain.height(), at: chain.time() };
    for node in [&ann, &ben, &cid] {
        let reply = node.founded(&chain, &way).await;
        assert_eq!((reply.height, reply.founding, reply.first), (Some(chain.height()), Some(shares.clone()), Some(shares.clone())));
        assert_eq!(node.ask(&chain, json!({"op": "code", "code": "ACME"})).await.first, Some(shares.clone()));
        assert_eq!(node.ask(&chain, json!({"op": "code", "code": "ACMF"})).await.first, None);
    }
    for (node, units) in [(&ann, 60_000), (&ben, 40_000), (&cid, 0)] {
        let reply = node.ask(&chain, json!({"op": "have", "assets": [&sent.asset]})).await;
        assert_eq!((reply.home, reply.have), (Some(node.home()), Some(vec![Holding { units, free: units }])));
        assert_eq!(shown(&chain, node).await, units, "any other Chia wallet finds them, too");
    }
    let held = cid.ask(&chain, json!({"op": "held", "asset": &sent.asset, "homes": [cid.home(), ben.home(), ann.home()]})).await;
    assert_eq!((held.height, held.held), (Some(chain.height()), Some(vec![0, 40_000, 60_000])));
    assert_eq!(chain.held(ann.of.home()), 4 * TXCH - cost.total);
    assert!(chain.unspent(ann.of.home()).contains(&larger), "made out of the smallest coin that does");

    let again = ann.found(&chain, &way).await;
    assert_eq!((why(&again), again.error.as_deref()), (OfferWhy::Refused, Some("the shares of this company are made already")));
    chain.fall_behind(By::Hint, 1);
    assert_eq!(why(&cid.ask(&chain, way.ask("founded")).await), OfferWhy::Chain, "nodes that have not heard of it don't say that there is none");
}

/// Two companies of one founder can't have one short name, not even while the
/// first is on its way.
#[tokio::test]
async fn a_founder_does_not_pay_for_a_name_twice() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    chain.give(ann.of.home(), TXCH);
    assert!(ann.found(&chain, &Way::of(1, "ACME", &[(&ann, 100)])).await.ok);
    let second = Way::of(2, "ACME", &[(&ann, 100)]);
    assert_eq!(why(&ann.found(&chain, &second).await), OfferWhy::Busy);
    chain.farm(0);
    assert_eq!(why(&ann.found(&chain, &second).await), OfferWhy::Taken);
    assert!(ann.found(&chain, &Way { code: "OTHER", ..second }).await.ok);
}

/// A founding put together by hand. As it stands it is one that every node
/// takes; each cheat below changes one thing about it.
struct ByHand {
    /// What the coin with all units holds, None for no such coin, and what it
    /// hands out.
    units: Option<u64>,
    hands: Vec<(Bytes32, u64)>,
    /// Whoever knows what this stands for can take the units back.
    hidden: Option<Bytes32>,
    /// The founder's key can make more of them at any time.
    endless: bool,
    /// How many more units come out of the same coin, to the founder, in a
    /// spend of their own that can wait.
    aside: u64,
    /// How many more units that coin holds than it hands out. The first
    /// holder, who is the founder, spends theirs along with it, and they come
    /// out there: what goes in and what comes out is only the same over all
    /// coins of units that are spent together.
    within: i64,
    /// The founder's coin is no plain wallet's. Where the owner of one would
    /// sign, everything stands but what lies aside.
    masked: bool,
    /// The two marks: where they lie, what is in them, and what they say.
    company: Option<Mark>,
    code: Option<Mark>,
    /// A coin of 3 mojos beside them, which says what the company's does.
    third: bool,
    /// Somebody who gets a mojo of the founder's coin.
    tip: Option<Bytes32>,
    /// Where what is left of that coin goes, if not back to its address, and
    /// what it is filed under.
    rest: (Option<Bytes32>, Option<Bytes32>),
    /// One more thing in it that comes to nothing, by what it begins with.
    remark: Option<Vec<u8>>,
    /// What the founder signs is not written out: it has to be worked out.
    worked_out: bool,
}

type Mark = (Bytes32, u64, Vec<Vec<u8>>);

/// A program that gives back the last of the three things that a plain
/// wallet's coin is spent with.
const MASK: u8 = 11;

impl ByHand {
    fn of(way: &Way) -> Self {
        Self {
            units: Some(ALL_UNITS),
            hands: way.hands.iter().map(|(to, shares)| (crate::chia_resolve::parse_hex32(to).unwrap(), shares * UNITS)).collect(),
            hidden: None,
            endless: false,
            aside: 0,
            within: 0,
            masked: false,
            company: Some((MARKS_LIE_AT, COMPANYS, way.says())),
            code: Some((MARKS_LIE_AT, OTHERS, vec![under_code(T11, way.code).to_vec(), way.code.as_bytes().to_vec()])),
            third: false,
            tip: None,
            rest: (None, None),
            remark: None,
            worked_out: false,
        }
    }

    /// All of it signed, out of a new coin of `by`'s: what makes the shares,
    /// what makes those aside, and that coin.
    fn signed(self, chain: &Ledger, by: &Player) -> (SpendBundle, SpendBundle, Coin) {
        let coin = chain.give(if self.masked { MASK.tree_hash().into() } else { by.home() }, TXCH);
        let (bundle, aside) = self.signed_out_of(coin, chain, by);
        (bundle, aside, coin)
    }

    fn signed_out_of(self, coin: Coin, chain: &Ledger, by: &Player) -> (SpendBundle, SpendBundle) {
        let key = StandardLayer::new(by.key.public_key().derive_synthetic());
        let mut waits = SpendContext::new();
        let mut hides = Conditions::new();
        if self.aside > 0 {
            let out = Conditions::new().create_coin(by.home(), self.aside, Memos::None);
            hides = Cat::single_issuance(&mut waits, coin.coin_id(), None, self.aside, out).unwrap().0;
            key.spend(&mut waits, chain.give(by.home(), 10 * COIN_FEE), Conditions::new().reserve_fee(10 * COIN_FEE)).unwrap();
        }
        let mut ctx = SpendContext::new();
        let (rest_to, under) = self.rest;
        let filed = under.map_or(Memos::None, |under| ctx.hint(under).unwrap());
        let mut does = Conditions::new().create_coin(rest_to.unwrap_or(coin.puzzle_hash), TXCH / 2, filed);
        if let Some(units) = self.units {
            let mut out = Conditions::new();
            for (to, units) in &self.hands {
                out = out.create_coin(*to, *units, ctx.hint(*to).unwrap());
            }
            let made = if self.within != 0 {
                let tail = ctx.curry(GenesisByCoinIdTailArgs::new(coin.coin_id())).unwrap();
                let hands_out = ctx.delegated_spend(out.with(RunCatTail::new(tail, NodePtr::NIL))).unwrap();
                let info = CatInfo::new(made_by(coin.coin_id()), None, ctx.tree_hash(hands_out.puzzle).into());
                let all = Cat::new(Coin::new(coin.coin_id(), info.puzzle_hash().into(), units.checked_add_signed(self.within).unwrap()), None, info);
                let first = all.child(by.home(), self.hands[0].1);
                let grows = Conditions::new().create_coin(by.home(), first.coin.amount.checked_add_signed(self.within).unwrap(), Memos::None);
                let grows = key.spend_with_conditions(&mut ctx, grows).unwrap();
                Cat::spend_all(&mut ctx, &[CatSpend::new(all, hands_out), CatSpend::new(first, grows)]).unwrap();
                Conditions::new().create_coin(all.coin.puzzle_hash, all.coin.amount, Memos::None)
            } else if self.endless {
                Cat::multi_issuance(&mut ctx, coin.coin_id(), by.key.public_key().derive_synthetic(), self.hidden, units, out).unwrap().0
            } else {
                Cat::single_issuance(&mut ctx, coin.coin_id(), self.hidden, units, out).unwrap().0
            };
            does = does.extend(made);
        }
        let third = self.company.clone().filter(|_| self.third).map(|(to, _, says)| (to, 3, says));
        for (to, amount, says) in self.company.into_iter().chain(self.code).chain(third) {
            let says: Vec<Bytes> = says.into_iter().map(Bytes::new).collect();
            does = does.create_coin(to, amount, ctx.memos(&says).unwrap());
        }
        if let Some(to) = self.tip {
            does = does.create_coin(to, 1, Memos::None);
        }
        if let Some(begins) = self.remark {
            does = does.with(Condition::Other(ctx.alloc(&vec![Bytes::new(begins)]).unwrap()));
        }
        if self.masked {
            let solution = StandardSolution { original_public_key: None, delegated_puzzle: clvm_quote!(does.clone()), solution: hides.extend(does) };
            let (mask, solution) = (ctx.alloc(&MASK).unwrap(), ctx.alloc(&solution).unwrap());
            ctx.spend(coin, Spend::new(mask, solution)).unwrap();
        } else if self.worked_out {
            // A program that comes to the same: (a (q . (q . conditions)) 1),
            // run with nothing.
            let program = ctx.alloc(&(2, (clvm_quote!(clvm_quote!(does)), (1, ())))).unwrap();
            let nil = ctx.alloc(&()).unwrap();
            let spend = key.delegated_inner_spend(&mut ctx, Spend::new(program, nil)).unwrap();
            ctx.spend(coin, spend).unwrap();
        } else {
            key.spend(&mut ctx, coin, hides.extend(does)).unwrap();
        }
        (sign_spends_of(T11, &[&by.key], ctx.take()).unwrap(), sign_spends_of(T11, &[&by.key], waits.take()).unwrap())
    }

    /// The same in a block, and what makes those aside.
    fn founded(self, chain: &Ledger, by: &Player) -> (Bytes32, SpendBundle) {
        let (bundle, aside, coin) = self.signed(chain, by);
        chain.push(bundle).expect("the chain takes it");
        chain.farm(0);
        (made_by(coin.coin_id()), aside)
    }
}

/// Each of these is on the chain, and nobody takes it for a founding: its
/// company has no shares by it, and its short name stays free for the next.
#[tokio::test]
async fn a_false_founding_is_no_founding() {
    let stranger = Bytes32::new([0x55; 32]);
    let cheats: Vec<(&str, Box<dyn Fn(&mut ByHand)>)> = vec![
        ("900 more shares lie aside, unspent", Box::new(|f| f.aside = 900 * UNITS)),
        ("900 more lie aside, and the founder's coin does not show it", Box::new(|f| (f.masked, f.aside) = (true, 900 * UNITS))),
        ("900 more come out of the founder's part of them", Box::new(|f| f.within = 900 * 1_000)),
        ("60 of the founder's 120 come to nothing", Box::new(|f| (f.units, f.hands[0].1, f.within) = (Some(160 * UNITS), 120 * UNITS, -60 * 1_000))),
        ("somebody gets a coin that nobody was told of", Box::new(move |f| f.tip = Some(stranger))),
        ("there are 1000 shares", Box::new(|f| (f.units, f.hands) = (Some(10 * ALL_UNITS), f.hands.iter().map(|(to, units)| (*to, units * 10)).collect()))),
        ("there are 99", Box::new(|f| (f.units, f.hands[0].1) = (Some(ALL_UNITS - UNITS), f.hands[0].1 - UNITS))),
        ("somebody has half a share", Box::new(|f| (f.hands[0].1, f.hands[1].1) = (f.hands[0].1 - 500, f.hands[1].1 + 500))),
        ("the founder can take them back", Box::new(move |f| f.hidden = Some(stranger))),
        ("the founder can make more of them", Box::new(|f| f.endless = true)),
        ("there are marks and no shares", Box::new(|f| f.units = None)),
        ("no mark names the company", Box::new(|f| f.company = None)),
        ("no mark names the short name", Box::new(|f| f.code = None)),
        ("the company's mark says nothing", Box::new(|f| f.company.as_mut().unwrap().2.truncate(1))),
        ("the company's mark names half a line", Box::new(|f| f.company.as_mut().unwrap().2[1].truncate(16))),
        ("nobody signed the company's mark", Box::new(|f| f.company.as_mut().unwrap().2.truncate(2))),
        ("the company's mark says more", Box::new(|f| f.company.as_mut().unwrap().2.push(vec![1]))),
        ("the short name's mark says another", Box::new(|f| f.code.as_mut().unwrap().2[1] = b"ACMF".to_vec())),
        ("the short name's mark is filed under another", Box::new(|f| f.code.as_mut().unwrap().2[0] = under_code(T11, "ACMF").to_vec())),
        ("the short name's mark says it in small letters", Box::new(|f| f.code.as_mut().unwrap().2[1] = b"acme".to_vec())),
        ("the company's mark holds more", Box::new(|f| f.company.as_mut().unwrap().1 = 3)),
        ("the short name's mark holds more", Box::new(|f| f.code.as_mut().unwrap().1 = 5)),
        ("a third mark lies beside them", Box::new(|f| f.third = true)),
        ("the company's mark lies where somebody can move it", Box::new(move |f| f.company.as_mut().unwrap().0 = stranger)),
        ("the marks lie where somebody can move them", Box::new(move |f| (f.company.as_mut().unwrap().0, f.code.as_mut().unwrap().0) = (stranger, stranger))),
        ("what the founder signed has to be worked out", Box::new(|f| f.worked_out = true)),
    ];
    for (what, cheat) in cheats {
        let chain = Ledger::new();
        let (ann, ben) = (Node::new(1), Node::with(&chain, 2, TXCH));
        let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
        let mut false_one = ByHand::of(&way);
        cheat(&mut false_one);
        false_one.founded(&chain, &ann.of);
        let reply = ben.founded(&chain, &way).await;
        assert_eq!((reply.founding, reply.first), (None, None), "{what}");
        // The next one to found the company by that line has it.
        let sent = ben.found(&chain, &way).await.sent.unwrap_or_else(|| panic!("{what}"));
        chain.farm(0);
        let reply = ann.founded(&chain, &way).await;
        assert_eq!((reply.founding.map(|f| f.asset), reply.first.map(|f| f.asset)), (Some(sent.asset.clone()), Some(sent.asset)), "{what}");
    }
}

/// The founder's coin makes the units and the marks in one block, and the
/// units are handed out in a later one, or never.
#[tokio::test]
async fn a_founding_in_two_halves_is_none() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::new(1), Node::with(&chain, 2, TXCH));
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
    let (bundle, _, coin) = ByHand::of(&way).signed(&chain, &ann.of);
    let (marks, mut hands): (Vec<_>, Vec<_>) = bundle.coin_spends.into_iter().partition(|spend| spend.coin == coin);
    // (Another coin of the founder's pays for the second half.)
    let mut ctx = SpendContext::new();
    let key = StandardLayer::new(ann.of.key.public_key().derive_synthetic());
    key.spend(&mut ctx, chain.give(ann.of.home(), 10 * COIN_FEE), Conditions::new().reserve_fee(10 * COIN_FEE)).unwrap();
    hands.extend(ctx.take());
    for half in [SpendBundle::new(marks, bundle.aggregated_signature), sign_spends_of(T11, &[&ann.of.key], hands).unwrap()] {
        chain.push(half).expect("the chain takes it");
        chain.farm(0);
        let reply = ben.founded(&chain, &way).await;
        assert_eq!((reply.ok, reply.founding, reply.first), (true, None, None));
    }
    assert!(ben.found(&chain, &way).await.ok, "the name is free");
}

/// The test above would show nothing if what it starts from were no founding.
/// And what the 900 are: shares like all others, for whoever looks at the
/// units alone.
#[tokio::test]
async fn hidden_shares_are_real_ones_that_come_out_later() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::new(1), Node::new(2));
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
    let (asset, _) = ByHand::of(&way).founded(&chain, &ann.of);
    assert_eq!(ben.founded(&chain, &way).await.founding.map(|f| f.asset), Some(hex::encode(asset)));

    let way = Way::of(2, "OTHER", &[(&ann, 60), (&ben, 40)]);
    let (asset, aside) = ByHand { aside: 900 * UNITS, ..ByHand::of(&way) }.founded(&chain, &ann.of);
    assert_eq!(chain.held(ann.of.home_of(asset)), 60 * UNITS);
    chain.farm(1_000);
    chain.push(aside).expect("the chain takes these as well, whenever they come");
    chain.farm(0);
    assert_eq!(chain.held(ann.of.home_of(asset)), 960 * UNITS);
    assert_eq!(ben.founded(&chain, &way).await.founding, None);

    // Another way to the same: the coin with all units holds 1000 shares and
    // hands out 100, and the founder's 60 become 960 in the same block.
    let way = Way::of(3, "THIRD", &[(&ann, 60), (&ben, 40)]);
    let (asset, _) = ByHand { within: 900 * 1_000, ..ByHand::of(&way) }.founded(&chain, &ann.of);
    assert_eq!((chain.held(ann.of.home_of(asset)), chain.held(ben.of.home_of(asset))), (960 * UNITS, 40 * UNITS));
    assert_eq!(ben.founded(&chain, &way).await.founding, None);
}

/// A second set for the same company, and a second company with the same short
/// name: the one that was there first stays what it is, for everybody.
#[tokio::test]
async fn the_first_founding_has_the_company_and_the_name() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::with(&chain, 2, TXCH), Node::new(3));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let first = ann.found(&chain, &way).await.sent.unwrap().asset;
    chain.farm(3);

    let (second, _) = ByHand::of(&way).founded(&chain, &ann.of);
    assert_ne!(hex::encode(second), first, "a set of its own");
    let reply = cid.founded(&chain, &way).await;
    assert_eq!((reply.founding.map(|f| f.asset), reply.first.map(|f| f.asset)), (Some(first.clone()), Some(first.clone())));

    let copy = Way::of(2, "ACME", &[(&ben, 100)]);
    for op in ["check", "found"] {
        assert_eq!(why(&ben.ask(&chain, copy.ask(op)).await), OfferWhy::Taken);
    }
    let (copycat, _) = ByHand::of(&copy).founded(&chain, &ben.of);
    let reply = cid.founded(&chain, &copy).await;
    assert_eq!((reply.founding.map(|f| f.asset), reply.first.map(|f| f.asset)), (Some(hex::encode(copycat)), Some(first)), "its shares are its own, and the name is not");
}

/// Two foundings under one name in one block: everybody comes to the same
/// answer, whichever they heard of first.
#[tokio::test]
async fn of_two_in_one_block_everybody_names_the_same() {
    for seed in 0..8 {
        let chain = Ledger::new();
        for _ in 0..seed {
            chain.give(Bytes32::new([9; 32]), 1);
        }
        let (ann, ben, cid) = (Node::new(1), Node::new(2), Node::new(3));
        let ways = [Way::of(1, "ACME", &[(&ann, 100)]), Way::of(2, "ACME", &[(&ben, 100)])];
        let made: Vec<(SpendBundle, Bytes32)> = [(&ways[0], &ann), (&ways[1], &ben)]
            .into_iter()
            .map(|(way, by)| {
                let (bundle, _, coin) = ByHand::of(way).signed(&chain, &by.of);
                (bundle, coin.coin_id())
            })
            .collect();
        for (bundle, _) in &made {
            chain.push(bundle.clone()).unwrap();
        }
        chain.farm(0);
        let lower = made.iter().map(|(_, id)| *id).min().unwrap();
        for way in &ways {
            assert_eq!(cid.founded(&chain, way).await.first.unwrap().asset, hex::encode(made_by(lower)));
        }
    }
}

/// A founding that does something else than the company's book says is none of
/// that company's, however well it is made: other holders, another line,
/// another short name.
#[tokio::test]
async fn a_founding_counts_only_as_the_book_has_it() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::with(&chain, 2, TXCH), Node::new(3));
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
    let others = [
        Way { hands: vec![(ben.home(), 100)], ..way.clone() },
        Way { hands: vec![(ann.home(), 59), (ben.home(), 41)], ..way.clone() },
        Way { line: [9; 32], ..way.clone() },
        Way { by: 9, ..way.clone() },
        Way { code: "ACMF", ..way.clone() },
        Way { company: [9; 32], ..way.clone() },
    ];
    for other in &others {
        let (made, _) = ByHand::of(other).founded(&chain, &ben.of);
        assert_eq!(cid.founded(&chain, other).await.founding.map(|f| f.asset), Some(hex::encode(made)));
        assert_eq!(cid.founded(&chain, &way).await.founding, None);
    }
    // Another company's that is filed under this one as well.
    let strays = ByHand { rest: (None, Some(under_company(T11, Bytes32::new(way.company)))), ..ByHand::of(&Way { company: [8; 32], ..way.clone() }) };
    strays.founded(&chain, &ben.of);
    assert_eq!(cid.founded(&chain, &way).await.founding, None);
    // The same holders in another order are the same holders.
    let turned = Way { hands: way.hands.iter().rev().cloned().collect(), ..way.clone() };
    let (made, _) = ByHand::of(&turned).founded(&chain, &ben.of);
    assert_eq!(cid.founded(&chain, &way).await.founding.map(|f| f.asset), Some(hex::encode(made)), "whoever sent it");
}

/// What this node does not know may be anything: a founding with such a thing
/// in it is none. (Full nodes do not pass one on, but whoever farms a block
/// can put one in.)
#[test]
fn a_founding_that_says_something_unknown_is_none() {
    let chain = Ledger::new();
    let ann = Node::new(1);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    for (known, says) in [(true, &[1u8][..]), (false, &[127]), (false, &[1, 0])] {
        let (bundle, _, coin) = ByHand { remark: Some(says.to_vec()), ..ByHand::of(&way) }.signed(&chain, &ann.of);
        let spend = bundle.coin_spends.iter().find(|s| s.coin == coin).unwrap();
        let spend = crate::chia_chain::PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() };
        assert_eq!(Making::read(T11, coin, &spend).is_some(), known, "{says:?}");
    }
}

/// Anybody can leave marks under a name before somebody founds a company by
/// it. They cost the reader a while, not the answer: what was read once and
/// lies deep is not read again.
#[tokio::test]
async fn a_flood_of_marks_only_takes_longer() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::new(2), Node::new(3));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let many = MOST_MARKS + 5;
    for _ in 0..many {
        let (bundle, _, _) = ByHand { units: None, ..ByHand::of(&way) }.signed(&chain, &ben.of);
        chain.push(bundle).unwrap();
    }
    chain.farm(0);
    let say_wait = |reply: SharesReply| {
        assert_eq!(why(&reply), OfferWhy::Chain);
        assert!(reply.error.unwrap().contains("try again"));
    };
    say_wait(ann.found(&chain, &way).await);
    say_wait(ann.found(&chain, &way).await); // not deep yet, so read again
    chain.farm(40);
    say_wait(ann.found(&chain, &way).await);
    let sent = ann.found(&chain, &way).await.sent.expect("all read by now");
    chain.farm(0);
    say_wait(cid.ask(&chain, way.ask("founded")).await);
    assert_eq!(cid.founded(&chain, &way).await.founding.map(|f| f.asset), Some(sent.asset));
    chain.farm(40);
    for _ in 0..2 {
        let asked = chain.asked();
        cid.founded(&chain, &way).await;
        assert!(chain.asked() - asked <= 2, "the founding itself, once");
    }
    let asked = chain.asked();
    cid.founded(&chain, &way).await;
    assert_eq!(chain.asked(), asked, "and then nothing");
}

/// Whose the shares were at any block, and what does not count: coins that
/// only look like units, and less than a share.
#[tokio::test]
async fn whoever_held_the_shares_after_a_block_did() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::new(2), Node::new(3));
    let asset = ann.found(&chain, &Way::of(1, "ACME", &[(&ann, 100)])).await.sent.unwrap().asset;
    let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
    let homes = [ann.home(), ben.home(), cid.home()];
    let held = |at: Option<u32>| cid.ask(&chain, json!({"op": "held", "asset": &asset, "homes": &homes, "at": at}));
    chain.farm(3);
    let start = chain.height();
    assert_eq!(held(None).await.held, Some(vec![100_000, 0, 0]));

    // ann sends 30 to ben, and ben half a share of them to cid.
    ann.of.settle(&chain).await;
    let sent = ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": ben.home(), "amount": 30_000, "fee": TXCH})).await;
    assert!(sent.ok, "{sent:?}");
    chain.farm(0);
    let moved = chain.height();
    chain.give(ben.of.home(), TXCH);
    let sent = ben.ask(&chain, json!({"op": "send", "asset": &asset, "to": cid.home(), "amount": 500, "fee": TXCH})).await;
    assert!(sent.ok, "{sent:?}");
    chain.farm(0);
    // Somebody sends ben and cid what only looks like shares, out of a plain
    // coin, and such a thing comes to them out of nowhere.
    let looks: Vec<(Bytes32, u64)> = [&ben, &cid].map(|to| (to.of.home_of(id), 50_000)).to_vec();
    let from = chain.give(cid.of.home(), TXCH);
    let does = looks.iter().fold(Conditions::new().reserve_fee(TXCH - 100_000), |does, (to, amount)| does.create_coin(*to, *amount, Memos::None));
    let mut ctx = SpendContext::new();
    StandardLayer::new(cid.of.key.public_key().derive_synthetic()).spend(&mut ctx, from, does).unwrap();
    chain.push(sign_spends_of(T11, &[&cid.of.key], ctx.take()).unwrap()).unwrap();
    chain.farm(0);
    for (to, amount) in looks {
        chain.give(to, amount + 1);
    }
    assert_eq!(held(None).await.held, Some(vec![70_000, 29_500, 0]));
    for (at, want) in [(start - 4, [0, 0, 0]), (start, [100_000, 0, 0]), (moved - 1, [100_000, 0, 0]), (moved, [70_000, 30_000, 0]), (moved + 1, [70_000, 29_500, 0])] {
        let reply = held(Some(at)).await;
        assert_eq!((reply.height, reply.held), (Some(at), Some(want.to_vec())), "{at}");
    }
    assert_eq!(why(&held(Some(chain.height() + 1)).await), OfferWhy::Chain);
    let have = cid.ask(&chain, json!({"op": "have", "assets": [&asset]})).await.have.unwrap();
    assert_eq!(have, [Holding::default()]);

    // Part of a list says nothing about who holds how much, nor do nodes that
    // have not heard of the latest blocks.
    chain.cut_short(&[By::Address]);
    assert_eq!(why(&held(None).await), OfferWhy::Chain);
    chain.cut_short(&[]);
    let late = Node::new(4);
    for by in [By::Address, By::Id] {
        chain.fall_behind(by, 3);
        assert_eq!(why(&late.ask(&chain, json!({"op": "held", "asset": &asset, "homes": &homes})).await), OfferWhy::Chain);
        chain.fall_behind(by, 0);
    }
    // More of what only looks like shares than is looked into at once: the
    // next question gets further.
    for _ in 0..MOST_SPENDS + 5 {
        chain.give(cid.of.home_of(id), 1_000);
    }
    let counted = || late.ask(&chain, json!({"op": "held", "asset": &asset, "homes": &homes}));
    let reply = counted().await;
    assert_eq!(why(&reply), OfferWhy::Chain);
    assert!(reply.error.unwrap().contains("try again"));
    assert_eq!(counted().await.held, Some(vec![70_000, 29_500, 0]));

    // ann gives ben the rest just as somebody counts.
    ann.of.settle(&chain).await;
    let sent = ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": ben.home(), "amount": 70_000, "fee": TXCH})).await;
    assert!(sent.ok, "{sent:?}");
    chain.farm_after_a_list();
    let (before, reply) = (chain.height(), counted().await);
    assert_eq!((reply.height, reply.held), (Some(before), Some(vec![70_000, 29_500, 0])));
    assert_eq!(counted().await.held, Some(vec![0, 99_500, 0]));
}

/// Each wallet is counted as of a block of its own, and none holds up the
/// others: neither one with too much in it, nor one at a block that is yet to
/// come.
#[tokio::test]
async fn one_wallet_holds_up_none_of_the_others() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 70).await;
    let (cid, late) = (Node::new(3), Node::new(4));
    let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
    async fn was(by: &Node, chain: &Ledger, asset: &str, then: &[(&Node, u32)]) -> Vec<Option<u64>> {
        let (homes, ats): (Vec<String>, Vec<u32>) = then.iter().map(|(of, at)| (of.home(), *at)).unzip();
        let reply = by.ask(chain, json!({"op": "was", "asset": asset, "homes": homes, "ats": ats})).await;
        assert_eq!((reply.ok, reply.height), (true, Some(chain.height())), "{reply:?}");
        reply.was.unwrap()
    }
    let start = chain.height();
    let sent = ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": ben.home(), "amount": 10_000, "fee": TXCH})).await;
    assert!(sent.ok, "{sent:?}");
    chain.farm(0);
    let moved = chain.height();
    let all = [(&ann, start), (&ben, moved), (&ann, moved), (&ben, start), (&cid, moved), (&ann, start)];
    let want = [Some(70_000), Some(40_000), Some(60_000), Some(30_000), Some(0), Some(70_000)];
    assert_eq!(was(&cid, &chain, &asset, &all).await, want);
    // (There may be more by then.)
    assert_eq!(was(&cid, &chain, &asset, &[(&ann, moved + 1), (&ben, moved)]).await, [None, Some(40_000)]);

    // Nobody can count what ben has: that is no word on the others.
    chain.crowd(Some(ben.of.home_of(id)));
    assert_eq!(was(&late, &chain, &asset, &all).await, want.map(|units| units.filter(|units| ![40_000, 30_000].contains(units))));
    let reply = late.ask(&chain, json!({"op": "held", "asset": &asset, "homes": [ann.home(), ben.home()], "at": moved})).await;
    assert_eq!((why(&reply), reply.held), (OfferWhy::Chain, None), "and so nobody knows how it stands at that block");
    chain.crowd(None);
    assert_eq!(was(&late, &chain, &asset, &all).await, want);

    // cid has more of what only looks like shares than is looked into at once.
    for _ in 0..MOST_SPENDS + 5 {
        chain.give(cid.of.home_of(id), 1_000);
    }
    let (late, now) = (Node::new(5), chain.height());
    let all = [(&ann, moved), (&cid, now), (&ben, now)];
    assert_eq!(was(&late, &chain, &asset, &all).await[..2], [Some(60_000), None]);
    assert_eq!(was(&late, &chain, &asset, &all).await, [Some(60_000), Some(0), Some(40_000)]);

    // What lies deep in the chain is asked for once.
    chain.farm(40);
    let all = [(&ann, start), (&ben, moved)];
    assert_eq!(was(&late, &chain, &asset, &all).await, [Some(70_000), Some(40_000)]);
    chain.crowd(Some(ben.of.home_of(id)));
    assert_eq!(was(&late, &chain, &asset, &all).await, [Some(70_000), Some(40_000)]);
    assert_eq!(was(&late, &chain, &asset, &[(&ben, chain.height())]).await, [None]);

    // Without an answer there is nothing to say.
    chain.go_silent(true);
    assert_eq!(why(&late.ask(&chain, json!({"op": "was", "asset": &asset, "homes": [ann.home()], "ats": [moved + 1]})).await), OfferWhy::Chain);
}

/// A list of marks that was cut short shows who came first as long as that
/// one is in it. That nobody has a name, it never shows.
#[tokio::test]
async fn a_part_of_the_marks_is_not_taken_for_all_of_them() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    ByHand { units: None, ..ByHand::of(&way) }.founded(&chain, &ben.of);
    let sent = ann.found(&chain, &way).await.sent.unwrap();
    chain.farm(0);
    chain.cut_short(&[By::Hint]);
    for op in ["founded", "code"] {
        assert_eq!(why(&ben.ask(&chain, way.ask(op)).await), OfferWhy::Chain, "{op}: the first one is no founding");
    }
    let other = Way::of(2, "OTHER", &[(&ann, 100)]);
    let (made, _) = ByHand::of(&other).founded(&chain, &ben.of);
    assert_eq!(ben.founded(&chain, &other).await.first.unwrap().asset, hex::encode(made), "in the part that came");
    chain.cut_short(&[]);
    assert_eq!(ben.founded(&chain, &way).await.founding.unwrap().asset, sent.asset);
}

/// Nodes that don't know a founding yet, or not all of it, are not taken for
/// ones that know of none: who asks would pay for a second one.
#[tokio::test]
async fn a_founding_that_nodes_know_half_of_is_not_taken_for_none() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::with(&chain, 2, TXCH));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    chain.farm(0);
    let sent = ann.found(&chain, &way).await.sent.unwrap();
    let spends = chain.mempool().remove(0).coin_spends;
    chain.farm(0);
    let all = spends.iter().map(|s| s.coin).find(|c| c.amount == ALL_UNITS).unwrap();
    let unsure = async |what: &str| {
        for op in ["founded", "code", "check", "found"] {
            assert_eq!(why(&ben.ask(&chain, way.ask(op)).await), OfferWhy::Chain, "{what}: {op}");
        }
    };
    chain.fall_behind(By::Id, 1);
    unsure("the coin with the units").await;
    chain.fall_behind(By::Id, 0);
    for coin in [all, spends.iter().map(|s| s.coin).find(|c| *c != all).unwrap()] {
        chain.hide_the_spend(Some(coin.coin_id()));
        unsure("a spend").await;
    }
    chain.hide_the_spend(None);
    assert_eq!(ben.founded(&chain, &way).await.founding.unwrap().asset, sent.asset);
}

/// Somebody has the reward for a block go to an address that is called as the
/// marks under a name are. A full node lists it among them, and it comes out
/// of no coin.
#[tokio::test]
async fn a_name_cannot_be_blocked_by_farming_to_it() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    for name in [under_code(T11, "ACME"), under_company(T11, Bytes32::new(way.company))] {
        chain.give(name, COMPANYS);
        chain.give(name, OTHERS);
    }
    let sent = ann.found(&chain, &way).await.sent.unwrap();
    chain.farm(0);
    assert_eq!(ben.founded(&chain, &way).await.founding.unwrap().asset, sent.asset);
}

/// Something that the shareholders decided, as the company's book has it.
#[derive(Clone, Copy)]
struct Decision {
    company: [u8; 32],
    line: [u8; 32],
    by: u8,
}

impl Decision {
    fn of(company: u8, line: u8) -> Self {
        Self { company: [company; 32], line: [line; 32], by: company }
    }

    fn ask(&self, op: &str, asset: &str) -> Value {
        let (by, sig) = word(self.by, self.company, self.line);
        let text = |id: &[u8]| URL_SAFE_NO_PAD.encode(id);
        json!({"op": op, "company": text(&self.company), "line": text(&self.line), "by": text(&by), "sig": text(&sig), "asset": asset, "fee": TXCH})
    }

    fn ask_of(&self, asset: &str, homes: &[&Node]) -> Value {
        let mut ask = self.ask("decided", asset);
        ask["homes"] = json!(homes.iter().map(|node| node.home()).collect::<Vec<_>>());
        ask
    }

    /// Its marks as they are read, made by hand.
    fn by_hand(&self) -> ByHand {
        let way = Way { company: self.company, line: self.line, by: self.by, code: "", hands: Vec::new() };
        let filed = under_line(T11, Bytes32::new(self.line)).to_vec();
        ByHand { units: None, code: Some((MARKS_LIE_AT, OTHERS, vec![filed, self.line.to_vec()])), ..ByHand::of(&way) }
    }

    /// …and what is read of them, once `from` has left them in the last block.
    fn marked(&self, chain: &Ledger, from: &Node, units: u64) -> Marked {
        Marked { line: URL_SAFE_NO_PAD.encode(self.line), height: chain.height(), at: chain.time(), from: from.home(), units, asset: None }
    }
}

/// `ann` and `ben` with the shares of a company between them, and its asset.
async fn acme(chain: &Ledger, shares: u64) -> (Node, Node, String) {
    let (ann, ben) = (Node::with(chain, 1, TXCH), Node::with(chain, 2, TXCH));
    let hands: Vec<(&Node, u64)> = [(&ann, shares), (&ben, 100 - shares)].into_iter().filter(|(_, shares)| *shares > 0).collect();
    let asset = ann.found(chain, &Way::of(1, "ACME", &hands)).await.sent.unwrap().asset;
    chain.farm(0);
    ann.of.settle(chain).await;
    (ann, ben, asset)
}

/// Once something is decided, the chain has it: since when, and what each
/// wallet held right after that, whatever comes later.
#[tokio::test]
async fn a_decision_is_on_the_chain_for_everybody() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 60).await;
    let cid = Node::with(&chain, 3, TXCH);
    let founding = Marked { asset: Some(asset.clone()), ..Decision { line: [101; 32], ..Decision::of(1, 7) }.marked(&chain, &ann, 60_000) };
    chain.give(ann.of.home(), TXCH); // (another coin to pay with)
    let before = chain.held(ann.of.home());

    let decision = Decision::of(1, 7);
    let cost = ann.ask(&chain, decision.ask("ready", &asset)).await.cost.unwrap();
    assert_eq!(cost, Cost { fee: MARKS_FEE, total: MARKS_FEE + 3 });
    let mut cheap = decision.ask("decide", &asset);
    cheap["fee"] = json!(cost.fee - 1);
    assert_eq!(why(&ann.ask(&chain, cheap).await), OfferWhy::Other, "more than was shown");
    for op in ["ready", "decide"] {
        let reply = cid.ask(&chain, decision.ask(op, &asset)).await;
        assert_eq!((why(&reply), reply.error.as_deref()), (OfferWhy::Refused, Some("only a wallet with a share in it can say that")), "{op}");
    }
    assert_eq!(chain.waiting(), 0);
    let reply = ann.ask(&chain, decision.ask("decide", &asset)).await;
    assert_eq!((reply.ok, reply.cost, reply.unanswered), (true, Some(cost.clone()), None));
    for op in ["ready", "decide"] {
        assert_eq!(why(&ann.ask(&chain, decision.ask(op, &asset)).await), OfferWhy::Busy, "{op}: once is enough");
    }
    let reply = cid.ask(&chain, decision.ask_of(&asset, &[&ann])).await;
    assert_eq!((reply.ok, reply.height, reply.mark, reply.held), (true, Some(chain.height()), None, None), "on its way is not there");
    // It pays what it said, and does not come any time later.
    let [sent] = &chain.mempool()[..] else { panic!("one spend") };
    let does = chain.judge(sent).unwrap();
    assert_eq!((does.reserve_fee, does.before_height_absolute), (cost.fee, Some(chain.height() + PAY_WINDOW_BLOCKS)));

    chain.farm(0);
    let mark = decision.marked(&chain, &ann, 60_000);
    assert_eq!(chain.held(ann.of.home()), before - cost.total);
    // From here on the shares go somewhere else, and nothing of it changes.
    for round in 0..3 {
        for node in [&ann, &ben, &cid] {
            let reply = node.ask(&chain, decision.ask_of(&asset, &[&ben, &cid, &ann])).await;
            assert_eq!((reply.height, reply.mark, reply.held), (Some(chain.height()), Some(mark.clone()), Some(vec![40_000, 0, 60_000])), "{round}");
            let reply = node.ask(&chain, decision.ask("marks", &asset)).await;
            assert_eq!((reply.height, reply.marks, reply.more), (Some(chain.height()), Some(vec![founding.clone(), mark.clone()]), None));
        }
        ann.of.settle(&chain).await;
        let again = ann.ask(&chain, decision.ask("decide", &asset)).await;
        assert_eq!((why(&again), again.error.as_deref()), (OfferWhy::Refused, Some("this is decided already")));
        assert!(ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": cid.home(), "amount": 20_000, "fee": TXCH})).await.ok);
        chain.farm(40);
    }

    // Another line is another matter, and another company's book as well.
    let other = Decision::of(1, 8);
    assert_eq!(cid.ask(&chain, other.ask_of(&asset, &[&ann])).await.mark, None);
    ann.of.settle(&chain).await;
    assert_eq!(why(&ann.ask(&chain, other.ask("decide", &asset)).await), OfferWhy::Refused, "ann has none left");
    assert!(cid.ask(&chain, other.ask("decide", &asset)).await.ok);
    chain.farm(0);
    let reply = ben.ask(&chain, other.ask_of(&asset, &[&ann, &cid])).await;
    assert_eq!((reply.mark, reply.held), (Some(other.marked(&chain, &cid, 60_000)), Some(vec![0, 60_000])));
    let theirs = Decision { company: [2; 32], ..decision };
    assert_eq!(cid.ask(&chain, theirs.ask("marks", &asset)).await.marks, Some(vec![]));
    assert_eq!(cid.ask(&chain, theirs.ask_of(&asset, &[&ann])).await.mark, None);
}

/// Shares that go on in the very block that has the decision count where they
/// went.
#[tokio::test]
async fn what_counts_is_who_has_the_shares_after_that_block() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 99).await;
    let decision = Decision::of(1, 7);
    assert!(ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": ben.home(), "amount": 70_000, "fee": TXCH})).await.ok);
    assert!(ben.ask(&chain, decision.ask("decide", &asset)).await.ok);
    chain.farm(0);
    let reply = ben.ask(&chain, decision.ask_of(&asset, &[&ann, &ben])).await;
    assert_eq!((reply.held, reply.mark), (Some(vec![29_000, 71_000]), Some(decision.marked(&chain, &ben, 71_000))));
    // Whoever gives their last one away in that block has nothing to say.
    let decision = Decision::of(1, 8);
    chain.farm(40);
    ann.of.settle(&chain).await;
    chain.give(ann.of.home(), TXCH);
    assert!(ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": ben.home(), "amount": 29_000, "fee": TXCH})).await.ok);
    assert!(ann.ask(&chain, decision.ask("decide", &asset)).await.ok);
    chain.farm(0);
    let reply = ben.ask(&chain, decision.ask_of(&asset, &[&ann, &ben])).await;
    assert_eq!((reply.ok, reply.mark), (true, None));
}

/// Marks that say nothing, however they came there: nothing is decided by
/// them, nobody is said to have left them, and the true one still counts.
#[tokio::test]
async fn a_false_mark_decides_nothing() {
    let stranger = Bytes32::new([0x55; 32]);
    let decision = Decision::of(1, 7);
    let companys = |of: &Decision| of.by_hand().company;
    // …and the line that ben left a mark for all the same: whose word that
    // needs only somebody can tell who has the line.
    let cheats: Vec<(&str, Option<u8>, Box<dyn Fn(&mut ByHand)>)> = vec![
        ("no mark for the company", None, Box::new(|f| f.company = None)),
        ("nobody signed it", None, Box::new(|f| f.company.as_mut().unwrap().2.truncate(2))),
        ("another player signed it", Some(7), Box::new(|f| f.company = companys(&Decision { by: 9, ..decision }))),
        ("it was signed for another company", Some(7), Box::new(|f| f.company.as_mut().unwrap().2[2] = word(1, [2; 32], [7; 32]).1.to_vec())),
        ("it was signed for another line", Some(7), Box::new(|f| f.company.as_mut().unwrap().2[2] = word(1, [1; 32], [8; 32]).1.to_vec())),
        ("it names another line", Some(8), Box::new(|f| f.company = companys(&Decision { line: [8; 32], ..decision }))),
        ("it is another company's", None, Box::new(|f| f.company = companys(&Decision { company: [2; 32], ..decision }))),
        ("it is filed under another company", None, Box::new(|f| f.company.as_mut().unwrap().2[0] = under_company(T11, Bytes32::new([2; 32])).to_vec())),
        ("it is another company's, and this one's list has something of it", None, Box::new(|f| {
            f.company = companys(&Decision { company: [2; 32], ..decision });
            f.code.as_mut().unwrap().2[0] = under_company(T11, Bytes32::new([1; 32])).to_vec();
        })),
        ("it holds more", None, Box::new(|f| f.company.as_mut().unwrap().1 = 3)),
        ("it lies where somebody can move it", None, Box::new(move |f| f.company.as_mut().unwrap().0 = stranger)),
        ("the marks lie where somebody can move them", None, Box::new(move |f| (f.company.as_mut().unwrap().0, f.code.as_mut().unwrap().0) = (stranger, stranger))),
        ("no plain wallet left it", None, Box::new(|f| f.masked = true)),
        ("what was signed has to be worked out", None, Box::new(|f| f.worked_out = true)),
    ];
    let line = |line: u8| URL_SAFE_NO_PAD.encode([line; 32]);
    for (what, left, cheat) in cheats {
        let chain = Ledger::new();
        let (ann, ben, asset) = acme(&chain, 60).await;
        let mut false_one = decision.by_hand();
        cheat(&mut false_one);
        false_one.founded(&chain, &ben.of);
        let asked = || ben.ask(&chain, decision.ask_of(&asset, &[&ann]));
        assert_eq!(asked().await.mark, None, "{what}");
        let named: Vec<String> = ben.ask(&chain, decision.ask("marks", &asset)).await.marks.unwrap().into_iter().map(|mark| mark.line).collect();
        assert_eq!(named, [Some(101), left].into_iter().flatten().map(line).collect::<Vec<_>>(), "{what}");
        assert!(ann.ask(&chain, decision.ask("decide", &asset)).await.ok, "{what}");
        chain.farm(0);
        assert_eq!(asked().await.mark, Some(decision.marked(&chain, &ann, 60_000)), "{what}");
    }

    // They would show nothing if what they start from were no decision, but
    // for whoever has no share.
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 60).await;
    decision.by_hand().founded(&chain, &Player::new(9));
    let reply = ann.ask(&chain, decision.ask("marks", &asset)).await;
    assert_eq!((reply.marks.map(|marks| marks.len()), reply.more), (Some(1), None));
    assert_eq!(ann.ask(&chain, decision.ask_of(&asset, &[&ann])).await.mark, None);
    decision.by_hand().founded(&chain, &ben.of);
    assert_eq!(ann.ask(&chain, decision.ask_of(&asset, &[&ann])).await.mark, Some(decision.marked(&chain, &ben, 40_000)));
    // Whoever signs nothing leaves nothing.
    let mut unsigned = Decision::of(1, 9).ask("decide", &asset);
    for sig in ["", "AAAA", decision.ask("decide", &asset)["sig"].as_str().unwrap()] {
        unsigned["sig"] = json!(sig);
        assert_eq!(why(&ann.ask(&chain, unsigned.clone()).await), OfferWhy::Refused, "{sig}");
    }
    assert_eq!(chain.waiting(), 0);
}

/// Whoever sees a decision on its way can copy its marks into an earlier
/// block. By somebody with a share that is the same decision, a little
/// earlier, and by anybody else it is nothing. In a later one it is nothing
/// new.
#[tokio::test]
async fn a_mark_that_somebody_copies_says_the_same() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 60).await;
    let cid = Node::new(3);
    let (first, second) = (Decision::of(1, 7), Decision::of(1, 8));
    for (decision, thief) in [(first, &cid), (second, &ben)] {
        assert!(ann.ask(&chain, decision.ask("decide", &asset)).await.ok);
        let late = chain.drop_waiting().remove(0);
        decision.by_hand().founded(&chain, &thief.of);
        let by_thief = decision.marked(&chain, thief, 40_000);
        chain.push(late).unwrap();
        chain.farm(0);
        let mark = if decision.line == first.line { decision.marked(&chain, &ann, 60_000) } else { by_thief };
        decision.by_hand().founded(&chain, &ben.of);
        assert_eq!(cid.ask(&chain, decision.ask_of(&asset, &[&ann])).await.mark, Some(mark.clone()));
        let marks = cid.ask(&chain, decision.ask("marks", &asset)).await.marks.unwrap();
        assert_eq!(marks.into_iter().filter(|m| m.line == mark.line).collect::<Vec<_>>(), [mark], "each of them once");
        ann.of.settle(&chain).await;
    }
}

/// Whoever passes a spend on can write more into it, where no puzzle looks. A
/// company is founded by it all the same, and what it decided is decided.
#[tokio::test]
async fn marks_are_read_however_they_were_passed_on() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
    // What `ann` has sent goes on, with more in the spend of every coin.
    let pass_on = |spends: usize| {
        let sent = chain.drop_waiting().remove(0);
        assert_eq!(sent.coin_spends.len(), spends);
        chain.push(sent.coin_spends.iter().fold(sent.clone(), |more, spend| told(&more, spend.coin, with_more))).unwrap();
        chain.farm(0);
    };
    let asset = ann.found(&chain, &way).await.sent.unwrap().asset;
    pass_on(2);
    let reply = ben.founded(&chain, &way).await;
    assert_eq!([reply.founding, reply.first].map(|founding| founding.unwrap().asset), [asset.clone(), asset.clone()]);
    ann.of.settle(&chain).await;
    let decision = Decision::of(1, 7);
    assert!(ann.ask(&chain, decision.ask("decide", &asset)).await.ok);
    pass_on(1);
    let reply = ben.ask(&chain, decision.ask_of(&asset, &[&ann, &ben])).await;
    assert_eq!((reply.mark, reply.held), (Some(decision.marked(&chain, &ann, 60_000)), Some(vec![60_000, 40_000])));
}

/// Marks that somebody heaps up under a decision, or under the company, only
/// take longer. What could not be read yet is said to be missing.
#[tokio::test]
async fn heaps_of_marks_do_not_hide_a_decision() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 60).await;
    let cid = Node::new(3);
    let decision = Decision::of(1, 7);
    for _ in 0..MOST_MARKS + 5 {
        let mut heap = decision.by_hand();
        heap.company.as_mut().unwrap().2[2] = vec![0; 64];
        let (bundle, _, _) = heap.signed(&chain, &ben.of);
        chain.push(bundle).unwrap();
    }
    chain.farm(40);
    let asked = || cid.ask(&chain, decision.ask_of(&asset, &[&ann]));
    assert_eq!(why(&asked().await), OfferWhy::Chain);
    let reply = asked().await;
    assert_eq!((reply.ok, reply.mark), (true, None), "all of them read, and none says it");
    // (These are under the company as well, and ben has a share: something may
    // be decided there. Whoever read them there is done.)
    let fresh = Node::new(4);
    let reply = fresh.ask(&chain, decision.ask("marks", &asset)).await;
    assert_eq!((reply.ok, reply.marks.map(|marks| marks.len())), (true, Some(2)));
    assert!(reply.more.is_some_and(|more| more.contains("try again")));
    assert_eq!(fresh.ask(&chain, decision.ask("marks", &asset)).await.more, None);
    assert!(fresh.ask(&chain, decision.ask_of(&asset, &[&ann])).await.ok);

    assert_eq!(why(&ann.ask(&chain, decision.ask("decide", &asset)).await), OfferWhy::Chain);
    assert!(ann.ask(&chain, decision.ask("decide", &asset)).await.ok);
    chain.farm(0);
    let mark = decision.marked(&chain, &ann, 60_000);
    assert_eq!(asked().await.mark, Some(mark.clone()));
    // What comes after it is not even looked at.
    for _ in 0..MOST_MARKS + 5 {
        let (bundle, _, _) = decision.by_hand().signed(&chain, &ben.of);
        chain.push(bundle).unwrap();
    }
    chain.farm(0);
    assert_eq!(asked().await.mark, Some(mark.clone()));
    // Once it is deep, nothing is asked twice.
    chain.farm(40);
    assert_eq!(asked().await.mark, Some(mark.clone()));
    let before = chain.asked();
    assert_eq!(asked().await.mark, Some(mark));
    assert_eq!(chain.asked(), before);
    // A list that was cut short is not taken for all of it.
    let late = Node::new(5);
    chain.cut_short(&[By::Hint]);
    assert_eq!(why(&late.ask(&chain, decision.ask_of(&asset, &[&ann])).await), OfferWhy::Chain);
    let reply = late.ask(&chain, decision.ask("marks", &asset)).await;
    assert_eq!((reply.marks.map(|marks| marks.len()), reply.more.is_some()), (Some(1), true));
}

/// A founder who makes a second set of shares under the same company, or who
/// decides something and keeps it to themselves, can't hide that there is
/// something.
#[tokio::test]
async fn nothing_that_counts_can_be_kept_secret() {
    let chain = Ledger::new();
    let (ann, ben, cid) = (Node::with(&chain, 1, TXCH), Node::new(2), Node::new(3));
    let secret = Way { line: [50; 32], code: "OTHER", ..Way::of(1, "ACME", &[(&ben, 100)]) };
    let (other, _) = ByHand::of(&secret).founded(&chain, &ben.of);
    let first = Marked { asset: Some(hex::encode(other)), ..Decision { line: secret.line, ..Decision::of(1, 7) }.marked(&chain, &ben, 0) };
    // (The page asks the player before it makes a second one. The node does
    // what the book says.)
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let asset = ann.found(&chain, &way).await.sent.unwrap().asset;
    chain.farm(0);
    let second = Marked { asset: Some(asset.clone()), ..Decision { line: way.line, ..Decision::of(1, 7) }.marked(&chain, &ann, 100_000) };
    let marks = || cid.ask(&chain, Decision::of(1, 7).ask("marks", &asset));
    assert_eq!(marks().await.marks, Some(vec![first.clone(), second.clone()]));
    let mut of_any = Decision::of(1, 7).ask("marks", "");
    assert_eq!(cid.ask(&chain, of_any.clone()).await.marks.unwrap().into_iter().map(|mark| mark.asset).collect::<Vec<_>>(), [first.asset.clone(), second.asset.clone()]);
    of_any["by"] = json!(URL_SAFE_NO_PAD.encode([9; 32]));
    assert_eq!(cid.ask(&chain, of_any).await.marks, Some(vec![]), "whoever founded the company has not made these");
    // One without the founder's word is not said to be theirs, and is none.
    let unsigned = Way { line: [51; 32], ..secret };
    let mut by_hand = ByHand::of(&unsigned);
    by_hand.company.as_mut().unwrap().2[2] = vec![0; 64];
    by_hand.founded(&chain, &ben.of);
    assert_eq!(marks().await.marks, Some(vec![first.clone(), second.clone()]));
    assert_eq!(cid.founded(&chain, &unsigned).await.founding, None);
    // ann decides something that nobody hears of.
    ann.of.settle(&chain).await;
    assert!(ann.ask(&chain, Decision::of(1, 9).ask("decide", &asset)).await.ok);
    chain.farm(0);
    let third = Decision::of(1, 9).marked(&chain, &ann, 100_000);
    assert_eq!(marks().await.marks, Some(vec![first.clone(), second.clone(), third.clone()]));
    // …or says of what made the shares that it is decided, too.
    ann.of.settle(&chain).await;
    let twice = Decision { line: way.line, ..Decision::of(1, 7) };
    assert!(ann.ask(&chain, twice.ask("decide", &asset)).await.ok);
    chain.farm(0);
    assert_eq!(marks().await.marks, Some(vec![first, second, third, twice.marked(&chain, &ann, 100_000)]));
    // A node that can't count who had shares says that there may be more.
    chain.fall_behind(By::Address, 1);
    let reply = Node::new(4).ask(&chain, Decision::of(1, 7).ask("marks", &asset)).await;
    assert_eq!((reply.marks.map(|marks| marks.len()), reply.more.is_some()), (Some(3), true));
}

/// A friend's address comes as they read it in their own game, or in any other
/// wallet.
#[tokio::test]
async fn shares_go_to_an_address_as_people_write_it() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let asset = ann.found(&chain, &Way::of(1, "ACME", &[(&ann, 100)])).await.sent.unwrap().asset;
    chain.farm(0);
    ann.of.settle(&chain).await;
    let address = ben.ask(&chain, json!({"op": "have", "assets": []})).await.address.unwrap();
    assert_eq!(address, crate::chia_wallet::receive_address(T11, &ben.of.key));
    let send = |to: &str| json!({"op": "send", "asset": &asset, "to": to, "amount": 3_000, "fee": TXCH});
    let elsewhere = crate::chia_wallet::receive_address(ChiaNet::Mainnet, &ben.of.key);
    for wrong in [elsewhere.as_str(), &address[..61], &address.replace('1', "l"), "ben", ""] {
        assert_eq!(why(&ann.ask(&chain, send(wrong)).await), OfferWhy::Refused, "{wrong}");
    }
    assert!(ann.ask(&chain, send(&format!(" {address}\n"))).await.ok);
    chain.farm(0);
    assert_eq!(ben.ask(&chain, json!({"op": "have", "assets": [&asset]})).await.have.unwrap()[0].units, 3_000);
}

/// Shares go to another address for the fee that was shown, and the rest
/// comes back.
#[tokio::test]
async fn shares_are_sent_for_the_fee_that_was_shown() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let asset = ann.found(&chain, &Way::of(1, "ACME", &[(&ann, 100)])).await.sent.unwrap().asset;
    chain.farm(0);
    ann.of.settle(&chain).await;
    let send = |op: &str, to: String, amount: u64, fee: u64| json!({"op": op, "asset": &asset, "to": to, "amount": amount, "fee": fee});

    let cost = ann.ask(&chain, send("weigh", ben.home(), 3_000, 0)).await.cost.unwrap();
    assert_eq!(cost, Cost { fee: 2 * UNIT_FEE + COIN_FEE, total: 2 * UNIT_FEE + COIN_FEE }, "coins of one share and of two");
    let before = chain.held(ann.of.home());
    assert_eq!(why(&ann.ask(&chain, send("send", ben.home(), 3_000, cost.fee - 1)).await), OfferWhy::Other);
    assert_eq!(chain.waiting(), 0);
    let sent = ann.ask(&chain, send("send", ben.home(), 3_000, cost.fee)).await.sent.unwrap();
    assert_eq!(sent, Sent { asset: asset.clone(), amount: 3_000, fee: cost.fee });
    assert_eq!(why(&ann.ask(&chain, send("weigh", ben.home(), 4_000, 0)).await), OfferWhy::Busy, "the coin that pays the fee is on its way, too");
    assert_eq!(ann.ask(&chain, json!({"op": "have", "assets": [&asset]})).await.have.unwrap(), [Holding { units: 100_000, free: 97_000 }]);
    chain.farm(0);
    assert_eq!(chain.held(ann.of.home()), before - cost.fee);
    assert_eq!(ann.ask(&chain, json!({"op": "have", "assets": [&asset]})).await.have.unwrap(), [Holding { units: 97_000, free: 97_000 }]);
    assert_eq!(ben.ask(&chain, json!({"op": "have", "assets": [&asset, &"00".repeat(32)]})).await.have.unwrap(), [Holding { units: 3_000, free: 3_000 }, Holding::default()]);
    assert_eq!(shown(&chain, &ben).await, 3_000);

    ann.of.settle(&chain).await;
    for (to, amount, no) in [
        (ann.home(), 1_000, OfferWhy::Refused),
        (hex::encode(MARKS_LIE_AT), 1_000, OfferWhy::Refused),
        ("nobody".into(), 1_000, OfferWhy::Refused),
        (ben.home(), 0, OfferWhy::Refused),
        (ben.home(), MOST_AMOUNT + 1, OfferWhy::Refused),
        (ben.home(), 97_001, OfferWhy::Short),
    ] {
        assert_eq!(why(&ann.ask(&chain, send("send", to.clone(), amount, TXCH)).await), no, "{to} {amount}");
    }
    let reply = ben.ask(&chain, send("send", ann.home(), 1_000, TXCH)).await;
    assert_eq!(why(&reply), OfferWhy::Empty);
    assert!(reply.error.unwrap().contains("fee is paid in test coins"));
    assert_eq!(chain.waiting(), 0);

    // It can't come later than that, when the wallet has long made other
    // plans.
    assert!(ann.ask(&chain, send("send", ben.home(), 1_000, TXCH)).await.ok);
    let parcel = chain.drop_waiting().remove(0);
    assert!(chain.judge(&parcel).is_ok());
    chain.farm(PAY_WINDOW_BLOCKS);
    assert_eq!(chain.judge(&parcel).unwrap_err(), "ASSERT_BEFORE_HEIGHT_ABSOLUTE_FAILED");
}

/// What `bundle` leaves the farmers.
fn fee_of(chain: &Ledger, bundle: &SpendBundle) -> u64 {
    let found = chain.judge(bundle).unwrap();
    u64::try_from(found.removal_amount - found.addition_amount).unwrap()
}

/// A founding goes into the chain whole or not at all: whoever passes it on
/// can leave nothing out, and nothing can be put into another's.
#[tokio::test]
async fn no_part_of_a_founding_stands_alone() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    assert!(ann.found(&chain, &way).await.ok);
    let whole = chain.drop_waiting().remove(0);
    assert_eq!(whole.coin_spends.len(), 2);
    for left_out in 0..2 {
        let mut part = whole.clone();
        part.coin_spends.remove(left_out);
        assert!(chain.judge(&part).is_err(), "without spend {left_out}");
    }
    // Somebody comes along to have its fee.
    let thief = Player::new(9);
    let coin = chain.give(thief.home(), 1);
    let mut ctx = SpendContext::new();
    let has = Conditions::new().create_coin(thief.home(), 1 + fee_of(&chain, &whole), Memos::None);
    StandardLayer::new(thief.key.public_key().derive_synthetic()).spend(&mut ctx, coin, has).unwrap();
    let theirs = sign_spends_of(T11, &[&thief.key], ctx.take()).unwrap();
    let no = chain.judge(&SpendBundle::aggregate(&[whole.clone(), theirs])).unwrap_err();
    assert!(no.contains("ReserveFee"), "{no}");
    chain.farm(PAY_WINDOW_BLOCKS);
    assert_eq!(chain.judge(&whole).unwrap_err(), "ASSERT_BEFORE_HEIGHT_ABSOLUTE_FAILED", "nor after its time");
}

/// 📏 Every founding pays the farmers what its length costs, from one holder
/// to a hundred, and Chia's own check of one is far from its limit. (`made`
/// refuses one that does not.)
#[tokio::test]
async fn every_founding_pays_enough_and_is_not_too_long() {
    let spread = |shares: &[u64]| -> Vec<(String, u64)> { shares.iter().enumerate().map(|(i, n)| (hex::encode([i as u8 + 1; 32]), *n)).collect() };
    let most_coins: Vec<u64> = [3].repeat(33).into_iter().chain([1]).collect();
    for shares in [vec![100], vec![1, 99], vec![51, 49], vec![34, 33, 33], [10].repeat(10), [2].repeat(50), most_coins, [1].repeat(100)] {
        let chain = Ledger::new();
        let ann = Node::with(&chain, 1, TXCH);
        let way = Way { hands: spread(&shares), ..Way::of(1, "ACME", &[]) };
        let sent = ann.found(&chain, &way).await.sent.unwrap();
        let cost = chain.judge(&chain.mempool()[0]).unwrap().cost;
        println!("{} holders: {} mojos for a cost of {cost}, {:.1} each", shares.len(), sent.fee, sent.fee as f64 / cost as f64);
        assert!(sent.fee >= cost * 6 && sent.fee <= cost * 20, "{shares:?}: {} for {cost}", sent.fee);
        assert!(cost < 400_000_000);
        chain.farm(0);
        assert!(ann.founded(&chain, &way).await.founding.is_some());
    }
}

#[tokio::test]
async fn marks_pay_enough() {
    let chain = Ledger::new();
    let (ann, _, asset) = acme(&chain, 60).await;
    assert!(ann.ask(&chain, Decision::of(1, 7).ask("decide", &asset)).await.ok);
    let cost = chain.judge(&chain.mempool()[0]).unwrap().cost;
    println!("{MARKS_FEE} mojos for a cost of {cost}, {:.1} each", MARKS_FEE as f64 / cost as f64);
    assert!(MARKS_FEE >= cost * 6 && MARKS_FEE <= cost * 20);
}

/// The holders can offer any number of their shares while all the others stay
/// free: they lie in coins of 1, 2, 4 and so on.
#[tokio::test]
async fn an_offer_of_some_shares_leaves_the_others_free() {
    for shares in [1, 6, 40, 99] {
        let chain = Ledger::new();
        let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
        let hands: Vec<(&Node, u64)> = [(&ann, shares), (&ben, 100 - shares)].into_iter().filter(|(_, n)| *n > 0).collect();
        let asset = ann.found(&chain, &Way::of(1, "ACME", &hands)).await.sent.unwrap().asset;
        chain.farm(0);
        for some in (1..=shares).step_by(if shares > 6 { 7 } else { 1 }) {
            let fresh = ann.of.again();
            let weigh = json!({"op": "weigh", "give": {"asset": &asset, "amount": some * UNITS}, "want": {"amount": TXCH}, "ends": chain.time() + 3600});
            assert_eq!(fresh.ask(&chain, weigh).await.holds, Some(some * UNITS), "of {shares}");
        }
    }
}

// ── What shares went for ─────────────────────────────────────────────────────

impl Node {
    /// They offer `units` of theirs for `price` mojos, …
    async fn offers(&self, chain: &Ledger, asset: &str, units: u64, price: u64) -> String {
        let make = json!({"op": "make", "give": {"asset": asset, "amount": units}, "want": {"amount": price}, "ends": chain.time() + 3_600, "holds": MOST_AMOUNT});
        let reply = self.of.ask(chain, make).await;
        reply.offer.unwrap_or_else(|| panic!("{:?}", reply.error)).text.unwrap()
    }

    /// …and somebody takes that.
    async fn buy(&self, chain: &Ledger, text: &str) {
        let terms = self.of.ask(chain, json!({"op": "check", "text": text})).await.offer.unwrap().terms;
        let reply = self.of.ask(chain, json!({"op": "take", "text": text, "give": terms.give, "want": terms.want, "fee": TXCH})).await;
        assert!(reply.ok, "{reply:?}");
    }

    /// …or puts so many up as a lot, to be bought in parts of `least` or more…
    async fn lot(&self, chain: &Ledger, asset: &str, units: u64, price: u64, least: u64) -> String {
        let make = json!({"op": "make", "give": {"asset": asset, "amount": units}, "want": {"amount": price}, "least": least, "ends": chain.time() + 3_600, "holds": MOST_AMOUNT});
        let reply = self.of.ask(chain, make).await;
        reply.offer.unwrap_or_else(|| panic!("{:?}", reply.error)).text.unwrap()
    }

    /// …and somebody buys some of them, if they can. How many, and for how
    /// much.
    async fn buy_part(&self, chain: &Ledger, text: &str, units: u64) -> Option<(u64, u64)> {
        let told = self.of.ask(chain, json!({"op": "check", "text": text, "part": units})).await.offer?;
        let cost = told.cost?;
        let (give, want) = (json!({"asset": told.terms.give.asset, "amount": units}), json!({"amount": cost}));
        let reply = self.of.ask(chain, json!({"op": "take", "text": text, "give": give, "want": want, "fee": TXCH})).await;
        reply.ok.then_some((units, cost))
    }

    /// All sales, as this node tells of them.
    async fn sales(&self, chain: &Ledger, asset: &str) -> Vec<Sale> {
        let reply = self.ask(chain, json!({"op": "sales", "asset": asset})).await;
        assert_eq!((&reply.error, reply.height, &reply.more), (&None, Some(chain.height()), &None));
        reply.sales.unwrap()
    }
}

/// Everybody sees what shares went for once that is in a block, and nothing
/// else that becomes of them is taken for a sale.
#[tokio::test]
async fn everybody_sees_what_shares_went_for() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 100).await;
    let (cid, eve) = (Node::with(&chain, 3, TXCH), Node::new(4));
    for who in [&ann, &ben] {
        chain.give(who.of.home(), TXCH);
    }
    let other = ann.found(&chain, &Way::of(2, "OTHER", &[(&ann, 100)])).await.sent.unwrap().asset;
    chain.farm(0);
    ann.of.settle(&chain).await;

    let text = ann.offers(&chain, &asset, 3_000, 300_000_000_000).await;
    ben.buy(&chain, &text).await;
    assert_eq!(eve.sales(&chain, &asset).await, [], "on its way is not there");
    chain.farm(0);
    let first = Sale { height: chain.height(), at: chain.time(), units: 3_000, price: 300_000_000_000 };
    for who in [&ann, &ben, &cid, &eve] {
        assert_eq!(who.sales(&chain, &asset).await, [first]);
        assert_eq!(who.sales(&chain, &other).await, [], "each company's for itself");
    }

    // Sent for nothing, …
    ann.of.settle(&chain).await;
    ben.of.settle(&chain).await;
    let sent = ann.ask(&chain, json!({"op": "send", "asset": &asset, "to": cid.home(), "amount": 5_000, "fee": TXCH})).await;
    assert!(sent.ok, "{sent:?}");
    chain.farm(0);
    ann.of.settle(&chain).await;
    // …taken back, …
    let text = ann.offers(&chain, &asset, 7_000, TXCH / 2).await;
    let back = ann.of.ask(&chain, json!({"op": "back", "text": &text, "fee": TXCH})).await;
    assert!(back.ok, "{back:?}");
    chain.farm(0);
    ann.of.settle(&chain).await;
    // …and given for other shares: that has no price in coins.
    let swap = json!({"op": "make", "give": {"asset": &asset, "amount": 1_000}, "want": {"asset": &other, "amount": 1_000}, "ends": chain.time() + 3_600, "holds": MOST_AMOUNT});
    let text = ben.of.ask(&chain, swap).await.offer.unwrap().text.unwrap();
    ann.buy(&chain, &text).await;
    chain.farm(0);
    assert_eq!((eve.sales(&chain, &asset).await, eve.sales(&chain, &other).await), (vec![first], vec![]));

    // The next one is told first. (cid had five of them.)
    ben.of.settle(&chain).await;
    ben.buy(&chain, &cid.offers(&chain, &asset, 5_000, 100_000_000_001).await).await;
    chain.farm(4);
    let second = Sale { height: chain.height() - 4, at: chain.time() - 4 * crate::chia_offer::ledger::BLOCK_SECS, units: 5_000, price: 100_000_000_001 };
    assert_eq!(eve.sales(&chain, &asset).await, [second, first]);
}

/// Every part that somebody buys out of a lot is a sale, for what that part
/// cost. Making the lot is none, and neither is taking the rest of it back.
/// What lies in it meanwhile is nobody's: who holds how many leaves it out.
#[tokio::test]
async fn every_part_of_a_lot_is_a_sale_of_its_own() {
    let chain = Ledger::new();
    let (ann, ben, asset) = acme(&chain, 100).await;
    let (cid, eve) = (Node::with(&chain, 3, TXCH), Node::new(4));
    for who in [&ann, &ben] {
        chain.give(who.of.home(), TXCH);
    }
    let homes = [ann.home(), ben.home(), cid.home()];
    let held = async || eve.ask(&chain, json!({"op": "held", "asset": &asset, "homes": &homes})).await.held.unwrap();
    let text = ann.lot(&chain, &asset, 20_000, TXCH, 2_000).await;
    let mut sales = Vec::new();
    for (buyer, units, holds) in [(&ben, 5_000, [80_000, 5_000, 0]), (&cid, 7_000, [80_000, 5_000, 7_000])] {
        let paid = buyer.buy_part(&chain, &text, units).await.unwrap();
        assert_eq!(paid, (units, units * TXCH / 20_000));
        chain.farm(0);
        sales.insert(0, Sale { height: chain.height(), at: chain.time(), units, price: paid.1 });
        for who in [&ann, &ben, &eve] {
            assert_eq!(who.sales(&chain, &asset).await, sales);
        }
        assert_eq!(held().await, holds);
    }
    ann.of.settle(&chain).await;
    let back = ann.of.ask(&chain, json!({"op": "back", "text": &text, "fee": TXCH})).await;
    assert!(back.ok, "{back:?}");
    chain.farm(0);
    assert_eq!((eve.sales(&chain, &asset).await, held().await), (sales, vec![88_000, 5_000, 7_000]));
}

/// A buyer with a tool of their own can have a lot hand over fewer shares than
/// they paid for, and the others in another way. What such a sale was for,
/// nobody can tell by what was handed over, and so it is none.
#[tokio::test]
async fn a_part_that_is_not_handed_over_whole_is_no_sale() {
    let (units, price) = (5_000, TXCH / 4);
    for handed in [5_000, 4_000, 6_000] {
        let chain = Ledger::new();
        let (ann, ben, asset) = acme(&chain, 50).await;
        let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
        let text = ann.lot(&chain, &asset, 20_000, TXCH, 1_000).await;
        chain.give(ann.of.home(), TXCH);
        let eve = Node::with(&chain, 4, 2 * TXCH);
        // (Somebody has bought one before, so that the lot has a coin.)
        eve.buy_part(&chain, &text, 1_000).await.unwrap();
        chain.farm(0);
        let mut sales = eve.sales(&chain, &asset).await;
        assert_eq!(sales.len(), 1);

        let at = own_coin(&chain, &text);
        let key = StandardLayer::new(ben.of.key.public_key().derive_synthetic());
        let mut ctx = SpendContext::new();
        let settlement: Bytes32 = SettlementLayer.construct_puzzle(&mut ctx).map(|puzzle| ctx.tree_hash(puzzle).into()).unwrap();
        // The lot's coin lets five shares go, says the puzzle; `handed` are
        // handed over, and what is more or less comes out of ben's.
        let whole = at.fill_spend(&mut ctx, price).unwrap();
        let puzzle = Puzzle::parse(&ctx, whole.puzzle);
        let inner = Cat::parse(&ctx, at.coin, puzzle, whole.solution).unwrap().unwrap();
        type Told = PartialOfferSolution<(Bytes32, (u64, NodePtr)), NodePtr, NodePtr>;
        let mut told: P2OneOfManySolution<NodePtr, Told> = ctx.extract(inner.p2_solution).unwrap();
        assert_eq!(told.solution.create_coin_rest.unwrap().1 .0, units);
        told.solution.create_coin_rest.as_mut().unwrap().1 .0 = handed;
        let lots = CatSpend::new(at.cat().unwrap(), Spend::new(inner.p2_puzzle.ptr(), ctx.alloc(&told).unwrap()));
        let coin = chain.unspent(ben.of.home_of(id)).pop().unwrap();
        let does = Conditions::new().create_coin(ben.of.home(), coin.amount + units - handed, Memos::None);
        let bens = CatSpend::new(chain.unit(coin), key.spend_with_conditions(&mut ctx, does).unwrap());
        Cat::spend_all(&mut ctx, &[lots, bens]).unwrap();
        let (funds, before) = (chain.give(ben.of.home(), TXCH), chain.held(ann.of.home()));
        let payment = at.notarized_payment(&mut ctx, price).unwrap();
        let pays = SettlementLayer.construct_coin_spend(&mut ctx, Coin::new(funds.coin_id(), settlement, price), SettlementPaymentsSolution::new(vec![payment])).unwrap();
        ctx.insert(pays);
        key.spend(&mut ctx, funds, Conditions::new().create_coin(settlement, price, Memos::None).reserve_fee(TXCH - price)).unwrap();
        chain.push(sign_spends_of(T11, &[&ben.of.key], ctx.take()).unwrap()).expect("the chain takes it");
        chain.farm(0);
        assert_eq!(chain.held(ann.of.home()) - before, price, "ann is paid");
        if handed == units {
            sales.insert(0, Sale { height: chain.height(), at: chain.time(), units, price });
        }
        assert_eq!(eve.sales(&chain, &asset).await, sales, "{handed}");
    }
}

/// However many coins the shares lie in, the sale is one, and the price is all
/// that was paid.
#[tokio::test]
async fn a_sale_of_any_number_of_shares_is_one_sale() {
    for (had, coins) in [(1, 1), (3, 2), (7, 3), (15, 4), (31, 5), (63, 6), (100, 7), (63, 8)] {
        let chain = Ledger::new();
        let (ann, ben, asset) = acme(&chain, had).await;
        let cid = Node::with(&chain, 3, 2 * TXCH);
        let mut shares = had;
        if (had, coins) == (63, 8) {
            for more in [1, 2] {
                let sent = ben.ask(&chain, json!({"op": "send", "asset": &asset, "to": ann.home(), "amount": more * UNITS, "fee": TXCH})).await;
                assert!(sent.ok, "{sent:?}");
                chain.farm(0);
                ben.of.settle(&chain).await;
                shares += more;
            }
        }
        let text = ann.offers(&chain, &asset, shares * UNITS, TXCH + shares).await;
        cid.buy(&chain, &text).await;
        let from = ann.of.home_of(crate::chia_resolve::parse_hex32(&asset).unwrap());
        assert_eq!(chain.mempool()[0].coin_spends.iter().filter(|spend| spend.coin.puzzle_hash == from).count(), coins);
        chain.farm(0);
        assert_eq!(cid.sales(&chain, &asset).await, [Sale { height: chain.height(), at: chain.time(), units: shares * UNITS, price: TXCH + shares }]);
    }
}

/// Shares that somebody puts on the counter by hand, as a sale does it. Each
/// cheat below changes one thing about it.
struct Handed {
    units: u64,
    /// What is written on the coin: the price and the name of the payment.
    says: Vec<Vec<u8>>,
    /// Who is paid how much, by which name, …
    paid: (Bytes32, u64, Bytes32),
    /// …and that whoever hands them over has it signed that this is paid.
    is_signed_for: bool,
    /// One more share lies there beside them.
    beside: bool,
}

impl Handed {
    fn by(who: &Node, units: u64, price: u64) -> Self {
        let name = Bytes32::new([7; 32]);
        Self { units, says: vec![price.to_be_bytes().to_vec(), name.to_vec()], paid: (who.of.home(), price, name), is_signed_for: true, beside: false }
    }

    /// It is in the next block.
    fn over(self, chain: &Ledger, who: &Player, asset: Bytes32) {
        let key = StandardLayer::new(who.key.public_key().derive_synthetic());
        let mut ctx = SpendContext::new();
        let coin = chain.unspent(who.home_of(asset)).pop().unwrap();
        let settlement: Bytes32 = SettlementLayer.construct_puzzle(&mut ctx).map(|puzzle| ctx.tree_hash(puzzle).into()).unwrap();
        let says: Vec<Bytes> = self.says.into_iter().map(Bytes::new).collect();
        let mut does = Conditions::new().create_coin(settlement, self.units, ctx.memos(&says).unwrap());
        let mut rest = coin.amount - self.units;
        if self.beside {
            does = does.create_coin(settlement, UNITS, Memos::None);
            rest -= UNITS;
        }
        does = does.create_coin(who.home(), rest, Memos::None);
        // The payment comes out of a coin of its own.
        let (to, price, name) = self.paid;
        let funds = chain.give(who.home(), TXCH);
        let payment = NotarizedPayment::new(name, vec![Payment::new(to, price, ctx.hint(to).unwrap())]);
        if self.is_signed_for {
            let mut asked = RequestedPayments::new();
            asked.fungible_mut(None).push(payment.clone());
            does = does.extend(asked.assertions(&mut ctx, &AssetInfo::new()).unwrap());
        }
        let pays = SettlementLayer.construct_coin_spend(&mut ctx, Coin::new(funds.coin_id(), settlement, price), SettlementPaymentsSolution::new(vec![payment])).unwrap();
        ctx.insert(pays);
        key.spend(&mut ctx, funds, Conditions::new().create_coin(settlement, price, Memos::None).reserve_fee(TXCH - price)).unwrap();
        let does = key.spend_with_conditions(&mut ctx, does).unwrap();
        Cat::spend_all(&mut ctx, &[CatSpend::new(chain.unit(coin), does)]).unwrap();
        chain.push(sign_spends_of(T11, &[&who.key], ctx.take()).unwrap()).expect("the chain takes it");
        chain.farm(0);
    }
}

/// Each of these is on the chain, and nobody takes it for a sale: what is
/// written on a coin alone says nothing about what was paid.
#[tokio::test]
async fn nobody_makes_up_a_price() {
    let price = TXCH / 4;
    let stranger = Bytes32::new([0x55; 32]);
    let cheats: Vec<(&str, Box<dyn Fn(&mut Handed)>)> = vec![
        ("nobody was to pay anything", Box::new(|h| h.is_signed_for = false)),
        ("a tenth of that was paid", Box::new(|h| h.paid.1 /= 10)),
        ("ten times as much was paid", Box::new(|h| h.says[0] = (price / 10).to_be_bytes().to_vec())),
        ("somebody else was paid", Box::new(move |h| h.paid.0 = stranger)),
        ("the payment goes by another name", Box::new(|h| h.says[1] = vec![8; 32])),
        ("it says nothing", Box::new(|h| h.says = Vec::new())),
        ("it says the price alone", Box::new(|h| h.says.truncate(1))),
        ("it says one thing more", Box::new(|h| h.says.push(vec![1]))),
        ("its price has a letter less", Box::new(|h| _ = h.says[0].remove(0))),
        ("its price has a letter more", Box::new(|h| h.says[0].insert(0, 0))),
        ("its name is too short", Box::new(|h| h.says[1].truncate(31))),
        ("one more lies beside them", Box::new(|h| h.beside = true)),
    ];
    for (what, cheat) in &cheats {
        let chain = Ledger::new();
        let (ann, _, asset) = acme(&chain, 100).await;
        let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
        let mut handed = Handed::by(&ann, 2_000, price);
        cheat(&mut handed);
        let beside = u64::from(handed.beside) * UNITS;
        handed.over(&chain, &ann.of, id);
        assert_eq!(chain.held(counter(id)), 2_000 + beside, "{what}");
        assert_eq!(ann.sales(&chain, &asset).await, [], "{what}");
    }
    // As it stands, it is one. So is a sale to oneself: that is paid, too.
    let chain = Ledger::new();
    let (ann, _, asset) = acme(&chain, 100).await;
    let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
    Handed::by(&ann, 2_000, price).over(&chain, &ann.of, id);
    let sale = Sale { height: chain.height(), at: chain.time(), units: 2_000, price };
    assert_eq!(ann.sales(&chain, &asset).await, [sale]);
    // Less than a share is none.
    Handed::by(&ann, UNITS - 1, price).over(&chain, &ann.of, id);
    assert_eq!(ann.sales(&chain, &asset).await, [sale]);
    // Somebody sells 90,000 mojos for that price, and has a coin of as many
    // lie there that only looks like shares.
    let mut ctx = SpendContext::new();
    let (name, funds, from) = (Bytes32::new([7; 32]), chain.give(ann.of.home(), 2 * TXCH), chain.give(ann.of.home(), TXCH));
    let says = ctx.memos(&[Bytes::new(price.to_be_bytes().to_vec()), Bytes::from(name)]).unwrap();
    let payment = NotarizedPayment::new(name, vec![Payment::new(ann.of.home(), price, ctx.hint(ann.of.home()).unwrap())]);
    let mut asked = RequestedPayments::new();
    asked.fungible_mut(None).push(payment.clone());
    let settlement: Bytes32 = SettlementLayer.construct_puzzle(&mut ctx).map(|puzzle| ctx.tree_hash(puzzle).into()).unwrap();
    let does = asked.assertions(&mut ctx, &AssetInfo::new()).unwrap();
    let does = Conditions::new().extend(does).create_coin(settlement, 90_000, says).create_coin(counter(id), 90_000, says).reserve_fee(TXCH - 180_000);
    let key = StandardLayer::new(ann.of.key.public_key().derive_synthetic());
    key.spend(&mut ctx, from, does).unwrap();
    key.spend(&mut ctx, funds, Conditions::new().create_coin(settlement, price, Memos::None).reserve_fee(2 * TXCH - price)).unwrap();
    let pays = SettlementLayer.construct_coin_spend(&mut ctx, Coin::new(funds.coin_id(), settlement, price), SettlementPaymentsSolution::new(vec![payment])).unwrap();
    ctx.insert(pays);
    chain.push(sign_spends_of(T11, &[&ann.of.key], ctx.take()).unwrap()).unwrap();
    chain.farm(0);
    assert!(chain.unspent(counter(id)).iter().any(|coin| coin.amount == 90_000));
    assert_eq!(ann.sales(&chain, &asset).await, [sale]);
}

/// Heaps of coins that only look like shares take the reader a while. They
/// hide no sale: whoever asks is told that there may be more, and gets further
/// with the next try.
#[tokio::test]
async fn heaps_of_false_shares_do_not_hide_a_sale() {
    let chain = Ledger::new();
    let (ann, _, asset) = acme(&chain, 100).await;
    let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
    let cid = Node::with(&chain, 3, TXCH);
    cid.buy(&chain, &ann.offers(&chain, &asset, 3_000, TXCH / 2).await).await;
    chain.farm(0);
    let sale = Sale { height: chain.height(), at: chain.time(), units: 3_000, price: TXCH / 2 };
    chain.farm(0);
    for nth in 0..MOST_SPENDS as u64 {
        chain.give(counter(id), UNITS + nth);
    }
    let told = async |who: &Node| {
        let reply = who.ask(&chain, json!({"op": "sales", "asset": &asset})).await;
        assert!(reply.ok, "{reply:?}");
        (reply.sales.unwrap(), reply.more)
    };
    let eve = Node::new(5);
    let too_many = Some("the chain has more sales than can be read at once: try again".to_string());
    for _ in 0..2 {
        assert_eq!(told(&eve).await, (vec![], too_many.clone()), "not deep yet, so read again");
    }
    chain.farm(40);
    assert_eq!(told(&eve).await, (vec![], too_many));
    assert_eq!(told(&eve).await, (vec![sale], None));
    // What lies deep in the chain is not asked for again.
    let asked = chain.asked();
    assert_eq!(told(&eve).await, (vec![sale], None));
    assert_eq!(chain.asked(), asked);

    // Part of a list is part of an answer, …
    chain.cut_short(&[By::Address]);
    let (_, more) = told(&eve).await;
    assert!(more.unwrap().contains("part"), "it says so");
    chain.cut_short(&[]);
    // …and nodes that have not heard of the latest blocks give none.
    cid.of.settle(&chain).await;
    chain.give(cid.of.home(), TXCH);
    cid.buy(&chain, &ann.offers(&chain, &asset, 1_000, TXCH / 2).await).await;
    chain.farm(0);
    let unsure = async || assert_eq!(why(&eve.ask(&chain, json!({"op": "sales", "asset": &asset})).await), OfferWhy::Chain);
    for (by, blocks) in [(By::Address, 1), (By::Id, 100)] {
        chain.fall_behind(by, blocks);
        unsure().await;
        chain.fall_behind(by, 0);
    }
    let sold_last = chain.coin_records_by_puzzle_hash(counter(id), UNITS, true, None).await.unwrap().records.pop().unwrap();
    chain.hide_the_spend(Some(sold_last.coin.parent_coin_info));
    unsure().await;
    chain.hide_the_spend(None);
    let sold = eve.sales(&chain, &asset).await;
    assert_eq!((sold.len(), sold[0].units), (2, 1_000));
    let maker = chain.mempool().is_empty().then(|| chain.unspent(counter(id))).map(|coins| coins.len());
    assert_eq!(maker, Some(MOST_SPENDS), "the false ones lie there for good");
}

/// Only so many sales are told of: the last ones.
#[tokio::test]
async fn the_last_sales_are_told_of() {
    let chain = Ledger::new();
    let ann = Node::new(1);
    let id = Bytes32::new([0x11; 32]);
    let mut all = Vec::new();
    for nth in 0..MOST_SALES as u64 + 9 {
        let coin = chain.give(counter(id), UNITS + nth);
        let sale = Sale { height: chain.height(), at: nth, units: UNITS + nth, price: nth };
        ann.seen.sold(coin.coin_id(), sale);
        all.insert(0, sale);
        chain.farm(0);
    }
    // (The last that came there was sold by nobody.)
    chain.give(counter(id), UNITS);
    assert_eq!(ann.sales(&chain, &hex::encode(id)).await, all[..MOST_SALES]);
}

/// Whoever sees a founding on its way can put one of their own with the same
/// short name into the block. The company has its shares all the same, and
/// everybody sees that the name is not its own.
#[tokio::test]
async fn a_snatched_name_is_seen_by_everybody() {
    let chain = Ledger::new();
    let (ann, cid) = (Node::with(&chain, 1, TXCH), Node::new(3));
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let sent = ann.found(&chain, &way).await.sent.unwrap();
    let late = chain.drop_waiting().remove(0);
    let (snatched, _) = ByHand::of(&Way::of(2, "ACME", &[(&cid, 100)])).founded(&chain, &cid.of);
    chain.push(late).unwrap();
    chain.farm(0);
    let reply = ann.founded(&chain, &way).await;
    assert_eq!((reply.founding.map(|f| f.asset), reply.first.map(|f| f.asset)), (Some(sent.asset), Some(hex::encode(snatched))));
}

#[tokio::test]
async fn a_founding_that_cannot_be_is_refused_before_anything_is_sent() {
    let chain = Ledger::new();
    let (ann, ben) = (Node::with(&chain, 1, TXCH), Node::new(2));
    let way = Way::of(1, "ACME", &[(&ann, 60), (&ben, 40)]);
    let with = |key: &str, value: Value| {
        let mut asked = way.ask("found");
        asked[key] = value;
        asked
    };
    let hands = |hands: &[(String, u64)]| json!(hands.iter().map(|(to, shares)| json!({"to": to, "shares": shares})).collect::<Vec<_>>());
    let (a, b) = (ann.home(), ben.home());
    for (key, value) in [
        ("code", json!("AB")),
        ("code", json!("ABCDEF")),
        ("code", json!("acme")),
        ("code", json!("AC1E")),
        ("company", json!("")),
        ("company", json!("A".repeat(42))),
        ("company", json!(format!("{}B", "A".repeat(42)))), // the same bytes in another spelling
        ("line", json!("nonsense")),
        ("by", json!("ann")),
        ("sig", json!("")),
        ("sig", json!(URL_SAFE_NO_PAD.encode(word(2, way.company, way.line).1))),
        ("hands", hands(&[])),
        ("hands", hands(&[(a.clone(), 99)])),
        ("hands", hands(&[(a.clone(), 100), (b.clone(), 1)])),
        ("hands", hands(&[(a.clone(), 100), (b.clone(), 0)])),
        ("hands", hands(&[(a.clone(), 50), (a.clone(), 50)])),
        ("hands", hands(&[(a.clone(), u64::MAX), (b.clone(), 101)])),
        ("hands", hands(&[(hex::encode(MARKS_LIE_AT), 100)])),
        ("hands", hands(&[("0x12".into(), 100)])),
    ] {
        assert_eq!(why(&ann.ask(&chain, with(key, value.clone())).await), OfferWhy::Refused, "{key} {value}");
    }
    let cost = ann.ask(&chain, way.ask("check")).await.cost.unwrap();
    assert_eq!(why(&ann.ask(&chain, with("fee", json!(cost.fee - 1))).await), OfferWhy::Other, "more than was shown");

    // The wallet: empty, too small, or in too small coins.
    assert_eq!(why(&ben.found(&chain, &way).await), OfferWhy::Empty);
    for _ in 0..3 {
        chain.give(ben.of.home(), cost.total - 1);
    }
    let reply = ben.found(&chain, &way).await;
    assert_eq!((why(&reply), reply.reach), (OfferWhy::Short, Some(cost.total - 1)));
    chain.cut_short(&[By::Address]);
    assert_eq!(why(&ben.found(&chain, &way).await), OfferWhy::Chain, "the wallet may hold more than that");
    chain.cut_short(&[]);
    chain.give(ben.of.home(), cost.total);
    assert_eq!(chain.waiting(), 0);
    assert!(ben.found(&chain, &way).await.ok, "one coin of just that much is enough");
    chain.farm(0);
    assert!(ann.founded(&chain, &way).await.founding.is_some());
}

/// Without a wallet everything can be looked up, and nothing be done. A chain
/// that is silent is not one that says no.
#[tokio::test]
async fn without_a_wallet_or_an_answer() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let asset = ann.found(&chain, &way).await.sent.unwrap().asset;
    chain.farm(0);
    let company = URL_SAFE_NO_PAD.encode(way.company);
    let proof = ann.ask(&chain, json!({"op": "prove", "company": &company, "who": "ann"})).await.proof.unwrap();
    let ask = |op: &str| {
        let mut asked = way.ask(op);
        for (key, value) in [("asset", json!(&asset)), ("assets", json!([&asset])), ("homes", json!([ann.home()])), ("to", json!("11".repeat(32))), ("amount", json!(1_000)), ("who", json!("ann"))] {
            asked[key] = value;
        }
        asked["claims"] = json!([{"who": "ann", "key": &proof.key, "sig": &proof.sig}, {"who": "ben", "key": &proof.key, "sig": &proof.sig}]);
        asked
    };
    let bare = Node::new(9);
    let looks = ["founded", "code", "held", "sales", "decided", "marks", "proven"].map(|op| (op, true));
    let does = ["check", "found", "have", "weigh", "send", "ready", "decide", "prove"].map(|op| (op, false));
    for (op, ok) in looks.into_iter().chain(does) {
        let reply = bare.ask_with(&chain, None, ask(op)).await;
        assert_eq!((reply.ok, reply.error.as_deref(), reply.why), (ok, (!ok).then_some("no wallet"), (!ok).then_some(OfferWhy::Off)), "{op}");
    }
    let reply = bare.ask_with(&chain, None, ask("proven")).await;
    assert_eq!(reply.proven, Some(vec![Some(ann.home()), None]));
    ann.of.settle(&chain).await;
    chain.go_silent(true);
    for op in ["founded", "code", "held", "sales", "decided", "marks", "check", "found", "have", "weigh", "send", "ready", "decide"] {
        let ben = Node { of: ann.of.again(), seen: Seen::default() };
        assert_eq!(why(&ben.ask(&chain, ask(op)).await), OfferWhy::Chain, "{op}");
    }
}

/// A founding that went out unanswered may be on its way: the node says so
/// and starts no second one.
#[tokio::test]
async fn a_founding_that_nobody_answers_may_have_gone_out() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    chain.give(ann.of.home(), TXCH);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    chain.lose_the_next_answer();
    let reply = ann.found(&chain, &way).await;
    assert!(reply.ok && reply.unanswered.is_some() && reply.sent.is_some(), "{reply:?}");
    assert_eq!(why(&ann.found(&chain, &way).await), OfferWhy::Busy);
    // Another company does not have to wait for it.
    assert!(ann.found(&chain, &Way::of(2, "OTHER", &[(&ann, 100)])).await.ok);
    // It was lost after all, and over once no block can hold it any more.
    chain.drop_waiting();
    chain.turn_away(Some("UNKNOWN_UNSPENT"));
    chain.farm(PAY_WINDOW_BLOCKS + 20);
    ann.of.settle(&chain).await;
    ann.of.settle(&chain).await;
    chain.turn_away(None);
    assert!(ann.found(&chain, &way).await.ok);
    chain.farm(0);
    assert!(ann.founded(&chain, &way).await.founding.is_some());
}

/// What the page asks and is told, letter for letter.
#[tokio::test]
async fn the_page_reads_every_answer() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let said = |reply: &SharesReply| serde_json::to_string(reply).unwrap();
    let Cost { fee, total } = ann.ask(&chain, way.ask("check")).await.cost.unwrap();
    assert_eq!(said(&ann.ask(&chain, way.ask("check")).await), format!(r#"{{"op":"check","ok":true,"net":"testnet11","cost":{{"fee":{fee},"total":{total}}}}}"#));
    let reply = ann.found(&chain, &way).await;
    let asset = reply.sent.clone().unwrap().asset;
    assert_eq!(said(&reply), format!(r#"{{"op":"found","ok":true,"net":"testnet11","sent":{{"asset":"{asset}","amount":100000,"fee":{fee}}}}}"#));
    let height = chain.height();
    assert_eq!(said(&ann.founded(&chain, &way).await), format!(r#"{{"op":"founded","ok":true,"net":"testnet11","height":{height}}}"#));
    chain.farm(0);
    let (height, at) = (chain.height(), chain.time());
    let shares = format!(r#"{{"asset":"{asset}","height":{height},"at":{at}}}"#);
    assert_eq!(said(&ann.founded(&chain, &way).await), format!(r#"{{"op":"founded","ok":true,"net":"testnet11","height":{height},"founding":{shares},"first":{shares}}}"#));
    assert_eq!(said(&ann.ask(&chain, json!({"op": "code", "code": "ACME"})).await), format!(r#"{{"op":"code","ok":true,"net":"testnet11","height":{height},"first":{shares}}}"#));
    let home = ann.home();
    assert_eq!(
        said(&ann.ask(&chain, json!({"op": "have", "assets": [&asset]})).await),
        format!(r#"{{"op":"have","ok":true,"net":"testnet11","have":[{{"units":100000,"free":100000}}],"home":"{home}","address":"{}"}}"#, crate::chia_wallet::receive_address(T11, &ann.of.key))
    );
    assert_eq!(
        said(&ann.ask(&chain, json!({"op": "held", "asset": &asset, "homes": [&home]})).await),
        format!(r#"{{"op":"held","ok":true,"net":"testnet11","height":{height},"held":[100000]}}"#)
    );
    assert_eq!(
        said(&ann.ask(&chain, json!({"op": "was", "asset": &asset, "homes": [&home, &home], "ats": [height, height + 1]})).await),
        format!(r#"{{"op":"was","ok":true,"net":"testnet11","height":{height},"was":[100000,null]}}"#)
    );
    let company = URL_SAFE_NO_PAD.encode(way.company);
    let reply = ann.ask(&chain, json!({"op": "prove", "company": &company, "who": "ann"})).await;
    let Proof { key, sig, .. } = reply.proof.clone().unwrap();
    assert_eq!(said(&reply), format!(r#"{{"op":"prove","ok":true,"net":"testnet11","proof":{{"key":"{key}","sig":"{sig}","to":"{home}"}}}}"#));
    let claims = json!([{"who": "ann", "key": key, "sig": sig}, {"who": "ben", "key": key, "sig": sig}]);
    assert_eq!(
        said(&ann.ask(&chain, json!({"op": "proven", "company": &company, "claims": claims})).await),
        format!(r#"{{"op":"proven","ok":true,"net":"testnet11","proven":["{home}",null]}}"#)
    );
    let decision = Decision::of(1, 7);
    let cost = format!(r#""cost":{{"fee":{MARKS_FEE},"total":{}}}"#, MARKS_FEE + 3);
    ann.of.settle(&chain).await;
    for op in ["ready", "decide"] {
        assert_eq!(said(&ann.ask(&chain, decision.ask(op, &asset)).await), format!(r#"{{"op":"{op}","ok":true,"net":"testnet11",{cost}}}"#));
    }
    assert_eq!(said(&ann.ask(&chain, decision.ask_of(&asset, &[&ann])).await), format!(r#"{{"op":"decided","ok":true,"net":"testnet11","height":{height}}}"#));
    chain.farm(0);
    let marked = |line: u8, height: u32, at: u64, more: &str| {
        format!(r#"{{"line":"{}","height":{height},"at":{at},"from":"{home}","units":100000{more}}}"#, URL_SAFE_NO_PAD.encode([line; 32]))
    };
    let (later, then) = (chain.height(), chain.time());
    assert_eq!(
        said(&ann.ask(&chain, decision.ask_of(&asset, &[&ann])).await),
        format!(r#"{{"op":"decided","ok":true,"net":"testnet11","height":{later},"held":[100000],"mark":{}}}"#, marked(7, later, then, ""))
    );
    assert_eq!(
        said(&ann.ask(&chain, decision.ask("marks", &asset)).await),
        format!(
            r#"{{"op":"marks","ok":true,"net":"testnet11","height":{later},"marks":[{},{}]}}"#,
            marked(101, height, at, &format!(r#","asset":"{asset}""#)),
            marked(7, later, then, "")
        )
    );
    let sales = || ann.ask(&chain, json!({"op": "sales", "asset": &asset}));
    assert_eq!(said(&sales().await), format!(r#"{{"op":"sales","ok":true,"net":"testnet11","height":{later},"sales":[]}}"#));
    let ben = Node::with(&chain, 2, TXCH);
    ben.buy(&chain, &ann.offers(&chain, &asset, 3_000, TXCH / 2).await).await;
    chain.farm(0);
    let (height, at) = (chain.height(), chain.time());
    let sale = format!(r#"{{"height":{height},"at":{at},"units":3000,"price":{}}}"#, TXCH / 2);
    assert_eq!(said(&sales().await), format!(r#"{{"op":"sales","ok":true,"net":"testnet11","height":{height},"sales":[{sale}]}}"#));
    let no = ann.ask(&chain, Way { code: "AC", ..way }.ask("check")).await;
    assert_eq!(said(&no), r#"{"op":"check","ok":false,"net":"testnet11","error":"a short name is three to five letters, A to Z, and none that goods or coins have","why":"refused"}"#);
    assert_eq!(why(&ann.ask(&chain, json!({"op": "melt"})).await), OfferWhy::Refused);
}

/// More than any page needs is refused rather than worked through.
#[tokio::test]
async fn a_question_has_its_limits() {
    let chain = Ledger::new();
    let ann = Node::with(&chain, 1, TXCH);
    let company = URL_SAFE_NO_PAD.encode([1; 32]);
    let ids = |n: usize| json!(vec!["11".repeat(32); n]);
    let claims = |n: usize| json!(vec![json!({"who": "ann", "key": "", "sig": ""}); n]);
    for (asked, ok) in [
        (json!({"op": "have", "assets": ids(32)}), true),
        (json!({"op": "have", "assets": ids(33)}), false),
        (json!({"op": "have", "assets": ["ACME"]}), false),
        (json!({"op": "held", "asset": "11".repeat(32), "homes": ids(100)}), true),
        (json!({"op": "held", "asset": "11".repeat(32), "homes": ids(101)}), false),
        (json!({"op": "held", "asset": "", "homes": ids(1)}), false),
        (json!({"op": "was", "asset": "11".repeat(32), "homes": ids(100), "ats": vec![1; 100]}), true),
        (json!({"op": "was", "asset": "11".repeat(32), "homes": ids(101), "ats": vec![1; 101]}), false),
        (json!({"op": "was", "asset": "11".repeat(32), "homes": ids(2), "ats": [1]}), false),
        (json!({"op": "was", "asset": "11".repeat(32), "homes": ids(1), "ats": [1, 1]}), false),
        (json!({"op": "sales", "asset": "11".repeat(32)}), true),
        (json!({"op": "sales", "asset": "ACME"}), false),
        (json!({"op": "decided", "company": &company, "line": &company, "by": &company, "asset": "11".repeat(32), "homes": ids(100)}), true),
        (json!({"op": "decided", "company": &company, "line": &company, "by": &company, "asset": "11".repeat(32), "homes": ids(101)}), false),
        (json!({"op": "decided", "company": "ACME", "line": &company, "by": &company, "asset": "11".repeat(32), "homes": ids(1)}), false),
        (json!({"op": "decided", "company": &company, "line": "", "by": &company, "asset": "11".repeat(32), "homes": ids(1)}), false),
        (json!({"op": "decided", "company": &company, "line": &company, "by": "ann", "asset": "11".repeat(32), "homes": ids(1)}), false),
        (json!({"op": "marks", "company": "ACME", "asset": "11".repeat(32)}), false),
        (json!({"op": "marks", "company": &company, "asset": ""}), false),
        (json!({"op": "proven", "company": &company, "claims": claims(100)}), true),
        (json!({"op": "proven", "company": &company, "claims": claims(101)}), false),
        (json!({"op": "proven", "company": "ACME", "claims": claims(1)}), false),
        (json!({"op": "prove", "company": &company, "who": "ann"}), true),
        (json!({"op": "prove", "company": &company, "who": "ann are those of ben"}), false),
        (json!({"op": "prove", "company": "ACME", "who": "ann"}), false),
    ] {
        let reply = ann.ask(&chain, asked.clone()).await;
        assert_eq!((reply.ok, reply.why), (ok, (!ok).then_some(OfferWhy::Refused)), "{asked}");
    }
}

/// What a node says a coin's spend was is held against the coin's own id. (Two
/// nodes are asked, and have to agree. This is for when both of them lie.)
#[test]
fn a_spend_of_another_coin_proves_nothing() {
    let chain = Ledger::new();
    let ann = Node::new(1);
    let way = Way::of(1, "ACME", &[(&ann, 100)]);
    let coin = chain.give(ann.of.home(), TXCH);
    let elsewhere = Coin::new(coin.parent_coin_info, Bytes32::new([1; 32]), coin.amount);
    let spends = |f: ByHand| {
        let (bundle, _) = f.signed_out_of(coin, &chain, &ann.of);
        let of = |spend: &chia_protocol::CoinSpend| crate::chia_chain::PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() };
        let (first, second) = bundle.coin_spends.iter().partition::<Vec<_>, _>(|s| s.coin == coin);
        (of(first[0]), of(second[0]))
    };
    let (first, second) = spends(ByHand::of(&way));
    let (_, other) = spends(ByHand { hands: vec![(ann.of.home(), 40_000), (Bytes32::new([1; 32]), 60_000)], ..ByHand::of(&way) });
    assert!(Making::read(T11, coin, &first).unwrap().finished(&second).is_some());
    assert!(Making::read(T11, coin, &first).unwrap().finished(&other).is_none());
    let (first_there, _) = spends(ByHand { rest: (Some(elsewhere.puzzle_hash), None), ..ByHand::of(&way) });
    assert!(Making::read(T11, elsewhere, &first_there).is_none());

    let (asset, all) = (made_by(coin.coin_id()), Making::read(T11, coin, &first).unwrap().made);
    assert_eq!(units_of(all, &second, asset).unwrap().unwrap().coin, all);
    assert!(units_of(all, &second, Bytes32::new([1; 32])).unwrap().is_none(), "units of something else");
    assert!([first, other].iter().all(|spend| units_of(all, spend, asset).is_err()), "that says nothing of this coin");
}

// ── Stories ──────────────────────────────────────────────────────────────────

/// How many stories are told at every run of the tests.
const STORIES: u64 = 3;

#[tokio::test]
async fn whatever_happens_everybody_names_the_same_shares() {
    let mut told = [0; 4];
    for seed in 0..STORIES {
        let story = story(seed).await;
        told = std::array::from_fn(|i| told[i] + story[i]);
    }
    let [founded, sent, sold, decided] = told;
    println!("{founded} companies had their shares, {sent} parcels and {sold} offers came to somebody, {decided} things were decided");
    assert!(founded >= 2 * STORIES && sent >= STORIES && sold >= STORIES && decided >= STORIES);
}

/// Four players found companies under three short names, some of them twice
/// and some falsely, decide things, and send, offer, take and take back shares
/// at random, whole offers and parts of lots, and the latest blocks are undone
/// now and then. All the while every node names the same foundings, the ones
/// that were first on the chain, and says of each decision since when it
/// stands and who had the shares then. In the end all shares of each company
/// are somewhere, in whole, and every node sees who holds how many.
async fn story(seed: u64) -> [u64; 4] {
    use rand::{rngs::StdRng, seq::SliceRandom, Rng, SeedableRng};
    let mut dice = StdRng::seed_from_u64(seed);
    let chain = Ledger::new();
    let players: [Node; 4] = [1, 2, 3, 4].map(Node::new);
    for player in &players {
        for part in 1..=6 {
            chain.give(player.of.home(), part * TXCH);
        }
    }
    let hands = |dice: &mut StdRng| {
        let first = dice.gen_range(1..=100);
        let [one, other] = [dice.gen_range(0..4), dice.gen_range(0..4)];
        let mut hands = vec![(players[one].home(), first)];
        match first {
            100 => {}
            _ if one == other => hands[0].1 = 100,
            _ => hands.push((players[other].home(), 100 - first)),
        }
        hands
    };
    let ways: Vec<Way> = (0..6)
        .map(|n| Way { company: [n + 1; 32], line: [n + 101; 32], by: n + 1, code: ["ACME", "OTHER", "XYZ"][usize::from(n % 3)], hands: hands(&mut dice) })
        .collect();
    // Somebody with a tool of their own, whose coins no node minds.
    let rogue = Player::new(9);
    // Every true founding that was made, by the coin that it was made out of.
    let mut made: Vec<(usize, Bytes32)> = Vec::new();
    let holder = |dice: &mut StdRng, made: &[(usize, Bytes32)]| {
        let asset = made_by(made.choose(dice)?.1);
        let holders: Vec<&Node> = players.iter().filter(|p| chain.held(p.of.home_of(asset)) > 0).collect();
        holders.choose(dice).map(|who| (*who, hex::encode(asset)))
    };
    let decisions: Vec<Decision> = (0..6).map(|n| Decision { line: [n + 51; 32], ..Decision::of(n % 3 + 1, 0) }).collect();
    // …and every mark that was left for one, in the same way, and where from.
    let mut left: Vec<(usize, Bytes32, Bytes32)> = Vec::new();
    let mut offers: Vec<String> = Vec::new();
    let mut sent = 0;
    for _ in 0..75 {
        let who = &players[dice.gen_range(0..4)];
        let n = dice.gen_range(0..ways.len());
        // (What a wallet sends stands against what somebody sent by hand out
        // of the same coin just before, and comes to nothing.)
        let waiting = chain.waiting();
        match dice.gen_range(0..21) {
            0..=1 => {
                if who.found(&chain, &ways[n]).await.ok && chain.waiting() > waiting {
                    let spends = chain.mempool().pop().unwrap().coin_spends;
                    made.push((n, spends.iter().find(|s| s.coin.puzzle_hash == who.of.home()).unwrap().coin.coin_id()));
                }
            }
            2 => {
                let (bundle, _, coin) = ByHand::of(&ways[n]).signed(&chain, &rogue);
                if chain.push(bundle).is_ok() {
                    made.push((n, coin.coin_id()));
                }
            }
            3 => {
                let mut cheat = ByHand::of(&ways[n]);
                match dice.gen_range(0..5) {
                    0 => cheat.aside = 1,
                    1 => cheat.units = None,
                    2 => cheat.hidden = Some(Bytes32::new([3; 32])),
                    3 => cheat.company = None,
                    _ => cheat.worked_out = true,
                }
                let (bundle, _, _) = cheat.signed(&chain, &rogue);
                let _ = chain.push(bundle);
            }
            4..=5 => {
                let Some((who, asset)) = holder(&mut dice, &made) else { continue };
                let to = players[dice.gen_range(0..4)].home();
                let send = json!({"op": "send", "asset": asset, "to": to, "amount": dice.gen_range(1..=30) * UNITS, "fee": TXCH});
                sent += u64::from(who.ask(&chain, send).await.ok);
            }
            6..=8 => {
                let Some((who, asset)) = holder(&mut dice, &made) else { continue };
                let give = dice.gen_range(1..=30);
                let mut make = json!({"op": "make", "give": {"asset": asset, "amount": give * UNITS}, "want": {"amount": TXCH / 10 + offers.len() as u64}, "ends": chain.time() + 1800, "holds": MOST_AMOUNT});
                if dice.gen_bool(0.5) {
                    make["least"] = json!(dice.gen_range(1..=give.min(4)) * UNITS);
                }
                offers.extend(who.of.ask(&chain, make).await.offer.and_then(|offer| offer.text));
            }
            9..=11 => {
                let Some(text) = offers.choose(&mut dice) else { continue };
                if text.starts_with("partial1") {
                    who.buy_part(&chain, text, dice.gen_range(1..=12) * UNITS).await;
                    continue;
                }
                let read = who.of.ask(&chain, json!({"op": "check", "text": text})).await;
                let Some(offer) = read.offer else { continue };
                who.of.ask(&chain, json!({"op": "take", "text": text, "give": offer.terms.give, "want": offer.terms.want, "fee": TXCH})).await;
            }
            12 => {
                let Some(text) = offers.choose(&mut dice) else { continue };
                who.of.ask(&chain, json!({"op": "back", "text": text, "fee": TXCH})).await;
            }
            13..=14 => {
                let Some((_, asset)) = holder(&mut dice, &made) else { continue };
                if who.ask(&chain, decisions[n].ask("decide", &asset)).await.ok && chain.waiting() > waiting {
                    left.push((n, chain.mempool().pop().unwrap().coin_spends[0].coin.coin_id(), who.of.home()));
                }
            }
            15 => {
                // By hand, by somebody who may have no share, or in nobody's name.
                let mut by_hand = decisions[n].by_hand();
                let is_false = dice.gen_bool(0.3);
                if is_false {
                    by_hand.company.as_mut().unwrap().2[2] = vec![0; 64];
                }
                let by = if dice.gen_bool(0.3) { &rogue } else { &who.of };
                let (bundle, _, coin) = by_hand.signed(&chain, by);
                if chain.push(bundle).is_ok() && !is_false {
                    left.push((n, coin.coin_id(), by.home()));
                }
            }
            16 => chain.undo(dice.gen_range(1..=PAID_BLOCKS), dice.gen_bool(0.5)),
            _ => {
                chain.farm(dice.gen_range(0..20));
                for player in &players {
                    player.of.settle(&chain).await;
                }
            }
        }
        // What is on the chain by now, and which of them came first.
        let there: Vec<(u32, Bytes32, usize)> = made.iter().filter_map(|(n, coin)| chain.spent_at(*coin).map(|height| (height, *coin, *n))).collect();
        let first = |is_it: &dyn Fn(usize) -> bool| there.iter().filter(|(_, _, n)| is_it(*n)).min().map(|(height, coin, _)| (hex::encode(made_by(*coin)), *height));
        let who = &players[dice.gen_range(0..4)];
        let reply = who.founded(&chain, &ways[n]).await;
        let read = |f: Option<Founding>| f.map(|f| (f.asset, f.height));
        assert_eq!(read(reply.founding), first(&|m| m == n), "seed {seed}: company {n}");
        assert_eq!(read(reply.first), first(&|m| ways[m].code == ways[n].code), "seed {seed}: {}", ways[n].code);
        let (asset, _) = first(&|_| true).unwrap_or_else(|| ("00".repeat(32), 0));
        let reply = who.ask(&chain, decisions[n].ask_of(&asset, &players.each_ref())).await;
        let id = crate::chia_resolve::parse_hex32(&asset).unwrap();
        let had_one = |from: Bytes32, height: u32| chain.held_at(CatInfo::new(id, None, from).puzzle_hash().into(), height) >= UNITS;
        let since = left.iter().filter(|(m, ..)| *m == n).filter_map(|(_, coin, from)| chain.spent_at(*coin).filter(|height| had_one(*from, *height))).min();
        let had = since.map(|height| players.each_ref().map(|p| chain.held_at(p.of.home_of(id), height)).to_vec());
        assert_eq!((reply.error, reply.mark.map(|mark| mark.height), reply.held), (None, since, had), "seed {seed}: decision {n}");
    }
    chain.farm(100);
    // What was sold, as the offers say it, and what still lies apart in one.
    let mut sales: HashMap<String, Vec<(u32, u64, u64)>> = HashMap::new();
    let mut apart: HashMap<String, u64> = HashMap::new();
    for text in &offers {
        let seen = players[0].of.ask(&chain, json!({"op": "look", "offers": [text]})).await.seen.unwrap().remove(0).unwrap();
        let (asset, whole) = (seen.terms.give.asset.unwrap(), (seen.height, seen.terms.give.amount, seen.terms.want.amount));
        let sold = sales.entry(asset.clone()).or_default();
        match seen.parts {
            Some(parts) => sold.extend(parts.iter().map(|part| (part.height, part.amount, part.cost))),
            None if seen.word == crate::chia_offer::OfferWord::Paid => sold.push((whole.0.unwrap(), whole.1, whole.2)),
            None => {}
        }
        if seen.apart.is_some() {
            *apart.entry(asset).or_default() += seen.left.unwrap();
        }
    }
    let homes: Vec<String> = players.iter().map(Node::home).collect();
    let mut founded = 0;
    for (_, coin) in &made {
        if chain.spent_at(*coin).is_none() {
            continue;
        }
        founded += 1;
        let asset = made_by(*coin);
        let truth: Vec<u64> = players.iter().map(|p| chain.held(p.of.home_of(asset))).collect();
        assert_eq!(truth.iter().sum::<u64>() + apart.get(&hex::encode(asset)).unwrap_or(&0), ALL_UNITS, "seed {seed}");
        for (player, units) in players.iter().zip(&truth) {
            let held = player.ask(&chain, json!({"op": "held", "asset": hex::encode(asset), "homes": &homes})).await;
            assert_eq!((held.error, held.held), (None, Some(truth.clone())), "seed {seed}");
            let have = player.ask(&chain, json!({"op": "have", "assets": [hex::encode(asset)]})).await;
            assert_eq!((have.error, have.have.map(|have| have[0].units)), (None, Some(*units)), "seed {seed}");
        }
    }
    // What was sold, and for how much, is the same whoever looks for it, and
    // is just what became of all the offers.
    let sold = sales.values().map(Vec::len).sum::<usize>() as u64;
    for (_, coin) in made.iter().filter(|(_, coin)| chain.spent_at(*coin).is_some()) {
        let asset = hex::encode(made_by(*coin));
        let mut truth = sales.remove(&asset).unwrap_or_default();
        truth.sort();
        for player in &players {
            let told = player.sales(&chain, &asset).await;
            assert!(told.is_sorted_by_key(|sale| std::cmp::Reverse(sale.height)), "seed {seed}: the last first");
            let mut told: Vec<_> = told.into_iter().map(|sale| (sale.height, sale.units, sale.price)).collect();
            told.sort();
            assert_eq!(told, truth, "seed {seed}");
        }
    }
    let decided = decisions.iter().enumerate().filter(|(n, _)| left.iter().any(|(m, coin, _)| m == n && chain.spent_at(*coin).is_some())).count() as u64;
    [founded, sent, sold, decided]
}
