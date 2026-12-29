//! 📞 Calls where they pay, and a look at the DHT where they do not.
//!
//! A page names the computers of its room with every frame it sends: up to
//! eight of the room's holders, and whoever its pass names. The mesh names
//! those it was told of. The node dials each one that it has no link with,
//! and until this file it dialed again as soon as a dial had ended, for as
//! long as the computer was named. A holder's record is a route for thirty
//! days, so a computer that was off for a month was called for a month, by
//! every computer in the room.
//!
//! A page whose room stands still names nobody, for hours at times, and it is
//! not told that a link is lost. So what it said last stands, and a computer
//! that answered the last time ([`Calls::answers`]) is called by the node itself
//! wherever a page wants it and it is not linked (main.rs
//! `mesh_maintenance_loop`): when its link is lost, and once it is linked in one
//! room for the others too, one after the other. That counts as a naming, and
//! nobody answering ends it.
//!
//! The calls do pay where the other computer may be back any moment: they
//! keep this home's router open toward it, so it is linked within a second of
//! its return (brainstorming/MEASUREMENTS/
//! 2026-12-28-calls-to-computers-that-are-off.md). So a computer is called
//! as before, one call after the other for as long as it is named ([`Why`]):
//!
//! - for a quarter of an hour after this computer started, or got an address
//!   it did not have ([`OwnAddrs`]): it is the one that the others have to
//!   find again, and its calls keep its router open toward them until they
//!   have;
//! - for a quarter of an hour after the link with that computer was lost;
//! - while the player waits for the room it is named in;
//! - while the DHT cannot be read, and in a node that has no DHT client;
//! - until a call to it has gone unanswered whose last attempt began after a
//!   look at its record, so that nothing is missed between the two.
//!
//! After that it is not called. Its address record on the DHT is looked at
//! instead ([`look_at`]): every half minute for the first hour that it is
//! waited for and every four minutes after, one look at a time, ten seconds
//! apart at least, for as long as it is named and for two hours after where a
//! page has the room open (ten minutes where none has). A node signs that
//! record anew when it starts and when its addresses change, and puts the
//! same one again every hour. So a record that no look has seen, or one
//! where there was none, says that the computer is back, and it is called:
//! once, also at the addresses of that record, by the look itself where no
//! page names the computer just then. One call follows too when the DHT can
//! be read again, and when a computer is named again after the looks for it
//! had stopped. What each way of calling less cost, and what this one came to
//! between routers that let nobody in:
//! brainstorming/MEASUREMENTS/2026-12-28-calls-then-looks.md.
//!
//! And once an hour, at a moment that both computers know. Two that are both
//! on and only look for each other find nothing new in each other's record.
//! Called an hour after the last call each, they called at moments of their
//! own, and a router that lets nobody in lets the other's call in only while
//! its own computer calls: the two calls have to meet. So every pair of
//! computers has a moment in each hour, worked out from the two node ids
//! ([`minute_of`]) and counted by the clock, the same whichever of the two
//! asks. When it has come (main.rs `call_at_their_minute`):
//!
//! - a computer that was linked with this one since the node started is called
//!   once, for as long as it is looked for, whatever its record says: a whole
//!   call, as it was called once an hour before;
//! - any other computer that a page wants in a room it has open, and that is
//!   not linked there, has its record looked at. Where it has one, or the DHT
//!   did not answer, it is tried: [`TRY_ATTEMPTS`] attempts with the knock
//!   through the DHT beside them, a minute and a half, as a room's list has
//!   its computers dialed (main.rs `begin_try`). That is no call, and does
//!   not count as one, and the room's pages hear of it only where it lands
//!   (main.rs `is_a_try`). A record says that its computer was on, not that it
//!   is: a computer puts its record again every hour for as long as it runs,
//!   and the DHT's nodes keep one for as long as they see fit after that. So
//!   a computer that went off days ago may be tried once an hour by whoever
//!   still names it, which a whole call would be too much for. It goes on for
//!   as long as the page has the room open, also when the looks above have
//!   stopped: a page whose room stands still names nobody for hours. A record
//!   that no look had seen is the computer's one call, here as at any look.
//!
//! The other computer goes by the same rule at the same moment, so nothing has
//! to pass between the two first: no knock, no list and no chain. Their clocks
//! have to agree to within the time that one of the two goes on for: a try a
//! minute and a half, a call four and a half
//! (brainstorming/MEASUREMENTS/2026-12-29-calls-at-the-same-minute.md). A
//! clock that is whole hours off, as one set by hand to another zone's time,
//! changes nothing: the moment is the same in every hour.
//!
//! What is not held back: a computer that another one introduces (main.rs
//! `meet`), one from a room's list (room_list.rs) or whose beacon is lit
//! (main.rs `dial_by_their_beacons`), and the holds of the chain
//! (chia_watch.rs). The mesh's own repeat dial, the graft, goes by this rule.
//! Nor are those counted as the call that nobody answered: that is a whole
//! call, which goes on to the chain where the chain is asked, and a list's
//! dial counts only where it does so (main.rs `is_a_whole_call`).
//!
//! 🚪 A call asks at its end for a knock through the chain. Where no call comes
//! for long, the node asks for it by a clock of its own, for as long as nobody
//! has answered (`Calls::who_did_not_answer`).
//!
//! What the rule cannot see: a computer that runs with the DHT off
//! (`SSF_NO_DHT=1`) leaves no record. It calls as before itself, and is
//! called once by the others and then only as above.
//!
//! The lock of the book here is the last one taken: nothing else is locked,
//! and nothing of the node is called, while it is held.

use std::collections::{BTreeSet, HashMap};
use std::net::{IpAddr, SocketAddr};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use iroh::PublicKey;

/// The times of the rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Times {
    /// For how long this computer calls as before after its start, and after
    /// it got an address that it did not have.
    pub(crate) fresh: Duration,
    /// For how long a computer is called as before after the link with it was
    /// lost.
    pub(crate) lost: Duration,
    /// From one look at a computer's record to the next, for the first
    /// [`Times::often_for`] that it is waited for.
    pub(crate) look: Duration,
    pub(crate) often_for: Duration,
    /// And after that.
    pub(crate) look_later: Duration,
    /// From the begin of one look to the begin of the next at least, whoever
    /// they are for.
    pub(crate) gap: Duration,
    /// How often two computers that are not linked call each other at the
    /// moment that both work out ([`minute_of`]). Both have to go by the same.
    pub(crate) again: Duration,
    /// For how long after it was last named a computer is looked for where no
    /// page has its room open.
    pub(crate) named_for: Duration,
    /// And where a page has: a page that has nothing to say of its room names
    /// nobody, and the game keeps every room it has a pass to open.
    pub(crate) kept_for: Duration,
    /// For how long what a computer was named with is used before it is taken
    /// anew: a page names it many times a second. One that was named without
    /// an address is asked for one at every naming.
    pub(crate) how_for: Duration,
}

impl Times {
    pub(crate) const REAL: Self = Self {
        fresh: Duration::from_secs(15 * 60),
        lost: Duration::from_secs(15 * 60),
        look: Duration::from_secs(30),
        often_for: Duration::from_secs(60 * 60),
        look_later: Duration::from_secs(4 * 60),
        gap: Duration::from_secs(10),
        again: Duration::from_secs(60 * 60),
        named_for: Duration::from_secs(10 * 60),
        kept_for: Duration::from_secs(2 * 60 * 60),
        how_for: Duration::from_secs(30),
    };

    /// 🧪 The same, `speed` times as fast.
    fn faster(self, speed: u32) -> Self {
        let speed = speed.max(1);
        Self {
            fresh: self.fresh / speed,
            lost: self.lost / speed,
            look: self.look / speed,
            often_for: self.often_for / speed,
            look_later: self.look_later / speed,
            gap: self.gap / speed,
            again: self.again / speed,
            named_for: self.named_for / speed,
            kept_for: self.kept_for / speed,
            how_for: self.how_for / speed,
        }
    }

    /// Was a computer named a short while ago, at `named`: within the time
    /// that it is looked for after, which is longer where a page has its room
    /// open (`open`)?
    fn named_lately(&self, named: Instant, open: bool, now: Instant) -> bool {
        now.saturating_duration_since(named) < if open { self.kept_for } else { self.named_for }
    }

    /// The times a node goes by. 🧪 `SSF_CALLS_TEST_SPEED=<n>` makes them `n`
    /// times as fast, for a test that cannot wait a quarter of an hour: only
    /// on a DHT of the test's own (`SSF_DHT_BOOTSTRAP`), and the node says so.
    pub(crate) fn by(speed: Option<&str>, own_dht_net: bool) -> Self {
        match speed.map(str::trim).and_then(|speed| speed.parse::<u32>().ok()).filter(|speed| *speed > 1) {
            Some(speed) if own_dht_net => {
                println!("🧪 Calls: the times of the rule run {speed} times as fast (SSF_CALLS_TEST_SPEED, on a DHT of a test's own)");
                Self::REAL.faster(speed)
            }
            Some(_) => {
                eprintln!("⚠️ SSF_CALLS_TEST_SPEED is for a test on a DHT of its own (SSF_DHT_BOOTSTRAP): it changes nothing here");
                Self::REAL
            }
            None => Self::REAL,
        }
    }
}

/// How many looks in a row must find no record before the one from before
/// counts as gone. A single look can miss it: not every DHT node that keeps
/// it answers every time.
const GONE_LOOKS: u8 = 3;

/// How many of a computer's records are remembered by their numbers. A record
/// is new when its number is none of them. A later one is new, and so is an
/// earlier one that no look has seen: the number is the time by the clock of
/// the computer that signed it, and a clock can be put back. A DHT node that
/// still hands out a record from before, where no look has met that one, costs
/// one call.
const SEEN_MOST: usize = 16;

/// How many computers the book holds at most. Each room names eight, and the
/// mesh a few hundred at most.
const KNOWN_MOST: usize = 4096;

/// For how long an address that this computer had is still one of its own:
/// one that is gone and back within that time is not new ([`OwnAddrs`]).
const SAME_FOR: Duration = Duration::from_secs(5 * 60);

/// This computer's own addresses, as far as the rule goes by them: whether it
/// has one now that it did not have. Their ports do not count.
#[derive(Debug, Default)]
pub(crate) struct OwnAddrs {
    has: BTreeSet<IpAddr>,
    /// Those it had until a moment ago, and since when each is gone.
    gone: HashMap<IpAddr, Instant>,
}

impl OwnAddrs {
    pub(crate) fn new(has: BTreeSet<IpAddr>) -> Self {
        Self { has, gone: HashMap::new() }
    }

    /// The addresses are `has` at `now`: whether one of them is new. An
    /// address that comes and goes with a network that falters would
    /// otherwise begin the calls anew every time.
    pub(crate) fn news(&mut self, has: BTreeSet<IpAddr>, now: Instant) -> bool {
        for gone in self.has.difference(&has) {
            self.gone.insert(*gone, now);
        }
        self.gone.retain(|_, since| now.saturating_duration_since(*since) < SAME_FOR);
        let news = has.difference(&self.has).any(|addr| !self.gone.contains_key(addr));
        for back in &has {
            self.gone.remove(back);
        }
        self.has = has;
        news
    }
}

/// For how long after it came the moment of two computers still counts
/// ([`Calls::whose_minute`]). The node looks every second. A computer that
/// slept through the moment, or whose clock was put forward over it, has missed
/// it: the other one called then, and a call now would meet nobody.
pub(crate) const MINUTE_STANDS: Duration = Duration::from_secs(5);

/// From when on the moments count that a turn of the node at `to` sees to,
/// where the turn before was at `before`, both by the clock: all since that
/// one, and none that came longer ago than [`MINUTE_STANDS`].
pub(crate) fn turn_from(before: Duration, to: Duration) -> Duration {
    before.max(to.saturating_sub(MINUTE_STANDS))
}

/// 📞 When in every stretch of `every` the computers `a` and `b` call each other
/// where they are not linked: so long after the stretch began, the stretches
/// counted from 1970 by the clock. The same whichever of the two asks, and
/// another moment for every pair, so that a computer's calls do not all begin
/// at once. Nothing secret is in it: it follows from the two node ids.
///
/// Both computers have to work out the same moment. A change to the words
/// below, to how the ids go in or to [`Times::again`] parts the computers that
/// have it from those that do not.
pub(crate) fn minute_of(a: &PublicKey, b: &PublicKey, every: Duration) -> Duration {
    let (first, second) = if a.as_bytes() <= b.as_bytes() { (a, b) } else { (b, a) };
    let mut hasher = blake3::Hasher::new_derive_key("StarStationFurlong 2026-12-29 the moment at which two computers call each other v1");
    hasher.update(first.as_bytes());
    hasher.update(second.as_bytes());
    let mut word = [0u8; 8];
    word.copy_from_slice(&hasher.finalize().as_bytes()[..8]);
    Duration::from_millis(u64::from_le_bytes(word) % (every.as_millis() as u64).max(1))
}

/// The last moment at or before `clock` that lies `after` into a stretch of
/// `every`, the stretches counted from 1970 as `clock` is. None before the
/// first one.
fn last_moment(clock: Duration, after: Duration, every: Duration) -> Option<Duration> {
    let (clock, after, every) = (clock.as_millis(), after.as_millis(), every.as_millis().max(1));
    let stretches = clock.checked_sub(after)? / every;
    Some(Duration::from_millis((stretches * every + after) as u64))
}

/// The clock that the moments of two computers are counted by: the time since
/// 1970, as this computer has it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Clock {
    /// 🧪 By how many milliseconds it counts as ahead of the computer's own.
    ahead: i64,
}

impl Clock {
    /// The clock a node goes by. 🧪 `SSF_CALLS_TEST_CLOCK=<seconds>` makes it
    /// count as so many seconds ahead of the computer's own, or behind it
    /// where that is negative, for a test of two computers whose clocks
    /// differ: only on a DHT of the test's own (`SSF_DHT_BOOTSTRAP`), and the
    /// node says so.
    pub(crate) fn by(ahead: Option<&str>, own_dht_net: bool) -> Self {
        match ahead.map(str::trim).and_then(|ahead| ahead.parse::<i32>().ok()).filter(|ahead| *ahead != 0) {
            Some(ahead) if own_dht_net => {
                println!("🧪 Calls: this node's clock counts as {ahead} s ahead for the moment at which two computers call each other (SSF_CALLS_TEST_CLOCK, on a DHT of a test's own)");
                Self { ahead: i64::from(ahead) * 1_000 }
            }
            Some(_) => {
                eprintln!("⚠️ SSF_CALLS_TEST_CLOCK is for a test on a DHT of its own (SSF_DHT_BOOTSTRAP): it changes nothing here");
                Self::default()
            }
            None => Self::default(),
        }
    }

    /// What it says where the computer's own says `own`.
    fn at(&self, own: Duration) -> Duration {
        Duration::from_millis((own.as_millis() as u64).saturating_add_signed(self.ahead))
    }

    /// The time now.
    pub(crate) fn now(&self) -> Duration {
        self.at(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default())
    }
}

/// How far into its hour the moment of two computers comes, for the log: in
/// minutes and whole seconds, as a clock shows it.
fn how_far_in(after: Duration) -> String {
    match (after.as_secs() / 60, after.as_secs() % 60) {
        (0, s) => format!("{s} s"),
        (min, 0) => format!("{min} min"),
        (min, s) => format!("{min} min {s} s"),
    }
}

/// A time of the rule for the log: in minutes where it is whole ones, and
/// else in seconds.
pub(crate) fn span(time: Duration) -> String {
    match time.as_millis() {
        ms if ms >= 60_000 && ms % 60_000 == 0 => format!("{} min", ms / 60_000),
        ms if ms % 1_000 == 0 => format!("{} s", ms / 1_000),
        ms => format!("{:.1} s", ms as f64 / 1_000.0),
    }
}

/// What a page is told of a computer that is not called for now, where it
/// names it for the first time (main.rs `NamedOnStream`). The words are for
/// whoever reads them: the page goes by the mark that comes with them
/// (main.rs `bridge_status_body`), since no dial stands behind this word.
pub(crate) const NOT_CALLED: &str = "not called for now: nobody answered its last call, and its address record on the DHT says nothing new";

/// Why a call to a computer may begin.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Why {
    /// This computer has just started or got an address it did not have.
    Fresh,
    /// The link with that computer was lost a short while ago.
    Lost,
    /// The player waits for the room.
    Awaited,
    /// The DHT cannot be read: nothing would say that the computer is back.
    Blind,
    /// No call to it has gone unanswered that a look came before.
    Due,
}

/// What a computer was last named with: all that a call to it needs.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct How {
    pub(crate) room: String,
    pub(crate) relays: Vec<String>,
    pub(crate) addrs: Vec<String>,
    pub(crate) tier: u8,
}

/// What a look at a computer's address record found ([`look_at`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Look {
    /// No DHT node answered.
    Unread,
    /// The DHT answered: the latest record's number and addresses, where
    /// there is one.
    Read(Option<(i64, Vec<SocketAddr>)>),
}

/// What the looks at a computer's record have found.
#[derive(Clone, Debug)]
struct Looked {
    /// The numbers of the records that the looks found, the last
    /// [`SEEN_MOST`] of them, and none once [`GONE_LOOKS`] looks in a row
    /// found no record.
    seen: Vec<i64>,
    gone: u8,
    /// Where the record of the last look that found one says the computer is.
    addrs: Vec<SocketAddr>,
}

impl Looked {
    /// A look found the record numbered `seq`: whether no look had.
    fn is_new(&mut self, seq: i64) -> bool {
        if self.seen.contains(&seq) {
            return false;
        }
        if self.seen.len() >= SEEN_MOST {
            self.seen.remove(0);
        }
        self.seen.push(seq);
        true
    }
}

/// One computer that this one has, had or wants a link with.
#[derive(Clone, Debug)]
struct Known {
    /// When it was last heard of in any way: named, linked or lost.
    touched: Instant,
    /// When and with what a page or the mesh last named it while it was not
    /// linked.
    named: Option<(Instant, How)>,
    /// Since when it is waited for: it was first named, its link was lost, or
    /// its record changed. The looks come often for a while from then.
    since: Instant,
    /// How many links with it began since the node started, at least one where
    /// one was lost.
    links: u32,
    lost: Option<Instant>,
    /// When the last attempt began of the last call to it that nobody
    /// answered: the network library looks the computer up anew for each
    /// attempt. None once a link with it stands.
    vain: Option<Instant>,
    /// A call whose last attempt began before this does not count as
    /// unanswered: something has been learned since, or nobody has looked for
    /// the computer for long. Nothing before the first look.
    call_after: Option<Instant>,
    look: Option<Looked>,
    /// When its record was last looked at, or passed over.
    looked_at: Option<Instant>,
    /// Whether the log has said that it is not called for now.
    held: bool,
}

impl Known {
    fn new(now: Instant) -> Self {
        Self { touched: now, named: None, since: now, links: 0, lost: None, vain: None, call_after: None, look: None, looked_at: None, held: false }
    }

    /// Has a call to it gone unanswered that still counts?
    fn waits(&self) -> bool {
        matches!((self.vain, self.call_after), (Some(tried), Some(after)) if tried >= after)
    }

    /// Why a call to it may begin at `now`, if it may. `fresh`: this computer
    /// has just started or moved. `reads`: the last look got an answer from
    /// the DHT.
    fn why(&self, now: Instant, awaited: bool, fresh: bool, reads: bool, lost_for: Duration) -> Option<Why> {
        if fresh {
            Some(Why::Fresh)
        } else if self.lost.is_some_and(|lost| now.saturating_duration_since(lost) < lost_for) {
            Some(Why::Lost)
        } else if awaited {
            Some(Why::Awaited)
        } else if !reads {
            Some(Why::Blind)
        } else if !self.waits() {
            Some(Why::Due)
        } else {
            None
        }
    }
}

/// A computer whose record a look is due at ([`Calls::due_for_a_look`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DueLook {
    pub(crate) target: PublicKey,
    /// The room it was last named in, and when.
    pub(crate) room: String,
    pub(crate) named: Instant,
}

/// How many attempts a try at the moment of two computers has (main.rs
/// `begin_try`), of the eight of a call: a minute and a half. The other
/// computer's try or call has to begin within that, and it is long enough
/// for a computer that is on to see the knock through the DHT and open
/// (dht_knock.rs: it looks every 30 s).
pub(crate) const TRY_ATTEMPTS: u32 = 3;

/// What the moment of two computers brings for one of them
/// ([`Calls::at_its_minute`]), with what it is dialed by, and why, for the
/// log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum AtTheMoment {
    /// One whole call: where nobody answers, it counts.
    Call(How, &'static str),
    /// A try of [`TRY_ATTEMPTS`] attempts, which does not.
    Try(How, &'static str),
}

/// A computer whose moment with this one has come ([`Calls::whose_minute`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Minute {
    pub(crate) target: PublicKey,
    /// The room it was last named in while it was not linked, and when. None
    /// where nobody has named it so.
    pub(crate) named: Option<(String, Instant)>,
    /// Whether a link with it began since the node started.
    pub(crate) linked_before: bool,
}

struct Book {
    /// This computer.
    own: PublicKey,
    times: Times,
    /// Whether the node has a DHT client at all.
    dht: bool,
    fresh_until: Instant,
    /// Whether the last look got an answer from the DHT. Nothing before the
    /// first one.
    reads: Option<bool>,
    last_look: Option<Instant>,
    known: HashMap<PublicKey, Known>,
}

impl Book {
    /// The entry of `target`, made where there is none. The book is kept
    /// small: what nobody has heard of for long goes first.
    fn entry(&mut self, target: PublicKey, now: Instant) -> &mut Known {
        if !self.known.contains_key(&target) && self.known.len() >= KNOWN_MOST {
            let kept_for = self.times.kept_for;
            self.known.retain(|_, known| now.saturating_duration_since(known.touched) < kept_for);
            if self.known.len() >= KNOWN_MOST {
                if let Some(oldest) = self.known.iter().min_by_key(|(_, known)| known.touched).map(|(key, _)| *key) {
                    self.known.remove(&oldest);
                }
            }
        }
        let known = self.known.entry(target).or_insert_with(|| Known::new(now));
        known.touched = now;
        known
    }

    /// What a look at `target`'s record found is taken down. None where the
    /// DHT did not answer. Else whether it is news: a record that none of the
    /// looks before had seen, or one where they found none. A computer's
    /// first look brings no news: what it finds is what the next ones are held
    /// against.
    fn looked(&mut self, target: &PublicKey, found: Look, now: Instant) -> Option<bool> {
        let record = match found {
            Look::Unread => {
                if self.reads != Some(false) {
                    println!("📞 The DHT did not answer a look at a computer's address record: until it does, whoever does not answer is called again at once, as before");
                }
                self.reads = Some(false);
                return None;
            }
            Look::Read(record) => record,
        };
        if self.reads == Some(false) {
            println!("📞 The DHT answers again: every computer that is waited for is called once");
            for known in self.known.values_mut().filter(|known| known.look.is_some()) {
                known.call_after = Some(now);
                known.held = false;
            }
        }
        self.reads = Some(true);
        let Some(known) = self.known.get_mut(target) else { return Some(false) };
        match (&mut known.look, record) {
            // The first look: what it found is what the next ones are held
            // against, and a call counts as unanswered from here on.
            (None, record) => {
                let (seen, addrs) = record.map_or((Vec::new(), Vec::new()), |(seq, addrs)| (vec![seq], addrs));
                known.look = Some(Looked { seen, gone: 0, addrs });
                known.call_after = Some(now);
                Some(false)
            }
            (Some(look), Some((seq, addrs))) => {
                let had_one = !look.seen.is_empty();
                look.gone = 0;
                look.addrs = addrs;
                let news = look.is_new(seq);
                if news {
                    println!("📞 {target} has an address record on the DHT {}: it is called", if had_one { "that no look has seen" } else { "where it had none" });
                    known.call_after = Some(now);
                    known.since = now;
                    known.held = false;
                }
                Some(news)
            }
            (Some(look), None) => {
                look.gone = look.gone.saturating_add(1);
                if look.gone >= GONE_LOOKS {
                    look.seen.clear();
                    look.addrs.clear();
                }
                Some(false)
            }
        }
    }
}

/// 📞 Whom this computer calls again, and whom it only looks for (the module's
/// text).
pub(crate) struct Calls {
    book: Mutex<Book>,
}

impl Calls {
    /// The book of the node `own` that started at `now`, with a DHT client or
    /// without.
    pub(crate) fn new(own: PublicKey, now: Instant, dht: bool, times: Times) -> Self {
        if dht {
            println!(
                "📞 Calls: a computer that nobody answers for is called again at once for this computer's first {}, for {} after a link with it was lost, and while its room is waited for. After that its address record on the DHT is looked at, and it is called when that changes. Once every {}, at a moment that the two computers have in common, it is called if it was linked with this one before, and tried for a short while if a page wants it and it has a record",
                span(times.fresh),
                span(times.lost),
                span(times.again)
            );
        } else {
            println!("📞 Calls: no DHT client in this run, so a computer that nobody answers for is called again at once, for as long as it is named");
        }
        Self { book: Mutex::new(Book { own, times, dht, fresh_until: now + times.fresh, reads: None, last_look: None, known: HashMap::new() }) }
    }

    pub(crate) fn times(&self) -> Times {
        self.book.lock().unwrap().times
    }

    /// A page or the mesh names `target`, which is not linked: why a call to
    /// it may begin now, if it may. `how` is asked for what it was named with
    /// where that is not known or no longer new.
    pub(crate) fn ask(&self, target: PublicKey, now: Instant, awaited: bool, how: impl FnOnce() -> How) -> Option<Why> {
        let mut book = self.book.lock().unwrap();
        let (own, times, fresh, reads) = (book.own, book.times, now < book.fresh_until, book.dht && book.reads == Some(true));
        let known = book.entry(target, now);
        match &mut known.named {
            Some((at, had)) if !had.addrs.is_empty() && now.saturating_duration_since(*at) < times.how_for => {}
            // One room names a computer with its addresses, by the pass that
            // the player has just pasted, and another by its id alone. What
            // comes without any leaves those it had.
            named => {
                let mut how = how();
                if how.addrs.is_empty() {
                    how.addrs = named.take().map(|(_, had)| had.addrs).unwrap_or_default();
                }
                *named = Some((now, how));
            }
        }
        let why = known.why(now, awaited, fresh, reads, times.lost);
        match why {
            None if !known.held => {
                known.held = true;
                println!(
                    "📞 {target} is not called again for now: nobody answered, and its address record on the DHT says nothing new. The record is looked at every {}, later every {}, and it is called when that changes. Once every {}, at the two computers' moment, which comes {} into it by the clock, it is called or tried",
                    span(times.look),
                    span(times.look_later),
                    span(times.again),
                    how_far_in(minute_of(&own, &target, times.again))
                );
            }
            Some(_) => known.held = false,
            None => {}
        }
        why
    }

    /// The call to `target` ended and nobody answered. Its last attempt began
    /// at `tried`. A whole call: not a dial of a room's list that ends before
    /// the chain is asked (main.rs `is_a_whole_call`).
    pub(crate) fn unanswered(&self, target: &PublicKey, tried: Instant) {
        if let Some(known) = self.book.lock().unwrap().known.get_mut(target) {
            known.vain = Some(tried);
        }
    }

    /// A link with `target` stands. Nothing is kept of a computer that
    /// nobody here has named: whoever dials this one is not written down for
    /// it, and a link that is lost is ([`Calls::lost`]).
    pub(crate) fn linked(&self, target: &PublicKey, now: Instant) {
        if let Some(known) = self.book.lock().unwrap().known.get_mut(target) {
            known.touched = now;
            known.links += 1;
            known.vain = None;
            known.lost = None;
            known.held = false;
        }
    }

    /// The link with `target` is lost.
    pub(crate) fn lost(&self, target: PublicKey, now: Instant) {
        let mut book = self.book.lock().unwrap();
        let known = book.entry(target, now);
        known.links = known.links.max(1);
        known.lost = Some(now);
        known.since = now;
    }

    /// This computer got an address that it did not have: it calls as before
    /// for a while, as after its start.
    pub(crate) fn new_address(&self, now: Instant) {
        let mut book = self.book.lock().unwrap();
        let until = now + book.times.fresh;
        if now >= book.fresh_until {
            println!("📞 This computer has an address that it did not have: for {} it calls again at once whoever does not answer", span(book.times.fresh));
        }
        book.fresh_until = book.fresh_until.max(until);
    }

    /// Where the latest record that a look saw says `target` is. A dial goes
    /// there too: the network library's own lookup goes by the first answer
    /// it gets, which may be an older record.
    pub(crate) fn found(&self, target: &PublicKey) -> Vec<SocketAddr> {
        self.book.lock().unwrap().known.get(target).and_then(|known| known.look.as_ref()).map(|look| look.addrs.clone()).unwrap_or_default()
    }

    /// 🚪 The addresses that a call to `target` goes by: where the latest
    /// record that a look saw says it is ([`Calls::found`]), then those it was
    /// last named with. For the holds that a knock sets (chia_watch.rs), which
    /// know of the addresses on the chain alone: while a computer was called
    /// for as long as it was named, its calls went to these, and kept the holds
    /// from running.
    #[cfg(feature = "chia-read")]
    pub(crate) fn known_at(&self, target: &PublicKey) -> Vec<SocketAddr> {
        let mut addrs = self.found(target);
        let named = self.book.lock().unwrap().known.get(target).and_then(|known| known.named.as_ref().map(|(_, how)| how.addrs.clone())).unwrap_or_default();
        for addr in named.iter().filter_map(|addr| addr.parse::<SocketAddr>().ok()) {
            if !addrs.contains(&addr) {
                addrs.push(addr);
            }
        }
        addrs
    }

    /// Did `target` answer the last time: a link with it stood since the node
    /// started, and no call to it has gone unanswered since? Such a computer is
    /// called wherever a page wants a link with it, with no frame of the page's to
    /// begin the call (main.rs `mesh_maintenance_loop`). One whole call that nobody
    /// answers ends that, until there is a link again.
    pub(crate) fn answers(&self, target: &PublicKey) -> bool {
        self.book.lock().unwrap().known.get(target).is_some_and(|known| known.links > 0 && known.vain.is_none())
    }

    /// How many links with `target` began since the node started? Where there was
    /// one, a call that nobody answers says as a rule that the computer is off
    /// (main.rs `report_dial_status`).
    pub(crate) fn links_before(&self, target: &PublicKey) -> u32 {
        self.book.lock().unwrap().known.get(target).map_or(0, |known| known.links)
    }

    /// 🚪 The computers whose last call nobody answered, and that have not been
    /// linked since: whom this node's clock asks for a knock on (main.rs
    /// `knock_on_those_who_did_not_answer`).
    #[cfg(feature = "chia-read")]
    pub(crate) fn who_did_not_answer(&self) -> Vec<PublicKey> {
        self.book.lock().unwrap().known.iter().filter(|(_, known)| known.vain.is_some()).map(|(target, _)| *target).collect()
    }

    /// The computers whose record a look is due at now, the one that waited
    /// longest first: none where the last look began less than
    /// [`Times::gap`] ago, or there is no DHT client.
    pub(crate) fn due_for_a_look(&self, now: Instant) -> Vec<DueLook> {
        let book = self.book.lock().unwrap();
        if !book.dht || book.last_look.is_some_and(|last| now.saturating_duration_since(last) < book.times.gap) {
            return Vec::new();
        }
        let times = &book.times;
        let mut due: Vec<(Option<Instant>, DueLook)> = book
            .known
            .iter()
            .filter_map(|(target, known)| {
                let (named, how) = known.named.as_ref()?;
                let every = if now.saturating_duration_since(known.since) < times.often_for { times.look } else { times.look_later };
                let is_due = known.looked_at.is_none_or(|at| now.saturating_duration_since(at) >= every);
                is_due.then(|| (known.looked_at, DueLook { target: *target, room: how.room.clone(), named: *named }))
            })
            .collect();
        due.sort_by_key(|(looked_at, due)| (*looked_at, due.named));
        due.into_iter().map(|(_, due)| due).collect()
    }

    /// The turn of `due` has come at `now`: does a look at its record begin?
    /// `open` says whether the computer is still looked for in the room it was
    /// last named in, and then whether a page has that room open (main.rs
    /// `looked_for`).
    ///
    /// None begins for one that is not: it is linked by now, or its room is
    /// gone. And none for one that nobody has named for long, which is longer
    /// where a page has the room open. Nobody learns then whether it is back, so
    /// it is called once when it is named again.
    pub(crate) fn look_begins(&self, due: &DueLook, open: Option<bool>, now: Instant) -> bool {
        let mut book = self.book.lock().unwrap();
        let for_long = !book.times.named_lately(due.named, open == Some(true), now);
        let begins = open.is_some() && !for_long;
        if begins {
            book.last_look = Some(now);
        }
        if let Some(known) = book.known.get_mut(&due.target) {
            known.looked_at = Some(now);
            if for_long {
                known.call_after = known.call_after.map(|_| now);
            }
        }
        begins
    }

    /// What the look at `target`'s record found. Where a call to it is due
    /// now, what to call it with.
    pub(crate) fn looked(&self, target: &PublicKey, found: Look, now: Instant) -> Option<How> {
        let mut book = self.book.lock().unwrap();
        book.looked(target, found, now)?;
        let known = book.known.get(target)?;
        if known.waits() {
            return None;
        }
        known.named.as_ref().map(|(_, how)| how.clone())
    }

    /// Was a computer named a short while ago, at `named`, as the looks count
    /// it ([`Calls::look_begins`])? `open`: a page has the room open that it
    /// was named in.
    pub(crate) fn named_lately(&self, named: Instant, open: bool, now: Instant) -> bool {
        self.book.lock().unwrap().times.named_lately(named, open, now)
    }

    /// 📞 The computers whose moment with this one ([`minute_of`]) came after
    /// `from` and by `to`, two times of the clock: of those that a page wants
    /// (`wanted`), and of those that were linked with this one since the node
    /// started and that somebody has named since. Each comes once in every
    /// [`Times::again`], for whoever asks again from where they asked last.
    pub(crate) fn whose_minute(&self, wanted: &[PublicKey], from: Duration, to: Duration) -> Vec<Minute> {
        let book = self.book.lock().unwrap();
        let every = book.times.again;
        let came = |target: &PublicKey| *target != book.own && last_moment(to, minute_of(&book.own, target, every), every).is_some_and(|at| at > from);
        let of = |target: &PublicKey| {
            let known = book.known.get(target);
            Minute { target: *target, named: known.and_then(|known| known.named.as_ref()).map(|(at, how)| (how.room.clone(), *at)), linked_before: known.is_some_and(|known| known.links > 0) }
        };
        let linked_before = book.known.iter().filter(|(target, known)| known.links > 0 && known.named.is_some() && !wanted.contains(*target)).map(|(target, _)| target);
        let mut due: Vec<Minute> = wanted.iter().chain(linked_before).filter(|target| came(target)).map(of).collect();
        due.sort_by_key(|due| *due.target.as_bytes());
        due
    }

    /// 📞 The moment of this computer and `target` has come: what begins for
    /// it now? The other computer asks itself the same just now.
    ///
    /// `looked_for`: it is still looked for in the room that it was last
    /// named in ([`Calls::named_lately`]). Then one that was linked with this
    /// computer since the node started is called, whatever its record says,
    /// and no look is made for it (`found` is None).
    ///
    /// `wanted`: a page that has a room open wants it there, where it is not
    /// linked, and this is what a dial goes by. Its record was looked at
    /// then, and `found` is what the look found. It is tried where it has a
    /// record, by this look or by one of the last few, since a look can miss
    /// one; and where the DHT did not answer, which says nothing. Where the
    /// look saw a record that none before it had seen, that is the
    /// computer's one call, as at any look, and it is made now.
    ///
    /// Nothing else makes a call of a try. Not the call that the book owes a
    /// computer once nobody has named it for long ([`Calls::look_begins`]):
    /// that one is for whoever names it again, and the moment is no naming.
    /// In a room that stands still it comes every hour, and a call each time
    /// would be the calls to computers that are off once more.
    ///
    /// A call is one call: the next that nobody answers counts.
    pub(crate) fn at_its_minute(&self, target: PublicKey, found: Option<Look>, wanted: Option<How>, looked_for: bool, now: Instant) -> Option<AtTheMoment> {
        let mut book = self.book.lock().unwrap();
        if wanted.is_some() {
            book.entry(target, now);
        }
        let looked = found.map(|found| book.looked(&target, found, now));
        let known = book.known.get_mut(&target)?;
        if known.links > 0 && looked_for {
            known.call_after = Some(now);
            known.held = false;
            let how = wanted.or_else(|| known.named.as_ref().map(|(_, how)| how.clone()))?;
            return Some(AtTheMoment::Call(how, "it was linked with this computer before"));
        }
        let how = wanted?;
        let has_a_record = known.look.as_ref().is_some_and(|look| !look.seen.is_empty());
        match looked? {
            None => Some(AtTheMoment::Try(how, "the DHT did not answer, and nothing else says that it is off")),
            Some(true) => Some(AtTheMoment::Call(how, "its address record on the DHT is one that no look had seen")),
            Some(false) if has_a_record => Some(AtTheMoment::Try(how, "its address record is on the DHT")),
            Some(false) => None,
        }
    }
}

/// How long a look may take. One took 1 to 4 s on the real DHT when the
/// page's note was measured (dht_note.rs).
const LOOK_BOUND: Duration = Duration::from_secs(30);

/// The latest of the records in `items`, with the addresses it names: every
/// answer is read. The DHT's nodes answer in no order, and one that missed
/// the last write still hands out the record from before.
fn latest(items: impl IntoIterator<Item = n0_mainline::MutableItem>) -> Option<(i64, Vec<SocketAddr>)> {
    let newest = items.into_iter().max_by_key(|item| item.seq())?;
    let addrs = iroh_dns::pkarr::SignedPacket::from_parts_unchecked(newest.key(), newest.signature(), iroh_dns::pkarr::Timestamp::from_micros(newest.seq() as u64), newest.value())
        .ok()
        .and_then(|packet| iroh::endpoint_info::EndpointInfo::from_pkarr_signed_packet(&packet).ok())
        .map(|info| info.ip_addrs().copied().collect())
        .unwrap_or_default();
    Some((newest.seq(), addrs))
}

/// 📞 A look at the address record that the computer `node` keeps on the DHT
/// (iroh-mainline-address-lookup): signed by its key, numbered with the time
/// of its signing. One question to the DHT's nodes nearest to it, and no
/// packet to the computer itself.
pub(crate) async fn look_at(dht: &n0_mainline::Dht, node: &PublicKey) -> Look {
    use n0_future::StreamExt;
    let key = node.as_bytes();
    let read = async {
        // Both ask the same nodes with one query: the client runs one at a
        // time for a target, and whoever asks meanwhile shares it.
        let answers = dht.get_mutable(key, None, None).await.ok()?;
        let nearest = dht.get_closest_nodes(n0_mainline::MutableItem::target_from_key(key, None));
        let (items, nearest) = tokio::join!(answers.collect::<Vec<_>>(), nearest);
        Some((items, nearest.ok()?))
    };
    match tokio::time::timeout(LOOK_BOUND, read).await {
        // A record came, or at least one node answered that it has none.
        Ok(Some((items, nearest))) if !items.is_empty() || !nearest.is_empty() => Look::Read(latest(items)),
        _ => Look::Unread,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;

    const S: Duration = Duration::from_secs(1);
    const MIN: Duration = Duration::from_secs(60);

    fn node(n: u8) -> PublicKey {
        SecretKey::from_bytes(&[n; 32]).public()
    }

    fn how(room: &str) -> How {
        How { room: room.to_string(), relays: Vec::new(), addrs: vec!["203.0.113.7:44442".to_string()], tier: 2 }
    }

    fn at(addr: &str) -> SocketAddr {
        addr.parse().expect("an address")
    }

    /// This computer, in these tests.
    fn own() -> PublicKey {
        node(200)
    }

    /// A node with a DHT client that started at `start`, and its first
    /// quarter of an hour over at `start + 15 * MIN`.
    fn calls(start: Instant) -> Calls {
        Calls::new(own(), start, true, Times::REAL)
    }

    /// One call to `target` that nobody answers: it ends at `ended`, and its
    /// last attempt began half a minute before.
    fn in_vain(calls: &Calls, target: &PublicKey, ended: Instant) {
        calls.unanswered(target, ended - 30 * S);
    }

    fn record(seq: i64) -> Look {
        Look::Read(Some((seq, vec![at("198.51.100.4:44442")])))
    }

    /// The turn of `target` at `now`, last named just then by a page that has
    /// the room open: a look begins.
    fn looks(calls: &Calls, target: &PublicKey, now: Instant) {
        assert!(calls.look_begins(&DueLook { target: *target, room: "a".to_string(), named: now }, Some(true), now));
    }

    /// The turn of `target` at `now`, which is linked by then: no look begins.
    fn passes(calls: &Calls, target: &PublicKey, now: Instant) {
        assert!(!calls.look_begins(&DueLook { target: *target, room: "a".to_string(), named: now }, None, now));
    }

    /// What the moment brings ([`AtTheMoment`]): a whole call, or a try.
    const CALL: bool = true;
    const TRY: bool = false;

    /// [`Calls::at_its_minute`]: which of the two it brings, and what the
    /// computer is dialed by.
    fn at_its_minute(calls: &Calls, target: PublicKey, found: Option<Look>, wanted: Option<How>, looked_for: bool, now: Instant) -> Option<(bool, How)> {
        calls.at_its_minute(target, found, wanted, looked_for, now).map(|brings| match brings {
            AtTheMoment::Call(how, _) => (CALL, how),
            AtTheMoment::Try(how, _) => (TRY, how),
        })
    }

    /// A look at `target` that begins and ends at `now`.
    fn look(calls: &Calls, target: &PublicKey, found: Look, now: Instant) -> Option<How> {
        looks(calls, target, now);
        calls.looked(target, found, now)
    }

    #[test]
    fn a_computer_is_called_until_a_call_after_a_look_went_unanswered() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        let ask = |now| calls.ask(x, now, false, || how("a"));

        // First named: it is called. So it is while that call runs.
        assert_eq!([ask(late), ask(late + S)], [Some(Why::Blind); 2], "no look has said yet that the DHT can be read");
        // The first look comes while the call runs. Its last attempt began
        // after the look, so once nobody answered it is not called again.
        assert_eq!(look(&calls, &x, Look::Read(None), late + 2 * S), Some(how("a")), "no call has gone unanswered yet");
        assert_eq!(ask(late + 3 * S), Some(Why::Due));
        in_vain(&calls, &x, late + 40 * S);
        assert_eq!([ask(late + 41 * S), ask(late + 3 * MIN), ask(late + 50 * MIN)], [None; 3]);
        // And the looks that find nothing new begin no call.
        for minute in 1..50 {
            assert_eq!(look(&calls, &x, Look::Read(None), late + minute * MIN), None);
        }

        // Another one was called, and nobody answered, before any look at its
        // record: it could have come back between the two. So it is called
        // once more after the look, by the look itself where no page names it
        // just then, and not again after that.
        let y = node(2);
        let ask = |now| calls.ask(y, now, false, || how("a"));
        assert_eq!(ask(late), Some(Why::Due));
        in_vain(&calls, &y, late + 40 * S);
        assert_eq!(ask(late + 41 * S), Some(Why::Due), "no look yet: as before");
        in_vain(&calls, &y, late + 80 * S);
        assert_eq!(look(&calls, &y, Look::Read(None), late + 81 * S), Some(how("a")));
        assert_eq!(ask(late + 82 * S), Some(Why::Due));
        in_vain(&calls, &y, late + 120 * S);
        assert_eq!(ask(late + 121 * S), None);
        assert_eq!(look(&calls, &y, Look::Read(None), late + 150 * S), None);
    }

    #[test]
    fn a_record_that_no_look_has_seen_begins_one_call_and_a_known_one_none() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        let ask = |now| calls.ask(x, now, false, || how("a"));
        ask(late);
        assert!(look(&calls, &x, record(100), late + S).is_some());
        assert_eq!(calls.found(&x), [at("198.51.100.4:44442")]);
        in_vain(&calls, &x, late + 40 * S);
        assert_eq!(ask(late + 41 * S), None);

        // The same record, and a look that finds none: nothing new.
        for (step, found) in [record(100), Look::Read(None), record(100)].into_iter().enumerate() {
            assert_eq!(look(&calls, &x, found, late + (step as u32 + 2) * MIN), None);
            assert_eq!(ask(late + (step as u32 + 2) * MIN + S), None);
        }
        // A later one: the computer has started, or has moved. The look
        // begins the call, with what the computer was last named with, and a
        // page that names it is not held back either.
        let news = Look::Read(Some((200, vec![at("198.51.100.9:44442")])));
        assert_eq!(look(&calls, &x, news, late + 10 * MIN), Some(how("a")));
        assert_eq!(calls.found(&x), [at("198.51.100.9:44442")]);
        assert_eq!(ask(late + 10 * MIN + S), Some(Why::Due));
        // A call that was running when the look came does not count: its last
        // attempt began before.
        calls.unanswered(&x, late + 10 * MIN - 5 * S);
        assert_eq!(ask(late + 10 * MIN + 3 * S), Some(Why::Due));
        // The one after it does, and that is the last.
        in_vain(&calls, &x, late + 11 * MIN);
        assert_eq!(ask(late + 11 * MIN + S), None);
        assert_eq!(look(&calls, &x, record(200), late + 12 * MIN), None);
        // A DHT node that missed the last write still hands out the record
        // from before: the looks have seen it, and it says nothing.
        assert_eq!(look(&calls, &x, record(100), late + 13 * MIN), None);
        assert_eq!(calls.found(&x), [at("198.51.100.4:44442")], "where the last look's record says it is");
        #[cfg(feature = "chia-read")]
        assert_eq!(calls.known_at(&x), [at("198.51.100.4:44442"), at("203.0.113.7:44442")], "and then where it was last named");
        // An earlier one that no look has seen: the computer may be back with
        // its clock put back. One call, and that record is known from then on.
        assert_eq!(look(&calls, &x, record(50), late + 14 * MIN), Some(how("a")));
        in_vain(&calls, &x, late + 15 * MIN);
        for (step, found) in [record(50), record(200), record(100)].into_iter().enumerate() {
            assert_eq!(look(&calls, &x, found, late + (step as u32 + 16) * MIN), None);
        }
    }

    /// One room names a computer by its id alone, and another, whose pass the
    /// player has just pasted, with its addresses, for less than half a minute.
    /// Whichever comes first, the addresses are kept until others come, for its
    /// calls and for the holds of a knock.
    #[test]
    fn the_addresses_that_a_computer_was_named_with_are_kept_until_others_come() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        let by_its_id = |room: &str| How { addrs: Vec::new(), ..how(room) };
        let moved = || How { addrs: vec!["203.0.113.9:44442".to_string(), "198.51.100.4:44442".to_string(), "no address".to_string()], ..how("c") };
        // What a call that a look begins goes by now.
        let called_with = |now| look(&calls, &x, Look::Read(None), now).expect("no call has gone unanswered yet");
        calls.ask(x, late, false, || by_its_id("a"));
        assert_eq!(called_with(late + S), by_its_id("a"));
        // The pass's room is taken at once, and the other one, half a minute
        // later, does not take its addresses away.
        calls.ask(x, late + 2 * S, false, || how("b"));
        calls.ask(x, late + 3 * S, false, || by_its_id("a"));
        assert_eq!(called_with(late + 4 * S), how("b"));
        calls.ask(x, late + 40 * S, false, || by_its_id("a"));
        assert_eq!(called_with(late + 41 * S), how("a"));
        // Others take their place, half a minute after the last.
        calls.ask(x, late + 50 * S, false, moved);
        assert_eq!(called_with(late + 51 * S), how("a"));
        calls.ask(x, late + 70 * S, false, moved);
        assert_eq!(called_with(late + 71 * S), moved());
        // A knock's holds go where its record says it is and then to these,
        // each once.
        look(&calls, &x, record(100), late + 72 * S);
        #[cfg(feature = "chia-read")]
        assert_eq!(calls.known_at(&x), [at("198.51.100.4:44442"), at("203.0.113.9:44442")]);
        #[cfg(feature = "chia-read")]
        assert!(calls.known_at(&node(2)).is_empty(), "nobody has named that one");
    }

    /// Where nobody names a computer for long the looks for it stop. Whether it
    /// has come back meanwhile nobody knows then, so it is called once when it
    /// is named again.
    #[test]
    fn a_computer_that_is_named_again_after_the_looks_had_stopped_is_called_once() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x, y) = (start + 20 * MIN, node(1), node(2));
        let ask = |target, now| calls.ask(target, now, false, || how("a"));
        for target in [x, y] {
            ask(target, late);
            look(&calls, &target, record(100), late + S);
            in_vain(&calls, &target, late + 40 * S);
            assert_eq!(ask(target, late + MIN), None);
        }
        let named = late + MIN;
        let turn = |target, open, after: Duration| calls.look_begins(&DueLook { target, room: "a".to_string(), named }, open, named + after);
        // The room it was named in is gone, as one the player has left, and
        // another names it soon after: that is no news.
        assert!(!turn(x, None, MIN));
        assert_eq!(ask(x, named + MIN), None);
        // Where no page has the room open, it is looked for until ten minutes
        // after it was last named, and then no more, time after time.
        assert!(turn(x, Some(false), 10 * MIN - S));
        assert_eq!(ask(x, named + 10 * MIN - S), None);
        for minutes in [10, 14, 18] {
            assert!(!turn(x, Some(false), minutes * MIN));
        }
        assert_eq!([ask(x, named + 19 * MIN), ask(y, named + 19 * MIN)], [Some(Why::Due), None]);
        in_vain(&calls, &x, named + 20 * MIN);
        assert_eq!(ask(x, named + 20 * MIN + S), None);
        assert_eq!(look(&calls, &x, record(100), named + 21 * MIN), None);
        // Where a page has, until two hours after.
        assert!(turn(y, Some(true), 120 * MIN - S));
        assert_eq!(ask(y, named + 120 * MIN - S), None);
        assert!(!turn(y, Some(true), 120 * MIN));
        assert_eq!(ask(y, named + 120 * MIN + S), Some(Why::Due));
        // One that no look was for yet is called until one was, as ever.
        let z = node(3);
        ask(z, named);
        in_vain(&calls, &z, named + 2 * MIN);
        assert!(!turn(z, Some(false), 121 * MIN));
        in_vain(&calls, &z, named + 122 * MIN);
        assert_eq!(ask(z, named + 123 * MIN), Some(Why::Due));
    }

    /// 🚪 This node's clock goes through a computer from the end of a call that
    /// nobody answered until there is a link, whether or not that computer is
    /// called, looked for or named meanwhile.
    #[cfg(feature = "chia-read")]
    #[test]
    fn whoever_did_not_answer_is_one_of_them_until_there_is_a_link() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x, y) = (start + 20 * MIN, node(1), node(2));
        for target in [x, y] {
            calls.ask(target, late, false, || how("a"));
        }
        assert!(calls.who_did_not_answer().is_empty(), "their calls have not ended");
        in_vain(&calls, &x, late + 5 * MIN);
        assert_eq!(calls.who_did_not_answer(), [x]);
        // A look sees it back, and it is called again: until that call ends in
        // a link, nobody has answered.
        look(&calls, &x, Look::Read(None), late + 6 * MIN);
        assert!(look(&calls, &x, record(100), late + 7 * MIN).is_some());
        assert_eq!(calls.who_did_not_answer(), [x]);
        // Nobody names it for hours, and the looks for it stop.
        assert!(!calls.look_begins(&DueLook { target: x, room: "a".to_string(), named: late }, Some(true), late + 180 * MIN));
        assert_eq!(calls.who_did_not_answer(), [x]);
        // A link, and a link that is lost: it is called first
        // (`Calls::answers`).
        calls.linked(&x, late + 200 * MIN);
        assert!(calls.who_did_not_answer().is_empty());
        calls.lost(x, late + 210 * MIN);
        assert!(calls.who_did_not_answer().is_empty());
        in_vain(&calls, &x, late + 215 * MIN);
        assert_eq!(calls.who_did_not_answer(), [x]);
    }

    /// 📞 The node itself calls a computer that it had a link with, wherever a
    /// page wants one: from the first link on, and until a call goes unanswered.
    /// That a page named it while it was not linked has nothing to do with it,
    /// nor how long ago, nor whether the DHT can be read.
    #[test]
    fn a_computer_answers_from_its_first_link_until_a_call_goes_unanswered() {
        let start = Instant::now();
        for dht in [true, false] {
            let calls = Calls::new(own(), start, dht, Times::REAL);
            let (late, x, y) = (start + 20 * MIN, node(1), node(2));
            // Named, called, and not there yet.
            calls.ask(x, late, false, || how("a"));
            assert!(!calls.answers(&x));
            in_vain(&calls, &x, late + 5 * MIN);
            assert!(!calls.answers(&x) && calls.links_before(&x) == 0);
            // It is back, and linked for hours. A loss is the time for a call.
            calls.linked(&x, late + 30 * MIN);
            assert!(calls.answers(&x) && calls.links_before(&x) == 1);
            calls.lost(x, late + 300 * MIN);
            assert!(calls.answers(&x));
            assert_eq!(calls.ask(x, late + 300 * MIN + 5 * S, false, || how("a")), Some(Why::Lost));
            // That call is a naming as well: the looks go on from it.
            assert_eq!(calls.due_for_a_look(late + 301 * MIN).iter().map(|due| (due.target, due.named)).collect::<Vec<_>>(), if dht { vec![(x, late + 300 * MIN + 5 * S)] } else { Vec::new() });
            // Nobody answered: once is enough, until there is a link again. That
            // there was one stands, and the next one counts.
            in_vain(&calls, &x, late + 305 * MIN);
            assert!(!calls.answers(&x) && calls.links_before(&x) == 1);
            calls.linked(&x, late + 400 * MIN);
            assert!(calls.answers(&x) && calls.links_before(&x) == 2);
            // One that dialed this computer, and that nobody named before.
            assert!(!calls.answers(&y));
            calls.linked(&y, late);
            calls.lost(y, late + MIN);
            assert!(calls.answers(&y));
        }
    }

    #[test]
    fn the_records_of_a_computer_are_remembered_by_their_numbers_the_last_few() {
        let mut look = Looked { seen: Vec::new(), gone: 0, addrs: Vec::new() };
        for seq in 0..SEEN_MOST as i64 + 4 {
            assert!(look.is_new(seq) && !look.is_new(seq));
        }
        assert_eq!(look.seen.len(), SEEN_MOST);
        assert!(!look.is_new(SEEN_MOST as i64 + 3) && !look.is_new(4), "the last ones are remembered");
        assert!(look.is_new(0), "and one from long before is new again");
    }

    #[test]
    fn a_time_is_said_in_minutes_or_in_seconds() {
        assert_eq!([span(15 * MIN), span(30 * S), span(S / 2), span(90 * S), span(4 * S)], ["15 min", "30 s", "0.5 s", "90 s", "4 s"]);
    }

    #[test]
    fn a_record_where_there_was_none_begins_a_call_whatever_its_number() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        let ask = |now| calls.ask(x, now, false, || how("a"));
        ask(late);
        look(&calls, &x, record(100), late + S);
        in_vain(&calls, &x, late + 40 * S);
        // Two looks miss the record, as a look can: it is still known.
        for step in 1..GONE_LOOKS {
            assert_eq!(look(&calls, &x, Look::Read(None), late + u32::from(step) * MIN), None);
        }
        assert_eq!(look(&calls, &x, record(100), late + 5 * MIN), None);
        // Three in a row find none: the DHT's nodes have dropped it, the
        // computer has been off for hours. Whatever record comes next is new,
        // also the very same one.
        for step in 0..GONE_LOOKS {
            assert_eq!(look(&calls, &x, Look::Read(None), late + (6 + u32::from(step)) * MIN), None);
        }
        assert!(calls.found(&x).is_empty());
        assert_eq!(look(&calls, &x, record(100), late + 10 * MIN), Some(how("a")));
        assert_eq!(ask(late + 10 * MIN + S), Some(Why::Due));

        // And so for a computer that had no record at the first look.
        let y = node(2);
        calls.ask(y, late, false, || how("b"));
        look(&calls, &y, Look::Read(None), late + S);
        in_vain(&calls, &y, late + 40 * S);
        assert_eq!(calls.ask(y, late + MIN, false, || how("b")), None);
        assert_eq!(look(&calls, &y, record(5), late + 2 * MIN), Some(how("b")));
    }

    #[test]
    fn calls_go_on_for_a_quarter_of_an_hour_after_a_link_was_lost() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        let ask = |now| calls.ask(x, now, false, || how("a"));
        // It dialed this computer, so no page ever named it while it was not
        // linked. Its link is lost.
        calls.linked(&x, late);
        calls.lost(x, late + MIN);
        assert_eq!(ask(late + MIN + S), Some(Why::Lost));
        look(&calls, &x, record(100), late + MIN + 2 * S);
        // Call after call, for a quarter of an hour.
        for minute in 2..16 {
            in_vain(&calls, &x, late + minute * MIN);
            assert_eq!(ask(late + minute * MIN + S), Some(Why::Lost), "{minute} min after the link was lost");
        }
        in_vain(&calls, &x, late + 16 * MIN);
        assert_eq!(ask(late + 16 * MIN + S), None);
        // A link, however it came about, and all is as at the beginning.
        calls.linked(&x, late + 20 * MIN);
        calls.lost(x, late + 30 * MIN);
        assert_eq!(ask(late + 31 * MIN), Some(Why::Lost));
        assert_eq!(ask(late + 46 * MIN), Some(Why::Due), "no call has gone unanswered since the link");
    }

    #[test]
    fn a_computer_is_called_as_before_while_its_room_is_waited_for() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        calls.ask(x, late, false, || how("a"));
        look(&calls, &x, Look::Read(None), late + S);
        in_vain(&calls, &x, late + 40 * S);
        assert_eq!(calls.ask(x, late + MIN, false, || how("a")), None);
        // The player asks for a room that names it: called, call after call.
        for minute in 2..30 {
            assert_eq!(calls.ask(x, late + minute * MIN, true, || how("b")), Some(Why::Awaited));
            in_vain(&calls, &x, late + minute * MIN + 40 * S);
        }
        // Somebody brought the room, or the half hour is over.
        assert_eq!(calls.ask(x, late + 31 * MIN, false, || how("b")), None);
    }

    #[test]
    fn this_computer_calls_as_before_when_it_has_just_started_or_moved() {
        let start = Instant::now();
        let calls = calls(start);
        let x = node(1);
        let ask = |now| calls.ask(x, now, false, || how("a"));
        assert_eq!(ask(start + S), Some(Why::Fresh));
        look(&calls, &x, Look::Read(None), start + 2 * S);
        for minute in 1..15 {
            in_vain(&calls, &x, start + minute * MIN);
            assert_eq!(ask(start + minute * MIN + S), Some(Why::Fresh), "{minute} min after the start");
        }
        assert_eq!(ask(start + 15 * MIN + S), None, "the last call went unanswered after the look");
        // It has an address that it did not have: the others have to find it
        // again, and its calls keep its router open toward them meanwhile.
        calls.new_address(start + 60 * MIN);
        assert_eq!([ask(start + 60 * MIN + S), ask(start + 74 * MIN)], [Some(Why::Fresh); 2]);
        in_vain(&calls, &x, start + 75 * MIN);
        assert_eq!(ask(start + 75 * MIN + S), None);
        // One more new address while that runs adds its own quarter of an hour.
        calls.new_address(start + 80 * MIN);
        calls.new_address(start + 85 * MIN);
        assert_eq!([ask(start + 99 * MIN), ask(start + 101 * MIN)], [Some(Why::Fresh), None]);
    }

    #[test]
    fn an_address_that_was_away_for_a_moment_is_not_a_new_one() {
        let start = Instant::now();
        let set = |addrs: &[&str]| addrs.iter().map(|addr| addr.parse::<IpAddr>().expect("an address")).collect::<BTreeSet<_>>();
        let mut own = OwnAddrs::new(set(&["192.168.1.5"]));
        assert!(!own.news(set(&["192.168.1.5"]), start + S));
        // One more: new.
        assert!(own.news(set(&["192.168.1.5", "2001:db8::5"]), start + 2 * S));
        // It goes, and is back within five minutes: the one it had.
        assert!(!own.news(set(&["192.168.1.5"]), start + MIN));
        assert!(!own.news(set(&["192.168.1.5", "2001:db8::5"]), start + 5 * MIN));
        // The network is down for longer: what it comes back with is new,
        // also where it is the same as before.
        assert!(!own.news(set(&[]), start + 10 * MIN));
        assert!(own.news(set(&["192.168.1.5"]), start + 16 * MIN));
        // Another network.
        assert!(own.news(set(&["10.0.0.7"]), start + 17 * MIN));
        assert!(!own.news(set(&["10.0.0.7"]), start + 18 * MIN));
    }

    #[test]
    fn while_the_dht_cannot_be_read_calls_go_on_and_one_follows_when_it_can() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x, y) = (start + 20 * MIN, node(1), node(2));
        for target in [x, y] {
            calls.ask(target, late, false, || how("a"));
            look(&calls, &target, record(100), late + S);
            in_vain(&calls, &target, late + 40 * S);
            assert_eq!(calls.ask(target, late + MIN, false, || how("a")), None);
        }
        // No DHT node answers a look: nothing would say that a computer is
        // back, so both are called as before.
        assert_eq!(look(&calls, &x, Look::Unread, late + 2 * MIN), None);
        for minute in 3..9 {
            for target in [x, y] {
                assert_eq!(calls.ask(target, late + minute * MIN, false, || how("a")), Some(Why::Blind));
                in_vain(&calls, &target, late + minute * MIN + 40 * S);
            }
            assert_eq!(look(&calls, &y, Look::Unread, late + minute * MIN + 50 * S), None);
        }
        // It answers again, with the records as they were: one call each, by
        // the look for the one it was for, and no more.
        assert_eq!(look(&calls, &x, record(100), late + 10 * MIN), Some(how("a")));
        for target in [x, y] {
            assert_eq!(calls.ask(target, late + 10 * MIN + S, false, || how("a")), Some(Why::Due));
            in_vain(&calls, &target, late + 11 * MIN);
            assert_eq!(calls.ask(target, late + 11 * MIN + S, false, || how("a")), None);
        }
    }

    #[test]
    fn a_node_with_no_dht_client_calls_as_before() {
        let start = Instant::now();
        let calls = Calls::new(own(), start, false, Times::REAL);
        let (late, x) = (start + 20 * MIN, node(1));
        for minute in 0..120 {
            assert_eq!(calls.ask(x, late + minute * MIN, false, || how("a")), Some(Why::Blind));
            in_vain(&calls, &x, late + minute * MIN + 40 * S);
            assert!(calls.due_for_a_look(late + minute * MIN + 50 * S).is_empty());
        }
    }

    /// Both computers of a pair work the moment out for themselves, and the
    /// two calls meet only where they come to the same one. So does a computer
    /// on another version of the game: the numbers here are what this one
    /// comes to, and a change to them parts the two.
    #[test]
    fn two_computers_work_out_the_same_moment_and_every_pair_its_own() {
        let hour = 60 * MIN;
        let (a, b, c) = (node(1), node(2), node(3));
        assert_eq!(minute_of(&a, &b, hour), minute_of(&b, &a, hour), "whichever of the two asks");
        assert_eq!([minute_of(&a, &b, hour), minute_of(&a, &c, hour), minute_of(&b, &c, hour)].map(|at| at.as_millis()), [PIN_AB, PIN_AC, PIN_BC]);
        // Within the hour, and spread over it: a computer's calls do not all
        // begin together.
        let moments: Vec<Duration> = (10..210).map(|n| minute_of(&a, &node(n), hour)).collect();
        assert!(moments.iter().all(|at| *at < hour));
        for quarter in 0..4 {
            let there = moments.iter().filter(|at| at.as_secs() / (15 * 60) == quarter).count();
            assert!((30..=70).contains(&there), "{there} of 200 in quarter {quarter} of the hour");
        }
        // The times of a test run faster, and the moment lies within them.
        assert!(minute_of(&a, &b, MIN) < MIN);
        assert_eq!(minute_of(&a, &b, Duration::ZERO), Duration::ZERO);
    }

    /// What [`minute_of`] comes to for the computers of these tests, in
    /// milliseconds after the hour.
    const PIN_AB: u128 = 3_256_994;
    const PIN_AC: u128 = 2_656_023;
    const PIN_BC: u128 = 383_312;

    #[test]
    fn the_last_moment_is_found_by_the_clock_and_a_turn_sees_to_those_since_the_last() {
        let (hour, after) = (60 * MIN, 17 * MIN + 3 * S);
        assert_eq!([how_far_in(after), how_far_in(45 * S + Duration::from_millis(900)), how_far_in(12 * MIN)], ["17 min 3 s", "45 s", "12 min"], "as the log says it");
        assert_eq!(last_moment(Duration::ZERO, after, hour), None);
        assert_eq!(last_moment(after - S, after, hour), None);
        assert_eq!(last_moment(after, after, hour), Some(after));
        assert_eq!(last_moment(after + hour - S, after, hour), Some(after));
        assert_eq!(last_moment(after + hour, after, hour), Some(after + hour));
        let now = Duration::from_secs(500_000 * 3600) + 5 * MIN;
        assert_eq!(last_moment(now, after, hour), Some(Duration::from_secs(499_999 * 3600) + after));
        assert_eq!(last_moment(now + 15 * MIN, after, hour), Some(Duration::from_secs(500_000 * 3600) + after));

        // A turn a second after the last sees to that second.
        assert_eq!(turn_from(now, now + S), now);
        // The computer slept for an hour, or its clock was put forward: the
        // moments that came meanwhile are over, the others called then.
        assert_eq!(turn_from(now, now + hour), now + hour - MINUTE_STANDS);
        // Its clock was put back: this turn sees to nothing, and the next one
        // goes on from the clock as it is then.
        assert_eq!(turn_from(now, now - MIN), now);
    }

    #[test]
    fn the_moment_of_a_computer_comes_once_in_every_hour() {
        let start = Instant::now();
        let calls = calls(start);
        let (hour, x, y) = (60 * MIN, node(1), node(2));
        let (of_x, of_y) = (minute_of(&own(), &x, hour), minute_of(&own(), &y, hour));
        // An hour that begins by the clock, and the turns of a node in it.
        let begins = Duration::from_secs(500_000 * 3600);
        let turn = |wanted: &[PublicKey], from: Duration, to: Duration| calls.whose_minute(wanted, begins + from, begins + to);
        let came = |wanted: &[PublicKey], from: Duration, to: Duration| turn(wanted, from, to).into_iter().map(|due| due.target).collect::<Vec<_>>();

        // No page wants anybody, and nobody was linked: no moment is anybody's.
        assert!(came(&[], Duration::ZERO, hour).is_empty());
        // A page wants two. Each one's moment comes in the turn that the clock
        // passes it in, and in no other until an hour later.
        let both = [x, y];
        assert_eq!(came(&both, hour + of_x - S, hour + of_x), [x]);
        assert!(came(&both, hour + of_x, hour + of_x + S).is_empty(), "it has come");
        assert_eq!(came(&both, 2 * hour + of_x - S, 2 * hour + of_x + S), [x], "and comes an hour later");
        assert_eq!(came(&both, hour + of_y - S / 2, hour + of_y + S / 2), [y]);
        assert_eq!(came(&both, hour, 2 * hour).len(), 2, "each once in an hour");
        // Nothing is known of them: nobody has named them while they were not
        // linked, and no link stood.
        assert_eq!(turn(&both, hour + of_x - S, hour + of_x), [Minute { target: x, named: None, linked_before: false }]);
        // This computer is nobody to call.
        assert!(came(&[own()], Duration::ZERO, 2 * hour).is_empty());

        // One that was linked before has a moment with no page that wants it,
        // once somebody has named it since.
        calls.linked(&x, start);
        calls.lost(x, start + S);
        assert!(came(&[], hour + of_x - S, hour + of_x).is_empty(), "nobody has named it");
        calls.ask(x, start + 2 * S, false, || how("a"));
        let linked_before = Minute { target: x, named: Some(("a".to_string(), start + 2 * S)), linked_before: true };
        assert_eq!(turn(&[], hour + of_x - S, hour + of_x), [linked_before.clone()]);
        assert_eq!(turn(&both, hour + of_x - S, hour + of_x), [linked_before], "once, where a page wants it as well");
        // One that was named and never linked has none without a page.
        calls.ask(y, start + 3 * S, false, || how("b"));
        assert!(came(&[], hour + of_y - S, hour + of_y).is_empty());
        assert_eq!(turn(&both, hour + of_y - S, hour + of_y), [Minute { target: y, named: Some(("b".to_string(), start + 3 * S)), linked_before: false }]);
    }

    /// At their moment a computer that a page wants is tried where it has a
    /// record on the DHT: a short dial that is no call. One whose record no
    /// look had seen gets its call there, and one without a record nothing.
    #[test]
    fn at_their_moment_a_computer_that_a_page_wants_is_tried_where_it_has_a_record() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, on, off) = (start + 20 * MIN, node(1), node(2));
        // Both were called after a look, nobody answered, and they are looked
        // for: the one has a record on the DHT, the other has none.
        for (target, found) in [(on, record(100)), (off, Look::Read(None))] {
            calls.ask(target, late, false, || how("a"));
            look(&calls, &target, found, late + S);
            in_vain(&calls, &target, late + 40 * S);
            assert_eq!(calls.ask(target, late + MIN, false, || how("a")), None);
        }
        let ask = |target, now| calls.ask(target, now, false, || how("a"));
        // What the page wants each with, in the room that it has open.
        let wanted = || Some(How { addrs: vec!["203.0.113.8:44442".to_string()], ..how("b") });
        let tried = || wanted().map(|how| (TRY, how));
        let called = || wanted().map(|how| (CALL, how));

        // The one with a record is tried, by what the page wants it with.
        // That is no call: a page that names it then is held back as before.
        // The one without a record is not tried.
        assert_eq!(at_its_minute(&calls, on, Some(record(100)), wanted(), false, late + 30 * MIN), tried());
        assert_eq!([ask(on, late + 30 * MIN + S), ask(on, late + 31 * MIN)], [None; 2]);
        assert_eq!(at_its_minute(&calls, off, Some(Look::Read(None)), wanted(), false, late + 30 * MIN), None);
        assert_eq!(ask(off, late + 30 * MIN + S), None);
        // No page wants it: nothing, whatever its record, since it was never
        // linked with this computer. And nothing where no look was made.
        assert_eq!(at_its_minute(&calls, on, Some(record(100)), None, true, late + 90 * MIN), None);
        assert_eq!(at_its_minute(&calls, on, None, None, true, late + 90 * MIN), None);
        assert_eq!(at_its_minute(&calls, on, None, wanted(), true, late + 90 * MIN), None);

        // A look can miss a record: the one that the last looks saw counts.
        assert_eq!(at_its_minute(&calls, on, Some(Look::Read(None)), wanted(), false, late + 90 * MIN), tried());
        // Three looks in a row find none: the computer has been off for long,
        // and is not tried.
        for minute in [100, 104] {
            assert_eq!(look(&calls, &on, Look::Read(None), late + minute * MIN), None);
        }
        assert_eq!(at_its_minute(&calls, on, Some(Look::Read(None)), wanted(), false, late + 150 * MIN), None);
        assert_eq!(ask(on, late + 150 * MIN + S), None);
        // It is back, with a record that no look has seen. The look at the
        // moment is the one that sees it, where the other looks have stopped
        // by then, and that is the computer's one call, as at any look.
        assert_eq!(at_its_minute(&calls, on, Some(record(300)), wanted(), false, late + 210 * MIN), called());
        assert_eq!(ask(on, late + 210 * MIN + S), Some(Why::Due), "while that call runs");
        in_vain(&calls, &on, late + 215 * MIN);
        assert_eq!(ask(on, late + 215 * MIN + S), None);
        // An hour on the record says nothing new, and the computer is tried.
        assert_eq!(at_its_minute(&calls, on, Some(record(300)), wanted(), false, late + 270 * MIN), tried());
        assert_eq!(ask(on, late + 270 * MIN + S), None);

        // Nobody names it for hours, in a room that stands still, and the
        // looks for it stop: each of their turns from then on leaves it owed
        // one call, for when it is named again. The moment is no naming. It
        // brings a try, hour after hour, and never that call: a computer that
        // has been off for days would get a whole call an hour else, for as
        // long as its record stands.
        let named = late + 270 * MIN + S;
        for hour in 0..4 {
            let moment = named + (150 + 60 * hour) * MIN;
            assert!(!calls.look_begins(&DueLook { target: on, room: "a".to_string(), named }, Some(true), moment - 2 * MIN), "its looks have stopped");
            assert_eq!(at_its_minute(&calls, on, Some(record(300)), wanted(), false, moment), tried(), "{hour} h on");
        }
        // The call is still there for whoever names it again.
        assert!(!calls.look_begins(&DueLook { target: on, room: "a".to_string(), named }, Some(true), named + 400 * MIN));
        assert_eq!(ask(on, named + 401 * MIN), Some(Why::Due));

        // A computer that the book knows nothing of: a page named it while it
        // was linked, and nobody has since. The look at the moment is its
        // first, which can see nothing new. With a record it is tried, as it
        // is an hour on.
        let (unnamed, unnamed_and_off) = (node(3), node(4));
        assert_eq!(at_its_minute(&calls, unnamed, Some(record(7)), wanted(), false, late + 30 * MIN), tried());
        assert_eq!(at_its_minute(&calls, unnamed, Some(record(7)), wanted(), false, late + 90 * MIN), tried());
        assert_eq!(at_its_minute(&calls, unnamed, Some(record(8)), wanted(), false, late + 150 * MIN), called(), "a record that no look has seen");
        assert_eq!(at_its_minute(&calls, unnamed_and_off, Some(Look::Read(None)), wanted(), false, late + 30 * MIN), None);
        assert!(calls.due_for_a_look(late + 31 * MIN).iter().all(|due| ![unnamed, unnamed_and_off].contains(&due.target)), "the moment is no naming: no other look begins for them");
        // And nothing is kept of one that no page wants and nobody named.
        assert_eq!(at_its_minute(&calls, node(5), Some(record(7)), None, true, late + 30 * MIN), None);
        assert!(!calls.book.lock().unwrap().known.contains_key(&node(5)));
    }

    #[test]
    fn at_their_moment_a_computer_is_tried_where_the_dht_did_not_answer() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, x) = (start + 20 * MIN, node(1));
        calls.ask(x, late, false, || how("a"));
        look(&calls, &x, Look::Read(None), late + S);
        in_vain(&calls, &x, late + 40 * S);
        assert_eq!(at_its_minute(&calls, x, Some(Look::Read(None)), Some(how("b")), false, late + 30 * MIN), None);
        // Nothing says that it is off, and nothing would say that it is back.
        assert_eq!(at_its_minute(&calls, x, Some(Look::Unread), Some(how("b")), false, late + 90 * MIN), Some((TRY, how("b"))));
        assert_eq!(calls.ask(x, late + 90 * MIN + S, false, || how("a")), Some(Why::Blind), "as after any look that the DHT did not answer");
        // Not where no page wants it.
        assert_eq!(at_its_minute(&calls, node(2), Some(Look::Unread), None, true, late + 90 * MIN), None);
    }

    /// A computer that was linked with this one before is called at their
    /// moment whatever its record says, for as long as it is looked for: once
    /// an hour, as it was before the moments, when each of two computers
    /// counted the hour from the end of its own last call.
    #[test]
    fn at_their_moment_a_computer_that_was_linked_before_is_called_while_it_is_looked_for() {
        let start = Instant::now();
        let calls = calls(start);
        let (late, linked, never) = (start + 20 * MIN, node(1), node(2));
        calls.linked(&linked, start + MIN);
        calls.lost(linked, start + 2 * MIN);
        for target in [linked, never] {
            calls.ask(target, late, false, || how("a"));
            look(&calls, &target, Look::Read(None), late + S);
            in_vain(&calls, &target, late + 40 * S);
        }
        let ask = |target, now| calls.ask(target, now, false, || how("a"));
        // Between the moments nothing begins, however long ago its last call
        // ended, by a page's naming or by a look.
        assert_eq!([ask(linked, late + 59 * MIN), ask(linked, late + 61 * MIN), ask(linked, late + 119 * MIN), ask(never, late + 119 * MIN)], [None; 4]);
        assert_eq!(look(&calls, &linked, Look::Read(None), late + 119 * MIN), None);
        // At its moment it is called, with what it was last named with. No
        // page need want it, and no look is made for it.
        assert_eq!(at_its_minute(&calls, linked, None, None, true, late + 120 * MIN), Some((CALL, how("a"))));
        assert_eq!([ask(linked, late + 120 * MIN + S), ask(linked, late + 120 * MIN + 20 * S)], [Some(Why::Due); 2], "while that call runs");
        in_vain(&calls, &linked, late + 122 * MIN);
        assert_eq!(ask(linked, late + 122 * MIN + S), None);
        // The one that was never linked is not.
        assert_eq!(at_its_minute(&calls, never, None, None, true, late + 120 * MIN), None);
        assert_eq!(at_its_minute(&calls, never, Some(Look::Read(None)), Some(how("b")), true, late + 120 * MIN), None);

        // Nobody has named it for long, and the looks for it have stopped:
        // nothing for having been linked, also where a page wants it.
        assert_eq!(at_its_minute(&calls, linked, None, None, false, late + 180 * MIN), None);
        assert_eq!(at_its_minute(&calls, linked, Some(Look::Read(None)), Some(how("b")), false, late + 180 * MIN), None);
        // While it is looked for, it is called, by what the page wants it
        // with, and a record that it has changes nothing in that.
        assert_eq!(at_its_minute(&calls, linked, None, Some(how("b")), true, late + 185 * MIN), Some((CALL, how("b"))));
        in_vain(&calls, &linked, late + 190 * MIN);
        look(&calls, &linked, record(5), late + 191 * MIN);
        in_vain(&calls, &linked, late + 196 * MIN);
        assert_eq!(at_its_minute(&calls, linked, None, Some(how("b")), true, late + 240 * MIN), Some((CALL, how("b"))));
        in_vain(&calls, &linked, late + 245 * MIN);
        // No longer looked for, it is tried as any computer that a page wants
        // and that has a record.
        assert_eq!(at_its_minute(&calls, linked, Some(record(5)), Some(how("b")), false, late + 300 * MIN), Some((TRY, how("b"))));
    }

    #[test]
    fn a_computer_is_looked_for_for_longer_where_a_page_has_its_room_open() {
        let start = Instant::now();
        let calls = calls(start);
        assert!(calls.named_lately(start, false, start + 10 * MIN - S) && !calls.named_lately(start, false, start + 10 * MIN));
        assert!(calls.named_lately(start, true, start + 120 * MIN - S) && !calls.named_lately(start, true, start + 120 * MIN));
    }

    #[test]
    fn the_test_clock_counts_only_on_a_dht_of_the_tests_own() {
        let own = Duration::from_secs(1_800_000_000);
        assert_eq!(Clock::by(None, true).at(own), own);
        for raw in ["", "0", "soon", "1.5"] {
            assert_eq!(Clock::by(Some(raw), true), Clock::default(), "{raw:?}");
        }
        assert_eq!(Clock::by(Some("90"), false), Clock::default(), "the real DHT");
        assert_eq!(Clock::by(Some(" 90 "), true).at(own), own + 90 * S);
        assert_eq!(Clock::by(Some("-90"), true).at(own), own - 90 * S);
        // The computer's own clock, where no test says otherwise.
        assert!(Clock::default().now() > Duration::from_secs(1_700_000_000));
    }

    #[test]
    fn looks_come_one_at_a_time_often_for_an_hour_and_then_every_four_minutes() {
        let start = Instant::now();
        let calls = calls(start);
        let late = start + 20 * MIN;
        let due = |now| calls.due_for_a_look(now).into_iter().map(|due| due.target).collect::<Vec<_>>();
        // Nobody is named: nothing to look at. A computer that is linked, or
        // was, and that nobody names, is not looked for either.
        calls.linked(&node(9), late);
        calls.lost(node(9), late);
        assert!(due(late).is_empty());

        // Three are named, one after the other. Each is due at once, the one
        // named first before the others.
        for (n, after) in [(1, 0), (2, 1), (3, 2)] {
            calls.ask(node(n), late + after * S, false, || how("a"));
        }
        assert_eq!(due(late + 3 * S), [node(1), node(2), node(3)]);
        assert_eq!(calls.due_for_a_look(late + 3 * S)[0], DueLook { target: node(1), room: "a".to_string(), named: late });
        // One look begins: no other for ten seconds, whoever it is for.
        looks(&calls, &node(1), late + 3 * S);
        assert!(due(late + 12 * S).is_empty());
        assert_eq!(due(late + 13 * S), [node(2), node(3)]);
        looks(&calls, &node(2), late + 13 * S);
        // The third is linked by now: it is passed over, which takes no turn.
        passes(&calls, &node(3), late + 14 * S);
        assert!(due(late + 24 * S).is_empty(), "nobody is due before the half minute is over");
        // Half a minute after each one's look it is due again: the one that
        // waited longest first.
        assert_eq!(due(late + 33 * S), [node(1)]);
        assert_eq!(due(late + 45 * S), [node(1), node(2), node(3)]);
        // After an hour of waiting the looks come every four minutes.
        for target in [node(1), node(2), node(3)] {
            passes(&calls, &target, late + 61 * MIN);
        }
        assert!(due(late + 64 * MIN).is_empty());
        assert_eq!(due(late + 65 * MIN + S).len(), 3);
        // A record that is new, or a link that is lost, and they come often
        // again for that one.
        looks(&calls, &node(1), late + 66 * MIN);
        calls.looked(&node(1), record(100), late + 66 * MIN);
        looks(&calls, &node(1), late + 67 * MIN);
        calls.looked(&node(1), record(200), late + 67 * MIN);
        for target in [node(2), node(3)] {
            passes(&calls, &target, late + 67 * MIN);
        }
        assert_eq!(due(late + 67 * MIN + 31 * S), [node(1)]);
    }

    #[test]
    fn the_book_stays_small() {
        let start = Instant::now();
        let calls = calls(start);
        let key = |n: usize| {
            let mut seed = [7u8; 32];
            seed[..8].copy_from_slice(&(n as u64).to_be_bytes());
            SecretKey::from_bytes(&seed).public()
        };
        // Old ones that nobody has named for hours, then a crowd.
        for n in 0..100 {
            calls.ask(key(n), start, false, || how("old"));
        }
        let later = start + 3 * 60 * MIN;
        for n in 100..KNOWN_MOST + 200 {
            calls.ask(key(n), later, false, || how("new"));
        }
        let book = calls.book.lock().unwrap();
        assert!(book.known.len() <= KNOWN_MOST, "{}", book.known.len());
        assert!(!book.known.contains_key(&key(0)) && book.known.contains_key(&key(KNOWN_MOST + 199)));
    }

    #[test]
    fn the_latest_of_all_the_answers_counts_and_its_addresses() {
        let key = SecretKey::from_bytes(&[5; 32]);
        assert_eq!(latest([]), None);
        // The answers come in no order: one DHT node has the new record, and
        // those that answer first and last still have the one from before.
        let answers = [record_of(&key, 1_000, "198.51.100.4:44442"), record_of(&key, 3_000, "198.51.100.9:44442"), record_of(&key, 2_000, "198.51.100.5:44442")];
        assert_eq!(latest(answers), Some((3_000, vec![at("198.51.100.9:44442")])));
        // A record that cannot be read still has its number.
        let signer = n0_mainline::SigningKey::from_bytes(&key.to_bytes());
        assert_eq!(latest([n0_mainline::MutableItem::new(&signer, b"not a record", 7, None)]), Some((7, Vec::new())));
    }

    /// A DHT client that asks the nodes at `bootstrap`.
    async fn client(bootstrap: &[String]) -> n0_mainline::Dht {
        let mut builder = n0_mainline::DhtBuilder::default();
        builder.bootstrap(bootstrap);
        let dht = builder.build().expect("a DHT client");
        assert!(matches!(dht.bootstrapped().await, Ok(true)));
        dht
    }

    /// The address record of the computer with `key`, as it puts it on the DHT
    /// (iroh-mainline-address-lookup): signed at `micros`, naming `addr`.
    fn record_of(key: &SecretKey, micros: u64, addr: &str) -> n0_mainline::MutableItem {
        let info = iroh::endpoint_info::EndpointInfo::from_parts(key.public(), iroh::endpoint_info::EndpointData::from_iter([iroh::TransportAddr::Ip(at(addr))]));
        let packet = info.to_pkarr_signed_packet(key, 30).expect("a record");
        let signer = n0_mainline::SigningKey::from_bytes(&key.to_bytes());
        n0_mainline::MutableItem::new(&signer, packet.encoded_packet(), micros as i64, None)
    }

    /// A look on a DHT of this process's own. Seven of its nodes still hand out
    /// the record from before and one has the new one: the look reads them all
    /// and goes by the new one, every time, where the first answer alone would
    /// say that nothing has changed.
    #[tokio::test]
    async fn a_look_reads_all_the_answers_and_says_when_the_dht_gave_none() {
        let key = SecretKey::from_bytes(&[5; 32]);
        let node = key.public();
        let (old, new) = (n0_mainline::Testnet::new(7).await.expect("seven DHT nodes"), n0_mainline::Testnet::new(1).await.expect("one DHT node"));

        // Nothing is there yet: the DHT answered, and has no record.
        assert_eq!(look_at(&client(&old.bootstrap).await, &node).await, Look::Read(None));

        client(&old.bootstrap).await.put_mutable(record_of(&key, 1_000, "198.51.100.4:44442"), None).await.expect("the record from before");
        client(&new.bootstrap).await.put_mutable(record_of(&key, 2_000, "198.51.100.9:44442"), None).await.expect("the new record");
        assert_eq!(look_at(&client(&old.bootstrap).await, &node).await, Look::Read(Some((1_000, vec![at("198.51.100.4:44442")]))));

        // A computer that asks all eight.
        let both: Vec<String> = old.bootstrap.iter().chain(&new.bootstrap).cloned().collect();
        let dht = client(&both).await;
        let mut answers = 0;
        for _ in 0..5 {
            assert_eq!(look_at(&dht, &node).await, Look::Read(Some((2_000, vec![at("198.51.100.9:44442")]))));
            use n0_future::StreamExt;
            answers = answers.max(dht.get_mutable(node.as_bytes(), None, None).await.expect("a client").collect::<Vec<_>>().await.len());
        }
        assert!(answers >= 2, "the record from before was among the answers too: {answers}");

        // No DHT node answers: that is not "no record".
        let mut alone = n0_mainline::DhtBuilder::default();
        alone.no_bootstrap();
        assert_eq!(look_at(&alone.build().expect("a DHT client"), &node).await, Look::Unread);
    }

    #[test]
    fn the_test_speed_counts_only_on_a_dht_of_the_tests_own() {
        assert_eq!(Times::by(None, true), Times::REAL);
        for raw in ["", "0", "1", "fast", "-3"] {
            assert_eq!(Times::by(Some(raw), true), Times::REAL, "{raw:?}");
        }
        assert_eq!(Times::by(Some("60"), false), Times::REAL, "the real DHT");
        let fast = Times::by(Some(" 60 "), true);
        assert_eq!((fast.fresh, fast.lost, fast.look, fast.look_later, fast.again), (15 * S, 15 * S, S / 2, 4 * S, MIN));
        assert_eq!((fast.named_for, fast.kept_for, fast.how_for), (10 * S, 2 * MIN, S / 2));
    }
}
