// orePack.ts tests: its limit, taking all or nothing, what was made of its ore,
// and what storage may hold.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { noOre } from './ore';
import { PACK_LIMIT, madeFor, packRoom, readPack, spendOre, stowFrom, stowOre, subscribePack, tookAll, withPack } from './orePack';

const store = new Map<string, string>();
let full = false;
const KEY = 'ssf-ore-pack';
const beams = (beam: number): Materials => ({ ...noMaterials(), beam });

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
  it('starts empty and takes units up to its limit, any mix', () => {
    expect(readPack()).toEqual({ iron: 0, silica: 0 });
    for (let i = 0; i < PACK_LIMIT; i++) expect(stowOre(i % 3 === 0 ? 'silica' : 'iron')).toBe(true);
    expect(packRoom()).toBe(0);
    expect(stowOre('iron')).toBe(false);
    expect(readPack()).toEqual({ iron: 33, silica: 17 });
  });

  it('gives out all that is asked for or nothing', () => {
    store.set(KEY, JSON.stringify({ iron: 5, silica: 2 }));
    expect(spendOre({ iron: 4, silica: 3 }, beams(2), 'home')).toBe(false);
    expect(readPack()).toEqual({ iron: 5, silica: 2 });
    expect(madeFor('home')).toBeNull();
    expect(spendOre({ iron: 4, silica: 2 }, beams(2), 'home')).toBe(true);
    expect(readPack()).toEqual({ iron: 1, silica: 0 });
  });

  it('keeps count of what was made of its ore, by room, under one name', () => {
    store.set(KEY, JSON.stringify({ iron: 20, silica: 0 }));
    spendOre({ iron: 4, silica: 0 }, beams(2), 'home');
    spendOre({ iron: 2, silica: 0 }, beams(1), 'annex');
    stowOre('silica');
    spendOre({ iron: 6, silica: 0 }, beams(3), 'home');
    spendOre({ iron: 2, silica: 0 }, beams(1), ''); // for no room that lasts
    const home = madeFor('home')!;
    expect(home).toEqual({ pack: expect.stringMatching(/^\w{1,16}$/), all: beams(5) });
    expect(madeFor('annex')).toEqual({ pack: home.pack, all: beams(1) });
    expect(madeFor('')).toBeNull();
    expect(madeFor('elsewhere')).toBeNull();
    expect(madeFor('__proto__')).toBeNull();
    expect(readPack()).toEqual({ iron: 6, silica: 1 });
  });

  it('reads whatever is stored as whole units that fit', () => {
    const read = (stored: string) => {
      store.set(KEY, stored);
      return readPack();
    };
    expect(read('{"iron":7.9,"silica":-3}')).toEqual({ iron: 7, silica: 0 });
    expect(read('{"iron":1e9,"silica":4}')).toEqual({ iron: PACK_LIMIT, silica: 0 });
    expect(read('{"iron":"lots"}')).toEqual({ iron: 0, silica: 0 });
    expect(read('not json')).toEqual({ iron: 0, silica: 0 });
    expect(read('null')).toEqual({ iron: 0, silica: 0 });
  });

  it('counts nothing as made that is no count, or that has no name to it', () => {
    const made = { home: beams(3), annex: { beam: -1 }, barn: 'lots' };
    store.set(KEY, JSON.stringify({ iron: 1, silica: 0, id: 'a1', made }));
    expect(madeFor('home')).toEqual({ pack: 'a1', all: beams(3) });
    expect([madeFor('annex'), madeFor('barn')]).toEqual([null, null]);
    for (const id of [undefined, 7, '', 'a:b']) {
      store.set(KEY, JSON.stringify({ iron: 1, silica: 0, id, made }));
      expect(madeFor('home')).toBeNull();
      expect(readPack()).toEqual({ iron: 1, silica: 0 });
    }
  });

  it('takes in all of what comes out of a hopper or nothing, and keeps count of it', () => {
    store.set(KEY, JSON.stringify({ iron: 20, silica: 0, id: 'a1' }));
    const nothing = () => noOre();
    expect(stowFrom('h1', { iron: 31, silica: 0 }, nothing)).toBeNull();
    expect(tookAll()).toEqual({ pack: 'a1', took: new Map() });
    expect(stowFrom('h1', { iron: 10, silica: 2 }, nothing)).toEqual({ iron: 10, silica: 2 });
    expect(stowFrom('h2', { iron: 0, silica: 5 }, nothing)).toEqual({ iron: 0, silica: 5 });
    expect(stowFrom('h1', { iron: 3, silica: 0 }, nothing)).toEqual({ iron: 13, silica: 2 });
    expect(readPack()).toEqual({ iron: 33, silica: 7 });
    expect(spendOre({ iron: 33, silica: 7 }, beams(1), 'home')).toBe(true);
    expect([...tookAll().took.keys()]).toEqual(['h2', 'h1']); // the last one last
    full = true;
    expect(stowFrom('h1', { iron: 1, silica: 0 }, nothing)).toBeNull();
    expect(readPack()).toEqual(noOre());
  });

  it("goes on from the room's word when that says more than its own", () => {
    store.set(KEY, JSON.stringify({ iron: 0, silica: 0, id: 'a1' }));
    const asked = vi.fn(() => ({ iron: 40, silica: 0 }));
    expect(stowFrom('h1', { iron: 5, silica: 5 }, asked)).toEqual({ iron: 45, silica: 5 });
    expect(asked).toHaveBeenCalledWith('a1');
    expect(stowFrom('h1', { iron: 5, silica: 0 }, asked)).toEqual({ iron: 50, silica: 5 });
  });

  it('remembers the hoppers it took from last, of all the ships anyone has, and no end of them', () => {
    const before = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => [`h${i}`, { iron: i, silica: 0 }]));
    store.set(KEY, JSON.stringify({ iron: 0, silica: 0, id: 'a1', took: before }));
    for (const hopper of ['h0', 'new']) stowFrom(hopper, { iron: 1, silica: 0 }, noOre);
    const { took } = tookAll();
    expect([took.size, took.get('h0')?.iron, took.has('h1'), took.get('h2')?.iron, took.get('new')?.iron]).toEqual([1024, 1, false, 2, 1]);
  });

  it('says so when a change cannot be kept', () => {
    store.set(KEY, JSON.stringify({ iron: 4, silica: 0 }));
    full = true;
    expect(stowOre('iron')).toBe(false);
    expect(spendOre({ iron: 4, silica: 0 }, beams(2), 'home')).toBe(false);
  });

  it('tells its listeners of a change, and no longer once they are gone', () => {
    const heard = vi.fn();
    const stop = subscribePack(heard);
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
    spendOre({ iron: 1, silica: 0 }, beams(1), 'home'); // refused: nothing changed
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    stowOre('silica');
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('several tabs at the pack', () => {
  it('take turns, and each finds what the one before it left', async () => {
    store.set(KEY, JSON.stringify({ iron: 4, silica: 0 }));
    // One lock for all the tabs: each request runs once those before it are done.
    let last: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => unknown) => (last = last.then(run)));
    vi.stubGlobal('navigator', { locks: { request } });
    // Another tab had asked first, and spends most of it.
    void request(KEY, () => store.set(KEY, JSON.stringify({ iron: 1, silica: 0 })));
    const spent = withPack(() => spendOre({ iron: 4, silica: 0 }, beams(2), 'home'));
    const stowed = withPack(() => stowOre('silica'));
    expect(readPack()).toEqual({ iron: 4, silica: 0 }); // not its turn yet
    expect([await spent, await stowed]).toEqual([false, true]);
    expect(readPack()).toEqual({ iron: 1, silica: 1 });
    expect(new Set(request.mock.calls.map(([name]) => name))).toEqual(new Set([KEY]));
  });

  it('is no matter where a page may not ask for the lock', async () => {
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('SecurityError')) } });
    expect(await withPack(() => stowOre('iron'))).toBe(true);
    expect(readPack()).toEqual({ iron: 1, silica: 0 });
  });

  it('never does a thing twice because it went wrong', async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, run: () => unknown) => run() } });
    const what = vi.fn(() => { throw new Error('no'); });
    await expect(withPack(what)).rejects.toThrow('no');
    expect(what).toHaveBeenCalledTimes(1);
  });
});
