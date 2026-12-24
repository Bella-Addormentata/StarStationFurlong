/**
 * 🏗️ START BUILDING at a door (docking.ts startBuild): the node mints the new
 * module over an await, and the door may be another player's, elsewhere or
 * gone by the answer. Then nothing is started: the connection's parts come
 * back, and the module is forgotten. The parts come back as well when the
 * build is off later, to the player who started it and no other.
 *
 * 🔧 TAKE APART there: for the room's owner alone, with nobody walking in and
 * no undocking until the module is off the station or left whole.
 *
 * ↔️ This module made longer: through whoever may change the room, and with
 * room left for it beside what else is built.
 *
 * 🛢️ ☀️ Fuel tanks and solar panels on its outside: likewise, and with nothing
 * put where they are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const game = vi.hoisted(() => {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  // The docking system's module graph touches these as it loads.
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  const window = {
    __ssfRoomId: 'hub', addEventListener() {}, removeEventListener() {}, setInterval, clearInterval, setTimeout, clearTimeout,
    location: { search: '', hash: '' }, localStorage: g.localStorage, innerWidth: 1600, innerHeight: 900,
  };
  g.window = window;
  g.document = { getElementById: () => null };
  return { store, window, doc: null as Y.Doc | null };
});

import * as THREE from 'three';
import * as Y from 'yjs';
import { DoorDockingPortSystem } from './docking';
import { classifyDockPort } from './dockRules';
import { setDoorRecords } from './doorLayout';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords } from './doorLayoutDoc';
import { bindDoorPolicy, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, readDoor, writeDoorPairing, writeDoorTombstone } from './doorsDoc';
import { setRoomDeedCheck, setRoomEditPermission } from './editMode';
import { bindExteriorDoc, putOnHull, readHullPanels, readHullTanks } from './exteriorDoc';
import { DEFAULT_DIMS, bindFloorPlan, readRoomDims, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { snapExteriorPos, validateExteriorPlacement } from './hull';
import { startPanels, startPanelsOff, startTanks, startTanksOff } from './hullJob';
import { getPlayerId } from './identity';
import { dropMint, keepMint, keptMint } from './mintedModules';
import { jobIdOf, noMaterials } from './moduleBuild';
import {
  bindModuleBuildDoc, finishModuleBuild, lengthBuild, readRoomBuilds, skipBuildStep, startModuleBuild, hullBuilds, tendModuleBuilds, type NewBuild,
} from './moduleBuildDoc';
import { startLengthJob } from './moduleLengthDoc';
import { buildSteps, moduleBill } from './moduleSize';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { bindShipDoc, defaultFlight, writeFlightRecord } from './shipDoc';
import { harvestIntoAtlas, readAtlas } from './stationAtlas';
import { partsCount } from './stationParts';

const seed = (room: string) => `ssf://room#room=${room}`;
/** Another module on its way at `doorId`. */
const casino = (doorId: string): NewBuild => ({
  kind: 'new', roomId: 'module-b', name: 'Casino', dims: DEFAULT_DIMS, doorId, steps: buildSteps(),
  pairing: { paired: true, connectedRoomAddress: seed('module-b'), farWall: doorId === 'north' ? 'y+' : 'x-' },
});

/** The oldest job's labor waved through, step by step. */
const skipToTheEnd = () => {
  while (skipBuildStep()) { /* on to the next */ }
};

describe('START BUILDING at a door', () => {
  let docking: DoorDockingPortSystem;
  let mine: boolean;
  let said: string[];
  let forgotten: string[];

  /** Press it at the east door with a flex joint staged, `meanwhile` while
   *  the node is at it. */
  const press = async (meanwhile: () => void = () => {}) => {
    docking.onProvisionModule(async (templateId, _door, placement) => {
      keepMint('module-a', { templateId, birthWall: placement!.wall, parts: placement!.parts });
      meanwhile();
      return seed('module-a');
    });
    docking['doorState'].get('east')!.segments = [{ kind: 'flex', bendDeg: 0, stretch: 0 }];
    await docking['startBuild']('east', 'grand-lobby');
  };

  beforeEach(() => {
    const doc = game.doc = new Y.Doc();
    bindShipDoc(doc);
    bindDoorsDoc(doc);
    bindDoorPolicy(doc);
    bindModuleBuildDoc(doc);
    game.store.clear();
    game.window.__ssfRoomId = 'hub';
    [mine, said, forgotten] = [true, [], []];
    vi.stubGlobal('alert', (text: string) => said.push(text));
    docking = new DoorDockingPortSystem(new THREE.Group());
    docking.syncDoorGroups(defaultDoorLayoutRecords());
    docking.onOwnerCheck(() => mine);
    docking.onForgetModule((roomId) => {
      dropMint(roomId);
      forgotten.push(roomId);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setDoorRecords(new Map());
  });

  it('starts it there, its connection and all', async () => {
    await press();
    expect(said).toEqual([]);
    expect(readRoomBuilds().builds.map((b) => b.record)).toEqual([expect.objectContaining({
      roomId: 'module-a', doorId: 'east',
      pairing: expect.objectContaining({ connectedRoomAddress: seed('module-a'), segments: [expect.objectContaining({ kind: 'flex' })] }),
    })]);
    expect([partsCount('flex'), forgotten]).toEqual([0, []]);
  });

  it('starts one of the size picked, for what that takes', async () => {
    const dims = { cols: 3, rows: 5 };
    docking['choiceFor']('east').dims = dims;
    await press();
    const [{ record }] = readRoomBuilds().builds;
    expect(record).toMatchObject({ kind: 'new', dims, steps: buildSteps(dims), pairing: { farDims: dims } });
    // Joined to the door, the module is known by that size until someone has
    // been inside.
    skipToTheEnd();
    docking.endBuilds();
    expect(readDoor('east')).toMatchObject({ paired: true, farDims: dims });
  });

  it('starts none where that size does not fit, however well a smaller one would', async () => {
    startModuleBuild({ ...casino('north'), dims: { cols: 5, rows: 5 } }, Date.now());
    docking['choiceFor']('east').dims = { cols: 2, rows: 5 };
    await press();
    expect([said, forgotten]).toEqual([[expect.stringMatching(/would overlap Casino, which is being built.*smaller size/)], []]);
    docking['choiceFor']('east').dims = DEFAULT_DIMS;
    await press();
    expect(said).toHaveLength(1);
    expect(readRoomBuilds().builds.map((b) => b.record.name)).toEqual(['Casino', expect.any(String)]);
  });

  it.each<[string, RegExp, () => void]>([
    ['another module joins the door', /already has a vestibule/, () => writeDoorPairing('east', seed('visitor'))],
    ['the door is removed', /this door is gone/, () => docking.removeDoorGroup('east')],
    ['the door moves next to a module being built', /would overlap Casino, which is being built/, () => setDoorRecords(new Map([['east', { wall: 'y-', lateral: 3 }]]))],
    ['the player loses the right to build', /No construction rights/, () => { mine = false; }],
    ['the door gets a docking port', /port was fitted just now/, () => writeDoorPolicy('east', { passage: 'public', construction: 'owner', adapter: true })],
    ['this module flies off', /FREE-FLIGHT/, () => { writeFlightRecord({ ...defaultFlight(), status: 'free-flight' }); }],
    ['the player walks out', /You left the room/, () => { game.window.__ssfRoomId = 'elsewhere'; }],
  ])('starts nothing when %s before the module is minted', async (_, why, meanwhile) => {
    startModuleBuild(casino('north'), Date.now());
    await press(meanwhile);
    expect(said).toEqual([expect.stringMatching(why)]);
    expect(readRoomBuilds().builds.map((b) => b.record.name)).toEqual(['Casino']);
    expect([partsCount('flex'), forgotten]).toEqual([1, ['module-a']]);
  });

  it("keeps the door from a ship's DOCK that was waiting for its berth", async () => {
    writeDoorPolicy('east', { passage: 'public', construction: 'owner', adapter: true });
    writeDoorTombstone('east', seed('ship'), { farDoor: 'south', farWall: 'y+', undockedAt: 1000 });
    const asked: string[] = [];
    docking.onFarDockWrite(async (req) => {
      asked.push(req.kind);
      if (req.kind === 'dock') startModuleBuild(casino('east'), Date.now());
      return { ok: true, detail: 'written' };
    });
    expect((await docking.redockPortAnswer('east')).ok).toBe(false);
    expect([classifyDockPort(readDoor('east')).kind, asked]).toEqual(['undocked', ['dock', 'undock']]);
  });

  it('has the parts back once it is called off', async () => {
    await press();
    docking.cancelBuild('module-a');
    expect([readRoomBuilds().builds, partsCount('flex')]).toEqual([[], 1]);
    docking.settleCalledOff();
    expect(partsCount('flex')).toBe(1);
  });

  it('tells of the next one\'s place and sizes as soon as it is called off, on the panel still open', async () => {
    const parts = new Map<string, { style: Record<string, string>; dataset: Record<string, string> }>();
    vi.stubGlobal('document', { getElementById: (id: string) => parts.get(id) ?? parts.set(id, { style: {}, dataset: {} }).get(id) });
    const paint = docking['paintPlacement'] = vi.fn();
    await press();
    docking['renderBuild']('east');
    expect([parts.get('docking-provision-size')!.style.display, paint.mock.calls]).toEqual(['none', []]);
    docking['cancelBuild'](jobIdOf(readRoomBuilds().builds[0].record));
    for (let i = 0; i < 2; i++) docking['renderBuild']('east');
    expect([parts.get('docking-provision-size')!.style.display, paint.mock.calls]).toEqual(['flex', [['east']]]);
  });

  it('gives them to whoever started it, however many call it off', async () => {
    await press();
    const doc = game.doc!;
    // Another player's game, which never minted the module, and heard of the
    // CANCEL pressed here only after its own.
    const theirs = new Y.Doc();
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(doc));
    const kept = game.store.get('ssf-minted-modules')!;
    game.store.delete('ssf-minted-modules');
    bindModuleBuildDoc(theirs);
    docking.cancelBuild('module-a');
    expect([readRoomBuilds().builds, partsCount('flex')]).toEqual([[], 0]);
    game.store.set('ssf-minted-modules', kept);
    bindModuleBuildDoc(doc);
    docking.cancelBuild('module-a');
    expect(partsCount('flex')).toBe(1);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(theirs));
    docking.settleCalledOff();
    expect([partsCount('flex'), doc.getMap('moduleBuild').has('off:module-a')]).toEqual([1, false]);
  });

  it('leaves them to that computer of the player\'s which started the build', async () => {
    await press();
    const doc = game.doc!;
    // Another computer of theirs calls it off. It knows what was picked, and
    // had no parts for it (myModulesHere.ts).
    const paid = game.store.get('ssf-minted-modules')!;
    const { parts: _parts, ...pick } = keptMint('module-a')!;
    keepMint('module-a', { ...pick, elsewhere: true });
    docking.cancelBuild('module-a');
    docking.settleCalledOff();
    expect([partsCount('flex'), doc.getMap('moduleBuild').has('off:module-a')]).toEqual([0, true]);
    game.store.set('ssf-minted-modules', paid);
    docking.settleCalledOff();
    expect([partsCount('flex'), doc.getMap('moduleBuild').has('off:module-a')]).toEqual([1, false]);
  });

  it('gives them back when another player began at the door first', async () => {
    await press();
    // Theirs, a minute older, comes in now.
    game.doc!.getMap('moduleBuild').set('build:module-b', { ...casino('east'), startedAt: Date.now() - 60_000 });
    tendModuleBuilds();
    docking.settleCalledOff();
    expect(readRoomBuilds().builds.map((b) => b.record.name)).toEqual(['Casino']);
    expect(partsCount('flex')).toBe(1);
  });

  it('leaves the module theirs to furnish when another game finished it before it heard of the CANCEL', async () => {
    await press();
    const doc = game.doc!;
    const theirs = new Y.Doc();
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(doc));
    bindModuleBuildDoc(theirs);
    finishModuleBuild('module-a');
    bindModuleBuildDoc(doc);
    docking.cancelBuild('module-a');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(theirs));
    docking.settleCalledOff();
    expect(doc.getMap('moduleBuild').has('done:module-a#0')).toBe(true);
    expect([keptMint('module-a'), partsCount('flex')]).toEqual([{ templateId: 'grand-lobby', birthWall: expect.any(String) }, 1]);
  });
});

describe('TAKE APART at a door', () => {
  const T0 = 1_766_000_000_000;
  const MIN = 60_000;
  let docking: DoorDockingPortSystem;
  let owner: boolean;
  const doorsNow = () => ['east', 'north'].map((d) => readDoor(d)?.paired);
  const percent = () => readRoomBuilds().builds.map((b) => [b.record.kind, b.progress.whole]);
  const inAnHour = () => vi.setSystemTime(T0 + 60 * MIN);

  /** The hub with GARDEN at its east door, and one construction robot. */
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const doc = game.doc = new Y.Doc();
    for (const bind of [bindShipDoc, bindDoorsDoc, bindDoorPolicy, bindFurnitureDoc, bindRobotDoc, bindModuleBuildDoc]) bind(doc);
    game.store.clear();
    game.window.__ssfRoomId = 'hub';
    owner = true;
    setRoomDeedCheck(() => owner);
    writeFurnitureItem({ id: 'd1', kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    writeRobotConfig('d1', { routine: 'build' });
    writeDoorPairing('east', seed('garden'), { farDoor: 'west' });
    harvestIntoAtlas({
      roomId: 'garden', name: 'GARDEN', dims: DEFAULT_DIMS, doors: [{ doorId: 'west', targetSeed: seed('hub'), transient: false }],
      owner: { id: getPlayerId() },
    });
    docking = new DoorDockingPortSystem(new THREE.Group());
    docking.syncDoorGroups(defaultDoorLayoutRecords());
    docking.onOwnerCheck(() => true);
    return () => {
      vi.useRealTimers();
      setRoomDeedCheck(() => true);
      setDoorRecords(new Map());
    };
  });

  it('keeps everyone out of the module, and its door joined, until it is off the station', () => {
    expect(docking.canPass('east')).toBe(true);
    expect(docking.modulesToTakeApart().map((m) => m.name)).toEqual(['GARDEN']);
    expect(docking.takeApart('garden', 'east')).toBeNull();
    expect([docking.comingApart('east'), docking.canPass('east'), docking.canPass('north')]).toEqual(['GARDEN', false, true]);
    const takenApart = vi.fn();
    docking.onTakenApart(takenApart);
    vi.setSystemTime(T0 + 6 * MIN);
    docking.endBuilds();
    expect(percent()).toEqual([['apart', 0.25]]);
    expect(takenApart).not.toHaveBeenCalled();
    inAnHour();
    docking.endBuilds();
    docking.endBuilds();
    expect(takenApart.mock.calls).toEqual([['garden']]);
    expect([doorsNow(), readRoomBuilds()]).toEqual([[false, undefined], expect.objectContaining({ builds: [], stock: moduleBill() })]);
    expect(readAtlas().garden).toBeUndefined();
    expect([docking.comingApart('east'), docking.modulesToTakeApart()]).toEqual([null, []]);
  });

  it('is at every door that leads there', () => {
    writeDoorPairing('north', seed('garden'));
    docking.takeApart('garden', 'north');
    expect(['east', 'north'].map((d) => docking.canPass(d))).toEqual([false, false]);
    inAnHour();
    docking.endBuilds();
    expect(doorsNow()).toEqual([false, false]);
  });

  it("is the room's owner's alone, at the start and at the end", () => {
    owner = false;
    expect(docking.modulesToTakeApart()).toEqual([]);
    expect(docking.takeApart('garden')).toMatch(/takes this room's owner/);
    expect(percent()).toEqual([]);
    owner = true;
    docking.takeApart('garden');
    owner = false;
    inAnHour();
    docking.endBuilds();
    const [{ record }] = readRoomBuilds().builds;
    expect([doorsNow()[0], docking.buildBlocker(jobIdOf(record))]).toEqual([true, "that takes this room's owner"]);
    owner = true;
    docking.endBuilds();
    expect(doorsNow()[0]).toBe(false);
  });

  it('can be called off, and leaves the module as it was', () => {
    docking.takeApart('garden');
    vi.setSystemTime(T0 + 20 * MIN);
    docking.cancelBuild(jobIdOf(readRoomBuilds().builds[0].record));
    inAnHour();
    docking.endBuilds();
    expect([percent(), doorsNow()[0], docking.canPass('east')]).toEqual([[], true, true]);
    expect(readAtlas().garden?.name).toBe('GARDEN');
  });

  it('is over when the module is gone from the door by then', () => {
    docking.takeApart('garden');
    // Undocked in a game that knows nothing of the job.
    writeDoorTombstone('east', seed('garden'));
    docking.endBuilds();
    expect(percent()).toEqual([]);
    inAnHour();
    docking.endBuilds();
    expect(readAtlas().garden?.name).toBe('GARDEN');
  });

  it('holds a docked ship at its berth, and starts on one no more once it left', async () => {
    writeDoorPairing('east', seed('garden'), { segments: [{ kind: 'dock' }, { kind: 'dock' }] as never, transient: true, dockedAt: T0 });
    expect(docking.takeApart('garden')).toBeNull();
    expect(await docking.undockPort('east')).toBe(false);
    expect(classifyDockPort(readDoor('east')).kind).toBe('docked');
    docking.cancelBuild(jobIdOf(readRoomBuilds().builds[0].record));
    writeDoorTombstone('east', seed('garden'));
    expect(docking.takeApart('garden')).toBe('it is not joined to this room any more');
  });
});

describe("this module's own length", () => {
  const LONGER = { cols: 2, rows: 3 };
  let docking: DoorDockingPortSystem;
  let mayChange: boolean;
  const job = () => jobIdOf(lengthBuild()!.record);

  beforeEach(() => {
    const doc = game.doc = new Y.Doc();
    for (const bind of [bindShipDoc, bindDoorsDoc, bindDoorPolicy, bindFurnitureDoc, bindRobotDoc, bindModuleBuildDoc, bindFloorPlan, bindDoorLayoutDoc]) bind(doc);
    roomPlanArrived(doc);
    game.store.clear();
    game.window.__ssfRoomId = 'hub';
    harvestIntoAtlas({ roomId: 'hub', name: 'HUB', doors: [] });
    mayChange = true;
    setRoomEditPermission(() => (mayChange ? { ok: true } : { ok: false, reason: 'not yours' }));
    docking = new DoorDockingPortSystem(new THREE.Group());
    docking.syncDoorGroups(defaultDoorLayoutRecords());
    docking.onOwnerCheck(() => false); // the door's rights are not asked
    expect(startLengthJob('hub', 'y+', LONGER)).toBeNull();
    return () => {
      setRoomEditPermission(() => ({ ok: true }));
      setDoorRecords(new Map());
    };
  });

  it('changes at the end of the work, through someone who may change the room', () => {
    docking.endBuilds();
    expect([lengthBuild()!.state, readRoomDims()]).toEqual([expect.not.stringMatching('built'), DEFAULT_DIMS]);
    skipToTheEnd();
    mayChange = false;
    docking.endBuilds();
    expect([docking.buildBlocker(job()), readRoomDims()]).toEqual(['that takes someone who may change this room', DEFAULT_DIMS]);
    mayChange = true;
    docking.endBuilds();
    expect([lengthBuild(), readRoomDims()]).toEqual([null, LONGER]);
  });

  it('waits for the end of a flight', () => {
    skipToTheEnd();
    writeFlightRecord({ ...defaultFlight(), status: 'free-flight' });
    docking.endBuilds();
    expect([docking.buildBlocker(job()), readRoomDims()]).toEqual(['this module is in flight', DEFAULT_DIMS]);
  });

  it('can be called off by whoever may change the room', () => {
    mayChange = false;
    docking.cancelBuild(job());
    expect(docking.mayCancelBuild(job())).toBe(false);
    mayChange = true;
    expect(docking.mayCancelBuild(job())).toBe(true);
    docking.cancelBuild(job());
    expect([lengthBuild(), readRoomDims()]).toEqual([null, DEFAULT_DIMS]);
  });

  it('is off when the module has another size by then', () => {
    writeRoomDims(4, 4);
    docking.endBuilds();
    expect([lengthBuild(), readRoomDims()]).toEqual([null, { cols: 4, rows: 4 }]);
  });

  it('leaves no room for a module where it grows to', () => {
    // From a side door next to the end that grows, straight out or round the
    // corner past that end.
    setDoorRecords(new Map([['east', { wall: 'x+', lateral: 4 }]]));
    const clash = (...bends: number[]) => docking['buildClash']({
      roomId: 'module-a', doorId: 'east', dims: { cols: 2, rows: 5 },
      pairing: { farWall: 'y-', farLateral: 0, segments: bends.map((bendDeg) => ({ kind: 'flex', bendDeg, stretch: 0 })) },
    });
    expect([clash(), clash(-45, -45)]).toEqual([null, 'this module, which is being made longer']);
    docking.cancelBuild(job());
    expect(clash(-45, -45)).toBeNull();
  });

  it('keeps the doors of the end cap free of anything else', async () => {
    docking.onOwnerCheck(() => true);
    docking.onProvisionModule(async () => seed('module-a'));
    const said: string[] = [];
    vi.stubGlobal('alert', (text: string) => said.push(text));
    await docking['startBuild']('south', 'empty');
    expect(said).toEqual([expect.stringMatching(/in an end cap that is off/)]);
    vi.unstubAllGlobals();
  });
});

describe('the fuel tanks and solar panels on its outside', () => {
  const FAT = { across: 6, long: 12 };
  let docking: DoorDockingPortSystem;
  let mayChange: boolean;
  const job = () => jobIdOf(hullBuilds()[0].record);
  const sides = () => readHullTanks().map(({ side }) => side);

  beforeEach(() => {
    const doc = game.doc = new Y.Doc();
    for (const bind of [
      bindShipDoc, bindDoorsDoc, bindDoorPolicy, bindFurnitureDoc, bindRobotDoc, bindModuleBuildDoc, bindFloorPlan, bindDoorLayoutDoc, bindExteriorDoc,
    ]) bind(doc);
    roomPlanArrived(doc);
    game.store.clear();
    game.window.__ssfRoomId = 'hub';
    harvestIntoAtlas({ roomId: 'hub', name: 'HUB', doors: [] });
    mayChange = true;
    setRoomEditPermission(() => (mayChange ? { ok: true } : { ok: false, reason: 'not yours' }));
    docking = new DoorDockingPortSystem(new THREE.Group());
    docking.syncDoorGroups(defaultDoorLayoutRecords());
    docking.onOwnerCheck(() => false); // the door's rights are not asked
    return () => {
      setRoomEditPermission(() => ({ ok: true }));
      setDoorRecords(new Map());
    };
  });

  it('are there at the end of the work, through someone who may change the room', () => {
    expect(startTanks('hub', ['ridge', 'floor'], FAT)).toBeNull();
    docking.endBuilds();
    expect([hullBuilds().length, sides()]).toEqual([1, []]);
    skipToTheEnd();
    mayChange = false;
    docking.endBuilds();
    expect([docking.buildBlocker(job()), docking.mayCancelBuild(job()), sides()]).toEqual(['that takes someone who may change this room', false, []]);
    mayChange = true;
    docking.endBuilds();
    expect([hullBuilds(), sides()]).toEqual([[], ['ridge', 'floor']]);
  });

  it('wait for the end of a flight, like those that come off', () => {
    startTanks('hub', ['ridge'], FAT);
    skipToTheEnd();
    docking.endBuilds();
    startTanksOff('hub', ['ridge']);
    skipToTheEnd();
    writeFlightRecord({ ...defaultFlight(), status: 'free-flight' });
    docking.endBuilds();
    expect([docking.buildBlocker(job()), sides()]).toEqual(['this module is in flight', ['ridge']]);
  });

  it('can be called off', () => {
    startTanks('hub', ['ridge'], FAT);
    skipBuildStep();
    docking.cancelBuild(job());
    expect([hullBuilds(), sides()]).toEqual([[], []]);
  });

  it('are not taken off when they are gone by then', () => {
    startTanks('hub', ['ridge'], FAT);
    skipToTheEnd();
    docking.endBuilds();
    startTanksOff('hub', ['ridge']);
    game.doc!.getMap('exterior').delete('tank:ridge');
    docking.endBuilds();
    expect(hullBuilds()).toEqual([]);
  });

  it('are what the view shows while they are looked at, and another length picked is after that', () => {
    vi.spyOn(docking['ownLength'], 'picked').mockReturnValue({ dims: DEFAULT_DIMS, end: 'y+', to: { cols: 2, rows: 3 } });
    const looked = vi.spyOn(docking['ownTanks'], 'picked').mockReturnValue({ up: [{ side: 'ridge', ...FAT, along: 0 }], off: [] });
    docking['seeThroughHull'] = docking['faintShell']; // no canvas to paint it on
    docking['updateProvisionGhost']('east');
    expect(docking['provisionGhost']!.name).toBe('hull-ghosts');
    looked.mockReturnValue(null);
    docking['updateProvisionGhost']('east');
    expect(docking['provisionGhost']!.name).toBe('length-ghost');
  });

  it('have the view on them wide enough for a solar wing, picked or there', () => {
    const wing = { kind: 'wing', side: 'ridge', wide: 12, long: 18, along: 0 } as const;
    const plain = docking['viewOfOutside']();
    expect(plain).toBeGreaterThan(24);
    expect(docking['viewOfOutside']([{ side: 'ridge', ...FAT, along: 0 }])).toBe(plain);
    expect(docking['viewOfOutside']([wing])).toBeGreaterThan(1.4 * plain);
    expect(docking['viewOfOutside']([{ ...wing, side: 'wall-pos' }])).toBeLessThan(docking['viewOfOutside']([wing]));
    putOnHull(game.doc!, { ...wing, took: noMaterials(), job: 'hub@1' });
    expect(docking['viewOfOutside']()).toBe(docking['viewOfOutside']([wing]));
  });

  it('go up and come off again, solar panels like tanks, and are what the view shows', () => {
    expect(startPanels('hub', ['ridge'], { kind: 'wing', wide: 12, long: 18 })).toBeNull();
    skipToTheEnd();
    mayChange = false;
    docking.endBuilds();
    expect([docking.buildBlocker(job()), readHullPanels()]).toEqual(['that takes someone who may change this room', []]);
    mayChange = true;
    docking.endBuilds();
    expect(readHullPanels()).toMatchObject([{ side: 'ridge', kind: 'wing' }]);
    vi.spyOn(docking['ownPanels'], 'picked').mockReturnValue({ up: [{ kind: 'flat', side: 'floor', wide: 3, long: 12, along: 0 }], off: [readHullPanels()[0]] });
    docking['seeThroughHull'] = docking['faintShell']; // no canvas to paint it on
    docking['updateProvisionGhost']('east');
    const ghosts = docking['provisionGhost']!;
    // The panel and what is under it; the wing's foot, its mount and its sheets.
    expect([ghosts.name, ghosts.children.length]).toEqual(['hull-ghosts', 5]);
    const box = new THREE.Box3().setFromObject(ghosts);
    expect(box.max.y).toBeGreaterThan(22);
    expect(box.min.y).toBeLessThan(-1.5);
    expect(startPanelsOff('hub', ['ridge'])).toBeNull();
    skipToTheEnd();
    docking.endBuilds();
    expect([hullBuilds(), readHullPanels()]).toEqual([[], []]);
  });

  it('leave no room for a module or an engine where they lie', () => {
    writeRoomDims(2, 5);
    setDoorRecords(new Map([['east', { wall: 'x+', lateral: 9 }]]));
    // Beside this one, from the door on along the tank.
    const clash = (rows: number) => docking['buildClash']({
      roomId: 'module-a', doorId: 'east', dims: { cols: 2, rows }, pairing: { farWall: 'x-', farLateral: 3 * rows - 6, segments: [] },
    });
    const at = snapExteriorPos('engine-block', 9, -8);
    const engine: FurnitureItem = { id: 'e', kind: 'engine-block', pos: at, rot: at.rot, movable: true };
    const fits = () => validateExteriorPlacement(engine, at, at.rot).ok;
    expect([clash(2), clash(5), fits()]).toEqual([null, null, true]);
    putOnHull(game.doc!, { side: 'wall-pos', across: 4.5, long: 8, along: -8, took: noMaterials(), job: 'hub@1' });
    expect([clash(2), clash(5), fits()]).toEqual([null, 'a fuel tank on this module', false]);
  });
});
