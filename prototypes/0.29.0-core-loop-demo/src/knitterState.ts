/**
 * 🧵 What is on a KNITTING MACHINE, for its look (knitBuild.ts) and for what players do at it (knittingHere.ts).
 */

import type { Loaded } from './knit';
import { placesOn } from './knittingDoc';
import { inMachine } from './loads';
import { spoolsIn, type OreCount } from './ore';

/** Which yarn has each of its four places, or null for one with nothing on it, and how many spools of each there are. */
export function onMachine(machine: string): { places: Loaded; spools: OreCount } {
  const spools = inMachine(machine);
  const places = placesOn(machine).map((kind) => (kind && spools[kind] > 0 ? kind : null));
  // (Two who were out of touch may have put something on the same place.)
  for (const kind of spoolsIn(spools)) if (!places.includes(kind) && places.includes(null)) places[places.indexOf(null)] = kind;
  return { places: places as unknown as Loaded, spools };
}
