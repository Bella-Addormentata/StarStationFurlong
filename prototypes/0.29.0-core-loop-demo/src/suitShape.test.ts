/** 👩‍🚀 How a space suit goes around a fox (suitShape.ts): each layer over the one before, and nothing of it torn. */
import { expect, it } from 'vitest';
import { suitCuts } from './cuts';
import { THICK, onArm, onLeg, onTorso, suitCloth, TORSO_LONG } from './suitShape';
import { layerOf } from './suitTestKit';

const ann = { key: 'ann-key', name: 'Ann' };
/** How far out it goes, all in all. */
const girth = (positions: ArrayLike<number>): number => {
  let most = 0;
  for (let i = 0; i < positions.length; i += 3) most += Math.hypot(positions[i], positions[i + 2]);
  return most / (positions.length / 3);
};

it('has every layer over the one before', () => {
  const [a, b, c] = suitCuts().map((cut) => suitCloth({ cut }));
  for (const piece of ['torso'] as const) {
    expect(girth(a[piece].at)).toBeLessThan(girth(b[piece].at));
    expect(girth(b[piece].at)).toBeLessThan(girth(c[piece].at));
  }
  expect(THICK.cooling < THICK.pressure && THICK.pressure < THICK.outer).toBe(true);
  for (const { at, on } of [c.torso, ...c.arms, ...c.legs]) {
    expect(at.every(Number.isFinite)).toBe(true);
    // What is knitted there is on the fabric.
    expect(on.every((spot) => spot > -0.02 && spot < 1.02)).toBe(true);
  }
});

it('puckers where it was cut badly', () => {
  const [good, bad] = [0, 1].map((off) => suitCloth(layerOf('outer', ann, off)).torso.at);
  expect(good.length).toBe(bad.length);
  expect([...good].some((at, i) => Math.abs(at - bad[i]) > 0.004)).toBe(true);
});

it('has a left that is the mirror of its right', () => {
  for (const [on, down] of [[onArm, 0.2], [onLeg, 0.3]] as const) {
    const [[x, y], [mx, my]] = [on(1)(0, down, 0.05), on(-1)(0, down, 0.05)];
    expect([mx, my]).toEqual([expect.closeTo(-x), expect.closeTo(y)]);
  }
  expect(onTorso(0, 0, 0)[1]).toBeGreaterThan(onTorso(0, TORSO_LONG, 0)[1]);
});
