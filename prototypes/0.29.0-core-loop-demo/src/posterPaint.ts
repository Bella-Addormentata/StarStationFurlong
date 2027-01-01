/**
 * 🖼️ What a poster looks like (posters.ts), on a wall (posterBuild.ts), on panels, and on the page of TYPE as the player makes it (crtPoster.ts).
 * Its big letters are as big as fit. 🗓️ With a month on it, it is a calendar (almanac.ts): what the player put on it is over that, and what there
 * is rare to dig is under it. (📰 A newspaper is newsPaint.ts's, ✉️ a letter's envelope letterPaint.ts's, 🪧 and signs, menus and banners are signPaint.ts's.)
 *
 * Pinned by posters.test.ts.
 */

import { WEEKDAYS, monthName, rareIn, rareWords, weeksOf } from './almanac';
import type { BookKind, PageKind } from './bookKinds';
import { isSingle, printIn, type Single } from './books';
import { CARD, paintCard } from './cardPaint';
import { paintDiploma } from './diplomaPaint';
import { escapeHtml as esc } from './htmlEscape';
import { ENVELOPE, paintEnvelope } from './letterPaint';
import { paintNews } from './newsPaint';
import { PIXEL_ADVANCE, PIXEL_CAP, PIXEL_LINE, fitPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';
import { DOTS, type Poster } from './posters';
import { TICKET, paintTicket } from './ticketPaint';
import { SHEET, coloursOf, heightOf, penOn, setIn, type Colours, type Pen } from './sheetKit';
import { GUESTS, paintGuestBook } from './guestPaint';
import { paintPlan } from './planPaint';
import { BANNER, SIGN, TAG, paintBanner, paintMenu, paintSign, paintTag } from './signPaint';

/** From its edge to its frame, how thick that is, and to what is on it. */
const FRAME = { at: 4, wide: 4 } as const;
const EDGE = 16;
/** Who printed it stands at the foot of it. */
const FOOT = SHEET.h - 20;
const INSIDE = SHEET.w - 2 * EDGE;

/** All of it, SHEET big. */
export function paintPoster(c2d: PixelSurface, poster: Poster, colours: Colours = coloursOf(poster)): void {
  const { w, h } = SHEET;
  const { look, by, month } = poster;
  const [ground, letters] = look === 'dark' ? [colours.ink, colours.paper] : [colours.paper, colours.ink];
  const pen = penOn(c2d);
  pen.fill(ground, 0, 0, w, h);
  if (look !== 'plain') {
    const { at, wide } = FRAME;
    pen.fill(letters, at, at, w - 2 * at, h - 2 * at);
    pen.fill(ground, at + wide, at + wide, w - 2 * (at + wide), h - 2 * (at + wide));
  }
  if (month === undefined) paintWords(pen, poster, colours, letters);
  else {
    const over = poster.title || poster.line || poster.picture;
    const top = paintMonth(pen, month, letters, ground, !over);
    if (over) paintOver(pen, poster, colours, letters, top - 8);
  }
  const who = fitPixelText(`BY ${by.name}`, Math.floor(INSIDE / PIXEL_ADVANCE));
  pen.line(who, letters, w - EDGE + 2 - pixelTextWidth(who), FOOT + (PIXEL_LINE - PIXEL_CAP) / 2, INSIDE);
}

/** What a poster has on it, all over the sheet. */
function paintWords(pen: Pen, { title, line, picture }: Poster, colours: Colours, letters: string): void {
  const photo = { w: DOTS.w * 2, h: DOTS.h * 2 };
  const small = line ? setIn(line, INSIDE, picture ? 40 : 80, 3) : null;
  const under = small ? heightOf(small) + 8 : 0;
  const big = title ? setIn(title, INSIDE, FOOT - EDGE - under - (picture ? photo.h + 8 : 0), 9, 2) : null;
  // What is left of the room is over and under what is on it, and between that.
  const gap = Math.max(0, Math.floor((FOOT - EDGE - heightOf(big) - (picture ? photo.h + 8 : 0) - under) / 2));
  let y = EDGE + (picture ? Math.min(gap, 6) : gap);
  if (big) y = pen.set(big, letters, EDGE, y, INSIDE);
  if (picture) {
    y += big ? 4 : 0;
    pen.photo(picture, colours, (SHEET.w - photo.w) / 2, y, 2);
    y += photo.h + 4;
  }
  if (small) pen.set(small, letters, EDGE, y + 4, INSIDE);
}

/** …and over a calendar: a small picture, with the words beside it. */
function paintOver(pen: Pen, { title, line, picture }: Poster, colours: Colours, letters: string, end: number): void {
  const words = Boolean(title || line);
  const dot = !words && EDGE + 2 * DOTS.h <= end ? 2 : 1;
  if (picture) pen.photo(picture, colours, words ? EDGE : (SHEET.w - DOTS.w * dot) / 2, EDGE, dot);
  if (!words) return;
  const [x, high] = [picture ? EDGE + DOTS.w + 8 : EDGE, (picture ? EDGE + DOTS.h : end) - EDGE];
  const wide = SHEET.w - EDGE - x;
  const small = line ? setIn(line, wide, title ? Math.floor(high * 0.45) : high, 2) : null;
  const big = title ? setIn(title, wide, high - (small ? heightOf(small) + 6 : 0), 6) : null;
  const y = EDGE + Math.max(0, Math.floor((high - heightOf(big) - (small && big ? 6 : 0) - heightOf(small)) / 2));
  const under = big ? pen.set(big, letters, x, y, wide) + 6 : y;
  if (small) pen.set(small, letters, x, under, wide);
}

/** 🗓️ The month at the foot of it, or all over it if that is all there is. Where it begins. */
function paintMonth(pen: Pen, month: number, letters: string, ground: string, alone: boolean): number {
  const [weeks, rare, wide] = [weeksOf(month), rareIn(month), INSIDE / 7];
  const [scale, tall, name] = alone ? [2, 30, 3] : [1, 16, 2];
  const under = PIXEL_LINE * (rare.length + (rare.length > 0 ? 1 : 0)) + 8;
  const top = FOOT - 4 - under - weeks.length * tall - 14 - name * PIXEL_LINE;
  let y = pen.set(setIn(monthName(month), INSIDE, name * PIXEL_LINE, name), letters, EDGE, top, INSIDE);
  WEEKDAYS.forEach((day, i) => pen.set({ lines: [day], scale: 1 }, letters, EDGE + i * wide, y + 2, wide));
  y += 14;
  pen.fill(letters, EDGE, y - 2, INSIDE, 1);
  for (const week of weeks) {
    week.forEach((date, i) => {
      if (date === 0) return;
      const isRare = rare.some((one) => one.date === date);
      if (isRare) pen.fill(letters, EDGE + i * wide + 2, y, wide - 4, tall - 2);
      pen.set({ lines: [`${date}`], scale }, isRare ? ground : letters, EDGE + i * wide, y + Math.floor((tall - PIXEL_CAP * scale) / 2) - scale, wide);
    });
    y += tall;
  }
  y += 6;
  if (rare.length > 0) pen.line('RARE ROCKS, FROM 00:00 UTC ON:', letters, EDGE, y, INSIDE);
  rare.forEach((one, i) => pen.line(`${`${one.date}`.padStart(2)} ${rareWords(one)}`, letters, EDGE, y + (i + 1) * PIXEL_LINE, INSIDE));
  return top;
}

/** How big one of any kind is, in pixels… */
const SIZES: Readonly<Record<Single['what'], { w: number; h: number }>> = { poster: SHEET, news: SHEET, diploma: SHEET, menu: SHEET, sign: SIGN, banner: BANNER, letter: ENVELOPE, ticket: TICKET, bizcard: CARD, tag: TAG, guests: GUESTS, plan: SHEET };
export const sizeOf = (sheet: Single): { w: number; h: number } => SIZES[sheet.what];
/** …and all of it. `colours`: paper and ink of a screen, `names`: 📒 who wrote in a guest book last. */
export function paintSheet(c2d: PixelSurface, sheet: Single, colours?: Colours, names?: readonly string[]): void {
  if (sheet.what === 'news') paintNews(c2d, sheet, colours);
  else if (sheet.what === 'letter') paintEnvelope(c2d, sheet, colours && { ...colours, wax: colours.ink });
  else if (sheet.what === 'ticket') paintTicket(c2d, sheet, colours, colours && colours.ink);
  else if (sheet.what === 'diploma') paintDiploma(c2d, sheet, colours);
  else if (sheet.what === 'bizcard') paintCard(c2d, sheet, colours);
  else if (sheet.what === 'sign') paintSign(c2d, sheet, colours);
  else if (sheet.what === 'menu') paintMenu(c2d, sheet, colours);
  else if (sheet.what === 'banner') paintBanner(c2d, sheet, colours);
  else if (sheet.what === 'tag') paintTag(c2d, sheet, colours);
  else if (sheet.what === 'plan') paintPlan(c2d, sheet, colours);
  else if (sheet.what === 'guests') paintGuestBook(c2d, sheet, colours, names);
  else paintPoster(c2d, sheet, colours);
}
const ALT: Readonly<Record<Single['what'], string>> = { news: 'A newspaper', letter: 'A letter', ticket: 'A ticket', diploma: 'A diploma', bizcard: 'A business card', poster: 'A poster', sign: 'A sign', menu: 'A menu', banner: 'A banner', tag: 'A label', guests: 'A guest book', plan: 'The blueprint of a room' };

/** …on a canvas of its own; null where there is none. */
export function sheetCanvas(sheet: Single, colours?: Colours, names?: readonly string[]): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const { w, h } = sizeOf(sheet);
  [canvas.width, canvas.height] = [w, h];
  const c2d = canvas.getContext('2d');
  if (!c2d) return null;
  paintSheet(c2d, sheet, colours, names);
  return canvas;
}

const pictures = new Map<string, string>();
const MOST_PICTURES = 40;
/** …and on a panel. '' for one that nobody has told this game of. */
export function sheetImage(kind: BookKind | PageKind, wide = 48): string {
  const sheet = printIn(kind);
  if (!sheet || !isSingle(sheet)) return '';
  let src = pictures.get(kind);
  if (src === undefined) {
    src = sheetCanvas(sheet)?.toDataURL() ?? '';
    if (pictures.size >= MOST_PICTURES) pictures.clear();
    if (src) pictures.set(kind, src);
  }
  return src ? `<img src="${esc(src)}" alt="${sheet.what === 'poster' && sheet.month !== undefined ? 'A calendar' : ALT[sheet.what]}" width="${wide}" height="${Math.round((wide * sizeOf(sheet).h) / sizeOf(sheet).w)}" style="flex:none; display:block; border-radius:2px;">` : '';
}
