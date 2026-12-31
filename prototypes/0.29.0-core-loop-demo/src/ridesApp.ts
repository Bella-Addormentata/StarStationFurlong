/**
 * 🚕 RIDES in the SpacePhone's PLANS app (flightPlansApp.ts has a tab for it): what there is to say to this player
 * (ridesPage.ts), and what follows from its buttons: they ask for a ride and pick who comes (ridesHere.ts), or go on
 * duty with a ship of their own and offer to come (taxiDuty.ts). They hear of what is new wherever they are in the game.
 *
 * Nothing goes by one press that can't be taken back: a player who picks somebody who is no friend of theirs, and
 * whoever calls off a ride that somebody comes for, is asked once more.
 *
 * Shown by showLive (machinePanel.ts), and brought up to date once a second. Pinned by ridesApp.test.ts.
 */

import { BANK_SETTLE_MS } from './bankBackup';
import { getContact } from './contacts';
import { hasFares, hasWithThem, isPaid, payAnyway, tendFares } from './faresHere';
import { showLive } from './machinePanel';
import { boardState, boardWords, wantBoard } from './marketBoard';
import type { Lift, Ride } from './marketRides';
import { pressOnce } from './phoneKeys';
import {
  askForRide, comingFor, endTogether, isOnWith, myOffers, myRide, offerLift, offersHere, pickLift, pickedOffer, requestOf, requestsHere, takeBackLift, takeBackRide, tendRides, whoComes,
} from './ridesHere';
import {
  OFF_LIFT, OFF_RIDE, OVER_LIFT, OVER_RIDE, askedWords, hereWords, liftKey, nextFare, requestsShown, rideKey, rideWords, ridesPageHtml, type Asked, type RidesPage,
} from './ridesPage';
import { hasPasses, hasPlanFor, tendGates } from './rideGates';
import { hasGate, minsThere, stopOf, stopsFrom, wayFor, whereIs, type Cab, type Standing } from './rideWays';
import { withStationSnapshot } from './stationDirectory';
import type { StationRecord } from './stations';
import { dutyAround, fareNow, goOffDuty, goOnDuty, setFare, tendDuty } from './taxiDuty';

/** What main.ts knows of the player. */
export interface RidesHere extends Standing {
  /** The station that they are at, and null while they are on their way. */
  station: StationRecord | null;
  /** Around which planet they are. */
  region: string;
  /** The ship of their own that they are aboard, if it can fly. */
  ship: { room: string; name: string; tank: number; fuel: number } | null;
  /** The ship that they are in is in flight. */
  isUnderWay: boolean;
}

let here: () => RidesHere = () => ({ roomId: '', docks: new Map(), station: null, region: '', ship: null, isUnderWay: false });
export const initRides = (reads: () => RidesHere): void => { here = reads; };

/** Where they want to go, whether only friends are to come, why nothing came of the last button, what they have to say
 *  yes to, and are they about to change what they ask for (ridesPage.ts RidesPage)? */
let to = '';
let friends = false;
let refused = '';
let sure = '';
let setsFare = false;

const isFriend = (key: string): boolean => getContact(key)?.friend === true;

/** Their ship as it is now, if they are aboard and it is at a station. */
function cabNow({ station, region, ship }: RidesHere, now: number): (Cab & { room: string }) | null {
  const at = ship && station && stopOf(station, now);
  return at && { room: ship.room, region, at, tank: ship.tank, fuel: ship.fuel };
}

function askedOf(ride: Ride, offers: readonly Lift[], cab: Cab | null, now: number): Asked {
  return { ride, offered: offers.find((lift) => lift.rider === ride.who && lift.ride === ride.entry.id) ?? null, way: cab && wayFor(cab, ride, now) };
}

/** What keeps the board from being read, or '' once all of it was. (Whatever is written there from then on is read in a
 *  moment, and nobody has to hear of that.) */
function whatBoard(): string {
  const words = boardWords();
  isRead = boardState() === 'live' && (isRead || words === '');
  return isRead ? '' : words;
}
let isRead = false;

const pageNow = (now: number): RidesPage => withStationSnapshot(() => pageOf(here(), now));

function pageOf(at: RidesHere, now: number): RidesPage {
  const { station, region, ship } = at;
  const [ride, picked, coming] = [myRide(now), pickedOffer(now), comingFor(now)];
  const from = station && stopOf(station, now);
  const stops = station && from ? stopsFrom(station, now) : [];
  const duty = dutyAround();
  const [offers, cab] = [myOffers(now), cabNow(at, now)];
  const mine = ship && { name: ship.name, tank: ship.tank, fuel: ship.fuel, at: cab && cab.at };
  const asked = duty ? requestsHere(duty, now).map((ride) => askedOf(ride, offers, cab, now)) : [];
  return {
    now, region, board: whatBoard(), refused, sure, isFriend,
    wants: {
      from, hasGate: station !== null && hasGate(station), stops, to: stops.find((stop) => stop.at === to) ?? null, friends,
      ride, picked, offers: offersHere(now), isAt: ride && picked && whereIs(picked.ship.room, at, ride.entry.from),
      isPaid: picked !== null && isPaid(picked), has: picked?.fare ? hasWithThem(picked.fare) : 0,
    },
    drives: {
      ship: mine, duty, fare: fareNow(), setsFare, ...requestsShown(asked, mine, now), coming, isPaid: coming !== null && isPaid(coming.lift), hasPasses: coming !== null && hasPasses(coming.lift), hasPlan: coming !== null && hasPlanFor(coming.lift),
      others: offers.filter((lift) => !asked.some(({ offered }) => offered === lift)).map((lift) => ({ lift, ride: requestOf(lift) })),
    },
  };
}

// ── The buttons ──────────────────────────────────────────────────────────────

/** Ask for one to the place that they chose. */
function ask(now: number): string | null {
  const { wants: { from, to: stop }, region } = pageNow(now);
  return from && stop ? askForRide({ region, from, to: stop }, friends) : 'THERE IS NO FLIGHT TO THERE NOW.';
}

function pick(key: string, now: number): string | null {
  const lift = offersHere(now).find((one) => liftKey(one) === key);
  if (!lift) return 'THAT OFFER IS OVER.';
  if (!isFriend(lift.who) && sure !== key) {
    sure = key;
    return null;
  }
  sure = '';
  return pickLift(lift);
}

function offer(key: string, now: number): string | null {
  const [ride, at] = [requestsHere(dutyAround(), now).find((one) => rideKey(one) === key), here()];
  const [cab, { ship }] = [cabNow(at, now), at];
  if (!ride) return 'THAT REQUEST IS OVER.';
  const way = cab && wayFor(cab, ride, now);
  const mins = way && minsThere(way, cab, now);
  return ship && typeof mins === 'number' ? offerLift(ride, { fare: fareNow(), ship: { room: ship.room, name: ship.name }, mins }) : 'YOUR SHIP CAN’T GET THERE FROM HERE NOW.';
}

const isEnding = (what: string): boolean => [OFF_RIDE, OFF_LIFT, OVER_RIDE, OVER_LIFT].includes(what);

/** What a button does. Why that can't be, or null. */
function does(what: string, about: string, now: number): string | null | void {
  switch (what) {
    case 'to': to = about; return;
    case 'friends': friends = !friends; return;
    case 'ask': return ask(now);
    case 'back':
      // (Whoever they picked may have said in this moment that they come.)
      if (whoComes(now)) sure = OFF_RIDE;
      else takeBackRide();
      return;
    case 'pick': return pick(about, now);
    case OFF_RIDE: case OFF_LIFT: case OVER_RIDE: case OVER_LIFT: sure = what; return;
    case 'no': sure = ''; return;
    case 'yes': return about === sure ? isSure(now) : null;
    case 'duty': return dutyAround() ? goOffDuty() : goOnDuty(here().region);
    case 'fares': setsFare = !setsFare; return;
    case 'fare': return setFare(nextFare(fareNow(), about));
    case 'offer': return offer(about, now);
    case 'unoffer': return myOffers(now).filter((lift) => liftKey(lift) === about).forEach(takeBackLift);
  }
}
/** …once they have said yes to it. */
function isSure(now: number): string | null | void {
  const what = sure;
  if (!isEnding(what)) return pick(what, now);
  sure = '';
  if (what === OFF_RIDE) return takeBackRide();
  if (what === OVER_LIFT) return endTogether('driver');
  if (what === OVER_RIDE) {
    const lift = whoComes(now);
    if (lift) payAnyway(lift);
    return endTogether('rider');
  }
  const coming = comingFor(now);
  if (coming) takeBackLift(coming.lift);
}

/** The buttons that there are, and since when: whoever wanted to press one that was there until just now doesn't press
 *  the one that has come in its place. */
let buttons = { all: '', since: -Infinity };

export function html(): string {
  const next = ridesPageHtml(pageNow(Date.now()));
  const all = [...next.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  if (all.join(' ') !== buttons.all) buttons = { all: all.join(' '), since: performance.now() };
  // (What they were asked about is over by itself.)
  if (!all.includes(`yes:${sure}`)) sure = '';
  return next;
}

/** (These are always where they were, and do nothing that another press doesn't undo.) */
const isHarmless = (what: string): boolean => what === 'to' || what === 'friends' || what === 'fare';

export function press(pressed: string): void {
  const [what, ...about] = pressed.split(':');
  if (!isHarmless(what) && performance.now() - buttons.since < BANK_SETTLE_MS) return;
  const before = sure;
  refused = does(what, about.join(':'), Date.now()) || '';
  // Whoever goes by the keyboard is on the YES that has come in its place, or back on what they were asked about.
  goesOn = sure ? `yes:${sure}` : what === 'no' ? (isEnding(before) ? before : `pick:${before}`) : '';
}
let goesOn = '';

// ── On the phone ─────────────────────────────────────────────────────────────

let host: HTMLElement | null = null;
let show: () => void = () => {};

/** The part of the page that has it. `whereTo`: they have a station in mind already, by its welcome room. */
export function ridesPart(whereTo?: string): HTMLElement {
  [refused, sure, setsFare] = ['', '', false];
  if (whereTo) to = whereTo;
  wantBoard();
  // (Nor does the second click on what opened it press anything here.)
  buttons.since = performance.now();
  if (host) {
    show();
    return host;
  }
  host = document.createElement('div');
  host.className = 'rides';
  pressOnce(host);
  show = showLive(host, { html, press, then: () => goesOn });
  return host;
}

/** Bring it up to date: once a second, as long as somebody sees it (flightPlansApp.ts keepPlansAppUp). */
export function keepRidesUp(): void {
  wantBoard();
  show();
}

/** Do they ask for a ride now, or are they on duty, or come for somebody, or offered to? Then that is what they open
 *  PLANS for. */
export const usesRides = (now = Date.now()): boolean => dutyAround() !== '' || myRide(now) !== null || comingFor(now) !== null || myOffers(now).length > 0;

/** The ship that they were aboard last, as it was then: it waits for them there. Null while it flies, or if they weren't in
 *  one yet. */
let parked: ReturnType<typeof cabNow> = null;

/** In how many minutes it could be there for that ride. (Of another ship of theirs nobody can tell.) */
function minsNow({ ship }: Lift, ride: Ride, now: number): number | null | undefined {
  if (parked?.room !== ship.room) return undefined;
  const way = wayFor(parked, ride, now);
  return way && minsThere(way, parked, now);
}

/** The ships that they heard of as they came for them. */
const heardOf = new Set<string>();

/** For whoever is picked up: the ship is there, or they are. */
function tendArrival(at: RidesHere, now: number): string[] {
  const [ride, lift] = [myRide(now), whoComes(now)];
  if (!ride || !lift) return [];
  // (The fare waits until the board is heard of, too: whether the ride is on.)
  if (at.station?.welcomeRoomId === ride.to.at) {
    if (isOnWith(lift.entry.id) === null) return [];
    endTogether('rider');
    return [`🚕 You are at ${ride.to.name}, and your ride is over. ${lift.name} hears of that.`];
  }
  // (Since they took that offer: the ship may have been docked there before.)
  const isAt = whereIs(lift.ship.room, at, ride.entry.from);
  if (isAt === null) heardOf.delete(lift.entry.id);
  if (isAt === null || isAt === 'aboard' || heardOf.has(lift.entry.id)) return [];
  heardOf.add(lift.entry.id);
  return [hereWords(lift, isAt)];
}

/** Once a second (main.ts tellWhatIsNew): what is new for them, in words. */
export function ridesNews(now = Date.now()): string[] {
  // (Where they are matters only to who uses it.)
  const at = usesRides(now) || hasFares() ? here() : null;
  if (at?.ship) parked = cabNow(at, now);
  return [
    ...tendRides(now, (lift, ride) => minsNow(lift, ride, now)).map(rideWords),
    ...(at ? [...tendFares({ ...at, station: at.station && at.station.welcomeRoomId }, now), ...tendArrival(at, now), ...tendGates(at.ship && at.station, now)] : tendGates(null, now)),
    ...askedWords(tendDuty(at?.ship ? at.region : null, now)),
  ];
}

export function forgetRidesPageForTest(): void {
  [to, friends, refused, sure, setsFare, host] = ['', false, '', '', false, null];
  buttons = { all: '', since: -Infinity };
  [isRead, parked, goesOn] = [false, null, ''];
  heardOf.clear();
  show = () => {};
}
