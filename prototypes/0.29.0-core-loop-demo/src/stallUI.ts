/**
 * 🏷️ Buying at a panel: what a player does with the buttons for what is for sale there, at a crate
 * (crateUI.ts) or 🛢️ a gas can (gasCanUI.ts). What those say is stallPanel.ts's, and dealHere.ts does it.
 */

import { moveRefusal, outRefusal } from './cratePanel';
import { nameOf, type Crate } from './crates';
import { newCrate } from './cratesHere';
import type { FindSpot } from './cratesHere';
import { buyAt, canBuy, needsOwn, offersAt } from './dealHere';
import { NOT_SOLD, ownOf, wantsOf, type Deal } from './stallPanel';

/** `left`: units that the ship around it can still carry. `find`: a free spot near the player, for a crate or a
 *  gas can of their own. */
export function buyingAt(itemId: string, { left, find }: { left(): number; find: FindSpot }) {
  /** Why nothing came of the last button, if so. */
  let refused = '';
  /** How often the player has left the panel: a press that still waits for its turn then buys nothing. */
  let gone = 0;
  return {
    refused: (): string => refused,
    deals(crate: Crate): Deal[] {
      const ship = left();
      return offersAt(crate).map((offer) => ({ ...offer, most: canBuy(offer, ship), needs: needsOwn(offer) }));
    },
    /** A button was pressed. (It may be none of these.) */
    async press(what: string): Promise<void> {
      refused = '';
      const [before, wants, own] = [gone, wantsOf(what), ownOf(what)];
      if (own) {
        const put = newCrate(find, undefined, own);
        if (typeof put === 'string') refused = outRefusal(put, nameOf(`${own}-`));
      } else if (wants) {
        const bought = await buyAt(itemId, wants, left, () => gone === before);
        if (typeof bought === 'string') refused = bought === 'gone' ? NOT_SOLD : moveRefusal(bought);
      }
    },
    leave(): void {
      gone++;
    },
  };
}
