/**
 * 🎒 The ore pack: what one player carries home from the Silent Ring.
 *
 * It is the player's own and goes wherever they go, so it is kept with this
 * browser (localStorage) and never in a room: another player can no more empty
 * it than see it. It holds PACK_LIMIT units of ore, any mix; then it is full,
 * and the way to more is home to a workshop (workshop.ts).
 *
 * It also remembers everything ever made of its ore, by the room that was made
 * for. That is written together with the ore it took, so the one is never kept
 * without the other, and the room's own record follows it (workshopSession.ts
 * settleMade).
 *
 * All of this browser's tabs share it: they change it inside withPack, one at a
 * time. Whatever is stored is read as whole units within the limit.
 */

import { addMaterialsTo, isMaterials, noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { ORES, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';

/** Units of ore a pack holds. */
export const PACK_LIMIT = 50;

const KEY = 'ssf-ore-pack';

interface Pack {
  ore: OreCount;
  /** Its own name, which the rooms know it by. */
  id: string;
  /** Everything ever made of its ore, by room. */
  made: ReadonlyMap<string, Materials>;
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[ore] pack listener threw:', err);
    }
  }
}

/** Told of every change, another tab's too. */
export function subscribePack(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', heard);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', heard);
  };
}

function heard(e: StorageEvent): void {
  if (e.key === KEY || e.key === null) notify();
}

function read(): Pack {
  const ore = noOre();
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    let room = PACK_LIMIT;
    for (const { kind } of ORES) {
      const n = stored?.[kind];
      if (typeof n !== 'number' || !Number.isFinite(n)) continue;
      ore[kind] = Math.min(room, Math.max(0, Math.floor(n)));
      room -= ore[kind];
    }
    // What was made is counted under the name it was made by, or not at all.
    if (typeof stored?.id === 'string' && /^\w{1,16}$/.test(stored.id)) {
      const made = Object.entries((stored.made ?? {}) as object).filter((m): m is [string, Materials] => isMaterials(m[1]));
      return { ore, id: stored.id, made: new Map(made) };
    }
  } catch {
    /* no storage, or not ours: an empty pack */
  }
  return { ore, id: Math.random().toString(36).slice(2, 10), made: new Map() };
}

function write({ ore, id, made }: Pack): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...ore, id, made: Object.fromEntries(made) }));
  } catch {
    return false;
  }
  notify();
  return true;
}

export function readPack(): OreCount {
  return read().ore;
}

/** How many more units fit. */
export function packRoom(ore: OreCount = readPack()): number {
  return PACK_LIMIT - oreTotal(ore);
}

/** Everything ever made of its ore for a room, with the pack's own name; null
 *  for nothing. */
export function madeFor(roomId: string): { pack: string; all: Materials } | null {
  const { id, made } = read();
  const all = made.get(roomId);
  return all ? { pack: id, all } : null;
}

/** Do `what` once no other tab of this browser is at the pack. It runs from
 *  start to end in one go, so what it finds stays true till it is done. */
export async function withPack<T>(what: () => T): Promise<T> {
  // Not there in every browser, nor on a page that isn't secure.
  const locks = (globalThis.navigator as Navigator | undefined)?.locks as LockManager | undefined;
  if (!locks) return what();
  let begun = false;
  try {
    return await locks.request(KEY, () => {
      begun = true;
      return what();
    });
  } catch (err) {
    if (begun) throw err;
    return what(); // a page that may not ask for one
  }
}

/** Put a unit of ore in (inside withPack). False when it is full, or cannot be
 *  kept. */
export function stowOre(kind: OreKind): boolean {
  const pack = read();
  if (packRoom(pack.ore) < 1) return false;
  return write({ ...pack, ore: { ...pack.ore, [kind]: pack.ore[kind] + 1 } });
}

/** Take ore out, all of it or none, and note what it became and for which room
 *  ('' for none that lasts), inside withPack. False when it does not hold that
 *  much, or the change cannot be kept. */
export function spendOre(takes: OreCount, makes: Materials, roomId: string): boolean {
  const pack = read();
  if (ORES.some(({ kind }) => pack.ore[kind] < takes[kind])) return false;
  const ore = { iron: pack.ore.iron - takes.iron, silica: pack.ore.silica - takes.silica };
  const made = new Map(pack.made);
  if (roomId) made.set(roomId, addMaterialsTo(made.get(roomId) ?? noMaterials(), makes));
  return write({ ...pack, ore, made });
}
