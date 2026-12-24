/**
 * 🌱 A plant rack: three shelves of plants in troughs, each under its own grow
 * lights, over a tank of water that goes round and round through them.
 *
 * What is in the tank rises as the ice melts (poolWater.ts), and the plants
 * show how far they have grown (plants.ts): World asks for that with showPlants.
 *
 * Local frame (rot 0): the front is at −z, as at every machine.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import { SHELVES, grownBy } from './plants';
import { rises } from './poolWater';

/** The rack, m. */
const WIDE = 1.8;
const DEEP = 0.62;
const TALL = 1.98;
/** The troughs of each shelf, from the top one down: how high the plants stand. */
const SHELF_Y = [1.5, 1, 0.5] as const;
/** The board with the lights hangs this far over them, right under the troughs
 *  of the shelf above. */
const BOARD_OVER = 0.415;
/** What they shine on behind the plants goes down behind the troughs. */
const BACK_TALL = BOARD_OVER + 0.055;
/** The rows of plants on a shelf. */
const ROWS = [-0.16, 0.16] as const;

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
const whorl = (count: number, y: number, first: number, of: [long: number, wide: number, up: number, tip: number]): THREE.BufferGeometry[] => (
  Array.from({ length: count }, (_, i) => leaf(...of).rotateY(first + (i / count) * Math.PI * 2).translate(0, y, 0)));

const stem = (tall: number): THREE.BufferGeometry => {
  const geometry = new THREE.CylinderGeometry(0.006, 0.01, tall, 5).translate(0, tall / 2, 0).toNonIndexed();
  geometry.deleteAttribute('uv');
  return geometry;
};

const lettuce = (): THREE.BufferGeometry => mergeGeometries([
  ...whorl(7, 0, 0, [0.14, 0.11, 0.05, 0.035]), ...whorl(6, 0.01, 0.4, [0.1, 0.09, 0.08, 0.09]), ...whorl(4, 0.02, 0.2, [0.05, 0.06, 0.09, 0.12]),
]);
const basil = (): THREE.BufferGeometry => mergeGeometries([
  stem(0.22), ...[0.04, 0.09, 0.14, 0.19].flatMap((y, i) => whorl(4, y, i * 0.8, [0.1 - i * 0.012, 0.06, 0.025, 0.005])), ...whorl(4, 0.22, 0.3, [0.045, 0.035, 0.02, 0.02]),
]);
const tomatoes = (): THREE.BufferGeometry => mergeGeometries([
  stem(0.33), ...[0.07, 0.14, 0.2, 0.26, 0.32].flatMap((y, i) => whorl(4, y, i * 0.7, [0.13 - i * 0.014, 0.055, 0.03, -0.015])),
]);
const FRUITS: ReadonlyArray<[number, number, number]> = [[0.05, 0.1, -0.05], [-0.06, 0.15, -0.03], [0.02, 0.19, -0.07], [0.07, 0.23, 0.02], [-0.03, 0.27, -0.05]];
const fruits = (): THREE.BufferGeometry => mergeGeometries(FRUITS.map(([x, y, z]) => new THREE.IcosahedronGeometry(0.024, 1).translate(x, y, z)));

/** Plants on a shelf in one mesh that grows, each out of its own place. */
interface Grows {
  shelf: number;
  /** How big they are when so far grown, 0 to 1. */
  size(grown: number): number;
  at: readonly THREE.Vector3[];
  whole: Float32Array;
  shown: number;
}

/** From seedlings to full size. */
const SEEDLING = 0.14;
const leafy = (grown: number): number => SEEDLING + (1 - SEEDLING) * Math.sqrt(grown);
/** Fruit comes last. */
const fruity = (grown: number): number => Math.max(0, (grown - 0.6) / 0.4);
/** Fewer steps than anybody sees, each of which moves every leaf. */
const STEPS = 200;

function resize(mesh: THREE.Mesh, { at, whole }: Grows, size: number): void {
  const position = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const each = position.count / at.length;
  for (let i = 0; i < position.count; i++) {
    const { x, y, z } = at[Math.floor(i / each)];
    position.setXYZ(i, x + (whole[i * 3] - x) * size, y + (whole[i * 3 + 1] - y) * size, z + (whole[i * 3 + 2] - z) * size);
  }
  position.needsUpdate = true;
}

/** What stands behind the plants, bright under the lights and darker below. */
function backdrop(): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(WIDE - 0.1, BACK_TALL, 0.012);
  const { position } = geometry.attributes;
  const shades = Array.from({ length: position.count }, (_, i) => (position.getY(i) > 0 ? 1 : 0.42));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades.flatMap((shade) => [shade, shade, shade]), 3));
  return geometry;
}

export function buildPlantRack(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const steel = (): THREE.Material => m(0x8793a3, 0.5, 0.35);
  const amber = (): THREE.Material => m(0xd4a84b, 0.45, 0.45);
  const white = (): THREE.Material => m(0xe9eef2, 0.5, 0.05);

  // The frame: a foot, four posts and a back.
  place(new THREE.BoxGeometry(WIDE, 0.07, DEEP), m(0x1f2733, 0.65, 0.4), 0, 0.035, 0);
  const posts = [-1, 1].flatMap((x) => [-1, 1].map((z) => (
    new THREE.BoxGeometry(0.05, TALL - 0.07, 0.05).translate((x * (WIDE - 0.05)) / 2, (TALL + 0.07) / 2, (z * (DEEP - 0.05)) / 2))));
  const back = new THREE.BoxGeometry(WIDE - 0.1, TALL - 0.42, 0.008).translate(0, (TALL + 0.38) / 2, DEEP / 2 - 0.007);
  place(mergeGeometries([...posts, back]), steel(), 0, 0, 0);

  // The tank, and the pipe up its side that feeds the troughs.
  const tank = { wide: WIDE - 0.16, from: 0.08, tall: 0.26, deep: DEEP - 0.14 };
  const glass = m(0xd8f1fb, 0.05, 0.1);
  glass.userData.baseOpacity = 0.28;
  glass.depthWrite = false;
  place(new THREE.BoxGeometry(tank.wide, tank.tall, tank.deep), glass, 0, tank.from + tank.tall / 2, 0);
  rises(place(new THREE.BoxGeometry(tank.wide - 0.03, tank.tall - 0.04, tank.deep - 0.03).translate(0, (tank.tall - 0.04) / 2, 0), m(0x3fa9bc, 0.15, 0.1, 0x1f6e88, 0.35), 0, tank.from, 0));
  place(new THREE.BoxGeometry(tank.wide + 0.02, 0.03, tank.deep + 0.02), steel(), 0, tank.from + tank.tall + 0.015, 0);
  place(new THREE.CylinderGeometry(0.018, 0.018, SHELF_Y[0] - 0.3, 10), amber(), WIDE / 2 - 0.08, (SHELF_Y[0] + 0.3) / 2, DEEP / 2 - 0.05);

  for (const [shelf, y] of SHELF_Y.entries()) {
    // The troughs.
    place(mergeGeometries(ROWS.map((z) => new THREE.BoxGeometry(WIDE - 0.12, 0.07, 0.15).translate(0, 0, z))), white(), 0, y - 0.035, 0);
    // Its lights, and what they shine on behind the plants.
    const over = y + BOARD_OVER;
    place(new THREE.BoxGeometry(WIDE - 0.06, 0.03, DEEP - 0.04), steel(), 0, over, 0);
    place(mergeGeometries(ROWS.map((z) => new THREE.BoxGeometry(WIDE - 0.2, 0.02, 0.07).translate(0, 0, z))), flat(0xfff3d6), 0, over - 0.025, 0);
    const bright = flat(0xe9d3a0);
    bright.vertexColors = true;
    place(backdrop(), bright, 0, over - 0.015 - BACK_TALL / 2, DEEP / 2 - 0.02);

    const many = shelf === 0 ? 5 : shelf === 1 ? 7 : 6;
    const spots = ROWS.flatMap((z, row) => Array.from({ length: many }, (_, i) => new THREE.Vector3(((i + 0.5) / many - 0.5) * (WIDE - 0.24), y, z)
      .add(new THREE.Vector3((row - 0.5) * 0.05, 0, 0))));
    const grow = (one: () => THREE.BufferGeometry, at: THREE.Vector3[], material: THREE.Material, size: (grown: number) => number): void => {
      const geometry = mergeGeometries(at.map((spot, i) => one().rotateY(i * 2.4).translate(spot.x, spot.y, spot.z)));
      material.side = THREE.DoubleSide;
      const mesh = place(geometry, material, 0, 0, 0);
      geometry.computeBoundingSphere();
      const grows: Grows = { shelf, size, at, whole: Float32Array.from(geometry.attributes.position.array), shown: 1 };
      mesh.userData.grows = grows;
      resize(mesh, grows, (grows.shown = 0));
    };
    // (Lit from right above: they shine a little by themselves.)
    if (shelf === 0) {
      grow(tomatoes, spots, m(0x4f9a3d, 0.75, 0, 0x2f6a24, 0.3), leafy);
      grow(fruits, spots, m(0xe23c28, 0.35, 0, 0xa01c10, 0.35), fruity);
    } else if (shelf === 1) {
      grow(basil, spots, m(0x3d8a45, 0.6, 0, 0x1f5a2c, 0.3), leafy);
    } else {
      // Green heads and red ones by turns.
      grow(lettuce, spots.filter((_, i) => i % 2 === 0), m(0x8ccb4e, 0.75, 0, 0x4d8a22, 0.3), leafy);
      grow(lettuce, spots.filter((_, i) => i % 2 === 1), m(0x9a3f58, 0.7, 0, 0x5f1f34, 0.3), leafy);
    }
  }
}

/** Show the plants of a rack as they are by now: nothing until they were sown. */
export function showPlants(rack: THREE.Object3D, sown: number | undefined, now: number): void {
  rack.traverse((part) => {
    const grows = part.userData.grows as Grows | undefined;
    if (!grows) return;
    const grown = sown === undefined ? 0 : Math.round(grownBy(SHELVES[grows.shelf], sown, now) * STEPS) / STEPS;
    const size = sown === undefined ? 0 : grows.size(grown);
    if (size === grows.shown) return;
    grows.shown = size;
    resize(part as THREE.Mesh, grows, size);
  });
}
