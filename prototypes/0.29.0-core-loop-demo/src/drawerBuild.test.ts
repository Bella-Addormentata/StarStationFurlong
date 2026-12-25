// drawerBuild.ts tests: two drawers under a bunk bed that come out on either side of it, with
// what is in them, and say whose they are on both of their fronts.

import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRATE_LIMIT } from './crates';
import type { Crate } from './crates';
import { DRAWER, buildDrawers, drawersUnder, showDrawers } from './drawerBuild';
import type { Drawer } from './drawerBuild';
import { pickPiece } from './firstPersonPick';
import { buildItemGroup, disposeItemGroup } from './furniture';
import type { BuildCtx } from './furniture';
import { oreInfo, oreOf } from './ore';

/** What is written on the fronts. */
let written: string[] = [];
beforeAll(() => {
  const c2d = { font: '', fillRect: () => {}, strokeRect: () => {}, measureText: () => ({ width: 10 }), fillText: (text: string) => { written.push(text); } };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
beforeEach(() => { written = []; });

function build(): { bed: THREE.Group; drawers: readonly Drawer[]; groups: THREE.Group[] } {
  const bed = new THREE.Group();
  buildDrawers({
    itemId: 'bunk',
    m: (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    attach: (part: THREE.Object3D) => { bed.add(part); },
  } as unknown as BuildCtx);
  bed.updateMatrixWorld(true);
  return { bed, drawers: drawersUnder(bed)!, groups: bed.children as THREE.Group[] };
}
const drawer = (ore: Parameters<typeof oreOf>[0] = {}, name = 'Ann'): Pick<Crate, 'label' | 'ore'> => ({ label: { by: { key: `${name}-key`, name }, at: 1, opens: [], berth: 'bunk:0' }, ore: oreOf(ore) });
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const lumps = (group: THREE.Group): THREE.InstancedMesh => group.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh)!;
const plate = (group: THREE.Group): Part => (group.children as Part[]).find(({ material }) => material.map)!;
const ghost = (group: THREE.Group): Part => (group.children as Part[]).find(({ material }) => !material.colorWrite)!;
const box = (part: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(part);
/** All of one that is to be seen: what is not of the part to click. */
const seen = (group: THREE.Group): THREE.Box3 => group.children.filter((part) => part !== ghost(group) && part !== lumps(group)).map(box).reduce((sum, one) => sum.union(one));
/** So much time goes by for both, as World has it. */
const pass = (bed: THREE.Group, s: number): void => {
  bed.traverse(({ userData }) => {
    for (let left = s; left > 1e-9 && userData.propAnim; left -= 1 / 60) userData.propAnim.update(Math.min(left, 1 / 60));
  });
  bed.updateMatrixWorld(true);
};

describe('🗄️ the drawers under a bunk bed', () => {
  it('are two, side by side below its slab, no wider than the bed', () => {
    const { bed, drawers, groups } = build();
    expect([drawers.length, groups.length]).toEqual([2, 2]);
    const [foot, head] = groups.map(seen);
    expect([foot.max.x < head.min.x, foot.min.x > -0.9, head.max.x < 0.9]).toEqual([true, true, true]);
    for (const one of [foot, head]) {
      expect(one.min.y).toBeGreaterThan(0);
      expect(one.max.y).toBeCloseTo(DRAWER.top, 6);
      expect([one.min.z, one.max.z].map((z) => Math.abs(z) < 0.5)).toEqual([true, true]);
      expect(one.min.z).toBeCloseTo(-one.max.z, 6);
    }
    expect(drawersUnder(bed)).toBe(drawers);
    expect([drawersUnder(new THREE.Group()), drawersUnder(undefined)]).toEqual([null, null]);
  });

  it('are each told from the other and from the bed by whatever part of them is clicked', () => {
    const { groups } = build();
    for (const [no, group] of groups.entries()) {
      const parts: unknown[] = [];
      group.traverse(({ userData }) => parts.push([userData.ofBunk, userData.drawer]));
      expect([parts.length > 5, new Set(parts.map((part) => JSON.stringify(part)))]).toEqual([true, new Set([JSON.stringify([true, `bunk:${no}`])])]);
      // Who wants to click one need not aim that well.
      const [part, all] = [box(ghost(group)), seen(group)];
      expect([part.max.z - all.max.z > 0.05, all.min.z - part.min.z > 0.05, part.max.y > all.max.y, part.min.y <= 0]).toEqual([true, true, true, true]);
      expect([ghost(group).material.colorWrite, ghost(group).material.depthWrite, ghost(group).visible]).toEqual([false, false, true]);
    }
  });

  it('say whose they are on both sides, or that they are free, written anew only for another name', () => {
    const { bed, groups } = build();
    const drawn = (): number[] => groups.map((group) => plate(group).material.map!.version);
    const before = drawn();
    showDrawers(bed, [drawer({ iron: 3 }), undefined]);
    expect([written.splice(0), drawn().map((n, i) => n > before[i])]).toEqual([['ANN', 'FREE'], [true, true]]);
    showDrawers(bed, [drawer({ iron: 4 }), undefined]);
    expect(written).toEqual([]);
    showDrawers(bed, [drawer({}, 'Bo'), drawer()]);
    expect(written).toEqual(['BO', 'ANN']);
    for (const group of groups) {
      const at = plate(group).geometry.getAttribute('normal');
      expect(new Set(Array.from({ length: at.count }, (_, i) => Math.round(at.getZ(i))))).toEqual(new Set([-1, 1]));
    }
  });

  it('are nothing to showDrawers on a bed without any', () => {
    expect(() => showDrawers(new THREE.Group(), [drawer(), undefined])).not.toThrow();
  });
});

describe('🛏️ the bunk bed over them', () => {
  const bunk = (): THREE.Group => {
    const bed = buildItemGroup({ id: 'bunk', kind: 'bunk-bed', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    bed.updateMatrixWorld(true);
    return bed;
  };

  it('has nothing in the way of a drawer that comes out, and only a crack over it', () => {
    const bed = bunk();
    const groups = bed.children.filter((part): part is THREE.Group => part instanceof THREE.Group);
    const others = bed.children.filter((part) => !groups.includes(part as THREE.Group)).map(box);
    expect([groups.length, others.length > 20]).toEqual([2, true]);
    for (const group of groups) {
      const way = seen(group);
      way.min.z -= 1;
      way.max.z += 1;
      expect(others.filter((part) => part.intersectsBox(way))).toEqual([]);
      const over = Math.min(...others.filter((part) => part.min.x < way.min.x && part.max.x > way.max.x).map(({ min }) => min.y));
      expect(over - way.max.y).toBeLessThan(0.02);
    }
  });

  it('is somewhere to lie wherever else it is clicked, its drawers’ fronts from one post to the other', () => {
    const bed = bunk();
    const all: THREE.Object3D[] = [];
    bed.traverse((part) => { if (part instanceof THREE.Mesh) all.push(part); });
    expect(all.every(({ userData }) => userData.ofBunk === true)).toBe(true);
    for (const side of [1, -1]) {
      const on = (x: number, y: number): unknown => pickPiece(new THREE.Raycaster(new THREE.Vector3(x, y, side * 3), new THREE.Vector3(0, 0, -side)), new Map([['bunk', bed]]))?.object.userData.drawer;
      for (let x = -0.86; x <= 0.87; x += 0.04) expect([x, on(x, 0.02), on(x, 0.08), on(x, 0.14), on(x, 0.25)]).toEqual([x, ...Array(3).fill(x < 0 ? 'bunk:0' : 'bunk:1'), undefined]);
    }
  });
});

describe('🗄️ a drawer that is opened', () => {
  it('comes out on the side it is told to, as far as half a metre, and goes back in', () => {
    const { bed, drawers, groups: [group, other] } = build();
    for (const side of [1, -1] as const) {
      drawers[0].slide(side);
      pass(bed, 0.2);
      expect([group.position.z * side > 0.02, group.position.z * side < 0.48]).toEqual([true, true]);
      pass(bed, 0.5);
      expect(group.position.z).toBeCloseTo(0.5 * side, 6);
      // Some of it is still under the bed.
      expect(seen(group)[side > 0 ? 'min' : 'max'].z * side).toBeLessThan(0.1);
      drawers[0].slide(0);
      pass(bed, 0.2);
      expect(group.position.z * side).toBeGreaterThan(0.02);
      pass(bed, 0.5);
      expect(Math.abs(group.position.z)).toBe(0);
    }
    expect(other.position.z).toBe(0);
  });

  it('goes in on one side before it comes out on the other', () => {
    const { bed, drawers, groups: [, group] } = build();
    drawers[1].slide(1);
    pass(bed, 1);
    drawers[1].slide(-1);
    const way: number[] = [];
    for (let i = 0; i < 70; i++) {
      pass(bed, 1 / 60);
      way.push(group.position.z);
    }
    expect(way.at(-1)).toBeCloseTo(-0.5, 6);
    expect(way.every((z, i) => i === 0 || z <= way[i - 1])).toBe(true);
    // (No faster than one that is told only one side.)
    expect(Math.max(...way.slice(1).map((z, i) => way[i] - z))).toBeLessThan(0.04);
  });

  it('shows a lump for each unit that is in it, at its front, and nothing while it is shut', () => {
    const { bed, drawers, groups: [group] } = build();
    expect(lumps(group).count).toBe(0);
    showDrawers(bed, [drawer({ iron: 3, ice: 2 }), undefined]);
    expect(lumps(group).count).toBe(0);
    drawers[0].slide(1);
    pass(bed, 1);
    expect(lumps(group).count).toBe(5);
    const colors = Array.from({ length: 5 }, (_, i) => {
      const color = new THREE.Color();
      lumps(group).getColorAt(i, color);
      return color.getHex();
    });
    expect(['iron', 'ice'].map((kind) => colors.filter((color) => color === oreInfo(kind as 'iron').color).length)).toEqual([3, 2]);
    const before = lumps(group).instanceColor!.version;
    showDrawers(bed, [drawer({ iron: 30, ice: 20 }), undefined]);
    expect([lumps(group).count, lumps(group).instanceColor!.version > before]).toEqual([CRATE_LIMIT, true]);
    showDrawers(bed, [drawer({ iron: 60, ice: 20 }), undefined]);
    expect(lumps(group).count).toBe(CRATE_LIMIT); // two filled it at once
    showDrawers(bed, [undefined, undefined]);
    expect(lumps(group).count).toBe(0);

    // The first lie at the front, whichever side that is, and all of them within the drawer.
    const at = (i: number): THREE.Vector3 => {
      const m = new THREE.Matrix4();
      lumps(group).getMatrixAt(i, m);
      return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(lumps(group).matrixWorld);
    };
    for (const side of [1, -1] as const) {
      drawers[0].slide(side);
      pass(bed, 2);
      const all = seen(group);
      for (let i = 0; i < CRATE_LIMIT; i++) {
        const { x, y, z } = at(i);
        expect([x > all.min.x + 0.05, x < all.max.x - 0.05, y > all.min.y, y < all.max.y, z > all.min.z + 0.05, z < all.max.z - 0.05]).toEqual(Array(6).fill(true));
      }
      // (Side by side, and none in another.)
      expect(Math.min(...Array.from({ length: CRATE_LIMIT }, (_, i) => Math.min(...Array.from({ length: i }, (_, j) => at(i).distanceTo(at(j))))))).toBeGreaterThan(0.08);
      expect(at(0).z * side).toBeGreaterThan(0.8);
      expect(at(CRATE_LIMIT - 1).z * side).toBeLessThan(0.3);
    }
    showDrawers(bed, [drawer({ iron: 1 }), undefined]);
    drawers[0].slide(0);
    pass(bed, 1);
    expect(lumps(group).count).toBe(0);
  });
});

it('🗄️ lets go of all it is made of', () => {
  const { bed, groups } = build();
  const gone = new Set<unknown>();
  const parts = groups.flatMap(({ children }) => children) as Part[];
  const made = parts.flatMap((part) => [part.geometry, ...(part instanceof THREE.InstancedMesh ? [part] : [])]) as THREE.EventDispatcher<{ dispose: object }>[];
  for (const one of made) one.addEventListener('dispose', () => gone.add(one));
  disposeItemGroup(bed);
  expect(made.filter((one) => !gone.has(one))).toEqual([]);
});
