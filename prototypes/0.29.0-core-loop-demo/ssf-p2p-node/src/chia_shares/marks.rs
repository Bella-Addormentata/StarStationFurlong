//! What a company leaves on the chain for whoever knows it: marks, tiny coins
//! that name a line of its book. One says by which line its shares are made
//! (`founding.rs`), others that its shareholders have decided something.
//!
//! A mark carries the signature of the player who wants it there, made with
//! the key that they write in the book with. So nobody can leave one in
//! somebody else's name, and whoever keeps the line to themselves shows that
//! there is one: a founder who makes a second set of shares in secret, or
//! decides something before they sell theirs.
//!
//! Which player that is it does not say, or the chain would show for good
//! whose the wallet is that left it. Whoever has the company's book knows
//! whom to ask for.

use anyhow::{anyhow, ensure, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chia_bls::SecretKey;
use chia_protocol::{Bytes, Bytes32, Coin, SpendBundle};
use chia_puzzle_types::{DeriveSynthetic, Memos};
use chia_sdk_driver::{Layer, Puzzle, SpendContext, StandardLayer, BURN_PUZZLE_HASH};
use chia_sdk_types::{Condition, Conditions};
use clvm_traits::FromClvm;
use sha2::{Digest, Sha256};

use super::{Cost, SharesRequest};
use crate::chia_chain::PuzzleAndSolution;
use crate::chia_faucet::GIVE_FEE_PER_COIN;
use crate::chia_network::ChiaNet;
use crate::chia_offer::form::{ensure_pays, worked_through, written_out};
use crate::chia_publish::{our_puzzle_hash, sign_spends_of};
use crate::house_bytes;

/// The marks lie at the address that every Chia wallet knows as the one that
/// nobody has a key to. So they stay where they are for good, and a list of
/// all marks under one name has them in the order of their blocks: nobody can
/// get in front of one that is there.
pub(super) const MARKS_LIE_AT: Bytes32 = BURN_PUZZLE_HASH;
/// What a mark holds, in mojos. One spend can't make the same coin twice, so
/// the two that it leaves differ. The first is filed under the company…
pub(super) const COMPANYS: u64 = 1;
/// …and the second under what else it is looked for by: the short name of the
/// shares, or the line itself.
pub(super) const OTHERS: u64 = 2;

/// 32 bytes as the company's book writes them: base64url, 43 characters.
/// (Every other spelling of the same bytes is refused by the decoder.)
pub(super) fn id_of(text: &str) -> Option<Bytes32> {
    let bytes: [u8; 32] = URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()?;
    Some(Bytes32::new(bytes))
}

/// [`id_of`] what a request names as its `what`.
pub(super) fn named(text: &str, what: &str) -> Result<Bytes32> {
    id_of(text).ok_or_else(|| anyhow!("{text:?} is no {what}"))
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

/// …those of a short name…
pub(super) fn under_code(net: ChiaNet, code: &str) -> Bytes32 {
    filed(net, "code", code.as_bytes())
}

/// …and those of a line of a book that something was decided by.
pub(super) fn under_line(net: ChiaNet, line: Bytes32) -> Bytes32 {
    filed(net, "line", line.as_ref())
}

/// A player's word that a line of a company's book is meant for the chain.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Word {
    pub(super) line: Bytes32,
    /// Their identity key.
    pub(super) by: Bytes32,
    sig: [u8; 64],
}

impl Word {
    /// The one in `req`, for its company.
    pub(super) fn of(net: ChiaNet, req: &SharesRequest) -> Result<Self> {
        let (line, by) = (named(&req.line, "line of a book")?, named(&req.by, "player")?);
        let sig = URL_SAFE_NO_PAD.decode(&req.sig).ok().and_then(|sig| sig.try_into().ok()).ok_or_else(|| anyhow!("the player has not signed it"))?;
        let word = Self { line, by, sig };
        ensure!(word.holds(net, &req.company), "the player has not signed it");
        Ok(word)
    }

    /// Did they sign it for this company?
    fn holds(&self, net: ChiaNet, company: &str) -> bool {
        let text = format!("ssf-company-mark:v1\n{}\n{company}\n{}", net.id(), URL_SAFE_NO_PAD.encode(self.line));
        house_bytes::verify(&URL_SAFE_NO_PAD.encode(self.by), text.as_bytes(), &URL_SAFE_NO_PAD.encode(self.sig))
    }

    /// What the company's mark says, filed there.
    pub(super) fn mark(&self, filed: Bytes32) -> Mark {
        Mark { filed, line: self.line, sig: self.sig }
    }
}

/// A company's mark as it was read. (Whether somebody signed it, only those
/// can tell who know the company.)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Mark {
    /// What it is filed under ([`under_company`]).
    pub(super) filed: Bytes32,
    pub(super) line: Bytes32,
    sig: [u8; 64],
}

impl Mark {
    fn of(memos: &[Bytes]) -> Option<Self> {
        let [filed, line, sig] = memos else { return None };
        let id = |bytes: &Bytes| Bytes32::try_from(bytes.as_ref()).ok();
        Some(Self { filed: id(filed)?, line: id(line)?, sig: sig.as_ref().try_into().ok()? })
    }

    pub(super) fn memos(&self, ctx: &mut SpendContext) -> Result<Memos> {
        Ok(ctx.memos(&[Bytes::from(self.filed), Bytes::from(self.line), Bytes::new(self.sig.to_vec())])?)
    }

    /// Did the player `by` sign it, for `company`?
    pub(super) fn is_by(&self, net: ChiaNet, company: &str, by: Bytes32) -> bool {
        let filed = id_of(company).is_some_and(|id| self.filed == under_company(net, id));
        filed && Word { line: self.line, by, sig: self.sig }.holds(net, company)
    }

    /// The mark in what a spend of `coin` does ([`plainly`]).
    pub(super) fn among(ctx: &SpendContext, does: &[Condition]) -> Option<Self> {
        does.iter().find_map(|condition| match condition {
            Condition::CreateCoin(out) if (out.puzzle_hash, out.amount) == (MARKS_LIE_AT, COMPANYS) => Self::of(&memos_of(ctx, out.memos)?),
            _ => None,
        })
    }

    /// The one that the spend `spend` of `coin` left.
    pub(super) fn read(coin: Coin, spend: &PuzzleAndSolution) -> Option<Self> {
        let mut ctx = SpendContext::new();
        let does = plainly(&mut ctx, coin, spend)?;
        Self::among(&ctx, &does)
    }
}

pub(super) fn memos_of(ctx: &SpendContext, memos: Memos) -> Option<Vec<Bytes>> {
    let Memos::Some(memos) = memos else { return None };
    Vec::<Bytes>::from_clvm(&**ctx, memos).ok()
}

/// What `spend` of `coin` does, if that is a plain wallet's coin and all of it
/// is written out in what the wallet signed. So the coins that it makes at its
/// own address are plain ones, too, and no units.
pub(super) fn plainly(ctx: &mut SpendContext, coin: Coin, spend: &PuzzleAndSolution) -> Option<Vec<Condition>> {
    let (reveal, solution) = (ctx.alloc(&spend.puzzle_reveal).ok()?, ctx.alloc(&spend.solution).ok()?);
    let puzzle = Puzzle::parse(ctx, reveal);
    if Bytes32::from(puzzle.curried_puzzle_hash()) != coin.puzzle_hash {
        return None;
    }
    StandardLayer::parse_puzzle(ctx, puzzle).ok().flatten()?;
    let solution = StandardLayer::parse_solution(ctx, solution).ok()?;
    written_out(ctx, solution.delegated_puzzle).ok()
}

/// What the network takes for marks alone (`marks_pay_enough`).
pub(super) const MARKS_FEE: u64 = 2 * GIVE_FEE_PER_COIN;

/// What it costs to say on the chain that something is decided.
pub(super) fn cost() -> Cost {
    Cost { fee: MARKS_FEE, total: MARKS_FEE + COMPANYS + OTHERS }
}

/// The transaction that says on the chain that `word`'s line of the book
/// `company` is decided, out of `wallet`'s coin `from`. `peak`: the chain's
/// height. `last`: the block from which no more can hold it.
pub(super) fn left(net: ChiaNet, wallet: &SecretKey, company: Bytes32, word: &Word, from: Coin, peak: u32, last: u32) -> Result<SpendBundle> {
    let Cost { fee, total } = cost();
    let rest = from.amount.checked_sub(total).ok_or_else(|| anyhow!("the coin does not reach"))?;
    let mut ctx = SpendContext::new();
    let mark = word.mark(under_company(net, company));
    let companys = mark.memos(&mut ctx)?;
    let lines = ctx.memos(&[Bytes::from(under_line(net, word.line)), Bytes::from(word.line)])?;
    let mut does = Conditions::new()
        .create_coin(MARKS_LIE_AT, COMPANYS, companys)
        .create_coin(MARKS_LIE_AT, OTHERS, lines)
        .reserve_fee(fee)
        .assert_before_height_absolute(last);
    if rest > 0 {
        does = does.create_coin(our_puzzle_hash(wallet), rest, Memos::None);
    }
    StandardLayer::new(wallet.public_key().derive_synthetic()).spend(&mut ctx, from, does)?;
    let bundle = sign_spends_of(net, &[wallet], ctx.take())?;
    let found = worked_through(net, &bundle, peak)?;
    ensure_pays(&found, fee, 0)?;
    let read = bundle.coin_spends.iter().find_map(|spend| {
        let spent = PuzzleAndSolution { puzzle_reveal: spend.puzzle_reveal.clone(), solution: spend.solution.clone() };
        Mark::read(spend.coin, &spent)
    });
    ensure!(read == Some(mark), "nobody would know this mark");
    Ok(bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a mark is filed under is another for every network, and for a
    /// company, a short name and a line of the same letters.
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
            under_line(Testnet11, as_company),
            under_line(Mainnet, as_company),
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
