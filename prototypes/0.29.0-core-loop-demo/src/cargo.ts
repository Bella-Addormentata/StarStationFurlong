/**
 * 📦 What can lie in a crate (crates.ts): ore and ice, which come out of a player's pack,
 * and 🧱 building materials, which come from what the room has of them (moduleBuildDoc.ts)
 * and go to whichever room the crate is emptied in. Those are never in a pack: who wants them
 * somewhere else takes the crate there.
 *
 * All of it is counted alike, a unit each. A building material takes two or three units of
 * ore (workshop.ts), so whoever makes them first has fewer crates to haul.
 *
 * Pure: no DOM, no docs. Pinned by cargo.test.ts.
 */

import type { Fluid } from './gasCan';
import { MATERIALS, eachKind } from './moduleBuild';
import type { MaterialKind, Materials } from './moduleBuild';
import { ORES, listed, noOre } from './ore';
import type { OreCount, OreKind } from './ore';

/** A building material as a crate counts it: by its own name, but for the copper pipes, as
 *  `copper` is the ore there. */
export type PartKind = Exclude<MaterialKind, 'copper'> | 'pipe';
export type CargoKind = OreKind | PartKind;

/** A count of what is in a crate: of every ore, and of the building materials that there are. 🛢️ Or
 *  of what is in a gas can (gasCan.ts), into which nothing of that ever goes. */
export type Cargo = OreCount & { [kind in PartKind | Fluid]?: number };

export interface CargoInfo {
  kind: CargoKind;
  /** Which building material it is, if it is one. */
  part?: MaterialKind;
  /** One of it, and more. */
  one: string;
  many: string;
  /** Its name on a screen. */
  css: string;
}

const PARTS: Record<MaterialKind, { kind: PartKind; css: string }> = {
  beam: { kind: 'beam', css: '#a9b8c8' },
  plate: { kind: 'plate', css: '#e3e8ec' },
  insulation: { kind: 'insulation', css: '#e0cc9a' },
  copper: { kind: 'pipe', css: '#e79a72' },
};

export const CARGO: readonly CargoInfo[] = [
  ...ORES.map(({ kind, name, css }) => ({ kind, one: name, many: name, css })),
  ...MATERIALS.map(({ kind: part, one, many }) => ({ ...PARTS[part], part, one, many })),
];

export const unitsOf = (cargo: Cargo, kind: CargoKind): number => cargo[kind] ?? 0;

/** What so many of a kind are called. */
export const cargoName = ({ one, many }: CargoInfo, units: number): string => (units === 1 ? one : many);

/** "12 iron ore", also of what only a later game knows. */
export function unitsWords(kind: string, units: number): string {
  const info = CARGO.find((one) => one.kind === kind);
  return `${units} ${info ? cargoName(info, units) : kind}`;
}

/** "12 iron ore", "8 steel beams" and so on, of each kind that there is any of. */
export const cargoPiles = (cargo: Cargo): string[] =>
  CARGO.filter(({ kind }) => unitsOf(cargo, kind) > 0).map((info) => `${unitsOf(cargo, info.kind)} ${cargoName(info, unitsOf(cargo, info.kind))}`);

/** "12 iron ore, 8 steel beams and 1 copper pipe"; '' for none at all. */
export const cargoList = (cargo: Cargo): string => listed(cargoPiles(cargo));

/** The building materials among it, as a room counts them… */
export const partsIn = (cargo: Cargo): Materials => eachKind((part) => unitsOf(cargo, PARTS[part].kind));

/** …and a room's, as a crate does. */
export function asCargo(parts: Materials): Cargo {
  return { ...noOre(), ...Object.fromEntries(MATERIALS.map(({ kind }) => [PARTS[kind].kind, parts[kind]])) };
}
