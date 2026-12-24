/**
 * 🌱 What grows on a plant rack (plantRackBuild.ts), and how far it has.
 *
 * Dorkmo (2026-12-24): "carbon can be scrubbed mechanically or with plants?"
 * and "green house would require electric power to run". A greenhouse is any
 * module with racks in it. The plants of one make air for a player (air.ts) from
 * the moment they have water (water.ts), seedlings too.
 *
 * They grow by the clock, also while nobody is there: how big they are follows
 * from when they were sown (waterDoc.ts), in every game alike. And they never
 * die (brainstorming/greenhouse-farming-plan.md §4): grown, they stay so.
 *
 * Pure: pinned by plants.test.ts.
 */

export interface Crop {
  name: string;
  /** From seed to grown, in hours. */
  hours: number;
}

/** What is on a rack's shelves, from the top one down. */
export const SHELVES = [
  { name: 'tomatoes', hours: 24 },
  { name: 'basil', hours: 10 },
  { name: 'lettuce', hours: 4 },
] as const satisfies readonly Crop[];

const HOUR_MS = 3_600_000;

/** How far they have grown, 0 (just sown) to 1. */
export const grownBy = ({ hours }: Crop, sown: number, now: number): number => Math.min(1, Math.max(0, (now - sown) / (hours * HOUR_MS)));

/** How far that is, in words. */
export function growthWords(crop: Crop, sown: number, now: number): string {
  const minutes = Math.ceil(Math.min(crop.hours * HOUR_MS, Math.max(0, sown + crop.hours * HOUR_MS - now)) / 60_000);
  if (minutes === 0) return 'grown';
  return minutes < 60 ? `grown in ${minutes} min` : `grown in ${Math.ceil(minutes / 60)} h`;
}
