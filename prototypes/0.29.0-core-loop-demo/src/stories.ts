/**
 * 📔 Stories and photo albums (Dorkmo, 2026-12-31: "Any other printer or word processor ideas?"): a book whose pages the player really writes, with TYPE on
 * the desk computer (crtStory.ts), and whoever has it really reads, page by page (readingBar.ts). On each page there are some words, a picture from the
 * CAMERA of their phone in dots as on a poster (posters.ts), or both. It is bound at a workbench, stands on a shelf, and is given away as all books are
 * (books.ts). Nobody gets any better by it.
 *
 * Its author signs it, as what is in it is what they say: nobody can put words into somebody else's mouth.
 *
 * Pure: no DOM, no docs. Pinned by stories.test.ts.
 */

import type { Named } from './crates';
import { peerText } from './peerName';
import { isPicture } from './posters';

export interface StoryPage {
  text?: string;
  picture?: string;
}
/** What is in one. (Its title, who wrote it and what it is bound in are as with any book.) */
export interface Written {
  pages: readonly StoryPage[];
  /** The author's signature: toSign(). */
  sig: string;
}

/** So many letters go on a page, as a person counts them; and so many pages into a book, no more of them with a picture than that. */
export const MAX_PAGE = 500;
export const MOST_PAGES = 12;
export const MOST_PICTURES = 6;
/** So many pages are printed on one stack of paper. */
const A_STACK = 4;
export const paperForPages = (pages: number): number => Math.ceil(pages / A_STACK);

/** One page; null for one with nothing on it. */
export function asPage(value: unknown): StoryPage | null {
  const { text, picture } = (value ?? {}) as Partial<Record<keyof StoryPage, unknown>>;
  const says = peerText(text, MAX_PAGE);
  if (picture !== undefined && !isPicture(picture)) return null;
  return says || picture !== undefined ? { ...(says && { text: says }), ...(picture !== undefined && { picture }) } : null;
}
/** All that is in one, out of a record; null for anything that makes no sense. */
export function asWritten({ pages, sig }: Partial<Record<keyof Written, unknown>>): Written | null {
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > MOST_PAGES || typeof sig !== 'string' || !/^[\w-]{86}$/.test(sig)) return null;
  const all = pages.map(asPage);
  return all.every((one): one is StoryPage => one !== null) && picturesIn(all) <= MOST_PICTURES ? { pages: all, sig } : null;
}
export const picturesIn = (pages: readonly StoryPage[]): number => pages.filter(({ picture }) => picture !== undefined).length;

/** What the author signs. (Not what it is bound in: whoever has the pages does that.) */
export const toSign = ({ title, by, pages }: { title: string; by: Named } & Pick<Written, 'pages'>): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(['ssf-story:v1', by.key, by.name, title, pages.map(({ text = '', picture = '' }) => [text, picture])]));

/** It is an album if there is a picture on most of its pages. */
export const isAlbum = (pages: readonly StoryPage[]): boolean => 2 * picturesIn(pages) > pages.length;
/** "A story of 5 pages." */
export const pagesWords = (pages: readonly StoryPage[]): string => `${isAlbum(pages) ? 'A photo album' : 'A story'} of ${pages.length === 1 ? 'one page' : `${pages.length} pages`}`;
