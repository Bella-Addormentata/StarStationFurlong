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
  DHT_WAIT_MS, HOME_WAIT_MS, NODE_WAIT_MS, ROUND_MS, createHomeLine, createLastRoomKeeper, expectOthers, hearNote, hearNotes, lookForLastRoom, otherComputers,
  readDhtNotes, waitsForOthers, writeDhtNote,
} = await import('./lastRoomKeeper');
const { lastRoomAt, putLastRoomAt } = await import('./lastRoom');
const { noteKey, sealForDht } = await import('./lastRoomNote');
const { hourOf } = await import('./sealedNotes');
const { importRecoveryKey } = await import('./keypair');
type LastRoomNote = import('./lastRoomNote').LastRoomNote;
type WaitsFor = import('./lastRoomKeeper').WaitsFor;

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
    expect(waitsForOthers(ME, NOW)).toBe('nothing');
  });

  it('begins with a copied backup: there may be one, and a start waits for the DHT to say', () => {
    expect(expectOthers(ME, { copied: NOW })).toBe(true);
    expect(expectOthers(ME, { copied: NOW + 5 })).toBe(false); // no news the second time
    expect(otherComputers(ME)).toEqual({ copied: NOW + 5, heard: 0, note: null });
    expect(waitsForOthers(ME, NOW + 29 * DAY)).toBe('dht');
    // Nobody was heard of in a month: it is kept in a safe place.
    expect(waitsForOthers(ME, NOW + 31 * DAY)).toBe('nothing');
    // …and once more it may be loaded somewhere.
    expectOthers(ME, { copied: NOW + 31 * DAY });
    expect(waitsForOthers(ME, NOW + 31 * DAY)).toBe('dht');
  });

  it('has one for certain once a backup was loaded, or a note of another one came in', () => {
    expect(expectOthers(ME, { heard: NOW })).toBe(true);
    expect(waitsForOthers(ME, NOW)).toBe('all');
    stored.clear();
    expectOthers(ME, { copied: NOW });
    hearNote(ME, note(NOW, 'laptop'));
    expect(waitsForOthers(ME, NOW)).toBe('all');
    expect(expectOthers(ME, { copied: NOW })).toBe(false);
    expect(otherComputers(ME)).toEqual({ copied: NOW, heard: NOW, note: note(NOW, 'laptop') });
  });

  it('keeps the newest note, in whatever order they come in', () => {
    hearNote(ME, note(NOW - 5, 'laptop', 'pool'));
    hearNote(ME, note(NOW - 9, 'desk', 'garden'));
    expect(otherComputers(ME)).toEqual({ copied: 0, heard: NOW - 5, note: note(NOW - 5, 'laptop', 'pool') });
  });

  it('takes a note of this one for no news, unless another player was here since', () => {
    putLastRoomAt(NOW);
    hearNotes(ME, 'desk', [note(NOW, 'desk')]);
    expect(otherComputers(ME)).toBeNull();
    // Their own backup is loaded again, over the other player's game.
    putLastRoomAt(0);
    hearNotes(ME, 'desk', [note(NOW - 9, 'laptop', 'pool'), note(NOW, 'desk')]);
    expect(otherComputers(ME)!.note).toEqual(note(NOW, 'desk'));
  });

  it('does not wait for one that was not heard of for a month', () => {
    hearNote(ME, note(NOW - 29 * DAY, 'laptop'));
    expect(waitsForOthers(ME, NOW)).toBe('all');
    expect(waitsForOthers(ME, NOW + 2 * DAY)).toBe('nothing');
  });

  it('is the player\'s own: another one on this computer has other computers', () => {
    hearNote(ME, note(NOW, 'laptop'));
    expect(otherComputers('another-key')).toBeNull();
  });

  it('is nothing where what is kept cannot be read, or storage is closed', () => {
    stored.set('ssf-other-computers', '{');
    expect(otherComputers(ME)).toBeNull();
    stored.set('ssf-other-computers', JSON.stringify({ v: 1, pub: ME, heard: 'x', note: { at: 1 } }));
    expect(otherComputers(ME)).toEqual({ copied: 0, heard: 0, note: null });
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
    const heard = vi.fn();
    expect(await readDhtNotes('http://node', NOW + 30 * 60_000, heard)).toEqual([note(NOW, 'laptop')]);
    expect(heard.mock.calls).toEqual([[[note(NOW, 'laptop')]]]);
    expect(asked).toEqual([hour, hour - 1, hour - 2].map((h) => `http://node/api/dht/note?k=${noteKey(h)}`));
  });

  it('do not wait for an hour before the newest one with a note, whose own are heard when they come', async () => {
    const hour = hourOf(NOW);
    const items = new Map([
      [noteKey(hour), await sealForDht(note(NOW, 'laptop'), hour)],
      [noteKey(hour - 2), await sealForDht(note(NOW - DAY / 12, 'desk'), hour - 2)],
    ]);
    let late = (): void => {};
    vi.stubGlobal('fetch', async (url: string) => {
      const k = url.split('k=')[1];
      if (k === noteKey(hour - 2)) await new Promise<void>((resolve) => { late = resolve; });
      return { json: async () => ({ ok: true, notes: items.has(k) ? [items.get(k)] : [] }) };
    });
    const heard: string[] = [];
    const read = await readDhtNotes('http://node', NOW + 30 * 60_000, (notes) => heard.push(...notes.map((n) => n.from)));
    expect(read.map((n) => n.from)).toEqual(['laptop']);
    expect(heard).toEqual(['laptop']);
    late();
    await vi.waitFor(() => expect(heard).toEqual(['laptop', 'desk']));
  });

  it('wait for a newer hour that is slow, also when an earlier one has a note', async () => {
    const hour = hourOf(NOW);
    let slow = (): void => {};
    vi.stubGlobal('fetch', async (url: string) => {
      const mine = [hour, hour - 1, hour - 2].find((h) => url.endsWith(noteKey(h)))!;
      if (mine === hour) await new Promise<void>((resolve) => { slow = resolve; });
      return { json: async () => ({ ok: true, notes: [await sealForDht(note(mine, 'laptop'), mine)] }) };
    });
    const heard: number[] = [];
    let done: LastRoomNote[] | null = null;
    void readDhtNotes('http://node', NOW + 30 * 60_000, (notes) => heard.push(notes[0].at)).then((notes) => { done = notes; });
    await vi.waitFor(() => expect(heard.sort()).toEqual([hour - 2, hour - 1]));
    expect(done).toBeNull();
    slow();
    await vi.waitFor(() => expect(done).toEqual([note(hour, 'laptop')]));
  });

  it('find nothing on a node from before notes, or one whose DHT is off', async () => {
    const heard = vi.fn();
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ ok: false, error: 'the DHT is off on this node' }) }));
    expect(await readDhtNotes('http://node', NOW, heard)).toEqual([]);
    vi.stubGlobal('fetch', async () => ({ json: async () => { throw new SyntaxError('not JSON'); } }));
    expect(await readDhtNotes('http://node', NOW, heard)).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });

  it('write one under this hour\'s key, as a request that asks a browser for no permission first', async () => {
    const sent: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push([url, init]);
      return { status: 200 };
    });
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
  const waited = async (
    dht: () => Promise<boolean>, home: () => Promise<boolean>, node = async () => {}, waitsFor: WaitsFor = 'all',
  ): Promise<number> => {
    const waits = lookForLastRoom({ waitsFor, node, dht, home, now: Date.now });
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

  it('waits for the DHT\'s answer alone while a copied backup is all that speaks of another computer', async () => {
    const home = vi.fn(never);
    expect(await waited(after(3, false), home, undefined, 'dht')).toBe(3);
    expect(await waited(never, home, undefined, 'dht')).toBe(s(DHT_WAIT_MS));
    expect(await waited(never, home, never, 'dht')).toBe(s(NODE_WAIT_MS));
    // The home is asked all the same: what it has comes in later.
    expect(home).toHaveBeenCalledTimes(2);
  });

  it('waits for nothing once no other computer was heard of for long, and still asks', async () => {
    const dht = vi.fn(never);
    expect(await waited(dht, never, undefined, 'nothing')).toBe(0);
    expect(dht).toHaveBeenCalledOnce();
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
  const MIN = 60_000;
  const setup = ({ alone = false } = {}) => {
    const log: string[] = [];
    /** The room the way in is of (null: the node is away), and what it takes to
     *  work that out. */
    const room = { id: 'casino' as string | null, ms: 0 };
    const dht = { notes: [] as LastRoomNote[], ms: 0, reads: 0 };
    const home = { reached: true, ms: 0 };
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const said = (n: LastRoomNote): string => `${n.from} in ${n.pass.roomId} at ${n.at - NOW}`;
    if (!alone) expectOthers(ME, { copied: NOW });
    const keeper = createLastRoomKeeper({
      pub: () => ME,
      me: () => 'desk',
      here: async () => {
        if (room.ms) await wait(room.ms);
        return room.id === null ? null : { name: '', pass: note(1, 'x', room.id).pass };
      },
      readDht: async () => {
        dht.reads++;
        if (dht.ms) await wait(dht.ms);
        hearNotes(ME, 'desk', dht.notes);
      },
      writeDht: async (n) => void log.push(`DHT: ${said(n)}`),
      placeAtHome: async (n) => {
        if (home.ms) await wait(home.ms);
        return home.reached ? () => void log.push(`home: ${said(n)}`) : null;
      },
      now: Date.now,
    });
    const run = async (ms: number): Promise<string[]> => {
      await vi.advanceTimersByTimeAsync(ms);
      return log.splice(0);
    };
    /** Walk into a room, whose state is here at once. */
    const enter = (id: string): void => {
      room.id = id;
      keeper.entered(id);
    };
    return { keeper, room, dht, home, run, enter };
  };

  it('a player with one computer leaves no note, and this computer still knows when they were here', async () => {
    const { keeper, run, enter } = setup({ alone: true });
    enter('casino');
    expect(lastRoomAt()).toBe(NOW);
    expect(await run(10 * MIN)).toEqual([]);
    keeper.used();
    expect(await run(3 * ROUND_MS)).toEqual([]);
    keeper.left();
    expect(lastRoomAt()).toBe(NOW + 10 * MIN);
  });

  it('a note goes out once they are in a room, to the DHT and to the home, and none of the rooms they only walk through', async () => {
    const { run, enter } = setup();
    enter('casino');
    await run(1_000);
    enter('pool');
    expect(await run(10_000)).toEqual(['DHT: desk in pool at 1000', 'home: desk in pool at 1000']);
  });

  it('comes after the notes known here, by whatever clock they were written, and so does the next room\'s', () => {
    const { enter } = setup();
    hearNote(ME, note(NOW + 7_000, 'laptop'));
    enter('casino');
    expect(lastRoomAt()).toBe(NOW + 7_001);
    enter('pool');
    expect(lastRoomAt()).toBe(NOW + 7_002);
  });

  it('is written again while the game runs, for as long as this one is the newest', async () => {
    const { run, enter } = setup();
    enter('casino');
    await run(10_000);
    // Nothing pressed since: the home has it already.
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
  });

  it('goes to a home that could not be reached as soon as it can be, also when nothing was pressed since', async () => {
    const { home, run, enter } = setup();
    home.reached = false;
    enter('casino');
    expect(await run(10_000)).toEqual(['DHT: desk in casino at 0']);
    home.reached = true;
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0', 'home: desk in casino at 0']);
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0']);
  });

  it('takes no newer one\'s place in a home that answers late', async () => {
    const { home, run, enter } = setup();
    home.ms = 20_000; // a line to it has to be made
    enter('casino');
    await run(10_000);
    enter('pool');
    home.ms = 0; // they walked home: it is open here
    expect(await run(5_000)).toEqual(['DHT: desk in pool at 10000', 'home: desk in pool at 10000']);
    expect(await run(5 * MIN)).toEqual([]);
  });

  it('is of the room they are in when a home answers late, and not of the one they left', async () => {
    const { home, run, enter } = setup();
    home.ms = 20_000;
    enter('casino');
    await run(10_000);
    enter('pool');
    expect(await run(15_000)).toEqual(['DHT: desk in pool at 10000']); // it answered for the casino at 23 s
    expect(await run(10_000)).toEqual(['home: desk in pool at 10000']);
  });

  it('keeps another computer\'s newer note alive, and does not move the player', async () => {
    const { dht, run, enter } = setup();
    enter('casino');
    await run(10_000);
    dht.notes = [note(NOW + MIN, 'laptop', 'pool')];
    expect(await run(ROUND_MS)).toEqual(['DHT: laptop in pool at 60000']);
    expect(otherComputers(ME)?.note?.pass.roomId).toBe('pool');
  });

  it('is the newest again soon after the player came back from the other computer', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(10_000);
    dht.notes = [note(NOW + MIN, 'laptop', 'pool')];
    await run(6 * MIN);
    keeper.used();
    const at = Date.now() - NOW;
    keeper.used(); // and goes on
    expect(await run(5_000)).toEqual([`DHT: desk in casino at ${at}`, `home: desk in casino at ${at}`]);
    // Someone who only went on playing asks for nothing between the rounds.
    await run(MIN);
    keeper.used();
    expect(await run(5_000)).toEqual([]);
  });

  it('is the newest again soon after they came back from one whose clock runs an hour fast', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(10_000);
    dht.notes = [note(NOW + 61 * MIN, 'laptop', 'pool')];
    await run(6 * MIN);
    keeper.used();
    // What the other one left is read now, and stands above this press…
    expect(await run(5_000)).toEqual(['DHT: laptop in pool at 3660000', `home: desk in casino at ${6 * MIN + 10_000}`]);
    // …and not above the next, which comes after it whatever the clocks say.
    keeper.used();
    expect(lastRoomAt()).toBe(NOW + 61 * MIN + 1);
    await run(1_000);
    keeper.used(); // someone who plays on does not put it off
    await run(1_000);
    keeper.used();
    expect(await run(1_000)).toEqual(['DHT: desk in casino at 3660001', 'home: desk in casino at 3660001']);
    keeper.used();
    expect(await run(5_000)).toEqual([]);
    keeper.left();
    expect(lastRoomAt()).toBe(NOW + 61 * MIN + 1);
  });

  it('…also when they came back to walk straight on to the next room', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(6 * MIN);
    dht.notes = [note(NOW + 61 * MIN, 'laptop', 'pool')];
    keeper.used();
    await run(1_000);
    enter('garden');
    await run(5_000);
    keeper.used();
    expect(await run(5_000)).toEqual(['DHT: desk in garden at 3660001', 'home: desk in garden at 3660001']);
  });

  it('what they pressed before they went to the other computer does not stand above its note', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(4 * MIN);
    keeper.used();
    await run(MIN);
    dht.notes = [note(NOW + 5 * MIN, 'laptop', 'pool')];
    expect(await run(ROUND_MS)).toEqual(['DHT: laptop in pool at 300000', 'home: desk in casino at 240000']);
    keeper.left();
    expect(lastRoomAt()).toBe(NOW + 4 * MIN);
  });

  it('a room the game joins again by itself is no visit of theirs: they may be at the other computer', async () => {
    const { keeper, run, enter } = setup();
    enter('casino');
    await run(MIN);
    keeper.used();
    await run(10 * MIN);
    enter('casino'); // the link to the node was lost
    expect(await run(10_000)).toEqual(['DHT: desk in casino at 60000', 'home: desk in casino at 60000']);
    enter('pool'); // …and this is one
    expect((await run(10_000))[0]).toBe('DHT: desk in pool at 670000');
  });

  it('is of the last moment they played here when the game is closed', () => {
    const { keeper, enter } = setup({ alone: true });
    keeper.used();
    keeper.left();
    expect(lastRoomAt()).toBe(0); // the loading screen was all they saw
    putLastRoomAt(NOW - DAY);
    enter('casino');
    vi.advanceTimersByTime(90_000);
    keeper.used();
    vi.advanceTimersByTime(90_000);
    keeper.left();
    expect(lastRoomAt()).toBe(NOW + 90_000);
  });

  it('says nothing of a room it cannot name the way to, and tries again', async () => {
    const { keeper, room, run } = setup();
    room.id = null; // the node is away
    keeper.entered('casino');
    expect(await run(10_000)).toEqual([]);
    room.id = 'casino';
    expect(await run(ROUND_MS)).toEqual(['DHT: desk in casino at 0', 'home: desk in casino at 0']);
  });

  it('says nothing of a room they are only on the way to, however long that takes', async () => {
    const { keeper, room, dht, run, enter } = setup();
    enter('casino');
    await run(1_000);
    room.id = 'pool'; // joined, and its computer does not answer
    expect(await run(10_000)).toEqual([]);
    dht.notes = [note(NOW - MIN, 'laptop', 'garden')];
    expect(await run(ROUND_MS)).toEqual(['DHT: laptop in garden at -60000']);
    keeper.entered('pool');
    expect(await run(10_000)).toEqual(['DHT: desk in pool at 1211000', 'home: desk in pool at 1211000']);
  });

  it('names the room they are in when the answers come in, with the time of that one', async () => {
    const { room, dht, run, enter } = setup();
    dht.ms = 4_000;
    room.ms = 4_000;
    enter('casino');
    await run(10_000);
    await run(ROUND_MS - 10_000); // a round begins
    enter('pool');
    const said = await run(20_000);
    expect(new Set(said)).toEqual(new Set([`DHT: desk in pool at ${ROUND_MS}`, `home: desk in pool at ${ROUND_MS}`]));
  });

  it('names no room they only walk through, also when the DHT answers just then', async () => {
    const { dht, run, enter } = setup();
    dht.ms = 4_000;
    enter('casino');
    await run(ROUND_MS + 3_000); // a round began, and the DHT has a second to go
    enter('pool');
    expect(await run(2_000)).toEqual([]);
    enter('garden');
    expect(new Set((await run(10_000)).map((said) => said.split(' at ')[0]))).toEqual(new Set(['DHT: desk in garden', 'home: desk in garden']));
  });

  it('…nor one they are back in, before they have stayed there for a moment', async () => {
    const { dht, run, enter } = setup();
    dht.ms = 4_000;
    enter('casino');
    await run(ROUND_MS + 1_000); // a round began, and the DHT has three seconds to go
    enter('pool');
    await run(1_000);
    enter('casino');
    expect(await run(2_900)).toEqual([]);
    const at = ROUND_MS + 2_000;
    expect(new Set(await run(10_000))).toEqual(new Set([`DHT: desk in casino at ${at}`, `home: desk in casino at ${at}`]));
  });

  it('…nor one they walk into while the way into the room before is worked out', async () => {
    const { room, run, enter } = setup();
    room.ms = 4_000;
    enter('casino');
    await run(5_000); // the way in is asked for at 3 s
    enter('pool');
    expect(await run(2_500)).toEqual([]);
    enter('garden');
    expect(new Set(await run(10_000))).toEqual(new Set(['DHT: desk in garden at 7500', 'home: desk in garden at 7500']));
  });

  it('ends when another player takes over the computer, and begins again with them', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(6 * MIN);
    keeper.used();
    dht.ms = 4_000;
    await run(5_000); // the DHT is being asked
    keeper.stop();
    putLastRoomAt(0);
    keeper.used();
    expect(await run(3 * ROUND_MS)).toEqual([]);
    expect(dht.reads).toBe(1);
    keeper.left();
    expect(lastRoomAt()).toBe(0);
    enter('casino');
    expect(lastRoomAt()).toBe(Date.now());
    expect(await run(10_000)).toHaveLength(2);
  });

  it('…with nothing left for the one before of what the DHT brings only then', async () => {
    const { keeper, dht, run, enter } = setup();
    enter('casino');
    await run(ROUND_MS - 1_000);
    dht.ms = 4_000;
    dht.notes = [note(5, 'laptop', 'pool')];
    await run(2_000); // the DHT is being asked
    keeper.stop();
    expect(await run(10_000)).toEqual([]);
  });

  it('…also when the home of the one who left answers only then', async () => {
    const { keeper, home, run, enter } = setup();
    home.ms = 20_000;
    enter('casino');
    expect(await run(10_000)).toEqual(['DHT: desk in casino at 0']);
    keeper.stop();
    putLastRoomAt(0);
    expect(await run(MIN)).toEqual([]);
  });
});

describe('the line to the home', () => {
  const setup = (answers = true) => {
    const opened: { doc: Y.Doc; closed: boolean; lose(): void }[] = [];
    const rooms = { live: null as Y.Doc | null };
    const line = createHomeLine({
      live: () => rooms.live,
      open: async () => {
        if (!answers) { opened.push({ doc: new Y.Doc(), closed: true, lose: () => {} }); return null; }
        let lose = (): void => {};
        const lost = new Promise<void>((resolve) => { lose = resolve; });
        const session = { doc: new Y.Doc(), closed: false, close: () => { session.closed = true; }, lost, lose };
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

  it('is a new one once the node behind it started anew', async () => {
    const { line, opened } = setup();
    const doc = await line('home');
    opened[0].lose();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened[0].closed).toBe(true);
    expect(await line('home')).not.toBe(doc);
    expect(opened).toHaveLength(2);
    // The old one's end is no news to the new one.
    opened[0].lose();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened[1].closed).toBe(false);
  });

  it('hangs up on a home the player has moved out of', async () => {
    const { line, opened } = setup();
    await line('home');
    await line('home-2');
    await vi.advanceTimersByTimeAsync(0);
    expect(opened.map((s) => s.closed)).toEqual([true, false]);
  });
});
