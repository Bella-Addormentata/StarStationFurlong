/** 🏷️🧾 The price tags and the sales in a room's data, and whose word counts there (salesDoc.ts). */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const { kept, players } = vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  });
  return { kept, players: ['kim', 'robin', 'sam'] as const };
});

import { getIdentityPub, importRecoveryKey, previewRecoveryKey } from './keypair';
import { LEAST_PRICE } from './pay';
import type { Price } from './priceTag';
import { SALES_MAP, TAGS_MAP, bindSales, givenBackAt, noteGivenBack, salesIn, salesRoom, tagIn, writeSale, writeTag } from './salesDoc';

const seedOf = (who: string): string => Buffer.alloc(32, 1 + players.indexOf(who as never)).toString('base64url');
const keyOf = (who: string): string => previewRecoveryKey(seedOf(who))!.pub;
/** This player is at the game now. */
const plays = (who: string): void => void importRecoveryKey(seedOf(who));

const price: Price = { coin: 'xch', net: 'testnet11', amount: LEAST_PRICE, key: 'ab'.repeat(48) };
const coin = (n: number): string => n.toString(16).padStart(64, '0');
let doc: Y.Doc;
const owns = (who: string): void => void doc.getMap('roomInfo').set('owner', who);
const buys = (who: string, n: number, at: number): void => {
  plays(who);
  writeSale(doc, { room: 'spa', what: 'clone', n, coin: coin(n), amount: LEAST_PRICE, net: 'testnet11', key: price.key, ends: 9, by: { key: getIdentityPub(), name: who }, at });
};

beforeEach(() => {
  kept.clear();
  doc = new Y.Doc();
  for (const who of players) doc.getMap('players').set(who, { name: who, keyB64: keyOf(who) });
  owns('kim');
  plays('kim');
});

it("has the owner's price, whoever reads it, and nobody else's", () => {
  expect(tagIn(doc, 'spa', 'clone')).toBeNull();
  writeTag(doc, 'spa', 'clone', { prices: [price], free: [] }, 5);
  plays('robin');
  expect(tagIn(doc, 'spa', 'clone')).toMatchObject({ prices: [price], free: [], by: keyOf('kim'), at: 5 });
  expect(tagIn(doc, 'spa', 'clone')).toBe(tagIn(doc, 'spa', 'clone')); // (looked at once)
  expect(tagIn(doc, 'lab', 'clone')).toBeNull();
  writeTag(doc, 'spa', 'clone', { prices: [{ ...price, key: 'cd'.repeat(48) }], free: [] }, 6);
  expect(tagIn(doc, 'spa', 'clone')).toBeNull();
  for (const raw of [5, 'x', null, {}]) {
    doc.getMap(TAGS_MAP).set('clone', raw);
    expect(tagIn(doc, 'spa', 'clone')).toBeNull();
  }
});

it('has none of an owner from before', () => {
  writeTag(doc, 'spa', 'clone', { prices: [price], free: [] });
  expect(tagIn(doc, 'spa', 'clone')).not.toBeNull();
  owns('sam');
  expect(tagIn(doc, 'spa', 'clone')).toBeNull();
  owns('kim');
  expect(tagIn(doc, 'spa', 'clone')).not.toBeNull();
});

it('has the sales, the latest first, and leaves out what is none', () => {
  buys('robin', 1, 10);
  buys('sam', 3, 30);
  buys('robin', 2, 30);
  doc.getMap(SALES_MAP).set('x', { ...(doc.getMap(SALES_MAP).get(coin(1)) as object), amount: 1 });
  doc.getMap(SALES_MAP).set('y', 5);
  doc.getMap(SALES_MAP).set(coin(9), doc.getMap(SALES_MAP).get(coin(1))); // (the same coin once more)
  expect(salesIn(doc, 'spa').map(({ n, by }) => [n, by.name])).toEqual([[3, 'sam'], [2, 'robin'], [1, 'robin']]);
  expect(salesIn(doc, 'spa')[0]).toBe(salesIn(doc, 'spa')[0]);
  expect(salesIn(doc, 'lab')).toEqual([]);
});

it('has what the owner gave back, on their word alone', () => {
  buys('robin', 1, 10);
  buys('sam', 2, 20);
  noteGivenBack(doc, 'spa', coin(1), 30); // sam says so
  expect(givenBackAt(doc, 'spa', coin(1))).toBeNull();
  plays('kim');
  noteGivenBack(doc, 'spa', coin(1), 40);
  expect(givenBackAt(doc, 'spa', coin(1))).toBe(40);
  expect(givenBackAt(doc, 'spa', coin(2))).toBeNull();
  // …and that holds for the sale that it names, wherever it is put.
  doc.getMap(SALES_MAP).set(`back:${coin(2)}`, doc.getMap(SALES_MAP).get(`back:${coin(1)}`));
  expect(givenBackAt(doc, 'spa', coin(2))).toBeNull();
  expect(salesIn(doc, 'spa')).toHaveLength(2);
});

it('knows the room that the player is in until that is left', () => {
  bindSales(doc, 'spa');
  expect(salesRoom()).toEqual({ doc, room: 'spa' });
  doc.destroy();
  expect(salesRoom()).toBeNull();
});
