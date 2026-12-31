// holding.ts tests: what a fox has with it is on its rig, and a pallet jack stays the same one
// for as long as it has it by the handle.

import { expect, it, vi } from 'vitest';

vi.stubGlobal('window', { location: { search: '' } });
const { Holding } = await import('./holding');
const { JackView } = await import('./jackView');

it('has the rig hold a piece, or a jack with whatever is on it, or nothing', () => {
  const hold = vi.fn();
  const holding = new Holding({ hold });
  holding.show({ kind: 'cooler' });
  expect([holding.jack, hold.mock.lastCall![0]]).toEqual([null, expect.objectContaining({ arms: expect.any(Array) })]);
  holding.show({ kind: 'pallet-jack' });
  const { jack } = holding;
  expect(jack).toBeInstanceOf(JackView);
  const show = vi.spyOn(jack!, 'show');
  const loaded = { kind: 'pallet-jack' as const, load: { kind: 'sofa-back' as const } };
  holding.show(loaded);
  expect([holding.jack === jack, hold.mock.lastCall![0] === jack]).toEqual([true, true]);
  expect(show).toHaveBeenCalledWith(loaded);
  holding.show({ kind: 'pallet-jack' });
  expect(show).toHaveBeenLastCalledWith({ kind: 'pallet-jack' });
  // 🧱 Metal blocks lie one on the other between its paws.
  holding.show(null, null, { kind: 'block', units: 3 });
  const { group, arms } = hold.mock.lastCall![0];
  expect([group.children[0].children.length, arms.every((arm: unknown) => arm !== null)]).toEqual([3, true]);
  // 📜 So do hull plates, steel beams and copper pipes.
  for (const kind of ['plate', 'beam', 'pipe'] as const) {
    holding.show(null, null, { kind, units: 4 });
    expect(hold.mock.lastCall![0].group.children[0].children.length).toBe(4);
  }
  holding.show(null);
  expect([holding.jack, hold.mock.lastCall]).toEqual([null, [null]]);
  holding.show({ kind: 'pallet-jack' });
  expect(holding.jack).not.toBe(jack);
});
