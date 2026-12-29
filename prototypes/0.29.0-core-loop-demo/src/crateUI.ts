/**
 * 📦 At a crate: a small panel beside it says what is in it and who can open it, moves ore
 * between it and the player's pack, 🧱 and building materials between it and the room's, and
 * lets whose it is say who else can, 📮 where it is sent, and what that pays. 🏷️ And whoever may not
 * open it can buy there what its owner has listed on the market.
 *
 * What it says is cratePanel.ts's, and cratesHere.ts does it.
 */

import { jackInHand } from './armsHere';
import type { Stays } from './armsHere';
import { CARGO } from './cargo';
import type { CargoKind } from './cargo';
import type { Crate, CrateLabel, Named, Place } from './crates';
import { crateOf } from './cratesDoc';
import { atHand, isMine, letOpen, mayTakeAway, movable, moveCargo, payFor, sendTo, takeAway } from './cratesHere';
import type { AtCrate } from './cratesHere';
import { AMOUNTS, cratePanelHtml, moveRefusal, quoted } from './cratePanel';
import type { Amount, MovingState } from './cratePanel';
import { buyAt, canBuy, offersAt } from './dealHere';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { createMachinePanel, panelLine, panelTitle } from './machinePanel';
import { asOreCount, noOre, oreTotal } from './ore';
import { bayWith } from './racksHere';
import { NOT_SOLD, wantsOf } from './stallPanel';
import type { Share } from './warehouse';
import { dueHere, mayUse, shareFor } from './warehouseHere';

export interface CrateUIDeps {
  itemId: string;
  /** Units that the ship around it can still carry; no end to them where it is no ship
   *  (devices.ts cargoLeft). */
  left(): number;
  /** The players to pick from who else may open it. */
  people(): readonly Named[];
  /** 📮 The stops to pick from where it goes (freightHere.ts). */
  stops(): readonly Place[];
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Why the player can't pick it up, crate and all, in their arms or with their jack, or null
   *  if they can (armsHere.ts). */
  stays(): Stays | null;
  /** They pick it up, and leave the panel for that. */
  pickUp(): void;
}

/** What the player moves with a panel's buttons, at a crate, 🗄️ a drawer (drawerUI.ts) or 🧰 a
 *  trunk (trunkUI.ts). */
export function movingAt({ left, editsRoom }: Omit<AtCrate, 'back'>) {
  let amount: Amount = 'all';
  let refused = '';
  /** By what each is called. (🗄️ Another player may have the drawer by now: what went into the
   *  one before is nothing to take back out of that.) */
  const all = new Map<string, AtCrate>();
  /** How often the player has left the panel. */
  let gone = 0;
  const atThe = (id: string): AtCrate => all.get(id) ?? all.set(id, { left, editsRoom, back: noOre() }).get(id)!;
  /** 🏬 What is asked for the room of what goes into this one, if it is in a rack. */
  const asked = (id: string): Share | undefined => (bayWith(id) ? shareFor(editsRoom()) : undefined);
  return {
    /** All that there is to know for that. (Read once: it is asked for in every frame.) */
    state(crate: Crate): MovingState {
      const at = atThe(crate.id);
      const [hand, room, share] = [atHand(at), left(), asked(crate.id)];
      const rack = share !== undefined && {
        uses: mayUse(editsRoom()), share, due: (kind: CargoKind, units: number) => oreTotal(dueHere(crate, { ...noOre(), [kind]: units }, editsRoom()).ore),
      };
      return { crate, me: getIdentityPub(), ...hand, left: room, amount, refused, ...(rack && { rack }), fits: (way, kind) => movable(crate, way, kind, { ...at, left: () => room }, hand) };
    },
    /** A button was pressed. (It may be none of these.) `still`: is the panel for the same one
     *  even as its turn comes? */
    async press(id: string, what: string, still = (): boolean => true): Promise<void> {
      const [verb, of] = what.split(':');
      refused = '';
      if (verb === 'amount') amount = AMOUNTS.find((n) => `${n}` === of) ?? amount;
      else if (verb === 'in' || verb === 'out') {
        const cargo = CARGO.find(({ kind }) => kind === of);
        const before = gone;
        // (🏬 They were told how much of it is for the room, and that may have changed by now.)
        const wants = (units: number, due: number): boolean => gone === before && still() && what === `${verb}:${of}${verb === 'in' ? quoted(units, due, asked(id)) : ''}`;
        const moved = cargo ? await moveCargo(id, verb, cargo.kind, amount === 'all' ? Infinity : amount, atThe(id), wants) : 0;
        if (typeof moved === 'string') refused = moveRefusal(moved);
      }
    },
    /** Who has left takes nothing back any more, and a press that still waits for its turn then
     *  (another tab has the pack) does nothing at all. */
    leave(): void {
      gone++;
      all.clear();
    },
  };
}

export function createCrateUI({ itemId, left, people, stops, editsRoom, stays, pickUp }: CrateUIDeps): DeviceUI {
  const moving = movingAt({ left, editsRoom });
  /** 🏷️ Why nothing was bought with the last button, if so. */
  let notSold = '';
  /** How often the player has left the panel: a press that still waits for its turn then buys nothing. */
  let gone = 0;

  const panel = createMachinePanel({
    id: 'device-crate',
    html() {
      const crate = crateOf(itemId);
      // (Somebody else took it away, or its record makes no sense.)
      if (!crate) return panelTitle('📦 CRATE') + panelLine('Nothing says whose this one is, so it stays shut.');
      const why = stays();
      const [state, ship] = [moving.state(crate), left()];
      return cratePanelHtml({
        ...state,
        refused: notSold || state.refused,
        deals: offersAt(crate).map((offer) => ({ ...offer, most: canBuy(offer, ship) })),
        people: isMine(crate) ? people() : [],
        stops: stops(),
        lift: why === 'heavy' ? why : why === null && (jackInHand() ? 'jack' : true),
        away: mayTakeAway(crate, editsRoom()),
      });
    },
    async press(what) {
      notSold = '';
      const before = gone;
      await moving.press(itemId, what);
      const wants = wantsOf(what);
      if (wants) {
        const bought = await buyAt(itemId, wants, left, () => gone === before);
        if (typeof bought === 'string') notSold = bought === 'gone' ? NOT_SOLD : moveRefusal(bought);
      } else if (what === 'away') takeAway(itemId, editsRoom());
      else if (what === 'lift') pickUp();
      else if (what.startsWith('for:')) {
        const who = whoIsMeant(what.slice('for:'.length), people(), crateOf(itemId)?.label.opens);
        if (who) letOpen(itemId, who);
      } else if (what.startsWith('send:')) {
        const room = what.slice('send:'.length);
        const place = room === '' ? null : stops().find((one) => one.room === room);
        if (place !== undefined) sendTo(itemId, place);
      } else if (what.startsWith('pay:')) {
        const [, kind, n] = what.split(':');
        payFor(itemId, asOreCount({ [kind]: Number(n) }) ?? noOre());
      }
    },
  });
  return {
    ...panel,
    unmount() {
      panel.unmount();
      moving.leave();
      gone++;
    },
  };
}

/** Who a button that says who may open a crate is for (cratePanel.ts letting): one of the
 *  players to pick from, or one of those who may already. */
export function whoIsMeant(of: string, people: readonly Named[], opens: CrateLabel['opens'] = []): 'nobody' | 'all' | Named | undefined {
  if (of === 'nobody' || of === 'all') return of;
  return [...people, ...(opens === 'all' ? [] : opens)].find(({ key }) => key === of);
}
