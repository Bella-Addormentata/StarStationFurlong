/**
 * 📚 At a bookshelf: a panel beside it shows the covers of the books on it. The player can read any of them there, take theirs along,
 * and put others on it; and who may edit the room says who can take any of them along.
 *
 * What it says is shelfPanel.ts's, and shelfHere.ts does it. Pinned by shelfUI.test.ts.
 */

import { isBook } from './bookKinds';
import { hasRead } from './booksRead';
import { isSignedBook } from './storiesHere';
import type { Named } from './crates';
import { atHand, me, movable, moveCargo, type AtCrate } from './cratesHere';
import { moveRefusal } from './cratePanel';
import { whoIsMeant } from './crateUI';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { noOre, printsIn } from './ore';
import { inArms, readPack } from './orePack';
import { beginWords, bookOf, readBook, shutBook } from './readingHere';
import { booksOn, letTakeBooks, shelfAt, shelfLog, useShelf } from './shelfHere';
import { noShelfHtml, shelfPanelHtml, type ShownBook } from './shelfPanel';
import { takeInPaws } from './spoolHere';

export interface ShelfUIDeps {
  itemId: string;
  /** Units that the ship around it can still carry (devices.ts cargoLeft). */
  left(): number;
  /** The players to pick from who may take any of them along. */
  people(): readonly Named[];
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** They read one now, and need the panel no more. */
  done(text: string): void;
}

export function createShelfUI({ itemId, left, people, editsRoom, done }: ShelfUIDeps): DeviceUI {
  /** What goes on it and off it is the player's own doing. (Who edits the room has no more to say there than whom they let.) */
  const at: AtCrate = { left, editsRoom: () => false, back: noOre() };
  let [looks, refused, gone] = ['', '', false];
  const shown = (kind: ShownBook['kind'], copies: number, moves: number): ShownBook => {
    const { book, part, reads } = bookOf(kind);
    return { kind, book, copies, moves, part, reads, read: book !== null && hasRead(book), signed: isSignedBook(book) };
  };
  const panel = createMachinePanel({
    id: 'device-bookshelf',
    html() {
      const shelf = shelfAt(itemId);
      if (!shelf) return noShelfHtml();
      const [hand, pack] = [atHand(at), readPack()];
      return shelfPanelHtml({
        shelf, me: me().key, at: looks, arms: inArms() !== null, left: left(), lets: editsRoom(), people: people(), refused, log: shelfLog(itemId), now: Date.now(),
        on: booksOn(itemId).map(({ kind, copies, takes }) => shown(kind, copies, Math.min(takes, movable(shelf, 'out', kind, at, hand)))),
        own: printsIn(pack).filter(isBook).map((kind) => shown(kind, pack[kind], movable(shelf, 'in', kind, at, hand))),
      });
    },
    async press(what) {
      const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
      refused = '';
      if (verb === 'look') looks = of;
      else if (verb === 'shut') shutBook();
      else if (verb === 'for') {
        const who = whoIsMeant(of, [me(), ...people()], shelfAt(itemId)?.label.opens);
        if (who) letTakeBooks(itemId, who, editsRoom());
      } else if (isBook(of)) {
        const shelf = useShelf(itemId);
        if (!shelf) return;
        if (verb === 'read') {
          if ((shelf.ore[of] ?? 0) < 1) return;
          readBook(of, shelf.id);
          done(beginWords(of, ' in this room'));
        } else if (verb === 'take' || verb === 'put') {
          const moved = await moveCargo(shelf.id, verb === 'put' ? 'in' : 'out', of, 1, at, () => !gone);
          if (typeof moved === 'string') refused = moveRefusal(moved);
          else if (moved > 0 && verb === 'put') looks = of;
          // (What they took along is in their fox's paws, as out of a crate.)
          else if (moved > 0) takeInPaws(of);
        }
      }
    },
  });
  return {
    ...panel,
    unmount() {
      gone = true;
      panel.unmount();
    },
  };
}
