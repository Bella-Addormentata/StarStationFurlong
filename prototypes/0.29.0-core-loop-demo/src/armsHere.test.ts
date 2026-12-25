// armsHere.ts tests: who may pick up what, where it can be set down again, and that the room's
// records follow, on the next visit too. (Several games at once: armsRandom.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { ARMS_UNITS } from './arms';
import { confirmMoves, pickUp, setDown, settleMoves, toPickUp, whyNotDown, whyStays, type Around } from './armsHere';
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
/** What was moved, and its room may not have for good. */
const news = () => movesMade().moves.filter(({ kept }) => !kept);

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
    expect([...readAllFurniture().values()].map(({ kind }) => kind).sort()).toEqual(['armchair-left', 'lamp-table', 'sofa-back', 'wall-computer']);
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
    // It is no crate, which may be put away as well, as long as there is something else.
    enter(new Y.Doc(), 'store');
    writeFurnitureItem(piece('stool', 'tiki-bar-stool'));
    const id = await crate();
    expect(toPickUp(room())).toEqual([id]);
    deleteFurnitureItem('stool');
    expect([toPickUp(room()), whyStays(id, room())]).toEqual([[], 'last']);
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

it('asks for all that was written by whoever did it, the player’s other tab, too', async () => {
  home.clientID = 40;
  await pickUp('chair', room());
  // Another tab, that did not hear of that, does it as well, and then sets it down.
  const tab = Object.assign(new Y.Doc(), { clientID: 41 });
  enter(tab, 'home');
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  settleMoves();
  await setDown(here, room());
  Y.applyUpdate(home, Y.encodeStateAsUpdate(tab));
  enter(home);
  const asked: Array<readonly number[]> = [];
  for (const says of [false, true]) await confirmMoves(async (others) => { asked.push(others); return says; }, 2e7 + asked.length * 6_000);
  expect([asked, news()]).toEqual([[[41], [41]], []]);
  // Somebody has it by now: it does not come back.
  play(bo);
  await pickUp('chair', room());
  play(ann);
  settleMoves();
  expect(there('chair')).toBeUndefined();
});

it('is done again if the player’s other tab turns up with what it knew of before, and has the last word', async () => {
  home.clientID = 40;
  const tab = Object.assign(new Y.Doc(), { clientID: 41 });
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(home));
  await pickUp('chair', room());
  // The other tab lost touch. It knows what the pack knows by then, and no more after that.
  enter(tab, 'home');
  settleMoves();
  enter(home);
  await setDown(here, room());
  await confirmMoves(async () => true, 3e7);
  expect([news(), there('chair')?.x]).toEqual([[], 3]);
  Y.applyUpdate(home, Y.encodeStateAsUpdate(tab));
  expect(there('chair')).toBeUndefined();
  settleMoves();
  expect(there('chair')).toMatchObject({ x: 3, z: -2, rot: 2 });
  // And the room has to have it for good once more.
  expect(news().map(({ n }) => n)).toEqual([2]);
  await confirmMoves(async () => true, 3e7 + 6_000);
  expect(news()).toEqual([]);
});

it('is asked about once more if it was done again while somebody was asked about it', async () => {
  home.clientID = 40;
  const tab = Object.assign(new Y.Doc(), { clientID: 41 });
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(home));
  await pickUp('chair', room());
  enter(tab, 'home');
  settleMoves();
  enter(home);
  await setDown(here, room());
  let say: (kept: boolean) => void = () => undefined;
  const first = confirmMoves(() => new Promise<boolean>((resolve) => { say = resolve; }), 4e7);
  Y.applyUpdate(home, Y.encodeStateAsUpdate(tab));
  settleMoves();
  // (That was said of what is not there any more.)
  say(true);
  await first;
  expect([news().map(({ n }) => n), there('chair')?.x]).toEqual([[2], 3]);
  await confirmMoves(async () => true, 4e7 + 6_000);
  expect(news()).toEqual([]);
});

it('waits its turn where another tab is at the pack, and finds out then what is left to do', async () => {
  const before = Y.encodeStateAsUpdate(home);
  await pickUp('chair', room());
  home = new Y.Doc();
  Y.applyUpdate(home, before);
  enter(home);
  const turns: Array<() => void> = [];
  vi.stubGlobal('navigator', { locks: { request: async (_: string, what: () => unknown) => { await new Promise<void>((go) => { turns.push(go); }); return what(); } } });
  settleMoves();
  settleMoves();
  expect([there('chair')?.kind, turns.length, movesMade().moves.map(({ again }) => again)]).toEqual(['armchair-left', 2, [undefined]]);
  for (const go of turns) { go(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
  expect([there('chair'), movesMade().moves.map(({ again }) => again)]).toEqual([undefined, [1]]);
  // Or the player is on their way to another room by then, whose state is still to come.
  home = new Y.Doc();
  Y.applyUpdate(home, before);
  enter(home);
  settleMoves();
  arrived = false;
  turns[2]();
  for (let i = 0; i < 3; i++) await Promise.resolve();
  expect(there('chair')).toBeDefined();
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
