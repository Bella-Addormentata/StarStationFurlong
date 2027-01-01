/**
 * 📖 The player reads a book (readingHere.ts): it goes on by itself while their fox stays where it is, and they can stop and go on later. And the
 * bar that says so (readingBar.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Bo', getPlayerName: () => 'Bo' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'bo-key', hasStoredIdentity: () => true }));

import type { BookKind } from './bookKinds';
import { kindOfPrint, msToRead, type Book } from './books';
import { hasRead, msRead } from './booksRead';
import { noOre, type OreCount } from './ore';
import { bookInPaws, bookOf, isReading, readBook, shutBook, subscribeReading, tendReading } from './readingHere';
import { ReadingBar, forThem, readingHtml, type ReadingState } from './readingBar';
import { takeInPaws } from './spoolHere';

const book: Book = { what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Hot <metal>', by: { key: 'ann-key', name: 'Ann & Co' }, cover: 'card' };
const [kind, other] = [book, { ...book, title: 'Zinc' }].map(kindOfPrint) as BookKind[];
const ALL = msToRead(book);
let store = new Map<string, string>();
const have = (pack: Partial<OreCount>): void => { store.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: 'a' })); };
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => store.delete(key) });
  shutBook();
  takeInPaws(null);
  have({ [kind]: 1, [other]: 1 });
});

describe('reading', () => {
  it('takes half as long as writing did, and only the time counts in which the fox stays where it is', () => {
    expect([bookInPaws(), ALL]).toEqual([null, 60_000]);
    readBook(kind);
    expect(bookInPaws()).toEqual({ kind, book, part: 0, reads: true, open: false });
    expect(tendReading(true, 1000)).toBeNull();
    tendReading(true, 1000 + ALL / 4);
    expect(bookInPaws()).toMatchObject({ part: 0.25, open: true });
    // It walks for a while: what is up to its first step counts, and nothing after that.
    tendReading(false, 1000 + ALL / 2);
    expect(bookInPaws()).toMatchObject({ part: 0.5, reads: true, open: false });
    tendReading(false, 500_000);
    tendReading(true, 600_000);
    expect(bookInPaws()!.part).toBe(0.5);
    expect(tendReading(true, 600_000 + ALL / 2 - 1)).toBeNull();
    expect(hasRead(book)).toBe(false);
    expect(tendReading(true, 600_000 + ALL / 2)).toEqual({ kind, book, says: '📖 You have read “Hot <metal>”. What you make counts twice for METALWORK, from level 0 to 25.' });
    expect([hasRead(book), isReading(kind), bookInPaws()]).toEqual([true, false, { kind, book, part: 0, reads: false, open: false }]);
    expect(tendReading(true, 900_000)).toBeNull();
  });

  it('goes on where they were, also in a game that starts anew', () => {
    readBook(kind);
    tendReading(true, 0);
    tendReading(true, 20_000);
    shutBook();
    expect([msRead(kind), bookInPaws()!.reads, bookInPaws()!.part.toFixed(2)]).toEqual([20_000, false, '0.33']);
    readBook(kind);
    // (Of what a computer slept through only so much counts.)
    tendReading(true, 1_000_000);
    tendReading(true, 1_005_000);
    expect(msRead(kind)).toBe(25_000);
    tendReading(true, 1_005_001);
    expect(bookOf(kind).part * ALL).toBeCloseTo(25_001);
  });

  it('a computer that slept has not read on', () => {
    have({ [kind]: 1 });
    const long = kindOfPrint({ ...book, vol: 4, to: 100 }) as BookKind;
    have({ [long]: 1 });
    readBook(long);
    tendReading(true, 0);
    expect(tendReading(true, 8 * 3_600_000)).toBeNull();
    expect(bookOf(long).part * msToRead({ what: 'skill', vol: 4, to: 100 })).toBeCloseTo(90_000);
  });

  it('ends as the book leaves their paws, and only one is read at a time', () => {
    const heard = vi.fn();
    const stop = subscribeReading(heard);
    readBook(kind);
    tendReading(true, 0);
    tendReading(true, 10_000);
    readBook(other);
    expect([isReading(kind), isReading(other), msRead(kind)]).toEqual([false, true, 10_000]);
    takeInPaws(null);
    expect([isReading(other), bookInPaws()]).toEqual([false, null]);
    readBook(kind);
    // Somebody else has it now.
    have({ [other]: 1 });
    expect([tendReading(true, 11_000), isReading(kind)]).toEqual([null, false]);
    expect(heard.mock.calls.length).toBeGreaterThan(4);
    stop();
  });

  it('nobody reads what their game knows nothing of', () => {
    have({ bookaaaaaaaaaaaa: 1 });
    readBook('bookaaaaaaaaaaaa');
    expect(bookInPaws()).toBeNull();
    takeInPaws('bookaaaaaaaaaaaa');
    expect(bookInPaws()).toEqual({ kind: 'bookaaaaaaaaaaaa', book: null, part: 0, reads: false, open: false });
  });
});

describe('the bar', () => {
  const state = (over: Partial<ReadingState> = {}): ReadingState => ({ kind, book, part: 0, reads: false, open: false, read: false, level: 10, lent: false, page: 0, signed: true, ...over });
  const words = (over?: Partial<ReadingState>): string => readingHtml(state(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const buttons = (over?: Partial<ReadingState>): string[] => [...readingHtml(state(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

  it('says what it is and what it does for them, and how far they are', () => {
    expect(words()).toBe('Hot &lt;metal&gt; by Ann &amp; Co METALWORK 1 What you make counts twice for METALWORK, from level 0 to 25. READ IT PUT IT AWAY');
    expect([buttons(), buttons({ reads: true }), buttons({ part: 0.3 })]).toEqual([['read', 'away'], ['shut', 'away'], ['read', 'away']]);
    expect(words({ part: 0.3 })).toMatch(/30% read\. READ ON PUT IT AWAY$/);
    expect(words({ part: 0.5, reads: true, open: true })).toBe('Hot &lt;metal&gt; by Ann &amp; Co “The more of them you make, the better. Nothing that you make there ever fails.” 50% read, less than a minute to go. You needn\'t look on. SHUT IT PUT IT AWAY');
    expect(words({ part: 0.5, reads: true })).toContain('Stand still or sit down somewhere, and your fox reads on.');
    expect(words({ read: true })).toMatch(/✓ You have read it\. .* READ IT AGAIN PUT IT AWAY$/);
    // 📚 One off a bookshelf goes back there, and not into their pack.
    expect([words({ lent: true }), buttons({ lent: true })]).toEqual([expect.stringMatching(/READ IT PUT IT BACK$/), ['read', 'away']]);
    expect([words({ book: null }), buttons({ book: null })]).toEqual(['📖 A book. Your game does not know yet what is in it. PUT IT AWAY', ['away']]);
  });
  it('📒 says what is in a recipe book, until they can make all of that', () => {
    const recipes: Book = { what: 'recipes', title: 'Mine', by: book.by, cover: 'card', things: [{ yarn: { cotton: 4, iron: 1, copper: 1 } }] };
    expect([words({ book: recipes }), words({ book: recipes, read: true })]).toEqual([
      'Mine by Ann &amp; Co RECIPE BOOK How to make oxblood and verdigris tweed cotton yarn. READ IT PUT IT AWAY', 'Mine by Ann &amp; Co RECIPE BOOK ✓ You can make all that is in it. READ IT AGAIN PUT IT AWAY',
    ]);
    // Without a title of its own it is called what it is, once.
    expect(words({ book: { ...recipes, title: 'RECIPE BOOK' }, read: true })).toBe('RECIPE BOOK by Ann &amp; Co ✓ You can make all that is in it. READ IT AGAIN PUT IT AWAY');
  });
  it('says who has nothing of it, or not yet', () => {
    const three: Book = { ...book, vol: 3, to: 60 };
    expect([10, 50, 59, 60, 90].map((level) => forThem({ read: false, level }, three))).toEqual([
      'What you make counts twice for METALWORK, from level 50 to 60. You are at level 10 now.', 'What you make counts twice for METALWORK, from level 50 to 60.', 'What you make counts twice for METALWORK, from level 50 to 60.',
      'You are at level 60 yourself. It has nothing new for you.', 'You are at level 90 yourself. It has nothing new for you.',
    ]);
  });
  it('reads on while the page is behind another one, where nothing is drawn', () => {
    vi.useFakeTimers({ now: 5_000_000 });
    const page = { hidden: false, activeElement: null, body: { appendChild: () => undefined }, createElement: () => ({ style: {}, addEventListener: () => undefined, contains: () => false }) };
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('innerWidth', 1200);
    try {
      const done = vi.fn();
      const at = { x: 1, z: 2 };
      const bar = new ReadingBar({ free: () => false, at: () => at, pawsFree: () => true, done, gone: vi.fn() });
      readBook(kind);
      for (let i = 0; i < 40; i++) { bar.update(); vi.advanceTimersByTime(25); }
      const part = bookInPaws()!.part;
      expect(part).toBeGreaterThan(0);
      // The page is there, but its frames are not: that is not for this clock to mend.
      vi.advanceTimersByTime(10_000);
      expect(bookInPaws()!.part).toBe(part);
      page.hidden = true;
      vi.advanceTimersByTime(ALL - 20_000);
      expect([bookInPaws()!.reads, done.mock.calls.length]).toEqual([true, 0]);
      vi.advanceTimersByTime(20_000);
      expect([bookInPaws()!.reads, hasRead(book), done.mock.calls]).toEqual([false, true, [['📖 You have read “Hot <metal>”. What you make counts twice for METALWORK, from level 0 to 25.']]]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
