/**
 * 🛢️ At a gas can: a small panel beside it says what is in it and who can open it, fills it out of
 * the module's tanks, empties it into them or into another can, and lets whose it is say who else
 * can open it, 📮 and where it is sent. 🏷️ And whoever may not open it can buy there what its owner has
 * listed on the market.
 *
 * What it says is gasCanPanel.ts's, and gasCanHere.ts does it.
 */

import { crateOf, crates } from './cratesDoc';
import { isMine, letOpen, mayTakeAway, sendTo, takeAway } from './cratesHere';
import type { AtCrate } from './cratesHere';
import { moveRefusal } from './cratePanel';
import { whoIsMeant } from './crateUI';
import type { CrateUIDeps } from './crateUI';
import { isCan } from './crates';
import type { Crate } from './crates';
import type { DeviceUI } from './devices';
import { readAllFurniture } from './furnitureDoc';
import { FLUIDS } from './gasCan';
import { TANKS, allTanks, pourOver, pourable } from './gasCanHere';
import { PARTS, gasCanPanelHtml, unitsAt } from './gasCanPanel';
import type { Part } from './gasCanPanel';
import { getIdentityPub } from './keypair';
import { createMachinePanel, panelLine, panelTitle } from './machinePanel';
import { noOre } from './ore';
import { buyingAt } from './stallUI';

/** A hose reaches this far from one can to another, m, and there is room for so many on the panel. */
const HOSE = 4;
const MOST_BESIDE = 4;

/** The other cans near this one, the nearest first. */
export function cansBeside(id: string): Crate[] {
  const all = readAllFurniture();
  const at = all.get(id);
  const far = (other: string): number => {
    const there = all.get(other);
    return at && there ? Math.hypot(there.x - at.x, there.z - at.z) : Infinity;
  };
  return crates().filter((one) => isCan(one.id) && one.id !== id && far(one.id) <= HOSE).sort((a, b) => far(a.id) - far(b.id)).slice(0, MOST_BESIDE);
}

export function createGasCanUI({ itemId, left, people, stops, find, editsRoom, stays, pickUp }: CrateUIDeps): DeviceUI {
  const sale = buyingAt(itemId, { left, find });
  let part: Part = 'all';
  let refused = '';
  /** What the player took out of the tanks since they came to it: that they may put back. */
  let at: AtCrate = { left, editsRoom, back: noOre() };
  let gone = false;

  const panel = createMachinePanel({
    id: 'device-gas-can',
    html() {
      const can = crateOf(itemId);
      // (Somebody else took it away, or its record makes no sense.)
      if (!can) return panelTitle('🛢️ GAS CAN') + panelLine('Nothing says whose this one is, so it stays shut.');
      const [room, why] = [left(), stays()];
      return gasCanPanelHtml({
        can, me: getIdentityPub(), tanks: allTanks(), edits: editsRoom(), beside: cansBeside(itemId), left: room, part, refused: sale.refused() || refused,
        deals: sale.deals(can),
        fits: (way, kind, other) => pourable(can, way, kind, { ...at, left: () => room }, other),
        people: isMine(can) ? people() : [],
        stops: stops(),
        lift: why === 'big' ? why : why === null,
        away: mayTakeAway(can, editsRoom()),
      });
    },
    async press(what) {
      const [verb, of, other = TANKS] = what.split(':');
      refused = '';
      await sale.press(what);
      if (verb === 'part') part = PARTS.find((one) => one.part === of)?.part ?? part;
      else if (verb === 'in' || verb === 'out') {
        const [fluid, here] = [FLUIDS.find(({ kind }) => kind === of), at];
        // (Who has left by the time it is their turn wants nothing any more.)
        const poured = fluid ? await pourOver(itemId, verb, fluid.kind, unitsAt(part, fluid.kind), here, other, () => !gone) : 0;
        if (typeof poured === 'string') refused = moveRefusal(poured);
      } else if (what === 'away') takeAway(itemId, editsRoom());
      else if (what === 'lift') pickUp();
      else if (verb === 'for') {
        const who = whoIsMeant(of, people(), crateOf(itemId)?.label.opens);
        if (who) letOpen(itemId, who);
      } else if (verb === 'send') {
        const room = what.slice('send:'.length);
        const place = room === '' ? null : stops().find((one) => one.room === room);
        if (place !== undefined) sendTo(itemId, place);
      }
    },
  });
  return {
    ...panel,
    mount(host) {
      [gone, at] = [false, { left, editsRoom, back: noOre() }];
      panel.mount(host);
    },
    unmount() {
      gone = true;
      sale.leave();
      panel.unmount();
    },
  };
}
