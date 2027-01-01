// tanksNews.ts tests: a player hears of what others put into the tanks of their module.

import { expect, it, vi } from 'vitest';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { noCount } from './crates';
import type { Fluid } from './gasCan';
import { ann, enter, game, passTo, play, playTanks, rooms, stores } from './gasCanTestKit';
import type { Carries } from './hoseLine';
import { noteHoses } from './hosesDoc';
import { noOre } from './ore';
import { harvestIntoAtlas } from './stationAtlas';
import { tanksNews, tendTanks } from './tanksNews';
import { noteFluidsIn } from './tanksTold';

playTanks(player);

/** All that the player with this pack ever poured into the ferry's tanks, or took out of them. */
const down = (pack: string, out: Partial<Record<Fluid, number>>, taken: Partial<Record<Fluid, number>> = {}): void =>
  noteFluidsIn(rooms.get('ferry')!.doc, pack, { in: { ...noCount().in, ...taken }, out: { ...noCount().out, ...out } });
const came = (units: Partial<Record<Fluid, number>>) => ({ ...noOre(), ...units });

it('tells who may edit the module what somebody else put into its tanks since the last look', () => {
  down('Bo', { hydrogen: 100, water: 5 });
  // What was there as they came is no news.
  expect(tendTanks(true)).toBeNull();
  down('Bo', { hydrogen: 1100, oxygen: 1000, water: 5 });
  expect(tendTanks(true)).toEqual(came({ hydrogen: 1000, oxygen: 1000 }));
  expect(tendTanks(true)).toBeNull();
  down('Cy', { water: 20 });
  down('Bo', { hydrogen: 1100, oxygen: 1000, water: 6, carbondioxide: 3 });
  expect(tendTanks(true)).toEqual(came({ water: 21, carbondioxide: 3 }));
});

it('says nothing of what they put in themselves, nor of what anybody takes out', () => {
  tendTanks(true);
  down('Ann', { hydrogen: 50, oxygen: 50, water: 9 }, { carbondioxide: 4 });
  down('Bo', {}, { hydrogen: 30, water: 2 });
  expect(tendTanks(true)).toBeNull();
  // Two at the same moment.
  down('Ann', { hydrogen: 90, oxygen: 50, water: 9 });
  down('Bo', { hydrogen: 7 });
  expect(tendTanks(true)).toEqual(came({ hydrogen: 7 }));
});

it('begins anew with each visit, for who may edit it, and once all of the room is there', () => {
  tendTanks(true);
  down('Bo', { oxygen: 10 });
  expect([tendTanks(false), tendTanks(true)]).toEqual([null, null]);
  down('Bo', { oxygen: 20 });
  game.arrived = false;
  expect(tendTanks(true)).toBeNull();
  game.arrived = true;
  expect(tendTanks(true)).toBeNull();
  down('Bo', { oxygen: 30 });
  enter('shuttle');
  expect(tendTanks(true)).toBeNull();
  enter('ferry');
  expect(tendTanks(true)).toBeNull();
  down('Bo', { oxygen: 40 });
  expect(tendTanks(true)).toEqual(came({ oxygen: 10 }));
});

it('tells a player, too, who never had anything in their pack', () => {
  play(ann);
  stores.get(ann.key)!.delete('ssf-ore-pack');
  tendTanks(true);
  down('Bo', { water: 10 });
  expect(tendTanks(true)).toEqual(came({ water: 10 }));
});

it('🪢 says nothing of what a hose pumps in, but does where one is open between two that have it all together', () => {
  const hose = (carries: Carries, at: number): void => noteHoses(rooms.get('ferry')!.doc, [
    { id: 'hose-1', at, by: ann, ends: [{ room: 'shuttle', port: 0 }, { room: 'ferry', port: 1 }], carries, to: 1 }]);
  const doors = (on: boolean): void => {
    for (const [id, far] of [['ferry', 'shuttle'], ['shuttle', 'ferry']]) harvestIntoAtlas({ roomId: id, name: id, doors: on ? [{ doorId: 'd', targetSeed: passTo(far), farDoor: 'd' }] : [] });
  };
  let all = 0;
  const pour = () => {
    down('Bo', { hydrogen: all += 10, oxygen: all, water: all });
    return tendTanks(true);
  };
  tendTanks(true);
  // A docked ship, from which it all comes bit by bit…
  doors(false);
  hose('all', 1);
  expect(pour()).toBeNull();
  // …and a module that is joined for good: that hose pumps nothing, so it was somebody with a can.
  doors(true);
  expect(pour()).toEqual(came({ hydrogen: 10, oxygen: 10, water: 10 }));
  hose('fuel', 2);
  expect(pour()).toEqual(came({ water: 10 }));
});

it('says how much of what it was', () => {
  expect([tanksNews(came({ hydrogen: 1900, oxygen: 1900 })), tanksNews(came({ carbondioxide: 3 }))]).toEqual([
    '🛢️ 1,900 hydrogen and 1,900 oxygen came into this module’s tanks.', '🛢️ 3 CO₂ came into this module’s tanks.']);
});
