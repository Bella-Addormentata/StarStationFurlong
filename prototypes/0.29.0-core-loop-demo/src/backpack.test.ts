// backpack.ts tests: what there is to see of a player's pack, and what others make of it.

import { expect, it } from 'vitest';
import { LUMPS, asPackLook, packLook } from './backpack';
import { noOre, oreOf } from './ore';
import type { OreCount } from './ore';
import { PACK_LIMIT } from './orePack';

it('is nothing for an empty pack, and more the fuller it is, in the mix there is', () => {
  expect(packLook(noOre())).toBeNull();
  const lumps = Array.from({ length: PACK_LIMIT }, (_, i) => packLook(oreOf({ iron: i + 1 }))!);
  expect([lumps[0], lumps.at(-1)]).toEqual([['iron'], Array.from({ length: LUMPS }, () => 'iron')]);
  // It is told to everybody in the room each time it changes, and that is not with every unit.
  expect(new Set(lumps.map(String)).size).toBe(LUMPS);
  expect(packLook(oreOf({ iron: 20, ice: 10 }))).toEqual(['iron', 'ice', 'iron', 'iron', 'ice']);
  // (Whatever a later version put in there is nothing that this one can draw.)
  expect([packLook({ ...noOre(), mithril: 50 } as OreCount), packLook({ ...oreOf({ ice: 6 }), mithril: 44 } as OreCount)]).toEqual([null, ['ice']]);
});

it('is of the ores there are, and no more than that, whatever somebody else wrote', () => {
  expect(asPackLook(['iron', 'ice', 'iron'])).toEqual(['iron', 'ice', 'iron']);
  expect(asPackLook(Array.from({ length: 999 }, () => 'copper'))).toEqual(Array.from({ length: LUMPS }, () => 'copper'));
  expect(asPackLook(['iron', 'mithril', 7, null, 'ice'])).toEqual(['iron', 'ice']); // (some later version's)
  for (const wrong of [undefined, null, 5, 'iron', { 0: 'iron' }, [], ['toString'], [['iron']]]) expect(asPackLook(wrong)).toBeNull();
});
