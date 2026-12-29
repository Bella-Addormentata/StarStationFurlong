// orePack.ts tests: its limit, taking all or nothing, what was made of its ore,
// and what storage may hold.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cargo } from './cargo';
import { noCount, type CrateCount, type CrateLabel } from './crates';
import { noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { noOre, oreOf, oreTotal } from './ore';
import type { Carried } from './arms';
import type { Round } from './swaps';
import { type Leg, PACK_LIMIT, cratedAll, drawIce, drawnFor, exchange, fetchLeft, forgetLeft, forgetMoves, fuelFor, holdJack, inArms, keepPack, leaveArms, madeFor, meltedFor, moveCrated, movePiece, movesMade, noteOver, packRoom, readPack, spendIce, spendOre, splitFor, splitWater, stowFrom, stowOre, subscribePack, tookAll, waiting, waysOver, withPack } from './orePack';

const store = new Map<string, string>();
let full = false;
const KEY = 'ssf-ore-pack';
const beams = (beam: number): Materials => ({ ...noMaterials(), beam });
/** Its count of so many crates that it was at. */
const wasAt = (many: number) => Object.fromEntries(Array.from({ length: many }, (_, i) => [
  `crate-${i}`, { in: { iron: 1 }, out: { iron: 1 }, room: 'home', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] } },
]));

beforeEach(() => {
  store.clear();
  full = false;
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
});

describe('the ore pack', () => {
  it('starts empty and takes units up to its limit, any mix', () => {
    expect(readPack()).toEqual(noOre());
    for (let i = 0; i < PACK_LIMIT; i++) expect(stowOre(i % 3 === 0 ? 'silica' : 'iron')).toBe(true);
    expect(packRoom()).toBe(0);
    expect(stowOre('iron')).toBe(false);
    expect(readPack()).toEqual(oreOf({ iron: 33, silica: 17 }));
  });

  it('gives out all that is asked for or nothing', () => {
    store.set(KEY, JSON.stringify({ iron: 5, silica: 2 }));
    expect(spendOre(oreOf({ iron: 4, silica: 3 }), beams(2), 'home')).toBe(false);
    expect(readPack()).toEqual(oreOf({ iron: 5, silica: 2 }));
    expect(madeFor('home')).toBeNull();
    expect(spendOre(oreOf({ iron: 4, silica: 2 }), beams(2), 'home')).toBe(true);
    expect(readPack()).toEqual(oreOf({ iron: 1 }));
  });

  it('keeps count of what was made of its ore, by room, under one name', () => {
    store.set(KEY, JSON.stringify({ iron: 20, silica: 0 }));
    spendOre(oreOf({ iron: 4 }), beams(2), 'home');
    spendOre(oreOf({ iron: 2 }), beams(1), 'annex');
    stowOre('silica');
    spendOre(oreOf({ iron: 6 }), beams(3), 'home');
    spendOre(oreOf({ iron: 2 }), beams(1), ''); // for no room that lasts
    const home = madeFor('home')!;
    expect(home).toEqual({ pack: expect.stringMatching(/^\w{1,16}$/), all: beams(5) });
    expect(madeFor('annex')).toEqual({ pack: home.pack, all: beams(1) });
    expect(madeFor('')).toBeNull();
    expect(madeFor('elsewhere')).toBeNull();
    expect(madeFor('__proto__')).toBeNull();
    expect(readPack()).toEqual(oreOf({ iron: 6, silica: 1 }));
  });

  it('reads whatever is stored as whole units that fit', () => {
    const read = (stored: string) => {
      store.set(KEY, stored);
      return readPack();
    };
    expect(read('{"iron":7.9,"silica":-3}')).toEqual(oreOf({ iron: 7 }));
    expect(read('{"iron":1e9,"silica":4}')).toEqual(oreOf({ iron: PACK_LIMIT }));
    expect(read('{"iron":"lots"}')).toEqual(noOre());
    expect(read('not json')).toEqual(noOre());
    expect(read('null')).toEqual(noOre());
  });

  it('keeps an ore it does not know, for the version of the game that does', () => {
    const tin = { tin: 7 };
    store.set(KEY, JSON.stringify({ ...tin, iron: 40, id: 'a1' }));
    expect([packRoom(), stowOre('iron'), stowFrom('h1', oreOf({ copper: 1 }), noOre)]).toEqual([3, true, oreOf({ copper: 1 })]);
    expect(spendOre(oreOf({ iron: 40 }), beams(20), 'home')).toBe(true);
    expect(readPack()).toEqual({ ...oreOf({ iron: 1, copper: 1 }), ...tin });
    // It never makes more of it than fits, nor of what is no count of ore.
    store.set(KEY, JSON.stringify({ iron: 45, tin: 60, lead: 'lots', Zinc: 2, nickel: 1.5 }));
    expect(readPack()).toEqual({ ...oreOf({ iron: 45 }), tin: 5 });
  });

  it('counts nothing as made that is no count, or that has no name to it', () => {
    const made = { home: beams(3), annex: { beam: -1 }, barn: 'lots' };
    store.set(KEY, JSON.stringify({ iron: 1, silica: 0, id: 'a1', made }));
    expect(madeFor('home')).toEqual({ pack: 'a1', all: beams(3) });
    expect([madeFor('annex'), madeFor('barn')]).toEqual([null, null]);
    for (const id of [undefined, 7, '', 'a:b']) {
      store.set(KEY, JSON.stringify({ iron: 1, silica: 0, id, made }));
      expect(madeFor('home')).toBeNull();
      expect(readPack()).toEqual(oreOf({ iron: 1 }));
    }
  });

  it('takes in all of what comes out of a hopper or nothing, and keeps count of it', () => {
    store.set(KEY, JSON.stringify({ iron: 20, silica: 0, id: 'a1' }));
    const nothing = () => noOre();
    expect(stowFrom('h1', oreOf({ iron: 31 }), nothing)).toBeNull();
    expect(tookAll()).toEqual({ pack: 'a1', took: new Map() });
    expect(stowFrom('h1', oreOf({ iron: 10, silica: 2 }), nothing)).toEqual(oreOf({ iron: 10, silica: 2 }));
    expect(stowFrom('h2', oreOf({ silica: 5 }), nothing)).toEqual(oreOf({ silica: 5 }));
    expect(stowFrom('h1', oreOf({ iron: 3 }), nothing)).toEqual(oreOf({ iron: 13, silica: 2 }));
    expect(readPack()).toEqual(oreOf({ iron: 33, silica: 7 }));
    expect(spendOre(oreOf({ iron: 33, silica: 7 }), beams(1), 'home')).toBe(true);
    expect([...tookAll().took.keys()]).toEqual(['h2', 'h1']); // the last one last
    full = true;
    expect(stowFrom('h1', oreOf({ iron: 1 }), nothing)).toBeNull();
    expect(readPack()).toEqual(noOre());
  });

  it('🏷️ exchanges what is in several crates at once: all of it, or nothing', () => {
    const start = JSON.stringify({ iron: 0, copper: 6, ice: 40, id: 'a1' });
    store.set(KEY, start);
    const leg = (id: string, way: 'in' | 'out', what: Partial<Cargo>): Leg => ({ id, label: { by: { key: 'bo', name: 'Bo' }, at: 1, opens: [] }, way, what: { ...noOre(), ...what }, known: () => noCount() });
    const goods = [leg('crate-1', 'out', { iron: 5 }), leg('crate-2', 'out', { iron: 1 })];
    expect(exchange([...goods, leg('sale-1', 'in', { copper: 7 })], 'home')).toBeNull();
    expect(exchange([leg('crate-1', 'out', { iron: 11 }), leg('sale-1', 'in', { copper: 6 })], 'home')).toBeNull();
    // (Building materials are never in a pack: as much goes in as comes out.)
    expect(exchange([leg('crate-1', 'out', { beam: 2 }), leg('crate-3', 'in', { beam: 1 })], 'home')).toBeNull();
    expect(exchange([leg('crate-3', 'in', { beam: 1 })], 'home')).toBeNull();
    // (🛢️ Nor is what goes into tanks.)
    for (const some of [0, 100, 201]) expect(exchange([leg('can-1', 'out', { oxygen: 200 }), leg('can-2', 'in', { oxygen: some })], 'home'), `${some}`).toBeNull();
    full = true;
    expect(exchange([...goods, leg('sale-1', 'in', { copper: 6 })], 'home')).toBeNull();
    full = false;
    expect(store.get(KEY)).toBe(start);
    const done = exchange([...goods, leg('crate-4', 'out', { beam: 2 }), leg('crate-3', 'in', { beam: 2 }), leg('sale-1', 'in', { copper: 6 })], 'home');
    expect(done?.all.map(({ id, all }) => [id, all.in.iron + all.in.copper + (all.in.beam ?? 0), all.out.iron + (all.out.beam ?? 0)])).toEqual([['crate-1', 0, 5], ['crate-2', 0, 1], ['crate-4', 0, 2], ['crate-3', 2, 0], ['sale-1', 6, 0]]);
    expect([done?.pack, readPack(), [...cratedAll().crates.keys()].sort()]).toEqual(['a1', oreOf({ iron: 6, ice: 40 }), ['crate-1', 'crate-2', 'crate-3', 'crate-4', 'sale-1']]);
    // It goes on from what it did at each of them before.
    const again = exchange([leg('crate-1', 'out', { iron: 4 }), leg('sale-1', 'in', { ice: 4 })], 'home');
    expect(again?.all.map(({ all }) => [all.out.iron, all.in.copper, all.in.ice])).toEqual([[9, 0, 0], [0, 6, 4]]);
  });

  it("goes on from the room's word when that says more than its own", () => {
    store.set(KEY, JSON.stringify({ iron: 0, silica: 0, id: 'a1' }));
    const asked = vi.fn(() => oreOf({ iron: 40 }));
    expect(stowFrom('h1', oreOf({ iron: 5, silica: 5 }), asked)).toEqual(oreOf({ iron: 45, silica: 5 }));
    expect(asked).toHaveBeenCalledWith('a1');
    expect(stowFrom('h1', oreOf({ iron: 5 }), asked)).toEqual(oreOf({ iron: 50, silica: 5 }));
  });

  it('remembers the hoppers it took from last, of all the ships anyone has, and no end of them', () => {
    const before = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => [`h${i}`, oreOf({ iron: i })]));
    store.set(KEY, JSON.stringify({ iron: 0, silica: 0, id: 'a1', took: before }));
    for (const hopper of ['h0', 'new']) stowFrom(hopper, oreOf({ iron: 1 }), noOre);
    const { took } = tookAll();
    expect([took.size, took.get('h0')?.iron, took.has('h1'), took.get('h2')?.iron, took.get('new')?.iron]).toEqual([1024, 1, false, 2, 1]);
  });

  it('gives out ice, as much as is asked for or none, and keeps count of what melted in which room', () => {
    store.set(KEY, JSON.stringify({ iron: 2, ice: 20, id: 'a1', melted: { annex: 6, barn: 'lots' } }));
    const known = vi.fn(() => 0);
    expect(spendIce(21, 'home', known)).toBeNull();
    expect(meltedFor('home')).toBeNull();
    expect(spendIce(5, 'home', known)).toEqual({ pack: 'a1', all: 5 });
    expect(spendIce(5, 'home', known)).toEqual({ pack: 'a1', all: 10 });
    expect(spendIce(1, 'annex', known)).toEqual({ pack: 'a1', all: 7 });
    // The room knows of more than the pack does.
    expect(spendIce(1, 'barn', () => 30)).toEqual({ pack: 'a1', all: 31 });
    // In no room that lasts there is nothing to keep count of.
    expect(spendIce(1, '', known)).toEqual({ pack: 'a1', all: 1 });
    expect([meltedFor(''), meltedFor('home'), meltedFor('annex')]).toEqual([null, { pack: 'a1', all: 10 }, { pack: 'a1', all: 7 }]);
    expect(readPack()).toEqual(oreOf({ iron: 2, ice: 7 }));
    // And what else is done with the pack leaves the count alone.
    spendOre(oreOf({ iron: 2 }), beams(1), 'home');
    expect(meltedFor('home')).toEqual({ pack: 'a1', all: 10 });
    full = true;
    expect(spendIce(1, 'home', known)).toBeNull();
    expect(readPack().ice).toBe(7);
  });

  it('counts the fuel that was made of its ice by room too, apart from what melted', () => {
    store.set(KEY, JSON.stringify({ ice: 20, id: 'a1', melted: { home: 3 }, fuel: { home: 40, barn: 0.5 } }));
    const known = vi.fn(() => 0);
    expect(spendIce(5, 'home', known, 20)).toEqual({ pack: 'a1', all: 140 });
    expect(spendIce(1, 'barn', () => 60, 20)).toEqual({ pack: 'a1', all: 80 });
    expect(spendIce(2, 'home', known)).toEqual({ pack: 'a1', all: 5 });
    expect(spendIce(13, 'home', known, 20)).toBeNull();
    expect([fuelFor('home'), fuelFor('barn'), fuelFor('annex')]).toEqual([{ pack: 'a1', all: 140 }, { pack: 'a1', all: 80 }, null]);
    expect([meltedFor('home'), meltedFor('barn')]).toEqual([{ pack: 'a1', all: 5 }, null]);
    expect(readPack().ice).toBe(12);
  });

  it('takes ice back out of the water, all of it or nothing, and keeps count of that by room, for good', () => {
    const hoppers = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => [`h${i}`, oreOf({ iron: 1 })]));
    store.set(KEY, JSON.stringify({ iron: 2, ice: 20, id: 'a1', took: hoppers, melted: { home: 30 }, drawn: { annex: 1_000_000, barn: 'lots' } }));
    const known = vi.fn(() => 0);
    expect(drawIce(29, 'home', known)).toBeNull();
    expect(drawnFor('home')).toBeNull();
    expect(drawIce(5, 'home', known)).toEqual({ pack: 'a1', all: 5 });
    expect(known).toHaveBeenCalledWith('a1');
    expect(drawIce(5, 'home', known)).toEqual({ pack: 'a1', all: 10 });
    expect(drawIce(5, 'annex', known)).toEqual({ pack: 'a1', all: 1_000_005 });
    // The room knows of more than the pack does.
    expect(drawIce(1, 'barn', () => 30)).toEqual({ pack: 'a1', all: 31 });
    // It is no hopper, so none is forgotten for it, and it for none.
    expect(tookAll().took.size).toBe(1024);
    stowFrom('new', oreOf({ iron: 1 }), noOre);
    expect(['home', 'annex', 'barn', 'shed'].map((room) => drawnFor(room)?.all)).toEqual([10, 1_000_005, 31, undefined]);
    expect([meltedFor('home')?.all, readPack()]).toEqual([30, oreOf({ iron: 3, ice: 36 })]);
    full = true;
    expect(drawIce(1, 'home', known)).toBeNull();
    expect([readPack().ice, drawnFor('home')?.all]).toEqual([36, 10]);
  });

  it('counts the water that its player made fuel of by room as well, and gives out nothing for it', () => {
    store.set(KEY, JSON.stringify({ ice: 20, id: 'a1', split: { home: { ice: 2, fuel: 40 }, barn: { ice: 3 }, shed: { ice: 0, fuel: 20 }, attic: null, loft: 5 } }));
    const known = vi.fn(() => ({ ice: 0, fuel: 0 }));
    expect(splitWater(5, 'home', known, 20)).toEqual({ pack: 'a1', all: { ice: 7, fuel: 140 } });
    expect(known).toHaveBeenCalledWith('a1');
    // The room knows of more than the pack does.
    expect(splitWater(1, 'barn', () => ({ ice: 4, fuel: 80 }), 20)).toEqual({ pack: 'a1', all: { ice: 5, fuel: 100 } });
    expect(splitWater(1, '', known, 20)).toEqual({ pack: 'a1', all: { ice: 1, fuel: 20 } });
    expect(readPack().ice).toBe(20);
    spendIce(20, 'home', () => 0);
    expect(['', 'home', 'barn', 'shed', 'attic', 'loft', 'annex'].map(splitFor))
      .toEqual([null, { pack: 'a1', all: { ice: 7, fuel: 140 } }, { pack: 'a1', all: { ice: 5, fuel: 100 } }, null, null, null, null]);
    full = true;
    expect(splitWater(1, 'home', known, 20)).toBeNull();
  });

  it('puts all of it into a crate or nothing, takes it out likewise, and keeps count of both', () => {
    store.set(KEY, JSON.stringify({ iron: 30, id: 'p' }));
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const move = (way: 'in' | 'out', iron: number, known = none) => moveCrated({ id: 'crate-a', label }, 'home', way, oreOf({ iron }), known);
    expect(move('in', 31)).toBeNull();
    expect(move('in', 12)).toEqual({ pack: 'p', all: { in: oreOf({ iron: 12 }), out: noOre() }, gave: [] });
    expect(move('out', 5)?.all).toEqual({ in: oreOf({ iron: 12 }), out: oreOf({ iron: 5 }) });
    expect(readPack().iron).toBe(23);
    expect(move('out', PACK_LIMIT - 22)).toBeNull();
    // It goes on from the room's word where that says more than its own.
    const all = { in: oreOf({ iron: 12 }), out: oreOf({ iron: 9, ice: 2 }) };
    expect(move('out', 1, () => all)?.all).toEqual({ in: oreOf({ iron: 12 }), out: oreOf({ iron: 10, ice: 2 }) });
    // Whatever else is written meanwhile, and whatever makes no sense beside it.
    stowOre('silica');
    expect(cratedAll()).toEqual({ pack: 'p', crates: new Map([['crate-a', { in: oreOf({ iron: 12 }), out: oreOf({ iron: 10, ice: 2 }), room: 'home', label }]]), parts: new Map() });
    const book = { in: { iron: 2 }, out: {}, room: 'home', label };
    const crates = { 'crate-b': 7, 'crate-c': book, 'crate-d': { ...book, label: 'Ann' }, 'crate-e': { ...book, room: null }, 'crate-f': { ...book, in: 2 } };
    store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY)!), crates }));
    expect([...cratedAll().crates.keys()]).toEqual(['crate-c']);
    full = true;
    expect(move('in', 1)).toBeNull();
    expect(readPack()).toEqual(oreOf({ iron: 24, silica: 1 }));
  });

  it('📮 knows which ways of crates are over, as soon as it has to do with one that says so, the last 1024 of them', () => {
    const [ann, cy] = ['Ann', 'Cy'].map((name) => ({ key: `${name}-key`, name }));
    const [byAnn, byCy, again] = [{ who: ann, again: 0 }, { who: cy, again: 0 }, { who: cy, again: 2 }];
    store.set(KEY, JSON.stringify({ iron: 30, id: 'p', over: { '5 Ann-key': again, '6 Ann-key': cy, '7 Ann-key': 'Cy' } }));
    noteOver([['8 Ann-key', byCy], ['9 Cy-key', byAnn]]);
    expect([...waysOver()]).toEqual([['5 Ann-key', again], ['8 Ann-key', byCy], ['9 Cy-key', byAnn]]);
    const label = { by: ann, at: 1, opens: [], to: { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 3 } };
    const move = (id: string, says: CrateLabel, way: 'in' | 'out') => moveCrated({ id, label: says }, 'home', way, oreOf({ iron: 1 }), () => ({ in: noOre(), out: noOre() }));
    move('crate-a', label, 'in');
    expect(waysOver().size).toBe(3);
    move('crate-b', { ...label, came: cy }, 'out');
    expect([...waysOver()].at(-1)).toEqual(['3 Ann-key', byCy]);
    // (It doesn't forget what it knows better already, and learns what is newer.)
    const gone = (n: number, who: typeof ann): void => { move('crate-b', { ...label, to: { ...label.to, at: 5, again: n }, came: who }, 'out'); };
    gone(1, ann);
    expect(waysOver().get('5 Ann-key')).toEqual(again);
    gone(3, ann);
    expect([...waysOver()].at(-1)).toEqual(['5 Ann-key', { who: ann, again: 3 }]);
    // Those stay whatever else is written, and where these can't be, there is no word of them.
    stowOre('silica');
    full = true;
    noteOver([['4 Ann-key', byCy]]);
    full = false;
    expect([...waysOver().keys()]).toEqual(['8 Ann-key', '9 Cy-key', '3 Ann-key', '5 Ann-key']);
    noteOver(Array.from({ length: 1021 }, (_, i) => [`${100 + i} Bo-key`, byCy] as const));
    expect([waysOver().size, [...waysOver().keys()].slice(0, 2)]).toEqual([1024, ['9 Cy-key', '3 Ann-key']]);
  });

  it('🏬 has some of what goes into a crate go right on into another, in one go, and what that counts for', () => {
    store.set(KEY, JSON.stringify({ iron: 30, id: 'p' }));
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const [from, to] = [{ id: 'crate-a', label }, { id: 'share-b', label: { ...label, at: 0 } }];
    const put = (iron: number, gives: number, known = none, toKnown = none) =>
      moveCrated(from, 'home', 'in', oreOf({ iron }), known, undefined, { settles: iron, gives: [{ ...to, ore: oreOf({ iron: gives }), parts: iron * 2, known: toKnown }] });
    expect(put(12, 1)).toEqual({ pack: 'p', all: { in: oreOf({ iron: 12 }), out: oreOf({ iron: 1 }), tally: 12 }, gave: [{ ...to, all: { in: oreOf({ iron: 1 }), out: noOre(), tally: 24 } }] });
    expect(readPack()).toEqual(oreOf({ iron: 18 }));
    // It goes on from the room's word on either, where that says more than its own.
    const passed = put(3, 1, () => ({ in: oreOf({ iron: 12 }), out: oreOf({ iron: 5 }), tally: 9 }), () => ({ in: oreOf({ iron: 9, ice: 1 }), out: oreOf({ iron: 9 }), tally: 100 }))!;
    expect(passed).toEqual({ pack: 'p', all: { in: oreOf({ iron: 15 }), out: oreOf({ iron: 6 }), tally: 15 }, gave: [{ ...to, all: { in: oreOf({ iron: 10, ice: 1 }), out: oreOf({ iron: 9 }), tally: 106 } }] });
    const book = [['crate-a', { ...passed.all, room: 'home', label }], ['share-b', { ...passed.gave[0].all, room: 'home', label: to.label }]];
    expect([readPack(), [...cratedAll().crates]]).toEqual([oreOf({ iron: 15 }), book]);
    // Where it cannot be kept, there is nothing of either.
    full = true;
    expect([put(5, 1), readPack(), [...cratedAll().crates]]).toEqual([null, oreOf({ iron: 15 }), book]);
    // 📮 Some of it may come out of there again, right into the pack, and it may go on into more than one.
    full = false;
    const pay = { id: 'pay-c', label: { ...label, at: 0 }, ore: oreOf({ iron: 4 }), fits: oreOf({ iron: 3 }), known: () => ({ in: oreOf({ iron: 9 }), out: oreOf({ iron: 9 }) }) };
    const both = moveCrated(from, 'home', 'in', oreOf({ iron: 9 }), none, undefined, { settles: 9, gives: [{ ...to, ore: oreOf({ iron: 1 }), parts: 18, known: none }, pay] })!;
    expect([both.all, both.gave.map(({ id, all }) => [id, all])]).toEqual([{ in: oreOf({ iron: 24 }), out: oreOf({ iron: 11 }), tally: 24 }, [
      ['share-b', { in: oreOf({ iron: 11, ice: 1 }), out: oreOf({ iron: 9 }), tally: 124 }], ['pay-c', { in: oreOf({ iron: 13 }), out: oreOf({ iron: 12 }) }]]]);
    expect([readPack(), [...cratedAll().crates].map(([id, { out }]) => [id, out.iron])]).toEqual([oreOf({ iron: 9 }), [['crate-a', 11], ['share-b', 9], ['pay-c', 12]]]);
    store.set(KEY, JSON.stringify({ iron: 15, id: 'p', crates: Object.fromEntries(book) }));
    // What is taken out again counts for as much as it says.
    expect(moveCrated(from, 'home', 'out', oreOf({ iron: 4 }), none, undefined, { settles: 2 })?.all.tally).toBe(17);
    expect(moveCrated(from, 'home', 'out', oreOf({ iron: 4 }), none)?.all.tally).toBe(17);
    // It forgets no crate for it that a room may not have for good yet, however many there are.
    store.set(KEY, JSON.stringify({ iron: 1, id: 'p', crates: wasAt(1024), moves: [1, 2].map((n) => ({ n, room: 'home', id: `crate-${n - 1}` })) }));
    put(1, 1);
    expect([...cratedAll().crates.keys()].slice(0, 3)).toEqual(['crate-0', 'crate-1', 'crate-2']);
  });

  it('🤝 has the swaps down with what it took by them, though that is nothing, and says what it is called for good', () => {
    // (A pack that was never kept has another name each time that it is read.)
    expect(cratedAll().pack).not.toBe(cratedAll().pack);
    const own = keepPack()!;
    expect([keepPack(), cratedAll().pack, readPack()]).toEqual([own, own, noOre()]);
    const label = { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] };
    const take = (iron: number, made?: Record<string, Round>) => moveCrated({ id: 'swap-1b', label }, 'home', 'out', oreOf({ iron }), () => ({ in: oreOf({ iron: 9 }), out: noOre() }), undefined, { made });
    const round = (n: number): Round => ({ n, a: oreOf({ ice: 2 }), b: oreOf({ iron: 3 }), before: { a: oreOf({ ice: n }), b: noOre() } });
    const made = () => cratedAll().crates.get('swap-1b')!.made;
    take(2, { p: round(1) });
    expect(made()).toEqual({ p: round(1) });
    expect([take(1, { p: round(1), q: round(4) })?.all.out, made()]).toEqual([oreOf({ iron: 3 }), { p: round(1), q: round(4) }]);
    expect([take(0, { p: round(5) })?.all.out, made()]).toEqual([oreOf({ iron: 3 }), { p: round(5) }]);
    // (There is none where there was no swap.)
    moveCrated({ id: 'crate-a', label }, 'home', 'in', oreOf({ iron: 1 }), () => ({ in: noOre(), out: noOre() }));
    expect('made' in cratedAll().crates.get('crate-a')!).toBe(false);
    // What makes no sense as one is none, and all the rest holds.
    const kept = JSON.parse(store.get(KEY)!);
    for (const junk of [7, null, {}, round(4), ...[7, null, {}, { ...round(4), n: -1 }, { ...round(4), n: '4' }, { n: 4, a: {} }, { ...round(4), before: 1 }].map((p) => ({ p }))]) {
      store.set(KEY, JSON.stringify({ ...kept, crates: { 'swap-1b': { ...kept.crates['swap-1b'], made: junk } } }));
      expect([...cratedAll().crates]).toEqual([['swap-1b', { in: oreOf({ iron: 9 }), out: oreOf({ iron: 3 }), room: 'home', label }]]);
    }
    full = true;
    expect([keepPack(), take(1, { p: round(6) })]).toEqual([null, null]);
  });

  it('🏬 counts the same along with a crate that is set down, with all that is in it, and for how much the share is settled as it is carried', () => {
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const crate = { kind: 'cargo-crate' as const, id: 'crate-a', room: 'home', crate: { label, ore: oreOf({ ice: 20 }) }, settled: 5 };
    store.set(KEY, JSON.stringify({ iron: 30, id: 'p', arms: crate }));
    expect(inArms()).toEqual(crate);
    const put = { kind: 'cargo-crate' as const, x: 1, z: 2, rot: 0 as const, label, bay: 'rack:1' };
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const to = { id: 'share-b', label: { ...label, at: 0 } };
    const gives = [{ ...to, ore: oreOf({ ice: 1 }), parts: 30, known: none }];
    full = true;
    expect([movePiece(null, { room: 'home', id: 'crate-a', put }, () => ({ last: 0, count: none() }), { settles: 20, gives }), inArms(), cratedAll().crates.size]).toEqual([null, crate, 0]);
    full = false;
    const down = movePiece(null, { room: 'home', id: 'crate-a', put }, () => ({ last: 0, count: none() }), { settles: 20, gives });
    expect(down).toMatchObject({ all: { in: oreOf({ ice: 20 }), out: oreOf({ ice: 1 }), tally: 20 }, gave: [{ ...to, all: { in: oreOf({ ice: 1 }), out: noOre(), tally: 30 } }] });
    expect([inArms(), [...cratedAll().crates].map(([id, { tally }]) => [id, tally]), readPack()]).toEqual([null, [['crate-a', 20], ['share-b', 30]], oreOf({ iron: 30 })]);
  });

  it('counts building materials that go between a room and a crate with that crate, and by room, and never has any', () => {
    store.set(KEY, JSON.stringify({ iron: 50, id: 'p' }));
    const cargo = (more: Partial<Cargo>): Cargo => ({ ...noOre(), ...more });
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const move = (id: string, room: string, way: 'in' | 'out', more: Partial<Cargo>, parts = none) => moveCrated({ id, label }, room, way, cargo(more), none, parts);
    expect(move('crate-a', 'home', 'in', { beam: 60 })).toEqual({ pack: 'p', all: { in: cargo({ beam: 60 }), out: noOre() }, gave: [], parts: { in: cargo({ beam: 60 }), out: noOre() } });
    // (The pack is full, and that is all the same to them.)
    expect(move('crate-b', 'home', 'out', { pipe: 9 })?.parts).toEqual({ in: cargo({ beam: 60 }), out: cargo({ pipe: 9 }) });
    move('crate-a', 'barn', 'out', { beam: 5 });
    // It goes on from the room's word where that says more than its own.
    expect(move('crate-b', 'barn', 'in', { plate: 1 }, () => ({ in: cargo({ plate: 4 }), out: noOre() }))?.parts).toEqual({ in: cargo({ plate: 5 }), out: cargo({ beam: 5 }) });
    const { crates, parts } = cratedAll();
    expect([...crates].map(([id, { in: put, out }]) => [id, put, out])).toEqual([
      ['crate-a', cargo({ beam: 60 }), cargo({ beam: 5 })], ['crate-b', cargo({ plate: 1 }), cargo({ pipe: 9 })],
    ]);
    expect(parts).toEqual(new Map([['home', { in: cargo({ beam: 60 }), out: cargo({ pipe: 9 }) }], ['barn', { in: cargo({ plate: 5 }), out: cargo({ beam: 5 }) }]]));
    // Ore that goes into a crate is no matter of the room's.
    moveCrated({ id: 'crate-a', label }, 'home', 'in', oreOf({ iron: 4 }), none);
    expect([cratedAll().parts, readPack()]).toEqual([parts, oreOf({ iron: 46 })]);
    // In no room it is only counted for now; and nothing is where that can't be kept.
    expect(move('crate-c', '', 'in', { beam: 1 })?.parts?.in).toEqual(cargo({ beam: 1 }));
    expect(cratedAll().parts).toEqual(parts);
    full = true;
    expect(move('crate-a', 'home', 'in', { beam: 1 })).toBeNull();
    // Whatever makes no sense beside it.
    full = false;
    store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY)!), parts: { home: { in: { beam: 2 }, out: {} }, barn: 7, shed: { in: 2 } } }));
    expect(cratedAll().parts).toEqual(new Map([['home', { in: cargo({ beam: 2 }), out: noOre() }]]));
  });

  it('remembers the crates it was at last, and no end of them', () => {
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    store.set(KEY, JSON.stringify({ iron: 2, id: 'a1', crates: wasAt(1024) }));
    for (const id of ['crate-0', 'new']) moveCrated({ id, label }, 'home', 'in', oreOf({ iron: 1 }), none);
    const { crates } = cratedAll();
    expect([crates.size, crates.get('crate-0')?.in.iron, crates.has('crate-1'), crates.get('crate-2')?.in.iron, crates.get('new')?.in.iron]).toEqual([1024, 2, false, 1, 1]);
  });

  it('🤝 forgets neither side of a mat, however many crates it was at since, and none of those for that', () => {
    const none = (): CrateCount => ({ in: noOre(), out: noOre() });
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const made = { p: { n: 0, a: oreOf({ iron: 1 }), b: oreOf({ ice: 2 }), before: { a: noOre(), b: noOre() } } };
    const sides = { 'swap-1a': { ...none(), room: 'home', label }, 'swap-1b': { ...none(), room: 'home', label, made } };
    store.set(KEY, JSON.stringify({ iron: 9, id: 'p', crates: { ...sides, ...wasAt(1024) } }));
    for (const id of ['crate-a', 'crate-b']) moveCrated({ id, label }, 'home', 'in', oreOf({ iron: 1 }), none);
    const { crates } = cratedAll();
    expect([crates.size, [...crates.keys()].slice(0, 3), crates.get('swap-1b')]).toEqual([1026, ['swap-1a', 'swap-1b', 'crate-2'], sides['swap-1b']]);
    // (Nor as ore goes on into a second one, or for another mat.)
    moveCrated({ id: 'crate-c', label }, 'home', 'in', oreOf({ iron: 2 }), none, undefined, { gives: [{ id: 'share-x', label, ore: oreOf({ iron: 1 }), parts: 1, known: none }] });
    moveCrated({ id: 'swap-2a', label }, 'home', 'in', oreOf({ iron: 1 }), none);
    expect([cratedAll().crates.size, [...cratedAll().crates.keys()].slice(0, 3), cratedAll().crates.get('swap-1b')]).toEqual([1026, ['swap-1a', 'swap-1b', 'crate-5'], sides['swap-1b']]);
  });

  it('is read anew only once there is something else in it, from another tab too', () => {
    const parse = vi.spyOn(JSON, 'parse');
    store.set(KEY, JSON.stringify({ iron: 1, id: 'a1' }));
    for (let i = 0; i < 5; i++) expect([readPack().iron, packRoom(), inArms()]).toEqual([1, PACK_LIMIT - 1, null]);
    expect(parse).toHaveBeenCalledTimes(1);
    stowOre('iron');
    expect([readPack().iron, readPack().iron]).toEqual([2, 2]);
    store.set(KEY, JSON.stringify({ ice: 3, id: 'a1' }));
    expect([readPack(), readPack()]).toEqual([oreOf({ ice: 3 }), oreOf({ ice: 3 })]);
    expect(parse).toHaveBeenCalledTimes(3);
    parse.mockRestore();
  });

  it('remembers a crate for as long as it does where that went', () => {
    const [none, label] = [{ in: noOre(), out: noOre() }, { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] }];
    const carry = (id: string, room: string, put: boolean) => movePiece(
      put ? null : { kind: 'cargo-crate', id, room, crate: { label, ore: oreOf({ ice: 7 }) } },
      { room, id, ...(put && { put: { kind: 'cargo-crate' as const, x: 0, z: 0, rot: 0 as const, label } }) }, () => ({ last: 0, count: none }),
    );
    store.set(KEY, JSON.stringify({ iron: 1 }));
    carry('crate-up', 'home', false);
    carry('crate-down', 'next', true);
    // Then it is at as many crates as it remembers: with ore, and carrying those.
    const { crates, ...rest } = JSON.parse(store.get(KEY)!);
    store.set(KEY, JSON.stringify({ ...rest, crates: { ...crates, ...wasAt(1023) } }));
    moveCrated({ id: 'crate-1023', label }, 'home', 'in', oreOf({ iron: 1 }), () => none);
    const count = (id: string) => { const book = cratedAll().crates.get(id); return book && [oreTotal(book.in), oreTotal(book.out)]; };
    expect([cratedAll().crates.size, count('crate-up'), count('crate-down')]).toEqual([1026, [0, 7], [7, 0]]);
    for (let i = 0; i < 20; i++) carry(`other-${i % 2}`, 'home', i % 2 === 1);
    expect([count('crate-up'), count('crate-down')]).toEqual([[0, 7], [7, 0]]);
    // The room next door has it by now, and its player goes on to other things.
    forgetMoves(movesMade().moves.filter(({ room }) => room === 'next'));
    moveCrated({ id: 'crate-1024', label }, 'home', 'out', oreOf({ iron: 1 }), () => none);
    expect([count('crate-up'), count('crate-down')]).toEqual([[0, 7], undefined]);
  });

  it('has one piece in its player’s arms at a time, and counts what they pick up and set down', () => {
    store.set(KEY, JSON.stringify({ iron: 4, id: 'p' }));
    const new_ = () => ({ last: 0, count: { in: noOre(), out: noOre() } });
    const chair: Carried = { kind: 'armchair-left', id: 'chair', room: 'home' };
    const put = { kind: 'armchair-left' as const, x: 1, z: 2, rot: 3 as const };
    expect([inArms(), movePiece(null, { room: 'home', id: 'chair', put }, new_)]).toEqual([null, null]);
    expect(movePiece(chair, { room: 'home', id: 'chair' }, new_)).toEqual({ pack: 'p', move: { n: 1, room: 'home', id: 'chair' }, all: null, gave: [] });
    expect([inArms(), movePiece({ ...chair, id: 'other' }, { room: 'home', id: 'other' }, new_)]).toEqual([chair, null]);
    // Whatever else is written meanwhile.
    stowOre('iron');
    expect(movePiece(null, { room: 'next', id: 'chair', put }, new_)?.move).toEqual({ n: 2, room: 'next', id: 'chair', put });
    expect([inArms(), readPack().iron, cratedAll().crates.size]).toEqual([null, 5, 0]);
    expect(movesMade()).toEqual({ pack: 'p', moves: [{ n: 1, room: 'home', id: 'chair' }, { n: 2, room: 'next', id: 'chair', put }] });
    full = true;
    expect([movePiece(chair, { room: 'home', id: 'chair' }, new_), inArms()]).toEqual([null, null]);
  });

  it('counts what is in a crate out of it and into it with the crate itself, and leaves its own ore alone', () => {
    store.set(KEY, JSON.stringify({ iron: 4, id: 'p' }));
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const what: Carried = { kind: 'cargo-crate', id: 'crate-a', room: 'home', crate: { label, ore: oreOf({ iron: 9 }) } };
    // The room knows of more than the pack does.
    const known = () => ({ last: 6, count: { in: oreOf({ iron: 12 }), out: oreOf({ ice: 1 }) } });
    const up = { in: oreOf({ iron: 12 }), out: oreOf({ iron: 9, ice: 1 }) };
    expect(movePiece(what, { room: 'home', id: 'crate-a' }, known)).toEqual({ pack: 'p', move: { n: 7, room: 'home', id: 'crate-a' }, all: up, gave: [] });
    expect(cratedAll().crates).toEqual(new Map([['crate-a', { ...up, room: 'home', label }]]));
    const put = { kind: 'cargo-crate' as const, x: 1, z: 2, rot: 0 as const, label };
    const down = { in: oreOf({ iron: 9 }), out: noOre() };
    expect(movePiece(null, { room: 'next', id: 'crate-b', put }, () => ({ last: 0, count: { in: noOre(), out: noOre() } }))).toEqual({ pack: 'p', move: { n: 8, room: 'next', id: 'crate-b', put }, all: down, gave: [] });
    expect(cratedAll().crates.get('crate-b')).toEqual({ ...down, room: 'next', label });
    expect(readPack().iron).toBe(4);
    // And the pack knows of more than the room does.
    const gone = () => ({ last: 0, count: { in: noOre(), out: noOre() } });
    expect(movePiece({ ...what, id: 'crate-b', room: 'next' }, { room: 'next', id: 'crate-b' }, gone)?.all).toEqual({ in: oreOf({ iron: 9 }), out: oreOf({ iron: 9 }) });
  });

  it('has a pallet jack in its player’s hands if those are free, until they put it away or let go of it', () => {
    store.set(KEY, JSON.stringify({ iron: 4, id: 'p' }));
    const known = () => ({ last: 0, count: { in: noOre(), out: noOre() } });
    const jack: Carried = { kind: 'pallet-jack', id: 'jack', room: 'home' };
    expect([holdJack(null), holdJack(jack), inArms(), holdJack({ ...jack, id: 'other' }), inArms()]).toEqual([false, true, jack, false, jack]);
    expect([holdJack(null), inArms()]).toEqual([true, null]);
    // It is no move of anything: no room had it.
    expect(movesMade().moves).toEqual([]);
    // One that stands in a room is picked up and set down like everything else.
    const put = { kind: 'pallet-jack' as const, x: 1, z: 2, rot: 3 as const };
    movePiece(jack, { room: 'home', id: 'jack' }, known);
    expect(inArms()).toEqual(jack);
    expect(movePiece(null, { room: 'home', id: 'jack', put }, known)?.move).toEqual({ n: 2, room: 'home', id: 'jack', put });
    // With something in their arms they can't take one, nor put that away like one.
    movePiece({ kind: 'armchair-left', id: 'chair', room: 'home' }, { room: 'home', id: 'chair' }, known);
    expect([holdJack(jack), holdJack(null), inArms()?.id, movePiece(jack, { room: 'home', id: 'jack' }, known)]).toEqual([false, false, 'chair', null]);
    movePiece(null, { room: 'home', id: 'chair', put: { ...put, kind: 'armchair-left' } }, known);
    full = true;
    expect([holdJack(jack), inArms()]).toEqual([false, null]);
  });

  it('has one piece on that jack at a time, and the jack itself goes once there is nothing on it', () => {
    const jack: Carried = { kind: 'pallet-jack', id: 'jack', room: 'home' };
    const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
    const known = () => ({ last: 0, count: { in: noOre(), out: noOre() } });
    const sofa: Carried = { kind: 'sofa-back', id: 'sofa', room: 'home' };
    store.set(KEY, JSON.stringify({ iron: 4, id: 'p', arms: jack }));
    expect(movePiece({ ...jack, id: 'other' }, { room: 'home', id: 'other' }, known)).toBeNull();
    expect(movePiece(sofa, { room: 'home', id: 'sofa' }, known)?.move).toEqual({ n: 1, room: 'home', id: 'sofa' });
    expect([inArms(), movePiece({ ...sofa, id: 'other' }, { room: 'home', id: 'other' }, known), holdJack(null)]).toEqual([{ ...jack, load: sofa }, null, false]);
    const put = { kind: 'sofa-back' as const, x: 1, z: 2, rot: 0 as const };
    expect(movePiece(null, { room: 'next', id: 'sofa', put }, known)?.move).toEqual({ n: 2, room: 'next', id: 'sofa', put });
    expect(inArms()).toEqual(jack);
    // What is in a crate is counted out of it and into it, as if it were carried.
    const crate: Carried = { kind: 'cargo-crate', id: 'crate-a', room: 'next', crate: { label, ore: oreOf({ iron: 50 }) } };
    expect(movePiece(crate, { room: 'next', id: 'crate-a' }, known)?.all).toEqual({ in: noOre(), out: oreOf({ iron: 50 }) });
    expect([inArms()?.load, cratedAll().crates.get('crate-a')]).toEqual([crate, { in: noOre(), out: oreOf({ iron: 50 }), room: 'next', label }]);
    expect(movePiece(null, { room: 'home', id: 'crate-b', put: { ...put, kind: 'cargo-crate', label } }, known)?.all).toEqual({ in: oreOf({ iron: 50 }), out: noOre() });
    expect([inArms(), readPack().iron]).toEqual([jack, 4]);
    expect(movePiece(null, { room: 'home', id: 'jack', put: { ...put, kind: 'pallet-jack' } }, known)?.move.id).toBe('jack');
    expect([inArms(), movePiece(null, { room: 'home', id: 'jack', put: { ...put, kind: 'pallet-jack' } }, known)]).toEqual([null, null]);
  });

  it('knows where its player left each piece until its room has that for good, and goes on counting', () => {
    const [none, put] = [{ in: noOre(), out: noOre() }, { kind: 'armchair-left' as const, x: 0, z: 0, rot: 0 as const }];
    const move = (id: string, room = 'home', last = 0) => movePiece(
      inArms() ? null : { kind: 'armchair-left', id, room }, { room, id, ...(inArms() && { put }) }, () => ({ last, count: none }),
    )?.move.n;
    for (let i = 0; i < 40; i++) for (const id of ['chair', 'chair']) move(id);
    // The end of it is all that counts, for each piece in each room.
    expect(movesMade().moves).toEqual([{ n: 80, room: 'home', id: 'chair', put }]);
    for (const [id, room] of [['chair', 'next'], ['stool', 'home']]) for (let i = 0; i < 2; i++) move(id, room);
    expect(movesMade().moves.map(({ n, room, id }) => `${n} ${id} ${room}`)).toEqual(['80 chair home', '82 chair next', '84 stool home']);
    const left = () => movesMade().moves.map(({ n }) => n);
    const said = movesMade().moves.slice(0, 2);
    // Moved again it is another move, whatever is said of the one before.
    expect([move('chair'), left()]).toEqual([85, [82, 84, 85]]);
    forgetMoves(said);
    expect(left()).toEqual([84, 85]);
    forgetMoves(movesMade().moves);
    expect([left(), move('chair')]).toEqual([[], 86]);
    // A number that somebody else wrote down for it in the room does not end its counting.
    for (const [last, n] of [[90, 91], [2 ** 40, 92], [3, 93]]) expect(move('chair', 'home', last)).toBe(n);
  });

  it('knows whose move each of its own came after, however often its player moves the piece on', () => {
    const none = { in: noOre(), out: noOre() };
    const put = { kind: 'armchair-left' as const, x: 0, z: 0, rot: 0 as const };
    const move = (after?: string) => movePiece(
      inArms() ? null : { kind: 'armchair-left', id: 'chair', room: 'home' }, { room: 'home', id: 'chair', ...(inArms() && { put }) }, () => ({ last: 0, after, count: none }),
    )!.move.after;
    // The room has its own as the last one from then on, and then somebody else's again.
    expect([move(), move('bo:4'), move(), move(), move('cy:2'), move()]).toEqual([undefined, 'bo:4', 'bo:4', 'bo:4', 'cy:2', 'cy:2']);
    expect(movesMade().moves).toMatchObject([{ n: 6, after: 'cy:2' }]);
  });

  it('takes no more than it can keep of what its rooms may not have heard of', () => {
    const none = { in: noOre(), out: noOre() };
    const left = (n: number) => Array.from({ length: n }, (_, i) => ({ n: i + 1, room: `room${i}`, id: 'chair' }));
    const lamp: Carried = { kind: 'lamp-table', id: 'lamp', room: 'home' };
    const up = () => movePiece(lamp, { room: 'home', id: 'lamp' }, () => ({ last: 0, count: none }))?.move.n;
    store.set(KEY, JSON.stringify({ id: 'p', moves: left(256) }));
    expect([up(), inArms(), movesMade().moves.length]).toEqual([undefined, null, 256]);
    // Nothing of it is lost, and there is room again as soon as one of them has.
    forgetMoves(movesMade().moves.slice(7, 8));
    expect([up(), inArms()?.id, movesMade().moves.length]).toEqual([257, 'lamp', 256]);
  });

  it('🧬 has what its player had in their arms waiting in the room that they beamed out of, until they have it again', () => {
    const [chair, jack]: Carried[] = [{ kind: 'armchair-left', id: 'chair', room: 'home' }, { kind: 'pallet-jack', id: 'jack', room: 'home', load: { kind: 'sofa-back', id: 'sofa', room: 'home' } }];
    expect([leaveArms('home'), waiting()]).toEqual([null, []]);
    for (const [arms, room] of [[chair, 'home'], [jack, 'annex'], [chair, 'home']] as const) {
      store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY) ?? '{"id":"p"}'), arms }));
      expect([leaveArms(room), inArms()]).toEqual([arms, null]);
    }
    expect(waiting()).toEqual([{ n: 1, room: 'home', what: chair }, { n: 2, room: 'annex', what: jack }, { n: 3, room: 'home', what: chair }]);
    expect([fetchLeft(2), inArms(), waiting().map(({ n }) => n)]).toEqual([jack, jack, [1, 3]]);
    // Nothing goes into full arms, nor is anything fetched twice.
    expect([fetchLeft(1), waiting().length]).toEqual([null, 2]);
    leaveArms('home');
    expect([fetchLeft(2), fetchLeft(4), waiting().map(({ n }) => n)]).toEqual([null, jack, [1, 3]]);
    // And neither happens where that cannot be kept.
    full = true;
    expect([leaveArms('home'), inArms(), waiting().length]).toEqual([null, jack, 2]);
  });

  it('🧬 reads what waits as far as it makes sense', () => {
    const chair = { kind: 'armchair-left', id: 'chair', room: 'home' };
    const good = { n: 2, room: 'home', what: chair };
    store.set(KEY, JSON.stringify({ id: 'p', waits: [null, 7, { ...good, n: 'x' }, { ...good, room: 7 }, { ...good, what: { kind: 'dragon' } }, good, { ...good, what: null }] }));
    expect(waiting()).toEqual([good]);
    for (const junk of ['x', {}, 7, null]) {
      store.set(KEY, JSON.stringify({ id: 'p', iron: 3, waits: junk }));
      expect([waiting(), readPack()]).toEqual([[], oreOf({ iron: 3 })]);
    }
  });

  it('🧬 forgets that a crate is what its player left, and nothing else about it', () => {
    const label: CrateLabel = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [], left: true };
    store.set(KEY, JSON.stringify({ iron: 5 }));
    moveCrated({ id: 'crate-1', label }, 'home', 'in', oreOf({ iron: 5 }), () => ({ in: noOre(), out: noOre() }));
    const book = cratedAll().crates.get('crate-1')!;
    forgetLeft('crate-1');
    forgetLeft('crate-2');
    const { left: _, ...rest } = label;
    expect([book.label, [...cratedAll().crates]]).toEqual([label, [['crate-1', { ...book, label: rest }]]]);
  });

  it('reads nothing that makes no sense in its player’s arms, or as moved', () => {
    const moved = { n: 5, room: 'home', id: 'chair' };
    const stored = { id: 'p', moved: 7, moves: [moved] };
    store.set(KEY, JSON.stringify(stored));
    expect(movePiece({ kind: 'armchair-left', id: 'chair', room: 'next' }, { room: 'next', id: 'chair' }, () => ({ last: 0, count: { in: noOre(), out: noOre() } }))!.move.n).toBe(8);
    store.set(KEY, JSON.stringify({ ...stored, arms: { kind: 'sofa-back', id: 'a', room: 'home' }, moved: 'many', moves: [{ n: 1 }, null, moved] }));
    expect([inArms(), movesMade().moves]).toEqual([null, [moved]]);
    expect(movePiece({ kind: 'armchair-left', id: 'chair', room: 'next' }, { room: 'next', id: 'chair' }, () => ({ last: 0, count: { in: noOre(), out: noOre() } }))!.move.n).toBe(6);
    store.set(KEY, JSON.stringify({ ...stored, arms: 5, moves: 'all' }));
    expect([inArms(), movesMade().moves]).toEqual([null, []]);
  });

  it('says so when a change cannot be kept', () => {
    store.set(KEY, JSON.stringify({ iron: 4, silica: 0 }));
    full = true;
    expect(stowOre('iron')).toBe(false);
    expect(spendOre(oreOf({ iron: 4 }), beams(2), 'home')).toBe(false);
  });

  it('tells its listeners of a change, and no longer once they are gone', () => {
    const heard = vi.fn();
    const stop = subscribePack(heard);
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
    spendOre(oreOf({ iron: 1 }), beams(1), 'home'); // refused: nothing changed
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('several tabs at the pack', () => {
  it('take turns, and each finds what the one before it left', async () => {
    store.set(KEY, JSON.stringify({ iron: 4, silica: 0 }));
    // One lock for all the tabs: each request runs once those before it are done.
    let last: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => unknown) => (last = last.then(run)));
    vi.stubGlobal('navigator', { locks: { request } });
    // Another tab had asked first, and spends most of it.
    void request(KEY, () => store.set(KEY, JSON.stringify({ iron: 1, silica: 0 })));
    const spent = withPack(() => spendOre(oreOf({ iron: 4 }), beams(2), 'home'));
    const stowed = withPack(() => stowOre('silica'));
    expect(readPack()).toEqual(oreOf({ iron: 4 })); // not its turn yet
    expect([await spent, await stowed]).toEqual([false, true]);
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 1 }));
    expect(new Set(request.mock.calls.map(([name]) => name))).toEqual(new Set([KEY]));
  });

  it('is no matter where a page may not ask for the lock', async () => {
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('SecurityError')) } });
    expect(await withPack(() => stowOre('iron'))).toBe(true);
    expect(readPack()).toEqual(oreOf({ iron: 1 }));
  });

  it('never does a thing twice because it went wrong', async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, run: () => unknown) => run() } });
    const what = vi.fn(() => { throw new Error('no'); });
    await expect(withPack(what)).rejects.toThrow('no');
    expect(what).toHaveBeenCalledTimes(1);
  });
});
