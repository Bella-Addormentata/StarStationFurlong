/**
 * 📰 The newspaper that the player writes with TYPE (news.ts, crtNews.ts): what they call it, their headline, story and picture, as this browser keeps
 * them for each player; and what fills the rest of the page by itself, out of the board of the MARKET (marketBoard.ts): what goods cost now, and what
 * somebody is paid to bring where. With no headline of theirs, it is about the next rare rock (almanac.ts).
 *
 * Pinned by news.test.ts.
 */

import { rareHeadline } from './almanac';
import { me } from './cratesHere';
import { jobsNow } from './jobsHere';
import { goodOf, type Listing } from './market';
import { boardView } from './marketBoard';
import type { OpenJob } from './marketJobs';
import { amount, placeName } from './marketList';
import { spotHere } from './marketWay';
import { MAX_HEAD, MAX_PAPER, MAX_STORY, MOST_LINES, asNews, type News } from './news';
import { ORES, oreTotal } from './ore';
import { rockDay } from './oreRocks';
import { fitPixelText } from './pixelFont';
import { storageOf } from './playersHere';
import { isPicture } from './posters';

const KEY = 'ssf-news';

/** All that is the player's. `photo`: which one of their shots the picture is. */
export interface NewsDraft { title: string; head: string; story: string; picture?: string; photo?: string }
export const NOTHING: NewsDraft = { title: '', head: '', story: '' };

export function newsDraft(): NewsDraft {
  try {
    const kept = (JSON.parse(storageOf().getItem(KEY) ?? 'null') ?? {}) as Partial<Record<keyof NewsDraft, unknown>>;
    const words = (value: unknown, most: number): string => (typeof value === 'string' ? value.slice(0, most) : '');
    const { picture, photo } = kept;
    return {
      title: words(kept.title, MAX_PAPER), head: words(kept.head, MAX_HEAD), story: words(kept.story, MAX_STORY),
      ...(isPicture(picture) && { picture, ...(typeof photo === 'string' && { photo }) }),
    };
  } catch {
    return NOTHING;
  }
}
/** False if it could not be kept. */
export function keepNews(draft: NewsDraft): boolean {
  try {
    storageOf().setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

// ── What the board says ──────────────────────────────────────────────────────

/** A line for each good, those first that the most is listed of: the least that one costs, in what is asked for it most often; or if nobody has
 *  any for sale, the most that is given for it. (What one player asks another for is no news.) */
export function marketLines(listings: readonly Listing[]): string[] {
  const goods = new Map<string, Listing[]>();
  for (const one of listings) {
    const had = goods.get(one.good);
    if (one.asks) continue;
    if (had) had.push(one);
    else goods.set(one.good, [one]);
  }
  return [...goods.values()].sort((a, b) => b.length - a.length).slice(0, MOST_LINES.market).map((all) => {
    const sells = all.filter(({ side }) => side === 'sell');
    const isSold = sells.length > 0;
    const paidIn = new Map<string, Listing[]>();
    for (const one of isSold ? sells : all) {
      const had = paidIn.get(one.price.good);
      if (had) had.push(one);
      else paidIn.set(one.price.good, [one]);
    }
    const each = ({ price }: Listing): number => price.pay / price.for;
    const { good, price } = [...paidIn.values()].reduce((most, one) => (one.length > most.length ? one : most)).reduce((had, one) => ((isSold ? each(one) < each(had) : each(one) > each(had)) ? one : had));
    return `${isSold ? '' : 'Wanted: '}${price.for.toLocaleString('en-US')} ${goodOf(good)!.name} for ${amount(price.pay, price.good)}`;
  });
}
/** A line for each job that nobody has yet, those first that pay the most: "Moonbase to Annex: 5 H2O". */
export function jobLines(jobs: readonly OpenJob[]): string[] {
  return jobs.filter(({ has }) => has === null).sort((a, b) => oreTotal(b.job.pays) - oreTotal(a.job.pays) || b.job.sent - a.job.sent).slice(0, MOST_LINES.jobs).map(({ job, at }) => {
    const pays = ORES.filter(({ kind }) => job.pays[kind] > 0).map(({ kind }) => amount(job.pays[kind], kind)).join(', ');
    const [from, to] = [at.place, job.to.place].map((place) => fitPixelText(placeName(place) || 'somewhere', 12));
    return `${from} to ${to}: ${pays || 'no pay'}`;
  });
}

/** What it is called, and what it is about, if they say nothing else: "The Furlong Lobby Times", after the station that they are at. */
export function plainPaper(): string {
  const at = spotHere();
  return paperOf(at ? placeName(at.place) : '');
}
export function paperOf(place: string): string {
  const words = place.trim().replace(/^the /i, '').replace(/ station$/i, '').split(/\s+/);
  const paper = (): string => `The ${words.join(' ')} Times`;
  while (words.length > 1 && [...paper()].length > MAX_PAPER) words.pop();
  return words[0] && [...paper()].length <= MAX_PAPER ? paper() : 'The Station Times';
}
export const plainHead = (now = Date.now()): string => rareHeadline(now);

/** All of it, as it would be printed now. */
export function newsNow(draft = newsDraft(), now = Date.now()): News {
  const [title, head] = [draft.title.trim() || plainPaper(), draft.head.trim() || plainHead(now)];
  return asNews({ what: 'news', title, head, story: draft.story, picture: draft.picture, day: rockDay(now), market: marketLines(boardView(now)?.listings ?? []), jobs: jobLines(jobsNow()), by: me() })!;
}
