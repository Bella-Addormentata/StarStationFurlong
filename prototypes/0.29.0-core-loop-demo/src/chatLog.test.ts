import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { utf8ToBytes } from '@noble/hashes/utils';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CARD_MAX,
  LOBBY_RULES,
  VOTE_FOLD_AT,
  cardProblem,
  clearRecordVerdicts,
  nextRecord,
  orderRecords,
  readRoom,
  recordHash,
  recordKey,
  recordShapeOk,
  roomRules,
  signRecord,
  type ChatKind,
  type ChatRecord,
  type RoomRules,
} from './chatLog';
import { verifyIdentityStrict } from './keypair';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

interface Who {
  pub: string;
  name: string;
  sign: (bytes: Uint8Array) => string;
  head: { seq: number; hash: string } | null;
}

function who(name: string): Who {
  const seed = sha256(utf8ToBytes(`ssf-chat-test|${name}`));
  return { pub: b64url(ed.getPublicKey(seed)), name, sign: (bytes) => b64url(ed.sign(bytes, seed)), head: null };
}

const ROOM = 'chat-room-a';
const NOW = 1_800_000_000_000;
const PRIVATE = roomRules({ public: false, creator: '' });

/** A room's map, as plain entries. */
class Room {
  map = new Map<string, unknown>();
  newest: string[] = [];
  constructor(readonly id = ROOM) {}
  add(w: Who, kind: ChatKind, body: Record<string, unknown>, at: number, links?: string[]): ChatRecord {
    const r = signRecord(nextRecord({ roomId: this.id, me: w.pub, name: w.name, now: at }, w.head, links ?? this.newest, kind, body), w.sign);
    const hash = recordHash(r);
    w.head = { seq: r.seq, hash };
    this.map.set(recordKey(r.writer, r.seq), r);
    this.newest = [hash, ...this.newest].slice(0, 4);
    return r;
  }
  say(w: Who, text: string, at: number): ChatRecord {
    return this.add(w, 'text', { text }, at);
  }
  read(me: Who, rules: RoomRules = PRIVATE, extra: { since?: number; now?: number; blocked?: (w: string) => boolean } = {}) {
    return readRoom(this.map.entries(), {
      roomId: this.id,
      rules,
      me: me.pub,
      now: extra.now ?? NOW + 60 * 60_000,
      since: extra.since ?? 0,
      verify: verifyIdentityStrict,
      blocked: extra.blocked,
    });
  }
}

let alice: Who;
let bob: Who;
let carol: Who;

beforeEach(() => {
  clearRecordVerdicts();
  alice = who('alice');
  bob = who('bob');
  carol = who('carol');
});

describe('chat records', () => {
  it('signs, files and reads back a conversation in order', () => {
    const room = new Room();
    room.say(alice, 'hello', NOW);
    room.say(bob, 'hi alice', NOW + 5_000);
    room.say(alice, 'welcome aboard', NOW + 9_000);
    const view = room.read(carol);
    expect(view.lines.map((l) => `${l.name}: ${l.text}`)).toEqual(['alice: hello', 'bob: hi alice', 'alice: welcome aboard']);
    expect(view.prune).toEqual([]);
    expect([...room.map.keys()]).toContain(`${alice.pub}:2`);
  });

  it('puts a record after what it links to, whatever its clock says', () => {
    const room = new Room();
    const first = room.say(alice, 'question?', NOW + 50_000);
    // Bob's clock is slow, but he answered after reading alice.
    room.add(bob, 'text', { text: 'answer' }, NOW, [recordHash(first)]);
    expect(room.read(carol).lines.map((l) => l.text)).toEqual(['question?', 'answer']);
  });

  it('breaks ties by time, then hash, the same for every reader', () => {
    const room = new Room();
    room.add(alice, 'text', { text: 'a' }, NOW, []);
    room.add(bob, 'text', { text: 'b' }, NOW, []);
    room.add(carol, 'text', { text: 'c' }, NOW - 1, []);
    const one = room.read(alice).lines.map((l) => l.text);
    const two = room.read(bob).lines.map((l) => l.text);
    expect(one).toEqual(two);
    expect(one[0]).toBe('c');
  });

  it('drops a record whose signature, room or filing is wrong', () => {
    const room = new Room();
    const r = room.say(alice, 'real', NOW);
    room.map.set(`${alice.pub}:2`, { ...r, seq: 2, back: recordHash(r), body: { text: 'forged' } });
    room.map.set(`${bob.pub}:9`, r);
    const other = new Room('chat-room-b');
    const elsewhere = other.say(bob, 'from another room', NOW);
    room.map.set(recordKey(bob.pub, 1), elsewhere);
    const view = room.read(carol);
    expect(view.lines.map((l) => l.text)).toEqual(['real']);
    expect(view.prune.sort()).toEqual([`${alice.pub}:2`, `${bob.pub}:9`, `${bob.pub}:1`].sort());
  });

  it('drops a link in a writer chain that does not point back at the one before', () => {
    const room = new Room();
    room.say(alice, 'one', NOW);
    room.say(alice, 'two', NOW + 2_000);
    // A "three" signed by alice that points back at no record of hers.
    const fork = signRecord(nextRecord({ roomId: ROOM, me: alice.pub, name: 'alice', now: NOW + 3_000 }, { seq: 2, hash: 'f'.repeat(32) }, [], 'text', { text: 'three' }), alice.sign);
    room.map.set(recordKey(alice.pub, 3), fork);
    const view = room.read(bob);
    expect(view.lines.map((l) => l.text)).toEqual(['one', 'two']);
    expect(view.prune).toEqual([recordKey(alice.pub, 3)]);
  });

  it('refuses bodies of the wrong shape and sizes', () => {
    const base = nextRecord({ roomId: ROOM, me: alice.pub, name: 'alice', now: NOW }, null, [], 'text', { text: 'ok' });
    expect(recordShapeOk(signRecord(base, alice.sign))).toBe(true);
    expect(recordShapeOk(signRecord({ ...base, body: { text: '   ' } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, body: { text: 'x'.repeat(1_001) } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, kind: 'vote', body: { target: 'nothex', vote: 1 } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, kind: 'vote', body: { target: 'a'.repeat(32), vote: 2 } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, links: ['a'.repeat(32), 'b'.repeat(32), 'c'.repeat(32), 'd'.repeat(32), 'e'.repeat(32)] }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, seq: 1, back: 'a'.repeat(32) }, alice.sign))).toBe(false);
  });

  it('lets nothing ride in a body or a record beyond its own fields', () => {
    const base = nextRecord({ roomId: ROOM, me: alice.pub, name: 'alice', now: NOW }, null, [], 'text', { text: 'hi' });
    const pad = 'x'.repeat(50_000);
    expect(recordShapeOk(signRecord({ ...base, body: { text: 'hi', padding: pad } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, kind: 'delete', body: { target: 'a'.repeat(32), padding: pad } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, kind: 'vote', body: { target: 'a'.repeat(32), vote: 1, why: pad } }, alice.sign))).toBe(false);
    expect(recordShapeOk(signRecord({ ...base, kind: 'card', body: { card: { type: 'plan' }, extra: pad } }, alice.sign))).toBe(false);
    expect(recordShapeOk({ ...signRecord(base, alice.sign), padding: pad })).toBe(false);
    // A card is bounded as a whole, and says why to its sender.
    expect(cardProblem({ type: 'invite', link: 'ssf://chat?i=x' })).toBeNull();
    expect(cardProblem({ link: 'no type' })).toMatch(/CANNOT BE SENT/);
    expect(cardProblem({ type: 'invite', link: 'x'.repeat(CARD_MAX) })).toMatch(/TOO BIG/);
  });
});

describe('what a reader sees', () => {
  it('shows a new member nothing written before they joined', () => {
    const room = new Room();
    room.say(alice, 'before carol', NOW);
    room.add(carol, 'join', {}, NOW + 10_000);
    room.say(alice, 'after carol', NOW + 20_000);
    const view = room.read(carol, PRIVATE, { since: NOW + 10_000 });
    expect(view.lines.map((l) => (l.kind === 'join' ? `${l.name} joined` : l.text))).toEqual(['carol joined', 'after carol']);
    // Alice, there from the start, sees it all.
    expect(room.read(alice).lines).toHaveLength(3);
  });

  it('hides the lobby\'s join lines', () => {
    const lobby = new Room();
    lobby.add(carol, 'join', {}, NOW);
    lobby.say(carol, 'hi all', NOW + 5_000);
    expect(lobby.read(alice, LOBBY_RULES).lines.map((l) => l.text)).toEqual(['hi all']);
  });

  it('lets writers delete their own messages, not each other\'s', () => {
    const room = new Room();
    const a = room.say(alice, 'oops', NOW);
    const b = room.say(bob, 'fine', NOW + 2_000);
    room.add(alice, 'delete', { target: recordHash(a) }, NOW + 4_000);
    room.add(alice, 'delete', { target: recordHash(b) }, NOW + 6_000);
    const view = room.read(carol);
    expect(view.lines.map((l) => l.text)).toEqual(['fine']);
    expect(view.prune).toContain(recordKey(alice.pub, 1));
    expect(view.prune).not.toContain(recordKey(bob.pub, 1));
  });

  it('lets a public room\'s creator delete anyone\'s message and mute a writer for everyone', () => {
    const rules = roomRules({ public: true, creator: alice.pub });
    const room = new Room();
    room.say(bob, 'spam', NOW);
    const c = room.say(carol, 'rude', NOW + 1_000);
    room.add(alice, 'delete', { target: recordHash(c) }, NOW + 2_000);
    room.add(alice, 'mute', { writer: bob.pub, on: true }, NOW + 3_000);
    room.say(carol, 'sorry', NOW + 4_000);
    const view = room.read(carol, rules);
    expect(view.lines.map((l) => l.text)).toEqual(['sorry']);
    expect(view.muted.has(bob.pub)).toBe(true);
    // In a private room the same records do nothing to others.
    expect(room.read(carol, PRIVATE).lines.map((l) => l.text)).toEqual(['spam', 'rude', 'sorry']);
  });

  it('sets the topic by the room\'s rule', () => {
    const room = new Room();
    room.add(bob, 'topic', { text: 'ferry times' }, NOW);
    expect(room.read(carol, PRIVATE).topic).toBe('ferry times');
    expect(room.read(carol, roomRules({ public: true, creator: alice.pub })).topic).toBe('');
    room.add(alice, 'topic', { text: 'official' }, NOW + 1_000);
    expect(room.read(carol, roomRules({ public: true, creator: alice.pub })).topic).toBe('official');
    expect(room.read(carol, LOBBY_RULES).topic).toBe('');
  });

  it('hides BLOCKed writers and their votes', () => {
    const lobby = new Room();
    lobby.say(alice, 'hello', NOW);
    lobby.say(bob, 'buy my ore', NOW + 3_000);
    const view = lobby.read(carol, LOBBY_RULES, { blocked: (w) => w === bob.pub });
    expect(view.lines.map((l) => l.text)).toEqual(['hello']);
  });

  it('keeps one message per writer per the room\'s pace', () => {
    const lobby = new Room();
    lobby.say(alice, 'one', NOW);
    lobby.say(alice, 'two', NOW + 1_000);
    lobby.say(alice, 'three', NOW + 3_500);
    expect(lobby.read(bob, LOBBY_RULES).lines.map((l) => l.text)).toEqual(['one', 'three']);
  });

  it('keeps the newest messages and clears out the rest', () => {
    const rules: RoomRules = { ...PRIVATE, maxMessages: 3, paceMs: 0 };
    const room = new Room();
    for (let i = 0; i < 5; i++) room.say(i % 2 ? alice : bob, `m${i}`, NOW + i * 1_000);
    const view = room.read(carol, rules);
    expect(view.lines.map((l) => l.text)).toEqual(['m2', 'm3', 'm4']);
    expect(view.prune).toHaveLength(2);
  });

  it('clears out what is older than the window and waits on what is dated ahead', () => {
    const room = new Room();
    room.say(alice, 'old', NOW - 2 * 24 * 60 * 60_000);
    room.say(bob, 'now', NOW);
    room.say(carol, 'from the future', NOW + 60 * 60_000);
    const view = room.read(alice, LOBBY_RULES, { now: NOW });
    expect(view.lines.map((l) => l.text)).toEqual(['now']);
    expect(view.prune).toEqual([recordKey(alice.pub, 1)]);
  });

  it('counts messages sent too fast and records dated ahead in the writer\'s share', () => {
    const rules: RoomRules = { ...PRIVATE, perWriter: 3, paceMs: 1_000 };
    const room = new Room();
    room.say(alice, 'one', NOW);
    // Ten more inside the pace: none shows, and all but the share's newest go.
    for (let i = 1; i <= 10; i++) room.say(alice, `fast${i}`, NOW + i);
    const view = room.read(bob, rules, { now: NOW + 5_000 });
    expect(view.lines.map((l) => l.text)).toEqual([]);
    expect(view.prune).toHaveLength(11 - 3);
    // Dated an hour ahead: waits, counted; more than a day ahead: cleared.
    const ahead = new Room();
    ahead.say(carol, 'soon', NOW + 60 * 60_000);
    ahead.say(carol, 'never', NOW + 2 * 24 * 60 * 60_000);
    const v2 = ahead.read(bob, rules, { now: NOW });
    expect(v2.lines).toEqual([]);
    expect(v2.prune).toEqual([recordKey(carol.pub, 2)]);
    expect(ahead.read(bob, rules, { now: NOW + 60 * 60_000 }).lines.map((l) => l.text)).toEqual(['soon']);
  });

  it('paces against the writer\'s last message even once it is deleted', () => {
    const room = new Room();
    const first = room.say(alice, 'oops', NOW);
    room.add(alice, 'delete', { target: recordHash(first) }, NOW + 100);
    const view = room.read(alice, LOBBY_RULES, { now: NOW + 200 });
    expect(view.lines).toEqual([]);
    expect(view.myLastMsgAt).toBe(NOW);
    expect(room.read(bob, LOBBY_RULES).myLastMsgAt).toBeNull();
  });

  it('passes on routes only from join records that check out', () => {
    const room = new Room();
    const route = { irohNodeId: 'b'.repeat(64) };
    room.add(bob, 'join', { hint: route }, NOW);
    room.add(alice, 'join', { hint: { irohNodeId: 'a'.repeat(64) } }, NOW);
    // Unsigned, and filed under carol's name: neither counts.
    room.map.set(recordKey(carol.pub, 1), { v: 1, room: ROOM, writer: carol.pub, name: 'carol', seq: 1, back: '', links: [], kind: 'join', at: NOW, body: { hint: { irohNodeId: 'c'.repeat(64) } }, sig: 'x' });
    const other = new Room('chat-room-b');
    const elsewhere = other.add(who('dave'), 'join', { hint: { irohNodeId: 'd'.repeat(64) } }, NOW);
    room.map.set(recordKey(elsewhere.writer, 1), elsewhere);
    const view = room.read(alice);
    expect(view.joinHints.map((j) => j.hint)).toEqual([route]);
    expect(room.read(alice, PRIVATE, { blocked: (w) => w === bob.pub }).joinHints).toEqual([]);
  });

  it('caps how many records one writer keeps', () => {
    const rules: RoomRules = { ...PRIVATE, perWriter: 2, paceMs: 0 };
    const room = new Room();
    for (let i = 0; i < 4; i++) room.say(alice, `a${i}`, NOW + i * 1_000);
    const view = room.read(bob, rules);
    expect(view.lines.map((l) => l.text)).toEqual(['a2', 'a3']);
    expect(view.prune).toEqual([recordKey(alice.pub, 1), recordKey(alice.pub, 2)]);
  });

  it('tells the reader their own head and the newest hashes for the next record', () => {
    const room = new Room();
    room.say(alice, 'one', NOW);
    const b = room.say(bob, 'two', NOW + 2_000);
    const view = room.read(alice);
    expect(view.myHead?.seq).toBe(1);
    expect(view.newest[0]).toBe(recordHash(b));
  });
});

describe('lobby votes', () => {
  function voters(n: number): Who[] {
    return Array.from({ length: n }, (_, i) => who(`voter-${i}`));
  }

  it('counts one vote per key, the later replacing the earlier', () => {
    const lobby = new Room();
    const m = lobby.say(alice, 'hello', NOW);
    const h = recordHash(m);
    lobby.add(bob, 'vote', { target: h, vote: -1 }, NOW + 1_000);
    lobby.add(bob, 'vote', { target: h, vote: 1 }, NOW + 2_000);
    lobby.add(carol, 'vote', { target: h, vote: -1 }, NOW + 3_000);
    const line = lobby.read(bob, LOBBY_RULES).lines[0]!;
    expect([line.up, line.down, line.myVote]).toEqual([1, 1, 1]);
  });

  it(`folds a message at ${VOTE_FOLD_AT} more downs than ups, and an upvote cancels one`, () => {
    const lobby = new Room();
    const m = lobby.say(alice, 'rude words', NOW);
    const h = recordHash(m);
    for (const v of voters(VOTE_FOLD_AT)) lobby.add(v, 'vote', { target: h, vote: -1 }, NOW + 1_000);
    expect(lobby.read(carol, LOBBY_RULES).lines[0]!.folded).toBe(true);
    lobby.add(carol, 'vote', { target: h, vote: 1 }, NOW + 2_000);
    const line = lobby.read(carol, LOBBY_RULES).lines[0]!;
    expect(line.folded).toBe(false);
    expect([line.up, line.down]).toEqual([1, VOTE_FOLD_AT]);
  });

  it('does not count a writer voting on their own message', () => {
    const lobby = new Room();
    const m = lobby.say(alice, 'mine', NOW);
    lobby.add(alice, 'vote', { target: recordHash(m), vote: 1 }, NOW + 1_000);
    expect(lobby.read(bob, LOBBY_RULES).lines[0]!.up).toBe(0);
  });

  it('ignores votes outside the lobby and clears votes on messages that are gone', () => {
    const room = new Room();
    const m = room.say(alice, 'hi', NOW);
    room.add(bob, 'vote', { target: recordHash(m), vote: -1 }, NOW + 1_000);
    expect(room.read(carol).lines[0]!.down).toBe(0);
    expect(room.read(carol).prune).toEqual([recordKey(bob.pub, 1)]);
    const lobby = new Room();
    const dave = who('dave');
    lobby.add(dave, 'vote', { target: 'a'.repeat(32), vote: -1 }, NOW);
    // Its message may still be on its way: kept for an hour.
    expect(lobby.read(carol, LOBBY_RULES, { now: NOW + 10 * 60_000 }).prune).toEqual([]);
    expect(lobby.read(carol, LOBBY_RULES, { now: NOW + 2 * 60 * 60_000 }).prune).toEqual([recordKey(dave.pub, 1)]);
  });
});

describe('order', () => {
  it('keeps everything even when links are missing', () => {
    const room = new Room();
    const a = room.say(alice, 'a', NOW);
    const list = [{ rec: a, hash: recordHash(a) }];
    const b = signRecord(nextRecord({ roomId: ROOM, me: bob.pub, name: 'bob', now: NOW - 5 }, null, ['c'.repeat(32)], 'text', { text: 'b' }), bob.sign);
    list.push({ rec: b, hash: recordHash(b) });
    expect(orderRecords(list).map((c) => c.rec.body.text)).toEqual(['b', 'a']);
  });
});
