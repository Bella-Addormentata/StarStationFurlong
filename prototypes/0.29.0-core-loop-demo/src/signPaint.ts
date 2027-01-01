/**
 * 🪧 What signs, 🍹 menus, 🎉 banners and 🏷️ labels look like (signs.ts): on a wall (posterBuild.ts), on a crate (crateBuild.ts), on panels, and in TYPE as the
 * player makes them (crtSigns.ts).
 *
 * Pinned by signs.test.ts.
 */

import type { TagWords } from './crateTag';
import { PIXEL_ADVANCE, PIXEL_CAP, PIXEL_LINE, pixelTextWidth, type PixelSurface } from './pixelFont';
import { SHEET, coloursOf, heightOf, penOn, setIn, stamp, type Colours, type Pen } from './sheetKit';
import type { Banner, Dish, Menu, Picto, Sign } from './signs';
import { GOOD_STAMPS } from './ticketPaint';

/** Each of them, in pixels: a sign is as wide as a poster, and a banner as wide as its letters need it. */
export const SIGN = { w: 256, h: 128 } as const;
export const BANNER = { w: 640, h: 104 } as const;
export const TAG = { w: 320, h: 128 } as const;

// ── 🪧 ────────────────────────────────────────────────────────────────────────

const UP = ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...', '...###...', '...###...'];
/** The same, on its side. */
const LEFT = UP.map((_, i) => UP.map((row) => row[i]).join(''));
export const PICTO_STAMPS: Readonly<Record<Picto, readonly string[]>> = {
  up: UP, down: [...UP].reverse(), left: LEFT, right: LEFT.map((row) => [...row].reverse().join('')),
  stop: ['..#####..', '.#######.', '#########', '#########', '#.......#', '#########', '#########', '.#######.', '..#####..'],
  danger: ['....#....', '...###...', '...#.#...', '..##.##..', '..##.##..', '.###.###.', '.#######.', '####.####', '#########'],
  ride: GOOD_STAMPS.ride, drink: GOOD_STAMPS.drink,
};
const DOT = 8;

/** Its ground, and the frame around it if it has one. What there is to write on it with. */
function grounds(pen: Pen, { w, h }: { w: number; h: number }, { paper, ink }: Colours, look: 'plain' | 'frame' | 'dark' | 'flags'): string {
  const [ground, letters] = look === 'dark' ? [ink, paper] : [paper, ink];
  pen.fill(ground, 0, 0, w, h);
  if (look === 'frame' || look === 'dark') {
    pen.fill(letters, 4, 4, w - 8, h - 8);
    pen.fill(ground, 8, 8, w - 16, h - 16);
  }
  return letters;
}

export function paintSign(c2d: PixelSurface, sign: Sign, colours: Colours = coloursOf(sign)): void {
  const { title, line, picto, look } = sign;
  const pen = penOn(c2d);
  const letters = grounds(pen, SIGN, colours, look);
  const edge = 16;
  const beside = picto ? 9 * DOT + 12 : 0;
  if (picto) stamp(pen, PICTO_STAMPS[picto], letters, edge, Math.round((SIGN.h - 9 * DOT) / 2), DOT);
  const [x, wide, high] = [edge + beside, SIGN.w - 2 * edge - beside, SIGN.h - 2 * edge];
  // (All of it is there to read, however long it is: as small as that takes.)
  const small = line ? setIn(line, wide, 3 * PIXEL_LINE, 2) : null;
  const under = small ? heightOf(small) + 6 : 0;
  const big = setIn(title, wide, high - under, 9);
  const y = pen.set(big, letters, x, edge + Math.max(0, Math.floor((high - under - heightOf(big)) / 2)), wide);
  if (small) pen.set(small, letters, x, y + 6, wide);
}

// ── 🎉 ────────────────────────────────────────────────────────────────────────

const FLAG = 32;
export function paintBanner(c2d: PixelSurface, banner: Banner, colours: Colours = coloursOf(banner)): void {
  const { title, look } = banner;
  const { w, h } = BANNER;
  const pen = penOn(c2d);
  const letters = grounds(pen, BANNER, colours, look);
  // (A cord with flags on it along the top, every other one only an outline.)
  const top = look === 'flags' ? 24 : 0;
  if (top > 0) {
    pen.fill(letters, 0, 2, w, 2);
    for (let x = 0; x < w; x += FLAG) {
      for (let y = 0; y < 16; y++) {
        const half = Math.round((1 - y / 16) * (FLAG / 2 - 3));
        if (half > 0) pen.fill(letters, x + FLAG / 2 - half, 4 + y, 2 * half, 1);
        if (half > 2 && y > 0 && (x / FLAG) % 2 === 1) pen.fill(colours.paper, x + FLAG / 2 - half + 2, 4 + y, 2 * half - 4, 1);
      }
    }
  }
  const [edge, over] = [20, top || 10];
  const room = h - over - (top > 0 ? 0 : 10);
  const scale = Math.max(1, Math.min(Math.floor((w - 2 * edge) / ([...title].length * PIXEL_ADVANCE)), Math.floor(room / PIXEL_LINE)));
  pen.set({ lines: [title], scale }, letters, edge, over + Math.floor((room - PIXEL_LINE * scale) / 2), w - 2 * edge);
}

// ── 🍹 ────────────────────────────────────────────────────────────────────────

/** Where one line of it goes, at that size: what it is at the left, what it costs at the right, on a row of its own if there is no room beside it. */
function rowsFor({ name, price = '' }: Dish, scale: number, wide: number): number {
  return price && pixelTextWidth(name, scale) + pixelTextWidth(price, scale) + 2 * PIXEL_ADVANCE * scale > wide ? 2 : 1;
}
export function paintMenu(c2d: PixelSurface, menu: Menu, { paper, ink }: Colours = coloursOf(menu)): void {
  const { title, dishes, by } = menu;
  const { w, h } = SHEET;
  const pen = penOn(c2d);
  pen.fill(paper, 0, 0, w, h);
  const [edge, foot] = [16, h - 20];
  const wide = w - 2 * edge;
  pen.fill(ink, 6, 6, w - 12, 2);
  pen.fill(ink, 6, h - 8, w - 12, 2);
  let y = pen.set(setIn(title, wide, 56, 5), ink, edge, 16, wide) + 4;
  pen.fill(ink, edge, y, wide, 2);
  pen.fill(ink, edge, y + 4, wide, 1);
  y += 12;
  const rows = (scale: number): number => dishes.reduce((sum, dish) => sum + rowsFor(dish, scale, wide), 0);
  const gap = 6;
  const scale = [3, 2].find((one) => dishes.every(({ name, price = '' }) => Math.max(pixelTextWidth(name, one), pixelTextWidth(price, one)) <= wide) && rows(one) * PIXEL_LINE * one + dishes.length * gap <= foot - y) ?? 1;
  y += Math.max(0, Math.floor((foot - y - rows(scale) * PIXEL_LINE * scale - dishes.length * gap) / 3));
  for (const dish of dishes) {
    const { name, price } = dish;
    pen.set({ lines: [name], scale }, ink, edge, y);
    if (price) {
      const [two, at] = [rowsFor(dish, scale, wide) === 2, w - edge - pixelTextWidth(price, scale)];
      if (two) y += PIXEL_LINE * scale;
      pen.set({ lines: [price], scale }, ink, at, y);
      // Dots, from the one to the other.
      for (let x = two ? edge + 2 * scale : edge + pixelTextWidth(name, scale) + 3 * scale; x < at - 3 * scale; x += 4 * scale) pen.fill(ink, x, y + (PIXEL_CAP - 1) * scale, scale, scale);
    }
    y += PIXEL_LINE * scale + gap;
  }
  const who = `BY ${by.name}`;
  pen.line(who, ink, Math.max(edge, w - edge + 1 - pixelTextWidth(who)), foot, wide);
}

// ── 🏷️ ────────────────────────────────────────────────────────────────────────

/** On a crate there is no more to one than its words. */
export function paintTag(c2d: PixelSurface, tag: TagWords, colours: Colours = coloursOf(tag)): void {
  const { title, line } = tag;
  const { w, h } = TAG;
  const pen = penOn(c2d);
  const { paper, ink } = colours;
  pen.fill(paper, 0, 0, w, h);
  pen.fill(ink, 0, 0, w, 14);
  pen.fill(ink, 0, h - 6, w, 6);
  const [edge, top, end] = [14, 20, h - 12];
  const small = line ? setIn(line, w - 2 * edge, 2 * PIXEL_LINE * 2, 2) : null;
  const under = small ? heightOf(small) + 4 : 0;
  const big = setIn(title, w - 2 * edge, end - top - under, 8);
  const y = pen.set(big, ink, edge, top + Math.max(0, Math.floor((end - top - under - heightOf(big)) / 2)), w - 2 * edge);
  if (small) pen.set(small, ink, edge, y + 4, w - 2 * edge);
}
