/**
 * 🧵 A garment around a fox (garmentShape.ts), and its picture (garmentPicture.ts): it is outside of the fur, has the right
 * place of the fabric at each spot, and hangs as it was cut.
 */
import { expect, it } from 'vitest';
import { ARM, DEEP, armBow, bowed, radiusAt } from './foxTorso';
import { EDGE_SPOTS, hemAt, nest, piecesOn, type Cut, type Shape } from './garment';
import { bodyCloth, collarCloth, isLong, join, offAt, shareOf, sleeveCloth, strideOf, type Cloth } from './garmentShape';
import { KNIT_H, KNIT_W, blank, packStitches, type Seen, type YarnNo, type Yarns } from './knit';
import { plain } from './yarn';
import { paintGarment } from './garmentPicture';

const cutOf = (over: Partial<Shape> = {}): Pick<Cut, 'shape' | 'lay'> => {
  const shape: Shape = { length: 4, hem: 0, sleeve: 6, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0, ...over };
  return { shape, lay: nest(shape)! };
};
const spots = ({ at }: Cloth): Array<[number, number, number]> => Array.from({ length: at.length / 3 }, (_, i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]);
const lowest = (cloth: Cloth): number => Math.min(...spots(cloth).map(([, y]) => y));
const ALL = [cutOf(), cutOf({ length: 8, hem: 4, sleeve: 0, neck: 3, vee: 1 }), cutOf({ length: 0, wide: 2, sleeve: 2, cuff: 4 }), cutOf({ collar: 1, sleeve: 0 }), cutOf({ collar: 2, sleeve: 0, neck: 0, wide: 0 })];

it('is outside of the fur all around', () => {
  for (const cut of ALL) {
    for (const [x, y, z] of spots(bodyCloth(cut))) {
      const [r, a] = [radiusAt(y), Math.atan2(x, z / DEEP)];
      if (r === 0) continue;
      const fur = Math.hypot(r * Math.sin(a), bowed(y, r * Math.cos(a) * DEEP));
      expect(Math.hypot(x, z)).toBeGreaterThan(fur - 0.012);
    }
    if (cut.shape.sleeve === 0) continue;
    for (const side of [-1, 1] as const) {
      for (const [x, y, z] of spots(sleeveCloth(cut, side))) if (y < -0.05 && -y < ARM.long) expect(Math.hypot(x - side * armBow(-y), z)).toBeGreaterThan(ARM.thick[1]);
    }
  }
});

it('has of the fabric what lies under its pieces', () => {
  for (const cut of ALL) {
    const on = piecesOn(cut);
    /** Is a piece there, or beside it (its edge goes through stitches)? */
    const near = (u: number, v: number): boolean => [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => {
      const [x, y] = [Math.floor(u * KNIT_W) + dx, Math.floor((1 - v) * KNIT_H) + dy];
      return x >= 0 && y >= 0 && x < KNIT_W && y < KNIT_H && on[y * KNIT_W + x] > 0;
    }));
    const cloth = join(bodyCloth(cut), ...(cut.shape.sleeve > 0 ? [sleeveCloth(cut, -1), sleeveCloth(cut, 1)] : []), ...(cut.shape.collar > 0 ? [collarCloth(cut)] : []));
    for (let i = 0; i < cloth.on.length; i += 2) expect(near(cloth.on[i], cloth.on[i + 1])).toBe(true);
    expect(Math.max(...cloth.faces)).toBe(cloth.at.length / 3 - 1);
  }
});

it('hangs down as far as it is long, and lies in the lap of a fox that sits', () => {
  const dress = cutOf({ length: 9, hem: 3, sleeve: 0 });
  expect(lowest(bodyCloth(dress))).toBeCloseTo(hemAt(dress.shape), 2);
  expect(lowest(bodyCloth(dress, {}, true))).toBeGreaterThan(-0.36);
  expect([isLong(dress.shape), isLong(cutOf({ length: 2 }).shape)]).toEqual([true, false]);
});

/** A knit of that yarn on those pieces, the first of them 1, between these places down from their tops, and else of the first. */
const knitOf = (cut: Pick<Cut, 'shape' | 'lay'>, stretchy: YarnNo[], on: (stitch: number, piece: number) => YarnNo): Seen => {
  const [pieces, all] = [piecesOn(cut), blank()];
  pieces.forEach((piece, i) => { all[i] = on(i, piece); });
  return { yarns: ([0, 1, 2, 3] as const).map((no) => plain('white', stretchy.includes(no) ? 'synthetic' : 'cotton')) as unknown as Yarns, stitches: packStitches(all) };
};
/** How wide it is at that height. */
const wideAt = (cloth: Cloth, y: number): number => Math.max(...spots(cloth).filter((spot) => Math.abs(spot[1] - y) < 0.03).map(([x]) => Math.abs(x)));

it('lies close to the fox where synthetic yarn goes around it, and nowhere else', () => {
  const dress = cutOf({ length: 7, hem: 4, sleeve: 0, neck: 0 });
  const [cotton, all] = [[], [0 as const]].map((stretchy) => bodyCloth(dress, { knit: knitOf(dress, stretchy, () => 0) }));
  expect(bodyCloth(dress)).toEqual(cotton);
  for (const [x, y, z] of spots(all)) {
    if (y < -0.28 || y > 0.2) continue;
    const [r, a] = [radiusAt(y), Math.atan2(x, z / DEEP)];
    const off = Math.hypot(x, z) - Math.hypot(r * Math.sin(a), bowed(y, r * Math.cos(a) * DEEP));
    expect([off > -0.012, off < 0.035], `${x} ${y} ${z}`).toEqual([true, true]);
  }
  // (Its legs are 0.34 m to the side.)
  expect([wideAt(cotton, -0.45) > 0.5, wideAt(all, -0.45) < 0.37, wideAt(all, -0.45) > 0.34]).toEqual([true, true, true]);
  expect(lowest(all)).toBeCloseTo(lowest(cotton), 5);
  // A band around its hem draws in only that.
  const { front, back } = dress.lay;
  const isLow = (i: number, piece: number): boolean => {
    const at = [front, back][piece - 1];
    const [dx, dy] = at ? [(i % KNIT_W) - at.x, Math.floor(i / KNIT_W) - at.y] : [0, 0];
    return (at?.turn === 0 ? dy : -dx) > 9;
  };
  const band = bodyCloth(dress, { knit: knitOf(dress, [1], (i, piece) => (piece > 0 && isLow(i, piece) ? 1 : 0)) });
  expect(wideAt(band, lowest(band))).toBeLessThan(0.4);
  expect(wideAt(band, -0.2)).toBeCloseTo(wideAt(cotton, -0.2), 3);
  // Of the front alone, not even so much of it draws in as much.
  const some = bodyCloth(dress, { knit: knitOf(dress, [1], (i, piece) => (piece > 0 && i % 8 === 0 ? 1 : 0)) });
  expect([wideAt(some, -0.4) < wideAt(cotton, -0.4), wideAt(some, -0.4) > wideAt(all, -0.4)]).toEqual([true, true]);
});

it('has a sleeve that lies close to the arm of it, by itself', () => {
  const cut = cutOf({ length: 0, sleeve: 4, cuff: 4 });
  const knit = knitOf(cut, [1], (_, piece) => (piece === 4 ? 1 : 0));
  const thick = (side: -1 | 1): number => Math.max(...spots(sleeveCloth(cut, side, { knit })).filter(([, y]) => y < -0.05).map(([x, y, z]) => Math.hypot(x - side * armBow(-y), z)));
  expect([thick(-1) > 0.2, thick(1) < 0.15, thick(1) > 0.13]).toEqual([true, true, true]);
});

it('gives way to the legs as the fox walks, and hangs as before where they do not reach', () => {
  const cut = cutOf({ length: 9, hem: 3, sleeve: 0, neck: 0 });
  const tight = bodyCloth(cut, { knit: { ...knitOf(cut, [0], () => 0) } });
  const after = (rest: Cloth, legs: [number, number]): Array<[number, number, number]> => { const at = [...rest.at]; strideOf(rest.at, legs, 0.01, at); return spots({ ...rest, at }); };
  expect(after(tight, [0, 0])).toEqual(spots(tight));
  for (const legs of [[0.78, -0.78], [-0.4, 0.4], [-0.78, 0.3]] as Array<[number, number]>) {
    const strode = after(tight, legs);
    // Each ring around it: the front from the left to the right, and the back from there.
    for (let row = 0; row <= 26; row++) {
      const ring = [...strode.slice(row * 25, row * 25 + 25), ...strode.slice((27 + row) * 25, (27 + row) * 25 + 25)];
      const down = -0.3 - ring[0][1];
      if (down < 0.02 || Math.abs(ring[30][1] - ring[0][1]) > 1e-6) continue;
      legs.forEach((turn, i) => {
        for (let a = 0; a < 6.28; a += 0.2) {
          const [x, z] = [(i === 0 ? -0.17 : 0.17) + 0.15 * Math.sin(a), -Math.tan(turn) * down + 0.15 * Math.cos(a)];
          const inside = ring.reduce((is, [xi, , zi], n) => { const [xj, , zj] = ring[(n + 49) % 50]; return zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi ? !is : is; }, false);
          expect(inside, `${legs} ${down.toFixed(2)} ${x.toFixed(2)} ${z.toFixed(2)}`).toBe(true);
        }
      });
    }
  }
  // (A small step is not felt in a wide skirt.)
  expect(after(bodyCloth(cut), [0.1, -0.1])).toEqual(spots(bodyCloth(cut)));
});

it('is as uneven as it was cut, with threads where that is much', () => {
  const cut = cutOf();
  const edge = Array.from({ length: EDGE_SPOTS }, (_, i) => (i % 2 === 0 ? 1 : 0.4));
  const [even, worn] = [bodyCloth(cut), bodyCloth(cut, { edges: { front: edge } })];
  // (Cut too wide it is too long.)
  expect(lowest(worn)).toBeLessThan(lowest(even) - 0.02);
  expect(worn.faces.length).toBeGreaterThan(even.faces.length);
  expect(bodyCloth(cut, { edges: { front: Array(EDGE_SPOTS).fill(0) } }).at).toEqual(even.at);
  expect(lowest(sleeveCloth(cut, 1, { edges: { right: edge } }))).toBeLessThan(lowest(sleeveCloth(cut, 1)) - 0.02);
  expect([offAt([0, 1], 0.25), offAt([0, 1], 0.75), offAt([0, 1], 1.5), offAt(undefined, 0.3)]).toEqual([0.5, 0.5, 1, 0]);
  const [neck, hem] = [shareOf(cut.shape, 'front', 'neck'), shareOf(cut.shape, 'front', 'hem')];
  expect([neck[0], neck[1] < hem[0], hem[1] < 1]).toEqual([0, true, true]);
});

it('its picture has the colours of the fabric, and other ones from behind', () => {
  const cut = cutOf();
  // White, and blue where the back lies.
  const [on, all] = [piecesOn(cut), blank()];
  on.forEach((piece, i) => { all[i] = piece === 2 ? 1 : 0; });
  const knit = { yarns: [plain('white'), plain('blue'), plain('green'), plain('black')] as const, stitches: packStitches(all) };
  const [w, h] = [80, 100];
  const blue = (back: boolean): number => {
    const px = paintGarment({ w, h }, { cut, knit: knit as never }, { back });
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 0 && px[i + 2] > px[i] * 1.6) n++;
    return n;
  };
  expect(blue(true)).toBeGreaterThan(300);
  expect(blue(false)).toBeLessThan(blue(true) / 5);
});
