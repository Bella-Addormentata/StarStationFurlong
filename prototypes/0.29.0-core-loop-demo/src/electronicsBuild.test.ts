// electronicsBuild.ts and gadgetShapes.ts tests: the ELECTRONICS BENCH keeps to its two tiles, and has on it what is being made there: boards
// that fill up part by part, or motors that are wound and then housed.

import * as THREE from 'three';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { benchSteps, recipeFor } from './benchRecipes';
import type { PropAnimHandle } from './devices';
import { buildElectronicsBench } from './electronicsBuild';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { GADGET_SHAPES, PARTS_ON_BOARD, boardShape } from './gadgetShapes';
import { noMaterials, progressAt, reachOf, type MakeBuild, type ModuleBuild } from './moduleBuild';
import { showBenches } from './workbenchBuild';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
afterEach(() => showBenches([]));

function bench(): { group: THREE.Group; look: (...jobs: Array<ModuleBuild<MakeBuild>>) => THREE.Mesh[] } {
  const group = new THREE.Group();
  let anim: PropAnimHandle | undefined;
  buildElectronicsBench({
    itemId: 'fine',
    m: (color: number, roughness = 0.7, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  // (World looks for it on meshes only: furnitureHandles.ts.)
  group.traverse((part) => { if (part instanceof THREE.Mesh) anim ??= part.userData.propAnim as PropAnimHandle | undefined; });
  return {
    group,
    /** All that is to be seen of it, with these jobs on. */
    look(...jobs) {
      showBenches(jobs);
      for (let i = 0; i < 6; i++) anim!.update(0.1);
      group.updateMatrixWorld(true);
      const all: THREE.Mesh[] = [];
      group.traverse((part) => { if (part instanceof THREE.Mesh && part.getWorldScale(new THREE.Vector3()).x > 0.01) all.push(part); });
      return all;
    },
  };
}
function making(makes: string, share: number, state: ModuleBuild['state'] = 'robots', at = 'fine'): ModuleBuild<MakeBuild> {
  const recipe = recipeFor(makes)!;
  const steps = benchSteps(recipe);
  const hours = recipe.hours * share;
  const record: MakeBuild = { kind: 'make', roomId: 'home', name: recipe.name, dims: { cols: 1, rows: 1 }, steps, startedAt: 1, bench: at, box: 'crate-1', makes, parts: recipe.needs, gives: 2, by: { key: 'a', name: 'Ann' } };
  return { record, state, crew: [], progress: progressAt(steps, hours), have: noMaterials(), reach: reachOf(steps, noMaterials()), hours, since: { at: 1, hours } };
}
const corners = (mesh: THREE.Mesh): number => mesh.geometry.getAttribute('position').count;
const size = (geometry: THREE.BufferGeometry): THREE.Vector3 => new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute).getSize(new THREE.Vector3());

it('stands within its two tiles, under a head’s height, whatever is on it', () => {
  const { group, look } = bench();
  const { w, d } = FURNITURE_DEFS['electronics-bench'].footprint!;
  for (const job of [[], [making('motor', 0.5, 'working')], [making('board', 0.9, 'working')]]) {
    look(...job);
    const { min, max } = new THREE.Box3().setFromObject(group, true);
    expect([Math.max(-min.x, max.x) <= w / 2, Math.max(-min.z, max.z) <= d / 2, min.y >= -0.001, max.y < 2.1]).toEqual([true, true, true, true]);
  }
});

it('has on it what is being made there, more of it as the work goes on, and nothing of what is made elsewhere', () => {
  const { look } = bench();
  const none = look().length;
  expect(look(making('board', 0.5, 'robots', 'bench')).length).toBe(none);
  const boards = [0.2, 0.5, 0.95].map((share) => look(making('board', share)));
  // Two boards, with more parts on them each time.
  expect(boards.map((all) => all.length - none)).toEqual([2, 2, 2]);
  const parts = boards.map((all) => Math.max(...all.slice(-20).filter(({ geometry }) => geometry.getAttribute('color')).map(corners)));
  expect([parts[0] < parts[1], parts[1] < parts[2], parts[2]]).toEqual([true, true, corners(new THREE.Mesh(boardShape(0.3, 0.11)))]);
  // Two cores that are wound, and two motors in the end.
  expect([0.3, 0.95].map((share) => look(making('motor', share)).length - none)).toEqual([4, 2]);
  expect(look().length).toBe(none);
  // It smokes a little where somebody solders.
  expect(Math.max(...[0, 1, 2, 3].map(() => look(making('board', 0.5, 'working')).length))).toBeGreaterThan(none + 2);
});

it('makes both of them as long as they are asked to be, and boards that are bare at first', () => {
  for (const kind of ['motor', 'board'] as const) {
    const { x, y } = size(GADGET_SHAPES[kind](0.2, 0.1));
    expect([kind, x > 0.17 && x < 0.24, y > 0.05 && y < 0.13]).toEqual([kind, true, true]);
  }
  expect(boardShape(1, 0.5, 0).getAttribute('position').count).toBeLessThan(boardShape(1, 0.5, PARTS_ON_BOARD).getAttribute('position').count);
});
