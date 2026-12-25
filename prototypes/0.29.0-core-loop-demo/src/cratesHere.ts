/**
 * 📦 What a player does with the crates in this room (crates.ts): puts one down, puts ore
 * out of their pack into it and takes it out again, says who else may open it, and takes
 * it away once it is empty.
 *
 * What moves between a pack and a crate is written in the pack first, the ore and the count
 * at once (orePack.ts moveCrated), and the room's record follows: right after, or on the
 * next visit, should this one be cut off in between (settleCrates). Nothing is done on a
 * copy of the room from before ('coming').
 *
 * Pinned by cratesHere.test.ts, and with several games by cratesRandom.test.ts.
 */

import { CRATE_LIMIT, MAX_CRATES, mayOpen, mayTake, named } from './crates';
import type { Crate, CrateLabel, Named } from './crates';
import { crateCountOf, crateOf, crates, cratesVisit, noteCrateCount, writeCrate } from './cratesDoc';
import { roomStateHere } from './croupier';
import type { FurnitureItem, Rot } from './furniture';
import { deleteFurnitureItem, furnitureDocSize } from './furnitureDoc';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { ORES, lessOre, moreOre, oreOf, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { cratedAll, moveCrated, packRoom, readPack, withPack } from './orePack';

/** How much was moved; or why nothing was: the room is still on its way, or the pack can't
 *  be kept. */
export type Moved = number | 'coming' | 'unsaved';

const me = (): Named => ({ key: getIdentityPub(), name: getPlayerName() });

/** What this player is at a crate for. */
export interface AtCrate {
  /** Units that the ship around it can still carry; no end to them where it is no ship. */
  left(): number;
  /** What they put in since they came to it: moveOre keeps it. */
  back: OreCount;
}

/** How many units of one kind can go from the pack into a crate, or the other way. (What
 *  makes up for ore that was taken twice takes no room in it, nor aboard the ship.) */
export function movable(crate: Crate, way: 'in' | 'out', kind: OreKind, { left, back }: AtCrate, pack = readPack()): number {
  return way === 'in'
    ? Math.min(pack[kind], crate.owes[kind] + Math.max(0, Math.min(CRATE_LIMIT - oreTotal(crate.ore), left())))
    : Math.min(mayTake(crate, getIdentityPub(), back)[kind], packRoom(pack));
}

/** Move them, `most` at most, as many as that comes to when it is this tab's turn at the
 *  pack. */
export async function moveOre(id: string, way: 'in' | 'out', kind: OreKind, most: number, at: AtCrate): Promise<Moved> {
  // (All is asked once it is its turn: another tab may have been first, or the player have
  // gone to another room, where there is no such crate.)
  return withPack((): Moved => {
    if (!roomStateHere()) return 'coming';
    settleCrates();
    const crate = crateOf(id);
    const units = crate?.stands ? Math.min(movable(crate, way, kind, at), most) : 0;
    if (!crate || units < 1) return 0;
    const ore = oreOf({ [kind]: units });
    const moved = moveCrated(crate, buildRoomId(), way, ore, (pack) => crateCountOf(id, pack));
    if (!moved) return 'unsaved';
    noteCrateCount(id, moved.pack, moved.all);
    at.back = (way === 'in' ? moreOre : lessOre)(at.back, ore);
    return units;
  });
}

/** The room's record has all that ever went between this player's pack and the crates here:
 *  looked at once a second (main.ts tendBuilds), as settleMade does for the workshop. One
 *  that the room never heard of, as this player's game was cut off, or that it lost, is
 *  written down again as put away, with what they put in it and took out. */
export function settleCrates(): void {
  if (!roomStateHere()) return;
  const [{ pack, crates: mine }, room] = [cratedAll(), buildRoomId()];
  const here = new Set(crates().map(({ id }) => id));
  for (const [id, { room: of, label, ...all }] of mine) {
    const lost = !here.has(id) && room !== '' && of === room && ORES.some(({ kind }) => all.in[kind] !== all.out[kind]);
    if (lost) writeCrate(id, label);
    if (lost || here.has(id)) noteCrateCount(id, pack, all);
  }
}

/** Where a crate could stand near the player, or null for nowhere (spawnSpot.ts). */
export type FindSpot = (item: FurnitureItem) => { x: number; z: number; rot?: Rot } | null;

/** Why a crate is not put out: the room is still on its way, nobody has come to furnish it
 *  yet, it has as many as it can take, or there is no floor left for one. */
export type NotOut = 'coming' | 'bare' | 'many' | 'no floor';

/** Put a crate down: an empty one of the player's own that was put away, or a new one. Its
 *  id. */
export function newCrate(find: FindSpot, now = Date.now()): { id: string } | NotOut {
  const by = me();
  const again = crates().find(({ stands, label, ore, owes }) => !stands && label.by.key === by.key && oreTotal(ore) + oreTotal(owes) === 0);
  const id = again?.id ?? `crate-${Math.random().toString(36).slice(2, 12)}`;
  return putOut(id, { by, at: now, opens: [] }, find);
}

/** Put a crate out again that was put away with something in it. */
export function putOutAgain(id: string, find: FindSpot): { id: string } | NotOut {
  const crate = crateOf(id);
  return crate ? putOut(id, crate.label, find) : 'coming';
}

function putOut(id: string, label: CrateLabel, find: FindSpot): { id: string } | NotOut {
  if (!roomStateHere()) return 'coming';
  // (It would never get any furniture of its own, with a crate in it.)
  if (furnitureDocSize() === 0) return 'bare';
  if (crates().filter(({ stands }) => stands).length >= MAX_CRATES) return 'many';
  const item: FurnitureItem = { id, kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const spot = find(item);
  if (!spot) return 'no floor';
  writeCrate(id, label, { ...item, pos: { x: spot.x, z: spot.z }, rot: spot.rot ?? 0 });
  return { id };
}

/** Is it this player's to say who opens it? */
export const isMine = ({ label }: Crate): boolean => label.by.key === getIdentityPub();

/** Who else may open the player's own crate: nobody, everybody, or one more player, or one
 *  fewer (crates.ts named). */
export function letOpen(id: string, who: 'nobody' | 'all' | Named): void {
  const crate = crateOf(id);
  if (!crate || !isMine(crate) || !roomStateHere()) return;
  const opens = who === 'nobody' ? [] : who === 'all' ? 'all' : named(crate.label.opens, who);
  writeCrate(id, { ...crate.label, opens });
}

/** May the player take the crate itself away? An empty one: whose it is, and who may edit
 *  the room. */
export const mayTakeAway = (crate: Crate, editsRoom: boolean): boolean => crate.stands && oreTotal(crate.ore) === 0 && (isMine(crate) || editsRoom);

export function takeAway(id: string, editsRoom: boolean): void {
  const crate = crateOf(id);
  if (crate && roomStateHere() && mayTakeAway(crate, editsRoom)) deleteFurnitureItem(id);
}

/** May the player put out a crate that was put away with something in it, or owing it? Who
 *  may open it, and who may edit the room. */
export const mayPutOut = (crate: Crate, editsRoom: boolean): boolean => !crate.stands && oreTotal(crate.ore) + oreTotal(crate.owes) > 0 && (mayOpen(crate.label, getIdentityPub()) || editsRoom);

/** The crates here that the player was told of, on which visit. */
let told = { visit: -1, ids: new Set<string>() };

/** Those that stand here with something in them and the player's name on them, beside
 *  their own: each one once a visit. */
export function leftForMe(): Crate[] {
  if (!roomStateHere()) return [];
  if (told.visit !== cratesVisit()) told = { visit: cratesVisit(), ids: new Set() };
  const key = getIdentityPub();
  const fresh = crates().filter((crate) => crate.stands && !isMine(crate) && oreTotal(crate.ore) > 0 && !told.ids.has(crate.id)
    && crate.label.opens !== 'all' && mayOpen(crate.label, key));
  for (const { id } of fresh) told.ids.add(id);
  return fresh;
}
