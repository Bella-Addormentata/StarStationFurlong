/**
 * 🤝 At a mat on the floor: a small panel beside it says what lies on either side of it, moves
 * ore and ice between the player's pack and theirs, and is where they say OK to the swap.
 *
 * What it says is swapPanel.ts's, and swapsHere.ts does it. Pinned by swapUI.test.ts.
 */

import { AMOUNTS, moveRefusal } from './cratePanel';
import type { Amount } from './cratePanel';
import type { Named } from './crates';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { ORES } from './ore';
import { readPack } from './orePack';
import { okTo, swapPanelHtml } from './swapPanel';
import { movePart, puttable, sayOk, swapWith, takeOkBack, takeWaiting, takeable } from './swapsHere';
import { isRoll } from './rollKinds';
import { isYarn } from './yarn';

export interface SwapUIDeps {
  /** Who is on the other side. */
  other: Named;
  /** Units that the ship around it can still carry; no end to them where it is no ship
   *  (devices.ts cargoLeft). */
  left(): number;
  /** Is this player in the room? */
  isHere(key: string): boolean;
}

export function createSwapUI({ other, left, isHere }: SwapUIDeps): DeviceUI {
  let amount: Amount = 10;
  let refused = '';
  /** The player has left the panel: a press that still waits for its turn then (another tab has
   *  the pack) does nothing at all. */
  let gone = false;
  const still = (): boolean => !gone;

  const panel = createMachinePanel({
    id: 'device-swap',
    html() {
      const [swap, room] = [swapWith(other), left()];
      return swapPanelHtml({
        swap, here: isHere(other.key), pack: readPack(), left: room, amount, refused,
        fits: (way, kind) => (way === 'in' ? puttable(swap, kind, () => room) : takeable(swap, kind)),
      });
    },
    async press(what) {
      const [verb, of, units] = what.split(':');
      refused = '';
      if (verb === 'amount') amount = AMOUNTS.find((n) => `${n}` === of) ?? amount;
      else if (verb === 'in' || verb === 'out') {
        const ore = isYarn(of) || isRoll(of) ? { kind: of } : ORES.find(({ kind }) => kind === of);
        // (No more than it said on the button, whatever there is by now.)
        const moved = ore ? await movePart(other, verb, ore.kind, Number(units), left, still) : 0;
        if (typeof moved === 'string') refused = moveRefusal(moved);
      } else if (verb === 'ok') {
        // (To what they saw there, or to nothing.)
        const swap = swapWith(other);
        const said = what === okTo(swap) && await sayOk(other, swap, still);
        if (typeof said === 'string') refused = moveRefusal(said);
      } else if (verb === 'not') await takeOkBack(other);
      else if (verb === 'take') {
        const took = await takeWaiting(other, still);
        if (typeof took === 'string') refused = moveRefusal(took);
      }
    },
  });
  return {
    ...panel,
    unmount() {
      panel.unmount();
      gone = true;
    },
  };
}
