/**
 * 🏠 Modules that companies sell, on the market's board, so that also somebody hears of it who never had to do with
 * them. (Two thirds of a company's shares decide that it sells one of its modules. Then everybody can bid for it for a
 * week, and whoever bids most can have it: companyBook.ts.)
 *
 * It is an entry on the board (market.ts Entry) that somebody of the company signed: which module that is and where,
 * what is asked for it at least, and until when one can bid. All of that is only what somebody says. What counts is the
 * company's own signed book. A game that has that goes by it, whatever the board says, and shows what was bid so far;
 * any other one can look it up from here.
 *
 * Pure: no DOM, no docs. Pinned by marketHomes.test.ts. (homesHere.ts signs these for the player.)
 */

import { CARGO } from './cargo';
import { MOST_BID, isClosed, type Company, type Sale } from './companyBook';
import { asWhere, hasJust, headOf, isName, isOpen, isTime, named, playerName, type Board, type Head, type Signed, type Where } from './market';

/** What is said of one that is for sale. */
export interface HomeTerms {
  /** The company, and the question by which its shareholders decided it, as its book calls them. */
  co: string;
  ask: string;
  /** What the module and the company are called. */
  module: string;
  company: string;
  /** The least that one can bid, in units of this good… */
  good: string;
  least: number;
  /** …until then. */
  until: number;
  at: Where;
}

/** …by somebody. */
export interface Home extends HomeTerms {
  who: string;
  name: string;
  entry: Head;
}

/** Each is one line on the list, by whatever it says: what is wrong takes no place from what is right. */
export const homeKey = ({ co, ask, module, company, good, least, until, at }: HomeTerms): string => JSON.stringify([co, ask, module, company, good, least, until, at.place.room]);

// ── On the board ─────────────────────────────────────────────────────────────

const isBookId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

/** What an entry has of these terms. */
export const homeIn = ({ co, ask, module, company, good, least, until, at }: HomeTerms): Record<string, unknown> =>
  ({ home: { co, ask, module: playerName(module), company: playerName(company), good, least, until, at: { region: at.region, place: named(at.place) } } });

/** What is for sale by an entry, or null for none that is open, or that this version of the game can read. */
export function asHome(entry: Signed): Home | null {
  if (!hasJust(entry, ['v', 'seller', 'id', 'rev', 'from', 'until', 'state', 'sig', 'name', 'home']) || entry.v !== 1 || !isOpen(entry) || !isName(entry.name)) return null;
  const home = entry.home as Record<string, unknown>;
  if (!hasJust(home, ['co', 'ask', 'module', 'company', 'good', 'least', 'until', 'at'])) return null;
  const { co, ask, module, company, good, least, until } = home;
  const at = asWhere(home.at);
  if (!isBookId(co) || !isBookId(ask) || !isName(module) || !isName(company) || !CARGO.some(({ kind }) => kind === good) || !isTime(least) || least > MOST_BID || !isTime(until) || !at) return null;
  return { co, ask, module: playerName(module), company: playerName(company), good: good as string, least, until, at, who: entry.seller, name: playerName(entry.name), entry: headOf(entry) };
}

// ── What is for sale ─────────────────────────────────────────────────────────

/** One that everybody can bid for now. */
export interface ForSale extends HomeTerms {
  /** Who says so, and what they are called. */
  who: string;
  name: string;
  /** What this game knows by the company's own book. */
  known: { company: Company; sale: Sale } | null;
}

/** What a company sells that one can still bid for, by its book: by the question. */
export const salesOpen = (company: Company, now: number): [ask: string, sale: Sale & { until: number }][] =>
  (isClosed(company, now) ? [] : company.asks.flatMap(({ id, sale }) => (sale?.until !== undefined && now <= sale.until && !sale.taken ? [[id, { ...sale, until: sale.until }]] : [])));

/** …as an entry has it that is right. */
export const termsOfSale = (company: Company, ask: string, { name, good, least, until }: Sale & { until: number }, at: Where): HomeTerms =>
  ({ co: company.id, ask, module: playerName(name), company: playerName(company.name), good, least, until, at });

/** What is on the board of that, each once. Of a company whose book this game knows, it is as that has it, and nothing
 *  that it doesn't bear out. */
export function forSaleOn(board: Pick<Board, 'homes'> | null, bookOf: (co: string) => Company | null, now: number): ForSale[] {
  const all = new Map<string, ForSale>();
  for (const { entry: _, ...home } of (board?.homes ?? []).flatMap((entry) => asHome(entry) ?? [])) {
    const company = bookOf(home.co);
    const sale = company && salesOpen(company, now).find(([ask]) => ask === home.ask)?.[1];
    if (company ? !sale || sale.room !== home.at.place.room : home.until <= now) continue;
    const terms = company && sale ? termsOfSale(company, home.ask, sale, home.at) : home;
    const key = homeKey(terms);
    if (!all.has(key)) all.set(key, { ...terms, who: home.who, name: home.name, known: company && sale ? { company, sale } : null });
  }
  return [...all.values()];
}
