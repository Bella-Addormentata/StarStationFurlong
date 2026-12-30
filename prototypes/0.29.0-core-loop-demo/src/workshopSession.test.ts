// workshopSession.ts tests: a press at the workshop takes ore out of the
// player's own pack and puts what it makes with the room's materials, as far as
// the ship around it can carry them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindCratesDoc, unitsInCrates } from './cratesDoc';
import { settleMade } from './cratesHere';
import { ROOM_STATE_WAIT_MS, roomStateIn, setRoomStateArrivedCheck } from './croupier';
import { stillShort } from './moduleBuild';
import { MAX_BUILD_SCAN, addMaterials, bindModuleBuildDoc, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { lengthSteps } from './moduleSize';
import { oreOf } from './ore';
import type { OreCount } from './ore';
import { readPack } from './orePack';
import { piecesFor } from './skills';
import { oreSaved, skillLevel } from './skillsHere';
import type { WorkshopTo } from './workshopScreen';
import { pressWorkshop } from './workshopSession';
import { asCargo } from './cargo';
import { CRATE_LIMIT } from './crates';
import { newCrate } from './cratesHere';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { crateOf, noteCrateCount } from './cratesDoc';
import { bindWarehouseDoc } from './warehouseDoc';
import { noOre } from './ore';
import { noMaterials } from './moduleBuild';

vi.mock('./deviceFocus', () => ({ deviceFocus: {} }));

const store = new Map<string, string>();
let full = false;
/** The tab that has the pack is done with it. Nobody has it at first. */
let letGo: () => void;
let free: Promise<void>;
const hold = () => { free = new Promise<void>((resolve) => { letGo = resolve; }); };

afterEach(() => {
  setRoomStateArrivedCheck(() => true);
  vi.useRealTimers();
});

beforeEach(() => {
  full = false;
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
  free = Promise.resolve();
  vi.stubGlobal('navigator', { locks: { request: (_name: string, run: () => unknown) => free.then(run) } });
  carry({ iron: 7, silica: 4 });
  bindModuleBuildDoc(new Y.Doc(), 'home');
});

/** A press in a module that is no ship, or in one that can carry so much. */
const press = (act: Parameters<typeof pressWorkshop>[0], left = Infinity, to?: WorkshopTo) => pressWorkshop(act, () => left, to).then(saysMade);
/** What it says of what was made, without what was learned by it, which has a test of its own. */
const saysMade = (done: Awaited<ReturnType<typeof pressWorkshop>>) => done && { ...done, line: done.line.replace(/\. METALWORK \d+$/, '') };
const carry = (ore: Partial<OreCount>) => store.set('ssf-ore-pack', JSON.stringify(ore));
const stock = () => {
  const { beam, insulation, plate, copper } = readRoomBuilds().stock;
  return [beam, insulation, plate, copper];
};
const copyOf = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};
const meet = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
};

describe('a press at the workshop', () => {
  it('makes one, or all the pack has ore for, and leaves the rest of the ore', async () => {
    expect(await press('beam:one')).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    expect(readPack()).toEqual(oreOf({ iron: 5, silica: 4 }));
    expect(await press('beam:all')).toEqual({ made: 'beam', line: '+2 STEEL BEAMS' });
    expect(await press('insulation:all')).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET' });
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 1 }));
    expect(stock()).toEqual([3, 1, 0, 0]);
  });

  it('📈 is learned from, and costs less ore as they get better at it', async () => {
    const makes = async (act: Parameters<typeof pressWorkshop>[0], left = Infinity) => (await pressWorkshop(act, () => left))?.line;
    carry({ iron: 24 });
    expect([await makes('beam:one'), await makes('beam:all')]).toEqual(['+1 STEEL BEAM. METALWORK 1', '+11 STEEL BEAMS. METALWORK 11']);
    expect([skillLevel('metalwork'), oreSaved().toFixed(3)]).toEqual([11, '0.022']);
    // Somebody at 50: every tenth costs no ore, however they are made.
    store.set('ssf-skills', JSON.stringify({ metalwork: piecesFor(50), assembly: 0, saved: 0 }));
    carry({ iron: 20, anorthite: 30 });
    expect([await makes('beam:all'), readPack().iron, oreSaved().toFixed(3)]).toEqual(['+11 STEEL BEAMS', 0, '0.100']);
    let plates = 0;
    while (readPack().anorthite >= 3) {
      expect(await makes('plate:one')).toMatch(/^\+1 HULL PLATE/);
      plates++;
    }
    expect([plates, stock()[2], readPack().anorthite]).toEqual([11, 11, 0]);
    // The ship has room for one more, so it is one.
    carry({ iron: 20 });
    expect([await makes('beam:all', 1), stock()[0]]).toEqual(['+1 STEEL BEAM', 24]);
    // And what can't be saved is not learned from either.
    const before = store.get('ssf-skills');
    full = true;
    expect([await makes('beam:one'), store.get('ssf-skills') === before]).toEqual(['YOUR PACK CANNOT BE SAVED HERE', true]);
  });

  it('makes pipes of copper ore', async () => {
    carry({ iron: 1, silica: 0, copper: 33 });
    expect(await press('copper:all')).toEqual({ made: 'copper', line: '+16 COPPER PIPES' });
    expect(readPack()).toEqual(oreOf({ iron: 1, copper: 1 }));
    expect(stock()).toEqual([0, 0, 0, 16]);
  });

  it('makes no more than the ship around it can carry, beside what a build there waits for', async () => {
    const ship = new Y.Doc();
    bindModuleBuildDoc(ship, 'home');
    carry({ iron: 40, silica: 6 });
    expect(await press('beam:all', 7)).toEqual({ made: 'beam', line: '+7 STEEL BEAMS' });
    for (const act of ['beam:one', 'insulation:all'] as const) expect(await press(act, 0)).toEqual({ made: null, line: 'THE SHIP CAN CARRY NO MORE' });
    expect([readPack(), stock()]).toEqual([oreOf({ iron: 26, silica: 6 }), [7, 0, 0, 0]]);
    // It is to be made longer, and needs more beams for that than there are: those still come aboard.
    const [dims, to] = [{ cols: 1, rows: 2 }, { cols: 1, rows: 4 }];
    startModuleBuild({ kind: 'longer', roomId: 'home', name: 'Bus', dims, to, end: 'y+', steps: lengthSteps(dims, to) }, 5);
    const { beam } = stillShort(readRoomBuilds());
    expect(beam).toBeGreaterThan(1);
    expect(await press('beam:one', 0)).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    expect(await press('beam:all', 0)).toEqual({ made: 'beam', line: `+${beam - 1} STEEL BEAMS` });
    expect([stock()[0], stillShort(readRoomBuilds()).beam]).toEqual([7 + beam, 0]);
    expect(await press('beam:all', 1)).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    // But it goes on with nothing, whatever it is short of, once the ship has more records than one read takes.
    carry({ iron: 0, silica: 9 });
    expect(await press('insulation:one', 0)).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET' });
    for (let i = 0; i < MAX_BUILD_SCAN; i++) ship.getMap('moduleBuild').set(`junk:${i}`, 0);
    expect(await press('insulation:one', 0)).toEqual({ made: null, line: 'THE SHIP CAN CARRY NO MORE' });
  });

  it.each([
    ['made the last beam that it can', {}],
    ['put the last ore in a crate that it can', { crates: { 'crate-a': { in: { iron: 1 }, out: {}, room: 'home', label: { by: { key: 'ann', name: 'Ann' }, at: 1, opens: [] } } } }],
  ])('makes nothing more either where another tab of the same player %s a moment ago', async (_, crated) => {
    const enter = (doc: Y.Doc): void => { bindModuleBuildDoc(doc, 'home'); bindCratesDoc(doc); };
    const left = (): number => 25 - stock()[0] - unitsInCrates();
    const ship = new Y.Doc();
    enter(ship);
    addMaterials({ beam: 24, insulation: 0, plate: 0, copper: 0 });
    const other = copyOf(ship);
    carry({ iron: 4, silica: 0 });
    if (Object.keys(crated).length === 0) {
      expect(await pressWorkshop('beam:one', left)).toMatchObject({ made: 'beam' });
    } else {
      store.set('ssf-ore-pack', JSON.stringify({ iron: 3, id: 'pack', ...crated }));
    }
    const { iron } = readPack();
    enter(other);
    expect(left()).toBe(1);
    expect(await pressWorkshop('beam:one', left)).toEqual({ made: null, line: 'THE SHIP CAN CARRY NO MORE' });
    expect([readPack().iron, left()]).toEqual([iron, 0]);
  });

  it('adds to what there was before', async () => {
    addMaterials({ beam: 4, plate: 6, insulation: 0, copper: 2 });
    await press('beam:all');
    expect(stock()).toEqual([7, 0, 6, 2]);
  });

  it('never spends the same ore twice, however fast the presses come', async () => {
    const both = await Promise.all([press('beam:all'), press('beam:all')]);
    expect(both.map((done) => done?.made ?? null)).toEqual(['beam', null]);
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 4 }));
    expect(stock()).toEqual([3, 0, 0, 0]);
  });

  it('makes nothing without the ore', async () => {
    carry({ iron: 1, silica: 2 });
    expect(await press('beam:one')).toBeNull();
    expect(await press('insulation:all')).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 2 }));
  });

  it("waits for the room's own state, however long that takes, and takes no ore meanwhile", async () => {
    let here = false;
    setRoomStateArrivedCheck(() => here);
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(roomStateIn()).toBe(false);
    expect(await press('beam:all')).toMatchObject({ made: null });
    // The tables stop waiting then, and run on the copy there is.
    vi.setSystemTime(Date.now() + ROOM_STATE_WAIT_MS);
    expect(roomStateIn()).toBe(true);
    expect(await press('beam:all')).toMatchObject({ made: null });
    expect(readPack()).toEqual(oreOf({ iron: 7, silica: 4 }));
    expect(stock()).toEqual([0, 0, 0, 0]);
    here = true;
    expect(await press('beam:all')).toMatchObject({ made: 'beam' });
  });

  it('gives nothing for ore it could not take out of the pack', async () => {
    full = true;
    expect(await press('beam:all')).toMatchObject({ made: null });
    expect(stock()).toEqual([0, 0, 0, 0]);
  });

  it.each([
    ['is in another room', () => bindModuleBuildDoc(new Y.Doc(), 'annex')],
    ['has left the room and is in none yet', (home: Y.Doc) => home.destroy()],
  ])('is off when the player %s by the time the pack is free', async (_, leave) => {
    const home = new Y.Doc();
    bindModuleBuildDoc(home, 'home');
    hold();
    const pressed = press('beam:all');
    leave(home);
    letGo();
    expect(await pressed).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(home.getMap('moduleBuild').size).toBe(0);
    expect(readPack()).toEqual(oreOf({ iron: 7, silica: 4 }));
  });

  it('works in no room at all, for as long as the page is open', async () => {
    bindModuleBuildDoc(new Y.Doc());
    await press('beam:one');
    await press('beam:one');
    expect(stock()).toEqual([2, 0, 0, 0]);
    bindModuleBuildDoc(new Y.Doc());
    await press('beam:one');
    expect(stock()).toEqual([1, 0, 0, 0]);
  });
});

describe('what was made', () => {
  it('is all there after two tabs of a player each made some before they heard of each other', async () => {
    // Either tab's record may be the one that stays: whoever has the higher id.
    for (const [first, second] of [[1, 2], [2, 1]]) {
      carry({ iron: 4, silica: 0 });
      const [a, b] = [new Y.Doc(), new Y.Doc()];
      [a.clientID, b.clientID] = [first, second];
      for (const doc of [a, b]) {
        bindModuleBuildDoc(doc, 'home');
        expect(await press('beam:one')).toMatchObject({ made: 'beam' });
      }
      expect(readPack().iron).toBe(0);
      meet(a, b);
      for (const doc of [a, b]) {
        bindModuleBuildDoc(doc, 'home');
        settleMade();
      }
      meet(a, b);
      for (const doc of [a, b]) {
        bindModuleBuildDoc(doc, 'home');
        expect(stock()).toEqual([2, 0, 0, 0]);
      }
    }
  });

  it('is still there after more is made on an older copy of the room, or when a press was cut short', async () => {
    const room = new Y.Doc();
    bindModuleBuildDoc(room, 'home');
    await press('beam:one');
    const older = copyOf(room);
    await press('beam:one'); // never got out before the page was closed
    bindModuleBuildDoc(older, 'home');
    expect(stock()).toEqual([1, 0, 0, 0]);
    settleMade();
    expect(stock()).toEqual([2, 0, 0, 0]);
    await press('insulation:one');
    meet(room, older);
    settleMade();
    expect(stock()).toEqual([2, 1, 0, 0]);
  });

  it('is counted once, in the room it was made for, and never on a copy from before', async () => {
    const [home, annex] = [new Y.Doc(), new Y.Doc()];
    bindModuleBuildDoc(home, 'home');
    await press('beam:one');
    const before = Y.encodeStateVector(home);
    settleMade();
    expect(Y.encodeStateVector(home)).toEqual(before);
    bindModuleBuildDoc(annex, 'annex');
    settleMade();
    expect(annex.getMap('moduleBuild').size).toBe(0);
    setRoomStateArrivedCheck(() => false);
    bindModuleBuildDoc(new Y.Doc(), 'home');
    settleMade();
    expect(stock()).toEqual([0, 0, 0, 0]);
  });
});

describe('🛠️ into a crate of the player’s own', () => {
  const into = (act: Parameters<typeof pressWorkshop>[0], left = Infinity) => press(act, left, 'crate');
  beforeEach(() => {
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindModuleBuildDoc(doc, 'home');
    bindCratesDoc(doc);
    bindWarehouseDoc(doc);
    writeFurnitureItem({ id: 'shop', kind: 'workshop', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  });
  const crate = (): string => (newCrate(() => ({ x: 3, z: 3 })) as { id: string }).id;

  it('goes what they make, which stays theirs, and nothing without one', async () => {
    expect(await into('beam:all')).toEqual({ made: null, line: 'PUT A CRATE OF YOUR OWN DOWN HERE FIRST' });
    const id = crate();
    expect(await into('beam:one')).toEqual({ made: 'beam', line: '+1 STEEL BEAM, IN YOUR CRATE' });
    expect(await into('beam:all')).toEqual({ made: 'beam', line: '+2 STEEL BEAMS, IN YOUR CRATE' });
    expect(await into('insulation:all')).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET, IN YOUR CRATE' });
    expect(await into('insulation:all')).toBeNull();
    expect([crateOf(id)!.ore, readPack(), stock()]).toEqual([asCargo({ ...noMaterials(), beam: 3, insulation: 1 }), oreOf({ iron: 1, silica: 1 }), [0, 0, 0, 0]]);
  });

  it('goes no more than fits, or than the ship around it can carry', async () => {
    const id = crate();
    noteCrateCount(id, 'before', { in: oreOf({ ice: CRATE_LIMIT - 2 }), out: noOre() });
    carry({ iron: 20 });
    expect(await into('beam:all', 0)).toEqual({ made: null, line: 'THE SHIP CAN CARRY NO MORE' });
    expect(await into('beam:all', 1)).toEqual({ made: 'beam', line: '+1 STEEL BEAM, IN YOUR CRATE' });
    expect(await into('beam:all')).toEqual({ made: 'beam', line: '+1 STEEL BEAM, IN YOUR CRATE' });
    expect(await into('beam:all')).toEqual({ made: null, line: 'YOUR CRATE HERE IS FULL' });
    expect([readPack().iron, crateOf(id)!.ore.beam]).toEqual([16, 2]);
  });

  it('goes nothing while the pack can’t be kept', async () => {
    const id = crate();
    full = true;
    expect([await into('beam:all'), crateOf(id)!.ore]).toEqual([{ made: null, line: 'YOUR PACK CANNOT BE SAVED HERE' }, noOre()]);
  });
});
