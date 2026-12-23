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
 * what each robot had by some moment, the seam it was at, and what the robots
 * had taken of that day's rocks. Where they are by now is worked out from there
 * (digOn), and comes out the same in every game, however often the book was
 * brought up to date in between.
 *
 * What the players cut by hand is known by its amount, not by when, so it
 * counts as gone all along. Hence a robot never chooses a seam by how much is
 * left in it, only by whether there is any: a unit cut by hand now can't have
 * sent it elsewhere an hour ago.
 *
 * Pure: no DOM, no docs. Pinned by robotDig.test.ts.
 */

import { ORES, asOreCount, eachOre, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { RING_DAY_MS, ringDay, seamsOfDay } from './ringRocks';
import type { SeamOre } from './ringRocks';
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
  /** Its hopper's own name: what comes out of it is counted under that. */
  hopper: string;
  /** All the ore that ever went into the hopper. */
  got: OreCount;
  /** How long it has been at the unit after that, ms. */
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
  /** As of when. While the ship is away it stays as of when it left. */
  at: number;
  /** Has the ship been among the rocks since? */
  here: boolean;
  /** Units the robots took of each seam of that day's rocks. */
  n: Record<string, number>;
  /** By their charging docks. */
  robots: Record<string, Digger>;
}

/** What else the robots' hoppers and seams depend on. */
export interface DigWorld {
  /** All the ore that ever came out of a hopper. */
  taken(hopper: string): OreCount;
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
}

/** What is in a hopper. Two players who empty it at the same moment both have
 *  the ore, and it is made up for by what comes in next. */
export function inHopper(robot: Pick<Digger, 'got'>, taken: OreCount): OreCount {
  return eachOre((k) => Math.max(0, robot.got[k] - taken[k]));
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
export function doingOf(book: DigBook, dock: string, taken: OreCount, now: number): Doing {
  const robot = robotOf(book, dock);
  if (!robot?.works) return 'idle';
  if (oreTotal(inHopper(robot, taken)) >= HOPPER_LIMIT) return 'full';
  if (!book.here) return 'away';
  if (book.at > now) return 'coming';
  return robot.at === undefined ? 'bare' : 'digging';
}

const byId = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : a > b ? 1 : 0);
const rockOf = (seam: string | undefined): string | undefined => seam?.split(':')[0];

/** The book as of `until`, had nothing else changed since it was written; as it
 *  is for a moment before that. */
export function digOn(book: DigBook, until: number, world: DigWorld): DigRun {
  const filled = new Map<string, number>();
  if (!book.here) return { book, next: Infinity, filled };
  const robots = Object.entries(book.robots).filter(([, r]) => r.works).sort(byId)
    .map(([dock, r]) => ({ ...r, dock, got: { ...r.got }, taken: world.taken(r.hopper) }));
  type Robot = (typeof robots)[number];
  const digs = (r: Robot): boolean => oreTotal(inHopper(r, r.taken)) < HOPPER_LIMIT;

  let at = book.at;
  let day = 0;
  let n: Record<string, number> = {};
  let seams = new Map<string, SeamOre>();
  let byHand: ReadonlyMap<string, number> = new Map();
  const dawn = (d: number, dug: Record<string, number>): void => {
    day = d;
    n = dug;
    seams = new Map(seamsOfDay(d).map((s) => [s.id, s]));
    byHand = world.byHand(d);
  };
  dawn(ringDay(at), { ...book.n });
  /** Is there ore for a robot in a seam? */
  const hasOre = (r: Robot, id: string | undefined): boolean => {
    const s = seams.get(id ?? '');
    return s !== undefined && (!r.ore || s.ore === r.ore) && s.units > (byHand.get(s.id) ?? 0) + (n[s.id] ?? 0);
  };
  /** The next seam for a robot: where the fewest others are, then on the rock
   *  it is at, then the one that was longest as the day began. */
  const choose = (r: Robot): string | undefined => {
    let best: string | undefined;
    let least = Infinity;
    for (const s of seams.values()) {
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
    const midnight = (day + 1) * RING_DAY_MS;
    const next = Math.min(midnight, ...busy.map((r) => at + UNIT_MS - r.part));
    if (at >= until) {
      const now = robots.map(({ dock, taken: _, ...r }): [string, Digger] => [dock, r]);
      return { book: { ...book, at, n, robots: { ...book.robots, ...Object.fromEntries(now) } }, next, filled };
    }
    const to = Math.min(until, next);
    for (const r of busy) r.part += to - at;
    at = to;
    for (const r of busy) {
      if (r.part < UNIT_MS) continue;
      // Another robot may have had the last of that seam just now. With none
      // left in any, the first of the next day's is this one's.
      if (!hasOre(r, r.at)) r.at = choose(r);
      const seam = seams.get(r.at ?? '');
      if (!seam) continue;
      n[seam.id] = (n[seam.id] ?? 0) + 1;
      r.got[seam.ore] += 1;
      r.part = 0;
      if (!digs(r)) filled.set(r.dock, at);
    }
    if (at === midnight) {
      for (const r of robots) r.at = undefined;
      dawn(day + 1, {});
    }
    if (at < until && (!robots.some(digs) || day - ringDay(book.at) > MAX_DAYS)) {
      // Every hopper is full, however many days go by.
      at = until;
      if (ringDay(at) !== day) dawn(ringDay(at), {});
    }
  }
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
  return (stay !== undefined && book.here !== isHere(stay)) || (book.here && ringDay(book.at) < ringDay(now));
}

/**
 * The book as it is to be written at `now`: what was dug by then, or by the
 * time the ship left the rocks, with the crew and the ship as they are from
 * there on. `standing` says whether a charging dock is still in the room: a
 * robot that stopped keeps its hopper as long as it is, and as long as there is
 * ore in it. `hopperName` names a new one.
 */
export function bookAt(
  book: DigBook | null, now: number, { crew, stay, world, standing, hopperName }: {
    crew: DigCrew; stay: ShipStay; world: DigWorld; standing(dock: string): boolean; hopperName(): string;
  },
): DigBook {
  const here = stay === undefined ? book?.here === true : isHere(stay);
  const was = book && digOn(book, Math.min(now, stay?.until ?? now), world).book;
  // A ship on its way there digs from when it lands, which is still to come,
  // and one that landed with nobody aboard has dug since then.
  const at = here ? Math.max(was?.at ?? 0, was?.here ? now : stay?.from ?? now) : was?.at ?? now;
  const robots: Array<[string, Digger]> = [...crew].map(([dock, ore]) => {
    const { hopper, got, part, ore: before, at: seam } = (was && robotOf(was, dock)) ?? { hopper: hopperName(), got: noOre(), part: 0 };
    const stays = here && ore === before && seam !== undefined;
    return [dock, { hopper, got, part, works: true, ...(ore && { ore }), ...(stays && { at: seam }) }];
  });
  for (const [dock, { hopper, got, part }] of Object.entries(was?.robots ?? {})) {
    const kept = standing(dock) || oreTotal(inHopper({ got }, world.taken(hopper))) > 0;
    if (!crew.has(dock) && kept) robots.push([dock, { hopper, got, part, works: false }]);
  }
  return { v: 1, at, here, n: was && ringDay(was.at) === ringDay(at) ? was.n : {}, robots: Object.fromEntries(robots) };
}

// ── What others wrote ────────────────────────────────────────────────────────

/** Most seams read out of one book. */
const MAX_SEAMS = 128;
const NAME = /^\w{1,16}$/;
const SEAM = /^\d{1,2}:\d{1,2}$/;

const isUnits = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000;

function asDigger(value: unknown): Digger | null {
  const r = value as Partial<Digger> | null | undefined;
  const got = asOreCount(r?.got);
  if (!r || !got || typeof r.hopper !== 'string' || !NAME.test(r.hopper) || typeof r.works !== 'boolean') return null;
  if (typeof r.part !== 'number' || !(r.part >= 0 && r.part <= UNIT_MS)) return null;
  const out: Digger = { hopper: r.hopper, got, part: Math.floor(r.part), works: r.works };
  if (ORES.some((o) => o.kind === r.ore)) out.ore = r.ore;
  if (typeof r.at === 'string' && SEAM.test(r.at)) out.at = r.at;
  return out;
}

/** A book out of a room's record, or null for anything else. It has every
 *  hopper in it, however many docks have come and gone: one left out would be
 *  its ore lost. No more robots are at work in it than ever are, and its times
 *  are whole, so that the parts of a minute add up to one. */
export function asDigBook(value: unknown): DigBook | null {
  const b = value as Partial<DigBook> | null | undefined;
  if (!b || typeof b !== 'object' || b.v !== 1 || typeof b.here !== 'boolean') return null;
  if (typeof b.at !== 'number' || !(b.at >= 0)) return null;
  if (!b.n || typeof b.n !== 'object' || !b.robots || typeof b.robots !== 'object') return null;
  const n = Object.entries(b.n).slice(0, MAX_SEAMS).filter(([seam, units]) => SEAM.test(seam) && isUnits(units));
  let working = 0;
  const robots = Object.entries(b.robots).flatMap(([dock, r]): Array<[string, Digger]> => {
    const robot = asDigger(r);
    return robot ? [[dock, { ...robot, works: robot.works && ++working <= MAX_DIGGERS }]] : [];
  });
  return { v: 1, at: Math.floor(b.at), here: b.here, n: Object.fromEntries(n), robots: Object.fromEntries(robots) };
}

/**
 * What several games wrote, as one book, as of the latest of theirs: null for
 * none. A game that writes clears away the books it has read (robotDigDoc.ts),
 * so there are several only where games wrote without having heard of each
 * other, a moment apart or days.
 *
 * Each robot goes on with the fuller hopper of those it has in them by then: one
 * that only one of the games knew of is not forgotten, and nor is the ore that
 * came into a hopper which another game took to be full, or gone.
 */
export function mergeBooks([last, ...others]: readonly DigBook[], world: DigWorld): DigBook | null {
  if (!last) return null;
  /** What is in its hopper, all that ever was, and the unit under way. */
  const has = ({ hopper, got, part }: Digger): number[] => [oreTotal(inHopper({ got }, world.taken(hopper))), oreTotal(got), part];
  const n = new Map(Object.entries(last.n));
  const robots = new Map(Object.entries(last.robots));
  for (const other of others) {
    const then = digOn(other, last.at, world).book;
    if (ringDay(then.at) === ringDay(last.at)) {
      for (const [seam, units] of Object.entries(then.n)) n.set(seam, Math.max(units, n.get(seam) ?? 0));
    }
    for (const [dock, robot] of Object.entries(then.robots)) {
      const known = robots.get(dock);
      if (known) {
        const [a, b] = [has(robot), has(known)];
        const i = a.findIndex((units, k) => units !== b[k]);
        if (i < 0 || a[i] < b[i]) continue;
      }
      const { hopper, got, part } = robot;
      robots.set(dock, { ...(known ?? robot), hopper, got, part });
    }
  }
  return { ...last, n: Object.fromEntries(n), robots: Object.fromEntries(robots) };
}
