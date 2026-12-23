/**
 * 🖥 A machine's own screen: a canvas on a plane, lit, that the machine's
 * focused UI paints and picks points on. For the ore cutter (cutterSession.ts)
 * and the workshop (workshopSession.ts); it does what the cashier's does
 * (cashierScreen.ts).
 *
 * The handle rides on the screen mesh's userData, so it goes with the item.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';

/** The canvas: 1.38 to 1, like the planes these screens sit on. */
export const SCREEN_W = 512;
export const SCREEN_H = 372;

export interface MachineScreen {
  paint(draw: (c2d: CanvasRenderingContext2D) => void): void;
  /** Where `ray` meets the screen, in canvas pixels, or null for a miss. */
  pick(ray: THREE.Raycaster): { x: number; y: number } | null;
}

/** A screen `width` metres wide in a machine's front (−z), its middle at the
 *  point given and leaning back by `tilt`. */
export function placeScreen({ place }: BuildCtx, width: number, x: number, y: number, z: number, tilt: number): MachineScreen {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const c2d = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = place(
    new THREE.PlaneGeometry(width, (width * SCREEN_H) / SCREEN_W),
    new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }),
    x, y, z,
  );
  mesh.rotation.x = tilt;
  mesh.rotation.y = Math.PI; // facing −z
  const screen: MachineScreen = {
    paint(draw) {
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      draw(c2d);
      map.needsUpdate = true;
    },
    pick(ray) {
      const uv = ray.intersectObject(mesh, false)[0]?.uv;
      return uv ? { x: uv.x * SCREEN_W, y: (1 - uv.y) * SCREEN_H } : null;
    },
  };
  mesh.userData.machineScreen = screen;
  return screen;
}

/** The screen of a machine that has one. */
export function machineScreenOf(item: THREE.Object3D | undefined): MachineScreen | null {
  let found: MachineScreen | null = null;
  item?.traverse((o) => {
    found ??= (o.userData.machineScreen as MachineScreen | undefined) ?? null;
  });
  return found;
}

// ── What they share on screen ────────────────────────────────────────────────

export const INK = {
  bg: '#0b0f16', panel: '#18202c', amber: '#ffb454', bright: '#ffd9a0', dim: '#8a93a3', faint: '#465062', good: '#7be495',
} as const;

/** A blank screen with the machine's name along the top. */
export function paintFrame(c2d: CanvasRenderingContext2D, name: string, aside = ''): void {
  c2d.fillStyle = INK.bg;
  c2d.fillRect(0, 0, SCREEN_W, SCREEN_H);
  c2d.fillStyle = INK.panel;
  c2d.fillRect(0, 0, SCREEN_W, 44);
  c2d.fillStyle = INK.amber;
  c2d.fillRect(0, 44, SCREEN_W, 3);
  c2d.textBaseline = 'middle';
  c2d.textAlign = 'left';
  c2d.font = 'bold 24px monospace';
  c2d.fillText(name, 18, 23);
  c2d.textAlign = 'right';
  c2d.font = '16px monospace';
  c2d.fillStyle = INK.dim;
  c2d.fillText(aside, SCREEN_W - 18, 23);
}

/** A pack's fill as a bar: each ore in its colour, out of the limit. */
export function paintPack(
  c2d: CanvasRenderingContext2D, parts: ReadonlyArray<{ n: number; css: string }>, limit: number,
  x: number, y: number, w: number, h: number,
): void {
  c2d.fillStyle = INK.panel;
  c2d.fillRect(x, y, w, h);
  let at = x;
  for (const { n, css } of parts) {
    c2d.fillStyle = css;
    c2d.fillRect(at, y, (w * n) / limit, h);
    at += (w * n) / limit;
  }
  c2d.strokeStyle = INK.faint;
  c2d.lineWidth = 2;
  c2d.strokeRect(x, y, w, h);
}
