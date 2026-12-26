// earlyUpdates.ts tests: an update that comes before one it rests on goes into the doc after it, and
// nothing that was in a room is gone in between.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { EARLY_MS, EarlyUpdates, restsOn } from './earlyUpdates';
import { YjsSync } from './YjsSync';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A game, and all that it wrote, each time as an update of its own. */
class Game {
  readonly doc = new Y.Doc();
  readonly wrote: Uint8Array[] = [];
  readonly room = this.doc.getMap<unknown>('room');
  constructor(id: number, ...heard: Game[]) {
    this.doc.clientID = id;
    for (const { doc } of heard) this.hears(Y.encodeStateAsUpdate(doc));
    this.doc.on('update', (update: Uint8Array, origin: unknown) => { if (origin !== 'heard') this.wrote.push(update); });
  }
  hears(update: Uint8Array): void {
    Y.applyUpdate(this.doc, update, 'heard');
  }
  /** Write all of this at once, and nobody hears of it yet. */
  writes(what: Record<string, unknown>): Uint8Array {
    this.doc.transact(() => { for (const [key, value] of Object.entries(what)) this.room.set(key, value); });
    return this.wrote.at(-1)!;
  }
}

/** Somebody else who has heard of all this by now, and each time what they see at the mat then. */
function listener(...heard: Game[]) {
  const [bo, saw] = [new Game(999, ...heard), [] as unknown[]];
  bo.room.observe(({ keysChanged }) => { if (keysChanged.has('mat')) saw.push(bo.room.get('mat')); });
  const early = new EarlyUpdates(bo.doc, (update) => bo.hears(update));
  return { bo, saw, early };
}
const kept = (doc: Y.Doc): boolean => (doc.store as unknown as { pendingStructs: unknown }).pendingStructs !== null;

describe('an update that overtook the one before it', () => {
  it('waits for it, and nothing is gone in between', () => {
    const ann = new Game(1);
    ann.writes({ mat: 'here' });
    const { bo, saw, early } = listener(ann);
    const alone = listener(ann);
    const [first, second] = [ann.writes({ ann: 'waves' }), ann.writes({ mat: 'here, with ore on it' })];
    early.take(second);
    expect([bo.room.get('mat'), kept(bo.doc)]).toEqual(['here', false]);
    early.take(first);
    expect([saw, bo.room.toJSON()]).toEqual([['here, with ore on it'], { mat: 'here, with ore on it', ann: 'waves' }]);
    // (Without that the mat would have been away.)
    for (const update of [second, first]) alone.bo.hears(update);
    expect(alone.saw).toEqual([undefined, 'here, with ore on it']);
  });

  it('waits for one of another game, too', () => {
    const [ann, cy] = [new Game(1), new Game(2)];
    ann.writes({ mat: 'here' });
    cy.hears(ann.wrote[0]);
    const { bo, saw, early } = listener(ann);
    const news = ann.writes({ song: 'one' });
    cy.hears(news);
    const [other, on] = [cy.writes({ song: 'two', mat: 'there' }), new Map([[1, 2]])];
    expect([restsOn(other, bo.doc), restsOn(other, ann.doc), restsOn(news, bo.doc)]).toEqual([on, new Map(), new Map()]);
    early.take(other);
    expect(bo.room.toJSON()).toEqual({ mat: 'here' });
    early.take(news);
    expect([saw, bo.room.toJSON()]).toEqual([['there'], { mat: 'there', song: 'two' }]);
  });

  it('waits for what something is put into, or before', () => {
    const [ann, cy] = [new Game(1), new Game(2)];
    const list = (one: Game): Y.Array<string> => one.room.get('list') as Y.Array<string>;
    ann.writes({ list: new Y.Array<string>() });
    cy.hears(ann.wrote[0]);
    list(cy).push(['b']);
    ann.hears(cy.wrote[0]);
    list(ann).insert(0, ['a']);
    const news = [ann.wrote[0], cy.wrote[0], ann.wrote[1]];
    const { bo, early } = listener();
    // (In a list that is not there yet, and before what isn't.)
    expect(news.map((update) => [...restsOn(update, bo.doc)])).toEqual([[], [[1, 1]], [[1, 1], [2, 1]]]);
    for (const update of news.reverse()) early.take(update);
    expect(bo.room.toJSON()).toEqual({ list: ['a', 'b'] });
  });

  it('does not wait for what is there, whatever else comes along with it', () => {
    const [ann, cy] = [new Game(1), new Game(2)];
    for (const song of ['one', 'two', 'three']) ann.writes({ song });
    cy.hears(Y.encodeStateAsUpdate(ann.doc));
    cy.writes({ song: 'four' });
    // (One that has the first song in it once more, and is put after the third.)
    expect(restsOn(Y.mergeUpdates([ann.wrote[0], cy.wrote[0]]), listener(ann).bo.doc)).toEqual(new Map());
  });

  it('does not if there is a gap in it, as that is where somebody else waits', () => {
    const ann = new Game(1);
    const { bo, early } = listener();
    const [one, two, three] = [1, 2, 3].map((song) => ann.writes({ song, [`n${song}`]: true }));
    early.take(Y.mergeUpdates([one, three]));
    expect([bo.room.toJSON(), kept(bo.doc)]).toEqual([{ song: 1, n1: true }, true]);
    early.take(two);
    expect([bo.room.toJSON(), kept(bo.doc)]).toEqual([{ song: 3, n1: true, n2: true, n3: true }, false]);
  });

  it('goes in as it is once it has waited long enough, and what waits for that one then goes in with it', () => {
    const ann = new Game(1);
    ann.writes({ mat: 'here' });
    const { bo, early } = listener(ann);
    const [, second, third] = [ann.writes({ lost: true }), ann.writes({ chair: 1 }), ann.writes({ lamp: 1 })];
    early.take(third);
    vi.advanceTimersByTime(EARLY_MS / 2);
    early.take(second);
    vi.advanceTimersByTime(EARLY_MS / 2 - 1);
    expect(kept(bo.doc)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(kept(bo.doc)).toBe(true);
    // What was lost comes with the next look at what the others have.
    early.take(Y.encodeStateAsUpdate(ann.doc, Y.encodeStateVector(bo.doc)), true);
    expect([bo.room.toJSON(), kept(bo.doc)]).toEqual([{ mat: 'here', lost: true, chair: 1, lamp: 1 }, false]);
    vi.advanceTimersByTime(EARLY_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets those in that waited for what it brings, when it goes in as it is', () => {
    const [ann, cy] = [new Game(1), new Game(2)];
    const { bo, early } = listener();
    ann.writes({ lost: true });
    early.take(Y.mergeUpdates([ann.writes({ lamp: 1 }), cy.writes({ chair: 1 })]));
    vi.advanceTimersByTime(EARLY_MS / 2);
    early.take(cy.writes({ sofa: 1 }));
    expect(bo.room.toJSON()).toEqual({});
    vi.advanceTimersByTime(EARLY_MS / 2);
    expect(bo.room.toJSON()).toEqual({ chair: 1, sofa: 1 });
  });

  it('goes into no doc of a room that the player has left', () => {
    const ann = new Game(1);
    const { bo, early } = listener();
    ann.writes({ lost: true });
    early.take(ann.writes({ lamp: 1 }));
    early.stop();
    vi.advanceTimersByTime(2 * EARLY_MS);
    expect([vi.getTimerCount(), kept(bo.doc)]).toEqual([0, false]);
  });
});

it('nothing is ever gone that nobody took away, in whatever order the updates come', () => {
  let [seed, waited] = [7, 0];
  const random = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let run = 0; run < 200; run++) {
    const games = [new Game(1), new Game(2), new Game(3)];
    const { bo, early } = listener();
    const [on, sent] = [new Set<string>(), [] as Uint8Array[]];
    for (let step = 0; step < 30; step++) {
      const one = games[random(3)];
      if (random(3) === 0) for (const { doc } of games) one.hears(Y.encodeStateAsUpdate(doc));
      sent.push(one.writes(Object.fromEntries([...Array(1 + random(2))].map(() => [`key-${random(4)}`, step]))));
    }
    // Each one is on its way for a while, some for longer.
    const order = sent.map((update, i) => ({ update, at: i + random(5) })).sort((a, b) => a.at - b.at);
    for (const { update } of order) {
      if (restsOn(update, bo.doc).size > 0) waited++;
      early.take(update);
      for (const key of bo.room.keys()) on.add(key);
      expect([...on].filter((key) => !bo.room.has(key))).toEqual([]);
      expect(kept(bo.doc)).toBe(false);
    }
    for (const { doc } of games) for (const { doc: other } of games) Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    expect(bo.room.toJSON()).toEqual(games[0].room.toJSON());
  }
  expect(waited).toBeGreaterThan(500);
});

describe('YjsSync', () => {
  /** What a page gets over its stream from the node: an update (2) or an answer (1). */
  function frame(sub: 1 | 2, update: Uint8Array, signed = false): Uint8Array {
    const len: number[] = [];
    for (let left = update.length; ; left >>>= 7) {
      len.push(left > 127 ? (left & 127) | 128 : left);
      if (left <= 127) break;
    }
    const base64 = (bytes: Iterable<number>): string => btoa(String.fromCharCode(...bytes));
    const json = new TextEncoder().encode(JSON.stringify({
      v: 1, room: 'home', kind: 'ysync', seq: 1, payload: base64([0, sub, ...len, ...update]),
      ...(signed ? { author: base64(new Uint8Array(32).fill(7)), sig: base64(new Uint8Array(64)) } : { author: '' }),
    }));
    const out = new Uint8Array(4 + json.length);
    new DataView(out.buffer).setUint32(0, json.length, true);
    out.set(json, 4);
    return out;
  }
  async function session() {
    let toPage!: ReadableStreamDefaultController<Uint8Array>;
    const channel = { readable: new ReadableStream<Uint8Array>({ start: (c) => { toPage = c; } }), writable: new WritableStream<Uint8Array>() };
    const sync = new YjsSync({ roomId: 'home', channel, bootRecord: () => ({}), verify: () => true });
    await sync.start();
    const hears = async (...frames: Uint8Array[]): Promise<Record<string, unknown>> => {
      for (const one of frames) toPage.enqueue(one);
      await vi.advanceTimersByTimeAsync(0);
      return sync.doc.getMap('room').toJSON();
    };
    return { sync, hears };
  }
  beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('has an update wait for the one it overtook, be that an update or part of an answer', async () => {
    const ann = new Game(1);
    const all = [ann.writes({ mat: 'here' }), ann.writes({ ann: 'waves' }), ann.writes({ mat: 'with ore' }), ann.writes({ song: 1 }), ann.writes({ mat: 'empty' })];
    const { sync, hears } = await session();
    expect([await hears(frame(1, all[0])), await hears(frame(2, all[2])), await hears(frame(2, all[1]))]).toEqual([
      { mat: 'here' }, { mat: 'here' }, { mat: 'with ore', ann: 'waves' },
    ]);
    expect([await hears(frame(2, all[4])), await hears(frame(1, all[3]))]).toEqual([
      { mat: 'with ore', ann: 'waves' }, { mat: 'empty', ann: 'waves', song: 1 },
    ]);
    expect(vi.getTimerCount()).toBe(0);
    await sync.stop();
  });

  it('has nothing go into a room that was left, whatever is still on its way', async () => {
    const ann = new Game(1);
    const { sync, hears } = await session();
    const [first, , early, late] = [{ mat: 'here' }, { lost: 1 }, { mat: 'gone' }, { chair: 1 }].map((what) => ann.writes(what));
    expect([await hears(frame(1, first)), await hears(frame(2, early))]).toEqual([{ mat: 'here' }, { mat: 'here' }]);
    await sync.stop();
    expect(vi.getTimerCount()).toBe(0);
    // (One that would wait, and one that needs nothing.)
    expect(await hears(frame(2, late), frame(2, new Game(2).writes({ sofa: 1 })))).toEqual({ mat: 'here' });
    expect(vi.getTimerCount()).toBe(0);
    // Nor what comes right behind the one that had the player leave.
    const other = await session();
    other.sync.doc.on('update', () => { void other.sync.stop(); });
    const both = [frame(1, first), frame(2, new Game(2).writes({ sofa: 1 }))];
    expect(await other.hears(new Uint8Array(both.flatMap((one) => [...one])))).toEqual({ mat: 'here' });
  });

  it('has no answer wait, nor the host’s first word, as the room is read right after those', async () => {
    const ann = new Game(1);
    ann.writes({ lost: 1 });
    // (All that the host has, and something more that it holds back itself.)
    const host = new Game(3);
    host.writes({ chair: 'theirs' });
    host.hears(ann.writes({ song: 1 }));
    const node = await session();
    expect(await node.hears(frame(1, Y.encodeStateAsUpdate(host.doc)))).toEqual({ chair: 'theirs' });
    await node.sync.whenServerSynced;
    await node.sync.stop();
    const { sync, hears } = await session();
    sync.markPeerLinked();
    expect(await hears(frame(2, Y.encodeStateAsUpdate(host.doc), true))).toEqual({ chair: 'theirs' });
    await sync.whenLinkedSynced;
    // From then on they do.
    host.writes({ sofa: 1 });
    expect(await hears(frame(2, host.writes({ chair: 'moved' }), true))).toEqual({ chair: 'theirs' });
    expect(await hears(frame(2, host.wrote.at(-2)!, true))).toEqual({ chair: 'moved', sofa: 1 });
    await sync.stop();
  });
});
