/**
 * 🔌 What motors and control boards look like, wherever they are to be seen: on the ELECTRONICS BENCH that makes them
 * (electronicsBuild.ts), and in a crate (crateBuild.ts). ⚙️ And metal blocks, what is cut out of those, 📜 and the panels and tubes of a hull (machining.ts), 🪢 and a hose (hoseLine.ts).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GadgetKind } from './cargo';
import { LONG, TURNING, turnedTo, PLACES, placeAt, type TurnedPart } from './turning';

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

/** 🧱 A block as it was cast: its edges broken, and a stamp on top. */
function blockShape(length: number, height: number): THREE.BufferGeometry {
  const deep = height * 1.05;
  const edge = height * 0.1;
  return mergeGeometries([
    box(0x8d98a5, length, height - 2 * edge, deep - 2 * edge, 0, height / 2, 0),
    box(0x98a3b0, length - 2 * edge, height, deep - 2 * edge, 0, height / 2, 0),
    box(0x8d98a5, length - 2 * edge, height - 2 * edge, deep, 0, height / 2, 0),
    box(0x5f6b78, length * 0.5, height * 0.02, deep * 0.3, 0, height, 0),
  ]);
}

/** ⚙️ What a LATHE makes, lying along x with its open end at +x: as the lathe leaves it (turning.ts), in fewer `rings`, and so `round`. */
export function turnedShape(part: TurnedPart, color: number, inner: number, length: number, height: number, rings = 12, round = 20): THREE.BufferGeometry {
  const { out, hole } = turnedTo(part, TURNING[part].length);
  const widest = Math.max(...out);
  const places = Array.from({ length: rings + 1 }, (_, i) => Math.round((i * (PLACES - 1)) / rings));
  const at = (i: number, r: number): THREE.Vector2 => new THREE.Vector2(((r / widest) * height) / 2, (placeAt(i) / LONG - 0.5) * length);
  const lie = (points: THREE.Vector2[], tint: number): THREE.BufferGeometry => inColor(new THREE.LatheGeometry(points, round).rotateZ(-Math.PI / 2).translate(0, height / 2, 0), tint);
  return mergeGeometries([
    lie([new THREE.Vector2(hole[0] > 0 ? ((hole[0] / widest) * height) / 2 : 0.0001, -length / 2), ...places.map((i) => at(i, out[i])), at(PLACES - 1, hole[PLACES - 1])], color),
    lie(places.filter((i) => hole[i] > 0).reverse().map((i) => at(i, hole[i])), inner),
  ]);
}

/** 🔧 A valve: a round body with a pipe end on either side, and a red wheel on its stem. */
function valveShape(length: number, height: number): THREE.BufferGeometry {
  const r = height * 0.3;
  const y = r * 1.05;
  const pipe = (color: number, radius: number, long: number, x: number): THREE.BufferGeometry => inColor(new THREE.CylinderGeometry(radius, radius, long, 16).rotateZ(Math.PI / 2).translate(x, y, 0), color);
  return mergeGeometries([
    pipe(0xc9b27a, r * 0.62, length * 0.94, 0), pipe(0xe0cb95, r * 0.86, length * 0.12, length * 0.41), pipe(0xe0cb95, r * 0.86, length * 0.12, -length * 0.41),
    inColor(new THREE.CylinderGeometry(length * 0.2, length * 0.2, r * 2, 18).translate(0, y, 0), 0xd6c08a),
    inColor(new THREE.CylinderGeometry(length * 0.045, length * 0.045, height * 0.3, 10).translate(0, height * 0.75, 0), 0xe3e8ec),
    inColor(new THREE.TorusGeometry(length * 0.17, length * 0.032, 6, 18).rotateX(Math.PI / 2).translate(0, height * 0.94, 0), 0xc23b2e),
    box(0xc23b2e, length * 0.34, height * 0.05, length * 0.045, 0, height * 0.94, 0),
  ]);
}

/** ⭕ A neck ring lies flat: as wide as others are long. */
const ringShape = (length: number, height: number): THREE.BufferGeometry =>
  turnedShape('ring', 0xd9dee4, 0x8b95a1, height, length, 12, 28).translate(0, -length / 2, 0).rotateZ(Math.PI / 2).translate(0, height / 2, 0);

/** 📜 A flat panel, its edges folded down, with a line of rivets at either end. */
function panelShape(length: number, height: number): THREE.BufferGeometry {
  const [deep, thick] = [length * 0.74, height * 0.42];
  const rim = length * 0.035;
  return mergeGeometries([
    box(0xdfe6ec, length, thick, deep, 0, height - thick / 2, 0),
    ...[-1, 1].flatMap((s) => [box(0xb4bec8, length, height * 0.9, rim, 0, height * 0.45, s * (deep / 2 - rim / 2)), box(0xb4bec8, rim, height * 0.9, deep, s * (length / 2 - rim / 2), height * 0.45, 0)]),
    ...[-1, 1].flatMap((s) => [-0.36, -0.12, 0.12, 0.36].map((z) => box(0x7f8b97, rim * 0.9, height * 0.06, rim * 0.9, s * length * 0.43, height, z * deep))),
  ]);
}
/** 🔲 A square tube: open at both ends. */
function squareTubeShape(length: number, height: number): THREE.BufferGeometry {
  const wall = height * 0.13;
  const y = height / 2;
  return mergeGeometries([
    ...[-1, 1].flatMap((s) => [box(0xa9b9ca, length, wall, height, 0, y + s * (y - wall / 2), 0), box(0x9aabbd, length, height - 2 * wall, wall, 0, y, s * (y - wall / 2))]),
    box(0x1d2530, length * 0.94, height - 2 * wall, height - 2 * wall, 0, y, 0),
  ]);
}
/** ↪️ A round one: bent into a loop, that lies flat. */
function roundTubeShape(length: number, height: number): THREE.BufferGeometry {
  const r = height / 2;
  const turn = length * 0.22;
  const leg = length - turn - r;
  const from = -length / 2;
  const legs = [-1, 1].map((s) => inColor(new THREE.CylinderGeometry(r, r, leg, 14).rotateZ(Math.PI / 2).translate(from + leg / 2, r, s * turn), 0xd98a62));
  const ends = [-1, 1].map((s) => inColor(new THREE.CylinderGeometry(r * 0.72, r * 0.72, length * 0.01, 14).rotateZ(Math.PI / 2).translate(from, r, s * turn), 0x2a1a14));
  return mergeGeometries([...legs, ...ends, inColor(new THREE.TorusGeometry(turn, r, 14, 18, Math.PI).rotateZ(-Math.PI / 2).rotateX(Math.PI / 2).translate(from + leg, r, 0), 0xe09a74)]);
}

/** 🪢 A hose, coiled up flat, with a coupling of brass at either end. */
function hoseShape(length: number, height: number): THREE.BufferGeometry {
  const r = height * 0.27;
  const ring = (wide: number, y: number, color: number, turn = 0): THREE.BufferGeometry => inColor(new THREE.TorusGeometry(wide, r, 8, 30).rotateX(Math.PI / 2).rotateZ(turn).translate(0, y, 0), color);
  const wide = length / 2 - r;
  const end = (x: number, z: number, y: number): THREE.BufferGeometry[] => [
    inColor(new THREE.CylinderGeometry(r * 1.5, r * 1.5, length * 0.13, 6).rotateZ(Math.PI / 2).translate(x, y, z), 0xd9a94a), inColor(new THREE.CylinderGeometry(r * 0.95, r * 0.95, length * 0.06, 10).rotateZ(Math.PI / 2).translate(x + length * 0.09, y, z), 0xf0c873),
  ];
  return mergeGeometries([ring(wide, r, 0x33414d), ring(wide * 0.94, r * 2.7, 0x3d4d5a, 0.03), ring(wide * 0.68, r, 0x33414d), ring(wide * 0.62, r * 2.6, 0x3d4d5a), ...end(-length * 0.1, 0, r * 1.5), ...end(-length * 0.06, r * 3.4, r * 2.6)]);
}

/** Lying along x, standing on y = 0. Their colors are in them (gadgetSkin). */
export const GADGET_SHAPES: Readonly<Record<GadgetKind, (length: number, height: number) => THREE.BufferGeometry>> = {
  motor: motorShape, board: (length, height) => boardShape(length, height),
  block: blockShape, valve: valveShape,
  nozzle: (length, height) => turnedShape('nozzle', 0xc7ced6, 0x6d5a4e, length, height),
  bell: (length, height) => turnedShape('bell', 0xb98a5e, 0x5a4a42, length, height),
  cylinder: (length, height) => turnedShape('cylinder', 0x7fb7d6, 0x3a4454, length, height),
  ring: ringShape, panel: panelShape, squaretube: squareTubeShape, roundtube: roundTubeShape, hose: hoseShape,
};
export const gadgetSkin = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
