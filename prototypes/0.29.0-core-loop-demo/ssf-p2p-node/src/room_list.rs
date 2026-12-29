//! 🤝 A room's list: the computers that hold it and are online now, so that
//! no computer has to be its host.
//!
//! The owner's rule (2026-12-23): "we shouldn't have a "host" for the welcome
//! room ... every player that is online should act as a host for the rooms
//! they have visited." The second half has been so since #438: every computer
//! that loaded a room keeps it and serves it, and the room's doc names them
//! (src/roomHolders.ts). But a newcomer reads that only once they are in the
//! room. Until then they know the computers their pass names, and the pass to
//! the welcome room, which ships in the game, names none.
//!
//! So each room has a **list** on the BitTorrent Mainline DHT, where whoever
//! has the room's key finds it with no server and no coin:
//!
//! - It is one stored item (BEP 44) per room and hour. The key that signs it
//!   and the key that seals it are worked out from the room's key and id and
//!   the hour ([`lists_key`], [`list_signer`], [`list_seal`]), so every computer
//!   that holds the room writes the one item, each keeping what the others left
//!   (shared_note.rs).
//! - An **entry** is a computer's node id, until when it stands, and two
//!   flags: a page has the room open on it now, and it holds the room's state
//!   ([`Listed`]). [`LIST_MAX`] fit. The game keeps every room its player has
//!   a pass to open in the background (src/roomPasses.ts), so "open" is not
//!   "their player is standing in it": it says the computer is linked with the
//!   room's others and passes on what they do.
//! - **Every computer that is online lists itself** in each room it holds,
//!   whether its player is in the room or elsewhere, and again every
//!   [`RENEW`]; an entry stands [`STANDS`]. When the list is full, the entry
//!   that was written longest ago gives way once it has had its turn
//!   ([`joined`]).
//! - **A computer whose page has the room open and has no way in** reads the
//!   list and dials a few at random ([`Turn::pick`]): those with the room open
//!   first, at the next read the others that hold it, and so on in turns, and
//!   nobody again before everybody was dialed once. Each is dialed by its node
//!   id, with the DHT knock (dht_knock.rs), as any member of the room is. It
//!   goes on, with others, until it is linked and has a copy its page takes
//!   for the room ([`Copy::counts`]). Then it lists itself, and the next
//!   newcomer may pick it.
//! - **A computer whose clock is wrong** finds nobody that way: an entry says
//!   by a clock until when it stands, and the hour says where the list is. So
//!   one that waits for its room and has nobody left to dial takes the lists
//!   as they were when they were written last ([`as_written`]), and reads those
//!   of the hours around too, up to [`FURTHEST`] either way, a few at a time
//!   ([`further_hours`]). Where it finds others there it knocks on them by
//!   their clock ([`crate::dht_knock::KnockDht::note_ahead`]). And a list is
//!   written back with the entries that have ended still on it, where there is
//!   room ([`joined`]): they may have ended by the writer's clock alone.
//! - **A computer with the room open and few links** ([`crate::D_LOW`]) dials
//!   two listed ones it has no link with whenever it renews its entry, and of
//!   a group whose members have more about two do, one each ([`wanted`]). One
//!   that writes no entry reads the list as often for it ([`Turn::looks`]). So
//!   a room with no centre does not stay in two parts: the members of a group
//!   find each other by what they pass on, and one link to another group makes
//!   them one, of any size ([`crate::choose_neighbors`]).
//!
//! **The welcome room has a second way in**, for a page that the list leads
//! nowhere and that dials nobody there by itself, as a newcomer's: the beacons
//! on the Chia chain, by which computers say that they are a door into that
//! room. They are read where the list names nobody else, and after
//! [`BEACONS_AFTER`] where nobody on it let this computer in
//! ([`Turn::beacons_too`]). The pass that ships in the game names the room and no
//! computer, so a newcomer's page asks for no dial at whose end they would be
//! read ([`crate::beacon_fallback`]).
//!
//! **What is everybody's** has a list like a room: the lobby chat, and the board
//! of the market (`ChiaRoomCap::commons`). Its key ships in the game, so each
//! game has it, and a player who knows nobody finds the others by it. Nobody
//! owns it, and no record in it says who holds it: whoever has it open is in as
//! soon as they are linked with anybody, and is a way in for the next one. So a
//! computer that is alone there looks once more and then seldom, and the next
//! one that comes finds it on the list ([`Copy::commons`]). It reads the lists of
//! the hours around as well, whatever it has of the record: that may all be its
//! own player's, and says nothing about its clock.
//!
//! What a random pick does for the load: a simulation of 30 newcomers an hour
//! (45 minutes each, a third of the router pairs closed) has a typical
//! computer helping two or three of them an hour and the busiest ten, where
//! one named computer helped every one.
//!
//! Who can see what: whoever holds the room's key reads the list, so for a
//! private room its members, and for the welcome room and what is everybody's,
//! whose keys ship in the game, anyone. It says which computers are online now and hold the room, by
//! node id (a node publishes its addresses under it, unless `SSF_NO_DHT=1`).
//! The DHT's nodes see an item they cannot read, and the address that wrote
//! it. Entries are not signed one by one: whoever has the room's key can write
//! any node id into the list, take one off until its computer writes itself in
//! again, or fill the list with made-up ones. An entry is only a route, though:
//! iroh connects by key, so nobody can answer for another computer, and what a
//! room's state is worth is settled as for any member (roomHolders.ts). The
//! entry of a computer whose contact card is held here can draw more: where it
//! says that the computer has a room the player waits for, and nobody answers
//! there, this node asks the chain about it and may write it a knock, one a week
//! at most, which the lobby dish pays for (`rooms_to_knock_in` in main.rs).
//!
//! The one switch "List my computer in the rooms it holds" keeps a computer
//! off every list ([`ListSwitch`]); it still reads them, as those on them do.
//! Switched off, it leaves a **mark** in its entry's place ([`Listed::off`]).
//! The DHT's nodes can hold an older version of a list beside the newest, and a
//! list is read and written from all of them together: with nothing in its
//! place, the entry would come back out of an older one. The mark stands longer
//! than any entry before it, and does not name the computer ([`off_name`]).
//!
//! Off with the DHT (`SSF_NO_DHT=1`) and with the knock (`SSF_DHT_KNOCK=0`):
//! a computer that opens toward nobody is no way in for most. For a newcomer
//! nobody asks for the welcome room's beacons then.
#![cfg(feature = "chia-read")]

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use iroh::{Endpoint as IrohEndpoint, PublicKey};
use n0_mainline::{Dht, SigningKey};
use rand::seq::SliceRandom;
use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, Semaphore};
use tokio::task::JoinSet;

use crate::dht_knock::{bucket_of, BUCKET_OVERLAP_SECS, BUCKET_SECS};
use crate::dht_note::{read_versions, MAX_VALUE};
use crate::shared_note::{self, SharedNote, Version};
use crate::SharedHub;

/// Entries one list holds at most: what fits in one item.
pub(crate) const LIST_MAX: usize = 25;
/// How long an entry stands after it was written.
pub(crate) const STANDS: Duration = Duration::from_secs(20 * 60);
/// How often a computer writes its entry again, give or take a tenth, so that
/// computers that started together do not go on writing together. An entry
/// whose computer went away is therefore gone within [`STANDS`], and one
/// renewal that failed leaves no gap.
const RENEW: Duration = Duration::from_secs(10 * 60);
/// How long an entry on a full list has its place at least, before it gives
/// way to a computer that is not on it.
const TURN: Duration = Duration::from_secs(5 * 60);
/// How far ahead an entry or a mark may stand: as far as an entry can on the
/// last of the lists its computer is taken off ([`hours_to_leave`]). Only a
/// clock that is ahead writes one that stands longer than [`STANDS`]. What its
/// computer writes once the clock was put back has to stand longer still, to
/// count over that ([`RoomNote::merged`]).
const STANDS_MOST: Duration = Duration::from_secs(3 * BUCKET_SECS + STANDS.as_secs());

/// The layout: this byte, the count, then per entry the node id (32 bytes),
/// the unix second it stands until (4, big-endian) and the flags.
const LIST_VERSION: u8 = 1;
const ENTRY_LEN: usize = 32 + 4 + 1;
const FLAG_HERE: u8 = 1;
const FLAG_HOLDS: u8 = 2;
const FLAG_OFF: u8 = 4;
/// Bound into the seal, so a list opens as nothing else.
const LIST_AAD: &[u8] = b"StarStationFurlong DHT room list v1";
const _: () = assert!(shared_note::SEAL_LEN + 2 + LIST_MAX * ENTRY_LEN <= MAX_VALUE);

/// How often the loop looks at its rooms. Nothing is sent by a look that
/// finds nothing due.
const TICK: Duration = Duration::from_secs(5);
/// A read of the list is given this long; what came by then is used.
const READ_WAIT: Duration = Duration::from_secs(12);
/// A page with no way into its room has the list read this often at first,
const LOOK_SOON: Duration = Duration::from_secs(30);
/// for this long,
const LOOK_SOON_FOR: Duration = Duration::from_secs(5 * 60);
/// and then this often ([`Turn::look_again`]).
const LOOK_LATER: Duration = Duration::from_secs(60);
/// The hours around this one whose lists are read for a computer that finds
/// nobody by its own clock: a clock set to another time zone's time is up to 26
/// hours off, and one set to the day before or after 24.
const FURTHEST: u64 = 26;
/// So many of them at one look, beside those of [`hours_to_read`]: a home
/// router keeps a line open for every DHT node that is asked.
const FURTHER_AT_ONCE: usize = 8;
/// Two clocks this far apart at most are taken for the same one: what a list
/// says of its writers' clock is that rough ([`as_written`]).
const SAME_CLOCK: u64 = STANDS.as_secs();
/// Computers dialed from the first read, and from each one after it.
const PICKS_FIRST: usize = 3;
const PICKS_NEXT: usize = 2;
/// Dials toward listed computers that run at once for one room, at most.
const DIALS_AT_ONCE: usize = 8;
/// A computer that was dialed is not picked again for this long, a little
/// more than such a dial lasts where it ends without the chain,
const TRIED_FOR: Duration = Duration::from_secs(5 * 60);
/// and for this long it comes after those that were not dialed yet: more than
/// it takes to dial everybody on a full list where nobody answers.
const TRIED_KEPT: Duration = Duration::from_secs(60 * 60);
/// Listed computers a member with few links dials in each [`RENEW`].
const PICKS_BRIDGE: usize = 2;
/// Of a group whose members have links enough, about this many dial one listed
/// computer they have no link with in each [`RENEW`].
const PROBES: f64 = 2.0;
/// How long a page waits for its room before its computer lists itself as
/// waiting: most have the room by then, and are listed as holding it.
const WAITING_AFTER: Duration = Duration::from_secs(20);
/// And before the beacons of the welcome room are read for it, where the list
/// names others: a link to one of them stands by then as a rule.
const BEACONS_AFTER: Duration = Duration::from_secs(60);
/// The first entries after the node's start go out within this long, each at
/// a moment of its own.
const FIRST_WITHIN: Duration = Duration::from_secs(60);
/// How long after a write that failed the next is tried.
const RETRY: Duration = Duration::from_secs(60);
/// Rooms one computer lists itself in, at most: those with a page now, the
/// welcome room, then the ones visited last.
const MAX_ROOMS: usize = 32;
/// Lists written at once, at most.
const WRITES_AT_ONCE: usize = 4;
/// A holder's record in the room's doc counts this long after its last visit
/// (src/roomHolders.ts `MAX_AGE_MS`): past it a newcomer's game does not take
/// that computer's copy for the room, so it is no holder to list.
const FILED_FOR: Duration = Duration::from_secs(30 * 24 * 3600);
/// And this far ahead of the reader's clock at most (`MAX_FUTURE_SKEW_MS`).
const FILED_AHEAD: Duration = Duration::from_secs(10 * 60);
/// A game goes by this many of the records at most, the owner's first and
/// then the most recent (`MAX_HOLDERS`).
const FILED_MOST: usize = 64;

/// One computer on a room's list, or the mark of one that was taken off it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Listed {
    /// Its node id; in a mark, its [`off_name`].
    pub(crate) node: [u8; 32],
    /// The unix second it stands until, by the clock of who wrote it.
    pub(crate) until: u64,
    /// A page has the room open there now.
    pub(crate) here: bool,
    /// It holds the room's state. One that does not is waiting for it.
    pub(crate) holds: bool,
    /// This is a mark: the computer was taken off the list, and no entry it
    /// wrote before counts ([`standing`]).
    pub(crate) off: bool,
}

impl Listed {
    /// Does it stand at `now`? Not once its time is up, nor when it claims
    /// more than [`STANDS_MOST`].
    fn stands(&self, now: u64) -> bool {
        self.until > now && self.until <= now + STANDS_MOST.as_secs()
    }

    /// Has it had its place for [`TURN`] at `now`?
    fn had_its_turn(&self, now: u64) -> bool {
        self.until + TURN.as_secs() <= now + STANDS.as_secs()
    }
}

/// What all keys of the lists of the room `id` are worked out from. The room's
/// key alone would not do: up to v0.59.0 the page gave a pass that came without
/// one the key of another room (src/main.ts `resolveBridgeBootstrap`), and the
/// two rooms would share a list.
pub(crate) fn lists_key(id: &str, room_key: &[u8; 32]) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new_derive_key("StarStationFurlong 2026-12-23 DHT room lists v1");
    hasher.update(room_key);
    hasher.update(id.as_bytes());
    *hasher.finalize().as_bytes()
}

/// A key worked out from a room's [`lists_key`] and the hour, for one use.
fn derived(context: &str, lists_key: &[u8; 32], hour: u64) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new_derive_key(context);
    hasher.update(lists_key);
    hasher.update(&hour.to_le_bytes());
    *hasher.finalize().as_bytes()
}

/// The key that signs the list of the room of `lists_key` for the hour `hour`.
/// Its public half is where the list is found, and says nothing of the room
/// to someone without the room's key.
pub(crate) fn list_signer(lists_key: &[u8; 32], hour: u64) -> SigningKey {
    SigningKey::from_bytes(&derived("StarStationFurlong 2026-12-23 DHT room list signer v1", lists_key, hour))
}

/// What a mark has in the node id's place: someone who knows the id can tell
/// whose mark it is, and to anyone else it says nothing.
fn off_name(lists_key: &[u8; 32], node: &[u8; 32]) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new_derive_key("StarStationFurlong 2026-12-23 DHT room list off v1");
    hasher.update(lists_key);
    hasher.update(node);
    *hasher.finalize().as_bytes()
}

/// The key the same list is sealed with.
pub(crate) fn list_seal(lists_key: &[u8; 32], hour: u64) -> [u8; 32] {
    derived("StarStationFurlong 2026-12-23 DHT room list seal v1", lists_key, hour)
}

/// The hours in whose lists an entry written by a clock like this one may
/// stand at `now`: this one first, and the one before while an entry written
/// at its end does.
pub(crate) fn hours_standing(now: u64) -> Vec<u64> {
    let hour = bucket_of(now);
    let before = (now % BUCKET_SECS < STANDS.as_secs()).then(|| hour.checked_sub(1)).flatten();
    [Some(hour), before].into_iter().flatten().collect()
}

/// The hours whose lists are read at `now`: those of [`hours_standing`], and
/// the next one near its start, for the computers whose clocks run ahead of
/// this one.
pub(crate) fn hours_to_read(now: u64) -> Vec<u64> {
    let mut out = hours_standing(now);
    if now % BUCKET_SECS >= BUCKET_SECS - BUCKET_OVERLAP_SECS {
        out.push(bucket_of(now) + 1);
    }
    out
}

/// The hours around `now` whose lists are read beside those of
/// [`hours_to_read`], the nearest first, from the `from`th on:
/// [`FURTHER_AT_ONCE`] of them, and none past [`FURTHEST`].
fn further_hours(now: u64, from: usize) -> Vec<u64> {
    let near = hours_to_read(now);
    let either_way = (1..=FURTHEST).flat_map(|by| [Some(bucket_of(now) + by), bucket_of(now).checked_sub(by)]);
    either_way.skip(from).take(FURTHER_AT_ONCE).flatten().filter(|hour| !near.contains(hour)).collect()
}

/// The hours whose lists a computer is taken off at `now`: those of
/// [`hours_standing`], and the next two, where it may have written itself in
/// before its clock was put back. What it wrote into a later one the DHT has
/// dropped by about the time that list is read (after two hours, BEP 44).
fn hours_to_leave(now: u64) -> Vec<u64> {
    let mut out = hours_standing(now);
    out.extend([bucket_of(now) + 1, bucket_of(now) + 2]);
    out
}

/// `entries` as the item's value.
pub(crate) fn seal_list(key: &[u8; 32], entries: &[Listed]) -> Vec<u8> {
    let entries = &entries[..entries.len().min(LIST_MAX)];
    let mut plain = Vec::with_capacity(2 + entries.len() * ENTRY_LEN);
    plain.push(LIST_VERSION);
    plain.push(entries.len() as u8);
    for entry in entries {
        plain.extend_from_slice(&entry.node);
        plain.extend_from_slice(&u32::try_from(entry.until).unwrap_or(u32::MAX).to_be_bytes());
        plain.push(u8::from(entry.here) * FLAG_HERE | u8::from(entry.holds) * FLAG_HOLDS | u8::from(entry.off) * FLAG_OFF);
    }
    shared_note::seal(key, LIST_AAD, &plain)
}

/// The entries of a list sealed with `key`, or `None` for one this key does
/// not open or whose layout is not this version's to the byte.
pub(crate) fn open_list(key: &[u8; 32], value: &[u8]) -> Option<Vec<Listed>> {
    let plain = shared_note::open(key, LIST_AAD, value)?;
    let (&version, rest) = plain.split_first()?;
    let (&count, rest) = rest.split_first()?;
    if version != LIST_VERSION || count as usize > LIST_MAX || rest.len() != count as usize * ENTRY_LEN {
        return None;
    }
    Some(
        rest.chunks_exact(ENTRY_LEN)
            .map(|chunk| Listed {
                node: chunk[..32].try_into().expect("32 bytes"),
                until: u32::from_be_bytes(chunk[32..36].try_into().expect("4 bytes")).into(),
                here: chunk[36] & FLAG_HERE != 0,
                holds: chunk[36] & FLAG_HOLDS != 0,
                off: chunk[36] & FLAG_OFF != 0,
            })
            .collect(),
    )
}

/// What stands at `now` among all of `entries`, from every version of the
/// lists of the room of `lists_key` that was read: one for each computer, the
/// one that stands longest, which is the one it wrote last. Where that is the
/// mark that it was taken off, its earlier entries are gone with it, in
/// whatever older version they still are.
fn standing(lists_key: &[u8; 32], entries: impl IntoIterator<Item = Listed>, now: u64) -> Vec<Listed> {
    latest(lists_key, entries, now).into_iter().filter(|entry| entry.stands(now)).collect()
}

/// The same with those whose time is up at `now`, for a clock that may be
/// ahead of the ones they were written by.
fn latest(lists_key: &[u8; 32], entries: impl IntoIterator<Item = Listed>, now: u64) -> Vec<Listed> {
    let mut out: Vec<([u8; 32], Listed)> = Vec::new();
    for entry in entries.into_iter().filter(|entry| entry.until <= now + STANDS_MOST.as_secs()) {
        let whose = if entry.off { entry.node } else { off_name(lists_key, &entry.node) };
        match out.iter_mut().find(|(kept, _)| *kept == whose) {
            Some((_, kept)) if (kept.until, kept.off) < (entry.until, entry.off) => *kept = entry,
            Some(_) => {}
            None => out.push((whose, entry)),
        }
    }
    out.into_iter().map(|(_, entry)| entry).collect()
}

/// The last moment to which an entry of `node`, or the mark `node`, stands in
/// any of `versions`.
fn last_until(versions: &[Version<Listed>], node: &[u8; 32], now: u64) -> Option<u64> {
    let written = versions.iter().flat_map(|(_, entries)| entries).filter(|entry| entry.node == *node && entry.stands(now));
    written.map(|entry| entry.until).max()
}

/// The computers among `entries`, without the marks of those taken off.
fn computers(entries: Vec<Listed>) -> Vec<Listed> {
    entries.into_iter().filter(|entry| !entry.off).collect()
}

/// The list with `mine` on it, where `others` are the other computers on it,
/// and the marks of those taken off; `None` where the list is full and it is
/// nobody's turn to go.
///
/// Who gives way on a full list: first whoever's time is up, at once. They stay
/// while there is room, since it may be this clock that is ahead: a list that
/// kept only what stands by such a clock would lose everybody else, and a
/// reader passes over what has ended by its own. Then a computer that is only
/// waiting for the room, to one that holds it, at once; otherwise the one whose entry was
/// written longest ago, once it has had its place for [`TURN`], and a holder
/// never to one that is waiting. So in a room with more computers online than
/// the list has places they take turns, and the list is written at most
/// [`LIST_MAX`] times in [`TURN`] however many there are. A mark gets a place
/// at once and keeps it until its time is up. It gives way to nobody, not to
/// another mark either: its computer does not look at the list again.
///
/// The others' entries stay as they were written. One that was cut to what
/// this clock takes for [`STANDS`] would end too soon for everybody else where
/// this clock is behind, and could end before a mark that it counts over. So a
/// computer whose clock is ahead keeps its place on a full list for longer.
pub(crate) fn joined(mut others: Vec<Listed>, mine: Listed, now: u64) -> Option<Vec<Listed>> {
    // Those that go first at the end: the ones that have ended, the waiting
    // ones, then the oldest. The marks that stand go last.
    others.sort_by_key(|entry| (!entry.stands(now), !entry.off, !entry.holds, std::cmp::Reverse(entry.until)));
    // Two versions taken together can hold more than one list does.
    if others.get(LIST_MAX - 1).is_some_and(|entry| entry.off && entry.stands(now)) {
        return None;
    }
    others.truncate(LIST_MAX);
    if others.len() == LIST_MAX {
        let last = others.last().expect("a full list");
        let gives_way = match (mine.holds, last.holds) {
            _ if mine.off || !last.stands(now) => true,
            (true, false) => true,
            (false, true) => false,
            _ => last.had_its_turn(now),
        };
        if !gives_way {
            return None;
        }
        others.pop();
    }
    others.push(mine);
    Some(others)
}

/// A room's list as this computer leaves it: with its entry, or with a mark
/// in the entry's place when its player switched it off.
struct RoomNote<'a> {
    lists_key: [u8; 32],
    /// What this hour's list is sealed with.
    seal: [u8; 32],
    me: [u8; 32],
    /// The entry to write; `None` takes this computer off.
    entry: Option<Listed>,
    switch: &'a ListSwitch,
}

/// What this computer wrote into one list since the node's start. Whatever it
/// writes there ends later than what it wrote before ([`RoomNote::merged`]), so
/// that says which came first, whatever was done to the clock.
#[derive(Clone, Copy)]
struct Wrote {
    /// Until when the last of it stands, an entry or a mark.
    until: u64,
    /// Where that is a mark: until when the first one does that it left there
    /// after its last entry.
    left: Option<u64>,
}

impl RoomNote<'_> {
    /// The entry to write, by the switch as it is now: a list is read for a
    /// while before it is written, and it may be written more than once.
    fn mine(&self) -> Option<Listed> {
        self.entry.filter(|_| self.switch.on())
    }

    fn wrote(&self) -> Option<Wrote> {
        self.switch.wrote.lock().unwrap().get(&self.seal).copied()
    }
}

impl SharedNote for RoomNote<'_> {
    type Entry = Listed;

    fn open(&self, value: &[u8]) -> Option<Vec<Listed>> {
        open_list(&self.seal, value)
    }

    fn seal(&self, entries: &[Listed]) -> Vec<u8> {
        seal_list(&self.seal, entries)
    }

    fn standing(&self, versions: &[Version<Listed>], now: u64) -> Vec<Listed> {
        standing(&self.lists_key, versions.iter().flat_map(|(_, entries)| entries.iter().copied()), now)
    }

    /// Switched off, a computer leaves the list as it is where no version
    /// has an entry of its, or the newest has its mark already. Where others'
    /// marks have every place, it goes on trying until one of them ends, or
    /// the last entry of its own does.
    fn merged(&self, versions: &[Version<Listed>], now: u64) -> Result<Option<Vec<Listed>>, String> {
        let mark = off_name(&self.lists_key, &self.me);
        let listed = last_until(versions, &self.me, now);
        let mine = match self.mine() {
            Some(mine) => mine,
            None if self.settled(versions, now) || listed.is_none() => return Ok(None),
            None => Listed { node: mark, until: now + STANDS.as_secs(), here: false, holds: false, off: true },
        };
        // It counts over what this computer wrote before, read or not, also
        // where its clock was put back since, as far as it stands itself with
        // that.
        let wrote = self.wrote().map(|wrote| wrote.until);
        let before = listed.max(last_until(versions, &mark, now)).max(wrote).map_or(0, |until| until + 1);
        let until = mine.until.max(before.min(now + STANDS_MOST.as_secs()));
        let others = latest(&self.lists_key, versions.iter().flat_map(|(_, entries)| entries.iter().copied()), now);
        let others = others.into_iter().filter(|entry| entry.node != self.me && entry.node != mark);
        let list = joined(others.collect(), Listed { until, ..mine }, now);
        if mine.off && list.is_none() {
            return Err("it is full of the marks of computers that were taken off".to_string());
        }
        Ok(list)
    }

    fn writes(&self, entries: &[Listed]) {
        let mark = off_name(&self.lists_key, &self.me);
        let Some(mine) = entries.iter().find(|entry| entry.node == self.me || entry.node == mark) else { return };
        let mut wrote = self.switch.wrote.lock().unwrap();
        let left = wrote.get(&self.seal).and_then(|before| before.left).unwrap_or(mine.until);
        // Those of hours that are long over are forgotten.
        wrote.retain(|_, before| before.until + STANDS_MOST.as_secs() > mine.until);
        wrote.insert(self.seal, Wrote { until: mine.until, left: mine.off.then_some(left) });
    }

    /// One newest version, with this computer's entry in it as written now, or
    /// its mark; and in no version a mark or an entry of its that counts over
    /// that ([`standing`]). An entry that ends sooner is an old one, read back
    /// because the write landed nowhere. A mark has to be one that this
    /// computer left after its last entry there ([`Wrote::left`]): after an
    /// older one it was on the list again, and may be in a version that was not
    /// read.
    fn settled(&self, versions: &[Version<Listed>], now: u64) -> bool {
        let mark = off_name(&self.lists_key, &self.me);
        shared_note::newest(versions).is_some_and(|newest| {
            let found = |node: [u8; 32]| newest.iter().find(|entry| entry.node == node);
            match (self.mine(), found(self.me), found(mark)) {
                (Some(mine), Some(found), None) => {
                    (found.here, found.holds) == (mine.here, mine.holds)
                        && found.until >= mine.until
                        && last_until(versions, &mark, now).is_none_or(|until| until < found.until)
                }
                (None, None, Some(found)) => {
                    self.wrote().and_then(|wrote| wrote.left).is_some_and(|left| found.until >= left)
                        && last_until(versions, &self.me, now).is_none_or(|until| until <= found.until)
                }
                _ => false,
            }
        })
    }

    /// An entry is written again at its renewal. A mark is written once: this
    /// computer goes on until it has read it back, or has read that it has no
    /// entry on the list.
    fn counts_unread(&self) -> bool {
        self.mine().is_some()
    }
}

/// The lists of a room that a look found, that of the latest hour first: the
/// hour of each, and what is on it in all its versions. A list with nothing on
/// it is none.
type Lists = Vec<(u64, Vec<Listed>)>;

/// The lists of the room of `lists_key` for `hours`, as far as the DHT
/// answered in time.
async fn read_lists(dht: &Dht, lists_key: &[u8; 32], mut hours: Vec<u64>) -> Lists {
    hours.sort_unstable_by_key(|hour| std::cmp::Reverse(*hour));
    hours.dedup();
    let reads = hours.into_iter().map(|hour| async move {
        let public = list_signer(lists_key, hour).verifying_key().to_bytes();
        let key = list_seal(lists_key, hour);
        let read = read_versions(dht, &public, READ_WAIT).await;
        let entries: Vec<Listed> =
            read.into_iter().flat_map(|read| read.items).filter_map(|item| open_list(&key, item.value())).flatten().collect();
        (hour, entries)
    });
    n0_future::join_all(reads).await.into_iter().filter(|(_, entries)| !entries.is_empty()).collect()
}

/// A look at the lists of the room of `lists_key` at `now`: those of
/// [`hours_to_read`], by this clock and by that of the others, where this one is
/// known to be `ahead` of it, and the [`further_hours`] from the `further`th on,
/// where there is one.
///
/// Of a list among those further ones, the lists of the hours after it are
/// read too, until there is none: the DHT keeps a list for two hours after its
/// last write, and the computers that are online now are on the latest.
async fn look(dht: &Dht, lists_key: &[u8; 32], now: u64, ahead: i64, further: Option<usize>) -> Lists {
    let mut hours = hours_to_read(now);
    hours.extend(hours_to_read(now.saturating_add_signed(ahead.saturating_neg())));
    hours.extend(further.into_iter().flat_map(|from| further_hours(now, from)));
    let mut lists = read_lists(dht, lists_key, hours.clone()).await;
    while let Some((latest, _)) = lists.first().filter(|_| further.is_some()) {
        let after: Vec<u64> = [latest + 1, latest + 2].into_iter().filter(|hour| !hours.contains(hour)).collect();
        hours.extend(&after);
        let mut later = read_lists(dht, lists_key, after).await;
        if later.is_empty() {
            break;
        }
        later.append(&mut lists);
        lists = later;
    }
    lists
}

/// The other computers than `me` on the list of the hour `hour`, `entries` in all its
/// versions, as they stood just after its last write, and by how much this
/// clock, which says `now`, is ahead of the one it was written by if that write
/// was a moment ago. `None` with no other computer on it.
///
/// A computer that is online writes every [`RENEW`], so the last write is half
/// of that ago as a rule. Where they have all gone off meanwhile, the list says
/// that this clock is ahead when it is not.
fn as_written(lists_key: &[u8; 32], hour: u64, entries: &[Listed], me: &[u8; 32], now: u64) -> Option<(Vec<Listed>, i64)> {
    // Nobody writes into the list of an hour that is over by their clock.
    let end = (hour + 1) * BUCKET_SECS - 1;
    let others = || computers(latest(lists_key, entries.iter().copied(), end)).into_iter().filter(|entry| entry.node != *me);
    let last = others().map(|entry| entry.until.saturating_sub(STANDS.as_secs())).max()?.min(end);
    let theirs = last + RENEW.as_secs() / 2;
    Some((others().filter(|entry| entry.stands(theirs)).collect(), now as i64 - theirs as i64))
}

/// The computers that stand at `now` on any of `lists`, the room's lists of
/// several hours, each with the entries of all its versions.
///
/// A mark speaks for its own list alone. One that covers an entry from a clock
/// that was ahead can stand on the next hour's list for a while after its
/// computer was switched on again, and is on this hour's.
fn on_any(lists_key: &[u8; 32], lists: Vec<Vec<Listed>>, now: u64) -> Vec<Listed> {
    let each = lists.into_iter().flat_map(|list| computers(standing(lists_key, list, now)));
    standing(lists_key, each, now)
}

/// Write `entry` into the list of the room of `lists_key` for the hour of
/// `now`, unless the switch is off by then; or, with none, take this computer
/// off every list of the room it may stand on. The computers that stand on
/// that hour's list since.
async fn write_list(
    dht: &Dht,
    switch: &ListSwitch,
    lists_key: &[u8; 32],
    me: [u8; 32],
    entry: Option<Listed>,
    now: u64,
) -> Result<Vec<Listed>, String> {
    let leave = |hour| async move {
        let note = RoomNote { lists_key: *lists_key, seal: list_seal(lists_key, hour), me, entry, switch };
        shared_note::leave(dht, &list_signer(lists_key, hour), &note, READ_WAIT).await.map(computers)
    };
    let hours = if entry.is_some() { vec![bucket_of(now)] } else { hours_to_leave(now) };
    let mut left = n0_future::join_all(hours.into_iter().map(leave)).await.into_iter().collect::<Result<Vec<_>, _>>()?;
    Ok(left.swap_remove(0))
}

/// Whom a computer looks for on a room's list.
#[derive(Clone, Copy, Debug)]
enum Whom {
    /// A newcomer: those that hold the room and have it open, then the others
    /// that hold it, then those that are waiting for it.
    OpenFirst,
    /// The same newcomer at every other read, so that a room with many open
    /// games it cannot reach does not keep it from the others: those that
    /// hold the room without having it open, then the rest.
    OthersFirst,
    /// A member that wants another link: those that have the room open alone.
    OpenOnly,
}

impl Whom {
    /// The place of `entry` in that order, the lowest first; `None` for one
    /// that is not looked for.
    fn place(self, entry: &Listed) -> Option<u8> {
        match (self, entry.holds, entry.here) {
            (Whom::OpenOnly, _, false) => None,
            (Whom::OpenFirst | Whom::OpenOnly, true, true) | (Whom::OthersFirst, true, false) => Some(0),
            (_, true, _) => Some(1),
            (_, false, _) => Some(2),
        }
    }
}

/// Up to `want` of the computers `found` on a list to dial, none that `skip`
/// names: those that were not `dialed` yet before the others, of which the
/// one dialed longest ago comes first; among them in the order of `whom`, and
/// at random among equals.
fn picks(
    found: &[Listed],
    want: usize,
    whom: Whom,
    skip: impl Fn(&PublicKey) -> bool,
    dialed: impl Fn(&PublicKey) -> Option<Instant>,
    rng: &mut impl Rng,
) -> Vec<PublicKey> {
    let mut able: Vec<((Option<Instant>, u8), PublicKey)> = found
        .iter()
        .filter_map(|entry| Some((whom.place(entry)?, PublicKey::from_bytes(&entry.node).ok()?)))
        .filter(|(_, node)| !skip(node))
        .map(|(place, node)| ((dialed(&node), place), node))
        .collect();
    able.shuffle(rng);
    able.sort_by_key(|(order, _)| *order);
    able.into_iter().take(want).map(|(_, node)| node).collect()
}

/// What a room's doc says of this computer's copy.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Copy {
    /// The room's own state is in it: an owner and a name on record
    /// (src/roomHolders.ts `roomStateIn`).
    state: bool,
    /// When the record that names this computer as a holder was filed, unix
    /// seconds (`coHostNodes`, the same file); `None` without one that counts.
    filed_at: Option<u64>,
    /// A record that counts names a computer this one is linked with.
    from_holder: bool,
    /// And one names another computer than this one, linked or not: where its
    /// player is in the room, the page has somebody to dial by that.
    names_others: bool,
    /// It is no room but what is everybody's (`ChiaRoomCap::commons`), and
    /// there is nothing more to it than what anybody ever wrote there: this copy
    /// does, whatever is in it. Its doc has no `state`, and isn't looked into.
    commons: bool,
}

impl Copy {
    /// Any copy of what is everybody's.
    fn of_commons() -> Self {
        Self { commons: true, ..Self::default() }
    }

    /// Does this computer hold the room, as a newcomer's game counts it?
    fn holds(&self) -> bool {
        self.commons || (self.state && self.filed_at.is_some())
    }

    /// Does the page here take this copy for the room, once it is linked? It
    /// does when it has it from a computer whose record counts
    /// (src/roomHolders.ts `holderNodeOk`), and then files a record of its
    /// own. A copy that came only from a computer whose player was last in the
    /// room over a month ago lets the player in, but the page goes on waiting
    /// for one that counts, and so this computer goes on looking for it.
    fn counts(&self) -> bool {
        self.commons || (self.state && (self.filed_at.is_some() || self.from_holder))
    }
}

/// Is the computer whose node id is `me` on the record of the room `doc` as one
/// that holds it ([`Copy::holds`])?
pub(crate) fn holds(doc: &yrs::Doc, me: &str) -> bool {
    copy_of(doc, me, &[], crate::chia_resolve::unix_now()).holds()
}

/// Read [`Copy`] of `doc` at the unix second `now`, for the computer whose
/// node id is `me` and which is linked with `links`.
///
/// The records that count are those a game goes by (src/roomHolders.ts
/// `candidates`): the fresh ones, the owner's first and then the most recent,
/// [`FILED_MOST`] at most. The signature on a record is left to the page:
/// whoever can put a false record into the doc can as well file a true one of
/// a computer of theirs.
fn copy_of(doc: &yrs::Doc, me: &str, links: &[String], now: u64) -> Copy {
    use yrs::{Any, Map, Out, ReadTxn, Transact};
    let txn = doc.transact();
    let mut copy = Copy { state: crate::the_room_is_in(&txn), ..Copy::default() };
    let Some(filed) = txn.get_map("coHostNodes") else { return copy };
    let owner = crate::board_bundles::owner_pub(&txn);
    let mut records = Vec::new();
    for (key, record) in filed.iter(&txn) {
        let Out::Any(Any::Map(record)) = record else { continue };
        let Some(Any::String(node)) = record.get("node") else { continue };
        let at_ms = match record.get("at") {
            Some(Any::Number(at)) if *at > 0.0 => *at as u64,
            Some(Any::BigInt(at)) if *at > 0 => *at as u64,
            _ => continue,
        };
        let at = at_ms / 1000;
        if at <= now + FILED_AHEAD.as_secs() && now < at + FILED_FOR.as_secs() {
            // In the order a game ranks them.
            records.push((owner.as_deref() != Some(key), std::cmp::Reverse(at_ms), key, node.clone()));
        }
    }
    records.sort();
    for (_, std::cmp::Reverse(at_ms), _, node) in records.into_iter().take(FILED_MOST) {
        if *node == *me {
            copy.filed_at = copy.filed_at.max(Some(at_ms / 1000));
        } else {
            copy.names_others = true;
        }
        copy.from_holder |= links.iter().any(|link| *node == **link);
    }
    copy
}

// ── The switch ───────────────────────────────────────────────────────────────

/// The player's one switch "List my computer in the rooms it holds", as the
/// page last told it (src/roomHolders.ts `LIST_COMPUTER_KEY`), kept beside the
/// rooms so that it holds from the node's next start on. The file is there
/// while the switch is on.
pub(crate) const SWITCH_FILE: &str = "room_list.json";

#[derive(Serialize, Deserialize)]
struct SwitchFile {
    on: bool,
}

/// The highest number among the caps one page has handed over: one for each
/// page that is connected. Caps ride streams of their own, so one that left
/// earlier can land later, and the page numbers them as they leave
/// (src/network/roomCap.ts `nextCapSeq`). It does so by the computer's clock,
/// which may be put back before the next page is opened: the numbers of two
/// pages say nothing about which of them spoke last.
#[derive(Default)]
pub(crate) struct PageCaps(AtomicU64);

/// The switch as the node knows it. The page has it and says it with every
/// room's cap (chia_rooms.rs). Until a page has said so once, and with a file
/// that cannot be read, it is off: a player who switched it off on a page
/// this node has not heard from is not listed meanwhile.
pub struct ListSwitch {
    path: PathBuf,
    state: Mutex<Switched>,
    /// 🧪 This node plays a player for a test (`SSF_UNLISTED`, main.rs
    /// `unlisted`): it is on no room's list, whatever a page says.
    held_off: bool,
    /// What this computer wrote into each list by it, under the key that seals
    /// that list.
    wrote: Mutex<HashMap<[u8; 32], Wrote>>,
}

struct Switched {
    on: bool,
    /// What the file says, as far as that is known.
    kept: Option<bool>,
}

impl ListSwitch {
    /// The switch kept at `path`.
    pub(crate) fn read(path: PathBuf) -> Self {
        let kept = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<SwitchFile>(&bytes).map(|file| file.on).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(e) => Err(e.to_string()),
        };
        if let Err(e) = &kept {
            eprintln!("🤝 Room list: {} cannot be read ({e}); this computer is not listed until a page says so again", path.display());
        }
        let kept = kept.ok();
        Self { path, state: Mutex::new(Switched { on: kept == Some(true), kept }), held_off: false, wrote: Mutex::default() }
    }

    /// 🧪 The same switch, held off for as long as the node runs where
    /// `unlisted`. The game's own page says off to such a node (main.ts
    /// `listsMyComputer`), so the file says off too, until a page says on to
    /// a node that was started without it.
    pub(crate) fn held_off(self, unlisted: bool) -> Self {
        if unlisted {
            println!("🧪 Room list: this node is a test's (SSF_UNLISTED=1): it is on no room's list, and its page files no record for it among a room's holders");
        }
        Self { held_off: unlisted, ..self }
    }

    /// Is this computer listed in the rooms it holds?
    pub(crate) fn on(&self) -> bool {
        !self.held_off && self.state.lock().unwrap().on
    }

    /// `page` said the switch is `on`, with its cap number `seq`. A cap that
    /// left before one this page was heard with changes nothing.
    ///
    /// A node that starts before its page goes by the file, so what could not
    /// be kept is tried again with the next cap, also where that says the
    /// same. An off takes the file away: a full disk does not keep it from
    /// that.
    pub(crate) fn heard(&self, page: &PageCaps, on: bool, seq: u64) {
        let mut state = self.state.lock().unwrap();
        if seq < page.0.fetch_max(seq, Ordering::Relaxed) {
            return;
        }
        if state.on != on && !self.held_off {
            println!("🤝 Room list: this computer is {}", if on { "listed in the rooms it holds" } else { "not listed in the rooms it holds" });
        }
        state.on = on;
        if state.kept == Some(on) {
            return;
        }
        let kept = if on {
            crate::private_file::write_private(&self.path, &serde_json::to_vec(&SwitchFile { on }).expect("a switch"))
        } else {
            crate::private_file::remove_private(&self.path)
        };
        state.kept = kept.is_ok().then_some(on);
        if let Err(e) = kept {
            eprintln!("🤝 Room list: the switch could not be kept ({e}); it is tried again when a page next says it");
        }
    }
}

// ── The loop ─────────────────────────────────────────────────────────────────

/// Wakes the loop early: a page handed over a room's key, or the switch.
static NUDGE: LazyLock<Notify> = LazyLock::new(Notify::new);

pub(crate) fn nudge() {
    NUDGE.notify_one();
}

/// A dial toward a computer from the list.
#[derive(Clone, Copy)]
struct Dialed {
    at: Instant,
    /// By how much this clock was known to be ahead then: the dial knocks by
    /// this clock and by that one.
    ahead: i64,
}

/// What the loop remembers of one room between its looks.
struct Turn {
    /// When this computer's entry is written next.
    next_write: Instant,
    /// The entry last written, as its two flags; `None` before the first and
    /// once it was taken off.
    written: Option<(bool, bool)>,
    /// Whether it had a place on the list then: a full one has none until it
    /// is this computer's turn.
    on_it: bool,
    /// Until then an entry of this computer may stand on a list of the room:
    /// one written since the node's start, or before it, and not taken off
    /// since. It stands longer than [`STANDS`] where it had to count over one
    /// from before this computer's clock was put back.
    may_stand_until: Instant,
    /// A write is under way.
    writing: bool,
    /// The last write failed, and the next one waits until then.
    rests_until: Option<Instant>,
    /// Since when a page has had the room open with no way in, and whether one
    /// that has it open had its way in at the last look.
    seeking: Option<Instant>,
    way_in: bool,
    next_look: Instant,
    /// A read is under way.
    looking: bool,
    /// How often it dialed some from the list since its page began to wait.
    batches: usize,
    /// The computers dialed from the list, and the last dial of each. One it
    /// was linked with since is dropped: it can be reached, and is worth
    /// another dial before the rest.
    tried: HashMap<PublicKey, Dialed>,
    /// The last look found nobody to dial that was not dialed just now.
    nobody: bool,
    /// The look under way reads [`further_hours`] too, from which one on the
    /// next that does goes on, and when it may.
    looking_further: bool,
    further: usize,
    next_further: Instant,
    /// The room's copy here, and whether it was linked with any other
    /// computer, at the last look.
    copy: Copy,
    linked: bool,
}

impl Turn {
    fn new(now: Instant) -> Self {
        Self {
            next_write: now + FIRST_WITHIN.mul_f64(rand::thread_rng().gen()),
            written: None,
            on_it: false,
            may_stand_until: now + STANDS_MOST,
            writing: false,
            rests_until: None,
            seeking: None,
            way_in: false,
            next_look: now,
            looking: false,
            batches: 0,
            tried: HashMap::new(),
            nobody: false,
            looking_further: false,
            further: 0,
            next_further: now,
            copy: Copy::default(),
            linked: false,
        }
    }

    /// The entry to write now, as its two flags, if one is due: `here` and
    /// `holds` are what there is to say. A page that is waiting for the room
    /// is listed after [`WAITING_AFTER`]. An entry is written again when it
    /// is time, and at once when a newcomer would pick it sooner than the
    /// one that stands.
    fn due(&self, here: bool, holds: bool, now: Instant) -> Option<(bool, bool)> {
        let waiting = self.seeking.is_some_and(|since| now >= since + WAITING_AFTER);
        if !self.may_write(now) || !(holds || waiting) {
            return None;
        }
        let better = match self.written {
            None => here,
            Some((was_here, held)) => (here && !was_here) || (holds && !held),
        };
        (better || now >= self.next_write).then_some((here, holds))
    }

    /// Is the list to be read at `now`, for a room a page has open (`here`)?
    /// For a page that waits for the room, whenever the next look is due. For
    /// one that has it, so that its group of the room finds another
    /// ([`wanted`]): a computer that is `listed` and holds the room reads the
    /// list anyway, whenever it renews its entry, and one that writes none, as
    /// with the switch off, looks as often.
    fn looks(&self, here: bool, listed: bool, now: Instant) -> bool {
        let renews = listed && self.copy.holds();
        here && (self.seeking.is_some() || !renews) && !self.looking && now >= self.next_look
    }

    /// From which of the [`further_hours`] on the look at `now` reads them, if
    /// it does: for a page that has nothing of its room yet, once a look found
    /// it nobody left to dial.
    fn looks_further(&self, now: Instant) -> Option<usize> {
        (self.seeking.is_some() && !self.copy.state && self.nobody && now >= self.next_further).then_some(self.further)
    }

    /// A look ended at `now`, and `found` tells whether it found somebody to
    /// dial. Once all the further hours were read they rest for [`RENEW`].
    fn note_look(&mut self, found: bool, now: Instant) {
        self.looking = false;
        self.nobody = !found;
        if std::mem::take(&mut self.looking_further) {
            self.further += FURTHER_AT_ONCE;
            if self.further >= 2 * FURTHEST as usize {
                (self.further, self.next_further) = (0, now + RENEW);
            }
        }
    }

    /// Was `node` dialed just now, with a knock that a computer sees whose
    /// clock this one is `ahead` of?
    fn just_dialed(&self, node: &PublicKey, ahead: i64, now: Instant) -> bool {
        let same = |by: i64| ahead.abs_diff(by) <= SAME_CLOCK;
        self.tried.get(node).is_some_and(|dialed| now < dialed.at + TRIED_FOR && (same(0) || same(dialed.ahead)))
    }

    /// Whom the `lists` name that a look at `unix_now` found. Where there is
    /// somebody among them to dial, also by how much this clock is ahead of
    /// the one they go by: 0 for those that stand by this one. The computer
    /// `me` is `linked` with these in the room already.
    ///
    /// Those that stand by this clock come first. Where a page has nothing of
    /// its room yet and they were all dialed just now, or there are none, this
    /// clock may be wrong: then it is those of the latest list with somebody on
    /// it that was not, as the list was written last ([`as_written`]).
    ///
    /// What is everybody's is often open to one player alone, some time after
    /// the last ones left. So those on such a list there are dialed, and
    /// nothing is said of this clock, which counts for all rooms.
    fn heed(
        &self,
        lists: &Lists,
        lists_key: &[u8; 32],
        me: PublicKey,
        linked: &[PublicKey],
        unix_now: u64,
        now: Instant,
    ) -> (Vec<Listed>, Option<i64>) {
        let near = hours_to_read(unix_now);
        let by_ours = lists.iter().filter(|(hour, _)| near.contains(hour)).map(|(_, entries)| entries.clone()).collect();
        let by_ours = on_any(lists_key, by_ours, unix_now);
        let somebody = |found: &[Listed], ahead: i64| {
            let nodes = found.iter().filter_map(|entry| PublicKey::from_bytes(&entry.node).ok());
            nodes.into_iter().any(|node| node != me && !linked.contains(&node) && !self.just_dialed(&node, ahead, now))
        };
        if somebody(&by_ours, 0) {
            return (by_ours, Some(0));
        }
        let written = |(hour, entries): &(u64, Vec<Listed>)| {
            let (found, ahead) = as_written(lists_key, *hour, entries, me.as_bytes(), unix_now)?;
            Some((found, if self.copy.commons { 0 } else { ahead }))
        };
        let waits = self.seeking.is_some() && !self.copy.state;
        match lists.iter().filter(|_| waits).filter_map(written).find(|(found, ahead)| somebody(found, *ahead)) {
            Some((found, ahead)) => (found, Some(ahead)),
            None => (by_ours, None),
        }
    }

    /// 🛰️ Are the beacons to be asked for too, after a read of the list at `now`?
    /// They are read for the welcome room alone, and only now and then
    /// ([`crate::beacon_fallback`]). Here they are asked for by a page that waits
    /// for the room and dials nobody there by itself: at once where no `others`
    /// stand on the list, and else after [`BEACONS_AFTER`].
    ///
    /// Not for a page that does: where its copy of the room names another
    /// computer of the last month, it dials that one while its player is in the
    /// room, and such a dial ends at the beacons by itself. While its player is
    /// elsewhere, the game only keeps the room open in the background, and
    /// nobody waits for it.
    ///
    /// But a page that was let in by a computer whose own record does not count
    /// still waits for the room ([`Copy::counts`]), and dials nobody whom its
    /// copy names. What tells it from the first is that this computer has no
    /// record of its own yet, though it is `listed`.
    fn beacons_too(&self, others: bool, listed: bool, now: Instant) -> bool {
        let dials = self.copy.state && self.copy.names_others && (self.copy.holds() || !listed);
        !dials && self.seeking.is_some_and(|since| !others || now >= since + BEACONS_AFTER)
    }

    /// How long after a read of the list at `now` it is read again: every
    /// [`RENEW`], and sooner for a page with still no way in; `others`:
    /// another computer stood on it.
    ///
    /// A computer that holds the room need not look for long. Alone on the
    /// list, it looks once more, for one that came at the same moment: whoever
    /// comes later finds it there. A game with passes to twenty rooms nobody
    /// is in would otherwise read twenty lists every half minute. One that is
    /// linked and has a copy, if not one that counts, looks as rarely after
    /// the first minutes: its player is in the room.
    fn look_again(&self, others: bool, now: Instant) -> Duration {
        let Some(since) = self.seeking else { return RENEW };
        let waited = now.saturating_duration_since(since);
        let holds = self.copy.holds();
        let soon_for = if holds && !others { LOOK_SOON } else { LOOK_SOON_FOR };
        if waited < soon_for {
            LOOK_SOON
        } else if holds || (self.linked && self.copy.state) {
            RENEW
        } else {
            LOOK_LATER
        }
    }

    /// A write ended at `now`: `wrote` is what it said of this computer
    /// (`None`: it took the entry off), `on_it` whether the entry stands on
    /// the list since, or `None` when the write failed.
    fn note_write(&mut self, wrote: Option<(bool, bool)>, on_it: Option<bool>, now: Instant) {
        self.writing = false;
        // An entry that failed may have been written all the same, and one
        // that found this hour's list full may have one before it on the last
        // hour's: they stand until they are taken off, or their time is up.
        match (wrote, on_it) {
            (Some(_), _) => self.may_stand_until = now + STANDS_MOST,
            (None, Some(_)) => self.may_stand_until = now,
            (None, None) => {}
        }
        let Some(on_it) = on_it else {
            self.rests_until = Some(now + RETRY);
            return;
        };
        self.rests_until = None;
        // Taken off, it is written again as soon as the switch is on.
        self.next_write = if wrote.is_some() { now + RENEW.mul_f64(rand::thread_rng().gen_range(0.9..1.1)) } else { now };
        (self.written, self.on_it) = (wrote, on_it);
    }

    /// This computer's entry as it was last written, in words.
    fn says(&self) -> &'static str {
        match (self.written, self.on_it) {
            (None, _) => "this computer is off the list",
            (Some(_), false) => "the list is full; this computer waits for its turn",
            (Some((_, false)), true) => "this computer is on the list, waiting for the room",
            (Some((true, true)), true) => "this computer is on the list, with the room open",
            (Some((false, true)), true) => "this computer is on the list",
        }
    }

    /// May a write begin at `now`? One at a time, and not right after one
    /// that failed.
    fn may_write(&self, now: Instant) -> bool {
        !self.writing && self.rests_until.is_none_or(|until| now >= until)
    }

    /// Whom to dial at `now` of the computers `found` on the room's list, for
    /// the computer `me`, whose page has the room open, which is `linked`
    /// with these in it and is `dialing` those already. A dial now knocks by
    /// this clock and by one that it is `ahead` of. Noted as dialed.
    #[allow(clippy::too_many_arguments)]
    fn pick(
        &mut self,
        me: PublicKey,
        found: &[Listed],
        linked: &[PublicKey],
        dialing: &HashSet<PublicKey>,
        ahead: i64,
        now: Instant,
        rng: &mut impl Rng,
    ) -> Vec<PublicKey> {
        self.tried.retain(|node, dialed| now < dialed.at + TRIED_KEPT && !linked.contains(node));
        let whom = match self.seeking {
            None => Whom::OpenOnly,
            Some(_) if self.batches % 2 == 0 => Whom::OpenFirst,
            Some(_) => Whom::OthersFirst,
        };
        let running = self.tried.keys().filter(|node| dialing.contains(*node)).count();
        let want = wanted(self.seeking.is_some(), self.batches > 0, linked.len(), rng).min(DIALS_AT_ONCE.saturating_sub(running));
        let dialed = |node: &PublicKey| self.tried.get(node).map(|dialed| dialed.at);
        let skip = |node: &PublicKey| *node == me || linked.contains(node) || dialing.contains(node) || self.just_dialed(node, ahead, now);
        let picked = picks(found, want, whom, skip, dialed, rng);
        if self.seeking.is_some() && !picked.is_empty() {
            self.batches += 1;
        }
        self.tried.extend(picked.iter().map(|node| (*node, Dialed { at: now, ahead })));
        picked
    }
}

/// One room this computer has, as one pass of the loop finds it.
struct Held {
    id: String,
    key: [u8; 32],
    /// It is everybody's (`ChiaRoomCap::commons`).
    commons: bool,
    /// A page has it open.
    here: bool,
    links: Vec<PublicKey>,
    doc: yrs::Doc,
}

/// The rooms this computer serves and has the key of.
fn held_rooms(hub: &SharedHub) -> Vec<Held> {
    let caps = hub.chia_rooms.lock().unwrap();
    let keys: HashMap<String, ([u8; 32], bool)> = caps.iter().map(|(id, cap)| (id.clone(), (cap.room_key, cap.commons))).collect();
    drop(caps);
    let rooms = hub.rooms.lock().unwrap();
    rooms
        .iter()
        .filter(|(_, room)| room.served)
        .filter_map(|(id, room)| {
            let (key, commons) = *keys.get(id)?;
            Some(Held {
                id: id.clone(),
                key,
                commons,
                here: !room.local_connections.is_empty(),
                links: room.remote_peers.keys().copied().collect(),
                doc: room.doc.clone(),
            })
        })
        .collect()
}

/// What a task of the loop did for a room.
struct Done {
    room: String,
    did: Did,
}

enum Did {
    /// Read the room's lists, whose key this is.
    Looked { lists_key: [u8; 32], lists: Lists },
    /// Wrote this computer's entry, as its two flags; `None`: took it off. And
    /// the computers it found on the list: a write reads it too.
    Wrote(Option<(bool, bool)>, Result<Vec<Listed>, String>),
}

/// List this computer in the rooms it holds and find the way into those it
/// has a page in, for as long as the node runs.
pub(crate) async fn run(hub: SharedHub, endpoint: IrohEndpoint) {
    let Some(dht) = hub.own_dht.clone() else { return };
    // A list read before the DHT is joined names nobody.
    if dht.bootstrapped().await.is_err() {
        return;
    }
    println!(
        "🤝 Room list: a computer with no way into its room finds the others that hold it through the DHT; this one is {} in the rooms it holds",
        if hub.room_list.on() { "listed" } else { "not listed" }
    );
    let mut turns: HashMap<String, Turn> = HashMap::new();
    let mut tasks: JoinSet<Done> = JoinSet::new();
    let writes = Arc::new(Semaphore::new(WRITES_AT_ONCE));
    let mut ticks = tokio::time::interval(TICK);
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            _ = ticks.tick() => {}
            _ = NUDGE.notified() => {}
            Some(done) = tasks.join_next() => {
                match done {
                    Ok(done) => note_done(&hub, &endpoint, &mut turns, done),
                    Err(e) => {
                        eprintln!("🤝 Room list: a task failed ({e})");
                        // It does not say which room it was for.
                        turns.values_mut().for_each(|turn| (turn.writing, turn.looking, turn.looking_further) = (false, false, false));
                    }
                }
                continue;
            }
        }
        pass(&hub, &endpoint, &dht, &mut turns, &mut tasks, &writes).await;
    }
}

/// One pass over the rooms: begin the reads and writes that are due.
async fn pass(hub: &SharedHub, endpoint: &IrohEndpoint, dht: &Dht, turns: &mut HashMap<String, Turn>, tasks: &mut JoinSet<Done>, writes: &Arc<Semaphore>) {
    let me = endpoint.id();
    let on = hub.room_list.on();
    crate::rest_the_beacons(hub);
    let mut rooms = held_rooms(hub);
    turns.retain(|id, _| rooms.iter().any(|room| room.id == *id));
    // The hours around are read for one room at a time.
    let mut further_free = !turns.values().any(|turn| turn.looking_further);
    rooms.sort_by_key(|room| {
        let filed_at = turns.get(&room.id).and_then(|turn| turn.copy.filed_at);
        std::cmp::Reverse((room.here, crate::chia_rooms::is_bundled_room_key(&room.key), filed_at))
    });
    for (place, room) in rooms.into_iter().enumerate() {
        let now = Instant::now();
        let unix_now = crate::chia_resolve::unix_now();
        let turn = turns.entry(room.id.clone()).or_insert_with(|| Turn::new(now));
        // A room nobody has open is looked into only when its entry is due.
        let links = room.links;
        if room.commons {
            turn.copy = Copy::of_commons();
        } else if room.here || (on && now >= turn.next_write) {
            let (doc, me, links) = (room.doc, me.to_string(), links.iter().map(PublicKey::to_string).collect::<Vec<_>>());
            turn.copy = crate::off_runtime(move || copy_of(&doc, &me, &links, unix_now)).await.unwrap_or_default();
        }
        turn.linked = !links.is_empty();

        // The way in: a page has the room once it is linked and its copy
        // counts. It may have had that copy from before, and wait for the word
        // of a computer that dialed this one.
        let way_in = room.here && turn.linked && turn.copy.counts();
        if way_in && !turn.way_in {
            let (hub, room) = (hub.clone(), room.id.clone());
            tokio::spawn(async move { crate::report_unasked(&hub, &room, &links).await });
        }
        turn.way_in = way_in;
        if !room.here || way_in {
            turn.seeking = None;
        } else if turn.seeking.is_none() {
            turn.seeking = Some(now);
            turn.next_look = now;
            turn.batches = 0;
            turn.nobody = false;
        }
        let lists_key = lists_key(&room.id, &room.key);
        let listed = on && place < MAX_ROOMS;
        if turn.looks(room.here, listed, now) {
            turn.looking = true;
            let further = turn.looks_further(now).filter(|_| further_free);
            turn.looking_further = further.is_some();
            further_free &= further.is_none();
            let (dht, id, ahead) = (dht.clone(), room.id.clone(), clock_ahead(hub));
            tasks.spawn(async move {
                let lists = look(&dht, &lists_key, unix_now, ahead, further).await;
                Done { room: id, did: Did::Looked { lists_key, lists } }
            });
        }

        // This computer's entry; with the switch off, off every list it may
        // stand on, at once.
        let due = if listed { turn.due(room.here, turn.copy.holds(), now) } else { None };
        let leaves = !on && now < turn.may_stand_until && turn.may_write(now);
        if due.is_some() || leaves {
            turn.writing = true;
            let (hub, dht, writes) = (hub.clone(), dht.clone(), writes.clone());
            tasks.spawn(async move {
                let (wrote, found) = write_in_turn(&dht, &writes, &hub.room_list, &lists_key, *me.as_bytes(), due).await;
                Done { room: room.id, did: Did::Wrote(wrote, found) }
            });
        } else if on && !room.here && now >= turn.next_write && turn.may_write(now) {
            // Nothing to say of this room: it is looked into again later.
            turn.next_write = now + RENEW;
        }
    }
}

/// Write this computer's entry, as the two flags `due`, into the list of the
/// room of `lists_key`, or take it off where none is due, once it is this
/// write's turn: [`WRITES_AT_ONCE`] run at a time. What it set out to say of
/// this computer, and who stands on the list since.
///
/// A computer with many rooms waits a while for the last of them. Where the
/// switch went off meanwhile, an entry that was due is not written any more,
/// and the computer is taken off instead.
async fn write_in_turn(
    dht: &Dht,
    writes: &Semaphore,
    switch: &ListSwitch,
    lists_key: &[u8; 32],
    me: [u8; 32],
    due: Option<(bool, bool)>,
) -> (Option<(bool, bool)>, Result<Vec<Listed>, String>) {
    let _turn = writes.acquire().await;
    let says = due.filter(|_| switch.on());
    let now = crate::chia_resolve::unix_now();
    let entry = says.map(|(here, holds)| Listed { node: me, until: now + STANDS.as_secs(), here, holds, off: false });
    (says, write_list(dht, switch, lists_key, me, entry, now).await)
}

/// By how many seconds this computer's clock is ahead of the others', as far as
/// a room's list has said (dht_knock.rs, which knocks by it).
fn clock_ahead(hub: &SharedHub) -> i64 {
    hub.dht_knock.as_ref().map_or(0, crate::dht_knock::KnockDht::ahead)
}

/// The computers `room` has a link with here, or none where it is gone.
fn linked_in(hub: &SharedHub, room: &str) -> Vec<PublicKey> {
    hub.rooms.lock().unwrap().get(room).map_or_else(Vec::new, |room| room.remote_peers.keys().copied().collect())
}

/// A read or a write ended: note it for its room, then dial some of the
/// computers it found on the list.
fn note_done(hub: &SharedHub, endpoint: &IrohEndpoint, turns: &mut HashMap<String, Turn>, done: Done) {
    let Done { room, did } = done;
    let further_free = !turns.iter().any(|(id, turn)| *id != room && turn.looking_further);
    let Some(turn) = turns.get_mut(&room) else { return };
    let (me, now) = (*endpoint.id().as_bytes(), Instant::now());
    let found = match did {
        Did::Looked { lists_key, lists } => {
            let (found, ahead) = turn.heed(&lists, &lists_key, endpoint.id(), &linked_in(hub, &room), crate::chia_resolve::unix_now(), now);
            if let (Some(ahead), Some(knock)) = (ahead.filter(|ahead| *ahead != 0), hub.dht_knock.as_ref()) {
                if ahead.abs_diff(knock.ahead()) > SAME_CLOCK {
                    println!(
                        "🤝 Room list: room {room}: nobody is left to dial by this computer's clock; going by the list as it was last written, as if the clock were {}",
                        clock_words(ahead)
                    );
                }
                knock.note_ahead(ahead);
            }
            let others = found.iter().any(|entry| entry.node != me);
            if turn.beacons_too(others, hub.room_list.on(), now) {
                crate::beacon_fallback(hub, endpoint, &room);
            }
            turn.note_look(ahead.is_some(), now);
            // The hours around are read at once where they are next: all the
            // others may be on their lists.
            let further = further_free && turn.looks_further(now).is_some();
            turn.next_look = if further { now } else { now + turn.look_again(others, now) };
            Ok(found)
        }
        Did::Wrote(wrote, found) => {
            let (said, failed) = (turn.says(), turn.rests_until.is_some());
            turn.note_write(wrote, found.as_ref().ok().map(|found| found.iter().any(|entry| entry.node == me)), now);
            match &found {
                // Said when it changes, not at every renewal.
                Ok(found) if turn.says() != said => println!("🤝 Room list: room {room}: {} ({} on it)", turn.says(), found.len()),
                Err(e) if !failed => {
                    eprintln!("🤝 Room list: room {room}: the list was not written ({e}); it is tried again every {} s", RETRY.as_secs())
                }
                _ => {}
            }
            found
        }
    };
    dial_some(hub, endpoint, turn, &room, &found.unwrap_or_default());
}

/// What a node says of its clock where a room's list is by another one.
fn clock_words(ahead: i64) -> String {
    let minutes = ahead.unsigned_abs() / 60;
    format!("{} h {:02} min {}", minutes / 60, minutes % 60, if ahead > 0 { "ahead" } else { "behind" })
}

/// How many computers on a room's list to dial now, for a room with `links`
/// here.
///
/// One that is `seeking` its way in dials some after every read of the list,
/// more after the first (`again` is false) than after the next ones. One that
/// is in dials two at each read while its links are few. With links enough it
/// dials one by chance, [`PROBES`] of its group together, which it is linked
/// with: everyone in a group of five has links enough, and two such groups
/// would stay apart until somebody new came. How many are on the list says
/// little of the group: it has [`LIST_MAX`] places, and not everyone is listed.
fn wanted(seeking: bool, again: bool, links: usize, rng: &mut impl Rng) -> usize {
    match (seeking, again) {
        (true, false) => PICKS_FIRST,
        (true, true) => PICKS_NEXT,
        (false, _) if links < crate::D_LOW => PICKS_BRIDGE,
        (false, _) => usize::from(rng.gen_bool((PROBES / (links + 1) as f64).min(1.0))),
    }
}

/// Dial some of the computers `found` on the list of `room`, where it wants a
/// way in or another link. One that is linked already is not dialed: where a
/// page waits for the room it is asked for it ([`crate::report_unasked`]).
fn dial_some(hub: &SharedHub, endpoint: &IrohEndpoint, turn: &mut Turn, room: &str, found: &[Listed]) {
    let (linked, here): (Vec<PublicKey>, bool) = match hub.rooms.lock().unwrap().get(room) {
        Some(room) => (room.remote_peers.keys().copied().collect(), !room.local_connections.is_empty()),
        None => return,
    };
    if !here {
        return;
    }
    let has_it = |node: &PublicKey| found.iter().any(|entry| entry.holds && entry.node == *node.as_bytes());
    if turn.seeking.is_some() {
        let holders: Vec<PublicKey> = linked.iter().copied().filter(has_it).collect();
        let (hub, room) = (hub.clone(), room.to_string());
        tokio::spawn(async move { crate::report_unasked(&hub, &room, &holders).await });
    }
    let mut dialing = hub.dialing.lock().unwrap();
    let picked = turn.pick(endpoint.id(), found, &linked, &dialing, clock_ahead(hub), Instant::now(), &mut rand::thread_rng());
    if picked.is_empty() {
        return;
    }
    println!("🤝 Room list: room {room}: {} computer(s) on the list; dialing {}", found.len(), picked.len());
    for node in picked {
        dialing.insert(node);
        tokio::spawn(dial(hub.clone(), endpoint.clone(), room.to_string(), node, has_it(&node)));
    }
}

/// Dial `node` for `room`, by its id alone: its addresses come from the DHT,
/// and it is knocked on there. The caller made the claim (`hub.dialing`), and
/// says whether the computer has the room, by its entry on the list (`has_it`).
///
/// Where nothing answers the dial ends: the list has others, so nothing of
/// Chia is read or written for one of them. Save where the player waits, in two
/// cases (`rooms_to_knock_in` in main.rs): for this room, where the computer has
/// it and its card is held here, and for any room whose pass names the computer
/// by its card. The dial then goes on to the chain as one of the page's own.
///
/// The room's list introduced it, as the room's gossip does others, and the
/// link ranks with theirs. Where that makes it no neighbor of this computer
/// ([`crate::choose_neighbors`]), it is asked for the room's state all the same,
/// as any new link is ([`crate::MemberEntry::to_ask`]).
async fn dial(hub: SharedHub, endpoint: IrohEndpoint, room: String, node: PublicKey, has_it: bool) {
    let relays = hub.configured_relays.clone();
    crate::dial_peer_inner(hub.clone(), endpoint, room, node, node.to_string(), relays, Vec::new(), crate::TIER_INTRODUCED, None, Some(has_it)).await;
    crate::release_dial(&hub, node);
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;
    use rand::SeedableRng;

    const NOW: u64 = 1_800_000_000;
    const STAND: u64 = STANDS.as_secs();

    fn node(n: u16) -> [u8; 32] {
        let mut seed = [7u8; 32];
        seed[..2].copy_from_slice(&n.to_le_bytes());
        *SecretKey::from_bytes(&seed).public().as_bytes()
    }

    /// The entry of computer `n`, written `ago` seconds before [`NOW`].
    fn written(n: u16, ago: u64, here: bool, holds: bool) -> Listed {
        Listed { node: node(n), until: NOW + STAND - ago, here, holds, off: false }
    }

    fn holder(n: u16, ago: u64) -> Listed {
        written(n, ago, false, true)
    }

    /// The player's switch, kept in no file.
    fn switched(on: bool) -> ListSwitch {
        ListSwitch { path: PathBuf::new(), state: Mutex::new(Switched { on, kept: Some(on) }), wrote: Mutex::default(), held_off: false }
    }

    /// The [`lists_key`] of the tests that need one, and the mark that computer
    /// `n` was taken off that room's list, written `ago` seconds before [`NOW`].
    const ROOM: [u8; 32] = [21; 32];
    fn mark(n: u16, ago: u64) -> Listed {
        Listed { node: off_name(&ROOM, &node(n)), until: NOW + STAND - ago, here: false, holds: false, off: true }
    }

    #[test]
    fn a_list_opens_with_its_own_key_only_and_holds_what_was_sealed() {
        let key = list_seal(&[1u8; 32], 500_000);
        let entries: Vec<Listed> = (0..LIST_MAX as u16)
            .map(|n| if n == 7 { mark(n, 7) } else { written(n, n.into(), n % 2 == 0, n % 3 == 0) })
            .collect();
        let sealed = seal_list(&key, &entries);
        assert!(sealed.len() <= MAX_VALUE, "a full list is {} bytes", sealed.len());
        assert_eq!(open_list(&key, &sealed), Some(entries));
        assert_eq!(open_list(&key, &seal_list(&key, &[])), Some(vec![]));
        assert_eq!(open_list(&list_seal(&[1u8; 32], 500_001), &sealed), None);
        assert_eq!(open_list(&key, &sealed[..sealed.len() - 1]), None);
        assert_eq!(open_list(&key, &[]), None);
        // Another note under the same key is no list, nor is another layout.
        assert_eq!(open_list(&key, &shared_note::seal(&key, b"another note", &[LIST_VERSION, 0])), None);
        assert_eq!(open_list(&key, &shared_note::seal(&key, LIST_AAD, &[LIST_VERSION + 1, 0])), None);
        assert_eq!(open_list(&key, &shared_note::seal(&key, LIST_AAD, &[LIST_VERSION, 1, 0])), None);
    }

    #[test]
    fn a_lists_place_and_seal_are_the_rooms_and_the_hours() {
        let place = |room: u8, hour: u64| list_signer(&[room; 32], hour).verifying_key().to_bytes();
        assert_eq!(place(1, 5), place(1, 5));
        assert_ne!(place(1, 5), place(1, 6));
        assert_ne!(place(1, 5), place(2, 5));
        assert_ne!(list_seal(&[1u8; 32], 5), list_seal(&[1u8; 32], 6));
        assert_ne!(list_seal(&[1u8; 32], 5), list_seal(&[2u8; 32], 5));
        assert_ne!(list_seal(&[1u8; 32], 5), list_signer(&[1u8; 32], 5).to_bytes(), "the seal is not the signer");
    }

    #[test]
    fn the_hour_before_is_read_while_its_entries_may_stand_and_the_next_one_near_its_start() {
        let at = |minute: u64| hours_to_read(500_000 * BUCKET_SECS + minute * 60);
        assert_eq!(at(0), [500_000, 499_999]);
        assert_eq!(at(19), [500_000, 499_999]);
        assert_eq!(at(20), [500_000]);
        assert_eq!(at(49), [500_000]);
        assert_eq!(at(50), [500_000, 500_001]);
        assert_eq!(hours_to_read(0), [0]);
        // An entry of this computer's own may stand on the first two alone.
        assert_eq!(hours_standing(500_000 * BUCKET_SECS + 19 * 60), [500_000, 499_999]);
        assert_eq!(hours_standing(500_000 * BUCKET_SECS + 50 * 60), [500_000]);
        // Where its clock was put back since, it stands on a later one.
        assert_eq!(hours_to_leave(500_000 * BUCKET_SECS + 19 * 60), [500_000, 499_999, 500_001, 500_002]);
        assert_eq!(hours_to_leave(500_000 * BUCKET_SECS + 58 * 60), [500_000, 500_001, 500_002]);
    }

    /// All the hours a computer reads that finds nobody: each once, the
    /// nearest first, and few at a time.
    #[test]
    fn the_hours_around_are_read_a_few_at_a_time_and_the_nearest_first() {
        let now = 500_000 * BUCKET_SECS + 30 * 60;
        assert_eq!(further_hours(now, 0), [500_001, 499_999, 500_002, 499_998, 500_003, 499_997, 500_004, 499_996]);
        assert_eq!(further_hours(now, FURTHER_AT_ONCE)[..2], [500_005, 499_995]);
        let all: Vec<u64> = (0..2 * FURTHEST as usize).step_by(FURTHER_AT_ONCE).flat_map(|from| further_hours(now, from)).collect();
        assert_eq!((all.len(), all.iter().collect::<HashSet<_>>().len()), (52, 52));
        assert!(all.iter().all(|hour| (1..=FURTHEST).contains(&hour.abs_diff(500_000))));
        assert!(further_hours(now, 52).is_empty());
        // Not one that is read anyway.
        assert_eq!(further_hours(500_000 * BUCKET_SECS, 0)[..2], [500_001, 500_002]);
        assert_eq!(further_hours(0, 0), [1, 2, 3, 4]);
    }

    /// A computer renews every eleven minutes at the latest, so a reader
    /// whose clock is nine minutes off either way finds it standing all the
    /// time.
    #[test]
    fn an_entry_stands_for_its_time_also_by_a_clock_nine_minutes_off() {
        assert!(written(1, 0, true, true).stands(NOW));
        assert!(written(1, STAND - 1, true, true).stands(NOW));
        assert!(!written(1, STAND, true, true).stands(NOW));
        for ago in [0, 11 * 60 - 1] {
            assert!(written(1, ago, true, true).stands(NOW + 9 * 60), "a reader ahead, {ago} s after the write");
            assert!(written(1, ago, true, true).stands(NOW - 9 * 60), "a reader behind, {ago} s after the write");
        }
        assert!(!Listed { until: NOW + STANDS_MOST.as_secs() + 1, ..holder(1, 0) }.stands(NOW), "nobody writes that into a list that is read");
        // Of a computer's entries in several versions the last written counts.
        let twice = standing(&ROOM, [written(1, 600, false, true), written(1, 5, true, true), holder(2, 30), holder(3, STAND)], NOW);
        assert_eq!(twice, [written(1, 5, true, true), holder(2, 30)]);
    }

    /// What computer `n` leaves on the list of [`ROOM`], with the switch as it
    /// is on `switch`: `entry`, or with none it is taken off.
    fn note(n: u16, entry: Option<Listed>, switch: &ListSwitch) -> RoomNote<'_> {
        RoomNote { lists_key: ROOM, seal: node(n), me: node(n), entry, switch }
    }

    /// The DHT's nodes can hold an older version of a list, with an entry
    /// that was taken off since, beside the newest one.
    #[test]
    fn a_computer_that_was_taken_off_does_not_come_back_out_of_an_older_version() {
        let (on, off) = (switched(true), switched(false));
        let older = (1, vec![holder(1, 60), holder(2, 30)]);
        // The first computer is switched off: a mark in its entry's place,
        // which does not name it.
        let leaves = note(1, None, &off);
        let left = leaves.merged(&[older.clone()], NOW).unwrap().expect("it is on the list");
        assert_eq!(left, [holder(2, 30), mark(1, 0)]);
        assert!(left.iter().all(|entry| entry.node != node(1)));
        leaves.writes(&left);
        let newest = (2, left);
        assert!(leaves.settled(&[older.clone(), newest.clone()], NOW) && !leaves.settled(&[older.clone()], NOW));

        // Read together, in either order, the two versions leave it off; the
        // second computer renews its entry from both, and a third comes in.
        for versions in [[older.clone(), newest.clone()], [newest.clone(), older.clone()]] {
            assert_eq!(computers(leaves.standing(&versions, NOW)), [holder(2, 30)]);
            assert_eq!(leaves.merged(&versions, NOW).unwrap(), None, "it is off already");
            for n in [2, 3] {
                let list = note(n, Some(holder(n, 0)), &on).merged(&versions, NOW).unwrap().expect("there is room");
                assert!(list.contains(&mark(1, 0)) && list.contains(&holder(n, 0)) && list.iter().all(|entry| entry.node != node(1)));
            }
        }
        // So they do where one that had read the older version alone wrote it
        // back as the newest. The first computer, where it is still at it,
        // writes its mark again.
        let back = [newest, (3, older.1)];
        assert_eq!(computers(leaves.standing(&back, NOW)), [holder(2, 30)]);
        let again = leaves.merged(&back, NOW).unwrap().expect("its entry is in the newest version");
        assert!(leaves.settled(&[(4, again.clone())], NOW) && again.iter().all(|entry| entry.node != node(1)));
        // One that is not on the list leaves it as it is.
        assert_eq!(note(9, None, &off).merged(&back, NOW).unwrap(), None);
    }

    #[test]
    fn a_mark_covers_what_its_own_computer_wrote_before_it_and_nothing_else() {
        let (on, off) = (switched(true), switched(false));
        let both = |entries: [Listed; 2], now: u64| standing(&ROOM, entries, now);
        assert_eq!(both([holder(1, 9), mark(1, 8)], NOW), [mark(1, 8)]);
        // Written in the same second, the mark is the one that counts.
        assert_eq!(both([mark(1, 9), holder(1, 9)], NOW), [mark(1, 9)]);
        // Another computer's entry, and one of the same computer in another
        // room, stand beside it.
        assert_eq!(both([mark(1, 0), holder(2, 9)], NOW).len(), 2);
        assert_eq!(standing(&[22; 32], [mark(1, 0), holder(1, 9)], NOW).len(), 2);
        // It stands as long as what it covers, also where that is from a
        // clock that was put back since, and no longer.
        let ahead = Listed { until: NOW + STAND + 900, ..holder(1, 0) };
        let left = note(1, None, &off).merged(&[(1, vec![ahead])], NOW).unwrap().expect("it is on the list");
        assert_eq!(left, [Listed { until: ahead.until + 1, ..mark(1, 0) }]);
        assert!(both([ahead, left[0]], ahead.until).iter().all(|entry| entry.off));
        assert!(both([ahead, left[0]], ahead.until + 1).is_empty());
        // So it does where the clock was half an hour ahead, or as far as the
        // lists go that the computer is taken off.
        for ahead_by in [BUCKET_SECS / 2, 3 * BUCKET_SECS - 2] {
            let ahead = Listed { until: NOW + STAND + ahead_by, ..holder(1, 0) };
            let versions = [(1, vec![ahead, holder(2, 0)])];
            let leaves = note(1, None, &off);
            let left = leaves.merged(&versions, NOW).unwrap().expect("it is on the list");
            assert_eq!(left, [holder(2, 0), Listed { until: ahead.until + 1, ..mark(1, 0) }]);
            // A mark that ends before it does is not enough.
            leaves.writes(&[mark(1, 0)]);
            assert!(!leaves.settled(&[(2, vec![mark(1, 0)]), versions[0].clone()], NOW));
            leaves.writes(&left);
            let versions = [(2, left.clone()), versions[0].clone()];
            assert!(leaves.settled(&versions, NOW) && both([ahead, left[1]], ahead.until - 1).iter().all(|entry| entry.off));
            // Whoever writes the list next keeps the mark on it.
            let next = note(2, Some(holder(2, 0)), &on).merged(&versions, NOW).unwrap().expect("there is room");
            assert!(next.contains(&left[1]));
            // Switched on again, the computer is on the list at once, for a
            // reader who gets the version with the mark too; and it stays on it
            // when another one writes the list next.
            let back = note(1, Some(holder(1, 0)), &on);
            let mut versions = vec![(3, back.merged(&versions, NOW).unwrap().expect("there is room")), versions[0].clone(), versions[1].clone()];
            assert!(back.settled(&versions, NOW));
            assert_eq!(computers(back.standing(&versions, NOW)).len(), 2);
            versions.insert(0, (4, note(2, Some(holder(2, 0)), &on).merged(&versions, NOW).unwrap().expect("there is room")));
            assert!(back.settled(&versions, NOW));
            assert_eq!(computers(back.standing(&versions, NOW)).len(), 2);
        }

        // Switched on again, the computer's next entry counts over it at once.
        let versions = [(1, vec![holder(1, 60)]), (2, vec![mark(1, 0)])];
        let back = note(1, Some(holder(1, 0)), &on);
        let list = back.merged(&versions, NOW).unwrap().expect("there is room");
        assert_eq!((list.len(), list[0].node), (1, node(1)));
        let versions = [versions[0].clone(), versions[1].clone(), (3, list.clone())];
        assert!(back.settled(&versions, NOW));
        assert_eq!(back.standing(&versions, NOW), list);
    }

    /// A computer whose clock was an hour ahead was on the next hour's list.
    /// Its clock was put back, and the switch went off and on again: its mark
    /// stays on that list, and its entry is on this hour's.
    #[test]
    fn a_mark_on_one_hours_list_takes_nobody_off_another_ones() {
        let long = Listed { until: NOW + STAND + BUCKET_SECS, ..mark(1, 0) };
        let (this, next) = (vec![holder(1, 0), holder(2, 60)], vec![long, holder(2, 0)]);
        assert_eq!(on_any(&ROOM, vec![this.clone(), next], NOW), [holder(1, 0), holder(2, 0)]);
        // Switched off, it has its mark on each list that has an entry of it.
        assert_eq!(on_any(&ROOM, vec![[this, vec![mark(1, 0)]].concat(), vec![long]], NOW), [holder(2, 60)]);
    }

    /// Switched off, on and off again, a computer has an old mark, an entry
    /// that counts over it and then a new mark. One that writes late, from
    /// what it read before, can make the old mark the newest once more.
    #[test]
    fn an_older_mark_does_not_stand_for_a_newer_one_nor_an_older_entry_for_a_newer_one() {
        let (on, off) = (switched(true), switched(false));
        let (leaves, stays) = (note(1, None, &off), note(1, Some(holder(1, 0)), &on));
        let late = [(5, vec![mark(1, 300), holder(2, 0)]), (4, vec![holder(1, 200), holder(2, 90)])];
        assert_eq!(computers(leaves.standing(&late, NOW)).len(), 2, "its entry counts over the old mark");
        assert!(!leaves.settled(&late, NOW));
        let again = leaves.merged(&late, NOW).unwrap().expect("it is not off yet");
        assert_eq!(again, [holder(2, 0), mark(1, 0)]);
        leaves.writes(&again);
        let done = [(6, again), late[0].clone(), late[1].clone()];
        assert!(leaves.settled(&done, NOW));
        assert_eq!(computers(leaves.standing(&done, NOW)), [holder(2, 0)]);
        assert_eq!(leaves.merged(&done, NOW).unwrap(), None);

        // The same the other way round, for one that is on.
        let late = [(5, vec![holder(1, 200)]), (4, vec![mark(1, 100)])];
        assert!(computers(stays.standing(&late, NOW)).is_empty() && !stays.settled(&late, NOW));
        let again = [(6, stays.merged(&late, NOW).unwrap().expect("there is room")), late[0].clone(), late[1].clone()];
        assert!(stays.settled(&again, NOW));
        assert_eq!(computers(stays.standing(&again, NOW)), [holder(1, 0)]);
        // Its last entry, read back in place of the new one: that write landed
        // nowhere.
        assert!(!stays.settled(&[(5, vec![holder(1, RENEW.as_secs())])], NOW));
    }

    /// As many computers as the list has places were switched off, and now one
    /// more is, whose entry an older version still has.
    #[test]
    fn a_mark_takes_no_other_ones_place_and_one_that_finds_none_is_written_later() {
        let (on, off) = (switched(true), switched(false));
        let marks: Vec<Listed> = (0..LIST_MAX as u16).map(|n| mark(n, 10 * u64::from(n + 1))).collect();
        let leaves = note(99, None, &off);
        let full = [(5, marks.clone()), (4, vec![holder(99, 0)])];
        assert_eq!(computers(leaves.standing(&full, NOW)), [holder(99, 0)]);
        assert!(leaves.merged(&full, NOW).is_err(), "it goes on trying");
        // Its mark in an older version alone does not do: the next writer may
        // not see it.
        assert!(leaves.merged(&[(5, marks.clone()), (4, vec![mark(99, 0)]), (3, vec![holder(99, 60)])], NOW).is_err());
        // Until the first of the others ends,
        let later = marks[LIST_MAX - 1].until;
        let list = leaves.merged(&full, later).unwrap().expect("there is a place");
        assert_eq!((list.len(), &list[..LIST_MAX - 1]), (LIST_MAX, &marks[..LIST_MAX - 1]));
        leaves.writes(&list);
        assert!(leaves.settled(&[(6, list.clone()), full[0].clone(), full[1].clone()], later));
        assert!(computers(leaves.standing(&[(6, list), full[0].clone(), full[1].clone()], later)).is_empty());
        // or its own entry does.
        assert_eq!(leaves.merged(&[(5, marks.clone()), (4, vec![holder(99, 300)])], NOW + STAND - 300).unwrap(), None);
        // Nobody drops a mark, where two versions together have more of them
        // than one list holds.
        let more = [(5, marks), (4, vec![mark(30, 0)])];
        assert_eq!(note(31, Some(holder(31, 0)), &on).merged(&more, NOW).unwrap(), None);
    }

    /// A read that did not get to its end finds no entry of a computer that
    /// is switched off: it may be on the list all the same. That is so also
    /// where it finds a mark, unless the computer knows that it left that one
    /// after its last entry.
    #[test]
    fn a_computer_is_off_the_list_once_a_whole_read_or_its_mark_says_so() {
        let (on, off) = (switched(true), switched(false));
        let leaves = note(1, None, &off);
        let to_write = |versions: &[Version<Listed>], complete| shared_note::to_write(&leaves, versions, complete, NOW);
        let (without, marked) = (vec![holder(2, 0)], vec![holder(2, 0), mark(1, 0)]);
        for found in [&without, &marked] {
            assert!(to_write(&[(1, found.clone())], false).is_err());
            assert_eq!(to_write(&[(1, found.clone())], true).unwrap(), None);
        }
        leaves.writes(&marked);
        assert_eq!(to_write(&[(1, marked)], false).unwrap(), None);

        // It left a mark, was on the list again a minute later, and is
        // switched off after its clock was put back by an hour. Its entry may
        // be in a version that was not read.
        let old = Listed { until: NOW + BUCKET_SECS + STAND, ..mark(1, 0) };
        let entry = Listed { until: old.until + 60, ..holder(1, 0) };
        leaves.writes(&[old]);
        assert_eq!(to_write(&[(1, vec![old])], false).unwrap(), None);
        leaves.writes(&[entry]);
        assert!(to_write(&[(1, vec![old])], false).is_err());
        // Its next mark counts over that entry all the same. Read back, it says
        // that the computer is off, also where that has written it once more.
        let left = to_write(&[(1, vec![old]), (0, vec![holder(1, 60)])], false).unwrap().expect("it is on the list");
        assert_eq!(left, [Listed { until: entry.until + 1, ..old }]);
        leaves.writes(&left);
        leaves.writes(&[Listed { until: left[0].until + 1, ..old }]);
        assert!(to_write(&[(1, vec![old])], false).is_err());
        assert_eq!(to_write(&[(2, left)], false).unwrap(), None);
        // An entry that finds no place waits for its turn, whatever was read.
        let full = [(1, (10..10 + LIST_MAX as u16).map(|n| holder(n, 0)).collect())];
        assert_eq!(shared_note::to_write(&note(1, Some(holder(1, 0)), &on), &full, false, NOW).unwrap(), None);
    }

    /// The switch goes off while an entry is being written: after the list
    /// was read, or before it is looked at again.
    #[test]
    fn an_entry_under_way_when_the_switch_goes_off_is_not_written() {
        let switch = switched(true);
        let renews = note(1, Some(holder(1, 0)), &switch);
        let (without, with) = ([(1, vec![holder(2, 30)])], [(2, vec![holder(1, 0), holder(2, 30)])]);
        assert!(renews.merged(&without, NOW).unwrap().expect("there is room").contains(&holder(1, 0)));
        assert!(renews.settled(&with, NOW));
        switch.state.lock().unwrap().on = false;
        assert_eq!(renews.merged(&without, NOW).unwrap(), None);
        assert!(!renews.settled(&with, NOW));
        let covers = Listed { until: holder(1, 0).until + 1, ..mark(1, 0) };
        assert_eq!(renews.merged(&with, NOW).unwrap(), Some(vec![holder(2, 30), covers]));
    }

    #[test]
    fn a_full_lists_oldest_entry_gives_way_once_it_has_had_its_turn() {
        let turn = TURN.as_secs();
        let mine = written(99, 0, true, true);
        // With room on it, nobody goes.
        let some: Vec<Listed> = (0..LIST_MAX as u16 - 1).map(|n| holder(n, n.into())).collect();
        let list = joined(some.clone(), mine, NOW).expect("there is room");
        assert_eq!(list.len(), LIST_MAX);
        assert!(some.iter().chain([&mine]).all(|entry| list.contains(entry)));

        // Full, and everyone written less than a turn ago: not yet.
        let fresh: Vec<Listed> = (0..LIST_MAX as u16).map(|n| holder(n, turn - 1)).collect();
        assert_eq!(joined(fresh.clone(), mine, NOW), None);
        // One has had its turn: it goes, and only that one.
        let mut one = fresh.clone();
        one[7] = holder(7, turn);
        let list = joined(one.clone(), mine, NOW).expect("one gives way");
        assert_eq!(list.len(), LIST_MAX);
        assert!(!list.iter().any(|entry| entry.node == node(7)) && list.contains(&mine));
        // The one written longest ago, of several.
        one[3] = holder(3, turn + 60);
        assert!(!joined(one, mine, NOW).expect("one gives way").iter().any(|entry| entry.node == node(3)));

        // One that is only waiting for the room gives way to a holder at
        // once, and never takes a holder's place.
        let mut waiting = fresh.clone();
        waiting[5] = written(5, 1, true, false);
        let list = joined(waiting.clone(), mine, NOW).expect("the waiting one gives way");
        assert!(!list.iter().any(|entry| entry.node == node(5)) && list.contains(&mine));
        let old: Vec<Listed> = (0..LIST_MAX as u16).map(|n| holder(n, turn + 60)).collect();
        assert_eq!(joined(old, written(99, 0, true, false), NOW), None);
        assert_eq!(joined(waiting, written(99, 0, true, false), NOW), None, "nor a waiting one's that has not had its turn");

        // A mark gets a place at once and keeps it, and a computer that is not
        // on the list yet goes without where there are only marks.
        let list = joined(fresh.clone(), mark(99, 0), NOW).expect("a mark has its place");
        assert_eq!((list.len(), list[LIST_MAX - 1]), (LIST_MAX, mark(99, 0)));
        let mut marked: Vec<Listed> = (0..LIST_MAX as u16).map(|n| holder(n, turn)).collect();
        marked[4] = mark(4, STAND - 1);
        assert!(joined(marked, mine, NOW).expect("one gives way").contains(&mark(4, STAND - 1)));
        assert_eq!(joined((0..LIST_MAX as u16).map(|n| mark(n, turn)).collect(), mine, NOW), None);

        // What the others wrote is kept as it is, also where their clocks are
        // ahead of this one; and two versions together may be over the limit.
        let ahead = Listed { until: NOW + 2 * STAND, ..holder(1, 0) };
        let mark_ahead = Listed { until: NOW + 2 * STAND, ..mark(2, 0) };
        assert_eq!(joined(vec![ahead, mark_ahead], mine, NOW), Some(vec![mark_ahead, ahead, mine]));
        let many: Vec<Listed> = (0..2 * LIST_MAX as u16).map(|n| holder(n, turn + u64::from(n))).collect();
        let list = joined(many, mine, NOW).expect("the oldest give way");
        assert_eq!(list.len(), LIST_MAX);
        assert!((0..LIST_MAX as u16 - 1).all(|n| list.iter().any(|entry| entry.node == node(n))), "the ones written last stay");
    }

    /// A computer whose clock is half an hour ahead writes itself in: to it,
    /// everybody else's time is up. They stay on the list, for the others.
    #[test]
    fn what_has_ended_stays_on_the_list_while_there_is_room() {
        let on = switched(true);
        let ahead = NOW + 30 * 60;
        let there = vec![holder(1, 30), written(2, 60, true, true), mark(3, 90)];
        let mine = Listed { until: ahead + STAND, ..holder(9, 0) };
        let list = note(9, Some(mine), &on).merged(&[(1, there.clone())], ahead).unwrap().expect("there is room");
        assert!(there.iter().all(|entry| list.contains(entry)), "{list:?}");
        assert_eq!(computers(standing(&ROOM, list.clone(), NOW)).len(), 3);
        // By its own clock it is alone there.
        assert_eq!(standing(&ROOM, list, ahead), [mine]);

        // On a full list they go first, marks too, and one goes for one. So
        // they take nobody's place.
        let mut full: Vec<Listed> = (0..LIST_MAX as u16 - 2).map(|n| holder(n, 0)).collect();
        full.extend([mark(90, STAND + 60), holder(91, STAND + 5)]);
        let list = joined(full.clone(), written(99, 0, true, false), NOW).expect("one that ended gives way");
        assert!(list.len() == LIST_MAX && list.contains(&holder(91, STAND + 5)) != list.contains(&mark(90, STAND + 60)));
        let list = joined(list, holder(98, 0), NOW).expect("so does the other");
        assert!(list.iter().all(|entry| entry.stands(NOW)) && list.len() == LIST_MAX);
        // An entry that a mark covers does not come back with them.
        let old = [(1, vec![holder(1, STAND + 60)]), (2, vec![mark(1, STAND + 30)])];
        let list = note(9, Some(holder(9, 0)), &on).merged(&old, NOW).unwrap().expect("there is room");
        assert_eq!(list, [holder(9, 0), mark(1, STAND + 30)].into_iter().rev().collect::<Vec<_>>());
    }

    /// What a list says of the clock of those who wrote it.
    #[test]
    fn a_list_is_taken_as_it_was_written_last() {
        let (hour, me) = (bucket_of(NOW), node(99));
        assert_eq!(NOW % BUCKET_SECS, 0);
        let written_at = NOW + 40 * 60;
        let by = |n: u16, minutes_ago: u64| Listed { until: written_at - 60 * minutes_ago + STAND, ..holder(n, 0) };
        // Two are renewing, one went off a while ago.
        let entries = [by(1, 0), by(2, 9), by(3, 16)];
        let nodes = |found: &[Listed]| found.iter().map(|entry| entry.node).collect::<Vec<_>>();
        for (off, reader) in [(0, written_at + 300), (3 * 3600, written_at + 300 + 3 * 3600), (-7200, written_at + 300 - 7200)] {
            let (found, ahead) = as_written(&ROOM, hour, &entries, &me, reader).expect("others are on it");
            assert_eq!((nodes(&found), ahead), (vec![node(1), node(2)], off));
        }
        // This computer's own entry says nothing, nor does a mark.
        assert_eq!(as_written(&ROOM, hour, &[by(99, 0), Listed { until: by(1, 0).until, ..mark(1, 0) }], &me, NOW), None);
        assert_eq!(as_written(&ROOM, hour, &[], &me, NOW), None);
        // An entry that stands longer, over one from before a clock was put
        // back, moves the last write to the end of the hour at most.
        let (_, ahead) = as_written(&ROOM, hour, &[Listed { until: written_at + 2 * 3600, ..holder(1, 0) }], &me, NOW).expect("one is on it");
        assert_eq!(ahead, -(3599 + 300));
    }

    #[test]
    fn a_newcomer_is_sent_to_those_in_the_room_first_and_to_a_different_few_each_time() {
        let mut rng = rand::thread_rng();
        let key = |n: u16| PublicKey::from_bytes(&node(n)).expect("a node id");
        let no_id = (0..=255u8).map(|byte| [byte; 32]).find(|bytes| PublicKey::from_bytes(bytes).is_err()).expect("bytes that are no node id");
        let found = [
            written(1, 0, true, false),
            holder(2, 0),
            holder(3, 0),
            written(4, 0, true, true),
            Listed { node: no_id, ..written(5, 0, true, true) },
        ];
        let mut four = vec![key(1), key(2), key(3), key(4)];
        four.sort();
        for _ in 0..20 {
            let mut all = picks(&found, 9, Whom::OpenFirst, |_| false, |_| None, &mut rng);
            assert_eq!((all[0], all[3]), (key(4), key(1)), "open and held first, waiting last");
            all.sort();
            assert_eq!(all, four);
            let mut all = picks(&found, 9, Whom::OthersFirst, |_| false, |_| None, &mut rng);
            assert_eq!((all[2], all[3]), (key(4), key(1)), "the holders whose player is elsewhere first");
            all.sort();
            assert_eq!(all, four);
        }
        assert_eq!(picks(&found, 1, Whom::OpenFirst, |node| *node == key(4) || *node == key(2), |_| None, &mut rng), [key(3)]);
        // Those that were dialed come after all that were not, the one dialed
        // last at the end.
        let (now, last) = (Instant::now(), [key(3), key(4)]);
        let dialed = |node: &PublicKey| last.iter().position(|dialed| dialed == node).map(|n| now + Duration::from_secs(n as u64));
        assert_eq!(picks(&found, 9, Whom::OpenFirst, |_| false, dialed, &mut rng), [key(2), key(1), key(3), key(4)]);
        // A member that wants another link: those that have the room open alone.
        assert_eq!(picks(&found, 9, Whom::OpenOnly, |_| false, |_| None, &mut rng), [key(4), key(1)]);
        assert!(picks(&found, 0, Whom::OpenFirst, |_| false, |_| None, &mut rng).is_empty());
        // Twenty in the room, three picks: over 200 newcomers everyone gets
        // some, and nobody gets all.
        let room: Vec<Listed> = (0..20).map(|n| written(n, 0, true, true)).collect();
        let mut sent: HashMap<PublicKey, usize> = HashMap::new();
        for _ in 0..200 {
            for node in picks(&room, PICKS_FIRST, Whom::OpenFirst, |_| false, |_| None, &mut rng) {
                *sent.entry(node).or_default() += 1;
            }
        }
        assert_eq!(sent.values().sum::<usize>(), 600);
        assert_eq!(sent.len(), 20);
        assert!(sent.values().all(|n| *n < 80), "{sent:?}");
    }

    /// A full list of games in the room that do not answer this newcomer, and
    /// one computer among them that would, whose player is elsewhere.
    #[test]
    fn games_that_do_not_answer_keep_a_newcomer_from_nobody_else_on_the_list() {
        /// How long a dial that nobody answers goes on.
        const UNANSWERED: Duration = Duration::from_secs(270);
        let key = |n: u16| PublicKey::from_bytes(&node(n)).expect("a node id");
        let found: Vec<Listed> = (0..LIST_MAX as u16).map(|n| written(n, 0, n != 0, true)).collect();
        for _ in 0..20 {
            let start = Instant::now();
            let mut turn = Turn { seeking: Some(start), ..Turn::new(start) };
            let mut dials: Vec<(PublicKey, u64)> = Vec::new();
            // Its looks at the list for an hour (`look_again`).
            for secs in (0..300).step_by(30).chain((300..3600).step_by(60)) {
                let now = start + Duration::from_secs(secs);
                let dialing: HashSet<PublicKey> =
                    dials.iter().filter(|(_, at)| now < start + Duration::from_secs(*at) + UNANSWERED).map(|(node, _)| *node).collect();
                let picked = turn.pick(key(99), &found, &[], &dialing, 0, now, &mut rand::thread_rng());
                assert!(dialing.len() + picked.len() <= DIALS_AT_ONCE);
                dials.extend(picked.into_iter().map(|node| (node, secs)));
            }
            assert_eq!(dials.iter().find(|(node, _)| *node == key(0)), Some(&(key(0), 30)), "it is dialed after the second look");
            // Nobody is dialed again before everybody was once.
            assert_eq!(dials[..LIST_MAX].iter().map(|(node, _)| node).collect::<HashSet<_>>().len(), LIST_MAX);
            assert!(dials.len() >= 2 * LIST_MAX && dials[LIST_MAX - 1].1 <= 20 * 60, "{dials:?}");
        }
    }

    /// Whom a newcomer dials whose clock is `ahead` seconds ahead, look by
    /// look, where the room's lists by the right clock are `lists`: whom each
    /// look finds to dial, and by which clock it knocks.
    fn looks_of_a_newcomer(ahead: i64, right_now: u64, lists: &Lists, looks: usize) -> Vec<(Vec<PublicKey>, Option<i64>)> {
        let me = PublicKey::from_bytes(&node(99)).expect("a node id");
        let start = Instant::now();
        let mut turn = Turn { seeking: Some(start), ..Turn::new(start) };
        let mut known = 0;
        (0..looks as u64)
            .map(|look| {
                let (now, unix_now) = (start + Duration::from_secs(5 * look), right_now.saturating_add_signed(ahead) + 5 * look);
                let further = turn.looks_further(now);
                turn.looking_further = further.is_some();
                let mut hours = hours_to_read(unix_now);
                hours.extend(further.into_iter().flat_map(|from| further_hours(unix_now, from)));
                let found: Lists = lists.iter().filter(|(hour, _)| hours.contains(hour)).cloned().collect();
                let (found, by) = turn.heed(&found, &ROOM, me, &[], unix_now, now);
                known = by.filter(|by| *by != 0).unwrap_or(known);
                turn.note_look(by.is_some(), now);
                (turn.pick(me, &found, &[], &HashSet::new(), known, now, &mut rand::thread_rng()), by)
            })
            .collect()
    }

    #[test]
    fn a_newcomer_whose_clock_is_wrong_finds_the_others_and_knocks_by_their_clock() {
        let key = |n: u16| PublicKey::from_bytes(&node(n)).expect("a node id");
        // The first computer renewed its entry at 5:35, and it is 5:40.
        let right_now = 500_005 * BUCKET_SECS + 40 * 60;
        let entry = Listed { until: right_now - 300 + STAND, ..holder(1, 0) };
        let an_hour_ago = Listed { until: entry.until - 3600, ..entry };
        let lists: Lists = vec![(500_005, vec![entry]), (500_004, vec![an_hour_ago])];
        let first = |ahead_by: i64| {
            let looks = looks_of_a_newcomer(ahead_by, right_now, &lists, 8);
            looks.into_iter().enumerate().find(|(_, (picked, _))| !picked.is_empty()).map(|(look, (picked, by))| (look, picked, by))
        };
        // A clock that is right, or nearly, needs no more than one look.
        for ahead in [0, 9 * 60, -9 * 60] {
            assert_eq!(first(ahead), Some((0, vec![key(1)], Some(0))), "{ahead} s");
        }
        // Half an hour ahead, everybody's time is up on the list of the hour,
        // and of the one before.
        assert_eq!(first(18 * 60), Some((0, vec![key(1)], Some(18 * 60))));
        for ahead in [30 * 60, 3 * 3600, 14 * 3600, 26 * 3600, -3 * 3600, -12 * 3600, -26 * 3600] {
            let (look, picked, by) = first(ahead).unwrap_or_else(|| panic!("nobody found by a clock {ahead} s ahead"));
            // Looks are five seconds apart here.
            assert_eq!((picked, by), (vec![key(1)], Some(ahead + 5 * look as i64)));
            assert!(look <= 1 + (ahead.unsigned_abs() / 3600 / 4) as usize, "{ahead} s: found at look {look}");
        }
        // Further off than that, it is not found.
        assert_eq!(first(40 * 3600), None);

        // An hour behind, it takes the list of the hour before for this one's,
        // and knocks in that. The next looks find the latest list, and it
        // knocks there too.
        let looks = looks_of_a_newcomer(-3600, right_now, &lists, 3);
        assert_eq!(looks[..2], [(vec![key(1)], Some(0)), (vec![], None)]);
        assert_eq!(looks[2], (vec![key(1)], Some(-3600 + 10)));
    }

    /// Everybody went off three quarters of an hour ago, and this computer's
    /// clock is right. It tries them all the same, and whoever comes is found
    /// by this clock at once.
    #[test]
    fn a_list_everybody_left_misleads_nobody_for_long() {
        let key = |n: u16| PublicKey::from_bytes(&node(n)).expect("a node id");
        let (me, start, now) = (key(99), Instant::now(), NOW + 55 * 60);
        let gone = (bucket_of(NOW), vec![Listed { until: now - 45 * 60 + STAND, ..holder(1, 0) }]);
        let mut turn = Turn { seeking: Some(start), ..Turn::new(start) };
        let (found, ahead) = turn.heed(&vec![gone.clone()], &ROOM, me, &[], now, start);
        assert_eq!(ahead, Some(40 * 60));
        assert_eq!(turn.pick(me, &found, &[], &HashSet::new(), 40 * 60, start, &mut rand::thread_rng()), [key(1)]);
        // The same one is on, and another: both have entries that stand.
        let on = |n: u16| Listed { until: now + STAND, ..holder(n, 0) };
        let lists = vec![(gone.0, vec![gone.1[0], on(1), on(2)])];
        let (found, ahead) = turn.heed(&lists, &ROOM, me, &[], now, start + LOOK_SOON);
        assert_eq!((found.len(), ahead), (2, Some(0)));
        // On what is everybody's the same ones are dialed, and nothing is said
        // of this clock: they may just have left.
        let mut commons = Turn { seeking: Some(start), copy: Copy::of_commons(), ..Turn::new(start) };
        let (found, ahead) = commons.heed(&vec![gone.clone()], &ROOM, me, &[], now, start);
        assert_eq!((found.len(), ahead), (1, Some(0)));
        assert_eq!(commons.pick(me, &found, &[], &HashSet::new(), 0, start, &mut rand::thread_rng()), [key(1)]);
        assert_eq!(commons.heed(&vec![gone.clone()], &ROOM, me, &[], now, start + LOOK_SOON), (vec![], None), "it was dialed just now");
        // A page that has its room goes by this clock alone.
        for turn in [Turn { copy: Copy { state: true, ..Copy::default() }, ..turn }, Turn::new(start)] {
            assert_eq!(turn.heed(&vec![gone.clone()], &ROOM, me, &[], now, start), (vec![], None));
        }
    }

    /// The hours around are read once somebody was looked for in vain, then
    /// all of them in a row, and then not for a while.
    #[test]
    fn the_hours_around_rest_once_all_were_read() {
        let start = Instant::now();
        let mut turn = Turn { seeking: Some(start), ..Turn::new(start) };
        assert_eq!(turn.looks_further(start), None);
        turn.note_look(false, start);
        for from in (0..52).step_by(FURTHER_AT_ONCE) {
            assert_eq!(turn.looks_further(start), Some(from));
            turn.looking_further = true;
            turn.note_look(false, start);
        }
        assert_eq!((turn.looks_further(start + RENEW - LOOK_SOON), turn.looks_further(start + RENEW)), (None, Some(0)));
        // Not where somebody is left to dial, nor for a page that has its room.
        turn.note_look(true, start + RENEW);
        assert_eq!(turn.looks_further(start + RENEW), None);
        turn.note_look(false, start + RENEW);
        turn.copy.state = true;
        assert_eq!(turn.looks_further(start + RENEW), None);
    }

    #[test]
    fn a_computer_that_was_reached_does_not_come_after_those_never_dialed() {
        let key = |n: u16| PublicKey::from_bytes(&node(n)).expect("a node id");
        let start = Instant::now();
        let at = |secs: u64| start + Duration::from_secs(secs);
        let (mut turn, mut rng) = (Turn { seeking: Some(start), ..Turn::new(start) }, rand::thread_rng());
        let mut pick = |found: &[Listed], linked: &[PublicKey], secs: u64| turn.pick(key(99), found, linked, &HashSet::new(), 0, at(secs), &mut rng);
        let (first, second) = (written(1, 0, true, true), written(2, 0, true, true));
        assert_eq!(pick(&[first], &[], 0), [key(1)]);
        assert!(pick(&[first], &[], 30).is_empty(), "it was dialed just now");
        // Linked, then not any more, with one beside it that is only waiting.
        assert!(pick(&[first], &[key(1)], 60).is_empty());
        assert_eq!(pick(&[written(3, 0, true, false), first], &[], 90), [key(1), key(3)]);
        // One that never answered comes after the rest.
        assert_eq!(pick(&[first, second], &[], 9 * 60), [key(2), key(1)]);
    }

    /// Ten computers have a room open, in two groups of five. Everyone is
    /// linked with the four others of their group, which is links enough, and
    /// nobody new comes.
    #[test]
    fn two_groups_whose_members_all_have_links_enough_find_each_other_on_the_list() {
        let mut rng = rand::rngs::StdRng::seed_from_u64(5);
        let room: Vec<Listed> = (0..10).map(|n| written(n, 0, true, true)).collect();
        let ids: Vec<PublicKey> = (0..10).map(|n| PublicKey::from_bytes(&node(n)).expect("a node id")).collect();
        // The computers that dial another one when all ten renew their entry.
        let mut dials = |groups: &[&[PublicKey]]| {
            let members = groups.iter().flat_map(|group| group.iter().map(move |_| group));
            members
                .filter(|group| {
                    let want = wanted(false, false, group.len() - 1, &mut rng);
                    !picks(&room, want, Whom::OpenOnly, |node| group.contains(node), |_| None, &mut rng).is_empty()
                })
                .count()
        };
        let rounds: Vec<usize> = (0..200).map(|_| (1..=20).find(|_| dials(&[&ids[..5], &ids[5..]]) > 0).expect("a link between them")).collect();
        assert!(rounds.iter().filter(|round| **round == 1).count() > 150, "most at the first renewal: {rounds:?}");
        // One group in which everyone is linked with everyone: nobody is
        // dialed. And of a large group about two dial, not two for each member.
        assert_eq!((0..200).map(|_| dials(&[&ids])).sum::<usize>(), 0);
        let mut large = || (0..60).filter(|_| wanted(false, false, 59, &mut rng) == 1).count();
        let each: Vec<usize> = (0..200).map(|_| large()).collect();
        assert!((300..500).contains(&each.iter().sum::<usize>()), "{each:?}");

        // With few links two at every renewal, and on the way in more.
        let mut rng = rand::thread_rng();
        assert_eq!([wanted(false, true, 0, &mut rng), wanted(false, false, crate::D_LOW - 1, &mut rng)], [PICKS_BRIDGE; 2]);
        assert_eq!([wanted(true, false, 0, &mut rng), wanted(true, true, 1, &mut rng)], [PICKS_FIRST, PICKS_NEXT]);
    }

    /// A group of friends who all have the switch off is on no list, so nobody
    /// can find it there: its members look for the room's others themselves.
    #[test]
    fn a_computer_that_writes_no_entry_reads_the_list_as_often_as_one_that_does() {
        let start = Instant::now();
        let at = |secs: u64| start + Duration::from_secs(secs);
        let mut turn = Turn::new(start);
        turn.copy = Copy { state: true, from_holder: true, ..Copy::default() };
        assert!(turn.looks(true, true, start), "in the room, but no record says that it holds it, so it writes no entry");
        turn.copy.filed_at = Some(NOW);
        assert!(!turn.looks(true, true, start), "one that is listed reads the list when it renews its entry");
        assert!(turn.looks(true, false, start), "and with the switch off it does not");
        assert!(!turn.looks(false, false, start), "no page has the room open");
        turn.looking = true;
        assert!(!turn.looks(true, false, start), "one read at a time");
        turn.looking = false;
        turn.next_look = start + turn.look_again(true, start);
        assert_eq!([at(599), at(600)].map(|now| turn.looks(true, false, now)), [false, true]);
        // On its way in it looks when the next look is due, listed or not.
        turn.seeking = Some(start);
        assert_eq!([(false, 599), (false, 600), (true, 600)].map(|(listed, secs)| turn.looks(true, listed, at(secs))), [false, true, true]);
    }

    #[test]
    fn a_computer_holds_a_room_whose_state_and_its_own_record_are_in_the_doc() {
        use yrs::{Any, Map, Transact};
        let me = SecretKey::from_bytes(&[3u8; 32]).public().to_string();
        let doc = yrs::Doc::new();
        let copy = || copy_of(&doc, &me, &[], NOW);
        assert_eq!(copy(), Copy::default(), "a room that was only registered");
        let info = doc.get_or_insert_map("roomInfo");
        let filed = doc.get_or_insert_map("coHostNodes");
        info.insert(&mut doc.transact_mut(), "owner", "somebody");
        assert!(!copy().state, "an owner and no name yet");
        info.insert(&mut doc.transact_mut(), "name", "SSF-WELCOME");
        assert_eq!(copy(), Copy { state: true, ..Copy::default() });
        assert!(!copy().holds(), "no record names it: its copy counts for nobody");
        // Records as the page files them, `at` in milliseconds: another
        // computer's, then this one's under two identities, and one from a
        // clock a day ahead, which counts for nobody.
        let record = |node: &str, at: f64| Any::from(HashMap::from([("node".to_string(), Any::from(node)), ("at".to_string(), Any::from(at))]));
        filed.insert(&mut doc.transact_mut(), "a", record(&"0".repeat(64), NOW as f64 * 1000.0));
        filed.insert(&mut doc.transact_mut(), "junk", "not a record");
        filed.insert(&mut doc.transact_mut(), "ahead", record(&me, (NOW + 86_400) as f64 * 1000.0));
        assert_eq!(copy().filed_at, None);
        filed.insert(&mut doc.transact_mut(), "b", record(&me, (NOW - 500) as f64 * 1000.0));
        filed.insert(&mut doc.transact_mut(), "c", record(&me, (NOW - 900) as f64 * 1000.0));
        assert_eq!(copy(), Copy { state: true, filed_at: Some(NOW - 500), names_others: true, ..Copy::default() });
        filed.remove(&mut doc.transact_mut(), "a");
        assert!(!copy().names_others, "this computer's own records alone, and one that does not count");
        assert!(copy().holds() && copy_of(&doc, &me, &[], NOW - 500 + FILED_FOR.as_secs() - 1).holds());
        filed.remove(&mut doc.transact_mut(), "ahead");
        assert!(!copy_of(&doc, &me, &[], NOW - 500 + FILED_FOR.as_secs()).holds(), "thirty days after the last visit it is no holder");
    }

    /// A pass can name a computer whose player was last in the room over a
    /// month ago: linked with that one alone, a newcomer's page has a copy
    /// that does not count, and its computer goes on looking.
    #[test]
    fn a_copy_counts_once_it_can_have_come_from_a_computer_whose_record_does() {
        use yrs::{Any, Map, Transact};
        let id = |n: u8| SecretKey::from_bytes(&[n; 32]).public().to_string();
        let (me, old, other) = (id(3), id(4), id(5));
        let doc = yrs::Doc::new();
        let info = doc.get_or_insert_map("roomInfo");
        let filed = doc.get_or_insert_map("coHostNodes");
        info.insert(&mut doc.transact_mut(), "owner", "somebody");
        info.insert(&mut doc.transact_mut(), "name", "SSF-WELCOME");
        let file = |key: &str, node: &str, ago: Duration| {
            let at = (NOW - ago.as_secs()) as f64 * 1000.0;
            let record = Any::from(HashMap::from([("node".to_string(), Any::from(node)), ("at".to_string(), Any::from(at))]));
            filed.insert(&mut doc.transact_mut(), key, record);
        };
        let counts = |links: &[&String]| copy_of(&doc, &me, &links.iter().map(|link| link.to_string()).collect::<Vec<_>>(), NOW).counts();
        let names_others = || copy_of(&doc, &me, &[], NOW).names_others;
        file("old", &old, FILED_FOR);
        assert!(!counts(&[]) && !counts(&[&old]) && !names_others(), "the record is past its time");
        file("other", &other, Duration::from_secs(3600));
        assert!(names_others());
        assert!(!counts(&[&old]), "the other one is in the room's doc, and not linked");
        assert!(counts(&[&old, &other]) && counts(&[&other]));
        // A page goes by so many records and no more, the most recent ones.
        let visitors: Vec<String> = (0..FILED_MOST as u8).map(|n| format!("visitor {n}")).collect();
        for (n, visitor) in visitors.iter().enumerate() {
            file(visitor, &id(100 + n as u8), Duration::from_secs(n as u64));
        }
        assert!(!counts(&[&old, &other]) && counts(&[&id(100)]), "the other one was there before all of them");
        // The owner's comes first, however long ago they were there.
        doc.get_or_insert_map("players").insert(
            &mut doc.transact_mut(),
            "somebody",
            Any::from(HashMap::from([("keyB64".to_string(), Any::from("other"))])),
        );
        assert!(counts(&[&other]) && !counts(&[&old]));
        assert!(!counts(&[&id(100 + FILED_MOST as u8 - 1)]), "and takes the place of the last one");
        for visitor in &visitors {
            filed.remove(&mut doc.transact_mut(), visitor);
        }
        // Its page took the copy and filed a record of its own.
        file("me", &me, Duration::ZERO);
        assert!(counts(&[&old]));
        // With no state there is nothing to count.
        info.remove(&mut doc.transact_mut(), "name");
        assert!(!counts(&[&other]));
    }

    #[test]
    fn an_entry_is_written_when_it_is_time_and_at_once_when_there_is_more_to_say() {
        let start = Instant::now();
        let at = |secs: u64| start + Duration::from_secs(secs);
        let mut turn = Turn::new(start);
        assert!(turn.next_write >= start && turn.next_write <= start + FIRST_WITHIN);
        // Held, and no page has it open: at its own moment after the start.
        turn.next_write = at(40);
        assert_eq!(turn.due(false, true, at(39)), None);
        assert_eq!(turn.due(false, true, at(40)), Some((false, true)));
        // A page opens it: at once.
        assert_eq!(turn.due(true, true, at(0)), Some((true, true)));
        // Not held, and nobody waiting for it: never.
        assert_eq!(turn.due(false, false, at(500)), None);
        // A page waits for the room: listed as waiting after a while.
        turn.seeking = Some(start);
        assert_eq!(turn.due(true, false, at(19)), None);
        assert_eq!(turn.due(true, false, at(20)), Some((true, false)));
        turn.written = Some((true, false));
        turn.next_write = at(600);
        assert_eq!(turn.due(true, false, at(60)), None, "said already");
        // The room came: said at once. Then only at its time, or when a page
        // opens it again.
        turn.seeking = None;
        assert_eq!(turn.due(true, true, at(60)), Some((true, true)));
        turn.written = Some((true, true));
        assert_eq!(turn.due(false, true, at(61)), None, "the page was closed: the next renewal says so");
        assert_eq!(turn.due(false, true, at(600)), Some((false, true)));
        turn.written = Some((false, true));
        assert_eq!(turn.due(true, true, at(61)), Some((true, true)));
        turn.writing = true;
        assert_eq!(turn.due(true, true, at(9999)), None, "one write at a time");
    }

    #[test]
    fn a_write_that_failed_is_made_again_after_a_rest_and_the_switch_takes_off_what_may_stand() {
        let start = Instant::now();
        let at = |secs: u64| start + Duration::from_secs(secs);
        // An entry can stand for three hours and twenty minutes, where it had
        // to count over one from a clock that was ahead.
        let most = 3 * 3600 + 1200;
        let mut turn = Turn::new(start);
        assert_eq!(turn.may_stand_until, at(most), "one written before the node's start may stand");
        turn.writing = true;
        turn.note_write(Some((true, true)), None, at(100));
        assert_eq!((turn.may_stand_until, turn.written), (at(100 + most), None), "it may have been written all the same");
        assert_eq!(turn.due(true, true, at(159)), None, "it rests, though the entry would say more than what stands");
        assert_eq!(turn.due(true, true, at(160)), Some((true, true)));
        turn.writing = true;
        turn.note_write(Some((true, true)), Some(true), at(170));
        assert!(turn.may_write(at(170)) && turn.may_stand_until == at(170 + most));
        assert!(turn.next_write >= at(170 + 540) && turn.next_write <= at(170 + 660), "ten minutes on, give or take one");
        // This hour's list is full and has no place for it: the entry of ten
        // minutes ago may still stand on the list of the hour before.
        turn.note_write(Some((true, true)), Some(false), at(800));
        assert_eq!((turn.may_stand_until, turn.says()), (at(800 + most), "the list is full; this computer waits for its turn"));
        // The switch: a take-off that failed is tried again, for as long as
        // the last entry may stand.
        turn.note_write(None, None, at(850));
        assert!(turn.may_stand_until == at(800 + most) && !turn.may_write(at(909)) && turn.may_write(at(910)));
        // Taken off, it stands nowhere, and is written again when the switch
        // is on.
        turn.note_write(None, Some(false), at(920));
        assert_eq!((turn.may_stand_until, turn.written, turn.says()), (at(920), None, "this computer is off the list"));
        assert_eq!(turn.due(false, true, at(920)), Some((false, true)));
    }

    #[test]
    fn a_page_with_no_way_in_has_the_list_read_often_and_then_less_so() {
        let start = Instant::now();
        // `others`: another computer stands on the list; `holds`: this one
        // holds the room.
        let turn = |holds: bool| Turn { seeking: Some(start), copy: Copy { state: holds, filed_at: holds.then_some(NOW), ..Copy::default() }, ..Turn::new(start) };
        let wait = |others: bool, holds: bool, secs: u64| turn(holds).look_again(others, start + Duration::from_secs(secs));
        // A newcomer: every half minute, and after five every minute.
        assert_eq!([wait(false, false, 0), wait(false, false, 299), wait(true, false, 299)], [LOOK_SOON; 3]);
        assert_eq!([wait(false, false, 300), wait(true, false, 300)], [LOOK_LATER; 2]);
        // One that holds the room and is alone on its list looks twice; with
        // others there to dial it goes on for five minutes.
        assert_eq!([wait(false, true, 0), wait(false, true, 30)], [LOOK_SOON, RENEW]);
        assert_eq!([wait(true, true, 30), wait(true, true, 299), wait(true, true, 300)], [LOOK_SOON, LOOK_SOON, RENEW]);
        // One that is linked and has a copy that does not count goes on for
        // five minutes too, alone or not.
        let mut old = Turn { copy: Copy { state: true, ..Copy::default() }, ..turn(false) };
        let mut wait = |linked: bool, others: bool, secs: u64| {
            old.linked = linked;
            old.look_again(others, start + Duration::from_secs(secs))
        };
        assert_eq!([wait(true, false, 30), wait(true, false, 299), wait(true, false, 300)], [LOOK_SOON, LOOK_SOON, RENEW]);
        assert_eq!([wait(true, true, 300), wait(false, false, 300)], [RENEW, LOOK_LATER]);
    }

    /// The pass that ships in the game names no computer, so a newcomer whom
    /// the welcome room's list leads nowhere has no dial of their own that
    /// could end at the beacons. Nor has a player who comes back after more
    /// than a month: no record of the room's others counts any more.
    #[test]
    fn a_newcomer_whom_the_welcome_rooms_list_leads_nowhere_has_the_beacons_read() {
        let start = Instant::now();
        let asks = |turn: &Turn, listed: bool, others: bool| [0, 59, 60, 3600].map(|secs| turn.beacons_too(others, listed, start + Duration::from_secs(secs)));
        let waits = |copy: Copy| Turn { seeking: Some(start), copy, ..Turn::new(start) };
        let nothing = Copy::default();
        let long_ago = Copy { state: true, ..nothing };
        let alone_lately = Copy { filed_at: Some(1), ..long_ago };
        // Without the room itself, a record of others is none that a page goes by.
        let half_a_copy = Copy { names_others: true, ..nothing };
        for copy in [nothing, long_ago, alone_lately, half_a_copy] {
            for listed in [true, false] {
                // Nobody else on the list: at once. Else those on it have a minute.
                assert_eq!([asks(&waits(copy), listed, false), asks(&waits(copy), listed, true)], [[true; 4], [false, false, true, true]]);
            }
        }
        // One that was there lately and knows of others: its page dials them.
        let lately = Copy { names_others: true, ..alone_lately };
        // One that has its way in waits for nothing.
        let is_in = Turn { way_in: true, linked: true, ..Turn::new(start) };
        for (turn, listed) in [(&waits(lately), true), (&waits(lately), false), (&is_in, true), (&is_in, false)] {
            assert_eq!([asks(turn, listed, false), asks(turn, listed, true)], [[false; 4]; 2]);
        }
        // A newcomer let in by a computer whose own record does not count has
        // records of others, and none of this computer's: its page still waits,
        // and dials none of them. With the switch off, a computer that was there
        // lately has no record of its own either, and its page dials them.
        let of_others = Copy { names_others: true, ..long_ago };
        assert_eq!(asks(&waits(of_others), true, false), [true; 4]);
        assert_eq!(asks(&waits(of_others), false, false), [false; 4]);
    }

    /// The lobby chat, or the board of the market. Nothing in it says who holds
    /// it, and all that a computer needs is to have it open: the first one there
    /// is listed at once as a way in, also with nothing in it, and looks
    /// seldom, and one that is linked with anybody is in.
    #[test]
    fn whoever_has_open_what_is_everybodys_is_a_way_in_for_the_next_one() {
        let copy = Copy::of_commons();
        assert!(copy.holds() && copy.counts());

        let start = Instant::now();
        let at = |secs: u64| start + Duration::from_secs(secs);
        let mut turn = Turn { seeking: Some(start), copy, ..Turn::new(start) };
        assert_eq!(turn.due(true, turn.copy.holds(), start), Some((true, true)));
        // Alone: once more, and then as seldom as it renews its entry. A clock
        // that is wrong leaves it alone, too, so it looks at the hours around,
        // whatever its player has written there meanwhile.
        assert_eq!([turn.look_again(false, start), turn.look_again(false, at(30))], [LOOK_SOON, RENEW]);
        turn.note_look(false, start);
        assert_eq!(turn.looks_further(start), Some(0));
        // Where others are on the list it dials them for five minutes.
        assert_eq!([turn.look_again(true, at(299)), turn.look_again(true, at(300))], [LOOK_SOON, RENEW]);
    }

    #[test]
    fn the_switch_is_off_until_a_page_says_on_and_a_late_cap_changes_nothing() {
        let dir = std::env::temp_dir().join(format!("ssf-room-list-{}", rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SWITCH_FILE);
        let read = || ListSwitch::read(path.clone());
        let page = PageCaps::default();
        let switch = read();
        assert!(!switch.on(), "no page has said anything yet");
        switch.heard(&page, true, 100);
        assert!(switch.on() && read().on(), "kept for the next start");
        switch.heard(&page, false, 102);
        switch.heard(&page, true, 101);
        assert!(!switch.on() && !read().on(), "a cap that left earlier and lands later is not the last word");
        switch.heard(&page, true, 102);
        assert!(switch.on(), "a page that sends no numbers is heard");
        // The computer's clock is put back, and another page is opened: its
        // lower numbers count, and have an order of their own.
        let opened = PageCaps::default();
        switch.heard(&opened, false, 40);
        assert!(!switch.on() && !read().on());
        switch.heard(&opened, true, 39);
        assert!(!switch.on());
        // The first page may be open still. Whoever speaks last is heard.
        switch.heard(&page, true, 103);
        assert!(switch.on());
        switch.heard(&opened, false, 41);
        assert!(!switch.on());
        switch.heard(&page, true, 104);
        // 🧪 A node that plays a player for a test is listed nowhere, whatever
        // its page says and whatever was kept: the page's word is for the next
        // start without the test's switch.
        let test = read().held_off(true);
        assert!(read().on() && !test.on(), "kept on, and held off");
        test.heard(&page, true, 105);
        assert!(!test.on() && read().on());
        test.heard(&page, false, 106);
        assert!(!test.on() && !read().on() && !read().held_off(false).on());
        std::fs::write(&path, b"{").unwrap();
        assert!(!read().on(), "a file that cannot be read is off");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The disk refuses for a while, and then it does not. The page says the
    /// same again with the next room's cap.
    #[test]
    fn a_switch_that_could_not_be_kept_is_kept_with_the_pages_next_word() {
        let dir = std::env::temp_dir().join(format!("ssf-room-list-{}", rand::random::<u64>()));
        let path = dir.join(SWITCH_FILE);
        let read = || ListSwitch::read(path.clone());
        let page = PageCaps::default();
        // Switched on, where its folder is not there yet.
        let switch = read();
        switch.heard(&page, true, 1);
        assert!(switch.on() && !read().on());
        std::fs::create_dir_all(&dir).unwrap();
        switch.heard(&page, true, 2);
        assert!(read().on(), "kept with the next word");

        // Switched off, where the file cannot be taken away: a folder stands
        // in for it.
        let kept = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        switch.heard(&page, false, 3);
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, kept).unwrap();
        assert!(!switch.on() && read().on(), "the next start would list it again");
        switch.heard(&page, false, 4);
        assert!(!read().on(), "off with the next word");

        // An off where the file could not be read at the start, and one after
        // an on that failed with its file in place.
        std::fs::write(&path, b"{").unwrap();
        read().heard(&page, false, 5);
        assert!(!path.exists());
        let switch = read();
        std::fs::create_dir(&path).unwrap();
        switch.heard(&page, true, 6);
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, br#"{"on":true}"#).unwrap();
        switch.heard(&page, false, 7);
        assert!(!path.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Every computer that stands now on the lists of the room of `lists_key`
    /// for `hours`.
    async fn read_list(dht: &Dht, lists_key: &[u8; 32], hours: Vec<u64>) -> Vec<Listed> {
        let lists = read_lists(dht, lists_key, hours).await;
        on_any(lists_key, lists.into_iter().map(|(_, entries)| entries).collect(), crate::chia_resolve::unix_now())
    }

    /// A client on the DHT `testnet`, which is this process's own.
    async fn client(testnet: &n0_mainline::Testnet) -> Dht {
        let mut builder = n0_mainline::DhtBuilder::default();
        builder.bootstrap(&testnet.bootstrap);
        let dht = builder.build().expect("a DHT client");
        assert!(matches!(dht.bootstrapped().await, Ok(true)));
        dht
    }

    /// Three computers on a DHT of this process's own: two that hold a room
    /// write its list at the same moment, and a newcomer with the room's key
    /// reads both. Whoever has another key finds nothing, nor does whoever
    /// looks for another room of the same key. The one that is switched off is
    /// off the list at once, and the other stays on it.
    #[tokio::test]
    async fn whoever_holds_a_room_is_found_by_its_key_with_nobody_named() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let (first, second, newcomer) = tokio::join!(client(&testnet), client(&testnet), client(&testnet));
        let (on, on_the_second) = (switched(true), switched(true));
        let [room, same_key, same_id] = [("home-a", [21; 32]), ("home-b", [21; 32]), ("home-a", [22; 32])].map(|(id, key)| lists_key(id, &key));
        let now = crate::chia_resolve::unix_now();
        let read = |room: [u8; 32]| {
            let newcomer = &newcomer;
            async move { read_list(newcomer, &room, hours_to_read(now)).await }
        };
        let nodes = |found: Vec<Listed>| {
            let mut nodes: Vec<[u8; 32]> = found.iter().map(|entry| entry.node).collect();
            nodes.sort();
            nodes
        };
        assert!(read(room).await.is_empty(), "nobody yet");

        let entry = |n: u16, here: bool| Listed { node: node(n), until: now + STAND, here, holds: true, off: false };
        let (a, b) = tokio::join!(
            write_list(&first, &on, &room, node(1), Some(entry(1, true)), now),
            write_list(&second, &on_the_second, &room, node(2), Some(entry(2, false)), now)
        );
        assert!(nodes(a.expect("the first writes")).contains(&node(1)) && nodes(b.expect("the second writes")).contains(&node(2)));
        let mut both = vec![node(1), node(2)];
        both.sort();
        let found = read(room).await;
        // Where the two writes crossed, the first is made again, and each
        // try counts a second over the last (RoomNote::merged; shared_note::leave
        // tries three times).
        let of_the_first = *found.iter().find(|entry| entry.node == node(1)).expect("the first is on the list");
        assert_eq!(Listed { until: now + STAND, ..of_the_first }, entry(1, true));
        assert!((now + STAND..=now + STAND + 2).contains(&of_the_first.until), "{of_the_first:?}");
        assert_eq!(nodes(found), both);
        assert!(read(same_key).await.is_empty() && read(same_id).await.is_empty(), "that is another room's list");

        // The first renews: still both.
        assert_eq!(write_list(&first, &on, &room, node(1), Some(entry(1, false)), now).await.map(nodes), Ok(both.clone()));
        assert_eq!(nodes(read(room).await), both);
        // And is switched off: only the second is left. Said twice, it is off.
        let left_a_mark = || on.wrote.lock().unwrap().get(&list_seal(&room, bucket_of(now))).map(|wrote| wrote.left.is_some());
        assert_eq!(left_a_mark(), Some(false));
        assert_eq!(write_list(&first, &on, &room, node(1), None, now).await.map(nodes), Ok(vec![node(2)]));
        assert_eq!((nodes(read(room).await), left_a_mark()), (vec![node(2)], Some(true)));
        assert_eq!(write_list(&first, &on, &room, node(1), None, now).await.map(nodes), Ok(vec![node(2)]));
        // The second renews: the mark that the first was taken off is still
        // there, and no node id of its.
        assert_eq!(write_list(&second, &on_the_second, &room, node(2), Some(entry(2, true)), now).await.map(nodes), Ok(vec![node(2)]));
        let public = list_signer(&room, bucket_of(now)).verifying_key().to_bytes();
        let stored = read_versions(&newcomer, &public, READ_WAIT).await.expect("the DHT answers").items;
        let newest = stored.first().and_then(|item| open_list(&list_seal(&room, bucket_of(now)), item.value())).expect("the list");
        assert!(newest.iter().any(|line| line.off && line.node == off_name(&room, &node(1))), "{newest:?}");
        assert!(newest.iter().all(|line| line.node != node(1)));
        // Switched on again, the first is on the list again.
        assert_eq!(write_list(&first, &on, &room, node(1), Some(entry(1, true)), now).await.map(nodes), Ok(both.clone()));
        assert_eq!((nodes(read(room).await), left_a_mark()), (both, Some(false)));

        // Switched off early in an hour, it goes off the list of the hour
        // before too, where its last entry stands.
        let (hour, room) = (bucket_of(now) + 10, [23u8; 32]);
        assert_eq!(write_list(&first, &on, &room, node(1), Some(entry(1, true)), hour * BUCKET_SECS - 60).await.map(nodes), Ok(vec![node(1)]));
        assert_eq!(nodes(read_list(&newcomer, &room, vec![hour - 1]).await), [node(1)]);
        assert_eq!(write_list(&first, &on, &room, node(1), None, hour * BUCKET_SECS + 60).await.map(nodes), Ok(vec![]));
        assert!(read_list(&newcomer, &room, vec![hour - 1]).await.is_empty());

        // Its clock was put back since it wrote itself in, by four minutes
        // over the full hour, or by a whole one: it goes off the later list as
        // well.
        for (room, back) in [([24u8; 32], 240), ([25u8; 32], 3600)] {
            let ahead = Listed { until: now + STAND + back, ..entry(1, true) };
            let written_at = hour * BUCKET_SECS + 120;
            write_list(&first, &on, &room, node(1), Some(ahead), written_at).await.expect("it is written");
            let lines = || {
                let newcomer = &newcomer;
                async move {
                    let public = list_signer(&room, hour).verifying_key().to_bytes();
                    let stored = read_versions(newcomer, &public, READ_WAIT).await.expect("the DHT answers").items;
                    stored.first().and_then(|item| open_list(&list_seal(&room, hour), item.value())).expect("the list")
                }
            };
            assert_eq!(lines().await, [ahead]);
            assert_eq!(write_list(&first, &on, &room, node(1), None, written_at - back).await.map(nodes), Ok(vec![]));
            let left = lines().await;
            assert!(left.len() == 1 && left[0].off && left[0].until > ahead.until, "{back} s: {left:?}");
        }
    }

    /// A holder online now, and newcomers on the same DHT whose clocks are
    /// wrong: each finds it, by its own clock's hours and those around.
    #[tokio::test]
    async fn a_newcomer_whose_clock_is_wrong_finds_the_list_on_the_dht() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let (holds, newcomer) = tokio::join!(client(&testnet), client(&testnet));
        let (on, now) = (switched(true), crate::chia_resolve::unix_now());
        let me = PublicKey::from_bytes(&node(99)).expect("a node id");
        let mine = Listed { node: node(1), until: now + STAND, here: true, holds: true, off: false };
        write_list(&holds, &on, &ROOM, node(1), Some(mine), now).await.expect("it is written");
        // One that found the list of an hour that is over looks on for the
        // latest, as from two hours behind.
        for (ahead, further) in [(0i64, None), (3 * 3600, Some(0)), (-3 * 3600, Some(0)), (7 * 3600, Some(FURTHER_AT_ONCE))] {
            let by_mine = now.saturating_add_signed(ahead);
            let start = Instant::now();
            let turn = Turn { seeking: Some(start), ..Turn::new(start) };
            let lists = look(&newcomer, &ROOM, by_mine, 0, further).await;
            let (found, by) = turn.heed(&lists, &ROOM, me, &[], by_mine, start);
            assert_eq!(found.iter().map(|entry| entry.node).collect::<Vec<_>>(), [node(1)], "{ahead} s ahead");
            assert!(by.is_some_and(|by| by.abs_diff(ahead) <= RENEW.as_secs() / 2 + 5), "{ahead} s ahead: {by:?}");
            // Known, it takes one look by their clock.
            let lists = look(&newcomer, &ROOM, by_mine, by.unwrap(), None).await;
            assert_eq!(turn.heed(&lists, &ROOM, me, &[], by_mine, start).0.len(), 1, "{ahead} s ahead");
        }
        // The list of an hour ago is there too: the latest one counts.
        let before = now - BUCKET_SECS;
        let mine = Listed { until: before + STAND, ..mine };
        write_list(&holds, &on, &ROOM, node(1), Some(mine), before).await.expect("it is written");
        let lists = look(&newcomer, &ROOM, now - 5 * BUCKET_SECS, 0, Some(0)).await;
        assert_eq!(lists.iter().map(|(hour, _)| *hour).collect::<Vec<_>>(), [bucket_of(now), bucket_of(before)]);
    }

    /// A room's list on which every read finds `there`, whatever was written:
    /// other computers go on writing what they read before.
    struct Crossed<'a> {
        note: RoomNote<'a>,
        there: Vec<Listed>,
    }

    impl SharedNote for Crossed<'_> {
        type Entry = Listed;
        fn open(&self, _: &[u8]) -> Option<Vec<Listed>> {
            Some(self.there.clone())
        }
        fn seal(&self, entries: &[Listed]) -> Vec<u8> {
            self.note.seal(entries)
        }
        fn standing(&self, versions: &[Version<Listed>], now: u64) -> Vec<Listed> {
            self.note.standing(versions, now)
        }
        fn merged(&self, versions: &[Version<Listed>], now: u64) -> Result<Option<Vec<Listed>>, String> {
            self.note.merged(versions, now)
        }
        fn writes(&self, entries: &[Listed]) {
            self.note.writes(entries);
        }
        fn settled(&self, versions: &[Version<Listed>], now: u64) -> bool {
            self.note.settled(versions, now)
        }
        fn counts_unread(&self) -> bool {
            self.note.counts_unread()
        }
    }

    #[tokio::test]
    async fn a_mark_counts_once_it_was_read_back_and_an_entry_is_written_again_anyway() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let dht = client(&testnet).await;
        let (on, off) = (switched(true), switched(false));
        let mine = Listed { until: crate::chia_resolve::unix_now() + STAND, ..holder(1, 0) };
        let writes = |note, there| {
            let dht = &dht;
            async move { shared_note::leave(dht, &list_signer(&ROOM, 1), &Crossed { note, there }, READ_WAIT).await }
        };
        let left = writes(note(1, Some(mine), &on), vec![]).await.expect("its last write counts");
        assert!(left.len() == 1 && left[0].node == mine.node && left[0].until >= mine.until);
        assert!(writes(note(1, None, &off), vec![mine]).await.is_err());
    }

    /// A few lists are written at a time and the others wait. The player
    /// switches the list off meanwhile: a write that had its entry ready
    /// takes the computer off instead, or writes nothing where it is not on
    /// the list.
    #[tokio::test]
    async fn an_entry_that_waited_its_turn_is_not_written_once_the_switch_is_off() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let dht = client(&testnet).await;
        let (switch, writes) = (switched(true), Semaphore::new(1));
        let (was_on, new_to, says) = ([31u8; 32], [32u8; 32], Some((true, true)));
        let on_list = |room: [u8; 32]| {
            let dht = &dht;
            async move { read_list(dht, &room, hours_to_read(crate::chia_resolve::unix_now())).await.len() }
        };
        let (wrote, found) = write_in_turn(&dht, &writes, &switch, &was_on, node(1), says).await;
        assert_eq!((wrote, found.map(|found| found.len())), (says, Ok(1)));
        assert_eq!((on_list(was_on).await, on_list(new_to).await), (1, 0));

        let other_rooms = writes.acquire().await.unwrap();
        let (one, two, ()) = tokio::join!(
            write_in_turn(&dht, &writes, &switch, &was_on, node(1), says),
            write_in_turn(&dht, &writes, &switch, &new_to, node(1), says),
            async {
                // Both have their entry ready when it is switched off.
                tokio::time::sleep(Duration::from_millis(50)).await;
                switch.state.lock().unwrap().on = false;
                drop(other_rooms);
            }
        );
        assert_eq!([one.0, two.0], [None, None]);
        assert!(one.1.is_ok() && two.1.is_ok());
        assert_eq!((on_list(was_on).await, on_list(new_to).await), (0, 0));
    }
}
