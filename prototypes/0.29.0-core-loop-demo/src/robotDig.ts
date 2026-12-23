/**
 * 🤖 The digging robots' clock: what the robots aboard a ship have dug of the
 * Silent Ring's rocks by any moment.
 *
 * A robot brings in a unit of ore a minute for as long as the ship is among the
 * rocks, whether anybody is aboard or not, and puts it in its own hopper. It
 * stops when the hopper is full, and when the rocks hold no more of its ore,
 * until the next day's arrive.
 *
 * Nothing is written while they dig. The ship keeps a book (robotDigDoc.ts):
 * what had gone into each robot's hopper and come out of it by some moment, the
 * seam it was at, and what it had taken of that day's rocks. Where they are by
 * now is worked out from there (digOn), and comes out the same in every game,
 * however often the book was brought up to date in between.
 *
 * What the players cut by hand is known by its amount, not by when, so it
 * counts as gone all along. Hence a robot never chooses a seam by how much is
 * left in it, only by whether there is any: a unit cut by hand now can't have
 * sent it elsewhere an hour ago.
 *
 * Pure: no DOM, no docs. Pinned by robotDig.test.ts.
 */

import { ORES, asOreCount, lessOre, mostOre, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { RING_DAY_MS, ringDay, seamsOfDay } from './ringRocks';
import type { RingStay } from './silentRing';

/** How long a robot takes over a unit of ore, ms. */
export const UNIT_MS = 60_000;
/** Units of ore a hopper holds. */
export const HOPPER_LIMIT = 50;
/** Most robots that dig from one ship. */
export const MAX_DIGGERS = 16;
/** Most days gone through to work out what they dug. Sixteen robots after the
 *  scarcer ore have their hoppers full in a week or so; one that would take
 *  longer than this has a record that makes no sense. */
const MAX_DAYS = 60;

/** One robot, as the book has it. */
export interface Digger {
  /** All the ore that ever went into its hopper. */
  got: OreCount;
  /** All that had come out of it, for all the game that wrote this knew. */
  out: OreCount;
  /** Units it took of each seam of that day's rocks. */
  n: Record<string, number>;
  /** How long it has been at the unit after those, ms. */
  part: number;
  /** Set to digging and not stopped. */
  works: boolean;
  /** The one ore it digs; any, without. */
  ore?: OreKind;
  /** The seam it is at, by id. */
  at?: string;
}

export interface DigBook {
  v: 1;
  /** What the players' packs know this ship by (orePack.ts), as another may have
   *  docks of the same names. The first is in use; there are more where games
   *  that had lost touch each gave it one. */
  ships: string[];
  /** As of when. */
  at: number;
  /** When the ship left the rocks: null while it is among them, or on its way
   *  there. */
  left: number | null;
  /** By their charging docks. */
  robots: Record<string, Digger>;
}

/** What else the ship's records say. */
export interface DigWorld {
  /** All the ore that ever came out of the hopper of a dock's robot. */
  taken(dock: string): OreCount;
  /** Units cut by hand of each seam of a day's rocks. */
  byHand(day: number): ReadonlyMap<string, number>;
}

/** The book brought up to a later moment. */
export interface DigRun {
  book: DigBook;
  /** When it next says something else by itself. */
  next: number;
  /** When each hopper filled up, of those that did on the way. */
  filled: ReadonlyMap<string, number>;
  /** Units all of them took of each seam of that day's rocks. */
  dug: Readonly<Record<string, number>>;
}

/** What is in a hopper. Two players who empty it at the same moment both have
 *  the ore, and it is made up for by what comes in next. */
export function inHopper({ got, out }: Pick<Digger, 'got' | 'out'>): OreCount {
  return lessOre(got, out);
}

/** The robot of a dock, if the book has it. What a dock is called comes from the
 *  room's record, so it may be `constructor`, which every object answers to. */
export function robotOf(book: DigBook, dock: string): Digger | undefined {
  return Object.prototype.hasOwnProperty.call(book.robots, dock) ? book.robots[dock] : undefined;
}

/** What a robot is at: its ship is 'away' from the rocks or 'coming' there, its
 *  hopper is 'full', the rocks are 'bare' of its ore until the next ones come,
 *  or it does not dig at all ('idle'). */
export type Doing = 'digging' | 'full' | 'bare' | 'coming' | 'away' | 'idle';

/** What the robot of a dock is at, by a book that says how things are now. */
export function doingOf(book: DigBook, dock: string, now: number): Doing {
  const robot = robotOf(book, dock);
  if (!robot?.works) return 'idle';
  if (oreTotal(inHopper(robot)) >= HOPPER_LIMIT) return 'full';
  if (book.left !== null) return 'away';
  if (book.at > now) return 'coming';
  return robot.at === undefined ? 'bare' : 'digging';
}

const byId = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : a > b ? 1 : 0);
const rockOf = (seam: string | undefined): string | undefined => seam?.split(':')[0];

/** The book as of `until`, had nothing else changed since it was written; as it
 *  is for a moment before that. */
export function digOn(book: DigBook, until: number, world: Pick<DigWorld, 'byHand'>): DigRun {
  const filled = new Map<string, number>();
  const all = Object.entries(book.robots).sort(byId).map(([dock, r]) => ({ ...r, dock, got: { ...r.got }, n: { ...r.n } }));
  type Robot = (typeof all)[number];
  let dug: Record<string, number> = {};
  for (const { n } of all) for (const [seam, units] of Object.entries(n)) dug[seam] = (dug[seam] ?? 0) + units;
  if (book.left !== null) return { book, next: Infinity, filled, dug };
  const robots = all.filter((r) => r.works);
  const digs = (r: Robot): boolean => oreTotal(inHopper(r)) < HOPPER_LIMIT;

  let at = book.at;
  const rocksOf = (day: number) => ({ day, seams: new Map(seamsOfDay(day).map((s) => [s.id, s])), byHand: world.byHand(day) });
  let rocks = rocksOf(ringDay(at));
  /** Another day's rocks are up: no robot has been at them yet. */
  const dawn = (day: number): void => {
    rocks = rocksOf(day);
    dug = {};
    for (const r of all) r.n = {};
  };
  /** Is there ore for a robot in a seam? */
  const hasOre = (r: Robot, id: string | undefined): boolean => {
    const s = rocks.seams.get(id ?? '');
    return s !== undefined && (!r.ore || s.ore === r.ore) && s.units > (rocks.byHand.get(s.id) ?? 0) + (dug[s.id] ?? 0);
  };
  /** The next seam for a robot: where the fewest others are, then on the rock
   *  it is at, then the one that was longest as the day began. */
  const choose = (r: Robot): string | undefined => {
    let best: string | undefined;
    let least = Infinity;
    for (const s of rocks.seams.values()) {
      if (!hasOre(r, s.id)) continue;
      const others = robots.filter((o) => o !== r && o.at === s.id).length;
      const cost = others * 1000 + (rockOf(s.id) === rockOf(r.at) ? 0 : 100) - s.units;
      if (cost < least) [best, least] = [s.id, cost];
    }
    return best;
  };

  for (;;) {
    for (const r of robots) if (!digs(r)) r.at = undefined;
    for (const r of robots) if (digs(r) && !hasOre(r, r.at)) r.at = choose(r);
    const busy = robots.filter((r) => r.at !== undefined);
    const midnight = (rocks.day + 1) * RING_DAY_MS;
    const next = Math.min(midnight, ...busy.map((r) => at + UNIT_MS - r.part));
    if (at >= until) {
      const now = all.map(({ dock, ...r }): [string, Digger] => [dock, r]);
      return { book: { ...book, at, robots: Object.fromEntries(now) }, next, filled, dug };
    }
    const to = Math.min(until, next);
    for (const r of busy) r.part += to - at;
    at = to;
    for (const r of busy) {
      if (r.part < UNIT_MS) continue;
      // Another robot may have had the last of that seam just now. With none
      // left in any, the first of the next day's is this one's.
      if (!hasOre(r, r.at)) r.at = choose(r);
      const seam = rocks.seams.get(r.at ?? '');
      if (!seam) continue;
      for (const n of [r.n, dug]) n[seam.id] = (n[seam.id] ?? 0) + 1;
      r.got[seam.ore] += 1;
      r.part = 0;
      if (!digs(r)) filled.set(r.dock, at);
    }
    if (at === midnight) {
      for (const r of robots) r.at = undefined;
      dawn(rocks.day + 1);
    }
    if (at < until && (!robots.some(digs) || rocks.day - ringDay(book.at) > MAX_DAYS)) {
      // Every hopper is full, however many days go by.
      at = until;
      if (ringDay(at) !== rocks.day) dawn(ringDay(at));
    }
  }
}

/** The book as of another moment, with nothing dug in between. What a robot took
 *  of the rocks counts for as long as those are up. */
export function movedTo(book: DigBook, at: number): DigBook {
  if (ringDay(book.at) === ringDay(at)) return { ...book, at };
  const robots = Object.entries(book.robots).map(([dock, r]): [string, Digger] => [dock, { ...r, n: {} }]);
  return { ...book, at, robots: Object.fromEntries(robots) };
}

/** Who digs: the charging docks of the robots set to it, each with the one ore
 *  it is after, if any. */
export type DigCrew = ReadonlyMap<string, OreKind | undefined>;

/** The ship as this game sees it: among the rocks or on its way (silentRing.ts
 *  ringStay), or null for anywhere else. Undefined when this game can't tell,
 *  though another may: then what the book says of it stands. */
export type ShipStay = RingStay | null | undefined;

const isHere = (stay: RingStay | null): boolean => stay !== null && stay.until === undefined;

/** Is there something to write down: a robot that joined, left, or goes for
 *  another ore; a ship come to the rocks, or gone from them; or a new day's
 *  rocks? */
export function bookIsOld(book: DigBook | null, crew: DigCrew, stay: ShipStay, now: number): boolean {
  if (!book) return crew.size > 0;
  const digging = Object.entries(book.robots).filter(([, r]) => r.works);
  if (digging.length !== crew.size || digging.some(([dock, r]) => !crew.has(dock) || crew.get(dock) !== r.ore)) return true;
  if (crew.size === 0) return false;
  const here = book.left === null;
  return (stay !== undefined && here !== isHere(stay)) || (here && ringDay(book.at) < ringDay(now));
}

/**
 * The book as it is to be written at `now`: what was dug by then, or by the
 * time the ship left the rocks, with the hoppers as the book has them, and from
 * there on the crew and the ship as they are, with all out of the hoppers that
 * the world says was taken. `standing` says whether a charging dock is still in
 * the room: a robot that stopped stays in the book as long as it is, as long as
 * there is ore in its hopper or more to make up for, and till the day is over if
 * it dug. `name` is one for a ship that has none yet.
 */
export function bookAt(
  book: DigBook | null, now: number, { crew, stay, world, standing, name }: {
    crew: DigCrew; stay: ShipStay; world: DigWorld; standing(dock: string): boolean; name(): string;
  },
): DigBook {
  const here = stay === undefined ? book !== null && book.left === null : isHere(stay);
  let was = book && digOn(book, Math.min(now, stay?.until ?? now), world).book;
  const left = here ? null : was?.left ?? stay?.until ?? now;
  // It landed with nobody aboard to write that down: those the book has at work
  // have dug since then.
  if (was && here && was.left !== null) was = digOn({ ...movedTo(was, Math.max(was.at, stay?.from ?? now)), left }, now, world).book;
  // On its way there, all of them start as it lands.
  const at = Math.max(was?.at ?? 0, now, stay?.from ?? 0);
  was = was && emptied(movedTo(was, at), world.taken);
  const robots = [...crew].map(([dock, ore]): [string, Digger] => {
    // One the book doesn't have starts with an empty hopper, though ore may
    // have come out of it before.
    const { got, out, n, part, ore: before, at: seam } = (was && robotOf(was, dock))
      ?? { got: world.taken(dock), out: world.taken(dock), n: {}, part: 0 };
    const stays = here && ore === before && seam !== undefined;
    return [dock, { got, out, n, part, works: true, ...(ore && { ore }), ...(stays && { at: seam }) }];
  });
  for (const [dock, { got, out, n, part }] of Object.entries(was?.robots ?? {})) {
    const even = oreTotal(lessOre(got, out)) + oreTotal(lessOre(out, got)) === 0;
    const kept = standing(dock) || !even || Object.keys(n).length > 0;
    if (!crew.has(dock) && kept) robots.push([dock, { got, out, n, part, works: false }]);
  }
  return { v: 1, ships: was?.ships ?? [name()], at, left, robots: Object.fromEntries(robots) };
}

/** A book with all that had come out of the hoppers by then in it. That is never
 *  less than it says itself: where one player took ore in two tabs at once, the
 *  room may have the word of the one that knew less. */
function emptied(book: DigBook, taken: DigWorld['taken']): DigBook {
  const robots = Object.entries(book.robots).map(([dock, r]): [string, Digger] => [dock, { ...r, out: mostOre(r.out, taken(dock)) }]);
  return { ...book, robots: Object.fromEntries(robots) };
}

// ── What others wrote ────────────────────────────────────────────────────────

/** Most seams read for one robot. */
const MAX_SEAMS = 128;
/** Most names read for one ship. */
const MAX_NAMES = 16;
const NAME = /^\w{1,16}$/;
const SEAM = /^\d{1,2}:\d{1,2}$/;

const isUnits = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000;
const isTime = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v < Infinity;

function asDigger(value: unknown): Digger | null {
  const r = value as Partial<Digger> | null | undefined;
  const got = asOreCount(r?.got);
  if (!r || !got || typeof r.works !== 'boolean') return null;
  if (typeof r.part !== 'number' || !(r.part >= 0 && r.part <= UNIT_MS)) return null;
  const n = Object.entries(r.n ?? {}).slice(0, MAX_SEAMS).filter(([seam, units]) => SEAM.test(seam) && isUnits(units));
  const robot: Digger = { got, out: asOreCount(r.out) ?? noOre(), n: Object.fromEntries(n), part: Math.floor(r.part), works: r.works };
  if (ORES.some((o) => o.kind === r.ore)) robot.ore = r.ore;
  if (typeof r.at === 'string' && SEAM.test(r.at)) robot.at = r.at;
  return robot;
}

/** A book out of a room's record, or null for anything else. It has every
 *  hopper in it, however many docks have come and gone: one left out would be
 *  its ore lost. No more robots are at work in it than ever are, and its times
 *  are whole, so that the parts of a minute add up to one. */
export function asDigBook(value: unknown): DigBook | null {
  const b = value as Partial<DigBook> | null | undefined;
  if (!b || typeof b !== 'object' || b.v !== 1 || !Array.isArray(b.ships)) return null;
  const ships = b.ships.slice(0, MAX_NAMES).filter((name) => typeof name === 'string' && NAME.test(name));
  if (ships.length === 0) return null;
  if (!isTime(b.at) || (b.left !== null && !isTime(b.left))) return null;
  if (!b.robots || typeof b.robots !== 'object') return null;
  let working = 0;
  const robots = Object.entries(b.robots).flatMap(([dock, r]): Array<[string, Digger]> => {
    const robot = asDigger(r);
    return robot ? [[dock, { ...robot, works: robot.works && ++working <= MAX_DIGGERS }]] : [];
  });
  return { v: 1, ships, at: Math.floor(b.at), left: b.left && Math.floor(b.left), robots: Object.fromEntries(robots) };
}

/**
 * What several games wrote, the earliest first, as one book, as of the last of
 * theirs: null for none. A game that writes clears away the books it has read
 * (robotDigDoc.ts), so there are several only where games wrote without having
 * heard of each other, a moment apart or days.
 *
 * They meet one after the other: what is known by then is dug on to the time of
 * the next book, or to when that says the ship left the rocks, with the hoppers
 * emptied as those games knew them to be. From there every robot goes on as it
 * is where it has dug the most, with what it took of the rocks there. So one
 * that only one of the games knew of is not forgotten, and nor is what came into
 * a hopper that another took to be full. What each is to do, and where the ship
 * is, the later book says. In the end all is out of the hoppers that came out
 * of them in any of the games.
 */
export function mergeBooks([first, ...later]: readonly DigBook[], world: DigWorld): DigBook | null {
  if (!first) return null;
  /** Has a robot dug more in one game than in another? */
  const further = (a: Digger, b: Digger): boolean => (oreTotal(a.got) - oreTotal(b.got) || a.part - b.part) > 0;
  const all = later.reduce((before, next) => {
    const { book } = digOn(before, Math.min(next.at, next.left ?? next.at), world);
    const robots = new Map(Object.entries(next.robots));
    for (const [dock, robot] of Object.entries(movedTo(book, next.at).robots)) {
      const known = robots.get(dock) ?? robot;
      const { got, n, part } = further(robot, known) ? robot : known;
      robots.set(dock, { ...known, got, out: mostOre(known.out, robot.out), n, part });
    }
    return { ...next, ships: [...new Set([...next.ships, ...before.ships])], robots: Object.fromEntries(robots) };
  }, first);
  return emptied(all, world.taken);
}
