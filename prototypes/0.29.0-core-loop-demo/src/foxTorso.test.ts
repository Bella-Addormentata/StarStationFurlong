/**
 * 🦊 The shape of a fox's body in numbers (foxTorso.ts): the same curve as three.js makes of its points, which the rig is built of.
 */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ARM, PEAR, SIDE, armBow, bowed, radiusAt } from './foxTorso';

it('is the curve that three.js draws through those points', () => {
  const spline = new THREE.SplineCurve(PEAR.map(([r, y]) => new THREE.Vector2(r, y)));
  SIDE.forEach(([r, y], i) => {
    const at = spline.getPoint(1 - i / (SIDE.length - 1));
    expect(Math.hypot(at.x - r, at.y - y)).toBeLessThan(1e-9);
  });
});

it('is widest at the belly, and nothing over and under it', () => {
  expect([radiusAt(0.5), radiusAt(-0.5)]).toEqual([0, 0]);
  expect(radiusAt(-0.06)).toBeCloseTo(0.455, 3);
  for (const y of [0.3, 0.1, -0.2, -0.35]) expect(radiusAt(y)).toBeLessThan(0.456);
});

it('has its belly farther out than its back, and arms that bend at the elbow only', () => {
  expect([bowed(0, 0.3) > 0.3, bowed(0, -0.3) > -0.3, bowed(0, 0)]).toEqual([true, true, 0]);
  expect([armBow(0), armBow(ARM.long), armBow(ARM.long / 2)]).toEqual([0, 0, ARM.bow]);
});
