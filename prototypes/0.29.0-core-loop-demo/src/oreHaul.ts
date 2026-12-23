/**
 * 🧺 Ore comes in: into the player's pack (orePack.ts) and off the rock it was
 * cut from (oreDoc.ts), or out of the robot's hopper it was in (robotDigDoc.ts),
 * both in one step, so that the two always agree. The cutter
 * (cutterSession.ts) and the robot's console (devices.ts) show it.
 */

import { roomStateHere } from './croupier';
import { eachOre } from './ore';
import type { OreKind } from './ore';
import { takeLoose } from './oreDig';
import type { Cut } from './oreDig';
import { clearDug, digUnit, digVisit } from './oreDoc';
import { packRoom, stowFrom, stowOre, withPack } from './orePack';
import type { OreSeam } from './ringRocks';
import type { ShipStay } from './robotDig';
import { diggerAt, digsSince, tendRobotDig, tookFrom } from './robotDigDoc';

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
    // What was cut before yesterday is done with, unless the robots' digging is
    // yet to be worked out around it. A copy of the room from before can't tell.
    if (roomStateHere()) clearDug(Math.min(day - 1, digsSince()));
    return { unit: cut.gone, clean: takeLoose(cut) };
  });
}

/** Take one ore out of a robot's hopper, as much of it as is in there and fits:
 *  how many units that was, or null when the pack cannot be saved. Asked when it
 *  is this tab's turn at the pack: `may` the player empty it (still), and where
 *  is the ship (devices.ts ringStayHere)? */
export function emptyHopper(dock: string, kind: OreKind, may: () => boolean, where: () => ShipStay): Promise<number | null> {
  const visit = digVisit();
  return withPack((): number | null => {
    if (digVisit() !== visit || !roomStateHere() || !may()) return 0;
    const now = Date.now();
    const stay = where();
    tendRobotDig(stay, now);
    const digger = diggerAt(dock, now);
    const units = Math.min(digger?.ore[kind] ?? 0, packRoom());
    if (!digger || units < 1) return 0;
    const { hopper } = digger;
    if (!stowFrom(hopper, eachOre((k) => (k === kind ? units : 0)), (pack) => tookFrom(hopper, pack))) return null;
    tendRobotDig(stay, now);
    return units;
  });
}
