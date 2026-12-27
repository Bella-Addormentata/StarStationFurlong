/**
 * 🗄️ At a rack for machines: a panel beside it says what stands in each of its slots, and what
 * that does. Who may edit the room puts new ones in, or some that stand on its floor, and takes
 * them out again; and who has one with them puts that in.
 *
 * What it says is machineRackPanel.ts's. Pinned by machineRackUI.test.ts.
 */

import { airSectionHtml } from './airPanel';
import { airHere } from './airState';
import { cargo } from './arms';
import { notDownWords, staysWords } from './armsBar';
import { quoteFor, whyNotDown, whyStays } from './armsHere';
import type { Around, NotDown } from './armsHere';
import { roomStateHere } from './croupier';
import type { DeviceUI } from './devices';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { deleteFurnitureItem, furnitureDocSize, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { createMachinePanel } from './machinePanel';
import { machineRackHtml } from './machineRackPanel';
import type { MachineIn, MachineRackPage } from './machineRackPanel';
import { buildRoomId } from './moduleBuildDoc';
import { inArms } from './orePack';
import { kw } from './power';
import { hydrogenSays, panelRow, screenPower } from './powerPanel';
import { gridHere, lowPower } from './powerState';
import { pieceInBay } from './rackFloor';
import { bayOf } from './racks';
import { freeBays, inRack } from './racksHere';
import { activeRoomId, addToRoomInventory } from './roomInventory';
import type { SpawnSpot } from './spawnSpot';
import { machineOf } from './stationMachines';

export interface MachineRackUIDeps {
  itemId: string;
  around: Around;
  /** The player goes to this machine, and leaves the panel for that. */
  goTo(machine: string): void;
  /** They take it out, in their arms or with their pallet jack. */
  takeOut(machine: string): void;
  /** They put what they have with them in this slot, as they were told of it (armsHere.ts
   *  quoteFor). */
  putIn(bay: string, quote: string): void;
  /** Where on the floor there is room for it, or null. */
  floorFor(item: FurnitureItem): SpawnSpot | null;
}

/** Why the player can't change what stands in the room, or null. */
function whyNot({ editsRoom }: Around): NotDown | null {
  if (!roomStateHere() || buildRoomId() === '') return 'coming';
  if (furnitureDocSize() === 0) return 'bare';
  return editsRoom() ? null : 'not yours';
}

/** How the station is that all of this is for. */
function stationHtml(): string {
  const [air, grid] = [airHere(), gridHere()];
  const power = screenPower(grid, lowPower());
  const says = grid?.hydrogen && hydrogenSays(grid.hydrogen, grid.short);
  return [
    airSectionHtml(air),
    power && grid ? panelRow('POWER', power.low ? `${kw(grid.short)} more is needed.` : `${kw(grid.use)} used of ${kw(grid.make + Math.max(0, grid.comes) + (grid.hydrogen?.gives ?? 0))}.`) : '',
    says ? panelRow('HYDROGEN', `${says.percent === null ? '' : `${says.percent}%: `}${says.doing}, ${says.more}.`) : '',
  ].join('');
}

export function createMachineRackUI({ itemId, around, goTo, takeOut, putIn, floorFor }: MachineRackUIDeps): DeviceUI {
  let page: MachineRackPage = 'slots';
  let refused = '';

  const machinesIn = (): Map<number, MachineIn> => {
    const all = readAllFurniture();
    return new Map([...inRack(itemId)].flatMap(([no, id]) => {
      const kind = all.get(id)?.kind;
      return kind && machineOf(kind) ? [[no, { id, kind }] as const] : [];
    }));
  };
  const onFloor = (): MachineIn[] => [...readAllFurniture()].filter(([, { kind, bay }]) => bay === undefined && machineOf(kind)).map(([id, { kind }]) => ({ id, kind }));

  /** One goes in from there up: a new one, or this one of the room. */
  function put(kind: FurnitureKind, no: number, id = `${kind}-${Math.random().toString(36).slice(2, 12)}`): void {
    const why = whyNot(around) ?? (around.barred(kind) ? 'route' : null);
    const at = pieceInBay(bayOf(itemId, no), kind);
    if (why || !at) refused = why ? notDownWords(why) : staysWords('gone');
    else writeFurnitureItem({ ...at, id });
    if (!refused) page = 'slots';
  }

  /** What becomes of one that stands in here, if the player may do that. */
  function change(id: string, how: (item: FurnitureItem) => string | void): void {
    const [found, machine] = [FURNITURE.find((item) => item.id === id), [...machinesIn().values()].find((one) => one.id === id)];
    const [why, keeps] = [whyNot(around), around.kept(id)];
    refused = !found || !machine ? staysWords('gone') : why ? notDownWords(why) : keeps ? staysWords(keeps) : how(found) ?? '';
    if (!refused) page = 'slots';
  }

  return createMachinePanel({
    id: 'device-machine-rack',
    html() {
      const held = inArms();
      const what = cargo(held);
      return machineRackHtml({
        page, has: machinesIn(), free: (kind) => freeBays(itemId, kind), held, why: whyNotDown(around, what, 'rack'), quote: quoteFor(what, around),
        edits: around.editsRoom(), onFloor: onFloor(), stays: typeof page === 'object' ? whyStays(page.of, around) : null, station: stationHtml(), refused,
      });
    },
    press(what) {
      const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
      const [first, rest] = [of.slice(0, of.indexOf(':')), of.slice(of.indexOf(':') + 1)];
      refused = '';
      if (verb === 'page') page = of === 'add' ? 'add' : 'slots';
      else if (verb === 'of') page = { of };
      else if (verb === 'go') goTo(of);
      else if (verb === 'take') takeOut(of);
      else if (verb === 'put') putIn(bayOf(itemId, Number(first)), rest);
      else if (verb === 'new' && machineOf(first)) put(machineOf(first)!.kind, Number(rest));
      else if (verb === 'move') {
        const one = onFloor().find(({ id }) => id === rest);
        if (one) put(one.kind, Number(first), one.id);
        else refused = staysWords('gone');
      } else if (verb === 'down') {
        change(of, (item) => {
          const { bay: _, ...piece } = item;
          const spot = floorFor(piece);
          if (!spot) return notDownWords('no floor');
          writeFurnitureItem({ ...piece, pos: { x: spot.x, z: spot.z }, rot: spot.rot ?? piece.rot });
        });
      } else if (verb === 'away') {
        change(of, (item) => {
          addToRoomInventory(activeRoomId(), item);
          deleteFurnitureItem(of);
        });
      }
    },
  });
}
