/** 🏷️ What the owner of a module asks for something there, and who has it for nothing (priceTag.ts). */
import { expect, it } from 'vitest';
import { MAINNET, TESTNET11 } from './chiaNetwork';
import { LEAST_PRICE, coinsOf } from './pay';
import { MOST_FREE, PRICES, goesFree, isSaleKey, priceOn, priceWords, readTag, signTag, toggled, type Price, type PriceTag } from './priceTag';

const KEY = 'ab'.repeat(48);
const price = (over: Partial<Price> = {}): Price => ({ coin: 'xch', net: 'testnet11', amount: 20 * LEAST_PRICE, key: KEY, ...over });
/** (A signature that holds is the signer's name with what they signed.) */
const sign = (who: string) => (bytes: Uint8Array): string => `${who}:${new TextDecoder().decode(bytes)}`;
const verify = (pub: string, bytes: Uint8Array, sig: string): boolean => sig === sign(pub)(bytes);
const tag = (over: Partial<PriceTag> = {}, by = 'kim'): PriceTag => signTag({ v: 1, room: 'spa', what: 'clone', prices: [price()], free: [{ key: 'sam', name: 'Sam' }], by, at: 5, ...over }, sign(by));
const read = (raw: unknown, room = 'spa'): PriceTag | null => readTag(raw, room, 'clone', 'kim', verify);

it('counts if the owner of the room signed it, for that room', () => {
  expect(read(tag())).toEqual(tag());
  expect(read(JSON.parse(JSON.stringify(tag())))).toEqual(tag());
  expect(read(tag(), 'lab')).toBeNull();
  expect(read(tag({}, 'robin'))).toBeNull();
  expect(readTag(tag(), 'spa', 'clone', undefined, verify)).toBeNull();
  expect(read({ ...tag(), by: 'robin' })).toBeNull();
  expect(read({ ...tag(), prices: [price({ key: 'cd'.repeat(48) })] })).toBeNull();
  expect(read({ ...tag(), sig: 5 })).toBeNull();
  for (const raw of [null, undefined, 5, 'x', {}, { ...tag(), v: 2 }, { ...tag(), what: 'air' }, { ...tag(), prices: 5 }, { ...tag(), free: null }]) expect(read(raw)).toBeNull();
});

it('names no more players than fit on it, and none that is no name', () => {
  const many = Array.from({ length: MOST_FREE + 5 }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
  expect(read(tag({ free: many }))!.free).toHaveLength(MOST_FREE);
  expect(read(tag({ free: [null, { name: 'x' }, { key: 'sam', name: 'Sam' }] as never }))!.free).toEqual([{ key: 'sam', name: 'Sam' }]);
});

it('has the price that a player can pay on their network, and says one that they can not', () => {
  const later = { coin: 'dbx', mint: 'who knows' } as unknown as Price;
  const real = price({ net: 'mainnet', amount: 3 * LEAST_PRICE });
  const both = read(tag({ prices: [later, real, price()] }))!;
  expect(both.prices).toEqual([later, real, price()]); // (what a later game wrote stays on it)
  expect(priceOn(both.prices, TESTNET11)).toEqual(price());
  expect(priceOn(both.prices, MAINNET)).toEqual(real);
  expect(priceOn(both.prices, null)).toBeUndefined();
  expect(priceOn([real], TESTNET11)).toBeUndefined();
  expect(priceWords(both.prices)).toBe('0.003 XCH');
  expect(priceWords([price()])).toBe('0.02 TXCH');
  expect(priceWords([later])).toBe('some other coin');
  expect(priceWords([])).toBe('');
  // None of these is a price that anybody could pay.
  for (const bad of [{ amount: LEAST_PRICE - 1 }, { amount: 1.5 * LEAST_PRICE + 0.5 }, { key: 'ab' }, { key: KEY.toUpperCase() }, { net: 'simnet' }, { coin: 'cat' }]) {
    expect(priceOn([price(bad)], TESTNET11)).toBeUndefined();
  }
});

it('lets the owner have it for nothing, and whom they named', () => {
  expect(['kim', 'sam', 'robin', ''].map((key) => goesFree(tag(), key))).toEqual([true, true, false, false]);
  const [ann, ben] = [{ key: 'ann', name: 'Ann' }, { key: 'ben', name: 'Ben' }];
  expect(toggled([ann], ben)).toEqual([ann, ben]);
  expect(toggled([ann, ben], { key: 'ann', name: 'Ann, by another name' })).toEqual([ben]);
  const full = Array.from({ length: MOST_FREE }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
  expect(toggled(full, ann)).toEqual(full);
  expect(toggled(full, full[0])).toHaveLength(MOST_FREE - 1);
});

it('is picked from a few round prices', () => {
  expect(PRICES.map((one) => coinsOf(one, TESTNET11).split(' ')[0])).toEqual(['0.001', '0.002', '0.005', '0.01', '0.02', '0.05', '0.1', '0.2', '0.5', '1', '2', '5', '10']);
  expect(isSaleKey(KEY)).toBe(true);
  for (const no of ['', 'ab'.repeat(47), `${KEY}a`, KEY.replace('a', 'g'), 5, null]) expect(isSaleKey(no)).toBe(false);
});
