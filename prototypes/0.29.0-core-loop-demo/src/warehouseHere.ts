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
 * What was in a rack and is put in one again has given its share. For how many units in a crate
 * that is so is counted along with what goes in and comes out (crates.ts CrateCount), and so is
 * what each player has put in racks: no game that is cut off, and no two computers of a player's
 * that have lost touch with each other, make it more than was asked for in the end.
 *
 * Pinned by warehouseHere.test.ts, and with several games by armsRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { THE_ROOM, opened, shareIdOf } from './crates';
import type { Crate, Named } from './crates';
import { countBy, crateCountOf, crateOf, cratesVisit, noteCrateCount, writeCrate } from './cratesDoc';
import { roomStateHere } from './croupier';
import type { FurnitureItem } from './furniture';
import { readAllFurniture } from './furnitureDoc';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import type { Along, Gave } from './orePack';
import { RACK } from './racks';
import type { Bay } from './racks';
import { bayWith } from './racksHere';
import { dueOf, noted, oreIn, outOf } from './warehouse';
import type { Line, Share } from './warehouse';
import { forgetLogs, logsOf, noteLog, noteShare, noteUsers, shareNoted, usersNoted } from './warehouseDoc';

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

/** What is for the room of what goes in, and for how many PARTS all of that counts. */
export interface Due {
  ore: OreCount;
  parts: number;
}

/** What the room gets of this if the player puts it in that crate in a rack, or the crate in
 *  one, with this in it, of which so many units are `settled`. Nothing for what makes up for
 *  something that came out twice: that isn't in there. */
export function dueHere({ owes }: Pick<Crate, 'owes'>, puts: Cargo, editsRoom: boolean, settled = 0): Due {
  const there = lessOre(puts, owes);
  const { in: gave, tally = 0 } = countBy(shareIdOf(buildRoomId()), (by) => by === getIdentityPub());
  const { due, parts } = dueOf(shareFor(editsRoom), { tally, gave: oreTotal(gave) }, oreIn(there) - settled);
  return { ore: outOf(there, due), parts };
}

/** For how many of the units in a crate the share is not settled yet: those that went in on the
 *  floor. */
export function unsettled(id: string): number {
  const { in: all, tally = 0 } = countBy(id, () => true);
  return Math.max(0, Math.min(oreIn(all) - tally, oreIn(crateOf(id)?.ore ?? noOre())));
}

/** What there is to count for that, so that it is not settled for so many units, and no more, once
 *  this many have gone in. (Two who took out the same while they had lost touch with each other
 *  may have left more than that, of units that are not there.) */
function settling(id: string, puts: number, open: number): number {
  const { in: all, tally = 0 } = countBy(id, () => true);
  return Math.max(0, oreIn(all) + puts - tally - open);
}

/** What is counted along with this as it goes into a crate. With so much `due` that is in a rack:
 *  all of it is settled then, and what is for the room goes on into its own. On the floor nothing
 *  of it is, but for so many units that were `settled` before. */
export function alongIn({ id, owes }: Pick<Crate, 'id' | 'owes'>, puts: Cargo, due: Due | null, settled = 0): Along {
  const open = unsettled(id) + (due ? 0 : Math.max(0, oreIn(lessOre(puts, owes)) - settled));
  const settles = settling(id, oreIn(puts), open);
  if (!due || due.parts === 0) return { settles };
  const { id: into, label } = roomsShare();
  return { settles, gives: [{ id: into, label, ore: due.ore, parts: due.parts, known: (pack) => crateCountOf(into, pack) }] };
}

/** The same for what comes out of one: what is not settled comes out first. */
export const alongOut = (id: string, takes: Cargo): Along => ({ settles: settling(id, 0, Math.max(0, unsettled(id) - oreIn(takes))) });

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

/** The room has it down, too, what this pack's player ever gave, 📮 or earned. */
export function noteGiven(pack: string, gave: readonly Gave[]): void {
  for (const { id, label, all } of gave) {
    if (!crateOf(id)) writeCrate(id, label);
    noteCrateCount(id, pack, all);
  }
}

/** Note what the player did at a rack. */
export function noteAtRack({ rack, no }: Bay, { share = 0, ...done }: Omit<Line, 'at' | 'no' | 'share'> & { share?: number }, at = Date.now()): void {
  const key = getIdentityPub();
  const was = logsOf(rack).find(({ by }) => by.key === key)?.lines ?? [];
  noteLog(rack, { by: { key, name: getPlayerName() }, lines: noted(was, { ...done, at, no, share }) });
}

/** A crate is about to be put away: out of the rack that it is in, if it is in one. */
export function goesAway(id: string): void {
  const [bay, crate] = [bayWith(id), crateOf(id)];
  if (bay && crate) noteAtRack(bay, { did: 'took', crate: id, what: crate.ore });
}

/** 🛋️ Another set of furniture is about to take the place of all there is in the room: the crates
 *  are put away with it, and so are racks that are not among the `next`, with their logs. */
export function dropRacks(next: ReadonlyArray<Pick<FurnitureItem, 'id' | 'kind'>>): void {
  const all = [...readAllFurniture()];
  for (const [id] of all) goesAway(id);
  for (const [id] of all) if (!next.some((item) => item.id === id && item.kind === RACK)) forgetLogs(id);
}
