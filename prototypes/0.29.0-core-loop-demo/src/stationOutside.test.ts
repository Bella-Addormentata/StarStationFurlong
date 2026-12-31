/** 🛰️ How far a point is from what is on the hull (hullFitting.ts farFrom): what keeps somebody in a suit out of it. */
import { expect, it } from 'vitest';
import { farFrom, hullBody } from './hullFitting';
import { computeOctagonProfile } from './hullSection';

it('is none inside, and else the shortest way there', () => {
  const tube = { from: { x: 0, y: 1, z: 0 }, to: { x: 10, y: 1, z: 0 }, r: 2 };
  expect([farFrom(tube, { x: 5, y: 2, z: 0 }), farFrom(tube, { x: 5, y: 6, z: 0 }), farFrom(tube, { x: 16, y: 1, z: 0 })]).toEqual([0, 3, 4]);
  const hull = hullBody(computeOctagonProfile({ halfX: 3, halfZ: 3 }));
  expect(farFrom(hull, { x: 0, y: 1.5, z: 0 })).toBe(0);
  for (const p of [{ x: 0, y: 1.5, z: 20 }, { x: 20, y: 1.5, z: 0 }]) {
    expect(farFrom(hull, p)).toBeGreaterThan(14);
    expect(farFrom(hull, p)).toBeLessThan(17.1);
  }
  // Turned and moved with the module that it is of.
  expect(farFrom(hullBody(computeOctagonProfile({ halfX: 3, halfZ: 3 }), { x: 30, z: 0, rotY: Math.PI / 2 }), { x: 30, y: 1.5, z: 0 })).toBe(0);
});
