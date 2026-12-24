/**
 * 💧 Water in words (waterPanel.ts).
 */
import { describe, expect, it } from 'vitest';
import type { WaterHere } from './water';
import { fillingLine, meltRefusal, waterSectionHtml } from './waterPanel';

const water = (over: Partial<WaterHere> = {}): WaterHere => ({ modules: 1, brought: 0, needs: 0, lacks: 0, left: 0, has: [], wants: [], ...over });
const words = (over: Partial<WaterHere>, ice = 0, refused?: string): string => (
  waterSectionHtml(water(over), ice, refused).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());

describe("the wall computer's line", () => {
  it('is not there while there is no pool to fill, no water and no ice', () => {
    expect(words({})).toBe('');
  });

  it.each([
    [{ needs: 34, lacks: 34 }, 0, 'WATER 0 of 34 ice is in for the pools, hot tubs and plant racks here. 34 more fills them. It is dug at the Silent Ring.'],
    [{ brought: 12, needs: 34, lacks: 22, modules: 3 }, 0, 'WATER 12 of 34 ice is in for the pools, hot tubs and plant racks in the 3 modules that share it. 22 more fills them. It is dug at the Silent Ring.'],
    [{ brought: 30, needs: 30 }, 0, 'WATER Every pool, hot tub and plant rack here is full.'],
    [{ brought: 35, needs: 30, left: 5 }, 0, 'WATER Every pool, hot tub and plant rack here is full, and 5 ice more has melted for the next.'],
    [{ brought: 5, left: 5 }, 0, 'WATER 5 ice has melted here, and waits for something to fill. A pool takes 30 ice, a hot tub 4 and a plant rack 1.'],
    [{}, 9, 'WATER None here yet. A pool takes 30 ice, a hot tub 4 and a plant rack 1. An electrolysis machine makes fuel of ice, too. MELT THE 9 ICE IN YOUR PACK'],
  ] as const)('%o, with %i ice in the pack', (over, ice, says) => {
    expect(words(over, ice)).toBe(says);
  });

  it('has a button for the ice in the pack, and says why it did not melt', () => {
    expect(waterSectionHtml(water(), 9)).toContain('data-melt-ice');
    expect(waterSectionHtml(water({ brought: 5, left: 5 }), 0)).not.toContain('data-melt-ice');
    expect(words({}, 9, meltRefusal('coming'))).toContain('makes fuel of ice, too. This room is still coming in: try again in a moment. MELT');
  });
});

it.each([
  ['lazy-pool', 0, 0, 30, 30, 'The pool is empty. It takes 30 ice, which is dug at the Silent Ring. Bring it here in your pack.'],
  ['lazy-pool', 0, 12, 30, 18, 'The pool is not full yet. It takes 18 more ice, which is dug at the Silent Ring. Bring it here in your pack.'],
  ['hot-tub', 0, 0, 4, 22, 'The hot tub is empty. Plants and older pools get theirs first, so it takes 22 ice, which is dug at the Silent Ring. Bring it here in your pack.'],
  ['classic-pool', 12, 12, 30, 18, '12 ice melts. The pool has 12 of the 30 it takes.'],
  ['hot-tub', 12, 0, 4, 10, '12 ice melts. Plants and older pools get theirs first: 10 more ice until this one is full.'],
  ['hot-tub', 4, 4, 4, 0, '4 ice goes in and melts. The hot tub fills up: one moment.'],
  ['classic-hot-tub', 0, 4, 4, 0, 'The hot tub fills up: one moment.'],
] as const)('a %s with %i ice just put in, %i of %i in it and %i to come says so', (kind, put, has, needs, wants, says) => {
  expect(fillingLine(kind, put, { has, needs, wants })).toBe(says);
});
