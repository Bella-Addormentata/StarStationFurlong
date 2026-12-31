/**
 * 🧶 Rolls of fabric as goods (rollKinds.ts, rolls.ts): what one is called is made out of what is knitted on it, so nobody can
 * say another thing of it, and it is counted as any goods are.
 */
import { describe, expect, it, vi } from 'vitest';
import { asCargo, cargoIn, cargoInfo, cargoList, unitsWords } from './cargo';
import type { Knit } from './knit';
import { COLOURS, KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { asOreCount, kindsIn, madeIn, noOre, oreInfo, oreList, oreName, oreOf, oreTotal, rollsIn } from './ore';
import { isRoll, rollInfo } from './rollKinds';
import { colorsOf, knitOn, learnRoll, madeOfRoll, rollOf } from './rolls';
import { plain, yarnLook } from './yarn';

const [PLAIN, STRIPES, ISLE] = KNITS;
const copy = (knit: Knit): Knit => JSON.parse(JSON.stringify(knit)) as Knit;

describe('the name of a roll', () => {
  it('is the same for all that are alike, and another one for any other', () => {
    const kind = rollOf(ISLE);
    expect([isRoll(kind), rollOf(ISLE), rollOf(copy(ISLE))]).toEqual([true, kind, kind]);
    const others = [STRIPES, { ...ISLE, name: 'FAIR ISLE 2' }, { ...ISLE, by: { ...ISLE.by, name: 'Cy' } }, { ...ISLE, by: { ...ISLE.by, key: 'cy-key' } },
      { ...ISLE, yarns: [COLOURS[1], COLOURS[0], COLOURS[2], COLOURS[3]] as const }];
    expect(new Set([kind, ...others.map(rollOf)]).size).toBe(6);
    expect([isRoll('roll'), isRoll('rollabcdefghijk'), isRoll('rollabcdefghijkl'), isRoll('rollABCDEFGHIJKL'), isRoll(7)]).toEqual([false, false, true, false, false]);
  });

  it('says what is on it, to whom somebody has told that', async () => {
    const [kind, other] = [rollOf(ISLE), rollOf(STRIPES)];
    expect(knitOn(kind)).toEqual(ISLE);
    expect(madeOfRoll(kind)).toEqual(goodsOf(ISLE));
    // Another game, which has not heard of any.
    vi.resetModules();
    const [there, kinds] = [await import('./rolls'), await import('./rollKinds')];
    expect([there.knitOn(kind), there.madeOfRoll(kind), kinds.rollInfo(kind).name, there.colorsOf(kind)]).toEqual([null, null, 'roll of fabric', [kinds.rollInfo(kind).color]]);
    // It believes nobody who says another thing of it, or nothing sensible.
    for (const [as, value] of [[kind, copy(STRIPES)], [kind, { ...copy(ISLE), name: 'MINE' }], [kind, null], [kind, 'x'], [kind, { ...copy(ISLE), stitches: 'Z' }], ['iron', copy(ISLE)], [7, copy(ISLE)]]) {
      expect(there.learnRoll(as, value)).toBe(false);
    }
    expect(there.knitOn(kind)).toBeNull();
    expect([there.learnRoll(kind, copy(ISLE)), there.learnRoll(kind, 'x'), there.learnRoll(other, copy(STRIPES))]).toEqual([true, true, true]);
    expect([there.knitOn(kind), kinds.rollInfo(kind).name]).toEqual([ISLE, 'roll of FAIR ISLE']);
  });

  it('has nothing in it that means something in HTML, and the colour that there is most of', () => {
    const odd = rollOf({ ...ISLE, name: `<b>"A" & 'B'` });
    expect(rollInfo(odd).name).not.toMatch(/[<>&"'`]/);
    expect(rollInfo(odd).name).toMatch(/^roll of ‹b›.*A.*B/);
    const colors = colorsOf(rollOf(ISLE));
    expect([colors.length > 1, new Set(colors).size, rollInfo(rollOf(ISLE)).color]).toEqual([true, colors.length, colors[0]]);
    expect(colorsOf(rollOf(PLAIN))).toEqual([yarnLook(COLOURS[0]).color]);
  });
});

describe('a count with rolls in it', () => {
  const [plainRoll, isle] = [rollOf(PLAIN), rollOf(ISLE)];
  const some = oreOf({ iron: 2, [plain('blue')]: 3, [isle]: 2, [plainRoll]: 1 });

  it('is one of so many units, and names them', () => {
    expect([oreTotal(some), rollsIn(some), rollsIn(noOre(), some, some), rollsIn({ ...some, [isle]: 0 })]).toEqual([8, [isle, plainRoll], [isle, plainRoll], [plainRoll]]);
    expect(madeIn(some)).toEqual([plain('blue'), isle, plainRoll]);
    expect(kindsIn(some).slice(-2).map(({ name }) => name)).toEqual(['roll of FAIR ISLE', 'roll of PLAIN']);
    expect(oreList(some)).toBe('2 iron ore, 3 Egyptian blue cotton yarn, 2 rolls of FAIR ISLE and 1 roll of PLAIN');
    expect([oreName(oreInfo(isle), 1), oreName(oreInfo(isle), 2)]).toEqual(['roll of FAIR ISLE', 'rolls of FAIR ISLE']);
    expect([asOreCount(JSON.parse(JSON.stringify(some))), isle in asOreCount({ ...some, [isle]: -1 })!]).toEqual([some, false]);
  });

  it('is cargo like any other', () => {
    expect(cargoInfo(isle)).toMatchObject({ kind: isle, one: 'roll of FAIR ISLE', many: 'rolls of FAIR ISLE' });
    expect([unitsWords(isle, 1), unitsWords(isle, 4)]).toEqual(['1 roll of FAIR ISLE', '4 rolls of FAIR ISLE']);
    const cargo = { ...asCargo(noMaterials()), ...some };
    expect(cargoIn(cargo).slice(-3).map(({ kind }) => kind)).toEqual([plain('blue'), isle, plainRoll]);
    expect(cargoList(cargo)).toBe('2 iron ore, 3 Egyptian blue cotton yarn, 2 rolls of FAIR ISLE and 1 roll of PLAIN');
  });
});

it('forgets nothing that it was told, and learns nothing twice', () => {
  const kind = rollOf(PLAIN);
  const knit = knitOn(kind);
  expect([learnRoll(kind, copy(PLAIN)), knitOn(kind) === knit]).toEqual([true, true]);
});
