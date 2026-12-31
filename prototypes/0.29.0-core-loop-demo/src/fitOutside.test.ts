/**
 * 🧑‍🏭 Somebody in a space suit builds a module by hand (fitOutside.ts): they take what comes next out of the crates at the hatch, set each in at its
 * ghost, and weld it on, up to the last part. What they carry is in its crate until then.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';

vi.stubGlobal('window', { location: { search: '' } });
vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { unitsOfSteps } from './buildUnits';
import { unitsOf, type SomeCargo } from './cargo';
import { bindCratesDoc, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { FitOutside, type FitDeps, type Fitter } from './fitOutside';
import { bindFurnitureDoc } from './furnitureDoc';
import { sitesIn } from './handFitHere';
import type { FitSaid } from './handFitting';
import { farFrom, type Body } from './hullFitting';
import { bindModuleBuildDoc, startModuleBuild } from './moduleBuildDoc';
import { buildSteps } from './moduleSize';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { bindRobotDoc } from './robotDoc';
import type { RoomOutside } from './siteRooms';
import type { V3 } from './spacewalk';
import { bindWarehouseDoc } from './warehouseDoc';

const steps = buildSteps({ cols: 1, rows: 1 });
const units = unitsOfSteps(steps);
const EYE = new THREE.PerspectiveCamera();
const HATCH: V3 = { x: -1, y: 1.8, z: -4 };
const half = { halfX: 3, halfZ: 3 };

let doc = new Y.Doc();
let at: V3 = { ...HATCH };
let isAtHatch = true;
let people: Fitter[] = [];
let [said, solid]: [string[], Body[]] = [[], []];
let carried: Array<FitSaid | null> = [];
let builds: FitOutside;
const close = vi.fn();

const crateWith = (id: string, cargo: SomeCargo): void => {
  writeCrate(id, { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: 1, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, 'stock', { in: { ...noOre(), ...cargo }, out: noOre() });
};
const outside = (over: Partial<FitDeps> = {}): FitOutside => new FitOutside({
  rooms: { now: (): RoomOutside[] => [{ room: 'lock', name: 'The lock', doc, at: { x: 0, z: 0, rotY: 0 }, door: (id) => (id === 'east' ? { wall: 'x+', lateral: 0, half } : null) }], call: () => {}, close },
  at: () => at, atHatch: () => isAtHatch, people: () => people, say: (text) => void said.push(text), solid: (bodies) => void solid.push(...bodies), carries: (one) => void carried.push(one), ...over,
});
const on = (): number[] => [...(sitesIn(doc)[0]?.record.fitted ?? [])];
const left = (kind: 'squaretube' | 'panel'): number => unitsOf(crateOf('crate-a')!.ore, kind);
const goTo = (x: number, y: number, z: number): void => { [at, isAtHatch] = [{ x, y, z }, false]; };
const toHatch = (): void => { [at, isAtHatch] = [{ ...HATCH }, true]; };
/** Right above the module that is built in the east, where nearly all of it is in reach. */
const over = (): void => goTo(9.5, 5.5, 0);
/** They hold G until it is on, and the game has written that down. */
async function weld(most = 60): Promise<number> {
  let t = 0;
  for (; t < most && builds.holdsOn; t += 0.1) {
    builds.tick(0.1, { works: true, spot: null }, EYE);
    await Promise.resolve();
    await new Promise((done) => setImmediate(done));
  }
  return t;
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'lock');
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindRobotDoc]) bind(doc);
  expect(startModuleBuild({
    kind: 'new', roomId: 'module-a', name: 'Lab', dims: { cols: 1, rows: 1 }, doorId: 'east', steps,
    pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a', farDoor: 'd:1', farWall: 'x-', farLateral: 0 },
  })).toBeNull();
  crateWith('crate-a', { squaretube: 9, panel: 12, insulation: 3, roundtube: 8 });
  [people, said, solid, carried] = [[], [], [], []];
  close.mockClear();
  toHatch();
  builds = outside();
});

describe('building by hand', () => {
  it('🧺 takes what comes next at the hatch, as much as they can carry, and it is in its crate still', () => {
    expect(builds.words()).toMatchObject({ name: 'Lab', percent: 0, needs: '5 square tubes', has: '', mayTake: true });
    const push = builds.push;
    builds.press();
    expect(carried.at(-1)).toEqual({ kinds: Array(4).fill('squaretube') });
    expect([left('squaretube'), builds.push < push, builds.words()!.has]).toEqual([9, true, '4 square tubes']);
    expect([builds.words()!.mayTake, builds.take()]).toEqual([false, false]);
    // Out there, away from the hatch, there is nothing to take.
    over();
    builds.dispose();
    expect([carried.at(-1), left('squaretube'), close.mock.calls.length]).toEqual([null, 9, 1]);
  });

  it('👻 sets one in where its ghost is, once they are near, and it is on when both of its spots are welded', async () => {
    builds.press();
    builds.press();
    expect(said.at(-1)).toMatch(/^The green ghost is \d+ m off/);
    over();
    builds.press();
    expect([builds.holdsOn, on(), carried.at(-1)]).toEqual([true, [], { kinds: Array(3).fill('squaretube'), at: { job: 'module-a', no: expect.any(Number) } }]);
    const { no } = carried.at(-1)!.at!;
    expect(builds.worksAt).not.toBeNull();
    // Nothing happens as long as nobody works on it.
    for (let i = 0; i < 100; i++) builds.tick(0.1, { works: false, spot: null }, EYE);
    expect(on()).toEqual([]);
    expect(await weld()).toBeGreaterThan(5);
    expect([on(), left('squaretube'), carried.at(-1)]).toEqual([[no], 8, { kinds: Array(3).fill('squaretube') }]);
    expect(said.at(-1)).toMatch(/^It is on\./);
  });

  it('🚪 whoever goes in while they fit the last part that they have holds nothing any more, for the others either', async () => {
    builds.press();
    over();
    for (let i = 0; i < 3; i++) {
      builds.press();
      await weld();
    }
    builds.press();
    expect(carried.at(-1)).toEqual({ kinds: [], at: { job: 'module-a', no: expect.any(Number) } });
    builds.dispose();
    expect([carried.at(-1), on().length, left('squaretube')]).toEqual([null, 3, 6]);
  });

  it('🖱️ the pointer finds the ghosts, and then the spots', () => {
    builds.press();
    goTo(9.5, 1.7, -8);
    const ray = new THREE.Ray(new THREE.Vector3(at.x, at.y, at.z), new THREE.Vector3(0, 0, 1));
    const found = new Set<number>();
    for (let x = -0.6; x <= 0.6; x += 0.02) for (let y = -0.6; y <= 0.6; y += 0.02) {
      const hit = builds.pick(new THREE.Ray(ray.origin, new THREE.Vector3(x, y, 1).normalize()));
      if (hit?.what === 'ghost') found.add(hit.no);
    }
    expect([...found].sort()).toEqual([0, 1, 2, 3]);
    expect(builds.pick(new THREE.Ray(ray.origin, new THREE.Vector3(0, 0, -1)))).toBeNull();
    // From there it is out of reach, and they get to see where it is.
    builds.place(2);
    expect([builds.holdsOn, said.at(-1)]).toEqual([false, expect.stringMatching(/^The green ghost is \d+ m off/)]);
    const eyes = new THREE.Vector3(at.x, at.y, at.z);
    expect(builds.pick(new THREE.Ray(eyes, builds.sought!.clone().sub(eyes).normalize()))).toEqual({ what: 'ghost', no: 2 });
    goTo(9.5, 1.7, -5);
    builds.place(2);
    expect([builds.holdsOn, carried.at(-1)!.at!.no]).toEqual([true, 2]);
    const eye = new THREE.Vector3(at.x, at.y, at.z);
    expect(builds.pick(new THREE.Ray(eye, builds.worksAt!.clone().sub(eye).normalize()))).toEqual({ what: 'spot', i: 0 });
  });

  it('🚀 lets go of it when they fly off, and has it in the paws again', () => {
    builds.press();
    over();
    builds.press();
    goTo(40, 2, 0);
    builds.tick(0.1, { works: true, spot: null }, EYE);
    expect([builds.holdsOn, carried.at(-1), on()]).toEqual([false, { kinds: Array(4).fill('squaretube') }, []]);
  });

  it('🧱 up to the last part, and then the hull is solid once they are out of it', async () => {
    let trips = 0;
    // (All that the crate has goes on, and there is one more of each than it takes.)
    for (; trips < 20 && on().length < units.length && sitesIn(doc).length > 0; trips++) {
      toHatch();
      builds.tick(1, { works: false, spot: null }, EYE);
      expect([trips, builds.take()]).toEqual([trips, true]);
      for (let i = 0; i < 40 && carried.at(-1) !== null; i++) {
        for (const spot of [[9.5, 5.5, 0], [9.5, 1.7, -5], [9.5, 1.7, 5], [13, 1.7, 0], [9.5, 1.7, 0]] as const) {
          goTo(spot[0], spot[1], spot[2]);
          builds.tick(1, { works: false, spot: null }, EYE);
          builds.press();
          if (builds.holdsOn) break;
        }
        if (!builds.holdsOn) break;
        await weld();
        if (on().length === units.length) goTo(9.2, 1.7, 0);
      }
    }
    expect([on().length, trips]).toEqual([units.length, 8]);
    expect(said.at(-1)).toMatch(/^✅ That was the last part: Lab is whole\. It is joined to its door now\./);
    // (The tube to it is, from the start.)
    const tube = solid.length;
    expect([builds.words(), tube > 0, solid.every((body) => 'r' in body)]).toEqual([null, true, true]);
    goTo(9.5, 1.7, -9);
    builds.tick(1, { works: false, spot: null }, EYE);
    builds.tick(1, { works: false, spot: null }, EYE);
    expect(solid).toHaveLength(tube + 1);
    const hull = solid.at(-1)!;
    expect([farFrom(hull, { x: 9.2, y: 1.7, z: 0 }), farFrom(hull, { x: 0, y: 1.7, z: 0 }) > 2, builds.shut()]).toEqual([0, true, []]);
  });
});

describe('with others out there', () => {
  it('leaves them what they carry, and the place that they are at', () => {
    people = [{ id: 'bo', at: { x: 9, y: 5, z: 0 }, fits: { kinds: ['squaretube', 'squaretube'], at: { job: 'module-a', no: 1, welds: true } } }];
    builds.tick(1, { works: false, spot: null }, EYE);
    builds.press();
    // Five of them first: one is being fitted, two are on the way, and two are left. Then it is panels and tubes for the next step.
    const { kinds } = carried.at(-1)!;
    expect([kinds.length, kinds.slice(0, 2), kinds.includes('panel')]).toEqual([4, ['squaretube', 'squaretube'], true]);
    over();
    builds.press();
    expect([1, undefined]).not.toContain(carried.at(-1)!.at?.no);
  });

  it('is told when somebody else was quicker with what they have', () => {
    builds.press();
    noteCrateCount('crate-a', 'more', { in: noOre(), out: { ...noOre(), squaretube: 9 } });
    builds.tick(1, { works: false, spot: null }, EYE);
    expect([carried.at(-1), said.at(-1)]).toEqual([null, 'That part isn’t in its crate any more.']);
    // …and what there is to do now.
    builds.press();
    expect(carried.at(-1)!.kinds.every((kind) => kind !== 'squaretube')).toBe(true);
  });
});
