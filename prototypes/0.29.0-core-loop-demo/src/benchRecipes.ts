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
 * 🔌 The harder ones take motors and control boards, too (cargo.ts GADGETS). An ELECTRONICS BENCH makes those, two at a time, and
 * they come out in a crate like any other: so whoever has no such bench can buy them on the MARKET. 🧱 A WORKSHOP casts metal blocks
 * the same way, for the LATHE and the MILL (machining.ts), which players run by hand. 📜 So they do a SHEET ROLLER and a PIPE BENDER, which take the
 * building materials themselves.
 *
 * Pure: no DOM, no docs. Pinned by benchRecipes.test.ts.
 */

import { GADGETS, NO_GADGETS, asCargo, isGadget, type Cargo, type GadgetKind, type Gadgets } from './cargo';
import type { FurnitureKind } from './furniture';
import { GARMENT } from './garment';
import { HOSE_REACH } from './hoseLine';
import { FABRIC } from './knit';
import { isFormed } from './machining';
import { MATERIALS, addMaterialsTo, anyMaterials, eachKind, noMaterials, type BuildStepCost, type Materials } from './moduleBuild';
import { moreOre } from './ore';
import type { Skill } from './skills';
import { PLAYERS_A_SLOT, SIZES, machineFor, machineName, type MachineJob, type MachineSize } from './stationMachines';
import { isSuitGear, type SuitGear } from './suit';
import { isMadeTool, type MadeTool } from './tools';

/** The machines that something is made at. */
export type BenchKind = 'workbench' | 'workshop' | 'electronics-bench';
export const isBench = (kind: unknown): kind is BenchKind => kind === 'workbench' || kind === 'workshop' || kind === 'electronics-bench';

/** What the recipes of a bench are shown by, if they are of more than one of these. */
export const GROUPS = [
  { group: 'store', name: 'STORAGE' }, { group: 'bench', name: 'BENCHES AND MACHINES' }, { group: 'station', name: 'AIR AND POWER' }, { group: 'ship', name: 'ENGINES AND TANKS' }, { group: 'suit', name: 'SPACEWALKS' }, { group: 'tool', name: 'TOOLS' }, { group: 'part', name: 'PARTS' },
] as const;
export type Group = (typeof GROUPS)[number]['group'];

export interface BenchRecipe {
  makes: FurnitureKind | MadeTool | GadgetKind | SuitGear;
  group: Group;
  /** What players call it, with its article. */
  name: string;
  icon: string;
  /** What it is good for. */
  does: string;
  needs: Materials;
  /** 🔌 …and so many motors and control boards. */
  also?: Gadgets;
  /** 🔌 How many of them come out, for what is no machine. */
  gives?: number;
  /** Labor hours: minutes of one player's work, or of one robot's. */
  hours: number;
  at: readonly BenchKind[];
  /** 🔧 It takes no tool, or nobody could get the first one: every other thing takes a hex wrench at a WORKBENCH. */
  bare?: true;
  /** 🚀 It hangs on the outside of a module, and nowhere else (furniture.ts `mount`). */
  outside?: true;
  /** 📈 The ASSEMBLY that it takes to never have it come out broken: 0 for what never does… */
  level: number;
  /** …and how far making it teaches that. */
  teaches: number;
}

const of = (beam: number, plate: number, insulation: number, copper: number): Materials => ({ beam, plate, insulation, copper });

const gadgets = (motor: number, board: number): Gadgets => ({ motor, board });

/** 🫧 The machines that a station runs on (stationMachines.ts), so much for each slot that they take in a rack: a full one is made
 *  of as many building materials as four small ones, with fewer motors and boards to run it, and its box can just be carried. */
const STATION: ReadonlyArray<{ job: MachineJob; icon: string; does: string; needs: Materials; motors: (slots: number) => number; boards: (slots: number) => number }> = [
  { job: 'oxygen', icon: '🫧', does: 'Makes oxygen for {n} players out of water, and hydrogen and fuel.', needs: of(2, 1, 0, 2), motors: (slots) => Math.ceil(slots * 0.75), boards: (slots) => Math.ceil(slots / 2) },
  { job: 'scrubs', icon: '🌀', does: 'Takes the carbon out of the air of {n} players.', needs: of(2, 1, 2, 0), motors: (slots) => Math.ceil(slots * 0.75), boards: (slots) => Math.ceil(slots / 2) },
  { job: 'power', icon: '🔋', does: 'Makes power out of hydrogen and oxygen.', needs: of(1, 2, 0, 2), motors: () => 0, boards: (slots) => slots },
];
const OF_SIZE: Readonly<Record<MachineSize, { hours: number; level: number; teaches: number }>> = {
  small: { hours: 5, level: 30, teaches: 80 }, medium: { hours: 8, level: 40, teaches: 90 }, full: { hours: 13, level: 50, teaches: 100 },
};
const stationRecipe = ({ job, icon, does, needs, motors, boards }: (typeof STATION)[number], size: MachineSize): BenchRecipe => {
  const machine = machineFor(job, size);
  const { kind, slots } = machine;
  const name = machineName(machine);
  return {
    makes: kind, group: 'station', name: `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`, icon, does: `${does.replace('{n}', `${slots * PLAYERS_A_SLOT}`)} It takes ${slots === 4 ? 'all 4' : `${slots} of the 4`} slots of a machine rack, or stands on the floor.`,
    needs: eachKind((part) => needs[part] * slots), also: gadgets(motors(slots), boards(slots)), at: ['workbench'], ...OF_SIZE[size],
  };
};

export const BENCH_RECIPES: readonly BenchRecipe[] = [
  { makes: 'cargo-rack', group: 'store', name: 'a cargo rack', icon: '🏬', does: 'Holds crates and gas cans, one above the other.', needs: of(4, 0, 0, 0), hours: 2, at: ['workbench'], level: 0, teaches: 30 },
  { makes: 'machine-rack', group: 'store', name: 'a machine rack', icon: '🗄️', does: 'Holds machines for air and power, up to four small ones above each other.', needs: of(4, 1, 0, 0), hours: 3, at: ['workbench'], level: 0, teaches: 40 },
  { makes: 'storage-trunk', group: 'store', name: 'a trunk', icon: '🧰', does: 'With a hex wrench, a hull scanner and a multitool in it, and room for more.', needs: of(2, 3, 0, 0), hours: 3, at: ['workbench'], bare: true, level: 0, teaches: 30 },
  { makes: 'bookshelf', group: 'store', name: 'a bookshelf', icon: '📚', does: 'Books stand on it for everybody in the room to read.', needs: of(1, 2, 0, 0), hours: 2, at: ['workbench'], level: 0, teaches: 20 },
  { makes: 'workbench', group: 'bench', name: 'a workbench', icon: '🛠️', does: 'Makes machines out of building materials.', needs: of(4, 2, 0, 0), hours: 4, at: ['workbench', 'workshop'], level: 0, teaches: 40 },
  { makes: 'spinning-machine', group: 'bench', name: 'a spinning machine', icon: '🧵', does: 'Spins yarn out of cotton and ore, or out of CO₂ and hydrogen.', needs: of(3, 2, 0, 3), hours: 5, at: ['workbench'], level: 10, teaches: 50 },
  { makes: 'knitting-machine', group: 'bench', name: 'a knitting machine', icon: '🧶', does: 'Knits fabric out of yarn, after a pattern of yours.', needs: of(2, 2, 0, 3), hours: 5, at: ['workbench'], level: 20, teaches: 60 },
  { makes: 'sewing-bench', group: 'bench', name: 'a sewing bench', icon: '✂️', does: 'Fabric is cut there and sewn into clothes.', needs: of(3, 1, 0, 1), hours: 3, at: ['workbench'], level: 0, teaches: 40 },
  { makes: 'fabric-cutter', group: 'bench', name: 'a fabric cutter', icon: '⚙️', does: 'Cuts the pieces of a garment out by itself, along their lines.', needs: of(3, 2, 0, 5), hours: 6, at: ['workbench'], level: 30, teaches: 80 },
  { makes: 'electronics-bench', group: 'bench', name: 'an electronics bench', icon: '🔌', does: 'Makes motors and control boards, which the harder machines take.', needs: of(3, 2, 1, 4), hours: 7, at: ['workbench'], level: 30, teaches: 80 },
  { makes: 'lathe', group: 'bench', name: 'a lathe', icon: '🌀', does: 'Metal blocks are turned into nozzles, engine bells and gas cylinders there, by hand.', needs: of(5, 2, 0, 3), also: gadgets(1, 0), hours: 7, at: ['workbench'], level: 30, teaches: 80 },
  { makes: 'mill', group: 'bench', name: 'a mill', icon: '🧊', does: 'Metal blocks are cut into valves there, by hand.', needs: of(5, 2, 0, 3), also: gadgets(1, 1), hours: 8, at: ['workbench'], level: 40, teaches: 90 },
  { makes: 'sheet-roller', group: 'bench', name: 'a sheet roller', icon: '📜', does: 'Hull plates are rolled into flat panels there, by hand.', needs: of(5, 3, 0, 1), also: gadgets(1, 0), hours: 6, at: ['workbench'], level: 20, teaches: 70 },
  { makes: 'pipe-bender', group: 'bench', name: 'a pipe bender', icon: '↪️', does: 'Steel beams and copper pipes are made into square and round tubes there, by hand.', needs: of(4, 2, 0, 2), also: gadgets(1, 0), hours: 5, at: ['workbench'], level: 20, teaches: 60 },
  { makes: 'plant-rack', group: 'station', name: 'a plant rack', icon: '🌱', does: 'Food, flowers or cotton grow on it under lamps, and make oxygen.', needs: of(3, 1, 0, 2), also: gadgets(0, 1), hours: 5, at: ['workbench'], level: 20, teaches: 70 },
  { makes: 'charging-dock', group: 'bench', name: 'a charging dock', icon: '🔌', does: 'Builds robots, and charges them.', needs: of(2, 1, 0, 4), hours: 4, at: ['workbench'], level: 0, teaches: 50 },
  { makes: 'ore-cutter', group: 'bench', name: 'an ore cutter', icon: '⛏️', does: 'Digs ore out of the rocks, aboard a ship that is there.', needs: of(4, 3, 1, 6), hours: 8, at: ['workbench'], level: 40, teaches: 90 },
  { makes: 'workshop', group: 'bench', name: 'a workshop', icon: '🏭', does: 'Makes building materials out of ore.', needs: of(6, 4, 2, 4), hours: 10, at: ['workbench'], level: 50, teaches: 100 },
  { makes: 'thruster', group: 'ship', name: 'a thruster', icon: '🔥', does: 'Outside a module of a station, it trims the orbit and changes the altitude. It is too small to fly a ship.', needs: of(2, 1, 0, 2), also: { ...gadgets(0, 1), nozzle: 1, valve: 2 }, hours: 6, at: ['workbench'], outside: true, level: 30, teaches: 80 },
  { makes: 'main-engine', group: 'ship', name: 'a main engine', icon: '🚀', does: 'Outside a module, it flies that as a ship, if there are a fuel tank and a helm in it. Or it moves a whole station.', needs: of(4, 2, 1, 6), also: { ...gadgets(2, 2), bell: 1, valve: 4, cylinder: 1 }, hours: 12, at: ['workbench'], outside: true, level: 50, teaches: 100 },
  { makes: 'fuel-tank', group: 'ship', name: 'a fuel tank', icon: '🛢️', does: 'Hydrogen and oxygen for thrusters and engines. It stands on the floor, or hangs outside.', needs: of(2, 2, 1, 0), also: { ...gadgets(0, 0), cylinder: 2, valve: 1 }, hours: 5, at: ['workbench'], level: 20, teaches: 70 },
  { makes: 'suit-stand', group: 'suit', name: 'a suit stand', icon: '👩‍🚀', does: 'A space suit is put together on it, part by part, and filled up for the next spacewalk.', needs: of(4, 1, 0, 2), hours: 4, at: ['workbench'], level: 10, teaches: 50 },
  { makes: 'airlock-hatch', group: 'suit', name: 'an airlock hatch', icon: '🚪', does: 'It makes an airlock of a small module: the air is pumped out, and it opens to space. With a tether and an air hose.', needs: of(5, 6, 2, 3), also: { ...gadgets(3, 2), valve: 3 }, hours: 14, at: ['workbench'], level: 60, teaches: 100 },
  { makes: 'hose', group: 'suit', gives: 1, name: 'a hose', icon: '🪢', does: `In a space suit, clip it on between two modules up to ${HOSE_REACH} m apart: fuel, water or CO₂ go through it by themselves.`, needs: of(0, 0, 2, 0), also: { ...gadgets(0, 0), roundtube: 2, valve: 2 }, hours: 4, at: ['workbench'], level: 0, teaches: 50 },
  { makes: 'helmet', group: 'suit', name: 'a space helmet', icon: '⛑️', does: 'A part of a space suit, for a SUIT STAND: with a gold visor, lamps and a radio.', needs: of(0, 2, 2, 2), also: { ...gadgets(0, 1), ring: 1 }, hours: 10, at: ['workbench'], level: 60, teaches: 100 },
  { makes: 'life-pack', group: 'suit', name: 'a life support pack', icon: '🫁', does: 'A part of a space suit, for a SUIT STAND: a steel frame with hydrogen and oxygen in it, pumps, hoses and gauges.', needs: of(2, 1, 1, 4), also: { ...gadgets(2, 2), cylinder: 2, valve: 4 }, hours: 18, at: ['workbench'], level: 70, teaches: 100 },
  { makes: 'thruster-pack', group: 'suit', name: 'a thruster pack', icon: '🚀', does: 'A part of a space suit, for a SUIT STAND: eight thrusters, and a hand control for each paw.', needs: of(2, 0, 0, 3), also: { ...gadgets(0, 2), nozzle: 8, valve: 8 }, hours: 24, at: ['workbench'], level: 80, teaches: 100 },
  { makes: 'driver', group: 'tool', name: 'a powered driver', icon: '⚡', does: 'A tool for the trunk: machines and robots are done a third sooner in that room.', needs: of(2, 2, 0, 3), hours: 5, at: ['workbench'], level: 30, teaches: 70 },
  { makes: 'gauge', group: 'tool', name: 'a caliper gauge', icon: '📐', does: 'A tool for the trunk: half as many machines and robots come out broken in that room.', needs: of(2, 3, 0, 0), hours: 4, at: ['workbench'], level: 20, teaches: 60 },
  { makes: 'shears', group: 'tool', name: 'a pair of shears', icon: '✂️', does: 'A tool for the trunk: whoever cuts fabric by hand in that room goes only half as far astray.', needs: of(2, 2, 0, 0), hours: 3, at: ['workbench'], level: 10, teaches: 50 },
  { makes: 'welder', group: 'tool', name: 'a hand welder', icon: '🔥', does: 'A tool for the trunk of an airlock: outside, parts are welded onto a module three times as fast as they are bolted on.', needs: of(2, 1, 0, 4), also: gadgets(0, 1), hours: 4, at: ['workbench'], level: 20, teaches: 60 },
  ...STATION.flatMap((one) => SIZES.map((size) => stationRecipe(one, size))),
  { makes: 'motor', group: 'part', gives: 2, name: 'two motors', icon: '⚙️', does: 'They turn pumps and fans, in machines for a station’s air.', needs: of(2, 0, 0, 4), hours: 4, at: ['electronics-bench'], level: 0, teaches: 70 },
  { makes: 'board', group: 'part', gives: 2, name: 'two control boards', icon: '📟', does: 'They run machines: glass fibre with copper on it.', needs: of(0, 0, 2, 2), hours: 5, at: ['electronics-bench'], level: 0, teaches: 100 },
  { makes: 'block', group: 'part', gives: 2, name: 'two metal blocks', icon: '🧱', does: 'For a LATHE and a MILL: rocket nozzles, engine bells, gas cylinders and valves are cut out of them.', needs: of(2, 0, 0, 4), hours: 3, at: ['workshop'], level: 0, teaches: 40 },
];

export const recipesAt = (bench: BenchKind): BenchRecipe[] => BENCH_RECIPES.filter(({ at }) => at.includes(bench));
export const recipeFor = (kind: string): BenchRecipe | undefined => BENCH_RECIPES.find(({ makes }) => makes === kind);
/** 🚀 Does it go to the outside of the module that it is unpacked in? */
export const hangsOutside = (kind: string): boolean => recipeFor(kind)?.outside === true;
/** The same for one that is a piece of furniture once it is unpacked: which one. */
export function pieceMade(kind: string): FurnitureKind | undefined {
  const makes = recipeFor(kind)?.makes;
  return isMadeTool(makes) || isGadget(makes) || isSuitGear(makes) ? undefined : makes;
}

/** 🔧 The tool that it takes at this bench, or null for none. */
export const asksFor = (bench: BenchKind, { bare }: Pick<BenchRecipe, 'bare'>): AskedTool | null => (bench === 'workshop' || bare ? null : bench === 'workbench' ? 'wrench' : 'scanner');
export type AskedTool = 'wrench' | 'scanner';
/** 📈 The skill that it goes by, and teaches. */
export const skillFor = (kind: string): Extract<Skill, 'assembly' | 'electronics'> => (kind === 'motor' || kind === 'board' ? 'electronics' : 'assembly');
export const skillAt = (bench: BenchKind): ReturnType<typeof skillFor> => (bench === 'electronics-bench' ? 'electronics' : 'assembly');

/** 🔌 So many of these, in words, with nothing for those that there are none of. */
export const gadgetPiles = (some: Gadgets): string[] => GADGETS.flatMap(({ kind, one, many }) => { const n = some[kind] ?? 0; return n > 0 ? [`${n} ${n === 1 ? one : many}`] : []; });
/** All that goes into its box. */
export const allOf = ({ needs, also = NO_GADGETS }: Pick<BenchRecipe, 'needs' | 'also'>): Cargo => moreOre(asCargo(needs), alsoCargo(also));
/** 🔌 …of motors and control boards. */
export const alsoCargo = (also: Gadgets): Cargo => ({ ...asCargo(noMaterials()), ...also });

/** 🔌 What players do with those that lie in a crate of theirs. */
export const looseWords = (kind: string): string => (kind === 'block' ? 'Take them in your paws there, and carry them to a LATHE or a MILL.' : isFormed(kind) ? 'They are for the hull of a module, or you sell them on the MARKET.' : kind === 'hose' ? 'Take it outside at the hatch of an AIRLOCK, with the crate in there.' : 'A WORKBENCH in this room takes them out of that, or you sell them on the MARKET.');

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

/** What a player can work with at a bench. */
export interface AtBench {
  /** The room's building materials, that no build there will use: null for who may not edit it. */
  room: Materials | null;
  /** And what of them is in the player's own crates there. */
  crates: Materials;
  /** 🔌 Motors and control boards, which are nowhere but in those. */
  gadgets: Gadgets;
}

/** 🔌 Is there a motor or a control board too few? */
export const lacksGadgets = ({ also = NO_GADGETS }: Pick<BenchRecipe, 'also'>, have: Gadgets): boolean => GADGETS.some(({ kind }) => (also[kind] ?? 0) > (have[kind] ?? 0));

/** Out of which of the two something is made: the room's, if that is enough, or else the player's own; null
 *  where neither is. */
export function sourceFor(recipe: Pick<BenchRecipe, 'needs' | 'also'>, { room, crates, gadgets }: AtBench): 'room' | 'crates' | null {
  if (lacksGadgets(recipe, gadgets)) return null;
  if (room && !anyMaterials(lackingFor(recipe, room))) return 'room';
  return anyMaterials(lackingFor(recipe, crates)) ? null : 'crates';
}

export const sumOf = (all: readonly Materials[]): Materials => all.reduce(addMaterialsTo, noMaterials());
