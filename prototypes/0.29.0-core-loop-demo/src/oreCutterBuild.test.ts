// oreCutterBuild.ts tests: the console fits its tile, and has its screen.

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { BuildCtx } from './furniture';
import { machineScreenOf } from './machineScreen';
import { buildOreCutter } from './oreCutterBuild';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});

describe("the ore cutter's console", () => {
  it('stands within its tile, with a screen to pick points on from the front', () => {
    const group = new THREE.Group();
    buildOreCutter({
      itemId: 'c',
      m: (color: number) => new THREE.MeshStandardMaterial({ color }),
      flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
      place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = ry;
        group.add(mesh);
        return mesh;
      },
    } as unknown as BuildCtx);
    const box = new THREE.Box3().setFromObject(group, true);
    for (const side of [-box.min.x, box.max.x, -box.min.z, box.max.z]) expect(side).toBeLessThanOrEqual(0.5);
    const screen = machineScreenOf(group)!;
    group.updateMatrixWorld(true);
    const from = new THREE.Vector3(0, 1.5, -0.95);
    const at = (x: number, y: number) => screen.pick(new THREE.Raycaster(from, new THREE.Vector3(x, y, 0.09).sub(from).normalize()));
    const middle = at(0, 1.33)!;
    // The player's right is −x, and the canvas runs left to right for them.
    expect(at(-0.2, 1.33)!.x).toBeGreaterThan(middle.x + 100);
    expect(at(0, 1.45)!.y).toBeLessThan(middle.y - 50);
    expect(at(0, 0.8)).toBeNull();
  });
});
