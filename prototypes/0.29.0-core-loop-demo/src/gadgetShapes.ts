/**
 * 🔌 What motors and control boards look like, wherever they are to be seen: on the ELECTRONICS BENCH that makes them
 * (electronicsBuild.ts), and in a crate (crateBuild.ts).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GadgetKind } from './cargo';

/** All of it in this color. */
export function inColor(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const { r, g, b } = new THREE.Color(color);
  const n = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [r, g, b]).flat()), 3));
  return geometry;
}
const box = (color: number, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  inColor(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** An electric motor lying along x on its foot: ribs around it, a cap at either end, and its shaft. */
function motorShape(length: number, height: number): THREE.BufferGeometry {
  const r = height * 0.42;
  const y = height - r;
  const along = (color: number, radius: number, long: number, x: number, sides = 20): THREE.BufferGeometry =>
    inColor(new THREE.CylinderGeometry(radius, radius, long, sides).rotateZ(Math.PI / 2).translate(x, y, 0), color);
  const long = length * 0.74;
  return mergeGeometries([
    along(0x3f6fb5, r * 0.88, long, 0),
    ...[-2, -1, 0, 1, 2].map((i) => along(0x5b8bd0, r, length * 0.05, i * length * 0.105)),
    ...[-1, 1].map((s) => along(0xb9c2cc, r * 0.94, length * 0.09, s * (long / 2 - length * 0.02))),
    along(0xe3e8ec, r * 0.24, length * 0.24, length * 0.42, 10),
    // The copper of its windings, where the shaft comes out.
    along(0xc9744a, r * 0.6, length * 0.03, length * 0.37),
    box(0x2a3444, length * 0.5, height * 0.14, height * 0.86, 0, height * 0.07, 0),
    box(0x2a3444, length * 0.24, height * 0.2, height * 0.3, -length * 0.06, height * 0.98, 0),
  ]);
}

/** Where the parts are on a board, by what share of its length and depth from its middle: chips, capacitors and so on, in the
 *  order in which they go on. */
const ON_BOARD: ReadonlyArray<{ x: number; z: number; w: number; d: number; h: number; color: number; round?: true }> = [
  { x: -0.12, z: 0.02, w: 0.26, d: 0.36, h: 0.16, color: 0x1a1d22 },
  { x: 0.24, z: 0.2, w: 0.18, d: 0.18, h: 0.14, color: 0x1a1d22 },
  { x: 0.24, z: -0.12, w: 0.14, d: 0.22, h: 0.14, color: 0x24282f },
  { x: -0.38, z: 0.28, w: 0.1, d: 0.1, h: 0.62, color: 0x3a4fb0, round: true },
  { x: -0.38, z: 0.02, w: 0.1, d: 0.1, h: 0.62, color: 0x3a4fb0, round: true },
  { x: 0.4, z: 0.02, w: 0.08, d: 0.56, h: 0.4, color: 0xf0efe6 },
  { x: -0.12, z: -0.34, w: 0.34, d: 0.08, h: 0.12, color: 0xb9c2cc },
  { x: -0.36, z: -0.3, w: 0.07, d: 0.07, h: 0.2, color: 0xff5a3c, round: true },
];
export const PARTS_ON_BOARD = ON_BOARD.length;

/** A control board lying flat, the first `parts` of its parts on it, and gold along the edge that is plugged in. */
export function boardShape(length: number, height: number, parts = PARTS_ON_BOARD): THREE.BufferGeometry {
  const [deep, thick] = [length * 0.72, height * 0.14];
  return mergeGeometries([
    box(0x1f7a46, length, thick, deep, 0, thick / 2, 0),
    ...[-3, -2, -1, 0, 1, 2, 3].map((i) => box(0xe6b84a, length * 0.07, thick * 1.15, deep * 0.1, i * length * 0.11, thick / 2, -deep * 0.455)),
    // (Its tracks.)
    ...[-0.36, 0.13, 0.32].map((z) => box(0x4fbf7d, length * 0.86, thick * 0.12, deep * 0.02, 0, thick, z * deep)),
    ...ON_BOARD.slice(0, parts).map(({ x, z, w, d, h, color, round }) => {
      const high = h * height;
      const at = [x * length, thick + high / 2, z * deep] as const;
      return round ? inColor(new THREE.CylinderGeometry((w * length) / 2, (d * length) / 2, high, 12).translate(...at), color) : box(color, w * length, high, d * deep, ...at);
    }),
  ]);
}

/** Lying along x, standing on y = 0. Their colors are in them (gadgetSkin). */
export const GADGET_SHAPES: Readonly<Record<GadgetKind, (length: number, height: number) => THREE.BufferGeometry>> = {
  motor: motorShape, board: (length, height) => boardShape(length, height),
};
export const gadgetSkin = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
