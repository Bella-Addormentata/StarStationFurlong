// orePack.ts tests: the limit, all or nothing, and whatever a browser stored.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PACK_LIMIT, packRoom, readPack, stowOre, subscribePack, takeOre } from './orePack';

const KEY = 'ssf-ore-pack';
const store = new Map<string, string>();
let full = false;

beforeEach(() => {
  store.clear();
  full = false;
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
    expect(readPack()).toEqual({ iron: 0, silica: 0 });
    for (let i = 0; i < PACK_LIMIT; i++) expect(stowOre(i % 3 === 0 ? 'silica' : 'iron')).toBe(true);
    expect(packRoom()).toBe(0);
    expect(stowOre('iron')).toBe(false);
    expect(readPack()).toEqual({ iron: 33, silica: 17 });
  });

  it('gives out all that is asked for or nothing', () => {
    store.set(KEY, JSON.stringify({ iron: 5, silica: 2 }));
    expect(takeOre({ iron: 4, silica: 3 })).toBe(false);
    expect(readPack()).toEqual({ iron: 5, silica: 2 });
    expect(takeOre({ iron: 4, silica: 2 })).toBe(true);
    expect(readPack()).toEqual({ iron: 1, silica: 0 });
  });

  it('reads what is stored as whole units within the limit', () => {
    for (const [stored, iron, silica] of [
      ['{"iron":1e9,"silica":1e9}', PACK_LIMIT, 0], ['{"iron":-4,"silica":3.9}', 0, 3], ['{"iron":"7","silica":null}', 0, 0],
      ['[1,2]', 0, 0], ['null', 0, 0], ['not json', 0, 0], ['{"iron":30,"silica":30}', 30, 20],
    ] as const) {
      store.set(KEY, stored);
      expect(readPack()).toEqual({ iron, silica });
    }
  });

  it('says so when a unit cannot be kept', () => {
    full = true;
    expect(stowOre('iron')).toBe(false);
  });

  it('tells its listeners of a change, and no longer once they are gone', () => {
    const heard = vi.fn();
    const stop = subscribePack(heard);
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
    takeOre({ iron: 1, silica: 0 }); // refused: nothing changed
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
