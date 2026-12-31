/**
 * 🧵 The spool of yarn that the player's fox has in its paws, on the way from a crate or out of its backpack to a KNITTING
 * MACHINE (Dorkmo, 2026-12-31: "they could pick a spool of yarn out of a storage crate and walk each color over to the
 * machine and click and place it into teh different numbered yarn positions").
 *
 * It counts as one of those in the pack all along, so it is as safe as those are. This only says which kind they have in
 * hand: everybody in the room sees that (peerLooks.ts), and the machine puts those on that they click a place for.
 *
 * Pinned by spoolHere.test.ts.
 */

import { inArms, readPack, subscribePack } from './orePack';
import type { YarnKind } from './yarn';

let held: YarnKind | null = null;
const listeners = new Set<() => void>();
const tell = (): void => { for (const listener of [...listeners]) listener(); };

/** Which yarn is in their paws. Nothing once there is none of it in the pack any more, or while they carry something. */
export const inPaws = (): YarnKind | null => (held !== null && (readPack()[held] ?? 0) > 0 && !inArms() ? held : null);
export function takeInPaws(kind: YarnKind | null): void {
  held = kind;
  tell();
}

/** Told of every change to that, or to the pack that it is in. */
export function subscribePaws(listener: () => void): () => void {
  listeners.add(listener);
  const stop = subscribePack(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}
