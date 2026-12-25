// armsHere.ts tests: who may pick up what, where it can be set down again, and that the room's
// records follow, on the next visit too. (Several games at once: armsRandom.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { ARMS_UNITS } from './arms';
import { pickUp, setDown, settleMoves, toPickUp, whyNotDown, whyStays, type Around } from './armsHere';
import { MAX_CRATES } from './crates';
import { bindCratesDoc, crateOf, unitsInCrates } from './cratesDoc';
import { letOpen, moveOre, newCrate, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc, lastMove } from './movesDoc';
import { noOre, oreOf } from './ore';
import { inArms, movesMade } from './orePack';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const stores = new Map<string, Map<string, string>>();
let full = false;
let arrived = true;
let [home, next] = [new Y.Doc(), new Y.Doc()];

function play(who: typeof ann): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ iron: 40, id: who.name })]]));
}
function enter(doc: Y.Doc, id = doc === home ? 'home' : 'next'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
}
const piece = (id: string, kind: FurnitureItem['kind'], over: Partial<FurnitureItem> = {}): FurnitureItem => ({ id, kind, pos: { x: 1, z: 1 }, rot: 0, movable: true, ...over });
const here: FindSpot = () => ({ x: 3, z: -2, rot: 2 });
/** The room as it is for who may change it, unless told otherwise. */
const room = (over: Partial<Around> = {}): Around => ({ editsRoom: () => true, inUse: () => false, left: () => Infinity, ...over });
const guest = room({ editsRoom: () => false });
const there = (id: string) => readAllFurniture().get(id);

/** A crate of this player's with so much iron in it. */
async function crate(units = 0): Promise<string> {
  const put = newCrate(() => ({ x: 5, z: 5 }), 7);
  if (typeof put === 'string') throw new Error(put);
  if (units > 0) await moveOre(put.id, 'in', 'iron', units, { left: () => Infinity, back: noOre() });
  return put.id;
}

beforeEach(() => {
  stores.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => arrived);
  [home, next] = [new Y.Doc(), new Y.Doc()];
  play(ann);
  for (const doc of [next, home]) {
    enter(doc);
    writeFurnitureItem(piece('sofa', 'sofa-back', { pos: { x: 4, z: 4 } }));
  }
  writeFurnitureItem(piece('chair', 'armchair-left'));
});

describe('a piece of furniture', () => {
  it('is picked up, carried and set down by who may change the room', async () => {
    const was = there('chair');
    expect(toPickUp(room())).toEqual(['chair']);
    expect(await pickUp('chair', room())).toEqual({ kind: 'armchair-left', id: 'chair', room: 'home' });
    expect([there('chair'), inArms()?.id, lastMove('Ann')]).toEqual([undefined, 'chair', 1]);
    // Nothing else fits in the arms with it.
    writeFurnitureItem(piece('lamp', 'lamp-table'));
    expect([await pickUp('lamp', room()), toPickUp(room())]).toEqual(['full', 'full']);
    expect(await setDown(here, room())).toEqual({ id: 'chair', what: { kind: 'armchair-left', id: 'chair', room: 'home' } });
    expect([there('chair'), inArms(), lastMove('Ann')]).toEqual([{ ...was, x: 3, z: -2, rot: 2 }, null, 2]);
    expect(await setDown(here, room())).toBe('empty');
  });

  it('gets a name of its own in another room, or where something else has its name', async () => {
    await pickUp('chair', room());
    enter(next);
    writeFurnitureItem(piece('chair', 'armchair-right'));
    const down = await setDown(here, room());
    if (typeof down === 'string') throw new Error(down);
    expect(down.id).toMatch(/^armchair-left-\w{6,10}$/);
    expect([there('chair')?.kind, there(down.id)?.kind]).toEqual(['armchair-right', 'armchair-left']);
    // Back home there is another of that name by now, too.
    await pickUp(down.id, room());
    enter(home);
    writeFurnitureItem(piece(down.id, 'lamp-table'));
    await setDown(here, room());
    expect([...readAllFurniture().values()].map(({ kind }) => kind).sort()).toEqual(['armchair-left', 'lamp-table', 'sofa-back']);
    // And there is one by now where it was picked up.
    await pickUp(down.id, room());
    writeFurnitureItem(piece(down.id, 'gift-box'));
    const again = await setDown(here, room()) as { id: string };
    expect([there(down.id)?.kind, there(again.id)?.kind]).toEqual(['gift-box', 'lamp-table']);
  });

  it('stays where it is, and says why', async () => {
    writeFurnitureItem(piece('fixed', 'armchair-left', { movable: false }));
    expect(['sofa', 'fixed', 'nothing'].map((id) => whyStays(id, room()))).toEqual(['big', 'big', 'gone']);
    expect([await pickUp('chair', guest), toPickUp(guest)]).toEqual(['not yours', 'not yours']);
    const busy = room({ inUse: (id) => id === 'chair' });
    expect([await pickUp('chair', busy), toPickUp(busy)]).toEqual(['in use', []]);
    full = true;
    expect([await pickUp('chair', room()), there('chair')?.kind]).toEqual(['unsaved', 'armchair-left']);
    full = false;
    arrived = false;
    expect([await pickUp('chair', room()), toPickUp(room())]).toEqual(['coming', 'coming']);
    arrived = true;
    enter(home, '');
    expect(whyStays('chair', room())).toBe('coming');
    enter(new Y.Doc(), 'bare');
    expect([toPickUp(room()), await pickUp('chair', room())]).toEqual(['bare', 'bare']);
    expect(inArms()).toBeNull();
  });

  it('is nowhere to be found for a guest in a room without any', () => {
    enter(next);
    expect(toPickUp(guest)).toEqual([]);
  });

  it('stays in the arms where it cannot go, and nothing is written', async () => {
    await pickUp('chair', room());
    const [pack, before] = [stores.get('ann-key')!.get('ssf-ore-pack'), Y.encodeStateVector(home)];
    expect([await setDown(here, guest), whyNotDown(guest)]).toEqual(['not yours', 'not yours']);
    expect([await setDown(() => null, room()), whyNotDown(room())]).toEqual(['no floor', null]);
    arrived = false;
    expect(await setDown(here, room())).toBe('coming');
    arrived = true;
    full = true;
    expect(await setDown(here, room())).toBe('unsaved');
    expect([inArms()?.id, stores.get('ann-key')!.get('ssf-ore-pack'), Y.encodeStateVector(home)]).toEqual(['chair', pack, before]);
    full = false;
    enter(new Y.Doc(), 'bare');
    expect(await setDown(here, room())).toBe('bare');
  });
});

it('is left where it is by a player who is in another room by the time that their pack is free', async () => {
  // (Another tab of the same browser is at it.)
  let free = () => {};
  vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { free = () => done(what()); }) } });
  enter(next);
  writeFurnitureItem(piece('chair', 'armchair-right'));
  enter(home);
  const [up] = [pickUp('chair', room()), enter(next)];
  free();
  expect([await up, inArms(), there('chair')?.kind]).toEqual(['gone', null, 'armchair-right']);
  enter(home);
  const chair = pickUp('chair', room());
  free();
  await chair;
  const [down] = [setDown(here, room()), enter(next)];
  free();
  expect([await down, inArms()?.id, readAllFurniture().size]).toEqual(['coming', 'chair', 2]);
});

describe('a crate', () => {
  it('goes with what is in it, whoever may open it, and stays its owner’s', async () => {
    const id = await crate(20);
    const said = crateOf(id)!.label;
    play(bo);
    expect([await pickUp(id, guest), toPickUp(guest)]).toEqual(['shut', 'not yours']);
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect(toPickUp(guest)).toEqual([id]);
    expect(await pickUp(id, guest)).toMatchObject({ kind: 'cargo-crate', crate: { ore: oreOf({ iron: 20 }) } });
    expect([crateOf(id), unitsInCrates(home)]).toMatchObject([{ stands: false, ore: noOre(), owes: noOre() }, 0]);
    enter(next);
    const down = await setDown(here, guest);
    if (typeof down === 'string') throw new Error(down);
    expect(down.id).toMatch(/^crate-\w{6,10}$/);
    expect(crateOf(down.id)).toMatchObject({ stands: true, ore: oreOf({ iron: 20 }), label: { ...said, opens: [bo] } });
    expect(unitsInCrates(next)).toBe(20);
    // Set down where it stood before it is the same one again.
    await pickUp(down.id, guest);
    expect(await setDown(here, guest)).toMatchObject({ id: down.id });
  });

  it('is too heavy with more in it than half of what it holds', async () => {
    const id = await crate(ARMS_UNITS + 1);
    expect([await pickUp(id, room()), toPickUp(room())]).toEqual(['heavy', ['chair']]);
    await moveOre(id, 'out', 'iron', 1, { left: () => Infinity, back: noOre() });
    expect(await pickUp(id, room())).toMatchObject({ id });
  });

  it('is only set down aboard a ship that can carry what is in it, but always where it was picked up', async () => {
    const id = await crate(12);
    const ship = room({ left: () => 11 });
    await pickUp(id, room());
    expect([whyNotDown(ship), whyNotDown(room({ left: () => 0 }))]).toEqual([null, null]);
    enter(next);
    expect([whyNotDown(ship), whyNotDown(room({ left: () => 12 }))]).toEqual(['load', null]);
    expect([await setDown(here, ship), inArms()?.id]).toEqual(['load', id]);
  });

  it('stays in the arms where there are as many as a room can take', async () => {
    const id = await crate();
    await pickUp(id, room());
    enter(next);
    const there = [];
    for (let i = 0; i < MAX_CRATES; i++) there.push(await crate());
    expect([whyNotDown(room()), await setDown(here, room())]).toEqual(['many', 'many']);
    // One of them is put away.
    deleteFurnitureItem(there[3]);
    expect(whyNotDown(room())).toBeNull();
  });
});

it('is done on the next visit, if the game was cut off before the room heard of it', async () => {
  const id = await crate(8);
  // This copy of the home never gets to anybody.
  const before = Y.encodeStateAsUpdate(home);
  await pickUp(id, room());
  home = new Y.Doc();
  Y.applyUpdate(home, before);
  enter(next);
  const down = await setDown(here, room()) as { id: string };
  // Nor does this one of the room next door.
  next = new Y.Doc();
  enter(next);
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  expect(crateOf(down.id)).toBeUndefined();
  settleMoves();
  expect([crateOf(down.id), there(down.id)]).toMatchObject([{ stands: true, ore: oreOf({ iron: 8 }) }, { x: 3, z: -2, rot: 2 }]);
  enter(home);
  expect(crateOf(id)).toMatchObject({ stands: true });
  settleMoves();
  expect(crateOf(id)).toMatchObject({ stands: false, ore: noOre(), owes: noOre() });
  // Once is enough, and not before the room's own state is there.
  expect(movesMade().moves.map(({ n }) => n)).toEqual([1, 2]);
  arrived = false;
  const other = new Y.Doc();
  enter(other, 'home');
  settleMoves();
  expect(lastMove('Ann')).toBe(0);
});
