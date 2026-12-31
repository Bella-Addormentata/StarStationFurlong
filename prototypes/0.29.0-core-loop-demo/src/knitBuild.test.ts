// knitBuild.ts tests: the knitting machine keeps to its two tiles, the fabric hangs down as far as it is, in its own colours, and a rug has its knit on it.

import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { buildKnitRug, buildKnittingMachine, knitPlacesOf, showRug } from './knitBuild';
import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { FABRIC, NO_YARNS, type Loaded } from './knit';
import { FABRIC_H, FABRIC_W } from './knitPaint';
import { COLOURS, KNITS } from './knitTestKit';
import { KNIT_MS, goodsOf } from './knitting';
import { bindKnittingDoc, noteKnitting, notePlaces } from './knittingDoc';
import { bindLoadsDoc, loadOf } from './loadsDoc';
import './loadsHere';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, type SomeOre } from './ore';
import { plain, yarnLook } from './yarn';

const ANN = { key: 'ann-key', name: 'Ann' };
let painted: Uint8ClampedArray[] = [];
beforeEach(() => {
  painted = [];
  const c2d = { putImageData: ({ data }: { data: Uint8ClampedArray }) => { painted.push(data); } };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  vi.useFakeTimers({ now: 1_000_000 });
  const doc = new Y.Doc();
  for (const bind of [bindKnittingDoc, bindFurnitureDoc, bindCratesDoc, bindLoadsDoc]) bind(doc);
  bindModuleBuildDoc(doc, 'home');
  writeFurnitureItem({ id: 'knitter', kind: 'knitting-machine', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  return () => { vi.useRealTimers(); };
});

function built(build: (ctx: BuildCtx) => void): { group: THREE.Group; update: () => void } {
  const group = new THREE.Group();
  build({
    itemId: 'knitter',
    m: (color: number, roughness = 0.7, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  let anim: PropAnimHandle | undefined;
  group.traverse((part) => { anim ??= part.userData.propAnim as PropAnimHandle | undefined; });
  return { group, update: () => anim!.update(0.016) };
}
const boxOf = (part: THREE.Object3D): THREE.Box3 => {
  part.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(part, true);
};
/** The mesh with a knit on it. */
function cloth(group: THREE.Group): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  let found: THREE.Mesh | undefined;
  group.traverse((part) => { if (part instanceof THREE.Mesh && (part.material as THREE.MeshStandardMaterial).map) found = part; });
  return found as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}
const at = (ms: number): void => { vi.setSystemTime(1_000_000 + ms); };

it('stands within its two tiles, whatever it is at, and has not too many triangles', () => {
  const { group, update } = built(buildKnittingMachine);
  const { w, d } = FURNITURE_DEFS['knitting-machine'].footprint!;
  noteKnitting('knitter', { by: ANN, at: 1_000_000, box: 'crate-a', knit: KNITS[2] });
  for (const ms of [0, 2_400, 7_400, KNIT_MS]) {
    at(ms);
    update();
    const { min, max } = boxOf(group);
    expect(Math.max(-min.x, max.x), `${ms}`).toBeLessThanOrEqual(w / 2);
    expect(Math.max(-min.z, max.z), `${ms}`).toBeLessThanOrEqual(d / 2);
    expect(min.y).toBeGreaterThanOrEqual(-1e-6);
  }
  let triangles = 0;
  group.traverse((part) => { if (part instanceof THREE.Mesh) triangles += (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3; });
  expect(triangles).toBeLessThan(9_000);
});

it('lets the fabric down row by row, the first at the bottom, and takes it away with its box', () => {
  const { group, update } = built(buildKnittingMachine);
  const sheet = cloth(group);
  const tall = (): number => { const { min, max } = boxOf(sheet); return max.y - min.y; };
  update();
  expect([tall() < 0.001, painted.length]).toEqual([true, 0]);
  noteKnitting('knitter', { by: ANN, at: 1_000_000, box: 'crate-a', knit: KNITS[2] });
  at(KNIT_MS / 2);
  update();
  expect(tall()).toBeCloseTo(0.48, 2);
  expect(sheet.material.map!.repeat.y).toBeCloseTo(0.5);
  expect(boxOf(sheet).max.y).toBeCloseTo(1.075);
  // It is painted once, and not in every frame.
  update();
  expect(painted).toHaveLength(1);
  expect(painted[0]).toHaveLength(FABRIC_W * FABRIC_H * 4);
  at(KNIT_MS * 2);
  update();
  expect(tall()).toBeCloseTo(0.96, 2);
  noteKnitting('knitter', null);
  update();
  expect(tall()).toBeLessThan(0.001);
});

/** The cones that stand there, from the player's left: which color each has, or null for a place with none. */
function cones(group: THREE.Group): Array<number | null> {
  const found: Array<[number, number | null]> = [];
  group.traverse((part) => {
    if (part instanceof THREE.Group && part.children.length === 4) found.push([part.position.x, part.scale.x < 0.01 ? null : ((part.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex()]);
  });
  return found.sort(([a], [b]) => b - a).map(([, color]) => color);
}
function putOn(places: Loaded, spools: SomeOre): void {
  writeCrate(loadOf('knitter'), { by: ANN, at: 1, opens: [] });
  noteCrateCount(loadOf('knitter'), 'ann', { in: { ...noOre(), ...spools }, out: noOre() });
  notePlaces('knitter', places);
}

it('has cones of the yarns that players put on it, for everybody to see, and nothing on a place without one', () => {
  const { group, update } = built(buildKnittingMachine);
  expect(cones(group)).toEqual([null, null, null, null]);
  const [blue, glow] = [plain('blue'), plain('glow', 'synthetic')];
  putOn([blue, null, glow, blue], { [blue]: 4, [glow]: 2 });
  update();
  const chosen = [yarnLook(blue).color, null, yarnLook(glow).color, yarnLook(blue).color];
  expect(cones(group)).toEqual(chosen);
  // (What it knits is of the yarns that it was begun with.)
  noteKnitting('knitter', { by: ANN, at: 1_000_000, box: 'crate-a', knit: KNITS[2] });
  update();
  expect(cones(group)).toEqual(COLOURS.map((kind) => yarnLook(kind).color));
  noteKnitting('knitter', null);
  notePlaces('knitter', NO_YARNS);
  update();
  // One that nobody knows the place of has the first that is free.
  expect(cones(group).filter((color) => color !== null)).toHaveLength(2);
});

it('has four places to click, 1 to 4 from the player’s left, and shows there what they have in their paws', () => {
  const { group, update } = built(buildKnittingMachine);
  const places = knitPlacesOf(group)!;
  const ray = (x: number, y: number): THREE.Raycaster => new THREE.Raycaster(new THREE.Vector3(x, y, -3), new THREE.Vector3(0, 0, 1));
  group.updateMatrixWorld(true);
  expect([0.45, 0.15, -0.15, -0.45].map((x) => places.pick(ray(x, 1.5)))).toEqual([0, 1, 2, 3]);
  expect([places.pick(ray(0.45, 1.0)), places.pick(ray(0.9, 1.5))]).toEqual([null, null]);
  places.point(2, plain('rust'));
  update();
  expect(cones(group)).toEqual([null, null, yarnLook(plain('rust')).color, null]);
  places.point(null, null);
  update();
  expect(cones(group)).toEqual([null, null, null, null]);
});

it('a rug lies flat, under a swap mat, with its knit on it', () => {
  const { group } = built(buildKnitRug);
  const { min, max } = boxOf(group);
  expect([max.x - min.x < 2.2, max.z - min.z < 1.6, max.y < 0.03, min.y > -1e-6]).toEqual([true, true, true, true]);
  const label = { by: ANN, at: 1, opens: [], holds: { kind: FABRIC, parts: noMaterials(), goods: goodsOf(KNITS[1]), knit: KNITS[1] } };
  showRug(group, { label, ore: goodsOf(KNITS[1]) });
  showRug(group, { label, ore: goodsOf(KNITS[1]) });
  expect(painted).toHaveLength(1);
  // The top of the picture is away from who stands in front of it, and its left at their left.
  const { map } = cloth(group).material;
  expect(map).toBeTruthy();
  const { geometry } = cloth(group);
  const [place, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')];
  for (let i = 0; i < place.count; i++) {
    expect(Math.sign(place.getZ(i))).toBe(uv.getY(i) > 0.5 ? 1 : -1);
    expect(Math.sign(place.getX(i))).toBe(uv.getX(i) < 0.5 ? 1 : -1);
  }
  showRug(group, undefined);
  expect(painted).toHaveLength(1);
});
