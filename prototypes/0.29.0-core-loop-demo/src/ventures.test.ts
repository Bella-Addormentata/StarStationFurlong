// ventures.ts: a company's plain record from before there were signed books. It is read, and opens nothing.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindVentures, forgetStake, oldStakes, removeVenture, subscribeVentures, ventureRecord } from './ventures';

const kept = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
};

const RECORD = { id: 'vnt-1', name: 'Acme', foundedAt: 5, founderPub: 'ann', founderName: 'Ann', totalShares: 100, shares: { ann: 60, ben: 40 }, holderNames: { ann: 'Ann', ben: 'Ben' }, officeRoomId: 'hall' };
let doc: Y.Doc;
const write = (record: unknown): void => void doc.getMap('venture').set('v', record);
beforeEach(() => {
  kept.clear();
  doc = new Y.Doc();
  bindVentures(doc);
});

describe('the record in a room', () => {
  it('says what the company was called, who founded it, and whose the shares were', () => {
    expect(ventureRecord()).toBeNull();
    write(RECORD);
    expect(ventureRecord()).toEqual({ id: 'vnt-1', name: 'Acme', founderPub: 'ann', shares: { ann: 60, ben: 40 }, holderNames: { ann: 'Ann', ben: 'Ben' }, isOffice: true });
    write({ ...RECORD, snapshotAt: 7 }); // the copy in another room of the company's
    expect(ventureRecord()?.isOffice).toBe(false);
  });

  it('may have anything in it, as anybody can write one', () => {
    for (const no of [null, 7, 'v', {}, { ...RECORD, id: '' }, { ...RECORD, id: 7 }, { ...RECORD, name: 7 }, { ...RECORD, founderPub: undefined }, { ...RECORD, shares: null }, { ...RECORD, shares: 7 }]) {
      write(no);
      expect(ventureRecord(), JSON.stringify(no)).toBeNull();
    }
    write({ ...RECORD, name: '', shares: { ann: 60.5, ben: -1, cid: '9', dan: 1e300, eve: 3, '': 4 }, holderNames: { eve: 7, ann: 'Ann' } });
    expect(ventureRecord()).toMatchObject({ name: 'Unnamed Venture', shares: { eve: 3 }, holderNames: { ann: 'Ann' } });
    write({ ...RECORD, holderNames: 7 });
    expect(ventureRecord()?.holderNames).toEqual({});
  });

  it('can be taken out, and whoever looks at it is told', () => {
    let told = 0;
    const off = subscribeVentures(() => (told += 1));
    write(RECORD);
    removeVenture();
    expect([ventureRecord(), doc.getMap('venture').size, told]).toEqual([null, 0, 2]);
    off();
    write(RECORD);
    expect(told).toBe(2);
    doc.destroy();
    expect(ventureRecord()).toBeNull();
    removeVenture();
  });
});

it('the ones that the player had shares in are remembered until they are taken off the list', () => {
  const old = { id: 'vnt-1', name: 'Acme', officeRoomId: 'hall', myShares: 40, totalShares: 100, lastSeenAt: 5 };
  kept.set('ssf-venture-ledger', JSON.stringify([old, { ...old, id: 'vnt-2', myShares: 0 }, null, 7, { ...old, id: 7 }, { ...old, id: 'vnt-3' }]));
  expect(oldStakes().map(({ id }) => id)).toEqual(['vnt-1', 'vnt-3']);
  forgetStake('vnt-1');
  expect(oldStakes().map(({ id }) => id)).toEqual(['vnt-3']);
  kept.set('ssf-venture-ledger', '{');
  expect(oldStakes()).toEqual([]);
});
