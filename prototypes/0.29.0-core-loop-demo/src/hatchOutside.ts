/**
 * 🚪 The hatches of this room's airlock as they are on its hull (hatchBuild.ts): for the views of the station from outside, and for whoever
 * goes out there.
 *
 * Pinned by hatchOutside.test.ts.
 */

import * as THREE from 'three';
import { isHatchOpen } from './airlockHere';
import { roomHalfExtents } from './floorPlanDoc';
import { FURNITURE, wallOfMountRot, type FurnitureItem } from './furniture';
import { DOOR_AT, PLATE_OUT, buildHatchOutside } from './hatchBuild';
import { WALL_ROT, type WallSide } from './hull';

/** Where on the hull a hatch is, and which way it looks: turned about y, from a frame that has the hull at z = 0. */
export function hatchPose({ pos, rot }: Pick<FurnitureItem, 'pos' | 'rot'>): { side: WallSide; x: number; z: number; rotY: number } {
  const side = wallOfMountRot(rot);
  const { halfX, halfZ } = roomHalfExtents();
  const rotY = WALL_ROT[side] * (Math.PI / 2);
  // From outside, its left is its right: so it is set over by as much as the door is off its middle, twice, for that to be one door.
  const [alongX, alongZ] = [Math.cos(rotY) * -2 * DOOR_AT[0], -Math.sin(rotY) * -2 * DOOR_AT[0]];
  const out = PLATE_OUT;
  return side === 'y+' || side === 'y-'
    ? { side, x: pos.x + alongX, z: (halfZ + out) * (side === 'y+' ? 1 : -1), rotY }
    : { side, x: (halfX + out) * (side === 'x+' ? 1 : -1), z: pos.z + alongZ, rotY };
}

export const hatches = (): FurnitureItem[] => FURNITURE.filter(({ kind }) => kind === 'airlock-hatch');

/** All of them, but on a wall that is `off` (platedHull.ts). */
export function hatchesOutside(off?: WallSide): THREE.Group[] {
  return hatches().flatMap((item) => {
    const { side, x, z, rotY } = hatchPose(item);
    if (side === off) return [];
    const { group, show } = buildHatchOutside();
    group.name = 'hatchOutside';
    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    group.userData.showOpen = show;
    show(isHatchOpen());
    return [group];
  });
}
/** Show whether they are open, wherever they are drawn in there. */
export function tendHatchesOutside(view: THREE.Object3D): void {
  for (const { userData } of view.children) (userData.showOpen as ((open: boolean) => void) | undefined)?.(isHatchOpen());
}
