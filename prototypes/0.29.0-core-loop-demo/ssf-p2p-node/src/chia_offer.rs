//! ⛓️🤝 Offers: a trade of test coins and of units on Chia (a company's
//! shares, later on) that anybody may take, the node's half. On Chia's test
//! network only ([`MAINNET_NO_OFFERS`]).
//!
//! **What an offer is.** One side of a trade, signed: "these coins of mine
//! may be taken by whoever pays me that". It is a piece of text, `offer1…`,
//! as every Chia wallet writes it. The chain takes both sides in one go or
//! neither, so nobody hands anything over first, no third party holds
//! anything, and the seller may be away.
//!
//! **The seller** has it made with `make`: out of the wallet's own coins,
//! for a payment to the wallet's own address, up to an end that the chain
//! itself holds it to. Its coins are then left out of every other payment of
//! this node, across a restart too (`chia_publish::WalletLease::is_taken`),
//! until it has ended. `back` takes one back before that, which costs a
//! spend: only a coin that is gone keeps anybody from taking the offer.
//!
//! **The buyer** has the text looked over with `check`, which works the whole
//! trade through against a wallet that does not exist: what is offered, what
//! is asked, the end, and that nothing else is in there. `take` does the same
//! with the player's own coins and sends it, and refuses an offer that is not
//! what the player was shown.
//!
//! **Anybody** asks `look` what became of offers. One counts as sold only by
//! the seller's own spend on the chain, which names the payment and cannot
//! have been in a block without it ([`OfferWord`]). That the coins are gone
//! says nothing: the seller may have taken them back.
//!
//! Two who take one offer at the same time: the chain has room for one of
//! them. The other's spend is refused whole, and costs nothing.
//!
//! **A lot** (`parts.rs`) is an offer that several can take, each a part of
//! it, `partial1…`. It is made with a `least`, and the same ops serve it.
//! Once somebody has bought from it, what is left lies in a coin of its own
//! on the chain: `look` follows it from sale to sale, and `back` brings the
//! rest home, which nothing else does, not even the end.
//!
//! **Outside of the game** (`splash.rs`): `show` hands one of this node's own
//! offers to a Splash program that the player runs on this computer, and
//! `heard` tells of those that came in from there. Both only as the page asks.
#![cfg(feature = "chia-read")]

use serde::{Deserialize, Serialize};

use crate::chia_faucet::FaucetContext;
use crate::chia_network::ChiaNet;

// The ops themselves, which need the wallet and what makes a spend. A
// company's shares (chia_shares.rs) are handed over from the same desk.
#[cfg(feature = "chia-publish")]
pub(crate) mod desk;
// What an offer says, written and read.
#[cfg(feature = "chia-publish")]
pub(crate) mod form;
// An offer that can be taken in parts: what it says, …
#[cfg(feature = "chia-publish")]
mod parts;
// …and the ops with it.
#[cfg(feature = "chia-publish")]
mod parts_desk;
// The offers that this node made, and their coins.
#[cfg(feature = "chia-publish")]
mod kept;
// Offers that go outside of the game, and those that come from there.
#[cfg(feature = "chia-publish")]
pub(crate) mod splash;
// The text that an offer travels as.
#[cfg(feature = "chia-publish")]
mod text;
#[cfg(all(test, feature = "chia-publish"))]
pub(crate) mod ledger;
#[cfg(all(test, feature = "chia-publish"))]
pub(crate) mod parts_tests;
#[cfg(all(test, feature = "chia-publish"))]
mod splash_tests;
#[cfg(all(test, feature = "chia-publish"))]
pub(crate) mod tests;

#[cfg(feature = "chia-publish")]
pub use kept::{BOOK, OFFERS_FILE};

/// Which units of `asset` the spend `spend` of `coin` sold, if it is on the
/// chain: through an offer that this program wrote, or out of a lot.
#[cfg(feature = "chia-publish")]
pub(crate) fn sold(coin: chia_protocol::Coin, spend: &crate::chia_chain::PuzzleAndSolution, asset: chia_protocol::Bytes32) -> Option<form::Sold> {
    form::sold(coin, spend, asset).or_else(|| parts::sold(coin, spend, asset))
}

/// 🛑 The answer to everything here off a test network.
pub const MAINNET_NO_OFFERS: &str =
    "Offers for real coins are not switched on: this node makes, and takes, offers on Chia's test network only.";

/// How long an offer stands at most: seven days, as a listing on the market
/// does.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const MOST_OFFER_SECS: u64 = 7 * 24 * 3600;

/// How long an offer has to stand at least when it is made, and still has to
/// when it is taken: a spend takes a minute or two to get into a block.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const LEAST_OFFER_SECS: u64 = 5 * 60;

/// How long after its end an offer is given up. The chain goes by the time
/// in the block before, which is a few minutes old at most, and this
/// computer's clock may be off as well.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const ENDED_SECS: u64 = 10 * 60;

/// How deep the trade has to be on the chain to be called paid, as for a
/// payment between players.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build looks at none
pub const PAID_BLOCKS: u32 = crate::chia_pay::PAID_BLOCKS;

/// The least amount of test coins in an offer, on either side: what a
/// payment between players has to be too (`chia_pay`).
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const LEAST_COINS_MOJOS: u64 = crate::chia_pay::LEAST_PRICE_MOJOS;

/// The most of anything in one offer: what the page can still count exactly.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const MOST_AMOUNT: u64 = (1 << 53) - 1;

/// The most offers one `look` may name.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build looks at none
pub const MAX_OFFERS_ASKED: usize = 32;

/// One side of an offer.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct Goods {
    /// Which units on Chia, by their asset id (hex). None: test coins, in
    /// mojos.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset: Option<String>,
    pub amount: u64,
}

/// What an offer comes to, as it was read out of its text.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Terms {
    /// What the seller gives…
    pub give: Goods,
    /// …and what for.
    pub want: Goods,
    /// The end, unix seconds. None: it stands until it is taken, or taken
    /// back, as some do that other wallets made.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ends: Option<u64>,
    /// It can be taken in parts, of this much of `give` at least. None: only
    /// whole.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub least: Option<u64>,
}

/// `{ "op": "weigh" | "make" | "check" | "take" | "back" | "look" | "splash" |
/// "show" | "heard", … }`
/// - `weigh`: how much would lie still for an offer of `give` for `want`, up to
///   `ends`. It fails with the reason for which `make` would.
/// - `make`: that offer, out of coins that hold no more than `holds`, which is
///   what `weigh` said. With `least`: a lot, of which a buyer takes that much
///   of `give` or more.
/// - `check`: what the offer `text` says, and what taking it costs, or, of this
///   wallet's own, taking it back. Of a lot: taking `part` of it.
/// - `take`: the offer `text`, which gives `give` for `want`, for a `fee` to
///   the network of what `check` said at most. Of a lot: that part of it.
/// - `back`: this wallet's own offer `text`, no longer on offer, for a `fee` of
///   what `check` said at most.
/// - `look`: what became of `offers`, or of this node's own when none is
///   named. Nothing for a text that is no offer.
/// - `splash`: whether a Splash program answers at the port `port` of this
///   computer, and what came in from it.
/// - `show`: this node's own offer `text`, handed to the Splash program there.
/// - `heard`: the offers from outside of the game that give units of `assets`.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build reads the op alone
#[derive(Deserialize, Debug)]
struct OfferRequest {
    op: String,
    #[serde(default)]
    give: Option<Goods>,
    #[serde(default)]
    want: Option<Goods>,
    #[serde(default)]
    ends: u64,
    #[serde(default)]
    least: u64,
    #[serde(default)]
    part: u64,
    #[serde(default)]
    holds: u64,
    #[serde(default)]
    fee: u64,
    #[serde(default)]
    text: String,
    #[serde(default)]
    offers: Vec<String>,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    assets: Vec<String>,
}

/// An offer as `make` and `check` answer it.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct OfferRead {
    /// Its name here: the SHA-256 of its text, hex.
    pub id: String,
    #[serde(flatten)]
    pub terms: Terms,
    /// This wallet made it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub own: bool,
    /// `make`: the text itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// `check`: what the network takes from whoever takes it, in mojos: this
    /// wallet as it is now, or one that pays with a single coin when this one
    /// cannot take it. Of this wallet's own: for taking it back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fee: Option<u64>,
    /// `check`, of a lot: how much of it is left…
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<u64>,
    /// …and what the part that was asked about costs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost: Option<u64>,
}

/// What the chain says of an offer.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build looks at none
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OfferWord {
    /// Its coins are there, and it has not ended.
    Open,
    /// Taken and paid, and not [`PAID_BLOCKS`] deep in the chain yet. Of a
    /// lot: all of it.
    Landing,
    /// Taken and paid. Of a lot: all of it.
    Paid,
    /// A coin of it went elsewhere: the seller took it back. Of a lot: what
    /// was left of it.
    Back,
    /// Its end is past ([`ENDED_SECS`]), and nobody took it. Of a lot: not all
    /// of it.
    Ended,
    /// The chain knows no such coin.
    Unknown,
}

/// A sale out of a lot.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Part {
    /// How much of what it gives…
    pub amount: u64,
    /// …for how much of what it asks for.
    pub cost: u64,
    /// The block it was in.
    pub height: u32,
    /// That is not [`PAID_BLOCKS`] deep in the chain yet.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub landing: bool,
    /// The coin that came to this wallet, hex, if it was this one that bought.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coin: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct OfferSeen {
    pub id: String,
    pub word: OfferWord,
    /// A spend of this node's own that ends it is on its way: a take, or the
    /// seller's taking it back. With [`OfferWord::Back`]: that is not
    /// [`PAID_BLOCKS`] deep in the chain yet, whoever's node this is. (Until
    /// then those blocks may be undone, and a sale be in the next ones.)
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub moving: bool,
    /// What it gave went to this wallet.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub got: bool,
    /// The block it was taken in.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(flatten)]
    pub terms: Terms,
    /// Of a lot: what is left of it…
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<u64>,
    /// …the coin of the lot's own that this lies in, from which it comes home
    /// only by the seller's taking it back, …
    #[serde(skip_serializing_if = "Option::is_none")]
    pub apart: Option<String>,
    /// …and what was bought out of it, the first sale first.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parts: Option<Vec<Part>>,
    /// This node's own, when none was named.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// What `take` and `back` sent.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct OfferSent {
    /// The coin that comes to this wallet, hex.
    pub coin: String,
    /// What is in it.
    #[serde(flatten)]
    pub goods: Goods,
    /// What the network takes, in mojos. Of test coins it is off already.
    pub fee: u64,
    /// `take`, of a lot: how many parts were sold before this one. Once there
    /// are more, and it is none of them, somebody else was first.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<usize>,
}

/// Why nothing was done, for the page to find its own words by.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build does nothing
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OfferWhy {
    /// Not on a test network.
    Mainnet,
    /// This node holds no wallet, or Chia is off here.
    Off,
    /// The wallet holds none of it.
    Empty,
    /// The wallet has it, all of it in spends that still confirm or in offers
    /// that still stand.
    Busy,
    /// The wallet's coins do not reach (`reach` says how far they do).
    Short,
    /// The chain could not be asked, or said that it is busy.
    Chain,
    /// It cannot be taken any more: taken, taken back or ended.
    Gone,
    /// Fewer are left of a lot than were asked for, or so few would be that
    /// nobody could buy them (`reach` says how many are left).
    Fewer,
    /// It is not what the player was shown, or costs more than that.
    Other,
    /// Somebody else has it already: a short name (chia_shares.rs).
    Taken,
    /// No Splash program answers on this computer.
    NoSplash,
    /// Something else: `error` says what.
    Refused,
}

/// The answer, written back on the stream the request came in on.
#[derive(Serialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct OfferReply {
    pub op: String,
    pub ok: bool,
    /// The id of the network this node trades on.
    pub net: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<OfferWhy>,
    /// With [`OfferWhy::Short`]: what the wallet can pay of it right now.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reach: Option<u64>,
    /// `weigh` and `make`: what the coins hold that lie still for it, which can
    /// be more than it gives. A coin is spent whole.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub holds: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offer: Option<OfferRead>,
    /// `look`: the word on each that was named, or on each of the wallet's own.
    /// None: it is no offer, or the chain gives no answer about it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<Vec<Option<OfferSeen>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sent: Option<OfferSent>,
    /// The spend went out and the chain did not answer: it may be on its way
    /// all the same, and `look` will tell. `ok` stays true.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unanswered: Option<String>,
    #[cfg(feature = "chia-publish")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub splash: Option<splash::SplashSeen>,
    /// `heard`: those from outside, the latest first.
    #[cfg(feature = "chia-publish")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outside: Option<Vec<splash::Outside>>,
}

impl OfferReply {
    fn fail(net: ChiaNet, op: &str, why: OfferWhy, error: impl Into<String>) -> Self {
        Self { op: op.to_string(), net: net.id().to_string(), error: Some(error.into()), why: Some(why), ..Self::default() }
    }

    /// A request this node will not serve at all (a source that is not the
    /// local browser).
    pub fn refused(net: ChiaNet, error: impl Into<String>) -> Self {
        Self::fail(net, "?", OfferWhy::Refused, error)
    }
}

/// Why this node deals with no offers here, if it does not: off a test network
/// nothing is asked, neither the wallet nor the chain.
pub fn closed(net: ChiaNet, chia_off: bool) -> Option<(OfferWhy, &'static str)> {
    if !net.is_test() {
        return Some((OfferWhy::Mainnet, MAINNET_NO_OFFERS));
    }
    chia_off.then_some((OfferWhy::Off, crate::chia_strict::OFF_WORDS))
}

/// Serve one `offer` request from the LOCAL browser.
pub async fn handle_request(ctx: &FaucetContext<'_>, payload: &[u8]) -> OfferReply {
    let req: OfferRequest = match serde_json::from_slice(payload) {
        Ok(r) => r,
        Err(e) => return OfferReply::fail(ctx.net, "?", OfferWhy::Refused, format!("malformed offer request: {e}")),
    };
    if let Some((why, words)) = closed(ctx.net, ctx.chia_off) {
        return OfferReply::fail(ctx.net, &req.op, why, words);
    }
    served(ctx, req).await
}

#[cfg(not(feature = "chia-publish"))]
async fn served(ctx: &FaucetContext<'_>, req: OfferRequest) -> OfferReply {
    OfferReply::fail(ctx.net, &req.op, OfferWhy::Off, "this node was built without publishing; it can neither read an offer nor make one")
}

#[cfg(feature = "chia-publish")]
async fn served(ctx: &FaucetContext<'_>, req: OfferRequest) -> OfferReply {
    let no_wallet = || crate::chia_wallet_switch::no_wallet_words(ctx.env, ctx.net, ctx.turnable, "make or take an offer");
    let desk = desk::Desk {
        net: ctx.net,
        wallet: ctx.wallet.as_ref(),
        no_wallet: &no_wallet,
        lease: &crate::chia_publish::WALLET_LEASE,
        book: &BOOK,
        now: &crate::chia_resolve::unix_now,
    };
    desk.answer(&crate::chia_chain::connect(), &req).await
}

#[cfg(test)]
mod request_tests {
    use super::*;

    fn context(net: ChiaNet, rooms: &std::sync::Mutex<std::collections::HashMap<String, crate::chia_rooms::ChiaRoomCap>>) -> FaucetContext<'_> {
        FaucetContext {
            net,
            chia_off: false,
            rooms,
            #[cfg(feature = "chia-publish")]
            wallet: Some(chia_bls::SecretKey::from_seed(&[5u8; 32])),
            #[cfg(feature = "chia-publish")]
            env: crate::chia_wallet_switch::EnvSwitch::Unset,
            #[cfg(feature = "chia-publish")]
            turnable: true,
        }
    }

    /// 🛑 Real coins: every op is refused on mainnet, with the wallet on, and
    /// before a chain client is built.
    #[tokio::test]
    async fn no_offer_is_made_or_taken_on_mainnet() {
        let rooms = Default::default();
        let built = crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get);
        for op in ["make", "check", "take", "back", "look", "splash", "show", "heard", "nonsense"] {
            let reply = handle_request(&context(ChiaNet::Mainnet, &rooms), format!(r#"{{"op":"{op}"}}"#).as_bytes()).await;
            assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(OfferWhy::Mainnet), Some(MAINNET_NO_OFFERS)), "{op}");
            assert_eq!((reply.op.as_str(), reply.net.as_str()), (op, ChiaNet::Mainnet.id()));
        }
        assert_eq!(crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get), built, "no chain client");
    }

    #[tokio::test]
    async fn a_node_whose_chia_is_off_and_a_garbled_request_say_so() {
        let rooms = Default::default();
        let off = FaucetContext { chia_off: true, ..context(ChiaNet::Testnet11, &rooms) };
        let reply = handle_request(&off, br#"{"op":"look"}"#).await;
        assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(OfferWhy::Off), Some(crate::chia_strict::OFF_WORDS)));
        let reply = handle_request(&context(ChiaNet::Testnet11, &rooms), b"{").await;
        assert_eq!((reply.ok, reply.why, reply.op.as_str()), (false, Some(OfferWhy::Refused), "?"));
    }
}
