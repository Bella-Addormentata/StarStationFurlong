// sackBuild.ts tests: a sack shows lumps of what is in it and says who it is for, all around.

import * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { LUMPS } from './backpack';
import type { Crate } from './crates';
import { disposeItemGroup } from './furniture';
import type { BuildCtx } from './furniture';
import { noOre, oreInfo, oreOf } from './ore';
import { buildSack, showSack } from './sackBuild';

/** What is written on the band. */
let written: string[] = [];
beforeAll(() => {
  const c2d = { font: '', fillRect: () => {}, strokeRect: () => { written.push('an edge'); }, measureText: () => ({ width: 10 }), fillText: (text: string) => { written.push(text); } };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
beforeEach(() => { written = []; });

function build(): THREE.Group {
  const group = new THREE.Group();
  buildSack({
    itemId: 'sack-a',
    m: (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  return group;
}
const sack = (ore: Parameters<typeof oreOf>[0], opens: Crate['label']['opens'] = [{ key: 'bo-key', name: 'Bo' }]): Crate =>
  ({ id: 'sack-a', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens }, ore: oreOf(ore), owes: noOre(), stands: true });
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const lumps = (group: THREE.Group): THREE.InstancedMesh => group.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh)!;
const band = (group: THREE.Group): Part => (group.children as Part[]).find(({ material }) => material.map)!;
const box = (part: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(part);

it('has more lumps at its top the more is in it, and none once it is empty', () => {
  const group = build();
  expect(lumps(group).count).toBe(0);
  showSack(group, sack({ iron: 3 }));
  const few = lumps(group).count;
  const color = new THREE.Color();
  lumps(group).getColorAt(0, color);
  expect([few > 0, few < LUMPS, color.getHex()]).toEqual([true, true, oreInfo('iron').color]);
  showSack(group, sack({ iron: 20, ice: 30 }));
  expect(lumps(group).count).toBe(LUMPS);
  for (const empty of [sack({}), undefined]) {
    showSack(group, sack({ ice: 1 }));
    showSack(group, empty);
    expect(lumps(group).count).toBe(0);
  }
});

it('says who it is for, right around it, and whoever wants to click it need not aim that well', () => {
  const group = build();
  const drawn = (): number => band(group).material.map!.version;
  const before = drawn();
  showSack(group, sack({ iron: 1 }));
  expect([written.splice(0), drawn() > before]).toEqual([['BO', 'FROM ANN'], true]);
  showSack(group, sack({ iron: 2 }));
  expect(written).toEqual([]);
  showSack(group, undefined);
  expect([written.length > 0, written.join('')]).toEqual([true, '']);
  const [sides, all] = [box(band(group)), box(group)];
  expect(band(group).material.map!.repeat.x).toBe(4);
  // It stands on the floor, and the band is around all of the sack at that height.
  expect(all.min.y).toBeCloseTo(0, 5);
  const [canvas] = group.children as Part[];
  const at = canvas.geometry.getAttribute('position');
  const reach = Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i)).filter(({ y }) => y >= sides.min.y - 0.02 && y <= sides.max.y + 0.03).map(({ x, z }) => Math.hypot(x, z));
  expect([reach.length > 0, Math.max(...reach) < sides.max.x, Math.max(...reach) > sides.max.x - 0.02]).toEqual([true, true, true]);
  // The part to click is wider than all there is to be seen, and never drawn itself.
  const ghost = group.children.at(-1) as Part;
  const seen = group.children.slice(0, -1).map(box).reduce((sum, one) => sum.union(one));
  expect(box(ghost).containsBox(seen)).toBe(true);
  expect([ghost.material.colorWrite, ghost.material.depthWrite, ghost.visible]).toEqual([false, false, true]);
  expect(box(ghost).max.x).toBeLessThan(0.5);
});

it('lets go of all it is made of', () => {
  const group = build();
  const gone = new Set<unknown>();
  const parts = group.children as Part[];
  const made = parts.flatMap((part) => [part.geometry, ...(part instanceof THREE.InstancedMesh ? [part] : [])]) as THREE.EventDispatcher<{ dispose: object }>[];
  for (const one of made) one.addEventListener('dispose', () => gone.add(one));
  disposeItemGroup(group);
  expect(made.filter((one) => !gone.has(one))).toEqual([]);
});
