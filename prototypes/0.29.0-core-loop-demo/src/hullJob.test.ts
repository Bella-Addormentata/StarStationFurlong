/**
 * 🛢️ ☀️ The robots' jobs on the outside of a module, in the docs: what is in the
 * way of a fuel tank or a solar panel, how the jobs queue, where the materials
 * are, and what comes of two players at it before they hear of each other.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords, readAllDoorLayout, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { setDoorRecords } from './doorLayout';
import { bindDoorsDoc } from './doorsDoc';
import { bindExteriorDoc, readFittings, readHullPanels, readHullTanks, tanksIn } from './exteriorDoc';
import { DEFAULT_DIMS, bindFloorPlan, roomPlanArrived, writeCupolaWall, writeRoomDims } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { setChainBoxProvider } from './hull';
import { SURFACES, type HullSurface } from './hullSection';
import {
  doorRefusedByHull, endHullJob, fittingInWay, fittingsStanding, fittingsToBe, hullHits, hullNow, startPanels, startPanelsOff, startTanks,
  startTanksOff,
} from './hullJob';
import type { PanelSize } from './hullPanel';
import { fromKept, isHullTank, toKept, type HullTank, type TankSize } from './hullTank';
import { addMaterialsTo, fittingsOn, jobIdOf, noMaterials, type HullBuild, type TankBuild, type TanksUp } from './moduleBuild';
import {
  addMaterials, bindModuleBuildDoc, cancelModuleBuild, doorsHeld, lengthBuild, readRoomBuilds, skipBuildStep, startModuleBuild, hullBuilds,
  inHand, tendModuleBuilds,
} from './moduleBuildDoc';
import { endLengthJob, startLengthJob } from './moduleLengthDoc';
import { buildSteps, hullBill, hullSteps } from './moduleSize';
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
function worked(): HullBuild {
  const { record } = hullBuilds()[0];
  while (skipBuildStep(jobIdOf(record))) { /* on to the next step */ }
  return hullBuilds()[0].record;
}

/** The whole of a job, start to end. */
function up(sides: HullSurface[], size = THIN): void {
  expect(startTanks('hub', sides, size)).toBeNull();
  expect(endHullJob('hub', worked())).toBeNull();
}
function off(sides: HullSurface[]): void {
  expect(startTanksOff('hub', sides)).toBeNull();
  expect(endHullJob('hub', worked())).toBeNull();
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
    addMaterials(addMaterialsTo(hullBill(Array(4).fill(THIN)), { ...noMaterials(), plate: 5 }));
    expect(startTanks('hub', SLOPES, THIN)).toBeNull();
    const [{ record }] = hullBuilds();
    expect(record).toMatchObject({ kind: 'tanks', roomId: 'hub', name: '4 fuel tanks', dims: DEFAULT_DIMS });
    expect(fittingsOn(record)).toEqual(SLOPES.map((side) => ({ side, ...THIN, along: 0 })));
    expect([readHullTanks(), sidesOf(fittingsToBe())]).toEqual([[], SLOPES]);
    expect(doorsHeld().size).toBe(0);

    expect(endHullJob('hub', worked())).toBeNull();
    expect(sidesOf(readHullTanks())).toEqual(SURFACES.filter((s) => SLOPES.includes(s)));
    expect(readHullTanks()[0]).toMatchObject({ side: 'roof-neg', ...THIN, along: 0, took: hullBill([THIN]), job: jobIdOf(record) });
    expect([hullBuilds(), readRoomBuilds().stock]).toEqual([[], { ...noMaterials(), plate: 5 }]);

    off(['roof-neg', 'ridge']);
    expect(sidesOf(readHullTanks())).toEqual(['roof-pos', 'basement-pos', 'basement-neg']);
    expect(readRoomBuilds().stock).toEqual(addMaterialsTo(hullBill([THIN]), { ...noMaterials(), plate: 5 }));
  });

  it('⚗️ has those for hydrogen or oxygen alone as such, for as much material, and takes them off again', () => {
    const HYDROGEN: TankSize = { ...THIN, kind: 'hydrogen' };
    addMaterials(hullBill([THIN]));
    expect(startTanks('hub', ['ridge'], HYDROGEN)).toBeNull();
    const [{ record }] = hullBuilds();
    expect(record).toMatchObject({ kind: 'tanks', name: '1 hydrogen tank', tanks: [{ side: 'ridge', ...HYDROGEN, along: 0 }] });
    expect(fittingsToBe()).toEqual([{ side: 'ridge', ...HYDROGEN, along: 0 }]);
    expect(endHullJob('hub', worked())).toBeNull();
    expect(readHullTanks()).toEqual([{ side: 'ridge', ...HYDROGEN, along: 0, took: hullBill([THIN]), job: jobIdOf(record) }]);
    expect(fittingsStanding()).toEqual([{ side: 'ridge', ...HYDROGEN, along: 0 }]);
    expect(startTanks('hub', ['ridge'], THIN)).toBe('roof: there is a hydrogen tank already');
    expect(startTanksOff('hub', ['ridge'])).toBeNull();
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanksOff', name: '1 hydrogen tank', tanks: [{ side: 'ridge', ...HYDROGEN }] });
    expect(endHullJob('hub', worked())).toBeNull();
    expect([readHullTanks(), readRoomBuilds().stock]).toEqual([[], hullBill([THIN])]);
  });

  it('⚗️ …and keeps them so that a v0.59.0 game, which looks at no kind, takes none for a fuel tank', () => {
    const before = (kept: unknown) => isHullTank({ ...(kept as object), kind: undefined }); // its own guard
    const inJobs = () => [...doc.getMap<{ tanks?: unknown[] }>('moduleBuild').values()].flatMap(({ tanks }) => tanks ?? []);
    addMaterials(hullBill([THIN]));
    for (const kind of ['hydrogen', 'oxygen', undefined] as const) {
      const seen = [kind === undefined];
      expect(startTanks('hub', ['ridge'], { ...THIN, kind })).toBeNull();
      expect(inJobs().map(before)).toEqual(seen);
      expect(endHullJob('hub', worked())).toBeNull();
      expect([...doc.getMap('exterior').values()].map(before)).toEqual(seen);
      expect(startTanksOff('hub', ['ridge'])).toBeNull();
      expect(inJobs().map(before)).toEqual(seen);
      expect(endHullJob('hub', worked())).toBeNull();
      expect([readHullTanks(), readRoomBuilds().stock]).toEqual([[], hullBill([THIN])]);
    }
  });

  it('refuses a side as the rules do, by its name', () => {
    expect(startTanks('hub', ['ridge', 'roof-pos'], FAT)).toMatch(/^upper right: DOOR \d is in the wall next to it, .*3 m thick is the most$/);
    expect(startTanks('hub', ['wall-neg'], THIN)).toMatch(/^left wall: DOOR \d is in the way$/);
    expect(startTanks('hub', [], THIN)).toBe('no side is picked');
    expect(startTanksOff('hub', ['ridge'])).toBe('there is no tank there');
    expect(hullBuilds()).toEqual([]);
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
      { id: 'trims', kind: 'thruster', pos: { x: -6.5, z: -5.5 }, rot: 3, movable: true },
      { id: 'main', kind: 'main-engine', pos: { x: -6.5, z: 8 }, rot: 3, movable: true },
    );
    const { run, taken } = hullNow();
    expect(run[0]).toBe(-12);
    expect(run[1]).toBeLessThan(12);
    expect(taken).toEqual([
      { side: 'wall-pos', from: -1.8, to: 1.8, name: expect.stringMatching(/^DOOR \d$/), door: true, ahead: expect.closeTo(4.2) },
      { side: 'roof-neg', from: -1.8, to: 1.8, name: 'a window' },
      { side: 'wall-neg', from: 2.7, to: 5.3, name: 'a small tank', ahead: 0 },
      { side: 'wall-neg', from: -6.3, to: -4.7, name: 'a thruster', ahead: 0 },
      { side: 'wall-neg', from: 6.7, to: 9.3, name: 'an engine', ahead: 0 },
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
    expect(Math.abs(fittingsOn(hullBuilds()[1].record)[0].along)).toBeCloseTo(4.8);
  });
});

describe('building solar panels', () => {
  const FLAT: PanelSize = { kind: 'flat', wide: 3, long: 12 };
  const WING: PanelSize = { kind: 'wing', wide: 12, long: 18 };

  it('goes the way the tanks do, from start to end and off again', () => {
    addMaterials(addMaterialsTo(hullBill([FLAT, FLAT, WING]), { ...noMaterials(), plate: 5 }));
    expect(startPanels('hub', ['roof-neg', 'roof-pos'], FLAT)).toBeNull();
    const [{ record }] = hullBuilds();
    expect(record).toMatchObject({ kind: 'panels', roomId: 'hub', name: '2 solar panels', dims: DEFAULT_DIMS });
    expect([readHullPanels(), sidesOf(fittingsToBe())]).toEqual([[], ['roof-neg', 'roof-pos']]);
    expect(endHullJob('hub', worked())).toBeNull();
    expect(readHullPanels()[0]).toEqual({ side: 'roof-neg', ...FLAT, along: 0, took: hullBill([FLAT]), job: jobIdOf(record) });

    expect(startPanels('hub', ['ridge'], WING)).toBeNull();
    expect(hullBuilds()[0].record).toMatchObject({ name: '1 solar wing', panels: [{ side: 'ridge', ...WING, along: 0 }] });
    expect(endHullJob('hub', worked())).toBeNull();
    expect(readRoomBuilds().stock).toEqual({ ...noMaterials(), plate: 5 });

    expect(startPanelsOff('hub', ['ridge', 'roof-pos', 'floor'])).toBeNull();
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'panelsOff', name: '2 solar panels' });
    expect(endHullJob('hub', worked())).toBeNull();
    expect(sidesOf(readHullPanels())).toEqual(['roof-neg']);
    expect(readRoomBuilds().stock).toEqual(addMaterialsTo(hullBill([FLAT, WING]), { ...noMaterials(), plate: 5 }));
  });

  it('shares the sides of the hull with the tanks, and leaves those to their own jobs', () => {
    up(['ridge'], FAT);
    expect(startPanels('hub', ['ridge'], FLAT)).toBe('roof: there is a fuel tank already');
    expect(startPanelsOff('hub', ['ridge'])).toBe('there is no solar panel there');
    expect(startPanels('hub', ['floor'], FLAT)).toBeNull();
    expect(startTanks('hub', ['floor'], THIN)).toBe('underside: there is a solar panel already');
    expect(endHullJob('hub', worked())).toBeNull();
    expect(startTanksOff('hub', ['floor'])).toBe('there is no tank there');
    expect([sidesOf(readHullTanks()), sidesOf(readHullPanels()), sidesOf(readFittings())]).toEqual([['ridge'], ['floor'], ['ridge', 'floor']]);
  });

  it('refuses a side as the rules do, by its name', () => {
    expect(startPanels('hub', ['roof-pos'], WING)).toBe('upper right: a wing goes on a wall, the roof or the underside');
    expect(startPanels('hub', ['roof-pos'], { ...FLAT, wide: 4.5 })).toMatch(/^upper right: DOOR \d is in the wall next to it, .*3 m wide is the most$/);
    expect(startPanels('hub', ['wall-neg'], WING)).toMatch(/^left wall: DOOR \d is in the way$/);
    expect(startPanels('hub', [], WING)).toBe('no side is picked');
    expect(hullBuilds()).toEqual([]);
  });

  it('has a wing keep off a neighbour, and a door off a wing', () => {
    writeRoomDims(2, 5);
    doors(['end', 'y-'], ['side', 'x+', 9]);
    harvestIntoAtlas({ roomId: 'lab', name: 'LAB', dims: DEFAULT_DIMS, doors: [], panels: [{ side: 'ridge', ...WING, along: 0 }] });
    harvestIntoAtlas({
      roomId: 'hub', name: 'HUB', dims: { cols: 2, rows: 5 },
      doors: [{ doorId: 'side', targetSeed: seed('lab'), wall: 'x+', lateral: 9, farWall: 'x-', farLateral: 0 }],
    });
    // As far as it can get from the module at that door, and half of it.
    expect(startPanels('hub', ['wall-pos'], { ...WING, wide: 6 })).toBeNull();
    const [wing] = fittingsToBe();
    expect(wing.along + 3).toBeLessThanOrEqual(3);
    expect(doorRefusedByHull('x+', wing.along + 6)).toBe('the solar wing on that wall leaves no room for a module there');
    expect(doorRefusedByHull('x+', wing.along + 10)).toBeNull();
    // A module that would stand in its reach, and one in the reach of LAB's.
    expect(fittingInWay('hub', { x: 25, z: wing.along, rotY: 0, dims: DEFAULT_DIMS })).toBe('a solar wing on this module');
    expect(fittingInWay('hub', { x: 25, z: wing.along - 10, rotY: 0, dims: DEFAULT_DIMS })).toBeNull();
    expect(endHullJob('hub', worked())).toBeNull();
    writeWindowLayout({ id: 'w', surface: 'wall-neg', along: 0, across: 0, w: 2, h: 1, r: 0.2 });
    expect(startPanels('hub', ['wall-neg'], { ...WING, long: 30 })).toBeNull();
    expect(fittingsToBe().find(({ side }) => side === 'wall-neg')!.along).not.toBe(0);
  });

  it('reads no panel that makes no sense, and a v0.58.0 game no panel at all', () => {
    const map = doc.getMap('exterior');
    const good = { side: 'ridge', ...WING, along: 0, took: noMaterials(), job: 'hub@1' };
    for (const over of [{ side: 'floor' }, { wide: 3 }, { kind: 'dish' }, { took: undefined }, { job: 5 }, { along: 'x' }]) {
      map.set('tank:ridge', { ...good, ...over });
      expect(readFittings(), JSON.stringify(over)).toEqual([]);
    }
    map.set('tank:ridge', good);
    expect([readHullPanels(), readHullTanks()]).toEqual([[good], []]);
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
    kind: 'tanks', roomId: 'hub', name: '1 fuel tank', dims: DEFAULT_DIMS, tanks: [{ side, ...THIN, along: 0 }], steps: hullSteps([THIN]),
  });

  it('queue at different sides, and none loses its labor while the robots are on another', () => {
    const [{ hours, needs }] = hullSteps([THIN]);
    addMaterials(needs, at(0)); // brackets for one
    robot('dock');
    startModuleBuild(job('ridge'), at(0));
    startModuleBuild(job('floor'), at(1));
    expect(startModuleBuild(job('floor'), at(2))).toBe('the robots have work to do on the tanks outside first');
    // The first has its brackets up, and waits for plates.
    tendModuleBuilds(at(10));
    expect(readRoomBuilds(at(10)).builds.map((b) => [b.state, b.hours])).toEqual([['materials', hours], ['materials', 0]]);
    // Brackets for the second: the robot goes there, and the first keeps its.
    addMaterials({ ...needs, plate: 0 }, at(10));
    tendModuleBuilds(at(30));
    expect(readRoomBuilds(at(30)).builds.map((b) => b.hours)).toEqual([hours, hours]);
    // All there is to the first, and the robot takes up where it left off.
    addMaterials(hullBill([THIN]), at(30));
    expect(readRoomBuilds(at(31)).builds[0]).toMatchObject({ state: 'working', hours: hours + 1 });
  });

  it('are two when players out of touch begin them in the same millisecond', () => {
    addMaterials(hullBill([THIN, THIN]), at(0));
    robot('dock');
    const far = copyOf(doc);
    startModuleBuild(job('ridge'), at(1));
    bind(far);
    startModuleBuild(job('floor'), at(1));
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      tendModuleBuilds(at(2));
      expect(hullBuilds(at(3)).map((b) => [sidesOf(fittingsOn(b.record)), b.state, b.hours])).toEqual([[['ridge'], 'working', 2], [['floor'], 'queued', 0]]);
      // v0.57.0 would clear these away, could it read them.
      expect([...d.getMap('moduleBuild').keys()].filter((key) => key.startsWith('labor:'))).toEqual([]);
    }
  });

  it('wait for a change of length, and that for them', () => {
    expect(startTanks('hub', ['floor'], THIN)).toBeNull();
    expect(startLengthJob('hub', 'y+', LONG)).toMatch(/on the tanks outside first/);
    cancelModuleBuild(jobIdOf(hullBuilds()[0].record));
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
    put({ tanks: [{ ...tank, kind: 'water' }] });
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
    const hits = hullHits('hub');
    expect(hits({ side: 'wall-pos', ...SLIM, along: 0 })).toBeNull();
    expect(hits({ side: 'wall-pos', ...WIDE, along: 0 })).toBe('LAB');
    expect(startTanks('hub', ['wall-pos'], WIDE)).toBeNull();
    expect(fittingsOn(hullBuilds()[0].record)[0].along).toBe(-3);
    cancelModuleBuild(jobIdOf(hullBuilds()[0].record));
    expect(startTanks('hub', ['wall-pos'], { ...WIDE, long: 20 })).toBe('right wall: it would run into LAB');
    beside({ tanks: [{ side: 'wall-neg', ...SLIM, along: 0 }] });
    expect(hullHits('hub')({ side: 'wall-pos', ...SLIM, along: 0 })).toBe('LAB');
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
    expect(fittingInWay('hub', at)).toBeNull();
    startTanks('hub', ['wall-neg'], FAT); // one that is going up counts
    expect(fittingInWay('hub', at)).toBe('a fuel tank on this module');
    expect(fittingInWay('hub', { ...at, x: 32, z: 9 })).toBe('a fuel tank on LAB');
    expect(fittingInWay('hub', { ...at, x: 34, z: 9 })).toBeNull();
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
      expect([readHullTanks()[0].along, fittingsOn(hullBuilds()[0].record)[0].along]).toEqual([-3, -3]);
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
  const HAVE = hullBill(Array(4).fill(FAT));

  it('comes to one tank on a side, and it alone is paid for', () => {
    addMaterials(HAVE);
    for (const d of both(() => up(['ridge'], THIN), () => up(['ridge'], FAT))) {
      bind(d);
      const [tank, ...more] = readHullTanks();
      expect([more, addMaterialsTo(readRoomBuilds().stock, tank.took)]).toEqual([[], HAVE]);
      expect(tank.took).toEqual(hullBill([tank]));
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
      expect(addMaterialsTo(readRoomBuilds().stock, hullBill([THIN]))).toEqual(HAVE);
    }
  });

  it.each<[string, () => void, HullSurface[]]>([
    ['done', () => endHullJob('hub', worked()), ['ridge']],
    ['done, and its tank off again,', () => { endHullJob('hub', worked()); off(['ridge']); }, []],
    ['called off', () => cancelModuleBuild(jobIdOf(hullBuilds()[0].record)), []],
  ])('has a job %s for good, whatever the other still did on it', (_, over, left) => {
    addMaterials(HAVE);
    startTanks('hub', ['ridge'], FAT);
    for (const d of both(over, () => skipBuildStep())) {
      bind(d);
      tendModuleBuilds();
      expect([hullBuilds(), sidesOf(readHullTanks())]).toEqual([[], left]);
      expect([...d.getMap('moduleBuild').keys()]).toEqual([expect.stringMatching(/^stock:/)]);
    }
  });

  it('takes off the tanks it was to, and none that the other put in the place of one', () => {
    addMaterials(HAVE);
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge', 'floor']), () => { off(['ridge']); up(['ridge'], THIN); })) {
      bind(d);
      const job = hullBuilds()[0].record;
      expect([sidesOf(inHand(job)), fittingsStanding()]).toEqual([['floor'], [{ side: 'ridge', ...THIN, along: 0 }]]);
      // The new one can come off as well, by a job of its own.
      expect(startTanksOff('hub', ['ridge'])).toBeNull();
      expect([hullBuilds().map(({ record }) => sidesOf(inHand(record))), fittingsStanding()]).toEqual([[['floor'], ['ridge']], []]);
      expect(endHullJob('hub', worked())).toBeNull();
      expect(readHullTanks()).toMatchObject([{ side: 'ridge', ...THIN }]);
    }
  });

  it('builds on the sides that are left where the other was quicker on one, for the materials of those', () => {
    addMaterials(HAVE);
    for (const d of both(() => startTanks('hub', ['ridge', 'floor'], FAT), () => up(['ridge'], THIN))) {
      bind(d);
      expect([sidesOf(inHand(hullBuilds()[0].record)), fittingsStanding()]).toEqual([['floor'], [{ side: 'ridge', ...THIN, along: 0 }]]);
      expect(endHullJob('hub', worked())).toBeNull();
      expect(readHullTanks()).toMatchObject([{ side: 'ridge', ...THIN }, { side: 'floor', ...FAT }]);
      expect(addMaterialsTo(readRoomBuilds().stock, addMaterialsTo(hullBill([THIN]), hullBill([FAT])))).toEqual(HAVE);
    }
  });

  it('has nothing left to build when the other was quicker everywhere', () => {
    addMaterials(HAVE);
    for (const d of both(() => startTanks('hub', ['ridge'], FAT), () => up(['ridge'], THIN))) {
      bind(d);
      tendModuleBuilds();
      expect([hullBuilds(), readHullTanks()]).toMatchObject([[], [{ side: 'ridge', ...THIN }]]);
      expect([...d.getMap('moduleBuild').keys()]).toEqual([expect.stringMatching(/^stock:/)]);
    }
  });

  it('comes to one on a side where one put a tank and the other a panel, and it alone is paid for', () => {
    const PANEL: PanelSize = { kind: 'flat', wide: 3, long: 12 };
    addMaterials(HAVE);
    const panel = () => {
      expect(startPanels('hub', ['ridge'], PANEL)).toBeNull();
      expect(endHullJob('hub', worked())).toBeNull();
    };
    for (const d of both(() => up(['ridge'], FAT), panel)) {
      bind(d);
      expect([readHullTanks(), readHullPanels()]).toMatchObject([[], [{ side: 'ridge', ...PANEL }]]);
      expect(addMaterialsTo(readRoomBuilds().stock, hullBill([PANEL]))).toEqual(HAVE);
    }
  });

  it('goes on taking off the others while the other builds in the place of one that is gone', () => {
    addMaterials(HAVE);
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge', 'floor']), () => { off(['ridge']); startTanks('hub', ['ridge'], THIN); })) {
      bind(d);
      tendModuleBuilds();
      expect(hullBuilds().map(({ record }) => [record.kind, sidesOf(inHand(record))])).toEqual([['tanksOff', ['floor']], ['tanks', ['ridge']]]);
    }
  });

  it('has nothing left to take off when the other did', () => {
    up(['ridge', 'floor'], FAT);
    for (const d of both(() => startTanksOff('hub', ['ridge']), () => { off(['ridge']); up(['ridge'], THIN); })) {
      bind(d);
      expect([hullBuilds(), sidesOf(readHullTanks())]).toEqual([[], ['ridge', 'floor']]);
      tendModuleBuilds();
      expect([...d.getMap('moduleBuild').keys()].filter((key) => key.startsWith('build:'))).toEqual([]);
    }
  });

  it('says why a tank that is built cannot stay', () => {
    startTanks('hub', ['ridge'], FAT);
    const job = worked();
    writeWindowLayout({ id: 'w', surface: 'ridge', along: 0, across: 0, w: 2, h: 1, r: 0.2 });
    expect(endHullJob('hub', job)).toMatch(/^roof: a window is in the way/);
    expect([readHullTanks(), hullBuilds().length]).toEqual([[], 1]);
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
    // What else there is in it makes no solar panel of it.
    for (const tank of [good, { ...good, kind: 'oxygen' }] as HullTank[]) {
      const kept = { ...toKept(tank), wide: 'x' };
      map.set('tank:ridge', kept);
      expect([readHullTanks(), readHullPanels()], JSON.stringify(kept)).toEqual([[fromKept(kept)], []]);
    }
  });
});
