/**
 * 🤖 `oreRobots` map binding: the book of the robots that dig from this ship
 * (robotDig.ts), and what was taken out of their hoppers.
 *
 * It is in the ship's own room doc:
 *
 *   `book:<game>`           → the book, as that game last wrote it
 *   `took:<hopper>:<pack>`  → all the ore one player's pack ever took out of
 *                             that hopper; the pack has the count (orePack.ts)
 *
 * Nothing is written while the robots simply dig. A game aboard writes the
 * book when a robot joins them or stops, when the ship reaches the rocks or
 * leaves them, when a new day's rocks are up, and when a hopper is emptied.
 * With nobody aboard, whoever comes next works out what was dug meanwhile. Each
 * game (every time a page joins the room) has a key of its own, and clears away
 * the books it has read, so when two write at once the one that is further on
 * counts, in every game.
 *
 * Which robots dig is in the `robot` map (robotDoc.ts), as their routine.
 * Rebinds per join from main.ts, like oreDoc.
 */

import * as Y from 'yjs';
import { ORES, asOreCount, eachOre, mostOre, noOre } from './ore';
import type { OreCount } from './ore';
import { readDug } from './oreDoc';
import { tookAll } from './orePack';
import { RING_DAY_MS, nextRocksAt, ringDay, seamsOfDay } from './ringRocks';
import { MAX_DIGGERS, asDigBook, bookAt, bookIsOld, digOn, doingOf, inHopper, robotOf } from './robotDig';
import type { DigBook, DigCrew, DigRun, DigWorld, Digger, Doing, ShipStay } from './robotDig';
import { readRobotConfig, robotDockPlaced, robotsWorkingOn } from './robotDoc';

/** Most entries one read walks, junk included: many more than a ship has
 *  robots and players. */
const MAX_SCAN = 1024;

let boundDoc: Y.Doc | null = null;
let digMap: Y.Map<unknown> | null = null;
/** The robots as last worked out, and from when to when that stands. */
let seen: { run: DigRun | null; world: DigWorld; from: number } | null = null;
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

/** What the map says: the book, and what came out of the hoppers. */
interface Records {
  book: DigBook | null;
  took: Array<{ key: string; hopper: string; ore: OreCount }>;
}

function readRecords(map: Y.Map<unknown>, now: number): Records {
  const out: Records = { book: null, took: [] };
  let bookKey = '';
  let scanned = 0;
  for (const [key, value] of map.entries()) {
    if (++scanned > MAX_SCAN) break;
    if (key.startsWith('book:')) {
      const book = asDigBook(value, now);
      if (!book || (out.book && (book.at - out.book.at || (key > bookKey ? 1 : -1)) < 0)) continue;
      out.book = book;
      bookKey = key;
      continue;
    }
    const hopper = /^took:(\w{1,16}):\w{1,16}$/.exec(key)?.[1];
    const ore = hopper && asOreCount(value);
    if (ore) out.took.push({ key, hopper, ore });
  }
  return out;
}

function worldOf({ took }: Records): DigWorld {
  return {
    taken: (hopper) => {
      const outOfIt = took.filter((t) => t.hopper === hopper);
      return eachOre((k) => outOfIt.reduce((sum, t) => sum + t.ore[k], 0));
    },
    byHand: (day) => readDug(day, [{ seams: seamsOfDay(day) }]),
  };
}

function look(now: number): NonNullable<typeof seen> {
  if (seen && now >= seen.from && now < (seen.run?.next ?? Infinity)) return seen;
  const records = readRecords(ensureMap(), now);
  const world = worldOf(records);
  return (seen = { run: records.book && digOn(records.book, now, world), world, from: now });
}

/** The robots as of now, or null on a ship where none ever dug. */
export function digNow(now = Date.now()): DigRun | null {
  return look(now).run;
}

const NONE: Readonly<Record<string, number>> = {};

/** Units the robots took of each seam of a day's rocks by now: the same object
 *  for as long as it says the same. */
export function robotsDug(day: number, now = Date.now()): Readonly<Record<string, number>> {
  const book = digNow(now)?.book;
  return book && ringDay(book.at) === day ? book.n : NONE;
}

/** A robot that digs, or did, as of now. */
export interface DiggerView {
  robot: Digger;
  doing: Doing;
  /** What is in its hopper. */
  ore: OreCount;
}

/** The robot of a charging dock, or null for one that never dug. */
export function diggerAt(dock: string, now = Date.now()): DiggerView | null {
  const { run, world } = look(now);
  const robot = run && robotOf(run.book, dock);
  if (!robot) return null;
  const taken = world.taken(robot.hopper);
  return { robot, doing: doingOf(run.book, dock, taken, now), ore: inHopper(robot, taken) };
}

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

/** The robots here that are set to digging, by dock. */
function crewOf(doc: Y.Doc): DigCrew {
  const docks = [...robotsWorkingOn(doc, 'dig')].sort().slice(0, MAX_DIGGERS);
  return new Map(docks.map((dock) => [dock, readRobotConfig(dock)?.ore]));
}

/** What this player's pack took out of the hoppers and the room has no word of
 *  yet, by key: that is written once the pack is (oreHaul.ts emptyHopper), or by
 *  the next visit, should this one be cut off in between. */
function owed(map: Y.Map<unknown>, book: DigBook | null): Array<[string, OreCount]> {
  const { pack, took } = tookAll();
  return Object.values(book?.robots ?? {}).flatMap(({ hopper }): Array<[string, OreCount]> => {
    const known = tookBy(map, hopper, pack);
    const all = mostOre(known, took.get(hopper) ?? noOre());
    return ORES.some(({ kind }) => all[kind] > known[kind]) ? [[tookKey(hopper, pack), all]] : [];
  });
}

const tookKey = (hopper: string, pack: string): string => `took:${hopper}:${pack}`;
const tookBy = (map: Y.Map<unknown>, hopper: string, pack: string): OreCount => asOreCount(map.get(tookKey(hopper, pack))) ?? noOre();

/** The room's word for all that one pack ever took out of a hopper. */
export function tookFrom(hopper: string, pack: string): OreCount {
  return tookBy(ensureMap(), hopper, pack);
}

/**
 * Keep the records: the book, if something has changed about the robots, the
 * ship or the rocks since it was written, and what this player took out of the
 * hoppers. `stay` is where the ship is (devices.ts ringStayHere). Once a second
 * from main.ts tendBuilds, and at once after a robot is told what to do or its
 * hopper is emptied; never on a copy of the room from before.
 */
export function tendRobotDig(stay: ShipStay, now = Date.now()): void {
  const map = ensureMap();
  const doc = map.doc!;
  const records = readRecords(map, now);
  const crew = crewOf(doc);
  const more = owed(map, records.book);
  if (more.length === 0 && !bookIsOld(records.book, crew, stay, now)) return;
  // The robots dug till now with the hoppers as they were, so the book comes
  // first, whatever was taken out since.
  const book = bookAt(records.book, now, {
    crew, stay, world: worldOf(records),
    standing: (dock) => robotDockPlaced(doc, dock),
    hopperName: () => `h${Math.random().toString(36).slice(2, 10)}`,
  });
  doc.transact(() => {
    putBook(map, book, records);
    for (const [key, all] of more) map.set(key, all);
  });
}

/** Write the book in place of all those that were read, and clear away what was
 *  taken out of hoppers that are no longer in it. */
function putBook(map: Y.Map<unknown>, book: DigBook, { took }: Records): void {
  const hoppers = new Set(Object.values(book.robots).map((r) => r.hopper));
  const mine = `book:${map.doc!.clientID}`;
  map.doc!.transact(() => {
    for (const key of [...map.keys()]) if (key.startsWith('book:') && key !== mine) map.delete(key);
    for (const { key, hopper } of took) if (!hoppers.has(hopper)) map.delete(key);
    map.set(mine, book);
  });
}

/** DEV menu: an hour goes by for the robots that dig, or what is left of the
 *  day. False when none does. */
export function skipDigHour(now = Date.now()): boolean {
  if (robotsDigging(now).size === 0) return false;
  const map = ensureMap();
  const records = readRecords(map, now);
  const then = Math.min(now + 3_600_000, nextRocksAt(now) - 1);
  putBook(map, { ...digOn(records.book!, then, worldOf(records)).book, at: now }, records);
  return true;
}
