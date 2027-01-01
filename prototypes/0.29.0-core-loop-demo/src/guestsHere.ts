/**
 * 📒 The guest books of the room that the player is in (guestBook.ts): who wrote what in them, and writing in one. Everybody can write one entry a day, and change it or
 * tear it out again. Who may edit the room can tear out any. Each is signed by whoever wrote it, so nobody writes one in another player's name.
 *
 * Who hung one up hears of it when somebody has written in it. And the one that they make with TYPE, as this browser keeps it for each player.
 *
 * Pinned by guestBook.test.ts.
 */

import { isHiddenAuthor } from './boardDoc';
import { isPages, type PageKind } from './bookKinds';
import { printIn } from './books';
import { isGuestBook, type Named } from './crates';
import { crates } from './cratesDoc';
import { isMine, me } from './cratesHere';
import { roomStateHere } from './croupier';
import { MAX_GUESTS, MOST_ENTRIES, asEntry, asGuestBook, entryBytes, entryKey, type Entry, type GuestBook } from './guestBook';
import { entriesNoted, guestsChanged, noteEntries } from './guestsDoc';
import { keepDraft, keptDraft, keptWords } from './keptDraft';
import { getIdentityPub, signIdentity } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { printsIn, type OreCount } from './ore';
import { rockDay } from './oreRocks';
import { UNSIGNED, isSignedBy } from './signed';
import { INKS } from './yarn';

// ── With TYPE ────────────────────────────────────────────────────────────────

const KEY = 'ssf-guest-book';
export type GuestsDraft = Pick<GuestBook, 'title' | 'ink'>;
export const NEW_GUESTS: GuestsDraft = { title: '', ink: 'black' };
export function guestsDraft(): GuestsDraft {
  const { title, ink } = keptDraft<GuestsDraft>(KEY);
  return { title: keptWords(title, MAX_GUESTS), ink: INKS.find((one) => one === ink) ?? NEW_GUESTS.ink };
}
export const keepGuests = (draft: GuestsDraft): boolean => keepDraft(KEY, draft);
/** (It needs no name to be one.) */
export const guestsNow = (draft = guestsDraft(), now = Date.now()): GuestBook | null => asGuestBook({ ...draft, what: 'guests', day: rockDay(now), by: me() });

export function guestBookIn(kind: PageKind): GuestBook | null {
  const print = printIn(kind);
  return print?.what === 'guests' ? print : null;
}

/** The one among these goods, as on its ledge; null for none, or for one that nobody has told this game of. */
export const bookOn = (ore: OreCount | undefined): PageKind | null => (ore ? printsIn(ore).filter(isPages) : []).find((kind) => guestBookIn(kind) !== null) ?? null;

// ── In this room ─────────────────────────────────────────────────────────────

/** A clock may be wrong by so much, ms. */
const SKEW = 10 * 60_000;
/** (A game that fills the room with nonsense makes nobody's computer look at all of it.) */
const [MOST_LOOKED, MOST_CHECKED] = [5_000, 1.5 * MOST_ENTRIES];

export interface Written extends Entry { key: string }
let read: { of: string; at: number; books: Map<string, { all: Written[]; spare: string[] }> } | null = null;
/** What stands in that one, the last first, `spare`: and what nobody ever sees of it. */
function look(book: PageKind, now: number): { all: Written[]; spare: string[] } {
  const [room, mine] = [buildRoomId(), getIdentityPub()];
  const of = `${guestsChanged()} ${room} ${mine}`;
  // (What was written ahead of this clock is there to see a little later.)
  if (read?.of !== of || now - read.at > 30_000 || now < read.at) read = { of, at: now, books: new Map() };
  const known = read.books.get(book);
  if (known) return known;
  const [found, spare]: [Written[], string[]] = [[], []];
  let looked = 0;
  for (const [key, value] of room === '' ? [] : entriesNoted()) {
    if (++looked > MOST_LOOKED) break;
    if (!key.startsWith(`${book}:`)) continue;
    const entry = asEntry(value);
    if (!entry || entryKey(book, entry) !== key) spare.push(key);
    else if (entry.at <= now + SKEW) found.push({ ...entry, key });
  }
  found.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
  const all: Written[] = [];
  for (const one of found.slice(0, MOST_CHECKED)) {
    if (all.length < MOST_ENTRIES && isSignedBy(one.by, entryBytes(room, book, one), one.sig)) all.push(one);
    else spare.push(one.key);
  }
  const is = { all, spare };
  read.books.set(book, is);
  return is;
}
/** What the player sees of it: nothing by whom they hid on the boards (boardUI.ts). */
export const guestsOf = (book: PageKind, now = Date.now()): Written[] => look(book, now).all.filter(({ by }) => !isHiddenAuthor(by.key));
/** …on the pages of the one on that ledge (guestBookBuild.ts). */
export function pagesOn(ore: OreCount | undefined, now = Date.now()): { book: GuestBook | null; names: string[] } {
  const kind = bookOn(ore);
  return { book: kind && guestBookIn(kind), names: kind ? guestsOf(kind, now).map(({ by }) => by.name) : [] };
}
/** What they wrote in it today, if anything. */
export const ownToday = (book: PageKind, now = Date.now()): Written | null =>
  look(book, now).all.find(({ by, at }) => by.key === getIdentityPub() && rockDay(at) === rockDay(now)) ?? null;

/** Write that in it, in place of what they wrote there today. */
export function writeIn(book: PageKind, text: string, now = Date.now()): 'coming' | 'nothing' | null {
  const room = buildRoomId();
  if (!roomStateHere() || room === '') return 'coming';
  const plain = asEntry({ text, by: me(), at: now, sig: UNSIGNED });
  if (!plain) return 'nothing';
  const entry: Entry = { ...plain, sig: signIdentity(entryBytes(room, book, plain)) };
  const { all, spare } = look(book, now);
  const key = entryKey(book, entry);
  // (The book is full at some time: then the oldest goes.)
  const old = all.filter((one) => one.key !== key).slice(MOST_ENTRIES - 1).map((one) => one.key);
  noteEntries([[key, entry]], [...spare, ...old].filter((one) => one !== key));
  return null;
}
/** Tear one out: their own, or, for who may edit the room, any. */
export function tearOut(book: PageKind, key: string, editsRoom: boolean, now = Date.now()): 'coming' | 'not yours' | null {
  if (!roomStateHere()) return 'coming';
  const one = look(book, now).all.find((entry) => entry.key === key);
  if (!one) return null;
  if (!editsRoom && one.by.key !== getIdentityPub()) return 'not yours';
  noteEntries([], [key]);
  return null;
}

// ── 📣 For whoever hung it up ─────────────────────────────────────────────────

const SEEN = 'ssf-guests-seen';
const MOST_SEEN = 60;
type Seen = { all: Array<[book: string, at: number]> };
const seen = (): Seen['all'] => {
  const { all } = keptDraft<Seen>(SEEN);
  return Array.isArray(all) ? all.filter((one): one is [string, number] => Array.isArray(one) && typeof one[0] === 'string' && Number.isFinite(one[1])) : [];
};
/** (Where the browser can keep nothing, for as long as the page is open.) */
const told = new Map<string, number>();
const nameIn = (book: PageKind): string => `${buildRoomId()} ${book}`;
const lastSeen = (book: PageKind): number => Math.max(told.get(nameIn(book)) ?? 0, seen().find(([one]) => one === nameIn(book))?.[1] ?? 0);
/** They have seen all that stands in it now. */
export function noteSeen(book: PageKind, now = Date.now()): void {
  const last = Math.max(0, ...look(book, now).all.map(({ at }) => at));
  if (last <= lastSeen(book)) return;
  told.set(nameIn(book), last);
  keepDraft(SEEN, { all: [[nameIn(book), last], ...seen().filter(([one]) => one !== nameIn(book))].slice(0, MOST_SEEN) });
}

export interface NewGuests { title: string; who: Named[] }
/** Once a second (main.ts): who wrote something in a book that the player hung up here since they looked at it last. They hear of each once. */
export function tendGuests(now = Date.now()): NewGuests[] {
  if (!roomStateHere() || buildRoomId() === '') return [];
  return crates().filter((crate) => isGuestBook(crate.id) && crate.stands && isMine(crate)).flatMap(({ ore }) => {
    const book = bookOn(ore);
    if (!book) return [];
    const from = lastSeen(book);
    const who = new Map(guestsOf(book, now).filter(({ by, at }) => at > from && by.key !== getIdentityPub()).map(({ by }) => [by.key, by]));
    if (who.size === 0) return [];
    noteSeen(book, now);
    return [{ title: guestBookIn(book)!.title, who: [...who.values()].reverse() }];
  });
}
