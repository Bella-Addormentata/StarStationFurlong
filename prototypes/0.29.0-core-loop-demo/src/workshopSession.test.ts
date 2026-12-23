// workshopSession.ts tests: a press at the workshop takes ore out of the
// player's own pack and puts what it makes with the room's materials.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ROOM_STATE_WAIT_MS, roomStateIn, setRoomStateArrivedCheck } from './croupier';
import { addMaterials, bindModuleBuildDoc, readRoomBuilds } from './moduleBuildDoc';
import { oreOf } from './ore';
import type { OreCount } from './ore';
import { readPack } from './orePack';
import { pressWorkshop, settleMade } from './workshopSession';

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
    expect(await pressWorkshop('beam:one')).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    expect(readPack()).toEqual(oreOf({ iron: 5, silica: 4 }));
    expect(await pressWorkshop('beam:all')).toEqual({ made: 'beam', line: '+2 STEEL BEAMS' });
    expect(await pressWorkshop('insulation:all')).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET' });
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 1 }));
    expect(stock()).toEqual([3, 1, 0, 0]);
  });

  it('makes pipes of copper ore', async () => {
    carry({ iron: 1, silica: 0, copper: 33 });
    expect(await pressWorkshop('copper:all')).toEqual({ made: 'copper', line: '+16 COPPER PIPES' });
    expect(readPack()).toEqual(oreOf({ iron: 1, copper: 1 }));
    expect(stock()).toEqual([0, 0, 0, 16]);
  });

  it('adds to what there was before', async () => {
    addMaterials({ beam: 4, plate: 6, insulation: 0, copper: 2 });
    await pressWorkshop('beam:all');
    expect(stock()).toEqual([7, 0, 6, 2]);
  });

  it('never spends the same ore twice, however fast the presses come', async () => {
    const both = await Promise.all([pressWorkshop('beam:all'), pressWorkshop('beam:all')]);
    expect(both.map((done) => done?.made ?? null)).toEqual(['beam', null]);
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 4 }));
    expect(stock()).toEqual([3, 0, 0, 0]);
  });

  it('makes nothing without the ore', async () => {
    carry({ iron: 1, silica: 2 });
    expect(await pressWorkshop('beam:one')).toBeNull();
    expect(await pressWorkshop('insulation:all')).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(readPack()).toEqual(oreOf({ iron: 1, silica: 2 }));
  });

  it("waits for the room's own state, however long that takes, and takes no ore meanwhile", async () => {
    let here = false;
    setRoomStateArrivedCheck(() => here);
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(roomStateIn()).toBe(false);
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: null });
    // The tables stop waiting then, and run on the copy there is.
    vi.setSystemTime(Date.now() + ROOM_STATE_WAIT_MS);
    expect(roomStateIn()).toBe(true);
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: null });
    expect(readPack()).toEqual(oreOf({ iron: 7, silica: 4 }));
    expect(stock()).toEqual([0, 0, 0, 0]);
    here = true;
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: 'beam' });
  });

  it('gives nothing for ore it could not take out of the pack', async () => {
    full = true;
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: null });
    expect(stock()).toEqual([0, 0, 0, 0]);
  });

  it.each([
    ['is in another room', () => bindModuleBuildDoc(new Y.Doc(), 'annex')],
    ['has left the room and is in none yet', (home: Y.Doc) => home.destroy()],
  ])('is off when the player %s by the time the pack is free', async (_, leave) => {
    const home = new Y.Doc();
    bindModuleBuildDoc(home, 'home');
    hold();
    const press = pressWorkshop('beam:all');
    leave(home);
    letGo();
    expect(await press).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(home.getMap('moduleBuild').size).toBe(0);
    expect(readPack()).toEqual(oreOf({ iron: 7, silica: 4 }));
  });

  it('works in no room at all, for as long as the page is open', async () => {
    bindModuleBuildDoc(new Y.Doc());
    await pressWorkshop('beam:one');
    await pressWorkshop('beam:one');
    expect(stock()).toEqual([2, 0, 0, 0]);
    bindModuleBuildDoc(new Y.Doc());
    await pressWorkshop('beam:one');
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
        expect(await pressWorkshop('beam:one')).toMatchObject({ made: 'beam' });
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
    await pressWorkshop('beam:one');
    const older = copyOf(room);
    await pressWorkshop('beam:one'); // never got out before the page was closed
    bindModuleBuildDoc(older, 'home');
    expect(stock()).toEqual([1, 0, 0, 0]);
    settleMade();
    expect(stock()).toEqual([2, 0, 0, 0]);
    await pressWorkshop('insulation:one');
    meet(room, older);
    settleMade();
    expect(stock()).toEqual([2, 1, 0, 0]);
  });

  it('is counted once, in the room it was made for, and never on a copy from before', async () => {
    const [home, annex] = [new Y.Doc(), new Y.Doc()];
    bindModuleBuildDoc(home, 'home');
    await pressWorkshop('beam:one');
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
