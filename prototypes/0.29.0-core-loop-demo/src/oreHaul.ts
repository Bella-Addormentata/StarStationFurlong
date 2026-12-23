/**
 * 🧺 A unit of ore that is cut loose comes in: into the player's pack
 * (orePack.ts) and off the rock (oreDoc.ts), both in one step, so that the two
 * always agree. The cutter (cutterSession.ts) shows it.
 */

import { takeLoose } from './oreDig';
import type { Cut } from './oreDig';
import { digUnit, digVisit } from './oreDoc';
import { stowOre, withPack } from './orePack';
import type { OreSeam } from './ringRocks';

/** What came of it: the unit, by its number in the seam, and whether it was a
 *  clean cut; or nothing at all, as the pack would not take it ('refused': it
 *  hangs there loose) or the player has left the rocks meanwhile ('left'). */
export type Haul = { unit: number; clean: boolean } | 'refused' | 'left';

/** Bring in the front unit of a cut. Another tab may be at the pack first, so
 *  `here` is asked, when it is this one's turn, whether the player still is. */
export function bringIn(cut: Cut, seam: Pick<OreSeam, 'id' | 'ore'>, day: number, here: () => boolean): Promise<Haul> {
  const visit = digVisit();
  return withPack((): Haul => {
    if (digVisit() !== visit || !here()) return 'left';
    if (!stowOre(seam.ore)) return 'refused';
    digUnit(day, seam.id);
    return { unit: cut.gone, clean: takeLoose(cut) };
  });
}
