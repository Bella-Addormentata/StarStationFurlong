/**
 * 🚪 The hatches of this room's airlock as they are on its hull (hatchBuild.ts): for the views of the station from outside, and for whoever
 * goes out there.
 *
 * Pinned by airlockHere.test.ts.
 */

import * as THREE from 'three';
import { isHatchOpen } from './airlockHere';
import { buildHatchOutside } from './hatchBuild';
import { hatchSpot, hatches } from './hatchSpot';
import type { WallSide } from './hull';

/** All of them, but on a wall that is `off` (platedHull.ts). */
export function hatchesOutside(off?: WallSide): THREE.Group[] {
  return hatches().flatMap((item) => {
    const { side, x, y, z, rotY } = hatchSpot(item);
    if (side === off) return [];
    const { group, show } = buildHatchOutside();
    group.name = 'hatchOutside';
    group.position.set(x, y, z);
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
