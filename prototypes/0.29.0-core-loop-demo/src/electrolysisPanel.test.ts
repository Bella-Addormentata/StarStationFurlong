/**
 * 🫧 What the panel of an electrolysis machine says (electrolysisPanel.ts).
 */
import { describe, expect, it } from 'vitest';
import { electrolysisPanelHtml, type ElectrolysisState } from './electrolysisPanel';
import { meltRefusal } from './waterPanel';

const NOW = Date.UTC(2026, 11, 28);
const html = (over: Partial<ElectrolysisState>, now = NOW): string => electrolysisPanelHtml({ fuel: 100, capacity: 600, ice: 0, last: 0, ...over }, now);
/** What it says between its first line and its last. */
const words = (over: Partial<ElectrolysisState>, now = NOW): string => {
  const all = html(over, now).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const [, says] = /^🫧 ELECTROLYSIS MACHINE It splits the water of ice into hydrogen and oxygen, which together are rocket fuel: 20 out of each ice\. (.*) It makes air too, with an air scrubber on the station, and keeps hydrogen for a fuel cell while there is power to spare\.$/.exec(all)!;
  return says;
};

it('says how full the tanks are and what the ice in the pack makes', () => {
  expect(words({ ice: 12 })).toBe('FUEL 100 of 600 PUT IN 12 ICE FOR 240 FUEL');
  expect(html({ ice: 12 })).toMatch(/width:16\.7%.*data-press/s);
  expect(words({ ice: 50, capacity: 9600, fuel: 8900 })).toBe('FUEL 8,900 of 9,600 PUT IN 35 ICE FOR 700 FUEL');
});

it('without ice it says how much there could be, and where it is dug', () => {
  expect(words({})).toBe('FUEL 100 of 600 25 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack.');
  expect(html({})).not.toContain('data-press');
});

it('says that what REFUEL gives is free', () => {
  expect(words({ fuel: 35, ice: 1 })).toBe('FUEL 35 of 600 REFUEL at the helm first: it is free up to 100. PUT IN 1 ICE FOR 20 FUEL');
  expect(words({ fuel: 35, ice: 1, capacity: 100 })).toBe('FUEL 35 of 100 REFUEL at the helm fills the tanks for free. PUT IN 1 ICE FOR 20 FUEL');
  // Before there was ice to dig it gave all of it.
  expect(words({ ice: 1 }, Date.UTC(2026, 11, 26))).toContain('REFUEL at the helm fills the tanks for free.');
});

it('🗄️ has a way back to the rack that it stands in, if it does', () => {
  const press = (over: Partial<ElectrolysisState>): boolean => /data-press="rack"[^>]*>GO TO ITS RACK</.test(html(over));
  expect([press({ inRack: true }), press({ inRack: true, capacity: 0 }), press({})]).toEqual([true, true, false]);
});

it('has no button where nothing fits', () => {
  expect(words({ fuel: 600, ice: 5 })).toBe('FUEL 600 of 600 The tanks are full.');
  expect(words({ fuel: 590, ice: 5 })).toBe('FUEL 590 of 600 The tanks have no room for another ice.');
  expect(html({ fuel: 590, ice: 5 })).not.toContain('data-press');
  expect(words({ capacity: 0, fuel: 0, ice: 5 })).toBe('There is no fuel tank in this module for it to fill.');
});

it('⚗️ says how full the tanks are of each where some are for one alone', () => {
  const gauges = (hydrogen: [number, number], oxygen: [number, number]): ElectrolysisState['propellants'] =>
    [{ one: 'hydrogen', level: hydrogen[0], holds: hydrogen[1] }, { one: 'oxygen', level: oxygen[0], holds: oxygen[1] }];
  expect(words({ capacity: 4900, fuel: 300, ice: 5, propellants: gauges([300, 4900], [1200, 9700]) }))
    .toBe('FUEL 300 of 4,900 HYDROGEN 300 of 4,900 OXYGEN 1,200 of 9,700 PUT IN 5 ICE FOR 100 FUEL');
  // The oxygen tanks are full, or will be: it is hydrogen that there is too little of to fly.
  for (const oxygen of [500, 401]) {
    expect(words({ capacity: 300, fuel: 100, ice: 5, propellants: gauges([100, 300], [oxygen, 500]) }))
      .toBe(`FUEL 100 of 300 HYDROGEN 100 of 300 OXYGEN ${oxygen} of 500 There is not that much room for oxygen: the rest of it goes out into space. PUT IN 5 ICE FOR 100 FUEL`);
  }
  expect(words({ capacity: 300, fuel: 100, ice: 5, propellants: gauges([100, 300], [400, 500]) })).toContain('OXYGEN 400 of 500 PUT IN 5 ICE');
  expect(words({ capacity: 300, fuel: 100, propellants: gauges([100, 300], [500, 500]) })).toContain('OXYGEN 500 of 500 10 ice would fill the tanks.');
  // Full of the one there is less room for.
  expect(words({ capacity: 100, fuel: 100, ice: 5, propellants: gauges([100, 4900], [100, 100]) }))
    .toBe('FUEL 100 of 100 HYDROGEN 100 of 4,900 OXYGEN 100 of 100 There is no more room for oxygen, and as much of it comes out of ice as of the other.');
  expect(words({ capacity: 4900, fuel: 4900, ice: 5, propellants: gauges([4900, 4900], [4900, 4900]) })).toContain('The tanks are full.');
  expect(words({ capacity: 0, fuel: 0, ice: 5, propellants: gauges([0, 4800], [0, 0]) }))
    .toBe('There is no tank for oxygen in this module, and as much of it comes out of ice as of the other.');
});

it('says what came of the last try', () => {
  expect(words({ fuel: 340, last: 12 })).toBe('FUEL 340 of 600 12 ice went in: 240 fuel. 13 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack.');
  expect(words({ ice: 2, last: meltRefusal('unsaved') })).toBe('FUEL 100 of 600 Your pack cannot be saved in this browser, so the ice stays where it is. PUT IN 2 ICE FOR 40 FUEL');
});

describe('💧 with water in the tanks', () => {
  /** So much is left, and all of it went in here, or as much as `own` says. */
  const water = (left: number, may = true, tanks = 80, own = left) => ({ left, tanks, own, elsewhere: own < left ? ['Hub', 'Lab <3'] : [], may });

  it('makes fuel of that too, by a button of its own', () => {
    expect(words({ water: water(12) })).toBe('FUEL 100 of 600 WATER 12 of 80 ice SPLIT THE WATER OF 12 ICE FOR 240 FUEL');
    expect(html({ water: water(12) })).toMatch(/width:15\.0%.*data-press="water"/s);
    expect(words({ water: water(45), ice: 5 })).toBe('FUEL 100 of 600 WATER 45 of 80 ice PUT IN 5 ICE FOR 100 FUEL SPLIT THE WATER OF 25 ICE FOR 500 FUEL');
    expect(html({ water: water(45), ice: 5 })).toMatch(/data-press="".*data-press="water"/s);
  });

  it('…also of what the tanks have no room for, and where there is no tank for it any more', () => {
    expect(words({ water: water(90) })).toContain('WATER 90 of 80 ice SPLIT');
    expect(html({ water: water(90) })).toContain('width:100.0%');
    expect(words({ water: water(12, true, 0) })).toBe('FUEL 100 of 600 SPLIT THE WATER OF 12 ICE FOR 240 FUEL');
  });

  it('has none where there is no water, no room for the fuel, or it is not for this player', () => {
    expect(words({ water: water(0) })).toBe('FUEL 100 of 600 WATER 0 of 80 ice 25 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack.');
    expect(words({ water: water(12), fuel: 600 })).toBe('FUEL 600 of 600 WATER 12 of 80 ice The tanks are full.');
    const not = 'Fuel out of the water there is here is for those who may change this module.';
    expect(words({ water: water(12, false), ice: 5 })).toBe(`FUEL 100 of 600 WATER 12 of 80 ice PUT IN 5 ICE FOR 100 FUEL ${not}`);
    expect(words({ water: water(12, false) })).toMatch(/25 ice would fill the tanks\. .* Bring it here in your pack\. Fuel out of the water there is here/);
    expect(words({ water: water(0, false) })).not.toContain(not);
  });

  it('makes none of what went in elsewhere, and says where that is', () => {
    expect(words({ water: water(12, true, 80, 5) })).toBe('FUEL 100 of 600 WATER 12 of 80 ice SPLIT THE WATER OF 5 ICE FOR 100 FUEL 7 ice of the water went in at Hub and Lab &lt;3, and comes out again only there.');
    expect(words({ water: water(12, true, 80, 0) })).toBe('FUEL 100 of 600 WATER 12 of 80 ice 25 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack. 12 ice of the water went in at Hub and Lab &lt;3, and comes out again only there.');
    expect(words({ water: water(12, false, 80, 5) })).not.toContain('Hub');
    expect(words({ water: water(12, true, 80, 5), fuel: 600 })).not.toContain('Hub');
  });

  it('⚗️ says so where the water makes more of one than there is room for', () => {
    const propellants = [{ one: 'hydrogen' as const, level: 100, holds: 300 }, { one: 'oxygen' as const, level: 390, holds: 500 }];
    expect(words({ capacity: 300, propellants, ice: 5, water: water(5) })).not.toContain('goes out into space');
    expect(words({ capacity: 300, propellants, ice: 5, water: water(6) })).toContain('There is not that much room for oxygen: the rest of it goes out into space.');
    expect(words({ capacity: 300, propellants, ice: 5, water: water(6, false) })).not.toContain('goes out into space');
  });
});
