/**
 * 🏬 At a rack: a panel beside it says what stands in each of its bays, and lets the player go
 * to that, or put in a crate that they brought, or a new one. It has what went in and out, and
 * lets who may edit the room say who else uses its racks, and take out the room's share.
 *
 * What it says is rackPanel.ts's. Pinned by rackUI.test.ts.
 */

import { cargo } from './arms';
import { staysWords } from './armsBar';
import { dueOf, quoteFor, whyNotDown } from './armsHere';
import type { Around } from './armsHere';
import { moveRefusal } from './cratePanel';
import type { Named } from './crates';
import { crateOf } from './cratesDoc';
import { moveCargo, newCrate, takeShare } from './cratesHere';
import { whoIsMeant } from './crateUI';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { createMachinePanel } from './machinePanel';
import { noOre, oreTotal } from './ore';
import { inArms, packRoom } from './orePack';
import { pieceInBay } from './rackFloor';
import { rackPanelHtml } from './rackPanel';
import type { RackPage } from './rackPanel';
import { layDown, ownRolls } from './pilesHere';
import { bayOf } from './racks';
import { inRack } from './racksHere';
import { isRoll } from './rollKinds';
import { rollRefusal } from './rollPanel';
import { takeInPaws } from './spoolHere';
import { asShare, newest } from './warehouse';
import { isMarkedOut, logsOf, markOut, shareNoted, usersNoted } from './warehouseDoc';
import { askShare, letUse, mayUse, noteAtRack, roomsShare } from './warehouseHere';

export interface RackUIDeps {
  itemId: string;
  around: Around;
  /** The players to pick from who may use the racks. */
  people(): readonly Named[];
  /** The player goes to this crate, and leaves the panel for that. */
  goTo(crate: string): void;
  /** They put what they have with them in this bay, and leave the panel for that, too. `quote`:
   *  what the panel said of that (armsHere.ts quoteFor). */
  putIn(bay: string, quote: string): void;
}

export function createRackUI({ itemId, around, people, goTo, putIn }: RackUIDeps): DeviceUI {
  let page: RackPage = 'bays';
  let refused = '';

  /** A new crate goes in this bay. */
  function putNew(no: number): void {
    if (!mayUse(around.editsRoom())) return;
    const bay = bayOf(itemId, no);
    const out = newCrate(() => {
      const at = pieceInBay(bay);
      return at ? { ...at.pos, rot: at.rot, bay } : null;
    });
    if (typeof out === 'string') refused = staysWords(out === 'coming' || out === 'bare' ? out : 'gone');
    else noteAtRack({ rack: itemId, no }, { did: 'put', crate: out.id, what: noOre() });
  }

  /** 🧶 A roll of fabric goes in this bay, or on the pile that is there. */
  async function lay(where: 'lay' | 'on', no: number, roll: string): Promise<void> {
    if (!mayUse(around.editsRoom()) || !isRoll(roll)) return;
    const [bay, there] = [bayOf(itemId, no), inRack(itemId).get(no)];
    const at = { left: around.left, editsRoom: around.editsRoom, back: noOre() };
    if (where === 'on') {
      const moved = there ? await moveCargo(there, 'in', roll, 1, at) : 0;
      refused = typeof moved === 'string' ? moveRefusal(moved) : moved === 0 ? rollRefusal('gone') : '';
      return;
    }
    const why = there ? 'gone' : await layDown(roll, () => {
      const spot = pieceInBay(bay);
      return spot ? { ...spot.pos, rot: spot.rot, bay } : null;
    }, at);
    refused = !why ? '' : why === 'bare' || why === 'many' || why === 'no floor' ? staysWords('gone') : rollRefusal(why);
  }

  return createMachinePanel({
    id: 'device-rack',
    html() {
      const [held, edits] = [inArms(), around.editsRoom()];
      return rackPanelHtml({
        page,
        crates: new Map([...inRack(itemId)].map(([no, id]) => [no, crateOf(id) ?? null])),
        me: getIdentityPub(), held, why: whyNotDown(around, cargo(held), 'rack'),
        due: oreTotal(dueOf(cargo(held), around).ore), quote: quoteFor(cargo(held), around), uses: mayUse(edits),
        edits, out: isMarkedOut(itemId), who: usersNoted(), share: shareNoted(), people: people(), got: roomsShare().ore, fits: packRoom() > 0,
        log: newest(logsOf(itemId)).map((line) => ({ ...line, label: crateOf(line.crate)?.label ?? null })), now: Date.now(), rolls: ownRolls(), refused,
      });
    },
    async press(what) {
      const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
      const crate = inRack(itemId).get(Number(of));
      refused = '';
      if (verb === 'page') page = of as RackPage;
      else if (verb === 'go' && crate) goTo(crate);
      else if (verb === 'put') {
        const [no, quote] = of.split(':');
        putIn(bayOf(itemId, Number(no)), quote);
      }
      else if (verb === 'hold') takeInPaws(isRoll(of) ? of : null);
      else if (verb === 'lay' || verb === 'on') {
        const [no, roll] = of.split(':');
        await lay(verb, Number(no), roll);
      }
      else if (verb === 'new') putNew(Number(of));
      else if (verb === 'out') { if (around.editsRoom()) markOut(itemId, of === 'yes'); }
      else if (verb === 'share') askShare(asShare(Number(of)), around.editsRoom());
      else if (verb === 'for') {
        const who = whoIsMeant(of, people(), usersNoted());
        if (who) letUse(who, around.editsRoom());
      } else if (what === 'take') {
        const out = await takeShare(around.editsRoom);
        if (typeof out === 'string') refused = moveRefusal(out);
      }
    },
  });
}
