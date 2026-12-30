/**
 * 🥬 The shapes of what grows on a plant rack (plantRackBuild.ts), and of what a fox
 * has of it in its paw (snack.ts).
 */

import * as THREE from 'three';

/** A leaf from the origin out along +x: up to its middle, and over to its tip. */
function leaf(long: number, wide: number, up: number, tip: number): THREE.BufferGeometry {
  const [mid, half] = [long * 0.55, wide / 2];
  const corners = [
    [0, 0, 0], [mid, up, half], [mid, up, -half],
    [mid, up, half], [long, tip, 0], [mid, up, -half],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** So many leaves round a stem at this height, the first at an angle. */
export const whorl = (count: number, y: number, first: number, of: [long: number, wide: number, up: number, tip: number]): THREE.BufferGeometry[] => (
  Array.from({ length: count }, (_, i) => leaf(...of).rotateY(first + (i / count) * Math.PI * 2).translate(0, y, 0)));

export const stem = (tall: number): THREE.BufferGeometry => {
  const geometry = new THREE.CylinderGeometry(0.006, 0.01, tall, 5).translate(0, tall / 2, 0).toNonIndexed();
  geometry.deleteAttribute('uv');
  return geometry;
};

/** A head of lettuce, from its outer leaves to its heart. */
export const lettuceLeaves = (): THREE.BufferGeometry[][] => [
  whorl(7, 0, 0, [0.14, 0.11, 0.05, 0.035]), whorl(6, 0.01, 0.4, [0.1, 0.09, 0.08, 0.09]), whorl(4, 0.02, 0.2, [0.05, 0.06, 0.09, 0.12]),
];

/** The leaves of a sprig of basil, from its top down. */
export const basilLeaves = (): THREE.BufferGeometry[][] => [
  whorl(4, 0.22, 0.3, [0.045, 0.035, 0.02, 0.02]), ...[3, 2, 1, 0].map((i) => whorl(4, 0.04 + i * 0.05, i * 0.8, [0.1 - i * 0.012, 0.06, 0.025, 0.005])),
];

/** 🧶 A cotton plant: leaves up its stem, and between them the bolls, once it is nearly ripe. */
export const cottonLeaves = (): THREE.BufferGeometry[] => [stem(0.3), ...[0.06, 0.12, 0.18, 0.24].flatMap((y, i) => whorl(3, y, i * 0.9, [0.11 - i * 0.016, 0.075, 0.03, 0.005]))];
const BOLLS: ReadonlyArray<[x: number, y: number, z: number]> = [[0.055, 0.15, -0.045], [-0.06, 0.19, -0.03], [0.02, 0.235, -0.06], [0.06, 0.27, 0.02], [-0.02, 0.32, 0.01]];
/** (Each is a few tufts that bulge out of one another.) */
export const cottonBolls = (): THREE.BufferGeometry[] => BOLLS.flatMap(([x, y, z]) => [[0.012, 0, 0.007], [-0.012, 0, 0.007], [0, 0.004, -0.013]]
  .map(([dx, dy, dz]) => new THREE.IcosahedronGeometry(0.023, 0).translate(x + dx, y + dy, z + dz)));

/** Their colours, and how they shine by themselves: [color, emissive]. */
export const GREEN_LETTUCE = [0x8ccb4e, 0x4d8a22] as const;
export const BASIL = [0x3d8a45, 0x1f5a2c] as const;
export const COTTON_GREEN = [0x5f8f4a, 0x35582a] as const;
export const COTTON_WHITE = [0xfaf6ea, 0x8d8675] as const;
export const TOMATO = [0xe23c28, 0xa01c10] as const;
