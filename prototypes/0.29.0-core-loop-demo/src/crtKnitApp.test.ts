/**
 * 🧶 KNIT-CAD's window: where a stitch is on its grid, and what it says (crtKnitApp.ts). What its tools do is in
 * knitEditor.test.ts.
 */
import { expect, it } from 'vitest';
import { cellFor } from './crtCad';
import { aboutDye, dyeWord, nearestStitch, needleAndRow, paintKnitOnTube, stitchAt, takesWords } from './crtKnitApp';
import type { CrtScreenSurface } from './crtDeskScreen';
import { DYES, dyeOf, packStitches, startWith, takesOf } from './knit';

it('the grid is as big as there is room for, and never too small to hit', () => {
  expect(cellFor(24 + 64 * 9 + 2, 900)).toBe(9);
  expect(cellFor(5000, 14 + 48 * 7 + 5)).toBe(7);
  expect([cellFor(100, 100), cellFor(NaN, 100), cellFor(9000, 9000)]).toEqual([3, 3, 16]);
});

it('finds the stitch under the pointer, and the nearest for a stroke that has left', () => {
  expect([stitchAt(24, 14, 8), stitchAt(24 + 63 * 8 + 7, 14 + 47 * 8 + 7, 8)]).toEqual([[0, 0], [63, 47]]);
  expect([stitchAt(23, 14, 8), stitchAt(24, 13, 8), stitchAt(24 + 64 * 8, 20, 8), stitchAt(30, 14 + 48 * 8, 8)]).toEqual([null, null, null, null]);
  expect([nearestStitch(-50, 9999, 8), nearestStitch(9999, 30, 8)]).toEqual([[0, 47], [63, 2]]);
  // The first row is at the bottom, as on a machine.
  expect([needleAndRow([0, 47]), needleAndRow([31, 24])]).toEqual(['N:01 R:01', 'N:32 R:24']);
});

it('says what the machine takes', () => {
  const stitches = packStitches(startWith('FAIR ISLE'));
  expect(takesWords(takesOf({ yarns: ['white', 'white', 'white', 'white'], stitches }))).toEqual(['4 COTTON']);
  expect(takesWords(takesOf({ yarns: ['white', 'rust', 'green', 'black'], stitches }))).toEqual(['4 COTTON', '1 IRON ORE', '1 COPPER ORE', '1 CO₂']);
  expect(DYES.map(dyeWord)).toEqual(['NOTHING MORE', '1 IRON ORE', '1 IRON ORE AND 1 ANORTHITE', '1 COPPER ORE', '1 SILICA, 1 COPPER ORE AND 1 ANORTHITE', '1 CO₂', '1 COBALT ORE', '1 GOLD', '1 WILLEMITE']);
});

it('says where a rare color is dug, and when', () => {
  const now = Date.UTC(2026, 11, 30, 12);
  expect(aboutDye(dyeOf('rust'), now)).toBe('RUST RED: 1 IRON ORE');
  expect(aboutDye(dyeOf('gold'), now)).toMatch(/^GOLD THREAD: 1 GOLD, AT THE SILENT RING FROM JAN \d+, \d\d:\d\d$/);
  expect(aboutDye(dyeOf('glow'), now)).toMatch(/^GLOWING GREEN: 1 WILLEMITE, ON HALF CROWN FROM JAN /);
});

it('the tube in the room has it small, inside its window', () => {
  const boxes: number[][] = [];
  const surface = { fillStyle: '', globalAlpha: 1, fillRect: (...box: number[]) => { boxes.push(box); } } as unknown as CrtScreenSurface;
  const rect = { x: 40, y: 20, w: 200, h: 150 };
  paintKnitOnTube(surface, rect);
  expect(boxes.length).toBeGreaterThan(64 * 48);
  for (const [x, y, w, h] of boxes) expect(x >= rect.x && y >= rect.y && x + w <= rect.x + rect.w && y + h <= rect.y + rect.h).toBe(true);
});
