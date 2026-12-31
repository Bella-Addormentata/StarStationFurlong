// machining.ts: what is cut out of metal, and what a record of that has to be.

import { describe, expect, it } from 'vitest';
import { GADGETS } from './cargo';
import { FORMED, METAL_MACHINES, NEW_STAGE, PARTS, STOCK, asMetalJob, asMetalStage, asStock, isMetalMachine, isMetalPart, mostOf, partInfo, partsAt, slipOf, stockSaid } from './machining';
import { MILLING, milledText, newBillet } from './milling';
import { TURNING, newBlock, turnedText } from './turning';

describe('the parts', () => {
  it('are each made at one machine, and are goods', () => {
    expect(PARTS.map(({ part, at, of, takes, gives }) => [part, at, of, takes, gives])).toEqual([
      ['nozzle', 'lathe', 'block', 1, 1], ['cylinder', 'lathe', 'block', 1, 1], ['bell', 'lathe', 'block', 3, 1], ['ring', 'lathe', 'block', 1, 1], ['valve', 'mill', 'block', 1, 2],
      ['panel', 'sheet-roller', 'plate', 4, 4], ['squaretube', 'pipe-bender', 'beam', 4, 4], ['roundtube', 'pipe-bender', 'pipe', 4, 4],
    ]);
    expect(METAL_MACHINES.map((machine) => partsAt(machine).length)).toEqual([4, 1, 1, 2]);
    for (const { part } of PARTS) expect(GADGETS.some(({ kind }) => kind === part), part).toBe(true);
    expect([STOCK.map(mostOf), partInfo('bell').name, isMetalPart('valve'), isMetalPart('block'), isMetalMachine('mill'), isMetalMachine('workshop')]).toEqual([[3, 4, 4, 4], 'an engine bell', true, false, true, false]);
  });
  it('of a hull are as many as went into them: nobody gains or loses a plate, a beam or a pipe by it', () => {
    for (const part of FORMED) expect(partInfo(part).gives, part).toBe(partInfo(part).takes);
  });
  it('that are turned have steps at the LATHE, and valves at the MILL', () => {
    expect(Object.keys(TURNING).sort()).toEqual(partsAt('lathe').map(({ part }) => part).sort());
    expect(MILLING.length).toBeGreaterThan(1);
  });
});

describe('metal in the paws', () => {
  it('is told of as older games know it, if they do', () => {
    expect([stockSaid({ kind: 'block', units: 2 }), stockSaid({ kind: 'beam', units: 4 })]).toEqual([2, { kind: 'beam', units: 4 }]);
    for (const stock of [{ kind: 'block', units: 3 }, { kind: 'pipe', units: 1 }] as const) expect(asStock(stockSaid(stock))).toEqual(stock);
    for (const bad of [0, 4, null, 'x', { kind: 'valve', units: 1 }, { kind: 'plate', units: 5 }, { kind: 'plate', units: 0.5 }]) expect(asStock(bad)).toBeNull();
  });
});

describe('a slip of the hand', () => {
  it('goes less far with METALWORK, and with the gauge half as far', () => {
    expect([slipOf(0, new Set()), slipOf(100, new Set()), slipOf(0, new Set(['gauge'])), slipOf(-5, new Set())]).toEqual([1, expect.closeTo(0.1), 0.5, 1]);
    expect(slipOf(50, new Set())).toBeCloseTo(0.55);
  });
});

describe('a record of it', () => {
  const job = { by: { key: 'k', name: 'Ann' }, at: 5, part: 'nozzle', load: 'crate-x' };
  it('is read as it was written, and nothing else is one', () => {
    expect(asMetalJob(job)).toEqual(job);
    for (const bad of [null, 5, {}, { ...job, part: 'motor' }, { ...job, by: null }, { ...job, load: 7 }, { ...job, at: 'x' }]) expect(asMetalJob(bad)).toBeNull();
  });
  it('says how far it is, and a new one if it makes no sense', () => {
    const metal = turnedText(newBlock());
    expect(asMetalStage({ step: 2, metal, pipes: 1 })).toEqual({ step: 2, metal, pipes: 1 });
    expect(asMetalStage({ step: 1, metal: milledText(newBillet()), pipes: 0 }).step).toBe(1);
    for (const bad of [undefined, { step: -1, metal: '', pipes: 0 }, { step: 1, metal: 'x'.repeat(100_000), pipes: 0 }, { step: 1.5, metal: '', pipes: 0 }]) expect(asMetalStage(bad)).toBe(NEW_STAGE);
  });
});
