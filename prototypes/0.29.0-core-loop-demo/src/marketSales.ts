/**
 * 📈 What goods went for on the market: a line for each sale, on the market's board
 * (marketBoard.ts), and what the PRICES page makes of them (crtMarketPrices.ts).
 *
 *   `<good>/<good>:<seller>:<listing>:<sale>` → a line, signed by the seller's game
 *
 * The two goods are in the order of the alphabet, so whoever looks up what iron went for in copper
 * finds what copper went for in iron as well. A line says how much of what went for how much of
 * what, and when; not who bought it.
 *
 * It is the seller's word: whoever wants to can make up a sale with a second player of their own.
 * So nothing in the game goes by these prices, and the page says so.
 *
 * Pure: no DOM, no docs. Pinned by marketSales.test.ts.
 */

import { canonicalJson } from './chatSign';
import { MOST_UNITS, goodOf, type GoodKind } from './market';

/** So much of this went for so much of that. */
export interface Deal {
  good: GoodKind;
  units: number;
  against: GoodKind;
  cost: number;
  /** When, by the clock of whoever bought it. */
  at: number;
}

export interface Sale extends Deal {
  seller: string;
  /** Of which of their listings, and which sale of that. */
  id: string;
  no: string;
  sig: string;
}

const [KEY, ID, NO] = [/^[A-Za-z0-9_-]{43}$/, /^[A-Za-z0-9_-]{12}$/, /^[A-Za-z0-9_-]{8}$/];

export const newSaleNo = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(6)))).replace(/\+/g, '-').replace(/\//g, '_');
export const isSaleNo = (value: unknown): value is string => typeof value === 'string' && NO.test(value);

/** What two goods go by together, whichever is named first. */
export const pairOf = (one: GoodKind, other: GoodKind): string => [one, other].sort().join('/');
export const saleKey = ({ good, against, seller, id, no }: Pick<Sale, 'good' | 'against' | 'seller' | 'id' | 'no'>): string => `${pairOf(good, against)}:${seller}:${id}:${no}`;
/** Which two goods the line under this key is about. */
export const pairIn = (key: string): string => key.slice(0, key.indexOf(':'));

const isCount = (value: unknown, most: number): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= most;

/** The deal in this, if it is one. */
export function asDeal(raw: unknown): Deal | null {
  if (!raw || typeof raw !== 'object') return null;
  const { good, units, against, cost, at } = raw as Partial<Record<keyof Deal, unknown>>;
  if (!goodOf(good) || !goodOf(against) || good === against) return null;
  if (!isCount(units, MOST_UNITS) || !isCount(cost, MOST_UNITS) || !isCount(at, Number.MAX_SAFE_INTEGER)) return null;
  return { good: good as GoodKind, units, against: against as GoodKind, cost, at };
}

const FIELDS = 9;

/** The line that is filed under `key`, if it is one. Its signature is still to be checked: that
 *  covers all that is read here. */
export function asSale(key: string, raw: unknown): Sale | null {
  const deal = asDeal(raw);
  if (!deal) return null;
  // (Nothing else is in it: that would be under no signature, and as long as somebody likes.)
  if (Object.keys(raw as object).length !== FIELDS) return null;
  const { seller, id, no, sig } = raw as Partial<Record<keyof Sale, unknown>>;
  if (typeof seller !== 'string' || !KEY.test(seller) || typeof id !== 'string' || !ID.test(id) || !isSaleNo(no) || typeof sig !== 'string' || sig.length > 100) return null;
  const sale: Sale = { ...deal, seller, id, no, sig };
  return saleKey(sale) === key ? sale : null;
}

/** What its signature covers. */
export const saleBytes = ({ seller, id, no, good, units, against, cost, at }: Omit<Sale, 'sig'>): Uint8Array =>
  new TextEncoder().encode(canonicalJson(['ssf-market-sale:v1', { seller, id, no, good, units, against, cost, at }]));

// ── How many are kept ────────────────────────────────────────────────────────

/** The newest of each two goods, … */
export const MOST_SALES = 100;
/** …for as long as this, … */
export const KEPT_MS = 90 * 24 * 60 * 60_000;
/** …and any game clears the others away once there are half as many again. */
const TOO_MANY = MOST_SALES * 1.5;
/** So far may two clocks be apart. */
const GRACE = 24 * 60 * 60_000;

const newest = (one: Sale, other: Sale): number => other.at - one.at || (saleKey(one) < saleKey(other) ? -1 : 1);

/** The keys of what may be cleared away among all that is on the board: what is no line at all, and of
 *  each two goods what is old, or over. `rightClock`: this game's own clock agrees with others', so what
 *  is dated ahead of it is made up, and would be the newest there for ever. `isSure`: the signature of
 *  this one was checked, and holds. Nothing makes way for others before all of those were looked at. */
export function salesToDrop(lines: Iterable<readonly [string, unknown]>, now: number, rightClock: boolean, isSure: (key: string, raw: unknown) => boolean): string[] {
  const drop: string[] = [];
  const pairs = new Map<string, Array<{ key: string; raw: unknown; sale: Sale }>>();
  for (const [key, raw] of lines) {
    const sale = asSale(key, raw);
    if (!sale || (rightClock && (sale.at > now + GRACE || sale.at < now - KEPT_MS))) drop.push(key);
    else (pairs.get(pairIn(key)) ?? pairs.set(pairIn(key), []).get(pairIn(key))!).push({ key, raw, sale });
  }
  // (Without that, what is made up may be among the newest: then only what is far too many is cleared.)
  const most = rightClock ? TOO_MANY : 10 * MOST_SALES;
  for (const all of pairs.values()) {
    if (all.length <= most || all.filter(({ key, raw }) => !isSure(key, raw)).length > 0) continue;
    drop.push(...all.sort((one, other) => newest(one.sale, other.sale)).slice(MOST_SALES).map(({ key }) => key));
  }
  return drop;
}

// ── What a good went for ─────────────────────────────────────────────────────

/** One sale, as a price of `good` in `against`. */
export interface Dot {
  key: string;
  at: number;
  /** So many units of the good went… */
  units: number;
  /** …for so many of the other, … */
  cost: number;
  /** …which is so many for each. */
  each: number;
}

/** (What is dated ahead, or old, is not shown.) */
const isInTime = ({ at }: Sale, now: number): boolean => at <= now + GRACE && at >= now - KEPT_MS;

/** What this good went for in that one, the newest first: also where it was the pay for the other. */
export function dotsOf(sales: readonly Sale[], good: GoodKind, against: GoodKind, now: number): Dot[] {
  return sales.filter((sale) => isInTime(sale, now) && pairOf(sale.good, sale.against) === pairOf(good, against)).sort(newest).slice(0, MOST_SALES)
    .map((sale) => {
      const [units, cost] = sale.good === good ? [sale.units, sale.cost] : [sale.cost, sale.units];
      return { key: saleKey(sale), at: Math.min(sale.at, now), units, cost, each: cost / units };
    });
}

/** The goods that this one was sold for, or was the pay for, the one with the most sales first. */
export function soldAgainst(sales: Iterable<Sale>, good: GoodKind, now: number): GoodKind[] {
  const count = new Map<GoodKind, number>();
  for (const sale of sales) {
    const other = !isInTime(sale, now) ? null : sale.good === good ? sale.against : sale.against === good ? sale.good : null;
    if (other) count.set(other, (count.get(other) ?? 0) + 1);
  }
  return [...count].sort(([one, n], [other, m]) => m - n || (one < other ? -1 : 1)).map(([kind]) => kind);
}
