// openRecord.ts: how a shared record is opened through the player's node, and closed again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { openRecord } from './openRecord';

/** What was asked of the link and of the record on it, in that order. */
let calls: string[] = [];
let synced = true;
let sending: Promise<void> = Promise.resolve();

vi.mock('./network/NetworkProvider', () => ({
  NetworkProvider: class {
    markCommons = () => void calls.push('everybody\'s');
    connect = async ({ roomId }: { roomId: string }) => void calls.push(`connect ${roomId}`);
    openChannel = async () => ({});
    onEnvelope = () => {};
    getBootRecord = () => null;
    whenLinkLost = () => new Promise(() => {});
    disconnect = async () => void calls.push('disconnect');
  },
}));
vi.mock('./network/YjsSync', () => ({
  YjsSync: class {
    doc = new Y.Doc();
    whenServerSynced = synced ? Promise.resolve() : new Promise(() => {});
    start = async () => void calls.push('start');
    resync = () => void calls.push('ask again');
    flush = () => sending.then(() => void calls.push('sent'));
    stop = async () => void calls.push('stop');
  },
}));
vi.mock('./keypair', () => ({ ysyncSigner: () => ({}) }));

const RECORD = { id: 'board', nodeKeyB64: 'a2V5', hints: [] };
const open = (more = {}, wtUrl = 'https://localhost:4443') => openRecord(async (boot) => ({ ...boot, wtUrl }), { ...RECORD, ...more });

beforeEach(() => {
  vi.useFakeTimers();
  [calls, synced, sending] = [[], true, Promise.resolve()];
});
afterEach(() => vi.useRealTimers());

describe('a shared record', () => {
  it("is opened through the node, which is told before it links whether it is everybody's", async () => {
    await (await open()).close();
    expect(calls).toEqual(['connect board', 'start', 'sent', 'stop', 'disconnect']);
    calls = [];
    await open({ commons: true });
    expect(calls).toEqual(["everybody's", 'connect board', 'start']);
  });

  it('sends what was written just now before it closes, and does not wait for that for ever', async () => {
    let sent = (): void => {};
    sending = new Promise((resolve) => { sent = resolve; });
    const closing = (await open()).close();
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual(['connect board', 'start']);
    sent();
    await closing;
    expect(calls.slice(2)).toEqual(['sent', 'stop', 'disconnect']);

    calls = [];
    sending = new Promise(() => {});
    const stuck = (await open()).close();
    await vi.advanceTimersByTimeAsync(1_000);
    await stuck;
    expect(calls.slice(2)).toEqual(['stop', 'disconnect']);
  });

  it('is not there without a node, or where that does not hand over its copy', async () => {
    await expect(open({}, '')).rejects.toThrow('NO NODE ON THIS COMPUTER');
    expect(calls).toEqual([]);
    synced = false;
    const late = expect(open()).rejects.toThrow('THE NODE DID NOT HAND OVER THE ROOM');
    await vi.advanceTimersByTimeAsync(10_000);
    await late;
    expect(calls.slice(-2)).toEqual(['stop', 'disconnect']);
  });
});
