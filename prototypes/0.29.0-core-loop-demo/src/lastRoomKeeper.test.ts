/**
 * 🧭🖥️ The last room on every computer the player plays on: what this one knows
 * of the others, how long a start waits for them, and what it tells them while
 * the game runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { RoomSession } from './roomSession';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const {
  DHT_WAIT_MS, HOME_WAIT_MS, NODE_WAIT_MS, ROUND_MS, createHomeLine, createLastRoomKeeper, expectOthers, hearNote, lookForLastRoom, otherComputers,
  readDhtNotes, waitsForOthers, writeDhtNote,
} = await import('./lastRoomKeeper');
const { lastRoomAt, putLastRoomAt } = await import('./lastRoom');
const { hourOf, noteKey, sealForDht } = await import('./lastRoomNote');
const { importRecoveryKey } = await import('./keypair');
type LastRoomNote = import('./lastRoomNote').LastRoomNote;

const ME = 'my-key';
const DAY = 24 * 3_600_000;
const NOW = 20_000 * DAY;
const roomKey = Buffer.alloc(32, 9).toString('base64url');
const note = (at: number, from: string, roomId = 'casino'): LastRoomNote => ({
  at, from, name: roomId.toUpperCase(), pass: { v: 2, roomId, roomKeyB64: roomKey },
});

beforeEach(() => {
  stored.clear();
  importRecoveryKey(Buffer.alloc(32, 1).toString('base64url'));
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => { vi.useRealTimers(); });

describe('what this computer knows of the others', () => {
  it('is nothing for a player with one computer, and no start waits', () => {
    expect(otherComputers(ME)).toBeNull();
    expect(waitsForOthers(ME, NOW)).toBe(false);
  });

  it('begins with a copied backup: there may be one, and no start waits for it yet', () => {
    expect(expectOthers(ME)).toBe(true);
    expect(expectOthers(ME)).toBe(false); // no news the second time
    expect(otherComputers(ME)).toEqual({ heard: 0, note: null });
    expect(waitsForOthers(ME, NOW)).toBe(false);
  });

  it('has one for certain once a backup was loaded, or a note of another one came in', () => {
    expect(expectOthers(ME, NOW)).toBe(true);
    expect(waitsForOthers(ME, NOW)).toBe(true);
    stored.clear();
    expectOthers(ME);
    hearNote(ME, note(NOW, 'laptop'));
    expect(waitsForOthers(ME, NOW)).toBe(true);
    expect(expectOthers(ME)).toBe(false);
    expect(otherComputers(ME)?.note).toEqual(note(NOW, 'laptop'));
  });

  it('keeps the newest note, in whatever order they come in', () => {
    hearNote(ME, note(NOW - 5, 'laptop', 'pool'));
    hearNote(ME, note(NOW - 9, 'desk', 'garden'));
    expect(otherComputers(ME)).toEqual({ heard: NOW - 5, note: note(NOW - 5, 'laptop', 'pool') });
  });

  it('does not wait for one that was not heard of for a month', () => {
    hearNote(ME, note(NOW - 29 * DAY, 'laptop'));
    expect(waitsForOthers(ME, NOW)).toBe(true);
    expect(waitsForOthers(ME, NOW + 2 * DAY)).toBe(false);
  });

  it('is the player\'s own: another one on this computer has other computers', () => {
    hearNote(ME, note(NOW, 'laptop'));
    expect(otherComputers('another-key')).toBeNull();
  });

  it('is nothing where what is kept cannot be read, or storage is closed', () => {
    stored.set('ssf-other-computers', '{');
    expect(otherComputers(ME)).toBeNull();
    stored.set('ssf-other-computers', JSON.stringify({ v: 1, pub: ME, heard: 'x', note: { at: 1 } }));
    expect(otherComputers(ME)).toEqual({ heard: 0, note: null });
    const store = globalThis.localStorage;
    vi.stubGlobal('localStorage', undefined);
    expect(otherComputers(ME)).toBeNull();
    expect(() => hearNote(ME, note(1, 'laptop'))).not.toThrow();
    vi.stubGlobal('localStorage', store);
  });
});

describe('the requests to this computer\'s node', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  }); });

  it('read every hour a note can be from, and open what is the player\'s', async () => {
    const hour = hourOf(NOW);
    const item = await sealForDht(note(NOW, 'laptop'), hour - 1);
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      if (url.endsWith(noteKey(hour))) throw new Error('no answer');
      const notes = url.endsWith(noteKey(hour - 1)) ? [item, { v: 'x' }, null] : [];
      return { json: async () => ({ ok: true, done: true, notes }) };
    });
    expect(await readDhtNotes('http://node', NOW + 30 * 60_000)).toEqual([note(NOW, 'laptop')]);
    expect(asked).toEqual([hour, hour - 1, hour - 2].map((h) => `http://node/api/dht/note?k=${noteKey(h)}`));
  });

  it('find nothing on a node from before notes, or one whose DHT is off', async () => {
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ ok: false, error: 'the DHT is off on this node' }) }));
    expect(await readDhtNotes('http://node', NOW)).toEqual([]);
    vi.stubGlobal('fetch', async () => ({ json: async () => { throw new SyntaxError('not JSON'); } }));
    expect(await readDhtNotes('http://node', NOW)).toEqual([]);
  });

  it('write one under this hour\'s key, as a request that asks a browser for no permission first', async () => {
    const sent: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => void sent.push([url, init]));
    await writeDhtNote('http://node', note(NOW - DAY, 'laptop'), NOW);
    const [[url, init]] = sent;
    expect(url).toBe('http://node/api/dht/note');
    expect(init.method).toBe('POST');
    expect(init.headers).toBeUndefined();
    expect(JSON.parse(init.body as string)).toEqual(await sealForDht(note(NOW - DAY, 'laptop'), hourOf(NOW)));
  });
});

describe('a start', () => {
  /** Whether the loading screen still waits, asked each second. */
  const waited = async (dht: () => Promise<boolean>, home: () => Promise<boolean>, node = async () => {}): Promise<number> => {
    const waits = lookForLastRoom({ node, dht, home, now: Date.now });
    await vi.advanceTimersByTimeAsync(0);
    for (let s = 0; s < 60; s++) {
      if (!waits()) return s;
      await vi.advanceTimersByTimeAsync(1_000);
    }
    return Infinity;
  };
  const after = <T>(s: number, value: T) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), s * 1_000));
  const never = () => new Promise<never>(() => undefined);
  const s = (ms: number): number => ms / 1_000;

  it('waits for the DHT, and no longer once it has a note', async () => {
    expect(await waited(after(3, true), never)).toBe(3);
  });

  it('gives the home a few seconds where the DHT has none, for what other computers bring', async () => {
    expect(await waited(after(3, false), after(1, true))).toBe(s(HOME_WAIT_MS));
    expect(await waited(after(3, false), never)).toBe(s(HOME_WAIT_MS));
  });

  it('waits for no home that cannot be read', async () => {
    expect(await waited(after(3, false), after(1, false))).toBe(3);
    expect(await waited(after(3, false), after(5, false))).toBe(5);
    expect(await waited(after(3, false), async () => { throw new Error('no node'); })).toBe(3);
  });

  it('waits for no DHT that does not answer', async () => {
    expect(await waited(never, never)).toBe(s(DHT_WAIT_MS));
    expect(await waited(async () => { throw new Error('no node'); }, async () => false)).toBe(0);
  });

  it('waits for a node that is still starting, and asks once it is there', async () => {
    expect(await waited(never, never, never)).toBe(s(NODE_WAIT_MS));
    expect(await waited(after(3, true), never, after(9, undefined))).toBe(12);
    // Later than that the answer still comes in, and holds nobody.
    const dht = vi.fn(async () => true);
    expect(await waited(dht, never, after(25, undefined))).toBe(s(NODE_WAIT_MS));
    expect(dht).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(dht).toHaveBeenCalledOnce();
  });
});

describe('while the game runs', () => {
  const setup = () => {
    const log: string[] = [];
    const room = { id: 'casino' as string | null };
    const dht: { notes: LastRoomNote[] } = { notes: [] };
    const said = (n: LastRoomNote): string => `${n.from} in ${n.pass.roomId} at ${n.at - NOW}`;
    const keeper = createLastRoomKeeper({
      pub: () => ME,
      me: () => 'desk',
      here: async () => (room.id === null ? null : { name: '', pass: note(1, 'x', room.id).pass }),
      readDht: async () => dht.notes,
      writeDht: async (n) => void log.push(`DHT: ${said(n)}`),
      leaveAtHome: async (n) => void log.push(`home: ${said(n)}`),
      heard: (notes) => { for (const n of notes) if (n.from !== 'desk') hearNote(ME, n); },
      now: Date.now,
    });
    const run = async (ms: number): Promise<string[]> => {
      await vi.advanceTimersByTimeAsync(ms);
      return log.splice(0);
    };
    return { keeper, room, dht, run };
  };

  it('a player with one computer leaves no note, and this computer still knows when they were here', async () => {
    const { keeper, room, run } = setup();
    keeper.entered(room.id ?? 'casino');
    expect(lastRoomAt()).toBe(NOW);
    expect(await run(3 * ROUND_MS)).toEqual([]);
  });

  it('a note goes out once they are in a room, to the DHT and to the home, and none of the rooms they only walk through', async () => {
    const { keeper, room, run } = setup();
    expectOthers(ME);
    keeper.entered(room.id ?? 'casino');
    await run(1_000);
    room.id = 'pool';
    keeper.entered(room.id ?? 'casino');
    expect(await run(10_000)).toEqual(['DHT: desk in pool at 1000', 'home: desk in pool at 1000']);
  });

  it('comes after the notes known here, by whatever clock they were written', () => {
    const { keeper, room } = setup();
    hearNote(ME, note(NOW + 7_000, 'laptop'));
    keeper.entered(room.id ?? 'casino');
    expect(lastRoomAt()).toBe(NOW + 7_001);
  });

  it('is written again while the game runs, for as long as this one is the newest', async () => {
    const { keeper, room, run } = setup();
    expectOthers(ME);
    keeper.entered(room.id ?? 'casino');
    await run(10_000);
    // Nothing pressed since: the home has it already.
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
  });

  it('keeps another computer\'s newer note alive, and does not move the player', async () => {
    const { keeper, room, dht, run } = setup();
    expectOthers(ME);
    keeper.entered(room.id ?? 'casino');
    await run(10_000);
    dht.notes = [note(NOW + 60_000, 'laptop', 'pool')];
    expect(await run(ROUND_MS)).toEqual(['DHT: laptop in pool at 60000']);
    expect(otherComputers(ME)?.note?.pass.roomId).toBe('pool');
  });

  it('is the newest again soon after the player came back from the other computer', async () => {
    const { keeper, room, dht, run } = setup();
    expectOthers(ME);
    keeper.entered(room.id ?? 'casino');
    await run(10_000);
    dht.notes = [note(NOW + 60_000, 'laptop', 'pool')];
    await run(6 * 60_000);
    keeper.used();
    const at = Date.now() - NOW;
    keeper.used(); // and goes on
    expect(await run(5_000)).toEqual([`DHT: desk in casino at ${at}`, `home: desk in casino at ${at}`]);
    // Someone who only went on playing asks for nothing between the rounds.
    await run(60_000);
    keeper.used();
    expect(await run(5_000)).toEqual([]);
  });

  it('a room the game joins again by itself is no visit of theirs: they may be at the other computer', async () => {
    const { keeper, room, run } = setup();
    expectOthers(ME);
    keeper.entered('casino');
    await run(60_000);
    keeper.used();
    await run(10 * 60_000);
    keeper.entered('casino'); // the link to the node was lost
    expect(await run(10_000)).toEqual(['DHT: desk in casino at 60000', 'home: desk in casino at 60000']);
    room.id = 'pool';
    keeper.entered('pool'); // …and this is one
    expect((await run(10_000))[0]).toBe('DHT: desk in pool at 670000');
  });

  it('is of the last moment they played here when the game is closed', () => {
    const { keeper, room } = setup();
    keeper.used();
    keeper.left();
    expect(lastRoomAt()).toBe(0); // the loading screen was all they saw
    putLastRoomAt(NOW - DAY);
    keeper.entered(room.id ?? 'casino');
    vi.advanceTimersByTime(90_000);
    keeper.used();
    vi.advanceTimersByTime(90_000);
    keeper.left();
    expect(lastRoomAt()).toBe(NOW + 90_000);
  });

  it('says nothing of a room it cannot name the way to, and tries again', async () => {
    const { keeper, room, run } = setup();
    expectOthers(ME);
    room.id = null; // the node is away
    keeper.entered(room.id ?? 'casino');
    expect(await run(10_000)).toEqual([]);
    room.id = 'casino';
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
  });
});

describe('the line to the home', () => {
  const setup = (answers = true) => {
    const opened: { doc: Y.Doc; closed: boolean }[] = [];
    const rooms = { live: null as Y.Doc | null };
    const line = createHomeLine({
      live: () => rooms.live,
      open: async () => {
        if (!answers) { opened.push({ doc: new Y.Doc(), closed: true }); return null; }
        const session = { doc: new Y.Doc(), closed: false, close: () => { session.closed = true; } };
        opened.push(session);
        return session as unknown as RoomSession;
      },
    });
    return { line, opened, rooms };
  };

  it('is one session, up for a minute after it was last asked for', async () => {
    const { line, opened } = setup();
    const doc = await line('home');
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await line('home')).toBe(doc);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(opened).toHaveLength(1);
    expect(opened[0].closed).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(opened[0].closed).toBe(true);
    expect(await line('home')).not.toBe(doc);
    expect(opened).toHaveLength(2);
  });

  it('is the home itself while the player is in it', async () => {
    const { line, opened, rooms } = setup();
    rooms.live = new Y.Doc();
    expect(await line('home')).toBe(rooms.live);
    expect(opened).toHaveLength(0);
  });

  it('is none while no computer that keeps the home answers, and asks again the next time', async () => {
    const { line, opened } = setup(false);
    expect(await line('home')).toBeNull();
    expect(await line('home')).toBeNull();
    expect(opened).toHaveLength(2);
  });

  it('hangs up on a home the player has moved out of', async () => {
    const { line, opened } = setup();
    await line('home');
    await line('home-2');
    await vi.advanceTimersByTimeAsync(0);
    expect(opened.map((s) => s.closed)).toEqual([true, false]);
  });
});
