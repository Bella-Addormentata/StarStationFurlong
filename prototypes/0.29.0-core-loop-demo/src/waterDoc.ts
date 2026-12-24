/**
 * 💧 `water` map binding — the ice that was brought to this module, and which of
 * its pools and hot tubs stood empty when they were put in (water.ts).
 *
 *   `pack:<pack>` → all the ice that ever came out of that player's pack here
 *   `pool:<item>` → when it was put in, in ms
 *   `was:<item>`  → what was in one that stood full and was taken out
 *
 * How full a pool is, is never written. One without a `pool:` entry is full: it
 * stood there before there was ice, or a game from before put it in. Taken out,
 * it leaves its water to the module, once, whoever says so and how often.
 *
 * A player's own pack keeps the count of what it brought where, and `pack:`
 * follows it (waterHere.ts), as the workshop's materials do. So no two games
 * ever write over each other's.
 *
 * Rebinds per join from main.ts, like furnitureDoc, which tells of the pools.
 */

import * as Y from 'yjs';
import type { FurnitureKind } from './furniture';
import { iceToFill, isIce, isWhen, type PoolNews, type WaterNews } from './water';

/** Most entries one read walks, junk included. */
const MAX_SCAN = 4096;

export interface OwnWater extends WaterNews {
  /** The pools by item id, in the same order. */
  ids: string[];
}

const NONE: OwnWater = { brought: 0, pools: [], ids: [] };

let boundDoc: Y.Doc | null = null;
let own: OwnWater | null = null;

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindWaterDoc(doc: Y.Doc): void {
  boundDoc = doc;
  own = null;
  const old = (): void => { own = null; };
  doc.getMap('water').observe(old);
  doc.getMap('furniture').observe(old);
}

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive()) bindWaterDoc(new Y.Doc());
  return boundDoc!.getMap('water');
}

/** This module's water, the same object for as long as nothing changes. */
export function ownWater(): OwnWater {
  if (!docAlive()) return NONE;
  if (own) return own;
  const layout = boundDoc!.getMap('furniture');
  let brought = 0;
  const pools: Array<PoolNews & { id: string }> = [];
  let seen = 0;
  for (const [key, value] of boundDoc!.getMap('water').entries()) {
    if (++seen > MAX_SCAN) break;
    if (key.startsWith('pack:') || key.startsWith('was:')) brought += isIce(value) ? value : 0;
    if (!key.startsWith('pool:') || !isWhen(value)) continue;
    const id = key.slice('pool:'.length);
    const needs = iceToFill((layout.get(id) as { kind?: FurnitureKind } | undefined)?.kind ?? ('' as FurnitureKind));
    if (needs > 0) pools.push({ id, needs, at: value });
  }
  pools.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  own = { brought, pools: pools.map(({ needs, at }) => ({ needs, at })), ids: pools.map(({ id }) => id) };
  return own;
}

/** How much ice of one pack the module has down. */
export function meltedOf(pack: string): number {
  const all = docAlive() ? boundDoc!.getMap('water').get(`pack:${pack}`) : 0;
  return isIce(all) ? all : 0;
}

/** Note all the ice that ever came here out of one pack, as the pack has it:
 *  written when the module has it down as less. */
export function noteMelted(pack: string, all: number): void {
  if (all > meltedOf(pack)) ensureMap().set(`pack:${pack}`, all);
}

/** What stood in a layout before a change and after it: pools and hot tubs that
 *  came are empty, and those that went leave their water. Part of the change's
 *  own transaction (furnitureDoc.ts). */
export function notePools(doc: Y.Doc, before: ReadonlyMap<string, FurnitureKind>, after: ReadonlyMap<string, FurnitureKind>, now = Date.now()): void {
  const map = doc.getMap('water');
  for (const [id, kind] of before) {
    if (after.get(id) === kind || iceToFill(kind) === 0) continue;
    if (map.has(`pool:${id}`)) map.delete(`pool:${id}`);
    else map.set(`was:${id}`, iceToFill(kind));
  }
  for (const [id, kind] of after) if (before.get(id) !== kind && iceToFill(kind) > 0) map.set(`pool:${id}`, now);
}
