/**
 * 🧶 What a knit looks like as fabric (knitPaint.ts).
 */
import { expect, it } from 'vitest';
import { KNIT_H, KNIT_W, PURL, blank, drawn } from './knit';
import { FABRIC_W, STITCH_PX, UNDYED, fabricPixels, glows, lightPixels, lookAt, looksOf } from './knitPaint';
import { kindOf, plain, type YarnLook } from './yarn';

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
  const light = looksOf({}).map(({ color }) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff));
  expect(light).toHaveLength(4);
  expect(light).toEqual([...light].sort((a, b) => b - a));
  // On a machine with too few of them it is like that where one is missing.
  expect(looksOf({ yarns: [plain('blue'), null, null, null] })).toEqual([{ color: 0x2f62b5 }, ...UNDYED.slice(1)]);
});

it('tweed has flecks of its other colour, here and there, and as many wherever one looks', () => {
  const [tweed] = looksOf({ yarns: [kindOf({ fiber: 'cotton', dye: 'rust', shade: 'normal', fleck: 'blue', silky: false, fluffy: false }), null, null, null] });
  const flecks = (from: number): number => Array.from({ length: 32 * KNIT_H }, (_, i) => lookAt(tweed, from + (i % 32), Math.floor(i / 32)).color).filter((color) => color === 0x2f62b5).length;
  for (const from of [0, 32]) expect(flecks(from) / (32 * KNIT_H)).toBeCloseTo(0.2, 1);
  expect(pixel(fabricPixels(blank(), [tweed, tweed, tweed, tweed]), 0, 0)).toHaveLength(4);
});

it('smooth yarn shines a little, and fluffy yarn has hardly any gaps', () => {
  const kinds = [plain('blue'), plain('blue', 'synthetic'), kindOf({ fiber: 'cotton', dye: 'blue', shade: 'normal', fleck: null, silky: false, fluffy: true })];
  const [cotton, smooth, fluffy] = kinds.map((kind) => fabricPixels(blank(), looksOf({ yarns: [kind, null, null, null] })));
  expect(pixel(smooth, 0, 0)[0]).toBeGreaterThan(pixel(cotton, 0, 0)[0]);
  // (The third one is a hollow.)
  expect(pixel(cotton, 2, 0)[2]).toBeLessThan(pixel(smooth, 2, 0)[2]);
  expect(pixel(smooth, 2, 0)[2]).toBeLessThan(pixel(fluffy, 2, 0)[2]);
});

it('gold thread glitters: on some of its stitches more than on others, and only where they are brightest', () => {
  const [matt, gold] = [looks(0xd9a62b), looksOf({ yarns: [plain('gold'), null, null, null] })].map((yarns) => fabricPixels(blank(), yarns));
  const more = Array.from({ length: 14 }, (_, stitch) => pixel(gold, stitch * STITCH_PX, 0)[2] - pixel(matt, stitch * STITCH_PX, 0)[2]);
  expect(new Set(more).size).toBeGreaterThan(4);
  expect(Math.min(...more)).toBe(0);
  expect(Math.max(...more)).toBeGreaterThan(100);
  // (In the hollow between its legs it is as any other yarn is.)
  expect(pixel(gold, 2, 0)).toEqual(pixel(matt, 2, 0));
});

it('glowing yarn gives off all of its light, and the rest of the fabric a share of its own', () => {
  const yarns = looksOf({ yarns: [plain('white'), plain('glow'), null, null] });
  expect([glows(blank(), yarns), glows(drawn(blank(), [[3, 4]], 1), yarns)]).toEqual([false, true]);
  const all = drawn(blank(), [[1, 0]], 1);
  const [seen, light] = [fabricPixels(all, yarns), lightPixels(all, yarns, 0.5)];
  expect(pixel(light, STITCH_PX, 0)).toEqual(pixel(seen, STITCH_PX, 0));
  expect(pixel(light, 0, 0)).toEqual([...pixel(seen, 0, 0).slice(0, 3).map((n) => Math.round(n / 2)), 255]);
});
