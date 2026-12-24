/**
 * 🖥🎡 The list of a wheel's last numbers (rouletteNumbers.ts): what a page
 * shows of it with its own rounds laid over, and when the room's lacks
 * something. How the pages of a room keep it is in rouletteNumbersTable.test.ts.
 */

import { describe, expect, it } from 'vitest';
import {
  asKeptNumbers, listLacks, NUMBERS_KEPT, NUMBERS_TURN_MS, numbersOf, numbersSeen, numbersTurn,
} from './rouletteNumbers';
import type { KeptNumbers, WheelRounds } from './rouletteNumbers';

/** The page's own rounds: `known` as [round, pocket]. */
const wheel = (known: [number, number][], from: number, upTo: number, inc = 'c1'): WheelRounds =>
  ({ inc, known: new Map(known), from, upTo });
const kept = (n: [number, number][], old?: number[], inc = 'c1'): KeptNumbers => ({ inc, n, ...(old ? { old } : {}) });

describe('the numbers a page shows', () => {
  it('are its own rounds\' first, and the list\'s for the rounds the room has no records of any more', () => {
    const list = kept([[5, 12], [4, 0], [3, 31]]);
    // Its records go back to round 4: that one is another number than the list says (a rewrite), 5 the same.
    const seen = numbersSeen(list, wheel([[4, 17], [5, 12], [6, 8]], 3, 6));
    expect(seen).toEqual(kept([[6, 8], [5, 12], [4, 17], [3, 31]]));
    expect(numbersOf(seen)).toEqual([8, 12, 17, 31]);
    expect(listLacks(list, seen, 6)).toBe(true);
  });

  it('leave out a round whose ball rolls yet, whoever tells of it', () => {
    const list = kept([[6, 8], [5, 12]]); // another page's ball lay still first
    const w = wheel([[5, 12], [6, 8]], 4, 5);
    const seen = numbersSeen(list, w);
    expect(numbersOf(seen)).toEqual([12]);
    // …and the list, ahead of this page, lacks nothing.
    expect(listLacks(list, seen, w.upTo)).toBe(false);
  });

  it('drop a round of the page\'s own records that has no number: undone, or void', () => {
    const list = kept([[7, 3], [6, 8], [5, 12]]);
    const w = wheel([[5, 12], [7, 3]], 4, 7);
    const seen = numbersSeen(list, w);
    expect(seen).toEqual(kept([[7, 3], [5, 12]]));
    expect(listLacks(list, seen, w.upTo)).toBe(true);
    // Also the only one there was.
    const none = numbersSeen(kept([[7, 3]]), wheel([], 0, 7));
    expect(none).toEqual(kept([]));
    expect(listLacks(kept([[7, 3]]), none, 7)).toBe(true);
    expect(listLacks(kept([]), none, 7)).toBe(false);
  });

  it('go on across a change of hands, whose rounds count from 1 again', () => {
    const owners = kept([[41, 9], [40, 22]], [7, 7]);
    // Nothing of the new game's yet: the old numbers show, and nothing is owed.
    const before = wheel([], 0, 0, 'c2');
    expect(numbersOf(numbersSeen(owners, before))).toEqual([9, 22, 7, 7]);
    expect(listLacks(owners, numbersSeen(owners, before), before.upTo)).toBe(false);
    const first = wheel([[1, 30]], 0, 1, 'c2');
    const seen = numbersSeen(owners, first);
    expect(seen).toEqual(kept([[1, 30]], [9, 22, 7, 7], 'c2'));
    expect(listLacks(owners, seen, first.upTo)).toBe(true);
    // One that fell last and isn't in the list yet goes over with them, and one undone since does not.
    for (const mine of [kept([[42, 14], [41, 9], [40, 22]], [7, 7]), kept([[40, 22]], [7, 7])]) {
      expect(listLacks(owners, numbersSeen(mine, before), before.upTo)).toBe(true);
    }
    // The next one goes on from there.
    expect(numbersOf(numbersSeen(seen, wheel([[1, 30], [2, 0]], 0, 2, 'c2')))).toEqual([0, 30, 9, 22, 7, 7]);
  });

  it(`are the last ${NUMBERS_KEPT}, the older game's giving way first`, () => {
    const many = Array.from({ length: 9 }, (_, i): [number, number] => [9 - i, i]);
    const seen = numbersSeen(kept(many, [36, 35, 34]), wheel([[10, 20], [11, 21]], 9, 11));
    expect(numbersOf(seen)).toEqual([21, 20, 0, 1, 2, 3, 4, 5, 6, 7, 8, 36]);
    const more = numbersSeen(seen, wheel([[12, 22], [13, 23], [14, 24]], 11, 14));
    expect(more.old).toBeUndefined();
    expect(numbersOf(more)).toEqual([24, 23, 22, 21, 20, 0, 1, 2, 3, 4, 5, 6]);
    expect(asKeptNumbers(more)).toBe(more);
  });

  it('start a list where there is none', () => {
    const w = wheel([[1, 0]], 0, 1);
    expect(numbersOf(null)).toEqual([]);
    expect(listLacks(null, numbersSeen(null, wheel([], 0, 0)), 0)).toBe(false);
    expect(numbersSeen(null, w)).toEqual(kept([[1, 0]]));
    expect(listLacks(null, numbersSeen(null, w), w.upTo)).toBe(true);
    // …and leave alone one that has it all.
    expect(listLacks(kept([[1, 0]]), numbersSeen(kept([[1, 0]]), w), w.upTo)).toBe(false);
  });
});

describe('the list as anyone in the room can write it', () => {
  it('is read only when it is sound', () => {
    for (const ok of [kept([]), kept([[1, 0]]), kept([[9, 36], [4, 0]], [1, 2, 3])]) expect(asKeptNumbers(ok)).toBe(ok);
    const long = Array.from({ length: NUMBERS_KEPT + 1 }, (_, i) => [NUMBERS_KEPT + 1 - i, 1]);
    for (const junk of [
      undefined, null, 7, 'x', [], {}, { inc: 'c1' }, { n: [] }, { inc: 5, n: [] }, { inc: 'c'.repeat(129), n: [] }, { inc: 'c1', n: 'no' },
      { inc: 'c1', n: [7] }, { inc: 'c1', n: [[1]] }, { inc: 'c1', n: [[1, 2, 3]] }, { inc: 'c1', n: [[0, 5]] }, { inc: 'c1', n: [[1.5, 5]] },
      { inc: 'c1', n: [[1, 37]] }, { inc: 'c1', n: [[1, -1]] }, { inc: 'c1', n: [[1, '7']] }, { inc: 'c1', n: [[1, 2.5]] },
      { inc: 'c1', n: [[1, 5], [2, 6]] }, { inc: 'c1', n: [[2, 5], [2, 6]] }, { inc: 'c1', n: long },
      { inc: 'c1', n: [], old: 5 }, { inc: 'c1', n: [], old: [37] }, { inc: 'c1', n: [], old: new Array(NUMBERS_KEPT + 1).fill(1) },
    ]) expect(asKeptNumbers(junk), JSON.stringify(junk)).toBeNull();
  });
});

describe('the turn a page takes to add a number', () => {
  it('is the same each time, inside the time for them all, and spread over it', () => {
    const turns = Array.from({ length: 200 }, (_, i) => numbersTurn(`player-${i}`, 'c1', 7));
    expect(turns).toEqual(Array.from({ length: 200 }, (_, i) => numbersTurn(`player-${i}`, 'c1', 7)));
    for (const t of turns) {
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(NUMBERS_TURN_MS);
    }
    for (const part of [0, 1, 2, 3]) {
      const from = (part * NUMBERS_TURN_MS) / 4;
      expect(turns.filter((t) => t >= from && t < from + NUMBERS_TURN_MS / 4).length).toBeGreaterThan(25);
    }
    // Another player goes first at another round.
    const first = (r: number): number => [0, 1, 2, 3].sort((x, y) => numbersTurn(`p${x}`, 'c1', r) - numbersTurn(`p${y}`, 'c1', r))[0];
    expect(new Set(Array.from({ length: 40 }, (_, r) => first(r + 1))).size).toBe(4);
  });
});
