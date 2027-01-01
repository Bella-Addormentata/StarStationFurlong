// robotDig.ts tests: what the robots have dug by any moment, that it comes out
// the same however often it is written down, and what the ship, the crew and
// the players' own cutting do to it.

import { describe, expect, it } from 'vitest';
import { ORES, asOreCount, moreOre, noOre, oreOf, oreTotal } from './ore';
import type { DugKind, OreCount, OreKind } from './ore';
import { CO2_ICE_DAY, ROCK_DAY_MS, rockDay, seamsOfDay } from './oreRocks';
import {
  HOPPER_LIMIT, MAX_DIGGERS, UNIT_MS, asDigBook, bookAt, bookIsOld, digBookRecord, digOn, doingOf, inHopper, loadLimit, loadOf, mergeBooks, siteOf,
} from './robotDig';
import type { DigBook, DigCrew, DigRun, DigWorld, ShipNow, ShipStay } from './robotDig';

const DAY = 20_820;
/** Noon, so that a while passes before new rocks come. */
const NOW = DAY * ROCK_DAY_MS + ROCK_DAY_MS / 2;
const MIN = 60_000;
const seams = seamsOfDay(DAY, 'ring').filter((s) => s.ore !== 'ice');
/** All the ore there is, or all of one: ice is dug only when asked for. */
const oreIn = (day: number, ore?: OreKind): number =>
  seamsOfDay(day, 'ring').filter((s) => (ore ? s.ore === ore : s.ore !== 'ice')).reduce((n, s) => n + s.units, 0);

/** Nothing cut by hand, nothing taken out. */
const alone: DigWorld = { taken: noOre, byHand: () => new Map() };
const crewOf = (...docks: string[]): DigCrew => new Map(docks.map((d) => [d, undefined]));
/** Those that dig iron. */
const ironOf = (...docks: string[]): DigCrew => new Map(docks.map((d) => [d, 'iron']));
/** Where a test has the ship: at the Silent Ring, unless it says the moon. */
type Where = Partial<NonNullable<ShipStay>> | null;
const stayOf = (where: Where): ShipStay => where && { site: 'ring', ...where };
/** The rest of the ship: it has all its docks, more floor than there is ore, and
 *  nothing in crates. */
const VAST = { tiles: 1000, cargo: 0, hasDock: () => true };
const write = (book: DigBook | null, now: number, crew: DigCrew, where: Where = {}, world = alone, ship: Partial<ShipNow> = {}): DigBook =>
  bookAt(book, now, { ...VAST, crew, stay: stayOf(where), world, name: () => 'ship1', ...ship });
const isOld = (book: DigBook | null, crew: DigCrew, where: Where, now: number, ship: Partial<ShipNow> = {}): boolean =>
  bookIsOld(book, { ...VAST, crew, stay: stayOf(where), ...ship }, now);
/** For a game that can't tell whether the ship is there still. */
const UNSURE: Where = { unsure: true };
/** So much iron has come out of the hoppers by now. */
const taken = (by: Record<string, number>): DigWorld => ({ ...alone, taken: (dock) => oreOf({ iron: by[dock] ?? 0 }) });
/** The book as it is written when a hopper is emptied. */
const takes = (book: DigBook, now: number, crew: DigCrew, by: Record<string, number>): DigBook => write(book, now, crew, {}, taken(by));
const got = (book: DigBook, dock: string): number => oreTotal(book.robots[dock].got);
const total = (n: Readonly<Record<string, number>>): number => Object.values(n).reduce((a, b) => a + b, 0);
/** What all of them took of the day's rocks by then. */
const dug = (book: DigBook, at = book.at) => digOn(book, at, alone).dug;
/** What the robot of a dock is at then. */
const doingAt = (book: DigBook, dock: string, at = book.at) => doingOf(digOn(book, at, alone), dock, at);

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
    const { book: later, filled, digging, dug: gone } = digOn(book, NOW + 300 * MIN, alone);
    expect(got(later, 'a')).toBe(HOPPER_LIMIT);
    expect(filled.get('a')).toBe(NOW + HOPPER_LIMIT * MIN);
    expect([digging.size, later.robots.a.at]).toEqual([0, undefined]);
    expect([total(gone), later.robots.a.n]).toEqual([HOPPER_LIMIT, gone]);
  });

  it('finishes a seam before it moves on, on the same rock while it can', () => {
    const book = write(null, NOW, crewOf('a'));
    const at: string[] = [];
    for (let m = 0; m < HOPPER_LIMIT; m++) {
      const seam = digOn(book, NOW + m * MIN, alone).digging.get('a')!;
      if (at[at.length - 1] !== seam) at.push(seam);
    }
    expect(new Set(at).size).toBe(at.length);
    const units = (id: string) => seams.find((s) => s.id === id)!.units;
    expect(units(at[0])).toBe(Math.max(...seams.map((s) => s.units)));
    // A rock has five seams: with fifty units to dig it is done with one rock
    // at least before it goes to another.
    expect(new Set(at.slice(0, 5).map((id) => id.split(':')[0])).size).toBe(1);
    for (const id of at.slice(0, -1)) expect(dug(book, NOW + HOPPER_LIMIT * MIN)[id]).toBe(units(id));
  });

  it('is at a seam of its own while there are enough, and takes no more than there is', () => {
    const crew = crewOf(...'abcdefgh');
    const book = write(null, NOW, crew);
    for (let m = 0; m <= 60; m += 5) {
      const { book: b, digging, dug: gone } = digOn(book, NOW + m * MIN + 1, alone);
      const at = [...digging.values()];
      const left = seams.filter((s) => s.units > (gone[s.id] ?? 0));
      expect(new Set(at).size).toBe(Math.min(at.length, left.length));
      for (const s of seams) expect(gone[s.id] ?? 0).toBeLessThanOrEqual(s.units);
      // Each has what it took.
      for (const r of Object.values(b.robots)) expect(total(r.n)).toBe(oreTotal(r.got));
    }
    // Eight hoppers hold more than the day has: all of it is in them.
    const { book: end, dug: all } = digOn(book, NOW + 120 * MIN, alone);
    expect(total(all)).toBe(oreIn(DAY));
    for (const { kind: ore } of ORES) {
      expect(Object.values(end.robots).reduce((n, r) => n + r.got[ore], 0)).toBe(ore === 'ice' ? 0 : oreIn(DAY, ore));
    }
  });

  it('digs ice when it is told to, and nothing else then', () => {
    const { book: end, dug: all } = digOn(write(null, NOW, new Map([['a', 'ice'], ['b', 'ice']])), NOW + 120 * MIN, alone);
    expect(oreIn(DAY, 'ice')).toBeLessThan(2 * HOPPER_LIMIT);
    expect(total(all)).toBe(oreIn(DAY, 'ice'));
    expect(end.robots.a.got).toEqual(oreOf({ ice: end.robots.a.got.ice }));
    expect(end.robots.a.got.ice).toBeGreaterThan(0);
  });

  it('🌫️ leaves CO₂ ice as well, until it is told to dig that', () => {
    const noon = (CO2_ICE_DAY + 0.5) * ROCK_DAY_MS;
    const dug = (ore?: DugKind): OreCount => {
      const { robots } = digOn(write(null, noon, new Map([...'abcdefgh'].map((dock) => [dock, ore]))), noon + 120 * MIN, alone).book;
      return Object.values(robots).reduce((sum, { got }) => moreOre(sum, got), noOre());
    };
    const all = dug();
    expect([all.ice, all.dryice, all.iron]).toEqual([0, 0, oreIn(CO2_ICE_DAY, 'iron')]);
    expect(dug('dryice')).toEqual(oreOf({ dryice: oreIn(CO2_ICE_DAY, 'dryice') }));
  });

  it('is seen at the seam that its next unit comes from', () => {
    // They start a quarter of a minute after each other.
    let book: DigBook | null = null;
    [...'abcd'].forEach((_, i, all) => { book = write(book, NOW + i * MIN / 4, crewOf(...all.slice(0, i + 1))); });
    let units = 0;
    for (let after = digOn(book!, NOW + MIN - 1, alone); after.digging.size > 0; units++) {
      const before = digOn(book!, after.next - 1, alone);
      after = digOn(book!, after.next, alone);
      const [dock] = [...'abcd'].filter((d) => got(after.book, d) > got(before.book, d));
      const seam = before.digging.get(dock)!;
      expect(after.dug).toEqual({ ...before.dug, [seam]: (before.dug[seam] ?? 0) + 1 });
    }
    expect(units).toBe(4 * HOPPER_LIMIT);
  });

  it('goes after one ore if it is told to', () => {
    const book = write(null, NOW, new Map([['a', 'silica'], ['b', 'iron']]));
    const { robots } = digOn(book, NOW + 200 * MIN, alone).book;
    expect([robots.a.got, robots.b.got]).toEqual([oreOf({ silica: HOPPER_LIMIT }), oreOf({ iron: HOPPER_LIMIT })]);
  });

  it('waits for the next rocks when these are dug out, and starts on them at once', () => {
    // Five on silica want more of it than there is in a day.
    const five = [...'abcde'];
    const book = write(null, NOW, new Map(five.map((d) => [d, 'silica'])));
    const held = (b: DigBook) => five.reduce((n, d) => n + got(b, d), 0);
    const day = oreIn(DAY, 'silica');
    expect(day).toBeLessThan(five.length * HOPPER_LIMIT);
    const evening = digOn(book, NOW + 11 * 60 * MIN, alone);
    expect([held(evening.book), total(evening.dug), evening.next]).toEqual([day, day, (DAY + 1) * ROCK_DAY_MS]);
    // Those who were left with a unit all but loose have it at midnight.
    const night = digOn(book, (DAY + 1) * ROCK_DAY_MS + 3 * MIN, alone);
    expect(total(night.dug)).toBeGreaterThanOrEqual(3 * five.length);
    expect(total(night.dug)).toBeLessThanOrEqual(4 * five.length);
    expect(held(night.book)).toBe(day + total(night.dug));
    expect(held(digOn(book, NOW + 3 * ROCK_DAY_MS, alone).book)).toBe(five.length * HOPPER_LIMIT);
  });

  it('waits for the first day that has its ore', () => {
    // The rocks have copper in them from the 25th of December 2026 on.
    const christmas = Date.UTC(2026, 11, 25);
    const book = write(null, christmas - 3 * 60 * MIN, new Map([['a', 'copper']]));
    expect(doingAt(book, 'a', christmas - MIN)).toBe('bare');
    expect(digOn(book, christmas + 10 * MIN, alone).book.robots.a.got).toEqual(oreOf({ copper: 10 }));
  });

  it('goes on with the new rocks at midnight', () => {
    const start = (DAY + 1) * ROCK_DAY_MS - 10.5 * MIN;
    // One that has stopped by then took of the old ones too.
    const book = write(write(null, start - 5 * MIN, crewOf('b')), start, crewOf('a'));
    const before = digOn(book, start + 10 * MIN, alone);
    expect([total(before.dug), total(before.book.robots.b.n)]).toEqual([15, 5]);
    const midnight = digOn(book, (DAY + 1) * ROCK_DAY_MS, alone);
    expect([got(midnight.book, 'a'), midnight.dug, midnight.book.robots.a.part]).toEqual([10, {}, MIN / 2]);
    const after = digOn(book, start + 20 * MIN, alone);
    expect([got(after.book, 'a'), total(after.dug), after.book.robots.b.n]).toEqual([20, 10, {}]);
  });

  it('finds what the players cut gone, on each of the days since the book', () => {
    // They leave a unit of silica on the first day, two on the next, and so on.
    const byHand = (day: number) => {
      const [first, ...others] = seamsOfDay(day, 'ring').filter((s) => s.ore === 'silica');
      return new Map([[first.id, first.units - (day - DAY + 1)], ...others.map((s): [string, number] => [s.id, s.units])]);
    };
    const book = write(null, NOW, new Map([['a', 'silica'], ['b', 'silica']]));
    const held = [0.4, 1, 2, 3].map((days) => digOn(book, NOW + days * ROCK_DAY_MS, { byHand }).book);
    expect(held.map((b) => got(b, 'a') + got(b, 'b'))).toEqual([1, 3, 6, 10]);
  });

  it('is worked out at once, however long ago the book is from, and whatever is said to be owed', () => {
    const book = { ...write(null, NOW, crewOf(...'abcdefghijklmnop')), at: 0 };
    const started = performance.now();
    const { book: b, dug: gone } = digOn(book, NOW, alone);
    expect([...'abcdefghijklmnop'].every((d) => got(b, d) === HOPPER_LIMIT)).toBe(true);
    expect([b.at, gone]).toEqual([NOW, {}]);
    const never = mergeBooks([book], { ...alone, taken: () => oreOf({ iron: 1_000_000, silica: 1_000_000 }) })!;
    expect(digOn(never, NOW, alone).book.at).toBe(NOW);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('the book', () => {
  /** The same crew and ship over a day and a half, with some cut by hand. Every
   *  other ship is full before long. */
  const cases = Array.from({ length: 12 }, (_, i) => {
    const draw = draws(i + 1);
    const crew: DigCrew = new Map(Array.from({ length: 1 + Math.floor(draw() * 7) }, (__, k) =>
      [`dock-${k}`, ([undefined, 'iron', 'silica'] as const)[Math.floor(draw() * 3)]]));
    const byHand = new Map(seams.map((s) => [s.id, Math.floor(draw() * draw() * (s.units + 1))]));
    const start = (DAY + 1) * ROCK_DAY_MS - Math.floor(draw() * 90 * MIN);
    const tiles = i % 2 ? 1 + Math.floor(draw() * 8) : VAST.tiles;
    return { i, draw, crew, world: { taken: noOre, byHand: (day: number) => (day === DAY ? byHand : new Map()) }, start, ship: { tiles } };
  });

  it.each(cases)('says the same however often it is brought up to date ($i)', ({ draw, crew, world, start, ship }) => {
    const book = write(null, start, crew, {}, world, ship);
    let often = book;
    let at = start;
    while (at < start + 150 * MIN) {
      at += Math.floor(draw() * 7 * MIN);
      often = write(often, at, crew, {}, world, ship);
      expect(digOn(often, at, world)).toEqual({ ...digOn(book, at, world), filled: new Map(), laden: undefined, last: undefined });
    }
  });

  it.each(cases)('keeps what was dug when more is cut by hand ($i)', ({ draw, crew, world, start, ship }) => {
    const book = write(null, start, crew, {}, world, ship);
    const cut = new Map([DAY, DAY + 1].map((day) => [day, new Map(world.byHand(day))]));
    const run = (at: number) => digOn(book, at, { byHand: (day) => cut.get(day)! });
    const kept = ({ book: { robots }, dug: gone }: DigRun) => [Object.values(robots).map(({ got: all, n }) => [all, n]), gone];
    for (let at = start + 1; at < start + 150 * MIN; at += 3 * MIN) {
      const before = run(at);
      const day = rockDay(at);
      const byHand = cut.get(day)!;
      for (const s of seamsOfDay(day, 'ring')) {
        const left = s.units - (byHand.get(s.id) ?? 0) - (before.dug[s.id] ?? 0);
        // Some of it, or all there is.
        if (left > 0 && draw() < 0.1) byHand.set(s.id, (byHand.get(s.id) ?? 0) + Math.ceil(Math.min(1, draw() * 2) * left));
      }
      expect(kept(run(at))).toEqual(kept(before));
    }
  });

  it('is old when a robot joins, leaves or changes its ore, the ship comes or goes, or new rocks are up', () => {
    const crew = crewOf('a', 'b');
    const book = write(null, NOW, crew);
    expect(isOld(null, new Map(), {}, NOW)).toBe(false);
    expect(isOld(null, crew, null, NOW)).toBe(true);
    expect(isOld(book, crew, {}, NOW + 60 * MIN)).toBe(false);
    expect(isOld(book, crewOf('a'), {}, NOW)).toBe(true);
    expect(isOld(book, crewOf('a', 'c'), {}, NOW)).toBe(true);
    expect(isOld(book, new Map([['a', undefined], ['b', 'iron']]), {}, NOW)).toBe(true);
    expect(isOld(book, crew, null, NOW)).toBe(true);
    expect(isOld(book, crew, { until: NOW }, NOW)).toBe(true);
    expect(isOld(book, crew, {}, NOW + 13 * 60 * MIN)).toBe(true);
    // The ship is longer now, or has more in its crates, or less; or a dock is not
    // aboard, or back.
    expect(isOld(book, crew, {}, NOW, { tiles: 4 })).toBe(true);
    const stocked = write(book, NOW, crew, {}, alone, { cargo: 7 });
    expect([isOld(book, crew, {}, NOW, { cargo: 7 }), isOld(stocked, crew, {}, NOW, { cargo: 7 }), isOld(stocked, crew, {}, NOW)]).toEqual([true, false, true]);
    // 🛢️ Or in its gas cans.
    const canned = write(book, NOW, crew, {}, alone, { cans: 7 });
    expect([isOld(book, crew, {}, NOW, { cans: 7 }), isOld(canned, crew, {}, NOW, { cans: 7 }), isOld(canned, crew, {}, NOW)]).toEqual([true, false, true]);
    const without = { hasDock: (dock: string) => dock !== 'b' };
    const left = write(book, NOW, crewOf('a'), {}, alone, without);
    expect([isOld(left, crewOf('a'), {}, NOW, without), isOld(left, crewOf('a'), {}, NOW)]).toEqual([false, true]);
    expect(isOld(write(book, NOW, crewOf('a')), crewOf('a'), {}, NOW, without)).toBe(true);
    // Not told whether the ship is there, and with nobody digging: let it be.
    expect(isOld(book, crew, UNSURE, NOW)).toBe(false);
    const idle = write(book, NOW, new Map());
    expect(isOld(idle, new Map(), null, NOW + 13 * 60 * MIN)).toBe(false);
    // Nor is a new day of note to a ship that is somewhere else.
    expect(isOld(write(book, NOW, crew, null), crew, null, NOW + 13 * 60 * MIN)).toBe(false);
  });
});

describe('what the ship can carry', () => {
  /** One of 12 × 12 m. */
  const SHIP = { tiles: 4 };
  const on = (crew: DigCrew, ship: Partial<ShipNow> = SHIP): DigBook => write(null, NOW, crew, {}, alone, ship);
  const doing = (book: DigBook) => Object.keys(book.robots).sort().map((dock) => doingAt(book, dock));
  /** All that these had in their hoppers has come out of them. */
  const emptied = (book: DigBook, ...docks: string[]): DigWorld => ({ ...alone, taken: (d) => (docks.includes(d) ? book.robots[d].got : noOre()) });

  it('goes by its floor', () => {
    expect([1, 2, 4, 25].map(loadLimit)).toEqual([25, 50, 100, 625]);
  });

  it('is what all its hoppers have in them when the robots stop', () => {
    const book = on(crewOf(...'abcd'));
    const before = digOn(book, NOW + 25 * MIN - 1, alone);
    expect([loadOf(before.book), before.laden, doing(before.book)]).toEqual([96, undefined, Array(4).fill('digging')]);
    const full = digOn(book, NOW + 25 * MIN, alone);
    expect([loadOf(full.book), full.laden, doing(full.book)]).toEqual([100, NOW + 25 * MIN, Array(4).fill('laden')]);
    expect([full.filled.size, full.next, total(full.dug)]).toEqual([0, (DAY + 1) * ROCK_DAY_MS, 100]);
    const later = digOn(book, NOW + 5 * ROCK_DAY_MS, alone);
    expect([loadOf(later.book), later.laden, later.dug]).toEqual([100, NOW + 25 * MIN, {}]);
  });

  it('leaves a robot alone to fill its hopper', () => {
    const { book, laden } = digOn(on(crewOf('a')), NOW + 90 * MIN, alone);
    expect([loadOf(book), laden, doing(book)]).toEqual([HOPPER_LIMIT, undefined, ['full']]);
  });

  it('has the robots that were too late with a unit bring it in as soon as there is room', () => {
    const three = crewOf(...'abc');
    const all = (book: DigBook) => [...'abc'].map((d) => got(book, d));
    const full = digOn(on(three), NOW + 40 * MIN, alone).book;
    expect(all(full)).toEqual([34, 33, 33]);
    const book = write(full, NOW + 40 * MIN, three, {}, emptied(full, 'a'), SHIP);
    const later = (ms: number) => digOn(book, NOW + 40 * MIN + ms, alone).book;
    expect([all(later(1)), all(later(MIN))]).toEqual([[34, 34, 34], [35, 35, 35]]);
    expect(loadOf(later(60 * MIN))).toBe(100);
  });

  it('counts what is in the hopper of a robot that stopped, and not in one whose dock is gone', () => {
    const both = digOn(on(crewOf('a', 'b')), NOW + 30 * MIN, alone).book;
    const stopped = write(both, NOW + 30 * MIN, crewOf('a', 'c', 'd'), {}, alone, SHIP);
    expect(loadOf(digOn(stopped, NOW + 90 * MIN, alone).book)).toBe(100);
    expect(got(digOn(stopped, NOW + 90 * MIN, alone).book, 'b')).toBe(30);
    const without = { ...SHIP, hasDock: (dock: string) => dock !== 'b' };
    const gone = digOn(write(both, NOW + 30 * MIN, crewOf('a', 'c', 'd'), {}, alone, without), NOW + 90 * MIN, alone).book;
    expect([loadOf(gone), got(gone, 'b'), inHopper(gone.robots.b)]).toEqual([100, 30, both.robots.b.got]);
    // It is back with what was in it.
    const back = write(gone, NOW + 90 * MIN, crewOf('a', 'c', 'd'), {}, alone, SHIP);
    expect([loadOf(back), doing(digOn(back, NOW + 95 * MIN, alone).book)]).toEqual([130, ['full', 'idle', 'laden', 'laden']]);
  });

  it('is full of ore from the same seams, whatever is cut by hand of the others later', () => {
    // One has a unit in hand since yesterday's rocks ran out, and there is room
    // for just that. The others went for the new rocks in the same moment, and
    // never bring in anything.
    const midnight = (DAY + 1) * ROCK_DAY_MS;
    const crew = crewOf(...'abcd');
    const book = write(null, midnight, crew, {}, alone, { tiles: 1 });
    book.robots.b.got = oreOf({ iron: 24 });
    book.robots.d.part = UNIT_MS;
    const { dug: gone, digging } = digOn(book, midnight + 5 * MIN, alone);
    expect([Object.values(gone), digging.size]).toEqual([[1], 0]);
    for (const { id, units } of seamsOfDay(DAY + 1, 'ring')) {
      const byHand = () => new Map([[id, units - (gone[id] ?? 0)]]);
      expect(digOn(book, midnight + 5 * MIN, { byHand }).dug).toEqual(gone);
    }
  });

  it('counts what is in its crates, from when that is written down', () => {
    const crew = crewOf('a', 'b');
    const first = digOn(on(crew), NOW + 10 * MIN, alone).book;
    const stocked = write(first, NOW + 10 * MIN, crew, {}, alone, { ...SHIP, cargo: 60 });
    expect([loadOf(first), stocked.cargo, loadOf(stocked)]).toEqual([20, 60, 80]);
    const full = digOn(stocked, NOW + 40 * MIN, alone);
    expect([loadOf(full.book), full.laden, doing(full.book)]).toEqual([100, NOW + 20 * MIN, ['laden', 'laden']]);
    // What was dug by then stays dug, whatever is put into the crates or comes out.
    const over = write(full.book, NOW + 40 * MIN, crew, {}, alone, { ...SHIP, cargo: 90 });
    expect([loadOf(over), got(digOn(over, NOW + 80 * MIN, alone).book, 'a')]).toEqual([130, 20]);
    const out = write(over, NOW + 80 * MIN, crew, {}, alone, SHIP);
    expect([out.cargo, loadOf(out), loadOf(digOn(out, NOW + 90 * MIN, alone).book)]).toEqual([undefined, 40, 60]);
  });

  it('counts what is in its gas cans, apart from that in its crates', () => {
    const crew = crewOf('a', 'b');
    const canned = write(on(crew), NOW, crew, {}, alone, { ...SHIP, cargo: 25, cans: 50 });
    expect([canned.cargo, canned.cans, loadOf(canned)]).toEqual([25, 50, 75]);
    const full = digOn(canned, NOW + 40 * MIN, alone);
    expect([loadOf(full.book), full.laden, doing(full.book)]).toEqual([100, NOW + 13 * MIN, ['laden', 'laden']]);
    // A game from before gas cans reads the crates alone, and finds its own count of those there.
    const { cans, ...before } = canned;
    expect([cans, isOld(before, crew, {}, NOW, { ...SHIP, cargo: 25 })]).toEqual([50, false]);
  });

  it('is more once the ship is made longer, and no ore is lost when it is made shorter', () => {
    const crew = crewOf(...'abcd');
    const full = digOn(on(crew), NOW + 60 * MIN, alone).book;
    const longer = write(full, NOW + 60 * MIN, crew, {}, alone, { tiles: 6 });
    expect(loadOf(digOn(longer, NOW + 65 * MIN, alone).book)).toBe(100 + 5 * 4);
    const shorter = write(full, NOW + 60 * MIN, crew, {}, alone, { tiles: 2 });
    expect(loadOf(digOn(shorter, NOW + 90 * MIN, alone).book)).toBe(100);
    // They dig on once there is less in it than it can carry now.
    const held = [['a', 'b'], ['a', 'b', 'c']].map((out) => {
      const less = write(shorter, NOW + 90 * MIN, crew, {}, emptied(shorter, ...out), { tiles: 2 });
      return [loadOf(less), loadOf(digOn(less, NOW + 95 * MIN, alone).book), loadOf(digOn(less, NOW + 150 * MIN, alone).book)];
    });
    expect(held).toEqual([[50, 50, 50], [25, 45, 50]]);
  });

  it('is said wherever the ship is', () => {
    const crew = crewOf(...'abc');
    const full = digOn(on(crew), NOW + 60 * MIN, alone).book;
    expect(doing(write(full, NOW + 60 * MIN, crew, null, alone, SHIP))).toEqual(Array(3).fill('laden'));
    const less = write(full, NOW + 60 * MIN, crew, null, emptied(full, 'a'), SHIP);
    expect(doing(less)).toEqual(Array(3).fill('away'));
  });

  it('has no end by a book from before there was one, until there is another', () => {
    const crew = crewOf(...'abcd');
    const { tiles: _, ...older } = on(crew);
    expect(isOld(older, crew, {}, NOW, SHIP)).toBe(true);
    const book = write(digOn(older, NOW + 40 * MIN, alone).book, NOW + 40 * MIN, crew, {}, alone, SHIP);
    expect([loadOf(book), loadOf(digOn(book, NOW + 90 * MIN, alone).book)]).toEqual([160, 160]);
  });

  it('may be less than two games put in it that had not heard of each other', () => {
    const start = on(crewOf('a', 'b'));
    const one = write(start, NOW + 60 * MIN, crewOf('a', 'b'), {}, alone, SHIP);
    const two = write(write(start, NOW + 1, crewOf(...'abcd'), {}, alone, SHIP), NOW + 60 * MIN + 1, crewOf(...'abcd'), {}, alone, SHIP);
    expect([loadOf(one), loadOf(two)]).toEqual([100, 100]);
    const both = mergeBooks([one, two], alone)!;
    expect([...'abcd'].map((d) => got(both, d))).toEqual([50, 50, 25, 25]);
    expect(loadOf(digOn(both, NOW + 90 * MIN, alone).book)).toBe(150);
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
    expect(home).toMatchObject({ at: NOW - 30 * MIN, left: NOW - 30 * MIN });
    // The robot that is only told to now starts now.
    const book = write(home, NOW, crewOf('a', 'b'), { from: NOW - 20 * MIN });
    expect([book.at, book.left, got(book, 'a'), got(book, 'b')]).toEqual([NOW, null, 20, 0]);
    // Landed, with no word of when: from now on.
    expect(got(digOn(write(home, NOW, crewOf('a'), {}), NOW, alone).book, 'a')).toBe(0);
  });

  it('takes the robots home with what they had as it left', () => {
    const book = write(null, NOW, crewOf('a'));
    const home = write(book, NOW + 30 * MIN, crewOf('a'), { until: NOW + 10 * MIN });
    expect([home.at, home.left, got(home, 'a'), home.robots.a.works]).toEqual([NOW + 30 * MIN, NOW + 10 * MIN, 10, true]);
    // It left once, whatever is written down after that.
    expect(write(home, NOW + 40 * MIN, crewOf('a', 'b'), null)).toMatchObject({ at: NOW + 40 * MIN, left: NOW + 10 * MIN });
    const later = digOn(home, NOW + 600 * MIN, alone);
    expect([got(later.book, 'a'), later.next]).toEqual([10, Infinity]);
    // Back the same day: the hopper and the rocks are as they were.
    const back = write(home, NOW + 60 * MIN, crewOf('a'));
    expect([total(dug(home)), dug(back), got(back, 'a')]).toEqual([10, dug(home), 10]);
    expect(total(dug(back, NOW + 65 * MIN))).toBe(15);
    // Another day: other rocks, also when the ship is still away by then.
    const next = write(home, NOW + ROCK_DAY_MS, crewOf('a'));
    expect([dug(next), got(next, 'a')]).toEqual([{}, 10]);
    expect(dug(write(home, NOW + ROCK_DAY_MS, crewOf('a'), null))).toEqual({});
  });

  it('is not taken back in time by a game whose clock is behind', () => {
    const book = write(null, NOW + 60 * MIN, crewOf('a'));
    const later = write(book, NOW + 5 * MIN, crewOf('a', 'b'));
    expect([later.at, got(later, 'a')]).toEqual([book.at, 0]);
  });

  it('is where the book says for a game that cannot tell', () => {
    const book = write(null, NOW, crewOf('a'));
    const on = write(book, NOW + 5 * MIN, crewOf('a', 'b'), UNSURE);
    expect([on.left, got(on, 'a')]).toEqual([null, 5]);
    const home = write(book, NOW, crewOf('a'), null);
    expect(write(home, NOW + 5 * MIN, crewOf('a', 'b'), UNSURE).left).toBe(NOW);
    // With no robot at work, nobody wrote down that it came back.
    expect(write(null, NOW, crewOf('a'), UNSURE).left).toBeNull();
    const again = write(write(home, NOW + 10 * MIN, crewOf(), null), NOW + 60 * MIN, crewOf('a'), UNSURE);
    expect([again.left, got(again, 'a'), got(digOn(again, NOW + 65 * MIN, alone).book, 'a')]).toEqual([null, 0, 5]);
  });
});

describe('a ship on the moon', () => {
  const MOON: Where = { site: 'moon' };
  const seamsThere = seamsOfDay(DAY, 'moon');

  it('has its robots at the rocks there, by the same clock', () => {
    const book = write(null, NOW, crewOf('a'), MOON);
    expect([siteOf(book), siteOf(write(null, NOW, crewOf('a'))), siteOf(write(null, NOW, crewOf('a'), null))]).toEqual(['moon', 'ring', null]);
    const { robots, left } = digOn(book, NOW + 7.5 * MIN, alone).book;
    expect([left, robots.a.got, robots.a.part]).toEqual([null, oreOf({ anorthite: 7 }), MIN / 2]);
    expect(seamsThere.map((s) => s.id)).toContain(robots.a.at);
    const all = digOn(write(null, NOW, crewOf(...'abcdefgh'), MOON), NOW + 120 * MIN, alone);
    expect(total(all.dug)).toBe(seamsThere.reduce((n, s) => n + s.units, 0));
    // Other rocks come at midnight, as at the Ring.
    expect(all.next).toBe((DAY + 1) * ROCK_DAY_MS);
    expect(total(digOn(all.book, all.next + 10.5 * MIN, alone).dug)).toBeGreaterThanOrEqual(80);
  });

  it('has nothing for one that is after an ore of the Ring, till it is there', () => {
    const book = write(null, NOW, ironOf('a'), MOON);
    expect(doingAt(book, 'a', NOW + 20 * MIN)).toBe('bare');
    const lands = NOW + 30 * MIN;
    const there = write(book, NOW + 25 * MIN, ironOf('a'), { from: lands });
    expect([siteOf(there), doingAt(there, 'a', NOW + 25 * MIN), got(digOn(there, lands + 5 * MIN, alone).book, 'a')]).toEqual(['ring', 'coming', 5]);
  });

  it('may have come straight from the Ring, for all that was written down', () => {
    const book = write(null, NOW, crewOf('a'));
    expect([isOld(book, crewOf('a'), MOON, NOW), isOld(write(null, NOW, crewOf('a'), MOON), crewOf('a'), MOON, NOW)]).toEqual([true, false]);
    const { a } = write(book, NOW + 30 * MIN, crewOf('a'), { site: 'moon', from: NOW + 10 * MIN }).robots;
    expect([oreTotal(a.got), a.got.anorthite]).toEqual([30, 20]);
    // It took of the rocks at both, which are up till midnight.
    expect(total(a.n)).toBe(30);
    expect(Object.keys(a.n).some((id) => seams.some((s) => s.id === id))).toBe(true);
  });

  it('finds gone there what the players cut there', () => {
    const [last, ...others] = seamsThere;
    const world: DigWorld = { ...alone, byHand: (_, site) => new Map(site === 'moon' ? [[last.id, last.units - 3], ...others.map((s): [string, number] => [s.id, s.units])] : []) };
    const held = [MOON, {}].map((where) => got(digOn(write(null, NOW, crewOf('a'), where, world), NOW + 20 * MIN, world).book, 'a'));
    expect(held).toEqual([3, 20]);
  });

  it('has left the rocks for a game from before the moon, which has nothing to write then', () => {
    const book = digOn(write(null, NOW, crewOf('a'), MOON), NOW + 5 * MIN, alone).book;
    const record = JSON.parse(JSON.stringify(digBookRecord(book)));
    expect(asDigBook(record)).toEqual(book);
    const { site: _, ...known } = record;
    const old = asDigBook(known)!;
    expect(old).toEqual({ ...known, left: book.at });
    expect([doingAt(old, 'a', NOW + 9 * MIN), isOld(old, crewOf('a'), null, NOW + 9 * MIN)]).toEqual(['away', false]);
    // At the Ring the record is the book.
    const ring = write(null, NOW, crewOf('a'));
    expect(digBookRecord(ring)).toBe(ring);
    expect(asDigBook({ ...ring, site: 'mars' })).toEqual(ring);
  });

  it('is there by the later of two books, with what was dug at the Ring by the other', () => {
    const ring = write(null, NOW, crewOf('a', 'b'));
    const moon = write(ring, NOW + 30 * MIN, crewOf('a'), { site: 'moon', from: NOW + 20 * MIN });
    const both = mergeBooks([ring, moon], alone)!;
    expect([siteOf(both), both.robots.a, both.robots.b.works, got(both, 'b')]).toEqual(['moon', moon.robots.a, false, 30]);
    const back = mergeBooks([moon, write(moon, NOW + 60 * MIN, crewOf('a'))], alone)!;
    expect([siteOf(back), back.site, got(back, 'a')]).toEqual(['ring', undefined, HOPPER_LIMIT]);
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
    expect(got(digOn(on, NOW + 20.5 * MIN, alone).book, 'a')).toBe(4);
  });

  it('leaves the seam it is at when it is told to dig another ore', () => {
    const book = write(null, NOW, new Map([['a', 'iron']]));
    const at = digOn(book, NOW + MIN, alone).book.robots.a.at!;
    const same = write(book, NOW + MIN, new Map([['a', 'iron']]));
    expect(same.robots.a.at).toBe(at);
    const other = write(book, NOW + MIN, new Map([['a', 'silica']]));
    expect(digOn(other, NOW + 3 * MIN, alone).book.robots.a.got).toEqual(oreOf({ iron: 1, silica: 2 }));
  });

  it('is not forgotten when it stops, though its hopper is empty and the rocks it was at are gone', () => {
    const book = takes(write(null, NOW, ironOf('a')), NOW + 5 * MIN, new Map(), { a: 5 });
    // What it took is still gone from the rocks.
    expect(total(dug(write(book, NOW + 6 * MIN, new Map(), {}, taken({ a: 5 }))))).toBe(5);
    const next = write(book, NOW + ROCK_DAY_MS, new Map(), {}, taken({ a: 5 }));
    expect([dug(next), next.robots]).toEqual([{}, { a: { ...book.robots.a, n: {} } }]);
    // Somebody whose game had lost touch took the same five: they are owed yet.
    const on = write(next, NOW + ROCK_DAY_MS, ironOf('a'), {}, taken({ a: 10 }));
    expect(inHopper(digOn(on, NOW + ROCK_DAY_MS + 7 * MIN, alone).book.robots.a)).toEqual(oreOf({ iron: 2 }));
  });

  it('starts with an empty hopper, whatever came out of that before', () => {
    const { a } = write(null, NOW, ironOf('a'), {}, taken({ a: 120 })).robots;
    expect([a.got, a.out, inHopper(a)]).toEqual([oreOf({ iron: 120 }), oreOf({ iron: 120 }), noOre()]);
  });
});

describe('a hopper', () => {
  const full = write(null, NOW, ironOf('a'));
  const inside = (book: DigBook, at: number): OreCount => inHopper(digOn(book, at, alone).book.robots.a);

  it('is dug full again from when it was emptied', () => {
    const at = NOW + 90 * MIN;
    expect(inside(full, at)).toEqual(oreOf({ iron: HOPPER_LIMIT }));
    const book = takes(full, at, ironOf('a'), { a: HOPPER_LIMIT });
    expect([inside(book, at), inside(book, at + 5 * MIN)]).toEqual([noOre(), oreOf({ iron: 5 })]);
  });

  it('makes up for what two players took out of it at the same moment', () => {
    const book = takes(full, NOW + 90 * MIN, ironOf('a'), { a: 2 * HOPPER_LIMIT });
    expect([inside(book, NOW + 90 * MIN), inside(book, NOW + 150 * MIN)]).toEqual([noOre(), oreOf({ iron: 10 })]);
  });
});

describe('what others wrote', () => {
  const book = digOn(write(null, NOW, new Map([['a', 'iron'], ['b', undefined]])), NOW + 5 * MIN, alone).book;

  it('is read as it was written', () => {
    expect(asDigBook(JSON.parse(JSON.stringify(book)))).toEqual(book);
    expect(asDigBook({ ...book, cargo: 4000 })).toEqual({ ...book, cargo: 4000 });
    expect(asDigBook({ ...book, cans: 40 })).toEqual({ ...book, cans: 40 });
    for (const none of [-1, 2.5, 'lots', Infinity]) expect([asDigBook({ ...book, cargo: none }), asDigBook({ ...book, cans: none })]).toEqual([book, book]);
  });

  it('is nothing if it is no book', () => {
    for (const no of [null, 3, 'x', {}, { ...book, v: 2 }, { ...book, at: 'now' }, { ...book, at: NaN }, { ...book, at: -1 }, { ...book, at: Infinity },
      { ...book, left: undefined }, { ...book, left: 'now' }, { ...book, left: -1 }, { ...book, ships: 'one' }, { ...book, ships: [] }, { ...book, ships: ['no spaces', 7] }, { ...book, robots: null }]) expect(asDigBook(no)).toBeNull();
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
      ships: ['ship1', 7, 'no spaces', 'ship2'],
      robots: {
        a, b, c: { ...a, part: 1e9 }, d: { ...a, works: 'yes' }, e: 7, f: { ...a, got: 5 },
        g: { ...a, ore: 'gold', at: 'home', out: 'all', n: { ...a.n, '3:x': 4, '9:9': -1, '1:1': 'lots' } }, h: { ...a, n: null },
      },
    })!;
    expect([Object.keys(read.robots), read.ships]).toEqual([['a', 'b', 'g', 'h'], ['ship1', 'ship2']]);
    const { ore: _, at: __, ...rest } = a;
    expect([read.robots.g, read.robots.h.n]).toEqual([{ ...rest, out: noOre() }, {}]);
  });

  it('keeps an ore it does not know in the hopper, for the game that does', () => {
    const later = asOreCount({ iron: 3, tin: 9, silica: -2, 'no way': 4, constructor: 5 })!;
    expect(later).toEqual({ ...oreOf({ iron: 3 }), tin: 9 });
    const withIt = (tin: number, out = {}): DigBook => ({ ...book, robots: { a: { ...book.robots.a, got: { ...later, tin } as OreCount, out: { ...noOre(), ...out } } } });
    expect(digOn(withIt(9), NOW + 7 * MIN, alone).book.robots.a.got).toMatchObject({ iron: 5, tin: 9 });
    // It takes up room like any other, till it is out.
    expect(doingAt(withIt(47), 'a')).toBe('full');
    expect(got(digOn(withIt(47), NOW + 30 * MIN, alone).book, 'a')).toBe(HOPPER_LIMIT);
    expect(doingAt(withIt(47, { tin: 40 }), 'a')).toBe('digging');
    // The game that has more of it knows better.
    expect(mergeBooks([withIt(9), withIt(5)], alone)!.robots.a.got).toMatchObject({ tin: 9 });
  });
});

describe('what games wrote that had not heard of each other', () => {
  const start = write(null, NOW, ironOf('a'));
  /** The last of them first. */
  const merged = (books: DigBook[], by: Record<string, number> = {}) => mergeBooks([...books].reverse(), taken(by))!;

  it('is one book, as of the latest', () => {
    expect(mergeBooks([], alone)).toBeNull();
    expect(mergeBooks([start], alone)).toEqual(start);
    const one = write(start, NOW + 10 * MIN, new Map([['a', 'iron'], ['b', 'silica']]));
    const two = write(start, NOW + 30 * MIN, new Map([['a', 'iron'], ['c', undefined]]));
    const both = merged([two, one]);
    expect([both.at, Object.keys(both.robots)]).toEqual([two.at, ['a', 'c', 'b']]);
    // The robot that only the first knew of has dug on.
    expect(both.robots.b).toMatchObject({ got: oreOf({ silica: 20 }), works: true });
    expect([both.robots.a, both.robots.c]).toEqual([two.robots.a, two.robots.c]);
    expect(merged([both, two, one])).toEqual(both);
  });

  it('is of a ship by every name they gave it', () => {
    const [one, two, three] = ['x', 'y', 'z'].map((name, i) => ({ ...write(null, NOW + i * MIN, ironOf('a')), ships: [name] }));
    const all = merged([three, two, one]);
    expect([all.ships, merged([all, two]).ships]).toEqual([['z', 'y', 'x'], ['z', 'y', 'x']]);
    expect(write(all, NOW + 9 * MIN, ironOf('a')).ships).toEqual(['z', 'y', 'x']);
  });

  it('has everything out of the rocks that the robots took, and once', () => {
    // Each robot's game knew nothing of the other's, so they went for the same
    // seam. Five minutes later both were stopped.
    const [one, two] = ['b', 'c'].map((dock) => write(write(start, NOW + 5 * MIN, ironOf('a', dock)), NOW + 10 * MIN, new Map()));
    const [seam] = Object.keys(one.robots.b.n);
    expect([one.robots.b.n, two.robots.c.n]).toEqual([{ [seam]: 5 }, { [seam]: 5 }]);
    const both = merged([two, one]);
    expect(Object.values(both.robots).map((r) => r.got.iron)).toEqual([10, 5, 5]);
    expect([total(dug(both)), dug(both)[seam]]).toEqual([20, 10]);
  });

  it('has what came in since a hopper was emptied, that the other took for full', () => {
    const emptiedAt90 = takes(start, NOW + 90 * MIN, ironOf('a'), { a: HOPPER_LIMIT });
    const still = write(start, NOW + 100 * MIN, ironOf('a', 'b'));
    const { a } = merged([still, emptiedAt90], { a: HOPPER_LIMIT }).robots;
    expect(inHopper(a)).toEqual(oreOf({ iron: 10 }));
  });

  it('has nothing that came in before a hopper was emptied, though the other had seen it full by then', () => {
    const still = write(start, NOW + 80 * MIN, ironOf('a', 'b'));
    const emptiedAt90 = takes(start, NOW + 90 * MIN, ironOf('a'), { a: HOPPER_LIMIT });
    const both = merged([emptiedAt90, still], { a: HOPPER_LIMIT });
    expect([inHopper(both.robots.a), got(both, 'b')]).toEqual([noOre(), 10]);
    expect(inHopper(digOn(both, NOW + 95 * MIN, alone).book.robots.a)).toEqual(oreOf({ iron: 5 }));
  });

  it.each([55, 70])('has what came in from then to the next word on it, whether the other wrote before or after (%i)', (at) => {
    const still = write(start, NOW + at * MIN, ironOf('a', 'b'));
    const emptiedAt60 = takes(start, NOW + 60 * MIN, ironOf('a'), { a: HOPPER_LIMIT });
    const third = write(start, NOW + 90 * MIN, ironOf('a', 'c'));
    const books = [third, still, emptiedAt60].sort((one, two) => two.at - one.at);
    expect(inHopper(merged(books, { a: HOPPER_LIMIT }).robots.a)).toEqual(oreOf({ iron: 30 }));
  });

  it('has the part of a minute that a robot was at work for longer', () => {
    const [one, two] = [50, 20].map((s) => write(start, NOW + 5 * MIN + s * 1000, new Map()));
    const later = write(two, NOW + 6 * MIN, ironOf('b'));
    expect(merged([later, one]).robots.a).toMatchObject({ got: { iron: 5 }, part: 50_000 });
  });

  it('counts all that was dug towards what two players took out of one hopper', () => {
    const one = takes(start, NOW + 90 * MIN + 57_000, ironOf('a'), { a: HOPPER_LIMIT });
    const two = write(takes(start, NOW + 92 * MIN + 54_000, ironOf('a'), { a: HOPPER_LIMIT }), NOW + 95 * MIN, ironOf('a'));
    expect(two.robots.a).toMatchObject({ got: { iron: HOPPER_LIMIT + 2 }, part: 6_000 });
    // Neither has anything in it. The first was at work two minutes longer.
    expect(merged([two, one], { a: 2 * HOPPER_LIMIT }).robots.a)
      .toMatchObject({ got: { iron: HOPPER_LIMIT + 4 }, out: { iron: 2 * HOPPER_LIMIT }, part: 3_000 });
  });

  it('has one hopper for a dock, though each game gave its robot its first job', () => {
    const [one, two] = [NOW, NOW + 4 * MIN].map((at) => takes(write(null, at, ironOf('d')), at + 60 * MIN, ironOf('d'), { d: HOPPER_LIMIT }));
    // A unit a minute since the first of them, less what both took.
    const later = merged([two, one], { d: 2 * HOPPER_LIMIT });
    expect([got(later, 'd'), inHopper(later.robots.d)]).toEqual([54, noOre()]);
    expect(got(digOn(later, NOW + 120 * MIN, alone).book, 'd')).toBe(110);
  });

  it('is dug no longer than till a robot was stopped, though another game never knew of it', () => {
    const one = write(start, NOW + 5 * MIN, ironOf('a', 'b'));
    const two = write(one, NOW + 15 * MIN, ironOf('a'));
    const three = write(start, NOW + 40 * MIN, new Map([['a', 'iron'], ['c', 'silica']]));
    // The first's book is still about, as it had not heard of the second's.
    const { a, b } = merged([three, two, one]).robots;
    expect([a.got.iron, b.got.iron, b.works]).toEqual([40, 10, false]);
  });

  it('is dug until the ship left, though that was written down later', () => {
    const home = write(start, NOW + 25 * MIN, ironOf('a'), { until: NOW + 20 * MIN });
    const later = write(home, NOW + 80 * MIN, ironOf('a', 'c'), null);
    const before = write(start, NOW + 5 * MIN, new Map([['a', 'iron'], ['b', 'silica']]));
    const both = merged([later, before]);
    expect([both.at, both.left]).toEqual([NOW + 80 * MIN, NOW + 20 * MIN]);
    expect(['a', 'b', 'c'].map((dock) => got(both, dock))).toEqual([20, 15, 0]);
    // Another that saw it there after that, and will not hear better till then.
    const still = write(start, NOW + 45 * MIN, ironOf('a', 'd'));
    expect([got(merged([later, still]), 'a'), got(merged([later, still]), 'd')]).toEqual([45, 0]);
  });

  it('is of its day', () => {
    // Of another day's rocks nothing is gone yet, however much more the other dug of the last ones.
    const home = write(start, NOW + 25 * MIN, ironOf('a'), { until: NOW + 20 * MIN });
    const next = write(home, NOW + ROCK_DAY_MS, ironOf('a'));
    const more = write(start, NOW + 40 * MIN, ironOf('a'), { until: NOW + 30 * MIN });
    const both = merged([next, more]);
    expect([got(both, 'a'), dug(both)]).toEqual([30, {}]);
  });

  it('has nothing in it for the time before it was written, though the ship was at the rocks by the other', () => {
    // At home by the one, where it is emptied and sends out a robot more.
    const home = write(start, NOW + 25 * MIN, ironOf('a'), { until: NOW + 20 * MIN });
    const later = write(home, NOW + 90 * MIN, ironOf('a', 'b'), null, taken({ a: 20 }));
    const still = write(start, NOW + 70 * MIN, ironOf('a', 'c'));
    const both = write(merged([later, still], { a: 20 }), NOW + 95 * MIN, ironOf('a', 'b', 'c'), { from: NOW }, taken({ a: 20 }));
    expect([inHopper(both.robots.a).iron, got(both, 'b')]).toEqual([HOPPER_LIMIT - 20 + 5, 5]);
  });

  it('has the last unit of the rocks in the hopper it went into', () => {
    // Bare but for one unit, which both robots are at, each in a game that
    // has the other's in its hopper.
    const [seam] = seams;
    const robot = write(null, NOW, crewOf('a')).robots.a;
    const inHand = { ...robot, part: UNIT_MS };
    const inIt = { ...robot, got: { ...noOre(), [seam.ore]: 1 }, n: { [seam.id]: 1 } };
    const books = [{ a: inHand, b: inIt }, { a: inIt, b: inHand }].map((robots, i): DigBook => ({ ...start, at: NOW + i, robots }));
    const bare: DigWorld = { ...alone, byHand: () => new Map(seams.map((s) => [s.id, s.units])) };
    const { a, b } = mergeBooks(books, bare)!.robots;
    expect([oreTotal(a.got), oreTotal(b.got)]).toEqual([1, 1]);
  });
});
