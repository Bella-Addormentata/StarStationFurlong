/**
 * 📒 Guest books (guestBook.ts): what a record of one may say, that everybody can write in one that hangs here and nobody in another player's name (guestsHere.ts), who
 * can tear out what, what whoever hung it up hears of it, and what the panel and the pages look like.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
const signed = (key: string, bytes: Uint8Array): string => createHash('sha512').update(key).update(bytes).digest('base64url');
vi.mock('./keypair', () => ({
  getIdentityPub: () => player.me.key, hasStoredIdentity: () => true, signIdentity: (bytes: Uint8Array) => signed(player.me.key, bytes),
  verifyIdentityStrict: (key: string, bytes: Uint8Array, sig: string) => signed(key, bytes) === sig,
  fastStrictCheck: async (key: string, bytes: Uint8Array, sig: string) => signed(key, bytes) === sig,
}));

import { setAuthorHidden } from './boardDoc';
import { printInfo, type PageKind } from './bookKinds';
import { isSheet, kindOfPrint, nameOfSingle } from './books';
import type { Named } from './crates';
import { bindCratesDoc, crates } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { MAX_ENTRY, MOST_ENTRIES, PLAIN_GUESTS, asEntry, asGuestBook, entryBytes, entryKey, guestsWords, type GuestBook } from './guestBook';
import { GUESTS, NAMES, paintGuestBook } from './guestPaint';
import { bindGuestsDoc, isReading } from './guestsDoc';
import { guestBookIn, guestsDraft, guestsNow, guestsOf, guestsSaid, keepGuests, noteSeen, ownToday, pagesOn, tearOut, tendGuests, writeIn } from './guestsHere';
import { guestsHeadHtml, guestsListHtml, newGuestsWords, roomLeft, writeRefusal } from './guestsPanel';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, type SomeOre } from './ore';
import { rockDay } from './oreRocks';
import { readPack } from './orePack';
import { sheetLines } from './posterPanel';
import { hangUp, takeDown } from './postersHere';

const [ann, bo, cy] = ['Ann', 'Bo <b>', 'Cy'].map((name): Named => ({ key: `${name.slice(0, 3).trim().toLowerCase()}-key`, name }));
const NOW = Date.UTC(2027, 0, 5, 12);
const DAY = 86_400_000;
const book: GuestBook = { what: 'guests', title: 'Guests of the <bar>', ink: 'blue', day: rockDay(NOW), by: ann };
const kind = kindOfPrint(book) as PageKind;
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const stores = new Map<string, Map<string, string>>();
function play(who: Named, pack?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (pack) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name }));
}
let rooms = 0;
/** A room of its own, as the player is in it. */
function enter(doc = new Y.Doc(), id = `room-${++rooms}`): Y.Doc {
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindGuestsDoc(doc, id);
  bindModuleBuildDoc(doc, id);
  if (readAllFurniture().size === 0) writeFurnitureItem({ id: 'chair', kind: 'sofa-back', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  return doc;
}
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(player.me.key)!.get(key) ?? null, setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); } });
  setRoomStateArrivedCheck(() => true);
  play(ann);
});
const writes = (who: Named, text: string, now = NOW): ReturnType<typeof writeIn> => {
  const was = player.me;
  play(who);
  const why = writeIn(kind, text, now);
  play(was);
  return why;
};
const stands = (now = NOW): string[] => guestsOf(kind, now).map(({ by, text }) => `${by.name}: ${text}`);
/** The same once the signatures of all that are looked at, a few at a time. */
const checked = async (of = kind, now = NOW): Promise<number> => {
  do {
    guestsOf(of, now);
    await new Promise((go) => setTimeout(go, 0));
  } while (isReading());
  return guestsOf(of, now).length;
};

describe('a record', () => {
  it('of a book is only what makes sense, and it goes on a wall', () => {
    expect([asGuestBook(JSON.parse(JSON.stringify(book))), asGuestBook({ ...book, title: ' ' })?.title, asGuestBook({ ...book, title: 'W'.repeat(99) })?.title.length]).toEqual([book, PLAIN_GUESTS, 24]);
    for (const wrong of [null, 7, {}, { ...book, what: 'banner' }, { ...book, ink: 'white' }, { ...book, day: 1.5 }, { ...book, by: 7 }]) expect(asGuestBook(wrong)).toBeNull();
    expect([isSheet(book), nameOfSingle(book), guestBookIn(kind), printInfo(kind).many]).toEqual([true, book.title, book, 'guest books “Guests of the ‹bar›”']);
    expect(words(sheetLines(book, NOW).join(' '))).toBe('Guests of the &lt;bar&gt; A guest book, begun on JANUARY 5, 2027. Hang it up, and everybody who comes by can write in it.');
  });
  it('of an entry, too', () => {
    const entry = { text: 'It was nice\nhere', by: bo, at: NOW, sig: 'x'.repeat(86) };
    expect([asEntry({ ...entry, more: 1 }), asEntry({ ...entry, text: '🎉'.repeat(999) })?.text]).toEqual([entry, '🎉'.repeat(MAX_ENTRY)]);
    for (const wrong of [null, 7, { ...entry, text: ' \n ' }, { ...entry, text: 7 }, { ...entry, by: 'Bo' }, { ...entry, at: 0 }, { ...entry, at: '5' }, { ...entry, sig: 'x'.repeat(87) }]) expect(asEntry(wrong)).toBeNull();
    expect([0, 1, 7].map(guestsWords)).toEqual(['Nobody has written in it yet', 'One entry', '7 entries']);
  });
  it('is made with TYPE, with a name or without', () => {
    expect([guestsDraft(), guestsNow(undefined, NOW)]).toEqual([{ title: '', ink: 'black' }, { ...book, title: PLAIN_GUESTS, ink: 'black' }]);
    keepGuests({ title: 'Ours', ink: 'rust' });
    expect(guestsNow(undefined, NOW)).toEqual({ ...book, title: 'Ours', ink: 'rust' });
    stores.get(ann.key)!.set('ssf-guest-book', '{"title": 7, "ink": "white"}');
    expect(guestsDraft()).toEqual({ title: '', ink: 'black' });
  });
});

describe('in a room', () => {
  it('everybody writes in it once a day, and can change that', () => {
    enter();
    expect([writes(bo, 'Nice bar!'), writes(cy, 'Good tea.\n\nSee you', NOW + 1_000), writes(cy, ' ')]).toEqual([null, null, 'nothing']);
    expect(stands()).toEqual(['Cy: Good tea.\n\nSee you', 'Bo <b>: Nice bar!']);
    writes(bo, 'Very nice bar!', NOW + 2_000);
    expect(stands()).toEqual(['Bo <b>: Very nice bar!', 'Cy: Good tea.\n\nSee you']);
    writes(bo, 'I am back', NOW + DAY);
    expect(stands(NOW + DAY)).toEqual(['Bo <b>: I am back', 'Bo <b>: Very nice bar!', 'Cy: Good tea.\n\nSee you']);
    play(bo);
    expect([ownToday(kind, NOW + DAY)?.text, ownToday(kind, NOW + 2 * DAY)]).toEqual(['I am back', null]);
    setRoomStateArrivedCheck(() => false);
    expect(writeIn(kind, 'Too soon', NOW)).toBe('coming');
  });

  it('nobody writes in another player’s name, nor is anything taken over from another book or room', async () => {
    const doc = enter(new Y.Doc(), 'here');
    writes(bo, 'Nice bar!');
    const map = doc.getMap('guests');
    const [[key, real]] = [...map.entries()] as Array<[string, Record<string, unknown>]>;
    // Somebody changes it, puts another name on it, or has it stand at another day: nobody sees that, and it is swept out.
    for (const wrong of [{ ...real, text: 'Bad bar!' }, { ...real, by: { ...bo, name: 'Ann' } }, { ...real, at: NOW + 1 }, { ...real, sig: 'x'.repeat(86) }]) {
      map.set(key, wrong);
      expect([stands(), await checked(), map.has(key)]).toEqual([[], 0, false]);
    }
    for (const nothing of [7, null]) {
      map.set(key, nothing);
      expect(await checked()).toBe(0);
    }
    map.set(key, { ...real });
    map.set(`${kind}:1:x`, { ...real });
    expect([stands(), await checked(), stands(), map.size]).toEqual([[], 1, ['Bo <b>: Nice bar!'], 1]);
    const other = kindOfPrint({ ...book, title: 'Another' }) as PageKind;
    map.set(entryKey(other, { by: bo, at: NOW }), { ...real });
    expect([await checked(other), map.size]).toEqual([0, 1]);
    const away = enter(new Y.Doc(), 'there');
    away.getMap('guests').set(key, { ...real });
    expect(await checked()).toBe(0);
    // What is in no book goes as soon as anybody writes.
    enter(doc, 'here');
    for (let i = 0; i < 6_000; i++) map.set(`x:${i}`, i);
    writes(cy, 'Hi');
    expect([stands(), map.size]).toEqual([['Cy: Hi', 'Bo <b>: Nice bar!'], 2]);
  });

  it('their own they can tear out, and who may edit the room any', () => {
    enter();
    writes(bo, 'Nice bar!');
    writes(cy, 'Good tea');
    const [tea, bar] = ['Good tea', 'Nice bar!'].map((text) => guestsOf(kind, NOW).find((one) => one.text === text)!.key);
    play(bo);
    expect([tearOut(kind, tea, false, NOW), tearOut(kind, bar, false, NOW), tearOut(kind, bar, false, NOW), stands()]).toEqual(['not yours', null, null, ['Cy: Good tea']]);
    play(ann);
    expect([tearOut(kind, tea, true, NOW), stands()]).toEqual([null, []]);
  });

  it('it holds so many, the last ones, whatever else somebody fills the room with', async () => {
    const doc = enter(new Y.Doc(), 'full');
    const guests = Array.from({ length: MOST_ENTRIES + 3 }, (_, i): Named => ({ key: `guest-${i}`, name: `Guest ${i}` }));
    guests.forEach((who, i) => writes(who, `No. ${i}`, NOW + i * 1_000));
    const now = NOW + guests.length * 1_000;
    expect([guestsOf(kind, now).length, guestsOf(kind, now)[0].text, guestsOf(kind, now).at(-1)!.text, doc.getMap('guests').size]).toEqual([MOST_ENTRIES, `No. ${MOST_ENTRIES + 2}`, 'No. 3', MOST_ENTRIES]);
    // Nonsense that says it is newer, more than the book holds, and something written ahead of every clock.
    doc.transact(() => {
      for (let i = 0; i < 400; i++) {
        const by = { key: `bad-${i}`, name: 'Bad' };
        doc.getMap('guests').set(entryKey(kind, { by, at: now + 1_000 }), { text: 'Buy this', by, at: now + 1_000, sig: 'y'.repeat(86) });
      }
      const late = { text: 'From tomorrow', by: cy, at: now + DAY };
      doc.getMap('guests').set(entryKey(kind, late), { ...late, sig: signed(cy.key, entryBytes('full', kind, late)) });
    });
    // (Before all that is looked at, too: what was there already stays.)
    expect([guestsOf(kind, now).length, guestsOf(kind, now)[0].text, await checked(kind, now), guestsOf(kind, now)[0].text, guestsOf(kind, now + DAY)[0].text, doc.getMap('guests').size]).toEqual([
      MOST_ENTRIES, `No. ${MOST_ENTRIES + 2}`, MOST_ENTRIES, `No. ${MOST_ENTRIES + 2}`, 'From tomorrow', MOST_ENTRIES + 1,
    ]);
  });

  it('what two wrote in the last place at the same time is no more than it holds either, and nobody sees the rest later', async () => {
    const doc = enter(new Y.Doc(), 'full');
    for (let i = 0; i < MOST_ENTRIES - 1; i++) writes({ key: `guest-${i}`, name: `Guest ${i}` }, `No. ${i}`, NOW + i * 1_000);
    const now = NOW + MOST_ENTRIES * 1_000;
    const elsewhere = new Y.Doc();
    Y.applyUpdate(elsewhere, Y.encodeStateAsUpdate(doc));
    writes(bo, 'Me first', now);
    enter(elsewhere, 'full');
    await checked(kind, now);
    writes(cy, 'No, me', now + 1);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(elsewhere));
    enter(doc, 'full');
    const map = doc.getMap('guests');
    map.set(`${kind}:1:x`, 7);
    map.set('x', { y: 1 });
    expect(map.size).toBe(MOST_ENTRIES + 3);
    // (Once a second, and as soon as the signatures of all are looked at.)
    for (let i = 0; i < 4; i++) {
      tendGuests(now + 2);
      await checked(kind, now + 2);
    }
    expect([map.size, guestsOf(kind, now + 2).length, stands(now + 2).slice(0, 2), stands(now + 2).at(-1)]).toEqual([MOST_ENTRIES, MOST_ENTRIES, ['Cy: No, me', 'Bo <b>: Me first'], 'Guest 1: No. 1']);
    play(ann);
    tearOut(kind, guestsOf(kind, now + 2)[5].key, true, now + 2);
    expect(stands(now + 2).at(-1)).toBe('Guest 1: No. 1');
    // Whose clock is slow doesn't push out what is newer than theirs.
    writes({ key: 'dee-key', name: 'Dee' }, 'Full again', now + 3);
    const before = stands(now + 3);
    expect([writes({ key: 'eve-key', name: 'Eve' }, 'I am late', NOW - 60_000), stands(now + 3)]).toEqual(['late', before]);
    expect(writeRefusal('late')).toContain('clock');
  });

  it('it hangs on its ledge, and what is written in it is there again once it hangs there again', async () => {
    play(ann, { [kind]: 1 });
    enter();
    const find = (item: { kind: string }) => (expect(item.kind).toBe('guest-book'), { x: 1, z: -4.99, rot: 0 as const });
    expect(await hangUp(kind, find, () => Infinity)).toBeNull();
    const [{ id }] = crates();
    expect([id.startsWith('poster-book_'), /^poster-\w{1,16}$/.test(id), readAllFurniture().get(id)?.kind, readPack()[kind] ?? 0]).toEqual([true, true, 'guest-book', 0]);
    writes(bo, 'Nice bar!');
    expect([await takeDown(id, true), readPack()[kind], await hangUp(kind, find, () => Infinity), stands()]).toEqual([null, 1, null, ['Bo <b>: Nice bar!']]);
  });

  it('who hung it up hears of new guests, once, and nobody else does', async () => {
    play(ann, { [kind]: 1 });
    const doc = enter();
    await hangUp(kind, () => ({ x: 1, z: -4.99, rot: 0 }), () => Infinity);
    writes(ann, 'Welcome!');
    expect(tendGuests(NOW)).toEqual([]);
    writes(bo, 'Nice bar!', NOW + 1_000);
    writes(cy, 'Good tea', NOW + 2_000);
    play(bo);
    expect(tendGuests(NOW + 3_000)).toEqual([]);
    play(ann);
    expect([tendGuests(NOW + 3_000), tendGuests(NOW + 4_000)]).toEqual([[{ title: book.title, who: [bo, cy] }], []]);
    // Somebody whose clock is ahead keeps nobody else’s from her, and one that was long on its way is news, too: after a while, so that she hears of many at once.
    const [dee, eve, flo] = ['Dee', 'Eve', 'Flo'].map((name): Named => ({ key: `${name}-key`, name }));
    writes(dee, 'Fast clock', NOW + 9 * 60_000);
    expect([tendGuests(NOW + 10_000), tendGuests(NOW + 23_000)]).toEqual([[], [{ title: book.title, who: [dee] }]]);
    writes(eve, 'Slow line', NOW - 3_600_000);
    writes(bo, 'I change that', NOW + 30_000);
    expect(tendGuests(NOW + 60_000)).toEqual([{ title: book.title, who: [eve] }]);
    // What she reads in it herself is no news.
    writes(flo, 'Bye', NOW + 61_000);
    noteSeen(kind, NOW + 62_000);
    expect(tendGuests(NOW + 90_000)).toEqual([]);
    writes(bo, 'Back again', NOW + DAY);
    setRoomStateArrivedCheck(() => false);
    expect(tendGuests(NOW + DAY)).toEqual([]);
    setRoomStateArrivedCheck(() => true);
    deleteFurnitureItem(crates()[0].id);
    expect(tendGuests(NOW + DAY)).toEqual([]);
    doc.destroy();
    expect([newGuestsWords({ title: 'Ours', who: [bo] }), newGuestsWords({ title: 'Ours', who: [bo, cy] }), newGuestsWords({ title: 'Ours', who: [bo, cy, ann, ann, ann] })]).toEqual([
      '📒 Bo <b> wrote in your guest book “Ours”.', '📒 Bo <b> and Cy wrote in your guest book “Ours”.', '📒 Bo <b>, Cy, Ann and 2 more wrote in your guest book “Ours”.',
    ]);
  });

  it('whom a player hid on the boards they don’t see here either', () => {
    enter();
    writes(bo, 'Nice bar!');
    const said = guestsSaid(NOW);
    expect(pagesOn({ ...noOre(), [kind]: 1 }, NOW)).toEqual({ book, names: [bo.name] });
    setAuthorHidden(bo.key, true);
    // (So the page in the room is painted again, too.)
    expect([stands(), pagesOn({ ...noOre(), [kind]: 1 }, NOW).names, guestsSaid(NOW) === said]).toEqual([[], [], false]);
    setAuthorHidden(bo.key, false);
    expect(stands()).toHaveLength(1);
  });
});

describe('what it looks like', () => {
  it('stays on its two pages, however long the words on them are', () => {
    for (const [title, names] of [['W'.repeat(24), Array.from({ length: 20 }, () => 'W'.repeat(40))], ['Wwwwwww wwwwww wwwwwwww', []], [PLAIN_GUESTS, ['Bo']]] as const) {
      const boxes: number[][] = [];
      const surface = { fillStyle: '', fillRect: (...box: number[]) => { boxes.push(box); } } as never;
      paintGuestBook(surface, { ...book, title, by: { ...ann, name: 'W'.repeat(32) } }, undefined, names);
      expect(boxes.length).toBeGreaterThan(NAMES);
      for (const [x, y, w, h] of boxes) expect(x >= 0 && y >= 0 && x + w <= GUESTS.w && y + h <= GUESTS.h, `${title} ${[x, y, w, h]}`).toBe(true);
    }
  });

  it('and the panel says what everybody wrote, as they wrote it', () => {
    enter();
    writes(bo, '<img src=x>\nNice!');
    const crate = { id: 'poster-book_1', stands: true, ore: { ...noOre(), [kind]: 1 }, owes: noOre(), label: { by: ann, at: 0, opens: [] } } as never;
    expect([words(guestsHeadHtml({ crate, book, entries: 1, now: NOW })), words(guestsHeadHtml({ crate: null, book: null, entries: 0, now: NOW }))]).toEqual([
      '📒 GUESTS OF THE &lt;BAR&gt; Ann began it on JANUARY 5, 2027. One entry. Write something in it, once a day. Everybody here can read it.', '📒 GUEST BOOK It is not there any more.',
    ]);
    const list = (over: object = {}): string => guestsListHtml({ crate, entries: guestsOf(kind, NOW), me: cy.key, edits: false, sure: '', refused: '', now: NOW + 120_000, ...over });
    expect([words(list()), list().includes('<img')]).toEqual(['&lt;img src=x&gt; Nice! Bo &lt;b&gt; · 2 min ago', false]);
    const [{ key }] = guestsOf(kind, NOW);
    expect([words(list({ me: bo.key })), words(list({ edits: true, sure: key }))]).toEqual(['&lt;img src=x&gt; Nice! You · 2 min ago TEAR IT OUT', '&lt;img src=x&gt; Nice! Bo &lt;b&gt; · 2 min ago PRESS AGAIN TAKE THE BOOK DOWN It is Ann’s, and waits for them on the PACK page of their phone then.']);
    expect(['', 'a'.repeat(MAX_ENTRY - 1), '🎉'.repeat(MAX_ENTRY)].map(roomLeft)).toEqual(['200 more letters', '1 more letter', 'It is full.']);
  });
});
