// arms.ts tests: what fits in a fox's arms, or on its pallet jack, what that is called, and what
// others wrote, or an older game stored, read with care.

import { describe, expect, it } from 'vitest';
import { ARMS_UNITS, JACK, armsWords, asCarried, asHeld, asMove, cargo, isLiftable, isLight, type Carried, type Held } from './arms';
import type { SomeCargo } from './cargo';
import { CRATE_LIMIT, MOST_CRATED } from './crates';
import { FURNITURE_DEFS } from './furniture';
import type { FurnitureKind } from './furniture';
import { noOre, oreOf } from './ore';

const label = { by: { key: 'ann-key', name: 'Ann' }, at: 3, opens: 'all' as const };
const KINDS = Object.keys(FURNITURE_DEFS) as FurnitureKind[];
const crate = (ore = noOre()): Held => ({ kind: 'cargo-crate', crate: { label, ore } });

const gasCan = (inside: SomeCargo = {}): Held => ({ kind: 'gas-can', crate: { label, ore: { ...noOre(), ...inside } } });

describe('what fits in the arms', () => {
  it('is small pieces that stand on the floor, none of them bigger than a tile', () => {
    const light = KINDS.filter(isLight);
    expect(light).toHaveLength(26);
    for (const kind of light) {
      const { footprint, wallMount, mount } = FURNITURE_DEFS[kind];
      expect([kind, !footprint || (footprint.w <= 1 && footprint.d <= 1), wallMount, mount]).toEqual([kind, true, undefined, undefined]);
    }
    for (const kind of ['sofa-back', 'bunk-bed', 'fuel-tank', 'clone-vat', 'storage-trunk', 'pallet-jack', 'toString', 'constructor']) expect(isLight(kind as FurnitureKind)).toBe(false);
  });

  it('has a name, each of them, and an empty crate says so', () => {
    for (const kind of KINDS.filter(isLight)) expect(armsWords({ kind })).toMatch(/^an? [a-z ]+$/);
    expect([armsWords(crate()), armsWords(crate(oreOf({ ice: 1 })))]).toEqual(['an empty crate', 'a crate']);
    // 🧶 A pile of fabric is none.
    expect(armsWords({ kind: 'cargo-crate', crate: { label: { ...label, pile: true }, ore: oreOf({ rollaaaaaaaaaaaa: 2 }) } })).toBe('a pile of fabric');
    expect(ARMS_UNITS * 2).toBe(CRATE_LIMIT);
  });
});

describe('what a pallet jack can lift', () => {
  const heavy = KINDS.filter((kind) => isLiftable(kind) && !isLight(kind));

  it('is whatever fits in the arms, and what stands on the floor and goes through a door of 2 m', () => {
    expect(heavy).toHaveLength(40);
    expect(KINDS.filter((kind) => isLight(kind) && !isLiftable(kind))).toEqual([]);
    for (const kind of heavy) {
      const { footprint, wallMount, mount } = FURNITURE_DEFS[kind];
      expect([kind, !!footprint && Math.min(footprint.w, footprint.d) <= 2, wallMount, mount === 'exterior-wall']).toEqual([kind, true, undefined, false]);
    }
  });

  it('is nothing that has to stay where it is, and no other jack', () => {
    for (const kind of [JACK, 'storage-trunk', 'bookshelf', 'clone-vat', 'pool-square', 'fireplace', 'slot-machine', 'roulette-table', 'blossom-pot', 'wall-computer', 'toString', 'constructor']) {
      expect([kind, isLiftable(kind as FurnitureKind)]).toEqual([kind, false]);
    }
  });

  it('has a name, each of them', () => {
    for (const kind of heavy) expect(armsWords({ kind })).toMatch(/^an? [a-zA-Z -]+$/);
    // (A jack is nothing that anybody carries.)
    expect(armsWords({ kind: JACK })).toBe('something');
    expect([armsWords(gasCan()), armsWords(gasCan({ hydrogen: 1 }))]).toEqual(['an empty gas can', 'a gas can']);
  });

  it('is what there is to set down, and not the jack itself', () => {
    const sofa: Held = { kind: 'sofa-back' };
    expect([cargo(null), cargo(sofa), cargo({ kind: JACK }), cargo({ kind: JACK, load: sofa })]).toEqual([null, sofa, null, sofa]);
  });
});

describe('what somebody has in their arms, as they wrote it', () => {
  it('is read back as it is', () => {
    for (const held of [{ kind: 'armchair-left' }, { kind: 'parasol', turn: 3 }, crate(oreOf({ iron: 4 })), { ...crate(), turn: 1 }] as Held[]) {
      expect(asHeld(JSON.parse(JSON.stringify(held)))).toEqual(held);
      expect(asCarried({ ...held, id: 'a', room: 'b', more: 1 })).toEqual({ ...held, id: 'a', room: 'b' });
    }
    // 🏬 For how many units in it the room has had its share: whole ones, or none.
    const carried = { ...crate(oreOf({ iron: 4 })), id: 'a', room: 'b' };
    expect([asCarried({ ...carried, settled: 3 }), asCarried({ kind: JACK, id: 'jack', room: 'c', load: { ...carried, settled: 3 } })])
      .toEqual([{ ...carried, settled: 3 }, { kind: JACK, id: 'jack', room: 'c', load: { ...carried, settled: 3 } }]);
    for (const settled of [0, -3, 1.5, '3', null]) expect(asCarried({ ...carried, settled })).toStrictEqual(carried);
  });

  it('is nothing at all if it makes no sense, or can not be carried', () => {
    for (const junk of [null, undefined, 7, 'parasol', {}, { kind: 'sofa-back' }, { kind: 'toString' }, { kind: 'cargo-crate' }, { kind: 'cargo-crate', crate: { ore: {} } }]) expect(asHeld(junk)).toBeNull();
    expect(asHeld({ kind: 'parasol', turn: 7, crate: 5 })).toEqual({ kind: 'parasol' });
    // No more in a crate than anybody could ever get into one, and no less than nothing.
    expect(asHeld({ kind: 'cargo-crate', crate: { label, ore: { iron: MOST_CRATED + 1, ice: 2, silica: -3, copper: 2 * CRATE_LIMIT } } })).toEqual(crate(oreOf({ ice: 2, copper: 2 * CRATE_LIMIT })));
    expect(asHeld({ kind: 'cargo-crate', crate: { label } })).toEqual(crate());
    // (Nobody has a sofa in their arms.)
    expect(asCarried({ kind: 'sofa-back', id: 'a', room: 'b' })).toBeNull();
    for (const [id, room] of [['', 'b'], ['a', ''], ['a', undefined], [4, 'b'], ['x'.repeat(129), 'b']]) expect(asCarried({ kind: 'parasol', id, room })).toBeNull();
  });
});

describe('what somebody has on their pallet jack, as they wrote it', () => {
  const at = { x: 1.5, z: -2, a: 0.7 };

  it('is read back as it is', () => {
    for (const held of [{ kind: JACK }, { kind: JACK, at }, { kind: JACK, load: { kind: 'sofa-back', turn: 1 } }, { kind: JACK, load: crate(oreOf({ iron: 50 })), at }, { kind: JACK, load: gasCan({ hydrogen: 1000 }) }] as Held[]) {
      expect(asHeld(JSON.parse(JSON.stringify(held)))).toEqual(held);
    }
    const jack: Carried = { kind: JACK, id: 'jack', room: 'home', load: { ...crate(oreOf({ ice: 2 })), id: 'a', room: 'b' } as Carried };
    expect(asCarried(JSON.parse(JSON.stringify(jack)))).toEqual(jack);
    // (Where it was in one room says nothing in the next: the pack doesn't keep that.)
    expect(asCarried({ kind: JACK, id: 'jack', room: 'home', at })).toEqual({ kind: JACK, id: 'jack', room: 'home' });
  });

  it('is an empty jack if what is on it makes no sense, or is nothing that it lifts', () => {
    for (const load of [null, 7, 'sofa-back', {}, { kind: 'clone-vat' }, { kind: JACK }, { kind: 'cargo-crate' }, { kind: 'gas-can' }]) {
      expect(asHeld({ kind: JACK, load })).toEqual({ kind: JACK });
      expect(asCarried({ kind: JACK, id: 'jack', room: 'home', load: load && typeof load === 'object' ? { ...load, id: 'a', room: 'b' } : load })).toEqual({ kind: JACK, id: 'jack', room: 'home' });
    }
    for (const lacks of [{ room: 'b' }, { id: 'a' }, { id: '', room: 'b' }, { id: 'a', room: 5 }]) {
      expect(asCarried({ kind: JACK, id: 'jack', room: 'home', load: { kind: 'sofa-back', ...lacks } })).toEqual({ kind: JACK, id: 'jack', room: 'home' });
    }
    for (const lacks of [{ id: 'jack' }, { room: 'home' }]) expect(asCarried({ kind: JACK, ...lacks })).toBeNull();
  });

  it('stands nowhere in particular if where it was makes no sense', () => {
    for (const junk of [null, 'here', {}, { ...at, x: NaN }, { ...at, z: Infinity }, { ...at, a: '1' }, { ...at, x: 1e6 }]) expect(asHeld({ kind: JACK, at: junk })).toEqual({ kind: JACK });
  });
});

describe('a move out of a pack', () => {
  const put = { kind: 'armchair-left', x: 1.5, z: -2, rot: 3 };

  it('is read back as it is', () => {
    for (const move of [{ n: 1, room: 'home', id: 'chair', after: 'bo:4' }, { n: 2, room: 'home', id: 'chair', put }, { n: 3, room: 'home', id: 'crate', put: { ...put, kind: 'cargo-crate', label } }, { n: 4, room: 'home', id: 'sofa', put: { ...put, kind: 'sofa-back' } }, { n: 5, room: 'home', id: 'jack', put: { ...put, kind: JACK } }, { n: 6, room: 'home', id: 'crate', put: { ...put, kind: 'cargo-crate', label, bay: 'rack-1:3' } }, { n: 7, room: 'home', id: 'can', put: { ...put, kind: 'gas-can', label } }]) {
      expect(asMove(JSON.parse(JSON.stringify(move)))).toEqual(move);
    }
  });

  it('came after nobody’s, if that makes no sense', () => {
    const move = { n: 2, room: 'home', id: 'chair' };
    for (const junk of [{ after: 5 }, { after: '' }, { after: null }]) expect(asMove({ ...move, ...junk })).toEqual(move);
  });

  it('🏬 went on the floor if the bay that it says makes no sense', () => {
    const move = { n: 2, room: 'home', id: 'crate', put: { ...put, kind: 'cargo-crate', label } };
    for (const bay of [null, 3, '', 'rack', 'rack:', ':1', 'rack:x', {}]) expect(asMove({ ...move, put: { ...move.put, bay } })).toEqual(move);
  });

  it('is nothing at all if any of it makes no sense', () => {
    const move = { n: 2, room: 'home', id: 'chair', put };
    const wrong = [
      null, 5, { ...move, n: 1.5 }, { ...move, n: '2' }, { ...move, room: '' }, { ...move, id: 7 }, { ...move, put: null }, { ...move, put: 'here' },
      ...[{ kind: 'clone-vat' }, { x: '1' }, { x: NaN }, { z: null }, { z: Infinity }, { rot: 4 }, { rot: undefined }, { kind: 'cargo-crate' }, { kind: 'gas-can' }].map((over) => ({ ...move, put: { ...put, ...over } })),
    ];
    for (const junk of wrong) expect(asMove(junk)).toBeNull();
  });
});
