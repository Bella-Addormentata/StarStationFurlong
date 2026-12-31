/**
 * 👩‍🚀 The SUIT STAND: a space suit is put together on it (suit.ts), and stands there as somebody in it would, with its pack held from
 * behind. As long as nothing is on it there is a dummy to hang things on.
 *
 * World shows what is on it (showSuitStand). Local frame (rot 0): the suit looks to −z, where the player stands. Pinned by
 * suitStandBuild.test.ts.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';
import { JOINTS, JOINT_AT, SuitLook, type SuitOn } from './suitBuild';
import { Kit } from './suitKit';

const [BASE, STEEL, DARK, HAZARD, BLACK] = [0x3d444c, 0x8b939b, 0x2a3036, 0xe0b23a, 0x23272c];
/** How high the plate is that it stands on, m, and how far to the front of the middle. */
const FLOOR = 0.12;
const AT_Z = -0.1;
/** The middle of its torso is so high over its soles. */
const TORSO = 1.03;
/** Its arms on the dummy: a little out, and to the front where the hand controls are. */
const ARMS = { x: -0.72, out: 0.1 } as const;

interface Stand { show(parts: SuitOn, out: boolean, full: number | null): void }

export function buildSuitStand({ m, flat, place, attach }: BuildCtx): void {
  const kit = new Kit(false);
  kit.box(1.86, FLOOR, 1.86, BASE, [0, FLOOR / 2, 0]).box(1.5, 0.02, 1.3, DARK, [0, FLOOR + 0.005, -0.12]);
  // A striped edge, where one steps up.
  for (let i = 0; i < 12; i++) kit.box(0.155, 0.05, 0.012, i % 2 ? HAZARD : BLACK, [-0.8525 + i * 0.155, FLOOR - 0.03, -0.932]);
  // Two posts at its back with a beam over them, and a clamp on each that holds the pack.
  for (const s of [-1, 1]) {
    kit.box(0.1, 2.2, 0.12, STEEL, [s * 0.82, FLOOR + 1.1, 0.72]).box(0.2, 0.05, 0.26, DARK, [s * 0.82, FLOOR + 0.025, 0.72]);
    kit.beam([s * 0.82, FLOOR + 0.05, 0.2], [s * 0.82, FLOOR + 0.75, 0.68], 0.05, STEEL);
    kit.box(0.3, 0.07, 0.07, STEEL, [s * 0.66, FLOOR + TORSO + 0.05, 0.72]).box(0.05, 0.16, 0.14, DARK, [s * 0.525, FLOOR + TORSO + 0.05, 0.72]);
  }
  kit.box(1.74, 0.1, 0.12, STEEL, [0, FLOOR + 2.15, 0.72]).box(1.54, 0.06, 0.06, DARK, [0, FLOOR + 0.5, 0.74]);
  // At the left post, the hoses that fill the cylinders: red for hydrogen, blue for oxygen.
  for (const [i, color] of [0xb8402f, 0x2f7f93].entries()) {
    kit.pipe([[0.86, FLOOR + 0.04, 0.5 + i * 0.1], [0.9, FLOOR + 0.4, 0.52 + i * 0.09], [0.885, FLOOR + 0.95, 0.56 + i * 0.06], [0.72, FLOOR + 1.2, 0.6 + i * 0.05]], 0.022, color);
    kit.rod(0.032, 0.05, 0xc39a4e, [0.71, FLOOR + 1.22, 0.605 + i * 0.05], new THREE.Euler(0, 0, 1));
  }
  // And a gauge on the other: how full they are.
  kit.box(0.17, 0.44, 0.07, 0xb9bdbd, [-0.82, FLOOR + 1.36, 0.63]).box(0.12, 0.34, 0.012, BLACK, [-0.82, FLOOR + 1.38, 0.59]);
  const skin = m(0xffffff, 0.55, 0.3);
  skin.vertexColors = true;
  const all = kit.meshes(skin, skin, skin);
  for (const mesh of all) attach(mesh);
  const level = place(new THREE.BoxGeometry(0.075, 0.3, 0.012).translate(0, 0.15, 0), flat(0x6fd3ff), -0.82, FLOOR + 1.23, 0.582);
  const lamps = [0xff7a4a, 0x7be495].map((color) => {
    const lamp = new THREE.Group();
    lamp.position.set(-0.82, FLOOR + 1.65, 0.62);
    lamp.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), flat(color)));
    attach(lamp);
    return lamp;
  });

  // The dummy: a post with shoulders, hips and a head of hoops.
  const dummy = new THREE.Group();
  const hoops = new Kit(false);
  hoops.rod(0.03, 1.5, STEEL, [0, 0.75, 0]);
  for (const [r, y] of [[0.3, 1.32], [0.4, 1.12], [0.42, 0.9], [0.3, 0.68]] as const) {
    hoops.add(new THREE.TorusGeometry(r, 0.014, 8, 36).rotateX(Math.PI / 2).scale(1, 1, 0.82), 0xa9b1b8, [0, y, 0]).box(2 * r, 0.018, 0.018, STEEL, [0, y, 0]);
  }
  hoops.add(new THREE.TorusGeometry(0.2, 0.014, 8, 30), 0xa9b1b8, [0, 1.7, 0]).add(new THREE.TorusGeometry(0.2, 0.014, 8, 30).rotateY(Math.PI / 2), 0xa9b1b8, [0, 1.7, 0]);
  hoops.rod(0.02, 0.9, STEEL, [0, 1.3, 0], new THREE.Euler(0, 0, Math.PI / 2));
  for (const mesh of hoops.meshes(skin, skin, skin)) dummy.add(mesh);
  dummy.position.set(0, FLOOR, AT_Z);
  attach(dummy);

  // What is on it looks to the player.
  const on = new THREE.Group();
  on.position.set(0, FLOOR + TORSO, AT_Z);
  on.rotation.y = Math.PI;
  attach(on);
  let look: SuitLook | null = null;
  const stand: Stand = {
    show(parts, out, full) {
      look?.dispose();
      look = parts.size > 0 && !out ? new SuitLook(parts, null) : null;
      dummy.visible = look === null || look.layer === null;
      lamps.forEach((lamp, i) => { lamp.visible = full !== null && !out && (i === 1) === full >= 1; });
      level.scale.y = Math.max(1e-4, out ? 0 : full ?? 0);
      if (!look) return;
      for (const joint of JOINTS) {
        const group = look.on[joint];
        group.position.set(...JOINT_AT[joint]);
        on.add(group);
      }
      look.on.leftArm.rotation.set(parts.has('thruster-pack') ? ARMS.x : 0, 0, -ARMS.out);
      look.on.rightArm.rotation.set(parts.has('thruster-pack') ? ARMS.x : 0, 0, ARMS.out);
    },
  };
  level.userData.suitStand = stand;
  // (What it is drawn with came later than the piece itself, and has to go with it.)
  level.userData.disposeSuit = () => look?.dispose();
  // One clicks anywhere on it.
  place(new THREE.BoxGeometry(1.7, 2.7, 1.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, FLOOR + 1.36, 0);
}

/** Show what is on a stand, or that somebody is `out` in it, and how `full` its cylinders are, 0 to 1, if it has any. */
export function showSuitStand(piece: THREE.Object3D, parts: SuitOn, out: boolean, full: number | null): void {
  piece.traverse((part) => { (part.userData.suitStand as Stand | undefined)?.show(parts, out, full); });
}
