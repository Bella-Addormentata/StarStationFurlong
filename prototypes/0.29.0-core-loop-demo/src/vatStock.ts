/**
 * 🧬 At a clone vat, from the day on that a clone takes anything (cloneCost.ts): how many
 * its station can make, and ice out of the player's pack into it. Anybody may put some in.
 *
 * What it says is cloneVatPanel.ts's. createCloneVatUI (devices.ts) has it in its panel.
 */

import { clonesCost } from './cloneCost';
import { cloneStoresHere } from './cloneHere';
import { vatStockHtml } from './cloneVatPanel';
import { co2Here } from './co2Here';
import { hydrogenHere } from './hydrogenHere';
import type { LivePanel } from './machinePanel';
import { readPack } from './orePack';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

/** `free`: clones take nothing here. Null until that day: there is nothing to say. */
export function vatStock(itemId: string, free: boolean): LivePanel | null {
  if (!clonesCost()) return null;
  let refused = '';
  const wants = (): number => waterIn(itemId)?.wants ?? 0;
  return {
    html: () => vatStockHtml({
      free, stores: cloneStoresHere(), tanks: { co2: typeof co2Here() === 'number', hydrogen: typeof hydrogenHere() === 'number' }, wants: wants(), ice: readPack().ice, refused,
    }),
    async press() {
      const put = await meltIce(wants);
      refused = typeof put === 'string' ? meltRefusal(put) : '';
    },
  };
}
