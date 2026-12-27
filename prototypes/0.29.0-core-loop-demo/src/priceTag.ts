/**
 * 🏷️ A price tag: what the owner of a module asks for something there, and who has it for nothing.
 * The first thing with a price is a clone out of the module's vats (cloneCost.ts). Offers of
 * modules and shares (offers.ts) could have one next.
 *
 * Dorkmo (2026-12-26): "Perhaps we should allow vat owners to charge a fee to use a commercially
 * run vat? Then maybe vat owners can allow friends to use their vat for free?", and "Players should
 * be able to use the currency of their choice for transactions. Vat owners could request a specific
 * currency if they wish. Right now we can focus on chia crypto coins".
 *
 * So it has a price for each coin that the seller takes, and where to pay that one. The game
 * converts nothing. Whoever can pay none of them (pay.ts paysOn) doesn't get it, unless they are
 * named on the tag. A coin that only a later game knows counts as one that nobody here can pay in.
 *
 * It lies in the room's data (salesDoc.ts), where anybody could write one with an address of their
 * own. So the owner of the room signs it, and nobody else's counts.
 *
 * Pure. Pinned by priceTag.test.ts.
 */

import { canonicalJson } from './chatSign';
import { CHIA_NETWORKS, networkOfId, type ChiaNetwork } from './chiaNetwork';
import { asNamed, type Named } from './crates';
import { LEAST_PRICE, coinsOf } from './pay';

/** What can have a price. */
export type Sold = 'clone';

export interface Price {
  /** `xch`: Chia's own coin, on the network with this id (chiaNetwork.ts). */
  coin: string;
  net: string;
  /** In mojos. */
  amount: number;
  /** Where to: the seller's sale key for this room (pay.ts). */
  key: string;
}

export interface PriceTag {
  v: 1;
  room: string;
  what: Sold;
  /** None: everybody has it for nothing. */
  prices: readonly Price[];
  /** They have it for nothing whatever it costs. */
  free: readonly Named[];
  /** The key of the room's owner, who signs it, and when that was. */
  by: string;
  at: number;
  sig: string;
}

/** Most players named on one. */
export const MOST_FREE = 24;

/** The prices to pick from, in mojos: 0.001 of a coin to 10 of them. */
export const PRICES: readonly number[] = [1, 10, 100, 1000].flatMap((ten) => [1, 2, 5].map((n) => n * ten * LEAST_PRICE)).concat(10_000 * LEAST_PRICE);

const text = new TextEncoder();
const bytesOf = (tag: Omit<PriceTag, 'sig'>): Uint8Array => text.encode(`ssf-price-tag:v1\n${canonicalJson(tag)}`);

export function signTag(tag: Omit<PriceTag, 'sig'>, sign: (bytes: Uint8Array) => string): PriceTag {
  return { ...tag, sig: sign(bytesOf(tag)) };
}

/** A sale key, as the node writes it. */
export const isSaleKey = (key: unknown): key is string => typeof key === 'string' && /^[0-9a-f]{96}$/.test(key);

/** Is this a price that this game knows what to do with? */
function isKnown(price: unknown): price is Price {
  const { coin, net, amount, key } = Object(price) as Partial<Record<keyof Price, unknown>>;
  return coin === 'xch' && CHIA_NETWORKS.some(({ id }) => id === net) && Number.isSafeInteger(amount) && (amount as number) >= LEAST_PRICE && isSaleKey(key);
}

/** The tag that `raw` is, out of the data of this room, which is this owner's; null for anything
 *  else. (Its prices are as they were written: some may be a later game's.) */
export function readTag(raw: unknown, room: string, what: Sold, owner: string | undefined, verify: (pub: string, bytes: Uint8Array, sig: string) => boolean): PriceTag | null {
  const { sig, ...tag } = (raw ?? {}) as Partial<PriceTag>;
  if (tag.v !== 1 || tag.room !== room || tag.what !== what || owner === undefined || tag.by !== owner || typeof sig !== 'string') return null;
  if (!Array.isArray(tag.prices) || !Array.isArray(tag.free) || typeof tag.at !== 'number') return null;
  try {
    if (!verify(owner, bytesOf(tag as Omit<PriceTag, 'sig'>), sig)) return null;
  } catch {
    return null; // (there is something in it that is no JSON)
  }
  return { v: 1, room, what, prices: tag.prices, free: tag.free.slice(0, MOST_FREE).map(asNamed).filter((one) => one !== null), by: owner, at: tag.at, sig };
}

/** The price that a player pays whose node is on this network (null: they can pay nothing at all). */
export const priceOn = (prices: readonly Price[], net: ChiaNetwork | null): Price | undefined => prices.find((price) => isKnown(price) && price.net === net?.id);

/** What is asked, in words, or '' for nothing: the first of these that this game knows. */
export function priceWords(prices: readonly Price[]): string {
  const price = prices.find(isKnown);
  return price ? coinsOf(price.amount, networkOfId(price.net)!) : prices.length > 0 ? 'some other coin' : '';
}

/** Does the player with this key have it for nothing, whatever it costs? */
export const goesFree = ({ by, free }: Pick<PriceTag, 'by' | 'free'>, key: string): boolean => by === key || free.some((one) => one.key === key);

/** Those who do, once this one is one of them, or no longer. */
export function toggled(free: readonly Named[], who: Named): readonly Named[] {
  const rest = free.filter(({ key }) => key !== who.key);
  return rest.length < free.length ? rest : [...rest, who].slice(0, MOST_FREE);
}
