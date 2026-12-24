/**
 * 🫧 The air of the room the player is in, for whatever tells of it, and how
 * many players are there. main.ts counts them once a second and works the air
 * out (stationAir.ts).
 *
 * It takes types only, as powerState.ts does. Pinned by airState.test.ts.
 */

import type { AirHere } from './stationAir';

/** The number of players that was seen most of the last few times counts:
 *  somebody walking through is no crowd, and a link that drops for a moment
 *  changes nothing. */
export const COUNTS = 9;

let air: AirHere | null = null;
let seen: number[] = [];

/** The air of the room the player is in, as last worked out; null: not known,
 *  or in no room. */
export const airHere = (): AirHere | null => air;

export function setAirHere(next: AirHere | null): void {
  air = next;
}

/** So many players are here now, oneself among them. */
export function countPlayers(n: number): void {
  seen = [...seen.slice(1 - COUNTS), n];
}

/** How many players are here. */
export const playersHere = (): number => [...seen].sort((a, b) => a - b)[(seen.length - 1) >> 1] ?? 1;

/** Out of the room: the next one has players and air of its own. */
export function leaveAir(): void {
  air = null;
  seen = [];
}
