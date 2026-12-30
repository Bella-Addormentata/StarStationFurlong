/**
 * 🧶 What a knit looks like as fabric (knitPaint.ts).
 */
import { expect, it } from 'vitest';
import { KNIT_H, KNIT_W, PURL, blank, drawn } from './knit';
import { FABRIC_W, STITCH_PX, colorsOf, fabricPixels } from './knitPaint';

const WHITE = 0xffffff;
const pixel = (all: Uint8ClampedArray, x: number, y: number): number[] => [...all.slice((y * FABRIC_W + x) * 4, (y * FABRIC_W + x) * 4 + 4)];
const bright = (all: Uint8ClampedArray, stitch: number, row: number): string => Array.from({ length: STITCH_PX }, (_, x) => (pixel(all, stitch * STITCH_PX + x, row)[0] > 200 ? '#' : '.')).join('');

it('a knit stitch is a V and a purl one a bump, in the colour of its yarn', () => {
  const all = fabricPixels(drawn(blank(), [[1, 0]], PURL), [WHITE, 0, 0, 0]);
  expect(all).toHaveLength(KNIT_W * KNIT_H * STITCH_PX * STITCH_PX * 4);
  expect([0, 2, 4].map((row) => bright(all, 0, row))).toEqual(['##..##', '.####.', '..##..']);
  expect([0, 2, 4].map((row) => bright(all, 1, row))).toEqual(['......', '######', '.####.']);
  const red = fabricPixels(drawn(blank(), [[2, 0]], 1), [0, 0xff0000, 0, 0]);
  expect(pixel(red, 2 * STITCH_PX, 0)).toEqual([255, 0, 0, 255]);
  expect(pixel(red, 3 * STITCH_PX, 0)).toEqual([0, 0, 0, 255]);
});

it('has the colours that its yarns were dyed in', () => {
  expect(colorsOf(['white', 'blue', 'white', 'black'])).toEqual([0xf3ecdc, 0x2f62b5, 0xf3ecdc, 0x2b2a30]);
});
