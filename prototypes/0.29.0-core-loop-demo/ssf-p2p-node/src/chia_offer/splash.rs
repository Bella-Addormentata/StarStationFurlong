//! ⛓️📣 Offers outside of the game, by way of Splash
//! (<https://github.com/dexie-space/splash>): a program of its own that the
//! player runs beside the game. Such programs hand Chia's offers from one
//! computer to the next, with no server between them, and any wallet can
//! listen there. So whoever does not play can buy as well, and sell.
//!
//! The node talks to that program alone, at a port of this very computer that
//! the page names. It starts none and looks for none by itself.
//!
//! **Out:** `show` hands over an offer of this wallet's own that still stands.
//! Never somebody else's: where an offer is shown is for whoever made it to
//! say. Splash keeps nothing. It tells those who are linked with it right then,
//! so an offer has to be shown again and again for as long as it stands.
//!
//! **In:** Splash hands each offer that it hears to an address of the player's
//! choice (`--offer-hook`), here `POST /api/splash`. Anybody can send anything
//! through it. So what comes is read as strictly as any other offer, only units
//! for test coins are kept, not many of them, and in memory alone ([`Ear`]).
//! `heard` tells the page of those whose units it names: which units are the
//! shares of a company is not for an offer to say.

use std::collections::HashSet;
use std::net::Ipv4Addr;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use chia_protocol::Bytes32;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::desk::{Desk, Refused, Said};
use super::form::Side;
use super::kept::Book;
use super::*;
use crate::blob_lane::{err_json, reply, Head};
use crate::chia_publish::our_puzzle_hash;

/// Where Splash hands over what it hears.
const ROUTE: &str = "/api/splash";

/// The port of the HTTP API, once it listens (main.rs).
static API_PORT: AtomicU16 = AtomicU16::new(0);

/// How long Splash may take to answer. It does so at once.
const ANSWER_WAIT: Duration = Duration::from_secs(4);

/// The longest answer that is read.
const MAX_ANSWER: u64 = 16 * 1024;

/// The longest body that is taken in. Splash lets no longer offer through.
const MAX_BODY: usize = 128 * 1024;

/// How many offers from outside are kept, …
const MAX_HEARD: usize = 500;

/// …and how many of the same units: a page can ask what became of all of those
/// in one go, and they do not push out the others.
const MAX_OF_ONE: usize = MAX_OFFERS_ASKED;

/// How many texts are read in one second. (Whoever sends more than that sends
/// no offers of shares.)
const MAX_A_SECOND: u32 = 20;

/// The most units that one `heard` may name.
pub(super) const MAX_ASSETS_ASKED: usize = 64;

/// The Splash program, as `splash` finds it.
#[derive(Serialize, Debug, Clone, PartialEq, Eq, Default)]
pub struct SplashSeen {
    /// One answers at that port.
    pub runs: bool,
    /// How many others it is linked with, if it tells: at the port after that
    /// one (`--listen-metrics`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peers: Option<u64>,
    /// Where it has to hand over what it hears.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hook: Option<String>,
    /// How many offers of any kind came in there in this run…
    pub heard: u64,
    /// …and when the last one did, unix seconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last: Option<u64>,
}

/// An offer from outside of the game.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Outside {
    /// Its name here: the SHA-256 of its text, hex.
    pub id: String,
    pub text: String,
    #[serde(flatten)]
    pub terms: Terms,
    /// When it was heard last, unix seconds.
    pub at: u64,
    /// Where the coins lie that it is made out of.
    #[serde(skip)]
    pub(super) homes: Vec<Bytes32>,
}

impl Outside {
    /// What `text` says at `now`, if it is an offer.
    fn read(text: &str, now: u64) -> Option<Self> {
        let (id, terms, coins) = match Said::read(text)? {
            Said::Whole(offered) => (offered.id.clone(), offered.terms(), offered.coins),
            Said::Lot(lot) => (lot.id.clone(), lot.terms(), lot.coins),
        };
        let homes = coins.iter().map(|coin| coin.puzzle_hash).collect();
        Some(Self { id, text: text.to_string(), terms, at: now, homes })
    }

    /// Whether it may still stand at `now`. One without an end is given up a
    /// week after it was heard last, which is as long as an offer of the
    /// game's stands at most.
    fn stands_at(&self, now: u64) -> bool {
        now < self.terms.ends.unwrap_or(self.at.saturating_add(MOST_OFFER_SECS))
    }

    fn is_of(&self, units: &str) -> bool {
        self.terms.give.asset.as_deref() == Some(units)
    }

    /// Whether it is made out of coins of the wallet `us`.
    fn is_ours(&self, us: Bytes32) -> bool {
        Side::of(&self.terms.give).is_ok_and(|give| self.homes.iter().all(|home| *home == give.puzzle_hash_at(us)))
    }
}

/// What this run has heard from outside.
#[derive(Default)]
pub(super) struct Ear(Mutex<Heard>);

#[derive(Default)]
struct Heard {
    /// The latest last.
    offers: Vec<Outside>,
    /// The units that the page asked for last.
    asked: HashSet<String>,
    /// How many came in, and when the last one did.
    count: u64,
    last: Option<u64>,
    /// How many were read in this second.
    reading: (u64, u32),
}

impl Ear {
    /// Splash handed `text` over at `now`.
    pub(super) fn hear(&self, text: &str, now: u64) {
        let text = text.trim();
        {
            let mut heard = self.0.lock().unwrap();
            heard.count += 1;
            heard.last = Some(now);
            if let Some(known) = heard.offers.iter().position(|offer| offer.text == text) {
                let known = heard.offers.remove(known);
                heard.offers.push(Outside { at: now, ..known });
                return;
            }
            if heard.reading.0 != now {
                heard.reading = (now, 0);
            }
            heard.reading.1 += 1;
            if heard.reading.1 > MAX_A_SECOND {
                return;
            }
        }
        if let Some(offer) = Outside::read(text, now).filter(|offer| offer.terms.want.asset.is_none()) {
            self.keep(offer, now);
        }
    }

    /// Keep `new`, if it gives units and may still stand at `now`.
    pub(super) fn keep(&self, new: Outside, now: u64) {
        let Some(units) = new.terms.give.asset.clone() else { return };
        let mut heard = self.0.lock().unwrap();
        let Heard { offers, asked, .. } = &mut *heard;
        // (Two that come at the same time can be the same.)
        offers.retain(|offer| offer.stands_at(now) && offer.text != new.text);
        if new.stands_at(now) {
            offers.push(new);
        }
        // The oldest of too many goes.
        if offers.iter().filter(|offer| offer.is_of(&units)).count() > MAX_OF_ONE {
            offers.remove(offers.iter().position(|offer| offer.is_of(&units)).unwrap_or_default());
        }
        if offers.len() > MAX_HEARD {
            let is_asked = |offer: &Outside| offer.terms.give.asset.as_ref().is_some_and(|units| asked.contains(units));
            offers.remove(offers.iter().position(|offer| !is_asked(offer)).unwrap_or_default());
        }
    }

    /// Those that give units of `assets` and may still stand at `now`, the
    /// latest first, but for the ones of the wallet `us`.
    fn of(&self, assets: &[String], us: Option<Bytes32>, now: u64) -> Vec<Outside> {
        let mut heard = self.0.lock().unwrap();
        heard.asked = assets.iter().cloned().collect();
        let is_one = |offer: &&Outside| assets.iter().any(|units| offer.is_of(units)) && offer.stands_at(now) && !us.is_some_and(|us| offer.is_ours(us));
        heard.offers.iter().rev().filter(is_one).cloned().collect()
    }
}

impl Desk<'_> {
    /// What there is of a Splash program at the port `req.port`, and of what it
    /// handed over.
    pub(super) async fn splash(&self, req: &OfferRequest) -> SplashSeen {
        let runs = asked(req.port, &posting(req.port, "{}")).await.is_some_and(|answer| answer["success"].is_boolean());
        self.program(req.port, runs).await
    }

    /// …where one does run at `port`, or does not.
    async fn program(&self, port: u16, runs: bool) -> SplashSeen {
        let beside = port.checked_add(1).filter(|_| runs);
        let peers = match beside {
            Some(port) => asked(port, &format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n")).await.and_then(|told| told["peers"].as_u64()),
            None => None,
        };
        let hook = Some(API_PORT.load(Ordering::Relaxed)).filter(|port| *port > 0).map(|port| format!("http://127.0.0.1:{port}{ROUTE}"));
        let heard = self.book.ear.0.lock().unwrap();
        SplashSeen { runs, peers, hook, heard: heard.count, last: heard.last }
    }

    /// Hand this wallet's own offer `req.text` to the Splash program at the
    /// port `req.port`. That it took it does not say that anybody heard: with
    /// no `peers` nobody did.
    pub(super) async fn show(&self, req: &OfferRequest) -> Result<SplashSeen, Refused> {
        let (now, text) = ((self.now)(), req.text.trim());
        // (One that the wallet made on a computer that is gone is in no book of
        // this node's.)
        let is_kept = self.book.own().iter().any(|own| own.text == text && now < own.ends);
        let is_ours = |us| Outside::read(text, now).is_some_and(|offer| offer.stands_at(now) && offer.is_ours(our_puzzle_hash(us)));
        if !is_kept && !self.wallet.is_some_and(is_ours) {
            return Err(Refused::new(OfferWhy::Refused, "only an offer of your own that still stands is shown outside of the game"));
        }
        let answer = asked(req.port, &posting(req.port, &serde_json::json!({ "offer": text }).to_string())).await.unwrap_or_default();
        match answer["success"].as_bool() {
            Some(true) => Ok(self.program(req.port, true).await),
            Some(false) => Err(Refused::new(OfferWhy::Refused, format!("your Splash program did not take it: {}", answer["error"].as_str().unwrap_or("it does not say why")))),
            None => Err(Refused::new(OfferWhy::NoSplash, format!("no Splash program answers at port {} of this computer", req.port))),
        }
    }

    /// The offers from outside that give units of `req.assets`.
    pub(super) fn heard(&self, req: &OfferRequest) -> Result<Vec<Outside>, Refused> {
        if req.assets.len() > MAX_ASSETS_ASKED {
            return Err(Refused::new(OfferWhy::Refused, format!("name {MAX_ASSETS_ASKED} kinds of units at most")));
        }
        Ok(self.book.ear.of(&req.assets, self.wallet.map(our_puzzle_hash), (self.now)()))
    }
}

/// The request that hands the JSON `body` to Splash at `port`.
fn posting(port: u16, body: &str) -> String {
    format!("POST / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
}

/// What the program at `port` of this computer answers to `request`, if that is
/// JSON and comes in time.
async fn asked(port: u16, request: &str) -> Option<serde_json::Value> {
    let talk = async {
        let mut socket = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await.ok()?;
        socket.write_all(request.as_bytes()).await.ok()?;
        let mut answer = Vec::new();
        // (What came counts, however the other side hangs up.)
        let _ = socket.take(MAX_ANSWER).read_to_end(&mut answer).await;
        let body = answer.windows(4).position(|end| end == b"\r\n\r\n")? + 4;
        serde_json::from_slice(&answer[body..]).ok()
    };
    tokio::time::timeout(ANSWER_WAIT, talk).await.ok()?
}

/// The HTTP API listens at `port`.
pub(crate) fn api_listens_at(port: u16) {
    API_PORT.store(port, Ordering::Relaxed);
}

pub(crate) fn is_route(path: &str) -> bool {
    path == ROUTE
}

/// Answer a program that hands an offer over at the HTTP API's `port`. `no`:
/// why none is taken in here.
pub(crate) async fn handle_http(book: &Book, no: Option<&str>, port: u16, now: u64, socket: &mut TcpStream, head: Head, body_start: &[u8]) {
    let (status, body) = match offer_in(no, port, socket, &head, body_start).await {
        Ok(text) => {
            book.ear.hear(&text, now);
            ("200 OK", serde_json::json!({ "ok": true }).to_string())
        }
        Err((status, why)) => (status, err_json(why)),
    };
    reply(socket, status, "", &body).await;
}

/// The offer in a request. A browser names the page that asks (`Origin`) with
/// everything that it posts, and Splash is no page: no website gets in here,
/// nor does the game's own.
async fn offer_in<'a>(no: Option<&'a str>, port: u16, socket: &mut TcpStream, head: &Head, body_start: &[u8]) -> Result<String, (&'static str, &'a str)> {
    let named = |name: &str| head.headers.get(name).map_or("", String::as_str);
    if head.headers.contains_key("origin") || !crate::chia_wallet_switch::is_local_host(named("host"), port) {
        return Err(("403 Forbidden", "only a Splash program on this computer hands offers over here"));
    }
    if head.method != "POST" {
        return Err(("405 Method Not Allowed", "POST"));
    }
    if !named("content-type").starts_with("application/json") {
        return Err(("415 Unsupported Media Type", "JSON"));
    }
    if let Some(why) = no {
        return Err(("403 Forbidden", why));
    }
    let len = named("content-length").parse::<usize>().map_err(|_| ("411 Length Required", "how long is it?"))?;
    if len > MAX_BODY {
        return Err(("413 Content Too Large", "that is no offer"));
    }
    let mut body = body_start[..body_start.len().min(len)].to_vec();
    let rest = (len - body.len()) as u64;
    let read = tokio::time::timeout(Duration::from_secs(10), socket.take(rest).read_to_end(&mut body)).await;
    let whole = matches!(read, Ok(Ok(_))) && body.len() == len;
    let offer = whole.then(|| serde_json::from_slice::<serde_json::Value>(&body).ok()).flatten();
    offer.as_ref().and_then(|offer| offer["offer"].as_str()).map(str::to_string).ok_or(("400 Bad Request", "no offer"))
}
