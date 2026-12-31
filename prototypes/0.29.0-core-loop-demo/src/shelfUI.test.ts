/**
 * 📚 The panel at a bookshelf: what it says (shelfPanel.ts), and what its buttons do (shelfUI.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { BookKind } from './bookKinds';
import { kindOfPrint, type Book } from './books';
import { bindCratesDoc, crateOf } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { KNITS } from './knitTestKit';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, type OreCount } from './ore';
import { readPack } from './orePack';
import { bookInPaws, shutBook, tendReading } from './readingHere';
import { booksOn, shelfAt } from './shelfHere';
import { alongLine, shelfAwayWords, shelfNews } from './shelfPanel';
import { createShelfUI } from './shelfUI';
import { inPaws, lentFrom, takeInPaws } from './spoolHere';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy <i>'].map((name) => ({ key: `${name.split(' ')[0].toLowerCase()}-key`, name }));
const book: Book = { what: 'skill', skill: 'metalwork', vol: 2, to: 40, title: 'Hot <metal>', by: { key: 'ann-key', name: 'Ann & Co' }, cover: 'card' };
const [hot, zinc] = [book, { ...book, title: 'Zinc', skill: 'tailoring' as const }].map(kindOfPrint) as BookKind[];
const stores = new Map<string, Map<string, string>>();
const shelf = { id: 'shelf', kind: 'bookshelf' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };

function play(who: typeof ann, pack: Partial<OreCount>, more: Record<string, unknown> = {}): void {
  player.me = who;
  stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name, ...more })]]));
}
function at({ edits = false, left = Infinity, people = [bo, cy] } = {}) {
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: (what: string) => (what === 'canvas' ? { getContext: () => null } : panel) });
  const done = vi.fn();
  const ui = createShelfUI({ itemId: shelf.id, left: () => left, people: () => people, editsRoom: () => edits, done });
  ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
  return {
    ui, done, press: (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }),
    words: () => panel.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    buttons: () => [...panel.innerHTML.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what),
  };
}

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null, setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  play(ann, { [hot]: 2, iron: 5 });
  const room = new Y.Doc();
  bindFurnitureDoc(room);
  bindModuleBuildDoc(room, 'home');
  bindCratesDoc(room);
  bindWarehouseDoc(room);
  writeFurnitureItem(shelf);
  shutBook();
  takeInPaws(null);
});

describe('📚 the panel at a bookshelf', () => {
  it('takes the books that the player has, one at a time, and nothing else of theirs', async () => {
    const { press, words, buttons } = at();
    expect([words(), buttons()]).toEqual(['📚 BOOKSHELF Everybody here can read these. A book that you read here stays on the shelf. IT IS EMPTY 0 / 40 PUT ONE OF YOURS ON IT, for everybody to read + Hot &lt;metal&gt; (2)', [`put:${hot}`]]);
    await press(`put:${hot}`);
    expect([booksOn('shelf'), readPack()[hot], buttons()]).toEqual([[{ kind: hot, copies: 1, takes: 1 }], 1, [`look:${hot}`, `read:${hot}`, `take:${hot}`, `put:${hot}`]]);
    expect(words()).toBe('📚 BOOKSHELF Everybody here can read these. A book that you read here stays on the shelf. ON IT 1 / 40 📖 METALWORK VOL. 2 Hot &lt;metal&gt; by Ann &amp; Co METALWORK, from level 25 to 40 READ IT TAKE IT ALONG Everybody can take back what they put here themselves. PUT ONE OF YOURS ON IT, for everybody to read + Hot &lt;metal&gt; WHO PUT WHAT ON IT, AND WHO TOOK WHAT: just now · You put 1 book “Hot ‹metal›” on it.');
    await press('put:iron');
    await press(`take:${hot}`);
    expect([booksOn('shelf'), readPack()[hot], readPack().iron, inPaws(), lentFrom()]).toEqual([[], 2, 5, hot, null]);
  });

  it('has somebody else read it there, who can’t take it along', async () => {
    const one = at();
    await one.press(`put:${hot}`);
    play(bo, { [zinc]: 1 });
    const { press, words, buttons, done } = at();
    expect([buttons(), words()]).toEqual([[`look:${hot}`, `put:${zinc}`], expect.stringContaining('Press one to see what it is.')]);
    await press(`look:${hot}`);
    expect(buttons()).toEqual([`look:${hot}`, `read:${hot}`, `put:${zinc}`]);
    await press(`take:${hot}`);
    expect([booksOn('shelf')[0].copies, readPack()[hot]]).toEqual([1, undefined]);
    await press(`read:${hot}`);
    expect([bookInPaws()?.reads, lentFrom(), done.mock.calls]).toEqual([true, shelfAt('shelf')!.id, [['📖 Your fox reads it for as long as it stands or sits still in this room.']]]);
    expect([words(), buttons()]).toEqual([expect.stringContaining('Your fox is reading it: 0%'), [`look:${hot}`, 'shut:', `put:${zinc}`]]);
    await press('shut:');
    expect([bookInPaws()?.reads, buttons()[1]]).toEqual([false, `read:${hot}`]);
  });

  it('lets who edits the room say who may take any of them, and nobody else', async () => {
    const guest = at();
    await guest.press(`put:${hot}`);
    await guest.press('for:all');
    expect([crateOf(shelfAt('shelf')!.id)!.label.opens, guest.buttons().some((what) => what.startsWith('for:'))]).toEqual([[], false]);
    const owner = at({ edits: true });
    expect(owner.buttons().filter((what) => what.startsWith('for:'))).toEqual(['for:nobody', 'for:ann-key', 'for:bo-key', 'for:cy-key', 'for:all']);
    await owner.press('for:cy-key');
    expect(owner.words()).toContain('Everybody can take back what they put here themselves, and Cy &lt;i&gt; any of them.');
    await owner.press('for:all');
    expect(owner.words()).toContain('Everybody can take any of them along.');
    play(bo, {});
    const { press } = at();
    await press(`take:${hot}`);
    expect([booksOn('shelf'), readPack()[hot]]).toEqual([[], 1]);
  });

  it('says who put what on it and who took what along, the newest first, whatever they are called', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const { press } = at({ edits: true });
    await press(`put:${hot}`);
    await press('for:all');
    play(cy, { [zinc]: 1 });
    vi.setSystemTime(1_000_000 + 5 * 60_000);
    const other = at();
    await other.press(`put:${zinc}`);
    await other.press(`take:${hot}`);
    // (To read one there is nothing to write down.)
    await other.press(`read:${zinc}`);
    vi.setSystemTime(1_000_000 + 65 * 60_000);
    play(ann, {});
    expect(at().words()).toMatch(/TOOK WHAT: 1 h ago · Cy &lt;i&gt; took 1 book “Hot ‹metal›” along\. 1 h ago · Cy &lt;i&gt; put 1 book “Zinc” on it\. 1 h ago · You put 1 book “Hot ‹metal›” on it\.$/);
    vi.useRealTimers();
  });

  it('says why nothing goes on it, or can be read', async () => {
    expect(at({ left: 0 }).words()).toContain('The ship can carry no more.');
    play(ann, { [hot]: 45 });
    const { press, words } = at();
    for (let i = 0; i < 41; i++) await press(`put:${hot}`);
    expect([booksOn('shelf')[0].copies, words()]).toEqual([40, expect.stringContaining('The shelf is full.')]);
    expect(words()).toContain('METALWORK VOL. 2 ×40 Hot &lt;metal&gt; · 40 COPIES');
    setRoomStateArrivedCheck(() => false);
    await press(`take:${hot}`);
    expect(words()).toContain('This room is still coming in: try again in a moment.');
    bindModuleBuildDoc(new Y.Doc(), '');
    expect(at().words()).toBe('📚 BOOKSHELF Books can stand on it once you are online.');
  });

  it('does nothing any more for who has left it', async () => {
    // (Another tab of theirs has the pack just then.)
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { setTimeout(() => done(what())); }) } });
    const { ui, press } = at();
    const waits = press(`put:${hot}`);
    ui.unmount();
    await waits;
    expect(booksOn('shelf')).toEqual([]);
  });

  it('📒 says all that is in a recipe book', async () => {
    const recipes = kindOfPrint({ what: 'recipes', title: 'Mine', by: ann, cover: 'card', things: [{ yarn: { cotton: 4, iron: 1, copper: 1 } }, { knit: { ...KNITS[0], name: 'A <b>', by: ann } }] }) as BookKind;
    play(ann, { [recipes]: 1 });
    const { press, words, buttons } = at();
    await press(`put:${recipes}`);
    expect(words()).toContain('ON IT 1 / 40 📖 RECIPES 2 IN IT Mine by Ann How to make oxblood and verdigris tweed cotton yarn and the knit “A &lt;b&gt;” READ IT TAKE IT ALONG');
    await press(`read:${recipes}`);
    tendReading(true, 1);
    tendReading(true, 1 + 90_000);
    await press(`look:${recipes}`);
    expect([words().includes('✓ READ'), buttons()]).toEqual([true, [`look:${recipes}`, `read:${recipes}`, `take:${recipes}`]]);
  });

  it('knows what to call one book, and more', () => {
    expect([alongLine({ opens: [ann, bo] }, 'ann-key'), shelfNews(1), shelfNews(3), shelfAwayWords(1), shelfAwayWords(3)]).toEqual([
      'Everybody can take back what they put here themselves, and you and Bo any of them.',
      '📚 The bookshelf here was put away, with a book on it for you. Take that out on the PACK page of your phone.', '📚 The bookshelf here was put away, with 3 books on it for you. Take those out on the PACK page of your phone.',
      ' The book that players put on it went with it. They can take theirs back on the PACK page of their phones.', ' The 3 books that players put on it went with it. They can take theirs back on the PACK page of their phones.',
    ]);
  });
});
