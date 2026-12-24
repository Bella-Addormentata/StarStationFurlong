/**
 * 🫧 How many players a module's air is enough for, and what it says of it
 * (air.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  CROWD_COUNTS_MS, CROWD_TOLD_EVERY_MS, SERVED_W, STRAIN_W, airNews, builtInAir, cleanAir, crowdCounts, crowdToTell,
} from './air';
import type { FurnitureKind } from './furniture';

const DIMS = { cols: 2, rows: 2 };
const PAIR: FurnitureKind[] = ['electrolysis-machine', 'air-scrubber'];

it('a standard module comes with air for two, a smaller one too, and a bigger one with more', () => {
  expect([[1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [2, 5], [5, 5]].map(([cols, rows]) => builtInAir({ cols, rows }))).toEqual([2, 2, 2, 3, 4, 5, 12]);
});

it('a player the machines serve costs less than one that nothing makes air for', () => {
  expect(SERVED_W).toBeLessThan(STRAIN_W);
});

describe('what a module says of its air', () => {
  it('nothing, while it has no machines and no more players than it has air for', () => {
    expect(airNews(DIMS, ['armchair-left', 'wall-computer'], 2)).toBeUndefined();
  });

  it('how many are there past that', () => {
    expect(airNews(DIMS, [], 5)).toEqual({ oxygen: 0, scrubs: 0, extra: 3 });
    expect(airNews({ cols: 5, rows: 5 }, [], 12)).toBeUndefined();
  });

  it('and what its machines give, each its own half', () => {
    expect(airNews(DIMS, ['electrolysis-machine'], 1)).toEqual({ oxygen: 4, scrubs: 0, extra: 0 });
    expect(airNews(DIMS, ['air-scrubber'], 1)).toEqual({ oxygen: 0, scrubs: 4, extra: 0 });
    expect(airNews(DIMS, [...PAIR, ...PAIR, 'sofa-back'], 4)).toEqual({ oxygen: 8, scrubs: 8, extra: 2 });
  });

  it('a kind only a newer game knows gives none', () => {
    expect(airNews(DIMS, ['warp-core' as FurnitureKind, 'constructor' as FurnitureKind], 1)).toBeUndefined();
  });

  it('is read back as written, and nonsense is nothing', () => {
    expect(cleanAir({ oxygen: 4, scrubs: 0, extra: 3, more: 'x' })).toEqual({ oxygen: 4, scrubs: 0, extra: 3 });
    for (const v of [
      undefined, null, 'x', {}, { oxygen: 4, scrubs: 4 }, { oxygen: -1, scrubs: 0, extra: 0 }, { oxygen: 1.5, scrubs: 0, extra: 0 },
      { oxygen: 0, scrubs: '4', extra: 0 }, { oxygen: 0, scrubs: 0, extra: Infinity }, { oxygen: 0, scrubs: 0, extra: 1e9 },
    ]) expect(cleanAir(v)).toBeUndefined();
  });
});

describe('the word on a crowd', () => {
  it('counts for ten minutes, also one dated ahead by a wrong clock, and no longer', () => {
    const now = 1e12;
    for (const ago of [0, CROWD_COUNTS_MS - 1, 1 - CROWD_COUNTS_MS]) expect(crowdCounts(now - ago, now)).toBe(true);
    for (const ago of [CROWD_COUNTS_MS, -CROWD_COUNTS_MS]) expect(crowdCounts(now - ago, now)).toBe(false);
    expect(crowdCounts(undefined, now)).toBe(false);
  });

  it('is given again well before that', () => {
    const now = 1e12;
    expect(crowdToTell(now - 1000, now)).toBe(false);
    expect(crowdToTell(now - CROWD_TOLD_EVERY_MS, now)).toBe(true);
    // Two of them may be missed.
    expect(2 * CROWD_TOLD_EVERY_MS).toBeLessThan(CROWD_COUNTS_MS);
  });
});
