// marketSales.ts: which lines on the board are sales, how many of them are kept, and what a good went for.

import { describe, expect, it } from 'vitest';
import type { GoodKind } from './market';
import { KEPT_MS, MOST_SALES, asDeal, asSale, dotsOf, newSaleNo, pairOf, saleBytes, saleKey, salesToDrop, soldAgainst, type Sale } from './marketSales';

const NOW = Date.UTC(2026, 11, 29);
const [HOUR, DAY] = [3_600_000, 24 * 3_600_000];
let made = 0;
/** Ten iron for five copper, unless it says something else. */
const sale = (over: Partial<Sale> = {}): Sale => ({
  seller: 'a'.repeat(43), id: 'b'.repeat(12), no: String(made++).padStart(8, '0'), good: 'iron', units: 10, against: 'copper', cost: 5, at: NOW - HOUR, sig: 'signed', ...over,
});
const filed = (all: readonly Sale[]): Array<[string, unknown]> => all.map((one) => [saleKey(one), one]);

describe('a line on the board', () => {
  it('is filed under its two goods, whichever of them was the pay', () => {
    const one = sale({ no: 'abcdefgh' });
    expect(saleKey(one)).toBe(`copper/iron:${one.seller}:${one.id}:abcdefgh`);
    expect([pairOf('iron', 'copper'), pairOf('copper', 'iron')]).toEqual(['copper/iron', 'copper/iron']);
    expect(asSale(saleKey(one), one)).toEqual(one);
    // (Nothing else may be in it: that would be under no signature.)
    expect([asSale(saleKey(one), { ...one, more: 1 }), asSale(saleKey(one), { ...one, more: undefined })]).toEqual([null, null]);
    expect(newSaleNo()).toMatch(/^[A-Za-z0-9_-]{8}$/);
  });

  it('is none where anything of it makes no sense, or it is filed elsewhere', () => {
    for (const wrong of [
      { good: 'silver' as GoodKind }, { against: 'iron' as const }, { units: 0 }, { units: 1.5 }, { units: 1_000_001 }, { cost: -1 }, { cost: '5' as never }, { at: 0 }, { at: NaN },
      { seller: 'short' }, { id: 'short' }, { no: 'short' }, { sig: 'x'.repeat(101) }, { sig: 5 as never },
    ]) expect(asSale(saleKey({ ...sale(), ...wrong }), { ...sale(), ...wrong }), JSON.stringify(wrong)).toBeNull();
    expect(asSale(saleKey(sale()), sale())).toBeNull();
    for (const raw of [null, undefined, 5, 'x', []]) expect([asDeal(raw), asSale(saleKey(sale()), raw)]).toEqual([null, null]);
  });

  it('is signed with all that it says', () => {
    const [one, bytes] = [sale(), (of: Sale) => new TextDecoder().decode(saleBytes(of))];
    expect(bytes({ ...one, sig: 'another' })).toBe(bytes(one));
    for (const other of [{ seller: 'c'.repeat(43) }, { id: 'c'.repeat(12) }, { no: 'cccccccc' }, { good: 'ice' as const }, { units: 11 }, { against: 'ice' as const }, { cost: 6 }, { at: NOW }]) expect(bytes({ ...one, ...other })).not.toBe(bytes(one));
  });
});

const many = (n: number, over: Partial<Sale> = {}): Sale[] => Array.from({ length: n }, (_, i) => sale({ at: NOW - i * HOUR, ...over }));

describe('what is cleared away', () => {
  const sure = () => true;

  it('is what is over of two goods, the oldest first, once it is half as many again', () => {
    const [iron, ice] = [many(150), many(20, { good: 'ice' })];
    expect(salesToDrop(filed([...iron, ...ice]), NOW, true, sure)).toEqual([]);
    const more = sale({ at: NOW - 80 * DAY });
    expect(salesToDrop(filed([more, ...ice, ...iron]), NOW, true, sure).sort()).toEqual([...iron.slice(MOST_SALES), more].map(saleKey).sort());
  });

  it('makes way only for what was looked at, all of it', () => {
    const [iron, ice] = [many(160), many(160, { good: 'ice' })];
    const looked: string[] = [];
    const dropped = salesToDrop(filed([...iron, ...ice, ...many(9, { good: 'beam' })]), NOW, true, (key) => {
      looked.push(key);
      return key !== saleKey(ice[3]) && key !== saleKey(ice[5]);
    });
    expect([dropped.sort(), looked.sort()]).toEqual([iron.slice(MOST_SALES).map(saleKey).sort(), [...iron, ...ice].map(saleKey).sort()]);
  });

  it('is what is 90 days old, by a clock that others agree with', () => {
    const [old, not] = [sale({ at: NOW - KEPT_MS - 1 }), sale({ at: NOW - KEPT_MS })];
    expect([salesToDrop(filed([old, not]), NOW, true, sure), salesToDrop(filed([old, not]), NOW, false, sure)]).toEqual([[saleKey(old)], []]);
    expect(dotsOf([old, not], 'iron', 'copper', NOW).map(({ key }) => key)).toEqual([saleKey(not)]);
  });

  it('is no line at all, and what is dated ahead by a clock that others agree with', () => {
    const [good, ahead] = [sale(), sale({ at: NOW + 2 * DAY })];
    const lines: Array<[string, unknown]> = [...filed([good, ahead]), ['junk', 5], ['iron/copper:x', { ...good }]];
    expect(salesToDrop(lines, NOW, true, sure)).toEqual([saleKey(ahead), 'junk', 'iron/copper:x']);
    expect(salesToDrop(lines, NOW, false, sure)).toEqual(['junk', 'iron/copper:x']);
    // Made up ones can't push out the others where nobody is sure of the time.
    const all = [...many(120), ...many(500, { at: NOW + 900 * DAY })];
    expect(salesToDrop(filed(all), NOW, false, sure)).toEqual([]);
    expect(salesToDrop(filed(all), NOW, true, sure)).toHaveLength(500);
    expect(salesToDrop(filed(many(1_001)), NOW, false, sure)).toHaveLength(1_001 - MOST_SALES);
  });
});

describe('what a good went for', () => {
  it('is a price for each sale, the newest first, also where it was the pay', () => {
    const all = [sale({ at: NOW - DAY }), sale({ good: 'copper', units: 3, against: 'iron', cost: 12 }), sale({ against: 'ice' }), sale({ at: NOW + 2 * DAY }), sale({ at: NOW + HOUR, units: 4, cost: 4 })];
    expect(dotsOf(all, 'iron', 'copper', NOW).map(({ at, units, cost, each }) => [NOW - at, units, cost, each])).toEqual([[0, 4, 4, 1], [HOUR, 12, 3, 0.25], [DAY, 10, 5, 0.5]]);
    expect(dotsOf(all, 'copper', 'iron', NOW).map(({ units, cost, each }) => [units, cost, each])).toEqual([[4, 4, 1], [3, 12, 4], [5, 10, 2]]);
    expect(dotsOf(all, 'iron', 'beam', NOW)).toEqual([]);
  });

  it('names the goods that it went for, the most often first', () => {
    const all = [sale({ against: 'ice' }), sale(), sale({ good: 'copper', against: 'iron' }), sale({ good: 'beam', against: 'ice' }), ...many(3, { against: 'beam', at: NOW - KEPT_MS - 1 })];
    expect([soldAgainst(all, 'iron', NOW), soldAgainst(all, 'ice', NOW), soldAgainst(all, 'water', NOW)]).toEqual([['copper', 'ice'], ['beam', 'iron'], []]);
  });
});
