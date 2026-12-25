/**
 * 🏬 What the racks of this room are good for as a warehouse (warehouse.ts): who may put
 * something in them, and what the room gets of that.
 *
 * The room's share goes in with the rest, and then out of that crate into another that belongs
 * to the room and that nobody ever sees (crates.ts shareIdOf), all in one go. As ever the
 * player's pack has it down first, and the room's records follow (cratesHere.ts settleCrates).
 * So it counts for a ship's load like the rest. Who may edit the room takes it out from there, at
 * any rack or on the PACK page of their phone.
 *
 * What was in a rack and is put in one again has given its share: as a crate comes out of a
 * rack the room notes how much is in it, and on the floor, how much of that is left.
 *
 * Pinned by warehouseHere.test.ts, and with several games by armsRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { THE_ROOM, opened, shareIdOf } from './crates';
import type { Crate, Named } from './crates';
import { crateCountOf, crateOf, cratesVisit, noteCrateCount, writeCrate } from './cratesDoc';
import { roomStateHere } from './croupier';
import type { FurnitureItem } from './furniture';
import { readAllFurniture } from './furnitureDoc';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { passOn } from './orePack';
import { RACK } from './racks';
import type { Bay } from './racks';
import { bayWith } from './racksHere';
import { dueOf, noted, oreIn, outOf } from './warehouse';
import type { Line, Share } from './warehouse';
import { forgetLogs, logsOf, noteLog, notePaid, noteRest, noteShare, noteUsers, paidFor, restOf, shareNoted, usersNoted } from './warehouseDoc';

/** May the player put something in the racks here? */
export function mayUse(editsRoom: boolean): boolean {
  const who = usersNoted();
  return editsRoom || who === 'all' || who.some(({ key }) => key === getIdentityPub());
}

/** How much of it is for the room. (Who may edit that gives no share: it would be theirs.) */
export const shareFor = (editsRoom: boolean): Share => (editsRoom ? 0 : shareNoted());

/** Who may edit the room says who else may use its racks: nobody, everybody, or one more
 *  player, or one fewer… */
export function letUse(who: 'nobody' | 'all' | Named, editsRoom: boolean): void {
  if (editsRoom && roomStateHere()) noteUsers(opened(usersNoted(), who));
}
/** …and for which share. */
export function askShare(share: Share, editsRoom: boolean): void {
  if (editsRoom && roomStateHere()) noteShare(share);
}

/** What is for the room of what goes in, and how many units the player has put in since the last
 *  one that was, after that. */
export interface Due {
  ore: OreCount;
  rest: number;
}

/** What the room gets of this if the player puts it in that crate in a rack, or the crate in
 *  one, with this in it, of which so many units have given their share (`paid`). Nothing that
 *  the crate owes. */
export function dueHere({ owes }: Pick<Crate, 'owes'>, puts: Cargo, editsRoom: boolean, paid = 0): Due {
  const { due, rest } = dueOf(shareFor(editsRoom), restOf(getIdentityPub()), oreIn(puts) - paid);
  return { ore: outOf(lessOre(puts, owes), due), rest };
}

/** What the room got, and nobody has taken out yet. */
export function roomsShare(): Crate {
  const id = shareIdOf(buildRoomId());
  return crateOf(id) ?? { id, label: { by: THE_ROOM, at: 0, opens: [] }, ore: noOre(), owes: noOre(), stands: true };
}

/** On which visit the player heard of it. */
let told = -1;

/** Looked at once a second (main.ts tendBuilds): what there is of it for who may edit the room.
 *  They hear of it once a visit, or as the first of it comes in. */
export function tendShare(editsRoom: boolean): OreCount | null {
  const { ore } = roomsShare();
  if (!editsRoom || !roomStateHere() || oreTotal(ore) === 0) {
    told = -1;
    return null;
  }
  if (told === cratesVisit()) return null;
  told = cratesVisit();
  return ore;
}

/** It gets this out of a crate, inside withPack. How much it did get: nothing, if that cannot be
 *  kept. */
function pay(crate: Pick<Crate, 'id' | 'label'>, due: OreCount): OreCount {
  const room = roomsShare();
  const passed = oreTotal(due) > 0 ? passOn(crate, room, buildRoomId(), due, crateCountOf) : null;
  if (!passed) return noOre();
  if (!crateOf(room.id)) writeCrate(room.id, room.label);
  noteCrateCount(crate.id, passed.pack, passed.from);
  noteCrateCount(room.id, passed.pack, passed.to);
  return due;
}

/** Note what the player did at a rack. */
export function noteAtRack({ rack, no }: Bay, { share = 0, ...done }: Omit<Line, 'at' | 'no' | 'share'> & { share?: number }, at = Date.now()): void {
  const key = getIdentityPub();
  const was = logsOf(rack).find(({ by }) => by.key === key)?.lines ?? [];
  noteLog(rack, { by: { key, name: getPlayerName() }, lines: noted(was, { ...done, at, no, share }) });
}

/** This went into a crate in a rack, or the crate went in one with this in it, inside withPack:
 *  the room gets what is due to it. How much that was. */
export function wentIn(bay: Bay, crate: Pick<Crate, 'id' | 'label'>, did: 'in' | 'put', what: Cargo, { ore, rest }: Due): OreCount {
  const share = pay(crate, ore);
  noteRest(getIdentityPub(), rest);
  noteAtRack(bay, { did, crate: crate.id, what, share: oreTotal(share) });
  return share;
}

/** A crate came out of a rack, with all that is in it. */
export function cameOut(bay: Bay, { id, ore }: Pick<Crate, 'id' | 'ore'>): void {
  notePaid(id, oreIn(ore));
  noteAtRack(bay, { did: 'took', crate: id, what: ore });
}

/** The same for one that is about to be put away, if it stands in one. */
export function goesAway(id: string): void {
  const [bay, crate] = [bayWith(id), crateOf(id)];
  if (bay && crate) cameOut(bay, crate);
}

/** 🛋️ Another set of furniture is about to take the place of all there is in the room: the crates
 *  are put away with it, and so are racks that are not among the `next`, with their logs. */
export function dropRacks(next: ReadonlyArray<Pick<FurnitureItem, 'id' | 'kind'>>): void {
  const all = [...readAllFurniture()];
  for (const [id] of all) goesAway(id);
  for (const [id] of all) if (!next.some((item) => item.id === id && item.kind === RACK)) forgetLogs(id);
}

/** This is what is left in one that stands on the floor. */
export function leftIn(crate: string, ore: Cargo): void {
  if (paidFor(crate) > oreIn(ore)) notePaid(crate, oreIn(ore));
}
