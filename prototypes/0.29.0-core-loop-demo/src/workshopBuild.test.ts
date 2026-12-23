// workshopBuild.ts tests: the machine has a screen to work it by, and what it
// makes comes out onto the deck and is gone again.

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { machineScreenOf } from './machineScreen';
import { RECIPES } from './workshop';
import { buildWorkshop, workshopHandleOf } from './workshopBuild';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});

function build(): { group: THREE.Group; anim: PropAnimHandle } {
  const group = new THREE.Group();
  buildWorkshop({
    itemId: 'w',
    m: (color: number, roughness = 0.5, metalness = 0, emissive = 0, emissiveIntensity = 1) => new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      group.add(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
  let anim: PropAnimHandle | null = null;
  group.traverse((o) => { anim ??= (o.userData.propAnim as PropAnimHandle | undefined) ?? null; });
  return { group, anim: anim! };
}

/** The parts that have moved from where they were built. */
const moved = (group: THREE.Group, from: THREE.Vector3[]): THREE.Mesh[] => group.children.filter((o, i) => !o.position.equals(from[i])) as THREE.Mesh[];

describe("the workshop's machine", () => {
  it('stands within its two tiles, with a screen', () => {
    const { group } = build();
    const box = new THREE.Box3().setFromObject(group, true);
    expect(box.min.x).toBeGreaterThanOrEqual(-1);
    expect(box.max.x).toBeLessThanOrEqual(1);
    expect(box.min.z).toBeGreaterThanOrEqual(-0.5);
    expect(box.max.z).toBeLessThanOrEqual(0.5);
    expect(machineScreenOf(group)).not.toBeNull();
  });

  it('brings whatever is made out onto the deck, hot, and has it cool and gone at the end', () => {
    const { group, anim } = build();
    const rest = group.children.map((o) => o.position.clone());
    const handle = workshopHandleOf(group)!;
    const shapes = RECIPES.map(({ makes: kind }) => {
      handle.work(kind);
      anim.update(0.7);
      const [out, ...others] = moved(group, rest);
      expect(others).toEqual([]);
      expect(out.position.z).toBeLessThan(0); // in front of the screen
      expect((out.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1);
      anim.update(0.9);
      expect((out.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
      expect(out.scale.z).toBe(1);
      anim.update(1);
      expect(moved(group, rest)).toEqual([]);
      // Nothing shows of it in the slot, nor behind the machine.
      const { min, max } = new THREE.Box3().setFromObject(out, true);
      expect(min.z).toBeGreaterThan(0.085);
      expect(max.z).toBeLessThan(0.28);
      return out;
    });
    expect(new Set(shapes).size).toBe(RECIPES.length);
  });

  it('puts one away when the next comes out before it is done', () => {
    const { group, anim } = build();
    const rest = group.children.map((o) => o.position.clone());
    const handle = workshopHandleOf(group)!;
    handle.work('beam');
    anim.update(0.7);
    handle.work('insulation');
    anim.update(0.7);
    expect(moved(group, rest)).toHaveLength(1);
  });
});
