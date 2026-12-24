/**
 * 🛰️ The outside of a module: riveted plates round the barrel, the ends
 * closed round their docking rings, and what the fit-out hangs on them. The
 * last two steps of a build put these pieces up (moduleBuildParts.ts), and
 * every finished module is drawn with them (platedHull.ts), at its own size
 * and round its own doors, windows, cupolas and engines.
 *
 * Everything is in the barrel's own frame: the middle of the floor at the
 * origin, the barrel along z, its narrow way along x. A standard module's
 * barrel is the module itself.
 *
 * Geometry only: no DOM, nothing drawn. Pinned by moduleHullParts.test.ts.
 */

import * as THREE from 'three';
import type { DoorWall } from './doorLayoutDoc';
import { DEFAULT_WALL_HEIGHT, computeOctagonProfile, type SectionPoint } from './hullSection';

/** The skin of a tank in lengths, its two ends, the straps round it, their feet
 *  on the hull, and at each end the flange and the pipe into the hull. */
export type TankPart = 'tankSkin' | 'tankEnd' | 'strap' | 'foot' | 'flange' | 'elbow';

/** A solar panel along the hull: what it stands on, its frame and its cells in
 *  lengths, and the pipe its cables go into the hull by. And a wing: the joint
 *  it turns on, its two crossbars, its boom and its sheets of cells in lengths,
 *  and what runs between two of those. */
export type PanelPart = 'panelStand' | 'panelFrame' | 'panelCells' | 'panelLead' | 'wingJoint' | 'wingBar' | 'wingBoom' | 'wingSheet' | 'wingTie';

export type PartShape =
  // Many alike, drawn as instances of one box.
  | 'beam' | 'grate' | 'blanket' | 'plate'
  // One by one.
  | 'pipe' | 'port' | 'truss' | 'ring' | 'cap' | 'cable' | 'conduit' | 'porthole' | 'panel' | 'antenna' | 'sidedoor' | 'bellows' | 'window'
  // A fuel tank's (hullTankShapes.ts).
  | TankPart
  // A solar panel's (hullPanelShapes.ts).
  | PanelPart
  // Nothing by itself: where an end cap is cut off or welded on.
  | 'seam';

/** A piece, before the build gives it a turn and its arms' standing places. */
export interface Piece {
  shape: PartShape;
  /** Its place: x runs along its length, y points out of it (off the hull),
   *  and the scale is its size in metres. */
  place: THREE.Matrix4;
  /** The way it is brought in from. */
  from: THREE.Vector3;
  /** Where it is welded, in turn. A seam is followed from point to point;
   *  loose welds are done one after the other. */
  welds: THREE.Vector3[];
  seam?: boolean;
  /** Which of its shape's drawings it is. */
  look?: number;
  /** The line a cable or a pipe follows, or a panel's two long edges, one
   *  after the other. */
  path?: THREE.Vector3[];
  /** The truss: it holds the frame up and comes off as the next step begins. */
  jig?: boolean;
}

/** Hull plate thickness. */
export const PLATE = 0.08;
/** The docking rings: wide enough for the tube (3 m by 3.2 m) to pass. */
export const RING_INNER = 2.6;
export const RING_OUTER = 3.25;
/** Hull plates come in columns of two metres, in rows about this wide. */
const COLUMN = 2;
const ROW = 2.3;
/** The barrel's axis is this high over the floor. */
export const AXIS_Y = DEFAULT_WALL_HEIGHT / 2;

/** The octagon's sides from the keel up, left and right in turn. */
export const SIDES_UP = [6, 5, 7, 4, 0, 3, 1, 2];

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Z = V(0, 0, 1);
const UP = V(0, 1, 0);

/** A module's barrel: the octagon's corners (hullSection.ts), half its width
 *  and length, and the stretch of it that is walled (a cupola has the rest). */
export interface Barrel {
  outline: readonly SectionPoint[];
  wide: number;
  long: number;
  from: number;
  to: number;
}

export function barrelOf(wide: number, long: number, [from, to]: readonly [number, number] = [-long, long]): Barrel {
  return { outline: computeOctagonProfile({ halfX: wide, halfZ: long }).outline, wide, long, from, to };
}

/** The barrel of the standard module, two tiles by two: the one the hull's
 *  fittings are laid out on. */
export const STANDARD = barrelOf(6, 6);

/** Side `i`'s direction (from corner i to the next) and the way out of it,
 *  the same at every size. */
export const ALONG = STANDARD.outline.map((p, i) => {
  const q = STANDARD.outline[(i + 1) % 8];
  return V(q.a - p.a, q.y - p.y, 0).normalize();
});
export const OUT = ALONG.map((d) => V(-d.y, d.x, 0));

/** Corner `i`, `inset` metres inside the hull. */
export function corner(b: Barrel, i: number, inset: number, z: number): THREE.Vector3 {
  const p = b.outline[i];
  const k = inset / (1 + Math.SQRT1_2);
  const before = OUT[(i + 7) % 8];
  const after = OUT[i];
  return V(p.a - k * (before.x + after.x), p.y - k * (before.y + after.y), z);
}

/** On side `side`: `along` it from its middle and at `z`, `high` off it. */
export function onSide(b: Barrel, side: number, along: number, z: number, high = 0): THREE.Vector3 {
  const p = b.outline[side];
  const q = b.outline[(side + 1) % 8];
  return V((p.a + q.a) / 2, (p.y + q.y) / 2, z).addScaledVector(ALONG[side], along).addScaledVector(OUT[side], high);
}

/** A piece's place: `at` its middle, lying along `x`, facing `y`. */
export function lay(at: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, size: readonly [number, number, number]): THREE.Matrix4 {
  const right = x.clone().normalize();
  const out = y.clone().addScaledVector(right, -y.dot(right)).normalize();
  return new THREE.Matrix4()
    .makeBasis(right, out, right.clone().cross(out))
    .scale(V(...size))
    .setPosition(at);
}

/** Which way along the hull a piece facing `out` lies, so that its picture is
 *  the right way up on either side of the module. */
export const lengthwise = (out: THREE.Vector3) => (out.x > 0.1 ? V(0, 0, -1) : Z);

/** A flat piece welded round its edge. Its size is along the hull, its
 *  thickness, and across. */
export function sheet(shape: PartShape, at: THREE.Vector3, out: THREE.Vector3, size: readonly [number, number, number], look = 0, x = lengthwise(out)): Piece {
  const place = lay(at, x, out, size);
  const rim = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]];
  return {
    shape, look, place, from: out.clone(), seam: true,
    welds: rim.map(([u, w]) => V(u, 0.5, w).applyMatrix4(place)),
  };
}

/** A pipe or cable along `path`. */
export function run(shape: 'pipe' | 'cable' | 'conduit', path: THREE.Vector3[], out: THREE.Vector3, look = 0): Piece {
  return { shape, look, place: new THREE.Matrix4(), from: out.clone(), welds: [path[0], path[path.length - 1]], path };
}

// ── Doors and ends ───────────────────────────────────────────────────────────

/** A door of the module: its wall in the barrel's frame, and how far along. */
export interface HullDoor {
  wall: DoorWall;
  lateral: number;
}

const END: Partial<Record<DoorWall, 1 | -1>> = { 'y+': 1, 'y-': -1 };

/** A module that lies along x is a barrel turned a quarter about y: these are
 *  its walls there, and which way `lateral` runs along them. */
const TURNED: Record<DoorWall, readonly [DoorWall, 1 | -1]> = {
  'x+': ['y+', -1], 'x-': ['y-', -1], 'y+': ['x-', 1], 'y-': ['x+', 1],
};

/** A door of such a module in its barrel's frame. */
export function turnedDoor({ wall, lateral }: HullDoor): HullDoor {
  return { wall: TURNED[wall][0], lateral: lateral * TURNED[wall][1] };
}

/** Where a door is, and the way into the module from it. */
export function doorway(b: Barrel, { wall, lateral }: HullDoor): { at: THREE.Vector3; inward: THREE.Vector3 } {
  switch (wall) {
    case 'x+': return { at: V(b.wide, 0, lateral), inward: V(-1, 0, 0) };
    case 'x-': return { at: V(-b.wide, 0, lateral), inward: V(1, 0, 0) };
    case 'y+': return { at: V(lateral, 0, b.long), inward: V(0, 0, -1) };
    case 'y-': return { at: V(lateral, 0, -b.long), inward: V(0, 0, 1) };
  }
}

/** The collar a tube or a docking port meets the hull at. */
export function portAt(b: Barrel, door: HullDoor): Piece {
  const { at, inward } = doorway(b, door);
  return {
    shape: 'port', seam: true, from: inward.clone(),
    place: lay(at.clone(), V(-inward.z, 0, inward.x), inward.clone().negate(), [1, 1, 1]),
    welds: [[-1.75, 0], [1.75, 0], [1.75, 3.5], [-1.75, 3.5], [-1.75, 0]].map(([side, y]) =>
      at.clone().add(V(-inward.z * side, y, inward.x * side))),
  };
}

/** One end of the barrel: which one, and where its docking ring stands. */
export interface HullEnd {
  sign: 1 | -1;
  x: number;
}

/** The ring at an end stands round the door there, as far as the hull leaves
 *  room for it; with no door, or on a side wall, in the middle. */
export function endOf(b: Barrel, sign: 1 | -1, doors: readonly HullDoor[]): HullEnd {
  const slack = Math.max(0, b.wide - 3.8);
  const door = doors.find((d) => END[d.wall] === sign);
  return { sign, x: door ? THREE.MathUtils.clamp(door.lateral, -slack, slack) : 0 };
}

/** How much of its full size the docking ring has: a one-tile module's end is
 *  too small for it. */
export const ringScale = (b: Barrel) => Math.min(1, (b.wide - 0.5) / RING_OUTER);

/** On a circle round the docking ring's middle. */
export function rim(end: HullEnd, angle: number, r: number, z: number): THREE.Vector3 {
  return V(end.x + Math.cos(angle) * r, AXIS_Y + Math.sin(angle) * r, z);
}

/** Corner `i` as seen from the middle of the docking ring. */
export function angleOf(b: Barrel, end: HullEnd, i: number): number {
  return Math.atan2(b.outline[i].y - AXIS_Y, b.outline[i].a - end.x);
}

export function dockingRing(b: Barrel, end: HullEnd): Piece {
  const out = V(0, 0, end.sign);
  const k = ringScale(b);
  return {
    shape: 'ring', seam: true, from: out,
    place: lay(V(end.x, AXIS_Y, end.sign * (b.long - 0.35)), V(1, 0, 0), out, [k, 1, k]),
    welds: Array.from({ length: 9 }, (_, i) => rim(end, (i * Math.PI) / 4, RING_OUTER * k, end.sign * (b.long - 0.3))),
  };
}

/** The panels that close an end round its docking ring. */
export function endPanels(b: Barrel, end: HullEnd): Piece[] {
  return panelsRound(b, end, (RING_OUTER - 0.1) * ringScale(b), end.sign * (b.long - 0.04));
}

/** ↔️ What shuts the rest of a module while an end cap is off: insulation from
 *  side to side with a hatch in the middle, just inside its open end. */
export function bulkhead(b: Barrel, sign: 1 | -1): Piece[] {
  const z = (sign > 0 ? b.to : b.from) - sign * 0.35;
  return [
    ...panelsRound(b, { sign, x: 0 }, 0.9, z, 1),
    sheet('panel', V(0, AXIS_Y, z), V(0, 0, sign), [1.9, 0.12, 1.9], 0, V(1, 0, 0)),
  ];
}

/** Panels across the barrel at `z`, from a circle out to the hull: one to each
 *  side of the octagon, in bands and stretches where that is large. */
function panelsRound(b: Barrel, end: HullEnd, ring: number, z: number, look = 0): Piece[] {
  const BAND = 2.6;
  const STRETCH = 5;
  return SIDES_UP.flatMap((i) => {
    const a0 = angleOf(b, end, i);
    let a1 = angleOf(b, end, (i + 1) % 8);
    if (a1 > a0) a1 -= 2 * Math.PI; // the outline runs clockwise in (x, y)
    const p = corner(b, i, 0.02, z);
    const q = corner(b, (i + 1) % 8, 0.02, z);
    /** `u` of the way along the side, `t` of the way out from the ring. */
    const at = (u: number, t: number) => rim(end, a0 + (a1 - a0) * u, ring, z).lerp(p.clone().lerp(q, u), t);
    const bands = Math.max(1, Math.round(at(0.5, 0).distanceTo(at(0.5, 1)) / BAND));
    return Array.from({ length: bands }, (_, k) => k).flatMap((k) => {
      const [t0, t1] = [k / bands, (k + 1) / bands];
      const stretches = Math.max(1, Math.round(at(0, t1).distanceTo(at(1, t1)) / STRETCH));
      return Array.from({ length: stretches }, (_, s): Piece => {
        const edge = (t: number) => [0, 1, 2, 3, 4].map((n) => at((s + n / 4) / stretches, t));
        const [inner, outer] = [edge(t0), edge(t1)];
        return {
          shape: 'cap', look, place: new THREE.Matrix4(), from: V(0, 0, end.sign), seam: true,
          path: [...inner, ...outer],
          welds: [inner[0], outer[0], outer[4], inner[4]],
        };
      });
    });
  });
}

/** Closes a docking ring behind the collar in it. */
export function ringPlate(b: Barrel, end: HullEnd): Piece {
  const size = 2 * RING_INNER * ringScale(b) + 0.2;
  return sheet('plate', V(end.x, AXIS_Y, end.sign * (b.long - 0.4)), V(0, 0, end.sign), [size, PLATE, size], 0, V(1, 0, 0));
}

/** The bellows on a docking ring no door is in, and the shut hatch behind. */
export function bellowsAt(b: Barrel, end: HullEnd): Piece {
  const k = ringScale(b);
  return {
    shape: 'bellows', seam: true, from: V(0, 0, end.sign),
    place: lay(V(end.x, AXIS_Y, end.sign * b.long), V(1, 0, 0), V(0, 0, end.sign), [k, 1, k]),
    welds: Array.from({ length: 9 }, (_, i) => rim(end, (i * Math.PI) / 4, RING_INNER * k, end.sign * (b.long + 0.1))),
  };
}

// ── Plates ───────────────────────────────────────────────────────────────────

/** A hull plate and the insulation under it. */
export interface HullCell {
  /** At one end of the barrel (a build closes those last). A barrel of one
   *  tile has its double plates for a middle. */
  end: 1 | -1 | 0;
  z: number;
  plate: Piece;
  blanket: Piece;
}

/** Every plate, from the keel up. A tile's length takes a double plate and a
 *  single one, the other way round in the next tile and the next row, so the
 *  seams step in and out. */
export function hullCells(b: Barrel): HullCell[] {
  const tiles = Math.round((2 * b.long) / (3 * COLUMN));
  return SIDES_UP.flatMap((side) => {
    const start = b.outline[side];
    const stop = b.outline[(side + 1) % 8];
    const across = Math.hypot(stop.a - start.a, stop.y - start.y);
    const rows = Math.max(1, Math.round(across / ROW));
    const width = across / rows;
    return Array.from({ length: rows }, (_, row) => row).flatMap((row) => {
      const spans = Array.from({ length: tiles }, (_, t) => ((side + row + t) % 2 === 0 ? [2, 1] : [1, 2])).flat();
      let column = 0;
      return spans.flatMap((span, i): HullCell[] => {
        const from = column;
        column += span;
        const z0 = Math.max(-b.long + from * COLUMN, b.from);
        const z1 = Math.min(-b.long + column * COLUMN, b.to);
        const length = z1 - z0;
        if (length < 0.2) return []; // a cupola's
        const end = tiles === 1 && span === 2 ? 0 : i === 0 ? -1 : i === spans.length - 1 ? 1 : 0;
        const z = (z0 + z1) / 2;
        const at = V(start.a, start.y, z).addScaledVector(ALONG[side], (row + 0.5) * width);
        const out = OUT[side];
        // The insulation shows round the edge of the plated part while the bay
        // beside it is open: past the plates of the middle, short of the ends.
        const more = end === 0 ? 0.36 : -0.3;
        // Its look: 0 single, 1 with a vent, 2 and 3 double.
        const look = span === 2 ? 2 + ((side + row + from) % 2) : (side * 3 + row + from) % 4 === 0 ? 1 : 0;
        return [{
          end, z,
          plate: sheet('plate', at.clone().addScaledVector(out, -PLATE / 2), out, [length - 0.03, PLATE, width - 0.03], look),
          blanket: sheet('blanket', at.clone().addScaledVector(out, -PLATE - 0.08).add(V(0, 0, (Math.sign(z) * more) / 2)), out, [length + more, 0.12, width], (side + row + from) % 2),
        }];
      });
    });
  });
}

/** The dark under the plates of a finished hull, one sheet to a side: nothing
 *  in the room shows through their seams. */
export function lining(b: Barrel): Piece[] {
  if (b.to - b.from < 0.2) return []; // an end cap by itself
  const inset = PLATE + 0.03;
  return SIDES_UP.map((side) => {
    const [start, stop] = [side, (side + 1) % 8].map((i) => corner(b, i, inset, (b.from + b.to) / 2));
    const size = [b.to - b.from, 0.02, start.distanceTo(stop)] as const;
    return sheet('plate', start.lerp(stop, 0.5), OUT[side], size, 4);
  });
}

// ── Fittings ─────────────────────────────────────────────────────────────────

/** A set of fittings, or of wires inside (moduleBuildParts.ts), takes this
 *  much of a barrel's length. */
const SET = 2 * STANDARD.long;

/** The middles of the sets along the barrel, counted from its y- end. The
 *  last one may reach past the other end; what does is left out (within). */
export function setsAlong(b: Barrel): number[] {
  return Array.from({ length: Math.ceil((2 * b.long) / SET - 0.01) }, (_, k) => -b.long + SET * (k + 0.5));
}

/** Is a piece on the walled part of the barrel, clear of its ends? */
export function within(b: Barrel, p: Piece): boolean {
  const box = boundsOf(p);
  return box.min.z > b.from + 0.2 && box.max.z < b.to - 0.2;
}

/** What the fit-out hangs on the barrel: portholes, the side door, boxes, the
 *  antenna and the pipes between them, on the wall and slope a visitor sees:
 *  away from the door the module hangs on when that is in a side. */
export function hullFittings(b: Barrel, doors: readonly HullDoor[]): Piece[] {
  return setsAlong(b).flatMap((mid) => fittingsAt(b, doors, mid)).filter((p) => within(b, p));
}

function fittingsAt(b: Barrel, doors: readonly HullDoor[], mid: number): Piece[] {
  const right = doors.some((d) => d.wall === 'x+') && !doors.some((d) => d.wall === 'x-');
  const wall = right ? 0 : 4;
  const slope = right ? 1 : 3;
  const down = right ? -1 : 1;
  const far = 4 - slope; // the slope across the ridge
  const on = (side: number, along: number, z: number, high = 0) => onSide(b, side, along, mid + z, high);
  const pieces = [
    sheet('porthole', on(2, 0, 0.3), UP, [1.9, 0.24, 1.9], 1),
    sheet('porthole', on(slope, 0.2, -0.9), OUT[slope], [1.25, 0.2, 1.25]),
    sheet('porthole', on(far, 0, 1.2), OUT[far], [1.25, 0.2, 1.25]),
    sheet('panel', on(2, 0, -3.4, 0.06), UP, [1.9, 0.12, 1.9], 0),
    sheet('panel', on(slope, -0.1 * down, -3.6, 0.35), OUT[slope], [1.9, 0.7, 1.35], 1),
    sheet('sidedoor', on(wall, 0.45 * down, 1.0, 0.16), OUT[wall], [2.0, 0.32, 3.0]),
    sheet('panel', on(wall, 0.1 * down, -0.75, 0.07), OUT[wall], [0.55, 0.14, 0.9], 2),
    sheet('panel', on(wall, 0.1 * down, 2.9, 0.07), OUT[wall], [0.6, 0.14, 1.1], 3),
    sheet('antenna', on(2, 0, 3.9, 0.3), UP, [1.9, 0.6, 1.5]),
  ];
  // Pipes on the slopes run over the corners of a barrel two tiles wide.
  if (b.wide === STANDARD.wide) {
    pieces.push(
      run('conduit', [on(2, 0.9 * down, 3.9, 0.35), on(2, 1.9 * down, 3.9, 0.35), on(slope, -1.2 * down, 3.9, 0.22), on(slope, -0.2 * down, 3.9, 0.22), on(slope, 0.4 * down, 3.2, 0.22), on(slope, 0.4 * down, 0.9, 0.22), on(slope, 0.4 * down, 0.9, 0)], OUT[slope]),
      run('conduit', [on(slope, 1.0 * down, 0.9, 0), on(slope, 1.0 * down, 0.9, 0.22), on(slope, 1.0 * down, 4.4, 0.22), on(slope, 1.9 * down, 5.1, 0.22), on(wall, -1.0 * down, 5.1, 0.22), on(wall, 1.6 * down, 5.1, 0.22), on(wall, 1.6 * down, 5.1, 0)], OUT[wall]),
      run('conduit', [on(2, -0.7 * down, 4.6, 0.35), on(2, -2.0 * down, 4.6, 0.35), on(far, 0.9 * down, 4.6, 0.22), on(far, 0.9 * down, 4.6, 0)], UP),
    );
  }
  pieces.push(
    run('conduit', [on(wall, 0.5 * down, -4.5, 0), on(wall, 0.5 * down, -4.5, 0.3), on(wall, 1.7 * down, -4.5, 0.3), on(wall, 1.7 * down, -4.5, 0)], OUT[wall], 1),
    run('conduit', [on(wall, 0.2 * down, -3.7, 0), on(wall, 0.2 * down, -3.7, 0.3), on(wall, 1.7 * down, -3.7, 0.3), on(wall, 1.7 * down, -3.7, 0)], OUT[wall]),
  );
  return pieces;
}

/** The space a piece takes. */
export function boundsOf(p: Piece): THREE.Box3 {
  if (p.path) return new THREE.Box3().setFromPoints(p.path).expandByScalar(0.15);
  const reach = p.shape === 'bellows' ? { r: RING_INNER + 0.75, from: 0, to: 1.8 } : { r: 0.5, from: -0.5, to: 0.5 };
  return new THREE.Box3(V(-reach.r, reach.from, -reach.r), V(reach.r, reach.to, reach.r)).applyMatrix4(p.place);
}

/** The way a tube or a docking port takes through a door. */
function lane(b: Barrel, door: HullDoor): THREE.Box3 {
  const { at, inward } = doorway(b, door);
  const side = V(inward.z, 0, inward.x);
  return new THREE.Box3().setFromPoints([
    at.clone().addScaledVector(side, -2).addScaledVector(inward, 0.5).setY(-0.6),
    at.clone().addScaledVector(side, 2).addScaledVector(inward, -3).setY(4),
  ]);
}

// ── The finished hull ────────────────────────────────────────────────────────

export interface FinishedHull {
  barrel: Barrel;
  /** The doors with something on them: a tube, a docking port. */
  doors: readonly HullDoor[];
  /** The ends that have walls (a cupola closes the others itself). */
  ends: ReadonlyArray<1 | -1>;
  windows: readonly Piece[];
  /** What else stands on the hull. */
  taken: readonly THREE.Box3[];
}

/** Everything to be seen of a finished module from outside: a new one's hull
 *  as its robots left it, with room made for whatever has come since. */
export function finishedPieces({ barrel: b, doors, ends, windows, taken }: FinishedHull): Piece[] {
  const at = ends.map((sign) => endOf(b, sign, doors));
  const inTheWay = [...doors.map((d) => lane(b, d)), ...windows.map(boundsOf), ...taken];
  const free = (p: Piece) => {
    const box = boundsOf(p);
    return !inTheWay.some((t) => t.intersectsBox(box));
  };
  return [
    ...hullCells(b).map((c) => c.plate),
    ...lining(b),
    ...at.flatMap((end) => [dockingRing(b, end), ...endPanels(b, end)]),
    ...doors.filter((d) => END[d.wall] === undefined || ends.includes(END[d.wall]!)).map((d) => portAt(b, d)),
    ...hullFittings(b, doors).filter(free),
    ...at.map((end) => {
      const bellows = bellowsAt(b, end);
      return !doors.some((d) => END[d.wall] === end.sign) && free(bellows) ? bellows : ringPlate(b, end);
    }),
    ...windows,
  ];
}
