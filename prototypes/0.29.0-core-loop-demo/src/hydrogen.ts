/**
 * 🔋 Hydrogen, a station's battery.
 *
 * Dorkmo's ask (2026-12-24): "Perhaps we could add a furniture machine for a
 * fuel cell system. This would allow for hydrogen to be used as a battery.
 * Paired with an electrolosis machine".
 *
 * An electrolysis machine takes power its station has to spare, splits water
 * with it and keeps the hydrogen in its tank; while the station is short, its
 * fuel cells make power of that hydrogen. Half of what goes in comes back.
 * Where the power goes, and when, is in stationPower.ts.
 *
 * What a tank holds is worked out from the clock (gasWords.ts), so it fills with
 * nobody there too. It empties only while somebody is on the station.
 * hydrogenHere.ts keeps the words on it right.
 *
 * Pure. Pinned by hydrogen.test.ts.
 */

import { gasWords, heldAt as gasAt, inTank as gasIn, takenOut, type GasTank, type GasWord } from './gasWords';

/** The most power an electrolysis machine takes for hydrogen, in watts for each
 *  slot of a rack that it is worth (stationMachines.ts): one of today's, a medium
 *  one, 4 kW. */
export const SPLIT_W = 2000;
/** What a fuel cell makes of hydrogen for each watt that went into it. */
export const GIVES_BACK = 0.5;
/** What its tank holds for each slot, in the watt-hours a fuel cell makes of it:
 *  five hours to fill, and of a medium one an evening's worth. */
export const TANK_WH = 5000;
/** The most power a fuel cell gives for each slot, in watts. */
export const FUEL_CELL_W = 5000;

/** What one module's tanks held at a time, in the watt-hours a fuel cell makes of
 *  it, and how that changes since, in watts: what goes in, less than nothing for
 *  what goes out. */
export type HydrogenWord = GasWord;
/** One module's tanks: those of the machines that stand in it. */
export type Tank = GasTank;

/** What the tanks hold at `now`. They fill with nobody there too, and empty only
 *  while somebody needs the power. */
export const heldAt = (word: HydrogenWord, now: number): number => gasAt(word, now, 'out');
export const inTank = (tank: Tank, now: number): number => gasIn(tank, now, 'out');
export const hydrogenWords = (tanks: readonly Tank[], rate: number, now: number): Record<string, HydrogenWord> => gasWords(tanks, rate, now, 'out');
export const hydrogenOut = (tanks: readonly Tank[], amount: number, now: number): Record<string, HydrogenWord> | null => takenOut(tanks, amount, now, 'out');
