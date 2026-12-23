// orePack.ts tests: the limit, all or nothing, and whatever a browser stored.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PACK_LIMIT, packRoom, readPack, stowOre, subscribePack, takeOre } from './orePack';

const KEY = 'ssf-ore-pack';
const store = new Map<string, string>();
let full = false;

beforeEach(() => {
  store.clear();
  full = false;
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
});

describe('the ore pack', () => {
  it('starts empty and takes units up to its limit, any mix', async () => {
    expect(readPack()).toEqual({ iron: 0, silica: 0 });
    for (let i = 0; i < PACK_LIMIT; i++) expect(await stowOre(i % 3 === 0 ? 'silica' : 'iron')).toBe(true);
    expect(packRoom()).toBe(0);
    expect(await stowOre('iron')).toBe(false);
    expect(readPack()).toEqual({ iron: 33, silica: 17 });
  });

  it('gives out all that is asked for or nothing', async () => {
    store.set(KEY, JSON.stringify({ iron: 5, silica: 2 }));
    expect(await takeOre({ iron: 4, silica: 3 })).toBe(false);
    expect(readPack()).toEqual({ iron: 5, silica: 2 });
    expect(await takeOre({ iron: 4, silica: 2 })).toBe(true);
    expect(readPack()).toEqual({ iron: 1, silica: 0 });
  });

  it('waits for its turn among the tabs, and goes by what the pack holds then', async () => {
    store.set(KEY, JSON.stringify({ iron: 4, silica: 0 }));
    // One lock for all the tabs: each request runs once those before it are done.
    let last: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => unknown) => (last = last.then(run)));
    vi.stubGlobal('navigator', { locks: { request } });
    // Another tab had asked first, and spends most of it.
    request(KEY, () => store.set(KEY, JSON.stringify({ iron: 1, silica: 0 })));
    const [took, stowed] = [takeOre({ iron: 4, silica: 0 }), stowOre('silica')];
    expect(readPack()).toEqual({ iron: 4, silica: 0 }); // not its turn yet
    expect(await took).toBe(false);
    expect(await stowed).toBe(true);
    expect(readPack()).toEqual({ iron: 1, silica: 1 });
    expect(new Set(request.mock.calls.map(([name]) => name))).toEqual(new Set([KEY]));
  });

  it('still works on a page that may not ask for the lock', async () => {
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('SecurityError')) } });
    expect(await stowOre('iron')).toBe(true);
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

  it('says so when a unit cannot be kept', async () => {
    full = true;
    expect(await stowOre('iron')).toBe(false);
  });

  it('tells its listeners of a change, and no longer once they are gone', async () => {
    const heard = vi.fn();
    const stop = subscribePack(heard);
    await stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
    await takeOre({ iron: 1, silica: 0 }); // refused: nothing changed
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    await stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
