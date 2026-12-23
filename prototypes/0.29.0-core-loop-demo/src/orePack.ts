/**
 * 🎒 The ore pack: what one player carries home from the Silent Ring.
 *
 * It is the player's own and goes wherever they go, so it is kept with this
 * browser (localStorage) and never in a room: another player can no more empty
 * it than see it. It holds PACK_LIMIT units of ore, any mix; then it is full,
 * and the way to more is home to a workshop (workshop.ts).
 *
 * Read afresh before each change, so two tabs of the same player add up.
 * Whatever is stored is read as whole units within the limit.
 */

import { ORES, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';

/** Units of ore a pack holds. */
export const PACK_LIMIT = 50;

const KEY = 'ssf-ore-pack';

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

export function readPack(): OreCount {
  const pack = noOre();
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Record<OreKind, unknown>> | null;
    let room = PACK_LIMIT;
    for (const { kind } of ORES) {
      const n = stored?.[kind];
      if (typeof n !== 'number' || !Number.isFinite(n)) continue;
      pack[kind] = Math.min(room, Math.max(0, Math.floor(n)));
      room -= pack[kind];
    }
  } catch {
    /* no storage, or not ours: an empty pack */
  }
  return pack;
}

function write(pack: OreCount): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(pack));
  } catch {
    return false;
  }
  notify();
  return true;
}

/** How many more units fit. */
export function packRoom(pack: OreCount = readPack()): number {
  return PACK_LIMIT - oreTotal(pack);
}

/** Put a unit of ore in. False when it is full (or cannot be kept). */
export function stowOre(kind: OreKind): boolean {
  const pack = readPack();
  if (packRoom(pack) < 1) return false;
  return write({ ...pack, [kind]: pack[kind] + 1 });
}

/** Take ore out, all of it or none. False when it does not hold that much. */
export function takeOre(ore: OreCount): boolean {
  const pack = readPack();
  if (ORES.some(({ kind }) => pack[kind] < ore[kind])) return false;
  return write({ iron: pack.iron - ore.iron, silica: pack.silica - ore.silica });
}
