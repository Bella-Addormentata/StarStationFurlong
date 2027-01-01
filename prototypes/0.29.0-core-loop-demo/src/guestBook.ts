/**
 * 📒 A guest book (from the plan that Dorkmo picked, 2027-01-01: "Stories, guest books and photo albums: pages that players really write and read"): made with
 * TYPE on the desk computer (crtSigns.ts), printed, and hung up on a wall, where it lies open on a small ledge (guestBookBuild.ts). Everybody who comes by
 * writes a few words in it, one entry a day, signed with their key (guestsHere.ts).
 *
 * What is written in one stays in the room where that was, by what the book is called among goods: taken down and hung up again there, it has all of it again.
 *
 * Pure: no DOM, no docs. Pinned by guestBook.test.ts.
 */

import { asNamed, type Named } from './crates';
import { hash53 } from './hash53';
import { isPrintDay } from './news';
import { rockDay } from './oreRocks';
import { peerName, peerText } from './peerName';
import { INKS, type DyeId } from './yarn';

export interface GuestBook {
  what: 'guests';
  title: string;
  ink: DyeId;
  /** The day on which it was begun (oreRocks.ts rockDay). */
  day: number;
  by: Named;
}
export const MAX_GUESTS = 24;
export const PLAIN_GUESTS = 'GUEST BOOK';

/** One out of a record; null for anything that makes no sense. */
export function asGuestBook(value: unknown): GuestBook | null {
  const { what, title, ink, day, by } = (value ?? {}) as Partial<Record<keyof GuestBook, unknown>>;
  if (what !== 'guests') return null;
  const [who, inked] = [asNamed(by), INKS.find((one) => one === ink)];
  return who && inked && isPrintDay(day) ? { what, title: peerName(title, MAX_GUESTS, PLAIN_GUESTS), ink: inked, day, by: who } : null;
}

// ── What guests write in it ──────────────────────────────────────────────────

export interface Entry {
  text: string;
  by: Named;
  at: number;
  /** Of whoever wrote it, of all that and where it stands: entryBytes(). */
  sig: string;
}
/** So many letters, as a person counts them. */
export const MAX_ENTRY = 200;
/** As many entries as anybody sees in one book: the last of them. */
export const MOST_ENTRIES = 100;

/** One out of a room's record; null for anything that makes no sense. (Whether it is signed is another question: guestsHere.ts.) */
export function asEntry(value: unknown): Entry | null {
  const { text, by, at, sig } = (value ?? {}) as Partial<Record<keyof Entry, unknown>>;
  const [who, says] = [asNamed(by), peerText(text, MAX_ENTRY)];
  return who && says && Number.isSafeInteger(at) && (at as number) > 0 && typeof sig === 'string' && /^[\w-]{86}$/.test(sig) ? { text: says, by: who, at: at as number, sig } : null;
}
/** What its writer signs: nobody can put it in another book, or in another room. */
export const entryBytes = (room: string, book: string, { text, by, at }: Omit<Entry, 'sig'>): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(['ssf-guest:v1', room, book, by.key, by.name, at, text]));
/** Where one of theirs stands among the records: one a day. */
export const entryKey = (book: string, { by, at }: Pick<Entry, 'by' | 'at'>): string => `${book}:${rockDay(at)}:${hash53(by.key)}`;

/** "3 entries". */
export const guestsWords = (n: number): string => (n === 0 ? 'Nobody has written in it yet' : n === 1 ? 'One entry' : `${n} entries`);
