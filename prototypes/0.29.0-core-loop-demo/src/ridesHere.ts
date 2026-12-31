/**
 * 🚕 The player's part in the rides on the market's board (marketRides.ts): asking for one and picking an offer, or
 * offering to come for somebody.
 *
 * What follows from that their game does by itself, once a second. The one of a driver who was picked signs that they
 * come, for whoever picked them first, and takes back what else they offered. If they can't come after all, or don't
 * answer, the rider's game opens the request again. Either of them can call it off at any time, and the other hears of
 * it.
 *
 * It all goes by what the two of them signed last, so it comes out the same on each computer of theirs.
 *
 * Pinned by ridesHere.test.ts, with several games, and by ridesRandom.test.ts.
 */

import { isBlocked } from './chatRooms';
import { getContact } from './contacts';
import { getIdentityPub } from './keypair';
import { MOST_LIFTS, isName, isOpen, listingKey, outdoes, playerName, type Signed } from './market';
import { boardView, entriesBy, myEntries, onBoardChange, tellBoard } from './marketBoard';
import {
  OVER, askedFor, asLift, asRide, isFor, isPicked, isSameFare, liftIn, liftsIn, offersFor, rideIn, ridesIn,
  type Lift, type LiftTerms, type Picked, type Ride, type RideTerms, type Trip,
} from './marketRides';

const MINUTE = 60_000;
/** So long a request stands, and an offer. */
export const RIDE_STANDS_MS = 60 * MINUTE;
export const LIFT_STANDS_MS = 10 * MINUTE;
/** …and both, once they go together: longer than any two flights take, and the waits for them. */
const TOGETHER_MS = 180 * MINUTE;
/** A driver who was picked just before their offer ended has that much longer to answer. (Their game does by itself.) */
const ANSWER_MS = MINUTE;

const isFriend = (key: string): boolean => getContact(key)?.friend === true;

/** The earlier one first, and in the same order on every computer. */
const inOrder = (one: Ride | Lift, other: Ride | Lift): number => one.entry.from - other.entry.from || (one.entry.id < other.entry.id ? -1 : 1);

/** The player's own requests and offers that are open, the first of them first. */
const myRides = (now: number): Ride[] => ridesIn(myEntries()).filter(({ entry }) => entry.until > now).sort(inOrder);
const myLifts = (now: number): Lift[] => liftsIn(myEntries()).filter(({ entry }) => entry.until + ANSWER_MS > now).sort(inOrder);

/** What somebody signed last under this name, whatever that is, if this game has heard of it. */
const lastWord = (seller: string, id: string): Signed | null =>
  entriesBy(new Set([seller])).filter((entry) => listingKey(entry) === listingKey({ seller, id })).reduce<Signed | null>((last, entry) => (!last || outdoes(entry, last) ? entry : last), null);

// ── Whoever wants to go somewhere ────────────────────────────────────────────

/** The ride that they ask for now, or are on, if any. */
export const myRide = (now = Date.now()): Ride | null => myRides(now).at(-1) ?? null;

/** The offers for it, but for those of who is BLOCKed. */
export function offersHere(now = Date.now()): Lift[] {
  const [ride, board] = [myRide(now), boardView(now)];
  return ride && board ? offersFor(ride, board, isFriend) : [];
}

/** The offer that they picked, once its driver says that they come. */
export function whoComes(now = Date.now()): Lift | null {
  const ride = myRide(now);
  return (ride?.picked && offersHere(now).find((lift) => lift.comes && isPicked(lift, ride))) || null;
}

function tellRide(terms: RideTerms, last?: Ride): void {
  tellBoard(rideIn(terms), { last: last?.entry, until: Date.now() + (terms.picked ? TOGETHER_MS : RIDE_STANDS_MS) });
}

/** Ask for one. Why that can't be, or null. */
export function askForRide({ region, from, to }: Trip, friends = false): string | null {
  if (myRide()) return 'YOU HAVE ASKED FOR A RIDE. TAKE THAT BACK FIRST.';
  if (from.at === to.at) return 'YOU ARE THERE ALREADY.';
  tellRide({ region, from, to, friends, picked: null });
  return null;
}

/** They don't want it any more, whoever comes. */
export function takeBackRide(): void {
  for (const ride of myRides(Date.now())) endRide(ride);
}
const endRide = ({ entry }: Ride): void => tellBoard(OVER.ride, { last: entry, state: BACK, until: Date.now() + TOGETHER_MS });

/** Go with this driver, for what they ask. Why that can't be, or null. (Nothing is paid by that.) */
export function pickLift({ who, entry, fare }: Lift): string | null {
  const now = Date.now();
  const ride = myRide(now);
  if (!ride) return 'YOU HAVE NOT ASKED FOR A RIDE.';
  if (whoComes(now)) return 'SOMEBODY COMES FOR YOU ALREADY.';
  // (It may have changed while they looked at it.)
  const lift = offersHere(now).find((one) => one.who === who && one.entry.id === entry.id && isSameFare(one.fare, fare));
  if (!lift) return 'THAT OFFER IS OVER.';
  tellRide({ ...ride, picked: { who, lift: entry.id, fare: lift.fare } }, ride);
  return null;
}

// ── Whoever drives ───────────────────────────────────────────────────────────

/** What there is to come for around this planet, the newest first. */
export function requestsHere(region: string, now = Date.now()): Ride[] {
  const board = boardView(now);
  return board ? askedFor(board, region, getIdentityPub(), isFriend) : [];
}

/** What they offer now. */
export const myOffers = (now = Date.now()): Lift[] => myLifts(now).filter(({ entry, comes }) => !comes && entry.until > now);

/** The ride that they come for: what they said, and what the rider did, if that is known. */
export function comingFor(now = Date.now()): { lift: Lift; ride: Ride | null } | null {
  const lift = myLifts(now).find(({ comes }) => comes);
  if (!lift) return null;
  const word = lastWord(lift.rider, lift.ride);
  return { lift, ride: word && asRide(word) };
}

/** Offer to come for them, in place of what the player offered them before. Why that can't be, or null. */
export function offerLift(ride: Ride, { fare, ship, mins }: Pick<LiftTerms, 'fare' | 'ship' | 'mins'>): string | null {
  const now = Date.now();
  if (comingFor(now)) return 'YOU ARE ON A RIDE ALREADY.';
  const last = requestsHere(ride.region, now).find((one) => one.who === ride.who && one.entry.id === ride.entry.id);
  if (!last) return 'THAT REQUEST IS OVER.';
  const mine = myOffers(now);
  const before = mine.filter((lift) => isFor(lift, last));
  if (mine.length - before.length >= MOST_LIFTS) return `YOU HAVE ${MOST_LIFTS} OFFERS OUT. TAKE ONE BACK FIRST.`;
  before.forEach(endLift);
  const terms: LiftTerms = { rider: last.who, ride: last.entry.id, from: last.from.at, to: last.to.at, fare, ship, mins, comes: false };
  // (By the rider's clock, if that is ahead, or it could be over for them at once.)
  tellBoard(liftIn(terms), { until: Math.max(now, last.entry.from) + LIFT_STANDS_MS });
  return null;
}

/** They don't come for this one, whether or not they said that they do. */
export const takeBackLift = (lift: Lift): void => endLift(lift);
const endLift = ({ entry }: Lift): void => tellBoard(OVER.lift, { last: entry, state: BACK, until: Date.now() + TOGETHER_MS });

/** How either of them ends it. */
const BACK = 'back';

// ── Once a second ────────────────────────────────────────────────────────────

/** What is new for the player: an offer came for them, the driver they picked comes, or doesn't; or as a driver, they
 *  were picked, or the rider called it off. */
export type RideNews =
  | { what: 'offer' | 'comes'; lift: Lift }
  | { what: 'gone'; picked: Picked; name: string }
  | { what: 'picked' | 'off'; lift: Lift; name: string };

/** Those of each kind that the player has heard of, for as long as the game runs. */
const told = new Set<string>();
const once = (what: string, { entry }: Lift): boolean => !told.has(`${what} ${entry.id}`) && !!told.add(`${what} ${entry.id}`);

let isNews = true;
onBoardChange(() => { isNews = true; });
let lookedAt = -Infinity;
/** It is looked at so often even if nothing on the board changes, as things end by themselves. */
const AGAIN_MS = 15_000;

/** Looked at once a second (main.ts tendBuilds). */
export function tendRides(now = Date.now()): RideNews[] {
  if (!isNews && Math.abs(now - lookedAt) < AGAIN_MS) return [];
  isNews = false;
  lookedAt = now;
  return [...tendMine(now), ...tendLifts(now)];
}

function tendMine(now: number): RideNews[] {
  const rides = myRides(now);
  const ride = rides.pop();
  rides.forEach(endRide);
  if (!ride) return [];
  if (!ride.picked) return offersHere(now).filter((lift) => once('offer', lift)).map((lift) => ({ what: 'offer', lift }));
  const { picked } = ride;
  const word = lastWord(picked.who, picked.lift);
  // (Their game hasn't heard of that offer yet, after the page was loaded again.)
  if (!word) return [];
  const lift = isBlocked(picked.who) ? null : asLift(word);
  if (lift && isPicked(lift, ride)) {
    if (lift.comes) return once('comes', lift) ? [{ what: 'comes', lift }] : [];
    if (word.until + ANSWER_MS > now) return [];
  }
  // They can't come, or don't answer, or are BLOCKed by now: whoever else would come can say so again.
  tellRide({ ...ride, picked: null }, ride);
  return isBlocked(picked.who) ? [] : [{ what: 'gone', picked, name: nameOf(picked.who) }];
}

function tendLifts(now: number): RideNews[] {
  const lifts = myLifts(now);
  let on = lifts.find(({ comes }) => comes);
  return lifts.flatMap((lift): RideNews[] => {
    const word = lastWord(lift.rider, lift.ride);
    const ride = word && asRide(word);
    const isMine = !!ride && isPicked(lift, ride);
    if (lift === on) {
      const hasBlocked = isBlocked(lift.rider);
      if ((isMine || !word) && !hasBlocked) return [];
      endLift(lift);
      return hasBlocked ? [] : [{ what: 'off', lift, name: nameOf(lift.rider) }];
    }
    if (isMine && !on) {
      on = lift;
      tellBoard(liftIn({ ...lift, comes: true }), { last: lift.entry, until: now + TOGETHER_MS });
      return [{ what: 'picked', lift, name: ride.name }];
    }
    // They can't come for two; and nobody waits any more for what was offered for a request that is over.
    if (on || (word && (!isOpen(word) || word.until <= now))) endLift(lift);
    return [];
  });
}

/** What somebody was called when they last signed something there. */
function nameOf(key: string): string {
  const last = entriesBy(new Set([key])).sort((one, other) => other.from - one.from).find(({ name }) => isName(name));
  return playerName((last?.name as string | undefined) ?? '');
}

export function forgetRidesForTest(): void {
  told.clear();
  [isNews, lookedAt] = [true, -Infinity];
}
