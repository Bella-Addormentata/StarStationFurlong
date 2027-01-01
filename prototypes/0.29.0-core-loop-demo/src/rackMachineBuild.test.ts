// rackMachineBuild.ts tests: each machine fits the slots that it takes, and its square of floor;
// what moves on it moves, and it says what it is and for how many.

import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PropAnimHandle } from './devices';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { setGridHere } from './powerState';
import type { GridPower } from './stationPower';

const written: string[] = [];
const c2d = new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => written.push(text) : key === 'measureText' ? () => ({ width: 9 }) : () => {}), set: () => true });
vi.stubGlobal('window', { location: { search: '' } });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
const { FURNITURE_DEFS, buildItemGroup, disposeItemGroup } = await import('./furniture');
const { PLATE_IDLE, PLATE_WORKS } = await import('./fuelCellBuild');
const { bayOf, bayPlace, placesOf, slotHigh, SLOT } = await import('./racks');
const { JOBS, SIZES, machineFor } = await import('./stationMachines');

const inRack = (kind: FurnitureKind, no = 0): FurnitureItem => {
  const { rot, ...pos } = bayPlace({ x: 0, z: 0, rot: 0 }, no, kind);
  return { id: kind, kind, pos, rot, movable: true, bay: bayOf('rack', no) };
};
const onFloor = (kind: FurnitureKind): FurnitureItem => ({ id: kind, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
const built = (item: FurnitureItem): THREE.Group => {
  const group = buildItemGroup(item);
  group.updateMatrixWorld(true);
  return group;
};
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((part) => { if ((part as THREE.Mesh).isMesh) all.push(part as THREE.Mesh); });
  return all;
};
const animOf = (group: THREE.Object3D): PropAnimHandle => meshes(group).map(({ userData }) => userData.propAnim as PropAnimHandle).find(Boolean)!;
const boxOf = (group: THREE.Group): THREE.Box3 => new THREE.Box3().setFromObject(group, true);
const grid = (gives: number): GridPower => ({ modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0, hydrogen: { rooms: [], held: 4200, hold: 10_000, gives, most: 10_000, takes: 0, rate: 0, tanks: [] } });
const ALL = JOBS.flatMap((job) => SIZES.map((size) => machineFor(job, size)));

afterEach(() => setGridHere(null));

describe('a machine in a rack', () => {
  it('fits the slots that it takes, between the posts, and stands on its shelf', () => {
    for (const { kind } of ALL) {
      for (const no of [0, 1, 2, 3].filter((one) => one % placesOf(kind) === 0)) {
        const group = built(inRack(kind, no));
        const { min, max } = boxOf(group);
        const at = { kind, no };
        expect({ ...at, y: group.position.y }).toEqual({ ...at, y: slotHigh(no) });
        expect({ ...at, in: [min.x > -0.433, max.x < 0.433, min.z > -0.5, max.z < 0.445, min.y >= slotHigh(no) + 0.007, max.y < slotHigh(no) + placesOf(kind) * SLOT.each] }).toEqual({ ...at, in: Array(6).fill(true) });
        // It fills them, too: a bigger one is not a small one with room over it.
        expect(max.y - min.y).toBeGreaterThan(placesOf(kind) * SLOT.each - 0.05);
      }
    }
  });

  it('is clicked as a part of its rack, but for one that has something to do at it', () => {
    for (const { kind, job } of ALL) {
      const ids = new Set(meshes(built(inRack(kind))).map(({ userData }) => userData.deviceId));
      expect([kind, [...ids]]).toEqual([kind, [job === 'oxygen' ? kind : 'rack']]);
    }
  });

  it('is drawn with few meshes', () => {
    for (const { kind } of ALL) expect(meshes(built(inRack(kind))).length, kind).toBeLessThanOrEqual(8);
  });
});

describe('a machine on the floor', () => {
  it('stands on its square, all of it, and goes to where its box ends', () => {
    for (const { kind, slots, size } of ALL) {
      const { min, max } = boxOf(built(onFloor(kind)));
      expect([kind, min.x >= -0.5, max.x <= 0.5, min.z >= -0.5, max.z <= 0.5, Math.abs(min.y) < 1e-6]).toEqual([kind, true, true, true, true, true]);
      if (size !== 'medium') expect(max.y, kind).toBeCloseTo(slots * SLOT.each + 0.077, 2);
      expect(FURNITURE_DEFS[kind].footprint, kind).toEqual({ w: 1, d: 1 });
    }
  });
});

describe('what it does', () => {
  it('is on its screen, with for how many', () => {
    written.length = 0;
    for (const { kind } of ALL) built(inRack(kind));
    for (const words of ['WATER → OXYGEN', 'CARBON OUT', 'FOR 2 PLAYERS', 'FOR 4 PLAYERS', 'FOR 8 PLAYERS']) expect(written).toContain(words);
    // A fuel cell says how much hydrogen there is, and that again only when it changes.
    setGridHere(grid(0));
    const cell = built(inRack('fuel-cell-small'));
    expect(written).toContain('HYDROGEN 42%');
    const { length } = written;
    animOf(cell).update(1);
    expect(written).toHaveLength(length);
  });

  it('is seen: the bubbles rise, and the fans turn', () => {
    for (const kind of ['electrolysis-small', 'electrolysis-full', 'scrubber-small', 'air-scrubber', 'scrubber-full'] as const) {
      const group = built(inRack(kind));
      const state = (): number[] => meshes(group).flatMap(({ position: { y }, rotation: { z } }) => [y, z]);
      const was = state();
      const box = boxOf(group);
      for (let i = 0; i < 200; i++) animOf(group).update(1 / 30);
      expect(state().filter((n, i) => n !== was[i]).length, kind).toBe(kind === 'scrubber-full' ? 4 : kind === 'air-scrubber' || kind === 'scrubber-small' ? 2 : 1);
      // Whatever moves stays in it.
      group.updateMatrixWorld(true);
      expect(box.expandByScalar(1e-6).containsBox(boxOf(group)), kind).toBe(true);
    }
  });

  it('has the station’s hydrogen shown on every electrolysis machine, from the bottom of its bar up', () => {
    for (const kind of ['electrolysis-small', 'electrolysis-machine', 'electrolysis-full'] as const) {
      const group = built(inRack(kind));
      const [level] = meshes(group).filter(({ userData }) => userData.hydrogenLevel === true);
      const [low, high] = [(): THREE.Box3 => new THREE.Box3().setFromObject(level, true), level.userData.tall as number];
      expect(low().max.y - low().min.y, kind).toBeLessThan(0.01);
      level.scale.y = high;
      group.updateMatrixWorld(true);
      expect([low().max.y - low().min.y, low().max.y < slotHigh(0) + placesOf(kind) * SLOT.each], kind).toEqual([expect.closeTo(high, 6), true]);
      expect(high, kind).toBeGreaterThan(placesOf(kind) * SLOT.each - 0.25);
    }
  });

  it('has the plates of a fuel cell glow while it makes power, and go dark again', () => {
    const group = built(inRack('fuel-cell-full'));
    /** The colours of what lights up of itself on it, but for what is painted on. */
    const lit = (gives: number, seconds: number): number[] => {
      setGridHere(grid(gives));
      for (let i = 0; i < seconds * 30; i++) animOf(group).update(1 / 30);
      return meshes(group).map(({ material }) => material as THREE.MeshBasicMaterial).filter((one) => one instanceof THREE.MeshBasicMaterial && !one.map && !one.vertexColors).map(({ color }) => color.getHex());
    };
    const [idle, works] = [PLATE_IDLE.getHex(), PLATE_WORKS.getHex()];
    expect(lit(0, 1)).toContain(idle);
    // (Not all at once.)
    for (const part of [lit(5000, 0.5)]) expect([part.includes(idle), part.includes(works)]).toEqual([false, false]);
    expect(lit(5000, 2)).toContain(works);
    expect(lit(0, 2)).toContain(idle);
  });

  it('is on one picture for all of a kind, which stays as one of them goes', () => {
    const screenOf = (group: THREE.Group): THREE.Texture => meshes(group).map(({ material }) => (material as THREE.MeshBasicMaterial).map!).find(Boolean)!;
    const [one, other] = [built(inRack('scrubber-full')), built(inRack('scrubber-full'))];
    expect(screenOf(one)).toBe(screenOf(other));
    const gone = vi.fn();
    screenOf(one).addEventListener('dispose', gone);
    disposeItemGroup(one);
    expect(gone).not.toHaveBeenCalled();
    expect(screenOf(built(inRack('scrubber-small')))).not.toBe(screenOf(other));
  });
});
