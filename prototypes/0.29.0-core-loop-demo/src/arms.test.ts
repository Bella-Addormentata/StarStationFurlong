// arms.ts tests: what fits in a fox's arms, what that is called, and what others wrote, or an
// older game stored, read with care.

import { describe, expect, it } from 'vitest';
import { ARMS_UNITS, armsWords, asCarried, asHeld, asMove, isLight, type Held } from './arms';
import { CRATE_LIMIT } from './crates';
import { FURNITURE_DEFS } from './furniture';
import type { FurnitureKind } from './furniture';
import { noOre, oreOf } from './ore';

const label = { by: { key: 'ann-key', name: 'Ann' }, at: 3, opens: 'all' as const };
const KINDS = Object.keys(FURNITURE_DEFS) as FurnitureKind[];
const crate = (ore = noOre()): Held => ({ kind: 'cargo-crate', crate: { label, ore } });

describe('what fits in the arms', () => {
  it('is small pieces that stand on the floor, none of them bigger than a tile', () => {
    const light = KINDS.filter(isLight);
    expect(light).toHaveLength(23);
    for (const kind of light) {
      const { footprint, wallMount, mount } = FURNITURE_DEFS[kind];
      expect([kind, !footprint || (footprint.w <= 1 && footprint.d <= 1), wallMount, mount]).toEqual([kind, true, undefined, undefined]);
    }
    for (const kind of ['sofa-back', 'bunk-bed', 'fuel-tank', 'clone-vat', 'storage-trunk', 'pallet-jack', 'toString', 'constructor']) expect(isLight(kind as FurnitureKind)).toBe(false);
  });

  it('has a name, each of them, and an empty crate says so', () => {
    for (const kind of KINDS.filter(isLight)) expect(armsWords({ kind })).toMatch(/^an? [a-z ]+$/);
    expect([armsWords(crate()), armsWords(crate(oreOf({ ice: 1 })))]).toEqual(['an empty crate', 'a crate']);
    expect(ARMS_UNITS * 2).toBe(CRATE_LIMIT);
  });
});

describe('what somebody has in their arms, as they wrote it', () => {
  it('is read back as it is', () => {
    for (const held of [{ kind: 'armchair-left' }, { kind: 'parasol', turn: 3 }, crate(oreOf({ iron: 4 })), { ...crate(), turn: 1 }] as Held[]) {
      expect(asHeld(JSON.parse(JSON.stringify(held)))).toEqual(held);
      expect(asCarried({ ...held, id: 'a', room: 'b', more: 1 })).toEqual({ ...held, id: 'a', room: 'b' });
    }
  });

  it('is nothing at all if it makes no sense, or can not be carried', () => {
    for (const junk of [null, undefined, 7, 'parasol', {}, { kind: 'sofa-back' }, { kind: 'toString' }, { kind: 'cargo-crate' }, { kind: 'cargo-crate', crate: { ore: {} } }]) expect(asHeld(junk)).toBeNull();
    expect(asHeld({ kind: 'parasol', turn: 7, crate: 5 })).toEqual({ kind: 'parasol' });
    // No more in a crate than it holds, and no kinds that nobody knows how to draw… but kept.
    expect(asHeld({ kind: 'cargo-crate', crate: { label, ore: { iron: CRATE_LIMIT + 1, ice: 2, silica: -3 } } })).toEqual(crate(oreOf({ ice: 2 })));
    expect(asHeld({ kind: 'cargo-crate', crate: { label } })).toEqual(crate());
    for (const [id, room] of [['', 'b'], ['a', ''], ['a', undefined], [4, 'b'], ['x'.repeat(129), 'b']]) expect(asCarried({ kind: 'parasol', id, room })).toBeNull();
  });
});

describe('a move out of a pack', () => {
  const put = { kind: 'armchair-left', x: 1.5, z: -2, rot: 3 };

  it('is read back as it is', () => {
    for (const move of [{ n: 1, room: 'home', id: 'chair', after: 'bo:4', kept: true, again: 2 }, { n: 2, room: 'home', id: 'chair', put }, { n: 3, room: 'home', id: 'crate', put: { ...put, kind: 'cargo-crate', label } }]) {
      expect(asMove(JSON.parse(JSON.stringify(move)))).toEqual(move);
    }
  });

  it('came after nobody’s, and is not there for good, if that makes no sense', () => {
    const move = { n: 2, room: 'home', id: 'chair' };
    for (const junk of [{ after: 5 }, { after: '' }, { after: null }, { kept: 'yes' }, { kept: 1 }, { kept: false }, { again: '2' }, { again: 0.5 }]) expect(asMove({ ...move, ...junk })).toEqual(move);
  });

  it('is nothing at all if any of it makes no sense', () => {
    const move = { n: 2, room: 'home', id: 'chair', put };
    const wrong = [
      null, 5, { ...move, n: 1.5 }, { ...move, n: '2' }, { ...move, room: '' }, { ...move, id: 7 }, { ...move, put: null }, { ...move, put: 'here' },
      ...[{ kind: 'sofa-back' }, { x: '1' }, { x: NaN }, { z: null }, { z: Infinity }, { rot: 4 }, { rot: undefined }, { kind: 'cargo-crate' }].map((over) => ({ ...move, put: { ...put, ...over } })),
    ];
    for (const junk of wrong) expect(asMove(junk)).toBeNull();
  });
});
