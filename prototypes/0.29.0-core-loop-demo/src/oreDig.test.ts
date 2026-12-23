// oreDig.ts tests: the top rate, what aim is worth, and two players on one seam.

import { describe, expect, it } from 'vitest';
import { HEATED, TOP_RATE, catchUp, coolBy, heatBy, isLoose, newCut, takeLoose } from './oreDig';
import type { Cut } from './oreDig';
import { CRYSTALS, STRETCH_M } from './ringRocks';

const STEP = 1 / 30;
const GAP = STRETCH_M / CRYSTALS;

/** How far each crystal under the beam is from a point `along` metres into the
 *  front unit and `beside` metres off the seam. */
const offAt = (along: number, beside = 0): number[] =>
  Array.from({ length: HEATED }, (_, i) => Math.hypot((i + 0.5) * GAP - along, beside));

/** Cut for `seconds`, pointing where `aim` says; the units that came loose and
 *  how many of them were clean cuts. */
function dig(seconds: number, aim: (cut: Cut, t: number) => { along: number; beside?: number }): { units: number; clean: number } {
  const cut = newCut(0);
  let clean = 0;
  for (let t = 0; t < seconds; t += STEP) {
    const { along, beside } = aim(cut, t);
    heatBy(cut, STEP, offAt(along, beside));
    if (isLoose(cut) && takeLoose(cut)) clean++;
  }
  return { units: cut.gone, clean };
}

/** On the first crystal not cut yet, where a good hand keeps the beam. */
const follow = (cut: Cut) => {
  const first = cut.heat.findIndex((h) => h < 1);
  return { along: ((first < 0 ? HEATED : first) + 0.5) * GAP };
};
/** At an even pace along each unit in turn, as many seconds to each. */
const sweep = (seconds: number) => (_cut: Cut, t: number) => ({ along: ((t % seconds) / seconds) * STRETCH_M });

describe('the beam', () => {
  it('cuts a unit loose in about fifteen seconds in a good hand, and never faster than the top rate', () => {
    const minute = dig(60, follow);
    expect(minute.units).toBeLessThanOrEqual(TOP_RATE);
    expect(dig(600, follow).units).toBeGreaterThanOrEqual(10 * TOP_RATE - 1);
    for (const along of [0.2, 0.5, 0.7, 1.1]) expect(dig(600, () => ({ along })).units).toBeLessThanOrEqual(10 * TOP_RATE);
  });

  it('is nearly as good in a hand that just sweeps along the crystals', () => {
    for (const seconds of [6, 10, 15]) expect(dig(600, sweep(seconds)).units).toBeGreaterThan(10 * TOP_RATE * 0.65);
  });

  it('is slower held still, or beside the seam, and does nothing well off it', () => {
    const best = dig(300, follow).units;
    expect(dig(300, () => ({ along: STRETCH_M / 2 })).units).toBeLessThan(best * 0.75);
    expect(dig(300, () => ({ along: 0.2 })).units).toBeLessThan(best * 0.5);
    expect(dig(300, (cut) => ({ ...follow(cut), beside: 0.5 })).units).toBeLessThan(best * 0.75);
    expect(dig(300, (cut) => ({ ...follow(cut), beside: 0.8 })).units).toBe(0);
  });

  it('calls a cut clean when little of its heat was lost', () => {
    const steady = dig(300, follow);
    expect(steady.clean).toBeGreaterThan(steady.units * 0.6);
    expect(dig(600, () => ({ along: STRETCH_M / 2 })).clean).toBe(0);
  });

  it('takes a unit only once all its crystals are cut through', () => {
    const cut = newCut(3);
    expect(isLoose(cut)).toBe(false);
    cut.heat = [1, 1, 1, 1, 0.99, 0.5, 0, 0, 0, 0];
    expect(isLoose(cut)).toBe(false);
    cut.heat[4] = 1;
    expect(isLoose(cut)).toBe(true);
    takeLoose(cut);
    expect(cut).toMatchObject({ gone: 4, heat: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  });

  it('does not heat a crystal that is not there: the last unit of a seam has none behind it', () => {
    const cut = newCut(0);
    const off = offAt(STRETCH_M).map((d, i) => (i < CRYSTALS ? d : Infinity));
    for (let t = 0; t < 30; t += STEP) heatBy(cut, STEP, off);
    expect(cut.heat.slice(CRYSTALS)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('heat', () => {
  it('fades where the beam is not, but a crystal cut through stays cut', () => {
    const cut = newCut(0);
    cut.heat = [1, 0.5, 0.2, 0, 0, 0, 0, 0, 0, 0];
    coolBy(cut, 10);
    expect(cut.heat[0]).toBe(1);
    expect(cut.heat[1]).toBeCloseTo(0.1);
    expect(cut.heat[2]).toBe(0);
  });

  it('goes on to the next unit when a friend takes the one it was in', () => {
    const cut = newCut(2);
    cut.heat = [1, 1, 0.4, 0, 0, 0.7, 0, 0, 0, 0];
    catchUp(cut, 3);
    expect(cut).toMatchObject({ gone: 3, heat: [1, 1, 0.4, 0, 0, 0, 0, 0, 0, 0] });
    cut.heat = [0.2, 0, 0, 0, 0, 0.7, 0, 0, 0, 0];
    catchUp(cut, 4);
    expect(cut.heat.slice(0, CRYSTALS)).toEqual([0.7, 0, 0, 0, 0]);
    // What this game knows already changes nothing.
    catchUp(cut, 3);
    expect(cut.gone).toBe(4);
  });
});
