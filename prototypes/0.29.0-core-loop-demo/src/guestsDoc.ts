/**
 * 📒 `guests` map binding: what guests wrote in the guest books of this room (guestBook.ts).
 *
 *   `<book>:<day>:<player>` → what that player wrote in that book on that day, signed by them
 *
 * `<book>` is what the book is called among goods, and `<player>` is short for their key. Whether one is what it says is for whoever reads it (guestsHere.ts).
 *
 * Rebinds per join from main.ts, like warehouseDoc.
 */

import * as Y from 'yjs';
import type { Entry } from './guestBook';

let boundDoc: Y.Doc | null = null;
/** How often anything in there changed, for whoever draws the books. */
let changes = 0;
export const guestsChanged = (): number => changes;

const guestsMap = (): Y.Map<unknown> | null => (boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true ? boundDoc.getMap('guests') : null);

export function bindGuestsDoc(doc: Y.Doc): void {
  boundDoc = doc;
  changes++;
  const map = doc.getMap('guests');
  doc.on('beforeObserverCalls', ({ changed }: Y.Transaction) => { if ((changed as ReadonlyMap<unknown, unknown>).has(map)) changes++; });
}

/** All that stands in there. */
export const entriesNoted = (): Iterable<[string, unknown]> => guestsMap()?.entries() ?? [];
export const entryNoted = (key: string): unknown => guestsMap()?.get(key);

/** Write this one down, and take these out, all at once. */
export function noteEntries(put: ReadonlyArray<readonly [string, Entry]>, out: readonly string[]): void {
  const map = guestsMap();
  if (!map) return;
  boundDoc!.transact(() => {
    for (const key of out) map.delete(key);
    for (const [key, entry] of put) map.set(key, entry);
  });
}
