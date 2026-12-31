/**
 * 🚕 Rides: a player asks to be flown from one station to another, others who fly a ship of their own offer to come for
 * them, and they pick one (Dorkmo's idea of 2026-12-31: "Uber style ride request system … This would let users drive
 * their own ship module as a taxi").
 *
 * All of that is on the market's board, as entries (market.ts Entry) that each of the two signs:
 *
 *  - The request, by whoever wants to go: from where to where, and later on whose offer they picked, and for what
 *    fare. A request is for the one trip, whatever is said of it later. For another trip there is another one.
 *  - The offer, by a driver: for which request of whom, for what trip, and what they ask for it. Once it is picked, the
 *    driver's game says on it that they come. Until then either of them can still go with somebody else.
 *
 * The request says where the two stations are (their orbits), so that any game can work out what the flights take, also
 * one that never heard of them. Nothing that others can read opens a door: the passes that a driver needs are put into
 * the request once they come, sealed with a key that is in their offer (rideHandover.ts).
 *
 * All of it is only what somebody says. So whatever counts for both of them is there twice, signed by each: the trip,
 * and the fare.
 *
 * Pure: no DOM, no docs. Pinned by marketRides.test.ts. (ridesHere.ts signs these for the player.)
 */

import { aboutOf, hasJust, headOf, isName, isOpen, playerName, type Board, type Head, type Signed } from './market';
import { ORES, type OreKind } from './ore';
import { baseOrbit, isUsableOrbit, orbitForSlot, stationOrbit } from './orbits';
import { PACK_LIMIT } from './orePack';
import { peerName } from './peerName';
import { planRecordHop, type HopPlan } from './stationDirectory';
import { MAX_ORBIT_SLOTS, PLANETS, planetById, stationInTransit, type StationOrbit, type StationRecord } from './stations';

/** One end of a trip: a station, by its welcome room (its id is another one in every game), and where it flies. */
export interface Stop {
  at: string;
  name: string;
  slot: number;
  /** The orbit that it flies by now, where that isn't its slot's. */
  orbit?: StationOrbit;
}

/** From where to where, around one planet: no ship flies to another one. */
export interface Trip {
  region: string;
  from: Stop;
  to: Stop;
}

/** What is paid for it: so much of one kind of ore, as much as fits into a pack. */
export interface Fare {
  kind: OreKind;
  units: number;
}

/** Whose offer they picked, which one, and for what: null for a free ride. */
export interface Picked {
  who: string;
  lift: string;
  fare: Fare | null;
  /** What that driver needs to dock at both ends, sealed for them, once they come. */
  handed?: string;
}

export interface RideTerms extends Trip {
  /** Only friends of theirs are to offer. */
  friends: boolean;
  picked: Picked | null;
}

/** A request, by somebody. */
export interface Ride extends RideTerms {
  who: string;
  name: string;
  entry: Head;
}

export interface LiftTerms {
  /** For whom, for which request of theirs, and between which stations. */
  rider: string;
  ride: string;
  from: string;
  to: string;
  fare: Fare | null;
  /** With what ship: its room, and what it is called. */
  ship: { room: string; name: string };
  /** In how many minutes they could be there, from when they said so on. */
  mins: number;
  /** What the rider seals is for this key of the driver's (sealTo.ts). */
  key: string;
  /** They were picked, and come: by which revision of the request that was. 0 for not yet. */
  comes: number;
}

/** An offer, by a driver. */
export interface Lift extends LiftTerms {
  who: string;
  name: string;
  entry: Head;
}

export const MOST_FARE = PACK_LIMIT;
const MOST_MINS = 24 * 60;
/** (As long as what fits beside the rest of a request: market.ts ENTRY_MAX.) */
const MOST_HANDED = 2_900;

// ── On the board ─────────────────────────────────────────────────────────────

const isKey = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const isEntryId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{12}$/.test(value);
const isRoom = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 200;
/** As long as a station's name may be here, or a ship's. */
const MAX_NAME = 64;
const isLine = (value: unknown): value is string => typeof value === 'string' && value.length <= 2 * MAX_NAME;
const isWhole = (value: unknown, least: number, most: number): value is number => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

const stationName = (name: string): string => peerName(name, MAX_NAME, 'a station');
const shipName = (name: string): string => peerName(name, MAX_NAME, 'a ship');

/** The end of a trip that is this station; or null for one that is on its way to another orbit, or will be. (Who knows
 *  where it is once a ship gets there.) */
export function stopAt(station: StationRecord, now: number): Stop | null {
  const { welcomeRoomId, name, planetId, orbitSlot, move } = station;
  if (move && now < move.arriveAt && stationInTransit(station, move.departAt)) return null;
  // (With what station keeping made of it, which another game may not have heard of; unless that is a bit out of bounds.)
  const flown = stationOrbit(station);
  const { radiusKm, phase0 } = isUsableOrbit(flown.planet, flown) ? flown : baseOrbit(station);
  const slots = orbitForSlot(planetId, orbitSlot);
  const isItsSlots = radiusKm === slots.radiusKm && phase0 === slots.phase0;
  return { at: welcomeRoomId, name: stationName(name), slot: orbitSlot, ...(!isItsSlots && { orbit: { radiusKm, phase0 } }) };
}

function asStop(value: unknown, region: string): Stop | null {
  const { orbit, ...stop } = Object(value) as Record<string, unknown>;
  if (!hasJust(stop, ['at', 'name', 'slot']) || !isRoom(stop.at) || !isLine(stop.name) || !isWhole(stop.slot, 0, MAX_ORBIT_SLOTS - 1)) return null;
  if (orbit !== undefined && !(hasJust(orbit, ['radiusKm', 'phase0']) && isOrbitOf(region, orbit))) return null;
  return { at: stop.at, name: stationName(stop.name), slot: stop.slot, ...(orbit !== undefined && { orbit: { ...(orbit as unknown as StationOrbit) } }) };
}
/** (No more than once round, either way: a station's records have it so.) */
const isOrbitOf = (region: string, orbit: object): boolean =>
  isUsableOrbit(planetById(region), orbit as StationOrbit) && Math.abs((orbit as StationOrbit).phase0) <= 2 * Math.PI;

/** undefined for what is no fare; null for a free ride. */
export function asFare(value: unknown): Fare | null | undefined {
  if (value === undefined) return null;
  if (!hasJust(value, ['kind', 'units']) || !ORES.some(({ kind }) => kind === value.kind) || !isWhole(value.units, 1, MOST_FARE)) return undefined;
  return { kind: value.kind as OreKind, units: value.units };
}
export const isSameFare = (one: Fare | null, other: Fare | null): boolean => one?.kind === other?.kind && one?.units === other?.units;

function asPicked(value: unknown): Picked | null | undefined {
  if (value === undefined) return null;
  const { fare: asked, handed, ...picked } = Object(value) as Record<string, unknown>;
  const fare = asFare(asked);
  if (!hasJust(picked, ['who', 'lift']) || !isKey(picked.who) || !isEntryId(picked.lift) || fare === undefined) return undefined;
  if (handed !== undefined && !(typeof handed === 'string' && handed.length <= MOST_HANDED && /^[A-Za-z0-9_-]+$/.test(handed))) return undefined;
  return { who: picked.who, lift: picked.lift, fare, ...(handed !== undefined && { handed }) };
}

/** What an entry has of a request… */
export const rideIn = ({ region, from, to, friends, picked }: RideTerms): Record<string, unknown> => ({
  ride: { region, from, to, ...(friends && { friends }), ...(picked && { picked: { who: picked.who, lift: picked.lift, ...(picked.fare && { fare: picked.fare }), ...(picked.handed && { handed: picked.handed }) } }) },
});
/** …of an offer… */
export const liftIn = ({ rider, ride, from, to, fare, ship, mins, key, comes }: LiftTerms): Record<string, unknown> => ({
  lift: { rider, ride, from, to, ...(fare && { fare }), ship: { room: ship.room, name: shipName(ship.name) }, mins, key, comes },
});
/** …and of one that is over: as either of them doesn't want to any more, or as they are there. */
export const OVER = { ride: { ride: {} }, lift: { lift: {} } } as const;
export const BACK = 'back';
export const DONE = 'done';

const HEAD = ['v', 'seller', 'id', 'rev', 'from', 'until', 'state', 'sig', 'name'];

/** What is said there of a request, or null for what is none. */
export function rideOf({ ride }: Readonly<Record<string, unknown>>): RideTerms | null {
  const { friends = false, picked: whose, ...trip } = Object(ride) as Record<string, unknown>;
  if (!hasJust(trip, ['region', 'from', 'to']) || !PLANETS.some(({ id }) => id === trip.region) || typeof friends !== 'boolean') return null;
  const region = trip.region as string;
  const [from, to, picked] = [asStop(trip.from, region), asStop(trip.to, region), asPicked(whose)];
  return from && to && from.at !== to.at && picked !== undefined ? { region, from, to, friends, picked } : null;
}

/** …and an offer. */
export function liftOf({ lift: said }: Readonly<Record<string, unknown>>): LiftTerms | null {
  const { fare: asked, ...lift } = Object(said) as Record<string, unknown>;
  const fare = asFare(asked);
  if (!hasJust(lift, ['rider', 'ride', 'from', 'to', 'ship', 'mins', 'key', 'comes']) || fare === undefined) return null;
  const { rider, ride, from, to, ship, mins, key, comes } = lift;
  if (!isKey(rider) || !isKey(key) || !isEntryId(ride) || !isRoom(from) || !isRoom(to) || !isWhole(mins, 0, MOST_MINS) || !isWhole(comes, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (!hasJust(ship, ['room', 'name']) || !isRoom(ship.room) || !isLine(ship.name)) return null;
  return { rider, ride, from, to, fare, ship: { room: ship.room, name: shipName(ship.name) }, mins, key, comes };
}

/** The request in an entry, or null for none that is open, or that this version of the game can read. (Nobody goes with
 *  themselves.) */
export function asRide(entry: Signed): Ride | null {
  const terms = isReadable(entry, 'ride') ? rideOf(entry) : null;
  return terms && terms.picked?.who !== entry.seller ? { ...terms, ...by(entry) } : null;
}
export function asLift(entry: Signed): Lift | null {
  const terms = isReadable(entry, 'lift') ? liftOf(entry) : null;
  return terms && terms.rider !== entry.seller ? { ...terms, ...by(entry) } : null;
}
const isReadable = (entry: Signed, kind: 'ride' | 'lift'): boolean => hasJust(entry, [...HEAD, kind]) && entry.v === 1 && isOpen(entry) && isName(entry.name);
const by = (entry: Signed): Pick<Ride, 'who' | 'name' | 'entry'> => ({ who: entry.seller, name: playerName(entry.name as string), entry: headOf(entry) });

// ── Who can go with whom ─────────────────────────────────────────────────────

/** Is that offer for this request, and for the trip that it is for? */
export const isFor = (lift: Pick<Lift, 'rider' | 'ride' | 'from' | 'to'>, ride: Ride): boolean =>
  lift.rider === ride.who && lift.ride === ride.entry.id && lift.from === ride.from.at && lift.to === ride.to.at;

/** …and is it the one that they picked, for the fare that it asks? */
export const isPicked = (lift: Lift, ride: Ride): boolean =>
  isFor(lift, ride) && ride.picked?.who === lift.who && ride.picked.lift === lift.entry.id && isSameFare(ride.picked.fare, lift.fare);

/** The last one that each of them signed. (A second computer of theirs may have signed another.) */
function lastOfEach<T extends { who: string; entry: Head }>(all: readonly T[]): T[] {
  const last = new Map<string, T>();
  for (const one of all) {
    const other = last.get(one.who)?.entry;
    if (!other || one.entry.from > other.from || (one.entry.from === other.from && one.entry.id > other.id)) last.set(one.who, one);
  }
  return [...last.values()];
}

/** All requests and offers there are… */
export const ridesIn = (entries: readonly Signed[]): Ride[] => entries.flatMap((entry) => (aboutOf(entry) === 'ride' ? asRide(entry) ?? [] : []));
export const liftsIn = (entries: readonly Signed[]): Lift[] => entries.flatMap((entry) => (aboutOf(entry) === 'lift' ? asLift(entry) ?? [] : []));

/** …of these, the requests that a player around this planet can make an offer for, the newest first: nobody was picked
 *  for them yet, and those who want a friend are friends of theirs. */
export const askedFor = (board: Pick<Board, 'rides'>, region: string, me: string, isFriend: (key: string) => boolean): Ride[] =>
  lastOfEach(ridesIn(board.rides))
    .filter((ride) => ride.region === region && ride.who !== me && !ride.picked && (!ride.friends || isFriend(ride.who)))
    .sort((one, other) => other.entry.from - one.entry.from || (one.who < other.who ? -1 : 1));

/** …and the offers for this one that are left, in the order in which they came: those of friends only, if they want
 *  it so. */
export const offersFor = (ride: Ride, board: Pick<Board, 'rides'>, isFriend: (key: string) => boolean): Lift[] =>
  lastOfEach(liftsIn(board.rides).filter((lift) => isFor(lift, ride) && (!ride.friends || isFriend(lift.who))))
    .sort((one, other) => one.entry.from - other.entry.from || (one.who < other.who ? -1 : 1));

/** The next flight from one of these stations to the other, or null for none: worked out from what the request says of
 *  them. */
export const flightFrom = (region: string, from: Stop, to: Stop, now: number): HopPlan | null => {
  const station = ({ at, name, slot, orbit }: Stop) => ({ id: `stop:${at}`, name, planetId: region, orbitSlot: slot, welcomeRoomId: at, ...(orbit && { orbit }) });
  return planRecordHop(station(from), station(to), now);
};
