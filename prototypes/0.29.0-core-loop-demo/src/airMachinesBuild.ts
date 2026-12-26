/**
 * 🫧 The two machines that make air for more players (air.ts).
 *
 * The electrolysis machine splits water: in the glass cell in its middle the
 * gases bubble up, half as much oxygen as hydrogen, and go over into the tall
 * tank at either side, the white one for the oxygen and the red one for the
 * hydrogen. (⛽ The two together are fuel for the module's tanks: iceFuel.ts.)
 * The air scrubber draws the room's air in at the front and takes the carbon
 * out in its two filters.
 *
 * Local frame (rot 0): the front is at −z, as at every machine.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { INK, SCREEN_H, SCREEN_W, paintFrame, placeScreen } from './machineScreen';

const OXYGEN = 0xe8f1f8;
const HYDROGEN = 0xc8402e;
const WATER = 0x4fb8e0;

type Metal = () => THREE.MeshStandardMaterial;
const metals = ({ m }: BuildCtx): Record<'steel' | 'dark' | 'amber', Metal> => ({
  steel: () => m(0x4a5568, 0.55, 0.5),
  dark: () => m(0x1f2733, 0.65, 0.4),
  amber: () => m(0xd4a84b, 0.45, 0.45),
});

/** See-through, for as long as the room shows it. */
function clear<M extends THREE.Material>(material: M, opacity: number): M {
  material.userData.baseOpacity = opacity;
  material.depthWrite = false;
  return material;
}

/** The big words of a screen that nobody works at: what it does and for how
 *  many, and what else. */
export function paintWords(c2d: CanvasRenderingContext2D, name: string, does: string, enough: string, more: readonly string[] = []): void {
  paintFrame(c2d, name);
  c2d.textAlign = 'center';
  const [first, second] = more.length > 0 ? [0.31, 0.51] : [0.42, 0.66];
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 50px monospace';
  c2d.fillText(does, SCREEN_W / 2, SCREEN_H * first, SCREEN_W - 30);
  c2d.fillStyle = INK.good;
  c2d.font = 'bold 40px monospace';
  c2d.fillText(enough, SCREEN_W / 2, SCREEN_H * second, SCREEN_W - 30);
  c2d.fillStyle = '#ff8a5c';
  c2d.font = 'bold 34px monospace';
  more.forEach((words, i) => c2d.fillText(words, SCREEN_W / 2, SCREEN_H * (0.71 + 0.17 * i), SCREEN_W - 30));
}

// ── The electrolysis machine ─────────────────────────────────────────────────

/** The cell, from its foot to its cap, m. */
const CELL_FROM = 0.62;
const CELL_TO = 1.32;
/** Bubbles rise this fast, m/s. */
const RISE = 0.22;

export function buildElectrolysisMachine(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const { steel, dark, amber } = metals(ctx);
  place(new THREE.BoxGeometry(0.94, 0.08, 0.86), dark(), 0, 0.04, 0);
  place(new THREE.BoxGeometry(0.88, 0.46, 0.74), steel(), 0, 0.31, 0.02);
  place(new THREE.BoxGeometry(0.9, 0.05, 0.76), amber(), 0, 0.555, 0.02);
  placeScreen(ctx, 0.5, 0, 0.32, -0.362, 0).paint((c2d) => paintWords(c2d, 'ELECTROLYSIS', 'WATER → OXYGEN', 'FOR 4 PLAYERS', ['STORES HYDROGEN', 'ICE → ROCKET FUEL']));

  // A tank for each gas, standing on the cabinet, with a dome and a valve.
  for (const [x, color] of [[-0.3, OXYGEN], [0.3, HYDROGEN]] as const) {
    place(new THREE.CylinderGeometry(0.135, 0.135, 0.84, 24), m(color, 0.35, 0.35), x, 1.0, 0.12);
    place(new THREE.SphereGeometry(0.135, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), m(color, 0.35, 0.35), x, 1.42, 0.12);
    for (const y of [0.72, 1.28]) place(new THREE.CylinderGeometry(0.142, 0.142, 0.035, 24), dark(), x, y, 0.12);
    place(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12), amber(), x, 1.585, 0.12);
    // The gas comes over from the cell's cap.
    const pipe = place(new THREE.CylinderGeometry(0.018, 0.018, 0.27, 10), amber(), x / 2, CELL_TO + 0.07, 0.06);
    pipe.rotation.z = Math.PI / 2;
  }
  // How much hydrogen there is: a clear tube up its tank. (What stands in it is
  // 1 m tall by its scale: world.ts updateHydrogen sets that.)
  const tube = { x: 0.3, z: -0.035, from: 0.68, tall: 0.62 };
  place(new THREE.CylinderGeometry(0.026, 0.026, tube.tall, 12, 1, true), clear(m(0xcfe9f5, 0.1, 0.1), 0.3), tube.x, tube.from + tube.tall / 2, tube.z);
  for (const y of [tube.from, tube.from + tube.tall]) place(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 12), dark(), tube.x, y, tube.z);
  const level = place(new THREE.CylinderGeometry(0.017, 0.017, 1, 10).translate(0, 0.5, 0), flat(0xff8a5c), tube.x, tube.from, tube.z);
  level.scale.y = 0.02;
  level.userData.hydrogenLevel = true;
  level.userData.tall = tube.tall;

  // The cell: water in glass, a plate for each gas, and the bubbles off them.
  const tall = CELL_TO - CELL_FROM;
  const mid = (CELL_FROM + CELL_TO) / 2;
  const z = -0.08;
  for (const y of [CELL_FROM - 0.02, CELL_TO + 0.03]) place(new THREE.CylinderGeometry(0.135, 0.135, 0.06, 24), dark(), 0, y, z);
  place(new THREE.CylinderGeometry(0.105, 0.105, tall - 0.08, 24), clear(m(WATER, 0.15, 0.1, WATER, 0.35), 0.45), 0, mid - 0.04, z);
  place(new THREE.CylinderGeometry(0.12, 0.12, tall, 24, 1, true), clear(m(0xd8f1fb, 0.05, 0.1), 0.22), 0, mid, z);
  for (const x of [-0.045, 0.045]) place(new THREE.BoxGeometry(0.012, tall * 0.8, 0.09), m(0xb9c4cf, 0.3, 0.85), x, mid - 0.05, z);
  const bubbles = Array.from({ length: 9 }, (_, i) => {
    const hydrogen = i % 3 !== 0;
    const bubble = place(
      new THREE.SphereGeometry(hydrogen ? 0.011 : 0.015, 8, 6), flat(0xeafaff),
      (hydrogen ? 1 : -1) * (0.062 + 0.012 * (i % 2)), CELL_FROM, z + (((i * 5) % 9) / 9 - 0.5) * 0.09,
    );
    return { bubble, ahead: i / 9 };
  });

  let t = 0;
  const anim: PropAnimHandle = {
    update(dt) {
      t = (t + (dt * RISE) / (tall - 0.12)) % 1;
      for (const { bubble, ahead } of bubbles) bubble.position.y = CELL_FROM + 0.03 + ((t + ahead) % 1) * (tall - 0.12);
    },
  };
  level.userData.propAnim = anim;
}

// ── The air scrubber ─────────────────────────────────────────────────────────

/** The fan turns this fast, radians a second. */
const TURN = 5;

export function buildAirScrubber(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const { steel, dark, amber } = metals(ctx);
  place(new THREE.BoxGeometry(0.94, 0.08, 0.82), dark(), 0, 0.04, 0);
  place(new THREE.BoxGeometry(0.88, 1.02, 0.6), steel(), 0, 0.59, 0.08);
  place(new THREE.BoxGeometry(0.9, 0.05, 0.62), amber(), 0, 1.12, 0.08);

  // The fan the air goes in by, behind its guard.
  const front = -0.224;
  place(new THREE.CircleGeometry(0.29, 32).rotateY(Math.PI), flat(0x0d141d), 0, 0.72, front);
  const blades = Array.from({ length: 6 }, (_, i) => (
    new THREE.BoxGeometry(0.2, 0.1, 0.012).rotateX(0.5).translate(0.14, 0, 0).rotateZ((i * Math.PI) / 3)
  ));
  const fan = place(mergeGeometries([...blades, new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16).rotateX(Math.PI / 2)]), m(0x9fb2c4, 0.4, 0.6), 0, 0.72, front - 0.04);
  place(new THREE.TorusGeometry(0.29, 0.03, 10, 36), amber(), 0, 0.72, front - 0.03);
  place(mergeGeometries([0.1, 0.19].map((r) => new THREE.TorusGeometry(r, 0.006, 6, 32))), dark(), 0, 0.72, front - 0.085);
  for (const turn of [0, Math.PI / 2]) place(new THREE.BoxGeometry(0.58, 0.012, 0.012).rotateZ(turn), dark(), 0, 0.72, front - 0.085);
  placeScreen(ctx, 0.3, 0, 0.24, front - 0.004, 0).paint((c2d) => paintWords(c2d, 'AIR SCRUBBER', 'CARBON OUT', 'FOR 4 PLAYERS', ['FILLS CO₂ TANKS']));

  // The two filters the carbon stays in, and the pipe from one to the other.
  for (const x of [-0.22, 0.22]) {
    place(new THREE.CylinderGeometry(0.15, 0.15, 0.42, 24), m(0x5fa777, 0.5, 0.2), x, 1.355, 0.1);
    for (const y of [1.16, 1.36, 1.56]) place(new THREE.CylinderGeometry(0.158, 0.158, 0.035, 24), dark(), x, y, 0.1);
  }
  place(new THREE.TorusGeometry(0.22, 0.03, 10, 20, Math.PI), amber(), 0, 1.575, 0.1);

  const anim: PropAnimHandle = {
    update(dt) {
      fan.rotation.z = (fan.rotation.z - dt * TURN) % (Math.PI * 2);
    },
  };
  fan.userData.propAnim = anim;
}
