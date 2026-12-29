/**
 * 🚏🦀 The background program's ferry keeper is the game's own gate keeper, and
 * keeps a ferry to its timetable with no game at all (ferryNodeEntry.ts).
 *
 * ssf-p2p-node/ferry/keeper.js is checked in, so that the node's cargo jobs
 * need no Node: the first tests fail when it is stale (run `npm run
 * build:ferry` and commit it), or holds what has no business there. The rest
 * fly a ferry between two stations with the bundle itself, in an engine that
 * has nothing a browser has, one step a second (ferryNodeTestKit.ts plays the
 * background program). ferry_worker.rs and ferry_keeper.rs have their own
 * tests, over the same three rooms (ssf-p2p-node/ferry/test-world.json).
 */

import { readFileSync } from 'node:fs';
import { runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
// @ts-expect-error — a plain ES module with no types, shared with the build script.
import { BUNDLE_PATH, STAND_INS, buildFerryBundle } from '../scripts/ferryBundle.mjs';
import { dockChain } from './adapter';
import { buildDoorPairing, buildDoorTombstone, writeDoorRecordTo } from './doorsDoc';
import { MAPS, WRITES } from './ferryNodeEntry';
import { DEN, FERRY, FIRST, GATE, HATCH, PORT, T0, TestProgram, docks, engineWith, keyOf, world } from './ferryNodeTestKit';
import { FURNITURE_DEFS } from './furniture';
import { GATE_CAST_OFF_DEFER_MS, GATE_DOCK_DEFER_MS } from './gateKeeper';
import { CAST_OFF_LATE_MS } from './routeKeeper';
import { routeIn } from './shipRoute';

const built = (await buildFerryBundle()) as { text: string; inputs: string[] };
const SEC = 1000;

describe('the ferry bundle', () => {
  it('is what the source builds to', () => {
    const have = readFileSync(BUNDLE_PATH as string, 'utf8');
    expect(have === built.text, 'ssf-p2p-node/ferry/keeper.js is stale: run `npm run build:ferry` and commit it').toBe(true);
  });

  it('has nothing of the screen, the network, the player or their keys in it', () => {
    for (const file of built.inputs) {
      expect(/^src\/(main|world|player|keypair)\.ts$|^src\/network\/(?!roomCap)|node_modules\/(?!yjs\/|lib0\/|@noble\/hashes\/)/.test(file), `${file} is in the ferry bundle`).toBe(false);
    }
    for (const [what, re] of [
      ['the network', /\b(fetch|XMLHttpRequest|WebSocket|WebTransport|EventSource)\(/],
      ['the page', /\bdocument\.(create|get|query|body)|\bwindow\.add|\brequestAnimationFrame\b/],
      ['a way to run code from text', /\beval\(|new Function\b|\bimport\(/],
    ] as const) {
      expect(built.text.match(re)?.[0], `the ferry bundle names ${what}`).toBeUndefined();
    }
  });

  it('knows a fuel tank as the catalogue of furniture does', () => {
    const exports: { FURNITURE_DEFS?: Record<string, { functions: string[] }> } = {};
    new Function('exports', (STAND_INS as Record<string, string>)['src/furniture'])(exports);
    const tanks = (defs: object): string[] =>
      Object.entries(defs).filter(([, def]) => def.functions?.includes('fuelTank')).map(([kind]) => kind).sort();
    expect(tanks(exports.FURNITURE_DEFS!)).toEqual(tanks(FURNITURE_DEFS));
    // …and nothing by a name that is not in it (the loader robots' things: loaderDoc.ts).
    expect(Object.keys(FURNITURE_DEFS)).toEqual(expect.arrayContaining(Object.keys(exports.FURNITURE_DEFS!)));
  });

  it('brings a bare engine what it lacks, as Node has it', () => {
    const engine = engineWith(built.text);
    const there = <T,>(code: string): T => runInContext(code, engine) as T;
    const texts = ['', 'a', 'ab', 'abc', 'ÿþ', '~'.repeat(100)];
    for (const text of texts) {
      expect(there(`btoa(${JSON.stringify(text)})`)).toBe(btoa(text));
      expect(there(`atob(${JSON.stringify(btoa(text))})`)).toBe(text);
      expect(there(`atob(${JSON.stringify(btoa(text).replace(/=+$/, ''))})`)).toBe(text);
    }
    for (const bad of ['a', 'a===', 'ab*c', 'ab-_']) {
      expect(() => atob(bad)).toThrow();
      expect(there(`(() => { try { atob(${JSON.stringify(bad)}); return 'read'; } catch { return 'threw'; } })()`)).toBe('threw');
    }
    expect(there(`(() => { try { btoa('€'); return 'read'; } catch { return 'threw'; } })()`)).toBe('threw');
    for (const text of ['ferry', 'Zoë', '日本', '🚏🦀', 'a\ud800b']) {
      expect([...there<Uint8Array>(`new TextEncoder().encode(${JSON.stringify(text)})`)]).toEqual([...new TextEncoder().encode(text)]);
    }
    for (const url of ['ssf://room?seed=a%2Bb%3D&seed=2', 'https://x.y/z?q=1&seed=a+b#seed=c', 'ssf://room#room=r', 'ssf://room?seed', 'x:y']) {
      expect(there(`new URL(${JSON.stringify(url)}).searchParams.get('seed')`)).toBe(new URL(url).searchParams.get('seed'));
    }
    for (const bad of ['room', '', '?seed=a']) {
      expect(() => new URL(bad)).toThrow();
      expect(there(`(() => { try { new URL(${JSON.stringify(bad)}); return 'read'; } catch { return 'threw'; } })()`)).toBe('threw');
    }
  });

  it("is flown by the node's own tests over the same rooms", async () => {
    const rooms = Object.fromEntries([...world()].map(([id, doc]) => [id, Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')]));
    const { departAt, arriveAt } = FIRST;
    await expect(`${JSON.stringify({ t0: T0, departAt, arriveAt, gateKey: keyOf(DEN), rooms }, null, 1)}\n`)
      .toMatchFileSnapshot('../ssf-p2p-node/ferry/test-world.json');
  });
});

/** The two stations' keepers, in one background program or in two, `later`
 *  than a game's, from `from` seconds after T0 on. */
function keepers(rooms = world(), later?: ConstructorParameters<typeof TestProgram>[4]) {
  const den = new TestProgram(built.text, rooms, DEN, keyOf(DEN), later);
  const port = new TestProgram(built.text, rooms, PORT, keyOf(PORT), later);
  /** Step both from `from` to `to`, seconds after T0; when `until` held first. */
  const fly = async (from: number, to: number, until?: () => boolean): Promise<number | null> => {
    for (let s = from; s <= to; s++) {
      await den.step(T0 + s * SEC);
      await port.step(T0 + s * SEC);
      if (until?.()) return s;
    }
    return null;
  };
  return { rooms, den, port, fly };
}
const at = (ms: number): number => (ms - T0) / SEC;
const LEAVES = at(FIRST.departAt);
const ARRIVES = at(FIRST.arriveAt);
/** The checkpoints that begin its timetable anew, `s` seconds after T0: a stay
 *  that nothing but a game or a keeper can say has begun. */
const begunAnew = (rooms: Map<string, Y.Doc>, s: number) =>
  routeIn(rooms.get(FERRY)!.getMap('ship'), T0 + s * SEC).checkpoints.filter((c) => c.kind === 'dock');

describe('a ferry with nobody in the game', () => {
  it('leaves one station and is docked at the other, on time, and comes back', async () => {
    const { rooms, den, port, fly } = keepers();
    expect(docks(rooms)).toEqual({ ferry: DEN, den: FERRY, port: null });
    const left = await fly(0, 330, () => docks(rooms).ferry === null);
    expect(left).toBe(Math.ceil(LEAVES + GATE_CAST_OFF_DEFER_MS / SEC));
    expect(docks(rooms)).toEqual({ ferry: null, den: null, port: null });
    const docked = await fly(left! + 1, 400, () => docks(rooms).ferry !== null);
    expect(docks(rooms)).toEqual({ ferry: PORT, den: null, port: FERRY });
    expect(docked! - ARRIVES).toBeGreaterThan(GATE_DOCK_DEFER_MS / SEC);
    expect(docked! - ARRIVES).toBeLessThan(GATE_DOCK_DEFER_MS / SEC + 5);
    // The same again the other way, which nothing but the timetable says.
    expect(await fly(docked! + 1, 700, () => docks(rooms).ferry === DEN)).not.toBeNull();
    expect(docks(rooms)).toEqual({ ferry: DEN, den: FERRY, port: null });
    // On its first timetable all along: nobody began it anew.
    expect(begunAnew(rooms, 700)).toEqual([]);
    expect([...den.notes, ...port.notes].join('\n')).toMatch(/Cast off THE SHUTTLE[^]*Docked THE SHUTTLE/);
    for (const { bundle, writes } of [den, port]) {
      expect(bundle.missed()).toEqual([]);
      expect(writes.every((w) => w.landed)).toBe(true);
    }
  });

  it('writes nothing into a room but what a gate keeper does', async () => {
    const { den, port, fly } = keepers();
    await fly(290, 380);
    const written = new Set([...den.writes, ...port.writes].flatMap(({ room, cells }) => cells.map(([map]) => `${room} ${map}`)));
    expect([...written].sort()).toEqual([`${DEN} doors`, `${DEN} ferryBerths`, `${FERRY} doors`, `${PORT} doors`]);
    expect(MAPS.gate).toEqual(expect.arrayContaining([...WRITES.gate]));
    expect(MAPS.ferry).toEqual(expect.arrayContaining([...WRITES.ferry]));
    expect(MAPS.stop).toEqual(expect.arrayContaining([...WRITES.stop]));
  });

  it("waits longer than a game's keeper, by as much as it is told", async () => {
    const { rooms, fly } = keepers(world(), { dock: 6000, castOff: 2500, write: 5000 });
    const left = await fly(290, 330, () => docks(rooms).ferry === null);
    expect(left).toBe(Math.ceil(LEAVES + GATE_CAST_OFF_DEFER_MS / SEC + 2.5));
    expect(left! - LEAVES).toBeLessThan(CAST_OFF_LATE_MS / SEC);
    const docked = await fly(left! + 1, 400, () => docks(rooms).ferry !== null);
    expect(docked! - ARRIVES).toBeGreaterThan(GATE_DOCK_DEFER_MS / SEC + 6);
  });

  it('starts the timetable anew where nobody was there at the departure, once', async () => {
    const { rooms, den, port, fly } = keepers(world(), { dock: 4000, castOff: 1500, write: 3000 });
    const late = LEAVES + 600;
    await fly(Math.ceil(late), Math.ceil(late) + 30);
    const anew = begunAnew(rooms, late + 30);
    expect(anew).toHaveLength(1);
    // Not at once: a player who is there would have done it (`later.write`).
    expect(at(anew[0].at) - late).toBeGreaterThanOrEqual(3);
    expect(at(anew[0].at) - late).toBeLessThan(6);
    expect(docks(rooms)).toEqual({ ferry: DEN, den: FERRY, port: null });
    expect([...den.writes, ...port.writes].filter((w) => w.cells.some(([map]) => map === 'ship'))).toHaveLength(1);
    // Every station's boards are told.
    for (const room of [DEN, PORT]) {
      expect([...rooms.get(room)!.getMap('departures').keys()].filter((key) => key.endsWith(':dock'))).toHaveLength(1);
    }
  });

  it('writes over nothing that changed since it looked, and goes by that then', async () => {
    const { rooms, den, fly } = keepers();
    // A player casts the ferry off by hand in the very second its keeper does,
    // and has another ship at the gate.
    const byHand = buildDoorTombstone('', { farDoor: GATE, farWall: 'x+', farLateral: 0, undockedAt: FIRST.departAt + 1 });
    const other = buildDoorPairing('ssf://room#room=room-other', {
      segments: dockChain(), farDoor: HATCH, farWall: 'x+', farLateral: 0, transient: true, dockedAt: FIRST.departAt + 2,
    });
    den.meanwhile = () => {
      if (den.now < FIRST.departAt + GATE_CAST_OFF_DEFER_MS) return;
      writeDoorRecordTo(rooms.get(FERRY)!, HATCH, byHand);
      writeDoorRecordTo(rooms.get(DEN)!, GATE, other);
      den.meanwhile = null;
    };
    await fly(290, 340);
    expect(den.writes.filter((w) => !w.landed).map((w) => w.room).sort()).toEqual([DEN, FERRY]);
    expect(rooms.get(DEN)!.getMap('doors').get(GATE)).toEqual(other);
    expect(rooms.get(FERRY)!.getMap('doors').get(HATCH)).toEqual(byHand);
  });

  it('leaves a ferry alone whose room this computer has not, and takes it up once it has', async () => {
    const rooms = world();
    const ferry = rooms.get(FERRY)!;
    rooms.delete(FERRY);
    const { den, port, fly } = keepers(rooms);
    await fly(280, 340);
    expect(docks(new Map([...rooms, [FERRY, ferry]]))).toEqual({ ferry: DEN, den: FERRY, port: null });
    expect([...den.open, ...port.open]).toEqual([]);
    rooms.set(FERRY, ferry);
    expect(await fly(341, 600, () => begunAnew(rooms, 600).length > 0)).not.toBeNull();
  });
});
