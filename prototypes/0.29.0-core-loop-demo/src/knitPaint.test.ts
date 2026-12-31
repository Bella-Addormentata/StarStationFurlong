/**
 * 🧶 What a knit looks like as fabric (knitPaint.ts).
 */
import { expect, it } from 'vitest';
import { KNIT_H, KNIT_W, PURL, blank, drawn } from './knit';
import { FABRIC_W, STITCH_PX, colorsOf, fabricPixels, glows, lightPixels, looksOf, type YarnLook } from './knitPaint';

const looks = (...colors: number[]): YarnLook[] => colors.map((color) => ({ color }));
const WHITE = 0xffffff;
const pixel = (all: Uint8ClampedArray, x: number, y: number): number[] => [...all.slice((y * FABRIC_W + x) * 4, (y * FABRIC_W + x) * 4 + 4)];
const bright = (all: Uint8ClampedArray, stitch: number, row: number): string => Array.from({ length: STITCH_PX }, (_, x) => (pixel(all, stitch * STITCH_PX + x, row)[0] > 200 ? '#' : '.')).join('');

it('a knit stitch is a V and a purl one a bump, in the colour of its yarn', () => {
  const all = fabricPixels(drawn(blank(), [[1, 0]], PURL), looks(WHITE, 0, 0, 0));
  expect(all).toHaveLength(KNIT_W * KNIT_H * STITCH_PX * STITCH_PX * 4);
  expect([0, 2, 4].map((row) => bright(all, 0, row))).toEqual(['##..##', '.####.', '..##..']);
  expect([0, 2, 4].map((row) => bright(all, 1, row))).toEqual(['......', '######', '.####.']);
  const red = fabricPixels(drawn(blank(), [[2, 0]], 1), looks(0, 0xff0000, 0, 0));
  expect(pixel(red, 2 * STITCH_PX, 0)).toEqual([255, 0, 0, 255]);
  expect(pixel(red, 3 * STITCH_PX, 0)).toEqual([0, 0, 0, 255]);
});

it('a pattern has none yet: its four yarns are four of the screen, the brightest first', () => {
  const light = colorsOf().map((color) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff));
  expect(light).toHaveLength(4);
  expect(light).toEqual([...light].sort((a, b) => b - a));
});

it('has the colours that its yarns were dyed in', () => {
  expect(colorsOf(['white', 'blue', 'white', 'black'])).toEqual([0xf3ecdc, 0x2f62b5, 0xf3ecdc, 0x2b2a30]);
});

it('gold thread glitters: on some of its stitches more than on others, and only where they are brightest', () => {
  const [plain, gold] = [looks(0xd9a62b), looksOf(['gold', 'gold', 'gold', 'gold'])].map((yarns) => fabricPixels(blank(), yarns));
  const more = Array.from({ length: 14 }, (_, stitch) => pixel(gold, stitch * STITCH_PX, 0)[2] - pixel(plain, stitch * STITCH_PX, 0)[2]);
  expect(new Set(more).size).toBeGreaterThan(4);
  expect(Math.min(...more)).toBe(0);
  expect(Math.max(...more)).toBeGreaterThan(100);
  // (In the hollow between its legs it is as any other yarn is.)
  expect(pixel(gold, 2, 0)).toEqual(pixel(plain, 2, 0));
});

it('glowing yarn gives off all of its light, and the rest of the fabric a share of its own', () => {
  const yarns = looksOf(['white', 'glow', 'white', 'white']);
  expect([glows(blank(), yarns), glows(drawn(blank(), [[3, 4]], 1), yarns)]).toEqual([false, true]);
  const all = drawn(blank(), [[1, 0]], 1);
  const [seen, light] = [fabricPixels(all, yarns), lightPixels(all, yarns, 0.5)];
  expect(pixel(light, STITCH_PX, 0)).toEqual(pixel(seen, STITCH_PX, 0));
  expect(pixel(light, 0, 0)).toEqual([...pixel(seen, 0, 0).slice(0, 3).map((n) => Math.round(n / 2)), 255]);
});
