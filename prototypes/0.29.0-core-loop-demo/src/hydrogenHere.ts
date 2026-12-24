/**
 * 🔋 Keeps the words on the station's hydrogen right (hydrogen.ts), from the
 * room the player is in: every game on a station does, and they agree, since
 * they work it out from the same atlas. main.ts asks this about every three
 * seconds, and puts what it says in the atlas.
 *
 * Pinned by hydrogenHere.test.ts.
 */

import { hydrogenWords, type HydrogenWord } from './hydrogen';
import type { GridPower } from './stationPower';

/** One game puts no two words there sooner after each other than this… */
const APART_MS = 10_000;
/** …and does not say the same again until this long after, where another game
 *  put something else in its place: the two don't agree (one of them may be
 *  older), and would go on for good. */
const AGAIN_MS = 600_000;

let last: { said: string; at: number } | null = null;

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. `clock`: one that nobody sets. */
export function hydrogenToTell(
  grid: GridPower | null, now = Date.now(), clock = performance.now(),
): Record<string, { hydrogen: HydrogenWord }> | null {
  if (!grid?.hydrogen) return null;
  const { tanks, rate } = grid.hydrogen;
  const words = Object.entries(hydrogenWords(tanks, rate, now));
  if (words.length === 0) return null;
  const said = JSON.stringify([rate, tanks.map(({ roomId, hold }) => [roomId, hold])]);
  if (last && clock - last.at < (said === last.said ? AGAIN_MS : APART_MS)) return null;
  last = { said, at: clock };
  return Object.fromEntries(words.map(([roomId, hydrogen]) => [roomId, { hydrogen }]));
}
