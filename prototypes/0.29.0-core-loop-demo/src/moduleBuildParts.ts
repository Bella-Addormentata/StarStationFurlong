/**
 * 🏗️ The pieces a module of any size is put together from, in the order they
 * go up: Dorkmo's four pictures (2026-12-22) as a parts list. Taken apart, it
 * comes down in the same order backwards. The rings that make a module longer
 * go up like that too, and come out backwards to make it shorter.
 * moduleBuild.ts has the steps' labor and materials; moduleBuildView.ts draws
 * these pieces.
 *
 *  1. FRAME: octagon ribs and the beams between them, held on a lattice truss
 *     that comes off again when the frame is whole;
 *  2. RINGS AND FLOOR: a docking ring on spokes at each end, the floor beams
 *     and their grating;
 *  3. HULL AND WIRING: pipes and cables, then insulation and riveted plates
 *     round the middle, the end bays still open;
 *  4. FIT-OUT: the end bays and the ends closed, portholes, the side door,
 *     boxes, antennas, copper pipes and the bellows.
 *
 * Everything is in the barrel's own frame, the one the finished hull is drawn
 * in (moduleHullParts.ts, which has the outside of it): the middle of the
 * floor at the origin, the barrel along z. The work starts at the door the
 * module hangs on and moves away from the station.
 *
 * Geometry only: no DOM, nothing drawn. Pinned by moduleBuildParts.test.ts.
 */

import * as THREE from 'three';
import {
  AXIS_Y, OUT, PLATE, RING_OUTER, SIDES_UP, STANDARD, V, angleOf, bellowsAt, corner, dockingRing, doorway, endOf, endPanels, hullCells, hullFittings,
  lay, onSide, portAt, rim, ringPlate, ringScale, run, setsAlong, sheet, within, type Barrel, type HullCell, type HullDoor, type HullEnd, type Piece,
} from './moduleHullParts';

/** Where a welding arm stands: a point on a piece already in place, and the
 *  way up from it. */
export interface Foot {
  at: THREE.Vector3;
  up: THREE.Vector3;
}

/** How far off the hull an arm stands and welds on the module the room itself
 *  is in. Its foot and its torch reach a little deeper (moduleBuildView.ts), and
 *  must not come through the room's walls, which are in the hull's plane. */
export const OFF_WALL = 0.15;

export interface BuildPart extends Piece {
  /** The step it goes up in, from 0, and in which part of that (all of it if
   *  it doesn't say). */
  step: number;
  during?: readonly [number, number];
  seam: boolean;
  /** Where the arm stands: for each loose weld, or once for a seam. */
  feet: Foot[];
  look: number;
}

/** Beam thickness. */
const BEAM = 0.36;
/** The octagon's corners from the keel up, left and right in turn. */
const CORNERS_UP = [7, 6, 0, 5, 1, 4, 2, 3];

const UP = V(0, 1, 0);

/** A beam from `a` to `b`, `thick` metres square, facing `out`. */
function beam(a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3, thick = BEAM): Piece {
  const along = b.clone().sub(a);
  return {
    shape: 'beam',
    place: lay(a.clone().lerp(b, 0.5), along, out, [along.length(), thick, thick]),
    from: out.clone(),
    welds: [a.clone().addScaledVector(out, thick / 2), b.clone().addScaledVector(out, thick / 2)],
  };
}

/** A cable slung between two points. */
function slung(a: THREE.Vector3, b: THREE.Vector3, sag: number, look: number): Piece {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  return run('cable', [a, mid, b], UP, look);
}

/** Insulation goes on a little ahead of the plates over it. */
function plated(cells: readonly HullCell[]): Piece[] {
  const AHEAD = 3;
  const out: Piece[] = [];
  for (let i = 0; i < cells.length + AHEAD; i++) {
    if (i < cells.length) out.push(cells[i].blanket);
    if (i >= AHEAD) out.push(cells[i - AHEAD].plate);
  }
  return out;
}

/** `n` of the numbers from `from` to `to`, evenly spaced. */
const spread = (from: number, to: number, n: number): number[] =>
  Array.from({ length: n }, (_, k) => from + ((to - from) * k) / Math.max(1, n - 1));

/** The two numbers either side of each gap between `at`. */
const gaps = (at: readonly number[]): Array<readonly [number, number]> => at.slice(1).map((z, k) => [at[k], z]);

/** The middles of `size` metres shared out in pieces of about `piece`. */
function tiles(from: number, to: number, piece: number): { at: number[]; size: number } {
  const n = Math.max(1, Math.round((to - from) / piece));
  const size = (to - from) / n;
  return { at: Array.from({ length: n }, (_, k) => from + (k + 0.5) * size), size };
}

/** What the walled stretch of a barrel is made of, a list for each step: all
 *  of it but the ends, the doors and what the fit-out hangs on it. */
function stretch(b: Barrel): { frame: Piece[]; slack: Piece[]; floor: Piece[]; grates: Piece[]; pipes: Piece[]; wires: Piece[] } {
  const [from, to] = [b.from + 0.2, b.to - 0.2];
  // A rib about every four metres.
  const ribs = spread(from, to, Math.ceil((b.to - b.from) / 4) + 1);
  const inside = PLATE + BEAM / 2;
  const frame = [
    ...ribs.flatMap((z) => SIDES_UP.map((side) => beam(corner(b, side, inside, z), corner(b, (side + 1) % 8, inside, z), OUT[side]))),
    ...gaps(ribs).flatMap(([z0, z1]) => CORNERS_UP.map((i) => beam(
      corner(b, i, inside, z0 + BEAM / 2), corner(b, i, inside, z1 - BEAM / 2),
      [OUT[0], OUT[0], UP, UP, OUT[4], OUT[4], OUT[6], OUT[6]][i], 0.24,
    ))),
  ];
  const slack = [0, 1].map((i) => slung(corner(b, 2 + i, 0.4, ribs[1]), corner(b, i === 0 ? 1 : 4, 0.4, ribs[2]), 1.1, i));

  const FLOOR = -0.14;
  const side = b.wide - 0.4;
  const stringers = Math.max(1, Math.round((2 * b.wide) / 6) - 1);
  const floor = [
    ...ribs.flatMap((z) => [-1, 1].map((s) => beam(V(0, FLOOR, z), V(s * side, FLOOR, z), UP, 0.22))),
    ...tiles(-side, side, (2 * side) / stringers).at.flatMap((x) =>
      gaps(ribs).map(([z0, z1]) => beam(V(x, FLOOR, z0 + 0.11), V(x, FLOOR, z1 - 0.11), UP, 0.22))),
  ];
  const [across, along] = [tiles(-side, side, 2.9), tiles(from, to, 1.93)];
  const grates = along.at.flatMap((z) => across.at.map((x) =>
    sheet('grate', V(x, 0, z), UP, [across.size - 0.04, 0.05, along.size - 0.04], 0, V(1, 0, 0))));

  const pipes = [-1, 1].flatMap((s) => [0.45, 0.8].flatMap((y) => gaps(ribs).map(([z0, z1]) =>
    run('pipe', [V(s * (b.wide - 0.55), y, z0), V(s * (b.wide - 0.55), y, z1)], V(-s, 0, 0)))));
  const wires = setsAlong(b).flatMap((mid) => ([
    [1, -5.6, 1, -2.2, 0.8, 0], [4, -5.6, 4, -2.1, 1.1, 1], [2, -5.5, 3, -3.6, 1.0, 1],
    [1, 2.1, 1, 5.6, 1.1, 1], [4, 2.2, 4, 5.6, 0.8, 0], [2, 3.4, 3, 5.5, 1.2, 0],
  ] as const).map(([i, z0, j, z1, sag, look]) => slung(corner(b, i, 0.45, mid + z0), corner(b, j, 0.45, mid + z1), sag, look)))
    .filter((p) => within(b, p));
  return { frame, slack, floor, grates, pipes, wires };
}

/** Every piece of a module hanging on the door at `birth`, in building
 *  order. One with a cupola has none of its own at that end. */
export function modulePieces(b: Barrel, birth: HullDoor): BuildPart[] {
  const door = doorway(b, birth);
  const onEnd = door.inward.z !== 0;
  /** The end the work starts from, and the walled ones, that one first. */
  const near = endOf(b, door.inward.z < 0 ? 1 : -1, [birth]);
  const ends = [near, endOf(b, near.sign === 1 ? -1 : 1, [birth])].filter(({ sign }) => (sign < 0 ? b.from === -b.long : b.to === b.long));
  /** How far into the module a point is, from its door: what is off to the
   *  side of a door in a long wall is further, so the frame grows from there. */
  const depth = (p: THREE.Vector3) => {
    const to = p.clone().sub(door.at);
    const aside = onEnd ? 0 : Math.max(0, Math.abs(to.z) - STANDARD.long);
    return to.dot(door.inward) + aside;
  };
  /** From the door inwards; pieces as deep as each other keep their order. */
  const inwards = (pieces: Piece[]) => pieces
    .map((d, i) => ({ d, i, at: Math.round(depth(middleOf(d)) * 4) }))
    .sort((x, y) => x.at - y.at || x.i - y.i)
    .map((x) => x.d);

  const spokes = (end: HullEnd): Piece[] => CORNERS_UP.map((i) => beam(
    rim(end, angleOf(b, end, i), RING_OUTER * ringScale(b) - 0.05, end.sign * (b.long - 0.2)),
    corner(b, i, PLATE + BEAM / 2, end.sign * (b.long - 0.2)),
    V(0, 0, end.sign), 0.26,
  ));
  const parts = stretch(b);

  // ── 1. FRAME ──
  const jigAt = door.at.clone().setY(AXIS_Y);
  const reach = 2 * (onEnd ? b.long : b.wide) - 0.6;
  const truss = tiles(0.4, 0.4 + reach, 3.8);
  const jig: Piece[] = truss.at.map((t) => ({
    ...beam(jigAt.clone().addScaledVector(door.inward, t - truss.size / 2), jigAt.clone().addScaledVector(door.inward, t + truss.size / 2), UP, 0.95),
    shape: 'truss', jig: true,
  }));
  const frame = [portAt(b, birth), ...(onEnd ? [dockingRing(b, near)] : []), ...jig, ...inwards(parts.frame), ...parts.slack];

  // ── 2. RINGS AND FLOOR ──
  const rings = ends.flatMap((end) => [
    ...(onEnd && end === near ? [] : [dockingRing(b, end)]),
    ...spokes(end),
  ]);
  const floor = [...rings, ...inwards(parts.floor), ...inwards(parts.grates)];

  // ── 3. HULL AND WIRING ──
  const cells = hullCells(b);
  const hull = [...inwards(parts.pipes), ...inwards(parts.wires), ...plated(cells.filter((c) => !ends.some((end) => end.sign === c.end)))];

  // ── 4. FIT-OUT ──
  const closed = (end: HullEnd) => [
    ...plated(cells.filter((c) => c.end === end.sign)),
    ...(onEnd && end === near ? [ringPlate(b, end)] : []),
    ...endPanels(b, end),
  ];
  const bellows = ends.filter((end) => !(onEnd && end === near)).map((end) => bellowsAt(b, end));
  const fitOut = [...ends.flatMap(closed), ...hullFittings(b, [birth]), ...bellows];

  return withFeet([frame, floor, hull, fitOut], []);
}

/** ↔️ Of the step an end cap comes off or goes on in, how much goes on cutting
 *  or welding its seam. In the rest of it the cap is on its way. */
export const SEAM_WORK = 0.7;

/**
 * ↔️ A module getting longer at its end `sign`: the stretch of its new barrel
 * from `b.from` to `b.to` that goes in there. Six steps, as moduleBuild.ts has
 * them: the seam of the old end cut, the stretch put up like that much of a
 * whole module, and the seam of the new one welded. The cap between them is
 * moved as one (moduleLengthView.ts). A module getting shorter is the same
 * backwards. `doors`: the module's, whose sides its fittings keep off.
 */
export function ringPieces(b: Barrel, sign: 1 | -1, doors: readonly HullDoor[]): BuildPart[] {
  const [old, end] = sign > 0 ? [b.from, b.to] : [b.to, b.from];
  /** An arm stands on the hull this far short of the seam, one to a side. */
  const footing = (seam: number): Foot[] => SIDES_UP.map((side) => ({ at: onSide(b, side, 0, seam - sign * 1.4, OFF_WALL), up: OUT[side].clone() }));
  const seam = (step: number, z: number, during: readonly [number, number]): BuildPart[] => SIDES_UP.map((side, i) => ({
    shape: 'seam', place: new THREE.Matrix4(), from: OUT[side].clone(), seam: true, look: 0, step, during,
    welds: [corner(b, side, 0, z), corner(b, (side + 1) % 8, 0, z)], feet: [footing(z)[i]],
  }));
  /** From the old end out; pieces as far as each other keep their order. */
  const outwards = (pieces: Piece[]) => pieces
    .map((d, i) => ({ d, i, at: Math.round(sign * middleOf(d).z * 4) }))
    .sort((x, y) => x.at - y.at || x.i - y.i)
    .map((x) => x.d);
  const parts = stretch(b);
  const cells = hullCells(b);
  const last = (c: HullCell) => c.end === sign;
  return [
    ...seam(0, old, [0, SEAM_WORK]),
    ...withFeet([
      [],
      [...outwards(parts.frame), ...parts.slack],
      [...outwards(parts.floor), ...outwards(parts.grates)],
      [...outwards(parts.pipes), ...parts.wires, ...plated(cells.filter((c) => !last(c)))],
      [...plated(cells.filter(last)), ...hullFittings(b, doors)],
    ], footing(old)),
    ...seam(5, end, [1 - SEAM_WORK, 1]),
  ];
}

const middleOf = (d: Piece): THREE.Vector3 =>
  (d.path ? d.path[Math.floor(d.path.length / 2)].clone() : new THREE.Vector3().setFromMatrixPosition(d.place));

/** How far from its weld an arm likes to stand. */
const REACH = 2.4;

/** Give each piece its arms' standing places: on `ground`, or on a beam that is
 *  up already, about an arm's reach from the weld. The very first pieces of a
 *  whole module have neither, and an arm stands on the truss, as far as that
 *  is out. */
function withFeet(steps: Piece[][], ground: readonly Foot[]): BuildPart[] {
  const feet: Foot[] = [...ground];
  const at = new THREE.Vector3();
  const nearest = (weld: THREE.Vector3): Foot => {
    let best = feet[0];
    let miss = Infinity;
    for (const f of feet) {
      const d = Math.abs(f.at.distanceTo(weld) - REACH);
      if (d < miss) {
        miss = d;
        best = f;
      }
    }
    return best;
  };
  const out: BuildPart[] = [];
  const standOn = (d: Piece) => {
    const x = new THREE.Vector3();
    const y = new THREE.Vector3();
    const z = new THREE.Vector3();
    d.place.extractBasis(x, y, z);
    const up = y.clone().normalize();
    at.setFromMatrixPosition(d.place).addScaledVector(y, 0.5);
    for (const k of [-0.25, 0.25]) feet.push({ at: at.clone().addScaledVector(x, k), up });
  };
  const truss = steps[0].filter((d) => d.jig);
  if (truss.length > 0) standOn(truss[0]);
  steps.forEach((drafts, step) => {
    for (const d of drafts) {
      const welds = d.seam ? [d.welds.reduce((s, w) => s.add(w), V(0, 0, 0)).divideScalar(d.welds.length)] : d.welds;
      out.push({ ...d, step, look: d.look ?? 0, seam: d.seam ?? false, feet: welds.map(nearest) });
      if (d.shape === 'beam' || (d.jig && d !== truss[0])) standOn(d);
    }
    // The truss is gone from here on.
    if (step === 0) feet.splice(ground.length, 2 * truss.length);
  });
  return out;
}

/** How many pieces are in hand at once: one for each arm at work. */
export const MAX_ARMS = 4;

/**
 * How far piece `k` of a step's `count` is, 0 to 1, with `part` of the step
 * done and `arms` arms at it: each arm has a piece of its own, begun one
 * after the other, and the last one is done as the step is.
 */
export function pieceDone(k: number, count: number, part: number, arms: number): number {
  return THREE.MathUtils.clamp((part * (count + arms - 1) - k) / arms, 0, 1);
}

/** Of a piece's turn, how much goes on bringing it into place. */
export const SET_DOWN = 0.3;

/** Where the torch is on a piece `done` of the way, and which of its feet the
 *  arm stands on. */
export function torchAt(p: BuildPart, done: number, out: THREE.Vector3): { foot: Foot; welding: boolean } {
  const w = THREE.MathUtils.clamp((done - SET_DOWN) / (1 - SET_DOWN), 0, 0.9999);
  if (p.seam) {
    const at = w * (p.welds.length - 1);
    const i = Math.floor(at);
    out.copy(p.welds[i]).lerp(p.welds[i + 1], at - i);
    return { foot: p.feet[0], welding: done > SET_DOWN };
  }
  const i = Math.floor(w * p.welds.length);
  out.copy(p.welds[i]);
  return { foot: p.feet[i], welding: done > SET_DOWN };
}
