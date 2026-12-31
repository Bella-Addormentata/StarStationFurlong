/**
 * 📒 A recipe book from its author to its reader: what TYPE has to write down (recipeWriting.ts), and what a reader has of it (recipesHere.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { BookKind } from './bookKinds';
import { kindOfBook, msToRead, type RecipeBook } from './books';
import { hasRead, msRead } from './booksRead';
import { MOST_CUTS, keepCut, keptCuts } from './cutsHere';
import { piecesOf, type Cut, type Shape } from './garment';
import { packStitches, startWith, type Pattern } from './knit';
import { MOST_KNITS, dropKnit, keepKnit, keptKnits } from './knitsHere';
import { noOre } from './ore';
import { readBook, tendReading } from './readingHere';
import { MOST_THINGS, thingKey, type Thing } from './recipeBook';
import { callRecipes, isWrittenDown, partOfThing, pickThing, recipeDraft, writeDown } from './recipeWriting';
import { hasThing, learnThings, learntWords, ownThings } from './recipesHere';
import { COTTON_YARNS } from './yarn';
import { MOST_FOUND, foundYarns, noteFound } from './yarnsFound';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
/** Each player on a computer of their own. */
const stores = new Map<string, Map<string, string>>();
let full = false;
const play = (who: typeof ann): void => { player.me = who; if (!stores.has(who.key)) stores.set(who.key, new Map()); };
const shape: Shape = { length: 4, hem: 0, sleeve: 0, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0 };
const cut = (name: string, by = ann, length = 4): Cut => ({ name, by, shape: { ...shape, length }, lay: Object.fromEntries(piecesOf(shape).map((id, i) => [id, { x: 16 + 20 * i, y: 12, turn: 0 }])) });
const knit = (name: string, by = ann, seed = 0): Pattern => {
  const all = startWith('FAIR ISLE');
  all[seed] = 7;
  return { name, by, stitches: packStitches(all) };
};
const MIX = { cotton: 4, iron: 1, copper: 1 };
const [YARN, STARS, DRESS]: Thing[] = [{ yarn: MIX }, { knit: knit('Stars') }, { cut: cut('Dress') }];

beforeEach(() => {
  stores.clear();
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error('full'); stores.get(player.me.key)!.set(k, v); },
  });
  play(ann);
});

describe('📒 writing one', () => {
  it('is of the yarns that they found and of what they drew themselves, each of them once', () => {
    expect([ownThings(), recipeDraft().things, isWrittenDown(recipeDraft())]).toEqual([[], [], false]);
    noteFound(MIX, 1);
    keepKnit(knit('Stars'), null, 2);
    keepKnit(knit('Stars again'), null, 3);
    keepKnit(knit('Bo’s', bo, 5), null, 4);
    keepCut(cut('Dress'), null, 5);
    keepCut(cut('Bo’s', bo, 7), null, 6);
    expect(ownThings()).toEqual([YARN, { knit: knit('Stars again') }, DRESS]);
  });

  it('takes a while for each thing that they pick, one after the other, and never again', () => {
    noteFound(MIX, 1);
    keepKnit(knit('Stars'), null, 2);
    keepCut(cut('Dress'), null, 3);
    expect(writeDown(60_000)).toBe(false);
    for (const thing of [STARS, YARN]) expect(pickThing(thingKey(thing))).toBe(true);
    expect(recipeDraft()).toEqual({ what: 'recipes', title: 'RECIPE BOOK', named: false, things: [STARS, YARN], part: 0, left: 180_000 });
    expect([writeDown(90_000), recipeDraft().part, partOfThing(STARS), partOfThing(YARN)]).toEqual([false, 0.5, 0.75, 0]);
    expect([writeDown(60_000), partOfThing(STARS), partOfThing(YARN)]).toEqual([false, 1, 0.5]);
    expect([writeDown(Infinity), isWrittenDown(recipeDraft()), writeDown(1)]).toEqual([true, true, false]);
    // Another book with one of these in it, and something new.
    pickThing(thingKey(YARN));
    pickThing(thingKey(DRESS));
    expect([recipeDraft().things, recipeDraft().left, isWrittenDown(recipeDraft())]).toEqual([[STARS, DRESS], 120_000, false]);
    callRecipes('  Bo’s birthday  ');
    expect([recipeDraft().title, recipeDraft().named]).toEqual(['Bo’s birthday', true]);
    callRecipes(' ');
    expect(recipeDraft().title).toBe('RECIPE BOOK');
  });

  it('has room for so many, and forgets what is deleted', () => {
    const ids = Array.from({ length: MOST_THINGS + 1 }, (_, i) => (keepKnit(knit(`K${i}`, ann, i), null, i) as { id: string }).id);
    const keys = ownThings().map(thingKey);
    expect(keys.map((key) => pickThing(key))).toEqual([...Array.from({ length: MOST_THINGS }, () => true), false]);
    // (The last that was kept is first on the list.)
    dropKnit(ids.at(-1)!);
    expect(recipeDraft().things.length).toBe(MOST_THINGS - 1);
    expect([pickThing(keys.at(-1)!), recipeDraft().things.length, pickThing('knit:x'), recipeDraft().things.length]).toEqual([true, MOST_THINGS, false, MOST_THINGS]);
    writeDown(Infinity);
    full = true;
    callRecipes('A');
    pickThing(keys[1]);
    expect([writeDown(5), recipeDraft().title]).toEqual([false, 'RECIPE BOOK']);
  });

  it('makes sense of whatever is stored, and says so if nothing can be', () => {
    keepKnit(knit('Stars'), null, 1);
    for (const text of ['{', 'null', '7', '{"picks":7,"ms":[1]}', '{"picks":[null,3],"ms":{"a":"b"},"title":5}']) {
      stores.get('ann-key')!.set('ssf-recipe-book', text);
      expect(recipeDraft()).toMatchObject({ title: 'RECIPE BOOK', things: [], part: 0 });
    }
    pickThing(thingKey(STARS));
    full = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect([writeDown(5_000), recipeDraft().part, pickThing(thingKey(STARS))]).toEqual([null, 0, false]);
    warn.mockRestore();
  });
});

describe('📒 reading one', () => {
  const book: RecipeBook = { what: 'recipes', things: [YARN, STARS, DRESS], title: 'All of <mine>', by: ann, cover: 'card' };

  it('puts all that is in it on the reader’s own lists, as its author’s', () => {
    play(bo);
    const kind = kindOfBook(book) as BookKind;
    stores.get('bo-key')!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), [kind]: 1, id: 'Bo' }));
    expect([hasRead(book), hasThing(YARN), hasThing(STARS), hasThing(DRESS)]).toEqual([false, false, false, false]);
    readBook(kind);
    tendReading(true, 0);
    tendReading(true, 60_000);
    expect(tendReading(true, msToRead(book) - 1)).toBeNull();
    expect(tendReading(true, msToRead(book))).toEqual({ kind, book, says: '📖 You have read “All of <mine>”. Oxblood and verdigris tweed cotton yarn is now under MY OWN at every SPINNING MACHINE. The knit “Stars” is now in KNIT-CAD and at every KNITTING MACHINE. The garment “Dress” is now in SEW-CAD and at every SEWING BENCH.' });
    expect([hasRead(book), msRead(kind), foundYarns()[0].needs, keptKnits()[0].knit, keptCuts()[0].cut]).toEqual([true, 0, MIX, knit('Stars'), cut('Dress')]);
    // What is Ann's is not for Bo to print; a yarn is a yarn.
    expect(ownThings()).toEqual([YARN]);
  });

  it('leaves what they have as it is, whatever they call it', () => {
    play(bo);
    keepKnit(knit('My stars', bo), null, 1);
    noteFound(MIX, 2);
    expect(learnThings(book.things, 3)).toEqual({ got: [DRESS], full: [] });
    expect([keptKnits().map(({ knit: { name } }) => name), foundYarns().length]).toEqual([['My stars'], 1]);
    expect([learnThings(book.things, 4), learntWords({ got: [], full: [] })]).toEqual([{ got: [], full: [] }, 'You knew all that is in it.']);
    // (One that every machine has a recipe for is nothing new either.)
    expect(hasThing({ yarn: COTTON_YARNS[1].needs })).toBe(true);
  });

  it('says what there was no room for, and throws nothing of theirs away', () => {
    play(bo);
    for (let i = 0; i < MOST_KNITS; i++) keepKnit(knit(`K${i}`, bo, i + 1), null, i);
    for (let i = 0; i < MOST_CUTS; i++) keepCut({ ...cut(`C${i}`, bo), lay: { front: { x: i / 2, y: 3, turn: 0 }, back: { x: 40, y: 12, turn: 0 } } }, null, i);
    const ores = ['iron', 'silica', 'copper', 'cobalt', 'gold', 'willemite'] as const;
    for (const one of ores) for (const two of ores) for (const n of [1, 3, 8]) if (![one, two].includes('iron') || ![one, two].includes('copper')) for (const hydrogen of [0, 1]) if (foundYarns().length < MOST_FOUND) noteFound({ cotton: 4, [one]: n, [two]: 1, hydrogen }, n);
    expect(foundYarns().length).toBe(MOST_FOUND);
    const had = foundYarns();
    const { got, full: none } = learnThings(book.things, 99);
    expect([got, none, foundYarns()]).toEqual([[], book.things, had]);
    expect(learntWords({ got, full: none })).toBe('There was no room for oxblood and verdigris tweed cotton yarn, the knit “Stars” and the garment “Dress”. Delete something of that kind on this computer, and read it again.');
    expect(hasRead(book)).toBe(false);
  });
});
