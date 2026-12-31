/**
 * 🧲 What the construction robots put on the outside of a module: tanks
 * (hullTank.ts) and solar panels (hullPanel.ts). Each of the octagon's eight
 * sides takes one of either. Decided here is where one can go, what on the
 * module is in its way, and what beyond it one would run into.
 *
 * Pure: no DOM, no docs. It imports nothing of the robots' jobs, which load
 * it. Pinned by hullTank.test.ts and hullPanel.test.ts.
 */

import { DOCK_HALF_LEN } from './adapter';
import type { DoorWall } from './doorLayoutDoc';
import { TILE_SIZE } from './floorPlanDoc';
import { sectionToWorld, type HullSurface, type NarrowAxis, type OctagonProfile, type SectionPoint } from './hullSection';
import {
  PANEL_WIDE, WING_MOUNT, WING_SIDES, panelCount, panelSlabs, widestOn, type HullPanel, type PanelSize, type Slab,
} from './hullPanel';
import {
  TANK_ACROSS, TANK_NAMES, co2Room, engineTanks, longestIn, tankCounts, tankKind, tankMiddle, thickestOn, waterRoom, type HullTank, type TankSize,
} from './hullTank';
import { roomParts } from './propellants';

export type HullFitting = HullTank | HullPanel;

/** One on a side of the hull, wherever along the module. */
type OnSide = (TankSize | PanelSize) & { side: HullSurface };

export const isPanel = (f: TankSize | PanelSize): f is PanelSize => f.kind === 'flat' || f.kind === 'wing';

/** All there is on a module, whichever it is. */
export const fittingsOf = ({ tanks = [], panels = [] }: { tanks?: readonly HullTank[]; panels?: readonly HullPanel[] }): HullFitting[] =>
  [...tanks, ...panels];

/** "a fuel tank", "an oxygen tank", "a solar panel", "a solar wing". */
export function aFitting(f: TankSize | PanelSize): string {
  if (isPanel(f)) return f.kind === 'wing' ? 'a solar wing' : 'a solar panel';
  return `${f.kind === 'oxygen' ? 'an' : 'a'} ${TANK_NAMES[tankKind(f)]} tank`;
}

/** "2 fuel tanks and 3 solar panels". */
export function fittingCount(fittings: readonly (TankSize | PanelSize)[]): string {
  const panels = fittings.filter(isPanel);
  const tanks = fittings.flatMap((f) => (isPanel(f) ? [] : [f]));
  return listed([...tankCounts(tanks), ...(panels.length > 0 ? [panelCount(panels)] : [])]);
}

/** "roof", "roof and underside", "roof, underside and left wall". */
export const listed = (names: readonly string[]): string =>
  (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What these tanks hold: "2,400 units of fuel, the water of 80 ice and 48 CO₂". */
export function holdText(tanks: readonly TankSize[]): string {
  const [water, co2] = [waterRoom(tanks), co2Room(tanks)];
  return listed([
    ...roomParts(engineTanks(tanks)),
    ...(water > 0 ? [`the water of ${water.toLocaleString('en-US')} ice`] : []), ...(co2 > 0 ? [`${co2.toLocaleString('en-US')} CO₂`] : []),
  ]);
}

const each = <T>(of: Iterable<T>): T[] => [...new Set(of)];

/** The side a long wall of the room is, or null for a wall at its end. */
export function sideOfWall(narrowAxis: NarrowAxis, wall: DoorWall): 'wall-neg' | 'wall-pos' | null {
  if ((wall[0] === 'x') !== (narrowAxis === 'x')) return null;
  return wall[1] === '-' ? 'wall-neg' : 'wall-pos';
}

/** The end of a module it is looked at from, to have its first long wall on
 *  the left. */
export const viewedFrom = (narrowAxis: NarrowAxis): DoorWall => (narrowAxis === 'x' ? 'y+' : 'x-');

/** A side as a player calls it who looks at that end. */
export const SIDE_NAMES: Record<HullSurface, string> = {
  ridge: 'roof', 'roof-pos': 'upper right', 'wall-pos': 'right wall', 'basement-pos': 'lower right',
  floor: 'underside', 'basement-neg': 'lower left', 'wall-neg': 'left wall', 'roof-neg': 'upper left',
};

// ── On the module ────────────────────────────────────────────────────────────

/** How far one reaches out past the line of the long wall it is next to. */
export function pastWall(profile: OctagonProfile, f: OnSide): number {
  const reach = isPanel(f)
    ? Math.max(...panelSlabs(profile, { ...f, along: 0 }).flatMap(({ outline }) => outline.map(({ a }) => Math.abs(a))))
    : Math.abs(tankMiddle(profile, f).a) + f.across / 2;
  return Math.max(0, reach - profile.narrowHalf);
}

/** The long wall a slope goes on from. */
const WALL_BY: Partial<Record<HullSurface, HullSurface>> = {
  'roof-neg': 'wall-neg', 'basement-neg': 'wall-neg', 'roof-pos': 'wall-pos', 'basement-pos': 'wall-pos',
};

/** Does one leave a door in a long wall the room to be used: is it on another
 *  wall, and if it is on a slope over or under this one, no further out than
 *  half a docking port? Then two modules side by side at that door can both
 *  have one. */
export function clearOfDoors(profile: OctagonProfile, f: OnSide, wall: HullSurface): boolean {
  return WALL_BY[f.side] !== wall || pastWall(profile, f) <= DOCK_HALF_LEN;
}

/** Something in or on a side of the hull that nothing can go over, by the
 *  stretch of the module it takes. */
export interface HullSpan {
  side: HullSurface;
  from: number;
  to: number;
  /** As the player knows it: "DOOR 2", "a window". */
  name: string;
  door?: boolean;
  /** For what stands out of the hull: how much further than that it reaches
   *  there, both ways. A solar wing goes past the whole of that. */
  ahead?: number;
}

/** What stands out at a door is a module: of the standard size, to go by. A
 *  door's stretch of the hull is `half` metres to both sides of its middle. */
export const doorAhead = (half: number): number => TILE_SIZE - half;

/** What is known of the outside of a module. */
export interface HullPlan {
  profile: OctagonProfile;
  /** The stretch with straight sides: a cupola has the rest. */
  run: readonly [number, number];
  taken: readonly HullSpan[];
  /** What there is on it, or is being built. One to a side. */
  fittings: readonly HullFitting[];
}

const isWing = (f: TankSize | PanelSize): f is PanelSize & { kind: 'wing' } => isPanel(f) && f.kind === 'wing';

/** Half of the module's length that one takes: of its side, and in all. */
const onSideHalf = (f: TankSize | PanelSize): number => (isWing(f) ? WING_MOUNT : f.long / 2);
const inAllHalf = (f: TankSize | PanelSize): number => (isWing(f) ? f.wide / 2 : f.long / 2);

/** The stretch of its side that is no good to `f`, for this being there. */
function spanFor(f: TankSize | PanelSize, { from, to, ahead }: Pick<HullSpan, 'from' | 'to' | 'ahead'>): [number, number] {
  const more = isWing(f) && ahead !== undefined ? ahead + inAllHalf(f) - onSideHalf(f) : 0;
  return [from - more, to + more];
}

/** Is one there in the way of this on its side? */
function over(f: HullFitting, span: Pick<HullSpan, 'from' | 'to' | 'ahead'>): boolean {
  const [from, to] = spanFor(f, span);
  return from < f.along + onSideHalf(f) - 1e-6 && to > f.along - onSideHalf(f) + 1e-6;
}

/** The one of these that is in the way of something at this place, if one is. */
export const fittingBy = (fittings: readonly HullFitting[], span: Pick<HullSpan, 'side' | 'from' | 'to' | 'ahead'>): HullFitting | undefined =>
  fittings.find((f) => f.side === span.side && over(f, span));

/** Is one as a whole on the stretch of the module with straight sides? */
export const inRun = (f: HullFitting, [from, to]: readonly [number, number]): boolean =>
  f.along - inAllHalf(f) >= from - 1e-6 && f.along + inAllHalf(f) <= to + 1e-6;

/** Why this side takes none of this size, wherever it is, or null. */
function sideBlocker({ profile, taken, fittings }: HullPlan, f: OnSide): string | null {
  const there = fittings.find(({ side }) => side === f.side);
  if (there) return `there is ${aFitting(there)} already`;
  if (isWing(f)) return WING_SIDES.includes(f.side) ? null : 'a wing goes on a wall, the roof or the underside';
  if (isPanel(f)) {
    const widest = widestOn(profile, f.side);
    if (f.wide > widest) return `this side takes panels ${widest} m wide at most`;
  } else {
    const thickest = thickestOn(profile);
    if (f.across > thickest) return `a module ${2 * profile.narrowHalf} m across takes tanks ${thickest} m thick at most`;
  }
  const doors = each(taken.filter((t) => t.door && !clearOfDoors(profile, f, t.side)).map((t) => t.name));
  if (doors.length === 0) return null;
  const wall = WALL_BY[f.side]!;
  const most = isPanel(f) ? PANEL_WIDE.flat.filter((wide) => clearOfDoors(profile, { ...f, wide }, wall)).pop()
    : TANK_ACROSS.filter((across) => clearOfDoors(profile, { ...f, across }, wall)).pop();
  return `${listed(doors)} ${doors.length > 1 ? 'are' : 'is'} in the wall next to it, and a module there would hit it: ${most ? `${most} m ${isPanel(f) ? 'wide' : 'thick'} is the most` : 'none fits there'}`;
}

/** What beyond the module one would run into, or null. */
export type Hits = (f: HullFitting) => string | null;

/** Why one can't be right there, or null. */
export function fittingBlocker(plan: HullPlan, f: HullFitting, hits: Hits): string | null {
  const side = sideBlocker(plan, f);
  if (side) return side;
  if (!inRun(f, plan.run)) return 'it would reach past the end of the straight sides';
  const names = each(plan.taken.filter((t) => t.side === f.side && over(f, t)).map((t) => t.name));
  if (names.length > 0) return `${listed(names)} ${names.length > 1 ? 'are' : 'is'} in the way`;
  const other = hits(f);
  return other && `it would run into ${other}`;
}

/** The stretches of its side that nothing else has. */
function freeFor({ run, taken }: HullPlan, f: OnSide): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = run[0];
  for (const [start, end] of taken.filter((t) => t.side === f.side).map((t) => spanFor(f, t)).sort((a, b) => a[0] - b[0])) {
    if (start > from) out.push([from, Math.min(start, run[1])]);
    from = Math.max(from, end);
  }
  if (from < run[1]) out.push([from, run[1]]);
  return out;
}

/** Every place on its side to try one at, in each free stretch first the
 *  nearest to the module's middle. */
function placesFor(plan: HullPlan, f: OnSide): number[] {
  const [mount, all] = [onSideHalf(f), inAllHalf(f)];
  return freeFor(plan, f).flatMap(([from, to]) => {
    const [first, last] = [Math.max(from + mount, plan.run[0] + all), Math.min(to - mount, plan.run[1] - all)];
    if (last < first - 1e-6) return [];
    const near = Math.min(Math.max(0, first), last);
    // On from there to both ends of the stretch.
    const more = Array.from({ length: Math.floor(last - first) + 1 }, (_, k) => [near - k, near + k]).flat();
    return [near, ...more, first, last].filter((at) => at >= first - 1e-6 && at <= last + 1e-6);
  });
}

/** "12 m is the longest", "9 m is the widest": what would still fit on the
 *  side, or null. */
function sizeThatFits(plan: HullPlan, f: OnSide): string | null {
  if (isWing(f)) {
    const widest = PANEL_WIDE.wing.filter((wide) => placesFor(plan, { ...f, wide }).length > 0).pop();
    return widest ? `${widest} m is the widest` : null;
  }
  const longest = longestIn(Math.max(0, ...freeFor(plan, f).map(([from, to]) => to - from)));
  return longest > 0 ? `${longest} m is the longest` : null;
}

/** Where on its side one of this size can go, as near the middle of the module
 *  as it can; or why it can't. */
export function placeFitting<F extends HullFitting>(plan: HullPlan, f: Omit<F, 'along'> & OnSide, hits: Hits): { at: F } | { refusal: string } {
  const refusal = sideBlocker(plan, f);
  if (refusal) return { refusal };
  const places = placesFor(plan, f);
  if (places.length === 0) {
    const names = each([
      ...plan.taken.filter((t) => t.side === f.side).map((t) => t.name),
      ...(plan.run[1] - plan.run[0] < 2 * plan.profile.longHalf - 0.1 ? ['the cupola'] : []),
    ]);
    const why = names.length > 0 ? `${listed(names)} ${names.length > 1 ? 'are' : 'is'} in the way` : `the module is ${2 * plan.profile.longHalf} m long`;
    const fits = sizeThatFits(plan, f);
    return { refusal: fits ? `${why}: ${fits} that fits` : why };
  }
  let first: string | null = null;
  for (const along of each(places).sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const at = { ...f, along: along || 0 } as unknown as F;
    const hit = hits(at);
    if (!hit) return { at };
    first ??= hit;
  }
  return { refusal: `it would run into ${first}` };
}

/** Why a door can't be at `lateral` in a long wall of a module with these on
 *  it, or null. `lane`: half the width it keeps clear outside. */
export function doorBy(profile: OctagonProfile, fittings: readonly HullFitting[], wall: 'wall-neg' | 'wall-pos', lateral: number, lane: number): string | null {
  const there = fittingBy(fittings, { side: wall, from: lateral - lane, to: lateral + lane, ahead: doorAhead(lane) });
  if (there) return isWing(there) ? 'the solar wing on that wall leaves no room for a module there' : `${aFitting(there)} is on the outside there`;
  const beside = fittings.find((f) => !clearOfDoors(profile, f, wall));
  return beside ? `the ${isPanel(beside) ? 'solar panels' : 'tanks'} outside leave no room for a module at this wall` : null;
}

// ── What else is out there ───────────────────────────────────────────────────

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** A module's place: its middle and its turn. */
export interface ModulePose {
  x: number;
  z: number;
  rotY: number;
}

const HERE: ModulePose = { x: 0, z: 0, rotY: 0 };

/** Something round: the line through its middle, and how thick it is round
 *  that. */
export interface RoundBody {
  from: Vec;
  to: Vec;
  r: number;
}

/** Something with flat sides that lies along a module at `pose`. */
export interface SlabBody extends Slab {
  narrowAxis: NarrowAxis;
  pose: ModulePose;
}

export type Body = RoundBody | SlabBody;

const isRound = (body: Body): body is RoundBody => 'r' in body;

/** From a module's own measure to the station's. */
function outOf(narrowAxis: NarrowAxis, { x, z, rotY }: ModulePose, { a, y }: SectionPoint, b: number): Vec {
  const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
  const at = sectionToWorld(narrowAxis, a, y, b);
  return { x: x + at.x * cos + at.z * sin, y, z: z - at.x * sin + at.z * cos };
}

/** A tank of a module that stands at `pose`. */
export function tankLine(profile: OctagonProfile, tank: HullTank, pose = HERE): RoundBody {
  const middle = tankMiddle(profile, tank);
  const r = tank.across / 2;
  const half = Math.max(0, tank.long / 2 - r);
  const [from, to] = [-half, half].map((by) => outOf(profile.narrowAxis, pose, middle, tank.along + by));
  return { from, to, r };
}

/** The hull of a module that stands at `pose`. */
export const hullBody = (profile: OctagonProfile, pose = HERE): SlabBody =>
  ({ outline: profile.outline, from: -profile.longHalf, to: profile.longHalf, narrowAxis: profile.narrowAxis, pose });

/** What one on a module at `pose` takes of the space there. */
export function bodiesOf(profile: OctagonProfile, f: HullFitting, pose = HERE): Body[] {
  return isPanel(f) ? panelSlabs(profile, f).map((slab) => ({ ...slab, narrowAxis: profile.narrowAxis, pose })) : [tankLine(profile, f, pose)];
}

/** Points along a line, no further apart than half a metre. */
function along({ from, to }: RoundBody): Vec[] {
  const n = Math.ceil(2 * Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = n === 0 ? 0 : i / n;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
  });
}

/** How far a point is from an outline with no corner going in; 0 inside it. */
function fromOutline(outline: readonly SectionPoint[], a: number, y: number): number {
  let [left, right] = [false, false];
  let nearest = Infinity;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const [da, dy] = [q.a - p.a, q.y - p.y];
    const turn = da * (y - p.y) - dy * (a - p.a);
    if (turn > 0) left = true;
    if (turn < 0) right = true;
    const t = Math.max(0, Math.min(1, ((a - p.a) * da + (y - p.y) * dy) / (da * da + dy * dy)));
    nearest = Math.min(nearest, Math.hypot(a - p.a - t * da, y - p.y - t * dy));
  });
  return left && right ? nearest : 0;
}

/** How far a point is from something with flat sides; 0 inside it. */
function fromSlab({ outline, from, to, narrowAxis, pose: { x, z, rotY } }: SlabBody, p: Vec): number {
  const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
  const [dx, dz] = [p.x - x, p.z - z];
  const [lx, lz] = [dx * cos - dz * sin, dx * sin + dz * cos];
  const [a, b] = narrowAxis === 'x' ? [lx, lz] : [lz, lx];
  return Math.hypot(fromOutline(outline, a, p.y), Math.max(0, from - b, b - to));
}

/** How far a point is from a body; 0 inside it. */
export function farFrom(body: Body, p: Vec): number {
  if (!isRound(body)) return fromSlab(body, p);
  const { from, to, r } = body;
  const way = less(to, from);
  const long = way.x ** 2 + way.y ** 2 + way.z ** 2;
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - from.x) * way.x + (p.y - from.y) * way.y + (p.z - from.z) * way.z) / long));
  return Math.max(0, Math.hypot(p.x - from.x - way.x * t, p.y - from.y - way.y * t, p.z - from.z - way.z * t) - r);
}

const cornersOf = ({ outline, from, to, narrowAxis, pose }: SlabBody): Vec[] =>
  outline.flatMap((p) => [outOf(narrowAxis, pose, p, from), outOf(narrowAxis, pose, p, to)]);

const crossed = (a: Vec, b: Vec): Vec => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const less = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** The ways its edges run: along the module first, then round its outline. */
function edgesOf(corners: readonly Vec[]): Vec[] {
  const n = corners.length;
  return [less(corners[1], corners[0]), ...Array.from({ length: n / 2 }, (_, i) => less(corners[(2 * i + 2) % n], corners[2 * i]))];
}

/** Do two of them go into each other? Not if there is a way to look from which
 *  a gap is seen between them. For shapes with no corner going in, that is
 *  along a side of one, or along an edge of each. */
function slabsMeet(a: SlabBody, b: SlabBody): boolean {
  const [ca, cb] = [cornersOf(a), cornersOf(b)];
  const [ea, eb] = [edgesOf(ca), edgesOf(cb)];
  const ways = [
    ea[0], eb[0], ...ea.slice(1).map((e) => crossed(ea[0], e)), ...eb.slice(1).map((e) => crossed(eb[0], e)),
    ...ea.flatMap((e) => eb.map((f) => crossed(e, f))),
  ];
  return ways.every((way) => {
    const long = Math.hypot(way.x, way.y, way.z);
    if (long < 1e-6) return true;
    const spread = (corners: readonly Vec[]): [number, number] => {
      const at = corners.map((p) => (p.x * way.x + p.y * way.y + p.z * way.z) / long);
      return [Math.min(...at), Math.max(...at)];
    };
    const [[a0, a1], [b0, b1]] = [spread(ca), spread(cb)];
    return a0 < b1 - 1e-6 && b0 < a1 - 1e-6;
  });
}

/** Do two bodies go into each other? */
export function bodiesMeet(a: Body, b: Body): boolean {
  if (isRound(a) && isRound(b)) {
    const others = along(b);
    return along(a).some((p) => others.some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < a.r + b.r));
  }
  if (isRound(a)) return along(a).some((p) => fromSlab(b as SlabBody, p) < a.r);
  return isRound(b) ? bodiesMeet(b, a) : slabsMeet(a, b);
}

/** How far from the middle of the station's measure the furthest bit of these
 *  is, on a module at `pose`; 0 for none. */
export function furthest(profile: OctagonProfile, fittings: readonly HullFitting[], pose = HERE): number {
  const far = (p: Vec, r = 0): number => Math.hypot(p.x, p.y, p.z) + r;
  return Math.max(0, ...fittings.flatMap((f) => bodiesOf(profile, f, pose)).map((body) =>
    (isRound(body) ? Math.max(far(body.from, body.r), far(body.to, body.r)) : Math.max(...cornersOf(body).map((p) => far(p))))));
}

/** A body's floor plan, as far as it reaches between the heights `low` and
 *  `high`; null for one that doesn't. */
export function planOf(body: Body, low = -Infinity, high = Infinity): { x0: number; x1: number; z0: number; z1: number } | null {
  const [at, r] = isRound(body) ? [[body.from, body.to], body.r] : [cornersOf(body), 0];
  const [lowest, highest] = [Math.min(...at.map(({ y }) => y)) - r, Math.max(...at.map(({ y }) => y)) + r];
  if (highest < low || lowest > high) return null;
  return {
    x0: Math.min(...at.map(({ x }) => x)) - r, x1: Math.max(...at.map(({ x }) => x)) + r,
    z0: Math.min(...at.map(({ z }) => z)) - r, z1: Math.max(...at.map(({ z }) => z)) + r,
  };
}
