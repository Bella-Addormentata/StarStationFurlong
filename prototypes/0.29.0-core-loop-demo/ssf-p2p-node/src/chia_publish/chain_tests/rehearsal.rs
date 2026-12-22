//! PROBE BRANCH ONLY, never to merge: the mainnet rehearsal's review.
//!
//! What the chain shows about the rehearsal's writes, read back through full
//! nodes and held against the sign-off table of `docs/TDD/ChiaLanePrivacy.md`
//! §10. A run of an hour can show rows 1, 2, 3, 5, 6, 7 and 9, and of row 4
//! the part that needs no second edition. It cannot show P(e) against P(e+1)
//! (row 4), the timing of an edition's first day (row 8), Sage (row 10) or a
//! packet capture (row 11).
//!
//! [`review`] reads only, through any [`ChainAccess`]: the pretend chain in
//! the test below, and two agreeing mainnet full nodes in
//! [`live_rehearsal_review`]. Its inputs are what a node leaves behind and no
//! key but the contact key, which a node hands out in its card: the listing's
//! mark (`publish_marks.json`), the knocks sent (`knocks.json`), the node's
//! id and its wallet's address.
//!
//! A run's log is public. Every line the review writes holds heights, sizes,
//! counts and the first 8 hex digits of an id, never a whole id or address.

use super::*;
use crate::chia_chain::CoinRecord;
use crate::chia_faucet::records_at;
use crate::chia_knock::SentKnock;
use crate::chia_resolve::{created_coins, parse_hex32};

/// A listing's body on the chain, in bytes (§2 of the privacy document).
const LISTING_BODY: usize = 360;
/// A knock's body on the chain, in bytes.
const KNOCK_BODY: usize = 392;
/// How far up a coin's parents the card holder's look goes (row 9).
const LINEAGE_STEPS: usize = 400;

/// The first 8 hex digits of an id: all a public log shows of one.
fn short(id: impl AsRef<[u8]>) -> String {
    let id = id.as_ref();
    hex::encode(&id[..id.len().min(4)])
}

/// What one node of the rehearsal leaves for the review.
pub(super) struct NodeFacts {
    pub name: String,
    /// The node's id, hex.
    pub node_id: String,
    /// Its wallet's address as a puzzle hash, when it has a wallet.
    pub money: Option<Bytes32>,
    /// `contact.key`: the key its card hands out.
    pub contact_key: Option<[u8; 32]>,
    /// `publish_marks.json`: its newest listing write.
    pub listing: Option<NodePublishMark>,
    /// `knocks.json`: the knocks it sent.
    pub knocks: Vec<SentKnock>,
}

pub(super) struct Facts {
    pub net: crate::chia_network::ChiaNet,
    pub nodes: Vec<NodeFacts>,
    /// A claim at the dish in this block or a later one that no node's files
    /// name is counted as someone else's during the run.
    pub since: u32,
    /// What no body may hold: the node ids and the machines' addresses, as
    /// text and as bytes, each with a name for the report.
    pub never: Vec<(String, Vec<u8>)>,
}

/// The review's lines, in order, and what failed.
#[derive(Default, Debug)]
pub(super) struct Report {
    pub lines: Vec<String>,
    pub fails: Vec<String>,
    /// The writes the nodes' files name.
    pub writes: usize,
    /// The claims in the dish's whole history.
    pub claims: usize,
    /// Claims since [`Facts::since`] that no node's files name.
    pub strangers_since: usize,
}

impl Report {
    fn say(&mut self, line: impl Into<String>) {
        self.lines.push(line.into());
    }

    fn pass(&mut self, row: &str, what: impl Into<String>) {
        self.lines.push(format!("PASS row {row}: {}", what.into()));
    }

    fn fail(&mut self, row: &str, what: impl Into<String>) {
        let what = format!("row {row}: {}", what.into());
        self.lines.push(format!("FAIL {what}"));
        self.fails.push(what);
    }
}

/// One write as a node's files name it.
struct Write {
    node: String,
    kind: &'static str,
    /// The size its body has on the chain.
    body: usize,
    era: u64,
    hint: Bytes32,
    /// The gift g its burner spent.
    gift: Bytes32,
    /// The dish coin F its claim spent.
    parked: Bytes32,
    /// The digest the node kept of its body.
    memo: Bytes32,
    /// The burner's address.
    payer: Bytes32,
    /// The block the node read it back in, 0 where it never did.
    landed: u32,
}

impl Write {
    #[allow(clippy::too_many_arguments)]
    fn of(node: &str, kind: &'static str, body: usize, era: u64, hint: &str, gift: &str, parked: &str, memo: &str, payer: Option<&str>, landed: u32) -> Result<Write> {
        let hex32 = |what: &str, value: &str| parse_hex32(value).ok_or_else(|| anyhow!("its {what} is no 32-byte hex value"));
        Ok(Write {
            node: node.to_string(),
            kind,
            body,
            era,
            hint: hex32("hint", hint)?,
            gift: hex32("gift coin", gift)?,
            parked: hex32("dish coin", parked)?,
            memo: hex32("memo digest", memo)?,
            payer: hex32("payer", payer.unwrap_or_default())?,
            landed,
        })
    }

    fn tag(&self) -> String {
        format!("{}'s {}", self.node, self.kind)
    }
}

/// One claim in a dish's history, as the chain serves it, with the gift's own
/// spend where there is one.
struct Claim {
    /// The dish coin F it spent, and the block.
    dish: Coin,
    height: u32,
    /// The one coin it made outside the dish, when it made exactly one of the
    /// gift's amount.
    gift: Option<Coin>,
    /// What the claim alone paid the farmers.
    fee: Option<u64>,
    /// What went back to the dish, and in how many coins.
    left: u128,
    back: usize,
    /// The coin the gift's spend made, with its memos, when that spend is in
    /// the claim's block and makes one coin.
    written: Option<(Coin, Vec<Bytes>)>,
    /// The end blocks the claim and the gift's spend name.
    ends: (Option<u32>, Option<u32>),
    /// The gift's spend, its solution as served.
    solution: Vec<u8>,
    /// Where its shape is not a write's (row 3), in words.
    off: Vec<String>,
}

async fn by_name(client: &impl ChainAccess, id: Bytes32) -> Result<Option<CoinRecord>> {
    let listing = client.coin_records_by_names(vec![id], true, None).await.map_err(|e| anyhow!("coin {} by name: {e}", short(id)))?;
    Ok(listing.records.into_iter().find(|r| r.coin.coin_id() == id))
}

async fn spend_of(client: &impl ChainAccess, id: Bytes32, height: u32) -> Result<crate::chia_chain::PuzzleAndSolution> {
    client
        .puzzle_and_solution(id, height)
        .await
        .map_err(|e| anyhow!("the spend of {} at {height}: {e}", short(id)))?
        .ok_or_else(|| anyhow!("no spend of {} is served at {height}", short(id)))
}

/// Every coin under `hint`, spent or not.
async fn under_hint(client: &impl ChainAccess, hint: Bytes32) -> Result<Vec<CoinRecord>> {
    let mut gathered = crate::chia_chain::PagedRecords::default();
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_FAUCET_PAGES {
        let page = client.coin_records_by_hint(hint, None, true, cursor.take()).await.map_err(|e| anyhow!("coins under hint {}: {e}", short(hint)))?;
        gathered.fold(page.records);
        match page.next_cursor {
            Some(next) if page.truncated => cursor = Some(next),
            _ => {
                anyhow::ensure!(!page.truncated, "the listing under hint {} was cut short", short(hint));
                return Ok(gathered.into_records());
            }
        }
    }
    anyhow::bail!("the listing under hint {} did not end in {MAX_FAUCET_PAGES} pages", short(hint))
}

/// The claim that spent the dish coin `f`, read from the chain.
async fn read_claim(client: &impl ChainAccess, params: &FaucetParams, f: &CoinRecord) -> Result<Claim> {
    let dish_ph = params.puzzle_hash();
    let spend = spend_of(client, f.coin.coin_id(), f.spent_block_index).await?;
    let outs = created_coins(&spend)?;
    let (back, out): (Vec<_>, Vec<_>) = outs.iter().cloned().partition(|o| o.puzzle_hash == dish_ph);
    let made: u128 = outs.iter().map(|o| u128::from(o.amount)).sum();
    let left: u128 = back.iter().map(|o| u128::from(o.amount)).sum();
    let fee = u128::from(f.coin.amount).checked_sub(made).and_then(|fee| u64::try_from(fee).ok());
    let mut off = Vec::new();
    if back.len() > 2 {
        off.push(format!("the dish's remainder is in {} coins", back.len()));
    }
    let exact = fee == Some(params.fee);
    let all_of_it = left == 0 && fee.is_some_and(|fee| fee >= params.fee && fee <= 2 * params.fee);
    if !(exact || all_of_it) {
        off.push(format!("the claim pays the farmers {fee:?} mojos and leaves {left}"));
    }
    let gift = match out.as_slice() {
        [one] if one.amount == params.gift => Some(Coin::new(f.coin.coin_id(), one.puzzle_hash, one.amount)),
        _ => {
            off.push(format!("the claim makes {} coin(s) outside the dish, of {:?} mojos", out.len(), out.iter().map(|o| o.amount).collect::<Vec<_>>()));
            None
        }
    };
    let claim_spend = chia_protocol::CoinSpend::new(f.coin, spend.puzzle_reveal.clone(), spend.solution.clone());
    let mut ends = (bundle_ends(&[claim_spend]), None);
    let (mut written, mut solution) = (None, Vec::new());
    if let Some(g) = gift {
        match by_name(client, g.coin_id()).await? {
            None => off.push("the gift is not on the chain".into()),
            Some(record) if !record.spent => off.push("the gift was never spent: a claim with no write".into()),
            Some(record) if record.confirmed_block_index != f.spent_block_index || record.spent_block_index != f.spent_block_index => {
                off.push(format!("the gift was made in block {} and spent in block {}, the claim is in {}", record.confirmed_block_index, record.spent_block_index, f.spent_block_index));
            }
            Some(record) => {
                let burner = spend_of(client, g.coin_id(), record.spent_block_index).await?;
                match created_coins(&burner)?.as_slice() {
                    [w] if w.puzzle_hash == g.puzzle_hash && w.amount == 1 => {
                        if w.memos.len() != 2 || w.memos[0].len() != 32 {
                            off.push(format!("the written coin has {} memo(s), of {:?} bytes", w.memos.len(), w.memos.iter().map(|m| m.len()).collect::<Vec<_>>()));
                        }
                        written = Some((Coin::new(g.coin_id(), w.puzzle_hash, 1), w.memos.clone()));
                    }
                    other => off.push(format!(
                        "the gift's spend makes {} coin(s), of {:?} mojos, {} of them at its own address",
                        other.len(),
                        other.iter().map(|o| o.amount).collect::<Vec<_>>(),
                        other.iter().filter(|o| o.puzzle_hash == g.puzzle_hash).count()
                    )),
                }
                solution = burner.solution.as_ref().to_vec();
                ends.1 = bundle_ends(&[chia_protocol::CoinSpend::new(g, burner.puzzle_reveal.clone(), burner.solution.clone())]);
            }
        }
    }
    match ends {
        (Some(claim), Some(burner)) if burner <= claim => {}
        (claim, burner) => off.push(format!("the end blocks named: the claim's {claim:?}, the burner's {burner:?}")),
    }
    Ok(Claim { dish: f.coin, height: f.spent_block_index, gift, fee, left, back: back.len(), written, ends, solution, off })
}

/// Whether `addr` ("ip:port") is one the open internet routes to: the node's
/// own rule for what a listing may hold (`chia_public_addrs`), and none of
/// the plain home-network kinds by the standard library's word.
fn is_public(addr: &str) -> bool {
    let Ok(parsed) = addr.parse::<std::net::SocketAddr>() else {
        return false;
    };
    let plain = match parsed.ip() {
        std::net::IpAddr::V4(v4) => !(v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified()),
        std::net::IpAddr::V6(v6) => !(v6.is_loopback() || v6.is_unspecified() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80),
    };
    plain && crate::chia_public_addrs(&[addr.to_string()]).len() == 1
}

fn holds(haystack: &[u8], needle: &[u8]) -> bool {
    !needle.is_empty() && haystack.windows(needle.len()).any(|window| window == needle)
}

/// The review. `Err` only when the chain could not be read; everything it
/// finds, good or bad, is in the [`Report`].
pub(super) async fn review(client: &impl ChainAccess, facts: &Facts) -> Result<Report> {
    let mut r = Report::default();
    let net = facts.net;
    let params = FaucetParams::lobby(net);
    let dish_ph = params.puzzle_hash();
    let peak = client.peak_height().await.map_err(|e| anyhow!("the chain's peak: {e}"))?;
    let money: HashMap<Bytes32, &str> = facts.nodes.iter().filter_map(|n| n.money.map(|m| (m, n.name.as_str()))).collect();

    // The run's writes, as the nodes' files name them.
    let mut writes: Vec<Write> = Vec::new();
    for node in &facts.nodes {
        if let Some(mark) = &node.listing {
            match Write::of(&node.name, "listing", LISTING_BODY, mark.era, &mark.hint, &mark.coin_id, &mark.parked, &mark.memo, mark.payer.as_deref(), mark.confirmed_height) {
                Ok(write) => writes.push(write),
                Err(e) => r.fail("2", format!("{}'s listing mark cannot be followed: {e}", node.name)),
            }
        }
        for knock in &node.knocks {
            match Write::of(&node.name, "knock", KNOCK_BODY, knock.era, &knock.hint, &knock.coin_id, &knock.parked, &knock.memo, knock.payer.as_deref(), knock.confirmed_height) {
                Ok(write) => writes.push(write),
                Err(e) => r.fail("2", format!("a knock {} sent cannot be followed: {e}", node.name)),
            }
        }
    }
    r.writes = writes.len();
    let burners: HashSet<Bytes32> = writes.iter().map(|w| w.payer).collect();

    // The dish's whole history (rows 3 and 7).
    let (dish, partial) = records_at(client, dish_ph).await?;
    if partial {
        r.fail("7", "the dish's listing was cut short, so its history is not whole");
    }
    let dish_ids: HashSet<Bytes32> = dish.iter().map(|c| c.coin.coin_id()).collect();
    let mut claims = Vec::new();
    for f in dish.iter().filter(|c| c.spent) {
        claims.push(read_claim(client, &params, f).await?);
    }
    claims.sort_by_key(|c| c.height);
    r.claims = claims.len();
    let held: u128 = dish.iter().filter(|c| !c.spent).map(|c| u128::from(c.coin.amount)).sum();
    r.say(format!(
        "peak {peak}, edition {}. The dish: {} coin(s) ever, {} unspent holding {held} mojos ({} writes), {} claim(s) in its history",
        chia_lane::era_of(peak),
        dish.len(),
        dish.iter().filter(|c| !c.spent).count(),
        held / u128::from(params.price()),
        claims.len()
    ));
    for c in &claims {
        let recipient = c.gift.map(|g| g.puzzle_hash);
        let whose = match writes.iter().find(|w| w.parked == c.dish.coin_id()) {
            Some(w) => w.tag(),
            None if recipient.is_some_and(|p| burners.contains(&p)) => "an earlier write from a key of this run".to_string(),
            None if c.height >= facts.since => {
                r.strangers_since += 1;
                "SINCE THE RUN BEGAN and in no node's files: someone else's, or a write a node lost track of".to_string()
            }
            None => "before this run".to_string(),
        };
        let body = c.written.as_ref().map(|(_, memos)| memos.iter().map(|m| m.len()).collect::<Vec<_>>());
        r.say(format!(
            "claim in block {}: dish coin {} of {} mojos gave {} and left {} in {} coin(s), the farmers got {:?}; the gift's own spend made a coin with memos of {:?} bytes; ends named: claim {:?}, burner {:?}{}. It is {whose}",
            c.height,
            short(c.dish.coin_id()),
            c.dish.amount,
            match c.gift {
                Some(g) => format!("{} mojo(s) to {}", g.amount, short(g.puzzle_hash)),
                None => "no single gift".to_string(),
            },
            c.left,
            c.back,
            c.fee,
            body,
            c.ends.0,
            c.ends.1,
            if c.off.is_empty() { String::new() } else { format!("; not a write's shape: {}", c.off.join("; ")) },
        ));
        if let Some(name) = recipient.and_then(|p| money.get(&p)) {
            r.fail("7", format!("the claim in block {} pays {name}'s money address", c.height));
        }
    }
    let run_claims: Vec<&Claim> = claims.iter().filter(|c| writes.iter().any(|w| w.parked == c.dish.coin_id()) || c.gift.is_some_and(|g| burners.contains(&g.puzzle_hash))).collect();
    if writes.is_empty() {
        r.say("no node's files name a write, so rows 2 to 6 have nothing to hold against the chain");
    } else if run_claims.iter().all(|c| c.gift.is_some_and(|g| burners.contains(&g.puzzle_hash) && !money.contains_key(&g.puzzle_hash))) {
        r.pass("7", format!("the {} claim(s) of this run's nodes each pay a burner of theirs, none a money address, and all are at the lobby dish", run_claims.len()));
    } else {
        r.fail("7", "a claim of this run's nodes pays something else than a burner of theirs");
    }

    // Row 3: each write's claim and its own spend.
    for w in &writes {
        let Some(c) = claims.iter().find(|c| c.dish.coin_id() == w.parked) else {
            r.fail("3", format!("{}: the dish coin its files name ({}) is no spent coin of the lobby dish", w.tag(), short(w.parked)));
            continue;
        };
        let mut off = c.off.clone();
        if c.gift.map(|g| g.coin_id()) != Some(w.gift) {
            off.push("the claim's gift is not the coin the node's files name".into());
        }
        if c.gift.map(|g| g.puzzle_hash) != Some(w.payer) {
            off.push("the gift went to another address than the one the node's files name".into());
        }
        if let Some((_, memos)) = &c.written {
            if memos.len() == 2 {
                if memos[0].as_ref() != w.hint.as_ref() {
                    off.push("the first memo is not the hint the node's files name".into());
                }
                if memos[1].len() != w.body {
                    off.push(format!("the body is {} bytes, a {}'s is {}", memos[1].len(), w.kind, w.body));
                }
                if memo_digest(memos[1].as_ref()) != w.memo {
                    off.push("the body is not the one the node kept the digest of".into());
                }
            }
        }
        if w.landed != c.height {
            off.push(format!("the node's files say block {}, the chain says {}", w.landed, c.height));
        }
        if off.is_empty() {
            r.pass(
                "3",
                format!(
                    "{}: in block {} one dish coin was claimed and its gift spent, to one 1-mojo coin at the same address ({}) with a 32-byte hint and a {}-byte body; the farmers got {} mojos; both spends name an end block ({} and {})",
                    w.tag(),
                    c.height,
                    short(w.payer),
                    w.body,
                    c.fee.unwrap_or_default(),
                    c.ends.0.unwrap_or_default(),
                    c.ends.1.unwrap_or_default()
                ),
            );
        } else {
            for what in off {
                r.fail("3", format!("{}: {what}", w.tag()));
            }
        }
    }

    // Row 2: every coin at each burner's address. Row 4, the part one edition
    // shows: the addresses and their coins stand apart.
    let mut at_burner: Vec<(Bytes32, Vec<CoinRecord>)> = Vec::new();
    for w in &writes {
        if at_burner.iter().any(|(p, _)| *p == w.payer) {
            continue;
        }
        let (coins, partial) = records_at(client, w.payer).await?;
        if partial {
            r.fail("2", format!("the listing of the address of {} was cut short", w.tag()));
        }
        at_burner.push((w.payer, coins));
    }
    let home_of: HashMap<Bytes32, Bytes32> = at_burner.iter().flat_map(|(p, coins)| coins.iter().map(move |c| (c.coin.coin_id(), *p))).collect();
    let mut written_at: HashMap<Bytes32, HashSet<Bytes32>> = HashMap::new();
    for (p, coins) in &at_burner {
        let names: Vec<String> = writes.iter().filter(|w| w.payer == *p).map(Write::tag).collect();
        let gifts: Vec<&CoinRecord> = coins.iter().filter(|c| dish_ids.contains(&c.coin.parent_coin_info)).collect();
        let gift_ids: HashSet<Bytes32> = gifts.iter().map(|c| c.coin.coin_id()).collect();
        let written: Vec<&CoinRecord> = coins.iter().filter(|c| gift_ids.contains(&c.coin.parent_coin_info)).collect();
        let others: Vec<&CoinRecord> = coins.iter().filter(|c| !dish_ids.contains(&c.coin.parent_coin_info) && !gift_ids.contains(&c.coin.parent_coin_info)).collect();
        written_at.insert(*p, written.iter().map(|c| c.coin.coin_id()).collect());
        let mut off = Vec::new();
        if gifts.iter().any(|g| !g.spent || g.coin.amount != params.gift) {
            off.push("a gift there is unspent, or is not the dish's gift".to_string());
        }
        if written.iter().any(|w| w.spent || w.coin.amount != 1) {
            off.push("a written coin there was spent, or is not 1 mojo".to_string());
        }
        if written.len() != gifts.len() || gifts.is_empty() {
            off.push(format!("{} gift(s) and {} written coin(s) there", gifts.len(), written.len()));
        }
        if others.iter().any(|o| o.spent) {
            off.push("a coin somebody else paid there was spent".to_string());
        }
        if off.is_empty() {
            r.pass(
                "2",
                format!(
                    "the address of {} ({}): {} gift(s), each the child of a lobby dish coin and spent; {} written coin(s), each the child of a gift, 1 mojo and unspent; {} coin(s) paid there by someone else, unspent",
                    names.join(" and "),
                    short(p),
                    gifts.len(),
                    written.len(),
                    others.len()
                ),
            );
        } else {
            for what in off {
                r.fail("2", format!("the address of {} ({}): {what}", names.join(" and "), short(p)));
            }
        }
        for o in &others {
            if home_of.get(&o.coin.parent_coin_info).is_some_and(|home| home != p) {
                r.fail("4", format!("a coin at the address of {} is the child of a coin at another key's address", names.join(" and ")));
            }
        }
    }
    if !writes.is_empty() {
        let distinct = |ids: Vec<Bytes32>| ids.iter().collect::<HashSet<_>>().len() == ids.len();
        let apart = distinct(writes.iter().map(|w| w.payer).collect()) && distinct(writes.iter().map(|w| w.gift).collect()) && distinct(writes.iter().map(|w| w.parked).collect());
        let clean = writes.iter().all(|w| w.payer != dish_ph && !money.contains_key(&w.payer));
        if apart && clean {
            r.pass(
                "4 (the part one edition shows)",
                format!("the {} writes come from {} addresses, with a dish coin and a gift of its own each; none is a money address or the dish, and no coin at one is the child of a coin at another", writes.len(), writes.len()),
            );
        } else {
            r.fail("4", "two of the run's writes share an address, a gift or a dish coin, or one comes from a money address or the dish");
        }
    }

    // Row 5: the hints.
    for w in &writes {
        let coins = under_hint(client, w.hint).await?;
        let mine = written_at.get(&w.payer).cloned().unwrap_or_default();
        let theirs = coins.iter().filter(|c| !mine.contains(&c.coin.coin_id())).count();
        r.say(format!("hint {} of {}: {} coin(s) under it, {} of them not this key's", short(w.hint), w.tag(), coins.len(), theirs));
        if coins.len() - theirs == 0 {
            r.fail("5", format!("{}: no coin of its key is found under its hint", w.tag()));
        }
        if w.kind == "listing" {
            if coins.len() - theirs > MAX_NODE_WRITES_PER_ERA as usize + 1 {
                r.fail("9", format!("{}: {} writes in one edition", w.tag(), coins.len() - theirs));
            }
            if let Some(ck) = facts.nodes.iter().find(|n| n.name == w.node).and_then(|n| n.contact_key) {
                if Bytes32::new(chia_lane::derive_ck_hint(net, &ck, w.era)) != w.hint {
                    r.fail("5", format!("{}: its hint is not the one its contact key and edition give on this network", w.tag()));
                }
                let other = match net {
                    crate::chia_network::ChiaNet::Mainnet => crate::chia_network::ChiaNet::Testnet11,
                    _ => crate::chia_network::ChiaNet::Mainnet,
                };
                let elsewhere = Bytes32::new(chia_lane::derive_ck_hint(other, &ck, w.era));
                if elsewhere == w.hint {
                    r.fail("5", format!("{}: the hint is the same on both networks", w.tag()));
                } else if !under_hint(client, elsewhere).await?.is_empty() {
                    r.fail("5", format!("{}: a coin sits under the other network's hint for its key and edition", w.tag()));
                }
            }
        }
    }
    if !writes.is_empty() {
        let hints: HashSet<Bytes32> = writes.iter().map(|w| w.hint).collect();
        if hints.len() == writes.len() {
            r.pass("5", format!("the {} writes carry {} different hints, each listing's is the one its contact key gives on this network, and nothing sits under the other network's", writes.len(), hints.len()));
        } else {
            r.fail("5", "two of the run's writes carry the same hint");
        }
    }

    // Row 6: what no body may hold.
    if !writes.is_empty() {
        let mut found = 0;
        for w in &writes {
            let Some(c) = claims.iter().find(|c| c.dish.coin_id() == w.parked) else { continue };
            let body = c.written.as_ref().and_then(|(_, memos)| memos.get(1)).map(|m| m.as_ref().to_vec()).unwrap_or_default();
            for (what, bytes) in &facts.never {
                if holds(&body, bytes) || holds(&c.solution, bytes) {
                    found += 1;
                    r.fail("6", format!("{}: its body or its spend holds {what}", w.tag()));
                }
            }
        }
        if found == 0 {
            r.pass("6", format!("none of {} strings (the node ids and the machines' addresses, as text and as bytes) is in a body or in a burner's spend", facts.never.len()));
        }
    }

    // Row 9: as a card holder.
    for node in &facts.nodes {
        let Some(ck) = node.contact_key else { continue };
        let found = read_ck(net, client, &ck, peak, unix_now(), &mut HashMap::new()).await?;
        match (&node.listing, found.is_empty()) {
            (None, true) => r.say(format!("{}'s card opens no listing, and its files name none", node.name)),
            (None, false) => r.fail("9", format!("{}'s card opens {} listing(s), though its files name no write", node.name, found.len())),
            (Some(_), true) => r.fail("9", format!("{}'s listing does not open for a holder of its card", node.name)),
            (Some(_), false) => {
                let mut off = Vec::new();
                let mut addresses = 0;
                for f in &found {
                    if !f.record.node_id.eq_ignore_ascii_case(&node.node_id) {
                        off.push("a listing under its card names another node".to_string());
                    }
                    addresses = addresses.max(f.record.addrs.len());
                    if f.record.addrs.iter().any(|a| !is_public(a)) {
                        off.push("a listing holds an address the open internet does not route to".to_string());
                    }
                }
                // No path from the listing's coin back to a money address.
                let newest = found.iter().max_by_key(|f| f.confirmed_height).expect("not empty");
                // The walk ends at the first coin that is neither a burner's
                // nor the dish's, the one that paid the dish, or where the
                // chain knows no parent.
                let (mut at, mut steps, mut trail, mut ended) = (newest.coin_id, 0, Vec::new(), false);
                while steps < LINEAGE_STEPS {
                    let Some(record) = by_name(client, at).await? else {
                        ended = !trail.is_empty();
                        break;
                    };
                    let ph = record.coin.puzzle_hash;
                    if let Some(name) = money.get(&ph) {
                        off.push(format!("a parent of the listing's coin sits at {name}'s money address"));
                    }
                    let kind = if ph == dish_ph {
                        "dish"
                    } else if burners.contains(&ph) {
                        "burner"
                    } else {
                        "outside"
                    };
                    trail.push(kind);
                    if kind == "outside" {
                        ended = true;
                        break;
                    }
                    at = record.coin.parent_coin_info;
                    steps += 1;
                }
                if !ended {
                    off.push(format!("the listing coin's parents could not be followed to their end: {} step(s) taken", trail.len()));
                }
                let trail = format!(
                    "{} burner coin(s), then {} dish coin(s), then {}",
                    trail.iter().filter(|kind| **kind == "burner").count(),
                    trail.iter().filter(|kind| **kind == "dish").count(),
                    if trail.ends_with(&["outside"]) { "the coin that paid the dish" } else { "a coin with no parent on this chain" }
                );
                if off.is_empty() {
                    r.pass(
                        "9",
                        format!(
                            "{}'s listing opens for a holder of its card: {} listing(s) this edition or last, its node id, {} address(es) at the most, all public; the coin's line of parents is {}, none of them at a money address",
                            node.name,
                            found.len(),
                            addresses,
                            trail
                        ),
                    );
                } else {
                    for what in off {
                        r.fail("9", format!("{}: {what}", node.name));
                    }
                }
            }
        }
    }

    // Row 1: the money addresses.
    let burner_coin_ids: HashSet<Bytes32> = home_of.keys().copied().collect();
    for node in &facts.nodes {
        let Some(address) = node.money else { continue };
        let (coins, partial) = records_at(client, address).await?;
        let mut off = Vec::new();
        if partial {
            off.push("its listing was cut short".to_string());
        }
        let ids: HashSet<Bytes32> = coins.iter().map(|c| c.coin.coin_id()).collect();
        for c in &coins {
            if dish_ids.contains(&c.coin.parent_coin_info) || burner_coin_ids.contains(&c.coin.parent_coin_info) {
                off.push("a coin there comes from the dish or from a burner".to_string());
            }
            if let Some(parent) = by_name(client, c.coin.parent_coin_info).await? {
                if parent.spent {
                    let spend = spend_of(client, parent.coin.coin_id(), parent.spent_block_index).await?;
                    if crate::chia_resolve::output_memos(&spend, c.coin.puzzle_hash, c.coin.amount)?.is_some_and(|memos| !memos.is_empty()) {
                        off.push("a coin there carries a memo".to_string());
                    }
                }
            }
        }
        let goes_out = dish.iter().map(|c| &c.coin).chain(at_burner.iter().flat_map(|(_, coins)| coins.iter().map(|c| &c.coin))).any(|coin| ids.contains(&coin.parent_coin_info));
        if goes_out {
            off.push("a coin at the dish or at a burner comes from there".to_string());
        }
        if off.is_empty() {
            r.pass("1", format!("{}'s money address holds {} coin(s): none with a memo, none from or to a burner or the dish", node.name, coins.len()));
        } else {
            for what in off {
                r.fail("1", format!("{}'s money address: {what}", node.name));
            }
        }
    }
    Ok(r)
}

/// `node`'s listing for `era` under the contact key `ck`, from test wallet
/// `n`'s burner for it: [`Setup::listing`] with a contact key of the
/// caller's, since two nodes that list under one key share a hint.
async fn listing_under(s: &mut Setup, n: u8, node: &iroh::SecretKey, ck: &[u8; 32], era: u64, entries: &[AddrEntry], seed: u64) -> Result<(Bytes32, MemoWrite)> {
    let at = s.later();
    let wallet = wallet(n);
    let root = BurnerRoot::of(&MoneyKey::new(wallet.clone()), NET);
    let mut rng = StdRng::seed_from_u64(seed);
    sendable(publish_node_presence_with(&s.lease, &s.fuse, NET, &s.money, at, &root, Payer::of(&wallet), node, ck, era, entries, unix_now(), &mut rng)).await
}

/// A write lands, and the chain is left ready for the next one: the block
/// that takes it, the other payers' turn, the lease settled, and the dish's
/// remainder old enough to claim. The block it landed in.
async fn land(s: &mut Setup) -> u32 {
    let landed = s.chain.farm().await;
    s.chain.farm_blocks(SPACING_MAX_BLOCKS).await;
    s.reconcile().await;
    s.reconcile().await;
    s.chain.farm_blocks(GAP_BLOCKS).await;
    landed
}

/// The mark a node saves of a listing it read back from the chain in `landed`.
fn read_back(hint: Bytes32, write: &MemoWrite, node: &iroh::SecretKey, landed: u32) -> NodePublishMark {
    let mut mark = NodePublishMark::written(0, 1, "addrs".into(), unix_now(), hint, write, node.public().to_string());
    mark.confirmed = true;
    mark.confirmed_height = landed;
    mark
}

/// The review passes what this build's writers write: two nodes' listings
/// and one node's knock, each paid for by the one coin of the lobby dish, as
/// the rehearsal's are. Then it names what is off, each time by the row: a
/// body that is not the one the node kept the digest of, a mark under another
/// node's hint, a body that holds what it may not, a listing with a home
/// network's address, and a claim of the dish that pays a money address. A
/// coin somebody else paid to a burner's address is counted and fails nothing.
#[tokio::test]
async fn the_review_passes_what_the_writers_write_and_names_what_is_off() {
    let mut s = setup().await;
    s.past_the_hold();
    let (node_a, node_b, node_c) = (iroh::SecretKey::generate(), iroh::SecretKey::generate(), iroh::SecretKey::generate());
    let (ck_a, ck_b, ck_c) = ([61u8; 32], [62u8; 32], [63u8; 32]);
    let since = s.chain.peak();
    ready_dish(&s, 8).await;
    let (hint_a, write_a) = listing_under(&mut s, 1, &node_a, &ck_a, 0, &entries_of("203.0.114.9:4444", 1), 1).await.unwrap();
    let landed_a = land(&mut s).await;
    let (hint_b, write_b) = listing_under(&mut s, 2, &node_b, &ck_b, 0, &entries_of("203.0.114.10:4444", 1), 2).await.unwrap();
    let landed_b = land(&mut s).await;
    let (req, _host_kx) = host_card(ck_a);
    let (hint_k, write_k) = s.knock(2, &node_b, &req, 0, move || Ok(Some(ck_b)), 3).await.unwrap();
    let landed_k = land(&mut s).await;
    let mut knock = sent_knock_of(&req, 0, hint_k, &write_k, unix_now());
    knock.confirmed_height = landed_k;

    let ids_and_addresses = || -> Vec<(String, Vec<u8>)> {
        let mut never = Vec::new();
        for (name, node) in [("A", &node_a), ("B", &node_b)] {
            never.push((format!("{name}'s node id as text"), node.public().to_string().into_bytes()));
            never.push((format!("{name}'s node id as bytes"), node.public().as_bytes().to_vec()));
        }
        never.push(("A's address as text".into(), b"203.0.114.9".to_vec()));
        never.push(("A's address as bytes".into(), vec![203, 0, 114, 9]));
        never
    };
    let facts = || Facts {
        net: NET,
        since,
        never: ids_and_addresses(),
        nodes: vec![
            NodeFacts {
                name: "A".into(),
                node_id: node_a.public().to_string(),
                money: Some(our_puzzle_hash(&wallet(1))),
                contact_key: Some(ck_a),
                listing: Some(read_back(hint_a, &write_a, &node_a, landed_a)),
                knocks: vec![],
            },
            NodeFacts {
                name: "B".into(),
                node_id: node_b.public().to_string(),
                money: Some(our_puzzle_hash(&wallet(2))),
                contact_key: Some(ck_b),
                listing: Some(read_back(hint_b, &write_b, &node_b, landed_b)),
                knocks: vec![knock.clone()],
            },
        ],
    };

    // As written: every row passes.
    let report = review(&s.money, &facts()).await.unwrap();
    assert!(report.fails.is_empty(), "{:#?}", report.lines);
    assert_eq!((report.writes, report.claims, report.strangers_since), (3, 3, 0), "{:#?}", report.lines);
    for row in ["1", "2", "3", "4 (the part one edition shows)", "5", "6", "7", "9"] {
        assert!(report.lines.iter().any(|line| line.starts_with(&format!("PASS row {row}:"))), "row {row}: {:#?}", report.lines);
    }
    assert_eq!(report.lines.iter().filter(|line| line.starts_with("PASS row 3:")).count(), 3, "each write's shape: {:#?}", report.lines);
    let whole = report.lines.join("\n");
    for id in [node_a.public().to_string(), node_b.public().to_string(), hex::encode(hint_a), hex::encode(write_a.coins.parent)] {
        assert!(!whole.contains(&id), "the report prints no whole id");
    }

    // A body that is not the one the node kept the digest of.
    let mut off = facts();
    off.nodes[1].listing.as_mut().unwrap().memo = hex::encode([7u8; 32]);
    let report = review(&s.money, &off).await.unwrap();
    assert_eq!(report.fails, vec!["row 3: B's listing: the body is not the one the node kept the digest of".to_string()]);

    // A's mark under B's hint.
    let mut off = facts();
    off.nodes[0].listing.as_mut().unwrap().hint = hex::encode(hint_b);
    let report = review(&s.money, &off).await.unwrap();
    for what in [
        "row 3: A's listing: the first memo is not the hint the node's files name",
        "row 5: A's listing: no coin of its key is found under its hint",
        "row 5: A's listing: its hint is not the one its contact key and edition give on this network",
        "row 5: two of the run's writes carry the same hint",
    ] {
        assert!(report.fails.iter().any(|fail| fail == what), "{what}: {:#?}", report.fails);
    }
    assert!(report.fails.iter().all(|fail| fail.starts_with("row 3") || fail.starts_with("row 5")), "{:#?}", report.fails);

    // A body that holds what it may not: here a piece of the body itself.
    let written = under_hint(&s.money, hint_a).await.unwrap();
    let gift = by_name(&s.money, written[0].coin.parent_coin_info).await.unwrap().expect("the gift");
    let body = created_coins(&spend_of(&s.money, gift.coin.coin_id(), gift.spent_block_index).await.unwrap()).unwrap()[0].memos[1].clone();
    assert_eq!(body.len(), LISTING_BODY);
    let mut off = facts();
    off.never.push(("a piece of its own body".into(), body.as_ref()[100..116].to_vec()));
    let report = review(&s.money, &off).await.unwrap();
    assert_eq!(report.fails, vec!["row 6: A's listing: its body or its spend holds a piece of its own body".to_string()]);

    // A third node lists a home network's address.
    let (hint_c, write_c) = listing_under(&mut s, 3, &node_c, &ck_c, 0, &entries_of("192.168.1.5:4444", 1), 4).await.unwrap();
    let landed_c = land(&mut s).await;
    let with_c = || {
        let mut facts = facts();
        facts.nodes.push(NodeFacts {
            name: "C".into(),
            node_id: node_c.public().to_string(),
            money: Some(our_puzzle_hash(&wallet(3))),
            contact_key: Some(ck_c),
            listing: Some(read_back(hint_c, &write_c, &node_c, landed_c)),
            knocks: vec![],
        });
        facts
    };
    let report = review(&s.money, &with_c()).await.unwrap();
    assert_eq!(report.fails, vec!["row 9: C: a listing holds an address the open internet does not route to".to_string()]);
    assert_eq!((report.writes, report.claims), (4, 4));

    // Somebody else pays a mojo to A's burner address: counted, and no row fails.
    let burner_a = parse_hex32(&write_a.payer.hex()).unwrap();
    s.chain.fund(burner_a, 1, None);
    s.chain.farm().await;
    let report = review(&s.money, &facts()).await.unwrap();
    assert!(report.fails.is_empty(), "{:#?}", report.lines);
    assert!(report.lines.iter().any(|line| line.starts_with("PASS row 2: the address of A's listing") && line.ends_with("1 coin(s) paid there by someone else, unspent")), "{:#?}", report.lines);

    // A claim of the dish that pays B's money address.
    let (dish, _) = records_at(&s.money, lobby().puzzle_hash()).await.unwrap();
    let left = dish.iter().find(|c| !c.spent).expect("the dish's remainder").coin;
    s.money.push_tx(claim(&s, &lobby(), left, our_puzzle_hash(&wallet(2)))).await.unwrap();
    let taken = s.chain.farm().await;
    let report = review(&s.money, &facts()).await.unwrap();
    assert_eq!(
        report.fails,
        vec![format!("row 7: the claim in block {taken} pays B's money address"), "row 1: B's money address: a coin there comes from the dish or from a burner".to_string()],
        "{:#?}",
        report.lines
    );
    assert_eq!(report.strangers_since, 2, "C's claim and the claim to the money address are in no file of A's or B's");
    assert!(report.lines.iter().any(|line| line.contains(&format!("claim in block {taken}:")) && line.contains("the gift was never spent: a claim with no write")), "{:#?}", report.lines);
}

/// PROBE BRANCH ONLY, never to merge: the review on Chia mainnet
/// (`SSF_REH_REVIEW=1`), by the word of two agreeing full nodes. It only
/// reads. `SSF_REH_FACTS` names a JSON file the rehearsal's script writes:
/// `{"since": <height>, "writes": <bool>, "nodes": [{"name", "dir",
/// "node_id", "address", "addrs": ["ip:port", …]}, …]}`; each node's files
/// are read from its `dir`. With `writes` true the run must have left A's
/// listing, B's listing and a knock of B's, each read back by its node.
#[tokio::test]
async fn live_rehearsal_review() {
    use crate::chia_network::ChiaNet;
    if std::env::var("SSF_REH_REVIEW").ok().as_deref() != Some("1") {
        return;
    }
    let minutes: u64 = std::env::var("SSF_LIVE_MINUTES").ok().and_then(|m| m.parse().ok()).unwrap_or(10);
    let facts_path = std::env::var("SSF_REH_FACTS").expect("SSF_REH_FACTS names the run's facts");
    let raw: serde_json::Value = serde_json::from_slice(&std::fs::read(&facts_path).expect("the facts file reads")).expect("the facts are JSON");
    let net = ChiaNet::Mainnet;
    let expect_writes = raw["writes"].as_bool().unwrap_or(false);
    let (mut never, mut nodes) = (Vec::new(), Vec::new());
    for node in raw["nodes"].as_array().expect("the facts name the nodes") {
        let name = node["name"].as_str().expect("a node's name").to_string();
        let dir = std::path::PathBuf::from(node["dir"].as_str().expect("a node's folder"));
        let node_id = node["node_id"].as_str().expect("a node's id").to_string();
        let money = node["address"].as_str().filter(|a| !a.is_empty()).map(|a| crate::chia_wallet::address_to_puzzle_hash(net, a).expect("a mainnet address"));
        let contact_key = std::fs::read(dir.join("contact.key")).ok().and_then(|bytes| <[u8; 32]>::try_from(bytes.as_slice()).ok());
        let state = dir.join("chia-mainnet");
        let listing = std::fs::read(state.join(NODE_MARK_FILE)).ok().map(|bytes| serde_json::from_slice::<NodePublishMark>(&bytes).expect("the listing's mark reads"));
        let knocks = std::fs::read(state.join(crate::chia_knock::KNOCKS_FILE)).ok().map(|bytes| serde_json::from_slice::<KnockBook>(&bytes).expect("the knock book reads").sent).unwrap_or_default();
        never.push((format!("{name}'s node id as text"), node_id.to_ascii_lowercase().into_bytes()));
        never.push((format!("{name}'s node id as text in capitals"), node_id.to_ascii_uppercase().into_bytes()));
        if let Ok(bytes) = hex::decode(&node_id) {
            never.push((format!("{name}'s node id as bytes"), bytes));
        }
        for addr in node["addrs"].as_array().into_iter().flatten().filter_map(|a| a.as_str()) {
            if let Ok(parsed) = addr.parse::<std::net::SocketAddr>() {
                never.push((format!("an address of {name}'s machine as text"), parsed.ip().to_string().into_bytes()));
                never.push((
                    format!("an address of {name}'s machine as bytes"),
                    match parsed.ip() {
                        std::net::IpAddr::V4(v4) => v4.octets().to_vec(),
                        std::net::IpAddr::V6(v6) => v6.octets().to_vec(),
                    },
                ));
            }
        }
        let own: Vec<&str> = node["addrs"].as_array().into_iter().flatten().filter_map(|a| a.as_str()).collect();
        println!("REVIEW {name}: its node knows {} address(es) of its own, {} of them public (what a listing of its would carry)", own.len(), own.iter().filter(|a| is_public(a)).count());
        println!(
            "REVIEW {name}: node {}, a wallet: {}, a contact key: {}, a listing in its files: {}, knocks sent in its files: {}",
            short(node_id.as_bytes().chunks(2).take(4).flat_map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap_or("00"), 16).ok()).collect::<Vec<u8>>()),
            money.is_some(),
            contact_key.is_some(),
            listing.is_some(),
            knocks.len()
        );
        nodes.push(NodeFacts { name, node_id, money, contact_key, listing, knocks });
    }
    let facts = Facts { net, nodes, since: raw["since"].as_u64().unwrap_or(0) as u32, never };
    println!("REVIEW {} strings no body may hold; claims at the dish from block {} on count as this run's time", facts.never.len(), facts.since);

    let store = std::env::temp_dir().join(format!("ssf-rehearsal-review-{}.json", rand::random::<u64>()));
    let lane = Arc::new(Lane::new(crate::chia_peer::Network::of(net), vec![], false, Some(store.clone())));
    let money = PeerLane::new(lane.clone(), Trust::Agreed);
    let (t0, deadline) = (Instant::now(), Duration::from_secs(60 * minutes));
    let report = loop {
        match review(&money, &facts).await {
            Ok(report) => break Some(report),
            Err(e) => println!("REVIEW {:4.0}s not yet: {e:#}", t0.elapsed().as_secs_f32()),
        }
        if t0.elapsed() >= deadline {
            break None;
        }
        tokio::time::sleep(Duration::from_secs(15)).await;
    };
    let _ = std::fs::remove_file(&store);
    let Some(report) = report else {
        panic!("REVIEW no whole answer from mainnet in {minutes} minutes");
    };
    for line in &report.lines {
        println!("REVIEW {line}");
    }
    let mut fails = report.fails.clone();
    let listed = |name: &str| facts.nodes.iter().any(|n| n.name == name && n.listing.as_ref().is_some_and(|mark| mark.confirmed && mark.confirmed_height > 0));
    if expect_writes {
        for name in ["A", "B"] {
            if !listed(name) {
                fails.push(format!("{name}'s files name no listing that it read back from the chain"));
            }
        }
        if !facts.nodes.iter().any(|n| n.name == "B" && n.knocks.iter().any(|knock| knock.confirmed_height > 0)) {
            fails.push("B's files name no knock that it read back from the chain".into());
        }
    } else if report.writes != 0 {
        fails.push("a node's files name a write, in an attempt that only reads".into());
    }
    if fails.is_empty() {
        println!(
            "REVIEW DONE: {} write(s) of this run held against rows 1, 2, 3, 5, 6, 7, 9 and the one-edition part of row 4; {} claim(s) at the dish since the run began are in no node's files",
            report.writes, report.strangers_since
        );
    } else {
        println!("REVIEW FAILED: {} finding(s): {}", fails.len(), fails.join(" | "));
        panic!("the review failed");
    }
}
