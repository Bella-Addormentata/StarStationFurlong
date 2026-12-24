/**
 * 💧 A pool or hot tub as full as it is (water.ts): the water rises from its
 * floor with everything that floats in it, and what only a full one has (a hot
 * tub's bubbles and steam) comes last.
 *
 * The builders (furniture.ts) say which parts those are as they place them, and
 * World moves them. Pinned by poolWater.test.ts.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';

/** How long one takes from empty to full once the ice is in, in seconds. */
export const FILLS_IN_S = 12;

interface InWater {
  /** Where it is when that is full, and how far down when it is empty, m. */
  y: number;
  drop: number;
  /** How full it is for this to show, 0 to 1. */
  from: number;
}

type Place = BuildCtx['place'];
type Coloured = THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;

/** Places what is in the water: at its height when full, `drop` lower when
 *  empty, and there only once it is as full as `from` says. */
export const inWater = (place: Place, drop: number, from = 0): Place => (...args) => {
  const mesh = place(...args);
  const is: InWater = { y: mesh.position.y, drop, from };
  mesh.userData.inWater = is;
  return mesh;
};

/** What fills something from its foot up, a tank's water, with its foot at the
 *  geometry's origin. */
export function rises(water: THREE.Mesh): void {
  water.userData.rises = true;
}

/** The floor, dark under water as it was built, and of this colour dry. */
export function dries(floor: THREE.Mesh, dry: number): void {
  floor.userData.dries = { wet: (floor.material as Coloured).color.clone(), dry: new THREE.Color(dry) };
}

/** Show it as full as this, 0 to 1. */
export function showWater(pool: THREE.Object3D, full: number): void {
  pool.traverse((part) => {
    const is = part.userData.inWater as InWater | undefined;
    if (is) {
      part.position.y = is.y - is.drop * (1 - full);
      // (World shows and hides whole pieces by `visible`.)
      part.layers.mask = full >= is.from ? 1 : 0;
    }
    if (part.userData.rises) {
      part.scale.y = Math.max(0.001, full);
      part.layers.mask = full > 0 ? 1 : 0;
    }
    const floor = part.userData.dries as { wet: THREE.Color; dry: THREE.Color } | undefined;
    // Dark as soon as there is some depth to it.
    if (floor) ((part as THREE.Mesh).material as Coloured).color.lerpColors(floor.dry, floor.wet, Math.min(1, full * 2));
  });
}
