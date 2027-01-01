/**
 * 🌫️ CO₂: what the players breathe out, and an air scrubber takes out of the air
 * (air.ts).
 *
 * Dorkmo's idea (2026-12-24): "Perhaps we should split fuel tanks into different
 * elements? Hydrogen, oxygen, and maybe a tank for co2? Perhaps a water tank?"
 *
 * Without a tank for it all of it goes out into space. The CO₂ tanks outside
 * (hullTank.ts) keep it, those of all the modules joined for good together. One
 * unit of it is what a player breathes out in an hour, 🧊 what comes of one unit of CO₂ ice (co2IceHere.ts), 🌱 and what puts the plants
 * on a rack an hour ahead (plants.ts).
 *
 * What a tank holds is worked out from the clock (gasWords.ts). It fills only while
 * somebody is aboard. co2Here.ts keeps the words on it right.
 *
 * Pure. Pinned by co2.test.ts.
 */

import { gasWords, inTank, takenOut, type GasTank, type GasWord } from './gasWords';

/** A unit in the figures of the tanks: they are whole numbers, and several tanks
 *  share what one player breathes out. */
export const CO2_UNIT = 1000;

/** The whole units there are in so much of it. */
export const wholeCo2 = (n: number): number => Math.floor(n / CO2_UNIT + 1e-6);

export const inCo2Tank = (tank: GasTank, now: number): number => inTank(tank, now, 'in');
export const co2Words = (tanks: readonly GasTank[], rate: number, now: number): Record<string, GasWord> => gasWords(tanks, rate, now, 'in');
export const co2Out = (tanks: readonly GasTank[], units: number, now: number): Record<string, GasWord> | null => takenOut(tanks, units * CO2_UNIT, now, 'in');

/** 🧊 The CO₂ ice in the player's pack, and how much more CO₂ the tanks of the module that they are in
 *  take: null where it has none, and while that is not known. */
export interface Co2IceHere {
  ice: number;
  room: number | null;
}
/** How much of it can go in. */
export const thaws = ({ ice, room }: Co2IceHere): number => Math.min(ice, room ?? 0);
