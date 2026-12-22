/**
 * 🛢️ Fuel tanks on the outside of a module (issue 500).
 *
 * Dorkmo's three pictures (2026-12-22): four thin tanks on a module's slopes,
 * eight fat ones all the way round, five fat ones on some of its sides, "should
 * have different size options". A tank lies along the module, on brackets, one
 * to each of the octagon's eight sides, as thick and as long as was picked.
 *
 * What a module has room for is decided here, and what a tank holds; what one
 * takes to build is in moduleSize.ts. exteriorDoc.ts keeps the tanks of a
 * room's module, hullTankJob.ts has the robots put them up and take them off,
 * and hullTankParts.ts has what one looks like.
 *
 * Pure: no DOM, no docs. The station's atlas reads it too, so it imports
 * nothing of the robots' jobs. Pinned by hullTank.test.ts.
 */

import { DOCK_HALF_LEN } from './adapter';
import type { DoorWall } from './doorLayoutDoc';
import { ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';
import { SURFACES, SURFACE_BY_EDGE, type HullSurface, type NarrowAxis, type OctagonProfile, type SectionPoint } from './hullSection';

export interface TankSize {
  /** How thick it is, in metres. */
  across: number;
  /** How much of the module it takes, in metres: the pipes at its ends are in
   *  that. */
  long: number;
}

export interface HullTank extends TankSize {
  /** The side of the hull it lies on… */
  side: HullSurface;
  /** …and where along the module its middle is. */
  along: number;
}

/** How thick a tank can be. On a module 12 m across, 3 m are the thin tanks of
 *  the pictures and 6 m the fat ones. */
export const TANK_ACROSS: readonly number[] = [1.5, 3, 4.5, 6];

/** The shortest and the longest tank, and what lies between two lengths. */
export const TANK_LONG_MIN = 6;
export const TANK_LONG_MAX = ROOM_TILE_MAX * TILE_SIZE;
export const TANK_LONG_STEP = 2;

/** Shape guard: a tank's size as a peer wrote it. */
export function isTankSize({ across, long }: Partial<TankSize>): boolean {
  return TANK_ACROSS.includes(across!) && Number.isInteger(long)
    && long! >= TANK_LONG_MIN && long! <= TANK_LONG_MAX && long! % TANK_LONG_STEP === 0;
}

export function isHullTank(v: unknown): v is HullTank {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Partial<HullTank>;
  return isTankSize(t) && SURFACES.includes(t.side!) && typeof t.along === 'number' && Math.abs(t.along) <= TANK_LONG_MAX;
}

/** The tanks of a module as a peer tells of them: those that make sense, one
 *  to a side. */
export function cleanTanks(v: unknown): HullTank[] {
  if (!Array.isArray(v)) return [];
  const tanks = v.slice(0, SURFACES.length).filter(isHullTank).map(({ side, across, long, along }) => ({ side, across, long, along }));
  return tanks.filter(({ side }, i) => tanks.findIndex((t) => t.side === side) === i);
}

/** The thickest tank a module takes: half as thick as the module, so that the
 *  tanks on two sides next to each other never touch. */
export function thickestOn({ narrowHalf }: Pick<OctagonProfile, 'narrowHalf'>): number {
  return Math.max(...TANK_ACROSS.filter((across) => across <= narrowHalf));
}

/** The longest tank there can be on a stretch this long; 0 if that is too
 *  short for any. */
export function longestIn(metres: number): number {
  const long = Math.floor((metres + 1e-6) / TANK_LONG_STEP) * TANK_LONG_STEP;
  return long < TANK_LONG_MIN ? 0 : Math.min(TANK_LONG_MAX, long);
}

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

// ── Where a tank lies ────────────────────────────────────────────────────────

/** How far off the hull. */
export const TANK_GAP = 0.15;

/** The middle of a side in the module's cross-section, and the way out of it. */
export function middleOfSide({ outline }: OctagonProfile, side: HullSurface): { at: SectionPoint; out: SectionPoint; wide: number } {
  const i = SURFACE_BY_EDGE.indexOf(side);
  const [p, q] = [outline[i], outline[(i + 1) % outline.length]];
  const wide = Math.hypot(q.a - p.a, q.y - p.y);
  return { at: { a: (p.a + q.a) / 2, y: (p.y + q.y) / 2 }, out: { a: -(q.y - p.y) / wide, y: (q.a - p.a) / wide }, wide };
}

/** A tank's middle in the module's cross-section. */
export function tankMiddle(profile: OctagonProfile, { side, across }: Pick<HullTank, 'side' | 'across'>): SectionPoint {
  const { at, out } = middleOfSide(profile, side);
  const off = TANK_GAP + across / 2;
  return { a: at.a + out.a * off, y: at.y + out.y * off };
}

/** How far a tank reaches out past the line of the long wall it is next to. */
export function pastWall(profile: OctagonProfile, tank: Pick<HullTank, 'side' | 'across'>): number {
  return Math.max(0, Math.abs(tankMiddle(profile, tank).a) + tank.across / 2 - profile.narrowHalf);
}

/** The long wall a slope goes on from. */
const WALL_BY: Partial<Record<HullSurface, HullSurface>> = {
  'roof-neg': 'wall-neg', 'basement-neg': 'wall-neg', 'roof-pos': 'wall-pos', 'basement-pos': 'wall-pos',
};

/** Does a tank leave a door in a long wall the room to be used: is it on
 *  another wall, and if it is on a slope over or under this one, no further
 *  out than half a docking port? Then two modules side by side at that door
 *  can both have one. */
export function clearOfDoors(profile: OctagonProfile, tank: Pick<HullTank, 'side' | 'across'>, wall: HullSurface): boolean {
  return WALL_BY[tank.side] !== wall || pastWall(profile, tank) <= DOCK_HALF_LEN;
}

/** Something in or on a side of the hull that a tank can't lie over, by the
 *  stretch of the module it takes. */
export interface HullSpan {
  side: HullSurface;
  from: number;
  to: number;
  /** As the player knows it: "DOOR 2", "a window". */
  name: string;
  door?: boolean;
}

/** What is known of the outside of a module. */
export interface HullPlan {
  profile: OctagonProfile;
  /** The stretch with straight sides: a cupola has the rest. */
  run: readonly [number, number];
  taken: readonly HullSpan[];
  /** The tanks there are, or are being built. One to a side. */
  tanks: readonly HullTank[];
}

/** "roof", "roof and underside", "roof, underside and left wall". */
export const listed = (names: readonly string[]): string =>
  (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

const each = <T>(of: Iterable<T>): T[] => [...new Set(of)];

/** Does a tank lie over this stretch of its side? */
const over = ({ along, long }: HullTank, { from, to }: Pick<HullSpan, 'from' | 'to'>): boolean =>
  from < along + long / 2 - 1e-6 && to > along - long / 2 + 1e-6;

/** Does one of these tanks lie on this side, anywhere from `from` to `to`? */
export const tankBetween = (tanks: readonly HullTank[], side: HullSurface, from: number, to: number): boolean =>
  tanks.some((t) => t.side === side && over(t, { from, to }));

/** Is a tank as a whole on the stretch of the module with straight sides? */
export const tankInRun = ({ along, long }: HullTank, [from, to]: readonly [number, number]): boolean =>
  along - long / 2 >= from - 1e-6 && along + long / 2 <= to + 1e-6;

/** Why this side takes no tank so thick, wherever it lies, or null. */
function sideBlocker({ profile, taken, tanks }: HullPlan, tank: Pick<HullTank, 'side' | 'across'>): string | null {
  if (tanks.some((t) => t.side === tank.side)) return 'there is a fuel tank already';
  const thickest = thickestOn(profile);
  if (tank.across > thickest) return `a module ${2 * profile.narrowHalf} m across takes tanks ${thickest} m thick at most`;
  const doors = each(taken.filter((t) => t.door && !clearOfDoors(profile, tank, t.side)).map((t) => t.name));
  if (doors.length === 0) return null;
  const fits = TANK_ACROSS.filter((across) => clearOfDoors(profile, { ...tank, across }, WALL_BY[tank.side]!)).pop();
  return `${listed(doors)} ${doors.length > 1 ? 'are' : 'is'} in the wall next to it, and a module there would hit it: ${fits ? `${fits} m thick is the most` : 'none fits there'}`;
}

/** Why a tank can't lie right there, or null. `hits`: what beyond the module
 *  it would run into, or null. */
export function tankBlocker(plan: HullPlan, tank: HullTank, hits: (tank: HullTank) => string | null): string | null {
  const side = sideBlocker(plan, tank);
  if (side) return side;
  if (!tankInRun(tank, plan.run)) return 'it would reach past the end of the straight sides';
  const names = each(plan.taken.filter((t) => t.side === tank.side && over(tank, t)).map((t) => t.name));
  if (names.length > 0) return `${listed(names)} ${names.length > 1 ? 'are' : 'is'} in the way`;
  const other = hits(tank);
  return other && `it would run into ${other}`;
}

/** The stretches of a side nothing is on. */
function freeOn({ run, taken }: HullPlan, side: HullSurface): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = run[0];
  for (const t of taken.filter((s) => s.side === side).sort((a, b) => a.from - b.from)) {
    if (t.from > from) out.push([from, Math.min(t.from, run[1])]);
    from = Math.max(from, t.to);
  }
  if (from < run[1]) out.push([from, run[1]]);
  return out;
}

/** Where on a side a tank of this size can lie, as near the middle of the
 *  module as it goes; or why it can't. */
export function placeTank(plan: HullPlan, side: HullSurface, size: TankSize, hits: (tank: HullTank) => string | null): { tank: HullTank } | { refusal: string } {
  const refusal = sideBlocker(plan, { side, across: size.across });
  if (refusal) return { refusal };
  const free = freeOn(plan, side);
  const half = size.long / 2;
  const places = free.filter(([from, to]) => to - from >= size.long - 1e-6).flatMap(([from, to]) => {
    const [first, last] = [from + half, to - half];
    // The nearest to the middle, and on from there to both ends of the stretch.
    const near = Math.min(Math.max(0, first), last);
    const more = Array.from({ length: Math.floor(last - first) + 1 }, (_, k) => [near - k, near + k]).flat();
    return [near, ...more, first, last].filter((at) => at >= first - 1e-6 && at <= last + 1e-6);
  });
  if (places.length === 0) {
    const names = each([
      ...plan.taken.filter((t) => t.side === side).map((t) => t.name),
      ...(plan.run[1] - plan.run[0] < 2 * plan.profile.longHalf - 0.1 ? ['the cupola'] : []),
    ]);
    const longest = longestIn(Math.max(0, ...free.map(([from, to]) => to - from)));
    const why = names.length > 0 ? `${listed(names)} ${names.length > 1 ? 'are' : 'is'} in the way` : `the module is ${2 * plan.profile.longHalf} m long`;
    return { refusal: longest > 0 ? `${why}: ${longest} m is the longest that fits` : why };
  }
  let first: string | null = null;
  for (const along of each(places).sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const tank: HullTank = { side, across: size.across, long: size.long, along: along || 0 };
    const hit = hits(tank);
    if (!hit) return { tank };
    first ??= hit;
  }
  return { refusal: `it would run into ${first}` };
}

/** Why a door can't be at `lateral` in a long wall of a module with these
 *  tanks, or null. `lane`: half the width it keeps clear outside. */
export function doorByTank(profile: OctagonProfile, tanks: readonly HullTank[], wall: 'wall-neg' | 'wall-pos', lateral: number, lane: number): string | null {
  if (tankBetween(tanks, wall, lateral - lane, lateral + lane)) return 'a fuel tank is on the outside there';
  return tanks.every((t) => clearOfDoors(profile, t, wall)) ? null : 'the fuel tanks outside leave no room for a module at this wall';
}

// ── What else is out there ───────────────────────────────────────────────────

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** A tank as the line through its middle and how thick it is round that. */
export interface TankLine {
  from: Vec;
  to: Vec;
  r: number;
}

/** A module's place: its middle and its turn. */
export interface ModulePose {
  x: number;
  z: number;
  rotY: number;
}

/** A tank of a module that stands at `pose`. */
export function tankLine(profile: OctagonProfile, tank: HullTank, { x, z, rotY }: ModulePose = { x: 0, z: 0, rotY: 0 }): TankLine {
  const { a, y } = tankMiddle(profile, tank);
  const r = tank.across / 2;
  const half = Math.max(0, tank.long / 2 - r);
  const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
  const at = (b: number): Vec => {
    const [lx, lz] = profile.narrowAxis === 'x' ? [a, b] : [b, a];
    return { x: x + lx * cos + lz * sin, y, z: z - lx * sin + lz * cos };
  };
  return { from: at(tank.along - half), to: at(tank.along + half), r };
}

/** Points along a line, no further apart than half a metre. */
function along({ from, to }: TankLine): Vec[] {
  const n = Math.ceil(2 * Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = n === 0 ? 0 : i / n;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
  });
}

/** How far a point is from an octagon; 0 inside it. */
function fromSection({ outline }: OctagonProfile, a: number, y: number): number {
  let out = false;
  let nearest = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i];
    const q = outline[(i + 1) % outline.length];
    const [da, dy] = [q.a - p.a, q.y - p.y];
    // The outline runs clockwise: what is on the left of a side is outside.
    if (da * (y - p.y) - dy * (a - p.a) > 0) out = true;
    const t = Math.max(0, Math.min(1, ((a - p.a) * da + (y - p.y) * dy) / (da * da + dy * dy)));
    nearest = Math.min(nearest, Math.hypot(a - p.a - t * da, y - p.y - t * dy));
  }
  return out ? nearest : 0;
}

/** Does a tank go into the hull of a module of this shape that stands at
 *  `pose`? */
export function runsInto(tank: TankLine, profile: OctagonProfile, { x, z, rotY }: ModulePose): boolean {
  const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
  return along(tank).some((p) => {
    const [dx, dz] = [p.x - x, p.z - z];
    const [lx, lz] = [dx * cos - dz * sin, dx * sin + dz * cos];
    const [a, b] = profile.narrowAxis === 'x' ? [lx, lz] : [lz, lx];
    return Math.hypot(fromSection(profile, a, p.y), Math.max(0, Math.abs(b) - profile.longHalf)) < tank.r;
  });
}

/** Do two tanks go into each other? */
export function tanksMeet(a: TankLine, b: TankLine): boolean {
  const others = along(b);
  return along(a).some((p) => others.some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < a.r + b.r));
}

/** A tank's floor plan, as far as it reaches between the heights `low` and
 *  `high`; null for one that doesn't. */
export function planOf({ from, to, r }: TankLine, low: number, high: number): { x0: number; x1: number; z0: number; z1: number } | null {
  if (from.y + r < low || from.y - r > high) return null;
  return {
    x0: Math.min(from.x, to.x) - r, x1: Math.max(from.x, to.x) + r,
    z0: Math.min(from.z, to.z) - r, z1: Math.max(from.z, to.z) + r,
  };
}

// ── What it holds ────────────────────────────────────────────────────────────

/** How many of the slimmest ones side by side are as wide as this tank. */
export const slims = ({ across }: Pick<TankSize, 'across'>): number => across / TANK_ACROSS[0];

/** The fuel a tank takes: by its size, 100 units (as much as a small tank
 *  inside a room: shipDoc.ts TANK_CAPACITY) to two metres of the slimmest. */
export function tankHolds(size: TankSize): number {
  return 50 * slims(size) ** 2 * size.long;
}

/** The straps that hold a tank to its brackets, two at the least. */
export function strapsOn({ long }: Pick<TankSize, 'long'>): number {
  return Math.max(2, Math.round(long / 6));
}

/** "3 m thick, 12 m long". */
export function tankSizeText({ across, long }: TankSize): string {
  return `${across} m thick, ${long} m long`;
}

/** "4 fuel tanks". */
export const tankCount = (n: number): string => `${n} fuel tank${n === 1 ? '' : 's'}`;
