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
import { getIdentityPub, identitySecret } from './keypair';
import { MOST_LIFTS, isName, isOpen, listingKey, outdoes, playerName, type Signed } from './market';
import { boardState, boardUnread, boardView, entriesBy, myEntries, onBoardChange, tellBoard } from './marketBoard';
import {
  BACK, DONE, OVER, askedFor, asLift, asRide, isFor, isPicked, isSameFare, liftIn, liftOf, liftsIn, offersFor, rideIn, rideOf, ridesIn,
  type Lift, type LiftTerms, type Picked, type Ride, type RideTerms, type Trip,
} from './marketRides';
import { keyOf, openSealed, sealTo } from './sealTo';

const MINUTE = 60_000;
/** So long a request stands, and an offer, which the driver's game takes back then. (Until it does, one can have it.) */
export const RIDE_STANDS_MS = 60 * MINUTE;
export const LIFT_STANDS_MS = 10 * MINUTE;
/** …and if that game is gone, it is over by itself so long after it was made: later than that, as clocks may differ. */
const LIFT_LASTS_MS = 30 * MINUTE;
/** So long both stand, once they go together: more than any two flights take. (Between the highest two orbits one can
 *  leave every ten hours, and flies for almost two.) */
export const TOGETHER_MS = 48 * 60 * MINUTE;
/** Whoever picked an offer waits so long for an answer, which the driver's game gives by itself. And so long a game has
 *  to have had the board open before it calls anything too late: it may not have heard yet of what was said while it was
 *  closed, or asleep. */
const ANSWER_MS = 2 * MINUTE;
/** A pause this long between two looks is a sleep. */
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
function answerTo(ride: Ride, { who, lift: id }: Picked): Lift | 'no' | 'done' | null {
  if (isBlocked(who)) return 'no';
  const word = lastWord(who, id);
  if (!word) return null;
  const lift = asLift(word);
  return lift && isPicked(lift, ride) ? lift : word.state === DONE ? 'done' : 'no';
}

/** The offer that they picked, as far as this game has it… */
export function pickedOffer(now = Date.now()): Lift | null {
  const ride = myRide(now);
  const answer = ride?.picked && answerTo(ride, ride.picked);
  return answer && typeof answer === 'object' ? answer : null;
}
/** …and once its driver says that they come. */
export function whoComes(now = Date.now()): Lift | null {
  const lift = pickedOffer(now);
  return lift && lift.comes > 0 ? lift : null;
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
const endRide = ({ entry }: Ride, state = BACK): void => tellBoard(OVER.ride, { last: entry, state, until: Date.now() + TOGETHER_MS });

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
export const myOffers = (now = Date.now()): Lift[] => myLifts(now).filter(({ comes }) => comes === 0);

/** The request that an offer of theirs is for, as far as this game knows it: also one for which somebody was picked. */
export function requestOf({ rider, ride }: Pick<Lift, 'rider' | 'ride'>): Ride | null {
  const word = lastWord(rider, ride);
  return word && asRide(word);
}

/** The ride that they come for: what they said, and what the rider did, if that is known. */
export function comingFor(now = Date.now()): { lift: Lift; ride: Ride | null } | null {
  const lift = myLifts(now).find(({ comes }) => comes);
  return lift ? { lift, ride: requestOf(lift) } : null;
}

/** Offer to come for them, in place of what the player offered them before. Why that can't be, or null. */
export function offerLift(ride: Ride, { fare, ship, mins }: Pick<LiftTerms, 'fare' | 'ship' | 'mins'>): string | null {
  const now = Date.now();
  if (comingFor(now)) return 'YOU ARE ON A RIDE ALREADY.';
  const last = requestsHere(ride.region, now).find((one) => one.who === ride.who && one.entry.id === ride.entry.id);
  if (!last) return 'THAT REQUEST IS OVER.';
  const terms: LiftTerms = { rider: last.who, ride: last.entry.id, from: last.from.at, to: last.to.at, fare, ship, mins, key: keyOf(secretFor({ rider: last.who, ride: last.entry.id })), comes: 0 };
  if (!liftOf(liftIn(terms))) return 'THAT CANNOT BE OFFERED.';
  const mine = myOffers(now);
  const before = mine.filter((lift) => isFor(lift, last));
  if (mine.length - before.length >= MOST_LIFTS) return `YOU HAVE ${MOST_LIFTS} OFFERS OUT. TAKE ONE BACK FIRST.`;
  before.forEach((lift) => endLift(lift));
  tellBoard(liftIn(terms), { until: now + LIFT_LASTS_MS });
  return null;
}

/** They don't come for this one, whether or not they said that they do. */
export function takeBackLift(lift: Lift): void {
  coming = null; // (That is no news to them.)
  endLift(lift);
}
const endLift = ({ entry }: Lift, state = BACK): void => tellBoard(OVER.lift, { last: entry, state, until: entry.until });

/** They are there, says the rider, or the driver, whichever of these the player was: both are free for the next one. */
export function endTogether(as: 'rider' | 'driver'): void {
  const ride = as === 'rider' && whoComes() ? myRide() : null;
  const lift = as === 'driver' ? comingFor()?.lift : null;
  if (ride) endRide(ride, DONE);
  if (lift) endLift(lift, DONE);
}

/** Is the ride that they asked for on, with this driver? Null as long as nobody can tell. */
export const isOnWith = (lift: string): boolean | null => (boardState() !== 'live' || boardUnread() > 0 ? null : whoComes()?.entry.id === lift);
/** …or how did it end: was it over as they were there, or is it off? Null while it goes on, or as long as nobody can tell. */
export function howEnded({ ride, lift }: { ride: string; lift: string }): 'done' | 'off' | null {
  if (isOnWith(lift) !== false) return null;
  // (Where the driver said so, this game has said it, too, by now.)
  return lastWord(getIdentityPub() ?? '', ride)?.state === DONE ? 'done' : 'off';
}

// ── What the driver needs to dock ────────────────────────────────────────────

/** What a rider seals for the driver of this ride only the driver can open, on any computer of theirs. */
const secretFor = ({ rider, ride }: Pick<Lift, 'rider' | 'ride'>): Uint8Array => identitySecret(`ride:${rider}:${ride}`);
const about = (lift: Lift): string => `${lift.rider}:${lift.ride}:${lift.entry.id}`;

/** Does somebody come for them who has nothing from them yet (rideHandover.ts)? */
export function waitsForPasses(now = Date.now()): { ride: Ride; lift: Lift } | null {
  const [ride, lift] = [myRide(now), whoComes(now)];
  return ride && lift && !ride.picked!.handed ? { ride, lift } : null;
}

/** Give it to them. False if that is somebody else by now, or if it can't be sealed. */
export function handOver(text: string, to: Lift): boolean {
  const waits = waitsForPasses();
  const handed = waits?.lift.entry.id === to.entry.id && sealTo(waits.lift.key, text, about(waits.lift));
  if (!waits || !handed) return false;
  const terms = { ...waits.ride, picked: { ...waits.ride.picked!, handed } };
  if (!rideOf(rideIn(terms))) return false;
  tellRide(terms, waits.ride);
  return true;
}

/** What they got from whom they come for, once it is there. */
export function handedOver(now = Date.now()): { lift: Lift; ride: Ride; text: string } | null {
  const { lift, ride } = comingFor(now) ?? {};
  // (What is for another driver doesn't open.)
  const text = lift && ride?.picked?.handed && openSealed(secretFor(lift), ride.picked.handed, about(lift));
  return text ? { lift, ride: ride!, text } : null;
}

// ── Once a second ────────────────────────────────────────────────────────────

/** What is new for the player: an offer came for them, the driver they picked comes, or doesn't; or as a driver, they
 *  were picked, the rider called it off, or it is off by what another computer of theirs said, or they would come too
 *  late, so that their game took their offer back. Or the other one of the
 *  two says that they are there. */
export type RideNews =
  | { what: 'offer' | 'comes'; lift: Lift }
  | { what: 'gone' | 'there'; name: string }
  | { what: 'picked' | 'off' | 'other' | 'late'; lift: Lift; name: string };

/** Those of each kind that the player has heard of, for as long as the game runs. */
const told = new Set<string>();
const once = (what: string, { entry }: Lift): boolean => !told.has(`${what} ${entry.id}`) && !!told.add(`${what} ${entry.id}`);

let isNews = true;
onBoardChange(() => { isNews = true; });
let lookedAt = -Infinity;
/** It is looked at so often even if nothing on the board changes, as things end by themselves. */
const AGAIN_MS = 15_000;

/** Since when this game has had the board open and read, but for short pauses, and when it last looked. */
let awake = { since: 0, last: -Infinity };

/** In how many minutes the ship that they offered to come with can be there for this ride from where it is now; null for
 *  never, and undefined where nobody can tell. */
export type MinsNow = (lift: Lift, ride: Ride) => number | null | undefined;
/** So much later than they said, in minutes, and they don't come: the ship has missed its launch window, or is elsewhere. */
const LATE = 10;

/** Looked at once a second (main.ts tendBuilds). (Not before all of the board is read: what is found there first may be
 *  over by what comes next.) */
export function tendRides(now = Date.now(), minsNow: MinsNow = () => undefined): RideNews[] {
  if (boardState() !== 'live' || boardUnread() > 0) return [];
  if (Math.abs(now - awake.last) > ASLEEP_MS) awake.since = now;
  awake.last = now;
  if (!isNews && Math.abs(now - lookedAt) < AGAIN_MS) return [];
  isNews = false;
  lookedAt = now;
  return [...tendMine(now), ...tendLifts(now, minsNow)];
}
const hasListened = (now: number): boolean => now - awake.since >= ANSWER_MS;

/** The offer whose answer they wait for, and since when, by this computer's clock. */
let waits = { lift: '', since: 0 };

function tendMine(now: number): RideNews[] {
  const rides = myRides(now);
  const ride = rides.pop();
  rides.forEach((older) => endRide(older));
  if (!ride) return [];
  if (!ride.picked) return offersHere(now).filter((lift) => once('offer', lift)).map((lift) => ({ what: 'offer', lift }));
  const { picked } = ride;
  const answer = answerTo(ride, picked);
  if (answer === null) return [];
  if (answer === 'done') {
    endRide(ride, DONE);
    return [{ what: 'there', name: nameOf(picked.who) }];
  }
  if (answer !== 'no') {
    if (answer.comes > 0) return once('comes', answer) ? [{ what: 'comes', lift: answer }] : [];
    if (waits.lift !== picked.lift) waits = { lift: picked.lift, since: now };
    if (now < waits.since + ANSWER_MS || !hasListened(now)) return [];
  }
  // They can't come, or don't answer, or are BLOCKed by now: whoever else would come can say so again.
  unanswered.add(picked.lift);
  tellRide({ ...ride, picked: null }, ride);
  return isBlocked(picked.who) ? [] : [{ what: 'gone', name: nameOf(picked.who) }];
}

/** What a driver said, and what they know by now of whom it is for. */
interface Said {
  lift: Lift;
  /** The last word on the request, and the request, if that is open. */
  word: Signed | null;
  ride: Ride | null;
  isPicked: boolean;
}

/** Whom they come for, as far as this game has told them. */
let coming: Lift | null = null;

function tendLifts(now: number, minsNow: MinsNow): RideNews[] {
  const all = myLifts(now).map((lift): Said => {
    const word = lastWord(lift.rider, lift.ride);
    const ride = word && asRide(word);
    return { lift, word, ride, isPicked: !!ride && isPicked(lift, ride) };
  });
  const isOver = ({ lift, word }: Said): boolean => isBlocked(lift.rider) || (!!word && (!isOpen(word) || word.until <= now));
  const isOld = ({ lift }: Said): boolean => now >= lift.entry.from + LIFT_STANDS_MS;
  const isLate = ({ lift, ride }: Said): boolean => {
    const mins = ride ? minsNow(lift, ride) : undefined;
    return mins === null || (mins !== undefined && mins > lift.mins + LATE);
  };
  // They come for whom they said, or else for whoever picked them first.
  const said = all.find(({ lift }) => lift.comes > 0 && !isBlocked(lift.rider));
  const on = said ?? all.filter((one) => one.isPicked && !isOver(one) && !isLate(one)).sort((one, other) => inOrder(one.ride!, other.ride!))[0];
  const lost = coming && coming.entry.id !== said?.lift.entry.id ? newsOfLost(coming, now) : [];
  coming = on?.lift ?? null;
  return [...lost, ...all.flatMap((one): RideNews[] => {
    const { lift, ride } = one;
    if (one === said) {
      const news = newsBy(lift);
      if (news.length === 0) return [];
      endLift(lift, news[0].what === 'there' ? DONE : BACK);
      coming = null;
      return news;
    }
    if (one === on) {
      tellBoard(liftIn({ ...lift, mins: minsNow(lift, ride!) ?? lift.mins, comes: ride!.entry.rev }), { last: lift.entry, until: now + TOGETHER_MS });
      return [{ what: 'picked', lift, name: ride!.name }];
    }
    // They can't come for two; and nobody waits for what was offered long ago, or for a request that is over.
    const late = !on && !isOver(one) && isLate(one);
    if (on || late || isOver(one) || (isOld(one) && hasListened(now))) endLift(lift);
    return late ? [{ what: 'late', lift, name: ride!.name }] : [];
  })];
}

/** Has the rider for whom they come ended that? */
function newsBy(lift: Lift): RideNews[] {
  const word = lastWord(lift.rider, lift.ride);
  const ride = word && asRide(word);
  // (What the player's other computer goes by may be something that the rider said since.)
  if (!word || (ride && isPicked(lift, ride)) || (isOpen(word) && word.rev < lift.comes)) return [];
  return [word.state === DONE ? { what: 'there', name: nameOf(lift.rider) } : { what: 'off', lift, name: nameOf(lift.rider) }];
}

/** They come for somebody no longer, by what another computer of theirs said: as the rider ended it, or for another reason.
 *  (Two that were out of touch may have gone with two riders, and each taken back what the other one offered.) */
function newsOfLost(lift: Lift, now: number): RideNews[] {
  if (lift.entry.until <= now || isBlocked(lift.rider) || lastWord(getIdentityPub(), lift.entry.id)?.state === DONE) return [];
  const news = newsBy(lift);
  return news.length > 0 ? news : [{ what: 'other', lift, name: nameOf(lift.rider) }];
}

/** What somebody was called when they last signed something there. */
function nameOf(key: string): string {
  const last = entriesBy(new Set([key])).sort((one, other) => other.from - one.from).find(({ name }) => isName(name));
  return playerName((last?.name as string | undefined) ?? '');
}

export function forgetRidesForTest(): void {
  told.clear();
  unanswered.clear();
  awake = { since: 0, last: -Infinity };
  coming = null;
  waits = { lift: '', since: 0 };
  [isNews, lookedAt] = [true, -Infinity];
}
