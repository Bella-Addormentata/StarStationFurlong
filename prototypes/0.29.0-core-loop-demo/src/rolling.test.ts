// rolling.ts: how plates get flat under the roll of a SHEET ROLLER, and are cut into panels.

import { describe, expect, it } from 'vitest';
import { slipOf } from './machining';
import { CELLS, HIGH, MARKS, RIGHT, ROLLING, TOO_THIN, WIDE, createRolling, newPlates, readRolled, rolledText, rolledTo, type RollingHand } from './rolling';

/** Take it along these places, with the hand as quick as it likes. */
function follow(hand: RollingHand, places: ReadonlyArray<readonly [number, number]>, down = true): number {
  let t = 0;
  for (const at of places) {
    hand.aim(at, down);
    for (let i = 0; i < 600; i++) {
      const [x, y] = hand.tool.at;
      if (Math.hypot(x - at[0], y - at[1]) < 0.05 || hand.done) break;
      hand.tick(1 / 60);
      t += 1 / 60;
    }
  }
  return t;
}
/** To and fro over all of it, lane by lane, so many times. */
const lanes = (times: number, ys = [5, 13, 21]): Array<[number, number]> => ys.flatMap((y) => Array.from({ length: times }, (_, i): Array<[number, number]> => (i % 2 ? [[WIDE + 1, y], [-1, y]] : [[-1, y], [WIDE + 1, y]])).flat());

describe('the roll', () => {
  it('gets plates flat in a dozen seconds or so, wherever they are thicker', () => {
    const metal = newPlates();
    const [least, most] = [Math.min(...metal.thick), Math.max(...metal.thick)];
    expect([least >= 0.3, least < 0.45, most > 0.85, most <= 1]).toEqual([true, true, true, true]);
    const hand = createRolling(0, metal, 1);
    expect([hand.done, hand.part]).toEqual([false, 0]);
    const took = follow(hand, lanes(2));
    expect([hand.done, hand.flaws, hand.part > 0.98, took > 4, took < 16]).toEqual([true, 0, true, true, true]);
    expect(Math.max(...metal.thick)).toBeLessThanOrEqual(RIGHT + 1e-6);
  });
  it('makes it too thin where it goes over and over, which is welded up', () => {
    const hand = createRolling(0, newPlates(), 1);
    follow(hand, lanes(9, [13]));
    expect(hand.flaws).toBeGreaterThan(20);
    follow(hand, lanes(2, [5, 21]));
    expect(hand.done).toBe(false);
    hand.weld();
    expect(hand.flaws).toBe(0);
    follow(hand, lanes(1));
    expect(hand.done).toBe(true);
  });
  it('hardly does that in the hands of who is good at it', () => {
    const flaws = [0, 60, 100].map((level) => {
      const hand = createRolling(0, newPlates(), slipOf(level, new Set()));
      follow(hand, lanes(8, [13]));
      return hand.flaws;
    });
    expect([flaws[0] > flaws[1], flaws[2]]).toEqual([true, 0]);
  });
  it('does nothing in the air, or while it stands still, or goes sideways', () => {
    const hand = createRolling(0, newPlates(), 1);
    follow(hand, lanes(2), false);
    expect(hand.part).toBe(0);
    follow(hand, [[20, 13]], false);
    hand.aim([20, 13], true);
    for (let i = 0; i < 100; i++) hand.tick(1 / 60);
    follow(hand, [[20, 2], [20, 24], [20, 2]]);
    expect([hand.part, hand.tool.cuts]).toEqual([0, 0]);
    hand.aim(null, false);
    hand.tick(1);
  });
});

describe('the shear', () => {
  it('finds each of the marks, and is through all of them in the end', () => {
    const hand = createRolling(1, rolledTo(1), 1);
    follow(hand, [[4, 0]], false);
    follow(hand, [[4, 10]]);
    expect(hand.part).toBe(0);
    for (const [i, mark] of MARKS.entries()) {
      follow(hand, [[mark + 2, -1]], false);
      follow(hand, [[mark + 2, HIGH / 2]]);
      expect(hand.tool.at[0]).toBeCloseTo(mark);
      follow(hand, [[mark + 2, HIGH + 1]]);
      expect([hand.part, hand.flaws]).toEqual([expect.closeTo((i + 1) / MARKS.length), 0]);
    }
    expect(hand.done).toBe(true);
    hand.weld();
  });
});

describe('the metal as text', () => {
  it('is read as it was written, and short enough to be kept', () => {
    const hand = createRolling(0, newPlates(), 1);
    follow(hand, lanes(1, [9]));
    const text = hand.metal();
    const read = readRolled(text, 0);
    expect(text.length).toBeLessThan(2000);
    expect(rolledText(read, 0)).toBe(text);
    hand.rolled.thick.forEach((one, cell) => { if (Math.abs(one - read.thick[cell]) > 0.03) throw new Error(`cell ${cell}`); });
    const cut = createRolling(1, rolledTo(1), 1);
    follow(cut, [[14, -1]], false);
    follow(cut, [[14, 12]]);
    expect(rolledText(readRolled(cut.metal(), 1), 1)).toBe(cut.metal());
    expect(readRolled(cut.metal(), 1).cut[0].reduce((n, one) => n + one, 0)).toBeGreaterThan(10);
  });
  it('is as before that step where it makes no sense', () => {
    for (const text of ['', 'r', 'x'.repeat(CELLS + 1), `r${'!'.repeat(CELLS)}`, 'c01']) {
      expect(rolledText(readRolled(text, 0), 0)).toBe(rolledText(newPlates(), 0));
      expect(rolledText(readRolled(text, 1), 1)).toBe(rolledText(rolledTo(1), 1));
    }
    expect([ROLLING.length, rolledTo(2).cut.every((mark) => mark.every((one) => one === 1)), TOO_THIN < 0]).toEqual([2, true, true]);
  });
});
