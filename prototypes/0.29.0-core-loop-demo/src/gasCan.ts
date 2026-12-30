/**
 * 🛢️ What is in a gas can: a tank in a steel frame that players take from one room to another.
 *
 * Dorkmo's idea (2026-12-28, with a picture of one): "Perhaps we should allow for ship to ship
 * transfer of liquids and gases? Perhaps we could also make server rack sized gas can that can
 * be moved around and between doors?"
 *
 * It takes hydrogen, oxygen, water or CO₂, one of them at a time, and as much of it as comes of
 * the ice that fills a crate. It is filled out of the tanks of the module it stands in, emptied
 * into those of whichever it is taken to, or into another can (gasCanHere.ts). In a room's
 * records it is a crate (crates.ts): it has an owner, who says who else may take something out,
 * and what is in it is all that ever went in, less all that came out.
 *
 * Two who each put something else into an empty one at the same moment have both in it. Nothing
 * more goes in then before one of them is out again.
 *
 * Pure: no DOM, no docs. Pinned by gasCan.test.ts.
 */

import { cargoList, cargoPiles, type Cargo } from './cargo';
import { boxedName } from './benchRecipes';
import { CRATE_LIMIT, boxOf, isCan, type Crate } from './crates';
import { TANK_COLOR, TANK_NAMES, type TankFor } from './hullTank';
import { FUEL_PER_ICE } from './iceFuel';
import { ORES, eachOre, listed, oreTotal, type OreCount } from './ore';
import type { Propellant } from './propellants';

/** What goes into one, by the name it is counted by: a count takes letters only (ore.ts
 *  asOreCount), so CO₂ is spelled out. */
export type Fluid = Propellant | 'water' | 'carbondioxide';

export interface FluidInfo {
  kind: Fluid;
  /** The tanks round a hull that are for it (hullTank.ts), with its name and color there. */
  tank: TankFor;
  name: string;
  css: string;
  /** So much of it comes of one unit of ice, and counts as one of what a ship carries. */
  each: number;
  /** What a can holds. */
  holds: number;
}

const fluid = (kind: Fluid, tank: TankFor, each: number): FluidInfo =>
  ({ kind, tank, name: TANK_NAMES[tank], css: TANK_COLOR[tank], each, holds: each * CRATE_LIMIT });

export const FLUIDS: readonly FluidInfo[] = [
  fluid('hydrogen', 'hydrogen', FUEL_PER_ICE), fluid('oxygen', 'oxygen', FUEL_PER_ICE), fluid('water', 'water', 1), fluid('carbondioxide', 'co2', 1),
];

export const fluidInfo = (kind: Fluid): FluidInfo => FLUIDS.find((one) => one.kind === kind)!;

/** What there is of one of them in a count. */
export const fluidOf = (of: Cargo, kind: Fluid): number => of[kind] ?? 0;

type Inside = Pick<Crate, 'ore' | 'owes'>;

/** Those that are in a can, in the order of the list. */
export const fluidsIn = ({ ore }: Pick<Inside, 'ore'>): FluidInfo[] => FLUIDS.filter(({ kind }) => fluidOf(ore, kind) > 0);

/** 📮 The ore that goes along with a can, for whoever takes it where it is sent (freight.ts): none of that is
 *  in the can, but it is written down as if it were. */
export const fareOf = (ore: Cargo): OreCount => eachOre((kind) => ore[kind]);

/** The units that what is in a can counts as, of all that a ship can carry (robotDig.ts
 *  loadLimit). One that is full weighs as much as a full crate. */
export const canLoad = (ore: Cargo): number => FLUIDS.reduce((sum, { kind, each }) => sum + Math.ceil(fluidOf(ore, kind) / each), 0);
/** …📮 with what goes along with it. */
export const loadWithFare = (ore: Cargo): number => canLoad(ore) + oreTotal(fareOf(ore));

/** A count without what goes into gas cans. (That is in a crate that nobody sees, 🏷️ where somebody paid
 *  with it.) */
export const withoutFluids = (cargo: Cargo): Cargo => {
  const rest = { ...cargo };
  for (const { kind } of FLUIDS) delete rest[kind];
  return rest;
};

/** How much more of one goes into a can, on a ship that can carry so many `units` more: none while
 *  there is something else in it, or it owes something else. (What it owes of this one goes in on
 *  top: that is out of it already, and elsewhere.) */
export function roomFor({ ore, owes }: Inside, kind: Fluid, units = Infinity): number {
  const others = [ore, owes].some((count) => Object.entries(count).some(([other, n]) => other !== kind && n > 0 && !isOre(other)));
  if (others) return 0;
  const [{ each, holds }, has] = [fluidInfo(kind), fluidOf(ore, kind)];
  const carries = (Math.ceil(has / each) + Math.max(0, units)) * each;
  return Math.max(0, Math.min(holds, carries) - has) + fluidOf(owes, kind);
}

const isOre = (kind: string): boolean => ORES.some((one) => one.kind === kind);

/** How full it is, from 0 to 1. */
export const fullness = (ore: Cargo): number => Math.min(1, FLUIDS.reduce((sum, { kind, holds }) => sum + fluidOf(ore, kind) / holds, 0));

/** "1,000 hydrogen or oxygen, or 50 water or CO₂". */
export const CAN_HOLDS = [...new Set(FLUIDS.map(({ holds }) => holds))]
  .map((most) => `${most.toLocaleString('en-US')} ${FLUIDS.filter(({ holds }) => holds === most).map(({ name }) => name).join(' or ')}`).join(', or ');

/** "1,000 hydrogen". */
export const fluidWords = (kind: Fluid, units: number): string => `${units.toLocaleString('en-US')} ${fluidInfo(kind).name}`;

/** "1,000 hydrogen and 20 water"; '' for nothing. */
export const fluidList = (ore: Cargo): string => listed(fluidsIn({ ore }).map(({ kind }) => fluidWords(kind, fluidOf(ore, kind))));

/** All of it in words, whether it goes into crates or into cans: "4 copper ore and 200 oxygen". */
export const goodsList = (cargo: Cargo): string => listed([...cargoPiles(cargo), ...fluidsIn({ ore: cargo }).map(({ kind }) => fluidWords(kind, fluidOf(cargo, kind)))]);

/** What is in a crate, or a can, in words. 🛠️ Of a machine in its box that is which it is. */
export function contentsOf({ id, ore, label }: Pick<Crate, 'id' | 'ore'> & Partial<Pick<Crate, 'label'>>): string {
  const boxed = label && boxOf({ label, ore });
  return boxed ? `${boxedName(boxed.kind)} in its box` : isCan(id) ? fluidList(ore) : cargoList(ore);
}
