/**
 * 📒 What a guest book looks like (guestBook.ts), open: whose guests they are on the left, and on the lines at the right who wrote in it last. On its ledge
 * (guestBookBuild.ts), on panels, and in TYPE as it is made (crtSigns.ts), where its lines are empty.
 *
 * Pinned by guestBook.test.ts.
 */

import { PLAIN_GUESTS, type GuestBook } from './guestBook';
import { dateOf } from './news';
import { PIXEL_CAP, PIXEL_LINE, type PixelSurface } from './pixelFont';
import { coloursOf, heightOf, penOn, setIn, type Colours } from './sheetKit';

/** Both of its pages, in pixels. */
export const GUESTS = { w: 352, h: 224 } as const;
const HALF = GUESTS.w / 2;
const EDGE = 14;
/** So many names are on the page at the right, and so far apart. */
export const NAMES = 9;
const ROW = 21;

export function paintGuestBook(c2d: PixelSurface, book: GuestBook, colours: Colours = coloursOf(book), names: readonly string[] = []): void {
  const { paper, ink } = colours;
  const pen = penOn(c2d);
  const wide = HALF - 2 * EDGE;
  pen.fill(paper, 0, 0, GUESTS.w, GUESTS.h);
  // The fold, and a frame on the left page.
  pen.fill(ink, HALF - 1, 0, 2, GUESTS.h);
  pen.fill(ink, 8, 8, HALF - 18, GUESTS.h - 16);
  pen.fill(paper, 10, 10, HALF - 22, GUESTS.h - 20);
  const middle = (text: string, y: number, high: number, most: number): number => pen.set(setIn(text, wide, high, most), ink, EDGE, y, wide);
  if (book.title !== PLAIN_GUESTS) middle(PLAIN_GUESTS, 20, PIXEL_LINE, 1);
  const title = setIn(book.title, wide, 110, 5);
  pen.set(title, ink, EDGE, 40 + Math.floor((110 - heightOf(title)) / 2), wide);
  middle(`SINCE ${dateOf(book.day)}`, 164, 2 * PIXEL_LINE, 1);
  middle(`BY ${book.by.name.toUpperCase()}`, 188, 2 * PIXEL_LINE, 1);
  for (let i = 0; i < NAMES; i++) {
    const y = 16 + (i + 1) * ROW;
    pen.fill(ink, HALF + EDGE, y, wide, 1);
    if (names[i]) pen.line(names[i], ink, HALF + EDGE, y - PIXEL_CAP - 4, wide);
  }
}
