// workshopSession.ts tests: a press at the workshop takes ore out of the
// player's own pack and puts what it makes with the room's materials.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ROOM_STATE_WAIT_MS, roomStateIn, setRoomStateArrivedCheck } from './croupier';
import { addMaterials, bindModuleBuildDoc, readRoomBuilds } from './moduleBuildDoc';
import { readPack } from './orePack';
import { pressWorkshop } from './workshopSession';

vi.mock('./deviceFocus', () => ({ deviceFocus: {} }));

const store = new Map<string, string>();
let full = false;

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
  store.set('ssf-ore-pack', JSON.stringify({ iron: 7, silica: 4 }));
  bindModuleBuildDoc(new Y.Doc());
});

const stock = () => {
  const { beam, insulation, plate, copper } = readRoomBuilds().stock;
  return [beam, insulation, plate, copper];
};

describe('a press at the workshop', () => {
  it('makes one, or all the pack has ore for, and leaves the rest of the ore', async () => {
    expect(await pressWorkshop('beam:one')).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    expect(readPack()).toEqual({ iron: 5, silica: 4 });
    expect(await pressWorkshop('beam:all')).toEqual({ made: 'beam', line: '+2 STEEL BEAMS' });
    expect(await pressWorkshop('insulation:all')).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET' });
    expect(readPack()).toEqual({ iron: 1, silica: 1 });
    expect(stock()).toEqual([3, 1, 0, 0]);
  });

  it('adds to what the player had put there before', async () => {
    addMaterials({ beam: 4, plate: 6, insulation: 0, copper: 2 });
    await pressWorkshop('beam:all');
    expect(stock()).toEqual([7, 0, 6, 2]);
  });

  it('never spends the same ore twice, however fast the presses come', async () => {
    const both = await Promise.all([pressWorkshop('beam:all'), pressWorkshop('beam:all')]);
    expect(both.map((done) => done?.made ?? null)).toEqual(['beam', null]);
    expect(readPack()).toEqual({ iron: 1, silica: 4 });
    expect(stock()).toEqual([3, 0, 0, 0]);
  });

  it('makes nothing without the ore', async () => {
    store.set('ssf-ore-pack', JSON.stringify({ iron: 1, silica: 2 }));
    expect(await pressWorkshop('beam:one')).toBeNull();
    expect(await pressWorkshop('insulation:all')).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(readPack()).toEqual({ iron: 1, silica: 2 });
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
    expect(readPack()).toEqual({ iron: 7, silica: 4 });
    expect(stock()).toEqual([0, 0, 0, 0]);
    here = true;
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: 'beam' });
  });

  it('gives nothing for ore it could not take out of the pack', async () => {
    full = true;
    expect(await pressWorkshop('beam:all')).toMatchObject({ made: null });
    expect(stock()).toEqual([0, 0, 0, 0]);
  });
});
