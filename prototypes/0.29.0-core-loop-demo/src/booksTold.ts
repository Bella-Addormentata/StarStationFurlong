/**
 * 📖 What is in the books and pages that are somewhere (books.ts, toldGoods.ts): `books` in a room's doc has it for all that ever were
 * in that room, and this browser for those that its player has with them.
 *
 *   `<kind>` → the record of a book or of pages
 *
 * Pinned by booksTold.test.ts.
 */

import type * as Y from 'yjs';
import { PAPER, isBook, isPages, type BookKind, type PageKind } from './bookKinds';
import { learnPrint, printIn } from './books';
import type { Cargo } from './cargo';
import { printsIn } from './ore';
import { toldHere, toldInRoom } from './toldGoods';

const them = { isOne: (kind: unknown): kind is BookKind | PageKind => isBook(kind) || isPages(kind), known: printIn, learn: learnPrint };

/** So many a room keeps in any case. (Each is a line, or some 2 KB if it is bound in fabric, or 🖼️ is a poster with a picture on it.) */
export const BOOKS_KEPT = 300;
export const { hear: hearBooksOf, tell: tellBooksTo, forget: forgetBooks } = toldInRoom({ under: 'books', most: BOOKS_KEPT, ...them });

/** All books and pages in there, but blank paper. */
export const booksIn = (...cargo: Cargo[]): Array<BookKind | PageKind> => printsIn(...cargo).filter((kind) => kind !== PAPER);
/** The room is to know what is in all of those. */
export const tellOfBooksIn = (doc: Y.Doc, ...cargo: Cargo[]): void => tellBooksTo(doc, booksIn(...cargo));

export const { keep: keepBooks, hearOf: hearOfBooks } = toldHere({ key: 'ssf-books', most: 120, named: /"(?:book|page)[a-z]{12}"/g, ...them });
