/**
 * 🧵 A spool of yarn, wound up on a cone, as it stands on a KNITTING MACHINE (knitBuild.ts) and a SPINNING MACHINE (spinnerBuild.ts),
 * and as a fox carries it in its paws (spoolView.ts). It looks like its yarn: smooth yarn shines on both sides, flecks are a
 * band of the other colour, and what is fluffy is thicker.
 *
 * (World shows every part of a piece anew in each frame: what is not to be seen is as good as nothing in size.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { yarnLook, type YarnKind } from './yarn';

const NONE = 1e-4;
const TALL = 0.22;
/** How thick it is at a height, 0 at its foot to 1: nearly straight, with a shoulder at the top. */
const thickAt = (t: number): number => (t < 0.72 ? 0.08 - 0.012 * (t / 0.72) : 0.034 + 0.034 * Math.cos((((t - 0.72) / 0.28) * Math.PI) / 2) ** 0.8);
/** Something wound up, so thick at each height: with a groove between one turn and the next. */
export function wound(thick: (t: number) => number, tall: number, turns: number, groove = 0.0016, sides = 18): THREE.BufferGeometry {
  const points = Array.from({ length: turns * 2 + 1 }, (_, i) => new THREE.Vector2(thick(i / (turns * 2)) - (i % 2 ? 0 : groove), (i / (turns * 2) - 0.5) * tall));
  return new THREE.LatheGeometry([new THREE.Vector2(0, -tall / 2), ...points, new THREE.Vector2(0, tall / 2)], sides);
}
/** A strip on that, from one height to another, and all around or part of the way. */
const strip = (from: number, to: number, start = 0, wide = Math.PI * 2): THREE.BufferGeometry => {
  const rows = Math.max(1, Math.ceil((to - from) * 6));
  return new THREE.LatheGeometry(Array.from({ length: rows + 1 }, (_, i) => from + ((to - from) * i) / rows).map((t) => new THREE.Vector2(thickAt(t) + 0.0009, (t - 0.5) * TALL)), Math.max(3, Math.round(wide * 2.9)), start, wide);
};
const WHITE = new THREE.Color(0xffffff);

export interface Cone {
  /** Its middle is at half its height. */
  readonly group: THREE.Group;
  /** Have it be of that yarn, or not be there. `full`: how much of it is on there, 0 to 1. */
  show(kind: YarnKind | null, full?: number): void;
}

/** One of them, out of materials that `m` makes (furniture.ts BuildCtx). */
export function buildCone(m: (color: number, rough: number, metal: number) => THREE.MeshStandardMaterial): Cone {
  const group = new THREE.Group();
  const [yarn, stripe, dark] = [m(0xf3ecdc, 0.95, 0), m(0xffffff, 0.4, 0), m(0x1f2733, 0.65, 0.4)];
  const body = new THREE.Mesh(wound(thickAt, TALL, 9), yarn);
  const shine = new THREE.Mesh(mergeGeometries([0, Math.PI].map((side) => strip(0.04, 0.8, side - 0.62, 0.3))), stripe);
  const flecks = new THREE.Mesh(mergeGeometries([0.12, 0.32, 0.52, 0.72].map((t) => strip(t, t + 0.07))), stripe);
  // The cardboard that it is wound on looks out at both ends.
  const core = new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(0.018, 0.022, 0.045, 10).translate(0, TALL / 2 + 0.02, 0), new THREE.CylinderGeometry(0.03, 0.03, 0.016, 10).translate(0, -TALL / 2 - 0.006, 0)]), dark);
  group.add(body, shine, flecks, core);
  let shown = '';
  return {
    group,
    show(kind, full = 1) {
      const key = `${kind}:${full.toFixed(2)}`;
      if (key === shown) return;
      shown = key;
      group.scale.setScalar(kind ? 1 : NONE);
      if (!kind) return;
      const { color, look, fleck, smooth, fluffy } = yarnLook(kind);
      yarn.color.setHex(color);
      yarn.roughness = look === 'glitters' ? 0.35 : smooth ? 0.5 : 0.95;
      yarn.metalness = look === 'glitters' ? 0.6 : 0;
      yarn.emissive.setHex(look === 'glows' ? color : 0x000000);
      yarn.emissiveIntensity = look === 'glows' ? 0.55 : 0;
      stripe.color.setHex(fleck?.color ?? color);
      if (!fleck) stripe.color.lerp(WHITE, 0.6);
      flecks.scale.setScalar(fleck ? 1 : NONE);
      shine.scale.setScalar(smooth && !fleck ? 1 : NONE);
      const wide = (0.35 + 0.65 * full) * (fluffy ? 1.14 : 1);
      for (const part of [body, shine, flecks]) if (part.scale.x > NONE) part.scale.set(wide, 1, wide);
    },
  };
}

/** One that lies along x on y = 0, so long and so thick, with less to it: for a crate full of them (crateBuild.ts). `yarn` and
 *  `flecks`, the bands of another colour on it, are white, to be tinted, and `core` is the cardboard that looks out of it. */
export function lyingSpool(length: number, thick: number): Record<'yarn' | 'flecks' | 'core', THREE.BufferGeometry> {
  const wide = thick / 2 / 0.081;
  const lies = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => geometry.scale(wide, (length * 0.8) / TALL, wide).rotateZ(-Math.PI / 2).translate(0, thick / 2, 0);
  return {
    yarn: lies(wound(thickAt, TALL, 5, 0.006, 10)),
    flecks: lies(mergeGeometries([0.12, 0.42, 0.7].map((t) => strip(t, t + 0.1)))),
    core: mergeGeometries([new THREE.CylinderGeometry(0.02, 0.02, length, 8), new THREE.CylinderGeometry(thick * 0.42, thick * 0.42, 0.012, 10).translate(0, -length / 2 + 0.012, 0)]).rotateZ(-Math.PI / 2).translate(0, thick / 2, 0),
  };
}

// ── Numbers ──────────────────────────────────────────────────────────────────

/** The digits 1 to 4 as bars, as on an old clock: [x, y, is it upright], a bar being one long. */
const BARS: ReadonlyArray<ReadonlyArray<readonly [x: number, y: number, upright: boolean]>> = [
  [[0.5, 0.5, true], [0.5, -0.5, true]],
  [[0, 1, false], [0.5, 0.5, true], [0, 0, false], [-0.5, -0.5, true], [0, -1, false]],
  [[0, 1, false], [0.5, 0.5, true], [0, 0, false], [0.5, -0.5, true], [0, -1, false]],
  [[-0.5, 0.5, true], [0.5, 0.5, true], [0, 0, false], [0.5, -0.5, true]],
];
/** The number of a place for yarn, so tall, to be read from −z. */
export function digit(no: 0 | 1 | 2 | 3, tall: number): THREE.BufferGeometry {
  const long = tall / 2;
  const thick = tall * 0.13;
  // (A 1 is all at one side: it goes to the middle.)
  const off = no === 0 ? 0.5 : 0;
  return mergeGeometries(BARS[no].map(([x, y, upright]) =>
    new THREE.BoxGeometry(upright ? thick : long * 0.62 + thick, upright ? long + thick : thick, 0.004).translate(-(x - off) * long * 0.62, y * long, 0)));
}
