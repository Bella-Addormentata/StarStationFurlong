/**
 * 💧 The water of the station the player is on, for whatever shows it or tells
 * of it, and ice out of the player's own pack (orePack.ts) into it, and out of it
 * again.
 *
 * The module's own is read from its document as it is now, and main.ts leaves
 * here, once a second, what the station atlas has of the others. Pinned by
 * waterHere.test.ts.
 */

import { roomStateHere } from './croupier';
import { iceFuelOf, noteIceFuel } from './iceFuelDoc';
import { buildRoomId } from './moduleBuildDoc';
import { drawIce, drawnFor, meltedFor, packRoom, readPack, spendIce, splitFor, withPack, type SplitWater } from './orePack';
import { cleanPower } from './power';
import { pipedGroups } from './pipes';
import { atlasComponent, ownValue, type AtlasEntry } from './stationAtlas';
import { lentBy, movedIn, owedToOthers, shareWater, type ModuleWater, type WaterHere } from './water';
import { fuelledOf, meltedOf, noteFuelled, noteMelted, noteSown, noteTook, ownWater, tookOf, type OwnWater } from './waterDoc';

let others: readonly ModuleWater[] = [];
let owed = 0;
let moved: ReadonlyMap<string, number> = new Map();
let last: { own: OwnWater; others: readonly ModuleWater[]; owed: number; moved: ReadonlyMap<string, number>; is: WaterHere } | null = null;

const groupsOf = (atlas: Record<string, AtlasEntry>, roomId: string): ModuleWater[][] => pipedGroups(atlas, atlasComponent(atlas, roomId), 'water')
  .map((group) => group.map((id) => ({ roomId: id, name: ownValue(atlas, id)?.name, water: cleanPower(ownValue(atlas, id)?.power)?.water ?? { brought: 0, pools: [] } })));

/** What the station atlas has of the water of the modules that this one is
 *  joined to for good, 🪢 and has hoses to. A docked ship's is its own. */
export const waterBeside = (atlas: Record<string, AtlasEntry>, roomId: string): ModuleWater[] =>
  (groupsOf(atlas, roomId).find((group) => group.some((one) => one.roomId === roomId)) ?? []).filter((one) => one.roomId !== roomId);

/** …and how much of it is gone that others of the station took before, to which no
 *  hose goes now (water.ts owedToOthers). */
export const waterOwed = (atlas: Record<string, AtlasEntry>, roomId: string): number => owedToOthers(groupsOf(atlas, roomId), roomId);

/** …and how much more or less of its own each module of the station has than it says (water.ts movedIn). */
export const waterMoved = (atlas: Record<string, AtlasEntry>, roomId: string): Map<string, number> => movedIn(groupsOf(atlas, roomId).flat());

/** 🪢 So much is taken out here, of what there is where hoses go to from that module: how much of it came from which
 *  other one (water.ts lentBy). */
export function lentHere(atlas: Record<string, AtlasEntry>, from: string, units: number): Record<string, number> {
  const here = buildRoomId();
  const groups = groupsOf(atlas, from);
  const all = groups.flat().filter((one) => one.roomId !== here);
  return lentBy([...all, { roomId: here, water: ownWater() }], new Set((groups.find((group) => group.some((one) => one.roomId === from)) ?? []).map((one) => one.roomId)), here, units);
}

/** …as last read; none out of a room. */
export function setWaterBeside(next: readonly ModuleWater[], nextOwed = 0, nextMoved: ReadonlyMap<string, number> = new Map()): void {
  if (JSON.stringify(next) !== JSON.stringify(others)) others = next;
  owed = nextOwed;
  if (JSON.stringify([...nextMoved]) !== JSON.stringify([...moved])) moved = nextMoved;
}

export function waterHere(): WaterHere {
  const own = ownWater();
  if (last?.own !== own || last.others !== others || last.owed !== owed || last.moved !== moved) {
    const roomId = buildRoomId();
    last = { own, others, owed, moved, is: shareWater([...others, { roomId, water: own }], roomId, owed, moved) };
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

/** By what name the module's tanks know the fuel that this pack's player made of its
 *  water: beside what came out of the pack itself, in the same map, which every game
 *  that knows of fuel out of ice adds up (iceFuelDoc.ts). */
const fuelOf = (pack: string): string => `${pack}.water`;

/** ⛽ The water that this pack's player made fuel of here, as the module has it… */
export const splitOf = (pack: string): SplitWater => ({ ice: fuelledOf(pack), fuel: iceFuelOf(fuelOf(pack)) });

/** …and all of it, as the pack has it. */
export const noteSplit = (pack: string, { ice, fuel }: SplitWater): void => noteFuelled(pack, ice, () => noteIceFuel(fuelOf(pack), fuel));

/** What this player's pack brought here, what it took, and what its player made fuel
 *  of is in the module's record: also what another tab did, before this one hears it
 *  from the room. */
export function noteWaterOfPack(): void {
  const roomId = buildRoomId();
  const brought = meltedFor(roomId);
  if (brought) noteMelted(brought.pack, brought.all);
  const drawn = drawnFor(roomId);
  if (drawn) noteTook(drawn.pack, drawn.all);
  const split = splitFor(roomId);
  if (split) noteSplit(split.pack, split.all);
}

/** Melt ice out of the player's pack here, as much as there is and `most` at
 *  most, asked when it is this one's turn at the pack: how much that was; or why
 *  it could not be done. */
export async function meltIce(most = (): number => waterHere().room): Promise<number | 'coming' | 'unsaved'> {
  if (!roomStateHere()) return 'coming';
  const roomId = buildRoomId();
  return withPack(() => {
    // Another tab may have been first, or the player have left.
    if (buildRoomId() !== roomId) return 0;
    noteWaterOfPack();
    const units = Math.min(most(), readPack().ice);
    if (units < 1) return 0;
    const brought = spendIce(units, roomId, meltedOf);
    if (!brought) return 'unsaved';
    noteMelted(brought.pack, brought.all);
    return units;
  });
}

/** Take ice out of what no pool needs, as much as went in here (water.ts) and the
 *  player's pack has room for. `may`: whether they may, asked when it is this one's
 *  turn. */
export async function takeIce(may: () => boolean): Promise<number | 'coming' | 'unsaved'> {
  if (!roomStateHere()) return 'coming';
  const roomId = buildRoomId();
  return withPack(() => {
    // (Out of a room with no name it could never be told what came from which.)
    if (roomId === '' || buildRoomId() !== roomId || !may()) return 0;
    noteWaterOfPack();
    const units = Math.min(waterHere().own, packRoom());
    if (units < 1) return 0;
    const drawn = drawIce(units, roomId, tookOf);
    if (!drawn) return 'unsaved';
    noteTook(drawn.pack, drawn.all);
    return units;
  });
}

/** Is there all the water in it that it takes? (Also in one that always was
 *  full.) */
export function isWatered(itemId: string): boolean {
  const water = waterIn(itemId);
  return !water || water.has >= water.needs;
}

/** The module's record has what was brought and taken, and when the plants got
 *  their water: looked at once a second (main.ts tendBuilds), as settleMade does
 *  for the workshop. */
export function settleWater(): void {
  if (!roomStateHere()) return;
  noteWaterOfPack();
  const { ids, pools } = ownWater();
  noteSown(ids.filter((id, i) => pools[i].first && isWatered(id)));
}
