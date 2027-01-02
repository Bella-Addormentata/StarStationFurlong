/**
 * 💧 Water: what pools, hot tubs, plant racks and clone vats take, and where it comes from.
 *
 * Dorkmo (2026-12-24): "The pool would require a certain amount of resources to
 * fill up", and "the whole station can share life support resources similar to
 * electricity".
 *
 * Water comes to a module as ice, which is dug at the Silent Ring (oreRocks.ts)
 * and melts there. One unit of ice is a cubic metre of it. Nobody pours it from
 * one place into another: all that was ever brought to the modules of a station,
 * as far as hoses go between them (pipes.ts), is one lot, and it stands in their pools, the one that was put in first
 * filled first. What is over is in the water tanks outside (hullTank.ts). Only
 * plants come before every pool: they make air (plants.ts), and life support
 * "gets first priority". 🧬 Clone vats come next, once a clone takes anything
 * (cloneCost.ts); what it takes, whoever makes it takes out, and the vat fills up
 * again of what there is. A pool taken out leaves its water behind for the others,
 * and one from before there was any ice is full and has no part in all this
 * (waterDoc.ts has how they are told apart).
 *
 * No more ice melts than there is room for in the pools and the tanks. What had
 * room once is never lost, though: a tank or a pool that is taken off leaves more
 * than the others hold.
 *
 * Out of the tanks it comes as ice again, or as fuel (waterHere.ts, iceFuelHere.ts),
 * but only in the module where it went in. Two modules that part keep what came to
 * each of them: what one had taken of the other's would be there twice.
 *
 * So it follows from what was brought, what was taken out and which pools stand
 * there, and every game with the same station atlas gets the same answer.
 *
 * Pure, and of the game's other files it takes types and two as pure only (cloneCost.ts, vatSpots.ts): power.ts
 * loads it for the news a module gives of itself. Pinned by water.test.ts.
 */

import { CLONE_TAKES, QUAD_TAKES, clonesCost } from './cloneCost';
import type { FurnitureKind } from './furniture';
import { QUAD_TANKS_AT, isQuad } from './vatSpots';

/** The ice it takes to fill one. (A pool's water is 8.5 by 5.8 m and 0.6 m
 *  deep. A rack's goes round and round.) A river or a sea is scenery, and never
 *  empty. */
const TAKES: Partial<Record<FurnitureKind, number>> = {
  'lazy-pool': 30, 'classic-pool': 30, 'hot-tub': 4, 'classic-hot-tub': 4, 'plant-rack': 1,
};

/** So full a pool is good to swim in, 0 to 1: a few racks more on the station
 *  take none of the fun. */
export const SWIM_FROM = 0.8;

export const isVat = (kind: FurnitureKind): boolean => kind === 'clone-vat' || isQuad(kind);
/** The water of a clone in each tank. */
const vatTakes = (kind: FurnitureKind): number => (isQuad(kind) ? QUAD_TAKES.ice * QUAD_TANKS_AT.length : CLONE_TAKES.ice);

/** How much ice a thing takes to fill; 0: it holds no water, or always has it. */
export const iceToFill = (kind: FurnitureKind): number =>
  (isVat(kind) ? (clonesCost() ? vatTakes(kind) : 0) : Object.prototype.hasOwnProperty.call(TAKES, kind) ? TAKES[kind]! : 0);

/** Does it get its water before every pool? */
export const comesFirst = (kind: FurnitureKind): boolean => kind === 'plant-rack';

/** A pool, a hot tub, a rack or a clone vat that stood empty when it was put in. (A vat
 *  that a clone came out of since the first day counts as put in at that time.) */
export interface PoolNews {
  needs: number;
  /** When it was put in, in ms. */
  at: number;
  /** Set for plants (comesFirst). */
  first?: true;
  /** 🧬 Set for clone vats. (A game from before that leaves it out as it passes the
   *  news on: the vat is a small pool like others then.) */
  vat?: true;
}

/** Whose turn it is with the water. */
const turnOf = ({ first, vat }: PoolNews): number => (first ? 0 : vat ? 1 : 2);

/** What a module says of its water: all the ice that ever melted in it, less what
 *  was taken out there, and its pools in the order they were put in. */
export interface WaterNews {
  brought: number;
  pools: PoolNews[];
  /** How much more was taken out there than ever melted there: two took the same
   *  out at once. */
  owes?: number;
  /** 🪢 Of what was taken out there, how much came out of the water of which other module, over the
   *  hoses that went there then. */
  lent?: Record<string, number>;
  /** How much the module's water tanks hold. */
  tanks?: number;
}

/** The water of a station, or a ship, as the player's own module has it. */
export interface WaterHere {
  modules: number;
  brought: number;
  /** What all the pools take that stood empty once… */
  needs: number;
  /** …how much is missing for that, and how much is left over. */
  lacks: number;
  left: number;
  /** How much of what is left the water tanks hold… */
  tanks: number;
  /** …and how much ice can melt before everything is full. */
  room: number;
  /** 🧬 How much there is for clones: all but what the plants hold. */
  forClones: number;
  /** How much of what is left can be taken out in the player's own module… */
  own: number;
  /** …and the names of the others where the rest of it can. */
  elsewhere: string[];
  /** How much is in each of the pools of the player's own module, in the order
   *  its news has them… */
  has: number[];
  /** …and how much ice there is still to come until it is full, with what goes
   *  into the older ones before it. */
  wants: number[];
}

/** What a module says of its water, and its name, where that is known. */
export interface ModuleWater {
  roomId: string;
  name?: string;
  water: WaterNews;
}

/** The water of these modules, which are joined for good and have hoses between
 *  them, and of them the one with this id. `owed`: so much less than they say they
 *  have, as others took it from them that no hose goes to now (owedToOthers). `moved`:
 *  how much more, or less, each of them has of its own than it says (movedIn). */
export function shareWater(modules: readonly ModuleWater[], roomId: string, owed = 0, moved: ReadonlyMap<string, number> = new Map()): WaterHere {
  const sum = (of: (water: WaterNews) => number): number => modules.reduce((all, { water }) => all + of(water), 0);
  // Where two took the same out at once, the next ice that comes makes it good.
  const all = sum(({ brought, owes = 0 }) => brought - owes) - owed;
  const brought = Math.max(0, all);
  const pools = modules.flatMap(({ roomId: id, water }) => water.pools.map((pool, index) => ({ ...pool, id, index })))
    .sort((a, b) => turnOf(a) - turnOf(b) || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.index - b.index));
  const has: number[] = [];
  const wants: number[] = [];
  let left = brought;
  let missing = brought - all;
  for (const { needs, id, index } of pools) {
    const gets = Math.min(needs, left);
    left -= gets;
    missing += needs - gets;
    if (id === roomId) [has[index], wants[index]] = [gets, missing];
  }
  const needs = pools.reduce((total, pool) => total + pool.needs, 0);
  const plants = pools.reduce((total, pool) => total + (pool.first ? pool.needs : 0), 0);
  const tanks = sum((water) => water.tanks ?? 0);
  const hasOwn = new Map(modules.map(({ roomId: id, water: { brought: melted, owes = 0 } }) => [id, melted - owes + (moved.get(id) ?? 0)]));
  const own = Math.min(left, Math.max(0, hasOwn.get(roomId) ?? 0));
  const elsewhere = own < left ? modules.filter((m) => m.roomId !== roomId && hasOwn.get(m.roomId)! > 0).map(({ name }) => name || 'Module') : [];
  return { modules: modules.length, brought, needs, lacks: missing, left, tanks, room: missing + Math.max(0, tanks - left), forClones: Math.max(0, all - plants), own, elsewhere, has, wants };
}

/** How much more, or less where that is below 0, each of these modules, which are all that are joined for good, has of
 *  its own than what melted there less what was taken out there: that counts for the one whose water it was. (If that
 *  one has left the station, it counts for the one that took it.) */
export function movedIn(modules: ReadonlyArray<Pick<ModuleWater, 'roomId' | 'water'>>): Map<string, number> {
  const moved = new Map(modules.map(({ roomId }) => [roomId, 0]));
  for (const { roomId, water: { lent = {} } } of modules) {
    for (const [from, units] of Object.entries(lent)) {
      if (from === roomId || !moved.has(from)) continue;
      moved.set(from, moved.get(from)! - units);
      moved.set(roomId, moved.get(roomId)! + units);
    }
  }
  return moved;
}
/** …and what each has of its own by that. */
function ownOf(modules: ReadonlyArray<Pick<ModuleWater, 'roomId' | 'water'>>): Map<string, number> {
  const moved = movedIn(modules);
  return new Map(modules.map(({ roomId, water: { brought, owes = 0 } }) => [roomId, brought - owes + moved.get(roomId)!]));
}

/** How much less, or more where that is below 0, one of these groups of modules has than it says, each with hoses
 *  between its own: as others of the same station took of its water while a hose went there, or it of theirs. A hose
 *  that is shut makes no water, and takes none over. Where nobody knows whose it was that is gone, as two took the
 *  same at once, they stand in for each other in this order. */
export function owedToOthers(groups: ReadonlyArray<ReadonlyArray<Pick<ModuleWater, 'roomId' | 'water'>>>, roomId: string): number {
  const own = ownOf(groups.flat());
  const has = groups.map((group) => ({
    group, all: group.reduce((sum, one) => sum + own.get(one.roomId)!, 0), says: group.reduce((sum, { water: { brought, owes = 0 } }) => sum + brought - owes, 0),
  }));
  let lacks = has.reduce((sum, { all }) => sum + Math.max(0, -all), 0);
  for (const { group, all, says } of has) {
    const gives = Math.min(lacks, Math.max(0, all));
    if (group.some((one) => one.roomId === roomId)) return says - all + gives;
    lacks -= gives;
  }
  return 0;
}

/** So much is taken out in that module, of the water of this group of modules: whose that is, but for its own, which
 *  goes first. */
export function lentBy(modules: readonly ModuleWater[], group: ReadonlySet<string>, roomId: string, units: number): Record<string, number> {
  const own = ownOf(modules);
  let left = units - (group.has(roomId) ? Math.min(units, Math.max(0, own.get(roomId) ?? 0)) : 0);
  return Object.fromEntries([...group].filter((id) => id !== roomId).sort().flatMap((id) => {
    const gives = Math.min(left, Math.max(0, own.get(id) ?? 0));
    left -= gives;
    return gives > 0 ? [[id, gives]] : [];
  }));
}

/** More than there ever is in one module: 450 racks, wall to wall, in the biggest,
 *  and tanks all over the outside. */
const MAX_ICE = 1_000_000;
const MAX_POOLS = 500;
/** …and than there are modules with hoses between them. */
const MAX_LENT = 64;

const isIce = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_ICE;
/** All that ever went in, or came out. There is no end to it: the same ice may go in
 *  and out again as often as anybody likes. */
export const isTally = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
export const isWhen = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** …whose water was taken out: of what somebody sent, no more is looked at than there can be. */
function cleanLent(v: object): Record<string, number> {
  const all: Array<[string, number]> = [];
  let looked = 0;
  for (const from in v) {
    if (++looked > MAX_LENT) break;
    const units = (v as Record<string, unknown>)[from];
    if (from.length <= 128 && isTally(units) && units > 0) all.push([from, units]);
  }
  return Object.fromEntries(all);
}

/** A module's word on its water as read off the wire, or undefined if it makes
 *  no sense. */
export function cleanWater(v: unknown): WaterNews | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { brought, owes, lent, tanks, pools } = v as Partial<WaterNews>;
  if (!isIce(brought) || !Array.isArray(pools)) return undefined;
  return {
    brought,
    ...(isIce(owes) && owes > 0 && { owes }),
    ...(typeof lent === 'object' && lent !== null && { lent: cleanLent(lent) }),
    ...(isIce(tanks) && tanks > 0 && { tanks }),
    pools: pools.slice(0, MAX_POOLS).flatMap((pool: Partial<PoolNews> | null): PoolNews[] => (
      pool && isIce(pool.needs) && isWhen(pool.at)
        ? [{ needs: pool.needs, at: pool.at, ...(pool.first === true && { first: true as const }), ...(pool.vat === true && { vat: true as const }) }] : [])),
  };
}
