/**
 * 👩‍🚀 The shape of a space suit on a fox (suit.ts): its body, arms and legs as surfaces that go around those of the fox, and the layers that
 * are sewn (suitCut.ts) as fabric that lies on them. What the rig and the SUIT STAND show is built on these (suitBuild.ts), and so are the
 * pictures of such a layer (garmentPicture.ts).
 *
 * Each is in the frame of the joint that it moves with: the torso, an arm at its shoulder, a leg at its hip. Pure: no three.js. Pinned by
 * suitShape.test.ts.
 */

import { ARM, DEEP, SIDE, armBow, bowed } from './foxTorso';
import type { Cut } from './garment';
import { join, net, offAt, placer, shareOf, type Cloth, type Edges } from './garmentShape';
import { suitHalf, type SuitLayer, type SuitPiece } from './suitCut';

/** A surface around the fox: `a` goes around it, to the right as one sees it from there, `down` from its top, m, and `off` how far from
 *  the fur. On the torso 0 is in front, and on an arm or a leg at its outside. */
export type Surface = (a: number, down: number, off: number) => [x: number, y: number, z: number];

/** From its neck to under it: how far that is along the side of the body. */
const NECK_AT = SIDE.findIndex(([, y]) => y <= 0.352);
const DOWN = SIDE.slice(NECK_AT).reduce<number[]>((far, [r, y], i, all) => [...far, i === 0 ? 0 : far[i - 1] + Math.hypot(r - all[i - 1][0], y - all[i - 1][1])], []);
export const TORSO_LONG = DOWN[DOWN.length - 1];
/** Where on that a height is. */
export function downTo(y: number): number {
  const i = SIDE.slice(NECK_AT).findIndex(([, at]) => at <= y);
  return DOWN[i < 0 ? DOWN.length - 1 : i];
}
/** A neck ring keeps the suit off the neck, m. */
const NECK_R = 0.27;
export const onTorso: Surface = (a, down, off) => {
  const at = Math.max(1, DOWN.findIndex((far) => far >= Math.min(TORSO_LONG, down) - 1e-9));
  const [[r0, y0], [r1, y1]] = [SIDE[NECK_AT + at - 1], SIDE[NECK_AT + at]];
  const part = Math.min(1, Math.max(0, (down - DOWN[at - 1]) / Math.max(1e-9, DOWN[at] - DOWN[at - 1])));
  // (Outwards from the side of the pear.)
  const long = Math.hypot(r1 - r0, y1 - y0) || 1;
  const [nr, ny] = [(y0 - y1) / long, (r1 - r0) / long];
  const r = Math.max(NECK_R * Math.max(0, 1 - down / 0.12), r0 + (r1 - r0) * part) + nr * off;
  const y = y0 + (y1 - y0) * part + ny * off;
  return [Math.sin(a) * Math.max(0, r), y, bowed(y, Math.cos(a) * Math.max(0, r) * DEEP)];
};

/** An arm in it goes from over its shoulder to its wrist, that far down from the shoulder. */
const JOINT = -ARM.shoulder.y;
export const ARM_LONG = 0.4;
export const onArm = (side: -1 | 1): Surface => (a, down, off) => {
  const at = down - ARM.shoulder.r - 0.07;
  const ball = ARM.shoulder.r + off;
  const y = Math.max(JOINT - ball, at + JOINT);
  const thick = ARM.thick[0] + (ARM.thick[1] - ARM.thick[0]) * Math.min(1, Math.max(0, y / ARM.long)) + off;
  const r = y < JOINT ? Math.sqrt(Math.max(0, ball ** 2 - (JOINT - y) ** 2)) : thick;
  return [side * (armBow(y) + r * Math.cos(a)), -y, -side * r * Math.sin(a)];
};
/** How far down an arm its shoulder's `y` is, from over it. */
export const armDown = (y: number): number => y - JOINT + ARM.shoulder.r + 0.07;

/** …and a leg from in the hip to the boot. */
const HIP = 0.05;
export const LEG_LONG = 0.58;
export const onLeg = (side: -1 | 1): Surface => (a, down, off) => {
  const y = down - HIP;
  const thick = 0.172 - 0.022 * Math.min(1, Math.max(0, (y - 0.12) / 0.35)) + off;
  return [side * thick * Math.cos(a), -y, -side * thick * Math.sin(a)];
};
export const legDown = (y: number): number => y + HIP;

/** How thick a layer is, with those that are under it, m. */
export const THICK: Readonly<Record<SuitLayer, number>> = { cooling: 0.012, pressure: 0.034, outer: 0.058 };
/** What is outermost is in folds, most of all at the elbows and the knees. */
function folds(layer: SuitLayer, y: number, a: number, joint: number): number {
  const [deep, many] = layer === 'outer' ? [0.011, 62] : layer === 'pressure' ? [0.007, 95] : [0, 1];
  const near = Math.exp(-(((y - joint) / 0.1) ** 2));
  return deep * (0.3 + near) * Math.sin(y * many + 1.6 * Math.sin(2 * a + 1));
}

/** ✂️ Where a piece was cut badly its seam puckers, m. */
const PUCKER = 0.014;

export interface SuitCloth { torso: Cloth; arms: readonly [left: Cloth, right: Cloth]; legs: readonly [left: Cloth, right: Cloth] }

/** A layer of a suit as it is on a fox. */
export function suitCloth({ cut, edges = {} }: { cut: Pick<Cut, 'shape' | 'lay'>; edges?: Edges }, layer: SuitLayer = cut.shape.suit!): SuitCloth {
  const { shape } = cut;
  /** One piece on a surface: from `from` to `to` around it, and so far down. */
  const lay = (id: SuitPiece, on: Surface, from: number, to: number, long: number, [cols, rows]: readonly [number, number], fold: (down: number, a: number) => number): Cloth => {
    const [place, half] = [placer(cut, id), suitHalf(layer, id)];
    const side = shareOf(shape, id, 'side');
    return net(cols, rows, (u, v) => {
      const a = from + ((to - from) * (u + 1)) / 2;
      const down = v * long;
      const seam = offAt(edges[id], u > 0 ? side[0] + (side[1] - side[0]) * v : 1 - (side[1] - side[0]) * v) * Math.exp(-(1 - Math.abs(u)) * 9);
      const t = half.top(u) + (half.long - half.top(u)) * v;
      return [...on(a, down, Math.max(0.004, THICK[layer] + fold(down, a) + PUCKER * seam)), place(u * half.wide(t / half.long), t)];
    });
  };
  const none = (): number => 0;
  const arm = (id: 'left' | 'right', side: -1 | 1): Cloth => lay(id, onArm(side), -Math.PI, Math.PI, armDown(ARM_LONG), [20, 26], (down, a) => folds(layer, down - armDown(0), a, 0.21));
  const leg = (id: 'leftLeg' | 'rightLeg', side: -1 | 1): Cloth => lay(id, onLeg(side), -Math.PI, Math.PI, LEG_LONG, [22, 26], (down, a) => folds(layer, down - HIP, a, 0.33));
  return {
    torso: join(lay('front', onTorso, -Math.PI / 2, Math.PI / 2, TORSO_LONG, [22, 28], none), lay('back', onTorso, Math.PI / 2, (3 * Math.PI) / 2, TORSO_LONG, [22, 28], none)),
    arms: [arm('left', -1), arm('right', 1)],
    legs: [leg('leftLeg', -1), leg('rightLeg', 1)],
  };
}

/** Something flat that lies on a surface, as a pad or a strap does: from one angle to another, so far down, and so far off it below and on top. */
export function slab(on: Surface, [a0, a1]: readonly [number, number], [d0, d1]: readonly [number, number], [off0, off1]: readonly [number, number], [cols, rows] = [12, 2], ridges = 0): Cloth {
  const [c, r] = [cols + 2, rows + 2];
  const inner = (i: number, n: number): number => Math.min(1, Math.max(0, (i - 1) / (n - 2)));
  return net(c, r, (u, v) => {
    const [i, j] = [Math.round(((u + 1) / 2) * c), Math.round(v * r)];
    const [p, q] = [inner(i, c), inner(j, r)];
    const rim = i === 0 || j === 0 || i === c || j === r;
    return [...on(a0 + (a1 - a0) * p, d0 + (d1 - d0) * q, rim ? off0 : off1 - (ridges > 0 ? 0.012 * (0.5 + 0.5 * Math.cos(q * ridges * 2 * Math.PI)) : 0)), [0, 0]];
  });
}
