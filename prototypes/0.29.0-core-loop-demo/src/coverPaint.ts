/**
 * 📖 What a skill book looks like from outside (books.ts): bound in card, or in the fabric that somebody knitted, with a label that says
 * what it is, for whom, and who wrote it. And a bundle of printed pages, for as long as there is nothing around it.
 *
 * On a book in a fox's paws (bookBuild.ts), and small on panels. Pinned by bookBuild.test.ts.
 */

import type { BookKind, PageKind } from './bookKinds';
import { bookIn, coverColors, plainTitle, shortWords, type Book } from './books';
import { escapeHtml as esc } from './htmlEscape';
import { unpackStitches } from './knit';
import { FABRIC_H, FABRIC_W, looksOf, paintFabric } from './knitPaint';
import { paintPhoto } from './storyPaint';
import { PIXEL_ADVANCE, PIXEL_LINE, drawPixelText, fitPixelText, pixelTextWidth } from './pixelFont';
import { cssOf } from './yarn';

/** Its front, in pixels. */
export const COVER = { w: 120, h: 160 } as const;
const PAPER_CSS = '#f4efe2';
const INK = '#2b2a30';

/** Words in lines of no more than so many letters, and no more lines than that. */
export function inLines(text: string, cols: number, most: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && [...last].length + 1 + [...word].length <= cols) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const shown = lines.slice(0, most);
  if (lines.length > most) shown[most - 1] = `${shown[most - 1]} ${lines[most]}`;
  return shown.map((line) => fitPixelText(line, cols));
}

const darker = (color: number, by: number): string => cssOf([16, 8, 0].reduce((all, shift) => all | (Math.round(((color >> shift) & 255) * by) << shift), 0));

/** The front of a book, or the first of its pages. */
export function paintCover(c2d: CanvasRenderingContext2D, book: Book): void {
  const { w, h } = COVER;
  const { cover } = book;
  const centred = (text: string, y: number, color: string): void => { drawPixelText(c2d, text, Math.round((w - pixelTextWidth(text)) / 2), y, color); };
  const [main, second] = coverColors(book);
  if (!cover) {
    c2d.fillStyle = PAPER_CSS;
    c2d.fillRect(0, 0, w, h);
    c2d.fillStyle = 'rgba(43,42,48,0.45)';
    for (let y = 92; y < h - 12; y += 7) c2d.fillRect(12, y, y % 4 === 1 ? 60 : 94, 2);
  } else if (cover === 'card') {
    c2d.fillStyle = cssOf(main);
    c2d.fillRect(0, 0, w, h);
    c2d.fillStyle = darker(main, 0.72);
    c2d.fillRect(0, 0, 12, h);
    for (const [x, y, wide, high] of [[17, 6, w - 23, 2], [17, h - 8, w - 23, 2], [17, 6, 2, h - 12], [w - 8, 6, 2, h - 12]]) c2d.fillRect(x, y, wide, high);
  } else {
    c2d.fillStyle = cssOf(main);
    c2d.fillRect(0, 0, w, h);
    const all = unpackStitches(cover.stitches);
    if (all && typeof document !== 'undefined') {
      const fabric = document.createElement('canvas');
      paintFabric(fabric, all, looksOf(cover));
      // (As much of it as a cover is wide: a stitch is to be seen as one.)
      const wide = (FABRIC_H * w) / h;
      c2d.drawImage(fabric, (FABRIC_W - wide) / 2, 0, wide, FABRIC_H, 0, 0, w, h);
    }
    c2d.fillStyle = 'rgba(10,8,6,0.28)';
    c2d.fillRect(0, 0, 10, h);
  }
  const title = inLines(book.title, 16, 3);
  const high = 26 + title.length * (PIXEL_LINE + 2);
  if (cover) {
    c2d.fillStyle = INK;
    c2d.fillRect(8, 30, w - 14, high + 4);
    c2d.fillStyle = PAPER_CSS;
    c2d.fillRect(10, 32, w - 18, high);
  }
  title.forEach((line, i) => centred(line, 36 + i * (PIXEL_LINE + 2), INK));
  centred(shortWords(book), 40 + title.length * (PIXEL_LINE + 2), cssOf(cover === 'card' || !cover ? main : second ?? 0x5a3a20));
  // 📒 The first knit in a recipe book is on it, undyed, as it was drawn.
  const knit = book.what === 'recipes' ? book.things.find((thing) => 'knit' in thing)?.knit : undefined;
  const all = knit && unpackStitches(knit.stitches);
  const [top, foot] = [52 + title.length * (PIXEL_LINE + 2), h - 38];
  if (all && typeof document !== 'undefined' && foot - top >= 24) {
    const fabric = document.createElement('canvas');
    paintFabric(fabric, all, looksOf({}));
    const tall = Math.min(foot - top, ((w - 40) * FABRIC_H) / FABRIC_W);
    const wide = (tall * FABRIC_W) / FABRIC_H;
    c2d.fillStyle = INK;
    c2d.fillRect((w - wide) / 2 - 2, top - 2, wide + 4, tall + 4);
    c2d.drawImage(fabric, 0, 0, FABRIC_W, FABRIC_H, (w - wide) / 2, top, wide, tall);
  }
  // 📔 And the first picture in a story or an album.
  const picture = book.what === 'story' ? book.pages.find((page) => page.picture !== undefined)?.picture : undefined;
  if (picture && typeof document !== 'undefined' && foot - top >= 24) {
    const photo = document.createElement('canvas');
    if (paintPhoto(photo, picture)) {
      const tall = Math.min(foot - top, ((w - 40) * photo.height) / photo.width);
      const wide = (tall * photo.width) / photo.height;
      c2d.fillStyle = INK;
      c2d.fillRect((w - wide) / 2 - 2, top - 2, wide + 4, tall + 4);
      c2d.drawImage(photo, 0, 0, photo.width, photo.height, (w - wide) / 2, top, wide, tall);
    }
  }
  const by = fitPixelText(book.by.name, Math.floor((w - 24) / PIXEL_ADVANCE));
  if (cover) {
    c2d.fillStyle = INK;
    c2d.fillRect(Math.round((w - pixelTextWidth(by)) / 2) - 4, h - 32, pixelTextWidth(by) + 7, PIXEL_LINE + 5);
  }
  centred(by, h - 30, cover ? PAPER_CSS : INK);
}

const pictures = new Map<string, string>();
const MOST_PICTURES = 80;
/** That as the address of an image; '' where none can be drawn. */
export function coverPicture(kind: BookKind | PageKind): string {
  const [had, book] = [pictures.get(kind), bookIn(kind)];
  if (had !== undefined || !book || typeof document === 'undefined') return had ?? '';
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [COVER.w, COVER.h];
  const c2d = canvas.getContext('2d');
  if (!c2d) return '';
  paintCover(c2d, book);
  if (pictures.size >= MOST_PICTURES) pictures.clear();
  const made = canvas.toDataURL();
  pictures.set(kind, made);
  return made;
}
/** …and on a panel. */
export function coverImage(kind: BookKind | PageKind, wide = 42): string {
  const [src, book] = [coverPicture(kind), bookIn(kind)];
  return src && book ? `<img src="${esc(src)}" alt="${esc(plainTitle(book))}" width="${wide}" height="${(wide * COVER.h) / COVER.w}" style="flex:none; display:block; border-radius:2px;">` : '';
}
