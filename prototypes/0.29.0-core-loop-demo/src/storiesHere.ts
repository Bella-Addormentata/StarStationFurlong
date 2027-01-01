/**
 * 📔 The stories and photo albums that the player writes with TYPE (stories.ts), as this browser keeps them for each player: several of them, as it takes
 * a while to write one. And the one that they are at as it would be printed now, signed.
 *
 * Pinned by stories.test.ts.
 */

import { MAX_TITLE, asBook, plainTitle, type Book, type StoryBook } from './books';
import { me } from './cratesHere';
import { keepDraft, keptDraft, keptWords, textKept } from './keptDraft';
import { signIdentity } from './keypair';
import { isPicture } from './posters';
import { UNSIGNED, isSignedBy } from './signed';
import { MAX_PAGE, MOST_PAGES, asPage, toSign, type StoryPage } from './stories';

const KEY = 'ssf-stories';
/** So many of them at a time. */
export const MOST_STORIES = 8;

/** A page as the player left it. `photo`: which one of their shots the picture is. */
export interface PageDraft { id: number; text: string; picture?: string; photo?: string }
/** (No other story or page is ever called the same, also after this one was thrown away: in another window they may still be at it.) */
export interface StoryDraft {
  id: number;
  title: string;
  pages: readonly PageDraft[];
}
interface Kept {
  all: readonly StoryDraft[];
  /** The one that they are at. */
  on: number;
}
const newId = (): number => 1 + Math.floor(Math.random() * 2 ** 48);
export const emptyPage = (id = newId()): PageDraft => ({ id, text: '' });
/** What there is before they wrote any: the same in each window. */
const FIRST: StoryDraft = { id: 0, title: '', pages: [emptyPage(0)] };
const blank = (): StoryDraft => ({ id: newId(), title: '', pages: [emptyPage()] });

function asPageDraft(value: unknown, no: number): PageDraft {
  const { id, text, picture, photo } = (value ?? {}) as Partial<Record<keyof PageDraft, unknown>>;
  return { id: Number.isInteger(id) ? (id as number) : -1 - no, text: keptWords(text, MAX_PAGE), ...(isPicture(picture) && { picture, ...(typeof photo === 'string' && { photo }) }) };
}
/** The one that is open in this window, from the moment that it was looked at first: in another one they may write another. */
let open: number | null = null;
/** (They are long, and looked at with every letter that somebody writes.) */
let read: { text: string | null; is: Kept } | null = null;
function kept(): Kept {
  const text = textKept(KEY);
  if (read?.text !== text || text === null) read = { text, is: readKept() };
  const { all, on } = read!.is;
  if (!all.some(({ id }) => id === open)) open = on;
  return { all, on: open! };
}
function readKept(): Kept {
  const { all, on } = keptDraft<Kept>(KEY);
  const stories = (Array.isArray(all) ? all : []).flatMap((one: unknown): StoryDraft[] => {
    const { id, title, pages } = (one ?? {}) as Partial<Record<keyof StoryDraft, unknown>>;
    return Number.isInteger(id) && Array.isArray(pages) && pages.length > 0 ? [{ id: id as number, title: keptWords(title, MAX_TITLE), pages: pages.slice(0, MOST_PAGES).map(asPageDraft) }] : [];
  }).slice(0, MOST_STORIES);
  if (stories.length === 0) stories.push(FIRST);
  return { all: stories, on: stories.some(({ id }) => id === on) ? (on as number) : stories[0].id };
}
const keep = (is: Kept): boolean => keepDraft(KEY, is);

export const stories = (): readonly StoryDraft[] => kept().all;
export function storyDraft(): StoryDraft {
  const { all, on } = kept();
  return all.find(({ id }) => id === on)!;
}
/** Is there anything on that page, or in that story? */
export const isEmptyPage = (page: PageDraft): boolean => asPage(page) === null;
export const isEmptyStory = ({ title, pages }: StoryDraft): boolean => title.trim() === '' && pages.every(isEmptyPage);

/** False if it could not be kept, as all of these: change the one that they are at… */
export function keepStory(change: Partial<Omit<StoryDraft, 'id'>>): boolean {
  const { all, on } = kept();
  return keep({ all: all.map((one) => (one.id === on ? { ...one, ...change } : one)), on });
}
/** …go on with another one of them, whether or not that is kept… */
export function openStory(id: number): void {
  open = id;
  keep(kept());
}
/** …begin one more, or go to one that they have begun already and not written anything in… */
export function beginStory(): boolean {
  const { all } = kept();
  const empty = all.find(isEmptyStory);
  const one = empty ?? blank();
  if (!empty && (all.length >= MOST_STORIES || !keep({ all: [...all, one], on: one.id }))) return false;
  openStory(one.id);
  return true;
}
/** …or throw away the one that they are at. (What was printed of it stays.) */
export function dropStory(): boolean {
  const { all, on } = kept();
  const [at, left] = [all.findIndex(({ id }) => id === on), all.filter(({ id }) => id !== on)];
  const then = left.length === 0 ? [blank()] : left;
  const { id } = then[Math.min(at, then.length - 1)];
  if (!keep({ all: then, on: id })) return false;
  open = id;
  return true;
}

/** What one is called, for its author. */
export const draftTitle = ({ title, pages }: { title: string; pages: readonly StoryPage[] }): string => title.trim() || plainTitle({ what: 'story', pages });

let last: { of: string; is: StoryBook | null } | null = null;
/** The one that they are at, as it would be printed now: without the pages that have nothing on them. Null if that is all of them. */
export function storyNow(draft = storyDraft()): StoryBook | null {
  const pages = draft.pages.map(asPage).filter((page): page is StoryPage => page !== null);
  const plain = { what: 'story', title: draftTitle({ title: draft.title, pages }), pages, by: me(), sig: UNSIGNED };
  const of = JSON.stringify(plain);
  if (last?.of !== of) {
    // (As everybody reads it: that is what is signed.)
    const is = pages.length > 0 ? asBook(plain) : null;
    last = { of, is: is?.what === 'story' ? { ...is, sig: signIdentity(toSign(is)) } : null };
  }
  return last!.is;
}

/** Did who it says wrote it sign it? */
export const isSignedStory = (story: StoryBook): boolean => isSignedBy(story.by, toSign(story), story.sig);
/** …or is it a book that nobody signs? */
export const isSignedBook = (book: Book | null): boolean => book?.what !== 'story' || isSignedStory(book);
