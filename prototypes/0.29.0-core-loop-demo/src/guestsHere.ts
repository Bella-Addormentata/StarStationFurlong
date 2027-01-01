/**
 * 📒 The guest books of the room that the player is in (guestBook.ts): who wrote what in them, and writing in one. Everybody can write one entry a day, and change it or
 * tear it out again. Who may edit the room can tear out any. Each is signed by whoever wrote it, so nobody writes one in another player's name.
 *
 * Who hung one up hears of it when somebody has written in it. And the one that they make with TYPE, as this browser keeps it for each player.
 *
 * Pinned by guestBook.test.ts.
 */

import { hiddenAuthors, isHiddenAuthor } from './boardDoc';
import { isPages, type PageKind } from './bookKinds';
import { printIn } from './books';
import { isGuestBook, type Named } from './crates';
import { crates } from './cratesDoc';
import { isMine, me } from './cratesHere';
import { roomStateHere } from './croupier';
import { MAX_GUESTS, MOST_ENTRIES, asEntry, asGuestBook, entryBytes, entryKey, type Entry, type GuestBook } from './guestBook';
import { booksHere, entriesIn, guestsChanged, guestsRoom, isReading, noteEntries } from './guestsDoc';
import { hash53 } from './hash53';
import { keepDraft, keptDraft, keptWords } from './keptDraft';
import { getIdentityPub, signIdentity } from './keypair';
import { printsIn, type OreCount } from './ore';
import { rockDay } from './oreRocks';
import { UNSIGNED } from './signed';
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
/** (What was written ahead of this clock is there to see a little later.) */
const LATER_MS = 30_000;

export interface Written extends Entry { key: string }
const lastFirst = (a: Written, b: Written): number => b.at - a.at || (a.key < b.key ? -1 : 1);
interface Read { all: Written[]; spare: string[] }
let read: { of: string; books: Map<string, Read> } | null = null;
/** What stands in that one, the last first; `spare`: and what nobody sees of it, as there is so much that is newer. */
function look(book: PageKind, now: number): Read {
  const of = `${guestsChanged()} ${guestsRoom()} ${Math.floor(now / LATER_MS)}`;
  if (read?.of !== of) read = { of, books: new Map() };
  let is = read.books.get(book);
  if (!is) {
    const found = entriesIn(book).filter(([, { at }]) => at <= now + SKEW).map(([key, entry]): Written => ({ ...entry, key })).sort(lastFirst);
    // (Of what was not there before, the signatures are looked at from now on: then it is read anew.)
    is = { all: found.slice(0, MOST_ENTRIES), spare: found.slice(MOST_ENTRIES).map(({ key }) => key) };
    read.books.set(book, is);
  }
  return is;
}
/** Another one whenever the player may see something else in any of them (World). */
export const guestsSaid = (now = Date.now()): string => `${guestsChanged()} ${hiddenAuthors().length} ${Math.floor(now / LATER_MS)}`;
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

/** Write that in it, in place of what they wrote there today. 'late': by this clock it would be older than all that a full book holds. */
export function writeIn(book: PageKind, text: string, now = Date.now()): 'coming' | 'nothing' | 'late' | null {
  const room = guestsRoom();
  if (!roomStateHere() || room === '') return 'coming';
  const plain = asEntry({ text, by: me(), at: now, sig: UNSIGNED });
  if (!plain) return 'nothing';
  const entry: Entry = { ...plain, sig: signIdentity(entryBytes(room, book, plain)) };
  const { all, spare } = look(book, now);
  const key = entryKey(book, entry);
  // (The book is full at some time: then the oldest goes.)
  const old = [...all.filter((one) => one.key !== key), { ...entry, key }].sort(lastFirst).slice(MOST_ENTRIES).map((one) => one.key);
  if (old.includes(key)) return 'late';
  noteEntries([[key, entry]], [...spare, ...old].filter((one) => one !== key));
  return null;
}
/** 🧹 What nobody ever sees goes, as soon as all that is new was looked at: what two wrote at the same time in a book that is full, and what is no entry. Or
 *  else it would be seen again once a newer one is torn out. */
let swept = '';
function sweep(now: number): void {
  const of = (): string => `${guestsChanged()} ${guestsRoom()}`;
  if (swept === of()) return;
  const spare = booksHere().flatMap((book) => look(book, now).spare);
  if (isReading()) return;
  noteEntries([], spare);
  swept = of();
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
/** Of so many books, and of so many entries of each. */
const [MOST_SEEN, MOST_SEEN_IN] = [20, 1.5 * MOST_ENTRIES];
type Seen = { all: Array<[book: string, entries: string[]]> };
const seen = (): Seen['all'] => {
  const { all } = keptDraft<Seen>(SEEN);
  return Array.isArray(all) ? all.filter((one): one is [string, string[]] => Array.isArray(one) && typeof one[0] === 'string' && Array.isArray(one[1])) : [];
};
/** (Where the browser can keep nothing, for as long as the page is open.) */
const known = new Map<string, readonly string[]>();
const nameIn = (book: PageKind): string => hash53(`${guestsRoom()} ${book}`);
const seenIn = (book: PageKind): ReadonlySet<string> => new Set([...known.get(nameIn(book)) ?? [], ...seen().find(([one]) => one === nameIn(book))?.[1] ?? []]);
/** What an entry is called there. (Not by its date: that is as the clock of whoever wrote it has it, and it can be long on its way here. One that is changed is no new one.) */
const called = ({ key }: Written): string => hash53(key);
/** They have seen all that stands in it now. */
export function noteSeen(book: PageKind, now = Date.now()): void {
  const [all, before] = [look(book, now).all.map(called), seenIn(book)];
  if (all.every((one) => before.has(one))) return;
  const is = [...new Set([...all, ...before])].slice(0, MOST_SEEN_IN);
  known.set(nameIn(book), is);
  keepDraft(SEEN, { all: [[nameIn(book), is], ...seen().filter(([one]) => one !== nameIn(book))].slice(0, MOST_SEEN) });
}

/** So long there is nothing more to hear of the same book, ms: where many write at the same time, that is said at once. */
const PAUSE_MS = 20_000;
const toldAt = new Map<string, number>();
export interface NewGuests { title: string; who: Named[] }
/** Once a second (main.ts): who wrote something in a book that the player hung up here, and they haven't seen it yet. They hear of each once. */
export function tendGuests(now = Date.now()): NewGuests[] {
  if (!roomStateHere() || guestsRoom() === '') return [];
  sweep(now);
  return crates().filter((crate) => isGuestBook(crate.id) && crate.stands && isMine(crate)).flatMap(({ ore }) => {
    const book = bookOn(ore);
    if (!book) return [];
    const since = now - (toldAt.get(nameIn(book)) ?? -Infinity);
    if (since >= 0 && since < PAUSE_MS) return [];
    const before = seenIn(book);
    const who = new Map(guestsOf(book, now).filter((one) => !before.has(called(one)) && one.by.key !== getIdentityPub()).map(({ by }) => [by.key, by]));
    if (who.size === 0) return [];
    noteSeen(book, now);
    toldAt.set(nameIn(book), now);
    return [{ title: guestBookIn(book)!.title, who: [...who.values()].reverse() }];
  });
}
