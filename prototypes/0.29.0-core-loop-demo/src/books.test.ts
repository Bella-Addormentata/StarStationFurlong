/**
 * 📖 Skill books as goods (bookKinds.ts, books.ts): what one is called is made out of what is in it, so nobody can say another thing of it,
 * and it is counted as any goods are. And how long they take, and whom they help.
 */
import { describe, expect, it, vi } from 'vitest';
import { PAPER, isBook, isPages, isPrint, printInfo } from './bookKinds';
import { CARD, LEAST_LEVELS, VOLUMES, asBook, bookIn, helpsWords, kindOfPrint, minutesWords, msToRead, msToWrite, plainTitle, volumeOf, writesTo, type SkillBook } from './books';
import { asCargo, cargoInfo, cargoList, unitsWords } from './cargo';
import { KNITS } from './knitTestKit';
import { noMaterials } from './moduleBuild';
import { asOreCount, isMade, kindsIn, madeIn, noOre, oreList, oreOf, oreTotal, printsIn } from './ore';
import { colorsOf, rollOf } from './rolls';
import { plain } from './yarn';

const [, , ISLE] = KNITS;
const ann = { key: 'ann-key', name: 'Ann' };
const book = (over: Partial<SkillBook> = {}): SkillBook => ({ what: 'skill', skill: 'metalwork', vol: 2, to: 45, title: 'Hot metal', by: ann, ...over });
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;

describe('the name of a book', () => {
  it('is the same for all that are alike, and another one for any other', () => {
    const pages = kindOfPrint(book());
    expect([isPages(pages), isBook(pages), isPrint(pages), kindOfPrint(copy(book())) === pages]).toEqual([true, false, true, true]);
    const bound = [book({ cover: 'card' }), book({ cover: ISLE }), book({ cover: { ...ISLE, name: 'OTHER' } })].map(kindOfPrint);
    expect(bound.map(isBook)).toEqual([true, true, true]);
    const others = [book({ to: 46 }), book({ vol: 1, to: 25 }), book({ title: 'Hot Metal' }), book({ skill: 'assembly' }), book({ by: { ...ann, name: 'Bo' } }), book({ by: { ...ann, key: 'bo-key' } })].map(kindOfPrint);
    expect(new Set([pages, ...bound, ...others]).size).toBe(10);
    expect([isBook('book'), isBook('bookabcdefghijk'), isBook('bookabcdefghijkl'), isPages(PAPER), isPrint(PAPER), isMade(PAPER), isPrint(7)]).toEqual([false, false, true, false, true, true, false]);
  });

  it('says what is in it, to whom somebody has told that', async () => {
    const [card, wool] = [book({ cover: 'card' }), book({ cover: ISLE })];
    const [kind, knitted] = [card, wool].map(kindOfPrint);
    expect([bookIn(kind), bookIn(knitted)]).toEqual([card, wool]);
    // Another game, which has not heard of any.
    vi.resetModules();
    const [there, kinds] = [await import('./books'), await import('./bookKinds')];
    expect([there.bookIn(kind), kinds.printInfo(kind).name, kinds.printInfo(kindOfPrint(book())).name]).toEqual([null, 'book', 'bundle of printed pages']);
    // It believes nobody who says another thing of it, or nothing sensible.
    for (const [as, value] of [[kind, copy(wool)], [kind, { ...copy(card), to: 50 }], [kind, { ...copy(card), title: 'Mine' }], [kind, null], [kind, 'x'], [PAPER, copy(card)], ['iron', copy(card)], [knitted, { ...copy(wool), cover: 'card' }]]) {
      expect(there.learnPrint(as, value)).toBe(false);
    }
    expect([there.learnPrint(kind, copy(card)), there.learnPrint(knitted, copy(wool)), there.learnPrint(kind, 'x')]).toEqual([true, true, true]);
    expect([there.bookIn(kind), kinds.printInfo(kind).name, kinds.printInfo(knitted).many]).toEqual([card, 'book “Hot metal”', 'books “Hot metal”']);
    expect([kinds.printInfo(kind).color, kinds.printInfo(knitted).color]).toEqual([CARD.metalwork, colorsOf(rollOf(ISLE))[0]]);
  });

  it('has nothing in it that means something in HTML', () => {
    const { name, many } = printInfo(kindOfPrint(book({ title: `<b>"A" & 'B'` })));
    expect(name + many).not.toMatch(/[<>&"'`]/);
  });
});

it('a record of one is only what makes sense', () => {
  expect(asBook(copy(book({ cover: ISLE })))).toEqual(book({ cover: ISLE }));
  for (const wrong of [null, 7, {}, { ...book(), what: 'recipe' }, { ...book(), skill: 'cooking' }, { ...book(), vol: 5 }, { ...book(), vol: '2' }, { ...book(), to: 51 }, { ...book(), to: 25 + LEAST_LEVELS - 1 }, { ...book(), to: 40.5 },
    { ...book(), by: null }, { ...book(), cover: 'leather' }, { ...book(), cover: null }]) expect(asBook(wrong)).toBeNull();
  expect(asBook({ ...book(), title: '  ' })!.title).toBe('METALWORK 2');
  expect([...asBook({ ...book(), title: 'x'.repeat(500) })!.title].length).toBeLessThanOrEqual(32);
  expect(plainTitle({ what: 'skill', skill: 'tailoring', vol: 4 })).toBe('TAILORING 4');
});

describe('a count with books in it', () => {
  const [a, b, pages] = [book({ cover: 'card' }), book({ cover: 'card', title: 'Zinc' }), book()].map(kindOfPrint);
  const some = oreOf({ iron: 2, [plain('blue')]: 1, [b]: 1, [a]: 3, [pages]: 1, [PAPER]: 4 });
  it('is one of so many units, and names them: paper first, then pages, then books', () => {
    expect([oreTotal(some), printsIn(some), printsIn(noOre(), some)]).toEqual([12, [PAPER, pages, a, b], [PAPER, pages, a, b]]);
    expect(madeIn(some)).toEqual([plain('blue'), PAPER, pages, a, b]);
    expect(kindsIn(some).slice(-3).map(({ name }) => name)).toEqual(['bundle of pages “Hot metal”', 'book “Hot metal”', 'book “Zinc”']);
    expect(oreList(some)).toBe('2 iron ore, 1 Egyptian blue cotton yarn, 4 stacks of paper, 1 bundle of pages “Hot metal”, 3 books “Hot metal” and 1 book “Zinc”');
    expect(asOreCount(copy(some))).toEqual(some);
  });
  it('is cargo like any other', () => {
    expect([cargoInfo(a)?.one, unitsWords(a, 1), unitsWords(PAPER, 2)]).toEqual(['book “Hot metal”', '1 book “Hot metal”', '2 stacks of paper']);
    expect(cargoList({ ...asCargo(noMaterials()), ...oreOf({ [a]: 2 }) })).toBe('2 books “Hot metal”');
  });
});

describe('writing and reading', () => {
  it('goes from level 0 to 100 in four volumes, each longer than the one before', () => {
    expect(VOLUMES.map(({ vol, from, to }) => [vol, from, to])).toEqual([[1, 0, 25], [2, 25, 50], [3, 50, 75], [4, 75, 100]]);
    for (const { vol, hours, paper } of VOLUMES) expect([volumeOf(vol).vol, hours, paper]).toEqual([vol, 2 ** vol, vol]);
    // A minute is an hour of the game's; the first takes a couple of those, and to read it one.
    expect([msToWrite(1, 25), msToRead({ what: 'skill', vol: 1, to: 25 }), msToWrite(4, 100)]).toEqual([120_000, 60_000, 960_000]);
    // One that goes only half as far takes half as long.
    expect(msToWrite(3, 60) * 2.5).toBeCloseTo(msToWrite(3, 75));
  });
  it('nobody writes further than they are themselves', () => {
    expect(([0, 4, 5, 24, 25, 29, 30, 60, 100] as const).map((level) => VOLUMES.map(({ vol }) => writesTo(vol, level)))).toEqual([
      [null, null, null, null], [null, null, null, null], [5, null, null, null], [24, null, null, null], [25, null, null, null], [25, null, null, null], [25, 30, null, null], [25, 50, 60, null], [25, 50, 75, 100],
    ]);
  });
  it('says so in words', () => {
    expect(helpsWords(book())).toBe('What you make counts twice for METALWORK, from level 25 to 45.');
    expect([30_000, 60_001, 480_000].map(minutesWords)).toEqual(['less than a minute', '2 minutes', '8 minutes']);
  });
});
