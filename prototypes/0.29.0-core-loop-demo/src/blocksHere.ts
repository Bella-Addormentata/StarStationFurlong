/**
 * 🧱 The metal blocks that the player's fox has in its paws, on the way from a crate to a LATHE or a MILL, 📜 or the hull plates, steel beams or
 * copper pipes for a SHEET ROLLER or a PIPE BENDER (machining.ts): they are carried there by hand, as yarn is to a KNITTING MACHINE (spoolHere.ts).
 *
 * They are in no pack. They count as in their crate all along, and come out of it as they are put into the machine: so whatever comes in
 * between, they are somewhere, once. This only says which crate that is, and how many; everybody in the room sees them (peerLooks.ts).
 *
 * Pinned by machiningHere.test.ts.
 */

import { unitsOf } from './cargo';
import { boxOf, isCrate, mayOpen, type Crate } from './crates';
import { crateOf, subscribeCrates } from './cratesDoc';
import { goesTo } from './freight';
import { getIdentityPub } from './keypair';
import { mostOf, type Stock, type StockKind } from './machining';
import { buildRoomId } from './moduleBuildDoc';
import { inArms } from './orePack';
import { inPaws, subscribePaws, takeInPaws } from './spoolHere';

export interface Blocks extends Stock { crate: string }
let held: (Blocks & { room: string }) | null = null;
const listeners = new Set<() => void>();
const tell = (): void => { for (const listener of [...listeners]) listener(); };

/** How many of a kind the player may take out of this one with their paws, at a time. */
export const blocksIn = (crate: Crate | undefined, kind: StockKind = 'block'): number =>
  (crate?.stands && isCrate(crate.id) && !crate.label.co && !goesTo(crate.label) && !boxOf(crate) && mayOpen(crate.label, getIdentityPub()) ? Math.min(mostOf(kind), unitsOf(crate.ore, kind)) : 0);

/** What is in their paws. Nothing once that is not in its crate any more, or while they have something else there. */
export function blocksInPaws(): Blocks | null {
  if (held === null || held.room !== buildRoomId() || inArms() || inPaws()) return null;
  const units = Math.min(held.units, blocksIn(crateOf(held.crate), held.kind));
  return units > 0 ? { crate: held.crate, kind: held.kind, units } : null;
}
export function takeBlocks(crate: string, units: number, kind: StockKind = 'block'): void {
  held = units > 0 ? { crate, kind, units, room: buildRoomId() } : null;
  if (held) takeInPaws(null);
  tell();
}

/** Told of every change to that. */
export function subscribeBlocks(listener: () => void): () => void {
  listeners.add(listener);
  const stops = [
    // (Who picks something else up has put these back.)
    subscribePaws(() => {
      if (inArms() || inPaws()) held = null;
      listener();
    }),
    subscribeCrates(() => listener()),
  ];
  return () => {
    listeners.delete(listener);
    for (const stop of stops) stop();
  };
}
