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

/** `mayChange`: may the player change the module? */
export function createElectrolysisUI(mayChange: () => boolean): DeviceUI {
  let last: number | string = 0;
  return createMachinePanel({
    id: 'device-electrolysis',
    html: () => {
      const { left, tanks } = waterHere();
      return electrolysisPanelHtml({ ...tanksHere(), ice: readPack().ice, water: { left, tanks, may: mayChange() }, last }, Date.now());
    },
    async press(what) {
      const put = await (what === 'water' ? fuelFromWater(mayChange) : fuelFromIce());
      last = typeof put === 'string' ? meltRefusal(put) : put;
    },
  });
}
