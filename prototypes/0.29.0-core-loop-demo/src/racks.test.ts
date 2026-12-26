// racks.ts tests: the four bays of a rack, where they are however it is turned, and which crate
// has which: the same for everybody, whatever the records say.

import { describe, expect, it } from 'vitest';
import type { Rot } from './furniture';
import { BAYS, RACK, SHELF, asBay, bayHigh, bayLeft, bayOf, bayPlace, highOf, settleBays } from './racks';

const ROTS = [0, 1, 2, 3] as const;

describe('the bays of a rack', () => {
  it('are named by the rack, whatever that is called, and by their number', () => {
    for (const rack of ['rack-a', 'a:3', 'rack 7\nb', 'x'.repeat(128)]) {
      for (const no of [...BAYS, 17]) expect(asBay(bayOf(rack, no))).toEqual({ rack, no });
    }
    for (const junk of [undefined, null, 7, '', ':1', 'rack', 'rack:', 'rack:x', 'rack:-1', 'rack:1.5', 'rack:1000', `${'x'.repeat(129)}:1`, { rack: 'a', no: 1 }, ['rack:1']]) {
      expect(asBay(junk), String(junk)).toBeNull();
    }
  });

  it('are two next to each other, and two over them', () => {
    expect(BAYS.map((no) => [bayLeft(no), bayHigh(no)])).toEqual([[0.5, 0.1], [-0.5, 0.1], [0.5, 1.1], [-0.5, 1.1]]);
    expect(BAYS.map((no) => highOf({ kind: 'cargo-crate', bay: bayOf('rack', no) }))).toEqual(BAYS.map(bayHigh));
    expect([highOf({ kind: 'cargo-crate' }), highOf({ kind: 'cargo-crate', bay: 'nonsense' })]).toEqual([0, 0]);
    // (And whatever is on top of all that goes up from there.)
    expect(bayHigh(4)).toBe(SHELF.low + 2 * SHELF.each);
  });

  it('turn with it: the first is to the left of whoever stands before it', () => {
    // (Before it is −z as it stands at first, and goes round from there with each quarter turn.)
    const before = [[0, -1], [-1, 0], [0, 1], [1, 0]] as const;
    for (const rot of ROTS) {
      const [fx, fz] = before[rot];
      const { x, z, rot: turned } = bayPlace({ x: 3, z: -2, rot }, 0);
      const [dx, dz] = [x - 3, z + 2];
      expect([Math.hypot(dx, dz), dx * fx + dz * fz || 0, turned], `${rot}`).toEqual([0.5, 0, rot]);
      // Who looks from there to the rack, looks along (−fx, −fz), and has this to the left.
      const [lx, lz] = [-fx, -fz];
      const left = [lz, -lx];
      expect(dx * left[0] + dz * left[1], `${rot}`).toBe(0.5);
      const other = bayPlace({ x: 3, z: -2, rot }, 1);
      expect([other.x - 3, other.z + 2], `${rot}`).toEqual([-dx || 0, -dz || 0]);
      expect([bayPlace({ x: 3, z: -2, rot }, 2), bayPlace({ x: 3, z: -2, rot }, 3)]).toEqual([{ x, z, rot }, other]);
    }
  });
});

describe('who has which bay', () => {
  interface Piece { kind: string; x: number; z: number; rot: Rot; bay?: string; more?: string }
  const rack = (x = 0, z = 0, rot: Rot = 0): Piece => ({ kind: RACK, x, z, rot });
  const crate = (bay?: string, x = 9, z = 9): Piece => ({ kind: 'cargo-crate', x, z, rot: 3, ...(bay !== undefined && { bay }) });
  const settled = (all: Record<string, Piece>): Record<string, Piece> => {
    const map = new Map(Object.entries(all));
    settleBays(map);
    return Object.fromEntries(map);
  };

  it('a crate is where its rack is, whatever its own place was', () => {
    const all = { a: { ...crate(bayOf('r', 1)), more: 'kept' }, b: crate(), r: rack(4, 1, 1) };
    expect(settled(all)).toEqual({ a: { kind: 'cargo-crate', x: 4, z: 1.5, rot: 1, bay: 'r:1', more: 'kept' }, b: all.b, r: all.r });
  });

  it('it stands on the floor, where it was, if there is no such rack', () => {
    const all = { a: crate(bayOf('gone', 1), 2, 3), b: crate('nonsense', 4, 5), c: crate(bayOf('sofa', 0), 6, 7), sofa: { ...rack(), kind: 'sofa-back' } };
    const now = settled(all);
    expect(now).toEqual({ ...all, a: crate(undefined, 2, 3), b: crate(undefined, 4, 5), c: crate(undefined, 6, 7) });
    expect(Object.keys(now)).toEqual(Object.keys(all));
    expect('bay' in now.a).toBe(false);
  });

  it('nothing but a crate is in a rack', () => {
    const lamp = { kind: 'casino-orb-lamp', x: 1, z: 1, rot: 0 as const };
    expect(settled({ r: rack(), lamp: { ...lamp, bay: bayOf('r', 0) }, other: { ...rack(5), bay: bayOf('r', 1) }, a: crate(bayOf('other', 0)) })).toEqual({
      r: rack(), lamp, other: rack(5), a: { ...crate(bayOf('other', 0)), x: 5.5, z: 0, rot: 0 },
    });
  });

  it('of two in one bay the same one has it for everybody, and the other is on top until there is room', () => {
    const both = { b: crate(bayOf('r', 0)), a: crate(bayOf('r', 0)), r: rack() };
    const bays = (all: Record<string, Piece>): Array<string | undefined> => [settled(all).a?.bay, settled(all).b?.bay, settled(all).c?.bay];
    expect(bays(both)).toEqual(['r:0', 'r:2', undefined]);
    expect(bays({ r: both.r, a: both.a, b: both.b })).toEqual(['r:0', 'r:2', undefined]);
    // One that is in that bay by right stays there, whatever it is called.
    expect(bays({ ...both, c: crate(bayOf('r', 2)) })).toEqual(['r:0', 'r:4', 'r:2']);
    expect(bays({ r: both.r, b: both.b })).toEqual([undefined, 'r:0', undefined]);
    // On the other side of the rack nothing changes.
    expect(bays({ ...both, c: crate(bayOf('r', 3)) })).toEqual(['r:0', 'r:2', 'r:3']);
  });

  it('comes to the same if it is written down as it came out', () => {
    const all = { a: crate(bayOf('r', 0)), b: crate(bayOf('r', 0)), c: crate(bayOf('r', 0)), d: crate(bayOf('r', 0)), e: crate(bayOf('r', 1)), r: rack(2, 2, 2) };
    const once = settled(all);
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => once[id].bay)).toEqual(['r:0', 'r:2', 'r:4', 'r:6', 'r:1']);
    expect(settled(once)).toEqual(once);
    // A number out of nowhere is one of the four.
    expect(settled({ a: crate(bayOf('r', 7)), r: rack() }).a.bay).toBe('r:1');
    expect(settled({ a: crate(bayOf('r', 998)), r: rack() }).a.bay).toBe('r:0');
  });

  it('comes to the same then whoever they are, and nobody who is in a bay by right goes out of it', () => {
    const [ids, numbers] = [['a', 'b', 'c', 'd'], [0, 1, 2, 4, 6, 9]];
    const bays = (all: Record<string, Piece>): number[] => ids.map((id) => asBay(all[id].bay)!.no);
    let mixed = 0;
    for (let n = 0; n < numbers.length ** ids.length; n++) {
      const nos = ids.map((_, i) => numbers[Math.floor(n / numbers.length ** i) % numbers.length]);
      const once = settled({ r: rack(), ...Object.fromEntries(ids.map((id, i) => [id, crate(bayOf('r', nos[i]))])) });
      expect(settled(once), nos.join(' ')).toEqual(once);
      const now = bays(once);
      const under = (no: number, all: readonly number[]): boolean => no < 4 || Array.from({ length: Math.floor(no / 2) }, (_, i) => no - 2 * (i + 1)).every((one) => all.includes(one));
      // (Nor is anybody moved who has a bay, or stands on top of a full side.)
      if (new Set(nos).size === ids.length && nos.every((no) => under(no, nos))) expect(now, nos.join(' ')).toEqual(nos);
      expect(new Set(now).size, nos.join(' ')).toBe(ids.length);
      for (const [i, no] of nos.entries()) {
        if (no < 4 && nos.indexOf(no) === i) expect(now[i], nos.join(' ')).toBe(no);
        // Whoever is on top has a full side of the rack under it.
        expect(under(now[i], now), nos.join(' ')).toBe(true);
      }
      if (now.includes(4) && new Set(nos).size < ids.length) mixed++;
    }
    expect(mixed).toBeGreaterThan(100);
  });
});
