/**
 * 🌱 The rack stands in its place, and its plants grow (plantRackBuild.ts).
 */
import * as THREE from 'three';
import { beforeEach, expect, it } from 'vitest';
import type { BuildCtx } from './furniture';
import { buildPlantRack, showPlants } from './plantRackBuild';
import { SHELVES, pickedAt } from './plants';
import { showWater } from './poolWater';

const HOUR = 3_600_000;
const T = 1e12;
const sown = { tomatoes: T, basil: T, lettuce: T };
let rack: THREE.Group;
beforeEach(() => {
  rack = new THREE.Group();
  buildPlantRack({
    itemId: 'r',
    m: (color: number) => new THREE.MeshStandardMaterial({ color }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      rack.add(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
});

const plants = (cotton = false): THREE.Mesh[] => rack.children.filter((part) => part.userData.grows && (part.userData.grows.crop === 'cotton') === cotton) as THREE.Mesh[];
/** How tall the food is by now, all kinds together from the top shelf down. */
const heights = (): number[] => plants().map((mesh) => new THREE.Box3().setFromObject(mesh, true)).map(({ min, max }) => max.y - min.y);

it('stands on its two tiles, grown full too, and nothing grows through the lights above', () => {
  showPlants(rack, sown, T + 100 * HOUR);
  const box = new THREE.Box3().setFromObject(rack, true);
  expect(box.min.y).toBeCloseTo(0);
  expect(box.max.y).toBeLessThan(2.2);
  for (const x of [-box.min.x, box.max.x]) expect(x).toBeLessThanOrEqual(1);
  for (const z of [-box.min.z, box.max.z]) expect(z).toBeLessThanOrEqual(0.5);
  for (const height of heights()) expect(height).toBeLessThan(0.42);
});

it('shows nothing until it is sown, then seedlings that grow, tomatoes last', () => {
  showPlants(rack, {}, T);
  for (const height of heights()) expect(height).toBeCloseTo(0);
  showPlants(rack, sown, T);
  const [plant, fruit, basil, green, red] = heights();
  expect(fruit).toBeCloseTo(0);
  for (const seedling of [plant, basil, green, red]) expect(seedling).toBeGreaterThan(0.01);
  showPlants(rack, sown, T + 4 * HOUR);
  const after4 = heights();
  for (const i of [0, 2, 3, 4]) expect(after4[i]).toBeGreaterThan([plant, fruit, basil, green, red][i] * 1.5);
  expect(after4[1]).toBeCloseTo(0);
  showPlants(rack, sown, T + 100 * HOUR);
  const grown = heights();
  expect(grown[3]).toBeCloseTo(after4[3]);
  expect(grown[0]).toBeGreaterThan(after4[0]);
  expect(grown[1]).toBeGreaterThan(0.1);
});

it('shows each shelf by itself: the tomatoes are gone from their plants once picked', () => {
  showPlants(rack, sown, T + 24 * HOUR);
  const [plant, fruit, basil, green, red] = heights();
  showPlants(rack, { ...sown, tomatoes: pickedAt(SHELVES[0], T + 24 * HOUR) }, T + 24 * HOUR);
  const picked = heights();
  expect(picked[1]).toBeCloseTo(0);
  expect(picked[0]).toBeGreaterThan(plant * 0.7);
  expect(picked.slice(2)).toEqual([basil, green, red]);
  expect(fruit).toBeGreaterThan(0.1);
});

it('has what was picked, and what is put ahead, go to its new size little by little, but not in a rack just built', () => {
  const later = T + 4 * HOUR;
  expect(showPlants(rack, sown, later, 0.016)).toBe(false);
  const [, , , ripe] = heights();
  const picked = { ...sown, lettuce: later };
  expect(showPlants(rack, picked, later, 0.3)).toBe(true);
  const half = heights()[3];
  for (let i = 0; i < 100 && showPlants(rack, picked, later, 0.016); i++);
  const small = heights()[3];
  expect(showPlants(rack, picked, later, 0.016)).toBe(false);
  expect([half < ripe * 0.9, half > small * 1.5, small < ripe * 0.3]).toEqual([true, true, true]);
  expect(showPlants(rack, sown, later, 0.3)).toBe(true);
  expect(showPlants(rack, sown, later, 0.9)).toBe(false);
  expect(heights()[3]).toBeCloseTo(ripe, 9);
});

it('moves no leaf while nothing is to be seen of it', () => {
  showPlants(rack, sown, T + HOUR);
  const versions = (): number[] => plants().map((mesh) => (mesh.geometry.attributes.position as THREE.BufferAttribute).version);
  const before = versions();
  showPlants(rack, sown, T + HOUR + 500);
  expect(versions()).toEqual(before);
  showPlants(rack, sown, T + 2 * HOUR);
  expect(versions()).not.toEqual(before);
});

it('has its tank fill up', () => {
  const water = rack.children.find((part) => part.userData.rises)!;
  showWater(rack, 0);
  expect(water.layers.mask).toBe(0);
  showWater(rack, 1);
  expect([water.layers.mask, water.scale.y]).toEqual([1, 1]);
});

it('🧶 grows cotton on all three shelves instead, white once it is nearly ripe', () => {
  /** How high over the troughs of their shelf the tips of all that is there are. */
  const over = ([mesh]: THREE.Mesh[]): number[] => {
    const at = mesh.geometry.attributes.position;
    const all = Array.from({ length: at.count }, (_, i) => at.getY(i));
    return [1.5, 1, 0.5].map((y) => Math.max(...all.filter((one) => one > y - 0.05 && one < y + 0.45)) - y);
  };
  const [leaves, bolls] = plants(true).map((mesh) => [mesh]);
  showPlants(rack, { cotton: T }, T + 10 * HOUR);
  for (const height of heights()) expect(height).toBeCloseTo(0);
  for (const height of over(bolls)) expect(height).toBeCloseTo(0);
  for (const height of over(leaves)) expect(height).toBeGreaterThan(0.15);
  showPlants(rack, { cotton: T }, T + 24 * HOUR);
  for (const height of [...over(leaves), ...over(bolls)]) expect(height).toBeGreaterThan(0.28);
  for (const height of over(bolls)) expect(height).toBeLessThan(0.39);
  showPlants(rack, {}, T + 25 * HOUR);
  for (const height of [...over(leaves), ...over(bolls)]) expect(height).toBeCloseTo(0);
});
