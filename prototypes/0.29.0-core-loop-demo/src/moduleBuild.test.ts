/**
 * 🏗️ Building a module in steps, taking it apart and changing its length: how
 * far the materials let it get, how the robots' hours add up, and the room
 * doc that keeps both.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { benchSteps } from './benchRecipes';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import {
  MAX_MATERIAL, STEP_WORDS, addMaterialsTo, billOf, buildAnnouncement, buildStatusText, eachKind, isBuildSteps, isMaterials, jobIdOf, materialList,
  movedOn, noMaterials, percentDone, progressAt, readNews, reachOf, shareOut, stillShort, totalHours,
  type BuildKind, type DoorBuild, type LengthBuild, type Materials,
} from './moduleBuild';
import {
  MAX_BUILD_SCAN, addMaterials, bindModuleBuildDoc, buildAtDoor, buildSettled, buildsOff, builtModules, cancelModuleBuild, cratedLeft, cratedParts,
  doorHeldBy, doorsHeldIn, finishModuleBuild, lengthBuild, noteCratedParts, readRoomBuilds, skipBuildStep, spareIn, startModuleBuild, subscribeModuleBuilds,
  tendModuleBuilds,
} from './moduleBuildDoc';
import { newsOf } from './moduleBuildNews';
import { VAT_STEPS, apartSteps, buildSteps, lengthSteps, moduleBill, ringsBill, hullSteps, hullOffSteps } from './moduleSize';
import { bindRobotDoc, clearRobotConfig, releaseOrphanedDocks, writeRobotConfig } from './robotDoc';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const MIN = 60_000;
/** The doc's times are whole epoch ms; the tests count minutes from here. */
const T0 = 1_766_000_000_000;
const at = (min: number) => T0 + min * MIN;
const mats = (m: Partial<Materials>): Materials => ({ ...noMaterials(), ...m });

const SIZE = { cols: 2, rows: 2 };
const LONG = { cols: 2, rows: 3 };
const record = (over: Partial<DoorBuild> = {}): DoorBuild => ({
  kind: 'new', roomId: 'module-a', name: 'Grand Lobby', dims: SIZE, doorId: 'east',
  pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a', farDoor: 'd:1', farWall: 'x-', farLateral: 0 },
  steps: buildSteps(), startedAt: T0, ...over,
});
/** Taking that module apart, and what comes of it. */
const apart = (over: Partial<DoorBuild> = {}): DoorBuild => record({ kind: 'apart', steps: apartSteps(SIZE), back: moduleBill(), ...over });
/** The room's own module, another 6 m long. */
const longer = (over: Partial<LengthBuild> = {}): LengthBuild => ({
  kind: 'longer', roomId: 'home', name: 'Hub', dims: SIZE, to: LONG, end: 'y+', steps: lengthSteps(SIZE, LONG), startedAt: T0, ...over,
});
const shorter = (over: Partial<LengthBuild> = {}): LengthBuild =>
  longer({ kind: 'shorter', dims: LONG, to: SIZE, steps: lengthSteps(LONG, SIZE), back: ringsBill(LONG, SIZE), ...over });
const TANK = { across: 3, long: 12 };
const PANEL = { kind: 'wing', wide: 12, long: 18 } as const;

describe('what a job takes', () => {
  it('has a word for every step of every job', () => {
    const steps: Record<BuildKind, number> = {
      new: buildSteps().length, apart: apartSteps(SIZE).length, longer: lengthSteps(SIZE, LONG).length, shorter: lengthSteps(LONG, SIZE).length,
      tanks: hullSteps([TANK]).length, tanksOff: hullOffSteps([TANK]).length,
      panels: hullSteps([PANEL]).length, panelsOff: hullOffSteps([PANEL]).length,
      vat: VAT_STEPS.length, make: benchSteps({ hours: 4 }).length,
    };
    for (const kind of Object.keys(steps) as BuildKind[]) expect(STEP_WORDS[kind], kind).toHaveLength(steps[kind]);
  });

  it('gets as far as its scarcest material, step by step', () => {
    const steps = buildSteps();
    expect(reachOf(steps, moduleBill())).toEqual({ hours: 48, step: 4, short: noMaterials() });
    // Nothing at hand: nothing can start.
    expect(reachOf(steps, noMaterials())).toEqual({ hours: 0, step: 0, short: mats({ beam: 16 }) });
    // Half the frame's beams: the frame gets half way, however much else there is.
    expect(reachOf(steps, mats({ beam: 8, plate: 99, insulation: 99, copper: 99 }))).toEqual({ hours: 6, step: 0, short: mats({ beam: 8 }) });
    // The frame whole, then the rings go only as far as their plates.
    expect(reachOf(steps, mats({ beam: 24, plate: 2 }))).toEqual({ hours: 14, step: 1, short: mats({ plate: 6 }) });
    // A step's materials are its own: the hull has none of the rings' plates.
    expect(reachOf(steps, mats({ beam: 24, plate: 8, insulation: 8, copper: 8 }))).toEqual({ hours: 20, step: 2, short: mats({ plate: 16 }) });
  });

  it('says where the labor so far gets it', () => {
    const steps = buildSteps();
    expect(progressAt(steps, 0)).toEqual({ step: 0, part: 0, whole: 0 });
    expect(progressAt(steps, 6)).toEqual({ step: 0, part: 0.5, whole: 6 / 48 });
    // A step's end is the next one's start.
    expect(progressAt(steps, 12)).toEqual({ step: 1, part: 0, whole: 0.25 });
    expect(progressAt(steps, 48)).toEqual({ step: 4, part: 0, whole: 1 });
    expect(progressAt(steps, 99).step).toBe(4);
  });

  it('gives the oldest build what it needs first', () => {
    const a = record();
    const b = record({ roomId: 'module-b', doorId: 'west', startedAt: at(5) });
    const shares = shareOut(mats({ beam: 30, plate: 40 }), [a, b]);
    expect(shares.get('module-a')).toEqual(mats({ beam: 24, plate: 32 }));
    expect(shares.get('module-b')).toEqual(mats({ beam: 6, plate: 8 }));
  });

  it('refuses counts and steps no game writes', () => {
    expect(isMaterials(mats({ beam: 3 }))).toBe(true);
    for (const bad of [null, 3, {}, { beam: 1 }, mats({ beam: -1 }), mats({ beam: 1.5 }), mats({ beam: NaN }), { ...noMaterials(), wood: 1 }]) {
      expect(isMaterials(bad)).toBe(false);
    }
    expect(isBuildSteps(buildSteps())).toBe(true);
    for (const bad of [[], [{ hours: -1, needs: noMaterials() }], [{ hours: Infinity, needs: noMaterials() }], [{ hours: 1 }], Array(9).fill(buildSteps()[0])]) {
      expect(isBuildSteps(bad)).toBe(false);
    }
  });

  it('names materials the way a player reads them', () => {
    expect(materialList(noMaterials())).toBe('');
    expect(materialList(mats({ beam: 1 }))).toBe('1 steel beam');
    expect(materialList(mats({ beam: 8, plate: 1, copper: 2 }))).toBe('8 steel beams, 1 hull plate and 2 copper pipes');
  });
});

describe('a room building modules', () => {
  let doc: Y.Doc;

  const dock = (id: string) => writeFurnitureItem({ id, kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  /** Run `fn` with the clock at a minute of the test. */
  const when = (min: number, fn: () => void) => {
    vi.setSystemTime(at(min));
    fn();
  };
  const robot = (id: string, min: number) => when(min, () => {
    dock(id);
    writeRobotConfig(id, { routine: 'build' });
  });
  const start = (over: Partial<DoorBuild> = {}, min = 0) => startModuleBuild(record(over), at(min));
  const casino = { roomId: 'module-b', name: 'Casino', doorId: 'west' };
  const bind = (d: Y.Doc) => {
    bindFurnitureDoc(d);
    bindRobotDoc(d);
    bindModuleBuildDoc(d);
  };
  const read = (min: number) => readRoomBuilds(at(min));
  const first = (min: number) => read(min).builds[0];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    store.clear();
    doc = new Y.Doc();
    bind(doc);
    return () => vi.useRealTimers();
  });

  it('is built by its robots, faster with more of them', () => {
    addMaterials(moduleBill(), at(0));
    robot('dock-1', 0);
    expect(start()).toBeNull();
    expect(first(0)).toMatchObject({ state: 'working', crew: ['dock-1'], progress: { step: 0, part: 0 } });
    expect(first(12).progress).toEqual({ step: 1, part: 0, whole: 0.25 });
    // Three more from minute 12: the 36 hours left take 9 minutes.
    for (const d of ['dock-2', 'dock-3', 'dock-4']) robot(d, 12);
    expect(first(14).progress).toMatchObject({ step: 2, part: 0 });
    expect(first(20).state).toBe('working');
    expect(first(21)).toMatchObject({ state: 'built', crew: [], progress: { step: 4, whole: 1 } });
    // No later than that, however long nobody looks.
    expect(first(5000).state).toBe('built');
  });

  it('goes only as far as the materials allow, and on again when more arrive', () => {
    robot('dock-1', 0);
    start();
    expect(first(3)).toMatchObject({ state: 'materials', progress: { step: 0, part: 0 }, reach: { short: mats({ beam: 16 }) } });
    // Eight beams at minute 10: half the frame, six minutes of work.
    addMaterials(mats({ beam: 8 }), at(10));
    expect(first(13)).toMatchObject({ state: 'working', progress: { step: 0, part: 0.25 } });
    expect(first(16)).toMatchObject({ state: 'materials', progress: { step: 0, part: 0.5 } });
    // The wait is no labor: the rest of the frame takes its own six minutes.
    addMaterials(mats({ beam: 8 }), at(40));
    expect(first(40)).toMatchObject({ state: 'working', progress: { step: 0, part: 0.5 } });
    expect(first(43).progress).toEqual({ step: 0, part: 0.75, whole: 9 / 48 });
    expect(first(60)).toMatchObject({ state: 'materials', progress: { step: 1, part: 0 } });
    expect(first(60).reach.short).toEqual(mats({ beam: 8, plate: 8 }));
  });

  it('keeps its labor whatever part of a step the materials allow', () => {
    const steps = buildSteps(LONG);
    const some = mats({ beam: 34, plate: 3 });
    const { hours } = reachOf(steps, some);
    expect(Number.isInteger(hours * MIN)).toBe(false);
    robot('dock-1', 0);
    addMaterials(some, at(0));
    start({ dims: LONG, steps });
    for (const min of [30, 60]) {
      tendModuleBuilds(at(min));
      expect(first(min)).toMatchObject({ state: 'materials', hours });
    }
    addMaterials(moduleBill(LONG), at(70));
    expect(first(71)).toMatchObject({ state: 'working', hours: expect.closeTo(hours + 1, 4) });
  });

  it('waits for a robot, and pauses when the last one stops', () => {
    addMaterials(moduleBill(), at(0));
    start();
    expect(first(5)).toMatchObject({ state: 'robots', progress: { step: 0, part: 0 } });
    robot('dock-1', 5);
    when(8, () => writeRobotConfig('dock-1', { routine: 'build', parked: true }));
    expect(first(30)).toMatchObject({ state: 'robots', progress: { step: 0, part: 0.25 } });
    when(30, () => writeRobotConfig('dock-1', { routine: 'build' }));
    expect(first(33).progress.part).toBe(0.5);
    // Its dock put away, it leaves with its hours counted.
    when(36, () => { clearRobotConfig('dock-1'); deleteFurnitureItem('dock-1'); });
    expect(first(99)).toMatchObject({ state: 'robots', progress: { step: 0, part: 0.75 } });
  });

  it('counts no time a dock was gone before its robot was let go', () => {
    addMaterials(moduleBill(), at(0));
    robot('dock-1', 0);
    start();
    // Another game took the dock out; nobody here saw it until minute 30.
    doc.getMap('furniture').delete('dock-1');
    when(30, () => releaseOrphanedDocks());
    expect(first(30).progress.part).toBe(0);
    robot('dock-1', 30);
    expect(first(33).progress.part).toBe(0.25);
  });

  it('sends the robots to the next build from the moment they came free, seen or not', () => {
    addMaterials(addMaterialsTo(moduleBill(), moduleBill()), at(0));
    robot('dock-1', 0);
    robot('dock-2', 0);
    start();
    start(casino, 1);
    expect(read(10).builds.map((b) => b.state)).toEqual(['working', 'queued']);
    // The first took 24 minutes. Nobody was here until minute 30.
    expect(tendModuleBuilds(at(30))).toBe(true);
    expect(read(30).builds.map((b) => b.state)).toEqual(['built', 'working']);
    expect(read(30).builds[1].progress).toEqual({ step: 1, part: 0, whole: 0.25 });
    // Settled: nothing more to write while they work.
    expect(tendModuleBuilds(at(31))).toBe(false);
    // Two whole builds behind them, both read as built.
    expect(tendModuleBuilds(at(99))).toBe(true);
    expect(read(99).builds.map((b) => b.state)).toEqual(['built', 'built']);
    expect(tendModuleBuilds(at(99))).toBe(false);
  });

  it('settles the whole line before a robot leaves it or joins it', () => {
    addMaterials(addMaterialsTo(moduleBill(), moduleBill()), at(0));
    robot('dock-1', 0);
    start();
    start(casino, 1);
    // The first took 48 minutes, the second had it from then on. Nobody was
    // here until it was stopped at minute 60.
    when(60, () => writeRobotConfig('dock-1', { routine: 'build', parked: true }));
    expect(read(70).builds.map((b) => [b.state, b.hours])).toEqual([['built', 48], ['robots', 12]]);
    when(70, () => writeRobotConfig('dock-1', { routine: 'build' }));
    robot('dock-2', 76);
    expect(read(91).builds[1]).toMatchObject({ state: 'built', hours: 48 });
    expect(read(90).builds[1]).toMatchObject({ state: 'working', hours: 46 });
  });

  it('is told of at the other modules as it stands here, with nobody in the room', () => {
    addMaterials(addMaterialsTo(addMaterialsTo(moduleBill(), moduleBill()), mats({ beam: 8 })), at(0));
    robot('dock-1', 0);
    robot('dock-2', 0);
    start();
    start(casino, 1);
    start({ roomId: 'module-c', name: 'Lab', doorId: 'south' }, 2);
    const news = read(4).builds.map(newsOf);
    for (const min of [4, 20, 24, 30, 47, 48, 50, 51, 99]) {
      const there = movedOn(news, at(min)).map((n) => readNews(n, 'HUB', at(min)));
      tendModuleBuilds(at(min));
      const here = read(min).builds;
      expect(there.map((n) => n.percent)).toEqual(here.map(percentDone));
      expect(there.map((n) => n.stalled)).toEqual(here.map((b) => b.state !== 'working' && b.state !== 'built'));
    }
    expect(movedOn(news, at(99)).map((n) => readNews(n, 'HUB', at(99)).percent)).toEqual([100, 100, 12]);
  });

  it('works on what it has materials for, and comes back to the oldest', () => {
    robot('dock-1', 0);
    addMaterials(mats({ beam: 24, plate: 8 }), at(0));
    start();
    // The first can get through its rings (20 min) and no further; a second
    // one, given beams of its own, gets the robot then.
    addMaterials(mats({ beam: 16 }), at(1));
    start(casino, 1);
    tendModuleBuilds(at(26));
    expect(read(26).builds.map((b) => b.state)).toEqual(['materials', 'working']);
    expect(read(26).builds[1].progress.part).toBe(0.5);
    // Its hull arrives: the robot leaves the second with its hours kept.
    addMaterials(mats({ plate: 24, insulation: 8, copper: 16 }), at(26));
    expect(read(30).builds.map((b) => [b.state, b.progress.step, b.progress.part])).toEqual([['working', 2, 0.25], ['queued', 0, 0.5]]);
  });

  it('takes its materials when it is done, and gives them back when called off', () => {
    addMaterials(addMaterialsTo(moduleBill(), mats({ beam: 5 })), at(0));
    robot('dock-1', 0);
    start();
    expect(read(1)).toMatchObject({ stock: { beam: 29 }, spare: mats({ beam: 5 }) });
    cancelModuleBuild('module-a', at(5));
    expect(read(5)).toMatchObject({ builds: [], spare: { beam: 29, plate: 32 } });
    // The same module again starts from nothing.
    start({}, 6);
    expect(first(7).progress.part).toBeCloseTo(1 / 12);
    finishModuleBuild('module-a', at(60));
    expect(read(60)).toMatchObject({ builds: [], stock: mats({ beam: 5 }) });
    // Ended twice (two games at once) takes them once.
    finishModuleBuild('module-a', at(61));
    expect(read(61).stock).toEqual(mats({ beam: 5 }));
    expect([...doc.getMap('moduleBuild').keys()].filter((k) => k.startsWith('labor:'))).toEqual([]);
  });

  it('knows what its open builds are still short of, and what none of them will use, in any room’s records', () => {
    expect([stillShort(read(0)), spareIn(doc)]).toEqual([noMaterials(), noMaterials()]);
    addMaterials(mats({ beam: 5, plate: 100 }), at(0));
    start();
    start(casino, 1);
    const bill = addMaterialsTo(moduleBill(), moduleBill());
    expect(stillShort(read(1))).toEqual({ ...bill, beam: bill.beam - 5, plate: 0 });
    expect(spareIn(doc)).toEqual(mats({ plate: 100 - bill.plate }));
    bind(new Y.Doc());
    expect([read(1).spare, spareIn(doc)]).toEqual([noMaterials(), mats({ plate: 100 - bill.plate })]);
  });

  it('counts what players put into crates of its materials, and took out of crates for it, as their packs do', () => {
    addMaterials(mats({ beam: 10, copper: 4 }), at(0));
    expect(cratedParts('p1')).toEqual({ used: noMaterials(), back: noMaterials() });
    noteCratedParts('p1', { used: mats({ beam: 6 }), back: mats({ plate: 3 }) }, at(1));
    expect(read(1)).toMatchObject({ stock: mats({ beam: 4, copper: 4, plate: 3 }), builds: [] });
    expect(cratedParts('p1')).toEqual({ used: mats({ beam: 6 }), back: mats({ plate: 3 }) });
    // It is all there ever was each time, and so nothing new for as long as that is no more.
    const wrote = vi.fn();
    doc.on('update', wrote);
    for (const beam of [5, 6]) noteCratedParts('p1', { used: mats({ beam }), back: mats({ plate: 3 }) }, at(2));
    expect(wrote).not.toHaveBeenCalled();
    noteCratedParts('p1', { used: mats({ beam: 2, copper: 1 }), back: noMaterials() }, at(3));
    expect(cratedParts('p1')).toEqual({ used: mats({ beam: 6, copper: 1 }), back: mats({ plate: 3 }) });
    // Two who had not heard of each other took more than there was: the next ones make up for that.
    noteCratedParts('p2', { used: mats({ beam: 9 }), back: noMaterials() }, at(4));
    expect(read(4).stock).toEqual(mats({ copper: 3, plate: 3 }));
    addMaterials(mats({ beam: 7 }), at(5));
    expect(read(5).stock).toEqual(mats({ beam: 2, copper: 3, plate: 3 }));
    // More than a record can say is written down once, and what makes no sense is none.
    wrote.mockClear();
    for (let i = 0; i < 3; i++) noteCratedParts('p3', { used: noMaterials(), back: mats({ beam: 9e9 }) }, at(6));
    expect([wrote.mock.calls.length, cratedParts('p3').back.beam]).toEqual([1, 1_000_000]);
    doc.getMap('moduleBuild').set('done:crates:p4', { job: 'crates:p4', used: { beam: 3 }, back: 'all' });
    expect(cratedParts('p4')).toEqual({ used: noMaterials(), back: noMaterials() });
  });

  it('knows how much more of that it can note: nothing beyond what a record may say, or where not all records can be read', () => {
    const all = eachKind(() => MAX_MATERIAL);
    expect(cratedLeft('p1')).toEqual({ used: all, back: all });
    noteCratedParts('p1', { used: mats({ beam: MAX_MATERIAL - 3 }), back: mats({ plate: MAX_MATERIAL }) }, at(1));
    expect([cratedLeft('p1'), cratedLeft('p2')]).toEqual([{ used: { ...all, beam: 3 }, back: { ...all, plate: 0 } }, { used: all, back: all }]);
    // With as many records as one read takes there is none left for another pack; with one more nobody can tell any more.
    const map = doc.getMap('moduleBuild');
    const none = { used: noMaterials(), back: noMaterials() };
    while (map.size < MAX_BUILD_SCAN) map.set(`junk:${map.size}`, 0);
    expect([read(2).partial, cratedLeft('p1').used.beam, cratedLeft('p2')]).toEqual([false, 3, none]);
    map.set('junk', 0);
    expect([read(2).partial, cratedLeft('p1'), cratedLeft('p2')]).toEqual([true, none, none]);
  });

  it('tells whoever listens of each change, and whether it was this game’s own', () => {
    const told = vi.fn();
    const off = subscribeModuleBuilds(told);
    addMaterials(mats({ beam: 1 }), at(0));
    robot('dock-1', 0);
    expect(told.mock.calls).toEqual([[true], [true]]);
    told.mockClear();
    const far = new Y.Doc();
    far.getMap('moduleBuild').set('stock:bo', mats({ beam: 3 }));
    far.getMap('robot').set('robot:dock-2', { routine: 'build' });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(far));
    expect(told.mock.calls).toEqual([[false], [false]]);
    told.mockClear();
    bind(new Y.Doc());
    expect(told.mock.calls).toEqual([[false]]);
    off();
    addMaterials(mats({ beam: 1 }), at(1));
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('holds one build to a door', () => {
    start();
    expect(start({ roomId: 'module-b' }, 1)).toMatch(/already being built at this door/);
    expect(doorHeldBy('east')).toEqual(record());
    expect(doorHeldBy('west')).toBeUndefined();
    expect([...doorsHeldIn(doc)]).toEqual([['east', record()]]);
    expect(buildAtDoor('east', at(1))?.record.roomId).toBe('module-a');
    expect(buildAtDoor('west', at(1))).toBeNull();
    // Two players at once, each before the other's arrived: the older stands.
    doc.getMap('moduleBuild').set('build:module-c', record({ roomId: 'module-c', startedAt: at(2) }));
    expect(read(3).builds.map((b) => b.record.roomId)).toEqual(['module-a']);
    expect(tendModuleBuilds(at(3))).toBe(true);
    expect(doc.getMap('moduleBuild').has('build:module-c')).toBe(false);
  });

  it('has the DEV menu wave a step through, materials and all', () => {
    expect(skipBuildStep(undefined, at(0))).toBe(false);
    start();
    for (const [step, hours] of [[1, 12], [2, 20], [3, 36]]) {
      expect(skipBuildStep(undefined, at(1))).toBe(true);
      expect(first(1).progress).toEqual({ step, part: 0, whole: hours / 48 });
    }
    // Half way through a step, the half done stands and the rest is waived.
    robot('dock-1', 1);
    addMaterials(mats({ plate: 8, copper: 8 }), at(1));
    expect(first(7).progress).toMatchObject({ step: 3, part: 0.5 });
    skipBuildStep(undefined, at(7));
    expect(first(7).state).toBe('built');
    // What v0.57.0 waved through it kept in the job itself.
    cancelModuleBuild('module-a', at(8));
    doc.getMap('moduleBuild').set('build:module-b', record({ ...casino, startedAt: at(8), waived: 12 }));
    expect(read(8).builds.map((b) => b.progress.step)).toEqual([1]);
    skipBuildStep(undefined, at(8));
    expect(read(8).builds.map((b) => b.progress.step)).toEqual([2]);
  });

  it('leaves alone what goes with a job that it can not read, a newer one', () => {
    const map = doc.getMap('moduleBuild');
    map.set('build:home@5', { ...longer({ startedAt: 5 }), kind: 'wider' });
    map.set('labor:["home","dock-1",5,1]', { roomId: 'home', dockId: 'dock-1', startedAt: 5, ms: 0, asOf: at(0), working: true });
    map.set('waived:home@5', 3);
    expect(tendModuleBuilds(at(1))).toBe(false);
    map.delete('build:home@5');
    expect(tendModuleBuilds(at(1))).toBe(true);
    expect([...map.keys()]).toEqual([]);
  });

  it('merges what two players do at once', () => {
    const far = new Y.Doc();
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    const mine = Y.encodeStateVector(doc);
    addMaterials(mats({ beam: 16 }), at(0));
    // The other player's game, with an id of its own, adds beams too.
    far.getMap('moduleBuild').set('stock:someone-else', mats({ beam: 8 }));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(far, mine));
    expect(read(0).stock).toEqual(mats({ beam: 24 }));
  });

  it('has a robot that two players set to a build each work on the older one', () => {
    addMaterials(addMaterialsTo(moduleBill(), moduleBill()), at(0));
    robot('dock-1', 0);
    const far = new Y.Doc();
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    // Each starts one before the other's has arrived.
    start({}, 2);
    bind(far);
    start(casino, 1);
    expect(first(5)).toMatchObject({ state: 'working', hours: 4 });
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(far));
    for (const d of [far, doc]) {
      bind(d);
      expect(tendModuleBuilds(at(11))).toBe(true);
      expect(read(13).builds.map((b) => [b.record.name, b.state, b.hours])).toEqual([['Casino', 'working', 12], ['Grand Lobby', 'queued', 0]]);
    }
    // One robot's hours, not two: the second is done 48 minutes after the first.
    tendModuleBuilds(at(200));
    expect(tendModuleBuilds(at(200))).toBe(false);
    const labor = [...doc.getMap('moduleBuild').values()].filter((v) => (v as { dockId?: string }).dockId) as Array<{ asOf: number }>;
    expect(labor.map((w) => w.asOf).sort()).toEqual([at(49), at(97)]);
  });

  it('counts the time on the younger build from before the robot went to the older', () => {
    addMaterials(addMaterialsTo(moduleBill(), moduleBill()), at(0));
    robot('dock-1', 0);
    start();
    start(casino, 1);
    const map = doc.getMap('moduleBuild');
    for (const key of [...map.keys()]) if (key.startsWith('labor:')) map.delete(key);
    const labor = (roomId: string, over: object) => map.set(`labor:${JSON.stringify([roomId, 'dock-1', 7])}`, { roomId, dockId: 'dock-1', ms: 0, working: true, ...over });
    labor('module-a', { startedAt: T0, asOf: at(20) });
    labor('module-b', { startedAt: at(1), asOf: at(15) });
    expect(tendModuleBuilds(at(30))).toBe(true);
    expect(read(30).builds.map((b) => [b.state, b.hours])).toEqual([['working', 10], ['queued', 5]]);
  });

  it("keeps both games' word on the robots after a time apart", () => {
    addMaterials(addMaterialsTo(moduleBill(), moduleBill()), at(0));
    robot('dock-1', 0);
    robot('dock-2', 0);
    start();
    start(casino, 1);
    const far = new Y.Doc();
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    // The first module is done at minute 24 and the robots go on to the next,
    // in either game. Each then has one of them stopped, unheard by the other.
    const stop = (dockId: string, min: number) => when(min, () => writeRobotConfig(dockId, { routine: 'build', parked: true }));
    tendModuleBuilds(at(24));
    stop('dock-1', 30);
    bind(far);
    tendModuleBuilds(at(24));
    stop('dock-2', 31);
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(far));
    for (const d of [far, doc]) {
      bind(d);
      tendModuleBuilds(at(35));
      expect(read(40).builds.map((b) => [b.state, b.hours])).toEqual([['built', 48], ['robots', 6 + 7]]);
    }
    // Whoever settles them next leaves one record of each.
    when(40, () => writeRobotConfig('dock-1', { routine: 'build' }));
    stop('dock-1', 41);
    expect(read(50).builds[1].hours).toBe(14);
    const keys = [...doc.getMap('moduleBuild').keys()].filter((k) => k.startsWith('labor:["module-b","dock-1"'));
    expect(keys).toHaveLength(1);
  });

  it('takes a module apart for nothing, and has its materials after that', () => {
    robot('dock-1', 0);
    expect(startModuleBuild(apart(), at(0))).toBeNull();
    expect(doorHeldBy('east')).toBeDefined();
    // The module is one job's at a time, whatever the door.
    expect(start({ doorId: 'west' }, 1)).toMatch(/already being taken apart/);
    expect(first(23)).toMatchObject({ state: 'working', reach: { short: noMaterials() } });
    expect(read(23).stock).toEqual(noMaterials());
    expect(first(24)).toMatchObject({ state: 'built', progress: { whole: 1 } });
    // The plates and beams come off as it ends, not before.
    expect(read(24).stock).toEqual(noMaterials());
    const job = jobIdOf(apart());
    finishModuleBuild(job, at(25));
    finishModuleBuild(job, at(26));
    expect(read(26)).toMatchObject({ builds: [], stock: moduleBill() });
    // They build the next one.
    start({ roomId: 'module-b' }, 30);
    expect(first(31)).toMatchObject({ state: 'working', reach: { step: 4 } });
  });

  it('leaves a module whole when taking it apart is called off, and can begin again', () => {
    robot('dock-1', 0);
    startModuleBuild(apart(), at(0));
    cancelModuleBuild(jobIdOf(apart()), at(10));
    expect(read(10)).toMatchObject({ builds: [], stock: noMaterials() });
    expect(buildsOff()).toEqual([]); // no connection to give back
    startModuleBuild(apart(), at(20));
    expect(first(21).hours).toBe(1);
  });

  it('works on the length of its own module, one change at a time', () => {
    robot('dock-1', 0);
    addMaterials(billOf(lengthSteps(SIZE, LONG)), at(0));
    expect(startModuleBuild(longer(), at(0))).toBeNull();
    expect(startModuleBuild(longer({ end: 'y-' }), at(1))).toMatch(/end cap is off already/);
    expect(lengthBuild(at(1))?.record).toMatchObject({ end: 'y+', to: LONG });
    // It is at no door, and holds up none.
    expect(doorsHeldIn(doc).size).toBe(0);
    start(casino, 2);
    const hours = totalHours(longer().steps);
    expect(read(hours).builds.map((b) => b.state)).toEqual(['built', 'materials']);
    finishModuleBuild(jobIdOf(longer()), at(hours));
    expect(read(hours).stock).toEqual(noMaterials());
    // Shorter again: the ring that comes out is there to use.
    startModuleBuild(shorter({ startedAt: at(100) }), at(100));
    finishModuleBuild(jobIdOf(shorter({ startedAt: at(100) })), at(150));
    expect(read(150).stock).toEqual(ringsBill(LONG, SIZE));
  });

  it('counts once what two players each did before hearing of the other', () => {
    addMaterials(billOf(lengthSteps(SIZE, LONG)), at(0));
    const far = new Y.Doc();
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    const both = (min: number) => {
      for (const job of [apart({ startedAt: at(min) }), longer({ startedAt: at(min) })]) {
        expect(startModuleBuild(job, at(min))).toBeNull();
        finishModuleBuild(jobIdOf(job), at(min + 30));
      }
    };
    both(0);
    bind(far);
    both(40); // begun when the other was long done
    Y.applyUpdate(far, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(far));
    for (const d of [far, doc]) {
      bind(d);
      expect(read(80).stock).toEqual(moduleBill());
    }
    // Joined to the station once more, the module can come apart once more.
    startModuleBuild(apart({ startedAt: at(90) }), at(90));
    finishModuleBuild(jobIdOf(apart({ startedAt: at(90) })), at(120));
    expect(read(120).stock).toEqual(addMaterialsTo(moduleBill(), moduleBill()));
  });

  it('reads no job that makes no sense', () => {
    const map = doc.getMap('moduleBuild');
    const put = (b: DoorBuild | LengthBuild, over: object = {}) => map.set(`build:${jobIdOf(b)}`, { ...b, ...over });
    put(record(), { back: moduleBill() }); // a new module gives nothing back
    put(apart({ roomId: 'module-b', doorId: 'west' }), { back: undefined });
    put(longer(), { to: { cols: 3, rows: 2 } }); // the diameter stays
    put(longer({ startedAt: at(1) }), { to: SIZE });
    put(longer({ startedAt: at(2) }), { end: 'x+' }); // a side
    put(shorter({ startedAt: at(3) }), { to: LONG });
    put(record({ roomId: 'module-c', doorId: 'south' }), { kind: 'wider' });
    put(record({ roomId: 'module-d', doorId: 'north' }), { dims: { cols: 2, rows: 6 } });
    expect(read(5).builds).toEqual([]);
    put(record());
    put(longer());
    expect(read(5).builds.map((b) => b.record.kind)).toEqual(['longer', 'new']);
  });

  it('keeps word of a build that is off for whoever started it', () => {
    start();
    start(casino, 1);
    cancelModuleBuild('module-b', at(2));
    cancelModuleBuild('module-b', at(3)); // twice is once
    cancelModuleBuild('module-x', at(3)); // no build of this room
    expect(buildsOff()).toEqual(['module-b']);
    buildSettled('module-b');
    expect(buildsOff()).toEqual([]);
    // Begun at a door where another player's was first, unheard of until now.
    doc.getMap('moduleBuild').set('build:module-c', record({ roomId: 'module-c', startedAt: at(1) }));
    tendModuleBuilds(at(3));
    expect(read(3).builds.map((b) => b.record.roomId)).toEqual(['module-a']);
    expect(buildsOff()).toEqual(['module-c']);
    // Joined to its door as another player called it off: it is there.
    finishModuleBuild('module-a', at(60));
    doc.getMap('moduleBuild').set('off:module-a', at(60));
    expect(buildsOff()).toEqual(['module-c']);
  });

  it('reads past junk, and holds still once there is too much of it', () => {
    addMaterials(moduleBill(), at(0));
    robot('dock-1', 0);
    const map = doc.getMap('moduleBuild');
    map.set('build:x', { roomId: 'x' });
    map.set('build:module-z', record({ roomId: 'module-y' }));
    map.set('build:bad-door', record({ roomId: 'bad-door', doorId: 'nowhere' }));
    map.set('build:no-seed', { ...record({ roomId: 'no-seed' }), pairing: { paired: false, retiredAddress: '' } });
    map.set('stock:peer', { beam: -5 });
    map.set('done:x#0', null);
    map.set('done:module-a#0', { job: 'module-a', used: { beam: 1 }, back: noMaterials() });
    map.set('labor:x', { roomId: 'module-a' });
    start();
    expect(read(6).builds.map((b) => b.record.roomId)).toEqual(['module-a']);
    expect(first(6).progress.part).toBe(0.5);
    expect(builtModules(at(6))).toEqual([]);
    expect(builtModules(at(48))).toEqual([record()]);
    map.set('off:module-x', at(5));
    expect(buildsOff()).toEqual(['module-x']);
    for (let i = 0; i < MAX_BUILD_SCAN; i++) map.set(`junk:${i}`, i);
    expect(buildsOff()).toEqual([]);
    expect(read(6).partial).toBe(true);
    expect([read(6).builds.length, spareIn(doc), stillShort({ ...read(6), stock: noMaterials() })]).toEqual([1, null, noMaterials()]);
    expect(startModuleBuild(record({ roomId: 'module-b', doorId: 'west' }), at(7))).toMatch(/can't all be read/);
    expect(tendModuleBuilds(at(99))).toBe(false);
    expect(builtModules(at(99))).toEqual([]);
  });
});

describe('what it says', () => {
  const facts = (over: Record<string, unknown> = {}) => ({ record: record(), state: 'working', crew: ['a', 'b'], progress: progressAt(buildSteps(), 6), have: moduleBill(), reach: reachOf(buildSteps(), moduleBill()), hours: 6, ...over }) as never;

  it('says what a build is doing and what it is short of', () => {
    expect(buildStatusText(facts())).toBe('2 robots at work, about 21 min to go.');
    expect(buildStatusText(facts({ crew: ['a'], reach: { hours: 10, step: 0, short: mats({ beam: 2 }) } }))).toBe('1 robot at work. The materials last about 4 min more.');
    expect(buildStatusText(facts({ state: 'materials', crew: [], reach: { hours: 6, step: 0, short: mats({ beam: 8 }) } }))).toBe('Out of materials. This step needs 8 steel beams more. Players can fit its parts by hand, outside in a space suit.');
    expect(buildStatusText(facts({ state: 'robots', crew: [] }))).toMatch(/No construction robot.*by hand/);
    // (That is for new modules: nothing else is put up by hand.)
    expect(buildStatusText(facts({ state: 'robots', crew: [], record: apart() }))).toBe('No construction robot in this room to work on it.');
    expect(buildStatusText(facts({ state: 'queued', crew: [] }), { busyWith: 'Casino' })).toBe('Waiting its turn: the robots are on Casino.');
    expect(buildStatusText(facts({ state: 'built', crew: [] }), { blocked: 'this module is in flight' })).toBe('Built. Not joined to the door yet: this module is in flight.');
    expect(percentDone(facts())).toBe(12);
    // All but done is not done.
    expect(percentDone(facts({ progress: progressAt(buildSteps(), 47.99) }))).toBe(99);
    const done = { state: 'built', crew: [] };
    expect(buildStatusText(facts({ ...done, record: apart() }))).toBe('Taken apart. Clearing it away.');
    expect(buildStatusText(facts({ ...done, record: shorter() }), { blocked: 'something stands in the way' }))
      .toBe("The end cap is back on. It can't be closed up yet: something stands in the way.");
  });

  it('has a robot speak as a step begins and as the materials give out, once each', () => {
    const one = buildAnnouncement(facts(), undefined)!;
    expect(one.text).toBe('🏗️ FRAME: welding the ribs and beams.');
    expect(buildAnnouncement(facts({ progress: progressAt(buildSteps(), 7) }), one.said)).toBeNull();
    const two = buildAnnouncement(facts({ progress: progressAt(buildSteps(), 13) }), one.said)!;
    expect(two.text).toMatch(/^🏗️ RINGS AND FLOOR: /);
    const out = buildAnnouncement(facts({ state: 'materials', progress: progressAt(buildSteps(), 13), reach: { hours: 13, step: 1, short: mats({ plate: 7 }) } }), two.said)!;
    expect(out.text).toBe('🏗️ Out of materials. I need 7 hull plates more.');
    expect(buildAnnouncement(facts({ state: 'queued' }), out.said)).toBeNull();
  });
});
