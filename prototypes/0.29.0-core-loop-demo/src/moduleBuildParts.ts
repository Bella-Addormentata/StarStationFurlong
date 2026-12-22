/**
 * 🏗️ The pieces a new module is put together from, in the order they go up:
 * Dorkmo's four pictures (2026-12-22) as a parts list. moduleBuild.ts has the
 * steps' labor and materials; moduleBuildView.ts draws these pieces.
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
 * Everything is in the module's own frame, the one its finished hull is
 * drawn in (moduleHullParts.ts, which has the outside of it): the middle of
 * the floor at the origin, the barrel along z. The work starts at the door the
 * module hangs on and moves away from the station.
 *
 * Geometry only: no DOM, nothing drawn. Pinned by moduleBuildParts.test.ts.
 */

import * as THREE from 'three';
import type { DoorWall } from './doorLayoutDoc';
import {
  AXIS_Y, OUT, PLATE, RING_OUTER, SIDES_UP, STANDARD, V, angleOf, bellowsAt, corner as cornerOf, dockingRing, doorway, endOf, endPanels,
  hullCells, hullFittings, lay, portAt, rim, ringPlate, run, sheet, type HullCell, type HullEnd, type Piece,
} from './moduleHullParts';

/** Where a welding arm stands: a point on a piece already in place, and the
 *  way up from it. */
export interface Foot {
  at: THREE.Vector3;
  up: THREE.Vector3;
}

export interface BuildPart extends Piece {
  /** The step it goes up in, from 0. */
  step: number;
  seam: boolean;
  /** Where the arm stands: for each loose weld, or once for a seam. */
  feet: Foot[];
  look: number;
}

const HALF = STANDARD.long;
/** Beam thickness. */
const BEAM = 0.36;
/** Where the ribs stand. */
const RIBS = [-5.8, -1.93, 1.93, 5.8];
/** The octagon's corners from the keel up, left and right in turn. */
const CORNERS_UP = [7, 6, 0, 5, 1, 4, 2, 3];

const UP = V(0, 1, 0);

/** Corner `i`, `inset` metres inside the hull. */
const corner = (i: number, inset: number, z: number) => cornerOf(STANDARD, i, inset, z);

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

/** Every piece of a module hanging on the door at `wall`, `lateral` metres
 *  along it, in building order. */
export function modulePieces(wall: DoorWall, lateral: number): BuildPart[] {
  const birth = { wall, lateral };
  const door = doorway(STANDARD, birth);
  const onEnd = door.inward.z !== 0;
  /** The end the work starts from, and the other one. */
  const [near, far] = (door.inward.z < 0 ? [1, -1] as const : [-1, 1] as const).map((sign) => endOf(STANDARD, sign, [birth]));
  /** How far into the module a point is, from its door. */
  const depth = (p: THREE.Vector3) => p.clone().sub(door.at).dot(door.inward);
  const middleOf = (d: Piece) => (d.path ? d.path[Math.floor(d.path.length / 2)].clone() : new THREE.Vector3().setFromMatrixPosition(d.place));
  /** From the door inwards; pieces as deep as each other keep their order. */
  const inwards = (pieces: Piece[]) => pieces
    .map((d, i) => ({ d, i, at: Math.round(depth(middleOf(d)) * 4) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map((x) => x.d);

  const spokes = (end: HullEnd): Piece[] => CORNERS_UP.map((i) => beam(
    rim(end, angleOf(STANDARD, end, i), RING_OUTER - 0.05, end.sign * (HALF - 0.2)),
    corner(i, PLATE + BEAM / 2, end.sign * (HALF - 0.2)),
    V(0, 0, end.sign), 0.26,
  ));

  // ── 1. FRAME ──
  const ribs = RIBS.flatMap((z) => SIDES_UP.map((side) => beam(
    corner(side, PLATE + BEAM / 2, z), corner((side + 1) % 8, PLATE + BEAM / 2, z), OUT[side],
  )));
  const longerons = RIBS.slice(1).flatMap((z, k) => CORNERS_UP.map((i) => beam(
    corner(i, PLATE + BEAM / 2, RIBS[k] + BEAM / 2), corner(i, PLATE + BEAM / 2, z - BEAM / 2),
    [OUT[0], OUT[0], UP, UP, OUT[4], OUT[4], OUT[6], OUT[6]][i], 0.24,
  )));
  const jigAt = door.at.clone().setY(AXIS_Y);
  const truss: Piece[] = [0, 1, 2].map((i) => {
    const a = jigAt.clone().addScaledVector(door.inward, 0.4 + i * 3.8);
    const b = a.clone().addScaledVector(door.inward, 3.8);
    return { ...beam(a, b, UP, 0.95), shape: 'truss', jig: true };
  });
  const slack = [0, 1].map((i) => slung(corner(2 + i, 0.4, RIBS[1]), corner(i === 0 ? 1 : 4, 0.4, RIBS[2]), 1.1, i));
  const frame = [portAt(STANDARD, birth), ...(onEnd ? [dockingRing(STANDARD, near)] : []), ...truss, ...inwards([...ribs, ...longerons]), ...slack];

  // ── 2. RINGS AND FLOOR ──
  const FLOOR = -0.14;
  const joists = RIBS.flatMap((z) => [-1, 1].map((s) => beam(V(0, FLOOR, z), V(s * (HALF - 0.4), FLOOR, z), UP, 0.22)));
  const stringers = RIBS.slice(1).map((z, k) => beam(V(0, FLOOR, RIBS[k] + 0.11), V(0, FLOOR, z - 0.11), UP, 0.22));
  const grates = [0, 1, 2, 3, 4, 5].flatMap((row) => [-4.2, -1.4, 1.4, 4.2].map((x) =>
    sheet('grate', V(x, 0, -4.83 + row * 1.933), UP, [2.76, 0.05, 1.89], 0, V(1, 0, 0))));
  const rings = [near, far].flatMap((end) => [
    ...(onEnd && end === near ? [] : [dockingRing(STANDARD, end)]),
    ...spokes(end),
  ]);
  const floor = [...rings, ...inwards([...joists, ...stringers]), ...inwards(grates)];

  // ── 3. HULL AND WIRING ──
  const cells = hullCells(STANDARD);
  const pipes = [-1, 1].flatMap((s) => [0.45, 0.8].flatMap((y) => RIBS.slice(1).map((z, k) =>
    run('pipe', [V(s * 5.45, y, RIBS[k]), V(s * 5.45, y, z)], V(-s, 0, 0)))));
  const wires = [
    slung(corner(1, 0.45, -5.6), corner(1, 0.45, -2.2), 0.8, 0),
    slung(corner(4, 0.45, -5.6), corner(4, 0.45, -2.1), 1.1, 1),
    slung(corner(2, 0.45, -5.5), corner(3, 0.45, -3.6), 1.0, 1),
    slung(corner(1, 0.45, 2.1), corner(1, 0.45, 5.6), 1.1, 1),
    slung(corner(4, 0.45, 2.2), corner(4, 0.45, 5.6), 0.8, 0),
    slung(corner(2, 0.45, 3.4), corner(3, 0.45, 5.5), 1.2, 0),
  ];
  const hull = [...inwards(pipes), ...inwards(wires), ...plated(cells.filter((c) => c.end === 0))];

  // ── 4. FIT-OUT ──
  const closed = (end: HullEnd) => [
    ...plated(cells.filter((c) => c.end === end.sign)),
    ...(onEnd && end === near ? [ringPlate(STANDARD, end)] : []),
    ...endPanels(STANDARD, end),
  ];
  const bellows = (onEnd ? [far] : [near, far]).map((end) => bellowsAt(STANDARD, end));
  const fitOut = [...closed(near), ...closed(far), ...hullFittings(STANDARD, [birth]), ...bellows];

  return withFeet([frame, floor, hull, fitOut]);
}

/** How far from its weld an arm likes to stand. */
const REACH = 2.4;

/** Give each piece its arms' standing places: on a beam that is up already,
 *  about an arm's reach from the weld. The very first pieces have none yet,
 *  and an arm stands on the first beam of the truss. */
function withFeet(steps: Piece[][]): BuildPart[] {
  const feet: Foot[] = [];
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
  const first = steps[0].find((d) => d.shape === 'truss')!;
  const standOn = (d: Piece) => {
    const x = new THREE.Vector3();
    const y = new THREE.Vector3();
    const z = new THREE.Vector3();
    d.place.extractBasis(x, y, z);
    const up = y.clone().normalize();
    at.setFromMatrixPosition(d.place).addScaledVector(y, 0.5);
    for (const k of [-0.25, 0.25]) feet.push({ at: at.clone().addScaledVector(x, k), up });
  };
  standOn(first);
  steps.forEach((drafts, step) => {
    for (const d of drafts) {
      const welds = d.seam ? [d.welds.reduce((s, w) => s.add(w), V(0, 0, 0)).divideScalar(d.welds.length)] : d.welds;
      out.push({ ...d, step, look: d.look ?? 0, seam: d.seam ?? false, feet: welds.map(nearest) });
      if (d.shape === 'beam') standOn(d);
    }
    // The truss is gone from here on.
    if (step === 0) feet.splice(0, 2);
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
