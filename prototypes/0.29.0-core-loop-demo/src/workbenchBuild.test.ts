// workbenchBuild.ts tests: the bench keeps to its two tiles, and what is made at it grows on it, and is gone from it.

import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { benchSteps, recipeFor } from './benchRecipes';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { noMaterials, progressAt, reachOf, type MakeBuild, type ModuleBuild } from './moduleBuild';
import { buildWorkbench, showBenches } from './workbenchBuild';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
afterEach(() => showBenches([]));

function bench(): { group: THREE.Group; update: (dt: number) => void } {
  const group = new THREE.Group();
  let anim: PropAnimHandle | undefined;
  buildWorkbench({
    itemId: 'bench',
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
  group.traverse((part) => { anim ??= part.userData.propAnim as PropAnimHandle | undefined; });
  return { group, update: (dt) => anim!.update(dt) };
}
function making(hours: number, state: ModuleBuild['state'], at = 'bench', box = 'crate-1'): ModuleBuild<MakeBuild> {
  const recipe = recipeFor('workbench')!;
  const steps = benchSteps(recipe);
  const record: MakeBuild = { kind: 'make', roomId: 'home', name: recipe.name, dims: { cols: 1, rows: 1 }, steps, startedAt: 1, bench: at, box, makes: 'workbench', parts: recipe.needs, by: { key: 'a', name: 'Ann' } };
  return { record, state, crew: [], progress: progressAt(steps, hours), have: noMaterials(), reach: reachOf(steps, noMaterials()), hours, since: { at: 1, hours } };
}
/** How many of its parts are there to be seen. */
function seen(group: THREE.Group): number {
  let n = 0;
  group.updateMatrixWorld(true);
  group.traverse((part) => {
    if (part instanceof THREE.Mesh && part.getWorldScale(new THREE.Vector3()).x > 0.01) n++;
  });
  return n;
}

describe('the workbench', () => {
  it('stands within its two tiles, under a head’s height', () => {
    const { group } = bench();
    const box = new THREE.Box3().setFromObject(group, true);
    const { w, d } = FURNITURE_DEFS.workbench.footprint!;
    expect([w, d]).toEqual([2, 1]);
    for (const side of [-box.min.x, box.max.x]) expect(side).toBeLessThanOrEqual(w / 2);
    for (const side of [-box.min.z, box.max.z]) expect(side).toBeLessThanOrEqual(d / 2);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.001);
    expect(box.max.y).toBeLessThan(2.1);
  });

  it('has on it what is being made there, more of it from step to step, and nothing of what is made elsewhere', () => {
    const { group, update } = bench();
    update(0.1);
    const none = seen(group);
    const look = (...jobs: Array<ModuleBuild<MakeBuild>>): number => {
      showBenches(jobs);
      for (let i = 0; i < 5; i++) update(0.1);
      return seen(group);
    };
    const [cut, half, boxed] = [look(making(0.6, 'robots')), look(making(2, 'robots')), look(making(3.9, 'robots'))];
    for (const now of [cut, half, boxed]) expect(now).toBeGreaterThan(none);
    expect(look(making(2, 'working', 'other'))).toBe(none);
    expect(look()).toBe(none);
    // Of two, it is the one that somebody works on.
    expect(look(making(0, 'robots'), making(2, 'working', 'bench', 'crate-2'))).toBeGreaterThanOrEqual(half);
  });
});
