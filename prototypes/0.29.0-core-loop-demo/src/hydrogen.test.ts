/**
 * 🔋 What the hydrogen tanks of a station hold, by the clock (hydrogen.ts).
 */
import { describe, expect, it } from 'vitest';
import { cleanHydrogen, heldAt, hydrogenWords, inTank, laterHydrogen, type HydrogenWord, type Tank } from './hydrogen';

const HOUR = 3_600_000;
const T = 1_000 * HOUR;
const word = (held: number, rate: number, hold = 10_000, at = T): HydrogenWord => ({ held, hold, rate, at });
const tank = (roomId: string, held: number, rate: number, hold = 10_000): Tank => ({ roomId, hold, word: word(held, rate, hold) });
/** The tanks once these words are in the atlas. */
const told = (tanks: readonly Tank[], words: Record<string, HydrogenWord>): Tank[] =>
  tanks.map((t) => (words[t.roomId] ? { ...t, word: words[t.roomId] } : t));
const all = (tanks: readonly Tank[], now: number): number => tanks.reduce((sum, t) => sum + inTank(t, now), 0);

describe('what a tank holds', () => {
  it('fills and empties with the clock, up to the brim and down to nothing', () => {
    expect(heldAt(word(1000, 2000), T + HOUR / 2)).toBe(2000);
    expect(heldAt(word(1000, 2000), T + 100 * HOUR)).toBe(10_000);
    expect(heldAt(word(5000, -2000), T + HOUR)).toBe(3000);
    expect(heldAt(word(5000, -2000), T + 100 * HOUR)).toBe(0);
  });

  it('a clock that is behind takes nothing out and puts nothing in', () => {
    expect(heldAt(word(5000, -2000), T - HOUR)).toBe(5000);
  });

  it('is no more than there is room for since a machine was taken out', () => {
    expect(inTank({ roomId: 'a', hold: 10_000, word: word(18_000, 0, 20_000) }, T)).toBe(10_000);
    expect(inTank({ roomId: 'a', hold: 10_000 }, T)).toBe(0);
  });
});

describe('a word off the wire', () => {
  it('is taken as it is, and nothing with it', () => {
    expect(cleanHydrogen({ ...word(12.5, -300), more: 1 })).toEqual(word(12.5, -300));
  });

  it.each([
    [null], ['x'], [{}], [{ ...word(1, 1), held: -1 }], [{ ...word(1, 1), held: 11_000 }], [{ ...word(1, 1), rate: 0.5 }], [{ ...word(1, 1), rate: 1e12 }],
    [{ ...word(1, 1), held: NaN }], [{ ...word(1, 1), hold: Infinity }], [{ ...word(1, 1), at: 0 }], [{ ...word(1, 1), at: NaN }], [{ ...word(1, 1), at: 'now' }],
  ])('%j makes no sense', (v) => expect(cleanHydrogen(v)).toBeUndefined());

  it('of two the later counts, and ours where neither is', () => {
    const [a, b] = [word(1, 1), word(2, 2)];
    expect(laterHydrogen(a, b)).toBe(a);
    expect(laterHydrogen(a, { ...b, at: T + 1 })).toMatchObject({ held: 2 });
    expect(laterHydrogen(undefined, b)).toBe(b);
    expect(laterHydrogen(a, undefined)).toBe(a);
  });
});

describe('the words it takes', () => {
  it('none for an empty tank nothing was ever said of, while another one empties', () => {
    expect(Object.keys(hydrogenWords([tank('a', 5000, 0), { roomId: 'b', hold: 10_000 }], -1000, T))).toEqual(['a']);
  });

  it('a first machine starts empty, and is told of once something goes in', () => {
    const empty: Tank = { roomId: 'a', hold: 10_000 };
    expect(hydrogenWords([empty], 0, T)).toEqual({});
    expect(hydrogenWords([empty], 2000, T)).toEqual({ a: word(0, 2000) });
  });

  it('none while the ones there still say so, also once it is full or empty', () => {
    expect(hydrogenWords([tank('a', 1000, 2000)], 2000, T + HOUR)).toEqual({});
    expect(hydrogenWords([tank('a', 9000, 2000)], 0, T + 9 * HOUR)).toEqual({});
    expect(hydrogenWords([tank('a', 1000, -2000)], 0, T + 9 * HOUR)).toEqual({});
  });

  it('a new one goes on from what is in there by then', () => {
    expect(hydrogenWords([tank('a', 1000, 2000)], -3000, T + HOUR)).toEqual({ a: word(3000, -3000, 10_000, T + HOUR) });
    expect(hydrogenWords([tank('a', 1000, 2000)], 0, T + HOUR)).toEqual({ a: word(3000, 0, 10_000, T + HOUR) });
  });

  it('it is later than the one it replaces, whatever the clock here says', () => {
    expect(hydrogenWords([tank('a', 1000, 2000)], 0, T - HOUR)).toEqual({ a: word(1000, 0, 10_000, T + 1) });
  });

  it('several fill by the room there is and empty by what is in them, all done at the same time', () => {
    const tanks = [tank('a', 8000, 0), tank('b', 4000, 0, 20_000), { roomId: 'c', hold: 10_000 }];
    const filling = told(tanks, hydrogenWords(tanks, 2800, T + HOUR));
    expect(filling.map(({ word: w }) => w!.rate)).toEqual([200, 1600, 1000]);
    expect(filling.map((t) => inTank(t, T + 11 * HOUR))).toEqual([10_000, 20_000, 10_000]);
    const emptying = told(filling, hydrogenWords(filling, -4000, T + 11 * HOUR));
    expect(emptying.map(({ word: w }) => w!.rate)).toEqual([-1000, -2000, -1000]);
    expect(all(emptying, T + 20.9 * HOUR)).toBeGreaterThan(0);
    expect(all(emptying, T + 21 * HOUR)).toBe(0);
  });

  it('a machine taken out takes along what was in it, and one put in later is empty', () => {
    const gone: Tank = { roomId: 'a', hold: 0, word: word(8000, 2000) };
    const words = hydrogenWords([gone], 0, T + HOUR);
    expect(words).toEqual({ a: word(0, 0, 0, T + HOUR) });
    const [again] = told([{ ...gone, hold: 10_000 }], words);
    expect(inTank(again, T + 50 * HOUR)).toBe(0);
  });

  it('a second machine is empty too, though the first was full for long', () => {
    const [two] = [{ roomId: 'a', hold: 20_000, word: word(9000, 2000) }];
    expect(inTank(two, T + 50 * HOUR)).toBe(10_000);
    expect(hydrogenWords([two], 2000, T + 50 * HOUR)).toEqual({ a: word(10_000, 2000, 20_000, T + 50 * HOUR) });
  });

  it('a room by the name of __proto__ is a room', () => {
    expect(Object.keys(hydrogenWords([{ roomId: '__proto__', hold: 10_000 }], 2000, T))).toEqual(['__proto__']);
  });

  it('whatever happens and whenever it is looked at: nothing is lost, made up, or below nothing', () => {
    let seed = 11;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 60; round++) {
      let tanks: Tank[] = Array.from({ length: 1 + rand(4) }, (_, i) => ({ roomId: `r${i}`, hold: 10_000 * (1 + rand(3)) }));
      const hold = tanks.reduce((sum, t) => sum + t.hold, 0);
      let [now, held, writes] = [T, 0, 0];
      for (let step = 0; step < 40; step++) {
        const want = rand(3) === 0 ? 0 : rand(12_000) - 6000;
        const rate = (want > 0 && all(tanks, now) >= hold) || (want < 0 && all(tanks, now) <= 0) ? 0 : want;
        const words = hydrogenWords(tanks, rate, now);
        writes += Object.keys(words).length;
        tanks = told(tanks, words);
        expect(hydrogenWords(tanks, rate, now)).toEqual({});
        const took = rand(HOUR);
        now += took;
        held = Math.min(hold, Math.max(0, held + (rate * took) / HOUR));
        // (Whole watts, four tanks and an hour: a few watt-hours a step; and
        // one that runs out a little early is made up for at the next look.)
        expect(Math.abs(all(tanks, now) - held)).toBeLessThan(40);
        held = all(tanks, now);
      }
      expect(writes).toBeLessThan(40 * tanks.length + 1);
    }
  });
});
