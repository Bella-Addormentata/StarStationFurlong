/**
 * ◆ The ore, ice, balls of yarn and rolls of fabric in 🗄️ a drawer (drawerBuild.ts) or 🧰 a trunk (trunkBuild.ts): a lump for
 * each unit, in its colour, the first in the first spot.
 */

import * as THREE from 'three';
import type { Cargo } from './cargo';
import type { BuildCtx } from './furniture';
import { heap } from './minerGear';
import { eachOre, madeIn } from './ore';

export interface OreLumps {
  mesh: THREE.InstancedMesh;
  /** Have there be as many as this comes to, up to one in each spot; how many that is. */
  show(ore: Cargo): number;
}

export function oreLumps(m: BuildCtx['m'], size: number, spots: readonly THREE.Matrix4[]): OreLumps {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(size, 0), m(0xffffff, 0.75, 0.15), spots.length);
  for (const [i, at] of spots.entries()) {
    mesh.setMatrixAt(i, at);
    mesh.setColorAt(i, new THREE.Color());
  }
  // As far as all of them go: that is worked out once, however few there are then.
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.count = 0;
  mesh.userData.disposeInstances = () => mesh.dispose();
  return {
    mesh,
    show(ore) {
      const colors = heap(eachOre((kind) => ore[kind], madeIn(ore)), spots.length, spots.length);
      for (const [i, color] of colors.entries()) mesh.setColorAt(i, new THREE.Color(color));
      mesh.instanceColor!.needsUpdate = true;
      return (mesh.count = colors.length);
    },
  };
}
