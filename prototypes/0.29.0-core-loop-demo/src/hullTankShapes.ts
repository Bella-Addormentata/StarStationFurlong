/**
 * 🛢️ The shapes of a fuel tank on the outside of a module, after the three
 * pictures of issue 500: a fat one is a cushion of crumpled gold foil under
 * gold straps on lattice brackets, its ends gathered in pleats round a brass
 * flange; a thin one is smooth, on grey steel straps and feet. A copper pipe
 * goes from each end into the hull. ⚗️ One for hydrogen alone is in silver foil,
 * and one for oxygen in blue.
 *
 * Each shape is made for the size of its piece, in the piece's own frame: x
 * along the module, y out of the hull. hullTankParts.ts has the pieces.
 *
 * Geometry only, painted by moduleBuildPaint.ts.
 */

import * as THREE from 'three';
import { TANK_GAP } from './hullTank';
import { TANK_SKINS, type TankSkin } from './moduleBuildPaint';
import type { TankPart } from './moduleHullParts';
import { Quads, allOver, bar, bentPath, box, joined, skin, tube, turned, type Range, type Vec } from './paintedGeometry';
import { PROPELLANTS, type TankKind } from './propellants';

/** A piece's look says what its tank is for, and how the foil is laid on it: 0
 *  is a bare shell, which is the same on all of them. */
const KINDS: readonly TankKind[] = ['fuel', ...PROPELLANTS];
const LAYS = 8;
export const tankLook = (kind: TankKind, lay: number): number => KINDS.indexOf(kind) * LAYS + lay;

/** From this thickness on a tank is one of the fat ones. */
export const isFat = (across: number): boolean => across > 4;

/** How far the skin is pulled in where one length of it meets the next, as a
 *  part of its radius. */
const pinched = (across: number): number => (isFat(across) ? 0.025 : 0.012);

/** How wide a strap is. */
export const strapWidth = (across: number): number => 0.25 + 0.1 * across;

/** The straight part of a tank's end, from the middle of its strap on. */
export const endStraight = (across: number): number => strapWidth(across) / 2 + 0.1;

/** The flange's radius and how far it stands out, and the pipe's radius. */
export const flangeRadius = (across: number): number => 0.17 * across;
export const flangeDeep = (across: number): number => 0.04 + 0.035 * across;
export const pipeRadius = (across: number): number => 0.06 * across;

/** How much wider than the pipe its collar on the hull is. */
const COLLAR = 1.6;
/** How far out of the flange the pipe goes before it turns to the hull, and
 *  how much of the module's length that takes, its collar included. */
export const pipeReach = (across: number): number => 1.5 * pipeRadius(across);
export const pipeTakes = (across: number): number => pipeReach(across) + COLLAR * pipeRadius(across);

/** Round a tank, in straight stretches. */
const segmentsOf = (across: number): number => (across < 2 ? 12 : across < 4 ? 16 : 24);

/** A strap goes round where the skin is pulled in, and stands out this much. */
const STRAP = 0.09;
const strapRadius = (across: number): number => (across / 2) * (1 - pinched(across)) + STRAP;

/** A tank's bare shell is this much slimmer than the foil over it. */
const BARE = 0.985;

/** What stands on the hull ends this far off its plane. The walls of the room
 *  are in that plane, and the room is drawn with its tanks but without its hull
 *  (world.ts): anything as deep as they are would show through them. */
const CLEAR = 0.02;

/** A length of a tank's skin: bare steel, or foil, each `lay` another way. */
function lengthOfSkin({ x: long, y: across }: THREE.Vector3, { foil, smooth }: TankSkin, lay: number): THREE.BufferGeometry {
  const r = across / 2;
  const rings = [0, 0.06, 0.2, 0.5, 0.8, 0.94, 1].map((u): Range => {
    const cushion = Math.sqrt(1 - (2 * u - 1) ** 2);
    return [(u - 0.5) * long, r * (lay === 0 ? BARE : 1) * (1 - pinched(across) * (1 - cushion))];
  });
  const segments = segmentsOf(across);
  if (lay === 0) return skin(rings, 'plate', segments, segments / 4);
  // A length of foil is as wide as the slimmest tank is round.
  return skin(rings, isFat(across) ? foil : smooth, segments, Math.round(across / 1.5), lay * 2 + 1, lay % 2 === 0);
}

/** An end of a tank, from the middle of its last strap to its flange. */
function endOfTank({ x: long, y: across }: THREE.Vector3, { pleats, end }: TankSkin, lay: number): THREE.BufferGeometry {
  const r = (across / 2) * (lay === 0 ? BARE : 1);
  const straight = endStraight(across);
  /** A cushion's end is fuller than a ball's. */
  const FULL = 0.85;
  const shut = Math.acos((flangeRadius(across) / (across / 2)) ** (1 / FULL));
  const deep = (long - straight) / Math.sin(shut) ** FULL;
  const rings: Range[] = [
    [0, r * (1 - pinched(across))], [straight * 0.6, r * (1 - pinched(across) / 3)], [straight, r],
    ...[0.2, 0.4, 0.6, 0.8, 1].map((t): Range => [straight + deep * Math.sin(t * shut) ** FULL, r * Math.cos(t * shut) ** FULL]),
  ];
  const segments = segmentsOf(across);
  if (lay === 0) return skin(rings, 'plate', segments, segments / 4);
  return isFat(across) ? skin(rings, pleats, segments, 2, lay * 3) : skin(rings, end, segments, across < 2 ? 2 : 4, lay);
}

/** A strap with its buckles, one to each side. It says what is in the tank,
 *  but for the gold ones on a fat fuel tank. */
function strap({ x: wide, y: across }: THREE.Vector3, { label: says }: TankSkin): THREE.BufferGeometry {
  const fat = isFat(across);
  const r = strapRadius(across);
  const segments = segmentsOf(across);
  const label = new Quads();
  const labeled = !fat || says !== TANK_SKINS.fuel.label;
  // Between the buckles, and on whole segments, or it would go into the strap.
  for (const from of !labeled ? [] : segments < 16 ? [-1] : [1, -3]) {
    const at = (i: number, x: number): Vec => {
      const turn = ((from + i) / segments) * 2 * Math.PI;
      return [x, Math.cos(turn) * (r + 0.01), Math.sin(turn) * (r + 0.01)];
    };
    for (const i of [0, 1]) label.quad(at(i, -wide / 2), at(i + 1, -wide / 2), at(i + 1, wide / 2), at(i, wide / 2), says, [i / 2, (i + 1) / 2]);
  }
  const [band, edge] = fat ? (['goldStrap', 'brass'] as const) : (['steelStrap', 'dark'] as const);
  const [near, far] = [-wide / 2, wide / 2];
  const buckle = (side: number): THREE.BufferGeometry => {
    const g = fat
      ? joined([
        box([wide * 0.62, 0.14, 0.7], [0, 0.05, 0], { ...allOver('brass'), out: 'brassBolt' }),
        ...[-0.24, 0.24].map((z) => box([wide * 1.16, 0.15, 0.15], [0, 0.13, z], { ...allOver('brass'), out: 'goldStrap' })),
      ])
      : joined([
        box([wide * 1.15, 0.2, 0.36], [0, 0.04, 0], { ...allOver('steel'), out: 'bolt' }),
        box([wide * 0.5, 0.1, 0.16], [0, 0.17, 0], allOver('dark')),
      ]);
    return g.translate(0, r, 0).rotateX(side * (fat ? 0.95 : 1.3));
  };
  return joined([
    skin([[near, r], [far, r]], band, segments, segments / 4),
    skin([[near, r - 2 * STRAP], [near, r]], edge, segments, segments),
    skin([[far, r], [far, r - 2 * STRAP]], edge, segments, segments),
    buckle(1), buckle(-1), ...(labeled ? [label.geometry()] : []),
  ]);
}

/** What a strap stands on, at one side of the tank: a steel foot, or a gold
 *  lattice. Its origin is on the hull, under the middle of the strap. */
function foot({ x: wide, y: across }: THREE.Vector3): THREE.BufferGeometry {
  const r = across / 2;
  /** The height of the tank's skin over the hull, `z` to the side. */
  const under = (z: number): number => TANK_GAP + r - Math.sqrt(r * r - z * z) + 0.05;
  if (!isFat(across)) {
    const [x, top] = [wide * 0.42, wide * 0.3];
    const [a, b, c, d] = [0.42 * r, 0.98 * r, 0.86 * r, 0.52 * r];
    return joined([
      box([wide * 1.35, 0.07, 0.8 * r], [0, 0.035, 0.7 * r], { ...allOver('steel'), out: 'bolt' }),
      wedge([[-x, 0, a], [x, 0, a], [x, 0, b], [-x, 0, b]], [[-top, under(d), d], [top, under(d), d], [top, under(c), c], [-top, under(c), c]]),
    ]);
  }
  const [low, high] = [0.8 * r, 0.7 * r];
  const [x, top] = [wide * 0.6, under(high)];
  const at = (s: number, y: number): Vec => [s * x * (1 - 0.25 * y), 0.06 + (top - 0.06) * y, low + (high - low) * y];
  const post = (from: Vec, to: Vec, thick = 0.12) => bar(from, to, thick, 'brass');
  return joined([
    box([wide * 1.7, 0.09, 0.42], [0, 0.045, low], { ...allOver('brass'), out: 'goldStrap' }),
    post(at(-1, 0), at(-1, 1)), post(at(1, 0), at(1, 1)),
    post(at(-1, 0), at(1, 1), 0.09), post(at(1, 0), at(-1, 1), 0.09),
    post(at(-1, 0.92), at(1, 0.92)),
  ]);
}

/** A steel block between two faces of four corners each, both the same way
 *  round as seen from above. */
function wedge(low: readonly Vec[], high: readonly Vec[]): THREE.BufferGeometry {
  const q = new Quads().quad(high[0], high[3], high[2], high[1], 'steel');
  for (let i = 0; i < 4; i++) q.quad(low[i], high[i], high[(i + 1) % 4], low[(i + 1) % 4], 'steel');
  return q.geometry();
}

/** The flange a tank's end is gathered in, round the y axis. */
function flange({ x: wide, y: thick }: THREE.Vector3): THREE.BufferGeometry {
  const r = wide / 2;
  const neck = r * 0.6;
  const fat = r > 0.6;
  const [rim, face] = fat ? (['brass', 'brassBolt'] as const) : (['steel', 'bolt'] as const);
  return turned(
    [[0, thick], [neck, thick], [neck, thick * 0.4], [r, thick * 0.4], [r, -thick]],
    [rim, rim, face, rim], fat ? 12 : 8,
  );
}

/** The pipe from a tank's end into the hull: `reach` out from the flange, and
 *  `down` from there. Beside a fat tank's goes a thin one. */
function elbow({ x: reach, y: down, z: wide }: THREE.Vector3): THREE.BufferGeometry {
  const r = wide / 2;
  const fat = r > 0.22;
  const ring = fat ? 'brass' : 'steel';
  const hull = CLEAR - down;
  const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  const collar = (y: number, wider: number, high: number) =>
    turned([[0, high], [r * wider, high], [r * wider, 0], [0, 0]], [ring, ring, ring], 10).translate(reach, y, 0);
  return joined([
    tube(bentPath([V(-0.05, 0), V(reach, 0), V(reach, hull)], 2.4 * r), r, 'fuelPipe', 24),
    collar(hull, COLLAR, 0.12), collar(-down * 0.52, 1.25, r * 0.7),
    ...(fat ? [
      tube(bentPath([V(reach, -down * 0.5), V(reach, -down * 0.5, 2.6 * r), V(reach, hull, 2.6 * r)], 0.35), r * 0.36, 'fuelPipe', 16, 6),
      turned([[0, 0.1], [r * 0.7, 0.1], [r * 0.7, 0], [0, 0]], [ring, ring, ring], 8).translate(reach, hull, 2.6 * r),
    ] : []),
  ]);
}

/** A tank's piece at its true size, by its look (tankLook). */
export function tankShape(shape: TankPart, size: THREE.Vector3, look: number): THREE.BufferGeometry {
  const [paint, lay] = [TANK_SKINS[KINDS[Math.floor(look / LAYS)]], look % LAYS];
  switch (shape) {
    case 'tankSkin': return lengthOfSkin(size, paint, lay);
    case 'tankEnd': return endOfTank(size, paint, lay);
    case 'strap': return strap(size, paint);
    case 'foot': return foot(size).translate(0, CLEAR, 0);
    case 'flange': return flange(size);
    case 'elbow': return elbow(size);
  }
}
