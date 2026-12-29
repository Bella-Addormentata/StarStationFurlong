//! 🚏🧱 The ferry worker: the node's own binary, started as `ssf-p2p-node
//! --ferry-worker`, in which the stations' gate keepers run.
//!
//! A station's gate docks and casts off a ferry with nobody aboard by the
//! game's own code (src/gateKeeper.ts). `ferry/keeper.js` is that code
//! (src/ferryNodeEntry.ts, `npm run build:ferry`), and this process runs it in
//! QuickJS: a small game with no screen and no player for each gate's room. It
//! holds no keys of the player's, no docs, no network and no files: the node
//! (`ferry_keeper.rs`) gives it copies of the few maps it reads, over its
//! stdin, and takes what it wrote from its stdout.
//!
//! A process and not a thread, for the reasons `fold_worker.rs` gives: the
//! engine is a C library that reads what any player wrote, and what goes wrong
//! in it must cost the ferries' keeper and nothing else. It never prints, and
//! it leaves when its stdin closes.

#![cfg(feature = "house-fold")]

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use rquickjs::{CatchResultExt, Context, Ctx, Function, Object, Runtime};
use serde::{Deserialize, Serialize};

use crate::fold_wire::{read_frame, write_frame, MAX_FRAME};

/// The game's gate keeper (`src/ferryNode.test.ts` fails CI while it is stale).
const BUNDLE: &str = include_str!("../ferry/keeper.js");

/// The argument that makes the node binary a ferry worker.
pub const WORKER_ARG: &str = "--ferry-worker";

/// Whether this process was started as one.
pub fn is_worker_invocation() -> bool {
    std::env::args_os().nth(1).is_some_and(|a| a == WORKER_ARG)
}

/// Memory one gate's keeper may use, its JS stack, and the time that starting
/// it or one step of it may take. (A step takes a few milliseconds.)
const MEMORY_LIMIT: usize = 64 << 20;
const STACK_LIMIT: usize = 1 << 20;
pub const BUDGET: Duration = Duration::from_secs(5);

// ── What the node asks, and what it is answered ──────────────────────────────

/// The first line of a request. The rest of it is what `feed` is given.
#[derive(Serialize, Deserialize, Default)]
pub struct Ask {
    /// The gate's room.
    pub gate: String,
    /// The room's key, base64: a new keeper stands there from now on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// Its keeper goes.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub gone: bool,
}

/// A request as it goes over the pipe.
pub fn frame_of(ask: &Ask, feed: &str) -> io::Result<Vec<u8>> {
    let mut body = serde_json::to_vec(ask)?;
    body.push(b'\n');
    body.extend_from_slice(feed.as_bytes());
    framed(&body)
}

/// The answer: what the keeper wants and wrote (`Take`, JSON), or why there is
/// none. The keeper is gone then.
pub fn read_answer(body: &[u8]) -> Result<&str, &str> {
    let text = std::str::from_utf8(body.get(1..).unwrap_or_default()).unwrap_or("an answer that is no text");
    if body.first() == Some(&b'+') { Ok(text) } else { Err(text) }
}

fn framed(body: &[u8]) -> io::Result<Vec<u8>> {
    if body.len() > MAX_FRAME {
        return Err(io::Error::other(format!("{} bytes are too many for a frame", body.len())));
    }
    let mut frame = (body.len() as u32).to_le_bytes().to_vec();
    frame.extend_from_slice(body);
    Ok(frame)
}

// ── One gate's keeper ────────────────────────────────────────────────────────

/// A JS engine with the keeper in it, standing in one gate's room.
pub struct Stand {
    context: Context,
    runtime: Runtime,
    /// When what runs now is to be over, ns after `epoch` (0: nothing runs).
    deadline: Arc<AtomicU64>,
    epoch: Instant,
}

impl Stand {
    pub fn new(gate: &str, key: &str) -> Result<Stand, String> {
        let runtime = Runtime::new().map_err(|e| e.to_string())?;
        runtime.set_memory_limit(MEMORY_LIMIT);
        runtime.set_max_stack_size(STACK_LIMIT);
        let (deadline, epoch) = (Arc::new(AtomicU64::new(0)), Instant::now());
        let at = deadline.clone();
        runtime.set_interrupt_handler(Some(Box::new(move || {
            let at = at.load(Ordering::Relaxed);
            at != 0 && epoch.elapsed().as_nanos() as u64 > at
        })));
        let context = Context::full(&runtime).map_err(|e| e.to_string())?;
        let stand = Stand { context, runtime, deadline, epoch };
        stand.in_time(|| {
            stand.run(|js| js.eval::<(), _>(BUNDLE))?;
            stand.run(|js| entry(js, "start")?.call::<_, ()>((gate, key)))
        })?;
        Ok(stand)
    }

    /// One step: what is new, a look, and what came of it.
    pub fn step(&self, feed: &str) -> Result<String, String> {
        self.in_time(|| {
            self.run(|js| entry(js, "feed")?.call::<_, ()>((feed,)))?;
            self.settle()?;
            self.run(|js| entry(js, "tick")?.call::<_, ()>(()))?;
            self.settle()?;
            self.run(|js| entry(js, "take")?.call::<_, String>(()))
        })
    }

    /// `f`, which the engine breaks off once it has had its time ([`BUDGET`]).
    fn in_time<T>(&self, f: impl FnOnce() -> T) -> T {
        self.deadline.store((self.epoch.elapsed() + BUDGET).as_nanos() as u64, Ordering::Relaxed);
        let out = f();
        self.deadline.store(0, Ordering::Relaxed);
        out
    }

    /// `f` in the engine: what it gives, or what it threw.
    fn run<T>(&self, f: impl FnOnce(&Ctx<'_>) -> rquickjs::Result<T>) -> Result<T, String> {
        self.context.with(|js| f(&js).catch(&js).map_err(|e| e.to_string()))
    }

    /// Every promise that can go on does.
    fn settle(&self) -> Result<(), String> {
        while self.runtime.execute_pending_job().map_err(|e| e.to_string())? {}
        Ok(())
    }
}

/// A function the bundle exports.
fn entry<'js>(js: &Ctx<'js>, name: &str) -> rquickjs::Result<Function<'js>> {
    js.globals().get::<_, Object>("SSFFerry")?.get(name)
}

/// What the bundle says in `name`, a list of maps for each kind of room
/// (`MAPS` and `WRITES` in src/ferryNodeEntry.ts).
#[cfg(test)]
pub fn listed(name: &str) -> HashMap<String, Vec<String>> {
    let stand = Stand::new("room", "key").unwrap();
    let text = stand.run(|js| js.eval::<String, _>(format!("JSON.stringify(SSFFerry.{name})"))).unwrap();
    serde_json::from_str(&text).unwrap()
}

// ── The process ──────────────────────────────────────────────────────────────

/// Answer requests from `r` on `w` until the node closes the pipe.
pub fn serve<R: Read, W: Write>(r: &mut R, w: &mut W) -> io::Result<()> {
    let mut stands: HashMap<String, Stand> = HashMap::new();
    while let Some(body) = read_frame(r)? {
        let split = body.iter().position(|b| *b == b'\n').unwrap_or(body.len());
        let ask: Ask = serde_json::from_slice(&body[..split])?;
        let feed = std::str::from_utf8(body.get(split + 1..).unwrap_or_default()).map_err(io::Error::other)?;
        let answer = answer(&mut stands, &ask, feed);
        if answer.is_err() {
            stands.remove(&ask.gate);
        }
        let (mark, text) = match &answer {
            Ok(text) => (b'+', text),
            Err(why) => (b'-', why),
        };
        let mut out = vec![mark];
        out.extend_from_slice(text.as_bytes());
        write_frame(w, &framed(&out)?)?;
    }
    Ok(())
}

fn answer(stands: &mut HashMap<String, Stand>, ask: &Ask, feed: &str) -> Result<String, String> {
    if ask.gone {
        stands.remove(&ask.gate);
        return Ok(String::new());
    }
    if let Some(key) = &ask.key {
        stands.remove(&ask.gate);
        stands.insert(ask.gate.clone(), Stand::new(&ask.gate, key)?);
    }
    stands.get(&ask.gate).ok_or("no keeper stands there")?.step(feed)
}

/// The process: keep gates for the node on stdin and stdout until it goes. The
/// exit code: 0 when the node closed the pipe, 2 for a pipe that failed.
pub fn run_stdio() -> i32 {
    // On a thread of its own: Windows gives a program's first one a stack no
    // larger than what the engine may use of it.
    let keep = || serve(&mut io::stdin().lock(), &mut io::stdout().lock());
    let kept = std::thread::Builder::new().stack_size(4 * STACK_LIMIT).spawn(keep);
    match kept.and_then(|kept| kept.join().unwrap_or_else(|_| Err(io::Error::other("it panicked")))) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("🚏 ferry worker: {e}");
            2
        }
    }
}
