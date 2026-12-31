/**
 * 🧵 The shape of a garment on a fox (garment.ts), as points and faces: what the rig wears (clothesBuild.ts), and what its
 * pictures are drawn from (garmentPicture.ts). Each point has the place on the fabric that is there.
 *
 * 🧪 Cotton hangs loosely in soft folds. Where synthetic yarn (yarn.ts) goes around the fox it stretches, and lies close to the fur: so
 * the same garment is another one of other yarns, and a band of it pulls in a hem or a cuff. (Its pieces are the same,
 * whatever they are made of.)
 *
 * The body and the collar are in the frame of the fox's torso, and a sleeve in that of its arm. Pure: no three.js. Pinned by
 * garmentShape.test.ts.
 */

import { ARM, DEEP, armBow, bowed, radiusAt } from './foxTorso';
import { EASE, STITCH, bodyAt, collarAt, longOf, onFabric, outlineOf, sleeveAt, type Cut, type EdgePart, type PieceId, type Shape, type Spot } from './garment';
import { KNIT_H, KNIT_W, at as stitchAt, fluffIn, pullsOf, unpackStitches, yarnNoOf, type Seen } from './knit';
import { suitEdge } from './suitCut';

/** Points, m, the place on the fabric of each, from 0 to 1 and up from its lower edge, and three of them to a face, whose
 *  outside is where they go around to the left. */
export interface Cloth { at: number[]; on: number[]; faces: number[] }

const [COLS, ROWS] = [24, 26];
const [SLEEVE_COLS, SLEEVE_ROWS] = [18, 14];
const COLLAR_COLS = 40;

/** ✂️ How far off the line a piece was cut (sewing.ts), in stitches and outwards, at so many places around its edge, one as far
 *  from the next as all of them are, from the left end of its neck on. Nothing for one that was cut exactly. */
export type Edges = Partial<Record<PieceId, readonly number[]>>;

/** How far off it is so far around, 0 to 1. */
export function offAt(edge: readonly number[] | undefined, part: number): number {
  if (!edge || edge.length === 0) return 0;
  const at = (((part % 1) + 1) % 1) * edge.length;
  const i = Math.floor(at);
  return edge[i] + (edge[(i + 1) % edge.length] - edge[i]) * (at - i);
}

const shares = new WeakMap<object, Map<EdgePart, [number, number]>>();
/** From where to where around the edge a part of it goes, 0 to 1. (The first of its kind.) */
export function shareOf(shape: Shape, id: PieceId, part: EdgePart): readonly [from: number, to: number] {
  const outline = outlineOf(shape, id);
  let of = shares.get(outline);
  if (!of) {
    shares.set(outline, (of = new Map()));
    const { spots, parts } = outline;
    const far = [0];
    spots.forEach(([x, y], i) => { const [a, b] = spots[(i + 1) % spots.length]; far.push(far[i] + Math.hypot(a - x, b - y)); });
    parts.forEach((one, i) => {
      if (parts[i - 1] === one) return;
      const end = parts.findIndex((other, j) => j > i && other !== one);
      if (!of!.has(one)) of!.set(one, [far[i] / far.at(-1)!, far[end < 0 ? parts.length : end] / far.at(-1)!]);
    });
  }
  return of.get(part) ?? [0, 0];
}

/** A net of so many squares, with a point at each corner. Seen from outside, `u` goes to the right and `v` down. */
export function net(cols: number, rows: number, at: (u: number, v: number) => readonly [x: number, y: number, z: number, on: Spot]): Cloth {
  const cloth: Cloth = { at: [], on: [], faces: [] };
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const [x, y, z, [fx, fy]] = at((2 * i) / cols - 1, j / rows);
      cloth.at.push(x, y, z);
      cloth.on.push(fx / KNIT_W, 1 - fy / KNIT_H);
      if (i === cols || j === rows) continue;
      const a = j * (cols + 1) + i;
      const c = a + cols + 1;
      cloth.faces.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  return cloth;
}

export function join(...all: readonly Cloth[]): Cloth {
  const sum: Cloth = { at: [], on: [], faces: [] };
  for (const { at, on, faces } of all) {
    const from = sum.at.length / 3;
    for (const n of at) sum.at.push(n);
    for (const n of on) sum.on.push(n);
    for (const n of faces) sum.faces.push(n + from);
  }
  return sum;
}

/** Where a place of a piece is on the fabric: `s` and `t` as garment.ts has them, from the middle of its top. */
export function placer({ shape, lay }: Pick<Cut, 'shape' | 'lay'>, id: PieceId): (s: number, t: number) => Spot {
  const at = lay[id] ?? { x: KNIT_W / 2, y: KNIT_H / 2, turn: 0 };
  const { spots } = outlineOf(shape, id);
  // (Its outline is around its middle: the left end of the neck tells how far that is from the top's.)
  const suit = shape.suit && id !== 'collar' ? suitEdge(shape.suit, id)[0][2](0) : null;
  const first = suit ? { s: suit[0], t: suit[1] } : id === 'left' || id === 'right' ? sleeveAt(shape, 1, 0) : bodyAt(shape, id === 'back', -1, 0);
  const [ds, dt] = [spots[0][0] - first.s, spots[0][1] - first.t];
  return (s, t) => onFabric(at, [s + ds, t + dt]);
}

// ── 🧪 How closely it fits ───────────────────────────────────────────────────

/** What it is made of and how, besides its cut. */
export interface Worn { knit?: Seen; edges?: Edges }

/** Where half of what goes around the fox stretches, all of it lies close. */
const ENOUGH = 0.5;
/** One stretchy row draws in what is this far above it and below, m. */
const DRAWS = 1.5 * STITCH;
const BIN = STITCH / 2;
const part = (n: number): number => Math.min(1, Math.max(0, n));
const eased = (n: number): number => part(n) ** 2 * (3 - 2 * part(n));

/** How closely it lies to the fox at each height, 0 for cotton to 1: by how much of what goes around there stretches. `at`
 *  says of a place on each of these pieces, as net has it, how high up it is, m, and where on that piece. */
export function fitOf(cut: Pick<Cut, 'shape' | 'lay'>, knit: Seen | undefined, ids: readonly PieceId[], at: (id: PieceId, u: number, v: number) => { y: number; s: number; t: number }): (y: number) => number {
  const pulls = knit ? pullsOf(knit) : [];
  const all = pulls.some((pull) => pull > 0) ? unpackStitches(knit?.stitches) : null;
  if (!all) return () => 0;
  const bins = new Map<number, [stretchy: number, all: number]>();
  for (const id of ids) {
    const place = placer(cut, id);
    for (let j = 0; j <= KNIT_H; j++) {
      for (let i = 0; i < COLS; i++) {
        const { y, s, t } = at(id, (2 * i + 1) / COLS - 1, j / KNIT_H);
        const [x, row] = place(s, t).map(Math.floor);
        if (x < 0 || row < 0 || x >= KNIT_W || row >= KNIT_H) continue;
        const bin = Math.round(y / BIN);
        const [stretchy, n] = bins.get(bin) ?? [0, 0];
        bins.set(bin, [stretchy + pulls[yarnNoOf(all[stitchAt(x, row)])], n + 1]);
      }
    }
  }
  return (y) => {
    let [stretchy, n] = [0, 0];
    for (const [bin, [some, of]] of bins) {
      const near = Math.max(0, 1 - Math.abs(bin * BIN - y) / DRAWS);
      [stretchy, n] = [stretchy + near * some, n + near * of];
    }
    return n > 0 ? eased(stretchy / n / ENOUGH) : 0;
  };
}

/** What stretches lies so far off the fur, m. */
export const SNUG = 0.01;
/** Below its body a fox is as wide as its legs are, m. */
const LEGS = 0.345;
/** Cotton is so much wider than it would have to be, m, from the chest down, and in folds that go so far in and out. */
const [SLACK, FOLD] = [0.028, 0.009];
/** What is fluffy is so much thicker, m. */
const LOFT = 0.016;
/** How far from the middle its front and back are, at that height and around the fox by that angle, if they are cut to be `r`. */
function bodyR(r: number, y: number, around: number, fit: number): number {
  const hangs = eased((0.18 - y) / 0.34);
  const folds = (Math.sin(5 * around + 0.7) + 0.6 * Math.sin(8 * around + 2)) * (1 + 2 * part(-0.3 - y));
  const loose = r + hangs * (SLACK + FOLD * folds);
  const tight = Math.min(r, Math.max(radiusAt(y), y < -0.1 ? LEGS : 0) + SNUG);
  return loose + (tight - loose) * fit;
}

/** A leg swings from its hip, that far to the side of the middle and that high up, and is so thick, m. */
const LEG = { x: 0.17, y: -0.3, r: 0.17 };
/** 🦵 A skirt gives way to the legs as the fox walks: what is cut close around them goes along, and what is wide enough hangs as
 *  before. `rest`: its points as it stands; `legs`: how far the left and the right one are turned, as the rig turns them;
 *  `off`: how far from the skin that is, m. Into `out`, where they are then. */
export function strideOf(rest: ArrayLike<number>, legs: readonly [left: number, right: number], off: number, out: { [i: number]: number }): void {
  const [left, right] = legs.map((turn) => Math.tan(Math.max(-1, Math.min(1, turn))));
  for (let i = 0; i < rest.length; i += 3) {
    const [x, y, z] = [rest[i], rest[i + 1], rest[i + 2]];
    [out[i], out[i + 1], out[i + 2]] = [x, y, z];
    const down = LEG.y - y;
    if (down <= 0) continue;
    // At this height a leg is a disc, and the cloth goes around both of them. Which way from the middle is this…
    const far = Math.hypot(x, z) || 1;
    const [nx, nz] = [x / far, z / far];
    // …and which of the two is farther out there? (Between them from the one to the other.)
    const [zl, zr] = [-left * down, -right * down];
    const more = 1 / (1 + Math.exp((zl * nz - zr * nz - 2 * LEG.x * nx) / 0.03));
    const [cx, cz] = [LEG.x * (2 * more - 1), zl + (zr - zl) * more];
    const thick = LEG.r * (1 + (Math.hypot(1, left + (right - left) * more) - 1) * Math.abs(nz)) + off;
    const [tx, tz] = [cx + thick * nx - x, cz + thick * nz - z];
    const wide = tx * nx + tz * nz;
    if (wide <= 0) continue;
    const along = (tz * nx - tx * nz) * Math.min(1, wide / 0.06);
    out[i] = x + nx * wide - nz * along;
    out[i + 2] = z + nz * wide + nx * along;
  }
}

/** Threads that hang out of an edge where it was cut badly, each a sliver from one spot of it down. */
function threads(edge: Cloth, cols: number, off: (u: number) => number, long: number): Cloth {
  const cloth: Cloth = { at: [], on: [], faces: [] };
  const row = edge.at.length / 3 - (cols + 1);
  for (let i = 1; i < cols; i++) {
    const much = Math.abs(off((2 * i) / cols - 1));
    if (much < 0.35) continue;
    const at = (row + i) * 3;
    const [x, y, z] = edge.at.slice(at, at + 3);
    const next = edge.at.slice(at + 3, at + 6);
    const [wx, wz] = [(next[0] - x) * 0.14, (next[2] - z) * 0.14];
    const from = cloth.at.length / 3;
    const down = long * Math.min(1, much) * (0.6 + 0.4 * Math.sin(i * 12.9));
    cloth.at.push(x, y + 0.01, z, x + wx, y + 0.01, z + wz, x + wx * 2.5, y - down, z + wz * 2.5);
    const [u, v] = edge.on.slice((row + i) * 2, (row + i) * 2 + 2);
    cloth.on.push(u, v, u, v, u, v);
    cloth.faces.push(from, from + 2, from + 1);
  }
  return cloth;
}

/** Its front and back. `sits`: as it is on a fox that sits, whose legs are where a long skirt would be. */
export function bodyCloth(cut: Pick<Cut, 'shape' | 'lay'>, { knit, edges = {} }: Worn = {}, sits = false): Cloth {
  const { shape } = cut;
  const loft = knit ? LOFT * fluffIn(knit) : 0;
  const fit = fitOf(cut, knit, ['front', 'back'], (id, u, v) => bodyAt(shape, id === 'back', u, v));
  return join(...(['front', 'back'] as const).flatMap((id) => {
    const [back, place, edge] = [id === 'back', placer(cut, id), edges[id]];
    const [neck, hem] = [shareOf(shape, id, 'neck'), shareOf(shape, id, 'hem')];
    const offNeck = (u: number): number => -offAt(edge, neck[0] + (neck[1] - neck[0]) * ((u + 1) / 2));
    const offHem = (u: number): number => offAt(edge, hem[0] + (hem[1] - hem[0]) * ((1 - u) / 2));
    const cloth = net(COLS, ROWS, (u, v) => {
      const { angle, r: wide, y, s, t } = bodyAt(shape, back, u, v, { neck: edge ? offNeck(u) : 0, hem: edge ? offHem(u) : 0 });
      const r = bodyR(wide, y, back ? angle + Math.PI : angle, fit(y)) + loft;
      const low = sits && y < SITS_AT ? SITS_AT + (y - SITS_AT) * 0.12 : y;
      const z = bowed(low, (back ? -1 : 1) * Math.cos(angle) * r * DEEP);
      return [(back ? -1 : 1) * Math.sin(angle) * r, low, z, place(s, t)];
    });
    return [cloth, ...(edge ? [threads(cloth, COLS, offHem, 0.07)] : [])];
  }));
}
const SITS_AT = -0.26;

/** One of its sleeves, −1 for the left one. */
export function sleeveCloth(cut: Pick<Cut, 'shape' | 'lay'>, side: -1 | 1, { knit, edges = {} }: Worn = {}): Cloth {
  const { shape } = cut;
  const id = side < 0 ? 'left' : 'right';
  const [place, edge, hem] = [placer(cut, id), edges[id], shareOf(shape, id, 'hem')];
  const off = (u: number): number => offAt(edge, hem[0] + (hem[1] - hem[0]) * ((1 - u) / 2));
  const loft = knit ? LOFT * fluffIn(knit) : 0;
  const fit = fitOf(cut, knit, [id], (_, u, v) => { const { down, s, t } = sleeveAt(shape, u, v); return { y: -down, s, t }; });
  const cloth = net(SLEEVE_COLS, SLEEVE_ROWS, (u, v) => {
    const { angle, r: wide, down: low, s, t } = sleeveAt(shape, u, v, edge ? off(u) : 0);
    // (Over the shoulder it is a ball, and all of that is smaller where it fits closely.)
    const [joint, close] = [-ARM.shoulder.y, fit(-low)];
    const on = part((low - joint) / ARM.long);
    const [ball, arm] = [ARM.shoulder.r + SNUG, ARM.shoulder.r + (ARM.thick[1] - ARM.thick[0]) * on + SNUG];
    const small = 1 + (ball / (ARM.shoulder.r + EASE) - 1) * close;
    const [r, down] = low < joint ? [wide * small + loft, joint + (low - joint) * small] : [wide + SLACK * eased(on * 3) * (1 - close) + (Math.min(arm, wide) - wide) * close + loft, low];
    return [side * (armBow(down) + r * Math.cos(angle)), -down, -side * r * Math.sin(angle), place(s, t)];
  });
  return join(cloth, ...(edge ? [threads(cloth, SLEEVE_COLS, off, 0.05)] : []));
}

/** Its collar. */
export function collarCloth(cut: Pick<Cut, 'shape' | 'lay'>): Cloth {
  const { shape, lay } = cut;
  const at = lay.collar ?? { x: KNIT_W / 2, y: KNIT_H / 2, turn: 0 };
  const { spots } = outlineOf(shape, 'collar');
  // (Its outline goes 24 steps along the inside, 2 out, 24 back, and 2 in.)
  const along = (from: number, k: number, back = false): Spot => {
    const n = Math.min(23.999, Math.max(0, k * 24));
    const i = Math.floor(n);
    const [a, b] = back ? [spots[from + 24 - i], spots[from + 23 - i]] : [spots[from + i], spots[from + i + 1]];
    return [a[0] + (b[0] - a[0]) * (n - i), a[1] + (b[1] - a[1]) * (n - i)];
  };
  return net(COLLAR_COLS, 3, (u, v) => {
    // From outside, what is on its back goes to the left.
    const { angle, r, y } = collarAt(shape, u, v);
    const [inner, outer] = [along(0, (u + 1) / 2), along(26, (u + 1) / 2, true)];
    const z = bowed(y, Math.cos(angle) * r * DEEP);
    return [Math.sin(angle) * r, y, z, onFabric(at, [inner[0] + (outer[0] - inner[0]) * v, inner[1] + (outer[1] - inner[1]) * v])];
  });
}

export const isLong = (shape: Shape): boolean => longOf(shape) > 19;
/** Where an arm is, from the torso. */
export const ARM_AT = { x: 0.42, y: 0.26, out: 0.1, long: ARM.long } as const;
