/**
 * 🧊🌫️ CO₂ ice out of a pack into the tanks of the module its player is in (co2IceHere.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { setAirHere } from './airState';
import { ownCo2, settleCo2, takeCo2 } from './co2Here';
import { co2IceHere, thawCo2Ice } from './co2IceHere';
import { settleCrates } from './cratesHere';
import { TANKS, pourOver } from './gasCanHere';
import { ann, at, bo, build, can, co2Is, enter, game, play, playTanks, rooms, stores } from './gasCanTestKit';
import { PACK_LIMIT, readPack, stowAll } from './orePack';
import { readAtlas } from './stationAtlas';
import { tapped } from './tapsDoc';
import { tryCloneRules } from './cloneCost';
import { vatStock } from './vatStock';
import { playBeforeClonesCost } from './cloneTestKit';

playTanks(player);
playBeforeClonesCost();
beforeEach(() => build('garden', { co2: 48_000 }));

it('turns into as much CO₂ in the tanks, and is out of the pack', async () => {
  co2Is(10_500);
  stowAll({ dryice: 12, ice: 3 });
  expect(co2IceHere()).toEqual({ ice: 12, room: 37 });
  expect(await thawCo2Ice()).toBe(12);
  expect([readPack().dryice, readPack().ice, readAtlas().garden.co2, tapped('out', 'carbondioxide')]).toEqual([0, 3, expect.objectContaining({ held: 22_500, cans: 12_000 }), 12]);
  expect(await thawCo2Ice()).toBe(0);
  // It is there for all that takes CO₂, and for gas cans.
  expect([takeCo2(8), ownCo2()?.has]).toEqual([true, 14]);
  expect([await pourOver(can(), 'in', 'carbondioxide', 9, at(), TANKS), ownCo2()?.has]).toEqual([9, 5]);
});

it('goes in as far as there is room, and the rest stays in the pack', async () => {
  co2Is(40_200);
  stowAll({ dryice: 20 });
  expect([await thawCo2Ice(), readPack().dryice, ownCo2()]).toEqual([7, 13, { has: 47, room: 0 }]);
  expect([await thawCo2Ice(), readPack().dryice]).toEqual([0, 13]);
});

it('stays in the pack where there is no tank for it, or that is not known yet, or the room is still on its way', async () => {
  stowAll({ dryice: 5 });
  enter('ferry');
  expect([co2IceHere().room, await thawCo2Ice()]).toEqual([null, 0]);
  setAirHere(null);
  expect([co2IceHere().room, await thawCo2Ice()]).toEqual([null, 0]);
  enter('garden');
  game.arrived = false;
  expect(await thawCo2Ice()).toBe('coming');
  game.arrived = true;
  game.full = true;
  expect([await thawCo2Ice(), readPack().dryice, ownCo2()?.has]).toEqual(['unsaved', 5, 0]);
  game.full = false;
  expect([await thawCo2Ice(), readPack().dryice, ownCo2()?.has]).toEqual([5, 0, 5]);
});

it('is in the tanks once, though the room never heard of it before its player came back', async () => {
  co2Is(1_000);
  stowAll({ dryice: 9 });
  const cutOff = stores.get(ann.key)!;
  expect(await thawCo2Ice()).toBe(9);
  // (A copy of the room that missed all that.)
  const pack = cutOff.get('ssf-ore-pack')!;
  build('garden', { co2: 48_000 });
  cutOff.clear();
  cutOff.set('ssf-ore-pack', pack);
  co2Is(1_000, { cans: 0 });
  expect(ownCo2()?.has).toBe(1);
  settleCrates();
  settleCo2();
  expect([tapped('out', 'carbondioxide'), ownCo2()?.has]).toEqual([9, 10]);
  settleCrates();
  settleCo2();
  expect(ownCo2()?.has).toBe(10);
  // Somebody else's is counted beside it.
  play(bo);
  enter('garden');
  stowAll({ dryice: PACK_LIMIT });
  expect([await thawCo2Ice(), rooms.get('garden')!.doc.getMap('taps').size, ownCo2()]).toEqual([38, 3, { has: 48, room: 0 }]);
});

it('goes in at a vat also before a clone takes anything, and where clones are free', async () => {
  for (const [free, begun] of [[false, false], [true, false], [true, true]]) {
    tryCloneRules(begun);
    co2Is(1_000);
    expect(vatStock('v', free)?.html() ?? '').not.toContain('"thaw"');
    stowAll({ dryice: 2 });
    const vat = vatStock('v', free)!;
    expect(vat.html()).toContain('PUT IN 2 CO₂ ICE');
    expect(vat.html().includes('Clones are free here')).toBe(free);
    await vat.press('thaw');
    expect([readPack().dryice, vat.html().includes('"thaw"')]).toEqual([0, false]);
    game.arrived = false;
    await vat.press('thaw');
    game.arrived = true;
    expect(vat.html()).toContain('still coming in');
  }
  tryCloneRules(false);
});
