/**
 * 🧵 What a garment is made of: its pieces, laid flat, on the fabric (garment.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  EDGE_SPOTS, MOST, OFF_MOST, PIECE_NAMES, TRAITS, areaOf, asCut, asGarment, asShape, collarAt, hemAt, isInside, longOf, lyingAt, neckAt, nest, onFabric, outlineOf, piecesOf, piecesOn,
  reach, sideOf, sleeveLong, wrongIn, yieldOf, type PieceId, type Shape,
} from './garment';
import { KNIT_H, KNIT_W } from './knit';
import { PATTERNS } from './knitting';

const ANN = { key: 'ann', name: 'Ann' };
const S = (over: Partial<Shape> = {}): Shape => ({ length: 4, hem: 0, sleeve: 6, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0, ...over });

describe('its pieces', () => {
  it('are a front and a back, and sleeves and a collar where there are any', () => {
    expect(piecesOf(S({ sleeve: 0 }))).toEqual(['front', 'back']);
    expect(piecesOf(S({ collar: 1 })).map((id) => PIECE_NAMES[id])).toEqual(['FRONT', 'BACK', 'LEFT SLEEVE', 'RIGHT SLEEVE', 'COLLAR']);
  });

  it('are bigger the longer and the wider it is', () => {
    const area = (id: PieceId, over: Partial<Shape>): number => areaOf(outlineOf(S(over), id).spots);
    for (const trait of ['length', 'hem'] as const) for (let n = 1; n <= MOST[trait]; n++) expect(area('front', { length: 6, [trait]: n })).toBeGreaterThan(area('front', { length: 6, [trait]: n - 1 }));
    for (let n = 2; n <= MOST.sleeve; n++) expect(area('left', { sleeve: n })).toBeGreaterThan(area('left', { sleeve: n - 1 }));
    for (let n = 1; n <= MOST.cuff; n++) expect(area('left', { cuff: n })).toBeGreaterThan(area('left', { cuff: n - 1 }));
    // What the neck is cut out by is gone from the front, and not from the back.
    expect(area('front', { neck: 4 })).toBeLessThan(area('front', { neck: 0 }) - 5);
    expect(area('back', { neck: 4 })).toBeCloseTo(area('back', { neck: 0 }));
    expect(area('front', { neck: 4, vee: 1 })).toBeGreaterThan(area('front', { neck: 4 }));
    expect(outlineOf(S(), 'left').spots).toEqual(outlineOf(S(), 'right').spots);
  });

  it('are as long as they have to be to go around the fox', () => {
    for (const shape of [S(), S({ length: 0 }), S({ length: 10, hem: 6 }), S({ wide: 0 }), S({ wide: 2 })]) {
      const side = sideOf(shape);
      expect(side.at(-1)!.y).toBeCloseTo(hemAt(shape), 2);
      side.slice(1).forEach(({ down, y, r }, i) => expect([down > side[i].down, r > 0.15, y <= side[i].y + 1e-9]).toEqual([true, true, true]));
      expect(outlineOf(shape, 'back').size.h).toBeCloseTo(longOf(shape), 5);
    }
    // To the middle of the side below the arms, and less far where the arm comes out.
    expect([reach(0.45, -0.06), reach(0.4, 0.2) < 1.3]).toEqual([Math.PI / 2, true]);
    expect([neckAt(S({ neck: 3 }), 0, false) > 4, neckAt(S({ neck: 3 }), 0, true), neckAt(S({ neck: 3 }), Math.PI / 2, false)]).toEqual([true, 0, 0]);
    expect(sleeveLong(S())).toBeGreaterThan(14);
    // A collar that stands goes up, and one that lies goes out.
    expect(collarAt(S({ collar: 2 }), 0, 1).y).toBeGreaterThan(collarAt(S({ collar: 2 }), 0, 0).y + 0.05);
    expect(collarAt(S({ collar: 1 }), 0, 1).r).toBeGreaterThan(collarAt(S({ collar: 1 }), 0, 0).r + 0.03);
  });
});

describe('where they lie', () => {
  it('is around their middle, turned in steps of 5°', () => {
    expect(onFabric({ x: 10, y: 20, turn: 0 }, [3, 4])).toEqual([13, 24]);
    const [x, y] = onFabric({ x: 10, y: 20, turn: 18 }, [3, 4]);
    expect([x, y].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([6, 23]);
    expect(isInside(lyingAt(S(), 'front', { x: 30, y: 20, turn: 7 }), [30, 20])).toBe(true);
    expect(isInside(lyingAt(S(), 'front', { x: 30, y: 20, turn: 7 }), [30, 45])).toBe(false);
  });

  it('can’t be over the edge, or on one another', () => {
    const lay = nest(S())!;
    expect([...wrongIn({ shape: S(), lay })]).toEqual([]);
    expect([...wrongIn({ shape: S(), lay: { ...lay, front: { ...lay.front!, x: 2 } } })]).toContain('front');
    expect([...wrongIn({ shape: S(), lay: { ...lay, left: lay.right } })].sort()).toEqual(['left', 'right']);
    expect([...wrongIn({ shape: S(), lay: { ...lay, back: undefined } })]).toEqual(['back']);
    const on = piecesOn({ shape: S(), lay });
    expect(on).toHaveLength(KNIT_W * KNIT_H);
    // As many stitches as they are big.
    expect(on.filter((n) => n > 0).length / on.length).toBeCloseTo(yieldOf({ shape: S() }), 1);
    expect(new Set(on)).toEqual(new Set([0, 1, 2, 3, 4]));
  });

  it('AUTO NEST finds room for what fits, and says so where that is not all', () => {
    const [small, dress] = [S({ length: 0, sleeve: 1 }), S({ length: 8, hem: 4, sleeve: 0 })];
    for (const shape of [small, dress, S({ collar: 1 }), S({ collar: 2, neck: 0 })]) expect([...wrongIn({ shape, lay: nest(shape)! })]).toEqual([]);
    expect(nest(S({ length: 10, hem: 6, sleeve: 6, cuff: 4, collar: 1 }))).toBeNull();
  });
});

describe('what others wrote', () => {
  const cut = { name: 'MINE', by: ANN, shape: S(), lay: nest(S())! };
  const garment = { cut, knit: PATTERNS[2], by: ANN };

  it('is a garment only with all that belongs to one', () => {
    expect([asCut(cut), asGarment(garment)]).toEqual([cut, garment]);
    expect(asGarment({ ...garment, more: 1, cut: { ...cut, more: 1, lay: { ...cut.lay, collar: { x: 1, y: 1, turn: 0 } } } })).toEqual(garment);
    for (const trait of TRAITS) for (const odd of [-1, MOST[trait] + 1, 0.5, '1', undefined]) expect(asShape({ ...S(), [trait]: odd })).toBeNull();
    for (const front of [undefined, { x: -1, y: 3, turn: 0 }, { x: 3, y: 49, turn: 0 }, { x: 3, y: 3, turn: 72 }, { x: 3, y: 3, turn: 1.5 }, { x: NaN, y: 3, turn: 0 }]) expect(asCut({ ...cut, lay: { ...cut.lay, front } })).toBeNull();
    for (const odd of [null, 3, { ...garment, by: 'Ann' }, { ...garment, knit: {} }, { ...garment, cut: {} }]) expect(asGarment(odd)).toBeNull();
    expect(asCut({ ...cut, name: 7 })?.name).toBe('A GARMENT');
  });

  it('has its edges only where they are some', () => {
    const [good, wild] = [Array(EDGE_SPOTS).fill(-0.5), Array(EDGE_SPOTS).fill(OFF_MOST + 0.1)];
    expect(asGarment({ ...garment, edges: { front: good, back: wild, left: [1], collar: good } })).toEqual({ ...garment, edges: { front: good } });
    expect(asGarment({ ...garment, edges: 'x' })).toEqual(garment);
  });
});
