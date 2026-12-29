// trunksHere.ts tests: everybody finds the same in a room's trunk, and takes out what they put
// in themselves, or whatever is in it, if they were let.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { CRATE_LIMIT, trunkIdOf } from './crates';
import { bindCratesDoc, crates, isFullOfCrates, unitsInCrates } from './cratesDoc';
import { atHand, leftForMe, mayPutOut, moveCargo, newCrate, settleCrates, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { getItemDef } from './items';
import { noMaterials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { addThing, emptyTrunk, letTake, ownInTrunk, tendTrunks, thingsIn, trunkAt, trunksAway, useTrunk } from './trunksHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let room: Y.Doc;

/** This player's browser, with so much in their pack. */
function play(who: typeof ann, ore?: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
function enter(doc: Y.Doc, of = 'home'): void {
  room = doc;
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
}
/** Another player's copy of the room as it is now. */
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
function meet(one: Y.Doc, other: Y.Doc): void {
  Y.applyUpdate(one, Y.encodeStateAsUpdate(other));
  Y.applyUpdate(other, Y.encodeStateAsUpdate(one));
}
const trunk = { id: 'storage-trunk', kind: 'storage-trunk' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };
const sofa = { ...trunk, id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 } };
const at = (): AtCrate => ({ left: () => Infinity, editsRoom: () => true, back: noOre() });
const put = (kind: 'iron' | 'ice' | 'beam', most = Infinity, piece = trunk.id) => moveCargo(useTrunk(piece)!.id, 'in', kind, most, at());
const take = (kind: 'iron' | 'ice', most = Infinity, piece = trunk.id) => moveCargo(useTrunk(piece)!.id, 'out', kind, most, at());
const inIt = () => trunkAt(trunk.id)!.ore;

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null, setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  enter(new Y.Doc());
  for (const item of [trunk, sofa]) writeFurnitureItem(item);
  play(bo, { iron: 9 });
  play(cy, {});
  play(ann, { iron: 20, ice: 5 });
});

describe('🧰 the tray for ore and ice in a trunk', () => {
  it('is there before anybody used it, without a word in the room’s records', () => {
    const written = vi.fn();
    room.on('update', written);
    expect(trunkAt(trunk.id)).toEqual({
      id: trunkIdOf('home', trunk.id), label: { by: { key: 'room', name: 'The room' }, at: 0, opens: [], berth: 'storage-trunk:0' }, ore: noOre(), owes: noOre(), stands: true,
    });
    expect([crates(), written.mock.calls]).toEqual([[], []]);
    // From the first use on it is written down, just as it was.
    const before = trunkAt(trunk.id);
    expect([useTrunk(trunk.id), crates(), trunkAt(trunk.id)]).toEqual([before, [before], before]);
    useTrunk(trunk.id);
    expect(written).toHaveBeenCalledTimes(1);
  });

  it('is not used on a copy of the room from before, nor where the room has no name', async () => {
    setRoomStateArrivedCheck(() => false);
    const { id } = trunkAt(trunk.id)!;
    expect([useTrunk(trunk.id)?.id, await moveCargo(id, 'in', 'iron', 5, at()), crates()]).toEqual([id, 'coming', []]);
    setRoomStateArrivedCheck(() => true);
    enter(copyOf(room), '');
    expect([trunkAt(trunk.id), useTrunk(trunk.id), crates()]).toEqual([null, null, []]);
  });

  it('gives each player what they put in themselves, at any time, and nothing else', async () => {
    expect([await put('iron', 8), await put('ice')]).toEqual([8, 5]);
    play(bo);
    expect([await take('iron'), await put('iron', 4), inIt()]).toEqual([0, 4, oreOf({ iron: 12, ice: 5 })]);
    // On another visit, too, and not twice.
    enter(copyOf(room));
    play(ann);
    expect([await take('iron'), await take('iron'), await take('ice', 2)]).toEqual([8, 0, 2]);
    expect([inIt(), readPack(), ownInTrunk(trunkAt(trunk.id)!)]).toEqual([oreOf({ iron: 4, ice: 3 }), oreOf({ iron: 20, ice: 2 }), oreOf({ ice: 3 })]);
    play(cy);
    expect([await take('iron'), await take('ice')]).toEqual([0, 0]);
  });

  it('gives whatever is in it to those who were let, and to everybody, if so', async () => {
    await put('iron', 8);
    letTake(trunk.id, bo, true);
    play(bo);
    expect([await take('iron', 3), trunkAt(trunk.id)!.label.opens]).toEqual([3, [bo]]);
    play(cy);
    expect(await take('iron')).toBe(0);
    letTake(trunk.id, 'all', true);
    expect([await take('iron', 1), inIt()]).toEqual([1, oreOf({ iron: 4 })]);
    // Whoever put it in has what is left of it.
    letTake(trunk.id, 'nobody', true);
    expect(await take('iron')).toBe(0);
    play(ann);
    expect([ownInTrunk(trunkAt(trunk.id)!), await take('iron'), inIt()]).toEqual([oreOf({ iron: 4 }), 4, noOre()]);
    // What the others took they put in for whoever that was.
    play(bo);
    expect([await put('iron', 5), ownInTrunk(trunkAt(trunk.id)!)]).toEqual([5, oreOf({ iron: 2 })]);
    play(ann);
    expect([await take('iron'), inIt()]).toEqual([4, oreOf({ iron: 1 })]);
  });

  it('is not for a guest to say who may take what, nor for anybody while the room is coming in', async () => {
    letTake(trunk.id, 'all', false);
    expect(crates()).toEqual([]);
    letTake(trunk.id, 'all', true);
    letTake(trunk.id, 'nobody', false);
    expect(trunkAt(trunk.id)!.label.opens).toBe('all');
    setRoomStateArrivedCheck(() => false);
    letTake(trunk.id, 'nobody', true);
    expect(trunkAt(trunk.id)!.label.opens).toBe('all');
  });

  it('is the same for two who use it first at the same time', async () => {
    const [here, there] = [room, copyOf(room)];
    await put('iron', 8);
    enter(there);
    play(bo);
    await put('iron');
    meet(here, there);
    for (const doc of [here, there]) {
      enter(doc);
      expect([crates().length, inIt()]).toEqual([1, oreOf({ iron: 17 })]);
    }
    expect(await take('iron')).toBe(9);
  });

  it('is what was said of it, though somebody uses it first in the same moment', async () => {
    // (Which of two that write at the same time has the last word, no one of them can say.)
    const before = room;
    for (const [here, there] of [[1, 2], [2, 1]]) {
      stores.clear();
      const docs = [here, there].map((clientID) => Object.assign(copyOf(before), { clientID }));
      enter(docs[0]);
      play(ann);
      letTake(trunk.id, bo, true);
      enter(docs[1]);
      play(cy, { iron: 6 });
      expect(await put('iron')).toBe(6);
      meet(docs[0], docs[1]);
      for (const doc of docs) {
        enter(doc);
        expect([crates().length, trunkAt(trunk.id)!.label.opens, inIt()]).toEqual([1, [bo], oreOf({ iron: 6 })]);
      }
    }
  });

  it('is for nobody but whoever put it in, whatever the room’s records say of it', async () => {
    await put('iron', 8);
    const { id } = trunkAt(trunk.id)!;
    for (const [said, opens] of [[7, []], ['everybody', []], [{ all: true }, []], [[bo, 7, { key: 'no key' }, { key: 'cy-key', name: ' Cy  \n' }], [bo, cy]], ['all', 'all']] as const) {
      room.getMap('crates').set(`lets:${id}`, said);
      expect(trunkAt(trunk.id)!.label.opens).toEqual(opens);
    }
    // What the label of the trunk itself says of that counts for nothing.
    room.getMap('crates').delete(`lets:${id}`);
    room.getMap('crates').set(`crate:${id}`, { ...trunkAt(trunk.id)!.label, opens: 'all' });
    expect(trunkAt(trunk.id)!.label.opens).toEqual([]);
  });

  it('is another in another room, though the trunk is called the same there, and in another trunk', async () => {
    writeFurnitureItem({ ...trunk, id: 'second' });
    await put('iron', 8);
    expect([await take('iron', Infinity, 'second'), await put('ice', 2, 'second'), inIt()]).toEqual([0, 2, oreOf({ iron: 8 })]);
    enter(new Y.Doc(), 'elsewhere');
    writeFurnitureItem(trunk);
    settleCrates();
    expect([useTrunk(trunk.id)?.ore, await take('iron')]).toEqual([noOre(), 0]);
    settleCrates();
    expect(inIt()).toEqual(noOre());
  });

  it('holds as much as a crate, no building materials, and weighs on a ship, but is none of its crates', async () => {
    addMaterials({ ...noMaterials(), beam: 5 });
    expect([atHand(at()).spare.beam, await put('beam')]).toEqual([5, 0]);
    play(cy, { iron: 40, ice: 10 });
    expect([await put('iron'), await put('ice'), unitsInCrates(), isFullOfCrates()]).toEqual([40, 10, CRATE_LIMIT, false]);
    play(ann);
    expect(await put('iron')).toBe(0);
    const { id } = trunkAt(trunk.id)!;
    expect(newCrate(() => ({ x: 1, z: 1 }))).not.toEqual({ id });
    expect(crates().map((one) => one.id.split('-')[0]).sort()).toEqual(['crate', 'trunk']);
  });

  it('carries no more than the ship can', async () => {
    const { id } = useTrunk(trunk.id)!;
    expect(await moveCargo(id, 'in', 'iron', Infinity, { ...at(), left: () => 3 })).toBe(3);
  });

  it('is nothing that was left for somebody', async () => {
    await put('iron', 8);
    letTake(trunk.id, bo, true);
    play(bo);
    expect(leftForMe()).toEqual([]);
  });
});

describe('🧰 a trunk that is gone', () => {
  it('keeps what is in it for whose that is: they are told once a visit, and take it out', async () => {
    await put('iron', 8);
    play(bo);
    await put('iron');
    expect([tendTrunks(), trunksAway()]).toEqual([null, []]);
    deleteFurnitureItem(trunk.id);
    const { id } = trunkAt(trunk.id)!;
    // It doesn't come out as a crate would.
    expect(crates().map((one) => [one.stands, mayPutOut(one, true)])).toEqual([[false, false]]);
    expect([tendTrunks(), tendTrunks()]).toEqual([oreOf({ iron: 9 }), null]);
    play(cy);
    expect([trunksAway(), await emptyTrunk(id)]).toEqual([[], { took: noOre(), rest: oreOf({ iron: 17 }) }]);
    play(ann, { iron: 45 });
    enter(copyOf(room));
    expect([tendTrunks(), trunksAway().map(({ ore }) => ore)]).toEqual([oreOf({ iron: 8 }), [oreOf({ iron: 8 })]]);
    // As much as there is room for.
    expect([await emptyTrunk(id), readPack()]).toEqual([{ took: oreOf({ iron: 5 }), rest: oreOf({ iron: 12 }) }, oreOf({ iron: 50 })]);
    expect([tendTrunks(), trunksAway().map(({ ore }) => ore)]).toEqual([null, [oreOf({ iron: 3 })]]);
    // It is all there again as the trunk is.
    writeFurnitureItem(trunk);
    expect([inIt(), trunksAway(), tendTrunks()]).toEqual([oreOf({ iron: 12 }), [], null]);
    // And they are told anew should it go again.
    deleteFurnitureItem(trunk.id);
    expect(tendTrunks()).toEqual(oreOf({ iron: 3 }));
  });

  it('is not there for something else that has its name now', async () => {
    await put('iron', 8);
    writeFurnitureItem({ ...sofa, id: trunk.id });
    expect(trunksAway().map(({ ore }) => ore)).toEqual([oreOf({ iron: 8 })]);
  });

  it('gives out all there is to who was let, of several at once', async () => {
    writeFurnitureItem({ ...trunk, id: 'second' });
    await put('iron', 8);
    await put('ice', 2, 'second');
    for (const piece of [trunk.id, 'second']) {
      letTake(piece, bo, true);
      deleteFurnitureItem(piece);
    }
    play(bo);
    expect(tendTrunks()).toEqual(oreOf({ iron: 8, ice: 2 }));
  });

  it('says nothing on a copy of the room from before, and nothing but a trunk is emptied so', async () => {
    await put('iron', 8);
    deleteFurnitureItem(trunk.id);
    setRoomStateArrivedCheck(() => false);
    expect(tendTrunks()).toBeNull();
    setRoomStateArrivedCheck(() => true);
    expect(tendTrunks()).toEqual(oreOf({ iron: 8 }));
    const crate = newCrate(() => ({ x: 1, z: 1 })) as { id: string };
    await moveCargo(crate.id, 'in', 'ice', 5, at());
    expect(await emptyTrunk(crate.id)).toEqual({ took: noOre(), rest: noOre() });
  });

  it('comes back with what a player put in, should the room lose it', async () => {
    const before = copyOf(room);
    await put('iron', 8);
    enter(before);
    settleCrates();
    expect([inIt(), readPack()]).toEqual([oreOf({ iron: 8 }), oreOf({ iron: 12, ice: 5 })]);
  });
});

describe('🧰 the tools and outfits in a trunk', () => {
  it('are the same for everybody, with what was added', () => {
    const [here, there] = [room, copyOf(room)];
    expect(thingsIn(trunk.id).slice(0, 4)).toEqual(['wrench', 'scanner', 'multitool', null]);
    expect([addThing(trunk.id, getItemDef('scanner')!), addThing(trunk.id, getItemDef('wrench')!), addThing(trunk.id, getItemDef('outfit-ember')!)]).toEqual([3, 4, null]);
    meet(here, there);
    enter(there);
    expect(thingsIn(trunk.id)).toEqual(['wrench', 'scanner', 'multitool', 'scanner', 'wrench', null, null, null, 'outfit-default', 'outfit-midnight', 'outfit-ember', 'outfit-snowdrift']);
    // (It is no crate for that.)
    expect([crates(), thingsIn('second').slice(3, 5)]).toEqual([[], [null, null]]);
  });

  it('are none that nobody here knows, and as at first where the record makes no sense', () => {
    room.getMap('crates').set(`things:${trunk.id}`, ['crown', 'wrench', null]);
    expect(thingsIn(trunk.id).filter((one) => one !== null)).toEqual(['wrench']);
    expect([addThing(trunk.id, getItemDef('scanner')!), thingsIn(trunk.id).slice(0, 3)]).toEqual([0, ['scanner', 'wrench', null]]);
    room.getMap('crates').set(`things:${trunk.id}`, 'nothing');
    expect(thingsIn(trunk.id)).toEqual(thingsIn('second'));
  });

  it('are not changed on a copy of the room from before', () => {
    setRoomStateArrivedCheck(() => false);
    expect([addThing(trunk.id, getItemDef('scanner')!), thingsIn(trunk.id)[3]]).toEqual([null, null]);
  });
});
