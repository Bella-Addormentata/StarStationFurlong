// rideWays.ts: the stations that a ride can be asked for between, and what it takes a driver.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const kept = vi.hoisted(() => {
  const all = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => { all.set(k, v); }, removeItem: (k: string) => { all.delete(k); },
  };
  return all;
});

import type { Stop } from './marketRides';
import { orbitForSlot } from './orbits';
import { hasGate, minsThere, stopOf, stopsFrom, wayFor } from './rideWays';
import { directoryFromStationRecords, setStationDirectory } from './stationDirectory';
import { DEFAULT_PLANET_ID, listStations, registerStation, type StationBerthRecord, type StationRecord } from './stations';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const gate = (roomId: string, over: Partial<StationBerthRecord> = {}): StationBerthRecord => ({ roomId, doorId: 'north', gate: 1, ...over });
/** The rooms that this computer has a pass to. */
let passes: Set<string>;
const station = (name: string, orbitSlot: number, berths: StationBerthRecord[] = [gate(`${name}-hall`)], planetId = DEFAULT_PLANET_ID): StationRecord => {
  registerStation({ id: `st-${name}`, name, planetId, orbitSlot, welcomeRoomId: `${name}-hall`, berths });
  passes.add(`${name}-hall`);
  return listStations().find(({ id }) => id === `st-${name}`)!;
};
const names = (from: StationRecord): string[] => stopsFrom(from, NOW).map(({ name }) => name);

beforeEach(() => {
  kept.clear();
  passes = new Set();
  setStationDirectory(directoryFromStationRecords(() => listStations(), (roomId) => (passes.has(roomId) ? btoa(JSON.stringify({ roomId })) : undefined), () => null));
});

describe('where one can go', () => {
  it('is to the other stations around the planet, by their orbits', () => {
    const hub = station('Hub', 5);
    station('Mill', 9);
    station('Docks', 2);
    station('Far', 3, undefined, 'planet-aris');
    expect(names(hub)).toEqual(['Docks', 'Mill']);
    expect(stopsFrom(hub, NOW)[0]).toEqual({ at: 'Docks-hall', name: 'Docks', slot: 2 });
  });

  it('is where they have a pass to a gate that ships can dock at', () => {
    const hub = station('Hub', 1);
    station('None', 2, []);
    station('Closed', 3, [gate('Closed-hall', { access: 'closed' }), gate('Closed-hall', { doorId: 'east', access: 'reserved', reservedFor: 'other-ship' })]);
    station('Asks', 4, [gate('Asks-hall', { access: 'closed' }), gate('Asks-hall', { doorId: 'east', access: 'pass' })]);
    station('Strange', 5, [gate('strangers-dock')]);
    station('Busy', 6, [gate('Busy-hall', { occupied: true })]);
    expect(names(hub)).toEqual(['Asks', 'Busy']);
    expect(hasGate(hub)).toBe(true);
    passes.add('strangers-dock');
    expect(names(hub)).toEqual(['Asks', 'Strange', 'Busy']);
    expect(hasGate({ id: 'nowhere' })).toBe(false);
  });

  it('is where a flight goes, and there is none from a station that moves, or to one', () => {
    const [hub, mill] = [station('Hub', 1), station('Mill', 2)];
    station('Docks', 3);
    const move = { departAt: NOW - MINUTE, arriveAt: NOW + MINUTE, fromPlanetId: DEFAULT_PLANET_ID, toPlanetId: DEFAULT_PLANET_ID, fromSlot: 1, toSlot: 7 } as StationRecord['move'];
    expect(names({ ...hub, move })).toEqual([]);
    const { radiusKm, phase0 } = orbitForSlot(DEFAULT_PLANET_ID, 2);
    expect(names({ ...hub, orbit: { radiusKm, phase0: phase0 + 1 } })).toEqual(['Docks']);
    expect(names(mill)).toEqual(['Hub', 'Docks']);
  });

  it('is no ship or module that this computer has only seen, but one that somebody has told of', () => {
    const hub = station('Hub', 1);
    const seen = (roomId: string) => ({ roomId, name: roomId.toUpperCase(), seed: 'x', gates: { north: 1 }, lastSeen: NOW, doors: {} });
    kept.set('ssf-station-atlas', JSON.stringify({ sloop: seen('sloop'), home: seen('home') }));
    passes = new Set([...passes, 'sloop', 'home']);
    expect(listStations().filter(({ derived }) => derived).map(({ name }) => name).sort()).toEqual(['HOME', 'SLOOP']);
    expect(names(hub)).toEqual([]);
    kept.set('ssf-planet-summary', JSON.stringify({ stations: { home: { welcomeRoomId: 'home', name: 'Kim’s home', planetId: DEFAULT_PLANET_ID, orbitSlot: 6, updatedAt: NOW } }, ships: {} }));
    expect(names(hub)).toEqual(['HOME']);
  });

  it('has no name that is only the id of a room', () => {
    expect(stopOf({ ...station('Hub', 1), name: 'Hub-hall' }, NOW)?.name).toBe('a station');
    expect(stopOf(station('Mill', 2), NOW)?.name).toBe('Mill');
  });
});

describe('what it takes a driver', () => {
  const [hub, mill, docks]: Stop[] = [['hub', 0], ['mill', 1], ['docks', 4]].map(([name, slot]) => ({ at: `${name}`, name: `${name}`, slot: slot as number }));
  const trip = { region: DEFAULT_PLANET_ID, from: hub, to: mill };

  it('is a flight to them, and then one with them, once they are aboard', () => {
    const way = wayFor(docks, trip, NOW)!;
    expect(way.there!.departAt).toBeGreaterThanOrEqual(NOW);
    expect(way.on.departAt).toBeGreaterThanOrEqual(way.there!.arriveAt + 2 * MINUTE);
    expect(minsThere(way, 200, NOW)).toBe(Math.ceil((way.there!.arriveAt + MINUTE - NOW) / MINUTE));
  });

  it('is only that one, from where they are', () => {
    const way = wayFor({ ...hub }, trip, NOW)!;
    expect([way.there, minsThere(way, 100, NOW)]).toEqual([null, 0]);
    expect(way.on.departAt).toBeGreaterThanOrEqual(NOW + 2 * MINUTE);
  });

  it('is nothing that somebody would wait a day for', () => {
    const at = (ms: number) => ({ there: { departAt: NOW, arriveAt: NOW + ms, fuelCost: 1 }, on: { departAt: NOW, arriveAt: NOW, fuelCost: 1 } });
    expect([minsThere(at(1439 * MINUTE), 1, NOW), minsThere(at(1439 * MINUTE + 1), 1, NOW)]).toEqual([1440, null]);
  });

  it('is nothing for a ship whose tank is too small for one of the flights', () => {
    const takes = (there: number, on: number) => ({ there: { departAt: NOW, arriveAt: NOW, fuelCost: there }, on: { departAt: NOW, arriveAt: NOW, fuelCost: on } });
    expect([takes(100, 100), takes(101, 1), takes(1, 101), { ...takes(0, 101), there: null }].map((way) => minsThere(way, 100, NOW))).toEqual([1, null, null, null]);
  });

  it('is not known where one of the flights is none', () => {
    // (On one orbit with another station.)
    const beside = { ...hub, at: 'beside' };
    expect([wayFor(beside, trip, NOW), wayFor(docks, { ...trip, to: beside }, NOW)]).toEqual([null, null]);
  });
});
