/**
 * 🤖 The robots' records in the room doc: a construction or mining robot's goes
 * with its dock, however the dock went, as its hours are counted (labor.ts,
 * robotDig.ts), and what an older or later game stored is still read.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindFurnitureDoc, deleteFurnitureItem, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import {
  MAX_AT_DOCK, bindRobotDoc, buildRobotAt, builtIn, clearRobotConfig, configWorksOn, finishRobotsIn, isBeingBuilt, leaveDockEmpty, madeOf, moveRobot,
  readRobotConfig, releaseDock, releaseOrphanedDocks, robotHome, robotsAt, robotsAtDock, robotsWorkingOn, sendRobotAway, skipRobotBuild, subscribeRobot,
  tendRobots, writeRobotConfig,
} from './robotDoc';
import type { RobotConfig } from './robotDoc';

const dock = (id: string, over: object = {}) => ({ id, kind: 'charging-dock' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true, ...over });
const BUILDS = { routine: 'build' } as const;
const PRICE = { by: { key: 'robin', name: 'Robin' }, hours: 8, took: { beam: 3, plate: 2, insulation: 1, copper: 4 } };

/** One more robot at a dock, that was built there, set to this. */
function another(dockId: string, config: RobotConfig | null = null, now = Date.now()): string {
  const before = robotsAtDock(dockId);
  expect(buildRobotAt(dockId, PRICE, now)).toBe(true);
  skipRobotBuild();
  const [id] = robotsAtDock(dockId).filter((robot) => !before.includes(robot));
  if (config) writeRobotConfig(id, config);
  return id;
}

/** A room doc with these docks placed, every robot on construction. */
function roomWith(...ids: string[]): Y.Doc {
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindRobotDoc(doc);
  for (const id of ids) {
    writeFurnitureItem(dock(id));
    writeRobotConfig(id, BUILDS);
  }
  return doc;
}
const copyOf = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};

describe('what a robot is set to', () => {
  it('reads the Disassemble of older games as construction', () => {
    const map = roomWith('d1').getMap('robot');
    map.set('cfg:d1', { routine: 'disassemble', target: 'room-b', parked: true });
    expect(readRobotConfig('d1')).toEqual({ routine: 'build', parked: true });
    map.set('cfg:d1', { routine: 'disassemble', target: 'room-b' });
    expect(readRobotConfig('d1')).toEqual(BUILDS);
    expect(configWorksOn(map.get('cfg:d1'), 'build')).toBe(true);
    for (const bad of [{ routine: 'disassembled' }, { routine: 'disassemble', parked: 'yes' }, { routine: 'dance', script: 3 }, null, 7]) {
      map.set('cfg:d1', bad);
      expect(readRobotConfig('d1')).toBeNull();
    }
  });

  it('keeps the ore a mining robot is after, and takes one it does not know for any', () => {
    const map = roomWith('d1').getMap('robot');
    writeRobotConfig('d1', { routine: 'dig', ore: 'silica', parked: true });
    expect(readRobotConfig('d1')).toEqual({ routine: 'dig', ore: 'silica', parked: true });
    for (const ore of ['unobtainium', 7, null]) {
      map.set('cfg:d1', { routine: 'dig', ore });
      expect(readRobotConfig('d1')).toEqual({ routine: 'dig' });
      expect(configWorksOn(map.get('cfg:d1'), 'dig')).toBe(true);
    }
  });

  it('counts the robots at work whose docks stand in the room, in one bounded walk', () => {
    const doc = roomWith('d1', 'd2', 'd3');
    writeRobotConfig('d2', { routine: 'build', parked: true });
    writeRobotConfig('d3', { routine: 'dance' });
    writeRobotConfig('gone', BUILDS);
    expect(robotsWorkingOn(doc, 'build')).toEqual(new Set(['d1']));
    // A peer's junk after them.
    const map = doc.getMap('robot');
    doc.transact(() => {
      for (let i = 0; i < 3000; i++) map.set(`cfg:junk-${i}`, BUILDS);
    });
    const walk = map.entries.bind(map);
    let walked = 0;
    const entries = vi.spyOn(map, 'entries').mockImplementation(function* () {
      for (const e of walk()) {
        walked++;
        yield e;
      }
    });
    expect(robotsWorkingOn(doc, 'build')).toEqual(new Set(['d1']));
    expect([entries.mock.calls.length, walked]).toEqual([1, 1025]);
  });
});

it('says of each change whether it was made in this game', () => {
  const doc = roomWith('d1');
  const heard: boolean[] = [];
  const off = subscribeRobot((mine) => heard.push(mine));
  writeRobotConfig('d1', { routine: 'dance' });
  expect(heard).toEqual([true]);
  // Another game set the robot to mining and took its dock away: this one lets go of it.
  const other = copyOf(doc);
  other.getMap('robot').set('cfg:d1', { routine: 'dig' });
  other.getMap('furniture').delete('d1');
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
  expect(heard).toEqual([true, false, true]);
  bindRobotDoc(new Y.Doc());
  expect(heard).toEqual([true, false, true, false]);
  off();
});

describe('a construction robot whose dock is gone', () => {
  let doc: Y.Doc;
  beforeEach(() => { doc = roomWith('d1', 'd2'); });

  it('is off the job for good, on every client, whoever took the dock out', () => {
    // An older client's REMOVE, which doesn't release the robot: a plain
    // delete in its copy of the room doc, sent to this one.
    const older = copyOf(doc);
    older.getMap('furniture').delete('d2');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(older));
    expect([readRobotConfig('d1'), readRobotConfig('d2')]).toEqual([BUILDS, null]);
    // The release reaches the older client too, so a dock it puts back there
    // later starts unprogrammed as well.
    Y.applyUpdate(older, Y.encodeStateAsUpdate(doc));
    expect(older.getMap('robot').has('cfg:d2')).toBe(false);
    writeFurnitureItem(dock('d2'));
    expect(readRobotConfig('d2')).toBeNull();
  });

  it('is let go the same if it dug', () => {
    writeRobotConfig('d1', { routine: 'dig' });
    deleteFurnitureItem('d1');
    expect(readRobotConfig('d1')).toBeNull();
  });

  it('keeps any other routine for the dock to come back to', () => {
    writeRobotConfig('d2', { routine: 'dance' });
    deleteFurnitureItem('d2');
    releaseOrphanedDocks();
    expect(readRobotConfig('d2')).toEqual({ routine: 'dance' });
  });

  it("is let go when the room arrives, if nobody of this build saw it go, however much junk a peer put first", () => {
    const older = copyOf(doc);
    older.getMap('furniture').delete('d2');
    // A peer's junk reaches this client ahead of the room's records, so
    // every bounded walk stops before d2's.
    const junk = new Y.Doc();
    junk.transact(() => {
      for (let i = 0; i < 1024; i++) junk.getMap('robot').set(`junk-${i}`, i);
    });
    const here = roomWith();
    Y.applyUpdate(here, Y.encodeStateAsUpdate(junk));
    Y.applyUpdate(here, Y.encodeStateAsUpdate(older));
    expect([...here.getMap('robot').keys()].indexOf('cfg:d2')).toBeGreaterThanOrEqual(1024);
    expect(readRobotConfig('d2')).toEqual(BUILDS);
    releaseOrphanedDocks();
    expect([readRobotConfig('d1'), readRobotConfig('d2')]).toEqual([BUILDS, null]);
  });

  it('is let go once the room has arrived, never before, however late (source scan)', () => {
    // main.ts calls it after the post-sync harvest, once the room's state is
    // here: at once, or when it lands after the gate gave up waiting.
    const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
    const between = (text: string, from: string, to: string): string => {
      const start = text.indexOf(from);
      expect(start, `${from} not found`).toBeGreaterThan(-1);
      const end = text.indexOf(to, start + from.length);
      expect(end, `${to} not found after ${from}`).toBeGreaterThan(start);
      return text.slice(start, end);
    };
    const joined = between(main, 'void awaitInitialRoomState(SYNC_GATE_MS).then(() => {', 'refreshExteriorView();');
    expect(joined).toContain('if (epoch !== sessionEpoch || yjsSync !== sync) return;');
    const release = between(joined, 'onRoomStateReady(sync, () => {', '});');
    expect(release).toContain('if (epoch !== sessionEpoch || yjsSync !== sync) return;');
    expect(release).toContain('releaseOrphanedDocks();');
    expect(main.split('releaseOrphanedDocks()').length).toBe(2);
    const ready = between(main, 'function onRoomStateReady(sync: YjsSync, fn: () => void): void {', '\n}\n');
    expect(ready).toContain('if (initialRoomStateReady(sync)) {');
    expect(ready).toContain('if (done || !initialRoomStateReady(sync)) return;');
    expect(ready).toContain('roomMap.observe(check);');
    expect(ready).toContain('void sync.whenLinkedSynced.then(check);');
    expect(ready).not.toContain('setTimeout');
  });

  it('stays on it when the dock was only moved, or kept by a layout written whole', () => {
    const moved = dock('d1', { pos: { x: 3, z: 1 }, rot: 1 });
    writeFurnitureItem(moved);
    // Each key deleted and set again in one write.
    replaceAllFurniture([moved, dock('d2')]);
    expect([readRobotConfig('d1'), readRobotConfig('d2')]).toEqual([BUILDS, BUILDS]);
    // One that puts something else where a dock was takes its robot off.
    replaceAllFurniture([moved, dock('d2', { kind: 'sofa-front' })]);
    expect([readRobotConfig('d1'), readRobotConfig('d2')]).toEqual([BUILDS, null]);
  });
});

describe('🔌 robots that share a dock', () => {
  it('each dock comes with its own, and others join it in the order that they come', () => {
    roomWith('d1', 'd2');
    expect(robotsAtDock('d1')).toEqual(['d1']);
    expect(moveRobot('d2', 'd1', 20)).toBe(true);
    const third = another('d1', { routine: 'dig', ore: 'iron' }, 10);
    expect(robotsAt(['d1', 'd2'])).toEqual(new Map([['d1', ['d1', third, 'd2']], ['d2', []]]));
    expect([robotHome('d1'), robotHome('d2'), robotHome(third)]).toEqual(['d1', 'd1', 'd1']);
    expect(readRobotConfig(third)).toEqual({ routine: 'dig', ore: 'iron' });
  });

  it('a robot keeps its job as it moves, and is at work wherever it charges', () => {
    const doc = roomWith('d1', 'd2');
    moveRobot('d2', 'd1');
    expect(readRobotConfig('d2')).toEqual(BUILDS);
    expect(robotsWorkingOn(doc, 'build')).toEqual(new Set(['d1', 'd2']));
    writeRobotConfig('d2', { routine: 'serve', parked: true });
    expect([readRobotConfig('d2'), robotHome('d2')]).toEqual([{ routine: 'serve', parked: true }, 'd1']);
    clearRobotConfig('d2');
    expect([readRobotConfig('d2'), robotHome('d2')]).toEqual([null, 'd1']);
    writeRobotConfig('d2', BUILDS);
    moveRobot('d2', 'd2');
    expect([readRobotConfig('d2'), robotsAtDock('d1'), robotsAtDock('d2')]).toEqual([BUILDS, ['d1'], ['d2']]);
    expect([...doc.getMap('robot').keys()].sort()).toEqual(['cfg:d1', 'cfg:d2']);
  });

  it('takes no more than it has room for', () => {
    roomWith('d1', 'd2');
    for (let i = 1; i < MAX_AT_DOCK; i++) another('d1');
    expect([buildRobotAt('d1', PRICE), moveRobot('d2', 'd1'), robotHome('d2')]).toEqual([false, false, 'd2']);
  });

  it('one is sent away for good, and what it was set to goes with it', () => {
    const doc = roomWith('d1');
    const other = another('d1', BUILDS);
    sendRobotAway('d1');
    expect([robotsAtDock('d1'), robotHome('d1'), readRobotConfig('d1')]).toEqual([[other], null, null]);
    expect(robotsWorkingOn(doc, 'build')).toEqual(new Set([other]));
    sendRobotAway(other);
    expect([robotsAtDock('d1'), [...doc.getMap('robot').keys()]]).toEqual([[], ['bot:d1']]);
  });

  it('those at a dock that is taken out go with it', () => {
    for (const how of ['here', 'while away'] as const) {
      const doc = roomWith('d1', 'd2');
      moveRobot('d2', 'd1');
      const other = another('d1', { routine: 'serve' });
      if (how === 'here') {
        releaseDock('d1');
        expect(robotsWorkingOn(doc, 'build'), 'before the dock is gone').toEqual(new Set());
      }
      if (how === 'while away') {
        const copy = copyOf(doc);
        copy.getMap('furniture').delete('d1');
        bindFurnitureDoc(copy);
        bindRobotDoc(copy);
        releaseOrphanedDocks();
      } else deleteFurnitureItem('d1');
      // The dock that d2 came with stands yet, and has it again.
      expect([robotHome('d2'), readRobotConfig('d2'), readRobotConfig(other)], how).toEqual(['d2', null, null]);
    }
  });

  it('…but not where a peer took it out who may not, as the games put it back', () => {
    const doc = roomWith('d1', 'd2');
    moveRobot('d2', 'd1');
    const other = another('d1', { routine: 'serve' });
    const dock = doc.getMap('furniture').get('d1');
    deleteFurnitureItem('d1');
    expect(robotsWorkingOn(doc, 'build')).toEqual(new Set());
    doc.getMap('furniture').set('d1', dock);
    expect([robotsAtDock('d1').length, robotHome('d2'), readRobotConfig('d2'), readRobotConfig(other)]).toEqual([3, 'd1', null, { routine: 'serve' }]);
  });

  it('reads a peer\'s junk as no robot at all', () => {
    const map = roomWith('d1').getMap('robot');
    for (const [i, bad] of [null, 7, 'd1', {}, { dock: 3 }, { dock: 'x'.repeat(500) }].entries()) map.set(`bot:junk-${i}`, bad);
    map.set('bot:odd', { dock: 'd1', since: 'then', routine: 'conquer' });
    expect(robotsAtDock('d1')).toEqual(['d1', 'odd']);
    expect(readRobotConfig('odd')).toBeNull();
  });
});

describe('🔧 robots that are built at a dock', () => {
  const MIN = 60_000;
  const T0 = 1_800_000_000_000;
  const READY = T0 + 8 * MIN;
  const mapOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('robot');
  /** A room with an empty dock, and what begins there on a robot. */
  const emptyDock = (): Y.Doc => {
    const doc = roomWith();
    leaveDockEmpty('d1', T0);
    writeFurnitureItem(dock('d1'));
    return doc;
  };
  const begin = (now = T0, dockId = 'd1'): string => {
    const before = robotsAtDock(dockId);
    expect(buildRobotAt(dockId, PRICE, now)).toBe(true);
    return robotsAtDock(dockId).find((id) => !before.includes(id))!;
  };

  it('a dock can come without a robot, and builds one in its time', () => {
    const doc = emptyDock();
    expect([robotsAtDock('d1'), robotHome('d1')]).toEqual([[], null]);
    const id = begin();
    expect([robotsAtDock('d1'), robotHome(id), madeOf(id)]).toEqual([[id], 'd1', { ...PRICE, at: T0 }]);
    // It can be set to something meanwhile, and is at work on that once it is ready.
    writeRobotConfig(id, BUILDS);
    tendRobots(READY - 1);
    expect([isBeingBuilt(id), robotsWorkingOn(doc, 'build')]).toEqual([true, new Set()]);
    const heard = vi.fn();
    subscribeRobot(heard);
    tendRobots(READY);
    tendRobots(READY + 1);
    expect([isBeingBuilt(id), robotsWorkingOn(doc, 'build'), readRobotConfig(id), heard.mock.calls.length]).toEqual([false, new Set([id]), BUILDS, 1]);
    expect(madeOf(id)).toEqual({ ...PRICE, at: T0, done: true });
  });

  it('one at a time, and those that wait move up as one before them is called off', () => {
    emptyDock();
    const [a, b, c] = [begin(), begin(T0 + MIN), begin(T0 + 2 * MIN)];
    const at = (): Array<number | null> => [a, b, c].map((id) => madeOf(id) && (madeOf(id)!.at - T0) / MIN);
    expect(at()).toEqual([0, 8, 16]);
    sendRobotAway(b);
    tendRobots(T0 + 3 * MIN);
    expect(at()).toEqual([0, null, 8]);
    sendRobotAway(a);
    tendRobots(T0 + 5 * MIN);
    expect(at()).toEqual([null, null, 5]);
    tendRobots(T0 + 13 * MIN);
    expect([isBeingBuilt(c), madeOf(c)?.at]).toEqual([false, T0 + 5 * MIN]);
    // Another dock has its own to build meanwhile.
    writeFurnitureItem(dock('d2'));
    expect(madeOf(begin(T0, 'd2'))?.at).toBe(T0);
  });

  it('stays where it is until it is ready, and keeps what it took as it moves', () => {
    emptyDock();
    writeFurnitureItem(dock('d2'));
    const id = begin();
    expect([moveRobot(id, 'd2'), robotHome(id)]).toEqual([false, 'd1']);
    expect([skipRobotBuild(), skipRobotBuild(), moveRobot(id, 'd2'), robotsAtDock('d2')]).toEqual([true, false, true, ['d2', id]]);
    expect(madeOf(id)).toMatchObject(PRICE);
  });

  it('is gone for good with its dock, and as it is sent away', () => {
    for (const how of ['released', 'sent away', 'while away'] as const) {
      const doc = emptyDock();
      const id = begin();
      writeRobotConfig(id, BUILDS);
      if (how === 'released') releaseDock('d1');
      else if (how === 'sent away') sendRobotAway(id);
      else {
        doc.getMap('furniture').delete('d1');
        // (The games may put the dock back, and then it is there as before.)
        expect(builtIn(doc).robots).toHaveLength(1);
        releaseOrphanedDocks();
      }
      expect([[...mapOf(doc).keys()], builtIn(doc).robots], how).toEqual([['bot:d1'], []]);
    }
  });

  it('keeps what a later game wrote with it, and asks nobody for more than they paid', () => {
    const doc = emptyDock();
    const id = begin();
    const cheap = { by: { key: 'kim', name: 'Kim', sig: 'x' }, at: T0, hours: 5.5, took: { ...PRICE.took, beam: 2 }, tool: 'welder', quality: { grade: 3 } };
    mapOf(doc).set(`made:${id}`, cheap);
    expect(finishRobotsIn(doc, T0 + 5.5 * MIN - 1)).toBe(false);
    expect(finishRobotsIn(doc, T0 + 5.5 * MIN)).toBe(true);
    expect(mapOf(doc).get(`made:${id}`)).toEqual({ ...cheap, done: true });
    expect(madeOf(id)).toEqual({ by: { key: 'kim', name: 'Kim' }, at: T0, hours: 5.5, took: { ...PRICE.took, beam: 2 }, done: true });
  });

  it('leaves nothing half gone where two games wrote of one in the same moment', () => {
    // One takes it apart while the other, who has yet to hear of that, sets it to something.
    for (const late of ['sets it', 'sees it ready'] as const) {
      const doc = emptyDock();
      const id = begin();
      const other = copyOf(doc);
      sendRobotAway(id);
      if (late === 'sets it') mapOf(other).set(`bot:${id}`, { dock: 'd1', since: T0, routine: 'dig' });
      else finishRobotsIn(other, READY);
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
      expect(builtIn(doc).robots, late).toEqual([]);
      tendRobots(READY);
      expect([...mapOf(doc).keys()], late).toEqual(['bot:d1']);
    }
  });

  it("takes a peer's junk for no robot that was built, and sets a clock that is wrong right", () => {
    const doc = emptyDock();
    const id = begin();
    const right = mapOf(doc).get(`made:${id}`) as object;
    for (const bad of [null, 7, {}, { ...right, took: { beam: -1 } }, { ...right, hours: 0 }, { ...right, hours: 1e9 }, { ...right, at: 'now' }]) {
      mapOf(doc).set(`made:${id}`, bad);
      expect([madeOf(id), builtIn(doc).robots], JSON.stringify(bad)).toEqual([null, []]);
    }
    mapOf(doc).set(`made:${id}`, { ...right, by: 7, at: T0 + 1e9 });
    tendRobots(T0 + MIN);
    expect(madeOf(id)).toEqual({ by: { key: '', name: 'Somebody' }, at: T0 + MIN, hours: 8, took: PRICE.took });
  });
});
