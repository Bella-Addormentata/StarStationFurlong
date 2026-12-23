/**
 * 🤖 `oreRobots` map binding: the book of the robots that dig from this ship
 * (robotDig.ts), and what was taken out of their hoppers.
 *
 * It is in the ship's own room doc:
 *
 *   `book:<game>`                → the book, as that game last wrote it
 *   `took:<pack>:<ship>:<dock>`  → all the ore one player's pack ever took out
 *                                  of the hopper of that dock's robot; the pack
 *                                  has the count too (orePack.ts)
 *
 * Nothing is written while the robots simply dig. A game aboard writes the
 * book when a robot joins them or stops, when the ship reaches the rocks or
 * leaves them, when a new day's rocks are up, and when a hopper is emptied.
 * With nobody aboard, whoever comes next works out what was dug meanwhile.
 *
 * Each game (every time a page joins the room) has a key of its own, and clears
 * away the books it has read. Where games wrote without having heard of each
 * other there are several, and every game reads the same out of them all
 * (robotDig.ts mergeBooks). What was taken out of a hopper stays, also when its
 * dock is long gone: the same one may come back, and a game that has not heard
 * that it went may still have ore in it. The ship is the name that the book has
 * for it. Two games that each began a book have one each: then the same pack has
 * a count for either, and both are out of the one hopper.
 *
 * Which robots dig is in the `robot` map (robotDoc.ts), as their routine.
 * Rebinds per join from main.ts, like oreDoc.
 */

import * as Y from 'yjs';
import { ORES, asOreCount, moreOre, mostOre, noOre } from './ore';
import type { OreCount } from './ore';
import { readDug } from './oreDoc';
import { tookAll } from './orePack';
import { RING_DAY_MS, nextRocksAt, ringDay, seamsOfDay } from './ringRocks';
import { MAX_DIGGERS, asDigBook, bookAt, bookIsOld, digOn, doingOf, emptied, inHopper, mergeBooks, movedTo, robotOf } from './robotDig';
import type { DigBook, DigCrew, DigRun, DigWorld, Digger, Doing, ShipStay } from './robotDig';
import { readRobotConfig, robotDockPlaced, robotsWorkingOn } from './robotDoc';

/** Most books read as one, the latest; any others wait until those are. */
const MAX_BOOKS = 16;
/** How far ahead of this game's clock a book may be. A ship on its way to the
 *  rocks is a minute or two from them; the rest is for a clock that is wrong,
 *  even about the day. */
const MAX_AHEAD_MS = 2 * RING_DAY_MS;

let boundDoc: Y.Doc | null = null;
let digMap: Y.Map<unknown> | null = null;
/** The robots as last worked out, and from when to when that stands. */
let seen: { run: DigRun | null; world: DigWorld; from: number } | null = null;
/** The books that are too far ahead, and when this game first saw each. */
const ahead = new Map<string, number>();
const listeners = new Set<() => void>();

function changed(): void {
  seen = null;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[ore] listener threw during doc notify:', err);
    }
  }
}

function docAlive(): boolean {
  return boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
}

export function bindRobotDigDoc(doc: Y.Doc): void {
  boundDoc = doc;
  digMap = doc.getMap('oreRobots');
  ahead.clear();
  digMap.observe(changed);
  // What a player cuts, the robots don't find there any more.
  doc.getMap('oreDig').observe(changed);
  changed();
}

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive() || !digMap) bindRobotDigDoc(new Y.Doc());
  return digMap!;
}

/** Told of every change to the records, and to what the players cut; not of
 *  what the robots dig, which is read from the clock (digNow). */
export function subscribeRobotDig(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** What the map says. */
interface Records {
  /** All the books as one, if there are any. */
  book: DigBook | null;
  /** The keys of those that are in it. */
  read: string[];
  world: DigWorld;
}

function readRecords(map: Y.Map<unknown>, now: number): Records {
  const books: Array<{ key: string; book: DigBook }> = [];
  for (const [key, value] of map.entries()) {
    const book = key.startsWith('book:') ? asDigBook(value) : null;
    if (book) books.push({ key, book: inTime(key, book, now) });
  }
  const world: DigWorld = {
    taken: takenIn(map),
    byHand: (day) => readDug(day, [{ seams: seamsOfDay(day) }]),
  };
  // The earliest first, and those of one moment in the same order everywhere.
  const latest = books.sort((a, b) => a.book.at - b.book.at || (a.key < b.key ? -1 : 1)).slice(-MAX_BOOKS);
  return { book: mergeBooks(latest.map(({ book }) => book), world), read: latest.map(({ key }) => key), world };
}

/** All the ore that ever came out of the hopper of a dock's robot, whoever took
 *  it. */
function takenIn(map: Y.Map<unknown>): DigWorld['taken'] {
  const taken = new Map<string, OreCount>();
  for (const [key, value] of map.entries()) {
    const dock = /^took:\w{1,16}:\w{1,16}:(.*)$/s.exec(key)?.[1];
    const ore = dock === undefined ? null : asOreCount(value);
    if (!ore) continue;
    taken.set(dock!, moreOre(taken.get(dock!) ?? noOre(), ore));
  }
  return (dock) => taken.get(dock) ?? noOre();
}

/** A book from a clock that is days ahead counts from when this game first saw
 *  it, or its robots would not dig till then. That is not written down for its
 *  own sake, or two games whose clocks are days apart would take turns at it
 *  for good; the next word on the robots puts it right. */
function inTime(key: string, book: DigBook, now: number): DigBook {
  if (book.at <= now + MAX_AHEAD_MS) return book;
  const which = `${key} ${book.at}`;
  const at = Math.min(ahead.get(which) ?? now, now);
  ahead.set(which, at);
  return movedTo(book, at);
}

function look(now: number): NonNullable<typeof seen> {
  if (seen && now >= seen.from && now < (seen.run?.next ?? Infinity)) return seen;
  const { book, world } = readRecords(ensureMap(), now);
  return (seen = { run: book && digOn(book, now, world), world, from: now });
}

/** The robots as of now, or null on a ship where none ever dug. */
export function digNow(now = Date.now()): DigRun | null {
  return look(now).run;
}

const NONE: Readonly<Record<string, number>> = {};

/** Units the robots took of each seam of a day's rocks by now: the same object
 *  for as long as it says the same. */
export function robotsDug(day: number, now = Date.now()): Readonly<Record<string, number>> {
  const run = digNow(now);
  return run && ringDay(run.book.at) === day ? run.dug : NONE;
}

/** A robot that digs, or did, as of now. */
export interface DiggerView {
  robot: Digger;
  doing: Doing;
  /** What is in its hopper. */
  ore: OreCount;
  /** What the players' packs know that hopper by. */
  hopper: string;
}

/** The robot of a charging dock, or null for one that never dug. */
export function diggerAt(dock: string, now = Date.now()): DiggerView | null {
  const book = digNow(now)?.book;
  const robot = book && robotOf(book, dock);
  return robot ? { robot, doing: doingOf(book, dock, now), ore: inHopper(robot), hopper: hopperOf(book, dock) } : null;
}

const hopperOf = (book: DigBook, dock: string): string => `${book.ship}:${dock}`;

/** The seam that each robot is at as of now, by its dock: those that dig. */
export function robotsDigging(now = Date.now()): Map<string, string> {
  const out = new Map<string, string>();
  for (const dock of Object.keys(digNow(now)?.book.robots ?? {})) {
    const { robot, doing } = diggerAt(dock, now)!;
    if (doing === 'digging') out.set(dock, robot.at!);
  }
  return out;
}

/** When a robot's hopper will be full, if all goes on as it is: undefined for
 *  one that is, or that won't be for days. */
export function hopperFullAt(dock: string, now = Date.now()): number | undefined {
  const { run, world } = look(now);
  return run ? digOn(run.book, now + 2 * RING_DAY_MS, world).filled.get(dock) : undefined;
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** The robots here that are set to digging, by dock. (One called `__proto__`
 *  can't be kept in a book.) */
function crewOf(doc: Y.Doc): DigCrew {
  const docks = [...robotsWorkingOn(doc, 'dig')].filter((dock) => dock !== '__proto__').sort().slice(0, MAX_DIGGERS);
  return new Map(docks.map((dock) => [dock, readRobotConfig(dock)?.ore]));
}

/** What this player's pack took out of the hoppers and the room has no word of
 *  yet, by key: that is written once the pack is (oreHaul.ts emptyHopper), or by
 *  the next visit, should this one be cut off in between. Also where the room
 *  has the word of another of the player's tabs, from before. */
function owed(map: Y.Map<unknown>, book: DigBook | null): Array<[string, OreCount]> {
  if (!book) return [];
  const { pack, took } = tookAll();
  const here = new Set(Object.keys(book.robots).map((dock) => hopperOf(book, dock)));
  return [...took].flatMap(([hopper, count]): Array<[string, OreCount]> => {
    const key = tookKey(hopper, pack);
    if (!here.has(hopper) && !map.has(key)) return []; // another ship's
    const known = tookBy(map, hopper, pack);
    const all = mostOre(known, count);
    return ORES.some(({ kind }) => all[kind] > known[kind]) ? [[key, all]] : [];
  });
}

const tookKey = (hopper: string, pack: string): string => `took:${pack}:${hopper}`;
const tookBy = (map: Y.Map<unknown>, hopper: string, pack: string): OreCount => asOreCount(map.get(tookKey(hopper, pack))) ?? noOre();

/** The room's word for all that one pack ever took out of a hopper. */
export function tookFrom(hopper: string, pack: string): OreCount {
  return tookBy(ensureMap(), hopper, pack);
}

/**
 * Keep the records: the book, if something has changed about the robots, the
 * ship or the rocks since it was written, and what this player took out of the
 * hoppers. `stay` is where the ship is (devices.ts ringStayHere). Once a second
 * and as a robot is told what to do (devices.ts tendMiners), and as a hopper is
 * emptied; never on a copy of the room from before.
 */
export function tendRobotDig(stay: ShipStay, now = Date.now()): void {
  const map = ensureMap();
  const doc = map.doc!;
  const { book: was, read, world } = readRecords(map, now);
  const crew = crewOf(doc);
  const more = owed(map, was);
  if (more.length === 0 && !bookIsOld(was, crew, stay, now)) return;
  // The robots dug till now with the hoppers as they were, and from now on with
  // what was taken out of them gone.
  const book = bookAt(was, now, {
    crew, stay, world,
    standing: (dock) => robotDockPlaced(doc, dock),
    name: () => `s${Math.random().toString(36).slice(2, 10)}`,
  });
  doc.transact(() => {
    for (const [key, all] of more) map.set(key, all);
    putBook(map, emptied(book, takenIn(map)), read);
  });
}

/** Write the book in place of all those that it was read from. */
function putBook(map: Y.Map<unknown>, book: DigBook, read: readonly string[]): void {
  let mine = `book:${map.doc!.clientID}`;
  // With more of them than are read at once, the one this game wrote before may
  // be yet to be read.
  while (map.has(mine) && !read.includes(mine)) mine += '+';
  map.doc!.transact(() => {
    for (const key of read) if (key !== mine) map.delete(key);
    map.set(mine, book);
  });
}

/** DEV menu: an hour goes by for the robots that dig, or what is left of the
 *  day. False when none does. */
export function skipDigHour(now = Date.now()): boolean {
  if (robotsDigging(now).size === 0) return false;
  const map = ensureMap();
  const { book, read, world } = readRecords(map, now);
  const then = Math.min(now + 3_600_000, nextRocksAt(now) - 1);
  putBook(map, { ...digOn(book!, then, world).book, at: now }, read);
  return true;
}
