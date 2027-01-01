/**
 * 🖨 The computer desk's PRINTER (Dorkmo, 2026-12-31: "Perhaps we could add a paper printer to the CRT desk drawer"): a cream needle
 * printer, as wide as they were, that waits in the drawer as the webcam does (deskItems.ts). It prints what is written in TYPE
 * (crtTypeApp.ts): the head runs to and fro behind its window, and the paper comes up out of the top line by line. Everybody in the room sees
 * it at work (deskGearDoc.ts readPrinting).
 *
 * Its origin is under the middle of it, its front +z. Pinned by deskPrinter.test.ts.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';

const [W, H, D] = [0.36, 0.105, 0.24];
const SHEET = { w: 0.25, h: 0.24 } as const;
/** So many lines go on a sheet, and so long the head is on one, s. */
export const LINES = 16;
export const LINE_S = 0.26;

/** How far a printer is that began so long ago: the sheets that it has done, how much of the next is out of it, 0 to 1, and where its
 *  head is on that line, 0 to 1. Null: it is done. */
export function printAt(ms: number, all: number, sheets: number): { sheet: number; out: number; head: number } | null {
  if (!(ms >= 0 && ms < all)) return null;
  const done = (ms / all) * sheets;
  const line = Math.floor(ms / 1000 / LINE_S);
  const along = (ms / 1000 / LINE_S) % 1;
  return { sheet: Math.floor(done), out: Math.floor((done % 1) * LINES) / LINES, head: line % 2 === 0 ? along : 1 - along };
}

/** The lines on a sheet, longer ones and shorter ones. */
function printedLines(): THREE.DataTexture {
  const [w, h] = [32, LINES * 2];
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const long = 18 + ((y * 7) % 11);
    const ink = y % 2 === 1 && x >= 2 && x < Math.min(w - 2, long) && (x * 5 + y * 3) % 7 !== 0;
    data.set(ink ? [84, 80, 88, 255] : [244, 239, 226, 255], 4 * (y * w + x));
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export interface DeskPrinter {
  group: THREE.Group;
  /** What it does just now (printAt), or null: nothing. */
  show(at: { out: number; head: number } | null): void;
  /** 📠 Does a sheet lie in it that nobody has taken yet (faxHere.ts)? It is to be seen whenever it does nothing else. */
  holds(waits: boolean): void;
}

export function buildDeskPrinter(m: BuildCtx['m'], cream: number, creamDark: number): DeskPrinter {
  const group = new THREE.Group();
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const [body, dark, black] = [m(cream, 0.6, 0.05), m(creamDark, 0.6, 0.05), m(0x1d1c1f, 0.7, 0.2)];
  part(new THREE.BoxGeometry(W - 0.02, 0.012, D - 0.02), black, 0, 0.006, 0);
  part(new THREE.BoxGeometry(W, H - 0.03, D), body, 0, 0.012 + (H - 0.03) / 2, 0);
  // The top is in two halves, with the roller in between them.
  const top = H - 0.018;
  part(new THREE.BoxGeometry(W, 0.022, 0.12), body, 0, top + 0.004, D / 2 - 0.06);
  part(new THREE.BoxGeometry(W, 0.03, 0.055), body, 0, top + 0.008, -D / 2 + 0.0275);
  part(new THREE.BoxGeometry(W - 0.03, 0.004, 0.066), black, 0, top - 0.004, -D / 2 + 0.088);
  const roller = part(new THREE.CylinderGeometry(0.016, 0.016, W + 0.02, 14), m(0x2b2a2e, 0.85, 0), 0, top + 0.012, -D / 2 + 0.074);
  roller.rotation.z = Math.PI / 2;
  const knob = part(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 12), dark, W / 2 + 0.017, top + 0.012, -D / 2 + 0.074);
  knob.rotation.z = Math.PI / 2;
  // The buttons at the front right, and its two lamps.
  for (let i = 0; i < 3; i++) part(new THREE.BoxGeometry(0.024, 0.006, 0.014), dark, 0.07 + i * 0.034, top + 0.017, D / 2 - 0.03);
  part(new THREE.BoxGeometry(0.007, 0.006, 0.007), m(0x1d5a30, 0.5, 0, 0x2fe66a, 0.9), 0.155, top + 0.017, D / 2 - 0.055);
  const lamp = m(0x5a1208, 0.5, 0, 0xff5a20, 0.15) as THREE.MeshStandardMaterial;
  part(new THREE.BoxGeometry(0.007, 0.006, 0.007), lamp, 0.14, top + 0.017, D / 2 - 0.055);
  for (let i = 0; i < 5; i++) part(new THREE.BoxGeometry(0.1, 0.002, 0.004), dark, -0.09, top + 0.0155, D / 2 - 0.025 - i * 0.011);
  // The stack of blank sheets in its back, and the one that is just being printed.
  const blank = m(0xf4efe2, 0.9, 0);
  const rest = part(new THREE.BoxGeometry(SHEET.w, 0.13, 0.008), blank, 0, top + 0.06, -D / 2 + 0.014);
  rest.rotation.x = -0.35;
  part(new THREE.BoxGeometry(SHEET.w + 0.04, 0.05, 0.006), dark, 0, top + 0.03, -D / 2 - 0.004).rotation.x = -0.35;
  const head = part(new THREE.BoxGeometry(0.04, 0.024, 0.03), black, 0, top + 0.014, -D / 2 + 0.106);
  // (World shows every mesh of a piece of furniture in each frame, so what comes and goes is in a group of its own.)
  const paper = new THREE.Group();
  paper.position.set(0, top + 0.018, -D / 2 + 0.062);
  paper.rotation.x = -0.16;
  paper.visible = false;
  const lines = printedLines();
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(SHEET.w, SHEET.h).translate(0, SHEET.h / 2, 0), new THREE.MeshStandardMaterial({ map: lines, roughness: 0.95, side: THREE.DoubleSide }));
  paper.add(sheet);
  group.add(paper);

  let [waits, now]: [boolean, { out: number; head: number } | null] = [false, null];
  const draw = (): void => {
    const out = now?.out ?? (waits ? 1 : 0);
    paper.visible = out > 0;
    lamp.emissiveIntensity = now ? 1.8 : 0.15;
    head.position.x = now ? (now.head - 0.5) * SHEET.w : -SHEET.w / 2;
    if (out === 0) return;
    // As much of it as is out: the line that was printed last is at the bottom.
    sheet.scale.y = out;
    lines.repeat.y = out;
    lines.offset.y = 1 - out;
  };
  return {
    group,
    show(at) {
      now = at;
      draw();
    },
    holds(is) {
      if (is === waits) return;
      waits = is;
      draw();
    },
  };
}
