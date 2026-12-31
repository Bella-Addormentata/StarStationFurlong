/**
 * 🚕 The player's part in the rides on the market's board (marketRides.ts): asking for one and picking an offer, or
 * offering to come for somebody.
 *
 * What follows from that their game does by itself, once a second. The one of a driver who was picked signs that they
 * come, for whoever picked them first, and takes back what else they offered. If they can't come after all, or their
 * game doesn't answer, the rider's opens the request again. Either of them can call it off at any time, and the other
 * hears of it.
 *
 * It all goes by what the two of them signed last, so it comes out the same on each computer of theirs.
 *
 * Pinned by ridesHere.test.ts, with several games, and by ridesRandom.test.ts.
 */

import { isBlocked } from './chatRooms';
import { getContact } from './contacts';
import { getIdentityPub } from './keypair';
import { MOST_LIFTS, isName, isOpen, listingKey, outdoes, playerName, type Signed } from './market';
import { boardUnread, boardView, entriesBy, myEntries, onBoardChange, tellBoard } from './marketBoard';
import {
  OVER, askedFor, asLift, asRide, isFor, isPicked, isSameFare, liftIn, liftOf, liftsIn, offersFor, rideIn, rideOf, ridesIn,
  type Lift, type LiftTerms, type Picked, type Ride, type RideTerms, type Trip,
} from './marketRides';

const MINUTE = 60_000;
/** So long a request stands, and an offer, which the driver's game takes back then. */
export const RIDE_STANDS_MS = 60 * MINUTE;
export const LIFT_STANDS_MS = 10 * MINUTE;
/** …and if that game is gone, it is over by itself so long after it was made: later than that, as clocks may differ. */
const LIFT_LASTS_MS = 30 * MINUTE;
/** So long both stand, once they go together: more than any two flights take. (Between the highest two orbits one can
 *  leave every ten hours, and flies for almost two.) */
const TOGETHER_MS = 48 * 60 * MINUTE;
/** A driver who was picked just as their offer ended can have it all the same… */
const LATE_MS = MINUTE;
/** …and whoever picked one waits so long for an answer, which that game gives by itself… */
const ANSWER_MS = 2 * MINUTE;
/** …but not while their own computer was asleep: it has to hear first of what was said meanwhile. A pause this long
 *  between two looks is a sleep. */
const ASLEEP_MS = 90_000;

const isFriend = (key: string): boolean => getContact(key)?.friend === true;

/** The earlier one first, and in the same order on every computer. */
const inOrder = (one: Ride | Lift, other: Ride | Lift): number => one.entry.from - other.entry.from || (one.entry.id < other.entry.id ? -1 : 1);

/** The player's own requests and offers that are open, the first of them first. */
const myRides = (now: number): Ride[] => ridesIn(myEntries()).filter(({ entry }) => entry.until > now).sort(inOrder);
const myLifts = (now: number): Lift[] => liftsIn(myEntries()).filter(({ entry }) => entry.until > now).sort(inOrder);

/** What somebody signed last under this name, whatever that is, if this game has heard of it. */
const lastWord = (seller: string, id: string): Signed | null =>
  entriesBy(new Set([seller])).filter((entry) => listingKey(entry) === listingKey({ seller, id })).reduce<Signed | null>((last, entry) => (!last || outdoes(entry, last) ? entry : last), null);

// ── Whoever wants to go somewhere ────────────────────────────────────────────

/** The ride that they ask for now, or are on, if any. */
export const myRide = (now = Date.now()): Ride | null => myRides(now).at(-1) ?? null;

/** Offers that they picked, and got no answer to: whoever made them is gone. */
const unanswered = new Set<string>();

/** The offers for it, but for those of who is BLOCKed. */
export function offersHere(now = Date.now()): Lift[] {
  const [ride, board] = [myRide(now), boardView(now)];
  return ride && board ? offersFor(ride, board, isFriend).filter(({ entry }) => !unanswered.has(entry.id)) : [];
}

/** What became of the offer that they picked: null as long as that isn't known. */
function answerTo(ride: Ride, { who, lift: id }: Picked): Lift | 'no' | null {
  if (isBlocked(who)) return 'no';
  const word = lastWord(who, id);
  const lift = word && asLift(word);
  return lift && isPicked(lift, ride) ? lift : word && 'no';
}

/** The offer that they picked, once its driver says that they come. */
export function whoComes(now = Date.now()): Lift | null {
  const ride = myRide(now);
  const lift = ride?.picked && answerTo(ride, ride.picked);
  return lift && lift !== 'no' && lift.comes > 0 ? lift : null;
}

function tellRide(terms: RideTerms, last?: Ride): void {
  tellBoard(rideIn(terms), { last: last?.entry, until: Date.now() + (terms.picked ? TOGETHER_MS : RIDE_STANDS_MS) });
}

/** Ask for one. Why that can't be, or null. */
export function askForRide({ region, from, to }: Trip, friends = false): string | null {
  if (myRide()) return 'YOU HAVE ASKED FOR A RIDE. TAKE THAT BACK FIRST.';
  if (from.at === to.at) return 'YOU ARE THERE ALREADY.';
  const terms = { region, from, to, friends, picked: null };
  if (!rideOf(rideIn(terms))) return 'NO SHIP FLIES THERE.';
  tellRide(terms);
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
export const myOffers = (now = Date.now()): Lift[] => myLifts(now).filter(({ entry, comes }) => !comes && now < entry.from + LIFT_STANDS_MS);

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
  const terms: LiftTerms = { rider: last.who, ride: last.entry.id, from: last.from.at, to: last.to.at, fare, ship, mins, comes: 0 };
  if (!liftOf(liftIn(terms))) return 'THAT CANNOT BE OFFERED.';
  const mine = myOffers(now);
  const before = mine.filter((lift) => isFor(lift, last));
  if (mine.length - before.length >= MOST_LIFTS) return `YOU HAVE ${MOST_LIFTS} OFFERS OUT. TAKE ONE BACK FIRST.`;
  before.forEach(endLift);
  tellBoard(liftIn(terms), { until: now + LIFT_LASTS_MS });
  return null;
}

/** They don't come for this one, whether or not they said that they do. */
export const takeBackLift = (lift: Lift): void => endLift(lift);
const endLift = ({ entry }: Lift): void => tellBoard(OVER.lift, { last: entry, state: BACK, until: entry.until });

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

/** Looked at once a second (main.ts tendBuilds). (Not before all of the board is read: what is found there first may be
 *  over by what comes next.) */
export function tendRides(now = Date.now()): RideNews[] {
  if (boardUnread() > 0) return [];
  if (!isNews && Math.abs(now - lookedAt) < AGAIN_MS) return [];
  isNews = false;
  lookedAt = now;
  return [...tendMine(now), ...tendLifts(now)];
}

/** Since when this game has been waiting for an answer to the offer that they picked, and when it last looked. */
let waits = { lift: '', since: 0, last: 0 };
function hasWaited({ lift }: Picked, now: number): boolean {
  if (waits.lift !== lift || Math.abs(now - waits.last) > ASLEEP_MS) waits = { lift, since: now, last: now };
  waits.last = now;
  return now - waits.since >= ANSWER_MS;
}

function tendMine(now: number): RideNews[] {
  const rides = myRides(now);
  const ride = rides.pop();
  rides.forEach(endRide);
  if (!ride) return [];
  if (!ride.picked) return offersHere(now).filter((lift) => once('offer', lift)).map((lift) => ({ what: 'offer', lift }));
  const { picked } = ride;
  const answer = answerTo(ride, picked);
  if (answer && answer !== 'no' && answer.comes > 0) return once('comes', answer) ? [{ what: 'comes', lift: answer }] : [];
  if (answer === null || (answer !== 'no' && !hasWaited(picked, now))) return [];
  // They can't come, or don't answer, or are BLOCKed by now: whoever else would come can say so again.
  unanswered.add(picked.lift);
  tellRide({ ...ride, picked: null }, ride);
  return isBlocked(picked.who) ? [] : [{ what: 'gone', picked, name: nameOf(picked.who) }];
}

function tendLifts(now: number): RideNews[] {
  const lifts = myLifts(now);
  let on = lifts.find(({ comes, rider }) => comes > 0 && !isBlocked(rider));
  return lifts.flatMap((lift): RideNews[] => {
    const word = lastWord(lift.rider, lift.ride);
    const ride = word && asRide(word);
    const isMine = !!ride && isPicked(lift, ride);
    if (lift === on) {
      // (What the player's other computer goes by may be something that the rider said since.)
      if (isMine || !word || (isOpen(word) && word.rev < lift.comes)) return [];
      endLift(lift);
      return [{ what: 'off', lift, name: nameOf(lift.rider) }];
    }
    // They can't come for two, nor for who is BLOCKed; and nobody waits for what was offered long ago, or for a request
    // that is over.
    const isOld = now >= lift.entry.from + LIFT_STANDS_MS + LATE_MS;
    if (on || isOld || isBlocked(lift.rider) || (word && (!isOpen(word) || word.until <= now))) {
      endLift(lift);
      return [];
    }
    if (!isMine) return [];
    on = lift;
    tellBoard(liftIn({ ...lift, comes: ride.entry.rev }), { last: lift.entry, until: now + TOGETHER_MS });
    return [{ what: 'picked', lift, name: ride.name }];
  });
}

/** What somebody was called when they last signed something there. */
function nameOf(key: string): string {
  const last = entriesBy(new Set([key])).sort((one, other) => other.from - one.from).find(({ name }) => isName(name));
  return playerName((last?.name as string | undefined) ?? '');
}

export function forgetRidesForTest(): void {
  told.clear();
  unanswered.clear();
  waits = { lift: '', since: 0, last: 0 };
  [isNews, lookedAt] = [true, -Infinity];
}
