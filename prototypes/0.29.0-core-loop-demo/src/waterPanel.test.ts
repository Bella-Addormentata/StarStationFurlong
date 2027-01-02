/**
 * 💧 Water in words (waterPanel.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { tryCloneRules } from './cloneCost';
import { playBeforeClonesCost } from './cloneTestKit';
import { shareWater, type WaterHere } from './water';
import { co2IceSectionHtml, fillingLine, meltRefusal, waterSectionHtml, type PackHere } from './waterPanel';

/** So much ice was brought, to a module with these pools and water tanks. */
const water = (brought = 0, needs: readonly number[] = [], tanks = 0, modules = 1): WaterHere => ({
  ...shareWater([{ roomId: 'hub', water: { brought, tanks, pools: needs.map((n, i) => ({ needs: n, at: i })) } }], 'hub'), modules,
});
const html = (here: WaterHere, pack: Partial<PackHere> = {}, refused?: string): string => waterSectionHtml(here, { ice: 0, room: 50, may: false, ...pack }, refused);
const words = (...of: Parameters<typeof html>): string => html(...of).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const TAKES = 'A pool takes 30 ice, a hot tub 4 and a plant rack 1.';

playBeforeClonesCost();
afterEach(() => tryCloneRules(false));

it("🌫️ the wall computer's line on the CO₂ ice in the pack has a button for as much as the tanks have room for", () => {
  const says = (ice: number, room: number | null, refused?: string): string => co2IceSectionHtml({ ice, room }, refused).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  expect(says(0, 48)).toBe('');
  expect(says(9, 48)).toBe('CO₂ ICE 9 in your pack. Each makes one CO₂ in a tank for it outside. PUT THE 9 CO₂ ICE INTO THE TANKS');
  expect(says(9, 4)).toBe('CO₂ ICE 9 in your pack. Each makes one CO₂ in a tank for it outside. There is room for 4 more here. PUT 4 OF THE 9 CO₂ ICE INTO THE TANKS');
  expect(says(9, 0)).toBe('CO₂ ICE 9 in your pack. Each makes one CO₂ in a tank for it outside. The one here is full.');
  expect(says(9, null, 'Not now.')).toBe('CO₂ ICE 9 in your pack. Each makes one CO₂ in a tank for it outside. This module has none. Not now.');
  expect([co2IceSectionHtml({ ice: 1, room: 1 }), co2IceSectionHtml({ ice: 1, room: 0 })].map((html) => html.includes('data-ice="thaw"'))).toEqual([true, false]);
});

describe("the wall computer's line", () => {
  it('is not there while there is no pool to fill, no tank, no water and no ice', () => {
    expect(words(water())).toBe('');
  });

  it.each([
    [water(0, [30, 4]), 'WATER 0 of 34 ice is in for the pools, hot tubs and plant racks here. 34 more fills them. It is dug at the Silent Ring.'],
    [water(12, [30, 4], 0, 3), 'WATER 12 of 34 ice is in for the pools, hot tubs and plant racks in the 3 modules that share it. 22 more fills them. It is dug at the Silent Ring.'],
    [water(30, [30]), 'WATER Every pool, hot tub and plant rack here is full.'],
    [water(35, [30]), 'WATER Every pool, hot tub and plant rack here is full. 5 ice has melted here, and waits for something to fill.'],
    [water(5), `WATER 5 ice has melted here, and waits for something to fill. ${TAKES}`],
    [water(0, [], 80), `WATER 0 of 80 ice is in the water tanks here. ${TAKES}`],
    [water(12, [30], 80), 'WATER 12 of 30 ice is in for the pools, hot tubs and plant racks here. 18 more fills them. It is dug at the Silent Ring. 0 of 80 ice is in the water tanks.'],
    [water(75, [30], 80, 2), 'WATER Every pool, hot tub and plant rack in the 2 modules that share it is full. 45 of 80 ice is in the water tanks.'],
    [water(100, [], 80), `WATER 80 of 80 ice is in the water tanks here. 20 ice more has melted here, and waits for something to fill. ${TAKES}`],
  ])('%o', (here, says) => {
    expect(words(here)).toBe(says);
  });

  const TOO = 'An electrolysis machine makes fuel of ice, too.';

  it('has a button for as much of the ice in the pack as there is room for, and says what to do with the rest', () => {
    expect(words(water(0, [], 80), { ice: 9 })).toBe(`WATER 0 of 80 ice is in the water tanks here. ${TAKES} ${TOO} MELT THE 9 ICE IN YOUR PACK`);
    expect(html(water(0, [], 80), { ice: 9 })).toContain('data-ice="melt"');
    expect(words(water(68, [], 80), { ice: 40 })).toMatch(/There is no room for all of your ice: another water tank outside keeps it for later\. .* MELT 12 OF THE 40 ICE IN YOUR PACK$/);
    expect(words(water(), { ice: 9 })).toBe(`WATER None here yet. ${TAKES} There is no room for your ice: a water tank outside keeps it for later. ${TOO}`);
    for (const [full, tank] of [[water(30, [30]), 'a'], [water(80, [], 80), 'another']] as const) {
      expect(words(full, { ice: 9 })).toContain(`There is no more room for your ice: ${tank} water tank outside keeps it for later.`);
      expect(html(full, { ice: 9 })).not.toContain('data-ice');
    }
  });

  it('has another one to take out what no pool needs, for who may, as much as the pack takes', () => {
    expect(words(water(75, [30], 80), { may: true, room: 41 })).toMatch(/water tanks\. TAKE 41 ICE INTO YOUR PACK$/);
    expect(words(water(75, [30], 80), { may: true })).toMatch(/TAKE 45 ICE INTO YOUR PACK$/);
    expect(html(water(5), { may: true })).toContain('data-ice="take"');
    for (const pack of [{ may: false }, { may: true, room: 0 }]) expect(html(water(75, [30], 80), pack)).not.toContain('data-ice');
    expect(html(water(30, [30], 80), { may: true })).not.toContain('data-ice');
    expect(words(water(75, [30], 80), { may: true, ice: 30, room: 20 })).toMatch(/too\. MELT THE 30 ICE IN YOUR PACK TAKE 20 ICE INTO YOUR PACK$/);
  });

  it('says of what went in at another module that it comes out again only there', () => {
    const lab = { roomId: 'lab', name: 'Lab <3', water: { brought: 40, tanks: 80, pools: [] } };
    const both = (id: string) => shareWater([{ roomId: 'hub', name: 'Hub', water: { brought: 25, pools: [{ needs: 30, at: 1 }] } }, lab], id);
    const all = 'WATER Every pool, hot tub and plant rack in the 2 modules that share it is full. 35 of 80 ice is in the water tanks.';
    expect(words(both('hub'), { may: true })).toBe(`${all} 10 ice of the water went in at Lab &lt;3, and comes out again only there. TAKE 25 ICE INTO YOUR PACK`);
    expect(words(both('lab'), { may: true })).toBe(`${all} TAKE 35 ICE INTO YOUR PACK`);
    expect(words(both('hub'))).toBe(all);
  });

  it('says why nothing came of it', () => {
    expect(words(water(0, [], 80), { ice: 9 }, meltRefusal('coming'))).toContain('makes fuel of ice, too. This room is still coming in: try again in a moment. MELT');
    expect(words(water(9, [], 80), { may: true }, meltRefusal('unsaved'))).toContain('the ice stays where it is. TAKE');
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

it('🧬 clone vats are spoken of from the day on that a clone takes anything', () => {
  tryCloneRules(true);
  expect(words(water(12, [30, 5]))).toBe('WATER 12 of 35 ice is in for the pools, hot tubs, plant racks and clone vats here. 23 more fills them. It is dug at the Silent Ring.');
  expect(words(water(30, [30]))).toBe('WATER Every pool, hot tub, plant rack and clone vat here is full.');
  expect(words(water(0, [], 80))).toContain('A pool takes 30 ice, a hot tub 4, a plant rack 1, a clone vat 5 and a quad vat 4.');
  expect(fillingLine('hot-tub', 0, { has: 0, needs: 4, wants: 22 })).toContain('Plants, clone vats and older pools get theirs first, so it takes 22 ice');
  expect(fillingLine('hot-tub', 12, { has: 0, needs: 4, wants: 10 })).toContain('Plants, clone vats and older pools get theirs first: 10 more');
});
