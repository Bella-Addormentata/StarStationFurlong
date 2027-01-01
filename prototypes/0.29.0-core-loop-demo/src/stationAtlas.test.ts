/**
 * 🗺️ stationAtlas — gossip-stamp bounds and eviction tiering (#144)
 *
 * The shared `atlas` map crosses the peer trust boundary, and what it carries
 * feeds a CAPPED local store. These cases drive the real ingest path
 * (bindStationAtlasDoc -> pullSharedAtlas) with entries a hostile peer could
 * write, rather than calling internals.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  atlasComponent, atlasLayout, atlasPoses, berthsIn, bindStationAtlasDoc, compareAtlasRecency, harvestIntoAtlas, joinedDoorsOf, moduleOnDoor, moduleOverlapAt, notePowerInAtlas,
  modulesOverlap, pushAtlasToDoc, readAtlas, roomIdFromSeed, seedAtlasDefaults, withSharedAtlasOf,
} from './stationAtlas';
import type { AtlasDoor, BundledAtlasEntry } from './stationAtlas';
import type { HullPanel } from './hullPanel';
import type { HullTank } from './hullTank';
import type { HoseOn, HoseWord } from './hoseLine';
import type { BuildNews } from './moduleBuildNews';
import { PLAYERS_TOLD_EVERY_MS, type AirNews } from './air';

/** vitest runs in node here, so the atlas's localStorage needs a shim. */
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const HOUR = 60 * 60 * 1000;

let doc: Y.Doc;

beforeEach(() => {
  store.clear();
  doc = new Y.Doc();
});

function bind(roomId = 'module-self'): void {
  bindStationAtlasDoc(doc, { roomId, isPassagePublic: () => false });
}

/** A shared-atlas entry as a peer would write it. */
function shared(roomId: string, updatedAt: number) {
  return {
    roomId,
    name: roomId.toUpperCase(),
    doors: { n: { targetRoomId: `${roomId}-nbr`, targetSeed: '' } },
    updatedAt,
  };
}

describe('door-set bound at ingest', () => {
  it('keeps at most 64 doors of a peer entry — the cap doorsDoc reads a room back with', () => {
    const doors: Record<string, { targetRoomId: string; targetSeed: string }> = {};
    for (let i = 0; i < 100; i++) doors[`d:${i}`] = { targetRoomId: `nbr-${i}`, targetSeed: '' };
    doc.getMap('atlas').set('module-fat', {
      roomId: 'module-fat', name: 'FAT', doors, updatedAt: Date.now() - 60_000,
    });
    bind();
    const entry = readAtlas()['module-fat'];
    expect(entry).toBeDefined();
    expect(Object.keys(entry.doors).length).toBe(64);
    // …and the unchanged-entry guard compares against the NORMALIZED count, so
    // a second notification of the same value is a no-op, not a rewrite.
    const before = store.get('ssf-station-atlas');
    doc.getMap('atlas').set('module-other', shared('module-other', Date.now() - 60_000));
    const after = JSON.parse(store.get('ssf-station-atlas')!) as Record<string, { lastSeen: number }>;
    expect(after['module-fat'].lastSeen).toBe((JSON.parse(before!) as Record<string, { lastSeen: number }>)['module-fat'].lastSeen);
  });

  it('malformed door records do not make the unchanged-entry guard re-process forever', () => {
    // 100 junk records and ONE valid door: normalizes to one door, and the
    // guard must compare against that one — not the 101 raw keys — or every
    // unrelated notification rewrites this entry.
    const doors: Record<string, unknown> = {};
    for (let i = 0; i < 100; i++) doors[`junk-${i}`] = { targetRoomId: '' };
    doors['d:real'] = { targetRoomId: 'nbr-real', targetSeed: '' };
    doc.getMap('atlas').set('module-junky', {
      roomId: 'module-junky', name: 'JUNKY', doors, updatedAt: Date.now() - 60_000,
    });
    bind();
    expect(Object.keys(readAtlas()['module-junky'].doors)).toEqual(['d:real']);
    const before = store.get('ssf-station-atlas');
    doc.getMap('atlas').set('module-other', shared('module-other', Date.now() - 60_000));
    const parse = (s: string) => (JSON.parse(s) as Record<string, { lastSeen: number }>)['module-junky'].lastSeen;
    expect(parse(store.get('ssf-station-atlas')!)).toBe(parse(before!));
  });

  it('refuses an entry whose raw door object is absurdly large, before walking it', () => {
    const doors: Record<string, { targetRoomId: string; targetSeed: string }> = {};
    for (let i = 0; i < 300; i++) doors[`d:${i}`] = { targetRoomId: `nbr-${i}`, targetSeed: '' };
    doc.getMap('atlas').set('module-huge', {
      roomId: 'module-huge', name: 'HUGE', doors, updatedAt: Date.now() - 60_000,
    });
    bind();
    expect(readAtlas()['module-huge']).toBeUndefined();
  });

  it('repairs — and PERSISTS — an oversized door set persisted by an older build', () => {
    // Seeded straight into localStorage: the ingest guard never sees it, and
    // the pull's `prior` guard can skip the entry, so the read is the seam.
    const doors: Record<string, { targetRoomId: string; targetSeed: string }> = {};
    for (let i = 0; i < 300; i++) doors[`d:${i}`] = { targetRoomId: `nbr-${i}`, targetSeed: '' };
    store.set('ssf-station-atlas', JSON.stringify({
      'module-old': { roomId: 'module-old', name: 'OLD', doors, lastSeen: 1 },
    }));
    expect(Object.keys(readAtlas()['module-old'].doors).length).toBe(64);
    // Read the raw store, not the return value — this is the persistence claim.
    const raw = JSON.parse(store.get('ssf-station-atlas')!) as Record<string, { doors: object }>;
    expect(Object.keys(raw['module-old'].doors).length).toBe(64);
  });
});

describe('rooms named like Object properties', () => {
  it('takes a peer room named like an Object property without dropping the rest', () => {
    for (const odd of ['constructor', '__proto__', 'toString']) {
      store.clear();
      const peer = new Y.Doc();
      const map = peer.getMap('atlas');
      map.set(odd, { roomId: odd, name: 'ODD', doors: { n: { targetRoomId: 'module-yard' } }, updatedAt: Date.now() });
      map.set('module-yard', shared('module-yard', Date.now()));
      expect(() => bindStationAtlasDoc(peer, { roomId: 'module-self', isPassagePublic: () => false })).not.toThrow();
      expect(readAtlas()['module-yard']?.name).toBe('MODULE-YARD');
    }
  });

  it('stores a peer room keyed __proto__ under its own key, leaving the prototype alone', () => {
    doc.getMap('atlas').set('__proto__', {
      roomId: '__proto__', name: 'ODD', doors: { n: { targetRoomId: 'module-yard' } }, updatedAt: Date.now(),
    });
    bind();
    const atlas = readAtlas();
    expect(Object.getPrototypeOf(atlas)).toBe(null);
    expect(Object.prototype.hasOwnProperty.call(atlas, '__proto__')).toBe(true);
    expect(atlas['__proto__'].name).toBe('ODD');
    expect(Object.keys(JSON.parse(store.get('ssf-station-atlas')!))).toContain('__proto__');
  });

  it('keeps a stub for a neighbour named like an Object property', () => {
    const seed = (roomId: string) => btoa(JSON.stringify({ roomId }));
    harvestIntoAtlas({
      roomId: 'module-here',
      name: 'HERE',
      doors: ['constructor', '__proto__', 'toString'].map((rid, i) => ({ doorId: `d:${i}`, targetSeed: seed(rid) })),
    });
    const atlas = readAtlas();
    for (const rid of ['constructor', '__proto__', 'toString']) {
      expect(Object.prototype.hasOwnProperty.call(atlas, rid)).toBe(true);
      expect(atlas[rid].name).toBe('Module');
    }
  });

  it('lays out past a door naming one the atlas does not hold', () => {
    store.set('ssf-station-atlas', JSON.stringify({
      'module-self': {
        roomId: 'module-self', name: 'SELF', lastSeen: 1,
        doors: {
          'd:a': { targetSeed: '', targetRoomId: 'constructor' },
          'd:b': { targetSeed: '', targetRoomId: 'toString', farDoor: 'd:x' },
        },
      },
    }));
    expect(atlasLayout('module-self').map((p) => [p.roomId, p.name]))
      .toEqual([['constructor', 'Module'], ['toString', 'Module']]);
  });
});

describe('a module placed at a pose', () => {
  // Copilot (PR 204): the station's gate keeper docks a known ferry, so a
  // module of the station already at its pose is a clash, not the berth.
  it('skips the berth being joined near it, or with `joining` that module alone', () => {
    store.set('ssf-station-atlas', JSON.stringify({
      'module-self': {
        roomId: 'module-self', name: 'SELF', lastSeen: 1,
        doors: { north: { targetSeed: '', targetRoomId: 'module-nbr' } },
      },
      'module-nbr': { roomId: 'module-nbr', name: 'NBR', lastSeen: 1, doors: {} },
    }));
    const nbr = atlasLayout('module-self').find((p) => p.roomId === 'module-nbr')!;
    const at = { x: nbr.x, z: nbr.z, rotY: nbr.rotY };
    expect(moduleOverlapAt('module-self', at)).toBeNull();
    expect(moduleOverlapAt('module-self', at, { joining: 'ferry-1' })).toEqual({ roomId: 'module-nbr', name: 'NBR' });
    expect(moduleOverlapAt('module-self', at, { joining: 'module-nbr' })).toBeNull();
    // This module's own hull still clashes.
    expect(moduleOverlapAt('module-self', { x: 0, z: 0, rotY: 0 }, { joining: 'module-nbr' }))
      .toEqual({ roomId: 'module-self', name: 'SELF' });
  });
});

describe('📐 modules of any size', () => {
  const seed = (room: string) => `ssf://room#room=${room}`;
  const poseOf = (roomId: string) => {
    const p = atlasLayout('module-self').find((m) => m.roomId === roomId)!;
    const turn = Math.round((p.rotY * 180) / Math.PI);
    return { x: p.x, z: p.z, turn: ((turn % 360) + 360) % 360, dims: p.dims };
  };
  const LARGE = { cols: 5, rows: 5 };
  const LONG = { cols: 3, rows: 5 };

  it('stand a gangway apart from wall to wall, each at its own size', () => {
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', doors: [{ doorId: 'north', targetSeed: seed('module-b'), wall: 'y-', lateral: 0, farWall: 'y+' }] });
    harvestIntoAtlas({
      roomId: 'module-b', name: 'B', dims: LONG,
      doors: [
        { doorId: 's', targetSeed: seed('module-self'), wall: 'y+', lateral: 0, farWall: 'y-' },
        { doorId: 'n', targetSeed: seed('module-c'), wall: 'y-', lateral: 0, farWall: 'x+', farLateral: 2 },
      ],
    });
    harvestIntoAtlas({ roomId: 'module-c', name: 'C', dims: LARGE, doors: [{ doorId: 'e', targetSeed: seed('module-b'), wall: 'x+', lateral: 2, farWall: 'y-' }] });
    // Half of SELF, the way across, half of B.
    expect(poseOf('module-b')).toEqual({ x: expect.closeTo(0), z: expect.closeTo(-(6 + 3.2 + 15)), turn: 0, dims: LONG });
    // C's x+ wall faces back, and its door is 2 m off that wall's middle.
    expect(poseOf('module-c')).toEqual({ x: expect.closeTo(2), z: expect.closeTo(-(6 + 3.2 + 30 + 3.2 + 15)), turn: 270, dims: LARGE });
  });

  it('are as robots built them until someone has been inside', () => {
    harvestIntoAtlas({
      roomId: 'module-self', name: 'SELF',
      doors: [{ doorId: 'north', targetSeed: seed('module-b'), wall: 'y-', lateral: 0, farWall: 'y+', farDims: LONG }],
    });
    expect(poseOf('module-b')).toMatchObject({ z: expect.closeTo(-24.2), dims: LONG });
    // Made shorter since: the room's own word counts.
    harvestIntoAtlas({ roomId: 'module-b', name: 'B', dims: { cols: 3, rows: 4 }, doors: [{ doorId: 's', targetSeed: seed('module-self'), wall: 'y+', lateral: 0 }] });
    expect(poseOf('module-b')).toMatchObject({ z: expect.closeTo(-21.2), dims: { cols: 3, rows: 4 } });
  });

  it('reach other players at that size, and never at one that is none', () => {
    bind('module-self');
    harvestIntoAtlas({
      roomId: 'module-self', name: 'SELF',
      doors: [{ doorId: 'north', targetSeed: seed('module-b'), wall: 'y-', lateral: 0, farWall: 'y+', farDims: LONG }],
    });
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-self') as { doors: Record<string, object> };
    const elsewhere = (value: unknown) => {
      store.clear();
      const peer = new Y.Doc();
      peer.getMap('atlas').set('module-self', value);
      bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
      return atlasPoses(readAtlas(), 'module-self').find((p) => p.roomId === 'module-b')?.dims;
    };
    expect(elsewhere(published)).toEqual(LONG);
    expect(elsewhere({ ...published, doors: { north: { ...published.doors.north, farDims: { cols: 1e9, rows: 1 } } } })).toBeUndefined();
  });

  it('stand as their own door says: what was known of the far end goes with the module that it was of', () => {
    const at = (to: string, more: object, updatedAt: number) => ({ roomId: 'module-far', name: 'FAR', doors: { north: { targetRoomId: to, ...more } }, updatedAt });
    for (const read of [
      (value: object): AtlasDoor => {
        const peer = new Y.Doc();
        peer.getMap('atlas').set('module-far', value);
        bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
        return readAtlas()['module-far'].doors.north;
      },
      (value: object): AtlasDoor => {
        const peer = new Y.Doc();
        peer.getMap('atlas').set('module-far', value);
        return withSharedAtlasOf(peer, readAtlas(), 'module-far')['module-far'].doors.north;
      },
    ]) {
      store.clear();
      const whole = { wall: 'y-', lateral: 1, farWall: 'x+', farLateral: 2 };
      const peer = new Y.Doc();
      peer.getMap('atlas').set('module-far', at('module-b', whole, 10));
      bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
      // An older game says it without any of that…
      expect(read(at('module-b', {}, 20))).toMatchObject(whole);
      // …and the door leads somewhere else by now.
      const moved = read(at('module-c', {}, 30));
      expect([moved.wall, moved.lateral, moved.farWall, moved.farLateral]).toEqual(['y-', 1, undefined, undefined]);
    }
  });

  it('are in the way of a new one by their true size', () => {
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', doors: [{ doorId: 'north', targetSeed: seed('module-b'), wall: 'y-', lateral: 0, farWall: 'y+', farDims: LARGE }] });
    // At the east door: 12 m across fits beside a 30 m wide neighbour to the
    // north, 30 m long does not.
    const at = (rows: number) => moduleOnDoor('east', { farWall: 'x-', farLateral: 0 }, { cols: 2, rows });
    expect(moduleOverlapAt('module-self', at(2))).toBeNull();
    expect(moduleOverlapAt('module-self', at(5))).toEqual({ roomId: 'module-b', name: 'Module' });
    expect(modulesOverlap(at(2), at(2))).toBe(true);
    // Side by side, wall on wall, is no overlap; a metre in is, however it is turned.
    const [a, b] = [{ x: 0, z: 0, rotY: 0, dims: LONG }, { x: 24, z: 0, rotY: Math.PI / 2, dims: LONG }];
    expect(modulesOverlap(a, b)).toBe(false);
    expect(modulesOverlap(a, { ...b, x: 23 })).toBe(true);
    expect(modulesOverlap(a, { x: 18, z: 0, rotY: 0, dims: LONG })).toBe(false);
  });
});

describe('gossip stamp bounds (#144)', () => {
  it('refuses an entry stamped far beyond our clock', () => {
    doc.getMap('atlas').set('module-evil', shared('module-evil', 8.64e15));
    bind();
    expect(readAtlas()['module-evil']).toBeUndefined();
  });

  it('accepts an ordinary stamp', () => {
    doc.getMap('atlas').set('module-ok', shared('module-ok', Date.now() - 60_000));
    bind();
    expect(readAtlas()['module-ok']).toBeDefined();
  });

  it('tolerates honest clock skew inside the window', () => {
    doc.getMap('atlas').set('module-skew', shared('module-skew', Date.now() + HOUR));
    bind();
    expect(readAtlas()['module-skew']).toBeDefined();
  });

  it('refuses just outside the window', () => {
    doc.getMap('atlas').set('module-late', shared('module-late', Date.now() + 7 * HOUR));
    bind();
    expect(readAtlas()['module-late']).toBeUndefined();
  });

  it('a refused entry cannot inflate local recency', () => {
    // A valid entry alongside the poisoned one, so the assertion has something
    // to check — without it readAtlas() is empty and the loop is vacuous.
    const m = doc.getMap('atlas');
    m.set('module-ok', shared('module-ok', Date.now() - 60_000));
    m.set('module-evil', shared('module-evil', 8.64e15));
    bind();

    const atlas = readAtlas();
    expect(atlas['module-ok']).toBeDefined();
    expect(atlas['module-evil']).toBeUndefined();
    expect(Object.keys(atlas).length).toBeGreaterThan(0);
    for (const e of Object.values(atlas)) {
      expect(e.lastSeen).toBeLessThanOrEqual(Date.now() + 6 * HOUR);
    }
  });

  it('repairs a legacy far-future lastSeen already in localStorage', () => {
    // Poisoned before the ingest bound shipped — the guard cannot reach it.
    store.set('ssf-station-atlas', JSON.stringify({
      'module-old': {
        roomId: 'module-old', name: 'OLD', doors: {}, lastSeen: 8.64e15,
      },
    }));

    const entry = readAtlas()['module-old'];
    expect(entry).toBeDefined();          // the room survives...
    expect(entry.lastSeen).toBe(0);       // ...its impossible stamp does not
  });

  it('does not republish a legacy far-future stamp into a room doc', () => {
    store.set('ssf-station-atlas', JSON.stringify({
      'module-old': {
        roomId: 'module-old',
        name: 'OLD',
        doors: { n: { targetRoomId: 'module-nbr', targetSeed: '' } },
        lastSeen: 8.64e15,
      },
    }));
    bind('module-old');
    pushAtlasToDoc();

    const published = doc.getMap('atlas').get('module-old') as { updatedAt: number } | undefined;
    // Unconditional: the entry HAS a door, so pushAtlasToDoc does not skip it
    // as a stub. Guarding this with `if (published)` would make it vacuous.
    expect(published).toBeDefined();
    expect(published!.updatedAt).toBe(0);
  });

  it('PERSISTS the legacy repair, so it survives the moving ceiling', () => {
    // Only 7h ahead: above today's ceiling, but under it again within an hour.
    // An in-memory-only repair would let the original value come back.
    store.set('ssf-station-atlas', JSON.stringify({
      'module-old': {
        roomId: 'module-old', name: 'OLD', doors: {}, lastSeen: Date.now() + 7 * HOUR,
      },
    }));

    expect(readAtlas()['module-old'].lastSeen).toBe(0);
    // Read the raw store, not the return value — this is the persistence claim.
    const raw = JSON.parse(store.get('ssf-station-atlas')!);
    expect(raw['module-old'].lastSeen).toBe(0);
  });

  it('never publishes a stamp its own reader would refuse', () => {
    // Needs a FROZEN clock and a SINGLE push. The ceiling moves in real time,
    // and a later push overwrites the offending record, so a test that lets
    // either happen passes with or without the clamp (mine did, first time).
    vi.useFakeTimers();
    try {
      const t0 = new Date('2026-09-12T00:00:00Z').getTime();
      vi.setSystemTime(t0);
      const ceiling = t0 + 6 * HOUR;

      // Local knowledge and the doc record agree on the stamp — exactly at the
      // ceiling — but differ in content, so bind's push must re-publish. The F5
      // monotonic bump wants `known.updatedAt + 1`, one millisecond past the
      // bound, which is precisely what the clamp exists to stop.
      store.set('ssf-station-atlas', JSON.stringify({
        'module-self': {
          roomId: 'module-self',
          name: 'RENAMED',
          doors: { n: { targetRoomId: 'module-nbr', targetSeed: 'seed' } },
          lastSeen: ceiling,
          localSeenAt: t0,
        },
      }));
      doc.getMap('atlas').set('module-self', {
        roomId: 'module-self',
        name: 'SELF',
        doors: { n: { targetRoomId: 'module-nbr' } },
        updatedAt: ceiling,
      });
      bind('module-self');

      const published = doc.getMap('atlas').get('module-self') as { name: string; updatedAt: number };
      expect(published.name).toBe('RENAMED');                    // the push happened...
      expect(published.updatedAt).toBeLessThanOrEqual(ceiling);  // ...inside the bound

      // The claim is not arithmetic, it is round-trip: a peer on the same clock
      // running OUR ingest guard has to accept what we just wrote. Unclamped
      // this lands at ceiling + 1 and is refused — a record nobody can read.
      store.clear();
      const peer = new Y.Doc();
      peer.getMap('atlas').set('module-self', published);
      bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
      expect(readAtlas()['module-self']).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('eviction prefers first-hand knowledge (#144)', () => {
  it('a visited room survives a gossip flood past the cap', () => {
    // We stood in this one.
    harvestIntoAtlas({ roomId: 'module-mine', name: 'MINE', doors: [] });
    expect(readAtlas()['module-mine']).toBeDefined();

    // A peer's station sweep arrives — well past MAX_ENTRIES (64), and every
    // entry claims a stamp NEWER than our visit.
    const now = Date.now();
    const m = doc.getMap('atlas');
    for (let i = 0; i < 80; i++) m.set(`module-g${i}`, shared(`module-g${i}`, now + 1000));
    bind();

    const atlas = readAtlas();
    expect(Object.keys(atlas).length).toBeLessThanOrEqual(64);
    // The visited room is still there; gossip was evicted instead.
    expect(atlas['module-mine']).toBeDefined();
  });

  it('marks gossip-learned rooms without a local stamp', () => {
    doc.getMap('atlas').set('module-heard', shared('module-heard', Date.now()));
    bind();
    expect(readAtlas()['module-heard'].localSeenAt).toBeUndefined();
  });

  it('stamps a visited room locally', () => {
    harvestIntoAtlas({ roomId: 'module-visited', name: 'V', doors: [] });
    expect(readAtlas()['module-visited'].localSeenAt).toBeGreaterThan(0);
  });

  it('does NOT stamp neighbour stubs — door records are peer-written', () => {
    harvestIntoAtlas({
      roomId: 'module-here',
      name: 'HERE',
      doors: [{ doorId: 'n', targetSeed: btoa(JSON.stringify({ roomId: 'module-nbr' })) }],
    });
    const atlas = readAtlas();
    expect(atlas['module-here'].localSeenAt).toBeGreaterThan(0); // we stood in it
    expect(atlas['module-nbr']).toBeDefined();                   // stub exists...
    expect(atlas['module-nbr'].localSeenAt).toBeUndefined();      // ...but is gossip-tier
  });

  it('compareAtlasRecency puts first-hand ahead of fresher gossip', () => {
    const now = Date.now();
    const visitedLongAgo = { roomId: 'a', name: 'A', doors: {}, lastSeen: 0, localSeenAt: now - 9e6 };
    const gossipedJustNow = { roomId: 'b', name: 'B', doors: {}, lastSeen: now };
    // Gossip is newer by every peer-visible measure and still sorts second.
    expect([gossipedJustNow, visitedLongAgo].sort(compareAtlasRecency)[0].roomId).toBe('a');
  });

  it("compareAtlasRecency orders within a tier by that tier's own stamp", () => {
    const now = Date.now();
    const older = { roomId: 'a', name: 'A', doors: {}, lastSeen: 0, localSeenAt: now - 9e6 };
    const newer = { roomId: 'b', name: 'B', doors: {}, lastSeen: 0, localSeenAt: now };
    expect([older, newer].sort(compareAtlasRecency)[0].roomId).toBe('b');

    const gossipOld = { roomId: 'c', name: 'C', doors: {}, lastSeen: now - 9e6 };
    const gossipNew = { roomId: 'd', name: 'D', doors: {}, lastSeen: now };
    expect([gossipOld, gossipNew].sort(compareAtlasRecency)[0].roomId).toBe('d');
  });

  it('a peer filling the door map cannot evict visited rooms', () => {
    // A real visit, recorded first.
    harvestIntoAtlas({ roomId: 'module-mine', name: 'MINE', doors: [] });

    // readAllDoors() is capped at MAX_PAIRINGS = 64 — exactly MAX_ENTRIES — so a
    // hostile room doc can offer a full atlas's worth of fabricated targets.
    harvestIntoAtlas({
      roomId: 'module-trap',
      name: 'TRAP',
      doors: Array.from({ length: 64 }, (_, i) => ({
        doorId: `d:${i}`,
        targetSeed: btoa(JSON.stringify({ roomId: `module-fake${i}` })),
      })),
    });

    const atlas = readAtlas();
    expect(Object.keys(atlas).length).toBeLessThanOrEqual(64);
    expect(atlas['module-mine']).toBeDefined();
  });
});

describe("seedAtlasDefaults — a build's bundled station (defaultStation.ts)", () => {
  const bundle = (): BundledAtlasEntry[] => [
    {
      roomId: 'module-hub', name: 'HUB', dims: { cols: 2, rows: 2 },
      doors: { 'd:1': { targetRoomId: 'module-welcome', wall: 'x+', lateral: 0, farDoor: 'north', farWall: 'y-', farLateral: 0 } },
    },
    {
      roomId: 'module-welcome', name: 'WELCOME', seed: 'ssf://room?seed=welcome', dims: { cols: 2, rows: 2 },
      doors: { north: { targetRoomId: 'module-hub', wall: 'y-', lateral: 0, farDoor: 'd:1', farWall: 'x+', farLateral: 0 } },
    },
  ];

  it('fills an empty atlas at gossip tier — no local stamp, the weakest gossip stamp — and is idempotent', () => {
    expect(seedAtlasDefaults(bundle())).toBe(2);
    const atlas = readAtlas();
    expect(atlas['module-welcome'].seed).toBe('ssf://room?seed=welcome');
    expect(atlas['module-welcome'].dims).toEqual({ cols: 2, rows: 2 });
    expect(atlas['module-hub'].doors['d:1'].targetRoomId).toBe('module-welcome');
    expect(atlas['module-hub'].doors['d:1'].targetSeed).toBe('');
    expect(atlas['module-hub'].seed).toBeUndefined();
    for (const e of Object.values(atlas)) {
      expect(e.lastSeen).toBe(0);
      expect(e.localSeenAt).toBeUndefined();
    }
    // A second boot writes nothing.
    expect(seedAtlasDefaults(bundle())).toBe(0);
  });

  it("changes the pass of an earlier build that an entry holds, a visited one's too, and nothing else of it", () => {
    harvestIntoAtlas({ roomId: 'module-welcome', name: 'WELCOME', seed: 'the-former', dims: { cols: 3, rows: 2 }, doors: [] });
    harvestIntoAtlas({ roomId: 'module-hub', name: 'MY HUB', seed: 'mine', dims: { cols: 3, rows: 2 }, doors: [] });
    const before = readAtlas();
    expect(seedAtlasDefaults(bundle(), (seed) => (seed === 'the-former' ? 'ssf://room?seed=welcome' : seed))).toBe(0);
    expect(readAtlas()).toEqual({ ...before, 'module-welcome': { ...before['module-welcome'], seed: 'ssf://room?seed=welcome' } });
  });

  it('never touches a visited room or one with real geometry, but fills a doorless stub', () => {
    harvestIntoAtlas({ roomId: 'module-hub', name: 'MY HUB', dims: { cols: 3, rows: 2 }, doors: [] });
    // A neighbour stub exactly as harvestIntoAtlas mints them: placeholder name, the door's seed, no doors.
    harvestIntoAtlas({ roomId: 'module-x', name: 'X', doors: [{ doorId: 'd:9', targetSeed: '#room=module-welcome' }] });
    expect(seedAtlasDefaults(bundle())).toBe(1);
    const atlas = readAtlas();
    expect(atlas['module-hub'].name).toBe('MY HUB');
    expect(atlas['module-hub'].dims).toEqual({ cols: 3, rows: 2 });
    expect(atlas['module-hub'].doors).toEqual({});
    expect(atlas['module-welcome'].name).toBe('WELCOME'); // the placeholder yielded
    expect(atlas['module-welcome'].seed).toBe('#room=module-welcome'); // the stub's own seed stays
    expect(atlas['module-welcome'].doors.north.targetRoomId).toBe('module-hub');
    expect(atlas['module-welcome'].localSeenAt).toBeUndefined();
  });

  it('is outranked by the first honest gossip, which keeps the bundled seed', () => {
    seedAtlasDefaults(bundle());
    doc.getMap('atlas').set('module-welcome', {
      roomId: 'module-welcome', name: 'SSF-WELCOME', dims: { cols: 3, rows: 3 },
      doors: { north: { targetRoomId: 'module-hub', wall: 'y-', lateral: 2 } },
      updatedAt: Date.now() - 60_000,
    });
    bind('module-hub');
    const e = readAtlas()['module-welcome'];
    expect(e.name).toBe('SSF-WELCOME');
    expect(e.dims).toEqual({ cols: 3, rows: 3 });
    expect(e.doors.north.lateral).toBe(2);
    expect(e.seed).toBe('ssf://room?seed=welcome');
    expect(e.localSeenAt).toBeUndefined();
  });

  it('is never republished as gossip — only rooms this install observed reach the doc', () => {
    seedAtlasDefaults(bundle());
    harvestIntoAtlas({ roomId: 'module-mine', name: 'MINE', doors: [{ doorId: 'd:1', targetSeed: '#room=module-hub' }] });
    bind('module-mine');
    pushAtlasToDoc();
    expect([...doc.getMap('atlas').keys()]).toEqual(['module-mine']);
  });

  it('is not pushed even as the room we stand in — until a harvest of the synced replica stamps it', () => {
    seedAtlasDefaults(bundle());
    bind('module-hub');
    pushAtlasToDoc();
    expect([...doc.getMap('atlas').keys()]).toEqual([]);
    harvestIntoAtlas({ roomId: 'module-hub', name: 'HUB', doors: [] });
    pushAtlasToDoc();
    expect([...doc.getMap('atlas').keys()]).toEqual(['module-hub']);
  });

  it('yields even to a ZERO-stamped record with the same door count — the #144 repair republishes at 0', () => {
    seedAtlasDefaults(bundle());
    // A peer whose legacy far-future stamp was repaired republishes at updatedAt 0
    // (see "does not republish a legacy far-future stamp"); same door count as the bundle.
    doc.getMap('atlas').set('module-hub', {
      roomId: 'module-hub', name: 'HUB (repaired)', dims: { cols: 2, rows: 2 },
      doors: { 'd:1': { targetRoomId: 'module-welcome', wall: 'x+', lateral: 1 } },
      updatedAt: 0,
    });
    bind('module-mine');
    const e = readAtlas()['module-hub'];
    expect(e.name).toBe('HUB (repaired)');
    expect(e.doors['d:1'].lateral).toBe(1);
    expect(e.bundled).toBeUndefined();
    expect(e.lastSeen).toBe(0);
    // …and once real, it travels again like any observed entry: a fresh room
    // doc receives it (at 0, as #144 intends) while the still-bundled welcome
    // entry stays home.
    const other = new Y.Doc();
    bindStationAtlasDoc(other, { roomId: 'module-other', isPassagePublic: () => false });
    expect([...other.getMap('atlas').keys()]).toEqual(['module-hub']);
  });
});

describe('transient berths (a visiting ship\'s dock)', () => {
  it('are flagged when harvested, and the flag rides the shared atlas both ways', () => {
    harvestIntoAtlas({
      roomId: 'module-self',
      name: 'SELF',
      doors: [
        { doorId: 'd:gangway', targetSeed: 'ssf://x#room=module-hall' },
        { doorId: 'd:dock', targetSeed: 'ssf://x#room=module-ship', transient: true },
      ],
    });
    const mine = readAtlas()['module-self'];
    expect(mine.doors['d:dock'].transient).toBe(true);
    // A harvest passes no flag for this door, so its berth status is unknown.
    expect(mine.doors['d:gangway'].transient).toBeUndefined();

    bind('module-self');
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-self') as { doors: Record<string, { transient?: boolean }> };
    expect(published.doors['d:dock'].transient).toBe(true);
    expect('transient' in published.doors['d:gangway']).toBe(false); // unknown stays unsent
  });

  it('publish a KNOWN non-berth as false, so readers can tell it from an older client', () => {
    harvestIntoAtlas({
      roomId: 'module-self',
      name: 'SELF',
      doors: [{ doorId: 'd:gangway', targetSeed: 'ssf://x#room=module-hall', transient: false }],
    });
    bind('module-self');
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-self') as { doors: Record<string, { transient?: boolean }> };
    expect(published.doors['d:gangway'].transient).toBe(false);
  });

  it('count a harvested dock chain as a berth, whatever its record\'s flag says', () => {
    harvestIntoAtlas({
      roomId: 'module-self',
      name: 'SELF',
      doors: [{
        doorId: 'd:dock',
        targetSeed: 'ssf://x#room=module-ship',
        segments: [{ kind: 'dock' }, { kind: 'dock' }],
        transient: false,
      }],
    });
    expect(readAtlas()['module-self'].doors['d:dock'].transient).toBe(true);
    bind('module-self');
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-self') as { doors: Record<string, { transient?: boolean }> };
    expect(published.doors['d:dock'].transient).toBe(true);
  });

  it('survive gossip from an older client that never sends the flag', () => {
    store.set('ssf-station-atlas', JSON.stringify({
      'module-peer': {
        roomId: 'module-peer',
        name: 'PEER',
        doors: {
          'd:dock': { targetSeed: '', targetRoomId: 'module-ship', transient: true },
          'd:moved': { targetSeed: '', targetRoomId: 'module-ship-1', transient: true },
        },
        lastSeen: Date.now() - 120_000,
      },
    }));
    // Newer, but from a client that predates the flag.
    doc.getMap('atlas').set('module-peer', {
      roomId: 'module-peer',
      name: 'PEER',
      doors: {
        'd:dock': { targetRoomId: 'module-ship', targetSeed: '' },
        'd:moved': { targetRoomId: 'module-ship-2', targetSeed: '' },
      },
      updatedAt: Date.now() - 60_000,
    });
    bind();
    let peer = readAtlas()['module-peer'];
    expect(peer.doors['d:dock'].transient).toBe(true); // same berth: the marker is kept
    expect(peer.doors['d:moved'].transient).toBeUndefined(); // a different room: nothing to carry

    // A client that knows the flag can still clear it.
    doc.getMap('atlas').set('module-peer', {
      roomId: 'module-peer',
      name: 'PEER',
      doors: { 'd:dock': { targetRoomId: 'module-ship', targetSeed: '', transient: false } },
      updatedAt: Date.now() - 30_000,
    });
    peer = readAtlas()['module-peer'];
    expect(peer.doors['d:dock'].transient).toBe(false);
  });

  it('stay berths after the ship casts off, when only the ship\'s end was flagged', () => {
    // An older client gossiped the station side: its end of the berth has no flag.
    doc.getMap('atlas').set('module-hall', {
      roomId: 'module-hall',
      name: 'HALL',
      doors: { 'd:port': { targetRoomId: 'module-ship', targetSeed: '' } },
      updatedAt: Date.now() - 60_000,
    });
    bind('module-ship');
    // The ship's own end is flagged, so the pair is one berth.
    const hall = 'ssf://x#room=module-hall';
    harvestIntoAtlas({ roomId: 'module-ship', name: 'SHIP', doors: [{ doorId: 'd:dock', targetSeed: hall, transient: true }] });
    expect(atlasComponent(readAtlas(), 'module-ship')).toEqual(new Set(['module-ship']));
    expect(readAtlas()['module-hall'].doors['d:port'].transient).toBe(true); // written down at once
    // It casts off and re-harvests; the hall's stale end is all that is left.
    harvestIntoAtlas({ roomId: 'module-ship', name: 'SHIP', doors: [] });
    expect(readAtlas()['module-hall'].doors['d:port'].transient).toBe(true);
    expect(atlasComponent(readAtlas(), 'module-ship')).toEqual(new Set(['module-ship']));
  });

  it('reach a client that joins after the ship casts off', () => {
    // An older client published the station side with no flag.
    const stamp = Date.now() - 60_000;
    doc.getMap('atlas').set('module-hall', {
      roomId: 'module-hall',
      name: 'HALL',
      doors: { 'd:port': { targetRoomId: 'module-ship', targetSeed: '', wall: 'x+', lateral: 1 } },
      updatedAt: stamp,
    });
    bind('module-ship');
    const hall = 'ssf://x#room=module-hall';
    harvestIntoAtlas({ roomId: 'module-ship', name: 'SHIP', doors: [{ doorId: 'd:dock', targetSeed: hall, transient: true }] });
    pushAtlasToDoc();
    // The flag lands on the doc's own copy of the hall, which is otherwise untouched.
    const published = doc.getMap('atlas').get('module-hall') as { doors: Record<string, object>; updatedAt: number };
    expect(published.doors['d:port']).toEqual({ targetRoomId: 'module-ship', targetSeed: '', wall: 'x+', lateral: 1, transient: true });
    expect(published.updatedAt).toBe(stamp + 1);
    // The ship casts off; then a fresh client with nothing stored joins.
    harvestIntoAtlas({ roomId: 'module-ship', name: 'SHIP', doors: [] });
    pushAtlasToDoc();
    store.clear();
    bind('module-lounge');
    expect(atlasComponent(readAtlas(), 'module-ship')).toEqual(new Set(['module-ship']));
  });

  it('mark a berth an atlas saved before implied, before the ship\'s entry is replaced', () => {
    const lastSeen = Date.now() - 120_000;
    store.set('ssf-station-atlas', JSON.stringify({
      'module-hall': { roomId: 'module-hall', name: 'HALL', lastSeen, doors: {
        'd:port': { targetSeed: '', targetRoomId: 'module-ship' },
      } },
      'module-ship': { roomId: 'module-ship', name: 'SHIP', lastSeen, doors: {
        'd:dock': { targetSeed: '', targetRoomId: 'module-hall', transient: true },
      } },
    }));
    harvestIntoAtlas({ roomId: 'module-ship', name: 'SHIP', doors: [] });
    expect(atlasComponent(readAtlas(), 'module-ship')).toEqual(new Set(['module-ship']));
  });

  it('are read from a peer only as exactly true', () => {
    doc.getMap('atlas').set('module-peer', {
      roomId: 'module-peer',
      name: 'PEER',
      doors: {
        'd:dock': { targetRoomId: 'module-ship', targetSeed: '', transient: true },
        'd:junk': { targetRoomId: 'module-hall', targetSeed: '', transient: 'yes' },
      },
      updatedAt: Date.now() - 60_000,
    });
    bind();
    const peer = readAtlas()['module-peer'];
    expect(peer.doors['d:dock'].transient).toBe(true);
    expect(peer.doors['d:junk'].transient).toBeUndefined();
  });
});

describe('🔭 cupola walls travel with the atlas (issue 219)', () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr', wall: 'y-' as const, lateral: 0 };

  it('harvests, publishes and pulls both ends, and poses carry them', () => {
    bind('module-self');
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', dims: { cols: 2, rows: 3 }, cupola: ['y-', 'y+'], doors: [door] });
    pushAtlasToDoc();
    expect((doc.getMap('atlas').get('module-self') as { cupola?: unknown }).cupola).toEqual(['y-', 'y+']);

    // A peer who has never stood in the module learns it from the doc.
    const published = doc.getMap('atlas').get('module-self');
    store.clear();
    const peer = new Y.Doc();
    peer.getMap('atlas').set('module-self', published);
    bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
    expect(readAtlas()['module-self'].cupola).toEqual(['y-', 'y+']);
    expect(atlasPoses(readAtlas(), 'module-self')[0].cupola).toEqual(['y-', 'y+']);
  });

  it('a newer copy saying none clears it, and an older client\'s silence keeps it', () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', cupola: ['x+'], doors: [door] });
    doc.getMap('atlas').set('module-a', {
      roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + 1000,
    });
    bind('module-self');
    expect(readAtlas()['module-a'].cupola).toEqual(['x+']);

    doc.getMap('atlas').set('module-a', {
      roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, cupola: [], updatedAt: Date.now() + 2000,
    });
    expect(readAtlas()['module-a'].cupola).toEqual([]);
  });

  it('refuses a malformed cupola list from a peer', () => {
    doc.getMap('atlas').set('module-bad', {
      roomId: 'module-bad', name: 'BAD', doors: { n: { targetRoomId: 'module-nbr' } },
      cupola: ['y-', 'y-', 'up'], updatedAt: Date.now() - 1000,
    });
    bind('module-self');
    expect(readAtlas()['module-bad']).toBeUndefined();
  });

  it('a harvest that does not read the cupola keeps what we knew', () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', cupola: ['y+'], doors: [] });
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [] });
    expect(readAtlas()['module-a'].cupola).toEqual(['y+']);
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', cupola: [], doors: [] });
    expect(readAtlas()['module-a'].cupola).toEqual([]);
  });
});

const tank = (side: HullTank['side'], across = 3): HullTank => ({ side, across, long: 12, along: 0 });
const panel = (side: HullPanel['side'], wide = 3): HullPanel => ({ side, kind: 'flat', wide, long: 12, along: 0 });

describe.each([
  ['🛢️ the fuel tanks', 'tanks', tank, { across: 5 }], ['☀️ the solar panels', 'panels', panel, { wide: 5 }],
] as const)('%s outside travel with the atlas (issue 500)', (_, field, one, noSize) => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr', wall: 'y-' as const, lateral: 0 };
  /** What the doc's own copy of a module says. */
  const told = (over: object) => doc.getMap('atlas').set('module-a', {
    roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + 1000, ...over,
  });
  const known = () => readAtlas()['module-a']?.[field];

  it('harvests, publishes and pulls them, and poses carry them', () => {
    bind('module-self');
    const took = { ...one('ridge'), took: { beam: 4 }, job: 'x' };
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', dims: { cols: 2, rows: 3 }, [field]: [took, one('floor')], doors: [door] });
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-self') as Record<string, unknown>;
    // The size and the place alone: what it is built of stays in its room.
    expect(published[field]).toEqual([one('ridge'), one('floor')]);

    store.clear();
    const peer = new Y.Doc();
    peer.getMap('atlas').set('module-self', published);
    bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
    expect(readAtlas()['module-self'][field]).toEqual([one('ridge'), one('floor')]);
    expect(atlasPoses(readAtlas(), 'module-self')[0][field]).toEqual([one('ridge'), one('floor')]);
  });

  it('go by the later word, and by ours where another says nothing', () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', [field]: [one('ridge')], doors: [door] });
    told({});
    bind('module-self');
    expect(known()).toEqual([one('ridge')]);
    told({ [field]: [], updatedAt: Date.now() + 2000 });
    expect(known()).toEqual([]);
    // One read before they came off, and passed on late.
    told({ [field]: [one('ridge')], doors: { n: { targetRoomId: 'module-nbr' }, m: { targetRoomId: 'module-far' } }, updatedAt: Date.now() - 5000 });
    expect(known()).toEqual([]);
    // A harvest that did not read them, and one that did.
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', [field]: [one('floor')], doors: [door] });
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [door] });
    expect(known()).toEqual([one('floor')]);
  });

  it("are added to an older game's copy that is as new as ours", () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', [field]: [one('floor')], doors: [door] });
    told({ updatedAt: readAtlas()['module-a'].lastSeen + 1000 });
    bind('module-self');
    expect((doc.getMap('atlas').get('module-a') as Record<string, unknown>)[field]).toEqual([one('floor')]);
  });

  it('are read as far as they make sense: one to a side, at a size there is', () => {
    told({ [field]: [one('ridge'), one('ridge', 1.5), { ...one('floor'), ...noSize }, { side: 'end' }, null, 'x', { ...one('roof-pos'), along: 1e9 }] });
    bind('module-self');
    expect(known()).toEqual([one('ridge')]);
    // A list too long to be one is no copy of a module at all.
    told({ name: 'B', [field]: Array(9).fill(one('ridge')), updatedAt: Date.now() + 9000 });
    expect(readAtlas()['module-a'].name).toBe('A');
  });
});

it('⚗️ a tank is told of as what it is for', () => {
  bind('module-self');
  const three = [{ ...tank('ridge'), kind: 'hydrogen' as const }, { ...tank('floor'), kind: 'oxygen' as const }, tank('wall-neg')];
  harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', tanks: three, doors: [{ doorId: 'n', targetSeed: 'ssf://room#room=module-nbr', wall: 'y-', lateral: 0 }] });
  pushAtlasToDoc();
  expect(doc.getMap('atlas').get('module-self')).toMatchObject({ tanks: three });
  expect(atlasPoses(readAtlas(), 'module-self')[0].tanks).toEqual(three);
});

it("☀️ a v0.58.0 game's copy, which has the tanks and not the panels, does not take those away", () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  harvestIntoAtlas({ roomId: 'module-a', name: 'A', tanks: [tank('floor')], panels: [panel('ridge')], doors: [door] });
  doc.getMap('atlas').set('module-a', { roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, tanks: [], updatedAt: Date.now() + 1000 });
  bind('module-self');
  expect(readAtlas()['module-a']).toMatchObject({ tanks: [], panels: [panel('ridge')] });
  expect(doc.getMap('atlas').get('module-a')).toMatchObject({ tanks: [], panels: [panel('ridge')] });
});

it("☀️ …unless it has built a tank there: a side has one or the other", () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  harvestIntoAtlas({ roomId: 'module-a', name: 'A', tanks: [], panels: [panel('ridge'), panel('floor')], doors: [door] });
  doc.getMap('atlas').set('module-a', { roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, tanks: [tank('ridge')], updatedAt: Date.now() + 1000 });
  bind('module-self');
  expect(readAtlas()['module-a']).toMatchObject({ tanks: [tank('ridge')], panels: [panel('floor')] });
  expect(doc.getMap('atlas').get('module-a')).toMatchObject({ tanks: [tank('ridge')], panels: [panel('floor')] });
});

describe('🏗️ what a module is building travels with the atlas', () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  const news: BuildNews = { kind: 'new', roomId: 'module-new', name: 'Lab', doorId: 'e', steps: [12, 8], done: 3, reach: 20, crew: 2, asOf: 1000 };
  const copy = (over: object, ahead: number) => ({
    roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + ahead, ...over,
  });

  it('is harvested, published and read elsewhere, until a newer copy says it is over', () => {
    bind('module-a');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', builds: [news], doors: [door] });
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-a');
    store.clear();
    const peer = new Y.Doc();
    peer.getMap('atlas').set('module-a', published);
    bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
    expect(readAtlas()['module-a'].builds).toEqual([news]);
    // An older client in that room says nothing of it.
    peer.getMap('atlas').set('module-a', copy({}, 1000));
    expect(readAtlas()['module-a'].builds).toEqual([news]);
    peer.getMap('atlas').set('module-a', copy({ builds: [] }, 2000));
    expect(readAtlas()['module-a'].builds).toEqual([]);
  });

  it('is kept by a harvest that could not read it', () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', builds: [news], doors: [door] });
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [door] });
    expect(readAtlas()['module-a'].builds).toEqual([news]);
  });

  it.each([
    ['is not brought back by an older copy that its doors let in', [], []],
    ['is learned from such a copy where we know nothing of it', undefined, [news]],
  ])('%s', (_, builds, after) => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', builds, doors: [door] });
    const doors = { n: { targetRoomId: 'module-nbr' }, s: { targetRoomId: 'module-gone' } };
    doc.getMap('atlas').set('module-a', copy({ builds: [news], doors }, -5000));
    bind('module-self');
    expect(Object.keys(readAtlas()['module-a'].doors)).toEqual(['n', 's']);
    expect(readAtlas()['module-a'].builds).toEqual(after);
  });

  it('is not published over a newer word of it, whatever doors ours adds', () => {
    bind('module-self');
    doc.getMap('atlas').set('module-a', copy({ builds: [] }, 0));
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 5000);
    harvestIntoAtlas({
      roomId: 'module-a', name: 'A', builds: [news], doors: [door, { doorId: 's', targetSeed: 'ssf://room#room=module-gone' }],
    });
    clock.mockRestore();
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-a') as { doors: object; builds: unknown };
    expect(Object.keys(published.doors)).toEqual(['n', 's']);
    expect(published.builds).toEqual([]);
  });

  it('is cleaned of what a peer made up, and refused when it is no short list', () => {
    doc.getMap('atlas').set('module-a', copy({ builds: [news, { ...news, crew: -1 }, 'x'] }, 0));
    doc.getMap('atlas').set('module-b', { ...copy({ builds: { length: 1 } }, 0), roomId: 'module-b' });
    doc.getMap('atlas').set('module-c', { ...copy({ builds: Array.from({ length: 1000 }, () => news) }, 0), roomId: 'module-c' });
    bind('module-self');
    expect(readAtlas()['module-a'].builds).toEqual([news]);
    expect(readAtlas()['module-b']).toBeUndefined();
    expect(readAtlas()['module-c']).toBeUndefined();
  });
});

describe('⚡ what a module uses and makes of power travels with the atlas', () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  const power = { use: 9000, make: 16000, shoreOff: ['e'] };
  const copy = (over: object, ahead: number) => ({
    roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + ahead, ...over,
  });

  it('is harvested, published and read elsewhere, and the later word counts', () => {
    bind('module-a');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [door] });
    pushAtlasToDoc();
    const published = doc.getMap('atlas').get('module-a');
    store.clear();
    const peer = new Y.Doc();
    peer.getMap('atlas').set('module-a', published);
    bindStationAtlasDoc(peer, { roomId: 'module-other', isPassagePublic: () => false });
    expect(readAtlas()['module-a'].power).toEqual({ ...power, at: expect.any(Number) });
    const later = { use: 20000, make: 16000, at: Date.now() + 1000 };
    peer.getMap('atlas').set('module-a', copy({ power: later }, 1000));
    expect(readAtlas()['module-a'].power).toEqual(later);
    // An older game in that room says nothing of it, and nonsense says no more.
    for (const over of [{}, { power: { use: -5, make: 'x' } }]) {
      peer.getMap('atlas').set('module-a', copy(over, 2000));
      expect(readAtlas()['module-a'].power).toEqual(later);
    }
  });

  it('is not published over a newer word of it', () => {
    bind('module-self');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 5000);
    harvestIntoAtlas({
      roomId: 'module-a', name: 'A', power: { use: 1, make: 1 }, doors: [door, { doorId: 's', targetSeed: 'ssf://room#room=module-gone' }],
    });
    clock.mockRestore();
    const older = [...store];
    doc.getMap('atlas').set('module-a', copy({ power: { ...power, at: now } }, 0));
    // (A game whose own list missed that.)
    for (const [k, v] of older) store.set(k, v);
    expect(readAtlas()['module-a'].power?.use).toBe(1);
    pushAtlasToDoc();
    expect(doc.getMap('atlas').get('module-a')).toMatchObject({ power });
  });

  it.each([
    ['the later word, from a room next door', 1000, { use: 5, make: 6 }],
    ['ours, where that is the later one', -5000, power],
  ])("a room kept loaded next door: %s counts", (_, ahead, counts) => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    doc.getMap('atlas').set('module-a', copy({ power: { use: 5, make: 6, at: Date.now() + ahead } }, ahead));
    expect(withSharedAtlasOf(doc, readAtlas(), 'module-a')['module-a'].power).toMatchObject(counts);
  });

  it('and one we never heard of is learned from it', () => {
    doc.getMap('atlas').set('module-a', copy({ power }, 0));
    expect(withSharedAtlasOf(doc, readAtlas(), 'module-a')['module-a'].power).toEqual(power);
  });

  /** A station A–B–C, as a player in B has it, and C's own document. */
  const inTheMiddle = () => {
    const doors = (...rooms: string[]) => rooms.map((roomId) => ({ doorId: roomId, targetSeed: `ssf://room#room=${roomId}` }));
    harvestIntoAtlas({ roomId: 'module-c', name: 'C', power, doors: doors('module-b') });
    bind('module-b');
    harvestIntoAtlas({ roomId: 'module-b', name: 'B', power, doors: doors('module-a', 'module-c') });
    pushAtlasToDoc();
    const c = new Y.Doc();
    const says = (told: object, ahead: number) => c.getMap('atlas').set('module-c', {
      roomId: 'module-c', name: 'C', doors: { 'module-b': { targetRoomId: 'module-b' } }, updatedAt: Date.now() + ahead, power: told,
    });
    const listen = () => notePowerInAtlas(withSharedAtlasOf(c, readAtlas(), 'module-c'));
    const inB = () => doc.getMap('atlas').get('module-c') as { power: unknown; updatedAt: number };
    return { says, listen, inB };
  };

  it('goes on from the room next door to the one beyond, with the date it had there, once', () => {
    const { says, listen, inB } = inTheMiddle();
    const told = { use: 25000, make: 16000, at: Date.now() + 2000 };
    says(told, 2000);
    listen();
    expect(inB().power).toEqual(told);
    expect(readAtlas()['module-c'].power).toEqual(told);
    const writes = vi.fn();
    doc.getMap('atlas').observe(writes);
    listen();
    expect(writes).not.toHaveBeenCalled();
    // A reads it off B's document, and its own older copy of C does not count.
    const { updatedAt } = inB();
    store.clear();
    const a = new Y.Doc();
    a.getMap('atlas').set('module-c', copy({ roomId: 'module-c', power: { ...power, at: 1000 } }, 0));
    bindStationAtlasDoc(a, { roomId: 'module-a', isPassagePublic: () => false });
    expect(updatedAt).toBeLessThan(Date.now() + 2000);
    expect(withSharedAtlasOf(doc, readAtlas(), 'module-b')['module-c'].power).toEqual(told);
  });

  it('is told on by a copy that is older in all else, and never by an older word in a newer copy', () => {
    const { says, listen, inB } = inTheMiddle();
    const told = { use: 25000, make: 16000, at: Date.now() + 2000 };
    says(told, -60_000);
    listen();
    expect(inB().power).toEqual(told);
    says({ use: 1, make: 1, at: 1000 }, 5000);
    listen();
    expect(inB().power).toEqual(told);
  });

  it('a later word in the room\'s atlas counts, even in a copy older than ours', () => {
    bind('module-self');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    const told = { use: 25000, make: 16000, at: Date.now() + 2000 };
    doc.getMap('atlas').set('module-a', copy({ name: 'Old', power: told }, -60_000));
    expect(readAtlas()['module-a']).toMatchObject({ name: 'A', power: told });
  });

  it('several rooms next door may be asked in any order', () => {
    inTheMiddle();
    const copies = [[25000, 300], [9000, 200]].map(([use, ahead]) => {
      const next = new Y.Doc();
      next.getMap('atlas').set('module-c', {
        roomId: 'module-c', name: 'C', updatedAt: Date.now() + ahead, power: { use, make: 16000, at: Date.now() + ahead },
        doors: { 'module-b': { targetRoomId: 'module-b' }, ...(ahead === 300 && { x: { targetRoomId: 'module-x' } }) },
      });
      return next;
    });
    for (const order of [copies, [...copies].reverse()]) {
      const seen = order.reduce((known, next) => withSharedAtlasOf(next, known, 'module-c'), readAtlas());
      expect(seen['module-c'].power?.use).toBe(25000);
      expect(Object.keys(seen['module-c'].doors)).toEqual(['module-b', 'x']);
    }
  });

  it('keeps its date while it stays the same, and one from a clock far ahead holds nothing up', () => {
    bind('module-a');
    const clock = vi.spyOn(Date, 'now');
    const at = (now: number, use: number) => {
      clock.mockReturnValue(now);
      harvestIntoAtlas({ roomId: 'module-a', name: 'A', power: { use, make: 16000 }, doors: [door] });
      return readAtlas()['module-a'].power?.at;
    };
    expect(at(10_000, 9000)).toBe(10_000);
    expect(at(20_000, 9000)).toBe(10_000);
    expect(at(30_000, 8000)).toBe(30_000);
    // (A clock set back.)
    expect(at(25_000, 7000)).toBe(30_001);
    clock.mockRestore();
    doc.getMap('atlas').set('module-a', copy({ power: { use: 1, make: 1, at: Date.now() + 1e12 } }, 1000));
    expect(readAtlas()['module-a'].power).toMatchObject({ use: 7000 });
  });

  it('and so does what it says of its air, but who is in it it says again', () => {
    bind('module-a');
    const clock = vi.spyOn(Date, 'now');
    const at = (now: number, air?: AirNews) => {
      clock.mockReturnValue(now);
      harvestIntoAtlas({ roomId: 'module-a', name: 'A', power: { use: 9000, make: 16000, ...(air && { air }) }, doors: [door] });
      const { at: when, air: said } = readAtlas()['module-a'].power!;
      expect(said).toEqual(air);
      return when;
    };
    const machines = { builtIn: 2, oxygen: 4, scrubs: 4, plants: 0, players: 0 };
    const crowd = { ...machines, players: 2 };
    const later = 10_000 + PLAYERS_TOLD_EVERY_MS;
    expect(at(5000)).toBe(5000);
    expect(at(10_000, machines)).toBe(10_000);
    expect(at(later, machines)).toBe(10_000);
    expect(at(later + 1000, crowd)).toBe(later + 1000);
    expect(at(later + 2000, crowd)).toBe(later + 1000);
    expect(at(2 * later, crowd)).toBe(2 * later);
    expect(at(2 * later + 1000, machines)).toBe(2 * later + 1000);
    // Plants make as much as the machines did.
    expect(at(2 * later + 2000, { ...machines, plants: 4 })).toBe(2 * later + 2000);
    clock.mockRestore();
  });
});

describe.each(['hydrogen', 'co2'] as const)('🔋🌫️ the last word on a module\'s %s travels with the atlas', (gas) => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  const power = { use: 9000, make: 16000, split: 4000, tank: 10_000 };
  const word = (rate: number, ago = 1000) => ({ held: 5000, hold: 10_000, rate, at: Date.now() - ago });
  const copy = (over: object, ahead: number) => ({
    roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + ahead, ...over,
  });
  const published = () => doc.getMap('atlas').get('module-a') as { hydrogen?: unknown; co2?: unknown; power?: unknown };
  const other = gas === 'co2' ? 'hydrogen' : 'co2';

  it('what a game works out is in its own list, in the room, and stays there through the next harvest', () => {
    bind('module-a');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    pushAtlasToDoc();
    expect(published()).not.toHaveProperty(gas);
    const said = word(2000);
    notePowerInAtlas({ 'module-a': { [gas]: said }, 'module-unheard-of': { [gas]: said } });
    expect(readAtlas()['module-a']).toMatchObject({ power, [gas]: said });
    expect(readAtlas()['module-a']).not.toHaveProperty(other);
    expect(readAtlas()['module-unheard-of']).toBeUndefined();
    expect(published()[gas]).toEqual(said);
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power: { ...power, use: 1000 }, doors: [door] });
    expect(readAtlas()['module-a'][gas]).toEqual(said);
    pushAtlasToDoc();
    expect(published()).toMatchObject({ power: { use: 1000 }, [gas]: said });
  });

  it.each([['a newer copy', 1000], ['an older copy', -60_000]])('of two the later counts, whichever copy has it: %s', (_, ahead) => {
    bind('module-self');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    const [first, later] = [word(2000, 5000), word(-3000, 1000)];
    doc.getMap('atlas').set('module-a', copy({ [gas]: later }, ahead));
    expect(readAtlas()['module-a'][gas]).toEqual(later);
    doc.getMap('atlas').set('module-a', copy({ [gas]: first }, ahead + 1000));
    expect(readAtlas()['module-a'][gas]).toEqual(later);
    expect(withSharedAtlasOf(doc, readAtlas(), 'module-a')['module-a'][gas]).toEqual(later);
    pushAtlasToDoc();
    expect(published()[gas]).toEqual(later);
    // Said again, it is no news.
    const writes = vi.fn();
    doc.getMap('atlas').observe(writes);
    notePowerInAtlas({ 'module-a': { [gas]: first } });
    pushAtlasToDoc();
    expect(writes).not.toHaveBeenCalled();
  });

  it('nonsense, and one from a clock far ahead, are not taken', () => {
    bind('module-self');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    for (const nonsense of ['full', { ...word(1), held: -5 }, { ...word(1), at: Date.now() + 1e12 }]) {
      doc.getMap('atlas').set('module-a', copy({ [gas]: nonsense }, 1000));
      expect(readAtlas()['module-a'][gas]).toBeUndefined();
    }
  });

  it('a word on one of them says nothing of the other', () => {
    bind('module-a');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', power, doors: [door] });
    const [first, later] = [word(2000, 5000), word(-3000, 1000)];
    notePowerInAtlas({ 'module-a': { [gas]: first } });
    notePowerInAtlas({ 'module-a': { [other]: later } });
    expect(readAtlas()['module-a']).toMatchObject({ [gas]: first, [other]: later });
    expect(published()).toMatchObject({ [gas]: first, [other]: later });
  });
});

describe('⛏️ whether a module is parked among the rocks travels with the atlas', () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  const RING = 'adrift:belt-ring/planet-sovereign:0';
  const harvest = (rocks?: string | null) => harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [door], ...(rocks !== undefined && { rocks }) });
  const published = () => doc.getMap('atlas').get('module-a') as { rocks?: { site: string | null; at: number } };

  it('as found by whoever is aboard, and nothing is said of a module that never was there', () => {
    bind('module-a');
    harvest(null);
    pushAtlasToDoc();
    expect(readAtlas()['module-a']).not.toHaveProperty('rocks');
    expect(published()).not.toHaveProperty('rocks');
    harvest(RING);
    pushAtlasToDoc();
    const said = readAtlas()['module-a'].rocks!;
    expect(said.site).toBe(RING);
    expect(published().rocks).toEqual(said);
    // The same again is no news, and neither is a look that could not tell.
    harvest(RING);
    harvest();
    expect(readAtlas()['module-a'].rocks).toEqual(said);
    // It has flown home.
    harvest(null);
    pushAtlasToDoc();
    expect(published().rocks).toEqual({ site: null, at: expect.any(Number) });
    expect(published().rocks!.at).toBeGreaterThan(said.at);
  });

  it('to games that were never aboard, and of two words the later counts', () => {
    bind('module-self');
    const copy = (rocks: unknown, ahead: number) => doc.getMap('atlas').set('module-a', {
      roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: Date.now() + ahead, rocks,
    });
    const [there, gone] = [{ site: RING, at: Date.now() - 5000 }, { site: null, at: Date.now() - 1000 }];
    copy(there, 0);
    expect(readAtlas()['module-a'].rocks).toEqual(there);
    copy(gone, 1000);
    expect(readAtlas()['module-a'].rocks).toEqual(gone);
    copy(there, 2000);
    expect(readAtlas()['module-a'].rocks).toEqual(gone);
    // A copy of a game that knows nothing of it takes nothing back.
    copy(undefined, 3000);
    expect(readAtlas()['module-a'].rocks).toEqual(gone);
    for (const nonsense of ['there', { site: 7, at: Date.now() }, { site: '', at: Date.now() }, { site: 'x'.repeat(200), at: Date.now() }, { site: RING, at: Date.now() + 1e12 }]) {
      copy(nonsense, 4000);
      expect(readAtlas()['module-a'].rocks).toEqual(gone);
    }
  });
});

describe('🪢 the last word on each of a module’s hoses travels with the atlas', () => {
  const ends: HoseOn['ends'] = [{ room: 'module-a', port: 0 }, { room: 'module-a-nbr', port: 1 }];
  const [open, shut] = [{ id: 'hose-1', at: 5, ends, carries: 'all', to: 1 }, { id: 'hose-1', at: 6, ends, carries: 'all', to: null }] as const;
  const copy = (updatedAt: number, ...hoses: HoseWord[]) => ({ ...shared('module-a', updatedAt), hoses });
  const published = () => doc.getMap('atlas').get('module-a') as { hoses?: HoseWord[]; updatedAt: number };
  const known = (updatedAt: number, ...hoses: HoseWord[]): void => {
    const before = new Y.Doc();
    before.getMap('atlas').set('module-a', copy(updatedAt, ...hoses));
    bindStationAtlasDoc(before, { roomId: 'module-other', isPassagePublic: () => false });
  };

  it.each([['as new', 100], ['older', 90], ['newer', 110]])('out of a copy that is %s, into ours', (_, at) => {
    known(100, open);
    const next = new Y.Doc();
    next.getMap('atlas').set('module-a', copy(at, shut));
    expect(withSharedAtlasOf(next, readAtlas(), 'module-a')['module-a'].hoses).toEqual([shut]);
    expect(readAtlas()['module-a'].hoses).toEqual([open]);
    bindStationAtlasDoc(next, { roomId: 'module-self', isPassagePublic: () => false });
    expect(readAtlas()['module-a'].hoses).toEqual([shut]);
  });

  it.each([['as new', 100], ['older', 90], ['newer', 110]])('and no earlier one out of a copy that is %s, which hears of ours', (_, at) => {
    known(100, shut);
    doc.getMap('atlas').set('module-a', copy(at, open));
    expect(withSharedAtlasOf(doc, readAtlas(), 'module-a')['module-a'].hoses).toEqual([shut]);
    bind();
    pushAtlasToDoc();
    expect([readAtlas()['module-a'].hoses, published().hoses]).toEqual([[shut], [shut]]);
    // (And that is that: it isn't said again and again.)
    const said = published().updatedAt;
    pushAtlasToDoc();
    expect(published().updatedAt).toBe(said);
  });

  it('out of a room next door that is kept loaded', () => {
    known(100, open);
    notePowerInAtlas({ 'module-a': { ...readAtlas()['module-a'], lastSeen: 50, hoses: [shut] } });
    expect(readAtlas()['module-a'].hoses).toEqual([shut]);
  });

  it('but in the room itself it is what its own records say, whatever a copy next door still has', () => {
    known(100, open);
    bind('module-a');
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', doors: [], hoses: [] });
    pushAtlasToDoc();
    notePowerInAtlas({ 'module-a': { lastSeen: Date.now() + 1000, hoses: [open] } });
    pushAtlasToDoc();
    expect([readAtlas()['module-a'].hoses, published().hoses]).toEqual([[], []]);
  });

  it('and out of a room next door each is later or nothing: which there are at all goes with the copy', () => {
    doc.getMap('atlas').set('module-a', copy(100, open));
    bind();
    notePowerInAtlas({ 'module-a': { lastSeen: 110, hoses: [] } });
    expect([readAtlas()['module-a'].hoses, published().hoses]).toEqual([[open], [open]]);
    doc.getMap('atlas').set('module-a', copy(110));
    expect(readAtlas()['module-a'].hoses).toEqual([]);
  });

  it('unless it is from further ahead than any honest clock, which nobody could ever shut again', () => {
    const ahead = { ...open, at: Date.now() + 1e12 };
    known(100, shut);
    for (const at of [90, 110]) {
      doc.getMap('atlas').set('module-a', copy(at, ahead, { ...shut, id: 'hose-2' }));
      expect(withSharedAtlasOf(doc, readAtlas(), 'module-a')['module-a'].hoses).not.toContainEqual(ahead);
      bind();
      notePowerInAtlas({ 'module-a': { lastSeen: at, hoses: [ahead] } });
      expect(readAtlas()['module-a'].hoses).not.toContainEqual(ahead);
    }
  });
});

describe('🔋 what a module can do with hydrogen, in the atlas', () => {
  const door = { doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' };
  const power = { use: 9000, make: 16000, split: 4000, tank: 10_000 };

  it('a fuel cell put in is news of the module\'s power', () => {
    bind('module-a');
    const at = (more: object) => {
      harvestIntoAtlas({ roomId: 'module-a', name: 'A', power: { ...power, ...more }, doors: [door] });
      return readAtlas()['module-a'].power;
    };
    const was = at({})!;
    expect(at({})).toEqual(was);
    expect(at({ fuelCells: 10_000 })).toMatchObject({ fuelCells: 10_000 });
    expect(at({ fuelCells: 10_000 })!.at).toBeGreaterThan(was.at!);
  });
});

describe('⚓ berths', () => {
  const ship = (transient: boolean, farDoor?: string) => ({ doorId: 'e', targetSeed: 'ssf://room#room=ship', transient, ...(farDoor && { farDoor }) });

  it('a docking both rooms tell of is one, a ship that only one tells of is half, and a gangway is none', () => {
    harvestIntoAtlas({ roomId: 'hub', name: 'Hub', doors: [ship(true, 'w'), { doorId: 'n', targetSeed: 'ssf://room#room=lab' }] });
    harvestIntoAtlas({ roomId: 'lab', name: 'Lab', doors: [{ doorId: 's', targetSeed: 'ssf://room#room=hub' }] });
    expect(berthsIn(readAtlas())).toEqual([{ both: false, ends: [{ roomId: 'hub', doorId: 'e' }], names: 'ship' }]);
    harvestIntoAtlas({ roomId: 'ship', name: 'Ship', doors: [{ doorId: 'w', targetSeed: 'ssf://room#room=hub', transient: true, farDoor: 'e' }] });
    const berths = berthsIn(readAtlas());
    expect(berths).toHaveLength(1);
    expect(berths[0].both).toBe(true);
    expect(berths[0].ends).toEqual(expect.arrayContaining([{ roomId: 'hub', doorId: 'e' }, { roomId: 'ship', doorId: 'w' }]));
  });
});

describe('🚪 where tubes meet a module', () => {
  const door = { doorId: 'east', targetSeed: 'ssf://room#room=module-new', wall: 'x+' as const, lateral: 1, farDoor: 'd:1', farWall: 'x-' as const, farLateral: 0, transient: false };
  const back = { doorId: 'd:1', targetSeed: 'ssf://room#room=home', wall: 'x-' as const, lateral: 0, farDoor: 'east', farWall: 'x+' as const, farLateral: 1, transient: false };

  it('knows the doors of a module nobody has been in from the rooms beside it', () => {
    harvestIntoAtlas({ roomId: 'home', name: 'HOME', doors: [door] });
    expect(joinedDoorsOf(readAtlas(), 'module-new')).toEqual([{ wall: 'x-', lateral: 0 }]);
    expect(joinedDoorsOf(readAtlas(), 'home')).toEqual([{ wall: 'x+', lateral: 1 }]);
    // Its own word and its neighbour's are one door.
    harvestIntoAtlas({ roomId: 'module-new', name: 'NEW', doors: [back] });
    expect(joinedDoorsOf(readAtlas(), 'module-new')).toEqual([{ wall: 'x-', lateral: 0 }]);
    expect(joinedDoorsOf(readAtlas(), 'nowhere')).toEqual([]);
    // Made longer since: its door is elsewhere along the wall, and still one.
    harvestIntoAtlas({ roomId: 'module-new', name: 'NEW', dims: { cols: 2, rows: 3 }, doors: [{ ...back, lateral: -3 }] });
    expect(joinedDoorsOf(readAtlas(), 'module-new')).toEqual([{ wall: 'x-', lateral: -3 }]);
  });
});

describe('🔭 cupola gossip edges (issue 219, review)', () => {
  it('refuses a cross-axis pair', () => {
    doc.getMap('atlas').set('module-x', {
      roomId: 'module-x', name: 'X', doors: { n: { targetRoomId: 'module-nbr' } },
      cupola: ['x-', 'y-'], updatedAt: Date.now() - 1000,
    });
    bind('module-self');
    expect(readAtlas()['module-x']).toBeUndefined();
  });

  it("adds the cupola we know to an older client's copy that is as new as ours", () => {
    harvestIntoAtlas({ roomId: 'module-a', name: 'A', cupola: ['y-'], doors: [{ doorId: 'n', targetSeed: 'ssf://room#room=module-nbr' }] });
    const ours = readAtlas()['module-a'];
    doc.getMap('atlas').set('module-a', {
      roomId: 'module-a', name: 'A', doors: { n: { targetRoomId: 'module-nbr' } }, updatedAt: ours.lastSeen + 1000,
    });
    bind('module-self');
    expect((doc.getMap('atlas').get('module-a') as { cupola?: unknown }).cupola).toEqual(['y-']);
  });
});

describe("#231 P6b — a public room's seed carries no node cards (#272 review round 11)", () => {
  const card = (nodeId: string) => ({ nodeId, ck: 'Y2s=', kxPk: 'ab', issuedAt: 100, sig: 'ff' });
  const seedOf = (hints: unknown[]) => btoa(JSON.stringify({
    v: 2, roomId: 'module-self', roomKeyB64: 'a2V5', wtUrl: '', certHashesB64: ['c'], memberHints: hints, issuedAt: 5,
  }));

  it('publishes the stored seed only once passage is public, and then with every card struck', () => {
    // A pass minted while the room was private carries the members' cards,
    // and the atlas keeps the room's seed as that pass had it.
    const seed = seedOf([
      { irohNodeId: 'me', nodeCard: card('me') },
      { irohNodeId: 'them', irohRelayUrls: ['https://relay'], nodeCard: card('them') },
    ]);
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', seed, doors: [{ doorId: 'd:1', targetSeed: '#room=module-nbr' }] });
    let publicNow = false;
    bindStationAtlasDoc(doc, { roomId: 'module-self', isPassagePublic: () => publicNow });
    const published = () => doc.getMap('atlas').get('module-self') as { seed?: string } | undefined;
    expect(published()).toBeDefined();
    expect(published()!.seed).toBeUndefined();
    // The room's passage goes public: the seed travels, cards struck, routes
    // and the room key kept …
    publicNow = true;
    pushAtlasToDoc();
    const out = JSON.parse(atob(published()!.seed!));
    expect(out.memberHints).toEqual([{ irohNodeId: 'me' }, { irohNodeId: 'them', irohRelayUrls: ['https://relay'] }]);
    expect(out.roomKeyB64).toBe('a2V5');
    // … and still names the room, so the helm's own berth seed (the doc's
    // copy, pulled back over the stored one) and a visitor's both reach it.
    expect(roomIdFromSeed(published()!.seed!)).toBe('module-self');
    expect(roomIdFromSeed(readAtlas()['module-self'].seed!)).toBe('module-self');
  });

  it("publishes a docked pass as a door's seed with every card struck, while private and once public (round 12)", () => {
    // A module docked with a private pass: the pass, cards and all, is the
    // door's address in the doors doc and the door's seed in the atlas. Door
    // seeds travel whatever the posture, so they travel with the route alone,
    // before and after the room's own passage goes public.
    const seedFor = (roomId: string, hints: unknown[]) => btoa(JSON.stringify({
      v: 2, roomId, roomKeyB64: 'a2V5', wtUrl: '', certHashesB64: ['c'], memberHints: hints, issuedAt: 5,
    }));
    const dock = seedFor('module-dock', [{ irohNodeId: 'host', irohRelayUrls: ['https://relay'], nodeCard: card('host') }, { irohNodeId: 'bare' }]);
    const route = [{ irohNodeId: 'host', irohRelayUrls: ['https://relay'] }, { irohNodeId: 'bare' }];
    harvestIntoAtlas({ roomId: 'module-self', name: 'SELF', seed: seedOf([{ irohNodeId: 'me', nodeCard: card('me') }]), doors: [{ doorId: 'd:bay', targetSeed: dock }] });
    let publicNow = false;
    bindStationAtlasDoc(doc, { roomId: 'module-self', isPassagePublic: () => publicNow });
    const published = () => doc.getMap('atlas').get('module-self') as { seed?: string; doors: Record<string, { targetSeed?: string; targetRoomId: string }> };
    // Private: the door's seed travels, cards struck and route kept; the room's own seed does not.
    expect(published().seed).toBeUndefined();
    expect(published().doors['d:bay'].targetRoomId).toBe('module-dock');
    expect(JSON.parse(atob(published().doors['d:bay'].targetSeed!)).memberHints).toEqual(route);
    expect(roomIdFromSeed(published().doors['d:bay'].targetSeed!)).toBe('module-dock');
    // Public: both seeds travel, neither with a card.
    publicNow = true;
    pushAtlasToDoc();
    expect(JSON.parse(atob(published().seed!)).memberHints).toEqual([{ irohNodeId: 'me' }]);
    expect(JSON.parse(atob(published().doors['d:bay'].targetSeed!)).memberHints).toEqual(route);
    expect(JSON.parse(atob(published().doors['d:bay'].targetSeed!)).roomKeyB64).toBe('a2V5');
  });
});
