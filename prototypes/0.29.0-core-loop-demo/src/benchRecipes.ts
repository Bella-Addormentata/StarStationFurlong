/**
 * 🛠️ What a player can make at a bench, of building materials (workshop.ts makes those of ore),
 * and how long that takes: Dorkmo, 2026-12-29: "Perhaps we should take a look at the EverQuest
 * crafting process? Some things require tools or workbenches".
 *
 * What is made comes out in a box (crates.ts CrateLabel `holds`), which goes wherever a crate goes,
 * and is unpacked in the room where it is to stand. So each of these fits into a crate, and so
 * light that a fox can carry it in its arms. 🔧 A tool goes from its box into the trunk of a room instead (tools.ts).
 *
 * benchHere.ts does it, and benchPanel.ts says it. Nothing here ever fails, but a beginner's machine may come out
 * broken, and has to be repaired (skills.ts).
 *
 * Pure: no DOM, no docs. Pinned by benchRecipes.test.ts.
 */

import type { FurnitureKind } from './furniture';
import { GARMENT } from './garment';
import { FABRIC } from './knit';
import { isMadeTool, type MadeTool } from './tools';
import { MATERIALS, addMaterialsTo, anyMaterials, eachKind, noMaterials, type BuildStepCost, type Materials } from './moduleBuild';

/** The machines that something is made at. */
export type BenchKind = 'workbench' | 'workshop';
export const isBench = (kind: unknown): kind is BenchKind => kind === 'workbench' || kind === 'workshop';

export interface BenchRecipe {
  makes: FurnitureKind | MadeTool;
  /** What players call it, with its article. */
  name: string;
  icon: string;
  /** What it is good for. */
  does: string;
  needs: Materials;
  /** Labor hours: minutes of one player's work, or of one robot's. */
  hours: number;
  at: readonly BenchKind[];
  /** 🔧 It takes no tool, or nobody could get the first one: every other thing takes a hex wrench at a WORKBENCH. */
  bare?: true;
  /** 📈 The ASSEMBLY that it takes to never have it come out broken: 0 for what never does… */
  level: number;
  /** …and how far making it teaches that. */
  teaches: number;
}

const of = (beam: number, plate: number, insulation: number, copper: number): Materials => ({ beam, plate, insulation, copper });

export const BENCH_RECIPES: readonly BenchRecipe[] = [
  { makes: 'cargo-rack', name: 'a cargo rack', icon: '🏬', does: 'Holds crates and gas cans, one above the other.', needs: of(4, 0, 0, 0), hours: 2, at: ['workbench'], level: 0, teaches: 30 },
  { makes: 'storage-trunk', name: 'a trunk', icon: '🧰', does: 'With a hex wrench, a hull scanner and a multitool in it, and room for more.', needs: of(2, 3, 0, 0), hours: 3, at: ['workbench'], bare: true, level: 0, teaches: 30 },
  { makes: 'workbench', name: 'a workbench', icon: '🛠️', does: 'Makes machines out of building materials.', needs: of(4, 2, 0, 0), hours: 4, at: ['workbench', 'workshop'], level: 0, teaches: 40 },
  { makes: 'knitting-machine', name: 'a knitting machine', icon: '🧶', does: 'Knits fabric out of cotton, after a pattern of yours.', needs: of(2, 2, 0, 3), hours: 5, at: ['workbench'], level: 20, teaches: 60 },
  { makes: 'sewing-bench', name: 'a sewing bench', icon: '✂️', does: 'Fabric is cut there and sewn into clothes.', needs: of(3, 1, 0, 1), hours: 3, at: ['workbench'], level: 0, teaches: 40 },
  { makes: 'fabric-cutter', name: 'a fabric cutter', icon: '⚙️', does: 'Cuts the pieces of a garment out by itself, along their lines.', needs: of(3, 2, 0, 5), hours: 6, at: ['workbench'], level: 30, teaches: 80 },
  { makes: 'charging-dock', name: 'a charging dock', icon: '🔌', does: 'Builds robots, and charges them.', needs: of(2, 1, 0, 4), hours: 4, at: ['workbench'], level: 0, teaches: 50 },
  { makes: 'ore-cutter', name: 'an ore cutter', icon: '⛏️', does: 'Digs ore out of the rocks, aboard a ship that is there.', needs: of(4, 3, 1, 6), hours: 8, at: ['workbench'], level: 40, teaches: 90 },
  { makes: 'workshop', name: 'a workshop', icon: '🏭', does: 'Makes building materials out of ore.', needs: of(6, 4, 2, 4), hours: 10, at: ['workbench'], level: 50, teaches: 100 },
  { makes: 'driver', name: 'a powered driver', icon: '⚡', does: 'A tool for the trunk: machines and robots are done a third sooner in that room.', needs: of(2, 2, 0, 3), hours: 5, at: ['workbench'], level: 30, teaches: 70 },
  { makes: 'gauge', name: 'a caliper gauge', icon: '📐', does: 'A tool for the trunk: half as many machines and robots come out broken in that room.', needs: of(2, 3, 0, 0), hours: 4, at: ['workbench'], level: 20, teaches: 60 },
  { makes: 'shears', name: 'a pair of shears', icon: '✂️', does: 'A tool for the trunk: whoever cuts fabric by hand in that room goes only half as far astray.', needs: of(2, 2, 0, 0), hours: 3, at: ['workbench'], level: 10, teaches: 50 },
];

export const recipesAt = (bench: BenchKind): BenchRecipe[] => BENCH_RECIPES.filter(({ at }) => at.includes(bench));
export const recipeFor = (kind: string): BenchRecipe | undefined => BENCH_RECIPES.find(({ makes }) => makes === kind);
/** The same for one that is a piece of furniture once it is unpacked: which one. */
export function pieceMade(kind: string): FurnitureKind | undefined {
  const makes = recipeFor(kind)?.makes;
  return isMadeTool(makes) ? undefined : makes;
}

/** 🔧 The tool that it takes at this bench, or null for none. */
export const asksFor = (bench: BenchKind, { bare }: Pick<BenchRecipe, 'bare'>): 'wrench' | null => (bench === 'workbench' && !bare ? 'wrench' : null);

/** What is in a box, in words. (A later game may make other things, which this one can't unpack.) */
export const boxedName = (kind: string): string => (kind === FABRIC ? 'a roll of fabric' : kind === GARMENT ? 'a garment' : recipeFor(kind)?.name ?? 'a machine');

/** Units of a crate that all of it takes. */
export const unitsOfParts = (parts: Materials): number => MATERIALS.reduce((sum, { kind }) => sum + parts[kind], 0);

/** How much of the work each of the steps is (moduleBuild.ts STEP_WORDS). */
const PARTS_OF_WORK = [0.25, 0.5, 0.25] as const;
/** The steps of one of these. They need nothing any more: that is in the box. */
export const benchSteps = ({ hours }: Pick<BenchRecipe, 'hours'>): BuildStepCost[] => PARTS_OF_WORK.map((part) => ({ hours: hours * part, needs: noMaterials() }));

/** What there is too little of for it, out of these. */
export const lackingFor = ({ needs }: Pick<BenchRecipe, 'needs'>, have: Materials): Materials => eachKind((kind) => Math.max(0, needs[kind] - have[kind]));

/** The building materials that a player can work with at a bench. */
export interface AtBench {
  /** The room's, that no build there will use: null for who may not edit it. */
  room: Materials | null;
  /** And what is in the player's own crates there. */
  crates: Materials;
}

/** Out of which of the two something is made: the room's, if that is enough, or else the player's own; null
 *  where neither is. */
export function sourceFor(recipe: Pick<BenchRecipe, 'needs'>, { room, crates }: AtBench): 'room' | 'crates' | null {
  if (room && !anyMaterials(lackingFor(recipe, room))) return 'room';
  return anyMaterials(lackingFor(recipe, crates)) ? null : 'crates';
}

export const sumOf = (all: readonly Materials[]): Materials => all.reduce(addMaterialsTo, noMaterials());
