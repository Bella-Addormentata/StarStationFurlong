/**
 * 💧 `water` map binding — the ice that was brought to this module and what was
 * taken out of its water again, and which of its pools, hot tubs and plant racks
 * stood empty when they were put in (water.ts).
 *
 *   `pack:<pack>` → all the ice that ever came out of that player's pack here
 *   `took:<pack>` → all that ever went back into it here
 *   `fuel:<pack>` → all the ice whose water that player made fuel of here
 *   `pool:<item>` → when it was put in, in ms
 *   `was:<item>`  → what was in one that stood full and was taken out
 *   `sown:<item>` → when a plant rack first had its water, in ms (plants.ts)
 *   `sown:<item>:<crop>` → from when one of its shelves counts as sown since then: it
 *                   was picked, or had CO₂
 *   `kept:<item>:<crop>` → the same, as it was when somebody last moved the rack. It
 *                   counts where the other is gone (notePools)
 *
 * How full a pool is, is never written. One without a `pool:` entry is full: it
 * stood there before there was ice, or a game from before put it in. Taken out,
 * it leaves its water to the module, once, whoever says so and how often; and
 * not while it stands there full after all, as somebody else moved it at the
 * same moment.
 *
 * A player's own pack keeps the count of what it brought where, took from where and
 * made fuel of where, and these follow it (waterHere.ts), as the workshop's materials
 * do. So no two games ever write over each other's, and what one of a player's tabs
 * wrote over the other's comes back. ⛽ `fuel:` is always written together with the
 * fuel itself (iceFuelDoc.ts), so that whichever of two copies of this room counts in
 * the end, it has both.
 *
 * What the water tanks outside hold follows from which there are (exteriorDoc.ts).
 *
 * Rebinds per join from main.ts, like furnitureDoc, which tells of the pools.
 */

import * as Y from 'yjs';
import { tanksIn } from './exteriorDoc';
import type { FurnitureKind } from './furniture';
import { waterRoom } from './hullTank';
import { SHELVES, type Sown } from './plants';
import { comesFirst, iceToFill, isTally, isWhen, type PoolNews, type WaterNews } from './water';

export interface OwnWater extends WaterNews {
  /** The pools by item id, in the same order. */
  ids: string[];
  /** When the plants of each rack were sown, by item id, and those of one shelf since
   *  (sownOn). */
  sown: ReadonlyMap<string, number>;
}

const NONE: OwnWater = { brought: 0, pools: [], ids: [], sown: new Map() };

let boundDoc: Y.Doc | null = null;
let own: OwnWater | null = null;
let visit = 0;

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindWaterDoc(doc: Y.Doc): void {
  boundDoc = doc;
  own = null;
  visit++;
  const old = (): void => { own = null; };
  for (const of of ['water', 'furniture', 'exterior']) doc.getMap(of).observe(old);
}

/** Which room, or visit to one, this is the water of: another number each time. */
export const waterVisit = (): number => visit;

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive()) bindWaterDoc(new Y.Doc());
  return boundDoc!.getMap('water');
}

/** This module's water, the same object for as long as nothing changes. Every entry is
 *  walked: a walk that left off somewhere would leave out what was taken out again, and
 *  something else in another game, which has them in another order. */
export function ownWater(): OwnWater {
  if (!docAlive()) return NONE;
  if (own) return own;
  const layout = boundDoc!.getMap('furniture');
  const water = boundDoc!.getMap('water');
  const kindOf = (id: string): FurnitureKind => (layout.get(id) as { kind?: FurnitureKind } | undefined)?.kind ?? ('' as FurnitureKind);
  let all = 0;
  const pools: Array<PoolNews & { id: string }> = [];
  const sown = new Map<string, number>();
  for (const [key, value] of water.entries()) {
    const [what, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const isLeft = what === 'was' && (iceToFill(kindOf(id)) === 0 || water.has(`pool:${id}`));
    if ((what === 'pack' || isLeft) && isTally(value)) all += value;
    if ((what === 'took' || what === 'fuel') && isTally(value)) all -= value;
    if (!isWhen(value)) continue;
    if (what === 'sown' || (what === 'kept' && !water.has(`sown:${id}`))) sown.set(id, value);
    const kind = kindOf(id);
    if (what === 'pool' && iceToFill(kind) > 0) pools.push({ id, needs: iceToFill(kind), at: value, ...(comesFirst(kind) && { first: true }) });
  }
  pools.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const tanks = waterRoom(tanksIn(boundDoc!));
  own = {
    brought: Math.max(0, all), pools: pools.map(({ id: _, ...pool }) => pool), ...(all < 0 && { owes: -all }), ...(tanks > 0 && { tanks }),
    ids: pools.map(({ id }) => id), sown,
  };
  return own;
}

function counted(key: string): number {
  const all = docAlive() ? boundDoc!.getMap('water').get(key) : 0;
  return isTally(all) ? all : 0;
}

/** …written when the module has it down as less. */
function count(key: string, all: number): void {
  if (all > counted(key)) ensureMap().set(key, all);
}

/** How much ice of one pack the module has down… */
export const meltedOf = (pack: string): number => counted(`pack:${pack}`);

/** …and note all that ever came here out of it, as the pack has it. */
export const noteMelted = (pack: string, all: number): void => count(`pack:${pack}`, all);

/** How much the module has down that went back into one pack… */
export const tookOf = (pack: string): number => counted(`took:${pack}`);

/** …and note all that ever did, as the pack has it. */
export const noteTook = (pack: string, all: number): void => count(`took:${pack}`, all);

/** ⛽ How much ice the module has down whose water that pack's player made fuel of… */
export const fuelledOf = (pack: string): number => counted(`fuel:${pack}`);

/** …and note all that ever was, as the pack has it, and of the fuel what `also`
 *  does, both at once. */
export function noteFuelled(pack: string, all: number, also: () => void): void {
  ensureMap().doc!.transact(() => {
    count(`fuel:${pack}`, all);
    also();
  });
}

/** These racks have their water: note when their plants were sown, once. */
export function noteSown(ids: readonly string[], now = Date.now()): void {
  const { sown } = ownWater();
  for (const id of ids) if (!sown.has(id)) ensureMap().set(`sown:${id}`, now);
}

/** From when what is on each shelf of a rack counts as sown; nothing until it has its
 *  water. */
export function sownOn(rack: string): Sown {
  const { sown } = ownWater();
  const first = sown.get(rack);
  return first === undefined ? {} : Object.fromEntries(SHELVES.map(({ name }) => [name, sown.get(`${rack}:${name}`) ?? first]));
}

/** These of its shelves count as sown from then on. */
export function noteShelves(rack: string, sown: Sown): void {
  const map = ensureMap();
  map.doc!.transact(() => {
    for (const [name, at] of Object.entries(sown)) map.set(`sown:${rack}:${name}`, at);
  });
}

const shelvesOf = (id: string): string[] => SHELVES.map(({ name }) => `${id}:${name}`);

/** What stood in a layout before a change and after it, and which pieces were
 *  written: what takes water and came is empty, and what went leaves its water.
 *  Part of the change's own transaction (furnitureDoc.ts). */
export function notePools(doc: Y.Doc, before: ReadonlyMap<string, FurnitureKind>, after: ReadonlyMap<string, FurnitureKind>, written: Iterable<string>, now = Date.now()): void {
  const map = doc.getMap('water');
  const uproot = (id: string): void => {
    for (const key of [`sown:${id}`, ...shelvesOf(id).flatMap((shelf) => [`sown:${shelf}`, `kept:${shelf}`])]) if (map.has(key)) map.delete(key);
  };
  for (const [id, kind] of before) {
    if (after.get(id) === kind || iceToFill(kind) === 0) continue;
    if (map.has(`pool:${id}`)) map.delete(`pool:${id}`);
    else map.set(`was:${id}`, iceToFill(kind));
    uproot(id);
  }
  // One moved while somebody else takes it out stays, and so does this: what is written
  // again is not gone with it.
  for (const id of written) {
    if (before.get(id) !== after.get(id)) continue;
    for (const key of [`pool:${id}`, `sown:${id}`]) if (map.has(key)) map.set(key, map.get(key));
    // (What its shelves say is written beside it: somebody may be picking there just now.)
    for (const shelf of shelvesOf(id)) {
      const at = map.get(`sown:${shelf}`) ?? map.get(`kept:${shelf}`);
      if (at !== undefined) map.set(`kept:${shelf}`, at);
    }
  }
  for (const [id, kind] of after) {
    if (before.get(id) === kind || iceToFill(kind) === 0) continue;
    map.set(`pool:${id}`, now);
    // (Somebody may have picked at the last one of this name just as it was taken out.)
    uproot(id);
  }
}
