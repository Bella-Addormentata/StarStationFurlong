//! 🎯 A dial that lands is told to every page of the room, through the real
//! binary: two `ssf-p2p-node` processes on this computer, the holder and the
//! newcomer, each in a directory of its own, and stand-in pages, each a
//! WebTransport client that reads and asks as the game's page does: one on
//! the holder, two on the newcomer from the start, and a third that comes late.
//!
//! What it guards: the game's page asks the room for its state (a sync
//! frame, SyncStep1) when its node tells it a dial landed (`connected`), and
//! it hears that only on a stream the NODE opens toward it: on the stream the
//! page opened itself, the one its envelope went out on, it reads sync frames
//! and nothing else. A node that wrote `connected` on the page's own stream
//! alone was never heard, so a dial that landed after the page had stopped
//! asking by itself (it asks every 2 s for its first 30 s in a room)
//! connected the two nodes and never linked the room: until a frame names the
//! room to the dialed node it says nothing on the connection, the page's
//! question was the first frame, and the dialing node drops a connection as
//! silent after three missed heartbeats. A dial opened by a DHT knock between
//! two home routers landed after 46 s and was dropped as silent 16 s later
//! (2026-11-14).
//!
//! The newcomer's first page asks once, which starts the dial, and then
//! only when it hears `connected` on a stream its node opened, which is the
//! game's page after its first 30 s. Its second page is in the same room and
//! started no dial, as a background session of the game is whose room
//! another session's envelope dialed for: a `connected` that went to the
//! page that began the dial alone would leave it waiting. The test passes
//! when:
//!
//! 1. both of the newcomer's pages hear `connected` for the holder, each on
//!    a stream its node opened;
//! 2. the first page's next question reaches the holder's page, and the
//!    holder's node answers it from the room it keeps, to both of the
//!    newcomer's pages, so the link carries the room both ways;
//! 3. neither node has dropped the other as silent once the time a silent
//!    connection is given has passed;
//! 4. a page that comes to the room once the link is up, and names the
//!    holder as the first page did, is told `connected` too: once, on the
//!    stream its question went out on. Its node has the link and begins no
//!    dial, so no dial reports to it, and a page that hears nothing cannot
//!    tell a link that is up from a dial that never began (the game's title
//!    counts the computers it asked for as still being dialed; the game's
//!    page hands the dial statuses on its own stream to the same reader as
//!    the others since that title). Once, because the page asks again when
//!    it hears the word, and its question names the holder again.
//!
//! A second test holds the other end of a dial: one that gives up. A
//! computer is dialed once for all the pages of a room, so a page that comes
//! to the room while another page's dial is running begins none of its own,
//! and no dial reports on its stream. A `failed` that went to the page that
//! began the dial alone left the other showing the computer as being dialed
//! for good (the game's first-run title, "Dialing 1 computer…"). There, one
//! node and two pages: the first names a computer that is not there, the
//! second names it while that dial runs, and both hear `failed`, each on a
//! stream the node opened. A third page names a computer at an address where
//! another one is, whose answers end each of that dial's attempts at once: they
//! say nothing of the computer that is meant, so the dial goes on
//! (src/meant_for.rs). At the end the first page names its computer again, and
//! the node dials it again at once, but has one line in its log for all eight
//! attempts, in place of one for each.
//!
//! A third test holds what a page is told of its own ticks: the lane id its
//! node puts before each of them for the room's other pages. A page cannot
//! work it out (it hashes the node's id with the page's address as the node
//! sees it), and the game's page writes it into its players entry so the
//! room's other pages can dress its fox in its player's outfit. There, one
//! node and two pages: each is told its lane, once, on the stream its sync
//! went out on, and a tick from one reaches the other behind that lane.
//!
//! A fourth test holds that no computer has to be a room's host
//! (src/room_list.rs): a first visitor's computer keeps a room whose key a
//! newcomer has, the newcomer names nobody, and its node finds the way in
//! through the room's list on a DHT of this computer's own. Then the first
//! visitor's node stops, and the next newcomer gets in through the one who
//! was the newcomer before.
//!
//! A fifth test holds that a newcomer does not stop at an outdated copy. A
//! pass can name a computer whose player was last in the room over a month
//! ago: the newcomer is let in, but their page does not take that copy for the
//! room. There, such a computer alone is online at first, and when one comes
//! that was in the room lately, the newcomer is linked with it too.
//!
//! A sixth test holds that a dialing node names the room itself, before a
//! page of it says a word. A room can have more links than a node has
//! neighbors, and over one that is none no frame of a page ever goes: the
//! dialed node did not learn what the connection was for, and the link was
//! dropped as silent and dialed again, over and over (2026-12-23).
//!
//! A seventh test holds that a node hands on to everybody who can hear a room
//! from it alone, however many they are: many a router lets nobody in, and all
//! that the players behind one can reach may be one computer.
//!
//! An eighth and a ninth test hold that a newcomer's page is told of a
//! computer on the room's list also where that one dialed the newcomer first:
//! no dial of its own node reports it, and the page asks it for the room. In
//! the ninth the newcomer's node has the room from before.
//!
//! A tenth test holds that a computer looks at the room's list also when
//! its player has the switch "List my computer" off, and is linked and has
//! the room. There, two friends who are not on the list have a third player
//! find them, who cannot see them there: one of them dials that one.
//!
//! Five more tests hold what the computers of a room tell each other of it, so
//! that somebody who comes in costs the others little. What is said goes to
//! those it is news to, and to nobody else. A node asks the others by itself
//! for what it lacks, and gives the room to an older version, which would not
//! ask. One that is asked before it has the room hands it on when it comes. A
//! question goes on from a computer whose answer the page that asks does not
//! take for the room. And two computers that have each dialed a third one get
//! to know each other from that one. In all but the last of the five the test
//! plays the other computers itself.
//!
//! One more holds whom a node answers: nobody whose dial names another
//! computer, and everybody else at once, also while a dial hangs whose caller
//! went away in the middle.
//!
//! And one holds where a dial sends nothing (src/not_there.rs): to its own
//! computer, which a room's record can name with 127.0.0.1, and to an address
//! that a link with another computer stands on. There, the test plays a
//! computer that is linked with the node and counts what else gets to its
//! socket. A page names two computers that are not there, one at the node's own
//! address and one at the linked computer's: each attempt lasts as long as one
//! that nobody answers, and nothing gets to the linked computer. A third, real
//! one is named at that address and its own, and is linked at once. When the
//! link is gone, the address is nobody's, and the dial goes there within
//! seconds.
//!
//! And one holds whom a node calls again (src/calls.rs). A page names two
//! computers with every frame, one that is off for now and one that never
//! comes, on a DHT of this computer's own, and the node's times run sixty
//! times as fast. Each is called once. When nobody answered, no call begins
//! again, however often the page names them: the node looks at their address
//! records instead. None begins either for a private room whose page names the
//! one that is off, and the knock on it is asked for there without a call. A
//! computer of the room that says one of them is in the
//! room is still heard, and that one is dialed. Then the one that was off
//! starts and puts its record on the DHT: the node's next look sees it, and
//! the two are linked.
//!
//! And one holds when a node dials a computer that is on and does not answer
//! (src/calls.rs `minute_of`): at one moment of every hour, which the two work
//! out from their node ids and the clock, each for itself, so that their dials
//! meet. There, the hour is a minute, and the test plays two computers that
//! refuse every dial: one with its address record on the DHT, as a computer
//! has that is on, and one with none. A page names both until nobody has
//! answered, and says nothing after. At the moment that the test reckons for
//! the node and the one with a record, the node dials it, and not before: a
//! try of three attempts, and no whole call. The other one's moment passes
//! with no dial.
//!
//! And one holds whom a node calls by itself, with no word from a page: whoever
//! answered the last time, in every room whose page wants them. A page sends
//! nothing while its room stands still, and is not told that a link is lost.
//! There, the test plays two computers that say nothing on the links they take, so
//! that the node drops these as silent. One takes every dial, and is dialed again
//! for two rooms whose pages named it, the one that the player came into last
//! first, and not for a third, whose page named nobody with its last word. After
//! three such links in a row in a room the node rests before it dials again. The
//! other refuses what comes after its first link:
//! it is called once more, its room's page is told that nobody answered, and that
//! the two were linked before, and it is not called after that.
//!
//! And one holds that a page hears of a link which the computer it named has made
//! by its own dial, while the node's dial to it ran: two that the test plays
//! refuse the node's attempts and dial it, one during the third attempt and one
//! during the last.
//!
//! And one holds that a node comes to read the beacons on the Chia chain for
//! whoever waits in the welcome room and is led nowhere by its list, and for no
//! other room: for a newcomer, whose pass names that room and no computer, and
//! for a player who comes back, whose copy of the room names computers that are
//! not called for long. Until then a node came to it only at the end of a dial
//! that no list had begun.
//!
//! The last test holds that a dial which the room's list began asks the chain
//! too, once nobody answered it, where the player waits for that room, or for
//! another whose invite names the same computer. A computer is dialed once at a
//! time, so a page that asks for the one its invite names while such a dial runs
//! begins none of its own, and a dial that ended without the chain left it with
//! no knock. There, a friend's computer is on the list and has gone off, and
//! four others were invited to its room. On two of them the player waits for it,
//! by an invite that carries the card of the friend's computer and by a pass that
//! names it without one, on the third for another room of the friend's, and on
//! the fourth for none. A fifth waits for a room that the friend waits for as
//! well: that room's list names their computer, which does not have the room, so
//! the chain is not asked for it.
//!
//! Nothing outside this computer is spoken to: no Chia (`SSF_NO_CHIA_LANE=1`;
//! the one node that has it on knows one full node, a socket of the test's that
//! says nothing), no Mainline DHT (where one node looks for another by its id,
//! as in the tests of the list, they join one made of eight nodes in the test
//! itself), no mDNS, no public-address echo and no relay, and the dial's one
//! address is loopback. Where the nodes have such a DHT they also ask the local
//! network's router for a port (UPnP, src/port_map.rs), as they do for a
//! player, and elsewhere `SSF_EXTERNAL_ADDRS=off` keeps them from it. The
//! test's own `SSF_*` variables are not passed on to the nodes.
//!
//! The two nodes take the HTTP API's two ports (127.0.0.1:8080 and 8081), as
//! tests/strict_lane.rs's node takes the first of them: cargo runs one test
//! file at a time, and this file's tests run one after the other
//! (`ONE_AT_A_TIME`). The third, the sixth, the seventh and the one on whom a
//! node answers take a few seconds,
//! the eighth to the tenth a quarter of a minute each, in the second look a
//! node takes at what it wrote into the list, the five about what a room's
//! computers tell each other twelve seconds at most, the one on where a dial
//! sends nothing forty, most of it one attempt's length, the one on whom a
//! node calls again a good minute, half of it the waits between the eight
//! attempts of one call, the one on the moment of two computers a minute and a
//! half at most, in such waits and then in the wait for the moment, the one on
//! whom it calls by itself a minute and a half,
//! in the same waits and the time that three silent links in a row are given, the
//! one on a link that the other computer made half a minute, in such waits,
//! and the others about half a minute: the first most of it in the wait of (3), the second, which takes
//! twice that, in the waits between the eight attempts of two dials, the fourth
//! in such second looks, the fifth in the wait for the next look at the list,
//! and the last, two minutes and a quarter, in the time a page waits before its
//! computer is listed for it, a second look, and three rounds of a dial's waits.
//! The one on the beacons takes as long as such a wait and a second look do.
//! So they run once per CI run, in the default feature set, which the cfg below
//! names: what they guard is the same code in every feature set.
#![cfg(not(any(feature = "chia-publish", feature = "torrent", feature = "house-fold")))]
// A node without this has no list (src/room_list.rs), and the tests of it are
// left out.
#![cfg_attr(not(feature = "chia-read"), allow(dead_code))]

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::prelude::*;
use serde_json::{json, Value};
use tokio::sync::mpsc;
use yrs::sync::{Message, SyncMessage};
use yrs::updates::decoder::Decode;
use yrs::updates::encoder::Encode;

const BIN: &str = env!("CARGO_BIN_EXE_ssf-p2p-node");

/// The line that names the node's HTTP port (src/main.rs).
const HTTP_LINE: &str = "Local HTTP API server listening on http://127.0.0.1:";

/// The origin of the page's requests: a loopback page (vite's).
const PAGE: &str = "http://localhost:5173";

/// The dialing node's line for a dial that landed, the dialed node's line for
/// a connection that came in, and the line for a connection dropped as silent
/// (src/main.rs).
const SECURED: &str = "Iroh connection secured to peer node";
const INBOUND: &str = "Inbound P2P Swarm handshake from peer";
const PRUNE: &str = "PRUNE peer";

/// The node's line once other computers can dial it.
const LISTENING: &str = "Unified Iroh Swarm listener online";

/// The room both pages are in. No key and no pass: the nodes know nothing
/// of it but its name, as on a first visit before the door documents synced.
const ROOM: &str = "home-dial-landed-test";
/// Another room, for a page that stands elsewhere ([`Page::open_in`]).
const ELSEWHERE: &str = "home-dial-landed-elsewhere";
/// And a third one.
const NEXT_DOOR: &str = "home-dial-landed-next-door";
/// A room that nobody online has, and that two players wait for.
#[cfg(feature = "chia-read")]
const BOTH_WAIT: &str = "home-dial-landed-both-wait";
/// One more, which is the welcome room by its key.
#[cfg(feature = "chia-read")]
const WELCOME: &str = "home-dial-landed-welcome";

/// How long a node may take to start its HTTP API.
const START_BOUND: Duration = Duration::from_secs(60);

/// How long a loopback dial may take to land and be told. The first attempt
/// lands in well under a second; the bound leaves room for a slow runner.
const DIAL_BOUND: Duration = Duration::from_secs(30);

/// Once the newcomer's page has heard `connected` on its own stream, how much
/// longer the same word may take on a stream its node opened. A node that
/// tells every page does so before it writes on the page's own stream.
const AFTER_OWN_STREAM: Duration = Duration::from_secs(5);

/// How long a question or its answer may take across a link that is up.
const LINK_BOUND: Duration = Duration::from_secs(15);

/// How long a silent connection is given, counted from the moment it landed:
/// three heartbeats of 5 s missed (`HEARTBEAT_MISS`, `HEARTBEAT_INTERVAL_SECS`
/// in src/main.rs), then up to one more 5 s tick for the check to come round,
/// and a margin.
const SILENT_BOUND: Duration = Duration::from_secs(3 * 5 + 5 + 3);

/// How long the late page is listened to at the end for a second `connected`
/// on its own stream. Its second question went out before the silent wait
/// began, so whatever answered it is long written; the bound is for a runner
/// slow enough to have had no wait left.
const SECOND_WORD: Duration = Duration::from_secs(2);

/// How long a dial with no route may take to give up and be told: eight
/// attempts (`MAX_DIAL_ATTEMPTS` in src/main.rs) and the waits between them,
/// 0.5 s doubling to 8 s, which is 31.5 s when every attempt ends at once;
/// the rest is room for a slow runner.
const GIVE_UP_BOUND: Duration = Duration::from_secs(75);

/// How long a node may take to have its entry on the room's list: a page's
/// word is acted on at once, and the write is looked at again after 10 s
/// (`RECHECK` in src/shared_note.rs), before the node says how it went.
const LIST_BOUND: Duration = Duration::from_secs(45);

/// How long a page waits for its room before its computer is listed as waiting
/// for it (`WAITING_AFTER` in src/room_list.rs).
#[cfg(feature = "chia-read")]
const WAITING_AFTER: Duration = Duration::from_secs(20);

/// How long a newcomer that names nobody may take to be linked: its node reads
/// the list at once and then every 30 s (`LOOK_SOON` in src/room_list.rs), so
/// the bound has room for a first look that came too early.
const WAY_IN_BOUND: Duration = Duration::from_secs(60);

/// How often a wait looks again.
const POLL: Duration = Duration::from_millis(100);

/// One test of this file at a time: each starts nodes on the HTTP API's
/// first ports and measures waits.
static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// A directory of the test's own under the system's temporary directory:
/// `node/`, the node's working directory, and `node.log` beside it. Removed,
/// with what is in it, once dropped.
struct Scratch(PathBuf);

impl Scratch {
    fn new(tag: &str) -> Self {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let root = std::env::temp_dir().join(format!("ssf-dial-landed-{tag}-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(root.join("node")).expect("the scratch directory");
        Self(root)
    }

    fn cwd(&self) -> PathBuf {
        self.0.join("node")
    }

    fn log(&self) -> PathBuf {
        self.0.join("node.log")
    }

    /// The log, as text.
    fn text(&self) -> String {
        String::from_utf8_lossy(&std::fs::read(self.log()).unwrap_or_default()).into_owned()
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The log's last lines, for a failure.
fn tail(log: &Path) -> String {
    let text = String::from_utf8_lossy(&std::fs::read(log).unwrap_or_default()).into_owned();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(40)..].join("\n")
}

/// Two UDP ports free on every IPv4 address of this computer at this
/// moment, which is how a node binds them: one for its game socket and one
/// for its page socket. No number is given twice, and the system gives none of
/// them to a socket that takes any free port (Linux has those from 32768 up,
/// Windows and macOS from 49152 up). One that it did give could be another
/// socket's by the time the node binds it, and the node ends then: "Address
/// already in use".
fn free_udp_ports() -> (u16, u16) {
    const PORTS: std::ops::Range<u16> = 20_000..32_000;
    static GIVEN: AtomicUsize = AtomicUsize::new(0);
    // Another run of the tests beside this one begins elsewhere.
    let first = std::process::id() as usize;
    let next = || {
        let nth = first.wrapping_add(GIVEN.fetch_add(1, Ordering::Relaxed));
        PORTS.start + (nth % PORTS.len()) as u16
    };
    let mut free = std::iter::repeat_with(next).take(PORTS.len()).filter(|port| UdpSocket::bind((Ipv4Addr::UNSPECIFIED, *port)).is_ok());
    (free.next().expect("a free port"), free.next().expect("a second free port"))
}

/// A node as a child process, its stdout and stderr in the scratch log.
/// Killed and waited for once dropped, so a failing assertion never leaves
/// one running.
struct Node {
    child: Option<Child>,
    who: &'static str,
    iroh_port: u16,
}

impl Node {
    /// Start a node in `scratch`'s directory on two free ports. The test's
    /// own `SSF_*` variables are removed first; the rest of its environment
    /// (PATH, HOME, TMPDIR and the like) is passed on.
    fn start(scratch: &Scratch, who: &'static str) -> Self {
        Self::start_on(scratch, who, None)
    }

    /// [`Node::start`], on the DHT whose way in is `dht` when one is given:
    /// the node then publishes its loopback address there under its id.
    fn start_on(scratch: &Scratch, who: &'static str, dht: Option<&str>) -> Self {
        Self::start_with(scratch, who, dht, &[])
    }

    /// [`Node::start_on`], with the variables `more` set for the node too.
    fn start_with(scratch: &Scratch, who: &'static str, dht: Option<&str>, more: &[(&str, &str)]) -> Self {
        let (iroh_port, wt_port) = free_udp_ports();
        let log = File::create(scratch.log()).expect("the node's log");
        let mut command = Command::new(BIN);
        command
            .current_dir(scratch.cwd())
            .stdin(Stdio::null())
            .stdout(log.try_clone().expect("the log for stdout"))
            .stderr(log);
        for (key, _) in std::env::vars_os() {
            if key.to_string_lossy().to_ascii_uppercase().starts_with("SSF_") {
                command.env_remove(&key);
            }
        }
        command
            .env("SSF_NO_CHIA_LANE", "1")
            .env("SSF_NO_MDNS", "1")
            .env("SSF_IROH_PORT", iroh_port.to_string())
            .env("SSF_WT_PORT", wt_port.to_string());
        match dht {
            None => command.env("SSF_NO_DHT", "1").env("SSF_EXTERNAL_ADDRS", "off"),
            Some(way_in) => command.env("SSF_DHT_BOOTSTRAP", way_in).env("SSF_EXTERNAL_ADDRS", format!("127.0.0.1:{iroh_port}")),
        };
        command.envs(more.iter().copied());
        let child = command.spawn().expect("the node starts");
        Self { child: Some(child), who, iroh_port }
    }

    /// Fail, with the log's last lines, if the node has exited.
    fn must_run(&mut self, scratch: &Scratch) {
        let child = self.child.as_mut().expect("the node runs");
        if let Some(status) = child.try_wait().expect("the node's status") {
            panic!("{}: the node exited ({status}). Its log ends:\n{}", self.who, tail(&scratch.log()));
        }
    }

    /// Wait until the node's log has a line with `words`, for `bound`.
    fn says(&mut self, scratch: &Scratch, words: &str, bound: Duration) {
        let started = Instant::now();
        while !scratch.text().contains(words) {
            self.must_run(scratch);
            assert!(started.elapsed() < bound, "{}: no line with \"{words}\" within {bound:?}. Its log ends:\n{}", self.who, tail(&scratch.log()));
            std::thread::sleep(POLL);
        }
    }

    /// Wait for the node's HTTP API and return its port, from the log line.
    fn http_port(&mut self, scratch: &Scratch) -> u16 {
        let started = Instant::now();
        loop {
            self.must_run(scratch);
            let log = scratch.text();
            if let Some(at) = log.find(HTTP_LINE) {
                let rest = &log[at + HTTP_LINE.len()..];
                if let Some(port) = rest.split(|c: char| !c.is_ascii_digit()).next().and_then(|digits| digits.parse().ok()) {
                    return port;
                }
            }
            assert!(
                started.elapsed() < START_BOUND,
                "{}: no HTTP API within {START_BOUND:?}. Its log ends:\n{}",
                self.who,
                tail(&scratch.log())
            );
            std::thread::sleep(POLL);
        }
    }
}

impl Drop for Node {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// What a page needs of its node, as the game's page reads it from
/// `GET /api/fingerprint`: the node's id, the page port, and the SHA-256 of
/// the page port's certificate.
struct Fingerprint {
    node_id: String,
    wt_port: u16,
    cert: [u8; 32],
}

fn fingerprint(http_port: u16, who: &str) -> Fingerprint {
    let mut socket = TcpStream::connect(("127.0.0.1", http_port)).expect("the node's HTTP API");
    socket.set_read_timeout(Some(Duration::from_secs(30))).expect("a read timeout");
    let request = format!("GET /api/fingerprint HTTP/1.1\r\nHost: 127.0.0.1:{http_port}\r\nOrigin: {PAGE}\r\nConnection: close\r\n\r\n");
    socket.write_all(request.as_bytes()).expect("the request is sent");
    let mut answer = Vec::new();
    socket.read_to_end(&mut answer).expect("the answer");
    let answer = String::from_utf8_lossy(&answer).into_owned();
    let body = answer.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or_default();
    let fp: Value = serde_json::from_str(body).unwrap_or_else(|e| panic!("{who}: the fingerprint is not JSON ({e}): {answer}"));
    let node_id = fp["iroh_node_id"].as_str().unwrap_or_else(|| panic!("{who}: the fingerprint names no node id")).to_string();
    let wt_port = fp["port"].as_u64().and_then(|port| u16::try_from(port).ok()).unwrap_or_else(|| panic!("{who}: the fingerprint names no page port"));
    let cert = fp["base64"]
        .as_str()
        .and_then(|b64| BASE64_STANDARD.decode(b64).ok())
        .and_then(|bytes| <[u8; 32]>::try_from(bytes).ok())
        .unwrap_or_else(|| panic!("{who}: the fingerprint names no certificate hash"));
    Fingerprint { node_id, wt_port, cert }
}

/// A sync frame's payload that asks for everything: message type 0 (sync),
/// subtype 0 (SyncStep1), and an empty state vector (length 1, no clients).
const SYNC_STEP_1: [u8; 4] = [0, 0, 1, 0];

/// One envelope a page heard from its node, and on which stream: the stream
/// the page opened itself (`own`), or one the node opened toward it.
#[derive(Debug)]
struct Heard {
    own: bool,
    envelope: Value,
}

impl Heard {
    fn kind(&self) -> &str {
        self.envelope["kind"].as_str().unwrap_or("")
    }

    /// The node the envelope came through or was built by.
    fn from_node(&self) -> &str {
        self.envelope["iroh_node_id"].as_str().unwrap_or("")
    }

    /// The envelope's payload, which the wire carries as base64.
    fn payload(&self) -> Vec<u8> {
        self.envelope["payload"].as_str().and_then(|b64| BASE64_STANDARD.decode(b64).ok()).unwrap_or_default()
    }

    /// A `lane` envelope's lane id: the hex the page reads off an addressed tick.
    fn lane(&self) -> Option<String> {
        if self.kind() != "lane" {
            return None;
        }
        let body: Value = serde_json::from_slice(&self.payload()).ok()?;
        body["lane"].as_str().map(str::to_string)
    }

    /// A `bridge` envelope's dial status and the node it is about.
    fn dial_status(&self) -> Option<(String, String)> {
        if self.kind() != "bridge" {
            return None;
        }
        let body: Value = serde_json::from_slice(&self.payload()).ok()?;
        Some((body["status"].as_str()?.to_string(), body["target"].as_str().unwrap_or("").to_string()))
    }

    /// Whether a dial status carries the node's mark that no dial stands
    /// behind it (`not_called`): its computer is not called for now.
    fn not_called(&self) -> bool {
        self.mark("not_called") == Some(json!(true))
    }

    /// How many times its computer was linked with the node before, by the mark
    /// that a dial status carries then (`linked_before`): the game's page says
    /// that the computer does not answer any more, once after each link, and its
    /// advice about routers comes second.
    fn linked_before(&self) -> Option<u64> {
        self.mark("linked_before")?.as_u64()
    }

    /// The mark of that name on a dial status.
    fn mark(&self, name: &str) -> Option<Value> {
        let body: Value = serde_json::from_slice(&self.payload()).ok().filter(|_| self.kind() == "bridge")?;
        body.get(name).cloned()
    }

    /// A sync frame's subtype: 0 a question (SyncStep1), 1 its answer
    /// (SyncStep2), 2 an update.
    fn sync_subtype(&self) -> Option<u8> {
        let payload = self.payload();
        (self.kind() == "ysync" && payload.first() == Some(&0)).then(|| payload.get(1).copied()).flatten()
    }

    /// One line for a failure message.
    fn line(&self) -> String {
        let stream = if self.own { "the page's own stream" } else { "a stream the node opened" };
        let what = match (self.dial_status(), self.sync_subtype()) {
            (Some((status, target)), _) => format!("bridge `{status}` for {}", short(&target)),
            (_, Some(subtype)) => format!("ysync subtype {subtype} through {}", short(self.from_node())),
            _ => self.kind().to_string(),
        };
        format!("{what}, on {stream}")
    }
}

fn short(node_id: &str) -> String {
    node_id.chars().take(8).collect()
}

/// A length-prefixed envelope, as both directions frame it.
fn framed(envelope: &Value) -> Vec<u8> {
    let bytes = serde_json::to_vec(envelope).expect("an envelope");
    let mut frame = (bytes.len() as u32).to_le_bytes().to_vec();
    frame.extend_from_slice(&bytes);
    frame
}

/// Read a stream's envelopes into `heard` until the stream ends.
async fn read_stream(mut recv: wtransport::RecvStream, own: bool, heard: mpsc::UnboundedSender<Heard>) {
    loop {
        let mut length = [0u8; 4];
        if recv.read_exact(&mut length).await.is_err() {
            return;
        }
        let mut bytes = vec![0u8; u32::from_le_bytes(length) as usize];
        if recv.read_exact(&mut bytes).await.is_err() {
            return;
        }
        let Ok(envelope) = serde_json::from_slice(&bytes) else { return };
        if heard.send(Heard { own, envelope }).is_err() {
            return;
        }
    }
}

/// The clock as a page reads it: unix milliseconds.
fn unix_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).expect("a clock past 1970").as_millis() as u64
}

/// A stand-in for the game's page: a WebTransport session to this computer's
/// node, one stream of its own that its questions go out on, and a reader on
/// that stream and on every stream the node opens.
struct Page {
    who: &'static str,
    /// The room it stands in: [`ROOM`], save for one opened elsewhere
    /// ([`Page::open_in`]).
    room: &'static str,
    _endpoint: wtransport::Endpoint<wtransport::endpoint::endpoint_side::Client>,
    connection: wtransport::Connection,
    own: wtransport::SendStream,
    heard: mpsc::UnboundedReceiver<Heard>,
    /// What was heard and passed over while waiting for something else.
    passed: Vec<Heard>,
    seq: u32,
    /// The clock of the page's computer when it was opened, in milliseconds: a
    /// cap is numbered by it, as the game's page does.
    clock: u64,
    /// The key of its player.
    player: [u8; 32],
}

impl Page {
    async fn open(who: &'static str, node: &Fingerprint) -> Self {
        Self::open_in(ROOM, who, node).await
    }

    async fn open_in(room: &'static str, who: &'static str, node: &Fingerprint) -> Self {
        let config = wtransport::ClientConfig::builder()
            // IPv4 loopback, where the node is dialled: the default bind is an
            // IPv6 socket, which a computer without IPv6 does not have.
            .with_bind_address(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
            .with_server_certificate_hashes([wtransport::tls::Sha256Digest::new(node.cert)])
            .keep_alive_interval(Some(Duration::from_secs(3)))
            .build();
        let endpoint = wtransport::Endpoint::client(config).expect("the page's socket");
        let connection = endpoint
            .connect(format!("https://127.0.0.1:{}", node.wt_port))
            .await
            .unwrap_or_else(|e| panic!("{who}: no session with the node on UDP {}: {e}", node.wt_port));
        let (own, own_recv) = connection.open_bi().await.expect("a stream is asked for").await.expect("the page's own stream");
        let (tx, heard) = mpsc::unbounded_channel();
        tokio::spawn(read_stream(own_recv, true, tx.clone()));
        let accepting = connection.clone();
        tokio::spawn(async move {
            while let Ok((_send, recv)) = accepting.accept_bi().await {
                tokio::spawn(read_stream(recv, false, tx.clone()));
            }
        });
        Self { who, room, _endpoint: endpoint, connection, own, heard, passed: Vec::new(), seq: 0, clock: unix_ms(), player: [0; 32] }
    }

    /// Ask the room for its state (SyncStep1) on the page's own stream, with
    /// the dial hints of `toward` when given: its node id and one address,
    /// as an invite's member hints carry them.
    async fn ask(&mut self, toward: Option<(&str, String)>) {
        match toward {
            Some((node_id, addr)) => {
                let addrs = [addr];
                self.ask_naming(Some((node_id, &addrs[..]))).await
            }
            None => self.ask_naming(None).await,
        }
    }

    /// [`Page::ask`] with the dial hints of `toward` as given: its node id
    /// and its addresses, which may be none (a pass can name a computer and
    /// no address a dial can use).
    async fn ask_naming(&mut self, toward: Option<(&str, &[String])>) {
        self.seq += 1;
        let mut envelope = json!({
            "v": 1,
            "room": self.room,
            "kind": "ysync",
            "seq": self.seq,
            "author": BASE64_STANDARD.encode([0u8; 32]),
            "payload": BASE64_STANDARD.encode(SYNC_STEP_1),
        });
        if let Some((node_id, addrs)) = toward {
            envelope["iroh_node_id"] = json!(node_id);
            envelope["iroh_direct_addrs"] = json!(addrs);
            envelope["iroh_member_hints"] = json!([{ "irohNodeId": node_id, "irohDirectAddrs": addrs }]);
            envelope["trust_tier"] = json!(2);
        }
        self.own.write_all(&framed(&envelope)).await.unwrap_or_else(|e| panic!("{}: the question was not written: {e}", self.who));
    }

    /// [`Page::ask_naming`] for several computers, each by its id alone: the
    /// first as the one the page asks, and all of them as the room's, which
    /// is how the game's page names the holders of its room with every frame.
    async fn ask_naming_all(&mut self, named: &[&str]) {
        self.seq += 1;
        let no_address: [String; 0] = [];
        let hints: Vec<Value> = named.iter().map(|node_id| json!({ "irohNodeId": node_id, "irohDirectAddrs": no_address })).collect();
        let envelope = json!({
            "v": 1,
            "room": self.room,
            "kind": "ysync",
            "seq": self.seq,
            "author": BASE64_STANDARD.encode([0u8; 32]),
            "payload": BASE64_STANDARD.encode(SYNC_STEP_1),
            "iroh_node_id": named[0],
            "iroh_direct_addrs": no_address,
            "iroh_member_hints": hints,
            "trust_tier": 2,
        });
        self.own.write_all(&framed(&envelope)).await.unwrap_or_else(|e| panic!("{}: the question was not written: {e}", self.who));
    }

    /// [`Page::ask_naming_all`] with an address for each, as a room's record
    /// names its holders.
    async fn ask_naming_each(&mut self, named: &[(&str, String)]) {
        self.seq += 1;
        let hints: Vec<Value> = named.iter().map(|(node_id, at)| json!({ "irohNodeId": node_id, "irohDirectAddrs": [at] })).collect();
        let envelope = json!({
            "v": 1,
            "room": self.room,
            "kind": "ysync",
            "seq": self.seq,
            "author": BASE64_STANDARD.encode([0u8; 32]),
            "payload": BASE64_STANDARD.encode(SYNC_STEP_1),
            "iroh_node_id": named[0].0,
            "iroh_direct_addrs": [&named[0].1],
            "iroh_member_hints": hints,
            "trust_tier": 2,
        });
        self.own.write_all(&framed(&envelope)).await.unwrap_or_else(|e| panic!("{}: the question was not written: {e}", self.who));
    }

    /// Name `named` twice a second, as a page does with every change of its
    /// room, until `wanted` is heard or `bound` has passed.
    async fn naming(&mut self, named: &[&str], bound: Duration, wanted: impl Fn(&Heard) -> bool) -> Option<Heard> {
        let until = Instant::now() + bound;
        loop {
            self.ask_naming_all(named).await;
            if let Some(heard) = self.hear(Duration::from_millis(500), &wanted).await {
                return Some(heard);
            }
            if Instant::now() >= until {
                return None;
            }
        }
    }

    /// The first envelope `wanted` takes, heard within `bound`; what is
    /// passed over on the way is kept for a failure's message.
    async fn hear(&mut self, bound: Duration, wanted: impl Fn(&Heard) -> bool) -> Option<Heard> {
        let until = tokio::time::Instant::now() + bound;
        loop {
            match tokio::time::timeout_at(until, self.heard.recv()).await {
                Ok(Some(heard)) if wanted(&heard) => return Some(heard),
                Ok(Some(heard)) => self.passed.push(heard),
                Ok(None) | Err(_) => return None,
            }
        }
    }

    /// Hand the node the room's key and the player's switch "List my computer
    /// in the rooms it holds", as the game's page does when it connects and at
    /// a tap on the switch (src/network/roomCap.ts): on a stream of its own.
    async fn hand_cap(&mut self, room_key: &[u8; 32], listed: bool) {
        self.hand(room_key, json!({ "publicRoom": true, "listed": listed })).await
    }

    /// [`Page::hand_cap`] with what the page `says` of the room beside its key.
    async fn hand(&mut self, room_key: &[u8; 32], says: Value) {
        self.seq += 1;
        let mut cap = json!({
            "roomKeyB64": BASE64_STANDARD.encode(room_key),
            "seq": self.clock + u64::from(self.seq),
            "shareCard": true,
        });
        for (name, value) in says.as_object().expect("the cap's fields") {
            cap[name] = value.clone();
        }
        let envelope = json!({ "v": 1, "room": self.room, "kind": "cap", "seq": 0, "author": "", "payload": BASE64_STANDARD.encode(cap.to_string()) });
        let (mut send, _recv) = self.connection.open_bi().await.expect("a stream is asked for").await.expect("a stream for the cap");
        send.write_all(&framed(&envelope)).await.unwrap_or_else(|e| panic!("{}: the cap was not written: {e}", self.who));
        let _ = send.finish().await;
    }

    /// Send the room a change to its doc: a sync frame of subtype 2.
    async fn write(&mut self, change: Vec<u8>) {
        self.send(SyncMessage::Update(change)).await
    }

    /// Send the room a sync frame.
    async fn send(&mut self, message: SyncMessage) {
        self.seq += 1;
        let envelope = json!({
            "v": 1,
            "room": self.room,
            "kind": "ysync",
            "seq": self.seq,
            "author": BASE64_STANDARD.encode(self.player),
            "payload": BASE64_STANDARD.encode(Message::Sync(message).encode_v1()),
        });
        self.own.write_all(&framed(&envelope)).await.unwrap_or_else(|e| panic!("{}: the frame was not written: {e}", self.who));
    }

    /// Close the page: its player leaves, and the computer's node stays on.
    fn leave(self) {
        self.connection.close(wtransport::VarInt::from_u32(0), b"the page was closed");
    }

    /// Send one movement tick, as the game's page does: a datagram of its
    /// 13 bytes, which the node tags with this page's lane for the others.
    fn tick(&self, tick: &[u8; 13]) {
        self.connection.send_datagram(tick).unwrap_or_else(|e| panic!("{}: the tick was not sent: {e}", self.who));
    }

    /// The first datagram the node sends this page within `bound`.
    async fn hear_datagram(&self, bound: Duration) -> Option<Vec<u8>> {
        match tokio::time::timeout(bound, self.connection.receive_datagram()).await {
            Ok(Ok(datagram)) => Some(datagram.to_vec()),
            _ => None,
        }
    }

    /// What the page heard and passed over, one line each.
    fn passed(&self) -> String {
        if self.passed.is_empty() {
            return "  (nothing)".to_string();
        }
        self.passed.iter().map(|heard| format!("  {}", heard.line())).collect::<Vec<_>>().join("\n")
    }
}

#[test]
fn a_dial_that_lands_is_told_to_every_page_of_the_room() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (holder_dir, newcomer_dir) = (Scratch::new("holder"), Scratch::new("newcomer"));
    // One after the other: the first takes the HTTP API's first port, the
    // second finds it taken and takes the next.
    let mut holder = Node::start(&holder_dir, "the holder");
    let holder_http = holder.http_port(&holder_dir);
    let mut newcomer = Node::start(&newcomer_dir, "the newcomer");
    let newcomer_http = newcomer.http_port(&newcomer_dir);
    let holder_fp = fingerprint(holder_http, "the holder");
    let newcomer_fp = fingerprint(newcomer_http, "the newcomer");
    assert_ne!(holder_fp.node_id, newcomer_fp.node_id, "two nodes, two ids");
    let holder_addr = format!("127.0.0.1:{}", holder.iroh_port);
    let failure = |what: &str, holder_dir: &Scratch, newcomer_dir: &Scratch| -> String {
        format!(
            "{what}\n── the newcomer's node, last lines ──\n{}\n── the holder's node, last lines ──\n{}",
            tail(&newcomer_dir.log()),
            tail(&holder_dir.log())
        )
    };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    let landed = runtime.block_on(async {
        // The holder's page is in the room first: its question names the
        // room to its node, which keeps the room from then on.
        let mut holder_page = Page::open("the holder's page", &holder_fp).await;
        holder_page.ask(None).await;
        assert!(
            holder_page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(),
            "{}",
            failure("the holder's node did not answer its own page's question", &holder_dir, &newcomer_dir)
        );

        // The newcomer's second page enters the room first and names no one
        // to dial. Its node's answer on its own stream says the node has it
        // down as a page of the room.
        let mut second_page = Page::open("the newcomer's second page", &newcomer_fp).await;
        second_page.ask(None).await;
        assert!(
            second_page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(),
            "{}",
            failure("the newcomer's node did not answer its second page's question", &holder_dir, &newcomer_dir)
        );

        // The newcomer's first page asks once, with the holder's dial hints.
        // Its node has no link yet, so the question goes to no one but the
        // node, and the node dials.
        let mut newcomer_page = Page::open("the newcomer's page", &newcomer_fp).await;
        newcomer_page.ask(Some((&holder_fp.node_id, holder_addr.clone()))).await;

        // (1) `connected`, on a stream the node opened. If it comes on the
        // page's own stream alone, the game's page never hears it.
        let connected = |h: &Heard| h.dial_status().is_some_and(|(status, target)| status == "connected" && target == holder_fp.node_id);
        let first = newcomer_page.hear(DIAL_BOUND, connected).await;
        let landed = Instant::now();
        let told = match first {
            Some(heard) if !heard.own => true,
            Some(heard) => {
                newcomer_page.passed.push(heard);
                newcomer_page.hear(AFTER_OWN_STREAM, |h| !h.own && connected(h)).await.is_some()
            }
            None => panic!(
                "{}",
                failure(
                    &format!("the newcomer's page heard no `connected` for the holder within {DIAL_BOUND:?}. It heard:\n{}", newcomer_page.passed()),
                    &holder_dir,
                    &newcomer_dir
                )
            ),
        };
        assert!(
            told,
            "{}",
            failure(
                &format!(
                    "the dial landed, and the newcomer's node said `connected` on the page's own stream alone, where the game's page reads sync frames only: \
                     no stream the node opened carried it within {AFTER_OWN_STREAM:?}, so the game's page would not have asked the room for its state. It heard:\n{}",
                    newcomer_page.passed()
                ),
                &holder_dir,
                &newcomer_dir
            )
        );
        // Every page of the room, and not the one that began the dial alone.
        assert!(
            second_page.hear(AFTER_OWN_STREAM, |h| !h.own && connected(h)).await.is_some(),
            "{}",
            failure(
                &format!(
                    "the dial landed and the page that began it was told, but the newcomer's second page, in the same room, heard no `connected` \
                     on a stream the node opened within {AFTER_OWN_STREAM:?}. It heard:\n{}",
                    second_page.passed()
                ),
                &holder_dir,
                &newcomer_dir
            )
        );

        // (2) Told, the first page asks again, as the game's page does. The
        // question crosses the link: the holder's page hears it, and the
        // holder's node answers it from the room it keeps. One question is
        // enough for both pages: an answer that comes over the link goes to
        // every page of the room.
        newcomer_page.ask(None).await;
        assert!(
            holder_page.hear(LINK_BOUND, |h| !h.own && h.sync_subtype() == Some(0) && h.from_node() == newcomer_fp.node_id).await.is_some(),
            "{}",
            failure(
                &format!("the newcomer's question did not reach the holder's page within {LINK_BOUND:?}. The holder's page heard:\n{}", holder_page.passed()),
                &holder_dir,
                &newcomer_dir
            )
        );
        for page in [&mut newcomer_page, &mut second_page] {
            assert!(
                page.hear(LINK_BOUND, |h| !h.own && h.sync_subtype() == Some(1) && h.from_node() == holder_fp.node_id).await.is_some(),
                "{}",
                failure(
                    &format!("the holder's node's answer to the newcomer's question did not reach {} within {LINK_BOUND:?}. It heard:\n{}", page.who, page.passed()),
                    &holder_dir,
                    &newcomer_dir
                )
            );
        }

        // (4) A page that comes to the room once the link is up, as the
        // game's page does when it is loaded again while its node runs on.
        // Its question names the holder as the first page's did; the node
        // has the link, begins no dial, and says so on the stream the
        // question came in on.
        let mut late_page = Page::open("the newcomer's late page", &newcomer_fp).await;
        late_page.ask(Some((&holder_fp.node_id, holder_addr.clone()))).await;
        assert!(
            late_page.hear(LINK_BOUND, |h| h.own && connected(h)).await.is_some(),
            "{}",
            failure(
                &format!(
                    "a page that came to the room after the link was up named the holder and heard no `connected` for it on its own stream within {LINK_BOUND:?}: \
                     its node began no dial, since it has the link, so nothing told the page the holder is linked. It heard:\n{}",
                    late_page.passed()
                ),
                &holder_dir,
                &newcomer_dir
            )
        );
        // Told, it asks again, as the game's page does, and its question
        // names the holder again. What that brings is looked at below.
        late_page.ask(Some((&holder_fp.node_id, holder_addr.clone()))).await;

        // (3) The pages stay, saying nothing more, for as long as a silent
        // connection is given.
        tokio::time::sleep(SILENT_BOUND.saturating_sub(landed.elapsed())).await;

        // (4) again: once. A second `connected` would have the page ask
        // again, and so on for as long as the page is in the room.
        if let Some(second) = late_page.hear(SECOND_WORD, |h| h.own && connected(h)).await {
            panic!(
                "{}",
                failure(
                    &format!(
                        "the late page was told `connected` for the holder a second time ({}), when it named it again: \
                         the game's page asks again at every `connected`, so the two would go round for ever. Before it, it heard:\n{}",
                        second.line(),
                        late_page.passed()
                    ),
                    &holder_dir,
                    &newcomer_dir
                )
            );
        }
        landed
    });

    assert!(landed.elapsed() >= SILENT_BOUND);
    holder.must_run(&holder_dir);
    newcomer.must_run(&newcomer_dir);
    let (holder_log, newcomer_log) = (holder_dir.text(), newcomer_dir.text());
    assert!(newcomer_log.contains(SECURED), "{}", failure("the newcomer's node never said its dial landed", &holder_dir, &newcomer_dir));
    assert!(holder_log.contains(INBOUND), "{}", failure("the holder's node never said a connection came in", &holder_dir, &newcomer_dir));
    assert!(
        !newcomer_log.contains(PRUNE) && !holder_log.contains(PRUNE),
        "{}",
        failure(&format!("a node dropped the other as silent within {SILENT_BOUND:?} of the dial landing"), &holder_dir, &newcomer_dir)
    );
}

/// A dial that gives up is told to every page of the room, as one that
/// lands is: the page that began no dial of its own hears it nowhere else.
#[test]
fn a_dial_that_gives_up_is_told_to_every_page_of_the_room() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (node_dir, absent_dir) = (Scratch::new("alone"), Scratch::new("absent"));
    // A computer that is not there. Its id is a real one: a second node is
    // started for it and stopped again before anything dials.
    let absent_id = {
        let mut absent = Node::start(&absent_dir, "the absent node");
        let http = absent.http_port(&absent_dir);
        fingerprint(http, "the absent node").node_id
    };
    let mut node = Node::start(&node_dir, "the node");
    let node_http = node.http_port(&node_dir);
    let node_fp = fingerprint(node_http, "the node");
    assert_ne!(node_fp.node_id, absent_id, "two nodes, two ids");
    let failure = |what: &str, node_dir: &Scratch| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&node_dir.log())) };
    // The hint names the computer and no address, and with the DHT and mDNS
    // off nothing finds one: every attempt ends at once, and the dial gives
    // up after its eight attempts and the waits between them.
    let no_address: [String; 0] = [];

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let status = |h: &Heard, wanted: &str| h.dial_status().is_some_and(|(status, target)| status == wanted && target == absent_id);

        // Another computer that is not there, and at the address its hint
        // names there is somebody else, on a version that answers every dial.
        let misled_id = iroh::SecretKey::from_bytes(&[0x3d; 32]).public().to_string();
        let misled = |h: &Heard, wanted: &str| h.dial_status().is_some_and(|(status, target)| status == wanted && target == misled_id);
        let (stranger, at) = computer().await;
        let answering = stranger.clone();
        let answers = tokio::spawn(async move {
            let mut answers = 0;
            while let Some(incoming) = answering.accept().await {
                assert!(incoming.await.is_err(), "it cannot pass for the computer that is meant");
                answers += 1;
            }
            answers
        });

        // The first page names the absent computer: its node dials, and
        // says so on the stream the question came in on.
        let mut first_page = Page::open("the first page", &node_fp).await;
        first_page.ask_naming(Some((absent_id.as_str(), &no_address[..]))).await;
        assert!(
            first_page.hear(LINK_BOUND, |h| h.own && status(h, "dialing")).await.is_some(),
            "{}",
            failure(&format!("the first page was not told its dial began within {LINK_BOUND:?}. It heard:\n{}", first_page.passed()), &node_dir)
        );

        let mut misled_page = Page::open("the misled page", &node_fp).await;
        misled_page.ask(Some((misled_id.as_str(), at.to_string()))).await;

        // The second page comes to the room while that dial runs and names
        // the same computer. Its node answers its question; a computer is
        // dialed once, so no dial begins for this page.
        let mut second_page = Page::open("the second page", &node_fp).await;
        second_page.ask_naming(Some((absent_id.as_str(), &no_address[..]))).await;
        assert!(
            second_page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(),
            "{}",
            failure(&format!("the node did not answer its second page's question within {LINK_BOUND:?}. It heard:\n{}", second_page.passed()), &node_dir)
        );

        // The dial gives up: every page of the room hears it, on a stream
        // the node opened, the page that began no dial too.
        for page in [&mut first_page, &mut second_page] {
            assert!(
                page.hear(GIVE_UP_BOUND, |h| !h.own && status(h, "failed")).await.is_some(),
                "{}",
                failure(
                    &format!(
                        "{} heard no `failed` for the absent computer on a stream the node opened within {GIVE_UP_BOUND:?} of the dial's start: \
                         a page that began no dial of its own would go on showing the computer as being dialed. It heard:\n{}",
                        page.who,
                        page.passed()
                    ),
                    &node_dir
                )
            );
        }

        // The other dial has had an answer at every attempt, none of them from
        // the computer it means, and it has not given up.
        let told = misled_page.hear(SECOND_WORD, |h| misled(h, "failed")).await;
        assert!(
            told.is_none(),
            "{}",
            failure("the dial that another computer answered gave up as early as the one that nobody could answer", &node_dir)
        );
        assert!(misled_page.passed.iter().any(|h| misled(h, "dialing")), "the misled page was not told its dial began. It heard:\n{}", misled_page.passed());
        stranger.close().await;
        let answers = answers.await.expect("the stranger");
        assert!(answers >= 3, "the stranger answered {answers} dial(s)");

        // One dial, not two: nothing told the second page that a dial of
        // its own began or ended on the stream its question went out on.
        let own_reports: Vec<String> = second_page.passed.iter().filter(|h| h.own && h.dial_status().is_some()).map(Heard::line).collect();
        assert!(
            own_reports.is_empty(),
            "{}",
            failure(&format!("the second page named a computer already being dialed, and a dial reported on its own stream: {own_reports:?}"), &node_dir)
        );

        // 📞 A page names the computers it knows of with every message. One that
        // is off is dialed again at once, and the log has a line for that dial.
        first_page.ask_naming(Some((absent_id.as_str(), &no_address[..]))).await;
        for (own, wanted, bound) in [(true, "dialing", LINK_BOUND), (false, "failed", GIVE_UP_BOUND)] {
            assert!(
                first_page.hear(bound, |h| h.own == own && status(h, wanted)).await.is_some(),
                "{}",
                failure(&format!("the first page named the absent computer again, and heard no `{wanted}` within {bound:?}. It heard:\n{}", first_page.passed()), &node_dir)
            );
        }
        let log = node_dir.text();
        let said = [format!("to {absent_id} failed: "), format!("Nobody answered for {absent_id} this time either: 8 × ")].map(|line| log.matches(&line).count());
        assert_eq!(said, [8, 1], "{}", failure("the log's lines for the attempts of the first dial, and for the second", &node_dir));
    });
    node.must_run(&node_dir);
}

/// 🦊 A page is told the lane its own ticks carry, once, on the stream its
/// sync went out on: the id the room's other pages see before each of its
/// ticks, which is what lets the game match a fox on the wire to a player.
#[test]
fn a_page_is_told_the_lane_its_ticks_carry() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let node_dir = Scratch::new("lane");
    let mut node = Node::start(&node_dir, "the node");
    let node_http = node.http_port(&node_dir);
    let node_fp = fingerprint(node_http, "the node");
    let failure = |what: &str, node_dir: &Scratch| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&node_dir.log())) };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        // Two pages in the room, each asking for its state as the game's
        // page does when it joins: each is told its lane on that stream.
        let mut walker = Page::open("the walking page", &node_fp).await;
        let mut watcher = Page::open("the watching page", &node_fp).await;
        walker.ask(None).await;
        watcher.ask(None).await;
        let mut lanes = Vec::new();
        for page in [&mut walker, &mut watcher] {
            let told = page.hear(LINK_BOUND, |h| h.lane().is_some()).await;
            let told = told.unwrap_or_else(|| {
                panic!("{}", failure(&format!("{} was not told its lane within {LINK_BOUND:?}. It heard:\n{}", page.who, page.passed()), &node_dir))
            });
            assert!(told.own, "{}: its lane came on a stream the node opened, not on the stream its sync went out on", page.who);
            let lane = told.lane().expect("a lane");
            assert!(lane.len() == 16 && lane.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)), "{}: {lane:?}", page.who);
            lanes.push(lane);
        }
        assert_ne!(lanes[0], lanes[1], "two pages, two lanes");

        // A tick from the walking page reaches the watching page behind the
        // walking page's lane. A datagram can be lost, so a few are sent.
        let tick: [u8; 13] = [7, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        let mut heard = None;
        for _ in 0..10 {
            walker.tick(&tick);
            if let Some(datagram) = watcher.hear_datagram(Duration::from_millis(500)).await {
                heard = Some(datagram);
                break;
            }
        }
        let heard = heard.unwrap_or_else(|| panic!("{}", failure("the watching page heard none of ten ticks the walking page sent", &node_dir)));
        assert_eq!(heard.len(), 8 + tick.len(), "an addressed tick: the sender's lane, then the tick");
        let sender: String = heard[..8].iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(sender, lanes[0], "the lane the walking page was told is the one its ticks carry");
        assert_eq!(&heard[8..], &tick[..]);

        // Once: the walking page asks again on the same stream and is told
        // nothing more about its lane.
        walker.ask(None).await;
        let again = walker.hear(SECOND_WORD, |h| h.lane().is_some()).await;
        assert!(again.is_none(), "{}", failure("the walking page was told its lane a second time on the same stream", &node_dir));
    });
    node.must_run(&node_dir);
}

/// The whole of `doc` as one update.
fn whole(doc: &yrs::Doc) -> Vec<u8> {
    use yrs::{ReadTxn, StateVector, Transact};
    let update = doc.transact().encode_state_as_update_v1(&StateVector::default());
    update
}

/// A room's state, as far as a node reads it: the owner and the name its first
/// page puts on record (`roomInfo`).
fn state_of_a_room_called(name: &str) -> Vec<u8> {
    use yrs::{Map, Transact};
    let doc = yrs::Doc::new();
    let info = doc.get_or_insert_map("roomInfo");
    info.insert(&mut doc.transact_mut(), "owner", "the first visitor");
    info.insert(&mut doc.transact_mut(), "name", name);
    whole(&doc)
}

/// The record by which the computer whose node is `node_id` is a holder of the
/// room (src/roomHolders.ts), filed `ago`: its page files it once the room's
/// state is in.
fn holder_record(node_id: &str, ago: Duration) -> Vec<u8> {
    use yrs::{Any, Map, Transact};
    let at = (unix_ms() - ago.as_millis() as u64) as f64;
    let record = HashMap::from([("node".to_string(), Any::from(node_id)), ("at".to_string(), Any::from(at))]);
    let doc = yrs::Doc::new();
    let filed = doc.get_or_insert_map("coHostNodes");
    filed.insert(&mut doc.transact_mut(), format!("the player at {}", short(node_id)), Any::from(record));
    whole(&doc)
}

/// The room's name, if `heard` is a sync frame that carries a state with one.
fn room_name_in(heard: &Heard) -> Option<String> {
    use yrs::{Map, ReadTxn, Transact, Update};
    let Ok(Message::Sync(SyncMessage::SyncStep2(state) | SyncMessage::Update(state))) = Message::decode_v1(&heard.payload()) else { return None };
    let doc = yrs::Doc::new();
    doc.transact_mut().apply_update(Update::decode_v1(&state).ok()?).ok()?;
    let txn = doc.transact();
    let name = txn.get_map("roomInfo")?.get(&txn, "name")?;
    Some(name.to_string(&txn))
}

/// The name of the room in the tests of its list, and what a node says once
/// it has written that list.
const NAME: &str = "A ROOM WITH NO HOST";
const ON_THE_LIST: &str = "this computer is on the list, with the room open";
const WAITS_ON_THE_LIST: &str = "this computer is on the list, waiting for the room";
const OFF_THE_LIST: &str = "this computer is off the list";

/// A page that has the room's state, and the room's key, brings them to its
/// node and files the node's computer as a holder, `ago`.
async fn bring_the_room(who: &'static str, node: &Fingerprint, room_key: &[u8; 32], ago: Duration) -> Page {
    let mut page = Page::open(who, node).await;
    page.ask(None).await;
    page.hand_cap(room_key, true).await;
    page.write(state_of_a_room_called(NAME)).await;
    page.write(holder_record(&node.node_id, ago)).await;
    page
}

/// A page that has the room's key comes to the room, and has its state once
/// its node is linked with `through`. Its pass names the computer `toward`, or
/// nobody.
async fn come_in(who: &'static str, node: &Fingerprint, room_key: &[u8; 32], toward: Option<(&str, String)>, through: &str) -> Result<Page, String> {
    let mut page = Page::open(who, node).await;
    page.ask(toward).await;
    page.hand_cap(room_key, true).await;
    let connected = |h: &Heard| !h.own && h.dial_status().is_some_and(|(status, target)| status == "connected" && target == through);
    if page.hear(WAY_IN_BOUND, connected).await.is_none() {
        return Err(format!("{who} heard no `connected` for {} within {WAY_IN_BOUND:?}. It heard:\n{}", short(through), page.passed()));
    }
    // Told, it asks again, as the game's page does.
    page.ask(None).await;
    if page.hear(LINK_BOUND, |h| room_name_in(h).as_deref() == Some(NAME)).await.is_none() {
        return Err(format!("the room's state did not reach {who} within {LINK_BOUND:?} of the link. It heard:\n{}", page.passed()));
    }
    Ok(page)
}

/// 🤝 No computer hosts a room (src/room_list.rs): a newcomer who has the
/// room's key and names nobody gets in through any computer that is online
/// and was in the room before, and is the way in for the next one.
#[cfg(feature = "chia-read")]
#[test]
fn a_newcomer_gets_in_through_whoever_was_in_the_room_before() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let room_key = [0x5a; 32];
    let (first_dir, second_dir, third_dir) = (Scratch::new("first"), Scratch::new("second"), Scratch::new("third"));

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());

        // The first visitor's page has the room's state and files its
        // computer as a holder. The player leaves; the computer stays on.
        let mut first = Node::start_on(&first_dir, "the first visitor's node", way_in);
        let first_fp = fingerprint(first.http_port(&first_dir), "the first visitor's node");
        let first_page = bring_the_room("the first visitor's page", &first_fp, &room_key, Duration::ZERO).await;
        first.says(&first_dir, ON_THE_LIST, LIST_BOUND);
        first_page.leave();

        // The second comes in through it, with nobody named, and is a holder
        // itself from then on.
        let mut second = Node::start_on(&second_dir, "the second visitor's node", way_in);
        let second_fp = fingerprint(second.http_port(&second_dir), "the second visitor's node");
        let mut second_page = come_in("the second visitor's page", &second_fp, &room_key, None, &first_fp.node_id).await.unwrap_or_else(|what| {
            panic!("{what}\n── the second visitor's node, last lines ──\n{}\n── the first's, last lines ──\n{}", tail(&second_dir.log()), tail(&first_dir.log()))
        });
        second_page.write(holder_record(&second_fp.node_id, Duration::ZERO)).await;
        second.says(&second_dir, ON_THE_LIST, LIST_BOUND);

        // The first visitor's computer goes off. The third comes in through
        // the second's.
        first.must_run(&first_dir);
        drop(first);
        let mut third = Node::start_on(&third_dir, "the third visitor's node", way_in);
        let third_fp = fingerprint(third.http_port(&third_dir), "the third visitor's node");
        let _third_page = come_in("the third visitor's page", &third_fp, &room_key, None, &second_fp.node_id).await.unwrap_or_else(|what| {
            panic!("{what}\n── the third visitor's node, last lines ──\n{}\n── the second's, last lines ──\n{}", tail(&third_dir.log()), tail(&second_dir.log()))
        });

        // The second player's page says once more that the computer is listed.
        // Its clock is put back by an hour, the page is loaded again, and the
        // player switches "List my computer" off: it leaves the list at once.
        second_page.hand_cap(&room_key, true).await;
        tokio::time::sleep(Duration::from_secs(1)).await;
        second_page.leave();
        let mut second_page = Page::open("the second visitor's page, loaded again", &second_fp).await;
        second_page.clock -= 3_600_000;
        second_page.hand_cap(&room_key, false).await;
        // What the page said before that lands only now, and changes nothing.
        second_page.clock -= 1_000;
        second_page.hand_cap(&room_key, true).await;
        second.says(&second_dir, OFF_THE_LIST, LIST_BOUND);
        let log = second_dir.text();
        let last = log.lines().rfind(|line| line.contains("in the rooms it holds"));
        assert!(last.is_some_and(|line| line.contains("not listed")), "the switch went on again: {last:?}");
        third.must_run(&third_dir);
    });
}

/// 🤝 A newcomer who was let in by an outdated copy goes on looking for one
/// that their page takes for the room (`Copy::counts` in src/room_list.rs),
/// and is linked with the computer that has it once that is online.
#[cfg(feature = "chia-read")]
#[test]
fn a_newcomer_with_an_outdated_copy_goes_on_to_one_that_counts() {
    const OVER_A_MONTH: Duration = Duration::from_secs(31 * 24 * 3600);
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let room_key = [0x5b; 32];
    let (old_dir, newcomer_dir, late_dir) = (Scratch::new("old"), Scratch::new("newcomer"), Scratch::new("late"));

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());

        // The computer the pass names keeps the room on its disk
        // (`rooms/` in src/main.rs), and its player has not been in the room
        // for over a month. It has no page, so it starts after the two that
        // do: they need the HTTP API, which has ports for two.
        let old_id = fingerprint(Node::start_on(&old_dir, "the named computer's node", way_in).http_port(&old_dir), "the named computer's node").node_id;
        let kept = {
            use yrs::{Transact, Update};
            let doc = yrs::Doc::new();
            for part in [state_of_a_room_called(NAME), holder_record(&old_id, OVER_A_MONTH)] {
                doc.transact_mut().apply_update(Update::decode_v1(&part).expect("an update")).expect("it goes in");
            }
            whole(&doc)
        };
        let rooms = old_dir.cwd().join("rooms");
        std::fs::create_dir_all(&rooms).expect("the folder of its rooms");
        std::fs::write(rooms.join(format!("{}.bin", hex::encode(ROOM))), kept).expect("the room on its disk");
        let mut newcomer = Node::start_on(&newcomer_dir, "the newcomer's node", way_in);
        let newcomer_fp = fingerprint(newcomer.http_port(&newcomer_dir), "the newcomer's node");
        let mut late = Node::start_on(&late_dir, "the later computer's node", way_in);
        let late_fp = fingerprint(late.http_port(&late_dir), "the later computer's node");
        let mut old = Node::start_on(&old_dir, "the named computer's node", way_in);
        old.says(&old_dir, LISTENING, START_BOUND);

        // It lets the newcomer in, with nobody else in the room.
        let named = Some((old_id.as_str(), format!("127.0.0.1:{}", old.iroh_port)));
        let _newcomer_page = come_in("the newcomer's page", &newcomer_fp, &room_key, named, &old_id).await.unwrap_or_else(|what| {
            panic!("{what}\n── the newcomer's node, last lines ──\n{}\n── the named computer's, last lines ──\n{}", tail(&newcomer_dir.log()), tail(&old_dir.log()))
        });

        // One that was in the room today comes to it. Either finds the other
        // on the room's list, and the one that is dialed says by whom.
        let _late_page = bring_the_room("the later computer's page", &late_fp, &room_key, Duration::ZERO).await;
        late.says(&late_dir, ON_THE_LIST, LIST_BOUND);
        let since = Instant::now();
        let dialed = |by: &Fingerprint, scratch: &Scratch| scratch.text().contains(&format!("{INBOUND}: {}", by.node_id));
        while !dialed(&newcomer_fp, &late_dir) && !dialed(&late_fp, &newcomer_dir) {
            assert!(
                since.elapsed() < WAY_IN_BOUND,
                "the newcomer was not linked with the computer that was in the room today within {WAY_IN_BOUND:?}: it stopped at the outdated copy.\n── the newcomer's node, last lines ──\n{}\n── the later computer's, last lines ──\n{}",
                tail(&newcomer_dir.log()),
                tail(&late_dir.log())
            );
            tokio::time::sleep(POLL).await;
        }
        for (node, scratch) in [(&mut old, &old_dir), (&mut newcomer, &newcomer_dir), (&mut late, &late_dir)] {
            node.must_run(scratch);
        }
    });
}

/// The key of the welcome room, as the node knows it (`BUNDLED_ROOM_KEYS_B64` in
/// src/chia_rooms.rs): it ships in every build.
#[cfg(feature = "chia-read")]
fn welcome_rooms_key() -> [u8; 32] {
    let source = include_str!("../src/chia_rooms.rs");
    let (_, keys) = source.split_once("pub const BUNDLED_ROOM_KEYS_B64: &[&str] = &[\"").expect("the keys that ship in the game");
    let key = keys.split('"').next().and_then(|b64| BASE64_URL_SAFE_NO_PAD.decode(b64).ok());
    key.and_then(|bytes| bytes.try_into().ok()).expect("a room key")
}

/// 🛰️ A newcomer's pass names the welcome room and no computer. A player who
/// comes back has the room, but the computers that their copy of it names are not
/// called for long where nobody answers (src/calls.rs). Where the room's list
/// leads their node nowhere it reads whose beacon is lit (`beacons_too` in
/// src/room_list.rs): in the welcome room alone, since a beacon says of its
/// computer that it holds that one.
///
/// Chia is off here, so no beacon is read: the node says so at the place where
/// it would read them. The welcome room is one by its key. Here two rooms have
/// it, one that the page has nothing of, and one that it has a copy of, which
/// says that this computer was there yesterday and another one the day before.
#[cfg(feature = "chia-read")]
#[test]
fn whoever_the_welcome_rooms_list_leads_nowhere_has_the_beacons_read() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("newcomer");
    let comes_to_the_beacons = |room: &str| format!("ChiaHub beacons: there is no way into room {room} now");

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let mut node = Node::start_on(&dir, "the player's node", Some(dht.bootstrap[0].as_str()));
        let fp = fingerprint(node.http_port(&dir), "the player's node");
        // They wait for another room as well, which is public too.
        let mut elsewhere = Page::open_in(ELSEWHERE, "their page in the other room", &fp).await;
        elsewhere.ask(None).await;
        elsewhere.hand_cap(&[0x62; 32], true).await;
        let mut page = Page::open("the newcomer's page", &fp).await;
        page.ask(None).await;
        page.hand_cap(&welcome_rooms_key(), true).await;
        node.says(&dir, &comes_to_the_beacons(ROOM), WAY_IN_BOUND);

        // The one that comes back names nobody either: it waits quietly.
        let mut back = Page::open_in(WELCOME, "the page of a player who comes back", &fp).await;
        back.write(state_of_a_room_called(NAME)).await;
        let another = iroh::SecretKey::from_bytes(&[0x4e; 32]).public().to_string();
        for (node_id, days) in [(fp.node_id.as_str(), 1), (another.as_str(), 2)] {
            back.write(holder_record(node_id, Duration::from_secs(days * 24 * 60 * 60))).await;
        }
        back.ask(None).await;
        assert!(back.hear(LINK_BOUND, |h| room_name_in(h).as_deref() == Some(NAME)).await.is_some(), "the node did not take the room that the page has. Its log ends:\n{}", tail(&dir.log()));
        back.hand_cap(&welcome_rooms_key(), true).await;
        node.says(&dir, &comes_to_the_beacons(WELCOME), WAY_IN_BOUND);
        node.says(&dir, &format!("Room list: room {WELCOME}: {ON_THE_LIST}"), LIST_BOUND);

        // Its computer is on the other room's list once it has looked at it in
        // vain and waited a while.
        node.says(&dir, &format!("Room list: room {ELSEWHERE}: {WAITS_ON_THE_LIST}"), WAITING_AFTER + LIST_BOUND);
        assert!(!dir.text().contains(&comes_to_the_beacons(ELSEWHERE)), "the beacons were to be read for another room. The node's log ends:\n{}", tail(&dir.log()));
        node.must_run(&dir);
    });
}

/// 🤝 A dialing node says which room its connection is for as soon as the dial
/// has landed (`name_the_room` in src/main.rs), and waits for no page's word:
/// the dialed node has it among the room's from then on, and hands its own
/// page's movement on to it.
#[test]
fn a_dialed_link_is_the_rooms_before_a_page_says_a_word() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (holder_dir, newcomer_dir) = (Scratch::new("holder"), Scratch::new("newcomer"));
    let mut holder = Node::start(&holder_dir, "the holder");
    let holder_fp = fingerprint(holder.http_port(&holder_dir), "the holder");
    let mut newcomer = Node::start(&newcomer_dir, "the newcomer");
    let newcomer_fp = fingerprint(newcomer.http_port(&newcomer_dir), "the newcomer");
    let failure = |what: &str| -> String {
        format!("{what}\n── the newcomer's node, last lines ──\n{}\n── the holder's node, last lines ──\n{}", tail(&newcomer_dir.log()), tail(&holder_dir.log()))
    };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let mut holder_page = Page::open("the holder's page", &holder_fp).await;
        holder_page.ask(None).await;
        assert!(
            holder_page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(),
            "{}",
            failure("the holder's node did not answer its own page's question")
        );
        // The newcomer's page names the holder, with no link its question
        // could go over yet, and says nothing more.
        let mut newcomer_page = Page::open("the newcomer's page", &newcomer_fp).await;
        newcomer_page.ask(Some((&holder_fp.node_id, format!("127.0.0.1:{}", holder.iroh_port)))).await;
        let connected = |h: &Heard| h.dial_status().is_some_and(|(status, target)| status == "connected" && target == holder_fp.node_id);
        assert!(
            newcomer_page.hear(DIAL_BOUND, connected).await.is_some(),
            "{}",
            failure(&format!("the newcomer's page heard no `connected` for the holder within {DIAL_BOUND:?}. It heard:\n{}", newcomer_page.passed()))
        );
        // The holder's player walks, each tick another one: a node hands the
        // same one on only once.
        let since = Instant::now();
        for step in 0u16.. {
            assert!(
                since.elapsed() < LINK_BOUND,
                "{}",
                failure(&format!("the dial landed, no page said more, and no tick of the holder's page reached the newcomer's within {LINK_BOUND:?}: the holder's node did not learn which room the connection is for"))
            );
            let [high, low] = step.to_be_bytes();
            let tick = [7, high, low, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
            holder_page.tick(&tick);
            if newcomer_page.hear_datagram(POLL).await.is_some_and(|heard| heard[8..] == tick) {
                break;
            }
        }
    });
    holder.must_run(&holder_dir);
    newcomer.must_run(&newcomer_dir);
}

/// A player's computer behind a router that lets nobody in, as far as the
/// network goes: it has dialed the one node it can reach. It is played by the
/// test, says what the test has it say, and keeps what it hears.
struct Behind {
    key: iroh::SecretKey,
    _endpoint: iroh::Endpoint,
    link: iroh::endpoint::Connection,
    heard: mpsc::UnboundedReceiver<Heard>,
    said: u64,
}

impl Behind {
    async fn dial(node: &Node, node_id: &str) -> Self {
        let endpoint = iroh::Endpoint::builder(iroh::endpoint::presets::Minimal).bind().await.expect("an endpoint");
        Self::dial_from(endpoint, node, node_id).await
    }

    /// [`Behind::dial`] from an endpoint of the test's own.
    async fn dial_from(endpoint: iroh::Endpoint, node: &Node, node_id: &str) -> Self {
        let at = iroh::EndpointAddr::new(node_id.parse().expect("a node id")).with_ip_addr(SocketAddr::from(([127, 0, 0, 1], node.iroh_port)));
        let link = endpoint.connect(at, b"ssf").await.expect("the dial lands");
        let (tx, heard) = mpsc::unbounded_channel();
        let accepting = link.clone();
        tokio::spawn(async move {
            // A node opens a stream for each frame.
            while let Ok((_send, mut recv)) = accepting.accept_bi().await {
                let tx = tx.clone();
                tokio::spawn(async move {
                    let frame = recv.read_to_end(1 << 20).await.unwrap_or_default();
                    if let Some(Ok(envelope)) = frame.get(4..).map(serde_json::from_slice) {
                        let _ = tx.send(Heard { own: false, envelope });
                    }
                });
            }
        });
        Self { key: endpoint.secret_key().clone(), _endpoint: endpoint, link, heard, said: 0 }
    }

    fn place(&self) -> u64 {
        place(&self.key.public())
    }

    /// Say which room the link is for, and with whom this computer is linked
    /// there (`say_links` in src/main.rs), which older versions do not.
    async fn says(&mut self, with: Option<&[u64]>) {
        self.says_it_has(with, None).await
    }

    /// [`Behind::says`], and whether this computer has the room (`Links::copy`
    /// in src/main.rs), which older versions do not.
    async fn says_it_has(&mut self, with: Option<&[u64]>, copy: Option<bool>) {
        self.said += 1;
        let payload = match with {
            Some(with) => json!({ "members": [], "links": { "n": self.said, "with": with, "heard": true, "copy": copy } }),
            None => json!({ "members": [] }),
        };
        let payload = serde_json::to_vec(&payload).expect("a payload");
        let envelope = json!({
            "v": 1,
            "room": ROOM,
            "kind": "mesh-join",
            "seq": 0,
            "author": BASE64_STANDARD.encode(self.key.public().as_bytes()),
            "payload": BASE64_STANDARD.encode(&payload),
            "sig": self.signs(&[&sign_bytes("mesh-join", 0, &payload)]),
        });
        self.send(&envelope).await;
    }

    /// Say that the computer `node_id` is in the room too, by its id alone,
    /// as a computer says of those it is linked with (`RosterMember` in
    /// src/main.rs).
    async fn introduces(&mut self, node_id: &str) {
        let payload = serde_json::to_vec(&json!({ "members": [{ "pub": node_id }] })).expect("a payload");
        let envelope = json!({
            "v": 1,
            "room": ROOM,
            "kind": "mesh-join",
            "seq": 0,
            "author": BASE64_STANDARD.encode(self.key.public().as_bytes()),
            "payload": BASE64_STANDARD.encode(&payload),
            "sig": self.signs(&[&sign_bytes("mesh-join", 0, &payload)]),
        });
        self.send(&envelope).await;
    }

    fn signs(&self, bytes: &[&[u8]]) -> String {
        BASE64_STANDARD.encode(self.key.sign(&bytes.concat()).to_bytes())
    }

    /// Send a sync frame that a page at the computer `origin` made, or its node
    /// by itself: this computer, or another one that it hands it on for. The
    /// page signs it, as the game's do, and a node an answer
    /// (`NodeProof` in src/main.rs).
    async fn syncs(&mut self, origin: iroh::PublicKey, by_page: bool, message: SyncMessage) {
        self.said += 1;
        let payload = Message::Sync(message).encode_v1();
        let signed = sign_bytes("ysync", self.said, &payload);
        let mut envelope = json!({
            "v": 1,
            "room": ROOM,
            "kind": "ysync",
            "seq": self.said,
            "author": "",
            "payload": BASE64_STANDARD.encode(&payload),
            "iroh_node_id": origin.to_string(),
        });
        if by_page {
            envelope["author"] = json!(BASE64_STANDARD.encode(self.key.public().as_bytes()));
            envelope["sig"] = json!(self.signs(&[&signed]));
        } else if payload[1] == 1 {
            let at = unix_ms();
            envelope["node_proof"] = json!({ "at": at, "sig": self.signs(&[format!("ssf-node-state:v1\n{at}\n").as_bytes(), &signed]) });
        }
        self.send(&envelope).await;
    }

    async fn send(&self, envelope: &Value) {
        let (mut send, _recv) = self.link.open_bi().await.expect("a stream");
        send.write_all(&framed(envelope)).await.expect("the frame is sent");
        send.finish().expect("the stream ends");
    }

    /// Is this computer told within `bound` that the node is linked with the
    /// one at `place`?
    async fn is_told_of(&mut self, place: u64, bound: Duration) -> bool {
        let told = async {
            loop {
                let heard = self.heard.recv().await.expect("the link stays up");
                let said: Value = serde_json::from_slice(&heard.payload()).unwrap_or_default();
                if heard.kind() == "mesh-join" && said["links"]["with"].as_array().is_some_and(|with| with.contains(&json!(place))) {
                    return;
                }
            }
        };
        tokio::time::timeout(bound, told).await.is_ok()
    }

    /// Does the movement `tick` get to this computer?
    async fn hears(&self, tick: &[u8]) -> bool {
        let heard = async { while !self.link.read_datagram().await.expect("the link stays up").ends_with(tick) {} };
        tokio::time::timeout(Duration::from_millis(500), heard).await.is_ok()
    }
}

/// An endpoint of the test's own on loopback, which offers and takes the game's
/// protocol, and its address.
async fn computer() -> (iroh::Endpoint, SocketAddr) {
    let builder = iroh::Endpoint::builder(iroh::endpoint::presets::Minimal).alpns(vec![b"ssf".to_vec()]);
    let endpoint = builder.bind_addr("127.0.0.1:0").expect("a loopback address").bind().await.expect("an endpoint on loopback");
    let at = *endpoint.bound_sockets().iter().find(|at| at.is_ipv4()).expect("an IPv4 socket");
    (endpoint, at)
}

/// 📞 A dial goes to every address known for a computer, and some are another
/// one's, behind the same router. A node that gets one for somebody else keeps
/// silent, since its answer would end it (src/meant_for.rs). And it answers the
/// others whatever hangs: a dial whose caller went away in the middle of its
/// handshake kept everybody else waiting for half a minute.
#[test]
fn a_node_answers_whoever_means_it_and_at_once() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("answers");
    let mut node = Node::start(&dir, "the node");
    let node_id: iroh::PublicKey = fingerprint(node.http_port(&dir), "the node").node_id.parse().expect("a node id");
    let at = SocketAddr::from((Ipv4Addr::LOCALHOST, node.iroh_port));
    const AT_ONCE: Duration = Duration::from_secs(5);

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let (caller, _) = computer().await;
        let other = |byte: u8| iroh::SecretKey::from_bytes(&[byte; 32]).public();

        // One that says whom it means, and it is not this node.
        let meant = other(1);
        let name = [b"ssf/for/", &meant.as_bytes()[..]].concat();
        let names = iroh::endpoint::ConnectOptions::new().with_additional_alpns(vec![name]);
        let dial = caller.connect_with_opts(iroh::EndpointAddr::new(meant).with_ip_addr(at), b"ssf", names).await.expect("the dial begins");
        assert!(tokio::time::timeout(Duration::from_millis(1500), dial).await.is_err(), "the node answered a dial for another computer");
        // An older version does not say. It is answered, which ends its dial.
        let unsaid = caller.connect(iroh::EndpointAddr::new(other(2)).with_ip_addr(at), b"ssf");
        let ended = tokio::time::timeout(AT_ONCE, unsaid).await.expect("the node answers one that names nobody");
        assert!(ended.is_err(), "it cannot pass for the computer that is meant");

        // The first packet of a dial gets to the node, and nothing after it.
        let way = tokio::net::UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.expect("a socket");
        let (gone, _) = computer().await;
        let to = iroh::EndpointAddr::new(node_id).with_ip_addr(way.local_addr().expect("its address"));
        let hangs = tokio::spawn(async move { gone.connect(to, b"ssf").await.is_ok() });
        let mut packet = [0; 2048];
        let (len, _) = way.recv_from(&mut packet).await.expect("the first packet");
        way.send_to(&packet[..len], at).await.expect("it gets to the node");
        let answer = tokio::time::timeout(AT_ONCE, way.recv_from(&mut packet)).await;
        assert!(answer.is_ok_and(|got| got.is_ok_and(|(_, from)| from == at)), "the node answers it");
        // The next one does not wait for it.
        let next = caller.connect(iroh::EndpointAddr::new(node_id).with_ip_addr(at), b"ssf");
        let link = tokio::time::timeout(AT_ONCE, next).await.expect("the node answers while a dial hangs").expect("the dial lands");
        assert_eq!(link.remote_id(), node_id);
        assert!(!hangs.is_finished(), "the dial that hangs is still at it");
        hangs.abort();
    });
    node.must_run(&dir);
}

/// 📞 A dial sends nothing where its computer cannot be (src/not_there.rs): to
/// this computer's own address, and to one that a link with another computer
/// stands on. Such an attempt lasts as long as one that nobody answers. A
/// computer that has another address beside such a one is dialed there, and
/// once the link is gone its address can be dialed again.
#[test]
fn a_dial_sends_nothing_to_its_own_computer_or_to_one_that_is_linked() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("nowhere");
    let mut node = Node::start(&dir, "the node");
    let node_fp = fingerprint(node.http_port(&dir), "the node");
    let own = SocketAddr::from((Ipv4Addr::LOCALHOST, node.iroh_port));
    /// What the node says of an attempt that sent nothing (`UNSENT` in
    /// src/not_there.rs).
    const UNSENT: &str = "failed: nothing was sent";
    /// One attempt that nobody answers, and a little.
    const ONE_ATTEMPT: Duration = Duration::from_secs(30 + 10);
    let failure = |what: &str| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&dir.log())) };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let other = |byte: u8| iroh::SecretKey::from_bytes(&[byte; 32]).public().to_string();
        let mut page = Page::open("the page", &node_fp).await;
        page.ask(None).await;

        // A computer that is linked with the node in the room. Whatever else
        // gets to its socket is a dial that is not for it: it is counted, and
        // left unanswered as a node leaves it.
        let (linked, linked_at) = computer().await;
        let dials = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        tokio::spawn({
            let (linked, dials) = (linked.clone(), dials.clone());
            async move {
                while let Some(incoming) = linked.accept().await {
                    // Whom it names as the computer it means (src/meant_for.rs).
                    let names = incoming.decrypt().and_then(|first| first.alpns());
                    let meant = names.and_then(|names| names.flatten().find_map(|name| name.as_ref().strip_prefix(b"ssf/for/").map(<[u8]>::to_vec)));
                    let meant = meant.and_then(|id| <[u8; 32]>::try_from(id).ok()).and_then(|id| iroh::PublicKey::from_bytes(&id).ok());
                    dials.lock().unwrap().push(meant.map_or_else(|| "nobody by name".to_string(), |id| id.to_string()));
                    incoming.ignore();
                }
            }
        });
        let came = || dials.lock().unwrap().clone();
        let mut behind = Behind::dial_from(linked, &node, &node_fp.node_id).await;
        behind.says(None).await;
        // It is heard from as a node is, every few seconds (`HEARTBEAT_MAGIC` in
        // src/main.rs): one that falls silent is no longer the room's.
        tokio::spawn({
            let link = behind.link.clone();
            async move {
                while link.send_datagram(b"ssfhb\0".to_vec().into()).is_ok() {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
        });
        // The node has it in the room once it hands the page's movements on to it.
        let since = Instant::now();
        for step in 0u16.. {
            assert!(since.elapsed() < LINK_BOUND, "{}", failure(&format!("the node did not take the computer into the room within {LINK_BOUND:?}")));
            let [high, low] = step.to_be_bytes();
            let tick = [7, high, low, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
            page.tick(&tick);
            if behind.hears(&tick).await {
                break;
            }
        }
        assert_eq!(came(), [""; 0], "nothing but its own link has to do with the linked computer so far");

        // Two computers that are not there: a record names the one at the
        // node's own address, and the other where the linked computer is.
        let (at_home, at_linked) = (other(0x51), other(0x52));
        let status = |h: &Heard, wanted: &str, node_id: &str| h.dial_status().is_some_and(|(status, target)| status == wanted && target == node_id);
        let began = Instant::now();
        for (node_id, at) in [(&at_home, own), (&at_linked, linked_at)] {
            page.ask(Some((node_id, at.to_string()))).await;
            assert!(
                page.hear(LINK_BOUND, |h| h.own && status(h, "dialing", node_id)).await.is_some(),
                "{}",
                failure(&format!("the page was not told that the dial to {} began within {LINK_BOUND:?}. It heard:\n{}", short(node_id), page.passed()))
            );
        }

        // A third one is there, and the page has two addresses for it: the
        // linked computer's, and its own. It is dialed at its own.
        let (there, there_at) = computer().await;
        let there_id = there.id().to_string();
        tokio::spawn(async move {
            while let Some(incoming) = there.accept().await {
                tokio::spawn(async move {
                    if let Ok(link) = incoming.await {
                        link.closed().await;
                    }
                });
            }
        });
        let both = [linked_at.to_string(), there_at.to_string()];
        page.ask_naming(Some((there_id.as_str(), &both[..]))).await;
        assert!(
            page.hear(LINK_BOUND, |h| is_connected(h, &there_id)).await.is_some(),
            "{}",
            failure(&format!("the computer that has an address of its own beside the linked one's was not linked within {LINK_BOUND:?}. The page heard:\n{}", page.passed()))
        );

        // The first attempt of each of the two dials ends as one that nobody
        // answered, after as long, and the log says that nothing was sent.
        let since = Instant::now();
        let unsent = |node_id: &str| dir.text().contains(&format!("to {node_id} {UNSENT}"));
        while !(unsent(&at_home) && unsent(&at_linked)) {
            assert!(since.elapsed() < ONE_ATTEMPT, "{}", failure(&format!("no attempt of the two dials ended with \"{UNSENT}\" within {ONE_ATTEMPT:?}")));
            tokio::time::sleep(POLL).await;
        }
        assert!(began.elapsed() > Duration::from_secs(25), "{}", failure(&format!("an attempt that sent nothing was over {:?} after the dials began: the next dial would begin sooner than it does now", began.elapsed())));
        let log = dir.text();
        for node_id in [&at_home, &at_linked] {
            let ended: Vec<&str> = log.lines().filter(|line| line.contains(&format!("to {node_id} failed: "))).collect();
            assert!(ended.iter().all(|line| line.contains(UNSENT)), "{}", failure(&format!("an attempt of the dial to {} went out: {ended:?}", short(node_id))));
        }
        // Their second attempts have begun by now, and send nothing either.
        tokio::time::sleep(Duration::from_secs(3)).await;
        assert_eq!(came(), [""; 0], "{}", failure("a dial that was not for the linked computer got to its socket"));

        // The link goes, and the address is nobody's: the attempt that had
        // nowhere to go is sent there now, and not when its half a minute is
        // over.
        behind.link.close(0u32.into(), b"gone");
        let since = Instant::now();
        while !came().contains(&at_linked) {
            assert!(
                since.elapsed() < LINK_BOUND,
                "{}",
                failure(&format!("the address of a computer that is no longer linked was not dialed within {LINK_BOUND:?} for the one a record names there. What came: {:?}", came()))
            );
            tokio::time::sleep(POLL).await;
        }
        assert!(!came().contains(&at_home), "{}", failure("the dial that means a computer at the node's own address went to another computer"));
    });
    node.must_run(&dir);
}

/// 📞 A computer that is off is called while a call pays, and then looked for
/// on the DHT (src/calls.rs). There, a page names two computers with every
/// frame, twice a second: one that is off for now, and one that never comes.
/// Neither has an address record on the DHT. The node's times run sixty times
/// as fast (`SSF_CALLS_TEST_SPEED`), so its first quarter of an hour, in which
/// it calls as before, is over before the first call is.
///
/// 1. Each is called once. When nobody answered, no call begins again, however
///    often the page names them: the node says that it looks for them instead.
///    A page that comes to the room then is told so at once, where the game's
///    page would otherwise go on showing them as being dialed. So is a page of
///    another room that named the two while they were being called: that call
///    was not its room's, and it heard nothing of its end. What they are told
///    is `failed` with the mark that no dial stands behind it, which the end
///    of a real call does not carry.
///    🚪 That other room is a private one: its page is handed the room's key and
///    the card of the computer that is off, as an invite carries them. The calls
///    go by the computer, so none begins for this room either, and a knock is for
///    a room. The page says nothing from then on, as one does whose room stands
///    still: the node asks for the knock by its own clock. It asks for none in a
///    third room, just as private, whose page named the computer too and named
///    nobody with its last word.
/// 2. Another computer of the room says that the one that never comes is in
///    the room too. An introduction is not held back: it is dialed.
/// 3. The one that was off starts, and puts its address record on the DHT. The
///    node's next look sees it, and the two are linked: no page of the returning
///    computer names anybody, so the link is that look's. Then the node calls it
///    for the private room as well, whose page named it before and has said
///    nothing since.
#[test]
fn a_computer_that_is_off_is_looked_for_and_called_when_it_is_back() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (node_dir, back_dir) = (Scratch::new("looks"), Scratch::new("back"));
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    // The computer that is off for now. Its id is a real one: its node is
    // started once with no DHT, so that it leaves no record there, and stopped.
    // Its page is in a private room meanwhile, and is handed the computer's
    // card, which the invites to that room carry.
    let private_key = [0x60; 32];
    let mut card: Option<Value> = None;
    let back_id = {
        let mut back = Node::start(&back_dir, "the node that is off");
        let back_fp = fingerprint(back.http_port(&back_dir), "the node that is off");
        if cfg!(feature = "chia-read") {
            card = runtime.block_on(async {
                let mut page = Page::open_in(ELSEWHERE, "the page of the computer that is off", &back_fp).await;
                page.ask(None).await;
                page.hand(&private_key, json!({ "publicRoom": false, "listed": false })).await;
                page.hear(LINK_BOUND, |h| h.kind() == "card").await.and_then(|heard| serde_json::from_slice(&heard.payload()).ok())
            });
            assert!(card.is_some(), "the page of the computer that is off was not handed its card. Its node's log ends:\n{}", tail(&back_dir.log()));
        }
        back_fp.node_id
    };
    let never_id = iroh::SecretKey::from_bytes(&[0x4e; 32]).public().to_string();
    /// How long a call may take that nobody answers: eight attempts, each as
    /// long as the DHT takes to say that it has no record, and the waits
    /// between them.
    const ONE_CALL: Duration = Duration::from_secs(120);
    /// For how long the page goes on naming the two once nobody answered. A
    /// node that called again would begin within one naming.
    const QUIET: Duration = Duration::from_secs(12);
    /// Several turns of the node's clock for the knocks (every half second at
    /// this speed), once it has the room's key and the card.
    const SOME_TURNS: Duration = Duration::from_secs(3);
    /// How long the link may take once the computer has started: its start,
    /// its record, the node's next look (every 4 s at this speed) and a dial.
    const BACK_BOUND: Duration = Duration::from_secs(45);
    let failure = |what: &str| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&node_dir.log())) };

    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());
        // Chia is on in this node, for the knock. The only full node it knows
        // is a socket of this test's, which says nothing.
        let mute = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("a mute full node");
        let full_node = mute.local_addr().expect("its address").to_string();
        let more = [("SSF_CALLS_TEST_SPEED", "60"), ("SSF_NO_CHIA_LANE", "0"), ("SSF_CHIA_PIN_ONLY", "1"), ("SSF_CHIA_PEERS", full_node.as_str())];
        let mut node = Node::start_with(&node_dir, "the node", way_in, &more);
        let node_fp = fingerprint(node.http_port(&node_dir), "the node");
        let named = [back_id.as_str(), never_id.as_str()];
        let status = |h: &Heard, wanted: &str| h.dial_status().is_some_and(|(status, target)| status == wanted && target == back_id);
        let held = |node_id: &str| format!("{node_id} is not called again for now");

        // 1. Named, both are called. The page is told of the call to the one
        // it asks, on the stream its frames go out on.
        let mut page = Page::open("the page", &node_fp).await;
        let began = page.naming(&named, LINK_BOUND, |h| h.own && status(h, "dialing")).await;
        assert!(began.is_some(), "{}", failure(&format!("the page was not told that a call began within {LINK_BOUND:?}. It heard:\n{}", page.passed())));
        // A page of another room names the two while those calls run. They
        // are not its room's: it begins none, and none reports to it.
        let mut elsewhere = Page::open_in(ELSEWHERE, "the page of another room", &node_fp).await;
        elsewhere.ask_naming_all(&named).await;
        let ended = page.naming(&named, ONE_CALL, |h| !h.own && status(h, "failed")).await;
        assert!(ended.is_some(), "{}", failure(&format!("the call did not end within {ONE_CALL:?}. It heard:\n{}", page.passed())));
        assert!(ended.is_some_and(|heard| !heard.not_called() && heard.linked_before().is_none()), "the end of a call that was made, to a computer that was never linked, has no mark");
        // Nobody answered, and the node's first quarter of an hour is over:
        // no call begins again, and the node says so, once for each.
        let since = Instant::now();
        loop {
            let again = page.naming(&named, Duration::from_secs(1), |h| h.own && status(h, "dialing")).await;
            assert!(again.is_none(), "{}", failure("the computer that is off was called again when its call had gone unanswered"));
            let log = node_dir.text();
            let said = named.map(|node_id| log.matches(&held(node_id)).count());
            if said == [1, 1] && since.elapsed() >= QUIET {
                break;
            }
            assert!(said.iter().all(|times| *times <= 1), "{}", failure(&format!("the node said {said:?} times that it calls them no more")));
            assert!(since.elapsed() < ONE_CALL, "{}", failure(&format!("the node did not say of both that it calls them no more: {said:?}")));
        }
        node.must_run(&node_dir);

        // The page of the other room heard nothing of those calls, and the
        // game's page counts a computer as being dialed until it is told
        // otherwise. It names the two again: no dial begins, so none reports,
        // and it is told that nobody answers, once for each, on the stream
        // its frame went out on. So is a page that comes to the room now, at
        // its first naming.
        let mut late_page = Page::open("the late page", &node_fp).await;
        for page in [&mut elsewhere, &mut late_page] {
            page.ask_naming_all(&named).await;
            let mut told = std::collections::BTreeSet::new();
            while told.len() < named.len() {
                let heard = page.hear(LINK_BOUND, |h| h.own && h.dial_status().is_some_and(|(status, _)| status == "failed")).await;
                assert!(heard.as_ref().is_none_or(Heard::not_called), "{}", failure(&format!("{} was told of a dial that failed, and none was made: {:?}", page.who, heard.map(|h| h.line()))));
                let of = heard.and_then(|h| h.dial_status()).map(|(_, target)| target);
                assert!(of.is_some(), "{}", failure(&format!("{} was told of {told:?} alone within {LINK_BOUND:?}. It heard:\n{}", page.who, page.passed())));
                told.extend(of);
            }
            assert_eq!(told, named.iter().map(|node_id| node_id.to_string()).collect(), "the two that {} named", page.who);
            let again = page.naming(&named, SECOND_WORD, |h| h.dial_status().is_some()).await;
            assert!(again.is_none(), "{}", failure(&format!("{} was told a second time: {:?}", page.who, again.map(|h| h.line()))));
        }
        late_page.leave();

        // 🚪 No call was made for the rooms that follow, and none begins: the
        // node asks for the knock by its own clock, which turns twice a second
        // here. This build only reads the chain, so what it says is that it
        // cannot write one, and it says so once for each room.
        // The pages stay open to the end of the test: a computer is looked for
        // by the room it was named in last, and not for long where that is
        // closed.
        let mut others = Vec::new();
        if let Some(card) = card {
            let knock = |room: &str| format!("ChiaHub rung-6: {back_id} unreachable by every path — a knock through the chain for room {room} would reach it");
            let asked = || [NEXT_DOOR, ELSEWHERE, ROOM].map(|room| node_dir.text().matches(&knock(room)).count());
            let invite = json!({ "publicRoom": null, "memberCards": [card], "passPrivate": true, "listed": false });

            // A page of a private room named the two, and its last word names
            // nobody. It is handed the room's key, and the card of the computer
            // that is off: the room wants no link with it.
            let mut next_door = Page::open_in(NEXT_DOOR, "the page next door", &node_fp).await;
            next_door.ask_naming_all(&named).await;
            next_door.ask(None).await;
            for _ in 0..2 {
                assert!(next_door.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(), "{}", failure("the node did not answer the page next door"));
            }
            next_door.hand(&[0x61; 32], invite.clone()).await;
            tokio::time::sleep(SOME_TURNS).await;
            assert_eq!(asked(), [0; 3], "{}", failure("a knock was asked for in a room whose page names nobody"));

            // The other room is a private one as well. Its page named the two
            // before, is handed the key and the card, and says nothing after.
            // A second page of the room comes and names nobody, as one may that
            // knows less of the room: what the first one named stands. That one
            // is told no more than it was.
            let mut second = Page::open_in(ELSEWHERE, "a second page of the private room", &node_fp).await;
            second.ask(None).await;
            assert!(second.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(), "{}", failure("the node did not answer the second page"));
            elsewhere.hand(&private_key, invite).await;
            node.says(&node_dir, &knock(ELSEWHERE), LINK_BOUND);
            let told = elsewhere.hear(QUIET, |h| h.dial_status().is_some()).await;
            assert!(told.is_none(), "{}", failure(&format!("the page of the private room was told of a call to the computer that is off: {:?}", told.map(|h| h.line()))));
            assert_eq!(
                asked(),
                [0, 1, 0],
                "{}",
                failure("whether the knock on the computer that is off was asked for in the room next door, in the private one, and in the room it was called for, whose key the node does not have")
            );
            others.extend([next_door, second]);
        }

        // 2. A computer of the room says that the one that never comes is in
        // the room: that is dialed, whatever its last call came to.
        let mut friend = Behind::dial(&node, &node_fp.node_id).await;
        friend.says(None).await;
        friend.introduces(&never_id).await;
        node.says(&node_dir, &format!("Peer {never_id} is in the room too: mesh-upgrade dial"), LINK_BOUND);
        drop(friend);

        // 3. The computer that was off is back, on the DHT now. Its node has
        // no page, and names nobody.
        let mut back = Node::start_on(&back_dir, "the node that is back", way_in);
        let linked = page.naming(&named, BACK_BOUND, |h| !h.own && status(h, "connected")).await;
        assert!(
            linked.is_some(),
            "{}\n── the node that is back, last lines ──\n{}",
            failure(&format!("the page heard of no link with the computer that is back within {BACK_BOUND:?}. It heard:\n{}", page.passed())),
            tail(&back_dir.log())
        );
        let log = node_dir.text();
        assert!(log.contains(&format!("{back_id} has an address record on the DHT where it had none: it is called")), "{}", failure("the node did not say that it saw the record"));
        assert_eq!(log.matches(&held(&back_id)).count(), 1, "{}", failure("said once, when the calls ended"));
        let there_too = elsewhere.hear(LINK_BOUND, |h| !h.own && status(h, "connected")).await;
        assert!(there_too.is_some(), "{}", failure("the computer that is back was not called for the private room, whose page named it before"));
        others.push(elsewhere);
        others.into_iter().for_each(Page::leave);
        node.must_run(&node_dir);
        back.must_run(&back_dir);
    });
}

/// How long after an hour of `every_ms` began the computers `a` and `b` call
/// each other, in milliseconds: worked out here once more, as the other
/// computer of a pair works it out for itself (src/calls.rs `minute_of`). A
/// node that came to another moment would call when nobody else does.
fn their_moment(a: &str, b: &str, every_ms: u64) -> u64 {
    let key = |node_id: &str| *node_id.parse::<iroh::PublicKey>().expect("a node id").as_bytes();
    let (a, b) = (key(a), key(b));
    let (first, second) = if a <= b { (a, b) } else { (b, a) };
    let mut hasher = blake3::Hasher::new_derive_key("StarStationFurlong 2026-12-29 the moment at which two computers call each other v1");
    hasher.update(&first);
    hasher.update(&second);
    let word: [u8; 8] = hasher.finalize().as_bytes()[..8].try_into().expect("eight bytes");
    u64::from_le_bytes(word) % every_ms
}

/// 📞 Two computers that are both on and only look for each other dial each
/// other at one moment of every hour, which both work out from their two ids
/// and the clock (src/calls.rs `minute_of`, `call_at_their_minute` in
/// src/main.rs): a router that lets nobody in lets the other in only while
/// its own computer dials. There, the node's times run sixty times as fast,
/// so that the hour is a minute, and the test plays two computers that refuse
/// every dial and note when each came. One has its address record on the DHT,
/// as a computer has that is on. The other has none, as one that has been off
/// for long.
///
/// 1. A page names both, each at its address, and says nothing after, as one
///    does whose room stands still. It stays open. Each is called once, and the
///    page hears that nobody answered.
/// 2. The moment of the node and the one with a record comes, by the test's
///    own reckoning from the two ids. The node dials it then, and not before:
///    a try of three attempts and no whole call, since a record says only
///    that its computer was on. Its log says why. The page hears nothing of
///    it: it would show a failed dial once an hour, with advice on routers.
/// 3. The moment of the node and the one without a record passes, and nothing
///    is dialed.
/// 4. The page goes on saying nothing, and the node's looks for the two stop,
///    as they do two hours after a computer was last named. From then on the
///    node owes each a call for when it is named again. The moment of the one
///    with a record keeps coming, and brings a try every time and never that
///    call: in a room that stands still, a whole call an hour to a computer
///    that went off days ago would be the endless calls once more.
#[test]
fn a_computer_that_is_on_is_tried_at_the_moment_that_the_two_have_in_common() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("moment");
    /// The node's hour, at sixty times the speed.
    const EVERY: Duration = Duration::from_secs(60);
    /// How long the first call may take: eight attempts with their waits.
    const ONE_CALL: Duration = Duration::from_secs(75);
    /// How long after its moment the dial may come: the node's turn, which is
    /// twenty times a second here, a look at the record on this computer's own
    /// DHT, and the dial. The rest is room for a slow runner.
    const LATE: Duration = Duration::from_secs(6);
    /// And how long before it, by the clock that the test and the node share.
    const EARLY: Duration = Duration::from_millis(100);
    /// How many attempts a try has (`TRY_ATTEMPTS` in src/calls.rs).
    const TRY: usize = 3;
    /// How long a try takes that is refused at once: the waits between its
    /// attempts, and room for a slow runner. A whole call would have brought
    /// its fourth attempt by then.
    const TRY_TAKES: Duration = Duration::from_secs(5);
    /// How long after a computer was last named the looks for it stop where a
    /// page has the room open (`kept_for` in src/calls.rs, two hours), at
    /// sixty times the speed. And how long after that the next turn of the
    /// looks has come for sure, which is the one that leaves the call owed.
    const LOOKS_STOP: Duration = Duration::from_secs(120);
    const A_TURN: Duration = Duration::from_secs(10);
    let failure = |what: &str| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&dir.log())) };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());
        // A computer that refuses every dial, and notes when each came.
        let played = || async {
            let (endpoint, at) = computer().await;
            let key = endpoint.secret_key().clone();
            let dials = std::sync::Arc::new(std::sync::Mutex::new(Vec::<u64>::new()));
            let noted = dials.clone();
            tokio::spawn(async move {
                while let Some(incoming) = endpoint.accept().await {
                    noted.lock().unwrap().push(unix_ms());
                    incoming.refuse();
                }
            });
            (key, at, dials)
        };
        let ((on_key, on_at, on), (off_key, off_at, off)) = (played().await, played().await);
        let (on_id, off_id) = (on_key.public().to_string(), off_key.public().to_string());
        // The address record of the one that is on, as a computer puts it on
        // the DHT (iroh-mainline-address-lookup): signed by its key, numbered
        // with the time of its signing.
        let record = {
            let info = iroh::endpoint_info::EndpointInfo::from_parts(on_key.public(), iroh::endpoint_info::EndpointData::from_iter([iroh::TransportAddr::Ip(on_at)]));
            let packet = info.to_pkarr_signed_packet(&on_key, 30).expect("a record");
            let signer = n0_mainline::SigningKey::from_bytes(&on_key.to_bytes());
            n0_mainline::MutableItem::new(&signer, packet.encoded_packet(), unix_ms() as i64 * 1_000, None)
        };
        let mut client = n0_mainline::DhtBuilder::default();
        client.bootstrap(&dht.bootstrap);
        client.build().expect("a DHT client").put_mutable(record, None).await.expect("the record of the computer that is on");

        let mut node = Node::start_with(&dir, "the node", way_in, &[("SSF_CALLS_TEST_SPEED", "60")]);
        let node_fp = fingerprint(node.http_port(&dir), "the node");
        let named = [(on_id.as_str(), on_at.to_string()), (off_id.as_str(), off_at.to_string())];

        // 1. Named, both are called, and nobody answers. The page hears of
        // each, on a stream that the node opened, and says no word after its
        // first: what it named stands for as long as it has the room open.
        let mut page = Page::open("the page", &node_fp).await;
        page.ask_naming_each(&named).await;
        let named_at = unix_ms();
        let mut ended = std::collections::BTreeSet::new();
        while ended.len() < named.len() {
            let heard = page.hear(ONE_CALL, |h| !h.own && h.dial_status().is_some_and(|(status, _)| status == "failed")).await;
            let of = heard.and_then(|h| h.dial_status()).map(|(_, target)| target);
            assert!(of.is_some(), "{}", failure(&format!("the page heard the end of {ended:?} alone within {ONE_CALL:?}. It heard:\n{}", page.passed())));
            ended.extend(of);
        }
        // From here on no call runs, and a moment that comes is the node's to
        // see to. (One that came while a call ran was that call's.)
        let quiet = unix_ms();
        let (on_before, off_before) = (on.lock().unwrap().len(), off.lock().unwrap().len());
        assert!(on_before >= 8 && off_before >= 8, "{}", failure(&format!("a whole call is eight attempts, and {on_before} and {off_before} came")));

        // 2. The page says nothing. The next moment of the node and the
        // computer that is on, by the test's reckoning, and what came to that
        // computer by then.
        let every = EVERY.as_millis() as u64;
        let next_moment = |node_id: &str| {
            let after = their_moment(&node_fp.node_id, node_id, every);
            (quiet.saturating_sub(after) / every + 1) * every + after
        };
        let (on_moment, off_moment) = (next_moment(&on_id), next_moment(&off_id));
        assert_eq!(their_moment(&node_fp.node_id, &on_id, every), their_moment(&on_id, &node_fp.node_id, every), "whichever of the two asks");
        let late = LATE.as_millis() as u64;
        while unix_ms() < on_moment + late {
            node.must_run(&dir);
            tokio::time::sleep(POLL).await;
        }
        let on_dials: Vec<u64> = on.lock().unwrap()[on_before..].to_vec();
        let about = |dials: &[u64], moment: u64| dials.iter().map(|at| format!("{:+} ms", *at as i64 - moment as i64)).collect::<Vec<_>>().join(", ");
        let first = on_dials.first().copied();
        assert!(
            first.is_some_and(|first| first + EARLY.as_millis() as u64 >= on_moment && first <= on_moment + late),
            "{}",
            failure(&format!(
                "the computer that is on was not dialed at the moment that it and the node have in common, {} ms after its first call ended. Its dials since then, from that moment: [{}]",
                on_moment - quiet,
                about(&on_dials, on_moment)
            ))
        );
        assert!((TRY..8).contains(&on_dials.len()), "{}", failure(&format!("a try is {TRY} attempts and a whole call eight. These came, from the moment: [{}]", about(&on_dials, on_moment))));
        println!("the computer that is on was dialed {} after the moment, which came {} ms after its first call ended", about(&on_dials, on_moment), on_moment - quiet);
        let said = format!("{on_id} is tried for room {ROOM} at the moment of every 1 min that it and this computer have in common, with {TRY} attempts: its address record is on the DHT");
        assert_eq!(dir.text().matches(&said).count(), 1, "{}", failure("the node says once why it tries the computer that is on"));
        // The page hears nothing of the try, though the room has no link at
        // all: not that it began, and not that nobody answered. It would show
        // a dial that gave up and tell the player to look at their router,
        // once an hour, for a computer that as a rule is off.
        let of_a_dial = |h: &Heard| !h.own && h.dial_status().is_some();
        let told = page.hear(TRY_TAKES, of_a_dial).await;
        assert!(told.is_none(), "{}", failure(&format!("the page was told of the try: {}. Before that it heard:\n{}", told.map(|heard| heard.line()).unwrap_or_default(), page.passed())));

        // 3. The moment of the node and the computer with no record: nothing
        // came to it, then or since its first call.
        while unix_ms() < off_moment + late {
            node.must_run(&dir);
            tokio::time::sleep(POLL).await;
        }
        let off_dials: Vec<u64> = off.lock().unwrap()[off_before..].to_vec();
        assert!(
            off_dials.is_empty(),
            "{}",
            failure(&format!("the computer with no record on the DHT was dialed. Its dials, from the moment that it and the node have in common: [{}]", about(&off_dials, off_moment)))
        );

        // 4. The looks have stopped, and the moment of the computer that is on
        // comes once more. Every moment since its first call brought it one
        // try, this one too, and nothing came between them.
        let stopped = named_at + (LOOKS_STOP + A_TURN).as_millis() as u64;
        let moments: Vec<u64> = (0..).map(|hour| on_moment + hour * every).take_while(|moment| *moment < stopped + every).collect();
        let last = *moments.last().expect("the first moment");
        let try_takes = TRY_TAKES.as_millis() as u64;
        while unix_ms() < last + late + try_takes {
            node.must_run(&dir);
            tokio::time::sleep(POLL).await;
        }
        assert!(last >= stopped, "the last moment came after the looks had stopped: {moments:?}, {stopped}");
        let on_dials: Vec<u64> = on.lock().unwrap()[on_before..].to_vec();
        for (hour, moment) in moments.iter().enumerate() {
            let its: Vec<u64> = on_dials.iter().copied().filter(|at| at + EARLY.as_millis() as u64 >= *moment && *at < moment + every - EARLY.as_millis() as u64).collect();
            assert!(
                its.len() == TRY && its.iter().all(|at| *at <= moment + late + try_takes),
                "{}",
                failure(&format!(
                    "moment {hour} of the computer that is on, {} ms after it was named, brought no try of {TRY} attempts. Its dials, from that moment: [{}]",
                    moment - named_at,
                    about(&its, *moment)
                ))
            );
        }
        let log = dir.text();
        assert_eq!(log.matches(&said).count(), moments.len(), "{}", failure(&format!("the node says at each of the {} moments why it tries the computer that is on", moments.len())));
        let off_dials: Vec<u64> = off.lock().unwrap()[off_before..].to_vec();
        assert!(off_dials.is_empty(), "{}", failure(&format!("the computer with no record on the DHT was dialed, {} times since its first call", off_dials.len())));
        for begun in ["is called for room", "is tried for room"] {
            assert!(!log.contains(&format!("{off_id} {begun}")), "{}", failure("the node says that it dials the computer with no record"));
        }
        assert!(!log.contains(&format!("{on_id} is called for room")), "{}", failure("the node says that it calls the computer that is on, which it only tries"));
        // And the page has heard of none of the tries.
        let told = page.hear(POLL, of_a_dial).await;
        assert!(told.is_none(), "{}", failure(&format!("the page was told of a try: {}. Before that it heard:\n{}", told.map(|heard| heard.line()).unwrap_or_default(), page.passed())));
        page.leave();
        node.must_run(&dir);
    });
}

/// 📞 A node calls whoever answered the last time by itself, with no word from a
/// page (`mesh_maintenance_loop` in src/main.rs): a page sends nothing for as
/// long as nothing in its room changes, which can be for hours, and is not told
/// that a link is lost. There, the node has no DHT, so that no look begins a
/// call, and the test plays two computers. They say nothing on the links they
/// take, as one does that has gone off, and the node drops each as silent.
///
/// 1. One takes every dial. Pages of three rooms name it, and each hears that it
///    is linked there. The first of them says then that it knows of nobody, and
///    from then on none says a word. The node dials the computer again for the two
///    rooms whose pages want it, first for the one that the player came into last,
///    and these hear of the new links. For the room whose page's last word names
///    nobody it does not.
/// 2. The other takes the first dial and refuses every later one. It is called
///    once more, by a whole call, and its room's page is told of the end: nobody
///    answered, and the two were linked before. After that it is not called.
/// 3. The first one has taken those calls too, and said nothing on the links. When
///    three of them in a row did not last in a room (`SHORT_LINKS` in
///    src/main.rs), the node rests before it calls again for that room.
#[test]
fn a_computer_that_answered_is_called_again_without_a_word_from_a_page() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("answered");
    let mut node = Node::start(&dir, "the node");
    let node_fp = fingerprint(node.http_port(&dir), "the node");
    /// The room of the second computer.
    const UPSTAIRS: &str = "home-dial-landed-upstairs";
    /// What is noted for a dial that was refused, in place of its room.
    const REFUSED: &str = "refused";
    /// How long the node may take to drop the silent links and dial again: a beat
    /// more for each of the two rooms, since a computer is dialed for one room at
    /// a time. The rest is room for a slow runner.
    const AGAIN_BOUND: Duration = Duration::from_secs(SILENT_BOUND.as_secs() + 2 * 5 + 27);
    /// Two beats of the node and a little: one that called again would begin at
    /// the next.
    const QUIET: Duration = Duration::from_secs(12);
    let failure = |what: &str| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&dir.log())) };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        // A computer that takes so many dials and refuses the rest. It notes the
        // room each is for, which the node names by itself (`name_the_room` in
        // src/main.rs).
        let played = |takes: usize| async move {
            let (endpoint, at) = computer().await;
            let node_id = endpoint.id().to_string();
            let dials = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
            let noted = dials.clone();
            tokio::spawn(async move {
                let mut taken = 0;
                while let Some(incoming) = endpoint.accept().await {
                    if taken == takes {
                        noted.lock().unwrap().push(REFUSED.to_string());
                        incoming.refuse();
                        continue;
                    }
                    taken += 1;
                    let noted = noted.clone();
                    tokio::spawn(async move {
                        let link = incoming.await.expect("a handshake");
                        let (_send, mut recv) = link.accept_bi().await.expect("the node's first frame");
                        let frame = recv.read_to_end(1 << 20).await.expect("the whole of it");
                        let envelope: Value = serde_json::from_slice(&frame[4..]).expect("an envelope");
                        noted.lock().unwrap().push(envelope["room"].as_str().unwrap_or_default().to_string());
                        link.closed().await;
                    });
                }
            });
            (node_id, at.to_string(), dials)
        };
        let (always_id, always_at, always) = played(usize::MAX).await;
        let (once_id, once_at, once) = played(1).await;
        let of = |dials: &std::sync::Mutex<Vec<String>>, room: &str| dials.lock().unwrap().iter().filter(|noted| *noted == room).count();

        // Each page names one of the two, once, and hears that it is linked.
        let mut pages = Vec::new();
        for (room, who, node_id, at) in [
            (NEXT_DOOR, "the page next door", &always_id, &always_at),
            (ROOM, "the page", &always_id, &always_at),
            (ELSEWHERE, "the page of another room", &always_id, &always_at),
            (UPSTAIRS, "the page upstairs", &once_id, &once_at),
        ] {
            let mut page = Page::open_in(room, who, &node_fp).await;
            page.ask(Some((node_id, at.clone()))).await;
            assert!(
                page.hear(DIAL_BOUND, |h| !h.own && is_connected(h, node_id)).await.is_some(),
                "{}",
                failure(&format!("{who} heard of no link within {DIAL_BOUND:?}. It heard:\n{}", page.passed()))
            );
            pages.push(page);
        }
        let [next_door, page, elsewhere, upstairs] = &mut pages[..] else { panic!("four pages") };
        // And the first one's last word names nobody.
        next_door.ask(None).await;
        // The player came into the second room last, by the numbers of the rooms'
        // caps, and has the third one open in the background.
        page.clock += 60_000;
        page.hand_cap(&[0x5f; 32], false).await;
        elsewhere.hand_cap(&[0x60; 32], false).await;

        // 1. The links are dropped as silent, and the node dials again where a
        // page wants the computer.
        let since = Instant::now();
        while of(&always, ROOM) < 2 || of(&always, ELSEWHERE) < 2 {
            node.must_run(&dir);
            assert!(since.elapsed() < AGAIN_BOUND, "{}", failure(&format!("the computer was not dialed again for both rooms within {AGAIN_BOUND:?}: {:?}", always.lock().unwrap())));
            tokio::time::sleep(POLL).await;
        }
        if cfg!(feature = "chia-read") {
            let again: Vec<String> = always.lock().unwrap().iter().skip(3).cloned().collect();
            assert_eq!(again, [ROOM, ELSEWHERE], "{}", failure("the room that the player came into last comes first"));
        }
        for page in [page, elsewhere] {
            assert!(
                page.hear(LINK_BOUND, |h| !h.own && is_connected(h, &always_id)).await.is_some(),
                "{}",
                failure(&format!("{} heard nothing of the new link within {LINK_BOUND:?}. It heard:\n{}", page.who, page.passed()))
            );
        }
        // Its link in the third room was made first, and lost first.
        assert_eq!(of(&always, NEXT_DOOR), 1, "{}", failure("the computer was dialed again for a room whose page's last word names nobody"));

        // 2. The other refuses the attempts of the call that its lost link brings.
        let ended = upstairs.hear(AGAIN_BOUND + GIVE_UP_BOUND, |h| !h.own && h.dial_status().is_some_and(|(status, target)| status == "failed" && target == once_id)).await;
        assert!(ended.is_some(), "{}", failure(&format!("the page upstairs was not told that nobody answered. It heard:\n{}", upstairs.passed())));
        assert!(ended.is_some_and(|heard| heard.linked_before() == Some(1) && !heard.not_called()), "a dial that failed, to a computer that was linked once before");
        let refused = of(&once, REFUSED);
        assert!(refused >= 8, "{}", failure(&format!("a whole call is eight attempts, and {refused} came")));
        let more = upstairs.hear(QUIET, |h| h.dial_status().is_some()).await;
        assert!(more.is_none(), "{}", failure(&format!("the computer was called again when a call had gone unanswered: {:?}", more.map(|h| h.line()))));
        assert_eq!((of(&once, UPSTAIRS), of(&once, REFUSED)), (1, refused), "{}", failure("the dials to the one that answered once"));
        assert_eq!(dir.text().matches(&format!("{once_id} answered before and is not linked in room {UPSTAIRS}")).count(), 1, "{}", failure("the node says that it calls the computer, once"));

        // 3. The page's call and two of the node's own: each of the three links is
        // dropped as silent, and no fourth call follows.
        let lost = |room: &str| dir.text().lines().filter(|line| line.contains(&format!("{PRUNE} {always_id} ")) && line.ends_with(&format!(" in room {room}"))).count();
        let since = Instant::now();
        while lost(ROOM) < 3 || lost(ELSEWHERE) < 3 {
            node.must_run(&dir);
            assert!(since.elapsed() < 3 * AGAIN_BOUND, "{}", failure(&format!("the links with the computer that is silent on each: {:?}", always.lock().unwrap())));
            tokio::time::sleep(POLL).await;
        }
        tokio::time::sleep(QUIET).await;
        assert_eq!((of(&always, ROOM), of(&always, ELSEWHERE)), (3, 3), "{}", failure("the computer that is silent on every link is called without end"));
        assert_eq!(of(&always, NEXT_DOOR), 1, "{}", failure("the computer was dialed again for a room whose page's last word names nobody"));
        pages.into_iter().for_each(Page::leave);
    });
    node.must_run(&dir);
}

/// 📞 Two friends' computers that have lost each other call each other at about
/// the same time, and one of the two calls makes the link. The other's page was
/// told that a dial began, and hears of the link all the same (`report_unasked`
/// in src/main.rs): where that came during one of the first attempts, so that the
/// next is not made, and where it came during the last, which then counts as no
/// call that nobody answered and does not go on to the chain.
#[test]
fn a_page_is_told_of_the_link_where_the_computer_it_named_dialed_first() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("crossed");
    let mut node = Node::start(&dir, "the node");
    let fp = fingerprint(node.http_port(&dir), "the node");
    let failure = |what: &str| -> String { format!("{what}\n── the node, last lines ──\n{}", tail(&dir.log())) };

    /// A computer that refuses the node's attempts. While the one numbered `nth`
    /// waits for its answer it dials the node itself, and is linked before it
    /// refuses that one too.
    async fn dials_back(endpoint: iroh::Endpoint, nth: usize, node: &Node, node_id: &str) -> Behind {
        for _ in 1..nth {
            endpoint.accept().await.expect("an attempt of the node's").refuse();
        }
        let waits = endpoint.accept().await.expect("an attempt of the node's");
        let mut link = Behind::dial_from(endpoint, node, node_id).await;
        link.says(None).await;
        // The node says something of the room to those that are linked in it.
        link.heard.recv().await.expect("the node's first word");
        waits.refuse();
        link
    }

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let ((early, early_at), (late, late_at)) = (computer().await, computer().await);
        let (early_id, late_id) = (early.id().to_string(), late.id().to_string());
        let mut page = Page::open("the page", &fp).await;
        for (node_id, at) in [(&early_id, early_at), (&late_id, late_at)] {
            page.ask(Some((node_id, at.to_string()))).await;
        }
        let both = async { tokio::join!(dials_back(early, 3, &node, &fp.node_id), dials_back(late, 8, &node, &fp.node_id)) };
        let _links = tokio::time::timeout(GIVE_UP_BOUND, both).await.unwrap_or_else(|_| panic!("{}", failure("the node did not make eight attempts")));
        for (node_id, came) in [(&early_id, "during the third attempt"), (&late_id, "during the last")] {
            assert!(
                page.hear(LINK_BOUND, |h| is_connected(h, node_id)).await.is_some(),
                "{}",
                failure(&format!("the page was not told of the link that came {came}. It heard:\n{}", page.passed()))
            );
        }
        page.leave();
    });
    assert!(!dir.text().contains(SECURED), "{}", failure("no dial of the node's landed"));
    assert!(!dir.text().contains("unreachable by every direct path"), "{}", failure("a dial went on to the chain though the two were linked"));
    node.must_run(&dir);
}

/// What the signature on a frame of the room is over (src/network/signBytes.ts).
fn sign_bytes(kind: &str, seq: u64, payload: &[u8]) -> [u8; 32] {
    *blake3::hash(&[format!("ssf-env:v1\n1\n{ROOM}\n{kind}\n{seq}\n").as_bytes(), payload].concat()).as_bytes()
}

/// Where a computer stands on the circle of a room's (`place` in src/main.rs).
fn place(node: &iroh::PublicKey) -> u64 {
    u64::from_be_bytes(node.as_bytes()[..8].try_into().expect("eight bytes"))
}

/// 🤝 Ten players are in a room behind routers that let nobody in, and all that
/// they can reach is one computer. It hands on what one of them does to all
/// the others. Where they are linked with each other too, it leaves the most
/// of that to them: eight is the most it hands on to (`choose_neighbors` in
/// src/main.rs).
#[test]
fn a_computer_hands_on_to_everybody_who_has_nobody_else() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("reachable");
    let mut node = Node::start(&dir, "the reachable computer's node");
    let node_id = fingerprint(node.http_port(&dir), "the reachable computer's node").node_id;

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let mut others = Vec::new();
        for _ in 0..10 {
            others.push(Behind::dial(&node, &node_id).await);
        }
        let the_node = place(&node_id.parse().expect("a node id"));
        let all: Vec<u64> = others.iter().map(Behind::place).chain([the_node]).collect();
        let mut step = 0u16;
        // How many hear what the first one does, once `enough` do, within
        // `bound`: each movement is another one, as it is handed on only once.
        let mut hear_it = async |others: &[Behind], bound: Duration, enough: &dyn Fn(usize) -> bool| {
            let since = Instant::now();
            loop {
                step += 1;
                let [high, low] = step.to_be_bytes();
                let tick = [7, high, low, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
                others[0].link.send_datagram([&[15, 1, 2, 3, 4, 5, 6, 7, 8], &tick[..]].concat().into()).expect("a datagram");
                let heard = n0_future::join_all(others[1..].iter().map(|other| other.hears(&tick))).await;
                let many = heard.into_iter().filter(|heard| *heard).count();
                if enough(many) || since.elapsed() > bound {
                    return many;
                }
            }
        };

        // As long as a link is new, and nothing is known of who is at its end.
        for other in &mut others {
            other.says(None).await;
        }
        assert_eq!(hear_it(&others, LINK_BOUND, &|many| many == 9).await, 9, "{}", tail(&dir.log()));
        // They are all linked with each other,
        for other in &mut others {
            other.says(Some(&all)).await;
        }
        let many = hear_it(&others, Duration::from_secs(5), &|many| many <= 8).await;
        assert!(many <= 8, "{many} of 9 hear it from the node\n{}", tail(&dir.log()));
        // and then they have the node alone.
        for other in &mut others {
            other.says(Some(&[the_node])).await;
        }
        assert_eq!(hear_it(&others, LINK_BOUND, &|many| many == 9).await, 9, "{}", tail(&dir.log()));

        // The node says with whom it is linked itself, to one that comes and
        // to those that were there.
        let mut late = Behind::dial(&node, &node_id).await;
        late.says(None).await;
        assert!(late.is_told_of(others[0].place(), LINK_BOUND).await, "{}", tail(&dir.log()));
        assert!(others[0].is_told_of(late.place(), LINK_BOUND).await, "{}", tail(&dir.log()));
        node.must_run(&dir);
    });
}

/// A change to the room: a thing of this name is in it now.
fn a_thing(name: &str) -> Vec<u8> {
    use yrs::{Map, Transact};
    let doc = yrs::Doc::new();
    let things = doc.get_or_insert_map("things");
    things.insert(&mut doc.transact_mut(), name, true);
    whole(&doc)
}

/// The question for all of the room's state.
fn all_of_it() -> SyncMessage {
    SyncMessage::SyncStep1(yrs::StateVector::default())
}

/// What a sync frame says, in words: whether a page made it or a node by
/// itself, and the things that are in what it tells of the room.
fn in_words(heard: &Heard) -> Option<String> {
    use yrs::{Map, ReadTxn, Transact, Update};
    if heard.kind() != "ysync" {
        return None;
    }
    let who = if heard.envelope["author"] == "" { "a node" } else { "a page" };
    let (does, update) = match Message::decode_v1(&heard.payload()) {
        Ok(Message::Sync(SyncMessage::SyncStep1(_))) => return Some(format!("{who} asks")),
        Ok(Message::Sync(SyncMessage::SyncStep2(update))) => ("answers", update),
        Ok(Message::Sync(SyncMessage::Update(update))) => ("says", update),
        _ => return None,
    };
    let doc = yrs::Doc::new();
    doc.transact_mut().apply_update(Update::decode_v1(&update).ok()?).ok()?;
    let txn = doc.transact();
    let mut things: Vec<&str> = [("roomInfo", "the room"), ("coHostNodes", "a holder")]
        .into_iter()
        .filter(|(map, _)| txn.get_map(*map).is_some_and(|map| map.len(&txn) > 0))
        .map(|(_, thing)| thing)
        .collect();
    let map = txn.get_map("things");
    things.extend(map.iter().flat_map(|map| map.keys(&txn)));
    things.sort_unstable();
    Some(format!("{who} {does} {}", if things.is_empty() { "nothing".to_string() } else { things.join(", ") }))
}

/// What each of them hears of the room now, in words and in the order of the
/// alphabet: all that comes until they have heard `frames` between them, and
/// for a little longer, so that what should not come is seen too. A page's own
/// questions are answered on its own stream: that is left out.
async fn all_that_they_hear<const N: usize>(mut ears: [&mut mpsc::UnboundedReceiver<Heard>; N], frames: usize) -> [String; N] {
    let mut words: [Vec<String>; N] = std::array::from_fn(|_| Vec::new());
    let (since, mut enough_since) = (Instant::now(), None);
    loop {
        for (ear, words) in ears.iter_mut().zip(&mut words) {
            while let Ok(heard) = ear.try_recv() {
                words.extend(in_words(&heard).filter(|_| !heard.own));
            }
        }
        if words.iter().map(Vec::len).sum::<usize>() >= frames {
            enough_since.get_or_insert_with(Instant::now);
        }
        if since.elapsed() > LINK_BOUND || enough_since.is_some_and(|since| since.elapsed() > Duration::from_millis(400)) {
            return words.map(|mut words| {
                words.sort();
                words.join("; ")
            });
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// 🤝 What the players of a room say to each other of its state goes to those
/// that it does something for, and to nobody else. The node here is linked
/// with three computers that the test plays, who hear nothing but by it.
#[cfg(feature = "chia-read")]
#[test]
fn what_is_said_of_a_room_goes_to_those_it_is_news_to() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("news");
    let mut node = Node::start(&dir, "the node");
    let fp = fingerprint(node.http_port(&dir), "the node");
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        // They do not have the room yet, and say so: the node does not ask
        // them.
        let mut a = Behind::dial(&node, &fp.node_id).await;
        let mut b = Behind::dial(&node, &fp.node_id).await;
        a.says_it_has(Some(&[]), Some(false)).await;
        b.says_it_has(Some(&[]), Some(false)).await;
        assert!(a.is_told_of(b.place(), LINK_BOUND).await, "{}", tail(&dir.log()));
        assert!(b.is_told_of(a.place(), LINK_BOUND).await, "{}", tail(&dir.log()));
        let (at_a, at_b) = (a.key.public(), b.key.public());

        // Nobody has been to the room on the node's computer. It is on the way
        // between the two, and hands on all that they say.
        let chair = a_thing("a chair");
        a.syncs(at_a, true, all_of_it()).await;
        a.syncs(at_a, true, SyncMessage::Update(chair.clone())).await;
        a.syncs(at_a, true, SyncMessage::Update(chair.clone())).await;
        let heard = all_that_they_hear([&mut a.heard, &mut b.heard], 3).await;
        assert_eq!(heard, ["", "a page asks; a page says a chair; a page says a chair"]);

        // Now somebody opens it there, and brings the room's state.
        let mut page = Page::open("the page", &fp).await;
        page.ask(None).await;
        page.write(state_of_a_room_called(NAME)).await;
        let news = "a page asks; a page says the room";
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard], 4).await, [news, news]);
        let nothing = || SyncMessage::SyncStep2(whole(&yrs::Doc::new()));
        for one in [&mut a, &mut b] {
            one.syncs(one.key.public(), false, nothing()).await;
        }
        assert_eq!(all_that_they_hear([&mut page.heard], 2).await, ["a node answers nothing; a node answers nothing"]);

        // One comes in, and its page asks. The node answers it, and nobody
        // else hears of it but the page here: this computer is not on the
        // room's record as one that holds it, and so a page that waits for
        // the room goes by what another page says.
        let mut c = Behind::dial(&node, &fp.node_id).await;
        c.says_it_has(Some(&[]), Some(false)).await;
        assert!(c.is_told_of(a.place(), LINK_BOUND).await, "{}", tail(&dir.log()));
        let at_c = c.key.public();
        c.syncs(at_c, true, all_of_it()).await;
        let the_answer = "a node answers a chair, the room";
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 2).await, ["", "", the_answer, "a page asks"]);
        // What the page answers goes to the one that waits, once.
        page.send(SyncMessage::SyncStep2(chair.clone())).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 1).await, ["", "", "a page answers a chair"]);
        page.send(SyncMessage::SyncStep2(chair.clone())).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 0).await, [""; 3]);
        // What a node asks by itself is for the node here alone.
        c.syncs(at_c, false, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 1).await, ["", "", the_answer, ""]);

        // The page here goes by what others answer as well, for the same
        // reason. It asks the one that is new, and when it waits still, all.
        page.ask(None).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 1).await, ["", "", "a page asks"]);
        c.syncs(at_c, false, nothing()).await;
        assert_eq!(all_that_they_hear([&mut page.heard], 1).await, ["a node answers nothing"]);
        page.ask(None).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 3).await, ["a page asks"; 3]);
        for one in [&mut a, &mut b, &mut c] {
            one.syncs(one.key.public(), false, nothing()).await;
        }
        assert_eq!(all_that_they_hear([&mut page.heard], 3).await, [["a node answers nothing"; 3].join("; ")]);

        // With this computer on the record the node's answer does a page too,
        page.write(holder_record(&fp.node_id, Duration::ZERO)).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 3).await, ["a page says a holder"; 3]);
        let the_answer = "a node answers a chair, a holder, the room";
        a.syncs(at_a, true, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 1).await, [the_answer, "", "", ""]);
        // and the page here,
        page.ask(None).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 0).await, [""; 3]);
        // until one that has asked asks again: then it waits still.
        tokio::time::sleep(Duration::from_secs(1)).await;
        a.syncs(at_a, true, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 2).await, [the_answer, "", "", "a page asks"]);

        // A change goes to everybody. Said again, it is no news.
        let table = SyncMessage::Update(a_thing("a table"));
        b.syncs(at_b, true, table.clone()).await;
        let says = "a page says a table";
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 3).await, [says, "", says, says]);
        b.syncs(at_b, true, table).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 1).await, ["", "", "", says]);
        let lamp = a_thing("a lamp");
        page.write(lamp.clone()).await;
        let says = "a page says a lamp";
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 3).await, [says; 3]);
        page.write(lamp).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 0).await, [""; 3]);

        // One more is linked. That is so that the links have not stood for long
        // from here on, or the node would ask one of the two again some time.
        let mut d = Behind::dial(&node, &fp.node_id).await;
        d.says_it_has(Some(&[]), Some(false)).await;
        assert!(d.is_told_of(a.place(), LINK_BOUND).await, "{}", tail(&dir.log()));

        // The two others have the room now, and say so: the node asks them.
        b.says_it_has(Some(&[]), Some(true)).await;
        c.says_it_has(Some(&[]), Some(true)).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard], 2).await, ["", "a node asks", "a node asks"]);
        // What is news in an answer goes to the one of them that has asked, and
        // to the new one, which lacks the room,
        a.syncs(at_a, false, SyncMessage::SyncStep2(a_thing("a rug"))).await;
        let answers = "a node answers a rug";
        let heard = all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut d.heard, &mut page.heard], 3).await;
        assert_eq!(heard, ["", "", answers, answers, answers]);
        // and the other has it with the rest, when it asks.
        let the_answer = "a node answers a chair, a holder, a lamp, a rug, a table, the room";
        b.syncs(at_b, false, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut a.heard, &mut b.heard, &mut c.heard, &mut page.heard], 1).await, ["", the_answer, "", ""]);
        // An older version hands on what a page elsewhere asks. That page gets
        // to know this computer by its page's answer.
        let elsewhere = iroh::SecretKey::from_bytes(&[7; 32]).public();
        d.syncs(elsewhere, true, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut d.heard, &mut b.heard, &mut c.heard, &mut page.heard], 2).await, [the_answer, "", "", "a page asks"]);
        node.must_run(&dir);
    });
}

/// 🤝 Two computers that are linked have the same of the room, whether a page
/// asks or not: the node asks each one that says it has the room, and an older
/// version, which it gives the room besides, since that one would not ask. Once
/// the links have stood for a while it asks one of them again, and when the game
/// is loaded again too.
#[test]
fn a_node_asks_for_what_it_lacks_by_itself() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("asks");
    let mut node = Node::start(&dir, "the node");
    let fp = fingerprint(node.http_port(&dir), "the node");
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let mut page = bring_the_room("the page", &fp, &[0x60; 32], Duration::ZERO).await;
        // The node has it all, before anybody is linked with it, once it
        // answers what the page asks after that.
        page.ask(None).await;
        assert!(page.hear(LINK_BOUND, |h| h.own && room_name_in(h).as_deref() == Some(NAME)).await.is_some(), "{}", tail(&dir.log()));
        let mut has = Behind::dial(&node, &fp.node_id).await;
        let mut old = Behind::dial(&node, &fp.node_id).await;
        let mut new = Behind::dial(&node, &fp.node_id).await;
        has.says_it_has(Some(&[]), Some(true)).await;
        old.says(None).await;
        new.says_it_has(Some(&[]), Some(false)).await;
        // The old one hands on what a page elsewhere asks. That page lacks what
        // it says, and nothing is known of what the old one lacks itself.
        old.syncs(iroh::SecretKey::from_bytes(&[7; 32]).public(), true, all_of_it()).await;
        let heard = all_that_they_hear([&mut has.heard, &mut old.heard, &mut new.heard, &mut page.heard], 5).await;
        let both = "a node answers a holder, the room; a node answers a holder, the room; a node asks";
        assert_eq!(heard, ["a node asks", both, "", "a page asks"], "{}", tail(&dir.log()));

        // What it is answered goes on to the one it gave the room to, and to the
        // one that does not have it yet.
        has.syncs(has.key.public(), false, SyncMessage::SyncStep2(a_thing("a chair"))).await;
        let answers = "a node answers a chair";
        let heard = all_that_they_hear([&mut has.heard, &mut old.heard, &mut new.heard, &mut page.heard], 3).await;
        assert_eq!(heard, ["", answers, answers, answers], "{}", tail(&dir.log()));

        // Some ten seconds after the last link it asks again, and the one that
        // has the room now is asked at once.
        assert_eq!(all_that_they_hear([&mut has.heard, &mut old.heard, &mut new.heard], 1).await, ["a node asks", "", ""], "{}", tail(&dir.log()));
        new.says_it_has(Some(&[]), Some(true)).await;
        assert_eq!(all_that_they_hear([&mut has.heard, &mut old.heard, &mut new.heard], 1).await, ["", "", "a node asks"], "{}", tail(&dir.log()));
        // When the game is loaded there once more it asks one of the two again.
        for one in [&mut has, &mut new] {
            one.syncs(one.key.public(), false, SyncMessage::SyncStep2(whole(&yrs::Doc::new()))).await;
        }
        let mut another = Page::open("another page", &fp).await;
        another.hand_cap(&[0x61; 32], false).await;
        let [asked, not_this_one, or_asked] = all_that_they_hear([&mut has.heard, &mut old.heard, &mut new.heard], 1).await;
        assert_eq!((asked + &or_asked, not_this_one), ("a node asks".to_string(), String::new()), "{}", tail(&dir.log()));
        node.must_run(&dir);
    });
}

/// 🤝 A player comes to a room by way of one who came only just before, and does
/// not have it yet. That one is asked too early, and so is the one it waits for
/// itself. Once the room is there, everybody has it who did not, and nobody
/// else is sent it. What a page writes down as it comes in, its player for one,
/// is not the room.
#[test]
fn one_that_asks_too_early_has_the_room_as_soon_as_it_is_there() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("early");
    let mut node = Node::start(&dir, "the node");
    let fp = fingerprint(node.http_port(&dir), "the node");
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let mut page = Page::open("the page", &fp).await;
        page.ask(None).await;
        assert!(page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(), "{}", tail(&dir.log()));
        page.write(a_thing("a player")).await;
        let mut first = Behind::dial(&node, &fp.node_id).await;
        let mut late = Behind::dial(&node, &fp.node_id).await;
        for one in [&mut first, &mut late] {
            one.says_it_has(Some(&[]), Some(false)).await;
        }
        // The late one asks this computer, and that one asks the first. The
        // node asks both by itself as well, once.
        let nothing = || SyncMessage::SyncStep2(whole(&yrs::Doc::new()));
        assert_eq!(all_that_they_hear([&mut first.heard, &mut late.heard], 2).await, ["a node asks"; 2], "{}", tail(&dir.log()));
        for one in [&mut first, &mut late] {
            one.syncs(one.key.public(), false, nothing()).await;
        }
        late.syncs(late.key.public(), true, all_of_it()).await;
        let heard = all_that_they_hear([&mut first.heard, &mut late.heard, &mut page.heard], 4).await;
        let answers = "a node answers nothing; a node answers nothing; a page asks";
        assert_eq!(heard, ["", "a node answers a player", answers], "{}", tail(&dir.log()));
        page.ask(None).await;
        assert_eq!(all_that_they_hear([&mut first.heard, &mut late.heard], 2).await, ["a page asks"; 2], "{}", tail(&dir.log()));
        for one in [&mut first, &mut late] {
            one.syncs(one.key.public(), false, nothing()).await;
        }
        assert_eq!(all_that_they_hear([&mut page.heard], 2).await, ["a node answers nothing; a node answers nothing"], "{}", tail(&dir.log()));

        // One that has been in the room for long is linked too, and asked. Its
        // answer takes a while, and it asks as well.
        let mut there = Behind::dial(&node, &fp.node_id).await;
        there.says_it_has(Some(&[]), Some(true)).await;
        there.syncs(there.key.public(), true, all_of_it()).await;
        let heard = all_that_they_hear([&mut first.heard, &mut late.heard, &mut there.heard, &mut page.heard], 3).await;
        assert_eq!(heard, ["", "", "a node answers a player; a node asks", "a page asks"], "{}", tail(&dir.log()));
        // No answer comes, so some ten seconds later it is asked again: it is
        // the one that has the room.
        let heard = all_that_they_hear([&mut first.heard, &mut late.heard, &mut there.heard], 1).await;
        assert_eq!(heard, ["", "", "a node asks"], "{}", tail(&dir.log()));
        // The first one has the room now. It is asked again, by the node, and
        // what it answers goes on to the late one alone.
        first.says_it_has(Some(&[]), Some(true)).await;
        let heard = all_that_they_hear([&mut first.heard, &mut late.heard, &mut there.heard], 1).await;
        assert_eq!(heard, ["a node asks", "", ""], "{}", tail(&dir.log()));
        first.syncs(first.key.public(), false, SyncMessage::SyncStep2(state_of_a_room_called(NAME))).await;
        let answers = "a node answers the room";
        let heard = all_that_they_hear([&mut first.heard, &mut late.heard, &mut there.heard, &mut page.heard], 2).await;
        assert_eq!(heard, ["", answers, "", answers], "{}", tail(&dir.log()));
        node.must_run(&dir);
    });
}

/// 🤝 The one computer that a player can reach has the room, but is not on its
/// record as one that holds it, and has no page open. So the player's page
/// does not take what that one answers for the room, and asks again. Then its
/// question goes on, and it gets the first answer that does: one of a page, or
/// of a computer on the record. So it does where a page is open there after
/// all, but the same player's, who has two computers: the game does not go by
/// what that one says.
#[cfg(feature = "chia-read")]
#[test]
fn a_question_goes_on_to_those_whose_answer_does() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let dir = Scratch::new("goes-on");
    let mut node = Node::start(&dir, "the node");
    let fp = fingerprint(node.http_port(&dir), "the node");
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let mut waits = Behind::dial(&node, &fp.node_id).await;
        let mut listed = Behind::dial(&node, &fp.node_id).await;
        let mut plays = Behind::dial(&node, &fp.node_id).await;
        let [at_waits, at_listed, at_plays] = [&waits, &listed, &plays].map(|one| one.key.public());
        let mut page = Page::open("the page", &fp).await;
        page.write(state_of_a_room_called(NAME)).await;
        page.write(holder_record(&at_listed.to_string(), Duration::ZERO)).await;
        page.ask(None).await;
        assert!(page.hear(LINK_BOUND, |h| h.own && room_name_in(h).as_deref() == Some(NAME)).await.is_some(), "{}", tail(&dir.log()));
        page.leave();
        node.says(&dir, "Local peer connection closed", LINK_BOUND);
        for one in [&mut waits, &mut listed, &mut plays] {
            one.says_it_has(Some(&[]), Some(false)).await;
        }
        for (one, other) in [(&mut waits, at_listed), (&mut listed, at_plays), (&mut plays, at_waits)] {
            assert!(one.is_told_of(place(&other), LINK_BOUND).await, "{}", tail(&dir.log()));
        }

        // At first its question ends here.
        let the_answer = "a node answers a holder, the room";
        waits.syncs(at_waits, true, all_of_it()).await;
        assert_eq!(all_that_they_hear([&mut waits.heard, &mut listed.heard, &mut plays.heard], 1).await, [the_answer, "", ""], "{}", tail(&dir.log()));
        let nothing = || SyncMessage::SyncStep2(whole(&yrs::Doc::new()));
        for by_page in [true, false] {
            tokio::time::sleep(Duration::from_secs(1)).await;
            waits.syncs(at_waits, true, all_of_it()).await;
            assert_eq!(
                all_that_they_hear([&mut waits.heard, &mut listed.heard, &mut plays.heard], 3).await,
                [the_answer, "a page asks", "a page asks"],
                "{}",
                tail(&dir.log())
            );
            // A node that is not on the record says nothing new. That will not
            // do, and is not handed on.
            plays.syncs(at_plays, false, nothing()).await;
            assert_eq!(all_that_they_hear([&mut waits.heard, &mut listed.heard], 0).await, ["", ""], "{}", tail(&dir.log()));
            let answers = if by_page {
                plays.syncs(at_plays, true, nothing()).await;
                "a page answers nothing"
            } else {
                listed.syncs(at_listed, false, nothing()).await;
                "a node answers nothing"
            };
            assert_eq!(all_that_they_hear([&mut waits.heard], 1).await, [answers], "{}", tail(&dir.log()));
            // It waits no longer.
            listed.syncs(at_listed, false, nothing()).await;
            assert_eq!(all_that_they_hear([&mut waits.heard, &mut plays.heard], 0).await, ["", ""], "{}", tail(&dir.log()));
        }

        // Somebody opens the room there. What that page answers does, and the
        // question ends here again. So it is for one that is handed on for a
        // computer further away.
        let mut page = Page::open("another page", &fp).await;
        page.hand_cap(&[0x62; 32], false).await;
        for asks in [at_waits, iroh::SecretKey::from_bytes(&[7; 32]).public()] {
            for (player, does) in [([0; 32], true), (*at_waits.as_bytes(), false)] {
                waits.syncs(asks, true, all_of_it()).await;
                let heard = all_that_they_hear([&mut waits.heard, &mut listed.heard, &mut plays.heard, &mut page.heard], 2).await;
                assert_eq!(heard, [the_answer, "", "", "a page asks"], "{}", tail(&dir.log()));
                page.player = player;
                page.send(nothing()).await;
                let answers = if does { "a page answers nothing" } else { "" };
                assert_eq!(all_that_they_hear([&mut waits.heard], usize::from(does)).await, [answers], "{}", tail(&dir.log()));
            }
            // The player's own page has answered: the next one goes on.
            waits.syncs(asks, true, all_of_it()).await;
            let heard = all_that_they_hear([&mut waits.heard, &mut listed.heard, &mut plays.heard, &mut page.heard], 4).await;
            assert_eq!(heard, [the_answer, "a page asks", "a page asks", "a page asks"], "{}", tail(&dir.log()));
            plays.syncs(at_plays, true, nothing()).await;
            assert_eq!(all_that_they_hear([&mut waits.heard, &mut page.heard], 2).await, ["a page answers nothing"; 2], "{}", tail(&dir.log()));
        }
        node.must_run(&dir);
    });
}

/// 🤝 Two computers that have each dialed a third one get to know each other
/// from that one alone (`links_told` in src/main.rs), and link with each other
/// before anybody in the room has said a word. Then the third one can go.
#[test]
fn two_that_dialed_the_same_computer_are_linked_with_each_other() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (middle_dir, one_dir, other_dir) = (Scratch::new("middle"), Scratch::new("one"), Scratch::new("other"));
    let failure = |what: &str| -> String {
        format!("{what}\n── the one's node, last lines ──\n{}\n── the other's, last lines ──\n{}", tail(&one_dir.log()), tail(&other_dir.log()))
    };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());
        // The third computer has no page, so it starts after the two that do:
        // they need the HTTP API, which has ports for two.
        let middle_id = fingerprint(Node::start_on(&middle_dir, "the third node", way_in).http_port(&middle_dir), "the third node").node_id;
        let mut one = Node::start_on(&one_dir, "the one's node", way_in);
        let one_fp = fingerprint(one.http_port(&one_dir), "the one's node");
        let mut other = Node::start_on(&other_dir, "the other's node", way_in);
        let other_fp = fingerprint(other.http_port(&other_dir), "the other's node");
        let mut middle = Node::start_on(&middle_dir, "the third node", way_in);
        middle.says(&middle_dir, LISTENING, START_BOUND);

        let mut one_page = Page::open("the one's page", &one_fp).await;
        let mut other_page = Page::open("the other's page", &other_fp).await;
        for page in [&mut one_page, &mut other_page] {
            page.ask(Some((&middle_id, format!("127.0.0.1:{}", middle.iroh_port)))).await;
        }
        for (page, id) in [(&mut one_page, &other_fp.node_id), (&mut other_page, &one_fp.node_id)] {
            let told = page.hear(WAY_IN_BOUND, |h| h.dial_status().is_some_and(|(status, target)| status == "connected" && target == *id)).await;
            assert!(told.is_some(), "{}", failure(&format!("{} heard of no link with the other within {WAY_IN_BOUND:?}. It heard:\n{}", page.who, page.passed())));
        }
        drop(middle);
        // What one does now, the other sees by that link alone.
        let since = Instant::now();
        for step in 0u16.. {
            assert!(since.elapsed() < LINK_BOUND, "{}", failure(&format!("no movement of one page reached the other's within {LINK_BOUND:?}")));
            let [high, low] = step.to_be_bytes();
            let tick = [7, high, low, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
            one_page.tick(&tick);
            if other_page.hear_datagram(POLL).await.is_some_and(|heard| heard[8..] == tick) {
                break;
            }
        }
        one.must_run(&one_dir);
        other.must_run(&other_dir);
    });
}

/// `connected` for the computer `node_id`, on a stream the node opened.
fn is_connected(heard: &Heard, node_id: &str) -> bool {
    !heard.own && heard.dial_status().is_some_and(|(status, target)| status == "connected" && target == node_id)
}

/// 🤝 A computer on the room's list dials the newcomer's before that one has
/// read the list. It is linked then, so the list's reader does not dial it,
/// and no dial reports to the newcomer's page: it is told all the same
/// (`report_unasked` in src/main.rs), and asks that computer for the room.
#[cfg(feature = "chia-read")]
#[test]
fn a_newcomer_is_told_of_a_listed_computer_that_dialed_first() {
    told_of_one_that_dialed_first([0x5c; 32], false);
}

/// 🤝 The same where the newcomer's computer has the room from before, with a
/// record that names the other one as a holder. Linked with that one it looks
/// for no way in, and does not read the list for a while. Its page waits for
/// the other one's word all the same.
#[cfg(feature = "chia-read")]
#[test]
fn a_page_that_has_its_copy_is_told_of_a_holder_that_dialed_first() {
    told_of_one_that_dialed_first([0x5e; 32], true);
}

fn told_of_one_that_dialed_first(room_key: [u8; 32], has_a_copy: bool) {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (holder_dir, newcomer_dir) = (Scratch::new("holder"), Scratch::new("newcomer"));
    let failure = |what: &str| -> String {
        format!("{what}\n── the newcomer's node, last lines ──\n{}\n── the holder's node, last lines ──\n{}", tail(&newcomer_dir.log()), tail(&holder_dir.log()))
    };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());
        let mut holder = Node::start_on(&holder_dir, "the holder's node", way_in);
        let holder_fp = fingerprint(holder.http_port(&holder_dir), "the holder's node");
        let mut holder_page = bring_the_room("the holder's page", &holder_fp, &room_key, Duration::ZERO).await;
        let mut newcomer = Node::start_on(&newcomer_dir, "the newcomer's node", way_in);
        let newcomer_fp = fingerprint(newcomer.http_port(&newcomer_dir), "the newcomer's node");
        holder.says(&holder_dir, ON_THE_LIST, LIST_BOUND);

        // The newcomer's page asks with nobody linked, and then only when it
        // is told of a link, as the game's page does after its first 30 s. Its
        // node has no key of the room yet, so it reads no list.
        let mut newcomer_page = Page::open("the newcomer's page", &newcomer_fp).await;
        newcomer_page.ask(None).await;
        assert!(
            newcomer_page.hear(LINK_BOUND, |h| h.own && h.sync_subtype() == Some(1)).await.is_some(),
            "{}",
            failure("the newcomer's node did not answer its own page's question")
        );
        if has_a_copy {
            newcomer_page.write(state_of_a_room_called(NAME)).await;
            newcomer_page.write(holder_record(&holder_fp.node_id, Duration::ZERO)).await;
        }
        // The holder's node dials it, and is one of the room's there as soon as
        // a movement of the newcomer's page gets to the holder's.
        holder_page.ask(Some((&newcomer_fp.node_id, format!("127.0.0.1:{}", newcomer.iroh_port)))).await;
        assert!(
            holder_page.hear(DIAL_BOUND, |h| is_connected(h, &newcomer_fp.node_id)).await.is_some(),
            "{}",
            failure(&format!("the holder's dial did not land within {DIAL_BOUND:?}"))
        );
        let since = Instant::now();
        for step in 0u16.. {
            assert!(since.elapsed() < LINK_BOUND, "{}", failure(&format!("no movement of the newcomer's page reached the holder's within {LINK_BOUND:?}")));
            let [high, low] = step.to_be_bytes();
            let tick = [7, high, low, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
            newcomer_page.tick(&tick);
            if holder_page.hear_datagram(POLL).await.is_some_and(|heard| heard[8..] == tick) {
                break;
            }
        }

        // Now the newcomer's node has the room's key, and the list names the
        // holder.
        newcomer_page.hand_cap(&room_key, false).await;
        assert!(
            newcomer_page.hear(WAY_IN_BOUND, |h| is_connected(h, &holder_fp.node_id)).await.is_some(),
            "{}",
            failure(&format!("the newcomer's page heard no `connected` for the holder within {WAY_IN_BOUND:?}. It heard:\n{}", newcomer_page.passed()))
        );
        assert!(!newcomer_dir.text().contains(SECURED), "{}", failure("the newcomer's node dialed the holder, which was linked"));
        // Its question goes to the holder's node, which answers by itself.
        newcomer_page.ask(None).await;
        let the_holders = |h: &Heard| !h.own && h.from_node() == holder_fp.node_id && room_name_in(h).as_deref() == Some(NAME);
        assert!(
            newcomer_page.hear(LINK_BOUND, the_holders).await.is_some(),
            "{}",
            failure(&format!("the room's state did not reach the newcomer's page within {LINK_BOUND:?}. It heard:\n{}", newcomer_page.passed()))
        );
        holder.must_run(&holder_dir);
        newcomer.must_run(&newcomer_dir);
    });
}

/// 🤝 Two friends' computers have a room, are linked with each other, and are
/// not on its list: the switch is off. Whoever is on it cannot find them there,
/// so they read the list for the room's others themselves, though they have a
/// link and the room (`Turn::looks` in src/room_list.rs says how often).
#[cfg(feature = "chia-read")]
#[test]
fn computers_that_are_not_listed_find_those_that_are() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let room_key = [0x5d; 32];
    let (friend_dir, unlisted_dir, listed_dir) = (Scratch::new("friend"), Scratch::new("unlisted"), Scratch::new("listed"));
    let failure = |what: &str| -> String {
        format!("{what}\n── the unlisted computer's node, last lines ──\n{}\n── the listed one's, last lines ──\n{}", tail(&unlisted_dir.log()), tail(&listed_dir.log()))
    };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());
        // The friend's computer has no page, so it starts after the two that
        // do: they need the HTTP API, which has ports for two.
        let friend_id = fingerprint(Node::start_on(&friend_dir, "the friend's node", way_in).http_port(&friend_dir), "the friend's node").node_id;
        let mut listed = Node::start_on(&listed_dir, "the listed computer's node", way_in);
        let listed_fp = fingerprint(listed.http_port(&listed_dir), "the listed computer's node");
        let _listed_page = bring_the_room("the listed computer's page", &listed_fp, &room_key, Duration::ZERO).await;
        let mut unlisted = Node::start_on(&unlisted_dir, "the unlisted computer's node", way_in);
        let unlisted_fp = fingerprint(unlisted.http_port(&unlisted_dir), "the unlisted computer's node");
        let mut friend = Node::start_on(&friend_dir, "the friend's node", way_in);
        friend.says(&friend_dir, LISTENING, START_BOUND);
        listed.says(&listed_dir, ON_THE_LIST, LIST_BOUND);

        // It has the room and its friend before its node can read the list.
        let mut page = Page::open("the unlisted computer's page", &unlisted_fp).await;
        page.ask(Some((&friend_id, format!("127.0.0.1:{}", friend.iroh_port)))).await;
        page.write(state_of_a_room_called(NAME)).await;
        page.write(holder_record(&unlisted_fp.node_id, Duration::ZERO)).await;
        assert!(
            page.hear(DIAL_BOUND, |h| is_connected(h, &friend_id)).await.is_some(),
            "{}",
            failure(&format!("the dial to the friend's computer did not land within {DIAL_BOUND:?}"))
        );
        page.hand_cap(&room_key, false).await;
        assert!(
            page.hear(WAY_IN_BOUND, |h| is_connected(h, &listed_fp.node_id)).await.is_some(),
            "{}",
            failure(&format!("the two groups were not linked within {WAY_IN_BOUND:?}"))
        );
        assert!(!unlisted_dir.text().contains(ON_THE_LIST), "{}", failure("the switch is off, and the computer listed itself"));
        for (node, scratch) in [(&mut friend, &friend_dir), (&mut unlisted, &unlisted_dir), (&mut listed, &listed_dir)] {
            node.must_run(scratch);
        }
    });
}

/// 🚪 A page asks for the computer its invite names while the node dials that
/// one off a room's list: a computer is dialed once at a time, so no dial of
/// the page's own begins. Where the player waits for a room whose invite
/// carries that computer's card, the list's dial goes on to the chain once
/// nobody answered, as the page's would have (`rooms_waiting_on` in
/// src/main.rs): in that room's name, whichever room's list began it, so its
/// pages are told how the dial ended. In the list's own room no invite need
/// name the computer: its card, held from before, is enough
/// (`rooms_to_knock_in`), where that computer has the room by its entry on the
/// list. Where nobody waits it ends without the chain: the list has others. So
/// it does where the listed computer only waits for the room as well, which a
/// knock on it could not bring.
///
/// Chia is off here, so the chain is asked nothing: the node says so at the
/// place where it would ask.
#[cfg(feature = "chia-read")]
#[test]
fn a_dial_of_the_list_goes_on_to_the_chain_where_the_player_waits_for_the_room() {
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let room_key = [0x5f; 32];
    let (friend_dir, waiting_dir, other_dir) = (Scratch::new("friend"), Scratch::new("waiting"), Scratch::new("other"));
    let (elsewhere_dir, unnamed_dir, both_dir) = (Scratch::new("elsewhere"), Scratch::new("unnamed"), Scratch::new("both"));

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().expect("a runtime");
    runtime.block_on(async {
        let dht = n0_mainline::Testnet::new(8).await.expect("a DHT on this computer");
        let way_in = Some(dht.bootstrap[0].as_str());

        // The friend's room is private, so their node hands their page its
        // contact card, which their invites carry.
        let mut friend = Node::start_on(&friend_dir, "the friend's node", way_in);
        let friend_fp = fingerprint(friend.http_port(&friend_dir), "the friend's node");
        let mut friend_page = Page::open("the friend's page", &friend_fp).await;
        friend_page.ask(None).await;
        friend_page.hand(&room_key, json!({ "publicRoom": false, "listed": true })).await;
        // They wait for a room themselves too, so their computer is on that
        // one's list as well, once they have waited a while.
        let mut waits = Page::open_in(BOTH_WAIT, "the friend's page in the room they wait for", &friend_fp).await;
        waits.ask(None).await;
        waits.hand(&[0x61; 32], json!({ "publicRoom": false, "listed": true })).await;
        let card = friend_page.hear(LINK_BOUND, |h| h.kind() == "card").await;
        let card: Value = card.and_then(|heard| serde_json::from_slice(&heard.payload()).ok()).unwrap_or_else(|| {
            panic!("the friend's page was not handed its computer's card. It heard:\n{}\n── the friend's node, last lines ──\n{}", friend_page.passed(), tail(&friend_dir.log()))
        });
        friend_page.write(state_of_a_room_called(NAME)).await;
        friend_page.write(holder_record(&friend_fp.node_id, Duration::ZERO)).await;
        friend.says(&friend_dir, ON_THE_LIST, LIST_BOUND);
        friend.says(&friend_dir, &format!("Room list: room {BOTH_WAIT}: {WAITS_ON_THE_LIST}"), WAITING_AFTER + LIST_BOUND);

        // Their computer goes off. Its entries on the lists stand, and so does
        // its address on the DHT, where another program turns everybody away
        // now: each attempt at it ends at once, where one that nobody answers
        // takes half a minute.
        let port = friend.iroh_port;
        drop(friend);
        let not_them = iroh::Endpoint::builder(iroh::endpoint::presets::Minimal)
            .bind_addr(SocketAddr::from((Ipv4Addr::LOCALHOST, port)))
            .expect("the friend's address")
            .bind()
            .await
            .expect("another program at the friend's address");
        tokio::spawn(async move {
            while let Some(caller) = not_them.accept().await {
                caller.refuse();
            }
        });

        // Whether the room is private is not known before its state is in: the
        // card in the invite says so. None of them is listed, so that they do
        // not find each other.
        let by_invite = json!({ "publicRoom": null, "memberCards": [card], "passPrivate": true, "listed": false });
        let failed = |h: &Heard| h.dial_status().is_some_and(|(status, target)| status == "failed" && target == friend_fp.node_id);
        let asks_the_chain = format!("ChiaHub rung-6: {} unreachable by every direct path", friend_fp.node_id);

        // Two of them at a time: the node's HTTP API has ports for two. The
        // last has a pass that names the friend's computer without its card,
        // as one that the game keeps of a room the player was in before.
        let ways = [
            ("the page of the one who waits", &waiting_dir, Some(ROOM), true),
            ("the page of the one who does not", &other_dir, None, true),
            ("the page of the one who waits elsewhere", &elsewhere_dir, Some(ELSEWHERE), true),
            ("the page of the one whose pass names nobody by card", &unnamed_dir, Some(ROOM), false),
        ];
        for two in ways.chunks(2) {
            let mut invited = Vec::new();
            for &(who, scratch, waits_for, by_card) in two {
                let mut node = Node::start_on(scratch, "the invited computer's node", way_in);
                let fp = fingerprint(node.http_port(scratch), "the invited computer's node");
                let mut page = Page::open(who, &fp).await;
                page.ask(None).await;
                page.hand(&room_key, by_invite.clone()).await;
                node.says(scratch, &format!("Room list: room {ROOM}: 1 computer(s) on the list; dialing 1"), WAY_IN_BOUND);

                // While that dial runs the player asks for the room, or for
                // another of the friend's, or a page does by itself, and names
                // the friend's computer.
                let mut asks = if by_card { by_invite.clone() } else { json!({ "publicRoom": false, "listed": false }) };
                asks["awaited"] = json!(waits_for.is_some());
                let friends_computer = Some((friend_fp.node_id.as_str(), &[][..]));
                let mut elsewhere = None;
                if waits_for == Some(ELSEWHERE) {
                    let mut there = Page::open_in(ELSEWHERE, "their page in the other room", &fp).await;
                    there.ask(None).await;
                    there.hand(&[0x60; 32], asks).await;
                    there.ask_naming(friends_computer).await;
                    elsewhere = Some(there);
                } else {
                    page.hand(&room_key, asks).await;
                    page.ask_naming(friends_computer).await;
                }
                invited.push((node, scratch, page, elsewhere, waits_for));
            }
            for (node, scratch, page, elsewhere, waits_for) in &mut invited {
                for page in std::iter::once(&mut *page).chain(elsewhere) {
                    let told = page.hear(GIVE_UP_BOUND, failed).await.is_some();
                    assert!(told, "{} heard no `failed` for the friend's computer within {GIVE_UP_BOUND:?}. Its node's log ends:\n{}", page.who, tail(&scratch.log()));
                }
                let log = scratch.text();
                let end = tail(&scratch.log());
                assert!(!log.contains("Dispatching Iroh Dial"), "{}: a dial of the page's own began beside the list's, so this says nothing of the list's:\n{end}", page.who);
                assert_eq!(log.contains(&asks_the_chain), waits_for.is_some(), "{}: whether the list's dial went on to the chain. Its node's log ends:\n{end}", page.who);
                node.must_run(scratch);
            }
        }

        // The fifth waits where the friend does, by a pass that names nobody.
        // Their computer holds the friend's card, from an invite to another
        // room, so it could knock on that computer. But the list says that it
        // does not have the room.
        let mut node = Node::start_on(&both_dir, "the invited computer's node", way_in);
        let fp = fingerprint(node.http_port(&both_dir), "the invited computer's node");
        let mut there = Page::open_in(ELSEWHERE, "their page in the other invite's room", &fp).await;
        there.ask(None).await;
        there.hand(&[0x60; 32], by_invite).await;
        let mut page = Page::open_in(BOTH_WAIT, "the page of the one who waits where the friend does", &fp).await;
        page.ask(None).await;
        page.hand(&[0x61; 32], json!({ "publicRoom": false, "listed": false, "awaited": true })).await;
        node.says(&both_dir, &format!("Room list: room {BOTH_WAIT}: 1 computer(s) on the list; dialing 1"), WAY_IN_BOUND);
        let told = page.hear(GIVE_UP_BOUND, failed).await.is_some();
        assert!(told, "{} heard no `failed` for the friend's computer within {GIVE_UP_BOUND:?}. Its node's log ends:\n{}", page.who, tail(&both_dir.log()));
        let (log, end) = (both_dir.text(), tail(&both_dir.log()));
        let book = std::fs::read_to_string(both_dir.cwd().join("peers.json")).unwrap_or_default();
        assert!(book.contains(&friend_fp.node_id), "the friend's card is not held, so this says nothing of a knock:\n{end}");
        assert!(!log.contains("Dispatching Iroh Dial"), "a dial of a page's own began, so this says nothing of the list's:\n{end}");
        assert!(!log.contains(&asks_the_chain), "the chain was asked for a computer that only waits for the room as well. Its node's log ends:\n{end}");
        node.must_run(&both_dir);
    });
}
