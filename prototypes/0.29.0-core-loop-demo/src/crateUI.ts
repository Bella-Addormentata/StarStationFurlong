/**
 * 📦 At a crate: a small panel beside it says what is in it and who can open it, moves ore
 * between it and the player's pack, 🧱 and building materials between it and the room's, and
 * lets whose it is say who else can, 📮 where it is sent, and what that pays. 🏷️ And whoever may not
 * open it can buy there what its owner has listed on the market. 🏷️ A printed label goes on it here (signsHere.ts). 🚀 Whose it is can also make it a company's.
 *
 * What it says is cratePanel.ts's, and cratesHere.ts does it.
 */

import { jackInHand } from './armsHere';
import type { Around, Stays } from './armsHere';
import { repairBox, takeApartBox, toRepair, unpack, whyShut } from './benchHere';
import { repairRefusal, unpackRefusal } from './benchPanel';
import { notOnWords } from './closetPanel';
import { isBook, isPages, isPrint } from './bookKinds';
import { cargoInfo } from './cargo';
import type { CargoKind } from './cargo';
import { allowanceOf } from './companyStores';
import type { Crate, CrateLabel, Named, Place } from './crates';
import { crateOf } from './cratesDoc';
import { atHand, isMine, letOpen, mayTakeAway, movable, moveCargo, takeAway } from './cratesHere';
import type { AtCrate, FindSpot } from './cratesHere';
import { AMOUNTS, cratePanelHtml, moveRefusal, outRefusal, quoted } from './cratePanel';
import type { Amount, MovingState } from './cratePanel';
import { sendingAt } from './deliverUI';
import type { NotOn } from './closetHere';
import type { DeviceUI } from './devices';
import { getIdentityPub } from './keypair';
import { RUG } from './knit';
import { createMachinePanel, panelLine, panelTitle } from './machinePanel';
import { STOCK, isStock } from './machining';
import { isMade, noOre, oreTotal } from './ore';
import { inArms } from './orePack';
import { bayWith } from './racksHere';
import { blocksIn, blocksInPaws, takeBlocks } from './blocksHere';
import { layOutRoll, ownRolls, unravel } from './pilesHere';
import { isRoll, type RollKind } from './rollKinds';
import { rollRefusal } from './rollPanel';
import { ownTags, peelOff, stickOn, takesTag } from './signsHere';
import { takeInPaws } from './spoolHere';
import { buyingAt } from './stallUI';
import { storesAt } from './storesUI';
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
  /** A free spot near the player, for one of their own (spawnSpot.ts). */
  find: FindSpot;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Why the player can't pick it up, crate and all, in their arms or with their jack, or null
   *  if they can (armsHere.ts). */
  stays(): Stays | null;
  /** They pick it up, and leave the panel for that. */
  pickUp(): void;
  /** 🛠️ What the room lets them unpack, and that they did: what stands there now. */
  around: Pick<Around, 'editsRoom' | 'barred'>;
  unpacked(kind: string): void;
  /** 🧵 They put on the garment that is in it. Why they can't, or null once they have it on. */
  putOn(still: () => boolean): Promise<NotOn | null>;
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
      const paws = blocksInPaws();
      const blocks = inArms() ? [] : STOCK.map((kind) => ({ kind, most: blocksIn(crate, kind), held: paws?.crate === crate.id && paws.kind === kind ? paws.units : 0 })).filter(({ most }) => most > 0);
      const rack = share !== undefined && {
        uses: mayUse(editsRoom()), share, due: (kind: CargoKind, units: number) => oreTotal(dueHere(crate, { ...noOre(), [kind]: units }, editsRoom()).ore),
      };
      return { crate, me: getIdentityPub(), ...(crate.label.co && { allowed: allowanceOf(crate) }), ...hand, ...(blocks.length > 0 && { blocks }), left: room, amount, refused, ...(rack && { rack }), fits: (way, kind) => movable(crate, way, kind, { ...at, left: () => room }, hand) };
    },
    /** A button was pressed. (It may be none of these.) `still`: is the panel for the same one
     *  even as its turn comes? */
    async press(id: string, what: string, still = (): boolean => true): Promise<void> {
      const [verb, of, many] = what.split(':');
      refused = '';
      if (verb === 'paws' && isStock(of)) takeBlocks(id, Math.min(Number(many) || 0, blocksIn(crateOf(id), of)), of);
      else if (verb === 'amount') amount = AMOUNTS.find((n) => `${n}` === of) ?? amount;
      else if (verb === 'in' || verb === 'out' || verb === 'in1' || verb === 'out1') {
        // (🧶 Off a pile and onto it they go one at a time.)
        const [way, most] = [verb.startsWith('in') ? 'in' : 'out', verb.endsWith('1') ? 1 : amount === 'all' ? Infinity : amount] as const;
        const cargo = cargoInfo(of);
        const before = gone;
        // (🏬 They were told how much of it is for the room, and that may have changed by now.)
        const wants = (units: number, due: number): boolean => gone === before && still() && (most === 1 && verb.endsWith('1') ? due === 0 : what === `${verb}:${of}${way === 'in' ? quoted(units, due, asked(id)) : ''}`);
        const moved = cargo ? await moveCargo(id, way, cargo.kind, most, atThe(id), wants) : 0;
        if (typeof moved === 'string') refused = moveRefusal(moved);
        // (🧵 Yarn that they take out is in their fox's paws, 🧶 and so is a roll of fabric 📖 or a book. Paper has no use there.)
        else if (way === 'out' && moved > 0 && cargo && isMade(cargo.kind) && (isBook(cargo.kind) || !isPrint(cargo.kind))) takeInPaws(cargo.kind);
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

export function createCrateUI({ itemId, left, people, stops, find, editsRoom, stays, pickUp, around, unpacked, putOn }: CrateUIDeps): DeviceUI {
  /** 🛠️ Why nothing came of unpacking what is in it, that they pressed once to take it apart, 📈 that they
   *  repaired it, and that they left. */
  let [shut, sure, whole, gone] = ['', false, false, false];
  /** 🧶 The roll in a pile that they pressed once to unravel. */
  let ravels: RollKind | null = null;
  const [moving, sale, sends, stores] = [movingAt({ left, editsRoom }), buyingAt(itemId, { left, find }), sendingAt(itemId, { stops, left }), storesAt(itemId)];

  const panel = createMachinePanel({
    id: 'device-crate',
    html() {
      const crate = crateOf(itemId);
      // (Somebody else took it away, or its record makes no sense.)
      if (!crate) return panelTitle('📦 CRATE') + panelLine('Nothing says whose this one is, so it stays shut.');
      const why = stays();
      const state = moving.state(crate);
      return cratePanelHtml({
        ...state,
        refused: shut || sale.refused() || sends.refused() || stores.refused() || state.refused,
        deals: sale.deals(crate),
        people: isMine(crate) ? people() : [],
        sends: sends.state(crate),
        stores: stores.state(crate),
        lift: why === 'heavy' ? why : why === null && (jackInHand() ? 'jack' : true),
        away: mayTakeAway(crate, editsRoom()),
        unpacks: { why: whyShut(crate, around), sure, whole, repair: toRepair(crate, editsRoom) },
        tags: takesTag(crate) ? ownTags().map(({ kind, tag, copies }) => ({ kind, title: tag.title, copies })) : [],
        rolls: { own: ownRolls(), sure: ravels, lays: editsRoom() && !around.barred(RUG) },
      });
    },
    async press(what) {
      const [wasSure, wasRavels] = [sure, ravels];
      [shut, sure, whole, ravels] = ['', false, false, null];
      if (what === 'unpack') {
        const done = await unpack(itemId, find, around, () => !gone);
        if (typeof done !== 'string') unpacked(done.kind);
        else shut = unpackRefusal(done);
        return;
      }
      const [verb, of] = what.split(':');
      if ((verb === 'rug' || verb === 'ravel') && isRoll(of)) {
        if (verb === 'ravel' && wasRavels !== of) {
          ravels = of;
          return;
        }
        if (verb === 'rug' && (!editsRoom() || around.barred(RUG))) return;
        const why = await (verb === 'rug' ? layOutRoll : unravel)(of, itemId, find);
        if (why) shut = why === 'bare' || why === 'many' || why === 'no floor' ? outRefusal(why, 'crate') : rollRefusal(why);
        else if (verb === 'rug') unpacked(RUG);
        return;
      }
      if (verb === 'stick' && isPages(of)) {
        const why = await stickOn(itemId, of);
        shut = why === 'gone' ? 'That label is not in your pack any more.' : why ? moveRefusal(why) : '';
        return;
      }
      if (what === 'peel') {
        const why = await peelOff(itemId);
        shut = why ? moveRefusal(why) : '';
        return;
      }
      if (what === 'wear') {
        const why = await putOn(() => !gone);
        shut = why ? notOnWords(why) : '';
        return;
      }
      if (what === 'repair') {
        const why = await repairBox(itemId, editsRoom);
        [shut, whole] = [why ? repairRefusal(why) : '', !why];
        return;
      }
      if (what === 'apart') {
        const why = wasSure ? await takeApartBox(itemId) : null;
        sure = !wasSure;
        shut = why ? unpackRefusal(why) : '';
        return;
      }
      await Promise.all([moving.press(itemId, what), sale.press(what), sends.press(what), stores.press(what)]);
      if (what === 'away') takeAway(itemId, editsRoom());
      else if (what === 'lift') pickUp();
      else if (what.startsWith('for:')) {
        const who = whoIsMeant(what.slice('for:'.length), people(), crateOf(itemId)?.label.opens);
        if (who) letOpen(itemId, who);
      }
    },
  });
  return {
    ...panel,
    unmount() {
      gone = true;
      panel.unmount();
      moving.leave();
      sale.leave();
      stores.leave();
    },
  };
}

/** Who a button that says who may open a crate is for (cratePanel.ts letting): one of the
 *  players to pick from, or one of those who may already. */
export function whoIsMeant(of: string, people: readonly Named[], opens: CrateLabel['opens'] = []): 'nobody' | 'all' | Named | undefined {
  if (of === 'nobody' || of === 'all') return of;
  return [...people, ...(opens === 'all' ? [] : opens)].find(({ key }) => key === of);
}
