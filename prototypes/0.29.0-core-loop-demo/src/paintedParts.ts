/**
 * 🎨 Many parts of a prop, each in a colour of its own, as one mesh: a room full of racks and
 * machines (machineRackBuild.ts, rackMachineBuild.ts) has to be drawn with as few as possible.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Painted = readonly [shape: THREE.BufferGeometry, color: number];

/** All of them as one shape. What it is drawn with takes the colours along (inColors). */
export function painted(parts: readonly Painted[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([shape, color]) => {
    const [{ count }, { r, g, b }] = [shape.getAttribute('position'), new THREE.Color(color)];
    return shape.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => [r, g, b][i % 3]), 3));
  }));
}

export function inColors<M extends THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>(material: M): M {
  material.vertexColors = true;
  return material;
}

/** A box with its middle there. */
export const boxPart = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A tube with its middle there, upright, or `along` x. */
export function tubePart(r: number, long: number, x: number, y: number, z: number, along = false, sides = 14): THREE.BufferGeometry {
  const tube = new THREE.CylinderGeometry(r, r, long, sides);
  return (along ? tube.rotateZ(Math.PI / 2) : tube).translate(x, y, z);
}
