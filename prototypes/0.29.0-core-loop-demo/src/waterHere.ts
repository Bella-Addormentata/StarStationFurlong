/**
 * 💧 The water of the station the player is on, for whatever shows it or tells
 * of it, and ice out of the player's own pack (orePack.ts) into it.
 *
 * The module's own is read from its document as it is now, and main.ts leaves
 * here, once a second, what the station atlas has of the others. Pinned by
 * waterHere.test.ts.
 */

import { roomStateHere } from './croupier';
import { buildRoomId } from './moduleBuildDoc';
import { meltedFor, readPack, spendIce, withPack } from './orePack';
import { cleanPower } from './power';
import { atlasComponents, type AtlasEntry } from './stationAtlas';
import { shareWater, type WaterHere, type WaterNews } from './water';
import { meltedOf, noteMelted, noteSown, ownWater, type OwnWater } from './waterDoc';

interface ModuleWater { roomId: string; water: WaterNews }

let others: readonly ModuleWater[] = [];
let last: { own: OwnWater; others: readonly ModuleWater[]; is: WaterHere } | null = null;

/** What the station atlas has of the water of the modules that this one is
 *  joined to for good. A docked ship's is its own. */
export function waterBeside(atlas: Record<string, AtlasEntry>, roomId: string): ModuleWater[] {
  const hull = atlasComponents(atlas).find((rooms) => rooms.has(roomId)) ?? new Set<string>();
  return [...hull].filter((id) => id !== roomId).sort()
    .map((id) => ({ roomId: id, water: cleanPower(atlas[id]?.power)?.water ?? { brought: 0, pools: [] } }));
}

/** …as last read; none out of a room. */
export function setWaterBeside(next: readonly ModuleWater[]): void {
  if (JSON.stringify(next) !== JSON.stringify(others)) others = next;
}

export function waterHere(): WaterHere {
  const own = ownWater();
  if (last?.own !== own || last.others !== others) {
    const roomId = buildRoomId();
    last = { own, others, is: shareWater([...others, { roomId, water: own }], roomId) };
  }
  return last.is;
}

/** How much is in a pool, hot tub or rack of this module, how much ice there is
 *  still to come until it is full (WaterHere.wants), and when it was put in;
 *  null for one that is full and always was. */
export function waterIn(itemId: string): { has: number; needs: number; wants: number; at: number } | null {
  const { ids, pools } = ownWater();
  const i = ids.indexOf(itemId);
  return i < 0 ? null : { ...pools[i], has: waterHere().has[i], wants: waterHere().wants[i] };
}

/** What this player's pack brought here is in the module's record. */
function noteBrought(): void {
  const brought = meltedFor(buildRoomId());
  if (brought) noteMelted(brought.pack, brought.all);
}

/** Melt ice out of the player's pack here, as much as there is and `most` at
 *  most, asked when it is this one's turn at the pack: how much that was; or why
 *  it could not be done. */
export async function meltIce(most = (): number => Infinity): Promise<number | 'coming' | 'unsaved'> {
  if (!roomStateHere()) return 'coming';
  const roomId = buildRoomId();
  return withPack(() => {
    // Another tab may have been first, or the player have left.
    if (buildRoomId() !== roomId) return 0;
    noteBrought();
    const units = Math.min(most(), readPack().ice);
    if (units < 1) return 0;
    const brought = spendIce(units, roomId, meltedOf);
    if (!brought) return 'unsaved';
    noteMelted(brought.pack, brought.all);
    return units;
  });
}

/** Is there all the water in it that it takes? (Also in one that always was
 *  full.) */
export function isWatered(itemId: string): boolean {
  const water = waterIn(itemId);
  return !water || water.has >= water.needs;
}

/** The module's record has what was brought, and when the plants got their
 *  water: looked at once a second (main.ts tendBuilds), as settleMade does for
 *  the workshop. */
export function settleWater(): void {
  if (!roomStateHere()) return;
  noteBrought();
  const { ids, pools } = ownWater();
  noteSown(ids.filter((id, i) => pools[i].first && isWatered(id)));
}
