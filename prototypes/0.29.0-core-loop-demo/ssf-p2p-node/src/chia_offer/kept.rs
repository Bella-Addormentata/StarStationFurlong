//! The offers that this node made: their texts, and the coins that lie in
//! them. In a file beside the wallet's lease, so that a restart neither
//! forgets an offer that somebody may still take nor spends its coins.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use chia_protocol::Bytes32;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::parts_desk::Trail;
use super::splash::Ear;
use super::{OfferSeen, ENDED_SECS};
use crate::chia_publish::WalletLease;

/// The node's own offers, beside the wallet's lease.
pub const OFFERS_FILE: &str = "chia_offers.json";

/// How many of this node's offers may stand at a time.
pub(super) const MAX_STANDING: usize = 32;

/// How many are kept in all, those that ended among them. They stay for the
/// player to be told what became of them.
const MAX_KEPT: usize = 64;

/// How many offers this run remembers the last word on ([`Book::settle`]).
pub(super) const MAX_SETTLED: usize = 1_000;

/// How many coins this run remembers as no units ([`Book::no_units`]).
const MAX_FALSE_KNOWN: usize = 10_000;

/// The process's book, of the wallet whose lease is
/// `chia_publish::WALLET_LEASE`.
pub static BOOK: LazyLock<Book> = LazyLock::new(Book::default);

/// One offer of this node's.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub(super) struct Own {
    pub(super) text: String,
    /// The coins that lie in it, hex.
    pub(super) coins: Vec<String>,
    /// The end, unix seconds.
    pub(super) ends: u64,
    /// It can be taken in parts, and what is left of it may still lie in a
    /// coin that this text leads to: it is kept whatever comes.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) lot: bool,
}

impl Own {
    fn id(&self) -> String {
        hex::encode(Sha256::digest(self.text.trim().as_bytes()))
    }
}

#[derive(Serialize, Deserialize, Default)]
struct OffersFile {
    v: u32,
    offers: Vec<Own>,
}

#[derive(Default)]
pub struct Book {
    own: Mutex<Vec<Own>>,
    /// Where they are saved, once [`Book::restore`] has named the file.
    store: Mutex<Option<PathBuf>>,
    /// Why nothing may be saved there: the file holds offers that this run
    /// has not read, and saving would lose them.
    sealed: Mutex<Option<String>>,
    /// What became of offers, anybody's, once nothing more can: by their id.
    /// The chain is not asked about these again. This run's memory only.
    settled: Mutex<HashMap<String, OfferSeen>>,
    /// How far lots were followed, anybody's, down to where no block is ever
    /// taken back: by their id. This run's memory only.
    trails: Mutex<HashMap<String, Trail>>,
    /// Coins that lie where units would and are none, as the chain has shown.
    /// They never will be any. Anybody can send a wallet such coins, so each
    /// is asked about once. This run's memory only.
    no_units: Mutex<HashSet<Bytes32>>,
    /// Coins that were looked into for a lot that the book does not know, by
    /// the search that every run begins with…
    sought: Mutex<HashSet<Bytes32>>,
    /// …and the wallet's address, once that is done.
    searched: Mutex<Option<Bytes32>>,
    /// Anybody's offers that came from outside of the game (splash.rs). This
    /// run's memory only.
    pub(super) ear: Ear,
}

impl Book {
    /// Read the offers of an earlier run from `path`, keep their coins out of
    /// every other spend of `lease`, and save to that file from now on.
    ///
    /// A file that makes no sense is set aside under another name, and the
    /// node goes on without it. What is lost then is a promise, no money: a
    /// payment may take a coin that is on offer, and nobody can take that
    /// offer any more. (What is left of lots is found again on the chain, see
    /// parts_desk.rs.) One that is there and cannot be read, or not be set
    /// aside, stays as it is, and no offer is made in this run
    /// ([`Book::keep`]).
    pub fn restore(&self, path: &Path, lease: &WalletLease) {
        let mut sealed = None;
        let read = std::fs::read(path).map(|bytes| serde_json::from_slice::<OffersFile>(&bytes));
        match read {
            Ok(Ok(file)) if file.v == 1 => *self.own.lock().unwrap() = file.offers,
            Ok(other) => {
                let why = other.map_or_else(|e| e.to_string(), |file| format!("version {}", file.v));
                let aside = path.with_extension("json.unread");
                let moved = std::fs::rename(path, &aside).map_or_else(|e| format!("could not be set aside: {e}"), |()| format!("is now {}", aside.display()));
                eprintln!("⛓️🤝 offers: {} does not read ({why}) and {moved}. Offers made before may lose their coins to other payments", path.display());
                sealed = path.exists().then(|| format!("{OFFERS_FILE} does not read, and {moved}"));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                eprintln!("⛓️🤝 offers: cannot read {}: {e}. No offer is made until the node is started again", path.display());
                sealed = Some(format!("{OFFERS_FILE} cannot be read: {e}; start the game again"));
            }
        }
        *self.sealed.lock().unwrap() = sealed;
        *self.store.lock().unwrap() = Some(path.to_path_buf());
        self.lock_up(lease);
    }

    /// This node's own offers, the latest first.
    pub(super) fn own(&self) -> Vec<Own> {
        self.own.lock().unwrap().iter().rev().cloned().collect()
    }

    /// Keep `own`, and its coins out of every other spend of `lease`. `Err`:
    /// it could not be saved, and nothing is kept. The text must not leave
    /// then, since a restart would forget its coins.
    pub(super) fn keep(&self, lease: &WalletLease, own: Own, now: u64) -> std::io::Result<()> {
        let mut offers = self.own.lock().unwrap();
        let mut next = offers.clone();
        next.push(own);
        // Those that can still be taken all stay, and the latest of the rest.
        let spare = next.len().saturating_sub(MAX_KEPT);
        let mut gone = 0;
        next.retain(|kept| {
            let goes = gone < spare && !kept.lot && kept.ends.saturating_add(ENDED_SECS) <= now;
            gone += usize::from(goes);
            !goes
        });
        self.save(&next)?;
        *offers = next;
        drop(offers);
        self.lock_up(lease);
        Ok(())
    }

    fn save(&self, offers: &[Own]) -> std::io::Result<()> {
        if let Some(why) = self.sealed.lock().unwrap().clone() {
            return Err(std::io::Error::other(why));
        }
        let Some(path) = self.store.lock().unwrap().clone() else {
            return Ok(()); // in memory only, as in tests
        };
        let bytes = serde_json::to_vec(&OffersFile { v: 1, offers: offers.to_vec() }).map_err(std::io::Error::other)?;
        crate::private_file::write_private_replacing(&path, &bytes)
    }

    fn lock_up(&self, lease: &WalletLease) {
        let mut coins: HashMap<Bytes32, u64> = HashMap::new();
        for own in self.own.lock().unwrap().iter() {
            let until = own.ends.saturating_add(ENDED_SECS);
            for coin in own.coins.iter().filter_map(|id| crate::chia_resolve::parse_hex32(id)) {
                let at = coins.entry(coin).or_insert(until);
                *at = until.max(*at);
            }
        }
        lease.put_on_offer(coins);
    }

    /// `coin` was found to be no units.
    pub(super) fn found_no_units(&self, coin: Bytes32) {
        let mut known = self.no_units.lock().unwrap();
        if known.len() >= MAX_FALSE_KNOWN {
            known.clear();
        }
        known.insert(coin);
    }

    pub(super) fn is_no_units(&self, coin: &Bytes32) -> bool {
        self.no_units.lock().unwrap().contains(coin)
    }

    /// What became of the offer `id`, when that was settled in this run.
    pub(super) fn settled(&self, id: &str) -> Option<OfferSeen> {
        self.settled.lock().unwrap().get(id).cloned()
    }

    /// How far the lot `id` was followed before.
    pub(super) fn trail(&self, id: &str) -> Option<Trail> {
        self.trails.lock().unwrap().get(id).cloned()
    }

    pub(super) fn remember(&self, id: &str, trail: &Trail) {
        let mut trails = self.trails.lock().unwrap();
        if trails.len() >= MAX_SETTLED && !trails.contains_key(id) {
            trails.clear();
        }
        trails.insert(id.to_string(), trail.clone());
    }

    /// Whether the chain was searched in this run for lots of the wallet `us`
    /// that the book does not know…
    pub(super) fn is_searched(&self, us: Bytes32) -> bool {
        *self.searched.lock().unwrap() == Some(us)
    }

    pub(super) fn searched(&self, us: Bytes32) {
        *self.searched.lock().unwrap() = Some(us);
    }

    /// …or this coin was already…
    pub(super) fn is_sought(&self, coin: &Bytes32) -> bool {
        self.sought.lock().unwrap().contains(coin)
    }

    /// …and what that led to. (It is saved with the next offer that is made
    /// here. Until then a new run finds it again.)
    pub(super) fn found(&self, lot: Option<Own>, by: Bytes32) {
        // (Two that look at the same time find the same.)
        if let (true, Some(lot)) = (self.sought.lock().unwrap().insert(by), lot) {
            self.own.lock().unwrap().push(lot);
        }
    }

    /// Nothing is left of the lot `id` where only its text leads to. If it is
    /// this node's own, it makes room for others like any that has ended.
    pub(super) fn is_over(&self, id: &str) {
        let mut offers = self.own.lock().unwrap();
        let mut next = offers.clone();
        let Some(own) = next.iter_mut().find(|own| own.lot && own.id() == id) else {
            return;
        };
        own.lot = false;
        // (Not saved is no harm: it is found again after the next start.)
        if self.save(&next).is_ok() {
            *offers = next;
        }
    }

    /// Remember the last word on an offer.
    pub(super) fn settle(&self, seen: &OfferSeen) {
        let mut settled = self.settled.lock().unwrap();
        if settled.len() >= MAX_SETTLED {
            settled.clear();
        }
        settled.insert(seen.id.clone(), seen.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn own(n: u8, ends: u64) -> Own {
        Own { text: n.to_string(), coins: vec![hex::encode([n; 32])], ends, lot: false }
    }

    /// Kept for the player to look at, as many as there is room for. Those
    /// that can still be taken stay whatever comes.
    #[test]
    fn only_offers_that_are_over_make_room() {
        let (book, lease) = (Book::default(), WalletLease::new());
        let now = crate::chia_resolve::unix_now();
        // Every other one has ended: long ago, or a moment ago.
        for n in 0..90u8 {
            let ends = [now + 3600, now - 3600, now + 60, now - 60][usize::from(n % 4)];
            book.keep(&lease, own(n, ends), now).unwrap();
        }
        let kept: Vec<u8> = book.own().iter().rev().map(|o| o.text.parse().unwrap()).collect();
        assert_eq!(kept.iter().filter(|n| **n % 4 != 1).count(), 67, "all that may still be taken");
        assert!(kept.iter().all(|n| n % 4 != 1), "and no room for more");
        // Their coins are locked, until no clock lets a block take them.
        for n in 0..90u8 {
            assert_eq!(lease.is_on_offer(&Bytes32::new([n; 32])), n % 4 != 1, "{n}");
        }
    }

    /// A file that is there and cannot be read holds offers that somebody may
    /// still take. It is not written over.
    #[test]
    fn a_file_that_cannot_be_read_just_now_is_not_written_over() {
        let dir = std::env::temp_dir().join(format!("ssf-offers-sealed-{}", std::process::id()));
        // (A folder of that name: it is there, and no read of it works.)
        let path = dir.join(OFFERS_FILE);
        std::fs::create_dir_all(&path).unwrap();
        let (book, lease) = (Book::default(), WalletLease::new());
        book.restore(&path, &lease);
        let now = crate::chia_resolve::unix_now();
        let no = book.keep(&lease, own(1, now + 60), now).unwrap_err();
        assert!(no.to_string().contains("start the game again"), "{no}");
        assert!(book.own().is_empty() && !lease.is_on_offer(&Bytes32::new([1; 32])));
        // Read at the next start, all is as it was.
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, serde_json::to_vec(&OffersFile { v: 1, offers: vec![own(2, now + 60)] }).unwrap()).unwrap();
        book.restore(&path, &lease);
        book.keep(&lease, own(1, now + 60), now).unwrap();
        assert_eq!(book.own(), [own(1, now + 60), own(2, now + 60)]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Two looks at the same time find the same lot. It is in the book once.
    #[test]
    fn what_is_found_twice_is_kept_once() {
        let book = Book::default();
        for coin in [3, 3, 4] {
            book.found(Some(Own { lot: true, ..own(coin, 60) }), Bytes32::new([coin; 32]));
        }
        assert_eq!(book.own().into_iter().map(|own| own.text).collect::<Vec<_>>(), ["4", "3"]);
    }

    #[test]
    fn it_remembers_so_many_last_words_and_no_more() {
        let book = Book::default();
        let none = || super::super::Goods { asset: None, amount: 1 };
        for n in 0..2 * MAX_SETTLED {
            let terms = super::super::Terms { give: none(), want: none(), ends: Some(1), least: None };
            book.settle(&OfferSeen { id: n.to_string(), word: super::super::OfferWord::Paid, moving: false, got: false, height: Some(1), terms, left: None, apart: None, parts: None, text: None });
            assert!(book.settled(&n.to_string()).is_some());
            assert!(book.settled.lock().unwrap().len() <= MAX_SETTLED);
        }
    }

    #[test]
    fn a_file_of_another_kind_is_set_aside_and_not_written_over() {
        let dir = std::env::temp_dir().join(format!("ssf-offers-kept-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (path, aside) = (dir.join(OFFERS_FILE), dir.join("chia_offers.json.unread"));
        for text in [r#"{"v":2,"offers":[]}"#, "{"] {
            std::fs::write(&path, text).unwrap();
            let (book, lease) = (Book::default(), WalletLease::new());
            book.restore(&path, &lease);
            assert_eq!(std::fs::read_to_string(&aside).unwrap(), text);
            assert!(!path.exists() && book.own().is_empty());
            let now = crate::chia_resolve::unix_now();
            book.keep(&lease, own(1, now + 60), now).unwrap();
            let again = Book::default();
            again.restore(&path, &lease);
            assert_eq!(again.own(), [own(1, now + 60)], "and goes on in a new one");
            std::fs::remove_file(&path).unwrap();
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
