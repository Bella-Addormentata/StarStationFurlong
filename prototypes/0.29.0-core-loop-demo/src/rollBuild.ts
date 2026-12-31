/**
 * 🧶 Rolls of fabric to be seen: piled up on the floor and in racks (crateBuild.ts), each with its own knit all around it, one in
 * a fox's paws (heldView.ts), and plainer ones in a crate full of things.
 *
 * All that is on one another is a single mesh with a single picture, on which each of them has its own part. A crate has that made
 * only once it is a pile, so most of them never do.
 *
 * Pinned by rollBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unpackStitches } from './knit';
import { looksOf, paintFabric } from './knitPaint';
import { cssOf } from './yarn';
import type { RollKind } from './rollKinds';
import { colorsOf, knitOn } from './rolls';

/** How long and how thick one is, m. */
export const ROLL = { long: 0.8, thick: 0.19 } as const;
const SIDES = 20;

/** The part of the picture that one has: its fabric, and what there is to see at its ends. */
const CELL = { w: 200, h: 256, fabric: { w: 200, h: 150 }, end: { x: 53, y: 204, r: 50 } } as const;
const ACROSS = 5;

/** What lies where in a pile: four at the bottom, and always one fewer above. */
const STEP = ROLL.thick + 0.004;
const PILED: ReadonlyArray<readonly [y: number, z: number]> = [4, 3, 2, 1].flatMap((many, row) => (
  Array.from({ length: many }, (_, i) => [ROLL.thick / 2 + row * STEP * Math.sin(Math.PI / 3), (i - (many - 1) / 2) * STEP] as const)));
export const MOST_PILED = PILED.length;

/** A roll that lies along x, around the origin. */
function lying(cell: number, across: number, down: number): THREE.BufferGeometry {
  const roll = new THREE.CylinderGeometry(ROLL.thick / 2, ROLL.thick / 2, ROLL.long, SIDES);
  const { position, uv } = roll.attributes;
  // (Everything that isn't around it is one of its ends.)
  const around = (SIDES + 1) * 2;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = [uv.getX(i), uv.getY(i)];
    const [x, y] = i < around ? [1 + v * (CELL.fabric.w - 2), 1 + u * (CELL.fabric.h - 2)]
      : [CELL.end.x + (position.getX(i) / (ROLL.thick / 2)) * (CELL.end.r - 2), CELL.end.y + (position.getZ(i) / (ROLL.thick / 2)) * (CELL.end.r - 2)];
    uv.setXY(i, ((cell % across) * CELL.w + x) / (across * CELL.w), 1 - (Math.floor(cell / across) * CELL.h + y) / (down * CELL.h));
  }
  // (Each of them lies another way round.)
  return roll.rotateY(cell * 2.3).rotateZ(-Math.PI / 2);
}

/** The parts of the picture that were painted before, by what is on them. */
const cells = new Map<RollKind, HTMLCanvasElement>();
function cellOf(kind: RollKind): HTMLCanvasElement {
  const had = cells.get(kind);
  if (had) return had;
  const [cell, knit] = [document.createElement('canvas'), knitOn(kind)];
  [cell.width, cell.height] = [CELL.w, CELL.h];
  const c2d = cell.getContext('2d')!;
  const [main, ...others] = colorsOf(kind).map(cssOf);
  c2d.fillStyle = main;
  c2d.fillRect(0, 0, CELL.w, CELL.h);
  const all = knit && unpackStitches(knit.stitches);
  if (all) {
    const fabric = document.createElement('canvas');
    paintFabric(fabric, all, looksOf(knit));
    c2d.drawImage(fabric, 0, 0, CELL.fabric.w, CELL.fabric.h);
  }
  // The ends: one turn over the other, down to the cardboard that it is rolled up on.
  const { x, y, r } = CELL.end;
  const disc = (radius: number, fill: string): void => {
    c2d.fillStyle = fill;
    c2d.beginPath();
    c2d.arc(x, y, radius, 0, 2 * Math.PI);
    c2d.fill();
  };
  c2d.strokeStyle = 'rgba(10,8,6,0.5)';
  c2d.lineWidth = 2.2;
  for (let out = r - 3; out > 17; out -= 6) {
    c2d.beginPath();
    c2d.arc(x, y, out, 0, 2 * Math.PI);
    c2d.stroke();
    if (others.length === 0) continue;
    c2d.fillStyle = others[Math.round(out / 6) % others.length];
    c2d.fillRect(x + Math.cos(out) * (out - 3) - 2, y + Math.sin(out) * (out - 3) - 2, 4, 4);
  }
  disc(16, '#b99b6b');
  disc(12, '#2c2118');
  // (One that nobody knows yet is painted again.)
  if (knit) {
    if (cells.size > 60) cells.clear();
    cells.set(kind, cell);
  }
  return cell;
}

export interface Rolls {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Have these be there, as many as there can be. */
  show(kinds: readonly RollKind[]): void;
}

/** Up to `most` rolls, out of a material that `m` makes (furniture.ts BuildCtx): as they lie in a pile, whose foot is at the origin, or one
 *  alone around that. */
export function buildRolls(m: (color: number, rough: number, metal: number) => THREE.MeshStandardMaterial, most = MOST_PILED): Rolls {
  const [across, down] = [Math.min(ACROSS, most), Math.ceil(most / ACROSS)];
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(new THREE.BoxGeometry(1, 1, 1), m(0xffffff, 0.95, 0));
  mesh.scale.setScalar(1e-4);
  let picture: { canvas: HTMLCanvasElement; map: THREE.CanvasTexture } | null = null;
  let shown = '';
  /** Has it been made what it is? */
  const made = (): NonNullable<typeof picture> => {
    if (picture) return picture;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [across * CELL.w, down * CELL.h];
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const { material } = mesh;
    // (They lie in the shade of a rack, most often.)
    [material.map, material.emissiveMap, material.emissiveIntensity] = [map, map, 0.16];
    material.emissive.setHex(0xffffff);
    material.needsUpdate = true;
    mesh.geometry.dispose();
    mesh.geometry = mergeGeometries(Array.from({ length: most }, (_, i) => {
      const [y, z] = most === 1 ? [0, 0] : PILED[i];
      return lying(i, across, down).translate(0, y, z);
    }));
    return (picture = { canvas, map });
  };
  return {
    mesh,
    show(kinds) {
      const all = kinds.slice(0, most);
      const says = all.map((kind) => `${kind}${knitOn(kind) ? '' : '?'}`).join();
      if (says === shown) return;
      shown = says;
      mesh.scale.setScalar(all.length > 0 ? 1 : 1e-4);
      if (all.length === 0) return;
      const { canvas, map } = made();
      const c2d = canvas.getContext('2d')!;
      for (const [i, kind] of all.entries()) c2d.drawImage(cellOf(kind), (i % across) * CELL.w, Math.floor(i / across) * CELL.h);
      map.needsUpdate = true;
      mesh.geometry.setDrawRange(0, (mesh.geometry.index!.count / most) * all.length);
      // (Those at the bottom lie in the middle, however few they are.)
      mesh.position.z = most === 1 ? 0 : (Math.max(0, 4 - all.length) / 2) * STEP;
    },
  };
}

/** One that lies along x on y = 0, so long and so thick, for a crate full of them (crateBuild.ts): `cloth` and `bands`, those of
 *  another colour on it, are white, to be tinted, and `core` is the cardboard that looks out of it. */
export function lyingRoll(length: number, thick: number): Record<'cloth' | 'bands' | 'core', THREE.BufferGeometry> {
  const lies = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts).rotateZ(-Math.PI / 2).translate(0, thick / 2, 0);
  const r = thick / 2;
  return {
    cloth: lies([new THREE.CylinderGeometry(r, r, length, 12)]),
    bands: lies([-0.34, -0.12, 0.12, 0.34].map((at) => new THREE.CylinderGeometry(r + 0.0012, r + 0.0012, length * 0.07, 12, 1, true).translate(0, at * length, 0))),
    core: lies([new THREE.CylinderGeometry(r * 0.32, r * 0.32, length + 0.006, 8)]),
  };
}
