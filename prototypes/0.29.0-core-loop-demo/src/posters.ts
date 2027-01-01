/**
 * 🖼️ Posters (Dorkmo, 2026-12-31: "Perhaps we could also print posters to stick in the wall?"): big letters, a smaller line under them, and
 * a picture that the player took with the CAMERA of their phone. They are made with TYPE on the desk computer (crtPoster.ts), and the printer there
 * prints them, in one ink: black, which it makes of the CO₂ in the air, or the colour of an ore out of the player's pack, as yarn is dyed (yarn.ts).
 *
 * The picture is printed in dots, black or not, as an old printer does it. So it is no more than some 2 KB, and goes along with the poster
 * wherever that goes, as what is in a book does (books.ts, booksTold.ts). It is to be seen for as long as the poster hangs, whoever is
 * out there.
 *
 * Pure: no DOM, no docs. Pinned by posters.test.ts.
 */

import { PAPER } from './bookKinds';
import { asNamed, type Named } from './crates';
import type { SomeOre } from './ore';
import { peerName } from './peerName';
import { DYES, dyeOf, type DyeId } from './yarn';

/** How it looks: on plain paper, with a frame around it, or the other way round, paper letters on ink. */
export type Look = 'plain' | 'frame' | 'dark';
export const LOOKS: ReadonlyArray<{ look: Look; name: string }> = [{ look: 'plain', name: 'PLAIN' }, { look: 'frame', name: 'WITH A FRAME' }, { look: 'dark', name: 'ALL IN INK' }];

export interface Poster {
  what: 'poster';
  /** Its big letters; '' for none. */
  title: string;
  line?: string;
  ink: DyeId;
  look: Look;
  picture?: string;
  /** 🗓️ The month that is on it, with the days of the rare rocks (almanac.ts), by its number. */
  month?: number;
  by: Named;
}

export const MAX_HEADLINE = 32;
export const MAX_LINE = 72;
/** What it is called: by its big letters, or else by its small ones. */
export const nameOfSheet = ({ title, line, month }: Pick<Poster, 'title' | 'line' | 'month'>): string => title || line || (month === undefined ? 'A POSTER' : 'A CALENDAR');
/** Any month of these a poster may have: from 2020 to 2219. */
const MONTHS = [600, 2_999] as const;
const isMonth = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= MONTHS[0] && (value as number) <= MONTHS[1];
/** (White ink on white paper is none.) */
export const INKS: readonly DyeId[] = ['black', ...DYES.map(({ id }) => id).filter((id) => id !== 'white' && id !== 'black')];

/** What one is printed of, or 🎟️ a strip of tickets: a stack of paper, and a unit of each ore that is in its ink. */
export const needsOf = ({ ink }: { ink: DyeId }): SomeOre => ({ [PAPER]: 1, ...Object.fromEntries(dyeOf(ink).ores.map((ore) => [ore, 1])) });

// ── The picture ──────────────────────────────────────────────────────────────

/** So many dots wide and high. */
export const DOTS = { w: 120, h: 90 } as const;
const BYTES = (DOTS.w * DOTS.h) / 8;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** As it is written down: six dots to a letter. */
const LONG = (BYTES * 8) / 6;
export const isPicture = (value: unknown): value is string => typeof value === 'string' && value.length === LONG && /^[A-Za-z0-9+/]+$/.test(value);

/** The dots of one, row by row: true where there is ink. */
export function dotsOf(picture: string): boolean[] {
  return [...picture].flatMap((letter) => {
    const six = LETTERS.indexOf(letter);
    return [32, 16, 8, 4, 2, 1].map((bit) => (six & bit) !== 0);
  });
}
export function pictureOf(dots: readonly boolean[]): string {
  let all = '';
  for (let i = 0; i < DOTS.w * DOTS.h; i += 6) all += LETTERS[[32, 16, 8, 4, 2, 1].reduce((sum, bit, j) => sum + (dots[i + j] ? bit : 0), 0)];
  return all;
}

/** How much of the light and of the dark in a photo is taken for white and black. */
const ENDS = 0.02;
/** A photo in dots, out of how bright it is at each of them, from 0 to 1. What a dot is too dark or too bright goes on to those around it
 *  (as Bill Atkinson had it on the first Macintosh). */
export function inDots(bright: ArrayLike<number>): boolean[] {
  const { w, h } = DOTS;
  const sorted = Array.from({ length: w * h }, (_, i) => bright[i]).sort((a, b) => a - b);
  const [low, high] = [sorted[Math.floor(sorted.length * ENDS)], sorted[Math.floor(sorted.length * (1 - ENDS))]];
  // (One that is all of a brightness is as bright as it is.)
  const left = Float64Array.from({ length: w * h }, (_, i) => (high - low > 0.05 ? Math.min(1, Math.max(0, (bright[i] - low) / (high - low))) : bright[i]));
  const dots: boolean[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * w + x;
      const ink = left[at] < 0.5;
      dots.push(ink);
      const over = (left[at] - (ink ? 0 : 1)) / 8;
      for (const [dx, dy] of [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) {
        if (x + dx >= 0 && x + dx < w && y + dy < h) left[at + dy * w + dx] += over;
      }
    }
  }
  return dots;
}

// ── What others wrote ────────────────────────────────────────────────────────

/** What is on one, out of a record; null for anything that makes no sense. */
export function asPoster(value: unknown): Poster | null {
  const { what, title, line, ink, look, picture, month, by } = (value ?? {}) as Partial<Record<keyof Poster, unknown>>;
  const [who, inked, looks] = [asNamed(by), INKS.find((one) => one === ink), LOOKS.find((one) => one.look === look)?.look];
  if (what !== 'poster' || !who || !inked || !looks || (picture !== undefined && !isPicture(picture)) || (month !== undefined && !isMonth(month))) return null;
  const [big, small] = [peerName(title, MAX_HEADLINE, ''), peerName(line, MAX_LINE, '')];
  return big || small || picture || month ? { what, title: big, ...(small && { line: small }), ink: inked, look: looks, ...(picture !== undefined && { picture }), ...(month !== undefined && { month }), by: who } : null;
}
