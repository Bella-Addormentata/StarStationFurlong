/**
 * 🧊🌫️ CO₂ ice out of the player's own pack (orePack.ts) into the CO₂ tanks of the module that they
 * are in, a CO₂ for each (co2.ts).
 *
 * Dorkmo (2027-01-01): "Let's add your minable co2 idea also". It is dug at the Silent Ring, in the
 * rocks that ice comes from (oreRocks.ts). Before, all the CO₂ there was had to be breathed out by
 * somebody first: eight hours of a player for one clone (cloneCost.ts).
 *
 * It doesn't melt, it turns into gas at once, and only a tank keeps that. So none goes in where there
 * is no tank, or no room in it. What came in is counted as out of a gas can (tapsDoc.ts), in the
 * player's pack first, and the word on the tanks follows (co2Here.ts settleCo2).
 *
 * Pinned by co2IceHere.test.ts.
 */

import { thaws, type Co2IceHere } from './co2';
import { ownCo2, settleCo2 } from './co2Here';
import { inTurn, knownParts, noteParts } from './cratesHere';
import { buildRoomId } from './moduleBuildDoc';
import { readPack, thawInto } from './orePack';

export const co2IceHere = (): Co2IceHere => ({ ice: readPack().dryice, room: ownCo2()?.room ?? null });

/** Put it into them, as much as there is and they have room for when it is this tab's turn at the pack:
 *  how much that was, or why it could not be done. */
export async function thawCo2Ice(): Promise<number | 'coming' | 'unsaved'> {
  return inTurn(() => {
    // (What came in a moment ago may not be in the word on the tanks yet.)
    settleCo2();
    const [units, room] = [thaws(co2IceHere()), buildRoomId()];
    // (In a room with no name it could never be told whose tanks it went into.)
    if (units < 1 || room === '') return 0;
    const done = thawInto(units, room, knownParts);
    if (!done) return 'unsaved';
    noteParts(done.pack, done.all);
    settleCo2();
    return units;
  });
}
