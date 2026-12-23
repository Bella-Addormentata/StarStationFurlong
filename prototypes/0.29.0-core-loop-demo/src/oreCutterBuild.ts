/**
 * 🔦 The ore cutter's console: a steel desk with two grips, its screen, and
 * the cutter's drone parked behind the glass of its bay. Aboard a ship at the
 * Silent Ring it sends the drone out to the rocks (cutterSession.ts); anywhere
 * else its screen says where to go.
 *
 * Local frame (rot 0): the player stands at −z, like at every machine.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';
import { INK, SCREEN_H, SCREEN_W, paintFrame, placeScreen } from './machineScreen';

/** What it shows with nobody at it. */
export function paintCutterIdle(c2d: CanvasRenderingContext2D): void {
  paintFrame(c2d, 'ORE CUTTER');
  c2d.textAlign = 'center';
  // A rock with a seam through it, and the beam on it.
  c2d.fillStyle = '#5b4a40';
  c2d.beginPath();
  for (const [i, [x, y]] of [[176, 176], [206, 128], [262, 112], [322, 130], [350, 182], [326, 236], [262, 256], [200, 232]].entries()) {
    if (i === 0) c2d.moveTo(x, y);
    else c2d.lineTo(x, y);
  }
  c2d.closePath();
  c2d.fill();
  c2d.strokeStyle = '#ff7a2e';
  c2d.lineWidth = 9;
  c2d.lineJoin = 'round';
  c2d.beginPath();
  c2d.moveTo(206, 214);
  c2d.lineTo(244, 184);
  c2d.lineTo(276, 192);
  c2d.lineTo(314, 154);
  c2d.stroke();
  c2d.strokeStyle = '#fff2dd';
  c2d.lineWidth = 3;
  c2d.beginPath();
  c2d.moveTo(276, 192);
  c2d.lineTo(430, 92);
  c2d.stroke();
  c2d.fillStyle = INK.bright;
  c2d.font = '24px monospace';
  c2d.fillText('STEP UP TO DIG', SCREEN_W / 2, SCREEN_H - 62);
}

export function buildOreCutter(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const steel = (): THREE.MeshStandardMaterial => m(0x39445a, 0.6, 0.45);
  const dark = (): THREE.MeshStandardMaterial => m(0x1c2430, 0.65, 0.4);
  const amber = (): THREE.MeshStandardMaterial => m(0xd4a84b, 0.45, 0.45);
  place(new THREE.BoxGeometry(0.92, 0.1, 0.68), dark(), 0, 0.05, 0.04);
  place(new THREE.BoxGeometry(0.86, 0.76, 0.5), steel(), 0, 0.48, 0.08);
  place(new THREE.BoxGeometry(0.88, 0.05, 0.52), amber(), 0, 0.82, 0.08);

  // The drone's bay: a round window in the front, lit from behind.
  const rim = place(new THREE.TorusGeometry(0.21, 0.035, 10, 28), amber(), 0, 0.46, -0.175);
  const bay = place(new THREE.CircleGeometry(0.2, 28), flat(0x0d2230), 0, 0.46, -0.174);
  bay.rotation.y = Math.PI;
  const drone = m(0xd9dee6, 0.5, 0.3, 0xd9dee6, 0.18);
  place(new THREE.BoxGeometry(0.17, 0.09, 0.05), drone, 0, 0.45, -0.19);
  for (const [x, y] of [[-0.125, 0.5], [0.125, 0.5], [-0.125, 0.4], [0.125, 0.4]] as const) {
    place(new THREE.CylinderGeometry(0.026, 0.034, 0.05, 10), dark(), x, y, -0.19);
  }
  const eye = place(new THREE.CircleGeometry(0.022, 14), flat(0x9fe8ff), 0, 0.455, -0.217);
  eye.rotation.y = Math.PI;
  rim.rotation.y = 0;

  // The desk, its two grips and a row of switches.
  const desk = place(new THREE.BoxGeometry(0.86, 0.05, 0.4), steel(), 0, 0.93, -0.14);
  desk.rotation.x = 0.22;
  for (const x of [-0.28, 0.28]) {
    place(new THREE.CylinderGeometry(0.05, 0.065, 0.05, 14), dark(), x, 0.955, -0.17);
    const grip = place(new THREE.CylinderGeometry(0.018, 0.024, 0.15, 10), dark(), x, 1.045, -0.18);
    grip.rotation.x = 0.16;
    place(new THREE.SphereGeometry(0.036, 14, 10), x < 0 ? amber() : m(0xff5a2a, 0.4, 0.1, 0xff5a2a, 0.35), x, 1.125, -0.193);
  }
  for (let i = 0; i < 4; i++) {
    const lamp = place(new THREE.BoxGeometry(0.035, 0.014, 0.035), flat([0x7be495, 0xffb454, 0xffb454, 0x465062][i]), -0.09 + i * 0.06, 0.965, -0.16);
    lamp.rotation.x = 0.22;
  }

  // The screen, in a hood.
  const back = place(new THREE.BoxGeometry(0.86, 0.66, 0.12), steel(), 0, 1.32, 0.2);
  back.rotation.x = 0.12;
  const bezel = place(new THREE.BoxGeometry(0.76, 0.58, 0.05), dark(), 0, 1.33, 0.125);
  bezel.rotation.x = 0.12;
  placeScreen(ctx, 0.7, 0, 1.33, 0.094, 0.12).paint(paintCutterIdle);
  const hood = place(new THREE.BoxGeometry(0.88, 0.04, 0.26), amber(), 0, 1.665, 0.16);
  hood.rotation.x = 0.12;
}
