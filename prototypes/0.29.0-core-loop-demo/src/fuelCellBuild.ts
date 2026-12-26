/**
 * 🔋 The fuel cell: a stack of plates between two heavy ends, behind glass, with
 * the hydrogen coming in on one side and air on the other. While it makes power
 * the plates glow and its fan turns. The screen over it says how much hydrogen
 * the station has, what becomes of it, and until when (powerPanel.ts
 * hydrogenSays); it works by itself (stationPower.ts).
 *
 * Local frame (rot 0): the front is at −z, like every machine's.
 */

import * as THREE from 'three';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { INK, SCREEN_H, SCREEN_W, paintFrame, placeScreen } from './machineScreen';
import { hydrogenSays, type HydrogenSays } from './powerPanel';
import { gridHere } from './powerState';

/** The colour of what has to do with hydrogen, here and on the machine that
 *  makes it. */
const HYDROGEN = '#ff6b5e';
export const PLATE_IDLE = new THREE.Color(0x24506a);
export const PLATE_WORKS = new THREE.Color(0x7fe3ff);

const sentence = (words = ''): string => words.charAt(0).toUpperCase() + words.slice(1);

/** `says` is null until the station's power is worked out. */
export function paintFuelCell(c2d: CanvasRenderingContext2D, says: HydrogenSays | null, works: boolean): void {
  paintFrame(c2d, 'FUEL CELL', works ? 'MAKES POWER' : 'STANDS BY');
  const [x, y, w, h] = [32, 82, SCREEN_W - 64, 96];
  const percent = says?.percent ?? 0;
  c2d.fillStyle = INK.panel;
  c2d.fillRect(x, y, w, h);
  c2d.fillStyle = HYDROGEN;
  c2d.fillRect(x, y, (w * percent) / 100, h);
  c2d.strokeStyle = INK.faint;
  c2d.lineWidth = 3;
  c2d.strokeRect(x, y, w, h);
  c2d.textAlign = 'center';
  c2d.font = 'bold 40px monospace';
  c2d.fillStyle = '#ffffff';
  const label = !says ? 'HYDROGEN' : says.percent === null ? 'NO HYDROGEN TANK' : `HYDROGEN ${percent}%`;
  c2d.fillText(label, SCREEN_W / 2, y + h / 2 + 2, w - 24);
  c2d.font = 'bold 32px monospace';
  c2d.fillStyle = works ? INK.good : INK.bright;
  c2d.fillText(sentence(says?.doing), SCREEN_W / 2, 238, w);
  c2d.font = '26px monospace';
  c2d.fillStyle = INK.dim;
  c2d.fillText(sentence(says?.more), SCREEN_W / 2, SCREEN_H - 78, w);
}

export function buildFuelCell(ctx: BuildCtx): void {
  const { m, flat, place } = ctx;
  const steel = (): THREE.MeshStandardMaterial => m(0x4a5568, 0.55, 0.5);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2733, 0.65, 0.4);
  const amber = (): THREE.MeshStandardMaterial => m(0xd4a84b, 0.45, 0.45);
  place(new THREE.BoxGeometry(0.94, 0.1, 0.8), dark(), 0, 0.05, 0);
  place(new THREE.BoxGeometry(0.9, 0.22, 0.72), steel(), 0, 0.21, 0);
  place(new THREE.BoxGeometry(0.92, 0.03, 0.74), amber(), 0, 0.335, 0);

  // The stack: plates on edge from end to end, held by four rods.
  const [mid, high, deep] = [0.62, 0.46, 0.42];
  for (const x of [-0.355, 0.355]) place(new THREE.BoxGeometry(0.06, high + 0.08, deep + 0.08), steel(), x, mid, 0);
  const plates: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 16; i++) {
    const x = -0.3 + i * 0.04;
    place(new THREE.BoxGeometry(0.022, high, deep), dark(), x, mid, 0);
    if (i === 15) continue;
    const glow = flat(PLATE_IDLE.getHex());
    plates.push(glow);
    place(new THREE.BoxGeometry(0.018, high - 0.04, deep - 0.03), glow, x + 0.02, mid, 0);
  }
  for (const y of [mid - high / 2 - 0.012, mid + high / 2 + 0.012]) {
    for (const z of [-deep / 2, deep / 2]) {
      const rod = place(new THREE.CylinderGeometry(0.014, 0.014, 0.8, 8), amber(), 0, y, z);
      rod.rotation.z = Math.PI / 2;
    }
  }

  // Hydrogen in at the player's left, in red; air at the right, in white.
  for (const [x, color] of [[0.42, 0xc8402f], [-0.42, 0xd9dee6]] as const) {
    place(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 12), m(color, 0.4, 0.4), x, 0.5, 0.12);
    const elbow = place(new THREE.CylinderGeometry(0.032, 0.032, 0.09, 12), m(color, 0.4, 0.4), x - Math.sign(x) * 0.025, 0.67, 0.12);
    elbow.rotation.z = Math.PI / 2;
    place(new THREE.TorusGeometry(0.045, 0.012, 8, 18), dark(), x, 0.42, 0.075);
  }

  // The fan, in the front of the foot.
  place(new THREE.TorusGeometry(0.075, 0.014, 8, 24), dark(), -0.28, 0.215, -0.365);
  const blades = [0, 1, 2].map((i) => {
    const blade = place(new THREE.BoxGeometry(0.135, 0.026, 0.01), m(0x8b97a3, 0.5, 0.5), -0.28, 0.215, -0.367);
    blade.rotation.z = (i * Math.PI) / 3;
    return blade;
  });
  const lamp = place(new THREE.BoxGeometry(0.05, 0.025, 0.012), flat(0x465062), 0.32, 0.25, -0.364);

  // The screen, on two posts behind the stack.
  for (const x of [-0.3, 0.3]) place(new THREE.BoxGeometry(0.07, 0.42, 0.07), steel(), x, 1.02, 0.3);
  const back = place(new THREE.BoxGeometry(0.86, 0.64, 0.1), steel(), 0, 1.33, 0.24);
  back.rotation.x = 0.1;
  const bezel = place(new THREE.BoxGeometry(0.78, 0.58, 0.04), dark(), 0, 1.335, 0.182);
  bezel.rotation.x = 0.1;
  const screen = placeScreen(ctx, 0.72, 0, 1.335, 0.156, 0.1);

  let shown = '';
  let works = 0;
  const anim: PropAnimHandle = {
    update(dt) {
      const grid = gridHere();
      const says = grid?.hydrogen ? hydrogenSays(grid.hydrogen, grid.short) : null;
      const on = (grid?.hydrogen?.gives ?? 0) > 0;
      const now = JSON.stringify([says, on]);
      if (now !== shown) {
        shown = now;
        screen.paint((c2d) => paintFuelCell(c2d, says, on));
        (lamp.material as THREE.MeshBasicMaterial).color.set(on ? INK.good : INK.faint);
      }
      if (!on && works === 0) return;
      works = on ? Math.min(1, works + dt / 1.5) : Math.max(0, works - dt / 1.5);
      for (const plate of plates) plate.color.copy(PLATE_IDLE).lerp(PLATE_WORKS, works);
      for (const blade of blades) blade.rotation.z -= dt * 9 * works;
    },
  };
  anim.update(0);
  lamp.userData.propAnim = anim;
}
