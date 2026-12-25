// crates.ts tests: what is in a crate, who may open it, and what is read of others' records.

import { describe, expect, it } from 'vitest';
import {
  DRAWERS, MAX_NAMED, asCrateCount, asCrateLabel, berthOf, bunkOf, drawerNoOf, inCrate, isCrate, isDrawer, isSack, mayOpen, mayTake, mostCount, named, noCount, toPickFrom,
} from './crates';
import type { CrateLabel } from './crates';
import { noOre, oreOf } from './ore';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const label = (opens: CrateLabel['opens'] = []): CrateLabel => ({ by: ann, at: 1, opens });
const count = (into: Parameters<typeof oreOf>[0], out: Parameters<typeof oreOf>[0] = {}) => ({ in: oreOf(into), out: oreOf(out) });

describe('what is in a crate', () => {
  it('is all that went in less all that came out, whoever it was', () => {
    expect(inCrate([])).toEqual({ ore: noOre(), owes: noOre() });
    expect(inCrate([count({ iron: 10, ice: 3 }), count({ iron: 5 }, { iron: 12 }), count({}, { ice: 1 })])).toEqual({ ore: oreOf({ iron: 3, ice: 2 }), owes: noOre() });
  });

  it('is nothing of a kind that two took out at once, and the next that goes in makes up for it', () => {
    const both = [count({ iron: 4, ice: 1 }), count({}, { iron: 4 }), count({}, { iron: 4 })];
    expect(inCrate(both)).toEqual({ ore: oreOf({ ice: 1 }), owes: oreOf({ iron: 4 }) });
    expect(inCrate([...both, count({ iron: 6 })])).toEqual({ ore: oreOf({ iron: 2, ice: 1 }), owes: noOre() });
  });

  it('is counted by the higher of two counts of one pack', () => {
    expect(mostCount(count({ iron: 4 }, { ice: 2 }), count({ iron: 2, silica: 1 }, { ice: 3 }))).toEqual(count({ iron: 4, silica: 1 }, { ice: 3 }));
    expect(mostCount(noCount(), count({ iron: 1 }))).toEqual(count({ iron: 1 }));
  });
});

describe('who may open a crate', () => {
  it('is whoever put it down, alone, unless they let others', () => {
    expect([mayOpen(label(), 'ann-key'), mayOpen(label(), 'bo-key')]).toEqual([true, false]);
    expect([mayOpen(label([bo]), 'bo-key'), mayOpen(label([bo]), 'cy-key')]).toEqual([true, false]);
    expect(mayOpen(label('all'), 'cy-key')).toBe(true);
  });

  it('can take all of it; anybody else what they have just put in, as far as it is still there', () => {
    const ore = oreOf({ iron: 10, ice: 2 });
    expect(mayTake({ label: label(), ore }, 'ann-key', noOre())).toEqual(ore);
    expect(mayTake({ label: label(), ore }, 'bo-key', oreOf({ iron: 4, ice: 5 }))).toEqual(oreOf({ iron: 4, ice: 2 }));
    expect(mayTake({ label: label(), ore }, 'bo-key', noOre())).toEqual(noOre());
    expect(mayTake({ label: label([bo]), ore }, 'bo-key', noOre())).toEqual(ore);
  });

  it('is said by name, one more or one fewer at a time', () => {
    expect(named([], bo)).toEqual([bo]);
    expect(named([bo, ann], { ...bo, name: 'Bo the Second' })).toEqual([ann]);
    expect(named('all', bo)).toEqual([bo]);
    const many = Array.from({ length: MAX_NAMED }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    expect(named(many, bo)).toEqual(many); // it is full
    expect(named(many.slice(1), bo)).toEqual([...many.slice(1), bo]);
    expect(named(many, many[3])).toHaveLength(MAX_NAMED - 1);
  });

  it('is picked from those who are here, and then friends, each once', () => {
    const cy = { key: 'cy-key', name: 'Cy' };
    expect(toPickFrom([bo, ann], [cy, { ...bo, name: 'Bobby' }], 'ann-key')).toEqual([bo, cy]);
    expect(toPickFrom([null, 'bo', { key: 7 }], [undefined, cy], 'ann-key')).toEqual([cy]);
    const crowd = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    expect(toPickFrom([bo], crowd, 'ann-key')).toEqual([bo, ...crowd]);
  });
});

describe('what others wrote', () => {
  it('is read as a label', () => {
    expect(asCrateLabel(label('all'))).toEqual(label('all'));
    expect(asCrateLabel(label([bo]))).toEqual(label([bo]));
    // Who may open it is for its owner alone where that makes no sense.
    for (const opens of [undefined, 'me', {}, 7]) expect(asCrateLabel({ ...label(), opens })).toEqual(label());
    expect(asCrateLabel({ ...label(), opens: [bo, null, { key: '' }, { key: 'x y', name: 'X' }, { key: 'cy-key' }] })?.opens)
      .toEqual([bo, { key: 'cy-key', name: 'Somebody' }]);
    expect(asCrateLabel({ ...label(), by: { key: 'ann-key', name: ` An\nn\u202e ${'x'.repeat(500)}` } })?.by.name).toBe(`An n ${'x'.repeat(19)}`);
    for (const junk of [null, 5, 'crate', {}, { ...label(), by: 'ann' }, { ...label(), at: 'now' }, { ...label(), at: NaN }]) expect(asCrateLabel(junk)).toBeNull();
    const crowd = Array.from({ length: 200 }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    expect(asCrateLabel({ ...label(), opens: crowd })?.opens).toHaveLength(MAX_NAMED);
  });

  it('is read as a count, however high, with a later version’s ore in it', () => {
    expect(asCrateCount(count({ iron: 3_000_000 }, { iron: 2_999_950 }))).toEqual(count({ iron: 3_000_000 }, { iron: 2_999_950 }));
    expect(asCrateCount({ in: { iron: 2, helium: 4 }, out: {} })).toEqual({ in: { ...oreOf({ iron: 2 }), helium: 4 }, out: noOre() });
    for (const junk of [null, 7, {}, { in: {} }, { out: {} }, { in: 4, out: {} }]) expect(asCrateCount(junk)).toBeNull();
    expect(asCrateCount(count({ iron: Number.MAX_SAFE_INTEGER + 1, ice: Number.MAX_SAFE_INTEGER }, {}))).toEqual(count({ ice: Number.MAX_SAFE_INTEGER }, {}));
    expect(asCrateCount({ in: { iron: -1, ice: 1.5, silica: '3' }, out: {} })).toEqual(noCount());
  });
});

describe('🗄️ the label of a drawer', () => {
  it('says which drawer of which bunk bed it is, and what its owner heard of', () => {
    const [foot, head] = DRAWERS.map((no) => berthOf('bed:1', no));
    expect([foot, head].map((berth) => [bunkOf(berth), drawerNoOf(berth)])).toEqual([['bed:1', 0], ['bed:1', 1]]);
    const drawer = { ...label(), berth: head, seen: { 'bo-key': oreOf({ iron: 70 }), 'cy-key': noOre() } };
    expect(asCrateLabel(drawer)).toEqual(drawer);
    for (const berth of ['', 'bed', 'bed:2', ':0', 7, null, ['bed:0'], `${'x'.repeat(129)}:0`]) expect(asCrateLabel({ ...label(), berth })).toEqual(label());
    for (const seen of [7, 'all', null]) expect(asCrateLabel({ ...label(), seen })).toEqual(label());
    expect(asCrateLabel({ ...label(), seen: { ann: { iron: 2 }, bo: 7, cy: { iron: -1 } } })?.seen).toEqual({ ann: oreOf({ iron: 2 }), cy: noOre() });
  });

  it('is told from a crate’s and a sack’s by what it is called', () => {
    const all = ['crate-a', 'sack-a', 'drawer-a', 'sofa'];
    expect([isCrate, isSack, isDrawer].map((is) => all.filter(is))).toEqual([['crate-a'], ['sack-a'], ['drawer-a']]);
  });
});
