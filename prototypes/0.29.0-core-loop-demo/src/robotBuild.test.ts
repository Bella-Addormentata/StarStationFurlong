/**
 * 🔧 Robots that are built of a room's materials (moduleBuildDoc.ts startRobot, robotDoc.ts Made):
 * what they take, what comes back, and what other jobs of the room and other games see of it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { addMaterialsTo, eachKind, materialList, noMaterials, type DoorBuild, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, noteCratedParts, readRoomBuilds, repairRobot, startModuleBuild, startRobot, takeRobotApart, tendModuleBuilds } from './moduleBuildDoc';
import { buildSteps, moduleBill } from './moduleSize';
import { ROBOT } from './recipes';
import { lostOf, repairOf } from './skills';
import {
  MAX_AT_DOCK, bindRobotDoc, builtIn, countBuilt, isBeingBuilt, isBroken, leaveDockEmpty, madeOf, moveRobot, releaseDock, robotsAtDock, sendRobotAway, skipRobotBuild, tendRobots,
  writeRobotConfig,
} from './robotDoc';

const who = vi.hoisted(() => ({ me: 'player-0' }));
vi.mock('./identity', async (real) => ({ ...(await real<object>()), getPlayerId: () => who.me }));

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
};

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const at = (min: number): number => T0 + min * MIN;
const mats = (m: Partial<Materials>): Materials => ({ ...noMaterials(), ...m });
const times = (m: Materials, n: number): Materials => eachKind((k) => m[k] * n);
const ROBIN = { key: 'robin-key', name: 'Robin' };

const bind = (doc: Y.Doc): Y.Doc => {
  for (const to of [bindFurnitureDoc, bindRobotDoc, bindModuleBuildDoc]) to(doc);
  return doc;
};
const dock = (id: string): void => {
  leaveDockEmpty(id, T0);
  writeFurnitureItem({ id, kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
};
/** As the game does it, once a second. */
const tend = (min: number): void => {
  tendRobots(at(min));
  tendModuleBuilds(at(min));
};
const module: Omit<DoorBuild, 'startedAt'> = {
  kind: 'new', roomId: 'module-a', name: 'Grand Lobby', dims: { cols: 2, rows: 2 }, doorId: 'east',
  pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a', farDoor: 'd:1', farWall: 'x-', farLateral: 0 }, steps: buildSteps(),
};
const told = (doc: Y.Doc): string[] => [...doc.getMap('moduleBuild').keys()].filter((key) => key.startsWith('done:robot:'));

let doc: Y.Doc;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  store.clear();
  doc = bind(new Y.Doc());
  dock('d1');
  return () => vi.useRealTimers();
});
const begin = (min = 0, dockId = 'd1'): string => {
  const before = robotsAtDock(dockId);
  expect(startRobot(dockId, ROBIN, ROBOT, at(min))).toBeNull();
  return robotsAtDock(dockId).find((id) => !before.includes(id))!;
};
const spare = (min = 0): Materials => readRoomBuilds(at(min)).spare;

it('takes what it is made of at once, and only what no open build here will use', () => {
  expect(startRobot('d1', ROBIN, ROBOT, T0)).toBe(`the room is short of ${materialList(ROBOT.takes)}`);
  addMaterials(addMaterialsTo(moduleBill(), mats({ ...ROBOT.takes, copper: 3 })), T0);
  startModuleBuild(module, T0);
  expect(startRobot('d1', ROBIN, ROBOT, at(1))).toBe('the room is short of 1 copper pipe');
  expect(robotsAtDock('d1')).toEqual([]);
  addMaterials(mats({ copper: 1 }), at(2));
  const id = begin(2);
  expect([madeOf(id), spare(2)]).toEqual([{ by: ROBIN, at: at(2), hours: ROBOT.hours, took: ROBOT.takes }, noMaterials()]);
  // The module has all of its own yet.
  expect(readRoomBuilds(at(2)).stock).toEqual(moduleBill());
});

it('gives them back however it goes: called off, taken apart, or with its dock', () => {
  addMaterials(ROBOT.takes, T0);
  for (const how of ['called off', 'taken apart', 'with its dock', 'with its dock, by a game from before'] as const) {
    const id = begin();
    if (how !== 'called off') skipRobotBuild();
    expect([isBeingBuilt(id), spare()], how).toEqual([how === 'called off', noMaterials()]);
    tend(0);
    expect(told(doc), how).toEqual([`done:robot:${id}`]);
    if (how === 'with its dock') releaseDock('d1');
    else if (how === 'with its dock, by a game from before') {
      // It knows of robots at a dock (v0.63.0's next), and not of how they were built.
      doc.getMap('robot').delete(`bot:${id}`);
    } else sendRobotAway(id);
    expect([robotsAtDock('d1'), spare()], how).toEqual([[], ROBOT.takes]);
    tend(0);
    expect([told(doc), builtIn(doc).robots, [...doc.getMap('robot').keys()]], how).toEqual([[], [], ['bot:d1']]);
  }
});

it('is told of to the games from before, which know no such robots, as something that is over', () => {
  addMaterials(times(ROBOT.takes, 3), T0);
  noteCratedParts('pack', { used: mats({ beam: 1 }), back: noMaterials() }, T0);
  const [a, b] = [begin(), begin(1)];
  tend(1);
  // What they reckon with: all that was put in, and what each `done:` took and gave back.
  const map = doc.getMap('moduleBuild');
  const theirs = (): Materials => [...map.entries()].reduce((left, [key, value]) => {
    if (key.startsWith('stock:')) return addMaterialsTo(left, value as Materials);
    if (!key.startsWith('done:')) return left;
    const { used, back } = value as { used: Materials; back: Materials };
    return eachKind((k) => left[k] - used[k] + back[k]);
  }, noMaterials());
  expect([told(doc).length, theirs()]).toEqual([2, spare(1)]);
  sendRobotAway(b);
  tend(2);
  expect([told(doc), theirs()]).toEqual([[`done:robot:${a}`], spare(2)]);
  // One that asked for less, of somebody who is good at it.
  const cheap = { ...madeOf(a)!, took: { ...ROBOT.takes, copper: 1 } };
  doc.getMap('robot').set(`made:${a}`, cheap);
  tend(3);
  expect([theirs(), spare(3)]).toEqual([spare(3), addMaterialsTo(times(ROBOT.takes, 2), mats({ copper: 3, beam: -1 }))]);
  // Nothing more to say.
  const wrote = vi.fn();
  doc.on('update', wrote);
  tend(4);
  expect(wrote).not.toHaveBeenCalled();
});

it('works on a module from the moment that it is ready, and not before', () => {
  addMaterials(addMaterialsTo(moduleBill(), ROBOT.takes), T0);
  const id = begin();
  writeRobotConfig(id, { routine: 'build' });
  startModuleBuild(module, T0);
  tend(7.9);
  expect(readRoomBuilds(at(7.9))).toMatchObject({ robots: [], builds: [{ state: 'robots', hours: 0 }] });
  vi.setSystemTime(at(8));
  tend(8);
  expect(readRoomBuilds(at(8))).toMatchObject({ robots: [id], builds: [{ state: 'working', crew: [id] }] });
  expect(readRoomBuilds(at(11)).builds[0].hours).toBeCloseTo(3);
  // Taken apart in the middle of it, what it did stays, and its parts are there for something else.
  vi.setSystemTime(at(14));
  sendRobotAway(id);
  tend(14);
  expect(readRoomBuilds(at(40))).toMatchObject({ spare: ROBOT.takes, builds: [{ state: 'robots', hours: 6 }] });
});

it('is refused where the dock is full, and nothing is taken for it', () => {
  addMaterials(times(ROBOT.takes, MAX_AT_DOCK + 1), T0);
  for (let i = 0; i < MAX_AT_DOCK; i++) begin();
  expect(startRobot('d1', ROBIN, ROBOT, T0)).toBe(`a dock takes ${MAX_AT_DOCK} robots at most`);
  expect(spare()).toEqual(ROBOT.takes);
});

it('📈 does nothing if it came out broken, until it is repaired, which takes some of the room’s materials for good', () => {
  addMaterials(times(ROBOT.takes, 2), T0);
  expect(startRobot('d1', ROBIN, { ...ROBOT, broken: true }, T0)).toBeNull();
  const [id] = robotsAtDock('d1');
  writeRobotConfig(id, { routine: 'build' });
  tend(8);
  expect([isBeingBuilt(id), isBroken(madeOf(id)!), readRoomBuilds(at(8)).robots, moveRobot(id, 'd2')]).toEqual([true, true, [], false]);
  // What the room lacks is not taken, and what it has is, once.
  const needs = repairOf(ROBOT.takes, ROBOT.level, 0);
  expect(repairRobot(id, mats({ beam: 9 }), at(8))).toBe('the room is short of 6 steel beams');
  expect([isBroken(madeOf(id)!), spare(8)]).toEqual([true, ROBOT.takes]);
  expect(repairRobot(id, needs, at(8))).toBeNull();
  expect([isBeingBuilt(id), readRoomBuilds(at(8)).robots, addMaterialsTo(spare(8), needs)]).toEqual([false, [id], ROBOT.takes]);
  // Taken apart later, it gives what it was made of. What the repair took is gone.
  takeRobotApart(id, at(9));
  tend(9);
  expect(addMaterialsTo(spare(9), needs)).toEqual(times(ROBOT.takes, 2));

  // A broken one that is taken apart gives all but what is of no use any more.
  expect(startRobot('d1', ROBIN, { ...ROBOT, broken: true }, at(9))).toBeNull();
  const [other] = robotsAtDock('d1');
  tend(17);
  takeRobotApart(other, at(17));
  tend(17);
  expect(addMaterialsTo(addMaterialsTo(spare(17), needs), lostOf(ROBOT.takes))).toEqual(times(ROBOT.takes, 2));
  // Called off before it is ready, nobody knows that it would have been, and all comes back.
  const was = spare(17);
  addMaterials(ROBOT.takes, at(17));
  expect(startRobot('d1', ROBIN, { ...ROBOT, broken: true }, at(17))).toBeNull();
  takeRobotApart(robotsAtDock('d1')[0], at(18));
  expect(spare(18)).toEqual(addMaterialsTo(was, ROBOT.takes));
});

it('📈 counts once for the skill of who had it built, as soon as it is ready', () => {
  addMaterials(times(ROBOT.takes, 2), T0);
  begin();
  begin();
  expect(countBuilt(ROBIN.key)).toEqual([]);
  tend(8);
  expect([countBuilt('bo-key'), countBuilt(ROBIN.key), countBuilt(ROBIN.key)]).toMatchObject([[], [{ took: ROBOT.takes }], []]);
  tend(16);
  expect([countBuilt(ROBIN.key), countBuilt(ROBIN.key)]).toMatchObject([[{ took: ROBOT.takes }], []]);
});

describe('two games that hear of each other only now and then', () => {
  /** The same numbers each time (mulberry32). */
  const draws = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('come to the same robots and materials, and none of either out of nothing', () => {
    const seen = new Map<string, number>();
    const tally = (what: string): void => { seen.set(what, (seen.get(what) ?? 0) + 1); };
    for (let run = 1; run <= 150; run++) {
      const r = draws(run);
      const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(r() * list.length)];
      const docs = [bind(new Y.Doc())];
      for (const id of ['d1', 'd2', 'd3']) dock(id);
      docs.push(bind(new Y.Doc()));
      Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
      let put = noMaterials();
      let min = 0;
      const agree = (where: string): void => {
        for (const [a, b] of [[0, 1], [1, 0]]) Y.applyUpdate(docs[a], Y.encodeStateAsUpdate(docs[b]));
        const views = docs.map((d) => {
          bind(d);
          const { robots } = builtIn(d);
          const repairs = [...d.getMap('moduleBuild').entries()].flatMap(([key, value]) => (key.startsWith('done:repair:') ? [(value as { used: Materials }).used] : []));
          const took = [...repairs, ...robots.map(({ made }) => made.took)].reduce(addMaterialsTo, noMaterials());
          const { stock, partial } = readRoomBuilds(at(min));
          expect([stock, partial], where).toEqual([eachKind((k) => Math.max(0, put[k] - took[k])), false]);
          return JSON.stringify([robots.sort((a, b) => (a.id < b.id ? -1 : 1)), stock, ['d1', 'd2', 'd3'].map(robotsAtDock)]);
        });
        expect(views[0], where).toBe(views[1]);
      };
      for (let step = 0; step < 40; step++) {
        const where = `run ${run}, step ${step}`;
        min += r() * 1.5;
        vi.setSystemTime(at(min));
        const turn = Math.floor(r() * 2);
        who.me = `player-${turn}`;
        const mine = bind(docs[turn]);
        const dockId = pick(['d1', 'd2', 'd3'].filter((id) => mine.getMap('furniture').has(id)));
        const robots = ['d1', 'd2', 'd3'].flatMap(robotsAtDock);
        const robot = pick(robots);
        const what = r();
        // (A clock may be some seconds off that of the other computer.)
        const now = at(min) + turn * 7000;
        if (what < 0.12) {
          const more = eachKind(() => Math.floor(r() * 6));
          put = addMaterialsTo(put, more);
          addMaterials(more, now);
        } else if (what < 0.4 && dockId) tally(startRobot(dockId, ROBIN, { ...ROBOT, ...(r() < 0.5 && { broken: true }) }, now) ? 'refused' : 'begun');
        else if (what < 0.5 && robot) {
          tally(isBeingBuilt(robot) ? 'called off' : 'taken apart');
          takeRobotApart(robot, now);
        } else if (what < 0.54 && robot && madeOf(robot) && isBroken(madeOf(robot)!)) {
          tally(repairRobot(robot, repairOf(ROBOT.takes, ROBOT.level, r() < 0.5 ? 0 : 100), now) ? 'not repaired' : 'repaired');
        } else if (what < 0.58 && robot && dockId) tally(moveRobot(robot, dockId, now) ? 'moved' : 'stays');
        else if (what < 0.66 && robot) writeRobotConfig(robot, { routine: r() < 0.5 ? 'build' : 'dig' });
        else if (what < 0.68) skipRobotBuild();
        else if (what < 0.7 && dockId) {
          tally('dock gone');
          releaseDock(dockId);
          deleteFurnitureItem(dockId);
        } else if (what < 0.85) {
          tendRobots(now);
          tendModuleBuilds(now);
        } else agree(where);
      }
      agree(`run ${run}, end`);
      for (let turn = 0; turn < 2; turn++) {
        for (const d of docs) {
          bind(d);
          tend(min + 100);
        }
        agree(`run ${run}, tended`);
      }
      // Nothing is left of those that are gone, and each that is there was told of.
      for (const d of docs) {
        const ids = builtIn(d).robots.map(({ id }) => id).sort();
        const [bots, made] = ['bot:built-', 'made:'].map((is) => [...d.getMap('robot').keys()].filter((key) => key.startsWith(is)).map((key) => key.replace(/^(bot|made):/, '')).sort());
        expect([bots, made, told(d).map((key) => key.slice(11)).sort()], `run ${run}`).toEqual([ids, ids, ids]);
        expect(builtIn(d).robots.every(({ made: { done } }) => done), `run ${run}`).toBe(true);
      }
    }
    expect(Object.fromEntries(seen)).toMatchObject({
      repaired: expect.any(Number), 'not repaired': expect.any(Number), begun: expect.any(Number), refused: expect.any(Number), 'called off': expect.any(Number), 'taken apart': expect.any(Number), moved: expect.any(Number),
      stays: expect.any(Number), 'dock gone': expect.any(Number),
    });
  });
});
