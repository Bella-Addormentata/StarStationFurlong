// stall.ts: what can be bought at a crate, how much of it, and out of which crates it comes.

import { describe, expect, it } from 'vitest';
import type { CrateLabel } from './crates';
import { GOODS, priceOf } from './market';
import { noOre, oreOf } from './ore';
import { amountsOf, intoThese, isFor, isStock, keptIn, leftOf, mostAtOnce, mostOf, outOfThese, soldSince, tooMuch } from './stall';

const asked = (units: number, pay: number, each: number, least = each) => ({ side: 'sell' as const, good: 'iron' as const, units, price: priceOf('copper', pay, each), least, sold: 0 });
/** Somebody with so much to pay with, and room for so many units. */
const purse = (has: number, room = Infinity) => ({ has, fits: (units: number, paid: number) => units - paid <= room });

describe('what can be bought at a crate', () => {
  it('is ore, ice, cotton and what is rare out of a pack, building materials out of a crate, and what goes into tanks out of a gas can', () => {
    const by = (kept: string) => GOODS.filter(({ kind }) => keptIn(kind) === kept).map(({ code }) => code);
    expect([by('pack'), by('crate'), by('can')]).toEqual([['FE-ORE', 'SIO2', 'CU-ORE', 'ANOR', 'ICE', 'CO2-ICE', 'COTTON', 'CO-ORE', 'AU-ORE', 'WILLEM'], ['BEAM', 'PLATE', 'INSUL', 'PIPE', 'E-MOTOR', 'C-BOARD', 'M-BLOCK', 'NOZZLE', 'E-BELL', 'GAS-CYL', 'VALVES', 'N-RING', 'F-PANEL', 'SQ-TUBE', 'RD-TUBE', 'F-HOSE'], ['H2', 'O2', 'H2O', 'CO2']]);
    expect(GOODS.filter(({ kind }) => isFor('can-1', kind)).map(({ code }) => code)).toEqual(by('can'));
    expect(GOODS.filter(({ kind }) => isFor('crate-1', kind)).map(({ code }) => code)).toEqual([...by('pack'), ...by('crate')]);
    expect(GOODS.some(({ kind }) => isFor('sack-1', kind))).toBe(false);
  });

  it('is no more than a pack or a can holds, either way', () => {
    expect([asked(90, 1, 1, 50), asked(90, 1, 1, 51), asked(90, 1, 1), asked(9, 50, 1), asked(9, 51, 1), asked(9, 26, 1, 2), asked(90, 1, 2, 60)].map(tooMuch)).toEqual([null, 'iron', null, null, 'copper', 'copper', 'iron']);
    expect((['ice', 'beam', 'motor', 'hydrogen', 'oxygen', 'water', 'carbondioxide'] as const).map(mostAtOnce)).toEqual([50, 50, 50, 1000, 1000, 50, 50]);
    const gas = (over: object) => tooMuch({ ...asked(4000, 1, 20), good: 'oxygen', ...over });
    expect([gas({}), gas({ least: 1000 }), gas({ least: 1020 }), gas({ price: priceOf('hydrogen', 50, 1), least: 20 }), gas({ price: priceOf('hydrogen', 50, 1), least: 21 }), gas({ price: priceOf('water', 3, 1), least: 20 })]).toEqual([null, null, 'oxygen', null, 'hydrogen', 'water']);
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

  it('is in crates and gas cans that stand here for anybody, and are not for a friend, on their way, or what somebody left', () => {
    const label: CrateLabel = { by: { key: 'ann', name: 'Ann' }, at: 1, opens: [] };
    const crate = (over: Partial<CrateLabel> = {}, id = 'crate-1', stands = true) => isStock({ id, stands, label: { ...label, ...over }, ore: noOre() });
    expect([crate(), crate({ opens: 'all' }), crate({}, 'can-1')]).toEqual([true, true, true]);
    expect([crate({ opens: [{ key: 'bo', name: 'Bo' }] }), crate({ to: { station: 'moon', room: 'moon', name: 'Moon', at: 2 } }), crate({ left: true }), crate({}, 'crate-1', false), crate({}, 'can-1', false), crate({}, 'sack-1')]).toEqual([false, false, false, false, false, false]);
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
    // (As many tries as it takes for a million are few.)
    let tries = 0;
    expect(mostOf(asked(1_000_000, 1, 1), 1_000_000, 1_000_000, { has: 1_000_000, fits: (units) => tries++ < 100 && units <= 777_777 })).toBe(777_777);
    expect(tries).toBeLessThan(25);
  });

  it('is offered as the least, a few, and all', () => {
    expect([amountsOf(asked(40, 1, 1), 40), amountsOf(asked(40, 1, 4), 36), amountsOf(asked(40, 1, 4), 8), amountsOf(asked(40, 1, 1, 20), 40), amountsOf(asked(40, 1, 1), 10), amountsOf(asked(40, 1, 1), 1)])
      .toEqual([[1, 10, 40], [4, 12, 36], [4, 8], [20, 40], [1, 10], [1]]);
    expect([amountsOf({ ...asked(4000, 1, 20), good: 'oxygen' }, 1000), amountsOf({ ...asked(40, 1, 1), good: 'water' }, 40)]).toEqual([[20, 200, 1000], [1, 10, 40]]);
    expect([amountsOf(asked(40, 1, 1), 0), amountsOf(asked(40, 1, 1, 20), 10)]).toEqual([[], []]);
  });
});

it('comes out of the first crate first, and goes in where there is room', () => {
  const owes = noOre();
  const [a, b, c] = [{ ore: { ...oreOf({ iron: 4, ice: 40 }) }, owes }, { ore: { ...oreOf({ ice: 50 }) }, owes }, { ore: { ...oreOf({ iron: 9 }), beam: 3 }, owes }];
  expect(outOfThese([a, b, c], 'iron', 6)).toEqual([{ of: a, units: 4 }, { of: c, units: 2 }]);
  expect([outOfThese([a, b, c], 'iron', 14), outOfThese([c, a], 'beam', 3)]).toEqual([null, [{ of: c, units: 3 }]]);
  expect(intoThese([a, b, c], 'iron', 44)).toEqual([{ of: a, units: 6 }, { of: c, units: 38 }]);
  expect([intoThese([a, b, c], 'iron', 45), intoThese([], 'iron', 1), intoThese([], 'iron', 0)]).toEqual([null, null, []]);
  // A gas can takes one thing at a time, and more of it than a crate would.
  const [empty, some, other] = [{ ore: noOre(), owes }, { ore: { ...noOre(), oxygen: 700 }, owes }, { ore: { ...noOre(), water: 1 }, owes }];
  expect(intoThese([other, some, empty], 'oxygen', 1300)).toEqual([{ of: some, units: 300 }, { of: empty, units: 1000 }]);
  expect([intoThese([other, some, empty], 'oxygen', 1301), intoThese([other, some, empty], 'water', 99)]).toEqual([null, [{ of: other, units: 49 }, { of: empty, units: 50 }]]);
});
