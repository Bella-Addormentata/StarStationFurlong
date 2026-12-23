// devices.ts tests: the holotable's "you are here" (holotableStation) for a
// ship. A flight under way is at no station, even should engine, tank or
// helm come off mid-trip: main.ts's room-station resolver keeps following
// the flight then (followsFlightRecord), so the room's own station would
// name where the flight left or is bound. 🪨 And where the rocks of the
// Silent Ring have the ship (shipFlightHere) once it docks by hand, and the
// robots that dig there (digStayHere).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindDoorsDoc, buildDoorPairing, readPhysicalDoors, writeDoorPairing, writeDoorTombstone } from './doorsDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem } from './furniture';
import { keepRestPlace, shipPlaceId } from './shipArrival';
import { bindShipDoc, readFlightRecord, writeFlightRecord } from './shipDoc';
import { flightCapable, followsFlightRecord, setStationDirectory, setStationRoomCheck } from './stationDirectory';
import { DEFAULT_PLANET_ID, dockedStationFor, registerStation, setRoomStationResolver, setStationRoomSource, siteAt } from './stations';

// devices.ts hangs debug handles on window as it loads.
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
let holotableStation: typeof import('./devices').holotableStation;
let isShipReady: typeof import('./devices').isShipReady;
let digStayHere: typeof import('./devices').digStayHere;
let shipFlightHere: typeof import('./devices').shipFlightHere;
beforeAll(async () => {
  ({ holotableStation, isShipReady, digStayHere, shipFlightHere } = await import('./devices'));
});

let store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const T0 = Date.now();
const fitting = (kind: string): FurnitureItem =>
  ({ id: kind, kind: kind as FurnitureItem['kind'], pos: { x: 0, z: 0 }, rot: 0, movable: true });
let saved: FurnitureItem[] = [];

beforeEach(() => {
  store = new Map();
  saved = FURNITURE.splice(0, FURNITURE.length, fitting('engine-block'), fitting('fuel-tank'), fitting('helm-console'));
  bindShipDoc(new Y.Doc());
  registerStation({ id: 'alpha', name: 'ALPHA', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'room-alpha' });
  registerStation({ id: 'beta', name: 'BETA', planetId: DEFAULT_PLANET_ID, orbitSlot: 2, welcomeRoomId: 'room-beta' });
  setStationRoomSource(() => 'room-ship');
  // As main.ts places the room: by its flight record, while it follows it.
  setRoomStationResolver(() => {
    const flight = readFlightRecord();
    return followsFlightRecord(flight.status, flightCapable(isShipReady())) ? flight.locationId : null;
  });
});
afterEach(() => {
  FURNITURE.splice(0, FURNITURE.length, ...saved);
  setRoomStationResolver(null);
  setStationRoomSource(() => '');
  setStationRoomCheck(null);
});

const lose = (kind: string) => FURNITURE.splice(FURNITURE.findIndex((i) => i.kind === kind), 1);

describe('the holotable\'s "you are here" for a ship', () => {
  it('is no station while a flight is under way, even after a fitting comes off', () => {
    expect(writeFlightRecord({ status: 'in-flight', locationId: 'alpha', destinationId: 'beta', departedAt: T0, etaAt: T0 + 60_000 })).toBe(true);
    expect(holotableStation()).toBeNull();
    for (const kind of ['engine-block', 'fuel-tank', 'helm-console']) {
      lose(kind);
      expect(isShipReady()).toBe(false);
      expect(holotableStation()).toBeNull();
    }
  });

  it('is where it is docked, and a module that never flew is its own station', () => {
    expect(writeFlightRecord({ status: 'docked', locationId: 'beta' })).toBe(true);
    expect(holotableStation()?.id).toBe('beta');
    // Without the fittings the docked record is only a default: the room is
    // where the atlas puts it (here, nowhere it knows).
    lose('helm-console');
    expect(holotableStation()).toBeNull();
  });

  it("is a station's own room's own station, whatever its record says", () => {
    registerStation({ id: 'home', name: 'HOME', planetId: DEFAULT_PLANET_ID, orbitSlot: 3, welcomeRoomId: 'room-ship' });
    setStationRoomCheck(() => 'welcome-room');
    expect(writeFlightRecord({ status: 'in-flight', locationId: 'alpha', destinationId: 'beta', departedAt: T0, etaAt: T0 + 60_000 })).toBe(true);
    expect(holotableStation()?.id).toBe('home');
  });

  it('is no station while flown by hand, a ship or a one-module station flying by itself', () => {
    expect(writeFlightRecord({ status: 'docked', locationId: 'beta' })).toBe(true);
    expect(writeFlightRecord({ status: 'free-flight', locationId: 'beta' })).toBe(true);
    expect(holotableStation()).toBeNull();
    registerStation({ id: 'home', name: 'HOME', planetId: DEFAULT_PLANET_ID, orbitSlot: 3, welcomeRoomId: 'room-ship' });
    setStationRoomCheck(() => 'welcome-room');
    lose('engine-block');
    expect(holotableStation()).toBeNull();
  });
});

describe('a ship among the rocks', () => {
  const [RING, MOON] = (['ring', 'moon'] as const).map((site) => siteAt(site, DEFAULT_PLANET_ID));
  const BETA_ROOM = 'ssf://room#room=room-beta';
  const docked = () => dockedStationFor('room-ship', readPhysicalDoors().values());
  beforeEach(() => {
    const doc = new Y.Doc();
    bindShipDoc(doc);
    bindDoorsDoc(doc);
    bindDoorLayoutDoc(doc); // unseeded: the four default doors
    // As main.ts places the room: its docks first, then its flight record.
    setRoomStationResolver(() => docked() ?? shipPlaceId(readFlightRecord()));
    setStationDirectory({
      stations: () => ['alpha', 'beta'].map((id) => ({ id, name: id, planetId: DEFAULT_PLANET_ID, fuelCost: 0, travelMs: 60_000 })),
      here: docked,
    });
  });
  afterEach(() => setStationDirectory(null));

  it('has left them once it docks at a station by hand, though that writes no flight', () => {
    expect(writeFlightRecord({ status: 'docked', locationId: RING })).toBe(true);
    expect(shipFlightHere()).toEqual({ status: 'docked', locationId: RING });
    writeDoorPairing('north', BETA_ROOM, buildDoorPairing(BETA_ROOM, { segments: dockChain(), transient: true, dockedAt: T0 }));
    expect(readFlightRecord().locationId).toBe(RING);
    expect(shipFlightHere()).toEqual({ status: 'docked', locationId: 'beta' });
    // Nor is it back among them when that dock lets go.
    expect(keepRestPlace('room-ship', T0)).toBe(true);
    writeDoorTombstone('north', BETA_ROOM, { undockedAt: T0 + 1000 });
    expect(shipFlightHere()).toEqual({ status: 'docked', locationId: 'beta' });
  });

  it('is there for its robots as far as this game can tell', () => {
    expect(digStayHere()).toBeNull();
    const out = { status: 'in-flight' as const, locationId: 'beta', destinationId: RING, departedAt: T0, etaAt: T0 + 90_000 };
    expect(writeFlightRecord(out)).toBe(true);
    expect(digStayHere()).toEqual({ site: 'ring', from: T0 + 90_000 });
    expect(writeFlightRecord({ ...out, status: 'redocking', locationId: RING })).toBe(true);
    expect(writeFlightRecord({ status: 'docked', locationId: RING })).toBe(true);
    expect(digStayHere()).toEqual({ site: 'ring' });
    // Docked by hand at a station that only the other players' games list.
    const ELSEWHERE = 'ssf://room#room=room-gamma';
    writeDoorPairing('north', ELSEWHERE, buildDoorPairing(ELSEWHERE, { segments: dockChain(), transient: true, dockedAt: T0 }));
    expect(digStayHere()).toEqual({ site: 'ring', unsure: true });
    writeDoorTombstone('north', ELSEWHERE, { undockedAt: T0 + 1000 });
    expect(digStayHere()).toEqual({ site: 'ring' });
    writeDoorPairing('north', BETA_ROOM, buildDoorPairing(BETA_ROOM, { segments: dockChain(), transient: true, dockedAt: T0 + 2000 }));
    expect(digStayHere()).toBeNull();
  });

  it('is on its way there and back as its flight says', () => {
    const out = { status: 'in-flight' as const, locationId: 'beta', destinationId: RING, departedAt: T0, etaAt: T0 + 90_000 };
    expect(writeFlightRecord(out)).toBe(true);
    expect(shipFlightHere()).toMatchObject(out);
    expect(writeFlightRecord({ ...out, status: 'redocking', locationId: RING })).toBe(true);
    expect(shipFlightHere()).toMatchObject({ status: 'redocking', locationId: RING });
  });

  it.each([['the Silent Ring', RING, 'ring'], ['the moon', MOON, 'moon']])('is there for its robots from when it lands to when it leaves: %s', (_, there, site) => {
    const times = { departedAt: T0, etaAt: T0 + 60_000 };
    expect(writeFlightRecord({ status: 'in-flight', locationId: 'beta', destinationId: there, ...times })).toBe(true);
    expect(digStayHere()).toEqual({ site, from: T0 + 60_000 });
    expect(writeFlightRecord({ status: 'redocking', locationId: there, ...times })).toBe(true);
    expect(digStayHere()).toEqual({ site, from: T0 + 60_000 });
    expect(writeFlightRecord({ status: 'docked', locationId: there })).toBe(true);
    expect(digStayHere()).toEqual({ site });
    expect(writeFlightRecord({ status: 'in-flight', locationId: there, destinationId: 'beta', ...times })).toBe(true);
    expect(digStayHere()).toEqual({ site, until: T0 });
  });
});
