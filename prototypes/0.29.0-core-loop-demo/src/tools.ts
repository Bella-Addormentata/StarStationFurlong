/**
 * 🔧 Tools: what lies in the trunk of a room is there for everybody who makes something in it, and is never used up
 * (Dorkmo, 2026-12-29: "Some things require tools or workbenches"). Every trunk has a hex wrench, a hull scanner and a
 * multitool in it from the start (items.ts). A WORKBENCH asks for the wrench, and the multitool stands in for whatever
 * is missing, only that the work takes longer with it.
 *
 * Players make better ones at a WORKBENCH (benchRecipes.ts), and put them into the trunk of whichever room they like
 * (benchHere.ts): one that makes the work shorter, one that has less of it come out broken, and one for the scissors at a
 * SEWING BENCH. 🔥 The HAND WELDER is for the trunk of an airlock: it is used outside (fitOutside.ts).
 *
 * Pure. Pinned by tools.test.ts.
 */

/** Those that players make. */
export const MADE_TOOLS = ['driver', 'gauge', 'shears', 'welder'] as const;
export type MadeTool = (typeof MADE_TOOLS)[number];
export const isMadeTool = (kind: unknown): kind is MadeTool => MADE_TOOLS.some((one) => one === kind);

/** What there is of them in a room, by their ids (items.ts ITEM_DEFS). */
export type Tools = ReadonlySet<string>;
export const NO_TOOLS: Tools = new Set();

/** How much longer the multitool takes than the tool that it stands in for, and the driver than the wrench. */
const STAND_IN = 1.5;
const DRIVER = 2 / 3;

/** How many times as long the work takes that asks for this tool, or for none, with those that are there; null: it can't be
 *  done without. */
export function timesWith(tools: Tools, asks: string | null): number | null {
  if (tools.has('driver') && (asks === null || asks === 'wrench')) return DRIVER;
  if (asks === null || tools.has(asks)) return 1;
  return tools.has('multitool') ? STAND_IN : null;
}

/** 📐 Of so many in 100 that would come out broken (skills.ts brokenIn100), the gauge finds every other in time. */
export const brokenWith = (tools: Tools, in100: number): number => (tools.has('gauge') ? Math.ceil(in100 / 2) : in100);

/** ✂️ What good shears make of how far off its line a piece was cut (sewing.ts steadied): half of it. */
export const strayWith = (tools: Tools): number => (tools.has('shears') ? 0.5 : 1);

/** What those that players made do for whoever makes a machine or a robot there, in words. */
export const helpWords = (tools: Tools): string[] => [
  ...(tools.has('driver') ? ['⚡ With the POWERED DRIVER in the trunk it is done a third sooner.'] : []),
  ...(tools.has('gauge') ? ['📐 With the CALIPER GAUGE in the trunk only half as many come out broken.'] : []),
];
