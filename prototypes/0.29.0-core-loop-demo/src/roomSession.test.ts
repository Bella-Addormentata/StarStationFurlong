/**
 * 🚏🤖📡 A room session held open (roomSession.openRoomSession), over a
 * stand-in transport: what it reads from an address, when it hands a session
 * over (only once the room's real state has arrived), whose answer it waits
 * for, how it hangs up (once, both halves), what a confirm says, that its
 * holder hears of a lost link, and the open deadline (a late open is hung up,
 * never handed over).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomBootstrap } from './network/protocol';

/** The stand-in transport's state and the answers it gives. */
const net = vi.hoisted(() => ({
  providers: [] as Array<{ disconnects: number }>,
  syncs: [] as Array<{ stops: number; linked: number; doc: unknown }>,
  connect: (): Promise<void> => Promise.resolve(),
  ready: (_sync: unknown, _ms: number, _hostedHere: boolean): Promise<boolean> => Promise.resolve(true),
  readyCalls: [] as Array<{ ms: number; hostedHere: boolean }>,
  confirm: (_since: Uint8Array, _ms: number): Promise<boolean> => Promise.resolve(true),
  linkLost: new Promise<void>(() => {}),
}));

vi.mock('./network/NetworkProvider', () => ({
  NetworkProvider: class {
    disconnects = 0;
    constructor() {
      net.providers.push(this);
    }
    connect(): Promise<void> {
      return net.connect();
    }
    openChannel(): Promise<object> {
      return Promise.resolve({});
    }
    onEnvelope(): void {}
    getBootRecord(): null {
      return null;
    }
    whenLinkLost(): Promise<void> {
      return net.linkLost;
    }
    disconnect(): Promise<void> {
      this.disconnects++;
      return Promise.resolve();
    }
  },
}));

vi.mock('./network/YjsSync', async () => {
  const Y = await import('yjs');
  return {
    YjsSync: class {
      doc = new Y.Doc();
      stops = 0;
      linked = 0;
      constructor() {
        net.syncs.push(this);
      }
      start(): Promise<void> {
        return Promise.resolve();
      }
      stop(): Promise<void> {
        this.stops++;
        return Promise.resolve();
      }
      ingestEnvelope(): void {}
      markPeerLinked(): void {
        this.linked++;
      }
      resync(): void {}
      confirmOwnWrites(since: Uint8Array, ms: number): Promise<boolean> {
        return net.confirm(since, ms);
      }
    },
  };
});

vi.mock('./keypair', () => ({ ysyncSigner: () => ({}) }));

vi.mock('./farDoorWrite', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./farDoorWrite')>();
  return {
    ...actual,
    roomStateArrived: (sync: unknown, ms: number, hostedHere: boolean) => {
      net.readyCalls.push({ ms, hostedHere });
      return net.ready(sync, ms, hostedHere);
    },
  };
});

import { ROOM_SESSION_OPEN_MS, openRoomSession, type RoomSessionDeps } from './roomSession';
import { resetRoomHoldersForTest, roomKeptBy, setLocalHolderNode } from './roomHolders';
import type * as Y from 'yjs';

const BOOT = { roomId: 'ferry-1' } as RoomBootstrap;

const deps = (over: Partial<RoomSessionDeps> = {}): RoomSessionDeps => ({
  decode: () => BOOT,
  resolve: async (boot) => boot,
  hostedHere: () => true,
  ...over,
});

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  net.providers.length = 0;
  net.syncs.length = 0;
  net.readyCalls.length = 0;
  net.connect = () => Promise.resolve();
  net.ready = () => Promise.resolve(true);
  net.confirm = () => Promise.resolve(true);
  net.linkLost = new Promise<void>(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  warn.mockRestore();
});

describe('opening a room session', () => {
  it('reads nothing from an address it cannot decode, and dials nothing', async () => {
    expect(await openRoomSession(deps({ decode: () => null }), 'garbage')).toBeNull();
    expect(await openRoomSession(deps({ decode: () => { throw new Error('bad pass'); } }), 'garbage')).toBeNull();
    expect(net.providers).toHaveLength(0);
  });

  it("hands a session over once the room's state has arrived, and hangs up once", async () => {
    const s = await openRoomSession(deps(), 'ssf://room#room=ferry-1');
    expect(s).not.toBeNull();
    expect(s!.roomId).toBe('ferry-1');
    expect(s!.doc).toBe(net.syncs[0].doc);
    expect(s!.closed).toBe(false);
    expect(await s!.confirm(new Uint8Array(), 1000)).toBe(true);
    s!.close();
    s!.close();
    expect(s!.closed).toBe(true);
    expect(net.syncs[0].stops).toBe(1);
    expect(net.providers[0].disconnects).toBe(1);
    // Closed, nothing is acknowledged, and the transport is not asked.
    net.confirm = () => { throw new Error('asked after close'); };
    expect(await s!.confirm(new Uint8Array(), 1000)).toBe(false);
  });

  it("🤝 notes that this computer's own node has the room now, once its state has arrived", async () => {
    const mine = 'a'.repeat(64);
    const filled = (sync: unknown): Promise<boolean> => {
      const info = (sync as { doc: Y.Doc }).doc.getMap('roomInfo');
      info.set('owner', 'player-1');
      info.set('name', 'THE SHUTTLE');
      return Promise.resolve(true);
    };
    const at = (wtUrl: string) => deps({ hostedHere: () => false, resolve: async (boot) => ({ ...boot, wtUrl }) });
    try {
      setLocalHolderNode(mine);
      // Nobody answered: there is nothing to keep.
      net.ready = (sync) => filled(sync).then(() => false);
      expect(await openRoomSession(at('https://127.0.0.1:4443'), 'x')).toBeNull();
      expect(roomKeptBy(null, 'ferry-1')).toBeNull();
      // Through another computer's node: that one has it, not this one's.
      net.ready = filled;
      expect((await openRoomSession(at('https://192.168.1.20:4443'), 'x'))!.onOwnNode).toBe(false);
      expect(roomKeptBy(null, 'ferry-1')).toBeNull();
      expect((await openRoomSession(at('https://127.0.0.1:4443'), 'x'))!.onOwnNode).toBe(true);
      expect(roomKeptBy(null, 'ferry-1')).toBe(mine);
    } finally {
      resetRoomHoldersForTest();
    }
  });

  it('acknowledges nothing once hung up, even a confirm already waiting', async () => {
    const s = await openRoomSession(deps(), 'x');
    let answer: (ok: boolean) => void = () => {};
    net.confirm = () => new Promise<boolean>((r) => { answer = r; });
    const waiting = s!.confirm(new Uint8Array(), 1000);
    s!.close();
    answer(true);
    expect(await waiting).toBe(false);
  });

  it('reads a confirm that fails as not acknowledged', async () => {
    const s = await openRoomSession(deps(), 'x');
    net.confirm = () => Promise.reject(new Error('channel gone'));
    expect(await s!.confirm(new Uint8Array(), 1000)).toBe(false);
  });

  it("tells its holder when the link to this machine's node goes away", async () => {
    let lose = (): void => {};
    net.linkLost = new Promise<void>((r) => { lose = r; });
    const s = await openRoomSession(deps(), 'x');
    let told = false;
    void s!.lost.then(() => { told = true; });
    await Promise.resolve();
    expect(told).toBe(false);
    lose();
    await s!.lost;
    expect(told).toBe(true);
    // It is the holder's to hang up.
    expect(s!.closed).toBe(false);
    expect(net.providers[0].disconnects).toBe(0);
  });

  it('waits for the live host of a room hosted elsewhere, and for a replica here', async () => {
    await openRoomSession(deps({ hostedHere: () => false }), 'x');
    expect(net.syncs[0].linked).toBe(1);
    await openRoomSession(deps(), 'x');
    expect(net.syncs[1].linked).toBe(0);
    expect(net.readyCalls).toEqual([
      { ms: 20_000, hostedHere: false },
      { ms: 10_000, hostedHere: true },
    ]);
  });

  it("hands nothing over when the room's state never arrives, and hangs up", async () => {
    net.ready = () => Promise.resolve(false);
    expect(await openRoomSession(deps(), 'x')).toBeNull();
    expect(net.syncs[0].stops).toBe(1);
    expect(net.providers[0].disconnects).toBe(1);
  });

  it('hangs up a dial that fails, or an address that cannot be resolved', async () => {
    net.connect = () => Promise.reject(new Error('no route'));
    expect(await openRoomSession(deps(), 'x')).toBeNull();
    expect(net.providers[0].disconnects).toBe(1);
    expect(await openRoomSession(deps({ resolve: () => Promise.reject(new Error('no node')) }), 'x')).toBeNull();
    expect(net.providers).toHaveLength(1);
  });

  it('abandons an open past its deadline, and never hands over a late one', async () => {
    vi.useFakeTimers();
    let arrive: (ok: boolean) => void = () => {};
    net.ready = () => new Promise<boolean>((r) => { arrive = r; });
    let opened: unknown = 'pending';
    void openRoomSession(deps(), 'x').then((s) => { opened = s; });
    await vi.advanceTimersByTimeAsync(ROOM_SESSION_OPEN_MS - 1);
    expect(opened).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(opened).toBeNull();
    expect(net.syncs[0].stops).toBe(1);
    expect(net.providers[0].disconnects).toBe(1);
    // The room's state arrives after all: nothing more is handed over or opened.
    arrive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toBeNull();
    expect(net.syncs[0].stops).toBe(1);
    expect(net.providers).toHaveLength(1);
  });
});
