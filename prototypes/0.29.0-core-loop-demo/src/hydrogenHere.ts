/**
 * 🔋 Keeps the words on the station's hydrogen right (gasTeller.ts). So does a game
 * on a ship at its dock, which may be drawing the power the station's tanks were
 * filling with. And it takes some out of its tanks for what needs it.
 *
 * (A machine that is swapped for another before the next word on it goes on
 * with what was in the tank: the module has as many as before, and no more
 * hydrogen.)
 *
 * Pinned by hydrogenHere.test.ts.
 */

import { airNow } from './airState';
import { gasTeller } from './gasTeller';
import { laterWord } from './gasWords';
import { hydrogenOut, hydrogenWords, type HydrogenWord } from './hydrogen';
import { gridHere } from './powerState';
import { notePowerInAtlas, readAtlas } from './stationAtlas';
import type { GridPower } from './stationPower';

let tell = gasTeller(hydrogenWords);

const byRoom = (words: Record<string, HydrogenWord>): Record<string, { hydrogen: HydrogenWord }> =>
  Object.fromEntries(Object.entries(words).map(([roomId, hydrogen]) => [roomId, { hydrogen }]));

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. */
export function hydrogenToTell(grid: GridPower | null, now?: number, clock?: number): Record<string, { hydrogen: HydrogenWord }> | null {
  const words = tell(grid ? [...(grid.hydrogen ? [grid.hydrogen] : []), ...(grid.apart ?? []), ...(grid.docked ?? [])] : [], now, clock);
  return words && byRoom(words);
}

/** How much is in the tanks of the station the player is on, in watt-hours; null where it
 *  has none for it, and undefined while its power is not known. */
export function hydrogenHere(): number | null | undefined {
  const grid = gridHere();
  if (!grid) return undefined;
  return grid.hydrogen?.hold ? grid.hydrogen.held : null;
}

/** Take so many watt-hours out of them: all of that, or none (false). As takeCo2 does
 *  (co2Here.ts). */
export function takeHydrogen(amount: number, now = Date.now(), apart = false): boolean {
  airNow(); // (the power is worked out with it)
  const atlas = readAtlas();
  const grid = gridHere();
  const words = [grid?.hydrogen, ...(apart ? grid?.apart ?? [] : [])].reduce<ReturnType<typeof hydrogenOut>>((found, store) =>
    found ?? hydrogenOut(store?.tanks.map((tank) => ({ ...tank, word: laterWord(tank.word, atlas[tank.roomId]?.hydrogen) })) ?? [], amount, now), null);
  if (!words) return false;
  notePowerInAtlas(byRoom(words));
  tell = gasTeller(hydrogenWords);
  airNow();
  return true;
}
