// calls.ts: ringing, answering, declining, missed and busy calls, hanging up,
// poses and sound between the players, group calls, through a stand-in
// network where every room's documents sync at once.

import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { utf8ToBytes } from '@noble/hashes/utils';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEUTRAL_POSE, RING_MS, callRoomIdFor, inboxRoomIdFor, newCallId, newEphemeral, recordKey, signRecord, type CallRecord } from './callCore';
import { Calls, type CallLink, type CallTransport } from './calls';
import type { RoomMemberHint } from './network/protocol';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const realImmediate = setImmediate;
const realTimeout = setTimeout;

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const verify = (pub: string, bytes: Uint8Array, sig: string) => {
  try {
    return ed.verify(unb64url(sig), bytes, unb64url(pub));
  } catch {
    return false;
  }
};

// ── The stand-in network ─────────────────────────────────────────────────────

class FakeLink implements CallLink {
  tickFn: ((b: Uint8Array) => void) | null = null;
  mediaFn: ((b: Uint8Array) => void) | null = null;
  closed = false;
  lose!: () => void;
  lost: Promise<void>;
  constructor(
    readonly net: Net,
    readonly roomId: string,
    readonly owner: string,
    readonly doc: Y.Doc,
    readonly lane: Uint8Array,
  ) {
    this.lost = new Promise((res) => (this.lose = res));
  }
  sendTick(b: Uint8Array) {
    this.net.deliver(this, b, 'tick');
  }
  onTick(fn: (b: Uint8Array) => void) {
    this.tickFn = fn;
  }
  sendMedia(b: Uint8Array) {
    this.net.deliver(this, b, 'media');
  }
  onMedia(fn: (b: Uint8Array) => void) {
    this.mediaFn = fn;
  }
  async close() {
    this.closed = true;
    this.net.rooms.get(this.roomId)?.delete(this);
  }
}

class Net {
  rooms = new Map<string, Set<FakeLink>>();
  unreachable = new Set<string>();
  opened: { owner: string; roomId: string; hints: RoomMemberHint[] }[] = [];
  private lanes = 0;
  transportFor(owner: string): CallTransport {
    return async (roomId, _key, hints) => {
      this.opened.push({ owner, roomId, hints });
      if ([...this.unreachable].some((pub) => roomId === inboxRoomIdFor(pub))) throw new Error('NO LINK');
      const doc = new Y.Doc();
      let set = this.rooms.get(roomId);
      if (!set) this.rooms.set(roomId, (set = new Set()));
      for (const other of set) {
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(other.doc), 'net');
        Y.applyUpdate(other.doc, Y.encodeStateAsUpdate(doc), 'net');
      }
      const lane = new Uint8Array(8);
      new DataView(lane.buffer).setUint32(0, ++this.lanes);
      const link = new FakeLink(this, roomId, owner, doc, lane);
      doc.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === 'net' || link.closed) return;
        for (const o of this.rooms.get(roomId) ?? []) if (o !== link) Y.applyUpdate(o.doc, u, 'net');
      });
      set.add(link);
      return link;
    };
  }
  deliver(from: FakeLink, b: Uint8Array, lane: 'tick' | 'media') {
    for (const o of this.rooms.get(from.roomId) ?? []) {
      if (o === from) continue;
      const out = new Uint8Array(8 + b.length);
      out.set(from.lane);
      out.set(b, 8);
      (lane === 'tick' ? o.tickFn : o.mediaFn)?.(out);
    }
  }
}

// ── Players ──────────────────────────────────────────────────────────────────

const hintOf = (n: number): RoomMemberHint => ({ irohNodeId: n.toString(16).repeat(64).slice(0, 64), irohDirectAddrs: [`10.0.0.${n}:4444`] });

interface Player {
  name: string;
  pub: string;
  calls: Calls;
  contacts: Set<string>;
  blocked: Set<string>;
  store: Map<string, string>;
}

let net: Net;
let players: Player[];
const names = new Map<string, string>();

function player(name: string, n: number, look = [n % 6, 0, 1, 2, 0, 0]): Player {
  const seed = seedOf(name);
  const pub = b64url(ed.getPublicKey(seed));
  names.set(pub, name);
  const contacts = new Set<string>();
  const blocked = new Set<string>();
  const store = new Map<string, string>();
  const p: Player = {
    name,
    pub,
    contacts,
    blocked,
    store,
    calls: new Calls({
      pub: () => pub,
      name: () => name,
      look: () => look,
      outfit: () => 'spacesuit',
      hint: () => hintOf(n),
      sign: (b) => b64url(ed.sign(b, seed)),
      verify,
      isContact: (x) => contacts.has(x),
      isBlocked: (x) => blocked.has(x),
      hintsOf: (x) => (contacts.has(x) ? [hintOf(players.findIndex((q) => q.pub === x) + 1)] : []),
      nameOf: (x) => names.get(x) ?? 'CLONE',
      transport: net.transportFor(name),
      store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    }),
  };
  players.push(p);
  return p;
}

const seedOf = (name: string) => sha256(utf8ToBytes(`ssf-calls-test|${name}`));

/** Write a record straight into a room's map, as any node on the way could:
 *  signed by `by` when given, else as it comes. */
async function plant(roomId: string, key: string, rec: Omit<CallRecord, 'sig'> | Record<string, unknown>, by?: string) {
  const link = await net.transportFor('Planter')(roomId, '', []);
  const value = by ? signRecord(rec as Omit<CallRecord, 'sig'>, (b) => b64url(ed.sign(b, seedOf(by)))) : rec;
  link.doc.getMap<unknown>('calls').set(key, value);
  await settle();
}

function friends(a: Player, b: Player) {
  a.contacts.add(b.pub);
  b.contacts.add(a.pub);
}

/** Let promises, WebCrypto and a little time run. */
async function settle(ms = 0) {
  const run = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => realTimeout(r, 2));
      await new Promise((r) => realImmediate(r));
      await vi.advanceTimersByTimeAsync(1);
    }
  };
  await run();
  if (ms) await vi.advanceTimersByTimeAsync(ms);
  await run();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-20T03:00:00Z'));
  net = new Net();
  players = [];
});

afterEach(async () => {
  for (const p of players) await p.calls.stop();
  vi.useRealTimers();
});

async function twoFriends() {
  const fox = player('Fox', 1);
  const owl = player('Owl', 2, [3, 1, 2, 0, 1, 1]);
  friends(fox, owl);
  fox.calls.start();
  owl.calls.start();
  await settle();
  return { fox, owl };
}

async function liveCall() {
  const { fox, owl } = await twoFriends();
  expect(fox.calls.ring([owl.pub])).toBe('');
  await settle();
  owl.calls.answer();
  await settle();
  return { fox, owl };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('ringing', () => {
  it('opens each player’s own inbox at start', async () => {
    const { fox, owl } = await twoFriends();
    expect(fox.calls.inboxState()).toBe('open');
    expect(net.opened.map((o) => o.roomId)).toEqual([inboxRoomIdFor(fox.pub), inboxRoomIdFor(owl.pub)]);
  });

  it('rings a friend through their inbox, with the caller’s fox, and dials their route', async () => {
    const { fox, owl } = await twoFriends();
    expect(fox.calls.ring([owl.pub])).toBe('');
    expect(fox.calls.view()?.phase).toBe('calling');
    await settle();
    const dialed = net.opened.find((o) => o.owner === 'Fox' && o.roomId === inboxRoomIdFor(owl.pub));
    expect(dialed?.hints[0]).toEqual(hintOf(2));
    const v = owl.calls.view();
    expect(v?.phase).toBe('ringing');
    expect(v?.way).toBe('in');
    expect(v?.peers).toHaveLength(1);
    expect(v?.peers[0]).toMatchObject({ pub: fox.pub, name: 'Fox', look: [1, 0, 1, 2, 0, 0], outfit: 'spacesuit' });
  });

  it('does not ring for a stranger or a blocked player, and the caller hears no answer', async () => {
    const fox = player('Fox', 1);
    const owl = player('Owl', 2);
    fox.contacts.add(owl.pub);
    fox.calls.start();
    owl.calls.start();
    await settle();
    expect(fox.calls.ring([owl.pub])).toBe('');
    await settle();
    expect(owl.calls.view()).toBeNull();
    owl.contacts.add(fox.pub);
    owl.blocked.add(fox.pub);
    await settle(RING_MS);
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'NO ANSWER' });
    expect(owl.calls.view()).toBeNull();
  });

  it('will not ring someone with no route, nobody, or too many', async () => {
    const { fox } = await twoFriends();
    const cat = player('Cat', 3);
    expect(fox.calls.ring([cat.pub])).toBe('NO ROUTE TO CAT');
    expect(fox.calls.ring([fox.pub])).toBe('NOBODY TO CALL');
    const many = [player('A', 4), player('B', 5), player('C', 6), player('D', 7)];
    many.forEach((m) => friends(fox, m));
    expect(fox.calls.ring(many.map((m) => m.pub))).toBe('4 AT MOST ON A CALL');
  });

  it('says so when the friend’s node can’t be reached', async () => {
    const { fox, owl } = await twoFriends();
    net.unreachable.add(owl.pub);
    fox.calls.ring([owl.pub]);
    await settle();
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: "COULDN'T REACH THEM" });
  });
});

describe('answering', () => {
  it('connects both sides with the call key and shows the callee’s fox to the caller', async () => {
    const { fox, owl } = await liveCall();
    expect(owl.calls.view()?.phase).toBe('live');
    expect(fox.calls.view()?.phase).toBe('live');
    expect(fox.calls.view()?.peers[0]).toMatchObject({ name: 'Owl', state: 'here', look: [3, 1, 2, 0, 1, 1] });
    expect(net.rooms.get(callRoomIdFor(fox.calls.view()!.id))?.size).toBe(2);
  });

  it('carries each fox’s pose across, eased, and goes idle when poses stop', async () => {
    const { fox, owl } = await liveCall();
    fox.calls.setLocalPose({ ...NEUTRAL_POSE, yaw: 25, mouth: 0.8, face: true, camera: true });
    await settle(200);
    for (let i = 0; i < 30; i++) owl.calls.frame(Date.now() + i * 16);
    const seen = owl.calls.view()!.peers[0];
    expect(seen.pose.yaw).toBeGreaterThan(20);
    expect(seen.pose.mouth).toBeGreaterThan(0.6);
    expect(seen.weak).toBe(false);
    // Poses stop (the far link drops them): weak signal, back to idle.
    const link = [...net.rooms.get(callRoomIdFor(fox.calls.view()!.id))!].find((l) => l.owner === 'Owl')!;
    link.tickFn = null;
    await settle(1500);
    for (let i = 0; i < 60; i++) owl.calls.frame(Date.now() + i * 16);
    expect(owl.calls.view()!.peers[0].weak).toBe(true);
    expect(Math.abs(owl.calls.view()!.peers[0].pose.yaw)).toBeLessThan(2);
  });

  it('ignores poses under a key that is not a member’s', async () => {
    const { fox, owl } = await liveCall();
    const id = fox.calls.view()!.id;
    const stranger = await net.transportFor('Stranger')(callRoomIdFor(id), '', []);
    for (let i = 0; i < 20; i++) stranger.sendTick(new Uint8Array(13).fill(i));
    for (let i = 0; i < 10; i++) owl.calls.frame(Date.now() + i * 16);
    expect(owl.calls.view()!.peers[0].pose.yaw).toBe(0);
  });

  it('carries sound frames sealed to the sender, and nobody else opens them', async () => {
    const { fox, owl } = await liveCall();
    const heard: { pub: string; counter: number; frame: number[] }[] = [];
    owl.calls.onVoice((pub, counter, frame) => heard.push({ pub, counter, frame: [...frame] }));
    expect(fox.calls.canSendVoice()).toBe(true);
    await fox.calls.sendVoice(new Uint8Array([9, 8, 7, 6]), 77);
    await settle();
    expect(heard).toEqual([{ pub: fox.pub, counter: 77, frame: [9, 8, 7, 6] }]);
  });

  it('plays a sound frame once, even when a node sends it again', async () => {
    const { fox, owl } = await liveCall();
    let heard = 0;
    owl.calls.onVoice(() => heard++);
    await fox.calls.sendVoice(new Uint8Array([1, 2, 3]), 500);
    await fox.calls.sendVoice(new Uint8Array([1, 2, 3]), 500);
    await fox.calls.sendVoice(new Uint8Array([4, 5, 6]), 499);
    await settle();
    expect(heard).toBe(2);
  });
});

describe('ending', () => {
  it('a decline ends the call for the caller', async () => {
    const { fox, owl } = await twoFriends();
    fox.calls.ring([owl.pub]);
    await settle();
    owl.calls.decline();
    await settle();
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'DECLINED' });
    expect(owl.calls.view()).toMatchObject({ phase: 'ended', endText: 'DECLINED' });
  });

  it('an unanswered ring stops after 30 seconds: NO ANSWER there, a MISSED CALL here', async () => {
    const { fox, owl } = await twoFriends();
    fox.calls.ring([owl.pub]);
    await settle(RING_MS + 10);
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'NO ANSWER' });
    expect(owl.calls.view()).toMatchObject({ phase: 'ended', endText: 'MISSED CALL' });
    expect(owl.calls.missedCount()).toBe(1);
    expect(owl.calls.log()[0]).toMatchObject({ way: 'missed', with: [{ pub: fox.pub, name: 'Fox' }] });
    expect(fox.calls.log()[0]).toMatchObject({ way: 'out', secs: 0 });
    let told = 0;
    const off = owl.calls.onChange(() => told++);
    owl.calls.markLogSeen();
    expect(owl.calls.missedCount()).toBe(0);
    expect(told).toBe(1);
    // Seen again, nothing new: no one is told (a screen that marks it as it draws is not redrawn).
    owl.calls.markLogSeen();
    expect(told).toBe(1);
    off();
  });

  it('the caller giving up stops the ring at once', async () => {
    const { fox, owl } = await twoFriends();
    fox.calls.ring([owl.pub]);
    await settle();
    fox.calls.hangUp();
    await settle();
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'CALL CANCELLED' });
    expect(owl.calls.view()).toMatchObject({ phase: 'ended', endText: 'MISSED CALL' });
  });

  it('a player already on a call is BUSY', async () => {
    const { fox, owl } = await liveCall();
    const cat = player('Cat', 3);
    friends(cat, owl);
    cat.calls.start();
    await settle();
    cat.calls.ring([owl.pub]);
    await settle();
    expect(cat.calls.view()).toMatchObject({ phase: 'ended', endText: 'BUSY ON ANOTHER CALL' });
    expect(owl.calls.view()?.phase).toBe('live');
    expect(fox.calls.view()?.phase).toBe('live');
    expect(owl.calls.log()[0]).toMatchObject({ way: 'missed', with: [{ name: 'Cat' }] });
  });

  it('hanging up ends it on both sides and logs the talk time', async () => {
    const { fox, owl } = await liveCall();
    await settle(65_000 - 100);
    owl.calls.hangUp();
    await settle();
    expect(owl.calls.view()).toMatchObject({ phase: 'ended', endText: 'CALL ENDED' });
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'THEY HUNG UP' });
    expect(fox.calls.log()[0].secs).toBeGreaterThanOrEqual(60);
    expect(owl.calls.log()[0]).toMatchObject({ way: 'in' });
    await settle(10_000);
    expect(fox.calls.view()).toBeNull();
    expect(net.rooms.get(callRoomIdFor(fox.calls.log()[0].call))?.size ?? 0).toBe(0);
  });

  it('a callee whose poses stop for good has left', async () => {
    const { fox, owl } = await liveCall();
    const link = [...net.rooms.get(callRoomIdFor(fox.calls.view()!.id))!].find((l) => l.owner === 'Fox')!;
    link.tickFn = null;
    await settle(21_000);
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'LINK LOST' });
    void owl;
  });

  it('a second ring from the same caller within 30 seconds does not ring', async () => {
    const { fox, owl } = await twoFriends();
    fox.calls.ring([owl.pub]);
    await settle();
    fox.calls.hangUp();
    await settle(200);
    fox.calls.dismiss();
    fox.calls.ring([owl.pub]);
    await settle();
    expect(owl.calls.view()?.phase).not.toBe('ringing');
  });

  it('a second ring that claims an earlier time still waits its 30 seconds', async () => {
    const { fox, owl } = await twoFriends();
    fox.calls.ring([owl.pub]);
    await settle();
    expect(owl.calls.view()?.phase).toBe('ringing');
    owl.calls.decline();
    await settle(200);
    owl.calls.dismiss();
    const call = newCallId();
    const at = Date.now() - 60_000;
    const eph = (await newEphemeral()).pub;
    await plant(inboxRoomIdFor(owl.pub), recordKey({ call, kind: 'ring', from: fox.pub }), { v: 1, kind: 'ring', call, from: fox.pub, to: owl.pub, at, name: 'Fox', eph }, 'Fox');
    expect(owl.calls.view()).toBeNull();
  });

  it('a cancel that nobody signed does not hide a ring; the caller’s own does', async () => {
    const { fox, owl } = await twoFriends();
    const eph = (await newEphemeral()).pub;
    const inbox = inboxRoomIdFor(owl.pub);
    const one = newCallId();
    await plant(inbox, recordKey({ call: one, kind: 'cancel', from: fox.pub }), { junk: true });
    await plant(inbox, recordKey({ call: one, kind: 'ring', from: fox.pub }), { v: 1, kind: 'ring', call: one, from: fox.pub, to: owl.pub, at: Date.now(), name: 'Fox', eph }, 'Fox');
    expect(owl.calls.view()).toMatchObject({ id: one, phase: 'ringing' });
    owl.calls.decline();
    await settle(31_000);
    owl.calls.dismiss();
    const two = newCallId();
    await plant(inbox, recordKey({ call: two, kind: 'cancel', from: fox.pub }), { v: 1, kind: 'cancel', call: two, from: fox.pub, to: owl.pub, at: Date.now(), name: 'Fox' }, 'Fox');
    await plant(inbox, recordKey({ call: two, kind: 'ring', from: fox.pub }), { v: 1, kind: 'ring', call: two, from: fox.pub, to: owl.pub, at: Date.now(), name: 'Fox', eph }, 'Fox');
    expect(owl.calls.view()).toBeNull();
  });

  it('an answer whose key is not a point on the curve ends the call, not hangs it', async () => {
    const { fox, owl } = await twoFriends();
    await owl.calls.stop();
    fox.calls.ring([owl.pub]);
    await settle();
    const call = fox.calls.view()!.id;
    await plant(inboxRoomIdFor(owl.pub), recordKey({ call, kind: 'answer', from: owl.pub }), { v: 1, kind: 'answer', call, from: owl.pub, to: fox.pub, at: Date.now(), name: 'Owl', eph: 'BA' + 'A'.repeat(85) }, 'Owl');
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: "COULDN'T REACH THEM" });
  });
});

describe('group calls', () => {
  it('rings up to three, and everyone who answers sees everyone', async () => {
    const fox = player('Fox', 1);
    const owl = player('Owl', 2);
    const cat = player('Cat', 3, [2, 2, 2, 2, 2, 2]);
    friends(fox, owl);
    friends(fox, cat);
    for (const p of [fox, owl, cat]) p.calls.start();
    await settle();
    expect(fox.calls.ring([owl.pub, cat.pub])).toBe('');
    await settle();
    expect(owl.calls.view()?.peers.map((p) => p.name)).toEqual(['Fox', 'Cat']);
    owl.calls.answer();
    cat.calls.answer();
    await settle(300);
    for (const p of [fox, owl, cat]) expect(p.calls.view()?.phase).toBe('live');
    const owlSeesCat = owl.calls.view()!.peers.find((p) => p.name === 'Cat')!;
    expect(owlSeesCat).toMatchObject({ state: 'here', look: [2, 2, 2, 2, 2, 2] });
    cat.calls.setLocalPose({ ...NEUTRAL_POSE, roll: -15, face: true });
    await settle(200);
    for (let i = 0; i < 30; i++) owl.calls.frame(Date.now() + i * 16);
    expect(owl.calls.view()!.peers.find((p) => p.name === 'Cat')!.pose.roll).toBeLessThan(-10);
    // One leaves; the other two talk on.
    cat.calls.hangUp();
    await settle();
    expect(owl.calls.view()?.phase).toBe('live');
    expect(owl.calls.view()!.peers.find((p) => p.name === 'Cat')!.state).toBe('left');
    owl.calls.hangUp();
    await settle();
    expect(fox.calls.view()).toMatchObject({ phase: 'ended', endText: 'EVERYONE LEFT' });
  });

  it('ends for one who answered when the caller leaves and the other never answered', async () => {
    const fox = player('Fox', 1);
    const owl = player('Owl', 2);
    const cat = player('Cat', 3);
    friends(fox, owl);
    friends(fox, cat);
    for (const p of [fox, owl, cat]) p.calls.start();
    await settle();
    expect(fox.calls.ring([owl.pub, cat.pub])).toBe('');
    await settle();
    owl.calls.answer();
    await settle(300);
    expect(owl.calls.view()?.phase).toBe('live');
    fox.calls.hangUp();
    await settle();
    // Cat may still be on its way in: Owl waits for the ring to be surely over.
    expect(owl.calls.view()?.phase).toBe('live');
    await settle(RING_MS + 20_000);
    expect(owl.calls.view()).toMatchObject({ phase: 'ended', endText: 'EVERYONE LEFT' });
  });

  it('can ring a chat room’s member through the route the room gave', async () => {
    const fox = player('Fox', 1);
    const owl = player('Owl', 2);
    owl.contacts.add(fox.pub);
    fox.calls.start();
    owl.calls.start();
    await settle();
    expect(fox.calls.ring([owl.pub])).toBe('NO ROUTE TO OWL');
    expect(fox.calls.ring([owl.pub], { room: 'den', hints: new Map([[owl.pub, [hintOf(2)]]]) })).toBe('');
    await settle();
    expect(owl.calls.view()?.room).toBe('den');
  });
});

describe('the inbox', () => {
  it('tidies junk out of its own inbox', async () => {
    const { owl } = await twoFriends();
    const intruder = await net.transportFor('Intruder')(inboxRoomIdFor(owl.pub), '', []);
    intruder.doc.getMap('calls').set('junk', { hello: 1 });
    await settle(61_000);
    const mine = [...net.rooms.get(inboxRoomIdFor(owl.pub))!].find((l) => l.owner === 'Owl')!;
    expect(mine.doc.getMap('calls').has('junk')).toBe(false);
  });

  it('opens again after the link drops', async () => {
    const { owl } = await twoFriends();
    const mine = [...net.rooms.get(inboxRoomIdFor(owl.pub))!].find((l) => l.owner === 'Owl')!;
    mine.lose();
    await settle();
    expect(owl.calls.inboxState()).toBe('offline');
    await settle(10_500);
    expect(owl.calls.inboxState()).toBe('open');
  });
});
