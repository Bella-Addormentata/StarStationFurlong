/**
 * 📚 A bookshelf (Dorkmo, 2026-12-31: "and then save them in a shelf. Then other players could share and trade them. A big station might
 * have a library?"): it is the room's, and everybody finds the same books on it. Anybody may put theirs there, and take them away again
 * at any time. Who may edit the room can let players they name take any of them along, too, or everybody.
 *
 * And everybody may read what stands there, for as long as they are in the room: a book is never used up. It is in their fox's
 * paws then (spoolHere.ts), but as far as the records go it never left the shelf. So nobody has to bring it back, and none is lost.
 *
 * One copy of a book is as good as another. So what a player may take back is as many copies of it as they put there, and not those very
 * ones: after somebody who may has taken one along, whoever comes first gets the next. A trunk has it the same way.
 *
 * As far as those records go the shelf is a crate (cratesHere.ts) as the tray in a trunk is (trunksHere.ts), into which only books go.
 * When it goes, it is put away with what is on it, and players take theirs out on the PACK page of their phone.
 *
 * Pinned by shelfHere.test.ts.
 */

import { isBook, type BookKind } from './bookKinds';
import { THE_ROOM, berthOf, isShelf, opened, shelfIdOf, type Crate, type Named } from './crates';
import { crateOf, noteLets, writeCrate } from './cratesDoc';
import { forMe } from './cratesHere';
import { roomStateHere } from './croupier';
import type { FurnitureKind } from './furniture';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal, printsIn } from './ore';
import { tendAway } from './trunksHere';
import { newest, type Line, type Log } from './warehouse';
import { logsOf } from './warehouseDoc';

export const BOOKSHELF: FurnitureKind = 'bookshelf';

/** What is on this one, whether it was ever used or not. Null where the room has no name of its own to know it by, as in no room at
 *  all: nothing can stand there. */
export function shelfAt(piece: string): Crate | null {
  const room = buildRoomId();
  if (room === '') return null;
  const id = shelfIdOf(room, piece);
  return crateOf(id) ?? { id, label: { by: THE_ROOM, at: 0, opens: [], berth: berthOf(piece, 0) }, ore: noOre(), owes: noOre(), stands: true };
}

/** The same, for whoever uses it now: from then on it has its label, which is the same whoever that is. */
export function useShelf(piece: string): Crate | null {
  const shelf = shelfAt(piece);
  if (shelf && roomStateHere() && !crateOf(shelf.id)) writeCrate(shelf.id, shelf.label);
  return shelf;
}

/** Who may take any of them along, beside whoever put it there: nobody, everybody, or one more player, or one fewer. It is for who may
 *  edit the room to say. */
export function letTakeBooks(piece: string, who: 'nobody' | 'all' | Named, editsRoom: boolean): void {
  const shelf = editsRoom && roomStateHere() ? useShelf(piece) : null;
  if (shelf) noteLets(shelf.id, opened(shelf.label.opens, who));
}

/** The books on it: how many copies there are of each, and how many of those the player may take along. */
export function booksOn(piece: string): Array<{ kind: BookKind; copies: number; takes: number }> {
  const shelf = shelfAt(piece);
  if (!shelf) return [];
  const mine = forMe(shelf);
  return printsIn(shelf.ore).filter(isBook).map((kind) => ({ kind, copies: shelf.ore[kind] ?? 0, takes: mine[kind] ?? 0 }));
}

/** Who put what on it last, and who took what along: the newest first. It is kept where a rack's log is (warehouse.ts). */
export function shelfLog(piece: string): Array<Line & Pick<Log, 'by'>> {
  const shelf = shelfAt(piece);
  return shelf ? newest(logsOf(shelf.id)) : [];
}

const away = tendAway(isShelf);
/** Looked at once a second (main.ts tellWhatIsNew): how many books there are for the player on shelves that were put away. They hear of
 *  it once a visit. */
export function tendShelves(): number | null {
  const books = away();
  return books && oreTotal(books);
}
