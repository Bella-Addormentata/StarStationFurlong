/**
 * ✂️ The SEWING BENCH: a table with a cutting mat, a sewing machine at one end of it, and scissors and a needle that are in the
 * player's hand while they are at work. What lies on the mat is the room's (sewingDoc.ts), for everybody to see
 * (sewingPaint.ts).
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x. (World shows every mesh anew in each frame, so what is not
 * to be seen is in a group that is hidden.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import type { Spot } from './garment';
import { KNIT_H, KNIT_W } from './knit';
import { sewingAt, type OnBench } from './sewingDoc';
import { MAT, PX, looksLike, paintBench, type Live } from './sewingPaint';

/** How high its top is, a stitch on that, and the middle of the mat, m. */
export const TOP = 0.88;
export const STITCH_AT = 0.0168;
export const MAT_AT = { x: -0.34, z: 0, w: MAT.w * STITCH_AT, d: MAT.h * STITCH_AT } as const;

export type Tool = 'scissors' | 'needle';
export interface SewingTop extends PropAnimHandle {
  readonly itemId: string;
  /** Where a ray meets the fabric, in stitches, also beside it; null where it doesn't meet the table's height at all. */
  spotAt(ray: THREE.Ray): Spot | null;
  /** The tool in the player's hand, and where; null for none. `works`: it cuts, or sews. */
  setHand(tool: Tool | null, at?: Spot, works?: boolean): void;
  /** What the player's hand does just now. */
  setLive(live: Live): void;
  /** A place over the table in the room. */
  toWorld(at: { x: number; y: number; z: number }): THREE.Vector3;
}
/** World has it among the things that move. */
export const sewingTopOf = (anim: PropAnimHandle | undefined): SewingTop | null => (anim && 'spotAt' in anim ? anim as SewingTop : null);

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

export function buildSewingBench({ itemId, m, place, attach }: BuildCtx): void {
  const iron = m(0x1f2733, 0.6, 0.5);
  const wood = m(0x9a6b3f, 0.62, 0.04);
  const cream = m(0xd9cfb4, 0.5, 0.15);
  const amber = m(0xd4a84b, 0.45, 0.45);
  const steel = m(0xc3ccd6, 0.32, 0.75);

  // The table: a wooden top on two iron stands, with a treadle between them.
  place(boxes([[1.96, 0.05, 0.96, 0, TOP - 0.028, 0]]), wood, 0, 0, 0);
  place(boxes([
    ...[-0.82, 0.82].flatMap((x): Box[] => [[0.05, 0.8, 0.05, x, 0.43, -0.36], [0.05, 0.8, 0.05, x, 0.43, 0.36], [0.05, 0.05, 0.86, x, 0.03, 0], [0.04, 0.04, 0.68, x, 0.5, 0]]),
    [1.6, 0.04, 0.04, 0, 0.5, 0.3],
  ]), iron, 0, 0, 0);
  place(boxes([[0.42, 0.025, 0.3, 0.55, 0.12, -0.06]]), iron, 0, 0, 0).rotation.x = 0.12;
  place(new THREE.TorusGeometry(0.17, 0.014, 6, 28).rotateY(Math.PI / 2), iron, 0.8, 0.36, 0.1);

  // The sewing machine, over the left end: its bed, its post, its arm with the needle, and a wheel.
  place(boxes([[0.42, 0.045, 0.2, 0.66, TOP + 0.022, 0.12], [0.11, 0.24, 0.13, 0.81, TOP + 0.16, 0.12], [0.38, 0.09, 0.11, 0.66, TOP + 0.27, 0.12], [0.085, 0.13, 0.1, 0.5, TOP + 0.235, 0.12]]), cream, 0, 0, 0);
  place(boxes([[0.385, 0.014, 0.114, 0.66, TOP + 0.262, 0.12], [0.425, 0.01, 0.204, 0.66, TOP + 0.012, 0.12]]), amber, 0, 0, 0);
  place(mergeGeometries([new THREE.CylinderGeometry(0.004, 0.004, 0.1, 6).translate(0.5, TOP + 0.12, 0.12), new THREE.BoxGeometry(0.04, 0.008, 0.05).translate(0.5, TOP + 0.056, 0.12), new THREE.BoxGeometry(0.1, 0.004, 0.12).translate(0.5, TOP + 0.047, 0.12)]), steel, 0, 0, 0);
  place(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 20).rotateZ(Math.PI / 2), iron, 0.885, TOP + 0.26, 0.12);
  // Reels of thread, on it and beside it, and a tin of pins.
  [[0.7, TOP + 0.345, 0.12, 0xbf4b3a], [0.46, TOP + 0.03, -0.3, 0x3f9d6e], [0.54, TOP + 0.03, -0.34, 0xe0a030], [0.62, TOP + 0.03, -0.29, 0x3d63b8]].forEach(([x, y, z, color]) => {
    place(new THREE.CylinderGeometry(0.022, 0.022, 0.045, 12), m(color, 0.85, 0), x, y, z);
    place(mergeGeometries([-0.026, 0.026].map((dy) => new THREE.CylinderGeometry(0.027, 0.027, 0.007, 12).translate(0, dy, 0))), wood, x, y, z);
  });
  place(new THREE.CylinderGeometry(0.05, 0.045, 0.035, 18), amber, 0.78, TOP + 0.016, -0.3);

  // The mat, and all that lies on it.
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [MAT.w * PX, MAT.h * PX];
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const look = m(0xffffff, 0.95, 0);
  look.map = map;
  look.emissive.setHex(0xffffff);
  look.emissiveMap = map;
  look.emissiveIntensity = 0.35;
  // (The right way up for who stands in front of it.)
  const mat = place(new THREE.PlaneGeometry(MAT_AT.w, MAT_AT.d).rotateX(-Math.PI / 2).rotateY(Math.PI), look, MAT_AT.x, TOP + 0.003, MAT_AT.z);

  const [tools, own] = [{} as Record<Tool, THREE.Group>, m(0x2b3240, 0.5, 0.2)];
  const part = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => undefined;
    to.add(mesh);
    return mesh;
  };
  // The scissors lie flat and point to where they go (−z of their own); their tip is where the hand is.
  tools.scissors = new THREE.Group();
  const blades = ([-1, 1] as const).map((side) => {
    const half = new THREE.Group();
    half.position.set(0, 0.006 + side * 0.002, 0.1);
    part(half, new THREE.BoxGeometry(0.012, 0.003, 0.11).translate(side * 0.004, 0, -0.05), steel);
    part(half, mergeGeometries([new THREE.BoxGeometry(0.01, 0.006, 0.06).translate(-side * 0.008, 0, 0.03), new THREE.TorusGeometry(0.021, 0.006, 6, 16).rotateX(Math.PI / 2).translate(-side * 0.019, 0, 0.078)]), own);
    tools.scissors.add(half);
    return half;
  });
  part(tools.scissors, new THREE.CylinderGeometry(0.006, 0.006, 0.009, 10).translate(0, 0.007, 0.1), amber);
  // The needle leans to the player's right hand, its point where that is.
  tools.needle = new THREE.Group();
  part(tools.needle, mergeGeometries([new THREE.CylinderGeometry(0.0032, 0.0007, 0.12, 8).translate(0, 0.06, 0), new THREE.TorusGeometry(0.006, 0.002, 6, 12).translate(0, 0.126, 0)]).rotateX(-0.7).rotateZ(0.5), steel);
  for (const tool of Object.values(tools)) {
    tool.visible = false;
    tool.position.set(MAT_AT.x, TOP, MAT_AT.z);
    attach(tool);
  }

  const here = ([x, y]: Spot): [number, number] => [MAT_AT.x - (x - KNIT_W / 2) * STITCH_AT, MAT_AT.z - (y - KNIT_H / 2) * STITCH_AT];
  const [plane, normal, spot] = [new THREE.Plane(), new THREE.Vector3(), new THREE.Vector3()];
  let live: Live = null;
  let shown: string | null = null;
  let heading = 0;
  let snips = 0;
  let from: [number, number] | null = null;

  const handle: SewingTop = {
    itemId,
    spotAt(ray) {
      if (!mat.parent) return null;
      mat.updateWorldMatrix(true, false);
      plane.setFromNormalAndCoplanarPoint(normal.set(0, 1, 0).transformDirection(mat.matrixWorld), spot.setFromMatrixPosition(mat.matrixWorld));
      if (!ray.intersectPlane(plane, spot)) return null;
      const { x, z } = mat.parent.worldToLocal(spot);
      return [KNIT_W / 2 - (x - MAT_AT.x) / STITCH_AT, KNIT_H / 2 - (z - MAT_AT.z) / STITCH_AT];
    },
    setHand(tool, at, works = false) {
      for (const [name, group] of Object.entries(tools)) group.visible = name === tool && at !== undefined;
      if (!tool || !at) {
        from = null;
        return;
      }
      const [x, z] = here(at);
      tools[tool].position.set(x, TOP + (works ? 0.004 : 0.016), z);
      if (tool !== 'scissors') return;
      const far = from ? Math.hypot(x - from[0], z - from[1]) : 0;
      if (from && far > 0.004) {
        // They turn the short way to where they go.
        const to = Math.atan2(from[0] - x, from[1] - z);
        heading += Math.atan2(Math.sin(to - heading), Math.cos(to - heading)) * Math.min(1, far * 22);
        snips += works ? far : 0;
      }
      if (!from || far > 0.004) from = [x, z];
      tools.scissors.rotation.y = heading;
      const open = works ? 0.1 + 0.16 * Math.abs(Math.sin(snips * 60)) : 0.12;
      blades.forEach((half, i) => { half.rotation.y = (i === 0 ? 1 : -1) * open; });
    },
    setLive(to) {
      live = to;
      shown = null;
    },
    toWorld({ x, y, z }) {
      mat.updateWorldMatrix(true, false);
      return mat.parent!.localToWorld(new THREE.Vector3(x, y, z));
    },
    update() {
      const on: OnBench | null = sewingAt(itemId);
      const is = looksLike(on);
      if (is === shown || !ctx) return;
      shown = is;
      paintBench(ctx, on, live);
      map.needsUpdate = true;
    },
  };
  handle.update(0);
  mat.userData.propAnim = handle;
}
