//! The real binary as the ferries' worker: `ssf-p2p-node --ferry-worker`
//! started as a child process and spoken to over its pipes, as the node does
//! (src/ferry_keeper.rs). Runs where `house-fold` is on.
#![cfg(feature = "house-fold")]

use std::io::{Read, Write};
use std::process::{Command, Stdio};

/// A request: its length, then a line that names the gate, then what the keeper there is told.
fn frame(ask: &str, feed: &str) -> Vec<u8> {
    let body = format!("{ask}\n{feed}");
    [&(body.len() as u32).to_le_bytes()[..], body.as_bytes()].concat()
}

#[test]
fn the_ferry_worker_keeps_a_gate_until_the_node_goes() {
    let mut worker = Command::new(env!("CARGO_BIN_EXE_ssf-p2p-node"))
        .arg("--ferry-worker")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let (mut to, mut from) = (worker.stdin.take().unwrap(), worker.stdout.take().unwrap());
    let mut ask = |ask: &str, feed: &str| {
        to.write_all(&frame(ask, feed)).unwrap();
        let mut len = [0; 4];
        from.read_exact(&mut len).unwrap();
        let mut answer = vec![0; u32::from_le_bytes(len) as usize];
        from.read_exact(&mut answer).unwrap();
        String::from_utf8(answer).unwrap()
    };
    let step = r#"{"now":1798502400000,"later":{"dock":0,"castOff":0,"write":0},"rooms":[],"settled":[]}"#;
    let nothing = r#"+{"rooms":[],"writes":[],"notes":[]}"#;
    assert_eq!(ask(r#"{"gate":"room-den","key":"key"}"#, step), nothing, "a gate no ferry calls at");
    assert_eq!(ask(r#"{"gate":"room-den"}"#, step), nothing, "its keeper stands there still");
    assert!(ask(r#"{"gate":"room-port"}"#, step).starts_with('-'), "nobody stands at another");
    // What breaks one keeper leaves the worker, and the other keepers in it, as they were.
    assert_eq!(ask(r#"{"gate":"room-port","key":"key"}"#, step), nothing);
    let deep = format!("{}{}", "[".repeat(200_000), "]".repeat(200_000));
    assert!(ask(r#"{"gate":"room-port"}"#, &deep).starts_with('-'), "it cannot read that");
    assert!(ask(r#"{"gate":"room-port"}"#, step).starts_with('-'), "and is gone");
    assert_eq!(ask(r#"{"gate":"room-den"}"#, step), nothing);
    drop(ask);
    drop(to);
    assert_eq!(worker.wait().unwrap().code(), Some(0), "it goes with the node");
}
