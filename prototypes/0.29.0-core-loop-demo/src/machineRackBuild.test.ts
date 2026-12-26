// machineRackBuild.ts tests: a rack takes up its square, a row of them is one, and its blank
// plates stand before the slots that nothing is in.

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FurnitureItem, Rot } from './furniture';

vi.stubGlobal('window', { location: { search: '' } });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) });
const { FURNITURE_DEFS, buildItemGroup, itemAabb } = await import('./furniture');
const { showSlots } = await import('./machineRackBuild');
const { BAYS, SLOT, slotHigh } = await import('./racks');

const rack = (rot: Rot = 0, x = 0, z = 0): FurnitureItem => ({ id: 'rack', kind: 'machine-rack', pos: { x, z }, rot, movable: true });
const built = (item = rack()): THREE.Group => {
  const group = buildItemGroup(item);
  group.updateMatrixWorld(true);
  return group;
};
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((part) => { if ((part as THREE.Mesh).isMesh) all.push(part as THREE.Mesh); });
  return all;
};
/** How far back is what one sees first in the middle of a slot, m. */
const first = (group: THREE.Group, no: number): number =>
  new THREE.Raycaster(new THREE.Vector3(0.2, slotHigh(no) + 0.41, -3), new THREE.Vector3(0, 0, 1)).intersectObject(group, true)[0].point.z;

describe('a rack for machines', () => {
  it('takes up one square, and its pipes go from edge to edge, so that a row of racks has them in one', () => {
    expect([itemAabb(rack()), itemAabb(rack(1, 3, 2))]).toEqual([{ x0: -0.5, x1: 0.5, z0: -0.5, z1: 0.5 }, { x0: 2.5, x1: 3.5, z0: 1.5, z1: 2.5 }]);
    const box = new THREE.Box3().setFromObject(built(), true);
    expect([box.min.x, box.max.x].map((x) => Math.round(x * 1000) / 1000)).toEqual([-0.5, 0.5]);
    expect([box.min.z >= -0.5, box.max.z <= 0.5, box.min.y > -1e-6, box.max.y > slotHigh(4), box.max.y < 2.5]).toEqual([true, true, true, true, true]);
  });

  it('is drawn with no more than three meshes: there may be forty of them in a room', () => {
    expect(meshes(built()).length).toBeLessThanOrEqual(3);
  });

  it('has a plate before each slot that nothing stands in, and none in the others', () => {
    const group = built();
    expect(BAYS.map((no) => first(group, no) < -0.43)).toEqual([true, true, true, true]);
    showSlots(group, [0, 3]);
    expect(BAYS.map((no) => first(group, no) < -0.4)).toEqual([true, false, false, true]);
    showSlots(group, []);
    // (Not before the machine that is in there, nor through it: they are at the very back.)
    expect(BAYS.map((no) => first(group, no) > 0.36)).toEqual([true, true, true, true]);
    showSlots(group, [1]);
    expect(BAYS.map((no) => first(group, no) < -0.43)).toEqual([false, true, false, false]);
  });

  it('is clicked as a machine is, all of it, and one stands before it for that', () => {
    const { front } = FURNITURE_DEFS['machine-rack'].device!;
    expect([front.x, front.z < -0.5]).toEqual([0, true]);
    for (const mesh of meshes(built())) expect([mesh.userData.isDevice, mesh.userData.deviceId]).toEqual([true, 'rack']);
  });

  it('has four slots that are half a metre high', () => {
    expect([BAYS.length, SLOT.each]).toEqual([4, 0.5]);
  });
});
