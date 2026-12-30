/**
 * ⚙️ The FABRIC CUTTER in the room (cutterBuild.ts).
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= { addEventListener: () => {}, location: { search: '' } }; });
import { readyCuts } from './cuts';
import { buildFabricCutter } from './cutterBuild';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { PATTERNS } from './knitting';
import { cutBy, noStage, type Sewing } from './sewing';
import { bindSewingDoc, noteSewing, noteStage } from './sewingDoc';

const [cut] = readyCuts();
const sewing: Sewing = { by: { key: 'ann', name: 'Ann' }, at: 5, roll: 'crate-a', knit: PATTERNS[1], cut };
const T = 1_000_000;
let drawn = 0;
beforeEach(() => {
  drawn = 0;
  const has: Record<string, unknown> = { measureText: () => ({ width: 4 }), setTransform: () => { drawn++; } };
  const c2d = new Proxy(has, { get: (of, key: string) => of[key] ?? (() => {}), set: (of, key: string, value) => { of[key] = value; return true; } });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  vi.useFakeTimers({ now: T });
  bindSewingDoc(new Y.Doc());
  return () => { vi.useRealTimers(); };
});

function built(): { group: THREE.Group; update: () => void } {
  const group = new THREE.Group();
  buildFabricCutter({
    itemId: 'cutter',
    m: (color: number, roughness = 0.7, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  let anim: PropAnimHandle | undefined;
  group.traverse((part) => { anim ??= part.userData.propAnim as PropAnimHandle | undefined; });
  return { group, update: () => anim!.update(0.05) };
}

it('stands within its two tiles, whatever it is at, and draws only while it cuts', () => {
  const { group, update } = built();
  const { w, d } = FURNITURE_DEFS['fabric-cutter'].footprint!;
  const inside = (): boolean => {
    group.updateWorldMatrix(true, true);
    const { min, max } = new THREE.Box3().setFromObject(group, true);
    return Math.max(-min.x, max.x) <= w / 2 && Math.max(-min.z, max.z) <= d / 2 && min.y >= -1e-6;
  };
  expect(inside()).toBe(true);
  for (let i = 0; i < 5; i++) update();
  expect(drawn).toBe(1);
  noteSewing('bench', sewing);
  noteStage('bench', { ...noStage(5), cutter: { id: 'cutter', at: T } });
  const { left } = cutBy(sewing, { ...noStage(5), cutter: { id: 'cutter', at: T } }, T)!;
  const beams = new Set<string>();
  for (let at = 0; at <= left + 4000; at += 50) {
    vi.setSystemTime(T + at);
    update();
    if (at % 5000 !== 0) continue;
    expect(inside(), `${at}`).toBe(true);
    beams.add(group.children.filter((part) => part instanceof THREE.Group).map(({ position: { x } }) => x.toFixed(2)).join());
  }
  expect(beams.size).toBeGreaterThan(5);
  const had = drawn;
  expect(had).toBeLessThan(left / 150);
  for (let i = 0; i < 5; i++) update();
  expect(drawn).toBe(had);
  let triangles = 0;
  group.traverse((part) => { if (part instanceof THREE.Mesh) triangles += (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3; });
  expect(triangles).toBeLessThan(5_000);
});
