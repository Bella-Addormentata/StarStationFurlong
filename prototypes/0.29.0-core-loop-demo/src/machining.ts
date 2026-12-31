/**
 * 🛠️ What players cut out of metal by hand, on a LATHE and on a MILL (Dorkmo, 2026-12-31: "Perhaps we could make a lathe be a
 * workbench. The player could perform some basic movements to run the machine? Perhaps this could be used to cut a block of
 * metal into a rocket engine and nozzle? And perhaps it could be used to form a gas cynlinde tank? Then maybe we could also
 * have a mill machine that might be used to make valves?").
 *
 * They bring metal blocks to the machine, which a WORKSHOP casts, and then run it themselves, step by step: how the tools go is
 * in turning.ts and milling.ts. All of it is counted as motors and control boards are (cargo.ts GADGETS), in crates.
 *
 * 📜 And the hull plates, steel beams and copper pipes of a room's building materials are made into flat panels on a SHEET ROLLER, and into square
 * and round tubes on a PIPE BENDER (Dorkmo, the same day: "Perhaps we need a few more metal working machines, a metal sheet roller to produce flat
 * panels, and a pipe bending machine to make square tubing or round tubing?"): rolling.ts and bending.ts. One of those comes out for each that goes
 * in. They are for the hull of a module.
 *
 * Nothing is lost by a slip: where somebody cut too deep it is welded up with a copper pipe, and cut again.
 *
 * Pure: no DOM, no docs. Pinned by machining.test.ts.
 */

import type { GadgetKind, PartKind } from './cargo';
import { asNamed, type Named } from './crates';
import type { Tools } from './tools';

/** The machines, by what they are in a room. */
export const METAL_MACHINES = ['lathe', 'mill', 'sheet-roller', 'pipe-bender'] as const;
export type MetalMachine = (typeof METAL_MACHINES)[number];
export const isMetalMachine = (kind: unknown): kind is MetalMachine => METAL_MACHINES.some((one) => one === kind);

/** What goes into them. */
export type StockKind = Extract<GadgetKind | PartKind, 'block' | 'plate' | 'beam' | 'pipe'>;
export const STOCK: readonly StockKind[] = ['block', 'plate', 'beam', 'pipe'];
export const isStock = (kind: unknown): kind is StockKind => STOCK.some((one) => one === kind);

/** 📜 What a hull is put together of. */
export const FORMED = ['panel', 'squaretube', 'roundtube'] as const satisfies readonly GadgetKind[];
export type FormedPart = (typeof FORMED)[number];
export const isFormed = (kind: unknown): kind is FormedPart => FORMED.some((one) => one === kind);

export type MetalPart = Extract<GadgetKind, 'nozzle' | 'bell' | 'cylinder' | 'valve' | 'ring'> | FormedPart;
export interface PartInfo {
  part: MetalPart;
  at: MetalMachine;
  /** With its article, or how many of it. */
  name: string;
  /** What it is for. */
  does: string;
  /** What goes into it, and how much of that, and how many come out. */
  of: StockKind;
  takes: number;
  gives: number;
  /** How far cutting one teaches METALWORK, and how many pieces it counts for that. */
  teaches: number;
  pieces: number;
}
export const PARTS: readonly PartInfo[] = [
  { part: 'nozzle', at: 'lathe', name: 'a thruster nozzle', does: 'For a small thruster.', of: 'block', takes: 1, gives: 1, teaches: 70, pieces: 6 },
  { part: 'cylinder', at: 'lathe', name: 'a gas cylinder', does: 'For fuel tanks, and for the helium that pushes the fuel out of them.', of: 'block', takes: 1, gives: 1, teaches: 80, pieces: 6 },
  { part: 'bell', at: 'lathe', name: 'an engine bell', does: 'For the main engine of a ship.', of: 'block', takes: 3, gives: 1, teaches: 100, pieces: 12 },
  { part: 'ring', at: 'lathe', name: 'a neck ring', does: 'For the helmet of a space suit: it locks that onto the rest, and holds the air in.', of: 'block', takes: 1, gives: 1, teaches: 100, pieces: 6 },
  { part: 'valve', at: 'mill', name: 'two valves', does: 'For thrusters, engines and tanks.', of: 'block', takes: 1, gives: 2, teaches: 100, pieces: 6 },
  { part: 'panel', at: 'sheet-roller', name: 'four flat panels', does: 'For the hull of a module.', of: 'plate', takes: 4, gives: 4, teaches: 50, pieces: 4 },
  { part: 'squaretube', at: 'pipe-bender', name: 'four square tubes', does: 'For the ribs of a module, that its hull is on.', of: 'beam', takes: 4, gives: 4, teaches: 50, pieces: 4 },
  { part: 'roundtube', at: 'pipe-bender', name: 'four round tubes', does: 'For the pipes and wires in the walls of a module.', of: 'pipe', takes: 4, gives: 4, teaches: 50, pieces: 4 },
];
export const partInfo = (part: MetalPart): PartInfo => PARTS.find((one) => one.part === part)!;
export const partsAt = (machine: MetalMachine): readonly PartInfo[] => PARTS.filter(({ at }) => at === machine);
export const isMetalPart = (kind: unknown): kind is MetalPart => PARTS.some(({ part }) => part === kind);

/** The most of a kind that go into anything: as many as a fox carries at once. */
export const mostOf = (kind: StockKind): number => Math.max(...PARTS.filter(({ of }) => of === kind).map(({ takes }) => takes));
/** So many of them, in its paws. */
export interface Stock { kind: StockKind; units: number }
/** (Games before the SHEET ROLLER know only of metal blocks, and say no more than how many.) */
export const stockSaid = ({ kind, units }: Stock): number | Stock => (kind === 'block' ? units : { kind, units });
export function asStock(raw: unknown): Stock | null {
  const { kind, units } = (typeof raw === 'number' ? { kind: 'block', units: raw } : raw ?? {}) as Partial<Record<keyof Stock, unknown>>;
  return isStock(kind) && Number.isInteger(units) && (units as number) > 0 && (units as number) <= mostOf(kind) ? { kind, units: units as number } : null;
}

/** What somebody is making at a machine. */
export interface MetalJob {
  /** Who goes on with it. */
  by: Named;
  /** When they began, ms. */
  at: number;
  part: MetalPart;
  /** The crate that has the metal for it (loadsDoc.ts). */
  load: string;
}
export function asMetalJob(value: unknown): MetalJob | null {
  const { by, at, part, load } = (value ?? {}) as Partial<Record<keyof MetalJob, unknown>>;
  const who = asNamed(by);
  return who && isMetalPart(part) && Number.isFinite(at) && typeof load === 'string' && load.length <= 64 ? { by: who, at: at as number, part, load } : null;
}

/** How far that is: how many of its steps are done, the metal as it is now (turning.ts, milling.ts, rolling.ts, bending.ts), and how many copper pipes of
 *  the room's went into welding it up. */
export interface MetalStage {
  step: number;
  metal: string;
  pipes: number;
}
export const NEW_STAGE: MetalStage = { step: 0, metal: '', pipes: 0 };
/** Longer than any of it gets. */
const MOST_TEXT = 2000;
const isCount = (value: unknown, most: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;
export function asMetalStage(value: unknown): MetalStage {
  const { step, metal, pipes } = (value ?? {}) as Partial<Record<keyof MetalStage, unknown>>;
  return isCount(step, 9) && typeof metal === 'string' && metal.length <= MOST_TEXT && isCount(pipes, 1000) ? { step, metal, pipes } : NEW_STAGE;
}

/** 📈 How much of a slip of the hand gets into the metal: all of a beginner's, a tenth of it at METALWORK 100, and half of that with a
 *  CALIPER GAUGE in the trunk. */
export const slipOf = (level: number, tools: Tools): number => (1 - (0.9 * Math.min(100, Math.max(0, level))) / 100) * (tools.has('gauge') ? 0.5 : 1);

// ── What all of the machines have in common, for whoever runs one (machiningUI.ts) ──

/** A place that the pointer is at. On a LATHE: how far along the work from the chuck, and how far from its middle, in halves of the
 *  thickness of a new block. On a MILL and a SHEET ROLLER: across and down, in cells. On a PIPE BENDER: from the die, or from the wheel. */
export type Spot = readonly [x: number, y: number];

/** What the player does by hand, one step of it. The machine is slower than the hand is: the tool goes to where the pointer is, as fast
 *  as it can cut. */
export interface HandStep {
  /** The pointer is here now, null for nowhere; `down`: with the tool in the metal. */
  aim(at: Spot | null, down: boolean): void;
  /** Time goes by, s. */
  tick(dt: number): void;
  /** Where the tool is, whether it cuts just now, and how hard, 0 to 1. */
  readonly tool: { at: Spot; cuts: number };
  /** How far this step is, 0 to 1, and whether it is done. */
  readonly part: number;
  readonly done: boolean;
  /** At how many places it went too far. */
  readonly flaws: number;
  /** Fill those up again. */
  weld(): void;
  /** Something that the player has to know now. */
  readonly says: 'chips' | 'fast' | 'let go' | null;
  /** The metal as it is now. */
  metal(): string;
}

/** A step in words. */
export interface StepWords {
  /** "TURN THE OUTSIDE" */
  name: string;
  how: string;
}
