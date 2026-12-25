/**
 * 📦 At a crate: a small panel beside it says what is in it and who can open it, moves ore
 * between it and the player's pack, and lets whose it is say who else can.
 *
 * What it says is cratePanel.ts's, and cratesHere.ts does it.
 */

import { jackInHand } from './armsHere';
import type { Stays } from './armsHere';
import type { Named } from './crates';
import { crateOf } from './cratesDoc';
import { isMine, letOpen, mayTakeAway, movable, moveOre, takeAway } from './cratesHere';
import type { AtCrate } from './cratesHere';
import { AMOUNTS, cratePanelHtml, moveRefusal } from './cratePanel';
import type { Amount } from './cratePanel';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { createMachinePanel, panelLine, panelTitle } from './machinePanel';
import { ORES, noOre } from './ore';
import { readPack } from './orePack';

export interface CrateUIDeps {
  itemId: string;
  /** Units that the ship around it can still carry; no end to them where it is no ship
   *  (devices.ts cargoLeft). */
  left(): number;
  /** The players to pick from who else may open it. */
  people(): readonly Named[];
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Why the player can't pick it up, crate and all, in their arms or with their jack, or null
   *  if they can (armsHere.ts). */
  stays(): Stays | null;
  /** They pick it up, and leave the panel for that. */
  pickUp(): void;
}

export function createCrateUI({ itemId, left, people, editsRoom, stays, pickUp }: CrateUIDeps): DeviceUI {
  let amount: Amount = 'all';
  let refused = '';
  const at: AtCrate = { left, back: noOre() };

  const panel = createMachinePanel({
    id: 'device-crate',
    html() {
      const crate = crateOf(itemId);
      // (Somebody else took it away, or its record makes no sense.)
      if (!crate) return panelTitle('📦 CRATE') + panelLine('Nothing says whose this one is, so it stays shut.');
      // (Read once: this is asked for in every frame.)
      const [pack, room, why] = [readPack(), left(), stays()];
      return cratePanelHtml({
        crate, me: getIdentityPub(), pack, left: room, amount, refused,
        fits: (way, kind) => movable(crate, way, kind, { ...at, left: () => room }, pack),
        people: isMine(crate) ? people() : [],
        lift: why === 'heavy' ? why : why === null && (jackInHand() ? 'jack' : true),
        away: mayTakeAway(crate, editsRoom()),
      });
    },
    async press(what) {
      const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
      refused = '';
      if (verb === 'amount') amount = AMOUNTS.find((n) => `${n}` === of) ?? amount;
      else if (what === 'away') takeAway(itemId, editsRoom());
      else if (what === 'lift') pickUp();
      else if (verb === 'for') {
        const who = of === 'nobody' || of === 'all' ? of : [...people(), ...namedOn(itemId)].find(({ key }) => key === of);
        if (who) letOpen(itemId, who);
      } else if (verb === 'in' || verb === 'out') {
        const ore = ORES.find(({ kind }) => kind === of);
        const moved = ore ? await moveOre(itemId, verb, ore.kind, amount === 'all' ? Infinity : amount, at) : 0;
        if (typeof moved === 'string') refused = moveRefusal(moved);
      }
    },
  });
  return {
    ...panel,
    unmount() {
      panel.unmount();
      // Who has left takes nothing back any more, by a press that waits for its turn either.
      at.back = noOre();
    },
  };
}

/** The players named on a crate. */
function namedOn(id: string): readonly Named[] {
  const opens = crateOf(id)?.label.opens;
  return opens === undefined || opens === 'all' ? [] : opens;
}
