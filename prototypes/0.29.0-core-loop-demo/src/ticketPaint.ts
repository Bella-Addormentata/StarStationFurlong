/**
 * 🎟️ What a ticket looks like (tickets.ts): a strip of paper with a bite out of each end, what it is good for on its stub, and a star punched through
 * that once it was handed in. On the PACK page of the phone (ticketPanel.ts), and in TYPE as the player makes it (crtTicket.ts).
 *
 * Pinned by tickets.test.ts.
 */

import { dateOf } from './news';
import { PIXEL_ADVANCE, PIXEL_LINE, fitPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';
import { coloursOf, heightOf, penOn, setIn, type Colours, type Pen } from './sheetKit';
import { goodFor, type GoodFor, type Ticket } from './tickets';

/** One of them, in pixels. */
export const TICKET = { w: 256, h: 112 } as const;
const STUB = 64;
const EDGE = 8;
/** What there is behind the bites and the hole. */
const BEHIND = '#0b0d14';

/** What it is good for, in squares. */
const SIGNS: Readonly<Record<GoodFor, readonly string[]>> = {
  party: ['....#....', '..#.#.#..', '...###...', '.#######.', '...###...', '..#.#.#..', '....#....', '....#....', '....#....'],
  ride: ['....#....', '...###...', '..##.##..', '..#...#..', '..##.##..', '..#####..', '.#######.', '##.###.##', '...#.#...'],
  drink: ['......##.', '.....#...', '#########', '.#######.', '.#.....#.', '.##...##.', '..#####..', '..#####..', '...###...'],
  thing: ['..##.##..', '.#..#..#.', '..##.##..', '#########', '#...#...#', '#########', '.#..#..#.', '.#..#..#.', '.#######.'],
};
const sign = (pen: Pen, rows: readonly string[], color: string, x: number, y: number, dot: number): void => rows.forEach((row, j) => [...row].forEach((one, i) => {
  if (one === '#') pen.fill(color, x + i * dot, y + j * dot, dot, dot);
}));
const STAR = ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'];

/** All of it, TICKET big. */
export function paintTicket(c2d: PixelSurface, ticket: Ticket, colours: Colours = coloursOf(ticket), behind = BEHIND): void {
  const { w, h } = TICKET;
  const { paper, ink } = colours;
  const { good, title, line, day, by, punched } = ticket;
  const pen = penOn(c2d);
  pen.fill(paper, 0, 0, w, h);
  pen.fill(ink, 3, 3, w - 6, h - 6);
  pen.fill(paper, 5, 5, w - 10, h - 10);
  // The bites.
  const r = 9;
  for (let i = -r; i <= r; i++) {
    const deep = Math.round(Math.sqrt(r * r - i * i));
    pen.fill(behind, 0, h / 2 + i, deep, 1);
    pen.fill(behind, w - deep, h / 2 + i, deep, 1);
  }
  // Where the stub comes off.
  for (let y = 8; y < h - 8; y += 6) pen.fill(ink, STUB, y, 1, 3);
  sign(pen, SIGNS[good], ink, Math.round((STUB - 36) / 2) + 2, Math.round((h - 36) / 2), 4);
  const [x, wide] = [STUB + EDGE, w - STUB - 2 * EDGE - 8];
  let y = EDGE + 2;
  pen.line(goodFor(good).says, ink, x, y, wide);
  y += PIXEL_LINE + 2;
  const foot = h - EDGE - PIXEL_LINE - 1;
  const small = line ? setIn(line, wide, 2 * PIXEL_LINE, 1) : null;
  const big = setIn(title.toUpperCase(), wide, foot - y - heightOf(small) - 4, 4);
  const gap = Math.max(0, Math.floor((foot - y - heightOf(big) - heightOf(small)) / 2));
  y = pen.set(big, ink, x, y + gap, wide);
  if (small) pen.set(small, ink, x, y + 2, wide);
  const date = dateOf(day).replace(/^(\w{3})\w*/, '$1');
  pen.line(fitPixelText(`BY ${by.name.toUpperCase()}`, Math.floor((wide - pixelTextWidth(date) - 6) / PIXEL_ADVANCE)), ink, x, foot, wide);
  pen.line(date, ink, x + wide - pixelTextWidth(date), foot, wide);
  if (punched) sign(pen, STAR, behind, STUB - 27, EDGE + 2, 3);
}
