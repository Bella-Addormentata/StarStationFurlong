/**
 * ✋ `moves` map binding: how far what each player picked up and set down in this room is
 * done in its records (arms.ts).
 *
 *   `<pack>` → the number of the last of that pack's moves that is done here
 *
 * It is written by that player's game alone, in one go with what the move changes: the
 * piece in the `furniture` map, and what is in it if it is a crate (cratesDoc.ts). So a game
 * that was cut off finds out on its next visit which of its moves nobody ever heard of
 * (armsHere.ts settleMoves).
 *
 * Rebinds per join from main.ts, like furnitureDoc.
 */

import * as Y from 'yjs';
import type { Move } from './arms';
import { writeCrate } from './cratesDoc';
import type { FurnitureItem } from './furniture';
import { deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';

let boundDoc: Y.Doc | null = null;

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindMovesDoc(doc: Y.Doc): void {
  boundDoc = doc;
}

/** The last move of a pack that is done here. */
export function lastMove(pack: string): number {
  const last = docAlive() ? boundDoc!.getMap('moves').get(pack) : 0;
  return Number.isSafeInteger(last) && (last as number) > 0 ? (last as number) : 0;
}

/** Do these moves of a pack here, one after the other, and `andAlso` whatever belongs to
 *  them, all in one go. To do one again does no harm. */
export function doMoves(pack: string, moves: readonly Move[], andAlso: () => void): void {
  if (!docAlive() || moves.length === 0) return;
  boundDoc!.transact(() => {
    for (const { id, put } of moves) {
      if (!put) {
        deleteFurnitureItem(id);
        continue;
      }
      const item: FurnitureItem = { id, kind: put.kind, pos: { x: put.x, z: put.z }, rot: put.rot, movable: true };
      if (put.label) writeCrate(id, put.label, item);
      else writeFurnitureItem(item);
    }
    boundDoc!.getMap('moves').set(pack, moves.at(-1)!.n);
    andAlso();
  });
}
