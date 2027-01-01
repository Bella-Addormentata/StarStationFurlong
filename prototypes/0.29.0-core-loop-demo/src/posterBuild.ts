/**
 * 🖼️ A poster on a wall (postersHere.ts): a sheet of paper with a strip of tape at each corner. World shows what is on it with showPoster. 🪧 A sign is as
 * wide, and not as high. 🎉 And a banner is a piece of its own: a long strip, over all else that is on the wall.
 *
 * Local frame (rot 0): the wall is behind it at −z, as for everything that hangs on one. Pinned by posterBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PageKind } from './bookKinds';
import { sheetIn, sheetOn } from './books';
import type { Cargo } from './cargo';
import type { BuildCtx } from './furniture';
import { sheetCanvas, sizeOf } from './posterPaint';
import { SHEET } from './sheetKit';
import { BANNER } from './signPaint';

/** How big it is, m, and how high its middle hangs. */
export const POSTER_SIZE = { w: 0.88, h: (0.88 * SHEET.h) / SHEET.w } as const;
export const POSTER_Y = 1.72;
/** 🎉 The same for a banner: higher than doors are. */
export const BANNER_SIZE = { w: 3, h: (3 * BANNER.h) / BANNER.w } as const;
export const BANNER_Y = 3.32;
/** Off the wall, m. */
const OFF = 0.004;
/** The light of its own that paper in a room has, so that it can be read in a dim one. */
const OWN_LIGHT = 0.3;
/** Its corners curl a little. */
const CURL = 0.02;

/** Have that on the paper, or nothing. */
export function paperLook(look: THREE.MeshStandardMaterial, canvas: HTMLCanvasElement | null): void {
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
}

export const buildPoster = (ctx: BuildCtx): void => buildSheet(ctx, POSTER_SIZE, POSTER_Y);
export const buildBanner = (ctx: BuildCtx): void => buildSheet(ctx, BANNER_SIZE, BANNER_Y);

/** `w` and `h`: how big the biggest is that hangs there. */
function buildSheet({ m, place }: BuildCtx, { w, h }: { w: number; h: number }, y: number): void {
  const sheet = new THREE.PlaneGeometry(w, h, 12, 12);
  const at = sheet.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const out = Math.max(0, Math.abs(at.getX(i)) / (w / 2) + Math.abs(at.getY(i)) / (h / 2) - 1.5) * 2;
    at.setZ(i, out * CURL);
  }
  sheet.computeVertexNormals();
  const look = m(0xf4efe2, 0.95, 0, 0xffffff, 0);
  look.side = THREE.DoubleSide;
  const face = place(sheet, look, 0, y, OFF);
  // The tape, at a slant over each corner: in two halves, as not every sheet is as high.
  const tape = m(0xe8d9a0, 0.6, 0);
  tape.transparent = true;
  tape.userData.baseOpacity = 0.75;
  const tapes = [-1, 1].map((end) => ({ end, part: place(mergeGeometries([-1, 1].map((x) => (
    new THREE.PlaneGeometry(0.17, 0.05).rotateZ(-x * end * (Math.PI / 4)).translate((x * w) / 2 - x * 0.02, -end * 0.02, 0)))), tape, 0, y + (end * h) / 2, OFF + CURL + 0.004) }));
  let shown: PageKind | null = null;
  const show = (kind: PageKind | null): void => {
    if (kind === shown) return;
    const poster = kind && sheetIn(kind);
    const canvas = poster ? sheetCanvas(poster) : null;
    if (kind && !canvas) return;
    shown = kind;
    const size = poster ? sizeOf(poster) : { w, h };
    const by = Math.min(w / size.w, h / size.h);
    const [wide, high] = [(size.w * by) / w, (size.h * by) / h];
    face.scale.set(wide, high, 1);
    for (const { end, part } of tapes) {
      part.scale.x = wide;
      part.position.y = y + (end * high * h) / 2;
    }
    paperLook(look, canvas);
  };
  face.userData.poster = { show };
}

/** Show what is on it (World). */
export function showPoster(piece: THREE.Object3D, ore: Cargo | undefined): void {
  piece.traverse((part) => (part.userData.poster as { show(kind: PageKind | null): void } | undefined)?.show(sheetOn(ore)));
}
