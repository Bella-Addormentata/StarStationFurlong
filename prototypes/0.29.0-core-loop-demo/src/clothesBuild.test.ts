/**
 * 🧵 Clothes on the rig (clothesBuild.ts, voxelCharacter.ts wearClothes): they are on it, under its parts, and gone again.
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { Clothes } from './clothesBuild';
import { readyCuts } from './cuts';
import type { Garment } from './garment';
import { KNITS } from './knitTestKit';

const ANN = { key: 'ann', name: 'Ann' };
const [sweater, vest, dress] = readyCuts().map((cut): Garment => ({ cut, knit: KNITS[1], by: ANN }));
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: () => {} }) }) });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
});
const meshes = (group: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  group.traverse((part) => { if (part instanceof THREE.Mesh) all.push(part); });
  return all;
};

it('has a body, sleeves where it has some, and an outline around each', () => {
  const edge = new THREE.MeshBasicMaterial();
  const [a, b] = [new Clothes({ ...vest, cut: { ...sweater.cut, shape: { ...sweater.cut.shape, length: 2 } } }, null, edge), new Clothes(vest, null, edge)];
  expect([meshes(a.body).length, ...a.sleeves.map((sleeve) => meshes(sleeve).length)]).toEqual([2, 2, 2]);
  expect([meshes(b.body).length, ...b.sleeves.map((sleeve) => meshes(sleeve).length)]).toEqual([2, 0, 0]);
  const [cloth, line] = meshes(a.body).map((mesh) => new THREE.Box3().setFromObject(mesh));
  expect([line.containsBox(cloth), meshes(a.body)[1].material]).toEqual([true, edge]);
});

it('has a long skirt twice, for a fox that stands and one that sits, and shows one of them', () => {
  const on = new Clothes(dress, null, new THREE.MeshBasicMaterial());
  const seen = (): boolean[] => on.body.children.map(({ visible }) => visible);
  expect(seen()).toEqual([true, false]);
  on.show(true, false);
  expect([on.body.visible, seen()]).toEqual([true, [false, true]]);
  on.show(false, true);
  expect(on.body.visible).toBe(false);
});

it('stretches along with the legs, its outline too, and is as it was once the fox stands', () => {
  const on = new Clothes(dress, null, new THREE.MeshBasicMaterial());
  const stands = meshes(on.body.children[0] as THREE.Group);
  const at = (): number[][] => stands.map(({ geometry }) => [...geometry.attributes.position.array]);
  const [rest, version] = [at(), () => (stands[0].geometry.attributes.position as THREE.BufferAttribute).version];
  on.stride(0.01, -0.01);
  expect([at(), version()]).toEqual([rest, 0]);
  on.stride(0.75, -0.75);
  at().forEach((moved, i) => expect(moved).not.toEqual(rest[i]));
  on.stride(0, 0);
  expect(at()).toEqual(rest);
  const last = version();
  on.stride(0, 0);
  expect(version()).toBe(last);
});

it('leaves nothing behind', () => {
  const on = new Clothes(sweater, null, new THREE.MeshBasicMaterial());
  const [rig, freed] = [new THREE.Group(), vi.fn()];
  rig.add(on.body, ...on.sleeves);
  for (const { geometry } of meshes(rig)) geometry.addEventListener('dispose', freed);
  on.dispose();
  expect([rig.children.length, freed.mock.calls.length]).toEqual([0, 8]);
});
