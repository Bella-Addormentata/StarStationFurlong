// enginesBuild.ts tests: a thruster and a main engine lie flat on the hull behind them, keep to their tiles, and blow away from it.

import * as THREE from 'three';
import { expect, it } from 'vitest';
import { recipeFor } from './benchRecipes';
import { GADGETS } from './cargo';
import { buildMainEngine, buildThruster } from './enginesBuild';
import { FURNITURE_DEFS, type BuildCtx } from './furniture';

function built(build: (ctx: BuildCtx) => void): THREE.Mesh[] {
  const all: THREE.Mesh[] = [];
  build({
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.updateMatrixWorld(true);
      all.push(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
  return all;
}

it.each([['thruster', buildThruster], ['main-engine', buildMainEngine]] as const)('a %s keeps to its tiles, on the hull', (kind, build) => {
  const { footprint, mount } = FURNITURE_DEFS[kind];
  const all = built(build);
  // One mesh for all of it, and the light in its throat.
  expect([all.length, mount]).toEqual([2, 'exterior-wall']);
  const box = new THREE.Box3();
  for (const mesh of all) box.expandByObject(mesh);
  // (On the wall itself, its plate would show through in the room behind.)
  expect([box.min.z > -0.49, box.min.z < -0.46]).toEqual([true, true]);
  expect(box.max.z).toBeLessThanOrEqual(footprint!.d / 2 + 1e-6);
  expect(Math.max(-box.min.x, box.max.x)).toBeLessThanOrEqual(footprint!.w / 2);
  expect([box.min.y > 0, box.max.y < 2.4]).toEqual([true, true]);
  // What is farthest out is the rim that the fire comes out of, all around its middle.
  const at = all[0].geometry.getAttribute('position');
  const rim = Array.from({ length: at.count }, (_, i) => i).filter((i) => at.getZ(i) > box.max.z - 0.03).map((i) => [at.getX(i), at.getY(i)]);
  const [xs, ys] = [0, 1].map((k) => rim.map((spot) => spot[k]));
  expect(Math.max(...xs) + Math.min(...xs)).toBeCloseTo(0, 1);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(Math.max(...ys) - Math.min(...ys), 1);
  // And nothing is in its way: seen from outside, the light in the throat is the first thing on the axis.
  const y = (Math.max(...ys) + Math.min(...ys)) / 2;
  const [first] = new THREE.Raycaster(new THREE.Vector3(0.01, y, 2), new THREE.Vector3(0, 0, -1)).intersectObjects(all);
  expect(first.object).toBe(all[1]);
});

it('take parts that a LATHE and a MILL make, and motors and boards', () => {
  expect(GADGETS.map(({ kind }) => [kind, ...['thruster', 'main-engine', 'fuel-tank'].map((made) => recipeFor(made)!.also![kind] ?? 0)])).toEqual([
    ['motor', 0, 2, 0], ['board', 1, 2, 0], ['block', 0, 0, 0], ['nozzle', 1, 0, 0], ['bell', 0, 1, 0], ['cylinder', 0, 1, 2], ['valve', 2, 4, 1], ['ring', 0, 0, 0], ['panel', 0, 0, 0], ['squaretube', 0, 0, 0], ['roundtube', 0, 0, 0], ['hose', 0, 0, 0],
  ]);
});
