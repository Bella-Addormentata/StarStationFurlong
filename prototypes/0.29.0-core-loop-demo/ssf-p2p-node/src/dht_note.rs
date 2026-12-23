//! 📝 The page's note on the Mainline DHT: where the player was last, for
//! their other computers (src/lastRoomNote.ts).
//!
//! A player can play on several computers under one key. The game they close
//! takes its node with it, so the computer they open next has nobody to ask
//! where they were. The page therefore leaves a note on the DHT, whose nodes
//! keep an item for about two hours after it was last written (BEP 44).
//!
//! The note is the page's work: sealed, and signed by a key worked out from
//! the player's own and the hour. This node passes on an item it cannot read,
//! under a key that names no player, and the DHT's nodes see the same. What
//! the node adds is the way there, its own client on the DHT (main.rs
//! `own_dht`): a page has no UDP.
//!
//! Two routes, for a page the HTTP API allows and for nobody else:
//!  - `POST /api/dht/note` stores the signed item in its body, or refuses to
//!    where the page names a version ([`Put`]) and another one is there;
//!  - `GET /api/dht/note?k=<key>` hands over every version the DHT has, for
//!    the page to open and compare.
//!
//! Off with the DHT (`SSF_NO_DHT=1`): the page then goes by what it knows.

use std::time::Duration;

use base64::Engine as _;
use n0_future::StreamExt;
use n0_mainline::errors::PutMutableError;
use n0_mainline::{Dht, MutableItem};
use serde::{Deserialize, Serialize};
use tokio::io::AsyncReadExt;

use crate::blob_lane::{err_json, reply, Head};

/// The longest value an item may carry: a DHT node may refuse one whose
/// encoded form is over 1000 bytes, and `996:` is four of them.
pub(crate) const MAX_VALUE: usize = 996;
/// The longest body the page can send: the value in base64, the key and the
/// signature in hex, and the JSON around them.
const MAX_BODY: usize = 2048;
/// A read is given this long. One took 1 to 4 s on the real DHT when measured
/// (dht_knock.rs), and what came by then is kept.
const READ_WAIT: Duration = Duration::from_secs(12);
/// A write that has not ended in this long is no longer waited for (it took
/// up to 18 s from a home line whose node had just joined the DHT,
/// dht_knock.rs). It goes on in the DHT client all the same.
const WRITE_WAIT: Duration = Duration::from_secs(60);
/// Versions of one item a read keeps at most, the newest.
const VERSIONS_MAX: usize = 16;

/// One signed item, as the page writes and reads it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct WireNote {
    /// The key it is signed by, in hex.
    k: String,
    seq: i64,
    /// The signature, in hex.
    sig: String,
    /// The sealed value, in base64.
    v: String,
}

/// What a page sends to have an item stored.
#[derive(Debug, Deserialize)]
struct Put {
    #[serde(flatten)]
    note: WireNote,
    /// Only in place of this version, or where there is none (BEP 44 `cas`): of
    /// two computers of the player's that change the same list at the same time,
    /// the second one then reads it again first (src/myModulesTravel.ts).
    cas: Option<i64>,
}

/// What BEP 44 signs of an item with no salt.
fn signable(seq: i64, value: &[u8]) -> Vec<u8> {
    let mut out = format!("3:seqi{seq}e1:v{}:", value.len()).into_bytes();
    out.extend_from_slice(value);
    out
}

fn from_hex<const N: usize>(text: &str) -> Option<[u8; N]> {
    let mut out = [0u8; N];
    hex::decode_to_slice(text, &mut out).ok()?;
    Some(out)
}

impl WireNote {
    fn of(item: &MutableItem) -> Self {
        Self {
            k: hex::encode(item.key()),
            seq: item.seq(),
            sig: hex::encode(item.signature()),
            v: base64::engine::general_purpose::STANDARD.encode(item.value()),
        }
    }

    /// The item to store, or why this is none. The signature is checked here:
    /// the DHT's nodes would each refuse a bad one, and say less about it.
    fn item(&self) -> Result<MutableItem, &'static str> {
        let key = from_hex::<32>(&self.k).ok_or("no key")?;
        let sig = from_hex::<64>(&self.sig).ok_or("no signature")?;
        let value = base64::engine::general_purpose::STANDARD.decode(&self.v).map_err(|_| "no value")?;
        if value.is_empty() || value.len() > MAX_VALUE {
            return Err("the value is empty or too long");
        }
        if self.seq < 0 {
            return Err("no version number");
        }
        iroh::PublicKey::from_bytes(&key)
            .map_err(|_| "no key")?
            .verify(&signable(self.seq, &value), &iroh::Signature::from_bytes(&sig))
            .map_err(|_| "the signature is not that key's")?;
        Ok(MutableItem::new_signed_unchecked(key, sig, &value, self.seq, None))
    }
}

/// What a read of an item found: the versions it saw, newest first, and
/// whether the read got to its end in the time it had.
pub(crate) struct NoteRead {
    pub(crate) items: Vec<MutableItem>,
    pub(crate) complete: bool,
}

/// Every version of the item signed by `public` that the DHT handed over
/// within `within` ([`VERSIONS_MAX`] at most, the newest kept). `None` only
/// when the DHT client has stopped. What came early is kept when the tail is
/// slow.
pub(crate) async fn read_versions(dht: &Dht, public: &[u8; 32], within: Duration) -> Option<NoteRead> {
    let deadline = tokio::time::Instant::now() + within;
    let mut answers = match tokio::time::timeout_at(deadline, dht.get_mutable(public, None, None)).await {
        Ok(Ok(answers)) => answers,
        Ok(Err(_)) => return None,
        Err(_) => return Some(NoteRead { items: Vec::new(), complete: false }),
    };
    let mut items: Vec<MutableItem> = Vec::new();
    let complete = loop {
        match tokio::time::timeout_at(deadline, answers.next()).await {
            Ok(Some(item)) => {
                if !items.iter().any(|kept| kept.seq() == item.seq() && kept.value() == item.value()) {
                    items.push(item);
                    items.sort_by_key(|kept| std::cmp::Reverse(kept.seq()));
                    items.truncate(VERSIONS_MAX);
                }
            }
            Ok(None) => break true,
            Err(_) => break false,
        }
    };
    Some(NoteRead { items, complete })
}

/// The status and the body that answer a page which asks to store `note`.
async fn store(dht: &Dht, note: &WireNote, cas: Option<i64>) -> (&'static str, String) {
    let item = match note.item() {
        Ok(item) => item,
        Err(why) => return ("400 Bad Request", err_json(why)),
    };
    match tokio::time::timeout(WRITE_WAIT, dht.put_mutable(item, cas)).await {
        Ok(Ok(_)) => ("200 OK", serde_json::json!({ "ok": true }).to_string()),
        // Most of the DHT's nodes there hold a newer one, or another than `cas`:
        // another computer of the player's wrote since.
        Ok(Err(PutMutableError::Concurrency(_))) => ("409 Conflict", err_json("another note is there")),
        Ok(Err(e)) => ("503 Service Unavailable", err_json(&e.to_string())),
        Err(_) => ("504 Gateway Timeout", err_json("the DHT has not answered yet")),
    }
}

/// The same for one that asks for the note of `key`.
async fn fetch(dht: &Dht, key: &str) -> (&'static str, String) {
    let Some(public) = from_hex::<32>(key) else {
        return ("400 Bad Request", err_json("no key"));
    };
    match read_versions(dht, &public, READ_WAIT).await {
        Some(read) => {
            let notes: Vec<WireNote> = read.items.iter().map(WireNote::of).collect();
            ("200 OK", serde_json::json!({ "ok": true, "done": read.complete, "notes": notes }).to_string())
        }
        None => ("503 Service Unavailable", err_json("the DHT client has stopped")),
    }
}

pub(crate) fn is_route(path: &str) -> bool {
    path == "/api/dht/note"
}

/// Answer one of the two routes. `origin_ok` is the HTTP API's own rule for a
/// page; a request with no Origin is not one.
pub(crate) async fn handle_http(
    dht: Option<Dht>,
    socket: &mut tokio::net::TcpStream,
    head: Head,
    body_start: &[u8],
    origin_ok: bool,
    cors: &str,
) {
    if !origin_ok {
        return reply(socket, "403 Forbidden", cors, &err_json("not this node's page")).await;
    }
    let Some(dht) = dht else {
        return reply(socket, "503 Service Unavailable", cors, &err_json("the DHT is off on this node")).await;
    };
    let (status, body) = match head.method.as_str() {
        "GET" => fetch(&dht, head.query.get("k").map_or("", String::as_str)).await,
        "POST" => match read_body(socket, &head, body_start).await {
            Some(put) => store(&dht, &put.note, put.cas).await,
            None => ("400 Bad Request", err_json("no note")),
        },
        _ => ("405 Method Not Allowed", err_json("GET or POST")),
    };
    reply(socket, status, cors, &body).await;
}

async fn read_body(socket: &mut tokio::net::TcpStream, head: &Head, body_start: &[u8]) -> Option<Put> {
    let len = head.headers.get("content-length")?.parse::<usize>().ok().filter(|len| *len <= MAX_BODY)?;
    let mut body = body_start[..body_start.len().min(len)].to_vec();
    let mut buf = [0u8; MAX_BODY];
    while body.len() < len {
        let want = len - body.len();
        match tokio::time::timeout(Duration::from_secs(10), socket.read(&mut buf[..want])).await {
            Ok(Ok(n)) if n > 0 => body.extend_from_slice(&buf[..n]),
            _ => return None,
        }
    }
    serde_json::from_slice(&body).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use n0_mainline::{DhtBuilder, SigningKey};

    fn note(seed: u8, seq: i64, value: &[u8]) -> WireNote {
        WireNote::of(&MutableItem::new(&SigningKey::from_bytes(&[seed; 32]), value, seq, None))
    }

    #[test]
    fn a_note_the_page_signed_is_taken_as_it_is() {
        let wire = note(1, 1_766_390_400_000, &[7u8; MAX_VALUE]);
        let item = wire.item().expect("a good note");
        assert_eq!(WireNote::of(&item), wire);
    }

    #[test]
    fn anything_else_is_refused_before_it_goes_out() {
        let good = note(1, 5, b"sealed");
        for (bad, why) in [
            (WireNote { k: "zz".into(), ..good.clone() }, "no key"),
            (WireNote { sig: String::new(), ..good.clone() }, "no signature"),
            (WireNote { v: "*".into(), ..good.clone() }, "no value"),
            (WireNote { v: String::new(), ..good.clone() }, "the value is empty or too long"),
            (note(1, 5, &[7u8; MAX_VALUE + 1]), "the value is empty or too long"),
            (note(1, -1, b"sealed"), "no version number"),
            // Another version number, another value or another key is not what
            // was signed.
            (WireNote { seq: 6, ..good.clone() }, "the signature is not that key's"),
            (WireNote { v: note(1, 5, b"other").v, ..good.clone() }, "the signature is not that key's"),
            (WireNote { k: note(2, 5, b"sealed").k, ..good.clone() }, "the signature is not that key's"),
        ] {
            assert_eq!(bad.item().err(), Some(why));
        }
    }

    #[test]
    fn a_page_may_name_the_version_its_note_takes_the_place_of() {
        let good = note(1, 5, b"sealed");
        let mut body = serde_json::to_value(&good).expect("JSON");
        let read = |body: &serde_json::Value| serde_json::from_str::<Put>(&body.to_string()).ok().map(|put| (put.note, put.cas));
        assert_eq!(read(&body), Some((good.clone(), None)));
        body["cas"] = 4.into();
        assert_eq!(read(&body), Some((good, Some(4))));
        body["cas"] = "4".into();
        assert_eq!(read(&body), None);
    }

    /// The page signs with its own library (src/lastRoomNote.ts): the item in
    /// the file both read is one this node takes and the DHT's nodes would.
    #[test]
    fn the_pages_own_item_is_one() {
        #[derive(Deserialize)]
        struct Vector {
            item: WireNote,
        }
        let vector: Vector = serde_json::from_str(include_str!("../../src/lastRoomNote.vector.json")).expect("the vector");
        let item = vector.item.item().expect("the page's item");
        assert_eq!(item.value().len(), 992);
    }

    #[tokio::test]
    async fn one_computer_leaves_a_note_and_another_reads_the_newest() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let client = || {
            let mut builder = DhtBuilder::default();
            builder.bootstrap(&testnet.bootstrap);
            builder.build().expect("a DHT client")
        };
        let (one, other) = (client(), client());
        assert_eq!(one.bootstrapped().await, Ok(true));
        assert_eq!(other.bootstrapped().await, Ok(true));

        let first = note(3, 10, b"the first room");
        let (status, body) = fetch(&other, &first.k).await;
        assert_eq!((status, body.as_str()), ("200 OK", r#"{"done":true,"notes":[],"ok":true}"#));
        assert_eq!(store(&one, &first, None).await.0, "200 OK");
        let second = note(3, 20, b"the second room");
        assert_eq!(store(&other, &second, None).await.0, "200 OK");

        // The first computer, still on, writes its older note again.
        assert_eq!(store(&one, &first, None).await.0, "409 Conflict");
        let (status, body) = fetch(&one, &first.k).await;
        assert_eq!(status, "200 OK");
        let read: serde_json::Value = serde_json::from_str(&body).expect("JSON");
        assert_eq!(read["notes"][0], serde_json::to_value(&second).unwrap());
        // Another key has none, and a bad one is no question.
        assert_eq!(fetch(&one, &note(4, 1, b"x").k).await.1, r#"{"done":true,"notes":[],"ok":true}"#);
        assert_eq!(fetch(&one, "nothing").await.0, "400 Bad Request");
        assert_eq!(store(&one, &WireNote { seq: 30, ..second }, None).await.0, "400 Bad Request");
    }

    #[tokio::test]
    async fn of_two_computers_that_read_the_same_only_one_writes_over_it() {
        let testnet = n0_mainline::Testnet::new(8).await.expect("a DHT of our own");
        let client = || {
            let mut builder = DhtBuilder::default();
            builder.bootstrap(&testnet.bootstrap);
            builder.build().expect("a DHT client")
        };
        let (one, other) = (client(), client());
        assert_eq!(one.bootstrapped().await, Ok(true));
        assert_eq!(other.bootstrapped().await, Ok(true));

        // Both found nothing there, and then both found the first one's.
        let mut seen = 0;
        for seq in [10, 20] {
            assert_eq!(store(&one, &note(3, seq, b"by the one"), Some(seen)).await.0, "200 OK");
            assert_eq!(store(&other, &note(3, seq + 5, b"by the other"), Some(seen)).await.0, "409 Conflict");
            let read = read_versions(&other, &from_hex(&note(3, 0, b"").k).expect("a key"), READ_WAIT).await.expect("an answer");
            assert_eq!(read.items.iter().map(MutableItem::seq).collect::<Vec<_>>(), [seq]);
            seen = seq;
        }
    }
}
