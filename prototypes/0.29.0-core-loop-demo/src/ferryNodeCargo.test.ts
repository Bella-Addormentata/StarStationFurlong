/**
 * 🤖📦 Loader robots with nobody in the game: the background program's own bundle
 * (ferryNodeEntry.ts) loads and unloads a ferry by the orders of its stops, one step a second
 * (ferryNodeTestKit.ts plays the background program).
 */

import { describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
// @ts-expect-error — a plain ES module with no types, shared with the build script.
import { buildFerryBundle } from '../scripts/ferryBundle.mjs';
import type { CargoOrders } from './cargoOrders';
import { payIdOf } from './crates';
import { cratesIn } from './cratesDoc';
import { DEN, FERRY, FIRST, PORT, T0, TestProgram, docks, keyOf, world } from './ferryNodeTestKit';
import { loadNoted } from './loaderDoc';
import { addCrate, addRack, iron, label, standing } from './loaderTestKit';
import { routeIn, routeToWire } from './shipRoute';

const { text } = (await buildFerryBundle()) as { text: string };
const SEC = 1000;
const LEAVES = (FIRST.departAt - T0) / SEC;

/** The two stations and the ferry, with a rack in each and a loader robot at both gates, and these orders
 *  at the Den and at the Port. */
function harbour(den: CargoOrders, port: CargoOrders): Map<string, Y.Doc> {
  const rooms = world();
  for (const [room, doc] of rooms) {
    addRack({ room, doc }, 'rack-1');
    if (room === FERRY) continue;
    doc.getMap('furniture').set('dock-1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
    doc.getMap('robot').set('cfg:dock-1', { routine: 'load' });
  }
  const ship = rooms.get(FERRY)!.getMap('ship');
  const { route } = routeIn(ship, T0) as unknown as { route: Parameters<typeof routeToWire>[0] };
  ship.set('route', routeToWire({ ...route, stops: route.stops.map((stop, i) => ({ ...stop, ...[den, port][i] })) }));
  return rooms;
}

function keepers(rooms: Map<string, Y.Doc>, both = 1) {
  const all = Array.from({ length: both }, (_, n) => [DEN, PORT].map((room) => new TestProgram(text, rooms, room, keyOf(room), { dock: 0, castOff: 0, write: n * 3000 }))).flat();
  const fly = async (from: number, to: number, until?: () => boolean): Promise<number | null> => {
    for (let s = from; s <= to; s++) {
      for (const program of all) await program.step(T0 + s * SEC);
      if (until?.()) return s;
    }
    return null;
  };
  return { all, fly };
}
const side = (rooms: Map<string, Y.Doc>, room: string) => ({ room, doc: rooms.get(room)! });
const units = (rooms: Map<string, Y.Doc>, room: string): number[] => standing(side(rooms, room)).map(([n]) => n).sort((a, b) => a - b);
const sentTo = (room: string, more = {}) => label(room, { to: { station: `st-${room}`, room, name: room, at: T0 - 5000 }, ...more });

describe('loader robots with nobody in the game', () => {
  it('load a ferry until it is full, unload it at the other end, and send it back empty', async () => {
    const rooms = harbour({ load: 'full' }, { unload: 'all', load: 'none' });
    rooms.get(FERRY)!.getMap('players').set('somebody', { name: 'Cap', keyB64: 'cap' });
    addCrate(side(rooms, DEN), 'crate-a', sentTo(PORT, { pays: iron(4) }), iron(50));
    addCrate(side(rooms, DEN), 'crate-b', sentTo(PORT), iron(50));
    addCrate(side(rooms, DEN), 'crate-c', sentTo(PORT), iron(20));
    addCrate(side(rooms, PORT), 'crate-d', sentTo(DEN), iron(10));
    const { all, fly } = keepers(rooms, 2);
    await fly(0, 60);
    expect([units(rooms, DEN), units(rooms, FERRY)]).toEqual([[20], [50, 50]]);
    expect(loadNoted(rooms.get(DEN)!, FERRY)).toMatchObject({ units: 100, limit: 100, full: true });
    // It is full, so it leaves on time.
    const left = await fly(280, 330, () => docks(rooms).ferry === null);
    expect(left! - LEAVES).toBeLessThan(10);
    await fly(left! + 1, 480);
    expect(docks(rooms).ferry).toBe(PORT);
    expect([units(rooms, FERRY), units(rooms, PORT)]).toEqual([[], [10, 46, 50]]);
    expect(cratesIn(rooms.get(PORT)!).find(({ id }) => id === payIdOf(PORT, 'cap'))!.ore.iron).toBe(4);
    for (const { bundle, writes } of all) {
      expect(bundle.missed()).toEqual([]);
      expect(writes.filter(({ landed }) => !landed)).toEqual([]);
    }
  });

  it('keep it at the stop until it is full, and it leaves at the next chance then', async () => {
    const rooms = harbour({ load: 'full' }, { unload: 'all' });
    addCrate(side(rooms, DEN), 'crate-a', sentTo(PORT), iron(50));
    const { fly } = keepers(rooms);
    expect(await fly(0, 400, () => docks(rooms).ferry === null)).toBeNull();
    const { checkpoints } = routeIn(rooms.get(FERRY)!.getMap('ship'), T0 + 400 * SEC);
    const on = checkpoints.find((c) => c.kind === 'dock')!;
    expect(on).toMatchObject({ legSeq: 0, loads: T0 });
    addCrate(side(rooms, DEN), 'crate-b', sentTo(PORT), iron(50));
    await fly(401, 440);
    expect(units(rooms, FERRY)).toEqual([50, 50]);
    const next = ((on as { departAt: number }).departAt - T0) / SEC;
    expect(next).toBeGreaterThan(LEAVES);
    const left = await fly(441, 1200, () => docks(rooms).ferry === null);
    expect(left! - next).toBeGreaterThan(0);
    expect(left! - next).toBeLessThan(10);
  });

  it('let it go once it has waited as long as it may', async () => {
    const rooms = harbour({ load: 'full', longest: 600 }, {});
    const { fly } = keepers(rooms);
    const left = await fly(0, 1500, () => docks(rooms).ferry === null);
    expect(left).toBeGreaterThan(600);
    expect(left).toBeLessThan(600 + 600);
  });
});
