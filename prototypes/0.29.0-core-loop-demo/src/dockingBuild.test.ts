/**
 * 🏗️ START BUILDING at a door (docking.ts startBuild): the node mints the new
 * module over an await, and the door may be another player's, elsewhere or
 * gone by the answer. Then nothing is started: the connection's parts come
 * back, and the module is forgotten. The parts come back as well when the
 * build is off later, to the player who started it and no other.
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
    location: { search: '', hash: '' }, localStorage: g.localStorage,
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
import { defaultDoorLayoutRecords } from './doorLayoutDoc';
import { bindDoorPolicy, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, readDoor, writeDoorPairing, writeDoorTombstone } from './doorsDoc';
import { DEFAULT_DIMS } from './floorPlanDoc';
import { dropMint, keepMint, keptMint } from './mintedModules';
import { bindModuleBuildDoc, finishModuleBuild, readRoomBuilds, startModuleBuild, tendModuleBuilds, type NewBuild } from './moduleBuildDoc';
import type { DoorBuild } from './moduleBuild';
import { buildSteps } from './moduleSize';
import { bindShipDoc, defaultFlight, writeFlightRecord } from './shipDoc';
import { partsCount } from './stationParts';

const seed = (room: string) => `ssf://room#room=${room}`;
/** Another module on its way at `doorId`. */
const casino = (doorId: string): NewBuild => ({
  kind: 'new', roomId: 'module-b', name: 'Casino', dims: DEFAULT_DIMS, doorId, steps: buildSteps(),
  pairing: { paired: true, connectedRoomAddress: seed('module-b'), farWall: doorId === 'north' ? 'y+' : 'x-' },
});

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
    docking.joinBuiltModule(record as DoorBuild);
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
    expect(doc.getMap('moduleBuild').has('used:module-a')).toBe(true);
    expect([keptMint('module-a'), partsCount('flex')]).toEqual([{ templateId: 'grand-lobby', birthWall: expect.any(String) }, 1]);
  });
});
