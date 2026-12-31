/**
 * 🗓️ The almanac: a month on a page, with the days on which there is something rare to dig (oreRocks.ts rareOn). Until now only the helm and the
 * KNITTING MACHINE told of those. It is a poster (posters.ts) with a month on it, made with TYPE (crtPoster.ts) and drawn by posterPaint.ts.
 *
 * Its days are the days of the rocks, which begin at midnight UTC for everybody. Whoever looks at one on a wall is told by their own clock, too.
 *
 * Pure: no DOM, no docs. Pinned by almanac.test.ts.
 */

import { siteWords } from './digSites';
import { oreInfo, type RareKind } from './ore';
import { ROCK_DAY_MS, nextRare, rareOn, rockDay } from './oreRocks';
import { begins } from './rareWords';
import type { DigSite } from './stations';

/** A month by its number: 0 is January 1970. */
export const monthOf = (now: number): number => {
  const at = new Date(now);
  return 12 * (at.getUTCFullYear() - 1970) + at.getUTCMonth();
};
/** This one and the eleven after it can be printed. */
export const monthsFrom = (now: number): number[] => Array.from({ length: 12 }, (_, i) => monthOf(now) + i);

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const yearOf = (month: number): number => 1970 + Math.floor(month / 12);
export const monthName = (month: number): string => `${NAMES[month % 12]} ${yearOf(month)}`;
/** The day of the rocks that is so many days into it. */
const dayIn = (month: number, date: number): number => Date.UTC(yearOf(month), month % 12, date) / ROCK_DAY_MS;

export const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
/** Its weeks, from Sunday to Saturday: which date is on each day, or 0 for none. */
export function weeksOf(month: number): number[][] {
  const [before, long] = [new Date(dayIn(month, 1) * ROCK_DAY_MS).getUTCDay(), dayIn(month + 1, 1) - dayIn(month, 1)];
  return Array.from({ length: Math.ceil((before + long) / 7) }, (_, week) => Array.from({ length: 7 }, (__, day) => {
    const date = 7 * week + day - before + 1;
    return date >= 1 && date <= long ? date : 0;
  }));
}

export interface RareDay { date: number; ore: RareKind; site: DigSite }
export const rareIn = (month: number): RareDay[] => weeksOf(month).flat().filter((date) => date > 0).flatMap((date) => {
  const rare = rareOn(dayIn(month, date));
  return rare ? [{ date, ...rare }] : [];
});
/** "GOLD AT THE SILENT RING". */
export const rareWords = ({ ore, site }: Omit<RareDay, 'date'>): string => `${oreInfo(ore).name} ${siteWords(site)}`;

/** What there is to say of the next one at the top of a newspaper (newsHere.ts): "Gold at the Silent Ring on January 8". */
export function rareHeadline(now: number): string {
  const { day, ...rare } = nextRare(rockDay(now));
  const words = rareWords(rare);
  return `${words[0].toUpperCase()}${words.slice(1)} ${day === rockDay(now) ? 'today' : `on ${new Date(day * ROCK_DAY_MS).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`}`;
}

/** What is still to come of that, by the clock of whoever asks: "gold at the Silent Ring from Jan 8, 18:00", or "until" that, if it is there now. */
export const stillToCome = (month: number, now: number): string[] => rareIn(month).flatMap((rare) => {
  const [day, today] = [dayIn(month, rare.date), rockDay(now)];
  return day < today ? [] : [`${rareWords(rare)} ${day === today ? `until ${begins(day + 1)}` : `from ${begins(day)}`}`];
});
