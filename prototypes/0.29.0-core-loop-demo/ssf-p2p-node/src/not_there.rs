//! 📞 Nothing is sent where the computer that a dial means cannot be.
//!
//! A dial goes to every address known for a computer. Two kinds of address are
//! never the one it means:
//!
//! - **This computer's own.** A room's record can name 127.0.0.1 for its
//!   owner's computer: the page filed what the node advertised, and a node
//!   that starts with no network advertises nothing else (src/roomHolders.ts
//!   leaves it out since this file, and a record filed before stands for
//!   thirty days). What is sent there comes in at this computer's own socket.
//!   The network library holds back what would go to an address this node
//!   advertises itself, and 127.0.0.1 is among those only on a computer with
//!   no other network.
//! - **One that a link with another computer stands on.** What is sent there
//!   gets to that computer, which keeps silent to a dial that is not for it
//!   (meant_for.rs). Whoever had the address before is not behind it now: an
//!   older identity of the same computer, say, whose record still names it.
//!
//! The library sends every attempt of a dial to all the addresses it has for a
//! computer, those it looked up itself too, and none can be taken from it
//! again (meant_for.rs `FORGOTTEN`). So what is done is this:
//!
//! - An address of either kind is not handed to a dial ([`RuledOut`]).
//! - An attempt that has nowhere else to go sends nothing (main.rs
//!   `nowhere_to_go`). It lasts as long as one that nobody answers
//!   ([`UNANSWERED`]): a dial is no shorter for it, and the next one begins no
//!   sooner. It ends early with whatever the dial can go by: an address that
//!   the address lookup names meanwhile ([`named`]), an opening of the
//!   computer's own toward this one (dht_knock.rs), or the address being
//!   nobody else's any more.
//!
//! What stays as it was: an attempt that has another address to go to is sent
//! by the library to all it knows, the ruled-out ones too if it looked them up
//! itself. And a computer of which nothing at all is known is looked up and
//! dialed as before, so the first attempt of a dial that came with a node id
//! alone can still go to such an address.

use std::collections::HashSet;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use iroh::{Endpoint, EndpointAddr, PublicKey, TransportAddr};

/// How long an attempt lasts that nobody answers: the network library gives a
/// handshake up after half a minute without a word (noq's
/// `max_idle_timeout`, which the node leaves as it is).
pub(crate) const UNANSWERED: Duration = Duration::from_secs(30);

/// What the log and the page are told of an attempt that sent nothing, in
/// place of the library's error.
pub(crate) const UNSENT: &str = "nothing was sent: every address known for it is this computer's own, or one that another computer is linked on";

/// An IPv4 address in IPv6 clothing as the IPv4 it is, and any other as given.
pub(crate) fn plain(addr: SocketAddr) -> SocketAddr {
    match addr {
        SocketAddr::V6(v6) => match v6.ip().to_ipv4_mapped() {
            Some(ip) => SocketAddr::new(IpAddr::V4(ip), v6.port()),
            None => addr,
        },
        SocketAddr::V4(_) => addr,
    }
}

/// This computer's own addresses: what is sent to one of them comes in at its
/// own socket, or goes nowhere.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(crate) struct Mine {
    /// What its game sockets are bound to: an address of all its interfaces,
    /// or one of them, each with its port. One for IPv4 and one for IPv6.
    bound: Vec<SocketAddr>,
    /// What it advertises: its interfaces' addresses, and the one outside its
    /// router where it knows that.
    advertised: HashSet<SocketAddr>,
}

impl Mine {
    /// Those of `endpoint`, as they are now. They change with the network.
    pub(crate) fn of(endpoint: &Endpoint) -> Self {
        Self::from(endpoint.bound_sockets(), endpoint.addr().ip_addrs().copied())
    }

    /// Those of a node whose sockets are bound to `bound` and that advertises
    /// `advertised`.
    pub(crate) fn from(bound: impl IntoIterator<Item = SocketAddr>, advertised: impl IntoIterator<Item = SocketAddr>) -> Self {
        Self { bound: bound.into_iter().collect(), advertised: advertised.into_iter().map(plain).collect() }
    }

    /// Is `addr` this computer's own? One that it advertises is. So is the
    /// computer itself (127.0.0.1, ::1) and "any address" (0.0.0.0, ::) at a
    /// port of its own socket of that kind: another node on this computer, as
    /// tests have them, has another port.
    pub(crate) fn is(&self, addr: &SocketAddr) -> bool {
        let addr = plain(*addr);
        let here = addr.ip().is_loopback() || addr.ip().is_unspecified();
        let own_port = || self.bound.iter().any(|bound| bound.is_ipv4() == addr.is_ipv4() && bound.port() == addr.port());
        self.advertised.contains(&addr) || (here && own_port())
    }
}

/// The addresses that a computer which a dial means cannot be at, as far as
/// this one can tell now.
#[derive(Debug, Default, Clone)]
pub(crate) struct RuledOut {
    mine: Mine,
    /// Where the links with other computers stand (dht_knock.rs
    /// `addrs_of_others`).
    others: HashSet<SocketAddr>,
}

impl RuledOut {
    pub(crate) fn new(mine: Mine, others: HashSet<SocketAddr>) -> Self {
        Self { mine, others: others.into_iter().map(plain).collect() }
    }

    /// Is `addr` ruled out?
    pub(crate) fn has(&self, addr: &SocketAddr) -> bool {
        self.mine.is(addr) || self.others.contains(&plain(*addr))
    }

    /// Those of `addrs` that a dial can go to.
    pub(crate) fn left<'a>(&self, addrs: impl IntoIterator<Item = &'a SocketAddr>) -> Vec<SocketAddr> {
        addrs.into_iter().filter(|addr| !self.has(addr)).copied().collect()
    }

    /// Has a dial that knows of `seen` for its computer, and of nothing else,
    /// nowhere to go? One that knows of nothing at all has the address lookup
    /// to ask, which the library does for it.
    pub(crate) fn leaves_nothing_of<'a>(&self, seen: impl IntoIterator<Item = &'a SocketAddr>) -> bool {
        let mut seen = seen.into_iter().peekable();
        seen.peek().is_some() && seen.all(|addr| self.has(addr))
    }
}

/// `found` with what a dial can go by alone: its relays, and the addresses
/// that are not ruled out. Nothing where it has none of either.
pub(crate) fn usable(found: EndpointAddr, ruled_out: &RuledOut) -> Option<EndpointAddr> {
    let goes = |way: &TransportAddr| match way {
        TransportAddr::Ip(addr) => !ruled_out.has(addr),
        _ => true,
    };
    let to = EndpointAddr::from_parts(found.id, found.addrs.into_iter().filter(goes));
    (!to.is_empty()).then_some(to)
}

/// What the address lookup names for `node` that a dial can go by ([`usable`]):
/// the first of its answers that has any. It is asked once, as the library asks
/// it for an attempt. Where it names nothing of the kind this does not end: the
/// lookup on the local network goes on listening, and the others are over.
pub(crate) async fn named(endpoint: &Endpoint, node: PublicKey, ruled_out: &RuledOut) -> EndpointAddr {
    use n0_future::StreamExt;
    if let Ok(lookup) = endpoint.address_lookup() {
        let mut answers = std::pin::pin!(lookup.resolve(node));
        while let Some(answer) = answers.next().await {
            let Ok(Ok(item)) = answer else { continue };
            if let Some(to) = usable(item.to_endpoint_addr(), ruled_out) {
                return to;
            }
        }
    }
    std::future::pending().await
}

/// Has the endpoint a relay among its ways to `node`? A dial that has goes
/// there, whatever its addresses are.
pub(crate) async fn by_relay(endpoint: &Endpoint, node: PublicKey) -> bool {
    endpoint.remote_info(node).await.is_some_and(|info| info.addrs().any(|known| matches!(known.addr(), TransportAddr::Relay(_))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::address_lookup::MemoryLookup;
    use iroh::SecretKey;

    fn at(addr: &str) -> SocketAddr {
        addr.parse().expect("an address")
    }

    /// A node on the game's own port, in a home, with the address outside its
    /// router.
    fn mine() -> Mine {
        Mine::from([at("0.0.0.0:44442"), at("[::]:51820")], [at("192.168.1.5:44442"), at("203.0.113.9:44442"), at("[2001:db8::5]:51820")])
    }

    #[test]
    fn this_computer_is_at_its_own_port_and_at_what_it_advertises() {
        let mine = mine();
        // Itself, and "any address", at the port of its own socket of that kind.
        for own in ["127.0.0.1:44442", "127.9.9.9:44442", "0.0.0.0:44442", "[::1]:51820", "[::]:51820", "[::ffff:127.0.0.1]:44442"] {
            assert!(mine.is(&at(own)), "{own}");
        }
        // What it advertises, in either clothing.
        for own in ["192.168.1.5:44442", "203.0.113.9:44442", "[2001:db8::5]:51820", "[::ffff:203.0.113.9]:44442"] {
            assert!(mine.is(&at(own)), "{own}");
        }
        // Another node on this computer has another port; the IPv6 socket's
        // port is not the IPv4 socket's.
        for other in ["127.0.0.1:44552", "[::1]:44442", "127.0.0.1:51820", "0.0.0.0:1"] {
            assert!(!mine.is(&at(other)), "{other}");
        }
        // Another computer: in the same home, behind the same router, and far
        // away at the address this one has at home.
        for other in ["192.168.1.7:44442", "203.0.113.9:1027", "192.168.1.5:44443", "198.51.100.4:44442", "[2001:db8::7]:51820"] {
            assert!(!mine.is(&at(other)), "{other}");
        }
        // A node that knows nothing of itself rules nothing out.
        assert!(!Mine::default().is(&at("127.0.0.1:44442")));
    }

    #[test]
    fn a_dial_has_nowhere_to_go_only_where_all_it_knows_of_is_ruled_out() {
        let linked = at("198.51.100.4:44442");
        let ruled_out = RuledOut::new(mine(), HashSet::from([linked, at("[::ffff:198.51.100.8]:44442")]));
        assert!(ruled_out.has(&linked) && ruled_out.has(&at("[::ffff:198.51.100.4]:44442")) && ruled_out.has(&at("198.51.100.8:44442")));
        // The same computer's other port is another computer behind its router.
        let beside = at("198.51.100.4:1027");
        assert!(!ruled_out.has(&beside));

        let own = at("127.0.0.1:44442");
        assert!(ruled_out.leaves_nothing_of(&[own]));
        assert!(ruled_out.leaves_nothing_of(&[own, linked]));
        assert!(!ruled_out.leaves_nothing_of(&[own, linked, beside]), "one address is left to go to");
        // Nothing known is not nowhere to go: the address lookup is asked.
        assert!(!ruled_out.leaves_nothing_of(&[]));
        assert_eq!(ruled_out.left(&[own, beside, linked]), [beside]);
        // With no link and no address of its own, everything can be dialed.
        assert!(!RuledOut::default().leaves_nothing_of(&[own, linked]));
    }

    #[test]
    fn what_a_lookup_found_is_cut_down_to_where_a_dial_can_go() {
        let node = SecretKey::from_bytes(&[7; 32]).public();
        let ruled_out = RuledOut::new(mine(), HashSet::from([at("198.51.100.4:44442")]));
        let found = |addrs: &[&str]| addrs.iter().fold(EndpointAddr::new(node), |to, addr| to.with_ip_addr(at(addr)));
        assert_eq!(usable(found(&["127.0.0.1:44442", "198.51.100.4:44442"]), &ruled_out), None);
        assert_eq!(usable(found(&[]), &ruled_out), None);
        assert_eq!(usable(found(&["127.0.0.1:44442", "198.51.100.7:44442"]), &ruled_out), Some(found(&["198.51.100.7:44442"])));
        // A relay is a way whatever the addresses are.
        let relayed = found(&["127.0.0.1:44442"]).with_relay_url("https://relay.example".parse().expect("a relay"));
        let left = usable(relayed, &ruled_out).expect("the relay is left");
        assert_eq!((left.relay_urls().count(), left.ip_addrs().count()), (1, 0));
    }

    /// An endpoint on loopback with an address lookup of the test's own.
    async fn computer() -> (Endpoint, MemoryLookup) {
        let builder = Endpoint::builder(iroh::endpoint::presets::Minimal).alpns(vec![crate::meant_for::SSF.to_vec()]);
        let endpoint = builder.bind_addr("127.0.0.1:0").expect("a loopback address").bind().await.expect("an endpoint on loopback");
        let lookup = MemoryLookup::new();
        endpoint.address_lookup().expect("its lookups").add(lookup.clone());
        (endpoint, lookup)
    }

    #[tokio::test]
    async fn the_lookup_is_asked_for_an_address_that_a_dial_can_go_to() {
        const SOON: Duration = Duration::from_secs(5);
        let (endpoint, lookup) = computer().await;
        let mine = Mine::of(&endpoint);
        let own = *endpoint.bound_sockets().iter().find(|bound| bound.is_ipv4()).expect("an IPv4 socket");
        assert!(mine.is(&own), "{mine:?}");
        let linked = at("198.51.100.4:44442");
        let ruled_out = RuledOut::new(mine, HashSet::from([linked]));

        // A computer whose record names this one's own address and one that a
        // link with another computer stands on: nothing to go by, however long
        // it is waited for.
        let gone = SecretKey::from_bytes(&[8; 32]).public();
        lookup.add_endpoint_info(EndpointAddr::new(gone).with_ip_addr(own).with_ip_addr(linked));
        assert!(tokio::time::timeout(Duration::from_millis(500), named(&endpoint, gone, &ruled_out)).await.is_err());
        // So is one of which no lookup knows anything.
        let unknown = SecretKey::from_bytes(&[9; 32]).public();
        assert!(tokio::time::timeout(Duration::from_millis(500), named(&endpoint, unknown, &ruled_out)).await.is_err());
        // One whose record has another address beside those is dialed there.
        let there = SecretKey::from_bytes(&[10; 32]).public();
        let real = at("198.51.100.7:44442");
        lookup.add_endpoint_info(EndpointAddr::new(there).with_ip_addr(own).with_ip_addr(real));
        let to = tokio::time::timeout(SOON, named(&endpoint, there, &ruled_out)).await.expect("an answer");
        assert_eq!((to.id, to.ip_addrs().copied().collect::<Vec<_>>()), (there, vec![real]));
        // The endpoint has heard of none of it: nothing was dialed.
        for node in [gone, unknown, there] {
            assert!(endpoint.remote_info(node).await.is_none() && !by_relay(&endpoint, node).await);
        }
        endpoint.close().await;
    }
}
