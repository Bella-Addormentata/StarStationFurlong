// crates.ts tests: what is in a crate, who may open it, and what is read of others' records.

import { describe, expect, it } from 'vitest';
import {
  DRAWERS, MAX_NAMED, asCrateCount, asCrateLabel, berthOf, bunkOf, drawerNoOf, inCrate, isCrate, isDrawer, isLeftBy, isMat, isPiece, isSack, isShare, isSwap, isTrunk, mayOpen, mayTake, moreCount, mostCount, noCount, opened, shareIdOf, toPickFrom, trunkIdOf, isTill, tillIdOf, fareIdOf, isFare,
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

  it('🏬 has a tally for the room’s share where there is any, that goes the same way', () => {
    const [some, more] = [{ ...count({ iron: 4 }), tally: 3 }, { ...count({ iron: 2 }, { ice: 1 }), tally: 5 }];
    expect([mostCount(some, more), mostCount(more, some)]).toEqual(Array(2).fill({ ...count({ iron: 4 }, { ice: 1 }), tally: 5 }));
    expect(moreCount(some, more)).toEqual({ ...count({ iron: 6 }, { ice: 1 }), tally: 8 });
    expect([mostCount(some, noCount()).tally, moreCount(noCount(), some).tally]).toEqual([3, 3]);
    // (Most crates never see a rack, and nothing is written about it then.)
    for (const none of [noCount(), mostCount(noCount(), count({ iron: 1 })), moreCount(noCount(), noCount())]) expect(none).not.toHaveProperty('tally');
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

  it('🚀 takes so many units more out of a company’s, of whatever kind', () => {
    const crate = { label: { ...label(), co: true as const }, ore: { ...oreOf({ iron: 20, ice: 2 }), beam: 9 } };
    expect(mayTake(crate, 'bo-key', noOre(), 5)).toEqual({ ...oreOf({ iron: 5, ice: 2 }), beam: 5 });
    expect(mayTake(crate, 'bo-key', { ...oreOf({ iron: 3, silica: 4 }), beam: 1 }, 5)).toEqual({ ...oreOf({ iron: 8, ice: 2 }), beam: 6 });
    expect(mayTake(crate, 'bo-key', noOre(), Infinity)).toEqual(crate.ore);
    expect(mayTake(crate, 'bo-key', oreOf({ iron: 3 }), 0)).toMatchObject(oreOf({ iron: 3 }));
  });

  it('is said by name, one more or one fewer at a time', () => {
    expect(opened([], bo)).toEqual([bo]);
    expect(opened([bo, ann], { ...bo, name: 'Bo the Second' })).toEqual([ann]);
    expect(opened('all', bo)).toEqual([bo]);
    const many = Array.from({ length: MAX_NAMED }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    expect(opened(many, bo)).toEqual(many); // it is full
    expect(opened(many.slice(1), bo)).toEqual([...many.slice(1), bo]);
    expect(opened(many, many[3])).toHaveLength(MAX_NAMED - 1);
    expect([opened(many, 'nobody'), opened([bo], 'all'), opened('all', 'nobody')]).toEqual([[], 'all', []]);
  });

  it('is picked from those who are here, and then friends, each once', () => {
    const cy = { key: 'cy-key', name: 'Cy' };
    expect(toPickFrom([bo, ann], [cy, { ...bo, name: 'Bobby' }], 'ann-key')).toEqual([bo, cy]);
    expect(toPickFrom([null, 'bo', { key: 7 }], [undefined, cy], 'ann-key')).toEqual([cy]);
    const crowd = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    expect(toPickFrom([bo], crowd, 'ann-key')).toEqual([bo, ...crowd]);
  });
});

it('🧬 is what its owner left as they beamed out, for them alone, for as long as there is anything in it for a pack', () => {
  const left = (over: object = {}) => ({ id: 'crate-1', label: { ...label('all'), left: true as const }, ore: { ...oreOf({ ice: 2 }), beam: 3 }, ...over });
  expect([isLeftBy(left(), 'ann-key'), isLeftBy(left(), 'bo-key')]).toEqual([true, false]);
  for (const over of [{ label: label() }, { ore: { ...noOre(), beam: 3 } }, { id: 'sack-1' }]) expect(isLeftBy(left(over), 'ann-key')).toBe(false);
  expect(asCrateLabel({ ...label(), left: true })).toEqual({ ...label(), left: true });
  for (const junk of [false, 1, 'true', null, undefined]) expect(asCrateLabel({ ...label(), left: junk })).toEqual(label());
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

  it('🚀 is read as a company’s, which names nobody who may open it', () => {
    expect(asCrateLabel({ ...label(), co: true })).toEqual({ ...label(), co: true });
    expect(asCrateLabel({ ...label('all'), co: true })?.opens).toEqual([]);
    expect(asCrateLabel({ ...label([bo]), co: 'yes' })).toEqual(label([bo]));
    const named = { ...label(), by: { key: 'co-id', name: 'x'.repeat(60) } };
    expect([asCrateLabel({ ...named, co: true })?.by.name.length, asCrateLabel(named)?.by.name.length]).toEqual([48, 24]);
  });

  it('📮 is read as where it is sent, and who brought it there, or as neither', () => {
    const to = { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 };
    const going = { ...label(), to };
    expect([asCrateLabel(going), asCrateLabel({ ...going, came: bo }), asCrateLabel({ ...going, came: 'bo' })]).toEqual([going, { ...going, came: bo }, going]);
    // Nobody brought one that goes nowhere.
    for (const junk of [undefined, null, 'moon', {}, { ...to, station: '' }, { ...to, room: 7 }, { ...to, room: 'x'.repeat(129) }, { ...to, at: 'now' }, { ...to, at: Infinity }]) {
      expect(asCrateLabel({ ...label(), to: junk, came: bo })).toEqual(label());
    }
    expect(asCrateLabel({ ...going, to: { ...to, name: ` Moon\n base ${'x'.repeat(500)}`, more: 1 } })?.to).toEqual({ ...to, name: `Moon base ${'x'.repeat(54)}` });
    expect(asCrateLabel({ ...going, to: { ...to, name: 7 } })?.to?.name).toBe('a station');
    expect(asCrateLabel({ ...going, to: { ...to, again: 2 } })?.to).toEqual({ ...to, again: 2 });
    for (const again of [0, -1, 1.5, '3', null, NaN]) expect(asCrateLabel({ ...going, to: { ...to, again } })).toEqual(going);
    // 📋 And whether its owner wants everybody to hear of it, and since when they do.
    for (const on of [true, false]) expect(asCrateLabel({ ...going, to: { ...to, list: { on, at: 7, more: 1 } } })?.to).toEqual({ ...to, list: { on, at: 7 } });
    for (const list of [true, null, 'on', {}, { on: 1, at: 7 }, { on: true }, { on: true, at: '7' }]) expect(asCrateLabel({ ...going, to: { ...to, list } })).toEqual(going);
    // And what it pays, of as much as a crate holds, if anything.
    const pays = (some: unknown, more = {}) => asCrateLabel({ ...going, pays: some, ...more })?.pays;
    expect([pays({ iron: 5 }), pays({ iron: 50, helium: 2 }), pays({ iron: 51, ice: 1 })]).toEqual([oreOf({ iron: 5 }), { ...oreOf({ iron: 50 }), helium: 2 }, oreOf({ ice: 1 })]);
    expect([pays({ iron: 0 }), pays({}), pays(7), pays(null), pays({ iron: '5' }), pays({ iron: 5 }, { to: undefined })]).toEqual(Array(6).fill(undefined));
    expect(asCrateLabel({ ...going, pays: 7 })).not.toHaveProperty('pays');
    // (That is over once somebody has brought it.) And who got what for that, the same way.
    expect(asCrateLabel({ ...going, came: bo, pays: { iron: 5 } })).toEqual({ ...going, came: bo });
    const paid = (some: unknown, more = {}) => asCrateLabel({ ...going, paid: some, ...more });
    const five = { who: bo, ore: oreOf({ iron: 5 }) };
    expect([paid(five), paid(five, { came: bo }), paid({ who: bo, ore: { iron: 5, ice: 51 }, more: 1 })]).toEqual([{ ...going, paid: five }, { ...going, came: bo, paid: five }, { ...going, paid: five }]);
    expect([paid(five, { to: undefined }), ...[7, null, bo, { who: bo }, { ore: five.ore }, { who: 'bo', ore: five.ore }, { who: bo, ore: {} }, { who: bo, ore: 5 }].map((junk) => paid(junk))])
      .toEqual([label(), ...Array(8).fill(going)]);
  });

  it('🛠️ is read as the box of a machine, also of one that only a later version knows, if that fits into a crate', () => {
    const parts = { beam: 4, plate: 2, insulation: 0, copper: 0 };
    const box = { ...label(), holds: { kind: 'time-machine', parts } };
    expect(asCrateLabel({ ...box, holds: { ...box.holds, more: 1 } })).toEqual(box);
    const others = [{ parts }, { kind: '', parts }, { kind: '<b>', parts }, { kind: 'x'.repeat(65), parts }, { kind: 7, parts }, { kind: 'workbench' }, { kind: 'workbench', parts: { ...parts, beam: 49 } }, { kind: 'workbench', parts: { ...parts, beam: -4 } }, { kind: 'workbench', parts: { beam: 0, plate: 0, insulation: 0, copper: 0 } }];
    for (const holds of [...others, null, 7, 'workbench']) expect(asCrateLabel({ ...label(), holds })).toEqual(label());
  });

  it('is read as a count, however high, with a later version’s ore in it', () => {
    expect(asCrateCount(count({ iron: 3_000_000 }, { iron: 2_999_950 }))).toEqual(count({ iron: 3_000_000 }, { iron: 2_999_950 }));
    expect(asCrateCount({ in: { iron: 2, helium: 4 }, out: {} })).toEqual({ in: { ...oreOf({ iron: 2 }), helium: 4 }, out: noOre() });
    for (const junk of [null, 7, {}, { in: {} }, { out: {} }, { in: 4, out: {} }]) expect(asCrateCount(junk)).toBeNull();
    expect(asCrateCount(count({ iron: Number.MAX_SAFE_INTEGER + 1, ice: Number.MAX_SAFE_INTEGER }, {}))).toEqual(count({ ice: Number.MAX_SAFE_INTEGER }, {}));
    expect(asCrateCount({ in: { iron: -1, ice: 1.5, silica: '3' }, out: {} })).toEqual(noCount());
    expect(asCrateCount({ in: {}, out: {}, tally: 7 })).toEqual({ ...noCount(), tally: 7 });
    for (const junk of [0, -7, 1.5, '7', null, NaN, Infinity]) expect(asCrateCount({ in: {}, out: {}, tally: junk })).toStrictEqual(noCount());
  });
});

describe('🗄️ the label of a drawer', () => {
  it('says which drawer of which bunk bed it is', () => {
    const [foot, head] = DRAWERS.map((no) => berthOf('bed:1', no));
    expect([foot, head].map((berth) => [bunkOf(berth), drawerNoOf(berth)])).toEqual([['bed:1', 0], ['bed:1', 1]]);
    const drawer = { ...label(), berth: head };
    expect(asCrateLabel(drawer)).toEqual(drawer);
    for (const berth of ['', 'bed', 'bed:6', ':0', 7, null, ['bed:0'], `${'x'.repeat(129)}:0`]) expect(asCrateLabel({ ...label(), berth })).toEqual(label());
    expect(asCrateLabel({ ...drawer, turn: 3 })).toEqual({ ...drawer, turn: 3 });
    for (const turn of [0, -1, 1.5, '3', null, 1e300, NaN]) expect(asCrateLabel({ ...drawer, turn })).toEqual(drawer);
  });

  it('is told from a crate’s and a sack’s by what it is called', () => {
    const all = ['crate-a', 'sack-a', 'drawer-a', 'trunk-a', 'share-a', 'swap-a', 'mat-a', 'sofa', 'trunk', 'share', 'swap', 'mat'];
    expect([isCrate, isSack, isDrawer, isTrunk, isShare, isSwap, isMat, isPiece].map((is) => all.filter(is)))
      .toEqual([['crate-a'], ['sack-a'], ['drawer-a'], ['trunk-a'], ['share-a'], ['swap-a'], ['mat-a'], ['crate-a', 'sack-a']]);
  });

  it('is what the one in a trunk is called by every game, for each trunk and room another', () => {
    // (Rooms have it down under this for good.)
    expect(trunkIdOf('home', 'storage-trunk')).toBe('trunk-05159122823e92');
    const ids = [['home', 'storage-trunk'], ['home', 'trunk-2'], ['ship', 'storage-trunk'], ['homestorage', '-trunk'], ['', '']].map(([room, piece]) => trunkIdOf(room, piece));
    expect([new Set(ids).size, ids.every((id) => /^trunk-[0-9a-f]{14}$/.test(id))]).toEqual([5, true]);
  });

  it('🏬 is what a room’s share is called by every game, for each room another', () => {
    // (And under this, too.)
    expect(shareIdOf('home')).toBe('share-1447ada3cf9027');
    const ids = ['home', 'ship', ''].map(shareIdOf);
    expect([new Set(ids).size, ids.every((id) => /^share-[0-9a-f]{14}$/.test(id))]).toEqual([3, true]);
  });

  it('🏷️ is what the till of a listing is called by every game, for all revisions of it the same', () => {
    const listing = { seller: 'ann', id: 'one' };
    // (And under this.)
    expect(tillIdOf('home', listing)).toBe('sale-0f8e14597a1e23');
    const ids = [tillIdOf('home', listing), tillIdOf('ship', listing), ...[{ seller: 'bo' }, { id: 'two' }, { seller: 'anno', id: 'ne' }].map((other) => tillIdOf('home', { ...listing, ...other }))];
    expect([new Set(ids).size, ids.every((id) => /^sale-[0-9a-f]{14}$/.test(id) && isTill(id) && !isPiece(id))]).toEqual([5, true]);
    expect(tillIdOf('home', { ...listing, rev: 2 } as typeof listing)).toBe(ids[0]);
  });

  it('🚕 is what the fare of a ride is called by every game, for each offer and ship another', () => {
    // (And under this.)
    const ids = [['ship', 'ben', 'one'], ['bus', 'ben', 'one'], ['ship', 'bo', 'one'], ['ship', 'ben', 'two'], ['ship', 'beno', 'ne']].map(([room, who, lift]) => fareIdOf(room, { who, lift }));
    expect(ids[0]).toBe('fare-0a0c285091f19d');
    expect([new Set(ids).size, ids.every((id) => /^fare-[0-9a-f]{14}$/.test(id) && isFare(id) && !isPiece(id))]).toEqual([5, true]);
  });
});

describe('🚕 the fare of a ride', () => {
  const [ann, ben] = [{ key: 'ann-key', name: 'Ann' }, { key: 'ben-key', name: 'Ben' }];
  const fare = { who: ben, lift: 'lift-1', at: 'mill' };
  const box = (more: object = {}) => ({ by: ann, at: 1, opens: [], fare: { ...fare, ...more } });

  it('is whose it was until they are there, and then the driver\'s', () => {
    for (const [more, whose] of [[{}, 'ann-key'], [{ rode: true }, 'ann-key'], [{ rode: true, there: true }, 'ben-key']] as const) {
      expect(['ann-key', 'ben-key', 'cy-key'].filter((key) => mayOpen(box(more) as never, key))).toEqual([whose]);
    }
  });
  it('is read as others wrote it, or as none', () => {
    for (const more of [{}, { rode: true }, { rode: true, there: true }]) expect(asCrateLabel(box(more))).toEqual(box(more));
    expect(asCrateLabel(box({ rode: 1, there: 'yes', more: 7 }))).toEqual(box());
    const { fare: _, ...none } = box();
    for (const junk of [{ who: null }, { who: { key: '' } }, { lift: 7 }, { lift: '' }, { at: undefined }, { at: 'x'.repeat(129) }]) expect(asCrateLabel(box(junk))).toEqual(none);
    for (const junk of [null, 7, 'ben']) expect(asCrateLabel({ ...none, fare: junk })).toEqual(none);
  });
});
