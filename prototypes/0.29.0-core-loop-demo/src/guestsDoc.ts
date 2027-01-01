/**
 * 📒 `guests` map binding: what guests wrote in the guest books of this room (guestBook.ts).
 *
 *   `<book>:<day>:<player>` → what that player wrote in that book on that day, signed by them
 *
 * `<book>` is what the book is called among goods, and `<player>` is short for their key. What isn't signed by whoever it says it is from, in this book and this
 * room, nobody ever sees, and it is swept out (signedOnce.ts). A changed game can still tear out what it likes, as it can take a note off a board (boardDoc.ts):
 * a signature keeps words from being changed or put into somebody's mouth, and not from being lost.
 *
 * Rebinds per join from main.ts, like warehouseDoc.
 */

import * as Y from 'yjs';
import { isPages, type PageKind } from './bookKinds';
import { asEntry, entryBytes, entryKey, type Entry } from './guestBook';
import { isSignedBy, signedOnce } from './signedOnce';

let bound: { doc: Y.Doc; room: string } | null = null;
/** How often anything in there changed, for whoever draws the books. */
let changes = 0;
export const guestsChanged = (): number => changes;
/** Whose room that is; '' for none. (Of the same moment as what stands in there: what is signed for another room is swept out.) */
export const guestsRoom = (): string => (guestsMap() ? bound!.room : '');

const guestsMap = (): Y.Map<unknown> | null => (bound && (bound.doc as { isDestroyed?: boolean }).isDestroyed !== true ? bound.doc.getMap('guests') : null);
const bookOf = (key: string): string => key.slice(0, key.indexOf(':'));

const signed = signedOnce<Entry>({
  map: guestsMap,
  read(key, raw) {
    const entry = asEntry(raw);
    return entry && entryKey(bookOf(key), entry) === key ? entry : null;
  },
  isGood: async (entry, key) => bound !== null && isSignedBy(entry.by.key, entryBytes(bound.room, bookOf(key), entry), entry.sig),
  done: () => void changes++,
});
/** Is some of it still to be looked at? */
export const isReading = signed.isBusy;

export function bindGuestsDoc(doc: Y.Doc, room: string): void {
  bound = { doc, room };
  changes++;
  const map = doc.getMap('guests');
  doc.on('beforeObserverCalls', ({ changed }: Y.Transaction) => { if ((changed as ReadonlyMap<unknown, unknown>).has(map)) changes++; });
}

/** All that stands in this one, by where: what was looked at so far. */
export const entriesIn = (book: PageKind): Array<[string, Entry]> => [...(guestsMap()?.entries() ?? [])].flatMap(([key, raw]): Array<[string, Entry]> => {
  const entry = key.startsWith(`${book}:`) ? signed.at(key, raw) : null;
  return entry ? [[key, entry]] : [];
});

/** Every book that something was written in here, whether it hangs here now or not. */
export const booksHere = (): PageKind[] => [...new Set([...(guestsMap()?.keys() ?? [])].map(bookOf))].filter(isPages);

/** Write this one down, and take these out, all at once; and what is in no book at all, or no record of anything. */
export function noteEntries(put: ReadonlyArray<readonly [string, Entry]>, out: readonly string[]): void {
  const map = guestsMap();
  if (!map) return;
  const lost = [...map.entries()].filter(([key, raw]) => !isPages(bookOf(key)) || !raw || typeof raw !== 'object').map(([key]) => key);
  if (put.length + out.length + lost.length === 0) return;
  bound!.doc.transact(() => {
    for (const key of [...out, ...lost]) map.delete(key);
    for (const [key, entry] of put) {
      // (It is this very object that is found there then.)
      signed.known(entry);
      map.set(key, entry);
    }
  });
}
