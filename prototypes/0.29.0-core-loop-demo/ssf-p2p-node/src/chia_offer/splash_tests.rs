//! A pretended Splash program, one that is none, and offers that come in from
//! outside of the game.

use std::sync::{Arc, Mutex};

use chia_protocol::Bytes32;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::desk::Desk;
use super::kept::Book;
use super::ledger::{Ledger, BLOCK_SECS};
use super::splash::{api_listens_at, handle_http, is_route, Outside, MAX_ASSETS_ASKED};
use super::tests::{coins, mint, mint_as, units, why, without_an_end, Player};
use super::*;
use crate::chia_publish::WalletLease;

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
const HALF: u64 = 500_000_000_000;
/// A price that a lot's smallest part may have.
const PRICE: u64 = 10_000_000_000;

/// What Splash 0.3.0 says to an offer that it takes, to one that is none, and
/// to something else.
const TAKEN: &str = r#"{"success":true}"#;
const NO_OFFER: &str = r#"{"error":"Invalid offer format: not a valid bech32 string","success":false}"#;

/// A program at a port of this computer that gives every request the same
/// answer, and what it was asked.
struct Program {
    port: u16,
    asked: Arc<Mutex<Vec<String>>>,
}

impl Program {
    async fn says(answer: String) -> Self {
        Self::on(TcpListener::bind(("127.0.0.1", 0)).await.unwrap(), answer)
    }

    fn on(listener: TcpListener, answer: String) -> Self {
        let (port, asked) = (listener.local_addr().unwrap().port(), Arc::<Mutex<Vec<String>>>::default());
        let heard = asked.clone();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let request = whole_request(&mut socket).await;
                heard.lock().unwrap().push(request);
                if answer.is_empty() {
                    // It says nothing, and does not hang up either.
                    tokio::spawn(async move { socket.read_to_end(&mut Vec::new()).await });
                    continue;
                }
                let _ = socket.write_all(answer.as_bytes()).await;
            }
        });
        Self { port, asked }
    }

    fn asked(&self) -> Vec<String> {
        std::mem::take(&mut self.asked.lock().unwrap())
    }

    /// The bodies of what it was asked, each a post to Splash's address.
    fn handed(&self) -> Vec<serde_json::Value> {
        let read = |request: String| {
            let (head, body) = request.split_once("\r\n\r\n").unwrap();
            let head = crate::blob_lane::parse_head(head).unwrap();
            assert_eq!((head.method.as_str(), head.path.as_str()), ("POST", "/"));
            assert_eq!(head.headers["content-type"], "application/json", "Splash takes nothing else");
            assert_eq!(head.headers["host"], format!("127.0.0.1:{}", self.port));
            serde_json::from_str(body).unwrap()
        };
        self.asked().into_iter().map(read).collect()
    }
}

/// An answer as Splash's web server writes it.
fn http(status: &str, body: &str) -> String {
    format!("HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\ndate: Wed, 30 Dec 2026 21:00:00 GMT\r\n\r\n{body}", body.len())
}

async fn whole_request(socket: &mut TcpStream) -> String {
    let mut request = String::new();
    let mut buf = [0; 4096];
    loop {
        if let Some((head, body)) = request.split_once("\r\n\r\n") {
            let long = crate::blob_lane::parse_head(head).unwrap().headers.get("content-length").map_or(0, |len| len.parse().unwrap());
            if body.len() >= long {
                return request;
            }
        }
        match socket.read(&mut buf).await.unwrap() {
            0 => return request,
            n => request.push_str(std::str::from_utf8(&buf[..n]).unwrap()),
        }
    }
}

impl Player {
    async fn splash(&self, chain: &Ledger, port: u16) -> serde_json::Value {
        let reply = self.ask(chain, serde_json::json!({"op": "splash", "port": port})).await;
        assert!(reply.ok, "{reply:?}");
        serde_json::to_value(reply).unwrap()["splash"].take()
    }

    async fn show(&self, chain: &Ledger, text: &str, port: u16) -> OfferReply {
        self.ask(chain, serde_json::json!({"op": "show", "text": text, "port": port})).await
    }

    async fn heard(&self, chain: &Ledger, assets: &[Bytes32]) -> Vec<Outside> {
        let assets: Vec<String> = assets.iter().map(hex::encode).collect();
        let reply = self.ask(chain, serde_json::json!({"op": "heard", "assets": assets})).await;
        assert!(reply.ok, "{reply:?}");
        reply.outside.unwrap()
    }

    fn hears(&self, chain: &Ledger, text: &str) {
        self.book.ear.hear(text, chain.time());
    }

    /// Whole shares in parts of one share or more.
    async fn lot(&self, chain: &Ledger, asset: Bytes32, shares: u64) -> String {
        let ask = |op: &str| {
            serde_json::json!({"op": op, "give": units(asset, shares * 1000), "want": coins(shares * PRICE), "least": 1000, "ends": chain.time() + HOUR, "holds": MOST_AMOUNT})
        };
        self.ask(chain, ask("make")).await.offer.unwrap().text.unwrap()
    }
}

/// Two ports of this computer, one after the other.
async fn two_ports() -> [TcpListener; 2] {
    loop {
        let one = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let Some(next) = one.local_addr().unwrap().port().checked_add(1) else { continue };
        if let Ok(two) = TcpListener::bind(("127.0.0.1", next)).await {
            return [one, two];
        }
    }
}

/// The page is told whether a Splash program is there. It is asked something
/// that is no offer, so that nothing goes out by asking.
#[tokio::test]
async fn a_splash_program_is_told_from_any_other() {
    let (chain, ann) = (Ledger::new(), Player::new(1));
    let [one, two] = two_ports().await;
    let splash = Program::on(one, http("200 OK", NO_OFFER));
    let seen = ann.splash(&chain, splash.port).await;
    assert_eq!((&seen["runs"], &seen["heard"], seen.get("last")), (&true.into(), &0.into(), None));
    assert_eq!(splash.handed(), [serde_json::json!({})]);

    // The port after that one tells of its neighbors, if the player wants so.
    let told = r#"{"offers_broadcasted":2,"offers_received":0,"peers":3,"total_connections":4}"#;
    let beside = Program::on(two, http("200 OK", told));
    assert_eq!(ann.splash(&chain, splash.port).await["peers"], 3);
    assert!(beside.asked()[0].starts_with("GET / HTTP/1.1\r\n"));

    let not_there = {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        listener.local_addr().unwrap().port()
    };
    for port in [not_there, 0] {
        assert_eq!(ann.splash(&chain, port).await["runs"], false);
    }
    for (what, answer) in [
        ("a web page", "HTTP/1.1 200 OK\r\ncontent-type: text/html\r\n\r\n<h1>hello</h1>".to_string()),
        ("another program", http("200 OK", r#"{"peers":7}"#)),
        ("one that says success in words", http("200 OK", r#"{"success":"true"}"#)),
        ("no web server", "SSH-2.0-OpenSSH_9.6\r\n".into()),
        ("one with no end of words", http("200 OK", &format!("{}{TAKEN}", " ".repeat(20_000)))),
    ] {
        let [one, two] = two_ports().await;
        let (program, beside) = (Program::on(one, answer), Program::on(two, http("200 OK", told)));
        let seen = ann.splash(&chain, program.port).await;
        assert_eq!((&seen["runs"], seen.get("peers"), beside.asked().len()), (&false.into(), None, 0), "{what}");
    }
}

/// A program that takes a question and says nothing does not hold the page up
/// for long.
#[tokio::test(start_paused = true)]
async fn nobody_waits_long_for_an_answer() {
    let (chain, ann) = (Ledger::new(), Player::new(1));
    let program = Program::says(String::new()).await;
    let before = tokio::time::Instant::now();
    assert_eq!(ann.splash(&chain, program.port).await["runs"], false);
    assert!(before.elapsed() <= std::time::Duration::from_secs(5));
}

/// An offer goes to Splash as it is, whichever of the two kinds it is, and
/// only if it is the wallet's own and still stands.
#[tokio::test]
async fn only_an_offer_of_ones_own_that_stands_is_shown() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint(&chain, &ann, &[10_000, 20_000]);
    let whole = ann.make(&chain, units(shares, 10_000), coins(HALF)).await.text.unwrap();
    let lot = ann.lot(&chain, shares, 20).await;
    let [one, two] = two_ports().await;
    let (splash, beside) = (Program::on(one, http("200 OK", TAKEN)), Program::on(two, http("200 OK", r#"{"peers":0}"#)));
    for text in [&whole, &lot] {
        let shown = ann.show(&chain, &format!(" {text}\n"), splash.port).await;
        assert_eq!((shown.ok, shown.op.as_str(), shown.error), (true, "show", None));
        assert_eq!(splash.handed(), [serde_json::json!({ "offer": text })]);
        // It is linked with nobody yet, so nobody heard.
        let seen = shown.splash.unwrap();
        assert_eq!((seen.runs, seen.peers, beside.asked().len()), (true, Some(0), 1));
        // Ben has it from the market's board. It is not ben's to show.
        let no = ben.show(&chain, text, splash.port).await;
        assert_eq!((why(&no), splash.asked().len()), (OfferWhy::Refused, 0));
        // It is ann's on another computer as well, where only the wallet is
        // the same, and in capitals, as the page writes it every other time.
        let capitals = text.to_uppercase();
        assert!(ann.again().show(&chain, &capitals, splash.port).await.ok);
        assert_eq!((splash.handed(), beside.asked().len()), (vec![serde_json::json!({ "offer": capitals })], 1));
    }
    // A node without a wallet has none of its own.
    let (lease, book) = (WalletLease::new(), Book::default());
    let none = Desk { net: ChiaNet::Testnet11, wallet: None, no_wallet: &String::new, lease: &lease, book: &book, now: &|| chain.time() };
    let req = serde_json::from_value(serde_json::json!({"op": "show", "text": whole, "port": splash.port})).unwrap();
    assert_eq!((why(&none.answer(&chain, &req).await), splash.asked().len()), (OfferWhy::Refused, 0));
    assert_eq!(why(&ann.show(&chain, "", splash.port).await), OfferWhy::Refused);

    // What the program says to it, the player is told.
    let old = Program::says(http("200 OK", r#"{"error":"Invalid offer format: does not start with 'offer1'","success":false}"#)).await;
    let no = ann.show(&chain, &lot, old.port).await;
    assert_eq!((why(&no), no.error.as_deref()), (OfferWhy::Refused, Some("your Splash program did not take it: Invalid offer format: does not start with 'offer1'")));
    let other = Program::says(http("404 Not Found", r#"{"error":"no such thing"}"#)).await;
    assert_eq!(why(&ann.show(&chain, &lot, other.port).await), OfferWhy::NoSplash);
    assert_eq!(serde_json::to_value(OfferWhy::NoSplash).unwrap(), "nosplash");

    chain.wait(2 * HOUR);
    for text in [&whole, &lot] {
        for who in [&ann, &ann.again()] {
            assert_eq!((why(&who.show(&chain, text, splash.port).await), splash.asked().len()), (OfferWhy::Refused, 0), "its end is past");
        }
    }
}

/// What comes in from outside is there for a page that asks about those units,
/// as long as it may stand.
#[tokio::test]
async fn the_page_hears_of_the_units_that_it_knows() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let shares = mint_as(&chain, &ann, &[10_000, 20_000, 30_000], None);
    let asset = shares[0].info.asset_id;
    let other = mint(&chain, &ann, &[5_000]);
    chain.give(ben.home(), 2 * HALF);
    let whole = ann.make(&chain, units(asset, 10_000), coins(HALF)).await;
    let text = whole.text.clone().unwrap();
    let lot = ann.lot(&chain, asset, 20).await;
    let endless = without_an_end(&ann, &shares[2..], 3_000, HALF);
    let others = ann.make(&chain, units(other, 5_000), coins(HALF)).await.text.unwrap();
    for text in [&text, &lot.to_uppercase(), &endless, &others] {
        ben.hears(&chain, text);
        chain.farm(0);
    }
    // Not what the market sells: test coins, units for units, and no offer.
    ben.hears(&chain, &ann.again().make(&chain, units(other, 5_000), units(asset, 1)).await.text.unwrap());
    ben.hears(&chain, &ben.again().make(&chain, coins(HALF), units(asset, 1_000)).await.text.unwrap());
    ben.hears(&chain, "offer1qqr83wcuu2rykcmqvpsxygqqemhmlaekcenaz02ma6hs5w600dhjlvfjn477nkwz369h88kll73h37fefnwk3qqnz8s0lle0");
    ben.hears(&chain, "an offer you can't refuse");
    let last = chain.time();
    let seen = ben.splash(&chain, 0).await;
    assert_eq!((&seen["heard"], &seen["last"]), (&8.into(), &last.into()), "all of them are counted");

    let heard = ben.heard(&chain, &[asset]).await;
    assert_eq!(heard.iter().map(|offer| &offer.text).collect::<Vec<_>>(), [&endless, &lot, &text], "the latest first");
    assert_eq!((&heard[2].id, &heard[2].terms), (&whole.id, &whole.terms));
    assert_eq!((heard[1].terms.least, heard[0].terms.ends), (Some(1_000), None));
    assert_eq!(ben.heard(&chain, &[asset, other]).await.len(), 4);
    assert!(ben.heard(&chain, &[]).await.is_empty());
    assert!(ann.heard(&chain, &[asset]).await.is_empty(), "each hears with their own ears");

    // One that is heard again moves to the front, and is there once, also where
    // it comes in capitals the second time.
    chain.farm(0);
    ben.hears(&chain, &format!("{} ", text.to_uppercase()));
    let again = ben.heard(&chain, &[asset]).await;
    assert_eq!((again.len(), &again[0].text, again[0].at), (3, &text, chain.time()));
    // Their own come back to nobody: another computer of theirs may show them.
    for text in [&text, &lot, &endless] {
        ann.hears(&chain, text);
    }
    assert!(ann.heard(&chain, &[asset]).await.is_empty());
    let page = serde_json::to_value(&again[0]).unwrap();
    assert_eq!(page.as_object().unwrap().keys().collect::<Vec<_>>(), ["at", "ends", "give", "id", "text", "want"]);

    // Gone at its end, or a week after it was heard last.
    chain.wait(2 * HOUR);
    assert_eq!(ben.heard(&chain, &[asset]).await.iter().map(|offer| &offer.text).collect::<Vec<_>>(), [&endless]);
    ben.hears(&chain, &text);
    assert_eq!(ben.heard(&chain, &[asset]).await.len(), 1, "nor does it come back");
    chain.wait(7 * DAY - 3 * HOUR);
    ben.hears(&chain, &endless);
    chain.wait(7 * DAY - BLOCK_SECS);
    assert_eq!(ben.heard(&chain, &[asset]).await.len(), 1);
    chain.wait(BLOCK_SECS);
    assert!(ben.heard(&chain, &[asset]).await.is_empty());

    let many = vec![asset; MAX_ASSETS_ASKED + 1].iter().map(hex::encode).collect::<Vec<_>>();
    assert_eq!(why(&ben.ask(&chain, serde_json::json!({"op": "heard", "assets": many})).await), OfferWhy::Refused);
}

/// 🌊 Somebody sends a flood. Units that the page asks about stay, and those of
/// one kind do not push out the others.
#[tokio::test]
async fn a_flood_leaves_the_others_where_they_are() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let asset = mint(&chain, &ann, &[10_000]);
    let text = ann.make(&chain, units(asset, 10_000), coins(HALF)).await.text.unwrap();
    ben.hears(&chain, &text);
    let honest = ben.heard(&chain, &[asset]).await.remove(0);
    let made_up = |of: Bytes32, n: usize| Outside { text: format!("{of}, {n}"), terms: Terms { give: units(of, 1), ..honest.terms.clone() }, ..honest.clone() };
    let now = chain.time();
    let (many, watched) = (Bytes32::new([7; 32]), Bytes32::new([8; 32]));
    // (The same one can come in twice at the same moment.)
    for _ in 0..2 {
        ben.book.ear.keep(made_up(watched, 0), now);
    }
    for n in 0..150 {
        ben.book.ear.keep(made_up(many, n), now);
    }
    let heard = ben.heard(&chain, &[asset, many, watched]).await;
    assert_eq!(heard.len(), MAX_OFFERS_ASKED + 2);
    assert_eq!((&heard[0].text, &heard[MAX_OFFERS_ASKED - 1].text), (&format!("{many}, 149"), &format!("{many}, 118")), "the latest of them");
    // Now of a kind each: those that nobody asked about go first.
    assert_eq!(ben.heard(&chain, &[asset, watched]).await.len(), 2);
    let kinds: Vec<Bytes32> = (0..600u32).map(|n| Bytes32::new(*blake3::hash(&n.to_be_bytes()).as_bytes())).collect();
    for kind in &kinds {
        ben.book.ear.keep(made_up(*kind, 0), now);
    }
    assert_eq!(ben.heard(&chain, &[asset, watched]).await.len(), 2);
    let left = ben.heard(&chain, &kinds[536..]).await;
    assert_eq!((left.len(), &left[0].text), (64, &format!("{}, 0", kinds[599])));
    assert!(ben.heard(&chain, &kinds[..64]).await.is_empty() && ben.heard(&chain, &[many]).await.is_empty());

    // What is over by now takes nobody's place.
    let ear = &Player::new(4).book.ear;
    let until = |ends: Option<u64>, n: usize| Outside { terms: Terms { ends, ..honest.terms.clone() }, ..made_up(asset, n) };
    ear.keep(until(None, 0), now);
    for n in 1..MAX_OFFERS_ASKED {
        ear.keep(until(Some(now + HOUR), n), now);
    }
    ear.keep(until(Some(now), 100), now);
    assert_eq!(ear.len(), MAX_OFFERS_ASKED);
    ear.keep(until(None, 101), now + HOUR);
    assert_eq!(ear.len(), 2);

    // Not more than so many are even read in a second, and that is over soon.
    let cid = Player::new(3);
    for _ in 0..500 {
        cid.hears(&chain, "nonsense");
    }
    cid.hears(&chain, &text);
    assert!(cid.heard(&chain, &[asset]).await.is_empty());
    assert_eq!(cid.splash(&chain, 0).await["heard"], 501);
    chain.wait(BLOCK_SECS);
    cid.hears(&chain, &text);
    assert_eq!(cid.heard(&chain, &[asset]).await.len(), 1);
    // (One that is known already takes nobody's place.)
    chain.wait(BLOCK_SECS);
    let lot = ann.lot(&chain, mint(&chain, &ann, &[2_000]), 2).await;
    for _ in 0..50 {
        cid.hears(&chain, &text);
    }
    cid.hears(&chain, &lot);
    assert_eq!(cid.book.ear.len(), 2);
}

/// What the node's web server answers to `request` at its port 8080.
async fn knock(who: &Player, no: Option<&str>, now: u64, request: &str) -> (u16, serde_json::Value) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let mut client = TcpStream::connect(listener.local_addr().unwrap()).await.unwrap();
    client.write_all(request.as_bytes()).await.unwrap();
    client.shutdown().await.unwrap();
    let (mut socket, _) = listener.accept().await.unwrap();
    // (As much as one read brings, as start_http_api_server has it.)
    let mut buf = vec![0; 4096];
    let n = socket.read(&mut buf).await.unwrap();
    let end = buf[..n].windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    let head = crate::blob_lane::parse_head(std::str::from_utf8(&buf[..end]).unwrap()).unwrap();
    assert!(is_route(&head.path) && !is_route("/api/splash/x") && !is_route("/api"));
    handle_http(&who.book, no, 8080, now, &mut socket, head, &buf[end + 4..n]).await;
    drop(socket);
    let mut answer = String::new();
    client.read_to_string(&mut answer).await.unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    assert!(!head.to_ascii_lowercase().contains("access-control"), "no page is let in");
    (head.split(' ').nth(1).unwrap().parse().unwrap(), serde_json::from_str(body).unwrap())
}

/// A request as Splash 0.3.0 makes it, with `lines` beside or in place of its
/// own.
fn hook(method: &str, host: &str, lines: &str, body: &str) -> String {
    format!("{method} /api/splash HTTP/1.1\r\n{lines}accept: */*\r\nhost: {host}\r\ncontent-length: {}\r\n\r\n{body}", body.len())
}

const JSON: &str = "content-type: application/json\r\n";

/// 🚪 What the web server's route lets in: a program on this computer that
/// hands over an offer, and no website, whatever it says that it is.
#[tokio::test]
async fn a_splash_program_hands_offers_over_and_no_website_does() {
    let (chain, ann, ben) = (Ledger::new(), Player::new(1), Player::new(2));
    let asset = mint(&chain, &ann, &[10_000]);
    let text = ann.make(&chain, units(asset, 10_000), coins(HALF)).await.text.unwrap();
    let body = serde_json::json!({ "offer": text }).to_string();
    let now = chain.time();
    let here = "127.0.0.1:8080";
    let padded = format!("{}{body}", " ".repeat(9_000));
    let endless = hook("POST", here, JSON, "").replace("content-length: 0", "content-length: 200000");
    let half = hook("POST", here, JSON, &body).replace(&body, &body[..100]);
    for (what, no, request, status) in [
        ("a website", None, hook("POST", here, &format!("{JSON}Origin: https://example.com\r\n"), &body), 403),
        ("the game's own page", None, hook("POST", here, &format!("{JSON}origin: http://localhost:5173\r\n"), &body), 403),
        ("a page with no name", None, hook("POST", here, &format!("{JSON}Origin: null\r\n"), &body), 403),
        ("a name that somebody pointed here", None, hook("POST", "example.com:8080", JSON, &body), 403),
        ("another port", None, hook("POST", "127.0.0.1:8081", JSON, &body), 403),
        ("no host", None, hook("POST", here, JSON, &body).replace("host: 127.0.0.1:8080\r\n", ""), 403),
        ("a look", None, hook("GET", here, JSON, ""), 405),
        ("a question before a post", None, hook("OPTIONS", here, "", ""), 405),
        ("a form", None, hook("POST", here, "content-type: text/plain\r\n", &body), 415),
        ("no word on what it is", None, hook("POST", here, "", &body), 415),
        ("no word on how long it is", None, hook("POST", here, JSON, "").replace("content-length: 0\r\n", ""), 411),
        ("too much", None, endless, 413),
        ("half of it", None, half, 400),
        ("no JSON", None, hook("POST", here, JSON, &text), 400),
        ("no offer in it", None, hook("POST", here, JSON, r#"{"offer":5}"#), 400),
        ("Chia is off", Some("Chia is off on this computer"), hook("POST", here, JSON, &body), 403),
    ] {
        let (got, said) = knock(&ben, no, now, &request).await;
        assert_eq!(got, status, "{what}");
        assert!(said["error"].as_str().is_some_and(|words| no.is_none_or(|no| words == no)), "{what}: {said}");
    }
    assert_eq!(ben.splash(&chain, 0).await["heard"], 0, "nothing of all that counts");

    // (What follows the first one is another request.)
    for (host, body, more) in [(here, &body, "GET / HTTP/1.1\r\n"), ("localhost:8080", &body, ""), ("[::1]:8080", &padded, "")] {
        let request = hook("POST", host, JSON, body) + more;
        assert_eq!(knock(&ben, None, now, &request).await, (200, serde_json::json!({"ok": true})), "{host}");
    }
    assert_eq!(ben.splash(&chain, 0).await["heard"], 3);
    assert_eq!(ben.heard(&chain, &[asset]).await[0].text, text);
    // And it can be taken as any other.
    chain.give(ben.home(), 2 * HALF);
    assert!(ben.take(&chain, &text, units(asset, 10_000), coins(HALF)).await.ok);

    // The page tells the player where to have it sent, once that is known.
    assert_eq!(ben.splash(&chain, 0).await.get("hook"), None);
    api_listens_at(8081);
    assert_eq!(ben.splash(&chain, 0).await["hook"], "http://127.0.0.1:8081/api/splash");
}

/// A program that hands half an offer over and then says nothing more is not
/// waited for.
#[tokio::test(start_paused = true)]
async fn nobody_waits_long_for_the_rest_of_an_offer() {
    let ben = Player::new(2);
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let mut client = TcpStream::connect(listener.local_addr().unwrap()).await.unwrap();
    let (mut socket, _) = listener.accept().await.unwrap();
    let request = hook("POST", "127.0.0.1:8080", JSON, r#"{"offer":"offer1"}"#);
    let (head, body) = request.split_once("\r\n\r\n").unwrap();
    // The whole of one is taken at once, though nobody hangs up. (Splash
    // doesn't.)
    for (rest, secs, answers) in [(&body[9..], 0, "HTTP/1.1 200 "), ("", 11, "HTTP/1.1 400 ")] {
        client.write_all(rest.as_bytes()).await.unwrap();
        if !rest.is_empty() {
            socket.readable().await.unwrap(); // (the clock runs only while nobody has anything to do)
        }
        let before = tokio::time::Instant::now();
        handle_http(&ben.book, None, 8080, 0, &mut socket, crate::blob_lane::parse_head(head).unwrap(), &body.as_bytes()[..9]).await;
        assert!(before.elapsed().as_secs() <= secs);
        let mut answer = [0; 512];
        let n = client.read(&mut answer).await.unwrap();
        assert!(answer.starts_with(answers.as_bytes()), "{}", String::from_utf8_lossy(&answer[..n]));
    }
}
