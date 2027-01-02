/**
 * 🧬 At a clone vat, from the day on that a clone takes anything (cloneCost.ts): how many
 * its station can make, and ice out of the player's pack into it, 🌫️ or CO₂ ice into the tanks. Anybody may put some in.
 * Until then, when that begins.
 * 🏷️ Whose module it is has two more pages there: what a clone costs and who goes free, and
 * the sales (salesHere.ts).
 *
 * What it says is cloneVatPanel.ts's, and tillPanel.ts's. createCloneVatUI (devices.ts) has it in
 * its panel.
 */

import { CLONE_DAY, cloneDayWords, clonesCost } from './cloneCost';
import { cloneStoresHere } from './cloneHere';
import { vatNoticeHtml, vatStockHtml, type VatStock } from './cloneVatPanel';
import { thaws } from './co2';
import { co2Here } from './co2Here';
import { co2IceHere, thawCo2Ice } from './co2IceHere';
import type { Named } from './crates';
import { hydrogenHere } from './hydrogenHere';
import type { LivePanel } from './machinePanel';
import { readPack } from './orePack';
import { collectSales, giveBack, priceHere, setPrice, tendTill, tillHere, toggleFree, type Came } from './salesHere';
import { pageChips, pricePageHtml, salesPageHtml, type VatPage } from './tillPanel';
import { quadHere } from './waterDoc';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

const tanksHere = (): VatStock['tanks'] => ({ co2: typeof co2Here() === 'number', hydrogen: typeof hydrogenHere() === 'number' });

/** `free`: clones take nothing here. `people`: the players to pick from who else goes free. Null:
 *  there is nothing to say, as no such day is set, or it changes nothing here. */
export function vatStock(itemId: string, free: boolean, people: () => readonly Named[] = () => []): LivePanel | null {
  let refused = '';
  const fits = (): number => thaws(co2IceHere());
  const melt = async (what: 'ice' | 'thaw'): Promise<void> => {
    const put = await (what === 'ice' ? meltIce(wants) : thawCo2Ice());
    refused = typeof put === 'string' ? meltRefusal(put) : '';
  };
  if (!clonesCost()) {
    const from = free || CLONE_DAY === null ? null : cloneDayWords(CLONE_DAY);
    // (🌫️ But for CO₂ ice, which goes into the tanks on any day.)
    if (from === null && fits() === 0) return null;
    return {
      html: () => (from === null ? vatStockHtml({ free: true, stores: null, tanks: tanksHere(), wants: 0, ice: 0, thaws: fits(), refused, price: '' })
        : vatNoticeHtml(from, tanksHere(), quadHere() || undefined, { thaws: fits(), refused })),
      press: (what) => (what === 'thaw' ? melt(what) : undefined),
    };
  }
  let page: VatPage = 'vat';
  /** What came of the last button on the owner's pages, and whether that is still being found out. */
  let came: Came | null = null;
  let isAsking = false;
  const wants = (): number => waterIn(itemId)?.wants ?? 0;
  const vat = (): string => vatStockHtml({
    free, stores: cloneStoresHere(), tanks: tanksHere(), wants: wants(), ice: readPack().ice, thaws: fits(), refused,
    price: priceHere('clone'),
  });
  const ask = async (does: Promise<Came | null>): Promise<void> => {
    [came, isAsking] = [{ says: 'Asking your wallet…' }, true];
    came = await does.finally(() => { isAsking = false; });
  };
  return {
    html() {
      const till = free ? null : tillHere('clone');
      if (!till) return vat();
      return pageChips(page, till) + (page === 'price' ? pricePageHtml(till, people(), came) : page === 'sales' ? salesPageHtml(till, came, Date.now()) : vat());
    },
    async press(what) {
      const [verb, of] = what.split(':');
      if (verb === 'ice' || verb === 'thaw') await melt(verb);
      else if (verb === 'page') {
        [page, came] = [of as VatPage, isAsking ? came : null];
        void tendTill(/* all */ true);
      } else if (verb === 'free') {
        const who = [...people(), ...(tillHere('clone')?.free ?? [])].find(({ key }) => key === of);
        if (who) toggleFree('clone', who);
      } else if (!isAsking) await ask(verb === 'price' ? setPrice('clone', Number(of)) : verb === 'collect' ? collectSales() : giveBack(of));
    },
  };
}
