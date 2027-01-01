/**
 * 🪨 The rocks with ore in them: what a ship finds on a given day at the Silent
 * Ring, or on the moon (digSites.ts).
 *
 * Nobody hands the rocks out and nobody keeps them. Every game works them out
 * from the day's number alone, so all of them see the same six rocks at a
 * place, two of ice besides at the Ring (with CO₂ ice in them, too), and one day a week a rare one at
 * either (rareOn), with the same seams of the same size, tumbling the same way on the same clock. Only what was dug is ever
 * written down (oreDoc.ts), and a new day (UTC) brings new rocks: at the Ring
 * others drift in, and on the moon, which its planet pulls at, others are
 * shaken up out of the ground.
 *
 * A rock is a lumpy ball: its surface is a distance from its centre in each
 * direction (surfaceAt). A seam is a course over that surface, one stretch of
 * it for each unit of ore, dug from its start to its end. A rock of the moon
 * lies still, sunk in the ground to its middle, with all its seams above that.
 *
 * How much there is comes from whole-number arithmetic alone, drawn before any
 * shape, so no two machines can ever disagree on it. The shapes use sines,
 * which may differ in a last decimal nobody can see.
 *
 * Pure: no DOM, no Three, no docs. Pinned by oreRocks.test.ts.
 */

import { RARE } from './ore';
import type { DugKind, RareKind } from './ore';
import type { DigSite } from './stations';

/** A point or a direction. The Y axis is up, as in a room. */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface OreSeam {
  /** What the dug record names it by (oreDoc.ts): `<rock>:<seam>`. */
  id: string;
  ore: DugKind;
  /** Units of ore in it as the day begins. */
  units: number;
  /** Its course: unit directions from the rock's centre, STRETCH_POINTS to a
   *  unit and one more to end on. */
  course: V3[];
}

export interface OreRock {
  /** Its number: the first half of its seams' ids. */
  index: number;
  /** What players call it. */
  name: string;
  /** Its size: the surface lies around this far from its centre, m. */
  radius: number;
  /** Where its centre is from the middle of the ship, m; on the moon, its
   *  height is over the ground there. */
  at: V3;
  /** Its tumble: the axis, how long one turn takes (s, negative the other
   *  way round; Infinity for one that lies still), and the angle it starts the
   *  clock at. */
  axis: V3;
  turnS: number;
  phase: number;
  /** Its shape (surfaceAt): drawn out one way and flattened another, with
   *  lumps and hollows, and craters with a rim. */
  stretch: V3;
  lumps: Array<{ at: V3; height: number; sharp: number }>;
  craters: Array<{ at: V3; depth: number; size: number }>;
  seams: OreSeam[];
}

/** A day is a UTC day: the same one everywhere. */
export const ROCK_DAY_MS = 86_400_000;

export function rockDay(now: number): number {
  return Math.floor(now / ROCK_DAY_MS);
}

/** When the rocks after `now`'s arrive. */
export function nextRocksAt(now: number): number {
  return (rockDay(now) + 1) * ROCK_DAY_MS;
}

/** A seam holds this many units, least and most. */
export const SEAM_UNITS_MIN = 6;
export const SEAM_UNITS_MAX = 12;
/** One unit's stretch of a seam, m along the surface. */
export const STRETCH_M = 1.4;
/** Course points to one unit's stretch. */
export const STRETCH_POINTS = 4;
/** Crystals along one unit's stretch: with all of them cut, the unit comes
 *  loose (oreDig.ts). */
export const CRYSTALS = 5;

/** The rocks of a day by what is in them. */
type Makes = ReadonlyArray<readonly DugKind[]>;

/** At the Ring. A module takes twice as much iron ore as silica
 *  (moduleSize.ts: 24 beams of 2 to 8 blankets of 3), and so does the day's
 *  yield, give or take. The copper for its 16 pipes is scarcer, and most of a
 *  day's is in one rock. */
const MAKES: Makes = [
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'copper'],
  ['iron', 'silica', 'silica', 'silica', 'copper'],
  ['copper', 'copper', 'copper', 'iron', 'silica'],
];
/** And before the 25th of December 2026, with no copper yet. A day that is over
 *  is worked out again, for what robots dug on it (robotDig.ts), so what it held
 *  must never change: new rocks begin on a day that has yet to come. */
const COPPER_DAY = 20_812;
const MAKES_BEFORE: Makes = [
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'silica'],
  ['iron', 'silica', 'silica', 'silica', 'silica'],
];
export const ROCKS_A_DAY = MAKES.length;

/** 🧊 Rocks of ice, at the Ring besides those: a pool takes 30 units of it
 *  (water.ts), and that is about what one of them has. They come from the 27th
 *  of December 2026 on. A game from before has the others just as this one does,
 *  since these are drawn apart. */
export const ICE_DAY = 20_814;
const ICE_MAKES: Makes = [4, 3].map((seams) => Array.from({ length: seams }, () => 'ice' as const));
/** What sets their lots apart from those of any site or rock. */
const ICE_LOTS = 100;
const ICE_NAMES = [
  'Snow Cone', 'Frozen Pea', 'Brain Freeze', 'Cold Feet', 'The Popsicle', 'Slush Fund', 'Fridge Magnet', 'Ice Cream Van',
  'Lost Mitten', 'Penguin Egg', 'The Sorbet', 'Cold Potato',
] as const;

/** 🌫️ And there is frozen CO₂ in them, as in a comet: a seam or two of it in each, so that they have
 *  as many seams as the others. That is some 27 units a day, a CO₂ each (co2IceHere.ts). From the 4th
 *  of January 2027 on. It is drawn apart too, so the ice is where it would be without it. */
export const CO2_ICE_DAY = 20_822;
const ICE_ROCK_SEAMS = 5;
const CO2_ICE_LOTS = 300;

/** 🌟 One day a week there is a rock besides those with something rare in it, that yarn is dyed with
 *  (knit.ts): cobalt ore or gold at the Ring, or willemite on the moon, each of them once in three
 *  weeks. On all the other days there is none anywhere, so the helm and KNIT-CAD say when the next one
 *  comes (rareWords.ts). Robots leave it to the players (robotDig.ts). It is drawn apart as well, from
 *  the 1st of January 2027 on. */
export const RARE_DAY = 20_819;
const WEEK = 7;
const RARE_SEAMS = [0, 1] as const;
const RARE_UNITS = { min: 3, max: 6 } as const;
const RARE_LOTS = 200;
const RARE_NAMES = [
  'Lucky Clover', 'Magpie Nest', 'Crown Jewel', 'Fairy Ring', 'Pirate Tooth', 'The Heirloom', 'Dragon Egg', 'Four-Leaf Moss',
  'Wishing Well', 'Peacock', 'Birthday Cake', 'The Trinket',
] as const;

/** On the moon: always anorthite, enough for the plates of two modules or so
 *  (32 of 3). The more seams a rock has, the larger it is. */
const MOON_MAKES: Makes = [5, 5, 4, 4, 3, 3].map((seams) => Array.from({ length: seams }, () => 'anorthite' as const));

/** The number of the first rock at each site. No two sites have a number in
 *  common, so a seam's id says where it is, and the ship's records of what was
 *  dug (oreDoc.ts, robotDigDoc.ts) can hold a day at both. */
const FIRST: Record<DigSite, number> = { ring: 0, moon: 10 };

const NAMES: Record<DigSite, readonly string[]> = {
  ring: [
    'Gravy Boat', 'Old Mule', 'Tin Mitten', 'Big Potato', 'Broken Tooth', 'Lucky Heel', 'Burnt Biscuit', 'Cold Shoulder',
    'The Dumpling', 'Rusty Kettle', 'Left Boot', 'Stale Loaf', 'Humpback', 'Sad Turtle', 'Crooked Hat', 'Half a Ham',
    'Goose Egg', 'The Anvil', 'Snoring Bear', 'Sleepy Whale', 'Bent Spoon', 'Grumpy Uncle', 'The Pillow', 'Wonky Donut',
  ],
  moon: [
    'Sugar Lump', 'Wedding Cake', 'Egg Cup', 'White Elephant', 'The Igloo', 'Bar of Soap', 'Snow Boot', 'Milk Churn',
    'The Meringue', 'Polar Bear', 'Salt Cellar', 'Paper Hat', 'Lost Golf Ball', 'Cream Puff', 'Ghost Sheep', 'Mashed Potato',
    'The Bathtub', 'Chalk Whale', 'Powder Wig', 'Cotton Bud', 'Sleeping Swan', 'The Snowball', 'Candle Stub', 'Clean Sock',
  ],
};

// ── Drawing lots ─────────────────────────────────────────────────────────────

/** A stream of whole numbers under 2³² (mulberry32): 32-bit integer steps
 *  only, so the same seed gives the same stream on every machine. */
function lots(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

function seedOf(day: number, part: number): number {
  let h = 0x2545f491;
  for (const n of [day, part]) {
    h = Math.imul(h ^ (n >>> 0), 0x9e3779b1) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
  }
  return h;
}

/** `list` in the order the lots put it. */
function shuffled<T>(list: readonly T[], lot: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = lot() % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ── Directions ───────────────────────────────────────────────────────────────

export function dot(a: V3, b: V3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function unit(v: V3): V3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** `a` turned toward `b` (square to it, both unit) by `angle`. */
function toward(a: V3, b: V3, angle: number): V3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return unit({ x: a.x * c + b.x * s, y: a.y * c + b.y * s, z: a.z * c + b.z * s });
}

// ── The rocks ────────────────────────────────────────────────────────────────

/** How close two seams of one rock may come, m. */
const SEAM_GAP_M = 2;
/** The seams of the moon's rocks keep off the ground: none of their directions
 *  is lower than this, and below the other height they bend up again. */
const FLOOR = 0.22;
const BENDS_BELOW = 0.5;

/** A seam as far as its ore goes. */
export type SeamOre = Pick<OreSeam, 'id' | 'ore' | 'units'>;

/** What is in a rock and what it is called. */
interface Contents {
  index: number;
  name: string;
  seams: SeamOre[];
}

const someUnits = (amounts: () => number): number => SEAM_UNITS_MIN + amounts() % (SEAM_UNITS_MAX - SEAM_UNITS_MIN + 1);

/** Rocks numbered from `first` on: the amounts first, from a stream of their
 *  own. */
function filled(first: number, makes: Makes, names: readonly string[], amounts: () => number): Contents[] {
  const seams = shuffled(makes, amounts).map((ores, rock) => shuffled(ores, amounts).map((ore, seam) => ({
    id: `${first + rock}:${seam}`, ore, units: someUnits(amounts),
  })));
  const named = shuffled(names, amounts);
  return seams.map((of, rock) => ({ index: first + rock, name: named[rock], seams: of }));
}

/** That of a site's rocks on a day. */
function contentsOf(day: number, site: DigSite): Contents[] {
  const makes = site === 'moon' ? MOON_MAKES : day < COPPER_DAY ? MAKES_BEFORE : MAKES;
  const rocks = filled(FIRST[site], makes, NAMES[site], lots(seedOf(day, FIRST[site])));
  return [...rocks, ...(site === 'ring' ? iceOn(day) : []), ...rareAt(day, site)];
}

/** 🧊 The rocks of ice at the Ring, 🌫️ with the CO₂ ice in them after the other. */
function iceOn(day: number): Contents[] {
  if (day < ICE_DAY) return [];
  const rocks = filled(ROCKS_A_DAY, ICE_MAKES, ICE_NAMES, lots(seedOf(day, ICE_LOTS)));
  if (day < CO2_ICE_DAY) return rocks;
  const amounts = lots(seedOf(day, CO2_ICE_LOTS));
  return rocks.map((rock) => ({
    ...rock,
    seams: Array.from({ length: ICE_ROCK_SEAMS }, (_, seam) => rock.seams[seam] ?? { id: `${rock.index}:${seam}`, ore: 'dryice' as const, units: someUnits(amounts) }),
  }));
}

/** 🌟 The rare thing there is to dig on a day, if any, and where. */
export function rareOn(day: number): { ore: RareKind; site: DigSite } | null {
  const since = day - RARE_DAY;
  const week = Math.floor(since / WEEK);
  if (since < 0 || since % WEEK !== lots(seedOf(week, RARE_LOTS))() % WEEK) return null;
  const { kind, site } = shuffled(RARE, lots(seedOf(Math.floor(week / RARE.length), RARE_LOTS + 1)))[week % RARE.length];
  return { ore: kind, site };
}

/** …and the first day from `day` on that there is some, of one kind if that is all that counts. */
export function nextRare(day: number, of?: RareKind): { day: number; ore: RareKind; site: DigSite } {
  for (let on = Math.max(day, RARE_DAY); ; on++) {
    const rare = rareOn(on);
    if (rare && (of === undefined || rare.ore === of)) return { day: on, ...rare };
  }
}

/** The rock that it is in: a number of its own at either site, after all of those that are always there. */
const RARE_ROCK: Record<DigSite, number> = { ring: ROCKS_A_DAY + ICE_MAKES.length, moon: FIRST.moon + MOON_MAKES.length };
function rareAt(day: number, site: DigSite): Contents[] {
  const rare = rareOn(day);
  if (rare?.site !== site) return [];
  const lot = lots(seedOf(day, RARE_LOTS + 2));
  const index = RARE_ROCK[site];
  return [{
    index, name: RARE_NAMES[lot() % RARE_NAMES.length],
    seams: RARE_SEAMS.map((seam) => ({ id: `${index}:${seam}`, ore: rare.ore, units: RARE_UNITS.min + lot() % (RARE_UNITS.max - RARE_UNITS.min + 1) })),
  }];
}

/** The day's seams at a site without their rocks' shapes, which are most of the
 *  work. */
export function seamsOfDay(day: number, site: DigSite): SeamOre[] {
  return contentsOf(day, site).flatMap(({ seams }) => seams);
}

/** One of the day's seams by its id: what ore it is, and what its rock is
 *  called. */
export function seamOn(day: number, id: string): { ore: DugKind; rock: string } | undefined {
  const site = Number(id.split(':')[0]) < FIRST.moon ? 'ring' : 'moon';
  for (const { name, seams } of contentsOf(day, site)) {
    const seam = seams.find((s) => s.id === id);
    if (seam) return { ore: seam.ore, rock: name };
  }
  return undefined;
}

/** The day's rocks at a site. The same ones for everyone, however often they are
 *  asked for; the caller keeps them (working them out takes a few
 *  milliseconds). */
export function rocksOfDay(day: number, site: DigSite): OreRock[] {
  return contentsOf(day, site).map((of) => (site === 'moon' ? boulderOf : rockOf)(of, draws(seedOf(day, of.index + 1))));
}

/** A stream of lots, and what is drawn from it. */
interface Draws {
  lot(): number;
  between(lo: number, hi: number): number;
  /** A direction, `floor` high at least, any as likely as another. */
  anyway(floor?: number): V3;
}

function draws(seed: number): Draws {
  const lot = lots(seed);
  const between = (lo: number, hi: number): number => lo + (hi - lo) * (lot() / 0x1_0000_0000);
  return {
    lot,
    between,
    anyway(floor = -1) {
      const y = between(floor, 1);
      const a = between(0, 2 * Math.PI);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      return { x: r * Math.cos(a), y, z: r * Math.sin(a) };
    },
  };
}

/** Where a rock is: spread round the ship with the others, `nearest` or more
 *  from it. That is past the edges of the room view whichever way it is turned,
 *  so that none can come between the room and the camera looking down on it. */
function around(index: number, nearest: number, { between }: Draws): { x: number; z: number } {
  const bearing = ((index + between(-0.12, 0.12)) / ROCKS_A_DAY) * 2 * Math.PI;
  const away = between(nearest, nearest + 12);
  return { x: away * Math.cos(bearing), z: away * Math.sin(bearing) };
}

/** …and of a rock of ice: farther out, in the gap between two of the others,
 *  one on either side of the ship. */
const beyond = (index: number, draw: Draws): { x: number; z: number } => around(1.5 + ((index - ROCKS_A_DAY) * ROCKS_A_DAY) / ICE_MAKES.length, 56, draw);

/** 🌟 …and the rare one: in such a gap too, one that has no ice in it. */
const RARE_GAP = 2.5;

/** One of the Ring's. */
function rockOf({ index, name, seams }: Contents, draw: Draws): OreRock {
  const { lot, between, anyway } = draw;
  const rare = index === RARE_ROCK.ring;
  const { x, z } = rare ? around(RARE_GAP, 52, draw) : index < ROCKS_A_DAY ? around(index, 36, draw) : beyond(index, draw);
  const rock: OreRock = {
    index,
    name,
    radius: rare ? between(4.6, 5.6) : between(5.6, 8),
    at: { x, y: between(-6, 3), z },
    axis: anyway(),
    turnS: between(120, 220) * (lot() % 2 ? 1 : -1),
    phase: between(0, 2 * Math.PI),
    stretch: { x: between(1.02, 1.18), y: between(0.76, 0.92), z: between(0.88, 1.02) },
    ...surfaceOf(draw, 5),
    seams: [],
  };
  for (const seam of seams) {
    rock.seams.push({ ...seam, course: clearest(() => wander(anyway(), seam.units, rock.radius, between), (course) => gapM(course, rock)) });
  }
  return rock;
}

/** One of the moon's. */
function boulderOf({ index, name, seams }: Contents, draw: Draws): OreRock {
  const { between, anyway } = draw;
  const { x, z } = index === RARE_ROCK.moon ? around(FIRST.moon + RARE_GAP, 58, draw) : around(index, 42, draw);
  const radius = 5.5 + 0.85 * seams.length + between(-0.25, 0.25);
  const rock: OreRock = {
    index,
    name,
    radius,
    at: { x, y: radius * between(-0.06, 0.1), z },
    axis: { x: 0, y: 1, z: 0 },
    turnS: Infinity,
    phase: between(0, 2 * Math.PI),
    stretch: { x: between(1.02, 1.16), y: between(0.86, 1.02), z: between(0.9, 1.04) },
    ...surfaceOf(draw, 4),
    seams: [],
  };
  // Bent back from the ground, a course may come round to itself as well.
  const gap = (course: readonly V3[]): number => (course.some((p) => p.y < FLOOR) ? 0 : Math.min(gapM(course, rock), loopM(course, radius)));
  // The longest first, while there is room for them.
  for (const seam of [...seams].sort((a, b) => b.units - a.units)) {
    rock.seams.push({ ...seam, course: clearest(() => wander(anyway(FLOOR), seam.units, radius, between, true), gap) });
  }
  rock.seams.sort((a, b) => (a.id < b.id ? -1 : 1));
  return rock;
}

function surfaceOf({ between, anyway }: Draws, craters: number): Pick<OreRock, 'lumps' | 'craters'> {
  return {
    lumps: [
      ...Array.from({ length: 6 }, () => ({ at: anyway(), height: between(-0.13, 0.17), sharp: between(2.5, 8) })),
      ...Array.from({ length: 14 }, () => ({ at: anyway(), height: between(-0.05, 0.07), sharp: between(14, 45) })),
    ],
    craters: Array.from({ length: craters }, () => ({ at: anyway(), depth: between(0.04, 0.1), size: between(0.015, 0.07) })),
  };
}

/** The first course that keeps clear of the seams before it, or else the
 *  clearest of all those tried. */
function clearest(another: () => V3[], gapOf: (course: readonly V3[]) => number): V3[] {
  let best: V3[] = [];
  let bestGap = -1;
  for (let tries = 0; tries < 200 && bestGap < SEAM_GAP_M; tries++) {
    const course = another();
    const gap = gapOf(course);
    if (gap > bestGap) {
      best = course;
      bestGap = gap;
    }
  }
  return best;
}

/** A winding course over a ball, from `start`: one that `keepsUp` bends away
 *  from the ground. */
function wander(start: V3, units: number, radius: number, between: Draws['between'], keepsUp = false): V3[] {
  const step = STRETCH_M / STRETCH_POINTS / radius;
  const side = unit(cross(start, Math.abs(start.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }));
  let at = start;
  let along = toward(side, cross(start, side), between(0, 2 * Math.PI));
  const [slow, quick, lean] = [between(0, 2 * Math.PI), between(0, 2 * Math.PI), between(-0.03, 0.03)];
  const out: V3[] = [at];
  for (let k = 0; k < units * STRETCH_POINTS; k++) {
    const next = toward(at, along, step);
    const on = toward(along, { x: -at.x, y: -at.y, z: -at.z }, step);
    along = toward(on, cross(next, on), 0.2 * Math.sin(k / 2.1 + slow) + 0.12 * Math.sin(k / 0.9 + quick) + lean);
    at = next;
    if (keepsUp && at.y < BENDS_BELOW) {
      const pull = 0.4 * ((BENDS_BELOW - at.y) / (BENDS_BELOW - FLOOR)) ** 2;
      along = unit({ x: along.x - at.x * at.y * pull, y: along.y + (1 - at.y * at.y) * pull, z: along.z - at.z * at.y * pull });
    }
    out.push(at);
  }
  return out;
}

/** How near `course` comes to the seams the rock has already, m. */
function gapM(course: readonly V3[], rock: OreRock): number {
  let most = -1;
  for (const seam of rock.seams) {
    for (const a of seam.course) for (const b of course) most = Math.max(most, dot(a, b));
  }
  return rock.seams.length === 0 ? Infinity : Math.acos(Math.min(1, most)) * rock.radius;
}

/** How near a course comes round to itself, m. */
function loopM(course: readonly V3[], radius: number): number {
  // Points of it that are nearer than this along it are near each other anyway.
  const apart = Math.ceil((2 * SEAM_GAP_M * STRETCH_POINTS) / STRETCH_M);
  let most = -1;
  for (const [i, a] of course.entries()) for (const b of course.slice(i + apart)) most = Math.max(most, dot(a, b));
  return Math.acos(Math.min(1, most)) * radius;
}

/** The surface's distance from the rock's centre along the unit direction
 *  `dir` (in the rock's own frame, before its tumble), m. */
export function surfaceAt(rock: Pick<OreRock, 'radius' | 'stretch' | 'lumps' | 'craters'>, dir: V3): number {
  const { x, y, z } = rock.stretch;
  let swell = 1;
  for (const lump of rock.lumps) swell += lump.height * Math.exp((dot(dir, lump.at) - 1) * lump.sharp);
  for (const crater of rock.craters) {
    // 0 in the middle of it, 1 at its rim.
    const out = (1 - dot(dir, crater.at)) / crater.size;
    if (out < 3) swell += crater.depth * (0.35 * Math.exp(-6 * (out - 1) * (out - 1)) - Math.max(0, 1 - out * out));
  }
  return (rock.radius / Math.hypot(dir.x / x, dir.y / y, dir.z / z)) * Math.max(0.6, swell);
}

/** How far the rock has turned about its axis at `now`, radians. */
export function tumbleAt(rock: Pick<OreRock, 'turnS' | 'phase'>, now: number): number {
  return rock.phase + ((now / 1000 / rock.turnS) % 1) * 2 * Math.PI;
}

/** The course points of one unit's stretch, its first to its last. */
export function stretchOf(seam: Pick<OreSeam, 'course'>, unitIndex: number): V3[] {
  return seam.course.slice(unitIndex * STRETCH_POINTS, (unitIndex + 1) * STRETCH_POINTS + 1);
}

/** The course's direction `along` units from its start. */
export function courseAt(seam: Pick<OreSeam, 'course'>, along: number): V3 {
  const k = Math.min(seam.course.length - 1, Math.max(0, along * STRETCH_POINTS));
  const [a, b] = [seam.course[Math.floor(k)], seam.course[Math.ceil(k)]];
  const t = k - Math.floor(k);
  return unit({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
}

/** Where a unit's crystals stand, first to last. */
export function crystalsOf(seam: Pick<OreSeam, 'course'>, unitIndex: number): V3[] {
  return Array.from({ length: CRYSTALS }, (_, i) => courseAt(seam, unitIndex + (i + 0.5) / CRYSTALS));
}
