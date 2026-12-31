/**
 * 🧑‍🚀 Two rooms, one with crates and one that builds modules, and three players, who lose touch with either room now and then, and whose games
 * close in the middle of what they do. In a random order they fit parts to the modules by hand, take building materials out for the room,
 * begin builds and call them off, and end those that are done. Once all have heard of it all, everything there was is there still: in a crate,
 * among the room's materials, or in a module that was finished. Nothing is there twice.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: 0 }));
vi.mock('./identity', () => ({ getPlayerId: () => `key-${player.me}`, getPlayerName: () => `Player ${player.me}` }));
vi.mock('./keypair', () => ({ getIdentityPub: () => `key-${player.me}`, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { unitsOf } from './cargo';
import { bindCratesDoc, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { moveCargo, settleCrates } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { goesAs } from './fitKinds';
import { fitPart, settleFits, sitesIn, unitsAt } from './handFitHere';
import { MATERIALS, eachKind, isMaterials, jobIdOf, noMaterials, type Materials } from './moduleBuild';
import { bindModuleBuildDoc, builtModules, cancelModuleBuild, finishModuleBuild, readRoomBuilds, startModuleBuild, tendModuleBuilds } from './moduleBuildDoc';
import { buildSteps } from './moduleSize';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { bindWarehouseDoc } from './warehouseDoc';

const ROOMS = ['lock', 'hub'] as const;
type Room = (typeof ROOMS)[number];
const stores = [new Map<string, string>(), new Map<string, string>(), new Map<string, string>()];
const steps = buildSteps({ cols: 1, rows: 1 });
const PUT = { beam: 14, squaretube: 14, plate: 14, panel: 14, pipe: 10, roundtube: 10, insulation: 10 };
let clock = 0;

function draws(seed: number): (n: number) => number {
  let s = seed;
  return (n) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
}
function enter(room: Room, doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, room);
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindRobotDoc]) bind(doc);
}
function meet(a: Y.Doc, b: Y.Doc): void {
  for (const [from, to] of [[a, b], [b, a]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}
/** All there is of each material: in the crates of the one room, and by the records of both, with what went into finished modules. */
function allThereIs(whole: Record<Room, Y.Doc>): Materials {
  enter('lock', whole.lock);
  let sum = noMaterials();
  for (const { ore, owes } of crates()) for (const kind of Object.keys(PUT) as Array<keyof typeof PUT>) sum[goesAs(kind)!] += unitsOf(ore, kind) - unitsOf(owes, kind);
  for (const [key, value] of ROOMS.flatMap((room) => [...whole[room].getMap('moduleBuild').entries()])) {
    const { used, back } = value as { used?: Materials; back?: Materials };
    if (isMaterials(value)) sum = eachKind((kind) => sum[kind] + value[kind]);
    // (What a finished module took is in that module.)
    else if (used && back) sum = eachKind((kind) => sum[kind] + back[kind] - (key.startsWith('done:crates:') ? used[kind] : 0));
  }
  return sum;
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal('localStorage', { getItem: (k: string) => stores[player.me].get(k) ?? null, setItem: (k: string, v: string) => { stores[player.me].set(k, v); } });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
});

it('nothing is lost, and nothing is there twice', async () => {
  const seen = { fitted: 0, finished: 0, off: 0, byRobots: 0 };
  for (let seed = 0; seed < 60; seed++) {
    const pick = draws(seed);
    const log = [`seed ${seed}`];
    clock = 1_000_000_000_000;
    for (const store of stores) store.clear();
    const fresh = (): Y.Doc => Object.assign(new Y.Doc(), { clientID: 1 + pick(2 ** 30) });
    const whole = { lock: fresh(), hub: fresh() };
    enter('lock', whole.lock);
    for (const [i, share] of [0.5, 0.5].entries()) {
      const id = `crate-${i}`;
      writeCrate(id, { by: { key: `key-${i}`, name: `Player ${i}` }, at: 1, opens: 'all' }, { id, kind: 'cargo-crate', pos: { x: 1 + i * 3, z: 2 }, rot: 0, movable: true });
      noteCrateCount(id, 'stock', { in: { ...noOre(), ...Object.fromEntries(Object.entries(PUT).map(([kind, n]) => [kind, n * share])) }, out: noOre() });
    }
    enter('hub', whole.hub);
    if (seed % 3 === 0) writeFurnitureItem({ id: 'dock-1', kind: 'charging-dock', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    if (seed % 3 === 0) writeRobotConfig('dock-1', { routine: 'build' });
    const before = allThereIs(whole);
    const docs = stores.map(() => ({ lock: fresh(), hub: fresh() }));
    const out = stores.map(() => ({ lock: false, hub: false }));
    const tell = (who: number): void => { for (const room of ROOMS) if (!out[who][room]) meet(docs[who][room], whole[room]); };
    const play = (who: number, room: Room): void => { player.me = who; enter(room, docs[who][room]); };
    for (const who of [0, 1, 2]) tell(who);
    let made = 0;
    for (let i = 0; i < 90; i++) {
      const who = pick(3);
      clock += 1 + pick(30_000);
      tell(who);
      const copies = Object.fromEntries(ROOMS.map((room) => [room, Y.encodeStateAsUpdate(docs[who][room])]));
      const what = pick(20);
      if (what < 12) {
        play(who, 'lock');
        const { hub } = docs[who];
        const sites = sitesIn(hub, clock);
        const site = sites[pick(sites.length)];
        const open = site ? unitsAt(site).open : [];
        const unit = open[pick(Math.min(3, open.length))];
        if (!unit) continue;
        const kinds = (Object.keys(PUT) as Array<keyof typeof PUT>).filter((kind) => goesAs(kind) === unit.kind);
        for (let n = 0; n < 1 + pick(4); n++) {
          const no = open[open.indexOf(unit) + n]?.no ?? unit.no;
          const why = await fitPart({ room: 'hub', doc: hub, job: jobIdOf(site.record) }, no, { crate: `crate-${pick(2)}`, kind: kinds[pick(kinds.length)] }, clock);
          if (!why) seen.fitted++;
          log.push(`${who} fits ${no}: ${why ?? 'yes'}`);
        }
      } else if (what < 14) {
        play(who, 'lock');
        const kind = MATERIALS[pick(4)].kind === 'copper' ? 'pipe' : 'beam';
        log.push(`${who} takes ${kind}: ${await moveCargo(`crate-${pick(2)}`, 'out', kind, 1 + pick(3), { left: () => Infinity, editsRoom: () => true, back: noOre() })}`);
      } else if (what < 16) {
        play(who, 'hub');
        const roomId = `module-${++made}`;
        log.push(`${who} begins ${roomId}: ${startModuleBuild({ kind: 'new', roomId, name: 'Lab', dims: { cols: 1, rows: 1 }, doorId: ['east', 'west'][pick(2)], steps, pairing: { paired: true, connectedRoomAddress: `ssf://room#room=${roomId}` } }, clock) ?? 'yes'}`);
      } else if (what === 16) {
        play(who, 'hub');
        const { builds } = readRoomBuilds(clock);
        if (builds.length > 0 && pick(3) === 0) {
          cancelModuleBuild(jobIdOf(builds[0].record), clock);
          seen.off++;
          log.push(`${who} calls ${builds[0].record.roomId} off`);
        }
      } else if (what === 17) {
        const room = ROOMS[pick(2)];
        out[who][room] = !out[who][room] && pick(2) === 0;
      }
      play(who, 'hub');
      settleCrates();
      for (const job of builtModules(clock)) {
        if (!job.fitted) seen.byRobots++;
        finishModuleBuild(jobIdOf(job), clock);
        seen.finished++;
        log.push(`${who} finishes ${job.roomId}`);
      }
      // (The game closes, and one of its rooms, or both, never heard of what was just done.)
      if (pick(6) === 0) {
        for (const room of ROOMS) {
          if (pick(3) === 0) continue;
          docs[who][room] = fresh();
          Y.applyUpdate(docs[who][room], copies[room]);
        }
        log.push(`${who} is cut off`);
      } else if (pick(3) > 0) tell(who);
    }
    for (const one of out) [one.lock, one.hub] = [false, false];
    for (let round = 0; round < 3; round++) {
      for (const who of [0, 1, 2]) {
        tell(who);
        play(who, 'lock');
        settleCrates();
        settleFits('hub', docs[who].hub, clock);
        play(who, 'hub');
        tendModuleBuilds(clock);
        tell(who);
      }
    }
    expect(allThereIs(whole), log.join('\n')).toEqual(before);
    expect([...whole.hub.getMap('moduleBuild').keys()].filter((key) => key.startsWith('fit:') && !sitesIn(whole.hub, clock).some(({ record }) => key.includes(jobIdOf(record)))), log.join('\n')).toEqual([]);
  }
  expect(Math.min(seen.fitted / 500, seen.finished / 10, seen.off / 10), JSON.stringify(seen)).toBeGreaterThan(1);
}, 60_000);
