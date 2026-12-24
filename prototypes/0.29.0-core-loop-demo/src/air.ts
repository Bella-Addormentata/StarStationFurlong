/**
 * 🫧 Air: how many players a module's life support is enough for.
 *
 * Dorkmo's ask (2026-12-24): "Perhaps a standard module would have a built in
 * system for enough life support for two players, but more than that would
 * require supplementing with resources and machines or plants etc." And for
 * when there are more: "let's just have an air low warning, and maybe causes
 * other systems to be strained due to the redirection to life support, which
 * gets first priority".
 *
 * So air is a balance, as power is (power.ts), and no tank that runs empty: a
 * module comes with air for a few players, and two machines together make it
 * enough for more, wherever on the station they stand. One makes the oxygen,
 * the other takes the carbon out, and players need both. Nobody is ever harmed.
 * Where the air is not enough, life support works harder, and that takes power.
 * stationAir.ts has how a station's modules share.
 *
 * Pure, and of the game's other files it takes types only: power.ts loads it
 * for the news a module gives of itself. Pinned by air.test.ts.
 */

import type { RoomDims } from './floorPlanDoc';
import type { FurnitureKind } from './furniture';

/** What the two machines take for each player they make air for, past what they
 *  use standing idle (power.ts POWER_USE)… */
export const SERVED_W = 750;
/** …and what a module's own life support takes for each one it has no air for,
 *  about twice as much. */
export const STRAIN_W = 2000;

/** How many players a module of this size has air for by itself: two in a
 *  standard one of 2 by 2 tiles and in anything smaller. */
export const builtInAir = ({ cols, rows }: RoomDims): number => Math.max(2, Math.floor((cols * rows) / 2));

/** The two halves of it. */
export type AirPart = 'oxygen' | 'scrubs';

/** How many more players a thing makes oxygen for, or takes the carbon of. */
const GIVES: Partial<Record<FurnitureKind, Partial<Record<AirPart, number>>>> = {
  'electrolysis-machine': { oxygen: 4 },
  'air-scrubber': { scrubs: 4 },
};

/** What a module says of its air. */
export interface AirNews {
  /** How many players past those with air of their own its machines make oxygen
   *  for… */
  oxygen: number;
  /** …and take the carbon of. */
  scrubs: number;
  /** How many players are in it past those it has air for by itself. */
  extra: number;
}

/** What a module of this size has, with these things and so many players in it;
 *  undefined where there is nothing to tell. */
export function airNews(dims: RoomDims, kinds: readonly FurnitureKind[], players: number): AirNews | undefined {
  const air: AirNews = { oxygen: 0, scrubs: 0, extra: Math.max(0, players - builtInAir(dims)) };
  for (const kind of kinds) {
    if (!Object.prototype.hasOwnProperty.call(GIVES, kind)) continue;
    air.oxygen += GIVES[kind]!.oxygen ?? 0;
    air.scrubs += GIVES[kind]!.scrubs ?? 0;
  }
  return air.oxygen + air.scrubs + air.extra > 0 ? air : undefined;
}

/** More players than any module holds. */
const MAX_PLAYERS = 10_000;

const isPlayers = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_PLAYERS;

/** A module's word on its air as read off the wire, or undefined if it makes no
 *  sense. */
export function cleanAir(v: unknown): AirNews | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { oxygen, scrubs, extra } = v as Partial<AirNews>;
  return isPlayers(oxygen) && isPlayers(scrubs) && isPlayers(extra) ? { oxygen, scrubs, extra } : undefined;
}

// ── A crowd ──────────────────────────────────────────────────────────────────

/** Machines stay where they are, and players leave, all at once perhaps, with
 *  nobody there to say so. So a module says again and again that it is crowded,
 *  this often… */
export const CROWD_TOLD_EVERY_MS = 4 * 60_000;
/** …and its word on that counts for this long. */
export const CROWD_COUNTS_MS = 10 * 60_000;

/** Does a word on a crowd given at `at` still count? (One dated ahead by a clock
 *  that is wrong counts for as long as one that is late.) */
export const crowdCounts = (at: number | undefined, now: number): boolean => at !== undefined && Math.abs(now - at) < CROWD_COUNTS_MS;

/** …and is it time to say it again? */
export const crowdToTell = (at: number, now: number): boolean => Math.abs(now - at) >= CROWD_TOLD_EVERY_MS / 2;
