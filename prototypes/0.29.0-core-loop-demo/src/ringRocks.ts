/**
 * 🪨 The rocks of the Silent Ring: what a ship finds there on a given day.
 *
 * Nobody hands the rocks out and nobody keeps them. Every game works them out
 * from the day's number alone, so all of them see the same six rocks, with the
 * same seams of the same size, tumbling the same way on the same clock. Only
 * what was dug is ever written down (oreDoc.ts), and a new day (UTC) brings
 * new rocks.
 *
 * A rock is a lumpy ball: its surface is a distance from its centre in each
 * direction (surfaceAt). A seam is a course over that surface, one stretch of
 * it for each unit of ore, dug from its start to its end.
 *
 * How much there is comes from whole-number arithmetic alone, drawn before any
 * shape, so no two machines can ever disagree on it. The shapes use sines,
 * which may differ in a last decimal nobody can see.
 *
 * Pure: no DOM, no Three, no docs. Pinned by ringRocks.test.ts.
 */

import type { OreKind } from './ore';

/** A point or a direction. The Y axis is up, as in a room. */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface OreSeam {
  /** What the dug record names it by (oreDoc.ts): `<rock>:<seam>`. */
  id: string;
  ore: OreKind;
  /** Units of ore in it as the day begins. */
  units: number;
  /** Its course: unit directions from the rock's centre, STRETCH_POINTS to a
   *  unit and one more to end on. */
  course: V3[];
}

export interface RingRock {
  /** Its number, from 0: the first half of its seams' ids. */
  index: number;
  /** What players call it. */
  name: string;
  /** Its size: the surface lies around this far from its centre, m. */
  radius: number;
  /** Where its centre is from the middle of the ship, m. */
  at: V3;
  /** Its tumble: the axis, how long one turn takes (s, negative the other
   *  way round), and the angle it starts the clock at. */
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
export const RING_DAY_MS = 86_400_000;

export function ringDay(now: number): number {
  return Math.floor(now / RING_DAY_MS);
}

/** When the rocks after `now`'s arrive. */
export function nextRocksAt(now: number): number {
  return (ringDay(now) + 1) * RING_DAY_MS;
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

/** The day's rocks by what is in them. A module takes twice as much iron ore
 *  as silica (moduleSize.ts: 24 beams of 2 to 8 blankets of 3), and so does
 *  the day's yield, give or take. The copper for its 16 pipes is scarcer, and
 *  most of a day's is in one rock. */
const MAKES: ReadonlyArray<readonly OreKind[]> = [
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
const MAKES_BEFORE: typeof MAKES = [
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'iron', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'silica'],
  ['iron', 'iron', 'iron', 'silica', 'silica'],
  ['iron', 'silica', 'silica', 'silica', 'silica'],
];
export const ROCKS_A_DAY = MAKES.length;

const NAMES: readonly string[] = [
  'Gravy Boat', 'Old Mule', 'Tin Mitten', 'Big Potato', 'Broken Tooth', 'Lucky Heel', 'Burnt Biscuit', 'Cold Shoulder',
  'The Dumpling', 'Rusty Kettle', 'Left Boot', 'Stale Loaf', 'Humpback', 'Sad Turtle', 'Crooked Hat', 'Half a Ham',
  'Goose Egg', 'The Anvil', 'Snoring Bear', 'Sleepy Whale', 'Bent Spoon', 'Grumpy Uncle', 'The Pillow', 'Wonky Donut',
];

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

/** A seam as far as its ore goes. */
export type SeamOre = Pick<OreSeam, 'id' | 'ore' | 'units'>;

/** What is in the day's rocks and what they are called: the amounts first, from
 *  a stream of their own. */
function contentsOf(day: number): Array<{ name: string; seams: SeamOre[] }> {
  const amounts = lots(seedOf(day, 0));
  const makes = shuffled(day < COPPER_DAY ? MAKES_BEFORE : MAKES, amounts).map((ores, rock) => shuffled(ores, amounts).map((ore, seam) => ({
    id: `${rock}:${seam}`, ore, units: SEAM_UNITS_MIN + amounts() % (SEAM_UNITS_MAX - SEAM_UNITS_MIN + 1),
  })));
  const names = shuffled(NAMES, amounts);
  return makes.map((seams, rock) => ({ name: names[rock], seams }));
}

/** The day's seams without their rocks' shapes, which are most of the work. */
export function seamsOfDay(day: number): SeamOre[] {
  return contentsOf(day).flatMap(({ seams }) => seams);
}

/** What the rock of a day's seam is called. */
export function rockNameOf(day: number, seam: string): string {
  return contentsOf(day)[Number(seam.split(':')[0])]?.name ?? '';
}

/** The day's rocks. The same ones for everyone, however often they are asked
 *  for; the caller keeps them (working them out takes a few milliseconds). */
export function rocksOfDay(day: number): RingRock[] {
  return contentsOf(day).map(({ name, seams }, index) => rockOf(day, index, name, seams));
}

function rockOf(day: number, index: number, name: string, seams: readonly SeamOre[]): RingRock {
  const lot = lots(seedOf(day, index + 1));
  const between = (lo: number, hi: number): number => lo + (hi - lo) * (lot() / 0x1_0000_0000);
  const anyway = (): V3 => {
    const y = between(-1, 1);
    const a = between(0, 2 * Math.PI);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return { x: r * Math.cos(a), y, z: r * Math.sin(a) };
  };

  // Spread round the ship, past the edges of the room view whichever way it is
  // turned: none can come between the room and the camera looking down on it.
  const bearing = ((index + between(-0.12, 0.12)) / ROCKS_A_DAY) * 2 * Math.PI;
  const away = between(36, 48);
  const rock: RingRock = {
    index,
    name,
    radius: between(5.6, 8),
    at: { x: away * Math.cos(bearing), y: between(-6, 3), z: away * Math.sin(bearing) },
    axis: anyway(),
    turnS: between(120, 220) * (lot() % 2 ? 1 : -1),
    phase: between(0, 2 * Math.PI),
    stretch: { x: between(1.02, 1.18), y: between(0.76, 0.92), z: between(0.88, 1.02) },
    lumps: [
      ...Array.from({ length: 6 }, () => ({ at: anyway(), height: between(-0.13, 0.17), sharp: between(2.5, 8) })),
      ...Array.from({ length: 14 }, () => ({ at: anyway(), height: between(-0.05, 0.07), sharp: between(14, 45) })),
    ],
    craters: Array.from({ length: 5 }, () => ({ at: anyway(), depth: between(0.04, 0.1), size: between(0.015, 0.07) })),
    seams: [],
  };

  for (const { id, ore, units } of seams) {
    // The first course that keeps clear of the seams before it, or else the
    // clearest of all those tried.
    let best: V3[] = [];
    let bestGap = -1;
    for (let tries = 0; tries < 200 && bestGap < SEAM_GAP_M; tries++) {
      const course = wander(anyway(), units, rock.radius, between);
      const gap = gapM(course, rock);
      if (gap > bestGap) {
        best = course;
        bestGap = gap;
      }
    }
    rock.seams.push({ id, ore, units, course: best });
  }
  return rock;
}

/** A winding course over a ball, from `start`. */
function wander(start: V3, units: number, radius: number, between: (lo: number, hi: number) => number): V3[] {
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
    out.push(at);
  }
  return out;
}

/** How near `course` comes to the seams the rock has already, m. */
function gapM(course: readonly V3[], rock: RingRock): number {
  let most = -1;
  for (const seam of rock.seams) {
    for (const a of seam.course) for (const b of course) most = Math.max(most, dot(a, b));
  }
  return rock.seams.length === 0 ? Infinity : Math.acos(Math.min(1, most)) * rock.radius;
}

/** The surface's distance from the rock's centre along the unit direction
 *  `dir` (in the rock's own frame, before its tumble), m. */
export function surfaceAt(rock: Pick<RingRock, 'radius' | 'stretch' | 'lumps' | 'craters'>, dir: V3): number {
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
export function tumbleAt(rock: Pick<RingRock, 'turnS' | 'phase'>, now: number): number {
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
