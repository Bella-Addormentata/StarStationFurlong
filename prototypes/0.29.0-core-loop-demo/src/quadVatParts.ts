/**
 * 🧬 What the quad vat is made of, but for what moves: a long low skid, a riveted gantry over its
 * four tanks with copper pipes in the trough on top, a control cabinet at one end and a machine with
 * gas bottles at the other. After Dorkmo's picture of it (2027-01-01).
 *
 * The parts come in the four steps in which robots build it (moduleSize.ts QUAD_VAT_STEPS), and each
 * step in pieces, in the order in which they go up. The finished vat (quadVatBuild.ts) is all of them as
 * two meshes; the place where it is built shows them one by one.
 *
 * Local frame (rot 0): the tanks stand in a row along x, with the cabinet at −x, and their doors are
 * at +z, as is all that one works with. Nothing stands in the way of a clone that walks out
 * (quadVat.test.ts holds the front against vatGauge.ts's hourglass).
 */

import * as THREE from 'three';
import { steadyRandom } from './cloneLight';
import type { Painted } from './paintedParts';
import { VAT_DOOR_ARC, VAT_GLASS_BASE_Y, VAT_GLASS_H, VAT_PAD_Y, VAT_PLINTH_R } from './vatGauge';
import { QUAD_TANKS_AT } from './vatSpots';

export const QUAD_COLOR = {
  steel: 0x8f9299, edge: 0x7a7e87, dark: 0x4d535e, black: 0x1f232a, rust: 0x8b6650, rustDeep: 0x75563f,
  copper: 0xbd6b3c, brass: 0xc29a45, cream: 0xd9d2bf, yellow: 0xd9a62e, red: 0xc2352b, white: 0xe2e0d8,
} as const;
const C = QUAD_COLOR;

const GLASS_TOP = VAT_GLASS_BASE_Y + VAT_GLASS_H;
/** Where the frames of the gantry are, along x. */
const FRAMES = [-3.98, -2, 0, 2, 3.98] as const;
/** The gantry's outline over the tanks, as (z, y): up the front, over the slope, and the flat top. */
const EAVE = { z: 0.87, y: 2.95 } as const;
const CREST = { z: 0.5, y: 3.6 } as const;
const SLOPE = Math.hypot(EAVE.z - CREST.z, CREST.y - EAVE.y);
const LEAN = Math.atan2(EAVE.z - CREST.z, CREST.y - EAVE.y);
const TROUGH = { half: 0.3, floor: 3.36 } as const;

type XY = readonly [number, number];

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): Painted =>
  [new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), color];

/** A flat plate with this outline, `deep` metres thick, its back at z = 0. */
function slab(outline: readonly XY[], deep: number, hole?: readonly XY[]): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  if (hole) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: false });
}

/** Something drawn flat, laid onto the front slope of the gantry: x along it, y up it from the eave. */
const onSlope = (shape: THREE.BufferGeometry, x: number, out = 0): THREE.BufferGeometry =>
  shape.translate(x, 0, out).rotateX(-LEAN).translate(0, EAVE.y, EAVE.z);

/** A pipe through these points, with a ball in each bend. */
export function pipe(points: ReadonlyArray<readonly [number, number, number]>, r: number, color: number): Painted[] {
  const at = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const up = new THREE.Vector3(0, 1, 0);
  const runs = at.slice(1).map((to, i): Painted => {
    const way = to.clone().sub(at[i]);
    const run = new THREE.CylinderGeometry(r, r, way.length(), 10).toNonIndexed();
    return [run.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way.clone().normalize())).translate(...at[i].clone().add(to).multiplyScalar(0.5).toArray()), color];
  });
  return [...runs, ...at.slice(1, -1).map((p): Painted => [new THREE.SphereGeometry(r * 1.02, 10, 7).toNonIndexed().translate(p.x, p.y, p.z), color])];
}

/** A round thing standing on `y`. */
const drum = (r: number, high: number, x: number, y: number, z: number, color: number, sides = 28, top = r): Painted =>
  [new THREE.CylinderGeometry(top, r, high, sides).toNonIndexed().translate(x, y + high / 2, z), color];
/** …and one that faces the front. */
const disc = (r: number, deep: number, x: number, y: number, z: number, color: number, sides = 20): Painted =>
  [new THREE.CylinderGeometry(r, r, deep, sides).rotateX(Math.PI / 2).toNonIndexed().translate(x, y, z), color];

const rivet = (): THREE.BufferGeometry => new THREE.CylinderGeometry(0.011, 0.016, 0.014, 6).rotateX(Math.PI / 2).toNonIndexed();
/** Rivets on the upright front at z. */
const rivets = (at: readonly XY[], z: number, color: number = C.edge): Painted[] => at.map(([x, y]) => [rivet().translate(x, y, z + 0.005), color]);
/** …and on the slope. */
const slopeRivets = (at: readonly XY[], out: number): Painted[] => at.map(([x, up]) => [onSlope(rivet().translate(0, up, 0), x, out + 0.005), C.edge]);

let random = steadyRandom(4);
const between = (from: number, to: number): number => from + random() * (to - from);

/** A patch of rust that ran down a little: flat, about `size` wide. */
function rustPatch(size: number): THREE.BufferGeometry {
  const [a, b, c] = [between(0, 6), between(0, 6), between(0.9, 1.7)];
  const outline = Array.from({ length: 20 }, (_, i) => {
    const turn = (i / 20) * Math.PI * 2;
    const r = size * (0.42 + 0.1 * Math.sin(2 * turn + a) + 0.08 * Math.sin(5 * turn + b) + 0.03 * Math.sin(9 * turn + a));
    return new THREE.Vector2(Math.cos(turn) * r, Math.sin(turn) * r * (Math.sin(turn) < 0 ? c : 0.8));
  });
  return new THREE.ShapeGeometry(new THREE.Shape(outline)).toNonIndexed();
}
const rustColor = (): number => (random() < 0.6 ? C.rust : C.rustDeep);
const rustOn = (n: number, [x0, x1]: XY, [y0, y1]: XY, z: number, size = 0.1): Painted[] =>
  Array.from({ length: n }, () => [rustPatch(size * between(0.5, 1.3)).translate(between(x0, x1), between(y0, y1), z + 0.004), rustColor()]);
const rustOnSlope = (n: number, [x0, x1]: XY, [v0, v1]: XY, out: number): Painted[] =>
  Array.from({ length: n }, () => [onSlope(rustPatch(0.16 * between(0.5, 1.2)).translate(0, between(v0, v1), 0), between(x0, x1), out + 0.004), rustColor()]);

/** Yellow and black, aslant, as (w, h) with its middle at 0. */
function hazard(w: number, h: number): Painted[] {
  const n = Math.max(2, Math.round(w / h) + 1);
  const wide = w / n;
  const clip = (v: number): number => Math.min(w / 2, Math.max(-w / 2, v));
  const bands = Array.from({ length: n + 1 }, (_, i): Painted | null => {
    const x = -w / 2 + (i - 0.5) * wide;
    const outline = [[x - wide * 0.25, -h / 2], [x + wide * 0.25, -h / 2], [x + wide * 0.75, h / 2], [x + wide * 0.25, h / 2]].map(([px, py]): XY => [clip(px), py]);
    if (new Set(outline.map(([px]) => px)).size < 2) return null;
    return [new THREE.ShapeGeometry(new THREE.Shape(outline.map(([px, py]) => new THREE.Vector2(px, py)))).toNonIndexed().translate(0, 0, 0.007), C.black];
  });
  return [[new THREE.BoxGeometry(w, h, 0.008).toNonIndexed(), C.yellow], ...bands.filter((band) => band !== null)];
}
const moved = (parts: readonly Painted[], by: (shape: THREE.BufferGeometry) => THREE.BufferGeometry): Painted[] => parts.map(([shape, color]) => [by(shape), color]);
/** One side of the gantry turned round to be the other one: what was at −x is at x there. */
const behind = (parts: readonly Painted[]): Painted[] => moved(parts, (shape) => shape.rotateY(Math.PI));

/** Part of a ring round a tank, from the one edge of its door round the back to the other. */
function collar(inner: number, outer: number, high: number): THREE.BufferGeometry {
  const [from, to] = [VAT_DOOR_ARC / 2 + 0.1 - Math.PI / 2, 1.5 * Math.PI - VAT_DOOR_ARC / 2 - 0.1];
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, from, to, false);
  shape.absarc(0, 0, inner, to, from, true);
  return new THREE.ExtrudeGeometry(shape, { depth: high, bevelEnabled: false, curveSegments: 28 }).rotateX(-Math.PI / 2);
}

// ── Beams: the skid, and the posts and hoops of the gantry ───────────────────

function skid(): Painted[] {
  const rails = [-1, 1].flatMap((s): Painted[] => [
    box(9.9, 0.022, 0.13, 0, 0.011, s * 0.855, C.dark), box(9.9, 0.06, 0.05, 0, 0.052, s * 0.855, C.black), box(9.9, 0.016, 0.13, 0, 0.09, s * 0.855, C.edge),
  ]);
  const ends = [-1, 1].map((s) => box(0.12, 0.095, 1.7, s * 4.89, 0.048, 0, C.dark));
  // (Away from the doors: nobody trips over them.)
  const feet = (): Painted[] => [-4.6, -3.95, -2, 0, 2, 3.95, 4.6].flatMap((x): Painted[] => [
    box(0.3, 0.02, 0.17, x, 0.01, 0.91, C.dark), disc(0.018, 0.02, x - 0.11, 0.03, 0.965, C.edge, 6), disc(0.018, 0.02, x + 0.11, 0.03, 0.965, C.edge, 6),
    ...[-0.055, 0.055].map((dx): Painted => [slab([[0, 0], [0.085, 0], [0, 0.085]], 0.014).rotateY(-Math.PI / 2).translate(x + dx, 0.015, 0.912), C.dark]),
  ]);
  return [box(9.8, 0.03, 1.66, 0, 0.065, 0, C.black), ...rails, ...ends, ...feet(), ...behind(feet())];
}

const isEnd = (x: number): boolean => Math.abs(x) > 3;

/** A post with its foot, at the front. */
function post(x: number): Painted[] {
  const wide = isEnd(x) ? 0.28 : 0.2;
  const foot: XY[] = [[-0.26, 0.1], [0.26, 0.1], [0.26, 0.26], [0.13, 0.7], [-0.13, 0.7], [-0.26, 0.26]];
  // (Those at the ends have no tank beyond them, but the cabinet and the machine close by.)
  const stands: Painted = isEnd(x)
    ? box(wide + 0.06, 0.62, 0.1, x, 0.41, 0.86, C.edge)
    : [slab(foot, 0.11, [[-0.05, 0.2], [0.05, 0.2], [0.05, 0.5], [-0.05, 0.5]]).translate(x, 0, 0.8), C.edge];
  return [
    box(wide, 2.5, 0.09, x, 1.35, 0.845, C.steel), box(wide * 0.3, 1.5, 0.012, x, 1.5, 0.892, C.edge), stands,
    ...rivets(isEnd(x) ? [[x - 0.12, 0.16], [x + 0.12, 0.16], [x - 0.12, 0.66], [x + 0.12, 0.66]] : [[x - 0.2, 0.15], [x + 0.2, 0.15], [x - 0.2, 0.27], [x + 0.2, 0.27], [x - 0.09, 0.64], [x + 0.09, 0.64]], 0.91, C.steel),
    ...rivets([0.85, 1.25, 1.65, 2.05].flatMap((y): XY[] => [[x - wide * 0.38, y], [x + wide * 0.38, y]]), 0.89),
    ...rustOn(isEnd(x) ? 5 : 3, [x - wide * 0.3, x + wide * 0.3], [0.8, 2.2], 0.9, 0.07), ...rustOn(2, [x - 0.1, x + 0.1], [0.14, 0.3], 0.912, 0.07),
  ];
}

/** The signs on the posts at the ends. */
const warning = (x: number): Painted[] => [
  [new THREE.ShapeGeometry(new THREE.Shape([[-0.075, 0], [0.075, 0], [0, 0.13]].map(([a, b]) => new THREE.Vector2(a, b)))).toNonIndexed().translate(x, 1.02, 0.905), C.yellow],
  box(0.012, 0.055, 0.004, x, 1.07, 0.906, C.black), box(0.14, 0.1, 0.004, x, 0.93, 0.902, C.white), ...[0, 1, 2].map((i) => box(0.1, 0.01, 0.004, x, 0.955 - i * 0.026, 0.905, C.dark)),
];
const danger = (x: number): Painted[] => moved(hazard(0.24, 0.24), (shape) => shape.translate(x, 0.38, 0.918));

const frame = (x: number): Painted[] => [...post(x), ...behind(post(-x)), ...(isEnd(x) ? (x > 0 ? danger(x) : warning(x)) : [])];

/** A strap over the whole gantry, from one side to the other. */
function hoop(x: number): Painted[] {
  const wide = isEnd(x) ? 0.36 : 0.3;
  const at = (out: number, low: number): XY[] => {
    const [e, c] = [EAVE.z + out, CREST.z + out * 0.55];
    return [[e, low], [e, EAVE.y + out * 0.3], [c, CREST.y + out], [-c, CREST.y + out], [-e, EAVE.y + out * 0.3], [-e, low]];
  };
  const low = isEnd(x) ? 2.35 : 2.62;
  const ring = slab([...at(0.055, low), ...at(0, low).reverse()], wide).rotateY(Math.PI / 2).translate(x - wide / 2, 0, 0);
  const [near, far] = [x - wide * 0.36, x + wide * 0.36];
  const bolts = (by: number): Painted[] => [-0.36, 0.36].flatMap((side) => [
    ...rivets([low + 0.06, low + 0.2, EAVE.y - 0.03].map((y): XY => [by + wide * side, y]), EAVE.z + 0.055),
    ...slopeRivets([0.12, 0.36, 0.62].map((v): XY => [by + wide * side, v]), 0.05),
  ]);
  const top = [-0.38, 0, 0.38].flatMap((z) => [near, far].map((at): Painted => [new THREE.CylinderGeometry(0.011, 0.016, 0.014, 6).toNonIndexed().translate(at, CREST.y + 0.06, z), C.edge]));
  const rust = [...rustOnSlope(2, [near, far], [0.1, 0.6], 0.055), ...rustOn(1, [near, far], [low + 0.05, EAVE.y - 0.05], EAVE.z + 0.056, 0.08)];
  return [[ring, C.steel], ...bolts(x), ...behind(bolts(-x)), ...top, ...rust];
}

// ── Plates: what the tanks stand in, and the sides of the gantry ─────────────

/** The foot and the cap of a tank, and the rods between them. */
function tankEnds(x: number): Painted[] {
  const rods = [1.38, 2.3, -2.3, -1.38].map((turn) => [x + Math.sin(turn) * 0.9, Math.cos(turn) * 0.9] as const);
  return [
    drum(VAT_PLINTH_R, VAT_PAD_Y - 0.01, x, 0, 0, C.dark, 36, VAT_PLINTH_R - 0.02),
    drum(0.77, 0.03, x, VAT_PAD_Y - 0.03, 0, C.black, 32),
    [collar(0.865, 0.965, 0.24).translate(x, VAT_PAD_Y, 0), C.dark], [collar(0.86, 0.985, 0.03).translate(x, VAT_PAD_Y + 0.24, 0), C.edge],
    drum(0.835, 0.05, x, GLASS_TOP - 0.02, 0, C.edge, 36), drum(0.82, 0.17, x, GLASS_TOP + 0.03, 0, C.dark, 36), drum(0.66, 0.1, x, GLASS_TOP + 0.2, 0, C.edge, 30), drum(0.34, 0.12, x, GLASS_TOP + 0.3, 0, C.dark, 20),
    ...Array.from({ length: 12 }, (_, i) => drum(0.022, 0.025, x + Math.sin((i / 6) * Math.PI) * 0.74, GLASS_TOP + 0.2, Math.cos((i / 6) * Math.PI) * 0.74, C.steel, 6)),
    ...rods.flatMap(([rx, rz]) => [drum(0.018, GLASS_TOP - 0.2, rx, 0.3, rz, C.edge, 8), drum(0.034, 0.08, rx, 0.34, rz, C.dark, 10), drum(0.034, 0.1, rx, GLASS_TOP - 0.04, rz, C.dark, 10)]),
  ];
}

/** The front of the gantry over a tank. `open`: cut out over it, so that its cap is seen. */
function over(x: number, open: boolean): Painted[] {
  const t = 0.035;
  const half: XY[] = [[-1, 2.2], [-0.9, 2.2], [-0.69, 2.6]];
  const other = (side: readonly XY[]): XY[] => side.map(([a, b]): XY => [-a, b]).reverse();
  const upright = open
    ? [[...half, [-0.66, EAVE.y] as XY, [-1, EAVE.y] as XY], other([...half, [-0.66, EAVE.y], [-1, EAVE.y]])]
    : [[...half, [-0.52, 2.86] as XY, ...other([...half, [-0.52, 2.86]]), [1, EAVE.y] as XY, [-1, EAVE.y] as XY]];
  const notch: XY[] = open ? [[-0.66, 0], [-0.66, 0.24], [-0.5, 0.42], [0.5, 0.42], [0.66, 0.24], [0.66, 0]] : [];
  return [
    ...upright.map((outline): Painted => [slab(outline, t).translate(x, 0, EAVE.z - t), C.steel]),
    [onSlope(slab([[-1, 0], ...notch, [1, 0], [1, SLOPE], [-1, SLOPE]], t), x, -t), C.steel],
    ...rivets([[-0.93, 2.32], [0.93, 2.32], [-0.78, 2.62], [0.78, 2.62], ...(open ? [] : ([[-0.45, 2.9], [0, 2.9], [0.45, 2.9]] as XY[]))].map(([a, b]): XY => [x + a, b]), EAVE.z),
    ...slopeRivets([-0.8, -0.27, 0.27, 0.8].map((a): XY => [x + a, SLOPE - 0.07]), 0),
    ...(open ? slopeRivets(([[-0.74, 0.1], [0.74, 0.1], [-0.55, 0.48], [0.55, 0.48]] as XY[]).map(([a, b]): XY => [x + a, b]), 0) : []),
    ...rustOnSlope(open ? 5 : 7, [x - 0.75, x + 0.75], [open ? 0.52 : 0.12, 0.7], 0), ...rustOn(3, [x - 0.95, x - 0.8], [2.3, 2.85], EAVE.z, 0.08), ...rustOn(3, [x + 0.8, x + 0.95], [2.3, 2.85], EAVE.z, 0.08),
    // The flat of the top beside the trough, and the wall of that.
    box(2, t, CREST.z - TROUGH.half + 0.02, x, CREST.y - t / 2, (CREST.z + TROUGH.half) / 2, C.steel), box(2, CREST.y - TROUGH.floor, 0.02, x, (CREST.y + TROUGH.floor) / 2, TROUGH.half, C.dark),
  ];
}

/** …with its back, which is never open, the floor of the trough, and what is `drawn` on its slope. */
const bay = (x: number, open: boolean, drawn: readonly Painted[] = []): Painted[] =>
  [...over(x, open), ...behind(over(-x, false)), box(2, 0.02, 2 * TROUGH.half, x, TROUGH.floor, 0, C.black), ...moved(drawn, (shape) => onSlope(shape, x))];

/** What closes the gantry at either end. */
function bulkhead(way: -1 | 1): Painted[] {
  const x = way * 3.93;
  const outline: XY[] = [[-0.8, 0.1], [0.8, 0.1], [0.8, EAVE.y - 0.03], [CREST.z - 0.03, CREST.y - 0.04], [-CREST.z + 0.03, CREST.y - 0.04], [-0.8, EAVE.y - 0.03]];
  return [
    [slab(outline, 0.05).rotateY(Math.PI / 2).translate(x - 0.025, 0, 0), C.black],
    ...Array.from({ length: 9 }, (_, i) => box(0.02, 0.9, 0.06, x + way * 0.032, 3, -0.6 + i * 0.15, C.dark)),
  ];
}

// ── Copper ───────────────────────────────────────────────────────────────────

const tee = (x: number, y: number, z: number): Painted[] => [
  [new THREE.CylinderGeometry(0.075, 0.075, 0.2, 12).rotateZ(Math.PI / 2).toNonIndexed().translate(x, y, z), C.brass],
  ...[-0.11, 0.11].map((dx): Painted => [new THREE.CylinderGeometry(0.09, 0.09, 0.035, 8).rotateZ(Math.PI / 2).toNonIndexed().translate(x + dx, y, z), C.brass]),
];

function overTank(x: number, open: boolean): Painted[] {
  const y = 3.5;
  const joints = [-0.62, 0.62].flatMap((dx) => [0.12, -0.12].map((z): Painted => [new THREE.CylinderGeometry(0.066, 0.066, 0.07, 8).rotateZ(Math.PI / 2).toNonIndexed().translate(x + dx, y, z), C.brass]));
  const across: Painted[] = open ? [
    ...pipe([[x - 0.8, 3.06, 0.79], [x + 0.8, 3.06, 0.79]], 0.045, C.copper),
    ...[-0.5, 0.46].map((dx): Painted => [new THREE.CylinderGeometry(0.062, 0.062, 0.07, 10).rotateZ(Math.PI / 2).toNonIndexed().translate(x + dx, 3.06, 0.79), C.brass]),
  ] : [];
  return [
    ...pipe([[x - 1, y, 0.12], [x + 1, y, 0.12]], 0.046, C.copper), ...pipe([[x - 1, y, -0.12], [x + 1, y, -0.12]], 0.046, C.copper),
    ...tee(x + 0.1, y, 0.12), ...pipe([[x + 0.1, y, 0.12], [x + 0.1, y, 0], [x + 0.1, 3.05, 0]], 0.05, C.copper), ...joints, ...across,
  ];
}

/** A short one beside each foot, from the frame down into the skid. */
const elbows = (x: number): Painted[] => [
  ...pipe([[x + 0.19, 0.36, 0.84], [x + 0.19, 0.36, 0.945], [x + 0.19, 0.1, 0.945]], 0.026, C.copper), disc(0.045, 0.02, x + 0.19, 0.36, 0.905, C.brass, 8),
];

/** And on the last post, and from there to the machine's bottles. */
const atTheEnd = (): Painted[] => [
  ...pipe([[4.02, 2.15, 0.86], [4.02, 2.15, 0.945], [4.02, 1.2, 0.945], [4.02, 1.2, 0.86]], 0.03, C.copper), disc(0.045, 0.05, 4.02, 1.7, 0.945, C.brass, 8),
  ...pipe([[3.9, 2.92, 0.1], [4.4, 2.92, 0.1], [4.4, 2.34, 0.1]], 0.032, C.copper), ...pipe([[4.4, 2.34, 0.1], [4.72, 2.34, -0.2]], 0.026, C.copper),
  ...pipe([[3.95, 0.55, 0.5], [4.16, 0.55, 0.5]], 0.07, C.copper),
];

/** At the cabinet: into the gantry out of its top, and down its side. */
const atTheCabinet = (): Painted[] => [
  ...[-0.02, -0.22].flatMap((z) => pipe([[-4.45, 2.5, z], [-4.43, 2.86, z], [-4.3, 3.04, z], [-3.94, 3.08, z]], 0.03, C.copper)),
  ...pipe([[-4.84, 1.95, 0.05], [-4.95, 1.95, 0.05], [-4.95, 0.75, 0.05], [-4.84, 0.75, 0.05]], 0.035, C.copper),
  ...[1.95, 0.75].map((y): Painted => [new THREE.CylinderGeometry(0.065, 0.065, 0.03, 8).rotateZ(Math.PI / 2).toNonIndexed().translate(-4.87, y, 0.05), C.brass]),
];

// ── The cabinet and the machine ──────────────────────────────────────────────

/** The cabinet's screen: its middle, and its size. */
export const QUAD_SCREEN = { x: -4.49, y: 2.0, z: 0.372, wide: 0.5, high: 0.4 } as const;

function louvre(w: number, h: number, n: number, put: (shape: THREE.BufferGeometry) => THREE.BufferGeometry): Painted[] {
  return moved([box(w, h, 0.012, 0, 0, 0, C.dark), ...Array.from({ length: n }, (_, i): Painted => [new THREE.BoxGeometry(w * 0.84, (h / n) * 0.42, 0.02).rotateX(0.5).toNonIndexed().translate(0, -h / 2 + ((i + 0.5) * h) / n, 0.012), C.edge])], put);
}

function cabinet(): Painted[] {
  const [x, wide, front] = [-4.49, 0.72, 0.35];
  const left = x - wide / 2;
  const onLeft = (y: number, z: number) => (shape: THREE.BufferGeometry): THREE.BufferGeometry => shape.rotateY(-Math.PI / 2).translate(left, y, z);
  const scr = QUAD_SCREEN;
  // (Its side as (z, y): a desk in front, with the keys on a slope.)
  const side: XY[] = [[-0.88, 0.1], [0.9, 0.1], [0.9, 1.02], [front, 1.34], [front, 2.52], [-0.88, 2.52]];
  const keys = (shape: THREE.BufferGeometry): THREE.BufferGeometry => shape.rotateX(-Math.PI / 2 + Math.atan2(0.32, 0.55)).translate(x, 1.184, 0.63);
  const body = new THREE.ExtrudeGeometry(new THREE.Shape(side.map(([a, b]) => new THREE.Vector2(-a, b))), { depth: wide, bevelEnabled: false }).rotateY(Math.PI / 2).translate(left, 0, 0);
  return [
    [body, C.cream], box(wide + 0.03, 0.06, 1.8, x, 0.13, 0.01, C.dark), box(wide + 0.02, 0.03, 1.25, x, 2.53, -0.265, C.white),
    // The stripe round it.
    box(0.006, 0.09, 1.78, left - 0.002, 0.93, 0.01, C.yellow), box(wide, 0.09, 0.006, x, 0.93, 0.902, C.yellow),
    // Screen, switches, the red knob.
    box(scr.wide + 0.12, scr.high + 0.12, 0.035, scr.x, scr.y, front + 0.008, C.dark), box(scr.wide + 0.04, scr.high + 0.04, 0.04, scr.x, scr.y, front + 0.01, C.black),
    ...[0, 1, 2].flatMap((i): Painted[] => [box(0.06, 0.1, 0.012, -4.72 + i * 0.1, 1.53, front + 0.004, C.dark), [new THREE.CylinderGeometry(0.01, 0.014, 0.07, 8).rotateX(Math.PI / 2 + (i === 1 ? 0.5 : -0.5)).toNonIndexed().translate(-4.72 + i * 0.1, 1.53, front + 0.035), C.white]]),
    disc(0.062, 0.03, -4.26, 1.53, front + 0.015, C.yellow), disc(0.045, 0.05, -4.26, 1.53, front + 0.045, C.red),
    // The keys on the desk.
    ...moved([box(0.56, 0.42, 0.014, 0, 0, 0, C.edge), box(0.17, 0.15, 0.02, -0.15, 0.04, 0.008, C.white), ...Array.from({ length: 12 }, (_, i) => box(0.032, 0.03, 0.02, 0.0 + (i % 4) * 0.046, 0.11 - Math.floor(i / 4) * 0.05, 0.01, C.cream)),
      ...[C.red, C.yellow, C.white].map((color, i) => disc(0.02, 0.03, 0.22, 0.12 - i * 0.07, 0.012, color, 10)), box(0.44, 0.03, 0.02, -0.02, -0.12, 0.008, C.dark)], keys),
    // The door under it.
    box(0.56, 0.66, 0.012, x, 0.52, 0.904, C.white), box(0.035, 0.2, 0.04, -4.26, 0.62, 0.92, C.dark), ...moved(louvre(0.16, 0.14, 4, (shape) => shape), (shape) => shape.translate(-4.66, 0.72, 0.912)),
    // The side that one sees from the end.
    ...louvre(0.62, 0.5, 8, onLeft(2.16, -0.36)), ...louvre(0.5, 0.36, 6, onLeft(0.42, -0.5)), ...moved([box(0.34, 0.3, 0.012, 0, 0, 0, C.edge), box(0.03, 0.09, 0.03, -0.12, 0, 0, C.dark)], onLeft(0.42, 0.42)), ...moved([box(0.5, 0.5, 0.01, 0, 0, 0, C.white)], onLeft(1.5, -0.4)),
    ...rivets([[-4.8, 2.44], [-4.18, 2.44], [-4.8, 1.42], [-4.18, 1.42]], front), ...rivets([[-4.8, 0.2], [-4.18, 0.2], [-4.8, 0.96], [-4.18, 0.96]], 0.9),
    ...rustOn(4, [-4.78, -4.2], [0.16, 0.5], 0.91, 0.07), ...moved(rustOn(7, [-0.7, 0.7], [-1, 1.2], 0, 0.1), onLeft(1.25, -0.1)),
    // And cables out of its top.
    ...pipe([[-4.3, 2.5, -0.42], [-4.28, 2.9, -0.42], [-3.94, 2.98, -0.4]], 0.035, C.dark), ...[[-4.45, -0.02], [-4.45, -0.22], [-4.3, -0.42]].map(([cx, cz]) => drum(0.055, 0.03, cx, 2.545, cz, C.dark, 10)),
  ];
}

/** Of the hand wheel: its middle. */
function wheel(x: number, y: number, z: number): Painted[] {
  return [
    [new THREE.TorusGeometry(0.17, 0.022, 8, 24).toNonIndexed().translate(x, y, z), C.dark], disc(0.045, 0.08, x, y, z, C.edge),
    ...[0, 1, 2].map((i): Painted => [new THREE.BoxGeometry(0.32, 0.024, 0.02).rotateZ((i * Math.PI) / 3).toNonIndexed().translate(x, y, z), C.dark]),
  ];
}

const gauge = (x: number, y: number, z: number, r: number, hand: number): Painted[] => [
  disc(r, 0.05, x, y, z, C.brass), disc(r * 0.82, 0.054, x, y, z, C.white), [new THREE.BoxGeometry(0.012, r * 0.7, 0.006).translate(0, r * 0.28, 0).rotateZ(hand).toNonIndexed().translate(x, y, z + 0.029), C.red],
];

function bottle(x: number, z: number): Painted[] {
  return [
    drum(0.185, 0.05, x, 1.42, z, C.dark, 18), drum(0.16, 0.56, x, 1.45, z, C.white, 20), [new THREE.SphereGeometry(0.16, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed().translate(x, 2.01, z), C.white],
    drum(0.1635, 0.07, x, 1.72, z, C.yellow, 20), drum(0.166, 0.03, x, 1.58, z, C.dark, 20), drum(0.045, 0.12, x, 2.15, z, C.brass, 10), drum(0.075, 0.03, x, 2.27, z, C.brass, 8),
  ];
}

function machine(): Painted[] {
  const [x, wide, front] = [4.52, 0.78, 0.72];
  const body: XY[] = [[-wide / 2, 0.1], [wide / 2, 0.1], [wide / 2, 1.28], [wide / 2 - 0.12, 1.42], [-wide / 2 + 0.06, 1.42], [-wide / 2, 1.36]];
  return [
    [slab(body, 1.56).translate(x, 0, front - 1.56), C.edge], box(wide + 0.03, 0.05, 1.6, x, 0.12, front - 0.78, C.dark), box(wide + 0.004, 0.1, 1.565, x, 1.12, front - 0.779, C.yellow),
    ...moved(louvre(0.5, 0.52, 9, (shape) => shape), (shape) => shape.translate(x + 0.06, 0.6, front + 0.008)), box(0.12, 0.3, 0.03, 4.2, 0.86, front + 0.01, C.dark),
    ...wheel(4.7, 1.17, front + 0.08), ...gauge(4.26, 1.2, front + 0.025, 0.085, 0.7), ...gauge(4.22, 1.72, 0.48, 0.1, -0.5), ...moved(pipe([[0, 0, 0], [0, 0.26, 0]], 0.022, C.brass), (shape) => shape.translate(4.22, 1.4, 0.46)),
    disc(0.05, 0.05, 4.42, 0.98, front + 0.02, C.dark, 10), ...bottle(4.4, 0.1), ...bottle(4.72, -0.2),
    ...rivets([[4.2, 0.2], [4.84, 0.2], [4.2, 1.34], [4.8, 1.3]], front), ...rustOn(6, [4.2, 4.85], [0.18, 1.3], front, 0.08),
    // Wheels at work behind the last tank.
    ...[[2.1, 0.36, 9], [1.5, 0.36, 11]].flatMap(([y, z, teeth]): Painted[] => [
      [new THREE.CylinderGeometry(0.17, 0.17, 0.05, 20).rotateZ(Math.PI / 2).toNonIndexed().translate(3.87, y, z), C.edge],
      ...Array.from({ length: teeth }, (_, i): Painted => [new THREE.BoxGeometry(0.05, 0.05, 0.06).translate(0, 0.185, 0).rotateX((i * 2 * Math.PI) / teeth).toNonIndexed().translate(3.87, y, z), C.edge]),
    ]),
  ];
}

// ── All of it ────────────────────────────────────────────────────────────────

/** What is drawn on the slopes between the frames, as it lies there. */
const LABEL = (): Painted[] => moved([box(0.3, 0.2, 0.006, 0, 0, 0, C.white), box(0.3, 0.07, 0.008, 0, 0.065, 0, C.red), ...[0, 1, 2].map((i) => box(0.2, 0.014, 0.008, 0.03, -i * 0.032, 0, C.dark))], (shape) => shape.translate(-0.45, 0.4, 0.004));
const STRIPES = (): Painted[] => [...moved(hazard(0.36, 0.12), (shape) => shape.translate(-0.05, 0.56, 0.004)), ...[0.52, 0.62].map((x) => box(0.055, 0.26, 0.03, x, 0.34, 0, C.black))];

/** The four steps, each in the pieces in which it goes up. */
export function quadVatSteps(): [beams: Painted[][], plates: Painted[][], copper: Painted[][], rest: Painted[][]] {
  random = steadyRandom(4); // (the same rust on all of them)
  const [one, two, three, four] = QUAD_TANKS_AT;
  return [
    [skid(), ...FRAMES.map(frame), ...FRAMES.map(hoop)],
    [...QUAD_TANKS_AT.map(tankEnds), bulkhead(-1), bulkhead(1), bay(one, true), bay(two, false, LABEL()), bay(three, false, STRIPES()), bay(four, true)],
    [...QUAD_TANKS_AT.map((x) => overTank(x, x === one || x === four)), FRAMES.slice(0, 4).flatMap(elbows), atTheEnd(), atTheCabinet()],
    [cabinet(), machine()],
  ];
}
