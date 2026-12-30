/**
 * 🧶 At a KNITTING MACHINE: a panel beside it with the knits that the player drew, and what each takes.
 *
 * What it says is knittingPanel.ts's, and knittingHere.ts does it.
 */

import { co2Here } from './co2Here';
import type { FindSpot } from './cratesHere';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { callOffKnit, knitBlocked, mayCallOffKnit, startKnitting } from './knittingHere';
import { knittingAt } from './knittingDoc';
import { knitOf, knitRefusal, knittingPanelHtml } from './knittingPanel';
import { knitPicture } from './knitPaint';
import { keptKnits } from './knitsHere';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';

export interface KnittingUIDeps {
  itemId: string;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the machine. */
  find: FindSpot;
}

export function createKnittingUI({ itemId, editsRoom, find }: KnittingUIDeps): DeviceUI {
  let [refused, sure] = ['', false];
  return createMachinePanel({
    id: 'device-knitting-machine',
    html() {
      const on = knittingAt(itemId);
      return knittingPanelHtml({
        on, me: getIdentityPub(), now: Date.now(), blocked: knitBlocked(itemId), mayStop: !!on && mayCallOffKnit(on, editsRoom()), sure,
        kept: on ? [] : keptKnits(), pack: readPack(), co2: co2Here() ?? 0, refused, picture: knitPicture,
      });
    },
    async press(what) {
      const wasSure = sure;
      [refused, sure] = ['', false];
      if (what.startsWith('knit:')) {
        const knit = knitOf(what.slice('knit:'.length), keptKnits());
        const why = knit ? await startKnitting(itemId, knit) : null;
        refused = why ? knitRefusal(why) : '';
      } else if (what === 'off') {
        const on = knittingAt(itemId);
        if (on && wasSure && mayCallOffKnit(on, editsRoom())) callOffKnit(itemId, find);
        else sure = !!on;
      }
    },
  });
}
