/** 🚀 At a crate (crateUI.ts): what there is to know of the stores of companies, and making it a company's. What the
 *  panel says of that is storesPanel.ts's, and companyStores.ts and cratesHere.ts do it. */

import { companiesToGive, storesLog } from './companyStores';
import { moveRefusal } from './cratePanel';
import type { Crate } from './crates';
import { giveToCompany, isMine } from './cratesHere';
import type { StoresState } from './storesPanel';

/** So long it stays the same, ms: a panel asks in every frame. */
const LOOK_MS = 1000;
/** So many lines are on it. */
const MOST_SHOWN = 4;

export function storesAt(itemId: string) {
  let looked = { at: -Infinity, companies: [] as StoresState['companies'], log: [] as StoresState['log'] };
  let [sure, refused] = ['', ''];
  return {
    refused: (): string => refused,
    state(crate: Crate, now = performance.now()): StoresState {
      if (now - looked.at >= LOOK_MS) {
        looked = {
          at: now,
          companies: isMine(crate) ? companiesToGive().map(({ id, name }) => ({ id, name })) : [],
          log: crate.label.co ? storesLog(crate.label.by.key).filter((line) => line.crate === itemId).slice(0, MOST_SHOWN) : [],
        };
      }
      return { companies: looked.companies, log: looked.log, sure, now: Date.now() };
    },
    /** A button was pressed. (It may be none of these.) */
    async press(what: string): Promise<void> {
      const [verb, step, co = ''] = what.split(':');
      refused = '';
      // (Any other button, and they are asked again.)
      const wasSure = sure;
      sure = verb === 'company' && step === 'ask' ? co : '';
      if (verb !== 'company' || step !== 'sure' || co !== wasSure) return;
      const given = await giveToCompany(itemId, co);
      looked.at = -Infinity;
      refused = typeof given === 'string' ? moveRefusal(given) : given ? '' : 'That crate is not yours to give to this company any more.';
    },
    leave(): void {
      sure = '';
    },
  };
}
