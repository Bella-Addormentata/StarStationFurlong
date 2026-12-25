/**
 * 🏬 At a rack: a panel beside it says what stands in each of its bays, and lets the player go
 * to that, or put in a crate that they brought, or a new one.
 *
 * What it says is rackPanel.ts's. Pinned by rackUI.test.ts.
 */

import { cargo } from './arms';
import { staysWords } from './armsBar';
import { whyNotDown } from './armsHere';
import type { Around } from './armsHere';
import { crateOf } from './cratesDoc';
import { newCrate } from './cratesHere';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { createMachinePanel } from './machinePanel';
import { inArms } from './orePack';
import { crateInBay } from './rackFloor';
import { rackPanelHtml } from './rackPanel';
import { bayOf } from './racks';
import { inRack } from './racksHere';

export interface RackUIDeps {
  itemId: string;
  around: Around;
  /** The player goes to this crate, and leaves the panel for that. */
  goTo(crate: string): void;
  /** They put what they have with them in this bay, and leave the panel for that, too. */
  putIn(bay: string): void;
}

export function createRackUI({ itemId, around, goTo, putIn }: RackUIDeps): DeviceUI {
  let refused = '';
  return createMachinePanel({
    id: 'device-rack',
    html() {
      const held = inArms();
      const crates = new Map([...inRack(itemId)].map(([no, id]) => [no, crateOf(id) ?? null]));
      return rackPanelHtml({ crates, me: getIdentityPub(), held, why: whyNotDown(around, cargo(held), true), refused });
    },
    press(what) {
      const [verb, no] = [what.slice(0, what.indexOf(':')), Number(what.slice(what.indexOf(':') + 1))];
      const [crate, bay] = [inRack(itemId).get(no), bayOf(itemId, no)];
      refused = '';
      if (verb === 'go' && crate) goTo(crate);
      else if (verb === 'put') putIn(bay);
      else if (verb === 'new') {
        const out = newCrate(() => {
          const at = crateInBay(bay);
          return at ? { ...at.pos, rot: at.rot, bay } : null;
        });
        if (typeof out === 'string') refused = out === 'coming' || out === 'bare' ? staysWords(out) : staysWords('gone');
      }
    },
  });
}
