// items.ts tests: what is in a trunk beside ore and ice, slot by slot, whatever a room says of it.

import { describe, expect, it } from 'vitest';
import { ITEM_DEFS, SLOTS, asThings, getItemDef, slotFor, thingsOf } from './items';
import { getOutfitById } from './outfits';

const slots = SLOTS.tool + SLOTS.outfit;

describe('🧰 the things in a trunk', () => {
  it('are three tools and every outfit at first', () => {
    const things = asThings(undefined);
    expect(things).toEqual(['wrench', 'scanner', 'multitool', null, null, null, null, null, 'outfit-default', 'outfit-midnight', 'outfit-ember', 'outfit-snowdrift']);
    expect(thingsOf(things, 'tool').map(({ slot, def }) => [slot, def.name])).toEqual([[0, 'Hex Wrench'], [1, 'Hull Scanner'], [2, 'Multitool']]);
    expect(thingsOf(things, 'outfit').map(({ slot }) => slot)).toEqual([8, 9, 10, 11]);
  });

  it('are what the room has down, as far as anybody here knows them', () => {
    const noted = [null, 'scanner', 'crown', 7, { id: 'wrench' }, 'wrench'];
    expect(asThings(noted)).toEqual([null, 'scanner', null, null, null, 'wrench', ...Array(6).fill(null)]);
    expect(asThings([...Array(slots).fill('wrench'), 'scanner'])).toHaveLength(slots);
    expect(asThings([])).toEqual(Array(slots).fill(null));
    for (const nonsense of [null, 7, 'wrench', { 0: 'wrench' }]) expect(asThings(nonsense)).toEqual(asThings(undefined));
  });

  it('are where there is a slot for one of that kind', () => {
    const things = asThings(undefined);
    expect([slotFor(things, 'tool'), slotFor(things, 'outfit')]).toEqual([3, null]);
    expect([slotFor(asThings([]), 'tool'), slotFor(asThings([]), 'outfit'), slotFor(asThings(Array(8).fill('wrench')), 'tool')]).toEqual([0, 8, null]);
  });

  it('are each known by one name, and every outfit is one that a fox can wear', () => {
    expect(new Set(ITEM_DEFS.map(({ id }) => id)).size).toBe(ITEM_DEFS.length);
    for (const def of ITEM_DEFS) expect([getItemDef(def.id), def.kind === 'outfit', !!getOutfitById(def.outfit ?? '')]).toEqual([def, def.outfit !== undefined, def.kind === 'outfit']);
    expect([getItemDef(null), getItemDef(undefined), getItemDef('crown')]).toEqual([undefined, undefined, undefined]);
  });
});
