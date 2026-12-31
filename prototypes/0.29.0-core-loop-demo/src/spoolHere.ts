/**
 * 🧵 The spool of yarn that the player's fox has in its paws, on the way from a crate or out of its backpack to a KNITTING
 * MACHINE (Dorkmo, 2026-12-31: "they could pick a spool of yarn out of a storage crate and walk each color over to the
 * machine and click and place it into teh different numbered yarn positions").
 *
 * It counts as one of those in the pack all along, so it is as safe as those are. This only says which kind they have in
 * hand: everybody in the room sees that (peerLooks.ts), and the machine puts those on that they click a place for. 🧶 A roll of
 * fabric goes from a pile to a SEWING BENCH in the same way, 📖 and a book is what somebody reads there (readingHere.ts). 📚 One off a
 * bookshelf is in no pack: it stays on the shelf, as far as the records go, and in their paws for as long as they are in that room.
 *
 * Pinned by spoolHere.test.ts.
 */

import { crateOf } from './cratesDoc';
import { roomStateHere } from './croupier';
import { buildRoomId } from './moduleBuildDoc';
import { inArms, readPack, subscribePack } from './orePack';
import type { MadeKind } from './ore';
import { isPrint, type PrintKind } from './bookKinds';
import { isRoll, type RollKind } from './rollKinds';
import { isYarn, type YarnKind } from './yarn';

let held: MadeKind | null = null;
/** 📚 Off which shelf it is (shelfHere.ts), and in which room: null for one out of the pack. */
let lent: { shelf: string; room: string } | null = null;
const listeners = new Set<() => void>();
const tell = (): void => { for (const listener of [...listeners]) listener(); };

/** Which yarn, 🧶 which roll of fabric (rolls.ts) or 📖 which book is in their paws. Nothing once there is none of it in the pack any more, or while they carry something. */
export const inPaws = (): MadeKind | null => (held !== null && (lentFrom() !== null || (readPack()[held] ?? 0) > 0) && !inArms() ? held : null);
/** 📚 The shelf that the book in their paws is off, for as long as it stands on that and they are in the room. */
export function lentFrom(): string | null {
  if (held === null || !lent) return null;
  const room = buildRoomId();
  // (A room that one lost touch with for a moment comes in again: until then the game is in no room, or its records are still on their way.)
  if (room === '') return lent.shelf;
  if (room !== lent.room) return null;
  if (!roomStateHere()) return lent.shelf;
  const shelf = crateOf(lent.shelf);
  return shelf?.stands && (shelf.ore[held] ?? 0) > 0 ? lent.shelf : null;
}
/** Once a frame: a book off a shelf is no longer theirs to hold, since they have `left` the room just now, or somebody has `taken` it
 *  along, or the whole shelf. (They may have one like it themselves, and hold that then.) */
export function tendLent(): { kind: MadeKind; why: 'left' | 'taken' } | null {
  if (held === null || !lent || lentFrom() !== null) return null;
  const [kind, why] = [held, buildRoomId() === lent.room ? 'taken' : 'left'] as const;
  lent = null;
  if ((readPack()[kind] ?? 0) > 0) return null;
  takeInPaws(null);
  return { kind, why };
}
export const yarnInPaws = (): YarnKind | null => { const kind = inPaws(); return isYarn(kind) ? kind : null; };
export const rollInPaws = (): RollKind | null => { const kind = inPaws(); return isRoll(kind) ? kind : null; };
export const printInPaws = (): PrintKind | null => { const kind = inPaws(); return isPrint(kind) ? kind : null; };
export function takeInPaws(kind: MadeKind | null, shelf: string | null = null): void {
  held = kind;
  lent = kind !== null && shelf !== null ? { shelf, room: buildRoomId() } : null;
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
