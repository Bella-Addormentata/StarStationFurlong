// bending.ts: how tubes are pulled through the die of a PIPE BENDER, and bent around its wheel.

import { describe, expect, it } from 'vitest';
import { BENDING, BENDS, LONG, SPRING, STEADY, WELL, WHEEL, bendAt, createBending, greenFor, readTube, swungTo, tubeLine, tubeText, tubeTo, type BendingHand } from './bending';
import { slipOf } from './machining';

const parts = ['squaretube', 'roundtube'] as const;
const run = (hand: BendingHand, seconds: number, each: () => void = () => {}): void => { for (let i = 0; i < seconds * 60 && !hand.done; i++) { each(); hand.tick(1 / 60); } };
/** Where the pointer is for an end that is swung so far. */
const at = (way: number, far = 30): [number, number] => {
  const turn = (way / 180) * Math.PI;
  return [WHEEL * Math.sin(turn) + far * Math.cos(turn), WHEEL * (1 - Math.cos(turn)) + far * Math.sin(turn)];
};

describe('pulled through the die', () => {
  it('it is whole where the hand keeps just ahead of it', () => {
    const hand = createBending('squaretube', 0, tubeTo('squaretube', 0), 1);
    run(hand, 10, () => hand.aim([hand.tube.out + STEADY / 5 - 0.3, 1], true));
    expect([hand.done, hand.flaws, hand.tube.out]).toEqual([true, 0, LONG]);
  });
  it('it gets thin where that is too fast, and is welded there', () => {
    const hand = createBending('squaretube', 0, tubeTo('squaretube', 0), 1);
    hand.aim([LONG, 0], true);
    hand.tick(0.05);
    expect(hand.says).toBe('fast');
    run(hand, 3);
    expect([hand.done, hand.flaws > 5, hand.tube.out]).toEqual([false, true, LONG]);
    hand.weld();
    expect([hand.done, hand.flaws]).toEqual([true, 0]);
  });
  it('who is good at it can be quick, and nobody pulls it back in, or with their hand off it', () => {
    const hand = createBending('roundtube', 0, tubeTo('roundtube', 0), slipOf(100, new Set()));
    hand.aim([LONG, 0], false);
    run(hand, 1);
    expect(hand.tube.out).toBe(tubeTo('roundtube', 0).out);
    hand.aim([30, 0], true);
    run(hand, 2);
    const { out } = hand.tube;
    hand.aim([0, 0], true);
    run(hand, 1);
    expect(hand.tube.out).toBe(out);
    hand.aim([LONG, 0], true);
    run(hand, 3);
    expect([hand.done, hand.flaws]).toEqual([true, 0]);
  });
});

describe('bent around the wheel', () => {
  it.each(parts)('a %s springs back to its line from the green, bend after bend', (part) => {
    const hand = createBending(part, 1, tubeTo(part, 1), 1);
    BENDS[part].forEach(({ to }, i) => {
      expect([hand.bend, hand.done]).toEqual([i, false]);
      const green = greenFor(part, i);
      hand.aim(at((green.from + green.to) / 2), true);
      run(hand, 2);
      expect([hand.says, hand.done]).toEqual(['let go', false]);
      hand.aim(at(0), false);
      expect(hand.tube.bent[i]).toBeGreaterThan(to - WELL.under);
      expect(hand.tube.bent[i]).toBeLessThan(to + WELL.over);
      hand.tick(1 / 60);
    });
    expect([hand.done, hand.flaws, hand.part]).toEqual([true, 0, 1]);
  });
  it('too little is taken further, and too far is a fold, that is welded', () => {
    const hand = createBending('squaretube', 1, tubeTo('squaretube', 1), 1);
    hand.aim(at(20), true);
    run(hand, 1);
    hand.aim(null, false);
    expect([hand.bend, hand.held]).toEqual([0, expect.closeTo(20 - SPRING, 0)]);
    hand.aim(at(80), true);
    run(hand, 1);
    expect([hand.flaws, hand.done]).toEqual([1, false]);
    hand.weld();
    expect([hand.flaws, hand.bend, hand.tube.bent[0]]).toEqual([0, 0, 0]);
  });
  it('a steady hand doesn’t get far past the green', () => {
    const hand = createBending('squaretube', 1, tubeTo('squaretube', 1), 0.05);
    hand.aim(at(75), true);
    run(hand, 1);
    hand.aim(null, false);
    expect(hand.tube.bent[0]).toBeGreaterThan(BENDS.squaretube[0].to);
    // (Out of the green by a hair, at the most.)
    expect(hand.tube.bent[0]).toBeLessThan(BENDS.squaretube[0].to + WELL.over + 1.5);
  });
  it('the end goes to where the pointer is', () => {
    for (const way of [0, 20, 52, 97, 120]) expect(swungTo(at(way))).toBeCloseTo(way, 0);
    expect(swungTo([20, -20])).toBe(0);
  });
});

describe('where it is', () => {
  it.each(parts)('a %s comes in from the left to the wheel, and is as long as ever', (part) => {
    for (const [i] of BENDS[part].entries()) {
      // (They are bent one after the other.)
      const line = tubeLine(part, { bent: BENDS[part].map(({ to }, n) => (n <= i ? to : 0)) }, i);
      let long = 0;
      for (let n = 1; n < line.length; n++) long += Math.hypot(line[n].at[0] - line[n - 1].at[0], line[n].at[1] - line[n - 1].at[1]);
      expect(long).toBeGreaterThan(LONG - 1.2);
      expect(long).toBeLessThan(LONG + 0.1);
      const zero = line.findIndex(({ at: [x, y], way }) => Math.hypot(x, y) < 1e-6 && Math.abs(way) < 1e-6);
      expect(zero).toBeGreaterThan(0);
      expect([line[zero - 1].at[0] < -5, Math.abs(line[zero - 1].at[1]) < 1e-6]).toEqual([true, true]);
      // (All of it is on the table, which benderBuild.ts has 2 cm for each of these.)
      for (const { at: [x, y] } of line) expect([x > -30, x < 46, y > -4, y < 38]).toEqual([true, true, true, true]);
    }
  });
});

describe('the metal as text', () => {
  it.each(parts)('a %s is read as it was written', (part) => {
    const pulled = createBending(part, 0, tubeTo(part, 0), 1);
    pulled.aim([26, 0], true);
    run(pulled, 0.5);
    expect(tubeText(readTube(pulled.metal(), part, 0), 0)).toBe(pulled.metal());
    const bent = createBending(part, 1, tubeTo(part, 1), 1);
    bent.aim(at(52), true);
    run(bent, 1);
    expect(tubeText(readTube(bent.metal(), part, 1), 1)).toBe(bent.metal());
    expect(readTube(bent.metal(), part, 1).bent[0]).toBeCloseTo(45, 0);
  });
  it('is as before that step where it makes no sense', () => {
    for (const text of ['', 'p1', 'b', 'b1,2,3,4', 'b9999,0', `p300,${'!'.repeat(LONG)}`]) {
      expect(tubeText(readTube(text, 'squaretube', 0), 0)).toBe(tubeText(tubeTo('squaretube', 0), 0));
      expect(tubeText(readTube(text, 'squaretube', 1), 1)).toBe(tubeText(tubeTo('squaretube', 1), 1));
    }
    expect([BENDING.length, bendAt('roundtube', tubeTo('roundtube', 2)), bendAt('roundtube', tubeTo('roundtube', 1))]).toEqual([2, 2, 0]);
  });
});
