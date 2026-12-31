/**
 * 📚 A bookshelf (shelfHere.ts): everybody finds the same books on it, reads any of them there, and takes along what they put on it
 * themselves, or whatever stands there, if they were let.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { BookKind } from './bookKinds';
import { kindOfPrint, msToRead, type Book } from './books';
import { hasRead, msRead } from './booksRead';
import { SHELF_LIMIT, isShared, isShelf, isTrunk, limitOf, shelfIdOf, trunkIdOf } from './crates';
import { bindCratesDoc, crateOf, crates } from './cratesDoc';
import { atHand, mayTakeAway, movable, moveCargo, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc, buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal, type OreCount } from './ore';
import { readPack } from './orePack';
import { bookInPaws, readBook, shutBook, tendReading } from './readingHere';
import { booksOn, letTakeBooks, shelfAt, tendShelves, useShelf } from './shelfHere';
import { inPaws, lentFrom, takeInPaws, tendLent } from './spoolHere';
import { emptyTrunk, tendTrunks, trunksAway } from './trunksHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const book: Book = { what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Hot metal', by: ann, cover: 'card' };
const [hot, zinc, tin] = [book, { ...book, title: 'Zinc' }, { ...book, title: 'Tin' }].map(kindOfPrint) as BookKind[];
const stores = new Map<string, Map<string, string>>();
let room: Y.Doc;

function play(who: typeof ann, pack?: Partial<OreCount>): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (pack) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name }));
}
function enter(doc: Y.Doc, of = 'home'): void {
  room = doc;
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
}
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
const shelf = { id: 'shelf', kind: 'bookshelf' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };
const at = (left = Infinity): AtCrate => ({ left: () => left, editsRoom: () => true, back: noOre() });
const put = (kind: Parameters<typeof moveCargo>[2], most = 1) => moveCargo(useShelf(shelf.id)!.id, 'in', kind, most, at());
const take = (kind: BookKind, most = 1) => moveCargo(useShelf(shelf.id)!.id, 'out', kind, most, at());
const there = () => Object.fromEntries(booksOn(shelf.id).map(({ kind, copies, takes }) => [kind, [copies, takes]]));

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null, setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  play(cy, {});
  enter(new Y.Doc());
  writeFurnitureItem(shelf);
  play(bo, { [zinc]: 1 });
  play(ann, { [hot]: 2, iron: 5, pageblank: 3 });
  shutBook();
  takeInPaws(null);
});

describe('📚 what stands on a bookshelf', () => {
  it('is called after the room and the shelf, and is there without a word in the records before anybody used it', () => {
    const written = vi.fn();
    room.on('update', written);
    const id = shelfIdOf('home', 'shelf');
    expect([isShelf(id), isTrunk(id), isShared(id), isShared(trunkIdOf('home', 'shelf')), id.slice(6) === trunkIdOf('home', 'shelf').slice(6)]).toEqual([true, false, true, true, true]);
    expect([shelfAt('shelf'), booksOn('shelf'), written.mock.calls]).toEqual([
      { id, label: { by: { key: 'room', name: 'The room' }, at: 0, opens: [], berth: 'shelf:0' }, ore: noOre(), owes: noOre(), stands: true }, [], [],
    ]);
    const before = shelfAt('shelf');
    expect([useShelf('shelf'), crates()]).toEqual([before, [before]]);
    enter(copyOf(room), '');
    expect([shelfAt('shelf'), useShelf('shelf'), booksOn('shelf')]).toEqual([null, null, []]);
  });

  it('is books, and nothing else', async () => {
    expect([await put('iron'), await put('pageblank'), await put(hot)]).toEqual([0, 0, 1]);
    expect([there(), readPack()[hot], readPack().iron]).toEqual([{ [hot]: [1, 1] }, 1, 5]);
  });

  it('is there for everybody to see, and for each to take along what they put there', async () => {
    await put(hot, 2);
    enter(copyOf(room));
    play(bo);
    expect([await put(zinc), there(), await take(hot)]).toEqual([1, { [hot]: [2, 0], [zinc]: [1, 1] }, 0]);
    expect([await take(zinc), readPack()[zinc], there()]).toEqual([1, 1, { [hot]: [2, 0] }]);
    // …and any of them, if they were let by somebody who edits the room.
    letTakeBooks('shelf', 'all', false);
    expect(there()).toEqual({ [hot]: [2, 0] });
    letTakeBooks('shelf', bo, true);
    expect([there(), await take(hot), readPack()[hot]]).toEqual([{ [hot]: [2, 2] }, 1, 1]);
    play(cy);
    expect(there()).toEqual({ [hot]: [1, 0] });
    letTakeBooks('shelf', 'all', true);
    expect(there()).toEqual({ [hot]: [1, 1] });
  });

  it('is forty at the most, and no more than a ship around it can carry', async () => {
    play(ann, { [hot]: 60 });
    const id = useShelf('shelf')!.id;
    expect([SHELF_LIMIT, limitOf(crateOf(id)!), movable(crateOf(id)!, 'in', hot, at(3)), await put(hot, 60), await put(hot)]).toEqual([40, 40, 3, 40, 0]);
    expect([movable(crateOf(id)!, 'in', hot, at(), atHand(at())), oreTotal(shelfAt('shelf')!.ore)]).toEqual([0, 40]);
  });

  it('is no crate of anybody’s to take away', async () => {
    await put(hot);
    expect(mayTakeAway(shelfAt('shelf')!, true)).toBe(false);
  });

  it('goes with the shelf, and whose they are take them out on their phone, or once it is back', async () => {
    await put(hot, 2);
    play(bo);
    await put(zinc);
    expect([tendShelves(), trunksAway()]).toEqual([null, []]);
    deleteFurnitureItem('shelf');
    expect([shelfAt('shelf')!.stands, tendTrunks(), tendShelves(), tendShelves(), trunksAway().map(({ ore }) => [ore[zinc], ore[hot] ?? 0])]).toEqual([false, null, 1, null, [[1, 0]]]);
    await emptyTrunk(shelfAt('shelf')!.id);
    expect([readPack()[zinc], readPack()[hot] ?? 0, trunksAway()]).toEqual([1, 0, []]);
    writeFurnitureItem(shelf);
    play(ann);
    expect([shelfAt('shelf')!.stands, there()]).toEqual([true, { [hot]: [2, 2] }]);
  });
});

describe('📖 reading one there', () => {
  const lend = (kind: BookKind = hot): string => {
    const { id } = shelfAt('shelf')!;
    readBook(kind, id);
    return id;
  };
  beforeEach(async () => {
    await put(hot);
    play(bo);
  });

  it('is for everybody in the room, and the book never leaves the shelf', () => {
    expect(there()).toEqual({ [hot]: [1, 0] });
    const id = lend();
    expect([inPaws(), lentFrom(), bookInPaws()?.reads, readPack()[hot], there()]).toEqual([hot, id, true, undefined, { [hot]: [1, 0] }]);
    tendReading(true, 1_000);
    tendReading(true, 1_000 + msToRead(book));
    expect([hasRead(book), inPaws(), lentFrom(), tendLent()]).toEqual([true, hot, id, null]);
    // Cy reads the same one at the same time: there is no waiting for it.
    play(cy);
    lend();
    expect(bookInPaws()?.reads).toBe(true);
    takeInPaws(null);
    expect([inPaws(), lentFrom(), bookInPaws()]).toEqual([null, null, null]);
  });

  it('is over as they leave the room, and goes on from there later', () => {
    lend();
    tendReading(true, 1_000);
    tendReading(true, 1_000 + msToRead(book) / 2);
    const home = room;
    enter(new Y.Doc(), 'ship');
    expect([inPaws(), lentFrom()]).toEqual([null, null]);
    expect([tendReading(true, 90_000), tendLent(), tendLent()]).toEqual([null, { kind: hot, why: 'left' }, null]);
    expect(msRead(hot)).toBe(msToRead(book) / 2);
    enter(home);
    lend();
    expect(bookInPaws()).toMatchObject({ part: 0.5, reads: true });
  });

  it('is over as whose it is takes it along, or the shelf goes', async () => {
    lend();
    const bobs = stores.get('bo-key');
    play(ann);
    await take(hot);
    play(bo);
    expect([stores.get('bo-key') === bobs, inPaws(), tendLent(), bookInPaws()]).toEqual([true, null, { kind: hot, why: 'taken' }, null]);
    play(ann);
    await put(hot);
    play(bo);
    lend();
    expect(inPaws()).toBe(hot);
    deleteFurnitureItem('shelf');
    expect([inPaws(), tendLent()?.why]).toEqual([null, 'taken']);
  });

  it('goes on while the room is out of reach for a moment', () => {
    const id = lend();
    const home = room;
    // (The game lets go of the room's records, and is in no room until it has them again: main.ts leaveRoom.)
    home.destroy();
    expect([buildRoomId(), inPaws(), lentFrom(), tendLent()]).toEqual(['', hot, id, null]);
    setRoomStateArrivedCheck(() => false);
    enter(new Y.Doc(), 'home');
    expect([inPaws(), lentFrom(), tendLent()]).toEqual([hot, id, null]);
    setRoomStateArrivedCheck(() => true);
    expect([inPaws(), tendLent()?.why]).toEqual([null, 'taken']);
  });

  it('is with their own, if they have one like it as that one goes', () => {
    lend();
    play(bo, { [hot]: 1 });
    deleteFurnitureItem('shelf');
    expect([inPaws(), lentFrom(), tendLent(), inPaws()]).toEqual([hot, null, null, hot]);
  });

  it('is nothing for a book that is not there', () => {
    readBook(tin, shelfAt('shelf')!.id);
    expect([inPaws(), bookInPaws()]).toEqual([null, null]);
  });
});
