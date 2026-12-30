/**
 * 🧵 A garment around a fox (garmentShape.ts), and its picture (garmentPicture.ts): it is outside of the fur, has the right
 * place of the fabric at each spot, and hangs as it was cut.
 */
import { expect, it } from 'vitest';
import { ARM, DEEP, armBow, bowed, radiusAt } from './foxTorso';
import { EDGE_SPOTS, hemAt, nest, piecesOn, type Cut, type Shape } from './garment';
import { bodyCloth, collarCloth, isLong, join, offAt, shareOf, sleeveCloth, type Cloth } from './garmentShape';
import { KNIT_H, KNIT_W, blank, packStitches } from './knit';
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

it('is as uneven as it was cut, with threads where that is much', () => {
  const cut = cutOf();
  const edge = Array.from({ length: EDGE_SPOTS }, (_, i) => (i % 2 === 0 ? 1 : 0.4));
  const [even, worn] = [bodyCloth(cut), bodyCloth(cut, { front: edge })];
  // (Cut too wide it is too long.)
  expect(lowest(worn)).toBeLessThan(lowest(even) - 0.02);
  expect(worn.faces.length).toBeGreaterThan(even.faces.length);
  expect(bodyCloth(cut, { front: Array(EDGE_SPOTS).fill(0) }).at).toEqual(even.at);
  expect(lowest(sleeveCloth(cut, 1, { right: edge }))).toBeLessThan(lowest(sleeveCloth(cut, 1)) - 0.02);
  expect([offAt([0, 1], 0.25), offAt([0, 1], 0.75), offAt([0, 1], 1.5), offAt(undefined, 0.3)]).toEqual([0.5, 0.5, 1, 0]);
  const [neck, hem] = [shareOf(cut.shape, 'front', 'neck'), shareOf(cut.shape, 'front', 'hem')];
  expect([neck[0], neck[1] < hem[0], hem[1] < 1]).toEqual([0, true, true]);
});

it('its picture has the colours of the fabric, and other ones from behind', () => {
  const cut = cutOf();
  // White, and blue where the back lies.
  const [on, all] = [piecesOn(cut), blank()];
  on.forEach((piece, i) => { all[i] = piece === 2 ? 1 : 0; });
  const knit = { yarns: ['white', 'blue', 'green', 'black'] as const, stitches: packStitches(all) };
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
