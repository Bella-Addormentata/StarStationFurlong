/**
 * 🧶 Rolls of fabric to be seen (rollBuild.ts): as many as there are lie on one another, close together and through nothing, with
 * their own picture each, that is made only once there is one.
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { PILE_LIMIT } from './crates';
import { KNITS } from './knitTestKit';
import { MOST_PILED, ROLL, buildRolls, lyingRoll } from './rollBuild';
import type { RollKind } from './rollKinds';
import { rollOf } from './rolls';

const made: Array<{ width: number; height: number }> = [];
/** What was painted onto which part of a picture. */
const drawn: Array<[x: number, y: number]> = [];
beforeEach(() => {
  [made.length, drawn.length] = [0, 0];
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number) {} });
  vi.stubGlobal('document', { createElement: () => {
    const canvas = { width: 0, height: 0, getContext: () => c2d };
    const c2d = new Proxy({ canvas } as Record<PropertyKey, unknown>, {
      get: (has, key) => (key in has ? has[key] : key === 'drawImage' ? (_: unknown, x: number, y: number) => { drawn.push([x, y]); }
        : key === 'createImageData' || key === 'getImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h) }) : () => undefined),
      set: (has, key, value) => { has[key] = value; return true; },
    });
    made.push(canvas);
    return canvas;
  } });
});
const m = (color: number, roughness: number, metalness: number) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const [plain, , isle] = KNITS.map(rollOf);
const unknown: RollKind = 'rollaaaaaaaaaaaa';
/** What is to be seen of it now: the middle of each roll, and all that they take up. */
function seen({ geometry, position }: THREE.Mesh, most: number): { rolls: THREE.Box3[]; all: THREE.Box3 } {
  const [index, at] = [geometry.index!, geometry.getAttribute('position')];
  const each = index.count / most;
  const rolls = Array.from({ length: geometry.drawRange.count / each }, (_, i) => {
    const box = new THREE.Box3();
    for (let n = i * each; n < (i + 1) * each; n++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(at, index.getX(n)).add(position));
    return box;
  });
  return { rolls, all: rolls.reduce((box, one) => box.union(one), new THREE.Box3()) };
}

it('has room for as many as a pile may have, and makes nothing before there is one', () => {
  expect(MOST_PILED).toBe(PILE_LIMIT);
  const { mesh, show } = buildRolls(m);
  show([]);
  expect([made.length, mesh.scale.x < 0.001, mesh.material.map]).toEqual([0, true, null]);
  show([isle]);
  expect([made.length > 0, mesh.scale.x, mesh.material.map !== null]).toEqual([true, 1, true]);
  show([]);
  expect(mesh.scale.x).toBeLessThan(0.001);
});

it('they lie on the floor and on one another, side by side, within a tile', () => {
  const { mesh, show } = buildRolls(m);
  for (let many = 1; many <= MOST_PILED; many++) {
    show(Array.from({ length: many }, (_, i) => (i % 2 ? plain : isle)));
    const { rolls, all } = seen(mesh, MOST_PILED);
    expect([rolls.length, all.min.y > -0.001, Math.max(all.max.x, -all.min.x, all.max.z, -all.min.z) < 0.45]).toEqual([many, true, true]);
    const middles = rolls.map((roll) => roll.getCenter(new THREE.Vector3()));
    // None in another one, and each of them on the floor or on two others.
    for (const [i, one] of middles.entries()) {
      const next = middles.filter((_, k) => k !== i).map((other) => one.distanceTo(other));
      expect(Math.min(Infinity, ...next)).toBeGreaterThan(ROLL.thick - 1e-6);
      if (one.y > ROLL.thick * 0.6) expect(middles.filter((other) => other.y < one.y - 0.05 && one.distanceTo(other) < ROLL.thick * 1.1)).toHaveLength(2);
    }
    // (As far to one side as to the other, for as long as there is one row of them.)
    if (many <= 4) expect(all.min.z + all.max.z).toBeCloseTo(0, 2);
  }
  show(Array.from({ length: 14 }, () => isle));
  expect(seen(mesh, MOST_PILED).rolls).toHaveLength(MOST_PILED);
});

it('each has its own part of the picture, that is painted anew only when something else lies there', () => {
  const { show } = buildRolls(m);
  show([isle, plain, isle]);
  // (The parts of the last three: the fabric of each kind is drawn first, onto its own.)
  expect(new Set(drawn.slice(-3).map(String)).size).toBe(3);
  const before = drawn.length;
  show([isle, plain, isle]);
  expect(drawn).toHaveLength(before);
  show([isle, plain]);
  expect(drawn).toHaveLength(before + 2);
  // Also for one that nobody here knows.
  expect(() => show([unknown])).not.toThrow();
});

it('one alone is around where it is held', () => {
  const { mesh, show } = buildRolls(m, 1);
  show([isle]);
  const { all } = seen(mesh, 1);
  const [size, middle] = [all.getSize(new THREE.Vector3()), all.getCenter(new THREE.Vector3())];
  expect(middle.length()).toBeLessThan(0.001);
  expect([Math.abs(size.x - ROLL.long) < 0.001, Math.abs(size.y - ROLL.thick) < 0.01]).toEqual([true, true]);
});

it('a small one lies in a crate, with bands around it and cardboard in it', () => {
  const boxes = Object.fromEntries(Object.entries(lyingRoll(0.3, 0.1)).map(([part, geometry]) => [part, new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute)]));
  expect([boxes.cloth.min.y, boxes.cloth.max.y, boxes.cloth.max.x - boxes.cloth.min.x].map((n) => n.toFixed(3).replace('-0.000', '0.000'))).toEqual(['0.000', '0.100', '0.300']);
  expect([boxes.bands.max.y > boxes.cloth.max.y, boxes.bands.max.x < boxes.cloth.max.x, boxes.core.max.x > boxes.cloth.max.x, boxes.core.max.y < boxes.cloth.max.y]).toEqual([true, true, true, true]);
});
