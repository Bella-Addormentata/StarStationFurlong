/**
 * 🌫️ When a game puts a new word on the station's CO₂ in the atlas (co2Here.ts,
 * gasTeller.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { co2ToTell as Tell } from './co2Here';
import type { AirHere, Co2Here } from './stationAir';

let tell: typeof Tell;
beforeEach(async () => {
  vi.resetModules();
  ({ co2ToTell: tell } = await import('./co2Here'));
});

const NOW = 1_800_000_000_000;
const air = (co2?: Partial<Co2Here>): AirHere => ({
  players: 2, here: 2, modules: 1, enoughFor: 6, builtIn: 2, plants: 0, machines: 4, lack: 0, scarcer: null, takes: 0, takesHere: 0,
  ...(co2 && { co2: { rooms: ['a'], held: 0, hold: 48_000, scrubs: 4, rate: 2000, tanks: [{ roomId: 'a', hold: 48_000 }], ...co2 } }),
});

it('nothing where the air is not known, or there is no tank for it, or nothing new to say', () => {
  expect(tell(null, NOW, 0)).toBeNull();
  expect(tell(air(), NOW, 0)).toBeNull();
  expect(tell(air({ rate: 0 }), NOW, 0)).toBeNull();
});

it('that it fills is told at once, and a change no sooner than ten seconds later', () => {
  expect(tell(air({}), NOW, 0)).toEqual({ a: { co2: { held: 0, hold: 48_000, rate: 2000, at: NOW } } });
  expect(tell(air({ rate: 3000 }), NOW, 9_000)).toBeNull();
  expect(tell(air({ rate: 3000 }), NOW, 10_000)).toMatchObject({ a: { co2: { rate: 3000 } } });
});
