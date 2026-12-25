// sacks.ts tests: what it says on a sack, and what the two players it concerns are told.

import { expect, it } from 'vitest';
import type { Crate, CrateLabel } from './crates';
import { noOre, oreOf } from './ore';
import { forWhom, givenToYou, notForYou, sackBand, sackTitle, takenWords, tookWords, whoseWords } from './sacks';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const label: CrateLabel = { by: ann, at: 1, opens: [bo] };
const nobodys: CrateLabel = { by: ann, at: 1, opens: 'all' };
const sack = (ore: Parameters<typeof oreOf>[0], id = 'sack-a'): Crate => ({ id, label, ore: oreOf(ore), owes: noOre(), stands: true });

it('says who it is for and who it is from, to each of them in their own words', () => {
  expect([forWhom(label), forWhom(nobodys), forWhom({ ...label, opens: [] })]).toEqual([bo, null, null]);
  expect(sackBand(label)).toEqual(['BO', 'FROM ANN']);
  expect(sackBand(nobodys)).toEqual(['NOBODY', 'FROM ANN']);
  expect([ann, bo, cy].map(({ key }) => sackTitle(label, key))).toEqual(['YOUR SACK FOR BO', 'ANN’S SACK FOR YOU', 'ANN’S SACK FOR BO']);
  expect(notForYou(label)).toBe('🎁 This sack is for Bo, from Ann.');
});

it('is told from a crate, where one speaks of whose it is', () => {
  expect(whoseWords({ id: 'sack-a', label })).toBe("Ann's sack for Bo");
  expect(whoseWords({ id: 'crate-a', label })).toBe("Ann's crate");
});

it('tells who it is for what is in it, or how many there are', () => {
  expect(givenToYou([sack({ iron: 3, ice: 1 })])).toBe('🎁 Ann has something for you: 3 iron ore and 1 ice. Click the sack with your name on it to take it.');
  expect(givenToYou([sack({ iron: 3 }), sack({ ice: 1 }, 'sack-b')])).toBe('🎁 2 sacks here have your name on them. Click one to take what is in it.');
});

it('says what one has out of it now, and what stays in there for want of room', () => {
  const [some, none] = [oreOf({ iron: 3 }), noOre()];
  expect(tookWords({ took: some, rest: none }, label, false)).toBe('🎁 You have 3 iron ore from Ann.');
  expect(tookWords({ took: some, rest: none }, label, true)).toBe('🎁 You took 3 iron ore back.');
  expect(tookWords({ took: some, rest: oreOf({ ice: 2 }) }, label, false)).toBe('🎁 You have 3 iron ore from Ann. Your pack is full, so 2 ice stay in the sack.');
  expect(tookWords({ took: none, rest: oreOf({ ice: 2 }) }, label, false)).toBe('Your pack is full, so 2 ice stay in the sack.');
  expect(tookWords({ took: none, rest: none }, label, false)).toBe('There is nothing in it any more.');
});

it('tells who gave it that it was taken', () => {
  expect(takenWords([bo])).toBe('🎁 Bo took what you gave them.');
  expect(takenWords([bo, cy])).toBe('🎁 Bo and Cy took what you gave them.');
});
