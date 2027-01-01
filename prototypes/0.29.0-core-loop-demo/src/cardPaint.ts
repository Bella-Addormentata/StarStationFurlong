/**
 * 📇 What a business card looks like (cards.ts): a bar of ink along one side with the first letter of the name in it, the name, what they do, and a few
 * letters of their key at the foot, as the phone's CONTACTS show them. On the PACK page, and in TYPE as it is made (crtCard.ts).
 *
 * Pinned by cards.test.ts.
 */

import type { BusinessCard } from './cards';
import { fingerprintOf } from './keypair';
import { PIXEL_ADVANCE, PIXEL_CAP, PIXEL_LINE, type PixelSurface } from './pixelFont';
import { coloursOf, heightOf, penOn, setIn, type Colours } from './sheetKit';

/** One of them, in pixels. */
export const CARD = { w: 256, h: 144 } as const;
const BAR = 48;
const EDGE = 12;

/** All of it, CARD big. */
export function paintCard(c2d: PixelSurface, card: BusinessCard, colours: Colours = coloursOf(card)): void {
  const { w, h } = CARD;
  const { paper, ink } = colours;
  const { by, title, line } = card;
  const pen = penOn(c2d);
  pen.fill(paper, 0, 0, w, h);
  pen.fill(ink, 0, 0, BAR, h);
  const scale = 5;
  pen.set({ lines: [[...by.name.toUpperCase()][0]], scale }, paper, 0, Math.round((h - PIXEL_CAP * scale) / 2), BAR);
  pen.fill(ink, BAR + 3, 0, 1, h);
  const [x, wide] = [BAR + EDGE, w - BAR - 2 * EDGE];
  const foot = h - EDGE - PIXEL_LINE + 2;
  const small = line ? setIn(line, wide, 3 * PIXEL_LINE, 1) : null;
  const does = title ? setIn(title.toUpperCase(), wide, 2 * PIXEL_LINE, 2) : null;
  const room = foot - EDGE - 6;
  const name = setIn(by.name, wide, room - heightOf(small) - heightOf(does) - (does ? 8 : 0) - (small ? 6 : 0), 4);
  let y = EDGE + Math.max(0, Math.floor((room - heightOf(name) - heightOf(does) - heightOf(small) - (does ? 8 : 0) - (small ? 6 : 0)) / 2));
  y = pen.set(name, ink, x, y);
  if (does) {
    pen.fill(ink, x, y + 2, wide, 1);
    y = pen.set(does, ink, x, y + 8);
  }
  if (small) pen.set(small, ink, x, y + 6);
  pen.line(`KEY ${fingerprintOf(by.key)}`.slice(0, Math.floor(wide / PIXEL_ADVANCE)), ink, x, foot, wide);
}
