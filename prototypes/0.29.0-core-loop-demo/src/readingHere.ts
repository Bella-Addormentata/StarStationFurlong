/**
 * 📖 The book that the player reads (Dorkmo, 2026-12-31: "a physical in game book that other players can faux read"): it is in their
 * fox's paws (spoolHere.ts), open, and everybody in the room sees that. Nobody has to look on: it takes half as long as it took to
 * write (books.ts), and goes on by itself for as long as the fox stands or sits still and has its paws free. They can shut it at any
 * time and go on later (booksRead.ts).
 *
 * 📔 A story (stories.ts) they read themselves, page by page (readingBar.ts), and it takes as long as they like.
 *
 * Pinned by readingHere.test.ts.
 */

import { isBook, type BookKind } from './bookKinds';
import { bookIn, helpsWords, msToRead, type Book, type StoryBook, type TaughtBook } from './books';
import { msRead, noteMsRead, noteRead } from './booksRead';
import type { MadeKind } from './ore';
import { learnThings, learntWords } from './recipesHere';
import { inPaws, subscribePaws, takeInPaws } from './spoolHere';
import { bookmarkIn, keepBookmark } from './storiesRead';

/** What they read, how long they have been at it, ms, and since when that has not been added, if they are at it. 📔 `page`: the one of a story that is
 *  open. */
let reads: { kind: BookKind; ms: number; since: number | null; page: number } | null = null;
/** …as of when that was written down last. */
let noted = 0;
const NOTE_MS = 5_000;
/** A browser that has put the page to sleep looks once a minute. A computer that slept for hours has read nothing. */
const GAP_MS = 90_000;

const listeners = new Set<() => void>();
const tell = (): void => { for (const listener of [...listeners]) listener(); };
/** Told as they begin, stop, or have to wait. */
export function subscribeReading(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const partOf = (ms: number, book: TaughtBook): number => Math.min(1, ms / msToRead(book));
/** 📔 The part of it up to the page that they are at, and that one; nothing before they have opened it. */
const pagePart = (kind: BookKind, story: StoryBook): number =>
  (reads?.kind === kind || bookmarkIn(kind) ? (pageOpen(kind, story) + 1) / story.pages.length : 0);
export interface OpenBook {
  kind: BookKind;
  /** What is in it, or null: nobody has told this game yet. */
  book: Book | null;
  /** How far they are with it, 0 to 1. */
  part: number;
  /** They are at it, and with nothing in the way of that. */
  reads: boolean;
  open: boolean;
}
/** The book in their paws. */
export function bookInPaws(): OpenBook | null {
  const kind = inPaws();
  return isBook(kind) ? bookOf(kind) : null;
}
/** The same of any that they have. */
export function bookOf(kind: BookKind): OpenBook {
  const [book, own] = [bookIn(kind), reads?.kind === kind ? reads : null];
  return { kind, book, part: !book ? 0 : book.what === 'story' ? pagePart(kind, book) : partOf(own?.ms ?? msRead(kind), book), reads: own !== null, open: own !== null && own.since !== null };
}

/** Are they at that one, whether or not they get on with it just now? */
export const isReading = (kind: MadeKind): boolean => reads?.kind === kind;

/** Take it in their paws and read it, from where they were. 📚 `shelf`: off that one, where it stays as far as the records go. */
export function readBook(kind: BookKind, shelf: string | null = null): void {
  const book = bookIn(kind);
  if (!book) return;
  shutBook();
  // (Who was at the end of a story begins anew.)
  const page = book.what === 'story' ? (pageOpen(kind, book) + 1) % book.pages.length && pageOpen(kind, book) : 0;
  reads = { kind, ms: msRead(kind), since: null, page };
  takeInPaws(kind, shelf);
  if (book.what === 'story') keepBookmark(kind, page, book.pages.length);
  tell();
}

/** What they are told as they begin. `where`: as long as they are there. */
export const beginWords = (kind: BookKind, where = ''): string => (bookIn(kind)?.what === 'story' ? '📖 It is open at the top of your screen. Turn its pages there.' : `📖 Your fox reads it for as long as it stands or sits still${where}.`);

/** 📔 The page of it that is open, from 0 on. */
export const pageOpen = (kind: BookKind, { pages }: StoryBook): number =>
  Math.min(pages.length - 1, reads?.kind === kind ? reads.page : bookmarkIn(kind)?.page ?? 0);
/** They turn so many pages on, or back. After the last one comes the first. */
export function turnPages(by: number): void {
  const book = reads && bookIn(reads.kind);
  if (!reads || book?.what !== 'story') return;
  reads.page = (reads.page + by + book.pages.length) % book.pages.length;
  keepBookmark(reads.kind, reads.page, book.pages.length);
  tell();
}

/** Stop reading, with the book still in the paws. */
export function shutBook(): void {
  if (!reads) return;
  if (reads.ms > 0) noteMsRead(reads.kind, reads.ms);
  reads = null;
  tell();
}

/** Once a frame: `still` is their fox where it can read, now. What they have read to its end just now, if anything, and what they have of
 *  that. */
export function tendReading(still: boolean, now = Date.now()): { kind: BookKind; book: TaughtBook; says: string } | null {
  if (!reads) return null;
  const book = bookIn(reads.kind);
  if (!book || inPaws() !== reads.kind) {
    shutBook();
    return null;
  }
  const was = reads.since;
  if (book.what === 'story') {
    reads.since = still ? now : null;
    if ((was === null) === still) tell();
    return null;
  }
  if (was !== null) reads.ms += Math.min(GAP_MS, Math.max(0, now - was));
  reads.since = still ? now : null;
  if (reads.ms >= msToRead(book)) {
    const { kind } = reads;
    reads = null;
    noteRead(kind, book, now);
    const says = book.what === 'skill' ? helpsWords(book) : learntWords(learnThings(book.things, now));
    tell();
    return { kind, book, says: `📖 You have read “${book.title}”. ${says}` };
  }
  if (Math.abs(now - noted) >= NOTE_MS) {
    noted = now;
    noteMsRead(reads.kind, reads.ms);
  }
  if ((was === null) === still) tell();
  return null;
}

// (Whoever takes something else in their paws has shut it.)
subscribePaws(() => { if (reads && inPaws() !== reads.kind) shutBook(); });
