/**
 * 🫧 At an electrolysis machine: a small panel beside it says how full the
 * tanks of this module are, and makes fuel for them out of the ice in the
 * player's pack, 💧 or of the water in the water tanks.
 *
 * What it says is electrolysisPanel.ts's, and iceFuelHere.ts does it.
 */

import type { DeviceUI } from './devices';
import { electrolysisPanelHtml } from './electrolysisPanel';
import { fuelFromIce, fuelFromWater, tanksHere } from './iceFuelHere';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';
import { waterHere } from './waterHere';
import { meltRefusal } from './waterPanel';

/** `mayChange`: may the player change the module? 🗄️ `toRack`: they go to the rack that it stands
 *  in, if it does, and leave the panel for that. */
export function createElectrolysisUI(mayChange: () => boolean, toRack?: () => void): DeviceUI {
  let last: number | string = 0;
  return createMachinePanel({
    id: 'device-electrolysis',
    html: () => electrolysisPanelHtml({ ...tanksHere(), ice: readPack().ice, water: { ...waterHere(), may: mayChange() }, last, inRack: toRack !== undefined }, Date.now()),
    async press(what) {
      if (what === 'rack') return toRack?.();
      const put = await (what === 'water' ? fuelFromWater(mayChange) : fuelFromIce());
      last = typeof put === 'string' ? meltRefusal(put) : put;
    },
  });
}
