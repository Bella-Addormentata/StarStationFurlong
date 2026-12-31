/**
 * 🧶 The knits that this browser keeps (knitsHere.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { blank, drawn, packStitches, type Pattern } from './knit';
import { MOST_KNITS, dropKnit, keepKnit, keptKnits, saveKnit, subscribeKnits } from './knitsHere';

const store = new Map<string, string>();
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (full) throw new Error('full');
    store.set(key, value);
  },
});
const knit = (name: string): Pattern => ({ name, by: { key: 'robin', name: 'Robin' }, stitches: packStitches(blank()) });
const names = (): string[] => keptKnits().map((one) => one.knit.name);

beforeEach(() => {
  store.clear();
  full = false;
});

it('keeps them with the last first, and one again in its own place', () => {
  const told = vi.fn();
  const over = subscribeKnits(told);
  const a = keepKnit(knit('A'), null, 1) as { id: string };
  keepKnit(knit('B'), null, 2);
  expect(names()).toEqual(['B', 'A']);
  expect(keepKnit(knit('A2'), a.id, 3)).toEqual(a);
  expect(names()).toEqual(['A2', 'B']);
  dropKnit(a.id);
  expect([names(), told.mock.calls.length]).toEqual([['B'], 4]);
  over();
});

it('has room for so many, but one of those can always be kept again', () => {
  const ids = Array.from({ length: MOST_KNITS }, (_, i) => (keepKnit(knit(`${i}`), null, i) as { id: string }).id);
  expect(new Set(ids).size).toBe(MOST_KNITS);
  expect([keepKnit(knit('MORE'), null, 99), typeof keepKnit(knit('AGAIN'), ids[3], 99)]).toEqual(['many', 'object']);
});

it('says so where a browser keeps nothing, and leaves out what is none', () => {
  full = true;
  expect(keepKnit(knit('A'), null)).toBe('unsaved');
  for (const [text, all] of [['{', 0], ['7', 0], [JSON.stringify([null, { id: 'x' }, { id: 'ok', at: 1, knit: knit('A') }, { id: 'a b', at: 1, knit: knit('B') }]), 1]] as const) {
    store.set('ssf-knits', text);
    expect(keptKnits()).toHaveLength(all);
  }
});

it('one from when colors were drawn too is kept as the pattern that it is', () => {
  store.set('ssf-knits', JSON.stringify([{ id: 'old', at: 1, knit: { ...knit('A'), yarns: ['white', 'gold', 'green', 'black'] } }]));
  expect(keptKnits()).toEqual([{ id: 'old', at: 1, knit: knit('A') }]);
});

it('📒 keeps the name of whoever drew it on what came out of a recipe book', () => {
  const [bo, me] = [{ key: 'bo', name: 'Bo' }, { key: 'robin', name: 'Robin' }];
  const other = packStitches(drawn(blank(), [[3, 3]], 1));
  const { id } = keepKnit({ ...knit('STARS'), by: bo }, null, 1) as { id: string };
  // Opened, and kept again as it is, or under another name: it is Bo's.
  expect(saveKnit({ ...knit('MY STARS'), by: me }, id, 2)).toEqual({ id });
  expect(saveKnit({ ...knit('MY STARS'), by: me }, null, 3)).toEqual({ id });
  expect(keptKnits().map((one) => [one.knit.name, one.knit.by])).toEqual([['MY STARS', bo]]);
  // With a stitch changed it is another one, and Bo's is still there.
  const mine = saveKnit({ name: 'B', by: me, stitches: other }, id, 4) as { id: string };
  expect([mine.id === id, keptKnits().map((one) => [one.knit.name, one.knit.by])]).toEqual([false, [['B', me], ['MY STARS', bo]]]);
  // What is their own is kept in its own place.
  expect([saveKnit({ name: 'C', by: me, stitches: packStitches(drawn(blank(), [[4, 3]], 1)) }, mine.id, 5), keptKnits().length]).toEqual([{ id: mine.id }, 2]);
});
