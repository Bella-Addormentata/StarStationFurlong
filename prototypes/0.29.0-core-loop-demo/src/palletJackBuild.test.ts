/** 🛒 The pallet jack: on its wheels, with forks that go up and get longer under something long,
 *  a handle that is where the paws are, and nothing between its forks to click through. */

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { pickPiece } from './firstPersonPick';
import { FURNITURE_DEFS } from './furniture';
import { FORKS_Y, LIFT, WHEELS_Z, jackLook, rollersAt } from './palletJackBuild';

vi.stubGlobal('window', { location: { search: '' } });
const { buildItemGroup } = await import('./furniture');

const build = (kind: 'pallet-jack' | 'cooler' = 'pallet-jack') => buildItemGroup({ id: 'it', kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });

const isSeen = (part: THREE.Object3D): boolean => part.visible && ((part as THREE.Mesh).material as THREE.Material).visible;
/** Every corner of what is to be seen of it. */
function corners(item: THREE.Object3D): THREE.Vector3[] {
  item.updateMatrixWorld(true);
  const all: THREE.Vector3[] = [];
  item.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !isSeen(part)) return;
    const at = (part.geometry as THREE.BufferGeometry).attributes.position;
    for (let i = 0; i < at.count; i++) all.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(part.matrixWorld));
  });
  return all;
}
const most = (item: THREE.Object3D, of: (at: THREE.Vector3) => number): number => Math.max(...corners(item).map(of));

describe('the pallet jack', () => {
  it('stands on its wheels, on the floor that it takes up', () => {
    const item = build();
    const { w, d } = FURNITURE_DEFS['pallet-jack'].footprint!;
    expect(-most(item, ({ y }) => -y)).toBeCloseTo(0, 2);
    expect(most(item, ({ x }) => Math.abs(x))).toBeLessThan(w / 2);
    expect(most(item, ({ z }) => z)).toBeLessThan(d / 2);
    // Let go, its handle stands up.
    expect(most(item, ({ z }) => -z)).toBeLessThan(d / 2);
    expect(most(item, ({ y }) => y)).toBeGreaterThan(1);
  });

  it('raises its forks with what is on them, and keeps its wheels on the floor', () => {
    const item = build();
    const look = jackLook(item);
    const load = (): THREE.Vector3 => { item.updateMatrixWorld(true); return look.load.getWorldPosition(new THREE.Vector3()); };
    expect(load().toArray()).toEqual([0, FORKS_Y, WHEELS_Z]);
    const tips = (): number => Math.max(...corners(item).filter(({ z }) => z > 0.75).map(({ y }) => y));
    const low = tips();
    look.lift(1);
    expect(load().y).toBeCloseTo(FORKS_Y + LIFT, 6);
    expect(tips() - low).toBeCloseTo(LIFT, 6);
    expect(-most(item, ({ y }) => -y)).toBeCloseTo(0, 2);
    // The piston of the pump goes up with them, right under their frame: nothing is open there.
    const over = (y: number): THREE.Intersection[] => new THREE.Raycaster(new THREE.Vector3(1, y, WHEELS_Z + 0.005), new THREE.Vector3(-1, 0, 0)).intersectObject(item, true).filter(({ object, point }) => object.visible && Math.abs(point.x) < 0.03);
    for (let y = 0.44; y < 0.54 + LIFT; y += 0.02) expect([y, over(y).length > 0]).toEqual([y, true]);
  });

  it('has longer forks under something long, and never shorter ones', () => {
    const item = build();
    const look = jackLook(item);
    const end = (): number => most(item, ({ z }) => z) - WHEELS_Z;
    const usual = end();
    look.reach(usual + 0.8);
    expect(end()).toBeCloseTo(usual + 0.8, 6);
    look.reach(0.3);
    expect(end()).toBeCloseTo(usual, 6);
    // There is no gap in them, and its rollers stay as far from the tips.
    look.reach(usual + 0.8);
    item.updateMatrixWorld(true);
    const seen = (z: number): boolean => new THREE.Raycaster(new THREE.Vector3(0.26, 5, WHEELS_Z + z), new THREE.Vector3(0, -1, 0)).intersectObject(item, true).some(({ object }) => isSeen(object));
    for (let z = 0.3; z < usual + 0.75; z += 0.05) expect([z, seen(z)]).toEqual([z, true]);
    const onFloor = corners(item).filter(({ y }) => y < 0.02).map(({ z }) => z - WHEELS_Z);
    expect(Math.max(...onFloor)).toBeGreaterThan(rollersAt(usual + 0.8));
    expect(rollersAt(usual + 0.8) - rollersAt(usual)).toBeCloseTo(0.8, 6);
    expect(rollersAt(0)).toBe(rollersAt(usual));
    expect(usual - rollersAt(usual)).toBeGreaterThan(0.1);
  });

  it('has the end of its handle where it is held, and says how high that is', () => {
    const item = build();
    const look = jackLook(item);
    for (const way of [Math.PI, 2.2, -1.9]) for (const far of [0.35, 0.6, 0.85]) {
      const high = look.handle(way, far);
      const top = corners(item).reduce((a, b) => (b.y > a.y ? b : a));
      expect(Math.hypot(top.x - Math.sin(way) * far, top.z - WHEELS_Z - Math.cos(way) * far)).toBeLessThan(0.16);
      expect(Math.abs(top.y - high)).toBeLessThan(0.05);
    }
    expect(look.handle(Math.PI, 0.9)).toBeLessThan(look.handle(Math.PI, 0.3) - 0.2);
    // (Out of its reach the handle points there, no more.)
    expect(look.handle(Math.PI, 9)).toBeGreaterThan(0.4);
  });

  it('rolls on its big wheels', () => {
    const item = build();
    const turned: number[] = [];
    // (On from where it was.)
    for (const by of [0.2, 0.3]) jackLook(item).roll(by);
    item.traverse((part) => { if (part.rotation.x > 1) turned.push(part.rotation.x); });
    expect(turned).toHaveLength(3);
    for (const x of turned) expect(x).toBeCloseTo(0.5 / 0.112, 6);
  });

  it('is what a click between its forks is for, though there is nothing to be seen', () => {
    const item = build();
    item.updateMatrixWorld(true);
    // (World looks for whatever part of a device is under the pointer.)
    const down = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
    const hit = (x: number, z: number) => down(x, z).intersectObject(item, true)[0]?.object;
    for (const [x, z] of [[0, 0.2], [0, 0.7], [0.225, 0.5], [0.05, WHEELS_Z]]) expect([x, z, hit(x, z)?.userData.isDevice]).toEqual([x, z, true]);
    // (Nor is it seen once World has shown every mesh in the room again.)
    item.traverse((part) => { if (part instanceof THREE.Mesh) part.visible = true; });
    expect([isSeen(hit(0, 0.2)), isSeen(hit(0.225, 0.5)), hit(1.5, 0)]).toEqual([false, true, undefined]);
    // In first person as well.
    expect([pickPiece(down(0, 0.2), new Map([['jack', item]]))?.itemId, pickPiece(down(1.5, 0), new Map([['jack', item]]))]).toEqual(['jack', null]);
  });
});

it('is asked for its parts, and nothing else is', () => {
  expect(() => jackLook(build('cooler'))).toThrow('no pallet jack');
});
