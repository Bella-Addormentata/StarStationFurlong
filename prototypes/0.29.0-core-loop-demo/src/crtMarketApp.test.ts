// crtMarketApp.ts tests: what a player fills in on SELL, and what is painted on the tube. (The pages
// themselves are tried in a browser.)

import { describe, expect, it, vi } from 'vitest';

vi.mock('./keypair', () => ({ getIdentityPub: () => 'me', hasStoredIdentity: () => true }));

import { AMBER } from './crtDeskScreen';
import { paintMarketRows, termsOf } from './crtMarketApp';
import type { Listing, Terms } from './market';
import type { Row } from './marketList';

const spot: Pick<Terms, 'place' | 'region'> = { region: 'planet-sovereign', place: { room: 'cold', roomName: 'Cold store', station: 'dock', stationName: 'Home' } };
type Draft = Parameters<typeof termsOf>[0];
/** 500 oxygen, for 1 water for each 10 of it, in parts. */
const draft = (over: Partial<Draft> = {}): Draft => ({ side: 'sell', good: 'oxygen', units: '500', against: 'water', pay: '1', each: '10', inParts: true, least: '', days: 3, changes: null, ...over });
const made = (over: Partial<Draft> = {}, has = 700) => termsOf(draft(over), spot, () => has);

describe('what a player lists', () => {
  it('is what they filled in, in the smallest whole numbers', () => {
    expect(made()).toEqual({ side: 'sell', good: 'oxygen', units: 500, price: { good: 'water', pay: 1, for: 10 }, least: 10, ...spot });
    expect(made({ pay: '4', each: '40', least: '100' })).toMatchObject({ price: { good: 'water', pay: 1, for: 10 }, least: 100 });
    expect(made({ inParts: false, least: '7' })).toMatchObject({ least: 500 });
    // (A listing that is changed says where it is, and which one it is as well.)
    expect(termsOf(draft(), { ...spot, id: 'a listing' } as typeof spot, () => 700)).toEqual(made());
    expect(made({ side: 'want', units: ' 900 ' })).toMatchObject({ side: 'want', units: 900 });
  });

  it('or else what is still missing or wrong', () => {
    expect([
      made({ good: null }), made({ good: null, side: 'want' }), made({ against: null }), made({ against: null, side: 'want' }), made({ units: '' }), made({ pay: '1.5' }),
      made({ each: '0' }), made({ least: '-3' }), made({ least: '15' }), made({ units: '505' }), made({ units: '710' }), made({ least: '600' }), made({ against: 'oxygen' }),
      termsOf(draft(), null, () => 700),
    ]).toEqual([
      'PICK WHAT YOU SELL.', 'PICK WHAT YOU LOOK FOR.', 'PICK WHAT YOU ASK FOR IT.', 'PICK WHAT YOU GIVE FOR IT.', 'WHOLE NUMBERS ONLY, FROM 1 ON.', 'WHOLE NUMBERS ONLY, FROM 1 ON.',
      'WHOLE NUMBERS ONLY, FROM 1 ON.', 'WHOLE NUMBERS ONLY, FROM 1 ON.', 'AT THAT PRICE IT GOES IN LOTS OF 10.', 'AT THAT PRICE IT GOES IN LOTS OF 10.',
      'YOU CAN LIST 700 O2 AT MOST.', 'THE LEAST CANNOT BE MORE THAN ALL OF IT.', 'ASK FOR SOMETHING ELSE THAN YOU GIVE.', 'IT NEEDS A PLACE.',
    ]);
  });

  it('📮 stays for the one crate that was sent, or for whom they ask, once it is changed', () => {
    const changes = { id: 'a', rev: 1, ...spot, good: 'oxygen' as const, units: 500 };
    expect([made({ changes: { ...changes, sent: 7 } }), made({ side: 'want', changes: { ...changes, asks: 'k'.repeat(43) } })]).toMatchObject([{ units: 500, sent: 7 }, { units: 500, asks: 'k'.repeat(43) }]);
    // Any other says nothing of the kind, or its seller could no longer change it.
    expect(Object.keys(made({ changes }) as Terms)).toEqual(Object.keys(made() as Terms));
  });

  it('is no more at a time than somebody can carry off, where it is bought at the crate', () => {
    const iron = (over: Partial<Draft>) => made({ good: 'iron', against: 'copper', units: '60', ...over });
    const [tooMuch, tooMuchPay] = ['50 FE-ORE', '50 CU-ORE'].map((most) => `NOBODY CARRIES MORE THAN ${most} AT A TIME. LET IT GO IN SMALLER PARTS.`);
    expect([iron({ least: '50' }), iron({ units: '50', inParts: false })]).toMatchObject([{ least: 50 }, { least: 50 }]);
    expect([iron({ least: '60' }), iron({ inParts: false }), iron({ pay: '51', each: '1' }), iron({ inParts: false, side: 'want' })]).toMatchObject([tooMuch, tooMuch, tooMuchPay, { least: 60 }]);
    // 🛢️ A gas can holds more, but for water and CO₂.
    const gas = (over: Partial<Draft>) => termsOf(draft({ units: '4000', against: 'ice', each: '100', ...over }), spot, () => 5000);
    expect([gas({ least: '1000' }), gas({ least: '1100' }), gas({ good: 'carbondioxide', each: '1', least: '51' }), gas({ against: 'water', each: '10', least: '600' })]).toMatchObject([
      { least: 1000 }, 'NOBODY CARRIES MORE THAN 1,000 O2 AT A TIME. LET IT GO IN SMALLER PARTS.', 'NOBODY CARRIES MORE THAN 50 CO2 AT A TIME. LET IT GO IN SMALLER PARTS.', 'NOBODY CARRIES MORE THAN 50 H2O AT A TIME. LET IT GO IN SMALLER PARTS.']);
  });
});

describe('MARKET on the tube', () => {
  /** How many lines of letters are painted, by where they begin, and in which colors. */
  const painted = (rows: Row[], h: number, empty = '') => {
    const marks: Array<{ y: number; style: unknown; right: number }> = [];
    const ctx = { fillStyle: '', globalAlpha: 1, fillRect(x: number, y: number, w: number) { marks.push({ y, style: this.fillStyle, right: x + w }); } };
    paintMarketRows(ctx as never, { x: 0, y: 0, w: 220, h }, rows, empty);
    return marks;
  };
  const row: Row = {
    listing: { ...(termsOf(draft(), spot, () => 700) as Terms), seller: 'ann', name: 'Ann', id: 'a', rev: 1, from: 1, until: 2 } as Listing,
    at: { way: 'unmapped', room: 'A room with quite a long name', station: 'A station with one that is longer still', planet: '', placeId: '' },
  };

  it('has as many listings as fit, and never runs over its edge', () => {
    const lowest = (count: number, h: number) => Math.max(...painted(Array(count).fill(row), h).map(({ y }) => y));
    expect([lowest(1, 150) < 28, lowest(3, 150) < 76, lowest(50, 150) < 150]).toEqual([true, true, true]);
    expect(lowest(3, 150)).toBeGreaterThan(52);
    expect(Math.max(...painted(Array(50).fill(row), 150).map(({ right }) => right))).toBeLessThanOrEqual(215);
  });

  it('says why there are none', () => {
    const marks = painted([], 150, 'NO LINK TO THE BOARD: SOMETHING THAT IS FAR TOO LONG FOR THIS LINE');
    expect(marks.length).toBeGreaterThan(0);
    expect(new Set(marks.map(({ style }) => style))).toEqual(new Set([AMBER.white]));
    expect(Math.max(...marks.map(({ right }) => right))).toBeLessThanOrEqual(215);
  });
});
