/**
 * 🫧 The electrolysis machine and the air scrubber (airMachinesBuild.ts).
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildAirScrubber, buildElectrolysisMachine } from './airMachinesBuild';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { machineScreenOf } from './machineScreen';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});

function build(what: (ctx: BuildCtx) => void): { group: THREE.Group; anim: PropAnimHandle } {
  const group = new THREE.Group();
  what({
    itemId: 'x',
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
  const anims: PropAnimHandle[] = [];
  group.traverse((o) => { if (o.userData.propAnim) anims.push(o.userData.propAnim as PropAnimHandle); });
  expect(anims).toHaveLength(1);
  return { group, anim: anims[0] };
}

const boxOf = (o: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(o, true);

describe.each([['electrolysis machine', buildElectrolysisMachine], ['air scrubber', buildAirScrubber]])('the %s', (_, what) => {
  it('stands on the floor within its tile, however long it runs, with a screen', () => {
    const { group, anim } = build(what);
    expect(machineScreenOf(group)).not.toBeNull();
    for (let i = 0; i < 40; i++) {
      anim.update(0.13);
      const { min, max } = boxOf(group);
      expect(min.x).toBeGreaterThanOrEqual(-0.5);
      expect(max.x).toBeLessThanOrEqual(0.5);
      expect(min.z).toBeGreaterThanOrEqual(-0.5);
      expect(max.z).toBeLessThanOrEqual(0.5);
      expect(min.y).toBeCloseTo(0);
      expect(max.y).toBeLessThan(2);
    }
  });
});

it('the bubbles rise within the water, half as many of oxygen as of hydrogen', () => {
  const { group, anim } = build(buildElectrolysisMachine);
  const before = group.children.map((o) => o.position.y);
  anim.update(0.1);
  const bubbles = group.children.filter((o, i) => o.position.y !== before[i]);
  const oxygen = bubbles.filter((o) => o.position.x < 0);
  expect(bubbles.length - oxygen.length).toBe(2 * oxygen.length);
  for (let i = 0; i < 100; i++) {
    anim.update(0.07);
    for (const { position: { y } } of bubbles) {
      expect(y).toBeGreaterThan(0.6);
      expect(y).toBeLessThan(1.32);
    }
  }
});

it('its hydrogen gauge is empty, and stands within its tube when full', () => {
  const { group } = build(buildElectrolysisMachine);
  const levels = group.children.filter((o) => o.userData.hydrogenLevel);
  expect(levels).toHaveLength(1);
  const [level] = levels;
  const foot = boxOf(level).min.y;
  expect(boxOf(level).max.y - foot).toBeLessThan(0.03);
  level.scale.y = level.userData.tall as number;
  level.updateMatrixWorld();
  const { min, max } = boxOf(level);
  expect(min.y).toBeCloseTo(foot);
  expect(max.y - min.y).toBeCloseTo(level.userData.tall as number);
  const tubes = group.children.filter((o) => o !== level && boxOf(o).containsBox(boxOf(level)));
  expect(tubes).toHaveLength(1);
});
