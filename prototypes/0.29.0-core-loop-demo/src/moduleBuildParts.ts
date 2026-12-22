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
 * Everything is in the module's own frame, the one its finished shell is
 * drawn in (octagonHull.ts): the middle of the floor at the origin, the barrel
 * along z. The work starts at the door the module hangs on and moves away
 * from the station.
 *
 * Geometry only: no DOM, nothing drawn. Pinned by moduleBuildParts.test.ts.
 */

import * as THREE from 'three';
import type { DoorWall } from './doorLayoutDoc';
import { computeOctagonProfile } from './hullSection';

export type PartShape =
  // Many alike, drawn as instances of one box or rod.
  | 'beam' | 'grate' | 'blanket' | 'plate' | 'pipe'
  // One by one.
  | 'port' | 'truss' | 'ring' | 'cap' | 'cable' | 'conduit' | 'porthole' | 'panel' | 'antenna' | 'sidedoor' | 'bellows';

/** Where a welding arm stands: a point on a piece already in place, and the
 *  way up from it. */
export interface Foot {
  at: THREE.Vector3;
  up: THREE.Vector3;
}

export interface BuildPart {
  shape: PartShape;
  /** The step it goes up in, from 0. */
  step: number;
  /** Its place: x runs along its length, y points out of it (off the hull),
   *  and the scale is its size in metres. */
  place: THREE.Matrix4;
  /** The way it is brought in from. */
  from: THREE.Vector3;
  /** Where it is welded, in turn. A seam is followed from point to point;
   *  loose welds are done one after the other. */
  welds: THREE.Vector3[];
  seam: boolean;
  /** Where the arm stands: for each loose weld, or once for a seam. */
  feet: Foot[];
  /** Which of its shape's drawings it is. */
  look: number;
  /** The line a cable or a pipe follows, or a panel's outline (the arc at the
   *  docking ring, then the two corners of the hull). */
  path?: THREE.Vector3[];
  /** The truss: it holds the frame up and comes off as the next step begins. */
  jig?: boolean;
}

/** A standard module's half-size (octagonHull.ts's 2×2 room). */
export const MODULE_BUILD_HALF = 6;
const HALF = MODULE_BUILD_HALF;
const PROFILE = computeOctagonProfile({ halfX: HALF, halfZ: HALF });
/** The barrel's axis is this high over the floor. */
const AXIS_Y = PROFILE.wallHeight / 2;

/** Beam and hull plate thickness. */
const BEAM = 0.36;
const PLATE = 0.08;
/** The docking rings: wide enough for the tube (3 m by 3.2 m) to pass. */
export const RING_INNER = 2.6;
export const RING_OUTER = 3.25;
/** Where the ribs stand. */
const RIBS = [-5.8, -1.93, 1.93, 5.8];
/** Hull plates come in columns of two metres and two rows to a side. */
const COLUMN = 2;
const ROWS = 2;

/** The octagon's sides from the keel up, left and right in turn. */
const SIDES_UP = [6, 5, 7, 4, 0, 3, 1, 2];
/** Its corners likewise. */
const CORNERS_UP = [7, 6, 0, 5, 1, 4, 2, 3];

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Z = V(0, 0, 1);
const UP = V(0, 1, 0);

/** Side `i`'s direction (from corner i to the next) and the way out of it. */
const ALONG = PROFILE.edges.map((e) => {
  const p = PROFILE.outline[e.from];
  const q = PROFILE.outline[e.to];
  return V(q.a - p.a, q.y - p.y, 0).normalize();
});
const OUT = ALONG.map((d) => V(-d.y, d.x, 0));

/** Corner `i`, `inset` metres inside the hull. */
function corner(i: number, inset: number, z: number): THREE.Vector3 {
  const p = PROFILE.outline[i];
  const k = inset / (1 + Math.SQRT1_2);
  const a = OUT[(i + 7) % 8];
  const b = OUT[i];
  return V(p.a - k * (a.x + b.x), p.y - k * (a.y + b.y), z);
}

/** A piece's place: `at` its middle, lying along `x`, facing `y`. */
function lay(at: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, size: readonly [number, number, number]): THREE.Matrix4 {
  const right = x.clone().normalize();
  const out = y.clone().addScaledVector(right, -y.dot(right)).normalize();
  return new THREE.Matrix4()
    .makeBasis(right, out, right.clone().cross(out))
    .scale(V(...size))
    .setPosition(at);
}

type Draft = Omit<BuildPart, 'step' | 'feet' | 'look' | 'seam'> & Partial<Pick<BuildPart, 'look' | 'seam'>>;

/** A beam from `a` to `b`, `thick` metres square, facing `out`. */
function beam(a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3, thick = BEAM): Draft {
  const along = b.clone().sub(a);
  return {
    shape: 'beam',
    place: lay(a.clone().lerp(b, 0.5), along, out, [along.length(), thick, thick]),
    from: out.clone(),
    welds: [a.clone().addScaledVector(out, thick / 2), b.clone().addScaledVector(out, thick / 2)],
  };
}

/** Which way along the hull a piece facing `out` lies, so that its picture is
 *  the right way up on either side of the module. */
const lengthwise = (out: THREE.Vector3) => (out.x > 0.1 ? V(0, 0, -1) : Z);

/** A flat piece welded round its edge. Its size is along the hull, its
 *  thickness, and across. */
function sheet(shape: PartShape, at: THREE.Vector3, out: THREE.Vector3, size: readonly [number, number, number], look = 0, x = lengthwise(out)): Draft {
  const place = lay(at, x, out, size);
  const rim = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]];
  return {
    shape, look, place, from: out.clone(), seam: true,
    welds: rim.map(([u, w]) => V(u, 0.5, w).applyMatrix4(place)),
  };
}

/** A pipe or cable along `path`. */
function run(shape: 'pipe' | 'cable' | 'conduit', path: THREE.Vector3[], out: THREE.Vector3, look = 0): Draft {
  return { shape, look, place: new THREE.Matrix4(), from: out.clone(), welds: [path[0], path[path.length - 1]], path };
}

/** A cable slung between two points. */
function slung(a: THREE.Vector3, b: THREE.Vector3, sag: number, look: number): Draft {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  return run('cable', [a, mid, b], UP, look);
}

/** The door the module hangs on, in its own frame. */
function birthDoor(wall: DoorWall, lateral: number): { at: THREE.Vector3; inward: THREE.Vector3 } {
  switch (wall) {
    case 'x+': return { at: V(HALF, 0, lateral), inward: V(-1, 0, 0) };
    case 'x-': return { at: V(-HALF, 0, lateral), inward: V(1, 0, 0) };
    case 'y+': return { at: V(lateral, 0, HALF), inward: V(0, 0, -1) };
    case 'y-': return { at: V(lateral, 0, -HALF), inward: V(0, 0, 1) };
  }
}

/** The hull plates of one row of side `side`: their first column and how many
 *  they span. Every other row starts with a narrow one, so the seams of the
 *  plated middle step in and out. */
function platesIn(side: number, row: number): Array<{ from: number; span: number; middle: boolean }> {
  const spans = (side + row) % 2 === 0 ? [2, 1, 1, 2] : [1, 2, 2, 1];
  let from = 0;
  return spans.map((span, i) => {
    const plate = { from, span, middle: i === 1 || i === 2 };
    from += span;
    return plate;
  });
}

/** One plate of the hull (its look: 0 single, 1 with a vent, 2 and 3 double),
 *  and the insulation under it, which shows round the edge of the plated part
 *  while the bay beside it is open. */
function plateAndBlanket(side: number, row: number, p: { from: number; span: number; middle: boolean }): { plate: Draft; blanket: Draft } {
  const start = PROFILE.outline[side];
  const end = PROFILE.outline[(side + 1) % 8];
  const width = Math.hypot(end.a - start.a, end.y - start.y) / ROWS;
  const length = p.span * COLUMN;
  const z = -HALF + p.from * COLUMN + length / 2;
  const at = V(start.a, start.y, z).addScaledVector(ALONG[side], (row + 0.5) * width);
  const out = OUT[side];
  // Past the plates of the middle, and short of the hull's end.
  const more = p.middle ? 0.36 : -0.3;
  const look = p.span === 2 ? 2 + ((side + row + p.from) % 2) : (side * 3 + row + p.from) % 4 === 0 ? 1 : 0;
  return {
    plate: sheet('plate', at.clone().addScaledVector(out, -PLATE / 2), out, [length - 0.03, PLATE, width - 0.03], look),
    blanket: sheet('blanket', at.clone().addScaledVector(out, -PLATE - 0.08).add(V(0, 0, (Math.sign(z) * more) / 2)), out, [length + more, 0.12, width], (side + row + p.from) % 2),
  };
}

/** Insulation goes on a little ahead of the plates over it. */
function plated(cells: Array<{ plate: Draft; blanket: Draft }>): Draft[] {
  const AHEAD = 3;
  const out: Draft[] = [];
  for (let i = 0; i < cells.length + AHEAD; i++) {
    if (i < cells.length) out.push(cells[i].blanket);
    if (i >= AHEAD) out.push(cells[i - AHEAD].plate);
  }
  return out;
}

/** Every piece of a module hanging on the door at `wall`, `lateral` metres
 *  along it, in building order. */
export function modulePieces(wall: DoorWall, lateral: number): BuildPart[] {
  const door = birthDoor(wall, lateral);
  const onEnd = door.inward.z !== 0;
  const nearEnd = onEnd ? -door.inward.z : -1;
  /** How far into the module a point is, from its door. */
  const depth = (p: THREE.Vector3) => p.clone().sub(door.at).dot(door.inward);
  const middleOf = (d: Draft) => (d.path ? d.path[Math.floor(d.path.length / 2)].clone() : new THREE.Vector3().setFromMatrixPosition(d.place));
  /** From the door inwards; pieces as deep as each other keep their order. */
  const inwards = (drafts: Draft[]) => drafts
    .map((d, i) => ({ d, i, at: Math.round(depth(middleOf(d)) * 4) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map((x) => x.d);

  /** The docking ring at one end stands round the module's door there, as far
   *  as the hull leaves room for it. */
  const ringX = (end: number) => (onEnd && end === nearEnd ? THREE.MathUtils.clamp(lateral, -2.2, 2.2) : 0);
  const rim = (end: number, angle: number, r: number, z: number) => V(ringX(end) + Math.cos(angle) * r, AXIS_Y + Math.sin(angle) * r, z);
  const ring = (end: number): Draft => {
    const out = V(0, 0, end);
    return {
      shape: 'ring', seam: true, from: out,
      place: lay(V(ringX(end), AXIS_Y, end * (HALF - 0.35)), V(1, 0, 0), out, [1, 1, 1]),
      welds: Array.from({ length: 9 }, (_, i) => rim(end, (i * Math.PI) / 4, RING_OUTER, end * (HALF - 0.3))),
    };
  };
  const angleOf = (end: number, i: number) => Math.atan2(PROFILE.outline[i].y - AXIS_Y, PROFILE.outline[i].a - ringX(end));
  const spokes = (end: number): Draft[] => CORNERS_UP.map((i) => beam(
    rim(end, angleOf(end, i), RING_OUTER - 0.05, end * (HALF - 0.2)),
    corner(i, PLATE + BEAM / 2, end * (HALF - 0.2)),
    V(0, 0, end), 0.26,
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
  const truss: Draft[] = [0, 1, 2].map((i) => {
    const a = jigAt.clone().addScaledVector(door.inward, 0.4 + i * 3.8);
    const b = a.clone().addScaledVector(door.inward, 3.8);
    return { ...beam(a, b, UP, 0.95), shape: 'truss', jig: true };
  });
  const port: Draft = {
    shape: 'port', seam: true, from: door.inward.clone(),
    place: lay(door.at.clone(), V(-door.inward.z, 0, door.inward.x), door.inward.clone().negate(), [1, 1, 1]),
    welds: [[-1.75, 0], [1.75, 0], [1.75, 3.5], [-1.75, 3.5], [-1.75, 0]].map(([side, y]) =>
      door.at.clone().add(V(-door.inward.z * side, y, door.inward.x * side))),
  };
  const slack = [0, 1].map((i) => slung(corner(2 + i, 0.4, RIBS[1]), corner(i === 0 ? 1 : 4, 0.4, RIBS[2]), 1.1, i));
  const frame = [port, ...(onEnd ? [ring(nearEnd)] : []), ...truss, ...inwards([...ribs, ...longerons]), ...slack];

  // ── 2. RINGS AND FLOOR ──
  const FLOOR = -0.14;
  const joists = RIBS.flatMap((z) => [-1, 1].map((s) => beam(V(0, FLOOR, z), V(s * (HALF - 0.4), FLOOR, z), UP, 0.22)));
  const stringers = RIBS.slice(1).map((z, k) => beam(V(0, FLOOR, RIBS[k] + 0.11), V(0, FLOOR, z - 0.11), UP, 0.22));
  const grates = [0, 1, 2, 3, 4, 5].flatMap((row) => [-4.2, -1.4, 1.4, 4.2].map((x) =>
    sheet('grate', V(x, 0, -4.83 + row * 1.933), UP, [2.76, 0.05, 1.89], 0, V(1, 0, 0))));
  const rings = (onEnd ? [nearEnd, -nearEnd] : [-1, 1]).flatMap((end) => [
    ...(onEnd && end === nearEnd ? [] : [ring(end)]),
    ...spokes(end),
  ]);
  const floor = [...rings, ...inwards([...joists, ...stringers]), ...inwards(grates)];

  // ── 3. HULL AND WIRING ──
  const cells = (middle: boolean) => SIDES_UP.flatMap((side) => Array.from({ length: ROWS }, (_, row) => row).flatMap((row) =>
    platesIn(side, row).filter((p) => p.middle === middle).map((p) => ({ z: -HALF + (p.from + p.span / 2) * COLUMN, ...plateAndBlanket(side, row, p) }))));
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
  const hull = [...inwards(pipes), ...inwards(wires), ...plated(cells(true))];

  // ── 4. FIT-OUT ──
  const cap = (end: number, i: number): Draft => {
    const a0 = angleOf(end, i);
    let a1 = angleOf(end, (i + 1) % 8);
    if (a1 > a0) a1 -= 2 * Math.PI; // the outline runs clockwise in (x, y)
    const z = end * (HALF - 0.04);
    const arc = [0, 1, 2, 3, 4].map((k) => rim(end, a0 + ((a1 - a0) * k) / 4, RING_OUTER - 0.1, z));
    const p = corner(i, 0.02, z);
    const q = corner((i + 1) % 8, 0.02, z);
    return {
      shape: 'cap', look: i % 2, place: new THREE.Matrix4(), from: V(0, 0, end), seam: true,
      path: [...arc, p, q],
      welds: [arc[0], p, q, arc[4]],
    };
  };
  const closed = (end: number) => [
    ...plated(cells(false).filter((c) => Math.sign(c.z) === end)),
    ...SIDES_UP.map((i) => cap(end, i)),
  ];
  /** On side `side`, `along` it from its middle and at `z`, standing `high`
   *  off the hull. */
  const on = (side: number, along: number, z: number, high = 0) => {
    const p = PROFILE.outline[side];
    const q = PROFILE.outline[(side + 1) % 8];
    return V((p.a + q.a) / 2, (p.y + q.y) / 2, z).addScaledVector(ALONG[side], along).addScaledVector(OUT[side], high);
  };
  /** The wall and the slope of the side a visitor sees: away from the door the
   *  module hangs on when that is a side. */
  const wallSide = wall === 'x+' ? 0 : 4;
  const slope = wall === 'x+' ? 1 : 3;
  const down = wallSide === 4 ? 1 : -1;
  const far = 4 - slope; // the slope across the ridge
  const fittings: Draft[] = [
    sheet('porthole', on(2, 0, 0.3), UP, [1.9, 0.24, 1.9], 1),
    sheet('porthole', on(slope, 0.2, -0.9), OUT[slope], [1.25, 0.2, 1.25]),
    sheet('porthole', on(far, 0, 1.2), OUT[far], [1.25, 0.2, 1.25]),
    sheet('panel', on(2, 0, -3.4, 0.06), UP, [1.9, 0.12, 1.9], 0),
    sheet('panel', on(slope, -0.1 * down, -3.6, 0.35), OUT[slope], [1.9, 0.7, 1.35], 1),
    sheet('sidedoor', on(wallSide, 0.45 * down, 1.0, 0.16), OUT[wallSide], [2.0, 0.32, 3.0]),
    sheet('panel', on(wallSide, 0.1 * down, -0.75, 0.07), OUT[wallSide], [0.55, 0.14, 0.9], 2),
    sheet('panel', on(wallSide, 0.1 * down, 2.9, 0.07), OUT[wallSide], [0.6, 0.14, 1.1], 3),
    sheet('antenna', on(2, 0, 3.9, 0.3), UP, [1.9, 0.6, 1.5]),
    run('conduit', [on(2, 0.9 * down, 3.9, 0.35), on(2, 1.9 * down, 3.9, 0.35), on(slope, -1.2 * down, 3.9, 0.22), on(slope, -0.2 * down, 3.9, 0.22), on(slope, 0.4 * down, 3.2, 0.22), on(slope, 0.4 * down, 0.9, 0.22), on(slope, 0.4 * down, 0.9, 0)], OUT[slope]),
    run('conduit', [on(slope, 1.0 * down, 0.9, 0), on(slope, 1.0 * down, 0.9, 0.22), on(slope, 1.0 * down, 4.4, 0.22), on(slope, 1.9 * down, 5.1, 0.22), on(wallSide, -1.0 * down, 5.1, 0.22), on(wallSide, 1.6 * down, 5.1, 0.22), on(wallSide, 1.6 * down, 5.1, 0)], OUT[wallSide]),
    run('conduit', [on(2, -0.7 * down, 4.6, 0.35), on(2, -2.0 * down, 4.6, 0.35), on(far, 0.9 * down, 4.6, 0.22), on(far, 0.9 * down, 4.6, 0)], UP),
    run('conduit', [on(wallSide, 0.5 * down, -4.5, 0), on(wallSide, 0.5 * down, -4.5, 0.3), on(wallSide, 1.7 * down, -4.5, 0.3), on(wallSide, 1.7 * down, -4.5, 0)], OUT[wallSide], 1),
    run('conduit', [on(wallSide, 0.2 * down, -3.7, 0), on(wallSide, 0.2 * down, -3.7, 0.3), on(wallSide, 1.7 * down, -3.7, 0.3), on(wallSide, 1.7 * down, -3.7, 0)], OUT[wallSide]),
  ];
  const bellows = (onEnd ? [-nearEnd] : [-1, 1]).map((end): Draft => ({
    shape: 'bellows', seam: true, from: V(0, 0, end),
    place: lay(V(0, AXIS_Y, end * HALF), V(1, 0, 0), V(0, 0, end), [1, 1, 1]),
    welds: Array.from({ length: 9 }, (_, i) => rim(end, (i * Math.PI) / 4, RING_INNER, end * (HALF + 0.1))),
  }));
  const fitOut = [...closed(nearEnd), ...closed(-nearEnd), ...fittings, ...bellows];

  return withFeet([frame, floor, hull, fitOut]);
}

/** How far from its weld an arm likes to stand. */
const REACH = 2.4;

/** Give each piece its arms' standing places: on a beam that is up already,
 *  about an arm's reach from the weld. The very first pieces have none yet,
 *  and an arm stands on the first beam of the truss. */
function withFeet(steps: Draft[][]): BuildPart[] {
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
  const standOn = (d: Draft) => {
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
