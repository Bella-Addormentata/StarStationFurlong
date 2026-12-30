/**
 * ⛏️🚏 The mines with nobody in the game: the background program's own bundle (ferryNodeEntry.ts)
 * sends a ferry with mining robots to the rocks until they can bring in no more, and keeps an
 * outpost there, whose robots fill the crates that a ferry calls for
 * (ferryNodeTestKit.ts plays the background program). 🔧 And robots that are
 * being built are ready in time.
 */

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
// @ts-expect-error — a plain ES module with no types, shared with the build script.
import { buildFerryBundle } from '../scripts/ferryBundle.mjs';
import { SITES } from './digSites';
import { applyDeparturesPublish } from './departuresDoc';
import { DEN, FERRY, PORT, T0, TestProgram, docks, keyOf, world } from './ferryNodeTestKit';
import { addCrate, addRack, label, standing } from './loaderTestKit';
import { noOre } from './ore';
import { startCheckpoint } from './pilotRoute';
import { TANK_CAPACITY } from './shipDoc';
import { SITE_SLOT, checkpointKey, checkpointToWire, parseCheckpointKey, routeIn, routeToWire } from './shipRoute';
import type { RouteStop, ShipRoute } from './shipRoute';
import { siteAt } from './stations';

const { text } = (await buildFerryBundle()) as { text: string };
const [SEC, MIN] = [1000, 60_000];
const RING = siteAt('ring', 'planet-sovereign');
const THERE = SITES.ring.travelMs;
const EMPTY = { ...noOre(), iron: 0 };
const everybodys = label(undefined, { opens: 'all' });

const side = (rooms: Map<string, Y.Doc>, room: string) => ({ room, doc: rooms.get(room)! });
const units = (rooms: Map<string, Y.Doc>, room: string): number[] => standing(side(rooms, room)).map(([n]) => n).sort((a, b) => a - b);

/** The Den, a ferry, and what it calls at among the rocks: nothing, or an outpost (the Port's room,
 *  parked there). A loader robot and a rack at both gates. */
function mines(den: Partial<RouteStop>, rocks: Partial<RouteStop>, outpost: boolean): { rooms: Map<string, Y.Doc>; leaves: number } {
  const rooms = world();
  if (!outpost) rooms.delete(PORT);
  for (const [room, doc] of rooms) {
    if (room === FERRY) continue;
    addRack({ room, doc }, 'rack-1');
    doc.getMap('furniture').set('dock-1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
    doc.getMap('robot').set('cfg:dock-1', { routine: 'load' });
  }
  addRack(side(rooms, FERRY), 'rack-1');
  rooms.get(PORT)?.getMap('ship').set('flight', { status: 'docked', locationId: RING, etaAt: T0 - 60 * MIN });
  const ship = rooms.get(FERRY)!.getMap('ship');
  const { route: was } = routeIn(ship, T0) as unknown as { route: ShipRoute & { startedAt: number } };
  const [here, there] = was.stops;
  const { berth, ...bare } = there;
  const route = { ...was, stops: [
    // (A program that has just begun goes by nobody's word for two minutes.)
    { ...here, waitSecs: 180, ...den },
    { ...bare, stationId: RING, name: 'The Silent Ring', orbitSlot: SITE_SLOT, site: 'ring' as const, ...(outpost && { berth }), ...rocks },
  ] };
  const start = startCheckpoint(route, { at: T0, pilot: 'robot', fuel: 20 * TANK_CAPACITY })!;
  ship.set('route', routeToWire(route));
  ship.set(checkpointKey(T0, 0, 'start'), checkpointToWire(start));
  for (const [room, doc] of rooms) {
    if (room === FERRY) continue;
    const boards = doc.getMap('departures');
    for (const key of [...boards.keys()]) boards.delete(key);
    applyDeparturesPublish(doc, { shipRoomId: FERRY, name: 'THE SHUTTLE', capacity: 20 * TANK_CAPACITY, route, checkpoints: [start], at: T0 }, T0);
  }
  return { rooms, leaves: start.departAt };
}

/** Mining robots in a module, which share a charging dock. */
function miners(doc: Y.Doc, n: number): void {
  doc.getMap('furniture').set('miner-0', { kind: 'charging-dock', x: 1, z: 1, rot: 0, movable: true });
  for (let i = 0; i < n; i++) doc.getMap('robot').set(i ? `bot:miner-${i}` : 'cfg:miner-0', { routine: 'dig', ...(i && { dock: 'miner-0', since: T0 }) });
}

function programs(rooms: Map<string, Y.Doc>) {
  const all = [DEN, PORT].filter((room) => rooms.has(room)).map((room) => new TestProgram(text, rooms, room, keyOf(room), { dock: 0, castOff: 0, write: 0 }));
  /** Till then, or until that is so. (Every `each` seconds, where nothing happens for long.) */
  const fly = async (from: number, to: number, each = 1, until?: () => boolean): Promise<number | null> => {
    for (let t = from; t <= to; t += each * SEC) {
      for (const program of all) await program.step(t);
      if (until?.()) return t;
    }
    return null;
  };
  return { all, fly };
}

describe('the mines with nobody in the game', () => {
  it('a ferry digs until its robots are done, and comes home with full crates', async () => {
    const { rooms, leaves } = mines({ unload: 'all', load: 'none' }, { load: 'dig' }, false);
    const ferry = rooms.get(FERRY)!;
    miners(ferry, 2);
    addCrate(side(rooms, FERRY), 'crate-a', everybodys, EMPTY, 'rack-1:0');
    addCrate(side(rooms, FERRY), 'crate-b', everybodys, EMPTY, 'rack-1:1');
    const { all, fly } = programs(rooms);
    const left = await fly(T0, leaves + 20 * SEC, 1, () => docks(rooms).ferry === null);
    expect(left).not.toBeNull();
    // The keeper of the gate that it left writes down how long it digs.
    await fly(left! + SEC, leaves + 30 * SEC);
    const { checkpoints } = routeIn(ferry.getMap('ship'), leaves + 30 * SEC);
    const dig = checkpoints.find((e) => e.kind === 'dig');
    expect(dig).toMatchObject({ legSeq: 1, stayStart: leaves + THERE, pilot: 'robot' });
    const home = (dig as { arriveAt: number }).arriveAt;
    // Two robots, fifty units each, and a minute for a unit: the hopper, and no more than the ship can carry.
    expect(home - THERE - (leaves + THERE)).toBeGreaterThanOrEqual(50 * MIN);
    expect(home - THERE - (leaves + THERE)).toBeLessThanOrEqual(52 * MIN);
    // It stays at home for half a minute only: docking and the robot's way take longer than that.
    const { route } = routeIn(ferry.getMap('ship'), leaves + 30 * SEC) as unknown as { route: ShipRoute };
    ferry.getMap('ship').set('route', routeToWire({ ...route, stops: route.stops.map((stop, i) => (i === 0 ? { ...stop, waitSecs: 30 } : stop)) }));
    await fly(leaves + 40 * SEC, home - 3 * MIN, 10);
    expect(docks(rooms).ferry).toBeNull();
    const back = await fly(home - 3 * MIN, home + 30 * SEC, 1, () => docks(rooms).ferry === DEN);
    expect(back! - home).toBeLessThan(15 * SEC);
    // It waits for the robot, and leaves once both crates are off.
    const again = await fly(back! + SEC, home + 5 * MIN, 1, () => docks(rooms).ferry === null);
    expect([units(rooms, FERRY), units(rooms, DEN)]).toEqual([[], [50, 50]]);
    expect(again! - home).toBeGreaterThan(MIN);
    for (const { bundle, writes } of all) {
      expect(bundle.missed()).toEqual([]);
      expect(writes.filter(({ landed }) => !landed)).toEqual([]);
    }
  });

  it('an outpost fills its crates, and a ferry brings empty ones and takes the full ones away', async () => {
    const { rooms, leaves } = mines({ unload: 'all', load: 'waiting' }, { unload: 'all', load: 'waiting' }, true);
    const post = rooms.get(PORT)!;
    miners(post, 2);
    post.getMap('racks').set('out:rack-1', true);
    addCrate(side(rooms, PORT), 'crate-a', everybodys, { ...noOre(), iron: 45 }, 'rack-1:0');
    // The empty ones for the outpost stand in a rack marked OUT.
    addRack(side(rooms, DEN), 'rack-2', true, 4);
    addCrate(side(rooms, DEN), 'crate-b', everybodys, EMPTY, 'rack-2:0');
    addCrate(side(rooms, DEN), 'crate-c', everybodys, EMPTY, 'rack-2:1');
    const { all, fly } = programs(rooms);
    const there = leaves + THERE;
    expect(await fly(T0, there + 30 * SEC, 1, () => docks(rooms).ferry === PORT)).toBeGreaterThanOrEqual(there);
    expect(units(rooms, FERRY)).toEqual([0, 0]);
    // Both robots have dug since the beginning. The module holds a hundred units, as any of its size:
    // with those in the crate they have so many in 28 minutes, and empty their hoppers.
    await fly(there + 30 * SEC, T0 + 27 * MIN);
    expect(units(rooms, PORT)).toEqual([0, 0, 45]);
    const full = await fly(T0 + 27 * MIN, T0 + 30 * MIN, 1, () => units(rooms, PORT).includes(50));
    expect(full).toBeGreaterThanOrEqual(T0 + 28 * MIN);
    expect(await fly(full!, T0 + 45 * MIN, 1, () => units(rooms, DEN).length === 2)).not.toBeNull();
    expect(units(rooms, DEN)).toEqual([50, 50]);
    expect(units(rooms, PORT)).toHaveLength(1);
    for (const { bundle } of all) expect(bundle.missed()).toEqual([]);
  }, 60_000);

  it('🔧 a robot that is being built is ready in time, at a gate and aboard a ferry before that leaves', async () => {
    const { rooms, leaves } = mines({ waitSecs: 600 }, { load: 'waiting' }, true);
    // (A later version may keep more of it.)
    const made = (hours: number) => ({ by: { key: 'robin', name: 'Robin' }, at: T0, hours, took: { beam: 3, plate: 2, insulation: 1, copper: 4 }, tool: 'welder' });
    const build = (room: string, dock: string, hours: number): (() => unknown) => {
      const robots = rooms.get(room)!.getMap('robot');
      robots.set('bot:built-a', { dock, since: T0, routine: 'load' });
      robots.set('made:built-a', made(hours));
      return () => robots.get('made:built-a');
    };
    rooms.get(FERRY)!.getMap('furniture').set('dock-1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
    const [atDen, atPost, aboard] = [build(DEN, 'dock-1', 4), build(PORT, 'dock-1', 5), build(FERRY, 'dock-1', 6)];
    const { all, fly } = programs(rooms);
    expect(await fly(T0, T0 + 4 * MIN - SEC)).toBeNull();
    expect([atDen(), atPost(), aboard()]).toEqual([made(4), made(5), made(6)]);
    for (const [minutes, is, latest] of [[4, atDen, T0 + 4.25 * MIN], [5, atPost, T0 + 5.25 * MIN], [6, aboard, leaves - 10 * SEC]] as const) {
      expect(await fly(T0 + minutes * MIN, latest, 1, () => (is() as { done?: boolean }).done === true), `${minutes}`).not.toBeNull();
      expect(is()).toEqual({ ...made(minutes), done: true });
    }
    expect(docks(rooms).ferry).toBe(DEN);
    for (const { bundle, writes } of all) {
      expect(bundle.missed()).toEqual([]);
      expect(writes.filter(({ landed }) => !landed)).toEqual([]);
    }
  });

  it('nothing docks at an outpost that has flown home', async () => {
    const { rooms, leaves } = mines({}, { load: 'waiting' }, true);
    rooms.get(PORT)!.getMap('ship').set('flight', { status: 'docked', locationId: 'st-somewhere' });
    const { fly } = programs(rooms);
    const there = leaves + THERE;
    expect(await fly(T0, there + 5 * MIN, 1, () => docks(rooms).ferry === PORT)).toBeNull();
    expect([...rooms.get(FERRY)!.getMap('ship').keys()].map((key) => parseCheckpointKey(key)?.kind).filter(Boolean)).not.toContain('hold');
  });
});
