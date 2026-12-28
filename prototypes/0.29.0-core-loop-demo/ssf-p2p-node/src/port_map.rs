//! 🔓 A port on the router, for as long as the node runs (reachability rung 1).
//!
//! A home router lets nobody in to whom no computer behind it has sent
//! anything. Many routers pass one of their own ports on to a computer that
//! asks for it (UPnP), and whoever dials that port reaches the computer: a
//! newcomer gets into a room through it at once, in place of knocking first
//! and waiting for it to open (dht_knock.rs).
//!
//! iroh asks the router too, and did it for this node until v0.62.0. Without a
//! relay, and this node has none, it asks once, as it binds its socket
//! (iroh 1.0.1, socket.rs, `DirectAddrUpdateState::run` returns before it asks
//! again), and gives the router one second to answer a search in which UPnP
//! allows it three. A node that got no port then had none until it was started
//! again. On 2026-12-27 that was so on a computer whose router had given it one
//! earlier that day. That rule still stood, as it does for two hours, but iroh
//! asks for another outside port at every start.
//!
//! So the node asks by itself, and iroh's own asking is off (main.rs):
//! - **Until it has a port**: after five seconds, ten and so on, at last every
//!   five minutes ([`WAITS`]).
//! - **For a port that is this computer's at every start** ([`own_port`]).
//!   Where the router refuses it, a rule that leads here already is taken up
//!   again, whatever its port is: an earlier run left it.
//! - **Not for the port with the game's own number.** Somebody may have it
//!   passed on by hand, to this computer or to another one of the home. Not
//!   every router shows such a rule here, and one may take a second for the
//!   same port and go by the first.
//! - **While it has one, too** ([`RENEW`]): a router that was restarted knows
//!   no rules any more. And at once when this computer gets another address,
//!   at home or outside.
//! - A rule that somebody made by hand for the game here is left as it is.
//! - The port goes **back to the router** as the node is stopped
//!   ([`give_back`]).
//! - **The other ports that earlier runs left open are closed** ([`close`]). Up
//!   to v0.62.0 every start left one, and not every router closes them when
//!   their time is up. On 2026-12-28 one still had that of a node stopped two
//!   hours and two minutes before. It shows two hours to go for each rule,
//!   however old that is.

use std::collections::BTreeSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::Arc;
use std::time::{Duration, Instant};

use igd_next::aio::tokio::{search_gateway, Tokio};
use igd_next::aio::Gateway;
use igd_next::{AddPortError, PortMappingProtocol, RemovePortError, SearchOptions};
use iroh::{Endpoint, PublicKey, Watcher};
use n0_future::{FuturesUnordered, StreamExt};

use crate::ReachState;

type Router = Gateway<Tokio>;

/// Where every router that speaks UPnP listens for searches.
const SEARCH_AT: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(239, 255, 255, 250)), 1900);
/// How long a search waits. The router may take three seconds to answer it, and
/// is then asked for what it can do.
const SEARCH: Duration = Duration::from_secs(6);
/// How long the router has for everything it is asked at one time.
const ASKING: Duration = Duration::from_secs(20);
/// How long it has to take a port back. The app stops the node a second and a
/// half after it said so.
const GIVING_BACK: Duration = Duration::from_millis(800);
/// How long a rule stands if nobody asks for it again.
const LEASE: Duration = Duration::from_secs(2 * 60 * 60);
/// How soon the node asks again while it has a port.
const RENEW: Duration = Duration::from_secs(20 * 60);
/// How soon it asks again while it has none: after the first try, the second
/// and so on, and after the last of these every time.
const WAITS: [Duration; 6] = [
    Duration::from_secs(5),
    Duration::from_secs(10),
    Duration::from_secs(20),
    Duration::from_secs(40),
    Duration::from_secs(60),
    Duration::from_secs(300),
];
/// How long a computer that changes its network has to settle.
const SETTLING: Duration = Duration::from_secs(1);
/// The name of the node's rules in the router's list, and the one they had up
/// to v0.62.0. Neither is one that somebody would give a rule of their own.
const NAMES: [&str; 2] = ["StarStation Furlong (UPnP)", "iroh-portmap"];
/// How many rules of the router's are read at most, and for how long: it says
/// them one by one.
const RULES_MAX: u32 = 64;
const READING: Duration = Duration::from_secs(6);

/// One of the router's rules for UDP.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Rule {
    /// The router's own port.
    outside: u16,
    /// Where it leads. None if that can't be told: somebody switched it off, or
    /// it has a computer's name in place of an address.
    to: Option<SocketAddrV4>,
    /// Whether it has the name of the node's rules.
    named: bool,
    /// Whether it runs out, as one that a program asked for does and one that
    /// somebody made by hand doesn't.
    runs_out: bool,
}

/// A port that the router passes on to the game's here.
#[derive(Debug)]
pub(crate) struct Given {
    /// Where others reach this computer by it.
    pub(crate) outside: SocketAddrV4,
    router: Router,
    /// Where the rule leads: this computer's address at home, the game's port.
    to: SocketAddrV4,
    /// Whether the node asked for the rule, and so gives it back.
    asked_for: bool,
    /// Whether the router says that the port outside with the game's own number
    /// leads to somebody else.
    elsewhere: bool,
    /// The router's other ports that lead to the same and have the name of the
    /// node's rules: earlier runs left them open.
    left: Vec<u16>,
    /// How long it stands if the router isn't reached any more.
    until: Instant,
}

impl Given {
    /// Whether it leads nowhere by now: it has run out, or this computer has
    /// another address in the router's network, or is in another one.
    fn lost(&self) -> bool {
        self.until < Instant::now() || own_ipv4_toward(self.router.addr) != Some(*self.to.ip())
    }

    /// Where others reach this computer by it, if the internet does. A router
    /// that stands behind another one has no public address to be dialed at.
    pub(crate) fn public(&self) -> Option<SocketAddr> {
        crate::ipv4_is_public(*self.outside.ip()).then_some(SocketAddr::V4(self.outside))
    }

    /// Whether the router says that `addr` leads to somebody else: this home's
    /// address with the game's own port, where another computer here has that.
    pub(crate) fn leads_elsewhere(&self, addr: SocketAddr) -> bool {
        self.elsewhere && addr == SocketAddr::from((*self.outside.ip(), self.to.port()))
    }
}

/// The outside port that is this computer's own on every router: the same at
/// every start, and another one than that of the other computers behind it.
fn own_port(node: &PublicKey) -> u16 {
    let id = node.as_bytes();
    // The dynamic ports, 49152 and up.
    0xc000 | u16::from_be_bytes([id[0], id[1]])
}

/// This computer's address in the network that leads to `there`. Nothing is
/// sent.
fn own_ipv4_toward(there: SocketAddr) -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect(there).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(own) if !own.is_unspecified() => Some(own),
        _ => None,
    }
}

/// The IPv4 addresses this computer is known by, at home and outside, but for
/// the one that the router says itself.
fn own_ipv4s(endpoint: &Endpoint, reach: &ReachState) -> BTreeSet<Ipv4Addr> {
    let routers = reach.given.lock().unwrap().as_ref().map(|given| *given.outside.ip());
    let addrs = endpoint.addr();
    let ipv4 = |addr: &SocketAddr| match addr.ip() {
        IpAddr::V4(ip) if routers != Some(ip) => Some(ip),
        _ => None,
    };
    addrs.ip_addrs().filter_map(ipv4).collect()
}

/// Until this computer is known by other IPv4 addresses than `here`.
async fn moved(endpoint: &Endpoint, reach: &ReachState, here: &BTreeSet<Ipv4Addr>) {
    let mut addrs = endpoint.watch_addr();
    while own_ipv4s(endpoint, reach) == *here {
        if addrs.updated().await.is_err() {
            // The endpoint is closed.
            return std::future::pending().await;
        }
    }
    tokio::time::sleep(SETTLING).await;
}

/// The router that answers first at `at`. A computer with a second network, a
/// virtual machine's or a VPN's, may ask the wrong one if the system picks the
/// way, so the question also goes out from each address in `own`.
async fn find_router(at: SocketAddr, own: BTreeSet<Ipv4Addr>) -> Result<Router, String> {
    let mut searches: FuturesUnordered<_> = std::iter::once(Ipv4Addr::UNSPECIFIED)
        .chain(own)
        .map(|from| {
            search_gateway(SearchOptions {
                bind_addr: (from, 0).into(),
                broadcast_address: at,
                timeout: Some(SEARCH),
                single_search_timeout: Some(SEARCH),
            })
        })
        .collect();
    while let Some(found) = searches.next().await {
        if let Ok(router) = found {
            return Ok(router);
        }
    }
    Err("no router answers (UPnP may be off there)".into())
}

/// The router's rules, as far as it shows them.
async fn rules_of(router: &Router) -> Vec<Rule> {
    let mut rules = Vec::new();
    let until = tokio::time::Instant::now() + READING;
    for index in 0..RULES_MAX {
        // It says so when there are no more.
        let Ok(Ok(rule)) = tokio::time::timeout_at(until, router.get_generic_port_mapping_entry(index)).await else { break };
        if rule.protocol != PortMappingProtocol::UDP {
            continue;
        }
        let computer = rule.internal_client.parse().ok().filter(|_| rule.enabled);
        rules.push(Rule {
            outside: rule.external_port,
            to: computer.map(|ip| SocketAddrV4::new(ip, rule.internal_port)),
            named: NAMES.contains(&rule.port_mapping_description.as_str()),
            runs_out: rule.lease_duration > 0,
        });
    }
    rules
}

/// Which outside ports to ask for so that they lead to `to`, the best one
/// first, where the router has `rules`: the one that the node has `now`, so
/// that it stays the same while it runs, `own` ([`own_port`]), and one that
/// leads there already. None that leads to another computer, or to something
/// else here, unless that was the node, by another port than it has now.
fn wanted(rules: &[Rule], to: SocketAddrV4, now: Option<u16>, own: u16) -> Vec<u16> {
    let ours = |rule: &Rule| rule.to.is_some_and(|there| there == to || rule.named && there.ip() == to.ip());
    let taken = |port: u16| rules.iter().any(|rule| rule.outside == port && !ours(rule));
    let left = rules.iter().filter(|rule| rule.to == Some(to)).map(|rule| rule.outside);
    let mut ports = Vec::new();
    for port in now.into_iter().chain([own]).chain(left) {
        if !ports.contains(&port) && !taken(port) {
            ports.push(port);
        }
    }
    ports
}

/// Ask `router` to pass `outside` on to `to`.
async fn pass_on(router: &Router, outside: u16, to: SocketAddrV4) -> Result<(), AddPortError> {
    let ask = |lease: u32| router.add_port(PortMappingProtocol::UDP, outside, to.into(), lease, NAMES[0]);
    match ask(LEASE.as_secs() as u32).await {
        // It knows no rules that run out. This one goes as the node is stopped,
        // or is taken up again at its next start.
        Err(AddPortError::OnlyPermanentLeasesSupported) => ask(0).await,
        done => done,
    }
}

/// Have `router` pass a port on to the game's `port` here: whichever it gives.
/// `now` is the one that the node has asked for before, and where it leads.
async fn ask(router: Router, port: u16, own: u16, now: Option<(u16, SocketAddrV4)>) -> Result<Given, String> {
    let ip = match router.get_external_ip().await {
        Ok(IpAddr::V4(ip)) => ip,
        Ok(IpAddr::V6(_)) => return Err("the router has no IPv4 address outside".into()),
        Err(e) => return Err(format!("the router does not say its address outside ({e})")),
    };
    let home = own_ipv4_toward(router.addr).ok_or("this computer has no address in the router's network")?;
    let to = SocketAddrV4::new(home, port);
    let rules = rules_of(&router).await;
    let given = |outside: u16, asked_for: bool| Given {
        outside: SocketAddrV4::new(ip, outside),
        router: router.clone(),
        to,
        asked_for,
        elsewhere: outside != port && rules.iter().any(|rule| rule.outside == port && rule.to.is_some_and(|there| there != to)),
        left: rules.iter().filter(|rule| rule.named && rule.to == Some(to) && rule.outside != outside).map(|rule| rule.outside).collect(),
        until: Instant::now() + LEASE,
    };
    // Not every router keeps the name, and some know no rules that run out.
    if let Some(by_hand) = rules.iter().find(|rule| rule.to == Some(to) && !rule.named && !rule.runs_out) {
        return Ok(given(by_hand.outside, false));
    }
    let now = now.filter(|(_, there)| *there == to).map(|(outside, _)| outside);
    for outside in wanted(&rules, to, now, own) {
        let stands = rules.iter().any(|rule| rule.outside == outside && rule.to == Some(to));
        // Some routers don't let a rule be asked for again while it stands.
        if pass_on(&router, outside, to).await.is_ok() || stands {
            return Ok(given(outside, true));
        }
    }
    // Whichever it likes, or the game's own where it passes on no other.
    match router.add_any_port(PortMappingProtocol::UDP, to.into(), LEASE.as_secs() as u32, NAMES[0]).await {
        Ok(outside) => Ok(given(outside, true)),
        Err(e) => Err(format!("the router gives none ({e})")),
    }
}

/// Have `router` close `ports`, which earlier runs of the node left open.
async fn close(router: &Router, ports: &[u16]) {
    let closing = async {
        for port in ports {
            match router.remove_port(PortMappingProtocol::UDP, *port).await {
                Ok(()) | Err(RemovePortError::NoSuchPortMapping) => {}
                Err(e) => return Err(format!("{port}: {e}")),
            }
        }
        Ok(())
    };
    match tokio::time::timeout(ASKING, closing).await.unwrap_or_else(|_| Err("it stopped answering".into())) {
        Ok(()) => println!("🔓 The router has closed its UDP ports {ports:?}, which earlier runs had left open to this computer"),
        Err(why) => eprintln!("🔓 The router did not close all of its UDP ports {ports:?}, which earlier runs left open to this computer ({why})"),
    }
}

/// For as long as the node runs: have a port of the router's passed on to
/// `port`, the game's here, and tell others that this computer is reached at it.
pub(crate) async fn keep(endpoint: Endpoint, reach: Arc<ReachState>, port: u16) {
    keep_at(SEARCH_AT, endpoint, reach, port).await
}

async fn keep_at(search_at: SocketAddr, endpoint: Endpoint, reach: Arc<ReachState>, port: u16) {
    let started = Instant::now();
    let own = own_port(&endpoint.id());
    let mut tries = 0;
    let mut said = None;
    let mut closed = false;
    loop {
        let now = reach.given.lock().unwrap().as_ref().filter(|given| given.asked_for).map(|given| (given.outside.port(), given.to));
        let asking = async { ask(find_router(search_at, own_ipv4s(&endpoint, &reach)).await?, port, own, now).await };
        let asked = tokio::time::timeout(ASKING, asking).await.unwrap_or_else(|_| Err("the router stopped answering".into()));
        let news = asked.as_ref().map(|given| given.outside).map_err(String::clone);
        if said.as_ref() != Some(&news) {
            let after = started.elapsed().as_secs_f64();
            match &asked {
                Ok(given) if given.public().is_some() => println!(
                    "🔓 The router passes its UDP port {} on to this computer: anybody can dial it at {} ({after:.1} s after start{})",
                    given.outside.port(),
                    given.outside,
                    if given.asked_for { "" } else { "; a rule that is not the node's own" }
                ),
                Ok(given) => println!(
                    "🔓 The router passes its UDP port {} on to this computer, but has no public address itself ({}): another router stands before it, and nobody gets in this way from the internet",
                    given.outside.port(),
                    given.outside.ip()
                ),
                Err(why) => println!("🔓 No port on the router: {why}. Asking again until there is one"),
            }
            said = Some(news);
        }
        let wait = match asked {
            Ok(mut given) => {
                tries = 0;
                let (router, left) = (given.router.clone(), std::mem::take(&mut given.left));
                reach.reached_by(&endpoint, Some(given)).await;
                // Once is enough: this run gives its own back.
                if !closed && !left.is_empty() {
                    close(&router, &left).await;
                }
                closed = true;
                RENEW
            }
            Err(_) => {
                tries += 1;
                let lost = reach.given.lock().unwrap().as_ref().is_some_and(Given::lost);
                if lost {
                    reach.reached_by(&endpoint, None).await;
                }
                WAITS[(tries - 1).min(WAITS.len() - 1)]
            }
        };
        let here = own_ipv4s(&endpoint, &reach);
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            () = moved(&endpoint, &reach, &here) => tries = 0,
        }
    }
}

/// Give the router its port back: the node is about to be stopped. One that
/// runs on after all asks for it again in time ([`RENEW`]).
pub(crate) async fn give_back(reach: &ReachState) {
    let asked_for = |given: &Given| given.asked_for.then(|| (given.router.clone(), given.outside.port()));
    let Some((router, port)) = reach.given.lock().unwrap().as_ref().and_then(asked_for) else { return };
    match tokio::time::timeout(GIVING_BACK, router.remove_port(PortMappingProtocol::UDP, port)).await {
        Ok(Ok(())) => println!("🔓 The router has its UDP port {port} back"),
        Ok(Err(e)) => eprintln!("🔓 The router did not take its UDP port {port} back ({e}); it closes by itself within {} h", LEASE.as_secs() / 3600),
        Err(_) => eprintln!("🔓 The router did not say whether it took its UDP port {port} back"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    use iroh::SecretKey;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const HERE: Ipv4Addr = Ipv4Addr::LOCALHOST;
    const BESIDE: Ipv4Addr = Ipv4Addr::new(192, 168, 1, 9);
    const OUTSIDE: Ipv4Addr = Ipv4Addr::new(51, 15, 0, 1);
    const GAME: u16 = 44442;
    const OWN: u16 = 50321;

    /// A rule in the router below: its port, where it leads, its name, and for
    /// how long it stands (0: for good).
    type Row = (u16, SocketAddrV4, &'static str, u32);

    fn leads(outside: u16, to: Ipv4Addr, port: u16, name: &'static str, lease: u32) -> Row {
        (outside, SocketAddrV4::new(to, port), name, lease)
    }

    /// What a router on loopback has and does.
    #[derive(Default)]
    struct Home {
        rules: Vec<Row>,
        /// How long it takes to answer a search.
        late: Duration,
        /// How many times it gives no port before it gives one.
        refuses: usize,
        /// A second rule for the same port of a computer is refused.
        one_each: bool,
        /// It knows no rules that run out.
        for_good: bool,
        /// It shows nobody its rules.
        hides: bool,
        /// What it was asked to change.
        asked: Vec<String>,
    }

    impl Home {
        /// Its answer to `action`: the fields of it, or an error's number.
        fn answer(&mut self, action: &str, field: impl Fn(&str) -> String) -> Result<String, u16> {
            let outside = || field("NewExternalPort").parse::<u16>().expect("a port");
            match action {
                "GetExternalIPAddress" => Ok(format!("<NewExternalIPAddress>{OUTSIDE}</NewExternalIPAddress>")),
                "GetGenericPortMappingEntry" => {
                    let index: usize = field("NewPortMappingIndex").parse().expect("an index");
                    let (outside, to, name, lease) = self.rules.get(index).filter(|_| !self.hides).ok_or(713u16)?;
                    Ok(format!(
                        "<NewRemoteHost></NewRemoteHost><NewExternalPort>{outside}</NewExternalPort><NewProtocol>UDP</NewProtocol>\
                         <NewInternalPort>{}</NewInternalPort><NewInternalClient>{}</NewInternalClient><NewEnabled>1</NewEnabled>\
                         <NewPortMappingDescription>{name}</NewPortMappingDescription><NewLeaseDuration>{lease}</NewLeaseDuration>",
                        to.port(),
                        to.ip()
                    ))
                }
                "AddPortMapping" => {
                    let (outside, lease) = (outside(), field("NewLeaseDuration").parse().expect("a lease"));
                    let to = SocketAddrV4::new(field("NewInternalClient").parse().expect("an address"), field("NewInternalPort").parse().expect("a port"));
                    self.asked.push(format!("{outside} for {lease}"));
                    if self.refuses > 0 {
                        self.refuses -= 1;
                        return Err(501);
                    }
                    if self.for_good && lease > 0 {
                        return Err(725);
                    }
                    let beside = self.rules.iter().any(|rule| rule.0 == outside && rule.1.ip() != to.ip());
                    if beside || self.one_each && self.rules.iter().any(|rule| rule.0 != outside && rule.1 == to) {
                        return Err(718);
                    }
                    self.rules.retain(|rule| rule.0 != outside);
                    self.rules.push((outside, to, NAMES[0], lease));
                    Ok(String::new())
                }
                "DeletePortMapping" => {
                    self.asked.push(format!("{} back", outside()));
                    self.rules.retain(|rule| rule.0 != outside());
                    Ok(String::new())
                }
                other => panic!("asked for {other}"),
            }
        }
    }

    /// Everything the node asks a router for, with what each needs said.
    const ACTIONS: [(&str, &[&str]); 4] = [
        ("GetExternalIPAddress", &[]),
        ("GetGenericPortMappingEntry", &["NewPortMappingIndex"]),
        (
            "AddPortMapping",
            &[
                "NewRemoteHost",
                "NewExternalPort",
                "NewProtocol",
                "NewInternalPort",
                "NewInternalClient",
                "NewEnabled",
                "NewPortMappingDescription",
                "NewLeaseDuration",
            ],
        ),
        ("DeletePortMapping", &["NewRemoteHost", "NewExternalPort", "NewProtocol"]),
    ];

    fn page(home: &Mutex<Home>, request: &str) -> String {
        const SERVICE: &str = "urn:schemas-upnp-org:service:WANIPConnection:1";
        if request.starts_with("GET /what ") {
            return format!(
                "<root><device><serviceList><service><serviceType>{SERVICE}</serviceType><SCPDURL>/how</SCPDURL><controlURL>/do</controlURL></service></serviceList></device></root>"
            );
        }
        if request.starts_with("GET /how ") {
            let says = |name: &&str| format!("<argument><name>{name}</name><direction>in</direction></argument>");
            let action = |(name, args): &(&str, &[&str])| format!("<action><name>{name}</name><argumentList>{}</argumentList></action>", args.iter().map(says).collect::<String>());
            return format!("<scpd><actionList>{}</actionList></scpd>", ACTIONS.iter().map(action).collect::<String>());
        }
        let between = |from: &str, to: &str| request.split_once(from).and_then(|(_, rest)| rest.split_once(to)).map(|(found, _)| found.to_string());
        let action = between("#", "\"").expect("an action");
        let field = |name: &str| between(&format!("<{name}>"), "<").unwrap_or_default();
        let body = match home.lock().unwrap().answer(&action, field) {
            Ok(fields) => format!("<u:{action}Response xmlns:u=\"{SERVICE}\">{fields}</u:{action}Response>"),
            Err(e) => format!("<s:Fault><detail><UPnPError><errorCode>{e}</errorCode><errorDescription>no</errorDescription></UPnPError></detail></s:Fault>"),
        };
        format!("<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body>{body}</s:Body></s:Envelope>")
    }

    /// Such a router: where it listens for searches.
    async fn router(home: Home) -> (SocketAddr, Arc<Mutex<Home>>) {
        let home = Arc::new(Mutex::new(home));
        let searched = Arc::new(tokio::net::UdpSocket::bind((HERE, 0)).await.expect("a socket for searches"));
        let pages = tokio::net::TcpListener::bind((HERE, 0)).await.expect("a socket for pages");
        let (at, pages_at) = (searched.local_addr().unwrap(), pages.local_addr().unwrap());
        let late = home.lock().unwrap().late;
        tokio::spawn(async move {
            let mut search = [0; 1024];
            while let Ok((_, from)) = searched.recv_from(&mut search).await {
                let searched = searched.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(late).await;
                    let found = format!("HTTP/1.1 200 OK\r\nLOCATION: http://{pages_at}/what\r\n\r\n");
                    searched.send_to(found.as_bytes(), from).await.expect("the answer to a search");
                });
            }
        });
        let asked = home.clone();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = pages.accept().await {
                let home = asked.clone();
                tokio::spawn(async move {
                    let (mut request, mut part) = (String::new(), [0; 4096]);
                    // The end of a page's request, or of an envelope.
                    while !(request.starts_with("GET") && request.ends_with("\r\n\r\n") || request.trim_end().ends_with("Envelope>")) {
                        match stream.read(&mut part).await {
                            Ok(read) if read > 0 => request.push_str(std::str::from_utf8(&part[..read]).expect("text")),
                            _ => return,
                        }
                    }
                    let page = page(&home, &request);
                    let answer = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len());
                    let _ = stream.write_all(answer.as_bytes()).await;
                });
            }
        });
        (at, home)
    }

    /// Ask such a router once: what it gave, what it was asked to change.
    async fn asked(home: Home) -> (Result<Given, String>, Vec<String>, Vec<Row>) {
        let (at, home) = router(home).await;
        let given = ask(find_router(at, BTreeSet::new()).await.expect("the router answers"), GAME, OWN, None).await;
        let home = home.lock().unwrap();
        (given, home.asked.clone(), home.rules.clone())
    }

    fn port_of(given: &Result<Given, String>) -> Option<(u16, bool)> {
        given.as_ref().ok().map(|given| (given.outside.port(), given.asked_for))
    }

    #[tokio::test]
    async fn the_routers_port_is_this_computers_own() {
        let (given, asked, rules) = asked(Home::default()).await;
        assert_eq!(given.as_ref().unwrap().outside, SocketAddrV4::new(OUTSIDE, OWN));
        assert_eq!(given.unwrap().public(), Some(SocketAddr::from((OUTSIDE, OWN))));
        assert_eq!(asked, ["50321 for 7200"]);
        assert_eq!(rules, [leads(OWN, HERE, GAME, NAMES[0], 7200)]);
    }

    #[tokio::test]
    async fn a_port_that_another_computer_has_is_left_to_it() {
        let beside = leads(OWN, BESIDE, GAME, NAMES[0], 5000);
        for hides in [false, true] {
            let (given, asked, rules) = asked(Home { rules: vec![beside], hides, ..Home::default() }).await;
            let given = given.unwrap();
            let (port, now) = (given.outside.port(), (given.outside.port(), given.to));
            assert_eq!(asked[0] == "50321 for 7200", hides, "it is not asked for where it is seen: {asked:?}");
            assert_eq!(rules, [beside, leads(port, HERE, GAME, NAMES[0], 7200)]);
            // It keeps the one it was given, whether the router shows it or not.
            let again = ask(given.router, GAME, OWN, Some(now)).await;
            assert_eq!(port_of(&again), Some((port, true)));
        }
    }

    /// A home where the game's own port is passed on by hand, to one computer
    /// of several.
    #[tokio::test]
    async fn the_games_port_may_be_another_computers() {
        let beside = leads(GAME, BESIDE, GAME, "game", 0);
        for hides in [false, true] {
            let (given, asked, rules) = asked(Home { rules: vec![beside], hides, ..Home::default() }).await;
            assert_eq!(port_of(&given), Some((OWN, true)));
            assert_eq!(asked, ["50321 for 7200"]);
            assert_eq!(rules, [beside, leads(OWN, HERE, GAME, NAMES[0], 7200)]);
            // Others would reach that one by the address that the DHT's vote
            // gives this one.
            let reach = ReachState::new();
            *reach.given.lock().unwrap() = Some(given.unwrap());
            assert_eq!(reach.leads_elsewhere((OUTSIDE, GAME).into()), !hides, "only what the router says is known");
            assert!(!reach.leads_elsewhere((OUTSIDE, OWN).into()));
            assert!(!reach.leads_elsewhere((BESIDE, GAME).into()));
        }
    }

    /// 2026-12-27: the rule of v0.62.0's node, whose outside port was a random
    /// one, on a router that allows a computer's port no second rule.
    #[tokio::test]
    async fn the_rule_of_an_earlier_run_is_taken_up_again() {
        for name in ["iroh-portmap", ""] {
            let (given, _, rules) = asked(Home { rules: vec![leads(53211, HERE, GAME, name, 3000)], one_each: true, ..Home::default() }).await;
            assert_eq!(port_of(&given), Some((53211, true)));
            assert_eq!(rules, [leads(53211, HERE, GAME, NAMES[0], 7200)]);
        }
    }

    #[tokio::test]
    async fn a_rule_made_by_hand_is_left_as_it_is() {
        let by_hand = leads(GAME, HERE, GAME, "StarStation Furlong", 0);
        for hides in [false, true] {
            let (at, home) = router(Home { rules: vec![by_hand], hides, ..Home::default() }).await;
            let given = ask(find_router(at, BTreeSet::new()).await.unwrap(), GAME, OWN, None).await;
            assert_eq!(port_of(&given), Some(if hides { (OWN, true) } else { (GAME, false) }));
            let reach = ReachState::new();
            *reach.given.lock().unwrap() = Some(given.unwrap());
            assert!(!reach.leads_elsewhere((OUTSIDE, GAME).into()));
            give_back(&reach).await;
            let home = home.lock().unwrap();
            assert_eq!(home.rules, [by_hand]);
            assert_eq!(home.asked.is_empty(), !hides, "{:?}", home.asked);
        }
    }

    /// 2026-12-28: a router that let no rule run out had one of each start of
    /// v0.62.0's node.
    #[tokio::test]
    async fn what_earlier_runs_left_open_is_closed() {
        let left = |outside| leads(outside, HERE, GAME, "iroh-portmap", 7200);
        let by_hand = leads(GAME, HERE, GAME, "Manual Port Forwarding", 0);
        // Another computer's, another program's here, one that the router says
        // no name of, and one that somebody made for the game by hand.
        let others = [leads(40001, BESIDE, GAME, "iroh-portmap", 7200), leads(40002, HERE, 44552, "iroh-portmap", 7200), leads(40003, HERE, GAME, "", 7200), by_hand];
        for others in [&others[..], &others[..3]] {
            let rules = [&[left(46868), left(47462)], others, &[left(50000)]].concat();
            let (at, home) = router(Home { rules, ..Home::default() }).await;
            let endpoint = Endpoint::builder(iroh::endpoint::presets::Minimal).bind_addr("127.0.0.1:0").unwrap().bind().await.expect("an endpoint on loopback");
            let keeping = tokio::spawn(keep_at(at, endpoint.clone(), Arc::new(ReachState::new()), GAME));
            let mut stay = others.to_vec();
            if !others.contains(&by_hand) {
                stay.push(leads(own_port(&endpoint.id()), HERE, GAME, NAMES[0], 7200));
            }
            let began = Instant::now();
            while home.lock().unwrap().rules != stay {
                assert!(began.elapsed() < Duration::from_secs(5), "{:?}", home.lock().unwrap().rules);
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            keeping.abort();
        }
    }

    #[tokio::test]
    async fn a_router_without_leases_gives_a_port_for_good() {
        let (given, asked, _) = asked(Home { for_good: true, ..Home::default() }).await;
        assert_eq!(port_of(&given), Some((OWN, true)));
        assert_eq!(asked, ["50321 for 7200", "50321 for 0"]);
    }

    /// UPnP lets a router take three seconds; iroh's asking left it one.
    #[tokio::test]
    async fn a_slow_router_is_waited_for() {
        let (given, _, _) = asked(Home { late: Duration::from_secs(3), ..Home::default() }).await;
        assert_eq!(port_of(&given), Some((OWN, true)));
    }

    /// From a node's start to its stop, with a router that gives nothing at
    /// first.
    #[tokio::test]
    async fn a_node_asks_until_it_has_a_port_and_gives_it_back() {
        // The computer's own port, and any.
        let (at, home) = router(Home { refuses: 2, ..Home::default() }).await;
        let endpoint = Endpoint::builder(iroh::endpoint::presets::Minimal).bind_addr("127.0.0.1:0").unwrap().bind().await.expect("an endpoint on loopback");
        let reach = Arc::new(ReachState::new());
        let live = || endpoint.addr().ip_addrs().map(SocketAddr::to_string).collect::<Vec<_>>();
        let own = own_port(&endpoint.id());
        let at_outside = SocketAddr::from((OUTSIDE, own));
        // Somebody named the same address (`SSF_EXTERNAL_ADDRS`), which is not
        // the router's word.
        reach.self_advertised.lock().unwrap().insert(at_outside);
        reach.tell(&endpoint, at_outside).await;
        let keeping = tokio::spawn(keep_at(at, endpoint.clone(), reach.clone(), GAME));
        let began = Instant::now();
        while reach.given.lock().unwrap().is_none() {
            assert_eq!(crate::classify_reachability(&reach, &live()), "advertised");
            assert!(began.elapsed() < Duration::from_secs(20), "it never asked again");
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert!(began.elapsed() >= WAITS[0], "it waited in between");
        assert_eq!(crate::classify_reachability(&reach, &live()), "port-mapped");
        keeping.abort();
        assert_eq!(home.lock().unwrap().rules, [leads(own, HERE, GAME, NAMES[0], 7200)]);
        give_back(&reach).await;
        assert!(home.lock().unwrap().rules.is_empty());
        // Without the router's port that address stays, until it is taken back.
        reach.reached_by(&endpoint, None).await;
        assert!(live().contains(&at_outside.to_string()));
        reach.take_back(&endpoint, at_outside).await;
        let began = Instant::now();
        while live().contains(&at_outside.to_string()) {
            assert!(began.elapsed() < Duration::from_secs(5), "it is still told");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    #[test]
    fn which_ports_are_asked_for() {
        let to = SocketAddrV4::new(HERE, GAME);
        let rule = |outside, ip, port, named| Rule { outside, to: Some(SocketAddrV4::new(ip, port)), named, runs_out: true };
        let wanted = |rules: &[Rule], now| super::wanted(rules, to, now, OWN);
        let none = Vec::<u16>::new();
        assert_eq!(wanted(&[], None), [OWN]);
        assert_eq!(wanted(&[], Some(40000)), [40000, OWN]);
        assert_eq!(wanted(&[rule(OWN, HERE, GAME, true)], Some(OWN)), [OWN]);
        assert_eq!(wanted(&[rule(40000, HERE, GAME, true)], None), [OWN, 40000]);
        assert_eq!(wanted(&[rule(OWN, BESIDE, GAME, true)], None), none);
        // The node had another port here at its last start, or another program
        // here has the router's.
        assert_eq!(wanted(&[rule(OWN, HERE, 60000, true)], None), [OWN]);
        assert_eq!(wanted(&[rule(OWN, HERE, 60000, false)], None), none);
        // It may be a rule made by hand that is switched off for a while.
        assert_eq!(wanted(&[Rule { to: None, ..rule(OWN, HERE, GAME, false) }], None), none);
    }

    #[test]
    fn a_computers_own_port_is_a_dynamic_one_and_stays() {
        let ports: BTreeSet<u16> = (1..=50).map(|key| own_port(&SecretKey::from_bytes(&[key; 32]).public())).collect();
        assert!(ports.iter().all(|port| *port >= 49152));
        assert!(ports.len() > 45, "computers rarely share one: {ports:?}");
    }
}
