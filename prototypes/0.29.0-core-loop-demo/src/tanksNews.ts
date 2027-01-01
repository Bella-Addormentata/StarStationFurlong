/**
 * 🛢️ What somebody else puts into this module's tanks while the player is there: over a hose from
 * the module next door (hoseHere.ts), or out of a can (gasCanHere.ts). Who may edit the module hears
 * of it, as they need not have done anything for it. 🪢 But not of what comes in all the time through a hose that is open to it (hoseFlow.ts).
 *
 * Pinned by tanksNews.test.ts.
 */

import type { Cargo } from './cargo';
import { knownParts } from './cratesHere';
import { roomStateHere } from './croupier';
import { hosesHere } from './hosesHere';
import { partsOf } from './hoseHere';
import { endOn, pumped } from './hoseLine';
import { isJoined } from './hoseSpots';
import { buildRoomId } from './moduleBuildDoc';
import { FLUIDS, fluidList, fluidOf, type Fluid } from './gasCan';
import { noOre } from './ore';
import { cratedAll } from './orePack';
import { tapped } from './tapsDoc';
import { allCanned, waterVisit } from './waterDoc';

/** All that others ever put in here, as of the last look, and on which visit that was. */
let before: { visit: number; had: ReadonlyMap<Fluid, number> } | null = null;

/** Looked at once a second (main.ts tendBuilds): what came in since the last look, on this visit. */
export function tendTanks(editsRoom: boolean): Cargo | null {
  if (!editsRoom || !roomStateHere()) {
    before = null;
    return null;
  }
  // (A pack that was never kept has another name each time, and nothing down here by any of them.)
  const [own, water, visit] = [knownParts(cratedAll().pack).out, allCanned().out, waterVisit()];
  const has = new Map(FLUIDS.map(({ kind }) => [kind, (kind === 'water' ? water : tapped('out', kind)) - fluidOf(own, kind)]));
  const had = before?.visit === visit ? before.had : has;
  before = { visit, had: has };
  const came = FLUIDS.map(({ kind }) => [kind, has.get(kind)! - had.get(kind)!] as const).filter(([kind, units]) => units > 0 && !comesByItself(kind));
  return came.length > 0 ? { ...noOre(), ...Object.fromEntries(came) } : null;
}

/** Does a hose pump that in here, bit by bit? That is no news each time. */
const comesByItself = (kind: Fluid): boolean => hosesHere().some(({ ends, carries, to }) => to !== null && to === endOn({ ends }, buildRoomId())
  && pumped(carries, isJoined(ends[0].room, ends[1].room)).some((one) => partsOf(one).includes(kind)));

/** …in words. */
export const tanksNews = (came: Cargo): string => `🛢️ ${fluidList(came)} came into this module’s tanks.`;
