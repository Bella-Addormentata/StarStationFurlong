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

const { addModules, arrivedLine, changedHands, hearOfModules, myModule, myModules, readModule, sayGone, sayOfModule, sayWaysAgain } = await import('./myModules');
type MyModule = import('./myModules').MyModule;

const ME = 'my-key';
const DAY = 24 * 3_600_000;
const NOW = 20_800 * DAY;
const own = (roomId: string, at: number, over: Partial<MyModule> = {}): MyModule => ({ roomId, at, is: 'own', name: roomId.toUpperCase(), ...over });
const gone = (roomId: string, at: number, by?: string): MyModule => ({ roomId, at, is: 'gone', name: '', ...(by ? { by } : {}) });
/** A write of a room's owner as the list names it (ownerWrites.ts). */
const write = (...writers: string[]): string => writers.map((writer) => writer.padStart(11, '0')).join('');
/** The owner of a room: them, then Kim, then them again. */
const [mine, kims, back] = [write('a'), write('a', 'b'), write('a', 'b', 'a')];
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
    expect(myModules(ME, NOW)).toEqual([{ roomId: 'den', at: NOW + 10, is: 'own', name: 'The Den', key: 'k', nodes: ['a'], venture }]);
    sayOfModule(ME, { roomId: 'den', is: 'own', name: 'The Den', nodes: ['b', 'a'], venture: undefined, pick: undefined }, NOW + 20);
    expect(myModule(ME, 'den', NOW)).toEqual({ roomId: 'den', at: NOW + 20, is: 'own', name: 'The Den', key: 'k', nodes: ['b', 'a'] });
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

  /** What stands on the list once their words came together, in any order. */
  const agreed = (...words: MyModule[]): MyModule[] => {
    const [list, theOther] = [words, [...words].reverse()].map((order) => {
      stored.clear();
      for (const said of order) hearOfModules(ME, [said], NOW);
      return myModules(ME, NOW);
    });
    expect(list).toEqual(theOther);
    return list;
  };

  it('go by the later change of whose it is, and no clock has a say in that', () => {
    const [den, late] = [own('den', NOW, { by: back, key: 'k', nodes: ['a'] }), NOW + 60_000];
    // Given back to them where the one computer was, while the other has only
    // heard that it went to Kim. It says so later, or its clock is fast.
    expect(agreed(den, gone('den', late, kims))).toEqual([den]);
    // A new name from one that has not heard of the hand-over, or from one that
    // knew the module before there was a list.
    const went = gone('den', NOW, kims);
    expect(agreed(went, own('den', late, { by: mine, name: 'Lair' }))).toEqual([went]);
    expect(agreed(went, own('den', late))).toEqual([went]);
    // Of two changes that did not hear of each other the room keeps the one by the
    // higher writer, whatever came on top of either.
    const [lost, stays] = [write('a', 'b', 'a', 'd'), write('a', 'c')];
    expect(agreed(gone('den', NOW, stays), own('den', late, { by: lost }))).toEqual([gone('den', NOW, stays)]);
    expect(agreed(own('den', NOW, { by: stays }), gone('den', late, lost))).toEqual([own('den', NOW, { by: stays })]);
    // One that was taken apart is gone for good.
    expect(agreed(den, gone('den', NOW - DAY))).toEqual([gone('den', NOW - DAY)]);
  });

  it('that go by the same change count by the later word, but for one that could not tell yet whether it is theirs', () => {
    const den = own('den', NOW, { by: mine });
    expect(agreed(den, { ...den, at: NOW + 5, name: 'Lair' })).toEqual([{ ...den, at: NOW + 5, name: 'Lair' }]);
    expect(agreed(den, gone('den', NOW + 5, mine))).toEqual([den]);
    expect(sayGone(ME, 'den', NOW + 5, mine)).toBe(false);
    // Somebody was in it already.
    const built = own('shed', NOW);
    expect(agreed(built, { ...built, at: NOW + 5, is: 'building' })).toEqual([built]);
    expect(sayOfModule(ME, own('shed', 0, { is: 'building' }), NOW + 5)).toBe(false);
  });

  it('say the ways in again that a later word left out, right after it', () => {
    const den = own('den', NOW, { by: mine, key: 'k', nodes: ['b', 'a'] });
    /** What stands on the list of one that had `had` and heard `word`. */
    const after = (word: Partial<MyModule>, had = den): MyModule => {
      stored.clear();
      hearOfModules(ME, [had, gone('shed', NOW)], NOW);
      const news = sayWaysAgain(ME, hearOfModules(ME, [{ ...den, at: NOW + DAY * 365, ...word }], NOW), NOW);
      expect(myModule(ME, 'shed', NOW)).not.toBeNull(); // whatever the other's clock says
      expect(news).toEqual([{ now: myModule(ME, 'den', NOW), before: had }]); // …and it is what comes about here
      return myModule(ME, 'den', NOW)!;
    };
    const [late, name] = [NOW + DAY * 365, 'Lair'];
    // It was given a new name where nobody had heard of `b`, or how to get in.
    expect(after({ name, nodes: ['a'] })).toEqual({ ...den, name, at: late + 1, nodes: ['a', 'b'] });
    for (const had of [den, { ...den, nodes: undefined }]) {
      expect(after({ name, key: undefined, nodes: undefined }, had)).toEqual({ ...had, name, at: late + 1 });
    }
    expect(after({ name, nodes: ['c', 'd', 'e'] }).nodes).toEqual(['c', 'd', 'e', 'b']); // four at most
    // With nothing left out it stays as it is, and so does one by another key, one
    // that is gone, and one that this game has no word for.
    for (const word of [{ nodes: ['a', 'b'] }, { nodes: ['c', 'd', 'e', 'f'] }, { key: 'another', nodes: ['c'] }, { is: 'gone' as const }, { is: 'sold' as never }]) {
      expect(after({ nodes: ['c'], ...word, by: back }).at).toBe(late);
    }
  });

  it('do not undo a hand-over that they have not heard of', () => {
    addModules(ME, [own('den', NOW, { by: mine, key: 'k' })], NOW);
    expect(sayGone(ME, 'den', NOW + 5, kims)).toBe(true);
    expect(hearOfModules(ME, [own('den', NOW + 9, { by: mine, name: 'Lair' })], NOW)).toEqual([]);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 5, kims)]);
    // It comes back to them on a computer that never had it.
    expect(hearOfModules(ME, [own('den', NOW - DAY, { by: back })], NOW)).toHaveLength(1);
    expect(names()).toEqual([`den own ${-DAY}`]);
  });

  it('tell news of whose a module is from other news of it', () => {
    addModules(ME, [own('den', NOW, { by: mine })], NOW);
    const news = (said: MyModule): boolean[] => hearOfModules(ME, [said], NOW).map(changedHands);
    const next = write('a', 'b', 'a', 'c');
    expect(news(own('shed', NOW))).toEqual([true]);
    expect(news(own('den', NOW + 1, { by: mine, name: 'Lair', nodes: ['a'] }))).toEqual([false]);
    expect(news(gone('den', NOW + 2, kims))).toEqual([true]);
    expect(news(own('den', NOW + 3, { by: back, name: 'Lair', nodes: ['a'] }))).toEqual([true]);
    expect(news(own('den', NOW + 4, { by: next, name: 'Lair', nodes: ['a'] }))).toEqual([true]);
    expect(news(own('den', NOW + 5, { by: next, name: 'Attic' }))).toEqual([false]);
  });

  it('do not bring back what was given away, until it is said to be theirs again', () => {
    sayOfModule(ME, own('den', 0, { key: 'k', by: mine }), NOW);
    expect([sayGone(ME, 'den', NOW + 5, kims), sayGone(ME, 'den', NOW + 6, kims)]).toEqual([true, false]);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 5, kims)]);
    expect(sayOfModule(ME, own('den', 0, { by: back }), NOW + 10)).toBe(true);
    expect(names()).toEqual(['den own 10']);
    // One never on the list is remembered as gone too: the other computer may have it.
    sayGone(ME, 'shed', NOW);
    expect(names()).toEqual(['den own 10', 'shed gone 0']);
    // Nor is one that was taken apart, whatever a copy of its room says.
    expect(sayOfModule(ME, own('shed', 0, { by: back }), NOW + 20)).toBe(false);
  });

  it('know the last change of owner of one that is gone, so that no earlier one brings it back', () => {
    sayGone(ME, 'den', NOW, kims);
    // It came back to them on the other computer, which this one has not heard of,
    // and went to Max from there: this one is in the room and sees that.
    const maxs = write('a', 'b', 'a', 'b');
    expect(sayGone(ME, 'den', NOW + 5, maxs)).toBe(true);
    expect(hearOfModules(ME, [own('den', NOW + 9, { by: back })], NOW)).toEqual([]);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 5, maxs)]);
    // Neither the same again nor less, and one that was taken apart is gone for good.
    expect([maxs, kims, undefined, undefined, `${maxs}${mine}`].map((by) => sayGone(ME, 'den', NOW + 6, by))).toEqual([false, false, true, false, false]);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 6)]);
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
        const [roomId, at, by] = [`m${random(4)}`, NOW + random(4), [mine, kims, write('a', 'c'), undefined][random(4)]];
        const is = (['own', 'own', 'building', 'gone'] as const)[random(4)];
        return is === 'gone' ? gone(roomId, at, by) : readModule(own(roomId, at, { is, name: `n${random(3)}`, by }))!;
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
    // …but for one that is not theirs any more.
    sayGone(ME, 'den', NOW);
    expect(myModules(ME, NOW)).toEqual([gone('den', NOW + 2)]);
  });

  it('may be something this game has no word for', () => {
    const lent = { ...own('den', NOW), is: 'lent' } as unknown as MyModule;
    expect(readModule(lent)).toEqual(lent);
  });

  it('loses only what is not as it should be', () => {
    expect(readModule({ roomId: 'den', at: NOW, is: 'own', by: 7, name: 7, key: 7, nodes: ['a', 7, 'b', 'c', 'd', 'e'], venture: { id: 7 }, pick: { templateId: 7 } }))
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
