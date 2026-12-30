import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { dockChain } from './adapter';
import { buildDoorPairing } from './doorsDoc';
import { applyFarDockRequest } from './farDoorWrite';
import { outpostStay, parkedAmongRocks, siteOfModule } from './outpost';
import { startCheckpoint } from './pilotRoute';
import { SITE_SLOT, checkpointKey, checkpointToWire, routeToWire } from './shipRoute';
import type { ShipRoute } from './shipRoute';
import { siteAt } from './stations';

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0);
const MIN = 60_000;
const SOV = 'planet-sovereign';
const RING = siteAt('ring', SOV);

function moduleWith(flight?: object): Y.Doc {
  const doc = new Y.Doc();
  if (flight) doc.getMap('ship').set('flight', flight);
  return doc;
}

describe('a module among the rocks', () => {
  it('is there by its own flight', () => {
    expect(siteOfModule(moduleWith({ status: 'docked', locationId: RING }), T0)).toBe(RING);
    const flies = moduleWith({ status: 'in-flight', locationId: 'st-0', destinationId: RING, departedAt: T0 - MIN, etaAt: T0 + MIN });
    expect(siteOfModule(flies, T0)).toBeNull();
    // Nobody was aboard to say that it has arrived.
    expect(siteOfModule(flies, T0 + 2 * MIN)).toBe(RING);
  });

  it('is not when it is at a station, on its way home, in orbit, or says nothing', () => {
    for (const flight of [
      undefined,
      { status: 'docked', locationId: 'st-0' },
      { status: 'in-flight', locationId: RING, destinationId: 'st-0', departedAt: T0 - MIN, etaAt: T0 + MIN },
      { status: 'docked', locationId: 7 },
    ]) expect(siteOfModule(moduleWith(flight), T0)).toBeNull();
  });

  it('is where its timetable has it, if it is a ferry', () => {
    const route = {
      stops: [
        { stationId: 'st-0', name: 'Home', planetId: SOV, orbitSlot: 0, waitSecs: 60, berth: { roomId: 'home', farDoor: 'x+', anyGate: true } },
        { stationId: RING, name: 'The Silent Ring', planetId: SOV, orbitSlot: SITE_SLOT, site: 'ring', waitSecs: 600 },
      ],
      shape: 'backAndForth', shipPort: 'x-', robotDockId: 'captain', startedAt: T0, startStop: 0,
    } as ShipRoute & { startedAt: number };
    const start = startCheckpoint(route, { at: T0, pilot: 'robot', fuel: 100 })!;
    const doc = moduleWith({ status: 'docked', locationId: RING });
    doc.getMap('furniture').set('tank', { kind: 'fuel-tank', x: 0, z: 0, rot: 0, movable: true });
    doc.getMap('ship').set('route', routeToWire(route));
    doc.getMap('ship').set(checkpointKey(T0, 0, 'start'), checkpointToWire(start));
    expect(siteOfModule(doc, T0 + 1000)).toBeNull();
    expect(siteOfModule(doc, start.arriveAt + 1000)).toBe(RING);
    expect(outpostStay(doc, true, start.arriveAt + 1000)).toEqual({ site: 'ring', from: start.arriveAt });
    // It goes on from there: the station's atlas says nothing of it, however long ago somebody was aboard.
    expect(parkedAmongRocks(doc, start.arriveAt + 1000)).toBeNull();
  });

  it('is parked there if no route takes it on', () => {
    expect(parkedAmongRocks(moduleWith({ status: 'docked', locationId: RING }), T0)).toBe(RING);
    expect(parkedAmongRocks(moduleWith({ status: 'docked', locationId: 'st-0' }), T0)).toBeNull();
    expect(parkedAmongRocks(moduleWith(), T0)).toBeNull();
  });

  it('has robots that dig for as long as it stays; docked to something it may have left with that', () => {
    const doc = moduleWith({ status: 'docked', locationId: RING });
    expect(outpostStay(doc, false, T0)).toEqual({ site: 'ring' });
    expect(outpostStay(doc, true, T0)).toEqual({ site: 'ring', unsure: true });
    expect(outpostStay(moduleWith({ status: 'docked', locationId: 'st-0' }), false, T0)).toBeNull();
    expect(outpostStay(moduleWith(), false, T0)).toBeNull();
  });
});

describe('docking there by hand, from the ferry', () => {
  const ask = (doc: Y.Doc, site?: string) => {
    doc.getMap('doorLayout').set('x+', { id: 'x+', wall: 'x+', lateral: 0, placed: true });
    doc.getMap('doorPolicy').set('x+', { passage: 'public', construction: 'owner', adapter: true });
    return applyFarDockRequest(doc, {
      kind: 'dock', nearRoomId: 'ferry', nearDoorId: 'x-', nearAddress: 'ssf://room#room=ferry', farAddress: 'ssf://room#room=post', farDoor: 'x+',
      nearWall: 'x-', nearLateral: 0, dockedAt: T0, ...(site && { site }),
      record: buildDoorPairing('ssf://room#room=ferry', { segments: dockChain(), farDoor: 'x-', farWall: 'x-', farLateral: 0, transient: true, dockedAt: T0 }),
    } as never, { doorId: 'x-', address: 'ssf://room#room=ferry', wall: 'x-', lateral: 0 } as never);
  };

  it('finds nothing where the module was, once it has flown away', () => {
    expect(ask(moduleWith({ status: 'docked', locationId: 'st-0' }), RING)).toEqual({ wrote: false, result: { ok: false, reason: 'moving', away: true } });
    for (const other of [ask(moduleWith({ status: 'docked', locationId: RING }), RING), ask(moduleWith({ status: 'docked', locationId: 'st-0' }))]) {
      expect(other.result).not.toMatchObject({ away: true });
    }
  });
});
