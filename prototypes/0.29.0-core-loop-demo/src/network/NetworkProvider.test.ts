/**
 * 🔌 NetworkProvider — the datagram lane has ONE writer.
 *
 * Movement ticks (sent from the render loop) and the RTT probe both write
 * datagrams. Each used to take its own writer per send, and the probe held its
 * lock across an `await` — so a tick landing in that window threw out of
 * animate() before the frame was drawn. These drive the real provider against
 * a fake WebTransport whose datagram sink can be held shut, which is exactly
 * that window.
 */
import * as ed from '@noble/ed25519';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkProvider } from './NetworkProvider';
import type { OfferAsk } from '../chiaOffers';
import type { SharesAsk } from '../shares';
import type { RoomBootstrap } from './protocol';
import { contactCardSignBytes } from './roomCap';

// No roomKeyB64 ⇒ connect() skips the `cap` stream (and localStorage with it).
const BOOT: RoomBootstrap = { v: 2, roomId: 'room-test', wtUrl: 'https://127.0.0.1:4443', certHashesB64: ['AAAA'] };

const text = (chunk: Uint8Array) => new TextDecoder().decode(chunk);
const tick = (n: number) => new Uint8Array(13).fill(n);
const isTick = (n: number) => (c: Uint8Array) => c.length === 13 && c[0] === n;
const settle = () => new Promise((r) => setTimeout(r, 20));

type WriteOutcome = { chunk: Uint8Array; outcome: 'written' | 'rejected' };

/** The browser lane's framing: `[u32-LE len][JSON envelope]`. */
const frame = (env: object): Uint8Array => {
  const json = new TextEncoder().encode(JSON.stringify(env));
  const packet = new Uint8Array(4 + json.length);
  new DataView(packet.buffer).setUint32(0, json.length, true);
  packet.set(json, 4);
  return packet;
};
/** Every whole frame in what the provider wrote, decoded. */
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
/** A `faucet` envelope as the node writes it (base64 JSON payload). */
const faucetEnvelope = (reply: object, kind = 'faucet') => ({
  v: 1, room: BOOT.roomId, kind, seq: 0, author: '', payload: btoa(JSON.stringify(reply)),
});

/**
 * One bidirectional stream of the fake transport. The test reads what the
 * provider wrote on it and whether it closed its side (FIN), and plays the
 * node's part on the readable: `reply()` writes a frame, `end()` finishes.
 */
class FakeBiStream {
  written: Uint8Array[] = [];
  closed = false;
  /** Make close() reject, as a stream reset while the FIN is in flight does. */
  closeFails = false;
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  #push!: ReadableStreamDefaultController<Uint8Array>;

  constructor() {
    this.readable = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.#push = controller;
      },
    });
    this.writable = new WritableStream<Uint8Array>({
      write: (chunk) => {
        this.written.push(chunk);
      },
      close: () => {
        this.closed = true;
        if (this.closeFails) throw new Error('stream reset');
      },
    });
  }

  reply(env: object): void {
    this.#push.enqueue(frame(env));
  }
  end(): void {
    this.#push.close();
  }
}

/**
 * A WebTransport stand-in.
 *  - `hold()` shuts the datagram sink, so every write stays pending until
 *    `release()` — the window the probe used to hold its lock across.
 *  - `close()` behaves like the real thing: it ERRORS the datagram stream, so
 *    writes still queued or in flight reject. `breakDatagrams()` does the same
 *    to a transport that is still in use.
 *  - `outcomes` records how every write the provider issued actually settled,
 *    so a test can prove a rejection happened rather than assume it.
 *  - `ready` settles when the test says so.
 */
class FakeTransport {
  written: Uint8Array[] = [];
  outcomes: Array<Promise<WriteOutcome>> = [];
  closed = false;
  getWriterCalls = 0;
  ready: Promise<void>;
  acceptHandshake!: () => void;
  failHandshake!: (err: Error) => void;
  #gate: Promise<void> = Promise.resolve();
  #open: () => void = () => {};
  #controller!: WritableStreamDefaultController;
  datagrams: { writable: WritableStream<Uint8Array>; readable: ReadableStream<Uint8Array> };
  /** Streams the PROVIDER opened (createBidirectionalStream), in order. */
  opened: FakeBiStream[] = [];
  /** Streams the NODE opens toward the browser (forwarded traffic). */
  incomingBidirectionalStreams: ReadableStream<FakeBiStream>;
  #incoming!: ReadableStreamDefaultController<FakeBiStream>;

  constructor() {
    this.incomingBidirectionalStreams = new ReadableStream<FakeBiStream>({
      start: (controller) => {
        this.#incoming = controller;
      },
    });
    this.ready = new Promise<void>((resolve, reject) => {
      this.acceptHandshake = resolve;
      this.failHandshake = reject;
    });
    const writable = new WritableStream<Uint8Array>({
      start: (controller) => {
        this.#controller = controller;
      },
      write: async (chunk) => {
        await this.#gate;
        this.written.push(chunk);
      },
    });
    const realGetWriter = writable.getWriter.bind(writable);
    writable.getWriter = () => {
      this.getWriterCalls++;
      const writer = realGetWriter();
      const realWrite = writer.write.bind(writer);
      writer.write = (chunk?: Uint8Array) => {
        const result = realWrite(chunk);
        this.outcomes.push(
          result.then(
            () => ({ chunk: chunk!, outcome: 'written' as const }),
            () => ({ chunk: chunk!, outcome: 'rejected' as const }),
          ),
        );
        return result;
      };
      return writer;
    };
    this.datagrams = { writable, readable: new ReadableStream<Uint8Array>({}) };
  }

  hold(): void {
    this.#gate = new Promise<void>((resolve) => (this.#open = resolve));
  }
  release(): void {
    this.#open();
  }
  breakDatagrams(): void {
    this.#controller.error(new Error('datagram stream errored'));
    this.#open(); // let a write stuck in the sink finish unwinding
  }
  close(): void {
    this.closed = true;
    this.breakDatagrams();
  }
  async outcomeOf(match: (c: Uint8Array) => boolean): Promise<WriteOutcome['outcome'] | 'never-issued'> {
    const all = await Promise.all(this.outcomes);
    return all.find((o) => match(o.chunk))?.outcome ?? 'never-issued';
  }
  async createBidirectionalStream(): Promise<FakeBiStream> {
    const stream = new FakeBiStream();
    this.opened.push(stream);
    return stream;
  }
  /** The node opens a stream toward the browser, as it does to forward a peer's envelope. */
  nodeOpens(): FakeBiStream {
    const stream = new FakeBiStream();
    this.#incoming.enqueue(stream);
    return stream;
  }
}

/** Each `new WebTransport(...)` the provider makes takes the next fake. */
function queueTransports(...fakes: FakeTransport[]): void {
  const queue = [...fakes];
  (globalThis as { WebTransport?: unknown }).WebTransport = function () {
    const next = queue.shift();
    if (!next) throw new Error('no fake transport queued');
    return next;
  };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as { WebTransport?: unknown }).WebTransport;
});

describe('NetworkProvider datagram lane', () => {
  it('sends a tick while the RTT probe write is still pending — no throw, nothing lost, in order', async () => {
    const wt = new FakeTransport();
    wt.hold(); // the probe's first ping will sit in the sink, unfinished
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);

    // The window the old code threw in: the probe is mid-write.
    expect(() => provider.sendTick(tick(1))).not.toThrow();
    expect(() => provider.sendTick(tick(2))).not.toThrow();

    wt.release();
    await vi.waitFor(() => expect(wt.written).toHaveLength(3));
    expect(text(wt.written[0])).toBe('ping');
    expect(Array.from(wt.written[1])).toEqual(Array.from(tick(1)));
    expect(Array.from(wt.written[2])).toEqual(Array.from(tick(2)));

    await provider.disconnect();
  });

  it('takes the datagram writer once for the life of the transport', async () => {
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    for (let i = 0; i < 25; i++) provider.sendTick(tick(i));
    await vi.waitFor(() => expect(wt.written.length).toBeGreaterThanOrEqual(26));
    expect(wt.getWriterCalls).toBe(1);
    await provider.disconnect();
  });

  it('does not report the writes it abandoned at disconnect — their rejection is expected', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wt = new FakeTransport();
    wt.hold();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    provider.sendTick(tick(1)); // queued behind the held ping when the room is left

    await provider.disconnect(); // closes the transport ⇒ the queued tick REJECTS
    expect(wt.closed).toBe(true);
    expect(await wt.outcomeOf(isTick(1))).toBe('rejected'); // the handler really ran…
    await settle();
    expect(warn).not.toHaveBeenCalled(); // …and kept quiet about it
  });

  it('is a silent no-op once disconnected', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    await provider.disconnect();

    expect(() => provider.sendTick(tick(2))).not.toThrow();
    await settle();
    expect(await wt.outcomeOf(isTick(2))).toBe('never-issued'); // never reached the old transport
    expect(warn).not.toHaveBeenCalled();
  });

  it('DOES report a send that fails while the session is still live', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);

    wt.breakDatagrams(); // the lane dies under a connected session
    provider.sendTick(tick(3));
    expect(await wt.outcomeOf(isTick(3))).toBe('rejected');
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('Failed to send movement datagram tick');
    await provider.disconnect();
  });
});

describe('NetworkProvider — a dial that was abandoned mid-handshake', () => {
  it('cannot take a newer session offline when it finally FAILS', async () => {
    const abandoned = new FakeTransport(); // handshake never completes…
    const live = new FakeTransport();
    live.acceptHandshake();
    queueTransports(abandoned, live);
    const provider = new NetworkProvider();

    const firstDial = provider.connect(BOOT); // awaiting `abandoned.ready`
    await provider.disconnect(); // leave mid-dial (a room swap, a Retry)
    await provider.connect(BOOT); // the newer session is up on `live`
    expect(provider.mode()).toBe('direct-unreliable');

    abandoned.failHandshake(new Error('closed before ready')); // …until it rejects
    await expect(firstDial).rejects.toThrow('closed before ready');

    // The late failure belongs to a dead dial: the live session is untouched…
    expect(provider.mode()).toBe('direct-unreliable');
    provider.sendTick(tick(7));
    await vi.waitFor(() => expect(live.written.some(isTick(7))).toBe(true));
    // …and an abandoned dial is not reported as a failed handshake.
    expect(console.error).not.toHaveBeenCalled();
    await provider.disconnect();
  });

  it('cannot hijack a newer session when its handshake COMPLETES late', async () => {
    const abandoned = new FakeTransport();
    const live = new FakeTransport();
    live.acceptHandshake();
    queueTransports(abandoned, live);
    const provider = new NetworkProvider();

    const firstDial = provider.connect(BOOT);
    await provider.disconnect();
    await provider.connect(BOOT);

    abandoned.acceptHandshake(); // a handshake can still complete after disconnect()
    await expect(firstDial).rejects.toThrow(/superseded/);

    // It took nothing: no writer on its own transport, none of the live one's state.
    expect(abandoned.getWriterCalls).toBe(0);
    expect(live.getWriterCalls).toBe(1);
    expect(provider.mode()).toBe('direct-unreliable');
    provider.sendTick(tick(9));
    await vi.waitFor(() => expect(live.written.some(isTick(9))).toBe(true));
    expect(abandoned.written.some(isTick(9))).toBe(false);
    expect(console.error).not.toHaveBeenCalled();
    await provider.disconnect();
  });
});

describe('NetworkProvider — a dial it still owns', () => {
  it('reads offline after a failed handshake, reports it, and keeps sendTick safe', async () => {
    const wt = new FakeTransport();
    queueTransports(wt);
    const provider = new NetworkProvider();
    const dial = provider.connect(BOOT);
    wt.failHandshake(new Error('no route'));
    await expect(dial).rejects.toThrow('no route');
    expect(provider.mode()).toBe('offline');
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(wt.closed).toBe(true); // no half-open transport left behind
    expect(() => provider.sendTick(tick(1))).not.toThrow();
  });

  it('reads offline when the transport cannot even be constructed, and can dial again afterwards', async () => {
    const next = new FakeTransport();
    next.acceptHandshake();
    queueTransports(); // nothing queued ⇒ `new WebTransport` throws
    const provider = new NetworkProvider();
    await expect(provider.connect(BOOT)).rejects.toThrow('no fake transport queued');
    expect(provider.mode()).toBe('offline');
    expect(console.error).toHaveBeenCalledTimes(1);

    queueTransports(next);
    await provider.connect(BOOT);
    expect(provider.mode()).toBe('direct-unreliable');
    await provider.disconnect();
  });
});

/**
 * 🥣 The faucet request stream (#245): one request per bidirectional stream,
 * FIN after the single frame so the node can finish its side (the leak fix),
 * and the reply taken ONLY from that stream — a `faucet` envelope on a stream
 * the node opened is forwarded traffic, which a room peer could have sent, and
 * must never pass for the node's answer (the spoofing fix).
 */
describe('NetworkProvider — the room cap (#231 N8 / P6b)', () => {
  const card = { nodeId: 'host', ck: 'Y2s=', kxPk: 'ab', issuedAt: 100, sig: 'ff' };
  const PASS: RoomBootstrap = { ...BOOT, roomKeyB64: 'a2V5', memberHints: [{ irohNodeId: 'host', nodeCard: card }] };
  /** The `cap` payloads among the streams the provider opened, decoded. */
  const caps = (wt: FakeTransport) =>
    wt.opened
      .flatMap((s) => unframe(s.written))
      .filter((env) => env.kind === 'cap')
      .map((env) => JSON.parse(atob(env.payload as string)) as Record<string, unknown>);

  it("a provider with no probe sends none; a pass prefetch sends the pass's cards with no posture and nothing armed", async () => {
    // #272 review round 9: USE PASS warms a room on a background provider,
    // which has no posture probe and so sent no cap — the node got neither the
    // pass's cards nor leave to use them, and with every live route to the
    // host failing it could not knock, so the room never became ready and the
    // primary session (which joins only then) never sent its own cap.
    const background = new FakeTransport();
    background.acceptHandshake();
    queueTransports(background);
    const plain = new NetworkProvider();
    await plain.connect(PASS);
    await settle();
    expect(caps(background)).toEqual([]);
    await plain.disconnect();

    const warming = new FakeTransport();
    warming.acceptHandshake();
    queueTransports(warming);
    const prefetch = new NetworkProvider();
    prefetch.markPassPrefetch();
    await prefetch.connect(PASS);
    await vi.waitFor(() => expect(caps(warming)).toHaveLength(1));
    expect(caps(warming)[0]).toEqual({
      roomKeyB64: 'a2V5', publicRoom: null, seq: expect.any(Number), shareCard: true, prefetch: true, memberCards: [card], passPrivate: true,
    });
    await vi.waitFor(() => expect(warming.opened[0].closed).toBe(true)); // one frame, then FIN
    await prefetch.disconnect();
  });

  it("says of a record that is everybody's that it is one, and tells only this computer's own node", async () => {
    const opened = async (boot: RoomBootstrap): Promise<Record<string, unknown>[]> => {
      const wt = new FakeTransport();
      wt.acceptHandshake();
      queueTransports(wt);
      const provider = new NetworkProvider();
      provider.markCommons();
      await provider.connect(boot);
      await settle();
      await provider.disconnect();
      return caps(wt);
    };
    // No posture is asked for: it is public whoever opens it.
    const board: RoomBootstrap = { ...BOOT, roomKeyB64: 'a2V5', memberHints: [{ irohNodeId: 'host' }] };
    expect(await opened(board)).toEqual([{ roomKeyB64: 'a2V5', publicRoom: true, seq: expect.any(Number), shareCard: true, commons: true }]);
    expect(await opened({ ...board, wtUrl: 'https://host.example:4443' })).toEqual([]);
  });

  it("tells a room's key to this computer's own node, and to no other computer's", async () => {
    // A page with no node beside it joins through the one that its pass names, and may know the room's key better than that pass does.
    for (const [wtUrl, told] of [['https://192.0.2.7:4443', 0], ['https://host.example:4443', 0], ['https://localhost:4443', 2], ['https://[::1]:4443', 2]] as const) {
      for (const warms of [false, true]) {
        const wt = new FakeTransport();
        wt.acceptHandshake();
        queueTransports(wt);
        const provider = new NetworkProvider();
        if (warms) provider.markPassPrefetch();
        else provider.setPublicRoomProbe(() => false);
        await provider.connect({ ...PASS, wtUrl });
        await provider.refreshRoomCap();
        await settle();
        expect(caps(wt), wtUrl).toHaveLength(told);
        await provider.disconnect();
      }
    }
  });

  it('carries the "List my computer" switch, as it stands at each send, and a prefetch never speaks for it', async () => {
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    let on = true;
    provider.setPublicRoomProbe(() => false);
    provider.setListedProbe(() => on);
    await provider.connect(PASS);
    await vi.waitFor(() => expect(caps(wt)).toHaveLength(1));
    on = false; // the player taps the switch
    await provider.refreshRoomCap();
    expect(caps(wt).map((cap) => cap.listed)).toEqual([true, false]);
    expect(caps(wt)[1].seq).toBeGreaterThan(caps(wt)[0].seq as number);
    await provider.disconnect();

    const warming = new FakeTransport();
    warming.acceptHandshake();
    queueTransports(warming);
    const prefetch = new NetworkProvider();
    prefetch.markPassPrefetch();
    prefetch.setListedProbe(() => true);
    await prefetch.connect(PASS);
    await vi.waitFor(() => expect(caps(warming)).toHaveLength(1));
    expect(caps(warming)[0]).not.toHaveProperty('listed');
    await prefetch.disconnect();
  });

  it('says that the player waits for the room, as it stands at each send and by a prefetch too, and nothing where nobody waits', async () => {
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    const asked: string[] = [];
    let waits = true;
    provider.setPublicRoomProbe(() => false);
    provider.setAwaitedProbe((roomId) => {
      asked.push(roomId);
      return waits;
    });
    await provider.connect(PASS);
    await vi.waitFor(() => expect(caps(wt)).toHaveLength(1));
    waits = false; // half an hour on: the cap sent again no longer says it
    await provider.refreshRoomCap();
    expect(caps(wt)[0].awaited).toBe(true);
    expect(caps(wt)[1]).not.toHaveProperty('awaited');
    expect(asked).toEqual([PASS.roomId, PASS.roomId]); // asked of this room, at each send
    // Read as the cap is asked for: an ask that is answered right after the call is still said, once.
    waits = true;
    const said = provider.refreshRoomCap();
    waits = false;
    await said;
    expect(caps(wt)[2].awaited).toBe(true);
    await provider.disconnect();

    // USE PASS warms the room on a prefetch: that is the session the player
    // waits on, so its cap says it, beside what a prefetch's cap always says.
    const warming = new FakeTransport();
    warming.acceptHandshake();
    queueTransports(warming);
    const prefetch = new NetworkProvider();
    prefetch.markPassPrefetch();
    prefetch.setAwaitedProbe(() => true);
    await prefetch.connect(PASS);
    await vi.waitFor(() => expect(caps(warming)).toHaveLength(1));
    expect(caps(warming)[0]).toEqual({
      roomKeyB64: 'a2V5', publicRoom: null, seq: expect.any(Number), shareCard: true, prefetch: true, memberCards: [card], passPrivate: true, awaited: true,
    });
    await prefetch.disconnect();

    // No probe: nothing said, as from every session before this word existed.
    const quiet = new FakeTransport();
    quiet.acceptHandshake();
    queueTransports(quiet);
    const plain = new NetworkProvider();
    plain.setPublicRoomProbe(() => false);
    await plain.connect(PASS);
    await vi.waitFor(() => expect(caps(quiet)).toHaveLength(1));
    expect(caps(quiet)[0]).not.toHaveProperty('awaited');
    await plain.disconnect();
  });

  it("takes on the computers of another pass to the room it is in, and of no other room's: the next cap carries their cards", async () => {
    /** A computer's hint in a pass, with the card it signed: a card that is not its own is dropped where two passes meet. */
    const hintOf = (addr: string) => {
      const key = ed.utils.randomPrivateKey();
      const unsigned = { ...card, nodeId: ed.etc.bytesToHex(ed.getPublicKey(key)) };
      return { irohNodeId: unsigned.nodeId, irohDirectAddrs: [addr], nodeCard: { ...unsigned, sig: ed.etc.bytesToHex(ed.sign(contactCardSignBytes(unsigned), key)) } };
    };
    const [first, second, elsewhere] = ['198.51.100.7:4444', '198.51.100.8:4444', '198.51.100.9:4444'].map(hintOf);
    const joined: RoomBootstrap = { ...PASS, memberHints: [first] };
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    expect(provider.takePassRoutes(joined, false)).toBeNull(); // no session yet
    provider.setPublicRoomProbe(() => false);
    await provider.connect(joined);
    await vi.waitFor(() => expect(caps(wt)).toHaveLength(1));
    expect(caps(wt)[0].memberCards).toEqual([first.nodeCard]);
    // Pasted while the session goes by the room's own key, as far as this computer can tell: key and bridge stay the session's.
    const record = provider.takePassRoutes({ ...PASS, roomKeyB64: 'b3RoZXI=', wtUrl: 'https://192.0.2.7:4443', memberHints: [second] }, true);
    expect(record).toBe(provider.getBootRecord());
    expect(record).toEqual({ ...joined, memberHints: [first, second] });
    await provider.refreshRoomCap();
    expect(caps(wt)[1]).toMatchObject({ roomKeyB64: 'a2V5', memberCards: [first.nodeCard, second.nodeCard] });
    // A pass to another room adds nothing here.
    for (const keepsKey of [true, false]) expect(provider.takePassRoutes({ ...PASS, roomId: 'elsewhere', memberHints: [elsewhere] }, keepsKey)).toBe(record);
    await provider.refreshRoomCap();
    expect(caps(wt)[2].memberCards).toEqual([first.nodeCard, second.nodeCard]);
    // Where it may be another key, the session goes by the one those cards came with, and names their computers first, its bridge its own still.
    const theirs = provider.takePassRoutes({ ...PASS, roomKeyB64: 'b3RoZXI=', wtUrl: 'https://192.0.2.7:4443', memberHints: [second] }, false);
    expect(theirs).toEqual({ ...record, roomKeyB64: 'b3RoZXI=', memberHints: [second, first] });
    await provider.refreshRoomCap();
    expect(caps(wt)[3]).toMatchObject({ roomKeyB64: 'b3RoZXI=', memberCards: [second.nodeCard, first.nodeCard] });
    // With the key that it goes by already there is none to keep: the computers of the pass pasted last come first.
    const same = provider.takePassRoutes({ ...PASS, roomKeyB64: 'b3RoZXI=', memberHints: [first] }, false);
    expect(same).toEqual({ ...theirs, memberHints: [first, second] });
    await provider.disconnect();
  });
});

describe('NetworkProvider — the faucet request stream', () => {
  async function connected(): Promise<{ wt: FakeTransport; provider: NetworkProvider; replies: unknown[]; envelopes: Array<{ kind?: string }> }> {
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    const replies: unknown[] = [];
    const envelopes: Array<{ kind?: string }> = [];
    provider.onFaucetReply((env) => {
      replies.push(env);
    });
    provider.onEnvelope((env) => {
      envelopes.push(env);
    });
    return { wt, provider, replies, envelopes };
  }

  it('sends one framed request then FIN, and the reply on that stream reaches onFaucetReply only', async () => {
    const { wt, provider, replies, envelopes } = await connected();
    const ticket = provider.requestFaucet('give', 1234.9);
    await ticket.sent;

    expect(wt.opened).toHaveLength(1);
    const stream = wt.opened[0];
    const sent = unframe(stream.written);
    expect(sent).toHaveLength(1);
    expect(sent[0].kind).toBe('faucet');
    expect(sent[0].room).toBe(BOOT.roomId);
    expect(JSON.parse(atob(sent[0].payload as string))).toEqual({ op: 'give', amount: 1234 });
    expect(sent[0].seq).toBe(1);
    // …and the caller holds that seq from the call itself, before the frame can
    // leave: the dish keys its pending TAKE/GIVE on it, and only the reply
    // echoing it settles that action.
    expect(ticket.seq).toBe(1);
    // The writable is closed after that one frame: the node's read loop ends at
    // our FIN and it can finish its side after replying, so the stream ends
    // instead of living (and holding a node task) until disconnect.
    expect(stream.closed).toBe(true);

    const reply = faucetEnvelope({ op: 'give', ok: true, spentCoin: 'ab'.repeat(32) });
    stream.reply(reply);
    stream.end();
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    expect(replies[0]).toEqual(reply);
    expect(envelopes).toHaveLength(0);
    // Every request carries the next seq (its id on the wire, echoed by the
    // node; snapshot ORDER comes from the node's own numbering, see faucetDish).
    const next = provider.requestFaucet('status');
    await next.sent;
    expect(next.seq).toBe(2);
    expect(unframe(wt.opened[1].written)[0].seq).toBe(2);
    // ⛓️ A status says `wallet` only when its asker shows the balance (the
    // Bank): off a test network the node reads the wallet's coins for no
    // other request, so a plain poll must not carry it.
    expect(JSON.parse(atob(unframe(wt.opened[1].written)[0].payload as string))).toEqual({ op: 'status' });
    await provider.requestFaucet('status', undefined, false).sent;
    expect(JSON.parse(atob(unframe(wt.opened[2].written)[0].payload as string))).toEqual({ op: 'status' });
    await provider.requestFaucet('status', undefined, true).sent;
    expect(JSON.parse(atob(unframe(wt.opened[3].written)[0].payload as string))).toEqual({ op: 'status', wallet: true });
    await provider.disconnect();
  });

  it('drops a reply that arrives on a stream of a session since left, even after a reconnect', async () => {
    const left = new FakeTransport();
    left.acceptHandshake();
    const live = new FakeTransport();
    live.acceptHandshake();
    queueTransports(left, live);
    const provider = new NetworkProvider();
    const replies: unknown[] = [];
    provider.onFaucetReply((env) => {
      replies.push(env);
    });

    await provider.connect(BOOT);
    await provider.requestFaucet('status').sent; // its drain is now awaiting the node's reply
    const stale = left.opened[0];
    await provider.disconnect(); // leave: the read on `stale` is still pending
    await provider.connect(BOOT); // and the same room is joined again, on `live`
    expect(provider.mode()).toBe('direct-unreliable');

    // The old session's node answers late. Without the transport binding the
    // drain, active again, would hand this to the new session (main.ts has
    // cleared the room's dish state at the leave; this would repopulate it).
    stale.reply(faucetEnvelope({ op: 'status', ok: true, status: { address: 'txch1stale', network: 'testnet11' } }));
    stale.end();
    await settle();
    expect(replies).toHaveLength(0);

    // The live session's own request stream still delivers.
    await provider.requestFaucet('status').sent;
    const fresh = live.opened[0];
    // ⛓️ The node restarted on mainnet meanwhile: its status names the network, and rides through as sent.
    const reply = faucetEnvelope({ op: 'status', ok: true, status: { address: 'xch1fresh', network: 'mainnet' } });
    fresh.reply(reply);
    fresh.end();
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    expect(replies[0]).toEqual(reply);
    await provider.disconnect();
  });

  it('never takes a faucet envelope from a node-opened stream as a reply', async () => {
    const { wt, provider, replies, envelopes } = await connected();
    const forwarded = wt.nodeOpens();
    // What a room peer could inject through an older node: a status with its own address.
    forwarded.reply(faucetEnvelope({ op: 'status', ok: true, status: { address: 'txch1attacker' } }));
    // ⛓️ Nor one naming another network: a peer cannot move the dish to mainnet.
    forwarded.reply(faucetEnvelope({ op: 'status', ok: true, status: { address: 'xch1attacker', network: 'mainnet' } }));
    forwarded.reply(faucetEnvelope({ target: 'x', status: 'dialing' }, 'bridge'));
    forwarded.end();
    await vi.waitFor(() => expect(envelopes).toHaveLength(3));
    // All went down the generic path (where main.ts ignores `faucet`); none was a reply.
    expect(envelopes.map((e) => e.kind)).toEqual(['faucet', 'faucet', 'bridge']);
    expect(replies).toHaveLength(0);
    await provider.disconnect();
  });

  it('does not report a request as unsent when only the close after the write fails, and still takes the reply', async () => {
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    const provider = new NetworkProvider();
    const replies: unknown[] = [];
    provider.onFaucetReply((env) => {
      replies.push(env);
    });
    await provider.connect(BOOT);
    // The provider's next stream will take the frame but fail to close.
    const real = wt.createBidirectionalStream.bind(wt);
    wt.createBidirectionalStream = async () => {
      const stream = await real();
      stream.closeFails = true;
      return stream;
    };
    // The frame went out, so the node may be acting on it: this must RESOLVE
    // (a rejection would drop the pending GIVE and invite a second one)…
    await expect(provider.requestFaucet('give', 1000).sent).resolves.toBeUndefined();
    const stream = wt.opened[0];
    expect(unframe(stream.written)).toHaveLength(1);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('did not close cleanly'), expect.anything());
    // …and the reply on that stream is still taken.
    const reply = faucetEnvelope({ op: 'give', ok: true, spentCoin: 'ef'.repeat(32) });
    stream.reply(reply);
    stream.end();
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    expect(replies[0]).toEqual(reply);
    await provider.disconnect();
  });

  it('rejects a request it cannot send instead of resolving as if it had', async () => {
    const provider = new NetworkProvider();
    await expect(provider.requestFaucet('status').sent).rejects.toThrow('no connection to your node');
    const wt = new FakeTransport();
    wt.acceptHandshake();
    queueTransports(wt);
    await provider.connect(BOOT);
    await provider.disconnect();
    await expect(provider.requestFaucet('claim').sent).rejects.toThrow('no connection to your node');
    expect(wt.opened).toHaveLength(0);
  });
});

describe('NetworkProvider — the node\'s part in a payment (requestPay)', () => {
  const answer = (over: object = {}) => ({ ...faucetEnvelope({ op: 'key', ok: true, net: 'testnet11', key: 'ab' }), kind: 'pay', ...over });
  async function connected(...more: FakeTransport[]): Promise<{ wt: FakeTransport; provider: NetworkProvider }> {
    const wt = new FakeTransport();
    for (const one of [wt, ...more]) one.acceptHandshake();
    queueTransports(wt, ...more);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    return { wt, provider };
  }

  it('sends one framed request for the room it is about, then FIN, and has the answer on that stream', async () => {
    const { wt, provider } = await connected();
    const dish: unknown[] = [];
    provider.onFaucetReply((env) => dish.push(env));
    const asked = provider.requestPay('the-spa', { op: 'send', coin: 'cd' });
    await vi.waitFor(() => expect(wt.opened[0]?.closed).toBe(true));
    const [sent] = unframe(wt.opened[0].written);
    expect(sent).toMatchObject({ v: 1, kind: 'pay', room: 'the-spa', author: '' });
    expect(JSON.parse(atob(sent.payload as string))).toEqual({ op: 'send', coin: 'cd' });
    // What else a stream holds is no answer to it.
    wt.opened[0].reply(faucetEnvelope({ op: 'status', ok: true }));
    wt.opened[0].reply(answer());
    expect(await asked).toBe(answer().payload);
    expect(dish).toEqual([]);
    // It is numbered together with the dish's own.
    expect(provider.requestFaucet('status').seq).toBe((sent.seq as number) + 1);
    await provider.disconnect();
  });

  it.each([
    ['shares', { op: 'code', code: 'ACME' }, 'offer'],
    ['offer', { op: 'check', text: 'offer1q' }, 'shares'],
  ] as const)('asks for %s in the same way, and takes no answer to something else for one', async (kind, ask, other) => {
    const { wt, provider } = await connected();
    const request = (): Promise<unknown> => (kind === 'shares' ? provider.requestShares(ask as SharesAsk) : provider.requestOffer(ask as OfferAsk));
    const asked = request();
    await vi.waitFor(() => expect(wt.opened[0]?.closed).toBe(true));
    const [sent] = unframe(wt.opened[0].written);
    expect(sent).toMatchObject({ v: 1, kind, room: BOOT.roomId, author: '' });
    expect(JSON.parse(atob(sent.payload as string))).toEqual(ask);
    for (const none of ['pay', other]) wt.opened[0].reply(answer({ kind: none }));
    wt.opened[0].reply(answer({ kind, payload: 'that is it' }));
    expect(await asked).toBe('that is it');
    await provider.disconnect();
    expect(await request()).toBeNull();
  });

  it('comes to nothing where the node ends the stream, or takes too long, or there is none', async () => {
    const { wt, provider } = await connected();
    const ended = provider.requestPay('spa', { op: 'key' });
    await vi.waitFor(() => expect(wt.opened).toHaveLength(1));
    wt.opened[0].end();
    expect(await ended).toBeNull();
    vi.useFakeTimers();
    try {
      let answered: unknown = 'not yet';
      void provider.requestPay('spa', { op: 'key' }).then((is) => { answered = is; });
      await vi.advanceTimersByTimeAsync(59_000);
      expect(answered).toBe('not yet');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(answered).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    await provider.disconnect();
    expect(await provider.requestPay('spa', { op: 'key' })).toBeNull();
    expect(wt.opened).toHaveLength(2);
  });

  it('has no answer from a stream that the node opened, or that others could write to', async () => {
    const { wt, provider } = await connected();
    const asked = provider.requestPay('spa', { op: 'key' });
    await vi.waitFor(() => expect(wt.opened).toHaveLength(1));
    const forwarded = wt.nodeOpens();
    forwarded.reply(answer());
    forwarded.end();
    await settle();
    wt.opened[0].end();
    expect(await asked).toBeNull();
    await provider.disconnect();
  });
});

describe('NetworkProvider — the link lost under a live session (whenLinkLost)', () => {
  /** A fake whose `closed` is the real transport's promise; the test settles it. */
  const closable = () => {
    const wt = new FakeTransport();
    let drop!: () => void;
    let fail!: (err: Error) => void;
    (wt as unknown as { closed: unknown }).closed = new Promise<void>((resolve, reject) => {
      drop = resolve;
      fail = reject;
    });
    wt.acceptHandshake();
    return { wt, drop, fail };
  };
  const settled = async (p: Promise<void>): Promise<boolean> =>
    Promise.race([p.then(() => true), settle().then(() => false)]);

  it('tells a waiter when the transport closes by itself, cleanly or with an error', async () => {
    for (const how of ['clean', 'error'] as const) {
      const { wt, drop, fail } = closable();
      queueTransports(wt);
      const provider = new NetworkProvider();
      await provider.connect(BOOT);
      const lost = provider.whenLinkLost();
      expect(await settled(lost)).toBe(false); // the session is live
      if (how === 'clean') drop();
      else fail(new Error('connection lost'));
      expect(await settled(lost)).toBe(true);
      await provider.disconnect();
    }
  });

  it('stays quiet for its own disconnect, before any session, and for a transport with no closed promise', async () => {
    const idle = new NetworkProvider();
    expect(await settled(idle.whenLinkLost())).toBe(false);

    const { wt, drop } = closable();
    queueTransports(wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    const lost = provider.whenLinkLost();
    await provider.disconnect(); // ours: the room was left
    drop(); // …and the transport's own promise settles after it
    expect(await settled(lost)).toBe(false);
    expect(await settled(provider.whenLinkLost())).toBe(false);

    const plain = new FakeTransport(); // `closed` is no promise here
    plain.acceptHandshake();
    queueTransports(plain);
    const other = new NetworkProvider();
    await other.connect(BOOT);
    expect(await settled(other.whenLinkLost())).toBe(false);
    await other.disconnect();
  });

  it('does not take the loss of a replaced transport for the new session', async () => {
    const first = closable();
    const second = closable();
    queueTransports(first.wt, second.wt);
    const provider = new NetworkProvider();
    await provider.connect(BOOT);
    await provider.disconnect();
    await provider.connect(BOOT);
    first.drop(); // the old transport, long since left
    expect(await settled(provider.whenLinkLost())).toBe(false);
    second.drop();
    expect(await settled(provider.whenLinkLost())).toBe(true);
    await provider.disconnect();
  });
});
