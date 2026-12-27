/** 🧬 The words around a beam, and which other vats there are (cloneTrip.ts). */
import { describe, expect, it } from 'vitest';
import type { CloneStores, CloneTerms } from './cloneCost';
import {
  MOST_OFFERED, askingWords, costWords, isReady, offerLine, stayedThere, staysHere, staysThere, tookWords, vatsToOffer, waitsHere, waitsThere, whyNoClone,
} from './cloneTrip';
import { noOre, oreOf } from './ore';

const answer = (terms: CloneTerms, stores: Partial<CloneStores> = {}) =>
  ({ terms, stores: { vats: 1, full: 0, ice: 11, co2: 40, hydrogen: 12_000, ...stores } });

describe('a beam to a module', () => {
  it('is to be had where the vat is ready, or takes nothing', () => {
    expect((['free', 'paid'] as const).map((terms) => isReady(answer(terms)))).toEqual([true, true]);
    expect((['no vat', 'short', 'unheard'] as const).map((terms) => isReady(answer(terms)))).toEqual([false, false, false]);
    expect([isReady('asking'), isReady('silent')]).toEqual([false, false]);
    expect([whyNoClone(answer('free'), 'Spa'), whyNoClone(answer('paid'), 'Spa')]).toEqual(['', '']);
  });

  it('is refused with what is missing, and how else to get there', () => {
    expect(whyNoClone(answer('short', { ice: 2, co2: 0 }), 'Spa')).toBe(
      "Spa can't make a clone now: it needs 3 ice and 8 CO₂. You can still go there by ship, by ferry or through a door.");
    expect(whyNoClone(answer('no vat', { vats: 0 }), 'Spa')).toBe(
      'Spa has no clone vat, so nobody can beam there. Go there by ship, by ferry or through a door.');
    expect(whyNoClone(answer('no vat', { vats: 0 }), '')).toMatch(/^That module has no clone vat/);
  });

  it('is refused as well where nobody answers for the module', () => {
    const says = "Spa doesn't answer. Try again once a computer that has it is on.";
    expect([whyNoClone('silent', 'Spa'), whyNoClone(answer('unheard'), 'Spa')]).toEqual([says, says]);
    expect(whyNoClone('asking', 'Spa')).toBe('Asking Spa whether its clone vat is ready.');
    expect(askingWords('')).toBe('Asking that module whether its clone vat is ready.');
  });

  it('says so where that is old news', () => {
    expect(whyNoClone(answer('no vat', { vats: 0 }), 'Spa', true)).toMatch(/ That is what it said last, as it doesn't answer now\.$/);
  });
});

it('tells what the station gives for a clone, before and after', () => {
  expect(costWords(answer('paid'))).toBe(' The station there gives 5 ice, 8 CO₂ and 5 kWh of hydrogen for your clone.');
  expect(costWords(answer('paid', { full: 1 }))).toBe(' The vat there stands full, so your clone takes nothing else.');
  expect(costWords(answer('free'))).toBe('');
  expect(tookWords({ ice: 5, co2: 8, hydrogen: 5000 })).toBe('Your clone was made of 5 ice, 8 CO₂ and 5 kWh of hydrogen, which this station gave.');
  expect(tookWords({ ice: 0, co2: 3, hydrogen: 0 })).toBe('Your clone was made of 3 CO₂, which this station gave.');
  expect(tookWords({ ice: 0, co2: 0, hydrogen: 0 })).toBe('');
  expect(tookWords({ ice: 0, co2: 0, hydrogen: 0, full: true })).toBe(
    'Your clone took the water that this vat stood full of. The next one takes 5 ice, 8 CO₂ and 5 kWh of hydrogen.');
});

it('tells what stays behind, before and after, and where it is', () => {
  const chair = { kind: 'armchair-left', id: 'chair', room: 'home' } as const;
  const [ice, both, none] = [{ ore: oreOf({ ice: 12 }), held: [] }, { ore: oreOf({ iron: 3, ice: 12 }), held: [chair] }, { ore: noOre(), held: [] }];
  expect([staysHere(ice), staysHere(both), staysHere({ ...none, held: [chair] }), staysHere(none)]).toEqual([
    '12 ice stays here until you come back.', '3 iron ore, 12 ice and an armchair stay here until you come back.', 'An armchair stays here until you come back.', '']);
  expect([staysThere(ice, 'Spa'), staysThere(both, ''), staysThere(none, 'Spa')]).toEqual([
    '12 ice stays in Spa until you are there again.', '3 iron ore, 12 ice and an armchair stay in the room you were last in until you are there again.', '']);
  expect([stayedThere(ice, 'Spa'), stayedThere(both, '')]).toEqual([
    '12 ice stayed in Spa until you are there again.', '3 iron ore, 12 ice and an armchair stayed in the module that you left until you are there again.']);
  expect([waitsThere(ice, 'Spa'), waitsThere(both, '')]).toEqual(['12 ice waits for you in Spa.', '3 iron ore, 12 ice and an armchair wait for you in a module without a name.']);
  expect([waitsHere(ice), waitsHere(both)]).toEqual([
    'You left 12 ice here. Take it back on the PACK page of your phone.', 'You left 3 iron ore, 12 ice and an armchair here. Take them back on the PACK page of your phone.']);
});

describe('the list of other vats', () => {
  const vat = (roomId: string, name = '', pass: string | null = null) => ({ roomId, name, pass });
  const never = (): boolean => false;

  it('has the ones used before, the latest first, then the ones picked, then the rest', () => {
    expect(vatsToOffer([vat('b'), vat('a')], [vat('c'), vat('a')], [vat('d'), vat('b')], never).map(({ roomId }) => roomId)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('knows a name and a way in from wherever it has them', () => {
    expect(vatsToOffer([vat('a')], [vat('a', 'Spa')], [vat('a', 'Older', 'ssf://spa')], never)).toEqual([vat('a', 'Spa', 'ssf://spa')]);
  });

  it('leaves out the room they are in, their home, and what is gone', () => {
    expect(vatsToOffer([vat('here'), vat('a')], [vat('home')], [vat('here')], (id) => id !== 'a')).toEqual([vat('a')]);
  });

  it('ends somewhere', () => {
    expect(vatsToOffer(Array.from({ length: 30 }, (_, i) => vat(`m${i}`)), [], [], never)).toHaveLength(MOST_OFFERED);
  });

  it('says of each how it stands', () => {
    expect([
      offerLine('asking'), offerLine('silent'), offerLine(answer('unheard')), offerLine(answer('free')),
      offerLine(answer('paid')), offerLine(answer('short', { ice: 0 })), offerLine(answer('no vat', { vats: 0 })),
    ]).toEqual([
      'Asking…', 'Not answering', 'Not answering', 'Free, as you were there just now',
      'Ready for 2 clones', 'Needs 5 ice', 'No clone vat',
    ]);
  });
});
