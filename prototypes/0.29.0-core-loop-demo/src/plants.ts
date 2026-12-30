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
 * die (brainstorming/greenhouse-farming-plan.md §4): ripe, they stay so until
 * somebody picks them, and then they grow again. 🌫️ CO₂ puts them ahead: Dorkmo
 * chose "Crops you can pick" for what a tank of it (co2.ts) is good for.
 *
 * Pure: pinned by plants.test.ts.
 */

export interface Crop {
  name: string;
  /** From seed to ripe, in hours. */
  hours: number;
  /** How far along it still is once it was picked, 0 to 1. */
  stays: number;
}

/** Fruit comes last: from here on. */
export const FRUIT_FROM = 0.6;

/** What is on a rack's shelves, from the top one down. Tomatoes come off their
 *  plants, basil keeps its stems, and lettuce is cut whole. */
export const SHELVES = [
  { name: 'tomatoes', hours: 24, stays: FRUIT_FROM },
  { name: 'basil', hours: 10, stays: 0.3 },
  { name: 'lettuce', hours: 4, stays: 0 },
] as const satisfies readonly Crop[];

export type CropName = (typeof SHELVES)[number]['name'];

/** 🧶 What a rack can grow instead, on all three of its shelves: cotton. It is picked for a knitting machine
 *  (knit.ts), and all there is to it but the cotton stays on the rack. */
export const COTTON = { name: 'cotton', hours: 24, stays: 0 } as const satisfies Crop;
/** It is made of CO₂, so each crop takes this much out of the station's tanks before it grows, beside what puts any plants
 *  ahead (Dorkmo, 2026-12-29: "Perhaps the cotton plant would consume a certain amount of carbon, beyond what is used to
 *  speed up growth?"). That is half of what a clone takes (cloneCost.ts)… */
export const COTTON_TAKES = 4;
/** …and this is how much cotton it gives. */
export const COTTON_GIVES = 8;

export type PlantName = CropName | typeof COTTON.name;
/** All that can grow on a rack. */
export const PLANTS = [...SHELVES, COTTON] as const;

/** When each crop of a rack counts as sown, in ms; none until it has its water. */
export type Sown = Partial<Record<PlantName, number>>;

const HOUR_MS = 3_600_000;

/** How long until it is ripe, in hours. */
export const hoursLeft = ({ hours }: Crop, sown: number, now: number): number => Math.min(hours, Math.max(0, hours - (now - sown) / HOUR_MS));

/** How far it has grown, 0 (just sown) to 1 (ripe). */
export const grownBy = (crop: Crop, sown: number, now: number): number => 1 - hoursLeft(crop, sown, now) / crop.hours;

/** How far that is, in words. */
export function growthWords(crop: Crop, sown: number, now: number): string {
  const minutes = Math.ceil(hoursLeft(crop, sown, now) * 60);
  if (minutes === 0) return 'ripe';
  return minutes < 60 ? `ripe in ${minutes} min` : `ripe in ${Math.ceil(minutes / 60)} h`;
}

/** Those that are ripe, to be picked. */
export const ripeOf = (sown: Sown, now: number): Array<(typeof PLANTS)[number]> => PLANTS.filter((crop) => sown[crop.name] !== undefined && hoursLeft(crop, sown[crop.name]!, now) === 0);

/** From when one counts as sown that is picked now. */
export const pickedAt = ({ hours, stays }: Crop, now: number): number => now - stays * hours * HOUR_MS;

/** 🌫️ What so much CO₂ does for the plants of a rack: each unit puts all of them that
 *  are not ripe an hour ahead. `units`: as many as it takes until the next are ripe, or
 *  as there are; `sown`: from when those count as sown then. Null for nothing. */
export function withCo2(sown: Sown, co2: number, now: number): { units: number; sown: Sown } | null {
  const growing = PLANTS.flatMap((crop) => {
    const [from, left] = [sown[crop.name], hoursLeft(crop, sown[crop.name] ?? 0, now)];
    // (From now, for one that was sown by a clock that is ahead of this one.)
    return from === undefined || left === 0 ? [] : [{ name: crop.name, from: Math.min(from, now), left }];
  });
  const units = Math.min(co2, Math.ceil(Math.min(...growing.map(({ left }) => left))));
  if (growing.length === 0 || units < 1) return null;
  return { units, sown: Object.fromEntries(growing.map(({ name, from }) => [name, from - units * HOUR_MS])) };
}
