/**
 * ⚓ #163 — the far room's end of a DOCK / UNDOCK.
 *
 * Two halves, pinned separately:
 *  - applyFarDockRequest: the decision over the far room's doc — which door,
 *    compare-and-swap on its record, and the port fitted in the same
 *    transaction as a dock;
 *  - YjsSync.confirmOwnWrites: the acknowledgment the short-lived session
 *    waits for before it hangs up — driven against an in-memory node that
 *    answers SyncStep1 from its own replica, exactly as the real one does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { CLEARED_MS, answerAskIn, askForGate } from './dockAsks';
import { buildDoorPairing, buildDoorTombstone, readAllDoorsFrom, readDoorFrom } from './doorsDoc';
import {
  applyFarDockRequest, berthAfterSettle, initFarDoorWrite, roomStateReady, underWriteDeadline, writeAndSettle, writeFarDock,
} from './farDoorWrite';
import { YjsSync } from './network/YjsSync';
import { classifyDockPort, holdsOurRedock, type NearEnd } from './dockRules';
import type { FarDockRequest } from './docking';
import { bindStationMoveDoc, dockLockedByMove, installStationMoveResolver, readRememberedMoves } from './stationMove';
import { DEFAULT_STATION_RECORD, setStationMoveResolver, type StationMove } from './stations';

const seedFor = (roomId: string): string => btoa(JSON.stringify({ roomId }));
const SHIP = 'module-ship';
const STATION = 'home-station';

const near: NearEnd = {
  roomId: SHIP,
  address: seedFor(SHIP),
  doorId: 'd:shipport',
  wall: 'x-',
  lateral: 0,
};

/** The station's doc: one port door `d:bay`, docked to the ship. */
function stationDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
  doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: true });
  doc.getMap('doors').set(
    'd:bay',
    buildDoorPairing(seedFor(SHIP), { segments: dockChain(), farDoor: near.doorId, transient: true, dockedAt: 100 }),
  );
  return doc;
}

describe('applyFarDockRequest — UNDOCK', () => {
  it('tombstones the far door that points back at us, keeping the berth memory', () => {
    const doc = stationDoc();
    const out = applyFarDockRequest(
      doc,
      { kind: 'undock', farAddress: seedFor(STATION), nearDoorId: near.doorId, undockedAt: 200 },
      near,
    );
    expect(out).toEqual({ result: { ok: true, detail: 'written' }, wrote: true });
    const rec = readAllDoorsFrom(doc).get('d:bay');
    expect(rec?.paired).toBe(false);
    expect(rec && !rec.paired && rec.dock).toEqual({ farDoor: near.doorId, farWall: 'x-', farLateral: 0, undockedAt: 200 });
  });

  it('keeps on the far tombstone where our end\'s station let go, when the request says', () => {
    const doc = stationDoc();
    const at = 'adrift:planet-aris:3';
    applyFarDockRequest(doc, { kind: 'undock', farAddress: seedFor(STATION), nearDoorId: near.doorId, undockedAt: 200, at }, near);
    const rec = readAllDoorsFrom(doc).get('d:bay');
    expect(rec && !rec.paired && rec.dock).toEqual({ farDoor: near.doorId, farWall: 'x-', farLateral: 0, undockedAt: 200, at });
  });

  it('writes nothing when the far side no longer holds our dock', () => {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorPairing(seedFor('someone-else'), { segments: dockChain() }));
    const out = applyFarDockRequest(
      doc,
      { kind: 'undock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId, undockedAt: 200 },
      near,
    );
    expect(out).toEqual({ result: { ok: true, detail: 'nothing-to-undo' }, wrote: false });
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(true);
  });

  it('a take-back undoes only the dock carrying its own stamp', () => {
    const doc = stationDoc(); // d:bay docked to the ship at 100
    const takeBack = (onlyDockedAt: number) => applyFarDockRequest(
      doc,
      {
        kind: 'undock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId,
        undockedAt: 101, onlyDockedAt,
      },
      near,
    );
    expect(takeBack(99)).toEqual({ result: { ok: true, detail: 'nothing-to-undo' }, wrote: false });
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(true);
    expect(takeBack(100).wrote).toBe(true);
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(false);
  });
});

describe('applyFarDockRequest — DOCK', () => {
  const dockAt = (doc: Y.Doc) => applyFarDockRequest(
    doc,
    { kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId, dockedAt: 300 },
    near,
  );

  it('⚓🚦 fits a new far port with a gate, and refuses when every gate number is taken', () => {
    const fresh = () => {
      const doc = new Y.Doc();
      doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
      return doc;
    };
    const open = fresh();
    expect(dockAt(open).wrote).toBe(true);
    expect(open.getMap('doorPolicy').toJSON()['d:bay']).toMatchObject({ adapter: true, gate: 1 });

    const full = fresh();
    for (let g = 1; g <= 99; g++) {
      const id = `d:${String(g).padStart(8, '0')}`;
      full.getMap('doorLayout').set(id, { id, wall: 'y+', lateral: 0, placed: true });
      full.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', adapter: true, gate: g });
    }
    const before = Y.encodeStateVector(full);
    expect(dockAt(full)).toEqual({ result: { ok: false, reason: 'no-gate' }, wrote: false });
    expect(Y.encodeStateVector(full)).toEqual(before);
  });

  it("⚓🚦 fits a new far port unnumbered while a flood hides some of the far room's ports", () => {
    const doc = new Y.Doc();
    const layout = doc.getMap('doorLayout');
    const policies = doc.getMap('doorPolicy');
    for (let i = 0; i < 1100; i++) {
      const id = `d:junk${String(i).padStart(4, '0')}`;
      layout.set(id, { nope: true });
      policies.set(id, { passage: 'public', construction: 'owner' });
    }
    // A real port holding gate 1, past both scans: any number could be its.
    layout.set('d:hidden', { id: 'd:hidden', wall: 'y-', lateral: 0, placed: true });
    policies.set('d:hidden', { passage: 'public', construction: 'owner', adapter: true, gate: 1 });
    layout.set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    expect(dockAt(doc).wrote).toBe(true);
    const bay = doc.getMap('doorPolicy').toJSON()['d:bay'] as { adapter?: boolean; gate?: number };
    expect(bay.adapter).toBe(true);
    expect(bay.gate).toBeUndefined();
  });

  it('⚓🚦 refuses a new far port in a station whose seen gates take every number, though a flood hides others', () => {
    const doc = new Y.Doc();
    const layout = doc.getMap('doorLayout');
    const policies = doc.getMap('doorPolicy');
    for (let g = 1; g <= 99; g++) {
      const id = `d:${String(g).padStart(8, '0')}`;
      layout.set(id, { id, wall: 'y+', lateral: 0, placed: true });
      policies.set(id, { passage: 'public', construction: 'owner', adapter: true, gate: g });
    }
    for (let i = 0; i < 1100; i++) {
      const id = `d:junk${String(i).padStart(4, '0')}`;
      layout.set(id, { nope: true });
      policies.set(id, { passage: 'public', construction: 'owner' });
    }
    layout.set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    const before = Y.encodeStateVector(doc);
    expect(dockAt(doc)).toEqual({ result: { ok: false, reason: 'no-gate' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it('⚓🚦 fits a new far port unnumbered in a room with a port not numbered yet, whose gates no other room can see', () => {
    const doc = new Y.Doc();
    // A port fitted before gates: the room's harvest says its gates are not
    // known, so a number given here would be hidden from the rest of the
    // station, where another new port could take it too.
    doc.getMap('doorLayout').set('d:old', { id: 'd:old', wall: 'y-', lateral: 0, placed: true });
    doc.getMap('doorPolicy').set('d:old', { passage: 'public', construction: 'owner', adapter: true });
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    expect(dockAt(doc).wrote).toBe(true);
    const bay = doc.getMap('doorPolicy').toJSON()['d:bay'] as { adapter?: boolean; gate?: number };
    expect(bay.adapter).toBe(true);
    expect(bay.gate).toBeUndefined();
  });

  it("⚓🚦 numbers a new far port in a room whose ports all have numbers, though another room's gates are not known", () => {
    const doc = new Y.Doc();
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    // The hub's gates are not known (a port there has no number yet), so it
    // holds none: the new port is numbered, not left waiting on the hub.
    doc.getMap('atlas').set(STATION, {
      roomId: STATION, name: 'Dock', updatedAt: 5,
      doors: { 'd:hall': { targetRoomId: 'hub-room', farDoor: 'd:in', transient: false } },
    });
    doc.getMap('atlas').set('hub-room', {
      roomId: 'hub-room', name: 'Hub', updatedAt: 5,
      doors: { 'd:in': { targetRoomId: STATION, farDoor: 'd:hall', transient: false } },
      gatesUnknown: true,
    });
    expect(dockAt(doc).wrote).toBe(true);
    expect(doc.getMap('doorPolicy').toJSON()['d:bay']).toMatchObject({ adapter: true, gate: 1 });
  });

  it("⚓🚦 numbers a new far port past gates the far doc's shared atlas knows, even unvisited rooms", () => {
    const doc = new Y.Doc();
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    // The far room's own entry pairs it with a hub this client never visited,
    // whose published gates already use 1 and 2.
    doc.getMap('atlas').set(STATION, {
      roomId: STATION, name: 'Dock', updatedAt: 5,
      doors: { 'd:hall': { targetRoomId: 'hub-room', farDoor: 'd:in', transient: false } },
    });
    doc.getMap('atlas').set('hub-room', {
      roomId: 'hub-room', name: 'Hub', updatedAt: 5,
      doors: { 'd:in': { targetRoomId: STATION, farDoor: 'd:hall', transient: false } },
      gates: { 'd:p1': 1, 'd:p2': 2 },
    });
    expect(dockAt(doc).wrote).toBe(true);
    expect(doc.getMap('doorPolicy').toJSON()['d:bay']).toMatchObject({ adapter: true, gate: 3 });
  });

  it('a berth already docked to this port by a newer DOCK is not overwritten — its stamp comes back', () => {
    const doc = stationDoc(); // d:bay docked to this very port, stamped 100
    const before = Y.encodeStateVector(doc);
    const out = applyFarDockRequest(
      doc,
      {
        kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId,
        dockedAt: 300, replacesUndockedAt: 50, // our undock came BEFORE that dock
      },
      near,
    );
    expect(out).toEqual({ result: { ok: false, reason: 'superseded', stamp: 100 }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    // …while the leftover of the dock our undock released (stamped before it) is written over.
    const retry = applyFarDockRequest(
      doc,
      {
        kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId,
        dockedAt: 300, replacesUndockedAt: 150,
      },
      near,
    );
    expect(retry.wrote).toBe(true);
    expect(readDoorFrom(doc, 'd:bay')).toMatchObject({ paired: true, dockedAt: 300 });
  });

  it('re-docks a remembered berth on its port', () => {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 200 }));
    const out = dockAt(doc);
    expect(out).toEqual({ result: { ok: true, detail: 'written' }, wrote: true });
    const rec = readAllDoorsFrom(doc).get('d:bay');
    expect(rec?.paired && rec.dockedAt).toBe(300);
    expect(rec?.paired && rec.connectedRoomAddress).toBe(near.address);
  });

  it('fits the half on a door that never had a connection — in the same transaction', () => {
    const doc = stationDoc();
    doc.getMap('doors').delete('d:bay');
    doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: false });
    let transactions = 0;
    doc.on('afterTransaction', () => transactions++);
    expect(dockAt(doc).wrote).toBe(true);
    expect(transactions).toBe(1);
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(true);
    expect((doc.getMap('doorPolicy').get('d:bay') as { adapter?: boolean }).adapter).toBe(true);
  });

  it('reads the named berth itself — never through the 64-record snapshot that could hide it', () => {
    // A crowded far room: 70 other records land BEFORE the berth, so the
    // capped snapshot never reaches it — and it is occupied.
    const doc = new Y.Doc();
    for (let i = 0; i < 70; i++) {
      doc.getMap('doors').set(`d:r${i}`, buildDoorPairing(seedFor(`room-${i}`)));
    }
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: true });
    doc.getMap('doors').set('d:bay', buildDoorPairing(seedFor('someone-else'), { segments: dockChain() }));
    expect(readAllDoorsFrom(doc).has('d:bay')).toBe(false); // the cap hides it…
    expect(dockAt(doc)).toEqual({ result: { ok: false, reason: 'occupied' }, wrote: false }); // …not from the decision
    expect(readDoorFrom(doc, 'd:bay')).toEqual(
      buildDoorPairing(seedFor('someone-else'), { segments: dockChain() }),
    ); // the occupant is untouched
  });

  it('a malformed or mismatched layout entry is no berth — never a phantom door to dock at', () => {
    const doc = stationDoc();
    doc.getMap('doors').delete('d:bay');
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'sideways', lateral: 0 }); // bad wall
    expect(dockAt(doc)).toEqual({ result: { ok: false, reason: 'gone' }, wrote: false });
    doc.getMap('doorLayout').set('d:bay', { id: 'd:other', wall: 'y+', lateral: 0 }); // wrong id
    expect(dockAt(doc)).toEqual({ result: { ok: false, reason: 'gone' }, wrote: false });
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    expect(dockAt(doc).wrote).toBe(true); // a real door is a berth again
  });

  it('never re-fits a port its owner removed — even while the old berth memory still stands', () => {
    const doc = stationDoc();
    // The removal's policy write has landed; its tombstone write has not (or
    // never will — any tombstoned door without a port is closed).
    doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 200 }));
    doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: false });
    const before = Y.encodeStateVector(doc);
    expect(dockAt(doc)).toEqual({ result: { ok: false, reason: 'closed' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it('🛂 docks a ship at a gate by permission once its station cleared it there, for a day', () => {
    const NOW = 1_800_000_000_000;
    const gate = (gateAccess: string, over: Record<string, unknown> = {}) => {
      const doc = new Y.Doc();
      doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
      doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: true, gate: 1, gateAccess, ...over });
      return doc;
    };
    const ask = { doorId: 'd:bay', ship: SHIP, shipName: 'KITE', pub: 'pub-ada', captain: 'Ada' };
    const dock = (doc: Y.Doc, now = NOW, from: NearEnd = near) => applyFarDockRequest(
      doc,
      { kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: from.doorId, dockedAt: 300, requesterPub: 'pub-ada' },
      from,
      undefined,
      now,
    );
    const refused = (gateAccess: string) => ({ result: { ok: false, reason: 'not-allowed', gateAccess }, wrote: false });

    const doc = gate('pass');
    expect(dock(doc)).toEqual(refused('pass'));
    askForGate(doc, ask, NOW);
    expect(dock(doc)).toEqual(refused('pass'));
    answerAskIn(doc, 'd:bay', SHIP, 'refused', NOW);
    expect(dock(doc)).toEqual(refused('pass'));
    answerAskIn(doc, 'd:bay', SHIP, 'cleared', NOW);
    // Another ship its captain brings, or the same one a day late.
    expect(dock(doc, NOW, { ...near, roomId: 'module-other', address: seedFor('module-other') })).toEqual(refused('pass'));
    expect(dock(doc, NOW + CLEARED_MS)).toEqual(refused('pass'));
    expect(dock(doc, NOW + CLEARED_MS - 1).wrote).toBe(true);
    expect(readDoorFrom(doc, 'd:bay')?.paired).toBe(true);

    // A gate closed, or kept for another ship, is shut to a cleared one too.
    for (const shut of [gate('closed'), gate('reserved', { reservedFor: 'module-other' })]) {
      askForGate(shut, ask, NOW, true);
      expect(dock(shut).wrote).toBe(false);
    }
  });

  it('refuses an occupied berth and a door that no longer exists — and writes nothing', () => {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorPairing(seedFor('someone-else'), { segments: dockChain() }));
    const before = Y.encodeStateVector(doc);
    const occupied = applyFarDockRequest(
      doc,
      { kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId, dockedAt: 300 },
      near,
    );
    expect(occupied).toEqual({ result: { ok: false, reason: 'occupied' }, wrote: false });
    const gone = applyFarDockRequest(
      doc,
      { kind: 'dock', farAddress: seedFor(STATION), farDoor: 'd:removed', nearDoorId: near.doorId, dockedAt: 300 },
      near,
    );
    expect(gone).toEqual({ result: { ok: false, reason: 'gone' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });
});

describe('applyFarDockRequest — a DOCK that leaves its door to the room', () => {
  const NOW = 1_800_000_000_000;
  const OTHER = 'module-other';
  type Gate = { access?: string; reservedFor?: string; by?: string; dockedAt?: number; wall?: string; lateral?: number; gate?: number; port?: boolean };

  /** A room with these doors, gates numbered in order unless one says. */
  const roomWith = (doors: Record<string, Gate>): Y.Doc => {
    const doc = new Y.Doc();
    Object.entries(doors).forEach(([id, d], i) => {
      doc.getMap('doorLayout').set(id, { id, wall: d.wall ?? 'y+', lateral: d.lateral ?? 0, placed: true });
      doc.getMap('doorPolicy').set(id, {
        passage: 'public', construction: 'owner',
        ...(d.port === false ? {} : { adapter: true, gate: d.gate ?? i + 1 }),
        ...(d.access ? { gateAccess: d.access } : {}), ...(d.reservedFor ? { reservedFor: d.reservedFor } : {}),
      });
      if (d.by) {
        doc.getMap('doors').set(id, buildDoorPairing(seedFor(d.by), {
          segments: dockChain(), farDoor: near.doorId, transient: true, dockedAt: d.dockedAt ?? 100,
        }));
      }
    });
    return doc;
  };
  const dock = (doc: Y.Doc, over: Partial<Extract<FarDockRequest, { kind: 'dock' }>> = {}, from: NearEnd = near, now = NOW) => applyFarDockRequest(
    doc,
    { kind: 'dock', farAddress: seedFor(STATION), nearDoorId: from.doorId, dockedAt: 300, ...over },
    from,
    STATION,
    now,
  );
  /** What was refused, once it is certain that nothing was written. */
  const refused = (doc: Y.Doc, ...rest: [Partial<Extract<FarDockRequest, { kind: 'dock' }>>?, NearEnd?, number?]) => {
    const before = Y.encodeStateVector(doc);
    const { result, wrote } = dock(doc, ...rest);
    expect(wrote).toBe(false);
    expect(Y.encodeStateVector(doc)).toEqual(before);
    return result;
  };

  it('docks at the lowest numbered gate that takes the ship, and says which', () => {
    const doc = roomWith({
      'd:a': { gate: 5 },
      'd:b': { by: OTHER },
      'd:c': { access: 'reserved', reservedFor: SHIP, wall: 'x+', lateral: 2 },
      'd:d': { access: 'closed', gate: 1 },
    });
    expect(dock(doc)).toEqual({
      result: { ok: true, detail: 'written', gate: { doorId: 'd:c', gate: 3, wall: 'x+', lateral: 2 } }, wrote: true,
    });
    expect(readDoorFrom(doc, 'd:c')).toMatchObject({ paired: true, farDoor: near.doorId, dockedAt: 300 });
    expect(readDoorFrom(doc, 'd:a')).toBeUndefined();
    // A gate it is cleared for, or its captain granted, is one that takes it.
    const asked = roomWith({ 'd:a': { access: 'pass' }, 'd:b': {} });
    askForGate(asked, { doorId: 'd:a', ship: SHIP, shipName: 'KITE', pub: 'pub-ada', captain: 'Ada' }, NOW, true);
    expect(dock(asked).result.gate).toMatchObject({ doorId: 'd:a' });
  });

  it('with none, names the one to ask for, else a taken one, else a shut one', () => {
    const shut: Gate = { access: 'closed' };
    const kept: Gate = { access: 'reserved', reservedFor: OTHER };
    expect(refused(roomWith({ 'd:a': shut, 'd:b': { by: OTHER }, 'd:c': { access: 'pass' }, 'd:d': { access: 'pass', by: OTHER } })))
      .toEqual({ ok: false, reason: 'not-allowed', gateAccess: 'pass', gate: { doorId: 'd:c', gate: 3, wall: 'y+', lateral: 0 } });
    expect(refused(roomWith({ 'd:a': shut, 'd:b': { by: OTHER }, 'd:c': kept })))
      .toMatchObject({ ok: false, reason: 'occupied', gate: { doorId: 'd:b' } });
    expect(refused(roomWith({ 'd:a': kept, 'd:b': shut })))
      .toMatchObject({ ok: false, reason: 'not-allowed', gateAccess: 'reserved', gate: { doorId: 'd:a' } });
  });

  it('goes back to the gate that holds a dock of this very port, whatever others are free', () => {
    // Its own unacknowledged write of a moment ago, tried again.
    const again = roomWith({ 'd:a': {}, 'd:b': { by: SHIP, dockedAt: 300 } });
    expect(dock(again).result).toMatchObject({ ok: true, gate: { doorId: 'd:b' } });
    expect(readDoorFrom(again, 'd:a')).toBeUndefined();
    // One made from the station's side since stands, and is told as such.
    expect(refused(roomWith({ 'd:a': {}, 'd:b': { by: SHIP, dockedAt: 900 } })))
      .toMatchObject({ ok: false, reason: 'superseded', stamp: 900, gate: { doorId: 'd:b' } });
  });

  it('finds no gate in a room without a dock port, nor its own port in its own room', () => {
    expect(refused(roomWith({ 'd:a': { port: false } }))).toEqual({ ok: false, reason: 'no-far-door' });
    expect(refused(new Y.Doc())).toEqual({ ok: false, reason: 'no-far-door' });
    const home: NearEnd = { ...near, roomId: STATION, address: seedFor(STATION), doorId: 'd:a' };
    expect(refused(roomWith({ 'd:a': {} }), {}, home)).toEqual({ ok: false, reason: 'gone' });
    expect(dock(roomWith({ 'd:a': {}, 'd:b': {} }), {}, home).result).toMatchObject({ ok: true, gate: { doorId: 'd:b' } });
  });

  it('aimed at a wall, docks at the door that stands there, its port first, and fits one where it has none', () => {
    const doors: Record<string, Gate> = {
      'd:a': { wall: 'x+', lateral: -4 }, 'd:b': { wall: 'x+', lateral: 1 }, 'd:c': { wall: 'x+', lateral: 5, port: false }, 'd:d': { wall: 'x-' },
    };
    const at = (wall: 'x+' | 'x-' | 'y-', lateral: number, farDoor = 'd:guess') =>
      dock(roomWith(doors), { farDoor, farPlace: { wall, lateral } }).result;
    expect(at('x+', 0)).toMatchObject({ ok: true, gate: { doorId: 'd:b', wall: 'x+', lateral: 1 } });
    expect(at('x+', -3, 'd:b')).toMatchObject({ ok: true, gate: { doorId: 'd:a' } });
    expect(at('x+', 5)).toMatchObject({ ok: true, gate: { doorId: 'd:c' } });
    expect(at('x-', 0)).toMatchObject({ ok: true, gate: { doorId: 'd:d' } });
    // None there, whatever other door it names: no dock on this side alone either.
    expect(at('y-', 0, 'd:a')).toEqual({ ok: false, reason: 'gone' });

    const plain = roomWith({ 'd:c': { wall: 'x+', port: false } });
    expect(dock(plain, { farPlace: { wall: 'x+', lateral: 0 } }).wrote).toBe(true);
    expect(plain.getMap('doorPolicy').toJSON()['d:c']).toMatchObject({ adapter: true, gate: 1 });
  });

  it('aimed at a wall of a room that does not say where its doors stand, goes by the id it came with', () => {
    // A room from before the layout: its four compass doors are doors all the same.
    const old = new Y.Doc();
    const farPlace = { wall: 'x+' as const, lateral: 0 };
    expect(refused(old, { farPlace, farDoor: 'd:never' })).toEqual({ ok: false, reason: 'no-far-door' });
    expect(dock(old, { farPlace, farDoor: 'east' }).result).toEqual({ ok: true, detail: 'written', gate: { doorId: 'east', ...farPlace } });
    expect(readDoorFrom(old, 'east')?.paired).toBe(true);
    // A port there is told with its number.
    expect(refused(old, { farPlace, farDoor: 'east' }, { ...near, roomId: OTHER, address: seedFor(OTHER) }))
      .toEqual({ ok: false, reason: 'occupied', gate: { doorId: 'east', gate: 1, ...farPlace } });
    // …and may be the one at that wall, where the id is no door's.
    expect(refused(old, { farPlace, farDoor: 'd:never' })).toEqual({ ok: false, reason: 'gone' });
  });

  it('looks at only so many doors of a flooded room, its ports first, and does not dock where it cannot tell', () => {
    const doc = new Y.Doc();
    doc.transact(() => { for (let i = 0; i < 3_000; i++) doc.getMap('doorLayout').set(`junk-${i}`, i); });
    const at = (wall: 'x+' | 'x-') => dock(doc, { farPlace: { wall, lateral: 0 } }).result;
    expect(at('x-')).toEqual({ ok: false, reason: 'gone' });
    // Two doors behind all that, one of them with a port.
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(roomWith({ 'd:a': { wall: 'x+' }, 'd:b': { wall: 'x-', port: false } })));
    expect(at('x+')).toMatchObject({ ok: true, gate: { doorId: 'd:a' } });
    expect(at('x-')).toEqual({ ok: false, reason: 'gone' });
  });

  it('does not say that a room has no gate while a flood may hide one', () => {
    // More keys than are looked at in both maps, and a CLOSED gate behind them.
    const doc = new Y.Doc();
    doc.transact(() => { for (let i = 0; i < 3_000; i++) for (const map of ['doorLayout', 'doorPolicy']) doc.getMap(map).set(`junk-${i}`, i); });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(roomWith({ 'd:a': { access: 'closed' } })));
    expect(refused(doc)).toEqual({ ok: false, reason: 'gone' });
    expect(refused(doc, { farDoor: 'd:a' })).toMatchObject({ ok: false, reason: 'not-allowed', gateAccess: 'closed' });
  });

  it('takes no dock while the module itself is under way, by whichever door it is asked for', () => {
    // A flight's times count from this machine's clock.
    const now = Date.now();
    const flying = () => {
      const doc = roomWith({ 'd:a': {} });
      doc.getMap('ship').set('flight', { status: 'in-flight', locationId: 'st-1', destinationId: 'st-2', departedAt: now - 1_000, etaAt: now + 1_000 });
      return doc;
    };
    expect(refused(flying(), {}, near, now)).toEqual({ ok: false, reason: 'moving', underWay: true });
    expect(refused(flying(), { farDoor: 'd:a', farPlace: { wall: 'y+', lateral: 0 } }, near, now)).toEqual({ ok: false, reason: 'moving', underWay: true });
    expect(refused(flying(), { farDoor: 'd:a' }, near, now)).toEqual({ ok: false, reason: 'moving', underWay: true });
    // Arrived by the clock, whoever has yet to write so.
    expect(dock(flying(), {}, near, now + 1_000).wrote).toBe(true);
  });
});

describe('applyFarDockRequest — DOCK into a room between planets', () => {
  const now = Date.now();
  const TUG = 'tug-room';
  /** Under way from Sovereign to Aris, booked from the berth's own room. */
  const transit: StationMove = {
    stationId: 'home', welcomeRoomId: STATION, fromPlanetId: 'planet-sovereign', fromSlot: 1,
    toPlanetId: 'planet-aris', toSlot: 2, departAt: now - 1000, arriveAt: now + 3_600_000,
    mode: 'thrusters', bookedAt: now - 2000, fuel: 1, fuelDrawn: 1,
  };
  /** The berth's room: its port free (our dock released) and these moves booked from it. */
  function bookedRoom(...moves: StationMove[]): Y.Doc {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 200 }));
    for (const m of moves) doc.getMap('stationMoves').set(`move:1:${m.departAt}:${m.welcomeRoomId}`, m);
    return doc;
  }
  const dockAt = (doc: Y.Doc, room: string, at: number) => applyFarDockRequest(
    doc,
    { kind: 'dock', farAddress: seedFor(room), farDoor: 'd:bay', nearDoorId: near.doorId, dockedAt: 300 },
    near,
    room,
    at,
  );

  it('refuses while the berth\'s own room has its station in transit — a move this install never heard of — and writes nothing', () => {
    const doc = bookedRoom(transit);
    const before = Y.encodeStateVector(doc);
    expect(dockAt(doc, STATION, now)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    // Before it leaves, and once it has arrived, the berth docks as usual.
    expect(dockAt(bookedRoom(transit), STATION, transit.departAt - 1).wrote).toBe(true);
    expect(dockAt(bookedRoom(transit), STATION, transit.arriveAt).wrote).toBe(true);
  });

  it('goes by the station this install lists the room at, whatever else its doc holds', () => {
    const home = DEFAULT_STATION_RECORD.welcomeRoomId;
    const ours = { ...transit, stationId: DEFAULT_STATION_RECORD.id, welcomeRoomId: home };
    expect(dockAt(bookedRoom(ours), home, now).result).toEqual({ ok: false, reason: 'moving' });
    // Another station's move in that room's doc (booked before the room was
    // part of this one) moves nothing here.
    expect(dockAt(bookedRoom({ ...transit, welcomeRoomId: 'elsewhere' }), home, now).wrote).toBe(true);
  });

  it('reads the moves its planet summaries gossip — booked in another room of its station, or in a tug', () => {
    /** Nothing booked in the berth's room: the move only gossiped there, under `key`. */
    const heardRoom = (key: string, move: StationMove): Y.Doc => {
      const doc = bookedRoom();
      doc.getMap('stationSummaries').set(key, {
        welcomeRoomId: key, name: 'HOME', planetId: 'planet-sovereign', orbitSlot: 1, updatedAt: now, move,
      });
      return doc;
    };
    const doc = heardRoom(STATION, transit);
    const before = Y.encodeStateVector(doc);
    expect(dockAt(doc, STATION, now)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    const home = DEFAULT_STATION_RECORD.welcomeRoomId;
    const ours = { ...transit, stationId: DEFAULT_STATION_RECORD.id, welcomeRoomId: home };
    expect(dockAt(heardRoom(home, ours), home, now).result).toEqual({ ok: false, reason: 'moving' });
    const tow: StationMove = { ...transit, mode: 'tug', tugRoomId: TUG, departAt: now, arriveAt: now + 600_000, bookedAt: now };
    expect(dockAt(heardRoom(STATION, tow), TUG, now).result).toEqual({ ok: false, reason: 'moving' });
    // Another station's move, and a move filed under another station's
    // room, hold nothing here.
    expect(dockAt(heardRoom('elsewhere', { ...transit, welcomeRoomId: 'elsewhere' }), STATION, now).wrote).toBe(true);
    expect(dockAt(heardRoom('elsewhere', transit), STATION, now).wrote).toBe(true);
  });

  it('never takes a pin written in the berth room for another station as the room\'s own station', () => {
    const ANNEX = 'annex-room';
    // Station A arrived at Aris long ago, and a client standing in the annex
    // pinned that arrival there, as it pins every station it lists…
    const arrived: StationMove = {
      ...transit, stationId: 'a', welcomeRoomId: 'a-room', fromPlanetId: 'planet-sovereign', fromSlot: 3,
      toPlanetId: 'planet-aris', toSlot: 4, departAt: now - 10 * 3_600_000, arriveAt: now - 9 * 3_600_000, bookedAt: now - 10 * 3_600_000,
    };
    const pin: StationMove = {
      ...arrived, fromPlanetId: 'planet-aris', fromSlot: 4, departAt: arrived.arriveAt, arriveAt: arrived.arriveAt + 1,
      bookedAt: now - 8 * 3_600_000, fuel: 0, fuelDrawn: 0, settles: arrived,
    };
    // …and now A flies on, as the annex's summaries say.
    const onward: StationMove = {
      ...transit, stationId: 'a', welcomeRoomId: 'a-room', fromPlanetId: 'planet-aris', fromSlot: 4,
      toPlanetId: 'planet-sovereign', toSlot: 5,
    };
    const annex = (...booked: StationMove[]) => {
      const doc = bookedRoom(pin, ...booked);
      doc.getMap('stationSummaries').set('a-room', {
        welcomeRoomId: 'a-room', name: 'A', planetId: 'planet-aris', orbitSlot: 4, updatedAt: now, move: onward,
      });
      return doc;
    };
    // A's pin says nothing of which station the annex is part of.
    expect(dockAt(annex(), ANNEX, now).wrote).toBe(true);
    // A move of A booked there does: the annex flies with A.
    expect(dockAt(annex(onward), ANNEX, now).result).toEqual({ ok: false, reason: 'moving' });
  });

  it('refuses while the berth room holds more move records than a read covers — past them may lie a move', () => {
    const flooded = (fill: (doc: Y.Doc) => void): Y.Doc => {
      const doc = bookedRoom();
      fill(doc);
      return doc;
    };
    const refused = { result: { ok: false, reason: 'moving' }, wrote: false };
    // Planet summaries past the scan.
    const summaries = (n: number) => flooded((d) => { for (let i = 0; i < n; i++) d.getMap('stationSummaries').set(`junk-${i}`, {}); });
    expect(dockAt(summaries(256), STATION, now).wrote).toBe(true);
    const doc = summaries(257);
    const before = Y.encodeStateVector(doc);
    expect(dockAt(doc, STATION, now)).toEqual(refused);
    expect(Y.encodeStateVector(doc)).toEqual(before);
    // The move log's keys past the scan.
    const keys = (n: number) => flooded((d) => { for (let i = 0; i < n; i++) d.getMap('stationMoves').set(`junk:${i}`, 1); });
    expect(dockAt(keys(256), STATION, now).wrote).toBe(true);
    expect(dockAt(keys(257), STATION, now)).toEqual(refused);
    // Its bundles' items past what a read unpacks: entries, or settled records.
    const done: StationMove = { ...transit, welcomeRoomId: 'elsewhere', departAt: now - 50_000, arriveAt: now - 40_000, bookedAt: now - 50_000 };
    const bundled = (n: number, extra?: Record<string, unknown>) => flooded((d) => {
      for (let b = 0; b < n; b++) {
        const entries: Record<string, StationMove> = {};
        for (let e = 0; e < 64; e++) entries[`move:${b}:${e}:elsewhere`] = { ...done, fuel: e };
        d.getMap('stationMoves').set(`moveFold:${(b % 16).toString(16)}:${b.toString(16).padStart(16, '0')}`, { settled: {}, entries });
      }
      if (extra) d.getMap('stationMoves').set('moveFold:f:ffffffffffffffff', { settled: extra, entries: {} });
    });
    expect(dockAt(bundled(32), STATION, now).wrote).toBe(true);
    expect(dockAt(bundled(33), STATION, now)).toEqual(refused);
    expect(dockAt(bundled(32, { w: { n: 1, drawn: 0, floor: 0, recent: [] } }), STATION, now)).toEqual(refused);
  });

  it('refuses a tug whose tow is booked or under way — not one whose station since moves on its own', () => {
    const tow: StationMove = { ...transit, mode: 'tug', tugRoomId: TUG, departAt: now, arriveAt: now + 600_000, bookedAt: now };
    expect(dockAt(bookedRoom(tow), TUG, now).result).toEqual({ ok: false, reason: 'moving' });
    // Long towed: the station now flies under its own thrusters (known here),
    // and the tug that once towed it stays where it is.
    const towed: StationMove = { ...tow, departAt: now - 50_000, arriveAt: now - 40_000, bookedAt: now - 50_000 };
    const known = new Y.Doc();
    known.getMap('stationMoves').set(`move:2:${transit.departAt}:${STATION}`, transit);
    bindStationMoveDoc(known);
    try {
      expect(dockAt(bookedRoom(towed), TUG, now).wrote).toBe(true);
    } finally {
      bindStationMoveDoc(new Y.Doc());
    }
  });
});

describe('applyFarDockRequest — UNDOCK from a room between planets', () => {
  const now = Date.now();
  /** Under way from Sovereign to Aris, booked from the berth's own room. */
  const transit: StationMove = {
    stationId: 'home', welcomeRoomId: STATION, fromPlanetId: 'planet-sovereign', fromSlot: 1,
    toPlanetId: 'planet-aris', toSlot: 2, departAt: now - 1000, arriveAt: now + 3_600_000,
    mode: 'thrusters', bookedAt: now - 2000, fuel: 1, fuelDrawn: 1,
  };
  /** The berth's room: d:bay docked to the ship at 100, and the move booked there. */
  const movingRoom = (): Y.Doc => {
    const doc = stationDoc();
    doc.getMap('stationMoves').set(`move:1:${transit.departAt}:${STATION}`, transit);
    return doc;
  };
  const undockAt = (doc: Y.Doc, undockedAt: number, onlyDockedAt?: number, at = now, room = STATION) => applyFarDockRequest(
    doc,
    {
      kind: 'undock', farAddress: seedFor(room), farDoor: 'd:bay', nearDoorId: near.doorId, undockedAt,
      ...(onlyDockedAt !== undefined ? { onlyDockedAt } : {}),
    },
    near,
    room,
    at,
  );
  /** A journey that arrived an hour ago, and the pin its arrival wrote. */
  const journey: StationMove = { ...transit, departAt: now - 7_200_000, arriveAt: now - 3_600_000, bookedAt: now - 7_300_000 };
  const pinOf = (m: StationMove): StationMove => ({
    ...m, fromPlanetId: m.toPlanetId, fromSlot: m.toSlot, departAt: m.arriveAt, arriveAt: m.arriveAt + 1,
    mode: 'thrusters', tugRoomId: undefined, bookedAt: m.arriveAt + 5, settles: m, fuel: 0, fuelDrawn: 0,
  });
  /** The berth's room: d:bay docked to the ship at 100, and only these moves' records there. */
  const roomWith = (...moves: StationMove[]): Y.Doc => {
    const doc = stationDoc();
    for (const m of moves) doc.getMap('stationMoves').set(`move:1:${m.departAt}:${m.welcomeRoomId}`, m);
    return doc;
  };

  it('holds the dock while the berth\'s own room has its station in transit — a move this install never heard of — and writes nothing', () => {
    const doc = movingRoom();
    const before = Y.encodeStateVector(doc);
    expect(undockAt(doc, now)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(true);
  });

  it('judges a release by its own stamp: one made before the station left still lands, however late', () => {
    expect(undockAt(movingRoom(), transit.departAt - 1).wrote).toBe(true);
    expect(undockAt(movingRoom(), transit.arriveAt, undefined, transit.arriveAt).wrote).toBe(true);
  });

  it('never judges a release later than it lands: one stamped past the arrival is held while the station is between planets', () => {
    const stamp = transit.arriveAt + 60_000;
    const doc = movingRoom();
    const before = Y.encodeStateVector(doc);
    expect(undockAt(doc, stamp)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    // Landing once the station has arrived, it goes, and keeps its own stamp.
    const arrived = movingRoom();
    expect(undockAt(arrived, stamp, undefined, transit.arriveAt).wrote).toBe(true);
    const rec = readAllDoorsFrom(arrived).get('d:bay');
    expect(rec && !rec.paired && rec.dock?.undockedAt).toBe(stamp);
  });

  it('judges a release made during a journey by that journey when its room holds only the arrival\'s pin', () => {
    const mid = Math.floor((journey.departAt + journey.arriveAt) / 2);
    const doc = roomWith(pinOf(journey));
    const before = Y.encodeStateVector(doc);
    expect(undockAt(doc, mid)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(undockAt(roomWith(pinOf(journey)), journey.departAt - 1).wrote).toBe(true);
    expect(undockAt(roomWith(pinOf(journey)), journey.arriveAt).wrote).toBe(true);
    // A tug's room by the pin of the tow it flew: its docks were held all
    // the tow long…
    const TUG = 'tug-room';
    const tow: StationMove = { ...journey, mode: 'tug', tugRoomId: TUG };
    expect(undockAt(roomWith(pinOf(tow)), mid, undefined, now, TUG).result).toEqual({ ok: false, reason: 'moving' });
    expect(undockAt(roomWith(pinOf(tow)), tow.arriveAt, undefined, now, TUG).wrote).toBe(true);
    // …but a tow's cancel says it never flew.
    const cancel: StationMove = {
      ...tow, toPlanetId: tow.fromPlanetId, toSlot: tow.fromSlot, departAt: tow.departAt + 1, arriveAt: tow.departAt + 2,
      mode: 'thrusters', tugRoomId: undefined, fuel: 0, fuelDrawn: 0, settles: tow,
    };
    expect(undockAt(roomWith(cancel), mid, undefined, now, TUG).wrote).toBe(true);
    expect(undockAt(roomWith(cancel), mid).wrote).toBe(true);
  });

  it('never holds the take-back of a DOCK this client did not complete', () => {
    const doc = movingRoom();
    expect(undockAt(doc, now, 100).wrote).toBe(true);
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(false);
  });
});

describe('applyFarDockRequest — a legacy berth\'s release', () => {
  const now = Date.now();
  /** Under way from Sovereign to Aris, booked from the berth's own room. */
  const transit: StationMove = {
    stationId: 'home', welcomeRoomId: STATION, fromPlanetId: 'planet-sovereign', fromSlot: 1,
    toPlanetId: 'planet-aris', toSlot: 2, departAt: now - 1000, arriveAt: now + 3_600_000,
    mode: 'thrusters', bookedAt: now - 2000, fuel: 1, fuelDrawn: 1,
  };
  /** The berth's room: d:bay paired to the ship, and these moves booked there. */
  const room = (...moves: StationMove[]): Y.Doc => {
    const doc = stationDoc();
    for (const m of moves) doc.getMap('stationMoves').set(`move:1:${m.departAt}:${STATION}`, m);
    return doc;
  };
  const releaseAt = (doc: Y.Doc, undockedAt: number, at = now) => applyFarDockRequest(
    doc,
    { kind: 'release', farAddress: seedFor(STATION), nearDoorId: near.doorId, undockedAt },
    near,
    STATION,
    at,
  );

  it('answers moving while the berth\'s own room has its station between planets — a move this install never heard of — and writes nothing', () => {
    const doc = room(transit);
    const before = Y.encodeStateVector(doc);
    expect(releaseAt(doc, now)).toEqual({ result: { ok: false, reason: 'moving' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it('lets this end go otherwise, and writes nothing: the far end is not its to change', () => {
    const doc = room();
    const before = Y.encodeStateVector(doc);
    expect(releaseAt(doc, now)).toEqual({ result: { ok: true, detail: 'nothing-to-undo' }, wrote: false });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(readAllDoorsFrom(doc).get('d:bay')?.paired).toBe(true);
  });

  it('judges a release by its own stamp, as an UNDOCK, never later than it lands', () => {
    expect(releaseAt(room(transit), transit.departAt - 1).result.ok).toBe(true);
    expect(releaseAt(room(transit), transit.arriveAt, transit.arriveAt).result.ok).toBe(true);
    // Stamped past the arrival, it is held while the station is still between planets.
    expect(releaseAt(room(transit), transit.arriveAt + 60_000).result).toEqual({ ok: false, reason: 'moving' });
    expect(releaseAt(room(transit), transit.arriveAt + 60_000, transit.arriveAt).result.ok).toBe(true);
  });

  it('judges a release made during a journey by that journey when its room holds only the arrival\'s pin', () => {
    const journey: StationMove = { ...transit, departAt: now - 7_200_000, arriveAt: now - 3_600_000, bookedAt: now - 7_300_000 };
    const pin: StationMove = {
      ...journey, fromPlanetId: journey.toPlanetId, fromSlot: journey.toSlot, departAt: journey.arriveAt, arriveAt: journey.arriveAt + 1,
      bookedAt: journey.arriveAt + 5, settles: journey, fuel: 0, fuelDrawn: 0,
    };
    const mid = Math.floor((journey.departAt + journey.arriveAt) / 2);
    expect(releaseAt(room(pin), mid).result).toEqual({ ok: false, reason: 'moving' });
    expect(releaseAt(room(pin), journey.departAt - 1).result.ok).toBe(true);
    expect(releaseAt(room(pin), journey.arriveAt).result.ok).toBe(true);
  });
});

describe('berthAfterSettle — two modules claiming one berth', () => {
  const other: NearEnd = {
    roomId: 'module-other', address: seedFor('module-other'), doorId: 'd:otherport', wall: 'x+', lateral: 0,
  };
  const dockReq = (nearDoorId: string, dockedAt: number) => ({
    kind: 'dock' as const, farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId, dockedAt,
  });

  it('the CRDT keeps exactly one of two concurrent claims — and only its writer has docked', () => {
    // A free berth on a port, replicated to two clients' sessions.
    const base = stationDoc();
    base.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 200 }));
    const a = new Y.Doc();
    const b = new Y.Doc();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(base));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(base));
    // Both read it free, both write, both would be acknowledged.
    expect(applyFarDockRequest(a, dockReq(near.doorId, 300), near).wrote).toBe(true);
    expect(applyFarDockRequest(b, dockReq(other.doorId, 301), other).wrote).toBe(true);
    // The settle window: each replica receives the other's claim.
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(readDoorFrom(a, 'd:bay')).toEqual(readDoorFrom(b, 'd:bay')); // one berth, one answer
    const aOut = berthAfterSettle(a, dockReq(near.doorId, 300), near);
    const bOut = berthAfterSettle(b, dockReq(other.doorId, 301), other);
    expect([aOut, bOut].filter((o) => o === null)).toHaveLength(1);
    expect([aOut, bOut].find((o) => o !== null)).toEqual({ ok: false, reason: 'occupied' });
  });

  it('the same port claimed twice at once: only the claim the CRDT kept — its stamp too — has docked', () => {
    const doc = stationDoc(); // d:bay holds this port's dock, stamped 100
    expect(berthAfterSettle(doc, dockReq(near.doorId, 300), near)).toEqual({
      ok: false, reason: 'superseded', stamp: 100,
    });
    expect(berthAfterSettle(doc, dockReq(near.doorId, 100), near)).toBeNull();
  });

  it('a berth closed under the claim reports closed', () => {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP)));
    doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: false });
    expect(berthAfterSettle(doc, dockReq(near.doorId, 300), near)).toEqual({ ok: false, reason: 'closed' });
  });
});

describe('DOCK pressed at both ends at once', () => {
  it('neither end keeps a crossed stamp: each finds the other\'s claim on its port and takes its own far write back', () => {
    // The ship's d:shipport and the station's d:bay were undocked at 200;
    // both ends remember the berth.
    const station = stationDoc();
    station.getMap('doors').set(
      'd:bay',
      buildDoorTombstone(seedFor(SHIP), { farDoor: near.doorId, farWall: 'x-', farLateral: 0, undockedAt: 200 }),
    );
    const ship = new Y.Doc();
    ship.getMap('doorLayout').set(near.doorId, { id: near.doorId, wall: 'x-', lateral: 0, placed: true });
    ship.getMap('doorPolicy').set(near.doorId, { passage: 'public', construction: 'owner', adapter: true });
    ship.getMap('doors').set(
      near.doorId,
      buildDoorTombstone(seedFor(STATION), { farDoor: 'd:bay', farWall: 'y+', farLateral: 0, undockedAt: 200 }),
    );
    const bayEnd: NearEnd = { roomId: STATION, address: seedFor(STATION), doorId: 'd:bay', wall: 'y+', lateral: 0 };
    // Both press DOCK: each far write lands on the OTHER end's door.
    const shipDock = {
      kind: 'dock' as const, farAddress: seedFor(STATION), farDoor: 'd:bay', nearDoorId: near.doorId,
      dockedAt: 300, replacesUndockedAt: 200,
    };
    const bayDock = {
      kind: 'dock' as const, farAddress: seedFor(SHIP), farDoor: near.doorId, nearDoorId: 'd:bay',
      dockedAt: 301, replacesUndockedAt: 200,
    };
    expect(applyFarDockRequest(station, shipDock, near).wrote).toBe(true);
    expect(applyFarDockRequest(ship, bayDock, bayEnd).wrote).toBe(true);
    // Left like this, the two ends would hold two different stamps…
    expect([readDoorFrom(ship, near.doorId), readDoorFrom(station, 'd:bay')].map((r) => r?.paired && r.dockedAt))
      .toEqual([301, 300]);
    // …so neither DOCK counts the dock on its own port as its own…
    const port = (doc: Y.Doc, id: string) => classifyDockPort(readDoorFrom(doc, id));
    expect(holdsOurRedock(port(ship, near.doorId), { roomId: STATION, farDoor: 'd:bay' }, 300)).toBe(false);
    expect(holdsOurRedock(port(station, 'd:bay'), { roomId: SHIP, farDoor: near.doorId }, 301)).toBe(false);
    // …and each takes back exactly its own far write.
    const takeBack = (doc: Y.Doc, req: typeof shipDock, end: NearEnd) => applyFarDockRequest(
      doc,
      {
        kind: 'undock', farAddress: req.farAddress, farDoor: req.farDoor, nearDoorId: req.nearDoorId,
        undockedAt: req.dockedAt + 1, onlyDockedAt: req.dockedAt,
      },
      end,
    );
    expect(takeBack(station, shipDock, near).wrote).toBe(true);
    expect(takeBack(ship, bayDock, bayEnd).wrote).toBe(true);
    // Both ends are undocked again, still remembering each other: one DOCK re-makes it.
    const shipPort = port(ship, near.doorId);
    const bayPort = port(station, 'd:bay');
    expect(shipPort.kind === 'undocked' && shipPort.memory.farDoor).toBe('d:bay');
    expect(bayPort.kind === 'undocked' && bayPort.memory.farDoor).toBe(near.doorId);
  });
});

describe('writeFarDock — a dock between two doors of ONE module', () => {
  const boot = { roomId: SHIP, wtUrl: '', certHashesB64: [] };
  const nearA: NearEnd = { roomId: SHIP, address: seedFor(SHIP), doorId: 'd:a', wall: 'x-', lateral: 0 };

  /** The ship: two port doors docked to each other. */
  function shipDoc(): Y.Doc {
    const doc = new Y.Doc();
    doc.getMap('doorLayout').set('d:a', { id: 'd:a', wall: 'x-', lateral: 0, placed: true });
    doc.getMap('doorLayout').set('d:b', { id: 'd:b', wall: 'x+', lateral: 0, placed: true });
    for (const id of ['d:a', 'd:b']) {
      doc.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', adapter: true });
    }
    const dock = (farDoor: string) =>
      buildDoorPairing(seedFor(SHIP), { segments: dockChain(), farDoor, transient: true, dockedAt: 100 });
    doc.getMap('doors').set('d:a', dock('d:b'));
    doc.getMap('doors').set('d:b', dock('d:a'));
    return doc;
  }

  it('writes the OTHER door in the bound doc — UNDOCK and DOCK alike', async () => {
    vi.useFakeTimers();
    try {
      const ship = shipDoc();
      initFarDoorWrite({
        decode: () => boot,
        resolve: async (b) => b,
        hostedHere: () => true,
        activeRoomDoc: (roomId) => (roomId === SHIP ? ship : null),
      });
      // UNDOCK at d:a (its own tombstone is the caller's): d:b lets go too.
      ship.getMap('doors').set('d:a', buildDoorTombstone(seedFor(SHIP), { farDoor: 'd:b', undockedAt: 101 }));
      expect(
        await writeFarDock(
          { kind: 'undock', farAddress: seedFor(SHIP), farDoor: 'd:b', nearDoorId: 'd:a', undockedAt: 101 },
          nearA,
        ),
      ).toEqual({ ok: true, detail: 'written' });
      expect(readDoorFrom(ship, 'd:b')).toEqual(
        buildDoorTombstone(seedFor(SHIP), { farDoor: 'd:a', farWall: 'x-', farLateral: 0, undockedAt: 101 }),
      );
      // DOCK again from d:a: d:b is re-made in the same doc, once it settles.
      const docking = writeFarDock(
        { kind: 'dock', farAddress: seedFor(SHIP), farDoor: 'd:b', nearDoorId: 'd:a', dockedAt: 102 },
        nearA,
      );
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await docking).toEqual({ ok: true, detail: 'written' });
      expect(readDoorFrom(ship, 'd:b')).toMatchObject({ paired: true, farDoor: 'd:a', dockedAt: 102 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a same-room DOCK settles too — of two doors re-docked to one at once, only the kept claim holds', async () => {
    vi.useFakeTimers();
    try {
      // A third port d:c; d:a ↔ d:b undocked, so d:b is a free berth.
      const base = shipDoc();
      base.getMap('doorLayout').set('d:c', { id: 'd:c', wall: 'y+', lateral: 0, placed: true });
      base.getMap('doorPolicy').set('d:c', { passage: 'public', construction: 'owner', adapter: true });
      base.getMap('doors').set('d:a', buildDoorTombstone(seedFor(SHIP), { farDoor: 'd:b', undockedAt: 150 }));
      base.getMap('doors').set('d:b', buildDoorTombstone(seedFor(SHIP), { farDoor: 'd:a', undockedAt: 150 }));
      const a = new Y.Doc();
      const b = new Y.Doc();
      Y.applyUpdate(a, Y.encodeStateAsUpdate(base));
      Y.applyUpdate(b, Y.encodeStateAsUpdate(base));
      initFarDoorWrite({
        decode: () => boot,
        resolve: async (x) => x,
        hostedHere: () => true,
        activeRoomDoc: (roomId) => (roomId === SHIP ? a : null),
      });
      // This client re-docks d:a → d:b …
      const mine = writeFarDock(
        { kind: 'dock', farAddress: seedFor(SHIP), farDoor: 'd:b', nearDoorId: 'd:a', dockedAt: 300 },
        nearA,
      );
      await vi.advanceTimersByTimeAsync(0); // its claim is written
      // … while another client, on its own replica, docks d:c → d:b.
      const nearC: NearEnd = { roomId: SHIP, address: seedFor(SHIP), doorId: 'd:c', wall: 'y+', lateral: 0 };
      expect(
        applyFarDockRequest(
          b,
          { kind: 'dock', farAddress: seedFor(SHIP), farDoor: 'd:b', nearDoorId: 'd:c', dockedAt: 301 },
          nearC,
        ).wrote,
      ).toBe(true);
      // The settle window: the replicas exchange their claims.
      Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
      await vi.advanceTimersByTimeAsync(2_000);
      const out = await mine;
      const kept = readDoorFrom(a, 'd:b');
      expect(kept).toEqual(readDoorFrom(b, 'd:b')); // one berth, one answer
      const ours = kept?.paired === true && kept.farDoor === 'd:a';
      expect(out).toEqual(ours ? { ok: true, detail: 'written' } : { ok: false, reason: 'occupied' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a first DOCK in the same module goes to another of its gates, and says which', async () => {
    vi.useFakeTimers();
    try {
      const ship = new Y.Doc();
      for (const [id, wall, gate] of [['d:a', 'x-', 1], ['d:b', 'x+', 2]] as const) {
        ship.getMap('doorLayout').set(id, { id, wall, lateral: 0, placed: true });
        ship.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', adapter: true, gate });
      }
      initFarDoorWrite({ decode: () => boot, resolve: async (b) => b, hostedHere: () => true, activeRoomDoc: () => ship });
      const docking = writeFarDock({ kind: 'dock', farAddress: seedFor(SHIP), nearDoorId: 'd:a', dockedAt: 102 }, nearA);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await docking).toEqual({ ok: true, detail: 'written', gate: { doorId: 'd:b', gate: 2, wall: 'x+', lateral: 0 } });
      expect(readDoorFrom(ship, 'd:b')).toMatchObject({ paired: true, farDoor: 'd:a', dockedAt: 102 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('says unreachable — and writes nothing — once this client stands elsewhere', async () => {
    const ship = shipDoc();
    initFarDoorWrite({ decode: () => boot, resolve: async (b) => b, hostedHere: () => true, activeRoomDoc: () => null });
    const before = Y.encodeStateVector(ship);
    expect(
      await writeFarDock(
        { kind: 'undock', farAddress: seedFor(SHIP), farDoor: 'd:b', nearDoorId: 'd:a', undockedAt: 101 },
        nearA,
      ),
    ).toEqual({ ok: false, reason: 'unreachable' });
    expect(Y.encodeStateVector(ship)).toEqual(before);
  });
});

describe('writeAndSettle — a move the far room books while the write waits', () => {
  const home = DEFAULT_STATION_RECORD.welcomeRoomId;
  const g = globalThis as { localStorage?: unknown };
  let before: unknown;
  beforeEach(() => {
    // Moves are remembered per install, in its localStorage.
    before = g.localStorage;
    const store = new Map<string, string>();
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    bindStationMoveDoc(new Y.Doc());
    installStationMoveResolver();
  });
  afterEach(() => {
    setStationMoveResolver(null);
    if (before === undefined) delete g.localStorage;
    else g.localStorage = before;
  });

  /** Home's berth room: its port free, our dock released. */
  function berthRoom(): Y.Doc {
    const doc = stationDoc();
    doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 200 }));
    return doc;
  }
  const dock = { kind: 'dock' as const, farAddress: seedFor(home), farDoor: 'd:bay', nearDoorId: near.doorId, dockedAt: 300 };
  /** A tug taking Home away from now, booked in its room. */
  function bookTow(doc: Y.Doc): StationMove {
    const now = Date.now();
    const tow: StationMove = {
      stationId: DEFAULT_STATION_RECORD.id, welcomeRoomId: home,
      fromPlanetId: DEFAULT_STATION_RECORD.planetId, fromSlot: DEFAULT_STATION_RECORD.orbitSlot,
      toPlanetId: 'planet-aris', toSlot: 2, departAt: now, arriveAt: now + 600_000,
      mode: 'tug', tugRoomId: 'tug-room', bookedAt: now, fuel: 1, fuelDrawn: 1,
    };
    doc.getMap('stationMoves').set(`move:1:${tow.departAt}:${home}`, tow);
    return tow;
  }
  const learned = (tow: StationMove) => readRememberedMoves()
    .some((m) => m.welcomeRoomId === home && m.departAt === tow.departAt && m.tugRoomId === tow.tugRoomId);

  it('learns one booked while the node acknowledges the write, though it never does', async () => {
    const doc = berthRoom();
    let tow: StationMove | null = null;
    const out = await writeAndSettle(doc, dock, near, home, async () => {
      tow = bookTow(doc);
      return false;
    });
    expect(out).toEqual({ ok: false, reason: 'unreachable', unconfirmed: true });
    expect(tow && learned(tow)).toBe(true);
    // The caller's own check (docking.ts redockPort) then holds the dock.
    expect(dockLockedByMove([home], Date.now())).toBe(true);
  });

  it('learns one booked while rival claims settle, before the dock is handed back', async () => {
    vi.useFakeTimers();
    try {
      const doc = berthRoom();
      let written = false;
      const out = writeAndSettle(doc, dock, near, home, async () => true, () => { written = true; });
      await vi.advanceTimersByTimeAsync(500);
      expect(written).toBe(true);
      expect(dockLockedByMove([home], Date.now())).toBe(false);
      const tow = bookTow(doc);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await out).toEqual({ ok: true, detail: 'written' });
      expect(learned(tow)).toBe(true);
      expect(dockLockedByMove([home], Date.now())).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('writeAndSettle — a first DOCK, whose gate the room names', () => {
  const gate = { doorId: 'd:bay', gate: 4, wall: 'y+', lateral: 0 };
  const dock = { kind: 'dock' as const, farAddress: seedFor(STATION), nearDoorId: near.doorId, dockedAt: 300 };
  const bay = (): Y.Doc => {
    const doc = new Y.Doc();
    doc.getMap('doorLayout').set('d:bay', { id: 'd:bay', wall: 'y+', lateral: 0, placed: true });
    doc.getMap('doorPolicy').set('d:bay', { passage: 'public', construction: 'owner', adapter: true, gate: 4 });
    return doc;
  };

  it('names it with a write nobody acknowledged, so that one can be taken back', async () => {
    const written: unknown[] = [];
    const out = await writeAndSettle(bay(), dock, near, STATION, async () => false, (r) => { written.push(r); });
    expect(out).toEqual({ ok: false, reason: 'unreachable', unconfirmed: true, gate });
    expect(written).toEqual([{ ok: true, detail: 'written', gate }]);
    // Nothing written, nothing to tell.
    const none: unknown[] = [];
    await writeAndSettle(new Y.Doc(), dock, near, STATION, async () => true, (r) => { none.push(r); });
    expect(none).toEqual([]);
  });

  it('names it with a claim that won, and with one that lost it to another ship', async () => {
    vi.useFakeTimers();
    try {
      const doc = bay();
      const won = writeAndSettle(doc, dock, near, STATION, async () => true);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await won).toEqual({ ok: true, detail: 'written', gate });

      const contested = bay();
      const lost = writeAndSettle(contested, dock, near, STATION, async () => true);
      await vi.advanceTimersByTimeAsync(0);
      contested.getMap('doors').set('d:bay', buildDoorPairing(seedFor('module-rival'), { segments: dockChain(), farDoor: 'nose', transient: true, dockedAt: 301 }));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await lost).toEqual({ ok: false, reason: 'occupied', gate });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('underWriteDeadline — the far session\'s overall deadline', () => {
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  it('ends a session that never began its write — and refuses that write should the session wake', async () => {
    vi.useFakeTimers();
    try {
      let claimed: boolean | null = null;
      const out = underWriteDeadline(
        async (mayWrite) => {
          await sleep(70_000); // wedged past the deadline, before its write
          claimed = mayWrite();
          return 'written';
        },
        60_000,
        () => 'unreachable',
      );
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(out).resolves.toBe('unreachable');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(claimed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('once the write has begun, waits for its outcome — never unreachable over a write that may still land', async () => {
    vi.useFakeTimers();
    try {
      let settled: string | null = null;
      const out = underWriteDeadline(
        async (mayWrite) => {
          await sleep(59_000);
          if (!mayWrite()) return 'refused';
          await sleep(6_000); // the acknowledgment and the settle run past the deadline
          return 'written';
        },
        60_000,
        () => 'unreachable',
      );
      void out.then((v) => {
        settled = v;
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(settled).toBeNull(); // the deadline passed without cutting the write short
      await vi.advanceTimersByTimeAsync(5_000);
      expect(settled).toBe('written');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('roomStateReady — whose copy of the far room counts', () => {
  it('a room hosted here: the owner + name on our node will do', () => {
    expect(roomStateReady({ linkedSynced: false, hasOwnerAndName: true, hostedHere: true })).toBe(true);
    expect(roomStateReady({ linkedSynced: false, hasOwnerAndName: false, hostedHere: true })).toBe(false);
  });

  it('a room hosted elsewhere: only a fresh answer from its live host — never the cached copy', () => {
    expect(roomStateReady({ linkedSynced: false, hasOwnerAndName: true, hostedHere: false })).toBe(false);
    expect(roomStateReady({ linkedSynced: true, hasOwnerAndName: false, hostedHere: false })).toBe(true);
  });
});

// ── YjsSync.confirmOwnWrites against an in-memory node ───────────────────────

/** Minimal y-sync framing, mirroring YjsSync's own (varuint type, subtype,
 *  length, bytes) inside a JSON envelope behind a u32 LE length prefix. */
function readVarUint(buf: Uint8Array, at: { i: number }): number {
  let value = 0;
  let shift = 0;
  while (at.i < buf.length) {
    const b = buf[at.i++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return value;
}
function varUint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** What `doc` holds past `sv`, without what it keeps back for want of
 *  something earlier: the node's library (yrs encode_diff) leaves that out. */
function diffOf(doc: Y.Doc, sv: Uint8Array): Uint8Array {
  const { pendingStructs, pendingDs } = doc.store;
  Object.assign(doc.store, { pendingStructs: null, pendingDs: null });
  try {
    return Y.encodeStateAsUpdate(doc, sv);
  } finally {
    Object.assign(doc.store, { pendingStructs, pendingDs });
  }
}

/** A node holding `nodeDoc`: applies Updates (unless `dropUpdates`), answers
 *  every SyncStep1 with a SyncStep2 from its replica, in stream order. With
 *  `wedge.on`, every write from then on never completes (a stuck transport).
 *  With `player`, another player's game hears what the node does and answers
 *  first, under its own key: Yjs tells what that game keeps back too. */
function fakeNode(nodeDoc: Y.Doc, opts: { dropUpdates?: boolean; wedge?: { on: boolean }; player?: Y.Doc } = {}) {
  let toClient!: ReadableStreamDefaultController<Uint8Array>;
  const readable = new ReadableStream<Uint8Array>({ start: (c) => { toClient = c; } });
  let pending = new Uint8Array(0);
  const reply = (subtype: number, data: Uint8Array, author?: string) => {
    const payload = new Uint8Array([...varUint(0), ...varUint(subtype), ...varUint(data.length), ...data]);
    const json = new TextEncoder().encode(JSON.stringify({ v: 1, room: 'r', kind: 'ysync', seq: 0, author, payload: b64(payload) }));
    const frame = new Uint8Array(4 + json.length);
    new DataView(frame.buffer).setUint32(0, json.length, true);
    frame.set(json, 4);
    toClient.enqueue(frame);
  };
  const writable = new WritableStream<Uint8Array>({
    write: (chunk) => {
      if (opts.wedge?.on) return new Promise<void>(() => {});
      const merged = new Uint8Array(pending.length + chunk.length);
      merged.set(pending);
      merged.set(chunk, pending.length);
      pending = merged;
      while (pending.length >= 4) {
        const len = new DataView(pending.buffer, pending.byteOffset, 4).getUint32(0, true);
        if (pending.length < 4 + len) break;
        const env = JSON.parse(new TextDecoder().decode(pending.subarray(4, 4 + len)));
        pending = pending.subarray(4 + len);
        const msg = unb64(env.payload);
        const at = { i: 0 };
        readVarUint(msg, at); // type
        const subtype = readVarUint(msg, at);
        const dlen = readVarUint(msg, at);
        const data = msg.subarray(at.i, at.i + dlen);
        if (subtype === 0) {
          if (opts.player) reply(1, Y.encodeStateAsUpdate(opts.player, data), b64(new Uint8Array(32).fill(7)));
          reply(1, diffOf(nodeDoc, data));
        } else if (!opts.dropUpdates) {
          for (const doc of [nodeDoc, opts.player]) if (doc) Y.applyUpdate(doc, data);
        }
      }
    },
  });
  return { readable, writable };
}

describe('YjsSync.confirmOwnWrites — the far write\'s acknowledgment', () => {
  const connected = async (nodeDoc: Y.Doc, opts?: Parameters<typeof fakeNode>[1]) => {
    // bootRecord supplied, so the envelope builder never reaches for `window`.
    const sync = new YjsSync({ roomId: 'r', channel: fakeNode(nodeDoc, opts), bootRecord: () => ({}) });
    await sync.start();
    await sync.whenServerSynced;
    return sync;
  };

  it('resolves true once the node has APPLIED our write', async () => {
    const nodeDoc = stationDoc();
    const sync = await connected(nodeDoc);
    expect(readAllDoorsFrom(sync.doc).get('d:bay')?.paired).toBe(true); // real state first
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 1 }));
    expect(await sync.confirmOwnWrites(since, 2000)).toBe(true);
    expect(readAllDoorsFrom(nodeDoc).get('d:bay')?.paired).toBe(false);
    await sync.stop();
  });

  it('asks for all that it wrote so far where nobody says since when', async () => {
    for (const dropUpdates of [false, true]) {
      const sync = await connected(stationDoc(), { dropUpdates });
      sync.doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 1 }));
      expect(await sync.confirmOwnWrites(undefined, dropUpdates ? 150 : 2000)).toBe(!dropUpdates);
      await sync.stop();
    }
  });

  it('times out false when the node never applies it', async () => {
    const nodeDoc = stationDoc();
    const sync = await connected(nodeDoc, { dropUpdates: true });
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 1 }));
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    expect(readAllDoorsFrom(nodeDoc).get('d:bay')?.paired).toBe(true);
    await sync.stop();
  });

  it('knows a write that only deletes, once the node has it', async () => {
    const nodeDoc = stationDoc();
    // More was deleted there before: another player's asks, come and gone.
    const asks = nodeDoc.getMap('dockAsks');
    for (const key of ['a', 'b', 'c']) asks.set(key, key);
    asks.delete('b');
    const sync = await connected(nodeDoc);
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('dockAsks').delete('a');
    expect(Y.encodeStateVector(sync.doc)).toEqual(since); // a delete makes no struct
    expect(await sync.confirmOwnWrites(since, 2000)).toBe(true);
    expect([...asks.keys()]).toEqual(['c']);
    await sync.stop();
  });

  it('times out false while the node still has what was deleted', async () => {
    const nodeDoc = stationDoc();
    const sync = await connected(nodeDoc, { dropUpdates: true });
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('doors').delete('d:bay');
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    expect(nodeDoc.getMap('doors').has('d:bay')).toBe(true);
    await sync.stop();
  });

  it('does not take a change that was lost for made, tried again or written on top of', async () => {
    for (const player of [undefined, new Y.Doc()]) {
      const nodeDoc = stationDoc();
      const node = { dropUpdates: true, player };
      const sync = await connected(nodeDoc, node);
      const asks = sync.doc.getMap('dockAsks');
      let since = Y.encodeStateVector(sync.doc);
      asks.set('a', 'asked');
      expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
      node.dropUpdates = false;
      // Tried again, it finds the ask made here, and writes nothing.
      since = Y.encodeStateVector(sync.doc);
      expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
      // The node gets what comes next, and keeps it back for want of the first.
      asks.set('b', 'asked');
      expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
      expect(nodeDoc.getMap('dockAsks').size).toBe(0);
      // The first gets there after all: so have both.
      Y.applyUpdate(nodeDoc, Y.encodeStateAsUpdate(sync.doc));
      expect(await sync.confirmOwnWrites(since, 2000)).toBe(true);
      await sync.stop();
    }
  });

  it('does not take a delete that was lost for made once something else got there', async () => {
    const nodeDoc = stationDoc();
    const node = { dropUpdates: true };
    const sync = await connected(nodeDoc, node);
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('doors').delete('d:bay');
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    node.dropUpdates = false;
    sync.doc.getMap('dockAsks').set('a', 'asked');
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    expect(nodeDoc.getMap('dockAsks').has('a')).toBe(true);
    expect(nodeDoc.getMap('doors').has('d:bay')).toBe(true);
    Y.applyUpdate(nodeDoc, Y.encodeStateAsUpdate(sync.doc));
    expect(await sync.confirmOwnWrites(since, 2000)).toBe(true);
    await sync.stop();
  });

  it('asks for what these others wrote as well, all that is known of it here', async () => {
    const nodeDoc = stationDoc();
    const sync = await connected(nodeDoc);
    await new Promise((r) => setTimeout(r, 50)); // its opening push has gone out
    const [tab, player] = [new Y.Doc(), new Y.Doc()];
    for (const [doc, key] of [[tab, 'a'], [tab, 'b'], [player, 'c']] as const) doc.getMap('dockAsks').set(key, 'asked');
    // The node has the first half of what another tab wrote; here is all of it, and of a player.
    Y.applyUpdate(nodeDoc, Y.encodeStateAsUpdate(tab));
    tab.getMap('dockAsks').set('d', 'asked');
    for (const doc of [tab, player]) Y.applyUpdate(sync.doc, Y.encodeStateAsUpdate(doc), 'server-origin');
    sync.doc.getMap('dockAsks').set('mine', 'asked');
    expect(await sync.confirmOwnWrites(undefined, 2000)).toBe(true);
    expect(await sync.confirmOwnWrites(undefined, 150, [tab.clientID])).toBe(false);
    Y.applyUpdate(nodeDoc, Y.encodeStateAsUpdate(tab));
    // One that wrote nothing is no trouble, and to ask for oneself is nothing new.
    for (const others of [[tab.clientID], [sync.doc.clientID, tab.clientID, 12345]]) expect(await sync.confirmOwnWrites(undefined, 2000, others)).toBe(true);
    expect(await sync.confirmOwnWrites(undefined, 150, [tab.clientID, player.clientID])).toBe(false);
    await sync.stop();
  });

  it('asks again where the node was behind another player\'s change, whatever a game behind it too says', async () => {
    const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const answer of [undefined, 'answered']) {
      const nodeDoc = stationDoc();
      const sync = await connected(nodeDoc, { player: new Y.Doc() });
      await later(50); // its opening push has gone out
      const peer = new Y.Doc();
      peer.getMap('dockAsks').set('a', 'asked');
      const theirs = Y.encodeStateAsUpdate(peer);
      // Their ask is here before anyone else has it, and is taken back or
      // written over here.
      Y.applyUpdate(sync.doc, theirs, 'server-origin');
      const since = Y.encodeStateVector(sync.doc);
      const asks = sync.doc.getMap('dockAsks');
      if (answer) asks.set('a', answer);
      else asks.delete('a');
      let known = false;
      const sent = sync.confirmOwnWrites(since, 4000).then((ok) => (known = ok));
      await later(100);
      expect(known).toBe(false);
      Y.applyUpdate(nodeDoc, theirs);
      expect(await sent).toBe(true);
      expect(nodeDoc.getMap('dockAsks').get('a')).toBe(answer);
      await sync.stop();
    }
  });

  it('answers at once where nothing had to be written, as long as the node does', async () => {
    const wedge = { on: false };
    const sync = await connected(stationDoc(), { wedge });
    const since = Y.encodeStateVector(sync.doc);
    expect(await sync.confirmOwnWrites(since, 2000)).toBe(true);
    wedge.on = true;
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    void sync.stop();
  });

  it('times out false even when the write itself never leaves (the deadline covers the flush)', async () => {
    const wedge = { on: false };
    const sync = await connected(stationDoc(), { wedge });
    wedge.on = true; // from here the transport swallows every write, forever
    const since = Y.encodeStateVector(sync.doc);
    sync.doc.getMap('doors').set('d:bay', buildDoorTombstone(seedFor(SHIP), { undockedAt: 1 }));
    const started = Date.now();
    expect(await sync.confirmOwnWrites(since, 150)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    void sync.stop(); // its close waits on the wedged writes — never awaited
  });
});
