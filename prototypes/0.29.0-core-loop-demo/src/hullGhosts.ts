/**
 * 🛢️ ☀️ What is picked for the outside of a module on a door's panel
 * (hullFittingSection.ts), as the room view shows it before the robots begin:
 * in amber what is to be built, in red round it what is to come off.
 */

import * as THREE from 'three';
import { bodiesOf, type RoundBody, type SlabBody } from './hullFitting';
import type { HullPicks } from './hullFittingSection';
import { sectionToWorld, type OctagonProfile } from './hullSection';

/** The shape of something round, `over` larger all round. */
function roundShape({ from, to, r }: RoundBody, over: number): THREE.BufferGeometry {
  const [a, b] = [from, to].map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const shape = new THREE.CapsuleGeometry(r + over, a.distanceTo(b), 4, 16);
  // It is made standing up, and what is on a hull lies along the module.
  if (Math.abs(a.x - b.x) > Math.abs(a.z - b.z)) shape.rotateZ(Math.PI / 2);
  else shape.rotateX(Math.PI / 2);
  const middle = a.lerp(b, 0.5);
  return shape.translate(middle.x, middle.y, middle.z);
}

/** The shape of something with flat sides, `over` larger all round. */
function slabShape({ outline, from, to, narrowAxis }: SlabBody, over: number): THREE.BufferGeometry {
  const n = outline.length;
  const middle = { a: outline.reduce((sum, p) => sum + p.a, 0) / n, y: outline.reduce((sum, p) => sum + p.y, 0) / n };
  const corners = outline.map(({ a, y }) => {
    const out = [a - middle.a, y - middle.y];
    const far = 1 + over / Math.hypot(out[0], out[1]);
    return new THREE.Vector2(middle.a + out[0] * far, middle.y + out[1] * far);
  });
  const shape = new THREE.ExtrudeGeometry(new THREE.Shape(corners), { depth: to - from + 2 * over, bevelEnabled: false });
  shape.translate(0, 0, from - over);
  // From the module's own measure to the room's.
  const way = (a: number, y: number, b: number): THREE.Vector3 => {
    const { x, y: up, z } = sectionToWorld(narrowAxis, a, y, b);
    return new THREE.Vector3(x, up, z);
  };
  return shape.applyMatrix4(new THREE.Matrix4().makeBasis(way(1, 0, 0), way(0, 1, 0), way(0, 0, 1)));
}

export function hullGhosts(profile: OctagonProfile, { up, off }: HullPicks): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hull-ghosts';
  for (const [picked, color, over] of [[up, 0xd4a84b, 0], [off, 0xff5252, 0.15]] as const) {
    for (const body of picked.flatMap((f) => bodiesOf(profile, f))) {
      const shape = 'r' in body ? roundShape(body, over) : slabShape(body, over);
      const ghost = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(shape), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6, fog: false })));
      group.add(ghost);
    }
  }
  // It can stand before a door: clicks pass through.
  group.traverse((o) => {
    o.raycast = () => {};
  });
  return group;
}
