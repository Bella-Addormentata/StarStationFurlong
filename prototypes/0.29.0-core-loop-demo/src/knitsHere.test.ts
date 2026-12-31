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
  const with_ = (x: number): string => packStitches(drawn(blank(), [[x, 3]], 1));
  const names = (): string[] => keptKnits().map((one) => `${one.knit.name} by ${one.knit.by.name}`);
  const { id } = keepKnit({ ...knit('STARS'), by: bo }, null, 1, true) as { id: string };
  // Opened, and kept again as it is, under another name: it is Bo's.
  expect([saveKnit({ ...knit('MY STARS'), by: me }, id, 2), names()]).toEqual([{ id }, ['MY STARS by Bo']]);
  // With a stitch changed it is another one, and Bo's is still there.
  const mine = saveKnit({ name: 'B', by: me, stitches: with_(3) }, id, 4) as { id: string };
  expect([mine.id === id, names()]).toEqual([false, ['B by Robin', 'MY STARS by Bo']]);
  // What is their own is kept in its own place, whatever it is like by now: the same as Bo's, too.
  for (const stitches of [with_(4), knit('').stitches]) expect(saveKnit({ name: 'C', by: me, stitches }, mine.id, 5)).toEqual({ id: mine.id });
  expect(names()).toEqual(['C by Robin', 'MY STARS by Bo']);
  // One that they began anew is theirs, even if Bo began with the same.
  saveKnit({ ...knit('D'), by: me }, null, 6);
  // And so is what they drew here before they had the key that they have now.
  const { id: old } = keepKnit({ ...knit('E'), by: { key: 'old', name: 'Robin' } }, null, 7) as { id: string };
  expect([saveKnit({ ...knit('E'), by: me }, old, 8), keptKnits()[0].knit.by, names()]).toEqual([{ id: old }, me, ['E by Robin', 'D by Robin', 'C by Robin', 'MY STARS by Bo']]);
});
