/**
 * 📖 Which skill books a player has read (booksRead.ts), what that does for them as they make things (skillsHere.ts), and that it goes along to
 * their other computers (myThings.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';

/** What each computer keeps; `at` is the one that is played on now. */
const computers = new Map<string, Map<string, string>>();
let at = 'desktop';
const here = (): Map<string, string> => {
  if (!computers.has(at)) computers.set(at, new Map());
  return computers.get(at)!;
};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => here().get(k) ?? null,
  setItem: (k: string, v: string) => void here().set(k, v),
  removeItem: (k: string) => void here().delete(k),
});
vi.mock('./identity', async (original) => ({ ...(await original<typeof import('./identity')>()), getPlayerId: () => `player at the ${at}` }));

import type { BookKind } from './bookKinds';
import { hasRead, levelsRead, msRead, noteMsRead, noteRead, onBookRead, readHere, twiceAt } from './booksRead';
import { getIdentityPub, importRecoveryKey } from './keypair';
import { hearOfThings, myThings, sayThing, type Thing } from './myThings';
import { listThingsHere } from './myThingsHere';
import { piecesFor } from './skills';
import { learn, piecesOf, skillLevel } from './skillsHere';

const NOW = 20_800 * 24 * 3_600_000;
const KIND: BookKind = 'bookaaaaaaaaaaaa';
const one = { what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Hot metal', by: { key: 'ann', name: 'Ann' } } as const;
const two = (to = 45) => ({ ...one, vol: 2, to }) as const;
const deps = { decode: () => null, isWelcome: () => false, file: () => undefined, now: () => NOW } as unknown as Parameters<typeof listThingsHere>[0];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  computers.clear();
  at = 'desktop';
  importRecoveryKey(Buffer.alloc(32, 1).toString('base64url'));
  return () => vi.useRealTimers();
});

it('what the player makes counts twice at the levels that they have read a book for', () => {
  learn('metalwork', 10, 100);
  expect([piecesOf('metalwork'), levelsRead('metalwork')]).toEqual([10, []]);
  noteRead(KIND, one);
  expect([levelsRead('metalwork'), levelsRead('assembly'), hasRead(one), hasRead(two())]).toEqual([[[0, 25]], [], true, false]);
  learn('metalwork', 10, 100);
  learn('assembly', 10, 100);
  expect([piecesOf('metalwork'), piecesOf('assembly')]).toEqual([30, 10]);
  // As far as that book goes, and once again from there on.
  learn('metalwork', 1000, 25);
  expect([skillLevel('metalwork'), piecesOf('metalwork')]).toEqual([25, piecesFor(25)]);
  learn('metalwork', 10, 100);
  expect(piecesOf('metalwork')).toBe(piecesFor(25) + 10);
  // What is easy to make teaches no further than it did.
  noteRead(KIND, two());
  learn('metalwork', 10_000, 40);
  expect(skillLevel('metalwork')).toBe(40);
  expect([twiceAt('metalwork', 40), twiceAt('metalwork', 45), twiceAt('metalwork', 10), twiceAt('metalwork', 100), twiceAt('tailoring', 10)]).toEqual([{ vol: 2, to: 45 }, null, { vol: 1, to: 25 }, null, null]);
});

it('the one that goes further counts, whichever they read last', () => {
  const heard = vi.fn();
  const stop = onBookRead(heard);
  noteRead(KIND, two(45));
  noteRead(KIND, two(38));
  expect([levelsRead('metalwork'), hasRead(two(45)), hasRead(two(46))]).toEqual([[[25, 45]], true, false]);
  noteRead(KIND, two(50));
  expect([levelsRead('metalwork'), heard.mock.calls]).toEqual([[[25, 50]], [[{ thing: 'book:metalwork:2', to: 45 }], [{ thing: 'book:metalwork:2', to: 50 }]]]);
  stop();
});

it('keeps how far they are with those that they have begun, the last of them', () => {
  expect(msRead(KIND)).toBe(0);
  noteMsRead(KIND, 1234.6);
  for (let i = 0; i < 39; i++) noteMsRead(`bookbbbbbbbbbb${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`, 5);
  expect(msRead(KIND)).toBe(1235);
  noteMsRead('bookcccccccccccc', 5);
  expect([msRead(KIND), msRead('bookcccccccccccc')]).toEqual([0, 5]);
  noteRead('bookcccccccccccc', one);
  expect(msRead('bookcccccccccccc')).toBe(0);
});

it('believes nothing in there that makes no sense', () => {
  here().set('ssf-books-read', JSON.stringify({ read: { 'metalwork:1': 26, 'metalwork:2': 30, 'metalwork:9': 30, 'cooking:1': 5, 'assembly:1': 'x', 'assembly:01': 5 }, begun: [['iron', 5], [KIND, -1], [KIND, 7], 3] }));
  expect([levelsRead('metalwork'), levelsRead('assembly'), msRead(KIND)]).toEqual([[[25, 30]], [], 7]);
  here().set('ssf-books-read', '{{');
  expect([levelsRead('metalwork'), msRead(KIND)]).toEqual([[], 0]);
});

it('goes along to their other computers', () => {
  noteRead(KIND, two(40));
  expect(readHere()).toEqual([{ thing: 'book:metalwork:2', to: 40 }]);
  listThingsHere(deps);
  // The list of the player's things is what goes over.
  const things = [...here()].filter(([key]) => key.startsWith('ssf-my-things'));
  expect(things).toHaveLength(1);
  at = 'laptop';
  here().set(...things[0]);
  expect([hasRead(two(40)), hasRead(two(41)), readHere()]).toEqual([true, false, []]);
  learn('metalwork', 1, 100);
  // A computer that has not heard of it yet says later that they have read a copy that went less far: that takes nothing away, whichever way round
  // the two are heard.
  for (const [first, second] of [[40, 30], [30, 40]]) {
    here().clear();
    const said = (to: number): Thing => ({ thing: 'book:metalwork:2', at: to === 40 ? NOW : NOW + 5, to });
    hearOfThings(getIdentityPub(), [said(first)], NOW + 9);
    hearOfThings(getIdentityPub(), [said(second)], NOW + 9);
    expect(myThings(getIdentityPub(), NOW + 9)).toEqual([{ thing: 'book:metalwork:2', at: NOW + 5, to: 40 }]);
  }
  // …and a word that makes none is none.
  sayThing(getIdentityPub(), { thing: 'book:assembly:3', to: 500 }, NOW + 1);
  expect(levelsRead('assembly')).toEqual([]);
  sayThing(getIdentityPub(), { thing: 'book:assembly:3', to: 60 }, NOW + 2);
  expect(levelsRead('assembly')).toEqual([[50, 60]]);
});
