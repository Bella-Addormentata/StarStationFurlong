/**
 * ✂️ The SEWING BENCH in the room (sewingBuild.ts), and what lies on it (sewingPaint.ts).
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= { addEventListener: () => {}, location: { search: '' } }; });
import { readyCuts } from './cuts';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { piecesOf } from './garment';
import { KNIT_H, KNIT_W } from './knit';
import { PATTERNS } from './knitting';
import { noStage, type Sewing } from './sewing';
import { MAT_AT, STITCH_AT, TOP, buildSewingBench, sewingTopOf, type SewingTop } from './sewingBuild';
import { bindSewingDoc, noteSewing, noteStage } from './sewingDoc';
import { regionOf, workView } from './sewingUI';

const [sweater] = readyCuts();
const sewing: Sewing = { by: { key: 'ann', name: 'Ann' }, at: 5, roll: 'crate-a', knit: PATTERNS[1], cut: sweater };
/** What was written on the mat, and how often all of it was drawn anew. */
let [written, drawn] = [[] as string[], 0];
beforeEach(() => {
  [written, drawn] = [[], 0];
  const has: Record<string, unknown> = { putImageData: () => {}, measureText: () => ({ width: 4 }), fillText: (text: string) => { written.push(text); }, setTransform: () => { drawn++; } };
  const c2d = new Proxy(has, { get: (of, key: string) => of[key] ?? (() => {}), set: (of, key: string, value) => { of[key] = value; return true; } });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  bindSewingDoc(new Y.Doc());
});

function built(): { group: THREE.Group; top: SewingTop } {
  const group = new THREE.Group();
  buildSewingBench({
    itemId: 'bench',
    m: (color: number, roughness = 0.7, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  let top: SewingTop | null = null;
  group.traverse((part) => { top ??= sewingTopOf(part.userData.propAnim); });
  return { group, top: top! };
}

it('stands within its two tiles, and has not too many triangles', () => {
  const { group } = built();
  const { w, d } = FURNITURE_DEFS['sewing-bench'].footprint!;
  group.updateWorldMatrix(true, true);
  const { min, max } = new THREE.Box3().setFromObject(group, true);
  expect([Math.max(-min.x, max.x) <= w / 2, Math.max(-min.z, max.z) <= d / 2, min.y >= -1e-6]).toEqual([true, true, true]);
  let triangles = 0;
  group.traverse((part) => { if (part instanceof THREE.Mesh) triangles += (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3; });
  expect(triangles).toBeLessThan(5_000);
});

it('knows where on the fabric the player points, wherever it stands and whichever way', () => {
  const { group, top } = built();
  for (const [x, z, turn] of [[0, 0, 0], [7, -3, Math.PI / 2], [-4, 11, 2.2]]) {
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    group.updateWorldMatrix(true, true);
    for (const [s, t] of [[0, 0], [KNIT_W, KNIT_H], [12.5, 40]]) {
      const to = top.toWorld({ x: MAT_AT.x - (s - KNIT_W / 2) * STITCH_AT, y: TOP + 0.003, z: MAT_AT.z - (t - KNIT_H / 2) * STITCH_AT });
      const { eye } = workView(16 / 9, regionOf(sweater.shape, { cut: 'front' }));
      const from = top.toWorld(eye);
      const [a, b] = top.spotAt(new THREE.Ray(from, to.clone().sub(from).normalize()))!;
      expect([Math.abs(a - s) < 1e-6, Math.abs(b - t) < 1e-6]).toEqual([true, true]);
    }
  }
  expect(top.spotAt(new THREE.Ray(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 1, 0)))).toBeNull();
});

it('shows what is on it, each piece until it is cut out, and draws only when that changes', () => {
  const { top } = built();
  expect([written, drawn]).toEqual([[], 1]);
  for (let i = 0; i < 5; i++) top.update(0.016);
  expect(drawn).toBe(1);
  noteSewing('bench', sewing);
  top.update(0.016);
  expect([written, drawn]).toEqual([['FRONT', 'BACK', 'LEFT SLEEVE', 'RIGHT SLEEVE'], 2]);
  written = [];
  noteStage('bench', { ...noStage(5), cut: ['front', 'back'] });
  top.update(0.016);
  expect(written).toEqual(['LEFT SLEEVE', 'RIGHT SLEEVE']);
  // What the player's own hand does is there at once.
  const had = drawn;
  top.setLive({ cut: { path: [[1, 1], [2, 2]], at: [2, 2] } });
  top.update(0.016);
  expect(drawn).toBe(had + 1);
  for (let sewn = 0; sewn <= 4; sewn++) {
    noteStage('bench', { ...noStage(5), cut: piecesOf(sweater.shape), sewn });
    top.setLive(sewn < 4 ? { through: 3, to: [1, 1] } : null);
    top.update(0.016);
  }
  noteSewing('bench', null);
  written = [];
  top.update(0.016);
  expect(written).toEqual([]);
});

it('the scissors and the needle are there only in a hand at work, and the scissors point where they go', () => {
  const { group, top } = built();
  const tools = (): boolean[] => group.children.filter((part) => part instanceof THREE.Group).map(({ visible }) => visible);
  expect(tools()).toEqual([false, false]);
  for (let x = 10; x < 30; x++) top.setHand('scissors', [x, 20], true);
  expect(tools()).toEqual([true, false]);
  const [scissors] = group.children.filter((part) => part instanceof THREE.Group);
  // (Towards more stitches is −x on the bench; the scissors' own blades point to −z.)
  const point = new THREE.Vector3(0, 0, -1).applyEuler(scissors.rotation);
  expect(point.x).toBeLessThan(-0.95);
  top.setHand('needle', [3, 3]);
  expect(tools()).toEqual([false, true]);
  top.setHand(null);
  expect(tools()).toEqual([false, false]);
});
