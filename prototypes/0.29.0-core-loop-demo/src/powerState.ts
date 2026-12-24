/**
 * ⚡ Whether the room the player is in has enough power, for whatever stands in
 * it (furniture.ts, world.ts) and whatever tells of it (the wall computer, the
 * doors' panels).
 *
 * main.ts works the grid out from the station atlas and leaves it here
 * (powerHere.ts). A shortage counts once it has lasted a moment: a room that is
 * just being joined, or a ship that is just docking, puts no lights out.
 * Enough power counts at once.
 *
 * It takes types only: furniture.ts loads it. Pinned by powerState.test.ts.
 */

import type { GridPower } from './stationPower';

/** How long a shortage lasts before the lights go down. */
export const SHORT_FOR_MS = 3000;
/** The longest a round that is on then goes on without power. */
export const LAST_ROUND_MS = 120_000;

let grid: GridPower | null = null;
/** On a clock that nobody sets (performance.now). */
let shortSince: number | null = null;

/** The grid of the room the player is in, as last worked out; null: not known,
 *  or in no room. */
export const gridHere = (): GridPower | null => grid;

export function setGridHere(next: GridPower | null, now = performance.now()): void {
  grid = next;
  if (!next || next.short === 0) shortSince = null;
  else shortSince ??= now;
}

/** Too little power here: the lights are dim, and the machines are off. */
export const lowPower = (now = performance.now()): boolean => shortSince !== null && now - shortSince >= SHORT_FOR_MS;

/** …and may a round that is on still be played to its end? */
export const lastRounds = (now = performance.now()): boolean =>
  lowPower(now) && now - shortSince! < SHORT_FOR_MS + LAST_ROUND_MS;
