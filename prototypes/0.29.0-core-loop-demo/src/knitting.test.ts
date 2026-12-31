/**
 * 🧶 What a KNITTING MACHINE takes, how far it is, and what others write of it (knitting.ts).
 */
import { expect, it } from 'vitest';
import { asCrateLabel, boxOf, madeOf } from './crates';
import { FABRIC, asPattern, dyed } from './knit';
import { KNITS } from './knitTestKit';
import { KNIT_MS, PATTERNS, ROW_MS, asKnitting, canKnit, goodsOf, isKnitted, isPattern, rowsDone } from './knitting';
import { noMaterials } from './moduleBuild';
import { noOre } from './ore';

const ANN = { key: 'ann-key', name: 'Ann' };
const [PLAIN, STRIPES, ISLE] = KNITS;

it('comes with patterns that make sense, for whoever has drawn none', () => {
  for (const pattern of PATTERNS) expect(asPattern(pattern), pattern.name).toEqual(pattern);
  expect(PATTERNS.map(isPattern)).toEqual([true, true, true]);
  expect(isPattern({ by: ANN })).toBe(false);
});

it('takes cotton for any piece, and each of its colours once', () => {
  expect(goodsOf(PLAIN)).toEqual({ ...noOre(), cotton: 4 });
  expect(goodsOf(ISLE)).toEqual({ ...noOre(), cotton: 4, iron: 1, copper: 1 });
  const pack = { ...noOre(), cotton: 4, iron: 1, copper: 1 };
  // (Black is out of the tanks.)
  expect([canKnit(ISLE, pack, 1), canKnit(ISLE, pack, 0), canKnit(PLAIN, pack, 0)]).toEqual([true, false, true]);
  expect([canKnit(STRIPES, { ...pack, iron: 0 }, 9), canKnit(PLAIN, { ...pack, cotton: 3 }, 9)]).toEqual([false, false]);
  // The same pattern takes something else of other yarns, and only cotton where all of them are white.
  expect(goodsOf(dyed(STRIPES, ['gold', 'violet', 'gold', 'white']))).toEqual({ ...noOre(), cotton: 4, gold: 1, cobalt: 1 });
  expect(goodsOf(dyed(STRIPES, ['white', 'white', 'white', 'white']))).toEqual({ ...noOre(), cotton: 4 });
});

it('goes on by itself, a row at a time, whoever looks', () => {
  const one = { at: 1_000 };
  expect([rowsDone(one, 1_000 + ROW_MS * 2.5), rowsDone(one, 1_000 + 2 * KNIT_MS), rowsDone(one, 0)]).toEqual([2.5, 48, 0]);
  expect([isKnitted(one, 999 + KNIT_MS), isKnitted(one, 1_000 + KNIT_MS)]).toEqual([false, true]);
});

it('takes no nonsense out of a record', () => {
  const one = { by: ANN, at: 5, box: 'crate-abc', knit: ISLE };
  expect(asKnitting(one)).toEqual(one);
  for (const bad of [null, {}, { ...one, by: 'Ann' }, { ...one, at: '5' }, { ...one, at: NaN }, { ...one, box: 'sofa' }, { ...one, box: `crate-${'x'.repeat(99)}` }, { ...one, knit: { ...ISLE, stitches: 'A' } }]) {
    expect(asKnitting(bad), JSON.stringify(bad)?.slice(0, 80)).toBeNull();
  }
});

it('a roll of fabric is a box with its knit on it, for as long as what it is made of is in there', () => {
  const holds = { kind: FABRIC, parts: noMaterials(), goods: goodsOf(ISLE), knit: ISLE };
  const label = asCrateLabel({ by: ANN, at: 5, opens: [], holds })!;
  expect(label.holds).toEqual(holds);
  expect(madeOf(label.holds!)).toMatchObject(goodsOf(ISLE));
  expect(boxOf({ label, ore: goodsOf(ISLE) })).toBe(label.holds);
  expect(boxOf({ label, ore: { ...goodsOf(ISLE), cotton: 3 } })).toBeNull();
  // Without anything in it there is no box, and a knit that makes no sense is none.
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, goods: noOre() } })!.holds).toBeUndefined();
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, goods: { ...noOre(), cotton: 51 } } })!.holds).toBeUndefined();
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, knit: { ...ISLE, yarns: ['white'] } } })!.holds).toEqual({ kind: FABRIC, parts: noMaterials(), goods: goodsOf(ISLE) });
});
