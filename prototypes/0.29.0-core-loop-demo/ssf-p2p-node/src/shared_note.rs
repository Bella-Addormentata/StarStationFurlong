//! 🗒️ A note on the Mainline DHT that several computers write together.
//!
//! The DHT keeps small signed items (BEP 44). Where the key that signs one is
//! worked out from something several computers know (a room's key, the hour),
//! they all write the ONE item, and each write replaces it whole. This is how
//! they do so without dropping each other's part ([`leave`]). Two notes go
//! this way: the knock's IPv6 note (dht_knock.rs) and a room's list
//! (room_list.rs). What a note holds is sealed ([`seal`]): the DHT's nodes
//! keep an item they cannot read, under a key that says nothing.
#![cfg(feature = "chia-read")]

use std::time::Duration;

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use n0_mainline::errors::PutMutableError;
use n0_mainline::{Dht, MutableItem, SigningKey};

use crate::dht_note::read_versions;

/// How long after writing a note its writer reads it again, to see that one
/// who wrote at the same moment from an older read did not drop its part; if
/// one did, it writes it back at once.
#[cfg(not(test))]
const RECHECK: Duration = Duration::from_secs(10);
#[cfg(test)]
const RECHECK: Duration = Duration::from_millis(500);

/// The bytes [`seal`] adds to what it seals: the nonce and the tag.
pub(crate) const SEAL_LEN: usize = 24 + 16;

/// `plain` sealed with `key`: a fresh 24-byte nonce, then XChaCha20-Poly1305
/// with `aad` bound in, so a note opens as nothing else.
pub(crate) fn seal(key: &[u8; 32], aad: &[u8], plain: &[u8]) -> Vec<u8> {
    let mut nonce = [0u8; 24];
    rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut nonce);
    let sealed = XChaCha20Poly1305::new(key.into())
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: plain, aad })
        .expect("sealing a short note cannot fail");
    let mut out = Vec::with_capacity(24 + sealed.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    out
}

/// What [`seal`] sealed with `key` and `aad`, or `None` for anything else.
pub(crate) fn open(key: &[u8; 32], aad: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = sealed.split_at_checked(24)?;
    XChaCha20Poly1305::new(key.into()).decrypt(XNonce::from_slice(nonce), Payload { msg: sealed, aad }).ok()
}

/// One stored version of a note: its version number and its entries.
pub(crate) type Version<E> = (i64, Vec<E>);

/// What one kind of note holds, and what one computer leaves in it.
pub(crate) trait SharedNote {
    type Entry;
    /// The entries of a stored value, or `None` for one that is not this
    /// note's.
    fn open(&self, value: &[u8]) -> Option<Vec<Self::Entry>>;
    /// The value that stores `entries`.
    fn seal(&self, entries: &[Self::Entry]) -> Vec<u8>;
    /// The entries of `versions`, taken together, that stand at `now`.
    fn standing(&self, versions: &[Version<Self::Entry>], now: u64) -> Vec<Self::Entry>;
    /// What this computer writes where `versions` are there, or `None` where
    /// it leaves the note as it is; an error where what it has to write finds
    /// no place in it.
    fn merged(&self, versions: &[Version<Self::Entry>], now: u64) -> Result<Option<Vec<Self::Entry>>, String>;
    /// The unix second now, by the clock the note's readers go by.
    fn now(&self) -> u64 {
        crate::chia_resolve::unix_now()
    }
    /// `entries` go out now, as [`SharedNote::merged`] gave them.
    fn writes(&self, _entries: &[Self::Entry]) {}
    /// Is the note as this computer wants to leave it?
    fn settled(&self, versions: &[Version<Self::Entry>], now: u64) -> bool;
    /// Does what this computer leaves count where no read could tell whether
    /// it is there? It does where it is written again before long in any case.
    fn counts_unread(&self) -> bool {
        true
    }
}

/// What this computer writes after a read that found `versions`, or `None`
/// where the note is as it wants it. Where the read was not `complete`, what
/// it did not find may be in the rest.
pub(crate) fn to_write<N: SharedNote>(note: &N, versions: &[Version<N::Entry>], complete: bool, now: u64) -> Result<Option<Vec<N::Entry>>, String> {
    let entries = note.merged(versions, now)?;
    if entries.is_none() && !complete && !note.counts_unread() && !note.settled(versions, now) {
        return Err("the note could not be read to its end in time".to_string());
    }
    Ok(entries)
}

/// Leave this computer's part in the note that `signer` signs: read the note
/// (waiting `read_within` at most), keep what the others left that still
/// stands, write it back newer, and read it again [`RECHECK`] later. The
/// entries the note holds then, as far as this computer knows.
///
/// A note is one item that every writer writes whole, and a DHT node keeps
/// the last write it was handed. So:
/// - a read that did not get to its end and found nothing writes nothing: the
///   note may be there unread, and writing over it would drop the others'
///   entries.
/// - what is written is merged from every version the read saw, so two
///   versions that nodes hold side by side (two computers that wrote at once)
///   become one again; and the write names the newest version read (`cas`):
///   where another computer wrote in between, the DHT's nodes turn it down,
///   and this one reads again and writes once more.
/// - the read after the write must find the note settled
///   ([`SharedNote::settled`]). Otherwise the write was crossed, counts for
///   nothing, and is made again. Three crossed writes in a row are a failure.
///   Where no read could tell, it is up to the note
///   ([`SharedNote::counts_unread`]).
pub(crate) async fn leave<N: SharedNote>(dht: &Dht, signer: &SigningKey, note: &N, read_within: Duration) -> Result<Vec<N::Entry>, String> {
    let public = signer.verifying_key().to_bytes();
    // Our last write, until the read after it says it was crossed.
    let mut written: Option<Vec<N::Entry>> = None;
    for _ in 0..3 {
        let read = read_versions(dht, &public, read_within).await.ok_or("the DHT client stopped")?;
        let versions: Vec<Version<N::Entry>> =
            read.items.iter().filter_map(|item| note.open(item.value()).map(|entries| (item.seq(), entries))).collect();
        let now = note.now();
        if written.is_some() && note.settled(&versions, now) {
            return Ok(note.standing(&versions, now));
        }
        if read.items.is_empty() && !read.complete {
            // Of a write before it, it says nothing either way.
            if written.is_some() {
                break;
            }
            return Err(format!("the note could not be read within {} s", read_within.as_secs()));
        }
        written = None;
        let cas = read.items.iter().map(MutableItem::seq).max();
        let Some(entries) = to_write(note, &versions, read.complete, now)? else {
            return Ok(note.standing(&versions, now));
        };
        note.writes(&entries);
        let item = MutableItem::new(signer, &note.seal(&entries), note_seq(cas), None);
        match dht.put_mutable(item, cas).await {
            Ok(_) => {
                written = Some(entries);
                tokio::time::sleep(RECHECK).await;
            }
            Err(PutMutableError::Concurrency(_)) => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    match written {
        // The last write was not read back: nothing says it was crossed.
        Some(entries) if note.counts_unread() => Ok(entries),
        Some(_) => Err("the last write of the note could not be read back".to_string()),
        None => Err("other computers' writes crossed every write of the note".to_string()),
    }
}

/// The version number of a write after a read whose newest version was `cas`:
/// above it, and above the clock in microseconds with a random part below the
/// millisecond, so two computers that write at once (both after the same
/// read, or both after none) all but never pick one number. Where they do,
/// the read after the write sees two versions under it.
pub(crate) fn note_seq(cas: Option<i64>) -> i64 {
    let millis = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |since| since.as_millis() as i64);
    let clock = millis.saturating_mul(1000).saturating_add(rand::Rng::gen_range(&mut rand::thread_rng(), 0..1000));
    cas.map_or(0, |seq| seq.saturating_add(1)).max(clock)
}

/// The newest of `versions`, where it is one: two that share the highest
/// version number but differ are two computers' writes that crossed.
pub(crate) fn newest<E: PartialEq>(versions: &[Version<E>]) -> Option<&[E]> {
    let top = versions.iter().map(|(seq, _)| *seq).max()?;
    let mut newest = versions.iter().filter(|(seq, _)| *seq == top).map(|(_, entries)| entries.as_slice());
    let first = newest.next()?;
    newest.all(|other| other == first).then_some(first)
}
