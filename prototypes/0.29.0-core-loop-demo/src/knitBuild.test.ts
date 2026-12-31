// knitBuild.ts tests: the knitting machine keeps to its two tiles, the fabric hangs down as far as it is, in its own colours, and a rug has its knit on it.

import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { buildKnitRug, buildKnittingMachine, showRug } from './knitBuild';
import { DYES, FABRIC, YARNS_AT_FIRST, dyeOf, type Yarns } from './knit';
import { FABRIC_H, FABRIC_W } from './knitPaint';
import { KNITS } from './knitTestKit';
import { KNIT_MS, goodsOf } from './knitting';
import { loadYarns, bindKnittingDoc, noteKnitting } from './knittingDoc';
import { noMaterials } from './moduleBuild';

const ANN = { key: 'ann-key', name: 'Ann' };
let painted: Uint8ClampedArray[] = [];
beforeEach(() => {
  painted = [];
  const c2d = { putImageData: ({ data }: { data: Uint8ClampedArray }) => { painted.push(data); } };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  vi.useFakeTimers({ now: 1_000_000 });
  bindKnittingDoc(new Y.Doc());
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
  expect(triangles).toBeLessThan(4_000);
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

it('has cones of the yarns that it is loaded with, for everybody to see', () => {
  const { group, update } = built(buildKnittingMachine);
  const colors = (): Set<number> => {
    const all = new Set<number>();
    group.traverse((part) => { if (part instanceof THREE.Mesh) all.add((part.material as THREE.MeshStandardMaterial).color.getHex()); });
    return all;
  };
  const has = (ids: Yarns): void => { for (const id of DYES.map((dye) => dye.id)) expect(colors().has(dyeOf(id).color), id).toBe(ids.includes(id)); };
  has(YARNS_AT_FIRST);
  const chosen: Yarns = ['blue', 'glow', 'blue', 'gold'];
  loadYarns('knitter', chosen);
  loadYarns('other', ['rust', 'rust', 'rust', 'rust']);
  update();
  has(chosen);
  // (What it knits is of the yarns that it was begun with.)
  noteKnitting('knitter', { by: ANN, at: 1_000_000, box: 'crate-a', knit: KNITS[2] });
  update();
  has(KNITS[2].yarns);
  noteKnitting('knitter', null);
  update();
  has(chosen);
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
