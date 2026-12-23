/**
 * 🎒 The ore pack: what one player carries home from the Silent Ring.
 *
 * It is the player's own and goes wherever they go, so it is kept with this
 * browser (localStorage) and never in a room: another player can no more empty
 * it than see it. It holds PACK_LIMIT units of ore, any mix; then it is full,
 * and the way to more is home to a workshop (workshop.ts).
 *
 * Each change is read, checked and written under a lock that all of this
 * browser's tabs share, so two of them never spend the same ore. Whatever is
 * stored is read as whole units within the limit.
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

/** Make one change to the pack, with no other tab's in between: `to` says what
 *  it is to hold, or null for no change. False when nothing was changed, or it
 *  cannot be kept. */
async function change(to: (pack: OreCount) => OreCount | null): Promise<boolean> {
  const make = (): boolean => {
    const next = to(readPack());
    return next !== null && write(next);
  };
  // Not there in every browser, nor on a page that isn't secure.
  const locks = (globalThis.navigator as Navigator | undefined)?.locks as LockManager | undefined;
  if (!locks) return make();
  try {
    return await locks.request(KEY, make);
  } catch {
    return make(); // a page that may not ask for one
  }
}

/** How many more units fit. */
export function packRoom(pack: OreCount = readPack()): number {
  return PACK_LIMIT - oreTotal(pack);
}

/** Put a unit of ore in. False when it is full (or cannot be kept). */
export function stowOre(kind: OreKind): Promise<boolean> {
  return change((pack) => (packRoom(pack) < 1 ? null : { ...pack, [kind]: pack[kind] + 1 }));
}

/** Take ore out, all of it or none. False when it does not hold that much. */
export function takeOre(ore: OreCount): Promise<boolean> {
  return change((pack) => (ORES.some(({ kind }) => pack[kind] < ore[kind])
    ? null : { iron: pack.iron - ore.iron, silica: pack.silica - ore.silica }));
}
