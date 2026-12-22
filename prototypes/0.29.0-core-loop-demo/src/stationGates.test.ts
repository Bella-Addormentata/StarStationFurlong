/**
 * 🛂 What the GATES page at a station's helm shows (stationGates.ts), and the
 * writer it sets a gate with (doorPolicy.writeGateAccessIn). Its screen is
 * stationGatesUI.ts.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { answerAskIn, askForGate, type AskAct } from './dockAsks';
import { applyFarDockRequest } from './farDoorWrite';
import { gateAccessIn, writeGateAccessIn, type GateAccess } from './doorPolicy';
import { buildDoorPairing } from './doorsDoc';
import { apartSteps, buildSteps, moduleBill } from './moduleSize';
import {
  accessChoices,
  changeGateIn,
  changeSaid,
  gateLines,
  gateNow,
  gatesInAll,
  shipsAsking,
  stationGateRooms,
  stationGateRows,
  type StationGateReads,
  type StationGateRow,
} from './stationGates';

const NOW = 1_800_000_000_000;
const seed = (room: string) => `ssf://room#room=${room}`;

/** A station's room: its doors, each a dock port with this gate access. */
function gateRoom(gates: Record<string, { gate?: number; access?: GateAccess; reservedFor?: string }>): Y.Doc {
  const doc = new Y.Doc();
  for (const [doorId, g] of Object.entries(gates)) {
    doc.getMap('doorLayout').set(doorId, { id: doorId, wall: 'x+', lateral: 2, placed: true });
    doc.getMap('doorPolicy').set(doorId, {
      passage: 'public', construction: 'owner', adapter: true,
      ...(g.gate !== undefined ? { gate: g.gate } : {}),
      ...(g.access && g.access !== 'open' ? { gateAccess: g.access } : {}),
      ...(g.reservedFor ? { reservedFor: g.reservedFor } : {}),
    });
  }
  return doc;
}
const docked = (doc: Y.Doc, doorId: string, room: string) => doc.getMap('doors').set(doorId, buildDoorPairing(seed(room), {
  segments: dockChain(), farDoor: 'north', transient: true, dockedAt: 100,
}));
const asks = (doc: Y.Doc, doorId: string, ship: string, shipName: string) =>
  askForGate(doc, { doorId, ship, shipName, pub: 'pub-bo', captain: 'Bo' }, NOW);

const NAMES: Record<string, string> = { hub: 'Hub', annex: 'Annex', 'module-heron': 'Heron' };
const reads = (over: Partial<StationGateReads> = {}): StationGateReads => ({
  station: null,
  here: 'hub',
  passFor: () => undefined,
  docOf: () => null,
  nameOf: (roomId) => NAMES[roomId] ?? '',
  partnerOf: () => null,
  owns: () => true,
  now: NOW,
  ...over,
});
const only = (docs: Record<string, Y.Doc>) => (roomId: string) => docs[roomId] ?? null;

describe('the station\'s gates', () => {
  const station: StationGateReads['station'] = {
    berths: [
      { address: seed('hub'), farDoor: 'east', gate: 1 },
      { address: seed('annex'), farDoor: 'east', gate: 2, occupied: true, access: 'reserved', reservedFor: 'module-heron' },
    ],
    unaddressed: [{ roomId: 'attic', farDoor: 'west', gate: 3, access: 'closed' }],
  };

  it('are the helm\'s own room\'s, read where it stands, with no pass and no list', () => {
    const hub = gateRoom({ east: { gate: 2 }, west: { gate: 1, access: 'closed' } });
    docked(hub, 'east', 'module-heron');
    const rows = stationGateRows(reads({ docOf: only({ hub }) }));
    expect(rows).toMatchObject([
      { gate: 1, doorId: 'west', module: 'Hub', here: true, live: true, access: 'closed', joined: null, rights: 'owner' },
      { gate: 2, doorId: 'east', here: true, access: 'open', joined: { roomId: 'module-heron', name: 'Heron', gangway: false }, rights: 'owner' },
    ]);
  });

  it('come from the other rooms while those are on the line, and from the list while they are not', () => {
    const hub = gateRoom({ east: { gate: 1 } });
    const annex = gateRoom({ east: { gate: 2, access: 'pass' } });
    expect(stationGateRooms(reads({ station }))).toEqual([{ roomId: 'annex', address: seed('annex') }]);

    // Not on the line: as the list has it, to look at only.
    const partnerOf = (roomId: string, doorId: string) =>
      (roomId === 'annex' && doorId === 'east' ? { roomId: 'module-heron', gangway: false } : null);
    expect(stationGateRows(reads({ station, docOf: only({ hub }), partnerOf }))).toMatchObject([
      { gate: 1, live: true, rights: 'owner' },
      { gate: 2, module: 'Annex', live: false, reachable: true, rights: 'no-line', access: 'reserved', reservedFor: { name: 'Heron' }, joined: { name: 'Heron' } },
      { gate: 3, module: 'A module', live: false, reachable: false, rights: 'no-line', access: 'closed', joined: null },
    ]);

    // On the line, its own room says what is so now.
    expect(stationGateRows(reads({ station, docOf: only({ hub, annex }) }))[1])
      .toMatchObject({ gate: 2, live: true, here: false, rights: 'owner', access: 'pass', joined: null });
  });

  it('are another player\'s to set where another player owns the module', () => {
    const docs = { hub: gateRoom({ east: { gate: 1 } }), annex: gateRoom({ east: { gate: 2 } }) };
    const rows = stationGateRows(reads({ station, docOf: only(docs), owns: (roomId) => roomId === 'hub' }));
    expect(rows.map((r) => r.rights)).toEqual(['owner', 'not-yours', 'no-line']);
  });

  it('list who asks and who is cleared, only where the gate docks ships by permission', () => {
    const hub = gateRoom({ east: { gate: 1, access: 'pass' }, west: { gate: 2 } });
    asks(hub, 'east', 'module-kite', 'Kite');
    asks(hub, 'east', 'module-wren', 'Wren');
    answerAskIn(hub, 'east', 'module-wren', 'cleared', NOW);
    asks(hub, 'east', 'module-crow', 'Crow');
    answerAskIn(hub, 'east', 'module-crow', 'refused', NOW);
    asks(hub, 'west', 'module-kite', 'Kite');
    const rows = stationGateRows(reads({ docOf: only({ hub }) }));
    expect(rows[0].asks.map((a) => [a.text, a.acts])).toEqual([
      ['Kite (Bo) asks to dock', ['clear', 'refuse']],
      ['Wren may dock for another 24 h', ['revoke']],
    ]);
    expect(rows[1].asks).toEqual([]);
    // One waits for an answer; the one at the open gate need not ask.
    expect(shipsAsking(hub, NOW)).toBe(1);
    writeGateAccessIn(hub, 'east', 'closed');
    expect(shipsAsking(hub, NOW)).toBe(0);
  });

  it('call a ship this game never met by the name it asked with', () => {
    const hub = gateRoom({ east: { gate: 1, access: 'reserved', reservedFor: 'module-kite' } });
    asks(hub, 'east', 'module-kite', 'Kite');
    docked(hub, 'east', 'module-kite');
    // The list knows nothing of it, or has its room id for a name.
    for (const nameOf of [() => '', (roomId: string) => roomId]) {
      expect(stationGateRows(reads({ docOf: only({ hub }), nameOf }))[0])
        .toMatchObject({ joined: { name: 'Kite' }, reservedFor: { name: 'Kite' } });
    }
    expect(stationGateRows(reads({ docOf: only({ hub }), nameOf: () => 'Kestrel' }))[0]).toMatchObject({ joined: { name: 'Kestrel' } });
    const other = gateRoom({ east: { gate: 1 } });
    docked(other, 'east', 'module-swift');
    expect(stationGateRows(reads({ docOf: only({ hub: other }), nameOf: (roomId) => roomId }))[0]).toMatchObject({ joined: { name: 'module-swift' } });
  });

  it('tell a gangway on a port door from a dock', () => {
    const hub = gateRoom({ east: { gate: 1 } });
    hub.getMap('doors').set('east', buildDoorPairing(seed('annex'), {}));
    const [row] = stationGateRows(reads({ docOf: only({ hub }) }));
    expect(row.joined).toEqual({ roomId: 'annex', name: 'Annex', gangway: true });
    expect(gateNow(row)).toBe('Joined to Annex by a gangway');

    // Its other end, off the line: by what the list last knew of that door.
    const far = (gangway: boolean) => stationGateRows(reads({
      station: { berths: [{ address: seed('annex'), farDoor: 'east', gate: 2, occupied: true }] },
      docOf: only({ hub }),
      partnerOf: () => ({ roomId: 'hub', gangway }),
    }))[1];
    expect(gateNow(far(true))).toBe('Joined to Hub by a gangway · Open to any ship');
    expect(gatesInAll([far(true)])).toBe('1 gate · no ship docked');
    expect(far(false).joined).toEqual({ roomId: 'hub', name: 'Hub', gangway: false });
  });
});

describe('setting a gate', () => {
  const row = (over: Partial<StationGateRow> = {}): StationGateRow => ({
    key: 'hub|east', roomId: 'hub', doorId: 'east', gate: 1, module: 'Hub', here: true, live: true, reachable: true,
    joined: null, access: 'open', asks: [], rights: 'owner', ...over,
  });
  const heron = { roomId: 'module-heron', name: 'Heron', gangway: false };

  it('offers four settings, the one it has lit, and reserves only for a ship there is', () => {
    const lit = (r: StationGateRow) => accessChoices(r).filter((c) => c.on).map((c) => c.label);
    const reserve = (r: StationGateRow) => accessChoices(r).find((c) => c.access === 'reserved')!;
    expect(accessChoices(row()).map((c) => c.label)).toEqual(['OPEN', 'BY PERMISSION', 'RESERVED', 'CLOSED']);
    expect(lit(row())).toEqual(['OPEN']);
    expect(reserve(row()).enabled).toBe(false);
    expect(reserve(row({ joined: heron }))).toMatchObject({ enabled: true, reservedFor: 'module-heron', title: 'Only Heron may dock here' });
    // Reserved already, and its ship away: it stays reserved for that ship.
    const kept = row({ access: 'reserved', reservedFor: { roomId: 'module-kite', name: 'Kite' } });
    expect(lit(kept)).toEqual(['RESERVED']);
    expect(reserve(kept).reservedFor).toBe('module-kite');
    // With another ship there, pressing it gives the gate to that one.
    expect(reserve({ ...kept, joined: heron }).reservedFor).toBe('module-heron');
    // Nobody docks over a gangway, so there is no ship to reserve it for.
    expect(reserve(row({ joined: { ...heron, gangway: true } })).enabled).toBe(false);
  });

  it('says what it did, and that a docked ship stays', () => {
    const set = (r: StationGateRow, access: GateAccess) => changeSaid(r, { kind: 'access', access });
    expect(set(row(), 'open')).toBe('Gate 1 is open to any ship.');
    expect(set(row(), 'closed')).toBe('Gate 1 is closed.');
    expect(set(row({ joined: heron }), 'closed')).toBe('Gate 1 is closed. Heron stays docked until it leaves.');
    expect(set(row({ joined: heron }), 'reserved')).toBe('Gate 1 is reserved for Heron.');
  });

  it('answers a ship in the gate\'s own room, and takes a clearance back', () => {
    const doc = gateRoom({ east: { gate: 1, access: 'pass' } });
    asks(doc, 'east', 'module-kite', 'Kite');
    const act = (what: AskAct) => changeGateIn(doc, 'east', { kind: 'ask', act: what, ship: 'module-kite', shipName: 'Kite' }, NOW);
    const cleared = () => gateAccessIn(doc, 'east', undefined, 'module-kite', NOW).granted;
    expect(act('refuse')).toBe(true);
    expect(cleared()).toBe(false);
    expect(act('clear')).toBe(true);
    expect(cleared()).toBe(true);
    expect(act('revoke')).toBe(true);
    expect(cleared()).toBe(false);
    // Taken back, or never asked: nobody to answer.
    expect(act('clear')).toBe(false);
    const said = (what: AskAct) => changeSaid(row(), { kind: 'ask', act: what, ship: 'module-kite', shipName: 'Kite' });
    expect([said('clear'), said('refuse'), said('revoke')]).toEqual([
      'Kite may dock at gate 1 for a day.',
      'Kite was turned down for gate 1. It may ask again.',
      'Kite may no longer dock at gate 1, unless it asks again.',
    ]);
    expect(changeGateIn(doc, 'east', { kind: 'access', access: 'closed' }, NOW)).toBe(true);
    expect(gateAccessIn(doc, 'east').access).toBe('closed');
  });

  it('writes who may dock and nothing else of the door, in any room', () => {
    const doc = gateRoom({ east: { gate: 4 } });
    doc.getMap('doorPolicy').set('east', { passage: 'owner', oneWay: 'in', construction: 'request', adapter: true, gate: 4, autoFerry: true });
    const stored = () => doc.getMap('doorPolicy').get('east');
    const rest = { passage: 'owner', oneWay: 'in', construction: 'request', adapter: true, gate: 4, autoFerry: true };
    expect(writeGateAccessIn(doc, 'east', 'pass')).toBe(true);
    expect(stored()).toEqual({ ...rest, gateAccess: 'pass' });
    expect(writeGateAccessIn(doc, 'east', 'reserved', 'module-heron')).toBe(true);
    expect(stored()).toEqual({ ...rest, gateAccess: 'reserved', reservedFor: 'module-heron' });
    // Another setting drops the reservation with it.
    expect(writeGateAccessIn(doc, 'east', 'closed')).toBe(true);
    expect(stored()).toEqual({ ...rest, gateAccess: 'closed' });
    expect(writeGateAccessIn(doc, 'east', 'open')).toBe(true);
    expect(stored()).toEqual(rest);
  });

  it('writes nothing for a door without a port, a door that is gone, or a reservation for nobody', () => {
    const doc = gateRoom({ east: { gate: 1 } });
    doc.getMap('doorLayout').set('west', { id: 'west', wall: 'x-', lateral: 0, placed: true });
    expect(writeGateAccessIn(doc, 'west', 'closed')).toBe(false);
    expect(writeGateAccessIn(doc, 'gone', 'closed')).toBe(false);
    expect(writeGateAccessIn(doc, 'east', 'reserved')).toBe(false);
    expect([...doc.getMap('doorPolicy').keys()]).toEqual(['east']);
    expect(gateAccessIn(doc, 'east').access).toBe('open');
    doc.destroy();
    expect(writeGateAccessIn(doc, 'east', 'closed')).toBe(false);
  });

  it('decides the next DOCK there, whoever asks', () => {
    const doc = gateRoom({ east: { gate: 1 } });
    const dock = (at: number) => applyFarDockRequest(doc, {
      kind: 'dock', farAddress: seed('hub'), farDoor: 'east', nearRoomId: 'module-kite', nearDoorId: 'north', dockedAt: at,
    }, { roomId: 'module-kite', address: seed('module-kite'), doorId: 'north' }, 'hub', NOW).result;
    writeGateAccessIn(doc, 'east', 'closed');
    expect(dock(NOW)).toMatchObject({ ok: false, reason: 'not-allowed', gateAccess: 'closed' });
    writeGateAccessIn(doc, 'east', 'open');
    expect(dock(NOW + 1)).toMatchObject({ ok: true });
  });
});

describe('what a gate says', () => {
  const rows: StationGateRow[] = stationGateRows(reads({
    docOf: only({
      hub: (() => {
        const hub = gateRoom({
          east: { gate: 1 }, west: { gate: 2, access: 'pass' }, north: { gate: 3, access: 'closed' }, south: { gate: 4 },
          'd:five': { gate: 5, access: 'reserved', reservedFor: 'module-heron' },
        });
        docked(hub, 'east', 'module-heron');
        docked(hub, 'south', 'module-stranger');
        asks(hub, 'west', 'module-kite', 'Kite');
        return hub;
      })(),
    }),
  }));

  it('names who is there; the owner\'s buttons say who may dock, anybody else reads it', () => {
    expect(rows.map(gateNow)).toEqual(['Heron is docked', 'Free', 'Free', 'A ship is docked', 'Free · Reserved for Heron']);
    expect(rows.map((r) => gateNow({ ...r, rights: 'not-yours' }))).toEqual([
      'Heron is docked · Open to any ship', 'Free · By permission', 'Free · Closed', 'A ship is docked · Open to any ship', 'Free · Reserved for Heron',
    ]);
  });

  it('says so where robots build a module, or take one apart, and is a gate again after', () => {
    const hub = gateRoom({ east: { gate: 1, access: 'pass' } });
    asks(hub, 'east', 'module-kite', 'Kite');
    const builds = hub.getMap('moduleBuild');
    const dims = { cols: 2, rows: 2 };
    const lab = {
      roomId: 'module-lab', name: 'Lab', dims, doorId: 'east', startedAt: 1,
      pairing: { paired: true, connectedRoomAddress: seed('module-lab') },
    };
    const now = () => stationGateRows(reads({ docOf: only({ hub }) }));
    builds.set('build:module-lab', { ...lab, kind: 'new', steps: buildSteps(dims) });
    expect(now()).toMatchObject([{ building: { kind: 'new', name: 'Lab' }, access: 'closed', asks: [] }]);
    expect(now().map(gateNow)).toEqual(['Lab is being built here']);
    expect(gateLines(now())).toEqual(['GATE 1 MODULE BEING BUILT']);
    builds.delete('build:module-lab');
    builds.set('build:module-lab@1', { ...lab, kind: 'apart', steps: apartSteps(dims), back: moduleBill(dims) });
    expect(now()).toMatchObject([{ building: { kind: 'apart', name: 'Lab' }, access: 'closed', asks: [] }]);
    expect(now().map(gateNow)).toEqual(['Lab is being taken apart here']);
    expect(gateLines(now())).toEqual(['GATE 1 MODULE COMING APART']);
    builds.delete('build:module-lab@1');
    expect(now()).toMatchObject([{ access: 'pass', asks: [{ ask: { shipName: 'Kite' } }] }]);
    expect(now()[0]).not.toHaveProperty('building');
  });

  it('adds up in a line, and shows on the tube one line a gate', () => {
    expect(gatesInAll(rows)).toBe('5 gates · 2 ships docked · 1 asking to dock');
    expect(gatesInAll(rows.slice(2, 3))).toBe('1 gate · no ship docked');
    expect(gateLines(rows)).toEqual(['GATE 1 HERON DOCKED', 'GATE 2 1 ASKING TO DOCK', 'GATE 3 CLOSED', 'GATE 4 A SHIP DOCKED', 'GATE 5 RESERVED']);
  });
});
