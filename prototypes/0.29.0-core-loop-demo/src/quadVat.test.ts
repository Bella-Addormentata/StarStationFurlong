/**
 * 🧬 The quad vat as it is built (quadVatParts.ts, quadVatBuild.ts): it keeps to its floor, nothing of it
 * is in the way of who comes out, each of its tanks plays by itself, and the place where robots
 * build one is as good as the vat in the end.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { CloneVatHandle, PropAnimHandle } from './devices';
import { FURNITURE_DEFS, buildItemGroup, disposeItemGroup, type FurnitureKind } from './furniture';
import { registerFurnitureHandles, type FurnitureHandleSinks } from './furnitureHandles';
import type { ModuleBuild, VatBuild } from './moduleBuild';
import { QUAD_VAT_STEPS } from './moduleSize';
import { showQuadVatSite } from './quadVatBuild';
import { quadVatSteps } from './quadVatParts';
import { VAT_DOOR_SWEEP_R, VAT_DOOR_TOP_Y, VAT_EXIT_ALONG, VAT_GLASS_BASE_Y, VAT_Q_NECK, vatFloorY, vatGaugeAt } from './vatGauge';
import { QUAD_HALF, QUAD_TANKS_AT } from './vatSpots';

beforeAll(() => {
  const noop = (): any => new Proxy(function () {}, {
    get: (t: any, k) => (k === 'width' || k === 'height' ? 0 : typeof k === 'symbol' ? undefined : k in t ? t[k] : noop()),
    apply: () => noop(),
    set: () => true,
  });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => noop(), style: {} }) };
});

const built = (kind: FurnitureKind): THREE.Group => {
  const group = buildItemGroup({ id: 'q', kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
  group.updateMatrixWorld(true);
  return group;
};
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh); });
  return all;
};
const sinksOf = (group: THREE.Object3D): { cloneVats: Map<string, CloneVatHandle>; propAnims: Map<string, PropAnimHandle> } => {
  const sinks = { cloneVats: new Map(), propAnims: new Map(), holoSpinners: [] };
  for (const mesh of meshes(group)) registerFurnitureHandles(sinks as unknown as FurnitureHandleSinks, 'q', mesh);
  return sinks;
};

/** Points all over what stands still, no two neighbours on a face further apart than `step`. */
function surface(step: number): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const [shape] of quadVatSteps().flat(2)) {
    const { position } = shape.attributes;
    for (let i = 0; i < position.count; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, i + k));
      const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step));
      for (let u = 0; u <= n; u++) for (let v = 0; u + v <= n; v++) {
        points.push(a.clone().multiplyScalar(1 - (u + v) / n).addScaledVector(b, u / n).addScaledVector(c, v / n));
      }
    }
  }
  return points;
}

describe('what stands still', () => {
  const points = surface(0.06);
  const inTank = (p: THREE.Vector3): number => Math.min(...QUAD_TANKS_AT.map((x) => Math.abs(p.x - x)));

  it('keeps to its floor, and under the ceiling lights', () => {
    for (const p of points) {
      if (Math.abs(p.x) > QUAD_HALF + 0.001 || Math.abs(p.z) > 1.001 || p.y < -0.001 || p.y > 3.8) throw new Error(`out at ${p.toArray()}`);
    }
    expect(FURNITURE_DEFS['quad-vat'].footprint).toEqual({ w: 10, d: 2 });
  });

  it('leaves the way out of each tank free, as wide and high as the clone is on it', () => {
    const inWay = points.filter((p) => {
      if (p.z < VAT_Q_NECK || p.z > VAT_EXIT_ALONG) return false;
      const free = vatGaugeAt(p.z);
      return inTank(p) < free.halfWidth - 1e-6 && p.y > vatFloorY(p.z) + 0.02 && p.y < vatFloorY(p.z) + free.height - 1e-6;
    });
    expect(inWay.slice(0, 5).map((p) => p.toArray())).toEqual([]);
  });

  it('and the way round for its door', () => {
    const inWay = points.filter((p) => p.y > VAT_GLASS_BASE_Y + 0.05 && p.y < VAT_DOOR_TOP_Y && Math.hypot(inTank(p), p.z) < VAT_DOOR_SWEEP_R - 1e-6);
    expect(inWay.slice(0, 5).map((p) => p.toArray())).toEqual([]);
  });
});

describe('its tanks', () => {
  /** How high the bath of each stands, as its bubbles and its fox go by it: looked up by the largest thing that is scaled along y. */
  const levels = (group: THREE.Object3D): number[] => meshes(group)
    .filter((mesh) => mesh.geometry.type === 'CylinderGeometry' && Math.abs((mesh.geometry as THREE.CylinderGeometry).parameters.radiusTop - 0.76) < 1e-9)
    .sort((a, b) => a.getWorldPosition(new THREE.Vector3()).x - b.getWorldPosition(new THREE.Vector3()).x).map((mesh) => mesh.scale.y);

  it('are four, each with a handle of its own, and one plays while the others stay as they are', () => {
    const group = built('quad-vat');
    const { cloneVats, propAnims } = sinksOf(group);
    expect([...cloneVats.keys()].sort()).toEqual(['q#1', 'q#2', 'q#3', 'q#4']);
    expect(propAnims.size).toBe(1);
    expect(levels(group)).toEqual([1, 1, 1, 1]);
    let opened = 0;
    cloneVats.get('q#3')!.beginSpawnCycle(() => opened++);
    for (let i = 0; i < 300; i++) for (const vat of cloneVats.values()) vat.update(1 / 60);
    const now = levels(group);
    expect([opened, now[0], now[1], now[2] < 0.01, now[3]]).toEqual([1, 1, 1, true, 1]);
  });

  it('a fox floats in each, but for one that the player is in, or that is emptying; the next one grows then', () => {
    const group = built('quad-vat');
    const { cloneVats, propAnims } = sinksOf(group);
    const anim = [...propAnims.values()][0];
    const foxes = meshes(group).filter((mesh) => mesh.geometry.attributes.position.count > 1000 && mesh.geometry.index && mesh.parent !== group);
    expect(foxes).toHaveLength(4);
    const sizes = (): boolean[] => foxes.map((fox) => fox.scale.y > 0.05);
    const run = (s: number): void => { for (let i = 0; i < s * 20; i++) { for (const vat of cloneVats.values()) vat.update(0.05); anim.update(0.05); } };
    run(0.1);
    expect(sizes()).toEqual([true, true, true, true]);
    cloneVats.get('q#2')!.taken = true;
    run(0.1);
    expect(sizes()).toEqual([true, false, true, true]);
    cloneVats.get('q#2')!.beginSpawnCycle(() => {});
    run(4);
    cloneVats.get('q#2')!.closeAndRefill();
    cloneVats.get('q#2')!.taken = false;
    run(1);
    expect(sizes()).toEqual([true, false, true, true]);
    run(8);
    expect(sizes()).toEqual([true, true, true, true]);
    const [small, large] = [foxes[1].scale.y, foxes[0].scale.y];
    expect(small).toBeLessThan(large);
    run(15);
    expect(foxes[1].scale.y).toBeCloseTo(foxes[0].scale.y, 6);
  });
});

it('leaves nothing behind in the graphics card when it is taken away', () => {
  const group = built('quad-vat');
  const gone: string[] = [];
  for (const mesh of meshes(group)) if (mesh instanceof THREE.InstancedMesh) mesh.addEventListener('dispose', () => gone.push('bubbles'));
  disposeItemGroup(group);
  expect(gone).toEqual(['bubbles']);
});

it('where robots build one, more of it is there with each step, and all of it in the end', () => {
  const group = built('quad-vat-site');
  const [anim] = [...sinksOf(group).propAnims.values()];
  const shown = (done: number): number => {
    const record = { kind: 'vat', site: 'q', steps: QUAD_VAT_STEPS, quad: true } as unknown as VatBuild;
    const step = Math.floor(done);
    showQuadVatSite({ record, state: 'working', hours: 0, progress: { step, part: done - step } } as unknown as ModuleBuild<VatBuild>);
    anim.update(0.1);
    return meshes(group).filter((mesh) => Math.min(mesh.scale.x, mesh.scale.y) > 0.01).length;
  };
  const counts = [0, 0.5, 1, 2, 3, 3.99].map(shown);
  for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
  showQuadVatSite(null);
});
