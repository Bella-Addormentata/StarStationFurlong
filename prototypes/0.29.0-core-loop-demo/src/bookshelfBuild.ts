/**
 * 📚 A bookshelf (shelfHere.ts): a case of dark wood with four boards, and on them a spine for each book, in the colours of its cover,
 * with its label. They stand at the height of a fox's eyes first.
 *
 * World shows what is on it with showShelf. Local frame (rot 0): its front is at −z, as at every machine, and its back against the wall
 * behind it. Pinned by bookshelfBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isBook, printInfo, type BookKind } from './bookKinds';
import { bookIn, coverColors } from './books';
import type { Cargo } from './cargo';
import { SHELF_LIMIT } from './crates';
import type { BuildCtx } from './furniture';
import { printsIn } from './ore';

/** The case, m: half as wide, as high, and from its front to its back. */
const CASE = { x: 0.48, y: 2.06, front: 0.06, back: 0.48 } as const;
const WALL = 0.035;
/** The top of each board, from the bottom up, and in which order they fill. */
const BOARDS = [0.13, 0.6, 1.07, 1.54] as const;
const FILLS = [2, 3, 1, 0] as const;
/** So many books stand on a board, and one is that big. */
const EACH = SHELF_LIMIT / BOARDS.length;
const BOOK = { w: 0.074, h: 0.35, d: 0.25, step: 0.0885 } as const;
const LABEL = { w: 0.054, h: 0.085, d: 0.006 } as const;
/** Their fronts are a little behind that of the case. */
const FRONT = CASE.front + 0.035;

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

interface Spines { show(ore: Cargo | undefined): void }

export function buildBookshelf({ m, place, attach }: BuildCtx): void {
  const [deep, mid] = [CASE.back - CASE.front, (CASE.back + CASE.front) / 2];
  place(mergeGeometries([
    ...[-1, 1].map((side) => box(WALL, CASE.y, deep, side * (CASE.x - WALL / 2), CASE.y / 2, mid)),
    box(2 * CASE.x - 2 * WALL, CASE.y, 0.02, 0, CASE.y / 2, CASE.back - 0.01),
    ...BOARDS.map((y) => box(2 * CASE.x - 2 * WALL, 0.03, deep - 0.02, 0, y - 0.015, mid - 0.01)),
    // What it stands on, and its top.
    box(2 * CASE.x - 2 * WALL, BOARDS[0] - 0.03, 0.03, 0, (BOARDS[0] - 0.03) / 2, CASE.front + 0.045),
    box(2 * CASE.x + 0.04, 0.05, deep + 0.02, 0, CASE.y + 0.025, mid - 0.01),
  ]), m(0x5a3a22, 0.72, 0.05), 0, 0, 0);
  // A strip of brass along each board.
  place(mergeGeometries(BOARDS.map((y) => box(2 * CASE.x - 2 * WALL, 0.012, 0.006, 0, y - 0.015, CASE.front - 0.003))), m(0xd4a84b, 0.35, 0.7), 0, 0, 0);

  const at = (i: number): THREE.Vector3 => new THREE.Vector3(((i % EACH) - (EACH - 1) / 2) * -BOOK.step, BOARDS[FILLS[Math.floor(i / EACH)]], FRONT);
  const many = (geo: THREE.BufferGeometry, look: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, look, SHELF_LIMIT);
    for (let i = 0; i < SHELF_LIMIT; i++) {
      mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(at(i)));
      mesh.setColorAt(i, new THREE.Color());
    }
    // As far as all of them go: that is worked out once, however few there are then.
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.count = 0;
    mesh.userData.disposeInstances = () => mesh.dispose();
    attach(mesh);
    return mesh;
  };
  const spines = many(box(BOOK.w, BOOK.h, BOOK.d, 0, BOOK.h / 2, BOOK.d / 2), m(0xffffff, 0.8, 0.02));
  const labels = many(box(LABEL.w, LABEL.h, LABEL.d, 0, BOOK.h * 0.68, -LABEL.d / 2), m(0xffffff, 0.85, 0));
  spines.userData.spines = {
    show(ore) {
      const books = spinesOf(ore);
      for (const [i, [cover, label, tall]] of books.entries()) {
        for (const [mesh, color] of [[spines, cover], [labels, label]] as const) {
          mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(1, tall, 1).setPosition(at(i)));
          mesh.setColorAt(i, new THREE.Color(color));
        }
      }
      for (const mesh of [spines, labels]) {
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
        mesh.count = books.length;
      }
    },
  } satisfies Spines;
}

const PAPER = 0xf4efe2;
/** No two kinds are quite as tall as each other: "so tall" is a part of a book's height. */
const tallOf = (kind: BookKind): number => 0.86 + 0.14 * ((kind.charCodeAt(4) * 7 + kind.charCodeAt(5) * 3) % 11) / 10;
/** The books one after the other, each by its colour, that of its label, and how tall it is. */
export function spinesOf(ore: Cargo | undefined): Array<[cover: number, label: number, tall: number]> {
  if (!ore) return [];
  return printsIn(ore).filter(isBook).flatMap((kind) => {
    const book = bookIn(kind);
    const [cover, second] = book ? coverColors(book) : [printInfo(kind).color];
    return Array.from({ length: ore[kind] ?? 0 }, (): [number, number, number] => [cover, second ?? PAPER, tallOf(kind)]);
  }).slice(0, SHELF_LIMIT);
}

export function showShelf(piece: THREE.Object3D, ore?: Cargo): void {
  piece.traverse((part) => (part.userData.spines as Spines | undefined)?.show(ore));
}
