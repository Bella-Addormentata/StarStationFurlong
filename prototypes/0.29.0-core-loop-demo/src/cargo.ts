/**
 * 📦 What can lie in a crate (crates.ts): ore and ice, which come out of a player's pack,
 * and 🧱 building materials, which come from what the room has of them (moduleBuildDoc.ts)
 * and go to whichever room the crate is emptied in. Those are never in a pack: who wants them
 * somewhere else takes the crate there.
 *
 * 🔌 And motors and control boards, which an ELECTRONICS BENCH makes (benchRecipes.ts). Those are in crates alone,
 * neither in a pack nor among a room's building materials: they go from one crate into another as they are sold, and
 * into the box of a machine as it is made.
 *
 * ⚙️ So are metal blocks, which a WORKSHOP casts, and what players cut out of those on a LATHE and a MILL (machining.ts):
 * nozzles, engine bells, gas cylinders, valves, and the neck rings of space suits. 📜 And so are the panels and tubes that they make of
 * building materials on a SHEET ROLLER and a PIPE BENDER. 🪢 And hoses, which a WORKBENCH makes and players in space suits fit
 * between two modules (hoseLine.ts).
 *
 * All of it is counted alike, a unit each. A building material takes two or three units of
 * ore (workshop.ts), so whoever makes them first has fewer crates to haul.
 *
 * Pure: no DOM, no docs. Pinned by cargo.test.ts.
 */

import type { Fluid } from './gasCan';
import { MATERIALS, eachKind } from './moduleBuild';
import type { MaterialKind, Materials } from './moduleBuild';
import { ORES, isMade, listed, madeIn, noOre, oreInfo } from './ore';
import type { ListedKind, MadeKind, OreCount, OreKind, SomeOre } from './ore';

/** A building material as a crate counts it: by its own name, but for the copper pipes, as
 *  `copper` is the ore there. */
export type PartKind = Exclude<MaterialKind, 'copper'> | 'pipe';
/** 🔌 What goes into the harder machines, beside building materials: ⚙️ all but the first two are of metal (machining.ts). */
export type GadgetKind = 'motor' | 'board' | 'block' | 'nozzle' | 'bell' | 'cylinder' | 'valve' | 'ring' | 'panel' | 'squaretube' | 'roundtube' | 'hose';
/** (All but 🧵 yarn and 🧶 rolls of fabric, of which there are too many kinds for a list.) */
export type ListedCargo = ListedKind | PartKind | GadgetKind;
export type CargoKind = OreKind | ListedCargo;

/** A count of what is in a crate: of every ore, and of the building materials that there are. 🛢️ Or
 *  of what is in a gas can (gasCan.ts), into which nothing of that ever goes. */
export type Cargo = OreCount & { [kind in PartKind | GadgetKind | Fluid]?: number };
export type SomeCargo = SomeOre & Omit<Partial<Cargo>, keyof OreCount>;

export interface CargoInfo {
  kind: CargoKind;
  /** Which building material it is, if it is one. */
  part?: MaterialKind;
  /** 🔌 Is it nowhere but in crates? */
  gadget?: true;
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

export const GADGETS: ReadonlyArray<CargoInfo & { kind: GadgetKind; icon: string }> = [
  { kind: 'motor', gadget: true, icon: '⚙️', one: 'motor', many: 'motors', css: '#9fb7ff' },
  { kind: 'board', gadget: true, icon: '📟', one: 'control board', many: 'control boards', css: '#7fe0a0' },
  { kind: 'block', gadget: true, icon: '🧱', one: 'metal block', many: 'metal blocks', css: '#cfd6de' },
  { kind: 'nozzle', gadget: true, icon: '🔥', one: 'thruster nozzle', many: 'thruster nozzles', css: '#ffb27a' },
  { kind: 'bell', gadget: true, icon: '🚀', one: 'engine bell', many: 'engine bells', css: '#ff9a5c' },
  { kind: 'cylinder', gadget: true, icon: '🛢️', one: 'gas cylinder', many: 'gas cylinders', css: '#8fd3ff' },
  { kind: 'valve', gadget: true, icon: '🔧', one: 'valve', many: 'valves', css: '#ffd86b' },
  { kind: 'ring', gadget: true, icon: '⭕', one: 'neck ring', many: 'neck rings', css: '#d6c7ff' },
  { kind: 'panel', gadget: true, icon: '📜', one: 'flat panel', many: 'flat panels', css: '#dfe8f2' },
  { kind: 'squaretube', gadget: true, icon: '🔲', one: 'square tube', many: 'square tubes', css: '#b7c9dc' },
  { kind: 'roundtube', gadget: true, icon: '↪️', one: 'round tube', many: 'round tubes', css: '#eca988' },
  { kind: 'hose', gadget: true, icon: '🪢', one: 'hose', many: 'hoses', css: '#8fb8c8' },
];
export const isGadget = (kind: unknown): kind is GadgetKind => GADGETS.some((one) => one.kind === kind);

export const CARGO: ReadonlyArray<CargoInfo & { kind: ListedCargo }> = [
  ...ORES.map(({ kind, name, css }) => ({ kind, one: name, many: name, css })),
  ...MATERIALS.map(({ kind: part, one, many }) => ({ ...PARTS[part], part, one, many })),
  ...GADGETS,
];

const ofMade = (kind: MadeKind): CargoInfo => { const { name, many = name, css } = oreInfo(kind); return { kind, one: name, many, css }; };
export const cargoInfo = (kind: unknown): CargoInfo | undefined => (isMade(kind) ? ofMade(kind) : CARGO.find((one) => one.kind === kind));
/** All that can be in these, one after the other: what is in the list, and what yarn, fabric and paper there is in them. */
export const cargoIn = (...all: Cargo[]): readonly CargoInfo[] => [...CARGO, ...madeIn(...all).map(ofMade)];

export const unitsOf = (cargo: Cargo, kind: CargoKind): number => cargo[kind] ?? 0;

/** What so many of a kind are called. */
export const cargoName = ({ one, many }: CargoInfo, units: number): string => (units === 1 ? one : many);

/** "12 iron ore", also of what only a later game knows. */
export function unitsWords(kind: string, units: number): string {
  const info = cargoInfo(kind);
  return `${units} ${info ? cargoName(info, units) : kind}`;
}

/** "12 iron ore", "8 steel beams" and so on, of each kind that there is any of. */
export const cargoPiles = (cargo: Cargo): string[] =>
  cargoIn(cargo).filter(({ kind }) => unitsOf(cargo, kind) > 0).map((info) => `${unitsOf(cargo, info.kind)} ${cargoName(info, unitsOf(cargo, info.kind))}`);

/** "12 iron ore, 8 steel beams and 1 copper pipe"; '' for none at all. */
export const cargoList = (cargo: Cargo): string => listed(cargoPiles(cargo));

/** The building materials among it, as a room counts them… */
export const partsIn = (cargo: Cargo): Materials => eachKind((part) => unitsOf(cargo, PARTS[part].kind));

/** …and a room's, as a crate does. */
export function asCargo(parts: Materials): Cargo {
  return { ...noOre(), ...Object.fromEntries(MATERIALS.map(({ kind }) => [PARTS[kind].kind, parts[kind]])) };
}

/** 🔌 So many motors and control boards, ⚙️ and of the others only what there is any of. (Records had the first two from the start.) */
export type Gadgets = Readonly<Record<'motor' | 'board', number> & { [kind in GadgetKind]?: number }>;
export const NO_GADGETS: Gadgets = { motor: 0, board: 0 };
export const gadgetsIn = (cargo: Cargo): Gadgets => asGadgets(cargo);
const asGadgets = (some: { [kind in GadgetKind]?: number }): Gadgets =>
  ({ ...NO_GADGETS, ...Object.fromEntries(GADGETS.flatMap(({ kind }) => (some[kind] ? [[kind, some[kind]]] : []))) });
const isSome = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1000;
/** Such a count out of a record, without what this game knows nothing of, or null. */
export function readGadgets(v: unknown): Gadgets | null {
  const some = (typeof v === 'object' ? v : null) as { [kind in GadgetKind]?: unknown } | null;
  return some && isSome(some.motor) && isSome(some.board) && GADGETS.every(({ kind }) => some[kind] === undefined || isSome(some[kind])) ? asGadgets(some as Gadgets) : null;
}
