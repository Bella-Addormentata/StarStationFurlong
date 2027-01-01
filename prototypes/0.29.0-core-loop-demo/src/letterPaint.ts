/**
 * ✉️ What a letter looks like for as long as it is shut (letters.ts): an envelope, with a stamp, whom it is for and who it is from, and the seal on
 * its flap. It is on the PACK page of the phone (letterPanel.ts) and on the desk computer's tube in the room (crtLetter.ts).
 *
 * Pinned by letters.test.ts.
 */

import type { Letter } from './letters';
import { PIXEL_ADVANCE, PIXEL_LINE, fitPixelText, type PixelSurface } from './pixelFont';
import { heightOf, penOn, setIn, type Colours } from './sheetKit';

/** One of them, in pixels. */
export const ENVELOPE = { w: 256, h: 160 } as const;
export const MAIL: Colours & { wax: string } = { paper: '#efe6cf', ink: '#4a3a26', wax: '#a8322a' };
const EDGE = 10;
const STAMP = { w: 34, h: 40 } as const;
const SEAL = 13;

/** All of it, ENVELOPE big. */
export function paintEnvelope(c2d: PixelSurface, { to, by }: Pick<Letter, 'to' | 'by'>, { paper, ink, wax }: typeof MAIL = MAIL): void {
  const { w, h } = ENVELOPE;
  const pen = penOn(c2d);
  pen.fill(ink, 0, 0, w, h);
  pen.fill(paper, 2, 2, w - 4, h - 4);
  // The flap: two lines that meet in the middle, under the seal.
  const tip = Math.round(h * 0.42);
  for (let y = 2; y < tip; y++) {
    const x = Math.round((y / tip) * (w / 2));
    for (const at of [x - 2, w - x - 1]) pen.fill(ink, at, y, 3, 1);
  }
  const round = (color: string, r: number): void => {
    for (let y = -r; y <= r; y++) {
      const half = Math.round(Math.sqrt(r * r - y * y));
      pen.fill(color, w / 2 - half, tip + y, 2 * half, 1);
    }
  };
  round(wax, SEAL);
  // A star in the wax.
  for (let i = -7; i <= 7; i++) {
    const half = 7 - Math.abs(i);
    pen.fill(paper, w / 2 - Math.ceil(half / 3), tip + i, Math.max(1, 2 * Math.ceil(half / 3)), 1);
    pen.fill(paper, w / 2 + i, tip - Math.ceil(half / 3), 1, Math.max(1, 2 * Math.ceil(half / 3)));
  }
  // The stamp: a planet with a ring.
  const [x, y] = [w - EDGE - STAMP.w, EDGE];
  pen.fill(ink, x, y, STAMP.w, STAMP.h);
  pen.fill(paper, x + 2, y + 2, STAMP.w - 4, STAMP.h - 4);
  const [cx, cy, r] = [x + STAMP.w / 2, y + STAMP.h / 2, 9];
  for (let i = -r; i <= r; i++) pen.fill(wax, cx - Math.round(Math.sqrt(r * r - i * i)), cy + i, 2 * Math.round(Math.sqrt(r * r - i * i)), 1);
  for (let i = -13; i < 13; i++) pen.fill(ink, cx + i, cy - Math.round(i / 4), 1, 2);
  // Who it is from, as small as that is, and whom it is for.
  const inside = w - 2 * EDGE;
  pen.line(fitPixelText(`FROM ${by.name.toUpperCase()}`, Math.floor((inside - STAMP.w - 8) / PIXEL_ADVANCE)), ink, EDGE, EDGE - 2, inside - STAMP.w - 8);
  const room = { y: tip + SEAL + 4, h: h - tip - SEAL - 4 - EDGE };
  pen.set({ lines: ['FOR'], scale: 1 }, ink, EDGE, room.y, inside);
  const name = setIn(to.name.toUpperCase(), inside, room.h - PIXEL_LINE, 4);
  pen.set(name, ink, EDGE, room.y + PIXEL_LINE + Math.max(0, Math.floor((room.h - PIXEL_LINE - heightOf(name)) / 2)), inside);
}
