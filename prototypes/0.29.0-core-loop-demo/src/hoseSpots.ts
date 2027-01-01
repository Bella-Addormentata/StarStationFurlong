/**
 * 🪢 Where the hose ports of the station's modules are, for whoever stands in one of its rooms (stationAtlas.ts atlasLayout): so which hoses reach
 * from one module to the other just now, and where one hangs that doesn't.
 *
 * Pinned by hosesHere.test.ts.
 */

import { moduleHalves } from './doorMatch';
import { endCupolaWalls, roomHalfExtents } from './floorPlanDoc';
import { farFrom, hullBody, type Body } from './hullFitting';
import { computeOctagonProfile } from './hullSection';
import { hangingOf, placed, portsOf, reaches, type HoseEnd, type HoseOn, type HoseWord, type PortAt, type V3 } from './hoseLine';
import { atlasComponent, atlasLayout, ownValue, readAtlas } from './stationAtlas';

export interface HoseModule { room: string; name: string; ports: PortAt[]; /** Its hull. */ body: Body }

/** The module that the player is in first, and then the others that they know the place of. */
export function hoseModules(roomId: string): HoseModule[] {
  const own = { room: roomId, name: ownValue(readAtlas(), roomId)?.name ?? '', ports: portsOf(roomHalfExtents(), endCupolaWalls()), body: hullBody(computeOctagonProfile(roomHalfExtents())) };
  return [own, ...atlasLayout(roomId).map((pose) => ({ room: pose.roomId, name: pose.name, ports: portsOf(moduleHalves(pose.dims), pose.cupola).map((port) => placed(port, pose)), body: hullBody(computeOctagonProfile(moduleHalves(pose.dims)), pose) }))];
}
/** How far a spot is from the nearest of their hulls. */
export const farFromAll = (modules: readonly HoseModule[]) => (p: V3): number => modules.reduce((least, { body }) => Math.min(least, farFrom(body, p)), Infinity);

/** All the hoses on those modules that this game knows of: as the station's map has them, and as `read` has them out of records that can be read. */
export const hosesAround = (modules: ReadonlyArray<Pick<HoseModule, 'room'>>, read: ReadonlyArray<readonly HoseWord[]>): HoseOn[] =>
  hangingOf<HoseWord>(...read, ...modules.map(({ room }) => ownValue(readAtlas(), room)?.hoses ?? []));

export type SpotOf = (end: HoseEnd) => PortAt | null;
export const spotsAt = (modules: readonly HoseModule[]): SpotOf => ({ room, port }) => modules.find((one) => one.room === room)?.ports[port] ?? null;

/** Do both of its ends reach where they belong just now? (A ship may have left with one of them, or be at another gate.) */
export function isOnBoth({ ends }: Pick<HoseOn, 'ends'>, spot: SpotOf): boolean {
  const [a, b] = ends.map(spot);
  return a !== null && b !== null && reaches(a, b);
}
/** The end that it hangs on while it isn't: the first, unless that module was taken apart. */
export const keepsTo = ({ ends }: Pick<HoseOn, 'ends'>): 0 | 1 => (ownValue(readAtlas(), ends[0].room)?.dismantledAt !== undefined ? 1 : 0);

/** Are these two joined for good? Then they have their water and their CO₂ together, where a hose goes (pipes.ts). */
export const isJoined = (a: string, b: string): boolean => atlasComponent(readAtlas(), a).has(b);
