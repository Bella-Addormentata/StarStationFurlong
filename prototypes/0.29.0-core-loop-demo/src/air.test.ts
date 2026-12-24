/**
 * 🫧 How many players a module's air is enough for, and what it says of it
 * (air.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  PLAYERS_COUNT_MS, PLAYERS_TOLD_EVERY_MS, SERVED_W, STRAIN_W, airNews, builtInAir, cleanAir, playersSaid, playersToTell,
} from './air';
import type { FurnitureKind } from './furniture';

const PAIR: FurnitureKind[] = ['electrolysis-machine', 'air-scrubber'];

it('a standard module comes with air for two, a smaller one too, and a bigger one with more', () => {
  expect([[1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [2, 5], [5, 5]].map(([cols, rows]) => builtInAir({ cols, rows }))).toEqual([2, 2, 2, 3, 4, 5, 12]);
});

it('a player the machines serve costs less than one that nothing makes air for', () => {
  expect(SERVED_W).toBeLessThan(STRAIN_W);
});

describe('what a module says of its air', () => {
  it('nothing, while it has no machines and nobody in it', () => {
    expect(airNews(['armchair-left', 'wall-computer'], 0)).toBeUndefined();
  });

  it('how many are there', () => {
    expect(airNews([], 1)).toEqual({ oxygen: 0, scrubs: 0, players: 1 });
    expect(airNews(['armchair-left'], 5)).toEqual({ oxygen: 0, scrubs: 0, players: 5 });
  });

  it('and what its machines give, each its own half', () => {
    expect(airNews(['electrolysis-machine'], 0)).toEqual({ oxygen: 4, scrubs: 0, players: 0 });
    expect(airNews(['air-scrubber'], 1)).toEqual({ oxygen: 0, scrubs: 4, players: 1 });
    expect(airNews([...PAIR, ...PAIR, 'sofa-back'], 4)).toEqual({ oxygen: 8, scrubs: 8, players: 4 });
  });

  it('a kind only a newer game knows gives none', () => {
    expect(airNews(['warp-core' as FurnitureKind, 'constructor' as FurnitureKind], 0)).toBeUndefined();
  });

  it('is read back as written, and nonsense is nothing', () => {
    expect(cleanAir({ oxygen: 4, scrubs: 0, players: 3, more: 'x' })).toEqual({ oxygen: 4, scrubs: 0, players: 3 });
    for (const v of [
      undefined, null, 'x', {}, { oxygen: 4, scrubs: 4 }, { oxygen: -1, scrubs: 0, players: 0 }, { oxygen: 1.5, scrubs: 0, players: 0 },
      { oxygen: 0, scrubs: '4', players: 0 }, { oxygen: 0, scrubs: 0, players: Infinity }, { oxygen: 0, scrubs: 0, players: 1e9 },
    ]) expect(cleanAir(v)).toBeUndefined();
  });
});

describe('the word on who is there', () => {
  const now = 1e12;
  const five = { oxygen: 0, scrubs: 0, players: 5 };

  it('counts for ten minutes, also one dated ahead by a wrong clock, and no longer', () => {
    for (const ago of [0, PLAYERS_COUNT_MS - 1, 1 - PLAYERS_COUNT_MS]) expect(playersSaid({ air: five, at: now - ago }, now)).toBe(5);
    for (const ago of [PLAYERS_COUNT_MS, -PLAYERS_COUNT_MS]) expect(playersSaid({ air: five, at: now - ago }, now)).toBe(0);
    for (const none of [undefined, {}, { at: now }, { air: five }]) expect(playersSaid(none, now)).toBe(0);
  });

  it('is given again well before that', () => {
    expect(playersToTell(now - 1000, now)).toBe(false);
    expect(playersToTell(now - PLAYERS_TOLD_EVERY_MS, now)).toBe(true);
    // Two of them may be missed.
    expect(2 * PLAYERS_TOLD_EVERY_MS).toBeLessThan(PLAYERS_COUNT_MS);
  });
});
