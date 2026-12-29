//! The transaction that makes a company's shares, written and read. Nothing
//! here asks the chain.
//!
//! Its form is fixed, and reading it is strict: whatever another tool founds
//! in another way is no company's shares here.
//!
//! - A coin of a plain wallet is spent. All that it makes is written out in
//!   what the wallet signed: the coin with the units, two marks, and what is
//!   left of it, back to the wallet itself.
//! - The coin with the units is spent in the same block, to the holders. What
//!   it does is written out in its own puzzle, so the coin's id vouches for it.
//!
//! What names a kind of units is the coin they were made by, and any coin that
//! this one made could make units of that kind, at any time later. So one that
//! it can't be told of ends it: 900 more shares could lie in there.

use std::collections::BTreeMap;

use anyhow::{anyhow, ensure, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chia_bls::SecretKey;
use chia_protocol::{Bytes, Bytes32, Coin, SpendBundle};
use chia_puzzle_types::cat::GenesisByCoinIdTailArgs;
use chia_puzzle_types::{DeriveSynthetic, Memos};
use chia_sdk_driver::{Cat, CatLayer, Layer, Puzzle, SpendContext, StandardLayer, BURN_PUZZLE_HASH};
use chia_sdk_types::{Condition, Conditions};
use clvm_traits::FromClvm;
use sha2::{Digest, Sha256};

use super::{Cost, Hand, SharesRequest, SHARES, UNITS};
use crate::chia_chain::PuzzleAndSolution;
use crate::chia_faucet::GIVE_FEE_PER_COIN;
use crate::chia_network::ChiaNet;
use crate::chia_offer::form::{ensure_pays, worked_through, written_out};
use crate::chia_publish::{our_puzzle_hash, sign_spends_of};

/// All units of a company.
pub(super) const ALL_UNITS: u64 = SHARES * UNITS;

/// The marks lie at the address that every Chia wallet knows as the one that
/// nobody has a key to. So they stay where they are for good, and a list of
/// all marks under one name has them in the order of their blocks: nobody can
/// get in front of one that is there.
pub(super) const MARKS_LIE_AT: Bytes32 = BURN_PUZZLE_HASH;
/// What the two marks hold, in mojos. One spend can't make the same coin
/// twice, so they differ, and by that they are told apart.
pub(super) const COMPANYS: u64 = 1;
pub(super) const CODES: u64 = 2;

/// 32 bytes as the company's book writes them: base64url, 43 characters.
/// (Every other spelling of the same bytes is refused by the decoder.)
pub(super) fn id_of(text: &str) -> Option<Bytes32> {
    let bytes: [u8; 32] = URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()?;
    Some(Bytes32::new(bytes))
}

/// What goods and coins are called in short (src/market.ts). No company can
/// have one of these.
const NO_COMPANYS: [&str; 8] = ["ANOR", "BEAM", "ICE", "INSUL", "PIPE", "PLATE", "TXCH", "XCH"];

/// Is it a short name for a company: three to five letters, A to Z, and not
/// what something else is called? (No digits: a 0 looks like an O.)
fn is_code(code: &str) -> bool {
    (3..=5).contains(&code.len()) && code.bytes().all(|c| c.is_ascii_uppercase()) && !NO_COMPANYS.contains(&code)
}

fn filed(net: ChiaNet, kind: &str, of: &[u8]) -> Bytes32 {
    let mut hash = Sha256::new();
    hash.update(format!("ssf-shares:v1\n{}\n{kind}\n", net.id()));
    hash.update(of);
    Bytes32::new(hash.finalize().into())
}

/// What the marks of a company are filed under…
pub(super) fn under_company(net: ChiaNet, company: Bytes32) -> Bytes32 {
    filed(net, "company", company.as_ref())
}

/// …and those of a short name.
pub(super) fn under_code(net: ChiaNet, code: &str) -> Bytes32 {
    filed(net, "code", code.as_bytes())
}

/// How somebody's shares are split into coins. An offer locks the coins that
/// it is made of, whole. So these are such that any number of the shares can
/// be put together from them: none is more than one larger than all smaller
/// ones together. No two are the same either, since one spend can't make the
/// same coin twice.
fn pieces(shares: u64) -> Vec<u64> {
    fn split(pieces: &mut Vec<u64>, left: u64) -> bool {
        let (last, all) = (pieces.last().copied().unwrap_or(0), pieces.iter().sum::<u64>());
        left == 0
            || (last + 1..=left.min(all + 1)).rev().any(|next| {
                pieces.push(next);
                let done = split(pieces, left - next);
                if !done {
                    pieces.pop();
                }
                done
            })
    }
    let mut pieces = Vec::new();
    if !split(&mut pieces, shares) {
        // It can't be done for 2, 4, 5, 8 and 9: the last one is too large.
        let (mut left, mut next) = (shares, 1);
        while left > 2 * next {
            pieces.push(next);
            (left, next) = (left - next, 2 * next);
        }
        pieces.push(left);
    }
    pieces
}

/// `code`, if it is a short name.
pub(super) fn code_of(code: &str) -> Result<&str> {
    ensure!(is_code(code), "a short name is three to five letters, A to Z, and none that goods or coins have");
    Ok(code)
}

/// A founding as the company's book has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Plan {
    /// What its marks are filed under ([`under_company`]).
    pub(super) company: Bytes32,
    pub(super) line: Bytes32,
    pub(super) code: String,
    /// The addresses, and how many units go to each.
    hands: Vec<(Bytes32, u64)>,
}

impl Plan {
    pub(super) fn of(net: ChiaNet, req: &SharesRequest) -> Result<Self> {
        let company = id_of(&req.company).ok_or_else(|| anyhow!("{:?} is no company", req.company))?;
        let line = id_of(&req.line).ok_or_else(|| anyhow!("{:?} is no line of a book", req.line))?;
        let code = code_of(&req.code)?.to_string();
        let mut hands: Vec<(Bytes32, u64)> = Vec::new();
        for Hand { to, shares } in &req.hands {
            let to = crate::chia_resolve::parse_hex32(to).ok_or_else(|| anyhow!("{to:?} is no address"))?;
            ensure!((1..=SHARES).contains(shares), "nobody gets less than a share, or more than all {SHARES}");
            ensure!(to != MARKS_LIE_AT, "nobody has the key to that address");
            ensure!(!hands.iter().any(|(other, _)| *other == to), "every address is named once");
            hands.push((to, shares * UNITS));
        }
        ensure!(hands.iter().map(|(_, units)| units).sum::<u64>() == ALL_UNITS, "all {SHARES} shares go to somebody, and no more than those");
        hands.sort_unstable();
        Ok(Self { company: under_company(net, company), line, code, hands })
    }

    /// Whether `founded` is just this.
    pub(super) fn is(&self, founded: &Founded) -> bool {
        (self.company, self.line, &self.code, &self.hands) == (founded.company, founded.line, &founded.code, &founded.hands)
    }

    fn coins(&self) -> impl Iterator<Item = (Bytes32, u64)> + '_ {
        self.hands.iter().flat_map(|(to, units)| pieces(units / UNITS).into_iter().map(|piece| (*to, piece * UNITS)))
    }

    /// What the network takes: by the length of the transaction, which grows
    /// with every coin that it hands out
    /// (`every_founding_pays_enough_and_is_not_too_long`).
    pub(super) fn fee(&self) -> u64 {
        4 * GIVE_FEE_PER_COIN + self.coins().count() as u64 * (GIVE_FEE_PER_COIN / 5)
    }

    pub(super) fn cost(&self) -> Cost {
        Cost { fee: self.fee(), total: ALL_UNITS + COMPANYS + CODES + self.fee() }
    }

    /// The whole transaction, out of `wallet`'s coin `from`, read back as
    /// every other node will read it, and worked through by Chia's own rules
    /// at the height `peak`. `last`: the block from which no more can hold it.
    pub(super) fn made(&self, net: ChiaNet, wallet: &SecretKey, from: Coin, peak: u32, last: u32) -> Result<SpendBundle> {
        let bundle = self.signed(net, wallet, from, last)?;
        let found = worked_through(net, &bundle, peak)?;
        ensure_pays(&found, self.fee(), 0)?;
        let spend = |coin: Coin| {
            let spend = bundle.coin_spends.iter().find(|spend| spend.coin == coin)?;
            Some(PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() })
        };
        let read = spend(from).and_then(|first| Making::read(net, from, &first)).and_then(|making| {
            let second = spend(making.made)?;
            making.finished(&second)
        });
        ensure!(bundle.coin_spends.len() == 2 && read.is_some_and(|read| self.is(&read)), "nobody would know these shares");
        Ok(bundle)
    }

    fn signed(&self, net: ChiaNet, wallet: &SecretKey, from: Coin, last: u32) -> Result<SpendBundle> {
        let rest = from.amount.checked_sub(self.cost().total).ok_or_else(|| anyhow!("the coin does not reach"))?;
        let mut ctx = SpendContext::new();
        let mut hand_out = Conditions::new();
        for (to, units) in self.coins() {
            // The hint lets the holder's wallet find them.
            let hint = ctx.hint(to)?;
            hand_out = hand_out.create_coin(to, units, hint);
        }
        let (made, units) = Cat::single_issuance(&mut ctx, from.coin_id(), None, ALL_UNITS, hand_out)?;
        let first = units.first().ok_or_else(|| anyhow!("nobody gets a share"))?;
        let company = ctx.memos(&[Bytes::from(self.company), Bytes::from(self.line)])?;
        let code = ctx.memos(&[Bytes::from(under_code(net, &self.code)), Bytes::new(self.code.as_bytes().to_vec())])?;
        let mut conditions = made
            .create_coin(MARKS_LIE_AT, COMPANYS, company)
            .create_coin(MARKS_LIE_AT, CODES, code)
            // Both spends are in one block, or neither is: whoever passes this
            // on can't leave the second one out.
            .assert_concurrent_spend(first.coin.parent_coin_info)
            .reserve_fee(self.fee())
            .assert_before_height_absolute(last);
        if rest > 0 {
            conditions = conditions.create_coin(our_puzzle_hash(wallet), rest, Memos::None);
        }
        StandardLayer::new(wallet.public_key().derive_synthetic()).spend(&mut ctx, from, conditions)?;
        sign_spends_of(net, &[wallet], ctx.take())
    }
}

/// The kind of units that only the spend of the coin `coin` can make.
pub(super) fn made_by(coin: Bytes32) -> Bytes32 {
    GenesisByCoinIdTailArgs::curry_tree_hash(coin).into()
}

/// The first half of a founding as it was read: the spend of the founder's
/// coin.
#[derive(Debug)]
pub(super) struct Making {
    /// What its marks are filed under.
    company: Bytes32,
    line: Bytes32,
    code: String,
    asset: Bytes32,
    /// The coin with all units. Its own spend is the second half.
    pub(super) made: Coin,
}

/// A founding as it was read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Founded {
    /// What its marks are filed under ([`under_company`]).
    company: Bytes32,
    line: Bytes32,
    pub(super) code: String,
    pub(super) asset: Bytes32,
    /// Who got how many units, by the address.
    hands: Vec<(Bytes32, u64)>,
}

impl Making {
    /// `spend` of `coin`, as the chain has it. None: it founds no company, or
    /// not in the one way that leaves nothing open.
    pub(super) fn read(net: ChiaNet, coin: Coin, spend: &PuzzleAndSolution) -> Option<Self> {
        let mut ctx = SpendContext::new();
        let (reveal, solution) = (ctx.alloc(&spend.puzzle_reveal).ok()?, ctx.alloc(&spend.solution).ok()?);
        let puzzle = Puzzle::parse(&ctx, reveal);
        if Bytes32::from(puzzle.curried_puzzle_hash()) != coin.puzzle_hash {
            return None;
        }
        // A plain wallet's coin. So the coins that it makes at its own address
        // are plain ones, too, and no units.
        StandardLayer::parse_puzzle(&ctx, puzzle).ok().flatten()?;
        let solution = StandardLayer::parse_solution(&ctx, solution).ok()?;
        let (mut company, mut code, mut made) = (None, None, None);
        for condition in written_out(&ctx, solution.delegated_puzzle).ok()? {
            let Condition::CreateCoin(out) = condition else { continue };
            if out.puzzle_hash == coin.puzzle_hash {
                continue;
            }
            if out.puzzle_hash != MARKS_LIE_AT {
                // (A second one of these would be units that nobody told of.)
                if made.replace(Coin::new(coin.coin_id(), out.puzzle_hash, out.amount)).is_some() {
                    return None;
                }
                continue;
            }
            let Memos::Some(memos) = out.memos else { return None };
            let [filed, says] = &Vec::<Bytes>::from_clvm(&*ctx, memos).ok()?[..] else { return None };
            let filed = Bytes32::try_from(filed.as_ref()).ok()?;
            match out.amount {
                COMPANYS => company = Some((filed, Bytes32::try_from(says.as_ref()).ok()?)),
                CODES => {
                    let says = std::str::from_utf8(says).ok()?;
                    if filed != under_code(net, says) {
                        return None;
                    }
                    code = Some(says.to_string());
                }
                _ => return None,
            }
        }
        let ((company, line), code) = (company?, code?);
        Some(Self { company, line, code, asset: made_by(coin.coin_id()), made: made? })
    }

    /// `spend` of the coin with all units, in the same block.
    pub(super) fn finished(self, spend: &PuzzleAndSolution) -> Option<Founded> {
        let mut ctx = SpendContext::new();
        let reveal = ctx.alloc(&spend.puzzle_reveal).ok()?;
        let puzzle = Puzzle::parse(&ctx, reveal);
        if Bytes32::from(puzzle.curried_puzzle_hash()) != self.made.puzzle_hash {
            return None;
        }
        let units = CatLayer::<Puzzle>::parse_puzzle(&ctx, puzzle).ok().flatten()?;
        if units.asset_id != self.asset {
            return None;
        }
        // It holds all units, and hands out all of them. Neither would be
        // enough: what comes out has to be what went in only over all coins
        // of units that are spent together, so what this one holds back could
        // come out of one of the others.
        if self.made.amount != ALL_UNITS {
            return None;
        }
        // (With a clause to take units back, another layer would lie in here,
        // and nothing would be written out.)
        let mut hands: BTreeMap<Bytes32, u64> = BTreeMap::new();
        let mut all: u64 = 0;
        for condition in written_out(&ctx, units.inner_puzzle.ptr()).ok()? {
            let Condition::CreateCoin(out) = condition else { continue };
            if out.amount % UNITS != 0 {
                return None;
            }
            all = all.checked_add(out.amount)?;
            *hands.entry(out.puzzle_hash).or_default() += out.amount;
        }
        let Self { company, line, code, asset, .. } = self;
        (all == ALL_UNITS).then(|| Founded { company, line, code, asset, hands: hands.into_iter().collect() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Any number of somebody's shares can be put together from their coins,
    /// by taking the largest that still fits, again and again (as the wallet
    /// does it, chia_offer/desk.rs), but for a few small numbers of them.
    #[test]
    fn any_number_of_shares_can_be_put_together() {
        for shares in 1..=SHARES {
            let coins = pieces(shares);
            assert_eq!(coins.iter().sum::<u64>(), shares);
            assert!(coins.windows(2).all(|two| two[0] < two[1]) && coins.len() <= 7, "{shares}: {coins:?}");
            let just = |some: &u64| coins.iter().rev().fold(*some, |left, coin| if *coin <= left { left - coin } else { left }) == 0;
            let missing = (1..=shares).filter(|some| !just(some)).count();
            assert_eq!(missing, [(2, 1), (4, 1), (5, 2), (8, 1), (9, 2)].iter().find(|(of, _)| *of == shares).map_or(0, |(_, n)| *n), "{shares}: {coins:?}");
        }
        assert_eq!(pieces(100), [1, 2, 4, 8, 16, 32, 37]);
    }

    #[test]
    fn a_short_name_is_three_to_five_letters() {
        for code in ["ACE", "ACME", "ZZZZZ", "ICES"] {
            assert!(is_code(code));
        }
        for code in ["", "AC", "ACMEEE", "acme", "AC3", "AC ", "ÄCM", "A\u{421}ME", "ICE", "TXCH"] {
            assert!(!is_code(code), "{code:?}");
        }
    }

    /// What a mark is filed under is another for every network, and for a
    /// company and a short name of the same letters.
    #[test]
    fn nothing_is_filed_under_the_same() {
        use crate::chia_network::ChiaNet::{Mainnet, Testnet11};
        let as_company = Bytes32::new(*b"ACMEACMEACMEACMEACMEACMEACMEACME");
        let all = [
            under_code(Testnet11, "ACME"),
            under_code(Mainnet, "ACME"),
            under_code(Testnet11, "ACMF"),
            under_company(Testnet11, as_company),
            under_company(Mainnet, as_company),
            under_code(Testnet11, "ACMEACMEACMEACMEACMEACMEACMEACME"),
        ];
        for (i, one) in all.iter().enumerate() {
            assert!(!all[..i].contains(one), "{i}");
        }
        // Written down, since all nodes have to agree on it for good.
        assert_eq!(hex::encode(under_code(Testnet11, "ACME")), hex::encode(Sha256::digest(b"ssf-shares:v1\ntestnet11\ncode\nACME")));
    }

    #[test]
    fn an_id_has_one_spelling() {
        let id = Bytes32::new([0xfb; 32]);
        let text = URL_SAFE_NO_PAD.encode(id);
        assert_eq!(id_of(&text), Some(id));
        for other in [format!("{text}="), text.replace('-', "+"), text[..42].to_string(), format!("{}t", &text[..42]), hex::encode(id)] {
            assert_eq!(id_of(&other), None, "{other}");
        }
    }
}
