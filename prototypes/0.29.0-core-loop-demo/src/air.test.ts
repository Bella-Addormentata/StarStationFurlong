/**
 * 🫧 How many players a module's air is enough for, and what it says of it
 * (air.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  PLAYERS_COUNT_MS, PLAYERS_TOLD_EVERY_MS, SERVED_W, STRAIN_W, airNews, builtInAir, cleanAir, playersSaid, playersToTell,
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
  it('what it comes with, by its size', () => {
    expect(airNews(DIMS, ['armchair-left', 'wall-computer'], 0, 0)).toEqual({ builtIn: 2, oxygen: 0, scrubs: 0, plants: 0, players: 0 });
    expect(airNews({ cols: 2, rows: 5 }, [], 0, 0)).toEqual({ builtIn: 5, oxygen: 0, scrubs: 0, plants: 0, players: 0 });
  });

  it('how many are there', () => {
    expect(airNews(DIMS, [], 0, 1)).toEqual({ builtIn: 2, oxygen: 0, scrubs: 0, plants: 0, players: 1 });
    expect(airNews(DIMS, ['armchair-left'], 0, 5)).toEqual({ builtIn: 2, oxygen: 0, scrubs: 0, plants: 0, players: 5 });
  });

  it('and what its machines give, each its own half', () => {
    expect(airNews(DIMS, ['electrolysis-machine'], 0, 0)).toEqual({ builtIn: 2, oxygen: 4, scrubs: 0, plants: 0, players: 0 });
    expect(airNews(DIMS, ['air-scrubber'], 0, 1)).toEqual({ builtIn: 2, oxygen: 0, scrubs: 4, plants: 0, players: 1 });
    expect(airNews(DIMS, [...PAIR, ...PAIR, 'sofa-back'], 0, 4)).toEqual({ builtIn: 2, oxygen: 8, scrubs: 8, plants: 0, players: 4 });
  });

  it('the plants of each rack that has water give both halves for one more, on top of those', () => {
    expect(airNews(DIMS, ['plant-rack', 'plant-rack', 'air-scrubber'], 0, 0)).toMatchObject({ oxygen: 0, scrubs: 4, plants: 0 });
    expect(airNews(DIMS, ['plant-rack', 'plant-rack', 'air-scrubber'], 2, 0)).toMatchObject({ oxygen: 2, scrubs: 6, plants: 2 });
  });

  it('a kind only a newer game knows gives none', () => {
    expect(airNews(DIMS, ['warp-core' as FurnitureKind, 'constructor' as FurnitureKind], 0, 0)).toMatchObject({ oxygen: 0, scrubs: 0 });
  });

  it('is read back as written, and nonsense is nothing', () => {
    const good = { builtIn: 2, oxygen: 4, scrubs: 2, plants: 2, players: 3 };
    expect(cleanAir({ ...good, more: 'x' })).toEqual(good);
    for (const part of Object.keys(good)) for (const bad of [-1, 1.5, '4', Infinity, 1e9]) expect(cleanAir({ ...good, [part]: bad })).toBeUndefined();
    for (const part of ['builtIn', 'oxygen', 'scrubs', 'players']) expect(cleanAir({ ...good, [part]: undefined })).toBeUndefined();
    // (Its plants' part of either half is more than all of that.)
    for (const part of ['oxygen', 'scrubs']) expect(cleanAir({ ...good, [part]: 1 })).toBeUndefined();
    // A game from before there were plants says nothing of any.
    expect(cleanAir({ ...good, plants: undefined })).toEqual({ ...good, plants: 0 });
    for (const v of [undefined, null, 'x', {}]) expect(cleanAir(v)).toBeUndefined();
  });
});

describe('the word on who is there', () => {
  const now = 1e12;
  const five = { builtIn: 2, oxygen: 0, scrubs: 0, plants: 0, players: 5 };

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
