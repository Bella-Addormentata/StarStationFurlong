//! Per-room chain capabilities the LOCAL browser hands the node over the `cap`
//! lane (ChiaHub Slice 3, re-homed here by #231 N8 + D3).
//!
//! The browser sends `{ roomKeyB64, publicRoom, shareCard }` once per session
//! and again whenever a flag changes. The node needs the room key to derive the
//! room's lookup hint (reads) and the room's knock lane. Nothing is written
//! under a room key any more: the v1 room record's writer is gone (stage 4
//! design §13 row 12), and a `chiaMode` flag an older page still sends is
//! ignored. Loopback only and trust-safe: the node already holds the room's
//! plaintext Yjs doc, so the key exposes nothing new.
//!
//! N8 (#231, 2026-10-11): `public_room` marks a room whose key ships inside every
//! build (the welcome room pass in `src/defaultStation.ts`) or whose passage
//! policy is PUBLIC. No card is used or handed out under such a key — anyone
//! can derive its hints — and nothing is READ under it either (D6: public
//! rooms are public space; the computers that hold them are reached by pass
//! hints, the DHT and, for the welcome room, beacons, whose hint is no room's).
//! The browser stamps the flag, and the node ALSO recognises the
//! bundled key itself, whatever a browser says of it.
//!
//! D3 (#231): reads are on by default, so ingest does not wait for the SSF
//! wallet switch in the SpacePhone's Bank (chia_wallet_switch.rs).
//!
//! KNOWN LIMIT — the private→public flip, for what older builds wrote. Until
//! stage 4 PR 12 a member could arm a private room (the page's Chia Mesh
//! switch, test network only) and have a v1 presence record written under the
//! room key. Those records stay on chain forever, sealed under the room key;
//! if the room's passage is later made public, the station atlas starts
//! sharing the room's bootstrap seed (room key included) with anyone who walks
//! in, and that key opens every record ever sealed under it. Nothing takes
//! back what is already written. This build writes none: presence lives under
//! a per-node contact key that never travels in a room seed (#231 P6).
#![cfg(feature = "chia-read")]

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Deserialize;

/// Room keys that ship inside every build, base64url-no-pad exactly as the
/// browser emits them. Today: the welcome room's key from the `WELCOME_ROOM_LINK`
/// pass in `src/defaultStation.ts`. Update this list when that constant changes;
/// `src/defaultStation.test.ts` cross-checks the two.
pub const BUNDLED_ROOM_KEYS_B64: &[&str] = &["9cFoJclYIhraidhP4jdVH8G9uY2kcVCp8edFcPURP58"];

/// Per-room chain capability from the local browser.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChiaRoomCap {
    pub room_key: [u8; 32],
    /// #231 P6b: the per-room "share my card in this room" toggle (default
    /// on). Off, this node hands no card to the room's members, files none of
    /// theirs, and reads no inbox for the room — a room one would rather not
    /// be findable from. Reads under the room's hint are not its business.
    pub share_card: bool,
    /// N8 posture. `Some(true)`: bundled-seed or PUBLIC-passage room — no
    /// card used or handed out, never read under. `Some(false)`: the browser resolved
    /// the door policy and the room is private. `None`: the browser never said
    /// (a build from before N8 sends no flag) or does not know YET (`null` on
    /// the wire: the first cap of a join goes out before the room's door
    /// documents are bound, #272 review round 3). Silence FAILS CLOSED for
    /// our own card — the unsafe direction is handing it out in a room that
    /// turns out to be public — and counts as unknown for reading, which is
    /// free and harmless either way. Set by the browser OR forced to
    /// `Some(true)` by the bundled-key check below.
    pub public_room: Option<bool>,
    /// #231 P6b (#272 review round 3): this session joined by a pass that
    /// carried member cards. A pass to a public room carries none (its minter
    /// strips them), so while the posture is not yet known the pass's cards
    /// may be USED — filed, knocked on — though ours is not handed out until
    /// the room is known private ([`ChiaRoomCap::may_use_cards`]). Never
    /// persisted: a restored cap uses no cards anyway.
    pub pass_private: bool,
    /// The browser's per-session cap sequence number (0 from a browser that
    /// predates it). Every cap rides its own stream and streams may land out
    /// of order, so [`ingest_room_cap`] drops a cap older than the one it
    /// holds: a stale PRIVATE can never overwrite a fresh PUBLIC.
    pub seq: u64,
    /// Loaded from `rooms/<id>.cap` at startup rather than sent by a browser in
    /// THIS process. Its posture is the last one known before the node went
    /// down and the room may have gone public since, so a restored cap only
    /// authorizes reads (free and harmless); handing out the contact card
    /// waits for a live cap.
    pub restored: bool,
    /// #272 review round 9: sent by a background PASS PREFETCH (the room list
    /// warming a room the player holds a pass to, `roomPasses.ts`), not by the
    /// primary session. The prefetch cannot read the room's posture, so the
    /// cap says unknown and arms nothing: the pass's cards may be used (filed,
    /// the host knocked on — the knock is what makes an unreachable room's
    /// prefetch ready at all), and the bundled key is known for the beacon
    /// fall-through; no card of ours is handed out.
    /// Any cap of the primary session replaces it (`seq` 0), and it replaces
    /// none that session sent in this process, save one that came under
    /// another room key and never learnt the posture, which gives way to a
    /// prefetch whose pass brings cards. In that one's place it goes by the
    /// session's `seq` and Share Card. Under the same key the pass's cards
    /// count beside such a cap ([`ingest_room_cap`]). Never persisted.
    pub prefetch: bool,
    /// 🌐 This is no module but a record that is everybody's, as the page's lobby
    /// chat and the board of its market are: each game works the key out for
    /// itself. Nobody owns it and its doc never says so, by which the node tells
    /// a room's state elsewhere (`the_room_is_in` in main.rs): whoever has it
    /// open is in, and is a way in for others (room_list.rs). Always public.
    pub commons: bool,
}

impl ChiaRoomCap {
    /// Same key and flags — what "changed" means for logging; `seq` is not posture.
    pub fn same_posture(&self, other: &ChiaRoomCap) -> bool {
        self.room_key == other.room_key
            && self.public_room == other.public_room
            && self.share_card == other.share_card
            && self.pass_private == other.pass_private
            && self.prefetch == other.prefetch
            && self.commons == other.commons
    }

    /// Should the reader (rung-6 resolve, P1 watcher) read this room's hint?
    /// Everything not KNOWN to be public space — reads are free and need no
    /// switch (D3); public rooms carry nothing under their hint by
    /// construction (D6), so skipping them only saves chain calls.
    pub fn may_read(&self) -> bool {
        self.public_room != Some(true)
    }

    /// When the player came into the room last, by the page's clock: the number
    /// of its last cap. The game keeps every room there is a pass to open in the
    /// background, so the one the player is in is the one with the highest
    /// number, not the open one. 0 for a room that was only opened there, and
    /// for what is everybody's ([`Self::commons`]): that is no room a player is
    /// in.
    pub(crate) fn entered(&self) -> u64 {
        if self.commons { 0 } else { self.seq }
    }

    /// True when the browser never sent the N8 flag (pre-N8 build).
    pub fn posture_unknown(&self) -> bool {
        self.public_room.is_none()
    }

    /// Is this the welcome room, by the key that ships in every build? What is
    /// everybody's ([`Self::commons`]) is none, whatever its key.
    pub fn is_welcome(&self) -> bool {
        self.public_room == Some(true) && !self.commons && is_bundled_room_key(&self.room_key)
    }
}

/// Wire shape of a `cap` envelope's JSON payload (browser camelCase).
#[derive(Deserialize)]
struct RoomCapPayload {
    #[serde(rename = "roomKeyB64")]
    room_key_b64: String,
    /// Absent in caps from browsers that predate N8 — see [`ChiaRoomCap::public_room`].
    #[serde(rename = "publicRoom", default)]
    public_room: Option<bool>,
    /// Absent (0) from browsers that predate the sequence number.
    #[serde(default)]
    seq: u64,
    /// #231 P6b: absent (on) from browsers that predate the toggle.
    #[serde(rename = "shareCard", default = "default_true")]
    share_card: bool,
    /// #231 P6b: the node-signed contact cards the room's pass carries for its
    /// members, so the node can find them by key before it ever meets them.
    /// Verified and filed by [`file_member_cards`], never trusted as sent.
    #[serde(rename = "memberCards", default)]
    member_cards: Vec<crate::chia_contact::ContactCard>,
    /// #231 P6b (#272 review round 3): the browser joined by a pass carrying
    /// member cards — see [`ChiaRoomCap::pass_private`]. Counts only with
    /// cards actually sent.
    #[serde(rename = "passPrivate", default)]
    pass_private: bool,
    /// #272 review round 9: a background pass prefetch's cap — see
    /// [`ChiaRoomCap::prefetch`].
    #[serde(default)]
    prefetch: bool,
    /// See [`ChiaRoomCap::commons`]. Absent from a page that predates it.
    #[serde(default)]
    commons: bool,
    /// The player's switch "List my computer in the rooms it holds"
    /// ([`cap_lists_computer`]). Absent from a page that predates it.
    #[serde(default)]
    listed: Option<bool>,
    /// The player waits for this room ([`cap_awaited`]). Absent from a
    /// page that predates it, and from every cap that does not say so.
    #[serde(default)]
    awaited: bool,
}

fn default_true() -> bool {
    true
}

/// May a `cap` from a browser session at `source` be trusted? Only loopback:
/// the node's WebTransport listener is open to remote browsers too, and a room
/// key is the LOCAL browser's to hand over, nobody else's. IPv4 loopback, IPv6
/// loopback and the IPv4-mapped form all count.
pub fn cap_source_is_local(source: &std::net::SocketAddr) -> bool {
    match source.ip() {
        std::net::IpAddr::V4(v4) => v4.is_loopback(),
        std::net::IpAddr::V6(v6) => v6.is_loopback() || v6.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback()),
    }
}

/// Decode a 32-byte room key from whatever base64 flavor the browser emits
/// (`getOrCreateRoomKeyB64` uses base64url-no-pad; be tolerant of all four).
pub fn decode_room_key(s: &str) -> Option<[u8; 32]> {
    use base64::Engine;
    let trimmed = s.trim();
    for eng in [
        base64::engine::general_purpose::URL_SAFE_NO_PAD,
        base64::engine::general_purpose::URL_SAFE,
        base64::engine::general_purpose::STANDARD,
        base64::engine::general_purpose::STANDARD_NO_PAD,
    ] {
        if let Ok(bytes) = eng.decode(trimmed) {
            if let Ok(arr) = <[u8; 32]>::try_from(bytes.as_slice()) {
                return Some(arr);
            }
        }
    }
    None
}

/// N8: is this one of the room keys that ships inside every build?
pub fn is_bundled_room_key(room_key: &[u8; 32]) -> bool {
    BUNDLED_ROOM_KEYS_B64
        .iter()
        .filter_map(|b64| decode_room_key(b64))
        .any(|k| &k == room_key)
}

/// Pure parse of a `cap` payload — the testable core of [`ingest_room_cap`].
/// `None` on bad JSON or a key that isn't 32 bytes of (any-flavor) base64. A
/// bundled key forces `public_room` to `Some(true)` whatever the browser said
/// (or did not say).
pub fn parse_room_cap(payload: &[u8]) -> Option<ChiaRoomCap> {
    let parsed: RoomCapPayload = serde_json::from_slice(payload).ok()?;
    let room_key = decode_room_key(&parsed.room_key_b64)?;
    // A pass prefetch cannot read the room's posture, whatever it sent (#272
    // review round 9); the bundled key is public space all the
    // same. Its `seq` is 0 so any cap of the primary session replaces it, save
    // where it stands in the place of one (ingest_room_cap).
    let public_room = if is_bundled_room_key(&room_key) || parsed.commons {
        Some(true)
    } else if parsed.prefetch {
        None
    } else {
        parsed.public_room
    };
    Some(ChiaRoomCap {
        room_key,
        share_card: parsed.share_card,
        public_room,
        seq: if parsed.prefetch { 0 } else { parsed.seq },
        restored: false,
        pass_private: parsed.pass_private && !parsed.member_cards.is_empty(),
        prefetch: parsed.prefetch,
        commons: parsed.commons,
    })
}

/// The page's sequence number of a `cap` payload, whichever session sent it: 0
/// where it gave none. The page numbers all of its caps by one clock.
fn cap_number(payload: &[u8]) -> u64 {
    serde_json::from_slice::<RoomCapPayload>(payload).map_or(0, |parsed| parsed.seq)
}

/// What a `cap` payload says of the player's switch "List my computer in the
/// rooms it holds", with the cap's sequence number (room_list.rs
/// `ListSwitch`). It is one switch for the computer: a cap is how the page
/// speaks to its node, whichever room it is for. `None` where the page did not
/// say, and for a pass prefetch, which speaks for no switch.
pub fn cap_lists_computer(payload: &[u8]) -> Option<(bool, u64)> {
    let parsed: RoomCapPayload = serde_json::from_slice(payload).ok()?;
    parsed.listed.filter(|_| !parsed.prefetch).map(|on| (on, parsed.seq))
}

/// Computers a `cap` payload names for a knock, at most ([`cap_awaited`]): as
/// many cards as a page puts in one (`MAX_CAP_MEMBER_CARDS` in its
/// `roomCap.ts`).
const MAX_NAMED: usize = 64;

/// What a `cap` payload says where the player waits for its room: the
/// computers that the room's pass names by their contact cards, by node id
/// and in the pass's order, which begins with the one it was made on. Empty
/// where the pass names none, and `None` where nobody waits, or for a payload
/// that cannot be read.
///
/// They wait when they have just asked for the room, by pasting its pass or
/// opening its link, and stand in front of one that has not answered (the
/// page's `roomAsked.ts`). It is a word about the moment, not about the room,
/// so it is no part of the cap the node keeps ([`ChiaRoomCap`]): the node
/// notes the time it heard it, and whom the pass names
/// (`chia_knock::KnockAsks::ask`). A knock for the room within the half hour
/// after goes ahead of the node's other writes, and among those the one on
/// the computer named first. A background prefetch's cap may say it too: USE
/// PASS warms the room in the background, and that is the session a player
/// waits on.
///
/// `accepted` is what [`ingest_room_cap`] made of the cap. One it dropped, a
/// straggler that came in after a later one, is not heard: it would put the
/// pass the page has gone on from in the place of the one it goes by now.
pub fn cap_awaited(accepted: Option<&ChiaRoomCap>, payload: &[u8]) -> Option<Vec<String>> {
    accepted?;
    let parsed: RoomCapPayload = serde_json::from_slice(payload).ok()?;
    parsed.awaited.then(|| parsed.member_cards.into_iter().map(|card| card.node_id).take(MAX_NAMED).collect())
}

/// #231 P6b: file the member cards a `cap` payload carries into the address
/// book under `room` — each verified (signature, skew), our own skipped — and
/// save the book to `peers_path` when it changed. Returns how many were new or
/// newer. The CALLER has checked the accepted cap's
/// [`ChiaRoomCap::may_use_cards`]: a public or bundled room's hints, or a
/// posture-unknown room's without a private pass, never fill the book, for the
/// reason the `contact` frame gives.
pub fn file_member_cards(
    peers: &Mutex<crate::chia_contact::PeerBook>,
    peers_path: &std::path::Path,
    self_id: &iroh::PublicKey,
    room: &str,
    payload: &[u8],
    now: u64,
) -> usize {
    let Ok(parsed) = serde_json::from_slice::<RoomCapPayload>(payload) else { return 0 };
    if parsed.member_cards.is_empty() {
        return 0;
    }
    let mut filed = 0usize;
    let mut book = peers.lock().unwrap();
    for card in &parsed.member_cards {
        match crate::chia_contact::verify_card(card, now) {
            Ok(verified) if &verified.node_id == self_id => {}
            Ok(verified) => {
                if book.record_card(&verified, room) {
                    filed += 1;
                }
            }
            Err(e) => eprintln!("⛓️ ChiaHub lane: a member card in room {room}'s cap did not verify: {e}"),
        }
    }
    if filed > 0 {
        if let Err(e) = book.save(peers_path) {
            eprintln!("⛓️ ChiaHub contact: could not save {}: {e}", peers_path.display());
        }
    }
    filed
}

/// Ingest a `cap` payload the local browser sent for `room`: store the room key
/// and flags, log the room's current lookup hint when something changed (a
/// re-sent cap on reconnect is quiet). A cap with a LOWER sequence number than
/// the primary session's last is a straggler from an earlier send and is
/// dropped, a prefetch's as well as the session's own: the pass that the list
/// had then is not the one that the player has gone on by.
///
/// `then` runs on an accepted cap WHILE the room map is still locked. The
/// persist hook goes there so the files land in acceptance order: the browser's
/// caps arrive one per stream, two streams can carry seq N and N+1 for one room
/// at once, and a write made after the lock is released could put the stale cap
/// on disk last — restored at the next start (with seq 0) as a private room
/// the browser had already declared public.
///
/// A pass prefetch's cap ([`ChiaRoomCap::prefetch`], #272 review round 9)
/// fills a room the primary session has not spoken for in this process — no
/// cap held, one restored from disk (which uses no cards anyway), or an
/// earlier prefetch's — and replaces one it has in one case alone, named
/// below: the primary session's posture and switches stand, and the cap
/// returned is the one held, so the caller files the prefetch's cards under it
/// where it allows cards. A session
/// that left without learning the posture may have come by a pass that carried
/// no card (a door's address, a pass from when the room was public). Then what
/// the prefetch's pass says of its own cards is added to the cap held, under
/// the same room key: they count as on a first visit by that pass. Where that
/// session came under another key, as by a door whose address was made on a
/// computer that had not the room's own at hand, or by an invite that was made
/// under such a key, nobody answered under it, and a prefetch whose pass brings
/// cards takes its place: its computers are the ones dialed from then on, and
/// their cards are good for the key they came with. That pass is the one the
/// player pasted last. An invite they opened by its link is not in the list,
/// and an older one there wins over it: a room has one key, so one of the two
/// was made under a wrong one, and its age does not say which. The room's Share
/// Card stays off there where the session had it off: that is the player's
/// switch, whichever key the room goes by, and a prefetch's cap may have been
/// sent before it was turned. So may the next prefetch's, which finds the switch
/// and the session's `seq` kept: until a session's cap says ON it stays off, and
/// an earlier cap of the session is a straggler still. `then` does not run for a
/// prefetch's cap: its word is for this process alone.
pub fn ingest_room_cap(
    rooms: &Mutex<HashMap<String, ChiaRoomCap>>,
    room: &str,
    payload: &[u8],
    then: impl FnOnce(&str, &ChiaRoomCap),
) -> Option<ChiaRoomCap> {
    let mut cap = match parse_room_cap(payload) {
        Some(c) => c,
        None => {
            eprintln!("⛓️ ChiaHub lane: ignoring malformed room cap for {room}");
            return None;
        }
    };
    if cap.prefetch {
        let mut map = rooms.lock().unwrap();
        if let Some(prev) = map.get_mut(room).filter(|prev| !prev.restored) {
            let sent = cap_number(payload);
            if sent != 0 && sent < prev.seq {
                eprintln!("⛓️ ChiaHub lane: dropping a pass prefetch's stale room cap for {room} (seq {sent} < held {})", prev.seq);
                return None;
            }
            if !prev.prefetch {
                let unanswered = prev.public_room.is_none();
                if unanswered && prev.room_key == cap.room_key {
                    prev.pass_private |= cap.pass_private;
                }
                let gives_way = unanswered && prev.room_key != cap.room_key && cap.pass_private;
                if !gives_way {
                    return Some(prev.clone());
                }
            }
            // The session's switch and number stay, in whatever cap stands in
            // its place: this one, or the next prefetch's after it (`seq` tells).
            if !prev.prefetch || prev.seq > 0 {
                cap.share_card &= prev.share_card;
                cap.seq = prev.seq;
            }
        }
        let changed = !map.get(room).is_some_and(|prev| prev.same_posture(&cap));
        map.insert(room.to_string(), cap.clone());
        drop(map);
        if changed {
            println!(
                "⛓️ ChiaHub lane: room {room} key received from a pass prefetch · posture unknown — the pass's cards may be used, no card of ours is handed out{}",
                if cap.share_card { "" } else { " · card sharing off for this room" },
            );
        }
        return Some(cap);
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let hint = crate::chia_lane::derive_hint(&cap.room_key, crate::chia_lane::epoch_now(now));
    let changed = {
        let mut map = rooms.lock().unwrap();
        let changed = match map.get(room) {
            Some(prev) if prev.seq > cap.seq => {
                eprintln!(
                    "⛓️ ChiaHub lane: dropping a stale room cap for {room} (seq {} < held {})",
                    cap.seq, prev.seq
                );
                return None;
            }
            Some(prev) if prev.same_posture(&cap) => {
                map.insert(room.to_string(), cap.clone()); // keep the newest seq
                false
            }
            _ => {
                map.insert(room.to_string(), cap.clone());
                true
            }
        };
        then(room, &cap); // still under the lock — see the doc comment
        changed
    };
    if changed {
        let posture = posture_words(&cap, crate::chia_strict::strict());
        println!(
            "⛓️ ChiaHub lane: room {room} key received · {posture}{} · epoch hint {}",
            if cap.share_card { "" } else { " · card sharing off for this room" },
            hex::encode(&hint[..8]),
        );
    }
    Some(cap)
}

/// What the log says a room key received is used for. While Chia is off on
/// this computer (`chia_off`, chia_strict.rs) nothing is read under it,
/// whatever the cap says. No line speaks of publishing: nothing is written
/// under a room key on any network (stage 4 design §13 row 12; the v1 room
/// record's writer is gone, and the listing lives under the node's contact
/// key).
fn posture_words(cap: &ChiaRoomCap, chia_off: bool) -> &'static str {
    if chia_off {
        "Chia is off on this computer — never read under this key"
    } else if cap.public_room == Some(true) {
        "public space — N8: never read under this key, no card used or handed out"
    } else if cap.posture_unknown() {
        "posture unknown (the browser has not said, or predates N8) — reads on, our card waits until the browser says private"
    } else {
        "private — reads on"
    }
}

/// What the startup line says the caps restored from disk are for. While
/// Chia is off on this computer (`chia_off`) they are kept but never read.
pub fn restored_caps_words(chia_off: bool) -> &'static str {
    if chia_off {
        "restored, never read (Chia is off on this computer; cards wait for a live cap)"
    } else {
        "restored for reading (cards wait for a live cap)"
    }
}

/// What the log says a contact card filed in the address book is for: a
/// pass's member cards (`many`) or one card. While Chia is off on this
/// computer (`chia_off`) nothing is looked up by key, so the line does not
/// promise it.
pub fn card_filed_words(chia_off: bool, many: bool) -> &'static str {
    if chia_off {
        "Chia is off on this computer, so no presence is looked up by key"
    } else if many {
        "their presence is now findable by key"
    } else {
        "its presence is now findable by key"
    }
}

/// May this node hand its contact card to the peers it is connected to in
/// `room`, and file the cards they hand it? Only a room KNOWN to be private
/// (N8: never a bundled or PUBLIC room, never one whose posture the browser
/// has not stated). One answer gates both directions, so a visitor of a public
/// room can neither learn our key nor fill our address book. Independent of
/// LIST ME: a card lets the other side find US once we are listed, and
/// theirs lets us find them, whether or not either is listed yet.
impl ChiaRoomCap {
    /// May this room's cards be USED here (#231 P6b): the pass's member cards
    /// filed, a host knocked on, our inbox read for the room? Known private by
    /// a cap from THIS process (a restored cap's posture may be stale), or — a
    /// first visit by a private pass, before the room's door documents have
    /// synced (#272 review round 3) — posture not yet known while the pass
    /// carried member cards (a pass to a public room carries none); never the
    /// bundled welcome key, and the room's own toggle on.
    pub fn may_use_cards(&self) -> bool {
        self.share_card
            && !self.restored
            && !is_bundled_room_key(&self.room_key)
            && (self.public_room == Some(false) || (self.public_room.is_none() && self.pass_private))
    }

    /// May OUR card be handed out for this room — to its connected peers, and
    /// to the local tabs for the passes they mint? Only once the room is KNOWN
    /// private: the pass's word admits the pass's cards, not ours.
    pub fn may_share_card(&self) -> bool {
        self.may_use_cards() && self.public_room == Some(false)
    }

    /// Is OUR card handed out for this room at all (#272 review round 4) —
    /// broadcast to the tabs for their passes, or carried as the contact key
    /// in a knock, by which the host reads our presence? [`Self::may_share_card`]
    /// and two facts about the node: its key is durable (a key lost on restart
    /// names nothing to find) and its own Share Card switch is on. A knock
    /// written without it still names our node id, which the host dials back
    /// through the DHT.
    pub fn hands_out_own_card(&self, key_durable: bool, share_enabled: bool) -> bool {
        key_durable && share_enabled && self.may_share_card()
    }
}

// ── #231 P6a: cap persistence (`rooms/<hex-room-id>.cap`) ───────────────────
// A cap lived in RAM only, so a node restart forgot every room key until a
// browser came back: the watcher read nothing
// for rooms whose docs the node still served from `rooms/<id>.bin`. The cap now
// persists beside the doc, 0600, and loads at startup with `seq` reset to 0 so
// the first cap from any new browser session replaces it (sequence numbers are
// per browser session and would otherwise block a fresh cap as "stale"). The
// room key already sits on this disk in the plaintext doc the node serves, so
// the file adds no new exposure class; it is the same CWD-relative convention
// as every other node file.

const CAP_FILE_SUFFIX: &str = ".cap";

/// Wire shape of a persisted cap (the browser's own field names).
#[derive(serde::Serialize, Deserialize)]
struct PersistedCap {
    #[serde(rename = "roomKeyB64")]
    room_key_b64: String,
    /// Always written `false`, and not read: the file of a build before
    /// stage 4 PR 12 carried the page's Chia Mesh switch here, and such a
    /// build cannot parse a file without the field, so a node rolled back
    /// still restores its rooms.
    #[serde(rename = "chiaMode", default)]
    chia_mode: bool,
    #[serde(rename = "publicRoom")]
    public_room: Option<bool>,
    /// Absent (on) in files written before #231 P6b.
    #[serde(rename = "shareCard", default = "default_true")]
    share_card: bool,
    /// Absent (off) in files written before there was any.
    #[serde(default)]
    commons: bool,
}

fn cap_path(room_id: &str) -> std::path::PathBuf {
    std::path::Path::new("rooms").join(format!("{}{CAP_FILE_SUFFIX}", hex::encode(room_id.as_bytes())))
}

/// Write one room's cap. Fails closed: when the new cap cannot be written, the
/// file holding the OLD cap is removed, so a restart never restores a posture
/// the browser has since replaced (a room gone public coming back as private).
pub fn persist_room_cap(room_id: &str, cap: &ChiaRoomCap) {
    use base64::Engine;
    let path = cap_path(room_id);
    let body = PersistedCap {
        room_key_b64: base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(cap.room_key),
        chia_mode: false,
        public_room: cap.public_room,
        share_card: cap.share_card,
        commons: cap.commons,
    };
    let written = std::fs::create_dir_all("rooms")
        .map_err(|e| format!("cannot create rooms/: {e}"))
        .and_then(|_| serde_json::to_vec(&body).map_err(|e| format!("encode failed: {e}")))
        .and_then(|bytes| crate::chia_contact::write_private(&path, &bytes).map_err(|e| format!("write failed: {e}")));
    if let Err(why) = written {
        match std::fs::remove_file(&path) {
            Ok(()) => eprintln!("💾 cap persist: {why} for {room_id} — the previous cap file was removed so no stale posture is restored"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => eprintln!("💾 cap persist: {why} for {room_id}"),
            Err(e) => eprintln!(
                "💾 cap persist: {why} for {room_id}, and the previous cap file could not be removed ({e}) — it is read-only when restored"
            ),
        }
    }
}

/// Load every persisted cap at startup → (room_id, cap with seq 0). Malformed
/// files are skipped with a log line; a bundled key is forced public as in
/// [`parse_room_cap`].
pub fn load_persisted_caps() -> Vec<(String, ChiaRoomCap)> {
    let mut out = Vec::new();
    let entries = match std::fs::read_dir("rooms") {
        Ok(e) => e,
        Err(_) => return out,
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(hex_id) = name.strip_suffix(CAP_FILE_SUFFIX) else { continue };
        let room_id = match hex::decode(hex_id).ok().and_then(|b| String::from_utf8(b).ok()) {
            Some(id) if !id.is_empty() => id,
            _ => {
                eprintln!("💾 cap persist: skipping malformed filename {name}");
                continue;
            }
        };
        let parsed: Option<PersistedCap> = std::fs::read(entry.path()).ok().and_then(|b| serde_json::from_slice(&b).ok());
        let Some(parsed) = parsed else {
            eprintln!("💾 cap persist: unreadable {name}");
            continue;
        };
        // The cap holds the room key: a file left broader than 0600 is
        // tightened on load, like `contact.key` and `peers.json`.
        if let Err(e) = crate::chia_contact::tighten_private(&entry.path()) {
            eprintln!("💾 cap persist: could not tighten {name}: {e}");
        }
        let Some(room_key) = decode_room_key(&parsed.room_key_b64) else {
            eprintln!("💾 cap persist: bad room key in {name}");
            continue;
        };
        let public_room = if is_bundled_room_key(&room_key) || parsed.commons { Some(true) } else { parsed.public_room };
        out.push((
            room_id,
            ChiaRoomCap {
                room_key,
                share_card: parsed.share_card,
                public_room,
                seq: 0,
                restored: true,
                pass_private: false,
                prefetch: false,
                commons: parsed.commons,
            },
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;

    fn payload(key: [u8; 32], extra: &str) -> Vec<u8> {
        let b64url = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(key);
        format!("{{\"roomKeyB64\":\"{b64url}\"{extra}}}").into_bytes()
    }

    #[test]
    fn room_cap_parses_browser_base64url_and_flags() {
        let key = [9u8; 32];
        // `chiaMode` is what an older page's Chia Mesh switch still sends:
        // it is ignored (stage 4 design §13 row 12), with or without it.
        let cap = parse_room_cap(&payload(key, ",\"chiaMode\":true,\"publicRoom\":false")).unwrap();
        assert_eq!(cap.room_key, key);
        assert_eq!(cap.public_room, Some(false));
        assert!(cap.may_read());
        assert_eq!(cap, parse_room_cap(&payload(key, ",\"publicRoom\":false")).unwrap());
        assert_eq!(cap, parse_room_cap(&payload(key, ",\"chiaMode\":false,\"publicRoom\":false")).unwrap());
    }

    #[test]
    fn room_cap_defaults_and_rejects_junk() {
        let key = [3u8; 32];
        let cap = parse_room_cap(&payload(key, "")).expect("parses");
        assert_eq!(cap.public_room, None, "no flag = the browser never said");
        assert!(cap.posture_unknown());
        assert!(cap.may_read(), "reads need no switch (D3) and no posture");
        assert!(parse_room_cap(b"not json at all").is_none());
        assert!(parse_room_cap(b"{\"roomKeyB64\":\"c2hvcnQ\"}").is_none());
    }

    #[test]
    fn n8_public_room_flag_blocks_cards_and_read() {
        let key = [5u8; 32];
        let cap = parse_room_cap(&payload(key, ",\"publicRoom\":true")).unwrap();
        assert_eq!(cap.public_room, Some(true));
        assert!(!cap.may_use_cards() && !cap.may_share_card(), "N8: public space — no card used or handed out");
        assert!(!cap.may_read(), "D6: nothing lives under a public room's hint");
    }

    /// ⛓️ While Chia is off on this computer (`SSF_NO_CHIA_LANE`) the log
    /// never says a room key turns reads on, whatever the cap says. With
    /// Chia on, each posture has its words, and none of them speaks of
    /// publishing: nothing is written under a room key on any network
    /// (stage 4 design §13 row 12), whatever flag an older page sends.
    #[test]
    fn while_chia_is_off_a_room_key_is_never_logged_as_read_and_no_line_speaks_of_publishing() {
        let key = [7u8; 32];
        let caps = [
            ",\"chiaMode\":true,\"publicRoom\":false",
            ",\"publicRoom\":false",
            ",\"chiaMode\":true",
            ",\"chiaMode\":true,\"publicRoom\":true",
        ]
        .map(|extra| parse_room_cap(&payload(key, extra)).unwrap());
        for cap in &caps {
            let off = posture_words(cap, true);
            assert!(off.starts_with(crate::chia_strict::OFF_WORDS), "{off}");
            assert!(!off.contains("reads on"), "{off}");
        }
        let on: Vec<&str> = caps.iter().map(|cap| posture_words(cap, false)).collect();
        assert_eq!(
            on,
            [
                "private — reads on",
                "private — reads on",
                "posture unknown (the browser has not said, or predates N8) — reads on, our card waits until the browser says private",
                "public space — N8: never read under this key, no card used or handed out",
            ]
        );
        let restored_off = restored_caps_words(true);
        assert!(restored_off.contains(crate::chia_strict::OFF_WORDS) && !restored_off.contains("for reading"), "{restored_off}");
        assert_eq!(restored_caps_words(false), "restored for reading (cards wait for a live cap)");
        for line in on.into_iter().chain([posture_words(&caps[0], true), restored_off, restored_caps_words(false)]) {
            assert!(!line.contains("publish") && !line.contains("armed"), "{line}");
        }
    }

    /// ⛓️ While Chia is off on this computer the log never says a filed card
    /// makes a presence findable by key: nothing looks one up. With Chia on,
    /// the words are as before.
    #[test]
    fn while_chia_is_off_a_filed_card_is_never_logged_as_findable() {
        for many in [true, false] {
            let off = card_filed_words(true, many);
            assert!(off.starts_with(crate::chia_strict::OFF_WORDS), "{off}");
            assert!(!off.contains("findable"), "{off}");
        }
        assert_eq!(card_filed_words(false, true), "their presence is now findable by key");
        assert_eq!(card_filed_words(false, false), "its presence is now findable by key");
    }

    #[test]
    fn n8_bundled_welcome_key_is_public_whatever_the_browser_says() {
        let welcome = decode_room_key(BUNDLED_ROOM_KEYS_B64[0]).expect("bundled key decodes to 32 bytes");
        assert!(is_bundled_room_key(&welcome));
        assert!(!is_bundled_room_key(&[0u8; 32]));
        // An old browser build sends no publicRoom flag: still public space.
        let cap = parse_room_cap(&payload(welcome, "")).unwrap();
        assert_eq!(cap.public_room, Some(true), "bundled key: public, flag or no flag");
        assert!(!cap.may_use_cards());
        assert!(!cap.may_read());
        // Even an explicit `false` from the browser cannot make the bundled key private.
        let cap = parse_room_cap(&payload(welcome, ",\"publicRoom\":false")).unwrap();
        assert_eq!(cap.public_room, Some(true));
        // It is the welcome room by that key alone, and so the one that is
        // reached by a beacon: no other public room is, nor what is everybody's.
        assert!(cap.is_welcome());
        assert!(!parse_room_cap(&payload([8u8; 32], ",\"publicRoom\":true")).unwrap().is_welcome());
        assert!(!parse_room_cap(&payload([8u8; 32], ",\"commons\":true")).unwrap().is_welcome());
        assert!(!parse_room_cap(&payload(welcome, ",\"commons\":true")).unwrap().is_welcome());
    }

    #[test]
    fn ingest_stores_and_updates_on_change_only() {
        let rooms = Mutex::new(HashMap::new());
        let key = [8u8; 32];
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"shareCard\":true"), |_, _| {});
        assert!(rooms.lock().unwrap()["r1"].share_card);
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"shareCard\":false"), |_, _| {});
        assert!(!rooms.lock().unwrap()["r1"].share_card);
        ingest_room_cap(&rooms, "r1", b"garbage", |_, _| {});
        assert!(!rooms.lock().unwrap()["r1"].share_card, "malformed cap leaves the stored one alone");
    }

    /// The page's one switch for its computer comes with any room's cap. A
    /// page that does not say it, and a pass prefetch, change nothing.
    #[test]
    fn a_cap_says_whether_the_computer_is_listed_in_the_rooms_it_holds() {
        let key = [6u8; 32];
        assert_eq!(cap_lists_computer(&payload(key, ",\"listed\":true,\"seq\":7")), Some((true, 7)));
        assert_eq!(cap_lists_computer(&payload(key, ",\"listed\":false")), Some((false, 0)));
        assert_eq!(cap_lists_computer(&payload(key, ",\"seq\":7")), None);
        assert_eq!(cap_lists_computer(&payload(key, ",\"listed\":true,\"prefetch\":true")), None);
        assert_eq!(cap_lists_computer(b"garbage"), None);
        // It is no part of the room's own cap.
        assert_eq!(parse_room_cap(&payload(key, ",\"listed\":false")), parse_room_cap(&payload(key, "")));
    }

    /// A cap says when the player waits for its room, and whom its pass names
    /// then, in the pass's order. It is a word about the moment, which a pass
    /// prefetch's cap gives too: USE PASS warms the room in the background,
    /// and that is what the player waits on. A page that does not say it, an
    /// older page among them, says nothing. It is no part of the room's own
    /// cap.
    #[test]
    fn a_cap_says_when_the_player_waits_for_its_room() {
        let key = [6u8; 32];
        let nobody: Option<Vec<String>> = Some(Vec::new());
        let says = |payload: &[u8]| cap_awaited(parse_room_cap(payload).as_ref(), payload);
        assert_eq!(says(&payload(key, ",\"awaited\":true")), nobody);
        assert_eq!(says(&payload(key, ",\"awaited\":true,\"prefetch\":true,\"seq\":7")), nobody, "a pass prefetch's cap says it too");
        assert_eq!(says(&payload(key, ",\"awaited\":false")), None);
        assert_eq!(says(&payload(key, ",\"seq\":7")), None, "a page that does not say it");
        assert_eq!(says(b"garbage"), None);
        assert_eq!(parse_room_cap(&payload(key, ",\"awaited\":true")), parse_room_cap(&payload(key, "")));

        let cards = |nodes: &[String]| {
            let cards = nodes.iter().map(|node| format!("{{\"nodeId\":\"{node}\",\"ck\":\"Y2s=\",\"kxPk\":\"ab\",\"issuedAt\":1,\"sig\":\"ff\"}}"));
            format!(",\"memberCards\":[{}]", cards.collect::<Vec<_>>().join(","))
        };
        let named = ["the friend who made it".to_string(), "the room's owner".to_string()];
        assert_eq!(says(&payload(key, &format!(",\"awaited\":true{}", cards(&named)))).as_deref(), Some(&named[..]), "in the pass's order");
        assert_eq!(says(&payload(key, &cards(&named))), None, "cards alone do not say that anybody waits");
        let many: Vec<String> = (0..MAX_NAMED + 5).map(|n| n.to_string()).collect();
        assert_eq!(says(&payload(key, &format!(",\"awaited\":true{}", cards(&many)))).as_deref(), Some(&many[..MAX_NAMED]), "the first of them, where there are more");

        // The caps of a session ride a stream each. The one it sent first, by
        // the invite it had then, comes in last: the later one's names stand.
        let rooms = Mutex::new(HashMap::new());
        let heard = |payload: &[u8]| cap_awaited(ingest_room_cap(&rooms, "r", payload, |_, _| {}).as_ref(), payload);
        let sent = |seq: u64, name: &str| payload(key, &format!(",\"awaited\":true,\"seq\":{seq}{}", cards(&[name.to_string()])));
        assert_eq!(heard(&sent(8, "the second invite's")), Some(vec!["the second invite's".to_string()]));
        assert_eq!(heard(&sent(7, "the first one's")), None);
        assert_eq!(heard(&sent(9, "the second invite's")), Some(vec!["the second invite's".to_string()]));
    }

    #[test]
    fn caps_are_trusted_from_loopback_only() {
        let ok = ["127.0.0.1:50000", "127.9.9.9:1", "[::1]:4443", "[::ffff:127.0.0.1]:4443"];
        for a in ok {
            assert!(cap_source_is_local(&a.parse().unwrap()), "{a} is loopback");
        }
        let bad = ["192.168.1.20:4443", "10.0.0.5:1", "203.0.113.7:4443", "[2001:db8::1]:4443", "[::ffff:10.0.0.5]:1"];
        for a in bad {
            assert!(!cap_source_is_local(&a.parse().unwrap()), "{a} is not loopback");
        }
    }

    #[test]
    fn ingest_drops_a_cap_older_than_the_one_held() {
        let rooms = Mutex::new(HashMap::new());
        let key = [11u8; 32];
        // The browser sent PRIVATE (seq 100) then PUBLIC (seq 101); they ride
        // separate streams and the node sees PUBLIC first.
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":true,\"seq\":101"), |_, _| {});
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":false,\"seq\":100"), |_, _| {});
        let held = rooms.lock().unwrap()["r1"].clone();
        assert_eq!(held.public_room, Some(true), "the straggling PRIVATE must not overwrite PUBLIC");
        assert_eq!(held.seq, 101);
        // Equal seq (a browser without sequence numbers always sends 0) is accepted.
        ingest_room_cap(&rooms, "r2", &payload(key, ",\"shareCard\":true"), |_, _| {});
        ingest_room_cap(&rooms, "r2", &payload(key, ",\"shareCard\":false"), |_, _| {});
        assert!(!rooms.lock().unwrap()["r2"].share_card, "seq 0 after seq 0 still applies");
        // A newer cap with the same posture is kept so its seq becomes the floor.
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":true,\"seq\":105"), |_, _| {});
        assert_eq!(rooms.lock().unwrap()["r1"].seq, 105);
    }

    #[test]
    fn persist_hook_runs_under_the_lock_for_accepted_caps_only() {
        let rooms: Mutex<HashMap<String, ChiaRoomCap>> = Mutex::new(HashMap::new());
        let key = [5u8; 32];
        let seen: Mutex<Vec<(u64, bool)>> = Mutex::new(Vec::new());
        let hook = |_: &str, c: &ChiaRoomCap| {
            // The map is still locked while the hook runs, so a cap can never be
            // persisted after a newer one replaced it.
            let locked = rooms.try_lock().is_err();
            seen.lock().unwrap().push((c.seq, locked));
        };
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":false,\"seq\":7"), hook);
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":true,\"seq\":6"), hook);
        ingest_room_cap(&rooms, "r1", &payload(key, ",\"publicRoom\":true,\"seq\":8"), hook);
        ingest_room_cap(&rooms, "r1", b"garbage", hook);
        assert_eq!(
            *seen.lock().unwrap(),
            vec![(7, true), (8, true)],
            "stale and malformed caps never reach the hook; accepted ones run with the map locked"
        );
    }

    #[test]
    fn cards_are_shared_only_in_rooms_known_private() {
        let private = ChiaRoomCap {
            room_key: [9u8; 32],
            share_card: true,
            public_room: Some(false),
            seq: 0,
            restored: false,
            pass_private: false,
            prefetch: false,
            commons: false,
        };
        assert!(private.may_share_card(), "a private room shares (and files the peers' cards)");
        assert!(private.may_use_cards());
        let muted = ChiaRoomCap { share_card: false, ..private.clone() };
        assert!(!muted.may_share_card(), "P6b: the room's own toggle turns cards off");
        assert!(muted.may_read() && !muted.posture_unknown(), "and nothing else");
        let restored = ChiaRoomCap { restored: true, ..private.clone() };
        assert!(!restored.may_share_card(), "a cap restored from disk may have gone public meanwhile: no card");
        assert!(restored.may_read(), "reading under it is free and harmless");
        let public = ChiaRoomCap { public_room: Some(true), ..private.clone() };
        assert!(!public.may_share_card());
        let unknown = ChiaRoomCap { public_room: None, ..private.clone() };
        assert!(!unknown.may_share_card(), "an unstated posture fails closed");
        assert!(!unknown.may_use_cards(), "and uses no cards without a private pass");
        // #272 review round 3: a first visit by a private pass, the door docs
        // not yet synced — the pass's cards are used (filed, knocked on), ours
        // waits for the posture.
        let first_visit = ChiaRoomCap { public_room: None, pass_private: true, ..private.clone() };
        assert!(first_visit.may_use_cards() && !first_visit.may_share_card(), "a private pass admits its cards, not ours");
        // #272 review round 4: the key a KNOCK carries, and the card broadcast
        // to the tabs, are our card handed out — the same rule, plus the
        // node's own switch and a durable key.
        assert!(private.hands_out_own_card(true, true));
        assert!(!private.hands_out_own_card(false, true), "a key not kept across restarts is not handed out");
        assert!(!private.hands_out_own_card(true, false), "nor any while the node's own switch is off");
        assert!(!first_visit.hands_out_own_card(true, true), "a private pass admits its cards, not ours: the knock goes bare");
        assert!(!public.hands_out_own_card(true, true));
        assert!(!ChiaRoomCap { public_room: Some(true), ..first_visit.clone() }.may_use_cards(), "a pass's word never overrides a public posture");
        assert!(!ChiaRoomCap { share_card: false, ..first_visit.clone() }.may_use_cards(), "nor the room's own toggle");
        assert!(!ChiaRoomCap { restored: true, ..first_visit.clone() }.may_use_cards(), "nor a restored cap");
        assert!(!private.same_posture(&first_visit), "the pass's word is posture: a change is logged");
        let bundled_key = decode_room_key(BUNDLED_ROOM_KEYS_B64[0]).unwrap();
        let bundled = ChiaRoomCap { room_key: bundled_key, public_room: Some(false), ..private.clone() };
        assert!(!bundled.may_share_card(), "the bundled welcome key never gets a card, whatever a browser says");
    }

    #[test]
    fn p6b_a_private_pass_speaks_for_a_room_whose_posture_is_not_yet_known() {
        let key = [4u8; 32];
        let card = "{\"nodeId\":\"n\",\"ck\":\"Y2s=\",\"kxPk\":\"ab\",\"issuedAt\":1,\"sig\":\"ff\"}";
        let first = parse_room_cap(&payload(key, &format!(",\"publicRoom\":null,\"passPrivate\":true,\"memberCards\":[{card}]"))).unwrap();
        assert_eq!(first.public_room, None, "null on the wire: not yet known");
        assert!(first.pass_private && first.may_use_cards() && !first.may_share_card());
        let no_cards = parse_room_cap(&payload(key, ",\"publicRoom\":null,\"passPrivate\":true")).unwrap();
        assert!(!no_cards.pass_private, "the flag counts only with cards actually sent");
        let old = parse_room_cap(&payload(key, ",\"publicRoom\":false")).unwrap();
        assert!(!old.pass_private && old.may_use_cards(), "a browser that predates the flag: known private still uses cards");
        let bundled = parse_room_cap(&payload(decode_room_key(BUNDLED_ROOM_KEYS_B64[0]).unwrap(), &format!(",\"publicRoom\":null,\"passPrivate\":true,\"memberCards\":[{card}]"))).unwrap();
        assert!(!bundled.may_use_cards(), "the bundled welcome key never uses cards, whatever the pass says");
    }

    #[test]
    fn p6b_a_pass_prefetch_speaks_for_a_room_the_primary_session_has_not() {
        // #272 review round 9: USE PASS warms a room in the background, on a
        // provider that cannot read the room's posture — and the primary
        // session joins only once that prefetch is ready, which, with every
        // live route to the host failing, takes a knock. The prefetch's cap
        // carries the pass's cards with no posture, yields to any cap the
        // primary session sends, and overrides none it sent, save as the next
        // test says.
        let key = [4u8; 32];
        let card = "{\"nodeId\":\"n\",\"ck\":\"Y2s=\",\"kxPk\":\"ab\",\"issuedAt\":1,\"sig\":\"ff\"}";
        let prefetch_payload = payload(key, &format!(",\"prefetch\":true,\"chiaMode\":true,\"publicRoom\":false,\"seq\":900,\"passPrivate\":true,\"memberCards\":[{card}]"));
        let cap = parse_room_cap(&prefetch_payload).unwrap();
        assert!(cap.prefetch && cap.pass_private);
        assert_eq!(cap.public_room, None, "a prefetch cannot read the posture, whatever it sent");
        assert!(cap.seq == 0, "yields to any cap of the primary session");
        assert!(cap.may_use_cards() && !cap.may_share_card() && !cap.hands_out_own_card(true, true));
        assert!(cap.may_read());
        let bare = parse_room_cap(&payload(key, ",\"prefetch\":true")).unwrap();
        assert!(bare.prefetch && !bare.pass_private && !bare.may_use_cards(), "no cards: nothing to use, the room is held for its key alone");
        let bundled = parse_room_cap(&payload(decode_room_key(BUNDLED_ROOM_KEYS_B64[0]).unwrap(), ",\"prefetch\":true")).unwrap();
        assert_eq!(bundled.public_room, Some(true), "the bundled key is public space: held for the beacon fall-through, no cards");
        assert!(!bundled.may_use_cards() && !bundled.may_read());

        let rooms = Mutex::new(HashMap::new());
        let persisted = std::sync::Mutex::new(Vec::new());
        let hook = |room: &str, c: &ChiaRoomCap| persisted.lock().unwrap().push((room.to_string(), c.seq));
        // 1. Nothing held: the prefetch's cap is installed, and not persisted.
        let held = ingest_room_cap(&rooms, "r", &prefetch_payload, hook).unwrap();
        assert!(held.prefetch && held.may_use_cards());
        assert_eq!(rooms.lock().unwrap()["r"].seq, 0);
        assert!(persisted.lock().unwrap().is_empty(), "a prefetch's word is for this process");
        // 2. The primary session speaks (any seq): its cap replaces the prefetch's.
        let primary = ingest_room_cap(&rooms, "r", &payload(key, ",\"publicRoom\":false,\"seq\":5"), hook).unwrap();
        assert!(!primary.prefetch && primary.may_share_card());
        assert_eq!(*persisted.lock().unwrap(), vec![("r".to_string(), 5)]);
        // 3. A later prefetch (the room re-warmed after a leave) changes nothing
        //    of it, and hands back the cap held so its cards are filed under it.
        let back = ingest_room_cap(&rooms, "r", &prefetch_payload, hook).unwrap();
        assert_eq!(back, primary, "the primary session's posture and switches stand");
        assert_eq!(rooms.lock().unwrap()["r"], primary);
        assert_eq!(persisted.lock().unwrap().len(), 1);
        // 4. A cap restored from disk uses no cards: a prefetch replaces it, as
        //    the primary session's first cap would.
        rooms.lock().unwrap().insert("s".to_string(), ChiaRoomCap { restored: true, public_room: Some(false), ..parse_room_cap(&payload(key, "")).unwrap() });
        let over = ingest_room_cap(&rooms, "s", &prefetch_payload, hook).unwrap();
        assert!(over.prefetch && !over.restored && over.may_use_cards());
        // 5. A prefetch replaces an earlier prefetch (a fresher seed); the
        //    room's own switch off, its cards stay unused.
        let again = ingest_room_cap(&rooms, "s", &payload(key, &format!(",\"prefetch\":true,\"shareCard\":false,\"passPrivate\":true,\"memberCards\":[{card}]")), hook).unwrap();
        assert!(again.prefetch && !again.share_card && !again.may_use_cards());
        assert_eq!(persisted.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_private_invite_counts_beside_a_session_that_came_without_a_card() {
        // The player walked into the room by a door, whose address carries no
        // card, or jumped into it by a pass from when it was public. Nobody
        // answered, so the session left without learning the posture. The
        // private invite in their list is warmed after that: its cards count,
        // or the node would never knock on the computer they name.
        let key = [4u8; 32];
        let card = "{\"nodeId\":\"n\",\"ck\":\"Y2s=\",\"kxPk\":\"ab\",\"issuedAt\":1,\"sig\":\"ff\"}";
        let invite = |key: [u8; 32]| payload(key, &format!(",\"prefetch\":true,\"passPrivate\":true,\"memberCards\":[{card}]"));
        let rooms = Mutex::new(HashMap::new());
        let persisted = std::sync::Mutex::new(0);
        let hook = |_: &str, _: &ChiaRoomCap| *persisted.lock().unwrap() += 1;
        let ingest = |room: &str, payload: &[u8]| ingest_room_cap(&rooms, room, payload, hook).unwrap();

        let session = ingest("r", &payload(key, ",\"publicRoom\":null,\"seq\":7"));
        assert!(!session.may_use_cards(), "no card came with it, and it cannot say the posture");
        // A pass to a public room, which carries no card, adds nothing.
        assert_eq!(ingest("r", &payload(key, ",\"prefetch\":true")), session);
        let with = ingest("r", &invite(key));
        assert!(with.may_use_cards(), "the invite's cards are filed, and its host knocked on");
        assert!(!with.may_share_card() && !with.hands_out_own_card(true, true), "ours still waits for the posture");
        assert_eq!(with, ChiaRoomCap { pass_private: true, ..session.clone() }, "all else the session said stands");
        assert_eq!(rooms.lock().unwrap()["r"], with);
        // The session's next cap has the last word, as before.
        let public = ingest("r", &payload(key, ",\"publicRoom\":true,\"seq\":8"));
        assert!(!public.may_use_cards());
        assert_eq!(ingest("r", &invite(key)), public, "known to be public: no card is used, whatever a pass says");
        assert!(!ingest("off", &payload(key, ",\"publicRoom\":null,\"shareCard\":false,\"seq\":9")).share_card);
        assert!(!ingest("off", &invite(key)).may_use_cards(), "nor against the room's own switch");
        // Under another key than the invite's, as by a door whose address was
        // made on a computer that had not the room's own at hand: nobody
        // answered under that one, and the invite's cards are good for the
        // invite's. A pass without a card is no better word than the session's.
        let other = [5u8; 32];
        let keyed = ingest("k", &payload(key, ",\"publicRoom\":null,\"seq\":10"));
        assert_eq!(ingest("k", &payload(other, ",\"prefetch\":true")), keyed);
        let by_invite = ingest("k", &invite(other));
        assert!(by_invite.prefetch && by_invite.room_key == other && by_invite.may_use_cards());
        assert_eq!(rooms.lock().unwrap()["k"], by_invite);
        // The session's next cap has the last word there too.
        assert_eq!(ingest("k", &payload(key, ",\"publicRoom\":false,\"seq\":11")).room_key, key);
        // One that knows the posture stands. One that came by an earlier invite,
        // with its card, does not: the list's is the one the player was given
        // last, say the owner's own after a guest's.
        let known = ingest("k", &payload(key, ",\"publicRoom\":false,\"seq\":12"));
        assert_eq!(ingest("k", &invite(other)), known);
        let carded = ingest("c", &payload(key, &format!(",\"publicRoom\":null,\"passPrivate\":true,\"memberCards\":[{card}],\"seq\":13")));
        assert!(carded.may_use_cards());
        assert_eq!(ingest("c", &payload(other, ",\"prefetch\":true")), carded, "a pass without a card is no better word than that");
        let newest = ingest("c", &invite(other));
        assert!(newest.prefetch && newest.room_key == other && newest.may_use_cards());
        // The key goes to the invite's, and Share Card stays off as the session
        // had it: the list's cap may be from before the player turned it.
        assert!(!ingest("m", &payload(key, ",\"publicRoom\":null,\"shareCard\":false,\"seq\":14")).share_card);
        let muted = ingest("m", &invite(other));
        assert!(muted.prefetch && muted.room_key == other);
        assert!(!muted.share_card && !muted.may_use_cards(), "no card is used, and nobody is knocked on, against the room's own switch");
        assert_eq!(rooms.lock().unwrap()["m"], muted);
        // It stays off for the list's next cap, which may be from before the
        // switch was turned as well, whichever key that brings.
        for key in [other, [6u8; 32], key] {
            let next = ingest("m", &invite(key));
            assert!(next.prefetch && next.room_key == key && !next.share_card && !next.may_use_cards());
        }
        // And an earlier cap of the session is a straggler still: dropped, with
        // the switch as it was then, its key, and whom it says it waits for.
        let held = rooms.lock().unwrap()["m"].clone();
        let waits = format!(",\"publicRoom\":null,\"seq\":13,\"awaited\":true,\"passPrivate\":true,\"memberCards\":[{card}]");
        let straggler = payload(key, &waits);
        let dropped = ingest_room_cap(&rooms, "m", &straggler, hook);
        assert!(dropped.is_none() && cap_awaited(dropped.as_ref(), &straggler).is_none());
        assert_eq!(rooms.lock().unwrap()["m"], held);
        // The session's next cap turns it on again, and the list's after that.
        assert!(ingest("m", &payload(key, ",\"publicRoom\":null,\"seq\":15")).share_card);
        assert!(ingest("m", &invite(other)).may_use_cards());
        assert_eq!(*persisted.lock().unwrap(), 9, "each of the sessions' own caps, and none of the list's");
        // The list's cap is a straggler as well where it was sent before the
        // session's: neither its key nor whom it names for a knock counts, by
        // the session's key or another, nor once a later one of the list's
        // stands in the session's place.
        let listed = |key: [u8; 32], node: &str, seq: u64| {
            let card = card.replace("\"n\"", &format!("\"{node}\""));
            payload(key, &format!(",\"prefetch\":true,\"seq\":{seq},\"awaited\":true,\"passPrivate\":true,\"memberCards\":[{card}]"))
        };
        let names = |room: &str, payload: &[u8]| cap_awaited(ingest_room_cap(&rooms, room, payload, hook).as_ref(), payload);
        let newer = ingest("late", &payload(key, ",\"publicRoom\":null,\"seq\":20"));
        for key in [key, other] {
            assert_eq!(names("late", &listed(key, "earlier", 19)), None);
            assert_eq!(rooms.lock().unwrap()["late"], newer);
        }
        assert_eq!(names("late", &listed(other, "list", 21)), Some(vec!["list".to_string()]));
        let stands = rooms.lock().unwrap()["late"].clone();
        assert!(stands.prefetch && stands.room_key == other);
        assert_eq!(names("late", &listed(key, "earlier", 19)), None);
        assert_eq!(rooms.lock().unwrap()["late"], stands);
    }

    #[test]
    fn p6b_share_card_toggle_rides_the_cap_and_its_file() {
        let key = [4u8; 32];
        let on = parse_room_cap(&payload(key, ",\"publicRoom\":false")).unwrap();
        assert!(on.share_card, "absent means on (older browsers)");
        let off = parse_room_cap(&payload(key, ",\"publicRoom\":false,\"shareCard\":false")).unwrap();
        assert!(!off.share_card && !off.may_share_card());
        assert!(!on.same_posture(&off), "the toggle is posture: a change is logged");
        // The persisted shape carries it, and a file from before P6b (no
        // shareCard) loads as on.
        let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(key);
        let written = PersistedCap { room_key_b64: b64.clone(), chia_mode: false, public_room: Some(false), share_card: false, commons: false };
        let text = serde_json::to_string(&written).unwrap();
        assert!(text.contains("\"shareCard\":false"));
        // A node rolled back to a build before stage 4 PR 12 cannot parse a
        // cap file without `chiaMode`, so the field stays in the file.
        assert!(text.contains("\"chiaMode\":false"), "{text}");
        let back: PersistedCap = serde_json::from_str(&text).unwrap();
        assert!(!back.share_card, "the toggle survives a restart");
        let older: PersistedCap =
            serde_json::from_str(&format!("{{\"roomKeyB64\":\"{b64}\",\"chiaMode\":true,\"publicRoom\":false}}")).unwrap();
        assert!(older.share_card);
        // A file without `chiaMode` loads too: nothing reads the field.
        let newer: PersistedCap = serde_json::from_str(&format!("{{\"roomKeyB64\":\"{b64}\",\"publicRoom\":false}}")).unwrap();
        assert!(newer.share_card && newer.public_room == Some(false));
    }

    /// 🌐 The lobby chat and the board of the market: everybody's, so public
    /// whatever else the cap says, also after a restart. A cap or a file from
    /// before there was any is a room's.
    #[test]
    fn what_is_everybodys_is_public_and_says_so_in_the_cap_and_its_file() {
        let key = [4u8; 32];
        let cap = parse_room_cap(&payload(key, ",\"publicRoom\":false,\"commons\":true")).unwrap();
        assert!(cap.commons && cap.public_room == Some(true));
        assert!(!cap.may_read() && !cap.may_use_cards() && !cap.may_share_card(), "nothing on Chia is read for it, and no card used");
        let room = parse_room_cap(&payload(key, ",\"publicRoom\":true")).unwrap();
        assert!(!room.commons && !room.same_posture(&cap));
        let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(key);
        let written = PersistedCap { room_key_b64: b64.clone(), chia_mode: false, public_room: cap.public_room, share_card: true, commons: cap.commons };
        let back: PersistedCap = serde_json::from_str(&serde_json::to_string(&written).unwrap()).unwrap();
        assert!(back.commons);
        let older: PersistedCap = serde_json::from_str(&format!("{{\"roomKeyB64\":\"{b64}\",\"publicRoom\":true}}")).unwrap();
        assert!(!older.commons);
    }

    #[test]
    fn p6b_member_cards_are_verified_and_filed_under_the_room_but_never_our_own() {
        let me = iroh::SecretKey::generate();
        let a = iroh::SecretKey::generate();
        let b = iroh::SecretKey::generate();
        let now = 1_700_000_000u64;
        let card_a = crate::chia_contact::make_card(&a, &[7u8; 32], now);
        let card_me = crate::chia_contact::make_card(&me, &[8u8; 32], now);
        let mut card_b = crate::chia_contact::make_card(&b, &[9u8; 32], now);
        card_b.issued_at += 1; // signature no longer matches
        let cards = serde_json::to_string(&vec![card_a.clone(), card_me, card_b]).unwrap();
        let body = payload([4u8; 32], &format!(",\"publicRoom\":false,\"memberCards\":{cards}"));
        let peers = Mutex::new(crate::chia_contact::PeerBook::default());
        let dir = std::env::temp_dir().join(format!("ssf-member-cards-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(crate::chia_contact::PEERS_FILE);
        let filed = file_member_cards(&peers, &path, &me.public(), "room-x", &body, now);
        assert_eq!(filed, 1, "one good card of another node");
        assert_eq!(crate::chia_contact::PeerBook::load(&path).peers.len(), 1, "saved where it was told");
        let book = peers.lock().unwrap();
        assert_eq!(book.peers.len(), 1);
        let entry = &book.peers[&a.public().to_string()];
        assert_eq!(entry.ck.as_deref(), Some(card_a.ck.as_str()));
        assert!(entry.rooms.contains("room-x"));
        drop(book);
        assert_eq!(file_member_cards(&peers, &path, &me.public(), "room-x", &body, now), 0, "filed once");
        assert_eq!(file_member_cards(&peers, &path, &me.public(), "room-x", &payload([4u8; 32], ""), now), 0, "no cards, nothing");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
