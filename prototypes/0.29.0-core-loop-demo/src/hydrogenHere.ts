/**
 * 🔋 Keeps the words on the station's hydrogen right (gasTeller.ts). So does a game
 * on a ship at its dock, which may be drawing the power the station's tanks were
 * filling with.
 *
 * (A machine that is swapped for another before the next word on it goes on
 * with what was in the tank: the module has as many as before, and no more
 * hydrogen.)
 *
 * Pinned by hydrogenHere.test.ts.
 */

import { gasTeller } from './gasTeller';
import { hydrogenWords, type HydrogenWord } from './hydrogen';
import { gridHere } from './powerState';
import type { GridPower } from './stationPower';

const tell = gasTeller(hydrogenWords);

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. */
export function hydrogenToTell(grid: GridPower | null, now?: number, clock?: number): Record<string, { hydrogen: HydrogenWord }> | null {
  const words = tell(grid ? [...(grid.hydrogen ? [grid.hydrogen] : []), ...(grid.docked ?? [])] : [], now, clock);
  return words && Object.fromEntries(Object.entries(words).map(([roomId, hydrogen]) => [roomId, { hydrogen }]));
}

/** How much is in the tanks of the station the player is on, in watt-hours; null where it
 *  has none for it, and undefined while its power is not known. */
export function hydrogenHere(): number | null | undefined {
  const grid = gridHere();
  if (!grid) return undefined;
  return grid.hydrogen?.hold ? grid.hydrogen.held : null;
}
