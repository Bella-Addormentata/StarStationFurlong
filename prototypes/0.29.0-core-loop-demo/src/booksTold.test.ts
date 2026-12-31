/**
 * 📖 `books` in a room's doc, and what a browser keeps of the books that its player has with them (booksTold.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { PAPER, type BookKind } from './bookKinds';
import { kindOfPrint, type Book } from './books';
import { BOOKS_KEPT, forgetBooks, tellBooksTo, tellOfBooksIn } from './booksTold';
import { KNITS } from './knitTestKit';
import { noOre } from './ore';

const pages: Book = { what: 'skill', skill: 'assembly', vol: 1, to: 20, title: 'Screws', by: { key: 'ann-key', name: 'Ann' } };
const [card, wool]: Book[] = [{ ...pages, cover: 'card' }, { ...pages, cover: KNITS[1] }];
const [a, b, c] = [pages, card, wool].map(kindOfPrint);
let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
});
/** Another game, that has not heard of any. */
async function game() {
  vi.resetModules();
  return { ...(await import('./booksTold')), ...(await import('./books')), pack: await import('./orePack') };
}

it('a room is told of those that somebody brings, once, and tells others', async () => {
  const doc = new Y.Doc();
  tellOfBooksIn(doc, { ...noOre(), iron: 1, [PAPER]: 5, [a]: 1, [c]: 2 });
  expect(doc.getMap('books').toJSON()).toEqual({ [a]: pages, [c]: wool });
  const before = Y.encodeStateVector(doc);
  tellBooksTo(doc, [c, 'bookaaaaaaaaaaaa' as BookKind]);
  expect(Y.encodeStateVector(doc)).toEqual(before);
  const other = await game();
  other.hearBooksOf(doc);
  expect([other.bookIn(a), other.bookIn(c), other.bookIn(b)]).toEqual([pages, wool, null]);
});

it('a room forgets those that are gone, where there are a great many', () => {
  const doc = new Y.Doc();
  const all = Array.from({ length: BOOKS_KEPT + 1 }, (_, i) => kindOfPrint({ ...pages, title: `N ${i}` }));
  tellBooksTo(doc, all.slice(0, BOOKS_KEPT));
  forgetBooks(doc, [all[3]]);
  expect(doc.getMap('books').size).toBe(BOOKS_KEPT);
  tellBooksTo(doc, all);
  forgetBooks(doc, [all[3]]);
  expect([...doc.getMap('books').keys()]).toEqual([all[3]]);
});

it('a browser keeps what is in those of its pack, for a game that starts anew', async () => {
  const one = await game();
  for (const book of [pages, card, wool]) one.kindOfPrint(book);
  expect(one.pack.stowAll({ [b]: 2, [PAPER]: 1 })).toBe(true);
  expect(JSON.parse(store.get('ssf-books')!)).toEqual({ [b]: card });
  const next = await game();
  expect(next.bookIn(b)).toBeNull();
  expect([next.pack.readPack()[b], next.bookIn(b)]).toEqual([2, card]);
});
