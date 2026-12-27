/**
 * 📣 What a player hears of what went on in a room: what was left for them there, what others
 * put in its racks, 🤝 or that somebody wants to swap something with them. That comes from more
 * than one place, and a hint takes the place of the one before. So whatever comes while they may
 * still be reading is told together with that.
 *
 * Pinned by tellNews.test.ts.
 */

import { showHint } from './hud';

export interface News {
  says: string;
  /** What it is about, if there may be more of that later: only the last of it is told then. */
  about?: string;
}

/** So long a hint is there to be read, ms: this, and as much more for each thing that it says. */
const [FIRST, EACH] = [3000, 4000];
/** No more than so many are said once more. */
const MOST = 4;

let telling: readonly News[] = [];
let until = -Infinity;

const isAfter = (one: News, news: readonly News[]): boolean => news.some(({ says, about }) => says === one.says || (about !== undefined && about === one.about));

/** The player goes into another room: nothing that was told of this one is told again in that. */
export function forgetNews(): void {
  telling = [];
}

export function tellNews(news: readonly News[], now = performance.now()): void {
  if (news.length === 0) return;
  const before = now < until ? telling.filter((one) => !isAfter(one, news)) : [];
  telling = [...before.slice(-MOST), ...news];
  const ms = FIRST + EACH * telling.length;
  until = now + ms;
  showHint(telling.map(({ says }) => says).join(' '), ms);
}
