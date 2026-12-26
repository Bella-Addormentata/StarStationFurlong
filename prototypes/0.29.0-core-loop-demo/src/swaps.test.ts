// swaps.ts tests: a swap is made once, and only when both say OK to what lies there.

import { describe, expect, it } from 'vitest';
import { noOre, oreOf } from './ore';
import {
  allOn, asRound, asSaid, asSides, canSwap, dealOf, decided, isBound, isOk, matOf, otherSide, sameSides, shared, sideFor, sideOf, sidesOf, swapIds,
  type Offer, type Round, type Said, type Sides,
} from './swaps';

const lie: Sides = { a: oreOf({ iron: 10 }), b: oreOf({ ice: 5 }) };
const less: Sides = { ...lie, a: oreOf({ iron: 9 }) };
const now: Offer = { deal: { n: 3 }, lie, put: 40 };
const ok = (to: Sides | null = lie, n = 3, put = 40): Said => ({ n, to, put, pack: 'p' });

describe('the mat of two players', () => {
  it('is called the same in both their games, and otherwise in every other room, and for every other two', () => {
    const ids = swapIds('home', 'ann-key', 'bo-key');
    expect(swapIds('home', 'bo-key', 'ann-key')).toEqual(ids);
    const all = [ids, swapIds('next', 'ann-key', 'bo-key'), swapIds('home', 'ann-key', 'cy-key')].flatMap((one) => Object.values(one));
    expect(new Set(all).size).toBe(9);
    for (const id of all) expect(id).toMatch(/^(mat|swap)-\w{1,16}$/);
    const { mat, ...sides } = ids;
    expect([sidesOf(mat), matOf(sides.a), matOf(sides.b), sideOf(sides.a), sideOf(sides.b)]).toEqual([sides, mat, mat, 'a', 'b']);
  });

  it('has a side for each of them, by their keys', () => {
    expect([sideFor('ann-key', 'bo-key'), sideFor('bo-key', 'ann-key'), otherSide('a'), otherSide('b')]).toEqual(['a', 'b', 'b', 'a']);
  });
});

describe('what lies on a side', () => {
  const own = (put: Parameters<typeof oreOf>[0], out: Parameters<typeof oreOf>[0] = {}) => ({ in: oreOf(put), out: oreOf(out) });

  it('is all that its owner put there and did not take back, but for what was given', () => {
    const none = noOre();
    expect(shared(own({ iron: 12, ice: 2 }, { iron: 2 }), none, none)).toEqual({ lies: oreOf({ iron: 10, ice: 2 }), theirs: none, back: none, twice: none });
    expect(shared(own({ iron: 12, ice: 2 }, { iron: 2 }), oreOf({ iron: 6 }), oreOf({ iron: 4 }))).toEqual({ lies: oreOf({ iron: 4, ice: 2 }), theirs: oreOf({ iron: 2 }), back: none, twice: none });
  });

  it('makes up for what its owner took back though it was given by then, and the other has all of theirs', () => {
    const given = oreOf({ iron: 8 });
    expect(shared(own({ iron: 8 }, { iron: 8 }), given, noOre())).toEqual({ lies: noOre(), theirs: given, back: given, twice: noOre() });
    expect(shared(own({ iron: 13 }, { iron: 8 }), given, given)).toEqual({ lies: noOre(), theirs: noOre(), back: oreOf({ iron: 3 }), twice: noOre() });
    expect(shared(own({ iron: 18 }, { iron: 8 }), given, given)).toEqual({ lies: oreOf({ iron: 2 }), theirs: noOre(), back: noOre(), twice: noOre() });
  });

  it('loses nothing by what the other took twice: that goes off what they get next', () => {
    const [side, took] = [own({ iron: 13 }), oreOf({ iron: 16 })];
    expect(shared(side, oreOf({ iron: 8 }), took)).toEqual({ lies: oreOf({ iron: 5 }), theirs: noOre(), back: noOre(), twice: oreOf({ iron: 8 }) });
    expect(shared(side, oreOf({ iron: 13 }), took)).toEqual({ lies: noOre(), theirs: noOre(), back: noOre(), twice: oreOf({ iron: 3 }) });
  });

  it('is all there, whosever it is by now, and what makes up for something is owed', () => {
    const all = { lies: oreOf({ iron: 5, ice: 1 }), theirs: oreOf({ iron: 2 }), back: oreOf({ ice: 4 }), twice: oreOf({ ice: 3, copper: 1 }) };
    expect(allOn(all)).toEqual({ ore: oreOf({ iron: 7, ice: 1 }), owes: oreOf({ ice: 7, copper: 1 }) });
  });

  it('is the same only if all of it is, kinds that nobody here knows too', () => {
    const odd = { ...lie, b: { ...lie.b, tin: 1 } };
    expect([sameSides(lie, { ...lie }), sameSides(lie, less), sameSides(less, lie), sameSides(lie, odd), sameSides(odd, lie), sameSides({ a: lie.b, b: lie.a }, lie)]).toEqual([true, false, false, false, false, false]);
  });

  it('can be swapped if there is something on both sides', () => {
    expect([lie, { ...lie, a: noOre() }, { ...lie, b: noOre() }, { a: noOre(), b: noOre() }].map(canSwap)).toEqual([true, false, false, false]);
  });
});

describe('the swap', () => {
  it('is made once both say OK to what lies there', () => {
    expect(decided(now, { a: ok(), b: ok() })).toBe('swap');
    // (Those two are used up with it.)
    expect(decided({ ...now, deal: { n: 4 } }, { a: ok(), b: ok() })).toBeNull();
  });

  it('is not made as long as one of them has not said so, or has to something else', () => {
    for (const a of [undefined, ok(less), ok(null), ok(lie, 2), ok(lie, 4), ok(lie, 3, 38)]) expect(decided(now, { a, b: ok() })).toBeNull();
    for (const b of [undefined, ok(lie, 2), ok(lie, 4)]) expect(decided(now, { a: ok(), b })).toBeNull();
  });

  it('is off for the one who doesn’t decide once they take their OK back, or anything has changed since, or it was to nothing', () => {
    for (const b of [ok(null), ok(less), ok(lie, 3, 38)]) expect(decided(now, { a: ok(), b })).toBe('let go');
    const none = { ...lie, b: noOre() };
    expect(decided({ ...now, lie: none }, { a: ok(none), b: ok(none) })).toBe('let go');
  });

  it('knows an OK that holds from one that doesn’t any more', () => {
    const all = [ok(), ok(less), ok(null), ok(lie, 3, 38), ok(lie, 2), undefined];
    expect(all.map((said) => isOk(said, now))).toEqual([true, false, false, false, false, false]);
    expect(all.map((said) => isBound(said, now.deal))).toEqual([true, true, true, true, false, false]);
  });
});

describe('what came of it', () => {
  const none: Sides = { a: noOre(), b: noOre() };
  const [first, next]: Round[] = [{ n: 2, ...lie, before: none }, { n: 5, a: oreOf({ iron: 1, copper: 2 }), b: oreOf({ ice: 7 }), before: lie }];
  const both: Sides = { a: oreOf({ iron: 11, copper: 2 }), b: oreOf({ ice: 12 }) };

  it('is all that was ever swapped, and the round after the last of it', () => {
    expect(dealOf()).toEqual({ n: 0, made: [], gave: none });
    for (const rounds of [[first, next], [next, first]]) expect(dealOf(rounds)).toEqual({ n: 6, made: [first, next], gave: both });
  });

  it('is all of it, too, where nobody knows of the rounds before the last', () => {
    expect(dealOf([next])).toEqual({ n: 6, made: [next], gave: both });
  });

  it('is no less for a round that whoever decided the next one, at another computer, had not heard of', () => {
    expect(dealOf([first, { ...next, before: none }]).gave).toEqual(both);
    expect(dealOf([first, { ...next, before: { a: oreOf({ copper: 1 }), b: oreOf({ ice: 6 }) } }]).gave).toEqual({ a: oreOf({ iron: 11, copper: 3 }), b: oreOf({ ice: 13 }) });
  });

  it('is in the round after those that are off, too', () => {
    expect([dealOf([first, next], [3]).n, dealOf([first], [8, 7]).n, dealOf(undefined, [0]).n]).toEqual([6, 9, 1]);
  });
});

describe('what others wrote', () => {
  it('is read as it was meant', () => {
    const round: Round = { n: 0, ...lie, before: less };
    expect([asSides(lie), asSaid(ok()), asSaid(ok(null)), asRound(round)]).toEqual([lie, ok(), ok(null), round]);
  });

  it('is nothing where it makes no sense', () => {
    for (const wrong of [undefined, null, 5, 'x', [], {}, { a: lie.a }, { b: lie.b }, { a: 5, b: lie.b }]) {
      expect([asSides(wrong), asRound(wrong && { n: 1, ...wrong as object, before: lie }), asRound({ n: 1, ...lie, before: wrong })]).toEqual([null, null, null]);
    }
    for (const n of [undefined, '1', -1, 0.5, null]) expect(asRound({ n, ...lie, before: lie })).toBeNull();
    for (const wrong of [undefined, null, 5, {}, ...['n', 'put', 'pack'].flatMap((key) => [-1, 0.5, undefined].map((value) => ({ ...ok(), [key]: value })))]) expect(asSaid(wrong)).toBeUndefined();
    for (const to of [undefined, 5, { a: lie.a }, 'x']) expect(asSaid({ ...ok(), to })).toEqual(ok(null));
  });
});
