/** 🧾 What a buyer writes down of a sale, and what the seller's game makes of the payment (sales.ts). */
import { describe, expect, it } from 'vitest';
import { MOVES_MS, NEVER_COMES_MS, nextNumber, readBack, readSale, saleState, signBack, signSale, type SaleNote, type SaleRecord } from './sales';

const [KEY, COIN] = ['ab'.repeat(48), 'cd'.repeat(32)];
const sign = (who: string) => (bytes: Uint8Array): string => `${who}:${new TextDecoder().decode(bytes)}`;
const verify = (pub: string, bytes: Uint8Array, sig: string): boolean => sig === sign(pub)(bytes);
const sale = (over: Partial<SaleRecord> = {}, by = 'robin'): SaleRecord =>
  signSale({ v: 1, room: 'spa', what: 'clone', n: 1, coin: COIN, amount: 5, net: 'testnet11', key: KEY, ends: 9, by: { key: 'robin', name: 'Robin' }, at: 7, ...over }, sign(by));

describe('a record', () => {
  it('counts if its buyer signed it, for that room', () => {
    expect(readSale(sale(), 'spa', verify)).toEqual(sale());
    expect(readSale(JSON.parse(JSON.stringify(sale())), 'spa', verify)).toEqual(sale());
    expect(readSale(sale(), 'lab', verify)).toBeNull();
    expect(readSale(sale({}, 'sam'), 'spa', verify)).toBeNull();
    expect(readSale({ ...sale(), amount: 1 }, 'spa', verify)).toBeNull();
    expect(readSale({ ...sale(), by: { key: 'sam', name: 'Sam' } }, 'spa', verify)).toBeNull();
    for (const raw of [null, undefined, 'x', 5, {}]) expect(readSale(raw, 'spa', verify)).toBeNull();
    for (const bad of [{ v: 2 }, { what: 'air' }, { n: 0 }, { n: 1.5 }, { amount: -5 }, { coin: 'cd' }, { key: 'ab' }, { ends: 0 }, { net: 5 }, { at: 'x' }]) {
      expect(readSale(sale(bad as never), 'spa', verify)).toBeNull();
    }
  });

  it('of one that was given back counts if the owner of the room signed it', () => {
    const back = (by: string, over = {}) => signBack({ v: 1, room: 'spa', coin: COIN, by, at: 8, ...over }, sign(by));
    expect(readBack(back('kim'), 'spa', 'kim', verify)).toEqual({ coin: COIN, at: 8 });
    expect(readBack(back('kim'), 'lab', 'kim', verify)).toBeNull();
    expect(readBack(back('robin'), 'spa', 'kim', verify)).toBeNull();
    expect(readBack({ ...back('robin'), by: 'kim' }, 'spa', 'kim', verify)).toBeNull();
    expect(readBack({ ...back('kim'), at: 9 }, 'spa', 'kim', verify)).toBeNull();
    expect(readBack(back('kim'), 'spa', undefined, verify)).toBeNull();
    for (const raw of [null, undefined, 'x', {}]) expect(readBack(raw, 'spa', 'kim', verify)).toBeNull();
  });
});

it('takes the first number that is free', () => {
  expect(nextNumber([])).toBe(1);
  expect(nextNumber([{ n: 1 }, { n: 2 }, { n: 2 }, { n: 4 }])).toBe(3);
  expect(nextNumber([{ n: 2 }, { n: 900 }])).toBe(1);
});

describe('how a sale stands', () => {
  const T0 = 1_000_000_000;
  const note = (over: Partial<SaleNote> = {}): SaleNote => ({ word: 'waiting', moved: false, since: T0, ...over });
  const at = (over: Partial<SaleNote> | undefined, now = T0 + 1, backAt: number | null = null) => saleState(over && note(over), backAt, now);

  it('goes by what the node says of it', () => {
    expect(at(undefined)).toBe('coming');
    expect(at({})).toBe('coming');
    expect(at({ word: 'landing' })).toBe('coming');
    expect(at({ word: 'paid' })).toBe('paid');
    expect(at({ word: 'paid', moved: true })).toBe('collected');
    expect(at({ word: 'gone' })).toBe('missing');
    expect(at({ word: 'other' })).toBe('missing');
  });

  it('gives up on one that is nowhere after an hour, but not on one that is on the chain', () => {
    expect(at({}, T0 + NEVER_COMES_MS)).toBe('coming');
    expect(at({}, T0 + NEVER_COMES_MS + 1)).toBe('missing');
    expect(at({ word: 'landing' }, T0 + 9 * NEVER_COMES_MS)).toBe('coming');
  });

  it('is on its way into the wallet for a while, or lies there again', () => {
    expect(at({ word: 'paid', collectedAt: T0 }, T0 + 1)).toBe('moving');
    expect(at({ word: 'paid', collectedAt: T0 }, T0 + MOVES_MS)).toBe('paid');
    expect(at({ word: 'paid', collectedAt: T0, moved: true }, T0 + MOVES_MS)).toBe('collected');
  });

  it('is given back where that went through, by whichever computer of the seller', () => {
    expect(at({ word: 'paid', backAt: T0 }, T0 + 1)).toBe('returned');
    expect(at({ word: 'paid', backAt: T0 }, T0 + MOVES_MS)).toBe('paid');
    expect(at({ word: 'paid', backAt: T0, moved: true }, T0 + MOVES_MS)).toBe('returned');
    expect(at({ word: 'paid' }, T0 + 1, T0)).toBe('returned');
    expect(at(undefined, T0 + 9 * MOVES_MS, T0)).toBe('returned');
    expect(at({ word: 'paid' }, T0 + 9 * MOVES_MS, T0)).toBe('paid');
  });
});
