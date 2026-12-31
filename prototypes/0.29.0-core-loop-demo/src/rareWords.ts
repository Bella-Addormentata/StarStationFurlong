/**
 * 🌟 When there is something rare to dig, and where, in words: at the helm (devices.ts) and at
 * the KNITTING MACHINE (knittingPanel.ts).
 *
 * Pure: no DOM, no docs. Pinned by rareWords.test.ts.
 */

import { siteWords } from './digSites';
import { oreInfo, RARE, type RareKind } from './ore';
import { ROCK_DAY_MS, nextRare, rockDay } from './oreRocks';
import type { DigSite } from './stations';

const LONG = { weekday: 'long', month: 'long', day: 'numeric' } as const;
const SHORT = { month: 'short', day: 'numeric' } as const;
/** When a day of rocks begins by the player's own clock: "Friday, January 8, 18:00", or "Jan 8, 18:00". (That is at
 *  midnight UTC.) */
export const begins = (day: number, as: Intl.DateTimeFormatOptions = SHORT): string => {
  const at = new Date(day * ROCK_DAY_MS);
  return `${at.toLocaleDateString('en-US', as)}, ${[at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')}`;
};

/** What a pilot is told of a place: "There is a rock with gold in it too, until …". */
export function rareAtSite(site: DigSite, now: number): string {
  const next = RARE.filter((ore) => ore.site === site).map(({ kind }) => nextRare(rockDay(now), kind)).reduce((a, b) => (b.day < a.day ? b : a));
  return next.day === rockDay(now)
    ? `🌟 One of the rocks has ${oreInfo(next.ore).name} in it, until ${begins(next.day + 1, LONG)}. Robots leave that to you.`
    : `🌟 A rock with ${oreInfo(next.ore).name} in it is there for a day from ${begins(next.day, LONG)} on.`;
}

/** …and, in few words, somebody who wants one of them: "at the Silent Ring from Jan 8, 18:00". */
export function rareWhere(kind: RareKind, now: number): string {
  const { day, site } = nextRare(rockDay(now), kind);
  return `${siteWords(site)} ${day === rockDay(now) ? `until ${begins(day + 1)}` : `from ${begins(day)}`}`;
}
