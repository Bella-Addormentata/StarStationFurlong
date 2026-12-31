/**
 * 🧵 The spool of yarn in the paws of the player's fox (spoolHere.ts): it is one of those in their pack, and everybody sees it.
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { noOre, type OreCount } from './ore';
import { looksByLane } from './peerLooks';
import { KNITS } from './knitTestKit';
import { rollOf } from './rolls';
import { inPaws, rollInPaws, subscribePaws, takeInPaws, yarnInPaws } from './spoolHere';
import { plain } from './yarn';

const [blue, rust] = [plain('blue'), plain('rust')];
let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => store.delete(key) });
  takeInPaws(null);
});
const have = (pack: Partial<OreCount>): void => { store.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: 'a' })); };

it('is there for as long as there is one in the pack', () => {
  const heard = vi.fn();
  const stop = subscribePaws(heard);
  takeInPaws(blue);
  expect(inPaws()).toBeNull();
  have({ [blue]: 2 });
  expect(inPaws()).toBe(blue);
  have({ [rust]: 2 });
  expect(inPaws()).toBeNull();
  takeInPaws(rust);
  expect([inPaws(), heard.mock.calls.length]).toEqual([rust, 2]);
  stop();
  takeInPaws(null);
  expect([inPaws(), heard.mock.calls.length]).toEqual([null, 2]);
});

it('🧶 is a roll of fabric in the same way', () => {
  const isle = rollOf(KNITS[2]);
  have({ [blue]: 1, [isle]: 1 });
  takeInPaws(isle);
  expect([inPaws(), rollInPaws(), yarnInPaws()]).toEqual([isle, isle, null]);
  takeInPaws(blue);
  expect([inPaws(), rollInPaws(), yarnInPaws()]).toEqual([blue, null, blue]);
});

it('others see it, unless that fox has something else in its arms, or it is no yarn', () => {
  const lane = 'a'.repeat(16);
  const seen = (more: object) => looksByLane([['ann', { lane, outfitId: 'default', ...more }]]).get(lane)!;
  expect(seen({ yarn: blue })).toEqual({ outfitId: 'default', look: null, yarn: blue });
  const isle = rollOf(KNITS[2]);
  expect(seen({ yarn: isle })).toEqual({ outfitId: 'default', look: null, yarn: isle });
  expect(seen({ yarn: blue, arms: { kind: 'cooler' } }).yarn).toBeUndefined();
  // 📖 Of a book also whether that fox reads it. Nobody reads a spool.
  const book = 'bookabcdefghijkl';
  expect([seen({ yarn: book, reads: true }), seen({ yarn: book, reads: 'x' }).reads, seen({ yarn: blue, reads: true }).reads, seen({ yarn: 'pageblank' }).yarn]).toEqual([{ outfitId: 'default', look: null, yarn: book, reads: true }, undefined, undefined, 'pageblank']);
  expect([seen({ yarn: 'yarnzzz' }), seen({ yarn: 7 })]).toEqual([{ outfitId: 'default', look: null }, { outfitId: 'default', look: null }]);
});
