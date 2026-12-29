// rackBuild.ts tests: a rack has room for a crate in each of its bays, right where the crate is
// put (racks.ts), with the number of the bay on both sides; and a click in a free bay is on that.

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FurnitureItem, Rot } from './furniture';
import { noOre } from './ore';

vi.stubGlobal('window', { location: { search: '' } });
const c2d = { fillRect: () => {}, strokeRect: () => {}, fillText: () => {}, measureText: () => ({ width: 9 }) };
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
const { showCrate } = await import('./crateBuild');
const { CRATE_LIMIT } = await import('./crates');
const { FURNITURE_DEFS, buildItemGroup, itemAabb, rotXZ } = await import('./furniture');
const { showRack } = await import('./rackBuild');
const { BAYS, bayHigh, bayLeft, bayOf, bayPlace } = await import('./racks');

const rack = (rot: Rot = 0, x = 0, z = 0): FurnitureItem => ({ id: 'rack', kind: 'cargo-rack', pos: { x, z }, rot, movable: true });
const crateIn = (of: FurnitureItem, no: number): FurnitureItem => {
  const { rot, ...pos } = bayPlace({ ...of.pos, rot: of.rot }, no);
  return { id: `crate-${no}`, kind: 'cargo-crate', pos, rot, movable: true, bay: bayOf(of.id, no) };
};
/** …with this in it. */
const full = (kind: 'iron' | 'ice' | 'beam' | 'insulation') => ({
  id: 'crate-a', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] }, ore: { ...noOre(), [kind]: CRATE_LIMIT }, owes: noOre(), stands: true,
});
const built = (item: FurnitureItem, crate?: Parameters<typeof showCrate>[1]): THREE.Group => {
  const group = buildItemGroup(item);
  if (crate) showCrate(group, crate);
  group.updateMatrixWorld(true);
  return group;
};
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((part) => { if ((part as THREE.Mesh).isMesh) all.push(part as THREE.Mesh); });
  return all;
};
const isSeen = (mesh: THREE.Mesh): boolean => (mesh.material as THREE.Material).visible;

describe('a rack', () => {
  it('takes up its two squares of floor, and no more', () => {
    expect(itemAabb(rack())).toEqual({ x0: -1, x1: 1, z0: -0.5, z1: 0.5 });
    expect(itemAabb(rack(1, 3, 2))).toEqual({ x0: 2.5, x1: 3.5, z0: 1, z1: 3 });
    const box = new THREE.Box3();
    for (const mesh of meshes(built(rack()))) box.expandByObject(mesh);
    for (const [is, most] of [[-box.min.x, 1.001], [box.max.x, 1.001], [-box.min.z, 0.501], [box.max.z, 0.501]]) {
      expect(is).toBeLessThanOrEqual(most);
      expect(is).toBeGreaterThan(most - 0.06);
    }
    expect(box.min.y).toBeGreaterThan(-1e-6);
    expect(box.max.y).toBeLessThan(2.2);
  });

  it('has the numbers before the beams, and those before the posts: what lies in the same plane flickers', () => {
    const fronts = meshes(built(rack())).filter(isSeen).map((mesh) => new THREE.Box3().setFromObject(mesh, true).max.z).sort((one, other) => one - other);
    expect(fronts.length).toBeGreaterThan(3);
    fronts.slice(1).forEach((z, i) => expect(z - fronts[i]).toBeGreaterThan(0.0015));
  });

  it('is drawn with no more than five meshes, however many parts it has', () => {
    expect(meshes(built(rack())).filter(isSeen).length).toBeLessThanOrEqual(5);
  });

  it('has room for a full crate in each bay, however it stands: that touches no post, no beam and no other crate', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const of = rack(rot, 2, -1);
      const parts = meshes(built(of)).filter(isSeen);
      const crates = BAYS.map((no) => built(crateIn(of, no), full((['iron', 'ice', 'beam', 'insulation'] as const)[no])));
      const boxes = crates.map((crate) => new THREE.Box3().setFromObject(crate, true));
      for (const [no, box] of boxes.entries()) {
        expect(box.min.y, `${rot} ${no}`).toBeCloseTo(bayHigh(no), 1);
        expect(box.min.y).toBeGreaterThanOrEqual(bayHigh(no) - 1e-6);
        for (const [other, o] of boxes.entries()) if (other !== no) expect(box.intersectsBox(o), `${rot}: ${no} and ${other}`).toBe(false);
        // (Every triangle of the rack against the crate, a hair smaller.)
        const inner = box.clone().expandByScalar(-0.002);
        const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        for (const mesh of parts) {
          const [at, index] = [mesh.geometry.getAttribute('position'), mesh.geometry.getIndex()!];
          for (let i = 0; i < index.count; i += 3) {
            [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, index.getX(i + k)).applyMatrix4(mesh.matrixWorld));
            expect(inner.intersectsTriangle(new THREE.Triangle(a, b, c)), `${rot} ${no}`).toBe(false);
          }
        }
      }
    }
  });

  it('has the number of each bay under it on both sides, the right way round', () => {
    const numbers = meshes(built(rack())).find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial && isSeen(mesh))!;
    // The strokes of a number, as on a clock, and where they are to whoever reads it.
    const strokes = { a: [0, 0.033], b: [0.018, 0.0165], c: [0.018, -0.0165], d: [0, -0.033], e: [-0.018, -0.0165], f: [-0.018, 0.0165], g: [0, 0] } as const;
    const says = { bc: 1, abdeg: 2, abcdg: 3, bcfg: 4 } as Record<string, number>;
    for (const side of [-1, 1]) {
      const read = BAYS.map((no) => Object.entries(strokes).filter(([, [right, up]]) => {
        // (Who looks along +z has +x to the left.)
        const from = new THREE.Vector3(bayLeft(no) + side * right, bayHigh(no) - 0.05 + up, side * 3);
        return new THREE.Raycaster(from, new THREE.Vector3(0, 0, -side), 0, 3).intersectObject(numbers).length > 0;
      }).map(([stroke]) => stroke).join(''));
      expect(read.map((lit) => says[lit])).toEqual([1, 2, 3, 4]);
    }
  });

  it('🤖 has OUT on both sides, the right way round, once it is marked so', () => {
    const group = built(rack());
    const sign = meshes(group).find((mesh) => mesh.userData.out)!;
    // Where there is a stroke of a letter, and where there is none: the U is open at the top, and the T at its sides.
    const lit = [[-0.07, 0.033], [-0.07, -0.033], [-0.052, 0], [-0.018, 0], [0, -0.033], [0.018, 0], [0.07, 0.033], [0.07, 0]];
    const dark = [[-0.07, 0], [0, 0.033], [0, 0], [0.052, -0.0165], [0.088, -0.0165], [0.07 + 0.018, -0.033]];
    const seen = ([right, up]: number[], side: number): boolean => {
      const ray = new THREE.Raycaster(new THREE.Vector3(side * right, bayHigh(2) + 0.12 + up, side * 3), new THREE.Vector3(0, 0, -side), 0, 3);
      return ray.intersectObject(sign).length > 0;
    };
    for (const [out, of] of [[false, []], [true, [...BAYS]]] as const) {
      showRack(group, [...of], out);
      group.updateMatrixWorld(true);
      for (const side of [-1, 1]) {
        expect(lit.map((at) => seen(at, side))).toEqual(lit.map(() => out));
        expect(dark.map((at) => seen(at, side))).toEqual(dark.map(() => false));
      }
    }
  });

  it('is clicked in its free bays, and what stands in the others is clicked there', () => {
    const of = rack();
    const group = built(of);
    const device = FURNITURE_DEFS['cargo-rack'].device!;
    expect(device.front.z).toBeLessThan(-0.5);
    const clicked = (no: number, side = -1): unknown => {
      const { x, z } = rotXZ(bayLeft(no), 0, 0);
      const ray = new THREE.Raycaster(new THREE.Vector3(x + 0.13, bayHigh(no) + 0.45, z + side * 4), new THREE.Vector3(0, 0, -side));
      return ray.intersectObject(group, true).at(0)?.object.userData.bay;
    };
    for (const side of [-1, 1]) expect(BAYS.map((no) => clicked(no, side))).toEqual(BAYS);
    showRack(group, [0, 3]);
    expect(BAYS.map((no) => clicked(no))).toEqual([0, undefined, undefined, 3]);
    showRack(group, [...BAYS]);
    expect(BAYS.map((no) => clicked(no))).toEqual(BAYS);
    // (And a click is told from one on the floor as for any machine.)
    for (const mesh of meshes(group)) expect([mesh.userData.isDevice, mesh.userData.deviceId]).toEqual([true, 'rack']);
  });
});
