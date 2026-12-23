// robotDig.ts tests: what the robots have dug by any moment, that it comes out
// the same however often it is written down, and what the ship, the crew and
// the players' own cutting do to it.

import { describe, expect, it } from 'vitest';
import { asOreCount, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { RING_DAY_MS, seamsOfDay } from './ringRocks';
import { HOPPER_LIMIT, MAX_DIGGERS, UNIT_MS, asDigBook, bookAt, bookIsOld, digOn, inHopper, mergeBooks } from './robotDig';
import type { DigBook, DigCrew, DigWorld, ShipStay } from './robotDig';

const DAY = 20_810;
/** Noon, so that a while passes before new rocks come. */
const NOW = DAY * RING_DAY_MS + RING_DAY_MS / 2;
const MIN = 60_000;
const seams = seamsOfDay(DAY);
const oreIn = (day: number, ore?: OreKind): number =>
  seamsOfDay(day).filter((s) => !ore || s.ore === ore).reduce((n, s) => n + s.units, 0);

/** Nothing cut by hand, nothing taken out. */
const alone: DigWorld = { taken: noOre, byHand: () => new Map() };
const crewOf = (...docks: string[]): DigCrew => new Map(docks.map((d) => [d, undefined]));
let named = 0;
/** At the rocks unless told otherwise; 'unsure' for a game that can't tell. */
const write = (
  book: DigBook | null, now: number, crew: DigCrew, stay: NonNullable<ShipStay> | null | 'unsure' = {}, world = alone, standing = () => true,
): DigBook => bookAt(book, now, { crew, stay: stay === 'unsure' ? undefined : stay, world, standing, hopperName: () => `h${++named}` });
const got = (book: DigBook, dock: string): number => oreTotal(book.robots[dock].got);
const total = (n: Record<string, number>): number => Object.values(n).reduce((a, b) => a + b, 0);

/** A stream of numbers under 1, the same every run. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1_103_515_245) + 12_345) >>> 0;
    return (s >>> 8) / 0x1_00_0000;
  };
}

describe('a robot among the rocks', () => {
  it('brings in a unit a minute, off a seam, until its hopper is full', () => {
    const book = write(null, NOW, crewOf('a'));
    expect(got(digOn(book, NOW + UNIT_MS - 1, alone).book, 'a')).toBe(0);
    expect(digOn(book, NOW + UNIT_MS - 1, alone).next).toBe(NOW + UNIT_MS);
    expect(got(digOn(book, NOW + UNIT_MS, alone).book, 'a')).toBe(1);
    expect(got(digOn(book, NOW + 7.5 * MIN, alone).book, 'a')).toBe(7);
    const { book: later, filled } = digOn(book, NOW + 300 * MIN, alone);
    expect(got(later, 'a')).toBe(HOPPER_LIMIT);
    expect(filled.get('a')).toBe(NOW + HOPPER_LIMIT * MIN);
    expect(later.robots.a.at).toBeUndefined();
    expect(total(later.n)).toBe(HOPPER_LIMIT);
  });

  it('finishes a seam before it moves on, on the same rock while it can', () => {
    const book = write(null, NOW, crewOf('a'));
    const at: string[] = [];
    for (let m = 0; m < HOPPER_LIMIT; m++) {
      const seam = digOn(book, NOW + m * MIN, alone).book.robots.a.at!;
      if (at[at.length - 1] !== seam) at.push(seam);
    }
    expect(new Set(at).size).toBe(at.length);
    const units = (id: string) => seams.find((s) => s.id === id)!.units;
    expect(units(at[0])).toBe(Math.max(...seams.map((s) => s.units)));
    // A rock has five seams: with fifty units to dig it is done with one rock
    // at least before it goes to another.
    expect(new Set(at.slice(0, 5).map((id) => id.split(':')[0])).size).toBe(1);
    const { n } = digOn(book, NOW + HOPPER_LIMIT * MIN, alone).book;
    for (const id of at.slice(0, -1)) expect(n[id]).toBe(units(id));
  });

  it('is at a seam of its own while there are enough, and takes no more than there is', () => {
    const crew = crewOf(...'abcdefgh');
    const book = write(null, NOW, crew);
    for (let m = 0; m <= 60; m += 5) {
      const { book: b } = digOn(book, NOW + m * MIN + 1, alone);
      const at = Object.values(b.robots).flatMap((r) => r.at ?? []);
      expect(new Set(at).size).toBe(at.length);
      for (const s of seams) expect(b.n[s.id] ?? 0).toBeLessThanOrEqual(s.units);
    }
    // Eight hoppers hold more than the day has: all of it is in them.
    const { book: end } = digOn(book, NOW + 120 * MIN, alone);
    expect(total(end.n)).toBe(oreIn(DAY));
    for (const ore of ['iron', 'silica'] as const) {
      expect(Object.values(end.robots).reduce((n, r) => n + r.got[ore], 0)).toBe(oreIn(DAY, ore));
    }
  });

  it('goes after one ore if it is told to', () => {
    const book = write(null, NOW, new Map([['a', 'silica'], ['b', 'iron']]));
    const { robots } = digOn(book, NOW + 200 * MIN, alone).book;
    expect([robots.a.got, robots.b.got]).toEqual([{ iron: 0, silica: HOPPER_LIMIT }, { iron: HOPPER_LIMIT, silica: 0 }]);
  });

  it('waits for the next rocks when these are dug out, and starts on them at once', () => {
    // Five on silica want more of it than there is in a day.
    const five = [...'abcde'];
    const book = write(null, NOW, new Map(five.map((d) => [d, 'silica'])));
    const held = (b: DigBook) => five.reduce((n, d) => n + got(b, d), 0);
    const day = oreIn(DAY, 'silica');
    expect(day).toBeLessThan(five.length * HOPPER_LIMIT);
    const evening = digOn(book, NOW + 11 * 60 * MIN, alone);
    expect([held(evening.book), total(evening.book.n), evening.next]).toEqual([day, day, (DAY + 1) * RING_DAY_MS]);
    // Those who were left with a unit all but loose have it at midnight.
    const night = digOn(book, (DAY + 1) * RING_DAY_MS + 3 * MIN, alone).book;
    expect(total(night.n)).toBeGreaterThanOrEqual(3 * five.length);
    expect(total(night.n)).toBeLessThanOrEqual(4 * five.length);
    expect(held(night)).toBe(day + total(night.n));
    expect(held(digOn(book, NOW + 2 * RING_DAY_MS, alone).book)).toBe(five.length * HOPPER_LIMIT);
  });

  it('goes on with the new rocks at midnight', () => {
    const start = (DAY + 1) * RING_DAY_MS - 10.5 * MIN;
    const book = write(null, start, crewOf('a'));
    const midnight = digOn(book, (DAY + 1) * RING_DAY_MS, alone).book;
    expect([got(midnight, 'a'), midnight.n, midnight.robots.a.part]).toEqual([10, {}, MIN / 2]);
    const after = digOn(book, start + 20 * MIN, alone).book;
    expect([got(after, 'a'), total(after.n)]).toEqual([20, 10]);
  });

  it('is worked out at once, however long ago the book is from, and whatever is said to be owed', () => {
    const book = { ...write(null, NOW, crewOf(...'abcdefghijklmnop')), at: 0 };
    const started = performance.now();
    const { book: b } = digOn(book, NOW, alone);
    expect([...'abcdefghijklmnop'].every((d) => got(b, d) === HOPPER_LIMIT)).toBe(true);
    expect([b.at, b.n]).toEqual([NOW, {}]);
    const never = { ...alone, taken: () => ({ iron: 1_000_000, silica: 1_000_000 }) };
    expect(digOn(book, NOW, never).book.at).toBe(NOW);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('the book', () => {
  /** The same crew and ship over a day and a half, with some cut by hand. */
  const cases = Array.from({ length: 12 }, (_, i) => {
    const draw = draws(i + 1);
    const crew: DigCrew = new Map(Array.from({ length: 1 + Math.floor(draw() * 7) }, (__, k) =>
      [`dock-${k}`, ([undefined, 'iron', 'silica'] as const)[Math.floor(draw() * 3)]]));
    const byHand = new Map(seams.map((s) => [s.id, Math.floor(draw() * draw() * (s.units + 1))]));
    const start = (DAY + 1) * RING_DAY_MS - Math.floor(draw() * 90 * MIN);
    return { i, draw, crew, world: { taken: noOre, byHand: (day: number) => (day === DAY ? byHand : new Map()) }, start };
  });

  it.each(cases)('says the same however often it is brought up to date ($i)', ({ draw, crew, world, start }) => {
    const book = write(null, start, crew, {}, world);
    let often = book;
    let at = start;
    while (at < start + 150 * MIN) {
      at += Math.floor(draw() * 7 * MIN);
      often = write(often, at, crew, {}, world);
      expect(digOn(often, at, world)).toEqual({ ...digOn(book, at, world), filled: new Map() });
    }
  });

  it.each(cases)('keeps what was dug when more is cut by hand ($i)', ({ draw, crew, world, start }) => {
    const book = write(null, start, crew, {}, world);
    let byHand = new Map(world.byHand(DAY));
    for (let at = start + 1; at < (DAY + 1) * RING_DAY_MS; at += 3 * MIN) {
      const now = { ...world, byHand: () => byHand };
      const before = digOn(book, at, now).book;
      const more = new Map(byHand);
      for (const s of seams) {
        const left = s.units - (byHand.get(s.id) ?? 0) - (before.n[s.id] ?? 0);
        if (left > 0 && draw() < 0.1) more.set(s.id, (more.get(s.id) ?? 0) + Math.ceil(draw() * left));
      }
      const after = digOn(book, at, { ...world, byHand: () => more }).book;
      const hoppers = (b: DigBook) => Object.values(b.robots).map((r) => r.got);
      expect([hoppers(after), after.n]).toEqual([hoppers(before), before.n]);
      byHand = more;
    }
  });

  it('is old when a robot joins, leaves or changes its ore, the ship comes or goes, or new rocks are up', () => {
    const crew = crewOf('a', 'b');
    const book = write(null, NOW, crew);
    expect(bookIsOld(null, new Map(), {}, NOW)).toBe(false);
    expect(bookIsOld(null, crew, null, NOW)).toBe(true);
    expect(bookIsOld(book, crew, {}, NOW + 60 * MIN)).toBe(false);
    expect(bookIsOld(book, crewOf('a'), {}, NOW)).toBe(true);
    expect(bookIsOld(book, crewOf('a', 'c'), {}, NOW)).toBe(true);
    expect(bookIsOld(book, new Map([['a', undefined], ['b', 'iron']]), {}, NOW)).toBe(true);
    expect(bookIsOld(book, crew, null, NOW)).toBe(true);
    expect(bookIsOld(book, crew, { until: NOW }, NOW)).toBe(true);
    expect(bookIsOld(book, crew, {}, NOW + 13 * 60 * MIN)).toBe(true);
    // Not told whether the ship is there, and with nobody digging: let it be.
    expect(bookIsOld(book, crew, undefined, NOW)).toBe(false);
    const idle = write(book, NOW, new Map());
    expect(bookIsOld(idle, new Map(), null, NOW + 13 * 60 * MIN)).toBe(false);
  });
});

describe('the ship', () => {
  it('is dug from as it lands, though the book is written on the way there', () => {
    const lands = NOW + 90_000;
    const book = write(null, NOW, crewOf('a'), { from: lands });
    expect(book.at).toBe(lands);
    expect(got(digOn(book, NOW + 60_000, alone).book, 'a')).toBe(0);
    expect(got(digOn(book, lands + 2 * MIN, alone).book, 'a')).toBe(2);
    // On the way a robot more is sent out: both start as it lands.
    const both = write(book, NOW + 30_000, crewOf('a', 'b'), { from: lands });
    const { robots } = digOn(both, lands + 2 * MIN, alone).book;
    expect([oreTotal(robots.a.got), oreTotal(robots.b.got)]).toEqual([2, 2]);
  });

  it('was dug from since it landed, if nobody was aboard to write that down', () => {
    const home = write(null, NOW - 30 * MIN, crewOf('a'), null);
    expect(home.here).toBe(false);
    const book = write(home, NOW, crewOf('a'), { from: NOW - 20 * MIN });
    expect(got(digOn(book, NOW, alone).book, 'a')).toBe(20);
    // Landed, with no word of when: from now on.
    expect(got(digOn(write(home, NOW, crewOf('a'), {}), NOW, alone).book, 'a')).toBe(0);
  });

  it('takes the robots home with what they had as it left', () => {
    const book = write(null, NOW, crewOf('a'));
    const home = write(book, NOW + 30 * MIN, crewOf('a'), { until: NOW + 10 * MIN });
    expect([home.here, got(home, 'a'), home.robots.a.works]).toEqual([false, 10, true]);
    const later = digOn(home, NOW + 600 * MIN, alone);
    expect([got(later.book, 'a'), later.next]).toEqual([10, Infinity]);
    // Back the same day: the hopper and the rocks are as they were.
    const back = write(home, NOW + 60 * MIN, crewOf('a'));
    expect([back.n, got(back, 'a')]).toEqual([home.n, 10]);
    expect(total(digOn(back, NOW + 65 * MIN, alone).book.n)).toBe(15);
    // Another day: other rocks.
    expect(write(home, NOW + RING_DAY_MS, crewOf('a')).n).toEqual({});
  });

  it('is where the book says for a game that cannot tell', () => {
    const book = write(null, NOW, crewOf('a'));
    const on = write(book, NOW + 5 * MIN, crewOf('a', 'b'), 'unsure');
    expect([on.here, got(on, 'a')]).toEqual([true, 5]);
    expect(write(write(book, NOW, crewOf('a'), null), NOW, crewOf('a', 'b'), 'unsure').here).toBe(false);
    expect(write(null, NOW, crewOf('a'), 'unsure').here).toBe(false);
  });
});

describe('the crew', () => {
  it('keeps its hoppers: a robot that stops goes on later where it was', () => {
    const book = write(null, NOW, crewOf('a', 'b'));
    const stopped = write(book, NOW + 3.5 * MIN, crewOf('b'));
    expect([got(stopped, 'a'), stopped.robots.a.works, stopped.robots.a.at]).toEqual([3, false, undefined]);
    const idle = digOn(stopped, NOW + 20 * MIN, alone).book;
    expect([got(idle, 'a'), got(idle, 'b')]).toEqual([3, 20]);
    const on = write(stopped, NOW + 20 * MIN, crewOf('a', 'b'));
    expect(on.robots.a.hopper).toBe(book.robots.a.hopper);
    expect(got(digOn(on, NOW + 20.5 * MIN, alone).book, 'a')).toBe(4);
  });

  it('leaves the seam it is at when it is told to dig another ore', () => {
    const book = write(null, NOW, new Map([['a', 'iron']]));
    const at = digOn(book, NOW + MIN, alone).book.robots.a.at!;
    const same = write(book, NOW + MIN, new Map([['a', 'iron']]));
    expect(same.robots.a.at).toBe(at);
    const other = write(book, NOW + MIN, new Map([['a', 'silica']]));
    expect(digOn(other, NOW + 3 * MIN, alone).book.robots.a.got).toEqual({ iron: 1, silica: 2 });
  });

  it('is forgotten with its dock, once its hopper is empty', () => {
    const book = write(null, NOW, crewOf('a', 'b'));
    const gone = write(book, NOW + 5 * MIN, new Map(), {}, alone, () => false);
    expect(Object.keys(gone.robots)).toEqual(['a', 'b']);
    const emptied: DigWorld = { ...alone, taken: (h) => (h === gone.robots.a.hopper ? gone.robots.a.got : noOre()) };
    expect(Object.keys(write(gone, NOW + 6 * MIN, new Map(), {}, emptied, () => false).robots)).toEqual(['b']);
    expect(Object.keys(write(gone, NOW + 6 * MIN, new Map(), {}, emptied, () => true).robots)).toEqual(['a', 'b']);
  });
});

describe('a hopper', () => {
  const full = write(null, NOW, new Map([['a', 'iron']]));
  const taken = (iron: number): DigWorld => ({ ...alone, taken: (): OreCount => ({ iron, silica: 0 }) });

  it('is dug full again from when it was emptied', () => {
    const at = NOW + 90 * MIN;
    const book = write(full, at, new Map([['a', 'iron']]));
    expect(inHopper(book.robots.a, noOre())).toEqual({ iron: HOPPER_LIMIT, silica: 0 });
    const on = digOn(book, at + 5 * MIN, taken(HOPPER_LIMIT)).book;
    expect(inHopper(on.robots.a, { iron: HOPPER_LIMIT, silica: 0 })).toEqual({ iron: 5, silica: 0 });
  });

  it('makes up for what two players took out of it at the same moment', () => {
    const book = write(full, NOW + 90 * MIN, new Map([['a', 'iron']]));
    const twice = { iron: 2 * HOPPER_LIMIT, silica: 0 };
    expect(inHopper(book.robots.a, twice)).toEqual(noOre());
    const on = digOn(book, NOW + 150 * MIN, taken(twice.iron)).book;
    expect(inHopper(on.robots.a, twice)).toEqual({ iron: 10, silica: 0 });
  });
});

describe('what others wrote', () => {
  const book = digOn(write(null, NOW, new Map([['a', 'iron'], ['b', undefined]])), NOW + 5 * MIN, alone).book;

  it('is read as it was written', () => {
    expect(asDigBook(JSON.parse(JSON.stringify(book)))).toEqual(book);
  });

  it('is nothing if it is no book', () => {
    for (const no of [null, 3, 'x', {}, { ...book, v: 2 }, { ...book, at: 'now' }, { ...book, at: NaN }, { ...book, at: -1 }, { ...book, here: 1 }, { ...book, n: 3 },
      { ...book, robots: null }]) expect(asDigBook(no)).toBeNull();
  });

  it('has every hopper that is in it, and no more robots at work than ever are', () => {
    const { a } = book.robots;
    const robots = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`d${i}`, { ...a, works: i % 2 === 0 }]));
    const read = Object.values(asDigBook({ ...book, robots })!.robots);
    expect([read.length, read.filter((r) => r.works).length]).toEqual([400, MAX_DIGGERS]);
    expect(read.every((r) => oreTotal(r.got) === 5)).toBe(true);
  });

  it('adds up to whole minutes, though its times are not whole', () => {
    for (const part of [0.1, 0.3, 59_999.999_99]) {
      const read = asDigBook({ ...book, at: NOW + 0.7, robots: { a: { ...book.robots.a, part } } })!;
      expect(got(digOn(read, NOW + 10 * MIN, alone).book, 'a')).toBe(15);
    }
  });

  it('loses only the parts that make no sense', () => {
    const { a, b } = book.robots;
    const read = asDigBook({
      ...book,
      n: { ...book.n, '3:x': 4, '9:9': -1, '1:1': 'lots' },
      robots: {
        a, b, c: { ...a, part: 1e9 }, d: { ...a, hopper: 'no spaces' }, e: { ...a, works: 'yes' }, f: 7, g: { ...a, got: 5 },
        h: { ...a, ore: 'gold', at: 'home' },
      },
    })!;
    expect(read.n).toEqual(book.n);
    expect(Object.keys(read.robots)).toEqual(['a', 'b', 'h']);
    expect([read.robots.h.ore, read.robots.h.at]).toEqual([undefined, undefined]);
  });

  it('keeps an ore it does not know in the hopper, for the game that does', () => {
    const later = asOreCount({ iron: 3, copper: 9, silica: -2, 'no way': 4 })!;
    expect(later).toEqual({ iron: 3, silica: 0, copper: 9 });
    const with9: DigBook = { ...book, robots: { a: { ...book.robots.a, got: later } } };
    expect(digOn(with9, NOW + 7 * MIN, alone).book.robots.a.got).toMatchObject({ copper: 9 });
  });
});

describe('what games wrote that had not heard of each other', () => {
  const start = write(null, NOW, new Map([['a', 'iron']]));
  /** All the ore that came out of each hopper. */
  const taken = (by: Record<string, number>): DigWorld => ({ ...alone, taken: (hopper) => ({ iron: by[hopper] ?? 0, silica: 0 }) });

  it('is one book, as of the latest', () => {
    expect(mergeBooks([], alone)).toBeNull();
    expect(mergeBooks([start], alone)).toEqual(start);
    const one = write(start, NOW + 10 * MIN, new Map([['a', 'iron'], ['b', 'silica']]));
    const two = write(start, NOW + 30 * MIN, new Map([['a', 'iron'], ['c', undefined]]));
    const both = mergeBooks([two, one], alone)!;
    expect([both.at, Object.keys(both.robots)]).toEqual([two.at, ['a', 'c', 'b']]);
    // The robot that only the first knew of has dug on, in the hopper it had.
    expect(both.robots.b).toMatchObject({ hopper: one.robots.b.hopper, got: { iron: 0, silica: 20 }, works: true });
    expect([both.robots.a, both.robots.c]).toEqual([two.robots.a, two.robots.c]);
    // What it took of the rocks is gone from them.
    expect(total(both.n)).toBe(50);
    expect(mergeBooks([both, two, one], alone)).toEqual(both);
  });

  it('has what came in since a hopper was emptied, that the other took for full', () => {
    const { hopper } = start.robots.a;
    const emptied = write(start, NOW + 90 * MIN, new Map([['a', 'iron']]));
    const still = write(start, NOW + 100 * MIN, new Map([['a', 'iron'], ['b', undefined]]));
    const { robots } = mergeBooks([still, emptied], taken({ [hopper]: HOPPER_LIMIT }))!;
    expect(robots.a).toMatchObject({ hopper, got: { iron: HOPPER_LIMIT + 10, silica: 0 } });
  });

  it('counts all that was dug towards what two players took out of one hopper', () => {
    const { hopper } = start.robots.a;
    const iron: DigCrew = new Map([['a', 'iron']]);
    const one = write(start, NOW + 90 * MIN + 57_000, iron);
    const two = write(write(start, NOW + 92 * MIN + 54_000, iron), NOW + 95 * MIN, iron, {}, taken({ [hopper]: HOPPER_LIMIT }));
    const both = taken({ [hopper]: 2 * HOPPER_LIMIT });
    // Neither has anything in it. The first was at work two minutes longer.
    expect(two.robots.a).toMatchObject({ got: { iron: HOPPER_LIMIT + 2 }, part: 6_000 });
    expect(mergeBooks([two, one], both)!.robots.a).toMatchObject({ got: { iron: HOPPER_LIMIT + 4 }, part: 3_000 });
  });

  it('goes on with the fuller of two hoppers for one dock', () => {
    const [one, two] = [NOW, NOW + 4 * MIN].map((at) => write(null, at, new Map([['d', 'iron']])));
    const later = { ...two, ...digOn(two, NOW + 10 * MIN, alone).book };
    const hopperOf = (world: DigWorld) => mergeBooks([later, one], world)!.robots.d.hopper;
    expect(hopperOf(alone)).toBe(one.robots.d.hopper);
    expect(hopperOf(taken({ [one.robots.d.hopper]: 9 }))).toBe(two.robots.d.hopper);
  });

  it('is dug until the ship left, and is of that day', () => {
    const home = write(start, NOW + 25 * MIN, new Map([['a', 'iron']]), { until: NOW + 20 * MIN });
    expect(home.at).toBe(NOW + 20 * MIN);
    // Under way, the time it is as of stays the same.
    const later = write(home, NOW + 80 * MIN, new Map([['a', 'iron'], ['c', undefined]]), null);
    expect([later.at, later.n]).toEqual([home.at, home.n]);
    const before = write(start, NOW + 5 * MIN, new Map([['a', 'iron'], ['b', 'silica']]));
    const { robots, here } = mergeBooks([later, before], alone)!;
    expect([here, robots.a.got, robots.b.got]).toEqual([false, { iron: 20, silica: 0 }, { iron: 0, silica: 15 }]);
    // Of another day's rocks nothing is gone yet.
    const next = write(home, NOW + RING_DAY_MS, new Map([['a', 'iron']]));
    expect(mergeBooks([next, home], alone)!.n).toEqual({});
  });
});
