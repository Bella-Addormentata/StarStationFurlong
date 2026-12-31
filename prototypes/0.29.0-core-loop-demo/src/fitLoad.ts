/**
 * 🧰 What a fox in a space suit has with it as it builds a module by hand (handFitting.ts): the parts, across its arms, and the hand welder in its
 * right paw while it fits one. For the player's own (walkView.ts) and for everybody else's (peerLooks.ts).
 *
 * Pinned by fitLoad.test.ts.
 */

import * as THREE from 'three';
import { MATERIALS } from './moduleBuild';
import { goesAs, type FitKind } from './fitKinds';
import { GADGET_SHAPES, gadgetSkin } from './gadgetShapes';
import { disposeItemGroup } from './furniture';
import type { FitSaid } from './handFitting';
import type { HeldView } from './heldView';
import { isFormed } from './machining';
import { MATERIAL_LOOKS } from './materialShapes';
import { PAW_REACH, SHOULDER } from './voxelCharacter';

const LIFTED = -1.15;
/** Where the paws are then, over the floor, and how far before the chest of a suit. */
export const PAWS = { y: SHOULDER.y + PAW_REACH * -Math.cos(LIFTED), z: 0.62 } as const;
/** How long and how high each is as it is carried, m. */
const SIZE: Readonly<Record<(typeof MATERIALS)[number]['kind'], readonly [long: number, high: number]>> = { beam: [1.7, 0.15], plate: [1.25, 0.07], insulation: [0.95, 0.27], copper: [1.7, 0.12] };

/** One part as it is carried, lying along x, its middle at the origin. */
export function partCarried(kind: FitKind): { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; high: number } {
  const material = goesAs(kind)!;
  const [long, high] = SIZE[material];
  const look = MATERIAL_LOOKS[material];
  const mesh = new THREE.Mesh(
    isFormed(kind) ? GADGET_SHAPES[kind](long, high) : look.shape(long, high),
    isFormed(kind) ? gadgetSkin() : new THREE.MeshStandardMaterial({ color: look.skin[0], roughness: look.skin[1], metalness: look.skin[2] }),
  );
  mesh.geometry.translate(0, -high / 2, 0);
  mesh.raycast = () => {};
  return { mesh, high };
}

/** The hand welder, its grip in the paw at the origin and its nozzle toward +z. */
export function buildWelder(): THREE.Group {
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, color: number, metalness: number, x: number, y: number, z: number, turn = 0): void => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.5 }));
    mesh.position.set(x, y, z);
    mesh.rotation.x = turn;
    mesh.raycast = () => {};
    group.add(mesh);
  };
  add(new THREE.BoxGeometry(0.07, 0.16, 0.08), 0x23262d, 0.1, 0, -0.03, 0, -0.25);
  add(new THREE.BoxGeometry(0.11, 0.12, 0.26), 0xf0b429, 0.1, 0, 0.09, 0.05);
  add(new THREE.CylinderGeometry(0.035, 0.05, 0.12, 12), 0x3a4150, 0.3, 0, 0.1, 0.23, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.014, 0.018, 0.15, 10), 0xd98a4c, 0.6, 0, 0.1, 0.35, Math.PI / 2);
  // (What it burns, in a bottle on top.)
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 14), 0x3f7fd0, 0.2, 0, 0.19, 0.03, Math.PI / 2);
  return group;
}

/** 🪢 The hose that it has with it, coiled up. */
function coil(): THREE.Mesh {
  const mesh = new THREE.Mesh(GADGET_SHAPES.hose(0.74, 0.17), gadgetSkin());
  mesh.position.set(0, PAWS.y - 0.02, PAWS.z);
  mesh.rotation.x = 0.5;
  mesh.raycast = () => {};
  return mesh;
}

/** All of it, before its chest. Null where there is nothing. */
export function buildLoad({ kinds, at, hose }: FitSaid): HeldView | null {
  if (kinds.length === 0 && !at && !hose) return null;
  const group = new THREE.Group();
  if (hose) group.add(coil());
  const pile = new THREE.Group();
  let high = 0;
  for (const [i, kind] of [...kinds].sort((a, b) => ORDER.indexOf(goesAs(a)!) - ORDER.indexOf(goesAs(b)!)).entries()) {
    const part = partCarried(kind);
    part.mesh.position.set(i % 2 ? 0.03 : -0.02, high + part.high / 2, i % 2 ? 0.02 : 0);
    high += part.high + 0.01;
    pile.add(part.mesh);
  }
  // (With a paw at work the rest is under the other arm.)
  pile.position.set(at ? -0.3 : 0, PAWS.y - 0.04, PAWS.z - (at ? 0.22 : 0));
  group.add(pile);
  if (at?.welds) {
    const tool = buildWelder();
    tool.position.set(SHOULDER.x + 0.02, SHOULDER.y + 0.12, PAW_REACH + 0.06);
    group.add(tool);
  }
  const holds = { x: LIFTED, z: 0 };
  return {
    group,
    arms: at ? [kinds.length > 0 ? holds : { x: -1.3, z: 0.2 }, { x: -1.62, z: 0.04 }] : [holds, holds],
    dispose() {
      disposeItemGroup(group);
      group.removeFromParent();
    },
  };
}
/** Panels lie at the bottom, and the rolls on top. */
const ORDER = ['plate', 'beam', 'copper', 'insulation'];
