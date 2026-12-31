/**
 * ⌨️ The books that a player writes (writingHere.ts): how far they are, that it goes up to the level that they are at, and that they can write on once
 * they are better.
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { msToWrite } from './books';
import { bestVolume, callIt, isWritten, manuscript, spanOf, writeOn } from './writingHere';

let store = new Map<string, string>();
let full = false;
beforeEach(() => {
  [store, full] = [new Map(), false];
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => {
    if (full) throw new Error('quota');
    store.set(key, value);
  } });
});
const two = { skill: 'metalwork', vol: 2 } as const;

it('takes its time, and is written once that is over', () => {
  const all = msToWrite(2, 40);
  expect(manuscript(two, 40)).toEqual({ what: 'skill', ...two, title: 'METALWORK 2', named: false, goal: 40, done: null, part: 0, left: all });
  expect(writeOn(two, all / 4, 40)).toBe(false);
  expect(manuscript(two, 40)).toMatchObject({ part: 0.25, left: all * 0.75, done: null });
  expect([writeOn(two, all, 40), writeOn(two, 500, 40)]).toEqual([true, false]);
  const done = manuscript(two, 40);
  expect([done, isWritten(done)]).toEqual([{ what: 'skill', ...two, title: 'METALWORK 2', named: false, goal: 40, done: 40, part: 1, left: 0 }, true]);
  // Another volume is another book, and one that they know nothing for can't be begun.
  expect([manuscript({ ...two, vol: 1 }, 40).part, manuscript({ ...two, vol: 3 }, 40), writeOn({ ...two, vol: 3 }, 1000, 40)]).toEqual([0, { what: 'skill', skill: 'metalwork', vol: 3, title: 'METALWORK 3', named: false, goal: null, done: null, part: 0, left: 0 }, false]);
});

it('goes on where it ended, once they are better', () => {
  writeOn(two, Infinity, 35);
  const more = manuscript(two, 45);
  expect([more.goal, more.done, more.part, more.left, isWritten(more)]).toEqual([45, 35, 0.5, msToWrite(2, 45) / 2, false]);
  writeOn(two, 1000, 45);
  expect(manuscript(two, 45)).toMatchObject({ done: 35, left: msToWrite(2, 45) / 2 - 1000 });
  expect([writeOn(two, Infinity, 45), manuscript(two, 45).done]).toEqual([true, 45]);
  // As they get better while they are at it the end is a little further off, and nothing is lost.
  writeOn({ ...two, vol: 1 }, 60_000, 20);
  expect([manuscript({ ...two, vol: 1 }, 20).part, manuscript({ ...two, vol: 1 }, 25).part]).toEqual([0.625, 0.5]);
  // A computer that knows less of how good they are takes nothing back.
  expect([manuscript(two, 0), isWritten(manuscript(two, 0))]).toEqual([expect.objectContaining({ goal: 45, done: 45, part: 1 }), true]);
});

it('has the title that they give it', () => {
  callIt(two, 'Hot metal, and how to hold it, by one who knows');
  expect(manuscript(two, 40)).toMatchObject({ title: 'Hot metal, and how to hold it, b', named: true, part: 0 });
  writeOn(two, 1000, 40);
  expect(manuscript(two, 40).title).toBe('Hot metal, and how to hold it, b');
  callIt(two, '  ');
  expect(manuscript(two, 40)).toMatchObject({ title: 'METALWORK 2', named: false, left: msToWrite(2, 40) - 1000 });
});

it('says so where a browser can keep nothing, and believes nothing that makes no sense', () => {
  full = true;
  expect(writeOn(two, 1000, 40)).toBeNull();
  full = false;
  store.set('ssf-manuscripts', JSON.stringify({ 'metalwork:2': { ms: -4 }, 'metalwork:1': { ms: 5, done: 99, title: 7 }, 'cooking:1': { ms: 7 } }));
  expect([manuscript(two, 40).part, manuscript({ ...two, vol: 1 }, 40)]).toEqual([0, expect.objectContaining({ done: null, title: 'METALWORK 1' })]);
  writeOn(two, 5, 40);
  expect(Object.keys(JSON.parse(store.get('ssf-manuscripts')!) as object)).toEqual(['metalwork:1', 'metalwork:2']);
});

it('they begin with the last volume that they can write', () => {
  expect([0, 5, 29, 30, 55, 80, 100].map((level) => bestVolume('assembly', level))).toEqual([1, 1, 1, 2, 3, 4, 4]);
  expect(spanOf(3)).toBe('50 TO 75');
});
