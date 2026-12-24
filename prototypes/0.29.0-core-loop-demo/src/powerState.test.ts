/**
 * ⚡ When the lights go down, and when they come back (powerState.ts).
 */
import { beforeEach, expect, it } from 'vitest';
import { LAST_ROUND_MS, SHORT_FOR_MS, gridHere, lastRounds, lowPower, setGridHere } from './powerState';
import type { GridPower } from './stationPower';

const grid = (short: number): GridPower => ({ modules: [], use: 10, make: 10 - short, shore: [], comes: 0, short });

beforeEach(() => setGridHere(null));

it('nothing is known at first, and nobody sits in the dark for it', () => {
  expect(gridHere()).toBeNull();
  expect(lowPower()).toBe(false);
});

it('a shortage counts once it has lasted, however often it is worked out', () => {
  for (let at = 0; at < SHORT_FOR_MS; at += 1000) {
    setGridHere(grid(5), at);
    expect(lowPower(at)).toBe(false);
  }
  setGridHere(grid(2), SHORT_FOR_MS);
  expect(lowPower(SHORT_FOR_MS)).toBe(true);
});

it('enough counts at once, and the next shortage starts anew', () => {
  setGridHere(grid(5), 0);
  setGridHere(grid(0), 5000);
  expect(lowPower(5000)).toBe(false);
  setGridHere(grid(5), 6000);
  expect(lowPower(6000 + SHORT_FOR_MS - 1)).toBe(false);
  expect(lowPower(6000 + SHORT_FOR_MS)).toBe(true);
});

it('a round that is on goes on for two minutes at most, however often anyone looks', () => {
  expect(lastRounds(0)).toBe(false);
  setGridHere(grid(5), 0);
  expect(lastRounds(SHORT_FOR_MS - 1)).toBe(false);
  expect(lastRounds(SHORT_FOR_MS)).toBe(true);
  expect(lastRounds(SHORT_FOR_MS + LAST_ROUND_MS - 1)).toBe(true);
  expect(lastRounds(SHORT_FOR_MS + LAST_ROUND_MS)).toBe(false);
  // The next shortage has last rounds of its own.
  setGridHere(grid(0), 200_000);
  expect(lastRounds(200_000)).toBe(false);
  setGridHere(grid(5), 300_000);
  expect(lastRounds(300_000 + SHORT_FOR_MS)).toBe(true);
});

it('leaving the room leaves its shortage there', () => {
  setGridHere(grid(5), 0);
  setGridHere(null, 5000);
  expect(lowPower(9000)).toBe(false);
});
