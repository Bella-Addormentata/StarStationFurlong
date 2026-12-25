/**
 * 🧱 What building materials look like, wherever they are to be seen: at the workshop that
 * makes them (workshopBuild.ts), and in a crate (crateBuild.ts).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MaterialKind } from './moduleBuild';

/** An I-beam lying along x, standing on y = 0. */
function beamShape(length: number, height: number): THREE.BufferGeometry {
  const plate = height * 0.2;
  return mergeGeometries([
    new THREE.BoxGeometry(length, plate, height).translate(0, plate / 2, 0),
    new THREE.BoxGeometry(length, height, plate).translate(0, height / 2, 0),
    new THREE.BoxGeometry(length, plate, height).translate(0, height - plate / 2, 0),
  ]);
}

/** A blanket rolled up along x, with its two straps, standing on y = 0. */
function rollShape(length: number, height: number): THREE.BufferGeometry {
  const r = height / 2;
  const along = (radius: number, long: number, x: number) => new THREE.CylinderGeometry(radius, radius, long, 18).rotateZ(Math.PI / 2).translate(x, r, 0);
  return mergeGeometries([along(r * 0.94, length, 0), along(r, length * 0.06, -length * 0.28), along(r, length * 0.06, length * 0.28)]);
}

/** A length of pipe along x, open right through, with a collar at either end,
 *  standing on y = 0. */
function pipeShape(length: number, height: number): THREE.BufferGeometry {
  const r = height / 2;
  const [hole, wall, collar] = [r * 0.5, r * 0.72, length * 0.12];
  const outline = [[hole, 0], [r, 0], [r, collar], [wall, collar], [wall, length - collar], [r, length - collar], [r, length], [hole, length], [hole, 0]];
  // Every corner twice, for a hard edge.
  const points = outline.flatMap(([x, y]) => [new THREE.Vector2(x, y), new THREE.Vector2(x, y)]);
  return new THREE.LatheGeometry(points, 18).rotateZ(Math.PI / 2).translate(length / 2, r, 0);
}

/** A hull plate lying flat, its rim raised and a bolt in every corner, standing
 *  on y = 0. */
function plateShape(length: number, height: number): THREE.BufferGeometry {
  const [deep, thick] = [length * 0.72, height * 0.4];
  const rim = height * 0.24;
  const bar = (long: number, wide: number, x: number, z: number) => new THREE.BoxGeometry(long, rim, wide).translate(x, thick + rim / 2, z);
  const bolts = [-1, 1].flatMap((x) => [-1, 1].map((z) => (
    new THREE.CylinderGeometry(height * 0.2, height * 0.24, height * 0.3, 8).translate(x * length * 0.36, thick + height * 0.15, z * deep * 0.33)
  )));
  return mergeGeometries([
    new THREE.BoxGeometry(length, thick, deep).translate(0, thick / 2, 0),
    ...[-1, 1].flatMap((side) => [bar(length, rim, 0, side * (deep - rim) / 2), bar(rim, deep, side * (length - rim) / 2, 0)]),
    ...bolts,
  ]);
}

export interface MaterialLook {
  /** Lying along x, standing on y = 0. */
  shape(length: number, height: number): THREE.BufferGeometry;
  /** Its colour, how rough it is, and how much of a metal. */
  skin: readonly [color: number, roughness: number, metalness: number];
}

export const MATERIAL_LOOKS: Readonly<Record<MaterialKind, MaterialLook>> = {
  beam: { shape: beamShape, skin: [0x8b97a3, 0.4, 0.75] },
  insulation: { shape: rollShape, skin: [0xd9c38f, 0.35, 0.35] },
  copper: { shape: pipeShape, skin: [0xc9744a, 0.3, 0.7] },
  plate: { shape: plateShape, skin: [0xd3dae0, 0.35, 0.6] },
};
