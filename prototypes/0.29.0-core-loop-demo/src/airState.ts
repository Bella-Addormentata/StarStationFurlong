/**
 * 🫧 The air of the station the player is on, for whatever tells of it, and how
 * many players are in the room. main.ts counts them once a second and works the
 * air out (stationAir.ts).
 *
 * It takes types only, as powerState.ts does. Pinned by airState.test.ts.
 */

import type { AirHere } from './stationAir';
import type { AtlasEntry } from './stationAtlas';

/** The number of players that was seen most of the last few times counts:
 *  somebody walking through is no crowd, and a link that drops for a moment
 *  changes nothing. */
export const COUNTS = 9;
/** It takes this many to know: a game that has just come in has not heard of
 *  everybody yet. */
export const COUNTS_NEEDED = 5;

let air: AirHere | null = null;
let station: Record<string, AtlasEntry> | null = null;
let seen: number[] = [];

/** The air as last worked out; null: not known, or in no room. */
export const airHere = (): AirHere | null => air;

/** `from`: what the air, the power and the water were worked out of. */
export function setAirHere(next: AirHere | null, from: Record<string, AtlasEntry> | null = null): void {
  air = next;
  station = from;
}

/** That of the station: what we have down of it, with the latest that the rooms next door know
 *  (🪢 which of its hoses are open, for one). Null: not worked out yet, or in no room. */
export const stationHeard = (): Record<string, AtlasEntry> | null => station;

let look = (): void => {};

/** How main.ts works it out. */
export function setAirLook(how: () => void): void {
  look = how;
}

/** The air as it is now, and not some seconds ago: for what is about to take
 *  something out of it. */
export function airNow(): AirHere | null {
  look();
  return air;
}

/** So many players are in the room now, oneself among them. */
export function countPlayers(n: number): void {
  seen = [...seen.slice(1 - COUNTS), n];
}

/** How many players are in the room: `said`, what the station last heard of it,
 *  until they have been counted. */
export function playersHere(said = 0): number {
  if (seen.length < COUNTS_NEEDED) return Math.max(1, said);
  return [...seen].sort((a, b) => a - b)[(seen.length - 1) >> 1];
}

/** Oneself is about to go, and this many stay. */
export function onlyStay(n: number): void {
  seen = Array<number>(COUNTS).fill(n);
}

/** Out of the room: the next one has players of its own. */
export function leaveAir(): void {
  air = null;
  station = null;
  seen = [];
}
