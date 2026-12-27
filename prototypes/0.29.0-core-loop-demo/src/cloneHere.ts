/**
 * 🧬 What the station the player is on has for clones (cloneCost.ts), added up from its
 * water (waterHere.ts), CO₂ (co2Here.ts) and hydrogen (hydrogenHere.ts).
 *
 * Pinned by cloneHere.test.ts.
 */

import type { CloneStores } from './cloneCost';
import { co2Here } from './co2Here';
import { roomStateHere } from './croupier';
import { hydrogenHere } from './hydrogenHere';
import { vatsHere } from './waterDoc';
import { waterHere } from './waterHere';

/** Null while the room, its air or its power is not known yet. */
export function cloneStoresHere(): CloneStores | null {
  const [co2, hydrogen] = [co2Here(), hydrogenHere()];
  if (!roomStateHere() || co2 === undefined || hydrogen === undefined) return null;
  return { ...vatsHere(), ice: waterHere().forClones, co2: co2 ?? 0, hydrogen: hydrogen ?? 0 };
}
