/**
 * 📒 A guest book on a wall (guestBook.ts): it lies open on a small ledge, at a slant, with a pen on a string beside it. World shows what is on its pages with
 * showGuestBook.
 *
 * Local frame (rot 0): the wall is behind it at −z, as for everything that hangs on one. Pinned by posterBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import type { GuestBook } from './guestBook';
import { GUESTS, NAMES } from './guestPaint';
import { paperLook } from './posterBuild';
import { sheetCanvas } from './posterPaint';

/** How big its two pages are, m; how high they lie, how far off the wall, and how far they lean back. */
export const GUESTS_SIZE = { w: 0.66, h: (0.66 * GUESTS.h) / GUESTS.w } as const;
export const GUESTS_Y = 1.12;
const OFF = 0.25;
const SLANT = -0.95;

export function buildGuestBook({ m, place }: BuildCtx): void {
  const { w, h } = GUESTS_SIZE;
  const slanted = (geometry: THREE.BufferGeometry, out: number): THREE.BufferGeometry => geometry.translate(0, 0, out).rotateX(SLANT);
  // The ledge: a board at a slant with a lip that holds the book, and two arms to the wall.
  const board = slanted(new THREE.BoxGeometry(w + 0.1, h + 0.08, 0.02), -0.03).translate(0, GUESTS_Y, OFF);
  const lip = slanted(new THREE.BoxGeometry(w + 0.1, 0.02, 0.05).translate(0, -(h / 2 + 0.04), 0), -0.01).translate(0, GUESTS_Y, OFF);
  const arms = [-1, 1].map((x) => new THREE.BoxGeometry(0.03, 0.22, OFF).translate(x * (w / 2 - 0.06), GUESTS_Y - 0.13, OFF / 2));
  place(mergeGeometries([board, lip, ...arms]), m(0x5a3a22, 0.72, 0.05), 0, 0, 0);
  // Its cover, a little wider than the pages, and those, which rise from the fold.
  place(slanted(new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.012), -0.012), m(0x46424f, 0.7, 0.02), 0, GUESTS_Y, OFF);
  const pages = new THREE.PlaneGeometry(w, h, 24, 1);
  const at = pages.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) at.setZ(i, 0.022 * Math.sin(Math.PI * Math.min(1, Math.abs(at.getX(i)) / (w / 2)) ** 0.6));
  pages.computeVertexNormals();
  const look = m(0xf4efe2, 0.95, 0, 0xffffff, 0);
  const face = place(slanted(pages, 0), look, 0, GUESTS_Y, OFF);
  // The pen, in a hole of the board.
  place(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8).rotateZ(-0.25).translate(w / 2 + 0.035, GUESTS_Y + 0.1, OFF - 0.06), m(0xd4a84b, 0.35, 0.7), 0, 0, 0);
  let shown = '';
  face.userData.guests = {
    show({ book, names }: OnPages): void {
      const of = JSON.stringify([book, names.slice(0, NAMES)]);
      if (of === shown) return;
      const canvas = book ? sheetCanvas(book, undefined, names) : null;
      if (book && !canvas) return;
      shown = of;
      paperLook(look, canvas);
    },
  };
}

/** What stands on its pages: whose book it is, null for as long as nobody has told this game, and who wrote in it, the last first. */
export interface OnPages { book: GuestBook | null; names: readonly string[] }
/** Show that (World). */
export function showGuestBook(piece: THREE.Object3D, on: OnPages): void {
  piece.traverse((part) => (part.userData.guests as { show(on: OnPages): void } | undefined)?.show(on));
}
