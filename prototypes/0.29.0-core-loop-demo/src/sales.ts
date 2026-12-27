/**
 * 🧾 The sales of a room: each as its buyer wrote it down there, and what became of the payment.
 *
 * Dorkmo's plan (2026-12-26): the buyer has at once what they paid for, and the seller sees "on
 * its way" and then "paid". A payment that never comes the seller is told of, and that buyer pays
 * it before they buy there again.
 *
 * Anybody in a room can write in its data. So a record is signed by the buyer, and whether it was
 * paid the seller's own node says (pay.ts `look`), never the record. What the seller gave back they
 * note there themselves, signed as well: for the buyer, and for their other computers, so that
 * none of them gives it back once more.
 *
 * Pure. salesDoc.ts has them in the room's data. Pinned by sales.test.ts.
 */

import { canonicalJson } from './chatSign';
import { asNamed, type Named } from './crates';
import type { SaleAsked, SaleSeen } from './pay';
import { isSaleKey, type Sold } from './priceTag';

export interface SaleRecord extends SaleAsked {
  v: 1;
  room: string;
  what: Sold;
  /** The network that it was paid on, and the sale key that it was paid to. */
  net: string;
  key: string;
  /** Who bought it, and signs this, and when that was. */
  by: Named;
  at: number;
  sig: string;
}

/** The seller gave the payment that made this coin back. */
export interface GivenBack {
  v: 1;
  room: string;
  coin: string;
  /** The key of the room's owner, who signs it. */
  by: string;
  at: number;
  sig: string;
}

type Sign = (bytes: Uint8Array) => string;
type Verify = (pub: string, bytes: Uint8Array, sig: string) => boolean;

const text = new TextEncoder();
const bytesOf = (kind: 'sale' | 'back', record: object): Uint8Array => text.encode(`ssf-${kind}:v1\n${canonicalJson(record)}`);

export const signSale = (sale: Omit<SaleRecord, 'sig'>, sign: Sign): SaleRecord => ({ ...sale, sig: sign(bytesOf('sale', sale)) });
export const signBack = (back: Omit<GivenBack, 'sig'>, sign: Sign): GivenBack => ({ ...back, sig: sign(bytesOf('back', back)) });

/** Is this signed by who it says? */
function holds(kind: 'sale' | 'back', pub: string, { sig, ...record }: { sig?: unknown }, verify: Verify): boolean {
  try {
    return typeof sig === 'string' && verify(pub, bytesOf(kind, record), sig);
  } catch {
    return false; // (there is something in it that is no JSON)
  }
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isCoin = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** The sale that `raw` is, out of the data of this room; null for anything else. */
export function readSale(raw: unknown, room: string, verify: Verify): SaleRecord | null {
  const sale = (raw ?? {}) as Partial<SaleRecord>;
  const { n, coin, amount, net, key, ends, at } = sale;
  const by = asNamed(sale.by);
  if (sale.v !== 1 || sale.room !== room || sale.what !== 'clone' || !by || typeof net !== 'string' || typeof at !== 'number') return null;
  if (!isCount(n) || !isCount(amount) || !isCount(ends) || !isCoin(coin) || !isSaleKey(key) || !holds('sale', by.key, sale, verify)) return null;
  return { v: 1, room, what: 'clone', n, coin, amount, net, key, ends, by, at, sig: sale.sig! };
}

/** The note of one that was given back, by the owner of the room; null for anything else. */
export function readBack(raw: unknown, room: string, owner: string | undefined, verify: Verify): Pick<GivenBack, 'coin' | 'at'> | null {
  const { v, coin, by, at, ...back } = (raw ?? {}) as Partial<GivenBack>;
  return v === 1 && back.room === room && isCoin(coin) && typeof at === 'number' && owner !== undefined && by === owner
    && holds('back', owner, raw as GivenBack, verify) ? { coin, at } : null;
}

/** The number for the next sale: the first one that none has. With no gaps between them, all that
 *  was ever paid in a room is found again from the words of the seller's wallet alone. (Two who buy
 *  at the same moment may get the same: that is the same address, and two coins.) */
export function nextNumber(sales: readonly Pick<SaleRecord, 'n'>[]): number {
  const taken = new Set(sales.map(({ n }) => n));
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

// ── What became of it ────────────────────────────────────────────────────────

/** What the seller's game knows of a sale, by their own node. */
export interface SaleNote extends Pick<SaleSeen, 'word' | 'moved'> {
  /** When it first heard of it. */
  since: number;
  /** When the seller last had it collected, and when they gave it back. */
  collectedAt?: number;
  backAt?: number;
  /** What they were told of it last. */
  told?: 'paid' | 'missing';
}

/** So long after it was first heard of, a payment that isn't there counts as one that never comes,
 *  whatever its record says of when it runs out. */
export const NEVER_COMES_MS = 60 * 60_000;
/** What was sent off and hasn't moved after so long didn't go through, and is there again. */
export const MOVES_MS = 30 * 60_000;

/** How it stands:
 *  - `coming`: on its way;
 *  - `paid`: it lies at the address of the sale;
 *  - `moving`: on its way from there to the seller's wallet;
 *  - `collected`: it is in that;
 *  - `returned`: the buyer has it back;
 *  - `missing`: it never came. */
export type SaleState = 'coming' | 'paid' | 'moving' | 'collected' | 'returned' | 'missing';

/** `backAt`: when the seller gave it back, as the room has it, or null. */
export function saleState(note: SaleNote | undefined, backAt: number | null, now: number): SaleState {
  const isRecent = (at: number | undefined): boolean => at !== undefined && now - at < MOVES_MS;
  const back = backAt ?? note?.backAt;
  if (back !== undefined && (!note || note.moved || isRecent(back))) return 'returned';
  if (!note) return 'coming';
  const { word, moved, since, collectedAt } = note;
  if (moved) return 'collected';
  if (word === 'paid') return isRecent(collectedAt) ? 'moving' : 'paid';
  if (word === 'gone' || word === 'other') return 'missing';
  return word === 'waiting' && now - since > NEVER_COMES_MS ? 'missing' : 'coming';
}
