/** 🚪 The air in an airlock (airlock.ts): out in 20 seconds, in again in 10, and every game knows how much there is. */
import { expect, it } from 'vitest';
import { FILL_S, FULL, PUMP_S, airIn, asLock, doorsShut, hatchOpen, phaseOf, turned, untilDone } from './airlock';

const T = 1_800_000_000_000;
const after = (s: number): number => T + s * 1000;

it('is full until the pumps are set, and then goes out', () => {
  expect([airIn(FULL, T), phaseOf(FULL, T), doorsShut(FULL, T), hatchOpen(FULL, T)]).toEqual([1, 'air', false, false]);
  const lock = turned(FULL, 'space', T);
  expect(lock).toEqual({ to: 'space', at: T, from: 1 });
  expect([0, 10, 19, 20, 500].map((s) => phaseOf(lock, after(s)))).toEqual(['pumping', 'pumping', 'pumping', 'space', 'space']);
  expect(airIn(lock, after(PUMP_S / 2))).toBeCloseTo(0.5);
  // The inner doors are shut long before the hatch opens.
  expect([doorsShut(lock, after(2)), hatchOpen(lock, after(19.9)), hatchOpen(lock, after(20))]).toEqual([true, false, true]);
  expect(untilDone(lock, after(5))).toBe(15);
});

it('comes in again from where it is, and the doors open once there is enough', () => {
  const out = turned(FULL, 'space', T);
  const half = turned(out, 'air', after(10));
  expect(half).toEqual({ to: 'air', at: after(10), from: 0.5 });
  expect([phaseOf(half, after(12)), phaseOf(half, after(10 + FILL_S / 2)), untilDone(half, after(10))]).toEqual(['filling', 'air', 5]);
  const back = turned(out, 'air', after(60));
  expect([doorsShut(back, after(69)), doorsShut(back, after(69.8))]).toEqual([true, false]);
  // Setting them as they are changes nothing.
  expect(turned(back, 'air', after(62))).toBe(back);
});

it('has not changed by a clock that is behind, and takes nothing else for a record', () => {
  expect(airIn({ to: 'space', at: T, from: 1 }, after(-90))).toBe(1);
  for (const junk of [null, 7, 'space', {}, { to: 'sea', at: 1, from: 1 }, { to: 'air', at: 'x', from: 1 }]) expect(asLock(junk)).toEqual(FULL);
  expect(asLock({ to: 'space', at: 5, from: 9, more: 1 })).toEqual({ to: 'space', at: 5, from: 1 });
});
