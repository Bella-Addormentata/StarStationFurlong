/**
 * ✋ `moves` map binding: who moved each piece of this room last, of those that players picked
 * up or set down here (arms.ts).
 *
 *   `<piece>` → `<pack>:<n>:<Yjs client>`: whose pack, which of its moves, and in which game
 *
 * It is written in one go with what the move changes: the piece in the `furniture` map, and
 * what is in it if it is a crate (cratesDoc.ts). So a game that was cut off finds out on its
 * next visit which of its moves nobody ever heard of (armsHere.ts settleMoves).
 *
 * Where two players move a piece before they hear from each other, one of them has the last word
 * in the end, and in both maps it is the same one, as whatever is changed there is written here
 * as well (what somebody moves in edit mode, too: furnitureDoc.ts). So what is written here is
 * what became of the piece. If that is less than a pack knows of, it is done again.
 *
 * Rebinds per join from main.ts, like furnitureDoc.
 */

import * as Y from 'yjs';
import type { Move } from './arms';
import { noteBack, takeAlong, writeCrate } from './cratesDoc';
import type { FurnitureItem } from './furniture';
import { deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { unpackedEmpty } from './robotDoc';

let boundDoc: Y.Doc | null = null;

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindMovesDoc(doc: Y.Doc): void {
  boundDoc = doc;
}

/** Whose pack moved a piece last, which of its moves that was, and whose writing it is. */
interface By {
  pack: string;
  n: number;
  client: number;
}

function asBy(value: unknown): By | null {
  const [, pack, n, client] = (typeof value === 'string' && /^(\w{1,16}):(\d{1,15}):(\d{1,15})$/.exec(value)) || [];
  return pack ? { pack, n: Number(n), client: Number(client) } : null;
}

const movedBy = (id: string): By | null => (docAlive() ? asBy(boundDoc!.getMap('moves').get(id)) : null);

/** The last move of a pack that this room knows of. */
export function lastMove(pack: string): number {
  const all = docAlive() ? [...boundDoc!.getMap('moves').values()].map(asBy) : [];
  return Math.max(0, ...all.map((by) => (by?.pack === pack ? by.n : 0)));
}

/** Which move of somebody else's pack was the last on this piece, for Move.after. */
export function moveOfOthers(id: string, pack: string): string | undefined {
  const by = movedBy(id);
  return by && by.pack !== pack ? `${by.pack}:${by.n}` : undefined;
}

/** Is this move of a pack done here? If somebody else moved the piece since then, it was. */
export function isDone(pack: string, { id, n, after }: Move): boolean {
  const by = movedBy(id);
  if (!by) return false;
  return by.pack === pack ? by.n >= n : `${by.pack}:${by.n}` !== after;
}

/** Whose writing it is that these are done: Yjs clients. */
export const writersOf = (moves: readonly Move[]): number[] => [...new Set(moves.flatMap(({ id }) => movedBy(id)?.client ?? []))];

/** Do these moves of a pack here, one after the other, and `andAlso` whatever belongs to
 *  them, all in one go. To do one again does no harm. */
export function doMoves(pack: string, moves: readonly Move[], andAlso: () => void): void {
  if (!docAlive() || moves.length === 0) return;
  boundDoc!.transact(() => {
    for (const { n, id, put } of moves) {
      if (put) {
        const { kind, x, z, rot, bay } = put;
        const item: FurnitureItem = { id, kind, pos: { x, z }, rot, movable: true, ...(bay !== undefined && { bay }) };
        if (put.label) {
          noteBack(put.label);
          writeCrate(id, put.label, item);
        } else {
          // (A dock is made without a robot, and builds one itself. That is said before it stands there.)
          if (kind === 'charging-dock') unpackedEmpty(boundDoc!, id);
          writeFurnitureItem(item);
        }
      } else {
        // (Nothing is written where something is only deleted: that has no last word.)
        boundDoc!.getMap('furniture').set(id, null);
        deleteFurnitureItem(id);
        takeAlong(id);
      }
      boundDoc!.getMap('moves').set(id, `${pack}:${n}:${boundDoc!.clientID}`);
    }
    andAlso();
  });
}
