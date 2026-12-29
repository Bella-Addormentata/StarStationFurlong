//! 🛰️ When the welcome room's beacons are read, and whose computers are dialed
//! first (main.rs `beacon_fallback`).
//!
//! A computer with no way into the welcome room asks the Chia chain whose
//! beacon is lit, and dials those computers, a few at a time, until somebody
//! has let it in. It may have to wait for hours: nobody else is online, and the
//! game goes on, which keeps the room open in the background while its player is
//! elsewhere. So the reads become rare:
//!
//! - After a read that led nowhere the beacons are not read again for ten
//!   minutes, then for twenty, and so on up to four hours ([`Reads::begins`]),
//!   counted from the last of its dials ([`Reads::dials`]). The next wait
//!   begins anew once nobody waits any more: somebody has let this computer in,
//!   or its page is gone ([`Reads::rest`]).
//! - A read that did not come about, as at a start with no network yet, uses
//!   none of that up. The next may come after a minute, then after two, and so
//!   on up to ten ([`Reads::failed`]).
//!
//! The time is kept by two clocks ([`Moment`]): a wait of last night's is over
//! when the lid is opened in the morning.

use std::cmp::Reverse;

use rand::seq::SliceRandom;
use rand::Rng;

use crate::chia_knock::Moment;

/// How long the beacons are not read again after the first read that led
/// nowhere, in seconds. It doubles with each one after that.
const AFTER_VAIN: u64 = 10 * 60;
/// And no longer than this.
const AFTER_VAIN_MOST: u64 = 4 * 60 * 60;
/// How long after the first read that did not come about. It doubles too, up
/// to [`AFTER_VAIN`].
const AFTER_FAILED: u64 = 60;
/// How many computers are dialed after one read, at most. A dial that nobody
/// answers takes about four and a half minutes, so three at a time are through
/// with them in half an hour.
const DIALED_MOST: usize = 20;

/// `first`, doubled `times` times, and `most` at the most.
fn grown(first: u64, times: u32, most: u64) -> u64 {
    first.saturating_mul(1u64.checked_shl(times).unwrap_or(u64::MAX)).min(most)
}

/// What the reads for one room have come to since the node started.
#[derive(Debug, Default)]
pub(crate) struct Reads {
    /// When the last read began or the last of its dials did, and for how many
    /// seconds from then on none begins. `None` before the first.
    last: Option<(Moment, u64)>,
    /// How many reads led nowhere since a page began to wait, the one that runs
    /// included.
    vain: u32,
    /// How many in a row did not come about.
    failed: u32,
}

impl Reads {
    /// May the beacons be read at `now`? Then that read counts as one that
    /// leads nowhere until something else is said of it. `Some(true)` for the
    /// first one of all.
    pub(crate) fn begins(&mut self, now: Moment) -> Option<bool> {
        if self.last.is_some_and(|(at, wait)| at.within(now, wait)) {
            return None;
        }
        let first = self.last.replace((now, grown(AFTER_VAIN, self.vain, AFTER_VAIN_MOST))).is_none();
        self.vain = self.vain.saturating_add(1);
        Some(first)
    }

    /// The read that began last did not come about: by `now` the chain has
    /// said nothing. Whether it is the first in a row.
    pub(crate) fn failed(&mut self, now: Moment) -> bool {
        self.vain = self.vain.saturating_sub(1);
        self.last = Some((now, grown(AFTER_FAILED, self.failed, AFTER_VAIN)));
        self.failed = self.failed.saturating_add(1);
        self.failed == 1
    }

    /// It did: the chain has said whose beacon is lit.
    pub(crate) fn came_about(&mut self) {
        self.failed = 0;
    }

    /// One of the computers it named is dialed at `now`: the wait for the next
    /// read begins with the last of them.
    pub(crate) fn dials(&mut self, now: Moment) {
        if let Some((at, _)) = &mut self.last {
            *at = now;
        }
    }

    /// Nobody waits for a way in any more. Whoever does so next has the beacons
    /// read as at first, though not sooner after the last read than ever. Those
    /// that did not come about still count: a link that comes and goes says
    /// nothing of the chain.
    pub(crate) fn rest(&mut self) {
        self.vain = 0;
        if let Some((_, wait)) = &mut self.last {
            *wait = (*wait).min(AFTER_VAIN);
        }
    }
}

/// The beacons that a read has `found`, one for each computer, in the order in
/// which these are dialed, and [`DIALED_MOST`] at the most; `era` says of which
/// era one is.
///
/// Those of this era come before the last one's, and the rest is left to
/// chance. The newest is not the likeliest to be on: a computer that always is
/// writes its beacon on the era's first day. Nor can anybody who lights many
/// of them late in the era keep the others out.
pub(crate) fn in_turn<T>(mut found: Vec<T>, era: impl Fn(&T) -> u64, rng: &mut impl Rng) -> Vec<T> {
    found.shuffle(rng);
    found.sort_by_key(|beacon| Reverse(era(beacon)));
    found.truncate(DIALED_MOST);
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{rngs::StdRng, SeedableRng};
    use std::time::{Duration, Instant};

    /// Moments after a common start: by so many minutes on the wall clock, and
    /// by so many on the one that stands still while the computer sleeps.
    fn clocks() -> impl Fn(u64, u64) -> Moment + Copy {
        let steady = Instant::now();
        move |wall, on| Moment::of(1_800_000_000 + 60 * wall, steady + Duration::from_secs(60 * on))
    }

    /// The minutes, of those `from` one `until` another, at which a computer
    /// that asks every minute has the beacons read.
    fn read_at(reads: &mut Reads, at: impl Fn(u64) -> Moment, from: u64, until: u64) -> Vec<u64> {
        (from..until).filter(|minute| reads.begins(at(*minute)).is_some()).collect()
    }

    #[test]
    fn reads_that_lead_nowhere_become_rare() {
        let clocks = clocks();
        let at = |minutes: u64| clocks(minutes, minutes);
        let mut reads = Reads::default();
        assert_eq!(reads.begins(at(0)), Some(true), "the first is said in the log");
        assert_eq!(reads.begins(at(0)), None, "a second caller, while it runs");
        // Ten minutes, twenty, and so on up to four hours: ten reads in the
        // first day, where one in ten minutes would make 144.
        assert_eq!(read_at(&mut reads, at, 1, 24 * 60), [10, 30, 70, 150, 310, 550, 790, 1030, 1270]);
        // However long it lasts.
        for (read, vain) in (0..).zip([31, 32, 33, 63, 64, 65, u32::MAX]) {
            let begun = 10_000 + 1_000 * read;
            reads.vain = vain;
            assert_eq!(reads.begins(at(begun)), Some(false));
            assert_eq!(read_at(&mut reads, at, begun + 1, begun + 300), [begun + 240], "after {vain} of them");
        }
        assert_eq!(reads.vain, u32::MAX);
    }

    #[test]
    fn a_read_that_did_not_come_about_is_followed_by_another_soon() {
        let clocks = clocks();
        let at = |minutes: u64| clocks(minutes, minutes);
        let mut reads = Reads::default();
        // A start with no network: again after a minute, two, four, eight, and
        // then every ten. It counts from when the read has failed, here a
        // minute after it began.
        let mut tried = Vec::new();
        for minute in 0..60 {
            if reads.begins(at(minute)).is_some() {
                assert_eq!(reads.failed(at(minute + 1)), tried.is_empty(), "said once for a row of them");
                tried.push(minute);
            }
        }
        assert_eq!(tried, [0, 2, 5, 10, 19, 30, 41, 52]);
        // The chain answers, and nobody's beacon is lit: ten minutes, as after
        // the first read that leads nowhere, and then twenty.
        assert_eq!(reads.begins(at(70)), Some(false));
        reads.came_about();
        assert_eq!(read_at(&mut reads, at, 71, 101), [80, 100]);
        // Once it has answered, a read that fails is the first in a row again,
        // and those that led nowhere still count.
        assert!(reads.begins(at(140)).is_some());
        assert!(reads.failed(at(140)));
        assert_eq!(read_at(&mut reads, at, 141, 260), [141, 221]);
    }

    /// All that a read found are dialed, which takes half an hour for twenty.
    #[test]
    fn the_wait_for_the_next_read_begins_with_the_last_dial() {
        let clocks = clocks();
        let at = |minutes: u64| clocks(minutes, minutes);
        let mut reads = Reads::default();
        reads.dials(at(0));
        assert!(reads.begins(at(1)).is_some());
        for minute in [1, 6, 11, 16, 21, 26] {
            assert_eq!(reads.begins(at(minute)), None, "at {minute}");
            reads.dials(at(minute));
        }
        assert_eq!(read_at(&mut reads, at, 27, 100), [36, 56, 96]);
    }

    #[test]
    fn once_nobody_waits_the_next_wait_begins_anew() {
        let clocks = clocks();
        let at = |minutes: u64| clocks(minutes, minutes);
        let mut reads = Reads::default();
        reads.rest();
        assert_eq!(reads.begins(at(0)), Some(true), "nothing was read before: the first may begin");
        assert_eq!(read_at(&mut reads, at, 1, 160), [10, 30, 70, 150]);
        // Let in five minutes after the last read, and alone again at once.
        reads.rest();
        assert_eq!(read_at(&mut reads, at, 156, 240), [160, 170, 190, 230], "ten minutes after the last read, and then as from the first on");
        // Let in while a read runs that does not come about.
        assert!(reads.begins(at(320)).is_some());
        reads.rest();
        reads.failed(at(320));
        assert_eq!(read_at(&mut reads, at, 321, 360), [321, 331, 351]);
        // The next one after a read that did not come about is as near as it
        // was, and a row of them goes on.
        let mut reads = Reads::default();
        for minute in [0, 1, 3] {
            assert!(reads.begins(at(minute)).is_some(), "at {minute}");
            assert_eq!(reads.failed(at(minute)), minute == 0);
        }
        reads.rest();
        assert_eq!(reads.begins(at(6)), None);
        assert!(reads.begins(at(7)).is_some());
        assert!(!reads.failed(at(7)), "it was said");
        assert_eq!(read_at(&mut reads, at, 8, 40), [15, 25]);
    }

    #[test]
    fn a_wait_of_last_nights_is_over_in_the_morning() {
        let clocks = clocks();
        let mut reads = Reads::default();
        assert_eq!(read_at(&mut reads, |minutes| clocks(minutes, minutes), 0, 320), [0, 10, 30, 70, 150, 310]);
        // The lid was closed at minute 320 for eight hours, in which one of the
        // clocks stood still.
        assert!(reads.begins(clocks(800, 320)).is_some());
        // And a wall clock that is set back holds nothing up.
        assert_eq!(read_at(&mut reads, |minutes| clocks(100, minutes), 321, 700), [560]);
    }

    #[test]
    fn those_of_this_era_are_dialed_first_and_the_rest_is_left_to_chance() {
        let mut first_of = [0; 6];
        let mut kept = [0; 40];
        for seed in 0..200 {
            let rng = &mut StdRng::seed_from_u64(seed);
            let five = in_turn((1..=5usize).map(|n| (n, 300)).collect(), |(_, era)| *era, rng);
            first_of[five[0].0] += 1;
            let two_eras = in_turn(vec![(1, 299), (2, 300), (3, 299), (4, 300), (5, 299)], |(_, era)| *era, rng);
            assert_eq!(two_eras.iter().map(|(_, era)| *era).collect::<Vec<_>>(), [300, 300, 299, 299, 299]);
            // Forty lit in one era: each has its chance.
            let many = in_turn((0..40usize).map(|n| (n, 300)).collect(), |(_, era)| *era, rng);
            assert_eq!(many.len(), DIALED_MOST);
            many.iter().for_each(|(n, _)| kept[*n] += 1);
        }
        assert!(first_of[1..].iter().all(|times| (20..=60).contains(times)), "{first_of:?}");
        assert!(kept.iter().all(|times| (70..=130).contains(times)), "{kept:?}");
        // The last era's fill the places that this one's leave.
        let mixed = in_turn((0..40usize).map(|n| (n, if n < 5 { 300 } else { 299 })).collect(), |(_, era)| *era, &mut StdRng::seed_from_u64(7));
        assert!(mixed[..5].iter().all(|(n, _)| *n < 5) && mixed.len() == DIALED_MOST);
    }
}
