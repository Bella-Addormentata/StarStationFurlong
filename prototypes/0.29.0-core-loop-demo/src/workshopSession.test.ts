// workshopSession.ts tests: a press at the workshop takes ore out of the
// player's own pack and puts what it makes with the room's materials.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { addMaterials, bindModuleBuildDoc, readRoomBuilds } from './moduleBuildDoc';
import { readPack } from './orePack';
import { pressWorkshop } from './workshopSession';

const room = vi.hoisted(() => ({ in: true }));
vi.mock('./croupier', () => ({ roomStateIn: () => room.in }));
vi.mock('./deviceFocus', () => ({ deviceFocus: {} }));

const store = new Map<string, string>();
let full = false;

beforeEach(() => {
  room.in = true;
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
  it('makes one, or all the pack has ore for, and leaves the rest of the ore', () => {
    expect(pressWorkshop('beam:one')).toEqual({ made: 'beam', line: '+1 STEEL BEAM' });
    expect(readPack()).toEqual({ iron: 5, silica: 4 });
    expect(pressWorkshop('beam:all')).toEqual({ made: 'beam', line: '+2 STEEL BEAMS' });
    expect(pressWorkshop('insulation:all')).toEqual({ made: 'insulation', line: '+1 INSULATION BLANKET' });
    expect(readPack()).toEqual({ iron: 1, silica: 1 });
    expect(stock()).toEqual([3, 1, 0, 0]);
  });

  it('adds to what the player had put there before', () => {
    addMaterials({ beam: 4, plate: 6, insulation: 0, copper: 2 });
    pressWorkshop('beam:all');
    expect(stock()).toEqual([7, 0, 6, 2]);
  });

  it('makes nothing without the ore', () => {
    store.set('ssf-ore-pack', JSON.stringify({ iron: 1, silica: 2 }));
    expect(pressWorkshop('beam:one')).toBeNull();
    expect(pressWorkshop('insulation:all')).toBeNull();
    expect(stock()).toEqual([0, 0, 0, 0]);
    expect(readPack()).toEqual({ iron: 1, silica: 2 });
  });

  it('waits for the room, and takes no ore meanwhile', () => {
    room.in = false;
    expect(pressWorkshop('beam:all')).toMatchObject({ made: null });
    expect(readPack()).toEqual({ iron: 7, silica: 4 });
    expect(stock()).toEqual([0, 0, 0, 0]);
  });

  it('gives nothing for ore it could not take out of the pack', () => {
    full = true;
    expect(pressWorkshop('beam:all')).toMatchObject({ made: null });
    expect(stock()).toEqual([0, 0, 0, 0]);
  });
});
