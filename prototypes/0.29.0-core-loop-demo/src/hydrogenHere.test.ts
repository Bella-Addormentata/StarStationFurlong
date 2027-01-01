/**
 * 🔋 When a game puts a new word on the station's hydrogen in the atlas
 * (hydrogenHere.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { hydrogenToTell as Tell } from './hydrogenHere';
import type { GridHydrogen, GridPower } from './stationPower';

let tell: typeof Tell;
beforeEach(async () => {
  vi.resetModules();
  ({ hydrogenToTell: tell } = await import('./hydrogenHere'));
});

const NOW = 1_800_000_000_000;
const grid = (rate: number, over: Partial<GridHydrogen> = {}): GridPower => ({
  modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0,
  hydrogen: { rooms: ['a'], held: 5000, hold: 10_000, gives: 0, most: 0, takes: 0, rate, tanks: [{ roomId: 'a', hold: 10_000, word: { held: 5000, hold: 10_000, rate: 0, at: NOW - 1000 } }], ...over },
});

it('nothing where there is no hydrogen, or nothing new to say', () => {
  expect(tell(null, NOW, 0)).toBeNull();
  expect(tell({ ...grid(0), hydrogen: undefined }, NOW, 0)).toBeNull();
  expect(tell(grid(0), NOW, 0)).toBeNull();
});

it('a change is told at once, the next one no sooner than ten seconds later', () => {
  expect(tell(grid(2000), NOW, 0)).toEqual({ a: { hydrogen: { held: 5000, hold: 10_000, rate: 2000, at: NOW } } });
  expect(tell(grid(-3000), NOW, 9_000)).toBeNull();
  expect(tell(grid(-3000), NOW, 10_000)).toMatchObject({ a: { hydrogen: { rate: -3000 } } });
});

it('the tanks across a dock are told of too, also from a ship that has none', () => {
  const { hydrogen } = grid(1500);
  const across = { ...hydrogen!, tanks: [{ roomId: 'b', hold: 10_000, word: { held: 5000, hold: 10_000, rate: 2000, at: NOW } }] };
  expect(tell({ ...grid(0), hydrogen: undefined, docked: [across] }, NOW, 0)).toEqual({ b: { hydrogen: { held: 5000, hold: 10_000, rate: 1500, at: NOW + 1 } } });
  expect(tell({ ...grid(2000), docked: [across] }, NOW, 10_000)).toMatchObject({ a: { hydrogen: { rate: 2000 } }, b: { hydrogen: { rate: 1500 } } });
});

it('two games that see it differently do not go on correcting each other', () => {
  expect(tell(grid(2000), NOW, 0)).not.toBeNull();
  for (let s = 3; s < 300; s += 3) expect(tell(grid(2000), NOW, s * 1000)).toBeNull();
  expect(tell(grid(2000), NOW, 300_000)).not.toBeNull();
});
