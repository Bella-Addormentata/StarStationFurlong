/**
 * 🏷️ `stall` map binding: the listings that are in this room (stall.ts), each as its seller signed it.
 *
 *   `<seller>:<id>:<rev>`, `<seller>:<id>:over` → an entry, filed as on the market's board
 *                                                 (market.ts entryKey)
 *
 * They are copies, and nobody has to trust who brought them: a listing is good by its seller's
 * signature alone, which is checked here once for each. So any game that has heard of one, or that one is
 * over, may hang it here (dealHere.ts), and whoever comes in without the board knows as much.
 *
 * Rebinds per join from main.ts, like cratesDoc.
 */

import type * as Y from 'yjs';
import { asEntry, entryKey, listingKey, outdoes, type Signed } from './market';
import { isSigned } from './marketBoard';

let boundDoc: Y.Doc | null = null;
/** What was found of each entry in the map, which is never changed: the entry that it is, null for none, or
 *  'soon' until its signature is checked. */
const checked = new WeakMap<object, Signed | 'soon' | null>();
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

/** The entry that hangs under this key, if its signature was checked by now, and holds. */
function entryAt(key: string, raw: unknown): Signed | null {
  if (!raw || typeof raw !== 'object') return null;
  const known = checked.get(raw);
  if (known === undefined) {
    checked.set(raw, 'soon');
    waiting.push({ key, raw });
    void checkAll();
  }
  return known === 'soon' || !known ? null : known;
}

/** Those whose signature is to be checked still. */
const waiting: Array<{ key: string; raw: object }> = [];
let isChecking = false;

/** Check them one by one, for a few ms at a time, and take down what nobody signed: whoever comes in
 *  next doesn't have to look at it then, however much of that somebody has put here. */
async function checkAll(): Promise<void> {
  if (isChecking) return;
  isChecking = true;
  let since = performance.now();
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { key, raw } = next;
    // (It may be another room by now, or something else in its place.)
    const isThere = (): boolean => stallMap()?.get(key) === raw;
    if (!isThere()) {
      checked.delete(raw);
      continue;
    }
    const entry = asEntry(key, raw);
    const good = entry !== null && (await isSigned(entry).catch(() => false));
    checked.set(raw, good ? entry : null);
    if (!good && isThere()) stallMap()!.delete(key);
    if (performance.now() - since > SLICE_MS) {
      await new Promise((go) => setTimeout(go, 0));
      since = performance.now();
    }
  }
  isChecking = false;
  tell();
}
const SLICE_MS = 8;

/** What hangs here of these players', each as it was signed. (Of nobody else's: anybody can write here,
 *  and to check a signature takes a moment.) */
export function hangsHere(sellers: ReadonlySet<string>): Signed[] {
  const map = stallMap();
  return map ? [...map.keys()].filter((key) => sellers.has(key.slice(0, key.indexOf(':')))).flatMap((key) => entryAt(key, map.get(key)) ?? []) : [];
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
  // (One that has its signature, and says something else, is taken down: `checkAll`.)
  const hangs = (entry: Signed): boolean => (map!.get(entryKey(entry)) as Partial<Signed> | null | undefined)?.sig === entry.sig;
  const missing = map ? entries.filter((entry) => !hangs(entry)) : [];
  const gone = map ? down.filter((entry) => map.has(entryKey(entry))) : [];
  if (!map || missing.length + gone.length === 0) return;
  boundDoc!.transact(() => {
    for (const entry of missing) {
      // (It is this very object that is found there then.)
      checked.set(entry, entry);
      map.set(entryKey(entry), entry);
    }
    for (const entry of gone) map.delete(entryKey(entry));
  });
}
