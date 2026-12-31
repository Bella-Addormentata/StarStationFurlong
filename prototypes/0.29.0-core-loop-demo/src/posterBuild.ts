/**
 * 🖼️ A poster on a wall (postersHere.ts): a sheet of paper with a strip of tape at each corner. World shows what is on it with showPoster.
 *
 * Local frame (rot 0): the wall is behind it at −z, as for everything that hangs on one. Pinned by posterBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PageKind } from './bookKinds';
import { sheetIn, sheetOn } from './books';
import type { Cargo } from './cargo';
import type { BuildCtx } from './furniture';
import { sheetCanvas } from './posterPaint';
import { SHEET } from './sheetKit';

/** How big it is, m, and how high its middle hangs. */
export const POSTER_SIZE = { w: 0.88, h: (0.88 * SHEET.h) / SHEET.w } as const;
export const POSTER_Y = 1.72;
/** Off the wall, m. */
const OFF = 0.004;
/** The light of its own that paper in a room has, so that it can be read in a dim one. */
const OWN_LIGHT = 0.3;
/** Its corners curl a little. */
const CURL = 0.02;

export function buildPoster({ m, place }: BuildCtx): void {
  const { w, h } = POSTER_SIZE;
  const sheet = new THREE.PlaneGeometry(w, h, 12, 12);
  const at = sheet.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const out = Math.max(0, Math.abs(at.getX(i)) / (w / 2) + Math.abs(at.getY(i)) / (h / 2) - 1.5) * 2;
    at.setZ(i, out * CURL);
  }
  sheet.computeVertexNormals();
  const look = m(0xf4efe2, 0.95, 0, 0xffffff, 0);
  look.side = THREE.DoubleSide;
  const face = place(sheet, look, 0, POSTER_Y, OFF);
  let shown: PageKind | null = null;
  const show = (kind: PageKind | null): void => {
    if (kind === shown) return;
    const poster = kind && sheetIn(kind);
    const canvas = poster ? sheetCanvas(poster) : null;
    if (kind && !canvas) return;
    shown = kind;
    look.map?.dispose();
    const map = canvas && new THREE.CanvasTexture(canvas);
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
    }
    [look.map, look.emissiveMap] = [map, map];
    look.color.set(map ? 0xffffff : 0xf4efe2);
    look.emissiveIntensity = map ? OWN_LIGHT : 0;
    look.needsUpdate = true;
  };
  face.userData.poster = { show };
  // The tape, at a slant over each corner.
  const tape = m(0xe8d9a0, 0.6, 0);
  tape.transparent = true;
  tape.userData.baseOpacity = 0.75;
  place(mergeGeometries([-1, 1].flatMap((x) => [-1, 1].map((y) =>
    new THREE.PlaneGeometry(0.17, 0.05).rotateZ(-x * y * (Math.PI / 4)).translate((x * w) / 2 - x * 0.02, (y * h) / 2 - y * 0.02, CURL + 0.004)))), tape, 0, POSTER_Y, OFF);
}

/** Show what is on it (World). */
export function showPoster(piece: THREE.Object3D, ore: Cargo | undefined): void {
  piece.traverse((part) => (part.userData.poster as { show(kind: PageKind | null): void } | undefined)?.show(sheetOn(ore)));
}
