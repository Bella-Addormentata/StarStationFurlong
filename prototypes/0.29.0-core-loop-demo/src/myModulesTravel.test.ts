/**
 * 🏘️✉️ The list of the player's modules on its way: what one computer leaves on
 * the DHT and in the home, the others take in, and nobody else can read. No
 * list is written over by a computer that has not seen it.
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
const { subtle } = crypto;
vi.stubGlobal('crypto', {
  getRandomValues: crypto.getRandomValues.bind(crypto),
  subtle: new Proxy(subtle, {
    get: (_, name: 'encrypt') => (...given: Parameters<SubtleCrypto['encrypt']>) => {
      sealing++;
      return subtle[name](...given).finally(() => { sealing--; });
    },
  }),
});
const allSealed = async (): Promise<void> => {
  do await new Promise(setImmediate); while (sealing > 0);
};

const { importRecoveryKey } = await import('./keypair');
const { myModules, sayGone, sayOfModule } = await import('./myModules');
const { HOME_LISTS_MAP, createModuleExchange, inParts, leaveInHome, readInHome, readOnDht, writeOnDht } = await import('./myModulesTravel');
type MyModule = import('./myModules').MyModule;

const ME = 'my-key';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 20_800 * DAY + HOUR / 2;
const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, 'a');
const module = (n: number, over: Partial<MyModule> = {}): MyModule => ({
  roomId: `module-${n.toString(16).padStart(6, '0')}`, at: NOW - n, is: 'own', name: `Greenhouse number ${n}`,
  key: Buffer.alloc(32, n).toString('base64'), nodes: [nodeId(1), nodeId(2)], by: '1y5vgf3.0', ...over,
});
const many = (n: number): MyModule[] => Array.from({ length: n }, (_, i) => module(i));

/** The DHT, by the rules of its nodes (BEP 44), behind this computer's node. */
const items = new Map<string, DhtNote>();
/** What becomes of a request, by the key it is for. `part`: what came in before
 *  the time was up; `cut`: nothing did. */
let answer: (key: string) => 'whole' | 'part' | 'cut' | 'silent' = () => 'whole';
/** What the nodes hold that answer a `part`: not always the latest. */
let early = items;
let requests: string[] = [];
const node = async (url: string, init?: RequestInit): Promise<{ json(): Promise<unknown> }> => {
  const sent = init?.method === 'POST' ? (JSON.parse(String(init.body)) as DhtNote) : null;
  const k = sent?.k ?? url.split('k=')[1];
  requests.push(`${sent ? 'write' : 'read'} ${k.slice(0, 8)}`);
  if (answer(k) === 'silent') throw new Error('no answer');
  if (!sent) {
    const how = answer(k);
    const found = (how === 'part' ? early : items).get(k);
    return { json: async () => ({ ok: true, done: how === 'whole', notes: found && how !== 'cut' ? [found] : [] }) };
  }
  const held = items.get(k);
  if (!held || sent.seq > held.seq || (sent.seq === held.seq && sent.v === held.v)) items.set(k, sent);
  return { json: async () => ({ ok: true }) };
};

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
  it('lies there in items of one length, the latest word first, and is read back whole', async () => {
    await writeOnDht('http://node', many(30), NOW, []);
    expect(items.size).toBeGreaterThan(5);
    expect(items.size).toBeLessThanOrEqual(8);
    expect(new Set([...items.values()].map((item) => atob(item.v).length))).toEqual(new Set([992]));
    const there = await readOnDht('http://node', NOW + HOUR);
    expect(there.modules).toEqual(many(30));
    expect(there.versions).toEqual([0]); // …of the hour before: nothing is there for this one yet
    expect((await readOnDht('http://node', NOW)).versions).toEqual(Array(items.size).fill(NOW));
  });

  it('takes one item for the few modules most players have', () => {
    expect(inParts(many(4))).toHaveLength(1);
    expect(inParts(many(200))).toHaveLength(8);
    expect(inParts([])).toEqual([]);
  });

  it('goes on without what no item can hold, and what has been gone for a month', async () => {
    const long = module(1, { name: 'x'.repeat(1000) });
    const old = { roomId: 'old', at: NOW - 31 * DAY, is: 'gone', name: '' } as MyModule;
    const lately = { ...old, roomId: 'lately', at: NOW - 29 * DAY };
    await writeOnDht('http://node', [module(0), long, module(2), lately, old], NOW, []);
    expect((await readOnDht('http://node', NOW)).modules).toEqual([module(0), module(2), lately]);
  });

  it('is the player\'s alone', async () => {
    await writeOnDht('http://node', many(9), NOW, []);
    const mine = [...items.keys()];
    importRecoveryKey(key(2));
    await writeOnDht('http://node', many(9), NOW, []);
    expect(new Set([...items.keys()]).size).toBe(2 * mine.length); // under keys of their own
    items.clear();
    for (const k of requests.splice(0)) expect(k).toMatch(/^write/);
    importRecoveryKey(key(1));
    await writeOnDht('http://node', many(9), NOW, []);
    // Another player who knew where to look has a value that opens for nobody else.
    const [first] = items.values();
    importRecoveryKey(key(2));
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ ok: true, done: true, notes: [first] }) }));
    expect((await readOnDht('http://node', NOW)).modules).toEqual([]);
  });

  it('stays the player\'s where another one takes over the computer between two parts', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answered = await node(url, init);
      importRecoveryKey(key(2));
      return answered;
    });
    await writeOnDht('http://node', many(9), NOW, []);
    vi.stubGlobal('fetch', node);
    expect((await readOnDht('http://node', NOW)).modules).toEqual([]);
    importRecoveryKey(key(1));
    expect((await readOnDht('http://node', NOW)).modules).toEqual(many(9));
  });

  it('goes nowhere near another player\'s, where they take over while it is sealed', async () => {
    const leaving = writeOnDht('http://node', many(9), NOW, []);
    importRecoveryKey(key(2));
    await leaving;
    expect((await readOnDht('http://node', NOW)).versions).toEqual([0]);
    importRecoveryKey(key(1));
    expect((await readOnDht('http://node', NOW)).modules).toEqual(many(9));
  });

  it('can be written over one of a computer whose clock runs fast', async () => {
    await writeOnDht('http://node', [module(1)], NOW, [NOW + DAY]);
    const { versions } = await readOnDht('http://node', NOW);
    expect(versions).toEqual([NOW + DAY + 1]);
    await writeOnDht('http://node', [module(1), module(2)], NOW, versions!);
    expect((await readOnDht('http://node', NOW)).modules).toHaveLength(2);
  });

  it('has no versions to write over where this hour did not answer, or not to the end', async () => {
    await writeOnDht('http://node', many(20), NOW - HOUR, []);
    await writeOnDht('http://node', many(20), NOW, []);
    const [part0, part1] = [...items.keys()].slice(-items.size / 2);
    for (const how of ['silent', 'cut', 'part'] as const) {
      answer = (k) => (k === part1 ? how : 'whole');
      const there = await readOnDht('http://node', NOW);
      expect(there.versions).toBeNull();
      expect(there.modules.length).toBeGreaterThan(20); // the hour before is whole
      answer = (k) => (k === part0 ? how : 'whole');
      expect((await readOnDht('http://node', NOW)).versions).toBeNull();
    }
  });
});

describe('the list in the home', () => {
  const lists = (doc: Y.Doc) => doc.getMap<{ day: number; sealed: string }>(HOME_LISTS_MAP);
  const read = async (doc: Y.Doc, roomId = 'den'): Promise<unknown[]> => (await readInHome(doc, roomId)).modules;
  /** As a computer does that has read what is there. */
  const leave = async (doc: Y.Doc, n: number, now = NOW): Promise<void> =>
    leaveInHome(doc, 'den', many(n), now, (await readInHome(doc, 'den')).sealed);

  it('is there whole, and shows a visitor its day and its rough length', async () => {
    const doc = new Y.Doc();
    await leave(doc, 60);
    expect(await read(doc)).toEqual(many(60));
    const [[tag, raw]] = [...lists(doc).entries()];
    expect(Object.keys(raw).sort()).toEqual(['day', 'sealed']);
    expect(raw.day).toBe(20_800);
    expect(atob(raw.sealed).length % 1024).toBe(0);
    expect(tag).toMatch(/^[0-9a-f]{16}$/);
    await leave(doc, 1);
    expect(atob(lists(doc).get(tag)!.sealed)).toHaveLength(1024);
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

  it('is not written over what came in after it was read', async () => {
    const doc = new Y.Doc();
    const { sealed } = await readInHome(doc, 'den'); // nothing yet
    await leave(doc, 3); // another computer of the player's
    await leaveInHome(doc, 'den', many(1), NOW, sealed);
    expect(await read(doc)).toHaveLength(3);
  });

  it('makes room for itself among those of others, by the one renewed longest ago', async () => {
    const doc = new Y.Doc();
    for (let i = 0; i < 64; i++) lists(doc).set(`other-${i}`, { day: 100 + ((i * 7) % 64), sealed: 'x' });
    lists(doc).set('junk', 7 as never);
    await leave(doc, 1);
    expect(lists(doc).size).toBe(64);
    expect([lists(doc).has('junk'), lists(doc).has('other-0'), lists(doc).has('other-1')]).toEqual([false, false, true]);
  });

  it('reads nothing from what makes no sense', async () => {
    const doc = new Y.Doc();
    await leave(doc, 1);
    const [tag] = lists(doc).keys();
    for (const raw of [undefined, 7, { day: 1 }, { day: 1, sealed: '*' }, { day: 1, sealed: 'AAAA' }]) {
      lists(doc).set(tag, raw as never);
      expect(await read(doc)).toEqual([]);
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
    const exchange = createModuleExchange({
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
      learned: (news) => learned.push(...news.map((one) => `${one.now.roomId} ${one.now.is}`)),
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
    for (const one of [desktop, laptop, desktop, laptop]) await one.play();
    expect([desktop.said(), laptop.said()]).toEqual([['den own', 'ship own'], ['den own', 'ship own']]);
    const settled = updates;
    expect(settled).toBeLessThan(4);
    for (const one of [desktop, laptop]) await one.play();
    expect(updates).toBe(settled);
  });

  it('write nothing over a list they could not read', async () => {
    const [desktop, laptop] = [computer('desktop'), computer('laptop')];
    desktop.say('den');
    await desktop.play();
    answer = () => 'cut';
    laptop.say('ship');
    await laptop.play();
    expect(requests.filter((one) => one.startsWith('write'))).toHaveLength(1);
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
    expect((await readOnDht('http://node', Date.now())).modules.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
  });

  it('pass on by one way what came by the other', async () => {
    const desktop = computer('desktop');
    desktop.say('den');
    await desktop.play();
    const home = new Y.Doc();
    const laptop = computer('laptop', { home });
    const written = new Promise<void>((resolve) => home.getMap(HOME_LISTS_MAP).observe(() => resolve()));
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      await written; // the home is done by the time the DHT answers
      return node(url, init);
    });
    laptop.say('ship');
    expect(await laptop.play()).toEqual(['den own']);
    expect((await readInHome(home, 'den')).modules.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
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
    expect((await readOnDht('http://node', Date.now())).modules.map((m) => m.roomId).sort()).toEqual(['den', 'ship']);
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
