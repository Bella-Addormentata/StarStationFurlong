/**
 * 🖼️ Posters on the walls of a room (posters.ts; Dorkmo, 2026-12-31: "Perhaps we could also print posters to stick in the wall?"): who may edit the
 * room hangs up what they have in their pack, and it stays theirs. They take it down again whenever they like, and have it in their pack.
 *
 * As far as the records go it is a crate with that one poster in it (cratesHere.ts), though nothing else ever goes into that. So one is never
 * lost or there twice, whatever happens. Who else may edit the room can take it off the wall: then it waits for whose it is, on the
 * PACK page of their phone.
 *
 * Pinned by postersHere.test.ts.
 */

import { isPages, type PageKind } from './bookKinds';
import { sheetIn, sheetOn } from './books';
import { isPoster, type Crate, type CrateLabel } from './crates';
import { crateOf, crates, writeCrate } from './cratesDoc';
import { inTurn, isMine, me, newName, putOutAgain, takeAll, whereToStand, writeMove, type FindSpot, type NotOut } from './cratesHere';
import { roomStateHere } from './croupier';
import type { FurnitureKind } from './furniture';
import { deleteFurnitureItem } from './furnitureDoc';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal, printsIn } from './ore';
import { packRoom, readPack } from './orePack';

export const POSTER: FurnitureKind = 'poster';
/** 🎉 A wide one, over all that is on the wall. */
export const BANNER: FurnitureKind = 'banner';
/** 📒 A guest book on its ledge. */
export const GUEST_BOOK: FurnitureKind = 'guest-book';
/** All that is hung up here, and stays whose it is. */
export const ON_WALLS: readonly FurnitureKind[] = [POSTER, BANNER, GUEST_BOOK];

/** Why it doesn't hang there: why nothing is put out, it is not there any more, the ship can carry no more, or the pack can't be kept. */
export type NotHung = NotOut | 'gone' | 'heavy' | 'unsaved';

/** The posters in the player's pack. */
export const ownPosters = (): PageKind[] => printsIn(readPack()).filter(isPages).filter((kind) => sheetIn(kind) !== null);

/** Hang one up on the wall that `find` says; `left`: units that the ship around them can still carry. Null once it hangs there, or why not. */
export const hangUp = (kind: PageKind, find: FindSpot, left: () => number, now = Date.now()): Promise<NotHung | null> => inTurn((): NotHung | null => {
  if (buildRoomId() === '') return 'coming';
  const sheet = sheetIn(kind);
  if ((readPack()[kind] ?? 0) < 1 || !sheet) return 'gone';
  if (left() < 1) return 'heavy';
  const id = newName(sheet.what === 'banner' ? 'poster-wide_' : sheet.what === 'guests' ? 'poster-book_' : 'poster');
  const item = whereToStand(id, find);
  if (typeof item === 'string') return item;
  const label: CrateLabel = { by: me(), at: now, opens: [] };
  return writeMove({ id, label }, 'in', { ...noOre(), [kind]: 1 }, { also: () => writeCrate(id, label, item) }) ? null : 'unsaved';
});

/** One that hangs here, or did: whose it is, and which. */
export function posterAt(id: string): { crate: Crate; kind: PageKind | null } | null {
  const crate = isPoster(id) ? crateOf(id) : undefined;
  return crate ? { crate, kind: sheetOn(crate.ore) } : null;
}

/** Who may edit the room takes it down: whose it is has it in their pack then, and somebody else's waits for them. Why not, or null. */
export async function takeDown(id: string, editsRoom: boolean): Promise<'coming' | 'unsaved' | 'full' | 'not yours' | null> {
  const crate = crateOf(id);
  if (!crate) return null;
  if (!editsRoom) return 'not yours';
  if (!isMine(crate)) {
    if (!roomStateHere()) return 'coming';
    deleteFurnitureItem(id);
    return null;
  }
  if (oreTotal(crate.ore) > 0 && packRoom() < 1) return 'full';
  const out = await takeAll(id, isMine, (rest) => { if (oreTotal(rest) === 0) deleteFurnitureItem(id); });
  return typeof out === 'string' ? out : null;
}

/** The player's own that somebody took off the wall… */
export const takenDown = (): Array<{ id: string; kind: PageKind }> => crates().flatMap((crate) => {
  const kind = isPoster(crate.id) && !crate.stands && isMine(crate) ? sheetOn(crate.ore) : null;
  return kind ? [{ id: crate.id, kind }] : [];
});
/** …hangs there again. */
export async function hangAgain(id: string, find: FindSpot): Promise<NotOut | null> {
  const out = await inTurn(() => putOutAgain(id, find));
  return typeof out === 'string' ? out : null;
}

/** One that is only just hung up may have nothing on it yet for a moment, ms. */
const NEW = 10_000;
/** Once a second (main.ts), at who may edit the room: no empty sheet stays on a wall. (Two tabs may have taken it down at once. And what
 *  anybody else does to the room is put back: roomChangesDoc.ts.) */
export function tendPosters(editsRoom: boolean, now = Date.now()): void {
  if (!editsRoom || !roomStateHere() || buildRoomId() === '') return;
  for (const { id, stands, ore, label } of crates()) if (isPoster(id) && stands && oreTotal(ore) === 0 && Math.abs(now - label.at) > NEW) deleteFurnitureItem(id);
}
