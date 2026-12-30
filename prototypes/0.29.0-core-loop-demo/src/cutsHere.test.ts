/**
 * 🧵 The garments that this browser keeps (cutsHere.ts). How they are kept is in knitsHere.test.ts.
 */
import { expect, it, vi } from 'vitest';
import { readyCuts } from './cuts';
import { dropCut, keepCut, keptCuts } from './cutsHere';

it('keeps what was drawn, beside the knits, and leaves out what is no garment', () => {
  const store = new Map<string, string>([['ssf-knits', '[]']]);
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
  const [sweater, vest] = readyCuts().map((cut) => ({ ...cut, by: { key: 'robin', name: 'Robin' } }));
  const { id } = keepCut(sweater, null, 1) as { id: string };
  keepCut(vest, null, 2);
  expect(keptCuts().map(({ cut }) => cut)).toEqual([vest, sweater]);
  keepCut({ ...sweater, name: 'MINE' }, id, 3);
  expect(keptCuts().map(({ cut }) => cut.name)).toEqual(['MINE', 'VEST']);
  store.set('ssf-cuts', store.get('ssf-cuts')!.replace('"collar":0', '"collar":7'));
  expect(keptCuts()).toHaveLength(1);
  dropCut(keptCuts()[0].id);
  expect([keptCuts(), store.get('ssf-knits')]).toEqual([[], '[]']);
});
