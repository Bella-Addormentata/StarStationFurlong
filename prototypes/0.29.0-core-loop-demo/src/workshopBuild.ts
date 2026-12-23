/**
 * 🏭 The workshop's machine: on the player's left a hopper for the ore, in the
 * middle the furnace with the screen over it, and on the right the tray. What
 * is made slides out hot from under the screen, cools, and goes over to the
 * tray. workshopSession.ts works it.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { placeScreen } from './machineScreen';
import type { MaterialKind } from './moduleBuild';
import { paintWorkshopIdle } from './workshopScreen';

export interface WorkshopHandle {
  /** One or more of these come out. */
  work(kind: MaterialKind): void;
}

/** The top of the machine, where things come out, m. */
const DECK_Y = 1.065;
/** How far back they wait, m. */
const IN_THE_BOX = 0.165;
/** From the furnace to the tray, s. */
const WORK_S = 2.2;
const EMBER = new THREE.Color(0x7a2a0a);
const FLARE = new THREE.Color(0xffc070);
const HOT = new THREE.Color(0xff6a1c);

/** An I-beam lying along x, standing on y = 0. */
function beamShape(length: number, height: number): THREE.BufferGeometry {
  const plate = height * 0.2;
  return mergeGeometries([
    new THREE.BoxGeometry(length, plate, height).translate(0, plate / 2, 0),
    new THREE.BoxGeometry(length, height, plate).translate(0, height / 2, 0),
    new THREE.BoxGeometry(length, plate, height).translate(0, height - plate / 2, 0),
  ]);
}

/** A blanket rolled up along x, with its two straps, standing on y = 0. */
function rollShape(length: number, height: number): THREE.BufferGeometry {
  const r = height / 2;
  const along = (radius: number, long: number, x: number) => new THREE.CylinderGeometry(radius, radius, long, 18).rotateZ(Math.PI / 2).translate(x, r, 0);
  return mergeGeometries([along(r * 0.94, length, 0), along(r, length * 0.06, -length * 0.28), along(r, length * 0.06, length * 0.28)]);
}

/** A length of pipe along x, open right through, with a collar at either end,
 *  standing on y = 0. */
function pipeShape(length: number, height: number): THREE.BufferGeometry {
  const r = height / 2;
  const [hole, wall, collar] = [r * 0.5, r * 0.72, length * 0.12];
  const outline = [[hole, 0], [r, 0], [r, collar], [wall, collar], [wall, length - collar], [r, length - collar], [r, length], [hole, length], [hole, 0]];
  // Every corner twice, for a hard edge.
  const points = outline.flatMap(([x, y]) => [new THREE.Vector2(x, y), new THREE.Vector2(x, y)]);
  return new THREE.LatheGeometry(points, 18).rotateZ(Math.PI / 2).translate(length / 2, r, 0);
}

/** How far 0 to 1 a stretch of the work from `from` to `to` has come. */
const part = (t: number, from: number, to: number): number => THREE.MathUtils.smoothstep(t, from, to);

export function buildWorkshop(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const steel = (): THREE.MeshStandardMaterial => m(0x4a5568, 0.55, 0.5);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2733, 0.65, 0.4);
  const amber = (): THREE.MeshStandardMaterial => m(0xd4a84b, 0.45, 0.45);
  const looks: Partial<Record<MaterialKind, { shape: (length: number, height: number) => THREE.BufferGeometry; skin: () => THREE.MeshStandardMaterial }>> = {
    beam: { shape: beamShape, skin: () => m(0x8b97a3, 0.4, 0.75) },
    insulation: { shape: rollShape, skin: () => m(0xd9c38f, 0.35, 0.35) },
    copper: { shape: pipeShape, skin: () => m(0xc9744a, 0.3, 0.7) },
  };
  place(new THREE.BoxGeometry(1.9, 0.1, 0.86), dark(), 0, 0.05, 0);

  // The hopper, with ore in it.
  place(new THREE.BoxGeometry(0.54, 0.62, 0.62), steel(), 0.64, 0.41, 0.04);
  const funnel = place(new THREE.CylinderGeometry(0.42, 0.24, 0.34, 4, 1, true), amber(), 0.64, 0.89, 0.04);
  funnel.rotation.y = Math.PI / 4;
  (funnel.material as THREE.Material).side = THREE.DoubleSide;
  const heap: Array<[number, number, number, number, number]> = [
    [0.74, 0.98, -0.06, 0.12, 0xa8481c], [0.55, 0.97, 0.0, 0.11, 0xa8481c], [0.65, 1.0, 0.13, 0.13, 0x8a3c1a], [0.79, 0.96, 0.12, 0.09, 0xa8481c],
    [0.62, 1.05, 0.02, 0.09, 0x8fd4f0], [0.5, 0.99, 0.14, 0.08, 0x8fd4f0], [0.74, 1.05, 0.07, 0.08, 0x1f9a64], [0.56, 1.03, -0.09, 0.07, 0x1f9a64],
  ];
  for (const [x, y, z, r, color] of heap) {
    const stone = place(new THREE.DodecahedronGeometry(r, 0), m(color, 0.5, 0.25), x, y, z, x * 9);
    stone.rotation.x = z * 11;
  }

  // The furnace, its window glowing at the front, and the deck over it.
  place(new THREE.BoxGeometry(0.72, 0.94, 0.6), steel(), 0, 0.57, 0.06);
  place(new THREE.BoxGeometry(0.76, 0.05, 0.64), dark(), 0, DECK_Y - 0.025, 0.06);
  place(new THREE.BoxGeometry(0.78, 0.03, 0.03), amber(), 0, DECK_Y - 0.01, -0.27);
  place(new THREE.BoxGeometry(0.5, 0.36, 0.06), dark(), 0, 0.6, -0.26);
  const fire = place(new THREE.PlaneGeometry(0.42, 0.28), flat(EMBER.getHex()), 0, 0.6, -0.293);
  fire.rotation.y = Math.PI;
  for (let i = 0; i < 4; i++) place(new THREE.BoxGeometry(0.018, 0.28, 0.02), dark(), -0.15 + i * 0.1, 0.6, -0.298);
  // The slot under the screen glows with it: a pane, with a box behind.
  const slot = place(new THREE.PlaneGeometry(0.62, 0.13), flat(EMBER.getHex()), 0, DECK_Y + 0.065, 0.085);
  slot.rotation.y = Math.PI;
  place(new THREE.BoxGeometry(0.82, 0.14, 0.04), steel(), 0, DECK_Y + 0.07, 0.26);

  // The screen, leaning back over the slot.
  const back = place(new THREE.BoxGeometry(0.86, 0.66, 0.1), steel(), 0, 1.52, 0.14);
  back.rotation.x = 0.12;
  const bezel = place(new THREE.BoxGeometry(0.76, 0.58, 0.05), dark(), 0, 1.53, 0.075);
  bezel.rotation.x = 0.12;
  placeScreen(ctx, 0.7, 0, 1.53, 0.044, 0.12).paint(paintWorkshopIdle);
  for (const x of [-0.36, 0.36]) place(new THREE.BoxGeometry(0.1, 0.16, 0.18), steel(), x, DECK_Y + 0.08, 0.16);

  // The tray, with a beam, a blanket and some pipes on it.
  place(new THREE.BoxGeometry(0.54, 0.62, 0.62), steel(), -0.64, 0.41, 0.04);
  place(new THREE.BoxGeometry(0.58, 0.04, 0.68), dark(), -0.64, 0.74, 0.04);
  place(beamShape(0.56, 0.14), looks.beam!.skin(), -0.43, 0.76, 0.04, Math.PI / 2);
  place(rollShape(0.5, 0.2), looks.insulation!.skin(), -0.81, 0.76, 0.04, Math.PI / 2);
  for (const [x, y] of [[-0.655, 0.76], [-0.56, 0.76], [-0.608, 0.842]]) place(pipeShape(0.54, 0.09), looks.copper!.skin(), x, y, 0.04, Math.PI / 2);

  // What comes out: one of each kind, waiting in the box behind the pane
  // (world.ts shows every part of an item that stands in the room).
  const products = new Map<MaterialKind, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>();
  for (const [kind, { shape, skin }] of Object.entries(looks)) {
    const mesh = place(shape(0.42, 0.09), skin(), 0, DECK_Y, IN_THE_BOX) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    mesh.material.emissive.copy(HOT);
    mesh.material.emissiveIntensity = 0;
    products.set(kind as MaterialKind, mesh);
  }

  let left = 0;
  let out: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  const putBack = (): void => {
    out?.position.set(0, DECK_Y, IN_THE_BOX);
    out = null;
  };
  const anim: PropAnimHandle = {
    update(dt) {
      if (left <= 0) return;
      left = Math.max(0, left - dt);
      const t = 1 - left / WORK_S;
      for (const pane of [fire, slot]) {
        (pane.material as THREE.MeshBasicMaterial).color.copy(EMBER).lerp(FLARE, part(t, 0, 0.08) * (1 - part(t, 0.25, 0.6)));
      }
      if (!out) return;
      out.material.emissiveIntensity = 1.5 * (1 - part(t, 0.3, 0.68));
      out.position.set(-0.56 * part(t, 0.74, 1), DECK_Y - 0.2 * part(t, 0.88, 1), IN_THE_BOX - 0.3 * part(t, 0.05, 0.32));
      if (left === 0) putBack();
    },
  };
  const handle: WorkshopHandle = {
    work(kind) {
      putBack();
      out = products.get(kind) ?? null;
      left = WORK_S;
    },
  };
  fire.userData.propAnim = anim;
  fire.userData.workshop = handle;
}

export function workshopHandleOf(item: THREE.Object3D | undefined): WorkshopHandle | null {
  let found: WorkshopHandle | null = null;
  item?.traverse((o) => {
    found ??= (o.userData.workshop as WorkshopHandle | undefined) ?? null;
  });
  return found;
}
