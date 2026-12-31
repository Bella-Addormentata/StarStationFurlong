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
import { hasGate, minsThere, stopOf, stopsFrom, wayFor, whereIs, type Cab } from './rideWays';
import { directoryFromStationRecords, setStationDirectory } from './stationDirectory';
import { DEFAULT_PLANET_ID, listStations, registerStation, type StationBerthRecord, type StationRecord } from './stations';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const gate = (roomId: string, over: Partial<StationBerthRecord> = {}): StationBerthRecord => ({ roomId, doorId: 'north', gate: 1, ...over });
/** The rooms that this computer has a pass to. */
let passes: Set<string>;
/** …and those with one of an earlier kind, without a key. */
const old = new Set<string>();
const station = (name: string, orbitSlot: number, berths: StationBerthRecord[] = [gate(`${name}-hall`)], planetId = DEFAULT_PLANET_ID): StationRecord => {
  registerStation({ id: `st-${name}`, name, planetId, orbitSlot, welcomeRoomId: `${name}-hall`, berths });
  passes.add(`${name}-hall`);
  return listStations().find(({ id }) => id === `st-${name}`)!;
};
const names = (from: StationRecord): string[] => stopsFrom(from, NOW).map(({ name }) => name);

beforeEach(() => {
  kept.clear();
  passes = new Set();
  old.clear();
  setStationDirectory(directoryFromStationRecords(() => listStations(), (roomId) => (passes.has(roomId) ? btoa(JSON.stringify({ roomId, ...(old.has(roomId) ? {} : { roomKeyB64: 'K'.repeat(43) }) })) : undefined), () => null));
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
    // (A pass of an earlier kind can't be handed over.)
    station('Old', 7);
    old.add('Old-hall');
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
  const cab = (at: Stop, over: Partial<Cab> = {}): Cab => ({ region: DEFAULT_PLANET_ID, at, tank: 200, fuel: 200, ...over });

  it('is a flight to them, and then one with them, once they are aboard', () => {
    const way = wayFor(cab(docks), trip, NOW)!;
    expect(way.there!.departAt).toBeGreaterThanOrEqual(NOW);
    expect(way.on.departAt).toBeGreaterThanOrEqual(way.there!.arriveAt + 2 * MINUTE);
    expect(minsThere(way, cab(docks), NOW)).toBe(Math.ceil((way.there!.arriveAt + MINUTE - NOW) / MINUTE));
  });

  it('is only that one, from where they are', () => {
    const way = wayFor(cab({ ...hub }), trip, NOW)!;
    expect([way.there, minsThere(way, cab(hub), NOW)]).toEqual([null, 0]);
    expect(way.on.departAt).toBeGreaterThanOrEqual(NOW + 2 * MINUTE);
  });

  it('is nothing that somebody would wait a day for', () => {
    const at = (ms: number) => ({ there: { departAt: NOW, arriveAt: NOW + ms, fuelCost: 1 }, on: { departAt: NOW, arriveAt: NOW, fuelCost: 1 } });
    expect([minsThere(at(1439 * MINUTE), cab(hub), NOW), minsThere(at(1439 * MINUTE + 1), cab(hub), NOW)]).toEqual([1440, null]);
  });

  it('is nothing for a ship without the fuel for one of the flights', () => {
    const takes = (there: number | null, on: number) => ({ there: there === null ? null : { departAt: NOW, arriveAt: NOW, fuelCost: there }, on: { departAt: NOW, arriveAt: NOW, fuelCost: on } });
    const can = (tank: number, fuel: number, ...ways: ReturnType<typeof takes>[]): boolean[] => ways.map((way) => minsThere(way, { tank, fuel }, NOW) !== null);
    // REFUEL fills it up before each of them…
    expect(can(100, 0, takes(100, 100), takes(101, 1), takes(1, 101), takes(null, 100), takes(null, 101))).toEqual([true, false, false, true, false]);
    expect(can(60, 0, takes(60, 60), takes(61, 1), takes(1, 61))).toEqual([true, false, false]);
    // …but only to 100: more than that is what they have aboard.
    expect(can(300, 0, takes(100, 100), takes(101, 1), takes(1, 101))).toEqual([true, false, false]);
    expect(can(300, 250, takes(150, 100), takes(150, 101), takes(130, 120), takes(130, 121), takes(251, 1), takes(null, 250))).toEqual([true, false, true, false, false, true]);
  });

  it('is not known where one of the flights is none', () => {
    // (On one orbit with another station.)
    const beside = { ...hub, at: 'beside' };
    expect([wayFor(cab(beside), trip, NOW), wayFor(cab(docks), { ...trip, to: beside }, NOW)]).toEqual([null, null]);
    // (Nor from another planet.)
    expect([wayFor(cab(docks, { region: 'planet-aris' }), trip, NOW), wayFor(cab(hub, { region: 'planet-aris' }), trip, NOW)]).toEqual([null, null]);
  });
});

describe('the ship that comes', () => {
  const SEEN = 1_700_000_000_000;
  const at = (roomId: string, docks: Record<string, { gate?: number }[]> = {}) => ({ roomId, docks: new Map(Object.entries(docks)) });
  /** A hall with an annex, as this game knows them, and with these doors in the annex. */
  const atlas = (doors: Record<string, object>, over: object = {}): void => {
    const door = (targetRoomId: string, more: object = {}) => ({ targetSeed: '', targetRoomId, ...more });
    const entry = (roomId: string, own: object, more: object = {}) => ({ roomId, name: `The ${roomId}`, doors: own, lastSeen: SEEN, ...more });
    kept.set('ssf-station-atlas', JSON.stringify({ hall: entry('hall', { east: door('annex') }), annex: entry('annex', { west: door('hall'), ...doors }, over), ship: entry('ship', {}), far: entry('far', { north: door('ship', { transient: true }) }) }));
  };
  const berth = { targetSeed: '', targetRoomId: 'ship', transient: true };

  it('is where they are aboard, or docked at the module that they are in', () => {
    kept.clear();
    expect(whereIs('ship', at('ship', { ship: [{ gate: 1 }] }), SEEN)).toBe('aboard');
    expect(whereIs('ship', at('hall', { ship: [{ gate: 3 }, { gate: 4 }] }), SEEN)).toEqual({ gate: 3 });
    expect(whereIs('ship', at('hall', { ship: [{}] }), SEEN)).toEqual({});
    expect(whereIs('ship', at('hall', { other: [{ gate: 3 }], ship: [] }), SEEN)).toBeNull();
  });

  it('is at another module of the station, as far as this game has heard', () => {
    atlas({ north: berth }, { gates: { north: 4 } });
    expect(whereIs('ship', at('hall'), SEEN)).toEqual({ gate: 4, module: 'The annex' });
    expect(whereIs('other', at('hall'), SEEN)).toBeNull();
    // (What the module itself says of its docks counts there.)
    expect(whereIs('ship', at('annex'), SEEN)).toBeNull();
    atlas({ north: berth }, { name: '' });
    expect(whereIs('ship', at('hall'), SEEN)).toEqual({});
    // (That was before they asked for it: it may have flown since.)
    expect(whereIs('ship', at('hall'), SEEN + 1)).toBeNull();
    // A module that belongs to the station is no ship at a gate.
    atlas({ north: { ...berth, transient: undefined } });
    expect(whereIs('ship', at('hall'), SEEN)).toBeNull();
    // Nor is one that is docked at another station.
    atlas({});
    expect(whereIs('ship', at('hall'), SEEN)).toBeNull();
  });
});
