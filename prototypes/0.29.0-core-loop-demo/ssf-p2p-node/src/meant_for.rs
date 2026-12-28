//! 📞 A computer answers only the dials that are meant for it.
//!
//! A dial goes to every address known for the computer it means, all at once,
//! and the first answer decides it. Where that comes from another computer,
//! which proves another node id, the dial has failed, however good the other
//! addresses are. Some of the addresses are another computer's:
//!
//! - Two computers behind one router have one IP address outside. Each
//!   advertises it with the game's own port (public_v4.rs), and the router
//!   passes that port on to one of them at most. A knocker dials back every
//!   opening that comes from that IP (dht_knock.rs, `CameIn`), and an opening
//!   does not say which computer it came from.
//! - The address a computer has in its own home, 192.168.1.5, say, is some
//!   other computer's in the next one.
//!
//! On 2026-12-27 a new player's computer knocked on three computers behind one
//! public address. Two let it in, and it dialed the third at the addresses
//! their openings had come from: six of its eight tries ended at once with
//! `invalid peer certificate: UnknownIssuer`, as a wrong node id reads.
//!
//! So a dial names the computer it means in its first packet ([`dial`]), and
//! any other that gets the packet keeps silent, as if nobody were there
//! ([`for_another`]). The one that is meant decides then.
//!
//! The name goes as a second protocol name (ALPN) beside the game's own, which
//! the first packet holds before anything is answered. It tells nobody
//! anything new: TLS has the node id in the same packet as the server's name.
//! A computer on an older version does not look at it, takes the game's
//! protocol from the two, and answers what is not for it as ever. A dial from
//! one names nobody and is answered as ever.
//!
//! What such an older one's answer ends is not a dial's failure to reach the
//! computer it means, which may be about to open its router: it is dialed on
//! ([`Strangers`]).

use std::time::Duration;

use iroh::endpoint::{ConnectError, ConnectOptions, Connection, Incoming};
use iroh::{Endpoint, EndpointAddr, PublicKey};

/// The game's own protocol: rooms, between two nodes.
pub(crate) const SSF: &[u8] = b"ssf";

/// Before the node id a dial means, in the second protocol name it offers.
const MEANS: &[u8] = b"ssf/for/";

/// What a dial to `node` offers beside [`SSF`].
fn means(node: &PublicKey) -> Vec<u8> {
    [MEANS, node.as_bytes()].concat()
}

/// Dial `to` for the game's own protocol, and name it to whoever hears it.
pub(crate) async fn dial(endpoint: &Endpoint, to: EndpointAddr) -> Result<Connection, ConnectError> {
    let names = ConnectOptions::new().with_additional_alpns(vec![means(&to.id)]);
    Ok(endpoint.connect_with_opts(to, SSF, names).await?.await?)
}

/// Is a dial that offers the protocols `offered` meant for another computer
/// than `me`? One that names nobody may be for any.
fn names_another<P: AsRef<[u8]>>(offered: impl IntoIterator<Item = P>, me: &PublicKey) -> bool {
    offered.into_iter().any(|name| name.as_ref().strip_prefix(MEANS).is_some_and(|node| node != me.as_bytes()))
}

/// Is the dial `incoming` meant for another computer than `me`? The caller
/// leaves it unanswered then (`Incoming::ignore`).
pub(crate) fn for_another(incoming: &Incoming, me: &PublicKey) -> bool {
    let offered = incoming.decrypt().and_then(|first| first.alpns());
    offered.is_some_and(|names| names_another(names.flatten(), me))
}

/// Has the dial that ended with `error` been answered by another computer than
/// the one it meant, which could not prove that one's node id?
pub(crate) fn another_answered(error: &ConnectError) -> bool {
    // iroh's own words for it (its tls/verifier.rs); they are in the innermost
    // of its errors.
    format!("{error:?}").contains("UnknownIssuer")
}

/// How long a computer is left alone after a dial for it went to another
/// computer's address. The endpoint keeps every address it was given for a
/// node, and sends each dial for that node to all of them, until it has had
/// nothing to do with it for a minute (iroh's `ACTOR_MAX_IDLE_TIMEOUT`). So a
/// dial begun sooner goes to the wrong address again.
pub(crate) const FORGOTTEN: Duration = Duration::from_secs(62);

/// How soon after another computer's answer the dial goes on, and at which
/// answer it waits for [`FORGOTTEN`] first. Sooner is worth a try: where the
/// right address is among those a dial goes to, now one computer is faster and
/// now the other.
const AGAIN: Duration = Duration::from_millis(500);
const AGAIN_TIMES: u32 = 3;

/// The most waits of [`FORGOTTEN`] in one dial.
const RESTS_MAX: usize = 4;

/// What one dial has heard from computers it did not mean, all of them on an
/// older version. Their answers do not count among its attempts, each of which
/// is half a minute's wait for the computer it means: that one looks for a
/// knock every half a minute, and eight attempts that ended at once were over
/// before it could open its router (2026-12-27).
#[derive(Default)]
pub(crate) struct Strangers {
    answers: u32,
    rests: usize,
}

impl Strangers {
    /// Another computer answered: how long until the next dial, which does not
    /// count as an attempt. `openings` is from how many addresses the computer
    /// that is meant may have opened so far. It is waited for once, and once
    /// more for each of those, since its own can be the next. None after that:
    /// nothing says that the next dial could end another way.
    pub(crate) fn answered(&mut self, openings: usize) -> Option<Duration> {
        if self.rests > openings || self.rests == RESTS_MAX {
            return None;
        }
        self.answers += 1;
        if self.answers % AGAIN_TIMES != 0 {
            return Some(AGAIN);
        }
        self.rests += 1;
        Some(FORGOTTEN)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::SocketAddr;

    use iroh::SecretKey;

    /// How long a dial that nobody answers is watched. On loopback an answer
    /// takes a few milliseconds.
    const NOBODY: Duration = Duration::from_millis(1500);

    /// An endpoint on loopback, and its address.
    async fn computer() -> (Endpoint, SocketAddr) {
        let builder = Endpoint::builder(iroh::endpoint::presets::Minimal).alpns(vec![SSF.to_vec()]);
        let endpoint = builder.bind_addr("127.0.0.1:0").expect("a loopback address").bind().await.expect("an endpoint on loopback");
        let at = *endpoint.bound_sockets().iter().find(|at| at.is_ipv4()).expect("an IPv4 socket");
        (endpoint, at)
    }

    /// The same, answering dials for as long as the test runs: only those meant
    /// for it, or every one, as those on an older version do (`looks` false).
    async fn listening(looks: bool) -> (Endpoint, SocketAddr) {
        let (endpoint, at) = computer().await;
        let (listener, me) = (endpoint.clone(), endpoint.id());
        tokio::spawn(async move {
            while let Some(incoming) = listener.accept().await {
                if looks && for_another(&incoming, &me) {
                    incoming.ignore();
                    continue;
                }
                tokio::spawn(async move {
                    if let Ok(conn) = incoming.await {
                        conn.closed().await;
                    }
                });
            }
        });
        (endpoint, at)
    }

    /// The fault of 2026-12-27, and what a computer does about it now.
    #[tokio::test]
    async fn a_dial_that_reaches_the_wrong_computer_is_not_ended_by_it() {
        let (meant, there) = listening(true).await;
        for (looks, ends) in [(false, true), (true, false)] {
            let (_beside, beside) = listening(looks).await;
            let (caller, _) = computer().await;
            // Only the computer beside it is reached at first: the router of the
            // one that is meant lets nobody in.
            let first = tokio::time::timeout(NOBODY, dial(&caller, EndpointAddr::new(meant.id()).with_ip_addr(beside))).await;
            match first {
                Ok(Err(e)) => assert!(ends && another_answered(&e), "{looks}: {e:?}"),
                Ok(Ok(_)) => panic!("the wrong computer cannot pass for the one that is meant"),
                Err(_) => assert!(!ends, "one on an older version answers at once"),
            }
        }
        // Then it opens, and both are reached. Nobody has to be the faster one.
        for _ in 0..8 {
            let (_beside, beside) = listening(true).await;
            let (caller, _) = computer().await;
            let to = EndpointAddr::new(meant.id()).with_ip_addr(beside).with_ip_addr(there);
            let conn = tokio::time::timeout(Duration::from_secs(10), dial(&caller, to)).await.expect("an answer").expect("a link");
            assert_eq!((conn.remote_id(), conn.alpn()), (meant.id(), SSF));
        }
    }

    /// A dial that runs takes the address up that a later one brings: an opening
    /// that came in from the computer that is meant, say.
    #[tokio::test]
    async fn a_dial_that_waits_lands_once_its_computer_is_reached() {
        let (meant, there) = listening(true).await;
        let (_beside, beside) = listening(true).await;
        let (caller, _) = computer().await;
        let waiting = tokio::spawn({
            let (caller, to) = (caller.clone(), EndpointAddr::new(meant.id()).with_ip_addr(beside));
            async move { dial(&caller, to).await.map(|conn| conn.remote_id()) }
        });
        tokio::time::sleep(NOBODY).await;
        assert!(!waiting.is_finished(), "nobody has answered it");
        dial(&caller, EndpointAddr::new(meant.id()).with_ip_addr(there)).await.expect("a link");
        let landed = tokio::time::timeout(Duration::from_secs(10), waiting).await.expect("an answer").expect("the task");
        assert_eq!(landed.expect("a link"), meant.id());
    }

    /// Between this version and an older one a dial lands as before, whoever
    /// began it.
    #[tokio::test]
    async fn an_older_version_dials_and_answers_as_before() {
        let (caller, _) = computer().await;
        let (older, at) = listening(false).await;
        let conn = dial(&caller, EndpointAddr::new(older.id()).with_ip_addr(at)).await.expect("the older one answers");
        assert_eq!((conn.remote_id(), conn.alpn()), (older.id(), SSF));
        let (newer, at) = listening(true).await;
        let conn = caller.connect(EndpointAddr::new(newer.id()).with_ip_addr(at), SSF).await.expect("the newer one answers");
        assert_eq!((conn.remote_id(), conn.alpn()), (newer.id(), SSF));
    }

    /// The endpoint has a node's addresses for a minute after the last dial for
    /// it, the wrong ones too: the wait after which a dial goes where it is
    /// told alone. A minute long, since iroh decides on it.
    #[tokio::test]
    async fn a_wrong_address_is_forgotten_after_the_wait() {
        let (meant, _) = listening(true).await;
        let (_beside, beside) = listening(false).await;
        let (caller, _) = computer().await;
        let wrong = EndpointAddr::new(meant.id()).with_ip_addr(beside);
        let ended = dial(&caller, wrong).await.expect_err("another computer answers");
        assert!(another_answered(&ended), "{ended:?}");
        assert!(caller.remote_info(meant.id()).await.is_some_and(|info| info.addrs().count() == 1), "it is kept");
        tokio::time::sleep(FORGOTTEN).await;
        assert!(caller.remote_info(meant.id()).await.is_none(), "it is still kept after {FORGOTTEN:?}");
    }

    #[test]
    fn the_answers_of_strangers_do_not_use_a_dials_attempts_up() {
        // Nobody has opened toward us: two more tries, a wait for the opening
        // that may be on its way, and then every answer is an attempt.
        let mut strangers = Strangers::default();
        let heard: Vec<_> = (0..5).map(|_| strangers.answered(0)).collect();
        assert_eq!(heard, [Some(AGAIN), Some(AGAIN), Some(FORGOTTEN), None, None]);
        // Somebody has meanwhile: the same once more.
        let heard: Vec<_> = (0..4).map(|_| strangers.answered(1)).collect();
        assert_eq!(heard, [Some(AGAIN), Some(AGAIN), Some(FORGOTTEN), None]);
        // It ends with any number of them.
        let waits = (0..100).filter(|_| strangers.answered(100) == Some(FORGOTTEN)).count();
        assert_eq!(waits, RESTS_MAX - 2);
        assert_eq!(strangers.answered(100), None);
    }

    #[test]
    fn a_dial_is_for_another_only_where_it_names_one() {
        let (me, other) = (SecretKey::from_bytes(&[1; 32]).public(), SecretKey::from_bytes(&[2; 32]).public());
        let nobody: [&[u8]; 0] = [];
        assert!(!names_another(nobody, &me));
        assert!(!names_another([SSF], &me), "an older version's");
        assert!(!names_another([iroh_blobs::ALPN], &me), "a file's");
        assert!(!names_another([SSF.to_vec(), means(&me)], &me));
        assert!(names_another([SSF.to_vec(), means(&other)], &me));
        // Started with a node id cut short, it names no computer at all.
        assert!(names_another([means(&me)[..20].to_vec()], &me));
        // A protocol name holds 255 bytes at most.
        assert!(means(&me).len() < 256);
    }
}
