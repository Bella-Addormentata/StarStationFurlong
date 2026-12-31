/**
 * 🧭 The travel plan's facts (travelHere.ts), read out of the module's own copy and of what this
 * game knows: where it is, the ferries between the two stations, the gates, the route in PLANS.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kept = vi.hoisted(() => {
  const all = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => all.get(k) ?? null,
    setItem: (k: string, v: string) => { all.set(k, v); },
    removeItem: (k: string) => { all.delete(k); },
  };
  return all;
});

import * as Y from 'yjs';
import { dockChain } from './adapter';
import { tryCloneRules } from './cloneCost';
import { applyDeparturesPublish } from './departuresDoc';
import type { DoorPolicyRecord } from './doorPolicy';
import { buildDoorPairing, buildDoorTombstone } from './doorsDoc';
import { noteFerryBerth } from './ferryBerths';
import { listPlans, resetPlansForTest } from './flightPlan';
import { startCheckpoint } from './pilotRoute';
import { bindPlanetSummaryDoc, portableStationId, resolveStationAlias, unbindPlanetSummaryForTest, type StationSummary } from './planetSummary';
import type { RouteStop, ShipRoute } from './shipRoute';
import { directoryFromStationRecords, setStationDirectory } from './stationDirectory';
import { DEFAULT_PLANET_ID, MAX_ORBIT_SLOTS, listStations, registerStation, type StationMove, type StationRecord } from './stations';
import { planRoute, rideThere, travelFacts, type TravelHere, type TravelTarget } from './travelHere';

const NOW = Date.now();
const MIN = 60_000;
const ARIS = 'planet-aris';

/** The player is in PORT, the welcome room of HOME PORT. LAB is a module of FAR RING, which this
 *  game never heard of, and joined there to HUB, its welcome room. */
const PORT = 'room-port';
const LAB = 'room-lab';
const HUB = 'room-hub';
const far: StationSummary = { welcomeRoomId: HUB, name: 'FAR RING', planetId: DEFAULT_PLANET_ID, orbitSlot: 5, updatedAt: NOW - MIN };

let port: Y.Doc;
let lab: Y.Doc;
let copies: Map<string, Y.Doc>;
const seedOf = (roomId: string): string => btoa(JSON.stringify({ roomId }));
/** …and with what another player's game needs to go there by it. */
const passTo = (roomId: string): string => btoa(JSON.stringify({ v: 2, roomId, roomKeyB64: 'k'.repeat(43), memberHints: [{ irohNodeId: 'ab'.repeat(32), irohRelayUrls: ['https://relay.example./'], irohDirectAddrs: [], wtUrl: '' }] }));

const setDoor = (doc: Y.Doc, id: string, policy: Partial<DoorPolicyRecord> = {}): void => {
  doc.getMap('doorLayout').set(id, { id, wall: id === 'east' ? 'x+' : 'x-', lateral: 0, placed: true });
  doc.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', adapter: true, ...policy });
};
/** The modules of its station, as a room there has them on its map. */
const setAtlas = (doc: Y.Doc, joined: Record<string, string[]>): void => {
  for (const [roomId, to] of Object.entries(joined)) {
    doc.getMap('atlas').set(roomId, {
      roomId, name: roomId.toUpperCase(), updatedAt: NOW - MIN,
      doors: Object.fromEntries(to.map((id) => [`d-${id}`, { targetRoomId: id, farDoor: `d-${roomId}` }])),
    });
  }
};

const stop = (i: number, roomId: string, over: Partial<RouteStop['berth']> = {}): RouteStop =>
  ({ stationId: `st-${i}`, name: `Stop ${i}`, planetId: DEFAULT_PLANET_ID, orbitSlot: i, berth: { roomId, farDoor: 'east', gate: 1, anyGate: false, ...over }, waitSecs: 60 });
/** THE SHUTTLE, which goes between PORT and HUB, as it writes itself into a room. */
function ferryTo(doc: Y.Doc, over: { stops?: RouteStop[]; guests?: false; ship?: string; at?: number } = {}): void {
  const route: ShipRoute = { stops: over.stops ?? [stop(0, PORT), stop(1, HUB)], shape: 'backAndForth', shipPort: 'west', robotDockId: 'd', startedAt: NOW - 1000, startStop: 0 };
  const at = over.at ?? NOW - 1000;
  applyDeparturesPublish(doc, {
    shipRoomId: over.ship ?? 'room-shuttle', name: 'THE SHUTTLE', capacity: 1000, route, at,
    checkpoints: [startCheckpoint(route, { at: NOW - 1000, pilot: 'robot', fuel: 1000 })!],
    ...(over.guests === false ? { guests: false } : {}),
  }, NOW);
}

/** Its last dock, as a gate that let go of it remembers that. */
const dockOf = (ship: string) => buildDoorTombstone(seedOf(ship), { farDoor: 'west', undockedAt: NOW - MIN });
const letGo = (doc: Y.Doc, ship = 'room-shuttle'): void => { doc.getMap('doors').set('east', dockOf(ship)); };

const target = (over: Partial<TravelTarget> = {}): TravelTarget => ({ roomId: LAB, name: "Kim's Lab", reach: 'answered', ...over });
const here = (over: Partial<TravelHere> = {}): TravelHere => ({
  roomId: PORT,
  station: listStations().find(({ welcomeRoomId }) => welcomeRoomId === PORT)!,
  copyOf: (roomId) => copies.get(roomId),
  docks: new Map(),
  stays: '',
  playerName: 'Robin',
  ...over,
});
const facts = (over: Partial<TravelTarget> = {}, me: Partial<TravelHere> = {}) => travelFacts(target(over), here(me), NOW);

beforeEach(() => {
  kept.clear();
  resetPlansForTest();
  unbindPlanetSummaryForTest();
  registerStation({ id: 'port', name: 'HOME PORT', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: PORT });
  setStationDirectory(directoryFromStationRecords(() => listStations(), () => undefined, () => null, () => null, resolveStationAlias, portableStationId));
  [port, lab] = [new Y.Doc(), new Y.Doc()];
  bindPlanetSummaryDoc(port, { currentStation: () => listStations().find(({ welcomeRoomId }) => welcomeRoomId === PORT) ?? null, localTrim: () => null, ship: () => null });
  setAtlas(lab, { [LAB]: [HUB], [HUB]: [LAB] });
  lab.getMap('stationSummaries').set(HUB, far);
  setDoor(lab, 'west', { gate: 2 });
  copies = new Map([[PORT, port], [LAB, lab]]);
  tryCloneRules(true);
});
afterEach(() => {
  tryCloneRules(false);
  setStationDirectory(null);
  unbindPlanetSummaryForTest();
});

describe('where it is', () => {
  it('comes from the module itself, and is not known before', () => {
    expect(facts()).toMatchObject({ station: { name: 'FAR RING' }, near: null, reach: 'answered', isKnown: true });
    copies.delete(LAB);
    expect(facts({ reach: 'asking' })).toMatchObject({ station: null, ship: { kind: 'unknown' }, vat: 'asking', rides: [], isKnown: false });
  });

  it('has no name where that is only the id of a room', () => {
    lab.getMap('stationSummaries').set(HUB, { ...far, name: HUB });
    expect(facts().station).toMatchObject({ name: '', planet: expect.any(String) });
  });

  it('is here, joined or docked where one can walk there', () => {
    expect(facts({ roomId: PORT }).near).toBe('here');
    setAtlas(lab, { [LAB]: [PORT], [PORT]: [LAB] });
    expect(facts().near).toBe('joined');
    // A ship at a door of this room.
    const ship = 'room-ship';
    expect(facts({ roomId: ship }, { docks: new Map([[ship, [{ dockedAt: NOW }]]]) }).near).toBe('docked');
    expect(facts({ roomId: ship }).near).toBeNull();
    // …and at one of another module of the station.
    kept.set('ssf-station-atlas', JSON.stringify(Object.fromEntries([[PORT, ['pier', false]], ['pier', [ship, true]]].map(([id, [to, docks]]: any) =>
      [id, { roomId: id, name: id, lastSeen: NOW, doors: { a: { targetRoomId: to, targetSeed: '', farDoor: 'b', ...(docks ? { segments: dockChain(), transient: true } : {}) } } }]))));
    expect(facts({ roomId: ship }).near).toBe('docked');
  });
});

describe('by ship', () => {
  it('has a hop to a gate of the module', () => {
    expect(facts().ship).toMatchObject({ kind: 'hop', gate: 2, asks: false, planned: false });
    const { fuel, flightMs, waitMs } = facts().ship as { fuel: number; flightMs: number; waitMs: number };
    expect([fuel > 0, flightMs > 0, waitMs >= 0]).toEqual([true, true, true]);
  });

  it('takes a free gate that is open to all, else one that takes ships by permission', () => {
    setDoor(lab, 'east', { gate: 1, gateAccess: 'pass' });
    expect(facts().ship).toMatchObject({ gate: 2, asks: false });
    setDoor(lab, 'west', { gate: 2, gateAccess: 'closed' });
    expect(facts().ship).toMatchObject({ gate: 1, asks: true });
    setDoor(lab, 'east', { gate: 1, gateAccess: 'reserved', reservedFor: 'room-other' });
    expect(facts().ship).toEqual({ kind: 'closed' });
    expect(facts({}, { roomId: 'room-other' }).ship).toMatchObject({ gate: 1, asks: false });
    // One with a ship at it is taken only where there is no other.
    setDoor(lab, 'west', { gate: 2 });
    setDoor(lab, 'east', { gate: 1 });
    lab.getMap('doors').set('east', buildDoorPairing(seedOf('room-ship'), { segments: dockChain(), transient: true, dockedAt: NOW }));
    expect(facts().ship).toMatchObject({ gate: 2 });
    lab.getMap('doors').set('west', buildDoorPairing(seedOf(HUB), { segments: [{ kind: 'ext', bays: 2 }] }));
    expect(facts().ship).toMatchObject({ gate: 1 });
  });

  it('has none without a gate, a station, or a place to start from', () => {
    lab.getMap('doorPolicy').delete('west');
    expect(facts().ship).toEqual({ kind: 'no gate' });
    expect(facts({}, { station: null }).ship).toEqual({ kind: 'no start' });
    lab.getMap('stationSummaries').delete(HUB);
    expect(facts().ship).toEqual({ kind: 'unknown' });
    lab.getMap('ship').set('rest', { at: 'adrift:planet-aris:2', since: 5 });
    expect(facts().ship).toEqual({ kind: 'ship' });
  });

  it('stays around one planet, wherever the station is by now', () => {
    lab.getMap('stationSummaries').set(HUB, { ...far, planetId: ARIS });
    expect(facts()).toMatchObject({ ship: { kind: 'planet' }, station: { name: 'FAR RING', planet: expect.stringMatching(/aris/i) } });
    // It was around this one when the player was there last.
    registerStation({ id: 'far', name: 'FAR RING', planetId: DEFAULT_PLANET_ID, orbitSlot: 5, welcomeRoomId: HUB } as StationRecord);
    const move = (departAt: number, arriveAt: number): StationMove =>
      ({ stationId: 'far', welcomeRoomId: HUB, fromPlanetId: DEFAULT_PLANET_ID, fromSlot: 5, toPlanetId: ARIS, toSlot: 2, departAt, arriveAt, mode: 'thrusters', bookedAt: departAt - 1, fuel: 1, fuelDrawn: 1 });
    lab.getMap('stationSummaries').set(HUB, { ...far, move: move(NOW - 2 * MIN, NOW - MIN) });
    expect(facts().ship).toEqual({ kind: 'planet' });
    lab.getMap('stationSummaries').set(HUB, { ...far, move: move(NOW - MIN, NOW + 60 * MIN) });
    expect(facts().ship).toEqual({ kind: 'moving' });
    lab.getMap('stationSummaries').set(HUB, far);
    expect(facts().ship).toMatchObject({ kind: 'hop' });
  });
});

describe('PLAN ROUTE', () => {
  it('puts the flight in PLANS, from wherever the ship is, and the station on the list of the helms', () => {
    expect(listStations().map(({ name }) => name)).not.toContain('FAR RING');
    expect(planRoute(target(), here(), NOW)).toBe(true);
    const plan = listPlans()[0];
    expect(plan).toMatchObject({
      by: 'Robin', mode: 'hop', anyStart: true, made: NOW,
      from: { kind: 'station', id: `shared:${PORT}`, name: 'HOME PORT' }, to: { kind: 'station', id: `shared:${HUB}`, name: 'FAR RING', planetId: DEFAULT_PLANET_ID },
    });
    expect(listStations().find(({ name }) => name === 'FAR RING')).toMatchObject({ orbitSlot: 5, welcomeRoomId: HUB });
    expect(facts().ship).toMatchObject({ kind: 'hop', planned: true, fuel: plan.fuel });
    // Again: the same one, not another.
    expect(planRoute(target(), here(), NOW + MIN)).toBe(true);
    expect(listPlans().map(({ id, made }) => [id, made])).toEqual([[plan.id, NOW + MIN]]);
  });

  it('goes to where the station is by now, not to where this game knew it', () => {
    const owned = { ...far, ownerId: 'kims-computer' };
    lab.getMap('stationSummaries').set(HUB, owned);
    expect(planRoute(target(), here(), NOW)).toBe(true);
    lab.getMap('stationSummaries').set(HUB, { ...owned, name: 'FARTHER RING', orbitSlot: 9, updatedAt: NOW });
    expect(planRoute(target(), here(), NOW)).toBe(true);
    expect(listStations().find(({ welcomeRoomId }) => welcomeRoomId === HUB)).toMatchObject({ name: 'FARTHER RING', orbitSlot: 9 });
    expect(listPlans().map(({ to }) => to.name)).toEqual(['FARTHER RING']);
  });

  it('looks at its gates, and at its name, for a game that was there before it had them', () => {
    // As a player's home is before anything is named or built: listed by the id of its room, without a gate.
    kept.set('ssf-station-atlas', JSON.stringify({ [LAB]: { roomId: LAB, name: LAB, seed: seedOf(LAB), gates: {}, lastSeen: NOW - 60 * MIN, doors: {} } }));
    lab = new Y.Doc();
    lab.getMap('stationSummaries').set(LAB, { ...far, welcomeRoomId: LAB, name: LAB });
    setDoor(lab, 'west', { gate: 2 });
    copies.set(LAB, lab);
    const listed = () => listStations().find(({ welcomeRoomId }) => welcomeRoomId === LAB);
    expect(listed()?.berths ?? []).toEqual([]);
    expect(planRoute(target(), here(), NOW)).toBe(true);
    expect(listed()?.berths).toMatchObject([{ roomId: LAB, doorId: 'west', gate: 2 }]);
    expect(listPlans()[0].to.name).toBe("Kim's Lab");
  });

  it('does nothing where there is no flight', () => {
    expect(planRoute(target(), here({ station: null }), NOW)).toBe(false);
    lab.getMap('stationSummaries').set(HUB, { ...far, planetId: ARIS });
    expect(planRoute(target(), here(), NOW)).toBe(false);
    copies.delete(LAB);
    expect(planRoute(target(), here(), NOW)).toBe(false);
    expect(listPlans()).toEqual([]);
    expect(listStations().map(({ name }) => name)).not.toContain('FAR RING');
  });

  it('is offered around a planet that is full of stations on this list, but no helm could go there', () => {
    for (let i = 0; i < MAX_ORBIT_SLOTS; i++) registerStation({ id: `st-${i}`, name: `ST ${i}`, planetId: DEFAULT_PLANET_ID, orbitSlot: i, welcomeRoomId: `room-st-${i}` });
    expect(facts().ship).toMatchObject({ kind: 'hop', planned: false });
    expect(planRoute(target(), here(), NOW)).toBe(false);
    expect(listPlans()).toEqual([]);
  });
});

describe('ASK FOR A RIDE', () => {
  const berths = [{ roomId: LAB, doorId: 'west', gate: 2 }];
  /** The rooms that the player has a pass to. */
  const passes = (...rooms: string[]): void =>
    setStationDirectory(directoryFromStationRecords(() => listStations(), (roomId) => (rooms.includes(roomId) ? passTo(roomId) : undefined), () => null, () => null, resolveStationAlias, portableStationId));

  it('has the station on the list of this game, as it is by now, and says which that is', () => {
    passes(LAB);
    lab.getMap('stationSummaries').set(HUB, { ...far, berths, berthsAt: NOW - MIN });
    expect(rideThere(target(), here(), NOW)).toBe(HUB);
    expect(listStations().find(({ welcomeRoomId }) => welcomeRoomId === HUB)).toMatchObject({ name: 'FAR RING', orbitSlot: 5, berths });
    expect(listPlans()).toEqual([]);
  });

  it('does nothing where the station says of no gate that they have a pass to', () => {
    passes(LAB);
    expect(rideThere(target(), here(), NOW)).toBeNull();
    lab.getMap('stationSummaries').set(HUB, { ...far, berths, berthsAt: NOW - MIN });
    passes();
    expect(rideThere(target(), here(), NOW)).toBeNull();
  });

  it('does nothing where no ship can fly there', () => {
    expect(rideThere(target(), here({ station: null }), NOW)).toBeNull();
    passes(LAB);
    copies.delete(LAB);
    expect(rideThere(target(), here(), NOW)).toBeNull();
    expect(listStations().map(({ name }) => name)).not.toContain('FAR RING');
  });
});

describe('by ferry', () => {
  it('is known from the room here, or from the module there', () => {
    expect(facts().rides).toEqual([]);
    ferryTo(port);
    const [ride] = facts().rides;
    expect(ride).toMatchObject({ ferry: 'THE SHUTTLE', from: { roomId: PORT, gate: 1 }, to: { roomId: HUB, gate: 1 }, via: 0, docked: false });
    expect(ride).not.toHaveProperty('module');
    copies.set(PORT, new Y.Doc());
    expect(facts().rides).toEqual([]);
    ferryTo(lab);
    expect(facts().rides).toHaveLength(1);
    // Both know of it, and the later news counts: it takes no guests any more.
    copies.set(PORT, port);
    ferryTo(lab, { guests: false, at: NOW });
    expect(facts().rides).toEqual([]);
  });

  it('is there for whoever comes aboard at the gate, which it says when it knows', () => {
    ferryTo(port);
    letGo(port);
    expect(facts().rides[0].stops).toBe('no'); // (no such gate, or no AUTO-DOCK)
    setDoor(port, 'east', { gate: 1, autoFerry: true });
    expect(facts().rides[0].stops).toBe('yes');
    setDoor(port, 'east', { gate: 1, autoFerry: true, gateAccess: 'reserved', reservedFor: 'room-other' });
    expect(facts().rides[0].stops).toBe('no');
    setDoor(port, 'east', { gate: 1, autoFerry: true, gateAccess: 'reserved', reservedFor: 'room-shuttle' });
    expect(facts().rides[0].stops).toBe('yes');
    // One that takes any gate stops at any with AUTO-DOCK.
    setDoor(port, 'east', { gate: 1 });
    setDoor(port, 'west', { gate: 2, autoFerry: true });
    expect(facts().rides[0].stops).toBe('no');
    const any = new Y.Doc();
    copies.set(PORT, any);
    setDoor(any, 'west', { gate: 2, autoFerry: true });
    letGo(any);
    ferryTo(any, { stops: [stop(0, PORT, { anyGate: true }), stop(1, HUB)] });
    expect(facts().rides[0].stops).toBe('yes');
  });

  it('stops by itself only where it docked before, also after another ship did', () => {
    setDoor(port, 'east', { gate: 1, autoFerry: true });
    ferryTo(port);
    expect(facts().rides[0].stops).toBe('not yet');
    letGo(port);
    expect(facts().rides[0].stops).toBe('yes');
    letGo(port, 'room-visitor');
    expect(facts().rides[0].stops).toBe('not yet');
    noteFerryBerth(port, 'room-shuttle', dockOf('room-shuttle'), () => true);
    expect(facts().rides[0].stops).toBe('yes');
  });

  it('is found at another module of the station too, with the name of that', () => {
    kept.set('ssf-station-atlas', JSON.stringify(Object.fromEntries([[PORT, 'room-pier'], ['room-pier', PORT]].map(([id, to]) =>
      [id, { roomId: id, name: id === PORT ? 'Port' : 'The Pier', lastSeen: NOW, doors: { a: { targetRoomId: to, targetSeed: '', farDoor: 'a' } } }]))));
    ferryTo(lab, { stops: [stop(0, 'room-pier'), stop(1, HUB)] });
    const [ride] = facts().rides;
    expect(ride).toMatchObject({ module: 'The Pier', from: { roomId: 'room-pier' } });
    expect(ride).not.toHaveProperty('stops'); // (nobody asked that module)
    const pier = new Y.Doc();
    setDoor(pier, 'east', { gate: 1, autoFerry: true });
    letGo(pier);
    copies.set('room-pier', pier);
    expect(facts().rides[0].stops).toBe('yes');
  });

  it('is docked where the player sees it, and is for nobody who is under way', () => {
    ferryTo(port);
    expect(facts({}, { docks: new Map([['room-shuttle', [{ dockedAt: NOW, gate: 3, farDoor: 'west' }]]]) }).rides[0]).toMatchObject({ docked: true, from: { gate: 3 } });
    expect(facts({}, { station: null }).rides).toEqual([]);
  });
});

describe('the clone vat there', () => {
  it('is asked of the module', () => {
    expect(facts().vat).toMatchObject({ terms: 'no vat' });
    lab.getMap('furniture').set('old', { id: 'old', kind: 'clone-vat' });
    expect(facts().vat).toMatchObject({ terms: 'paid', stores: { vats: 1, full: 1 } });
    // An old copy has no say in that.
    expect([facts({ reach: 'asking' }).vat, facts({ reach: 'silent' }).vat]).toEqual(['asking', 'silent']);
    expect(facts({}, { stays: '12 ice stays here until you come back.' }).stays).toMatch(/^12 ice/);
  });
});
