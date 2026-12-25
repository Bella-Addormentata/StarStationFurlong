/**
 * 📦 A crate: an open bin with orange corners, like the storage trunk's, with the ore in it
 * for all to see, a lump for each unit, and a plate on its front and back that says whose it
 * is and who else it is for.
 *
 * World shows what is in it with showCrate, and what is on the plate. Local frame (rot 0):
 * the front is at −z, as at every machine. Pinned by crateBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CRATE_LIMIT } from './crates';
import type { Crate } from './crates';
import { plateWords } from './cratePanel';
import type { BuildCtx } from './furniture';
import { heap } from './minerGear';
import { noOre } from './ore';
import type { OreCount } from './ore';

/** The bin, m, and how thick its sides are. */
const WIDE = 0.86;
const TALL = 0.62;
const SIDE = 0.035;
const FLOOR_Y = 0.13;
/** The plate, and its canvas. */
const PLATE = { wide: 0.5, tall: 0.2, w: 320, h: 128 } as const;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

/** Where the lumps lie, from the floor up: three layers of four by four, the third without
 *  its corners, and the last few on top of them, over the rim. */
const LAYERS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = (() => {
  const four = [-1.5, -0.5, 0.5, 1.5];
  const all = four.flatMap((x) => four.map((z) => [x, z] as const));
  const inner = all.filter(([x, z]) => Math.abs(x) + Math.abs(z) < 3);
  return [all, all, inner, [[-0.6, -1], [0.6, -1], [-1, 0], [0, 0.1], [1, 0], [0.1, 1]]];
})();
const SPOTS = LAYERS.flatMap((layer, i) => layer.map(([x, z]) => new THREE.Vector3(x * 0.182, FLOOR_Y + 0.075 + i * 0.132, z * 0.182)));

function lumps(): THREE.BufferGeometry {
  return mergeGeometries(SPOTS.map((at, i) => new THREE.IcosahedronGeometry(0.098, 0)
    .scale(1, 0.86, 0.94 + (i % 3) * 0.05).rotateX(i * 1.7).rotateY(i * 2.4).rotateZ(i * 0.9).translate(at.x, at.y, at.z)));
}

interface CrateLook {
  fill(ore: OreCount): void;
  /** What the plate says, in two lines. */
  say(words: readonly [string, string]): void;
}

export function buildCrate({ m, place }: BuildCtx): void {
  const [half, sideY] = [WIDE / 2, (TALL + FLOOR_Y) / 2];
  const high = TALL - FLOOR_Y;
  place(boxes([
    ...[-0.29, 0.29].map((x): Box => [0.1, 0.08, WIDE - 0.04, x, 0.04, 0]), [WIDE - 0.02, 0.05, WIDE - 0.02, 0, FLOOR_Y - 0.025, 0],
  ]), m(0x14181e, 0.9, 0.1), 0, 0, 0);
  place(boxes([
    // (Two of its sides reach into the others, or light shows through the seams.)
    ...[-1, 1].flatMap((s): Box[] => [[WIDE, high, SIDE, 0, sideY, s * (half - SIDE / 2)], [SIDE, high, WIDE - SIDE, s * (half - SIDE / 2), sideY, 0]]),
    // Ribs, clear of the plates.
    ...[-0.31, 0.31].flatMap((x) => [-1, 1].map((s): Box => [0.05, high - 0.08, 0.016, x, sideY, s * (half + 0.004)])),
    ...[-0.2, 0, 0.2].flatMap((z) => [-1, 1].map((s): Box => [0.016, high - 0.08, 0.05, s * (half + 0.004), sideY, z])),
  ]), m(0xb8bec6, 0.65, 0.35), 0, 0, 0);
  place(boxes([
    ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z): Box[] => [
      [0.09, TALL - 0.08, 0.02, x * (half - 0.045), (TALL + 0.08) / 2, z * (half + 0.006)], [0.02, TALL - 0.08, 0.09, x * (half + 0.006), (TALL + 0.08) / 2, z * (half - 0.045)],
    ])),
    // The rim, over the ends of the corners.
    ...[-1, 1].flatMap((s): Box[] => [[WIDE + 0.054, 0.03, 0.064, 0, TALL, s * (half - 0.005)], [0.064, 0.03, WIDE - 0.074, s * (half - 0.005), TALL, 0]]),
  ]), m(0xe8760a, 0.5, 0.4), 0, 0, 0);

  const geometry = lumps();
  const each = geometry.attributes.position.count / SPOTS.length;
  const colors = new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
  geometry.setAttribute('color', colors);
  geometry.computeBoundingSphere();
  const stone = m(0xffffff, 0.75, 0.15);
  stone.vertexColors = true;
  place(geometry, stone, 0, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = PLATE.w;
  canvas.height = PLATE.h;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const plates = place(mergeGeometries([-1, 1].map((s) => (
    new THREE.PlaneGeometry(PLATE.wide, PLATE.tall).rotateY(s < 0 ? Math.PI : 0).translate(0, sideY, s * (half + 0.014))))),
  new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }), 0, 0, 0);

  const tint = new THREE.Color();
  let shown = '';
  const look: CrateLook = {
    fill(what) {
      const heaped = heap(what, SPOTS.length, CRATE_LIMIT);
      for (const [i, color] of heaped.entries()) {
        tint.set(color);
        for (let v = i * each; v < (i + 1) * each; v++) colors.setXYZ(v, tint.r, tint.g, tint.b);
      }
      colors.needsUpdate = true;
      geometry.setDrawRange(0, heaped.length * each);
    },
    say(words) {
      if (words.join('\n') === shown) return;
      shown = words.join('\n');
      paintPlate(canvas.getContext('2d')!, words);
      map.needsUpdate = true;
    },
  };
  look.fill(noOre());
  plates.userData.crateLook = look;
}

function paintPlate(c2d: CanvasRenderingContext2D, [whose, forWhom]: readonly [string, string]): void {
  const { w, h } = PLATE;
  c2d.fillStyle = '#14181e';
  c2d.fillRect(0, 0, w, h);
  c2d.strokeStyle = '#e8760a';
  c2d.lineWidth = 6;
  c2d.strokeRect(5, 5, w - 10, h - 10);
  c2d.textAlign = 'center';
  c2d.textBaseline = 'middle';
  const write = (text: string, y: number, most: number, color: string): void => {
    let size = most;
    do c2d.font = `bold ${size}px monospace`; while (c2d.measureText(text).width > w - 36 && --size > 12);
    c2d.fillStyle = color;
    c2d.fillText(text, w / 2, y, w - 36);
  };
  write(whose, forWhom ? h * 0.36 : h / 2, 46, '#f3e6c8');
  if (forWhom) write(forWhom, h * 0.72, 32, '#ffb454');
}

/** Show what is in a crate, and whose it is; nothing in it and a blank plate for one that
 *  says nothing of itself. */
export function showCrate(item: THREE.Object3D, crate: Pick<Crate, 'label' | 'ore'> | undefined): void {
  item.traverse((part) => {
    const look = part.userData.crateLook as CrateLook | undefined;
    look?.fill(crate?.ore ?? noOre());
    look?.say(crate ? plateWords(crate.label) : ['', '']);
  });
}
