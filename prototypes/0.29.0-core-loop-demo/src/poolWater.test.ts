/**
 * 💧 A pool as full as it is (poolWater.ts).
 */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { BuildCtx } from './furniture';
import { dries, inWater, rises, showWater } from './poolWater';

const pool = new THREE.Group();
const place: BuildCtx['place'] = (geo, mat, x, y, z) => {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  pool.add(mesh);
  return mesh;
};
const thing = () => [new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0x000000 })] as const;

it('its water and what floats in it go up and down, what only a full one has comes last, and the deck stays', () => {
  const deck = place(...thing(), 1, 0, 0);
  const water = inWater(place, 0.6, 0.01)(...thing(), 0, -0.35, 0);
  const ball = inWater(place, 0.6)(...thing(), 0, -0.1, 0);
  const bubbles = inWater(place, 0.6, 1)(...thing(), 0, -0.3, 0);
  const floor = place(...thing(), 0, -0.9, 0);
  dries(floor, 0xffffff);
  const now = (full: number) => {
    showWater(pool, full);
    return [deck, water, ball, bubbles].map((part) => (part.layers.test(new THREE.Layers()) ? Number(part.position.y.toFixed(3)) : null));
  };
  const shade = () => (floor.material as THREE.MeshBasicMaterial).color.r;
  expect(now(0)).toEqual([0, null, -0.7, null]);
  expect(shade()).toBe(1);
  expect(now(0.25)).toEqual([0, -0.8, -0.55, null]);
  expect(shade()).toBeCloseTo(0.5);
  expect(now(1)).toEqual([0, -0.35, -0.1, -0.3]);
  expect(shade()).toBe(0);
  expect(now(0)).toEqual([0, null, -0.7, null]);
});

it("a tank's water rises from its foot", () => {
  const water = place(...thing(), 0, 0.3, 0);
  rises(water);
  showWater(pool, 0);
  expect(water.layers.mask).toBe(0);
  showWater(pool, 0.5);
  expect([water.layers.mask, water.scale.y, water.position.y]).toEqual([1, 0.5, 0.3]);
});
