/**
 * 🚕 Rides, on the map: which stations a player can be picked up at and flown to, and what the two flights of a driver
 * take: the one to whoever asks for a ride (marketRides.ts), and the one with them.
 *
 * A ship docks at a gate, and only with a pass to the module that has it. Whoever asks for the ride has both in mind:
 * so they can only ask for a trip between two stations with a gate that they have a pass to themselves.
 *
 * Pinned by rideWays.test.ts.
 */

import { flightFrom, stopAt, type Stop, type Trip } from './marketRides';
import { stationHeard } from './planetSummary';
import { givenName } from './playerHome';
import { atlasComponent, readAtlas } from './stationAtlas';
import { listStations as destinations, type HopPlan } from './stationDirectory';
import { listStations, planetById, type StationRecord } from './stations';

const MINUTE = 60_000;
/** So long they are at the gate until they leave together: the next flight is worked out from then on. */
const BOARDING_MS = 2 * MINUTE;
/** …and so long it takes until a ship that has arrived is docked, at most. */
const DOCKING_MS = MINUTE;
/** No driver says that they come later than that (marketRides.ts LiftTerms `mins`). */
const LATEST_MS = 24 * 60 * MINUTE;

/** This station as one end of a trip, called what players call it, or null while it moves. */
export const stopOf = (station: StationRecord, now: number): Stop | null =>
  stopAt({ ...station, name: givenName(station.welcomeRoomId, station.name) }, now);

/** Has it a gate that ships can dock at, be it by permission, with a pass to it on this computer? */
export const hasGate = ({ id }: Pick<StationRecord, 'id'>): boolean =>
  destinations().find((one) => one.id === id)?.berths?.some(({ access }) => access !== 'closed' && access !== 'reserved') ?? false;

/** Is it a station that somebody has told of? (For any other module that this computer has seen, a ship, say, the list
 *  makes one up, with an orbit where nothing is.) */
const isPlace = ({ derived, welcomeRoomId }: StationRecord, now: number): boolean => !derived || stationHeard(atlasComponent(readAtlas(), welcomeRoomId), undefined, now) !== null;

/** Where a player at this station can have themselves flown to, the lowest orbit first. */
export function stopsFrom(here: StationRecord, now: number): Stop[] {
  const [from, region] = [stopOf(here, now), planetById(here.planetId).id];
  if (!from) return [];
  return listStations()
    .filter((one) => planetById(one.planetId).id === region && hasGate(one) && isPlace(one, now))
    .flatMap((one) => stopOf(one, now) ?? [])
    // (Between two on one orbit there is none, nor from a station to itself.)
    .filter((to) => flightFrom(region, from, to, now) !== null)
    .sort((one, other) => one.slot - other.slot || (one.at < other.at ? -1 : 1));
}

/** The two flights of a driver. */
export interface Way {
  /** To where they are picked up: null for a ship that is there already. */
  there: HopPlan | null;
  /** With them. */
  on: HopPlan;
}

/** …from the station where their ship is, or null where there is no such flight. */
export function wayFor(ship: Stop, { region, from, to }: Trip, now: number): Way | null {
  const there = ship.at === from.at ? null : flightFrom(region, ship, from, now);
  if (!there && ship.at !== from.at) return null;
  const on = flightFrom(region, from, to, (there?.arriveAt ?? now) + BOARDING_MS);
  return on && { there, on };
}

/** Does it take no more fuel at a time than their tank holds? (It is filled up at a station.) */
export const isInTank = ({ there, on }: Way, tank: number): boolean => Math.max(there?.fuelCost ?? 0, on.fuelCost) <= tank;

/** In how many minutes they can be there, docked: or null where they can't, or not before nobody waits for them any more. */
export function minsThere(way: Way, tank: number, now: number): number | null {
  const ms = way.there ? way.there.arriveAt - now + DOCKING_MS : 0;
  return isInTank(way, tank) && ms <= LATEST_MS ? Math.ceil(ms / MINUTE) : null;
}
