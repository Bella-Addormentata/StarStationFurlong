/**
 * 🖼️ What all printed pages for a wall are drawn with (posterPaint.ts, newsPaint.ts): how big one is, words that are set as big as they fit, and
 * a picture in dots.
 *
 * Pinned by posters.test.ts.
 */

import { PIXEL_ADVANCE, PIXEL_LINE, drawPixelText, fitPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';
import { DOTS, dotsOf } from './posters';
import { cssOf, dyeOf, type DyeId } from './yarn';

/** One of them, in pixels. */
export const SHEET = { w: 256, h: 352 } as const;
export interface Colours { paper: string; ink: string }
export const coloursOf = ({ ink }: { ink: DyeId }): Colours => ({ paper: '#f4efe2', ink: cssOf(dyeOf(ink).colors.normal) });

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

export interface SetText { lines: string[]; scale: number }
/** Some words as big as they fit into so much room, no bigger than `most` and no smaller than `least`: then they are cut. */
export function setIn(text: string, wide: number, high: number, most: number, least = 1): SetText {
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
export const heightOf = (text: SetText | null): number => (text ? text.lines.length * PIXEL_LINE * text.scale : 0);

export interface Pen {
  fill(color: string, x: number, y: number, wide: number, high: number): void;
  /** Words that were set, from `y` down, each line in the middle between `x` and `x + wide`, or from `x` on. Where they end. */
  set(text: SetText, color: string, x: number, y: number, wide?: number): number;
  /** One line from there on, cut to so much room. */
  line(text: string, color: string, x: number, y: number, wide: number): void;
  /** A picture, each of its dots so big, on paper of its own. */
  photo(picture: string, { paper, ink }: Colours, x: number, y: number, dot: number): void;
}

/** A small picture in squares, each so big: `#` is ink. */
export const stamp = (pen: Pen, rows: readonly string[], color: string, x: number, y: number, dot: number): void => rows.forEach((row, j) => [...row].forEach((one, i) => {
  if (one === '#') pen.fill(color, x + i * dot, y + j * dot, dot, dot);
}));

export function penOn(c2d: PixelSurface): Pen {
  const fill: Pen['fill'] = (color, x, y, wide, high) => {
    c2d.fillStyle = color;
    c2d.fillRect(x, y, wide, high);
  };
  return {
    fill,
    set({ lines, scale }, color, x, y, wide) {
      lines.forEach((text, i) => drawPixelText(c2d, text, x + (wide === undefined ? 0 : Math.round((wide - pixelTextWidth(text, scale) + scale) / 2)), y + i * PIXEL_LINE * scale, color, scale));
      return y + lines.length * PIXEL_LINE * scale;
    },
    line: (text, color, x, y, wide) => void drawPixelText(c2d, fitPixelText(text, Math.floor(wide / PIXEL_ADVANCE)), x, y, color),
    photo(picture, { paper, ink }, x, y, dot) {
      fill(paper, x, y, DOTS.w * dot, DOTS.h * dot);
      const dots = dotsOf(picture);
      c2d.fillStyle = ink;
      for (let row = 0; row < DOTS.h; row++) {
        for (let col = 0; col < DOTS.w;) {
          if (!dots[row * DOTS.w + col]) { col++; continue; }
          let end = col;
          while (end < DOTS.w && dots[row * DOTS.w + end]) end++;
          c2d.fillRect(x + col * dot, y + row * dot, (end - col) * dot, dot);
          col = end;
        }
      }
    },
  };
}
