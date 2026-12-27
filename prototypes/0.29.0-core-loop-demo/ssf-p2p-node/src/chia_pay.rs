//! ⛓️💳 Paying another player (the clone vat's fee is the first thing with a
//! price): the node's half, on Chia's test network only
//! ([`MAINNET_NO_PAY`]).
//!
//! **The seller.** A price tag in a room names a SALE KEY: a public key of
//! the seller's SSF wallet that is that room's alone ([`sale_secret`]).
//! Every sale has a number, and is paid to an address of its own, the
//! standard address of the sale key's child of that number
//! ([`sale_address`]). A buyer's node works the address out from the tag, so
//! the seller may be away and no two sales meet at one address on a public
//! chain. The numbers count up from 1, so what was paid can be found again
//! from the wallet's 24 words and the room alone.
//!
//! **The buyer.** A payment is SIGNED first and sent later, or never. `sign`
//! makes it out of the wallet's own coins and keeps it in this process's
//! memory ([`SIGNED`]); `send` hands it to the chain once the player has what
//! they pay for, `drop` forgets it when they do not get it. It names the last
//! block that can hold it ([`PAY_WINDOW_BLOCKS`]), so one that was never sent
//! is worth nothing a while later. The id of the coin it makes is known as it
//! is signed, so the sale can be written down with it before the chain has
//! seen anything.
//!
//! **Both** ask `look` what became of a sale: on the chain and
//! [`PAID_BLOCKS`] deep, on its way, or past its end.
//!
//! What was sold stays at the sales' addresses until the seller moves it
//! into the wallet with `collect`, or pays one back with `return`: to the
//! address the buyer paid from, which the chain shows.
//!
//! Every spend here goes through the wallet's lease (`chia_publish`) like
//! the faucet dish's: picked, parked and pushed in one go under its gate, and
//! followed there until the chain has it or it has run out.
#![cfg(feature = "chia-read")]

use serde::{Deserialize, Serialize};

use crate::chia_faucet::FaucetContext;

// The ops themselves, which need the wallet.
#[cfg(feature = "chia-publish")]
mod till;

/// 🛑 The answer to everything here off a test network: neither side of a
/// sale runs on real coins yet.
pub const MAINNET_NO_PAY: &str =
    "Payments in real coins are not switched on: this node pays, and is paid, on Chia's test network only.";

/// How many blocks a signed payment stays good for, about 20 minutes: the
/// trip it pays for starts right after it is signed and takes a few minutes
/// at most. A full node keeps little room for a spend with under 48 blocks
/// left, and a payment sent within five minutes still has more.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
pub const PAY_WINDOW_BLOCKS: u32 = 64;

/// How deep a payment's coin has to be on the chain to be called paid: six
/// blocks, about two minutes, which is what Chia's own documentation asks
/// for before a reorganisation can be left out of the count
/// (docs.chia.net/consensus-analysis).
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
pub const PAID_BLOCKS: u32 = 6;

/// The least a price may be: ten times what moving one coin costs
/// (`chia_faucet::GIVE_FEE_PER_COIN`), so that a sale is always worth
/// collecting.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
pub const LEAST_PRICE_MOJOS: u64 = 10 * crate::chia_faucet::GIVE_FEE_PER_COIN;

/// The most sales one request may name.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
pub const MAX_SALES_ASKED: usize = 32;

/// One sale as the page names it: its number, the coin its payment makes
/// (hex), what it has to hold, and the block the payment runs out at.
#[derive(Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct SaleAsked {
    pub n: u32,
    pub coin: String,
    #[serde(default)]
    pub amount: u64,
    #[serde(default)]
    pub ends: u32,
}

/// `{ "op": "key" | "sign" | "send" | "drop" | "look" | "collect" | "return", … }`
/// - `key`: this wallet's sale key for the room.
/// - `sign`: a payment of `amount` for sale `n` at the sale key `key`.
/// - `send`, `drop`: the signed payment that makes `coin`.
/// - `look`: what became of `sales`, at `key` when it is given, else at this
///   wallet's own sale key for the room.
/// - `collect`: the coins of `sales` into this wallet.
/// - `return`: the first of `sales` back to who paid it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
#[derive(Deserialize, Debug)]
struct PayRequest {
    op: String,
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    n: u32,
    #[serde(default)]
    amount: u64,
    #[serde(default)]
    coin: Option<String>,
    #[serde(default)]
    sales: Vec<SaleAsked>,
}

/// A payment as `sign` answers it: the coin it will make, what it costs in
/// all, and the block it runs out at.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct SignedSale {
    pub n: u32,
    /// The sale's coin, hex.
    pub coin: String,
    pub amount: u64,
    /// What the farmers get, on top of `amount`.
    pub fee: u64,
    pub ends: u32,
}

/// What the chain says of one sale.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SaleWord {
    /// Not on the chain, and it can still come.
    Waiting,
    /// On the chain, not [`PAID_BLOCKS`] deep yet.
    Landing,
    Paid,
    /// Not on the chain, and past its end: it never comes.
    Gone,
    /// The coin named is on the chain, but it is not this sale's: it lies at
    /// another address, or holds less than the price.
    Other,
}

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct SaleSeen {
    pub coin: String,
    pub word: SaleWord,
    /// The seller has moved it since (collected, or paid back).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub moved: bool,
}

/// What `collect` and `return` moved.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Moved {
    /// How many sales it took.
    pub sales: u32,
    /// What arrives, the fee taken off.
    pub amount: u64,
    pub fee: u64,
    /// The coin it makes, hex.
    pub coin: String,
}

/// Why nothing was done, for the page to find its own words by.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))] // the read build pays nothing
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PayWhy {
    /// Not on a test network.
    Mainnet,
    /// This node holds no wallet, or Chia is off here.
    Off,
    /// The wallet holds nothing.
    Empty,
    /// The wallet's coins are all in spends that still confirm.
    Busy,
    /// The wallet's coins do not reach (`reach` says how far they do).
    Short,
    /// The chain could not be asked, or said that it is busy.
    Chain,
    /// This node has no such payment signed: dropped, run out, or signed
    /// before it was started again.
    Unknown,
    /// Something else: `error` says what.
    Refused,
}

/// The answer, written back on the stream the request came in on.
#[derive(Serialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PayReply {
    pub op: String,
    pub ok: bool,
    /// The id of the network this node pays on.
    pub net: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<PayWhy>,
    /// With [`PayWhy::Short`]: what the wallet can pay right now, the fee
    /// aside.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reach: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signed: Option<SignedSale>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sales: Option<Vec<SaleSeen>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub moved: Option<Moved>,
    /// The spend went out and the chain did not answer: it may be on its way
    /// all the same, and `look` will tell. `ok` stays true.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unanswered: Option<String>,
}

impl PayReply {
    fn fail(net: crate::chia_network::ChiaNet, op: &str, why: PayWhy, error: impl Into<String>) -> Self {
        Self { op: op.to_string(), net: net.id().to_string(), error: Some(error.into()), why: Some(why), ..Self::default() }
    }

    /// A request this node will not serve at all (a source that is not the
    /// local browser).
    pub fn refused(net: crate::chia_network::ChiaNet, error: impl Into<String>) -> Self {
        Self::fail(net, "?", PayWhy::Refused, error)
    }
}

/// Serve one `pay` request from the LOCAL browser for `room`. Off a test
/// network nothing is asked, neither the wallet nor the chain.
pub async fn handle_request(ctx: &FaucetContext<'_>, room: &str, payload: &[u8]) -> PayReply {
    let req: PayRequest = match serde_json::from_slice(payload) {
        Ok(r) => r,
        Err(e) => return PayReply::fail(ctx.net, "?", PayWhy::Refused, format!("malformed pay request: {e}")),
    };
    if !ctx.net.is_test() {
        return PayReply::fail(ctx.net, &req.op, PayWhy::Mainnet, MAINNET_NO_PAY);
    }
    if ctx.chia_off {
        return PayReply::fail(ctx.net, &req.op, PayWhy::Off, crate::chia_strict::OFF_WORDS);
    }
    served(ctx, room, req).await
}

#[cfg(not(feature = "chia-publish"))]
async fn served(ctx: &FaucetContext<'_>, _room: &str, req: PayRequest) -> PayReply {
    PayReply::fail(ctx.net, &req.op, PayWhy::Off, "this node was built without publishing; it cannot pay or be paid")
}

#[cfg(feature = "chia-publish")]
async fn served(ctx: &FaucetContext<'_>, room: &str, req: PayRequest) -> PayReply {
    let Some(wallet) = ctx.wallet.as_ref() else {
        let words = crate::chia_wallet_switch::no_wallet_words(ctx.env, ctx.net, ctx.turnable, "pay or be paid");
        return PayReply::fail(ctx.net, &req.op, PayWhy::Off, words);
    };
    let till = till::Till { net: ctx.net, wallet, room, lease: &crate::chia_publish::WALLET_LEASE, signed: &till::SIGNED };
    till.answer(&crate::chia_chain::connect(), &req).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chia_network::ChiaNet;

    const T11: ChiaNet = ChiaNet::Testnet11;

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
    async fn nothing_is_paid_on_mainnet() {
        let rooms = Default::default();
        let built = crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get);
        for op in ["key", "sign", "send", "drop", "look", "collect", "return", "nonsense"] {
            let reply = handle_request(&context(ChiaNet::Mainnet, &rooms), "room", format!(r#"{{"op":"{op}"}}"#).as_bytes()).await;
            assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(PayWhy::Mainnet), Some(MAINNET_NO_PAY)), "{op}");
            assert_eq!((reply.op.as_str(), reply.net.as_str()), (op, ChiaNet::Mainnet.id()));
        }
        assert_eq!(crate::chia_chain::CLIENTS_BUILT.with(std::cell::Cell::get), built, "no chain client");
    }

    #[tokio::test]
    async fn a_node_whose_chia_is_off_and_a_garbled_request_say_so() {
        let rooms = Default::default();
        let off = FaucetContext { chia_off: true, ..context(T11, &rooms) };
        let reply = handle_request(&off, "room", br#"{"op":"key"}"#).await;
        assert_eq!((reply.ok, reply.why, reply.error.as_deref()), (false, Some(PayWhy::Off), Some(crate::chia_strict::OFF_WORDS)));
        let reply = handle_request(&context(T11, &rooms), "room", b"{").await;
        assert_eq!((reply.ok, reply.why, reply.op.as_str()), (false, Some(PayWhy::Refused), "?"));
    }

    /// The answer's shape as the page reads it (src/pay.ts).
    #[test]
    fn an_answer_names_only_what_it_has() {
        let reply = PayReply { op: "look".into(), ok: true, net: "testnet11".into(), ..PayReply::default() };
        let seen = |word, moved| SaleSeen { coin: "ab".into(), word, moved };
        let reply = PayReply { sales: Some(vec![seen(SaleWord::Waiting, false), seen(SaleWord::Paid, true)]), ..reply };
        assert_eq!(
            serde_json::to_string(&reply).unwrap(),
            r#"{"op":"look","ok":true,"net":"testnet11","sales":[{"coin":"ab","word":"waiting"},{"coin":"ab","word":"paid","moved":true}]}"#
        );
        let no = PayReply { reach: Some(7), ..PayReply::fail(T11, "sign", PayWhy::Short, "too little") };
        assert_eq!(serde_json::to_string(&no).unwrap(), r#"{"op":"sign","ok":false,"net":"testnet11","error":"too little","why":"short","reach":7}"#);
    }
}
