/**
 * 🧭 What is left of the Ring's rocks, and where a cutter's drone goes next
 * (cutterSession.ts flies it).
 *
 * Pure: no DOM, no Three, no docs. Pinned by seamsLeft.test.ts.
 */

import { noOre } from './ore';
import type { OreCount } from './ore';
import type { Dug } from './oreDoc';
import { courseAt, dot } from './ringRocks';
import type { OreSeam, RingRock } from './ringRocks';

type Rock = Pick<RingRock, 'seams'>;

/** Ore left in a rock, by kind. */
export function leftIn(rock: Rock, dug: Dug): OreCount {
  const left = noOre();
  for (const seam of rock.seams) left[seam.ore] += seam.units - (dug.get(seam.id) ?? 0);
  return left;
}

/** Has a seam any ore left? */
export function isLeft(seam: OreSeam, dug: Dug): boolean {
  return (dug.get(seam.id) ?? 0) < seam.units;
}

/** Where to go first: to the seam nearest that of someone at work, on the same
 *  rock, or else to the first rock with ore left, and its longest seam. */
export function whereToStart(rocks: readonly Rock[], dug: Dug, friends: Iterable<string>): { rock: number; seam: number } {
  for (const id of friends) {
    const rock = rocks.findIndex((r) => r.seams.some((s) => s.id === id));
    const seam = rock < 0 ? null : nearestSeam(rocks[rock], dug, rocks[rock].seams.findIndex((s) => s.id === id));
    if (seam !== null) return { rock, seam };
  }
  const rock = Math.max(0, rocks.findIndex((r) => r.seams.some((s) => isLeft(s, dug))));
  return { rock, seam: richest(rocks[rock], dug) };
}

/** A rock's seam with the most left. */
export function richest(rock: Rock, dug: Dug): number {
  const left = rock.seams.map((s) => s.units - (dug.get(s.id) ?? 0));
  return left.indexOf(Math.max(...left));
}

/** The seam with ore left whose next unit is nearest round the rock from
 *  another's, or null when the rock is dug out. */
export function nearestSeam(rock: Rock, dug: Dug, from: number): number | null {
  const front = (s: OreSeam) => courseAt(s, Math.min(s.units, (dug.get(s.id) ?? 0) + 0.5));
  const here = front(rock.seams[from]);
  let best: number | null = null;
  let cos = -2;
  for (const [i, seam] of rock.seams.entries()) {
    if (i === from || !isLeft(seam, dug)) continue;
    const c = dot(front(seam), here);
    if (c > cos) [best, cos] = [i, c];
  }
  return best;
}
