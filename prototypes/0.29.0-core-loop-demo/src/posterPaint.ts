/**
 * 🖼️ What a poster looks like (posters.ts), on a wall (posterBuild.ts), on panels, and on the page of TYPE as the player makes it (crtPoster.ts).
 *
 * Its big letters are as big as fit. Pinned by posterPaint.test.ts.
 */

import type { BookKind, PageKind } from './bookKinds';
import { posterIn } from './books';
import { escapeHtml as esc } from './htmlEscape';
import { PIXEL_ADVANCE, PIXEL_CAP, PIXEL_LINE, drawPixelText, fitPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';
import { DOTS, dotsOf, type Poster } from './posters';
import { cssOf, dyeOf } from './yarn';

/** A poster, in pixels. */
export const SHEET = { w: 256, h: 352 } as const;
const PAPER_CSS = '#f4efe2';
/** From its edge to its frame, how thick that is, and to what is on it. */
const FRAME = { at: 4, wide: 4 } as const;
const EDGE = 16;
/** How big a dot of its picture is. */
const DOT = 2;
/** Who printed it stands at the foot of it. */
const FOOT = SHEET.h - 20;

/** Words in lines of so many letters: every one of them, or null where one is longer than a line. */
function wrapped(text: string, cols: number): string[] | null {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const [last, long] = [lines.at(-1), [...word].length];
    if (long > cols) return null;
    if (last !== undefined && [...last].length + 1 + long <= cols) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** Some words as big as they fit into so much room, no bigger than `most` and no smaller than `least`: then they are cut. */
export function setIn(text: string, wide: number, high: number, most: number, least = 1): { lines: string[]; scale: number } {
  for (let scale = most; scale >= least; scale--) {
    const lines = wrapped(text, Math.floor(wide / (PIXEL_ADVANCE * scale)));
    if (lines && lines.length * PIXEL_LINE * scale <= high) return { lines, scale };
  }
  const [cols, rows] = [Math.floor(wide / (PIXEL_ADVANCE * least)), Math.max(1, Math.floor(high / (PIXEL_LINE * least)))];
  const lines = text.split(' ').flatMap((word) => word.match(new RegExp(`.{1,${cols}}`, 'gu')) ?? []).reduce<string[]>((all, part) => {
    const last = all.at(-1);
    return last !== undefined && [...last].length + 1 + [...part].length <= cols ? [...all.slice(0, -1), `${last} ${part}`] : [...all, part];
  }, []);
  return { lines: lines.length > rows ? [...lines.slice(0, rows - 1), fitPixelText(`${lines[rows - 1]}…`, cols)] : lines, scale: least };
}

export interface Colours { paper: string; ink: string }
export const coloursOf = ({ ink }: Pick<Poster, 'ink'>): Colours => ({ paper: PAPER_CSS, ink: cssOf(dyeOf(ink).colors.normal) });

/** All of it, SHEET big. */
export function paintPoster(c2d: PixelSurface, poster: Poster, { paper, ink } = coloursOf(poster)): void {
  const { w, h } = SHEET;
  const { title, line, look, picture, by } = poster;
  const [ground, letters] = look === 'dark' ? [ink, paper] : [paper, ink];
  const fill = (color: string, x: number, y: number, wide: number, high: number): void => {
    c2d.fillStyle = color;
    c2d.fillRect(x, y, wide, high);
  };
  fill(ground, 0, 0, w, h);
  if (look !== 'plain') {
    const { at, wide } = FRAME;
    fill(letters, at, at, w - 2 * at, h - 2 * at);
    fill(ground, at + wide, at + wide, w - 2 * (at + wide), h - 2 * (at + wide));
  }
  const inside = w - 2 * EDGE;
  const [photo, small] = [{ w: DOTS.w * DOT, h: DOTS.h * DOT }, line ? setIn(line, inside, picture ? 40 : 80, 3) : null];
  const under = small ? small.lines.length * PIXEL_LINE * small.scale + 8 : 0;
  const room = FOOT - EDGE - under - (picture ? photo.h + 8 : 0);
  const big = title ? setIn(title, inside, room, 9, 2) : null;
  /** Each line in the middle, from `y` down. */
  const set = ({ lines, scale }: NonNullable<typeof big>, y: number): number => {
    lines.forEach((text, i) => drawPixelText(c2d, text, Math.round((w - pixelTextWidth(text, scale) + scale) / 2), y + i * PIXEL_LINE * scale, letters, scale));
    return y + lines.length * PIXEL_LINE * scale;
  };
  // What is left of the room is over and under what is on it, and between that.
  const tall = (big ? big.lines.length * PIXEL_LINE * big.scale : 0) + (picture ? photo.h + 8 : 0) + under;
  const gap = Math.max(0, Math.floor((FOOT - EDGE - tall) / 2));
  let y = EDGE + (picture ? Math.min(gap, 6) : gap);
  if (big) y = set(big, y);
  if (picture) {
    y += picture && big ? 4 : 0;
    const x = (w - photo.w) / 2;
    fill(paper, x, y, photo.w, photo.h);
    const dots = dotsOf(picture);
    c2d.fillStyle = ink;
    for (let row = 0; row < DOTS.h; row++) {
      for (let col = 0; col < DOTS.w;) {
        if (!dots[row * DOTS.w + col]) { col++; continue; }
        let end = col;
        while (end < DOTS.w && dots[row * DOTS.w + end]) end++;
        c2d.fillRect(x + col * DOT, y + row * DOT, (end - col) * DOT, DOT);
        col = end;
      }
    }
    y += photo.h + 4;
  }
  if (small) set(small, y + 4);
  const who = fitPixelText(`BY ${by.name}`, Math.floor(inside / PIXEL_ADVANCE));
  drawPixelText(c2d, who, w - EDGE + 2 - pixelTextWidth(who), FOOT + (PIXEL_LINE - PIXEL_CAP) / 2, letters);
}

/** …on a canvas of its own; null where there is none. */
export function posterCanvas(poster: Poster, colours?: Colours): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [SHEET.w, SHEET.h];
  const c2d = canvas.getContext('2d');
  if (!c2d) return null;
  paintPoster(c2d, poster, colours);
  return canvas;
}

const pictures = new Map<string, string>();
const MOST_PICTURES = 40;
/** …and on a panel. '' for one that nobody has told this game of. */
export function posterImage(kind: BookKind | PageKind, wide = 48): string {
  const poster = posterIn(kind);
  if (!poster) return '';
  let src = pictures.get(kind);
  if (src === undefined) {
    src = posterCanvas(poster)?.toDataURL() ?? '';
    if (pictures.size >= MOST_PICTURES) pictures.clear();
    if (src) pictures.set(kind, src);
  }
  return src ? `<img src="${esc(src)}" alt="A poster" width="${wide}" height="${Math.round((wide * SHEET.h) / SHEET.w)}" style="flex:none; display:block; border-radius:2px;">` : '';
}
