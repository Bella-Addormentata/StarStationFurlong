/**
 * 📰 What a newspaper looks like (news.ts): the name of the paper over all of it, the headline, a picture with the story beside it, and what the MARKET
 * said, in black on white.
 *
 * Pinned by news.test.ts.
 */

import { dateOf, type News } from './news';
import { PIXEL_ADVANCE, PIXEL_LINE, fitPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';
import { DOTS } from './posters';
import { SHEET, coloursOf, heightOf, penOn, setIn, type Colours } from './sheetKit';

const EDGE = 8;
const INSIDE = SHEET.w - 2 * EDGE;
const END = SHEET.h - 6;

export const [MARKET_HEAD, JOBS_HEAD] = ['ON THE MARKET', 'TO BE BROUGHT'];
export const NO_NEWS = 'No word from the market today.';

export function paintNews(c2d: PixelSurface, { title, head, story, picture, day, market, jobs, by }: News, { paper, ink }: Colours = coloursOf({ ink: 'black' })): void {
  const pen = penOn(c2d);
  pen.fill(paper, 0, 0, SHEET.w, SHEET.h);
  let y = pen.set(setIn(title, INSIDE, 40, 3), ink, EDGE, 7, INSIDE) + 1;
  // Its date, between two rules.
  pen.fill(ink, EDGE, y, INSIDE, 2);
  pen.line(dateOf(day), ink, EDGE, y + 4, INSIDE);
  const who = fitPixelText(`BY ${by.name}`, Math.floor(INSIDE / PIXEL_ADVANCE) - 20);
  pen.line(who, ink, SHEET.w - EDGE + 1 - pixelTextWidth(who), y + 4, INSIDE);
  pen.fill(ink, EDGE, y + 14, INSIDE, 1);
  y += 19;
  // What the market said is at the foot, and what is over that is the player's: as big as there is room for it.
  const box = (lines: readonly string[]): number => (lines.length > 0 ? 14 + lines.length * PIXEL_LINE : 0);
  const foot = END - (box(market) + box(jobs) || 14 + PIXEL_LINE);
  const alone = !story && !picture;
  y = pen.set(setIn(head, INSIDE, alone ? foot - y - 4 : 40, alone ? 4 : 2), ink, EDGE, y, INSIDE) + 3;
  const room = foot - y - 4;
  if (picture) {
    const under = story ? heightOf(setIn(story, INSIDE, room, 1)) + 4 : 0;
    const dot = 2 * DOTS.h + under <= room ? 2 : 1;
    const beside = Boolean(story) && dot === 1;
    pen.photo(picture, { paper, ink }, beside ? EDGE : (SHEET.w - DOTS.w * dot) / 2, y, dot);
    if (story && !beside) pen.set(setIn(story, INSIDE, under, 1), ink, EDGE, y + DOTS.h * dot + 4);
    if (story && beside) {
      // What doesn't fit beside the picture goes on under it, as wide as the page.
      const [x, rows] = [EDGE + DOTS.w + 8, DOTS.h / PIXEL_LINE];
      const { lines } = setIn(story, SHEET.w - EDGE - x, Infinity, 1);
      pen.set({ lines: lines.slice(0, rows), scale: 1 }, ink, x, y);
      const [rest, left] = [lines.slice(rows).join(' '), room - DOTS.h - 4];
      if (rest && left >= PIXEL_LINE) pen.set(setIn(rest, INSIDE, left, 1), ink, EDGE, y + DOTS.h + 4);
    }
  } else if (story) pen.set(setIn(story, INSIDE, room, 2), ink, EDGE, y);
  y = foot;
  for (const [name, lines] of [[MARKET_HEAD, market], [JOBS_HEAD, jobs]] as const) {
    if (lines.length === 0) continue;
    pen.fill(ink, EDGE, y, INSIDE, 11);
    pen.line(name, paper, EDGE + 3, y, INSIDE);
    lines.forEach((line, i) => pen.line(line, ink, EDGE, y + 13 + i * PIXEL_LINE, INSIDE));
    y += box(lines);
  }
  if (market.length + jobs.length === 0) pen.line(NO_NEWS, ink, EDGE, y + 14, INSIDE);
}
