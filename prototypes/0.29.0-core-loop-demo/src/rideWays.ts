/**
 * 🚕 Rides, on the map: which stations a player can be picked up at and flown to, and what the two flights of a driver
 * take: the one to whoever asks for a ride (marketRides.ts), and the one with them.
 *
 * A ship docks at a gate, and only with a pass to the module that has it. Whoever asks for the ride has both in mind:
 * so they can only ask for a trip between two stations with a gate that they have a pass to themselves.
 *
 * Pinned by rideWays.test.ts.
 */

import { refuelsTo } from './iceFuel';
import type { BoardDock } from './departuresBoard';
import { flightFrom, stopAt, type Stop, type Trip } from './marketRides';
import { stationHeard } from './planetSummary';
import { givenName } from './playerHome';
import { atlasComponent, isBerthDoor, readAtlas } from './stationAtlas';
import { passOf } from './rideHandover';
import { listStations as destinations, type HopPlan, type StationBerth } from './stationDirectory';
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

/** Its gates that ships can dock at, be it by permission, with a pass to them on this computer that a driver can be given
 *  (rideHandover.ts), too. */
export const gatesAt = ({ id }: Pick<StationRecord, 'id'>): StationBerth[] =>
  destinations().find((one) => one.id === id)?.berths?.filter(({ access, address }) => access !== 'closed' && access !== 'reserved' && passOf(address) !== null) ?? [];
export const hasGate = (station: Pick<StationRecord, 'id'>): boolean => gatesAt(station).length > 0;

/** Where they stand: the room that they are in, and the ships that are docked there (main.ts docksHere). */
export interface Standing {
  roomId: string;
  docks: ReadonlyMap<string, readonly Pick<BoardDock, 'gate'>[]>;
}
/** Where that ship is, seen from there: they are aboard, or it is docked at a gate of this module, or of another one of
 *  the station, as far as this game has heard since then (it may have been there before, on another day). Null for
 *  neither. */
export type Whereabouts = 'aboard' | { gate?: number; module?: string } | null;
export function whereIs(ship: string, { roomId, docks }: Standing, since: number): Whereabouts {
  if (ship === roomId) return 'aboard';
  const [dock] = docks.get(ship) ?? [];
  if (dock) return { gate: dock.gate };
  const atlas = readAtlas();
  for (const room of atlasComponent(atlas, roomId)) {
    const { name, doors = {}, gates, lastSeen = 0 } = atlas[room] ?? {};
    const door = room !== roomId && lastSeen >= since && Object.keys(doors).find((id) => doors[id].targetRoomId === ship && isBerthDoor(doors[id]));
    if (door) return { ...(gates?.[door] !== undefined && { gate: gates[door] }), ...(name && { module: name }) };
  }
  return null;
}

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

/** Their ship: around which planet and at which station it is, how much its tanks hold, and what is in them. */
export interface Cab {
  region: string;
  at: Stop;
  tank: number;
  fuel: number;
}

/** …from where that is, or null where there is no such flight. */
export function wayFor(cab: Pick<Cab, 'region' | 'at'>, { region, from, to }: Trip, now: number): Way | null {
  if (cab.region !== region) return null;
  const there = cab.at.at === from.at ? null : flightFrom(region, cab.at, from, now);
  if (!there && cab.at.at !== from.at) return null;
  const on = flightFrom(region, from, to, (there?.arriveAt ?? now) + BOARDING_MS);
  return on && { there, on };
}

/** Do they have the fuel for both? Before each of them REFUEL fills a tank up, but only so far (iceFuel.ts). */
export function hasFuel({ there, on }: Way, { tank, fuel }: Pick<Cab, 'tank' | 'fuel'>, now: number): boolean {
  const free = refuelsTo(tank, now);
  const left = Math.max(fuel, free) - (there?.fuelCost ?? 0);
  return left >= 0 && Math.max(left, free) >= on.fuelCost;
}

/** In how many minutes they can be there, docked: or null where they can't, or not before nobody waits for them any more. */
export function minsThere(way: Way, cab: Pick<Cab, 'tank' | 'fuel'>, now: number): number | null {
  const ms = way.there ? way.there.arriveAt - now + DOCKING_MS : 0;
  return hasFuel(way, cab, now) && ms <= LATEST_MS ? Math.ceil(ms / MINUTE) : null;
}
