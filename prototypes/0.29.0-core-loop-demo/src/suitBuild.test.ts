/** 👩‍🚀 A space suit as it looks (suitBuild.ts, suitStandBuild.ts): on a fox and on its stand, and gone again without a trace. */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { buildItemGroup, disposeItemGroup } from './furniture';
import type { FurnitureItem } from './furniture';
import { isSuitGear, type SuitPart } from './suit';
import { JOINTS, SuitLook, THRUSTERS } from './suitBuild';
import { showSuitStand } from './suitStandBuild';
import { layerOf, wholeSuit } from './suitTestKit';

const ann = { key: 'ann-key', name: 'Ann' };
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: () => {} }) }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
});
const only = (...parts: SuitPart[]) => new Map([...wholeSuit(ann)].filter(([part]) => parts.includes(part)));
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((part) => { if (part instanceof THREE.Mesh) all.push(part); });
  return all;
};
const triangles = (look: SuitLook): number => JOINTS.flatMap((joint) => meshes(look.on[joint])).reduce((sum, { geometry }) => sum + (geometry.index?.count ?? geometry.attributes.position.count) / 3, 0);

it('has something on every joint once it is whole, and nothing that is not there', () => {
  const look = new SuitLook(wholeSuit(ann), null);
  for (const joint of JOINTS) {
    expect(meshes(look.on[joint]).length, joint).toBeGreaterThan(0);
    for (const { geometry } of meshes(look.on[joint])) expect([...geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
  }
  expect(look.layer).toBe('outer');
  // (There may be several of them in a room.)
  expect(triangles(look)).toBeLessThan(130_000);
  const bare = new SuitLook(only('cooling'), null);
  expect([bare.layer, meshes(bare.on.head).length]).toEqual(['cooling', 0]);
  expect(new SuitLook(only('cooling', 'pressure'), null).layer).toBe('pressure');
  expect(triangles(new SuitLook(only('cooling', 'pressure', 'outer', 'life-pack'), null))).toBeLessThan(triangles(look));
});

it('has eight nozzles, that push every way', () => {
  expect(THRUSTERS).toHaveLength(8);
  for (const k of [0, 1, 2]) for (const s of [-1, 1]) expect(THRUSTERS.filter(({ way }) => way[k] * s > 0.3)).toHaveLength(4);
});

it('leaves nothing behind', () => {
  const [look, rig, freed] = [new SuitLook(wholeSuit(ann), null), new THREE.Group(), vi.fn()];
  for (const joint of JOINTS) rig.add(look.on[joint]);
  const all = meshes(rig);
  for (const { geometry } of all) geometry.addEventListener('dispose', freed);
  look.dispose();
  expect([rig.children.length, freed.mock.calls.length]).toEqual([0, all.length]);
});

it('hangs on its stand, but for while somebody is in it', () => {
  const item: FurnitureItem = { id: 'stand', kind: 'suit-stand', pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const piece = buildItemGroup(item);
  const empty = meshes(piece).length;
  const size = (): number => meshes(piece).length - empty;
  showSuitStand(piece, wholeSuit(ann), false, 0.5);
  const whole = size();
  expect(whole).toBeGreaterThan(20);
  showSuitStand(piece, wholeSuit(ann), true, 0.5);
  expect(size()).toBe(0);
  showSuitStand(piece, new Map([['cooling', layerOf('cooling', ann)]]), false, null);
  expect(size()).toBeGreaterThan(0);
  expect(size()).toBeLessThan(whole);
  // It is no wider than the floor it takes.
  const box = new THREE.Box3().setFromObject(piece);
  expect([box.min.x, box.min.z, -box.max.x, -box.max.z].every((at) => at >= -1.02)).toBe(true);
  const freed = vi.fn();
  for (const { geometry } of meshes(piece)) geometry.addEventListener('dispose', freed);
  disposeItemGroup(piece);
  expect(freed.mock.calls.length).toBeGreaterThanOrEqual(empty);
  expect([...only('helmet').keys()].every(isSuitGear)).toBe(true);
});
