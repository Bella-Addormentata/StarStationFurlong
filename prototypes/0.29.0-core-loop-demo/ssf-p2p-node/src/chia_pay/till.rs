//! The ops of `pay` (../chia_pay.rs) with the wallet: signing a payment,
//! sending it, looking sales up, collecting them and paying one back.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use anyhow::{anyhow, Result};
use chia_bls::{DerivableKey, PublicKey, SecretKey};
use chia_protocol::{Bytes32, Coin, CoinSpend, SpendBundle};
use chia_puzzle_types::{standard::StandardArgs, DeriveSynthetic, Memos};
use chia_sdk_driver::{SpendContext, StandardLayer};
use chia_sdk_types::Conditions;
use zeroize::Zeroizing;

use super::*;
use crate::chia_chain::{ChainAccess, CoinRecord, PagedRecords};
use crate::chia_faucet::{give_reach, pick_give_coins, wallet_view_on, GIVE_FEE_PER_COIN, MAX_FAUCET_PAGES, MAX_GIVE_INPUTS};
use crate::chia_knock::SETTLED_DEPTH;
use crate::chia_network::ChiaNet;
use crate::chia_publish::{our_puzzle_hash, push_parked_with, refusal_waits, sign_spends_of, ParkedInput, Payer, PushError, WalletLease};
use crate::chia_resolve::LeaseWord;

/// The blake3 `derive_key` context of the sale keys' root.
const CTX_SALE_KEY: &str = "ssf-sale-key-v1";

/// How many payments this node keeps signed and unsent. A player makes
/// one trip at a time; the rest is room for one that was never dropped.
const MAX_SIGNED: usize = 8;

/// The secret key behind `room`'s sale key: a blake3 hash of the wallet's
/// key, the network and the room, fed to Chia's KeyGen like the burner
/// keys (`chia_burner`). It is one way, so neither the public sale key in
/// a room nor a secret made from it leads back to the wallet or to
/// another room's sales. It is off every path another wallet looks at:
/// one that is given the same 24 words shows a sale's coin only once it
/// was collected.
fn sale_secret(wallet: &SecretKey, net: ChiaNet, room: &str) -> SecretKey {
    let w = Zeroizing::new(wallet.to_bytes());
    let mut material = Zeroizing::new([0u8; 64]);
    material[..32].copy_from_slice(&w[..]);
    material[32..].copy_from_slice(&net.genesis());
    let root = Zeroizing::new(blake3::derive_key(CTX_SALE_KEY, &material[..]));
    let seed = Zeroizing::new(blake3::keyed_hash(&root, room.as_bytes()));
    SecretKey::from_seed(seed.as_bytes())
}

/// Where sale `n` at the sale key `key` is paid to. Its owner spends from
/// there with the secret key's child of the same number.
fn sale_address(key: &PublicKey, n: u32) -> Bytes32 {
    StandardArgs::curry_tree_hash(key.derive_unhardened(n).derive_synthetic()).into()
}

/// A sale key out of a price tag: a point of the curve's right subgroup,
/// and not the point at infinity, whose children anybody could spend
/// from.
fn sale_key_of(hex_key: Option<&str>) -> Result<PublicKey> {
    let bytes: [u8; 48] = hex::decode(hex_key.unwrap_or_default())
        .ok()
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| anyhow!("that is no sale key"))?;
    let key = PublicKey::from_bytes(&bytes).map_err(|_| anyhow!("that is no sale key"))?;
    if key.is_inf() {
        return Err(anyhow!("that is no sale key"));
    }
    Ok(key)
}

fn coin_id_of(hex_id: &str) -> Result<Bytes32> {
    let bytes: [u8; 32] = hex::decode(hex_id).ok().and_then(|b| b.try_into().ok()).ok_or_else(|| anyhow!("{hex_id:?} is no coin id"))?;
    Ok(Bytes32::new(bytes))
}

/// The spends that pay `amount` to `to` out of `coins`, unsigned: the
/// first coin makes the payment and the `change`, to `change_to`, and
/// names the fee of all of them ([`GIVE_FEE_PER_COIN`] each); the others
/// are spent into it. `owner` gives the public key a coin belongs to
/// (not yet synthetic). With `ends` no block from that height on can hold
/// them.
fn paying_spends(
    coins: &[(Coin, PublicKey)],
    to: Bytes32,
    amount: u64,
    change: Option<(Bytes32, u64)>,
    ends: Option<u32>,
) -> Result<Vec<CoinSpend>> {
    let mut spends = SpendContext::new();
    for (i, (coin, owner)) in coins.iter().enumerate() {
        let mut conditions = Conditions::new();
        if i == 0 {
            conditions = conditions.create_coin(to, amount, Memos::None).reserve_fee(GIVE_FEE_PER_COIN * coins.len() as u64);
            if let Some((back, change)) = change.filter(|(_, change)| *change > 0) {
                conditions = conditions.create_coin(back, change, Memos::None);
            }
            if let Some(height) = ends {
                conditions = conditions.assert_before_height_absolute(height);
            }
        }
        StandardLayer::new(owner.derive_synthetic())
            .spend(&mut spends, *coin, conditions)
            .map_err(|e| anyhow!("standard-layer spend: {e:?}"))?;
    }
    Ok(spends.take())
}

/// A payment signed and not sent. In memory only: a node that is started
/// again has forgotten it, and nothing was paid.
#[derive(Debug, Clone)]
pub(super) struct SignedPayment {
    coin: Bytes32,
    bundle: SpendBundle,
    inputs: Vec<ParkedInput>,
    ends: u32,
}

pub(super) static SIGNED: LazyLock<Mutex<Vec<SignedPayment>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// Why an op did nothing: the kind for the page, and the words.
#[derive(Debug)]
struct Refused {
    why: PayWhy,
    reach: Option<u64>,
    words: String,
}

impl Refused {
    fn new(why: PayWhy, words: impl Into<String>) -> Self {
        Self { why, reach: None, words: words.into() }
    }
}

impl From<anyhow::Error> for Refused {
    fn from(e: anyhow::Error) -> Self {
        Refused::new(PayWhy::Refused, format!("{e:#}"))
    }
}

/// The chain did not answer a question that nothing can be done without.
fn chain_silent(e: impl std::fmt::Display) -> Refused {
    Refused::new(PayWhy::Chain, format!("the chain could not be asked: {e}"))
}

/// One room's till: what the wallet pays, and is paid, there.
pub(super) struct Till<'a> {
    pub(super) net: ChiaNet,
    pub(super) wallet: &'a SecretKey,
    pub(super) room: &'a str,
    pub(super) lease: &'a WalletLease,
    pub(super) signed: &'a Mutex<Vec<SignedPayment>>,
}

impl Till<'_> {
    pub(super) async fn answer(&self, client: &impl ChainAccess, req: &PayRequest) -> PayReply {
        let done = PayReply { op: req.op.clone(), ok: true, net: self.net.id().to_string(), ..PayReply::default() };
        let result = match req.op.as_str() {
            "key" => Ok(PayReply { key: Some(hex::encode(self.key().to_bytes())), ..done }),
            "sign" => self.sign(client, req).await.map(|signed| PayReply { signed: Some(signed), ..done }),
            "send" => self.send(client, req).await.map(|unanswered| PayReply { unanswered, ..done }),
            "drop" => self.forget(req).map(|()| done),
            "look" => self.look(client, req).await.map(|sales| PayReply { sales: Some(sales), ..done }),
            "collect" => self.collect(client, req).await.map(|(moved, unanswered)| PayReply { moved: Some(moved), unanswered, ..done }),
            "return" => self.pay_back(client, req).await.map(|(moved, unanswered)| PayReply { moved: Some(moved), unanswered, ..done }),
            other => Err(Refused::new(PayWhy::Refused, format!("unknown pay op {other:?}"))),
        };
        result.unwrap_or_else(|no| PayReply { reach: no.reach, ..PayReply::fail(self.net, &req.op, no.why, no.words) })
    }

    fn secret(&self) -> SecretKey {
        sale_secret(self.wallet, self.net, self.room)
    }

    /// This wallet's sale key for the room.
    fn key(&self) -> PublicKey {
        self.secret().public_key()
    }

    /// Sign a payment of `req.amount` for sale `req.n` at `req.key`, out
    /// of the wallet's free coins (`pick_give_coins`, as a gift to the
    /// dish is), and keep it. Nothing leaves this computer, and the coins
    /// stay free: `send` looks again.
    async fn sign(&self, client: &impl ChainAccess, req: &PayRequest) -> Result<SignedSale, Refused> {
        let to = sale_address(&sale_key_of(req.key.as_deref())?, numbered(req.n)?);
        if req.amount < LEAST_PRICE_MOJOS {
            return Err(Refused::new(PayWhy::Refused, format!("a price is {LEAST_PRICE_MOJOS} mojos at least")));
        }
        let _gate = self.lease.lock().await;
        self.lease.ensure_open().map_err(anyhow::Error::from)?;
        self.lease.reconcile(client).await;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let ends = peak.saturating_add(PAY_WINDOW_BLOCKS);
        let (coins, change, inputs) = self.coins_for(client, req.amount).await?;
        let us = self.wallet.public_key();
        let spends = paying_spends(
            &coins.iter().map(|c| (*c, us)).collect::<Vec<_>>(),
            to,
            req.amount,
            Some((our_puzzle_hash(self.wallet), change)),
            Some(ends),
        )?;
        let bundle = sign_spends_of(self.net, &[self.wallet], spends)?;
        let coin = Coin::new(coins[0].coin_id(), to, req.amount).coin_id();
        {
            let mut signed = self.signed.lock().unwrap();
            signed.retain(|p| p.ends > peak);
            while signed.len() >= MAX_SIGNED {
                signed.remove(0);
            }
            signed.push(SignedPayment { coin, bundle, inputs, ends });
        }
        Ok(SignedSale { n: req.n, coin: hex::encode(coin), amount: req.amount, fee: GIVE_FEE_PER_COIN * coins.len() as u64, ends })
    }

    /// The wallet's coins that pay `amount` and their own fees, the
    /// change, and each coin as the lease parks it. The caller holds the
    /// lease's gate.
    async fn coins_for(&self, client: &impl ChainAccess, amount: u64) -> Result<(Vec<Coin>, u64, Vec<ParkedInput>), Refused> {
        let wallet = wallet_view_on(self.lease, client, self.wallet).await.map_err(chain_silent)?;
        if wallet.owned.is_empty() {
            return Err(Refused::new(PayWhy::Empty, "your wallet is empty"));
        }
        if wallet.spendable.is_empty() {
            return Err(Refused::new(PayWhy::Busy, "a spend from your wallet is still confirming (about a minute)"));
        }
        let reach = u64::try_from(give_reach(&wallet.spendable)).unwrap_or(u64::MAX);
        // As for a gift: the coins of a spend the lease let go go first,
        // so that the two can never both be paid.
        let let_go = |c: &Coin| self.lease.lease_word(&c.coin_id()) == LeaseWord::Dropped;
        let Some((coins, change)) = pick_give_coins(wallet.spendable, amount, let_go) else {
            let words = format!("your wallet can pay {reach} mojos right now, its fee aside, out of {MAX_GIVE_INPUTS} coins at most");
            return Err(Refused { why: PayWhy::Short, reach: Some(reach), words });
        };
        let inputs = coins.iter().map(|c| ParkedInput { coin_id: c.coin_id(), seen_at: wallet.seen_at.get(&c.coin_id()).copied() }).collect();
        Ok((coins, change, inputs))
    }

    /// Send the signed payment that makes `req.coin`. One that another
    /// spend has taken a coin from in the meantime is not sent and is
    /// forgotten: the page signs a new one. One that the chain turned
    /// away because it is busy is kept, to be sent again.
    async fn send(&self, client: &impl ChainAccess, req: &PayRequest) -> Result<Option<String>, Refused> {
        let coin = coin_id_of(req.coin.as_deref().unwrap_or_default())?;
        let _gate = self.lease.lock().await;
        self.lease.ensure_open().map_err(anyhow::Error::from)?;
        self.lease.reconcile(client).await;
        let unknown = || Refused::new(PayWhy::Unknown, "this node has no such payment signed");
        let payment = self.signed.lock().unwrap().iter().find(|p| p.coin == coin).cloned().ok_or_else(unknown)?;
        if payment.inputs.iter().any(|i| self.lease.is_taken(&i.coin_id)) {
            self.forget_coin(coin);
            return Err(Refused::new(PayWhy::Unknown, "a coin of this payment went into another spend since it was signed"));
        }
        let outcome = push_parked_with(self.lease, client, Payer::of(self.wallet), payment.bundle, payment.inputs).await;
        let busy = matches!(&outcome, Err(PushError::Rejected(why)) if refusal_waits(why).is_some());
        if !busy {
            self.forget_coin(coin);
        }
        match went_out(outcome, if busy { PayWhy::Chain } else { PayWhy::Refused })? {
            None => println!("⛓️💳 pay: sent the payment that makes coin {}", hex::encode(coin)),
            Some(why) => {
                eprintln!("⛓️💳 pay: the payment that makes coin {} went out and was not answered ({why})", hex::encode(coin));
                return Ok(Some(why));
            }
        }
        Ok(None)
    }

    fn forget_coin(&self, coin: Bytes32) {
        self.signed.lock().unwrap().retain(|p| p.coin != coin);
    }

    /// Forget the signed payment that makes `req.coin`: what it was for
    /// did not happen. Nothing to forget is as good.
    fn forget(&self, req: &PayRequest) -> Result<(), Refused> {
        self.forget_coin(coin_id_of(req.coin.as_deref().unwrap_or_default())?);
        Ok(())
    }

    /// What became of each sale of `req.sales`.
    async fn look(&self, client: &impl ChainAccess, req: &PayRequest) -> Result<Vec<SaleSeen>, Refused> {
        let key = match &req.key {
            Some(key) => sale_key_of(Some(key))?,
            None => self.key(),
        };
        let (found, judged) = self.found(client, &req.sales).await?;
        let mut seen = Vec::with_capacity(req.sales.len());
        for sale in &req.sales {
            let record = found.get(&coin_id_of(&sale.coin)?);
            let word = sale_word(sale, record, sale_address(&key, sale.n), judged);
            seen.push(SaleSeen { coin: sale.coin.clone(), word, moved: record.is_some_and(|r| r.spent) && word != SaleWord::Other });
        }
        Ok(seen)
    }

    /// The coins `sales` name as the chain has them, and the height it
    /// says so at. A listing cut short is no answer: what it leaves out
    /// would read as not paid.
    async fn found(&self, client: &impl ChainAccess, sales: &[SaleAsked]) -> Result<(HashMap<Bytes32, CoinRecord>, u32), Refused> {
        if sales.is_empty() || sales.len() > MAX_SALES_ASKED {
            return Err(Refused::new(PayWhy::Refused, format!("name 1 to {MAX_SALES_ASKED} sales")));
        }
        let ids = sales.iter().map(|s| coin_id_of(&s.coin)).collect::<Result<Vec<_>>>()?;
        let peak = client.peak_height().await.map_err(chain_silent)?;
        let (records, judged) = named(client, ids).await?;
        Ok((records, judged.map_or(peak, |j| j.min(peak))))
    }

    /// Move the coins of `req.sales` that are this wallet's and unspent
    /// into the wallet, each paying its own way. The addresses meet on
    /// the chain when it does, which is the seller's choice to make.
    async fn collect(&self, client: &impl ChainAccess, req: &PayRequest) -> Result<(Moved, Option<String>), Refused> {
        let secret = self.secret();
        let key = secret.public_key();
        let _gate = self.lease.lock().await;
        self.lease.ensure_open().map_err(anyhow::Error::from)?;
        self.lease.reconcile(client).await;
        let (found, _) = self.found(client, &req.sales).await?;
        let mut numbers: Vec<u32> = req.sales.iter().map(|s| s.n).collect();
        numbers.sort_unstable();
        numbers.dedup();
        let ours: HashMap<Bytes32, u32> = numbers.into_iter().map(|n| (sale_address(&key, n), n)).collect();
        let mut taking: Vec<(&CoinRecord, u32)> = found
            .values()
            .filter(|r| !r.spent && r.coin.amount > GIVE_FEE_PER_COIN && !self.lease.is_taken(&r.coin.coin_id()))
            .filter_map(|r| Some((r, *ours.get(&r.coin.puzzle_hash)?)))
            .collect();
        taking.sort_by_key(|(r, _)| (std::cmp::Reverse(r.coin.amount), r.coin.coin_id()));
        if taking.is_empty() {
            return Err(Refused::new(PayWhy::Empty, "there is nothing to collect right now"));
        }
        let secrets: Vec<SecretKey> = taking.iter().map(|(_, n)| secret.derive_unhardened(*n)).collect();
        self.move_out(client, &taking.iter().map(|(r, _)| *r).collect::<Vec<_>>(), &secrets, our_puzzle_hash(self.wallet), "collected").await
    }

    /// Pay the first of `req.sales` back to the address it was paid from:
    /// the address of the coin the sale's coin was made by, which is the
    /// buyer's wallet's. Out of the sale's own coin while it is there,
    /// else out of this wallet; the fee comes off it either way.
    async fn pay_back(&self, client: &impl ChainAccess, req: &PayRequest) -> Result<(Moved, Option<String>), Refused> {
        let sale = req.sales.first().ok_or_else(|| Refused::new(PayWhy::Refused, "name the sale"))?;
        let secret = self.secret();
        let _gate = self.lease.lock().await;
        self.lease.ensure_open().map_err(anyhow::Error::from)?;
        self.lease.reconcile(client).await;
        let (found, _) = self.found(client, std::slice::from_ref(sale)).await?;
        let record = found
            .into_values()
            .find(|r| r.coin.puzzle_hash == sale_address(&secret.public_key(), sale.n))
            .ok_or_else(|| Refused::new(PayWhy::Refused, "that sale was not paid to this wallet"))?;
        let (parents, _) = named(client, vec![record.coin.parent_coin_info]).await?;
        let buyer = parents
            .get(&record.coin.parent_coin_info)
            .map(|p| p.coin.puzzle_hash)
            .ok_or_else(|| Refused::new(PayWhy::Chain, "the chain does not say who paid it"))?;
        if record.coin.amount <= GIVE_FEE_PER_COIN {
            return Err(Refused::new(PayWhy::Refused, "it is too little to send back"));
        }
        if self.lease.is_taken(&record.coin.coin_id()) {
            return Err(Refused::new(PayWhy::Busy, "that payment is on its way somewhere already"));
        }
        if !record.spent {
            return self.move_out(client, &[&record], &[secret.derive_unhardened(sale.n)], buyer, "paid back").await;
        }
        // Collected already: the same amount out of the wallet, whose
        // coins pay their own fees beside it.
        let amount = record.coin.amount - GIVE_FEE_PER_COIN;
        let (coins, change, inputs) = self.coins_for(client, amount).await?;
        let us = self.wallet.public_key();
        let spends = paying_spends(
            &coins.iter().map(|c| (*c, us)).collect::<Vec<_>>(),
            buyer,
            amount,
            Some((our_puzzle_hash(self.wallet), change)),
            None,
        )?;
        let bundle = sign_spends_of(self.net, &[self.wallet], spends)?;
        let coin = Coin::new(coins[0].coin_id(), buyer, amount).coin_id();
        let fee = GIVE_FEE_PER_COIN * coins.len() as u64;
        let unanswered = went_out(push_parked_with(self.lease, client, Payer::of(self.wallet), bundle, inputs).await, PayWhy::Refused)?;
        println!("⛓️💳 pay: paid back {amount} mojo(s) out of the wallet, fee {fee}");
        Ok((Moved { sales: 1, amount, fee, coin: hex::encode(coin) }, unanswered))
    }

    /// Spend `coins`, each with its secret in `secrets`, whole into one
    /// coin at `to`, less the fee of each.
    async fn move_out(
        &self,
        client: &impl ChainAccess,
        coins: &[&CoinRecord],
        secrets: &[SecretKey],
        to: Bytes32,
        what: &str,
    ) -> Result<(Moved, Option<String>), Refused> {
        let fee = GIVE_FEE_PER_COIN * coins.len() as u64;
        let sum: u128 = coins.iter().map(|r| u128::from(r.coin.amount)).sum();
        let amount = u64::try_from(sum - u128::from(fee)).map_err(|_| anyhow!("more than one coin can hold"))?;
        let owned: Vec<(Coin, PublicKey)> = coins.iter().zip(secrets).map(|(r, sk)| (r.coin, sk.public_key())).collect();
        let bundle = sign_spends_of(self.net, &secrets.iter().collect::<Vec<_>>(), paying_spends(&owned, to, amount, None, None)?)?;
        let inputs: Vec<ParkedInput> = coins.iter().map(|r| ParkedInput::from((r.coin.coin_id(), r.confirmed_block_index))).collect();
        let coin = Coin::new(coins[0].coin.coin_id(), to, amount).coin_id();
        // Its payer is the wallet, as for a TAKE at the dish: the keys
        // that sign it are the wallet's own, and it is the wallet that
        // waits for it.
        let unanswered = went_out(push_parked_with(self.lease, client, Payer::of(self.wallet), bundle, inputs).await, PayWhy::Refused)?;
        println!("⛓️💳 pay: {what} {amount} mojo(s) from {} sale(s), fee {fee}", coins.len());
        Ok((Moved { sales: coins.len() as u32, amount, fee, coin: hex::encode(coin) }, unanswered))
    }
}

/// A sale's number: from 1 up, below the numbers a hardened child would
/// have.
fn numbered(n: u32) -> Result<u32, Refused> {
    if (1..1 << 31).contains(&n) {
        Ok(n)
    } else {
        Err(Refused::new(PayWhy::Refused, format!("{n} is no sale's number")))
    }
}

/// The coins of these ids, spent ones too, each in its latest record, and
/// the lowest height a page was judged at.
async fn named(client: &impl ChainAccess, ids: Vec<Bytes32>) -> Result<(HashMap<Bytes32, CoinRecord>, Option<u32>), Refused> {
    let mut gathered = PagedRecords::default();
    let mut judged: Option<u32> = None;
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_FAUCET_PAGES {
        let page = client.coin_records_by_names(ids.clone(), true, cursor.take()).await.map_err(chain_silent)?;
        gathered.fold(page.records);
        judged = match (judged, page.judged_at) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
        match page.next_cursor {
            Some(next) if page.truncated => cursor = Some(next),
            _ if page.truncated => break,
            _ => {
                let records = gathered.into_records().into_iter().map(|r| (r.coin.coin_id(), r)).collect();
                return Ok((records, judged));
            }
        }
    }
    Err(Refused::new(PayWhy::Chain, "the chain gave only a part of its answer"))
}

/// The word on one sale: `record` is the coin it names, as the chain has
/// it at height `judged`, and `address` where the sale is paid to. A
/// payment that is not there is given up [`SETTLED_DEPTH`] blocks past
/// its end: which block is the last that could hold it hangs on where
/// the transaction blocks fall, and one follows within a few.
fn sale_word(sale: &SaleAsked, record: Option<&CoinRecord>, address: Bytes32, judged: u32) -> SaleWord {
    match record {
        Some(r) if r.coin.puzzle_hash != address || r.coin.amount < sale.amount => SaleWord::Other,
        Some(r) if judged >= r.confirmed_block_index.saturating_add(PAID_BLOCKS) => SaleWord::Paid,
        Some(_) => SaleWord::Landing,
        None if judged >= sale.ends.saturating_add(SETTLED_DEPTH) => SaleWord::Gone,
        None => SaleWord::Waiting,
    }
}

/// What a push leaves for the answer, as at the dish
/// (`chia_faucet::pushed`): `Some(why)` when the chain did not say, and a
/// refusal, of the kind `rejected`, when nothing was spent.
fn went_out(outcome: Result<(), PushError>, rejected: PayWhy) -> Result<Option<String>, Refused> {
    match outcome {
        Ok(()) => Ok(None),
        Err(PushError::Unanswered(e)) => Ok(Some(format!("{e:#}"))),
        Err(no @ PushError::Rejected(_)) => Err(Refused::new(rejected, no.to_string())),
        Err(not_sent @ PushError::NotSent(_)) => Err(Refused::new(PayWhy::Refused, not_sent.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::Ordering;

    use super::*;
    use crate::chia_chain::testing::{Scripted, Unanswering};
    use crate::chia_chain::{CoinListing, PuzzleAndSolution};
    use crate::chia_resolve::{bundle_ends, bundle_fee, created_coins};

    const T11: ChiaNet = ChiaNet::Testnet11;
    const FEE: u64 = GIVE_FEE_PER_COIN;
    const TXCH: u64 = 1_000_000_000_000;
    const PRICE: u64 = TXCH / 50;
    const ROOM: &str = "ssf-room-1";

    fn buyer() -> SecretKey {
        SecretKey::from_seed(&[0x11; 32])
    }
    fn seller() -> SecretKey {
        SecretKey::from_seed(&[0x22; 32])
    }

    /// One wallet with its own lease and its own signed payments.
    struct Side {
        wallet: SecretKey,
        lease: WalletLease,
        signed: Mutex<Vec<SignedPayment>>,
    }
    impl Side {
        fn of(wallet: SecretKey) -> Self {
            Self { wallet, lease: WalletLease::new(), signed: Mutex::new(Vec::new()) }
        }
        fn till(&self) -> Till<'_> {
            Till { net: T11, wallet: &self.wallet, room: ROOM, lease: &self.lease, signed: &self.signed }
        }
    }

    fn req(json: String) -> PayRequest {
        serde_json::from_str(&json).unwrap()
    }
    fn key_hex(key: &PublicKey) -> String {
        hex::encode(key.to_bytes())
    }
    fn sign_req(key: &PublicKey, n: u32, amount: u64) -> PayRequest {
        req(format!(r#"{{"op":"sign","key":"{}","n":{n},"amount":{amount}}}"#, key_hex(key)))
    }
    fn coin_req(op: &str, coin: &str) -> PayRequest {
        req(format!(r#"{{"op":"{op}","coin":"{coin}"}}"#))
    }
    fn sales_req(op: &str, sales: &[(u32, Bytes32)]) -> PayRequest {
        let named: Vec<String> = sales.iter().map(|(n, coin)| format!(r#"{{"n":{n},"coin":"{}"}}"#, hex::encode(coin))).collect();
        req(format!(r#"{{"op":"{op}","sales":[{}]}}"#, named.join(",")))
    }

    fn at(ph: Bytes32, seed: u8, amount: u64) -> Coin {
        Coin::new(Bytes32::new([seed; 32]), ph, amount)
    }
    fn rec(coin: Coin, height: u32, spent: Option<u32>) -> CoinRecord {
        CoinRecord { coin, confirmed_block_index: height, spent: spent.is_some(), spent_block_index: spent.unwrap_or(0) }
    }
    fn page(records: Vec<CoinRecord>, judged_at: Option<u32>) -> CoinListing {
        CoinListing { records, truncated: false, next_cursor: None, judged_at }
    }
    /// What each spend of a bundle makes, in order.
    fn made(bundle: &SpendBundle) -> Vec<(Bytes32, u64)> {
        bundle
            .coin_spends
            .iter()
            .flat_map(|s| created_coins(&PuzzleAndSolution { puzzle_reveal: s.puzzle_reveal.clone(), solution: s.solution.clone() }).unwrap())
            .map(|out| (out.puzzle_hash, out.amount))
            .collect()
    }
    /// Chia's own check of a bundle, signature and all, at a height after
    /// the second hard fork; its cost.
    fn valid(bundle: &SpendBundle) -> u64 {
        use chia_consensus::spendbundle_validation::{get_flags_for_height_and_constants, validate_clvm_and_signature};
        let constants = T11.constants();
        let flags = get_flags_for_height_and_constants(u32::MAX, constants);
        validate_clvm_and_signature(bundle, constants.max_block_cost_clvm, constants, flags, std::time::Duration::from_secs(20)).unwrap().0.cost
    }

    /// The parked bundle of a lease with one spend in it.
    fn sent(side: &Side) -> SpendBundle {
        let due = side.lease.due_at(std::time::Instant::now() + std::time::Duration::from_secs(3600));
        assert_eq!(due.len(), 1, "one spend in flight");
        due[0].bundle.clone().unwrap()
    }

    /// The sale key: the same every time for a wallet, a room and a
    /// network, another as soon as one of them is another, and the
    /// buyer's address of a sale is one the seller's secret opens. The
    /// vector pins the derivation: sales are found by it for ever.
    #[test]
    fn a_sale_key_is_one_rooms_and_its_addresses_are_the_sellers() {
        let wallet = seller();
        let secret = sale_secret(&wallet, T11, ROOM);
        let key = secret.public_key();
        assert_eq!(sale_secret(&wallet, T11, ROOM).public_key(), key);
        for other in [
            sale_secret(&wallet, T11, "ssf-room-2"),
            sale_secret(&wallet, ChiaNet::Mainnet, ROOM),
            sale_secret(&buyer(), T11, ROOM),
        ] {
            assert_ne!(other.public_key(), key);
        }
        assert_ne!(wallet.public_key(), key);
        for n in [1, 2, 77, (1 << 31) - 1] {
            assert_eq!(sale_address(&key, n), our_puzzle_hash(&secret.derive_unhardened(n)), "sale {n}");
        }
        assert_ne!(sale_address(&key, 1), sale_address(&key, 2));
        assert_eq!(sale_key_of(Some(&key_hex(&key))).unwrap(), key);
        assert_eq!(key_hex(&key), SALE_KEY_VECTOR);
        assert_eq!(hex::encode(sale_address(&key, 1)), SALE_ADDRESS_VECTOR);
    }
    const SALE_KEY_VECTOR: &str = "ad3122e8bb1cf5db8b5d206d833b69b7b1dcf4e33be49a582bf0300789500724d2e0f2fab0b47868c0ce370d7a8c9607";
    const SALE_ADDRESS_VECTOR: &str = "6df799cc866dca60556c7dbcea687f748fb1b61200d2a3afb5824ef76c830fcc";

    #[test]
    fn a_sale_key_that_is_none_is_refused() {
        let inf = format!("c0{}", "00".repeat(47));
        for bad in [None, Some(""), Some("zz"), Some("ab"), Some(inf.as_str()), Some("ff".repeat(48).as_str())] {
            assert!(sale_key_of(bad).is_err(), "{bad:?}");
        }
    }

    /// A payment: the price to the sale's address, the change back, a fee
    /// for each coin, its end named, and Chia's own rules pass it. The
    /// coin it makes is the one the answer names. Nothing is sent and
    /// nothing is parked.
    #[tokio::test]
    async fn a_signed_payment_pays_the_sale_and_nobody_else() {
        let (us, them) = (Side::of(buyer()), Side::of(seller()));
        let key = them.till().key();
        let ours = our_puzzle_hash(&us.wallet);
        // From one coin with change, from one to the mojo, and from two.
        for (coins, inputs, change) in [
            (vec![at(ours, 1, TXCH)], 1, TXCH - PRICE - FEE),
            (vec![at(ours, 1, PRICE + FEE)], 1, 0),
            (vec![at(ours, 1, PRICE), at(ours, 2, PRICE / 2)], 2, PRICE / 2 - 2 * FEE),
        ] {
            let chain = Scripted::new(vec![page(coins.iter().map(|c| rec(*c, 90, None)).collect(), None)]).with_peak(1000);
            let signed = us.till().sign(&chain, &sign_req(&key, 7, PRICE)).await.unwrap();
            assert_eq!((signed.n, signed.amount, signed.fee, signed.ends), (7, PRICE, FEE * inputs, 1000 + PAY_WINDOW_BLOCKS));
            let kept = us.signed.lock().unwrap().last().cloned().unwrap();
            let to = sale_address(&key, 7);
            assert_eq!(made(&kept.bundle), std::iter::once((to, PRICE)).chain((change > 0).then_some((ours, change))).collect::<Vec<_>>());
            assert_eq!(bundle_fee(&kept.bundle.coin_spends), Some(signed.fee));
            assert_eq!(bundle_ends(&kept.bundle.coin_spends), Some(signed.ends));
            assert_eq!(signed.coin, hex::encode(Coin::new(kept.bundle.coin_spends[0].coin.coin_id(), to, PRICE).coin_id()));
            assert_eq!(signed.coin, hex::encode(kept.coin));
            let cost = valid(&kept.bundle);
            assert!(signed.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{cost}");
            assert_eq!(kept.inputs.iter().map(|i| i.seen_at).collect::<Vec<_>>(), vec![Some(90); inputs as usize]);
            assert_eq!(chain.sent.load(Ordering::Relaxed), 0, "nothing left");
            assert!(!us.lease.outgoing_pending(), "nothing parked");
        }
    }

    /// The most coins one payment is made of still pass Chia's rules, and
    /// still pay the farmers.
    #[tokio::test]
    async fn a_payment_out_of_many_small_coins_passes_too() {
        let (us, them) = (Side::of(buyer()), Side::of(seller()));
        let ours = our_puzzle_hash(&us.wallet);
        let small = PRICE / MAX_GIVE_INPUTS as u64 + FEE + 1;
        let coins = (0..MAX_GIVE_INPUTS + 5).map(|i| rec(at(ours, i as u8, small), 90, None)).collect();
        let chain = Scripted::new(vec![page(coins, None)]).with_peak(1000);
        let signed = us.till().sign(&chain, &sign_req(&them.till().key(), 1, PRICE)).await.unwrap();
        assert_eq!(signed.fee, FEE * MAX_GIVE_INPUTS as u64);
        let cost = valid(&us.signed.lock().unwrap()[0].bundle);
        assert!(signed.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{cost}");
    }

    /// What `sign` turns down, and the kind the page finds its words by.
    #[tokio::test]
    async fn a_payment_that_cannot_be_made_says_why() {
        let us = Side::of(buyer());
        let key = Side::of(seller()).till().key();
        let ours = our_puzzle_hash(&us.wallet);
        let with = |amounts: &[u64]| {
            let coins = amounts.iter().enumerate().map(|(i, a)| rec(at(ours, i as u8, *a), 90, None)).collect();
            Scripted::new(vec![page(coins, None)]).with_peak(1000)
        };
        let why = |r: Result<SignedSale, Refused>| r.map(|_| ()).map_err(|no| (no.why, no.reach)).unwrap_err();
        let ask = sign_req(&key, 1, PRICE);
        assert_eq!(why(us.till().sign(&with(&[]), &ask).await), (PayWhy::Empty, None));
        assert_eq!(why(us.till().sign(&with(&[PRICE]), &ask).await), (PayWhy::Short, Some(PRICE - FEE)));
        assert_eq!(why(us.till().sign(&with(&[FEE]), &ask).await), (PayWhy::Short, Some(0)));
        assert_eq!(why(us.till().sign(&Unanswering, &ask).await), (PayWhy::Chain, None));
        let no_list = Scripted::new(vec![]).with_peak(1000);
        assert_eq!(why(us.till().sign(&no_list, &ask).await), (PayWhy::Chain, None));
        for n in [0, 1 << 31, u32::MAX] {
            assert_eq!(why(us.till().sign(&with(&[TXCH]), &sign_req(&key, n, PRICE)).await), (PayWhy::Refused, None), "sale {n}");
        }
        assert_eq!(why(us.till().sign(&with(&[TXCH]), &sign_req(&key, 1, LEAST_PRICE_MOJOS - 1)).await), (PayWhy::Refused, None));
        assert_eq!(why(us.till().sign(&with(&[TXCH]), &req(format!(r#"{{"op":"sign","n":1,"amount":{PRICE}}}"#))).await), (PayWhy::Refused, None));
        // Every coin in a spend that still confirms.
        let coin = at(ours, 0, TXCH);
        us.lease.park_with_bundle([coin.coin_id()], &SpendBundle::new(vec![], chia_bls::Signature::default()), Payer::of(&us.wallet)).unwrap();
        assert_eq!(why(us.till().sign(&with(&[TXCH]), &ask).await), (PayWhy::Busy, None));
        assert!(us.signed.lock().unwrap().is_empty());
    }

    /// `send` parks the wallet's coins and pushes the bundle that was
    /// signed, once; `drop` forgets it; and one whose coin went elsewhere
    /// is not sent.
    #[tokio::test]
    async fn a_payment_is_sent_once_or_dropped() {
        let us = Side::of(buyer());
        let key = Side::of(seller()).till().key();
        let coin = at(our_puzzle_hash(&us.wallet), 1, TXCH);
        let wallet = || Scripted::new(vec![page(vec![rec(coin, 90, None)], None)]).with_peak(1000);
        // Dropped: nothing to send any more.
        let signed = us.till().sign(&wallet(), &sign_req(&key, 1, PRICE)).await.unwrap();
        us.till().forget(&coin_req("drop", &signed.coin)).unwrap();
        let chain = wallet();
        assert_eq!(us.till().send(&chain, &coin_req("send", &signed.coin)).await.unwrap_err().why, PayWhy::Unknown);
        assert_eq!(chain.sent.load(Ordering::Relaxed), 0);
        // Its coin went into another spend: not sent, and forgotten.
        let signed = us.till().sign(&wallet(), &sign_req(&key, 1, PRICE)).await.unwrap();
        let parking = us.lease.park([coin.coin_id()]).unwrap();
        assert_eq!(us.till().send(&chain, &coin_req("send", &signed.coin)).await.unwrap_err().why, PayWhy::Unknown);
        assert_eq!(chain.sent.load(Ordering::Relaxed), 0);
        assert!(us.signed.lock().unwrap().is_empty());
        us.lease.unpark(&parking);
        // Sent: this chain takes it and does not answer, so it may be on
        // its way. The wallet's coin is parked with it, and it is the
        // wallet's own spend.
        let signed = us.till().sign(&wallet(), &sign_req(&key, 1, PRICE)).await.unwrap();
        let kept = us.signed.lock().unwrap()[0].bundle.clone();
        let chain = wallet();
        assert!(us.till().send(&chain, &coin_req("send", &signed.coin)).await.unwrap().is_some(), "unanswered");
        assert_eq!(chain.sent.load(Ordering::Relaxed), 1);
        assert!(us.lease.is_taken(&coin.coin_id()) && us.lease.outgoing_pending_for(Payer::of(&us.wallet)));
        assert_eq!(sent(&us), kept);
        assert_eq!(us.till().send(&chain, &coin_req("send", &signed.coin)).await.unwrap_err().why, PayWhy::Unknown, "not twice");
        assert_eq!(chain.sent.load(Ordering::Relaxed), 1);
    }

    /// The memory of signed payments is short: those past their end go,
    /// and the oldest gives way.
    #[tokio::test]
    async fn signed_payments_are_kept_a_few_and_a_while() {
        let us = Side::of(buyer());
        let key = Side::of(seller()).till().key();
        let wallet = |peak| {
            Scripted::new(vec![page(vec![rec(at(our_puzzle_hash(&us.wallet), 1, TXCH), 90, None)], None)]).with_peak(peak)
        };
        let mut ids = Vec::new();
        for n in 1..=10 {
            ids.push(us.till().sign(&wallet(1000), &sign_req(&key, n, PRICE)).await.unwrap().coin);
        }
        let kept = || us.signed.lock().unwrap().iter().map(|p| hex::encode(p.coin)).collect::<Vec<_>>();
        assert_eq!(kept(), ids[2..], "the last eight");
        let late = us.till().sign(&wallet(1000 + PAY_WINDOW_BLOCKS), &sign_req(&key, 11, PRICE)).await.unwrap().coin;
        assert_eq!(kept(), vec![late], "the others have run out");
    }

    /// The words on a sale, by what the chain has of its coin.
    #[test]
    fn a_sale_reads_waiting_landing_paid_gone_or_somebody_elses() {
        let address = Bytes32::new([1; 32]);
        let sale = SaleAsked { n: 1, coin: String::new(), amount: PRICE, ends: 1064 };
        let word = |record: Option<CoinRecord>, judged| sale_word(&sale, record.as_ref(), address, judged);
        assert_eq!(word(None, 1000), SaleWord::Waiting);
        assert_eq!(word(None, 1064 + 31), SaleWord::Waiting, "past its end, but not by enough");
        assert_eq!(word(None, 1064 + 32), SaleWord::Gone);
        let paid = |ph, amount| Some(rec(at(ph, 9, amount), 1010, None));
        assert_eq!(word(paid(address, PRICE), 1010), SaleWord::Landing);
        assert_eq!(word(paid(address, PRICE), 1015), SaleWord::Landing);
        assert_eq!(word(paid(address, PRICE), 1016), SaleWord::Paid);
        assert_eq!(word(paid(address, PRICE + 1), 5000), SaleWord::Paid);
        assert_eq!(word(paid(address, PRICE - 1), 5000), SaleWord::Other, "too little");
        assert_eq!(word(paid(Bytes32::new([2; 32]), PRICE), 5000), SaleWord::Other, "somebody else's");
    }

    /// `look` for the seller goes by this wallet's sale key, for the
    /// buyer by the tag's; and a listing cut short, or a chain that is
    /// silent, is no word at all.
    #[tokio::test]
    async fn both_sides_can_look_a_sale_up() {
        let (us, them) = (Side::of(buyer()), Side::of(seller()));
        let key = them.till().key();
        let paid = at(sale_address(&key, 1), 3, PRICE);
        let collected = at(sale_address(&key, 2), 4, PRICE);
        let missing = Bytes32::new([7; 32]);
        let ids = [(1, paid.coin_id()), (2, collected.coin_id()), (3, missing)];
        let chain = || Scripted::new(vec![page(vec![rec(paid, 1000, None), rec(collected, 900, Some(950))], Some(1003))]).with_peak(1004);
        let words = |seen: Vec<SaleSeen>| seen.into_iter().map(|s| (s.word, s.moved)).collect::<Vec<_>>();
        // Without an end named, a payment that is not there is past it.
        let want = vec![(SaleWord::Landing, false), (SaleWord::Paid, true), (SaleWord::Gone, false)];
        assert_eq!(words(them.till().look(&chain(), &sales_req("look", &ids)).await.unwrap()), want);
        let mut ask = sales_req("look", &ids);
        ask.key = Some(key_hex(&key));
        assert_eq!(words(us.till().look(&chain(), &ask).await.unwrap()), want);
        // By its own sale key the buyer finds that none of it is theirs.
        let mine = words(us.till().look(&chain(), &sales_req("look", &ids)).await.unwrap());
        assert_eq!(mine, vec![(SaleWord::Other, false), (SaleWord::Other, false), (SaleWord::Gone, false)]);
        let cut = Scripted::new(vec![CoinListing { truncated: true, ..page(vec![], Some(1003)) }]).with_peak(1004);
        assert_eq!(them.till().look(&cut, &sales_req("look", &ids)).await.unwrap_err().why, PayWhy::Chain);
        assert_eq!(them.till().look(&Unanswering, &sales_req("look", &ids)).await.unwrap_err().why, PayWhy::Chain);
        assert_eq!(them.till().look(&chain(), &sales_req("look", &[])).await.unwrap_err().why, PayWhy::Refused);
        let many: Vec<(u32, Bytes32)> = (1..=MAX_SALES_ASKED as u32 + 1).map(|n| (n, missing)).collect();
        assert_eq!(them.till().look(&chain(), &sales_req("look", &many)).await.unwrap_err().why, PayWhy::Refused);
    }

    /// COLLECT: the sales' coins that are the seller's, unspent and worth
    /// it, into the seller's wallet in one spend that Chia's rules pass.
    #[tokio::test]
    async fn the_seller_collects_what_was_paid() {
        let them = Side::of(seller());
        let key = them.till().key();
        let sale = |n: u32, seed: u8, amount: u64| at(sale_address(&key, n), seed, amount);
        let (one, two) = (sale(1, 1, PRICE), sale(2, 2, 3 * PRICE));
        let (moved, small, strange) = (sale(3, 3, PRICE), sale(4, 4, FEE), at(Bytes32::new([8; 32]), 5, PRICE));
        let named = [(1, one.coin_id()), (2, two.coin_id()), (3, moved.coin_id()), (4, small.coin_id()), (5, strange.coin_id())];
        let listed = vec![rec(one, 1000, None), rec(two, 1001, None), rec(moved, 900, Some(950)), rec(small, 1000, None), rec(strange, 1000, None)];
        let chain = Scripted::new(vec![page(listed, Some(1100))]).with_peak(1100);
        let (got, unanswered) = them.till().collect(&chain, &sales_req("collect", &named)).await.unwrap();
        assert!(unanswered.is_some());
        let bundle = sent(&them);
        let ours = our_puzzle_hash(&them.wallet);
        assert_eq!(made(&bundle), vec![(ours, 4 * PRICE - 2 * FEE)]);
        assert_eq!((got.sales, got.amount, got.fee), (2, 4 * PRICE - 2 * FEE, 2 * FEE));
        assert_eq!(got.coin, hex::encode(Coin::new(two.coin_id(), ours, got.amount).coin_id()));
        assert_eq!(bundle_fee(&bundle.coin_spends), Some(2 * FEE));
        let cost = valid(&bundle);
        assert!(got.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{cost}");
        // A second press while it confirms finds nothing to take.
        let listed = vec![rec(one, 1000, None), rec(two, 1001, None)];
        let chain = Scripted::new(vec![page(listed, Some(1101))]).with_peak(1101);
        assert_eq!(them.till().collect(&chain, &sales_req("collect", &named[..2])).await.unwrap_err().why, PayWhy::Empty);
        assert_eq!(chain.sent.load(Ordering::Relaxed), 0);
    }

    /// As many sales at once as one request names stay under what the fee
    /// covers.
    #[tokio::test]
    async fn a_full_request_of_sales_is_collected_at_once() {
        let them = Side::of(seller());
        let key = them.till().key();
        let coins: Vec<Coin> = (1..=MAX_SALES_ASKED as u32).map(|n| at(sale_address(&key, n), n as u8, PRICE)).collect();
        let named: Vec<(u32, Bytes32)> = coins.iter().zip(1..).map(|(c, n)| (n, c.coin_id())).collect();
        let chain = Scripted::new(vec![page(coins.iter().map(|c| rec(*c, 1000, None)).collect(), None)]).with_peak(1100);
        let (got, _) = them.till().collect(&chain, &sales_req("collect", &named)).await.unwrap();
        assert_eq!(got.sales as usize, MAX_SALES_ASKED);
        let cost = valid(&sent(&them));
        assert!(got.fee >= cost * (chia_sdk_driver::MIN_FEE_PER_COST + 1), "{cost}");
    }

    /// RETURN: back to the address the buyer paid from, out of the sale's
    /// own coin, or out of the wallet once that was collected; never for
    /// a coin that is no sale of this wallet's.
    #[tokio::test]
    async fn the_seller_pays_a_sale_back_to_its_buyer() {
        let key = Side::of(seller()).till().key();
        let theirs = our_puzzle_hash(&buyer());
        let bought_with = at(theirs, 1, TXCH);
        let paid = Coin::new(bought_with.coin_id(), sale_address(&key, 4), PRICE);
        let parent = || page(vec![rec(bought_with, 90, Some(1000))], None);
        let ask = sales_req("return", &[(4, paid.coin_id())]);

        let them = Side::of(seller());
        let chain = Scripted::new(vec![page(vec![rec(paid, 1000, None)], None), parent()]).with_peak(1100);
        let (got, _) = them.till().pay_back(&chain, &ask).await.unwrap();
        let bundle = sent(&them);
        assert_eq!(made(&bundle), vec![(theirs, PRICE - FEE)]);
        assert_eq!(bundle.coin_spends[0].coin, paid);
        assert_eq!((got.sales, got.amount, got.fee), (1, PRICE - FEE, FEE));
        valid(&bundle);
        assert_eq!(*chain.asked_names.lock().unwrap(), vec![vec![paid.coin_id()], vec![bought_with.coin_id()]]);

        // Collected before: the wallet pays, and its own fee beside it.
        let them = Side::of(seller());
        let ours = our_puzzle_hash(&them.wallet);
        let purse = at(ours, 6, TXCH);
        let chain = Scripted::new(vec![page(vec![rec(paid, 1000, Some(1050))], None), parent(), page(vec![rec(purse, 1050, None)], None)]).with_peak(1100);
        let (got, _) = them.till().pay_back(&chain, &ask).await.unwrap();
        let bundle = sent(&them);
        assert_eq!(made(&bundle), vec![(theirs, PRICE - FEE), (ours, TXCH - PRICE)]);
        assert_eq!((got.amount, got.fee), (PRICE - FEE, FEE));
        valid(&bundle);

        // Another sale's number, somebody else's coin, no coin, and a
        // parent the chain does not name.
        let them = Side::of(seller());
        for (records, parents, n, why) in [
            (vec![rec(paid, 1000, None)], parent(), 5, PayWhy::Refused),
            (vec![rec(purse, 1000, None)], parent(), 4, PayWhy::Refused),
            (vec![], parent(), 4, PayWhy::Refused),
            (vec![rec(paid, 1000, None)], page(vec![], None), 4, PayWhy::Chain),
        ] {
            let chain = Scripted::new(vec![page(records, None), parents]).with_peak(1100);
            let ask = sales_req("return", &[(n, paid.coin_id())]);
            assert_eq!(them.till().pay_back(&chain, &ask).await.unwrap_err().why, why);
            assert_eq!(chain.sent.load(Ordering::Relaxed), 0);
        }
    }
}
