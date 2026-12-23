//! 🤝 A room's list: the computers that hold it and are online now, so that
//! no computer has to be its host.
//!
//! The owner's rule (2026-12-23): "we shouldn't have a "host" for the welcome
//! room ... every player that is online should act as a host for the rooms
//! they have visited." The second half has been so since #438: every computer
//! that loaded a room keeps it and serves it, and the room's doc names them
//! (src/roomHolders.ts). But a newcomer reads that only once they are in the
//! room. Until then they knew the computers their pass names, and the pass to
//! the welcome room, which ships in the game, names one.
//!
//! So each room has a **list** on the BitTorrent Mainline DHT, where whoever
//! has the room's key finds it with no server and no coin:
//!
//! - It is one stored item (BEP 44) per room and hour. The key that signs it
//!   and the key that seals it are worked out from the room's key and the hour
//!   ([`list_signer`], [`list_seal`]), so every computer that holds the room
//!   writes the one item, each keeping what the others left (shared_note.rs).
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
//!   list and dials a few at random ([`picks`]): those with the room open
//!   first, then the others that hold it, then those that are waiting for it
//!   as well. Each is dialed by its node id, with the DHT knock
//!   (dht_knock.rs), as any member of the room is. It goes on, with others,
//!   until it is linked and has the room's state. Once it does, it lists
//!   itself, and the next newcomer may pick it.
//! - **A computer with the room open and few links** ([`crate::D_LOW`]) dials
//!   two listed ones it has no link with whenever it renews its entry, so that
//!   a room with no centre does not stay in two parts.
//!
//! What a random pick does for the load: a simulation of 30 newcomers an hour
//! (45 minutes each, a third of the router pairs closed) has a typical
//! computer helping two or three of them an hour and the busiest ten, where
//! one named computer helped every one.
//!
//! Who can see what: whoever holds the room's key reads the list, so for a
//! private room its members, and for the welcome room, whose key ships in the
//! game, anyone. It says which computers are online now and hold the room, by
//! node id (a node publishes its addresses under it, unless `SSF_NO_DHT=1`).
//! The DHT's nodes see an item they cannot read, and the address that wrote
//! it. Entries are not signed one by one: whoever has the room's key can write
//! any node id into the list, or fill it with made-up ones. An entry is only a
//! route, though: iroh connects by key, so nobody can answer for another
//! computer, and what a room's state is worth is settled as for any member
//! (roomHolders.ts). The one switch "List my computer in the rooms it holds"
//! keeps a computer off every list ([`ListSwitch`]); it still reads them.
//!
//! Off with the DHT (`SSF_NO_DHT=1`) and with the knock (`SSF_DHT_KNOCK=0`):
//! a computer that opens toward nobody is no way in for most.
#![cfg(feature = "chia-read")]

use std::collections::HashMap;
use std::path::PathBuf;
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

/// The layout: this byte, the count, then per entry the node id (32 bytes),
/// the unix second it stands until (4, big-endian) and the flags.
const LIST_VERSION: u8 = 1;
const ENTRY_LEN: usize = 32 + 4 + 1;
const FLAG_HERE: u8 = 1;
const FLAG_HOLDS: u8 = 2;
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
/// Computers dialed from the first read, and from each one after it.
const PICKS_FIRST: usize = 3;
const PICKS_NEXT: usize = 2;
/// Dials toward listed computers that run at once for one room, at most.
const DIALS_AT_ONCE: usize = 8;
/// A computer that was dialed is not picked again for this long, a little
/// more than such a dial lasts.
const TRIED_FOR: Duration = Duration::from_secs(5 * 60);
/// Listed computers a member with few links dials at each renewal.
const PICKS_BRIDGE: usize = 2;
/// How long a page waits for its room before its computer lists itself as
/// waiting: most have the room by then, and are listed as holding it.
const WAITING_AFTER: Duration = Duration::from_secs(20);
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
/// this computer's copy for the room, so it is no holder to list.
const FILED_FOR: Duration = Duration::from_secs(30 * 24 * 3600);

/// One computer on a room's list.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Listed {
    pub(crate) node: [u8; 32],
    /// The unix second it stands until, by the clock of who wrote it.
    pub(crate) until: u64,
    /// A page has the room open there now.
    pub(crate) here: bool,
    /// It holds the room's state. One that does not is waiting for it.
    pub(crate) holds: bool,
}

impl Listed {
    /// Does it stand at `now`? Not once its time is up, nor when it claims
    /// more than twice [`STANDS`] ahead, which no clock near ours writes.
    fn stands(&self, now: u64) -> bool {
        self.until > now && self.until <= now + 2 * STANDS.as_secs()
    }

    /// Has it had its place for [`TURN`] at `now`?
    fn had_its_turn(&self, now: u64) -> bool {
        self.until + TURN.as_secs() <= now + STANDS.as_secs()
    }
}

/// A key worked out from the room's key and the hour, for one use.
fn derived(context: &str, room_key: &[u8; 32], hour: u64) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new_derive_key(context);
    hasher.update(room_key);
    hasher.update(&hour.to_le_bytes());
    *hasher.finalize().as_bytes()
}

/// The key that signs the list of the room of `room_key` for the hour `hour`.
/// Its public half is where the list is found, and says nothing of the room
/// to someone without the room's key.
pub(crate) fn list_signer(room_key: &[u8; 32], hour: u64) -> SigningKey {
    SigningKey::from_bytes(&derived("StarStationFurlong 2026-12-23 DHT room list signer v1", room_key, hour))
}

/// The key the same list is sealed with.
pub(crate) fn list_seal(room_key: &[u8; 32], hour: u64) -> [u8; 32] {
    derived("StarStationFurlong 2026-12-23 DHT room list seal v1", room_key, hour)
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

/// `entries` as the item's value.
pub(crate) fn seal_list(key: &[u8; 32], entries: &[Listed]) -> Vec<u8> {
    let entries = &entries[..entries.len().min(LIST_MAX)];
    let mut plain = Vec::with_capacity(2 + entries.len() * ENTRY_LEN);
    plain.push(LIST_VERSION);
    plain.push(entries.len() as u8);
    for entry in entries {
        plain.extend_from_slice(&entry.node);
        plain.extend_from_slice(&u32::try_from(entry.until).unwrap_or(u32::MAX).to_be_bytes());
        plain.push(if entry.here { FLAG_HERE } else { 0 } | if entry.holds { FLAG_HOLDS } else { 0 });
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
            })
            .collect(),
    )
}

/// The entries that stand at `now` among all of `entries`, one per computer:
/// the one that stands longest, which is the one it wrote last.
fn standing(entries: impl IntoIterator<Item = Listed>, now: u64) -> Vec<Listed> {
    let mut out: Vec<Listed> = Vec::new();
    for entry in entries.into_iter().filter(|entry| entry.stands(now)) {
        match out.iter_mut().find(|kept| kept.node == entry.node) {
            Some(kept) if kept.until < entry.until => *kept = entry,
            Some(_) => {}
            None => out.push(entry),
        }
    }
    out
}

/// The list with `mine` on it, where `others` are the other computers that
/// stand on it; `None` where the list is full and it is nobody's turn to go.
///
/// Who gives way on a full list: a computer that is only waiting for the
/// room, to one that holds it, at once; otherwise the one whose entry was
/// written longest ago, once it has had its place for [`TURN`], and a holder
/// never to one that is waiting. So in a room with more computers online than
/// the list has places they take turns, and the list is written at most
/// [`LIST_MAX`] times in [`TURN`] however many there are.
///
/// An entry may not stand longer from now than one written now: one from a
/// clock that runs ahead ages from here on like the others, instead of
/// keeping its place past its turn.
pub(crate) fn joined(mut others: Vec<Listed>, mine: Listed, now: u64) -> Option<Vec<Listed>> {
    for entry in &mut others {
        entry.until = entry.until.min(now + STANDS.as_secs());
    }
    // Those that go first at the end: the waiting ones, then the oldest.
    others.sort_by_key(|entry| (!entry.holds, std::cmp::Reverse(entry.until)));
    // Two versions taken together can hold more than one list does.
    others.truncate(LIST_MAX);
    if others.len() == LIST_MAX {
        let last = others.last().expect("a full list");
        let gives_way = match (mine.holds, last.holds) {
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

/// A room's list as this computer leaves it: with its entry, or without one
/// when its player switched it off.
struct RoomNote {
    key: [u8; 32],
    me: [u8; 32],
    mine: Option<Listed>,
}

impl SharedNote for RoomNote {
    type Entry = Listed;

    fn open(&self, value: &[u8]) -> Option<Vec<Listed>> {
        open_list(&self.key, value)
    }

    fn seal(&self, entries: &[Listed]) -> Vec<u8> {
        seal_list(&self.key, entries)
    }

    fn standing(&self, versions: &[Version<Listed>], now: u64) -> Vec<Listed> {
        standing(versions.iter().flat_map(|(_, entries)| entries.iter().copied()), now)
    }

    fn merged(&self, standing: Vec<Listed>, now: u64) -> Option<Vec<Listed>> {
        let on_it = standing.iter().any(|entry| entry.node == self.me);
        let others = standing.into_iter().filter(|entry| entry.node != self.me).collect();
        match self.mine {
            Some(mine) => joined(others, mine, now),
            None => on_it.then_some(others),
        }
    }

    /// One newest version, with this computer's entry in it as written now.
    /// Another computer whose clock runs behind may have shortened it
    /// ([`joined`]); an entry shorter by more than that is an old one, read
    /// back because the write landed nowhere.
    fn settled(&self, versions: &[Version<Listed>], _now: u64) -> bool {
        shared_note::newest(versions).is_some_and(|newest| {
            let found = newest.iter().find(|entry| entry.node == self.me);
            match (self.mine, found) {
                (Some(mine), Some(found)) => {
                    (found.here, found.holds) == (mine.here, mine.holds) && found.until + TURN.as_secs() >= mine.until
                }
                (None, None) => true,
                _ => false,
            }
        })
    }
}

/// Every computer that stands now on the lists of the room of `room_key` for
/// `hours`, as far as the DHT answered in time.
async fn read_list(dht: &Dht, room_key: &[u8; 32], hours: Vec<u64>) -> Vec<Listed> {
    let reads = hours.into_iter().map(|hour| async move {
        let public = list_signer(room_key, hour).verifying_key().to_bytes();
        let key = list_seal(room_key, hour);
        let read = read_versions(dht, &public, READ_WAIT).await;
        read.into_iter().flat_map(|read| read.items).filter_map(move |item| open_list(&key, item.value())).flatten().collect::<Vec<_>>()
    });
    let found = n0_future::join_all(reads).await;
    standing(found.into_iter().flatten(), crate::chia_resolve::unix_now())
}

/// Write `mine` into the list of the room of `room_key` for the hour of `now`;
/// or, with none, take this computer off every list of the room it may stand
/// on then. The computers that stand on that hour's list since.
async fn write_list(dht: &Dht, room_key: &[u8; 32], me: [u8; 32], mine: Option<Listed>, now: u64) -> Result<Vec<Listed>, String> {
    let leave = |hour| async move {
        let note = RoomNote { key: list_seal(room_key, hour), me, mine };
        shared_note::leave(dht, &list_signer(room_key, hour), &note, READ_WAIT).await
    };
    if mine.is_none() {
        for hour in hours_standing(now).into_iter().skip(1) {
            leave(hour).await?;
        }
    }
    leave(bucket_of(now)).await
}

/// Up to `want` of the computers `found` on a list to dial, none that `skip`
/// names: first those that hold the room and have it open, then the others
/// that hold it, then those that are waiting for it, at random among equals.
/// With `here_only`, those that have it open alone.
pub(crate) fn picks(found: &[Listed], want: usize, here_only: bool, skip: impl Fn(&PublicKey) -> bool, rng: &mut impl Rng) -> Vec<PublicKey> {
    let mut able: Vec<(&Listed, PublicKey)> = found
        .iter()
        .filter(|entry| entry.here || !here_only)
        .filter_map(|entry| Some((entry, PublicKey::from_bytes(&entry.node).ok()?)))
        .filter(|(_, node)| !skip(node))
        .collect();
    able.shuffle(rng);
    able.sort_by_key(|(entry, _)| (!entry.holds, !entry.here));
    able.into_iter().take(want).map(|(_, node)| node).collect()
}

/// What a room's doc says of this computer's copy.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Copy {
    /// The room's own state is in it: an owner and a name on record
    /// (src/roomHolders.ts `roomStateIn`).
    state: bool,
    /// When the record that names this computer as a holder was filed last,
    /// unix seconds (`coHostNodes`, the same file).
    filed_at: Option<u64>,
}

impl Copy {
    /// Does this computer hold the room, as a newcomer's game counts it?
    fn holds(&self, now: u64) -> bool {
        self.state && self.filed_at.is_some_and(|at| now < at + FILED_FOR.as_secs())
    }
}

/// Read [`Copy`] of `doc` for the computer whose node id is `me`.
fn copy_of(doc: &yrs::Doc, me: &str) -> Copy {
    use yrs::{Any, Map, Out, ReadTxn, Transact};
    let txn = doc.transact();
    let state = txn.get_map("roomInfo").is_some_and(|info| {
        matches!(info.get(&txn, "owner"), Some(Out::Any(Any::String(owner))) if !owner.is_empty()) && info.get(&txn, "name").is_some()
    });
    let filed_at = txn.get_map("coHostNodes").and_then(|filed| {
        filed
            .iter(&txn)
            .filter_map(|(_, record)| {
                let Out::Any(Any::Map(record)) = record else { return None };
                matches!(record.get("node"), Some(Any::String(node)) if **node == *me).then_some(())?;
                match record.get("at") {
                    Some(Any::Number(at)) if *at > 0.0 => Some((*at / 1000.0) as u64),
                    Some(Any::BigInt(at)) => u64::try_from(*at / 1000).ok(),
                    _ => None,
                }
            })
            .max()
    });
    Copy { state, filed_at }
}

// ── The switch ───────────────────────────────────────────────────────────────

/// The player's one switch "List my computer in the rooms it holds", as the
/// page last told it (src/roomHolders.ts `LIST_COMPUTER_KEY`), kept beside the
/// rooms so that it holds from the node's next start on.
pub(crate) const SWITCH_FILE: &str = "room_list.json";

#[derive(Serialize, Deserialize)]
struct SwitchFile {
    on: bool,
}

/// The switch as the node knows it. The page has it and says it with every
/// room's cap (chia_rooms.rs). Until a page has said so once, and with a file
/// that cannot be read, it is off: a player who switched it off on a page
/// this node has not heard from is not listed meanwhile.
pub struct ListSwitch {
    path: PathBuf,
    /// The switch, and the cap number it came with ([`ListSwitch::heard`]).
    state: Mutex<(bool, u64)>,
}

impl ListSwitch {
    /// The switch kept at `path`.
    pub(crate) fn read(path: PathBuf) -> Self {
        let on = match std::fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<SwitchFile>(&bytes) {
                Ok(file) => file.on,
                Err(e) => {
                    eprintln!("🤝 Room list: {} cannot be read ({e}); this computer is not listed until a page says so again", path.display());
                    false
                }
            },
            Err(_) => false,
        };
        Self { path, state: Mutex::new((on, 0)) }
    }

    /// Is this computer listed in the rooms it holds?
    pub(crate) fn on(&self) -> bool {
        self.state.lock().unwrap().0
    }

    /// The page said the switch is `on`, with its cap number `seq`. Caps ride
    /// streams of their own and may land out of order: one older than the
    /// last that was heard changes nothing.
    pub(crate) fn heard(&self, on: bool, seq: u64) {
        let mut state = self.state.lock().unwrap();
        if seq < state.1 {
            return;
        }
        let changed = state.0 != on || !self.path.exists();
        *state = (on, seq);
        if !changed {
            return;
        }
        println!("🤝 Room list: this computer is {}", if on { "listed in the rooms it holds" } else { "not listed in the rooms it holds" });
        let bytes = serde_json::to_vec(&SwitchFile { on }).expect("a switch");
        if let Err(e) = crate::private_file::write_private(&self.path, &bytes) {
            eprintln!("🤝 Room list: the switch could not be kept ({e}); it holds until the node stops");
        }
    }
}

// ── The loop ─────────────────────────────────────────────────────────────────

/// Wakes the loop early: a page handed over a room's key, or the switch.
static NUDGE: LazyLock<Notify> = LazyLock::new(Notify::new);

pub(crate) fn nudge() {
    NUDGE.notify_one();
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
    /// An entry of this computer may stand on the list: one written since the
    /// node's start, or before it.
    may_stand: bool,
    /// A write is under way.
    writing: bool,
    /// The last write failed, and the next one waits until then.
    rests_until: Option<Instant>,
    /// Since when a page has had the room open with no way in.
    seeking: Option<Instant>,
    next_look: Instant,
    /// A read is under way.
    looking: bool,
    /// The computers dialed from the list, and when.
    tried: HashMap<PublicKey, Instant>,
    copy: Copy,
}

impl Turn {
    fn new(now: Instant) -> Self {
        Self {
            next_write: now + FIRST_WITHIN.mul_f64(rand::thread_rng().gen()),
            written: None,
            on_it: false,
            may_stand: true,
            writing: false,
            rests_until: None,
            seeking: None,
            next_look: now,
            looking: false,
            tried: HashMap::new(),
            copy: Copy::default(),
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

    /// How long after a read of the list at `now` a page with still no way in
    /// has it read again; `others`: another computer stood on it.
    ///
    /// A computer that `holds` the room need not look for long. Alone on the
    /// list, it looks once more, for one that came at the same moment: whoever
    /// comes later finds it there. A game with passes to twenty rooms nobody
    /// is in would otherwise read twenty lists every half minute.
    fn look_again(&self, others: bool, holds: bool, now: Instant) -> Duration {
        let waited = now.saturating_duration_since(self.seeking.unwrap_or(now));
        let soon_for = if holds && !others { LOOK_SOON } else { LOOK_SOON_FOR };
        if waited < soon_for {
            LOOK_SOON
        } else if holds {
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
        let Some(on_it) = on_it else {
            // Some of it may have been written all the same.
            self.may_stand |= wrote.is_some();
            self.rests_until = Some(now + RETRY);
            return;
        };
        self.rests_until = None;
        self.next_write = now + RENEW.mul_f64(rand::thread_rng().gen_range(0.9..1.1));
        (self.written, self.on_it, self.may_stand) = (wrote, on_it, on_it);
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
}

/// One room this computer has, as one pass of the loop finds it.
struct Held {
    id: String,
    key: [u8; 32],
    /// A page has it open.
    here: bool,
    links: usize,
    doc: yrs::Doc,
}

/// The rooms this computer serves and has the key of.
fn held_rooms(hub: &SharedHub) -> Vec<Held> {
    let keys: HashMap<String, [u8; 32]> = hub.chia_rooms.lock().unwrap().iter().map(|(id, cap)| (id.clone(), cap.room_key)).collect();
    let rooms = hub.rooms.lock().unwrap();
    rooms
        .iter()
        .filter(|(_, room)| room.served)
        .filter_map(|(id, room)| {
            Some(Held {
                id: id.clone(),
                key: *keys.get(id)?,
                here: !room.local_connections.is_empty(),
                links: room.remote_peers.len(),
                doc: room.doc.clone(),
            })
        })
        .collect()
}

/// What a task of the loop did for a room, and the computers it found on the
/// room's list: a write reads it too.
struct Done {
    room: String,
    did: Did,
    found: Result<Vec<Listed>, String>,
}

enum Did {
    Looked,
    /// Wrote this computer's entry, as its two flags; `None`: took it off.
    Wrote(Option<(bool, bool)>),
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
                        turns.values_mut().for_each(|turn| (turn.writing, turn.looking) = (false, false));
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
    let mut rooms = held_rooms(hub);
    turns.retain(|id, _| rooms.iter().any(|room| room.id == *id));
    rooms.sort_by_key(|room| {
        let filed_at = turns.get(&room.id).and_then(|turn| turn.copy.filed_at);
        std::cmp::Reverse((room.here, crate::chia_rooms::is_bundled_room_key(&room.key), filed_at))
    });
    for (place, room) in rooms.into_iter().enumerate() {
        let now = Instant::now();
        let turn = turns.entry(room.id.clone()).or_insert_with(|| Turn::new(now));
        // A room nobody has open is looked into only when its entry is due.
        if room.here || now >= turn.next_write {
            let (doc, me) = (room.doc, me.to_string());
            turn.copy = crate::off_runtime(move || copy_of(&doc, &me)).await.unwrap_or_default();
        }
        let unix_now = crate::chia_resolve::unix_now();
        let holds = turn.copy.holds(unix_now);

        // The way in.
        if !room.here || (room.links > 0 && turn.copy.state) {
            turn.seeking = None;
        } else if turn.seeking.is_none() {
            turn.seeking = Some(now);
            turn.next_look = now;
        }
        if turn.seeking.is_some() && now >= turn.next_look && !turn.looking {
            turn.looking = true;
            let (dht, id) = (dht.clone(), room.id.clone());
            tasks.spawn(async move { Done { room: id, did: Did::Looked, found: Ok(read_list(&dht, &room.key, hours_to_read(unix_now)).await) } });
        }

        // This computer's entry; with the switch off, off every list it may
        // stand on, at once.
        let due = if on && place < MAX_ROOMS { turn.due(room.here, holds, now) } else { None };
        let leaves = !on && turn.may_stand && turn.may_write(now);
        if due.is_some() || leaves {
            turn.writing = true;
            let (dht, writes) = (dht.clone(), writes.clone());
            tasks.spawn(async move {
                let _turn = writes.acquire_owned().await;
                let now = crate::chia_resolve::unix_now();
                let mine = due.map(|(here, holds)| Listed { node: *me.as_bytes(), until: now + STANDS.as_secs(), here, holds });
                let found = write_list(&dht, &room.key, *me.as_bytes(), mine, now).await;
                Done { room: room.id, did: Did::Wrote(due), found }
            });
        }
    }
}

/// A read or a write ended: note it for its room, then dial some of the
/// computers it found on the list.
fn note_done(hub: &SharedHub, endpoint: &IrohEndpoint, turns: &mut HashMap<String, Turn>, done: Done) {
    let Done { room, did, found } = done;
    let Some(turn) = turns.get_mut(&room) else { return };
    let (me, now) = (*endpoint.id().as_bytes(), Instant::now());
    match did {
        Did::Looked => {
            let holds = turn.copy.holds(crate::chia_resolve::unix_now());
            let others = found.as_ref().is_ok_and(|found| found.iter().any(|entry| entry.node != me));
            turn.looking = false;
            turn.next_look = now + turn.look_again(others, holds, now);
        }
        Did::Wrote(wrote) => {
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
        }
    }
    dial_some(hub, endpoint, turn, &room, &found.unwrap_or_default());
}

/// Dial some of the computers `found` on the list of `room`, where it wants a
/// way in or another link.
fn dial_some(hub: &SharedHub, endpoint: &IrohEndpoint, turn: &mut Turn, room: &str, found: &[Listed]) {
    let now = Instant::now();
    let me = endpoint.id();
    turn.tried.retain(|_, at| now < *at + TRIED_FOR);
    let (linked, here): (Vec<PublicKey>, bool) = match hub.rooms.lock().unwrap().get(room) {
        Some(room) => (room.remote_peers.keys().copied().collect(), !room.local_connections.is_empty()),
        None => return,
    };
    if !here {
        return;
    }
    let mut dialing = hub.dialing.lock().unwrap();
    let running = turn.tried.keys().filter(|node| dialing.contains(*node)).count();
    let seeking = turn.seeking.is_some();
    let want = match (seeking, turn.tried.is_empty()) {
        (true, true) => PICKS_FIRST,
        (true, false) => PICKS_NEXT,
        (false, _) if linked.len() < crate::D_LOW => PICKS_BRIDGE,
        _ => 0,
    }
    .min(DIALS_AT_ONCE.saturating_sub(running));
    let skip = |node: &PublicKey| *node == me || linked.contains(node) || dialing.contains(node) || turn.tried.contains_key(node);
    let picked = picks(found, want, !seeking, skip, &mut rand::thread_rng());
    if picked.is_empty() {
        return;
    }
    println!("🤝 Room list: room {room}: {} computer(s) on the list; dialing {}", found.len(), picked.len());
    for node in picked {
        turn.tried.insert(node, now);
        dialing.insert(node);
        tokio::spawn(dial(hub.clone(), endpoint.clone(), room.to_string(), node));
    }
}

/// Dial `node` for `room`, by its id alone: its addresses come from the DHT,
/// and it is knocked on there. The caller made the claim (`hub.dialing`).
/// Where nothing answers the dial ends: the list has others, so nothing of
/// Chia is read or written for one of them.
async fn dial(hub: SharedHub, endpoint: IrohEndpoint, room: String, node: PublicKey) {
    let relays = hub.configured_relays.clone();
    crate::dial_peer_inner(hub.clone(), endpoint, room, node, node.to_string(), relays, Vec::new(), crate::TIER_UNVETTED, None, true).await;
    crate::release_dial(&hub, node);
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;

    const NOW: u64 = 1_800_000_000;
    const STAND: u64 = STANDS.as_secs();

    fn node(n: u16) -> [u8; 32] {
        let mut seed = [7u8; 32];
        seed[..2].copy_from_slice(&n.to_le_bytes());
        *SecretKey::from_bytes(&seed).public().as_bytes()
    }

    /// The entry of computer `n`, written `ago` seconds before [`NOW`].
    fn written(n: u16, ago: u64, here: bool, holds: bool) -> Listed {
        Listed { node: node(n), until: NOW + STAND - ago, here, holds }
    }

    fn holder(n: u16, ago: u64) -> Listed {
        written(n, ago, false, true)
    }

    #[test]
    fn a_list_opens_with_its_own_key_only_and_holds_what_was_sealed() {
        let key = list_seal(&[1u8; 32], 500_000);
        let entries: Vec<Listed> = (0..LIST_MAX as u16).map(|n| written(n, n.into(), n % 2 == 0, n % 3 == 0)).collect();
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
        assert!(!Listed { until: NOW + 2 * STAND + 1, ..holder(1, 0) }.stands(NOW), "no clock near ours writes that");
        // Of a computer's entries in several versions the last written counts.
        let twice = standing([written(1, 600, false, true), written(1, 5, true, true), holder(2, 30), holder(3, STAND)], NOW);
        assert_eq!(twice, [written(1, 5, true, true), holder(2, 30)]);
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
        let mut waiting = fresh;
        waiting[5] = written(5, 1, true, false);
        let list = joined(waiting.clone(), mine, NOW).expect("the waiting one gives way");
        assert!(!list.iter().any(|entry| entry.node == node(5)) && list.contains(&mine));
        let old: Vec<Listed> = (0..LIST_MAX as u16).map(|n| holder(n, turn + 60)).collect();
        assert_eq!(joined(old, written(99, 0, true, false), NOW), None);
        assert_eq!(joined(waiting, written(99, 0, true, false), NOW), None, "nor a waiting one's that has not had its turn");

        // An entry from a clock that runs ahead is brought back to now, so it
        // ages from here on; and two versions together may be over the limit.
        let ahead = Listed { until: NOW + 2 * STAND, ..holder(1, 0) };
        assert_eq!(joined(vec![ahead], mine, NOW), Some(vec![holder(1, 0), mine]));
        let many: Vec<Listed> = (0..2 * LIST_MAX as u16).map(|n| holder(n, turn + u64::from(n))).collect();
        let list = joined(many, mine, NOW).expect("the oldest give way");
        assert_eq!(list.len(), LIST_MAX);
        assert!((0..LIST_MAX as u16 - 1).all(|n| list.iter().any(|entry| entry.node == node(n))), "the ones written last stay");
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
        for _ in 0..20 {
            let mut all = picks(&found, 9, false, |_| false, &mut rng);
            assert_eq!((all[0], all[3]), (key(4), key(1)), "open and held first, waiting last");
            all.sort();
            let mut four = vec![key(1), key(2), key(3), key(4)];
            four.sort();
            assert_eq!(all, four);
        }
        assert_eq!(picks(&found, 1, false, |node| *node == key(4) || *node == key(2), &mut rng), [key(3)]);
        // A member that wants another link: those that have the room open alone.
        assert_eq!(picks(&found, 9, true, |_| false, &mut rng), [key(4), key(1)]);
        assert!(picks(&found, 0, false, |_| false, &mut rng).is_empty());
        // Twenty in the room, three picks: over 200 newcomers everyone gets
        // some, and nobody gets all.
        let room: Vec<Listed> = (0..20).map(|n| written(n, 0, true, true)).collect();
        let mut sent: HashMap<PublicKey, usize> = HashMap::new();
        for _ in 0..200 {
            for node in picks(&room, PICKS_FIRST, false, |_| false, &mut rng) {
                *sent.entry(node).or_default() += 1;
            }
        }
        assert_eq!(sent.values().sum::<usize>(), 600);
        assert_eq!(sent.len(), 20);
        assert!(sent.values().all(|n| *n < 80), "{sent:?}");
    }

    #[test]
    fn a_computer_holds_a_room_whose_state_and_its_own_record_are_in_the_doc() {
        use yrs::{Any, Map, Transact};
        let me = SecretKey::from_bytes(&[3u8; 32]).public().to_string();
        let doc = yrs::Doc::new();
        assert_eq!(copy_of(&doc, &me), Copy::default(), "a room that was only registered");
        let info = doc.get_or_insert_map("roomInfo");
        let filed = doc.get_or_insert_map("coHostNodes");
        info.insert(&mut doc.transact_mut(), "owner", "somebody");
        assert!(!copy_of(&doc, &me).state, "an owner and no name yet");
        info.insert(&mut doc.transact_mut(), "name", "SSF-WELCOME");
        assert_eq!(copy_of(&doc, &me), Copy { state: true, filed_at: None });
        assert!(!copy_of(&doc, &me).holds(NOW), "no record names it: its copy counts for nobody");
        // Records as the page files them, `at` in milliseconds: another
        // computer's, then this one's under two identities.
        let record = |node: &str, at: f64| Any::from(HashMap::from([("node".to_string(), Any::from(node)), ("at".to_string(), Any::from(at))]));
        filed.insert(&mut doc.transact_mut(), "a", record(&"0".repeat(64), NOW as f64 * 1000.0));
        filed.insert(&mut doc.transact_mut(), "junk", "not a record");
        assert_eq!(copy_of(&doc, &me).filed_at, None);
        filed.insert(&mut doc.transact_mut(), "b", record(&me, (NOW - 500) as f64 * 1000.0));
        filed.insert(&mut doc.transact_mut(), "c", record(&me, (NOW - 900) as f64 * 1000.0));
        let copy = copy_of(&doc, &me);
        assert_eq!(copy, Copy { state: true, filed_at: Some(NOW - 500) });
        assert!(copy.holds(NOW) && copy.holds(NOW - 500 + FILED_FOR.as_secs() - 1));
        assert!(!copy.holds(NOW - 500 + FILED_FOR.as_secs()), "thirty days after the last visit it is no holder");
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
        let mut turn = Turn::new(start);
        assert!(turn.may_stand, "one written before the node's start may stand");
        turn.writing = true;
        turn.note_write(Some((true, true)), None, at(100));
        assert!(turn.may_stand && turn.written.is_none(), "it may have been written all the same");
        assert_eq!(turn.due(true, true, at(159)), None, "it rests, though the entry would say more than what stands");
        assert_eq!(turn.due(true, true, at(160)), Some((true, true)));
        turn.writing = true;
        turn.note_write(Some((true, true)), Some(true), at(170));
        assert!(turn.may_write(at(170)) && turn.may_stand);
        assert!(turn.next_write >= at(170 + 540) && turn.next_write <= at(170 + 660), "ten minutes on, give or take one");
        // A full list has no place for it: nothing of it stands there.
        turn.note_write(Some((true, true)), Some(false), at(800));
        assert_eq!((turn.may_stand, turn.says()), (false, "the list is full; this computer waits for its turn"));
        // The switch: taken off, it stands nowhere, and is not written again.
        turn.note_write(None, Some(false), at(900));
        assert_eq!((turn.may_stand, turn.written, turn.says()), (false, None, "this computer is off the list"));
        // A take-off that failed is tried again too.
        turn.may_stand = true;
        turn.note_write(None, None, at(1000));
        assert!(turn.may_stand && !turn.may_write(at(1059)) && turn.may_write(at(1060)));
    }

    #[test]
    fn a_page_with_no_way_in_has_the_list_read_often_and_then_less_so() {
        let start = Instant::now();
        let mut turn = Turn::new(start);
        turn.seeking = Some(start);
        // `others`: another computer stands on the list; `holds`: this one
        // holds the room.
        let wait = |others: bool, holds: bool, secs: u64| turn.look_again(others, holds, start + Duration::from_secs(secs));
        // A newcomer: every half minute, and after five every minute.
        assert_eq!([wait(false, false, 0), wait(false, false, 299), wait(true, false, 299)], [LOOK_SOON; 3]);
        assert_eq!([wait(false, false, 300), wait(true, false, 300)], [LOOK_LATER; 2]);
        // One that holds the room and is alone on its list looks twice; with
        // others there to dial it goes on for five minutes.
        assert_eq!([wait(false, true, 0), wait(false, true, 30)], [LOOK_SOON, RENEW]);
        assert_eq!([wait(true, true, 30), wait(true, true, 299), wait(true, true, 300)], [LOOK_SOON, LOOK_SOON, RENEW]);
    }

    #[test]
    fn the_switch_is_off_until_a_page_says_on_and_a_late_cap_changes_nothing() {
        let dir = std::env::temp_dir().join(format!("ssf-room-list-{}", rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SWITCH_FILE);
        let read = || ListSwitch::read(path.clone());
        let switch = read();
        assert!(!switch.on(), "no page has said anything yet");
        switch.heard(true, 100);
        assert!(switch.on() && read().on(), "kept for the next start");
        switch.heard(false, 102);
        switch.heard(true, 101);
        assert!(!switch.on() && !read().on(), "a cap that left earlier and lands later is not the last word");
        switch.heard(true, 102);
        assert!(switch.on(), "a page that sends no numbers is heard");
        std::fs::write(&path, b"{").unwrap();
        assert!(!read().on(), "a file that cannot be read is off");
        // An off is kept from the first time it is said.
        std::fs::remove_file(&path).unwrap();
        read().heard(false, 1);
        assert!(path.exists() && !read().on());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Three computers on a DHT of this process's own: two that hold a room
    /// write its list at the same moment, and a newcomer with the room's key
    /// reads both. Whoever has another key finds nothing. The one that is
    /// switched off is off the list at once, and the other stays on it.
    #[tokio::test]
    async fn whoever_holds_a_room_is_found_by_its_key_with_nobody_named() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let client = || {
            let mut builder = n0_mainline::DhtBuilder::default();
            builder.bootstrap(&testnet.bootstrap);
            builder.build().expect("a DHT client")
        };
        let (first, second, newcomer) = (client(), client(), client());
        for dht in [&first, &second, &newcomer] {
            assert!(matches!(dht.bootstrapped().await, Ok(true)));
        }
        let room = [21u8; 32];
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

        let entry = |n: u16, here: bool| Listed { node: node(n), until: now + STAND, here, holds: true };
        let (a, b) = tokio::join!(
            write_list(&first, &room, node(1), Some(entry(1, true)), now),
            write_list(&second, &room, node(2), Some(entry(2, false)), now)
        );
        assert!(nodes(a.expect("the first writes")).contains(&node(1)) && nodes(b.expect("the second writes")).contains(&node(2)));
        let mut both = vec![node(1), node(2)];
        both.sort();
        let found = read(room).await;
        assert_eq!(found.iter().find(|entry| entry.node == node(1)), Some(&entry(1, true)));
        assert_eq!(nodes(found), both);
        assert!(read([22u8; 32]).await.is_empty(), "another room's key opens nothing");

        // The first renews: still both.
        assert_eq!(write_list(&first, &room, node(1), Some(entry(1, false)), now).await.map(nodes), Ok(both.clone()));
        assert_eq!(nodes(read(room).await), both);
        // And is switched off: only the second is left. Said twice, it is off.
        assert_eq!(write_list(&first, &room, node(1), None, now).await.map(nodes), Ok(vec![node(2)]));
        assert_eq!(nodes(read(room).await), [node(2)]);
        assert_eq!(write_list(&first, &room, node(1), None, now).await.map(nodes), Ok(vec![node(2)]));

        // Switched off early in an hour, it goes off the list of the hour
        // before too, where its last entry stands.
        let (hour, room) = (bucket_of(now) + 10, [23u8; 32]);
        assert_eq!(write_list(&first, &room, node(1), Some(entry(1, true)), hour * BUCKET_SECS - 60).await.map(nodes), Ok(vec![node(1)]));
        assert_eq!(nodes(read_list(&newcomer, &room, vec![hour - 1]).await), [node(1)]);
        assert_eq!(write_list(&first, &room, node(1), None, hour * BUCKET_SECS + 60).await.map(nodes), Ok(vec![]));
        assert!(read_list(&newcomer, &room, vec![hour - 1]).await.is_empty());
    }
}
