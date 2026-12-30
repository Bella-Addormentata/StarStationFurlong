// marketHomes.ts: what an entry on the market's board says of a module that a company sells, and what is made of all of
// them by a game that has the company's book, or not.

import { describe, expect, it } from 'vitest';
import type { Company, Sale } from './companyBook';
import { readBoard, signed, type Signed } from './market';
import { asHome, forSaleOn, homeIn, homeKey, salesOpen, termsOfSale, type HomeTerms } from './marketHomes';

const DAY = 24 * 60 * 60_000;
const NOW = 1_800_000_000_000;
const [CO, ASK, ANN, EVE] = ['C', 'Q', 'A', 'E'].map((letter) => letter.repeat(43));
const at = { region: 'moon', place: { room: 'den', roomName: 'Den', station: 'hub', stationName: 'Half Crown' } };
const terms: HomeTerms = { co: CO, ask: ASK, module: 'Den', company: 'Acme', good: 'iron', least: 20, until: NOW + 5 * DAY, at };
let n = 0;
const entry = (over: Record<string, unknown> = {}, head: Record<string, unknown> = {}): Signed =>
  signed({ v: 1, seller: ANN, id: `entry${String((n += 1)).padStart(7, '0')}`, rev: 1, from: NOW, until: NOW + 5 * DAY, state: 'open', name: 'Ann', ...homeIn({ ...terms, ...over }), ...head }, () => 'signed');
const home = (over: Record<string, unknown>): Signed => ({ ...entry(), home: { ...(entry().home as object), ...over } });

const sale = (over: Partial<Sale> = {}): Sale => ({ room: 'den', name: 'Den', deed: 'D', good: 'iron', least: 20, bids: [], until: NOW + 5 * DAY, ...over });
const company = (of: Sale = sale(), over: Partial<Company> = {}): Company => ({ id: CO, name: 'Acme', asks: [{ id: 'other', k: 'hire' }, { id: ASK, k: 'sell', sale: of }], ...over }) as unknown as Company;
const seen = (entries: Signed[], book: Company | null = null, now = NOW) => forSaleOn({ homes: entries }, (co) => (co === CO ? book : null), now);

describe('an entry about a module that is for sale', () => {
  it('says which it is, what is asked for it, and where it is', () => {
    const { entry: head, ...said } = asHome(entry())!;
    expect(said).toEqual({ ...terms, who: ANN, name: 'Ann' });
    expect(head).toEqual({ id: expect.any(String), rev: 1, from: NOW, until: NOW + 5 * DAY });
  });

  it('is nothing with anything else in it, or once it is over', () => {
    const bad: Record<string, unknown>[] = [
      { co: 'C' }, { ask: 7 }, { module: 3 }, { module: 'x'.repeat(65) }, { company: null }, { company: 'x'.repeat(65) }, { good: 'silver' }, { good: 'oxygen' }, { least: 0 }, { least: 1.5 }, { least: 1_001 }, { until: 0 },
      { at: null }, { at: { ...at, x: 1 } }, { at: { ...at, region: '' } }, { x: 1 },
    ];
    for (const over of bad) expect([over, asHome(home(over))]).toEqual([over, null]);
    expect(asHome(home({ least: 1_000 }))).not.toBeNull();
    for (const head of [{ state: 'back' }, { v: 2 }, { name: 1 }, { x: 1 }, { home: undefined }, { home: null }, { home: [] }]) expect([head, asHome(entry({}, head))]).toEqual([head, null]);
  });

  it('has names no longer than a player\'s, and on one line', () => {
    const long = asHome(entry({ module: `Den\n${'x'.repeat(60)}`, company: 'y'.repeat(60) }))!;
    expect([long.module.length, long.company.length, long.module.includes('\n')]).toEqual([32, 32, false]);
  });
});

it('has its own place on the board, twenty of each player\'s', () => {
  const [mine, listing] = [Array.from({ length: 25 }, (_, i) => entry({ least: i + 1 })), { ...entry({}, { state: 'back' }), id: 'listing-1234' }];
  const board = readBoard([...mine, listing], ANN, NOW);
  expect([board.homes.length, board.jobs, board.listings, board.mine.length]).toEqual([20, [], [], 20]);
  expect(readBoard(mine.slice(0, 3), EVE, NOW + 5 * DAY).homes).toEqual([]);
});

describe('what is for sale', () => {
  it('is what anybody says, each once, as long as this game doesn\'t have the book', () => {
    const [one, same, other] = [entry(), entry({}, { seller: EVE, name: 'Eve' }), entry({ least: 1 }, { seller: EVE, name: 'Eve' })];
    expect(seen([one, same, other]).map(({ least, name, known }) => [least, name, known])).toEqual([[20, 'Ann', null], [1, 'Eve', null]]);
    expect(seen([one], null, NOW + 5 * DAY - 1)).toHaveLength(1);
    expect(seen([one], null, NOW + 5 * DAY)).toEqual([]);
    expect(forSaleOn(null, () => null, NOW)).toEqual([]);
    for (const over of [{ co: EVE }, { ask: EVE }, { module: 'Hall' }, { company: 'Best' }, { good: 'ice' }, { until: NOW + 1 }, { at: { ...at, place: { ...at.place, room: 'hall' } } }]) {
      expect([over, seen([one, entry(over)]).length]).toEqual([over, 2]);
    }
  });

  it('is as the book has it once this game does: once, with what was bid, and nothing else', () => {
    const bids = [{ id: 'b', by: EVE, at: NOW, units: 30 }];
    const known = company(sale({ bids, least: 25, name: 'Den two', until: NOW + 6 * DAY }));
    const [first, ...more] = seen([entry({ least: 1, company: 'Best' }), entry()], known);
    expect(more).toEqual([]);
    expect(first).toMatchObject({ module: 'Den two', company: 'Acme', least: 25, until: NOW + 6 * DAY, at, known: { company: known, sale: { bids } } });
    expect(homeKey(first)).toBe(homeKey(termsOfSale(known, ASK, sale({ least: 25, name: 'Den two', until: NOW + 6 * DAY }) as never, at)));
    expect(seen([entry({ ask: EVE })], known)).toEqual([]);
    expect(seen([entry({ at: { ...at, place: { ...at.place, room: 'hall' } } })], known)).toEqual([]); // it is somewhere else
    // …for as long as one can bid, by the book.
    expect([seen([entry({ until: NOW + 1 })], known, NOW + 6 * DAY).length, seen([entry()], known, NOW + 6 * DAY + 1).length]).toEqual([1, 0]);
  });

  it('is nothing that isn\'t decided, that somebody took, or of a company that is closed', () => {
    expect(salesOpen(company(), NOW).map(([ask]) => ask)).toEqual([ASK]);
    expect(salesOpen(company(sale({ until: undefined })), NOW)).toEqual([]);
    expect(salesOpen(company(sale({ taken: { id: 't', by: EVE, at: NOW } })), NOW)).toEqual([]);
    const closes = { id: 'x', who: ANN, at: NOW + DAY };
    expect([NOW, NOW + DAY].map((now) => salesOpen(company(sale(), { closes }), now).length)).toEqual([1, 0]);
  });
});
