/**
 * ⚓ A port's first DOCK, from the ship's door panel (docking.ts dockFirst):
 * the ship's room and the station's are two real docs, and the far writer is
 * the station's own decision (farDoorWrite.applyFarDockRequest), so what is
 * pinned here is what both rooms hold afterwards: at which gate, or that a
 * refusal left everything as it was; and the ask that a gate BY PERMISSION
 * gets (gateAsk.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The docking system's module graph touches `window` and `document` as it
// loads: stub them before any import runs.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = {
    __ssfRoomId: 'ship-room',
    addEventListener() {},
    removeEventListener() {},
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    location: { search: '', hash: '' },
    localStorage: { getItem: () => null, setItem() {} },
  };
  g.document = { getElementById: () => null };
});

/** What this game's station list holds, the module a dock would land on, and
 *  the places that was asked of. */
const list = vi.hoisted(() => ({
  atlas: {} as Record<string, unknown>, inTheWay: null as { roomId: string; name: string } | null, checked: [] as unknown[],
}));
vi.mock('./stationAtlas', async (original) => ({
  ...(await original<object>()),
  readAtlas: () => list.atlas,
  moduleOverlapAt: (_roomId: string, place: unknown) => {
    list.checked.push(place);
    return list.inTheWay;
  },
}));
vi.mock('./identity', async (original) => ({ ...(await original<object>()), getPlayerId: () => 'player-ada', getPlayerName: () => 'Ada' }));
vi.mock('./keypair', async (original) => ({ ...(await original<object>()), getIdentityPub: () => 'pub-ada' }));

import * as THREE from 'three';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { answerAskIn, readAsksIn } from './dockAsks';
import { classifyDockPort, type DockAnswer, type DockOpOptions } from './dockRules';
import { DoorDockingPortSystem, type FarDockRequest, type FarDockResult } from './docking';
import { bindDoorPolicy, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, buildDoorPairing, readDoor, readDoorFrom, writeDoorPairing, writeDoorTombstone } from './doorsDoc';
import { applyFarDockRequest } from './farDoorWrite';
import { leaveAsk, type GateAsked, type GateToAsk } from './gateAsk';
import { bindShipDoc } from './shipDoc';

const SHIP = 'ship-room';
const STATION = 'station-room';
const seedOf = (roomId: string) => `ssf://room#room=${roomId}`;
const TO = { address: seedOf(STATION) };
/** The berth another station gave this port, left at 1000. */
const LAST = { farDoor: 'south', farWall: 'y+' as const, undockedAt: 1000 };

type Gate = { access?: string; reservedFor?: string; by?: string };

/** The station's room: its gates by door, numbered in order, one a wall. */
function stationRoom(gates: Record<string, Gate>, owner = 'player-bo'): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap('roomInfo').set('owner', owner);
  Object.entries(gates).forEach(([id, g], i) => {
    doc.getMap('doorLayout').set(id, { id, wall: ['x+', 'x-', 'y+', 'y-'][i], lateral: i, placed: true });
    doc.getMap('doorPolicy').set(id, {
      passage: 'public', construction: 'owner', adapter: true, gate: i + 1,
      ...(g.access ? { gateAccess: g.access } : {}), ...(g.reservedFor ? { reservedFor: g.reservedFor } : {}),
    });
    if (g.by) doc.getMap('doors').set(id, buildDoorPairing(seedOf(g.by), { segments: dockChain(), farDoor: 'nose', transient: true, dockedAt: 500 }));
  });
  return doc;
}

let docking: DoorDockingPortSystem;
let station: Y.Doc;
let asked: FarDockRequest[];
/** Runs as the station's room is asked, before it answers. */
let meanwhile: (req: FarDockRequest) => void;

/** The station's own answer. */
const answers = (req: FarDockRequest): FarDockResult => applyFarDockRequest(station, req, {
  roomId: SHIP, address: seedOf(SHIP), doorId: req.nearDoorId, wall: req.nearWall, lateral: req.nearLateral,
}, STATION).result;

const first = (opts: DockOpOptions = { ask: true }, to: Parameters<DoorDockingPortSystem['dockFirst']>[1] = TO): Promise<DockAnswer> =>
  docking.dockFirst('north', to, opts);
const note = (): string => docking.listDockPorts().find((p) => p.doorId === 'north')?.note ?? '';
const kinds = (): string[] => asked.map((r) => r.kind);
/** Ways the port is not the ship's to dock by the time its berth has answered. */
const CHANGES: ReadonlyArray<() => void> = [
  () => writeDoorPolicy('north', { passage: 'public', construction: 'owner', adapter: false }),
  () => { (window as unknown as { __ssfRoomId: string }).__ssfRoomId = 'elsewhere'; },
];
/** Everything the two rooms hold, to tell that nothing was written. */
const both = () => JSON.stringify([readDoor('north'), station.getMap('doors').toJSON(), station.getMap('doorPolicy').toJSON()]);

beforeEach(() => {
  const doc = new Y.Doc();
  bindShipDoc(doc);
  bindDoorsDoc(doc);
  bindDoorPolicy(doc);
  (window as unknown as { __ssfRoomId: string }).__ssfRoomId = SHIP;
  writeDoorPolicy('north', { passage: 'public', construction: 'owner', adapter: true });
  list.atlas = { [STATION]: { roomId: STATION, name: 'Harbor', doors: {} } };
  list.inTheWay = null;
  list.checked = [];
  asked = [];
  meanwhile = () => {};
  station = stationRoom({ east: {} });
  docking = new DoorDockingPortSystem(new THREE.Group());
  docking.onOwnerCheck(() => true);
  docking.onFarDockWrite(async (req) => {
    asked.push(req);
    const answer = answers(req);
    meanwhile(req);
    return answer;
  });
  docking.onGateAsk(async ({ roomId, doorId, ship }) => (roomId === STATION ? leaveAsk(station, STATION, doorId, ship) : 'unheard'));
});

describe('with no door named, the station names the gate', () => {
  it('docks at its first free gate that takes the ship, and remembers which', async () => {
    station = stationRoom({ east: { by: 'module-other' }, west: { access: 'closed' }, south: {}, north: {} });
    const answer = await first();
    expect(answer.ok).toBe(true);
    expect(answer).not.toHaveProperty('oneSided');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ kind: 'dock', farAddress: TO.address, farDoor: undefined });
    expect(asked[0]).not.toHaveProperty('farPlace');
    expect(readDoor('north')).toMatchObject({ paired: true, transient: true, farDoor: 'south', farWall: 'y+', farLateral: 2 });
    const { dockedAt } = answer as { dockedAt: number };
    expect(readDoor('north')).toMatchObject({ dockedAt });
    expect(readDoorFrom(station, 'south')).toMatchObject({ paired: true, transient: true, farDoor: 'north', dockedAt });
    expect(note()).toBe('Docked to Harbor.');
  });

  it('writes nothing at either side when no gate takes the ship, and keeps the berth it left elsewhere', async () => {
    writeDoorTombstone('north', seedOf('stop-berth'), LAST);
    for (const gates of [{ east: { by: 'module-other' } }, { east: { access: 'closed' } }, { east: { access: 'reserved', reservedFor: 'module-other' } }]) {
      station = stationRoom(gates);
      const before = both();
      expect(await first()).toMatchObject({ ok: false });
      expect(both()).toBe(before);
      expect(note()).toBe('No gate at Harbor takes this ship now — each is taken, reserved or closed.');
    }
    expect(classifyDockPort(readDoor('north'))).toMatchObject({ kind: 'undocked', roomId: 'stop-berth', memory: LAST });
  });

  it('gives the gate back where the module would land on another, and asks for none it would not fit at', async () => {
    list.inTheWay = { roomId: 'lab', name: 'Lab' };
    expect(await first()).toEqual({ ok: false, reason: 'overlap' });
    expect(kinds()).toEqual(['dock', 'undock']);
    expect(readDoorFrom(station, 'east')?.paired).toBe(false);
    expect(classifyDockPort(readDoor('north')).kind).toBe('free');
    expect(note()).toBe("At the gate there, Harbor would overlap Lab — the berth at Harbor was released again. Dock at another port, or pick another gate at the ship's helm.");

    station = stationRoom({ east: { access: 'pass' } });
    expect(await first()).toEqual({ ok: false, reason: 'overlap' });
    expect(readAsksIn(station)).toEqual([]);
    expect(note()).toBe("At the gate there, Harbor would overlap Lab. Dock at another port, or pick another gate at the ship's helm.");
  });

  it('gives the gate back when the port was taken off meanwhile, or the player walked on', async () => {
    for (const change of CHANGES) {
      asked = [];
      station = stationRoom({ east: {} });
      meanwhile = (req) => { if (req.kind === 'dock') change(); };
      expect(await first()).toEqual({ ok: false, reason: 'changed' });
      expect(kinds()).toEqual(['dock', 'undock']);
      expect(readDoorFrom(station, 'east')?.paired).toBe(false);
      expect(readDoor('north')?.paired ?? false).toBe(false);
      writeDoorPolicy('north', { passage: 'public', construction: 'owner', adapter: true });
    }
  });

  it('is docked when the station had already docked this very port', async () => {
    // The owner docked it from the station's side; this side has yet to hear.
    const dockedAt = Date.now() + 5_000;
    station.getMap('doors').set('east', buildDoorPairing(seedOf(SHIP), {
      segments: dockChain(), farDoor: 'north', farWall: 'y-', farLateral: 0, transient: true, dockedAt,
    }));
    expect(await first()).toMatchObject({ ok: true });
    expect(readDoor('north')).toMatchObject({ paired: true, farDoor: 'east', dockedAt });
    expect(readDoorFrom(station, 'east')?.paired).toBe(true);
  });
});

describe('a gate BY PERMISSION', () => {
  beforeEach(() => { station = stationRoom({ east: { by: 'module-other' }, west: { access: 'pass' } }); });

  it('is asked for, once, and docks the ship after its owner says yes', async () => {
    expect(await first()).toEqual({ ok: false, reason: 'not-allowed', gateAccess: 'pass' });
    expect(readAsksIn(station)).toMatchObject([{ doorId: 'west', ship: SHIP, captain: 'Ada' }]);
    expect(classifyDockPort(readDoor('north')).kind).toBe('free');
    expect(note()).toBe('Gate 2 at Harbor docks ships by permission. Its owner has been asked and has a day to answer; you will hear it aboard this ship.');
    const at = readAsksIn(station)[0].at;
    await first();
    expect(readAsksIn(station)).toMatchObject([{ at }]);
    expect(kinds()).toEqual(['dock', 'dock']);

    answerAskIn(station, 'west', SHIP, 'cleared');
    expect(await first()).toMatchObject({ ok: true });
    expect(readDoor('north')).toMatchObject({ paired: true, farDoor: 'west' });
    expect(readDoorFrom(station, 'west')?.paired).toBe(true);
  });

  it('is asked for the ship at this port, and for none that is not there to dock any more', async () => {
    let told: GateToAsk[] = [];
    docking.onGateAsk(async (ask) => { told.push(ask); return 'asked'; });
    await first();
    expect(told).toEqual([{ roomId: STATION, address: TO.address, doorId: 'west', ship: SHIP }]);
    told = [];
    for (const change of CHANGES) {
      meanwhile = change;
      expect(await first()).toEqual({ ok: false, reason: 'changed' });
      writeDoorPolicy('north', { passage: 'public', construction: 'owner', adapter: true });
    }
    expect(told).toEqual([]);
  });

  it("docks at once at the captain's own station", async () => {
    station.getMap('roomInfo').set('owner', 'player-ada');
    expect(await first()).toMatchObject({ ok: true });
    expect(kinds()).toEqual(['dock', 'dock']);
    expect(readDoor('north')).toMatchObject({ paired: true, farDoor: 'west' });
    expect(note()).toBe('Docked to Harbor.');
  });

  it('is not docked at when the port changed while the station cleared it', async () => {
    docking.onGateAsk(async () => {
      writeDoorPairing('north', seedOf('module-peer'), { segments: dockChain(), farDoor: 'x', transient: true, dockedAt: Date.now() });
      return 'cleared';
    });
    expect(await first()).toMatchObject({ ok: false, reason: 'not-allowed' });
    expect(kinds()).toEqual(['dock']);
    expect(note()).toBe('Gate 2 at Harbor takes this ship now.');
  });

  it('says so when the ask did not get through, or the gate has shut since', async () => {
    const says = async (asked: GateAsked): Promise<string> => {
      docking.onGateAsk(async () => asked);
      expect(await first()).toMatchObject({ ok: false, reason: 'not-allowed' });
      return note();
    };
    expect(await says('unheard')).toBe('Gate 2 at Harbor docks ships by permission, and its owner could not be asked now — try again.');
    expect(await says('shut')).toMatch(/^That gate does not admit this ship/);
    docking.onGateAsk(async () => { throw new Error('the line went down'); });
    await first();
    expect(note()).toMatch(/could not be asked now/);
  });

  it('is asked for from the door panel only: the helm has its own ASK TO DOCK', async () => {
    expect(await first({})).toMatchObject({ ok: false, reason: 'not-allowed' });
    expect(readAsksIn(station)).toEqual([]);
  });

  it('is asked for on a dock to a remembered berth too', async () => {
    writeDoorTombstone('north', seedOf(STATION), { farDoor: 'west', farWall: 'x-', undockedAt: 1000 });
    expect(await docking.redockPortAnswer('north', { ask: true })).toMatchObject({ ok: false, reason: 'not-allowed' });
    expect(readAsksIn(station)).toMatchObject([{ doorId: 'west', ship: SHIP }]);
    expect(note()).toMatch(/^That gate at Harbor docks ships by permission\. Its owner has been asked/);
  });
});

describe('aimed at a wall (the panel\'s CONNECT to a module its chain touches)', () => {
  it('docks at the door that stands there, whatever its id was guessed to be', async () => {
    station = stationRoom({ east: {}, west: {}, south: {} });
    expect(await first({ ask: true }, { ...TO, farDoor: 'x-', farWall: 'x-', farLateral: 0.4 })).toMatchObject({ ok: true });
    expect(asked[0]).toMatchObject({ farDoor: 'x-', farPlace: { wall: 'x-', lateral: 0.4 } });
    expect(readDoor('north')).toMatchObject({ paired: true, farDoor: 'west', farWall: 'x-', farLateral: 1 });
  });

  it('is checked again where that door stands, and given back when the module does not fit there', async () => {
    station = stationRoom({ east: {}, west: {} });
    meanwhile = () => { list.inTheWay = { roomId: 'lab', name: 'Lab' }; };
    expect(await first({ ask: true }, { ...TO, farDoor: 'x-', farWall: 'x-', farLateral: 0.4 })).toEqual({ ok: false, reason: 'overlap' });
    expect(kinds()).toEqual(['dock', 'undock']);
    expect(readDoorFrom(station, 'west')?.paired).toBe(false);
    expect(classifyDockPort(readDoor('north')).kind).toBe('free');
    expect(note()).toMatch(/^At the gate there, Harbor would overlap Lab — the berth at Harbor was released again\./);
    expect(list.checked).toHaveLength(2);
    expect(list.checked[1]).not.toEqual(list.checked[0]);
  });

  it('docks nowhere when the module has no door on that side, and says what does', async () => {
    const before = both();
    expect(await first({ ask: true }, { ...TO, farDoor: 'x-', farWall: 'x-' })).toEqual({ ok: false, reason: 'gone' });
    expect(both()).toBe(before);
    expect(note()).toBe('Harbor has no door on that side. INITIATE again for a gate it picks, or choose one of its doors under FAR.');
  });

  it('goes nowhere, and asks nobody, where the module would land on another', async () => {
    list.inTheWay = { roomId: 'lab', name: 'Lab' };
    expect(await first({ ask: true }, { ...TO, farDoor: 'x-', farWall: 'x-' })).toEqual({ ok: false, reason: 'overlap' });
    expect(asked).toEqual([]);
    expect(note()).toBe("Can't dock — Harbor would overlap Lab.");
  });
});

describe('at a door picked by name (the panel\'s FAR list)', () => {
  it.each([
    ['in the middle of its wall', { cols: 2, rows: 2 }, 0],
    ['to one side of it', { cols: 2, rows: 2 }, 3],
    ['of a longer module', { cols: 5, rows: 2 }, 0],
    ['to one side, of a wider module', { cols: 2, rows: 5 }, -4],
  ])('is checked where the station plan will draw the module: a door %s', async (_what, dims, lateral) => {
    station = stationRoom({ east: {}, west: {} });
    station.getMap('doorLayout').set('west', { id: 'west', wall: 'x-', lateral, placed: true });
    const harbor = { roomId: STATION, name: 'Harbor', dims, doors: { west: { targetRoomId: '', wall: 'x-', lateral } } };
    list.atlas = { [STATION]: harbor };
    expect(await first({ ask: true }, { ...TO, farDoor: 'west' })).toMatchObject({ ok: true });

    const { atlasPoses } = await vi.importActual<typeof import('./stationAtlas')>('./stationAtlas');
    const ship = { roomId: SHIP, name: 'Ship', doors: { north: { ...readDoor('north'), targetRoomId: STATION } } };
    const drawn = atlasPoses({ [STATION]: harbor, [SHIP]: ship } as never, SHIP, { liveRoomId: SHIP }).find((p) => p.roomId === STATION)!;
    const checked = list.checked[0] as typeof drawn;
    expect(checked.x).toBeCloseTo(drawn.x);
    expect(checked.z).toBeCloseTo(drawn.z);
    expect(Math.cos(checked.rotY - drawn.rotY)).toBeCloseTo(1);
  });
});

describe('a station that has no gate to say', () => {
  const says = (answer: FarDockResult) => docking.onFarDockWrite(async (req) => { asked.push(req); return answer; });
  const alone = { ok: true, oneSided: true };

  it('docks on this side when it has no dock port yet, or nobody has entered it', async () => {
    station = new Y.Doc();
    expect(await first()).toMatchObject(alone);
    expect(readDoor('north')).toMatchObject({ paired: true, transient: true });
    expect(readDoor('north')).not.toHaveProperty('farDoor');
    expect(note()).toBe('Docked to Harbor on this side — it has no dock port there yet; the door you walk in by gets one.');

    writeDoorTombstone('north', seedOf(STATION));
    says({ ok: false, reason: 'unreachable', unclaimed: true });
    expect(await first()).toMatchObject(alone);
    expect(note()).toBe('Docked to the new module. Walk through to open it.');
  });

  it('docks on this side when it does not answer, unless the list knows its gates and none takes the ship', async () => {
    says({ ok: false, reason: 'unreachable' });
    const gate = (over: object) => {
      list.atlas = { [STATION]: { roomId: STATION, name: 'Harbor', doors: { east: { wall: 'x+', lateral: 0 } }, gates: { east: 1 }, ...over } };
    };
    const held = (by: string) => ({ doors: { east: { wall: 'x+', lateral: 0, targetRoomId: by } } });
    // Aimed at a wall, the id of the door there is only a guess.
    const aimed = { ...TO, farDoor: 'x-', farWall: 'x-' as const };
    for (const shut of [{ gateAccess: { east: { access: 'closed' } } }, { gateAccess: { east: { access: 'pass' } } }, held('module-other')]) {
      gate(shut);
      for (const to of [TO, aimed]) {
        expect(await first({ ask: true }, to)).toEqual({ ok: false, reason: 'not-allowed' });
        expect(note()).toBe('Harbor could not be asked, and no gate it is known to have takes this ship.');
        expect(classifyDockPort(readDoor('north')).kind).toBe('free');
      }
    }
    // A gate the list still has this very ship at takes it again.
    for (const takes of [{}, held(SHIP)]) {
      gate(takes);
      for (const to of [TO, aimed]) {
        expect(await first({ ask: true }, to)).toMatchObject(alone);
        expect(note()).toBe('Docked to Harbor on this side — it could not be told now; walking through completes it.');
        writeDoorTombstone('north', seedOf(STATION));
      }
    }
  });

  it('is not docked to when it holds more door records than are looked at: its gates may be among the rest', async () => {
    const gates = Y.encodeStateAsUpdate(stationRoom({ east: { access: 'closed' } }));
    station = new Y.Doc();
    station.transact(() => { for (let i = 0; i < 3_000; i++) for (const map of ['doorLayout', 'doorPolicy']) station.getMap(map).set(`junk-${i}`, i); });
    Y.applyUpdate(station, gates);
    const before = both();
    expect(await first()).toEqual({ ok: false, reason: 'gone' });
    expect(both()).toBe(before);
    expect(note()).toBe('No gate at Harbor takes this ship now — each is taken, reserved or closed.');
  });

  it('is not docked to where it would land on another module', async () => {
    list.inTheWay = { roomId: 'lab', name: 'Lab' };
    for (const answer of [{ reason: 'no-far-door' }, { reason: 'unreachable' }, { reason: 'unreachable', unclaimed: true }] as const) {
      says({ ok: false, ...answer });
      expect(await first()).toEqual({ ok: false, reason: 'overlap' });
      expect(classifyDockPort(readDoor('north')).kind).toBe('free');
      expect(note()).toBe("Can't dock — Harbor would overlap Lab.");
    }
    expect(kinds()).toEqual(['dock', 'dock', 'dock']);
  });

  it('is not docked to while it is under way itself', async () => {
    const now = Date.now();
    station.getMap('ship').set('flight', { status: 'in-flight', locationId: 'a', destinationId: 'b', departedAt: now - 1_000, etaAt: now + 600_000 });
    const before = both();
    expect(await first()).toEqual({ ok: false, reason: 'moving' });
    expect(both()).toBe(before);
    expect(note()).toBe('Harbor is under way — dock when it arrives.');
  });
});

it("is for another module: given this one's own address, it asks nobody", async () => {
  for (const farDoor of [undefined, 'north']) {
    expect(await first({ ask: true }, { address: seedOf(SHIP), farDoor })).toEqual({ ok: false, reason: 'no-address' });
    expect(note()).toBe("That is this module's own address. Paste the other module's seed link, or pick a KNOWN MODULE.");
    expect(classifyDockPort(readDoor('north')).kind).toBe('free');
  }
  expect(asked).toEqual([]);
  // Another of its own doors, by name, is a far end like any.
  await first({ ask: true }, { address: seedOf(SHIP), farDoor: 'south' });
  expect(kinds()).toEqual(['dock']);
});

it('is for a port that is not docked, one DOCK at a time, by whoever may build there', async () => {
  let answer: (r: FarDockResult) => void = () => {};
  docking.onFarDockWrite(() => new Promise((resolve) => { answer = resolve; }));
  const running = first();
  expect(await first()).toEqual({ ok: false, reason: 'busy' });
  answer({ ok: true, detail: 'written', gate: { doorId: 'east' } });
  expect(await running).toMatchObject({ ok: true });
  expect(await first()).toEqual({ ok: false, reason: 'no-port' });

  writeDoorTombstone('north', seedOf(STATION));
  docking.onOwnerCheck(() => false);
  expect(await first()).toEqual({ ok: false, reason: 'no-rights' });
  writeDoorPolicy('north', { passage: 'public', construction: 'owner', adapter: false });
  expect(await first()).toEqual({ ok: false, reason: 'no-port' });
});
