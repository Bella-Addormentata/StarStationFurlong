/**
 * 🧵 A garment: what a player draws with SEW-CAD on the desk computer (crtSewApp.ts), cuts out of a roll of fabric at the
 * SEWING BENCH and sews together (sewing.ts), and what their fox wears then (clothesBuild.ts). Dorkmo, 2026-12-30: "maybe
 * we could have a garment design program to use the fabric in fun ways?"
 *
 * It has a front and a back, sleeves and a collar if they are wanted, and each of these is a piece that lies somewhere on
 * the fabric: what is knitted there is on that piece afterwards. The pieces are as they have to be to go around the fox
 * (foxTorso.ts), laid flat: so a dress takes more of the fabric than a vest, and its sleeves may have to be cut sideways.
 *
 * Lengths are in stitches of the fabric unless it says m. Pure: no DOM, no docs, no three.js. Pinned by garment.test.ts.
 */

import { asNamed, type Named } from './crates';
import { ARM, SIDE, radiusAt } from './foxTorso';
import { KNIT_H, KNIT_W, asKnit, type Knit } from './knit';
import { peerName } from './peerName';
import { SUIT_PIECES, isSuitLayer, suitEdge, type SuitLayer, type SuitPiece } from './suitCut';

/** A stitch is so wide and tall on a fox, m. */
export const STITCH = 0.04;
/** Cloth lies so far off the fur, m. */
export const EASE = 0.024;

// ── Its shape ────────────────────────────────────────────────────────────────

/** What can be chosen, each a whole number from 0 to the most there is of it. */
export const MOST = { length: 10, hem: 6, sleeve: 6, cuff: 4, neck: 4, vee: 1, wide: 2, collar: 2 } as const;
export type Trait = keyof typeof MOST;
/** (👩‍🚀 `suit`: it is that layer of a space suit, which has a shape of its own, suitCut.ts, whatever else is said here.) */
export type Shape = Readonly<Record<Trait, number>> & { readonly suit?: SuitLayer };
export const TRAITS = Object.keys(MOST) as Trait[];
/** The same for all that have the same shape. */
export const shapeKey = (shape: Shape): string => [...TRAITS.map((trait) => shape[trait]), ...(shape.suit ? [shape.suit] : [])].join('.');

export type PieceId = SuitPiece | 'collar';
export const PIECE_NAMES: Record<PieceId, string> = { front: 'FRONT', back: 'BACK', left: 'LEFT SLEEVE', right: 'RIGHT SLEEVE', collar: 'COLLAR', leftLeg: 'LEFT LEG', rightLeg: 'RIGHT LEG' };

/** The pieces that it is made of. */
export const piecesOf = ({ sleeve, collar, suit }: Pick<Shape, 'sleeve' | 'collar' | 'suit'>): PieceId[] =>
  (suit ? [...SUIT_PIECES] : ['front', 'back', ...(sleeve > 0 ? ['left', 'right'] as const : []), ...(collar > 0 ? ['collar'] as const : [])]);

/** Where a piece lies on the fabric: its middle, and how far it is turned, in steps of 5°. */
export interface Lay { x: number; y: number; turn: number }
export const TURN = 5;
const TURNS = 360 / TURN;

/** What somebody has drawn: a name, whose it is, its shape, and where its pieces lie. */
export interface Cut {
  name: string;
  by: Named;
  shape: Shape;
  lay: Partial<Record<PieceId, Lay>>;
}

export const MAX_CUT_NAME = 24;

export function asShape(value: unknown): Shape | null {
  const of = (value ?? {}) as Partial<Record<Trait | 'suit', unknown>>;
  if (of.suit !== undefined && !isSuitLayer(of.suit)) return null;
  return TRAITS.every((trait) => Number.isInteger(of[trait]) && (of[trait] as number) >= 0 && (of[trait] as number) <= MOST[trait])
    ? { ...Object.fromEntries(TRAITS.map((trait) => [trait, of[trait]])) as unknown as Shape, ...(of.suit && { suit: of.suit }) } : null;
}

function asLay(value: unknown): Lay | null {
  const { x, y, turn } = (value ?? {}) as Partial<Record<keyof Lay, unknown>>;
  const isOn = (at: unknown, most: number): at is number => Number.isFinite(at) && (at as number) >= 0 && (at as number) <= most;
  return isOn(x, KNIT_W) && isOn(y, KNIT_H) && Number.isInteger(turn) && isOn(turn, TURNS - 1) ? { x, y, turn } : null;
}

/** One out of a record that others wrote, or null for anything else, or where a piece of it lies nowhere. */
export function asCut(value: unknown): Cut | null {
  const { name, by, shape: drawn, lay: lies } = (value ?? {}) as Partial<Record<keyof Cut, unknown>>;
  const [who, shape] = [asNamed(by), asShape(drawn)];
  if (!who || !shape) return null;
  const lay: Partial<Record<PieceId, Lay>> = {};
  for (const id of piecesOf(shape)) {
    const at = asLay((lies as Partial<Record<PieceId, unknown>> | undefined)?.[id]);
    if (!at) return null;
    lay[id] = at;
  }
  return { name: peerName(name, MAX_CUT_NAME, 'A GARMENT'), by: who, shape, lay };
}

/** What one is in its box (crates.ts `holds`). */
export const GARMENT = 'garment';

/** ✂️ A piece's edge is cut in so many places, one as far from the next as all of them are (garmentShape.ts Edges). */
export const EDGE_SPOTS = 32;
/** And at most so far off the line, in stitches. */
export const OFF_MOST = 1.2;

/** What is made of that: the fabric that it was cut out of, who sewed it, and how far off the lines its pieces were cut, unless
 *  they were cut exactly. */
export interface Garment {
  cut: Cut;
  knit: Knit;
  by: Named;
  edges?: Partial<Record<PieceId, readonly number[]>>;
}

const isEdge = (value: unknown): value is number[] => Array.isArray(value) && value.length === EDGE_SPOTS && value.every((off) => Number.isFinite(off) && Math.abs(off as number) <= OFF_MOST);

/** One out of a record that others wrote, or null for anything else. */
export function asGarment(value: unknown): Garment | null {
  const { cut: drawn, knit: made, by, edges } = (value ?? {}) as Partial<Record<keyof Garment, unknown>>;
  const [cut, knit, who] = [asCut(drawn), asKnit(made), asNamed(by)];
  if (!cut || !knit || !who) return null;
  const off = Object.fromEntries(piecesOf(cut.shape).flatMap((id): Array<[PieceId, number[]]> => {
    const edge = (edges as Partial<Record<PieceId, unknown>> | undefined)?.[id];
    return isEdge(edge) ? [[id, edge]] : [];
  }));
  return { cut, knit, by: who, ...(Object.keys(off).length > 0 && { edges: off }) };
}

// ── How it goes around a fox ─────────────────────────────────────────────────

/** Where the fox is widest, and the lowest that cloth is close to it, m. */
const [WIDEST, HIPS] = [-0.06, -0.3];
/** How far the neck is open, and how low the hem is, m. */
const NECKS = [0.2, 0.235, 0.27];
export const hemAt = ({ length }: Pick<Shape, 'length'>): number => -0.06 - length * 0.066;
/** How much wider it gets below the fox's waist, for each m down. */
const FLARE = [-0.32, 0, 0.07, 0.14, 0.22, 0.32, 0.44];

/** Around a body that is `r` to the side it is this far, by the angle: it is less deep than it is wide. */
const ROUND = 0.91;

/** A line down its side, from the neck to the hem: how far out it is and how high up, m, and how far down that is along
 *  the cloth, in stitches. */
export interface SidePoint { r: number; y: number; down: number }

const sides = new Map<string, SidePoint[]>();
export function sideOf({ length, hem, wide }: Pick<Shape, 'length' | 'hem' | 'wide'>): readonly SidePoint[] {
  const key = `${length}.${hem}.${wide}`;
  const had = sides.get(key);
  if (had) return had;
  const from = SIDE.findIndex(([r]) => r >= NECKS[wide]);
  const [foot, waist] = [hemAt({ length }), radiusAt(WIDEST) + EASE];
  const line: Array<[number, number]> = SIDE.slice(from).filter(([, y]) => y > Math.max(foot, WIDEST)).map(([r, y]) => [r + EASE * Math.min(1, 0.5 + (0.33 - y) * 3), y + EASE * 0.4]);
  for (let i = 0; i <= 40 && foot < WIDEST; i++) {
    const y = WIDEST + ((foot - WIDEST) * i) / 40;
    // (Close to the fox as far as its hips, and straight on from there.)
    line.push([Math.max(waist + FLARE[hem] * (WIDEST - y), radiusAt(Math.max(y, HIPS)) + EASE), y]);
  }
  if (foot >= WIDEST) line.push([radiusAt(foot) + EASE, foot]);
  let down = 0;
  const all = line.map(([r, y], i): SidePoint => {
    if (i > 0) down += Math.hypot(r - line[i - 1][0], y - line[i - 1][1]) / STITCH;
    return { r, y, down };
  });
  if (sides.size > 400) sides.clear();
  sides.set(key, all);
  return all;
}

/** Its side so far down. */
export function sideAt(shape: Pick<Shape, 'length' | 'hem' | 'wide'>, down: number): { r: number; y: number } {
  const side = sideOf(shape);
  if (down <= 0) return side[0];
  const i = side.findIndex((point) => point.down >= down);
  if (i < 1) {
    // Beyond the hem it goes on as it was, where somebody cut a little too far.
    const [a, b] = side.slice(-2);
    const on = (down - b.down) / Math.max(1e-6, b.down - a.down);
    return { r: b.r + (b.r - a.r) * on, y: b.y + (b.y - a.y) * on };
  }
  const [a, b] = [side[i - 1], side[i]];
  const part = (down - a.down) / Math.max(1e-6, b.down - a.down);
  return { r: a.r + (b.r - a.r) * part, y: a.y + (b.y - a.y) * part };
}
export const longOf = (shape: Pick<Shape, 'length' | 'hem' | 'wide'>): number => sideOf(shape).at(-1)!.down;

/** The hole for an arm is a ball around the shoulder, m. */
const HOLE = { x: 0.42, y: 0.235, r: 0.158 };
/** How far to the side its front goes at this height, as an angle from the middle: to the seam at the side, or to the hole for
 *  the arm. */
export function reach(r: number, y: number): number {
  const full = Math.PI / 2;
  const gap = HOLE.r ** 2 - (y - HOLE.y) ** 2;
  if (gap <= 0) return full;
  // (z² = gap − (x − HOLE.x)², on a circle about as deep as the fox is.)
  let [near, far] = [0, full];
  const isIn = (a: number): boolean => (r * Math.sin(a) - HOLE.x) ** 2 + (r * 0.84 * Math.cos(a)) ** 2 < gap;
  if (!isIn(full)) return full;
  for (let i = 0; i < 18; i++) {
    const mid = (near + far) / 2;
    if (isIn(mid)) far = mid;
    else near = mid;
  }
  return near;
}

/** How far down its neck is cut out at this angle from the middle of the front, in stitches. */
export function neckAt({ neck, vee }: Pick<Shape, 'neck' | 'vee'>, angle: number, back: boolean): number {
  if (back || neck === 0) return 0;
  const part = Math.min(1, Math.abs(angle) / 1.25);
  return neck * 1.7 * (vee ? 1 - part : Math.sqrt(1 - part * part));
}

/** How far to the side of the middle of a piece this is, in stitches, so far around and with that radius. */
const across = (angle: number, r: number): number => (angle * ROUND * r) / STITCH;

/** A place on the front or the back: `u` from its left side to its right, −1 to 1, and `v` from the neck to the hem, 0 to 1.
 *  `off`: how much too far or too short its neck and hem were cut there, in stitches. */
export function bodyAt(shape: Shape, back: boolean, u: number, v: number, off: { neck: number; hem: number } = { neck: 0, hem: 0 }): { angle: number; r: number; y: number; s: number; t: number } {
  const top = neckAt(shape, (u * Math.PI) / 2, back) + off.neck;
  const t = top + (longOf(shape) + off.hem - top) * v;
  const { r, y } = sideAt(shape, t);
  const angle = u * reach(r, y);
  return { angle, r, y, s: across(angle, r), t };
}

/** The sleeve goes over the shoulder first, from the middle of that, and then down the arm. */
const CAP = ARM.shoulder.r + EASE;
const OVER = (CAP * Math.PI) / 2;
const SLEEVES = [0, 0.07, 0.13, 0.2, 0.27, 0.34, 0.4];
const CUFF = [-0.05, 0.02, 0.1, 0.2, 0.32];
/** How long it is, in stitches. */
export const sleeveLong = ({ sleeve }: Pick<Shape, 'sleeve'>): number => (OVER + SLEEVES[sleeve]) / STITCH;

/** A place on a sleeve, `u` around the arm, −1 to 1, and `v` from the shoulder to the cuff: how far out from the middle of the
 *  arm it is, and how far below its joint, m. */
export function sleeveAt(shape: Pick<Shape, 'sleeve' | 'cuff'>, u: number, v: number, off = 0): { angle: number; r: number; down: number; s: number; t: number } {
  const t = (sleeveLong(shape) + off) * v;
  const along = t * STITCH;
  const angle = u * Math.PI;
  if (along <= OVER) {
    const over = along / CAP;
    const r = CAP * Math.sin(over);
    return { angle, r, down: -ARM.shoulder.y - CAP * Math.cos(over), s: (angle * r) / STITCH, t };
  }
  const on = along - OVER;
  const r = CAP + (ARM.thick[1] - ARM.thick[0]) * Math.min(1, on / ARM.long) + CUFF[shape.cuff] * on;
  return { angle, r, down: -ARM.shoulder.y + on, s: (angle * r) / STITCH, t };
}

/** A collar goes all the way around the neck from the middle of the front, where it is open: it lies flat on the shoulders, or
 *  it stands up. `u` goes around, −1 to 1, and `v` from the neck outwards or up. */
export const COLLAR_LONG = 2.2;
export function collarAt(shape: Shape, u: number, v: number): { angle: number; r: number; y: number; s: number; t: number } {
  // (From the back's middle to both sides of the front's.)
  const angle = Math.PI + u * (Math.PI - 0.1);
  const front = Math.abs(angle - Math.PI) > Math.PI / 2;
  const from = angle > Math.PI ? angle - 2 * Math.PI : angle;
  const top = neckAt(shape, from, !front);
  const t = v * COLLAR_LONG;
  if (shape.collar === 2) {
    const { r, y } = sideAt(shape, top);
    return { angle, r: r + 0.004, y: y + v * COLLAR_LONG * STITCH, s: across(u * Math.PI, r), t };
  }
  const { r, y } = sideAt(shape, top + t);
  return { angle, r: r + 0.012, y: y + 0.01, s: across(u * Math.PI, r), t };
}

// ── Its pieces, laid flat ────────────────────────────────────────────────────

export type Spot = readonly [x: number, y: number];
/** The edge of a piece, as it is cut: around it once, from the left end of its neck. Each spot with which part of the edge
 *  begins there. */
export type EdgePart = 'neck' | 'side' | 'hem';
export interface Outline { spots: Spot[]; parts: EdgePart[]; size: { w: number; h: number } }

const outlines = new Map<string, Outline>();
const steps = (n: number): number[] => Array.from({ length: n }, (_, i) => i / n);

/** The outline of a piece around its own middle, not turned. */
export function outlineOf(shape: Shape, id: PieceId): Outline {
  const key = `${id}.${shapeKey(shape)}`;
  const had = outlines.get(key);
  if (had) return had;
  const edge = (part: EdgePart, n: number, at: (k: number) => { s: number; t: number }): Array<[EdgePart, number, number]> =>
    steps(n).map((k) => { const { s, t } = at(k); return [part, s, t]; });
  let all: Array<[EdgePart, number, number]>;
  if (shape.suit && id !== 'collar') {
    all = suitEdge(shape.suit, id).flatMap(([part, n, at]) => edge(part, n, (k) => { const [s, t] = at(k); return { s, t }; }));
  } else if (id === 'left' || id === 'right') {
    all = [
      ...edge('side', 16, (k) => sleeveAt(shape, 1, k)), ...edge('hem', 8, (k) => sleeveAt(shape, 1 - 2 * k, 1)), ...edge('side', 16, (k) => sleeveAt(shape, -1, 1 - k)),
    ];
  } else if (id === 'collar') {
    // (A band that is bent as much as it is longer outside than inside.)
    const [inner, outer] = [collarAt(shape, 1, 0).s, collarAt(shape, 1, 1).s];
    const bend = Math.max(0, (outer - inner) / COLLAR_LONG);
    const at = (u: number, v: number): { s: number; t: number } => {
      if (bend < 0.02) return { s: u * inner, t: v * COLLAR_LONG };
      const [a, far] = [u * bend, inner / bend + v * COLLAR_LONG];
      return { s: far * Math.sin(a), t: far * Math.cos(a) };
    };
    all = [...edge('neck', 24, (k) => at(-1 + 2 * k, 0)), ...edge('side', 2, (k) => at(1, k)), ...edge('hem', 24, (k) => at(1 - 2 * k, 1)), ...edge('side', 2, (k) => at(-1, 1 - k))];
  } else {
    const back = id === 'back';
    all = [
      ...edge('neck', 16, (k) => bodyAt(shape, back, -1 + 2 * k, 0)), ...edge('side', 28, (k) => bodyAt(shape, back, 1, k)),
      ...edge('hem', 12, (k) => bodyAt(shape, back, 1 - 2 * k, 1)), ...edge('side', 28, (k) => bodyAt(shape, back, -1, 1 - k)),
    ];
  }
  const [xs, ys] = [all.map(([, s]) => s), all.map(([, , t]) => t)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const made: Outline = { spots: all.map(([, s, t]) => [s - (x0 + x1) / 2, t - (y0 + y1) / 2]), parts: all.map(([part]) => part), size: { w: x1 - x0, h: y1 - y0 } };
  if (outlines.size > 400) outlines.clear();
  outlines.set(key, made);
  return made;
}

/** Where on the fabric a spot of a piece is, that lies there. */
export function onFabric({ x, y, turn }: Lay, [s, t]: Spot): Spot {
  const a = (turn * TURN * Math.PI) / 180;
  const [c, d] = [Math.cos(a), Math.sin(a)];
  return [x + s * c - t * d, y + s * d + t * c];
}
/** The outline of a piece as it lies there. */
export const lyingAt = (shape: Shape, id: PieceId, lay: Lay): Spot[] => outlineOf(shape, id).spots.map((spot) => onFabric(lay, spot));

/** Is a spot in there? */
export function isInside(spots: readonly Spot[], [x, y]: Spot): boolean {
  let inside = false;
  for (let i = 0, j = spots.length - 1; i < spots.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [spots[i], spots[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** How much fabric a piece is, in stitches. */
export function areaOf(spots: readonly Spot[]): number {
  return Math.abs(spots.reduce((sum, [x, y], i) => { const [a, b] = spots[(i + 1) % spots.length]; return sum + x * b - a * y; }, 0)) / 2;
}

/** The stitches whose middles are in a piece, row by row: from where to where, some of it off the fabric perhaps. */
function rowsOf(spots: readonly Spot[]): Array<[y: number, from: number, to: number]> {
  const ys = spots.map(([, y]) => y);
  const rows: Array<[number, number, number]> = [];
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const cuts: number[] = [];
    for (let i = 0, j = spots.length - 1; i < spots.length; j = i++) {
      const [[xi, yi], [xj, yj]] = [spots[i], spots[j]];
      if (yi > y + 0.5 !== yj > y + 0.5) cuts.push(((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi);
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const [from, to] = [Math.ceil(cuts[i] - 0.5), Math.floor(cuts[i + 1] - 0.5)];
      if (to >= from) rows.push([y, from, to]);
    }
  }
  return rows;
}

/** Which piece each stitch of the fabric is on, as a number: 0 for none, 1 for the first of its pieces, and so on. */
export function piecesOn({ shape, lay }: Pick<Cut, 'shape' | 'lay'>): Uint8Array {
  const on = new Uint8Array(KNIT_W * KNIT_H);
  piecesOf(shape).forEach((id, i) => {
    for (const [y, from, to] of lay[id] ? rowsOf(lyingAt(shape, id, lay[id])) : []) {
      if (y >= 0 && y < KNIT_H) on.fill(i + 1, y * KNIT_W + Math.max(0, from), y * KNIT_W + Math.min(KNIT_W, to + 1));
    }
  });
  return on;
}

/** Is every spot of it on the fabric? */
const isOnIt = (spots: readonly Spot[]): boolean => spots.every(([x, y]) => x >= 0 && y >= 0 && x <= KNIT_W && y <= KNIT_H);

/** The pieces that can't be cut out as they lie: over the edge of the fabric, or on another piece. */
export function wrongIn({ shape, lay }: Pick<Cut, 'shape' | 'lay'>): Set<PieceId> {
  const wrong = new Set<PieceId>();
  const on = new Map<number, PieceId>();
  for (const id of piecesOf(shape)) {
    const at = lay[id];
    const spots = at ? lyingAt(shape, id, at) : [];
    if (!at || !isOnIt(spots)) wrong.add(id);
    for (const [y, from, to] of rowsOf(spots)) {
      for (let x = from; x <= to; x++) {
        const other = on.get(y * 1000 + x);
        if (other) wrong.add(other).add(id);
        else on.set(y * 1000 + x, id);
      }
    }
  }
  return wrong;
}

/** How much of the fabric is in the garment, 0 to 1. */
export const yieldOf = ({ shape }: Pick<Cut, 'shape'>): number => piecesOf(shape).reduce((sum, id) => sum + areaOf(outlineOf(shape, id).spots), 0) / (KNIT_W * KNIT_H);

const bits = (n: number): number => n.toString(2).replace(/0/g, '').length;

/** AUTO NEST: put the pieces so that all of them can be cut out, upright where there is room for that; null where they don't fit,
 *  in whatever order they are put there. */
export function nest(shape: Shape): Partial<Record<PieceId, Lay>> | null {
  // (The biggest first. Both sleeves are the same.)
  const ids = piecesOf(shape).sort((a, b) => areaOf(outlineOf(shape, b).spots) - areaOf(outlineOf(shape, a).spots));
  const [left, right] = [ids.indexOf('left'), ids.indexOf('right')];
  const QUARTER = 90 / TURN;
  // Each of them turned both ways, by its rows, and how far its middle has to be from the edges.
  const ways = ids.map((id) => [0, QUARTER].map((turn) => {
    const spots = lyingAt(shape, id, { x: 0, y: 0, turn });
    const far = (axis: 0 | 1): [number, number] => [-Math.min(...spots.map((spot) => spot[axis])), Math.max(...spots.map((spot) => spot[axis]))];
    return { turn, rows: rowsOf(spots), x: far(0), y: far(1) };
  }));
  const taken = new Uint8Array(KNIT_W * KNIT_H);
  const lay: Partial<Record<PieceId, Lay>> = {};
  /** Put the ones that are still `open`, each where there is room for it first. */
  const put = (open: readonly number[], sideways: number): boolean => open.length === 0 || open.some((i) => {
    if (i === right && open.includes(left)) return false;
    const way = ways[i][(sideways >> i) & 1];
    const isFree = (x: number, y: number): boolean => way.rows.every(([row, from, to]) => {
      for (let at = (row + y) * KNIT_W + from + x, end = at + to - from; at <= end; at++) if (taken[at]) return false;
      return true;
    });
    const fill = (x: number, y: number, by: 0 | 1): void => { for (const [row, from, to] of way.rows) taken.fill(by, (row + y) * KNIT_W + from + x, (row + y) * KNIT_W + to + x + 1); };
    for (let y = Math.ceil(way.y[0]); y <= KNIT_H - way.y[1]; y++) {
      for (let x = Math.ceil(way.x[0]); x <= KNIT_W - way.x[1]; x++) {
        if (!isFree(x, y)) continue;
        fill(x, y, 1);
        lay[ids[i]] = { x, y, turn: way.turn };
        if (put(open.filter((other) => other !== i), sideways)) return true;
        fill(x, y, 0);
        return false;
      }
    }
    return false;
  });
  // (All upright, then with more and more of them on their side.)
  const turns = Array.from({ length: 2 ** ids.length }, (_, i) => i).filter((mask) => left < 0 || ((mask >> left) & 1) >= ((mask >> right) & 1)).sort((a, b) => bits(a) - bits(b));
  return turns.some((sideways) => put(ids.map((_, i) => i), sideways)) ? lay : null;
}
