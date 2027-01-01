/**
 * ✈️ Throwing a paper plane (planes.ts) in the room that the player is in. As far as the records go it is a sack with one page in it that is for everybody
 * (sacksHere.ts, crates.ts isPlane): a click on it has the fox go there and pick it up, and then it is gone. So a page is never lost, and it is there twice
 * only if two pick it up in the same moment, before either game heard of the other. Who plays an older version of the game sees none of them, but finds it
 * on the PACK page as a sack that was put away, and can put it out as one: then it is a sack for everybody, until somebody takes the page out.
 *
 * Pinned by planes.test.ts.
 */

import { isPages, PAPER, type PageKind } from './bookKinds';
import { isSingleIn } from './books';
import { isPlane, type CrateLabel } from './crates';
import { crates, writeCrate } from './cratesDoc';
import { freeCrate, inTurn, me, whereToStand, writeMove, type FindSpot, type NotOut } from './cratesHere';
import { noOre, printsIn, type OreCount } from './ore';
import { readPack } from './orePack';
import { MOST_PLANES } from './planes';

/** What can be folded to one, of all that is in this pack: a loose page, whatever is on it, and a blank one last. */
export function foldable(pack: OreCount = readPack()): PageKind[] {
  const blank: PageKind[] = (pack[PAPER] ?? 0) > 0 ? [PAPER] : [];
  return [...printsIn(pack).filter(isPages).filter((kind) => kind !== PAPER && isSingleIn(kind)), ...blank];
}

/** Why it isn't thrown: why nothing is put out, it is not there any more, the ship can carry no more, or the pack can't be kept. */
export type NotThrown = NotOut | 'gone' | 'heavy' | 'unsaved';

/** Throw it from there to where `find` says; `left`: units that the ship around them can still carry. Null once it is in the air, or why not. */
export const throwPlane = (kind: PageKind, from: { x: number; z: number }, find: FindSpot, left: () => number, now = Date.now()): Promise<NotThrown | null> => inTurn((): NotThrown | null => {
  if (!foldable().includes(kind)) return 'gone';
  if (left() < 1) return 'heavy';
  if (crates().filter(({ id, stands }) => stands && isPlane(id)).length >= MOST_PLANES) return 'many';
  const id = freeCrate('sack-plane_');
  const item = whereToStand(id, find);
  if (typeof item === 'string') return item;
  const label: CrateLabel = { by: me(), at: now, opens: 'all', flew: { x: from.x, z: from.z } };
  return writeMove({ id, label }, 'in', { ...noOre(), [kind]: 1 }, { also: () => writeCrate(id, label, item) }) ? null : 'unsaved';
});
