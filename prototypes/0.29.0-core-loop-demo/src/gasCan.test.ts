// gasCan.ts tests: what goes into a gas can, how much of it, how much of a load it is for a ship, and
// what players read of it.

import { describe, expect, it } from 'vitest';
import type { Cargo } from './cargo';
import { CRATE_LIMIT, isCan, isCrate, isPiece, nameOf } from './crates';
import { CAN_HOLDS, FLUIDS, canLoad, contentsOf, fareOf, fluidInfo, fluidList, fluidsIn, fluidWords, fullness, loadWithFare, roomFor } from './gasCan';
import { asOreCount, noOre, oreOf, oreTotal } from './ore';

const of = (what: Partial<Record<string, number>>): Cargo => ({ ...noOre(), ...what });
const can = (ore: Partial<Record<string, number>> = {}, owes: Partial<Record<string, number>> = {}) => ({ ore: of(ore), owes: of(owes) });

describe('what goes into a gas can', () => {
  it('is as much as comes of the ice that fills a crate', () => {
    expect(FLUIDS.map(({ kind, holds }) => [kind, holds])).toEqual([['hydrogen', 1000], ['oxygen', 1000], ['water', 50], ['carbondioxide', 50]]);
    for (const { kind, holds, each } of FLUIDS) expect([kind, holds / each, canLoad(of({ [kind]: holds }))]).toEqual([kind, CRATE_LIMIT, CRATE_LIMIT]);
  });

  it('is counted by names that every count takes, and none of them is an ore', () => {
    for (const { kind } of FLUIDS) {
      expect([kind, asOreCount({ [kind]: 7 }, 1000)]).toEqual([kind, of({ [kind]: 7 })]);
      expect(Object.keys(noOre())).not.toContain(kind);
      expect(oreTotal(of({ [kind]: 7 }))).toBe(7);
    }
  });

  it('is one of them at a time', () => {
    expect(FLUIDS.map(({ kind }) => roomFor(can(), kind))).toEqual([1000, 1000, 50, 50]);
    expect(FLUIDS.map(({ kind }) => roomFor(can({ oxygen: 300 }), kind))).toEqual([0, 700, 0, 0]);
    expect(FLUIDS.map(({ kind }) => roomFor(can({ water: 50 }), kind))).toEqual([0, 0, 0, 0]);
    // Two who each put something else in at the same moment: nothing more goes in.
    expect(FLUIDS.map(({ kind }) => roomFor(can({ water: 5, hydrogen: 40 }), kind))).toEqual([0, 0, 0, 0]);
    // …nor beside something that this game knows nothing of.
    expect(FLUIDS.map(({ kind }) => roomFor(can({ helium: 3 }), kind))).toEqual([0, 0, 0, 0]);
    // 📮 What goes along for whoever takes it where it is sent isn't in it, but weighs as much as ore does.
    const paid = can({ ...oreOf({ iron: 10 }), oxygen: 300 });
    expect(FLUIDS.map(({ kind }) => roomFor(paid, kind))).toEqual([0, 700, 0, 0]);
    expect([canLoad(paid.ore), loadWithFare(paid.ore), fareOf(paid.ore)]).toEqual([15, 25, oreOf({ iron: 10 })]);
  });

  it('is first of all what came out of it twice, which isn’t in it', () => {
    expect(FLUIDS.map(({ kind }) => roomFor(can({}, { hydrogen: 60 }), kind))).toEqual([1060, 0, 0, 0]);
    expect(roomFor(can({ hydrogen: 1000 }, { hydrogen: 60 }), 'hydrogen')).toBe(60);
    // (More in it than it holds: two filled it at the same moment.)
    expect(roomFor(can({ hydrogen: 1500 }), 'hydrogen')).toBe(0);
  });

  it('is no more than the ship can still carry', () => {
    expect([0, 1, 3, 50, 60].map((units) => roomFor(can(), 'hydrogen', units))).toEqual([0, 20, 60, 1000, 1000]);
    // A unit that isn't full yet has room for the rest of it.
    expect([0, 1].map((units) => roomFor(can({ oxygen: 25 }), 'oxygen', units))).toEqual([15, 35]);
    expect([0, 7].map((units) => roomFor(can({ water: 10 }), 'water', units))).toEqual([0, 7]);
    expect(roomFor(can(), 'water', -5)).toBe(0);
    expect(roomFor(can({}, { water: 3 }), 'water', 0)).toBe(3);
  });
});

describe('as a load', () => {
  it('is what the same of ice would be, and any part of a unit is one', () => {
    expect([{}, { hydrogen: 1 }, { hydrogen: 20 }, { hydrogen: 21 }, { water: 7 }, { carbondioxide: 7, oxygen: 41 }].map((ore) => canLoad(of(ore)))).toEqual([0, 1, 1, 2, 7, 10]);
  });
});

describe('in words', () => {
  it('is said with its name, and how much of it', () => {
    expect(CAN_HOLDS).toBe('1,000 hydrogen or oxygen, or 50 water or CO₂');
    expect(FLUIDS.map(({ kind, holds }) => fluidWords(kind, holds))).toEqual(['1,000 hydrogen', '1,000 oxygen', '50 water', '50 CO₂']);
    expect([fluidList(of({})), fluidList(of({ water: 4 })), fluidList(of({ carbondioxide: 4, hydrogen: 1000 }))]).toEqual(['', '4 water', '1,000 hydrogen and 4 CO₂']);
    expect(fluidsIn({ ore: of({ carbondioxide: 4, hydrogen: 0 }) })).toEqual([fluidInfo('carbondioxide')]);
    // (Each has the color that its tanks have.)
    expect(new Set(FLUIDS.map(({ css }) => css)).size).toBe(4);
  });

  it('says how full it is', () => {
    expect([{}, { hydrogen: 250 }, { water: 50 }, { water: 40, oxygen: 600 }].map((ore) => fullness(of(ore)))).toEqual([0, 0.25, 1, 1]);
  });

  it('is a gas can’s, and a crate’s are its own', () => {
    expect([contentsOf({ id: 'can-a', ore: of({ water: 2 }) }), contentsOf({ id: 'crate-a', ore: { ...oreOf({ iron: 2 }), beam: 1 } })]).toEqual(['2 water', '2 iron ore and 1 steel beam']);
    expect(['can-a', 'crate-a', 'sack-a', 'canary', 'toucan-a'].map((id) => [isCan(id), isCrate(id), isPiece(id), nameOf(id)])).toEqual([
      [true, false, true, 'gas can'], [false, true, true, 'crate'], [false, false, true, 'sack'], [false, false, false, 'crate'], [false, false, false, 'crate']]);
  });
});
