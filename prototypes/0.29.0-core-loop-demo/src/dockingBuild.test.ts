/**
 * 🏗️ START BUILDING at a door (docking.ts startBuild): the node mints the new
 * module over an await, and the door may be another player's, elsewhere or
 * gone by the answer. Then nothing is started: the connection's parts come
 * back, and the module is forgotten.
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
  return { store, window };
});

import * as THREE from 'three';
import * as Y from 'yjs';
import { DoorDockingPortSystem } from './docking';
import { setDoorRecords } from './doorLayout';
import { defaultDoorLayoutRecords } from './doorLayoutDoc';
import { bindDoorPolicy, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, writeDoorPairing } from './doorsDoc';
import { standardSteps } from './moduleBuild';
import { bindModuleBuildDoc, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { bindShipDoc, defaultFlight, writeFlightRecord } from './shipDoc';
import { partsCount } from './stationParts';

const seed = (room: string) => `ssf://room#room=${room}`;

describe('START BUILDING at a door', () => {
  let docking: DoorDockingPortSystem;
  let mine: boolean;
  let said: string[];
  let forgotten: string[];

  /** Press it at the east door with a flex joint staged, `meanwhile` while
   *  the node is at it. */
  const press = async (meanwhile: () => void = () => {}) => {
    docking.onProvisionModule(async () => {
      meanwhile();
      return seed('module-a');
    });
    docking['doorState'].get('east')!.segments = [{ kind: 'flex', bendDeg: 0, stretch: 0 }];
    await docking['startBuild']('east', 'grand-lobby');
  };

  beforeEach(() => {
    const doc = new Y.Doc();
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
    docking.onForgetModule((roomId) => forgotten.push(roomId));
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

  it.each<[string, RegExp, () => void]>([
    ['another module joins the door', /already has a vestibule/, () => writeDoorPairing('east', seed('visitor'))],
    ['the door is removed', /this door is gone/, () => docking.removeDoorGroup('east')],
    ['the door moves next to a module being built', /would overlap Casino, which is being built/, () => setDoorRecords(new Map([['east', { wall: 'y-', lateral: 3 }]]))],
    ['the player loses the right to build', /No construction rights/, () => { mine = false; }],
    ['the door gets a docking port', /port was fitted just now/, () => writeDoorPolicy('east', { passage: 'public', construction: 'owner', adapter: true })],
    ['this module flies off', /FREE-FLIGHT/, () => { writeFlightRecord({ ...defaultFlight(), status: 'free-flight' }); }],
    ['the player walks out', /You left the room/, () => { game.window.__ssfRoomId = 'elsewhere'; }],
  ])('starts nothing when %s before the module is minted', async (_, why, meanwhile) => {
    startModuleBuild({ roomId: 'module-b', name: 'Casino', doorId: 'north', pairing: { paired: true, connectedRoomAddress: seed('module-b') }, steps: standardSteps() });
    await press(meanwhile);
    expect(said).toEqual([expect.stringMatching(why)]);
    expect(readRoomBuilds().builds.map((b) => b.record.name)).toEqual(['Casino']);
    expect([partsCount('flex'), forgotten]).toEqual([1, ['module-a']]);
  });
});
