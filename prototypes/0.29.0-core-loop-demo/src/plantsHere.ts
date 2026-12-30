/**
 * 🍅 At a plant rack: picking what is ripe, and giving the rest CO₂ (plants.ts). Anybody
 * in the room may, once its state has come in: until then the copy here may be from
 * before somebody else did ('coming').
 *
 * 🧶 Cotton is the room's: who may furnish it says whether a rack grows that, and picks it into their
 * pack. It takes its CO₂ before it grows, and the next crop takes that as the one before is picked, or
 * waits for it.
 *
 * Pinned by plantsHere.test.ts.
 */

import { co2Here, takeCo2 } from './co2Here';
import { roomStateHere } from './croupier';
import { packRoom, readPack, stowAll, withPack } from './orePack';
import { COTTON, COTTON_GIVES, COTTON_TAKES, pickedAt, ripeOf, withCo2, type CropName } from './plants';
import { growsCotton, noteCotton, noteFood, noteShelves, sownOn } from './waterDoc';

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

/** 🧶 Have cotton grow on a rack from now on, or the next crop of it; false where there is too little CO₂ for
 *  that, or where it grows already. */
export function sowCotton(rack: string, now = Date.now()): boolean | 'coming' {
  if (!roomStateHere()) return 'coming';
  if (growsCotton(rack) && sownOn(rack).cotton !== undefined) return false;
  if (!takeCo2(COTTON_TAKES, now)) return false;
  noteCotton(rack, now);
  return true;
}

/** Pick it, all into the player's pack, and sow the next. 'full' where that has no room for it, 'unsaved' where it
 *  can't be kept. */
export async function pickCotton(rack: string, now = Date.now()): Promise<boolean | 'coming' | 'full' | 'unsaved'> {
  return withPack(() => {
    if (!roomStateHere()) return 'coming';
    if (!ripeOf(sownOn(rack), now).includes(COTTON)) return false;
    if (packRoom(readPack()) < COTTON_GIVES) return 'full';
    if (!stowAll({ cotton: COTTON_GIVES })) return 'unsaved';
    noteCotton(rack, takeCo2(COTTON_TAKES, now) ? now : undefined);
    return true;
  });
}

/** 🍅 Have food grow there again. */
export function sowFood(rack: string, now = Date.now()): boolean | 'coming' {
  if (!roomStateHere()) return 'coming';
  if (!growsCotton(rack)) return false;
  noteFood(rack, now);
  return true;
}
