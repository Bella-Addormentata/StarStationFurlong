/**
 * 🫧 At an electrolysis machine: a small panel beside it says how full the
 * tanks of this module are, and makes fuel for them out of the ice in the
 * player's pack.
 *
 * What it says is electrolysisPanel.ts's, and iceFuelHere.ts does it.
 */

import type { DeviceUI } from './devices';
import { electrolysisPanelHtml } from './electrolysisPanel';
import { fuelFromIce, tanksHere } from './iceFuelHere';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';
import { meltRefusal } from './waterPanel';

export function createElectrolysisUI(): DeviceUI {
  let last: number | string = 0;
  return createMachinePanel({
    id: 'device-electrolysis',
    html: () => electrolysisPanelHtml({ ...tanksHere(), ice: readPack().ice, last }, Date.now()),
    async press() {
      const put = await fuelFromIce();
      last = typeof put === 'string' ? meltRefusal(put) : put;
    },
  });
}
