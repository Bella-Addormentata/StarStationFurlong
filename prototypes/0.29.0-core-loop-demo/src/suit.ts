/**
 * 👩‍🚀 A space suit: what it is put together of on a SUIT STAND, and what it is worth then. Dorkmo, 2026-12-31: "could we make a path to
 * crafting eva space suits that users could get inside and fly around a station […] This should be very hard and time consuming, requiring
 * different skills and mastery."
 *
 * It has six parts. Three layers are cut and sewn by hand at a SEWING BENCH (suitLayers.ts), and three are built at a WORKBENCH
 * (benchRecipes.ts), of what was made on a LATHE, a MILL and an ELECTRONICS BENCH. Each is in its box until it is hung on the stand, from the
 * inside out, and can be taken off again: so a better helmet or another outer suit goes on later.
 *
 * How straight the layers were cut is how tight they are, and that is how long the air in the suit lasts.
 *
 * Pure: no DOM, no docs. Pinned by suit.test.ts.
 */

import type { CrateLabel } from './crates';
import { OFF_MOST, piecesOf, type Garment } from './garment';
import { SUIT_LAYERS, type SuitLayer } from './suitCut';
import { LAYERS } from './suitLayers';

/** What of it is built at a WORKBENCH. */
export const SUIT_GEAR = ['helmet', 'life-pack', 'thruster-pack'] as const;
export type SuitGear = (typeof SUIT_GEAR)[number];
export const isSuitGear = (kind: unknown): kind is SuitGear => SUIT_GEAR.some((one) => one === kind);

/** All of its parts, from the inside out: each has the place on the stand by its number here (crates.ts berthOf). */
export const SUIT_PARTS = [...SUIT_LAYERS, ...SUIT_GEAR] as const;
export type SuitPart = SuitLayer | SuitGear;
export const isSuitPart = (kind: unknown): kind is SuitPart => SUIT_PARTS.some((part) => part === kind);

/** What each is called, with its article. */
export const PART_NAMES: Readonly<Record<SuitPart, string>> = {
  cooling: LAYERS.cooling.name, pressure: LAYERS.pressure.name, outer: LAYERS.outer.name, helmet: 'a space helmet', 'life-pack': 'a life support pack', 'thruster-pack': 'a thruster pack',
};
export const PART_ICONS: Readonly<Record<SuitPart, string>> = { cooling: LAYERS.cooling.icon, pressure: LAYERS.pressure.icon, outer: LAYERS.outer.icon, helmet: '⛑️', 'life-pack': '🫁', 'thruster-pack': '🚀' };

type Holds = NonNullable<CrateLabel['holds']>;
/** Which part of a suit is in a box, or null for anything else. */
export function partIn(holds: Pick<Holds, 'kind' | 'garment'> | null | undefined): SuitPart | null {
  if (!holds) return null;
  return isSuitGear(holds.kind) ? holds.kind : holds.garment?.cut.shape.suit ?? null;
}

/** What is missing to a whole suit. */
export const missingOf = (on: { has(part: SuitPart): boolean }): SuitPart[] => SUIT_PARTS.filter((part) => !on.has(part));

/** What is in the way of hanging that on, by what hangs there: the parts that go under it. */
export const under = (part: SuitPart, on: ReadonlySet<SuitPart>): SuitPart[] => SUIT_PARTS.slice(0, SUIT_PARTS.indexOf(part)).filter((one) => needsUnder(part, one) && !on.has(one));
/** …and what has to come off before it can. */
export const over = (part: SuitPart, on: ReadonlySet<SuitPart>): SuitPart[] => SUIT_PARTS.slice(SUIT_PARTS.indexOf(part) + 1).filter((one) => needsUnder(one, part) && on.has(one));
/** The layers go over one another, and both the helmet and the life support go onto the outermost. The thrusters are bolted to that pack. */
function needsUnder(part: SuitPart, one: SuitPart): boolean {
  if (part === 'thruster-pack') return one === 'life-pack';
  if (part === 'helmet' || part === 'life-pack') return one === 'outer';
  return SUIT_PARTS.indexOf(one) === SUIT_PARTS.indexOf(part) - 1;
}

// ── What it is worth ─────────────────────────────────────────────────────────

/** Cut so far off its lines all in all, in stitches, a layer is as loose as one can be. */
const LOOSE = 0.6;
/** How tight a layer is, 0 to 1: cut exactly along its lines it is as tight as can be. */
export function tightOf({ cut, edges = {} }: Pick<Garment, 'cut' | 'edges'>): number {
  const offs = piecesOf(cut.shape).flatMap((id) => (edges[id] ?? []).map((off) => Math.min(OFF_MOST, Math.abs(off))));
  return Math.max(0, 1 - offs.reduce((sum, off) => sum + off, 0) / Math.max(1, offs.length) / LOOSE);
}

/** "87%" */
export const tightWords = (garment: Pick<Garment, 'cut' | 'edges'>): string => `${Math.round(tightOf(garment) * 100)}%`;

/** How long the air in a suit lasts, s: of the clumsiest one, and of the best. */
export const AIR = { least: 4 * 60, most: 15 * 60 } as const;
/** What each layer has to do with that. */
const COUNTS: Readonly<Record<SuitLayer, number>> = { cooling: 0.2, pressure: 0.6, outer: 0.2 };
export function airOf(tight: Readonly<Partial<Record<SuitLayer, number>>>): number {
  const all = SUIT_LAYERS.reduce((sum, layer) => sum + COUNTS[layer] * (tight[layer] ?? 0), 0);
  return Math.round(AIR.least + (AIR.most - AIR.least) * Math.min(1, Math.max(0, all)));
}

/** ⛽ What the cylinders of its packs hold: so much of the hydrogen in the station's tanks, in watt-hours, and the oxygen that belongs to
 *  it. The thrusters burn both. */
export const FILL_WH = 1000;
/** So long its thrusters can burn on that, s, all in all. */
export const BURN = 240;

/** "7 min 30 s" */
export function minutesWords(seconds: number): string {
  const all = Math.max(0, Math.round(seconds));
  const [min, s] = [Math.floor(all / 60), all % 60];
  return min === 0 ? `${s} s` : s === 0 ? `${min} min` : `${min} min ${s} s`;
}
