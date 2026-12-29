/**
 * ⚡ What a module uses and makes (power.ts).
 */
import { describe, expect, it } from 'vitest';
import { FURNITURE, FURNITURE_DEFS, type FurnitureKind } from './furniture';
import { FUEL_CELL_W, SPLIT_W, TANK_WH } from './hydrogen';
import { AIR_W, CELL_W, LIGHTS_W, POWER_USE, SOLAR_W, cleanPower, hydrogenGear, kw, laterPower, lineName, modulePower, powerName, whenShort } from './power';
import { ROOM_TEMPLATES } from './roomTemplates';

const DIMS = { cols: 2, rows: 2 };

describe('what a module uses and makes', () => {
  it('an empty one: air and lights by its size, against its own cell', () => {
    expect(modulePower({ cols: 2, rows: 3 }, [], 0)).toEqual({
      uses: [{ name: 'air', count: 1, watts: 6 * AIR_W }, { name: 'lights', count: 1, watts: 6 * LIGHTS_W }],
      makes: [{ name: 'power cell', count: 1, watts: 6 * CELL_W }],
      use: 6 * (AIR_W + LIGHTS_W),
      make: 6 * CELL_W,
    });
  });

  it('each thing adds its own, told together by name with the most first; what takes none is not told of', () => {
    const { uses, use } = modulePower(DIMS, ['slot-machine', 'armchair-left', 'workshop', 'slot-machine', 'smart-tv', 'tv-stand'], 0);
    expect(uses.slice(2)).toEqual([
      { name: 'workshop', count: 1, watts: 5000 }, { name: 'slot machine', count: 2, watts: 600 }, { name: 'TV', count: 2, watts: 600 },
    ]);
    expect(use).toBe(4 * (AIR_W + LIGHTS_W) + 6200);
  });

  it('solar cells add by the square metre', () => {
    expect(modulePower(DIMS, [], 72).makes[1]).toEqual({ name: 'solar panels', count: 1, watts: 72 * SOLAR_W });
  });

  it('a kind only a newer game knows is worth nothing', () => {
    expect(modulePower(DIMS, ['warp-core' as FurnitureKind, 'constructor' as FurnitureKind], 0).use).toBe(modulePower(DIMS, [], 0).use);
  });

  it('every kind of furniture says what it takes, in whole watts', () => {
    expect(Object.keys(POWER_USE).sort()).toEqual(Object.keys(FURNITURE_DEFS).sort());
    for (const watts of Object.values(POWER_USE)) expect(Number.isInteger(watts) && watts >= 0).toBe(true);
  });

  it('the standard room, and every room there is to pick, has enough of its own', () => {
    for (const { id, items } of [{ id: 'home', items: FURNITURE }, ...ROOM_TEMPLATES]) {
      const { use, make } = modulePower(DIMS, items.map(({ kind }) => kind), 0);
      expect(use, id).toBeLessThan(make);
    }
  });
});

describe('what goes on when there is too little', () => {
  it('lights burn low, machines and games stop, and what gets a player out of it goes on', () => {
    for (const kind of ['chandelier', 'lamp-table', 'neon-ring'] as const) expect(whenShort(kind)).toBe('dim');
    for (const kind of ['slot-machine', 'arcade-cabinet', 'computer-desk', 'smart-tv', 'workshop', 'ore-cutter', 'map-table'] as const) {
      expect(whenShort(kind)).toBe('off');
    }
    for (const kind of ['wall-computer', 'charging-dock', 'clone-vat', 'helm-console', 'cashier-atm'] as const) expect(whenShort(kind)).toBe('on');
  });

  it('life support comes first', () => {
    for (const kind of ['electrolysis-machine', 'air-scrubber'] as const) expect(whenShort(kind)).toBe('on');
  });

  it('what takes no power never minds', () => {
    for (const [kind, watts] of Object.entries(POWER_USE)) if (watts === 0) expect(whenShort(kind as FurnitureKind)).toBe('on');
  });
});

describe('the news a module gives of it', () => {
  it('is read back as written', () => {
    expect(cleanPower({ use: 100, make: 200 })).toEqual({ use: 100, make: 200 });
    expect(cleanPower({ use: 100, make: 200, shoreOff: ['east'], more: 1 })).toEqual({ use: 100, make: 200, shoreOff: ['east'] });
  });

  it('takes along what it says of its air, and is not held up by nonsense there', () => {
    const air = { builtIn: 2, oxygen: 4, scrubs: 0, plants: 0, players: 2 };
    expect(cleanPower({ use: 1, make: 1, air, at: 5 })).toEqual({ use: 1, make: 1, air, at: 5 });
    for (const none of [null, 'x', { ...air, players: -1 }]) expect(cleanPower({ use: 1, make: 1, air: none })).toEqual({ use: 1, make: 1 });
  });

  it('takes along what it says of its water likewise', () => {
    const water = { brought: 12, tanks: 80, pools: [{ needs: 30, at: 7 }] };
    expect(cleanPower({ use: 1, make: 1, water })).toEqual({ use: 1, make: 1, water });
    for (const none of [null, 'x', { ...water, brought: -1 }]) expect(cleanPower({ use: 1, make: 1, water: none })).toEqual({ use: 1, make: 1 });
  });

  it('takes along how much CO₂ its tanks hold, if any', () => {
    expect(cleanPower({ use: 1, make: 1, co2Tank: 48_000 })).toEqual({ use: 1, make: 1, co2Tank: 48_000 });
    for (const co2Tank of [0, -1, 1.5, NaN, '5', null]) expect(cleanPower({ use: 1, make: 1, co2Tank })).toEqual({ use: 1, make: 1 });
  });

  it('takes along how much is in its crates, if anything', () => {
    expect(cleanPower({ use: 1, make: 1, crated: 45 })).toEqual({ use: 1, make: 1, crated: 45 });
    for (const crated of [0, -1, 1.5, NaN, '5', null, 1e12]) expect(cleanPower({ use: 1, make: 1, crated })).toEqual({ use: 1, make: 1 });
  });

  it('🧬 takes along how many clone vats it has, if any, and keeps that where a game that knows of none passed the same word on', () => {
    const told = { use: 1, make: 1, vats: 2, at: 5 };
    expect(cleanPower(told)).toEqual(told);
    const { vats: _, ...less } = told;
    for (const [a, b] of [[told, less], [less, told], [told, undefined], [undefined, told]]) expect(laterPower(a, b)).toBe(told);
    // (The later word counts all the same: the vat may be gone.)
    const later = { ...less, at: 6 };
    for (const [a, b] of [[told, later], [later, told]]) expect(laterPower(a, b)).toBe(later);
    const same = { ...told };
    expect(laterPower(told, same)).toBe(told);
    for (const vats of [0, -1, 1.5, NaN, '5', null, 1e12]) expect(cleanPower({ use: 1, make: 1, vats })).toEqual({ use: 1, make: 1 });
  });

  it.each([
    null, 'x', {}, { use: 1 }, { use: -1, make: 1 }, { use: 1.5, make: 1 }, { use: NaN, make: 1 }, { use: 1, make: Infinity }, { use: 1e12, make: 1 },
  ])('%j makes no sense', (v) => {
    expect(cleanPower(v)).toBeUndefined();
  });

  it('keeps no door ids that are none, and no endless list of them', () => {
    expect(cleanPower({ use: 1, make: 1, shoreOff: ['', 3, 'x'.repeat(500), 'e'] })).toEqual({ use: 1, make: 1, shoreOff: ['e'] });
    expect(cleanPower({ use: 1, make: 1, shoreOff: Array.from({ length: 1000 }, (_, i) => `d${i}`) })?.shoreOff).toHaveLength(64);
    expect(cleanPower({ use: 1, make: 1, shoreOff: 'east' })).toEqual({ use: 1, make: 1 });
    expect(cleanPower({ use: 1, make: 1, at: 5 })).toEqual({ use: 1, make: 1, at: 5 });
    for (const at of [-5, NaN, Infinity, 'x']) expect(cleanPower({ use: 1, make: 1, at })).toEqual({ use: 1, make: 1 });
  });
});

describe('🔋 what a module can do with hydrogen', () => {
  it('goes by its fuel cells and its electrolysis machines, and is told of only where it has any', () => {
    expect(hydrogenGear(['slot-machine', 'workshop'])).toEqual({});
    expect(hydrogenGear(['fuel-cell', 'slot-machine', 'fuel-cell'])).toEqual({ fuelCells: 4 * FUEL_CELL_W });
    expect(hydrogenGear(['electrolysis-machine', 'fuel-cell', 'electrolysis-machine'])).toEqual({ fuelCells: 2 * FUEL_CELL_W, split: 4 * SPLIT_W, tank: 4 * TANK_WH });
    // 🗄️ Each by its size: one, two or four slots' worth.
    expect(hydrogenGear(['fuel-cell-small', 'fuel-cell-full', 'electrolysis-small', 'electrolysis-full'])).toEqual({ fuelCells: 5 * FUEL_CELL_W, split: 5 * SPLIT_W, tank: 5 * TANK_WH });
  });

  it('is read back as written, and left out where it makes no sense', () => {
    const news = { use: 1, make: 1, fuelCells: 10_000, split: 4000, tank: 10_000 };
    expect(cleanPower(news)).toEqual(news);
    for (const v of [0, -1, 1.5, NaN, '5', null]) expect(cleanPower({ use: 1, make: 1, fuelCells: v, split: v, tank: v })).toEqual({ use: 1, make: 1 });
  });

  it('neither machine goes off with the lights: they are what helps', () => {
    for (const kind of ['fuel-cell', 'electrolysis-machine'] as const) expect(whenShort(kind)).toBe('on');
  });
});

it('in words', () => {
  expect([0, 300, 12_000, 12_549, 1_234_000].map(kw)).toEqual(['0 kW', '0.3 kW', '12 kW', '12.5 kW', '1,234 kW']);
  expect(powerName('ore-cutter')).toBe('ore cutter');
  expect(powerName('charging-dock')).toBe('charging robot');
  expect(lineName({ name: 'slot machine', count: 4 })).toBe('4 × slot machine');
  expect(lineName({ name: 'helm', count: 1 })).toBe('helm');
});
