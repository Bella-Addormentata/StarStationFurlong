// cargo.ts tests: what can lie in a crate has a name each, and a room's building materials come
// out of one as they went in.

import { describe, expect, it } from 'vitest';
import { CARGO, asCargo, cargoList, cargoName, partsIn, unitsOf } from './cargo';
import { MATERIALS, noMaterials } from './moduleBuild';
import { FLUIDS } from './gasCan';
import { ORES, asOreCount, noOre, oreOf, oreTotal } from './ore';

describe('what can lie in a crate', () => {
  it('is every ore, and every building material, each under a name of its own', () => {
    expect(CARGO.map(({ kind }) => kind)).toEqual([...ORES.map(({ kind }) => kind), 'beam', 'plate', 'insulation', 'pipe']);
    expect(CARGO.flatMap(({ part }) => part ?? [])).toEqual(MATERIALS.map(({ kind }) => kind));
    // (Copper is the ore, as it is everywhere else.)
    expect(CARGO.filter(({ one }) => /copper/.test(one)).map(({ kind, part }) => [kind, part])).toEqual([['copper', undefined], ['pipe', 'copper']]);
  });

  it('is called one or many', () => {
    const pipe = CARGO.find(({ kind }) => kind === 'pipe')!;
    expect([cargoName(pipe, 1), cargoName(pipe, 2)]).toEqual(['copper pipe', 'copper pipes']);
    expect(cargoList({ ...oreOf({ iron: 12 }), beam: 8, pipe: 1 })).toBe('12 iron ore, 8 steel beams and 1 copper pipe');
    expect([cargoList(noOre()), cargoList({ ...noOre(), beam: 0 })]).toEqual(['', '']);
    expect([unitsOf({ ...noOre(), beam: 3 }, 'beam'), unitsOf(noOre(), 'beam')]).toEqual([3, 0]);
  });

  it('is all still there as it is read from a record, whoever has some of every kind in one', () => {
    const all = Object.fromEntries([...CARGO, ...FLUIDS].map(({ kind }, i) => [kind, i + 1]));
    expect(asOreCount(all)).toEqual(all);
    // And so is what only a later game knows.
    expect(asOreCount({ ...all, tin: 9 })).toEqual({ ...all, tin: 9 });
  });

  it('is of a room’s building materials what it was before, and no ore', () => {
    const parts = { ...noMaterials(), beam: 3, plate: 1, insulation: 4, copper: 2 };
    const cargo = asCargo(parts);
    expect(cargo).toEqual({ ...noOre(), beam: 3, plate: 1, insulation: 4, pipe: 2 });
    expect([oreTotal(cargo), partsIn(cargo)]).toEqual([10, parts]);
    expect(partsIn(oreOf({ iron: 9, copper: 9 }))).toEqual(noMaterials());
  });
});
