/**
 * 🧶 What this browser keeps of the rolls of fabric that its player has with them (rollsKept.ts): what is on them, beside the
 * pack, for a game that starts anew, and for its other tabs.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Knit } from './knit';
import { COLOURS, KNITS } from './knitTestKit';
import type { RollKind } from './rollKinds';
import { rollOf } from './rolls';

const [PLAIN, STRIPES, ISLE] = KNITS;
let store = new Map<string, string>();
let room = Infinity;
beforeEach(() => {
  [store, room] = [new Map(), Infinity];
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > room) throw new Error('quota');
      store.set(key, value);
    },
  });
});
const kept = (): Record<string, Knit> => JSON.parse(store.get('ssf-rolls') ?? '{}') as Record<string, Knit>;
/** The game as it starts anew: it knows of no roll. */
async function game() {
  vi.resetModules();
  const [rolls, pack] = [await import('./rolls'), await import('./orePack')];
  return { knitOn: rolls.knitOn, rollOf: rolls.rollOf, readPack: pack.readPack, stowOre: (kind: 'iron' | RollKind) => pack.stowAll({ [kind]: 1 }), keepRolls: (await import('./rollsKept')).keepRolls };
}

it('is what is on every roll in the pack, and there for a game that starts anew', async () => {
  const one = await game();
  expect(one.stowOre('iron')).toBe(true);
  expect(store.has('ssf-rolls')).toBe(false);
  const [plain, isle] = [one.rollOf(PLAIN), one.rollOf(ISLE)];
  expect([one.stowOre(plain), one.stowOre(isle), one.stowOre(isle)]).toEqual([true, true, true]);
  expect(kept()).toEqual({ [plain]: PLAIN, [isle]: ISLE });
  const next = await game();
  expect(next.knitOn(isle)).toBeNull();
  expect(next.readPack()).toMatchObject({ iron: 1, [plain]: 1, [isle]: 2 });
  expect([next.knitOn(isle), next.knitOn(plain)]).toEqual([ISLE, PLAIN]);
});

it('is heard of by another tab that was open all along', async () => {
  const tab = await game();
  expect(tab.readPack().iron).toBe(0);
  const stripes = rollOf(STRIPES);
  store.set('ssf-ore-pack', JSON.stringify({ id: 'p', [stripes]: 1 }));
  store.set('ssf-rolls', JSON.stringify({ [stripes]: STRIPES, rollaaaaaaaaaaaa: STRIPES, junk: 7 }));
  expect(tab.readPack()[stripes]).toBe(1);
  expect([tab.knitOn(stripes), tab.knitOn('rollaaaaaaaaaaaa')]).toEqual([STRIPES, null]);
  // What it writes now has that one in it, too, and no junk.
  tab.stowOre(tab.rollOf(PLAIN));
  expect(Object.keys(kept()).sort()).toEqual([stripes, rollOf(PLAIN)].sort());
});

it('comes first: a pack whose rolls nobody could tell of any more is not written', async () => {
  const { stowOre, readPack, rollOf: name } = await game();
  stowOre('iron');
  room = 200;
  expect([stowOre(name(ISLE)), readPack()]).toEqual([false, expect.objectContaining({ iron: 1 })]);
  expect(name(ISLE) in readPack()).toBe(false);
  // (Anything else still goes in.)
  room = Infinity;
  expect(stowOre('iron')).toBe(true);
});

it('is of so many at most, and of those that the player has with them in any case', async () => {
  const { keepRolls, rollOf: name } = await game();
  const all: RollKind[] = Array.from({ length: 130 }, (_, i) => name({ ...ISLE, name: `NO ${i}`, yarns: COLOURS }));
  const text = JSON.stringify({ crates: Object.fromEntries(all.map((kind) => [kind, 1])) });
  expect(keepRolls(text, () => JSON.stringify({ [all[129]]: 1 }))).toBe(true);
  expect([Object.keys(kept()).length, all[129] in kept(), all[0] in kept(), all[125] in kept()]).toEqual([120, true, true, false]);
  // Nothing is written anew where all of them are in it.
  store.set('ssf-rolls', `${store.get('ssf-rolls')} `);
  keepRolls(JSON.stringify({ [all[3]]: 1 }), () => '');
  expect(store.get('ssf-rolls')!.endsWith(' ')).toBe(true);
});

it('is nothing where there is junk in its place', async () => {
  for (const junk of ['{', '7', 'null', '[]']) {
    store = new Map([['ssf-rolls', junk], ['ssf-ore-pack', JSON.stringify({ id: 'p', rollaaaaaaaaaaaa: 1 })]]);
    const { readPack, stowOre, rollOf: name } = await game();
    expect(readPack().rollaaaaaaaaaaaa).toBe(1);
    expect(stowOre(name(PLAIN))).toBe(true);
    expect(Object.keys(kept())).toEqual([rollOf(PLAIN)]);
  }
});
