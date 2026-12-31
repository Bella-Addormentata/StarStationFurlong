/**
 * 🧾 What the MARKET app makes of the listings on the board (market.ts), for its pages
 * (crtMarketApp.ts): one line for each good, the listings of one good with the nearest first, the
 * filters, and all of it in words.
 *
 * The layout is Dexie's (dexie.space, a website for Chia offers): first a line for each good, then
 * what is offered of it. Two things are the game's own. Each listing says where it is and how one
 * gets there, as goods stay where they are until somebody fetches them. And there is no price in
 * common, as everybody asks for something else, so a good's line has the nearest place and what
 * is asked for it.
 *
 * Pure: no DOM, no docs. Pinned by marketList.test.ts.
 */

import { GOODS, goodOf, type Good, type GoodKind, type Listing, type Spot, type Terms } from './market';

// ── How one gets there ───────────────────────────────────────────────────────

/** From the nearest to the farthest: in this room; in another module of this station; at a stop of
 *  a ferry that calls here; at a station that a ship can fly to; somewhere this game doesn't know
 *  the way to; around another planet. */
export const WAYS = ['here', 'station', 'ferry', 'fly', 'unmapped', 'planet'] as const;
export type Way = (typeof WAYS)[number];

export const WAY_WORDS: Record<Way, string> = {
  here: 'HERE', station: 'THIS STATION', ferry: 'FERRY', fly: 'FLY', unmapped: 'NOT ON YOUR MAP', planet: 'OTHER PLANET',
};

export const farther = (one: Way, other: Way): number => WAYS.indexOf(one) - WAYS.indexOf(other);

/** Where a listing is, as this player's own game has it. */
export interface Whereabouts {
  way: Way;
  /** The room and the station: by the names this game knows them by, else as the seller wrote them. */
  room: string;
  station: string;
  planet: string;
  /** What the station goes by in MY PLACES. */
  placeId: string;
}

// ── The filters ──────────────────────────────────────────────────────────────

export const REACHES = ['everywhere', 'station', 'room', 'mine'] as const;
export type Reach = (typeof REACHES)[number];
export const REACH_WORDS: Record<Reach, string> = { everywhere: 'EVERYWHERE', station: 'THIS STATION', room: 'THIS ROOM', mine: 'MY PLACES' };

export const SIDES = ['both', 'sell', 'want'] as const;
export type Sides = (typeof SIDES)[number];
export const SIDE_WORDS: Record<Sides, string> = { both: 'ALL DEALS', sell: 'FOR SALE', want: 'WANTED' };

export interface Filter {
  reach: Reach;
  sides: Sides;
  /** 📋 …and of what is to be brought: from where, and to where. */
  from: Reach;
  to: Reach;
  /** The stations the player picked. */
  places: readonly string[];
}

/** One listing with where it is. */
export interface Row {
  listing: Listing;
  at: Whereabouts;
}

export const inReach = ({ way, placeId }: Whereabouts, { reach, places }: Pick<Filter, 'reach' | 'places'>): boolean => {
  if (reach === 'everywhere') return true;
  if (reach === 'mine') return places.includes(placeId);
  return way === 'here' || (reach === 'station' && way === 'station');
};

export const passes = ({ listing, at }: Row, filter: Pick<Filter, 'reach' | 'sides' | 'places'>): boolean =>
  (filter.sides === 'both' || filter.sides === listing.side) && inReach(at, filter);

// ── The pages ────────────────────────────────────────────────────────────────

/** One good, with all that is listed of it. */
export interface GoodLine {
  good: Good;
  forSale: number;
  wanted: number;
  count: number;
  nearest: Way;
  /** What is asked for it or given for it, what most listings name first. */
  against: string[];
}

const sum = (rows: readonly Row[], side: Listing['side']): number =>
  rows.reduce((all, { listing }) => all + (listing.side === side ? listing.units : 0), 0);

/** A line for each good that anything is listed of, in the order that goods always have. */
export function goodLines(rows: readonly Row[]): GoodLine[] {
  return GOODS.flatMap((good) => {
    const of = rows.filter(({ listing }) => listing.good === good.kind);
    if (of.length === 0) return [];
    const times = new Map<GoodKind, number>();
    for (const { listing: { price } } of of) times.set(price.good, (times.get(price.good) ?? 0) + 1);
    return {
      good, forSale: sum(of, 'sell'), wanted: sum(of, 'want'), count: of.length,
      nearest: of.map(({ at }) => at.way).sort(farther)[0],
      against: [...times].sort((one, other) => other[1] - one[1]).map(([kind]) => codeOf(kind)),
    };
  });
}

/** What one unit costs, in whatever is asked for it. */
const each = ({ price }: Listing): number => price.pay / price.for;

/** The listings of one good: what is for sale before what is wanted, the nearest first, and of
 *  those that are as near and ask for the same, the best for whoever looks. */
export function listingsOf(rows: readonly Row[], kind: GoodKind): Row[] {
  const best = (one: Listing, other: Listing): number => (each(one) - each(other)) * (one.side === 'sell' ? 1 : -1);
  const goods = GOODS.map((good) => good.kind);
  return rows.filter(({ listing }) => listing.good === kind).sort(({ listing: one, at }, { listing: other, at: there }) =>
    Number(one.side === 'want') - Number(other.side === 'want')
    || farther(at.way, there.way)
    || goods.indexOf(one.price.good) - goods.indexOf(other.price.good)
    || best(one, other)
    || other.from - one.from);
}

// ── In words ─────────────────────────────────────────────────────────────────

/** "O2 · OXYGEN": its code, and what it is called, once where that is the same. (The pixel letters
 *  have no small ₂.) */
export const titleOf = ({ kind, code, name }: Good): string =>
  [...new Set([code, kind === 'carbondioxide' ? 'CARBON DIOXIDE' : name.toUpperCase()])].join(' · ');
export const codeOf = (kind: GoodKind): string => goodOf(kind)!.code;
export const amount = (units: number, kind: GoodKind): string => `${units.toLocaleString('en-US')} ${codeOf(kind)}`;

type Deal = Pick<Terms, 'side' | 'good' | 'units' | 'price' | 'least'>;

/** All that is paid for all of it. */
export const payFor = ({ units, price }: Pick<Terms, 'units' | 'price'>): number => (units / price.for) * price.pay;

/** "500 O2 FOR 50 H2O", or "WANTS 500 O2, GIVES 50 H2O". */
export function dealWords(deal: Deal): string {
  const [goods, pay] = [amount(deal.units, deal.good), amount(payFor(deal), deal.price.good)];
  return deal.side === 'sell' ? `${goods} FOR ${pay}` : `WANTS ${goods}, GIVES ${pay}`;
}

/** What one of it costs: "1 H2O FOR EACH 10 O2". */
export const priceWords = ({ good, price }: Pick<Terms, 'good' | 'price'>): string => `${amount(price.pay, price.good)} FOR EACH ${amount(price.for, good)}`;

/** How much of it goes at once. */
export const partsWords = ({ good, units, least }: Pick<Terms, 'good' | 'units' | 'least'>): string =>
  (least < units ? `ALSO IN PARTS, FROM ${amount(least, good)} ON` : 'ONLY ALL AT ONCE');

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 24 * 3_600_000];

/** So long, roughly: "3 DAYS", "5 H", "12 MIN". */
export function span(ms: number): string {
  if (Math.round(ms / HOUR) >= 48) return `${Math.round(ms / DAY)} DAYS`;
  if (Math.round(ms / MINUTE) >= 60) return `${Math.round(ms / HOUR)} H`;
  return `${Math.max(1, Math.round(ms / MINUTE))} MIN`;
}

/** So long ago that was: "3 DAYS AGO". */
export const agoWords = (at: number, now: number): string => (now - at < MINUTE ? 'JUST NOW' : `${span(now - at)} AGO`);

export const leftWords = (until: number, now: number): string => (until === Infinity ? 'NO END' : until > now ? `${span(until - now)} LEFT` : 'OVER');

/** What the player's own game found when they were in the room it names (marketMarks.ts). */
export interface Mark {
  at: number;
  /** So much of it the seller had there. */
  units: number;
}

/** Is there less than anybody could take? */
export const isGone = (mark: Mark | null, { least }: Pick<Terms, 'least'>): boolean => mark !== null && mark.units < least;

/** …in short, or '' where they weren't there. */
export function markWords(mark: Mark | null, listing: Pick<Listing, 'least' | 'units' | 'good'>, now: number): string {
  if (!mark) return '';
  const when = now - mark.at < MINUTE ? 'NOW' : agoWords(mark.at, now);
  if (isGone(mark, listing)) return `GONE, YOU LOOKED ${when}`;
  return mark.units < listing.units ? `${amount(mark.units, listing.good)} LEFT, SEEN ${when}` : `SEEN ${when}`;
}

/** What to call a place in one word, by what its listing says: the station, or the room where that isn't at one. */
export const placeName = ({ station, stationName, roomName }: Spot): string => (station ? stationName : roomName);

/** The names of the place, the nearer one first; of the station only where it is another one. */
export function placeWords({ way, room, station, planet }: Whereabouts): string {
  const names = way === 'here' || way === 'station' ? [room] : way === 'planet' ? [room, station, planet] : [room, station];
  return names.filter((name, i) => name && names.indexOf(name) === i).join(', ').toUpperCase();
}
