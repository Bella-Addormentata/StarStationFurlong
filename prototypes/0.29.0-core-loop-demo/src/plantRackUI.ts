/**
 * 🌱 At a plant rack: a small panel beside it says what its plants do and how
 * far they have grown, takes the ice they need out of the player's pack, and has
 * what is ripe picked.
 *
 * What it says is plantRackPanel.ts's.
 */

import { co2Here } from './co2Here';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';
import { rackPanelHtml } from './plantRackPanel';
import { SHELVES, type CropName } from './plants';
import { feedPlants, pickCrop } from './plantsHere';
import { sownOn } from './waterDoc';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

/** `onPicked`: the player has picked it. */
export function createPlantRackUI(itemId: string, onPicked: (crop: CropName) => void): DeviceUI {
  let refused = '';
  return createMachinePanel({
    id: 'device-plant-rack',
    html: () => rackPanelHtml({ wants: waterIn(itemId)?.wants ?? 0, sown: sownOn(itemId), ice: readPack().ice, co2: co2Here(), refused }, Date.now()),
    async press(what) {
      if (what === 'co2') return feedPlants(itemId);
      const crop = SHELVES.find(({ name }) => what === `pick:${name}`);
      if (crop) {
        if (pickCrop(itemId, crop.name)) onPicked(crop.name);
        return;
      }
      const put = await meltIce(() => waterIn(itemId)?.wants ?? 0);
      refused = typeof put === 'string' ? meltRefusal(put) : '';
    },
  });
}
