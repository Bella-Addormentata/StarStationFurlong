/**
 * 🛢️ The robots' jobs on the fuel tanks outside a module, in the docs: what is
 * in the way of a tank, how the jobs queue, where the materials are, and what
 * comes of two players at it before they hear of each other.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords, readAllDoorLayout, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { setDoorRecords } from './doorLayout';
import { bindDoorsDoc } from './doorsDoc';
import { bindExteriorDoc, readHullTanks, tanksIn } from './exteriorDoc';
import { DEFAULT_DIMS, bindFloorPlan, roomPlanArrived, writeCupolaWall, writeRoomDims } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { setChainBoxProvider } from './hull';
import { SURFACES, type HullSurface } from './hullSection';
import { endTankJob, hullNow, startTanks, startTanksOff, tankHits, tankInWay, tanksStanding, tanksToBe } from './hullTankJob';
import { addMaterialsTo, jobIdOf, noMaterials, type TankBuild, type TanksUp } from './moduleBuild';
import {
  addMaterials, bindModuleBuildDoc, cancelModuleBuild, doorsHeld, lengthBuild, readRoomBuilds, skipBuildStep, startModuleBuild, tankBuilds,
  tanksInHand, tendModuleBuilds,
} from './moduleBuildDoc';
import { endLengthJob, startLengthJob } from './moduleLengthDoc';
import { buildSteps, tanksBill, tankSteps } from './moduleSize';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { harvestIntoAtlas } from './stationAtlas';
import { bindWindowLayoutDoc, writeWindowLayout } from './windowLayoutDoc';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const LONG = { cols: 2, rows: 3 };
const THIN = { across: 3, long: 12 };
const FAT = { across: 6, long: 12 };
const SLOPES: HullSurface[] = ['roof-neg', 'roof-pos', 'basement-pos', 'basement-neg'];
const seed = (room: string) => `ssf://room#room=${room}`;

function bind(doc: Y.Doc): Y.Doc {
  bindFloorPlan(doc);
  bindFurnitureDoc(doc);
  bindDoorLayoutDoc(doc);
  bindWindowLayoutDoc(doc);
  bindRobotDoc(doc);
  bindModuleBuildDoc(doc);
  bindDoorsDoc(doc);
  bindExteriorDoc(doc);
  roomPlanArrived(doc);
  setDoorRecords(readAllDoorLayout().size ? readAllDoorLayout() : defaultDoorLayoutRecords());
  return doc;
}

/** Only these doors. */
function doors(...at: Array<[id: string, wall: DoorWall, lateral?: number]>): void {
  for (const [id, wall, lateral = 0] of at) writeDoorLayout({ id, wall, lateral, size: 'large', placed: true });
  setDoorRecords(readAllDoorLayout());
}

const copyOf = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};

/** Two games that each went on alone hear of each other. */
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

const sidesOf = (tanks: readonly { side: HullSurface }[]) => tanks.map(({ side }) => side);

/** The oldest job on the tanks, all its labor done. */
function worked(): TankBuild {
  const { record } = tankBuilds()[0];
  while (skipBuildStep(jobIdOf(record))) { /* on to the next step */ }
  return tankBuilds()[0].record;
}

/** The whole of a job, start to end. */
function up(sides: HullSurface[], size = THIN): void {
  expect(startTanks('hub', sides, size)).toBeNull();
  expect(endTankJob('hub', worked())).toBeNull();
}
function off(sides: HullSurface[]): void {
  expect(startTanksOff('hub', sides)).toBeNull();
  expect(endTankJob('hub', worked())).toBeNull();
}

// A job goes by the moment it began in, and all its hours take less than a
// millisecond here: so no two moments are the same one.
let moment = Date.now();
vi.spyOn(Date, 'now').mockImplementation(() => ++moment);

let doc: Y.Doc;
beforeEach(() => {
  store.clear();
  FURNITURE.length = 0;
  setChainBoxProvider(() => []);
  doc = bind(new Y.Doc());
  harvestIntoAtlas({ roomId: 'hub', name: 'HUB', doors: [] });
});

describe('building fuel tanks', () => {
  it('has them on the hull at the end and not before, and their materials out of the room as long as they are there', () => {
    addMaterials(addMaterialsTo(tanksBill(Array(4).fill(THIN)), { ...noMaterials(), plate: 5 }));
    expect(startTanks('hub', SLOPES, THIN)).toBeNull();
    const [{ record }] = tankBuilds();
    expect(record).toMatchObject({ kind: 'tanks', roomId: 'hub', name: '4 fuel tanks', dims: DEFAULT_DIMS });
    expect(record.tanks).toEqual(SLOPES.map((side) => ({ side, ...THIN, along: 0 })));
    expect([readHullTanks(), sidesOf(tanksToBe())]).toEqual([[], SLOPES]);
    expect(doorsHeld().size).toBe(0);

    expect(endTankJob('hub', worked())).toBeNull();
    expect(sidesOf(readHullTanks())).toEqual(SURFACES.filter((s) => SLOPES.includes(s)));
    expect(readHullTanks()[0]).toMatchObject({ side: 'roof-neg', ...THIN, along: 0, took: tanksBill([THIN]), job: jobIdOf(record) });
    expect([tankBuilds(), readRoomBuilds().stock]).toEqual([[], { ...noMaterials(), plate: 5 }]);

    off(['roof-neg', 'ridge']);
    expect(sidesOf(readHullTanks())).toEqual(['roof-pos', 'basement-pos', 'basement-neg']);
    expect(readRoomBuilds().stock).toEqual(addMaterialsTo(tanksBill([THIN]), { ...noMaterials(), plate: 5 }));
  });

  it('refuses a side as the rules do, by its name', () => {
    expect(startTanks('hub', ['ridge', 'roof-pos'], FAT)).toMatch(/^upper right: DOOR \d is in the wall next to it, .*3 m thick is the most$/);
    expect(startTanks('hub', ['wall-neg'], THIN)).toMatch(/^left wall: DOOR \d is in the way$/);
    expect(startTanks('hub', [], THIN)).toBe('no side is picked');
    expect(startTanksOff('hub', ['ridge'])).toBe('there is no tank there');
    expect(tankBuilds()).toEqual([]);
    up(['ridge'], FAT);
    expect(startTanks('hub', ['ridge'], THIN)).toBe('roof: there is a fuel tank already');
  });

  it('goes round doors, windows, cupolas and what is mounted outside', () => {
    writeRoomDims(2, 4);
    doors(['end', 'y-'], ['side', 'x+']);
    writeCupolaWall('y+');
    writeWindowLayout({ id: 'w', surface: 'roof-neg', along: 0, across: 2, w: 3, h: 1.8, r: 0.4 });
    FURNITURE.push(
      { id: 'small', kind: 'fuel-tank', pos: { x: -6.5, z: 4 }, rot: 3, movable: true },
      { id: 'thrust', kind: 'engine-block', pos: { x: 3, z: -12.5 }, rot: 2, movable: true },
    );
    const { run, taken } = hullNow();
    expect(run[0]).toBe(-12);
    expect(run[1]).toBeLessThan(12);
    expect(taken).toEqual([
      { side: 'wall-pos', from: -1.8, to: 1.8, name: expect.stringMatching(/^DOOR \d$/), door: true },
      { side: 'roof-neg', from: -1.8, to: 1.8, name: 'a window' },
      { side: 'wall-neg', from: 2.7, to: 5.3, name: 'a small tank' },
    ]);
    // No thicker than half a dock beside the wall with the door, as fat as
    // it goes on the other side, where the door in the end is no matter.
    expect(startTanks('hub', ['roof-pos'], FAT)).toMatch(/3 m thick is the most/);
    expect(startTanks('hub', ['basement-neg'], FAT)).toBeNull();
  });

  it('lies along a module that lies the other way round', () => {
    writeRoomDims(3, 2);
    doors(['side', 'y+']);
    expect(startTanks('hub', ['wall-neg'], { across: 6, long: 18 })).toBeNull();
    expect(startTanks('hub', ['wall-pos'], { across: 1.5, long: 6 })).toBeNull();
    expect(startTanks('hub', ['wall-pos'], { across: 1.5, long: 8 })).toMatch(/fuel tank already/);
    expect(Math.abs(tankBuilds()[1].record.tanks[0].along)).toBeCloseTo(4.8);
  });
});

describe('several jobs', () => {
  const T0 = 1_766_000_000_000;
  const at = (min: number) => T0 + min * 60_000;
  const robot = (id: string) => {
    writeFurnitureItem({ id, kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    writeRobotConfig(id, { routine: 'build' });
  };
  const job = (side: HullSurface): Omit<TanksUp, 'startedAt' | 'waived'> => ({
    kind: 'tanks', roomId: 'hub', name: '1 fuel tank', dims: DEFAULT_DIMS, tanks: [{ side, ...THIN, along: 0 }], steps: tankSteps([THIN]),
  });

  it('queue at different sides, and none loses its labor while the robots are on another', () => {
    const [{ hours, needs }] = tankSteps([THIN]);
    addMaterials(needs, at(0)); // brackets for one
    robot('dock');
    startModuleBuild(job('ridge'), at(0));
    startModuleBuild(job('floor'), at(1));
    expect(startModuleBuild(job('floor'), at(2))).toBe('the robots have work to do on the fuel tanks outside first');
    // The first has its brackets up, and waits for plates.
    tendModuleBuilds(at(10));
    expect(readRoomBuilds(at(10)).builds.map((b) => [b.state, b.hours])).toEqual([['materials', hours], ['materials', 0]]);
    // Brackets for the second: the robot goes there, and the first keeps its.
    addMaterials({ ...needs, plate: 0 }, at(10));
    tendModuleBuilds(at(30));
    expect(readRoomBuilds(at(30)).builds.map((b) => b.hours)).toEqual([hours, hours]);
    // All there is to the first, and the robot takes up where it left off.
    addMaterials(tanksBill([THIN]), at(30));
    expect(readRoomBuilds(at(31)).builds[0]).toMatchObject({ state: 'working', hours: hours + 1 });
  });

  it('are two when players out of touch begin them in the same millisecond', () => {
    addMaterials(tanksBill([THIN, THIN]), at(0));
    robot('dock');
    const far = copyOf(doc);
    startModuleBuild(job('ridge'), at(1));
    bind(far);
    startModuleBuild(job('floor'), at(1));
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      tendModuleBuilds(at(2));
      expect(tankBuilds(at(3)).map((b) => [sidesOf(b.record.tanks), b.state, b.hours])).toEqual([[['ridge'], 'working', 2], [['floor'], 'queued', 0]]);
      // v0.57.0 would clear these away, could it read them.
      expect([...d.getMap('moduleBuild').keys()].filter((key) => key.startsWith('labor:'))).toEqual([]);
    }
  });

  it('wait for a change of length, and that for them', () => {
    expect(startTanks('hub', ['floor'], THIN)).toBeNull();
    expect(startLengthJob('hub', 'y+', LONG)).toMatch(/fuel tanks outside first/);
    cancelModuleBuild(jobIdOf(tankBuilds()[0].record));
    expect(startLengthJob('hub', 'y+', LONG)).toBeNull();
    expect(startTanks('hub', ['floor'], THIN)).toBe('an end cap is off already');
  });

  it('go on beside a module being built at a door', () => {
    expect(startModuleBuild({
      kind: 'new', roomId: 'module-n', name: 'Casino', dims: DEFAULT_DIMS, doorId: 'south', steps: buildSteps(),
      pairing: { paired: true, connectedRoomAddress: seed('module-n'), farDoor: 'd:1', farWall: 'y-', farLateral: 0 },
    }, at(0))).toBeNull(); // the older one, however fast this goes
    expect(startTanks('hub', ['ridge'], FAT)).toBeNull();
    expect(readRoomBuilds().builds.map((b) => b.record.kind)).toEqual(['new', 'tanks']);
  });

  it('are none that make no sense', () => {
    const map = doc.getMap('moduleBuild');
    let min = 0;
    const put = (over: object) => {
      const good = { ...job('ridge'), startedAt: at(min++) };
      const b = { ...good, ...over } as TankBuild;
      map.set(`build:${jobIdOf(b.tanks ? b : good)}`, b);
    };
    const [tank] = job('ridge').tanks;
    put({ tanks: [] });
    put({ tanks: [tank, { ...tank, across: 1.5 }] }); // two to a side
    put({ tanks: [{ ...tank, side: 'end' }] });
    put({ tanks: [{ ...tank, across: 7 }] });
    put({ tanks: undefined });
    put({ back: noMaterials() }); // building gives nothing back
    put({ kind: 'tanksOff' }); // and taking off does
    put({ kind: 'tanksOff', back: noMaterials() }); // which one is to come off?
    expect(readRoomBuilds().builds).toEqual([]);
    put({});
    expect(readRoomBuilds().builds).toHaveLength(1);
  });
});

describe('what stands around the module', () => {
  /** The module 30 m long, and another one 3 m off its long wall x+, by one
   *  end of it. */
  const beside = (over: object = {}) => {
    writeRoomDims(2, 5);
    doors(['end', 'y-'], ['side', 'x+', 9]);
    harvestIntoAtlas({ roomId: 'lab', name: 'LAB', dims: DEFAULT_DIMS, doors: [], ...over });
    harvestIntoAtlas({
      roomId: 'hub', name: 'HUB', dims: { cols: 2, rows: 5 },
      doors: [{ doorId: 'side', targetSeed: seed('lab'), wall: 'x+', lateral: 9, farWall: 'x-', farLateral: 0 }],
    });
  };

  it('has other modules and their tanks in the way, and finds the room beside them', () => {
    beside();
    const [SLIM, WIDE] = [{ across: 1.5, long: 12 }, { across: 4.5, long: 12 }];
    const hits = tankHits('hub');
    expect(hits({ side: 'wall-pos', ...SLIM, along: 0 })).toBeNull();
    expect(hits({ side: 'wall-pos', ...WIDE, along: 0 })).toBe('LAB');
    expect(startTanks('hub', ['wall-pos'], WIDE)).toBeNull();
    expect(tankBuilds()[0].record.tanks[0].along).toBe(-3);
    cancelModuleBuild(jobIdOf(tankBuilds()[0].record));
    expect(startTanks('hub', ['wall-pos'], { ...WIDE, long: 20 })).toBe('right wall: it would run into LAB');
    beside({ tanks: [{ side: 'wall-neg', ...SLIM, along: 0 }] });
    expect(tankHits('hub')({ side: 'wall-pos', ...SLIM, along: 0 })).toBe('LAB');
  });

  it("has the module's own tubes in the way of what hangs as low", () => {
    doors(['end', 'y-']);
    setChainBoxProvider(() => [{ x0: 6, x1: 20, z0: -1.5, z1: 1.5 }]);
    expect(startTanks('hub', ['wall-pos'], { across: 1.5, long: 6 })).toMatch(/^right wall: it would run into one of this module's own tubes$/);
    expect(startTanks('hub', ['ridge', 'roof-pos'], FAT)).toBeNull();
  });

  it('knows the tank a new module would run into', () => {
    beside({ tanks: [{ side: 'ridge', ...FAT, along: 0 }, { side: 'wall-pos', ...FAT, along: 0 }] });
    const at = { x: -15, z: 0, rotY: 0, dims: DEFAULT_DIMS };
    expect(tankInWay('hub', at)).toBeNull();
    startTanks('hub', ['wall-neg'], FAT); // one that is going up counts
    expect(tankInWay('hub', at)).toBe('a fuel tank on this module');
    expect(tankInWay('hub', { ...at, x: 32, z: 9 })).toBe('a fuel tank on LAB');
    expect(tankInWay('hub', { ...at, x: 34, z: 9 })).toBeNull();
  });
});

describe('a new length', () => {
  it('leaves the tanks where they are, seen from outside', () => {
    doors(['end', 'y-']);
    up(['wall-pos', 'ridge']);
    expect(startLengthJob('hub', 'y+', LONG)).toBeNull();
    while (skipBuildStep()) { /* on to the next step */ }
    expect(endLengthJob('hub', lengthBuild()!.record)).toBeNull();
    expect(readHullTanks().map(({ along }) => along)).toEqual([-3, -3]);
  });

  it('can be told late to a game that has just put one up', () => {
    doors(['end', 'y-']);
    const far = copyOf(doc);
    startLengthJob('hub', 'y+', LONG);
    while (skipBuildStep()) { /* on to the next step */ }
    endLengthJob('hub', lengthBuild()!.record);
    bind(far);
    up(['ridge']);
    startTanks('hub', ['floor'], THIN);
    expect(readHullTanks()[0].along).toBe(0);
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      expect([readHullTanks()[0].along, tankBuilds()[0].record.tanks[0].along]).toEqual([-3, -3]);
    }
  });
});

describe('two players at it before they hear of each other', () => {
  /** Where they wrote the same thing, the other's word is the one that stays. */
  const both = (one: () => void, other: () => void): Y.Doc[] => {
    const far = copyOf(doc);
    far.clientID = doc.clientID + 1;
    one();
    bind(far);
    other();
    meet(doc, far);
    return [doc, far];
  };
  const HAVE = tanksBill(Array(4).fill(FAT));

  it('comes to one tank on a side, and it alone is paid for', () => {
    addMaterials(HAVE);
    for (const d of both(() => up(['ridge'], THIN), () => up(['ridge'], FAT))) {
      bind(d);
      const [tank, ...more] = readHullTanks();
      expect([more, addMaterialsTo(readRoomBuilds().stock, tank.took)]).toEqual([[], HAVE]);
      expect(tank.took).toEqual(tanksBill([tank]));
    }
    expect(tanksIn(doc)).toEqual(readHullTanks());
  });

  it('gives the materials of one taken off twice back once', () => {
    addMaterials(HAVE);
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => off(['ridge']), () => off(['ridge']))) {
      bind(d);
      expect(sidesOf(readHullTanks())).toEqual(['floor']);
      expect(addMaterialsTo(readRoomBuilds().stock, readHullTanks()[0].took)).toEqual(HAVE);
    }
  });

  it('leaves one that was put up after the other player took the old one off', () => {
    addMaterials(HAVE);
    up(['ridge'], FAT);
    for (const d of both(() => off(['ridge']), () => { off(['ridge']); up(['ridge'], THIN); })) {
      bind(d);
      expect(readHullTanks()).toMatchObject([{ side: 'ridge', ...THIN }]);
      expect(addMaterialsTo(readRoomBuilds().stock, tanksBill([THIN]))).toEqual(HAVE);
    }
  });

  it.each<[string, () => void, HullSurface[]]>([
    ['done', () => endTankJob('hub', worked()), ['ridge']],
    ['done, and its tank off again,', () => { endTankJob('hub', worked()); off(['ridge']); }, []],
    ['called off', () => cancelModuleBuild(jobIdOf(tankBuilds()[0].record)), []],
  ])('has a job %s for good, whatever the other still did on it', (_, over, left) => {
    addMaterials(HAVE);
    startTanks('hub', ['ridge'], FAT);
    for (const d of both(over, () => skipBuildStep())) {
      bind(d);
      tendModuleBuilds();
      expect([tankBuilds(), sidesOf(readHullTanks())]).toEqual([[], left]);
      expect([...d.getMap('moduleBuild').keys()]).toEqual([expect.stringMatching(/^stock:/)]);
    }
  });

  it('takes off the tanks it was to, and none that the other put in the place of one', () => {
    addMaterials(HAVE);
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge', 'floor']), () => { off(['ridge']); up(['ridge'], THIN); })) {
      bind(d);
      const job = tankBuilds()[0].record;
      expect([sidesOf(tanksInHand(job)), tanksStanding()]).toEqual([['floor'], [{ side: 'ridge', ...THIN, along: 0 }]]);
      // The new one can come off as well, by a job of its own.
      expect(startTanksOff('hub', ['ridge'])).toBeNull();
      expect([tankBuilds().map(({ record }) => sidesOf(tanksInHand(record))), tanksStanding()]).toEqual([[['floor'], ['ridge']], []]);
      expect(endTankJob('hub', worked())).toBeNull();
      expect(readHullTanks()).toMatchObject([{ side: 'ridge', ...THIN }]);
    }
  });

  it('builds on the sides that are left where the other was quicker on one, for the materials of those', () => {
    addMaterials(HAVE);
    for (const d of both(() => startTanks('hub', ['ridge', 'floor'], FAT), () => up(['ridge'], THIN))) {
      bind(d);
      expect([sidesOf(tanksInHand(tankBuilds()[0].record)), tanksStanding()]).toEqual([['floor'], [{ side: 'ridge', ...THIN, along: 0 }]]);
      expect(endTankJob('hub', worked())).toBeNull();
      expect(readHullTanks()).toMatchObject([{ side: 'ridge', ...THIN }, { side: 'floor', ...FAT }]);
      expect(addMaterialsTo(readRoomBuilds().stock, addMaterialsTo(tanksBill([THIN]), tanksBill([FAT])))).toEqual(HAVE);
    }
  });

  it('has nothing left to build when the other was quicker everywhere', () => {
    addMaterials(HAVE);
    for (const d of both(() => startTanks('hub', ['ridge'], FAT), () => up(['ridge'], THIN))) {
      bind(d);
      tendModuleBuilds();
      expect([tankBuilds(), readHullTanks()]).toMatchObject([[], [{ side: 'ridge', ...THIN }]]);
      expect([...d.getMap('moduleBuild').keys()]).toEqual([expect.stringMatching(/^stock:/)]);
    }
  });

  it('goes on taking off the others while the other builds in the place of one that is gone', () => {
    addMaterials(HAVE);
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge', 'floor']), () => { off(['ridge']); startTanks('hub', ['ridge'], THIN); })) {
      bind(d);
      tendModuleBuilds();
      expect(tankBuilds().map(({ record }) => [record.kind, sidesOf(tanksInHand(record))])).toEqual([['tanksOff', ['floor']], ['tanks', ['ridge']]]);
    }
  });

  it('has nothing left to take off when the other did', () => {
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge']), () => { off(['ridge']); up(['ridge'], THIN); })) {
      bind(d);
      expect([tankBuilds(), sidesOf(readHullTanks())]).toEqual([[], ['ridge', 'floor']]);
      tendModuleBuilds();
      expect([...d.getMap('moduleBuild').keys()].filter((key) => key.startsWith('build:'))).toEqual([]);
    }
  });

  it('says why a tank that is built cannot stay', () => {
    startTanks('hub', ['ridge'], FAT);
    const job = worked();
    writeWindowLayout({ id: 'w', surface: 'ridge', along: 0, across: 0, w: 2, h: 1, r: 0.2 });
    expect(endTankJob('hub', job)).toMatch(/^roof: a window is in the way/);
    expect([readHullTanks(), tankBuilds().length]).toEqual([[], 1]);
  });

  it('reads no tank that makes no sense', () => {
    const map = doc.getMap('exterior');
    const good = { side: 'ridge', ...THIN, along: 0, took: noMaterials(), job: 'hub@1' };
    for (const over of [{ side: 'floor' }, { across: 2 }, { took: undefined }, { took: { beam: -1 } }, { job: 5 }, { along: 'x' }]) {
      map.set('tank:ridge', { ...good, ...over });
      expect(readHullTanks(), JSON.stringify(over)).toEqual([]);
    }
    map.set('tank:ridge', good);
    expect(readHullTanks()).toEqual([good]);
  });
});
