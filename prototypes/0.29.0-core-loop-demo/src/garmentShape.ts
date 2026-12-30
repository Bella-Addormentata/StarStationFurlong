/**
 * 🧵 The shape of a garment on a fox (garment.ts), as points and faces: what the rig wears (clothesBuild.ts), and what its
 * pictures are drawn from (garmentPicture.ts). Each point has the place on the fabric that is there.
 *
 * The body and the collar are in the frame of the fox's torso, and a sleeve in that of its arm. Pure: no three.js. Pinned by
 * garmentShape.test.ts.
 */

import { ARM, DEEP, armBow, bowed } from './foxTorso';
import { bodyAt, collarAt, longOf, onFabric, outlineOf, sleeveAt, type Cut, type EdgePart, type PieceId, type Shape, type Spot } from './garment';
import { KNIT_H, KNIT_W } from './knit';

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
function net(cols: number, rows: number, at: (u: number, v: number) => readonly [x: number, y: number, z: number, on: Spot]): Cloth {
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
function placer({ shape, lay }: Pick<Cut, 'shape' | 'lay'>, id: PieceId): (s: number, t: number) => Spot {
  const at = lay[id] ?? { x: KNIT_W / 2, y: KNIT_H / 2, turn: 0 };
  const { spots } = outlineOf(shape, id);
  // (Its outline is around its middle: the left end of the neck tells how far that is from the top's.)
  const first = id === 'left' || id === 'right' ? sleeveAt(shape, 1, 0) : bodyAt(shape, id === 'back', -1, 0);
  const [ds, dt] = [spots[0][0] - first.s, spots[0][1] - first.t];
  return (s, t) => onFabric(at, [s + ds, t + dt]);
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
export function bodyCloth(cut: Pick<Cut, 'shape' | 'lay'>, edges: Edges = {}, sits = false): Cloth {
  const { shape } = cut;
  return join(...(['front', 'back'] as const).flatMap((id) => {
    const [back, place, edge] = [id === 'back', placer(cut, id), edges[id]];
    const [neck, hem] = [shareOf(shape, id, 'neck'), shareOf(shape, id, 'hem')];
    const offNeck = (u: number): number => -offAt(edge, neck[0] + (neck[1] - neck[0]) * ((u + 1) / 2));
    const offHem = (u: number): number => offAt(edge, hem[0] + (hem[1] - hem[0]) * ((1 - u) / 2));
    const cloth = net(COLS, ROWS, (u, v) => {
      const { angle, r, y, s, t } = bodyAt(shape, back, u, v, { neck: edge ? offNeck(u) : 0, hem: edge ? offHem(u) : 0 });
      const low = sits && y < SITS_AT ? SITS_AT + (y - SITS_AT) * 0.12 : y;
      const z = bowed(low, (back ? -1 : 1) * Math.cos(angle) * r * DEEP);
      return [(back ? -1 : 1) * Math.sin(angle) * r, low, z, place(s, t)];
    });
    return [cloth, ...(edge ? [threads(cloth, COLS, offHem, 0.07)] : [])];
  }));
}
const SITS_AT = -0.26;

/** One of its sleeves, −1 for the left one. */
export function sleeveCloth(cut: Pick<Cut, 'shape' | 'lay'>, side: -1 | 1, edges: Edges = {}): Cloth {
  const { shape } = cut;
  const id = side < 0 ? 'left' : 'right';
  const [place, edge, hem] = [placer(cut, id), edges[id], shareOf(shape, id, 'hem')];
  const off = (u: number): number => offAt(edge, hem[0] + (hem[1] - hem[0]) * ((1 - u) / 2));
  const cloth = net(SLEEVE_COLS, SLEEVE_ROWS, (u, v) => {
    const { angle, r, down, s, t } = sleeveAt(shape, u, v, edge ? off(u) : 0);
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
