/**
 * 🌱 How far the plants of a rack have grown (plants.ts).
 */
import { describe, expect, it } from 'vitest';
import { SHELVES, grownBy, growthWords } from './plants';

const HOUR = 3_600_000;
const sown = 1e12;
const [tomatoes, basil, lettuce] = SHELVES;

describe('the plants', () => {
  it('grow by the clock, each kind in its own time, and stay grown however long nobody comes', () => {
    expect([0, 2, 4, 5, 24, 1e6].map((hours) => grownBy(lettuce, sown, sown + hours * HOUR))).toEqual([0, 0.5, 1, 1, 1, 1]);
    expect([basil, tomatoes].map((crop) => grownBy(crop, sown, sown + 5 * HOUR))).toEqual([0.5, 5 / 24]);
  });

  it('are just sown for one whose clock is behind', () => {
    expect(grownBy(lettuce, sown, sown - HOUR)).toBe(0);
  });

  it.each([
    [0, 'grown in 24 h'], [0.5, 'grown in 24 h'], [22.9, 'grown in 2 h'], [23, 'grown in 1 h'], [23.5, 'grown in 30 min'], [23.999, 'grown in 1 min'], [24, 'grown'], [900, 'grown'],
  ])('after %d hours tomatoes are %s', (hours, says) => {
    expect(growthWords(tomatoes, sown, sown + hours * HOUR)).toBe(says);
  });
});
