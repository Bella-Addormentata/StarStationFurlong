// racks.ts tests, for a rack that machines go in: its four slots, which machine goes in from
// which of them up, and what becomes of two that players put in the same one.

import { describe, expect, it } from 'vitest';
import type { FurnitureKind, Rot } from './furniture';
import { BAYS, MACHINE_RACK, RACK, SLOT, asBay, bayOf, bayPlace, fitsFrom, highOf, isRack, placesFrom, placesOf, rackFor, settleBays, sidesOf, slotHigh, tallInRack, waysTo } from './racks';

const [SMALL, MEDIUM, FULL] = ['scrubber-small', 'air-scrubber', 'scrubber-full'] as const;

describe('the slots of a rack for machines', () => {
  it('are for machines only, and a crate goes in the other kind of rack', () => {
    expect([RACK, MACHINE_RACK, 'plant-rack', 'cargo-crate'].map(isRack)).toEqual([true, true, false, false]);
    expect(['cargo-crate', SMALL, MEDIUM, FULL, 'fuel-cell', MACHINE_RACK, 'sofa-back'].map(rackFor)).toEqual([RACK, ...Array(4).fill(MACHINE_RACK), undefined, undefined]);
  });

  it('are taken one by one, two by two, or all of them', () => {
    expect([SMALL, MEDIUM, FULL].map((kind) => [placesOf(kind), BAYS.filter((no) => fitsFrom(no, kind)), placesFrom(0, kind)])).toEqual([[1, [0, 1, 2, 3], [0]], [2, [0, 2], [0, 1]], [4, [0], [0, 1, 2, 3]]]);
    expect([fitsFrom(4, SMALL), fitsFrom(4, FULL)]).toEqual([false, false]);
  });

  it('are one over the other, each with room for what is as high as that, and that on top is over the roof', () => {
    expect(BAYS.map((no) => highOf({ kind: SMALL, bay: bayOf('r', no) }))).toEqual([0.1, 0.6, 1.1, 1.6]);
    for (const kind of [SMALL, MEDIUM, FULL]) expect(tallInRack(kind)).toBeLessThan(placesOf(kind) * SLOT.each);
    expect(slotHigh(4)).toBe(0.1 + 4 * SLOT.each + SLOT.roof);
    expect([highOf({ kind: SMALL }), highOf({ kind: SMALL, bay: 'nonsense' })]).toEqual([0, 0]);
    for (const rot of [0, 1, 2, 3] as const) for (const no of BAYS) expect(bayPlace({ x: 3.5, z: -2.5, rot }, no, SMALL)).toEqual({ x: 3.5, z: -2.5, rot });
  });

  it('are got at from the front, which is where the rack is turned to', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const at = { x: 1, z: 2, rot };
      expect(waysTo(MACHINE_RACK, at)).toEqual([sidesOf(at)[0]]);
      expect(waysTo(RACK, at)).toEqual(sidesOf(at));
    }
    const [front] = waysTo(MACHINE_RACK, { x: 0, z: 0, rot: 0 });
    expect([front.x, front.z < -0.9]).toEqual([0, true]);
  });
});

interface Piece { kind: string; x: number; z: number; rot: Rot; bay?: string }
const rack = (x = 0, z = 0, rot: Rot = 0): Piece => ({ kind: MACHINE_RACK, x, z, rot });
const machine = (kind: FurnitureKind, no?: number, of = 'r'): Piece => ({ kind, x: 9, z: 9, rot: 3, ...(no !== undefined && { bay: bayOf(of, no) }) });
const settled = (all: Record<string, Piece>): Record<string, Piece> => {
  const map = new Map(Object.entries(all));
  settleBays(map);
  return Object.fromEntries(map);
};
const bays = (all: Record<string, Piece>): Record<string, string | undefined> => Object.fromEntries(Object.entries(settled(all)).filter(([, { kind }]) => kind !== MACHINE_RACK).map(([id, { bay }]) => [id, bay]));

describe('which machine has which slots', () => {
  it('goes by the lowest of them, and it stands where the rack does', () => {
    expect(settled({ a: machine(MEDIUM, 2), b: machine(SMALL, 0), r: rack(4, 1, 1) })).toEqual({
      a: { kind: MEDIUM, x: 4, z: 1, rot: 1, bay: 'r:2' }, b: { kind: SMALL, x: 4, z: 1, rot: 1, bay: 'r:0' }, r: rack(4, 1, 1),
    });
  });

  it('is none in a rack for crates, nor is a crate in one of these', () => {
    const all = settled({ a: machine(MEDIUM, 0, 'other'), b: { ...machine('fuel-cell'), kind: 'cargo-crate', bay: 'r:0' }, r: rack(), other: { ...rack(5), kind: RACK } });
    expect([all.a, all.b]).toEqual([machine(MEDIUM), { ...machine(MEDIUM), kind: 'cargo-crate' }]);
  });

  it('is one that is wide enough: whatever is in the way of a bigger one has it go elsewhere', () => {
    // The first by name has it, and the other goes where there is room, or on top.
    expect(bays({ r: rack(), a: machine(SMALL, 1), b: machine(MEDIUM, 0) })).toEqual({ a: 'r:1', b: 'r:2' });
    expect(bays({ r: rack(), a: machine(MEDIUM, 0), b: machine(SMALL, 1) })).toEqual({ a: 'r:0', b: 'r:2' });
    expect(bays({ r: rack(), a: machine(SMALL, 3), b: machine(FULL, 0) })).toEqual({ a: 'r:3', b: 'r:4' });
    // (Of those on top the one that was meant to be lower.)
    expect(bays({ r: rack(), a: machine(FULL, 0), b: machine(SMALL, 3), c: machine(MEDIUM, 2) })).toEqual({ a: 'r:0', b: 'r:6', c: 'r:4' });
    // One that begins where none like it can has another place, too.
    expect(bays({ r: rack(), a: machine(MEDIUM, 1) })).toEqual({ a: 'r:0' });
    expect(bays({ r: rack(), a: machine(FULL, 2), b: machine(SMALL, 997) })).toEqual({ a: 'r:0', b: 'r:4' });
  });

  it('is the same for everybody, comes to the same if it is written down, and no two have the same slot', () => {
    const kinds = [SMALL, MEDIUM, FULL, 'electrolysis-small', 'fuel-cell'] as const;
    let [seed, crowded] = [7, 0];
    const next = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let n = 0; n < 1500; n++) {
      const all: Array<[string, Piece]> = Array.from({ length: 2 + next(4) }, (_, i) => ['abcdef'[i], machine(kinds[next(kinds.length)], next(9))]);
      const told = JSON.stringify(all);
      const once = settled({ r: rack(), ...Object.fromEntries(all) });
      if (JSON.stringify(settled(once)) !== JSON.stringify(once)) expect(settled(once), told).toEqual(once);
      const other = settled({ ...Object.fromEntries([...all].reverse()), r: rack() });
      const taken = new Set<number>();
      let slots = 0;
      for (const [id, { kind }] of all) {
        if (other[id].bay !== once[id].bay) expect(other[id].bay, told).toBe(once[id].bay);
        const { no } = asBay(once[id].bay)!;
        if (no < 4 && !fitsFrom(no, kind)) expect(no, told).toBe('one where it fits');
        for (const one of placesFrom(no, kind)) taken.add(one);
        slots += placesOf(kind);
      }
      if (taken.size !== slots) expect(taken.size, told).toBe(slots);
      if ([...taken].some((no) => no >= 4)) crowded++;
    }
    expect(crowded).toBeGreaterThan(300);
  });
});
