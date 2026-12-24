/**
 * 🛢️ Fuel tanks on the outside of a module (issue 500).
 *
 * Dorkmo's three pictures (2026-12-22): four thin tanks on a module's slopes,
 * eight fat ones all the way round, five fat ones on some of its sides, "should
 * have different size options". A tank lies along the module, on brackets, one
 * to each of the octagon's eight sides, as thick and as long as was picked.
 * ⚗️ It is for fuel, or for hydrogen or oxygen alone (propellants.ts), 💧 for water
 * (water.ts), 🌫️ or for CO₂ (co2.ts).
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
import { PROPELLANTS, type Propellant, type Tank, type TankKind } from './propellants';

/** What a tank can be for alone. */
export type TankFor = Propellant | 'water' | 'co2';
const FOR_ONE: readonly TankFor[] = [...PROPELLANTS, 'water', 'co2'];

/** All the kinds there are outside, in the order they are told of. */
export type HullTankKind = 'fuel' | TankFor;
export const TANK_KINDS: readonly HullTankKind[] = ['fuel', ...FOR_ONE];

/** The color of a tank's foil (moduleBuildPaint.ts), and wherever it is told from
 *  the others by one. */
export const TANK_COLOR: Record<HullTankKind, string> = { fuel: '#c99538', hydrogen: '#aeb7bf', oxygen: '#5a93c4', water: '#3f9f95', co2: '#8c74b4' };

/** What is in it, as it is written. */
export const TANK_NAMES: Record<HullTankKind, string> = { fuel: 'fuel', hydrogen: 'hydrogen', oxygen: 'oxygen', water: 'water', co2: 'CO₂' };

export interface TankSize {
  /** How thick it is, in metres. */
  across: number;
  /** How much of the module it takes, in metres: the pipes at its ends are in
   *  that. */
  long: number;
  /** ⚗️ What it is for alone. A fuel tank has none. */
  kind?: TankFor;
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

export const tankKind = ({ kind }: Pick<TankSize, 'kind'>): HullTankKind => kind ?? 'fuel';

/** Shape guard: a tank's size as a peer wrote it. */
export function isTankSize({ across, long, kind }: Partial<TankSize>): boolean {
  return TANK_ACROSS.includes(across!) && Number.isInteger(long)
    && long! >= TANK_LONG_MIN && long! <= TANK_LONG_MAX && long! % TANK_LONG_STEP === 0
    && (kind === undefined || FOR_ONE.includes(kind));
}

export function isHullTank(v: unknown): v is HullTank {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Partial<HullTank>;
  return isTankSize(t) && SURFACES.includes(t.side!) && typeof t.along === 'number' && Math.abs(t.along) <= TANK_LONG_MAX;
}

/** A tank without what else its record has. */
export const plainTank = ({ side, across, long, along, kind }: HullTank): HullTank => ({ side, across, long, along, ...(kind && { kind }) });

/** ⚗️ A tank as its room's doc keeps it: one that is for something else than fuel
 *  has its thickness by another name. v0.59.0 looks at no kind, so it would take one
 *  for a fuel tank and fill it with fuel. This way it finds no tank there. */
export function toKept<T extends HullTank>(tank: T): object {
  const { across, ...rest } = tank;
  return tank.kind ? { ...rest, thick: across } : tank;
}

/** …and a kept one as the game has it. Anything else stays what it is. */
export function fromKept<T>(v: T): T {
  const { thick, ...rest } = (v ?? {}) as { kind?: TankFor; thick?: unknown };
  return rest.kind && FOR_ONE.includes(rest.kind) ? ({ ...rest, across: thick } as T) : v;
}

/** The tanks of a module as a peer tells of them: those that make sense, one
 *  to a side. */
export function cleanTanks(v: unknown): HullTank[] {
  if (!Array.isArray(v)) return [];
  const tanks = v.slice(0, SURFACES.length).filter(isHullTank).map(plainTank);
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

/** ⚗️ How much more a tank for one of the two takes than a fuel tank of its size,
 *  which has to have both. One oxygen tank goes with two hydrogen tanks: there
 *  is as much of each in those as in four fuel tanks. */
export const APART: Record<TankKind, number> = { fuel: 1, hydrogen: 2, oxygen: 4 };

/** What a tank takes: by its size, 100 units of fuel (as much as a small tank
 *  inside a room: shipDoc.ts TANK_CAPACITY) to two metres of the slimmest. 💧 Of
 *  water it is as many cubic metres as there is room for, each of them one ice
 *  (water.ts): five to three metres of the slimmest. 🌫️ Of CO₂ a metre of the
 *  slimmest takes what a player breathes out in an hour (co2.ts). */
export function tankHolds(size: TankSize): number {
  const kind = tankKind(size);
  const metres = slims(size) ** 2 * size.long;
  switch (kind) {
    case 'water': return Math.floor((metres * 5) / 3);
    case 'co2': return metres;
    default: return 50 * metres * APART[kind];
  }
}

/** Those that no engine burns anything out of. */
export const isForLife = (kind: string | undefined): kind is 'water' | 'co2' => kind === 'water' || kind === 'co2';

/** What an engine has of these. */
export const engineTanks = (tanks: readonly TankSize[]): Tank[] => tanks.flatMap((t) => {
  const kind = tankKind(t);
  return isForLife(kind) ? [] : [{ kind, holds: tankHolds(t) }];
});

const roomFor = (kind: 'water' | 'co2') => (tanks: readonly TankSize[]): number =>
  tanks.reduce((sum, t) => (tankKind(t) === kind ? sum + tankHolds(t) : sum), 0);

/** 💧 How much ice those for water keep the water of… */
export const waterRoom = roomFor('water');
/** 🌫️ …and how much those for CO₂ hold. */
export const co2Room = roomFor('co2');

/** The straps that hold a tank to its brackets, two at the least. */
export function strapsOn({ long }: Pick<TankSize, 'long'>): number {
  return Math.max(2, Math.round(long / 6));
}

/** "3 m thick, 12 m long". */
export function tankSizeText({ across, long }: TankSize): string {
  return `${across} m thick, ${long} m long`;
}

/** "4 fuel tanks", and "1 oxygen tank" beside them. */
export function tankCounts(tanks: ReadonlyArray<Pick<TankSize, 'kind'>>): string[] {
  return TANK_KINDS.flatMap((kind) => {
    const n = tanks.filter((t) => tankKind(t) === kind).length;
    return n > 0 ? [`${n} ${TANK_NAMES[kind]} tank${n === 1 ? '' : 's'}`] : [];
  });
}
