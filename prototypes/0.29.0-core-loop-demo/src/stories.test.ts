/**
 * 📔 Stories and photo albums: what a record of one may say, and that only its author can have signed it (stories.ts); how the player writes them with TYPE
 * (storiesHere.ts, crtStory.ts); and how somebody reads one, page by page (readingHere.ts, readingBar.ts, storiesRead.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAPER, type BookKind, type PageKind } from './bookKinds';
import { aboutWords, asBook, beenWords, coverColors, kindOfPrint, learnPrint, paperOfBook, plainTitle, shortWords, STORY_CARD, type Book, type StoryBook } from './books';
import { bindingOf } from './bookBench';
import { hasRead } from './booksRead';
import { pageButton, paintStoryOnTube, storyWords } from './crtStory';
import { nowWhat, takesOf } from './crtTypeApp';
import type { CrtScreenSurface } from './crtDeskScreen';
import { getIdentityPub } from './keypair';
import { noOre, type SomeOre } from './ore';
import { DOTS, pictureOf } from './posters';
import { beginWords, bookInPaws, bookOf, pageOpen, readBook, shutBook, tendReading, turnPages } from './readingHere';
import { pageHtml, readingHtml } from './readingBar';
import { shelfPanelHtml } from './shelfPanel';
import { takeInPaws } from './spoolHere';
import { MAX_PAGE, MOST_PAGES, MOST_PICTURES, asWritten, pagesWords, type StoryPage } from './stories';
import { MOST_STORIES, beginStory, draftTitle, dropStory, isSignedBook, isSignedStory, keepStory, openStory, stories, storyDraft, storyNow, type PageDraft, type StoryDraft } from './storiesHere';
import { bookmarkIn, keepBookmark } from './storiesRead';
import { calledNow } from './typeSheets';

const PICTURE = pictureOf(Array.from({ length: DOTS.w * DOTS.h }, (_, i) => i % 3 === 0));
const by = { key: 'bo-key', name: 'Bo <b>' };
const sig = 'x'.repeat(86);
const PAGES: StoryPage[] = [{ text: 'Once <upon> a time\n\nthere was a fox.' }, { text: 'It had a ship.', picture: PICTURE }, { text: 'The end.' }];
const story: StoryBook = { what: 'story', title: 'The <fox>', pages: PAGES, by, sig, cover: 'card' };
const kind = kindOfPrint(story) as BookKind;
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

let store = new Map<string, string>();
const have = (pack: SomeOre): void => { store.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: 'a' })); };
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => store.delete(key) });
  shutBook();
  takeInPaws(null);
});

describe('a record', () => {
  it('of one is only what makes sense', () => {
    expect(asBook(copy({ ...story, more: 1, skill: 'metalwork' }))).toEqual(story);
    const { cover: _, ...pages } = story;
    expect(asBook(copy(pages))).toEqual(pages);
    for (const wrong of [{ pages: [] }, { pages: 7 }, { pages: [...PAGES, {}] }, { pages: [null] }, { pages: [{ text: ' ' }] }, { pages: [{ text: 'A', picture: 'x' }] }, { pages: Array.from({ length: MOST_PAGES + 1 }, () => PAGES[0]) },
      { pages: Array.from({ length: MOST_PICTURES + 1 }, () => PAGES[1]) }, { sig: 'x' }, { sig: 7 }, { by: null }, { cover: 'gold' }]) expect(asBook({ ...story, ...wrong }), JSON.stringify(wrong).slice(0, 60)).toBeNull();
    // What is too long is cut, and what is in it in HTML is no more than words.
    expect(asWritten({ pages: [{ text: 'a'.repeat(900) }], sig })!.pages[0].text).toHaveLength(MAX_PAGE);
    expect((asBook({ ...story, title: '' }) as StoryBook).title).toBe('STORY');
  });

  it('has a name by all that is in it, bound or not', () => {
    const pages = kindOfPrint({ ...story, cover: undefined } as never);
    expect([kind, pages]).toEqual([expect.stringMatching(/^book[a-z]{12}$/), expect.stringMatching(/^page[a-z]{12}$/)]);
    for (const other of [{ title: 'The ox' }, { pages: PAGES.slice(1) }, { by: { ...by, name: 'Cy' } }, { sig: 'y'.repeat(86) }]) expect(kindOfPrint({ ...story, ...other })).not.toBe(kind);
    expect([learnPrint('bookabcdefghijkl', copy(story)), learnPrint(kind, copy(story))]).toEqual([false, true]);
    // (So does a kind of book that only a later version knows: a game passes that along as well.)
    const later = { what: 'atlas', maps: [1, 2], cover: 'card' };
    expect([learnPrint('bookabcdefghijkl', later), learnPrint('pageabcdefghijkl', later)]).toEqual([false, false]);
  });

  it('is a story, or an album if most of it is pictures', () => {
    const album: Book = { ...story, pages: [PAGES[1], PAGES[1], PAGES[0]] };
    expect([story, album].map(plainTitle)).toEqual(['STORY', 'PHOTO ALBUM']);
    expect([story, album].map((book) => coverColors(book))).toEqual([[STORY_CARD.story], [STORY_CARD.album]]);
    expect([aboutWords(story), aboutWords(album), pagesWords([PAGES[0]]), shortWords(story), beenWords(story, 2 / 3)]).toEqual(['A story of 3 pages', 'A photo album of 3 pages', 'A story of one page', '3 PAGES', 'You are at page 2 of 3']);
    expect([1, 4, 5, 12].map((n) => paperOfBook({ what: 'story', pages: Array.from({ length: n }, () => PAGES[0]) }))).toEqual([1, 1, 2, 3]);
  });
});

/** What there is before they wrote any; and pages as they come out of TYPE. */
const FIRST = { id: 0, title: '', pages: [{ id: 0, text: '' }] };
const drafts = (...pages: Array<Omit<PageDraft, 'id'>>): PageDraft[] => pages.map((page, id) => ({ id, ...page }));

describe('with TYPE', () => {
  it('there is one to write, and it is kept; what is printed of it is signed, and without its empty pages', () => {
    expect([stories().length, storyDraft(), storyNow()]).toEqual([1, FIRST, null]);
    expect(calledNow('story')).toEqual(['STORY', 'A NEW ONE']);
    keepStory({ title: 'Mine', pages: drafts({ text: 'One ' }, { text: '  ' }, { text: '', picture: PICTURE, photo: 'shot-1' }) });
    const is = storyNow()!;
    expect(is).toEqual({ what: 'story', title: 'Mine', pages: [{ text: 'One' }, { picture: PICTURE }], by: { key: getIdentityPub(), name: expect.any(String) }, sig: expect.any(String) });
    expect([isSignedStory(is), isSignedStory({ ...is, cover: 'card' }), storyNow() === is, calledNow('story')[1]]).toEqual([true, true, true, 'MINE']);
    for (const other of [{ title: 'Yours' }, { pages: [...is.pages, { text: 'And more' }] }, { pages: [{ text: 'One', picture: PICTURE }] }, { by: { ...is.by, name: 'Cy' } }, { by }]) expect(isSignedStory({ ...is, ...other })).toBe(false);
    expect([takesOf(is), nowWhat(is, 1)]).toEqual([{ [PAPER]: 1 }, 'PRINTED. THE PAGES ARE IN YOUR PACK: BIND THEM AT A WORKBENCH']);
    // Without a title it is called what it is.
    keepStory({ title: ' ' });
    expect([storyNow()!.title, draftTitle(storyDraft())]).toEqual(['STORY', 'STORY']);
    // And a workbench binds it as any other book.
    const bound = bindingOf(kindOfPrint(is) as PageKind, 'card', 1, { ...noOre(), [kindOfPrint(is)]: 1, [PAPER]: 1 })!;
    expect(bound.kind).toBe(kindOfPrint({ ...is, cover: 'card' }));
  });

  it('several are kept, and nothing is lost by beginning another one', () => {
    expect([beginStory(), stories().length]).toEqual([true, 1]);
    for (let i = 1; i <= MOST_STORIES; i++) {
      keepStory({ title: `No. ${i}` });
      expect(beginStory()).toBe(i < MOST_STORIES);
    }
    expect(stories().map(({ title }) => title)).toEqual(Array.from({ length: MOST_STORIES }, (_, i) => `No. ${i + 1}`));
    const ids = stories().map(({ id }) => id);
    expect(new Set(ids).size).toBe(MOST_STORIES);
    openStory(ids[2]);
    dropStory();
    expect([storyDraft().title, stories().length]).toEqual(['No. 4', MOST_STORIES - 1]);
    openStory(ids[MOST_STORIES - 1]);
    dropStory();
    expect(storyDraft().title).toBe(`No. ${MOST_STORIES - 1}`);
    while (stories().length > 1) dropStory();
    // (Another window may still have one of those on its screen: nothing that comes after it is called the same.)
    for (const again of [() => dropStory(), () => { keepStory({ title: 'Once more' }); beginStory(); }]) {
      again();
      expect(storyDraft()).toEqual({ id: expect.any(Number), title: '', pages: [{ id: expect.any(Number), text: '' }] });
      expect([0, ...ids]).not.toContain(storyDraft().id);
      ids.push(storyDraft().id);
    }
  });

  it('nonsense is nothing, and a browser that can keep nothing says so', () => {
    for (const wrong of ['{', '7', '{"all": 7}', '{"all": [7, null, {"id": "x"}, {"id": 2, "pages": []}], "on": 2}']) {
      store.set('ssf-stories', wrong);
      expect(storyDraft()).toEqual(FIRST);
    }
    store.set('ssf-stories', JSON.stringify({ all: [{ id: 4, title: 7, pages: [{ text: 'a'.repeat(900), picture: 'x', photo: 7 }, null] }], on: 9 }));
    expect(storyDraft()).toEqual({ id: 4, title: '', pages: [{ id: -1, text: 'a'.repeat(MAX_PAGE) }, { id: -2, text: '' }] });
    localStorage.setItem = () => { throw new Error('full'); };
    expect([keepStory({ title: 'X' }), beginStory(), dropStory()]).toEqual([false, false, false]);
  });

  it('each window goes on with its own one, whatever they write in another', () => {
    /** In the other window the last one is open, and they write on in that, or throw one away. */
    const there = (change: (all: StoryDraft[]) => StoryDraft[]): void => {
      const { all } = JSON.parse(store.get('ssf-stories')!) as { all: StoryDraft[] };
      const then = change(all);
      store.set('ssf-stories', JSON.stringify({ all: then, on: then.at(-1)!.id }));
    };
    keepStory({ title: 'First' });
    // (Also before anything was opened or begun in this one.)
    there((all) => [...all, { id: 7, title: 'Second', pages: drafts({ text: '' }) }]);
    expect(storyDraft().title).toBe('First');
    there((all) => all.map((one) => (one.id === 7 ? { ...one, title: 'Second, longer' } : one)));
    keepStory({ title: 'First, longer' });
    expect(stories().map(({ title }) => title)).toEqual(['First, longer', 'Second, longer']);
    // They throw away the first one there: this window goes on with what is left.
    there((all) => all.slice(1));
    expect(storyDraft().title).toBe('Second, longer');
    // And if nothing can be kept they can still look at another one of them.
    beginStory();
    localStorage.setItem = () => { throw new Error('full'); };
    openStory(7);
    expect(storyDraft().title).toBe('Second, longer');
  });

  it('says what is on each page, and how much room there is', () => {
    expect([pageButton({ id: 1, text: ' Once upon a time there was' }, 0), pageButton({ id: 1, text: '', picture: PICTURE }, 1), pageButton({ id: 1, text: 'A fox', picture: PICTURE }, 2), pageButton({ id: 1, text: ' ' }, 11)]).toEqual(['1 · ONCE UPON A TIME', '2 · ▣ A PICTURE', '3 · ▣ A FOX', '12 · EMPTY']);
    const says = (...pages: string[]): string => storyWords({ id: 1, title: '', pages: pages.map((text, id) => ({ id, text })) }, 0);
    expect([says(''), says('🎉'.repeat(MAX_PAGE - 1), ''), says('a'.repeat(MAX_PAGE), '', ' '), says('a', 'b')]).toEqual([
      'PAGE 1 OF 1. ROOM FOR 500 MORE LETTERS. WRITE UP HERE, OR PICK A PICTURE.', 'PAGE 1 OF 2. ROOM FOR 1 MORE LETTER. AN EMPTY PAGE IS LEFT OUT WHEN IT IS PRINTED.',
      'PAGE 1 OF 3. IT IS FULL. EMPTY PAGES ARE LEFT OUT WHEN IT IS PRINTED.', 'PAGE 1 OF 2. ROOM FOR 499 MORE LETTERS.',
    ]);
  });

  it('and the tube in the room shows the page, inside its window', () => {
    const [boxes, rect]: [number[][], { x: number; y: number; w: number; h: number }] = [[], { x: 25, y: 26, w: 227, h: 150 }];
    const surface = { fillStyle: '', globalAlpha: 1, fillRect: (...box: number[]) => { boxes.push(box); } } as unknown as CrtScreenSurface;
    keepStory({ title: 'W'.repeat(32), pages: drafts({ text: 'Wwwwwww wwwwwwwwwwwwwwwwwwwwwww\n'.repeat(15), picture: PICTURE }) });
    paintStoryOnTube(surface, rect);
    expect(boxes.length).toBeGreaterThan(500);
    for (const [x, y, w, h] of boxes) expect(x >= rect.x && y >= rect.y && x + w <= rect.x + rect.w && y + h <= rect.y + rect.h, `${[x, y, w, h]}`).toBe(true);
  });
});

describe('read', () => {
  const html = (over: object = {}): string => readingHtml({ ...bookOf(kind), read: hasRead(story), level: 0, lent: false, page: pageOpen(kind, story), signed: true, ...over });
  const buttons = (of: string): string[] => [...of.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  beforeEach(() => have({ [kind]: 1 }));

  it('it is turned page by page, for as long as they like, and they go on where they were', () => {
    expect([bookOf(kind).part, hasRead(story), words(html())]).toEqual([0, false, 'The &lt;fox&gt; by Bo &lt;b&gt; A story of 3 pages. READ IT PUT IT AWAY']);
    readBook(kind);
    expect(beginWords(kind)).toBe('📖 It is open at the top of your screen. Turn its pages there.');
    expect([bookInPaws()!.part, bookInPaws()!.reads, tendReading(true, 1_000), bookInPaws()!.open]).toEqual([1 / 3, true, null, true]);
    // No time turns its pages, nor ends it.
    expect([tendReading(true, 90_000_000), bookInPaws()!.part]).toEqual([null, 1 / 3]);
    expect([words(html()), buttons(html())]).toEqual(['The &lt;fox&gt; by Bo &lt;b&gt; page 1 of 3 Once &lt;upon&gt; a time there was a fox. NEXT ▸ SHUT IT PUT IT AWAY', ['turn:1', 'shut', 'away']]);
    turnPages(1);
    expect([words(html()), buttons(html()), html().includes('alt="A photo"')]).toEqual([expect.stringContaining('page 2 of 3 It had a ship. ◂ BACK NEXT ▸'), ['turn:-1', 'turn:1', 'shut', 'away'], true]);
    shutBook();
    turnPages(1);
    expect([words(html()), hasRead(story)]).toEqual([expect.stringContaining('You are at page 2 of 3. READ ON'), false]);
    readBook(kind);
    expect(pageOpen(kind, story)).toBe(1);
    turnPages(1);
    expect([words(html()), hasRead(story)]).toEqual([expect.stringContaining('The end. ◂ BACK PAGE 1 AGAIN'), true]);
    // It stays read whatever page they are at, and who was at the end begins anew.
    turnPages(1);
    expect([pageOpen(kind, story), hasRead(story)]).toEqual([0, true]);
    turnPages(-1);
    shutBook();
    expect(words(html())).toContain('✓ You have read it. A story of 3 pages. READ IT AGAIN');
    readBook(kind);
    expect(pageOpen(kind, story)).toBe(0);
  });

  it('in a browser that can keep nothing it is turned all the same', () => {
    localStorage.setItem = () => { throw new Error('full'); };
    readBook(kind);
    turnPages(1);
    expect([pageOpen(kind, story), bookOf(kind).part]).toEqual([1, 2 / 3]);
    turnPages(1);
    turnPages(1);
    expect([pageOpen(kind, story), hasRead(story)]).toEqual([0, false]);
    shutBook();
    expect(bookOf(kind).part).toBe(0);
  });

  it('one of a single page has nothing to turn, and one that its author never signed says so', () => {
    const one: StoryBook = { ...story, pages: [PAGES[0]] };
    const single = kindOfPrint(one) as BookKind;
    have({ [single]: 1 });
    readBook(single);
    expect([buttons(readingHtml({ ...bookInPaws()!, read: true, level: 0, lent: true, page: 0, signed: true })), hasRead(one)]).toEqual([['shut', 'away'], true]);
    for (const over of [{}, { reads: true }]) expect(words(html({ signed: false, ...over }))).toContain('It isn’t signed with the key of Bo &lt;b&gt;, so somebody else may have written it.');
  });

  it('no page of it is more than words and a picture', () => {
    const page = pageHtml({ pages: [{ text: '<img src=x onerror=alert(1)>', picture: PICTURE }] }, 0);
    expect([page.match(/<img/g)!.length, page.includes('&lt;img src=x')]).toEqual([1, true]);
  });

  it('of sixty of them it is known where they are', () => {
    const kinds = Array.from({ length: 61 }, (_, i) => `bookaaaaaaaaaa${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}` as BookKind);
    for (const one of kinds) keepBookmark(one, 1, 3);
    expect([bookmarkIn(kinds[0]), bookmarkIn(kinds[1]), bookmarkIn(kinds[60])]).toEqual([null, { page: 1, read: false }, { page: 1, read: false }]);
    store.set('ssf-bookmarks', '{"marks": [7, ["x", 1, true], ["bookaaaaaaaaaaaa", 99, true], ["bookaaaaaaaaaaaa", 1, "x"]]}');
    expect(bookmarkIn('bookaaaaaaaaaaaa')).toBeNull();
  });

  it('on a shelf it is called what it is', () => {
    const on = { kind, book: story, copies: 1, moves: 0, part: 1 / 3, read: false, reads: false, signed: true };
    const shelf = { id: 'shelf-a', stands: true, ore: { ...noOre(), [kind]: 1 }, owes: noOre(), label: { by, at: 0, opens: [] } } as never;
    const says = (over: object): string => words(shelfPanelHtml({ shelf, me: 'x', on: [{ ...on, ...over }], own: [], at: kind, arms: false, left: 9, lets: false, people: [], log: [], now: 0, refused: '' }));
    expect(says({})).toMatch(/STORY 3 PAGES The &lt;fox&gt; by Bo &lt;b&gt; A story of 3 pages You are at page 1 of 3 READ ON/);
    expect(says({ reads: true, part: 2 / 3 })).toContain('Your fox is reading it: page 2 of 3');
    expect([says({}), says({ signed: false })].map((is) => is.includes('It isn’t signed with the key of Bo &lt;b&gt;, so somebody else may have written it.'))).toEqual([false, true]);
    expect([isSignedBook(story), isSignedBook(null)]).toEqual([false, true]);
  });
});
