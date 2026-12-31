/**
 * 🧺 Players put things into a machine by hand, and take them out again (Dorkmo, 2026-12-31: "the user should probably walk
 * between the storage bin and the machien to place it into the machine maually. instead of it automatically being available
 * on the machine"): raw materials into a SPINNING MACHINE, spools of yarn onto a KNITTING MACHINE. It comes out of their
 * pack, and goes back in there. ⚙️ Metal blocks for a LATHE or a MILL come out of a crate, and go into one.
 *
 * All of it is in a crate of the machine's (loadsDoc.ts), so none of it is ever there twice. Anybody may put something in.
 * Whoever did may take out what is in there, and so may who edits the room.
 *
 * Pinned by knittingHere.test.ts, spinningHere.test.ts and machiningHere.test.ts.
 */

import { boxDown, moveInto } from './benchHere';
import type { Cargo } from './cargo';
import { mayOpen, opened, type CrateLabel } from './crates';
import { crateOf, writeCrate } from './cratesDoc';
import { me, writeMove, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { getIdentityPub } from './keypair';
import { inMachine, setLoadReader } from './loads';
import { loadOf, loadsLeft, nextLoad, noteLoaded } from './loadsDoc';
import { noOre, oreTotal } from './ore';
import type { Leg } from './orePack';

setLoadReader((machine) => crateOf(loadOf(machine))?.ore ?? noOre());
/** Is there anything in it, so that nobody can take it away? */
export const isLoaded = (machine: string): boolean => oreTotal(inMachine(machine)) > 0;

/** Who put something in, with the name of whoever was first on the label. */
export const labelOf = (machine: string): CrateLabel | undefined => crateOf(loadOf(machine))?.label;
export function mayTakeOut(machine: string, editsRoom: boolean): boolean {
  const label = labelOf(machine);
  return label !== undefined && (editsRoom || mayOpen(label, getIdentityPub()));
}

/** Put that in, out of the pack, ⚙️ or out of crates (`from`), inside inTurn, with whatever `also` writes in the room then. False when it
 *  can't be kept. */
export function putInto(machine: string, goods: Cargo, also = (): void => {}, now = Date.now(), from?: readonly Leg[]): boolean {
  const [id, was] = [loadOf(machine), labelOf(machine)];
  const label: CrateLabel = !was ? { by: me(), at: now, opens: [] } : mayOpen(was, getIdentityPub()) ? was : { ...was, opens: opened(was.opens, me()) };
  const then = (): void => {
    noteLoaded(machine);
    if (label !== was) writeCrate(id, label);
    also();
  };
  return from ? moveInto({ id, label }, from, goods, then) : writeMove({ id, label }, 'in', goods, { also: then });
}

/** Take that out, into the pack, inside inTurn. The machine has another crate once nothing is left in this one. */
export function takeOut(machine: string, goods: Cargo, also = (): void => {}): boolean {
  const crate = crateOf(loadOf(machine));
  if (!crate) return false;
  return writeMove(crate, 'out', goods, { also: () => {
    also();
    if (oreTotal(crate.ore) === oreTotal(goods)) nextLoad(machine);
  } });
}

/** Put all of it down in its crate, for whoever put something in. Why it can't be, or null. */
export function putLoadDown(machine: string, find: FindSpot, also = (): void => {}): string | null {
  const crate = crateOf(loadOf(machine));
  if (!crate || crate.stands || oreTotal(crate.ore) === 0) {
    also();
    return null;
  }
  return boxDown(crate, crate.label, find, () => {
    nextLoad(machine);
    also();
  });
}

/** What was in a machine that somebody took away stands there in its crate, once a second (main.ts). (Where there is no floor
 *  for that, it is one that was put away: they get it from the PACK page of their phone.) */
export function tendLoads(find: (machine: string) => FindSpot): void {
  if (!roomStateHere()) return;
  for (const machine of loadsLeft()) if (isLoaded(machine) && putLoadDown(machine, find(machine))) nextLoad(machine);
}
