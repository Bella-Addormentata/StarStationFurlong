// radioNet.ts: who is on the radio, on which channel, whose light is green, and whose voice comes through, over a stand-in for the network.

import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha512';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { b64url, unb64url } from './callCore';
import { GONE_MS, WORD_MS, radioKeyOf } from './radio';
import { RadioNet, type RadioLink } from './radioNet';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));
const realImmediate = setImmediate;

const KEY = radioKeyOf('room-w', btoa('k'.repeat(32)))!;
const OTHER_KEY = radioKeyOf('room-x', btoa('k'.repeat(32)))!;

/** What is sent into a record comes out at everybody else who has it open. */
class Air {
  readonly open = new Map<string, Set<{ lane: number; hear: ((bytes: Uint8Array) => void) | null }>>();
  /** Everything that went over it. */
  readonly sent: Uint8Array[] = [];
  isDown = false;
  private lanes = 0;
  opened = 0;
  readonly lose: (() => void)[] = [];
  async link({ id }: { id: string }): Promise<RadioLink> {
    this.opened++;
    if (this.isDown) throw new Error('NO NODE ON THIS COMPUTER');
    const all = this.open.get(id) ?? new Set();
    this.open.set(id, all);
    const own = { lane: ++this.lanes, hear: null as ((bytes: Uint8Array) => void) | null };
    all.add(own);
    return {
      sendMedia: (bytes) => {
        if (!all.has(own)) return;
        this.sent.push(bytes);
        this.pass(all, own, bytes);
      },
      onMedia: (fn) => { own.hear = fn; },
      lost: new Promise<void>((done) => this.lose.push(() => (all.delete(own), done()))),
      close: async () => void all.delete(own),
    };
  }
  pass(all: Set<{ lane: number; hear: ((bytes: Uint8Array) => void) | null }>, own: { lane: number }, bytes: Uint8Array): void {
    const from = new Uint8Array(8 + bytes.length);
    from[0] = own.lane;
    from.set(bytes, 8);
    for (const one of all) if (one.lane !== own.lane) one.hear?.(from);
  }
}

let air: Air;
const blocked = new Set<string>();
const all: RadioNet[] = [];
function player(name: string, radioKey: string | null = KEY, channel = 1): { net: RadioNet; pub: string; heard: string[] } {
  const secret = ed.utils.randomPrivateKey();
  const pub = b64url(ed.getPublicKey(secret));
  const net = new RadioNet({
    pub: () => pub, name: () => name, sign: (bytes) => b64url(ed.sign(bytes, secret)),
    isSigned: (key, bytes, sig) => ed.verify(unb64url(sig)!, bytes, unb64url(key)!),
    isBlocked: (key) => blocked.has(`${name}:${key}`), open: (record) => air.link(record),
  });
  const heard: string[] = [];
  net.onVoice((_who, counter, frame) => heard.push(`${counter}:${new TextDecoder().decode(frame)}`));
  net.set({ isOn: true, channel, isMuted: false });
  net.tune(radioKey);
  all.push(net);
  return { net, pub, heard };
}
/** So much is being sealed and opened right now, off this thread. */
let underWay = 0;
for (const what of ['importKey', 'encrypt', 'decrypt'] as const) {
  const real = crypto.subtle[what].bind(crypto.subtle) as (...args: unknown[]) => Promise<unknown>;
  Object.defineProperty(crypto.subtle, what, { configurable: true, value: (...args: unknown[]) => (underWay++, real(...args).finally(() => underWay--)) });
}
/** Let all of that come through, and what it leads to. */
async function settle(): Promise<void> {
  for (let quiet = 0; quiet < 4; quiet = underWay === 0 ? quiet + 1 : 0) await new Promise((done) => realImmediate(done));
}
async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 250) {
    vi.advanceTimersByTime(Math.min(250, left));
    await settle();
  }
}
const say = (net: RadioNet, words: string, counter: number): Promise<void> => net.sendVoice(new TextEncoder().encode(words), counter);
const names = (net: RadioNet): string[] => net.people().map(({ name, channel }) => `${name} ${channel}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  air = new Air();
  blocked.clear();
});
afterEach(() => {
  for (const net of all.splice(0)) net.tune(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('who is on the radio', () => {
  it('sees everybody there, on whichever channel, and is linked with who is on the same', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    const cy = player('Cy', KEY, 4);
    await pass(500);
    expect(names(ada.net)).toEqual(['Bo 1', 'Cy 4']);
    expect(names(cy.net)).toEqual(['Ada 1', 'Bo 1']);
    expect([ada, bo, cy].map(({ net }) => net.light())).toEqual(['linked', 'linked', 'alone']);
    cy.net.set({ isOn: true, channel: 1, isMuted: true });
    await pass(250);
    expect(ada.net.people()[1]).toMatchObject({ name: 'Cy', channel: 1, isMuted: true, hearsUs: true });
    await pass(WORD_MS);
    expect(cy.net.light()).toBe('linked');
  });
  it('is on a radio by itself with another key', async () => {
    const [ada, bo] = [player('Ada'), player('Bo', OTHER_KEY)];
    await pass(WORD_MS + 500);
    expect([...names(ada.net), ...names(bo.net)]).toEqual([]);
    expect(ada.net.light()).toBe('alone');
  });
  it('sees at once who turns it off, and soon who is just gone', async () => {
    const [ada, bo, cy] = [player('Ada'), player('Bo'), player('Cy')];
    await pass(500);
    const gone: string[] = [];
    ada.net.onGone = (who) => gone.push(who);
    bo.net.set({ isOn: false, channel: 1, isMuted: false });
    await pass(250);
    expect(names(ada.net)).toEqual(['Cy 1']);
    expect(names(bo.net)).toEqual(['Ada 1', 'Cy 1']); // they still see who is there
    air.lose[2](); // Cy's computer is off
    cy.net.tune(null);
    await pass(GONE_MS - 1000);
    expect(names(ada.net)).toEqual(['Cy 1']);
    await pass(2000);
    expect(names(ada.net)).toEqual([]);
    expect(ada.net.light()).toBe('alone');
    expect(gone).toHaveLength(2);
  });
  it('does not take somebody for gone because this computer was busy', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    await pass(500);
    vi.setSystemTime(Date.now() + 20_000);
    await pass(250);
    expect([names(ada.net), names(bo.net)]).toEqual([['Bo 1'], ['Ada 1']]);
    await pass(500);
    expect(ada.net.light()).toBe('linked');
  });
  it('has nothing from who is blocked', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    blocked.add(`Ada:${bo.pub}`);
    await pass(500);
    expect(names(ada.net)).toEqual([]);
    await say(bo.net, 'hey', 1);
    await settle();
    expect(ada.heard).toEqual([]);
  });
  it('is not taken in by a word that somebody plays again', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    await pass(500);
    const old = [...air.sent];
    bo.net.set({ isOn: false, channel: 1, isMuted: false });
    await pass(250);
    const [room] = [...air.open.values()];
    for (const bytes of old) air.pass(room, { lane: 99 }, bytes);
    await settle();
    expect(names(ada.net)).toEqual([]);
  });
});

describe('the voices', () => {
  it('go to who is on the same channel, once each', async () => {
    const [ada, bo, cy] = [player('Ada'), player('Bo'), player('Cy', KEY, 2)];
    await pass(500);
    await say(ada.net, 'hello', 1);
    await settle();
    expect([ada, bo, cy].map(({ heard }) => heard)).toEqual([[], ['1:hello'], []]);
    expect(bo.net.people()[0]).toMatchObject({ name: 'Ada', isSpeaking: true });
    const [room] = [...air.open.values()];
    air.pass(room, { lane: 1 }, air.sent.at(-1)!);
    await settle();
    expect(bo.heard).toEqual(['1:hello']);
    await pass(500);
    expect(bo.net.people()[0].isSpeaking).toBe(false);
  });
  it('stay here while nobody else is on the channel', async () => {
    const [ada] = [player('Ada', KEY, 5), player('Bo')];
    await pass(500);
    expect(ada.net.canSendVoice()).toBe(false);
    const before = air.sent.length;
    await say(ada.net, 'hello', 1);
    expect(air.sent).toHaveLength(before);
    ada.net.set({ isOn: true, channel: 1, isMuted: false });
    expect(ada.net.canSendVoice()).toBe(true);
  });
  it('are quiet where it is turned off', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    await pass(500);
    bo.net.set({ isOn: false, channel: 1, isMuted: false });
    await say(ada.net, 'hello', 1);
    await settle();
    expect(bo.heard).toEqual([]);
    expect(bo.net.light()).toBe('off');
  });
});

describe('the way to the others', () => {
  it('is tried again, less and less often, and says why it is not there', async () => {
    air.isDown = true;
    const { net } = player('Ada');
    await pass(250);
    expect([net.light(), net.problem]).toEqual(['looking', 'NO NODE ON THIS COMPUTER']);
    await pass(30_000);
    expect(air.opened).toBe(4); // after 4, 12 and 28 s
    air.isDown = false;
    await pass(40_000);
    expect([net.light(), net.problem]).toEqual(['alone', '']);
  });
  it('is opened again when it was lost', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    await pass(500);
    air.lose[0]();
    await pass(250);
    expect(ada.net.light()).toBe('looking');
    await pass(5_000);
    expect([ada.net.light(), bo.net.light()]).toEqual(['linked', 'linked']);
  });
  it('is closed as soon as it leads to another radio, and the others hear of it', async () => {
    const [ada, bo] = [player('Ada'), player('Bo')];
    await pass(500);
    ada.net.tune(OTHER_KEY);
    await pass(250);
    expect(names(ada.net)).toEqual([]);
    expect(names(bo.net)).toEqual([]);
    expect([...air.open.values()].map((links) => links.size)).toEqual([1, 1]);
  });
});
