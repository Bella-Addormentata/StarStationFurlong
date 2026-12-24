/**
 * 🍅 At a plant rack: picking what is ripe, and giving the rest CO₂ (plants.ts). Anybody
 * in the room may, once its state has come in: until then the copy here may be from
 * before somebody else did ('coming').
 *
 * Pinned by plantsHere.test.ts.
 */

import { co2Here, takeCo2 } from './co2Here';
import { roomStateHere } from './croupier';
import { pickedAt, ripeOf, withCo2, type CropName } from './plants';
import { noteShelves, sownOn } from './waterDoc';

/** Pick one crop of a rack; false where it is not ripe, as somebody else was first. */
export function pickCrop(rack: string, name: CropName, now = Date.now()): boolean | 'coming' {
  if (!roomStateHere()) return 'coming';
  const crop = ripeOf(sownOn(rack), now).find((ripe) => ripe.name === name);
  if (crop) noteShelves(rack, { [name]: pickedAt(crop, now) });
  return crop !== undefined;
}

/** 🌫️ Give those that still grow CO₂ out of the tanks outside, as much as withCo2 says;
 *  false where there is nothing to give, or not as much any more. */
export function feedPlants(rack: string, now = Date.now()): boolean | 'coming' {
  if (!roomStateHere()) return 'coming';
  const fed = withCo2(sownOn(rack), co2Here() ?? 0, now);
  if (!fed || !takeCo2(fed.units, now)) return false;
  noteShelves(rack, fed.sown);
  return true;
}
