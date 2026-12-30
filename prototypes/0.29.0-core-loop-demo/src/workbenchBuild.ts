/**
 * 🛠️ The workbench: a steel table with a vise, drawers at one end, building materials on the shelf
 * under it, and its tools on the board behind, with a lamp over them. What somebody makes at it
 * (benchHere.ts) goes up on it: first the pieces that it is cut of, then the machine, small as it is
 * packed, and in the end the sides of its box around that.
 *
 * World says how far that is with showBenches. Local frame (rot 0): the player stands at −z, so their
 * left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { MATERIAL_LOOKS } from './materialShapes';
import type { MakeBuild, MaterialKind, ModuleBuild } from './moduleBuild';

/** The top of the table, m. */
const TOP = 0.92;
/** As good as not there. (World shows every part of a piece anew in each frame.) */
const NONE = 1e-4;
/** Where the work lies on it. */
const AT = { x: -0.02, z: -0.06 } as const;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

const along = (at: number, from: number, to: number): number => Math.min(1, Math.max(0, (at - from) / (to - from)));
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** What is on each bench here: how many of its three steps are done, whether somebody is at it, and what it will be. */
interface OnBench {
  done: number;
  works: boolean;
  makes: string;
}
let now: ReadonlyMap<string, OnBench> = new Map();
export const benchNow = (id: string): OnBench | undefined => now.get(id);

/** What is being made in this room (World). At a bench where more than one thing is, it is the oldest that
 *  somebody works on, or else the oldest. */
export function showBenches(builds: ReadonlyArray<ModuleBuild<MakeBuild>>): void {
  const next = new Map<string, OnBench>();
  for (const { record: { bench, steps, makes }, progress: { step, part, whole }, state } of builds) {
    const works = state === 'working';
    if (!next.has(bench) || (works && !next.get(bench)!.works)) next.set(bench, { done: steps.length === 3 ? step + part : whole * 3, works, makes });
  }
  now = next;
}

export function buildWorkbench({ itemId, m, flat, place, attach }: BuildCtx): void {
  const steel = (): THREE.MeshStandardMaterial => m(0x4a5568, 0.55, 0.5);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2733, 0.65, 0.4);
  const amber = (): THREE.MeshStandardMaterial => m(0xd4a84b, 0.45, 0.45);
  const bright = (): THREE.MeshStandardMaterial => m(0xc3ccd6, 0.35, 0.75);
  const made = (kind: MaterialKind, length: number, height: number, ...at: [x: number, y: number, z: number, ry?: number]): THREE.Mesh =>
    place(MATERIAL_LOOKS[kind].shape(length, height), m(...MATERIAL_LOOKS[kind].skin), ...at);

  // The table: a thick top with an amber edge, on legs, and a shelf under it.
  place(boxes([[1.94, 0.07, 0.84, 0, TOP - 0.035, 0]]), m(0x6d5136, 0.8, 0.05), 0, 0, 0);
  place(boxes([[1.96, 0.05, 0.02, 0, TOP - 0.035, -0.425], ...[-1, 1].map((s): Box => [0.02, 0.05, 0.84, s * 0.975, TOP - 0.035, 0])]), amber(), 0, 0, 0);
  place(boxes([
    ...[-0.9, 0.9].flatMap((x) => [-0.34, 0.34].map((z): Box => [0.08, TOP - 0.07, 0.08, x, (TOP - 0.07) / 2, z])),
    [1.72, 0.04, 0.7, 0, 0.24, 0], [1.72, 0.05, 0.05, 0, TOP - 0.1, 0.34],
  ]), steel(), 0, 0, 0);

  // Drawers at the player's left.
  place(boxes([[0.52, 0.56, 0.68, 0.58, 0.55, 0]]), dark(), 0, 0, 0);
  place(boxes([0, 1, 2].map((i): Box => [0.47, 0.155, 0.02, 0.58, 0.37 + i * 0.18, -0.35])), steel(), 0, 0, 0);
  place(boxes([0, 1, 2].map((i): Box => [0.2, 0.022, 0.03, 0.58, 0.41 + i * 0.18, -0.37])), amber(), 0, 0, 0);

  // On the shelf what it works with.
  for (const [x, z] of [[-0.52, -0.2], [-0.52, 0], [-0.52, 0.2]]) made('beam', 0.62, 0.12, x, 0.26, z);
  for (const [y, z] of [[0.26, -0.18], [0.26, -0.06], [0.355, -0.12]]) made('copper', 0.46, 0.09, 0.06, y, z);
  for (const i of [0, 1, 2]) made('plate', 0.36, 0.05, 0.06, 0.26 + i * 0.052, 0.17, i * 0.04);

  // The board behind, with its tools.
  place(boxes([[1.9, 0.78, 0.03, 0, TOP + 0.41, 0.4]]), m(0x2a3444, 0.7, 0.25), 0, 0, 0);
  place(boxes([[1.94, 0.03, 0.05, 0, TOP + 0.81, 0.4], ...[-1, 1].map((s): Box => [0.03, 0.8, 0.05, s * 0.955, TOP + 0.4, 0.4])]), amber(), 0, 0, 0);
  const wall = 0.372;
  // Three wrenches, a hammer, a saw, and screwdrivers.
  place(mergeGeometries([0, 1, 2].flatMap((i) => {
    const [x, size] = [0.78 - i * 0.12, 1 - i * 0.17];
    return [
      new THREE.BoxGeometry(0.03, 0.3 * size, 0.016).translate(x, TOP + 0.42, wall),
      ...[-1, 1].map((s) => new THREE.TorusGeometry(0.032 * size, 0.012, 6, 14, s > 0 ? Math.PI * 1.5 : Math.PI * 2).rotateZ(s > 0 ? Math.PI * 0.75 : 0).translate(x, TOP + 0.42 + s * 0.17 * size, wall)),
    ];
  })), bright(), 0, 0, 0);
  place(boxes([[0.028, 0.3, 0.024, 0.34, TOP + 0.38, wall], [0.03, 0.13, 0.026, -0.252, TOP + 0.29, wall]]), m(0xb5793c, 0.8, 0), 0, 0, 0);
  place(boxes([[0.13, 0.06, 0.05, 0.34, TOP + 0.54, wall - 0.01], [0.36, 0.09, 0.008, -0.06, TOP + 0.3, wall]]), bright(), 0, 0, 0);
  place(mergeGeometries([0, 1, 2, 3].flatMap((i) => [new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6).translate(-0.46 - i * 0.1, TOP + 0.5, wall)])), bright(), 0, 0, 0);
  place(mergeGeometries([0, 1, 2, 3].map((i) => new THREE.CylinderGeometry(0.02, 0.017, 0.11, 8).translate(-0.46 - i * 0.1, TOP + 0.62, wall))), m(0xe8760a, 0.5, 0.2), 0, 0, 0);
  // A lamp over it all.
  place(boxes([...[-0.7, 0.7].map((x): Box => [0.03, 0.03, 0.4, x, TOP + 0.82, 0.22]), [1.5, 0.045, 0.12, 0, TOP + 0.83, 0.02]]), steel(), 0, 0, 0);
  place(new THREE.BoxGeometry(1.42, 0.012, 0.08), flat(0xfff1cf), 0, TOP + 0.803, 0.02);

  // The vise at the right corner.
  place(boxes([
    [0.13, 0.05, 0.2, -0.78, TOP + 0.025, -0.24], [0.15, 0.1, 0.05, -0.78, TOP + 0.09, -0.2], [0.15, 0.1, 0.05, -0.78, TOP + 0.09, -0.33],
  ]), m(0x2f6f9f, 0.5, 0.45), 0, 0, 0);
  place(mergeGeometries([
    new THREE.CylinderGeometry(0.014, 0.014, 0.17, 8).rotateX(Math.PI / 2).translate(-0.78, TOP + 0.075, -0.4),
    new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6).rotateZ(Math.PI / 2).translate(-0.78, TOP + 0.075, -0.475),
  ]), bright(), 0, 0, 0);

  // ── What is being made ──
  const group = (): THREE.Group => {
    const one = new THREE.Group();
    one.position.set(AT.x, TOP, AT.z);
    attach(one);
    return one;
  };
  const inside = (into: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    into.add(mesh);
    return mesh;
  };
  const is = (thing: THREE.Object3D, t: number): void => { thing.scale.setScalar(Math.max(NONE, t)); };
  const rises = (thing: THREE.Object3D, t: number): void => { thing.scale.set(t > 0 ? 1 : NONE, Math.max(NONE, t), t > 0 ? 1 : NONE); };

  /** The pieces that it is cut of, side by side; they go into the machine one after the other. */
  const piece = (kind: MaterialKind, length: number, height: number, x: number, z: number, turn = 0): THREE.Object3D => {
    const one = group();
    const mesh = inside(one, MATERIAL_LOOKS[kind].shape(length, height), m(...MATERIAL_LOOKS[kind].skin));
    mesh.rotation.y = turn;
    one.position.x += x;
    one.position.z += z;
    return one;
  };
  const pieces = [
    piece('beam', 0.34, 0.07, 0.4, -0.12), piece('beam', 0.34, 0.07, 0.4, 0.0), piece('plate', 0.26, 0.035, 0.4, 0.2),
    piece('copper', 0.26, 0.055, -0.42, 0.1, 0.2), piece('copper', 0.26, 0.055, -0.42, 0.2, 0.05),
  ];

  /** The machine, folded up as it is packed: a base, posts, a housing between them, a pipe and a light. */
  const base = group();
  inside(base, boxes([[0.42, 0.04, 0.34, 0, 0.02, 0]]), dark());
  const posts = group();
  inside(posts, boxes([-1, 1].flatMap((x) => [-1, 1].map((z): Box => [0.03, 0.26, 0.03, x * 0.185, 0.17, z * 0.145]))), bright());
  const housing = group();
  inside(housing, boxes([[0.34, 0.22, 0.26, 0, 0.15, 0], [0.4, 0.025, 0.32, 0, 0.31, 0]]), steel());
  inside(housing, boxes([[0.2, 0.09, 0.01, 0.03, 0.19, -0.135]]), dark());
  const pipe = group();
  inside(pipe, new THREE.TorusGeometry(0.07, 0.016, 8, 18, Math.PI).translate(0, 0.32, 0), m(...MATERIAL_LOOKS.copper.skin));
  const light = group();
  inside(light, new THREE.BoxGeometry(0.03, 0.03, 0.012), flat(0x7be495), -0.12, 0.19, -0.135);

  /** Its box: the floor of a crate and four sides, orange at the corners, that come up around it, and a lid. */
  const sides = group();
  inside(sides, boxes([
    ...[-1, 1].flatMap((s): Box[] => [[0.54, 0.34, 0.02, 0, 0.17, s * 0.21], [0.02, 0.34, 0.42, s * 0.26, 0.17, 0]]),
  ]), m(0xb8bec6, 0.65, 0.35));
  inside(sides, boxes([-1, 1].flatMap((x) => [-1, 1].map((z): Box => [0.05, 0.34, 0.05, x * 0.25, 0.17, z * 0.2]))), m(0xe8760a, 0.5, 0.4));
  const lid = group();
  inside(lid, boxes([[0.57, 0.03, 0.47, 0, 0, 0]]), m(0xe8760a, 0.5, 0.4));

  const spark = place(new THREE.OctahedronGeometry(0.03), flat(0xfff3c4), 0, TOP + 0.1, 0);

  /** `done` of its three steps; null: there is nothing on it. */
  const show = (done: number | null): void => {
    const at = done ?? 0;
    pieces.forEach((one, i) => is(one, done === null ? 0 : smooth(along(at, i * 0.16, i * 0.16 + 0.2)) * (1 - smooth(along(at, 1.15 + i * 0.15, 1.3 + i * 0.15)))));
    is(base, smooth(along(at, 1, 1.15)));
    rises(posts, smooth(along(at, 1.15, 1.4)));
    rises(housing, smooth(along(at, 1.4, 1.75)));
    is(pipe, smooth(along(at, 1.75, 1.9)));
    is(light, at >= 1.9 ? 1 : 0);
    rises(sides, smooth(along(at, 2.1, 2.6)));
    is(lid, at > 2.6 ? 1 : 0);
    lid.position.y = TOP + 0.35 + 0.25 * (1 - smooth(along(at, 2.6, 2.95)));
  };

  /** How far it is shown to be; it goes on evenly from one news of it to the next. */
  let shown: number | null = null;
  let t = 0;
  const anim: PropAnimHandle = {
    update(dt) {
      const at = now.get(itemId);
      const want = at?.done ?? null;
      t += dt;
      if (want !== shown) {
        shown = want === null || shown === null || want < shown || want - shown > 0.6 ? want : shown + (want - shown) * Math.min(1, dt * 2);
        if (want !== null && shown !== null && Math.abs(want - shown) < 1e-4) shown = want;
        show(shown);
      }
      const round = Math.floor(t * 1.3) * 2.1 + t * 0.4;
      spark.scale.setScalar(at?.works && Math.sin(t * 31) + Math.sin(t * 47) > 0.2 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 90)) : NONE);
      spark.position.set(AT.x + Math.sin(round) * 0.2, TOP + 0.05 + 0.26 * along(shown ?? 0, 1, 2), AT.z - 0.16 + Math.cos(round * 1.7) * 0.04);
    },
  };
  show(null);
  anim.update(0);
  spark.userData.propAnim = anim;
}
