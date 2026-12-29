//! 🛰️ When the welcome room's beacons are read, and whose computers are dialed
//! first (main.rs `beacon_fallback`).
//!
//! A computer with no way into the welcome room asks the Chia chain whose
//! beacon is lit, and dials three of those computers. It may have to wait for
//! hours: nobody else is online, and the game goes on, which keeps the room open
//! in the background while its player is elsewhere. So nothing here goes on as
//! it began:
//!
//! - After a read that led nowhere the beacons are not read again for ten
//!   minutes, then for twenty, and so on up to four hours ([`Reads::begins`]).
//!   Once somebody has let this computer in, the next wait begins anew
//!   ([`Reads::let_in`]).
//! - A read that did not come about, as at a start with no network yet, uses
//!   none of that up. It is tried again after a minute, then after two, and so
//!   on up to ten ([`Reads::failed`]).
//! - The computers take turns ([`Reads::in_turn`]). A beacon stands for up to
//!   two weeks, however soon its computer goes off, and with one order for
//!   everybody and for every read the same three would be dialed each time.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::time::{Duration, Instant};

use iroh::PublicKey;
use rand::seq::SliceRandom;
use rand::Rng;

/// How long the beacons are not read again after the first read that led
/// nowhere. It doubles with each one after that.
const AFTER_VAIN: Duration = Duration::from_secs(10 * 60);
/// And no longer than this.
const AFTER_VAIN_MOST: Duration = Duration::from_secs(4 * 60 * 60);
/// How long after the first read that did not come about. It doubles too, up
/// to [`AFTER_VAIN`].
const AFTER_FAILED: Duration = Duration::from_secs(60);

/// `first`, doubled `times` times, and `most` at the most.
fn grown(first: Duration, times: u32, most: Duration) -> Duration {
    first.saturating_mul(1u32.checked_shl(times).unwrap_or(u32::MAX)).min(most)
}

/// What the reads for one room have come to since the node started.
#[derive(Debug, Default)]
pub(crate) struct Reads {
    /// When the last read began, and from when on the next one may. Neither
    /// before the first.
    began: Option<Instant>,
    next: Option<Instant>,
    /// How many reads led nowhere since somebody last let this computer in,
    /// the one that runs included.
    vain: u32,
    /// How many in a row did not come about.
    failed: u32,
    /// When each computer was last dialed for its beacon.
    dialed: HashMap<PublicKey, Instant>,
}

impl Reads {
    /// May the beacons be read at `now`? Then that read counts as one that
    /// leads nowhere until something else is said of it. `Some(true)` for the
    /// first one of all.
    pub(crate) fn begins(&mut self, now: Instant) -> Option<bool> {
        if self.next.is_some_and(|next| now < next) {
            return None;
        }
        self.next = Some(now + grown(AFTER_VAIN, self.vain, AFTER_VAIN_MOST));
        self.vain = self.vain.saturating_add(1);
        Some(self.began.replace(now).is_none())
    }

    /// The read that began last did not come about: by `now` the chain has
    /// said nothing. Whether it is the first in a row.
    pub(crate) fn failed(&mut self, now: Instant) -> bool {
        self.vain = self.vain.saturating_sub(1);
        self.next = Some(now + grown(AFTER_FAILED, self.failed, AFTER_VAIN));
        self.failed = self.failed.saturating_add(1);
        self.failed == 1
    }

    /// Somebody has let this computer in. What it reads once it is alone again
    /// begins anew, though not sooner after the last read than it ever does.
    pub(crate) fn let_in(&mut self) {
        (self.vain, self.failed) = (0, 0);
        self.next = self.began.map(|began| began + AFTER_VAIN);
    }

    /// The beacons that a read has `found`, in the order in which their
    /// computers are to be dialed; `about` says of one whose it is, and of
    /// which era.
    ///
    /// Those that were not dialed yet come first, then those dialed longest
    /// ago. Among them, those of the last era come after this one's, and the
    /// rest is left to chance, so that newcomers do not all come to the same
    /// three. The newest is not the likeliest to be on: a computer that always
    /// is writes its beacon on the era's first day.
    pub(crate) fn in_turn<T>(&mut self, mut found: Vec<T>, about: impl Fn(&T) -> (PublicKey, u64), rng: &mut impl Rng) -> Vec<T> {
        self.failed = 0;
        self.dialed.retain(|node, _| found.iter().any(|beacon| about(beacon).0 == *node));
        found.shuffle(rng);
        found.sort_by_key(|beacon| {
            let (node, era) = about(beacon);
            (self.dialed.get(&node).copied(), Reverse(era))
        });
        found
    }

    /// `node` is dialed for its beacon at `now`.
    pub(crate) fn dials(&mut self, node: PublicKey, now: Instant) {
        self.dialed.insert(node, now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;
    use rand::{rngs::StdRng, SeedableRng};

    const MIN: Duration = Duration::from_secs(60);

    /// The minutes after `start`, of those `from` one `until` another, at which
    /// a computer that asks every minute has the beacons read.
    fn read_at(reads: &mut Reads, start: Instant, from: u32, until: u32) -> Vec<u32> {
        (from..until).filter(|minute| reads.begins(start + *minute * MIN).is_some()).collect()
    }

    #[test]
    fn reads_that_lead_nowhere_become_rare() {
        let start = Instant::now();
        let mut reads = Reads::default();
        assert_eq!(reads.begins(start), Some(true), "the first is said in the log");
        assert_eq!(reads.begins(start), None, "a second caller, while it runs");
        assert_eq!(reads.begins(start + 10 * MIN - Duration::from_secs(1)), None);
        // Ten minutes, twenty, and so on up to four hours: ten reads in the
        // first day, where one in ten minutes would make 144.
        assert_eq!(read_at(&mut reads, start, 1, 24 * 60), [10, 30, 70, 150, 310, 550, 790, 1030, 1270]);
        // However long it lasts.
        reads.vain = u32::MAX;
        assert_eq!(reads.begins(start + 48 * 60 * MIN), Some(false));
        assert_eq!((reads.vain, reads.next), (u32::MAX, Some(start + 52 * 60 * MIN)));
    }

    #[test]
    fn a_read_that_did_not_come_about_is_tried_again_soon() {
        let start = Instant::now();
        let at = |minutes: u32| start + minutes * MIN;
        let mut reads = Reads::default();
        // A start with no network: tried again after a minute, two, four,
        // eight, and then every ten.
        let mut tried = Vec::new();
        for minute in 0..60 {
            if reads.begins(at(minute)).is_some() {
                assert_eq!(reads.failed(at(minute)), tried.is_empty(), "said once for a row of them");
                tried.push(minute);
            }
        }
        assert_eq!(tried, [0, 1, 3, 7, 15, 25, 35, 45, 55]);
        // The chain answers, and nobody's beacon is lit: ten minutes, as after
        // the first read that leads nowhere.
        assert_eq!(reads.begins(at(65)), Some(false));
        let nobody: Vec<(PublicKey, u64)> = reads.in_turn(Vec::new(), |beacon| *beacon, &mut rand::thread_rng());
        assert!(nobody.is_empty());
        assert_eq!(read_at(&mut reads, start, 66, 100), [75, 95]);
        // Once it has answered, a read that fails is the first in a row again.
        assert!(reads.begins(at(135)).is_some());
        assert!(reads.failed(at(135)));
        assert_eq!(read_at(&mut reads, start, 136, 140), [136]);
    }

    #[test]
    fn once_let_in_the_next_wait_begins_anew() {
        let start = Instant::now();
        let mut reads = Reads::default();
        reads.let_in();
        assert_eq!(reads.begins(start), Some(true), "nothing was read before: the first may begin");
        assert_eq!(read_at(&mut reads, start, 1, 160), [10, 30, 70, 150]);
        // Let in five minutes after the last read, and alone again at once.
        reads.let_in();
        assert_eq!(read_at(&mut reads, start, 156, 240), [160, 170, 190, 230], "ten minutes after the last read, and then as from the first on");
    }

    #[test]
    fn those_whose_beacon_is_lit_take_turns() {
        let start = Instant::now();
        let node = |n: u8| SecretKey::from_bytes(&[n; 32]).public();
        // The three dialed after a read that found these at `minute`.
        let dials = |reads: &mut Reads, found: &[(u8, u64)], minute: u32, rng: &mut StdRng| -> Vec<u8> {
            let order = reads.in_turn(found.to_vec(), |(n, era)| (node(*n), *era), rng);
            let three: Vec<u8> = order.into_iter().take(3).map(|(n, _)| n).collect();
            three.iter().for_each(|n| reads.dials(node(*n), start + minute * MIN));
            three
        };
        let five: Vec<(u8, u64)> = (1..=5).map(|n| (n, 300)).collect();
        let mut first_of = [0; 6];
        for seed in 0..200 {
            let rng = &mut StdRng::seed_from_u64(seed);
            let mut reads = Reads::default();
            let first = dials(&mut reads, &five, 0, rng);
            first_of[usize::from(first[0])] += 1;
            // The next read's: the two that were not dialed yet, and then one
            // that was.
            let second = dials(&mut reads, &five, 10, rng);
            assert!(second[..2].iter().all(|n| !first.contains(n)), "{first:?}, {second:?}");
            assert!(first.contains(&second[2]), "{first:?}, {second:?}");
            // And after that the two dialed longest ago.
            let third = dials(&mut reads, &five, 30, rng);
            assert!(third[..2].iter().all(|n| first.contains(n) && !second.contains(n)), "{first:?}, {second:?}, {third:?}");
            // One lit since goes before all of them, and one that is lit no
            // longer is forgotten.
            let sixth = dials(&mut reads, &[(6, 300), (1, 300), (2, 300), (3, 300)], 70, rng);
            assert_eq!(sixth[0], 6);
            assert_eq!(reads.dialed.len(), 4);
        }
        assert!(first_of[1..].iter().all(|times| (20..=60).contains(times)), "left to chance: {first_of:?}");
        // Those of the last era come after this one's, among those not dialed
        // yet and among the others alike.
        for seed in 0..50 {
            let rng = &mut StdRng::seed_from_u64(seed);
            let mut reads = Reads::default();
            let two_eras = [(1, 299), (2, 300), (3, 299), (4, 300), (5, 299)];
            let first = dials(&mut reads, &two_eras, 0, rng);
            assert!(matches!(first[..], [2, 4, _] | [4, 2, _]), "{first:?}");
            let second = dials(&mut reads, &two_eras, 10, rng);
            assert!(second[..2].iter().all(|n| [1, 3, 5].contains(n)), "{first:?}, {second:?}");
            assert!([2, 4].contains(&second[2]), "{first:?}, {second:?}");
        }
    }
}
