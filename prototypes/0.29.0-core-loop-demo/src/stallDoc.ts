/**
 * 🏷️ `stall` map binding: the listings that are in this room (stall.ts), each as its seller signed it.
 *
 *   `<seller>:<id>:<rev>`, `<seller>:<id>:over` → an entry, filed as on the market's board
 *                                                 (market.ts entryKey)
 *
 * `sales` map: what was sold here, until the seller's game has told the board of it (dealHere.ts).
 *
 *   `<seller>:<id>:<sale>` → how much of what went for how much of what, and when (marketSales.ts Deal)
 *
 * The listings are copies, and nobody has to trust who brought them: a listing is good by its seller's
 * signature alone, which is checked here once for each. So any game that has heard of one, or that one is
 * over, may hang it here (dealHere.ts), and whoever comes in without the board knows as much.
 *
 * Rebinds per join from main.ts, like cratesDoc.
 */

import type * as Y from 'yjs';
import { asEntry, entryKey, listingKey, outdoes, type Signed } from './market';
import { isSigned } from './marketBoard';
import { asDeal, isSaleNo, newSaleNo, type Deal } from './marketSales';
import { signedOnce } from './signedOnce';

let boundDoc: Y.Doc | null = null;
const listeners = new Set<() => void>();
let changes = 0;

const stallMap = (): Y.Map<unknown> | null => (boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true ? boundDoc.getMap('stall') : null);

/** Tell those who show it that it is not what it was. */
export function tell(): void {
  changes++;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[stall] listener threw:', err);
    }
  }
}

const signed = signedOnce({ map: stallMap, read: asEntry, isGood: isSigned, done: tell });

export function bindStallDoc(doc: Y.Doc): void {
  boundDoc = doc;
  doc.getMap('stall').observe(() => { if (boundDoc === doc) tell(); });
  tell();
}

/** Another number after anything changed here. */
export const stallChanged = (): number => changes;

/** Told of every change to what hangs here, and once a signature was checked. */
export function subscribeStall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What hangs here of these players', each as it was signed. (Of nobody else's: anybody can write here,
 *  and to check a signature takes a moment.) */
export function hangsHere(sellers: ReadonlySet<string>): Signed[] {
  const map = stallMap();
  return map ? [...map.keys()].filter((key) => sellers.has(key.slice(0, key.indexOf(':')))).flatMap((key) => signed.at(key, map.get(key)) ?? []) : [];
}

/** The last word on each listing among these: the first that says it, where two say the same revision. */
export function lastOfEach(entries: Iterable<Signed>): Map<string, Signed> {
  const last = new Map<string, Signed>();
  for (const entry of entries) {
    const other = last.get(listingKey(entry));
    if (!other || outdoes(entry, other)) last.set(listingKey(entry), entry);
  }
  return last;
}

/** Hang these here, where they are missing or something else is in their place, and take `down` those.
 *  The signatures of all of them are known to hold. */
export function hang(entries: readonly Signed[], down: readonly Signed[]): void {
  const map = stallMap();
  // (One that has its signature, and says something else, is taken down: signedOnce.ts.)
  const hangs = (entry: Signed): boolean => (map!.get(entryKey(entry)) as Partial<Signed> | null | undefined)?.sig === entry.sig;
  const missing = map ? entries.filter((entry) => !hangs(entry)) : [];
  const gone = map ? down.filter((entry) => map.has(entryKey(entry))) : [];
  if (!map || missing.length + gone.length === 0) return;
  boundDoc!.transact(() => {
    for (const entry of missing) {
      // (It is this very object that is found there then.)
      signed.known(entry);
      map.set(entryKey(entry), entry);
    }
    for (const entry of gone) map.delete(entryKey(entry));
  });
}

// ── What was sold here ───────────────────────────────────────────────────────

const salesMap = (): Y.Map<unknown> | null => (stallMap() ? boundDoc!.getMap('sales') : null);

/** So much was sold of this listing. */
export function noteSold({ seller, id }: Pick<Signed, 'seller' | 'id'>, deal: Deal): void {
  salesMap()?.set(`${listingKey({ seller, id })}:${newSaleNo()}`, { ...deal });
}

export interface Sold {
  key: string;
  id: string;
  no: string;
  /** Null where it makes no sense. */
  deal: Deal | null;
}

/** What was sold here of this seller's that the board hasn't been told of. */
export function soldHere(seller: string): Sold[] {
  return [...(salesMap()?.entries() ?? [])].filter(([key]) => key.startsWith(`${seller}:`)).map(([key, raw]) => {
    const [, id = '', no = ''] = key.split(':');
    return { key, id, no, deal: isSaleNo(no) ? asDeal(raw) : null };
  });
}

export function dropSold(keys: readonly string[]): void {
  const map = salesMap();
  if (map && keys.length > 0) boundDoc!.transact(() => { for (const key of keys) map.delete(key); });
}

/** Of what was sold here before then, nobody has told the board, and nobody will. */
export const dropSoldBefore = (at: number): void => dropSold([...(salesMap()?.entries() ?? [])].filter(([, raw]) => !((asDeal(raw)?.at ?? 0) > at)).map(([key]) => key));
