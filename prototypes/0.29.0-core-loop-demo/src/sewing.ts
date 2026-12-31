/**
 * ✂️ The SEWING BENCH: a roll of fabric is cut into the pieces of a garment there, and those are sewn together, all by hand
 * (Dorkmo, 2026-12-30: "Perhaps we could cut the fabric by hand, or use a fabric cutting machine if available? Then we could
 * see[w] the pieces by hand?").
 *
 * The scissors follow the pointer along a chalk line, all around each piece. How far off that line they went is on the
 * garment for good, as a hem that is not quite even: less so for who has done it often (TAILORING). A seam is sewn from hole
 * to hole. Nothing of it can fail, and it can be left and taken up again at any time.
 *
 * How it is on the bench is in the room for everybody to see (sewingDoc.ts); this is what it is, and how it is done.
 * Pure: no DOM, no docs, no three.js. Pinned by sewing.test.ts.
 */

import { asNamed, isCrate, type Named } from './crates';
import { EDGE_SPOTS, OFF_MOST, PIECE_NAMES, asCut, isInside, outlineOf, piecesOf, shapeKey, wrongIn, type Cut, type Garment, type PieceId, type Shape, type Spot } from './garment';
import { asKnit, type Knit } from './knit';
import type { Materials } from './moduleBuild';
import type { SuitLayer } from './suitCut';
import { LAYERS } from './suitLayers';

/** What is on a bench: whose it is, since when, ms, out of which roll (the crate that it is in), and what it is to be. */
export interface Sewing {
  by: Named;
  at: number;
  roll: string;
  knit: Knit;
  cut: Cut;
}

/** How far it is: which pieces are cut out, how far off the line those that were cut by hand, and how many of its seams are
 *  sewn. `at` is that of what it belongs to. */
export interface Stage {
  at: number;
  cut: PieceId[];
  edges: Partial<Record<PieceId, readonly number[]>>;
  sewn: number;
  /** 👩‍🚀 What goes into a layer of a space suit is in it (suitLayers.ts). */
  lined?: true;
  /** ⚙️ A FABRIC CUTTER is at the other pieces, since then, ms (cutBy). */
  cutter?: { id: string; at: number };
}
export const noStage = (at: number): Stage => ({ at, cut: [], edges: {}, sewn: 0 });

/** What is on a bench by the record of it, or null for anything else, or a garment that can't be cut out of a roll. */
export function asSewing(value: unknown): Sewing | null {
  const { by, at, roll, knit: made, cut: drawn } = (value ?? {}) as Partial<Record<keyof Sewing, unknown>>;
  const [who, knit, cut] = [asNamed(by), asKnit(made), asCut(drawn)];
  return who && knit && cut && Number.isFinite(at) && typeof roll === 'string' && isCrate(roll) && wrongIn(cut).size === 0 ? { by: who, at: at as number, roll, knit, cut } : null;
}

const isEdge = (value: unknown): value is number[] => Array.isArray(value) && value.length === EDGE_SPOTS && value.every((off) => Number.isFinite(off) && Math.abs(off as number) <= OFF_MOST);

/** How far that is, by the record of it: nothing is done yet where that says nothing of it. */
export function asStage(value: unknown, { at, cut: { shape } }: Pick<Sewing, 'at' | 'cut'>): Stage {
  const of = (value ?? {}) as Partial<Record<keyof Stage, unknown>>;
  if (of.at !== at) return noStage(at);
  const cut = piecesOf(shape).filter((id) => Array.isArray(of.cut) && of.cut.includes(id));
  const edges = Object.fromEntries(cut.flatMap((id): Array<[PieceId, number[]]> => {
    const edge = (of.edges as Partial<Record<PieceId, unknown>> | undefined)?.[id];
    return isEdge(edge) ? [[id, edge]] : [];
  }));
  const all = seamsOf(shape).length;
  const whole = cut.length === piecesOf(shape).length;
  const lined = whole && shape.suit !== undefined && of.lined === true;
  const sewn = whole && (lined || !shape.suit) && Number.isInteger(of.sewn) ? Math.min(all, Math.max(0, of.sewn as number)) : 0;
  const { id, at: since } = (of.cutter ?? {}) as Partial<Record<'id' | 'at', unknown>>;
  return { at, cut, edges, sewn, ...(lined && { lined }), ...(!whole && !shape.suit && typeof id === 'string' && Number.isFinite(since) && { cutter: { id, at: since as number } }) };
}

/** What there is to do next: a piece to cut out, 👩‍🚀 something to lay into a space suit, a seam to sew, or nothing any more. */
export type Next = { cut: PieceId } | { line: Materials } | { sew: Seam; no: number } | null;
export function nextOf({ cut: { shape } }: Pick<Sewing, 'cut'>, stage: Stage): Next {
  const piece = piecesOf(shape).find((id) => !stage.cut.includes(id));
  if (piece) return { cut: piece };
  if (shape.suit && !stage.lined) return { line: LAYERS[shape.suit].lining };
  const seam = seamsOf(shape)[stage.sewn];
  return seam ? { sew: seam, no: stage.sewn } : null;
}
/** How many things there are to do for it, and how many of them are done. */
export const stepsOf = ({ cut: { shape } }: Pick<Sewing, 'cut'>, stage: Stage): { done: number; all: number } =>
  ({ done: stage.cut.length + Number(stage.lined === true) + stage.sewn, all: piecesOf(shape).length + Number(shape.suit !== undefined) + seamsOf(shape).length });

/** What comes out of it. */
export const garmentOf = ({ by, cut, knit }: Sewing, { edges }: Stage): Garment => ({ cut, knit, by, ...(Object.keys(edges).length > 0 && { edges }) });

// ── The seams ────────────────────────────────────────────────────────────────

/** One seam: what it is called, on which piece it is shown, whether that is folded in the middle, and the holes that the needle
 *  goes through, one after the other, around the middle of the piece, in stitches. */
export interface Seam {
  name: string;
  piece: PieceId;
  folded: boolean;
  holes: Spot[];
}

/** So many holes along a line, from side to side of it, a little inside of the piece. */
function lace(line: readonly Spot[], n: number, inside: readonly Spot[]): Spot[] {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return Array.from({ length: n }, (_, k): Spot => {
    const at = ((k + 0.5) / n) * far.at(-1)!;
    const i = Math.max(1, far.findIndex((one) => one >= at));
    const part = (at - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1]);
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [x, y, long] = [ax + (bx - ax) * part, ay + (by - ay) * part, Math.hypot(bx - ax, by - ay) || 1];
    const [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
    const way = isInside(inside, [x + nx * 0.3, y + ny * 0.3]) ? 1 : -1;
    const deep = k % 2 === 0 ? 0.7 : 2.1;
    return [x + nx * way * deep, y + ny * way * deep];
  });
}

/** Holes in one seam. */
const HOLES = 12;
const seams = new Map<string, Seam[]>();
/** All the seams of one, in the order that they are sewn in: both sides, up to the shoulders, each sleeve, and the collar. */
export function seamsOf(shape: Shape): Seam[] {
  const key = shapeKey(shape);
  const had = seams.get(key);
  if (had) return had;
  /** The spots of a piece from the first of some that go on for a while, and the one after them. */
  const run = (id: PieceId, part: 'side' | 'neck', which: 0 | 1): Spot[] => {
    const { spots, parts } = outlineOf(shape, id);
    const starts = parts.flatMap((one, i) => (one === part && parts[i - 1] !== part ? [i] : []));
    const from = starts[which];
    const end = parts.findIndex((one, i) => i > from && one !== part);
    return [...spots.slice(from, end < 0 ? undefined : end), spots[(end < 0 ? spots.length : end) % spots.length]];
  };
  const of = (name: string, piece: PieceId, line: readonly Spot[], folded = false): Seam => ({ name, piece, folded, holes: lace(line, HOLES, outlineOf(shape, piece).spots) });
  const all = shape.suit ? suitSeams(shape.suit, of, run, (piece) => outlineOf(shape, piece).spots) : [
    of('ONE SIDE', 'front', run('front', 'side', 0)),
    // (That goes up the other side.)
    of('THE OTHER SIDE', 'front', run('front', 'side', 1)),
    ...piecesOf(shape).flatMap((id) => (id === 'left' || id === 'right' ? [of(PIECE_NAMES[id], id, run(id, 'side', 0), true)] : id === 'collar' ? [of(PIECE_NAMES[id], id, run(id, 'neck', 0))] : [])),
  ];
  if (seams.size > 200) seams.clear();
  seams.set(key, all);
  return all;
}

/** 👩‍🚀 Those of a layer of a space suit: what is laid into it is sewn on first, all the way down its front and its back, from side to side
 *  as cooling tubes go. Then the seams, as with any garment, and what holds the air in has each of them twice. */
function suitSeams(
  layer: SuitLayer, of: (name: string, piece: PieceId, line: readonly Spot[], folded?: boolean) => Seam, run: (id: PieceId, part: 'side' | 'neck', which: 0 | 1) => Spot[], outline: (piece: PieceId) => readonly Spot[],
): Seam[] {
  const sides = [
    of('ONE SIDE', 'front', run('front', 'side', 0)), of('THE OTHER SIDE', 'front', run('front', 'side', 1)),
    ...(['left', 'right', 'leftLeg', 'rightLeg'] as const).map((id) => of(PIECE_NAMES[id], id, run(id, 'side', 0), true)),
  ];
  if (layer === 'pressure') return [...sides, ...sides.map((seam): Seam => ({ ...seam, name: `${seam.name}, ONCE MORE` }))];
  const what = layer === 'cooling' ? 'THE WATER TUBES' : 'THE INSULATION';
  return [...(['front', 'back'] as const).map((piece): Seam => ({ name: `${what}, ${PIECE_NAMES[piece]}`, piece, folded: false, holes: snake(outline(piece)) })), ...sides];
}
/** From side to side of a piece, and down it. */
function snake(outline: readonly Spot[], rows = 6): Spot[] {
  const [top, bottom] = [Math.min(...outline.map(([, y]) => y)), Math.max(...outline.map(([, y]) => y))];
  return Array.from({ length: rows }, (_, row): Spot[] => {
    const y = top + ((row + 1.1) / (rows + 0.9)) * (bottom - top);
    const half = Math.min(...outline.filter(([x, at]) => x > 0 && Math.abs(at - y) < 1).map(([x]) => x)) - 1.8;
    const line = [-1, -0.33, 0.33, 1].map((u): Spot => [u * half, y]);
    return row % 2 === 0 ? line : line.reverse();
  }).flat();
}

// ── Cutting by hand ──────────────────────────────────────────────────────────

/** How far off the line the scissors still cut, and how far ahead on it they may jump, in stitches. */
export const REACH = 2.4;
const AHEAD = 4;
/** The line, a spot for each so much of it. */
const FINE = 0.25;

export interface Cutting {
  /** Where the cut has begun, and where it goes on, on the fabric; null before that. */
  readonly from: Spot | null;
  readonly at: Spot | null;
  /** How much of the line is cut, 0 to 1. */
  readonly part: number;
  /** The scissors are too far off the line, and wait where they were. */
  readonly lost: boolean;
  readonly done: boolean;
  /** Where it was cut, from the beginning to now. */
  readonly path: readonly Spot[];
  /** The pointer goes down here: it takes up the cut where that ends, or begins it anywhere on the line. False if it is at
   *  neither. */
  press(at: Spot): boolean;
  move(at: Spot): void;
  lift(): void;
  /** How far off the line it was, in stitches, outwards, for so many spots around the piece from the first of its outline. */
  edge(): number[];
}

/** Cut along this line, that closes. */
export function createCutting(outline: readonly Spot[]): Cutting {
  // The line in small steps, each as long as the others.
  const far = [0];
  outline.forEach(([x, y], i) => { const [a, b] = outline[(i + 1) % outline.length]; far.push(far[i] + Math.hypot(a - x, b - y)); });
  const long = far.at(-1)!;
  const n = Math.max(EDGE_SPOTS, Math.round(long / FINE));
  let on = 0;
  const line = Array.from({ length: n }, (_, k): Spot => {
    const at = (k / n) * long;
    while (far[on + 1] < at) on++;
    const part = (at - far[on]) / Math.max(1e-9, far[on + 1] - far[on]);
    const [[ax, ay], [bx, by]] = [outline[on], outline[(on + 1) % outline.length]];
    return [ax + (bx - ax) * part, ay + (by - ay) * part];
  });
  const step = long / n;
  const spot = (i: number): Spot => line[((i % n) + n) % n];
  const off = new Map<number, number>();
  const apart = ([ax, ay]: Spot, [bx, by]: Spot): number => Math.hypot(ax - bx, ay - by);

  let start = 0;
  /** Which way around, once that is known, and how many of the small steps are cut. */
  let [way, cut] = [0 as -1 | 0 | 1, 0];
  let [begun, held, lost] = [false, false, false];
  let last: Spot = [0, 0];
  let path: Spot[] = [];

  /** The scissors are here now. */
  const to = (at: Spot): void => {
    if (cut >= n) return;
    const best = (dir: 1 | -1): { i: number; far: number } => {
      let found = { i: 0, far: Infinity };
      // (Not over the end, where the line begins again.)
      for (let i = 0; i <= Math.min(AHEAD / step, n - cut); i++) {
        const away = apart(at, spot(start + dir * (cut + i)));
        if (away < found.far - 1e-9) found = { i, far: away };
      }
      return found;
    };
    if (way === 0) {
      const [on, back] = [best(1), best(-1)];
      if (Math.max(on.i, back.i) * step < 0.5) return;
      way = on.far <= back.far ? 1 : -1;
    }
    const { i, far: away } = best(way);
    lost = away > REACH;
    if (lost || i === 0) return;
    const end = cut + i;
    // Outwards or inwards?
    const now = away * (isInside(outline, at) ? -1 : 1);
    const from = off.get(cut) ?? now;
    for (let k = 1; k <= i; k++) off.set(cut + k, from + ((now - from) * k) / i);
    if (cut === 0) off.set(0, now);
    cut = end;
    path.push(at);
    // (The last bit goes by itself.)
    if ((n - cut) * step < 1) {
      for (let k = cut + 1; k < n; k++) off.set(k, now);
      cut = n;
      path.push(path[0]);
    }
  };

  return {
    get from() { return begun ? spot(start) : null; },
    get at() { return begun ? spot(start + way * cut) : null; },
    get part() { return cut / n; },
    get lost() { return held && lost; },
    get done() { return cut >= n; },
    get path() { return path; },
    press(at) {
      if (cut >= n) return false;
      if (!begun || cut === 0) {
        const near = line.reduce((found, one, i) => (apart(at, one) < apart(at, line[found]) ? i : found), 0);
        if (apart(at, line[near]) > REACH) return false;
        [start, way, begun, path] = [near, 0, true, [at]];
        off.clear();
      } else if (apart(at, spot(start + way * cut)) > REACH) return false;
      [held, lost, last] = [true, false, at];
      return true;
    },
    move(at) {
      if (!held) return;
      // (A quick hand is in few places: go through all between.)
      const steps = Math.max(1, Math.ceil(apart(last, at) / 0.4));
      const [ax, ay] = last;
      for (let k = 1; k <= steps; k++) to([ax + ((at[0] - ax) * k) / steps, ay + ((at[1] - ay) * k) / steps]);
      last = at;
    },
    lift() { [held, lost] = [false, false]; },
    edge() {
      const wide = Math.max(1, Math.round(n / EDGE_SPOTS / 2));
      const at = (i: number): number => {
        // (That spot of the line, counted from where the cut has begun.)
        const k = ((way >= 0 ? i - start : start - i) % n + n) % n;
        return off.get(k) ?? 0;
      };
      return Array.from({ length: EDGE_SPOTS }, (_, spotNo) => {
        const mid = Math.round((spotNo / EDGE_SPOTS) * n);
        let sum = 0;
        for (let i = -wide; i <= wide; i++) sum += at(mid + i);
        return held2(sum / (2 * wide + 1));
      });
    },
  };
}
const held2 = (off: number): number => Math.round(Math.min(OFF_MOST, Math.max(-OFF_MOST, off)) * 100) / 100;

/** 🧵 What a hand that has TAILORING so far makes of that: nearly all of it goes at 100. 🔧 `times`: what its shears make of
 *  it (tools.ts strayWith). */
export const steadied = (edge: readonly number[], level: number, times = 1): number[] => edge.map((off) => held2(off * times * (1 - (0.9 * level) / 100)));

/** How far off the line that is, in stitches, all in all. */
export const offOf = (edge: readonly number[]): number => edge.reduce((sum, off) => sum + Math.abs(off), 0) / Math.max(1, edge.length);

// ── Cutting by machine ───────────────────────────────────────────────────────

/** ⚙️ What a FABRIC CUTTER cuts in a second, in stitches, and how long it takes from one piece to the next, s. */
export const CUTTER_SPEED = 4;
const BETWEEN = 2;

/** How far a machine is with the pieces that nobody has cut out by hand: which of them are done, which it is at, how far around
 *  that, and all of it from 0 to 1. The same in every game, by when it began. */
export interface ByMachine { done: PieceId[]; now: PieceId | null; around: number; part: number; left: number }
export function cutBy({ cut: { shape } }: Pick<Sewing, 'cut'>, stage: Stage, now: number): ByMachine | null {
  if (!stage.cutter) return null;
  const secs = piecesOf(shape).filter((id) => !stage.cut.includes(id)).map((id) => [id, aroundOf(shape, id) / CUTTER_SPEED] as const);
  const all = secs.reduce((sum, [, long]) => sum + BETWEEN + long, 0);
  const gone = Math.max(0, (now - stage.cutter.at) / 1000);
  const [done, rest] = [[] as PieceId[], { t: gone }];
  for (const [id, long] of secs) {
    if (rest.t < BETWEEN + long) return { done, now: id, around: Math.max(0, rest.t - BETWEEN) / long, part: gone / all, left: (all - gone) * 1000 };
    rest.t -= BETWEEN + long;
    done.push(id);
  }
  return { done, now: null, around: 0, part: 1, left: 0 };
}
/** All the way around a piece, in stitches. */
function aroundOf(shape: Shape, id: PieceId): number {
  const { spots } = outlineOf(shape, id);
  return spots.reduce((sum, [x, y], i) => sum + Math.hypot(spots[(i + 1) % spots.length][0] - x, spots[(i + 1) % spots.length][1] - y), 0);
}
/** So much of a line that closes, from its first spot on: what a machine has cut of it. */
export function lineTo(line: readonly Spot[], part: number): Spot[] {
  const far = [0];
  line.forEach(([x, y], i) => { const [a, b] = line[(i + 1) % line.length]; far.push(far[i] + Math.hypot(a - x, b - y)); });
  const to = Math.min(1, Math.max(0, part)) * far.at(-1)!;
  const i = Math.max(0, far.findIndex((one, k) => k > 0 && one >= to) - 1);
  const [[ax, ay], [bx, by], on] = [line[i], line[(i + 1) % line.length], (to - far[i]) / Math.max(1e-9, far[i + 1] - far[i])];
  return [...line.slice(0, i + 1), [ax + (bx - ax) * on, ay + (by - ay) * on]];
}

/** What is left as a machine stops, or is done: the pieces that it had cut out by then are, all along their lines. */
export function stopped(sewing: Pick<Sewing, 'cut'>, stage: Stage, now: number): Stage {
  const { cutter: _, ...rest } = stage;
  return { ...rest, cut: piecesOf(sewing.cut.shape).filter((id) => stage.cut.includes(id) || cutBy(sewing, stage, now)?.done.includes(id)) };
}

// ── Sewing by hand ───────────────────────────────────────────────────────────

/** How near the needle has to come to a hole, in stitches. */
export const HOLE_REACH = 1.3;

export interface Stitching {
  /** How many holes the thread went through. */
  readonly through: number;
  readonly done: boolean;
  /** The needle, with the thread on it, goes from here to there. */
  press(at: Spot): void;
  move(at: Spot): void;
  lift(): void;
}

export function createStitching(holes: readonly Spot[]): Stitching {
  let [through, held] = [0, false];
  let last: Spot = [0, 0];
  const at = ([x, y]: Spot): void => {
    while (through < holes.length && Math.hypot(holes[through][0] - x, holes[through][1] - y) <= HOLE_REACH) through++;
  };
  return {
    get through() { return through; },
    get done() { return through >= holes.length; },
    press(spot) {
      [held, last] = [true, spot];
      at(spot);
    },
    move(spot) {
      if (!held) return;
      const [[ax, ay], steps] = [last, Math.max(1, Math.ceil(Math.hypot(spot[0] - last[0], spot[1] - last[1]) / 0.5))];
      for (let k = 1; k <= steps; k++) at([ax + ((spot[0] - ax) * k) / steps, ay + ((spot[1] - ay) * k) / steps]);
      last = spot;
    },
    lift() { held = false; },
  };
}
