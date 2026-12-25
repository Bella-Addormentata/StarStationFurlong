/**
 * 🏬 What stands in the racks of this room (racks.ts), and which of their bays are free.
 *
 * Pinned by racksHere.test.ts.
 */

import type { Crate } from './crates';
import { crates } from './cratesDoc';
import { readAllFurniture } from './furnitureDoc';
import { BAYS, RACK, asBay } from './racks';
import type { Bay } from './racks';

/** The crates in each rack, by the number of the bay. (Read once, for as long as neither the
 *  crates nor where anything stands changes: cratesDoc.ts has another list then.) */
let seen: { of: readonly Crate[]; racks: Map<string, Map<number, string>> } | null = null;

function racks(): Map<string, Map<number, string>> {
  const of = crates();
  if (seen?.of === of) return seen.racks;
  const all = readAllFurniture();
  const found = new Map([...all].filter(([, { kind }]) => kind === RACK).map(([id]) => [id, new Map<number, string>()]));
  for (const [id, { bay }] of all) {
    const at = asBay(bay);
    if (at) found.get(at.rack)?.set(at.no, id);
  }
  seen = { of, racks: found };
  return found;
}

/** What stands in a rack, by the number of the bay, those on top of it too. */
export const inRack = (rack: string): ReadonlyMap<number, string> => racks().get(rack) ?? new Map();

/** In which bay of its rack each crate stands, by what the crate is called… */
export const bayNumbers = (): ReadonlyMap<string, number> => new Map([...racks().values()].flatMap((rack) => [...rack].map(([no, crate]) => [crate, no])));

/** …and in which of which rack this one does, if it stands in one. */
export function bayWith(crate: string): Bay | undefined {
  for (const [rack, bays] of racks()) for (const [no, id] of bays) if (id === crate) return { rack, no };
  return undefined;
}

/** Which of its bays are free. */
export const freeBays = (rack: string): number[] => (racks().has(rack) ? BAYS.filter((no) => !inRack(rack).has(no)) : []);
