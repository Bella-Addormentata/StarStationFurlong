/**
 * 🪐 stations — planet + orbit records over atlas components, and the list the
 * holotable (and later ship destinations) reads.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import {
  bindDoorsDoc, buildDoorPairing, doorsNeverWritten, readPhysicalDoors, reapOrphanPairings, writeDoorPairing, writeDoorTombstone,
} from './doorsDoc';
import type { AtlasEntry } from './stationAtlas';
import { MAX_GOSSIP_SKEW_MS, atlasComponent, atlasComponents, berthDoorIds } from './stationAtlas';
import {
  DEFAULT_PLANET_ID,
  DEFAULT_STATION_ID,
  DEFAULT_STATION_RECORD,
  MAX_ORBIT_SLOTS,
  MAX_ROOM_STAMPS,
  currentStation,
  dockedStationFor,
  isStationRoom,
  listStations,
  planetForRoom,
  roomAdriftPlace,
  adriftPlace,
  readStationRecords,
  registerStation,
  removeStation,
  setRoomStationResolver,
  setShipStandInCheck,
  setStationMoveResolver,
  setStationRoomSource,
  siteAt,
  stationForRoom,
  stationRoomCause,
  stationAmongRocks,
  stationsAroundPlanet,
  isSummaryHead,
  summaryGates,
} from './stations';
import type { StationMove, StationRecord } from './stations';
import { SolarSystemMap, screenOffset, stationBodies } from './map';
import { DEFAULT_STATION } from './defaultStation';
import { ORBIT_EPOCH_MS } from './orbits';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

beforeEach(() => store.clear());

/** A room whose doors pair with `links`. */
function room(roomId: string, links: string[] = [], name = roomId.toUpperCase()): AtlasEntry {
  const doors: AtlasEntry['doors'] = {};
  links.forEach((t, i) => { doors[`d:${i}`] = { targetSeed: '', targetRoomId: t }; });
  return { roomId, name, doors, lastSeen: 0 };
}

function atlasOf(...entries: AtlasEntry[]): Record<string, AtlasEntry> {
  return Object.fromEntries(entries.map((e) => [e.roomId, e]));
}

const WELCOME = DEFAULT_STATION.welcomeRoomId;

/** The default station (welcome room + a neighbour) and a second, separate
 *  two-room station. */
function twoStations(): Record<string, AtlasEntry> {
  return atlasOf(
    room(WELCOME, ['lounge']),
    room('lounge', [WELCOME]),
    room('yard-b', ['yard-a']),
    room('yard-a', []), // pairing recorded on one side only still joins them
  );
}

describe('atlas components', () => {
  it('walks pairings both ways and keeps separate stations apart', () => {
    const atlas = twoStations();
    expect([...atlasComponent(atlas, 'yard-a')].sort()).toEqual(['yard-a', 'yard-b']);
    expect(atlasComponents(atlas).map((c) => [...c].sort())).toEqual([
      [WELCOME, 'lounge'].sort(),
      ['yard-a', 'yard-b'],
    ]);
  });

  it('does not let unknown door targets crowd a real neighbour out of its component', () => {
    const unknown = Array.from({ length: 63 }, (_, i) => `ghost-${i}`);
    const atlas = atlasOf(room('hub', [...unknown, 'real']), room('real', []));
    expect(atlasComponent(atlas, 'hub').has('real')).toBe(true);
    expect(atlasComponents(atlas)).toHaveLength(1);
    expect(listStations(atlas, []).filter((s) => s.derived)).toHaveLength(1);
  });

  it('counts only rooms the atlas holds an entry of its own for, whatever a door calls a room', () => {
    // Exactly 64 known rooms (MAX_ENTRIES). The atlas inherits a value under
    // each odd name but holds no entry for it, so those rooms must not use up
    // the cap and split the station.
    const odd = ['constructor', '__proto__', 'toString'];
    const real = Array.from({ length: 62 }, (_, i) => `real-${i}`);
    const atlas = atlasOf(room('hub', [...odd, 'spine']), room('spine', real), ...real.map((rid) => room(rid)));
    expect(atlasComponent(atlas, 'hub').size).toBe(64 + odd.length);
    expect(atlasComponents(atlas)).toHaveLength(1);
    for (const rid of odd) expect(atlasComponent(atlas, rid).size).toBe(0);
  });

  it('never lets a ship\'s berth join or bridge stations', () => {
    const berth = (target: string) => ({ targetSeed: '', targetRoomId: target, transient: true as const });
    const atlas = atlasOf(
      room('a1', ['a2']),
      room('a2', ['a1']),
      room('b1'),
      room('ship'),
    );
    // Station A still records the ship it hosted (a stale berth — the dock
    // never saw it leave), and the ship is now docked at station B.
    atlas.a1.doors['d:berth'] = berth('ship');
    atlas.ship.doors['d:dock'] = berth('b1');
    atlas.b1.doors['d:port'] = berth('ship');
    expect(atlasComponents(atlas).map((c) => [...c].sort())).toEqual([['a1', 'a2'], ['b1'], ['ship']]);
    expect(listStations(atlas, []).filter((st) => st.derived).map((st) => st.id))
      .toEqual(['station:a1', 'station:b1', 'station:ship']);
    expect(stationForRoom('a2', atlas)?.id).toBe('station:a1');
  });

  it('holds derived stations to the saved-record limits on ids and names', () => {
    const longId = `r${'x'.repeat(200)}`;
    const atlas = atlasOf(room(longId), room('ok', [], 'N'.repeat(500)));
    const derived = listStations(atlas, []).filter((st) => st.derived);
    expect(derived.map((st) => st.id)).toEqual(['station:ok']);
    expect(derived[0].name).toHaveLength(64);
  });

  it('names a derived station STATION when its anchor room\'s name is not a string', () => {
    const atlas = atlasOf(room('odd'));
    (atlas.odd as unknown as { name: unknown }).name = 42;
    expect(listStations(atlas, []).find((st) => st.derived)?.name).toBe('STATION');
  });

  it('never anchors a derived station on a room the atlas holds no entry for, whatever it is called', () => {
    for (const odd of ['constructor', '__proto__', 'toString']) {
      const derived = listStations(atlasOf(room('yard', [odd])), []).filter((st) => st.derived);
      expect(derived).toEqual([expect.objectContaining({ id: 'station:yard', name: 'YARD', welcomeRoomId: 'yard' })]);
      // A room the atlas does hold under that name is a room like any other.
      const held = atlasOf(room(odd, ['yard']), room('yard'));
      expect(Object.prototype.hasOwnProperty.call(held, odd)).toBe(true);
      expect(listStations(held, []).filter((st) => st.derived).map((st) => st.id)).toEqual([`station:${odd}`]);
    }
  });

  it('treats a dock recorded before the berth flag existed as a berth too', () => {
    // An upgrade: persisted (or older-client) entries carry the dock chain but
    // no flag — and a dock is always transient.
    const dock = [{ kind: 'dock' as const }, { kind: 'dock' as const }];
    const atlas = atlasOf(room('a1'), room('ship'), room('b1'));
    atlas.a1.doors['d:berth'] = { targetSeed: '', targetRoomId: 'ship', segments: dock };
    atlas.ship.doors['d:dock'] = { targetSeed: '', targetRoomId: 'b1', segments: dock, transient: false };
    expect(atlasComponents(atlas).map((c) => [...c].sort())).toEqual([['a1'], ['ship'], ['b1']]);
  });

  it('counts both records of a berth as the berth, however the other side is flagged', () => {
    // The ship's own records came from an older client: no flag, no dock chain.
    const atlas = atlasOf(room('a1', ['a2']), room('a2', ['a1']), room('b1'), room('ship'));
    atlas.a1.doors['d:berth'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    atlas.ship.doors['d:old'] = { targetSeed: '', targetRoomId: 'a1' }; // the only unnamed record back
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true, farDoor: 'd:dock' };
    atlas.ship.doors['d:dock'] = { targetSeed: '', targetRoomId: 'b1' }; // named by the port
    expect(atlasComponents(atlas).map((c) => [...c].sort())).toEqual([['a1', 'a2'], ['b1'], ['ship']]);
  });

  it('still joins two rooms by a separate permanent connection beside a berth', () => {
    const atlas = atlasOf(room('a1'), room('ship'));
    atlas.a1.doors['d:berth'] = { targetSeed: '', targetRoomId: 'ship', transient: true, farDoor: 'd:dock' };
    atlas.ship.doors['d:dock'] = { targetSeed: '', targetRoomId: 'a1' };
    expect(atlasComponents(atlas)).toHaveLength(2);
    // A gangway between the same two rooms, each end naming the other.
    atlas.a1.doors['d:tube'] = { targetSeed: '', targetRoomId: 'ship', farDoor: 'd:hatch' };
    atlas.ship.doors['d:hatch'] = { targetSeed: '', targetRoomId: 'a1', farDoor: 'd:tube' };
    expect(atlasComponents(atlas)).toHaveLength(1);
  });

  it('lets an unnamed berth take only one unflagged record opposite', () => {
    const atlas = atlasOf(room('a1'), room('ship'));
    atlas.a1.doors['d:berth'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    atlas.ship.doors['d:old'] = { targetSeed: '', targetRoomId: 'a1' };
    expect(atlasComponents(atlas)).toHaveLength(2);
    // A second unflagged record back is a second connection: structure.
    atlas.ship.doors['d:tube'] = { targetSeed: '', targetRoomId: 'a1' };
    expect(atlasComponents(atlas)).toHaveLength(1);
  });

  it('pairs an unnamed berth flagged at both ends with itself, not with a gangway beside it', () => {
    const atlas = atlasOf(room('a1'), room('ship'));
    atlas.a1.doors['d:berth'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    atlas.ship.doors['d:dock'] = { targetSeed: '', targetRoomId: 'a1', transient: true };
    // A permanent gangway between the same rooms; no record names its far door.
    atlas.a1.doors['d:tube'] = { targetSeed: '', targetRoomId: 'ship' };
    atlas.ship.doors['d:hatch'] = { targetSeed: '', targetRoomId: 'a1' };
    const berths = berthDoorIds(atlas);
    expect([...(berths.get('a1') ?? [])]).toEqual(['d:berth']);
    expect([...(berths.get('ship') ?? [])]).toEqual(['d:dock']);
    expect(atlasComponents(atlas)).toHaveLength(1);
  });

  it('returns nothing for a room the atlas does not hold', () => {
    expect(atlasComponent(twoStations(), 'nowhere').size).toBe(0);
  });
});

describe('listStations', () => {
  it('always lists the built-in Furlong station, even with an empty atlas', () => {
    expect(listStations({}, [])).toEqual([DEFAULT_STATION_RECORD]);
    expect(DEFAULT_STATION_RECORD.id).toBe('furlong-station');
    expect(DEFAULT_STATION_RECORD.welcomeRoomId).toBe(WELCOME);
  });

  it('derives a second station orbiting Sovereign from another atlas component', () => {
    const stations = listStations(twoStations(), []);
    expect(stations.map((s) => s.id)).toEqual([DEFAULT_STATION_ID, 'station:yard-a']);
    const around = stationsAroundPlanet(DEFAULT_PLANET_ID, stations);
    expect(around.map((s) => [s.id, s.orbitSlot])).toEqual([[DEFAULT_STATION_ID, 0], ['station:yard-a', 1]]);
    expect(around[1]).toMatchObject({ name: 'YARD-A', welcomeRoomId: 'yard-a', derived: true });
  });

  it('⛏️ knows a module that is parked among the rocks, and what is joined to it: neither is around the planet', () => {
    const RING = siteAt('ring', DEFAULT_PLANET_ID);
    const parked = (site: string | null, at = 'yard-b') => {
      const atlas = twoStations();
      atlas[at] = { ...atlas[at], rocks: { site, at: 1000 } };
      return atlas;
    };
    const yard = listStations(twoStations(), []).find((s) => s.id === 'station:yard-a')!;
    for (const at of ['yard-a', 'yard-b']) expect(stationAmongRocks(yard, parked(RING, at))).toBe(RING);
    // It has flown home; that is no place among the rocks; it is another station's module.
    for (const atlas of [twoStations(), parked(null), parked('adrift:planet-sovereign:3'), parked('constructor'), parked(RING, 'lounge')]) {
      expect(stationAmongRocks(yard, atlas)).toBeNull();
    }
    store.set('ssf-station-atlas', JSON.stringify(parked(RING)));
    expect(listStations().map((s) => s.id)).toContain('station:yard-a');
    expect(stationsAroundPlanet(DEFAULT_PLANET_ID).map((s) => s.id)).toEqual([DEFAULT_STATION_ID]);
    expect(stationBodies(listStations()).find((b) => b.id === 'station:yard-a')?.description).toBe('An outpost: its module is parked at the Silent Ring, and no longer in this orbit.');
  });

  it('is deterministic whatever order the atlas holds its entries in', () => {
    const a = atlasOf(room('z1'), room('m1'), room('a1'));
    const b = atlasOf(room('a1'), room('z1'), room('m1'));
    expect(listStations(a, [])).toEqual(listStations(b, []));
  });

  it('lets a saved record claim a component and move it to another planet', () => {
    const record: StationRecord = {
      id: 'aris-forge', name: 'ARIS FORGE', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'yard-b',
    };
    const stations = listStations(twoStations(), [record]);
    expect(stations.map((s) => s.id)).toEqual([DEFAULT_STATION_ID, 'aris-forge']);
    expect(stationsAroundPlanet('planet-aris', stations).map((s) => s.id)).toEqual(['aris-forge']);
    expect(stationForRoom('yard-a', twoStations(), stations)?.id).toBe('aris-forge');
  });

  it('calls a station that nobody named what its welcome room is called', () => {
    const called = (name: string, atlas: Record<string, AtlasEntry>, welcomeRoomId = 'home-7cc6'): string | undefined =>
      listStations(atlas, [{ id: 'theirs', name, planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId }]).find((s) => s.id === 'theirs')?.name;
    const den = atlasOf(room('home-7cc6', [], "Robin's Den"));
    expect(called('home-7cc6', den)).toBe("Robin's Den");
    // A module that was built has the beginning of its id for a name at first.
    const built = `module-${'b'.repeat(26)}`;
    expect(called(built.slice(0, 13), atlasOf(room(built, [], 'THE SHUTTLE')), built)).toBe('THE SHUTTLE');
    // A name that somebody gave the station stays, and so does the id while the room has no name either.
    expect(called('ARIS FORGE', den)).toBe('ARIS FORGE');
    expect(called('home-7cc6', {})).toBe('home-7cc6');
    expect(called('home-7cc6', atlasOf(room('home-7cc6', [], 'home-7cc6')))).toBe('home-7cc6');
    expect(called('constructor', {}, 'constructor')).toBe('constructor');
    expect(called('home-7cc6', atlasOf(room('home-7cc6', [], 'x'.repeat(99))))).toHaveLength(64);
  });

  it('settles a slot clash the same way on every install, whatever order it saved its records in', () => {
    // Two installs, each with its own station first and the other's learned
    // record second, both wanting slot 1.
    const want1 = (id: string, welcomeRoomId: string): StationRecord =>
      ({ id, name: id.toUpperCase(), planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId });
    const slots = (records: StationRecord[]) =>
      Object.fromEntries(listStations({}, records).map((st) => [st.welcomeRoomId, st.orbitSlot]));
    const onA = slots([want1('home', 'room-a'), want1('shared:room-b', 'room-b')]);
    const onB = slots([want1('home', 'room-b'), want1('shared:room-a', 'room-a')]);
    expect(onA).toEqual({ [WELCOME]: 0, 'room-a': 1, 'room-b': 2 });
    expect(onB).toEqual(onA);
    // The list itself keeps record order.
    expect(listStations({}, [want1('b', 'room-b'), want1('a', 'room-a')]).map((st) => st.id))
      .toEqual([DEFAULT_STATION_ID, 'b', 'a']);
  });

  it('moves only the station that lost a slot clash', () => {
    const at = (room: string, orbitSlot: number): StationRecord =>
      ({ id: room, name: room.toUpperCase(), planetId: DEFAULT_PLANET_ID, orbitSlot, welcomeRoomId: room });
    // room-b and room-c hold the slots they want; room-a then wants room-b's
    // and wins it. room-b moves on past room-c, which stays put.
    const stations = listStations({}, [at('room-b', 1), at('room-c', 2), at('room-a', 1)]);
    expect(stations.map((st) => [st.id, st.orbitSlot]))
      .toEqual([[DEFAULT_STATION_ID, 0], ['room-b', 3], ['room-c', 2], ['room-a', 1]]);
  });

  it('keeps a station waiting for its launch window in the slot its move leaves from, whatever clash turns up', () => {
    const at = (room: string, orbitSlot: number): StationRecord =>
      ({ id: room, name: room.toUpperCase(), planetId: DEFAULT_PLANET_ID, orbitSlot, welcomeRoomId: room });
    const now = ORBIT_EPOCH_MS + 1_000_000;
    const away = (room: string): StationMove => ({
      stationId: room, welcomeRoomId: room, fromPlanetId: DEFAULT_PLANET_ID, fromSlot: 1, toPlanetId: 'planet-aris', toSlot: 0,
      departAt: now + 3_600_000, arriveAt: now + 90_000_000, mode: 'thrusters', bookedAt: now - 1000, fuel: 1, fuelDrawn: 0,
    });
    const moves = new Map<string, StationMove>([['room-b', away('room-b')]]);
    setStationMoveResolver((st) => moves.get(st.welcomeRoomId) ?? null);
    const slots = (t: number) =>
      Object.fromEntries(listStations({}, [at('room-b', 1), at('room-a', 1)], t).map((st) => [st.id, st.orbitSlot]));
    try {
      // room-b booked its move from slot 1, priced for that orbit; room-a,
      // which would win the slot by its welcome room, turns up there before
      // the launch window. room-b keeps it until it leaves…
      expect(slots(now)).toEqual({ [DEFAULT_STATION_ID]: 0, 'room-b': 1, 'room-a': 2 });
      // …and gone, it holds none: room-a has its own.
      expect(slots(now + 3_600_001)).toMatchObject({ 'room-a': 1 });
      // Two waiting to leave one slot (booked by installs that had not heard
      // of each other) share it until they leave, and are listed leaving it:
      // neither waits anywhere its move does not leave from.
      moves.set('room-a', away('room-a'));
      expect(slots(now)).toEqual({ [DEFAULT_STATION_ID]: 0, 'room-b': 1, 'room-a': 1 });
      expect(slots(now + 3_600_001)).toEqual({ [DEFAULT_STATION_ID]: 0, 'room-b': 1, 'room-a': 1 });
      // A station that is not leaving still gives way to them.
      expect(Object.fromEntries(listStations({}, [at('room-b', 1), at('room-a', 1), at('room-c', 1)], now)
        .map((st) => [st.id, st.orbitSlot]))).toEqual({ [DEFAULT_STATION_ID]: 0, 'room-b': 1, 'room-a': 1, 'room-c': 2 });
    } finally {
      setStationMoveResolver(null);
    }
  });

  it('lists a record naming an unknown planet at the default planet, in a slot free there', () => {
    const lost: StationRecord = {
      id: 'lost', name: 'LOST', planetId: 'planet-nope', orbitSlot: 0, welcomeRoomId: 'far-room',
    };
    const stations = listStations({}, [lost]);
    expect(stations.find((s) => s.id === 'lost')).toMatchObject({ planetId: DEFAULT_PLANET_ID, orbitSlot: 1 });
    expect(stationsAroundPlanet(DEFAULT_PLANET_ID, stations).map((s) => s.id)).toEqual([DEFAULT_STATION_ID, 'lost']);
  });

  it('lists one station per place: a record inside a listed station is dropped', () => {
    const insideFurlong: StationRecord = {
      id: 'lounge-2', name: 'LOUNGE', planetId: DEFAULT_PLANET_ID, orbitSlot: 3, welcomeRoomId: 'lounge',
    };
    const yard: StationRecord = {
      id: 'yard', name: 'YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 4, welcomeRoomId: 'yard-a',
    };
    const yardAgain: StationRecord = { ...yard, id: 'yard-2', welcomeRoomId: 'yard-b' };
    const offAtlas: StationRecord = { ...yard, id: 'far', welcomeRoomId: 'far-room', orbitSlot: 5 };
    const offAtlasAgain: StationRecord = { ...offAtlas, id: 'far-2', orbitSlot: 6 };
    const stations = listStations(twoStations(), [insideFurlong, yard, yardAgain, offAtlas, offAtlasAgain]);
    expect(stations.map((s) => s.id)).toEqual([DEFAULT_STATION_ID, 'yard', 'far']);
  });

  it('refuses to register a record for a room of a station already listed', () => {
    for (const e of Object.values(twoStations())) {
      const atlas = JSON.parse(store.get('ssf-station-atlas') ?? '{}');
      atlas[e.roomId] = e;
      store.set('ssf-station-atlas', JSON.stringify(atlas));
    }
    const base = { name: 'X', planetId: DEFAULT_PLANET_ID, orbitSlot: 2 };
    expect(registerStation({ ...base, id: 'dup', welcomeRoomId: 'lounge' })).toBe(false);
    expect(registerStation({ ...base, id: 'yard', welcomeRoomId: 'yard-b' })).toBe(true);
  });

  it('never takes an open-orbit place as a station id', () => {
    const base = { name: 'X', planetId: DEFAULT_PLANET_ID, orbitSlot: 2, welcomeRoomId: 'far-room' };
    expect(registerStation({ ...base, id: 'adrift:planet-aris:3' })).toBe(false);
    // One saved by hand before the prefix was reserved reads as invalid.
    store.set('ssf-stations', JSON.stringify([{ ...base, id: 'adrift:planet-aris:3' }, { ...base, id: 'ok', orbitSlot: 4 }]));
    expect(readStationRecords().map((r) => r.id)).toEqual(['ok']);
  });

  it('bumps a record whose orbit slot is already taken to the next free one', () => {
    const clash: StationRecord = {
      id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 0, welcomeRoomId: 'yard-a',
    };
    const stations = listStations(twoStations(), [clash]);
    expect(stations.find((s) => s.id === 'l4')?.orbitSlot).toBe(1);
  });
});

describe('stationForRoom / planetForRoom', () => {
  it('finds the station from any room of it', () => {
    const atlas = twoStations();
    expect(stationForRoom('lounge', atlas)?.id).toBe(DEFAULT_STATION_ID);
    expect(stationForRoom('yard-b', atlas)?.id).toBe('station:yard-a');
    expect(stationForRoom('nowhere', atlas)).toBeNull();
  });

  it('places a docked ship at the station a resolver names, and falls back to the atlas', () => {
    const atlas = atlasOf(room('b1'), room('ship'));
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    // The berth is not structure: by the atlas alone the ship is a place of its own.
    expect(stationForRoom('ship', atlas)?.id).toBe('station:ship');
    expect(planetForRoom('ship', atlas).id).toBe(DEFAULT_PLANET_ID);
    try {
      // Ship travel knows the room the dock leads into, and asks the atlas about it.
      let calls = 0;
      setRoomStationResolver((roomId) => {
        calls++;
        return roomId === 'ship' ? stationForRoom('b1', atlas)?.id ?? null : null;
      });
      expect(stationForRoom('ship', atlas)?.id).toBe('aris-yard');
      expect(calls).toBe(1); // its own lookup went straight to the atlas
      expect(planetForRoom('ship', atlas).id).toBe('planet-aris');
      setStationRoomSource(() => 'ship');
      expect(currentStation()?.id).toBe('aris-yard');
      // A station that is not listed, or a resolver that throws, falls back to the atlas.
      setRoomStationResolver(() => 'nowhere');
      expect(stationForRoom('ship', atlas)?.id).toBe('station:ship');
      setRoomStationResolver(() => { throw new Error('no dock'); });
      expect(stationForRoom('ship', atlas)?.id).toBe('station:ship');
      // A ship adrift is at its open orbit's planet, not its stand-in's.
      setRoomStationResolver(() => 'adrift:planet-aris:3');
      expect(stationForRoom('ship', atlas)?.id).toBe('station:ship');
      expect(planetForRoom('ship', atlas).id).toBe('planet-aris');
      expect(roomAdriftPlace('ship')).toEqual({ planetId: 'planet-aris', orbitSlot: 3 });
      // An unknown planet reads as the default one, as everywhere else.
      expect(adriftPlace('adrift:planet-nowhere:3')).toEqual({ planetId: DEFAULT_PLANET_ID, orbitSlot: 3 });
    } finally {
      setRoomStationResolver(null);
      setStationRoomSource(() => '');
    }
  });

  it('tells a station room that wears ship fittings from a ship', () => {
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    const seed = (roomId: string) => `ssf://join#room=${roomId}`;
    const dock = (roomId: string) => ({ paired: true as const, connectedRoomAddress: seed(roomId), transient: true });
    const gangway = (roomId: string) => ({ paired: true as const, connectedRoomAddress: seed(roomId) });
    // A saved station's (or the built-in one's) welcome room, docked or not.
    expect(isStationRoom('b1', [])).toBe(true);
    expect(isStationRoom('b1', [dock('ship')])).toBe(true);
    expect(isStationRoom(DEFAULT_STATION_RECORD.welcomeRoomId, [])).toBe(true);
    // A module bolted into a station by structure.
    expect(isStationRoom('helm-room', [gangway('a1')])).toBe(true);
    // A lone module, free or docked, is a ship.
    expect(isStationRoom('ship', [])).toBe(false);
    expect(isStationRoom('ship', [dock('b1')])).toBe(false);
    expect(isStationRoom('', [])).toBe(false);
    // Why, for the helm: a welcome room stays one with its gangways, and a
    // module bolted in is free once its gangway is down.
    expect(stationRoomCause('b1', [gangway('a1')])).toBe('welcome-room');
    expect(stationRoomCause('helm-room', [gangway('a1'), dock('ship')])).toBe('bolted');
    expect(stationRoomCause('ship', [dock('b1')])).toBeNull();
    // A one-module station: its welcome room with no gangway (a docked ship
    // is no part of it), free to fly by hand but still never to DEPART.
    expect(stationRoomCause('b1', [])).toBe('lone-station');
    expect(stationRoomCause('b1', [dock('ship')])).toBe('lone-station');
    // A pairing whose address names no room (a peer's junk, or one the
    // parser throws on), or names this room itself, joins it to no other
    // room, as the atlas reads it: it bolts nothing.
    const junk = (address: string) => ({ paired: true as const, connectedRoomAddress: address });
    expect(stationRoomCause('ship', [junk('ssf://join#room=%')])).toBeNull();
    expect(stationRoomCause('ship', [junk('not a pass')])).toBeNull();
    expect(stationRoomCause('ship', [gangway('ship')])).toBeNull();
    expect(stationRoomCause('b1', [gangway('b1'), junk('ssf://join#room=%')])).toBe('lone-station');
    expect(stationRoomCause('ship', [junk('ssf://join#room=%'), gangway('a1')])).toBe('bolted');
  });

  it('finds the station a lone module is docked at from its live doors', () => {
    // Station A (two rooms), a lone room with a saved record around Aris, and
    // lone modules with no record of their own.
    const atlas = atlasOf(room('a1', ['a2']), room('a2', ['a1']), room('b1'), room('ship'), room('pod'));
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    const seed = (roomId: string) => `ssf://join#room=${roomId}`;
    const dock = (roomId: string) => ({ paired: true as const, connectedRoomAddress: seed(roomId), transient: true });
    const gangway = (roomId: string) => ({ paired: true as const, connectedRoomAddress: seed(roomId) });
    expect(dockedStationFor('ship', [dock('a1')], atlas)).toBe('station:a1');
    expect(dockedStationFor('ship', [dock('b1')], atlas)).toBe('aris-yard');
    // Two lone modules docked together stay where they are…
    expect(dockedStationFor('ship', [dock('pod')], atlas)).toBeNull();
    // …a station never moves to the ship visiting it…
    expect(dockedStationFor('b1', [dock('ship')], atlas)).toBeNull();
    expect(dockedStationFor('b1', [dock('a1')], atlas)).toBeNull(); // nor to one it docks at, so it tows none
    expect(dockedStationFor('a2', [dock('ship')], atlas)).toBeNull();
    expect(dockedStationFor('a2', [dock('b1')], atlas)).toBeNull(); // the atlas holds its gangway
    // …a module bolted into structure is the atlas's to place, and undocked
    // ports (tombstones) count for nothing.
    expect(dockedStationFor('ship', [gangway('pod'), dock('a1')], atlas)).toBeNull();
    expect(dockedStationFor('ship', [{ paired: false as const, retiredAddress: seed('a1') }], atlas)).toBeNull();
    // A pairing whose address names no room (peer-written junk) is no
    // structure: the real dock beside it still places the ship.
    expect(dockedStationFor('ship', [{ paired: true as const, connectedRoomAddress: 'not a room' }, dock('b1')], atlas)).toBe('aris-yard');
    // Installed as the room-station resolver, it gives a docked ship its host's planet.
    try {
      setRoomStationResolver((roomId) => (roomId === 'ship' ? dockedStationFor(roomId, [dock('b1')], atlas) : null));
      expect(planetForRoom('ship', atlas).id).toBe('planet-aris');
    } finally {
      setRoomStationResolver(null);
    }
  });

  it('places a module nobody has walked into yet by the dock that holds it', () => {
    // A ship just added at the yard's dock port, and a pod docked into it:
    // each side of a dock is written in its own room, the new one's by its
    // first visitor's game, moments after arriving.
    const atlas = atlasOf(room('b1'), room('ship'), room('pod'));
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    atlas.pod.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    const unwalked = (roomId: string) => dockedStationFor(roomId, [], atlas, listStations(atlas), true);
    expect(unwalked('ship')).toBe('aris-yard');
    // The station does not move to the ship, nor does a lone pod hold it.
    expect(unwalked('b1')).toBeNull();
    delete atlas.b1.doors['d:port'];
    expect(unwalked('ship')).toBeNull();
    // Its own doors decide once they say anything: here, that it let go.
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    expect(dockedStationFor('ship', [{ paired: false as const, retiredAddress: 'ssf://join#room=b1' }], atlas)).toBeNull();
    // A gangway from the yard is structure: the atlas places the room.
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship' };
    expect(unwalked('ship')).toBeNull();
  });

  it('leaves a module where it is once the door it undocked from is taken off, whatever dock the atlas remembers', () => {
    const atlas = atlasOf(room('b1'), room('ship'));
    // The yard's side of the dock, as this game last saw it.
    atlas.b1.doors['d:port'] = { targetSeed: '', targetRoomId: 'ship', transient: true };
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    const at = () => dockedStationFor('ship', readPhysicalDoors().values(), atlas, listStations(atlas), doorsNeverWritten());
    const ship = new Y.Doc();
    bindDoorsDoc(ship);
    // Its first visitor's game is about to write its side of that dock.
    expect(at()).toBe('aris-yard');
    const yard = 'ssf://join#room=b1';
    writeDoorPairing('north', yard, buildDoorPairing(yard, { segments: dockChain(), farDoor: 'd:port', transient: true, dockedAt: 1000 }));
    expect(at()).toBe('aris-yard');
    writeDoorTombstone('north', yard, { farDoor: 'd:port', undockedAt: 2000 });
    expect(at()).toBeNull();
    // The door goes, and its record with it.
    expect(reapOrphanPairings(new Set(['south']))).toEqual(['north']);
    expect(at()).toBeNull();
    // …and after the game is opened again.
    const again = new Y.Doc();
    Y.applyUpdate(again, Y.encodeStateAsUpdate(ship));
    bindDoorsDoc(again);
    expect(readPhysicalDoors().size).toBe(0);
    expect(at()).toBeNull();
  });

  it('lists a ship some game saved as a station as the lone module it is', () => {
    const atlas = atlasOf(room('b1'), room('ship'));
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    expect(registerStation({ id: 'shared:ship', name: 'SHIP', planetId: 'planet-aris', orbitSlot: 1, welcomeRoomId: 'ship' })).toBe(true);
    const dock = { paired: true as const, connectedRoomAddress: 'ssf://join#room=b1', transient: true };
    expect(stationForRoom('ship', atlas)?.id).toBe('shared:ship');
    expect(stationRoomCause('ship', [dock])).toBe('lone-station');
    expect(dockedStationFor('ship', [dock], atlas)).toBeNull();
    try {
      setShipStandInCheck((r) => r.id === 'shared:ship');
      expect(stationForRoom('ship', atlas)).toMatchObject({ id: 'station:ship', derived: true });
      expect(stationRoomCause('ship', [dock])).toBeNull();
      expect(dockedStationFor('ship', [dock], atlas)).toBe('aris-yard');
      expect(stationForRoom('b1', atlas)?.id).toBe('aris-yard');
      // Only the list leaves it out: the record is still there to prune.
      expect(readStationRecords().map((r) => r.id)).toEqual(['aris-yard', 'shared:ship']);
      // A check that throws hides nothing.
      setShipStandInCheck(() => { throw new Error('no doc'); });
      expect(stationForRoom('ship', atlas)?.id).toBe('shared:ship');
    } finally {
      setShipStandInCheck(null);
    }
  });

  it('finds a docked ship past pairings that name no other room', () => {
    // Peer-written: an address the parser throws on, or a pairing back to the
    // module itself, bolts it into nothing and hides no real dock.
    const atlas = atlasOf(room('b1'), room('ship'));
    expect(registerStation({ id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1' })).toBe(true);
    const dock = { paired: true as const, connectedRoomAddress: 'ssf://join#room=b1', transient: true };
    const junk = (address: string) => ({ paired: true as const, connectedRoomAddress: address });
    expect(dockedStationFor('ship', [junk('ssf://join#room=%'), dock], atlas)).toBe('aris-yard');
    expect(dockedStationFor('ship', [{ ...junk('ssf://join#room=%'), transient: true }, dock], atlas)).toBe('aris-yard');
    expect(dockedStationFor('ship', [junk('ssf://join#room=ship'), dock], atlas)).toBe('aris-yard');
  });

  it('places a module the atlas has not mapped at the one station that lists a gate there', () => {
    // Aris Yard's welcome room is mapped here; its gate module b9 is not, but
    // the station's gates (learned from its record, or a summary) name it.
    const atlas = atlasOf(room('b1'), room('ship'));
    expect(registerStation({
      id: 'aris-yard', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'b1',
      berths: [{ roomId: 'b9', doorId: 'd:gate', gate: 2 }],
    })).toBe(true);
    expect(stationForRoom('b9', atlas)?.id).toBe('aris-yard');
    expect(planetForRoom('b9', atlas).id).toBe('planet-aris');
    // A lone module docked there is at that station.
    const dock = { paired: true as const, connectedRoomAddress: 'ssf://join#room=b9', transient: true };
    expect(dockedStationFor('ship', [dock], atlas)).toBe('aris-yard');
    // Where the atlas places the room, the atlas wins.
    const mapped = atlasOf(room('b1'), room('ship'), room('b9', ['x1']), room('x1'));
    expect(stationForRoom('b9', mapped)?.derived).toBe(true);
    // A room no station lists a gate in is still no station's, and one two
    // stations list (a stale list: which is right is not known) neither's.
    expect(stationForRoom('b8', atlas)).toBeNull();
    expect(registerStation({
      id: 'kestrel', name: 'KESTREL', planetId: DEFAULT_PLANET_ID, orbitSlot: 5, welcomeRoomId: 'k1',
      berths: [{ roomId: 'b9', doorId: 'd:old-gate', gate: 1 }],
    })).toBe(true);
    expect(stationForRoom('b9', atlas)).toBeNull();
    expect(dockedStationFor('ship', [dock], atlas)).toBeNull();
  });

  it('takes a summary\'s gate list only beside a good stamp and room stamps no larger than any list carries', () => {
    const t0 = ORBIT_EPOCH_MS + 1_000_000;
    const gate = { roomId: 'b9', doorId: 'd:gate', gate: 2 };
    expect(summaryGates({ berths: [gate], berthsAt: t0 }, t0)).toEqual({ berths: [gate], berthsAt: t0 });
    // An empty list is news (the station's last gate went); one of junk is not.
    expect(summaryGates({ berths: [], berthsAt: t0 }, t0)?.berths).toEqual([]);
    expect(summaryGates({ berths: [{ roomId: 'b9' }], berthsAt: t0 }, t0)).toBeNull();
    expect(summaryGates({ berths: 'b9', berthsAt: t0 }, t0)).toBeNull();
    // No stamp, a malformed one, or one further ahead than a peer's may be.
    for (const berthsAt of [undefined, -1, Number.NaN, String(t0), t0 + MAX_GOSSIP_SKEW_MS + 1]) {
      expect(summaryGates({ berths: [gate], berthsAt }, t0)).toBeNull();
    }
    expect(summaryGates({ berths: [gate], berthsAt: t0 + MAX_GOSSIP_SKEW_MS }, t0)).not.toBeNull();
    // Room stamps: a plain map, of no more rooms than a list and its
    // tombstones carry.
    const stamps = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`room-${i}`, t0]));
    expect(summaryGates({ berths: [gate], berthsAt: t0, berthRoomsAt: stamps(MAX_ROOM_STAMPS) }, t0)).not.toBeNull();
    expect(summaryGates({ berths: [gate], berthsAt: t0, berthRoomsAt: stamps(MAX_ROOM_STAMPS + 1) }, t0)).toBeNull();
    expect(summaryGates({ berths: [gate], berthsAt: t0, berthRoomsAt: [t0] }, t0)).toBeNull();
  });

  it('takes a summary only with its station, place and a good stamp', () => {
    const t0 = ORBIT_EPOCH_MS + 1_000_000;
    const head = { welcomeRoomId: 'b1', name: 'ARIS YARD', planetId: 'planet-aris', orbitSlot: 0, updatedAt: t0 };
    expect(isSummaryHead(head, t0)).toBe(true);
    expect(isSummaryHead({ ...head, ownerId: 'owner-1', berths: 'junk' }, t0)).toBe(true);
    for (const bad of [
      { welcomeRoomId: 'b1', berths: [], berthsAt: t0 }, { ...head, name: '' }, { ...head, planetId: 7 },
      { ...head, orbitSlot: MAX_ORBIT_SLOTS }, { ...head, orbitSlot: 1.5 }, { ...head, ownerId: '' },
      { ...head, updatedAt: undefined }, { ...head, updatedAt: t0 + MAX_GOSSIP_SKEW_MS + 1 },
    ]) expect(isSummaryHead(bad, t0)).toBe(false);
    expect(isSummaryHead([head], t0)).toBe(false);
    expect(isSummaryHead(null, t0)).toBe(false);
  });

  it('picks the planet backdrop from the station, Sovereign when unknown', () => {
    const atlas = twoStations();
    expect(planetForRoom('nowhere', atlas).id).toBe(DEFAULT_PLANET_ID);
    registerStation({ id: 'aris-forge', name: 'ARIS FORGE', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'yard-a' });
    expect(planetForRoom('yard-b', atlas).id).toBe('planet-aris');
    expect(planetForRoom('lounge', atlas).id).toBe(DEFAULT_PLANET_ID);
  });

  it('keeps structure in place when a full planet lists no station for it', () => {
    // Furlong and fifteen lone stations fill Sovereign, so neither the
    // two-room yard nor the lone pod (anchored last) is listed. The yard's
    // pairing is recorded on z2 alone, so z1's live doors show only its dock.
    const lone = Array.from({ length: MAX_ORBIT_SLOTS - 1 }, (_, i) => room(`a${String(i).padStart(2, '0')}`));
    const atlas = atlasOf(...lone, room('z1'), room('z2', ['z1']), room('zz'));
    expect(listStations(atlas, []).filter((s) => ['z1', 'z2', 'zz'].includes(s.welcomeRoomId))).toEqual([]);
    const dock = { paired: true as const, connectedRoomAddress: `ssf://join#room=${WELCOME}`, transient: true };
    expect(dockedStationFor('z1', [dock], atlas)).toBeNull();
    // A lone module the full planet left out still moves to its host.
    expect(dockedStationFor('zz', [dock], atlas)).toBe(DEFAULT_STATION_ID);
  });
});

describe('saved records', () => {
  it('round-trips, replaces by id, and removes', () => {
    const r = { id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 2, welcomeRoomId: 'yard-a' };
    expect(registerStation(r)).toBe(true);
    expect(registerStation({ ...r, name: 'L4 DEPOT' })).toBe(true);
    expect(readStationRecords()).toEqual([{ ...r, name: 'L4 DEPOT' }]);
    removeStation('l4');
    expect(readStationRecords()).toEqual([]);
  });

  it('keeps a renamed record\'s claim on a slot it shares with a later record', () => {
    const a = { id: 'a', name: 'A', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'room-a' };
    const b = { id: 'b', name: 'B', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'room-b' };
    expect(registerStation(a)).toBe(true);
    expect(registerStation(b)).toBe(true);
    const slots = () => listStations({}).map((st) => [st.id, st.orbitSlot]);
    expect(slots()).toEqual([[DEFAULT_STATION_ID, 0], ['a', 1], ['b', 2]]);
    expect(registerStation({ ...a, name: 'A PRIME' })).toBe(true);
    expect(slots()).toEqual([[DEFAULT_STATION_ID, 0], ['a', 1], ['b', 2]]);
    expect(readStationRecords().map((r) => r.name)).toEqual(['A PRIME', 'B']);
  });

  it('refuses to move a saved record into a station a later record holds', () => {
    const base = { name: 'X', planetId: DEFAULT_PLANET_ID, orbitSlot: 2 };
    expect(registerStation({ ...base, id: 'x', welcomeRoomId: 'far-1' })).toBe(true);
    expect(registerStation({ ...base, id: 'y', welcomeRoomId: 'far-2' })).toBe(true);
    expect(registerStation({ ...base, id: 'x', welcomeRoomId: 'far-2' })).toBe(false);
    expect(listStations({}).map((st) => [st.id, st.welcomeRoomId]))
      .toEqual([[DEFAULT_STATION_ID, WELCOME], ['x', 'far-1'], ['y', 'far-2']]);
  });

  it('refuses invalid records and shadowing the default station', () => {
    const base = { id: 'x', name: 'X', planetId: DEFAULT_PLANET_ID, orbitSlot: 0, welcomeRoomId: 'r' };
    expect(registerStation({ ...base, id: DEFAULT_STATION_ID })).toBe(false);
    expect(registerStation({ ...base, orbitSlot: -1 })).toBe(false);
    expect(registerStation({ ...base, orbitSlot: 1.5 })).toBe(false);
    expect(registerStation({ ...base, welcomeRoomId: '' })).toBe(false);
    expect(registerStation({ ...base, id: 'planet-sovereign' })).toBe(false);
    expect(registerStation({ ...base, id: 'belt-ring' })).toBe(false);
    expect(registerStation({ ...base, id: 'station:yard-a' })).toBe(false);
    expect(registerStation({ ...base, berthDoor: 'not a door' })).toBe(false); // doorsDoc would drop it
    expect(readStationRecords()).toEqual([]);
    expect(registerStation({ ...base, berthDoor: 'd:3' })).toBe(true);
    store.set('ssf-stations', JSON.stringify([{ ...base, berthDoor: 'not a door' }]));
    expect(readStationRecords()).toEqual([]);
  });

  it('refuses a record once its planet has no free orbit slot', () => {
    // The built-in station holds one of Sovereign's slots.
    for (let i = 1; i < MAX_ORBIT_SLOTS; i++) {
      expect(registerStation({ id: `s${i}`, name: `S${i}`, planetId: DEFAULT_PLANET_ID, orbitSlot: i, welcomeRoomId: `r${i}` })).toBe(true);
    }
    expect(registerStation({ id: 'full', name: 'FULL', planetId: DEFAULT_PLANET_ID, orbitSlot: 0, welcomeRoomId: 'rx' })).toBe(false);
    // Nor may a record win a saved station's slot and leave it nowhere to go.
    expect(registerStation({ id: 'rival', name: 'RIVAL', planetId: DEFAULT_PLANET_ID, orbitSlot: 5, welcomeRoomId: 'a-room' })).toBe(false);
    expect(stationsAroundPlanet(DEFAULT_PLANET_ID, listStations({}))).toHaveLength(MAX_ORBIT_SLOTS);
    // Another planet still has room.
    expect(registerStation({ id: 'aris', name: 'ARIS', planetId: 'planet-aris', orbitSlot: 0, welcomeRoomId: 'ry' })).toBe(true);
  });

  it('survives a corrupt store and maps unknown planets to the default', () => {
    store.set('ssf-stations', '{not json');
    expect(readStationRecords()).toEqual([]);
    store.set('ssf-stations', JSON.stringify([
      { id: 'a', name: 'A', planetId: 'planet-nope', orbitSlot: 1, welcomeRoomId: 'r' },
      { junk: true },
    ]));
    expect(readStationRecords()).toEqual([
      { id: 'a', name: 'A', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'r' },
    ]);
  });
});

/** Runs `fn` against a stand-in document whose elements appear on first
 *  lookup, for the holotable's DOM paths. */
function withFakeDocument(fn: (els: Map<string, { style: Record<string, string>; textContent: string }>) => void): void {
  const els = new Map<string, { style: Record<string, string>; textContent: string; innerHTML: string; disabled?: boolean }>();
  (globalThis as { document?: unknown }).document = {
    getElementById: (id: string) => {
      if (!els.has(id)) els.set(id, { style: {}, textContent: '', innerHTML: '' });
      return els.get(id);
    },
  };
  try {
    fn(els);
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
}

describe('solar map station bodies', () => {
  it('keeps the Furlong body where it always was, now moving on its true orbit', () => {
    const [furlong] = stationBodies([DEFAULT_STATION_RECORD]);
    expect(furlong).toMatchObject({ id: 'furlong-station', parentId: 'planet-sovereign', orbitRadius: 35 });
    expect(furlong.angleAt!(ORBIT_EPOCH_MS)).toBeCloseTo(2.1, 12);
    expect(furlong.description).toContain('400 km up · 7.67 km/s · one orbit every 1m 32s.');
  });

  it('shows both stations around Sovereign on the holotable and marks the current one', () => {
    const atlas = twoStations();
    const stations = listStations(atlas, []);
    const map = new SolarSystemMap();
    map.refreshStations(stations, stationForRoom('yard-b', atlas, stations));
    expect(map.stationIds()).toEqual([DEFAULT_STATION_ID, 'station:yard-a']);
    expect(map.getPlayerLocationId()).toBe('station:yard-a');
    const bodies = stationBodies(stations);
    expect(bodies.every((b) => b.parentId === 'planet-sovereign')).toBe(true);
    expect(bodies[1].orbitRadius).toBeGreaterThan(bodies[0].orbitRadius);
  });

  it('rebinds the selection when a station is renamed', () => {
    const map = new SolarSystemMap();
    const rec = { id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'r' };
    map.refreshStations(listStations({}, [rec]), null);
    (map as unknown as { selectedBody: unknown }).selectedBody = stationBodies([rec])[0];
    map.refreshStations(listStations({}, [{ ...rec, name: 'L4 DEPOT' }]), null);
    expect((map as unknown as { selectedBody: { name: string } }).selectedBody.name).toBe('L4 DEPOT');
  });

  it('looks down from the north: a growing angle turns counter-clockwise on screen', () => {
    const a = screenOffset(0, 10);
    const b = screenOffset(Math.PI / 2, 10);
    expect(a.dx).toBeCloseTo(10, 12);
    expect(b.dy).toBeCloseTo(-10, 12); // up the screen (canvas y grows downward)
  });

  it('updates "you are here" before repainting a kept selection', () => {
    withFakeDocument((els) => {
      const atlas = twoStations();
      const stations = listStations(atlas, []);
      const map = new SolarSystemMap();
      (map as unknown as { container: unknown }).container = {}; // mounted, for the repaint path
      map.refreshStations(stations, stationForRoom('lounge', atlas, stations));
      (map as unknown as { selectedBody: unknown }).selectedBody = stationBodies(stations)[0]; // Furlong
      map.refreshStations(stations, stationForRoom('yard-b', atlas, stations));
      expect(els.get('map-player-loc')?.textContent).toBe('YARD-A');
      expect(els.get('map-travel-btn')?.textContent).toBe('TRAVEL TO FURLONG LOBBY STATION');
    });
  });

  it('hides the details of a selected station that is gone', () => {
    withFakeDocument((els) => {
      const rec = { id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'r' };
      const map = new SolarSystemMap();
      (map as unknown as { container: unknown }).container = {};
      const internals = map as unknown as { selectedBody: unknown };
      internals.selectedBody = stationBodies([rec])[0];
      map.refreshStations(listStations({}, [rec]), DEFAULT_STATION_RECORD);
      expect(els.get('map-selection-details')?.style.display).toBe('flex');
      map.refreshStations(listStations({}, []), DEFAULT_STATION_RECORD);
      expect(internals.selectedBody).toBeNull();
      expect(els.get('map-selection-details')?.style.display).toBe('none');
    });
  });

  it('shows the location as unknown when no listed station holds the current room', () => {
    withFakeDocument((els) => {
      const rec = { id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'r' };
      const stations = listStations({}, [rec]);
      const map = new SolarSystemMap();
      (map as unknown as { container: unknown }).container = {};
      map.refreshStations(stations, DEFAULT_STATION_RECORD);
      // A trip under way keeps the station it left from.
      const internals = map as unknown as { travelDestination: unknown; selectedBody: unknown };
      internals.travelDestination = stationBodies(stations)[1];
      map.refreshStations(stations, null);
      expect(map.getPlayerLocationId()).toBe(DEFAULT_STATION_ID);
      // With no trip, a room no station holds is somewhere unknown, not Furlong.
      internals.travelDestination = null;
      internals.selectedBody = stationBodies(stations)[0]; // Furlong
      map.refreshStations(stations, null);
      expect(map.getPlayerLocationId()).toBe('');
      expect(els.get('map-player-loc')?.textContent).toBe('UNKNOWN');
      expect(els.get('map-travel-btn')?.textContent).toBe('TRAVEL TO FURLONG LOBBY STATION');
    });
  });

  it('keeps a holotable trip on its destination\'s refreshed body, and calls it off when the station is gone', () => {
    const rec = { id: 'l4', name: 'L4 YARD', planetId: DEFAULT_PLANET_ID, orbitSlot: 1, welcomeRoomId: 'r' };
    const map = new SolarSystemMap();
    map.refreshStations(listStations({}, [rec]), null);
    const internals = map as unknown as { travelDestination: { id: string; name: string } | null };
    internals.travelDestination = stationBodies([rec])[0];
    map.refreshStations(listStations({}, [{ ...rec, name: 'L4 DEPOT' }]), null);
    expect(internals.travelDestination?.name).toBe('L4 DEPOT');
    map.refreshStations(listStations({}, []), DEFAULT_STATION_RECORD);
    expect(internals.travelDestination).toBeNull();
    expect(map.getPlayerLocationId()).toBe(DEFAULT_STATION_ID);
  });

  it('defaults to Furlong as the player location, as before', () => {
    expect(new SolarSystemMap().getPlayerLocationId()).toBe('furlong-station');
  });
});
