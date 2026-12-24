/**
 * 🛢️ Fuel tanks on the outside of a module (issue 500).
 *
 * Dorkmo's three pictures (2026-12-22): four thin tanks on a module's slopes,
 * eight fat ones all the way round, five fat ones on some of its sides, "should
 * have different size options". A tank lies along the module, on brackets, one
 * to each of the octagon's eight sides, as thick and as long as was picked.
 *
 * The sizes there are and what a tank holds are here; where one can go is
 * decided in hullFitting.ts, and what one takes to build is in moduleSize.ts.
 * exteriorDoc.ts keeps the tanks of a room's module, hullJob.ts has the robots
 * put them up and take them off, and hullTankParts.ts has what one looks like.
 *
 * Pure: no DOM, no docs. The station's atlas reads it too, so it imports
 * nothing of the robots' jobs. Pinned by hullTank.test.ts.
 */

import { ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';
import { SURFACES, middleOfSide, type HullSurface, type OctagonProfile, type SectionPoint } from './hullSection';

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

/** What has a kind is a panel (hullFitting.ts isPanel), or nothing at all. */
export function isHullTank(v: unknown): v is HullTank {
  if (typeof v !== 'object' || v === null || 'kind' in v) return false;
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

/** How far off the hull a tank lies. */
export const TANK_GAP = 0.15;

/** A tank's middle in the module's cross-section. */
export function tankMiddle(profile: OctagonProfile, { side, across }: Pick<HullTank, 'side' | 'across'>): SectionPoint {
  const { at, out } = middleOfSide(profile, side);
  const off = TANK_GAP + across / 2;
  return { a: at.a + out.a * off, y: at.y + out.y * off };
}

/** How far the thickest tanks a module takes reach out of it. */
export const tanksReach = (profile: OctagonProfile): number => TANK_GAP + thickestOn(profile);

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
