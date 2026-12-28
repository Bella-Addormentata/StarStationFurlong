/**
 * 🌫️ What the CO₂ tanks of a station hold, by the clock (co2.ts, gasWords.ts).
 */
import { describe, expect, it } from 'vitest';
import { CO2_UNIT, co2Out, co2Words, inCo2Tank, wholeCo2 } from './co2';
import { COUNTS_FOR_MS, SAID_AGAIN_MS, cleanWord, withCans, type GasTank, type GasWord } from './gasWords';

const HOUR = 3_600_000;
const MIN = 60_000;
const T = 1_000 * HOUR;
/** One of 3 m by 12 m, in thousandths of a unit. */
const HOLD = 48_000;
const word = (held: number, rate: number, hold = HOLD, at = T): GasWord => ({ held, hold, rate, at });
const tank = (roomId: string, held: number, rate: number, hold = HOLD): GasTank => ({ roomId, hold, word: word(held, rate, hold) });
const told = (tanks: readonly GasTank[], words: Record<string, GasWord>): GasTank[] =>
  tanks.map((t) => (words[t.roomId] ? { ...t, word: words[t.roomId] } : t));
const all = (tanks: readonly GasTank[], now: number): number => tanks.reduce((sum, t) => sum + inCo2Tank(t, now), 0);

describe('what a CO₂ tank holds', () => {
  it('fills for as long as somebody aboard says so, and some minutes more', () => {
    expect([0, 3, 9].map((minutes) => inCo2Tank(tank('a', 1000, 6000), T + minutes * MIN))).toEqual([1000, 1300, 1900]);
    for (const later of [COUNTS_FOR_MS, HOUR, 1000 * HOUR]) expect(inCo2Tank(tank('a', 1000, 6000), T + later)).toBe(2000);
  });

  it('is full at some time, and loses nothing', () => {
    expect(inCo2Tank(tank('a', HOLD - 100, 6000), T + 5 * MIN)).toBe(HOLD);
    expect(inCo2Tank(tank('a', 1000, 0), T + 1e6 * HOUR)).toBe(1000);
  });
});

describe('taking some out', () => {
  it('leaves each tank as full as the others, and it fills on', () => {
    const tanks = [tank('a', 24_000, 1000), tank('b', 12_000, 0, 24_000), { roomId: 'c', hold: HOLD }];
    expect(co2Out(tanks, 18, T)).toEqual({ a: word(12_000, 1000, HOLD, T + 1), b: word(6000, 0, 24_000, T + 1) });
    // (Also one that was full, once there is room again.)
    expect(co2Out([tank('a', HOLD, 3000)], 12, T + 5 * MIN)).toEqual({ a: word(36_000, 3000, HOLD, T + 5 * MIN) });
    expect(co2Out([tank('a', HOLD, 3000)], 12, T + HOUR)).toEqual({ a: word(36_000, 0, HOLD, T + HOUR) });
  });

  it('is all of it or nothing, and it counts by whole units', () => {
    const two = [tank('a', 1999.5, 0), tank('b', 1000, 0)];
    expect([all(two, T), 3000, 2999.999, 0].map(wholeCo2)).toEqual([2, 3, 3, 0]);
    expect([co2Out(two, 3, T), co2Out([], 1, T)]).toEqual([null, null]);
    expect(all(told(two, co2Out(two, 2, T)!), T + 1)).toBeCloseTo(999.5, 6);
    // (A hair short of the last one is as good, and leaves a word that makes sense.)
    expect(cleanWord(co2Out([tank('a', 2999.9999, 0)], 3, T)!.a)).toEqual(word(0, 0, HOLD, T + 1));
  });
});

describe('🛢️ what goes into gas cans and comes out of them', () => {
  const at = (of: GasTank, had: number, cans: number, now = T + MIN): GasWord | null => withCans(of, had, cans, now, 'in', CO2_UNIT / 10);
  const of = (held: number, had: number, cans: number, hold = HOLD): GasWord | null => at(tank('a', held, 1000, hold), had, cans);
  const now = (held: number, cans: number, rate = 1000): GasWord => ({ ...word(held, rate, HOLD, T + MIN), cans });

  it('is in the next word on the tank, which fills on', () => {
    expect([of(24_000, 0, -5000), of(24_000, -5000, -5000), of(24_000, -5000, 1000)]).toEqual([now(24_000 + 1000 / 60 - 5000, -5000), null, now(24_000 + 1000 / 60 + 6000, 1000)]);
    expect(at({ roomId: 'a', hold: HOLD }, 0, 3000, T)).toEqual({ ...word(3000, 0), cans: 3000 });
  });

  it('is in it as far as it goes: a full tank takes the rest later, and so does an empty one that owes', () => {
    const [full, empty] = [of(HOLD - 2000, 0, 5000)!, of(3000, 0, -5000)!];
    expect([full.held, Math.round(full.cans!), empty.held, Math.round(empty.cans!)]).toEqual([HOLD, 1983, 0, -3017]);
    // (Nothing more happens to either until there is room, or something to take.)
    expect([at({ roomId: 'a', hold: HOLD, word: full }, full.cans!, 5000), at({ roomId: 'a', hold: 0 }, 0, 5000, T)]).toEqual([null, null]);
    const [less] = [co2Out([{ roomId: 'a', hold: HOLD, word: full }], 4, T + MIN)!.a];
    expect([less.cans, at({ roomId: 'a', hold: HOLD, word: less }, less.cans!, 5000)]).toEqual([full.cans, expect.objectContaining({ cans: 5000 })]);
  });

  it('is made up for bit by bit, not with every breath, which would be a new word every second, and though others take some', () => {
    let tanks: GasTank[] = [{ roomId: 'a', hold: HOLD, word: { ...word(0, 1000), cans: 250 } }, { roomId: 'b', hold: HOLD, word: word(0, 1000) }];
    const tell = (words: Record<string, GasWord>): void => { tanks = tanks.map((one) => ({ ...one, word: words[one.roomId] ?? one.word })); };
    const words: Array<[number, number, number]> = [];
    let taken = 0;
    for (let now = T; now < T + 3 * HOUR; now += 1000) {
      // (Somebody is there all the time, and says so. And plants somewhere take a unit whenever there is one.)
      tell(co2Words(tanks, 2000, now));
      if (wholeCo2(all(tanks, now)) > 0) {
        tell(co2Out(tanks, 1, now)!);
        taken += 1;
      }
      const told = at(tanks[0], tanks[0].word!.cans!, 0, now);
      if (!told) continue;
      words.push([Math.round((now - T) / MIN), Math.round(told.held), Math.round(told.cans! / 10) * 10]);
      tell({ a: told });
    }
    expect([words, taken]).toEqual([[[6, 0, 150], [12, 0, 50], [15, 0, 0]], 5]);
  });

  it('is not said by a game from before them, and what makes no sense is left out', () => {
    expect([{ ...word(1, 0), cans: 5 }, { ...word(1, 0), cans: '5' }, { ...word(1, 0), cans: NaN }, { ...word(1, 0), cans: 2e9 }].map((one) => cleanWord(one)?.cans)).toEqual([5, undefined, undefined, undefined]);
    expect(cleanWord({ ...word(1, 0), cans: '5' })).toEqual(word(1, 0));
  });
});

describe('the words it takes', () => {
  it('that it fills is said again while it lasts, and no more once the last player has left', () => {
    const filling = [tank('a', 0, 3000)];
    expect(co2Words(filling, 3000, T + SAID_AGAIN_MS - 1)).toEqual({});
    expect(co2Words(filling, 3000, T + SAID_AGAIN_MS)).toEqual({ a: word(250, 3000, HOLD, T + SAID_AGAIN_MS) });
    // Somebody is back a day later: what was breathed out up to ten minutes after the last word is there.
    expect(co2Words(filling, 1000, T + 24 * HOUR)).toEqual({ a: word(500, 1000, HOLD, T + 24 * HOUR) });
  });

  it('none for tanks that nobody breathes out into, nor for full ones', () => {
    expect(co2Words([{ roomId: 'a', hold: HOLD }], 0, T)).toEqual({});
    expect(co2Words([tank('a', 1000, 3000)], 0, T + HOUR)).toEqual({});
    expect(co2Words([tank('a', HOLD - 1, 3000)], 0, T + MIN)).toEqual({});
  });

  it('what goes in is shared by the room there is in each', () => {
    const tanks = [tank('a', 38_000, 0), { roomId: 'b', hold: 30_000 }];
    expect(co2Words(tanks, 4000, T)).toEqual({ a: word(38_000, 1000, HOLD, T + 1), b: { held: 0, hold: 30_000, rate: 3000, at: T } });
  });

  it('one that is taken off takes its part along, and one put up later is empty', () => {
    const off: GasTank = { roomId: 'a', hold: 0, word: word(8000, 1000) };
    expect(co2Words([off], 0, T + MIN)).toEqual({ a: word(0, 0, 0, T + MIN) });
    const half: GasTank = { ...off, hold: HOLD / 2 };
    expect(inCo2Tank(half, T + 100 * HOUR)).toBeCloseTo((8000 + 1000 / 6) / 2, 6);
  });

  it('with players coming and going for days, it holds what they breathed out while aboard, and nobody takes more', () => {
    let seed = 5;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 40; round++) {
      let tanks: GasTank[] = Array.from({ length: 1 + rand(3) }, (_, i) => ({ roomId: `r${i}`, hold: 1000 * (6 + rand(60)) }));
      const hold = tanks.reduce((sum, t) => sum + t.hold, 0);
      let [now, held] = [T, 0];
      for (let step = 0; step < 60; step++) {
        const players = rand(5);
        const full = (): boolean => all(tanks, now) >= hold;
        const from = now;
        for (const till = now + rand(3 * HOUR); now < till; now = Math.min(till, now + 3 * MIN)) {
          tanks = told(tanks, co2Words(tanks, full() ? 0 : players * 1000, now));
        }
        held = Math.min(hold, held + (players * 1000 * (now - from)) / HOUR);
        // (The shares are whole numbers, and each of them is told anew.)
        expect(Math.abs(all(tanks, now) - held)).toBeLessThan(5);
        // Some of it is used, where there is as much.
        const units = rand(8);
        const words = co2Out(tanks, units, now);
        if (Math.abs(held - units * 1000) > 5) expect(words !== null).toBe(held > units * 1000);
        if (words) {
          tanks = told(tanks, words);
          held = Math.max(0, held - units * 1000);
        }
        expect(Math.abs(all(tanks, now) - held)).toBeLessThan(5);
        // The game is closed without a word, and somebody comes back later.
        const away = rand(2) * rand(50 * HOUR);
        held = Math.min(hold, held + (players * 1000 * Math.min(away, COUNTS_FOR_MS)) / HOUR);
        now += away;
        expect(all(tanks, now)).toBeLessThan(held + 5);
        held = all(tanks, now);
      }
    }
  });
});
