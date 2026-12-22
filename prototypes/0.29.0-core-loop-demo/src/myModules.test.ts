/**
 * 🏘️ The list of the player's modules: whatever each computer heard, in any
 * order, they all end with the same one, and nothing given away comes back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    stored.set(k, v);
  },
});

const { addModules, arrivedLine, changedHands, hearOfModules, myModule, myModules, readModule, sayGone, sayOfModule } = await import('./myModules');
type MyModule = import('./myModules').MyModule;

const ME = 'my-key';
const DAY = 24 * 3_600_000;
const NOW = 20_800 * DAY;
const own = (roomId: string, at: number, over: Partial<MyModule> = {}): MyModule => ({ roomId, at, is: 'own', name: roomId.toUpperCase(), ...over });
const gone = (roomId: string, at: number): MyModule => ({ roomId, at, is: 'gone', since: at, name: '' });
const names = (now = NOW): string[] => myModules(ME, now).map((m) => `${m.roomId} ${m.is} ${m.at - NOW}`);

beforeEach(() => stored.clear());

describe('the list on one computer', () => {
  it('keeps what is said of a module, and says whether that was new', () => {
    const pick = { templateId: 'casino', birthWall: 'x-' as const, dims: { cols: 3, rows: 5 } };
    expect(sayOfModule(ME, { roomId: 'den', is: 'building', name: '', key: 'k', nodes: ['a'], pick }, NOW)).toBe(true);
    expect(sayOfModule(ME, { roomId: 'den', is: 'building', name: '', key: 'k', nodes: ['a'], pick }, NOW + 5)).toBe(false);
    expect(myModules(ME, NOW)).toEqual([{ roomId: 'den', at: NOW, is: 'building', name: '', key: 'k', nodes: ['a'], pick }]);
    // The first visit: it has a name and a venture, and nothing to pick any more.
    const venture = { id: 'v', name: 'Foxes Ltd', office: true };
    expect(sayOfModule(ME, { roomId: 'den', is: 'own', name: 'The Den', venture, pick: undefined }, NOW + 10)).toBe(true);
    expect(myModules(ME, NOW)).toEqual([{ roomId: 'den', at: NOW + 10, is: 'own', since: NOW + 10, name: 'The Den', key: 'k', nodes: ['a'], venture }]);
    sayOfModule(ME, { roomId: 'den', is: 'own', name: 'The Den', nodes: ['b', 'a'], venture: undefined, pick: undefined }, NOW + 20);
    expect(myModule(ME, 'den', NOW)).toEqual({ roomId: 'den', at: NOW + 20, is: 'own', since: NOW + 10, name: 'The Den', key: 'k', nodes: ['b', 'a'], elsewhere: false });
    expect(myModule(ME, 'attic', NOW)).toBeNull();
  });

  it('is one player\'s, and nobody else\'s on this computer', () => {
    sayOfModule(ME, own('den', 0), NOW);
    expect(myModules('another-key', NOW)).toEqual([]);
    sayOfModule('another-key', own('shed', 0), NOW);
    expect([myModules(ME, NOW), myModules('another-key', NOW).length]).toEqual([[], 1]);
  });

  it('takes in what this computer knew before, and nothing over what is said already', () => {
    sayOfModule(ME, own('den', 0), NOW);
    addModules(ME, [own('den', NOW + 5, { name: 'old' }), own('shed', NOW - DAY)], NOW);
    expect(myModules(ME, NOW).map((m) => [m.name, m.at])).toEqual([['DEN', NOW], ['SHED', NOW - DAY]]);
    expect(myModule(ME, 'shed', NOW)?.elsewhere).toBe(false);
  });

  it('is there for the session when storage is full, and survives what makes no sense in it', () => {
    sayOfModule(ME, own('den', 0), NOW);
    full = true;
    sayOfModule(ME, own('shed', 0), NOW);
    expect([myModules(ME, NOW).length, myModules('another-key', NOW).length]).toEqual([2, 0]);
    full = false;
    sayOfModule(ME, own('attic', 0), NOW);
    expect(myModules(ME, NOW)).toHaveLength(3);
    stored.set('ssf-my-modules', JSON.stringify({ v: 1, pub: ME, list: [null, 7, { roomId: 'a' }, { roomId: 'b', at: 1.5, is: 'own' }, own('den', NOW)] }));
    expect(names()).toEqual(['den own 0']);
    stored.set('ssf-my-modules', 'not json');
    expect(names()).toEqual([]);
  });
});

describe('two computers', () => {
  it('go by the later word on a module, also from one whose clock is behind', () => {
    hearOfModules(ME, [own('den', NOW + 60_000, { name: 'Fast clock' })], NOW);
    sayOfModule(ME, own('den', 0, { name: 'Later' }), NOW);
    expect(names()).toEqual(['den own 60001']);
    expect(hearOfModules(ME, [own('den', NOW + 60_000, { name: 'Fast clock' })], NOW)).toEqual([]);
    expect(myModule(ME, 'den', NOW)?.name).toBe('Later');
  });

  it('hear what is new, once, with what was known of it', () => {
    sayOfModule(ME, own('den', 0), NOW);
    const heard = [own('den', NOW + 5, { name: 'The Den' }), own('shed', NOW), gone('attic', NOW)];
    expect(hearOfModules(ME, heard, NOW)).toEqual([
      { now: heard[0], before: { ...own('den', NOW) } },
      { now: heard[2], before: null },
      { now: heard[1], before: null },
    ]);
    expect(hearOfModules(ME, heard, NOW)).toEqual([]);
    // The same said again later is no news, and counts from then.
    expect(hearOfModules(ME, [own('shed', NOW + 9)], NOW)).toEqual([]);
    expect(names()).toEqual(['shed own 9', 'den own 5', 'attic gone 0']);
  });

  it('know which of them said whose it is, for the copy of the room may be from before', () => {
    const elsewhere = (): (boolean | undefined)[] => ['den', 'shed'].map((roomId) => myModule(ME, roomId, NOW)?.elsewhere);
    hearOfModules(ME, [own('den', NOW), gone('shed', NOW)], NOW);
    expect(elsewhere()).toEqual([true, true]);
    sayOfModule(ME, own('den', 0, { name: 'Seen here' }), NOW);
    expect(elsewhere()).toEqual([false, true]);
    // A new name from over there leaves it this computer's word.
    sayGone(ME, 'den', NOW + 5);
    hearOfModules(ME, [own('den', NOW + 9, { name: 'Seen there' })], NOW);
    expect([elsewhere(), myModule(ME, 'den', NOW)?.is]).toEqual([[false, true], 'gone']);
  });

  it('do not undo a hand-over that they have not heard of, by a new name', () => {
    const [mine, kims, back] = ['a.1', 'b.1', 'a.2'];
    const start = [own('den', NOW, { by: mine })];
    /** What each says after they began with the same list, in either order. */
    const both = (...computers: (() => void)[]): string[] => {
      const lists = computers.map((says) => {
        stored.clear();
        addModules(ME, start, NOW);
        says();
        return myModules(ME, NOW);
      });
      return [lists, [...lists].reverse()].map((order) => {
        stored.clear();
        for (const list of order) hearOfModules(ME, list, NOW);
        const { is, by, name, at } = myModule(ME, 'den', NOW)!;
        return `${is} ${by} ${name || '-'} ${at - NOW}`;
      });
    };
    const renames = () => void sayOfModule(ME, own('den', 0, { name: 'Lair', by: mine }), NOW + 9);
    expect(both(() => void sayGone(ME, 'den', NOW + 5, kims), renames)).toEqual(['gone b.1 Lair 9', 'gone b.1 Lair 9']);
    // Given back on the one computer, and the other has only heard that it is Kim's.
    start[0] = { ...gone('den', NOW), by: kims };
    const again = () => void sayOfModule(ME, own('den', 0, { name: 'Lair', by: back }), NOW + 5);
    expect(both(again, () => void sayGone(ME, 'den', NOW + 9, kims))).toEqual(['own a.2 Lair 5', 'own a.2 Lair 5']);
  });

  it('tell news of whose a module is from other news of it', () => {
    addModules(ME, [own('den', NOW, { by: 'a.1' })], NOW);
    const news = (said: MyModule): boolean[] => hearOfModules(ME, [said], NOW).map(changedHands);
    expect(news(own('shed', NOW))).toEqual([true]);
    expect(news(own('den', NOW + 1, { by: 'a.1', name: 'Lair', nodes: ['a'] }))).toEqual([false]);
    expect(news(own('den', NOW + 2, { by: 'a.2', since: NOW + 2, name: 'Lair', nodes: ['a'] }))).toEqual([true]);
    expect(news(gone('den', NOW + 3))).toEqual([true]);
    expect(news(own('den', NOW + 4, { name: 'Attic' }))).toEqual([false]);
  });

  it('go by a hand-over they saw over what one of them knew from before there was a list', () => {
    addModules(ME, [own('den', NOW + 60_000)], NOW); // the player was in it since, with an older copy
    expect(hearOfModules(ME, [gone('den', NOW)], NOW)).toHaveLength(1);
    expect(myModule(ME, 'den', NOW)?.is).toBe('gone');
    // By another write of its owner it came to them again.
    sayOfModule(ME, own('den', 0, { by: 'a.1' }), NOW + 70_000);
    expect(hearOfModules(ME, [gone('den', NOW + 65_000)], NOW)).toEqual([]);
    sayOfModule(ME, own('den', 0, { by: 'a.2' }), NOW + 80_000);
    expect(myModule(ME, 'den', NOW)).toMatchObject({ is: 'own', by: 'a.2', since: NOW + 80_000 });
  });

  it('do not bring back what was given away, until it is said to be theirs again', () => {
    sayOfModule(ME, own('den', 0, { key: 'k' }), NOW);
    expect([sayGone(ME, 'den', NOW + 5), sayGone(ME, 'den', NOW + 6)]).toEqual([true, false]);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 5)]);
    expect(hearOfModules(ME, [own('den', NOW + 4)], NOW)).toEqual([]);
    expect(names()).toEqual(['den gone 5']);
    sayOfModule(ME, own('den', 0), NOW + 10);
    expect(names()).toEqual(['den own 10']);
    // One never on the list is remembered as gone too: the other computer may have it.
    sayGone(ME, 'shed', NOW);
    expect(names()).toEqual(['den own 10', 'shed gone 0']);
  });

  it('forget one that is gone after half a year, and do not hand each other the old word for ever', () => {
    sayGone(ME, 'den', NOW);
    expect(names(NOW + 179 * DAY)).toEqual(['den gone 0']);
    expect(names(NOW + 181 * DAY)).toEqual([]);
    expect(hearOfModules(ME, [gone('den', NOW)], NOW + 181 * DAY)).toEqual([]);
    // Nor does it take an older word off the list by then: that would only come back.
    sayOfModule(ME, own('shed', 0), NOW);
    expect(hearOfModules(ME, [gone('shed', NOW + 1), own('attic', NOW)], NOW + 181 * DAY)).toHaveLength(1);
    expect(names(NOW + 181 * DAY)).toEqual(['attic own 0', 'shed own 0']);
  });

  it('take in the whole of a long list, however often it was said', () => {
    const list = Array.from({ length: 150 }, (_, i) => own(`m${i}`, NOW - i));
    const earlier = list.map((m) => ({ ...m, at: m.at - DAY })); // the DHT has that of each hour
    expect(hearOfModules(ME, [...earlier, ...list, ...list], NOW)).toHaveLength(150);
    expect(myModules(ME, NOW)).toEqual(list);
  });

  it('do not hear each time of modules that there is no more room for', () => {
    const list = Array.from({ length: 230 }, (_, i) => own(`m${i}`, NOW - i));
    expect(hearOfModules(ME, list, NOW)).toHaveLength(200);
    expect(hearOfModules(ME, list, NOW)).toEqual([]);
    expect(myModules(ME, NOW)).toEqual(list.slice(0, 200));
  });

  it('come to the same list in any order, whatever each heard and missed', () => {
    let seed = 7;
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const word = (): MyModule => {
        const [roomId, at, by] = [`m${random(4)}`, NOW + random(4), ['a.1', 'b.1', undefined][random(3)]];
        const since = [at - random(2), undefined][random(2)];
        return readModule(random(4) === 0 ? { ...gone(roomId, at), by } : own(roomId, at, { name: `n${random(3)}`, by, since }))!;
      };
      const said = [1, 2, 3].map(() => Array.from({ length: random(6) }, word));
      const lists = [[0, 1, 2], [2, 1, 0], [1, 2, 0, 1]].map((order) => {
        stored.clear();
        for (const i of order) hearOfModules(ME, said[i], NOW);
        return JSON.stringify(myModules(ME, NOW));
      });
      expect(new Set(lists).size).toBe(1);
    }
  });
});

describe('a module of a newer game', () => {
  const newer = { ...own('den', NOW), deed: { chain: 'chia', id: 'nft1…' }, is: 'own' } as MyModule;

  it('keeps what this game does not know of it, through all this one says of it', () => {
    expect(readModule(JSON.parse(JSON.stringify(newer)))).toEqual(newer);
    hearOfModules(ME, [newer], NOW);
    sayOfModule(ME, { roomId: 'den', is: 'own', name: 'Renamed', pick: undefined, venture: undefined }, NOW);
    expect(myModules(ME, NOW)).toEqual([{ ...newer, at: NOW + 1, name: 'Renamed' }]);
    // …also where another computer that does not know it has the later word on whose it is.
    hearOfModules(ME, [own('den', NOW, { by: 'a.1', since: NOW })], NOW);
    expect(myModules(ME, NOW)).toEqual([{ ...newer, at: NOW + 1, name: 'Renamed', by: 'a.1', since: NOW }]);
    // …but for one that is not theirs any more.
    sayGone(ME, 'den', NOW);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 2)]);
  });

  it('may be something this game has no word for', () => {
    const lent = { ...own('den', NOW), is: 'lent' } as unknown as MyModule;
    expect(readModule(lent)).toEqual(lent);
  });

  it('loses only what is not as it should be', () => {
    expect(readModule({ roomId: 'den', at: NOW, is: 'own', since: NOW + 1, name: 7, key: 7, nodes: ['a', 7, 'b', 'c', 'd', 'e'], venture: { id: 7 }, pick: { templateId: 7 } }))
      .toEqual({ roomId: 'den', at: NOW, is: 'own', name: '', nodes: ['a', 'b', 'c', 'd'] });
  });
});

describe('the phone', () => {
  it('names the modules that came over', () => {
    expect(arrivedLine(['The Den'])).toBe('🏘️ The Den came over from your other computer. It is in MY ROOMS.');
    expect(arrivedLine([''])).toBe('🏘️ A module of yours came over from your other computer. It is in MY ROOMS.');
    expect(arrivedLine(['A', 'B'])).toBe('🏘️ 2 modules of yours came over from your other computers: A and B. They are in MY ROOMS.');
    expect(arrivedLine(['A', '', 'B'])).toContain('3 modules of yours came over from your other computers: A, B and 1 more.');
    expect(arrivedLine(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toContain('7 modules of yours came over from your other computers: A, B, C, D and 3 more.');
    expect(arrivedLine(['', ''])).toBe('🏘️ 2 modules of yours came over from your other computers. They are in MY ROOMS.');
  });
});
