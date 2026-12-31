/**
 * 📖 Books to be seen (books.ts): one in a fox's paws, shut or open, with a page that it turns now and then, for as long as it reads
 * (Dorkmo, 2026-12-31: "other players can faux read"); paper and pages there; and small ones, for a crate full of them.
 *
 * Pinned by bookBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAPER, isBook, type PrintKind } from './bookKinds';
import { bookIn, coverColors, type Book } from './books';
import { COVER, paintCover } from './coverPaint';

/** A book, m: for a fox of 2.5 m. */
export const BOOK = { wide: 0.33, tall: 0.44, thick: 0.05, board: 0.012 } as const;
/** How far the two halves of an open one lean against each other, and how far it is tilted towards who reads it, radians. */
const LEAN = 0.2;
const TILT = 0.95;
/** A page is turned so often, and that takes so long, ms. */
const PAGE_MS = 7_000;
const TURN_MS = 900;

const LEAF = 0xf4efe2;
const UNKNOWN_COVER = 0x6b5a45;

export interface HeldBook {
  /** Its middle at the origin. Shut, its front looks along +z, where everybody sees it; open, it lies on its back and leans towards −z,
   *  where whoever reads it has their face. */
  readonly group: THREE.Group;
  dispose(): void;
}

function coverMap(book: Book): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [COVER.w, COVER.h];
  const c2d = canvas.getContext('2d');
  if (c2d) paintCover(c2d, book);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  return map;
}
/** A page that somebody reads: lines of type, none of them to be made out. */
function pageMap(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [48, 64];
  const c2d = canvas.getContext('2d');
  if (c2d) {
    c2d.fillStyle = '#f4efe2';
    c2d.fillRect(0, 0, 48, 64);
    c2d.fillStyle = '#6a6672';
    c2d.fillRect(6, 6, 22, 2);
    for (let y = 12, i = 0; y < 58; y += 4, i++) c2d.fillRect(6, y, i % 5 === 4 ? 20 : 36 - (i * 7) % 5, 1);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  return map;
}

/** One for a fox's paws, of whatever is made of paper. `open`: it is read. */
export function buildBook(kind: PrintKind, open = false): HeldBook {
  const group = new THREE.Group();
  const gone: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(one: T): T => { gone.push(one); return one; };
  const skin = (color: number, map: THREE.Texture | null = null): THREE.MeshStandardMaterial => own(new THREE.MeshStandardMaterial({ color: map ? 0xffffff : color, map, roughness: 0.85, metalness: 0 }));
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, to: THREE.Object3D = group): THREE.Mesh => {
    const mesh = new THREE.Mesh(own(geometry), material);
    // (A click goes to what is behind it.)
    mesh.raycast = () => {};
    to.add(mesh);
    return mesh;
  };
  const book = kind === PAPER ? null : bookIn(kind);
  const { wide, tall, thick, board } = BOOK;
  const front = book && own(coverMap(book));
  const leaf = skin(LEAF);
  if (!isBook(kind)) {
    // A stack of paper, or pages with nothing around them: the first of them looks up.
    put(new THREE.BoxGeometry(wide, thick, tall), leaf);
    if (front) put(new THREE.PlaneGeometry(wide, tall).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, thick / 2 + 0.002, 0), skin(LEAF, front));
    group.rotation.x = -0.35;
  } else {
    const cover = skin(book ? coverColors(book)[0] : UNKNOWN_COVER);
    if (!open) {
      const back = -wide / 2 - board / 2;
      put(mergeGeometries([-1, 1].map((s) => new THREE.BoxGeometry(wide, tall, board).translate(0, 0, (s * (thick - board)) / 2)).concat(new THREE.BoxGeometry(board, tall, thick).translate(back, 0, 0))), cover);
      put(new THREE.BoxGeometry(wide - 0.02, tall - 0.024, thick - 2 * board).translate(-0.01, 0, 0), leaf);
      if (front) put(new THREE.PlaneGeometry(wide, tall).translate(0, 0, thick / 2 + 0.002), skin(LEAF, front));
    } else {
      const lines = skin(LEAF, own(pageMap()));
      for (const s of [-1, 1]) {
        const half = new THREE.Group();
        half.rotation.z = s * LEAN;
        put(new THREE.BoxGeometry(wide, board, tall).translate((s * wide) / 2, -board / 2, 0), cover, half);
        put(new THREE.BoxGeometry(wide - 0.02, 0.022, tall - 0.024).translate((s * (wide - 0.02)) / 2, 0.011, 0), leaf, half);
        // (As who reads it sees it: the top of a page is far from them, and their right is at −x.)
        put(new THREE.PlaneGeometry(wide - 0.04, tall - 0.04).rotateX(-Math.PI / 2).rotateY(Math.PI).translate((s * (wide - 0.02)) / 2, 0.0235, 0), lines, half);
        if (front && s > 0) put(new THREE.PlaneGeometry(wide, tall).rotateX(Math.PI / 2).translate(wide / 2, -board - 0.002, 0), skin(LEAF, front), half);
        group.add(half);
      }
      // One page goes over from their right to their left now and then.
      const turning = new THREE.Group();
      const page = put(new THREE.PlaneGeometry(wide - 0.03, tall - 0.03).rotateX(-Math.PI / 2).translate(-(wide - 0.03) / 2, 0.026, 0), leaf, turning);
      leaf.side = THREE.DoubleSide;
      page.frustumCulled = false;
      const turned = (): number => {
        const part = Math.min(1, (performance.now() % PAGE_MS) / TURN_MS);
        return part * part * (3 - 2 * part);
      };
      const show = (): void => { turning.rotation.z = -LEAN - turned() * (Math.PI - 2 * LEAN); };
      page.onBeforeRender = show;
      show();
      group.add(turning);
      group.rotation.x = -TILT;
    }
  }
  return {
    group,
    dispose() {
      for (const one of gone) one.dispose();
      group.removeFromParent();
    },
  };
}

/** A book that lies on y = 0, so long and so high, for a crate full of them (crateBuild.ts): `cover` is white, to be tinted, and `leaves`
 *  are what is between, and paper that nobody has bound. */
export function lyingBook(long: number, high: number): Record<'cover' | 'leaves', THREE.BufferGeometry> {
  const [deep, board] = [long * 0.78, high * 0.16];
  return {
    cover: mergeGeometries([
      new THREE.BoxGeometry(long, board, deep).translate(0, board / 2, 0), new THREE.BoxGeometry(long, board, deep).translate(0, high - board / 2, 0),
      new THREE.BoxGeometry(long, high - 2 * board, board).translate(0, high / 2, -deep / 2 + board / 2),
    ]),
    leaves: new THREE.BoxGeometry(long * 0.93, high - 2 * board, deep * 0.9).translate(0, high / 2, board * 0.3),
  };
}
