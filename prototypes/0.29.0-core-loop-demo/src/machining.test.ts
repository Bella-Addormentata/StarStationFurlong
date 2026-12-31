// machining.ts: what is cut out of metal, and what a record of that has to be.

import { describe, expect, it } from 'vitest';
import { GADGETS } from './cargo';
import { METAL_MACHINES, MOST_BLOCKS, NEW_STAGE, PARTS, asMetalJob, asMetalStage, isMetalMachine, isMetalPart, partInfo, partsAt, slipOf } from './machining';
import { MILLING, milledText, newBillet } from './milling';
import { TURNING, newBlock, turnedText } from './turning';

describe('the parts', () => {
  it('are each made at one machine, and are goods', () => {
    expect(PARTS.map(({ part, at, blocks, gives }) => [part, at, blocks, gives])).toEqual([['nozzle', 'lathe', 1, 1], ['cylinder', 'lathe', 1, 1], ['bell', 'lathe', 3, 1], ['ring', 'lathe', 1, 1], ['valve', 'mill', 1, 2]]);
    expect(METAL_MACHINES.map((machine) => partsAt(machine).length)).toEqual([4, 1]);
    for (const { part } of PARTS) expect(GADGETS.some(({ kind }) => kind === part), part).toBe(true);
    expect([MOST_BLOCKS, partInfo('bell').name, isMetalPart('valve'), isMetalPart('block'), isMetalMachine('mill'), isMetalMachine('workshop')]).toEqual([3, 'an engine bell', true, false, true, false]);
  });
  it('that are turned have steps at the LATHE, and valves at the MILL', () => {
    expect(Object.keys(TURNING).sort()).toEqual(partsAt('lathe').map(({ part }) => part).sort());
    expect(MILLING.length).toBeGreaterThan(1);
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
