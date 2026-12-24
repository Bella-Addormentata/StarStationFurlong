/**
 * 🌫️ Keeps the words on the station's CO₂ right (gasTeller.ts).
 *
 * Pinned by co2Here.test.ts.
 */

import { co2Words } from './co2';
import { gasTeller } from './gasTeller';
import type { GasWord } from './gasWords';
import type { AirHere } from './stationAir';

const tell = gasTeller(co2Words);

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. */
export function co2ToTell(air: AirHere | null, now?: number, clock?: number): Record<string, { co2: GasWord }> | null {
  const words = tell(air?.co2 ? [air.co2] : [], now, clock);
  return words && Object.fromEntries(Object.entries(words).map(([roomId, co2]) => [roomId, { co2 }]));
}
