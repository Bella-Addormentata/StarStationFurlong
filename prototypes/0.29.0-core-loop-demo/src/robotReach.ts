/**
 * 🤖 How a robot bends its arm to have its hand somewhere (poolWaiter.ts): on
 * the bar of its charger, on the shoulder of the robot in front (dockLine.ts).
 *
 * In the robot's own frame, unscaled. At rest its arm holds a tray: the elbow
 * down and ahead of the shoulder, the forearm level. Pure but for three's
 * vectors. Pinned by robotReach.test.ts.
 */

import * as THREE from 'three';

/** From the shoulder to the elbow, and from there to the middle of the hand, at
 *  rest; x towards the robot's middle. */
export const UPPER_ARM = { x: -0.02, y: -0.3, z: 0.2 } as const;
export const FOREARM = { x: -0.05, y: -0.03, z: 0.2 } as const;

/** An arm: the turn of the shoulder, and how far the elbow is bent about x, up
 *  from rest being less than 0. */
export interface ArmBend {
  shoulder: THREE.Quaternion;
  elbow: number;
}

const X = new THREE.Vector3(1, 0, 0);
const vec = ({ x, y, z }: { x: number; y: number; z: number }, side: number): THREE.Vector3 => new THREE.Vector3(side * x, y, z);
const [ACROSS, DOWN] = [UPPER_ARM.y * FOREARM.y + UPPER_ARM.z * FOREARM.z, UPPER_ARM.z * FOREARM.y - UPPER_ARM.y * FOREARM.z];
const SWAY = Math.hypot(ACROSS, DOWN);
/** The elbow as the arm is straight. */
const STRAIGHT = Math.atan2(DOWN, ACROSS);

/** Where the hand is with the elbow bent this far, from the shoulder. */
export const handAt = (elbow: number, side: number): THREE.Vector3 => vec(FOREARM, side).applyAxisAngle(X, elbow).add(vec(UPPER_ARM, side));

/** Bend the arm on `side` (1 or -1, as its x) so that its hand is at `to`, from
 *  the shoulder; as far that way as it reaches where that is too far off. */
export function bendTo(to: THREE.Vector3, side: number): ArmBend {
  const [a, b] = [vec(UPPER_ARM, side), vec(FOREARM, side)];
  const want = (to.lengthSq() - a.lengthSq() - b.lengthSq()) / 2 - a.x * b.x;
  const elbow = STRAIGHT - Math.acos(THREE.MathUtils.clamp(want / SWAY, -1, 1));
  const shoulder = new THREE.Quaternion().setFromUnitVectors(handAt(elbow, side).normalize(), to.clone().normalize());
  return { shoulder, elbow };
}

/** An arm that hangs at the robot's side. */
export const HANGING: ArmBend = { shoulder: new THREE.Quaternion().setFromAxisAngle(X, 0.56), elbow: 0.6 };
