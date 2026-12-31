/** 👩‍🚀 What a space suit is put together of, in which order, and how long its air lasts (suit.ts). */
import { expect, it } from 'vitest';
import { recipeFor } from './benchRecipes';
import { GARMENT, type Garment } from './garment';
import { AIR, SUIT_GEAR, SUIT_PARTS, airOf, isSuitPart, minutesWords, missingOf, over, partIn, tightOf, tightWords, under, type SuitPart } from './suit';
import { fabricFits, syntheticIn } from './suitLayers';
import { KNITS } from './knitTestKit';
import { TIGHT, holdsOf, layerOf } from './suitTestKit';

const ann = { key: 'ann-key', name: 'Ann' };

it('has six parts: three that are sewn, and three out of the WORKBENCH that take mastery', () => {
  expect(SUIT_PARTS).toEqual(['cooling', 'pressure', 'outer', 'helmet', 'life-pack', 'thruster-pack']);
  for (const gear of SUIT_GEAR) expect(recipeFor(gear)!.level).toBeGreaterThanOrEqual(60);
  for (const part of SUIT_PARTS) expect([isSuitPart(part), partIn(holdsOf(part, ann))]).toEqual([true, part]);
  expect([partIn(null), partIn({ kind: 'workbench' }), partIn({ kind: GARMENT, garment: { ...layerOf('outer', ann), cut: { shape: {} } } as Garment })]).toEqual([null, null, null]);
});

it('goes together from the inside out, and apart from the outside in', () => {
  const on = new Set<SuitPart>();
  expect(under('outer', on)).toEqual(['pressure']);
  expect([under('helmet', on), under('thruster-pack', on)]).toEqual([['outer'], ['life-pack']]);
  for (const part of SUIT_PARTS) {
    expect(under(part, on)).toEqual([]);
    on.add(part);
  }
  expect(missingOf(on)).toEqual([]);
  expect(over('cooling', on)).toEqual(['pressure']);
  expect(over('outer', on)).toEqual(['helmet', 'life-pack']);
  expect([over('helmet', on), over('life-pack', on), over('thruster-pack', on)]).toEqual([[], ['thruster-pack'], []]);
  expect(missingOf(new Set<SuitPart>(['cooling', 'helmet']))).toEqual(['pressure', 'outer', 'life-pack', 'thruster-pack']);
});

it('is as tight as its layers were cut straight, and the air lasts as long', () => {
  [1, 0.75, 0, 0].forEach((tight, i) => expect(tightOf(layerOf('pressure', ann, [0, 0.15, 0.6, 1.2][i]))).toBeCloseTo(tight));
  expect(tightWords(layerOf('cooling', ann, 0.15))).toBe('75%');
  expect([airOf({}), airOf({ cooling: 1, pressure: 1, outer: 1 })]).toEqual([AIR.least, AIR.most]);
  // The one that holds the air in counts the most.
  expect(airOf({ pressure: 1 })).toBeGreaterThan(airOf({ cooling: 1, outer: 1 }));
  expect([240, 450, 45, -3].map(minutesWords)).toEqual(['4 min', '7 min 30 s', '45 s', '0 s']);
});

it('takes synthetic fabric where it has to stretch or be airtight', () => {
  expect([syntheticIn(KNITS[1]), syntheticIn(TIGHT)]).toEqual([0, 1]);
  expect((['cooling', 'pressure', 'outer'] as const).map((layer) => [fabricFits(layer, KNITS[1]), fabricFits(layer, TIGHT)])).toEqual([[false, true], [false, true], [true, true]]);
});
