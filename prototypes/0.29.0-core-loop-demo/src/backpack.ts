/**
 * 🎒 What there is to see of a player's pack (orePack.ts): a backpack on the back of their fox,
 * for as long as something is in it, with more at its top the fuller it is. Everybody in the
 * room sees it: the player's entry there says what is to be seen (peerLooks.ts), and the rig
 * wears it (backpackBuild.ts).
 *
 * Only the lumps at the top are told, so nothing is written for each unit that comes in.
 *
 * Pure: no DOM, no docs. Pinned by backpack.test.ts.
 */

import { ORES, lumpsOf } from './ore';
import { isRoll } from './rollKinds';
import { isYarn } from './yarn';
import type { OreCount, OreKind } from './ore';
import { PACK_LIMIT } from './orePack';

/** Lumps at the top of a full one. */
export const LUMPS = 8;

/** The lumps to be seen, one after the other; never none. */
export type PackLook = readonly OreKind[];

/** What is to be seen of a pack with so much in it: null for an empty one. */
export function packLook(ore: OreCount): PackLook | null {
  const lumps = lumpsOf(ore, LUMPS, PACK_LIMIT);
  return lumps.length > 0 ? lumps : null;
}

/** That out of a player's entry, which anybody can write: null for whatever makes no sense. (An
 *  ore that only a later version knows is left out.) */
export function asPackLook(value: unknown): PackLook | null {
  if (!Array.isArray(value)) return null;
  const lumps = value.slice(0, LUMPS).filter((lump): lump is OreKind => ORES.some(({ kind }) => kind === lump) || isYarn(lump) || isRoll(lump));
  return lumps.length > 0 ? lumps : null;
}
