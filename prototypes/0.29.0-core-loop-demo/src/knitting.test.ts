/**
 * 🧶 What a KNITTING MACHINE takes, how far it is, and what others write of it (knitting.ts).
 */
import { expect, it } from 'vitest';
import { asCrateLabel, boxOf, madeOf } from './crates';
import { FABRIC, asPattern, dyed } from './knit';
import { COLOURS, KNITS } from './knitTestKit';
import { KNIT_MS, PATTERNS, ROW_MS, asKnitting, canKnit, goodsOf, isKnitted, isPattern, knitOf, rowsDone } from './knitting';
import { noMaterials } from './moduleBuild';
import { noOre } from './ore';

const ANN = { key: 'ann-key', name: 'Ann' };
const [PLAIN, , ISLE] = KNITS;

it('comes with patterns that make sense, for whoever has drawn none', () => {
  for (const pattern of PATTERNS) expect(asPattern(pattern), pattern.name).toEqual(pattern);
  expect(PATTERNS.map(isPattern)).toEqual([true, true, true]);
  expect(isPattern({ by: ANN })).toBe(false);
});

it('takes four spools for any piece, of the yarns that are in it', () => {
  const [white, rust, blue, black] = COLOURS;
  expect(goodsOf(PLAIN)).toEqual({ ...noOre(), [white]: 4 });
  expect(goodsOf(ISLE)).toEqual({ ...noOre(), [white]: 1, [rust]: 1, [blue]: 1, [black]: 1 });
  // Of the same yarn on two places it takes as much as of both.
  expect(goodsOf(dyed(PATTERNS[2], [white, white, rust, rust]))).toEqual({ ...noOre(), [white]: 2, [rust]: 2 });
});

it('is made of the yarns that are on the machine, and of nothing where one that is in it is missing', () => {
  const [white, rust, blue, black] = COLOURS;
  const on = { ...noOre(), [white]: 1, [rust]: 1, [blue]: 1, [black]: 1 };
  expect(knitOf(PATTERNS[2], COLOURS)).toEqual(ISLE);
  expect([knitOf(PATTERNS[2], [white, rust, blue, null]), knitOf(PATTERNS[0], [null, rust, null, null])]).toEqual([null, null]);
  // (One that isn't in it is nobody's business.)
  expect(knitOf(PATTERNS[0], [rust, null, null, null])).toEqual(dyed(PATTERNS[0], [rust, white, white, white]));
  expect([canKnit(ISLE, on), canKnit(ISLE, { ...on, [blue]: 0 }), canKnit(PLAIN, on), canKnit(PLAIN, { ...on, [white]: 4 }), canKnit(null, on)]).toEqual([true, false, false, true, false]);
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
  expect(boxOf({ label, ore: { ...goodsOf(ISLE), [COLOURS[0]]: 0 } })).toBeNull();
  // Without anything in it there is no box, and a knit that makes no sense is none.
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, goods: noOre() } })!.holds).toBeUndefined();
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, goods: { ...noOre(), cotton: 51 } } })!.holds).toBeUndefined();
  expect(asCrateLabel({ by: ANN, at: 5, opens: [], holds: { ...holds, knit: { ...ISLE, yarns: [COLOURS[0]] } } })!.holds).toEqual({ kind: FABRIC, parts: noMaterials(), goods: goodsOf(ISLE) });
});
