/**
 * 🚪 The hatches of this room's airlock as they are on its hull (hatchBuild.ts): for the views of the station from outside, and for whoever
 * goes out there.
 *
 * Pinned by airlockHere.test.ts.
 */

import * as THREE from 'three';
import { buildHatchOutside } from './hatchBuild';
import { hatchSpot, hatches } from './hatchSpot';
import { hatchNow } from './hatchState';
import type { WallSide } from './hull';

/** All of them, but on a wall that is `off` (platedHull.ts). */
export function hatchesOutside(off?: WallSide): THREE.Group[] {
  return hatches().flatMap((item) => {
    const { side, x, y, z, rotY } = hatchSpot(item);
    if (side === off) return [];
    const { group, tend } = buildHatchOutside();
    group.name = 'hatchOutside';
    group.position.set(x, y, z);
    group.rotation.y = rotY;
    group.userData.hatch = item.id;
    group.userData.tendHatch = () => tend(hatchNow(item.id));
    group.userData.tendHatch();
    return [group];
  });
}
/** Show how they are, wherever they are drawn in there. */
export function tendHatchesOutside(view: THREE.Object3D): void {
  for (const { userData } of view.children) (userData.tendHatch as (() => void) | undefined)?.();
}
