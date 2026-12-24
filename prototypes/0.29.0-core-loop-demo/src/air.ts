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
 * module comes with air for a few players, a station's modules share it, and two
 * machines together make it enough for more, wherever on the station they stand.
 * One makes the oxygen, the other takes the carbon out, and players need both.
 * Plants do both at once, on racks under lights, as long as they have water.
 * Nobody is ever harmed. Where the air is not enough, life support works harder,
 * and that takes power. stationAir.ts has how a station's modules share.
 *
 * Pure, and of the game's other files it takes types only: power.ts loads it
 * for the news a module gives of itself. Pinned by air.test.ts.
 */

import type { RoomDims } from './floorPlanDoc';
import type { FurnitureKind } from './furniture';
import type { PowerNews } from './power';

/** What the two machines take for each player they make air for, past what they
 *  use standing idle (power.ts POWER_USE)… */
export const SERVED_W = 750;
/** …and what life support takes for each one there is no air for, more than
 *  twice as much. */
export const STRAIN_W = 2000;

/** How many players a module of this size comes with air for: two in a standard
 *  one of 2 by 2 tiles and in anything smaller. */
export const builtInAir = ({ cols, rows }: RoomDims): number => Math.max(2, Math.floor((cols * rows) / 2));

/** The two halves of it. */
export type AirPart = 'oxygen' | 'scrubs';

/** How many more players a thing makes oxygen for, or takes the carbon of. */
const GIVES: Partial<Record<FurnitureKind, Partial<Record<AirPart, number>>>> = {
  'electrolysis-machine': { oxygen: 4 },
  'air-scrubber': { scrubs: 4 },
};

/** How many more players the plants on one rack make air for, all by
 *  themselves. What that takes of the power is what the rack uses anyway. */
export const PLANTS_GIVE = 1;

/** What a module says of its air. */
export interface AirNews {
  /** How many players it comes with air for (builtInAir). */
  builtIn: number;
  /** How many players its machines and plants make oxygen for, on top of that… */
  oxygen: number;
  /** …and take the carbon of. */
  scrubs: number;
  /** How many of those its plants make it for, both halves of it. */
  plants: number;
  /** How many players are in it. */
  players: number;
}

/** What a module of this size says, with these things in it, so many racks whose
 *  plants have water, and so many players. */
export function airNews(dims: RoomDims, kinds: readonly FurnitureKind[], racks: number, players: number): AirNews {
  const plants = racks * PLANTS_GIVE;
  const air: AirNews = { builtIn: builtInAir(dims), oxygen: plants, scrubs: plants, plants, players };
  for (const kind of kinds) {
    if (!Object.prototype.hasOwnProperty.call(GIVES, kind)) continue;
    air.oxygen += GIVES[kind]!.oxygen ?? 0;
    air.scrubs += GIVES[kind]!.scrubs ?? 0;
  }
  return air;
}

/** More players than any module holds. */
const MAX_PLAYERS = 10_000;

const isPlayers = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_PLAYERS;

/** A module's word on its air as read off the wire, or undefined if it makes no
 *  sense. */
export function cleanAir(v: unknown): AirNews | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { builtIn, oxygen, scrubs, plants = 0, players } = v as Partial<AirNews>;
  return isPlayers(builtIn) && isPlayers(oxygen) && isPlayers(scrubs) && isPlayers(plants) && isPlayers(players) && plants <= Math.min(oxygen, scrubs)
    ? { builtIn, oxygen, scrubs, plants, players } : undefined;
}

// ── Who is there ─────────────────────────────────────────────────────────────

/** Machines stay where they are, and players go, also by closing the game, with
 *  nobody there to say so. So a module says again and again how many are in it,
 *  this often… */
export const PLAYERS_TOLD_EVERY_MS = 4 * 60_000;
/** …and its word on that counts for this long. */
export const PLAYERS_COUNT_MS = 10 * 60_000;

/** How many players are in a module by its last word, as long as that counts.
 *  (One dated ahead by a clock that is wrong counts as long as one that is late.) */
export const playersSaid = (news: Pick<PowerNews, 'air' | 'at'> | undefined, now: number): number =>
  (news?.air && news.at !== undefined && Math.abs(now - news.at) < PLAYERS_COUNT_MS ? news.air.players : 0);

/** Is it time to give it again? */
export const playersToTell = (at: number, now: number): boolean => Math.abs(now - at) >= PLAYERS_TOLD_EVERY_MS / 2;
