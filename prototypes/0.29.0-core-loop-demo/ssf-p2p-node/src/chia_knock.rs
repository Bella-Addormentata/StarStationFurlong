//! #231 P6b: the KNOCK BOOK — what this node knocked for (the joiner's side),
//! what it read from its own inbox (the host's side) — and the rendezvous
//! schedule both sides dial on.
//!
//! A knock is a record (kind 2, `chia_lane::KnockV2`) a joiner J writes for a
//! host H it could not reach: after the direct dial ladder AND the hold on H's
//! own presence addresses failed, once per (J, H) per era. It rides sealed to
//! H's contact-card key under H's INBOX hint for the room's lane, so only H
//! learns that J wants in, and which room (named by a lane id, never by its
//! id). The chain is then the shared clock: the block that CONFIRMED the knock,
//! `h`, is read by both off the knock's own coin under H's inbox hint (J finds
//! it as the child of the coin it spent), and both dial at the same heights
//! after it — `h + 10n` for
//! n = 1..6 (twenty minutes of near-continuous holds, since a hold window is
//! about ten blocks long), then every tenth beat (320 blocks) for the rest of
//! two eras — so a hold started on one side meets a hold started on the other
//! and the two NATs are open at once. The first link ends the dance: a
//! connected target is never dialed. No further spend: the schedule is
//! derived from `h`, never written.
//!
//! One knock goes without that hold: where H's card came after the last dial to
//! H had ended (`crate::knock_without_a_call`).
//!
//! A confirmation is final here only once a lookup on the agreed lane finds the
//! knock's coin unmoved [`SETTLED_DEPTH`] blocks deep — never by age alone,
//! since the node may have been away, or its lookups failing, while a
//! reorganization moved it (#272 review round 8); until then both sides look
//! the coin up again each tick, and a reorganization that moves the block that
//! holds it moves both clocks with it, one that drops the block stops them, and
//! one that moves it outside its era voids the knock on both sides (round 7).
#![cfg(feature = "chia-read")]

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::chia_lane::{era_of, ERA_BLOCKS};
use crate::chia_watch::DEFAULT_BEAT_BLOCKS;

/// Beside the other node files, 0600 like them.
pub const KNOCKS_FILE: &str = "knocks.json";
/// The near-term rendezvous: a boundary every this many blocks after the
/// confirmation height, this many times (about twenty minutes).
pub const RENDEZVOUS_NEAR_STEP: u32 = 10;
pub const RENDEZVOUS_NEAR_COUNT: u32 = 6;
/// Then every tenth beat for the rest of the span.
pub const RENDEZVOUS_FAR_STEP: u32 = 10 * DEFAULT_BEAT_BLOCKS;
/// How long after its confirmation a knock is dialed on: two eras, the
/// record's own validity.
pub const RENDEZVOUS_SPAN: u32 = 2 * ERA_BLOCKS;
/// A confirmation is judged again every tick until a lookup on the agreed lane
/// finds it unmoved this many blocks (about ten minutes) deep: a reorganization
/// can move the block that holds a knock, or drop it, and both sides' clocks
/// must follow (#272 review round 7). Chia's reorganizations are rare and
/// shallow — a few blocks — so one found this deep is final here, which also
/// bounds the lookups a tick makes.
pub const SETTLED_DEPTH: u32 = 32;
/// Entries kept per side, oldest first out.
pub const MAX_SENT: usize = 256;
pub const MAX_INBOX: usize = 256;
/// Knocks waiting for the publisher at once.
pub const MAX_QUEUE: usize = 64;
/// How long the player counts as waiting for a room after a page said so
/// ([`KnockAsks::ask`]), in seconds: half an hour. A dial has to fail by
/// every path first, which takes about five minutes, and the lobby dish
/// gives each of its coins once in ten, so a shorter time could end before
/// the knock it is for can be written.
pub const AWAITED_FOR_SECS: u64 = 30 * 60;
/// Rooms remembered as waited for at once; past it the one said longest ago
/// is forgotten.
pub const MAX_AWAITED_ROOMS: usize = 32;
/// How long a knock that was asked for is kept for a turn of LIST ME
/// ([`KnockAsks::keep`]), in seconds, and how many are kept at once, the
/// oldest dropped.
pub const KEPT_FOR_SECS: u64 = AWAITED_FOR_SECS;
pub const MAX_KEPT: usize = MAX_QUEUE;
/// How long after the knock on a computer was last asked for this node's clock
/// asks for it again ([`KnockAsks::is_due`]), in seconds: ten minutes, in which
/// a computer that nobody answered for was called twice before the calls went
/// by a rule (`crate::calls`), each call asking for the knock at its end. One
/// that the publisher gave up after its tries is not tried again at once so,
/// and one that waits for LIST ME is kept for as long as it is asked for: this
/// is well inside [`KEPT_FOR_SECS`].
pub const ASK_AGAIN_SECS: u64 = 10 * 60;
/// For how many computers that is remembered at once, the one asked for longest
/// ago forgotten.
pub const MAX_ASKED_HOSTS: usize = 256;

/// #231 P6b (#272 review round 14): may rung 6 queue a knock? Only while BOTH
/// halves of a knock run on this node: the publisher — the queue's consumer,
/// which spends the knock — and the watcher, which judges the sent knock by
/// the chain's word and dials the host at every rendezvous height it sets.
/// Publishing without watching (`SSF_CHIA_WATCH=0`) would spend a coin on a
/// knock whose sender never dials: the host alone would, at a peer every live
/// route had already failed to reach.
pub fn knocks_available(publishing: bool, watching: bool) -> bool {
    publishing && watching
}

/// The first rendezvous boundary strictly above `after` for a knock confirmed
/// at `confirmed`, or `None` once the span is over.
pub fn next_boundary_after(confirmed: u32, after: u32) -> Option<u32> {
    if confirmed == 0 {
        return None;
    }
    let near_end = confirmed.saturating_add(RENDEZVOUS_NEAR_STEP * RENDEZVOUS_NEAR_COUNT);
    if after < near_end {
        let n = if after < confirmed { 1 } else { (after - confirmed) / RENDEZVOUS_NEAR_STEP + 1 };
        let b = confirmed.saturating_add(n * RENDEZVOUS_NEAR_STEP);
        if b <= near_end {
            return Some(b);
        }
    }
    let k = if after < near_end { 1 } else { (after - near_end) / RENDEZVOUS_FAR_STEP + 1 };
    let b = near_end.saturating_add(k * RENDEZVOUS_FAR_STEP);
    (b <= confirmed.saturating_add(RENDEZVOUS_SPAN)).then_some(b)
}

/// Is a boundary of a knock confirmed at `confirmed` inside `(last, peak]`?
pub fn rendezvous_due(confirmed: u32, last: u32, peak: u32) -> bool {
    peak > last && next_boundary_after(confirmed, last).is_some_and(|b| b <= peak)
}

/// Is a knock confirmed at `confirmed` deep enough at chain peak `peak` for a
/// lookup that finds it there to make it final?
pub fn settled(confirmed: u32, peak: u32) -> bool {
    confirmed != 0 && peak >= confirmed.saturating_add(SETTLED_DEPTH)
}

/// Is a coin found at `confirmed` by a lookup judged at `seen_at` (the height
/// the answering peers stood at; `None`: undated) settled at agreed peak
/// `peak` (#272 review round 10)? Only when it stands [`SETTLED_DEPTH`] deep
/// BOTH at the peak and at the lookup's own height: peers behind the peak
/// prove the coin only as deep as they see it, and an undated lookup proves
/// no depth at all, however far the peak has gone.
pub fn settled_by(confirmed: u32, peak: u32, seen_at: Option<u32>) -> bool {
    settled(confirmed, peak) && seen_at.is_some_and(|seen| settled(confirmed, seen))
}

/// A knock that was asked for, at the end of a dial that nobody answered or by
/// this node's clock after it (`crate::knock_without_a_call`), waiting for the
/// publisher (RAM only: one not yet sent is asked for again anyway).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KnockRequest {
    pub room: String,
    /// The host's node id. A knock's burner key is bound to it as well as
    /// to the inbox hint (`chia_publish::knock_slot`), so two hosts whose
    /// cards name one contact key each have a knock key of their own.
    pub host: String,
    pub ck_host: [u8; 32],
    /// The host's contact-card key the knock is sealed to.
    pub kx_host: [u8; 32],
    /// Failed attempts to send it so far (the publisher drops it after
    /// `chia_publish::MAX_KNOCK_ATTEMPTS`). The knock is written from its
    /// own burner key
    /// K(h), and a try that only waited, for a mojo ready in the lobby dish,
    /// for the fuse on the edition's gifts, for a spend still settling or for
    /// a chain that did not answer, is none (stage 4 design §5.2,
    /// `chia_publish::knock_attempt_counts`). A knock found already written
    /// by its own key (`chia_publish::claim_write::AlreadyKnocked`), or
    /// withdrawn at spend time (`chia_publish::Withdrawn`), uses none either
    /// way and is dropped, not tried again.
    pub attempts: u8,
}

/// Queue a request, once per (room, host); bounded, the oldest dropped.
pub fn enqueue(queue: &mut VecDeque<KnockRequest>, req: KnockRequest) -> bool {
    if queue.iter().any(|q| q.room == req.room && q.host == req.host) {
        return false;
    }
    while queue.len() >= MAX_QUEUE {
        queue.pop_front();
    }
    queue.push_back(req);
    true
}

/// The request the knock arm tries next, and whether the player waits for
/// it: the first queued one `awaited` says so of; else the first, where
/// the arm takes the others at this tick (`others`), and none where it
/// does not. The rest keep their order. While the player waits for a knock
/// the arm tries that one alone, on a rest of its own
/// (`chia_publish::AwaitedKnocks`, `chia_publish::KnockRests`), so `others`
/// is off then. Only a build that writes has a knock arm to ask.
#[cfg(feature = "chia-publish")]
pub fn next_request(queue: &mut VecDeque<KnockRequest>, awaited: impl Fn(&KnockRequest) -> bool, others: bool) -> Option<(KnockRequest, bool)> {
    match queue.iter().position(awaited) {
        Some(at) => queue.remove(at).map(|req| (req, true)),
        None if others => queue.pop_front().map(|req| (req, false)),
        None => None,
    }
}

/// What the pages said the player waits for, the knocks that were asked for
/// and could not be queued, and when the knock on each computer was last asked
/// for (RAM only, like the queue).
///
/// **Waited for.** A page says so on a room's `cap` when the player has
/// just asked for that room, by pasting its pass or opening its link
/// (`chia_rooms::cap_awaited`; the page's `roomAsked.ts` names every such
/// ask). For [`AWAITED_FOR_SECS`] from the last cap that says it, and while
/// a page of the game has the room open and nobody whom this node is linked
/// to there has brought it (`crate::knock_awaited`), a knock for that room is
/// tried before the node's other writes and does not wait behind its own
/// listing or its other knocks (`chia_publish::SpacedFrom::Only`), so what the
/// player waits out is the chain's time and not the node's own turns. Every
/// other knock keeps its turn and its spacing.
///
/// **Whom the pass names.** The same cap says which computers the room's
/// pass names by their contact cards, in the pass's order. The first is the
/// one it was made on, as a rule the friend's who has just sent it, and so
/// the one most likely to be on: where knocks on several of them are asked
/// for, theirs goes first ([`KnockAsks::place`]). A dial to any of them asks
/// for the knock, whatever room it was begun for
/// ([`KnockAsks::rooms_naming`], `crate::rooms_waiting_on`).
///
/// **Kept.** A knock that is asked for while LIST ME is off, or while no
/// publisher runs, is not queued: a knock is a Phone Book write, and the
/// player's switch covers it. Its request is kept here instead, for
/// [`KEPT_FOR_SECS`] and [`MAX_KEPT`] at once, and queued by the publisher at
/// its first tick with LIST ME on (`chia_publish::queue_kept_knocks`), where a
/// page still has the room open. Without that a player who turned LIST ME on
/// after the dial had failed, which is where a node on a network of real
/// coins starts, got no knock until it was asked for again. Kept, a
/// request writes nothing and is shown to nobody; LIST ME turned off by
/// the player forgets it ([`KnockAsks::forget_kept`]).
///
/// **By the clock.** A computer that nobody answered for is called again once
/// an hour at most for as long as nothing says that it is back, and as a rule
/// not at all where the two were never linked (`crate::calls`), so for long no
/// dial ends that would ask for its knock. Nor does a page say anything of it
/// where its room stands still. This node's own clock asks then
/// (`crate::knock_without_a_call`), [`ASK_AGAIN_SECS`] after the knock on that
/// computer was last asked for, by a dial's end or by the clock
/// ([`KnockAsks::is_due`]), and whatever the room: one knock is written for a
/// host and era.
///
/// All three times are kept by two clocks ([`Moment`]), as the page keeps its
/// own half hour.
#[derive(Debug, Default)]
pub struct KnockAsks {
    asked: HashMap<String, Asked>,
    kept: VecDeque<(KnockRequest, Moment)>,
    /// When the knock on a computer was last asked for, by its node id.
    hosts: HashMap<String, Moment>,
}

/// What a page said last of a room the player waits for: when, and whom the
/// room's pass names (`chia_rooms::cap_awaited`).
#[derive(Debug)]
struct Asked {
    at: Moment,
    named: Vec<String>,
}

/// A moment by two clocks, of which the one that says more counts
/// ([`Moment::within`]). The wall clock runs on while the computer sleeps,
/// which an `Instant` does not do on Linux and macOS: an ask of last
/// night's is over when the lid is opened in the morning. And an `Instant`
/// is never set back: an ask does not count again hours later, when a wall
/// clock that was set back gets to it once more.
#[derive(Clone, Copy, Debug)]
pub struct Moment {
    wall: u64,
    steady: Instant,
}

impl Moment {
    pub fn now() -> Self {
        Self { wall: crate::chia_resolve::unix_now(), steady: Instant::now() }
    }

    /// One for a test, by the unix second and by the other clock.
    #[cfg(test)]
    pub(crate) fn of(wall: u64, steady: Instant) -> Self {
        Self { wall, steady }
    }

    /// Whether fewer than `secs` seconds have passed at `now` since this
    /// moment, by both clocks. A wall clock that stands before it was set
    /// back since and says nothing: the other one decides.
    pub(crate) fn within(&self, now: Moment, secs: u64) -> bool {
        now.wall.saturating_sub(self.wall) < secs && now.steady.saturating_duration_since(self.steady).as_secs() < secs
    }
}

impl KnockAsks {
    /// A page said at `now` that the player waits for `room`, whose pass
    /// names the computers `named`. A cap that names none, as of a session
    /// that came by a door, leaves those an earlier one named. Bounded: what
    /// was said longer than [`AWAITED_FOR_SECS`] ago goes, and past
    /// [`MAX_AWAITED_ROOMS`] the room said longest ago.
    pub fn ask(&mut self, room: &str, named: Vec<String>, now: Moment) {
        self.asked.retain(|_, asked| asked.at.within(now, AWAITED_FOR_SECS));
        if self.asked.len() >= MAX_AWAITED_ROOMS && !self.asked.contains_key(room) {
            if let Some(oldest) = self.asked.iter().min_by_key(|(room, asked)| (asked.at.steady, (*room).clone())).map(|(room, _)| room.clone()) {
                self.asked.remove(&oldest);
            }
        }
        let asked = self.asked.entry(room.to_string()).or_insert_with(|| Asked { at: now, named: Vec::new() });
        asked.at = now;
        if !named.is_empty() {
            asked.named = named;
        }
    }

    /// Whether a page said within [`AWAITED_FOR_SECS`] before `now` that the
    /// player waits for `room`.
    pub fn awaited(&self, room: &str, now: Moment) -> bool {
        self.asked.get(room).is_some_and(|asked| asked.at.within(now, AWAITED_FOR_SECS))
    }

    /// The rooms a page said within [`AWAITED_FOR_SECS`] before `now` that the
    /// player waits for, and whose pass names the computer `host`: the one
    /// asked for last first.
    pub fn rooms_naming(&self, host: &str, now: Moment) -> Vec<String> {
        let mut rooms: Vec<(&String, &Asked)> =
            self.asked.iter().filter(|(_, asked)| asked.at.within(now, AWAITED_FOR_SECS) && asked.named.iter().any(|named| named == host)).collect();
        rooms.sort_by_key(|(room, asked)| (std::cmp::Reverse(asked.at.steady), room.as_str()));
        rooms.into_iter().map(|(room, _)| room.clone()).collect()
    }

    /// Where `host` stands among the computers that the pass of `room` names,
    /// counted from 0, and `usize::MAX` for one it does not name: the order the
    /// knocks the player waits for go out in (`chia_publish::AwaitedKnocks`).
    #[cfg(feature = "chia-publish")]
    pub fn place(&self, room: &str, host: &str) -> usize {
        self.asked.get(room).and_then(|asked| asked.named.iter().position(|named| named == host)).unwrap_or(usize::MAX)
    }

    /// Keep `req`, which was asked for at `now` and this node could not
    /// queue. Once per (room, host): a later request takes the earlier one's
    /// place, with its own time. Bounded, the oldest dropped. Whether it is
    /// new: none for the same room and host was kept that would still be
    /// taken, so the log says it, or says it again.
    pub fn keep(&mut self, req: KnockRequest, now: Moment) -> bool {
        let before = self.kept.iter().position(|(kept, _)| kept.room == req.room && kept.host == req.host).and_then(|at| self.kept.remove(at));
        while self.kept.len() >= MAX_KEPT {
            self.kept.pop_front();
        }
        self.kept.push_back((req, now));
        !before.is_some_and(|(_, at)| at.within(now, KEPT_FOR_SECS))
    }

    /// The knock on the computer `host` is asked for at `now`, whatever the
    /// room. Bounded, the one asked for longest ago forgotten.
    pub fn asked_for(&mut self, host: &str, now: Moment) {
        if self.hosts.len() >= MAX_ASKED_HOSTS && !self.hosts.contains_key(host) {
            self.hosts.retain(|_, at| at.within(now, ASK_AGAIN_SECS));
            if self.hosts.len() >= MAX_ASKED_HOSTS {
                if let Some(oldest) = self.hosts.iter().min_by_key(|(_, at)| at.steady).map(|(host, _)| host.clone()) {
                    self.hosts.remove(&oldest);
                }
            }
        }
        self.hosts.insert(host.to_string(), now);
    }

    /// 📞 Whether this node's clock is to ask at `now` for the knock on the
    /// computer `host`, whom nobody answered for: [`ASK_AGAIN_SECS`] after it
    /// was last asked for ([`KnockAsks::asked_for`]).
    pub fn is_due(&self, host: &str, now: Moment) -> bool {
        !self.hosts.get(host).is_some_and(|at| at.within(now, ASK_AGAIN_SECS))
    }

    /// The kept requests that were asked for within [`KEPT_FOR_SECS`] before
    /// `now` and whose room a page has open (`open`), oldest first, taken
    /// out of the list. The older ones are dropped: nobody has asked for them
    /// since. One whose room no page has open, its pass
    /// taken off the list or the game closed, is not wanted now: it stays for
    /// the rest of its time, in case the room is opened again.
    pub fn take_kept(&mut self, now: Moment, open: impl Fn(&str) -> bool) -> Vec<KnockRequest> {
        let (wanted, left): (VecDeque<_>, VecDeque<_>) = self.kept.drain(..).filter(|(_, at)| at.within(now, KEPT_FOR_SECS)).partition(|(req, _)| open(&req.room));
        self.kept = left;
        wanted.into_iter().map(|(req, _)| req).collect()
    }

    /// Forget the kept requests: the player turned LIST ME off, and that
    /// word covers the knocks not yet written. This node's clock asks for them
    /// anew at its next turn, so that they are there at a turn to on soon after.
    pub fn forget_kept(&mut self) {
        self.kept.clear();
        self.hosts.clear();
    }
}

/// What the log says of a knock that is given up for now, and of what brings
/// the next: it is asked for again at the end of the next call to its host
/// that nobody answers, and by this node's clock while none is made
/// ([`KnockAsks::is_due`]). In either case only while its contact card is held.
pub const ASKED_AGAIN: &str = "asked for again while the game names that computer, holds its contact card and has no link with it";

/// The request to make again for `lost`, a knock of ours that never landed
/// ([`crate::chia_resolve::WriteStanding::Dead`]): the host never saw it, and
/// what asked for it is long over, so it is made again here and
/// does not wait for the next ask ([`ASKED_AGAIN`]). `None` once its era is
/// over at the agreed peak `peak`, or when we hold no card of the host's any
/// more (`keys`: the card's two keys).
pub fn knock_again(lost: &SentKnock, peak: Option<u32>, keys: Option<([u8; 32], [u8; 32])>) -> Option<KnockRequest> {
    let (ck_host, kx_host) = keys?;
    (era_of(peak?) == lost.era).then(|| KnockRequest { room: lost.room.clone(), host: lost.host.clone(), ck_host, kx_host, attempts: 0 })
}

/// A knock this node wrote.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SentKnock {
    pub host: String,
    pub room: String,
    pub era: u64,
    /// The inbox hint written under, hex (what the operator can look up).
    pub hint: String,
    /// The parent of the knock's own coin, hex: the coin whose spend made the
    /// coin carrying the knock under the hint, which is how the knock is found
    /// again and judged ([`crate::chia_resolve::write_standing`]) — its spent
    /// flag alone proves nothing, since a dropped knock's coin goes to the next
    /// write. For a burner's knock, always the first write of its key, it is
    /// the gift g, and `parked` names the dish coin F the spend consumed
    /// (stage 4 design §4.1, §4.4); for a knock an older version had the SSF
    /// wallet pay for, it is also the input the spend consumed. With `hint`
    /// it names the entry in the book.
    pub coin_id: String,
    /// The digest of the memo the knock carried, hex
    /// ([`crate::chia_resolve::memo_digest`] of its sealed knock): the coin
    /// under the hint confirms the knock only if its output carries that
    /// memo ([`crate::chia_resolve::child_under_hint`]) — the knock the host
    /// opens — so the same coin made again by the next write from the input
    /// (which may be a knock to another host) is told apart. A digest of
    /// public chain data: it holds no key material. Empty in an entry an
    /// older node wrote, which is judged by its hint alone.
    #[serde(default)]
    pub memo: String,
    pub pushed_at: u64,
    /// 0 until the spend confirmed.
    #[serde(default)]
    pub confirmed_height: u32,
    /// The peak at the last dial-back planned from this knock (the boundary
    /// clock resumes above it); set to the confirmation height on confirming.
    #[serde(default)]
    pub last_rendezvous: u32,
    /// True once a lookup on the agreed lane found the knock's coin unmoved
    /// [`SETTLED_DEPTH`] blocks deep: final, looked up no more (#272 review
    /// round 8). Age alone never settles a knock.
    #[serde(default)]
    pub settled: bool,
    /// The wallet lease's number for the knock's spend (#272 review round 12):
    /// while the lease still holds it (parked, or settling), an input listed
    /// spent with no coin under the hint is a fork between the two lookups —
    /// the lease pushes the spend again — not the coin's going to another
    /// write of ours ([`crate::chia_resolve::write_standing`]). `None` in an
    /// entry an older node wrote.
    #[serde(default)]
    pub spend: Option<u64>,
    /// The on-chain input the wallet lease parked for the knock's spend, hex,
    /// which the input's spent height and the lease's word are read at
    /// ([`crate::chia_resolve::WriteCoins::filed`]): the dish coin F for a
    /// burner's first knock, whose `coin_id` is the gift g, and the same coin
    /// as `coin_id` for every other knock (stage 4 design §4.1, §4.4). Empty
    /// in an entry an older node wrote, whose one coin is both.
    #[serde(default)]
    pub parked: String,
    /// Who paid for the knock, as the lease parked its spend: the payer's
    /// puzzle hash, hex, as the publisher's payer writes it (the SSF wallet's
    /// for a knock it pays for, a burner's for a burner's), filed as text and
    /// never parsed back, for the burner writers to tell a burner's knock from
    /// the wallet's (stage 4 design §4.4, PR 10). Every knock this build
    /// writes names one. `None` in an entry an
    /// older node wrote, whose knock the SSF wallet paid for.
    #[serde(default)]
    pub payer: Option<String>,
}

/// A knock read from this node's inbox.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct InboxKnock {
    /// The knocker's node id.
    pub from: String,
    pub room: String,
    pub era: u64,
    pub confirmed_height: u32,
    /// The coin that carried it, hex (dedupe).
    pub coin_id: String,
    #[serde(default)]
    pub last_rendezvous: u32,
    /// As [`SentKnock::settled`]: a lookup found the coin unmoved deep enough.
    #[serde(default)]
    pub settled: bool,
}

/// What a fresh lookup of a knock's coin did to its inbox entry
/// ([`KnockBook::reclock_inbox`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InboxMove {
    /// The clock moved to the coin's new height.
    Reclocked,
    /// The coin sits outside the knock's era now: the knock is void on both
    /// sides (the knocker forgets one the chain confirmed outside its era, and
    /// the inbox reader would not have accepted it), so the entry went.
    Dropped,
    /// No entry by that coin, or the same height again.
    Unchanged,
}

/// A fresh lookup's word on the coin that carried a knock read (#272 review
/// rounds 7–9), from where the listing found it (`found`), the height the
/// listing was judged at, the height the book holds the knock confirmed at
/// (`saved`) and the agreed peak — [`coin_word`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CoinWord {
    /// Found where the book says, [`SETTLED_DEPTH`] deep at the agreed peak
    /// and at the lookup's own judged height alike ([`settled_by`]): final.
    Settled,
    /// Found where the book says, not deep enough yet — at the peak, or at the
    /// height the answering peers stood (round 10), or the lookup came
    /// undated: asked again next tick.
    Unmoved,
    /// Found in another block: a reorganization moved it.
    MovedTo(u32),
    /// On no page of a listing run to its end and judged at or past the saved
    /// height: the block that held it is gone.
    Gone,
    /// On no page, but the listing was judged below the saved height, or came
    /// undated: peers still behind the block that holds the coin know nothing
    /// of it (round 9). Nothing is decided.
    Unjudged,
}

/// See [`CoinWord`]. A coin a complete listing does not name is gone only
/// when the listing was judged at or past the height the book holds it
/// confirmed at: replacement peers answering below that block do not list
/// it, and prove nothing by that. A coin found where the book says is
/// settled only as deep as the listing's own judged height shows it, as
/// well as the peak ([`settled_by`], round 10).
pub fn coin_word(found: Option<u32>, judged_at: Option<u32>, saved: u32, peak: u32) -> CoinWord {
    match found {
        Some(h) if h == saved => {
            if settled_by(h, peak, judged_at) {
                CoinWord::Settled
            } else {
                CoinWord::Unmoved
            }
        }
        Some(h) => CoinWord::MovedTo(h),
        None if judged_at.is_some_and(|judged| judged >= saved) => CoinWord::Gone,
        None => CoinWord::Unjudged,
    }
}

/// Who a dial-back is for, and in which room.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DialBack {
    pub target: String,
    pub room: String,
    /// True when WE knocked (the target is the host), false when the target
    /// knocked on us.
    pub we_knocked: bool,
}

/// `knocks.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct KnockBook {
    #[serde(default)]
    pub sent: Vec<SentKnock>,
    #[serde(default)]
    pub inbox: Vec<InboxKnock>,
}

impl KnockBook {
    /// A missing file is an empty book; an unreadable one is logged and starts
    /// empty (one early knock at worst: the era budget is the host's to read).
    /// A lost book (stage 4 design §4.1, the knock row; §9) gives no second
    /// knock for the same host and room in an era, since
    /// that knock's key answers: it wrote, and a knock's key writes once. The
    /// key is the host's own, bound to its node id, so a knock to another
    /// host whose card names the same contact key does not answer for it. A
    /// knock to that host for another room uses another key, since the room's
    /// lane is in its inbox hint, and goes out: the one early knock at worst.
    /// The knock its key answers for then has no entry, so this node does
    /// not dial the host at that knock's confirmation height (no entry is
    /// rebuilt from the chain), unless the wallet lease still holds its write
    /// (`chia_publish::lost_knock_entry`).
    pub fn load(path: &Path) -> KnockBook {
        match std::fs::read(path) {
            Ok(bytes) => {
                if let Err(e) = crate::chia_contact::tighten_private(path) {
                    eprintln!("⛓️ knocks: could not tighten {}: {e}", path.display());
                }
                match serde_json::from_slice(&bytes) {
                    Ok(book) => book,
                    Err(e) => {
                        eprintln!("⛓️ knocks: {} is unreadable ({e}) — starting with an empty knock book", path.display());
                        KnockBook::default()
                    }
                }
            }
            Err(_) => KnockBook::default(),
        }
    }

    /// The book a node starts with: `knocks.json` ([`Self::load`]), or an
    /// empty book while Chia is off on this computer (`chia_off`), when the
    /// file is neither read nor tightened: only the watcher and the publisher
    /// use the book, and neither runs.
    pub fn at_start(path: &Path, chia_off: bool) -> KnockBook {
        if chia_off {
            KnockBook::default()
        } else {
            KnockBook::load(path)
        }
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        crate::chia_contact::write_private(path, &bytes)
    }

    /// Did we already knock on `host` in `era` (any room)? One knock per
    /// (knocker, host) per era, whatever the rooms: the first one names the
    /// room, and a host that reads it dials us back there.
    pub fn knocked_this_era(&self, host: &str, era: u64) -> bool {
        self.sent.iter().any(|k| k.host == host && k.era == era)
    }

    /// Record a knock pushed; bounded, the oldest pushed first out.
    pub fn record_sent(&mut self, knock: SentKnock) {
        while self.sent.len() >= MAX_SENT {
            if let Some((i, _)) = self.sent.iter().enumerate().min_by_key(|(_, k)| k.pushed_at) {
                self.sent.remove(i);
            }
        }
        self.sent.push(knock);
    }

    /// The knocks whose standing is not known yet (neither confirmed nor dropped).
    pub fn pending_sent(&self) -> Vec<SentKnock> {
        self.sent.iter().filter(|k| k.confirmed_height == 0).cloned().collect()
    }

    /// The knocks of ours the chain's word is still wanted on: every pending
    /// one and, given an agreed `peak` to judge by, every confirmed one no
    /// lookup has settled yet ([`Self::settle_sent`]) — a reorganization can
    /// still move or drop the block that holds it (#272 review round 7), and
    /// age alone proves it did not: the node may have been away, or its
    /// lookups failing, the whole while (round 8).
    pub fn unsettled_sent(&self, peak: Option<u32>) -> Vec<SentKnock> {
        self.sent.iter().filter(|k| k.confirmed_height == 0 || (peak.is_some() && !k.settled)).cloned().collect()
    }

    /// A lookup on the agreed lane found the knock's coin where the book says,
    /// [`SETTLED_DEPTH`] blocks deep: final, looked up no more (#272 review
    /// round 8). Returns true when something changed.
    pub fn settle_sent(&mut self, coin_id: &str, hint: &str) -> bool {
        let mut changed = false;
        for k in self.sent.iter_mut().filter(|k| k.coin_id == coin_id && k.hint == hint && k.confirmed_height != 0 && !k.settled) {
            k.settled = true;
            changed = true;
        }
        changed
    }

    /// The chain says the knock that spent `coin_id` under `hint` confirmed at
    /// `height`; the rendezvous clock starts there — or, the knock being
    /// confirmed at another height already, a reorganization moved its block
    /// and the clock follows (#272 review round 7): a clock not yet dialed on
    /// moves whole, one already dialed on keeps the peak it was last planned
    /// at, and its next boundary is counted from the new height above that. An
    /// entry is named by BOTH its coin id, the parent of the knock's coin
    /// ([`SentKnock::coin_id`]: the gift g for a burner's first knock, the
    /// input itself for every other, stage 4 design §4.4), and its hint (#272
    /// review round 4): a dropped knock's input is released to the next
    /// write, which may be another knock to another host, so two entries can
    /// share a coin id — their hints tell them apart. Returns true when
    /// something changed.
    pub fn confirm_sent(&mut self, coin_id: &str, hint: &str, height: u32) -> bool {
        let mut changed = false;
        for k in self.sent.iter_mut().filter(|k| k.coin_id == coin_id && k.hint == hint && k.confirmed_height != height) {
            if k.last_rendezvous == k.confirmed_height {
                k.last_rendezvous = height;
            }
            k.confirmed_height = height;
            k.settled = false;
            changed = true;
        }
        changed
    }

    /// The block that confirmed the knock is gone (a reorganization; its spend
    /// may land again): the knock is pending once more, its clock stopped, and
    /// the chain's word is awaited — it still counts as this era's knock on its
    /// host (#272 review round 7). Returns true when something changed.
    pub fn unconfirm_sent(&mut self, coin_id: &str, hint: &str) -> bool {
        let mut changed = false;
        for k in self.sent.iter_mut().filter(|k| k.coin_id == coin_id && k.hint == hint && k.confirmed_height != 0) {
            k.confirmed_height = 0;
            k.last_rendezvous = 0;
            k.settled = false;
            changed = true;
        }
        changed
    }

    /// A knock of ours that never counts — the chain confirmed it OUTSIDE its
    /// era (the host's reader rejects it, so nobody dials back), or its spend
    /// never landed ([`crate::chia_resolve::WriteStanding::Dead`]): forgotten,
    /// and asked for again while its era lasts ([`knock_again`]) or while a
    /// page names the host ([`ASKED_AGAIN`]). Named by coin id AND hint, as
    /// [`Self::confirm_sent`]. Returns true when one went.
    pub fn drop_sent(&mut self, coin_id: &str, hint: &str) -> bool {
        let before = self.sent.len();
        self.sent.retain(|k| !(k.coin_id == coin_id && k.hint == hint));
        before != self.sent.len()
    }

    /// File a knock read from the inbox. A copy of a knock under another coin
    /// never opens (its sealing binds the carrier's parent, #272 review round
    /// 3), so two knocks here from one knocker for one room in one era are two
    /// GENUINE writes — a knocker that lost its book and knocked again — and
    /// the knocker's own clock is its latest: a newer confirmation replaces
    /// the older entry, an older one listed later (the reader lists the newest
    /// coins first) is ignored, the same coin again is ignored. Bounded, the
    /// oldest confirmation first out. Returns true when the book changed.
    pub fn record_inbox(&mut self, knock: InboxKnock) -> bool {
        if self.inbox.iter().any(|k| k.coin_id == knock.coin_id) {
            return false;
        }
        if let Some(i) = self.inbox.iter().position(|k| k.from == knock.from && k.room == knock.room && k.era == knock.era) {
            if self.inbox[i].confirmed_height >= knock.confirmed_height {
                return false;
            }
            self.inbox[i] = knock;
            return true;
        }
        while self.inbox.len() >= MAX_INBOX {
            if let Some((i, _)) = self.inbox.iter().enumerate().min_by_key(|(_, k)| k.confirmed_height) {
                self.inbox.remove(i);
            }
        }
        self.inbox.push(knock);
        true
    }

    /// The knocks read that no lookup has settled yet ([`Self::settle_inbox`]):
    /// their coins are looked up again each tick, since a reorganization can
    /// still move or drop the block that holds one (#272 review round 7) and
    /// age alone proves nothing (round 8).
    pub fn unsettled_inbox(&self) -> Vec<InboxKnock> {
        self.inbox.iter().filter(|k| !k.settled).cloned().collect()
    }

    /// A lookup found the coin that carried a knock read where the book says,
    /// [`SETTLED_DEPTH`] blocks deep: final (#272 review round 8). Returns true
    /// when something changed.
    pub fn settle_inbox(&mut self, coin_id: &str) -> bool {
        let mut changed = false;
        for k in self.inbox.iter_mut().filter(|k| k.coin_id == coin_id && !k.settled) {
            k.settled = true;
            changed = true;
        }
        changed
    }

    /// The coin that carried a knock read sits in another block now (a
    /// reorganization moved it): its clock follows, as [`Self::confirm_sent`]'s
    /// does — unless that block lies outside the knock's era, which voids the
    /// knock on both sides (round 8: the knocker forgets one confirmed outside
    /// its era, and the inbox reader would not have accepted it), so the entry
    /// goes instead.
    pub fn reclock_inbox(&mut self, coin_id: &str, height: u32) -> InboxMove {
        let Some(i) = self.inbox.iter().position(|k| k.coin_id == coin_id && k.confirmed_height != height) else {
            return InboxMove::Unchanged;
        };
        if era_of(height) != self.inbox[i].era {
            self.inbox.remove(i);
            return InboxMove::Dropped;
        }
        let k = &mut self.inbox[i];
        if k.last_rendezvous == k.confirmed_height {
            k.last_rendezvous = height;
        }
        k.confirmed_height = height;
        k.settled = false;
        InboxMove::Reclocked
    }

    /// The coin that carried a knock read is no longer on the chain (a
    /// reorganization dropped its block): nobody is dialed back for it. The
    /// knocker's own book sees its knock pending again; should the spend land
    /// anew, the inbox lists the coin again above the height examined and
    /// files it afresh (#272 review round 7). Returns true when one went.
    pub fn drop_inbox(&mut self, coin_id: &str) -> bool {
        let before = self.inbox.len();
        self.inbox.retain(|k| k.coin_id != coin_id);
        before != self.inbox.len()
    }

    /// Forget what the chain no longer honours at `peak` (an AGREED peak: this
    /// forgets rendezvous state, #272 review round 2): every entry two eras
    /// past its own, the record's own validity. A knock of ours still pending
    /// when its era ended is KEPT within that window: the era's end proves
    /// nothing about its spend — it may have confirmed late in the era while
    /// the lookup lagged — and the chain's word settles it (the watcher drops
    /// a knock confirmed outside its era explicitly). It blocks no new knock,
    /// since the once-per-era rule is per era. Returns how many went.
    pub fn prune(&mut self, peak: u32) -> usize {
        let era = era_of(peak);
        let before = self.sent.len() + self.inbox.len();
        self.sent.retain(|k| k.era + 2 > era);
        self.inbox.retain(|k| k.era + 2 > era);
        before - self.sent.len() - self.inbox.len()
    }

    /// Every dial-back whose boundary fell since it was last planned, at chain
    /// peak `peak`, the longest-waiting first. The knocker dials the host, the
    /// host dials the knocker. Nothing is marked here: a boundary is planned
    /// with [`KnockBook::mark_dialed`] once its hold actually starts, so a
    /// dial-back the room had no hold slot for (#272 review) stays due and,
    /// having waited longest, comes first next tick.
    pub fn due_dialbacks(&self, peak: u32) -> Vec<DialBack> {
        let mut out: Vec<(u32, DialBack)> = Vec::new();
        for k in self.sent.iter().filter(|k| k.confirmed_height != 0) {
            if rendezvous_due(k.confirmed_height, k.last_rendezvous, peak) {
                out.push((k.last_rendezvous, DialBack { target: k.host.clone(), room: k.room.clone(), we_knocked: true }));
            }
        }
        for k in self.inbox.iter() {
            if rendezvous_due(k.confirmed_height, k.last_rendezvous, peak) {
                out.push((k.last_rendezvous, DialBack { target: k.from.clone(), room: k.room.clone(), we_knocked: false }));
            }
        }
        out.sort_by_key(|(last, _)| *last);
        out.into_iter().map(|(_, d)| d).collect()
    }

    /// The dial-back `d` was planned at `peak` (its hold started, or it was
    /// moot: the room gone, sharing no cards, or the two linked): the boundary
    /// clock of every entry it stands for — the same target, room and side,
    /// due at `peak` — moves up, so that boundary is not dialed twice. Returns
    /// true when something changed.
    pub fn mark_dialed(&mut self, d: &DialBack, peak: u32) -> bool {
        let mut changed = false;
        if d.we_knocked {
            for k in self.sent.iter_mut().filter(|k| k.confirmed_height != 0 && k.host == d.target && k.room == d.room) {
                if rendezvous_due(k.confirmed_height, k.last_rendezvous, peak) {
                    k.last_rendezvous = peak;
                    changed = true;
                }
            }
        } else {
            for k in self.inbox.iter_mut().filter(|k| k.from == d.target && k.room == d.room) {
                if rendezvous_due(k.confirmed_height, k.last_rendezvous, peak) {
                    k.last_rendezvous = peak;
                    changed = true;
                }
            }
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn a_knock_needs_the_publisher_and_the_watcher_both() {
        assert!(knocks_available(true, true));
        assert!(!knocks_available(true, false), "SSF_CHIA_WATCH=0 with publishing on: a knock would spend a coin and its sender never dial");
        assert!(!knocks_available(false, true), "no consumer for the queue");
        assert!(!knocks_available(false, false));
    }

    #[test]
    fn rendezvous_boundaries_run_near_then_far_then_stop() {
        let h = 1000;
        assert_eq!(next_boundary_after(h, h), Some(1010));
        assert_eq!(next_boundary_after(h, 995), Some(1010), "a reader behind the confirmation starts at the first");
        assert_eq!(next_boundary_after(h, 1010), Some(1020), "a boundary already reached is not due again");
        assert_eq!(next_boundary_after(h, 1055), Some(1060));
        assert_eq!(next_boundary_after(h, 1060), Some(1380), "after the sixth, every tenth beat");
        assert_eq!(next_boundary_after(h, 1380), Some(1700));
        let last = 1060 + 320 * ((RENDEZVOUS_SPAN - 60) / 320);
        assert_eq!(next_boundary_after(h, last - 1), Some(last));
        assert_eq!(next_boundary_after(h, last), None, "nothing after two eras");
        assert_eq!(next_boundary_after(0, 5), None, "no confirmation, no schedule");
        assert!(rendezvous_due(h, 1005, 1012));
        assert!(!rendezvous_due(h, 1010, 1019));
        assert!(rendezvous_due(h, 1010, 1020));
        assert!(!rendezvous_due(h, 1020, 1020), "an empty interval holds nothing");
        assert!(rendezvous_due(h, 1000, 1500), "a long gap still finds the boundaries it skipped");
    }

    fn sent(host: &str, era: u64, coin: &str, pushed_at: u64) -> SentKnock {
        SentKnock {
            host: host.into(),
            room: "r".into(),
            era,
            hint: "ab".into(),
            coin_id: coin.into(),
            memo: "cd".repeat(32),
            pushed_at,
            confirmed_height: 0,
            last_rendezvous: 0,
            settled: false,
            spend: None,
            parked: coin.into(),
            payer: Some("ef".repeat(32)),
        }
    }

    #[test]
    fn two_knocks_on_one_input_coin_are_judged_apart() {
        // #272 review round 4: knock A's push died, the wallet lease released
        // its input, and the publisher spent that same coin on knock B to
        // another host before the watcher judged A. Both entries name the
        // coin; the chain's word on A (dead: the input went to another write
        // of ours) must forget A alone, and B's confirmation must start B's
        // clock alone.
        let mut book = KnockBook::default();
        book.record_sent(SentKnock { hint: "aa".into(), ..sent("H", 3, "x", 100) });
        book.record_sent(SentKnock { hint: "bb".into(), ..sent("G", 3, "x", 200) });
        assert_eq!(book.pending_sent().len(), 2);
        assert!(!book.drop_sent("x", "cc"), "no entry is named by a hint it was not written under");
        assert!(book.drop_sent("x", "aa"));
        assert_eq!(book.sent.iter().map(|k| k.host.as_str()).collect::<Vec<_>>(), vec!["G"], "A alone is forgotten");
        assert!(!book.confirm_sent("x", "aa", 96_800), "a forgotten knock has no clock to start");
        assert!(book.confirm_sent("x", "bb", 96_800));
        assert_eq!((book.sent[0].confirmed_height, book.sent[0].last_rendezvous), (96_800, 96_800));
        assert!(book.knocked_this_era("G", 3) && !book.knocked_this_era("H", 3), "H may be knocked on again");
    }

    #[test]
    fn two_knocks_under_one_hint_on_two_coins_are_judged_apart() {
        // Stage 4 design §3.1 and P6a: two hosts whose cards name one contact
        // key share the inbox hint of a room's lane, and each gets a knock
        // from a burner key of its own, with its own gift g as its coin id.
        // The chain's word on one, named by its coin and the hint, moves
        // that entry alone.
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "ga", 100));
        book.record_sent(sent("G", 3, "gb", 200));
        assert!(book.confirm_sent("ga", "ab", 96_800));
        assert_eq!(book.pending_sent().iter().map(|k| k.host.as_str()).collect::<Vec<_>>(), vec!["G"], "H's alone is confirmed");
        assert!(book.settle_sent("ga", "ab"));
        assert!(!book.settle_sent("gb", "ab"), "G's is not confirmed, so not settled");
        assert!(book.unconfirm_sent("ga", "ab"));
        assert_eq!(book.pending_sent().len(), 2, "H's alone is pending again");
        assert!(book.confirm_sent("gb", "ab", 96_801));
        assert!(book.drop_sent("ga", "ab"));
        assert_eq!(book.sent.iter().map(|k| (k.host.as_str(), k.confirmed_height)).collect::<Vec<_>>(), vec![("G", 96_801)], "H's alone is forgotten");
        assert!(book.knocked_this_era("G", 3) && !book.knocked_this_era("H", 3));
    }

    #[test]
    fn one_knock_per_host_per_era_and_confirmation_by_coin() {
        let mut book = KnockBook::default();
        assert!(!book.knocked_this_era("H", 3));
        book.record_sent(sent("H", 3, "c1", 100));
        assert!(book.knocked_this_era("H", 3));
        assert!(!book.knocked_this_era("H", 4), "a new era knocks again");
        assert!(!book.knocked_this_era("G", 3), "another host is another knock");
        assert_eq!(book.pending_sent().iter().map(|k| k.coin_id.as_str()).collect::<Vec<_>>(), vec!["c1"]);
        assert!(book.confirm_sent("c1", "ab", 96_800));
        assert!(!book.confirm_sent("c1", "ab", 96_800), "the same height again changes nothing");
        assert!(book.pending_sent().is_empty());
        assert_eq!(book.sent[0].last_rendezvous, 96_800, "the clock starts at the confirmation");
        assert!(book.drop_sent("c1", "ab"));
        assert!(!book.drop_sent("c1", "ab"));
        assert!(!book.knocked_this_era("H", 3), "a dropped knock may be knocked again");
    }

    /// A knock that never landed is asked for again while its era lasts, for
    /// the same host and room, from the card we hold of the host now and
    /// with its attempts whole. Not once the era is over, where the host no
    /// longer looks under its hint and a new era's knock is asked for anew,
    /// nor with no agreed peak, nor for a host whose card is gone.
    #[test]
    fn a_knock_that_never_landed_is_asked_for_again_while_its_era_lasts() {
        let lost = sent("H", 3, "c1", 100);
        let era = 3 * crate::chia_lane::ERA_BLOCKS;
        let keys = Some(([1u8; 32], [2u8; 32]));
        let again = KnockRequest { room: "r".into(), host: "H".into(), ck_host: [1u8; 32], kx_host: [2u8; 32], attempts: 0 };
        for peak in [era, era + crate::chia_lane::ERA_BLOCKS - 1] {
            assert_eq!(knock_again(&lost, Some(peak), keys), Some(again.clone()), "at {peak}");
            assert_eq!(knock_again(&lost, Some(peak), None), None, "no card of the host's any more");
        }
        for peak in [None, Some(era - 1), Some(era + crate::chia_lane::ERA_BLOCKS)] {
            assert_eq!(knock_again(&lost, peak, keys), None, "at {peak:?}");
        }
        let mut queue = VecDeque::new();
        assert!(enqueue(&mut queue, again.clone()));
        assert!(!enqueue(&mut queue, knock_again(&lost, Some(era), keys).unwrap()), "a dial asked meanwhile: one knock, not two");
    }

    #[test]
    fn a_young_confirmation_follows_the_chain_until_it_settles() {
        // #272 review round 7: a reorganization can move or drop the block
        // that holds a knock; until a confirmation is SETTLED_DEPTH deep both
        // sides keep asking, and their clocks follow the chain.
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        assert_eq!(book.unsettled_sent(None).len(), 1, "a pending knock is always judged");
        assert!(book.confirm_sent("c1", "ab", 1000));
        assert!(book.unsettled_sent(None).is_empty(), "no agreed peak: a confirmed knock is left as it is");
        assert_eq!(book.unsettled_sent(Some(1000 + SETTLED_DEPTH - 1)).len(), 1, "young: judged again");
        assert_eq!(book.unsettled_sent(Some(1000 + SETTLED_DEPTH)).len(), 1, "deep enough, but no lookup said so yet: still judged (round 8)");
        assert!(!settled(1000, 1000 + SETTLED_DEPTH - 1) && settled(1000, 1000 + SETTLED_DEPTH), "the depth a lookup must find it at");
        assert!(book.settle_sent("c1", "ab"));
        assert!(!book.settle_sent("c1", "ab"), "settled once");
        assert!(book.unsettled_sent(Some(1000 + SETTLED_DEPTH)).is_empty(), "settled by a lookup: final");
        assert!(!book.confirm_sent("c1", "ab", 1000), "the same height again changes nothing");
        assert!(book.confirm_sent("c1", "ab", 1002), "moved to another block: the clock follows");
        assert_eq!((book.sent[0].confirmed_height, book.sent[0].last_rendezvous), (1002, 1002));
        assert!(!book.sent[0].settled, "moved: looked up again until a lookup settles it anew");
        let due = book.due_dialbacks(1012);
        assert_eq!(due.len(), 1);
        assert!(book.mark_dialed(&due[0], 1012));
        assert!(book.confirm_sent("c1", "ab", 1003), "moved again after a dial-back");
        assert_eq!((book.sent[0].confirmed_height, book.sent[0].last_rendezvous), (1003, 1012), "the boundary dialed stays dialed");
        assert!(book.due_dialbacks(1012).is_empty());
        assert!(!book.due_dialbacks(1013).is_empty(), "the new schedule's first boundary above the last plan: 1003 + 10");
        assert!(book.unconfirm_sent("c1", "ab"), "the block is gone: pending again");
        assert!(!book.unconfirm_sent("c1", "ab"));
        assert_eq!(book.pending_sent().len(), 1);
        assert!(book.due_dialbacks(2000).is_empty(), "nobody is dialed for a knock off the chain");
        assert!(book.knocked_this_era("H", 3), "it may yet land: no second knock this era");
        assert!(book.confirm_sent("c1", "ab", 1005), "landed again");
        assert_eq!((book.sent[0].confirmed_height, book.sent[0].last_rendezvous), (1005, 1005));
        // The host's side (heights inside the knock's era: the era rule holds here too).
        let h0 = 3 * ERA_BLOCKS;
        let read = |height: u32| InboxKnock { from: "J".into(), room: "r".into(), era: 3, confirmed_height: height, coin_id: "k1".into(), last_rendezvous: height, settled: false };
        assert!(book.record_inbox(read(h0 + 2000)));
        assert_eq!(book.unsettled_inbox().len(), 1);
        assert_eq!(book.reclock_inbox("k1", h0 + 2000), InboxMove::Unchanged, "the same height again");
        assert_eq!(book.reclock_inbox("k1", h0 + 2002), InboxMove::Reclocked);
        assert_eq!((book.inbox[0].confirmed_height, book.inbox[0].last_rendezvous), (h0 + 2002, h0 + 2002));
        assert_eq!(book.reclock_inbox("zz", 5), InboxMove::Unchanged, "an unknown coin moves nothing");
        assert!(book.settle_inbox("k1"));
        assert!(!book.settle_inbox("k1"), "settled once");
        assert!(book.unsettled_inbox().is_empty(), "settled by a lookup: final");
        assert_eq!(book.reclock_inbox("k1", h0 + 2003), InboxMove::Reclocked, "moved all the same (the loop never asks for a settled one, the book allows it)");
        assert!(!book.inbox[0].settled, "moved: looked up again");
        assert!(book.drop_inbox("k1"));
        assert!(!book.drop_inbox("k1"));
        assert!(book.inbox.is_empty());
        assert!(book.record_inbox(read(h0 + 2004)), "listed again once it landed anew: filed afresh");
        assert_eq!(book.reclock_inbox("k1", 4 * ERA_BLOCKS + 1), InboxMove::Dropped, "moved outside its era: void on both sides, the knocker's own rule");
        assert!(book.inbox.is_empty());
        assert_eq!(book.reclock_inbox("k1", 4 * ERA_BLOCKS + 1), InboxMove::Unchanged, "gone: nothing to move");
    }

    #[test]
    fn age_alone_settles_nothing_only_a_lookup_does() {
        // #272 review round 8: a node away, or its lookups failing, for longer
        // than SETTLED_DEPTH blocks has not seen whether a reorganization moved
        // its knock meanwhile. An entry stays up for judging, however deep,
        // until a lookup on the agreed lane finds it unmoved deep enough; that
        // word is kept in the book, and a book written before it was kept is
        // judged again from the start.
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        book.confirm_sent("c1", "ab", 1000);
        assert_eq!(book.unsettled_sent(Some(1000 + 10 * SETTLED_DEPTH)).len(), 1, "back after a long absence: judged, however deep");
        assert!(book.confirm_sent("c1", "ab", 1002), "the lookup says it moved meanwhile: the clock follows");
        assert!(book.settle_sent("c1", "ab"), "found unmoved deep enough: final");
        assert!(book.unsettled_sent(Some(9_000)).is_empty());
        assert!(book.unsettled_sent(None).is_empty());
        let saved = serde_json::to_string(&book).unwrap();
        assert_eq!(serde_json::from_str::<KnockBook>(&saved).unwrap(), book, "the word is kept");
        let old: SentKnock = serde_json::from_str(r#"{"host":"H","room":"r","era":3,"hint":"ab","coin_id":"c","pushed_at":1,"confirmed_height":1000}"#).unwrap();
        assert!(!old.settled, "an entry from before the word was kept is judged again");
        assert!(old.memo.is_empty(), "an entry from before the memo was kept loads, and is judged by its hint alone");
        book.record_inbox(InboxKnock { from: "J".into(), room: "r".into(), era: 3, confirmed_height: 3 * ERA_BLOCKS + 5, coin_id: "k1".into(), last_rendezvous: 3 * ERA_BLOCKS + 5, settled: false });
        assert_eq!(book.unsettled_inbox().len(), 1, "a knock read: judged until a lookup settles it, whatever the peak");
        assert!(book.settle_inbox("k1"));
        assert!(book.unsettled_inbox().is_empty());
    }

    #[test]
    fn a_lookup_behind_the_confirmation_says_nothing_of_a_missing_coin() {
        // #272 review round 9: the host's lookup of a knock's coin can be
        // answered by replacement peers standing below the block that holds
        // it; a listing that does not name the coin proves it gone only when
        // judged at or past that block.
        use CoinWord::*;
        assert_eq!(coin_word(None, Some(98), 100, 200), Unjudged, "judged at 98: the peers have not reached the block");
        assert_eq!(coin_word(None, None, 100, 200), Unjudged, "undated: nothing is said");
        assert_eq!(coin_word(None, Some(100), 100, 200), Gone, "judged at the block itself");
        assert_eq!(coin_word(None, Some(150), 100, 200), Gone);
        assert_eq!(coin_word(Some(100), Some(98), 100, 100 + SETTLED_DEPTH - 1), Unmoved, "found where the book says, young");
        assert_eq!(coin_word(Some(100), Some(100 + SETTLED_DEPTH), 100, 100 + SETTLED_DEPTH), Settled, "deep enough at the peak and at the lookup's own height: its word settles it");
        // Round 10: the lookup's word reaches only as deep as the peers that
        // gave it stood; the agreed peak alone proves nothing of the coin.
        assert_eq!(coin_word(Some(100), Some(100 + SETTLED_DEPTH - 1), 100, 100 + SETTLED_DEPTH), Unmoved, "the peak is deep enough, the peers answering are not");
        assert_eq!(coin_word(Some(100), None, 100, 100 + SETTLED_DEPTH), Unmoved, "undated: no depth is proved");
        assert_eq!(coin_word(Some(100), Some(100 + 2 * SETTLED_DEPTH), 100, 100 + SETTLED_DEPTH - 1), Unmoved, "the peers deep enough, the agreed peak not: nothing yet");
        assert!(settled_by(100, 100 + SETTLED_DEPTH, Some(100 + SETTLED_DEPTH)));
        assert!(!settled_by(100, 100 + SETTLED_DEPTH, Some(100 + SETTLED_DEPTH - 1)) && !settled_by(100, 100 + SETTLED_DEPTH, None));
        assert!(!settled_by(0, 1000, Some(1000)), "a coin never confirmed settles nowhere");
        assert_eq!(coin_word(Some(103), Some(200), 100, 200), MovedTo(103));
    }

    #[test]
    fn dialbacks_come_due_on_the_schedule_once_each_for_both_sides() {
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        book.confirm_sent("c1", "ab", 1000);
        assert!(book.record_inbox(InboxKnock {
            from: "J".into(),
            room: "r".into(),
            era: 3,
            confirmed_height: 2000,
            coin_id: "k1".into(),
            last_rendezvous: 2000,
            settled: false,
        }));
        assert!(!book.record_inbox(InboxKnock {
            from: "J".into(),
            room: "r".into(),
            era: 3,
            confirmed_height: 2000,
            coin_id: "k1".into(),
            last_rendezvous: 2000,
            settled: false,
        }), "the same coin files once");
        assert!(book.due_dialbacks(1005).is_empty(), "before the first boundary");
        let due = book.due_dialbacks(1012);
        assert_eq!(due, vec![DialBack { target: "H".into(), room: "r".into(), we_knocked: true }]);
        assert_eq!(book.due_dialbacks(1012), due, "nothing is planned until its hold starts");
        assert!(book.mark_dialed(&due[0], 1012));
        assert!(!book.mark_dialed(&due[0], 1012), "planned once");
        assert!(book.due_dialbacks(1015).is_empty(), "the same boundary is not dialed twice");
        let due = book.due_dialbacks(2011);
        assert_eq!(due.len(), 2, "our knock's h+20 and the inbox knock's h+10 fall in this interval");
        assert!(due.iter().any(|d| d.target == "J" && !d.we_knocked));
        assert!(due.iter().any(|d| d.target == "H" && d.we_knocked));
        for d in &due {
            assert!(book.mark_dialed(d, 2011));
        }
        assert!(book.due_dialbacks(2015).is_empty());
    }

    #[test]
    fn a_dial_back_passed_over_stays_due_and_comes_first() {
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        book.confirm_sent("c1", "ab", 1000);
        book.record_inbox(InboxKnock { from: "J".into(), room: "r".into(), era: 3, confirmed_height: 1000, coin_id: "k1".into(), last_rendezvous: 1000, settled: false });
        let due = book.due_dialbacks(1012);
        assert_eq!(due.iter().map(|d| d.target.as_str()).collect::<Vec<_>>(), vec!["H", "J"], "equal waits keep the book's order");
        // The room had one hold slot: H's hold started, J's did not.
        assert!(book.mark_dialed(&due[0], 1012));
        let again = book.due_dialbacks(1013);
        assert_eq!(again, vec![DialBack { target: "J".into(), room: "r".into(), we_knocked: false }], "the boundary J was passed over for is still due");
        assert!(book.mark_dialed(&again[0], 1013));
        assert!(book.due_dialbacks(1015).is_empty());
        // At the next boundary the one planned longest ago comes first.
        let next = book.due_dialbacks(1022);
        assert_eq!(next.iter().map(|d| d.target.as_str()).collect::<Vec<_>>(), vec!["H", "J"]);
        book.inbox[0].last_rendezvous = 1011;
        let next = book.due_dialbacks(1022);
        assert_eq!(next.iter().map(|d| d.target.as_str()).collect::<Vec<_>>(), vec!["J", "H"], "the longest-waiting first");
        assert!(!book.mark_dialed(&DialBack { target: "X".into(), room: "r".into(), we_knocked: true }, 1022), "an unknown dial-back marks nothing");
        assert!(!book.mark_dialed(&DialBack { target: "J".into(), room: "r".into(), we_knocked: true }, 1022), "the side is part of the identity");
    }

    #[test]
    fn one_inbox_clock_per_knocker_per_room_per_era_and_it_is_the_newest() {
        // #272 review round 3: replayed copies never decode (chia_lane), so a
        // second knock from one knocker in one era is its own re-knock, and
        // its clock is the latest one.
        let mut book = KnockBook::default();
        let knock = |height: u32, coin: &str| InboxKnock {
            from: "J".into(),
            room: "r".into(),
            era: 3,
            confirmed_height: height,
            coin_id: coin.into(),
            last_rendezvous: height,
            settled: false,
        };
        assert!(book.record_inbox(knock(3 * ERA_BLOCKS + 10, "k1")));
        assert!(!book.record_inbox(knock(3 * ERA_BLOCKS + 10, "k1")), "the same coin again");
        assert!(book.record_inbox(knock(3 * ERA_BLOCKS + 300, "k2")), "a later knock from the same knocker replaces the clock");
        assert_eq!(book.inbox.len(), 1);
        assert_eq!((book.inbox[0].confirmed_height, book.inbox[0].coin_id.as_str()), (3 * ERA_BLOCKS + 300, "k2"));
        assert!(!book.record_inbox(knock(3 * ERA_BLOCKS + 100, "k3")), "an older one listed later (the newest coins come first) is ignored");
        assert_eq!(book.inbox[0].coin_id, "k2");
        let mut other_room = knock(3 * ERA_BLOCKS + 400, "k4");
        other_room.room = "s".into();
        assert!(book.record_inbox(other_room), "another room is another intent");
        let mut other_era = knock(4 * ERA_BLOCKS + 1, "k5");
        other_era.era = 4;
        assert!(book.record_inbox(other_era), "another era is another intent");
        assert_eq!(book.inbox.len(), 3);
    }

    #[test]
    fn book_is_bounded_and_prunes_expired_and_stale_pending_knocks() {
        let mut book = KnockBook::default();
        for i in 0..MAX_SENT + 3 {
            book.record_sent(sent(&format!("H{i}"), 3, &format!("c{i}"), i as u64));
        }
        assert_eq!(book.sent.len(), MAX_SENT);
        assert!(!book.sent.iter().any(|k| k.host == "H0"), "the oldest pushed went first");
        for i in 0..MAX_INBOX + 2 {
            book.record_inbox(InboxKnock {
                from: format!("J{i}"),
                room: "r".into(),
                era: 3,
                confirmed_height: 100 + i as u32,
                coin_id: format!("k{i}"),
                last_rendezvous: 0,
                settled: false,
            });
        }
        assert_eq!(book.inbox.len(), MAX_INBOX);
        assert!(!book.inbox.iter().any(|k| k.from == "J0"), "the oldest confirmation went first");

        let mut book = KnockBook::default();
        book.record_sent(sent("old", 1, "a", 1));
        book.confirm_sent("a", "ab", 40_000);
        book.record_sent(sent("pending-last-era", 2, "b", 2));
        book.record_sent(sent("pending-now", 3, "c", 3));
        book.record_sent(sent("confirmed-last-era", 2, "d", 4));
        book.confirm_sent("d", "ab", 70_000);
        book.record_inbox(InboxKnock { from: "x".into(), room: "r".into(), era: 1, confirmed_height: 40_001, coin_id: "k".into(), last_rendezvous: 0, settled: false });
        book.record_inbox(InboxKnock { from: "y".into(), room: "r".into(), era: 2, confirmed_height: 70_001, coin_id: "l".into(), last_rendezvous: 0, settled: false });
        let peak = 3 * ERA_BLOCKS + 5; // era 3
        assert_eq!(book.prune(peak), 2, "era 1 on both sides; the pending knock of era 2 is kept for the chain's word");
        let hosts: Vec<&str> = book.sent.iter().map(|k| k.host.as_str()).collect();
        assert_eq!(hosts, vec!["pending-last-era", "pending-now", "confirmed-last-era"]);
        assert!(!book.knocked_this_era("pending-last-era", 3), "a pending knock of the last era blocks no knock in this one");
        assert_eq!(book.inbox.len(), 1);
        assert_eq!(book.inbox[0].from, "y");
        assert_eq!(book.prune(4 * ERA_BLOCKS), 3, "two eras on: era 2 goes, pending or not");
        assert_eq!(book.sent.iter().map(|k| k.host.as_str()).collect::<Vec<_>>(), vec!["pending-now"]);
    }

    #[test]
    fn queue_takes_each_room_host_pair_once_and_stays_bounded() {
        let mut q = VecDeque::new();
        let req = |room: &str, host: &str| KnockRequest { room: room.into(), host: host.into(), ck_host: [1; 32], kx_host: [2; 32], attempts: 0 };
        assert!(enqueue(&mut q, req("r", "H")));
        assert!(!enqueue(&mut q, req("r", "H")), "queued once");
        assert!(enqueue(&mut q, req("s", "H")), "another room is another knock");
        for i in 0..MAX_QUEUE {
            enqueue(&mut q, req(&format!("t{i}"), "H"));
        }
        assert_eq!(q.len(), MAX_QUEUE);
        assert!(!q.iter().any(|k| k.room == "r"), "the oldest went first");
    }

    #[cfg(feature = "chia-publish")]
    #[test]
    fn the_knock_the_player_waits_for_is_tried_first() {
        let req = |room: &str, host: &str| KnockRequest { room: room.into(), host: host.into(), ck_host: [1; 32], kx_host: [2; 32], attempts: 0 };
        let rooms = |q: &VecDeque<KnockRequest>| q.iter().map(|k| k.room.clone()).collect::<Vec<_>>();
        let mut q = VecDeque::new();
        for room in ["a", "b", "c", "d"] {
            assert!(enqueue(&mut q, req(room, "H")));
        }
        // Nobody waits: the first, as the queue always gave it.
        assert_eq!(next_request(&mut q, |_| false, true), Some((req("a", "H"), false)));
        assert_eq!(rooms(&q), ["b", "c", "d"]);
        // The player waits for c and d: the first of those, wherever it
        // stands, and the rest keep their order.
        let waits = |k: &KnockRequest| k.room == "c" || k.room == "d";
        assert_eq!(next_request(&mut q, waits, false), Some((req("c", "H"), true)));
        assert_eq!(rooms(&q), ["b", "d"]);
        assert_eq!(next_request(&mut q, waits, false), Some((req("d", "H"), true)));
        // The arm open to the awaited knocks alone takes no other: the
        // rest stay queued, in their order, for a tick that takes them.
        assert_eq!(next_request(&mut q, waits, false), None, "none of the others while the arm is theirs alone");
        assert_eq!(rooms(&q), ["b"]);
        assert_eq!(next_request(&mut q, waits, true), Some((req("b", "H"), false)), "then the others, in turn");
        assert_eq!(next_request(&mut q, waits, true), None);
        // One that failed and went back to the end is still the first
        // tried while its room is waited for.
        q.push_back(req("b", "H"));
        q.push_back(req("c", "H"));
        assert_eq!(next_request(&mut q, waits, false).map(|(k, awaited)| (k.room, awaited)), Some(("c".into(), true)));
    }

    /// Moments after a common start: by so many seconds on the wall clock,
    /// and by so many on the one that is never set back.
    fn clocks() -> impl Fn(u64, u64) -> Moment + Copy {
        let steady = Instant::now();
        move |wall, on| Moment { wall: 1_800_000_000 + wall, steady: steady + Duration::from_secs(on) }
    }

    #[test]
    fn a_room_is_waited_for_for_half_an_hour_from_the_pages_word() {
        let clocks = clocks();
        let t = |secs: u64| clocks(secs, secs);
        let mut asks = KnockAsks::default();
        assert!(!asks.awaited("r", t(0)), "nothing said, nothing waited for");
        asks.ask("r", Vec::new(), t(0));
        assert!(asks.awaited("r", t(0)));
        assert!(!asks.awaited("s", t(0)), "another room is not");
        assert!(asks.awaited("r", t(1799)));
        assert!(!asks.awaited("r", t(1800)), "half an hour on, no longer");
        assert!(!asks.awaited("r", clocks(9 * 3600, 60)), "nor in the morning: the wall clock went on while the computer slept, and that is enough");
        // Said again, the time counts from the later word.
        asks.ask("r", Vec::new(), t(600));
        assert!(asks.awaited("r", t(1800)));
        assert!(!asks.awaited("r", t(600 + 1800)));
        // The wall clock was put right by two minutes, a minute after the
        // word: still waited for, and until half an hour has passed.
        assert!(asks.awaited("r", clocks(540, 660)) && asks.awaited("r", clocks(600 + 1679, 600 + 1799)));
        assert!(!asks.awaited("r", clocks(600 + 1680, 600 + 1800)));
        // Set back by hours, it gets to the word again hours later: over.
        assert!(!asks.awaited("r", clocks(600, 600 + 5 * 3600)) && !asks.awaited("r", clocks(601, 601 + 5 * 3600)));
        // And a word said by then finds none of it left.
        asks.ask("s", Vec::new(), clocks(599, 599 + 5 * 3600));
        assert_eq!(asks.asked.len(), 1);
        assert!(asks.awaited("s", clocks(600, 600 + 5 * 3600)));

        // Bounded: past the limit the room said longest ago goes, and what
        // ran out goes at the next word whatever the count.
        let mut many = KnockAsks::default();
        for i in 0..MAX_AWAITED_ROOMS {
            many.ask(&format!("room-{i}"), Vec::new(), t(i as u64));
        }
        many.ask("room-0", Vec::new(), t(100));
        assert_eq!(many.asked.len(), MAX_AWAITED_ROOMS, "one already there takes no new place");
        many.ask("one-more", Vec::new(), t(101));
        assert_eq!(many.asked.len(), MAX_AWAITED_ROOMS);
        assert!(!many.awaited("room-1", t(101)), "the one said longest ago went");
        assert!(many.awaited("room-0", t(101)) && many.awaited("one-more", t(101)));
        many.ask("late", Vec::new(), t(AWAITED_FOR_SECS + 50));
        assert_eq!(many.asked.len(), 3, "room-0, one-more and late: the rest ran out");
    }

    /// Whom the pass of a room names is kept with the ask, in the pass's
    /// order: a dial to one of them finds the rooms that wait for it, the one
    /// asked for last first, for as long as the ask counts.
    #[test]
    fn the_computers_a_rooms_pass_names_are_kept_with_the_ask() {
        let clocks = clocks();
        let t = |secs: u64| clocks(secs, secs);
        let named = |hosts: &[&str]| hosts.iter().map(|host| host.to_string()).collect::<Vec<_>>();
        let mut asks = KnockAsks::default();
        asks.ask("r", named(&["friend", "owner"]), t(0));
        asks.ask("s", named(&["owner"]), t(10));
        asks.ask("by-a-door", Vec::new(), t(20));
        assert_eq!(asks.rooms_naming("friend", t(20)), ["r"]);
        assert_eq!(asks.rooms_naming("owner", t(20)), ["s", "r"], "the one asked for last first");
        assert!(asks.rooms_naming("somebody else", t(20)).is_empty());
        assert_eq!(asks.rooms_naming("owner", t(1800)), ["s"], "for half an hour from the page's word");
        #[cfg(feature = "chia-publish")]
        {
            assert_eq!((asks.place("r", "friend"), asks.place("r", "owner"), asks.place("s", "owner")), (0, 1, 0));
            assert_eq!((asks.place("r", "somebody else"), asks.place("t", "owner")), (usize::MAX, usize::MAX), "one it does not name comes last");
        }
        // Said again without a card, those named before stand; another pass's
        // take their place.
        asks.ask("r", Vec::new(), t(30));
        assert_eq!(asks.rooms_naming("owner", t(30)), ["r", "s"]);
        asks.ask("r", named(&["another friend"]), t(40));
        assert_eq!(asks.rooms_naming("another friend", t(40)), ["r"]);
        assert!(asks.rooms_naming("friend", t(40)).is_empty());
        assert_eq!(asks.rooms_naming("owner", t(40)), ["s"]);
    }

    #[test]
    fn a_knock_a_dial_asked_for_is_kept_for_a_turn_of_list_me() {
        let clocks = clocks();
        let t = |secs: u64| clocks(secs, secs);
        let open = |_: &str| true;
        let req = |room: &str, host: &str, attempts: u8| KnockRequest { room: room.into(), host: host.into(), ck_host: [1; 32], kx_host: [2; 32], attempts };
        let mut asks = KnockAsks::default();
        assert_eq!(asks.take_kept(t(0), open), vec![], "nothing kept, nothing to queue");
        assert!(asks.keep(req("r", "H", 0), t(0)), "new: the log says it");
        assert!(asks.keep(req("s", "G", 0), t(60)));
        // The same room and host again: the later request, once, and no news.
        assert!(!asks.keep(req("r", "H", 1), t(120)));
        assert_eq!(asks.kept.len(), 2);
        // Taken within the time: both, oldest first, and none is kept on.
        let mut early = KnockAsks::default();
        early.keep(req("r", "H", 0), t(0));
        early.keep(req("s", "G", 0), t(60));
        assert_eq!(early.take_kept(t(61), open), vec![req("r", "H", 0), req("s", "G", 0)]);
        assert_eq!((early.kept.len(), early.take_kept(t(62), open)), (0, vec![]));
        // Taken when one has run out: only the other, and the one that ran
        // out is dropped all the same.
        assert_eq!(asks.take_kept(t(60 + KEPT_FOR_SECS), open), vec![req("r", "H", 1)], "s was asked for half an hour ago");
        assert_eq!(asks.kept.len(), 0);
        // Kept over a night in which the computer slept: dropped. So is one
        // whose dial failed hours before a clock that was set back got
        // there again, and one is still taken by a clock put right a little.
        asks.keep(req("r", "H", 0), t(0));
        assert_eq!((asks.take_kept(clocks(9 * 3600, 1), open), asks.kept.len()), (vec![], 0));
        asks.keep(req("r", "H", 0), t(600));
        assert_eq!((asks.take_kept(clocks(601, 601 + 5 * 3600), open), asks.kept.len()), (vec![], 0));
        asks.keep(req("r", "H", 0), t(600));
        assert_eq!(asks.take_kept(clocks(540, 660), open), vec![req("r", "H", 0)]);
        // Only for a room a page has open. One whose pass was removed is
        // left alone for the rest of its time: taken once a page opens the
        // room again within it, and dropped when it is over.
        asks.keep(req("r", "H", 0), t(0));
        asks.keep(req("s", "G", 0), t(1));
        asks.keep(req("t", "F", 0), t(2));
        assert_eq!(asks.take_kept(t(60), |room| room == "s"), vec![req("s", "G", 0)]);
        assert_eq!(asks.take_kept(t(120), |_| false), vec![]);
        assert_eq!(asks.take_kept(t(180), |room| room == "r"), vec![req("r", "H", 0)]);
        assert_eq!((asks.kept.len(), asks.take_kept(t(2 + KEPT_FOR_SECS), open), asks.kept.len()), (1, vec![], 0));
        // One that ran out, or was taken, is news when it is asked for again.
        assert!(asks.keep(req("r", "H", 0), t(0)));
        assert!(!asks.keep(req("r", "H", 0), t(KEPT_FOR_SECS - 1)));
        assert!(asks.keep(req("r", "H", 0), t(2 * KEPT_FOR_SECS)));
        assert_eq!(asks.take_kept(t(2 * KEPT_FOR_SECS), open).len(), 1);
        assert!(asks.keep(req("r", "H", 0), t(2 * KEPT_FOR_SECS)));
        // LIST ME turned off forgets them.
        asks.forget_kept();
        assert_eq!(asks.take_kept(t(2 * KEPT_FOR_SECS), open), vec![]);
        // Bounded, the oldest dropped.
        for i in 0..MAX_KEPT + 3 {
            asks.keep(req(&format!("t{i}"), "H", 0), t(0));
        }
        assert_eq!(asks.kept.len(), MAX_KEPT);
        let rooms: Vec<String> = asks.take_kept(t(0), open).into_iter().map(|k| k.room).collect();
        assert_eq!((rooms.first().map(String::as_str), rooms.last().map(String::as_str)), (Some("t3"), Some(format!("t{}", MAX_KEPT + 2).as_str())));
    }

    /// 📞 This node's clock asks for the knock on a computer that nobody
    /// answered for ten minutes after it was last asked for, whoever asked and
    /// whatever the room.
    #[test]
    fn the_clock_asks_for_a_knock_ten_minutes_after_the_last_ask() {
        let clocks = clocks();
        let t = |secs: u64| clocks(secs, secs);
        let mut asks = KnockAsks::default();
        assert!(asks.is_due("H", t(0)), "nobody has asked for it");
        asks.asked_for("H", t(0));
        assert!(!asks.is_due("H", t(0)) && !asks.is_due("H", t(ASK_AGAIN_SECS - 1)));
        assert!(asks.is_due("G", t(0)), "another computer's by itself");
        assert!(asks.is_due("H", t(ASK_AGAIN_SECS)));
        // A call that ends in between asks for it too.
        asks.asked_for("H", t(300));
        assert!(!asks.is_due("H", t(299 + ASK_AGAIN_SECS)) && asks.is_due("H", t(300 + ASK_AGAIN_SECS)));
        // The ask of last night does not hold back the one of the morning.
        assert!(!asks.is_due("H", t(301)) && asks.is_due("H", clocks(9 * 3600, 301)));
        // LIST ME turned off forgets what was kept, so the clock asks anew.
        asks.forget_kept();
        assert!(asks.is_due("H", t(301)));
        // Ten minutes, as the texts say: it is asked again well before what
        // was kept runs out.
        assert_eq!(ASK_AGAIN_SECS, 10 * 60);
        assert!(2 * ASK_AGAIN_SECS < KEPT_FOR_SECS);
        // Bounded: those that are due again go first, then the oldest.
        let mut asks = KnockAsks::default();
        asks.asked_for("due again", t(0));
        for i in 1..MAX_ASKED_HOSTS as u64 {
            asks.asked_for(&format!("h{i}"), t(ASK_AGAIN_SECS + i));
        }
        assert_eq!(asks.hosts.len(), MAX_ASKED_HOSTS);
        let late = t(ASK_AGAIN_SECS + MAX_ASKED_HOSTS as u64);
        asks.asked_for("one more", late);
        assert_eq!(asks.hosts.len(), MAX_ASKED_HOSTS);
        assert!(!asks.hosts.contains_key("due again") && !asks.is_due("h1", late));
        asks.asked_for("and one more", late);
        assert_eq!(asks.hosts.len(), MAX_ASKED_HOSTS);
        assert!(asks.is_due("h1", late) && !asks.is_due("h2", late), "the oldest alone");
        asks.asked_for("h2", late);
        assert_eq!(asks.hosts.len(), MAX_ASKED_HOSTS, "one already there takes no new place");
    }

    #[test]
    fn book_roundtrips_through_its_file() {
        let dir = std::env::temp_dir().join(format!("ssf-knocks-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(KNOCKS_FILE);
        let _ = std::fs::remove_file(&path);
        assert_eq!(KnockBook::load(&path), KnockBook::default(), "no file, empty book");
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        book.confirm_sent("c1", "ab", 1000);
        book.settle_sent("c1", "ab");
        book.record_inbox(InboxKnock { from: "J".into(), room: "r".into(), era: 3, confirmed_height: 2000, coin_id: "k1".into(), last_rendezvous: 2000, settled: false });
        book.save(&path).unwrap();
        assert_eq!(KnockBook::load(&path), book);
        std::fs::write(&path, b"{not json").unwrap();
        assert_eq!(KnockBook::load(&path), KnockBook::default(), "an unreadable file starts empty");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Stage 4 design §4.4 and §8 (6): a knock entry files its parked input
    /// and its payer beside its coin, and `knocks.json` keeps both across a
    /// restart. An entry an older node wrote has neither, whether it is in
    /// the shape the build before this one wrote or an older one still: it
    /// loads with no parked input, which reads back as its one coin, and no
    /// payer, and the rest of the entry is read as before.
    #[test]
    fn a_sent_knock_keeps_its_parked_input_and_payer_through_the_book_file_and_an_older_entry_loads_without_them() {
        use crate::chia_resolve::{parse_hex32, WriteCoins};
        let dir = std::env::temp_dir().join(format!("ssf-knocks-parked-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(KNOCKS_FILE);
        // A burner's first knock: the gift as its coin, the dish coin as its
        // parked input, the burner as its payer.
        let (gift, dish, burner) = ("a1".repeat(32), "f1".repeat(32), "b1".repeat(32));
        let mut book = KnockBook::default();
        book.record_sent(SentKnock { parked: dish.clone(), payer: Some(burner.clone()), ..sent("H", 3, &gift, 100) });
        book.save(&path).unwrap();
        let loaded = KnockBook::load(&path);
        assert_eq!(loaded, book);
        let k = &loaded.sent[0];
        assert_eq!((k.coin_id.as_str(), k.parked.as_str(), k.payer.as_deref()), (gift.as_str(), dish.as_str(), Some(burner.as_str())));
        assert_eq!(WriteCoins::filed(&k.coin_id, &k.parked), Some(WriteCoins { parent: parse_hex32(&gift).unwrap(), parked: parse_hex32(&dish).unwrap() }));
        // knocks.json as the build before this one writes it, and an entry
        // older still that keeps only the fields that never had a default.
        let coin = "c0".repeat(32);
        let older = format!(
            r#"{{
  "sent": [
    {{
      "host": "H",
      "room": "r",
      "era": 3,
      "hint": "ab",
      "coin_id": "{coin}",
      "memo": "{memo}",
      "pushed_at": 100,
      "confirmed_height": 0,
      "last_rendezvous": 0,
      "settled": false,
      "spend": 7
    }},
    {{
      "host": "G",
      "room": "r",
      "era": 3,
      "hint": "ab",
      "coin_id": "{coin}",
      "pushed_at": 200
    }}
  ],
  "inbox": []
}}"#,
            memo = "cd".repeat(32)
        );
        std::fs::write(&path, older).unwrap();
        let loaded = KnockBook::load(&path);
        let then = SentKnock { memo: "cd".repeat(32), spend: Some(7), parked: String::new(), payer: None, ..sent("H", 3, &coin, 100) };
        let oldest = SentKnock { memo: String::new(), parked: String::new(), payer: None, ..sent("G", 3, &coin, 200) };
        assert_eq!(loaded.sent, vec![then, oldest], "loaded, with no parked input and no payer");
        assert!(loaded.inbox.is_empty());
        for k in &loaded.sent {
            assert_eq!(WriteCoins::filed(&k.coin_id, &k.parked), parse_hex32(&coin).map(WriteCoins::one), "{}: read back as its one coin", k.host);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// ⛓️ While Chia is off on this computer the node starts with an empty
    /// book and leaves `knocks.json` as it is, mode included.
    #[test]
    fn while_chia_is_off_the_knock_book_is_not_read() {
        let dir = std::env::temp_dir().join(format!("ssf-knocks-off-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(KNOCKS_FILE);
        let mut book = KnockBook::default();
        book.record_sent(sent("H", 3, "c1", 100));
        book.save(&path).unwrap();
        #[cfg(unix)]
        use std::os::unix::fs::PermissionsExt;
        #[cfg(unix)]
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        #[cfg(unix)]
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(KnockBook::at_start(&path, true), KnockBook::default(), "an empty book while Chia is off");
        #[cfg(unix)]
        assert_eq!(mode(&path), 0o644, "the file is not tightened while Chia is off");
        assert_eq!(KnockBook::at_start(&path, false), book, "with Chia on, the book is read");
        #[cfg(unix)]
        assert_eq!(mode(&path), 0o600, "…and tightened, as before");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
