/**
 * 🌱 How far the plants of a rack have grown, and what picking them and CO₂ do to that
 * (plants.ts).
 */
import { describe, expect, it } from 'vitest';
import { SHELVES, grownBy, growthWords, hoursLeft, pickedAt, ripeOf, withCo2, type Sown } from './plants';

const HOUR = 3_600_000;
const sown = 1e12;
const [tomatoes, basil, lettuce] = SHELVES;
/** All three, sown so many hours before `sown`. */
const all = (tomatoesFor: number, basilFor: number, lettuceFor: number): Sown =>
  ({ tomatoes: sown - tomatoesFor * HOUR, basil: sown - basilFor * HOUR, lettuce: sown - lettuceFor * HOUR });
const ripeIn = (of: Sown): number[] => SHELVES.map((crop) => hoursLeft(crop, of[crop.name]!, sown));

describe('the plants', () => {
  it('grow by the clock, each kind in its own time, and stay ripe however long nobody comes', () => {
    expect([0, 2, 4, 5, 24, 1e6].map((hours) => grownBy(lettuce, sown, sown + hours * HOUR))).toEqual([0, 0.5, 1, 1, 1, 1]);
    expect(grownBy(basil, sown, sown + 5 * HOUR)).toBe(0.5);
    expect(grownBy(tomatoes, sown, sown + 5 * HOUR)).toBeCloseTo(5 / 24, 9);
  });

  it('are just sown for one whose clock is behind', () => {
    expect(grownBy(lettuce, sown, sown - HOUR)).toBe(0);
  });

  it.each([
    [0, 'ripe in 24 h'], [0.5, 'ripe in 24 h'], [22.9, 'ripe in 2 h'], [23, 'ripe in 1 h'], [23.5, 'ripe in 30 min'], [23.999, 'ripe in 1 min'], [24, 'ripe'], [900, 'ripe'],
  ])('after %d hours tomatoes are %s', (hours, says) => {
    expect(growthWords(tomatoes, sown, sown + hours * HOUR)).toBe(says);
  });
});

describe('picking', () => {
  it('is for what is ripe', () => {
    expect(ripeOf(all(23.9, 10, 4), sown)).toEqual([basil, lettuce]);
    expect(ripeOf({ basil: sown - 11 * HOUR }, sown)).toEqual([basil]);
    expect(ripeOf({}, sown)).toEqual([]);
  });

  it('leaves the tomato plants standing and the stems of the basil, and lettuce starts again', () => {
    expect(SHELVES.map((crop) => grownBy(crop, pickedAt(crop, sown), sown))).toEqual([expect.closeTo(0.6, 9), expect.closeTo(0.3, 9), 0]);
    expect(SHELVES.map((crop) => growthWords(crop, pickedAt(crop, sown), sown))).toEqual(['ripe in 10 h', 'ripe in 7 h', 'ripe in 4 h']);
  });
});

describe('with CO₂', () => {
  it('all that still grows is an hour ahead for each, until the next is ripe', () => {
    const fed = withCo2(all(3, 3, 3), 40, sown)!;
    expect([fed.units, ripeIn(fed.sown)]).toEqual([1, [20, 6, 0]]);
    const half = withCo2(all(3, 3.5, 4), 40, sown)!;
    expect(half).toEqual({ units: 7, sown: { tomatoes: sown - 10 * HOUR, basil: sown - 10.5 * HOUR } });
    expect(ripeOf(half.sown, sown)).toEqual([basil]);
  });

  it('it takes what there is, and nothing where there is none or nothing grows', () => {
    expect(withCo2(all(0, 0, 0), 3, sown)).toMatchObject({ units: 3 });
    expect(ripeIn(withCo2(all(0, 0, 0), 3, sown)!.sown)).toEqual([21, 7, 1]);
    expect(withCo2(all(0, 0, 0), 0, sown)).toBeNull();
    expect(withCo2(all(24, 10, 4), 3, sown)).toBeNull();
    expect(withCo2({}, 3, sown)).toBeNull();
  });

  it('sown by a clock that is ahead, they are as far as with one that is right', () => {
    expect(withCo2({ lettuce: sown + 5 * HOUR }, 1, sown)).toEqual({ units: 1, sown: { lettuce: sown - HOUR } });
  });
});
