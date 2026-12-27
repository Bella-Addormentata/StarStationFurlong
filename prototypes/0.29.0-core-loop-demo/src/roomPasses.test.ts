/**
 * 🚪 Room passes — USE PASS warms a room in the background (#60 P2), and since
 * #231 P6b the node learns the room key and the pass's member cards from that
 * prefetch itself (#272 review round 9), so a host every live route fails to
 * reach can be knocked on through the chain. These drive the real roomPasses
 * module, provider and ysync against a fake WebTransport whose node never
 * answers and whose host is never reached.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomBootstrap } from './network/protocol';
import { DEFAULT_STATION } from './defaultStation';
import { playerAskedFor } from './roomAsked';
import { addPass, askAgain, initRoomPasses, passName, passSeed, passState, removePass } from './roomPasses';

class FakeBiStream {
  written: Uint8Array[] = [];
  closed = false;
  readable = new ReadableStream<Uint8Array>({});
  writable = new WritableStream<Uint8Array>({
    write: (chunk) => {
      this.written.push(chunk);
    },
    close: () => {
      this.closed = true;
    },
  });
}

/** A node that accepts the handshake and every stream, and says nothing back,
 *  until it goes away. */
class SilentTransport {
  ready = Promise.resolve();
  goAway: () => void = () => {};
  closed = new Promise<void>((resolve) => { this.goAway = resolve; });
  opened: FakeBiStream[] = [];
  datagrams = { writable: new WritableStream<Uint8Array>({ write() {} }), readable: new ReadableStream<Uint8Array>({}) };
  incomingBidirectionalStreams = new ReadableStream<FakeBiStream>({});
  async createBidirectionalStream(): Promise<FakeBiStream> {
    const stream = new FakeBiStream();
    this.opened.push(stream);
    return stream;
  }
  close(): void {}
}

/** Every whole `[u32-LE len][JSON]` frame written on a stream, decoded. */
const unframe = (chunks: Uint8Array[]): Array<Record<string, unknown>> => {
  let buf = new Uint8Array(0);
  for (const c of chunks) {
    const merged = new Uint8Array(buf.length + c.length);
    merged.set(buf, 0);
    merged.set(c, buf.length);
    buf = merged;
  }
  const out: Array<Record<string, unknown>> = [];
  while (buf.length >= 4) {
    const len = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0, true);
    if (buf.length < 4 + len) break;
    out.push(JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + len))) as Record<string, unknown>);
    buf = buf.subarray(4 + len);
  }
  return out;
};

const transports: SilentTransport[] = [];
const g = globalThis as { WebTransport?: unknown; window?: unknown };
let hadWindow = false;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  g.WebTransport = function () {
    const next = new SilentTransport();
    transports.push(next);
    return next;
  };
  // roomPasses polls for the room's state with window.setTimeout.
  hadWindow = 'window' in g;
  if (!hadWindow) g.window = globalThis;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete g.WebTransport;
  if (!hadWindow) delete g.window;
  transports.length = 0;
});

describe('a saved pass before the list is loaded', () => {
  // Comes first in this file: initRoomPasses loads the list for good.
  it('is read from storage for the loading screen, which names the room ahead (#79)', () => {
    const saved = [{ seed: 'ssf://room?seed=den', roomId: 'room-den', name: "Robin's Den", addedAt: 1 }];
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(saved), setItem: () => {} });
    expect(passSeed('room-den')).toBe('ssf://room?seed=den');
    expect(passName('room-den')).toBe("Robin's Den");
    expect(passSeed('room-other')).toBeNull();
    expect(passName('room-other')).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("the welcome room's pass of earlier builds, which named one computer", () => {
  const link = DEFAULT_STATION.welcomeRoomLink;
  const former = btoa(JSON.stringify({ v: 2, roomId: DEFAULT_STATION.welcomeRoomId, roomKeyB64: 'a2V5', issuedAt: 1789483438016, memberHints: [{ irohNodeId: 'ab'.repeat(32), irohDirectAddrs: ['203.0.113.5:44442'] }] }));
  const decode = (seed: string) => JSON.parse(atob(seed.split('seed=').pop()!.replace(/%3D/g, '='))) as RoomBootstrap;

  it('is this build\'s link once the list is loaded, in storage too, and when it is pasted again', () => {
    const kept = new Map([['ssf-room-passes', JSON.stringify([
      { seed: former, roomId: DEFAULT_STATION.welcomeRoomId, name: 'SSF-WELCOME', addedAt: 1 },
      { seed: 'ssf://room?seed=den', roomId: 'room-den', name: "Robin's Den", addedAt: 2 },
    ])]]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
    expect(passSeed(DEFAULT_STATION.welcomeRoomId)).toBe(link);
    initRoomPasses({ decode, resolve: async (boot) => boot });
    const stored = () => (JSON.parse(kept.get('ssf-room-passes')!) as { seed: string }[]).map(({ seed }) => seed);
    expect(stored()).toEqual([link, 'ssf://room?seed=den']);
    expect(addPass(former)).toEqual({ ok: true, roomId: DEFAULT_STATION.welcomeRoomId });
    expect(stored()).toEqual([link, 'ssf://room?seed=den']);
    removePass(DEFAULT_STATION.welcomeRoomId);
    expect(addPass(former).ok).toBe(true);
    expect(passSeed(DEFAULT_STATION.welcomeRoomId)).toBe(link);
    removePass(DEFAULT_STATION.welcomeRoomId);
    removePass('room-den');
    vi.unstubAllGlobals();
  });
});

describe('a room added to the list', () => {
  it('goes by the name it was added with until it answers, and by its id without one (#79)', () => {
    initRoomPasses({ decode: (seed) => JSON.parse(atob(seed)) as RoomBootstrap, resolve: async (boot) => boot });
    const seed = (roomId: string) => btoa(JSON.stringify({ v: 2, roomId, wtUrl: 'https://127.0.0.1:4443/ssf', certHashesB64: ['AAAA'], roomKeyB64: 'a2V5' }));
    addPass(seed('room-den'), "Robin's Den");
    addPass(seed('room-other'));
    expect(passName('room-den')).toBe("Robin's Den");
    expect(passName('room-other')).toBe('room-other');
    removePass('room-den');
    removePass('room-other');
  });
});

describe('USE PASS prefetch (#231 P6b)', () => {
  it("hands the node the pass's cards from the prefetch itself, so a host no live route reaches can be knocked on", async () => {
    // #272 review round 9: the primary session joins a pass's room only once
    // its prefetch is READY, and the prefetch's provider has no posture probe
    // — so the node got neither the pass's cards nor leave to use them, and
    // with every live route to the host failing it could not knock: the room
    // never became ready. The prefetch's cap now carries the cards, with no
    // posture claimed and nothing armed.
    initRoomPasses({ decode: (seed) => JSON.parse(atob(seed)) as RoomBootstrap, resolve: async (boot) => boot });
    const card = { nodeId: 'host', ck: 'Y2s=', kxPk: 'ab', issuedAt: 100, sig: 'ff' };
    const boot: RoomBootstrap = {
      v: 2,
      roomId: 'far-room',
      wtUrl: 'https://127.0.0.1:4443/ssf',
      certHashesB64: ['AAAA'],
      roomKeyB64: 'a2V5',
      memberHints: [{ irohNodeId: 'host', irohRelayUrls: ['https://relay.example'], nodeCard: card }],
    };
    expect(addPass(btoa(JSON.stringify(boot)))).toEqual({ ok: true, roomId: 'far-room' });
    // The node accepted the connection; the host never delivers the room's state.
    await vi.waitFor(() => expect(passState('far-room')).toBe('loading'));
    expect(transports).toHaveLength(1);
    const envelopes = transports[0].opened.flatMap((s) => unframe(s.written));
    const caps = envelopes.filter((env) => env.kind === 'cap');
    expect(caps).toHaveLength(1);
    expect(caps[0].room).toBe('far-room');
    expect(JSON.parse(atob(caps[0].payload as string))).toEqual({
      roomKeyB64: 'a2V5',
      publicRoom: null,
      seq: expect.any(Number),
      shareCard: true,
      prefetch: true,
      memberCards: [card],
      passPrivate: true,
    });
    expect(envelopes.some((env) => env.kind === 'ysync')).toBe(true); // the prefetch's own sync went on as before
    expect(passState('far-room')).toBe('loading'); // not ready: nothing more is claimed for the room
    removePass('far-room');
  });

  it('tells the node that the player waits for a room they have just asked for, and nothing of one the game warms by itself', async () => {
    initRoomPasses({ decode: (seed) => JSON.parse(atob(seed)) as RoomBootstrap, resolve: async (boot) => boot });
    const pass = (roomId: string) =>
      btoa(JSON.stringify({ v: 2, roomId, wtUrl: 'https://127.0.0.1:4443/ssf', certHashesB64: ['AAAA'], roomKeyB64: 'a2V5', memberHints: [{ irohNodeId: 'host' }] }));
    /** The cap of the prefetch that warms `roomId`, as the node reads it. */
    const capOf = async (roomId: string) => {
      const cap = await vi.waitFor(() => {
        const found = transports.flatMap((t) => t.opened.flatMap((s) => unframe(s.written))).filter((env) => env.kind === 'cap' && env.room === roomId);
        expect(found).toHaveLength(1);
        return found[0];
      });
      return JSON.parse(atob(cap.payload as string)) as Record<string, unknown>;
    };
    // USE PASS: main.ts files the pass and notes the ask in the same step, so
    // the prefetch's cap, which goes out once the node has answered, says it.
    expect(addPass(pass('asked-for'))).toEqual({ ok: true, roomId: 'asked-for' });
    playerAskedFor('asked-for');
    // The game files a pass by itself (a room found by a door, a home kept in step).
    expect(addPass(pass('kept-warm'), '', { byItself: true })).toEqual({ ok: true, roomId: 'kept-warm' });
    expect((await capOf('asked-for')).awaited).toBe(true);
    expect(await capOf('kept-warm')).not.toHaveProperty('awaited');
    removePass('asked-for');
    removePass('kept-warm');
  });

  it('asks for a warmed room again once the player has let friends find them: its cap now says that they wait, and its state is asked for anew', async () => {
    initRoomPasses({ decode: (seed) => JSON.parse(atob(seed)) as RoomBootstrap, resolve: async (boot) => boot });
    const card = { nodeId: 'host', ck: 'Y2s=', kxPk: 'ab', issuedAt: 100, sig: 'ff' };
    const pass = btoa(JSON.stringify({ v: 2, roomId: 'unanswered', wtUrl: 'https://127.0.0.1:4443/ssf', certHashesB64: ['AAAA'], roomKeyB64: 'a2V5', memberHints: [{ irohNodeId: 'host', nodeCard: card }] }));
    /** What the page has sent the node for the room, of one kind, in order. */
    const sent = (kind: string) => transports.flatMap((t) => t.opened.flatMap((s) => unframe(s.written))).filter((env) => env.kind === kind && env.room === 'unanswered');
    const capAt = (i: number) => JSON.parse(atob(sent('cap')[i].payload as string)) as Record<string, unknown>;
    // Filed by the game itself, so that nobody waits for it yet.
    expect(addPass(pass, '', { byItself: true })).toEqual({ ok: true, roomId: 'unanswered' });
    await vi.waitFor(() => expect(sent('cap')).toHaveLength(1));
    expect(capAt(0)).not.toHaveProperty('awaited');
    // The prefetch asks for the room's state when it starts and again as it
    // loads, two seconds apart at the least. With that second question out,
    // the next one of its own is two seconds away.
    await vi.waitFor(() => expect(sent('ysync').length).toBeGreaterThanOrEqual(2), { timeout: 5000 });
    const asked = sent('ysync').length;
    // A room that is not being warmed is asked for nothing.
    askAgain('nowhere');
    expect(sent('cap')).toHaveLength(1);
    // LET FRIENDS FIND ME, confirmed: main.ts notes the ask and asks again.
    playerAskedFor('unanswered');
    askAgain('unanswered');
    await vi.waitFor(() => expect(sent('cap')).toHaveLength(2));
    expect(capAt(1).awaited).toBe(true);
    expect(capAt(1).seq as number).toBeGreaterThan(capAt(0).seq as number);
    // With the card the knock is sealed to, as in the first.
    for (const cap of [capAt(0), capAt(1)]) expect(cap).toMatchObject({ memberCards: [card], passPrivate: true });
    await vi.waitFor(() => expect(sent('ysync').length).toBeGreaterThan(asked), { timeout: 1000 });
    removePass('unanswered');
  }, 10_000);

  it('warms a room anew when it is asked for again with its connection gone: the node was away then, or went away since', async () => {
    initRoomPasses({ decode: (seed) => JSON.parse(atob(seed)) as RoomBootstrap, resolve: async (boot) => boot });
    const pass = (roomId: string) =>
      btoa(JSON.stringify({ v: 2, roomId, wtUrl: 'https://127.0.0.1:4443/ssf', certHashesB64: ['AAAA'], roomKeyB64: 'a2V5', memberHints: [{ irohNodeId: 'host' }] }));
    /** The caps the node was sent for the room, on whichever connection. */
    const caps = (roomId: string) =>
      transports.flatMap((t) => t.opened.flatMap((s) => unframe(s.written))).filter((env) => env.kind === 'cap' && env.room === roomId).map((env) => JSON.parse(atob(env.payload as string)) as Record<string, unknown>);
    // No node answers when the pass is filed.
    const reached = g.WebTransport;
    g.WebTransport = function () {
      const next = new SilentTransport();
      next.ready = Promise.reject(new Error('no node'));
      next.ready.catch(() => {});
      return next;
    };
    expect(addPass(pass('node-was-away'), '', { byItself: true })).toEqual({ ok: true, roomId: 'node-was-away' });
    await vi.waitFor(() => expect(passState('node-was-away')).toBe('offline'));
    g.WebTransport = reached;
    playerAskedFor('node-was-away');
    askAgain('node-was-away');
    await vi.waitFor(() => expect(caps('node-was-away')).toHaveLength(1));
    expect(caps('node-was-away')[0].awaited).toBe(true);
    // The same once the node has gone away under a room that was being warmed.
    expect(addPass(pass('node-went-away'), '', { byItself: true })).toEqual({ ok: true, roomId: 'node-went-away' });
    await vi.waitFor(() => expect(caps('node-went-away')).toHaveLength(1));
    const before = transports.length;
    transports[before - 1].goAway();
    await new Promise((done) => setTimeout(done, 20));
    expect(transports).toHaveLength(before); // nothing here reconnects by itself
    playerAskedFor('node-went-away');
    askAgain('node-went-away');
    await vi.waitFor(() => expect(caps('node-went-away')).toHaveLength(2));
    expect(transports).toHaveLength(before + 1);
    expect(caps('node-went-away')[1].awaited).toBe(true);
    // One that is still connecting is left alone: its first cap says it.
    let connected: () => void = () => {};
    g.WebTransport = function () {
      const next = new SilentTransport();
      next.ready = new Promise<void>((resolve) => { connected = resolve; });
      transports.push(next);
      return next;
    };
    const starts = transports.length;
    expect(addPass(pass('just-pasted'))).toEqual({ ok: true, roomId: 'just-pasted' });
    await vi.waitFor(() => expect(transports).toHaveLength(starts + 1));
    playerAskedFor('just-pasted');
    askAgain('just-pasted');
    connected();
    await vi.waitFor(() => expect(caps('just-pasted')).toHaveLength(1), { timeout: 3000 });
    expect(caps('just-pasted')[0].awaited).toBe(true);
    expect(transports).toHaveLength(starts + 1);
    for (const roomId of ['node-was-away', 'node-went-away', 'just-pasted']) removePass(roomId);
  });
});
