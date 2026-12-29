// stall.ts: what can be bought at a crate, how much of it, and out of which crates it comes.

import { describe, expect, it } from 'vitest';
import { CARGO } from './cargo';
import type { CrateLabel } from './crates';
import { GOODS, priceOf } from './market';
import { oreOf } from './ore';
import { amountsOf, canCarry, intoThese, isAtCrate, isCargo, isPart, isStock, leftOf, mostOf, outOfThese, soldSince } from './stall';

const asked = (units: number, pay: number, each: number, least = each) => ({ side: 'sell' as const, good: 'iron' as const, units, price: priceOf('copper', pay, each), least, sold: 0 });
/** Somebody with so much to pay with, and room for so many units. */
const purse = (has: number, room = Infinity) => ({ has, fits: (units: number, paid: number) => units - paid <= room });

describe('what can be bought at a crate', () => {
  it('is what goes into a crate, for what goes into one', () => {
    expect(GOODS.filter(({ kind }) => isCargo(kind)).map(({ kind }) => kind).sort()).toEqual(CARGO.map(({ kind }) => kind).sort());
    expect(CARGO.filter(({ kind }) => isPart(kind)).map(({ kind }) => kind)).toEqual(['beam', 'plate', 'insulation', 'pipe']);
    expect(isAtCrate(asked(1, 1, 1))).toBe(true);
    for (const other of [{ side: 'want' as const }, { good: 'oxygen' as const }, { price: priceOf('water', 1, 1) }]) expect(isAtCrate({ ...asked(1, 1, 1), ...other })).toBe(false);
  });

  it('is no more than a pack holds, either way', () => {
    expect([asked(90, 1, 1, 50), asked(90, 1, 1, 51), asked(90, 1, 1), asked(9, 50, 1), asked(9, 51, 1), asked(9, 26, 1, 2), asked(90, 1, 2, 60)].map(canCarry)).toEqual([true, false, true, true, false, false, false]);
  });

  it('is what was not sold yet, unless that is less than the seller lets go', () => {
    expect([0, 5, 10, 15, 20].map((sold) => leftOf(asked(20, 2, 5), sold))).toEqual([20, 15, 10, 5, 0]);
    expect([0, 5, 10, 15].map((sold) => leftOf(asked(20, 2, 5, 10), sold))).toEqual([20, 15, 10, 0]);
    // (Two had bought the same.)
    expect(leftOf(asked(20, 2, 5), 30)).toBe(0);
    // What was sold before the seller signed it is not on it any more. (Whoever comes in may read that first.)
    const later = { ...asked(20, 2, 5), sold: 10 };
    expect([0, 5, 10, 15, 30].map((sold) => [soldSince(later, sold), leftOf(later, sold)])).toEqual([[0, 20], [0, 20], [0, 20], [5, 15], [20, 0]]);
    // And what was sold in other lots leaves whole ones.
    expect([10, 11, 14, 16, 26].map((sold) => leftOf(later, sold))).toEqual([20, 15, 15, 10, 0]);
  });

  it('is in crates that stand here for anybody, and are not for a friend, on their way, or what somebody left', () => {
    const label: CrateLabel = { by: { key: 'ann', name: 'Ann' }, at: 1, opens: [] };
    const crate = (over: Partial<CrateLabel> = {}, id = 'crate-1', stands = true) => isStock({ id, stands, label: { ...label, ...over } });
    expect([crate(), crate({ opens: 'all' })]).toEqual([true, true]);
    expect([crate({ opens: [{ key: 'bo', name: 'Bo' }] }), crate({ to: { station: 'moon', room: 'moon', name: 'Moon', at: 2 } }), crate({ left: true }), crate({}, 'crate-1', false), crate({}, 'can-1'), crate({}, 'sack-1')]).toEqual([false, false, false, false, false, false]);
  });
});

describe('how much of it a player can buy', () => {
  it('is whole lots that are there, that they can pay for, and carry off', () => {
    const listing = asked(20, 2, 5);
    expect(mostOf(listing, 20, 30, purse(99))).toBe(20);
    expect(mostOf(listing, 15, 30, purse(99))).toBe(15);
    expect(mostOf(listing, 20, 14, purse(99))).toBe(10);
    expect(mostOf(listing, 20, 30, purse(5))).toBe(10);
    expect(mostOf(listing, 20, 30, purse(1))).toBe(0);
    expect(mostOf(listing, 20, 30, purse(99, 9))).toBe(15);
    expect(mostOf(asked(20, 2, 5, 10), 20, 30, purse(99, 5))).toBe(0);
    expect(mostOf(asked(20, 2, 5, 10), 20, 30, purse(99, 6))).toBe(10);
  });

  it('is offered as the least, a few, and all', () => {
    expect([amountsOf(asked(40, 1, 1), 40), amountsOf(asked(40, 1, 4), 36), amountsOf(asked(40, 1, 4), 8), amountsOf(asked(40, 1, 1, 20), 40), amountsOf(asked(40, 1, 1), 10), amountsOf(asked(40, 1, 1), 1)])
      .toEqual([[1, 10, 40], [4, 12, 36], [4, 8], [20, 40], [1, 10], [1]]);
    expect([amountsOf(asked(40, 1, 1), 0), amountsOf(asked(40, 1, 1, 20), 10)]).toEqual([[], []]);
  });
});

it('comes out of the first crate first, and goes in where there is room', () => {
  const [a, b, c] = [{ ore: { ...oreOf({ iron: 4, ice: 40 }) } }, { ore: { ...oreOf({ ice: 50 }) } }, { ore: { ...oreOf({ iron: 9 }), beam: 3 } }];
  expect(outOfThese([a, b, c], 'iron', 6)).toEqual([{ of: a, units: 4 }, { of: c, units: 2 }]);
  expect([outOfThese([a, b, c], 'iron', 14), outOfThese([c, a], 'beam', 3)]).toEqual([null, [{ of: c, units: 3 }]]);
  expect(intoThese([a, b, c], 44)).toEqual([{ of: a, units: 6 }, { of: c, units: 38 }]);
  expect([intoThese([a, b, c], 45), intoThese([], 1), intoThese([], 0)]).toEqual([null, null, []]);
});
