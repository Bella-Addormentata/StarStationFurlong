/**
 * 📋✉️ A list of the player's on its way, by the one of their modules: what one
 * computer leaves on the DHT and in the home, the others take in, and nobody else
 * can read. No list is written over by a computer that has not seen it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { DhtNote } from './sealedNotes';

/** What each computer keeps; `at` is the one that is played on now. */
const computers = new Map<string, Map<string, string>>();
let at = 'desktop';
const here = (): Map<string, string> => {
  if (!computers.has(at)) computers.set(at, new Map());
  return computers.get(at)!;
};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => here().get(k) ?? null,
  setItem: (k: string, v: string) => void here().set(k, v),
  removeItem: (k: string) => void here().delete(k),
});

/** Seals that are being made or opened: that takes its own time, whatever a
 *  test's clock says. */
let sealing = 0;
/** How often one was tried to be opened. */
let tried = 0;
const { subtle } = crypto;
vi.stubGlobal('crypto', {
  getRandomValues: crypto.getRandomValues.bind(crypto),
  subtle: new Proxy(subtle, {
    get: (_, name: 'encrypt') => (...given: Parameters<SubtleCrypto['encrypt']>) => {
      sealing++;
      if (String(name) === 'decrypt') tried++;
      return subtle[name](...given).finally(() => { sealing--; });
    },
  }),
});
const allSealed = async (): Promise<void> => {
  do await new Promise(setImmediate); while (sealing > 0);
};

const { importRecoveryKey } = await import('./keypair');
const { MODULES, myModules, sayGone, sayOfModule } = await import('./myModules');
const { createListExchange, inParts, leaveInHome, readInHome, readOnDht, writeOnDht } = await import('./listTravel');
const { noteKind } = await import('./sealedNotes');
type MyModule = import('./myModules').MyModule;

const ME = 'my-key';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 20_800 * DAY + HOUR / 2;
const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, 'a');
const module = (n: number, over: Partial<MyModule> = {}): MyModule => ({
  roomId: `module-${n.toString(16).padStart(6, '0')}`, at: NOW - n, is: 'own', name: `Greenhouse number ${n}`,
  key: Buffer.alloc(32, n).toString('base64'), nodes: [nodeId(1), nodeId(2)], by: '00001y5vgf3', ...over,
});
const many = (n: number): MyModule[] => Array.from({ length: n }, (_, i) => module(i));

/** The DHT, by the rules of its nodes (BEP 44), behind this computer's node. */
const items = new Map<string, DhtNote>();
/** What becomes of a request, by the key it is for. `part`: what came in before
 *  the time was up; `cut`: nothing did, or it was not stored. */
let answer: (key: string) => 'whole' | 'part' | 'cut' | 'silent' = () => 'whole';
/** What the nodes hold that answer a `part`: not always the latest. */
let early = items;
let requests: string[] = [];
const node = async (url: string, init?: RequestInit): Promise<{ status: number; json(): Promise<unknown> }> => {
  const { cas, ...sent } = (init?.method === 'POST' ? JSON.parse(String(init.body)) : {}) as Partial<DhtNote> & { cas?: number };
  const k = sent.k ?? url.split('k=')[1];
  requests.push(`${sent.k ? 'write' : 'read'} ${k.slice(0, 8)}`);
  const how = answer(k);
  if (how === 'silent') throw new Error('no answer');
  if (!sent.k) {
    const found = (how === 'part' ? early : items).get(k);
    return { status: 200, json: async () => ({ ok: true, done: how === 'whole', notes: found && how !== 'cut' ? [found] : [] }) };
  }
  const held = items.get(k);
  const refused = held && (sent.seq! < held.seq || (cas ?? held.seq) !== held.seq);
  if (how === 'whole' && !refused) items.set(k, sent as DhtNote);
  return { status: how !== 'whole' ? 503 : refused ? 409 : 200, json: async () => ({}) };
};
const writes = (): number => requests.filter((one) => one.startsWith('write')).length;

beforeEach(() => {
  computers.clear();
  items.clear();
  requests = [];
  at = 'desktop';
  answer = () => 'whole';
  early = items;
  importRecoveryKey(key(1));
  vi.stubGlobal('fetch', node);
});

describe('the list on the DHT', () => {
  const HERE = 'http://node';
  const read = (now = NOW) => readOnDht(MODULES, HERE, now);

  it('lies there in items of one length, the latest word first, and is read back whole', async () => {
    expect(await writeOnDht(MODULES, HERE, many(30), NOW, [])).toBe('stored');
    expect(items.size).toBeGreaterThan(5);
    expect(items.size).toBeLessThanOrEqual(8);
    expect(new Set([...items.values()].map((item) => atob(item.v).length))).toEqual(new Set([992]));
    expect(await read()).toEqual({ entries: many(30), versions: [NOW], whole: true });
    // …and as one of the hour before: nothing is there for this one yet.
    expect(await read(NOW + HOUR)).toEqual({ entries: many(30), versions: [], whole: true });
  });

  it('takes one item for the few modules most players have', () => {
    expect(inParts(MODULES, many(4)).others).toEqual([]);
    expect(inParts(MODULES, many(200)).others).toHaveLength(15);
    expect(inParts(MODULES, many(4)).first.length).toBeLessThanOrEqual(964);
  });

  it('goes on without what no item can hold, and what has been gone for a month', async () => {
    const long = module(1, { name: 'x'.repeat(1000) });
    const old = { roomId: 'old', at: NOW - 31 * DAY, is: 'gone', name: '' } as MyModule;
    const lately = { ...old, roomId: 'lately', at: NOW - 29 * DAY };
    await writeOnDht(MODULES, HERE, [module(0), long, module(2), lately, old], NOW, []);
    expect((await read()).entries).toEqual([module(0), module(2), lately]);
  });

  it('is the player\'s alone', async () => {
    await writeOnDht(MODULES, HERE, many(9), NOW, []);
    const mine = [...items.keys()];
    importRecoveryKey(key(2));
    await writeOnDht(MODULES, HERE, many(9), NOW, []);
    expect(new Set([...items.keys()]).size).toBe(2 * mine.length); // under keys of their own
    items.clear();
    for (const k of requests.splice(0)) expect(k).toMatch(/^write/);
    importRecoveryKey(key(1));
    await writeOnDht(MODULES, HERE, many(9), NOW, []);
    // Another player who knew where to look has a value that opens for nobody else.
    const [first] = items.values();
    importRecoveryKey(key(2));
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ ok: true, done: true, notes: [first] }) }));
    expect((await read()).entries).toEqual([]);
  });

  it('stays the player\'s where another one takes over the computer between two parts', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answered = await node(url, init);
      importRecoveryKey(key(2));
      return answered;
    });
    await writeOnDht(MODULES, HERE, many(9), NOW, []);
    vi.stubGlobal('fetch', node);
    expect((await read()).entries).toEqual([]);
    importRecoveryKey(key(1));
    expect((await read()).entries).toEqual(many(9));
  });

  it('goes nowhere near another player\'s, where they take over while it is sealed', async () => {
    const leaving = writeOnDht(MODULES, HERE, many(9), NOW, []);
    importRecoveryKey(key(2));
    await leaving;
    expect((await read()).versions).toEqual([]);
    importRecoveryKey(key(1));
    expect((await read()).entries).toEqual(many(9));
  });

  it('can be written over one of a computer whose clock runs fast', async () => {
    await writeOnDht(MODULES, HERE, [module(1)], NOW + DAY, []);
    const ahead = items.values().next().value!;
    items.clear();
    await writeOnDht(MODULES, HERE, [module(1)], NOW, []);
    const [k] = items.keys();
    items.set(k, { ...items.get(k)!, seq: ahead.seq });
    const { versions } = await read();
    expect(versions).toEqual([NOW + DAY]);
    expect(await writeOnDht(MODULES, HERE, [module(1), module(2)], NOW, versions!)).toBe('stored');
    expect(await read()).toMatchObject({ entries: [module(1), module(2)], versions: [NOW + DAY + 1] });
  });

  it('is not written over by a computer that has not seen it', async () => {
    await writeOnDht(MODULES, HERE, [module(1)], NOW, []);
    expect(await writeOnDht(MODULES, HERE, [module(2)], NOW + 5, [])).toBe('refused');
    expect(await writeOnDht(MODULES, HERE, [module(2)], NOW + 5, [NOW - 5])).toBe('refused');
    expect((await read()).entries).toEqual([module(1)]);
    expect(await writeOnDht(MODULES, HERE, [module(2)], NOW + 5, [NOW])).toBe('stored');
  });

  it('is read as one computer left it, while another writes a longer or a shorter one', async () => {
    await writeOnDht(MODULES, HERE, many(20), NOW, []);
    const lists = [many(3), many(30).slice(10), many(30)];
    for (const next of lists) {
      const before = await read();
      let written = 0;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const answered = await node(url, init);
        // The first part of this hour is with the reader, and the others are not yet.
        if (url.endsWith([...items.keys()].find((k) => items.get(k)!.seq === before.versions![0])!) && written++ === 0) {
          vi.stubGlobal('fetch', node);
          expect(await writeOnDht(MODULES, HERE, next, NOW, before.versions!)).toBe('stored');
        }
        return answered;
      });
      expect(await read()).toEqual(before);
      expect(written).toBe(1);
      expect((await read()).entries).toEqual(next);
    }
  });

  it('is asked for once where it lies there from two hours', async () => {
    await writeOnDht(MODULES, HERE, many(30), NOW, []);
    await writeOnDht(MODULES, HERE, many(30), NOW + HOUR, []);
    const rooms = async (now: number): Promise<number> => new Set((await read(now)).entries.map((m) => m.roomId)).size;
    const { others } = inParts(MODULES, many(30));
    expect(others.length).toBeGreaterThan(4);
    requests = [];
    expect([await rooms(NOW + HOUR), requests.length]).toEqual([30, 3 + others.length]);
    // …and the one of the hour before beside it, where it says something else.
    await writeOnDht(MODULES, HERE, many(50).slice(20), NOW + HOUR, [NOW + HOUR]);
    expect(await rooms(NOW + HOUR)).toBe(50);
  });

  it('leaves room for other requests to the node', async () => {
    let [now, most] = [0, 0];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      most = Math.max(most, ++now);
      await new Promise(setImmediate);
      return node(url, init).finally(() => { now--; });
    });
    await writeOnDht(MODULES, HERE, many(40), NOW, []);
    expect([now, most]).toEqual([0, 4]);
    most = 0;
    expect(await Promise.all([read(), read(NOW + HOUR)])).toHaveLength(2);
    expect([now, most]).toEqual([0, 4]);
    // One that goes wrong lets the next one through too.
    answer = () => 'silent';
    await Promise.allSettled([read(), writeOnDht(MODULES, HERE, many(40), NOW, []), writeOnDht(MODULES, HERE, many(1), NOW, [])]);
    answer = () => 'whole';
    expect((await read()).entries).toEqual(many(40));
  });

  it('stands until all parts of the next one are there', async () => {
    await writeOnDht(MODULES, HERE, many(3), NOW, []);
    const [first] = items.keys();
    let parts = 0;
    answer = (k) => (k !== first && ++parts === 2 ? 'cut' : 'whole');
    expect(await writeOnDht(MODULES, HERE, many(20), NOW, [NOW])).toBe('lost');
    answer = () => 'whole';
    expect(await read()).toEqual({ entries: many(3), versions: [NOW], whole: true });
  });

  it('has no versions to write over where a part of it did not come in', async () => {
    await writeOnDht(MODULES, HERE, many(20), NOW - HOUR, []);
    const [same, earlier] = [...items.keys()].slice(-2); // the first part goes out last
    await writeOnDht(MODULES, HERE, many(20), NOW, []);
    const [another, first] = [...items.keys()].slice(-2);
    for (const how of ['silent', 'cut', 'part'] as const) {
      answer = (k) => (k === first ? how : 'whole');
      expect(await read()).toMatchObject({ versions: null, whole: false });
      // The hour before is there: this one can be written, and that one is asked for again.
      answer = (k) => (k === earlier ? how : 'whole');
      expect(await read()).toMatchObject({ versions: [NOW], whole: false });
    }
    for (const how of ['silent', 'cut'] as const) {
      answer = (k) => (k === another || k === same ? how : 'whole');
      const there = await read();
      expect(there).toMatchObject({ versions: null, whole: false });
      expect(new Set(there.entries.map((m) => m.roomId)).size).toBeGreaterThan(15);
    }
    // There is only one of a further part: it is enough that it came in.
    answer = (k) => (k === another || k === same ? 'part' : 'whole');
    expect(await read()).toMatchObject({ versions: [NOW], whole: true });
  });

  it('has a part that is gone under one hour from the other, whichever is read first', async () => {
    const hours: string[][] = [];
    for (const now of [NOW - HOUR, NOW]) {
      await writeOnDht(MODULES, HERE, many(20), now, []);
      hours.push([...items.keys()].slice(-2));
    }
    const { others } = inParts(MODULES, many(20));
    for (const [part] of hours) {
      const kept = items.get(part)!;
      items.delete(part);
      for (const [, late] of hours) {
        vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
          if (url.endsWith(late)) await new Promise((go) => setTimeout(go, 20));
          return node(url, init);
        });
        requests = [];
        const { entries, versions, whole } = await read();
        expect([new Set(entries.map((m) => m.roomId)).size, versions, whole]).toEqual([20, [NOW], true]);
        expect(requests.length).toBeLessThanOrEqual(3 + others.length + 1);
      }
      items.set(part, kept);
    }
  });

  describe('where its nodes hold different versions', () => {
    /** The first part of each list, as a computer wrote it that had read nothing. */
    const written = async (list: MyModule[], now: number): Promise<DhtNote> => {
      await writeOnDht(MODULES, HERE, list, now, []);
      const [k, item] = [...items].at(-1)!;
      items.delete(k);
      return item;
    };
    /** Five nodes that keep the first part, each by the rules. The computer's own
     *  node says what most of them did (dht_note.rs). */
    const five = (held: (DhtNote | undefined)[]): void => {
      const { k } = held.find((item) => item)!;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const { cas, ...sent } = JSON.parse(String(init?.body ?? '{}')) as DhtNote & { cas?: number };
        if ((sent.k ?? url.split('k=')[1]) !== k) return node(url, init);
        const notes = held.filter((item, i) => item && held.findIndex((other) => other?.sig === item.sig) === i);
        if (!init?.body) return { status: 200, json: async () => ({ ok: true, done: true, notes }) };
        const takes = held.map((item) => !item || (sent.seq >= item.seq && (cas ?? item.seq) === item.seq));
        takes.forEach((take, i) => { if (take) held[i] = sent; });
        return { status: takes.filter((take) => take).length > 2 ? 200 : 409 };
      });
    };
    const seqs = (held: (DhtNote | undefined)[]): (number | undefined)[] => held.map((item) => item?.seq);

    it('takes in all of them, and leaves one in place of each', async () => {
      const [mine, theirs] = [await written(many(9), NOW), await written(many(18).slice(9), NOW + 5)];
      const held = [mine, mine, theirs, undefined, theirs];
      five(held);
      const { entries, versions, whole } = await read();
      expect([new Set(entries), versions, whole]).toEqual([new Set(many(18)), [NOW, NOW + 5], true]);
      expect(await writeOnDht(MODULES, HERE, many(18), NOW, versions!)).toBe('stored');
      expect(seqs(held)).toEqual(Array(5).fill(NOW + 6));
      expect(await read()).toEqual({ entries: many(18), versions: [NOW + 6], whole: true });
    });

    it('leaves alone one that came in since, and finds that out where most nodes hold it', async () => {
      const [first, second, late] = [await written([module(1)], NOW), await written([module(2)], NOW + 5), await written([module(3)], NOW + 7)];
      for (const [held, outcome] of [[[first, second, late, second, second], 'stored'], [[first, late, late, second, late], 'refused']] as const) {
        const after: DhtNote[] = [...held];
        five(after);
        expect(await writeOnDht(MODULES, HERE, [module(1), module(2)], NOW + 9, [NOW, NOW + 5])).toBe(outcome);
        expect(seqs(after)).toEqual(held.map((item) => (item === late ? NOW + 7 : NOW + 9)));
      }
    });

    it('asks no further once a write did not get there', async () => {
      for (const [answers, outcome] of [[[504], 'lost'], [[409, 504], 'refused']] as const) {
        const slow = vi.fn(async () => ({ status: answers[slow.mock.calls.length - 1] }));
        vi.stubGlobal('fetch', slow);
        expect(await writeOnDht(MODULES, HERE, [module(1)], NOW, [NOW - 5, NOW - 9, NOW - 12])).toBe(outcome);
        expect(slow).toHaveBeenCalledTimes(answers.length);
      }
    });
  });
});

describe('the list in the home', () => {
  const lists = (doc: Y.Doc) => doc.getMap<{ day: number; sealed: string }>(MODULES.homeMap);
  const read = async (doc: Y.Doc, roomId = 'den'): Promise<unknown[]> => (await readInHome(MODULES, doc, roomId)).entries;
  /** As a computer does that has read what is there. */
  const leave = async (doc: Y.Doc, n: number, now = NOW): Promise<boolean> =>
    leaveInHome(MODULES, doc, 'den', many(n), now, (await readInHome(MODULES, doc, 'den')).names);

  it('is there whole, and shows a visitor its day and its rough length', async () => {
    const doc = new Y.Doc();
    await leave(doc, 60);
    expect(await read(doc)).toEqual(many(60));
    const [[name, raw]] = [...lists(doc).entries()];
    expect(Object.keys(raw).sort()).toEqual(['day', 'sealed']);
    expect(raw.day).toBe(20_800);
    expect(atob(raw.sealed).length % 1024).toBe(0);
    expect(name).toMatch(/^[0-9a-f]{32}$/);
    await leave(doc, 1);
    expect([...lists(doc).values()].map(({ sealed }) => atob(sealed).length)).toEqual([1024]);
  });

  it('opens for nobody else, nor from another room', async () => {
    const doc = new Y.Doc();
    await leave(doc, 3);
    expect(await read(doc, 'shed')).toEqual([]);
    importRecoveryKey(key(2));
    expect(await read(doc)).toEqual([]);
    // They have a list of their own there, beside it.
    await leave(doc, 1);
    expect(lists(doc).size).toBe(2);
    importRecoveryKey(key(1));
    expect(await read(doc)).toHaveLength(3);
  });

  it('is written again only when it changed, or once a month', async () => {
    const doc = new Y.Doc();
    let writes = 0;
    doc.on('update', () => { writes++; });
    const after = async (n: number, now: number): Promise<number> => {
      await leave(doc, n, now);
      return writes;
    };
    expect([await after(3, NOW), await after(3, NOW + 29 * DAY), await after(4, NOW + 29 * DAY), await after(4, NOW + 58 * DAY), await after(4, NOW + 59 * DAY)])
      .toEqual([1, 1, 2, 2, 3]);
  });

  it('leaves alone what came in after it was read, and what it cannot read', async () => {
    const doc = new Y.Doc();
    await leave(doc, 1);
    const { names } = await readInHome(MODULES, doc, 'den');
    await leave(doc, 3); // another computer of the player's
    await leaveInHome(MODULES, doc, 'den', many(9).slice(8), NOW, names);
    expect(new Set(await read(doc))).toEqual(new Set([...many(3), module(8)]));
    lists(doc).set('of a newer game', { day: 20_800, sealed: 'AAAA' });
    await leave(doc, 9);
    expect([...lists(doc).keys()]).toHaveLength(2);
    expect(await read(doc)).toEqual(many(9));
  });

  it('is one again after two computers wrote it apart from each other, also where one says no more than the other', async () => {
    const docs = [new Y.Doc(), new Y.Doc()];
    const meet = (): void => {
      for (const [to, from] of [docs, [...docs].reverse()]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    };
    await leave(docs[0], 1);
    meet();
    await Promise.all([leave(docs[0], 3), leave(docs[1], 5)]);
    meet();
    expect(docs.map((doc) => lists(doc).size)).toEqual([2, 2]);
    for (const doc of docs) expect(await read(doc)).toEqual(expect.arrayContaining(many(5)));
    await Promise.all(docs.map((doc) => leave(doc, 5))); // …both see to it
    meet();
    for (const doc of docs) expect([lists(doc).size, await read(doc)]).toEqual([1, many(5)]);
  });

  /** What is there under the player's name and opens for nobody. A guest can leave
   *  that: the name is there to be seen. */
  const leaveJunk = async (doc: Y.Doc, n: number): Promise<void> => {
    const probe = new Y.Doc();
    await leave(probe, 1);
    const [name] = lists(probe).keys();
    for (let i = 0; i < n; i++) lists(doc).set(`${name.slice(0, 16)}${i}`, { day: 99_999, sealed: i === 0 ? 'A'.repeat(1_000_004) : 'AAAA' });
  };

  it('is found in the end behind any number of things that only have the player\'s name, and those go', async () => {
    const doc = new Y.Doc();
    await leaveJunk(doc, 100);
    await leaveInHome(MODULES, doc, 'den', many(3), NOW, []); // the laptop's, which is off by now
    let modules = many(1).slice(1);
    let turns = 0;
    for (let whole = false; !whole; turns++) {
      const read = await readInHome(MODULES, doc, 'den');
      modules = [...modules, ...read.entries];
      whole = read.whole;
      expect(await leaveInHome(MODULES, doc, 'den', modules, NOW, read.names)).toBe(true);
    }
    expect([turns, modules, lists(doc).size]).toEqual([7, many(3), 1]);
  });

  it('makes room for itself among those of others, by the one renewed longest ago', async () => {
    const doc = new Y.Doc();
    for (let i = 0; i < 64; i++) lists(doc).set(`other-${i}`, { day: 100 + ((i * 7) % 64), sealed: 'x' });
    lists(doc).set('junk', 7 as never);
    await leave(doc, 1);
    expect(lists(doc).size).toBe(64);
    expect([lists(doc).has('junk'), lists(doc).has('other-0'), lists(doc).has('other-1')]).toEqual([false, false, true]);
  });

  it('is looked for under the player\'s names alone, and never without end, whatever others leave there', async () => {
    const doc = new Y.Doc();
    await leave(doc, 3);
    const [[own, { sealed }]] = [...lists(doc).entries()];
    const day = 20_800;
    const tries = async (): Promise<number> => {
      const before = tried;
      expect(await read(doc)).toEqual(expect.arrayContaining(many(3)));
      return tried - before;
    };
    for (let i = 0; i < 300; i++) lists(doc).set(`other-${i}`, { day, sealed });
    expect(await tries()).toBe(1);
    // They can see the player's name there, and use it.
    for (let i = 0; i < 40; i++) lists(doc).set(`${own.slice(0, 16)}${i}`, { day, sealed: i === 0 ? 'A'.repeat(1_000_004) : sealed });
    expect(await tries()).toBe(15);
  });

  it('stays as it lies there where another player loads their backup while the next one is being sealed', async () => {
    const doc = new Y.Doc();
    await leave(doc, 3);
    const { names } = await readInHome(MODULES, doc, 'den');
    const leaving = leaveInHome(MODULES, doc, 'den', many(4), NOW, names);
    importRecoveryKey(key(2));
    await leaving;
    expect(await read(doc)).toEqual([]);
    importRecoveryKey(key(1));
    expect([[...lists(doc).keys()], await read(doc)]).toEqual([names, many(3)]);
  });

  it('is not taken for junk where another player loads their backup while it is read', async () => {
    const doc = new Y.Doc();
    for (const n of [1, 2, 3]) await leaveInHome(MODULES, doc, 'den', many(n), NOW, []);
    const reading = readInHome(MODULES, doc, 'den');
    importRecoveryKey(key(2));
    expect(await reading).toMatchObject({ entries: many(1), names: [[...lists(doc).keys()][0]] });
  });

  it('is not left where none of their computers would open it, for its length', async () => {
    const doc = new Y.Doc();
    const [long, longer] = [700_000, 760_000].map((length) => [module(1, { name: 'x'.repeat(length) })]);
    await leaveInHome(MODULES, doc, 'den', longer, NOW, []);
    expect(lists(doc).size).toBe(0);
    await leaveInHome(MODULES, doc, 'den', long, NOW, []);
    expect(await read(doc)).toEqual(long);
  });

  it('reads nothing from what makes no sense', async () => {
    const doc = new Y.Doc();
    await leave(doc, 1);
    const [name] = lists(doc).keys();
    for (const raw of [undefined, 7, { day: 1 }, { day: 1, sealed: '*' }, { day: Math.floor(NOW / DAY), sealed: 'AAAA' }]) {
      lists(doc).set(name, raw as never);
      expect(await read(doc)).toEqual([]);
      await leave(doc, 1); // …nor does it stand in the way
      expect(await read(doc)).toEqual(many(1));
    }
  });
});

describe('computers of one player', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  /** One of them. It asks whose list it is before everything it does with it, so
   *  that is where its own storage comes in. */
  const computer = (name: string, { dht = true, home = null as Y.Doc | null, alone = false } = {}) => {
    const learned: string[] = [];
    const calls = { home: 0, notice: 0 };
    const state = { pub: ME, home };
    const exchange = createListExchange(MODULES, {
      pub: () => {
        at = name;
        return state.pub;
      },
      hasOthers: () => !alone,
      notice: () => void calls.notice++,
      node: () => (dht ? 'http://node' : null),
      home: async () => {
        calls.home++;
        return state.home && { roomId: 'den', doc: state.home };
      },
      learned: (news) => learned.push(...news.map(({ now: { roomId, is, key } }) => `${roomId} ${is}${key ? ` by ${key}` : ''}`)),
      now: Date.now,
    });
    /** Play on it until nothing more happens. */
    const play = async (): Promise<string[]> => {
      at = name;
      for (let i = 0; i < 8; i++) {
        await vi.advanceTimersByTimeAsync(3_000);
        await allSealed();
      }
      return learned.splice(0);
    };
    const said = (): string[] => {
      at = name;
      return myModules(ME, Date.now()).map((m) => `${m.roomId} ${m.is}`).sort();
    };
    const say = (roomId: string): void => {
      at = name;
      if (sayOfModule(ME, { roomId, is: 'own', name: roomId }, Date.now())) exchange.soon();
    };
    return { exchange, state, calls, play, said, say };
  };

  it('tell each other over the DHT, one after the other was closed', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop')];
    desktop.say('den');
    desktop.say('greenhouse');
    expect(await desktop.play()).toEqual([]);
    laptop.say('ship');
    expect(await laptop.play()).toEqual(['den own', 'greenhouse own']);
    expect(laptop.said()).toEqual(['den own', 'greenhouse own', 'ship own']);
    // An hour on, back at the desktop. The ship is news there; a module was given away.
    vi.setSystemTime(NOW + HOUR);
    at = 'desktop';
    sayGone(ME, 'greenhouse', Date.now());
    desktop.exchange.soon();
    expect(await desktop.play()).toEqual(['ship own']);
    laptop.exchange.soon();
    expect(await laptop.play()).toEqual(['greenhouse gone']);
    expect(laptop.said()).toEqual(desktop.said());
  });

  it('tell each other over the home alone', async () => {
    const home = new Y.Doc();
    const [desktop, laptop] = [computer('desktop', { dht: false, home }), computer('laptop', { dht: false, home })];
    desktop.say('den');
    await desktop.play();
    laptop.say('ship');
    expect(await laptop.play()).toEqual(['den own']);
    desktop.exchange.soon();
    expect(await desktop.play()).toEqual(['ship own']);
    expect(requests).toEqual([]);
  });

  it('leave it once more where the player left their home while it was being sealed', async () => {
    const [left, now] = [new Y.Doc(), new Y.Doc()];
    const laptop = computer('laptop', { dht: false, home: left });
    left.getMap(MODULES.homeMap).observe(() => { laptop.state.home = now; }); // too late for that one
    laptop.say('den');
    await laptop.play();
    expect((await readInHome(MODULES, now, 'den')).entries.map((m) => m.roomId)).toEqual(['den']);
    // Two rounds, each of which asks for the home before and after, and then no more.
    expect(laptop.calls).toEqual({ home: 4, notice: 2 });
  });

  it('keep the ways in by both, where one had the player in a module while the other gave it a new name', async () => {
    const home = new Y.Doc();
    const [desktop, laptop, tablet] = ['desktop', 'laptop', 'tablet'].map((name) => computer(name, { dht: false, home }));
    const den = { roomId: 'den', is: 'own' as const, name: 'Den', key: 'k', nodes: ['desktop'] };
    const says = async (name: string, one: typeof desktop, said = {}): Promise<void> => {
      at = name;
      sayOfModule(ME, { ...den, ...said }, Date.now());
      one.exchange.soon();
      await one.play();
    };
    await says('desktop', desktop);
    await says('laptop', laptop);
    // The laptop is off again before anybody hears of it.
    at = 'laptop';
    sayOfModule(ME, { ...den, nodes: ['laptop', 'desktop'] }, Date.now());
    await says('desktop', desktop, { name: 'Lair' });
    laptop.exchange.soon();
    await laptop.play();
    for (const [name, one] of [['tablet', tablet], ['desktop', desktop]] as const) {
      one.exchange.soon();
      await one.play();
      at = name;
      expect(myModules(ME, Date.now())).toMatchObject([{ name: 'Lair', nodes: ['desktop', 'laptop'] }]);
    }
  });

  it('hear of a module with the way in that they had, where the word of it names none', async () => {
    const home = new Y.Doc();
    const [desktop, laptop] = ['desktop', 'laptop'].map((name) => computer(name, { dht: false, home }));
    laptop.say('den'); // walked into there first
    await laptop.play();
    at = 'desktop';
    sayOfModule(ME, { roomId: 'den', is: 'building', name: '', key: 'k' }, NOW);
    desktop.exchange.soon();
    expect(await desktop.play()).toEqual(['den own by k']);
  });

  it('go on until they have seen all that lies in the home, and no longer', async () => {
    const home = new Y.Doc();
    const lists = home.getMap<unknown>(MODULES.homeMap);
    const laptop = computer('laptop', { dht: false, home });
    laptop.say('den');
    await laptop.play();
    const [[name, list]] = [...lists.entries()];
    lists.clear();
    // Lists of a newer game, which stay, and junk that a guest left before the laptop's.
    const newer = noteKind('my-modules', 'ssf-my-modules:v1', 1_000_000);
    const sealed = Buffer.from(await newer.seal('home:den', new TextEncoder().encode('{"v":2}'), 1024)).toString('base64');
    for (let i = 0; i < 60; i++) lists.set(`${name.slice(0, 16)}${i}`, { day: 99_999, sealed: i < 3 ? sealed : 'AAAA' });
    lists.set(name, list);
    const desktop = computer('desktop', { dht: false, home });
    desktop.say('ship');
    expect([await desktop.play(), desktop.said()]).toEqual([['den own'], ['den own', 'ship own']]);
    expect(lists.size).toBe(3 + 1);
    // More of those than are read at a time, and nothing left to do about it.
    for (let i = 0; i < 20; i++) lists.set(`${name.slice(0, 16)}n${i}`, { day: 99_999, sealed });
    const before = desktop.calls.home;
    desktop.say('attic');
    await desktop.play();
    expect(desktop.calls.home - before).toBeLessThanOrEqual(2);
  });

  it('come to one list when both wrote in the home at once, and then leave it alone', async () => {
    const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
    let updates = 0;
    const link = (): void => {
      for (const [from, to] of [[mine, theirs], [theirs, mine]]) {
        from.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin === 'link') return;
          updates++;
          Y.applyUpdate(to, update, 'link');
        });
        Y.applyUpdate(to, Y.encodeStateAsUpdate(from), 'link');
      }
    };
    const [desktop, laptop] = [computer('desktop', { dht: false, home: mine }), computer('laptop', { dht: false, home: theirs })];
    desktop.say('den');
    await desktop.play();
    laptop.say('ship');
    await laptop.play();
    link(); // …each had written without a word of the other's
    // The desktop's game was closed by then. What it left is there all the same.
    desktop.exchange.stop();
    expect(await laptop.play()).toEqual(['den own']);
    desktop.exchange.soon();
    for (const one of [desktop, laptop, desktop, laptop]) await one.play();
    expect([desktop.said(), laptop.said()]).toEqual([['den own', 'ship own'], ['den own', 'ship own']]);
    const settled = updates;
    expect(settled).toBeLessThan(4);
    for (const one of [desktop, laptop]) await one.play();
    expect(updates).toBe(settled);
    expect(mine.getMap(MODULES.homeMap).size).toBe(1);
  });

  it('write nothing over a list they could not read', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop')];
    desktop.say('den');
    await desktop.play();
    answer = () => 'cut';
    laptop.say('ship');
    await laptop.play();
    expect(writes()).toBe(1);
    answer = () => 'whole';
    laptop.exchange.soon();
    expect(await laptop.play()).toEqual(['den own']);
    desktop.exchange.soon();
    expect(await desktop.play()).toEqual(['ship own']);
  });

  it('write nothing over a later list than came in, and ask for the rest by themselves', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop')];
    desktop.say('den');
    await desktop.play();
    early = new Map(items); // the rest of the DHT's nodes answer too late
    desktop.say('greenhouse');
    await desktop.play();
    const written = [...items.values()];
    answer = () => 'part';
    laptop.say('ship');
    expect(await laptop.play()).toEqual(['den own']);
    expect([...items.values()]).toEqual(written);
    answer = () => 'whole';
    for (let i = 0; i < 5; i++) await laptop.play();
    expect(laptop.said()).toEqual(['den own', 'greenhouse own', 'ship own']);
    desktop.exchange.soon();
    expect(await desktop.play()).toEqual(['ship own']);
  });

  it('lose nothing where they write at the same time', async () => {
    const all = ['laptop', 'desktop', 'travel'].map((name) => computer(name));
    for (const one of all) one.say(`of-${all.indexOf(one)}`);
    await all[0].play(); // …the others play on beside it
    const { entries, versions } = await readOnDht(MODULES, 'http://node', Date.now());
    expect(entries.map((m) => m.roomId).sort()).toEqual(['of-0', 'of-1', 'of-2']);
    expect(versions).toHaveLength(1);
    for (const one of all) one.exchange.soon();
    await all[0].play();
    for (const one of all) expect(one.said()).toEqual(['of-0 own', 'of-1 own', 'of-2 own']);
  });

  it('try again later where another one always comes in between, and where a list did not get there', async () => {
    const desktop = computer('desktop');
    for (const status of [409, 503]) {
      let [refusing, tried] = [true, 0];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && refusing) tried++;
        return init?.method === 'POST' && refusing ? { status } : node(url, init);
      });
      desktop.say(`module-${status}`);
      await desktop.play();
      expect(tried).toBe(status === 409 ? 3 : 1);
      refusing = false;
      await desktop.play();
      expect((await readOnDht(MODULES, 'http://node', Date.now())).entries.map((m) => m.roomId)).toContain(`module-${status}`);
    }
  });

  it('ask again for the list of the hour before, where it did not come in', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop')];
    desktop.say('den');
    await desktop.play();
    const [k] = items.keys();
    vi.setSystemTime(NOW + HOUR);
    answer = (asked) => (asked === k ? 'cut' : 'whole');
    laptop.say('ship');
    expect(await laptop.play()).toEqual([]);
    expect(items.size).toBe(2);
    answer = () => 'whole';
    expect(await laptop.play()).toEqual(['den own']);
    expect((await readOnDht(MODULES, 'http://node', Date.now() + 2 * HOUR)).entries.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
  });

  it('ask a DHT that does not answer less and less often, and then no more', async () => {
    const desktop = computer('desktop');
    answer = () => 'silent';
    desktop.say('den');
    const asked: number[] = [];
    for (let minute = 0; minute < 40; minute++) {
      const before = desktop.calls.notice;
      for (let i = 0; i < 20; i++) {
        await vi.advanceTimersByTimeAsync(3_000);
        await allSealed();
      }
      if (desktop.calls.notice > before) asked.push(minute);
    }
    expect(desktop.calls.notice).toBe(6);
    expect(asked.at(-1)).toBeLessThan(18);
    answer = () => 'whole';
    desktop.exchange.soon();
    await desktop.play();
    expect(items.size).toBe(1);
  });

  it('keep to a change that was made while the DHT did not answer', async () => {
    const desktop = computer('desktop');
    const waiting: ((why: Error) => void)[] = [];
    vi.stubGlobal('fetch', () => new Promise((_, reject) => waiting.push(reject)));
    desktop.say('den');
    await desktop.play();
    desktop.say('ship'); // …due in 3 seconds, and not when the DHT is asked again
    vi.stubGlobal('fetch', node);
    for (const reject of waiting) reject(new Error('no answer'));
    await desktop.play();
    expect((await readOnDht(MODULES, 'http://node', Date.now())).entries.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
  });

  it('pass on by one way what came by the other', async () => {
    const desktop = computer('desktop');
    desktop.say('den');
    await desktop.play();
    const home = new Y.Doc();
    const laptop = computer('laptop', { home });
    const written = new Promise<void>((resolve) => home.getMap(MODULES.homeMap).observe(() => resolve()));
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      await written; // the home is done by the time the DHT answers
      return node(url, init);
    });
    laptop.say('ship');
    expect(await laptop.play()).toEqual(['den own']);
    expect((await readInHome(MODULES, home, 'den')).entries.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
  });

  it('are asked for nothing when there is only one, and once a page otherwise', async () => {
    const only = computer('desktop', { alone: true });
    only.exchange.once();
    only.say('den');
    await only.play();
    expect([requests, only.calls]).toEqual([[], { home: 0, notice: 0 }]);
    const two = computer('laptop');
    two.exchange.once();
    await two.play();
    two.exchange.once();
    await two.play();
    expect(two.calls.home).toBe(1);
    two.exchange.stop(); // another player: they are asked anew
    two.exchange.once();
    await two.play();
    expect(two.calls.home).toBe(2);
  });

  it('go one exchange at a time, with what was said meanwhile in the next', async () => {
    const desktop = computer('desktop');
    let release = (): void => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!init?.method) await held;
      return node(url, init);
    });
    desktop.say('den');
    await desktop.play();
    desktop.say('ship');
    await desktop.play();
    expect([desktop.calls.home, requests]).toEqual([1, []]);
    release();
    await desktop.play();
    expect(desktop.calls.home).toBe(2);
    expect((await readOnDht(MODULES, 'http://node', Date.now())).entries.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
  });

  it('stop where another player takes over the computer meanwhile', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop', { home: new Y.Doc() })];
    desktop.say('den');
    await desktop.play();
    const written = requests.length;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answered = await node(url, init);
      laptop.state.pub = 'another-key';
      return answered;
    });
    laptop.exchange.soon();
    expect(await laptop.play()).toEqual([]);
    expect(requests.slice(written).every((one) => one.startsWith('read'))).toBe(true);
    expect(laptop.said()).toEqual([]);
  });
});
