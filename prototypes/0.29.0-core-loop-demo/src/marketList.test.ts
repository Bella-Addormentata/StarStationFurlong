// marketList.ts tests: what the MARKET app makes of what is listed.

import { describe, expect, it } from 'vitest';
import { GOODS, priceOf, type GoodKind, type Listing } from './market';
import {
  WAYS, amount, dealWords, goodLines, isGone, leftWords, listingsOf, markWords, partsWords, passes, payFor, placeWords, priceWords, span, titleOf,
  type Row, type Way, type Whereabouts,
} from './marketList';
import { pixelFontChars } from './pixelFont';

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 24 * 3_600_000];
const NOW = Date.UTC(2026, 11, 28);

const at = (way: Way, over: Partial<Whereabouts> = {}): Whereabouts => ({ way, room: 'Cold store', station: 'Furlong', planet: 'SOVEREIGN II', placeId: 'furlong-dock', ...over });
let made = 0;
/** 100 oxygen for 10 water, in lots of 10, unless it says something else. */
const listing = (over: Partial<Listing> = {}): Listing => ({
  seller: 'ann', name: 'Ann', id: `id-${made++}`, rev: 1, from: NOW, until: NOW + 3 * DAY, sold: 0, side: 'sell', good: 'oxygen', units: 100, least: 10,
  price: priceOf('water', 1, 10), region: 'planet-sovereign', place: { room: 'cold', roomName: 'Cold store', station: 'furlong-dock', stationName: 'Furlong' }, ...over,
});
const row = (way: Way, over: Partial<Listing> = {}, where: Partial<Whereabouts> = {}): Row => ({ listing: listing(over), at: at(way, where) });

describe('the line of each good', () => {
  it('has all that is offered and wanted of it, the nearest place, and what is asked most', () => {
    const lines = goodLines([
      row('fly', { price: priceOf('ice', 1, 10) }), row('ferry'), row('planet', { units: 250, price: priceOf('ice', 1, 10) }),
      row('station', { side: 'want', units: 30, price: priceOf('iron', 1, 1) }), row('here', { good: 'beam', price: priceOf('ice', 1, 1) }),
    ]);
    expect(lines.map(({ good, forSale, wanted, count, nearest, against }) => [good.code, forSale, wanted, count, nearest, against])).toEqual([
      ['BEAM', 100, 0, 1, 'here', ['ICE']],
      ['O2', 450, 30, 4, 'station', ['ICE', 'H2O', 'FE-ORE']],
    ]);
  });
});

describe('the listings of one good', () => {
  const shown = (rows: Row[], kind: GoodKind = 'oxygen'): string[] => listingsOf(rows, kind).map(({ listing: { id } }) => id);

  it('come with the nearest first, and what is wanted after what is for sale', () => {
    const rows = [...WAYS].reverse().flatMap((way) => [row(way, { id: `want ${way}`, side: 'want' }), row(way, { id: `sell ${way}` })]);
    expect(shown([...rows, row('here', { good: 'ice', price: priceOf('iron', 1, 1) })])).toEqual([...WAYS.map((way) => `sell ${way}`), ...WAYS.map((way) => `want ${way}`)]);
  });

  it('and of those that ask for the same, the best for whoever looks', () => {
    const [dear, cheap] = [priceOf('water', 1, 5), priceOf('water', 1, 20)];
    expect(shown([
      row('here', { id: 'dear', price: dear }), row('here', { id: 'cheap', price: cheap }), row('here', { id: 'iron', price: priceOf('iron', 1, 100) }),
      row('here', { id: 'pays less', side: 'want', price: cheap }), row('here', { id: 'pays more', side: 'want', price: dear }),
      row('here', { id: 'cheap, newer', price: cheap, from: NOW + 1 }),
    ])).toEqual(['iron', 'cheap, newer', 'cheap', 'dear', 'pays more', 'pays less']);
  });
});

describe('the filters', () => {
  const rows = WAYS.map((way) => row(way, { id: way, side: way === 'here' || way === 'fly' ? 'want' : 'sell' }, { placeId: way === 'fly' ? 'moon-dock' : 'furlong-dock' }));
  const left = (filter: Partial<Parameters<typeof passes>[1]>): string[] =>
    rows.filter((one) => passes(one, { reach: 'everywhere', sides: 'both', places: [], ...filter })).map(({ listing: { id } }) => id);

  it('leave what is in reach, and what is for sale or wanted', () => {
    expect(left({})).toEqual([...WAYS]);
    expect(left({ reach: 'room' })).toEqual(['here']);
    expect(left({ reach: 'station' })).toEqual(['here', 'station']);
    expect(left({ sides: 'want' })).toEqual(['here', 'fly']);
    expect(left({ reach: 'station', sides: 'sell' })).toEqual(['station']);
  });

  it('or what is at one of the places that the player picked', () => {
    expect(left({ reach: 'mine' })).toEqual([]);
    expect(left({ reach: 'mine', places: ['moon-dock'] })).toEqual(['fly']);
  });
});

describe('in words', () => {
  it('says what a deal is, what one costs, and how much goes at once', () => {
    const sale = listing({ units: 5_000 });
    expect([payFor(sale), dealWords(sale), priceWords(sale), partsWords(sale)]).toEqual([500, '5,000 O2 FOR 500 H2O', '1 H2O FOR EACH 10 O2', 'ALSO IN PARTS, FROM 10 O2 ON']);
    const wish = listing({ side: 'want', least: 100 });
    expect([dealWords(wish), partsWords(wish)]).toEqual(['WANTS 100 O2, GIVES 10 H2O', 'ONLY ALL AT ONCE']);
  });

  it('says how long', () => {
    expect([10, 59.4 * MINUTE, 59.6 * MINUTE, 47.4 * HOUR, 47.6 * HOUR, 3 * DAY - 1].map(span)).toEqual(['1 MIN', '59 MIN', '1 H', '47 H', '2 DAYS', '3 DAYS']);
    expect([leftWords(NOW + HOUR, NOW), leftWords(NOW, NOW), leftWords(Infinity, NOW)]).toEqual(['1 H LEFT', 'OVER', 'NO END']);
  });

  it('says what the player saw there', () => {
    const sale = listing();
    const said = (units: number, ago: number): string => markWords({ at: NOW - ago, units }, sale, NOW);
    expect([markWords(null, sale, NOW), said(100, 0), said(300, 3 * HOUR), said(40, 5 * MINUTE), said(9, 2 * DAY)])
      .toEqual(['', 'SEEN NOW', 'SEEN 3 H AGO', '40 O2 LEFT, SEEN 5 MIN AGO', 'GONE, YOU LOOKED 2 DAYS AGO']);
    expect([null, { at: NOW, units: 9 }, { at: NOW, units: 10 }].map((mark) => isGone(mark, sale))).toEqual([false, true, false]);
  });

  it('names the place as far as it takes', () => {
    expect((['here', 'station', 'fly', 'planet'] as const).map((way) => placeWords(at(way)))).toEqual(['COLD STORE', 'COLD STORE', 'COLD STORE, FURLONG', 'COLD STORE, FURLONG, SOVEREIGN II']);
    expect(placeWords(at('fly', { room: 'Pod', station: 'Pod' }))).toBe('POD');
    expect(placeWords(at('unmapped', { station: '' }))).toBe('COLD STORE');
  });

  it('calls each good by its code and its name', () => {
    expect((['oxygen', 'ice', 'dryice', 'carbondioxide'] as const).map((kind) => titleOf(GOODS.find((good) => good.kind === kind)!))).toEqual(['O2 · OXYGEN', 'ICE', 'CO2-ICE · CO₂ ICE', 'CO2 · CARBON DIOXIDE']);
  });

  it('has a letter for all of it in the pixel font', () => {
    const letters = new Set(pixelFontChars());
    const texts = GOODS.flatMap((good) => [amount(1_000, good.kind), titleOf(good)]);
    expect([...new Set(texts.join(''))].filter((letter) => !letters.has(letter))).toEqual([]);
  });
});
