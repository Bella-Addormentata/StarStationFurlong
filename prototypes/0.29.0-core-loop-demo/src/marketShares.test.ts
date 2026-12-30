// marketShares.ts: what an entry on the market's board says of shares of a company, and what is made of all of them by a
// game that has the company's book, or not, and whose node has read what the seller signed, or not.

import { describe, expect, it } from 'vitest';
import type { OfferSeen, Outside } from './chiaOffers';
import type { Company } from './companyBook';
import { readBoard, signed, type Signed } from './market';
import { ALONE, STOPS_A_SALE, asShares, canBuy, costOf, eachOf, givesUp, isSame, sellerKey, sellersOf, sharesIn, sharesOn, type ForSale, type ShareTerms } from './marketShares';

const DAY = 24 * 60 * 60_000;
const NOW = 1_800_000_000_000;
const [CO, BEST, ANN, EVE] = ['C', 'D', 'A', 'E'].map((letter) => letter.repeat(43));
const [ACME, OTHER] = ['ac', '0e'].map((some) => some.repeat(32));
const COIN = 1e12;
const textOf = (n: number): string => `offer1${String(n).replace(/1/g, 'q').padStart(4, '0').repeat(40)}`;
const terms: ShareTerms = { co: CO, company: 'Acme', code: 'ACME', asset: ACME, net: 'testnet11', shares: 5, price: COIN / 10, text: textOf(0), until: NOW + 3 * DAY };
let n = 0;
const entry = (over: Partial<ShareTerms> = {}, head: Record<string, unknown> = {}): Signed =>
  signed({ v: 1, seller: ANN, id: `entry${String((n += 1)).padStart(7, '0')}`, rev: 1, from: NOW, until: NOW + 3 * DAY, state: 'open', name: 'Ann', ...sharesIn({ ...terms, ...over }), ...head }, () => 'signed');
const having = (over: Record<string, unknown>): Signed => ({ ...entry(), shares: { ...(entry().shares as object), ...over } });

const company = (over: Partial<Company> = {}, asset = ACME, code = 'ACME'): Company => ({ id: CO, name: 'Acme', chia: { asset, code, isFirst: true, at: NOW }, ...over }) as unknown as Company;
const saw = (over: Partial<OfferSeen> = {}): OfferSeen => ({ id: 'x', word: 'open', moving: false, got: false, give: { asset: ACME, amount: 5_000 }, want: { amount: COIN / 10 }, ends: NOW + 3 * DAY, ...over });
const seen = (entries: Signed[], { book = null, node = () => undefined, now = NOW, net = 'testnet11' }: {
  book?: Company | null; node?: (text: string) => OfferSeen | null | undefined; now?: number; net?: string;
} = {}): ForSale[] => sharesOn({ shares: entries }, { net, bookOf: (co) => (co === CO ? book : null), sawOf: node }, now);

describe('an entry about shares that are for sale', () => {
  it('says whose they are, how many, and what for, and has what the seller signed', () => {
    const { entry: head, ...said } = asShares(entry())!;
    expect(said).toEqual({ ...terms, who: ANN, name: 'Ann', from: NOW });
    expect(head).toEqual({ id: expect.any(String), rev: 1, from: NOW, until: NOW + 3 * DAY });
    expect(eachOf(terms)).toBe(COIN / 50);
  });

  it('is nothing with anything else in it, or once it is over', () => {
    const bad: Record<string, unknown>[] = [
      { co: 'C' }, { co: 7 }, { company: 3 }, { company: 'x'.repeat(65) }, { code: 'AC' }, { code: 'ACMEXX' }, { code: 'acme' }, { asset: 'ac' }, { asset: ACME.toUpperCase() }, { asset: 7 },
      { net: 'mainnet' }, { net: 'another' }, { net: 7 }, { shares: 0 }, { shares: 1.5 }, { shares: 101 }, { shares: '5' }, { price: 0 }, { price: 0.5 }, { price: 1e6 }, { price: Number.MAX_SAFE_INTEGER + 1 }, { price: '7' },
      { text: 'offer1' }, { text: 7 }, { text: textOf(0).slice(0, 80) }, { text: `${textOf(0)}b` }, { text: `${textOf(0)} ` }, { text: textOf(0).toUpperCase() }, { text: `offer1${'q'.repeat(2_901)}` }, { x: 1 }, { text: undefined },
    ];
    for (const over of bad) expect([over, asShares(having(over))]).toEqual([over, null]);
    for (const over of [{ shares: 100 }, { shares: 1, price: Number.MAX_SAFE_INTEGER }, { text: `offer1${'q'.repeat(2_900)}` }]) expect([over, asShares(having(over)) !== null]).toEqual([over, true]);
    for (const head of [{ state: 'back' }, { state: 'sold' }, { v: 2 }, { name: 1 }, { x: 1 }, { shares: undefined }, { shares: null }, { shares: [] }]) expect([head, asShares(entry({}, head))]).toEqual([head, null]);
  });

  it('says how many a buyer takes at least, where they go in parts, and has a text of that kind', () => {
    const lot = { least: 2, text: textOf(0).replace('offer1', 'partial1') };
    expect(asShares(entry(lot))).toMatchObject({ ...terms, ...lot });
    expect([sharesIn(terms), sharesIn({ ...terms, ...lot })].map(({ shares }) => 'least' in (shares as object))).toEqual([false, true]);
    for (const least of [1, 5]) expect([least, asShares(having({ ...lot, least }))?.least]).toEqual([least, least]);
    for (const least of [0, 6, 1.5, -1, '2', null, NaN]) expect([least, asShares(having({ ...lot, least }))]).toEqual([least, null]);
    // (An older game leaves such an entry out: it has something that it does not know.)
    expect([asShares(having({ text: lot.text })), asShares(having({ least: 2 })), asShares(having({ ...lot, x: 1 }))]).toEqual([null, null, null]);
    for (const text of ['partial1', lot.text.slice(0, 90), `${lot.text}b`, `partial1${'q'.repeat(2_901)}`]) expect([text, asShares(having({ ...lot, text }))]).toEqual([text, null]);
  });

  it('has names no longer than a player\'s, and on one line', () => {
    const company = `Acme\n${'x'.repeat(50)}`;
    // (Also where somebody else's game wrote it, …)
    const { company: read } = asShares(having({ company }))!;
    // …and this one writes them so.
    const { company: written } = sharesIn({ ...terms, company }).shares as ShareTerms;
    for (const name of [read, written]) expect([name.length, name.includes('\n')]).toEqual([32, false]);
  });
});

it('has its own place on the board, twenty of each player\'s', () => {
  const [mine, listing] = [Array.from({ length: 25 }, (_, i) => entry({ shares: i + 1 })), { ...entry({}, { state: 'back' }), id: 'listing-1234' }];
  const board = readBoard([...mine, listing], ANN, NOW);
  expect([board.shares.length, board.jobs, board.listings, board.homes, board.mine.length]).toEqual([20, [], [], [], 20]);
  expect(readBoard(mine.slice(0, 3), EVE, NOW + 3 * DAY).shares).toEqual([]);
});

describe('what is for sale', () => {
  it('is what anybody says, each once, as long as this game knows nothing better', () => {
    const [one, same, other] = [entry({}, { from: NOW - 5 }), entry({}, { seller: EVE, name: 'Eve' }), entry({ price: COIN }, { seller: EVE, name: 'Eve' })];
    // (Whoever put it up first has their name there: a copy leads to the same shares.)
    expect(seen([same, one, other]).map(({ price, name, known, isRead }) => [price, name, known, isRead])).toEqual([[COIN / 10, 'Ann', null, false], [COIN, 'Eve', null, false]]);
    expect(seen([one], { now: NOW + 3 * DAY - 1 })).toHaveLength(1);
    expect(seen([one], { now: NOW + 3 * DAY })).toEqual([]);
    expect(seen([one], { net: 'testnet12' })).toEqual([]);
    expect(sharesOn(null, { net: 'testnet11', bookOf: () => null, sawOf: () => undefined }, NOW)).toEqual([]);
    for (const over of [{ co: BEST }, { company: 'Best' }, { code: 'BEST' }, { asset: OTHER }, { shares: 6 }, { price: COIN }, { text: textOf(2) }]) {
      expect([over, seen([one, entry(over)]).length]).toEqual([over, 2]);
    }
  });

  it('is as the company\'s own book has it once this game does, and nothing that isn\'t its shares', () => {
    const known = company({ name: 'Acme Two' }, ACME, 'ACMET');
    expect(seen([entry(), entry({ company: 'Best', code: 'BEST' })], { book: known })).toMatchObject([{ company: 'Acme Two', code: 'ACMET', known, shares: 5 }]);
    expect(seen([entry({ asset: OTHER })], { book: known })).toEqual([]);
    // It has none on Chia by its book, …
    const { chia: _, ...without } = company();
    expect(seen([entry()], { book: without as Company })).toEqual([]);
    // …or the game can't tell just now: then it is as if it had no book.
    expect(seen([entry()], { book: { ...without, unread: true } as unknown as Company })).toMatchObject([{ company: 'Acme', known: null }]);
    expect(seen([entry({ asset: OTHER })], { book: { ...known, unread: true } as unknown as Company })).toEqual([]);
    expect(seen([entry()], { book: { ...known, unread: true } as unknown as Company })).toMatchObject([{ known: { id: CO } }]);
  });

  it('is only what the seller signed, once the player\'s node has read that', () => {
    const one = entry();
    expect(seen([one], { node: () => saw() })).toMatchObject([{ isRead: true }]);
    for (const word of ['landing', 'paid', 'back', 'ended', 'unknown'] as const) expect([word, seen([one], { node: () => saw({ word }) })]).toEqual([word, []]);
    const lies: Partial<OfferSeen>[] = [
      { give: { asset: ACME, amount: 4_999 } }, { give: { asset: ACME, amount: 5 } }, { give: { asset: OTHER, amount: 5_000 } }, { give: { amount: 5_000 } }, { want: { amount: COIN } }, { want: { asset: OTHER, amount: COIN / 10 } },
    ];
    for (const lie of lies) expect([lie, seen([one], { node: () => saw(lie) }), isSame(terms, saw(lie))]).toEqual([lie, [], false]);
    expect(isSame(terms, saw())).toBe(true);
    // It is no such text at all.
    expect(seen([one], { node: () => null })).toEqual([]);
    // Each by its own text.
    expect(seen([one, entry({ text: textOf(5) })], { node: (text) => (text === textOf(5) ? saw() : undefined) }).map(({ text, isRead }) => [text === textOf(5), isRead])).toEqual([[false, false], [true, true]]);
  });

  it('has the cheapest first: by what each share comes to', () => {
    const all = [entry({ shares: 10, price: COIN, text: textOf(3) }), entry({ shares: 1, price: COIN / 5, text: textOf(4) }), entry({ shares: 2, price: COIN / 5, text: textOf(5) }, { from: NOW - 1 }), entry({ shares: 2, price: COIN / 5, text: textOf(6) }, { from: NOW - 2 })];
    expect(seen(all).map(({ text }) => all.findIndex((one) => (one.shares as ShareTerms).text === text))).toEqual([3, 2, 0, 1]);
  });
});

describe('some that go in parts', () => {
  const lot = { shares: 20, price: COIN, least: 4, text: 'partial1x' };
  const lotOf = (over: Partial<ShareTerms> = {}, head: object = {}): Signed => entry({ ...lot, text: textOf(0).replace('offer1', 'partial1'), ...over }, head as Record<string, unknown>);
  const node = (over: Partial<OfferSeen> = {}): OfferSeen => saw({ give: { asset: ACME, amount: 20_000 }, want: { amount: COIN }, least: 4_000, left: 20_000, parts: [], ...over });

  it('are there as many as are left of them, by what the player\'s node says', () => {
    expect(seen([lotOf()])).toMatchObject([{ shares: 20, left: 20, least: 4, isRead: false }]);
    expect(seen([lotOf()], { node: () => node({ left: 7_000 }) })).toMatchObject([{ shares: 20, price: COIN, left: 7, least: 4, isRead: true }]);
    expect(seen([entry()])).toMatchObject([{ shares: 5, left: 5 }]);
    // Of so few nobody can have any.
    expect([4_000, 3_999, 0].map((left) => seen([lotOf()], { node: () => node({ left }) }).length)).toEqual([1, 0, 0]);
    // The board says one thing of what a buyer has to take, and the seller signed another.
    for (const least of [3_000, undefined]) expect([least, seen([lotOf()], { node: () => node({ least }) })]).toEqual([least, []]);
    // (Until the node has read it, nobody hides what the seller says by saying the same with another number.)
    expect(seen([lotOf(), lotOf({ least: 3 }, { seller: EVE, name: 'Eve', from: NOW - 5 })]).map(({ name, least }) => [name, least])).toEqual([['Eve', 3], ['Ann', 4]]);
    expect(seen([entry()], { node: () => saw({ least: 1_000 }) })).toEqual([]);
    const [seller] = sellersOf(seen([lotOf(), entry({ text: textOf(3) })], { node: (text) => (text.startsWith('partial1') ? node({ left: 7_000 }) : undefined) }));
    expect([seller.shares, seller.all.length]).toEqual([12, 2]);
  });

  it('have the fewest first where each comes to the same', () => {
    const [one, other] = [lotOf({ text: 'partial1'.padEnd(168, 'q') }), lotOf({ text: 'partial1'.padEnd(168, 'z') })];
    const lefts = (all: ForSale[]): number[] => all.map(({ left }) => left);
    expect(lefts(seen([one, other], { node: (text) => node({ left: text.endsWith('q') ? 20_000 : 8_000 }) }))).toEqual([8, 20]);
    expect(lefts(seen([one, other], { node: (text) => node({ left: text.endsWith('z') ? 20_000 : 8_000 }) }))).toEqual([8, 20]);
  });

  it('are there once, where two texts lead to what is left of them', () => {
    // (The seller lost their computer, and has another text for them, and another name on the board.)
    const [one, again] = [lotOf(), lotOf({ text: textOf(7).replace('offer1', 'partial1') }, { seller: EVE, name: 'Eve', from: NOW + 5 })];
    const two = (rests: (string | undefined)[]): string[] => seen([again, one], { node: (text) => node({ left: 8_000, apart: rests[text === (one.shares as ShareTerms).text ? 0 : 1] }) }).map(({ name }) => name);
    expect(two(['ab', 'ab'])).toEqual(['Ann']);
    expect(two(['ab', 'cd'])).toEqual(['Ann', 'Eve']);
    expect(two([undefined, undefined])).toEqual(['Ann', 'Eve']);
    // Whoever puts the same text up for another company, and says that this was before, hides nothing with it.
    const copy = lotOf({ co: BEST, company: 'Best', code: 'BEST' }, { seller: EVE, name: 'Eve', from: NOW - 5 });
    expect(seen([one, copy], { node: () => node({ left: 8_000, apart: 'ab' }) }).map(({ name, co }) => [name, co])).toEqual([['Eve', BEST], ['Ann', CO]]);
  });

  it('can be bought by the piece, but leave no fewer than the next one has to take', () => {
    const can = (left: number, least?: number): number[] => Array.from({ length: 45 }, (_, i) => i / 2).filter((some) => canBuy(some, { left, least }));
    expect(can(20, 4)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20]);
    expect(can(8, 4)).toEqual([4, 8]);
    expect(can(7, 4)).toEqual([7]);
    expect(can(3, 1)).toEqual([1, 2, 3]);
    // (Another program can leave some of a share. Only whoever takes all of them can have that.)
    expect(can(5.5, 1)).toEqual([1, 2, 3, 4, 5.5]);
    expect(can(20)).toEqual([20]);
    expect(canBuy(NaN, { left: 20, least: 4 })).toBe(false);
    expect([costOf(5, lot), costOf(20, lot), costOf(1, { shares: 3, price: COIN })]).toEqual([COIN / 4, COIN, 333_333_333_333]);
  });
});

describe('what somebody sells outside of the game', () => {
  const heard = (over: Partial<Outside> = {}): Outside => ({ id: 'x', give: { asset: ACME, amount: 5_000 }, want: { amount: COIN / 10 }, ends: Infinity, text: textOf(0), at: NOW - 7, ...over });
  const open = (one: Outside): OfferSeen => ({ ...saw(), ...one });
  /** (The node has looked at each of them, unless something else is said.) */
  const sold = (outside: Outside[], { shares = [], node, companies = [company()], now = NOW }: { shares?: Signed[]; node?: (text: string) => OfferSeen | null | undefined; companies?: Company[]; now?: number } = {}): ForSale[] =>
    sharesOn({ shares }, {
      net: 'testnet11', bookOf: (co) => companies.find(({ id }) => id === co) ?? null, outside, companies,
      sawOf: node ?? ((text) => outside.filter((one) => one.text === text).map(open)[0]),
    }, now);

  it('is there where this game has the book of the company, and says no name', () => {
    expect(sold([heard()])).toEqual([{
      co: CO, company: 'Acme', code: 'ACME', asset: ACME, net: 'testnet11', shares: 5, left: 5, price: COIN / 10, text: textOf(0), until: Infinity, who: '', name: '', from: NOW - 7, known: company(), isRead: true, isOutside: true,
    }]);
    expect(sold([heard({ ends: NOW + DAY })])).toMatchObject([{ until: NOW + DAY }]);
    expect(sold([heard({ ends: NOW })])).toEqual([]);
    expect(sold([heard()], { companies: [] })).toEqual([]);
    expect(sold([heard()], { companies: [company({}, OTHER)] })).toEqual([]);
    const { chia: _, ...without } = company();
    expect(sold([heard()], { companies: [without as Company] })).toEqual([]);
    // Among several each is of the company whose shares it gives.
    const best = company({ id: BEST, name: 'Best' }, OTHER, 'BEST');
    expect(sold([heard({ give: { asset: OTHER, amount: 2_000 } })], { companies: [company(), best] })).toMatchObject([{ co: BEST, company: 'Best', code: 'BEST', shares: 2 }]);
  });

  it('is there only once the player\'s node has looked at it, and as long as it can be bought', () => {
    const asked: [string, boolean][] = [];
    expect(sold([heard()], { shares: [entry({ text: textOf(5) })], node: (text) => void asked.push([text, true]) })).toMatchObject([{ name: 'Ann' }]);
    expect(asked.map(([text]) => text)).toEqual([textOf(5), textOf(0)]);
    for (const word of ['landing', 'paid', 'back', 'ended', 'unknown'] as const) expect([word, sold([heard()], { node: () => ({ ...open(heard()), word }) })]).toEqual([word, []]);
    expect(sold([heard()], { node: () => null })).toEqual([]);
    expect(sold([heard()], { node: () => ({ ...open(heard()), want: { amount: COIN } }) })).toEqual([]);
  });

  it('is whole shares for test coins, or it is nothing that the market has', () => {
    const none: Partial<Outside>[] = [
      { give: { asset: ACME, amount: 5_500 } }, { give: { asset: ACME, amount: 0 } }, { give: { asset: ACME, amount: 101_000 } }, { give: { amount: 5_000 } }, { want: { asset: OTHER, amount: COIN } }, { want: { amount: 999_999_999 } },
      { least: 500 }, { least: 1_500 }, { least: 0 }, { least: 6_000 },
    ];
    for (const over of none) {
      expect([over, sold([heard(over)])]).toEqual([over, []]);
      // (…and the node isn't even asked about it.)
      sold([heard(over)], { node: (text) => expect.fail(`${JSON.stringify(over)} of ${text}`) });
    }
    expect(sold([heard({ give: { asset: ACME, amount: 100_000 }, want: { amount: 1e9 } })])).toMatchObject([{ shares: 100, price: 1e9 }]);
    expect(sold([heard({ least: 2_000 })], { node: () => ({ ...open(heard({ least: 2_000 })), left: 4_000, parts: [] }) })).toMatchObject([{ shares: 5, least: 2, left: 4 }]);
  });

  it('is by its seller where that one has it on the board as well', () => {
    const [one, node] = [entry({}, { from: NOW + 5 }), (text: string): OfferSeen => ({ ...open(heard()), text })];
    expect(sold([heard()], { shares: [one], node })).toMatchObject([{ name: 'Ann', who: ANN, from: NOW + 5 }]);
    expect(sold([heard()], { shares: [one], node })[0].isOutside).toBeUndefined();
    // …also where another text leads to what is left of them.
    const lot = { shares: 5, least: 1, text: textOf(0).replace('offer1', 'partial1') };
    const there = heard({ least: 1_000, text: textOf(3).replace('offer1', 'partial1') });
    const rest = (apart: (text: string) => string) => (text: string): OfferSeen => ({ ...open(there), left: 3_000, parts: [], apart: apart(text) });
    expect(sold([there], { shares: [entry(lot, { from: NOW + 5 })], node: rest(() => 'ab') })).toMatchObject([{ name: 'Ann', left: 3 }]);
    expect(sold([there], { shares: [entry(lot)], node: rest((text) => text) })).toHaveLength(2);
    // The cheapest first, whoever sells them.
    expect(sold([heard({ text: textOf(3), want: { amount: COIN / 20 } }), heard({ text: textOf(4), want: { amount: COIN } })], { shares: [entry()], node: (text) => (text === textOf(0) ? undefined : { ...open(heard()), want: { amount: text === textOf(3) ? COIN / 20 : COIN } }) }).map(({ name, price }) => [name, price]))
      .toEqual([['', COIN / 20], ['Ann', COIN / 10], ['', COIN]]);
  });
});

describe('the companies', () => {
  it('go by the id of their shares, and never by a name that anybody can have', () => {
    const all = seen([
      entry({ text: textOf(1) }), entry({ text: textOf(2), shares: 3 }), entry({ text: textOf(3), asset: OTHER }), entry({ text: textOf(4), co: BEST }), entry({ text: textOf(5), company: 'Best' }), entry({ text: textOf(6), code: 'ABC' }),
    ]);
    const sellers = sellersOf(all);
    expect(sellers.map(({ code, company: name, all: { length }, shares }) => [code, name, length, shares])).toEqual([
      ['ABC', 'Acme', 1, 5], ['ACME', 'Acme', 1, 5], ['ACME', 'Acme', 2, 8], ['ACME', 'Best', 1, 5], ['ACME', 'Acme', 1, 5],
    ]);
    expect(new Set(sellers.map(sellerKey)).size).toBe(5);
    expect(sellersOf([])).toEqual([]);
  });
});

it('says what a seller gives up with some of theirs', () => {
  expect([ALONE, STOPS_A_SALE]).toEqual([51, 34]);
  expect(([[100, 49], [100, 50], [100, 66], [100, 67], [100, 100], [51, 1], [50, 1], [50, 17], [34, 1], [33, 33]] as const).map(([has, sells]) => givesUp(has, sells))).toEqual([
    [], [51], [51], [51, 34], [51, 34], [51], [], [34], [34], [],
  ]);
});
