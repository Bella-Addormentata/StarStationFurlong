// armsHere.ts tests: who may pick up what, where it can be set down again, what a pallet jack
// can do beyond that, and that the room's records follow, on the next visit too. (Several
// games at once: armsRandom.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
const tab = vi.hoisted(() => ({ has: true }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has }));

import { ARMS_UNITS, JACK } from './arms';
import { confirmMoves, getJack, isSettled, jackHere, jackInHand, letGo, pickUp, quoteFor, setDown, settleMoves, toPickUp, whyNotDown, whyStays, type Around } from './armsHere';
import type { Cargo, SomeCargo } from './cargo';
import { MAX_CRATES, type Place } from './crates';
import { bindCratesDoc, crateOf, drawerAt, noteCrateCount, unitsInCrates, whoFreighted } from './cratesDoc';
import { letOpen, moveCargo, newCrate, sendTo, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { claimDrawer } from './drawersHere';
import { goesWords, wayOf } from './freight';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc, buildRoomId } from './moduleBuildDoc';
import { bindMovesDoc, lastMove } from './movesDoc';
import { noOre, oreOf } from './ore';
import { cratedAll, inArms, movesMade, waysOver } from './orePack';
import { bindWarehouseDoc } from './warehouseDoc';
import { askShare } from './warehouseHere';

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
  bindWarehouseDoc(doc);
  bindMovesDoc(doc);
}
const piece = (id: string, kind: FurnitureItem['kind'], over: Partial<FurnitureItem> = {}): FurnitureItem => ({ id, kind, pos: { x: 1, z: 1 }, rot: 0, movable: true, ...over });
const here: FindSpot = () => ({ x: 3, z: -2, rot: 2 });
/** The room as it is for who may change it, unless told otherwise. */
const room = (over: Partial<Around> = {}): Around => ({ editsRoom: () => true, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false, ...over });
const guest = room({ editsRoom: () => false });
const there = (id: string) => readAllFurniture().get(id);
/** What was moved, and its room may not have for good. */
const news = () => movesMade().moves;

/** A crate of this player's with so much iron in it. */
async function crate(units = 0): Promise<string> {
  const put = newCrate(() => ({ x: 5, z: 5 }), 7);
  if (typeof put === 'string') throw new Error(put);
  if (units > 0) await moveCargo(put.id, 'in', 'iron', units, { left: () => Infinity, editsRoom: () => true, back: noOre() });
  return put.id;
}

beforeEach(() => {
  stores.clear();
  [full, arrived, tab.has] = [false, true, true];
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
    writeFurnitureItem(piece('computer', 'wall-computer', { pos: { x: 0, z: 6 } }));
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
    expect(await setDown(here, room())).toEqual({ id: 'chair', what: { kind: 'armchair-left', id: 'chair', room: 'home' }, came: false, got: noOre(), rest: noOre() });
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
    expect([...readAllFurniture().values()].map(({ kind }) => kind).sort()).toEqual(['armchair-left', 'lamp-table', 'sofa-back', 'wall-computer']);
    // And there is one by now where it was picked up.
    await pickUp(down.id, room());
    writeFurnitureItem(piece(down.id, 'gift-box'));
    const again = await setDown(here, room()) as { id: string };
    expect([there(down.id)?.kind, there(again.id)?.kind]).toEqual(['gift-box', 'lamp-table']);
  });

  it('stays where it is, and says why', async () => {
    writeFurnitureItem(piece('fixed', 'armchair-left', { movable: false }));
    writeFurnitureItem(piece('trunk', 'storage-trunk'));
    expect(['sofa', 'fixed', 'trunk', 'nothing'].map((id) => whyStays(id, room()))).toEqual(['big', 'fixed', 'fixed', 'gone']);
    expect([await pickUp('chair', guest), toPickUp(guest)]).toEqual(['not yours', 'not yours']);
    const busy = room({ inUse: (id) => id === 'chair' });
    expect([await pickUp('chair', busy), toPickUp(busy)]).toEqual(['in use', []]);
    for (const why of ['route', 'fixed'] as const) {
      const needed = room({ kept: (id) => (id === 'chair' ? why : null) });
      expect([await pickUp('chair', needed), toPickUp(needed)]).toEqual([why, []]);
    }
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

  it('stays if it is the one that has to stay, as a room without any would count as one that nobody has furnished', async () => {
    enter(new Y.Doc(), 'small');
    writeFurnitureItem(piece('stool', 'tiki-bar-stool'));
    expect([toPickUp(room()), await pickUp('stool', room()), await pickUp('stool', guest)]).toEqual([[], 'last', 'not yours']);
    // That is the same one for everybody…
    for (const [id, kind] of [['lamp', 'lamp-table'], ['chair', 'armchair-left'], ['table', 'gift-box']] as const) writeFurnitureItem(piece(id, kind));
    expect([toPickUp(room()), whyStays('chair', room())]).toEqual([['stool', 'lamp', 'table'], 'last']);
    // …or the computer on the wall, that nobody can take away, whatever it is called.
    writeFurnitureItem(piece('panel', 'wall-computer'));
    expect(toPickUp(room())).toEqual(['stool', 'lamp', 'chair', 'table']);
    // It is no crate, which may be put away as well, as long as there is something else, 🎁 nor
    // a sack, which is gone once somebody has what is in it, 🤝 nor a mat that two players swap
    // something on, and nobody carries those around.
    enter(new Y.Doc(), 'store');
    writeFurnitureItem(piece('stool', 'tiki-bar-stool'));
    writeFurnitureItem(piece('sack-a', 'gift-sack'));
    writeFurnitureItem(piece('mat-a', 'swap-mat'));
    const id = await crate();
    expect([toPickUp(room()), whyStays('sack-a', room()), whyStays('mat-a', room())]).toEqual([[id], 'fixed', 'fixed']);
    deleteFurnitureItem('stool');
    expect([toPickUp(room()), whyStays(id, room())]).toEqual([[], 'last']);
    // 🖼️ A poster and 🎉 a banner come down as crates are put away.
    writeFurnitureItem(piece('stool', 'tiki-bar-stool'));
    writeFurnitureItem(piece('a-banner', 'banner'));
    writeFurnitureItem(piece('a-poster', 'poster'));
    expect(whyStays('stool', room())).toBe('last');
  });

  it.each([false, true])('is not the last to leave, though two players take one each before they hear of each other (computer on the wall: %s)', async (computer) => {
    const [hers, theirs] = [new Y.Doc(), new Y.Doc()];
    enter(hers, 'small');
    for (const [id, kind] of [['chair', 'armchair-left'], ['stool', 'tiki-bar-stool']] as const) writeFurnitureItem(piece(id, kind));
    if (computer) writeFurnitureItem(piece('panel', 'wall-computer'));
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(hers));
    const took: string[] = [];
    for (const [who, doc, order] of [[ann, hers, ['stool', 'chair']], [bo, theirs, ['chair', 'stool']]] as const) {
      play(who);
      enter(doc, 'small');
      for (const id of order) if (typeof (await pickUp(id, room())) !== 'string') took.push(`${who.name} ${id}`);
    }
    expect(took).toEqual(computer ? ['Ann stool', 'Bo chair'] : ['Ann stool', 'Bo stool']);
    for (const [from, to] of [[hers, theirs], [theirs, hers]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    for (const doc of [hers, theirs]) {
      enter(doc, 'small');
      expect([...readAllFurniture().keys()]).toEqual([computer ? 'panel' : 'chair']);
    }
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
  expect([await down, inArms()?.id, readAllFurniture().size]).toEqual(['coming', 'chair', 3]);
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
    await moveCargo(id, 'out', 'iron', 1, { left: () => Infinity, editsRoom: () => true, back: noOre() });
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
    await setDown(here, room());
    // There is room for all else, however many there are.
    writeFurnitureItem(piece('chair', 'armchair-left'));
    await pickUp('chair', room());
    expect([whyNotDown(room()), await setDown(here, room())]).toMatchObject([null, { id: 'chair' }]);
  });
});

describe('🛢️ a gas can', () => {
  /** Ann's, with so much in it that Zoe put there before. */
  function can(inside: SomeCargo = {}): string {
    const put = newCrate(() => ({ x: 5, z: 5 }), 7, 'can');
    if (typeof put === 'string') throw new Error(put);
    noteCrateCount(put.id, 'zoe', { in: { ...noOre(), ...inside }, out: noOre() });
    return put.id;
  }

  it('takes a pallet jack, also an empty one, and goes with whoever may open it', async () => {
    const id = can({ hydrogen: 800 });
    const said = crateOf(id)!.label;
    expect([whyStays(id, room()), await pickUp(can(), room()), toPickUp(room())]).toEqual(['big', 'big', ['chair']]);
    play(bo);
    await getJack();
    expect(await pickUp(id, guest)).toBe('shut');
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect(await pickUp(id, guest)).toMatchObject({ kind: 'gas-can', id, crate: { ore: { ...noOre(), hydrogen: 800 } } });
    expect(inArms()).toMatchObject({ kind: JACK, load: { kind: 'gas-can', id, crate: { ore: { hydrogen: 800 } } } });
    expect(crateOf(id)).toMatchObject({ stands: false, ore: noOre(), owes: noOre() });
    enter(next);
    const down = await setDown(here, guest);
    if (typeof down === 'string') throw new Error(down);
    expect(down.id).toMatch(/^can-\w{6,10}$/);
    expect(crateOf(down.id)).toMatchObject({ stands: true, ore: { ...noOre(), hydrogen: 800 }, label: { ...said, opens: [bo] } });
    expect(readAllFurniture().get(down.id)).toMatchObject({ kind: 'gas-can', x: 3, z: -2 });
    await pickUp(down.id, guest);
    expect(await setDown(here, guest)).toMatchObject({ id: down.id });
  });

  it('is as much of a load for a ship as the ice that it came from', async () => {
    const id = can({ oxygen: 390 });
    await getJack();
    await pickUp(id, room());
    enter(next);
    const ship = (left: number): Around => room({ left: () => left });
    expect([whyNotDown(ship(19)), whyNotDown(ship(20)), await setDown(here, ship(19)), inArms()?.load?.id]).toEqual(['load', null, 'load', id]);
    expect(await setDown(here, ship(20))).toMatchObject({ what: { id } });
  });

  it('counts with the crates on the floor, and goes in no rack', async () => {
    const id = can({ water: 5 });
    await getJack();
    await pickUp(id, room());
    enter(next);
    writeFurnitureItem(piece('rack', 'cargo-rack', { pos: { x: -2, z: 0 } }));
    expect(quoteFor(inArms()!.load!, room())).toBe('');
    const there: string[] = [];
    for (let i = 0; i < MAX_CRATES; i++) there.push(i % 2 ? await crate() : can());
    expect([whyNotDown(room()), await setDown(here, room())]).toEqual(['many', 'many']);
    deleteFurnitureItem(there[2]);
    expect(await setDown(here, room())).toMatchObject({ what: { id } });
  });

  it('📮 that is sent somewhere goes along with anybody, and comes to be there', async () => {
    const id = can({ carbondioxide: 30 });
    sendTo(id, { station: 'moon', room: 'moon-dock', name: 'Moon base' }, 9);
    play(bo);
    const rider = room({ editsRoom: () => false, isAt: (place) => place.room === 'moon-dock' && buildRoomId() === 'next' });
    await getJack();
    await pickUp(id, rider);
    enter(next);
    const put = await setDown(here, rider);
    expect(put).toMatchObject({ came: true });
    expect(crateOf((put as { id: string }).id)).toMatchObject({ ore: { ...noOre(), carbondioxide: 30 }, label: { by: ann, came: bo } });
  });
});

describe('📮 a crate that is sent somewhere', () => {
  const cy = { key: 'cy-key', name: 'Cy' };
  const moon: Place = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
  const to = { ...moon, at: 9 };
  /** To somebody who can change nothing in either room, and `next` is where it goes. */
  const rider = room({ editsRoom: () => false, isAt: (place) => place.room === 'moon-dock' && buildRoomId() === 'next' });
  /** Ann's, for Bo, with so much in it, and sent there. */
  async function sentCrate(units = 20): Promise<string> {
    const id = await crate(units);
    letOpen(id, bo);
    sendTo(id, moon, 9);
    return id;
  }
  async function down(find: FindSpot = here): Promise<string> {
    const put = await setDown(find, rider);
    if (typeof put === 'string') throw new Error(put);
    return put.id;
  }

  it('goes along with anybody who can carry it, shut as it was, till it is there', async () => {
    const id = await sentCrate();
    const { label } = crateOf(id)!;
    play(cy);
    expect([whyStays(id, rider), toPickUp(rider)]).toEqual([null, [id]]);
    expect(await pickUp(id, rider)).toMatchObject({ id, crate: { label, ore: oreOf({ iron: 20 }) } });
    // Set down on the way it goes on from there, with whoever comes by next.
    expect(await setDown(here, rider)).toMatchObject({ id, came: false });
    expect(crateOf(id)).toMatchObject({ stands: true, label, ore: oreOf({ iron: 20 }) });
    play(bo);
    await pickUp(id, rider);
    await setDown(here, rider);
    play(cy);
    await pickUp(id, rider);
    enter(next);
    const put = await setDown(here, rider);
    expect(put).toMatchObject({ came: true, what: { crate: { label } } });
    const there = crateOf((put as { id: string }).id)!;
    expect(there).toMatchObject({ stands: true, ore: oreOf({ iron: 20 }) });
    expect(there.label).toEqual({ ...label, came: cy });
    // Now it is Ann's and Bo's again, and Cy may still move it.
    play({ key: 'dee-key', name: 'Dee' });
    expect(whyStays(there.id, rider)).toBe('shut');
    play(cy);
    expect(await pickUp(there.id, rider)).toMatchObject({ crate: { label: { ...label, to: { ...to, again: 1 } } } });
    const again = await down();
    expect([again, crateOf(again)?.label]).toEqual([there.id, { ...label, to: { ...to, again: 1 }, came: cy }]);
    // Bo has it with that, and it goes nowhere any more.
    play(bo);
    expect(await pickUp(again, rider)).toMatchObject({ crate: { label: { by: ann, at: 7, opens: [bo] } } });
    enter(home);
    const kept = await down();
    expect(crateOf(kept)?.label).toEqual({ by: ann, at: 7, opens: [bo] });
    play(cy);
    expect(whyStays(kept, rider)).toBe('shut');
  });

  it('is on its way again if whoever brought it takes it away from there', async () => {
    const id = await sentCrate();
    play(cy);
    await pickUp(id, rider);
    enter(next);
    await pickUp(await down(), rider);
    enter(home);
    const back = await down();
    expect(crateOf(back)?.label).toEqual({ by: ann, at: 7, opens: [bo], to: { ...to, again: 1 } });
  });

  it('has arrived without a word where its owner brings it themselves', async () => {
    const id = await sentCrate();
    await pickUp(id, rider);
    enter(next);
    const put = await setDown(here, rider);
    expect(put).toMatchObject({ came: false });
    const crate = crateOf((put as { id: string }).id)!;
    expect([crate.label, goesWords(crate)]).toEqual([{ by: ann, at: 7, opens: [bo], to, came: ann }, '']);
    // It is on no way any more, and nobody else's to move.
    play(cy);
    expect(whyStays((put as { id: string }).id, rider)).toBe('shut');
  });

  it('leaves a note of who took it where it stood, for its owner, and none of them or of any other crate', async () => {
    const [id, other] = [await sentCrate(), await crate()];
    const { label } = crateOf(id)!;
    letOpen(other, 'all');
    for (const [who, took] of [[ann, null], [bo, bo], [cy, cy], [ann, null]] as const) {
      play(who);
      await pickUp(id, rider);
      expect([who.name, whoFreighted('took', { id, label })]).toEqual([who.name, took]);
      await setDown(here, rider);
    }
    play(cy);
    await pickUp(other, rider);
    expect(home.getMap('crates').has(`took:${other}`)).toBe(false);
    // Nor of one that had arrived there.
    await setDown(here, rider);
    await pickUp(id, rider);
    enter(next);
    const there = await down();
    await pickUp(there, rider);
    expect(next.getMap('crates').has(`took:${there}`)).toBe(false);
  });

  it('leaves that note, and arrives, on the next visit where the last one was cut off in between', async () => {
    const id = await sentCrate();
    const label = crateOf(id)!.label;
    const lost = (doc: Y.Doc): Y.Doc => { const copy = new Y.Doc(); Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc)); return copy; };
    play(cy);
    // (Nobody ever hears of what is done in these copies of the two rooms.)
    enter(lost(home), 'home');
    await pickUp(id, rider);
    enter(lost(next), 'next');
    const there = await down();
    enter(home);
    expect(whoFreighted('took', { id, label })).toBeNull();
    settleMoves();
    expect([whoFreighted('took', { id, label }), crateOf(id)?.stands]).toEqual([cy, false]);
    enter(next);
    settleMoves();
    expect(crateOf(there)).toMatchObject({ stands: true, label: { ...label, came: cy }, ore: oreOf({ iron: 20 }) });
  });

  it('is known by the pack of whoever brought it to have arrived', async () => {
    const id = await sentCrate();
    const way = wayOf(crateOf(id)!.label);
    play(cy);
    await pickUp(id, rider);
    // (Set down on the way it has not.)
    await down();
    await pickUp(id, rider);
    expect(waysOver().size).toBe(0);
    enter(next);
    const there = await down();
    expect([...waysOver()]).toEqual([[way, { who: cy, again: 0 }]]);
    expect([cratedAll().crates.get(id)?.label, cratedAll().crates.get(there)?.label]).toEqual([{ by: ann, at: 7, opens: [bo], to }, { by: ann, at: 7, opens: [bo], to, came: cy }]);
  });

  it('🏬 goes in no rack that gives the room a share of what is not theirs to give', async () => {
    const bay: FindSpot = () => ({ x: 3, z: -2, rot: 2, bay: 'rack:1' });
    const id = await sentCrate();
    writeFurnitureItem(piece('rack', 'cargo-rack', { pos: { x: -2, z: 0 } }));
    play(cy);
    await pickUp(id, rider);
    expect([whyNotDown(rider, undefined, 'rack'), await setDown(bay, rider), await setDown(here, rider)]).toMatchObject([null, { id }, 'empty']);
    await pickUp(id, rider);
    askShare(10, true);
    expect([whyNotDown(rider, undefined, 'rack'), await setDown(bay, rider), inArms()?.id, whyNotDown(rider)]).toEqual(['share', 'share', id, null]);
    // It is for who may edit the room, who gives none, and for who may open the crate.
    expect(whyNotDown({ ...rider, editsRoom: () => true }, undefined, 'rack')).toBeNull();
    await setDown(here, rider);
    play(bo);
    await pickUp(id, rider);
    expect([whyNotDown(rider, undefined, 'rack'), await setDown(bay, rider)]).toMatchObject([null, { id }]);
  });
});

describe('🏬 a rack', () => {
  const bay = (no: number): FindSpot => () => ({ x: 3, z: -2, rot: 2, bay: `rack:${no}` });

  it('has a button for just what is in the crate: 5 beams are not 5 plates', () => {
    const told = (ore: Cargo): string => quoteFor({ kind: 'cargo-crate', id: 'crate-x', room: 'other', crate: { label: { by: ann, at: 1, opens: 'all' }, ore } }, room());
    expect(told({ ...noOre(), beam: 5 })).not.toBe(told({ ...noOre(), plate: 5 }));
  });

  it('takes a crate where it says, and on the floor of a full room none', async () => {
    await pickUp(await crate(5), room());
    writeFurnitureItem(piece('rack', 'cargo-rack', { pos: { x: -2, z: 0 } }));
    for (let i = 0; i < MAX_CRATES; i++) await crate();
    expect([whyNotDown(room()), whyNotDown(room(), undefined, 'rack'), await setDown(here, room()), inArms()?.kind]).toEqual(['many', null, 'many', 'cargo-crate']);
    const down = await setDown(bay(3), room());
    if (typeof down === 'string') throw new Error(down);
    const { id } = down;
    expect([there(id), crateOf(id)]).toMatchObject([{ kind: 'cargo-crate', x: -2.5, z: 0, rot: 0, bay: 'rack:3' }, { stands: true, ore: oreOf({ iron: 5 }) }]);
    // It takes no floor there: with one put away there is room for one again.
    expect(whyNotDown(room(), { kind: 'cargo-crate', id: 'x', room: 'home', crate: { label: crateOf(id)!.label, ore: noOre() } })).toBe('many');
    // And it is picked up from there like any other.
    expect(await pickUp(id, guest)).toMatchObject({ id, crate: { ore: oreOf({ iron: 5 }) } });
    expect(there(id)).toBeUndefined();
    // Not aboard a ship that can't carry what is in it, though.
    enter(next);
    writeFurnitureItem(piece('rack', 'cargo-rack', { pos: { x: -2, z: 0 } }));
    expect(await setDown(bay(3), room({ left: () => 4 }))).toBe('load');
  });

  it('has the crate stand on the floor where it was gone by the time that the room heard of it', async () => {
    const id = await crate();
    await pickUp(id, room());
    expect(await setDown(bay(1), room())).toMatchObject({ id });
    expect(there(id)).toEqual({ kind: 'cargo-crate', x: 3, z: -2, rot: 2, movable: true });
  });

  it('stays where it is with a crate in it, or on it, and goes with none', async () => {
    writeFurnitureItem(piece('rack', 'cargo-rack', { pos: { x: -2, z: 0 } }));
    writeFurnitureItem(piece('other', 'cargo-rack', { pos: { x: -2, z: 3 } }));
    const id = await crate();
    await getJack();
    expect([whyStays('rack', room()), toPickUp(room())]).toEqual([null, expect.arrayContaining(['rack', 'other'])]);
    await pickUp(id, room());
    await setDown(bay(5), room());
    expect([whyStays('rack', room()), await pickUp('rack', room()), whyStays('other', room())]).toEqual(['crates', 'crates', null]);
    expect(toPickUp(room())).toEqual(expect.not.arrayContaining(['rack']));
    expect(whyStays('rack', guest)).toBe('not yours');
    deleteFurnitureItem(id);
    expect(await pickUp('rack', room())).toMatchObject({ kind: 'cargo-rack', id: 'rack' });
    // It is too big for the arms.
    await setDown(here, room());
    await letGo(() => null);
    expect(whyStays('rack', room())).toBe('big');
  });
});

describe('a pallet jack', () => {
  const jack = { kind: JACK, id: expect.stringMatching(/^pallet-jack-\w{6,10}$/), room: 'home' };

  it('is there for whoever wants one and has their hands free', async () => {
    writeFurnitureItem(piece('lamp', 'lamp-table'));
    expect([jackInHand(), jackHere(), await getJack()]).toEqual([null, null, null]);
    expect([jackInHand(), inArms(), await getJack()]).toEqual([jack, jack, 'full']);
    await pickUp('sofa', room());
    expect(await getJack()).toBe('loaded');
    play(bo);
    await pickUp('chair', room());
    expect([await getJack(), jackInHand()]).toEqual(['full', null]);
    await setDown(here, room());
    full = true;
    expect([await getJack(), inArms()]).toEqual(['unsaved', null]);
    full = false;
    // It is for a guest, too, and in a room that nobody has furnished, or that isn't there yet.
    arrived = false;
    enter(new Y.Doc(), '');
    expect([await getJack(), jackInHand()?.room]).toEqual([null, 'nowhere']);
  });

  it('lifts what is too big for the arms, and what is not, one at a time', async () => {
    writeFurnitureItem(piece('trunk', 'storage-trunk'));
    writeFurnitureItem(piece('fixed', 'sofa-front', { movable: false }));
    await getJack();
    expect([toPickUp(room()), whyStays('trunk', room()), whyStays('fixed', room()), toPickUp(guest)]).toEqual([['sofa', 'chair'], 'fixed', 'fixed', 'not yours']);
    const was = there('sofa');
    expect(await pickUp('sofa', room())).toEqual({ kind: 'sofa-back', id: 'sofa', room: 'home' });
    expect([there('sofa'), inArms(), toPickUp(room()), await pickUp('chair', room())]).toEqual([undefined, { ...jack, load: { kind: 'sofa-back', id: 'sofa', room: 'home' } }, 'loaded', 'loaded']);
    expect(await setDown(here, guest)).toBe('not yours');
    // Set down there it is the same sofa again, and the jack is ready for the next one.
    expect(await setDown(here, room())).toMatchObject({ id: 'sofa', what: { kind: 'sofa-back' } });
    expect([there('sofa'), inArms(), await setDown(here, room()), whyNotDown(room())]).toEqual([{ ...was, x: 3, z: -2, rot: 2 }, jack, 'empty', 'empty']);
    await pickUp('chair', room());
    enter(next);
    const down = await setDown(here, room()) as { id: string };
    expect([there(down.id)?.kind, down.id, inArms()]).toEqual(['armchair-left', expect.stringMatching(/^armchair-left-\w{6,10}$/), jack]);
    // Where a sofa is all there is, a guest hears whose it is.
    deleteFurnitureItem(down.id);
    expect(toPickUp(guest)).toBe('not yours');
  });

  it('brings no fuel tank aboard a ship whose route flies on those it has', async () => {
    writeFurnitureItem(piece('tank', 'fuel-tank'));
    const flying = room({ barred: (kind) => kind === 'fuel-tank' });
    await getJack();
    await pickUp('tank', flying);
    expect([whyNotDown(flying), whyNotDown({ ...flying, editsRoom: () => false }), whyNotDown(room())]).toEqual(['route', 'not yours', null]);
    expect([await setDown(here, flying), inArms()?.load?.kind, there('tank')]).toEqual(['route', 'fuel-tank', undefined]);
    // It goes on carrying it until the route is paused, and then there is nothing against it.
    expect(await setDown(here, room())).toMatchObject({ id: 'tank' });
    await pickUp('sofa', flying);
    expect(await setDown(here, flying)).toMatchObject({ id: 'sofa' });
  });

  it('lifts a bunk bed as long as there is nothing in the drawers under it, and those go along in this room', async () => {
    writeFurnitureItem(piece('bunk', 'bunk-bed'));
    play(bo);
    claimDrawer('bunk:1');
    const { id } = drawerAt('bunk:1')!;
    const at = { left: () => Infinity, editsRoom: () => false, back: noOre() };
    await moveCargo(id, 'in', 'iron', 3, at);
    play(ann);
    await getJack();
    expect([whyStays('bunk', room()), toPickUp(room()), await pickUp('bunk', room()), whyStays('bunk', guest)]).toEqual(['drawers', ['sofa', 'chair'], 'drawers', 'not yours']);
    play(bo);
    await moveCargo(id, 'out', 'iron', 3, at);
    play(ann);
    expect(await pickUp('bunk', room())).toMatchObject({ kind: 'bunk-bed', id: 'bunk' });
    expect(crateOf(id)?.stands).toBe(false);
    await setDown(here, room());
    expect(drawerAt('bunk:1')).toMatchObject({ id, label: { by: bo } });
  });

  it('lifts a full crate, for whoever may open that', async () => {
    const id = await crate(40);
    play(bo);
    await getJack();
    expect([whyStays(id, guest), toPickUp(guest)]).toEqual(['shut', 'not yours']);
    play(ann);
    letOpen(id, 'all');
    expect(whyStays(id, room())).toBe('heavy');
    play(bo);
    expect(toPickUp(guest)).toEqual([id]);
    await pickUp(id, guest);
    expect(crateOf(id)).toMatchObject({ stands: false, ore: noOre(), owes: noOre() });
    enter(next);
    expect([whyNotDown(room({ left: () => 39 })), whyNotDown(room({ left: () => 40 }))]).toEqual(['load', null]);
    const down = await setDown(here, guest) as { id: string };
    expect(crateOf(down.id)).toMatchObject({ stands: true, ore: oreOf({ iron: 40 }), label: { by: ann, opens: 'all' } });
    expect(jackInHand()?.load).toBeUndefined();
  });

  it('lifts all that is in a crate which two players filled at the same time, though that is more than it holds', async () => {
    const id = await crate();
    letOpen(id, 'all');
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(home));
    await moveCargo(id, 'in', 'iron', 35, { left: () => Infinity, editsRoom: () => true, back: noOre() });
    play(bo);
    enter(other, 'home');
    await moveCargo(id, 'in', 'iron', 35, { left: () => Infinity, editsRoom: () => true, back: noOre() });
    Y.applyUpdate(home, Y.encodeStateAsUpdate(other));
    enter(home);
    expect(crateOf(id)?.ore).toEqual(oreOf({ iron: 70 }));
    await getJack();
    await pickUp(id, guest);
    expect(jackInHand()?.load?.crate?.ore).toEqual(oreOf({ iron: 70 }));
    enter(next);
    const down = await setDown(here, guest) as { id: string };
    expect(crateOf(down.id)?.ore).toEqual(oreOf({ iron: 70 }));
  });

  it('stands in the room once its player lets go of it, and anybody can take it', async () => {
    await getJack();
    const { id } = inArms()!;
    expect(await letGo(here)).toBe('stands');
    expect([inArms(), there(id), jackHere()]).toEqual([null, { kind: JACK, x: 3, z: -2, rot: 2, movable: true, y: undefined }, id]);
    play(bo);
    expect([toPickUp(guest), await pickUp(id, guest), jackHere(), inArms()]).toEqual([[id], { kind: JACK, id, room: 'home' }, null, { kind: JACK, id, room: 'home' }]);
    // There is no taking of a second one, nor any lifting of one with another.
    writeFurnitureItem(piece('other', JACK));
    expect([whyStays('other', room()), await pickUp('other', room()), jackHere()]).toEqual(['second', 'second', 'other']);
  });

  it('is put away where it can’t stand: there is one already, or no floor, or no furniture yet', async () => {
    const again = async (find: FindSpot = here) => { await getJack(); return [await letGo(find), inArms(), jackHere()]; };
    expect(await again(() => null)).toEqual(['away', null, null]);
    writeFurnitureItem(piece('other', JACK));
    expect(await again()).toEqual(['away', null, 'other']);
    deleteFurnitureItem('other');
    enter(new Y.Doc(), 'bare');
    expect([await again(), readAllFurniture().size]).toEqual([['away', null, null], 0]);
    enter(home);
    arrived = false;
    expect(await again()).toEqual(['away', null, null]);
    arrived = true;
    expect(readAllFurniture().size).toBe(3);
    expect(await letGo(here)).toBe('away');
  });

  it('is put away beside one that the room had never heard of, as the game was cut off', async () => {
    const before = Y.encodeStateAsUpdate(home);
    await getJack();
    expect(await letGo(here)).toBe('stands');
    const first = jackHere();
    home = new Y.Doc();
    Y.applyUpdate(home, before);
    enter(home);
    expect(jackHere()).toBeNull();
    await getJack();
    expect([await letGo(here), jackHere(), inArms()]).toEqual(['away', first, null]);
    expect([...readAllFurniture().values()].filter(({ kind }) => kind === JACK)).toHaveLength(1);
  });

  it('stays in the hands as long as there is something on it, or that can’t be written down', async () => {
    await getJack();
    await pickUp('sofa', room());
    expect([await letGo(here), inArms()?.load?.id]).toEqual(['loaded', 'sofa']);
    await setDown(here, room());
    full = true;
    expect([await letGo(here), jackInHand()]).toEqual(['unsaved', jack]);
  });

  it('is got, loaded and let go in the tab that has the player’s arms, and in no other', async () => {
    tab.has = false;
    expect([await getJack(), inArms()]).toEqual(['elsewhere', null]);
    tab.has = true;
    await getJack();
    tab.has = false;
    expect([toPickUp(room()), await pickUp('sofa', room()), await letGo(here)]).toEqual(Array(3).fill('elsewhere'));
    expect([inArms(), there('sofa')?.kind]).toEqual([jack, 'sofa-back']);
    tab.has = true;
    await pickUp('sofa', room());
    tab.has = false;
    expect([whyNotDown(room()), await setDown(here, room()), await letGo(here), inArms()?.load?.id]).toEqual([...Array(3).fill('elsewhere'), 'sofa']);
  });

  it('is what is left in a room, too: the last thing there stays', async () => {
    enter(new Y.Doc(), 'small');
    writeFurnitureItem(piece('other', JACK));
    expect([await pickUp('other', guest), toPickUp(guest)]).toEqual(['last', []]);
    writeFurnitureItem(piece('stool', 'tiki-bar-stool'));
    expect(await pickUp('other', guest)).toMatchObject({ kind: JACK });
    expect([toPickUp(room()), whyStays('stool', room())]).toEqual([[], 'last']);
  });

  it('goes away with a player who is in another room by the time that their pack is free', async () => {
    await getJack();
    let free = () => {};
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { free = () => done(what()); }) } });
    const [left] = [letGo(here), enter(next)];
    free();
    expect([await left, inArms(), readAllFurniture().size]).toEqual(['away', null, 2]);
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

it('may go out of the pack once the room has it for good, and no sooner', async () => {
  let clock = 1e6;
  const asked: string[] = [];
  const ask = async (says: boolean | Error, later = 6_000): Promise<string[]> => {
    await confirmMoves(async () => { asked.push(news().map(({ n }) => n).join()); if (says instanceof Error) throw says; return says; }, clock += later);
    return news().map(({ n, room: at }) => `${n} ${at}`);
  };
  await pickUp('chair', room());
  enter(next);
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  await setDown(here, room());
  // Not what another room has yet to say, nor on a copy of this one from before.
  arrived = false;
  expect(await ask(true)).toEqual(['1 home', '2 next']);
  arrived = true;
  expect(asked).toEqual([]);
  // The room may not have it, or nobody may be there to say so.
  for (const says of [false, new Error('gone')]) expect(await ask(says)).toEqual(['1 home', '2 next']);
  // It isn't asked all the time.
  expect(await ask(true, 1_000)).toEqual(['1 home', '2 next']);
  expect(await ask(true)).toEqual(['1 home']);
  expect(await ask(true)).toEqual(['1 home']);
  expect(asked).toEqual(['1,2', '1,2', '1,2']);
  // Back home, in a copy that never heard of it, that is done first.
  home = new Y.Doc();
  enter(home);
  for (const [id, kind] of [['sofa', 'sofa-back'], ['chair', 'armchair-left']] as const) writeFurnitureItem(piece(id, kind));
  expect(await ask(true)).toEqual(['1 home']);
  settleMoves();
  expect([await ask(true), there('chair')]).toEqual([[], undefined]);
});

it('is asked about once at a time, and what is moved meanwhile stays on the list', async () => {
  let say: (kept: boolean) => void = () => undefined;
  const kept = vi.fn(() => new Promise<boolean>((resolve) => { say = resolve; }));
  await pickUp('chair', room());
  const first = confirmMoves(kept, 9e6);
  await confirmMoves(kept, 9e6 + 60_000);
  expect(kept).toHaveBeenCalledOnce();
  await setDown(here, room());
  writeFurnitureItem(piece('lamp', 'lamp-table'));
  await pickUp('lamp', room());
  say(true);
  await first;
  expect(news().map(({ n, id }) => `${n} ${id}`)).toEqual(['2 chair', '3 lamp']);
});

it('asks for all that was written by whoever did it, a tab that is closed by now, too', async () => {
  home.clientID = 40;
  await pickUp('chair', room());
  const other = Object.assign(new Y.Doc(), { clientID: 41 });
  Y.applyUpdate(other, Y.encodeStateAsUpdate(home));
  enter(other, 'home');
  const asked: Array<readonly number[]> = [];
  for (const says of [false, true]) await confirmMoves(async (others) => { asked.push(others); return says; }, 2e7 + asked.length * 6_000);
  expect([asked, news()]).toEqual([[[40], [40]], []]);
});

it('stays on the list if it is undone by the time that somebody says that the room has it', async () => {
  home.clientID = 40;
  const theirs = Object.assign(new Y.Doc(), { clientID: 41 });
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(home));
  await pickUp('chair', room());
  // Bo has lost touch, and moves it in edit mode. That gets here with the answer.
  enter(theirs, 'home');
  writeFurnitureItem(piece('chair', 'armchair-left', { pos: { x: 7, z: 7 } }));
  enter(home);
  const answer = async () => { Y.applyUpdate(home, Y.encodeStateAsUpdate(theirs)); return true; };
  await confirmMoves(answer, 3e7);
  expect([there('chair')?.x, news().map(({ n }) => n)]).toEqual([7, [1]]);
  settleMoves();
  await confirmMoves(answer, 3e7 + 6_000);
  expect([there('chair'), inArms()?.id, news()]).toEqual([undefined, 'chair', []]);
});

it('is all for the tab that has the player’s arms, and another one leaves it alone', async () => {
  const before = Y.encodeStateAsUpdate(home);
  await pickUp('chair', room());
  expect(isSettled()).toBe(false);
  // The other tab never heard of it.
  home = new Y.Doc();
  Y.applyUpdate(home, before);
  enter(home);
  writeFurnitureItem(piece('lamp', 'lamp-table'));
  tab.has = false;
  settleMoves();
  const kept = vi.fn(async () => true);
  await confirmMoves(kept, 4e7);
  expect([there('chair')?.kind, news().length, kept.mock.calls.length]).toEqual(['armchair-left', 1, 0]);
  expect([toPickUp(room()), await pickUp('lamp', room()), whyNotDown(room()), await setDown(here, room())]).toEqual(Array(4).fill('elsewhere'));
  // It gets them, and does what is left to do.
  tab.has = true;
  expect([toPickUp(room()), whyNotDown(room()), whyNotDown(guest)]).toEqual(['full', null, 'not yours']);
  settleMoves();
  expect([there('chair'), isSettled()]).toEqual([undefined, false]);
  await confirmMoves(kept, 4e7);
  expect([news(), kept.mock.calls.length, isSettled()]).toEqual([[], 1, true]);
  // What is left to say in a room that the player is no longer in holds nobody up.
  await setDown(here, room());
  expect([isSettled(), (enter(next), isSettled())]).toEqual([false, true]);
});

it('does not bring back what somebody else has picked up since, though nobody has it for good yet', async () => {
  await pickUp('chair', room());
  await setDown(here, room());
  play(bo);
  await pickUp('chair', room());
  play(ann);
  settleMoves();
  expect([there('chair'), movesMade().moves.map(({ n }) => n)]).toEqual([undefined, [2]]);
  // Nor does it take away what they have set down again.
  play(bo);
  await setDown(() => ({ x: 6, z: 6 }), room());
  play(ann);
  settleMoves();
  expect(there('chair')).toMatchObject({ x: 6, z: 6 });
  // But what of it nobody ever heard of is done, though somebody else moved it before.
  const before = Y.encodeStateAsUpdate(home);
  await pickUp('chair', room());
  home = new Y.Doc();
  Y.applyUpdate(home, before);
  enter(home);
  expect(there('chair')).toBeDefined();
  settleMoves();
  expect([there('chair'), inArms()?.id]).toEqual([undefined, 'chair']);
});
