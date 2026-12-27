/** 🧬 The modules where a player came out of a clone vat (vatHistory.ts). */
import { beforeEach, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { if (stored.has('full')) throw new Error('quota'); stored.set(k, v); },
  removeItem: (k: string) => void stored.delete(k),
});

const { clonePaidAt, noteClonePaid, noteVatUsed, vatsUsed } = await import('./vatHistory');
const { RETURN_MS } = await import('./cloneCost');

const ME = 'key-of-robin';
const vat = (roomId: string, at: number, name = '', pass: string | null = null) => ({ roomId, name, pass, at });

beforeEach(() => stored.clear());

it('has each module once, the one where they came out last first', () => {
  expect(vatsUsed(ME)).toEqual([]);
  noteVatUsed(ME, vat('den', 1, 'The Den', 'ssf://den'));
  noteVatUsed(ME, vat('spa', 2, 'Spa'));
  noteVatUsed(ME, vat('den', 3, 'The Burrow', 'ssf://newer'));
  expect(vatsUsed(ME)).toEqual([vat('den', 3, 'The Burrow', 'ssf://newer'), vat('spa', 2, 'Spa')]);
});

it('keeps the name and the way in where nothing is known of them this time', () => {
  noteVatUsed(ME, vat('den', 1, 'The Den', 'ssf://den'));
  noteVatUsed(ME, vat('den', 2));
  expect(vatsUsed(ME)).toEqual([vat('den', 2, 'The Den', 'ssf://den')]);
});

it('belongs to the player: another one on this computer begins with none', () => {
  noteVatUsed(ME, vat('den', 1));
  expect(vatsUsed('key-of-wren')).toEqual([]);
  noteVatUsed('key-of-wren', vat('spa', 2));
  expect([vatsUsed('key-of-wren').length, vatsUsed(ME).length]).toEqual([1, 0]);
});

it('goes on without an end, and forgets the oldest', () => {
  for (let i = 1; i <= 40; i++) noteVatUsed(ME, vat(`m${i}`, i));
  expect(vatsUsed(ME).map(({ at }) => at)).toEqual(Array.from({ length: 24 }, (_, i) => 40 - i));
});

it('is none where it can not be kept, or makes no sense', () => {
  for (const bad of ['{', '3', 'null', '{"pub":"key-of-robin","vats":7}', '{"pub":"key-of-robin"}']) {
    stored.set('ssf-vats-used', bad);
    expect(vatsUsed(ME)).toEqual([]);
  }
  stored.set('ssf-vats-used', JSON.stringify({ pub: ME, vats: [null, 3, { roomId: '' , at: 1 }, { roomId: 'x' }, { roomId: 'den', at: 5, name: 7, pass: '' }] }));
  expect(vatsUsed(ME)).toEqual([vat('den', 5)]);
  stored.clear();
  stored.set('full', '');
  noteVatUsed(ME, vat('den', 1));
  expect(vatsUsed(ME)).toEqual([]);
});

it('knows for ten minutes which stations gave them a clone, and when', () => {
  noteClonePaid(ME, 'den', 1000);
  noteClonePaid(ME, 'spa', 5000);
  expect([clonePaidAt(ME, 'den', 5000), clonePaidAt(ME, 'spa', 5000), clonePaidAt(ME, 'lab', 5000), clonePaidAt('key-of-wren', 'den', 5000)]).toEqual([1000, 5000, undefined, undefined]);
  expect([clonePaidAt(ME, 'den', 1000 + RETURN_MS), clonePaidAt(ME, 'spa', 1000 + RETURN_MS)]).toEqual([undefined, 5000]);
  // What is over is not kept any longer.
  noteClonePaid(ME, 'lab', 1000 + RETURN_MS);
  expect(Object.keys(JSON.parse(stored.get('ssf-clones-paid')!).rooms)).toEqual(['spa', 'lab']);
  // One of a clock that was ahead counts for nothing.
  expect(clonePaidAt(ME, 'lab', RETURN_MS)).toBeUndefined();
  for (const bad of ['{', '3', `{"pub":"${ME}","rooms":7}`, `{"pub":"${ME}","rooms":{"den":"x"}}`]) {
    stored.set('ssf-clones-paid', bad);
    expect(clonePaidAt(ME, 'den', 2000)).toBeUndefined();
  }
});
