/**
 * 📖 Paper and books at a WORKBENCH (bookBench.ts): what goes into them out of the pack, what comes back, and what the panel says.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { A_ROLL, bindingOf, bookBenchHtml, copiesFor, pressBookBench } from './bookBench';
import { PAPER, isBook, type PageKind } from './bookKinds';
import { bookIn, kindOfPrint, type Book } from './books';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noOre, oreOf, oreTotal, printsIn, spoolsIn, type OreCount, type SomeOre } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { rollOf } from './rolls';

const text: Book = { what: 'skill', skill: 'tailoring', vol: 1, to: 25, title: 'Seams <3', by: { key: 'ann-key', name: 'Ann' } };
const pages = kindOfPrint(text) as PageKind;
const card = kindOfPrint({ ...text, cover: 'card' });
const [PLAIN, , ISLE] = KNITS;
const [plain, isle] = [rollOf(PLAIN), rollOf(ISLE)];
let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
});
const have = (some: SomeOre): void => { store.set('ssf-ore-pack', JSON.stringify({ ...oreOf(some), id: 'a' })); };
const only = (pack: OreCount): SomeOre => Object.fromEntries(Object.entries(pack).filter(([, n]) => n > 0));
const words = (pack: OreCount, said: Parameters<typeof bookBenchHtml>[1] = null): string => bookBenchHtml(pack, said).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (pack: OreCount): string[] => [...bookBenchHtml(pack, null).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

describe('paper', () => {
  it('is made of cotton, two stacks of each', async () => {
    have({ cotton: 5, iron: 1 });
    expect(buttons(readPack())).toEqual(['paper:1', 'paper:5']);
    expect(await pressBookBench('paper:1')).toEqual({ text: '✅ 2 stacks of paper are in your pack.', bad: false });
    expect(only(readPack())).toEqual({ cotton: 4, iron: 1, [PAPER]: 2 });
    // It was the one that said five, and there are only four by now: that does nothing.
    expect(await pressBookBench('paper:5')).toMatchObject({ bad: true });
    expect(await pressBookBench('paper:4')).toMatchObject({ bad: false });
    expect(only(readPack())).toEqual({ iron: 1, [PAPER]: 10 });
    for (const odd of ['paper:0', 'paper:-1', 'paper:x', 'paper:1.5', 'paper', 'make:1']) expect(await pressBookBench(odd)).toBeNull();
  });
  it('stays cotton where there is no room for it', async () => {
    have({ cotton: 2, iron: PACK_LIMIT - 3 });
    expect(await pressBookBench('paper:2')).toMatchObject({ bad: true });
    expect(await pressBookBench('paper:1')).toMatchObject({ bad: false });
    expect(oreTotal(readPack())).toBe(PACK_LIMIT);
  });
});

describe('binding', () => {
  it('in card takes a stack of paper more for each copy', async () => {
    have({ [pages]: 3, [PAPER]: 2 });
    expect([copiesFor(pages, 'card', readPack()), buttons(readPack())]).toEqual([2, [`bind:${pages}:card:2`]]);
    expect(await pressBookBench(`bind:${pages}:card:2`)).toEqual({ text: '✅ 2 copies of “Seams <3” are bound, and in your pack. Read it, or give it to somebody.', bad: false });
    expect(only(readPack())).toEqual({ [pages]: 1, [card]: 2 });
    expect(await pressBookBench(`bind:${pages}:card:1`)).toMatchObject({ bad: true });
    expect(only(readPack())).toEqual({ [pages]: 1, [card]: 2 });
  });

  it('in fabric takes a roll for up to four, and the rest of that is yarn again', async () => {
    have({ [pages]: 1, [isle]: 2 });
    expect(await pressBookBench(`bind:${pages}:${isle}:1`)).toMatchObject({ bad: false });
    const pack = readPack();
    const [book] = printsIn(pack);
    expect([isBook(book), bookIn(book as `book${string}`), pack[isle], pack[pages] ?? 0]).toEqual([true, { ...text, cover: ISLE }, 1, 0]);
    // The one that there is most of in it is used first.
    const all = goodsOf(ISLE);
    expect(oreTotal(oreOf(Object.fromEntries(spoolsIn(pack).map((kind) => [kind, pack[kind]]))))).toBe(A_ROLL - 1);
    const used = spoolsIn(all).filter((kind) => (pack[kind] ?? 0) < all[kind]);
    expect(used.map((kind) => all[kind])).toEqual([Math.max(...spoolsIn(all).map((kind) => all[kind]))]);
    // All of a roll, for as many as it is good for.
    const five = bindingOf(pages, plain, 4, oreOf({ [pages]: 6, [plain]: 1 }))!;
    expect([five.takes, only(oreOf(five.gives))]).toEqual([{ [pages]: 4, [plain]: 1 }, { [five.kind]: 4 }]);
    expect([copiesFor(pages, plain, oreOf({ [pages]: 6, [plain]: 1 })), bindingOf(pages, plain, 5, oreOf({ [pages]: 6, [plain]: 2 })), bindingOf(pages, plain, 1, oreOf({ [pages]: 1 }))]).toEqual([4, null, null]);
  });

  it('never makes more of the yarn in a roll than there was', () => {
    for (const knit of KNITS) for (let n = 1; n <= A_ROLL; n++) {
      const roll = rollOf(knit);
      const is = bindingOf(pages, roll, n, oreOf({ [pages]: 4, [roll]: 1 }))!;
      const back = oreOf(is.gives);
      expect(oreTotal(back)).toBe(n + (A_ROLL - n));
      for (const kind of spoolsIn(back)) expect(back[kind]).toBeLessThanOrEqual(goodsOf(knit)[kind]);
    }
  });

  it('is of pages that are there, and that this game knows', () => {
    const none = noOre();
    expect([bindingOf(pages, 'card', 1, none), bindingOf('pageaaaaaaaaaaaa', 'card', 1, oreOf({ pageaaaaaaaaaaaa: 1, [PAPER]: 1 })), bindingOf(pages, 'rollaaaaaaaaaaaa', 1, oreOf({ [pages]: 1, rollaaaaaaaaaaaa: 1 })), bindingOf(pages, 'card', 0, oreOf({ [pages]: 1, [PAPER]: 1 }))]).toEqual([null, null, null, null]);
  });
});

it('says what it takes', () => {
  expect(words(noOre())).toMatch(/^📄 PAPER · at once A unit of cotton out of your pack makes 2 stacks\. You have 0 cotton, and 0 stacks of paper\. Cotton grows on a plant rack\. 📖 Write a book on what you are good at, or a recipe book, with TYPE on a desk computer/);
  expect(words(oreOf({ [pages]: 2 }))).toContain('📖 Seams &lt;3 · 2 COPIES TAILORING 1, by Ann What you make counts twice for TAILORING, from level 0 to 25. It takes a stack of paper more for each cover of card.');
  expect(words(oreOf({ [pages]: 2, [PAPER]: 9, [isle]: 1 }))).toMatch(/BIND 2 COPIES IN CARD BIND 2 COPIES IN THIS A cover of card/);
  expect(words(noOre(), { text: '✅ <b>', bad: false })).toMatch(/^✅ &lt;b&gt;/);
});
