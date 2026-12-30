/**
 * 🧰 At the room's trunk: a panel beside it shows the tools and outfits in it, puts an outfit on
 * the player, moves ore and ice between their pack and the tray that they share with everybody,
 * and lets who may edit the room say who can take out whatever is in that. 🔧 A tool that a player made can be taken out
 * again in its box.
 *
 * What it says is trunks.ts's, and trunksHere.ts does it. Pinned by trunkUI.test.ts.
 */

import { mayTakeTool, takeToolOut } from './benchHere';
import type { Named } from './crates';
import { crateOf } from './cratesDoc';
import { me, type FindSpot } from './cratesHere';
import { movingAt, whoIsMeant } from './crateUI';
import type { DeviceUI } from './devices';
import { getItemDef } from './items';
import { createMachinePanel } from './machinePanel';
import { loadSavedOutfitId } from './outfits';
import { trunkPanelHtml } from './trunks';
import { letTake, madeToolsIn, thingsIn, trunkAt, useTrunk } from './trunksHere';

export interface TrunkUIDeps {
  itemId: string;
  /** Units that the ship around it can still carry (devices.ts cargoLeft). */
  left(): number;
  /** The players to pick from who may take out anything. */
  people(): readonly Named[];
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Put an outfit on the player, by its id (outfits.ts). */
  wear(outfit: string): void;
  /** 🔧 Free floor near the player. */
  find: FindSpot;
}

export function createTrunkUI({ itemId, left, people, editsRoom, wear, find }: TrunkUIDeps): DeviceUI {
  const moving = movingAt({ left, editsRoom: () => false });
  let at: number | string = -1;
  let stays = '';
  const panel = createMachinePanel({
    id: 'device-trunk',
    html() {
      const trunk = trunkAt(itemId);
      return trunkPanelHtml({
        things: thingsIn(itemId), at, stays,
        made: madeToolsIn(itemId).map(({ kind, crate }) => ({ id: crate.id, kind, by: crate.label.by.name, takes: mayTakeTool(crate, editsRoom()) })),
        wears: loadSavedOutfitId() ?? 'default',
        tray: trunk && { ...moving.state(trunk), people: people(), lets: editsRoom() },
      });
    },
    async press(what) {
      const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
      const outfit = typeof at === 'number' ? getItemDef(thingsIn(itemId)[at])?.outfit : undefined;
      stays = '';
      if (verb === 'thing') at = Number(of);
      else if (verb === 'made') at = of;
      else if (what === 'out-of') {
        if (typeof at === 'string' && crateOf(at)) stays = takeToolOut(at, find, editsRoom()) ?? '';
      }
      else if (what === 'wear') {
        if (outfit) wear(outfit);
      } else if (verb === 'for') {
        const who = whoIsMeant(of, [me(), ...people()], trunkAt(itemId)?.label.opens);
        if (who) letTake(itemId, who, editsRoom());
      } else {
        const trunk = useTrunk(itemId);
        if (trunk) await moving.press(trunk.id, what);
      }
    },
  });
  return {
    ...panel,
    unmount() {
      panel.unmount();
      moving.leave();
    },
  };
}
