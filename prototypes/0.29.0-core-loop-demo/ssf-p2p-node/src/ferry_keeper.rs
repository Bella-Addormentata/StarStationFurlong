//! 🚏🤖 The ferry keeper: ferries keep to their timetable with nobody in the
//! game.
//!
//! A ferry with nobody aboard is docked and cast off by the station's gate, in
//! the game of whoever stands there (src/gateKeeper.ts). With nobody there,
//! any computer does it whose node runs and has the rooms, the gate's and the
//! ferry's. A process of its own runs the game's own keeper
//! (`ferry_worker.rs`); this file brings it copies of the rooms, and puts what
//! it writes into the rooms, as if a player's game had.
//!
//! WHICH STATIONS: those with a gate set to AUTO-DOCK FERRIES that a ferry calls
//! at whose room is here too ([`calls_at`]), [`MAX_GATES`] at most.
//!
//! COPIES. The keeper has a few maps of a room ([`Kind::reads`]) and is told of
//! each key that changed. What it writes goes into the room only where the room
//! still holds what the keeper was told of every key it writes, all of it or
//! nothing, and only into the maps that a gate keeper writes ([`Kind::writes`]).
//! A write that did not land is said so, and the keeper goes by what is there.
//!
//! NEVER BY AN OLD COPY. A computer that was off or asleep has the rooms as they
//! were. A keeper that went by that would find a ferry docked long after its
//! departure and begin its timetable anew, while others have kept it all along.
//! So a room counts only once another computer in it has said what this one
//! lacked, or nobody was there to ask for a while ([`ALONE_AFTER`]), with a
//! network to ask on. And the rooms of the gates and of their ferries are kept
//! open here meanwhile: this computer looks for the others in them as if a page
//! were there ([`crate::Room::is_open`], [`crate::call_holders`]).
//!
//! WHO DOES IT. Every such computer has a keeper, and a player who is there has
//! the game's. They write the same; so that they seldom do it at once, this one
//! waits longer than a game's, and longer again for each computer in the room
//! that comes before it ([`Later::of`]).
//!
//! `SSF_FERRY_KEEPER=0` turns it off.

#![cfg(all(feature = "house-fold", feature = "chia-read"))]

use std::collections::{BTreeMap, HashMap};
use std::fmt::Write as _;
use std::io;
use std::net::SocketAddr;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use iroh::{Endpoint, PublicKey};
use serde::Deserialize;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use yrs::{Any, Doc, Map, Out, ReadTxn, Transact, WriteTxn};

use crate::ferry_worker::{self, Ask};
use crate::fold_wire::MAX_FRAME;
use crate::{call_holders, off_runtime, room_list, send_house_update, MemberEntry, Room, SharedHub};

/// From one step of the keepers to the next.
const STEP: Duration = Duration::from_secs(1);
/// How often the rooms are looked through for gates to stand at, and who else
/// has them is called.
const LOOK_EVERY: Duration = Duration::from_secs(10);
/// A keeper stays for so long at a gate that no ferry calls at any more.
const STAYS: Duration = Duration::from_secs(3 * 60);
/// A copy that no other computer has added to counts after so long: this
/// computer is alone in the room.
const ALONE_AFTER: Duration = Duration::from_secs(2 * 60);
/// The time moved on by more than this between two steps: the computer slept,
/// or its clock was put right.
const SLEPT_AFTER: Duration = Duration::from_secs(30);
/// A room is kept open for so long after the last step that says so.
const KEPT_FOR: Duration = Duration::from_secs(30);
/// A keeper whose code failed is started again after this, and so is the
/// worker, after longer each time it fails anew.
const AGAIN_AFTER: Duration = Duration::from_secs(60);
const AGAIN_AT_MOST: Duration = Duration::from_secs(30 * 60);
/// The worker has so long for its answer: to start a keeper and take a step.
const ANSWER_WITHIN: Duration = Duration::from_secs(3 * ferry_worker::BUDGET.as_secs());
const MAX_GATES: usize = 8;
/// Ferries one station keeps (src/departuresDoc.ts `MAX_DEPARTURE_FERRIES`).
const MAX_FERRIES: usize = 16;
/// A room whose maps hold more than this is not kept.
const MAX_COPY_BYTES: usize = 4 << 20;
/// How deep a value in one of them may nest: nothing a page writes comes near.
const MAX_DEPTH: usize = 32;

// ── What a copy holds ────────────────────────────────────────────────────────

/// What the keeper does with a room (`RoomKind` in src/ferryNodeEntry.ts): it
/// stands in the gate's, works on the ferry's, and tells another stop's boards.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Gate,
    Ferry,
    Stop,
}

impl Kind {
    /// The maps of the room that its copy holds: `MAPS` in the bundle.
    fn reads(self) -> &'static [&'static str] {
        match self {
            Kind::Gate => &[
                "atlas", "books", "crates", "departures", "doorLayout", "doorPolicy", "doors", "exterior", "ferryBerths", "floorPlan", "furniture",
                "hauls", "moduleBuild", "moves", "oreDig", "oreRobots", "players", "racks", "robot", "rolls", "roomInfo", "ship", "shipSummaries",
                "stationKeeping", "stationMoves", "stationSummaries", "swaps",
            ],
            Kind::Ferry => &[
                "books", "crates", "doorLayout", "doorPolicy", "doors", "exterior", "floorPlan", "furniture", "hauls", "moduleBuild", "moves",
                "oreDig", "oreRobots", "players", "racks", "robot", "rolls", "roomInfo", "ship", "stationKeeping", "stationMoves", "stationSummaries", "swaps",
            ],
            Kind::Stop => &["departures"],
        }
    }

    /// The ones that take a write of the keeper's: `WRITES` in the bundle.
    fn writes(self) -> &'static [&'static str] {
        match self {
            Kind::Gate => &["books", "crates", "departures", "doors", "ferryBerths", "furniture", "hauls", "moves", "oreRobots", "robot", "rolls"],
            Kind::Ferry => &["books", "crates", "doors", "furniture", "hauls", "moves", "oreRobots", "robot", "rolls", "ship"],
            Kind::Stop => &["departures"],
        }
    }
}

/// `value` as a page's `JSON.stringify` has it, but for the order of an
/// object's members: by their names here, so that equal values read the same.
/// What is no JSON (bytes, or what nests too deep) is null, and a page's code
/// takes neither for what it looks for.
fn json(value: &Any, depth: usize, out: &mut String) {
    match value {
        Any::Bool(yes) => out.push_str(if *yes { "true" } else { "false" }),
        Any::Number(n) if n.fract() == 0.0 && n.abs() < 9e15 => out.push_str(&(*n as i64).to_string()),
        Any::Number(n) if n.is_finite() => out.push_str(&n.to_string()),
        Any::BigInt(n) => out.push_str(&n.to_string()),
        Any::String(s) => out.push_str(&quoted(s)),
        Any::Array(items) if depth < MAX_DEPTH => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                out.push_str(if i > 0 { "," } else { "" });
                json(item, depth + 1, out);
            }
            out.push(']');
        }
        Any::Map(members) if depth < MAX_DEPTH => {
            let mut members: Vec<_> = members.iter().filter(|(_, v)| **v != Any::Undefined).collect();
            members.sort_unstable_by_key(|(name, _)| *name);
            out.push('{');
            for (i, (name, member)) in members.into_iter().enumerate() {
                out.push_str(if i > 0 { "," } else { "" });
                out.push_str(&quoted(name));
                out.push(':');
                json(member, depth + 1, out);
            }
            out.push('}');
        }
        _ => out.push_str("null"),
    }
}

fn quoted(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into())
}

/// What a room holds under a key, as [`json`] has it.
fn json_of(value: &Out) -> String {
    let mut text = String::new();
    json(if let Out::Any(any) = value { any } else { &Any::Null }, 0, &mut text);
    text
}

/// …and what the keeper wrote, as a room holds it.
fn any_of(value: &Value) -> Any {
    match value {
        Value::Null => Any::Null,
        Value::Bool(yes) => Any::Bool(*yes),
        Value::Number(n) => Any::Number(n.as_f64().unwrap_or_default()),
        Value::String(s) => Any::String(s.as_str().into()),
        Value::Array(items) => Any::Array(items.iter().map(any_of).collect()),
        Value::Object(members) => Any::Map(Arc::new(members.iter().map(|(name, v)| (name.clone(), any_of(v))).collect())),
    }
}

/// A copy of a room as its keeper has it.
struct Copy {
    id: String,
    kind: Kind,
    /// What the keeper was told, by map and key: the value's JSON, or `None`
    /// where its copy holds something else since, and it is to be told anew.
    /// Nothing at all before it was told of the room.
    told: Option<HashMap<&'static str, HashMap<String, Option<String>>>>,
}

impl Copy {
    fn new(id: &str, kind: Kind) -> Copy {
        Copy { id: id.to_string(), kind, told: None }
    }

    /// What the keeper has not been told of its room, which `txn` reads, as the
    /// cells of a `feed`; from here on it has. `None`: the room holds more
    /// than a copy may.
    fn news(&mut self, txn: &impl ReadTxn) -> Option<String> {
        let told = self.told.get_or_insert_default();
        let (mut cells, mut bytes) = (String::new(), 0);
        let mut tell = |name: &str, key: &str, value: Option<&str>| {
            let _ = write!(cells, "{}[{},{}", if cells.is_empty() { "" } else { "," }, quoted(name), quoted(key));
            if let Some(value) = value {
                cells.push(',');
                cells.push_str(value);
            }
            cells.push(']');
        };
        for name in self.kind.reads() {
            let told = told.entry(name).or_default();
            let map = txn.get_map(*name);
            for (key, value) in map.iter().flat_map(|map| map.iter(txn)) {
                let value = json_of(&value);
                bytes += key.len() + value.len();
                if bytes > MAX_COPY_BYTES {
                    return None;
                }
                if told.get(key).is_none_or(|was| was.as_deref() != Some(&*value)) {
                    tell(name, key, Some(&value));
                    told.insert(key.to_string(), Some(value));
                }
            }
            told.retain(|key, _| {
                let stays = map.as_ref().is_some_and(|map| map.contains_key(txn, key));
                if !stays {
                    tell(name, key, None);
                }
                stays
            });
        }
        Some(cells)
    }

    /// Put what the keeper wrote into the room, all of `cells` or nothing.
    /// `Some`: it landed, with the update to send where it changed anything.
    fn land(&mut self, doc: &Doc, cells: &[Vec<Value>]) -> Option<Option<Vec<u8>>> {
        let writes = self.kind.writes();
        let cells: Vec<(&'static str, &str, Option<&Value>)> = cells
            .iter()
            .map(|cell| {
                let (name, key) = (cell.first()?.as_str()?, cell.get(1)?.as_str()?);
                Some((*writes.iter().find(|write| **write == name)?, key, cell.get(2)))
            })
            .collect::<Option<_>>()?;
        let told = self.told.as_mut()?;
        let mut txn = doc.transact_mut();
        let holds = |txn: &yrs::TransactionMut, name: &str, key: &str| Some(json_of(&txn.get_map(name)?.get(txn, key)?));
        let mut lands = true;
        for (name, key, _) in &cells {
            let was = told.get(name).and_then(|told| told.get(*key));
            lands &= match (was, holds(&txn, name, key)) {
                (None, None) => true,
                (Some(Some(was)), Some(is)) => *was == is,
                _ => false,
            };
        }
        for (name, key, value) in &cells {
            let is = holds(&txn, name, key);
            let mut wrote = value.map(any_of).map(|any| json_of(&Out::Any(any)));
            if lands && wrote != is {
                let map = txn.get_or_insert_map(*name);
                match value {
                    Some(value) => {
                        map.insert(&mut txn, *key, any_of(value));
                    }
                    None => {
                        // (Nothing is written where something is only deleted, and whoever moves the
                        // same piece just then would have the last word: movesDoc.ts.)
                        if *name == "furniture" {
                            map.insert(&mut txn, *key, Any::Null);
                        }
                        map.remove(&mut txn, key);
                    }
                }
            }
            // The keeper's copy holds what it wrote: where the room does not,
            // it is told again what is there.
            let told = told.entry(name).or_default();
            if lands && wrote.is_none() {
                told.remove(*key);
            } else {
                told.insert(key.to_string(), wrote.take_if(|_| lands));
            }
        }
        let changed = !txn.insert_set().is_empty() || !txn.delete_set().is_empty();
        lands.then(|| changed.then(|| txn.encode_update_v1()))
    }
}

// ── What a keeper is asked and answers ───────────────────────────────────────

/// How much longer than a game's keeper this one waits, in ms, before it docks,
/// casts off and writes a checkpoint (`GateKeeperLater` in src/gateKeeper.ts).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Later {
    dock: u64,
    cast_off: u64,
    write: u64,
}

impl Later {
    /// …with so many computers in the room that come before this one. A ferry
    /// found docked 10 s after its departure starts its timetable anew
    /// (`CAST_OFF_LATE_MS`): the last of them has cast it off by then.
    fn of(before: usize) -> Later {
        let n = before.min(3) as u64;
        Later { dock: 4_000 + 2_000 * n, cast_off: 1_500 + 1_000 * n, write: 3_000 + 2_000 * n }
    }
}

/// What the keeper wants and wrote in a step (`Take` in src/ferryNodeEntry.ts).
#[derive(Deserialize)]
struct Take {
    rooms: Vec<Wanted>,
    writes: Vec<Written>,
    notes: Vec<String>,
}

#[derive(Deserialize)]
struct Wanted {
    r#gen: u64,
    id: String,
    kind: Kind,
}

#[derive(Deserialize)]
struct Written {
    id: u64,
    r#gen: u64,
    cells: Vec<Vec<Value>>,
}

/// The number of the copy of the gate's own room.
const GATE: u64 = 0;

/// A room as this computer has it, for a copy of it.
enum Has {
    Room(Doc),
    /// It is here, but perhaps as it was a while ago.
    NotYet,
    Not,
}

/// …by the copies' numbers.
type Rooms = BTreeMap<u64, Has>;

/// A keeper in the worker, at the gate of the room it stands in.
struct Stand {
    /// The copies it has or asked for, by their numbers.
    copies: BTreeMap<u64, Copy>,
    /// Its writes since the last step: their numbers, and whether they landed.
    settled: Vec<(u64, bool)>,
    /// The worker has it: it has taken a step.
    stands: bool,
}

impl Stand {
    fn new(room: &str) -> Stand {
        Stand { copies: BTreeMap::from([(GATE, Copy::new(room, Kind::Gate))]), settled: Vec::new(), stands: false }
    }

    /// What the keeper is told at `now`, of the `rooms` of its copies. `None`:
    /// the gate's own cannot be kept.
    fn feed(&mut self, now: u128, later: Later, rooms: &Rooms) -> Option<String> {
        let mut told = Vec::new();
        for (n, copy) in &mut self.copies {
            let all = if copy.told.is_none() { r#""all":true,"# } else { "" };
            let cells = match rooms.get(n) {
                Some(Has::Room(doc)) => copy.news(&doc.transact()),
                Some(Has::NotYet) if *n != GATE => continue,
                _ => None,
            };
            match cells {
                Some(cells) if all.is_empty() && cells.is_empty() => {}
                Some(cells) => told.push(format!(r#"{{"gen":{n},{all}"cells":[{cells}]}}"#)),
                None if *n == GATE => return None,
                None => {
                    copy.told = None;
                    told.push(format!(r#"{{"gen":{n},"absent":true}}"#));
                }
            }
        }
        let settled: Vec<String> = self.settled.drain(..).map(|(write, landed)| format!("[{write},{landed}]")).collect();
        let Later { dock, cast_off, write } = later;
        let (rooms, settled) = (told.join(","), settled.join(","));
        Some(format!(
            r#"{{"now":{now},"later":{{"dock":{dock},"castOff":{cast_off},"write":{write}}},"rooms":[{rooms}],"settled":[{settled}]}}"#
        ))
    }

    /// What the keeper answered: its writes go into the `rooms` of its copies,
    /// and from the next step on it has the copies it asks for. The updates to
    /// send, each with its room.
    fn took(&mut self, take: &Take, rooms: &Rooms) -> Vec<(String, Vec<u8>)> {
        self.stands = true;
        let mut updates = Vec::new();
        for Written { id, r#gen, cells } in &take.writes {
            let landed = match (self.copies.get_mut(r#gen), rooms.get(r#gen)) {
                (Some(copy), Some(Has::Room(doc))) => copy.land(doc, cells).map(|update| (copy.id.clone(), update)),
                _ => None,
            };
            self.settled.push((*id, landed.is_some()));
            updates.extend(landed.and_then(|(room, update)| Some((room, update?))));
        }
        self.copies.retain(|n, _| *n == GATE || take.rooms.iter().any(|room| room.r#gen == *n));
        for Wanted { r#gen, id, kind } in &take.rooms {
            self.copies.entry(*r#gen).or_insert_with(|| Copy::new(id, *kind));
        }
        updates
    }
}

// ── The worker ───────────────────────────────────────────────────────────────

/// The ferry worker's process, which goes with this.
struct Worker {
    _process: Child,
    to: ChildStdin,
    from: ChildStdout,
}

impl Worker {
    fn start() -> io::Result<Worker> {
        let mut command = Command::new(std::env::current_exe()?);
        command.arg(ferry_worker::WORKER_ARG);
        // (No window of its own: fold_supervisor.rs `ChildLaunch`.)
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        let mut process = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit()).kill_on_drop(true).spawn()?;
        let gone = || io::Error::other("no pipe to the worker");
        let (to, from) = (process.stdin.take().ok_or_else(gone)?, process.stdout.take().ok_or_else(gone)?);
        Ok(Worker { _process: process, to, from })
    }

    /// The answer to a frame.
    async fn ask(&mut self, frame: &[u8]) -> io::Result<Vec<u8>> {
        let answer = async {
            self.to.write_all(frame).await?;
            self.to.flush().await?;
            let len = self.from.read_u32_le().await? as usize;
            if len == 0 || len > MAX_FRAME {
                return Err(io::Error::other(format!("an answer of {len} bytes")));
            }
            let mut answer = Vec::new();
            (&mut self.from).take(len as u64).read_to_end(&mut answer).await?;
            if answer.len() < len { Err(io::ErrorKind::UnexpectedEof.into()) } else { Ok(answer) }
        };
        tokio::time::timeout(ANSWER_WITHIN, answer).await.unwrap_or_else(|_| Err(io::Error::other("no answer in time")))
    }
}

// ── The keepers of this computer ─────────────────────────────────────────────

/// The ferries on their way between the station whose room `txn` reads and
/// others, by their rooms, where one of its gates docks them by itself
/// (src/doorPolicy.ts `autoFerry`).
fn calls_at(txn: &impl ReadTxn) -> Vec<String> {
    let member = |of: &Any, name: &str| if let Any::Map(of) = of { of.get(name).cloned() } else { None };
    let is_on = |gate: &Any| ["adapter", "autoFerry"].iter().all(|on| member(gate, on) == Some(Any::Bool(true)));
    let gates = txn.get_map("doorPolicy");
    if !gates.iter().flat_map(|gates| gates.iter(txn)).take(1024).any(|(_, gate)| matches!(gate, Out::Any(gate) if is_on(&gate))) {
        return Vec::new();
    }
    let mut ferries: Vec<String> = Vec::new();
    for (key, entry) in txn.get_map("departures").iter().flat_map(|map| map.iter(txn)).take(8192) {
        // `<the ferry's room>:route:<at>:<hash>` (src/departuresDoc.ts), and
        // the time of its START in a route that runs.
        let Some((ferry, _)) = key.rsplit_once(":route:") else { continue };
        let runs = matches!(entry, Out::Any(entry) if member(&entry, "route").is_some_and(|route| member(&route, "startedAt").is_some()));
        if runs && ferries.len() < MAX_FERRIES && !ferries.iter().any(|known| known == ferry) {
            ferries.push(ferry.to_string());
        }
    }
    ferries
}

/// Whether a computer is on a network, by the addresses it has: with none, all
/// it has is itself.
fn on_a_network<'a>(addrs: impl IntoIterator<Item = &'a SocketAddr>) -> bool {
    addrs.into_iter().any(|addr| !crate::not_there::plain(*addr).ip().is_loopback())
}

/// `room` as this computer has it: kept open since `kept`, and awake since
/// `awake` (module doc, NEVER BY AN OLD COPY).
fn has(room: Option<&Room>, kept: Option<&Instant>, awake: Instant) -> Has {
    let Some(room) = room.filter(|room| room.copy() == Some(true)) else { return Has::Not };
    let said = |member: &MemberEntry| member.answered && member.copy() != Some(false) && member.asked.is_some_and(|at| at >= awake);
    if kept.is_some_and(|kept| kept.elapsed() >= ALONE_AFTER) || room.remote_peers.values().any(said) {
        Has::Room(room.doc.clone())
    } else {
        Has::NotYet
    }
}

/// A station whose ferries this computer keeps.
struct Gate {
    /// The ferries' rooms, of those that are here.
    ferries: Vec<String>,
    /// When one was last on its way.
    seen: Instant,
    stand: Option<Stand>,
    /// No keeper stands there before that: one failed.
    not_before: Option<Instant>,
}

struct Keepers {
    /// By the rooms of the gates.
    gates: BTreeMap<String, Gate>,
    /// Since when each room is kept open here for them.
    kept: HashMap<String, Instant>,
    awake: Instant,
    looked: Option<Instant>,
    worker: Option<Worker>,
    /// How often in a row the worker failed, and when it may be started again.
    failed: u32,
    again: Option<Instant>,
}

/// Keep the ferries for as long as the node runs.
pub(crate) async fn run(hub: SharedHub, endpoint: Endpoint) {
    let mut keepers = Keepers::new();
    let mut last = SystemTime::now();
    let mut steps = tokio::time::interval(STEP);
    steps.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        steps.tick().await;
        let now = SystemTime::now();
        // (Put back counts too: a keeper goes by one clock.)
        if now.duration_since(last).map_or(true, |went| went > SLEPT_AFTER) {
            if !keepers.gates.is_empty() {
                println!("🚏 Ferry keeper: this computer slept, or its clock was put right: it asks the others anew");
            }
            keepers = Keepers::new();
        }
        last = now;
        keepers.step(&hub, &endpoint).await;
    }
}

impl Keepers {
    fn new() -> Keepers {
        Keepers { gates: BTreeMap::new(), kept: HashMap::new(), awake: Instant::now(), looked: None, worker: None, failed: 0, again: None }
    }

    async fn step(&mut self, hub: &SharedHub, endpoint: &Endpoint) {
        let now = Instant::now();
        // The time in which the others may answer begins with a network.
        if !on_a_network(endpoint.addr().ip_addrs()) {
            self.kept.clear();
            self.awake = now;
        }
        if self.looked.is_none_or(|at| now.duration_since(at) >= LOOK_EVERY) {
            self.looked = Some(now);
            self.look(hub).await;
            self.keep_open(hub, endpoint).await;
        }
        // By a clock that is known to be wrong nothing leaves on time.
        if room_list::clock_ahead(hub) != 0 || self.again.is_some_and(|at| now < at) {
            return;
        }
        for room in self.gates.keys().cloned().collect::<Vec<_>>() {
            if let Err(e) = self.keep(hub, &room).await {
                // It takes every keeper with it.
                let wait = AGAIN_AFTER.saturating_mul(1 << self.failed.min(8)).min(AGAIN_AT_MOST);
                eprintln!("🚏 Ferry keeper: its worker failed ({e}); it is started again in {} s", wait.as_secs());
                self.failed += 1;
                self.again = Some(Instant::now() + wait);
                self.worker = None;
                self.gates.values_mut().for_each(|gate| gate.stand = None);
                return;
            }
        }
    }

    /// Which stations there are to keep the ferries of.
    async fn look(&mut self, hub: &SharedHub) {
        let here: HashMap<String, Doc> = {
            let rooms = hub.rooms.lock().unwrap();
            rooms.iter().filter(|(_, room)| room.copy() == Some(true)).map(|(id, room)| (id.clone(), room.doc.clone())).collect()
        };
        let keyed: Vec<String> = hub.chia_rooms.lock().unwrap().iter().filter(|(_, cap)| !cap.commons).map(|(id, _)| id.clone()).collect();
        let stations = move || -> Vec<(String, Vec<String>)> {
            let calls = |id: String| {
                let mut ferries = calls_at(&here.get(&id)?.transact());
                ferries.retain(|ferry| *ferry != id && here.contains_key(ferry));
                (!ferries.is_empty()).then_some((id, ferries))
            };
            keyed.into_iter().filter_map(calls).collect()
        };
        let now = Instant::now();
        for (id, ferries) in off_runtime(stations).await.unwrap_or_default() {
            if let Some(gate) = self.gates.get_mut(&id) {
                (gate.ferries, gate.seen) = (ferries, now);
            } else if self.gates.len() < MAX_GATES {
                println!("🚏 Ferry keeper: {} ferry(s) call at room {id}: this computer keeps them on time while nobody is there", ferries.len());
                self.gates.insert(id, Gate { ferries, seen: now, stand: None, not_before: None });
            }
        }
        // (One with a keeper in the worker goes once that has: `keep`.)
        self.gates.retain(|_, gate| gate.stand.is_some() || now.duration_since(gate.seen) < STAYS);
    }

    /// The gates' rooms and their ferries' stay open here until the next look,
    /// and the computers that have them are called.
    async fn keep_open(&mut self, hub: &SharedHub, endpoint: &Endpoint) {
        let rooms: std::collections::BTreeSet<&String> = self.gates.iter().flat_map(|(id, gate)| std::iter::once(id).chain(&gate.ferries)).collect();
        self.kept.retain(|id, _| rooms.contains(id));
        let mut docs = Vec::new();
        {
            let now = Instant::now();
            let mut here = hub.rooms.lock().unwrap();
            for id in rooms {
                let Some(room) = here.get_mut(id) else { continue };
                room.kept_until = Some(now + KEPT_FOR);
                self.kept.entry(id.clone()).or_insert(now);
                docs.push((id.clone(), room.doc.clone()));
            }
        }
        let on_record = move || docs.into_iter().map(|(id, doc)| (id, room_list::on_record(&doc))).collect::<Vec<_>>();
        for (id, nodes) in off_runtime(on_record).await.unwrap_or_default() {
            call_holders(hub, endpoint, &id, nodes);
        }
    }

    /// One step of the keeper at the gate of `room`. An error is the worker's.
    async fn keep(&mut self, hub: &SharedHub, room: &str) -> io::Result<()> {
        let now = Instant::now();
        let Some(gate) = self.gates.get_mut(room) else { return Ok(()) };
        if gate.stand.is_none() && gate.not_before.is_some_and(|at| now < at) {
            return Ok(());
        }
        let mut stand = gate.stand.take().unwrap_or_else(|| Stand::new(room));
        let me = hub.secret_key.public();
        let (docs, before) = {
            let rooms = hub.rooms.lock().unwrap();
            let docs: Rooms = stand.copies.iter().map(|(n, copy)| {
                let room = rooms.get(&copy.id);
                // What a copy is of stays as it is known; and another stop's
                // boards are told whatever is on them.
                let any = copy.told.is_some() || copy.kind == Kind::Stop;
                (*n, match room.filter(|room| any && room.copy() == Some(true)) {
                    Some(room) => Has::Room(room.doc.clone()),
                    None => has(room, self.kept.get(&copy.id), self.awake),
                })
            }).collect();
            let first = |peer: &&PublicKey| peer.as_bytes() < me.as_bytes();
            (docs, rooms.get(room).map_or(0, |room| room.remote_peers.keys().filter(first).count()))
        };
        // (`None`: the keeper stays no longer.)
        let over = now.duration_since(gate.seen) >= STAYS;
        let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |at| at.as_millis());
        let fed = off_runtime(move || {
            let feed = if over { None } else { stand.feed(at, Later::of(before), &docs) };
            (stand, docs, feed)
        });
        let Some((mut stand, docs, feed)) = fed.await else { return Ok(()) };
        let key = hub.chia_rooms.lock().unwrap().get(room).map(|cap| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(cap.room_key));
        let ask = match (&feed, key) {
            (Some(_), Some(key)) => Ask { gate: room.to_string(), key: (!stand.stands).then_some(key), gone: false },
            _ if !stand.stands => return Ok(()),
            _ => Ask { gate: room.to_string(), key: None, gone: true },
        };
        let frame = ferry_worker::frame_of(&ask, feed.as_deref().unwrap_or_default())?;
        if self.worker.is_none() {
            self.worker = Some(Worker::start()?);
        }
        let Some(worker) = self.worker.as_mut() else { return Ok(()) };
        let answer = worker.ask(&frame).await?;
        self.failed = 0;
        if ask.gone {
            return Ok(());
        }
        let take = ferry_worker::read_answer(&answer).map_err(String::from).and_then(|text| serde_json::from_str::<Take>(text).map_err(|e| e.to_string()));
        let take = match take {
            Ok(take) => take,
            Err(why) => {
                eprintln!("🚏 Ferry keeper: room {room}: {}; it starts anew in {} s", one_line(&why), AGAIN_AFTER.as_secs());
                gate.not_before = Some(now + AGAIN_AFTER);
                return Ok(());
            }
        };
        let took = off_runtime(move || {
            let updates = stand.took(&take, &docs);
            (stand, updates, take.notes)
        });
        let Some((stand, updates, notes)) = took.await else { return Ok(()) };
        gate.stand = Some(stand);
        for note in notes {
            println!("🚏 Ferry keeper: room {room}: {}", one_line(&note));
        }
        for (id, update) in updates {
            send_house_update(hub, &id, update, false).await;
        }
        Ok(())
    }
}

/// `text` for the log: a line, and no longer than one.
fn one_line(text: &str) -> String {
    text.chars().map(|c| if c.is_control() { ' ' } else { c }).take(300).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ferry_worker::{listed, serve};
    use yrs::updates::decoder::Decode;

    /// Two stations and the ferry between them, as the game's own code wrote
    /// them down (`world` in src/ferryNodeTestKit.ts).
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct World {
        t0: u128,
        depart_at: u128,
        arrive_at: u128,
        rooms: HashMap<String, String>,
    }

    const DEN: &str = "room-den";
    const PORT: &str = "room-port";
    const FERRY: &str = "room-ferry";
    /// The gate of each station, and the ferry's own door.
    const EAST: &str = "east";
    const HATCH: &str = "d:hatch";

    fn world() -> (World, HashMap<String, Doc>) {
        let world: World = serde_json::from_str(include_str!("../ferry/test-world.json")).unwrap();
        let read = |text: &String| {
            let doc = Doc::new();
            take_in(&doc, &base64::engine::general_purpose::STANDARD.decode(text).unwrap());
            doc
        };
        let docs = world.rooms.iter().map(|(id, text)| (id.clone(), read(text))).collect();
        (world, docs)
    }

    fn take_in(doc: &Doc, update: &[u8]) {
        doc.transact_mut().apply_update(yrs::Update::decode_v1(update).unwrap()).unwrap();
    }

    fn any(json: &str) -> Any {
        any_of(&serde_json::from_str(json).unwrap())
    }

    /// Set a key of one of a doc's maps, or take it out.
    fn put(doc: &Doc, name: &str, key: &str, value: Option<&str>) {
        let mut txn = doc.transact_mut();
        let map = txn.get_or_insert_map(name);
        match value {
            Some(json) => {
                map.insert(&mut txn, key, any(json));
            }
            None => {
                map.remove(&mut txn, key);
            }
        }
    }

    fn at(doc: &Doc, name: &str, key: &str) -> Option<String> {
        let txn = doc.transact();
        Some(json_of(&txn.get_map(name)?.get(&txn, key)?))
    }

    #[test]
    fn a_copy_holds_the_maps_that_the_bundle_reads_and_takes_its_writes_in_those_it_writes() {
        let of = |list: fn(Kind) -> &'static [&'static str]| {
            let named = [("gate", Kind::Gate), ("ferry", Kind::Ferry), ("stop", Kind::Stop)];
            named.map(|(name, kind)| (name.to_string(), list(kind).iter().map(|map| map.to_string()).collect::<Vec<_>>()))
        };
        assert_eq!(HashMap::from(of(Kind::reads)), listed("MAPS"));
        assert_eq!(HashMap::from(of(Kind::writes)), listed("WRITES"));
    }

    #[test]
    fn a_value_reads_as_a_page_writes_it_down_with_its_members_in_order() {
        let members = HashMap::from([("gone".to_string(), Any::Undefined), ("here".to_string(), Any::Null)]);
        for (value, text) in [
            (any(r#"{"b":[1,-2.5,true,null],"a":"Zoë \"x\"\n"}"#), r#"{"a":"Zoë \"x\"\n","b":[1,-2.5,true,null]}"#),
            (Any::Number(1_798_545_600_000.0), "1798545600000"),
            (Any::Number(-0.0), "0"),
            (Any::Number(0.1 + 0.2), "0.30000000000000004"),
            (Any::Number(f64::NAN), "null"),
            (Any::BigInt(7), "7"),
            (Any::Undefined, "null"),
            (Any::Buffer(vec![1, 2].into()), "null"),
            (Any::Map(Arc::new(members)), r#"{"here":null}"#),
        ] {
            assert_eq!(json_of(&Out::Any(value)), text);
        }
        for n in [1e300, 5e-324, 9.1e15, -9e15, 123456789.125] {
            assert_eq!(serde_json::from_str::<f64>(&json_of(&Out::Any(Any::Number(n)))).unwrap(), n);
        }
        // What nests too deep is cut there.
        let deep = (0..2 * MAX_DEPTH).fold(Any::Null, |inner, _| Any::Array(vec![inner].into()));
        assert_eq!(json_of(&Out::Any(deep)), format!("{}null{}", "[".repeat(MAX_DEPTH), "]".repeat(MAX_DEPTH)));
    }

    #[test]
    fn a_copy_is_told_what_changed_and_nothing_else() {
        let doc = Doc::new();
        for (name, key) in [("doors", "east"), ("doors", "west"), ("chat", "x"), ("departures", "f")] {
            put(&doc, name, key, Some("1"));
        }
        let mut copy = Copy::new(DEN, Kind::Gate);
        let mut first: Vec<Value> = serde_json::from_str(&format!("[{}]", copy.news(&doc.transact()).unwrap())).unwrap();
        first.sort_by_key(Value::to_string);
        assert_eq!(Value::from(first).to_string(), r#"[["departures","f",1],["doors","east",1],["doors","west",1]]"#);
        assert_eq!(copy.news(&doc.transact()).unwrap(), "");
        put(&doc, "doors", "east", Some(r#"{"b":1,"a":2}"#));
        put(&doc, "doors", "west", None);
        put(&doc, "chat", "x", Some("2"));
        assert_eq!(copy.news(&doc.transact()).unwrap(), r#"["doors","east",{"a":2,"b":1}],["doors","west"]"#);
        assert_eq!(copy.news(&doc.transact()).unwrap(), "");
        // A room with more in it than a copy may hold has none.
        put(&doc, "doors", "big", Some(&quoted(&"x".repeat(MAX_COPY_BYTES))));
        assert_eq!(copy.news(&doc.transact()), None);
    }

    #[test]
    fn a_write_lands_whole_where_the_room_is_as_the_keeper_was_told_or_not_at_all() {
        let cells = |json: &str| -> Vec<Vec<Value>> { serde_json::from_str(json).unwrap() };
        let (doc, elsewhere) = (Doc::new(), Doc::new());
        put(&doc, "doors", "east", Some(r#"{"n":1}"#));
        put(&doc, "ship", "route", Some("1"));
        take_in(&elsewhere, &doc.transact().encode_diff_v1(&yrs::StateVector::default()));
        let mut copy = Copy::new(FERRY, Kind::Ferry);
        assert_eq!(copy.land(&doc, &cells(r#"[["doors","east",2]]"#)), None, "nothing was told yet");
        copy.news(&doc.transact()).unwrap();

        // One key set anew, one new and one gone, for the others too.
        let update = copy.land(&doc, &cells(r#"[["doors","east",{"n":2}],["ship","ckpt",3],["ship","route"]]"#)).unwrap().unwrap();
        take_in(&elsewhere, &update);
        for doc in [&doc, &elsewhere] {
            assert_eq!(at(doc, "doors", "east").as_deref(), Some(r#"{"n":2}"#));
            assert_eq!(at(doc, "ship", "ckpt").as_deref(), Some("3"));
            assert_eq!(at(doc, "ship", "route"), None);
        }
        assert_eq!(copy.news(&doc.transact()).unwrap(), "", "the keeper has what it wrote");
        assert_eq!(copy.land(&doc, &cells(r#"[["ship","ckpt",3],["ship","never"]]"#)), Some(None), "it is there already");

        // Somebody was faster at one of two keys: neither is written, and the
        // keeper is told what is there of both.
        put(&doc, "doors", "east", Some(r#"{"n":9}"#));
        assert_eq!(copy.land(&doc, &cells(r#"[["ship","ckpt",4],["doors","east",{"n":3}]]"#)), None);
        assert_eq!(copy.news(&doc.transact()).unwrap(), r#"["doors","east",{"n":9}],["ship","ckpt",3]"#);
        // …and one that it takes out, or has yet to see, likewise.
        put(&doc, "doors", "west", Some("1"));
        assert_eq!(copy.land(&doc, &cells(r#"[["doors","west",2]]"#)), None);
        put(&doc, "ship", "ckpt", None);
        assert_eq!(copy.land(&doc, &cells(r#"[["ship","ckpt"]]"#)), None);
        assert_eq!(copy.news(&doc.transact()).unwrap(), r#"["doors","west",1],["ship","ckpt"]"#);

        // Only into the maps that a gate keeper writes, and only what is a cell.
        for json in [r#"[["doorPolicy","east",1]]"#, r#"[["doors","east",1],["roomInfo","owner","me"]]"#, r#"[["doors"]]"#, r#"[[1,2,3]]"#] {
            assert_eq!(copy.land(&doc, &cells(json)), None, "{json}");
        }
        assert_eq!(at(&doc, "doors", "east").as_deref(), Some(r#"{"n":9}"#));
    }

    #[test]
    fn a_crate_that_a_robot_takes_away_is_gone_or_moved_and_never_both() {
        // Somebody moves the crate at the same moment, on another computer: the one of the two
        // whose client id is higher has the last word, as everywhere in a room, with every copy alike.
        for (node, page, stays) in [(9, 5, false), (5, 9, true)] {
            let (doc, elsewhere) = (Doc::with_client_id(node), Doc::with_client_id(page));
            let first = Doc::with_client_id(1);
            put(&first, "furniture", "crate", Some("1"));
            for doc in [&doc, &elsewhere] {
                take_in(doc, &first.transact().encode_diff_v1(&yrs::StateVector::default()));
            }
            let mut copy = Copy::new(FERRY, Kind::Ferry);
            copy.news(&doc.transact()).unwrap();
            let gone = copy.land(&doc, &[vec!["furniture".into(), "crate".into()]]).unwrap().unwrap();
            put(&elsewhere, "furniture", "crate", Some("2"));
            let moved = elsewhere.transact().encode_diff_v1(&yrs::StateVector::default());
            take_in(&doc, &moved);
            take_in(&elsewhere, &gone);
            for doc in [&doc, &elsewhere] {
                assert_eq!(at(doc, "furniture", "crate").as_deref(), stays.then_some("2"), "node {node}, page {page}");
            }
        }
    }

    /// The whole way: the rooms' docs, a keeper for each station in a worker
    /// that is asked in frames, and its writes in the docs again.
    struct Program {
        docs: HashMap<String, Doc>,
        stands: BTreeMap<String, Stand>,
        ask: std::sync::mpsc::Sender<Vec<u8>>,
        answers: std::sync::mpsc::Receiver<Vec<u8>>,
        notes: Vec<String>,
    }

    /// The two ends of a pipe that is a channel.
    struct Pipe<T>(T, Vec<u8>);
    impl io::Read for Pipe<std::sync::mpsc::Receiver<Vec<u8>>> {
        fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
            if self.1.is_empty() {
                self.1 = self.0.recv().unwrap_or_default();
            }
            let n = self.1.len().min(into.len());
            into[..n].copy_from_slice(&self.1.drain(..n).collect::<Vec<_>>());
            Ok(n)
        }
    }
    impl io::Write for Pipe<std::sync::mpsc::Sender<Vec<u8>>> {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.1.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            self.0.send(std::mem::take(&mut self.1)).map_err(io::Error::other)
        }
    }

    impl Program {
        fn new(docs: HashMap<String, Doc>) -> Program {
            let (ask, asked) = std::sync::mpsc::channel();
            let (answer, answers) = std::sync::mpsc::channel();
            std::thread::spawn(move || serve(&mut Pipe(asked, Vec::new()), &mut Pipe(answer, Vec::new())));
            let stands = [DEN, PORT].map(|room| (room.to_string(), Stand::new(room))).into();
            Program { docs, stands, ask, answers, notes: Vec::new() }
        }

        fn step(&mut self, now: u128, later: Later) {
            for (room, stand) in &mut self.stands {
                let rooms: Rooms =
                    stand.copies.iter().map(|(n, copy)| (*n, self.docs.get(&copy.id).map_or(Has::Not, |doc| Has::Room(doc.clone())))).collect();
                let feed = stand.feed(now, later, &rooms).unwrap();
                let ask = Ask { gate: room.clone(), key: (!stand.stands).then(|| "a2V5".into()), gone: false };
                self.ask.send(ferry_worker::frame_of(&ask, &feed).unwrap()).unwrap();
                let answer = self.answers.recv().unwrap();
                let take: Take = serde_json::from_str(ferry_worker::read_answer(&answer[4..]).unwrap()).unwrap();
                stand.took(&take, &rooms);
                self.notes.extend(take.notes);
            }
        }

        /// Whom a door is docked to, by the address in its record.
        fn docked(&self, room: &str, door: &str) -> bool {
            at(&self.docs[room], "doors", door).is_some_and(|door| door.contains(r#""paired":true"#))
        }
    }

    #[test]
    fn a_ferry_leaves_and_is_docked_on_time_with_nobody_in_the_game() {
        let (world, docs) = world();
        let mut program = Program::new(docs);
        let later = Later::of(0);
        let mut fly = |program: &mut Program, from: u128, until: &dyn Fn(&Program) -> bool| {
            let started = Instant::now();
            for s in 0..60 {
                program.step(from + s * 1000, later);
                if until(program) {
                    println!("{s} s, {:?} a step", started.elapsed() / (s as u32 + 1));
                    return s as f64 + (from % 1000) as f64 / 1000.0;
                }
            }
            panic!("not within a minute: {:?}", program.notes);
        };
        program.step(world.t0, later);
        assert!(program.docked(FERRY, HATCH) && program.docked(DEN, EAST) && !program.docked(PORT, EAST));
        let took = fly(&mut program, world.depart_at - 5_000, &|p| !p.docked(FERRY, HATCH) && !p.docked(DEN, EAST));
        assert!((9.0..12.0).contains(&took), "it left {took} s after five seconds before its departure");
        let took = fly(&mut program, world.arrive_at, &|p| p.docked(FERRY, HATCH) && p.docked(PORT, EAST));
        assert!((12.0..17.0).contains(&took), "it was docked {took} s after its arrival");
        assert!(program.notes.iter().any(|note| note.starts_with("Cast off THE SHUTTLE")), "{:?}", program.notes);
        // (Its keeper says so once the ferry's room has taken it.)
        fly(&mut program, world.arrive_at + 20_000, &|p| p.notes.iter().any(|note| note.starts_with("Docked THE SHUTTLE")));
    }

    #[test]
    fn a_keeper_whose_code_fails_is_gone_and_the_next_stands_there_as_new() {
        let (world, docs) = world();
        let mut program = Program::new(docs);
        program.step(world.t0, Later::of(0));
        let ask = |program: &Program, ask: &Ask, feed: &str| {
            program.ask.send(ferry_worker::frame_of(ask, feed).unwrap()).unwrap();
            let answer = program.answers.recv().unwrap();
            ferry_worker::read_answer(&answer[4..]).map(str::to_string).map_err(str::to_string)
        };
        let den = |key: Option<&str>, gone| Ask { gate: DEN.into(), key: key.map(str::to_string), gone };
        let why = ask(&program, &den(None, false), "no feed").unwrap_err();
        assert!(why.contains("JSON") || why.contains("token"), "{why}");
        assert_eq!(ask(&program, &den(None, false), "{}").unwrap_err(), "no keeper stands there");
        program.stands.insert(DEN.into(), Stand::new(DEN));
        program.step(world.t0 + 1000, Later::of(0));
        assert_eq!(ask(&program, &den(None, true), "").unwrap(), "");
        assert_eq!(ask(&program, &den(None, false), "{}").unwrap_err(), "no keeper stands there");
    }

    #[test]
    fn the_last_of_the_computers_has_a_ferry_cast_off_before_it_counts_as_late() {
        assert_eq!(Later::of(0), Later { dock: 4_000, cast_off: 1_500, write: 3_000 });
        assert!(Later::of(1).dock > Later::of(0).dock && Later::of(1).cast_off > Later::of(0).cast_off && Later::of(1).write > Later::of(0).write);
        assert_eq!(Later::of(100), Later::of(3));
        // GATE_CAST_OFF_DEFER_MS and CAST_OFF_LATE_MS in the game, and a step.
        assert!(3_000 + Later::of(100).cast_off + 1_000 < 10_000);
    }

    #[test]
    fn a_station_counts_where_a_gate_docks_ferries_by_itself_and_one_is_on_its_way() {
        let (_, docs) = world();
        assert_eq!(calls_at(&docs[DEN].transact()), [FERRY]);
        assert_eq!(calls_at(&docs[FERRY].transact()), [""; 0]);
        for gate in [r#"{"adapter":true}"#, r#"{"adapter":true,"autoFerry":false}"#, r#"{"autoFerry":true}"#, "1"] {
            put(&docs[DEN], "doorPolicy", EAST, Some(gate));
            assert_eq!(calls_at(&docs[DEN].transact()), [""; 0], "{gate}");
        }
        let port = &docs[PORT];
        let route = |room: &str| format!("{room}:route:1:abc");
        put(port, "departures", &route("other"), Some(r#"{"route":{"startedAt":1}}"#));
        put(port, "departures", &route("stopped"), Some(r#"{"route":{"stops":[]}}"#));
        put(port, "departures", "junk", Some(r#"{"route":{"startedAt":1}}"#));
        put(port, "departures", "junk:route:1:abc:ckpt", None);
        let mut calls = calls_at(&port.transact());
        calls.sort();
        assert_eq!(calls, ["other", FERRY]);
        for n in 0..40 {
            put(port, "departures", &route(&format!("f{n}")), Some(r#"{"route":{"startedAt":1}}"#));
        }
        assert_eq!(calls_at(&port.transact()).len(), MAX_FERRIES);
    }

    #[test]
    fn a_room_counts_only_once_it_is_known_to_be_as_it_is_now() {
        let is = |room: &Room, kept: Option<Instant>| match has(Some(room), kept.as_ref(), Instant::now()) {
            Has::Room(_) => "here",
            Has::NotYet => "not yet",
            Has::Not => "not here",
        };
        let long_ago = Instant::now().checked_sub(ALONE_AFTER);
        let mut room = Room::new();
        assert_eq!(is(&room, long_ago), "not here");
        room.served = true;
        assert_eq!(is(&room, long_ago), "not here", "nothing of the room has come here");
        room.is_here = true;
        assert_eq!(is(&room, None), "not yet");
        assert_eq!(is(&room, Some(Instant::now())), "not yet", "others may have it as it is now");
        assert_eq!(is(&room, long_ago), "here", "nobody is there to ask");
        assert!(matches!(has(None, long_ago.as_ref(), Instant::now()), Has::Not));
        // Nobody can be asked with no network.
        for (addrs, on) in [("", false), ("127.0.0.1:44442 [::1]:44442", false), ("127.0.0.1:44442 192.168.1.5:44442", true)] {
            let addrs: Vec<SocketAddr> = addrs.split_whitespace().map(|addr| addr.parse().unwrap()).collect();
            assert_eq!(on_a_network(&addrs), on, "{addrs:?}");
        }
    }
}
