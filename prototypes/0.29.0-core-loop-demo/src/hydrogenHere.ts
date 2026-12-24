/**
 * 🔋 Keeps the words on the station's hydrogen right (hydrogen.ts), from the
 * room the player is in: every game on a station does, and they agree, since
 * they work it out from the same atlas. So does one on a ship at its dock, which
 * may be drawing the power the station's tanks were filling with. main.ts asks
 * this about every three seconds, and puts what it says in the atlas.
 *
 * (A machine that is swapped for another before the next word on it goes on
 * with what was in the tank: the module has as many as before, and no more
 * hydrogen.)
 *
 * Pinned by hydrogenHere.test.ts.
 */

import { SAID_AGAIN_MS, hydrogenWords, type HydrogenWord } from './hydrogen';
import type { GridPower } from './stationPower';

/** One game puts no two words there sooner after each other than this. And it
 *  says the same again only when that is due anyway, also where another game put
 *  something else in its place: the two don't agree (one of them may be older),
 *  and would go on for good. */
const APART_MS = 10_000;

let last: { said: string; at: number } | null = null;

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. `clock`: one that nobody sets. */
export function hydrogenToTell(
  grid: GridPower | null, now = Date.now(), clock = performance.now(),
): Record<string, { hydrogen: HydrogenWord }> | null {
  const stores = grid ? [...(grid.hydrogen ? [grid.hydrogen] : []), ...(grid.docked ?? [])] : [];
  const words = stores.flatMap(({ tanks, rate }) => Object.entries(hydrogenWords(tanks, rate, now)));
  if (words.length === 0) return null;
  const said = JSON.stringify(stores.map(({ tanks, rate }) => [rate, tanks.map(({ roomId, hold }) => [roomId, hold])]));
  if (last && clock - last.at < (said === last.said ? SAID_AGAIN_MS : APART_MS)) return null;
  last = { said, at: clock };
  return Object.fromEntries(words.map(([roomId, hydrogen]) => [roomId, { hydrogen }]));
}
