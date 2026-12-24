/**
 * 🖥🎡 The list of a wheel's last numbers (rouletteNumbers.ts): what a page
 * makes of it with its own rounds laid over, how two lists become one, and
 * when the room's lacks something. How the pages of a room keep it is in
 * rouletteNumbersTable.test.ts.
 */

import { describe, expect, it } from 'vitest';
import {
  asKeptNumbers, listDue, listLacks, merged, NUMBERS_KEPT, NUMBERS_TURN_MS, numbersOf, numbersSeen, numbersTurn, withRounds,
} from './rouletteNumbers';
import type { KeptNumbers, WheelRounds } from './rouletteNumbers';

type Rounds = [round: number, pocket: number][];

/** The numbers that fell in one incarnation: c0's before c1's before c2's. */
const c0 = (...n: Rounds) => ({ inc: 'c0', nth: 0, n });
const c1 = (...n: Rounds) => ({ inc: 'c1', nth: 2, n });
const c2 = (...n: Rounds) => ({ inc: 'c2', nth: 3, n });
/** A FAIR ONLY game's, which fell between c0's and c1's: it ended without a
 *  removal, so c1 has no more of them before it. */
const fair = (...n: Rounds) => ({ inc: `p${'5'.repeat(24)}`, nth: 2, n });
/** The page's own rounds of an incarnation (c1's): `known` as [round, pocket]. */
const wheel = (known: Rounds, from: number, upTo: number, { inc, nth } = c1()): WheelRounds =>
  ({ inc, nth, known: new Map(known), from, upTo });
/** `count` rounds of one incarnation, the newest first, each with a pocket of its own. */
const many = (count: number, newest = count): Rounds => Array.from({ length: count }, (_, i) => [newest - i, i]);

/** What a page makes of the room's list with its own rounds (and with what it
 *  knew before): what shows, what the list should say, whether it lacks that. */
function page(kept: KeptNumbers | null, w: WheelRounds | null, before: KeptNumbers = []) {
  const base = merged(kept, before);
  const all = w ? withRounds(base, w) : base;
  const list = listDue(all, w);
  return { all, list, seen: numbersSeen(all, w), lacks: listLacks(kept, list, w) };
}

describe('the numbers a page shows', () => {
  it('are its own rounds\' first, and the list\'s for the rounds the room has no records of any more', () => {
    // Its records go back to round 5, the same number as the list says; of 4 it still knows another than the list (a rewrite).
    const { list, seen, lacks } = page([c1([5, 12], [4, 0], [3, 31])], wheel([[4, 17], [5, 12], [6, 8]], 4, 6));
    expect(seen).toEqual([8, 12, 17, 31]);
    expect(list).toEqual([c1([6, 8], [5, 12], [4, 17], [3, 31])]);
    expect(lacks).toBe(true);
  });

  it('leave out a round whose ball rolls yet, whoever tells of it', () => {
    const w = wheel([[5, 12], [6, 8]], 4, 5);
    expect(page(null, w)).toMatchObject({ seen: [12], list: [c1([5, 12])], lacks: true });
    // Where another page's ball lay still first the list, ahead of this page, lacks nothing: by as many rounds as it has room for, no more.
    expect(page([c1([6, 8], [5, 12])], w)).toMatchObject({ seen: [12], lacks: false });
    for (const [ahead, lacks] of [[NUMBERS_KEPT, false], [NUMBERS_KEPT + 1, true]] as const) {
      expect(page([c1([5 + ahead, 8])], w), `${ahead}`).toMatchObject({ seen: [12], lacks });
    }
  });

  it('drop a round of the page\'s own records that has no number: undone, or void', () => {
    const undone = page([c1([7, 3], [6, 8], [5, 12])], wheel([[5, 12], [7, 3]], 4, 7));
    expect(undone).toMatchObject({ seen: [3, 12], list: [c1([7, 3], [5, 12])], lacks: true });
    // Also the only one there was.
    expect(page([c1([7, 3])], wheel([], 0, 7))).toMatchObject({ seen: [], list: [], lacks: true });
    expect(page([], wheel([], 0, 7)).lacks).toBe(false);
  });

  it('go on across a change of hands, whose rounds count from 1 again', () => {
    const owners = [c1([41, 9], [40, 22]), c0([7, 7])];
    // Nothing of the new game's yet, nor a game up at all: the old numbers show, and nothing is owed.
    for (const w of [null, wheel([], 0, 0, c2())]) expect(page(owners, w)).toMatchObject({ seen: [9, 22, 7], list: owners, lacks: false });
    const first = page(owners, wheel([[1, 30]], 0, 1, c2()));
    expect(first).toMatchObject({ seen: [30, 9, 22, 7], list: [c2([1, 30]), ...owners], lacks: true });
    // One that fell last and isn't in the list yet goes over with them.
    const last = page(owners, wheel([[42, 14]], 41, 41)).all;
    const all = [c1([42, 14], [41, 9], [40, 22]), c0([7, 7])];
    for (const w of [null, wheel([], 0, 0, c2())]) expect(page(owners, w, last)).toMatchObject({ seen: [14, 9, 22, 7], list: all, lacks: true });
    // The next one goes on from there.
    expect(page(first.list, wheel([[1, 30], [2, 0]], 0, 2, c2())).seen).toEqual([0, 30, 9, 22, 7]);
  });

  it('are told apart when the list comes before word of the change of hands: none twice, none lost, and the list is left alone', () => {
    const kept = [c2([2, 4], [1, 20]), c1([3, 7], [2, 8]), c0([5, 1])];
    const early = page(kept, wheel([[3, 7]], 2, 3));
    expect(early).toMatchObject({ seen: [7, 8, 1], list: kept, lacks: false });
    // Once it has come, they show as they stand there, the one whose ball rolls here yet aside.
    expect(page(kept, wheel([[2, 4]], 1, 1, c2()), early.all).seen).toEqual([20, 7, 8, 1]);
    expect(page(kept, wheel([[2, 4]], 1, 2, c2()), early.all)).toMatchObject({ seen: [4, 20, 7, 8, 1], list: kept, lacks: false });
    // A list by a page that never heard of this one's game gets its numbers, in their place.
    expect(page([c2([2, 4], [1, 20]), c0([5, 1])], wheel([[3, 7]], 2, 3), [c1([3, 7], [2, 8])])).toMatchObject({ seen: [7, 8, 1], list: kept, lacks: true });
    // A wheel that goes on where it was hasn't changed hands: what says so gives way.
    expect(page(kept, wheel([[3, 7], [4, 30]], 2, 4)))
      .toMatchObject({ seen: [30, 7, 8, 1], list: [c1([4, 30], [3, 7], [2, 8]), c0([5, 1])], lacks: true });
  });

  it('go by the name of the game where two have as many removals before them', () => {
    const other = { ...c1([1, 6]), inc: 'other' };
    expect(page([other, c1([4, 9])], wheel([[5, 2]], 4, 5))).toMatchObject({ seen: [2, 9, 6], list: [c1([5, 2], [4, 9]), other] });
    // Of one game counted differently the higher count stands, whoever has it.
    const counted = (nth: number) => [{ ...c1([4, 9]), nth }];
    expect(page(counted(1), wheel([[4, 9]], 3, 4))).toMatchObject({ seen: [9], list: counted(2), lacks: true });
    expect(page(counted(3), wheel([[4, 9]], 3, 4))).toMatchObject({ seen: [9], list: counted(3), lacks: false });
    for (const [kept, before] of [[1, 3], [3, 1]]) expect(merged(counted(kept), counted(before))).toEqual(counted(3));
  });

  it('of a FAIR ONLY game come before those of the game after it, though as many removals do', () => {
    const list = [c2([1, 9]), c1([2, 4], [1, 20]), fair([3, 7], [2, 8]), c0([5, 1])];
    const [z, y, f, e] = list;
    const seen = [9, 4, 20, 7, 8, 1];
    // To a page that slept through all of the later one, too, whose own of the FAIR ONLY game it knew first.
    for (const before of [[], [y], [f, e], [f, y]]) {
      expect(page(list, wheel([[1, 9]], 0, 1, c2()), before)).toMatchObject({ seen, list, lacks: false });
      expect(page(list, null, before)).toMatchObject({ seen, list, lacks: false });
    }
    // Where such a page of an earlier version wrote them the other way round, they are put right.
    expect(page([z, f, y, e], wheel([[1, 9]], 0, 1, c2()))).toMatchObject({ seen, list, lacks: true });
    // In the later game its own come first; in the FAIR ONLY one the later one's have yet to come.
    expect(page([f, e], wheel([[2, 4], [1, 20]], 0, 2))).toMatchObject({ seen: [4, 20, 7, 8, 1], list: [y, f, e], lacks: true });
    expect(page([y, f, e], wheel([[3, 7]], 2, 3, fair()))).toMatchObject({ seen: [7, 8, 1], list: [y, f, e], lacks: false });
    // If that goes on, none came after it.
    expect(page([y, f, e], wheel([[3, 7], [4, 30]], 2, 4, fair())))
      .toMatchObject({ seen: [30, 7, 8, 1], list: [fair([4, 30], [3, 7], [2, 8]), e], lacks: true });
  });

  it(`are the last ${NUMBERS_KEPT}, the older game's giving way first`, () => {
    const mine = page([c1(...many(9)), c0([3, 36], [2, 35], [1, 34])], wheel([[10, 20], [11, 21]], 9, 11));
    expect(mine.seen).toEqual([21, 20, 0, 1, 2, 3, 4, 5, 6, 7, 8, 36]);
    const more = page(mine.list, wheel([[12, 22], [13, 23], [14, 24]], 11, 14), mine.all);
    expect(more.seen).toEqual([24, 23, 22, 21, 20, 0, 1, 2, 3, 4, 5, 6]);
    expect(more.list.map((part) => part.inc)).toEqual(['c1']);
    expect(numbersOf(more.list)).toEqual(more.seen);
    expect(asKeptNumbers(more.list)).toBe(more.list);
  });

  it('stay as many while the next ball rolls, in a game\'s first round too, though the list has let go of the oldest', () => {
    const full = [c1(...many(NUMBERS_KEPT))];
    const numbers = numbersOf(full);
    for (const [at, game] of [[NUMBERS_KEPT + 1, c1()], [1, c2()]] as const) {
      const rolls = page(full, wheel([[at, 30]], at - 1, at - 1, game));
      expect(rolls).toMatchObject({ seen: numbers, lacks: false });
      const lies = page(full, wheel([[at, 30]], at - 1, at, game), rolls.all);
      expect(lies.seen).toEqual([30, ...numbers.slice(0, -1)]);
      expect(page(lies.list, wheel([[at, 30]], at - 1, at - 1, game), rolls.all)).toMatchObject({ seen: numbers, lacks: false });
    }
  });

  it('start a list where there is none', () => {
    expect(numbersOf(null)).toEqual([]);
    expect(page(null, wheel([], 0, 0))).toMatchObject({ seen: [], lacks: false });
    expect(page(null, wheel([[1, 0]], 0, 1))).toMatchObject({ seen: [0], list: [c1([1, 0])], lacks: true });
    // …and leave alone one that has it all.
    expect(page([c1([1, 0])], wheel([[1, 0]], 0, 1)).lacks).toBe(false);
  });
});

describe('two lists as one', () => {
  it('have every number of both, each once and in its place; of a round in both the room\'s says it', () => {
    const both = [c2([2, 5], [1, 6]), c1([4, 9]), c0([8, 3])];
    expect(merged([c2([1, 6]), c0([8, 3])], both)).toEqual(both);
    expect(merged(both, [c2([1, 6]), c0([8, 3])])).toEqual(both);
    expect(merged([c1([4, 9], [2, 7])], [c1([3, 8], [1, 1])])).toEqual([c1([4, 9], [3, 8], [2, 7], [1, 1])]);
    expect(merged([c1([4, 9])], [c1([4, 10], [3, 8])])).toEqual([c1([4, 9], [3, 8])]);
    // Two games neither page heard of from the other: the later one's first, whoever has it.
    for (const [kept, before] of [[c2([1, 6]), c1([4, 9])], [c1([4, 9]), c2([1, 6])]]) {
      expect(merged([kept, c0([8, 3])], [before, c0([8, 3])])).toEqual([c2([1, 6]), c1([4, 9]), c0([8, 3])]);
    }
  });

  it('are the room\'s alone for a page that knows nothing yet, and none where the room\'s is gone', () => {
    expect(merged([c1([4, 9])], [])).toEqual([c1([4, 9])]);
    expect(merged(null, [c1([4, 9])])).toEqual([]);
  });

  it('don\'t grow for ever', () => {
    let all: KeptNumbers = [];
    for (let r = 1; r <= 200; r++) all = merged([c1([r, r % 37])], all);
    expect(numbersOf(all).length).toBeLessThanOrEqual(3 * NUMBERS_KEPT);
    expect(numbersOf(all).slice(0, 3)).toEqual([200 % 37, 199 % 37, 198 % 37]);
    for (let r = 201; r <= 400; r++) all = withRounds(all, wheel([[r, r % 37]], r - 1, r));
    expect(numbersOf(all).length).toBeLessThanOrEqual(3 * NUMBERS_KEPT);
  });
});

describe('the list as anyone in the room can write it', () => {
  it('is read only when it is sound', () => {
    const full = c1(...many(NUMBERS_KEPT));
    const tied = { ...c1([2, 5]), inc: 'other' };
    for (const ok of [[], [c1([1, 0])], [c1([9, 36], [4, 0]), c0([3, 1])], [full], [tied, c1([1, 5])]]) expect(asKeptNumbers(ok)).toBe(ok);
    const part = (over: object): unknown[] => [{ ...c1([1, 5]), ...over }];
    for (const junk of [
      undefined, null, 7, 'x', {}, c1([1, 0]), [null], ['c1'], [{}],
      part({ inc: undefined }), part({ inc: 5 }), part({ inc: 'c'.repeat(129) }),
      part({ nth: undefined }), part({ nth: '2' }), part({ nth: -1 }), part({ nth: 1.5 }), part({ nth: Infinity }),
      part({ n: undefined }), part({ n: 'no' }), part({ n: [] }), part({ n: [7] }), part({ n: [[1]] }), part({ n: [[1, 2, 3]] }),
      part({ n: [[0, 5]] }), part({ n: [[1.5, 5]] }), part({ n: [[1, 37]] }), part({ n: [[1, -1]] }), part({ n: [[1, '7']] }), part({ n: [[1, 2.5]] }),
      [c1([1, 5], [2, 6])], [c1([2, 5], [2, 6])], [c1(...many(NUMBERS_KEPT + 1))],
      [c2([1, 5]), full], [c1([2, 5]), c1([1, 5])], [c1([2, 5]), c0([1, 37])], [c0([2, 5]), c1([1, 5])],
    ]) expect(asKeptNumbers(junk), JSON.stringify(junk)).toBeNull();
  });
});

describe('the turn a page takes to add a number', () => {
  it('is the same each time, inside the time for them all, and spread over it', () => {
    const list = (r: number): KeptNumbers => [c1([r, 7], [r - 1, 8]), c0([9, 9])];
    const turns = Array.from({ length: 200 }, (_, i) => numbersTurn(`player-${i}`, list(7)));
    expect(turns).toEqual(Array.from({ length: 200 }, (_, i) => numbersTurn(`player-${i}`, list(7))));
    for (const t of turns) {
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(NUMBERS_TURN_MS);
    }
    for (const part of [0, 1, 2, 3]) {
      const from = (part * NUMBERS_TURN_MS) / 4;
      expect(turns.filter((t) => t >= from && t < from + NUMBERS_TURN_MS / 4).length).toBeGreaterThan(25);
    }
    // Another player goes first at another round.
    const first = (r: number): number => [0, 1, 2, 3].sort((x, y) => numbersTurn(`p${x}`, list(r)) - numbersTurn(`p${y}`, list(r)))[0];
    expect(new Set(Array.from({ length: 40 }, (_, r) => first(r + 1))).size).toBe(4);
  });
});
