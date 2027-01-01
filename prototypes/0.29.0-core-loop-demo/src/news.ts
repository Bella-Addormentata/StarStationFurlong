/**
 * 📰 A station's newspaper: a front page that fills itself with what is on the MARKET and what is to be brought where, and the player's own
 * headline, story and picture on it. It is written with TYPE on the desk computer (crtNews.ts, newsHere.ts), printed as a stack of copies, and
 * given away, or hung on a wall as a poster is (posters.ts, postersHere.ts).
 *
 * What the market said is on it as it was when it was printed, as in any newspaper.
 *
 * Pure: no DOM, no docs. Pinned by news.test.ts.
 */

import { asNamed, type Named } from './crates';
import { peerName } from './peerName';
import { isPicture } from './posters';

export interface News {
  what: 'news';
  /** What the paper is called, and the headline of this one. */
  title: string;
  head: string;
  story?: string;
  picture?: string;
  /** The day it was printed: days since 1970 (oreRocks.ts rockDay). */
  day: number;
  /** What is for sale, and what is to be brought, a line each. */
  market: readonly string[];
  jobs: readonly string[];
  by: Named;
}

export const MAX_PAPER = 28;
export const MAX_HEAD = 60;
export const MAX_STORY = 280;
/** So many lines there are of each, and so long is one. */
export const MOST_LINES = { market: 6, jobs: 4 } as const;
export const MAX_NEWS_LINE = 40;

/** Long before the game, and long after it: no day that anybody prints on. */
const DAYS = [18_000, 90_000] as const;
export const isPrintDay = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= DAYS[0] && (value as number) <= DAYS[1];

const linesIn = (value: unknown, most: number): string[] | null =>
  (Array.isArray(value) && value.length <= most ? value.map((line) => peerName(line, MAX_NEWS_LINE, '')).filter((line) => line !== '') : null);

/** One out of a record; null for anything that makes no sense. */
export function asNews(value: unknown): News | null {
  const { what, title, head, story, picture, day, market, jobs, by } = (value ?? {}) as Partial<Record<keyof News, unknown>>;
  if (what !== 'news') return null;
  const [who, name, over, tells] = [asNamed(by), peerName(title, MAX_PAPER, ''), peerName(head, MAX_HEAD, ''), peerName(story, MAX_STORY, '')];
  const [sells, brings] = [linesIn(market, MOST_LINES.market), linesIn(jobs, MOST_LINES.jobs)];
  if (!who || !name || !over || !sells || !brings || (picture !== undefined && !isPicture(picture))) return null;
  if (!isPrintDay(day)) return null;
  return { what, title: name, head: over, ...(tells && { story: tells }), ...(picture !== undefined && { picture }), day, market: sells, jobs: brings, by: who };
}

/** "DECEMBER 31, 2026". */
export const dateOf = (day: number): string => new Date(day * 86_400_000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
