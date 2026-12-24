/**
 * 🌱 At a plant rack: a small panel beside it says what its plants do and how
 * far they have grown, and takes the ice they need out of the player's pack.
 *
 * What it says is plantRackPanel.ts's.
 */

import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';
import { rackPanelHtml } from './plantRackPanel';
import { ownWater } from './waterDoc';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

export function createPlantRackUI(itemId: string): DeviceUI {
  let refused = '';
  return createMachinePanel({
    id: 'device-plant-rack',
    html: () => rackPanelHtml({ wants: waterIn(itemId)?.wants ?? 0, sown: ownWater().sown.get(itemId), ice: readPack().ice, refused }, Date.now()),
    async press() {
      const put = await meltIce(() => waterIn(itemId)?.wants ?? 0);
      refused = typeof put === 'string' ? meltRefusal(put) : '';
    },
  });
}
