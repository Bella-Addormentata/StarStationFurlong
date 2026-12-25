/**
 * 🧰 What is in the room's trunk, for whoever has it open: the tray with tools at its front
 * stays as it is, and behind it lies the ore and ice that players put in (trunksHere.ts), a lump
 * for each unit.
 *
 * World shows that with showTrunk. Local frame of the trunk (rot 0): its latches are at +z, and
 * whoever is at it looks down into it from there. Pinned by trunkBuild.test.ts.
 */

import * as THREE from 'three';
import type { Cargo } from './cargo';
import { CRATE_LIMIT } from './crates';
import type { BuildCtx } from './furniture';
import { noOre } from './ore';
import { oreLumps } from './oreLumps';
import type { OreLumps } from './oreLumps';

/** The space for it, m: from the left to the right, from the floor up, and from the back to the
 *  tools. */
export const TRAY = { x: 0.45, floor: 0.07, top: 0.5, back: -0.25, front: 0.035 } as const;
/** How big a lump is, and from one to the next. */
const LUMP = 0.052;
const STEP = { x: 0.098, y: 0.084, z: 0.118 } as const;

/** Where each unit lies: nine side by side in two rows, and eight in the gaps between those,
 *  heaped up against the back, for the tools hide what lies low behind them. */
const HEAPED = [[0, 0], [0, 1], [1, 0], [0, 2], [1, 1], [1, 2]] as const;
const SPOTS = HEAPED.flatMap(([row, layer]) => Array.from({ length: layer === 1 ? 8 : 9 }, (_, i) => {
  const [across, n] = [Math.ceil(i / 2) * (i % 2 === 0 ? 1 : -1) + (layer === 1 ? 0.5 : 0), (row * 3 + layer) * 9 + i];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(across * STEP.x, TRAY.floor + LUMP + layer * STEP.y, TRAY.back + LUMP + 0.012 + row * STEP.z + ((n * 5) % 3) * 0.004),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(n * 1.7, n * 2.4, n * 0.9)), new THREE.Vector3(1, 0.9, 1),
  );
})).slice(0, CRATE_LIMIT);

export function buildTray({ m, place, attach }: Pick<BuildCtx, 'm' | 'place' | 'attach'>): void {
  const high = 0.25;
  place(new THREE.BoxGeometry(2 * TRAY.x, high, 0.016), m(0x2a3038, 0.8, 0.2), 0, TRAY.floor + high / 2, TRAY.front);
  const lumps = oreLumps(m, LUMP, SPOTS);
  attach(lumps.mesh);
  lumps.mesh.userData.oreLumps = lumps;
}

/** Show what is in a trunk. */
export function showTrunk(item: THREE.Object3D, ore: Cargo = noOre()): void {
  item.traverse((part) => { (part.userData.oreLumps as OreLumps | undefined)?.show(ore); });
}
