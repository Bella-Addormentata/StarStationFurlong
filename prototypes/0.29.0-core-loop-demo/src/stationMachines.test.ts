// stationMachines.ts tests: three machines in three sizes, and what each does by the slots of a
// rack that it takes.

import { describe, expect, it } from 'vitest';
import { airNews } from './air';
import { FURNITURE_DEFS } from './furniture';
import type { FurnitureKind } from './furniture';
import { hydrogenGear, POWER_USE, powerName, whenShort } from './power';
import { JOBS, PLAYERS_A_SLOT, SIZES, machineFor, machineName, machineOf, slotsFor } from './stationMachines';

const ALL = JOBS.flatMap((job) => SIZES.map((size) => machineFor(job, size)));

describe('the station’s machines', () => {
  it('are of three sizes for each job, and take one slot, two, or all four', () => {
    expect(ALL.map(({ kind, slots }) => [kind, slots])).toEqual([
      ['electrolysis-small', 1], ['electrolysis-machine', 2], ['electrolysis-full', 4],
      ['scrubber-small', 1], ['air-scrubber', 2], ['scrubber-full', 4],
      ['fuel-cell-small', 1], ['fuel-cell', 2], ['fuel-cell-full', 4],
    ]);
    for (const machine of ALL) {
      expect(machineOf(machine.kind)).toEqual(machine);
      expect(FURNITURE_DEFS[machine.kind], machine.kind).toBeDefined();
    }
    for (const kind of ['machine-rack', 'cargo-crate', 'plant-rack', 'toString', '']) expect(machineOf(kind), kind).toBeUndefined();
  });

  it('are called what they were before there were three sizes, if they are the medium ones', () => {
    expect(ALL.map(machineName)).toEqual([
      'small electrolysis machine', 'electrolysis machine', 'full-size electrolysis machine',
      'small air scrubber', 'air scrubber', 'full-size air scrubber',
      'small fuel cell', 'fuel cell', 'full-size fuel cell',
    ]);
    for (const machine of ALL) expect(powerName(machine.kind)).toBe(machineName(machine));
  });

  it('do as much as they take slots: a rack of small ones comes to the same as a full one', () => {
    const both = (...kinds: FurnitureKind[]) => [airNews({ cols: 2, rows: 2 }, kinds, 0, 1), hydrogenGear(kinds), kinds.reduce((sum, kind) => sum + POWER_USE[kind], 0)];
    for (const job of JOBS) {
      const [small, medium, full] = SIZES.map((size) => machineFor(job, size).kind);
      const four = both(full);
      expect(both(small, small, small, small), job).toEqual(four);
      expect(both(medium, medium), job).toEqual(four);
      expect(both(small, medium, small), job).toEqual(four);
      expect([small, medium, full].map(whenShort), job).toEqual(['on', 'on', 'on']);
    }
    // The medium ones do what they always did: air for four players.
    expect(airNews({ cols: 2, rows: 2 }, ['electrolysis-machine', 'air-scrubber'], 0, 1)).toMatchObject({ oxygen: 4, scrubs: 4 });
    expect([slotsFor('oxygen', ['electrolysis-full', 'air-scrubber', 'electrolysis-small', 'cargo-crate']), PLAYERS_A_SLOT]).toEqual([5, 2]);
  });
});
