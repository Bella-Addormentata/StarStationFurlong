/**
 * 🤖📦 The loader robots of the room that the player is in, as they are seen there: what they are
 * at, by the room's own notes (loaderDoc.ts), and where each of them walks for that.
 *
 * It is for the eyes alone. The crates move by loaderDoc.ts, on whichever computer keeps the gate:
 * a robot that somebody stands in the way of holds up nothing. Every page walks its own.
 *
 * Pinned by loaderHere.test.ts.
 */

import type * as Y from 'yjs';
import { HAUL_MS, LOADER_IN, haulsIn, loadNoted, loadersIn } from './loaderDoc';
import type { Load } from './loaderDoc';
import { asBay } from './racks';

/** So long a robot that comes late still goes for a crate, ms. */
const LATE_MS = 2 * HAUL_MS;
/** So long after the last one it waits for the next by the gate, or at the rack, ms. */
const LINGER_MS = 20_000;

let at: { doc: Y.Doc; room: string } | null = null;

export function bindLoaderHere(doc: Y.Doc, room: string): void {
  at = { doc, room };
}

const here = (): typeof at => (at && (at.doc as { isDestroyed?: boolean }).isDestroyed !== true ? at : null);

/** How many of the robots here load ferries. */
export const loadersHere = (): number => (here() ? loadersIn(at!.doc) : 0);

/** What the robots here have noted of this ferry… */
export const loadOfFerry = (ship: string): Load | null => (here() ? loadNoted(at!.doc, ship) : null);
/** …and, aboard one, of itself, at the gate where it is. */
export const loadAboard = (): Load | null => (here() ? loadNoted(at!.doc, at!.room) : null);

/** A crate on its way between a rack here and a ferry. */
export interface Errand {
  at: number;
  ship: string;
  /** Out of the rack to the gate, or from there in. */
  way: 'out' | 'in';
  /** The rack, if it stood in one. */
  rack?: string;
  /** …or where it stood on the floor. */
  spot?: { x: number; z: number };
}

/** The rack that a robot set down in what it took up then, if it has by now. */
function rackOf(doc: Y.Doc, since: number): string | undefined {
  for (const [id, last] of doc.getMap('moves')) {
    if (String(last).startsWith(`${LOADER_IN}:${since}:`)) return asBay((doc.getMap('furniture').get(id) as { bay?: unknown } | undefined)?.bay)?.rack;
  }
  return undefined;
}

/** Those that the robots of this room are at, or have just been, by these `ships` that are docked;
 *  the oldest first. */
export function errands(ships: readonly string[], now: number): Errand[] {
  if (!here()) return [];
  const { doc } = at!;
  const isLate = (since: number): boolean => now - since > LINGER_MS + HAUL_MS || since > now + HAUL_MS;
  const out = haulsIn(doc).filter((haul) => !isLate(haul.at) && haul.over !== 'back' && haul.over !== 'off').map(({ at: since, to, was }): Errand => {
    const { bay, x, z } = (was ?? {}) as { bay?: unknown; x?: unknown; z?: unknown };
    const rack = asBay(bay)?.rack;
    return { at: since, ship: to, way: 'out', ...(rack && { rack }), ...(Number.isFinite(x) && Number.isFinite(z) && { spot: { x: x as number, z: z as number } }) };
  });
  const into = ships.flatMap((ship): Errand[] => {
    const { brings } = loadNoted(doc, ship) ?? {};
    if (brings === undefined || isLate(brings)) return [];
    const rack = rackOf(doc, brings);
    return [{ at: brings, ship, way: 'in', ...(rack && { rack }) }];
  });
  return [...out, ...into].sort((a, b) => a.at - b.at);
}

/** What one robot is at, on this page. */
export interface Walk {
  errand: Errand;
  /** On its way to what it takes there, with it, and done. */
  leg: 'to' | 'with' | 'done';
}

/** Which walk each of the `robots` is on next. `arrived`: those that are where their walk had them
 *  go. A robot ends what it has begun, unless that is long over. */
export function nextWalks(was: ReadonlyMap<string, Walk>, robots: readonly string[], all: readonly Errand[], arrived: ReadonlySet<string>, now: number): Map<string, Walk> {
  const next = new Map<string, Walk>();
  const same = (a: Errand, b: Errand): boolean => a.at === b.at && a.ship === b.ship && a.way === b.way;
  const known: Errand[] = [];
  for (const robot of robots) {
    const walk = was.get(robot);
    if (!walk) continue;
    const { errand, leg } = walk;
    known.push(errand);
    if (now - errand.at > LINGER_MS + HAUL_MS) continue;
    next.set(robot, !arrived.has(robot) || leg === 'done' ? walk : { errand, leg: leg === 'to' ? 'with' : 'done' });
  }
  for (const errand of all) {
    // (What another did, or this one before, is not done again: only what is newer than all that.)
    if (now - errand.at > LATE_MS || known.some((one) => same(one, errand) || (one.at > errand.at && one.ship === errand.ship))) continue;
    const free = robots.find((robot) => !next.has(robot)) ?? robots.find((robot) => next.get(robot)!.leg === 'done');
    if (free === undefined) break;
    next.set(free, { errand, leg: 'to' });
    known.push(errand);
  }
  return next;
}

/** Where a robot on this walk goes: to the gate, or to the rack. With one done it goes back for the
 *  next. */
export const goesToGate = ({ errand: { way }, leg }: Walk): boolean => (way === 'out') === (leg === 'with');
