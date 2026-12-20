// chatRooms.ts: the joined list and the lobby, invites, a live room through
// a stand-in transport, writing, votes, BLOCK and public listings.

import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { utf8ToBytes } from '@noble/hashes/utils';
import * as Y from 'yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextRecord, recordHash, recordKey, signRecord, VOTE_FOLD_AT, type ChatKind } from './chatLog';
import {
  LOBBY_ID,
  LOBBY_KEY,
  chatRoomId,
  closeSession,
  connectRoom,
  createRoom,
  decodeInvite,
  deleteMessage,
  encodeInvite,
  getRoom,
  initChatRooms,
  inviteFor,
  isBlocked,
  joinFromInviteText,
  joinListing,
  leaveRoom,
  listRoomHere,
  listRooms,
  markRoomRead,
  moduleListings,
  bindChatListingsDoc,
  resetChatRoomsForTest,
  roomError,
  roomState,
  roomCallMembers,
  roomView,
  sendCard,
  sendText,
  setBlocked,
  setChatTransport,
  setTopic,
  unreadCount,
  voteOn,
  LIVE_MAX,
  type ChatTransport,
  type OpenRoom,
} from './chatRooms';
import { getIdentityPub } from './keypair';
import type { RoomMemberHint } from './network/protocol';

let store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
};

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** Another player, writing straight into a room's document. */
function other(name: string) {
  const seed = sha256(utf8ToBytes(`ssf-chat-rooms-test|${name}`));
  const pub = b64url(ed.getPublicKey(seed));
  let head: { seq: number; hash: string } | null = null;
  return {
    pub,
    write(doc: Y.Doc, roomId: string, kind: ChatKind, body: Record<string, unknown>, at = Date.now()) {
      const r = signRecord(nextRecord({ roomId, me: pub, name, now: at }, head, [], kind, body), (b) => b64url(ed.sign(b, seed)));
      head = { seq: r.seq, hash: recordHash(r) };
      doc.getMap('log').set(recordKey(pub, r.seq), r);
      return head.hash;
    },
  };
}

const MY_HINT: RoomMemberHint = { irohNodeId: 'a'.repeat(64), irohDirectAddrs: ['10.0.0.2:4444'] };
const FRIEND_HINT: RoomMemberHint = { irohNodeId: 'b'.repeat(64) };

/** Rooms on this computer only: one document per room id. */
let docs: Map<string, Y.Doc>;
let opened: { roomId: string; hints: RoomMemberHint[] }[];
const local: ChatTransport = async (roomId, _key, hints) => {
  opened.push({ roomId, hints });
  let doc = docs.get(roomId);
  if (!doc) docs.set(roomId, (doc = new Y.Doc()));
  return { doc, close: async () => {} };
};

beforeEach(async () => {
  await resetChatRoomsForTest();
  store = new Map();
  docs = new Map();
  opened = [];
  initChatRooms({ resolve: async (b) => b, myName: () => 'Dorkmo', myHint: () => MY_HINT, lobbyHints: () => [FRIEND_HINT] });
  setChatTransport(local);
});

describe('the joined list', () => {
  it('starts with the lobby, which keeps its join time and cannot be left', () => {
    const first = listRooms();
    expect(first.map((r) => r.id)).toEqual([LOBBY_ID]);
    expect(first[0]!.key).toBe(LOBBY_KEY);
    const joinedAt = first[0]!.joinedAt;
    leaveRoom(LOBBY_ID);
    expect(listRooms()[0]!.joinedAt).toBe(joinedAt);
  });

  it('makes private and public rooms whose ids are bound to key, creator and kind', () => {
    const p = createRoom('crew', false)!;
    const q = createRoom('market talk', true)!;
    expect(p.id).toBe(chatRoomId(p.key, getIdentityPub(), false));
    expect(q.id).toBe(chatRoomId(q.key, getIdentityPub(), true));
    expect(chatRoomId(p.key, getIdentityPub(), true)).not.toBe(p.id);
    expect(listRooms().map((r) => r.name)).toEqual(['LOBBY', 'crew', 'market talk']);
    leaveRoom(p.id);
    expect(getRoom(p.id)).toBeUndefined();
  });

  it('reads the list from storage each time, so two tabs agree', () => {
    const p = createRoom('crew', false)!;
    const saved = store.get('ssf-chat-rooms')!;
    const parsed = JSON.parse(saved) as { rooms: { name: string }[] };
    parsed.rooms.find((r) => r.name === 'crew')!.name = 'renamed elsewhere';
    store.set('ssf-chat-rooms', JSON.stringify(parsed));
    expect(getRoom(p.id)?.name).toBe('renamed elsewhere');
  });
});

describe('invites', () => {
  it('carries the key, the name and member routes, and joins the same room', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    const inv = inviteFor(p.id)!;
    expect(inv.hints.map((h) => h.irohNodeId)).toEqual([MY_HINT.irohNodeId]);
    const link = encodeInvite(inv);
    expect(link.startsWith('ssf://chat?i=')).toBe(true);
    const back = decodeInvite(`join us: ${link} !`)!;
    expect(back.key).toBe(p.key);
    expect(chatRoomId(back.key, back.creator, back.public)).toBe(p.id);
    // Joining a room already in the list says so.
    const again = joinFromInviteText(link);
    expect(again.ok && again.already).toBe(true);
  });

  it('refuses junk and the lobby\'s own key', () => {
    expect(decodeInvite('hello')).toBeNull();
    expect(decodeInvite('ssf://chat?i=bm90IGpzb24')).toBeNull();
    const lobbyLink = encodeInvite({ v: 1, key: LOBBY_KEY, name: 'x', creator: '', public: true, hints: [] });
    expect(decodeInvite(lobbyLink)).toBeNull();
    expect(joinFromInviteText('nope').ok).toBe(false);
  });

  it('gives a public room\'s invite our own route and the one we came in by, nobody else\'s', async () => {
    const q = createRoom('open', true)!;
    expect(inviteFor(q.id)!.hints.map((h) => h.irohNodeId)).toEqual([MY_HINT.irohNodeId]);
    expect(inviteFor(LOBBY_ID)).toBeNull();
    // Joined from someone's invite: theirs rides on; members' join records
    // in a public room carry no route.
    const key = 'p'.repeat(42) + 'w';
    const alice = other('alice');
    const res = joinFromInviteText(encodeInvite({ v: 1, key, name: 'open', creator: alice.pub, public: true, hints: [FRIEND_HINT] }));
    expect(res.ok).toBe(true);
    const id = chatRoomId(key, alice.pub, true);
    await connectRoom(id);
    expect(opened.at(-1)!.hints.map((h) => h.irohNodeId)).toEqual([FRIEND_HINT.irohNodeId]);
    other('carol').write(docs.get(id)!, id, 'join', { hint: { irohNodeId: 'c'.repeat(64) } });
    expect(inviteFor(id)!.hints.map((h) => h.irohNodeId)).toEqual([MY_HINT.irohNodeId, FRIEND_HINT.irohNodeId]);
    expect(decodeInvite(encodeInvite(inviteFor(id)!))!.hints).toHaveLength(2);
  });
});

describe('a live room', () => {
  it('connects through the transport, writes the join once, and shows what is said', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    expect(roomState(p.id)).toBe('live');
    const doc = docs.get(p.id)!;
    const join = [...doc.getMap('log').values()][0] as { kind: string; body: { hint?: RoomMemberHint } };
    expect(join.kind).toBe('join');
    expect(join.body.hint?.irohNodeId).toBe(MY_HINT.irohNodeId);
    expect(sendText(p.id, '  hello crew  ')).toEqual({ ok: true });
    const bob = other('bob');
    bob.write(doc, p.id, 'text', { text: 'hi!' }, Date.now() + 1_000);
    const view = roomView(p.id)!;
    expect(view.lines.map((l) => [l.kind, l.name, l.text])).toEqual([
      ['join', 'Dorkmo', ''],
      ['text', 'Dorkmo', 'hello crew'],
      ['text', 'bob', 'hi!'],
    ]);
    expect(unreadCount(p.id)).toBe(1);
    markRoomRead(p.id, Date.now() + 1_000);
    expect(unreadCount(p.id)).toBe(0);
    // A member's join route rides the next invite.
    const carol = other('carol');
    carol.write(doc, p.id, 'join', { hint: FRIEND_HINT });
    expect(inviteFor(p.id)!.hints.map((h) => h.irohNodeId)).toEqual([MY_HINT.irohNodeId, FRIEND_HINT.irohNodeId]);
  });

  it('lists a private room\'s members with routes to ring together, not us, not the blocked, not in public rooms', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    const doc = docs.get(p.id)!;
    const bob = other('bob');
    const carol = other('carol');
    const dave = other('dave');
    bob.write(doc, p.id, 'join', { hint: FRIEND_HINT }, Date.now() + 1_000);
    carol.write(doc, p.id, 'join', { hint: { irohNodeId: 'c'.repeat(64) } }, Date.now() + 2_000);
    dave.write(doc, p.id, 'join', {}, Date.now() + 3_000);
    expect(roomCallMembers(p.id).map((m) => [m.pub, m.hint.irohNodeId])).toEqual([
      [carol.pub, 'c'.repeat(64)],
      [bob.pub, FRIEND_HINT.irohNodeId],
    ]);
    setBlocked(carol.pub, true);
    expect(roomCallMembers(p.id).map((m) => m.pub)).toEqual([bob.pub]);
    const q = createRoom('market talk', true)!;
    await connectRoom(q.id);
    bob.write(docs.get(q.id)!, q.id, 'join', { hint: FRIEND_HINT });
    expect(roomCallMembers(q.id)).toEqual([]);
    expect(roomCallMembers(LOBBY_ID)).toEqual([]);
  });

  it('opens the lobby from friends\' routes and writes no join there', async () => {
    await connectRoom(LOBBY_ID);
    expect(opened[0]).toEqual({ roomId: LOBBY_ID, hints: [FRIEND_HINT] });
    expect(docs.get(LOBBY_ID)!.getMap('log').size).toBe(0);
  });

  it('keeps the lobby\'s pace', async () => {
    await connectRoom(LOBBY_ID);
    expect(sendText(LOBBY_ID, 'one').ok).toBe(true);
    const second = sendText(LOBBY_ID, 'two');
    expect(second.ok).toBe(false);
    expect(!second.ok && second.error).toMatch(/^WAIT \d S/);
  });

  it('keeps numbering on after the room has cleared out its records', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    sendText(p.id, 'one');
    const log = docs.get(p.id)!.getMap('log');
    log.clear();
    await closeSession(p.id);
    await connectRoom(p.id);
    await new Promise((r) => setTimeout(r, 1_050));
    sendText(p.id, 'two');
    const mine = [...log.values()] as { seq: number; body: { text?: string } }[];
    expect(mine.map((r) => r.seq)).toEqual([3]);
    expect(getRoom(p.id)!.seq).toBe(3);
  });

  it('says why a room could not connect', async () => {
    setChatTransport(async () => {
      throw new Error('no node on this computer');
    });
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    expect(roomState(p.id)).toBe('offline');
    expect(roomError(p.id)).toBe('NO NODE ON THIS COMPUTER');
    expect(sendText(p.id, 'hello').ok).toBe(false);
  });

  it('votes in the lobby only, and folds a message at the threshold', async () => {
    await connectRoom(LOBBY_ID);
    const doc = docs.get(LOBBY_ID)!;
    const spam = other('spammer').write(doc, LOBBY_ID, 'text', { text: 'buy ore' }, Date.now() + 1);
    for (let i = 0; i < VOTE_FOLD_AT - 1; i++) other(`v${i}`).write(doc, LOBBY_ID, 'vote', { target: spam, vote: -1 });
    expect(roomView(LOBBY_ID)!.lines[0]!.folded).toBe(false);
    expect(voteOn(LOBBY_ID, spam, -1)).toEqual({ ok: true });
    const line = roomView(LOBBY_ID)!.lines[0]!;
    expect([line.folded, line.myVote, line.down]).toEqual([true, -1, VOTE_FOLD_AT]);
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    expect(voteOn(p.id, spam, -1).ok).toBe(false);
  });

  it('hides a BLOCKed player in every room', async () => {
    await connectRoom(LOBBY_ID);
    const troll = other('troll');
    troll.write(docs.get(LOBBY_ID)!, LOBBY_ID, 'text', { text: 'boo' }, Date.now() + 1);
    expect(roomView(LOBBY_ID)!.lines).toHaveLength(1);
    setBlocked(troll.pub, true);
    expect(isBlocked(troll.pub)).toBe(true);
    expect(roomView(LOBBY_ID)!.lines).toHaveLength(0);
    setBlocked(getIdentityPub(), true);
    expect(isBlocked(getIdentityPub())).toBe(false);
  });

  it('deletes the player\'s own message and sets a private room\'s topic', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    sendText(p.id, 'oops');
    const hash = roomView(p.id)!.lines.find((l) => l.text === 'oops')!.hash;
    expect(deleteMessage(p.id, hash).ok).toBe(true);
    expect(roomView(p.id)!.lines.some((l) => l.text === 'oops')).toBe(false);
    expect(setTopic(p.id, 'ferry times').ok).toBe(true);
    expect(roomView(p.id)!.topic).toBe('ferry times');
  });

  it('paces against a message the player deleted, and says no before writing', async () => {
    await connectRoom(LOBBY_ID);
    expect(sendText(LOBBY_ID, 'oops').ok).toBe(true);
    const hash = roomView(LOBBY_ID)!.lines[0]!.hash;
    expect(deleteMessage(LOBBY_ID, hash).ok).toBe(true);
    const log = docs.get(LOBBY_ID)!.getMap('log');
    const size = log.size;
    const again = sendText(LOBBY_ID, 'take two');
    expect(!again.ok && again.error).toMatch(/^WAIT \d S/);
    expect(log.size).toBe(size);
  });

  it('refuses a card the readers would drop, saying why', async () => {
    await connectRoom(LOBBY_ID);
    const big = sendCard(LOBBY_ID, { type: 'invite', link: 'x'.repeat(5_000) });
    expect(!big.ok && big.error).toMatch(/TOO BIG/);
    expect(sendCard(LOBBY_ID, { link: 'no type' }).ok).toBe(false);
    expect(docs.get(LOBBY_ID)!.getMap('log').size).toBe(0);
  });

  it('lets go of a room that finishes opening after it was closed', async () => {
    let finish: (o: OpenRoom) => void = () => {};
    let closed = 0;
    setChatTransport(() => new Promise<OpenRoom>((res) => (finish = res)));
    const p = createRoom('crew', false)!;
    const opening = connectRoom(p.id);
    await closeSession(p.id);
    finish({ doc: new Y.Doc(), close: async () => void closed++ });
    await opening;
    expect(closed).toBe(1);
    expect(roomState(p.id)).toBe('idle');
    expect(roomView(p.id)).toBeNull();
  });

  it(`holds at most ${LIVE_MAX} links, opening ones included, and never drops the lobby for it`, async () => {
    setChatTransport(() => new Promise<OpenRoom>(() => {}));
    const rooms = Array.from({ length: LIVE_MAX + 1 }, (_, i) => createRoom(`r${i}`, false)!);
    for (const r of rooms.slice(0, LIVE_MAX)) void connectRoom(r.id);
    await connectRoom(rooms[LIVE_MAX]!.id);
    expect(roomState(rooms[LIVE_MAX]!.id)).toBe('offline');
    expect(roomError(rooms[LIVE_MAX]!.id)).toMatch(/TOO MANY ROOMS/);
    // With open rooms to spare, the one used longest ago closes instead.
    await resetChatRoomsForTest();
    initChatRooms({ resolve: async (b) => b, myName: () => 'Dorkmo', myHint: () => MY_HINT, lobbyHints: () => [] });
    setChatTransport(local);
    await connectRoom(LOBBY_ID);
    const open = Array.from({ length: LIVE_MAX }, (_, i) => createRoom(`o${i}`, false)!);
    for (const r of open) await connectRoom(r.id);
    expect(roomState(LOBBY_ID)).toBe('live');
    expect(open.filter((r) => roomState(r.id) === 'live')).toHaveLength(LIVE_MAX - 1);
  });

  it('goes offline when the link drops, and RETRY opens it again', async () => {
    let drop: () => void = () => {};
    setChatTransport(async (roomId) => {
      let doc = docs.get(roomId);
      if (!doc) docs.set(roomId, (doc = new Y.Doc()));
      return { doc, lost: new Promise<void>((res) => (drop = res)), close: async () => {} };
    });
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    expect(roomState(p.id)).toBe('live');
    drop();
    await new Promise((r) => setTimeout(r, 0));
    expect(roomState(p.id)).toBe('offline');
    expect(roomError(p.id)).toBe('LINK LOST');
    expect(sendText(p.id, 'hello').ok).toBe(false);
    await connectRoom(p.id);
    expect(roomState(p.id)).toBe('live');
  });

  it('clears out only the entry it judged, not a newer copy that landed since', async () => {
    vi.useFakeTimers();
    try {
      const p = createRoom('crew', false)!;
      await connectRoom(p.id);
      const log = docs.get(p.id)!.getMap('log');
      const bob = other('bob');
      // A forged entry under bob's first number…
      log.set(recordKey(bob.pub, 1), { v: 1, room: p.id, writer: bob.pub, name: 'bob', seq: 1, back: '', links: [], kind: 'text', at: Date.now(), body: { text: 'forged' }, sig: 'x' });
      vi.setSystemTime(Date.now() + 20_000);
      roomView(p.id);
      // …and his real one arrives before the clear-out runs.
      bob.write(docs.get(p.id)!, p.id, 'text', { text: 'real' });
      vi.runOnlyPendingTimers();
      expect(log.has(recordKey(bob.pub, 1))).toBe(true);
      expect(roomView(p.id)!.lines.map((l) => l.text)).toContain('real');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a quiet room again as time passes', async () => {
    const p = createRoom('crew', false)!;
    await connectRoom(p.id);
    const now = Date.now();
    other('bob').write(docs.get(p.id)!, p.id, 'text', { text: 'see you' }, now + 1_000);
    expect(roomView(p.id, now + 2_000)!.lines.map((l) => l.text)).toContain('see you');
    expect(roomView(p.id, now + 31 * 24 * 60 * 60_000)!.lines.map((l) => l.text)).not.toContain('see you');
  });

  it('shows a new member nothing from before they joined', async () => {
    const key = 'k'.repeat(42) + 'w';
    const doc = new Y.Doc();
    const creator = other('alice');
    const id = chatRoomId(key, creator.pub, false);
    docs.set(id, doc);
    creator.write(doc, id, 'text', { text: 'before you came' }, Date.now() - 60_000);
    const res = joinFromInviteText(encodeInvite({ v: 1, key, name: 'old room', creator: creator.pub, public: false, hints: [] }));
    expect(res.ok).toBe(true);
    await connectRoom(id);
    creator.write(doc, id, 'text', { text: 'welcome' }, Date.now() + 5_000);
    expect(roomView(id)!.lines.filter((l) => l.kind === 'text').map((l) => l.text)).toEqual(['welcome']);
  });
});

describe('public rooms in a module', () => {
  it('posts a signed listing in the module and joins from it', async () => {
    const moduleDoc = new Y.Doc();
    bindChatListingsDoc(moduleDoc, 'module-1');
    const q = createRoom('market talk', true)!;
    expect(listRoomHere(q.id, 'prices and trades').ok).toBe(true);
    const [l] = moduleListings();
    expect([l!.name, l!.topic]).toEqual(['market talk', 'prices and trades']);
    // It carries the poster's route, signed with the rest.
    expect(l!.hint).toEqual(MY_HINT);
    // Someone else's copy: leave and join back from the listing.
    leaveRoom(q.id);
    const res = joinListing(l!);
    expect(res.ok && res.room.id).toBe(q.id);
    expect(res.ok && res.room.hints.map((h) => h.irohNodeId)).toEqual([MY_HINT.irohNodeId]);
    // A private room cannot be listed.
    const p = createRoom('crew', false)!;
    expect(listRoomHere(p.id).ok).toBe(false);
  });

  it('refuses a listing copied into another module or edited', () => {
    const one = new Y.Doc();
    bindChatListingsDoc(one, 'module-1');
    const q = createRoom('market talk', true)!;
    listRoomHere(q.id);
    const copy = one.getMap('chatListings').get(q.id) as Record<string, unknown>;
    const two = new Y.Doc();
    bindChatListingsDoc(two, 'module-2');
    two.getMap('chatListings').set(q.id, copy);
    expect(moduleListings()).toEqual([]);
    bindChatListingsDoc(one, 'module-1');
    one.getMap('chatListings').set(q.id, { ...copy, name: 'scam room' });
    expect(moduleListings()).toEqual([]);
    // A route swapped in is not the poster's: refused too.
    one.getMap('chatListings').set(q.id, { ...copy, hint: FRIEND_HINT });
    expect(moduleListings()).toEqual([]);
    one.getMap('chatListings').set(q.id, copy);
    expect(moduleListings()).toHaveLength(1);
  });
});
