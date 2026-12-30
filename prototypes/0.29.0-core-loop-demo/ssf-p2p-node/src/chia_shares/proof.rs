//! A player's word that they speak for a wallet, and the wallet's word for
//! it. What the wallet signs is a sentence that a person can read, hashed the
//! way that Chia wallets do it for text (CHIP-0002), so another wallet than
//! the game's can sign it too, and it can never be a spend.
//!
//! The company and the player are in the sentence: a signature for one says
//! nothing about another.

use chia_bls::{PublicKey, SecretKey, Signature};
use chia_protocol::Bytes32;
use chia_puzzle_types::standard::StandardArgs;
use chia_puzzle_types::DeriveSynthetic;
use clvm_utils::ToTreeHash;

use super::{Claim, Proof};
use crate::chia_network::ChiaNet;
use crate::chia_publish::our_puzzle_hash;

/// What Chia wallets put before a text that they sign.
const PREFIX: &str = "Chia Signed Message";

/// Can `who` name a player: letters, digits, - and _? (Nothing in a name may
/// read as more of the sentence.)
pub(super) fn is_name(who: &str) -> bool {
    (1..=64).contains(&who.len()) && who.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

/// `company` as its book writes it ([`super::founding::id_of`]), `who` as [`is_name`] lets it.
fn sentence(net: ChiaNet, company: &str, who: &str) -> Bytes32 {
    let text = format!("StarStation Furlong on {}: the shares of company {company} at this address are those of player {who}.", net.id());
    (PREFIX, text.as_str()).tree_hash().into()
}

/// `wallet`'s word that the player `who` speaks for the shares of `company`
/// in it.
pub(super) fn signed(net: ChiaNet, wallet: &SecretKey, company: &str, who: &str) -> Proof {
    let key = wallet.derive_synthetic();
    let sig = chia_bls::sign(&key, sentence(net, company, who));
    Proof { key: hex::encode(key.public_key().to_bytes()), sig: hex::encode(sig.to_bytes()), to: hex::encode(our_puzzle_hash(wallet)) }
}

/// The address that `claim` holds for, None if it is false.
pub(super) fn address_of(net: ChiaNet, company: &str, claim: &Claim) -> Option<Bytes32> {
    let key: [u8; 48] = hex::decode(&claim.key).ok()?.try_into().ok()?;
    let sig: [u8; 96] = hex::decode(&claim.sig).ok()?.try_into().ok()?;
    let (key, sig) = (PublicKey::from_bytes(&key).ok()?, Signature::from_bytes(&sig).ok()?);
    let holds = is_name(&claim.who) && chia_bls::verify(&sig, &key, sentence(net, company, &claim.who));
    holds.then(|| StandardArgs::curry_tree_hash(key).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const T11: ChiaNet = ChiaNet::Testnet11;

    fn wallet(seed: u8) -> SecretKey {
        SecretKey::from_seed(&[seed; 32])
    }

    fn id_text(id: [u8; 32]) -> String {
        base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, id)
    }

    #[test]
    fn a_wallet_speaks_for_one_player_and_one_company_alone() {
        let company = id_text([7; 32]);
        let other = id_text([8; 32]);
        let proof = signed(T11, &wallet(1), &company, "ann_1");
        assert_eq!(proof.to, hex::encode(our_puzzle_hash(&wallet(1))));
        let claim = |who: &str| Claim { who: who.into(), key: proof.key.clone(), sig: proof.sig.clone() };
        assert_eq!(address_of(T11, &company, &claim("ann_1")), Some(our_puzzle_hash(&wallet(1))));
        assert_eq!(address_of(T11, &company, &claim("ben_1")), None, "not for another player");
        assert_eq!(address_of(T11, &other, &claim("ann_1")), None, "nor in another company");
        assert_eq!(address_of(ChiaNet::Mainnet, &company, &claim("ann_1")), None, "nor on another network");
        // Another wallet's key under it, or another's signature.
        let theirs = signed(T11, &wallet(2), &company, "ann_1");
        assert_eq!(address_of(T11, &company, &Claim { key: theirs.key.clone(), ..claim("ann_1") }), None);
        assert_eq!(address_of(T11, &company, &Claim { sig: theirs.sig, ..claim("ann_1") }), None);
    }

    #[test]
    fn nonsense_proves_nothing() {
        let company = id_text([7; 32]);
        let proof = signed(T11, &wallet(1), &company, "ann");
        for (key, sig) in [("", ""), ("zz", &*proof.sig), (&*proof.key, "00"), (&proof.key[2..], &*proof.sig), (&*proof.key, &proof.sig[2..])] {
            assert_eq!(address_of(T11, &company, &Claim { who: "ann".into(), key: key.into(), sig: sig.into() }), None);
        }
        // The key that is none, whose signature everybody could make.
        let nobody = Claim {
            who: "ann".into(),
            key: hex::encode(PublicKey::default().to_bytes()),
            sig: hex::encode(Signature::default().to_bytes()),
        };
        assert_eq!(address_of(T11, &company, &nobody), None);
        // A name with more of a sentence in it.
        for who in ["", "ann.", "ann are those of player ben", &"a".repeat(65)] {
            assert!(!is_name(who), "{who:?}");
            let Proof { key, sig, .. } = signed(T11, &wallet(1), &company, who);
            assert_eq!(address_of(T11, &company, &Claim { who: who.into(), key, sig }), None, "{who:?}");
        }
        assert!(is_name("Ann_0-9"));
    }

    /// What another Chia wallet makes of the same sentence: the hash of the
    /// pair of the words before it and itself, by hand.
    #[test]
    fn the_sentence_is_hashed_as_chia_wallets_do_it() {
        use sha2::{Digest, Sha256};
        let atom = |bytes: &[u8]| Sha256::new().chain_update([1]).chain_update(bytes).finalize();
        let text = "StarStation Furlong on testnet11: the shares of company C at this address are those of player P.";
        let by_hand = Sha256::new().chain_update([2]).chain_update(atom(b"Chia Signed Message")).chain_update(atom(text.as_bytes())).finalize();
        assert_eq!(sentence(T11, "C", "P").to_bytes(), <[u8; 32]>::from(by_hand));
    }
}
