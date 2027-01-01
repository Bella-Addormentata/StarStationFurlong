/**
 * 🔖 At which page of a story the player is (stories.ts), and whether they have been at its last one: the bookmarks of those that they had open last, as
 * this browser keeps them for each player.
 *
 * Pinned by stories.test.ts.
 */

import { isBook, type BookKind } from './bookKinds';
import { keepDraft, keptDraft } from './keptDraft';
import { MOST_PAGES } from './stories';

const KEY = 'ssf-bookmarks';
const MOST = 60;

/** `page`: 0 is the first. */
export interface Bookmark { page: number; read: boolean }
type Kept = { marks: Array<[BookKind, number, boolean]> };

const isMark = (one: unknown): one is Kept['marks'][number] =>
  Array.isArray(one) && isBook(one[0]) && Number.isInteger(one[1]) && one[1] >= 0 && one[1] < MOST_PAGES && typeof one[2] === 'boolean';
function marks(): Kept['marks'] {
  const { marks: all } = keptDraft<Kept>(KEY);
  return Array.isArray(all) ? all.filter(isMark) : [];
}

/** Null for one that they never opened. */
export function bookmarkIn(kind: BookKind): Bookmark | null {
  const mark = marks().find(([one]) => one === kind);
  return mark ? { page: mark[1], read: mark[2] } : null;
}
/** They are at this page now, of so many. */
export function keepBookmark(kind: BookKind, page: number, pages: number): void {
  const read = page === pages - 1 || (bookmarkIn(kind)?.read ?? false);
  keepDraft(KEY, { marks: [[kind, page, read], ...marks().filter(([one]) => one !== kind)].slice(0, MOST) });
}
