/**
 * 📐 A module's size, and what it takes to build it, take it apart, make it
 * longer or shorter, or put fuel tanks and solar panels on its outside, and a
 * clone vat in it.
 *
 * Dorkmo's ask (2026-12-22): the size is picked as a build starts and then
 * "somewhat baked in like a cake". The octagon's diameter is permanent; only
 * taking the whole module apart changes that. The length can still change,
 * one 6 m ring at a time, once an end cap has been taken off.
 *
 * So a module is two end caps and a ring for every tile of its length, and
 * everything is costed by those: one more ring costs what the same module
 * would have taken more from the start.
 *
 * Pure. Pinned by moduleSize.test.ts.
 */

import { cupolaEndWalls } from './cupola';
import type { DoorWall } from './doorLayoutDoc';
import { DEFAULT_DIMS, ROOM_TILE_MAX, ROOM_TILE_MIN, TILE_SIZE, type RoomDims } from './floorPlanDoc';
import { isPanel } from './hullFitting';
import { cellsOn, standsUnder, type PanelSize } from './hullPanel';
import { slims, strapsOn, type TankSize } from './hullTank';
import { addMaterialsTo, eachKind, noMaterials, type BuildStepCost, type Materials } from './moduleBuild';

/** The octagon stands across the narrower side: its diameter in tiles… */
export const acrossOf = (d: RoomDims): number => Math.min(d.cols, d.rows);
/** …and the module's length, never less than that. */
export const lengthOf = (d: RoomDims): number => Math.max(d.cols, d.rows);

/** How many metres longer the second is; less than none for shorter. */
export const metresLonger = (from: RoomDims, to: RoomDims): number => (lengthOf(to) - lengthOf(from)) * TILE_SIZE;

/** The walls at its two ends. A square one lies along z. */
export const endWallsOf = (d: RoomDims): readonly DoorWall[] => cupolaEndWalls(d.cols, d.rows);

/** A new module of this diameter and length, both in tiles, as near as there
 *  is one: every new module lies along z. */
export function newModuleDims(across: number, length: number): RoomDims {
  const cols = Math.min(ROOM_TILE_MAX, Math.max(ROOM_TILE_MIN, Math.round(across)));
  return { cols, rows: Math.min(ROOM_TILE_MAX, Math.max(cols, Math.round(length))) };
}

/** The same module `rings` longer (or shorter, under 0), or null when there is
 *  no such size: an octagon no longer than it is wide would lie the other way
 *  round, so one that lies along x keeps a ring more than that. */
export function lengthened(d: RoomDims, rings: number): RoomDims | null {
  const alongX = d.cols > d.rows;
  const length = lengthOf(d) + rings;
  if (rings === 0 || !Number.isInteger(rings) || length > ROOM_TILE_MAX || length < acrossOf(d) + (alongX ? 1 : 0)) return null;
  return alongX ? { cols: length, rows: d.rows } : { cols: d.cols, rows: length };
}

/** "12 m across, 18 m long". */
export function sizeText(d: RoomDims): string {
  return `${acrossOf(d) * TILE_SIZE} m across, ${lengthOf(d) * TILE_SIZE} m long`;
}

// ── What it takes ────────────────────────────────────────────────────────────

const cost = (hours: number, needs: Partial<Materials>): BuildStepCost => ({ hours, needs: { ...noMaterials(), ...needs } });

/** One ring and one end cap of the standard module, 12 m across, over the four
 *  building steps (moduleBuild.ts). */
const RING: readonly BuildStepCost[] = [
  cost(6, { beam: 8 }), cost(2, { beam: 2, plate: 3 }), cost(8, { plate: 8, insulation: 4, copper: 4 }), cost(3, { plate: 1, copper: 3 }),
];
const CAP: readonly BuildStepCost[] = [
  cost(0, {}), cost(2, { beam: 2, plate: 1 }), cost(0, {}), cost(3, { plate: 3, copper: 1 }),
];

/** `k` of a part, in whole materials and half hours, none of them lost. */
const scaled = (part: readonly BuildStepCost[], k: number): BuildStepCost[] => part.map(({ hours, needs }) => ({
  hours: hours === 0 ? 0 : Math.max(0.5, Math.round(hours * k * 2) / 2),
  needs: eachKind((m) => (needs[m] === 0 ? 0 : Math.max(1, Math.round(needs[m] * k)))),
}));

/** A ring grows with the way round it and its floor, a cap with its area. */
const ringOf = (across: number) => scaled(RING, (across + 1) / 3);
const capOf = (across: number) => scaled(CAP, (across * across) / 4);

const times = (part: readonly BuildStepCost[], n: number): BuildStepCost[] =>
  part.map(({ hours, needs }) => ({ hours: hours * n, needs: eachKind((m) => needs[m] * n) }));

const hoursOf = (part: readonly BuildStepCost[]): number => part.reduce((t, s) => t + s.hours, 0);

/** Undoing work goes twice as fast as doing it. */
const UNDOING = 0.5;

/** The same steps the other way round, undone: they need nothing. */
const undone = (part: readonly BuildStepCost[]): BuildStepCost[] =>
  part.map(({ hours }) => cost(hours * UNDOING, {})).reverse();

/** The four steps of building a module of this size. The standard one, two
 *  tiles by two, takes 48 labor hours. */
export function buildSteps(d: RoomDims = DEFAULT_DIMS): BuildStepCost[] {
  const rings = times(ringOf(acrossOf(d)), lengthOf(d));
  const caps = times(capOf(acrossOf(d)), 2);
  return rings.map((s, i) => ({ hours: s.hours + caps[i].hours, needs: addMaterialsTo(s.needs, caps[i].needs) }));
}

/** Taking it apart: the same steps undone, last first. The tanks and panels on
 *  its outside come off with its fittings. */
export function apartSteps(d: RoomDims, outside: readonly FittingSize[] = []): BuildStepCost[] {
  const [fittings, ...rest] = undone(buildSteps(d));
  return [cost(fittings.hours + hoursOf(undone(outside.flatMap(partsOf))), {}), ...rest];
}

/** Another length: one end cap off, rings put in or taken out, and the cap on
 *  again. */
export function lengthSteps(from: RoomDims, to: RoomDims): BuildStepCost[] {
  const more = lengthOf(to) - lengthOf(from);
  const rings = times(ringOf(acrossOf(from)), Math.abs(more));
  const cap = hoursOf(capOf(acrossOf(from)));
  return [cost(cap * UNDOING, {}), ...(more > 0 ? rings : undone(rings)), cost(cap, {})];
}

const billOf = (part: readonly BuildStepCost[]): Materials => part.reduce((t, s) => addMaterialsTo(t, s.needs), noMaterials());

/** All it takes to build a module of this size. */
export function moduleBill(d: RoomDims = DEFAULT_DIMS): Materials {
  return billOf(buildSteps(d));
}

/** All it gives back when it is taken apart, and what is on its outside with
 *  it. */
export function apartBill(d: RoomDims, outside: readonly FittingSize[] = []): Materials {
  return addMaterialsTo(moduleBill(d), hullBill(outside));
}

/** What is left over when it is made shorter. */
export function ringsBill(from: RoomDims, to: RoomDims): Materials {
  return billOf(times(ringOf(acrossOf(from)), Math.abs(lengthOf(to) - lengthOf(from))));
}

// ── Fuel tanks and solar panels on its outside (hullTank.ts, hullPanel.ts) ───

type FittingSize = TankSize | PanelSize;

/** What a hull plate and an insulation blanket cover of a tank, in square
 *  metres: about as much as they do of a module. */
const PLATE_COVERS = 20;
const BLANKET_COVERS = 55;

/** One tank: its brackets, its shell, its foil and straps, and its pipes. */
function tankOf(size: TankSize): BuildStepCost[] {
  const skin = Math.PI * size.across * (size.long + size.across * 0.6);
  const beam = strapsOn(size) * slims(size);
  const plate = Math.max(1, Math.round(skin / PLATE_COVERS));
  const insulation = Math.max(1, Math.round(skin / BLANKET_COVERS));
  const copper = 2 * Math.ceil(slims(size) / 2);
  return [cost(beam * 0.25, { beam }), cost(plate * 0.5, { plate }), cost(insulation, { insulation }), cost(copper * 0.5, { copper })];
}

/** How many square metres of a panel's cells lie on one blanket, and have one
 *  copper pipe's worth of wire in them. */
const CELLS_ON_BLANKET = 40;
const CELLS_TO_COPPER = 20;

/** One solar panel: its mounts, its frame, its cells and its cables. */
function panelOf(size: PanelSize): BuildStepCost[] {
  const { kind, wide, long } = size;
  const insulation = Math.max(1, Math.round(cellsOn(size) / CELLS_ON_BLANKET));
  const copper = Math.max(1, Math.round(cellsOn(size) / CELLS_TO_COPPER));
  const cells = cost((insulation + copper) * 0.5, { insulation, copper });
  const cables = cost(1, { copper: 2 });
  if (kind === 'wing') {
    // Its joint, and then the boom with a crossbar at both ends.
    const beam = Math.round((long + wide) / 3);
    return [cost(2, { beam: 2, plate: 3 }), cost(beam * 0.25, { beam }), cells, cables];
  }
  const beam = Math.round((standsUnder(size) * wide) / 3);
  const plate = Math.max(1, Math.round((wide * long) / 12));
  return [cost(beam * 0.25, { beam }), cost(plate * 0.5, { plate }), cells, cables];
}

const partsOf = (size: FittingSize): BuildStepCost[] => (isPanel(size) ? panelOf(size) : tankOf(size));

/** The four steps of building tanks or panels: the brackets of them all, then
 *  all their shells, and so on. */
export function hullSteps(sizes: readonly FittingSize[]): BuildStepCost[] {
  return sizes.map(partsOf).reduce((sum, one) => sum.map((s, i) => ({
    hours: s.hours + one[i].hours, needs: addMaterialsTo(s.needs, one[i].needs),
  })));
}

/** Taking them off again. */
export function hullOffSteps(sizes: readonly FittingSize[]): BuildStepCost[] {
  return undone(hullSteps(sizes));
}

/** All that these are built of. */
export function hullBill(sizes: readonly FittingSize[]): Materials {
  return billOf(sizes.flatMap(partsOf));
}

/** 🧬 The four steps of a clone vat: about half of what a standard module takes,
 *  which is a lot for a piece of furniture. Not everybody is to have one
 *  (cloneCost.ts). */
export const VAT_STEPS: readonly BuildStepCost[] = [cost(6, { beam: 8 }), cost(8, { plate: 8 }), cost(6, { copper: 16 }), cost(4, { insulation: 8 })];

/** 🧬 …and those of a quad vat: forty times as much, or what twenty standard modules take, for a
 *  clone that takes a fifth of the ice, an eighth of the CO₂ and less than half the hydrogen
 *  (cloneCost.ts QUAD_TAKES). Dorkmo (2027-01-01): "costs substantialy more to construct". */
export const QUAD_VAT_STEPS: readonly BuildStepCost[] = [cost(120, { beam: 400 }), cost(160, { plate: 500 }), cost(120, { copper: 400 }), cost(80, { insulation: 300 })];

/** What went into each of `n` things that took `all` between them: as much
 *  into one as into the next, and nothing left over. */
export function dealtOut(all: Materials, n: number): Materials[] {
  return Array.from({ length: n }, (_, i) => eachKind((k) => Math.floor(all[k] / n) + (i < all[k] % n ? 1 : 0)));
}
