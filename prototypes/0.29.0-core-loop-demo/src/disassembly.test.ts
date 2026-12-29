/**
 * 🔧 Taking a module apart (#192): which modules a room's robots may take off
 * the station, the start and the end of the job in the room doc, and a module
 * taken apart leaving every map.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  bindStationAtlasDoc, atlasComponents, dismantleInAtlas, dismantledRoomIds, freeGateNumber, harvestIntoAtlas, isDismantled,
  noteRoomSeed, ownValue, pushAtlasToDoc, readAtlas, seedAtlasDefaults, sharedRoomsNaming, stationGates, visibleAtlas,
  withSharedAtlasOf, MAX_DISMANTLED, MAX_DOORS_PER_ENTRY, MAX_ENTRIES, type AtlasEntry,
} from './stationAtlas';
import { disassemblyCandidates, doorsJoinedTo, ownerIsMe, removalBlocker, type CandidateInput } from './disassembly';
import { endTakingApart, modulesToTakeApart, startTakingApart, stillJoined, takenApartFrom } from './disassemblyDoc';
import { bindDoorsDoc, readDoor, writeDoorPairing, writeDoorTombstone, type DoorRecord } from './doorsDoc';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { getPlayerId } from './identity';
import { getIdentityPub } from './keypair';
import { noMaterials, type DoorBuild } from './moduleBuild';
import { bindModuleBuildDoc, builtModules, readRoomBuilds } from './moduleBuildDoc';
import { newsOf, type BuildNews } from './moduleBuildNews';
import { apartBill, apartSteps, moduleBill } from './moduleSize';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { madeRoomId, type Deed } from './roomDeed';
import { beginDeed, giveDeed } from './roomDeedDoc';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const seed = (room: string) => `ssf://room#room=${room}`;
const MIN = 60_000;

beforeEach(() => store.clear());

// ── Which modules can come off ───────────────────────────────────────────────

const pairing = (room: string, over: Partial<Extract<DoorRecord, { paired: true }>> = {}): DoorRecord => ({
  paired: true, connectedRoomAddress: seed(room), ...over,
});

/** HUB (here) — GARDEN by a gangway (east), LAB by a gangway (west), a ship
 *  docked at the south door, and a north door undocked from SHED. */
function hub(me = 'p-me'): Map<string, DoorRecord> {
  harvestIntoAtlas({
    roomId: 'room-a', name: 'HUB',
    doors: [
      { doorId: 'east', targetSeed: seed('room-b'), transient: false },
      { doorId: 'west', targetSeed: seed('room-c'), transient: false },
      { doorId: 'south', targetSeed: seed('ship-1'), transient: true },
    ],
    owner: { id: me },
  });
  harvestIntoAtlas({
    roomId: 'room-b', name: 'GARDEN', dims: { cols: 3, rows: 2 },
    doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }],
    owner: { id: me },
  });
  harvestIntoAtlas({
    roomId: 'room-c', name: 'LAB',
    doors: [{ doorId: 'east', targetSeed: seed('room-a'), transient: false }],
    owner: { id: 'p-sam', name: 'Sam' },
  });
  return new Map<string, DoorRecord>([
    ['east', pairing('room-b')],
    ['west', pairing('room-c')],
    ['south', pairing('ship-1', { transient: true })],
    ['north', { paired: false, retiredAddress: seed('shed') }],
    ['d:dock', pairing('ship-2', { segments: [{ kind: 'dock' }, { kind: 'dock' }] as never })],
  ]);
}

const input = (doors: Map<string, DoorRecord>, over: Partial<CandidateInput> = {}): CandidateInput => ({
  atlas: readAtlas(), hereRoomId: 'room-a', doors, playerId: 'p-me', welcomeRoomId: 'room-a', ...over,
});

describe('what a room can take apart', () => {
  it('lists the modules joined by a gangway, never a docked ship or an undocked door', () => {
    const list = disassemblyCandidates(input(hub()));
    expect(list.map((c) => [c.roomId, c.doorId, c.dims, c.blocked])).toEqual([
      ['room-b', 'east', { cols: 3, rows: 2 }, null],
      ['room-c', 'west', { cols: 2, rows: 2 }, 'it belongs to Sam'],
    ]);
  });

  it('lists a docked module that is yours or was built at the port, and lets no one guess at its owner', () => {
    const doors = hub();
    const skiff = (owner?: { id: string } | null) => harvestIntoAtlas({
      roomId: 'ship-1', name: 'SKIFF', dims: { cols: 1, rows: 3 }, doors: [{ doorId: 'n', targetSeed: seed('room-a'), transient: true }],
      ...(owner !== undefined && { owner }),
    });
    const listed = () => disassemblyCandidates(input(doors)).find((c) => c.roomId === 'ship-1');
    skiff({ id: 'p-sam' });
    expect(listed()).toBeUndefined();
    skiff({ id: 'p-me' });
    expect(listed()).toMatchObject({ doorId: 'south', doorIds: ['south'], dims: { cols: 1, rows: 3 }, blocked: null });
    // A visitor's ship nobody ever claimed is no module of this room's, and
    // not for its owner to take apart either.
    skiff(null);
    expect(listed()).toBeUndefined();
    const unowned = "it is only docked here, and its owner can't be told";
    expect(removalBlocker(input(doors), 'ship-1')).toBe(unowned);
    // The robots here built this one at the port: listed, whoever has it now.
    doors.set('south', pairing('ship-1', { transient: true, farDims: { cols: 1, rows: 3 } }));
    expect(listed()?.blocked).toBe(unowned);
    skiff({ id: 'p-me' });
    expect(listed()?.blocked).toBeNull();
    // Known by the size it was built at until someone has been inside.
    doors.set('d:new', pairing('room-n', { farDims: { cols: 2, rows: 4 } }));
    expect(disassemblyCandidates(input(doors)).find((c) => c.roomId === 'room-n'))
      .toMatchObject({ dims: { cols: 2, rows: 4 }, blocked: "its layout isn't known yet; step inside it once" });
  });

  it('keeps the welcome room, and asks to see inside a module whose owner is unknown', () => {
    const doors = hub();
    expect(removalBlocker(input(doors, { welcomeRoomId: 'room-b' }), 'room-b')).toBe("it is the station's welcome room");
    // A module whose layout the atlas doesn't hold (never learned, or
    // evicted): what else it is joined to is unknown.
    doors.set('d:shed', pairing('room-s'));
    expect(removalBlocker(input(doors), 'room-s')).toBe("its layout isn't known yet; step inside it once");
    // A stub (named by a neighbour's door, never seen from inside) is no better.
    harvestIntoAtlas({ roomId: 'room-z', name: 'ZED', doors: [{ doorId: 'n', targetSeed: seed('room-s') }] });
    expect(readAtlas()['room-s']?.doors).toEqual({});
    expect(removalBlocker(input(doors), 'room-s')).toBe("its layout isn't known yet; step inside it once");
    doors.delete('d:shed');
    harvestIntoAtlas({ roomId: 'room-d', name: 'SHED', doors: [{ doorId: 'w', targetSeed: seed('room-a') }] });
    // A harvest without an owner keeps it unknown, even for a module this
    // install minted: its deed may have changed hands since.
    expect(removalBlocker(input(doors), 'room-d')).toBe("its owner isn't known yet; step inside it once");
    // No verified owner (none, or the legacy marker): this room's owner may.
    harvestIntoAtlas({ roomId: 'room-d', name: 'SHED', doors: [{ doorId: 'w', targetSeed: seed('room-a') }], owner: null });
    expect(removalBlocker(input(doors), 'room-d')).toBeNull();
    harvestIntoAtlas({ roomId: 'room-d', name: 'SHED', doors: [{ doorId: 'w', targetSeed: seed('room-a') }], owner: { id: 'Local-Clone' } });
    expect(removalBlocker(input(doors), 'room-d')).toBeNull();
  });

  it('takes apart a module of yours from before a new player id, by your identity key', () => {
    const doors = hub();
    const KEY = 'k'.repeat(43);
    // LAB as harvested: owned by an old player id of ours, whose players
    // entry carried this install's identity key.
    harvestIntoAtlas({
      roomId: 'room-c', name: 'LAB',
      doors: [{ doorId: 'east', targetSeed: seed('room-a'), transient: false }],
      owner: { id: 'p-old', name: 'Ada', key: KEY },
    });
    expect(removalBlocker(input(doors, { identityPub: KEY }), 'room-c')).toBeNull();
    // Read again before LAB's players map synced (the owner's id alone): the
    // key the atlas knew still counts.
    harvestIntoAtlas({
      roomId: 'room-c', name: 'LAB',
      doors: [{ doorId: 'east', targetSeed: seed('room-a'), transient: false }],
      owner: { id: 'p-old' },
    });
    expect(removalBlocker(input(doors, { identityPub: KEY }), 'room-c')).toBeNull();
    // Another key, or none here: someone else's.
    expect(removalBlocker(input(doors, { identityPub: 'j'.repeat(43) }), 'room-c')).toBe('it belongs to Ada');
    expect(removalBlocker(input(doors), 'room-c')).toBe('it belongs to Ada');
    // As the deed check reads it: the player id alone, or the key; never the
    // legacy marker, whatever key a peer pinned on it.
    expect(ownerIsMe({ id: 'p-me' }, { playerId: 'p-me' })).toBe(true);
    expect(ownerIsMe({ id: 'p-old' }, { playerId: 'p-me', identityPub: '' })).toBe(false);
    expect(ownerIsMe({ id: 'Local-Clone', key: KEY }, { playerId: 'p-me', identityPub: KEY })).toBe(false);
  });

  it('takes apart no module whose signed deed says that it is another’s, or can’t be read', () => {
    const doors = hub();
    const blocked = (owner: string | null | undefined, roomId = 'room-b', more: Partial<Deed> = {}) => removalBlocker(input(doors, {
      identityPub: 'my-key',
      deedOf: (id) => (id !== roomId || owner === undefined ? null : { owner, lines: [], head: '', since: 0, over: 0, ended: new Map(), ...more }),
    }), roomId);
    expect(blocked(undefined)).toBeNull(); // from before deeds
    expect(blocked('my-key')).toBeNull();
    expect(blocked('their-key')).toBe('it belongs to someone else');
    expect(blocked(null)).toBe('a newer version of the game wrote in its deed whose it is');
    expect(blocked(null, 'room-b', { lacks: 'acme' })).toMatch(/^the book of the company that had it isn't known here yet/);
    expect(blocked('my-key', 'room-b', { co: { id: 'acme', by: 'line' } })).toMatch(/^it belongs to a company/); // also for who keeps it
    // Whoever the station says it is.
    expect(blocked('my-key', 'room-c')).toBe('it belongs to Sam');
    // One that was made with a deed, as long as nobody here has seen that.
    const made = madeRoomId('my-key', 'salt');
    for (const owner of [{ id: 'p-me' }, null]) {
      harvestIntoAtlas({ roomId: made, name: 'ATTIC', doors: [{ doorId: 'east', targetSeed: seed('room-a'), transient: false }], owner });
      expect(blocked(undefined, made)).toBe("its deed isn't known here yet; step inside it once");
      expect(blocked('my-key', made)).toBeNull();
      expect(blocked('their-key', made)).toBe('it belongs to someone else');
    }
  });

  it('reads a neighbour named like an Object property as a module it knows nothing of', () => {
    const doors = new Map<string, DoorRecord>([['east', pairing('constructor')], ['west', pairing('toString')]]);
    const unknown = "its layout isn't known yet; step inside it once";
    expect(disassemblyCandidates(input(doors)).map((c) => [c.roomId, c.name, c.blocked])).toEqual([
      ['constructor', 'Module', unknown],
      ['toString', 'Module', unknown],
    ]);
  });

  it('takes apart a module seen from inside with no doors of its own', () => {
    const doors = hub();
    // HUB's record is the only one of its gangway to SHED (a pairing may be
    // recorded on one side only).
    harvestIntoAtlas({
      roomId: 'room-a', name: 'HUB',
      doors: [
        { doorId: 'east', targetSeed: seed('room-b'), transient: false },
        { doorId: 'west', targetSeed: seed('room-c'), transient: false },
        { doorId: 'south', targetSeed: seed('ship-1'), transient: true },
        { doorId: 'up', targetSeed: seed('room-s'), transient: false },
      ],
      owner: { id: 'p-me' },
    });
    doors.set('up', pairing('room-s'));
    // Named only by that door, SHED is a stub: what else it joins is unknown.
    expect(removalBlocker(input(doors), 'room-s')).toBe("its layout isn't known yet; step inside it once");
    // Seen from inside, it records no doors: known, and it hangs off HUB alone.
    harvestIntoAtlas({ roomId: 'room-s', name: 'SHED', doors: [], owner: { id: 'p-me' } });
    expect(readAtlas()['room-s']?.doors).toEqual({});
    expect(removalBlocker(input(doors), 'room-s')).toBeNull();
    expect(disassemblyCandidates(input(doors)).find((c) => c.roomId === 'room-s')?.blocked).toBeNull();
  });

  it('takes apart only a module that hangs off this room alone', () => {
    const doors = hub();
    // GARDEN gains a gangway to POOL: taking it apart would cut POOL off.
    harvestIntoAtlas({
      roomId: 'room-b', name: 'GARDEN',
      doors: [
        { doorId: 'west', targetSeed: seed('room-a'), transient: false },
        { doorId: 'north', targetSeed: seed('room-p'), transient: false },
      ],
      owner: { id: 'p-me' },
    });
    harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [] });
    expect(removalBlocker(input(doors), 'room-b')).toBe('it is still joined to POOL');
    // A pairing only the far room recorded counts too.
    harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: [{ doorId: 'west', targetSeed: seed('room-a') }], owner: { id: 'p-me' } });
    harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [{ doorId: 's', targetSeed: seed('room-b'), transient: false }] });
    expect(removalBlocker(input(doors), 'room-b')).toBe('it is still joined to POOL');
    // A ship docked at it.
    harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [] });
    harvestIntoAtlas({
      roomId: 'room-b', name: 'GARDEN',
      doors: [
        { doorId: 'west', targetSeed: seed('room-a'), transient: false },
        { doorId: 'south', targetSeed: seed('ship-9'), transient: true },
      ],
      owner: { id: 'p-me' },
    });
    expect(removalBlocker(input(doors), 'room-b')).toBe('a ship is docked at it');
  });

  it("reads a joint the atlas let go of from this room doc's shared atlas", () => {
    const now = vi.spyOn(Date, 'now');
    try {
      // More rooms seen first-hand than the atlas keeps, then this station.
      for (let i = 0; i < MAX_ENTRIES; i++) {
        now.mockReturnValue(1_000_000 + i);
        harvestIntoAtlas({ roomId: `walk-${i}`, name: `W${i}`, doors: [] });
      }
      now.mockReturnValue(2_000_000);
      const doors = hub();
      // POOL's record is the only one of its gangway to GARDEN, published
      // in this room's doc by a visitor who came through POOL.
      const doc = new Y.Doc();
      const shared = doc.getMap('atlas');
      shared.set('room-p', {
        roomId: 'room-p', name: 'POOL', doors: { s: { targetRoomId: 'room-b', transient: false } }, updatedAt: 1_500_000,
      });
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      // The atlas heard of it there, and let it go among the rooms seen
      // first-hand: by the atlas alone GARDEN hangs off HUB.
      expect(readAtlas()['room-p']).toBeUndefined();
      expect(removalBlocker(input(doors), 'room-b')).toBeNull();
      // The room doc still has it (HUB's own record, published there too,
      // is the joint the end seals).
      expect(sharedRoomsNaming('room-b')?.filter((n) => n.roomId !== 'room-a'))
        .toEqual([{ roomId: 'room-p', name: 'POOL', berth: false }]);
      const withShared = input(doors, { namedBy: sharedRoomsNaming });
      expect(removalBlocker(withShared, 'room-b')).toBe('it is still joined to POOL');
      expect(disassemblyCandidates(withShared).find((c) => c.roomId === 'room-b')?.blocked).toBe('it is still joined to POOL');
      // A record of ours newer than that copy, read whole, says what POOL's
      // doors are now (its gangway leads elsewhere): that copy is passed over.
      now.mockReturnValue(2_000_100);
      harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [{ doorId: 's', targetSeed: seed('room-q'), transient: false }] });
      expect(removalBlocker(withShared, 'room-b')).toBeNull();
      // A ship's berth there is a ship docked at it (heard of, and let go
      // of at once among the rooms seen first-hand).
      shared.set('ship-9', {
        roomId: 'ship-9', name: 'SKIFF', doors: { port: { targetRoomId: 'room-b', transient: true } }, updatedAt: 1_900_000,
      });
      expect(readAtlas()['ship-9']).toBeUndefined();
      expect(removalBlocker(input(doors, { namedBy: sharedRoomsNaming }), 'room-b')).toBe('a ship is docked at it');
      // More records than one read walks (a peer's junk) could hide one.
      doc.transact(() => {
        for (let i = 0; i < 4096; i++) shared.set(`junk-${i}`, i);
      });
      expect(sharedRoomsNaming('room-b')).toBeNull();
      expect(removalBlocker(input(doors, { namedBy: sharedRoomsNaming }), 'room-b'))
        .toBe("this room's shared atlas can't all be read; it has too many records");
    } finally {
      now.mockRestore();
    }
  });

  it("waits while the module's own record may have left a joint out", () => {
    const doors = hub();
    const gangways = (n: number) => Array.from({ length: n }, (_, i) => ({
      doorId: `g${i}`, targetSeed: seed('room-a'), transient: false,
    }));
    // GARDEN's record holds as many doors as the atlas keeps of a room's:
    // one to another room could be among those left out.
    harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: gangways(MAX_DOORS_PER_ENTRY + 1), owner: { id: 'p-me' } });
    expect(Object.keys(readAtlas()['room-b'].doors)).toHaveLength(MAX_DOORS_PER_ENTRY);
    expect(removalBlocker(input(doors), 'room-b')).toBe("its doors can't all be read; it has too many");
    // One fewer, and it is read whole.
    harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: gangways(MAX_DOORS_PER_ENTRY - 1), owner: { id: 'p-me' } });
    expect(removalBlocker(input(doors), 'room-b')).toBeNull();
  });

  it("waits while this room's doors can't all be read", () => {
    const doors = hub();
    // A capped read (more records than a snapshot keeps, which a peer could
    // have flooded) may leave out a door to the module: one the end would
    // leave unsealed, or a berth to it.
    const capped = "this room's doors can't all be read; it has too many door records";
    const partial = input(doors, { doorsPartial: true });
    expect(removalBlocker(partial, 'room-b')).toBe(capped);
    expect(disassemblyCandidates(partial)[0]).toMatchObject({ roomId: 'room-b', blocked: capped });
    // What the module itself says still comes first.
    expect(removalBlocker(partial, 'room-c')).toBe('it belongs to Sam');
    // Read whole, it can come off.
    expect(removalBlocker(input(doors, { doorsPartial: false }), 'room-b')).toBeNull();
    // So with the room's building records: what a job has done can't be told.
    expect(removalBlocker(input(doors, { jobsPartial: true }), 'room-b'))
      .toBe("this room's building records can't all be read; it has too many");
  });

  it('seals every door of this room joined to the module, a berth among them', () => {
    const doors = hub();
    doors.set('d:2', pairing('room-b', { transient: true }));
    expect(doorsJoinedTo(input(doors), 'room-b')).toEqual([
      { doorId: 'd:2', address: seed('room-b') },
      { doorId: 'east', address: seed('room-b') },
    ]);
    expect(disassemblyCandidates(input(doors))[0]).toMatchObject({ roomId: 'room-b', doorIds: ['d:2', 'east'], blocked: null });
    expect(doorsJoinedTo(input(doors), 'shed')).toEqual([]);
  });
});

// ── The job in the room doc ──────────────────────────────────────────────────

describe('taking a module apart', () => {
  const T0 = 1_766_000_000_000;
  const GARDEN = { cols: 3, rows: 2 };
  let doc: Y.Doc;

  /** A room's docs bound to `d`, as main.ts binds them on a join. */
  const bind = (d: Y.Doc) => {
    bindFurnitureDoc(d);
    bindRobotDoc(d);
    bindModuleBuildDoc(d);
    bindDoorsDoc(d);
    bindStationAtlasDoc(d, { roomId: 'room-a', isPassagePublic: () => false });
  };
  const job = () => readRoomBuilds().builds[0]?.record as DoorBuild | undefined;
  /** Everything the room doc says, to tell whether anything was written. */
  const all = () => JSON.stringify(['doors', 'moduleBuild', 'atlas'].map((m) => doc.getMap(m).toJSON()));

  /** HUB as its owner's game has it, with one construction robot. */
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const doors = hub(getPlayerId());
    bind(doc = new Y.Doc());
    for (const [id, record] of doors) doc.getMap('doors').set(id, record);
    writeFurnitureItem({ id: 'd1', kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    writeRobotConfig('d1', { routine: 'build' });
    return () => vi.useRealTimers();
  });

  it('puts the robots to it where the module hangs, as large as it is', () => {
    expect(modulesToTakeApart('room-a').map((m) => [m.name, m.blocked])).toEqual([['GARDEN', null], ['LAB', 'it belongs to Sam']]);
    expect(startTakingApart('room-a', 'room-b')).toBeNull();
    expect(readRoomBuilds().builds).toHaveLength(1);
    expect(readRoomBuilds().builds[0]).toMatchObject({ state: 'working', crew: ['d1'] });
    expect(job()).toMatchObject({
      kind: 'apart', roomId: 'room-b', name: 'GARDEN', doorId: 'east', dims: GARDEN, steps: apartSteps(GARDEN), back: moduleBill(GARDEN),
      pairing: { connectedRoomAddress: seed('room-b'), farDims: GARDEN },
    });
    // Until the last of it is off, the module is on the station.
    expect(readDoor('east')?.paired).toBe(true);
    expect(startTakingApart('room-a', 'room-b')).toMatch(/already being taken apart/);
  });

  it('works at the door asked for, where two of them lead to the module', () => {
    writeDoorPairing('d:2', seed('room-b'));
    expect(startTakingApart('room-a', 'room-b', 'east')).toBeNull();
    expect(job()?.doorId).toBe('east');
  });

  it('starts on none that this player gave away, though the station has not heard of it', () => {
    const garden = new Y.Doc();
    garden.getMap('players').set(getPlayerId(), { keyB64: getIdentityPub() });
    garden.getMap('roomInfo').set('owner', getPlayerId());
    beginDeed(garden, 'room-b');
    expect(modulesToTakeApart('room-a')[0].blocked).toBeNull();
    giveDeed(garden, 'room-b', 'k'.repeat(43));
    expect(modulesToTakeApart('room-a')[0].blocked).toBe('it belongs to someone else');
    expect(startTakingApart('room-a', 'room-b')).toBe('it belongs to someone else');
    expect(readRoomBuilds().builds).toEqual([]);
  });

  it('starts on none that can not come off, or is not there', () => {
    const before = all();
    expect(startTakingApart('room-a', 'room-c')).toBe('it belongs to Sam');
    expect(startTakingApart('room-a', 'shed')).toBe('it is not joined to this room any more');
    expect(all()).toBe(before);
  });

  it("lands the sealed doors, the job's end, its materials and the tombstone in one update of the room doc", () => {
    writeDoorPairing('d:2', seed('room-b'), { transient: true });
    startTakingApart('room-a', 'room-b');
    vi.setSystemTime(T0 + 200 * MIN);
    expect(builtModules()).toEqual([job()]);
    const before = Y.encodeStateAsUpdate(doc);
    const updates: Uint8Array[] = [];
    doc.on('update', (u: Uint8Array) => updates.push(u));
    expect(endTakingApart('room-a', job()!)).toBeNull();
    expect(updates).toHaveLength(1);
    // A reload, or a visitor, that has that update has all of it; one that
    // hasn't has none.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, before);
    bindModuleBuildDoc(peer);
    expect([readRoomBuilds().builds.length, readRoomBuilds().stock]).toEqual([1, noMaterials()]);
    expect(peer.getMap('atlas').get('room-b')).not.toHaveProperty('dismantledAt');
    Y.applyUpdate(peer, updates[0]);
    expect(peer.getMap('doors').get('east')).toMatchObject({ paired: false });
    expect(peer.getMap('doors').get('d:2')).toMatchObject({ paired: false });
    expect([readRoomBuilds().builds.length, readRoomBuilds().stock]).toEqual([0, moduleBill(GARDEN)]);
    expect(peer.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: Date.now(), doors: {} });
    expect(readAtlas()['room-b']).toBeUndefined();
  });

  it('gives back what the module is built of by the end, where its own room made it longer meanwhile', () => {
    startTakingApart('room-a', 'room-b');
    expect(job()?.back).toEqual(moduleBill(GARDEN));
    const longer = { cols: 5, rows: 2 };
    harvestIntoAtlas({
      roomId: 'room-b', name: 'GARDEN', dims: longer, doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }], owner: { id: getPlayerId() },
    });
    vi.setSystemTime(T0 + 200 * MIN);
    expect(endTakingApart('room-a', job()!)).toBeNull();
    expect(readRoomBuilds().stock).toEqual(moduleBill(longer));
  });

  it('takes the fuel tanks on it off first, and gives back what they are built of by the end', () => {
    const tank = { side: 'ridge', across: 3, long: 12, along: 0 } as const;
    const garden = (over: object) => harvestIntoAtlas({
      roomId: 'room-b', name: 'GARDEN', dims: GARDEN, doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }], owner: { id: getPlayerId() }, ...over,
    });
    garden({ tanks: [tank] });
    expect(modulesToTakeApart('room-a')[0].outside).toEqual([tank]);
    startTakingApart('room-a', 'room-b');
    expect(job()).toMatchObject({ steps: apartSteps(GARDEN, [tank]), back: apartBill(GARDEN, [tank]) });
    // Someone in there had one more put on before word of it came.
    const both = [tank, { ...tank, side: 'floor' as const }];
    garden({ tanks: both });
    vi.setSystemTime(T0 + 200 * MIN);
    expect(endTakingApart('room-a', job()!)).toBeNull();
    expect(readRoomBuilds().stock).toEqual(apartBill(GARDEN, both));
  });

  it('says how much ice went in there whose water goes with it', () => {
    const garden = (power?: object) => harvestIntoAtlas({
      roomId: 'room-b', name: 'GARDEN', dims: GARDEN, doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }], owner: { id: getPlayerId() },
      ...(power && { power: { use: 1, make: 1, ...power } }),
    });
    garden();
    expect(modulesToTakeApart('room-a')[0].ice).toBe(0);
    garden({ water: { brought: 34, pools: [] } });
    expect(modulesToTakeApart('room-a')[0]).toMatchObject({ ice: 34, crated: 0 });
    // 📦 …and how much is in the crates there.
    garden({ crated: 45 });
    expect(modulesToTakeApart('room-a')[0]).toMatchObject({ ice: 0, crated: 45 });
  });

  it('waits for what its own robots are at', () => {
    const at = (kind: BuildNews['kind']) => {
      harvestIntoAtlas({
        roomId: 'room-b', name: 'GARDEN', doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }], owner: { id: getPlayerId() },
        builds: [{ kind, roomId: 'room-b', name: 'x', steps: [1, 1, 1, 1], done: 0, reach: 4, crew: 1, asOf: Date.now() }],
      });
      return startTakingApart('room-a', 'room-b');
    };
    expect([at('longer'), at('tanks'), at('tanksOff')]).toEqual(['its end cap is off', 'tanks are being built on it', 'its tanks are being taken off']);
  });

  it('is told to whoever would change that module meanwhile', () => {
    expect(takenApartFrom('room-b')).toBeNull();
    startTakingApart('room-a', 'room-b');
    harvestIntoAtlas({ roomId: 'room-a', name: 'HUB', doors: [], builds: readRoomBuilds().builds.map(newsOf) });
    expect([takenApartFrom('room-b'), takenApartFrom('room-c')]).toEqual(['it is being taken apart from HUB', null]);
  });

  it('leaves the module on the station while something new holds it there', () => {
    startTakingApart('room-a', 'room-b');
    // Someone joined POOL to it while the robots worked.
    harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [{ doorId: 's', targetSeed: seed('room-b'), transient: false }] });
    vi.setSystemTime(T0 + 200 * MIN);
    const before = all();
    expect(endTakingApart('room-a', job()!)).toBe('it is still joined to POOL');
    expect(all()).toBe(before);
    // POOL gone again, the robots' work still stands.
    harvestIntoAtlas({ roomId: 'room-p', name: 'POOL', doors: [] });
    expect(endTakingApart('room-a', job()!)).toBeNull();
  });

  it('is of a module that is still there: undocked, or its door joined to another, it is not', () => {
    startTakingApart('room-a', 'room-b');
    const it = job()!;
    expect(stillJoined(it)).toBe(true);
    writeDoorPairing('east', seed('room-n'));
    expect(stillJoined(it)).toBe(false);
    writeDoorTombstone('east', seed('room-b'));
    expect(stillJoined(it)).toBe(false);
  });

  it('knows a module of yours by your identity key, back on a fresh player id', () => {
    harvestIntoAtlas({
      roomId: 'room-c', name: 'LAB', doors: [{ doorId: 'east', targetSeed: seed('room-a'), transient: false }],
      owner: { id: 'p-old', name: 'Ada', key: getIdentityPub() },
    });
    expect(startTakingApart('room-a', 'room-c')).toBeNull();
  });

  it('ends nothing on a read of the doors that may have left one out', () => {
    startTakingApart('room-a', 'room-b');
    vi.setSystemTime(T0 + 200 * MIN);
    doc.transact(() => {
      for (let i = 0; i < 600; i++) doc.getMap('doors').set(`d:junk-${i}`, pairing('elsewhere'));
    });
    const before = all();
    expect(endTakingApart('room-a', job()!)).toMatch(/doors can't all be read/);
    expect(all()).toBe(before);
  });
});

// ── Off the station and out of every map ─────────────────────────────────────

describe('a module taken apart', () => {
  it('leaves the maps, its doors with it, and the station shrinks', () => {
    hub();
    expect(atlasComponents(readAtlas()).find((c) => c.has('room-a'))?.has('room-b')).toBe(true);
    dismantleInAtlas('room-b', 1000);
    const atlas = readAtlas();
    expect(atlas['room-b']).toBeUndefined();
    // GARDEN's stale record of the gangway is gone too, and HUB's door to it.
    expect(Object.values(atlas['room-a'].doors).map((d) => d.targetRoomId)).not.toContain('room-b');
    expect(atlasComponents(atlas).some((c) => c.has('room-b'))).toBe(false);
    // The bundled default station never brings it back.
    expect(seedAtlasDefaults([{ roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } } }])).toBe(0);
    expect(readAtlas()['room-b']).toBeUndefined();
  });

  it('stays off the maps and reaches the station when the store cannot take it', () => {
    hub();
    const doc = new Y.Doc();
    bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
    const ls = globalThis.localStorage as { setItem: (k: string, v: string) => void };
    const setItem = ls.setItem;
    ls.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      dismantleInAtlas('room-b', 1000);
      // Not saved (the store is full)…
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBeUndefined();
      // …yet this install's maps drop it for the session,
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(isDismantled('room-b')).toBe(true);
      expect([...dismantledRoomIds()]).toEqual(['room-b']);
      // the station's other visitors get it,
      expect(doc.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: 1000, doors: {} });
      // and so does the next room doc this install joins.
      const next = new Y.Doc();
      bindStationAtlasDoc(next, { roomId: 'room-c', isPassagePublic: () => false });
      expect(next.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: 1000 });
    } finally {
      ls.setItem = setItem;
    }
    // The first push once the store takes writes again saves it, as ours.
    pushAtlasToDoc();
    expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b']).toMatchObject({ dismantledAt: 1000, dismantledHere: true });
    expect(readAtlas()['room-b']).toBeUndefined();
  });

  it('leaves a room or door named like an Object property an ordinary entry', () => {
    // As the stored atlas parses: `__proto__` an own key, room and door alike.
    const atlas = JSON.parse(`{
      "__proto__": {"roomId": "__proto__", "name": "PROTO", "doors": {"east": {"targetSeed": "", "targetRoomId": "room-y"}}, "lastSeen": 1},
      "room-y": {"roomId": "room-y", "name": "Y", "doors": {
        "__proto__": {"targetSeed": "", "targetRoomId": "__proto__"},
        "south": {"targetSeed": "", "targetRoomId": "room-x"}}, "lastSeen": 1},
      "room-x": {"roomId": "room-x", "name": "GONE", "doors": {}, "dismantledAt": 5, "lastSeen": 5}
    }`) as Record<string, AtlasEntry>;
    const seen = visibleAtlas(atlas);
    expect(Object.keys(seen).sort()).toEqual(['__proto__', 'room-y']);
    expect(seen['constructor']).toBeUndefined();
    expect(Object.keys(seen['room-y'].doors)).toEqual(['__proto__']);
    expect(seen['room-y'].doors['__proto__'].targetRoomId).toBe('__proto__');
    expect(atlasComponents(seen).find((c) => c.has('room-y'))?.has('__proto__')).toBe(true);
  });

  /** HUB (here) joined by a gangway (east) to a module whose room id is `__proto__`. */
  function protoHub(): void {
    harvestIntoAtlas({
      roomId: 'room-a', name: 'HUB', doors: [{ doorId: 'east', targetSeed: seed('__proto__'), transient: false }], owner: { id: 'p-me' },
    });
    harvestIntoAtlas({
      roomId: '__proto__', name: 'PROTO', doors: [{ doorId: 'west', targetSeed: seed('room-a'), transient: false }], owner: { id: 'p-me' },
    });
  }
  const stored = () => JSON.parse(store.get('ssf-station-atlas')!) as Record<string, AtlasEntry>;

  it('saves a module named like an Object property, and its tombstone, as ordinary entries', () => {
    protoHub();
    expect(Object.keys(stored())).toContain('__proto__');
    expect(atlasComponents(readAtlas()).find((c) => c.has('room-a'))?.has('__proto__')).toBe(true);
    // Taken apart: the tombstone is saved, not only held for the session.
    dismantleInAtlas('__proto__', 1000);
    expect(Object.keys(stored())).toContain('__proto__');
    expect(ownValue(stored(), '__proto__')).toMatchObject({ dismantledAt: 1000, dismantledHere: true });
    expect(isDismantled('__proto__')).toBe(true);
    expect(Object.keys(readAtlas())).not.toContain('__proto__');
    expect(Object.values(readAtlas()['room-a'].doors).map((d) => d.targetRoomId)).not.toContain('__proto__');
  });

  it('keeps a tombstone heard of for a module named like an Object property', () => {
    hub();
    const doc = new Y.Doc();
    doc.getMap('atlas').set('__proto__', { roomId: '__proto__', name: 'PROTO', doors: {}, dismantledAt: 5, updatedAt: 10 });
    bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
    expect(isDismantled('__proto__')).toBe(true);
    expect(ownValue(stored(), '__proto__')).toMatchObject({ dismantledAt: 5 });
    // Older gossip of the module, doors and all, does not bring it back.
    const old = new Y.Doc();
    old.getMap('atlas').set('__proto__', {
      roomId: '__proto__', name: 'PROTO', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: 8,
    });
    bindStationAtlasDoc(old, { roomId: 'room-a', isPassagePublic: () => false });
    expect(Object.keys(readAtlas())).not.toContain('__proto__');
  });

  it('reads a module named like an Object property as gone in a far room doc read for its gates', () => {
    protoHub();
    dismantleInAtlas('__proto__', 5);
    // A far doc still holding HUB's door to it, and the module with a gate.
    const far = new Y.Doc();
    far.getMap('atlas').set('room-a', { roomId: 'room-a', name: 'HUB', doors: { east: { targetRoomId: '__proto__' } }, updatedAt: 1 });
    far.getMap('atlas').set('__proto__', {
      roomId: '__proto__', name: 'PROTO', doors: { west: { targetRoomId: 'room-a' } }, gates: { south: 1 }, updatedAt: 1,
    });
    const merged = withSharedAtlasOf(far, readAtlas(), 'room-a');
    expect(Object.keys(merged)).not.toContain('__proto__');
    expect(Object.values(merged['room-a'].doors).map((d) => d.targetRoomId)).not.toContain('__proto__');
    expect(stationGates(merged, 'room-a')).toEqual([]);
    // A copy written after the job ended (someone stood inside it since)
    // brings it back.
    far.getMap('atlas').set('__proto__', {
      roomId: '__proto__', name: 'PROTO', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: Date.now() + 1000,
    });
    expect(ownValue(withSharedAtlasOf(far, readAtlas(), 'room-a'), '__proto__')?.doors)
      .toMatchObject({ west: { targetRoomId: 'room-a' } });
  });

  it('travels through the shared atlas, and older gossip cannot bring it back', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      hub();
      const doc = new Y.Doc();
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      // An older copy of GARDEN, doors and all, sits in the doc.
      const before = doc.getMap('atlas').get('room-b') as { updatedAt: number };
      expect(before.updatedAt).toBe(1_000_000);
      now.mockReturnValue(1_000_500);
      dismantleInAtlas('room-b', 1_000_400);
      const shared = doc.getMap('atlas').get('room-b') as { dismantledAt?: number; doors: object; updatedAt: number };
      expect(shared).toMatchObject({ dismantledAt: 1_000_400, doors: {} });
      expect(shared.updatedAt).toBeGreaterThan(before.updatedAt);
      // Another install learns it from the doc.
      store.clear();
      harvestIntoAtlas({ roomId: 'room-a', name: 'HUB', doors: [{ doorId: 'east', targetSeed: seed('room-b') }] });
      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc));
      bindStationAtlasDoc(doc2, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      // A stale copy gossiped afterwards (stamped before the job ended).
      doc2.getMap('atlas').set('room-b', { roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: 1_000_100 });
      expect(readAtlas()['room-b']).toBeUndefined();
      // Someone standing inside it later is first-hand proof it is there.
      now.mockReturnValue(1_002_000);
      harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: [{ doorId: 'west', targetSeed: seed('room-a') }], owner: { id: 'p-me' } });
      expect(readAtlas()['room-b']).toBeDefined();
    } finally {
      now.mockRestore();
    }
  });

  it('reads as gone in a far room doc read for its gates', () => {
    hub();
    const doc = new Y.Doc();
    // A doc still holding GARDEN from before, with a gate.
    doc.getMap('atlas').set('room-b', {
      roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, gates: { south: 4 }, updatedAt: 1,
    });
    dismantleInAtlas('room-b', 5);
    const merged = withSharedAtlasOf(doc, readAtlas(), 'room-a');
    expect(merged['room-b']).toBeUndefined();
    expect(Object.values(merged['room-a'].doors).map((d) => d.targetRoomId)).not.toContain('room-b');
    // Read from the module itself: the old copy is still gone…
    expect(withSharedAtlasOf(doc, readAtlas(), 'room-b')['room-b']).toBeUndefined();
    // …and a copy written after the job ended (someone stood inside it since)
    // brings it back, as the pull from the doc would.
    doc.getMap('atlas').set('room-b', {
      roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: Date.now() + 1000,
    });
    expect(withSharedAtlasOf(doc, readAtlas(), 'room-b')['room-b']?.doors).toMatchObject({ west: { targetRoomId: 'room-a' } });
  });

  it('reads as gone in a far room doc read for its gates when the store cannot take it', () => {
    hub();
    // A far doc still holding HUB and GARDEN from before, GARDEN with gate 1.
    const far = new Y.Doc();
    far.getMap('atlas').set('room-a', { roomId: 'room-a', name: 'HUB', doors: { east: { targetRoomId: 'room-b' } }, updatedAt: 1 });
    far.getMap('atlas').set('room-b', {
      roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, gates: { south: 1 }, updatedAt: 1,
    });
    const ls = globalThis.localStorage as { setItem: (k: string, v: string) => void };
    const setItem = ls.setItem;
    ls.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      dismantleInAtlas('room-b', 5);
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBeUndefined();
      // The far doc brings back neither the module nor its gate.
      const merged = withSharedAtlasOf(far, readAtlas(), 'room-a');
      expect(merged['room-b']).toBeUndefined();
      expect(stationGates(merged, 'room-a')).toEqual([]);
      expect(freeGateNumber(merged, 'room-a', {})).toBe(1);
      expect(withSharedAtlasOf(far, readAtlas(), 'room-b')['room-b']).toBeUndefined();
    } finally {
      ls.setItem = setItem;
    }
    pushAtlasToDoc();
    expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b']).toMatchObject({ dismantledAt: 5, dismantledHere: true });
    expect(withSharedAtlasOf(far, readAtlas(), 'room-b')['room-b']).toBeUndefined();
  });

  it('wins a tie with the copy it replaces, at the six-hour ceiling', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      now.mockReturnValue(T);
      hub();
      // A copy of GARDEN stamped at the bound every reader enforces (a peer
      // six hours ahead) sits in the doc.
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, owner: { id: 'p-me' }, updatedAt: CEILING,
      });
      const before = Y.encodeStateAsUpdate(doc);
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      // Taken apart: its stamp can only tie that copy's, and it goes out anyway.
      dismantleInAtlas('room-b', T);
      const shared = doc.getMap('atlas').get('room-b') as { dismantledAt?: number; doors: object; updatedAt: number };
      expect(shared).toMatchObject({ dismantledAt: T, updatedAt: CEILING });
      expect(shared.doors).toEqual({});
      // Another install holding that copy at the same stamp…
      store.clear();
      hub();
      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, before);
      bindStationAtlasDoc(doc2, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']?.lastSeen).toBe(CEILING);
      // …reads it as gone in the doc read for its gates, and takes the
      // tombstone when it arrives.
      expect(withSharedAtlasOf(doc, readAtlas(), 'room-b')['room-b']).toBeUndefined();
      Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc));
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(isDismantled('room-b')).toBe(true);
    } finally {
      now.mockRestore();
    }
  });

  it('goes out over a live copy as new as it, without that copy\'s doors', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      hub();
      // A tombstone learned with the module's gates…
      const tomb = new Y.Doc();
      tomb.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: {}, gates: { south: 4 }, owner: { id: 'p-me' }, dismantledAt: 1_000_100, updatedAt: 1_000_200,
      });
      bindStationAtlasDoc(tomb, { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      expect(tomb.getMap('atlas').get('room-b')).toMatchObject({ updatedAt: 1_000_200 });
      // …meets, in another room's doc, a copy of GARDEN as new as it and
      // with no gates: the tombstone wins, and joins nothing.
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: 1_000_200,
      });
      bindStationAtlasDoc(doc, { roomId: 'room-c', isPassagePublic: () => false });
      const shared = doc.getMap('atlas').get('room-b') as { dismantledAt?: number; doors: object };
      expect(shared.dismantledAt).toBe(1_000_100);
      expect(shared.doors).toEqual({});
      expect(isDismantled('room-b')).toBe(true);
    } finally {
      now.mockRestore();
    }
  });

  it('stands in the doc against a live copy of ours as new as it', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      hub();
      const tombstone = {
        roomId: 'room-b', name: 'GARDEN', doors: {}, owner: { id: 'p-me' }, dismantledAt: 1_000_100, updatedAt: 1_000_200,
      };
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', tombstone);
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      // Another tab of this install, sharing its store, wrote a live copy at
      // the same stamp meanwhile: with doors, then with none but its gates.
      const relive = (over: object) => {
        const stored = JSON.parse(store.get('ssf-station-atlas')!);
        const { dismantledAt: _gone, ...live } = stored['room-b'];
        stored['room-b'] = { ...live, lastSeen: 1_000_200, ...over };
        store.set('ssf-station-atlas', JSON.stringify(stored));
      };
      relive({ doors: { west: { targetSeed: seed('room-a'), targetRoomId: 'room-a' } } });
      pushAtlasToDoc();
      expect(doc.getMap('atlas').get('room-b')).toEqual(tombstone);
      relive({ doors: {}, gates: { south: 4 } });
      pushAtlasToDoc();
      expect(doc.getMap('atlas').get('room-b')).toEqual(tombstone);
    } finally {
      now.mockRestore();
    }
  });

  it('comes back for good once someone stands inside it, even past a tombstone at the six-hour ceiling', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      now.mockReturnValue(T);
      hub();
      // A peer six hours ahead took GARDEN apart: its tombstone sits in
      // HUB's doc at the bound every reader enforces.
      const D = CEILING - 100;
      const hubDoc = new Y.Doc();
      hubDoc.getMap('atlas').set('room-b', { roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: D, updatedAt: CEILING });
      const before = Y.encodeStateAsUpdate(hubDoc);
      bindStationAtlasDoc(hubDoc, { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      // Someone steps into GARDEN by an old pass, its own doc still empty.
      // The harvest of the room they stand in names the tombstone it beats,
      // and can only tie its stamp at the ceiling.
      const garden = new Y.Doc();
      bindStationAtlasDoc(garden, { roomId: 'room-b', isPassagePublic: () => false });
      harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: [{ doorId: 'west', targetSeed: seed('room-a') }], owner: { id: 'p-me' } });
      pushAtlasToDoc();
      expect(readAtlas()['room-b']).toMatchObject({ revives: D, lastSeen: CEILING });
      expect(garden.getMap('atlas').get('room-b')).toMatchObject({ revives: D, updatedAt: CEILING });
      // Back in HUB, whose doc still holds the tombstone at that stamp: the
      // module stays, and its copy goes out over the tombstone.
      bindStationAtlasDoc(hubDoc, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']?.doors).toMatchObject({ west: { targetRoomId: 'room-a' } });
      const shared = hubDoc.getMap('atlas').get('room-b') as { dismantledAt?: number; revives?: number; updatedAt: number };
      expect(shared.dismantledAt).toBeUndefined();
      expect(shared).toMatchObject({ revives: D, updatedAt: CEILING });
      // A doc read for its gates that still holds the tombstone agrees.
      const far = new Y.Doc();
      Y.applyUpdate(far, before);
      expect(withSharedAtlasOf(far, readAtlas(), 'room-b')['room-b']?.doors).toMatchObject({ west: { targetRoomId: 'room-a' } });
      // Another install holding the tombstone at that same stamp takes the
      // copy when it arrives.
      store.clear();
      hub();
      const other = new Y.Doc();
      Y.applyUpdate(other, before);
      bindStationAtlasDoc(other, { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      Y.applyUpdate(other, Y.encodeStateAsUpdate(hubDoc));
      expect(isDismantled('room-b')).toBe(false);
      expect(readAtlas()['room-b']).toMatchObject({ revives: D });
      // Taking it apart again still takes it off, and the old copy can't
      // bring it back from that.
      dismantleInAtlas('room-b', T + 5000);
      expect(readAtlas()['room-b']).toBeUndefined();
      bindStationAtlasDoc(hubDoc, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(hubDoc.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: T + 5000 });
    } finally {
      now.mockRestore();
    }
  });

  it('goes by the later of two removals tied at the six-hour ceiling', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      now.mockReturnValue(T);
      hub();
      // GARDEN was taken apart (FIRST), brought back by someone standing
      // inside it (a copy naming FIRST), and taken apart again (SECOND): all
      // three stamped at the bound every reader enforces, so they tie.
      const FIRST = T - 5000;
      const SECOND = T - 1000;
      const tomb = (at: number) => ({ roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: at, updatedAt: CEILING });
      const revived = {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, revives: FIRST, updatedAt: CEILING,
      };
      const docWith = (value: object) => {
        const doc = new Y.Doc();
        doc.getMap('atlas').set('room-b', value);
        return doc;
      };
      bindStationAtlasDoc(docWith(tomb(FIRST)), { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      // A doc read for its gates, given the later removal, goes by it: the
      // copy from between the two does not bring the module back.
      const given = { ...readAtlas(), 'room-b': { roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: SECOND, lastSeen: CEILING } };
      expect(withSharedAtlasOf(docWith(revived), given, 'room-b')['room-b']).toBeUndefined();
      // The pull takes the later removal over the one we hold…
      bindStationAtlasDoc(docWith(tomb(SECOND)), { roomId: 'room-a', isPassagePublic: () => false });
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBe(SECOND);
      // …so the copy from between the two cannot bring the module back,
      const stale = docWith(revived);
      bindStationAtlasDoc(stale, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(stale.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: SECOND });
      // and the push puts it over the first removal where a doc still holds that.
      const old = docWith(tomb(FIRST));
      bindStationAtlasDoc(old, { roomId: 'room-c', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      expect(old.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: SECOND, updatedAt: CEILING });
    } finally {
      now.mockRestore();
    }
  });

  it('lets no removal dated past the bound outrank a later one at the ceiling', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      const FAR = CEILING + 1_000_000_000;
      now.mockReturnValue(T);
      hub();
      const docWith = (value: object) => {
        const doc = new Y.Doc();
        doc.getMap('atlas').set('room-b', value);
        return doc;
      };
      // GARDEN taken apart, tied at the ceiling.
      bindStationAtlasDoc(docWith({ roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: T - 1000, updatedAt: CEILING }), {
        roomId: 'room-a', isPassagePublic: () => false,
      });
      // A peer plants a removal dated far ahead at that same stamp, then a copy
      // that names it as the removal it brought GARDEN back from: both refused.
      bindStationAtlasDoc(docWith({ roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: FAR, updatedAt: CEILING }), {
        roomId: 'room-a', isPassagePublic: () => false,
      });
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBe(T - 1000);
      const revived = docWith({
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, revives: FAR, updatedAt: CEILING,
      });
      bindStationAtlasDoc(revived, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(withSharedAtlasOf(revived, readAtlas(), 'room-b')['room-b']).toBeUndefined();
      // Any copy naming a removal dated past the bound is refused whole.
      revived.getMap('atlas').set('room-x', {
        roomId: 'room-x', name: 'SHED', doors: { east: { targetRoomId: 'room-a' } }, revives: FAR, updatedAt: T,
      });
      expect(readAtlas()['room-x']).toBeUndefined();
      // Dated at the bound itself, a removal is taken like any other.
      bindStationAtlasDoc(docWith({ roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: CEILING, updatedAt: CEILING }), {
        roomId: 'room-a', isPassagePublic: () => false,
      });
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBe(CEILING);
    } finally {
      now.mockRestore();
    }
  });

  it('keeps a later removal of its own that ties the saved one at the ceiling, when the store cannot take it', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      const FIRST = T - 5000;
      const SECOND = T - 1000;
      now.mockReturnValue(T);
      hub();
      // GARDEN's first removal reached us at the six-hour ceiling, and was saved.
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', { roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: FIRST, updatedAt: CEILING });
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      const ls = globalThis.localStorage as { setItem: (k: string, v: string) => void };
      const setItem = ls.setItem;
      ls.setItem = () => { throw new Error('QuotaExceededError'); };
      try {
        // Our robots take it apart again (someone brought it back meanwhile)
        // while the store is full: the later removal can only tie the saved
        // one's stamp, and it stands.
        dismantleInAtlas('room-b', SECOND);
        expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBe(FIRST);
        expect(doc.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: SECOND });
        const next = new Y.Doc();
        bindStationAtlasDoc(next, { roomId: 'room-c', isPassagePublic: () => false });
        expect(next.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: SECOND });
      } finally {
        ls.setItem = setItem;
      }
      // Once the store takes writes again, a copy from between the two
      // removals cannot bring the module back, and the later one is saved, as ours.
      const stale = new Y.Doc();
      stale.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, revives: FIRST, updatedAt: CEILING,
      });
      bindStationAtlasDoc(stale, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b']).toMatchObject({ dismantledAt: SECOND, dismantledHere: true });
      expect(stale.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: SECOND });
    } finally {
      now.mockRestore();
    }
  });

  it('names the later of two removals tied at the ceiling when someone stands inside it', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const T = 1_000_000;
      const CEILING = T + 6 * 60 * 60 * 1000;
      const FIRST = T - 5000;
      const SECOND = T - 1000;
      now.mockReturnValue(T);
      hub();
      const tomb = (at: number) => ({ roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: at, updatedAt: CEILING });
      const first = new Y.Doc();
      first.getMap('atlas').set('room-b', tomb(FIRST));
      bindStationAtlasDoc(first, { roomId: 'room-a', isPassagePublic: () => false });
      // Someone steps into GARDEN by an old pass. Its own doc gets the later
      // removal, tied at the ceiling, while the store is full: the store
      // still holds the first.
      const garden = new Y.Doc();
      bindStationAtlasDoc(garden, { roomId: 'room-b', isPassagePublic: () => false });
      const ls = globalThis.localStorage as { setItem: (k: string, v: string) => void };
      const setItem = ls.setItem;
      ls.setItem = () => { throw new Error('QuotaExceededError'); };
      try {
        garden.getMap('atlas').set('room-b', tomb(SECOND));
      } finally {
        ls.setItem = setItem;
      }
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b'].dismantledAt).toBe(FIRST);
      const withSecond = Y.encodeStateAsUpdate(garden);
      // The harvest of the room they stand in names the later removal, the
      // one that would otherwise take the module back.
      harvestIntoAtlas({ roomId: 'room-b', name: 'GARDEN', doors: [{ doorId: 'west', targetSeed: seed('room-a') }], owner: { id: 'p-me' } });
      pushAtlasToDoc();
      expect(readAtlas()['room-b']).toMatchObject({ revives: SECOND, lastSeen: CEILING });
      expect(garden.getMap('atlas').get('room-b')).toMatchObject({ revives: SECOND, updatedAt: CEILING });
      // Another install holding the later removal at that stamp takes the copy.
      store.clear();
      hub();
      const other = new Y.Doc();
      Y.applyUpdate(other, withSecond);
      bindStationAtlasDoc(other, { roomId: 'room-a', isPassagePublic: () => false });
      expect(isDismantled('room-b')).toBe(true);
      Y.applyUpdate(other, Y.encodeStateAsUpdate(garden));
      expect(isDismantled('room-b')).toBe(false);
      expect(readAtlas()['room-b']).toMatchObject({ revives: SECOND });
    } finally {
      now.mockRestore();
    }
  });

  it('a seed handed over later does not bring it back', () => {
    hub();
    dismantleInAtlas('room-b', 5);
    noteRoomSeed('room-b', 'GARDEN', seed('room-b'));
    expect(readAtlas()['room-b']).toBeUndefined();
    expect(isDismantled('room-b')).toBe(true);
    expect(isDismantled('room-a')).toBe(false);
    expect([...dismantledRoomIds()]).toEqual(['room-b']);
    // Still this install's own tombstone, kept for good.
    expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b']).toMatchObject({ dismantledAt: 5, dismantledHere: true });
  });

  it('stays gone however many rooms are visited after', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      hub();
      now.mockReturnValue(1_000_500);
      dismantleInAtlas('room-b', 1_000_400);
      // More first-hand rooms than the atlas keeps.
      for (let i = 0; i < MAX_ENTRIES + 6; i++) {
        now.mockReturnValue(1_001_000 + i);
        harvestIntoAtlas({ roomId: `walk-${i}`, name: `W${i}`, doors: [] });
      }
      expect(isDismantled('room-b')).toBe(true);
      // A room doc still holding GARDEN from before the job ended.
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: 1_000_000,
      });
      bindStationAtlasDoc(doc, { roomId: 'walk-0', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(withSharedAtlasOf(doc, readAtlas(), 'room-b')['room-b']).toBeUndefined();
    } finally {
      now.mockRestore();
    }
  });

  it('stays gone however many modules are taken apart after, here or elsewhere', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      hub();
      now.mockReturnValue(1_000_500);
      dismantleInAtlas('room-b', 1_000_400);
      // More modules taken apart here since than the pool keeps of others'…
      const more = MAX_DISMANTLED + 6;
      for (let i = 0; i < more; i++) {
        now.mockReturnValue(1_001_000 + i);
        dismantleInAtlas(`mod-${i}`, 1_001_000 + i);
      }
      // …and as many heard of from a room doc.
      const gossip = new Y.Doc();
      for (let i = 0; i < more; i++) {
        gossip.getMap('atlas').set(`far-${i}`, {
          roomId: `far-${i}`, name: `F${i}`, doors: {}, dismantledAt: 1_002_000 + i, updatedAt: 1_002_000 + i,
        });
      }
      now.mockReturnValue(1_003_000);
      bindStationAtlasDoc(gossip, { roomId: 'room-a', isPassagePublic: () => false });
      // Every module this install took apart is still held as gone; the
      // ones heard of fill the pool.
      expect(isDismantled('room-b')).toBe(true);
      for (let i = 0; i < more; i++) expect(isDismantled(`mod-${i}`)).toBe(true);
      const stored = JSON.parse(store.get('ssf-station-atlas')!) as Record<string, { dismantledHere?: true }>;
      expect(Object.keys(stored).filter((rid) => rid.startsWith('far-'))).toHaveLength(MAX_DISMANTLED);
      // Only this install's own are marked, and the mark never goes out.
      expect(Object.keys(stored).filter((rid) => stored[rid].dismantledHere).sort())
        .toEqual(['room-b', ...Array.from({ length: more }, (_, i) => `mod-${i}`)].sort());
      expect(gossip.getMap('atlas').get('room-b')).toMatchObject({ dismantledAt: 1_000_400 });
      expect(gossip.getMap('atlas').get('room-b')).not.toHaveProperty('dismantledHere');
      // A room doc still holding GARDEN from before the job ended.
      const doc = new Y.Doc();
      doc.getMap('atlas').set('room-b', {
        roomId: 'room-b', name: 'GARDEN', doors: { west: { targetRoomId: 'room-a' } }, updatedAt: 1_000_000,
      });
      bindStationAtlasDoc(doc, { roomId: 'room-a', isPassagePublic: () => false });
      expect(readAtlas()['room-b']).toBeUndefined();
      expect(withSharedAtlasOf(doc, readAtlas(), 'room-b')['room-b']).toBeUndefined();
      // Taken apart again elsewhere since (a newer tombstone): still ours to keep.
      gossip.getMap('atlas').set('room-b', { roomId: 'room-b', name: 'GARDEN', doors: {}, dismantledAt: 1_002_900, updatedAt: 1_002_950 });
      bindStationAtlasDoc(gossip, { roomId: 'room-a', isPassagePublic: () => false });
      expect(JSON.parse(store.get('ssf-station-atlas')!)['room-b']).toMatchObject({ dismantledAt: 1_002_900, dismantledHere: true });
    } finally {
      now.mockRestore();
    }
  });
});

// ── Who takes a module apart ─────────────────────────────────────────────────

/**
 * A module off the station can't be put back, so taking one apart is the
 * room's deed holder's (main.ts's authority split), never every venture
 * shareholder's: dockingBuild.test.ts has that. What main.ts and the screens
 * feed the check these tests cannot run, so they read the source, as
 * roomOwner.test.ts does for #142's.
 */
const source = (file: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), 'utf8');
const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  expect(start, `${from} not found`).toBeGreaterThan(-1);
  const end = text.indexOf(to, start + from.length);
  expect(end, `${to} not found after ${from}`).toBeGreaterThan(start);
  return text.slice(start, end);
};

describe('whose a module is (source scan)', () => {
  it("reads an owner id the atlas can't carry as no owner, never keeping a former one", () => {
    const harvest = between(source('main.ts'), 'const ownerValue: unknown = sync.doc.getMap("roomInfo").get("owner");', 'pushAtlasToDoc();');
    expect(harvest).toContain('...(overwritten ? {} : { owner: ownerId ? cleanAtlasOwner({ id: ownerId, name: ownerName, key: ownerKey }) ?? null : null }),');
    // Left as it was only while the line that names the owner is not what the
    // room's signed deed says.
    expect(harvest).toContain('const overwritten = deedOwner !== undefined && deedOwner !== ownerKey;');
  });

  it('knows your modules by your identity key, as the deed check does', () => {
    // Harvested with the owner's key from the players map, never the legacy
    // marker's (plainOwnerKey looks nothing up for it; roomDeedDoc.test.ts).
    const harvest = between(source('main.ts'), 'const ownerValue: unknown = sync.doc.getMap("roomInfo").get("owner");', 'pushAtlasToDoc();');
    expect(harvest).toContain('const ownerId = legacyOwnerMarker(rawOwner) ? "" : rawOwner;');
    expect(harvest).toContain('const ownerKey = plainOwnerKey(sync.doc);');
    // Matched on the plan card too.
    expect(source('world.ts')).toContain('identityPub: () => getIdentityPub(),');
    expect(source('devices.ts')).toContain("identityPub: () => stationPlanDeps.identityPub?.() ?? '',");
    expect(source('stationPlanView.ts')).toContain(
      "if (ownerIsMe(m.owner, { playerId: this.deps.playerId(), identityPub: this.deps.identityPub() })) return 'You';",
    );
  });

  it('is the raw deed check, refused while a leave is under way', () => {
    const gate = between(source('main.ts'), 'setRoomDeedCheck(() => {', '\n  });');
    expect(gate).toContain('currentRoomDeedIsMine()');
    expect(gate).not.toContain('ownsOrMay');
    const leaving = gate.indexOf('if (roomLeavesUnderWay > 0) return false;');
    expect(leaving).toBeGreaterThan(-1);
    expect(leaving).toBeLessThan(gate.indexOf('if (!yjsSync)'));
  });
});

describe('off the holotable too (source scan)', () => {
  it("lists no module taken apart among the station's ships", () => {
    const deps = between(source('devices.ts'), 'stationPlanView = new StationPlanView({', '});');
    expect(deps).toContain('dismantled: () => dismantledRoomIds(),');
    const refresh = between(source('stationPlanView.ts'), 'refresh(station: StationRecord | null = this.station): void {', '\n  }');
    expect(refresh).toContain('visitingShips(this.plan, this.deps.ships(), station.welcomeRoomId, this.deps.dismantled?.())');
  });
});
