/** 🤖 A robot's hand gets where it is wanted (robotReach.ts). */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { UPPER_ARM, bendTo, handAt } from './robotReach';

const reached = (to: THREE.Vector3, side: number): THREE.Vector3 => {
  const { shoulder, elbow } = bendTo(to, side);
  return handAt(elbow, side).applyQuaternion(shoulder);
};

it('has the hand at any place that the arm is long enough for, on both sides', () => {
  for (const side of [1, -1]) {
    for (const [x, y, z] of [[0, 0.26, 0.31], [0, 0.11, 0.52], [0.1, -0.4, 0.2], [-0.2, 0.3, 0.2], [0.05, 0.02, 0.25]]) {
      const to = new THREE.Vector3(x * side, y, z);
      expect(reached(to, side).distanceTo(to)).toBeLessThan(1e-6);
    }
  }
});

it('leaves the arm as it holds a tray where the hand is there already', () => {
  const { shoulder, elbow } = bendTo(handAt(0, 1), 1);
  expect(elbow).toBeCloseTo(0, 9);
  expect(shoulder.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 6);
});

it('holds a straight arm out toward what is too far off', () => {
  const to = new THREE.Vector3(0.2, 0.4, 2);
  const hand = reached(to, 1);
  expect(hand.angleTo(to)).toBeLessThan(1e-6);
  expect(hand.length()).toBeGreaterThan(0.56);
  expect(hand.length()).toBeLessThan(0.58);
});

it('bends the elbow downward as the hand goes up on the bar', () => {
  const { shoulder } = bendTo(new THREE.Vector3(0, 0.26, 0.31), 1);
  const elbow = new THREE.Vector3(UPPER_ARM.x, UPPER_ARM.y, UPPER_ARM.z).applyQuaternion(shoulder);
  expect(elbow.y).toBeLessThan(0.26 * 0.6);
  expect(elbow.z).toBeGreaterThan(0.1);
});
