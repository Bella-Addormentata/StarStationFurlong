/**
 * 🌱 At a plant rack: a small panel beside it says what its plants do and how
 * far they have grown, takes the ice they need out of the player's pack, and has
 * what is ripe picked. 🧶 And it has cotton grow there instead of food.
 *
 * What it says is plantRackPanel.ts's.
 */

import { thaws } from './co2';
import { co2Here } from './co2Here';
import { co2IceHere, thawCo2Ice } from './co2IceHere';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { packRoom, readPack } from './orePack';
import { rackPanelHtml } from './plantRackPanel';
import { COTTON_GIVES, SHELVES, type CropName } from './plants';
import { feedPlants, pickCotton, pickCrop, sowCotton, sowFood } from './plantsHere';
import { growsCotton, sownOn } from './waterDoc';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

const refusal = (why: 'coming' | 'full' | 'unsaved'): string => (why === 'full' ? `The cotton is ${COTTON_GIVES}, and your pack has room for ${packRoom()} more.` : why === 'unsaved' ? 'Your pack cannot be saved in this browser, so the cotton stays where it is.' : meltRefusal(why));

/** `onPicked`: the player has picked food to eat. `mayTend`: whether they may furnish the room. */
export function createPlantRackUI(itemId: string, onPicked: (crop: CropName) => void, mayTend = (): boolean => false): DeviceUI {
  let refused = '';
  return createMachinePanel({
    id: 'device-plant-rack',
    html: () => rackPanelHtml({ wants: waterIn(itemId)?.wants ?? 0, sown: sownOn(itemId), ice: readPack().ice, co2: co2Here(), thaws: thaws(co2IceHere()), cotton: growsCotton(itemId), mayTend: mayTend(), refused }, Date.now()),
    async press(what) {
      const crop = SHELVES.find(({ name }) => what === `pick:${name}`);
      const did = crop ? pickCrop(itemId, crop.name)
        : what === 'co2' ? feedPlants(itemId)
        // (Asked again at each press, as the right to it may have gone since. 🌫️ Anybody may give a crop that waits its CO₂.)
        : what === 'pick:cotton' ? mayTend() && await pickCotton(itemId)
        : what === 'cotton' ? (mayTend() || growsCotton(itemId)) && sowCotton(itemId)
        : what === 'thaw' ? await thawCo2Ice()
        : what === 'food' ? mayTend() && sowFood(itemId)
        : await meltIce(() => waterIn(itemId)?.wants ?? 0);
      refused = typeof did === 'string' ? (what === '' || what === 'thaw' ? meltRefusal(did as 'coming' | 'unsaved') : refusal(did)) : '';
      if (crop && did === true) onPicked(crop.name);
    },
  });
}
