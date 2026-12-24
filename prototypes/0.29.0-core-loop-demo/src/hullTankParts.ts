/**
 * 🛢️ The pieces of a fuel tank on the outside of a module (hullTank.ts): the
 * ones to be seen of a finished tank, which platedHull.ts draws with the rest
 * of the hull, and those the robots put up one after another, in the steps
 * moduleBuild.ts has: brackets, the bare shell, foil and straps, and the pipes.
 *
 * In the barrel's own frame, like all of the hull (moduleHullParts.ts).
 *
 * Geometry only: no DOM, nothing drawn. Pinned by hullTankParts.test.ts.
 */

import * as THREE from 'three';
import { SURFACE_BY_EDGE, type NarrowAxis } from './hullSection';
import { TANK_GAP, strapsOn, tankKind, type HullTank, type TankSize } from './hullTank';
import { endStraight, flangeDeep, flangeRadius, pipeRadius, pipeReach, pipeTakes, strapWidth, tankLook } from './hullTankShapes';
import { OFF_WALL, type BuildPart, type Foot } from './moduleBuildParts';
import { OUT, lay, lengthwise, onSide, type Barrel, type Piece } from './moduleHullParts';

/** A tank as it lies on its module's barrel: the side by its number there, and
 *  where along the barrel its middle is. */
export interface BarrelTank extends TankSize {
  side: number;
  z: number;
}

export function onBarrel(narrowAxis: NarrowAxis, { side, along, across, long, kind }: HullTank): BarrelTank {
  const i = SURFACE_BY_EDGE.indexOf(side);
  return { side: narrowAxis === 'x' ? i : (12 - i) % 8, z: along, across, long, kind };
}

/** Where along a tank everything is, in metres from its middle. */
export interface TankForm {
  /** The middles of its straps. Its ends begin under the outer two. */
  straps: number[];
  /** Where one length of its skin meets the next, those under straps too. */
  joints: number[];
  /** Where its end is gathered in the flange. */
  tip: number;
}

export function formOf(size: TankSize): TankForm {
  const { across, long } = size;
  const tip = long / 2 - flangeDeep(across) - pipeTakes(across);
  const last = tip - Math.min(0.3 * across, tip / 2) - endStraight(across);
  // The ends of one no longer than it is thick meet under a single strap.
  if (last < strapWidth(across) / 2) return { straps: [0], joints: [0], tip };
  const n = strapsOn(size);
  const straps = Array.from({ length: n }, (_, i) => last * ((2 * i) / (n - 1) - 1));
  const lengths = Math.max(1, Math.round((straps[1] - straps[0]) / 2.6));
  const joints = [...straps.slice(1).flatMap((to, i) => Array.from({ length: lengths }, (_, k) => straps[i] + ((to - straps[i]) * k) / lengths)), last];
  return { straps, joints, tip };
}

const widthOf = ({ outline }: Barrel, side: number): number => {
  const [p, q] = [outline[side], outline[(side + 1) % 8]];
  return Math.hypot(q.a - p.a, q.y - p.y);
};

/** The space a tank takes, down to the hull. It never quite touches what is on
 *  the end of the module. */
export function tankBox(b: Barrel, { side, z, across, long }: BarrelTank): THREE.Box3 {
  const reach = new THREE.Vector3(across / 2 + TANK_GAP, across / 2 + TANK_GAP, long / 2 - 0.05);
  const middle = onSide(b, side, 0, z, TANK_GAP + across / 2);
  return new THREE.Box3(middle.clone().sub(reach), middle.add(reach));
}

type Work = Pick<BuildPart, 'welds' | 'feet'> & { seam?: boolean };

/** A tank's pieces, and where an arm stands and welds for each: a list for
 *  each step it goes up in, the bare shell and the foil over it apart. */
function piecesOf(b: Barrel, t: BarrelTank): Record<'brackets' | 'shell' | 'foil' | 'straps' | 'pipes', Array<Omit<BuildPart, 'step'>>> {
  const { across } = t;
  const r = across / 2;
  const { straps, joints, tip } = formOf(t);
  const out = OUT[t.side];
  const along = lengthwise(out);
  /** `x` along the tank from its middle, `high` over the hull, `aside` from
   *  the line under the tank. */
  const at = (x: number, high: number, aside = 0) => onSide(b, t.side, aside, t.z, high).addScaledVector(along, x);
  const AXIS = TANK_GAP + r;
  /** On the skin, `turn` round from the outermost line. */
  const on = (x: number, turn: number, far = r) => at(x, AXIS + Math.cos(turn) * far, Math.sin(turn) * far);
  const arc = (x: number, half: number, far = r) => Array.from({ length: 9 }, (_, i) => on(x, half * (i / 4 - 1), far));
  /** An arm stands on the bare hull, or on the tank, as far as that is at its
   *  thickest. */
  const onHull = (x: number, aside = 0): Foot => ({ at: at(x, OFF_WALL, aside), up: out.clone() });
  const full = joints[joints.length - 1] + endStraight(across) / 2;
  const onTank = (x: number): Foot => ({ at: on(THREE.MathUtils.clamp(x, -full, full), 0), up: out.clone() });
  /** The way `x` is from the middle of the tank. */
  const off = (x: number) => (x < 0 ? -1 : 1);

  const piece = (shape: Piece['shape'], look: number, place: THREE.Matrix4, from: THREE.Vector3, work: Work) =>
    ({ shape, look, place, from: from.clone(), seam: false, ...work });
  const lying = (x: number, way: number, size: readonly [number, number, number]) =>
    lay(at(x, AXIS), along.clone().multiplyScalar(way), out, size);

  const brackets = straps.flatMap((x) => [1, -1].map((s) => {
    const welds = [-0.3, 0.3].map((d) => at(x + d, OFF_WALL, s * 0.75 * r));
    const stand = onHull(x - 1.9 * off(x));
    return piece('foot', 0, lay(at(x, 0), along.clone().multiplyScalar(s), out, [strapWidth(across), across, across]), out, { welds, feet: [stand, stand] });
  }));

  /** The skin from end to end: `dress` lays it on by its number. */
  const skin = (dress: (i: number) => number, stand: (joint: number, i: number) => Foot) => {
    const ends = tip - joints[joints.length - 1];
    const pieces: Array<Omit<BuildPart, 'step'>> = [];
    const add = (shape: Piece['shape'], place: THREE.Matrix4, joint: number) => {
      const i = pieces.length;
      pieces.push(piece(shape, dress(i), place, out, { seam: true, welds: arc(joint, 1.85), feet: [stand(joint, i)] }));
    };
    add('tankEnd', lying(joints[0], -1, [ends, across, across]), joints[0]);
    joints.slice(1).forEach((to, i) => add('tankSkin', lying((joints[i] + to) / 2, 1, [to - joints[i], across, across]), joints[i]));
    add('tankEnd', lying(joints[joints.length - 1], 1, [ends, across, across]), joints[joints.length - 1]);
    return pieces;
  };
  // The first end is held against the brackets by an arm where the next length
  // goes. From then on the arms stand on what is up already.
  const shell = skin(() => 0, (joint, i) => (i === 0 ? onHull(joint + 2) : onTank(joint - 1.3)));
  const foil = skin((i) => tankLook(tankKind(t), 1 + ((i * 3 + t.side) % 4)), (joint) => onTank(joint + (joint > 0 ? -1.5 : 1.5)));

  const strapped = straps.map((x) => piece('strap', tankLook(tankKind(t), 0), lying(x, 1, [strapWidth(across), across, across]), out, {
    seam: true, welds: arc(x, 0.95), feet: [onTank(x - 1.7 * off(x))],
  }));

  const pipes = [-1, 1].flatMap((s) => {
    const reach = pipeReach(across);
    const deep = flangeDeep(across);
    const wide = 2 * flangeRadius(across);
    const facing = along.clone().multiplyScalar(s);
    const round = Array.from({ length: 9 }, (_, i) => on(s * tip, (i / 4 - 1) * Math.PI, wide / 2));
    const enters = s * (tip + deep + reach);
    return [
      piece('flange', 0, lay(at(s * tip, AXIS), out, facing, [wide, deep, wide]), facing, { seam: true, welds: round, feet: [onTank(s * straps[straps.length - 1])] }),
      piece('elbow', 0, lay(at(s * (tip + deep), AXIS), facing, out, [reach, AXIS, 2 * pipeRadius(across)]), facing, {
        welds: [at(s * (tip + deep), AXIS), at(enters, OFF_WALL)],
        feet: [onTank(s * straps[straps.length - 1]), onHull(s * (tip - 0.5), Math.min(1.9, r, widthOf(b, t.side) / 2 - 0.4))],
      }),
    ];
  });
  return { brackets, shell, foil, straps: strapped, pipes };
}

/** All there is to be seen of a finished tank. */
export function tankPieces(b: Barrel, t: BarrelTank): Piece[] {
  const { brackets, foil, straps, pipes } = piecesOf(b, t);
  return [...brackets, ...foil, ...straps, ...pipes];
}

/** The pieces of these tanks in building order, one tank after the other in
 *  each step. */
export function tankParts(b: Barrel, tanks: readonly BarrelTank[]): BuildPart[] {
  const all = tanks.map((t) => piecesOf(b, t));
  return [
    all.map((p) => p.brackets), all.map((p) => p.shell), all.map((p) => [...p.foil, ...p.straps]), all.map((p) => p.pipes),
  ].flatMap((lists, step) => lists.flat().map((p) => ({ ...p, step })));
}
