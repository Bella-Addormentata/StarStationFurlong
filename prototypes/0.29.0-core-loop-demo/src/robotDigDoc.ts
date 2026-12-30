/**
 * 🤖 `oreRobots` map binding: the book of the robots that dig from this ship
 * (robotDig.ts), and what was taken out of their hoppers.
 *
 * It is in the ship's own room doc:
 *
 *   `book:<game>`                       → the book, as that game last wrote it
 *   `took:<game>:<pack>:<ship>:<dock>`  → all the ore one player's pack ever took
 *                                         out of the hopper of that dock's robot,
 *                                         as that game last knew; the pack has the
 *                                         count too (orePack.ts)
 *
 * Nothing is written while the robots simply dig. A game aboard writes the
 * book when a robot joins them or stops, when the ship reaches the rocks or
 * leaves them, when it is made longer or shorter, when there is more or less in
 * its crates or of its building materials, when a new day's rocks are up, and when
 * a hopper is emptied.
 * With nobody aboard, whoever comes next works out what was dug meanwhile.
 *
 * Each game (every time a page joins the room) has keys of its own, and clears
 * away the books it has read, and the counts of a pack that it has a higher one
 * for. Where games wrote without having heard of each other there are several,
 * and every game reads the same out of them all: one book (robotDig.ts
 * mergeBooks), and the highest count for each pack, which a player may have open
 * in two tabs. A robot stays in the book, and what was taken out of its hopper
 * in the map, also when its dock is long gone: the same one may come back, and a
 * game that has not heard that it went may still have ore in it, or empty it
 * once more. The ship is the name that the book has for it. Two games that each
 * began a book have one each, and one made of the two keeps both: then the same
 * pack may have a count for either, and all of that came out of the one hopper.
 *
 * Which robots dig is in the `robot` map (robotDoc.ts), as their routine, how
 * big the ship is in `floorPlan` (floorPlanDoc.ts), what its crates have in them
 * in `crates` (cratesDoc.ts), and what it has of building materials in
 * `moduleBuild` (moduleBuildDoc.ts). Rebinds per join from main.ts, like oreDoc.
 *
 * 🚏 A ferry with mining robots has its book kept with nobody aboard, too: by whoever keeps the
 * gates that it calls at (gateKeeper.ts), on its own doc (tendRobotDigIn).
 */

import * as Y from 'yjs';
import { asCargo, partsIn } from './cargo';
import type { Cargo } from './cargo';
import { MOST_CRATED } from './crates';
import { allInCrates, loadInCans } from './cratesDoc';
import { DEFAULT_DIMS, isRoomDims } from './floorPlanDoc';
import { ORES, asOreCount, lessOre, moreOre, mostOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { spareIn } from './moduleBuildDoc';
import { readDug } from './oreDoc';
import { tookAll } from './orePack';
import { ROCK_DAY_MS, nextRocksAt, rockDay, seamsOfDay } from './oreRocks';
import {
  MAX_DIGGERS, asDigBook, bookAt, bookIsOld, digBookRecord, digOn, doingOf, inHopper, loadLimit, loadOf, mergeBooks, movedTo, robotOf, siteOf,
} from './robotDig';
import type { DigBook, DigCrew, DigRun, DigWorld, Digger, Doing, ShipLoad, ShipNow, ShipStay } from './robotDig';
import { robotConfigIn, robotIsIn, robotsWorkingOn } from './robotDoc';
import type { DigSite } from './stations';

/** With more books than this they are written down as one, so that there never are
 *  many to read. */
const MANY_BOOKS = 16;
/** How far ahead of this game's clock a book may be. A ship on its way to the
 *  rocks is a minute or two from them; the rest is for a clock that is wrong,
 *  even about the day. */
const MAX_AHEAD_MS = 2 * ROCK_DAY_MS;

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

/** The doc of the ship that this is bound to. */
export const digDoc = (): Y.Doc => ensureMap().doc!;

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
  /** The keys of those. */
  read: string[];
  world: DigWorld;
}

/** What each game wrote, by its key. */
function booksIn(map: Y.Map<unknown>): Array<{ key: string; book: DigBook }> {
  return [...map.entries()].flatMap(([key, value]) => {
    const book = key.startsWith('book:') ? asDigBook(value) : null;
    return book ? [{ key, book }] : [];
  });
}

const lastBookIn = (doc: Y.Doc): DigBook | undefined =>
  booksIn(doc.getMap('oreRobots')).map(({ book }) => book).reduce<DigBook | undefined>((last, book) => (last && last.at >= book.at ? last : book), undefined);

/** The day from which the robots' digging is worked out, so that what the players
 *  cut by hand since is still needed for it: Infinity with none at work. */
export function digsSince(): number {
  const atWork = booksIn(ensureMap()).filter(({ book }) => Object.values(book.robots).some((r) => r.works));
  return Math.min(...atWork.map(({ book }) => rockDay(book.at)));
}

function readRecords(map: Y.Map<unknown>, now: number): Records {
  const books = booksIn(map).map(({ key, book }) => ({ key, book: inTime(key, book, now) }));
  const world: DigWorld = {
    taken: takenIn(map),
    byHand: (day, site) => readDug(day, [{ seams: seamsOfDay(day, site) }], {}, map.doc!),
  };
  // The earliest first, and those of one moment in the same order everywhere.
  books.sort((a, b) => a.book.at - b.book.at || (a.key < b.key ? -1 : 1));
  return { book: mergeBooks(books.map(({ book }) => book), world), read: books.map(({ key }) => key), world };
}

/** All that one pack ever took out of a hopper, and the keys that have it. */
interface Taking {
  dock: string;
  all: OreCount;
  keys: string[];
}

/** What came out of the hoppers, by pack and hopper: `<pack>:<ship>:<dock>`. */
function takings(map: Y.Map<unknown>): Map<string, Taking> {
  const out = new Map<string, Taking>();
  for (const [key, value] of map.entries()) {
    const [, by, dock] = /^took:\w{1,16}:(\w{1,16}:\w{1,16}:(.*))$/s.exec(key) ?? [];
    const all = by === undefined ? null : asOreCount(value);
    if (!all) continue;
    const known = out.get(by) ?? { dock, all, keys: [] };
    out.set(by, { dock, all: mostOre(known.all, all), keys: [...known.keys, key] });
  }
  return out;
}

/** All the ore that ever came out of the hopper of a dock's robot, whoever took
 *  it. */
function takenIn(map: Y.Map<unknown>): DigWorld['taken'] {
  const taken = new Map<string, OreCount>();
  for (const { dock, all } of takings(map).values()) taken.set(dock, moreOre(taken.get(dock) ?? noOre(), all));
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
  return run && rockDay(run.book.at) === day ? run.dug : NONE;
}

/** A robot that digs, or did, as of now. */
export interface DiggerView {
  robot: Digger;
  doing: Doing;
  /** The seam it is at, if it digs. */
  seam?: string;
  /** What is in its hopper. */
  ore: OreCount;
  /** What the players' packs know that hopper by. */
  hopper: string;
  /** Among whose rocks the ship is, or on its way there. */
  site?: DigSite;
}

/** The robot of a charging dock, or null for one that never dug. */
export function diggerAt(dock: string, now = Date.now()): DiggerView | null {
  const run = digNow(now);
  const robot = run && robotOf(run.book, dock);
  if (!robot) return null;
  const { book, digging } = run;
  const doing = doingOf(run, dock, now);
  return {
    robot, doing, seam: doing === 'digging' ? digging.get(dock) : undefined,
    ore: inHopper(robot), hopper: hopperOf(book, dock), site: siteOf(book) ?? undefined,
  };
}

/** What the players' packs know a hopper by. */
const hopperOf = (book: DigBook, dock: string): string => `${book.ships[0]}:${dock}`;

/** The seam that each robot is at as of now, by its dock: those that dig. */
export function robotsDigging(now = Date.now()): ReadonlyMap<string, string> {
  const run = digNow(now);
  // Those on their way there have yet to start.
  return run && run.book.at <= now ? run.digging : new Map();
}

/** 📦 What the ship has aboard beside the robots' ore: units of ore in its crates, 🛢️ what is
 *  in its gas cans, in units like those, 🧱 and building materials, in crates or not, that no
 *  build aboard will use. (What one will is as good as part of the ship, or a small one could
 *  never get enough aboard to be made longer.) Where nobody can tell how many those are, they
 *  are more than any ship can carry. */
function besides(doc: Y.Doc): { crates: number; parts: number; cargo: number; cans: number } {
  const [crated, spare] = [allInCrates(doc), spareIn(doc)];
  const made = asCargo(partsIn(crated));
  const units = (...of: Cargo[]): number => Math.min(MOST_CRATED, of.reduce((sum, cargo) => sum + oreTotal(cargo), 0));
  const [crates, parts] = [units(lessOre(crated, made)), spare ? units(made, asCargo(spare)) : MOST_CRATED];
  return { crates, parts, cargo: Math.min(MOST_CRATED, crates + parts), cans: loadInCans(doc) };
}

/** What the ship has in its hoppers as of now, in its crates and gas cans, and of building
 *  materials. */
export const shipLoad = (now = Date.now()): ShipLoad => loadIn(ensureMap().doc!, digNow(now)?.book.robots);

/** The same of any ship's doc: with what was in its hoppers as somebody last wrote that down, which
 *  is all there is while it is docked. */
export function loadIn(doc: Y.Doc, robots: DigBook['robots'] = lastBookIn(doc)?.robots ?? {}): ShipLoad {
  const { crates, parts, cargo, cans } = besides(doc);
  return {
    robots: Object.values(robots).filter((r) => r.works).length,
    units: loadOf({ robots, cargo, cans }),
    crates, parts, ...(cans > 0 && { cans }),
    limit: loadLimit(tilesOf(doc)),
  };
}

/** When a robot's hopper will be full, and when the ship will have all it can
 *  carry, if all goes on as it is: undefined for what is so already, or won't be
 *  for days. */
export function fullAt(dock: string, now = Date.now()): { hopper?: number; ship?: number } {
  const { run, world } = look(now);
  if (!run) return {};
  const { filled, laden } = digOn(run.book, now + 2 * ROCK_DAY_MS, world);
  return { hopper: filled.get(dock), ship: laden };
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** The robots here that are set to digging, by dock. (One called `__proto__`
 *  can't be kept in a book.) */
function crewOf(doc: Y.Doc): DigCrew {
  const docks = [...robotsWorkingOn(doc, 'dig')].filter((dock) => dock !== '__proto__').sort().slice(0, MAX_DIGGERS);
  return new Map(docks.map((dock) => [dock, robotConfigIn(doc, dock)?.ore]));
}

/** Tiles of floor that the ship says it has: not what a player's list of rooms
 *  says while it doesn't (floorPlanDoc.ts readRoomDims), as every game aboard has
 *  to come to the same. */
function tilesOf(doc: Y.Doc): number {
  const dims = doc.getMap('floorPlan').get('dims');
  const { cols, rows } = isRoomDims(dims) ? dims : DEFAULT_DIMS;
  return cols * rows;
}

/** What this player's pack took out of the hoppers and the room has no word of
 *  yet, by key, each with the keys it is for: that is written once the pack is
 *  (oreHaul.ts emptyHopper), or by the next visit, should this one be cut off in
 *  between. */
function owed(map: Y.Map<unknown>, book: DigBook | null): Array<{ key: string; all: OreCount; instead: string[] }> {
  if (!book) return [];
  const { pack, took } = tookAll();
  const known = takings(map);
  const names = new Set(book.ships);
  return [...took].flatMap(([hopper, count]) => {
    const [, ship, dock] = /^(\w+):(.*)$/s.exec(hopper) ?? [];
    // Another ship's, or of a robot that this one has yet to hear of.
    if (!names.has(ship) || !robotOf(book, dock)) return [];
    const { all: before, keys } = known.get(`${pack}:${hopper}`) ?? { all: noOre(), keys: [] };
    const all = mostOre(before, count);
    return ORES.some(({ kind }) => all[kind] > before[kind]) ? [{ key: `took:${map.doc!.clientID}:${pack}:${hopper}`, all, instead: keys }] : [];
  });
}

/** The room's word for all that one pack ever took out of a hopper. */
export const tookFrom = (hopper: string, pack: string): OreCount => tookIn(ensureMap().doc!, hopper, pack);

/**
 * Keep the records: the book, if something has changed about the robots, the
 * ship or the rocks since it was written, and what this player took out of the
 * hoppers. `stay` is where the ship is (devices.ts digStayHere). Once a second,
 * as something changes that this goes by (devices.ts watchMiners), and as a
 * hopper is emptied; never on a copy of the room from before.
 */
export function tendRobotDig(stay: ShipStay, now = Date.now()): void {
  const map = ensureMap();
  tend(map, stay, now, (was) => owed(map, was));
}

/** The same for any ship's doc, with nobody's pack to go by. Was there anything to write? */
export const tendRobotDigIn = (doc: Y.Doc, stay: ShipStay, now = Date.now()): boolean => tend(doc.getMap('oreRobots'), stay, now, () => []);

const shipNow = (doc: Y.Doc, stay: ShipStay): ShipNow => {
  const { cargo, cans } = besides(doc);
  return { crew: crewOf(doc), stay, tiles: tilesOf(doc), cargo, cans, hasDock: (dock) => robotIsIn(doc, dock) };
};

function tend(map: Y.Map<unknown>, stay: ShipStay, now: number, out: (was: DigBook | null) => ReturnType<typeof owed>): boolean {
  const doc = map.doc!;
  const { book: was, read, world } = readRecords(map, now);
  const ship = shipNow(doc, stay);
  const taken = out(was);
  if (taken.length === 0 && read.length <= MANY_BOOKS && !bookIsOld(was, ship, now)) return false;
  doc.transact(() => {
    for (const { key, all, instead } of taken) write(map, key, all, instead);
    putBook(map, bookAt(was, now, {
      ...ship,
      world: { ...world, taken: takenIn(map) },
      name: () => `s${Math.random().toString(36).slice(2, 10)}`,
    }), read);
  });
  return true;
}

// ── 🚏 A ferry that stays there until its robots are done (digStop.ts) ────────

/** When the last unit comes in that a ship's robots bring in from now on, or from when it is among
 *  the rocks, up to `most`: that, if they are still at it by then. Null: none does any more. */
export function digsUntil(doc: Y.Doc, stay: ShipStay, most: number, now = Date.now()): number | null {
  const { book: was, world } = readRecords(doc.getMap('oreRobots'), now);
  const ship = shipNow(doc, stay);
  if (ship.crew.size === 0) return null;
  const { digging, last } = digOn(bookAt(was, now, { ...ship, world, name: () => 's' }), most, world);
  return digging.size > 0 ? most : last ?? null;
}

// ── 📦 What the robots put in crates themselves (hoppers.ts) ──────────────────

/** The robots of any ship that are set to digging, by dock, each with what it is at and what is in
 *  its hopper as of now. */
export function hoppersIn(doc: Y.Doc, now = Date.now()): Array<{ dock: string; doing: Doing; ore: OreCount; hopper: string }> {
  const { book: was, world } = readRecords(doc.getMap('oreRobots'), now);
  if (!was) return [];
  const run = digOn(was, now, world);
  return Object.entries(run.book.robots).filter(([, { works }]) => works).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([dock, robot]) => ({ dock, doing: doingOf(run, dock, now), ore: inHopper(robot), hopper: hopperOf(run.book, dock) }));
}

/** All that one pack ever took out of a hopper, by any ship's doc… */
export const tookIn = (doc: Y.Doc, hopper: string, pack: string): OreCount => takings(doc.getMap('oreRobots')).get(`${pack}:${hopper}`)?.all ?? noOre();
/** …and the room's word for it from now on, out of what the robot has by then. So the book goes up to then
 *  first (with tendRobotDigIn it has the word, too): one from hours ago would else have the hopper empty
 *  all that time, and full again now. */
export function noteTook(doc: Y.Doc, hopper: string, pack: string, all: OreCount, now: number): void {
  const map = doc.getMap('oreRobots');
  const { book, read, world } = readRecords(map, now);
  doc.transact(() => {
    if (book) putBook(map, digOn(book, now, world).book, read);
    write(map, `took:${doc.clientID}:${pack}:${hopper}`, all, takings(map).get(`${pack}:${hopper}`)?.keys ?? []);
  });
}

/** Write a value under a key of this game's own, in place of those it stands
 *  for. */
function write(map: Y.Map<unknown>, mine: string, value: DigBook | OreCount, instead: readonly string[]): void {
  map.doc!.transact(() => {
    for (const key of instead) if (key !== mine) map.delete(key);
    map.set(mine, value);
  });
}

/** Write the book in place of all those that it was read from. */
function putBook(map: Y.Map<unknown>, book: DigBook, read: readonly string[]): void {
  write(map, `book:${map.doc!.clientID}`, digBookRecord(book), read);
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
