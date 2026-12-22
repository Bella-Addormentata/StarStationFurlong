/**
 * ⚓ What the DOCKING app shows (helmDocking.ts): every gate of a station,
 * from the station list and from the gate's own room, what the pilot can do
 * with each, and where the port sits on the scope. Its screen is
 * helmCrtDocking.ts.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { answerAskIn, askForGate } from './dockAsks';
import type { GateAccess } from './doorPolicy';
import { buildDoorPairing, buildDoorTombstone } from './doorsDoc';
import { HULL_KM, type FreePose, type FreeReadout } from './freeFlight';
import {
  ACT_WORDS,
  GATE_WORDS,
  answerSays,
  askedWords,
  dockPhase,
  freeScopePort,
  gateAct,
  gateKey,
  gateLabel,
  gateMode,
  gateRooms,
  gateRows,
  gateSays,
  leaveChecks,
  nearFromKm,
  scopePort,
  type DockPhase,
  type GateReads,
  type GateStatus,
} from './helmDocking';

const NOW = 1_800_000_000_000;
const SHIP = 'module-ship';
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
const docked = (doc: Y.Doc, doorId: string, room: string, farDoor = 'north') => doc.getMap('doors').set(doorId, buildDoorPairing(seed(room), {
  segments: dockChain(), farDoor, transient: true, dockedAt: 100,
}));

const reads = (over: Partial<GateReads> = {}): GateReads => ({
  station: {},
  ship: SHIP,
  docks: [],
  pub: 'pub-ada',
  passFor: () => undefined,
  docOf: () => null,
  nameOf: (roomId) => ({ hub: 'HUB', annex: 'ANNEX', 'module-other': 'Heron' } as Record<string, string>)[roomId] ?? '',
  now: NOW,
  ...over,
});
const seen = (o: GateReads) => gateRows(o).map((r) => [gateLabel(r), r.module, r.status, r.live, r.berth !== null]);

describe('the rooms the app looks at', () => {
  it('are the ones a station\'s gates are in, where this game holds a pass', () => {
    const station: GateReads['station'] = {
      berths: [{ address: seed('annex'), farDoor: 'east', gate: 3 }, { address: seed('hub'), farDoor: 'east', gate: 1 }],
      unaddressed: [{ roomId: 'attic', farDoor: 'west', gate: 2 }, { roomId: 'cellar', farDoor: 'west', gate: 4 }],
      berthRooms: ['hub', 'annex', 'attic', 'cellar'],
    };
    const passFor = (roomId: string) => (roomId === 'cellar' ? 'pass-to-cellar' : undefined);
    expect(gateRooms({ station, passFor })).toEqual([
      { roomId: 'hub', address: seed('hub') },
      { roomId: 'annex', address: seed('annex') },
      { roomId: 'cellar', address: 'pass-to-cellar' },
    ]);
  });

  it('are the rooms a station is known by when it lists no gate', () => {
    expect(gateRooms({ station: { berthRooms: ['hub'] }, passFor: seed })).toEqual([{ roomId: 'hub', address: seed('hub') }]);
    expect(gateRooms({ station: { berth: { address: 'ssf://room#room=%' } }, passFor: () => undefined })).toEqual([]);
  });
});

describe('the gates by the station list', () => {
  const station: GateReads['station'] = {
    berths: [
      { address: seed('hub'), farDoor: 'east', gate: 1 },
      { address: seed('hub'), farDoor: 'west', gate: 2, occupied: true },
      { address: seed('hub'), farDoor: 'north', gate: 3, access: 'closed' },
      { address: seed('hub'), farDoor: 'south', gate: 4, access: 'reserved', reservedFor: 'module-other' },
      { address: seed('annex'), farDoor: 'east', gate: 5, access: 'reserved', reservedFor: SHIP },
      { address: seed('annex'), farDoor: 'west', gate: 6, access: 'pass' },
      { address: seed('annex'), farDoor: 'north' },
    ],
    unaddressed: [{ roomId: 'attic', farDoor: 'west', gate: 7 }],
  };

  it('are listed in gate order, with what the list knows of each', () => {
    expect(seen(reads({ station }))).toEqual([
      ['GATE 1', 'HUB', 'free', false, true],
      ['GATE 2', 'HUB', 'taken', false, true],
      ['GATE 3', 'HUB', 'closed', false, true],
      ['GATE 4', 'HUB', 'reserved', false, true],
      ['GATE 5', 'ANNEX', 'ours', false, true],
      ['GATE 6', 'ANNEX', 'ask', false, true],
      ['GATE 7', 'A MODULE', 'no-pass', false, false],
      ['GATE -', 'ANNEX', 'free', false, true],
    ]);
  });

  it('show the one this ship is docked at', () => {
    const rows = gateRows(reads({ station, docks: [{ roomId: 'hub', farDoor: 'west' }] }));
    expect(rows.filter((r) => r.status === 'here').map((r) => r.gate)).toEqual([2]);
  });

  it('dock a ship at the gate itself: its door, pose and number, not what the list says of it', () => {
    const [row] = gateRows(reads({
      station: { berths: [{ address: seed('hub'), farDoor: 'east', farWall: 'y+', farLateral: 1, gate: 1, occupied: true, access: 'pass' }] },
    }));
    expect(row.berth).toEqual({ address: seed('hub'), farDoor: 'east', farWall: 'y+', farLateral: 1, gate: 1 });
    expect(row.key).toBe(gateKey('hub', 'east'));
  });
});

describe('the gates by their own room, on the line', () => {
  const station: GateReads['station'] = {
    berths: [
      { address: seed('hub'), farDoor: 'east', gate: 1, occupied: true },
      { address: seed('hub'), farDoor: 'gone', gate: 9 },
      { address: seed('annex'), farDoor: 'east', gate: 5 },
    ],
  };
  const live = (doc: Y.Doc, over: Partial<GateReads> = {}) => reads({ station, docOf: (roomId) => (roomId === 'hub' ? doc : null), ...over });

  it('are what that room says now; a room not on the line keeps to the list', () => {
    const doc = gateRoom({ east: { gate: 1 }, west: { gate: 2, access: 'closed' } });
    expect(seen(live(doc))).toEqual([
      ['GATE 1', 'HUB', 'free', true, true],
      ['GATE 2', 'HUB', 'closed', true, true],
      ['GATE 5', 'ANNEX', 'free', false, true],
    ]);
    // A gate the list did not have can be docked at too.
    expect(gateRows(live(doc))[1].berth).toEqual({ address: seed('hub'), farDoor: 'west', farWall: 'x+', farLateral: 2, gate: 2 });
  });

  it('stand where their room has them now, and where the list had them if the room does not say', () => {
    const listed = { address: seed('hub'), farDoor: 'east', farWall: 'y+' as const, farLateral: 1, gate: 1 };
    const place = (doc: Y.Doc) => {
      const berth = gateRows(live(doc, { station: { berths: [listed] } }))[0].berth;
      return [berth?.farWall, berth?.farLateral];
    };
    const doc = gateRoom({ east: { gate: 1 } });
    expect(place(doc)).toEqual(['x+', 2]);
    doc.getMap('doorLayout').set('east', { id: 'east', wall: 'south', lateral: -3.4, placed: true });
    expect(place(doc)).toEqual(['y+', -3]);
    // A record from before doors were placed one by one, or one with a slide
    // left over from then, is not where the door stands.
    doc.getMap('doorLayout').set('east', { id: 'east', wall: 'x+', lateral: 0 });
    expect(place(doc)).toEqual(['y+', 1]);
    doc.getMap('doorLayout').set('east', { id: 'east', wall: 'x+', lateral: 2, placed: true });
    doc.getMap('floorPlan').set('door:east', { delta: 1 });
    expect(place(doc)).toEqual(['y+', 1]);
  });

  it('are taken by another ship, by name when this game knows it', () => {
    const doc = gateRoom({ east: { gate: 1 }, west: { gate: 2 } });
    docked(doc, 'east', 'module-other');
    docked(doc, 'west', 'module-unknown');
    const rows = gateRows(live(doc));
    expect(rows.slice(0, 2).map(gateSays)).toEqual(['TAKEN BY HERON', 'TAKEN']);
    // A dock let go of holds nobody.
    doc.getMap('doors').set('east', buildDoorTombstone(seed('module-other'), { farDoor: 'north', undockedAt: 200 }));
    expect(gateRows(live(doc))[0].status).toBe('free');
  });

  it('are this ship\'s while its own port is docked there, and free once it let go', () => {
    const doc = gateRoom({ east: { gate: 1 }, west: { gate: 2 } });
    docked(doc, 'east', SHIP);
    expect(gateRows(live(doc, { docks: [{ roomId: 'hub', farDoor: 'east' }] }))[0].status).toBe('here');
    // A dock made without its far door named: the room says which.
    expect(gateRows(live(doc, { docks: [{ roomId: 'hub' }] })).map((r) => r.status)).toEqual(['here', 'free', 'free']);
    // The station's end of a dock the ship has let go of.
    expect(gateRows(live(doc))[0].status).toBe('free');
  });

  it('say how a gate by permission stands with this ship', () => {
    const doc = gateRoom({ east: { gate: 1, access: 'pass' } });
    const status = (over: Partial<GateReads> = {}): GateStatus => gateRows(live(doc, over))[0].status;
    expect(status()).toBe('ask');
    askForGate(doc, { doorId: 'east', ship: SHIP, shipName: 'KITE', pub: 'pub-ada', captain: 'Ada' }, NOW);
    expect(status()).toBe('asked');
    expect(status({ ship: 'module-two' })).toBe('ask');
    answerAskIn(doc, 'east', SHIP, 'refused', NOW);
    expect(status()).toBe('refused');
    answerAskIn(doc, 'east', SHIP, 'cleared', NOW);
    expect(status()).toBe('cleared');
    expect(status({ now: NOW + 25 * 3600_000 })).toBe('ask');
    // The captain's own grant at that door clears any ship they fly.
    doc.getMap('doorGrants').set('east|pub-bo', { doorId: 'east', pub: 'pub-bo', name: 'Bo', grantedAt: 1 });
    expect(status({ ship: 'module-two', pub: 'pub-bo' })).toBe('cleared');
  });

  it('say who a reserved gate is for, and that a closed one is closed to a cleared ship too', () => {
    const doc = gateRoom({ east: { gate: 1, access: 'reserved', reservedFor: SHIP }, west: { gate: 2, access: 'closed' } });
    askForGate(doc, { doorId: 'west', ship: SHIP, shipName: 'KITE', pub: 'pub-ada', captain: 'Ada' }, NOW, true);
    expect(gateRows(live(doc)).slice(0, 2).map((r) => r.status)).toEqual(['ours', 'closed']);
    expect(gateRows(live(doc, { ship: 'module-two' }))[0].status).toBe('reserved');
  });
});

describe('what the pilot can do with a gate', () => {
  const berth = { address: seed('hub'), farDoor: 'east' };
  const acts = (status: GateStatus, live = true) => [
    gateAct({ status, live, berth }, 'dock', false),
    gateAct({ status, live, berth }, 'pick', false),
    gateAct({ status, live, berth }, 'pick', true),
  ];

  it('is to dock or pick one that takes the ship, and to ask for one by permission', () => {
    for (const status of ['free', 'ours', 'cleared'] as const) expect(acts(status), status).toEqual(['dock', 'pick', 'unpick']);
    expect(acts('ask')).toEqual(['ask', 'ask', 'ask']);
    expect(acts('asked')).toEqual(['take-back', 'take-back', 'take-back']);
    expect(acts('refused')).toEqual(['ask-again', 'ask-again', 'ask-again']);
    // A pick on a gate that shut or filled since can be taken off.
    for (const status of ['taken', 'reserved', 'closed', 'no-pass', 'here'] as const) expect(acts(status), status).toEqual([null, null, 'unpick']);
  });

  it('is nothing without a way there, and an ask needs the room on the line, or there to be called', () => {
    expect(gateAct({ status: 'free', live: false, berth: null }, 'dock', false)).toBeNull();
    for (const status of ['ask', 'asked', 'refused'] as const) expect(acts(status, false), status).toEqual([null, null, null]);
    expect(gateAct({ status: 'ask', live: false, berth }, 'dock', false, true)).toBe('ask');
    expect(gateAct({ status: 'ask', live: false, berth }, 'look', false, true)).toBeNull();
    expect(gateAct({ status: 'closed', live: false, berth }, 'dock', false, true)).toBeNull();
    for (const status of Object.keys(GATE_WORDS) as GateStatus[]) expect(gateAct({ status, live: true, berth }, 'look', true)).toBeNull();
  });

  it('goes by where the ship is', () => {
    const modes = (phase: DockPhase) => [gateMode(phase, true, true), gateMode(phase, false, true)];
    expect(modes('beside')).toEqual(['dock', 'pick']);
    expect(modes('docked')).toEqual(['look', 'pick']);
    expect(modes('leaving')).toEqual(['look', 'pick']);
    expect(modes('docking')).toEqual(['look', 'look']);
    expect(modes('station')).toEqual(['look', 'look']);
    for (const phase of ['adrift', 'hold', 'fly', 'free'] as const) expect(gateMode(phase, false, true), phase).toBe('pick');
    expect(gateMode('beside', true, false)).toBe('look');
  });

  it('has words for all of it', () => {
    for (const w of [...Object.values(GATE_WORDS), ...Object.values(ACT_WORDS)]) expect(w).toMatch(/^[A-Z][A-Z ,]*$/);
  });
});

describe('where the ship is with its docking', () => {
  const at = (over: Partial<Parameters<typeof dockPhase>[0]> = {}) =>
    dockPhase({ status: 'docked', holding: false, grounded: false, docked: false, leaving: false, busy: false, listed: true, ...over });

  it('is read from its flight, its ports and where it rests', () => {
    expect(at({ docked: true })).toBe('docked');
    expect(at()).toBe('beside');
    expect(at({ listed: false })).toBe('adrift');
    expect(at({ busy: true })).toBe('docking');
    expect(at({ busy: true, docked: true })).toBe('docking');
    // Letting go is no dock, whether the port still holds or not.
    expect(at({ leaving: true, busy: true, docked: true })).toBe('leaving');
    expect(at({ leaving: true, busy: true })).toBe('leaving');
    expect(at({ status: 'in-flight', leaving: true })).toBe('fly');
    expect(at({ grounded: true, docked: true, leaving: true })).toBe('station');
    expect(at({ status: 'redocking' })).toBe('docking');
    expect(at({ status: 'undocking' })).toBe('hold');
    expect(at({ status: 'in-flight', holding: true })).toBe('hold');
    expect(at({ status: 'in-flight' })).toBe('fly');
    expect(at({ status: 'free-flight', busy: true })).toBe('free');
  });

  it('says what keeps a ship from leaving, one line each', () => {
    const lines = (over: Partial<Parameters<typeof leaveChecks>[0]> = {}) =>
      leaveChecks({ engines: 1, tanks: 1, fuel: 40.7, capacity: 100, gangways: 0, docks: 1, ...over }).map((c) => `${c.ok ? '+' : '-'} ${c.text}`);
    expect(lines()).toEqual(['+ ENGINE, TANK AND HELM FITTED', '+ FUEL 40 OF 100', '+ 1 DOCK TO LET GO, NO GANGWAY']);
    expect(lines({ engines: 0, tanks: 0, fuel: 0, capacity: 0, gangways: 1 })).toEqual([
      '- NEEDS AN ENGINE AND A FUEL TANK TO FLY', '- 1 GANGWAY HOLDS IT: TAKE IT DOWN AT THE DOOR',
    ]);
    expect(lines({ fuel: 0, gangways: 2, docks: 0 }).slice(1)).toEqual([
      '- THE TANKS ARE EMPTY', '- 2 GANGWAYS HOLD IT: TAKE THEM DOWN AT THE DOOR',
    ]);
    expect(lines({ docks: 0 })[2]).toBe('+ NOTHING HOLDS IT');
  });

  it('reads what came of an ask', () => {
    const says = (['asked', 'cleared', 'shut', 'unheard'] as const).map((asked) => askedWords(asked, 'GATE 2'));
    expect(new Set(says).size).toBe(4);
    for (const w of says) expect(w).toMatch(/^[A-Z0-9][A-Z0-9 .,:]*GATE 2|^GATE 2/);
    expect(says[0]).toBe('ASKED FOR GATE 2. ITS OWNER HAS A DAY TO ANSWER: YOU HEAR IT ABOARD.');
    expect(says[1]).toBe('THE SHIP MAY DOCK AT GATE 2.');
  });

  it('hears the station\'s answer by gate and name', () => {
    expect(answerSays('cleared', 2, 'High Orbit')).toBe('High Orbit cleared your ship to dock at gate 2, for a day.');
    expect(answerSays('refused', undefined, 'High Orbit')).toBe('High Orbit turned your ship down for the gate you asked for.');
  });
});

describe('the port on the scope', () => {
  it('comes nearer all the way in, and shuts its latches only when docked', () => {
    const o = { progress: 0, closing: 0 };
    const nears = [
      scopePort('hold', o), scopePort('fly', { ...o, progress: 0.4 }), scopePort('fly', { ...o, progress: 1 }), scopePort('beside', o),
      scopePort('docking', { ...o, closing: 0.5 }), scopePort('docking', { ...o, closing: 1 }), scopePort('docked', o),
    ].map((p) => p!.near);
    expect([...nears].sort((a, b) => a - b)).toEqual(nears);
    expect(new Set(nears).size).toBe(nears.length);
    expect(scopePort('docked', o)?.shut).toBe(true);
    expect(scopePort('docking', { ...o, closing: 9 })).toMatchObject({ near: 0.9, shut: false });
    // Casting off goes the same way back, latches open.
    expect([0, 0.5, 9].map((closing) => scopePort('leaving', { ...o, closing })!.near)).toEqual([0.9, 0.725, 0.55].map((n) => expect.closeTo(n)));
    expect(scopePort('leaving', o)?.shut).toBe(false);
    for (const phase of ['station', 'adrift', 'free'] as const) expect(scopePort(phase, o)).toBeNull();
  });

  it('by hand: nearer as the station is, off the cross as the nose is', () => {
    const kms = [50_000, 5_000, 500, 50, 2, HULL_KM, 0];
    const nears = kms.map(nearFromKm);
    expect(nears[0]).toBe(0);
    expect([...nears].sort((a, b) => a - b)).toEqual(nears);
    expect(nears.at(-1)).toBe(0.6);

    const pose = (heading: number): FreePose => ({ planetId: 'planet-sovereign', at: NOW, radiusKm: 7_000, angle: 0, vAlong: 0, vRadial: 0, heading });
    // A station 10 km ahead along the orbit.
    const read = { nearest: { station: { pointAt: () => ({ radiusKm: 7_000, angle: 10 / 7_000 }) }, distanceKm: 10 } } as unknown as FreeReadout;
    const port = (heading: number) => freeScopePort(pose(heading), read, NOW)!;
    expect(port(0).dx).toBeCloseTo(0, 2);
    expect(port(0).dy).toBe(0);
    // Nose turned away from the planet: the station is off to one side, and
    // the other side the other way round; behind, it sits low at the edge.
    expect(Math.sign(port(0.5).dx)).toBe(-Math.sign(port(-0.5).dx));
    expect(Math.abs(port(0.5).dx)).toBeGreaterThan(0.3);
    expect(Math.abs(port(Math.PI * 0.9).dx)).toBe(1);
    expect(port(Math.PI * 0.9).dy).toBeLessThan(0);
    expect(freeScopePort(pose(0), { nearest: null } as unknown as FreeReadout, NOW)).toBeNull();
  });
});
