/**
 * 📒 What can be in a recipe book (recipeBook.ts), and that book as one of the goods (books.ts).
 */
import { describe, expect, it } from 'vitest';
import { isBook, isPages } from './bookKinds';
import { aboutWords, asBook, bookIn, coverColors, helpsWords, kindOfPrint, learnPrint, msForThing, msToRead, paperOfBook, plainTitle, RECIPE_CARD, shortWords, type RecipeBook } from './books';
import { readAt, typedOf } from './bookTexts';
import { asCut, piecesOf, type Cut, type Shape } from './garment';
import { blank, drawn, packStitches, startWith, type Pattern } from './knit';
import { KNITS } from './knitTestKit';
import { MOST_THINGS, asThing, asThings, countWords, linesOfThing, thingKey, thingsWords, type Thing } from './recipeBook';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const shape: Shape = { length: 4, hem: 0, sleeve: 2, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0 };
const cut = (name: string, over: Partial<Shape> = {}): Cut => ({ name, by: ann, shape: { ...shape, ...over }, lay: Object.fromEntries(piecesOf({ ...shape, ...over }).map((id, i) => [id, { x: 8 + 4.5 * i, y: 12, turn: i }])) });
const knit = (name: string, stitches = packStitches(startWith('FAIR ISLE'))): Pattern => ({ name, by: ann, stitches });
const [YARN, STARS, DRESS]: Thing[] = [{ yarn: { cotton: 4, iron: 1, copper: 1 } }, { knit: knit('Stars') }, { cut: cut('Dress') }];
const book = (over: Partial<RecipeBook> = {}): RecipeBook => ({ what: 'recipes', things: [YARN, STARS, DRESS], title: 'All of mine', by: ann, ...over });
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;

describe('what is in one', () => {
  it('is read out of a record, and nothing that makes no sense', () => {
    for (const thing of [YARN, STARS, DRESS]) expect(asThing(copy(thing))).toEqual(thing);
    for (const wrong of [null, 7, {}, { yarn: {} }, { yarn: { cotton: 99 } }, { yarn: { iron: 2 } }, { knit: { ...knit('A'), stitches: 'AB' } }, { cut: { ...cut('A'), lay: {} } }]) expect(asThing(wrong), JSON.stringify(wrong)).toBeNull();
    expect([asThings([YARN, STARS])?.length, asThings([]), asThings('x'), asThings([YARN, null]), asThings([YARN, copy(YARN)])]).toEqual([2, null, null, null, null]);
    const many = Array.from({ length: MOST_THINGS + 1 }, (_, i): Thing => ({ yarn: { cotton: i + 1 } }));
    expect([asThings(many), asThings(many.slice(1))?.length]).toEqual([null, MOST_THINGS]);
  });

  it('is the same for all that make the same, whatever they are called and whoever’s they are', () => {
    expect(thingKey({ knit: { ...knit('Other'), by: bo } })).toBe(thingKey(STARS));
    expect(thingKey({ cut: { ...cut('Other'), by: bo } })).toBe(thingKey(DRESS));
    expect(thingKey({ yarn: { copper: 1, iron: 1, cotton: 4 } })).toBe(thingKey(YARN));
    expect(new Set([YARN, STARS, DRESS, { yarn: { cotton: 4 } }, { knit: knit('B', packStitches(blank())) }, { cut: cut('Dress', { length: 5 }) }].map(thingKey)).size).toBe(6);
  });

  it('says so in words, and draws a knit as a typewriter does', () => {
    expect([thingsWords([YARN, STARS, DRESS]), countWords([YARN, STARS, DRESS]), countWords([STARS, { knit: knit('B', packStitches(blank())) }])]).toEqual([
      'oxblood and verdigris tweed cotton yarn, the knit “Stars” and the garment “Dress”', '1 yarn recipe, 1 knit and 1 garment', '2 knits',
    ]);
    expect(linesOfThing(YARN)).toEqual(['YARN: OXBLOOD AND VERDIGRIS TWEED COTTON YARN', 'Put 4 COTTON, 1 IRON ORE and 1 COPPER ORE into a SPINNING MACHINE. That makes 4 spools.']);
    const [head, ...rows] = linesOfThing(STARS);
    expect([head, rows.length, new Set(rows.map((row) => row.length)), /^[.:o#]+$/.test(rows.join(''))]).toEqual(['KNIT: Stars, by Ann', 24, new Set([24]), true]);
    const [first] = linesOfThing({ knit: knit('A', packStitches(drawn(blank(), [[0, 0], [2, 0]], 4))) }).slice(1);
    // (What does not repeat is all there.)
    expect(first).toBe(`--${'.'.repeat(30)}`);
    expect(linesOfThing(DRESS)).toEqual(['GARMENT: Dress, by Ann', 'Cut 4 pieces at a SEWING BENCH: FRONT, BACK, LEFT SLEEVE and RIGHT SLEEVE.']);
  });
});

describe('a recipe book', () => {
  it('is one of the goods, and is known by all that is in it', () => {
    const [pages, bound] = [kindOfPrint(book()), kindOfPrint(book({ cover: 'card' }))];
    expect([isPages(pages), isBook(bound), kindOfPrint(copy(book())) === pages]).toEqual([true, true, true]);
    expect(new Set([book(), book({ title: 'B' }), book({ by: bo }), book({ things: [YARN, STARS] }), book({ things: [STARS, YARN, DRESS] }), book({ things: [YARN, { knit: { ...knit('Stars'), by: bo } }, DRESS] })].map(kindOfPrint)).size).toBe(6);
    expect(bookIn(bound)).toEqual(book({ cover: 'card' }));
    // Whoever says what is in one has to be right.
    const secret = book({ title: 'Told', cover: 'card' });
    expect([learnPrint('bookaaaaaaaaaaaa', copy(secret)), learnPrint(kindOfPrint(secret), copy(secret))]).toEqual([false, true]);
  });

  it('is read out of a record, and nothing that makes no sense', () => {
    expect([asBook(copy(book())), asBook(copy(book({ cover: KNITS[2] })))]).toEqual([book(), book({ cover: KNITS[2] })]);
    expect(asBook({ ...book(), title: '  ' })!.title).toBe('RECIPE BOOK');
    for (const wrong of [{ ...book(), things: [] }, { ...book(), things: undefined }, { ...book(), by: null }, { ...book(), cover: 'leather' }, { ...book(), what: 'skill' }]) expect(asBook(wrong)).toBeNull();
    // (Lays are read as they were written: what a room hands on is the same thing.)
    expect(asCut(copy(cut('Dress')))).toEqual(cut('Dress'));
  });

  it('takes the longer the more is in it, to write, to read and to print', () => {
    expect([msForThing(YARN), msForThing(STARS), msForThing(DRESS), msToRead(book())]).toEqual([60_000, 120_000, 120_000, 150_000]);
    expect([1, 2, 3, 6].map((n) => paperOfBook({ what: 'recipes', things: Array.from({ length: n }, () => YARN) }))).toEqual([1, 1, 2, 3]);
  });

  it('says what it is', () => {
    expect([plainTitle(book()), shortWords(book()), shortWords(book({ things: [YARN] })), coverColors(book()), coverColors(book({ cover: 'card' }))]).toEqual(['RECIPE BOOK', '3 RECIPES', '1 RECIPE', [RECIPE_CARD], [RECIPE_CARD]]);
    expect(aboutWords(book({ things: [STARS, DRESS] }))).toBe('How to make the knit “Stars” and the garment “Dress”');
    expect(helpsWords(book())).toBe('Read it, and you can make what is in it: 1 yarn recipe, 1 knit and 1 garment.');
  });

  it('writes itself on the page, and is read one thing after the other', () => {
    const lines = typedOf(book(), 1).split('\n');
    expect([lines.slice(0, 6), lines.at(-1)]).toEqual([['All of mine', 'RECIPE BOOK', '', ...linesOfThing(YARN), ''], linesOfThing(DRESS)[1]]);
    expect(typedOf(book({ title: 'RECIPE BOOK' }), 1).split('\n').slice(0, 2)).toEqual(['RECIPE BOOK', '']);
    expect([0, 0.5, 1].map((part) => readAt(book(), part))).toEqual([linesOfThing(YARN)[1], 'KNIT: Stars, by Ann', 'GARMENT: Dress, by Ann']);
  });
});
