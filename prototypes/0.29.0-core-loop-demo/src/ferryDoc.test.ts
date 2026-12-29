/**
 * 🚏 A robot ferry's flight as another game reads it from the ferry's own room
 * (ferryDoc.ts): by its timetable while that rules, whatever the flight stored
 * there says; and no DOCK reaches it between two stops. What a station's gate
 * keeper makes of the same timetable is in gateKeeper.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import type { NearEnd } from './dockRules';
import { buildDoorPairing } from './doorsDoc';
import { applyFarDockRequest } from './farDoorWrite';
import { ferryTimetableIn, MAX_FERRY_DOOR_KEYS, moduleUnderWayIn, routeRulesTanksIn } from './ferryDoc';
import { legWindowAfter, pauseCheckpoint, startCheckpoint } from './pilotRoute';
import { underWayIn } from './shipDoc';
import {
  checkpointKey, checkpointToWire, routeToWire, type RouteCheckpoint, type RouteStop, type ShipRoute,
} from './shipRoute';

const T0 = Date.UTC(2026, 8, 27, 14, 0, 0);
const WAIT_MS = 60_000;
const FERRY = 'ferry-1';
const PORT = 'x-';
const SPARE = 'y+';
const seed = (room: string) => `ssf://room#room=${room}`;

const stop = (i: number): RouteStop => ({
  stationId: `st-${i}`, name: `Stop ${i}`, planetId: 'planet-sovereign', orbitSlot: i,
  berth: { roomId: `room-${i}`, farDoor: 'x+', anyGate: true }, waitSecs: WAIT_MS / 1000,
});
/** There and back between two stops, from T0 with a robot aboard. */
const ROUTE = {
  stops: [stop(0), stop(1)], shape: 'backAndForth', shipPort: PORT, robotDockId: 'dock-1', startedAt: T0, startStop: 0,
} as ShipRoute & { startedAt: number };
const START = startCheckpoint(ROUTE, { at: T0, pilot: 'robot', fuel: 1e6 })!;
/** When it leaves its second stop again, by the timetable. */
const LEAVES = legWindowAfter(ROUTE, 1, START.arriveAt + WAIT_MS)!.departAt;
const BETWEEN = [(START.departAt + START.arriveAt) / 2, LEAVES + 1_000];
const AT_STOPS = [START.departAt - 1, START.arriveAt + 1, LEAVES - 1];

/** The ferry's room. The flight stored there says docked all along. */
function ferry(...later: RouteCheckpoint[]): Y.Doc {
  const doc = new Y.Doc();
  const ship = doc.getMap('ship');
  ship.set('flight', { status: 'docked', locationId: 'st-0' });
  ship.set('route', routeToWire(ROUTE));
  for (const c of [START, ...later]) ship.set(checkpointKey(T0, c.legSeq, c.kind), checkpointToWire(c));
  for (let i = 0; i < 20; i++) doc.getMap('furniture').set(`tank-${i}`, { kind: 'fuel-tank', x: i, z: 0, rot: 0, movable: true });
  [PORT, SPARE].forEach((id, i) => {
    doc.getMap('doorLayout').set(id, { id, wall: id, lateral: 0, placed: true });
    doc.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', adapter: true, gate: i + 1 });
  });
  return doc;
}
const sameStation = (s: RouteStop, roomId: string) => roomId === s.berth!.roomId;

describe('is the module under way?', () => {
  it('a ferry is between its stops, by its timetable, and not at them', () => {
    const doc = ferry();
    for (const now of BETWEEN) {
      expect(underWayIn(doc, now)).toBe(false);
      expect(moduleUnderWayIn(doc, now, sameStation)).toBe(true);
    }
    for (const now of AT_STOPS) expect(moduleUnderWayIn(doc, now, sameStation)).toBe(false);
  });

  it('a ferry is not while a dock at its stop still holds it, past its departure', () => {
    const doc = ferry();
    const held = LEAVES + 1_000;
    const dockTo = (roomId: string) => doc.getMap('doors').set(PORT, buildDoorPairing(seed(roomId), {
      segments: dockChain(), farDoor: 'x+', transient: true, dockedAt: Math.ceil(START.arriveAt) + 5_000,
    }));
    dockTo('room-1');
    expect(moduleUnderWayIn(doc, held, sameStation)).toBe(false);
    expect(ferryTimetableIn({ doc, now: held, sameStation })).toMatchObject({ docks: [{ doorId: PORT, roomId: 'room-1' }] });
    dockTo('elsewhere');
    expect(moduleUnderWayIn(doc, held, sameStation)).toBe(true);
    // Another module of the stop's station: this game never heard of it, and
    // the ferry's own room has it in its station list.
    dockTo('annex-1');
    expect(moduleUnderWayIn(doc, held)).toBe(true);
    doc.getMap('atlas').set('room-1', {
      roomId: 'room-1', name: 'Stop 1', updatedAt: T0,
      doors: { 'y+': { targetSeed: seed('annex-1'), targetRoomId: 'annex-1' } },
    });
    expect(moduleUnderWayIn(doc, held)).toBe(false);
  });

  it('🛢️ what is in its tanks goes by its timetable all along, at a stop too, until that is paused', () => {
    const doc = ferry();
    for (const now of [...BETWEEN, ...AT_STOPS]) expect(routeRulesTanksIn(doc, now)).toBe(true);
    const paused = ferry(pauseCheckpoint(ROUTE, 1, { at: START.arriveAt + 5_000 }));
    expect([routeRulesTanksIn(paused, LEAVES + 1_000), routeRulesTanksIn(new Y.Doc())]).toEqual([false, false]);
  });

  it('a ferry may be, where its doors are more than a look reads', () => {
    const flooded = ferry();
    for (let i = 0; i <= MAX_FERRY_DOOR_KEYS; i++) flooded.getMap('doors').set(`junk-${i}`, { paired: 'maybe' });
    for (const now of [...BETWEEN, ...AT_STOPS]) {
      expect(ferryTimetableIn({ doc: flooded, now, sameStation })).toBe('unread');
      expect(moduleUnderWayIn(flooded, now, sameStation)).toBe(true);
    }
    // No route, no timetable: the flight stored there is all there is.
    flooded.getMap('ship').delete('route');
    expect(moduleUnderWayIn(flooded, BETWEEN[0], sameStation)).toBe(false);
  });

  it('goes by the flight stored in the room where no route rules it', () => {
    // A flight's times count from this machine's clock.
    const now = Date.now();
    const flying = { status: 'in-flight', locationId: 'st-0', destinationId: 'st-1', departedAt: now - 1_000, etaAt: now + 1_000 };
    const paused = ferry(pauseCheckpoint(ROUTE, 1, { at: START.arriveAt + 5_000 }));
    for (const doc of [new Y.Doc(), paused]) {
      expect(moduleUnderWayIn(doc, now, sameStation)).toBe(false);
      doc.getMap('ship').set('flight', flying);
      expect(moduleUnderWayIn(doc, now, sameStation)).toBe(true);
      expect(moduleUnderWayIn(doc, now + 1_000, sameStation)).toBe(false);
    }
  });
});

it('takes no DOCK between its stops, by whichever door it is asked for, and takes one at a stop', () => {
  const near: NearEnd = { roomId: 'module-kite', address: seed('module-kite'), doorId: 'nose', wall: 'y-', lateral: 0 };
  const doors = [{}, { farDoor: SPARE }, { farDoor: SPARE, farPlace: { wall: 'y+' as const, lateral: 0 } }];
  const dock = (doc: Y.Doc, door: object, now: number) => applyFarDockRequest(
    doc, { kind: 'dock', farAddress: seed(FERRY), nearDoorId: near.doorId, dockedAt: Math.ceil(now), ...door }, near, FERRY, now,
  );
  for (const door of doors) {
    for (const now of BETWEEN) {
      const doc = ferry();
      expect(dock(doc, door, now)).toEqual({ result: { ok: false, reason: 'moving', underWay: true }, wrote: false });
      expect(doc.getMap('doors').size).toBe(0);
    }
    expect(dock(ferry(), door, AT_STOPS[1])).toMatchObject({ result: { ok: true }, wrote: true });
  }
});
