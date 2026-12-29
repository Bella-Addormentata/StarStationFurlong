/**
 * 🤝 Room holders: every computer that holds a room files its node, signed by
 * its player's key; passes name the owner's and the freshest; the list stays
 * the size a reader looks at; one switch keeps a computer off it.
 */
import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { utf8ToBytes } from '@noble/hashes/utils';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  ADDRS_REFRESH_MS,
  AFAR_YIELDS_MS,
  HELD_ROOMS_KEY,
  HOLDER_NODES_MAP,
  KEPT_ROOMS_KEY,
  LIST_COMPUTER_KEY,
  MAX_AGE_MS,
  MAX_HELD_ROOMS,
  MAX_HOLDERS,
  MAX_HOLDER_HINTS,
  MAX_PRUNE,
  OWN_COPY_WAIT_MS,
  PRUNE_AGE_MS,
  REFRESH_MS,
  bindHolderNodes,
  fileHolderNodeFromAfar,
  fileMyHolderNode,
  holderHintsHere,
  holderIsThisComputer,
  holderNodeFromWire,
  holderNodeOk,
  holderNodeSignBytes,
  holderNodesIn,
  othersKeepRoom,
  holdersHere,
  listsThisComputer,
  needsRefile,
  noteRoomHeld,
  noteRoomKept,
  readHolderHints,
  reachesOnlyItself,
  readHolders,
  resetRoomHoldersForTest,
  roomHeldBy,
  roomKeptBy,
  roomStateIn,
  sessionOnOwnNode,
  setListsThisComputer,
  setLocalHolderNode,
  signHolderNode,
  staleHolderKeys,
  subscribeHolderNodes,
  type FilingFacts,
  type HolderSigner,
} from './roomHolders';

ed.etc.sha512Sync = (...m) => sha512(ed.etc.concatBytes(...m));

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

function signer(name: string): HolderSigner {
  const seed = sha256(utf8ToBytes(`ssf-holder-test|${name}`));
  return { pub: b64url(ed.getPublicKey(seed)), sign: (bytes) => b64url(ed.sign(bytes, seed)) };
}

const ROOM = 'room-a';
const NOW = 1_800_000_000_000;
const DAY = 24 * 3600_000;
const ann = signer('ann');
const ben = signer('ben');
const cat = signer('cat');
const node = (c: string) => c.repeat(64);
/** A distinct well-formed node id per number. */
const nodeN = (i: number) => i.toString(16).padStart(64, '0');
const hint = (n: string, extra: { irohRelayUrls?: string[]; irohDirectAddrs?: string[] } = {}) => ({ irohNodeId: n, ...extra });
const entries = (...list: [HolderSigner, unknown][]): [string, unknown][] => list.map(([s, r]) => [s.pub, r]);

describe('the signed record', () => {
  it('reads back as a route for anyone who filed one: no grant is asked for', () => {
    const rec = signHolderNode(ROOM, hint(node('a'), { irohRelayUrls: ['https://relay.example'], irohDirectAddrs: ['203.0.113.5:44442'] }), NOW - 1000, ann)!;
    expect(readHolderHints(entries([ann, rec]), { roomId: ROOM, now: NOW })).toEqual([
      { irohNodeId: node('a'), irohRelayUrls: ['https://relay.example'], irohDirectAddrs: ['203.0.113.5:44442'] },
    ]);
    expect(readHolderHints([], { roomId: ROOM, now: NOW })).toEqual([]);
  });

  it('carries direct addresses only when told to (the owner’s own record)', () => {
    const routes = { irohRelayUrls: ['https://relay.example'], irohDirectAddrs: ['203.0.113.5:44442'] };
    const visitor = signHolderNode(ROOM, hint(node('a'), routes), NOW, ann, false)!;
    expect(visitor.addrs).toBeUndefined();
    expect(visitor.relays).toEqual(['https://relay.example']);
    // Signed without them: adding them back breaks the signature.
    expect(readHolderHints(entries([ann, visitor]), { roomId: ROOM, now: NOW })).toEqual([{ irohNodeId: node('a'), irohRelayUrls: ['https://relay.example'], irohDirectAddrs: undefined }]);
    expect(readHolderHints(entries([ann, { ...visitor, addrs: ['203.0.113.5:44442'] }]), { roomId: ROOM, now: NOW })).toEqual([]);
    expect(signHolderNode(ROOM, hint(node('a'), routes), NOW, ann)!.addrs).toEqual(['203.0.113.5:44442']);
  });

  it('refuses a record filed under another key, copied from another room, or altered', () => {
    const forged = signHolderNode(ROOM, hint(node('b')), NOW - 1000, ben)!;
    const elsewhere = signHolderNode('room-b', hint(node('a')), NOW - 1000, ann)!;
    const genuine = signHolderNode(ROOM, hint(node('a')), NOW - 1000, ann)!;
    const altered = { ...genuine, node: node('c') };
    for (const rec of [forged, elsewhere, altered]) {
      expect(readHolders(entries([ann, rec]), { roomId: ROOM, now: NOW })).toEqual([]);
    }
    expect(readHolders(entries([ann, genuine]), { roomId: ROOM, now: NOW })).toEqual([{ pub: ann.pub, record: genuine }]);
  });

  it('drops a record too old to be a route or stamped ahead, and junk of every shape', () => {
    const read = (rec: unknown) => readHolderHints(entries([ann, rec]), { roomId: ROOM, now: NOW });
    expect(read(signHolderNode(ROOM, hint(node('a')), NOW - MAX_AGE_MS - 1, ann))).toEqual([]);
    expect(read(signHolderNode(ROOM, hint(node('a')), NOW + 60 * 60_000, ann))).toEqual([]);
    expect(read(signHolderNode(ROOM, hint(node('a')), NOW - MAX_AGE_MS + 1000, ann))).toHaveLength(1);
    const good = signHolderNode(ROOM, hint(node('a')), NOW, ann)!;
    for (const bad of [null, 'x', { ...good, v: 2 }, { ...good, node: 'not-hex' }, { ...good, relays: ['x'.repeat(300)] },
      { ...good, addrs: Array(9).fill('1.2.3.4:5') }, { ...good, at: -1 }, { ...good, sig: '' }]) {
      expect(holderNodeFromWire(bad)).toBeNull();
    }
    expect(signHolderNode(ROOM, hint('short'), NOW, ann)).toBeNull();
    // A key no player could have filed under is not read at all.
    expect(readHolders([['', good], ['k'.repeat(65), good]], { roomId: ROOM, now: NOW, verify: () => true })).toEqual([]);
  });

  it('caps and sorts the routes it signs', () => {
    const rec = signHolderNode(ROOM, hint(node('a'), {
      irohRelayUrls: ['https://r5', 'https://r1', 'https://r1', 'https://r2', 'https://r3', 'https://r4'],
      irohDirectAddrs: Array.from({ length: 9 }, (_, i) => `10.0.0.${9 - i}:44442`),
    }), NOW, ann)!;
    expect(rec.relays).toEqual(['https://r1', 'https://r2', 'https://r3', 'https://r4']);
    expect(rec.addrs).toHaveLength(6);
    expect(holderNodeFromWire(rec)).toEqual(rec);
  });

  it('names no route that leads only to the computer itself: 127.0.0.1 is everybody’s own', () => {
    for (const own of ['127.0.0.1:44442', '127.8.9.10:1', '0.0.0.0:44442', '[::1]:44442', '[::]:44442', '[0:0:0:0:0:0:0:1]:5', '[::ffff:127.0.0.1]:44442', '[::FFFF:0.0.0.0]:1', '[::1]', '127.0.0.1']) {
      expect(reachesOnlyItself(own), own).toBe(true);
    }
    for (const other of ['192.168.1.5:44442', '10.0.0.127:44442', '203.0.113.5:44442', '1.127.0.0:1', '[2001:db8::1]:44442', '[fe80::1]:44442', '[::2]:44442', '[1::]:44442', '[::1:0]:44442',
      '[::ffff:203.0.113.5]:44442', 'localhost:44442', 'not an address', '', '[::1', '[1::2::3]:4']) {
      expect(reachesOnlyItself(other), other).toBe(false);
    }
    // A node that started with no network advertises nothing else: its owner's record names no address then.
    const offline = { irohDirectAddrs: ['127.0.0.1:44442', '[::1]:44442'] };
    const alone = signHolderNode(ROOM, hint(node('a'), offline), NOW, ann)!;
    expect(alone.addrs).toBeUndefined();
    expect(readHolderHints(entries([ann, alone]), { roomId: ROOM, now: NOW })).toEqual([{ irohNodeId: node('a'), irohRelayUrls: undefined, irohDirectAddrs: undefined }]);
    // Beside real addresses it is left out, and takes none of their six places.
    const home = { irohDirectAddrs: ['127.0.0.1:44442', '192.168.1.5:44442', '203.0.113.5:44442', '0.0.0.0:44442', '[2001:db8::5]:44442'] };
    expect(signHolderNode(ROOM, hint(node('a'), home), NOW, ann)!.addrs).toEqual(['192.168.1.5:44442', '203.0.113.5:44442', '[2001:db8::5]:44442']);
    const many = { irohDirectAddrs: ['127.0.0.1:44442', ...Array.from({ length: 6 }, (_, i) => `192.168.1.${i + 1}:44442`)] };
    expect(signHolderNode(ROOM, hint(node('a'), many), NOW, ann)!.addrs).toHaveLength(6);
    // A record that names it, from before, is still read as it was signed: the node sends nothing there.
    const before = { v: 1 as const, node: node('a'), addrs: ['127.0.0.1:44442'], at: NOW };
    const old = { ...before, sig: ann.sign(holderNodeSignBytes(ROOM, ann.pub, before)) };
    expect(readHolderHints(entries([ann, old]), { roomId: ROOM, now: NOW })).toEqual([{ irohNodeId: node('a'), irohRelayUrls: undefined, irohDirectAddrs: ['127.0.0.1:44442'] }]);
  });

  it('keeps the co-host record’s signed bytes, so an older build’s record still counts', () => {
    const rec = { v: 1 as const, node: node('a'), relays: ['https://r1'], at: NOW };
    expect(new TextDecoder().decode(holderNodeSignBytes(ROOM, 'pub-x', rec))).toBe(
      `{"k":"ssf-cohost-node:v1","roomId":"room-a","pub":"pub-x","node":"${node('a')}","relays":["https://r1"],"addrs":[],"at":${NOW}}`,
    );
    expect(HOLDER_NODES_MAP).toBe('coHostNodes');
  });
});

describe('the list a room reads', () => {
  const people = Array.from({ length: MAX_HOLDERS + 6 }, (_, i) => signer(`p${i}`));
  /** Person i filed node i, i seconds ago: p0 is the freshest. */
  const crowd = (): [string, unknown][] =>
    people.map((p, i) => [p.pub, signHolderNode(ROOM, hint(nodeN(i + 1)), NOW - i * 1000, p, false)]);

  it('puts the owner’s node first, then the most recently stamped, eight to a pass', () => {
    const owner = people[40];
    const hints = readHolderHints(crowd(), { roomId: ROOM, now: NOW, ownerPub: owner.pub });
    expect(hints).toHaveLength(MAX_HOLDER_HINTS);
    expect(hints.map((h) => h.irohNodeId)).toEqual([nodeN(41), ...Array.from({ length: 7 }, (_, i) => nodeN(i + 1))]);
  });

  it('lists the freshest sixty-four, and checks no more signatures than that', () => {
    let checks = 0;
    const counting = (pub: string, bytes: Uint8Array, sig: string): boolean => {
      checks++;
      const p = people.find((x) => x.pub === pub)!;
      return p.sign(bytes) === sig;
    };
    const all = readHolders(crowd(), { roomId: ROOM, now: NOW, verify: counting });
    expect(all).toHaveLength(MAX_HOLDERS);
    expect(checks).toBe(MAX_HOLDERS);
    expect(all[0].pub).toBe(people[0].pub);
    expect(all.some((h) => h.pub === people[MAX_HOLDERS].pub)).toBe(false);
    // The owner's stays on the list however old its stamp ranks.
    const last = people[people.length - 1];
    expect(readHolders(crowd(), { roomId: ROOM, now: NOW, ownerPub: last.pub })[0].pub).toBe(last.pub);
  });

  it('names a node once, under whoever stamped it last', () => {
    const list = readHolders(entries(
      [ann, signHolderNode(ROOM, hint(node('a')), NOW - 5000, ann)],
      [ben, signHolderNode(ROOM, hint(node('a')), NOW - 1000, ben)],
      [cat, signHolderNode(ROOM, hint(node('c')), NOW - 9000, cat)],
    ), { roomId: ROOM, now: NOW });
    expect(list.map((h) => [h.pub, h.record.node])).toEqual([[ben.pub, node('a')], [cat.pub, node('c')]]);
  });

  it('skips a record that fails its check and still fills the pass from the ones behind it', () => {
    const list = crowd();
    list[0] = [people[0].pub, { ...(list[0][1] as object), node: node('f') }];
    const hints = readHolderHints(list, { roomId: ROOM, now: NOW });
    expect(hints).toHaveLength(MAX_HOLDER_HINTS);
    expect(hints[0].irohNodeId).toBe(nodeN(2));
  });
});

describe('what a doc holds', () => {
  it('is the room’s own state only with an owner and a name on record', () => {
    const doc = new Y.Doc();
    expect(roomStateIn(doc)).toBe(false);
    doc.getMap('roomInfo').set('name', 'Lobby');
    expect(roomStateIn(doc)).toBe(false);
    doc.getMap('roomInfo').set('owner', '');
    expect(roomStateIn(doc)).toBe(false);
    doc.getMap('roomInfo').set('owner', 'player-1');
    expect(roomStateIn(doc)).toBe(true);
    // Holder records alone are not the room.
    const other = new Y.Doc();
    other.getMap(HOLDER_NODES_MAP).set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    expect(roomStateIn(other)).toBe(false);
  });
});

describe('refiling', () => {
  const at = (t: number, extra: { irohRelayUrls?: string[]; irohDirectAddrs?: string[] } = {}, n = node('a')) => signHolderNode(ROOM, hint(n, extra), t, ann)!;

  it('rewrites for a new node or relays at once, new addresses at most hourly, and refreshes weekly', () => {
    const stored = at(NOW, { irohDirectAddrs: ['1.1.1.1:1'] });
    expect(needsRefile(null, stored, NOW)).toBe(true);
    expect(needsRefile(stored, at(NOW + 1000, { irohDirectAddrs: ['1.1.1.1:1'] }), NOW + 1000)).toBe(false);
    expect(needsRefile(stored, at(NOW + 1000, { irohDirectAddrs: ['1.1.1.1:1'] }, node('b')), NOW + 1000)).toBe(true);
    expect(needsRefile(stored, at(NOW + 1000, { irohDirectAddrs: ['1.1.1.1:1'], irohRelayUrls: ['https://r'] }), NOW + 1000)).toBe(true);
    expect(needsRefile(stored, at(NOW + 1000, { irohDirectAddrs: ['2.2.2.2:2'] }), NOW + 1000)).toBe(false);
    expect(needsRefile(stored, at(NOW + ADDRS_REFRESH_MS, { irohDirectAddrs: ['2.2.2.2:2'] }), NOW + ADDRS_REFRESH_MS)).toBe(true);
    expect(needsRefile(stored, at(NOW + REFRESH_MS, { irohDirectAddrs: ['1.1.1.1:1'] }), NOW + REFRESH_MS)).toBe(true);
  });

  it('takes addresses off at once when they should no longer ride, and adds them at the hourly pace', () => {
    const withAddrs = at(NOW, { irohDirectAddrs: ['1.1.1.1:1'] });
    const without = at(NOW + 1000);
    expect(needsRefile(withAddrs, without, NOW + 1000)).toBe(true);
    expect(needsRefile(at(NOW), at(NOW + 1000, { irohDirectAddrs: ['1.1.1.1:1'] }), NOW + 1000)).toBe(false);
  });

  it('takes 127.0.0.1 out of an owner’s record from before at once, where the node has nothing else to name', () => {
    const before = { v: 1 as const, node: node('a'), addrs: ['127.0.0.1:44442'], at: NOW };
    const stored = { ...before, sig: ann.sign(holderNodeSignBytes(ROOM, ann.pub, before)) };
    expect(needsRefile(stored, at(NOW + 1000, { irohDirectAddrs: ['127.0.0.1:44442'] }), NOW + 1000)).toBe(true);
    // Where it has real addresses by now, they come at the hourly pace, as any new address does.
    const next = (t: number) => at(t, { irohDirectAddrs: ['127.0.0.1:44442', '192.168.1.5:44442'] });
    expect(next(NOW + 1000).addrs).toEqual(['192.168.1.5:44442']);
    expect(needsRefile(stored, next(NOW + 1000), NOW + 1000)).toBe(false);
    expect(needsRefile(stored, next(NOW + ADDRS_REFRESH_MS), NOW + ADDRS_REFRESH_MS)).toBe(true);
  });
});

describe('what a filer clears', () => {
  const ok = () => true;
  const rec = (who: HolderSigner, i: number, at: number) => signHolderNode(ROOM, hint(nodeN(i + 1)), at, who, false);
  const stale = (list: [string, unknown][], keep: string[] = [], verify: (p: string, b: Uint8Array, s: string) => boolean = ok) =>
    staleHolderKeys(list, { roomId: ROOM, now: NOW, keep: new Set(keep), verify });

  it('is junk and records twice the route age old, never what a slower clock still reads', () => {
    const list = entries(
      [ann, rec(ann, 0, NOW - 1000)],
      [ben, rec(ben, 1, NOW - MAX_AGE_MS - DAY)], // no longer a route, not yet cleared
      [cat, rec(cat, 2, NOW - PRUNE_AGE_MS - 1)],
    );
    list.push(['junk', { v: 9 }], ['k'.repeat(65), rec(ann, 3, NOW)]);
    expect(stale(list).sort()).toEqual([cat.pub, 'junk', 'k'.repeat(65)].sort());
  });

  it('is never the filer’s own record or the owner’s, however old or odd', () => {
    const list = entries([ann, rec(ann, 0, NOW - PRUNE_AGE_MS - DAY)], [ben, { v: 9 }], [cat, rec(cat, 2, NOW - PRUNE_AGE_MS - DAY)]);
    expect(stale(list, [ann.pub, ben.pub])).toEqual([cat.pub]);
  });

  it('is whatever lies past the freshest sixty-four, the least recent first, sixteen at a time', () => {
    const people = Array.from({ length: MAX_HOLDERS + 30 }, (_, i) => signer(`q${i}`));
    const list = people.map((p, i): [string, unknown] => [p.pub, rec(p, i, NOW - i * 1000)]);
    const me = people[0].pub;
    const cleared = stale(list, [me]);
    expect(cleared).toHaveLength(MAX_PRUNE);
    // people[0] is kept, so 63 others stay: people[1..63]. The least recent goes first.
    expect(cleared[0]).toBe(people[people.length - 1].pub);
    expect(cleared).not.toContain(people[MAX_HOLDERS - 1].pub);
    // A list of exactly sixty-four loses nobody.
    expect(stale(list.slice(0, MAX_HOLDERS), [me])).toEqual([]);
  });

  it('ranks a stamp from ahead of this clock last: it is a route for nobody yet', () => {
    const people = Array.from({ length: MAX_HOLDERS + 1 }, (_, i) => signer(`r${i}`));
    const list = people.map((p, i): [string, unknown] => [p.pub, rec(p, i, i === 5 ? NOW + DAY : NOW - i * 1000)]);
    // One too many: the one cut is the stamp from ahead, not the oldest honest one.
    expect(stale(list, [people[0].pub])).toEqual([people[5].pub]);
  });

  it('is a record whose signature is not its key’s, among the ones a reader checks', () => {
    const forged = signHolderNode(ROOM, hint(node('b')), NOW - 1000, ben)!;
    const old = { ...signHolderNode(ROOM, hint(node('c')), NOW - MAX_AGE_MS - DAY, ben)!, node: node('d') };
    const list = entries([ann, forged], [cat, old]);
    // Default verify: the real check. The old altered record is no route, so nobody checks it.
    expect(staleHolderKeys(list, { roomId: ROOM, now: NOW, keep: new Set() })).toEqual([ann.pub]);
  });
});

describe('the switch', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };

  it('is on until the player turns it off, and on again leaves nothing behind', () => {
    const s = store();
    expect(listsThisComputer(s)).toBe(true);
    setListsThisComputer(s, false);
    expect(s.m.get(LIST_COMPUTER_KEY)).toBe('0');
    expect(listsThisComputer(s)).toBe(false);
    setListsThisComputer(s, true);
    expect(s.m.has(LIST_COMPUTER_KEY)).toBe(false);
    expect(listsThisComputer(s)).toBe(true);
  });

  it('reads as on where storage is closed, and setting it there does not throw', () => {
    const closed = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('closed'); }, removeItem: () => { throw new Error('closed'); } };
    expect(listsThisComputer(closed)).toBe(true);
    expect(listsThisComputer(null)).toBe(true);
    expect(() => setListsThisComputer(closed, false)).not.toThrow();
    expect(() => setListsThisComputer(undefined, false)).not.toThrow();
  });
});

/** A Storage stand-in that counts its writes. */
const memStore = () => {
  const m = new Map<string, string>();
  const s = {
    m,
    writes: 0,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { s.writes++; m.set(k, v); },
    removeItem: (k: string) => void m.delete(k),
  };
  return s;
};
const closedStore = { getItem: (): string | null => { throw new Error('closed'); }, setItem: () => { throw new Error('closed'); }, removeItem: () => { throw new Error('closed'); } };

describe('what this install has loaded (its own note)', () => {
  beforeEach(() => resetRoomHoldersForTest());
  afterEach(() => resetRoomHoldersForTest());
  /** A later page of the same install: the page's memory is gone, storage is not. */
  const nextPage = () => resetRoomHoldersForTest();

  it('reads back the node that held a room, on a later page too, and nothing for a room never loaded', () => {
    const s = memStore();
    expect(roomHeldBy(s, ROOM)).toBeNull();
    noteRoomHeld(s, ROOM, node('a'));
    expect(roomHeldBy(s, ROOM)).toBe(node('a'));
    expect(roomHeldBy(s, 'room-b')).toBeNull();
    nextPage();
    expect(roomHeldBy(s, ROOM)).toBe(node('a'));
    expect(JSON.parse(s.m.get(HELD_ROOMS_KEY)!)).toEqual([[ROOM, node('a')]]);
  });

  it('writes once per room and node: a second note of the same pair touches nothing', () => {
    const s = memStore();
    noteRoomHeld(s, ROOM, node('a'));
    noteRoomHeld(s, ROOM, node('a'));
    expect(s.writes).toBe(1);
    nextPage(); // the page forgot; storage says so already
    noteRoomHeld(s, ROOM, node('a'));
    expect(s.writes).toBe(1);
  });

  it('keeps one node per room, the latest, and the most recently noted room last', () => {
    const s = memStore();
    noteRoomHeld(s, ROOM, node('a'));
    noteRoomHeld(s, 'room-b', node('a'));
    noteRoomHeld(s, ROOM, node('b')); // this computer's node changed
    expect(roomHeldBy(s, ROOM)).toBe(node('b'));
    expect(JSON.parse(s.m.get(HELD_ROOMS_KEY)!)).toEqual([['room-b', node('a')], [ROOM, node('b')]]);
  });

  it('keeps the most recent 256 rooms and lets the oldest go', () => {
    const s = memStore();
    for (let i = 0; i < MAX_HELD_ROOMS + 4; i++) noteRoomHeld(s, `room-${i}`, node('a'));
    expect(JSON.parse(s.m.get(HELD_ROOMS_KEY)!)).toHaveLength(MAX_HELD_ROOMS);
    // The page's own memory is bounded the same way.
    expect(roomHeldBy(null, 'room-3')).toBeNull();
    expect(roomHeldBy(null, 'room-4')).toBe(node('a'));
    nextPage();
    expect(roomHeldBy(s, 'room-3')).toBeNull();
    expect(roomHeldBy(s, 'room-4')).toBe(node('a'));
    expect(roomHeldBy(s, `room-${MAX_HELD_ROOMS + 3}`)).toBe(node('a'));
  });

  it('reads junk in storage as no note, and keeps the well-formed pairs among it', () => {
    const s = memStore();
    for (const junk of ['not json', '{}', '"x"', '7', 'null', '[[1,2]]', `[["${ROOM}","not-a-node"]]`, `[["${ROOM}"]]`, `[["","${node('a')}"]]`,
      `[["${'r'.repeat(129)}","${node('a')}"]]`, `[["${ROOM}","${node('a')}","more"]]`]) {
      s.m.set(HELD_ROOMS_KEY, junk);
      expect(roomHeldBy(s, ROOM)).toBeNull();
      expect(roomHeldBy(s, 'r'.repeat(129))).toBeNull();
    }
    s.m.set(HELD_ROOMS_KEY, JSON.stringify([null, ['room-b', node('b')], 'x', [ROOM, node('a')]]));
    expect(roomHeldBy(s, ROOM)).toBe(node('a'));
    // A note written over junk keeps what was well-formed.
    noteRoomHeld(s, 'room-c', node('c'));
    expect(JSON.parse(s.m.get(HELD_ROOMS_KEY)!)).toEqual([['room-b', node('b')], [ROOM, node('a')], ['room-c', node('c')]]);
  });

  it('notes nothing for a room id or a node id that is not one', () => {
    const s = memStore();
    noteRoomHeld(s, '', node('a'));
    noteRoomHeld(s, 'r'.repeat(129), node('a'));
    noteRoomHeld(s, ROOM, 'not-a-node');
    expect(s.writes).toBe(0);
    expect(roomHeldBy(s, ROOM)).toBeNull();
  });

  it('lasts the page where storage is closed or absent, and does not throw there', () => {
    expect(() => noteRoomHeld(closedStore, ROOM, node('a'))).not.toThrow();
    expect(roomHeldBy(closedStore, ROOM)).toBe(node('a'));
    expect(() => noteRoomHeld(null, 'room-b', node('b'))).not.toThrow();
    expect(roomHeldBy(undefined, 'room-b')).toBe(node('b'));
    nextPage();
    expect(roomHeldBy(closedStore, ROOM)).toBeNull();
    expect(roomHeldBy(null, 'room-b')).toBeNull();
  });
});

describe('the bound store', () => {
  let doc: Y.Doc;
  const holder: FilingFacts = { listed: true, holds: true, owner: false };
  const records = () => doc.getMap(HOLDER_NODES_MAP);
  beforeEach(() => {
    resetRoomHoldersForTest();
    doc = new Y.Doc();
    bindHolderNodes(doc);
  });
  afterEach(() => resetRoomHoldersForTest());

  it('files nothing until the room’s state has reached this game', () => {
    expect(fileMyHolderNode(ROOM, { ...holder, holds: false }, hint(node('a')), NOW, ann)).toBe('kept');
    expect(records().size).toBe(0);
    expect(fileMyHolderNode(ROOM, holder, null, NOW, ann)).toBe('kept');
    expect(records().size).toBe(0);
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('filed');
    expect(holderHintsHere(ROOM, undefined, NOW)).toEqual([{ irohNodeId: node('a'), irohRelayUrls: undefined, irohDirectAddrs: undefined }]);
  });

  it('files a holder’s node once, keeps it while nothing moved, and refiles a new node at once', () => {
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('filed');
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 5000, ann)).toBe('kept');
    // Records are signed for their room: none count for another.
    expect(holdersHere('room-b', undefined, NOW)).toEqual([]);
    expect(fileMyHolderNode(ROOM, holder, hint(node('b')), NOW + 6000, ann)).toBe('filed');
    expect(holdersHere(ROOM, undefined, NOW + 6000).map((h) => h.record.node)).toEqual([node('b')]);
  });

  it('leaves a visitor’s direct addresses out, and carries the owner’s', () => {
    const routes = { irohRelayUrls: ['https://relay.example'], irohDirectAddrs: ['203.0.113.5:44442'] };
    fileMyHolderNode(ROOM, holder, hint(node('a'), routes), NOW, ann);
    fileMyHolderNode(ROOM, { ...holder, owner: true, ownerPub: ben.pub }, hint(node('b'), routes), NOW, ben);
    const stored = (who: HolderSigner) => holderNodeFromWire(records().get(who.pub))!;
    expect(stored(ann).addrs).toBeUndefined();
    expect(stored(ann).relays).toEqual(['https://relay.example']);
    expect(stored(ben).addrs).toEqual(['203.0.113.5:44442']);
    // The owner's leads the pass.
    expect(holderHintsHere(ROOM, ben.pub, NOW).map((h) => h.irohNodeId)).toEqual([node('b'), node('a')]);
  });

  it('refiles over a record someone else wrote under the holder’s key', () => {
    records().set(ann.pub, signHolderNode(ROOM, hint(node('e')), NOW, ben));
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('filed');
    expect(holdersHere(ROOM, undefined, NOW).map((h) => h.record.node)).toEqual([node('a')]);
  });

  it('takes the record down when the player switches listing off, and files afresh when on again', () => {
    fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann);
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW, ann)).toBe('removed');
    expect(records().has(ann.pub)).toBe(false);
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW, ann)).toBe('kept');
    // Off, a game that does not hold the room yet still takes an old record down.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    expect(fileMyHolderNode(ROOM, { listed: false, holds: false, owner: false }, null, NOW, ann)).toBe('removed');
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 1000, ann)).toBe('filed');
  });

  it('takes down every record that names this computer when listing is switched off, whoever filed it', () => {
    // Ann played here and filed; then Ben's identity was restored on this computer.
    fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann);
    records().set(cat.pub, signHolderNode(ROOM, hint(node('c')), NOW, cat));
    records().set('junk', { v: 1, node: 'not a node' });
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW + 1000, ben)).toBe('removed');
    // Ann's record of this computer is gone; another computer's and junk are not this switch's to clear.
    expect(records().has(ann.pub)).toBe(false);
    expect(records().has(cat.pub)).toBe(true);
    expect(records().has('junk')).toBe(true);
    expect(holdersHere(ROOM, undefined, NOW + 1000).map((h) => h.record.node)).toEqual([node('c')]);
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW + 2000, ben)).toBe('kept');
    // Ben's own and Ann's go together, in one change (Ben's filing cleared the junk).
    fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 3000, ben);
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW + 3000, ann));
    let changes = 0;
    const stop = subscribeHolderNodes(() => changes++);
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW + 4000, ben)).toBe('removed');
    stop();
    expect(changes).toBe(1);
    expect([...records().keys()]).toEqual([cat.pub]);
  });

  it('knows this computer by its node as last read when a game with listing off has no route to hand', () => {
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    const off: FilingFacts = { listed: false, holds: false, owner: false };
    // The node is not known yet: nothing says which record is this computer's.
    expect(fileMyHolderNode(ROOM, off, null, NOW, ben)).toBe('kept');
    expect(records().has(ann.pub)).toBe(true);
    setLocalHolderNode(node('b'));
    expect(fileMyHolderNode(ROOM, off, null, NOW, ben)).toBe('kept');
    expect(records().has(ann.pub)).toBe(true);
    setLocalHolderNode(node('a'));
    expect(fileMyHolderNode(ROOM, off, null, NOW, ben)).toBe('removed');
    expect(records().size).toBe(0);
  });

  it('leaves the record of another computer the same identity plays on, and takes down its own', () => {
    // Ann plays on computer A, listed there, and with the same identity
    // restored on this one, where listing is off.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    const off: FilingFacts = { ...holder, listed: false };
    expect(fileMyHolderNode(ROOM, off, hint(node('b')), NOW + 1000, ann)).toBe('kept');
    expect(holdersHere(ROOM, undefined, NOW + 1000).map((h) => h.record.node)).toEqual([node('a')]);
    // A record of this computer under the same key, filed before the switch went off, comes down.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('b')), NOW + 2000, ann));
    expect(fileMyHolderNode(ROOM, off, hint(node('b')), NOW + 3000, ann)).toBe('removed');
    expect(records().size).toBe(0);
  });

  it('calls a holder this computer by the node its record names, not by the key that filed it', () => {
    // Ann plays on computer A and, with the same identity, on this one.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    records().set(ben.pub, signHolderNode(ROOM, hint(node('c')), NOW, ben));
    const here = () => holdersHere(ROOM, undefined, NOW + 1000).filter(holderIsThisComputer).map((h) => h.pub);
    // No node read here: no record is this computer's, Ann's own included.
    expect(here()).toEqual([]);
    // This computer's node is b: the record under Ann's key is computer A's.
    setLocalHolderNode(node('b'));
    expect(here()).toEqual([]);
    // This computer's node is a: the record is its own.
    setLocalHolderNode(node('a'));
    expect(here()).toEqual([ann.pub]);
    // A record of this computer filed under another key (a second player on it) is this computer too.
    setLocalHolderNode(node('c'));
    expect(here()).toEqual([ben.pub]);
  });

  it('takes no record down while nothing says which node is this computer’s, and knows it by its own note of the room', () => {
    const s = memStore();
    const off: FilingFacts = { listed: false, holds: false, owner: false };
    // What stands under the player's key and is no record at all goes, with
    // nothing known of this computer.
    records().set(ann.pub, { v: 1, node: 'not a node' });
    expect(fileMyHolderNode(ROOM, off, null, NOW, ann, s)).toBe('removed');
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    // No node read and no note of the room: the record may be another computer's.
    expect(fileMyHolderNode(ROOM, off, null, NOW, ann, s)).toBe('kept');
    expect(records().has(ann.pub)).toBe(true);
    // This install loaded the room on node a at an earlier visit: the record is its own.
    noteRoomHeld(s, ROOM, node('a'));
    expect(fileMyHolderNode(ROOM, off, null, NOW, ann, s)).toBe('removed');
    expect(records().size).toBe(0);
    // A computer whose node was replaced since: the note still names the old
    // one at this visit, so the old record goes with the switch off, and the
    // note moves on to the new node.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW, ann));
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('b')), NOW + 1000, ann, s)).toBe('removed');
    expect(roomHeldBy(s, ROOM)).toBe(node('b'));
  });

  it('does not file again in a visit where a full list cleared its record, and does in the next', () => {
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('filed');
    records().delete(ann.pub); // another filer's clearing arrived
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 1000, ann)).toBe('kept');
    expect(records().has(ann.pub)).toBe(false);
    bindHolderNodes(doc); // the next visit
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 2000, ann)).toBe('filed');
  });

  it('does not file again either when the cleared record was one it found standing from an earlier visit', () => {
    // An earlier visit filed it, and it is still fresh: this visit keeps it as it is.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW - 1000, ann, false));
    bindHolderNodes(doc); // this visit
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('kept');
    expect(records().has(ann.pub)).toBe(true);
    records().delete(ann.pub); // a full list's clearing arrived
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 1000, ann)).toBe('kept');
    expect(records().has(ann.pub)).toBe(false);
    bindHolderNodes(doc); // the next visit
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 2000, ann)).toBe('filed');
  });

  it('files over a record standing under its key that is not its own, and still files once per visit', () => {
    // Somebody else wrote under the holder's key: not a record of theirs to keep.
    records().set(ann.pub, signHolderNode(ROOM, hint(node('a')), NOW - 1000, ben, false));
    bindHolderNodes(doc);
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann)).toBe('filed');
    records().delete(ann.pub);
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 1000, ann)).toBe('kept');
  });

  it('notes on its own computer that it holds the room, listed or not, and only once it does', () => {
    const s = memStore();
    expect(fileMyHolderNode(ROOM, { ...holder, holds: false }, hint(node('a')), NOW, ann, s)).toBe('kept');
    expect(fileMyHolderNode(ROOM, holder, null, NOW, ann, s)).toBe('kept');
    expect(roomHeldBy(s, ROOM)).toBeNull();
    expect(s.writes).toBe(0);
    // Listing off: nothing goes in the room, the note is made all the same.
    expect(fileMyHolderNode(ROOM, { ...holder, listed: false }, hint(node('a')), NOW, ann, s)).toBe('kept');
    expect(records().size).toBe(0);
    expect(roomHeldBy(s, ROOM)).toBe(node('a'));
    // Listed: the record is filed, and the note is not written twice.
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann, s)).toBe('filed');
    expect(fileMyHolderNode(ROOM, holder, hint(node('a')), NOW + 1000, ann, s)).toBe('kept');
    expect(s.writes).toBe(1);
    // The note names nobody and no key: room and node only.
    expect(s.m.get(HELD_ROOMS_KEY)).toBe(JSON.stringify([[ROOM, node('a')]]));
  });

  describe('a holder reopening a room with only their own computer online', () => {
    /** The room as this computer's node hands it back: state, and `who`'s records. */
    const roomWith = (...who: [HolderSigner, string][]): Y.Doc => {
      const d = new Y.Doc();
      d.getMap('roomInfo').set('owner', 'player-1');
      d.getMap('roomInfo').set('name', 'Lobby');
      d.getMap('players').set('player-1', { keyB64: cat.pub }); // cat owns it; cat is away
      for (const [s, n] of who) d.getMap(HOLDER_NODES_MAP).set(s.pub, signHolderNode(ROOM, hint(n), NOW - 1000, s, false));
      return d;
    };
    /** One visit: bind, and file as the game does once the room has arrived. */
    const visit = (d: Y.Doc, facts: FilingFacts, s: ReturnType<typeof memStore>, at = NOW) => {
      bindHolderNodes(d);
      return fileMyHolderNode(ROOM, facts, hint(node('a')), at, ann, s);
    };
    /** A later start of the game: the page is new, storage and this computer's node are not. */
    const restart = () => {
      resetRoomHoldersForTest();
      setLocalHolderNode(node('a'));
    };

    it('gets in after switching listing off took their record down', () => {
      const s = memStore();
      setLocalHolderNode(node('a'));
      const first = roomWith([cat, node('c')]);
      expect(visit(first, holder, s)).toBe('filed');
      expect(visit(first, { ...holder, listed: false }, s)).toBe('removed');
      restart();
      // Their node's copy: the room, the owner's record, none of theirs.
      const alone = roomWith([cat, node('c')]);
      expect(alone.getMap(HOLDER_NODES_MAP).has(ann.pub)).toBe(false);
      expect(holderNodeOk(node('a'), alone, ROOM, NOW + DAY, ann.pub, s)).toBe(true);
      // And stays off the list: the visit that follows files nothing.
      expect(visit(alone, { ...holder, listed: false }, s, NOW + DAY)).toBe('kept');
      expect(alone.getMap(HOLDER_NODES_MAP).has(ann.pub)).toBe(false);
    });

    it('gets in after a full list cleared their record, and is listed again by that visit', () => {
      const s = memStore();
      setLocalHolderNode(node('a'));
      const first = roomWith([cat, node('c')]);
      expect(visit(first, holder, s)).toBe('filed');
      first.getMap(HOLDER_NODES_MAP).delete(ann.pub); // cleared by another filer
      restart();
      const alone = roomWith([cat, node('c')]);
      expect(holderNodeOk(node('a'), alone, ROOM, NOW + DAY, ann.pub, s)).toBe(true);
      expect(visit(alone, holder, s, NOW + DAY)).toBe('filed');
    });

    it('gets in with listing off from the first visit on: no record of theirs ever stood', () => {
      const s = memStore();
      setLocalHolderNode(node('a'));
      expect(visit(roomWith([cat, node('c')]), { ...holder, listed: false }, s)).toBe('kept');
      restart();
      expect(holderNodeOk(node('a'), roomWith(), ROOM, NOW + DAY, ann.pub, s)).toBe(true);
    });

    it('does not for a first visit, an empty copy, another room, another node, or a computer whose node changed', () => {
      const s = memStore();
      setLocalHolderNode(node('a'));
      const room = roomWith([cat, node('c')]);
      // A first visit: nothing noted yet, and no record of theirs to show.
      expect(holderNodeOk(node('a'), room, ROOM, NOW, ann.pub, s)).toBe(false);
      expect(visit(room, { ...holder, listed: false }, s)).toBe('kept');
      restart();
      // A node that only registered the room brings nothing, noted or not.
      expect(holderNodeOk(node('a'), new Y.Doc(), ROOM, NOW, ann.pub, s)).toBe(false);
      // The note is for that room alone.
      expect(holderNodeOk(node('a'), room, 'room-b', NOW, ann.pub, s)).toBe(false);
      // Only this computer's node, never one that merely matches a note.
      expect(holderNodeOk(node('b'), room, ROOM, NOW, ann.pub, s)).toBe(false);
      setLocalHolderNode(node('b')); // a new node on this computer never held the room
      expect(holderNodeOk(node('b'), room, ROOM, NOW, ann.pub, s)).toBe(false);
      expect(holderNodeOk(node('a'), room, ROOM, NOW, ann.pub, s)).toBe(false);
      setLocalHolderNode(null);
      expect(holderNodeOk(node('a'), room, ROOM, NOW, ann.pub, s)).toBe(false);
    });
  });

  it('clears stale records as it files, never the owner’s', () => {
    records().set('junk', { v: 9 });
    records().set(cat.pub, signHolderNode(ROOM, hint(node('c')), NOW - PRUNE_AGE_MS - DAY, cat));
    records().set(ben.pub, signHolderNode(ROOM, hint(node('b')), NOW - PRUNE_AGE_MS - DAY, ben));
    expect(fileMyHolderNode(ROOM, { ...holder, ownerPub: ben.pub }, hint(node('a')), NOW, ann)).toBe('filed');
    expect([...records().keys()].sort()).toEqual([ann.pub, ben.pub].sort());
    // Nothing moved: a later look files nothing and so clears nothing.
    records().set('junk', { v: 9 });
    expect(fileMyHolderNode(ROOM, { ...holder, ownerPub: ben.pub }, hint(node('a')), NOW + 1000, ann)).toBe('kept');
    expect(records().has('junk')).toBe(true);
  });

  it('never lends a genuine record’s cached verdict to an altered copy', () => {
    fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann);
    expect(holdersHere(ROOM, undefined, NOW)).toHaveLength(1);
    const m = records();
    m.set(ann.pub, { ...(m.get(ann.pub) as object), node: node('f') });
    expect(holdersHere(ROOM, undefined, NOW)).toEqual([]);
  });

  it('tells its listeners when the records change, and nothing after the doc is gone', () => {
    let calls = 0;
    const stop = subscribeHolderNodes(() => { calls++; });
    fileMyHolderNode(ROOM, holder, hint(node('a')), NOW, ann);
    expect(calls).toBe(1);
    stop();
    fileMyHolderNode(ROOM, holder, hint(node('b')), NOW + 1000, ann);
    expect(calls).toBe(1);
    doc.destroy();
    expect(fileMyHolderNode(ROOM, holder, hint(node('c')), NOW + 2000, ann)).toBe('kept');
    expect(holdersHere(ROOM, undefined, NOW)).toEqual([]);
  });
});

describe('🚏 a room that came to this computer in the background alone', () => {
  const OWN = 'https://127.0.0.1:4443';
  beforeEach(() => {
    resetRoomHoldersForTest();
    setLocalHolderNode(node('a'));
  });
  afterEach(() => resetRoomHoldersForTest());
  /** The ferry's room, cat's, who is away: the doc of one session. */
  const ferry = (...who: [HolderSigner, string][]): Y.Doc => {
    const d = new Y.Doc();
    d.getMap('roomInfo').set('owner', 'player-1');
    d.getMap('roomInfo').set('name', 'THE SHUTTLE');
    d.getMap('players').set('player-1', { keyB64: cat.pub });
    for (const [s, n] of who) d.getMap(HOLDER_NODES_MAP).set(s.pub, signHolderNode(ROOM, hint(n), NOW - 1000, s, false));
    return d;
  };
  /** Does ann's game take what `n` has of the room for the room's own, `after` it began to ask? */
  const takes = (n: string, d: Y.Doc, s: ReturnType<typeof memStore>, after = 0, me = ann.pub) => holderNodeOk(n, d, ROOM, NOW + after, me, s);

  it('goes by its own copy once nobody else has answered for a moment, in each session anew', () => {
    const s = memStore();
    // Never here before: its own copy counts for nothing, however long it asks.
    const first = ferry([cat, node('c')]);
    expect(takes(node('a'), first, s)).toBe(false);
    expect(takes(node('a'), first, s, 60_000)).toBe(false);
    // Cat's computer answered that session, so this computer's node has the room now.
    noteRoomKept(first, ROOM, OWN, s);
    expect(roomKeptBy(s, ROOM)).toBe(node('a'));
    expect(roomHeldBy(s, ROOM)).toBeNull();
    expect(JSON.parse(s.m.get(KEPT_ROOMS_KEY)!)).toEqual([[ROOM, node('a')]]);
    for (let session = 0; session < 2; session++) {
      const d = ferry([cat, node('c')]);
      const at = session * 1_000_000;
      expect(takes(node('a'), d, s, at)).toBe(false);
      expect(takes(node('a'), d, s, at + OWN_COPY_WAIT_MS - 1)).toBe(false);
      // Whoever else has the room is believed at once, before and after.
      expect(takes(node('c'), d, s, at)).toBe(true);
      expect(takes(node('a'), d, s, at + OWN_COPY_WAIT_MS)).toBe(true);
    }
    // The next start of the game knows it too.
    resetRoomHoldersForTest();
    setLocalHolderNode(node('a'));
    const later = ferry();
    expect(takes(node('a'), later, s, DAY)).toBe(false);
    expect(takes(node('a'), later, s, DAY + OWN_COPY_WAIT_MS)).toBe(true);
  });

  it('waits though its own record is on the list, which makes the copy no newer', () => {
    const s = memStore();
    const d = ferry([ann, node('a')]);
    noteRoomKept(d, ROOM, OWN, s);
    expect(takes(node('a'), d, s)).toBe(false);
    expect(takes(node('a'), d, s, OWN_COPY_WAIT_MS)).toBe(true);
    // For everybody else that record is as good as any.
    expect(holderNodesIn(d, ROOM, NOW).has(node('a'))).toBe(true);
  });

  it('does not make a player wait who has been inside, or whose room it is', () => {
    const s = memStore();
    const d = ferry([cat, node('c')]);
    noteRoomKept(d, ROOM, OWN, s);
    expect(takes(node('a'), ferry(), s, 0, cat.pub)).toBe(true);
    noteRoomHeld(s, ROOM, node('a'));
    expect(takes(node('a'), ferry(), s)).toBe(true);
  });

  it('tells whether others keep the room, whose copy may be a newer one', () => {
    expect(othersKeepRoom(ferry([cat, node('c')]), ROOM, NOW)).toBe(true);
    expect(othersKeepRoom(ferry([ann, node('a')], [cat, node('c')]), ROOM, NOW)).toBe(true);
    // This computer alone, nobody, or somebody who was last there long ago.
    expect(othersKeepRoom(ferry([ann, node('a')]), ROOM, NOW)).toBe(false);
    expect(othersKeepRoom(ferry(), ROOM, NOW)).toBe(false);
    expect(othersKeepRoom(ferry([cat, node('c')]), ROOM, NOW + 31 * DAY)).toBe(false);
  });

  it('notes nothing of an empty room, or where another computer’s node has it', () => {
    const s = memStore();
    noteRoomKept(new Y.Doc(), ROOM, OWN, s);
    noteRoomKept(ferry(), ROOM, 'https://192.168.1.20:4443', s);
    noteRoomKept(ferry(), ROOM, undefined, s);
    setLocalHolderNode(null);
    noteRoomKept(ferry(), ROOM, OWN, s);
    expect(s.writes).toBe(0);
    expect(roomKeptBy(s, ROOM)).toBeNull();
    // Nor does the note hold for a node that took the old one's place.
    setLocalHolderNode(node('a'));
    noteRoomKept(ferry(), ROOM, OWN, s);
    setLocalHolderNode(node('b'));
    const d = ferry();
    expect(takes(node('b'), d, s)).toBe(false);
    expect(takes(node('b'), d, s, OWN_COPY_WAIT_MS)).toBe(false);
  });

  it('is noted by each session that waits for a room’s state, as soon as that is there', () => {
    for (const file of ['roomSession', 'farDoorWrite', 'departuresWrite']) {
      const src = readFileSync(fileURLToPath(new URL(`./${file}.ts`, import.meta.url)), 'utf8');
      const waits = src.indexOf('if (!(await roomStateArrived(s, ');
      expect(waits, file).toBeGreaterThan(0);
      expect(src.indexOf('noteRoomKept(s.doc, boot.roomId, boot.wtUrl);', waits), file).toBeGreaterThan(waits);
    }
  });

  describe('that it keeps up with', () => {
    const file = (d: Y.Doc, s: ReturnType<typeof memStore>, over: { listed?: boolean; node?: string | null; at?: number; by?: HolderSigner } = {}) =>
      fileHolderNodeFromAfar(d, ROOM, { listed: over.listed ?? true }, over.node === null ? null : hint(over.node ?? node('a'), { irohDirectAddrs: ['203.0.113.5:44442'] }), over.at ?? NOW, over.by ?? ann, s);
    const listed = (d: Y.Doc, by = ann) => holderNodeFromWire(d.getMap(HOLDER_NODES_MAP).get(by.pub));

    it('lists it as a holder others can go by, once, and without its addresses', () => {
      const s = memStore();
      const d = ferry([cat, node('c')]);
      expect(file(d, s)).toBe('filed');
      expect(holderNodesIn(d, ROOM, NOW)).toEqual(new Set([node('c'), node('a')]));
      expect(listed(d)!.addrs).toBeUndefined();
      // Another player's game, which has never met ann, believes it.
      expect(holderNodeOk(node('a'), d, ROOM, NOW, ben.pub, memStore())).toBe(true);
      expect(file(d, s, { at: NOW + 3 * 60_000 })).toBe('kept');
      // The owner's own computer has its addresses there, as when they are inside.
      expect(file(d, s, { by: cat, node: node('d'), at: NOW + AFAR_YIELDS_MS })).toBe('filed');
      expect(listed(d, cat)).toMatchObject({ node: node('d'), addrs: ['203.0.113.5:44442'] });
    });

    it('does so only where few others are listed, and for a session of its own node with the room in it', () => {
      const s = memStore();
      const others = Array.from({ length: MAX_HOLDER_HINTS }, (_, i): [HolderSigner, string] => [signer(`rider ${i}`), nodeN(i + 1)]);
      expect(file(ferry(...others), s)).toBe('kept');
      expect(file(ferry(...others.slice(1)), s)).toBe('filed');
      resetRoomHoldersForTest();
      expect(file(ferry(), s, { node: null })).toBe('kept');
      expect(file(new Y.Doc(), s)).toBe('kept');
    });

    it('takes the record down with the switch off, also one of the node this computer had before', () => {
      const s = memStore();
      const d = ferry([cat, node('c')]);
      noteRoomKept(d, ROOM, OWN, s);
      expect(file(d, s)).toBe('filed');
      setLocalHolderNode(node('b'));
      expect(file(d, s, { listed: false, node: node('b') })).toBe('removed');
      expect(holderNodesIn(d, ROOM, NOW)).toEqual(new Set([node('c')]));
      expect(file(d, s, { listed: false, node: node('b') })).toBe('kept');
      // On again, it is listed again.
      expect(file(d, s, { node: node('b') })).toBe('filed');
    });

    it('leaves the record of another computer of the same player’s for a day', () => {
      const s = memStore();
      const d = ferry([ann, node('b')]);
      expect(file(d, s)).toBe('kept');
      expect(listed(d)!.node).toBe(node('b'));
      expect(file(d, s, { at: NOW + AFAR_YIELDS_MS })).toBe('filed');
      expect(listed(d)!.node).toBe(node('a'));
    });

    it('does not file again once a full list cleared it, as long as the page stays', () => {
      const s = memStore();
      const d = ferry([cat, node('c')]);
      expect(file(d, s)).toBe('filed');
      d.getMap(HOLDER_NODES_MAP).delete(ann.pub);
      expect(file(d, s)).toBe('kept');
      expect(listed(d)).toBeNull();
      resetRoomHoldersForTest();
      expect(file(d, s)).toBe('filed');
    });
  });
});

describe('the node a session runs through', () => {
  it('is this computer’s own for a loopback address, and nobody’s for anything else', () => {
    for (const own of ['https://127.0.0.1:4443', 'https://127.0.0.1:4444/', 'https://localhost:4443', 'https://[::1]:4443', 'https://127.8.9.1:4443', 'https://127.1:4443']) {
      expect(sessionOnOwnNode(own), own).toBe(true);
    }
    for (const other of ['https://192.168.1.20:4443', 'https://203.0.113.9:4443', 'https://example.org:4443', 'https://[2001:db8::1]:4443', 'https://1270.0.0.1:4443', 'not a url', '', undefined, null]) {
      expect(sessionOnOwnNode(other), String(other)).toBe(false);
    }
    // A name is not an address, whatever it begins with: it can lead to another computer.
    for (const other of ['https://127.example.org:4443', 'https://127.0.0.1.nip.io:4443', 'https://127.0.0.1.example:4443', 'https://localhost.example.org:4443', 'https://127.0.0.1x:4443']) {
      expect(sessionOnOwnNode(other), String(other)).toBe(false);
    }
  });

  it('main.ts marks "your computer" in the ROOM HOLDERS list by the node, never by the player’s key', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    const at = main.indexOf('function renderRoomHoldersSection(): void {');
    expect(at).toBeGreaterThan(0);
    const body = main.slice(at, main.indexOf('\n}\n', at));
    expect(body).toMatch(/const mine = holders\.some\(holderIsThisComputer\);/);
    expect(body).toMatch(/\$\{holderIsThisComputer\(h\) \? ' <span[^>]*>\(your computer\)<\/span>' : ""\}/);
    expect(body).toMatch(/!shown\.some\(holderIsThisComputer\)/);
    expect(body).not.toMatch(/getIdentityPub\(|=== myPub/);
  });

  it('main.ts files this computer’s node only for a session that runs through it', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    const at = main.indexOf('function refileHolderNode(): void {');
    expect(at).toBeGreaterThan(0);
    const body = main.slice(at, main.indexOf('\n}\n', at));
    expect(body).toMatch(/const hint =\s+localFingerprint && sessionOnOwnNode\(activeBootstrap\?\.wtUrl\) \? getLocalNodeHint\(localFingerprint\) : null;/);
    // The one hint the filing is given: nothing else hands it the node.
    expect(body.match(/getLocalNodeHint\(/g)).toHaveLength(1);
    expect(body).toMatch(/hint \? routeHint\(hint\) : null,/);
    // 🚏 Nor in a ferry's room, which it has open from the station.
    const afar = main.indexOf('function listAtFerry({ doc, roomId, onOwnNode }: RoomSession): void {');
    expect(afar).toBeGreaterThan(0);
    const there = main.slice(afar, main.indexOf('\n}\n', afar));
    expect(there).toMatch(/const hint = localFingerprint && onOwnNode \? getLocalNodeHint\(localFingerprint\) : null;/);
    expect(there.match(/getLocalNodeHint\(/g)).toHaveLength(1);
    expect(there).toMatch(/\{ listed: listsMyComputer\(\) \}, hint \? routeHint\(hint\) : null\)/);
  });
});
