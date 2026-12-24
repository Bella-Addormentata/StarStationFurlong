/**
 * 🌫️ Keeps the words on the station's CO₂ right (gasTeller.ts), and takes some out of
 * its tanks for what needs it.
 *
 * Pinned by co2Here.test.ts.
 */

import { airHere, setAirHere } from './airState';
import { co2Out, co2Words, inCo2Tank, wholeCo2 } from './co2';
import { gasTeller } from './gasTeller';
import { laterWord, type GasWord } from './gasWords';
import type { AirHere } from './stationAir';
import { notePowerInAtlas, readAtlas } from './stationAtlas';

const tell = gasTeller(co2Words);

const byRoom = (words: Record<string, GasWord>): Record<string, { co2: GasWord }> =>
  Object.fromEntries(Object.entries(words).map(([roomId, co2]) => [roomId, { co2 }]));

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. */
export function co2ToTell(air: AirHere | null, now?: number, clock?: number): Record<string, { co2: GasWord }> | null {
  const words = tell(air?.co2 ? [air.co2] : [], now, clock);
  return words && byRoom(words);
}

/** How many whole units are in the tanks of the station the player is on; null where it
 *  has none for it, and undefined while its air is not known. */
export function co2Here(): number | null | undefined {
  const air = airHere();
  if (!air) return undefined;
  return air.co2?.hold ? wholeCo2(air.co2.held) : null;
}

/** Take so many units out of them: all of that, or none (false). */
export function takeCo2(units: number, now = Date.now()): boolean {
  const air = airHere();
  if (!air?.co2) return false;
  // Somebody else may have been first, since that was worked out.
  const atlas = readAtlas();
  let tanks = air.co2.tanks.map((tank) => ({ ...tank, word: laterWord(tank.word, atlas[tank.roomId]?.co2) }));
  const words = co2Out(tanks, units, now);
  if (words) {
    notePowerInAtlas(byRoom(words));
    tanks = tanks.map((tank) => ({ ...tank, word: words[tank.roomId] ?? tank.word }));
  }
  setAirHere({ ...air, co2: { ...air.co2, tanks, held: tanks.reduce((sum, tank) => sum + inCo2Tank(tank, now), 0) } });
  return words !== null;
}
