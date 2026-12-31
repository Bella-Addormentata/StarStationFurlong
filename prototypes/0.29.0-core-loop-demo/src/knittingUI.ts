/**
 * 🧶 At a KNITTING MACHINE: a panel beside it to load it with yarn, with the patterns that the player drew, and what each
 * takes in those colours.
 *
 * What it says is knittingPanel.ts's, and knittingHere.ts does it.
 */

import { co2Here } from './co2Here';
import type { FindSpot } from './cratesHere';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { callOffKnit, knitBlocked, mayCallOffKnit, startKnitting } from './knittingHere';
import { dyed, type YarnNo } from './knit';
import { knittingAt, loadYarns, yarnsOn } from './knittingDoc';
import { knitRefusal, knittingPanelHtml, patternOf, reloaded } from './knittingPanel';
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
  let yarn: YarnNo = 0;
  /** What it was loaded with as the player saw it last: they get those colours, whoever is at it as well. */
  let yarns = yarnsOn(itemId);
  return createMachinePanel({
    id: 'device-knitting-machine',
    html() {
      const on = knittingAt(itemId);
      yarns = yarnsOn(itemId);
      return knittingPanelHtml({
        on, me: getIdentityPub(), now: Date.now(), blocked: knitBlocked(itemId), mayStop: !!on && mayCallOffKnit(on, editsRoom()), sure,
        kept: on ? [] : keptKnits(), pack: readPack(), co2: co2Here() ?? 0, refused, picture: knitPicture, yarns, yarn,
      });
    },
    async press(what) {
      const wasSure = sure;
      [refused, sure] = ['', false];
      if (what.startsWith('knit:')) {
        const pattern = patternOf(what.slice('knit:'.length), keptKnits());
        const why = pattern ? await startKnitting(itemId, dyed(pattern, yarns)) : null;
        refused = why ? knitRefusal(why) : '';
      } else if (what.startsWith('yarn:')) yarn = Number(what.slice('yarn:'.length)) as YarnNo;
      else if (what.startsWith('dye:')) loadYarns(itemId, reloaded(yarnsOn(itemId), yarn, what.slice('dye:'.length)));
      else if (what === 'off') {
        const on = knittingAt(itemId);
        if (on && wasSure && mayCallOffKnit(on, editsRoom())) callOffKnit(itemId, find);
        else sure = !!on;
      }
    },
  });
}
