// floorFrame.ts tests: a frame on the floor, and in the bay of a rack.

import { expect, it } from 'vitest';
import * as THREE from 'three';
import { FloorFrame } from './floorFrame';

const box = { x0: 1, x1: 2, z0: -1, z1: 1 };

function framed() {
  const scene = new THREE.Scene();
  const frame = new FloorFrame(scene);
  const around = () => {
    scene.updateMatrixWorld(true);
    const { min, max } = new THREE.Box3().setFromObject(scene);
    return [min.x, max.x, min.y, max.y, min.z, max.z].map((n) => Math.round(n * 1000) / 1000);
  };
  const meshes = () => scene.children as Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>;
  return { scene, frame, around, meshes };
}

it('is on the floor round a piece, a little out from it, and stands no click in the way', () => {
  const { scene, frame, around, meshes } = framed();
  frame.show(box, 0x2fe6a0);
  expect(around()).toEqual([0.94, 2.06, 0.025, 0.025, -1.06, 1.06]);
  expect(meshes().map(({ visible, material }) => [visible, material.color.getHexString(), material.depthTest])).toEqual([[true, '2fe6a0', true], [true, '2fe6a0', true]]);
  expect(new THREE.Raycaster(new THREE.Vector3(1.5, 5, 0), new THREE.Vector3(0, -1, 0)).intersectObject(scene, true)).toEqual([]);
  frame.hide();
  expect(meshes().map(({ visible }) => visible)).toEqual([false, false]);
  frame.show(box, 0xf0c060);
  expect(meshes().map(({ visible, material }) => [visible, material.color.getHexString()])).toEqual([[true, 'f0c060'], [true, 'f0c060']]);
  frame.remove();
  expect(scene.children).toEqual([]);
});

it('🏬 is as high as a crate in the bay of a rack, within that, and seen through what is before it', () => {
  const { frame, around, meshes } = framed();
  frame.show(box, 0x2fe6a0, { from: 1.1, tall: 0.8 });
  const [x0, x1, y0, y1, z0, z1] = around();
  expect([x0 >= 1, x1 <= 2, z0 >= -1, z1 <= 1, y0 > 1.09, y1 < 2]).toEqual([true, true, true, true, true, true]);
  expect(y1 - y0).toBeGreaterThan(0.7);
  expect(meshes().map(({ material, renderOrder }) => [material.depthTest, renderOrder > 0])).toEqual([[false, true], [false, true]]);
  // The next is a shelf lower, and the one after that on the floor again, of the same size.
  const was = meshes().map(({ geometry }) => geometry);
  frame.show(box, 0x2fe6a0, { from: 0.1, tall: 0.8 });
  expect([Math.round((y0 - around()[2]) * 1000) / 1000, meshes().map(({ geometry }) => geometry)]).toEqual([1, was]);
  frame.show(box, 0x2fe6a0);
  expect([around(), meshes().map(({ material, renderOrder }) => [material.depthTest, renderOrder])]).toEqual([[0.94, 2.06, 0.025, 0.025, -1.06, 1.06], [[true, 0], [true, 0]]]);
  // (A small one on the floor has a frame just as wide as the bay's.)
  frame.show({ x0: 0, x1: 1, z0: 0, z1: 1 }, 0x2fe6a0, { from: 0.1, tall: 0.8 });
  frame.show({ x0: 0, x1: 0.78, z0: 0, z1: 0.78 }, 0x2fe6a0);
  expect(around()).toEqual([-0.06, 0.84, 0.025, 0.025, -0.06, 0.84]);
});
