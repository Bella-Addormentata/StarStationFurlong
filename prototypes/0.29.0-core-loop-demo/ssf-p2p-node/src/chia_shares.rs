//! ⛓️📜 Shares: the 100 shares of a company as units on Chia, the node's
//! half. On Chia's test network only ([`MAINNET_NO_SHARES`]).
//!
//! **What they are.** 100,000 units of one kind, a thousand for a share
//! ([`UNITS`]). They are made by the spend of one coin of the founder's
//! wallet, and what names their kind on Chia, the asset id, follows from that
//! coin. A coin can be spent only once, so nobody can make more of them
//! later, the founder neither. The holders have them from the same
//! transaction.
//!
//! **What says whose they are.** That spend leaves two marks beside them,
//! tiny coins at an address that nobody has the key to. One is filed under the
//! company and names the line of its book that the shares are made by
//! (src/companyBook.ts); the other is filed under the short name, such as
//! ACME. Whoever knows the company, or thinks of the name, finds them by it.
//! Nobody else does: the chain shows a number there, and no company.
//!
//! **What its shareholders decide** is a line of the book as well, and gets a
//! mark of its own once enough of them said yes (`marks.rs`). The block it is
//! in says when that was, and what the wallets of those who said yes held
//! right after it says whether it was enough. Nobody can say later that they
//! had more, or that it was earlier.
//!
//! **What every node checks** (`founding.rs`), whoever says that something is
//! a company's shares: that the coin made these units and could make no
//! others, that there are 100,000, and who got them. Of several foundings
//! under one name, the one in the earliest block has it.
//!
//! Chia knows nothing of the book. Whether a founding is the company's own is
//! for the page to say: it asks for the one that does just what the line in
//! the book says, which every holder signed.
//!
//! **Whose a wallet is.** `prove` signs with the wallet that a player speaks
//! for the shares in it, and `proven` reads such signatures. What is signed is
//! a sentence, in the way that Chia wallets sign those (CHIP-0002), and can
//! never spend a coin.
#![cfg(feature = "chia-read")]

use serde::{Deserialize, Serialize};

use crate::chia_faucet::FaucetContext;
use crate::chia_network::ChiaNet;
use crate::chia_offer::OfferWhy;

// The ops themselves, which need the wallet and what makes a spend.
#[cfg(feature = "chia-publish")]
mod desk;
// The transaction that makes a company's shares, written and read.
#[cfg(feature = "chia-publish")]
mod founding;
// What a company leaves on the chain for whoever knows it.
#[cfg(feature = "chia-publish")]
mod marks;
// The sentence that ties a player to a wallet.
#[cfg(feature = "chia-publish")]
mod proof;
#[cfg(all(test, feature = "chia-publish"))]
mod tests;

/// 🛑 The answer to everything here off a test network.
pub const MAINNET_NO_SHARES: &str =
    "Shares on the real Chia are not switched on: this node makes, and reads, a company's shares on Chia's test network only.";

/// How many shares a company has, and so how many holders at most, and how
/// many units on Chia one of them is: what lets a Chia wallet show 1.000 for
/// it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build makes none
pub const SHARES: u64 = 100;
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const UNITS: u64 = 1_000;

/// Who gets how many shares.
#[derive(Deserialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build reads the op alone
pub struct Hand {
    /// The address, as the puzzle hash of a plain wallet (hex).
    pub to: String,
    pub shares: u64,
}

/// A player's word that they speak for a wallet, as `prove` made it.
#[derive(Deserialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build reads the op alone
pub struct Claim {
    pub who: String,
    pub key: String,
    pub sig: String,
}

/// `{ "op": "check" | "found" | "founded" | "code" | "have" | "held" | "was" | "sales" | "weigh" | "send" | "ready" | "decide" | "decided" | "marks" | "prove" | "proven", … }`
/// - `check`: what it costs to make the shares of `company` by the `line` of
///   its book, which the player `by` signs for the chain with `sig`
///   (`marks.rs`), under the short name `code`, and to hand them to `hands`.
///   It fails with the reason for which `found` would.
/// - `found`: does that, for a `fee` to the network of what `check` said at
///   most.
/// - `founded`: the founding on Chia that is just that, and who has `code`.
///   (For that nobody has to sign anything: the chain has the signature.)
/// - `code`: who has the short name `code`.
/// - `have`: what this wallet holds of `assets`, and its address.
/// - `held`: how much of `asset` lay at each of the addresses `homes`, after
///   the block `at`, or now. Coins of less than a share do not count.
/// - `was`: the same after a block of its own for each of them, `ats`, and
///   nothing for one that this cannot be told of now.
/// - `sales`: what units of `asset` went for in test coins, as somebody took
///   an offer of theirs (../chia_offer.rs), the last sales first.
/// - `weigh`: what it costs to send `amount` units of `asset` to the address
///   `to`.
/// - `send`: does that, for a `fee` of what `weigh` said at most.
/// - `ready`: what it costs to say on Chia that the `line` of the book of
///   `company` is decided, which `by` signs with `sig`. That takes a wallet
///   with a share in it, 1,000 units of `asset`. It fails with the reason for
///   which `decide` would.
/// - `decide`: does that, for a `fee` of what `ready` said at most.
/// - `decided`: the block since which Chia has that, and how much of `asset`
///   lay at each of `homes` after it.
/// - `marks`: every line of the book of `company` that Chia names: those that
///   shares were made by with the word of `by`, who founded it, and, where
///   `asset` says which shares it has, those that a wallet left with one of
///   them in it.
/// - `prove`: this wallet's word that `who` speaks for the shares of `company`
///   in it.
/// - `proven`: the address that each of `claims` holds for, in `company`.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build reads the op alone
#[derive(Deserialize, Debug)]
struct SharesRequest {
    op: String,
    #[serde(default)]
    company: String,
    #[serde(default)]
    line: String,
    #[serde(default)]
    by: String,
    #[serde(default)]
    sig: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    hands: Vec<Hand>,
    #[serde(default)]
    fee: u64,
    #[serde(default)]
    assets: Vec<String>,
    #[serde(default)]
    asset: String,
    #[serde(default)]
    homes: Vec<String>,
    #[serde(default)]
    at: Option<u32>,
    #[serde(default)]
    ats: Vec<u32>,
    #[serde(default)]
    to: String,
    #[serde(default)]
    amount: u64,
    #[serde(default)]
    who: String,
    #[serde(default)]
    claims: Vec<Claim>,
}

/// A founding on Chia.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Founding {
    /// The kind of units that the shares are, by its asset id (hex).
    pub asset: String,
    /// The block it is in, and the time in that block, unix seconds.
    pub height: u32,
    pub at: u64,
}

/// A line of a company's book that somebody left a mark for on Chia.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Marked {
    pub line: String,
    /// The block it is in, and the time in that block, unix seconds.
    pub height: u32,
    pub at: u64,
    /// The address of the wallet that left it, and how many units lay there
    /// after that block.
    pub from: String,
    pub units: u64,
    /// The kind of units that it made, if it is a founding.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset: Option<String>,
}

/// Units that somebody paid for with test coins.
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sale {
    /// The block it is in, and the time in that block, unix seconds.
    pub height: u32,
    pub at: u64,
    pub units: u64,
    /// What was paid for all of them, in mojos.
    pub price: u64,
}

/// What a founding, a parcel or a decision costs, in mojos.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Cost {
    /// What the network takes…
    pub fee: u64,
    /// …and what leaves the wallet's test coins in all: units are made out of
    /// mojos, one for one.
    pub total: u64,
}

/// What `found` and `send` sent.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Sent {
    pub asset: String,
    /// How many units.
    pub amount: u64,
    /// What the network takes, in mojos.
    pub fee: u64,
}

/// What this wallet holds of one kind of units, in coins of a share or more.
#[derive(Serialize, Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Holding {
    pub units: u64,
    /// How much of it can be spent: it lies in no offer, and in no spend that
    /// is still confirming.
    pub free: u64,
}

/// This wallet's word for a player.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Proof {
    pub key: String,
    pub sig: String,
    /// The address that it is about.
    pub to: String,
}

/// The answer, written back on the stream the request came in on.
#[derive(Serialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SharesReply {
    pub op: String,
    pub ok: bool,
    /// The id of the network this node asks.
    pub net: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<OfferWhy>,
    /// With [`OfferWhy::Short`]: how far the wallet reaches right now.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reach: Option<u64>,
    /// The height that the answer is from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost: Option<Cost>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sent: Option<Sent>,
    /// `founded`: the founding that was asked about. None: there is none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub founding: Option<Founding>,
    /// `founded` and `code`: the one that has the short name. None: it is
    /// free.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first: Option<Founding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub have: Option<Vec<Holding>>,
    /// `have`: this wallet's own address, and the same as people pass it on.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub home: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<Vec<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub was: Option<Vec<Option<u64>>>,
    /// `decided`: None as long as the chain does not have it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark: Option<Marked>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marks: Option<Vec<Marked>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sales: Option<Vec<Sale>>,
    /// `marks` and `sales`: there may be more of them, and why they are not
    /// here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proof: Option<Proof>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proven: Option<Vec<Option<String>>>,
    /// The spend went out and the chain did not answer: it may be on its way
    /// all the same. `ok` stays true.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unanswered: Option<String>,
}

impl SharesReply {
    fn fail(net: ChiaNet, op: &str, why: OfferWhy, error: impl Into<String>) -> Self {
        Self { op: op.to_string(), net: net.id().to_string(), error: Some(error.into()), why: Some(why), ..Self::default() }
    }

    /// A request this node will not serve at all (a source that is not the
    /// local browser).
    pub fn refused(net: ChiaNet, error: impl Into<String>) -> Self {
        Self::fail(net, "?", OfferWhy::Refused, error)
    }
}

/// Serve one `shares` request from the LOCAL browser. Off a test network
/// nothing is asked, neither the wallet nor the chain.
pub async fn handle_request(ctx: &FaucetContext<'_>, payload: &[u8]) -> SharesReply {
    let req: SharesRequest = match serde_json::from_slice(payload) {
        Ok(r) => r,
        Err(e) => return SharesReply::fail(ctx.net, "?", OfferWhy::Refused, format!("malformed shares request: {e}")),
    };
    if !ctx.net.is_test() {
        return SharesReply::fail(ctx.net, &req.op, OfferWhy::Mainnet, MAINNET_NO_SHARES);
    }
    if ctx.chia_off {
        return SharesReply::fail(ctx.net, &req.op, OfferWhy::Off, crate::chia_strict::OFF_WORDS);
    }
    served(ctx, req).await
}

#[cfg(not(feature = "chia-publish"))]
async fn served(ctx: &FaucetContext<'_>, req: SharesRequest) -> SharesReply {
    SharesReply::fail(ctx.net, &req.op, OfferWhy::Off, "this node was built without publishing; it can neither read a company's shares nor make them")
}

#[cfg(feature = "chia-publish")]
async fn served(ctx: &FaucetContext<'_>, req: SharesRequest) -> SharesReply {
    let no_wallet = || crate::chia_wallet_switch::no_wallet_words(ctx.env, ctx.net, ctx.turnable, "make shares or move them");
    let wallet = crate::chia_offer::desk::Desk {
        net: ctx.net,
        wallet: ctx.wallet.as_ref(),
        no_wallet: &no_wallet,
        lease: &crate::chia_publish::WALLET_LEASE,
        book: &crate::chia_offer::BOOK,
        now: &crate::chia_resolve::unix_now,
    };
    desk::Shares { desk: wallet, seen: &desk::SEEN }.answer(&crate::chia_chain::connect(), &req).await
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
    async fn no_shares_are_made_or_read_on_mainnet() {
        let rooms = Default::default();
        let built = crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get);
        for op in ["check", "found", "founded", "code", "have", "held", "was", "sales", "weigh", "send", "ready", "decide", "decided", "marks", "prove", "proven", "nonsense"] {
            let reply = handle_request(&context(ChiaNet::Mainnet, &rooms), format!(r#"{{"op":"{op}"}}"#).as_bytes()).await;
            assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(OfferWhy::Mainnet), Some(MAINNET_NO_SHARES)), "{op}");
            assert_eq!((reply.op.as_str(), reply.net.as_str()), (op, ChiaNet::Mainnet.id()));
        }
        assert_eq!(crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get), built, "no chain client");
    }

    #[tokio::test]
    async fn a_node_whose_chia_is_off_and_a_garbled_request_say_so() {
        let rooms = Default::default();
        let off = FaucetContext { chia_off: true, ..context(ChiaNet::Testnet11, &rooms) };
        let reply = handle_request(&off, br#"{"op":"founded"}"#).await;
        assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(OfferWhy::Off), Some(crate::chia_strict::OFF_WORDS)));
        let reply = handle_request(&context(ChiaNet::Testnet11, &rooms), b"{").await;
        assert_eq!((reply.ok, reply.why, reply.op.as_str()), (false, Some(OfferWhy::Refused), "?"));
    }
}
