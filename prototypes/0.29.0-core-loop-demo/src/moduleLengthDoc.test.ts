/**
 * ↔️ A room's own module made longer or shorter, in the docs: the job's start
 * and what refuses it, and its end, when the walls and everything between them
 * get their new places at once.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords, doorPlaceIn, readAllDoorLayout, writeDoorLabel, writeDoorLayout } from './doorLayoutDoc';
import { setDoorRecords } from './doorLayout';
import { bindDoorPolicy, gateAccessIn, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, writeDoorPairing } from './doorsDoc';
import {
  DEFAULT_DIMS, bindFloorPlan, readRoomDims, roomPlanArrived, takeRoomShift, writeCupolaWall, writeRoomDims, type RoomDims,
} from './floorPlanDoc';
import { bindFurnitureDoc, placedFurnitureIn, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { setChainBoxProvider } from './hull';
import type { HullTank } from './hullTank';
import { addMaterialsTo, eachKind, noMaterials, type LengthBuild } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, doorsHeld, lengthBuild, readRoomBuilds, skipBuildStep, startModuleBuild } from './moduleBuildDoc';
import { atItsLongest, changedModule, endLengthJob, endName, lengthBlocker, likelyEnd, startLengthJob, stillThatSize } from './moduleLengthDoc';
import { buildSteps, lengthOf, lengthSteps, ringsBill } from './moduleSize';
import { bindRobotDoc, readRobotConfig, writeRobotConfig } from './robotDoc';
import { harvestIntoAtlas } from './stationAtlas';
import { bindWindowLayoutDoc, readAllWindowLayout, writeWindowLayout } from './windowLayoutDoc';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const seed = (room: string) => `ssf://room#room=${room}`;
const LONG = { cols: 2, rows: 3 };

function bind(doc: Y.Doc): Y.Doc {
  bindFloorPlan(doc);
  bindFurnitureDoc(doc);
  bindDoorLayoutDoc(doc);
  bindWindowLayoutDoc(doc);
  bindRobotDoc(doc);
  bindModuleBuildDoc(doc);
  bindDoorsDoc(doc);
  bindDoorPolicy(doc);
  roomPlanArrived(doc);
  setDoorRecords(readAllDoorLayout().size ? readAllDoorLayout() : defaultDoorLayoutRecords());
  return doc;
}

const copyOf = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};

const table = (id: string, x: number, z: number) => writeFurnitureItem({ id, kind: 'lamp-table', pos: { x, z }, rot: 0, movable: true });
const at = (id: string) => { const { x, z } = readAllFurniture().get(id)!; return [x, z]; };

/** The job under way, all its labor done. */
function worked(): LengthBuild {
  while (skipBuildStep()) { /* on to the next step */ }
  const job = lengthBuild()!;
  expect(job.state).toBe('built');
  return job.record;
}

/** The whole of it, start to end. */
function changed(end: 'y+' | 'y-', to: RoomDims): void {
  expect(startLengthJob('hub', end, to)).toBeNull();
  expect(endLengthJob('hub', worked())).toBeNull();
}

/** Two games that each went on alone hear of each other. */
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

let doc: Y.Doc;
beforeEach(() => {
  store.clear();
  setChainBoxProvider(() => []);
  doc = bind(new Y.Doc());
  harvestIntoAtlas({ roomId: 'hub', name: 'HUB', doors: [] });
  table('stays', 0.5, 0.5);
  table('comes', 3.5, 5.5);
});

describe('a module made longer', () => {
  it('gets its ring, and everything in it its new place, at the end and not before', () => {
    writeWindowLayout({ id: 'w', surface: 'wall-pos', along: 2, across: 2, w: 3, h: 1.8, r: 0.4 });
    writeFurnitureItem({ id: 'dock', kind: 'charging-dock', pos: { x: -2, z: 1 }, rot: 0, movable: true });
    writeRobotConfig('dock', { routine: 'custom', script: [{ kind: 'goto', x: 1, z: 1 }] });
    expect(startLengthJob('hub', 'y+', LONG)).toBeNull();
    const { record } = lengthBuild()!;
    expect(record).toMatchObject({ kind: 'longer', roomId: 'hub', name: 'HUB', end: 'y+', dims: DEFAULT_DIMS, to: LONG, steps: lengthSteps(DEFAULT_DIMS, LONG) });
    expect([readRoomDims(), at('stays'), at('comes')]).toEqual([DEFAULT_DIMS, [0.5, 0.5], [3.5, 5.5]]);

    const job = worked();
    const { stock } = readRoomBuilds();
    expect(endLengthJob('hub', job)).toBeNull();
    expect([readRoomDims(), at('stays'), at('comes')]).toEqual([LONG, [0.5, -2.5], [3.5, 8.5]]);
    expect(readAllWindowLayout().get('w')!.along).toBe(-1);
    expect(readRobotConfig('dock')).toEqual({ routine: 'custom', script: [{ kind: 'goto', x: 1, z: -2 }] });
    // The materials it took are gone, and it can be had again.
    expect([lengthBuild(), stock.beam > 0, readRoomBuilds().stock.beam]).toEqual([null, true, 0]);
    expect(startLengthJob('hub', 'y-', { cols: 2, rows: 4 })).toBeNull();
  });

  it('is not called by an id nobody has seen, when it has no name of its own', () => {
    harvestIntoAtlas({ roomId: 'hub', name: 'hub', doors: [] });
    startLengthJob('hub', 'y+', LONG);
    expect(lengthBuild()!.record.name).toBe('This module');
  });

  it('holds the doors in the end cap that is off, and no other', () => {
    writeDoorPolicy('south', { construction: 'owner', passage: 'open', adapter: true, gate: 3 } as never);
    writeDoorPolicy('north', { construction: 'owner', passage: 'open', adapter: true, gate: 4 } as never);
    startLengthJob('hub', 'y+', LONG);
    expect([...doorsHeld().keys()]).toEqual(['south']);
    expect(gateAccessIn(doc, 'south')).toEqual({ access: 'closed', granted: false });
    expect(gateAccessIn(doc, 'north').access).toBe('open');
    endLengthJob('hub', worked());
    expect(doorsHeld().size).toBe(0);
    expect(gateAccessIn(doc, 'south').access).toBe('open');
  });

  it("keeps an old room's doors where they stand on their walls", () => {
    // Such a room has no door records, and may have slid a door.
    doc.getMap('floorPlan').set('door:east', { x: 6, z: 1.5 });
    expect(defaultDoorLayoutRecords().get('east')).toMatchObject({ wall: 'x+', lateral: 2 });
    startLengthJob('hub', 'y+', LONG);
    const lateral = () => Object.fromEntries([...readAllDoorLayout().values()].map((d) => [d.id, d.lateral]));
    expect(lateral()).toEqual({ east: 2, west: 0, north: 0, south: 0 });
    endLengthJob('hub', worked());
    expect(lateral()).toEqual({ east: -1, west: -3, north: 0, south: 0 });
  });

  it('is there for every other game in one go, the size and the measure first', () => {
    startLengthJob('hub', 'y-', LONG);
    const job = worked();
    const other = copyOf(doc);
    const heard: string[] = [];
    let transactions = 0;
    for (const map of ['floorPlan', 'furniture', 'doorLayout', 'windowLayout', 'robot', 'moduleBuild']) other.getMap(map).observe(() => heard.push(map));
    other.on('afterTransaction', () => transactions++);
    doc.on('update', (update: Uint8Array) => Y.applyUpdate(other, update));
    endLengthJob('hub', job);
    expect(heard).toEqual(['floorPlan', 'furniture', 'doorLayout', 'moduleBuild']);
    expect(transactions).toBe(1);
    expect(other.getMap('floorPlan').toJSON()).toMatchObject({ dims: LONG, moved: { x: 0, z: 3 } });
  });

  it('comes out the same when two games end it at once', () => {
    startLengthJob('hub', 'y+', LONG);
    const job = worked();
    const other = copyOf(doc);
    endLengthJob('hub', job);
    bind(other);
    endLengthJob('hub', job);
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    expect([readRoomDims(), at('stays'), at('comes'), readRoomBuilds().stock.beam]).toEqual([LONG, [0.5, -2.5], [3.5, 8.5], 0]);
    expect(other.getMap('floorPlan').get('moved')).toEqual({ x: 0, z: -3 });
  });

  it('not twice at a time', () => {
    startLengthJob('hub', 'y+', LONG);
    expect(startLengthJob('hub', 'y-', LONG)).toBe('an end cap is off already');
  });
});

describe('a module made shorter', () => {
  beforeEach(() => {
    writeRoomDims(LONG.cols, LONG.rows);
    table('comes', 3.5, 8.5);
  });

  it('gives its ring back', () => {
    expect(startLengthJob('hub', 'y+', DEFAULT_DIMS)).toBeNull();
    const job = worked();
    expect(job).toMatchObject({ kind: 'shorter', back: ringsBill(LONG, DEFAULT_DIMS) });
    expect(endLengthJob('hub', job)).toBeNull();
    expect([readRoomDims(), at('stays'), at('comes')]).toEqual([DEFAULT_DIMS, [0.5, 3.5], [3.5, 5.5]]);
    expect(readRoomBuilds().stock).toEqual(ringsBill(LONG, DEFAULT_DIMS));
  });

  it('waits for what someone put in the part that goes, meanwhile or before', () => {
    startLengthJob('hub', 'y+', DEFAULT_DIMS);
    const job = worked();
    table('new', -2.5, 4.5);
    expect(endLengthJob('hub', job)).toBe('new is in the part that would go: move it first');
    expect(readRoomDims()).toEqual(LONG);
    table('new', -2.5, 0.5);
    expect(endLengthJob('hub', job)).toBeNull();
  });

  it('is off when the room has another size by then', () => {
    startLengthJob('hub', 'y+', DEFAULT_DIMS);
    const { record } = lengthBuild()!;
    expect(stillThatSize(record)).toBe(true);
    writeRoomDims(2, 4);
    expect(stillThatSize(record)).toBe(false);
  });
});

describe('two games that change the room before hearing of each other', () => {
  // Yjs keeps the word of the higher client id.
  it.each([[1, 2], [2, 1]])('are left with what the size that stays has cost (clients %i and %i)', (here, there) => {
    const plenty = eachKind(() => 100);
    addMaterials(plenty);
    const far = copyOf(doc);
    [doc.clientID, far.clientID] = [here, there];
    changed('y+', LONG);
    changed('y+', DEFAULT_DIMS);
    bind(far);
    changed('y+', LONG);
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      expect(readRoomDims()).toEqual(here > there ? DEFAULT_DIMS : LONG);
      const paid = lengthOf(readRoomDims()) > 2 ? ringsBill(DEFAULT_DIMS, LONG) : noMaterials();
      expect(addMaterialsTo(readRoomBuilds().stock, paid)).toEqual(plenty);
    }
  });

  it.each([[1, 2], [2, 1]])('find what the other one placed where it was placed (clients %i and %i)', (here, there) => {
    writeRoomDims(LONG.cols, LONG.rows);
    table('comes', 3.5, 8.5);
    writeDoorLayout({ id: 'side', wall: 'x+', lateral: 0, placed: true });
    const far = copyOf(doc);
    [doc.clientID, far.clientID] = [here, there];
    changed('y+', DEFAULT_DIMS); // what stays stands 3 m further along now
    bind(far);
    table('new', -2.5, -7.5);
    table('stays', 1.5, 0.5); // moved over by a metre
    writeDoorLabel('side', 'POOL');
    writeDoorLayout({ id: 'long', wall: 'x-', lateral: -6, placed: true });
    writeDoorLayout({ id: 'end', wall: 'y-', lateral: 2, placed: true });
    writeWindowLayout({ id: 'w', surface: 'wall-pos', along: -4, across: 2, w: 3, h: 1.8, r: 0.4 });
    writeRobotConfig('dock', { routine: 'custom', script: [{ kind: 'goto', x: 1, z: -5 }, { kind: 'wait', secs: 2 }] });
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      expect(readRoomDims()).toEqual(DEFAULT_DIMS);
      expect(readAllFurniture().get('new')).toEqual({ kind: 'lamp-table', x: -2.5, z: -4.5, rot: 0, movable: true });
      // Both wrote this one, and one of them is heard: in the same measure.
      expect(at('stays')).toEqual([here > there ? 0.5 : 1.5, 3.5]);
      expect(['side', 'long', 'end'].map((id) => doorPlaceIn(d, id)!.lateral)).toEqual([3, -3, 2]);
      expect(['side', 'long', 'end'].map((id) => readAllDoorLayout().get(id)!.lateral)).toEqual([3, -3, 2]);
      expect(readAllWindowLayout().get('w')!.along).toBe(-1);
      expect(readRobotConfig('dock')).toEqual({ routine: 'custom', script: [{ kind: 'goto', x: 1, z: -2 }, { kind: 'wait', secs: 2 }] });
    }
  });

  // Seen from the end wall it is on, inside or out.
  const wallPieces = (z: number) => {
    writeFurnitureItem({ id: 'engine', kind: 'engine-block', pos: { x: -2, z: z + 0.5 }, rot: 0, movable: true });
    writeFurnitureItem({ id: 'board', kind: 'corkboard', pos: { x: 1, z: z - 0.03 }, rot: 2, movable: true });
    table('against', 3.5, z - 0.5);
  };
  const atWalls = (d: Y.Doc) => ['engine', 'board', 'against'].map((id) => {
    expect(at(id)).toEqual([placedFurnitureIn(d, id)!.x, placedFurnitureIn(d, id)!.z]);
    return at(id);
  });

  it.each([[1, 2], [2, 1]])('find what is at an end wall at that wall still (clients %i and %i)', (here, there) => {
    wallPieces(6);
    const far = copyOf(doc);
    [doc.clientID, far.clientID] = [here, there];
    changed('y+', LONG);
    bind(far);
    for (const id of ['engine', 'board', 'against']) {
      const f = readAllFurniture().get(id)!;
      writeFurnitureItem({ id, kind: f.kind, pos: { x: f.x - 1, z: f.z }, rot: f.rot, movable: true }); // sideways
    }
    writeFurnitureItem({ id: 'other', kind: 'corkboard', pos: { x: 1, z: -5.97 }, rot: 0, movable: true });
    meet(doc, far);
    const over = here > there ? 0 : -1;
    for (const d of [doc, far]) {
      bind(d);
      expect(atWalls(d)).toEqual([[-2 + over, 9.5], [1 + over, 8.97], [3.5 + over, 8.5]]);
      expect(at('other')).toEqual([1, -8.97]);
    }
  });

  it.each([[1, 2], [2, 1]])('find it there too when both changed the length (clients %i and %i)', (here, there) => {
    const far = copyOf(doc);
    [doc.clientID, far.clientID] = [here, there];
    changed('y-', { cols: 2, rows: 4 });
    bind(far);
    changed('y+', LONG);
    wallPieces(9);
    meet(doc, far);
    const wall = here > there ? 12 : 9;
    for (const d of [doc, far]) {
      bind(d);
      expect(lengthOf(readRoomDims()) * 3).toBe(wall);
      expect(atWalls(d)).toEqual([[-2, wall + 0.5], [1, wall - 0.03], [3.5, wall - 0.5]]);
    }
  });

  it('take a record that says nothing of its measure as it stands', () => {
    changed('y+', LONG);
    // An older version of the game writes these, and it reads the room as it is.
    const old = { kind: 'lamp-table', x: 1.5, z: -7.5, rot: 0, movable: true };
    doc.getMap('furniture').set('old', old);
    doc.getMap('furniture').set('odd', { ...old, measure: { x: 0, z: '3' } });
    expect([readAllFurniture().get('old'), readAllFurniture().get('odd')]).toEqual([old, old]);
    // So does this one, while it waits for the room's state.
    const early = new Y.Doc();
    bindFloorPlan(early);
    bindFurnitureDoc(early);
    table('early', 1.5, -7.5);
    meet(doc, early);
    expect(at('early')).toEqual([1.5, -7.5]);
  });
});

describe('what refuses it from outside', () => {
  it('a module at that end, joined or being built', () => {
    writeDoorPairing('south', seed('garden'));
    expect(lengthBlocker('hub', 'y+', LONG)).toBe('DOOR 3 at that end leads to another module: undock it first');
    expect(lengthBlocker('hub', 'y-', LONG)).toBeNull();
    startModuleBuild({
      kind: 'new', roomId: 'lab', name: 'Lab', dims: DEFAULT_DIMS, doorId: 'north', steps: buildSteps(),
      pairing: { paired: true, connectedRoomAddress: seed('lab'), farWall: 'y+' },
    });
    expect(lengthBlocker('hub', 'y-', LONG)).toBe('a module is being built at DOOR 1, at that end');
  });

  it('a module or a tube where it would grow to, but no port of the end cap itself', () => {
    // A garden round the corner: off the east door, turned to stand past the south end.
    writeDoorLayout({ id: 'east', wall: 'x+', lateral: 4, placed: true });
    setDoorRecords(readAllDoorLayout());
    harvestIntoAtlas({
      roomId: 'hub', name: 'HUB',
      doors: [{ doorId: 'east', targetSeed: seed('garden'), transient: false, farWall: 'x-', farLateral: -9, segments: [], wall: 'x+', lateral: 4 }],
    });
    harvestIntoAtlas({ roomId: 'garden', name: 'GARDEN', dims: { cols: 5, rows: 5 }, doors: [] });
    expect(lengthBlocker('hub', 'y+', LONG)).toBeNull(); // beside it
    const tubes: string[] = [];
    setChainBoxProvider((but) => (tubes.push(...(but ?? [])), [{ x0: 2, x1: 8, z0: 9, z1: 11 }]));
    expect(lengthBlocker('hub', 'y+', LONG)).toBe("it would grow into one of this module's own tubes");
    expect(tubes).toEqual([]); // no record says the south door is at that end…
    writeDoorLayout({ id: 'south', wall: 'y+', lateral: 0, placed: true });
    lengthBlocker('hub', 'y+', LONG);
    expect(tubes).toEqual(['south']);
    expect(lengthBlocker('hub', 'y-', LONG)).toBeNull();
  });

  it('a module that stands round the corner', () => {
    const joined = (doorId: string, wall: 'x+' | 'x-' | 'y+' | 'y-', room: string, farWall: typeof wall) =>
      ({ doorId, targetSeed: seed(room), transient: false, segments: [], wall, lateral: 0, farWall, farLateral: 0 });
    harvestIntoAtlas({ roomId: 'hub', name: 'HUB', doors: [joined('east', 'x+', 'a', 'x-')] });
    harvestIntoAtlas({ roomId: 'a', name: 'A', dims: DEFAULT_DIMS, doors: [joined('west', 'x-', 'hub', 'x+'), joined('south', 'y+', 'b', 'y-')] });
    harvestIntoAtlas({ roomId: 'b', name: 'B', dims: DEFAULT_DIMS, doors: [joined('north', 'y-', 'a', 'y+'), joined('west', 'x-', 'pool', 'x+')] });
    harvestIntoAtlas({ roomId: 'pool', name: 'POOL', dims: DEFAULT_DIMS, doors: [joined('east', 'x+', 'b', 'x-')] });
    expect(lengthBlocker('hub', 'y+', LONG)).toBe('it would grow into POOL');
    expect(lengthBlocker('hub', 'y-', LONG)).toBeNull();
  });

  it('a fuel tank on the module beside it', () => {
    harvestIntoAtlas({
      roomId: 'hub', name: 'HUB',
      doors: [{ doorId: 'east', targetSeed: seed('garden'), transient: false, segments: [], wall: 'x+', lateral: 0, farWall: 'x-', farLateral: -12 }],
    });
    const garden = (tanks: HullTank[]) => harvestIntoAtlas({ roomId: 'garden', name: 'GARDEN', dims: { cols: 2, rows: 5 }, doors: [], tanks });
    garden([]);
    expect(lengthBlocker('hub', 'y+', LONG)).toBeNull();
    // Along the side it has towards the hub, past where that ends now.
    garden([{ side: 'wall-neg', across: 4.5, long: 12, along: 3 }]);
    expect(lengthBlocker('hub', 'y+', LONG)).toBe('it would grow into a fuel tank on GARDEN');
    expect(lengthBlocker('hub', 'y-', LONG)).toBeNull();
  });

  it('a neighbour that takes the module apart', () => {
    harvestIntoAtlas({
      roomId: 'garden', name: 'GARDEN', doors: [],
      builds: [{ kind: 'apart', roomId: 'hub', name: 'HUB', doorId: 'west', steps: [1, 1, 1, 1], done: 0, reach: 4, crew: 1, asOf: 1 }],
    });
    expect(lengthBlocker('hub', 'y+', LONG)).toBe('it is being taken apart from GARDEN');
  });
});

describe('the ends of a module', () => {
  const door = (id: string, wall: 'x+' | 'y+' | 'y-', label?: string) => writeDoorLayout({ id, wall, lateral: 0, placed: true, ...(label && { label }) });

  it('go by what is on them, never by a direction', () => {
    expect([endName('y-'), endName('y+')]).toEqual(['the end with DOOR 1', 'the end with DOOR 3']);
    door('a', 'x+');
    door('b', 'y+', 'POOL');
    expect([endName('y-'), endName('y+')]).toEqual(['the bare end', 'the end with POOL']);
  });

  it('are told apart when they are alike', () => {
    door('a', 'x+');
    expect([endName('y-'), endName('y+')]).toEqual(['one end', 'the other end']);
    writeCupolaWall('y+');
    expect([endName('y-'), endName('y+')]).toEqual(['the bare end', 'the cupola end']);
  });

  it('start with the one whose door the player stands at, unless a module hangs on it', () => {
    expect([likelyEnd('north'), likelyEnd('south'), likelyEnd('east'), likelyEnd(null)]).toEqual(['y-', 'y+', 'y-', 'y-']);
    writeDoorPairing('south', seed('garden'));
    expect(likelyEnd('south')).toBe('y-');
    writeDoorPairing('north', seed('lab'));
    expect(likelyEnd('south')).toBe('y-');
  });

  it('take up the most room before the cut or after it', () => {
    const [longer, shorter] = [{ dims: DEFAULT_DIMS, end: 'y+', to: LONG }, { dims: LONG, end: 'y+', to: DEFAULT_DIMS }] as const;
    expect(changedModule(longer)).toEqual({ x: 0, z: 3, rotY: 0, dims: LONG });
    expect(atItsLongest(longer)).toEqual(changedModule(longer));
    expect(atItsLongest(shorter)).toEqual({ x: 0, z: 0, rotY: 0, dims: LONG });
  });
});

describe('how far the measure of the room moved', () => {
  it('is said once, to whoever asks first', () => {
    startLengthJob('hub', 'y+', LONG);
    endLengthJob('hub', worked());
    expect(takeRoomShift()).toEqual({ x: 0, z: -3 });
    expect(takeRoomShift()).toBeNull();
  });

  it('is no change for a game that comes in later, before or after the state has arrived', () => {
    startLengthJob('hub', 'y+', LONG);
    endLengthJob('hub', worked());
    const later = new Y.Doc();
    bindFloorPlan(later);
    Y.applyUpdate(later, Y.encodeStateAsUpdate(doc));
    expect(takeRoomShift()).toBeNull();
    roomPlanArrived(later);
    expect(takeRoomShift()).toBeNull();
    bindFloorPlan(copyOf(doc));
    expect(takeRoomShift()).toBeNull();
  });
});
