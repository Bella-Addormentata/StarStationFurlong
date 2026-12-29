// marketWay.ts tests: where a listing is and how one gets there, by what this game knows itself.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasEntry } from './stationAtlas';

/** What this game knows: the rooms, the stations, and the stops of the ferries that call here. */
const known = vi.hoisted(() => ({ atlas: {} as Record<string, unknown>, stops: [] as unknown[] }));
vi.mock('./freightHere', () => ({ stopsHere: () => known.stops }));
vi.mock('./stationAtlas', async (original) => ({ ...(await original<object>()), readAtlas: () => known.atlas }));

import type { Spot } from './market';
import { flightTo, sendingTo, spotAt, spotHere, wayReader } from './marketWay';
import { portableStationId, resolveStationAlias } from './planetSummary';
import { directoryFromStationRecords, setStationDirectory } from './stationDirectory';
import { listStations, registerStation, setRoomStationResolver, setStationRoomSource, siteAt } from './stations';

const stores = new Map<string, string>();
let here = '';

/** Rooms that are joined to each other, the first one to all the others. */
function joined(...rooms: Array<[id: string, name: string]>): void {
  const door = (id: string) => ({ targetSeed: '', targetRoomId: id, transient: false });
  const [[hub]] = rooms;
  rooms.forEach(([roomId, name], i) => {
    const doors = i === 0 ? Object.fromEntries(rooms.slice(1).map(([id]) => [`to-${id}`, door(id)])) : { back: door(hub) };
    known.atlas[roomId] = { roomId, name, lastSeen: 1, doors } as unknown as AtlasEntry;
  });
}
const station = (id: string, name: string, planetId: string, orbitSlot: number): void => {
  joined([`${id}-dock`, `${name} dock`], [`${id}-store`, `${name} store`]);
  registerStation({ id, name, planetId, orbitSlot, welcomeRoomId: `${id}-dock` });
};
const spot = (room: string, stationRoom = '', over: Partial<Spot> = {}): Spot => ({ room, roomName: 'Their room', station: stationRoom, stationName: 'Their station', ...over });
const look = (place: Spot, region = 'planet-sovereign') => wayReader()({ place, region });

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(key) ?? null, setItem: (key: string, value: string) => void stores.set(key, value), removeItem: (key: string) => void stores.delete(key) });
  Object.assign(known, { atlas: {}, stops: [] });
  station('home', 'Home', 'planet-sovereign', 1);
  station('moon', 'Moon base', 'planet-sovereign', 2);
  station('far', 'Far off', 'planet-aris', 1);
  setStationDirectory(directoryFromStationRecords(() => listStations(), () => undefined, () => null, () => null, (id) => resolveStationAlias(id), (id) => portableStationId(id)));
  setRoomStationResolver(null);
  setStationRoomSource(() => here);
  here = 'home-dock';
});

describe('where a listing is', () => {
  it('goes from this room to another planet', () => {
    const ways = [look(spot('home-dock')), look(spot('home-store')), look(spot('moon-store')), look(spot('far-store'), 'planet-aris'), look(spot('nowhere', 'nowhere-dock'))];
    expect(ways.map(({ way }) => way)).toEqual(['here', 'station', 'fly', 'planet', 'unmapped']);
    // A stop goes by any name that its station has there, and may be in a room that nobody here knows.
    for (const [name, room] of [['moon', 'moon-gate-9'], ['shared:moon-dock', 'moon-gate-9'], ['nobody knows this', 'moon-dock']]) {
      known.stops = [{ station: name, room, name: 'Moon base' }];
      expect([look(spot('moon-store')).way, look(spot('moon-gate-9', 'moon-dock')).way]).toEqual(['ferry', 'ferry']);
    }
  });

  it('has the names that this game knows, and those of the seller only for what it does not', () => {
    expect(look(spot('moon-store'))).toEqual({ way: 'fly', room: 'Moon base store', station: 'Moon base', planet: 'SOVEREIGN II', placeId: 'moon-dock' });
    expect(look(spot('nowhere', 'nowhere-dock'))).toEqual({ way: 'unmapped', room: 'Their room', station: 'Their station', planet: 'SOVEREIGN II', placeId: 'nowhere-dock' });
    // A room nobody here has been in, at a station that is known.
    expect(look(spot('moon-attic', 'moon-dock'))).toMatchObject({ way: 'fly', room: 'Their room', station: 'Moon base', placeId: 'moon-dock' });
  });

  it('goes by the planet that a known station is around, whatever the seller says', () => {
    expect(look(spot('moon-store'), 'planet-aris').way).toBe('fly');
    expect(look(spot('far-store'), 'planet-sovereign').way).toBe('planet');
    expect(look(spot('nowhere'), 'planet-nobody-knows')).toMatchObject({ way: 'planet', planet: 'ANOTHER PLANET' });
  });

  it('does not take the word of a seller whose room is known to be at another station', () => {
    expect(look(spot('moon-store', 'home-dock'))).toMatchObject({ way: 'fly', station: 'Moon base', placeId: 'moon-dock' });
    // Nor for one that nobody here has been in, where a door leads there.
    const attic = (known.atlas['moon-store'] as AtlasEntry).doors;
    attic.attic = { targetSeed: '', targetRoomId: 'moon-attic', transient: false };
    expect(look(spot('moon-attic', 'home-dock'))).toMatchObject({ way: 'fly', room: 'Their room', station: 'Moon base' });
    // But a ship may have gone there since.
    joined(['their-ship', 'Their ship']);
    expect(look(spot('their-ship', 'moon-dock'))).toMatchObject({ way: 'fly', room: 'Their ship', station: 'Moon base' });
    expect(look(spot('their-ship', 'home-dock')).way).toBe('station');
  });

  it('knows rooms that are joined to this one, and ferries to places that it has no station for', () => {
    joined(['wreck', 'Wreck'], ['wreck-hold', 'Hold']);
    known.stops = [{ station: 'shared:yard-dock', room: 'yard-gate', name: 'Yard' }];
    expect([spot('yard-gate'), spot('yard-shed', 'yard-dock'), spot('yard-shed')].map((place) => look(place).way)).toEqual(['ferry', 'ferry', 'unmapped']);
    here = 'wreck';
    expect(look(spot('wreck-hold')).way).toBe('station');
    // Nobody knows where this is, nor that, and so not that it is the same.
    here = 'limbo';
    known.stops = [{ station: 'shared:', room: 'yard-gate', name: 'Yard' }];
    expect(look(spot('nowhere')).way).toBe('unmapped');
  });

  it('knows a gate that a station has told of, in a room that nobody here has been in', () => {
    registerStation({ id: 'yard', name: 'Yard', planetId: 'planet-sovereign', orbitSlot: 3, welcomeRoomId: 'yard-dock', berths: [{ roomId: 'yard-gate', doorId: 'east', gate: 1 }] });
    expect(look(spot('yard-gate', 'home-dock'))).toMatchObject({ way: 'fly', station: 'Yard', placeId: 'yard-dock' });
  });

  it('knows the rooms around the player where the planet has no place left for their station', () => {
    for (let i = 0; i < 20; i++) registerStation({ id: `s${i}`, name: `S${i}`, planetId: 'planet-sovereign', orbitSlot: i, welcomeRoomId: `s${i}-dock` });
    joined(['wreck', 'Wreck'], ['wreck-hold', 'Hold']);
    here = 'wreck';
    expect(spotHere()!.place).toMatchObject({ station: '', stationName: '' });
    expect([look(spot('wreck-hold')).way, look(spot('nowhere')).way]).toEqual(['station', 'unmapped']);
  });

  it('looks through a full board at once', () => {
    known.stops = Array.from({ length: 12 }, (_, i) => ({ station: `stop-${i}`, room: `stop-${i}`, name: 'Stop' }));
    const at = wayReader();
    const from = performance.now();
    for (let i = 0; i < 2_000; i++) at({ place: spot(`room-${i}`, `station-${i}`), region: 'planet-sovereign' });
    expect(performance.now() - from).toBeLessThan(500);
  });

  it('takes a name that every object has for just another room', () => {
    for (const room of ['constructor', '__proto__', 'toString']) expect(look(spot(room, room))).toMatchObject({ way: 'unmapped', room: 'Their room' });
  });

  it('counts a ship for a part of the station it is docked at', () => {
    joined(['ship', 'Ship']);
    here = 'ship';
    setRoomStationResolver((room) => (room === 'ship' ? 'home' : null));
    expect([look(spot('ship')).way, look(spot('home-store')).way, look(spot('moon-store')).way]).toEqual(['here', 'station', 'fly']);
    expect(spotHere()).toEqual({ region: 'planet-sovereign', place: { room: 'ship', roomName: 'Ship', station: 'home-dock', stationName: 'Home' } });
  });
});

describe('what it takes to fly there', () => {
  it('is what the helm would say', () => {
    const trip = flightTo({ place: spot('moon-store'), region: 'planet-sovereign' });
    expect(trip!.fuel).toBeGreaterThan(0);
    expect(trip!.takes).toBeGreaterThan(0);
    expect([flightTo({ place: spot('far-store'), region: 'planet-aris' }), flightTo({ place: spot('nowhere'), region: 'planet-sovereign' })]).toEqual([null, null]);
  });

  it('goes to where an outpost is parked, and not to the orbit that it left', () => {
    joined(['mine', 'MINE ONE']);
    expect(flightTo({ place: spot('mine'), region: 'planet-sovereign' })!.fuel).not.toBe(35);
    Object.assign(known.atlas.mine as AtlasEntry, { rocks: { site: siteAt('ring', 'planet-sovereign'), at: 1 } });
    expect(flightTo({ place: spot('mine'), region: 'planet-sovereign' })).toEqual({ fuel: 35, waits: 0, takes: 90_000 });
    here = 'mine';
    expect(flightTo({ place: spot('moon-store'), region: 'planet-sovereign' })).toEqual({ fuel: 35, waits: 0, takes: 90_000 });
    expect(flightTo({ place: spot('mine'), region: 'planet-sovereign' })).toBeNull();
  });
});

describe('📮 where to send something for somebody', () => {
  it('is the stop of a ferry at their station, by whatever name, or the place itself where none calls there', () => {
    const stop = { station: 'shared:moon-dock', room: 'moon-gate-9', name: 'Moon base' };
    known.stops = [{ station: 'shared:home-dock', room: 'home-gate', name: 'Home' }, stop];
    expect([sendingTo({ place: spot('moon-store') }), sendingTo({ place: spot('moon-attic', 'moon-dock') })]).toEqual([stop, stop]);
    known.stops = [];
    expect(sendingTo({ place: spot('moon-store') })).toEqual({ station: 'shared:moon-dock', room: 'moon-store', name: 'Moon base' });
    // One that this game doesn't know goes by what its listing says.
    expect([sendingTo({ place: spot('nowhere', 'nowhere-dock') }), sendingTo({ place: spot('nowhere', '', { stationName: '' }) })]).toEqual([
      { station: 'station:nowhere-dock', room: 'nowhere', name: 'Their station' }, { station: 'station:nowhere', room: 'nowhere', name: 'Their room' }]);
    known.stops = [{ station: 'shared:yard-dock', room: 'yard-gate', name: 'Yard' }];
    expect(sendingTo({ place: spot('yard-shed', 'yard-dock') })).toBe(known.stops[0]);
  });

  it('is said in a listing by the names that this game has for it, or else by those of the stop', () => {
    expect(spotAt({ station: 'shared:moon-dock', room: 'moon-gate-9', name: 'The Moon' })).toEqual({
      region: 'planet-sovereign', place: { room: 'moon-gate-9', roomName: 'The Moon', station: 'moon-dock', stationName: 'Moon base' } });
    expect(spotAt({ station: 'far', room: 'far-store', name: 'Far' })).toEqual({ region: 'planet-aris', place: { room: 'far-store', roomName: 'Far off store', station: 'far-dock', stationName: 'Far off' } });
    expect(spotAt({ station: 'station:nowhere', room: 'nowhere', name: 'Yard' }).place).toEqual({ room: 'nowhere', roomName: 'Yard', station: '', stationName: 'Yard' });
    // Everybody who looks for it finds the way.
    expect(wayReader()(spotAt(sendingTo({ place: spot('moon-store') })))).toMatchObject({ way: 'fly', station: 'Moon base', placeId: 'moon-dock' });
  });
});

describe('where the player is', () => {
  it('goes into what they list', () => {
    here = 'home-store';
    expect(spotHere()).toEqual({ region: 'planet-sovereign', place: { room: 'home-store', roomName: 'Home store', station: 'home-dock', stationName: 'Home' } });
    here = '';
    expect(spotHere()).toBe(null);
  });
});
