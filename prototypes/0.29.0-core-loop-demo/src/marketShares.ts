/**
 * 📜 Shares of companies for sale, on the market's board. (A company's 100 shares are on Chia's test network, once its
 * shareholders have put them there: companyOnChia.ts. From then on also strangers can have some.)
 *
 * It is an entry on the board (market.ts Entry) that the seller's game signed, and in it is the text that the seller's
 * wallet signed: so many shares for so many test coins, until then (chiaOffers.ts). Whoever takes that pays and gets the
 * shares in the same moment, from wherever they are, and the seller may be away. A seller can let buyers take a part of
 * them, too. All else in the entry is only what somebody says:
 *
 *  - what the text comes to is read by the player's own node, and an entry that says something else isn't shown;
 *  - whose shares those are is in the company's own signed book. A game that has that shows nothing it doesn't bear out,
 *    and nobody can buy any without it.
 *
 * A company goes by the id of its shares on Chia everywhere, never by its name, as anybody can have any name.
 *
 * Shares can be for sale outside of the game as well (sharesOutside.ts). Of those there is the text alone, without a name.
 *
 * Pure: no DOM, no docs. Pinned by marketShares.test.ts. (sharesHere.ts signs these for the player.)
 */

import { CHIA_NETWORKS } from './chiaNetwork';
import type { OfferSeen, Outside } from './chiaOffers';
import { NEEDS, SHARES, isCode, isId, type Company } from './companyBook';
import { UNITS } from './companyOnChia';
import { hasJust, headOf, isName, isOpen, playerName, type Board, type Head, type Signed } from './market';
import { LEAST_PRICE } from './pay';

/** What is said of some that are for sale. */
export interface ShareTerms {
  /** The company, as its book calls it, … */
  co: string;
  /** …what it is called, and its short name. */
  company: string;
  code: string;
  /** What Chia knows its shares by, on which network. */
  asset: string;
  net: string;
  /** So many of them, for so much in all, in mojos. */
  shares: number;
  price: number;
  /** Somebody can buy a part of them, so many at least. Without: only all of them. */
  least?: number;
  /** What the seller's wallet has signed, and until when somebody can take it. */
  text: string;
  until: number;
}
/** …by somebody. */
export interface ShareSale extends ShareTerms {
  who: string;
  name: string;
  from: number;
  entry: Head;
}

/** What each of them comes to, in mojos. */
export const eachOf = ({ price, shares }: Pick<ShareTerms, 'price' | 'shares'>): number => price / shares;

// ── On the board ─────────────────────────────────────────────────────────────

const isAsset = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
/** (Out of eight coins of the seller's it has some 2,100 letters.) */
const isTradeText = (value: unknown, inParts: boolean): value is string => typeof value === 'string' && (inParts ? /^partial1[02-9ac-hj-np-z]{100,2900}$/ : /^offer1[02-9ac-hj-np-z]{100,2900}$/).test(value);
const isTestNet = (value: unknown): value is string => CHIA_NETWORKS.some(({ id, test }) => test && id === value);
const isCount = (value: unknown, least: number, most = Infinity): value is number => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

const TERMS = ['co', 'company', 'code', 'asset', 'net', 'shares', 'price', 'text'] as const;

/** What an entry has of these terms. (It stands until then itself.) */
export const sharesIn = ({ co, company, code, asset, net, shares, price, least, text }: ShareTerms): Record<string, unknown> =>
  ({ shares: { co, company: playerName(company), code, asset, net, shares, price, ...(least !== undefined && { least }), text } });

/** What is for sale by an entry, or null for none that is open, or that this version of the game can read. */
export function asShares(entry: Signed): ShareSale | null {
  if (!hasJust(entry, ['v', 'seller', 'id', 'rev', 'from', 'until', 'state', 'sig', 'name', 'shares']) || entry.v !== 1 || !isOpen(entry) || !isName(entry.name)) return null;
  const { least, ...all } = Object(entry.shares) as Record<string, unknown>;
  if (!hasJust(all, TERMS)) return null;
  const { co, company, code, asset, net, shares, price, text } = all;
  if (!isId(co) || !isName(company) || !isCode(code) || !isAsset(asset) || !isTestNet(net) || !isTradeText(text, least !== undefined)) return null;
  if (!isCount(shares, 1, SHARES) || !isCount(price, LEAST_PRICE) || !(least === undefined || isCount(least, 1, shares))) return null;
  return {
    co, company: playerName(company), code, asset, net, shares, price, ...(least !== undefined && { least }), text, until: entry.until,
    who: entry.seller, name: playerName(entry.name), from: entry.from, entry: headOf(entry),
  };
}

// ── What is for sale ─────────────────────────────────────────────────────────

/** Some that somebody can buy now. */
export interface ForSale extends ShareTerms {
  /** Who says so, what they are called, and since when. */
  who: string;
  name: string;
  from: number;
  /** So many of them are left, as far as the player's node has told: others may have bought some. */
  left: number;
  /** The company's book, where this game has that. These are its shares, then. */
  known: Company | null;
  /** The player's node has read what the seller signed, and it is just that. */
  isRead: boolean;
  /** It isn't on the board: somebody outside of the game sells them. Nobody knows who (`who` and `name` are ''), and they
   *  can be for sale until somebody buys them (`until` is Infinity). */
  isOutside?: true;
}

/** Does what the node read say the same as whoever put it up? */
export const isSame = ({ asset, shares, price, least }: Pick<ShareTerms, 'asset' | 'shares' | 'price' | 'least'>, { give, want, least: atLeast }: Pick<OfferSeen, 'give' | 'want' | 'least'>): boolean =>
  give.asset === asset && give.amount === shares * UNITS && want.asset === undefined && want.amount === price && atLeast === (least && least * UNITS);

/** Can somebody buy so many of those that are left? (No fewer may be left after them than the next one has to take.) */
export const canBuy = (some: number, { left, least = left }: Pick<ForSale, 'left' | 'least'>): boolean =>
  some >= least && (some === left || (Number.isInteger(some) && left - some >= least));
/** What so many of them cost. */
export const costOf = (some: number, sale: Pick<ShareTerms, 'price' | 'shares'>): number => Math.round(some * eachOf(sale));

const byPrice = (one: ForSale, other: ForSale): number => eachOf(one) - eachOf(other) || one.left - other.left || one.from - other.from || (one.text < other.text ? -1 : 1);

type Said = Omit<ShareSale, 'entry'> & Pick<ForSale, 'isOutside'>;
/** What somebody sells outside of the game, where those are whole shares of a company that this game has the book of. (On
 *  Chia a share is a thousand units, and other wallets sell any number of those.) */
function fromOutside({ give, want, least, ends, text, at }: Outside, net: string, companies: readonly Company[]): Said[] {
  const known = companies.find(({ chia }) => chia?.asset === give.asset);
  const [shares, some] = [give.amount / UNITS, least === undefined ? undefined : least / UNITS];
  if (!known?.chia || want.asset !== undefined || !isCount(shares, 1, SHARES) || !isCount(want.amount, LEAST_PRICE) || !(some === undefined || isCount(some, 1, shares))) return [];
  const { id: co, name, chia: { asset, code } } = known;
  return [{ co, company: playerName(name), code, asset, net, shares, price: want.amount, ...(some !== undefined && { least: some }), text, until: ends, who: '', name: '', from: at, isOutside: true }];
}

/** All that is for sale on this network, each once.
 *
 *  `bookOf`: the company's book, null where this game has none. `sawOf`: what the player's node says of a text; undefined
 *  as long as it wasn't asked. `outside`: what the node heard from outside of the game, and the companies of which it can
 *  be. */
export function sharesOn(board: Pick<Board, 'shares'> | null, { net, bookOf, sawOf, outside = [], companies = [] }: {
  net: string; bookOf: (co: string) => Company | null; sawOf: (text: string, isOutside: boolean) => OfferSeen | null | undefined; outside?: readonly Outside[]; companies?: readonly Company[];
}, now: number): ForSale[] {
  const all = new Map<string, ForSale>();
  const said = (board?.shares ?? []).flatMap((entry) => asShares(entry) ?? []).map(({ entry: _, ...one }): Said => one);
  for (const one of [...said, ...outside.flatMap((offer) => fromOutside(offer, net, companies))]) {
    if (one.net !== net || one.until <= now) continue;
    const [known, saw] = [bookOf(one.co), sawOf(one.text, one.isOutside === true)];
    // (Where the game can't tell how its shares stand on Chia, its book may lack them still.)
    if (known && known.chia?.asset !== one.asset && (known.chia || !known.unread)) continue;
    // (What comes from outside may be over for long, and nobody stands for it: that has to be read first.)
    if (saw === null || (saw ? saw.word !== 'open' || !isSame(one, saw) : one.isOutside)) continue;
    const left = saw?.left === undefined ? one.shares : saw.left / UNITS;
    if (left < (one.least ?? 0)) continue; // (another program can leave fewer than anybody may buy)
    const sale = { ...one, left, ...(known?.chia && { company: playerName(known.name), code: known.chia.code }), known: known?.chia ? known : null, isRead: saw !== undefined };
    // (What is left of a lot can be on the board twice: whoever lost their computer has another text for it.)
    const key = JSON.stringify([...TERMS.map((field) => (field === 'text' ? saw?.apart ?? sale.text : sale[field])), sale.least]);
    const other = all.get(key);
    if (!other || (!sale.isOutside && sale.from < other.from)) all.set(key, sale);
  }
  return [...all.values()].sort(byPrice);
}

/** A company with shares for sale. */
export interface Seller extends Pick<ShareTerms, 'co' | 'company' | 'code' | 'asset'> {
  known: Company | null;
  /** What is for sale of it, the cheapest first. */
  all: ForSale[];
  /** So many shares that is in all. */
  shares: number;
}
export const sellerKey = ({ co, asset, company, code }: Pick<ShareTerms, 'co' | 'asset' | 'company' | 'code'>): string => JSON.stringify([co, asset, company, code]);

/** The companies that these are of, by their short names. */
export function sellersOf(sales: readonly ForSale[]): Seller[] {
  const all = new Map<string, Seller>();
  for (const sale of sales) {
    const { co, company, code, asset, known, left } = sale;
    const seller = all.get(sellerKey(sale)) ?? { co, company, code, asset, known, all: [], shares: 0 };
    all.set(sellerKey(sale), seller);
    seller.all.push(sale);
    seller.shares += left;
  }
  return [...all.values()].sort((one, other) => (one.code === other.code ? (sellerKey(one) < sellerKey(other) ? -1 : 1) : one.code < other.code ? -1 : 1));
}

// ── What a seller gives up ───────────────────────────────────────────────────

/** With so many shares somebody appoints the managers alone, and with so many no module is sold without them. */
export const ALONE = NEEDS.hire;
export const STOPS_A_SALE = SHARES - NEEDS.sell + 1;

/** What somebody can no longer do in the company, once so many of their shares are sold. */
export const givesUp = (has: number, sells: number): number[] => [ALONE, STOPS_A_SALE].filter((needs) => has >= needs && has - sells < needs);
