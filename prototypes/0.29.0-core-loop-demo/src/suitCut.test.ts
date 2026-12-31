/** 👩‍🚀 The pieces that a space suit is sewn of (suitCut.ts, garment.ts), and that a FABRIC CUTTER's table has room for them. */
import { expect, it } from 'vitest';
import { suitCuts } from './cuts';
import { areaOf, asCut, asShape, outlineOf, piecesOf, shapeKey, wrongIn, yieldOf } from './garment';
import { SUIT_LAYERS, SUIT_PIECES, isSuitLayer, suitHalf } from './suitCut';

it('are six for each of its three layers, and lie on the fabric without touching', () => {
  expect(suitCuts().map(({ shape }) => shape.suit)).toEqual([...SUIT_LAYERS]);
  for (const cut of suitCuts()) {
    expect(piecesOf(cut.shape)).toEqual([...SUIT_PIECES]);
    expect([...wrongIn(cut)]).toEqual([]);
    expect(asCut(JSON.parse(JSON.stringify(cut)))).toEqual(cut);
  }
  // It is most of a roll: nothing is as big.
  expect(yieldOf(suitCuts()[2])).toBeGreaterThan(0.55);
  expect(new Set(suitCuts().map(({ shape }) => shapeKey(shape))).size).toBe(3);
});

it('are smaller for what goes under another', () => {
  const size = suitCuts().map(({ shape }) => areaOf(outlineOf(shape, 'front').spots));
  expect(size[0]).toBeLessThan(size[1]);
  expect(size[1]).toBeLessThan(size[2]);
});

it('say how wide each is all the way down', () => {
  for (const piece of SUIT_PIECES) {
    const { long, wide, top } = suitHalf('outer', piece);
    expect(long).toBeGreaterThan(10);
    for (let v = 0.05; v <= 1; v += 0.05) expect(wide(v), `${piece} ${v}`).toBeGreaterThan(1.5);
    expect(top(-0.4)).toBeCloseTo(top(0.4));
  }
});

it('are of no other layer than those', () => {
  const { shape } = suitCuts()[0];
  expect([isSuitLayer('outer'), isSuitLayer('hat'), asShape({ ...shape, suit: 'hat' }), asShape(shape)]).toEqual([true, false, null, shape]);
});
