// seamsLeft.ts tests: what is left of the rocks, and which seam a drone goes to.

import { describe, expect, it } from 'vitest';
import { eachOre, noOre } from './ore';
import { rocksOfDay } from './oreRocks';
import type { OreSeam } from './oreRocks';
import { leftIn, nearestSeam, richest, whereToStart } from './seamsLeft';

const DAY = 20_820;
const rocks = rocksOfDay(DAY, 'ring');
/** What is dug when every seam of these rocks but the ones named is gone. */
const allGoneBut = (...ids: string[]): Map<string, number> => new Map(rocks.flatMap((r) => r.seams).filter((s) => !ids.includes(s.id)).map((s) => [s.id, s.units]));
const sum = (seams: readonly OreSeam[], ore: string): number => seams.filter((s) => s.ore === ore).reduce((n, s) => n + s.units, 0);

describe('where the drone goes', () => {
  it('counts what is left in a rock by kind', () => {
    const [rock] = rocks;
    expect(leftIn(rock, new Map())).toEqual(eachOre((kind) => sum(rock.seams, kind)));
    const s = rock.seams[0];
    expect(leftIn(rock, new Map([[s.id, 2]]))[s.ore]).toBe(sum(rock.seams, s.ore) - 2);
    expect(leftIn(rock, allGoneBut())).toEqual(noOre());
  });

  it('starts at the first rock with ore, at its longest seam', () => {
    const start = whereToStart(rocks, new Map(), []);
    expect(start.rock).toBe(0);
    expect(rocks[0].seams[start.seam].units).toBe(Math.max(...rocks[0].seams.map((s) => s.units)));
    expect(whereToStart(rocks, allGoneBut('3:2'), [])).toEqual({ rock: 3, seam: 2 });
  });

  it('starts beside a friend at work, on a seam of its own', () => {
    const start = whereToStart(rocks, new Map(), ['2:1']);
    expect(start.rock).toBe(2);
    expect(start.seam).not.toBe(1);
    // With nothing else left on that rock, somewhere there is.
    expect(whereToStart(rocks, allGoneBut('2:1', '4:0'), ['2:1'])).toEqual({ rock: 2, seam: 1 });
    expect(whereToStart(rocks, allGoneBut('4:0'), ['2:1'])).toEqual({ rock: 4, seam: 0 });
    // A seam nobody knows (another version's rocks) is no friend's.
    expect(whereToStart(rocks, new Map(), ['9:9']).rock).toBe(0);
  });

  it('has somewhere to hang even with every rock dug out', () => {
    expect(whereToStart(rocks, allGoneBut(), [])).toEqual({ rock: 0, seam: 0 });
  });

  it('goes on to the nearest seam with ore left, and says when there is none', () => {
    const next = nearestSeam(rocks[1], new Map(), 0);
    expect(next).not.toBeNull();
    expect(next).not.toBe(0);
    expect(nearestSeam(rocks[1], allGoneBut('1:3'), 0)).toBe(3);
    expect(nearestSeam(rocks[1], allGoneBut('1:0'), 0)).toBeNull();
    expect(richest(rocks[1], allGoneBut('1:4'))).toBe(4);
  });
});
