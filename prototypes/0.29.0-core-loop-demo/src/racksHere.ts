/**
 * 🏬 What stands in the racks of this room (racks.ts), and which of their bays are free, 🗄️ or
 * where there is room for a machine.
 *
 * Pinned by racksHere.test.ts.
 */

import type { Crate } from './crates';
import { crates } from './cratesDoc';
import type { FurnitureKind } from './furniture';
import { readAllFurniture } from './furnitureDoc';
import { BAYS, asBay, fitsFrom, isRack, placesFrom, rackFor } from './racks';
import type { Bay } from './racks';

/** A rack: what stands in it, by the number of the bay, and all the places that this takes. */
interface Rack {
  kind: FurnitureKind;
  has: Map<number, string>;
  taken: Set<number>;
}

/** The racks of the room. (Read once, for as long as neither the crates nor where anything stands
 *  changes: cratesDoc.ts has another list then.) */
let seen: { of: readonly Crate[]; racks: Map<string, Rack> } | null = null;

function racks(): Map<string, Rack> {
  const of = crates();
  if (seen?.of === of) return seen.racks;
  const all = readAllFurniture();
  const found = new Map([...all].filter(([, { kind }]) => isRack(kind)).map(([id, { kind }]): [string, Rack] => [id, { kind, has: new Map(), taken: new Set() }]));
  for (const [id, { kind, bay }] of all) {
    const at = asBay(bay);
    const rack = at && found.get(at.rack);
    if (!rack) continue;
    rack.has.set(at.no, id);
    for (const no of placesFrom(at.no, kind)) rack.taken.add(no);
  }
  seen = { of, racks: found };
  return found;
}

/** What stands in a rack, by the number of the bay, those on top of it too. (🗄️ A machine that takes
 *  more than one slot has the number of the lowest.) */
export const inRack = (rack: string): ReadonlyMap<number, string> => racks().get(rack)?.has ?? new Map();

/** In which bay of its rack each crate stands, by what the crate is called… */
export const bayNumbers = (): ReadonlyMap<string, number> => new Map([...racks().values()].flatMap(({ has }) => [...has].map(([no, crate]) => [crate, no])));

/** …and in which of which rack this one does, if it stands in one. */
export function bayWith(crate: string): Bay | undefined {
  for (const [rack, { has }] of racks()) for (const [no, id] of has) if (id === crate) return { rack, no };
  return undefined;
}

/** Which of its bays are free, 🗄️ or from which of its slots up there is room for one of this
 *  `kind`. */
export function freeBays(rack: string, kind: FurnitureKind = 'cargo-crate'): number[] {
  const at = racks().get(rack);
  return at?.kind === rackFor(kind) && at ? BAYS.filter((no) => fitsFrom(no, kind) && !placesFrom(no, kind).some((one) => at.taken.has(one))) : [];
}

/** 🗄️ Which of the slots of a rack nothing stands in, whatever fits there. */
export const emptySlots = (rack: string): number[] => BAYS.filter((no) => !racks().get(rack)?.taken.has(no));
