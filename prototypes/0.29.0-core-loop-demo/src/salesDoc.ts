/**
 * 🏷️🧾 The price tags (priceTag.ts) and the sales (sales.ts) of a room, in its data: read out of the
 * copy that this computer has of any room, and written into the one that the player is in.
 *
 * Pinned by salesDoc.test.ts.
 */

import type * as Y from 'yjs';
import { getIdentityPub, signIdentity } from './keypair';
import { readTag, signTag, type PriceTag, type Sold } from './priceTag';
import { ownerKeyIn, verifyOnce } from './roomDeedDoc';
import { readBack, readSale, signBack, signSale, type SaleRecord } from './sales';

/** The tags, by what they are on. */
export const TAGS_MAP = 'priceTags';
/** The sales by their coins, and `back:<coin>` for one that the seller gave back. */
export const SALES_MAP = 'sales';
const BACK = 'back:';

let here: { doc: Y.Doc; room: string } | null = null;

/** The player is in this room now. (main.ts, with every join.) */
export function bindSales(doc: Y.Doc, room: string): void {
  here = { doc, room };
}

/** The room that the player is in. */
export const salesRoom = (): { doc: Y.Doc; room: string } | null => (here && !here.doc.isDestroyed ? here : null);

/** What a record came to that was looked at before: they are read in every frame of a panel, and
 *  stay the same objects for as long as nobody writes them anew. */
const seen = new WeakMap<object, { of: string; is: unknown }>();
function readOnce<T>(raw: unknown, of: string, read: () => T): T | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const known = seen.get(raw);
  if (known?.of === of) return known.is as T;
  const is = read();
  seen.set(raw, { of, is });
  return is;
}

/** What the owner of that room asks for this, or null where they have written nothing. */
export function tagIn(doc: Y.Doc, room: string, what: Sold): PriceTag | null {
  const raw = doc.getMap(TAGS_MAP).get(what);
  if (raw === undefined) return null;
  const owner = ownerKeyIn(doc, room);
  return readOnce(raw, `${room}|${owner}`, () => readTag(raw, room, what, owner, verifyOnce));
}

/** The player says what they ask for it in their own room. */
export function writeTag(doc: Y.Doc, room: string, what: Sold, { prices, free }: Pick<PriceTag, 'prices' | 'free'>, now = Date.now()): void {
  doc.getMap(TAGS_MAP).set(what, signTag({ v: 1, room, what, prices, free, by: getIdentityPub(), at: now }, signIdentity));
}

/** All sales of the room, the latest first: one for each coin, so that nobody has paid for two with
 *  the same. */
export function salesIn(doc: Y.Doc, room: string): SaleRecord[] {
  const read = ([key, raw]: [string, unknown]): SaleRecord[] => {
    const sale = key.startsWith(BACK) ? null : readOnce(raw, room, () => readSale(raw, room, verifyOnce));
    return sale?.coin === key ? [sale] : [];
  };
  return [...doc.getMap(SALES_MAP).entries()].flatMap(read).sort((a, b) => b.at - a.at || b.n - a.n);
}

/** The player writes down what they bought here. */
export function writeSale(doc: Y.Doc, sale: Omit<SaleRecord, 'v' | 'sig'>): void {
  doc.getMap(SALES_MAP).set(sale.coin, signSale({ v: 1, ...sale }, signIdentity));
}

/** When the seller gave this one back, or null where they didn't. */
export function givenBackAt(doc: Y.Doc, room: string, coin: string): number | null {
  const raw = doc.getMap(SALES_MAP).get(BACK + coin);
  if (raw === undefined) return null;
  const owner = ownerKeyIn(doc, room);
  const back = readOnce(raw, `${room}|${owner}`, () => readBack(raw, room, owner, verifyOnce));
  return back?.coin === coin ? back.at : null;
}

/** The player notes that they did. */
export function noteGivenBack(doc: Y.Doc, room: string, coin: string, now = Date.now()): void {
  doc.getMap(SALES_MAP).set(BACK + coin, signBack({ v: 1, room, coin, by: getIdentityPub(), at: now }, signIdentity));
}
