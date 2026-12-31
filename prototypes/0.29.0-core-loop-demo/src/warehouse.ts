/**
 * 🏬 The racks of a room as a warehouse (racks.ts): who may put something in them, how much of
 * that is for the room, and what went in and out.
 *
 * Who may edit the room says so, once for all the racks in it. Until then everybody may use
 * them, for free. The room's share is of ore and ice only, 1 unit in 10 at most, and players see
 * it before they press the button. Taking something out costs nothing, ever, and it is for
 * whoever may open the crate, even if they may put nothing in any more.
 *
 * Pure: no DOM, no docs. Pinned by warehouse.test.ts.
 */

import type { Cargo } from './cargo';
import { MOST_CRATED, asNamed, isCrate, isShelf } from './crates';
import type { Named } from './crates';
import { ORES, asOreCount, eachOre, moreOre, noOre, oreList, oreTotal } from './ore';
import type { OreCount } from './ore';

/** One unit in so many is for the room, or none. */
export type Share = 0 | 10 | 20;
export const SHARES: readonly Share[] = [0, 20, 10];
export const asShare = (value: unknown): Share => SHARES.find((share) => share === value) ?? 0;

/** The units of ore and ice in it: the room gets nothing of building materials, which are some
 *  room's already. */
export const oreIn = (cargo: Cargo): number => ORES.reduce((sum, { kind }) => sum + cargo[kind], 0);

/** What a unit is for the room is counted in so many parts of one: a whole number of them for each
 *  share. */
export const PARTS = 20;

/** How many units are for the room if a player puts in so many, and for how many parts that
 *  counts. `tally`: what came to it of all that they put in before, in such parts, and `gave`: the
 *  units that it got of that. (So it is every twentieth, whether they put them in one by one or at
 *  once, and into however many crates. What they gave twice, at two computers that had lost touch
 *  with each other, goes off what comes next. What they gave too little of nobody asks for.) */
export function dueOf(share: Share, { tally, gave }: { tally: number; gave: number }, units: number): { due: number; parts: number } {
  const parts = share === 0 ? 0 : Math.max(0, units) * PARTS / share;
  return { due: Math.max(0, Math.floor((tally + parts) / PARTS) - Math.max(gave, Math.floor(tally / PARTS))), parts };
}

/** So many units out of this, of the ore that there is the most of first. */
export function outOf(ore: OreCount, units: number): OreCount {
  const most = [...ORES].sort((a, b) => ore[b.kind] - ore[a.kind]).map(({ kind }) => kind);
  let left = units;
  const took = Object.fromEntries(most.map((kind) => {
    const some = Math.min(left, ore[kind]);
    left -= some;
    return [kind, some];
  }));
  return eachOre((kind) => took[kind]);
}

// ── In words ─────────────────────────────────────────────────────────────────

/** To a player who may put nothing in the racks of a room. */
export const NOT_FOR_YOU = 'The racks here are not for you to put something in. This room’s owner says who may.';

/** To one who may, before they do; '' where the room gets nothing. */
export const shareWords = (share: Share): string => (share === 0 ? '' : `Of every ${share} units of ore and ice that you put in, 1 is for this room.`);

/** To who may edit the room, once there is something for it. */
export const shareNews = (ore: OreCount): string => `🏬 This room got ${oreList(ore)} as its share of what others put in its racks. You can take that out at any rack, or on the PACK page of your phone.`;

/** How much that comes to of what goes in now, `of` being what that is; '' for none. */
export const dueWords = (due: number, of: string): string => (due === 0 ? '' : `${due} ${due === 1 ? 'unit' : 'units'} of ${of} ${due === 1 ? 'is' : 'are'} for this room.`);

/** All that a player is told before they put something in a rack: `what` goes in, how many units of
 *  that are for the room, and for which share. The button has it with it, and the press does that
 *  or nothing, whatever holds by the time it is its turn. */
export const quoteOf = (what: string | number, due: number, share: Share): string => [what, due, share].join('/');

// ── What went in and out ─────────────────────────────────────────────────────

/** What a player did at a rack: they put something `in` a crate there or took something `out`
 *  of one, or they `put` the crate itself in the rack or `took` it out, with this in it. */
export interface Line {
  did: 'in' | 'out' | 'put' | 'took';
  /** When, ms. */
  at: number;
  crate: string;
  /** In which bay that was (racks.ts). */
  no: number;
  what: Cargo;
  /** How many units of it were for the room. */
  share: number;
}

/** What one player did there last, the oldest first. */
export interface Log {
  by: Named;
  lines: readonly Line[];
}

/** As many of them are kept for each player, at each rack… */
const MOST_KEPT = 8;
/** …and as many are shown of all players together. */
const MOST_SHOWN = 12;
/** What goes in or out bit by bit within this time is one line, ms. */
const AT_ONCE = 10 * 60_000;

/** What there is to keep once the player did this as well. */
export function noted(lines: readonly Line[], line: Line): Line[] {
  const last = lines.at(-1);
  const on = last && (line.did === 'in' || line.did === 'out') && last.did === line.did && last.crate === line.crate && last.no === line.no
    && Math.abs(line.at - last.at) < AT_ONCE;
  return [...(on ? lines.slice(0, -1) : lines), on ? { ...line, what: moreOre(last.what, line.what), share: last.share + line.share } : line].slice(-MOST_KEPT);
}

/** What all of them did there, the newest first. */
export const newest = (logs: readonly Log[]): Array<Line & Pick<Log, 'by'>> =>
  logs.flatMap(({ by, lines }) => [...lines].reverse().map((line) => ({ ...line, by }))).sort((a, b) => b.at - a.at).slice(0, MOST_SHOWN);

// ── What others wrote ────────────────────────────────────────────────────────

const isUnits = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function asLine(value: unknown): Line | null {
  const { did, at, crate, no, what: moved, share } = (value ?? {}) as Partial<Record<keyof Line, unknown>>;
  const [done, what] = [(['in', 'out', 'put', 'took'] as const).find((one) => one === did), asOreCount(moved, MOST_CRATED) ?? noOre()];
  if (!done || !Number.isFinite(at) || typeof crate !== 'string' || !(isCrate(crate) || isShelf(crate)) || !isUnits(no)) return null;
  if ((done === 'in' || done === 'out') && oreTotal(what) === 0) return null;
  return { did: done, at: at as number, crate, no, what, share: isUnits(share) ? share : 0 };
}

/** A player's log out of a room's record, or null for anything else. */
export function asLog(value: unknown): Log | null {
  const { by, lines } = (value ?? {}) as Partial<Record<keyof Log, unknown>>;
  const who = asNamed(by);
  return who && Array.isArray(lines) ? { by: who, lines: lines.slice(-MOST_KEPT).map(asLine).filter((line) => line !== null) } : null;
}
