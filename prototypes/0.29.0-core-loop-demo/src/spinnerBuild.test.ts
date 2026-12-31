/**
 * 🧵 The SPINNING MACHINE itself (spinnerBuild.ts), and the spool in a fox's paws (heldView.ts buildSpool): it keeps to its
 * two tiles, its cones fill up in the colour of the yarn, and its screen is painted when there is something new to say.
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Cargo } from './cargo';
import type { PropAnimHandle } from './devices';
import { FURNITURE_DEFS, type BuildCtx } from './furniture';
import { buildSpool } from './heldView';
import { setLoadReader } from './loads';
import { noOre } from './ore';
import * as Y from 'yjs';
import { buildSpinningMachine, spinnerOf } from './spinnerBuild';
import { SPOOL_MS } from './spinning';
import { bindSpinningDoc, noteNeeds, noteSpin, noteSpun } from './spinningDoc';
import { COTTON_YARNS, plain, yarnLook } from './yarn';

const RUST = COTTON_YARNS[1];
let painted = 0;
let inIt: Cargo = noOre();
beforeEach(() => {
  [painted, inIt] = [0, noOre()];
  const c2d = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 8 }) : key === 'setTransform' ? () => { painted++; } : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.useFakeTimers({ now: 1_000_000 });
  bindSpinningDoc(new Y.Doc());
  setLoadReader(() => inIt);
  return () => { vi.useRealTimers(); };
});

function built(): { group: THREE.Group; update: () => void } {
  const group = new THREE.Group();
  buildSpinningMachine({
    itemId: 'spinner',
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
  group.traverse((part) => { if (part instanceof THREE.Mesh) anim ??= part.userData.propAnim as PropAnimHandle | undefined; });
  return { group, update: () => anim!.update(0.016) };
}
/** The color and the thickness of the cones that are there. */
const cones = (group: THREE.Group): Array<[number, number]> => {
  const found: Array<[number, number]> = [];
  group.traverse((part) => {
    if (!(part instanceof THREE.Group) || part.children.length !== 4 || part.scale.x < 0.01) return;
    const yarn = part.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    found.push([yarn.material.color.getHex(), yarn.scale.x]);
  });
  return found;
};

it('stands within its two tiles, whatever it is at, with not too many triangles', () => {
  const { group, update } = built();
  const { w, d } = FURNITURE_DEFS['spinning-machine'].footprint!;
  inIt = { ...noOre(), cotton: 8, iron: 8 };
  for (const run of [false, true]) {
    if (run) noteSpin('spinner', { by: { key: 'a', name: 'A' }, at: 1_000_000, mix: { cotton: 8, iron: 8 }, load: 'crate-a' });
    vi.setSystemTime(1_030_000);
    update();
    group.updateWorldMatrix(true, true);
    const { min, max } = new THREE.Box3().setFromObject(group, true);
    expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(w / 2);
    expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(d / 2 + 1e-6);
    expect(min.y).toBeGreaterThanOrEqual(-1e-6);
  }
  let triangles = 0;
  group.traverse((part) => { if (part instanceof THREE.Mesh) triangles += (part.geometry.index?.count ?? part.geometry.getAttribute('position').count) / 3; });
  expect(triangles).toBeLessThan(18_000);
});

it('its cones fill up in the colour of the yarn, and are there until somebody takes that', () => {
  const { group, update } = built();
  expect(cones(group)).toEqual([]);
  const run = { by: { key: 'a', name: 'A' }, at: 1_000_000, mix: RUST.needs, load: 'crate-a' };
  noteSpin('spinner', run);
  vi.setSystemTime(1_000_000 + SPOOL_MS);
  update();
  const early = cones(group);
  vi.setSystemTime(1_000_000 + 3 * SPOOL_MS);
  update();
  const late = cones(group);
  expect([early.length, late.length, new Set([...early, ...late].map(([color]) => color))]).toEqual([4, 4, new Set([yarnLook(RUST.yarn).color])]);
  expect(late[0][1]).toBeGreaterThan(early[0][1]);
  noteSpun('spinner', run);
  inIt = { ...noOre(), [RUST.yarn]: 2 };
  update();
  expect(cones(group)).toHaveLength(2);
  inIt = noOre();
  update();
  expect(cones(group)).toEqual([]);
});

it('its screen is painted as something changes, and by whoever is at it', () => {
  const { group, update } = built();
  const was = painted;
  update();
  expect(painted).toBe(was);
  noteNeeds('spinner', RUST.needs);
  update();
  inIt = { ...noOre(), cotton: 1 };
  update();
  update();
  expect(painted).toBe(was + 2);
  const handle = spinnerOf(group)!;
  handle.isUsed = true;
  inIt = { ...noOre(), cotton: 2 };
  update();
  expect(painted).toBe(was + 2);
  handle.isUsed = false;
  update();
  expect(painted).toBe(was + 3);
});

it('a spool is between both paws, before the belly', () => {
  const { group, arms, dispose } = buildSpool(plain('blue'));
  const { min, max } = new THREE.Box3().setFromObject(group, true);
  expect([max.x < 0.2, min.x > -0.2, min.z > 0.37, min.y > 0.6]).toEqual([true, true, true, true]);
  expect([arms[0]!.z > 0, arms[1]!.z < 0]).toEqual([true, true]);
  const fox = new THREE.Group().add(group);
  dispose();
  expect(fox.children).toHaveLength(0);
});
