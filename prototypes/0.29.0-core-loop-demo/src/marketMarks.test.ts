// marketMarks.ts tests: what the player's game sees of listed goods, in the room they are said to be.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ key: 'ben-key' }));
vi.mock('./identity', () => ({ getPlayerId: () => player.key, getPlayerName: () => player.key }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.key, hasStoredIdentity: () => true }));

import { noCount, type CrateCount, type CrateLabel } from './crates';
import { bindCratesDoc, crateKind, noteCrateCount, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem } from './furnitureDoc';
import { priceOf, type GoodKind, type Listing } from './market';
import { unitsHere } from './dealHere';
import { forgetMarksForTest, markOf, noteLooked, stockHere, tendMarks } from './marketMarks';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre } from './ore';

const NOW = Date.UTC(2026, 11, 28);
const [MINUTE, DAY] = [60_000, 24 * 3_600_000];
const stores = new Map<string, string>();
let rooms: Record<string, Y.Doc> = {};
let made = 0;

function enter(id: string): void {
  const doc = (rooms[id] ??= new Y.Doc());
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
}
/** A crate or a can of theirs that stands in this room, with this in it. */
function put(owner: string, holds: Partial<Record<GoodKind, number>>, of = 'crate', opens: CrateLabel['opens'] = []): string {
  const id = `${of}-${made++}`;
  writeCrate(id, { by: { key: owner, name: owner }, at: made, opens }, { id, kind: crateKind(id), pos: { x: made % 8, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, owner.replace('-', '_'), { ...noCount(), in: { ...noOre(), ...holds } } as CrateCount);
  return id;
}
const listing = (over: Partial<Listing> = {}): Listing => ({
  seller: 'ann-key', name: 'Ann', id: `id-${made++}`, rev: 1, from: NOW - DAY, until: NOW + DAY, sold: 0, side: 'sell', good: 'ice', units: 30, least: 5,
  price: priceOf('iron', 1, 1), region: 'planet-sovereign', place: { room: 'cold', roomName: 'Cold store', station: '', stationName: '' }, ...over,
});

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(key) ?? null, setItem: (key: string, value: string) => void stores.set(key, value) });
  rooms = {};
  forgetMarksForTest();
  setRoomStateArrivedCheck(() => true);
  enter('cold');
});

describe('what stands in a room', () => {
  it("is counted over all of a player's crates and cans there that are for sale, and no others", () => {
    put('ann-key', { ice: 30, iron: 5 });
    put('ann-key', { ice: 12 });
    put('ann-key', { oxygen: 700 }, 'can');
    put('ann-key', { oxygen: 80 }, 'can', [{ key: 'bo-key', name: 'Bo' }]);
    put('ann-key', { ice: 9 }, 'sack');
    put('ann-key', { ice: 7 }, 'crate', [{ key: 'bo-key', name: 'Bo' }]);
    put('bo-key', { ice: 50 });
    const away = put('ann-key', { ice: 40 });
    deleteFurnitureItem(away);
    expect([unitsHere('ann-key', 'ice'), unitsHere('ann-key', 'oxygen'), unitsHere('ann-key', 'water')]).toEqual([42, 700, 0]);
    player.key = 'ann-key';
    expect(stockHere()).toEqual([{ kind: 'iron', units: 5 }, { kind: 'ice', units: 42 }, { kind: 'oxygen', units: 700 }]);
    player.key = 'ben-key';
    expect(stockHere()).toEqual([]);
  });
});

describe('a listing whose room the player stands in', () => {
  it('is marked with what there is, whether MARKET shows it now or they looked at it before', () => {
    put('ann-key', { ice: 20 });
    const [shown, before] = [listing(), listing()];
    noteLooked(before, NOW);
    expect(markOf(before)).toBe(null);
    tendMarks([shown], NOW);
    expect([markOf(shown), markOf(before)]).toEqual([{ at: NOW, units: 20 }, { at: NOW, units: 20 }]);
  });

  it('and not from another room, before that room has come in, for something wanted, or once it is over', () => {
    const [ice, elsewhere, wanted, over] = [listing(), listing({ place: { ...listing().place, room: 'attic' } }), listing({ side: 'want' }), listing({ until: NOW })];
    noteLooked(elsewhere, NOW);
    noteLooked(wanted, NOW);
    setRoomStateArrivedCheck(() => false);
    tendMarks([ice, elsewhere, wanted, over], NOW);
    expect(markOf(ice)).toBe(null);
    setRoomStateArrivedCheck(() => true);
    tendMarks([ice, elsewhere, wanted, over], NOW);
    expect([ice, elsewhere, wanted, over].map(markOf)).toEqual([{ at: NOW, units: 0 }, null, null, null]);
    enter('attic');
    tendMarks([], NOW + 5);
    expect(markOf(elsewhere)).toEqual({ at: NOW + 5, units: 0 });
  });

  it('is marked anew when that changes, else once a minute', () => {
    const one = listing();
    tendMarks([one], NOW);
    tendMarks([one], NOW + MINUTE - 1);
    expect(markOf(one)).toEqual({ at: NOW, units: 0 });
    put('ann-key', { ice: 8 });
    tendMarks([one], NOW + MINUTE - 1);
    expect(markOf(one)).toEqual({ at: NOW + MINUTE - 1, units: 8 });
    tendMarks([one], NOW + 2 * MINUTE);
    expect(markOf(one)).toEqual({ at: NOW + 2 * MINUTE, units: 8 });
  });

  it('has no mark once the seller lists something else by it, or somewhere else', () => {
    put('ann-key', { ice: 8, iron: 3 });
    const one = listing();
    tendMarks([one], NOW);
    const [other, moved] = [{ ...one, good: 'iron' as const }, { ...one, place: { ...one.place, room: 'attic' } }];
    expect([one, other, moved].map((of) => markOf(of)?.units)).toEqual([8, undefined, undefined]);
    noteLooked(other, NOW + 1);
    expect(markOf(other)).toBe(null);
    tendMarks([other], NOW + 2);
    expect(markOf(other)).toEqual({ at: NOW + 2, units: 3 });
    noteLooked(moved, NOW + 3);
    tendMarks([moved], NOW + 4);
    expect(markOf(moved)).toBe(null);
  });

  it('📮 has none for something that was sent here, until it has come, and then for that one crate', () => {
    put('ann-key', { ice: 8 });
    const one = listing({ sent: 77 });
    noteLooked(one, NOW);
    tendMarks([one], NOW);
    expect(markOf(one)).toBe(null);
    const id = put('ann-key', { ice: 30 });
    const label = { by: { key: 'ann-key', name: 'ann-key' }, at: 1, opens: [], to: { station: 'cold', room: 'cold', name: 'Cold store', at: 77 } };
    writeCrate(id, label, { id, kind: crateKind(id), pos: { x: 5, z: 2 }, rot: 0, movable: true });
    tendMarks([one], NOW + 1);
    expect(markOf(one)).toBe(null);
    writeCrate(id, { ...label, came: { key: 'bo-key', name: 'Bo' } }, { id, kind: crateKind(id), pos: { x: 5, z: 2 }, rot: 0, movable: true });
    tendMarks([one], NOW + 2);
    expect(markOf(one)).toEqual({ at: NOW + 2, units: 30 });
    // Somebody takes it along: nobody can say how much there will be.
    deleteFurnitureItem(id);
    tendMarks([one], NOW + 3);
    expect(markOf(one)).toEqual({ at: NOW + 2, units: 30 });
    // It says so after the page was loaded again, too.
    forgetMarksForTest();
    tendMarks([], NOW + 4);
    expect(markOf(one)).toEqual({ at: NOW + 2, units: 30 });
  });

  it('keeps its mark when the player looks at it again, and after the page was loaded again', () => {
    const one = listing();
    tendMarks([one], NOW);
    noteLooked(one, NOW + 1);
    expect(markOf(one)).toEqual({ at: NOW, units: 0 });
    forgetMarksForTest();
    expect(markOf(one)).toEqual({ at: NOW, units: 0 });
  });
});

describe('what is kept', () => {
  it('is the last hundred, and nothing that is over', () => {
    const all = Array.from({ length: 105 }, () => listing({ place: { ...listing().place, room: 'attic' } }));
    noteLooked(listing({ until: NOW + 50 }), NOW);
    all.forEach((one, i) => noteLooked(one, NOW + 100 + i));
    noteLooked(all[7], NOW + 1000);
    const kept = (JSON.parse(stores.get('ssf-market-seen')!) as Listing[]).map(({ id }) => id);
    expect(kept).toHaveLength(100);
    expect([kept[0], kept.at(-1)]).toEqual([all[7].id, all[5].id]);
  });

  it('is what the player looked at, before what their game only saw', () => {
    const picked = listing({ place: { ...listing().place, room: 'attic' } });
    noteLooked(picked, NOW);
    const shown = Array.from({ length: 150 }, () => listing());
    const writes = vi.fn((key: string, value: string) => void stores.set(key, value));
    vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(key) ?? null, setItem: writes });
    for (let i = 1; i < 10; i++) tendMarks(shown, NOW + i);
    // All of them are marked, and nothing is written again while nothing changes.
    expect(shown.every((one) => markOf(one)?.units === 0)).toBe(true);
    expect(writes).toHaveBeenCalledTimes(1);
    const kept = (JSON.parse(stores.get('ssf-market-seen')!) as Listing[]).map(({ id }) => id);
    expect([kept.length, kept[0]]).toEqual([100, picked.id]);
  });

  it('is read with care', () => {
    for (const junk of ['{', 'null', '{"a":1}', '[null, 5, {"seller": "ann-key"}]']) {
      stores.set('ssf-market-seen', junk);
      forgetMarksForTest();
      expect(markOf(listing())).toBe(null);
      tendMarks([listing()], NOW);
    }
  });
});
