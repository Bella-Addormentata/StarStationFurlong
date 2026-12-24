/**
 * ⚡ Power across a station, and over its docks (stationPower.ts).
 */
import { describe, expect, it } from 'vitest';
import type { HydrogenWord } from './hydrogen';
import type { PowerNews } from './power';
import { gridPowerAt } from './stationPower';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const kW = (use: number, make: number, ...shoreOff: string[]): PowerNews => ({ use: use * 1000, make: make * 1000, ...(shoreOff.length > 0 && { shoreOff }) });
const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
const room = (roomId: string, power: PowerNews | undefined, doors: Record<string, AtlasDoor> = {}, lastSeen = 1000): AtlasEntry =>
  ({ roomId, name: roomId.toUpperCase(), doors, ...(power && { power }), lastSeen });
const atlasOf = (...rooms: AtlasEntry[]): Record<string, AtlasEntry> => Object.fromEntries(rooms.map((r) => [r.roomId, r]));

/** A hub with a lab behind its north door and a ship at its east one. */
const docked = (hub: PowerNews | undefined, lab: PowerNews | undefined, ship: PowerNews | undefined) => atlasOf(
  room('hub', hub, { n: to('lab', 's'), e: to('ship', 'w', true) }), room('lab', lab, { s: to('hub', 'n') }), room('ship', ship, { w: to('hub', 'e', true) }),
);

describe('one station', () => {
  it('a module by itself has its own', () => {
    expect(gridPowerAt(atlasOf(room('hub', kW(6, 16))), 'hub')).toMatchObject({ use: 6000, make: 16000, short: 0, shore: [], comes: 0 });
    expect(gridPowerAt(atlasOf(room('hub', kW(20, 16))), 'hub')).toMatchObject({ short: 4000 });
  });

  it('modules joined through their vestibules share, whichever one is asked', () => {
    const atlas = atlasOf(
      room('hub', kW(20, 16), { n: to('lab', 's') }), room('lab', kW(6, 16), { s: to('hub', 'n'), n: to('den', 's') }), room('den', kW(9, 8), { s: to('lab', 'n') }),
    );
    for (const id of ['hub', 'lab', 'den']) expect(gridPowerAt(atlas, id)).toMatchObject({ use: 35000, make: 40000, short: 0 });
    expect(gridPowerAt(atlas, 'den')!.modules.map(({ roomId }) => roomId)).toEqual(['den', 'hub', 'lab']);
  });

  it('one not heard from counts for nothing, and is told of', () => {
    const grid = gridPowerAt(atlasOf(room('hub', kW(6, 16), { n: to('lab', 's') }), room('lab', undefined, { s: to('hub', 'n') })), 'hub')!;
    expect(grid).toMatchObject({ use: 6000, make: 16000 });
    expect(grid.modules[1]).toEqual({ roomId: 'lab', name: 'LAB', news: null });
  });

  it('anything else a module tells of is shared out the same way', () => {
    const atlas = docked(kW(6, 16), undefined, undefined);
    const air = (use: number, make: number) => () => ({ use, make });
    expect(gridPowerAt(atlas, 'ship', ({ roomId }) => (roomId === 'ship' ? air(4, 2) : air(2, 3))())).toMatchObject({ use: 4, make: 2, comes: 2, short: 0 });
  });

  it('another station has nothing to do with it, and a room the atlas lacks has none', () => {
    const atlas = atlasOf(room('hub', kW(6, 16)), room('far', kW(60, 16)));
    expect(gridPowerAt(atlas, 'hub')).toMatchObject({ use: 6000, short: 0 });
    expect(gridPowerAt(atlas, 'constructor')).toBeNull();
  });
});

describe('shore power', () => {
  it('the station gives a docked ship what it lacks, and each end says so', () => {
    const atlas = docked(kW(6, 16), kW(6, 16), kW(11, 8));
    expect(gridPowerAt(atlas, 'ship')).toMatchObject({
      use: 11000, make: 8000, short: 0, comes: 3000,
      shore: [{ here: { roomId: 'ship', doorId: 'w' }, far: { roomId: 'hub', name: 'HUB' }, state: 'on', comes: 3000 }],
    });
    for (const id of ['hub', 'lab']) {
      expect(gridPowerAt(atlas, id)).toMatchObject({
        use: 12000, short: 0, comes: -3000, shore: [{ here: { roomId: 'hub', doorId: 'e' }, far: { roomId: 'ship' }, state: 'on', comes: -3000 }],
      });
    }
  });

  it('a ship helps a station that is short', () => {
    expect(gridPowerAt(docked(kW(20, 16), kW(17, 16), kW(6, 30)), 'hub')).toMatchObject({ short: 0, comes: 5000 });
  });

  it('nobody gives what they need themselves', () => {
    const atlas = docked(kW(15, 16), kW(16, 16), kW(20, 8));
    expect(gridPowerAt(atlas, 'ship')).toMatchObject({ comes: 1000, short: 11000 });
    expect(gridPowerAt(atlas, 'hub')).toMatchObject({ comes: -1000, short: 0 });
  });

  it('nothing goes over where neither is short, or both are', () => {
    for (const ship of [kW(6, 8), kW(9, 8)]) {
      const hub = ship.use > ship.make ? kW(40, 16) : kW(6, 16);
      expect(gridPowerAt(docked(hub, kW(6, 16), ship), 'ship')).toMatchObject({ comes: 0, shore: [{ state: 'on', comes: 0 }] });
    }
  });

  it.each([
    ['at its own port', kW(11, 8, 'w'), kW(6, 16), 'offHere', 'offThere'],
    ["at the station's", kW(11, 8), kW(6, 16, 'e'), 'offThere', 'offHere'],
    ['at some other port only', kW(11, 8, 'x'), kW(6, 16, 'n'), 'on', 'on'],
  ])('switched off %s', (_, ship, hub, onShip, onHub) => {
    const atlas = docked(hub, kW(6, 16), ship);
    expect(gridPowerAt(atlas, 'ship')).toMatchObject({ short: onShip === 'on' ? 0 : 3000, shore: [{ state: onShip }] });
    expect(gridPowerAt(atlas, 'hub')).toMatchObject({ shore: [{ state: onHub }] });
  });

  it('a ship not heard from yet is given nothing', () => {
    expect(gridPowerAt(docked(kW(6, 16), kW(6, 16), undefined), 'hub')).toMatchObject({ comes: 0, shore: [{ state: 'unheard', comes: 0 }] });
  });

  it('a berth only one of the two tells of: not known, or long left', () => {
    const hub = room('hub', kW(6, 16), { e: to('ship', 'w', true) }, 2000);
    expect(gridPowerAt(atlasOf(hub, room('ship', kW(11, 8), {}, 1000)), 'hub')).toMatchObject({ shore: [{ state: 'unheard', comes: 0 }] });
    expect(gridPowerAt(atlasOf(hub, room('ship', kW(11, 8), {}, 3000)), 'hub')).toMatchObject({ shore: [], comes: 0 });
    expect(gridPowerAt(atlasOf(hub), 'hub')).toMatchObject({ shore: [{ far: { roomId: 'ship', name: 'Module' }, state: 'unheard' }] });
  });

  it('two ships at a station that can only help one: every game shares it out alike, and none gets it twice', () => {
    const rooms = [
      room('hub', kW(12, 16), { e: to('ship1', 'w', true), w: to('ship2', 'w', true) }),
      room('ship1', kW(11, 8), { w: to('hub', 'e', true) }), room('ship2', kW(11, 8), { w: to('hub', 'w', true) }),
    ];
    const seen = [rooms, [...rooms].reverse()].map((order) => ['hub', 'ship1', 'ship2'].map((id) => gridPowerAt(atlasOf(...order), id)!));
    expect(seen[0]).toEqual(seen[1]);
    const [hub, one, two] = seen[0];
    expect(hub).toMatchObject({ comes: -4000, short: 0 });
    expect(one.comes + two.comes).toBe(4000);
    expect(one.short + two.short).toBe(2000);
  });

  it('a ship of its own modules is one grid too', () => {
    const atlas = atlasOf(
      room('hub', kW(6, 16), { e: to('ship', 'w', true) }),
      room('ship', kW(20, 16), { w: to('hub', 'e', true), e: to('hold', 'w') }), room('hold', kW(10, 8), { w: to('ship', 'e') }),
    );
    expect(gridPowerAt(atlas, 'hold')).toMatchObject({ use: 30000, make: 24000, comes: 6000, short: 0 });
  });

  it('whatever the numbers: what goes over is had to spare and lacked, and nothing is lost', () => {
    let seed = 7;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let i = 0; i < 300; i++) {
      const at = Object.fromEntries(['hub', 'lab', 'ship'].map((id) => [id, kW(rand(30), rand(30))]));
      const atlas = docked(at.hub, at.lab, at.ship);
      const [hub, ship] = ['hub', 'ship'].map((id) => gridPowerAt(atlas, id)!);
      expect(hub.comes + ship.comes).toBe(0);
      for (const grid of [hub, ship]) {
        expect(grid.short).toBe(Math.max(0, grid.use - grid.make - grid.comes));
        if (grid.comes < 0) expect(grid.make + grid.comes).toBeGreaterThanOrEqual(grid.use);
        if (grid.comes > 0) expect(grid.make + grid.comes).toBeLessThanOrEqual(grid.use);
      }
    }
  });
});

describe('🔋 hydrogen', () => {
  const T = 1_800_000_000_000;
  const HOUR = 3_600_000;
  const cell = { fuelCells: 10_000 };
  const machine = { split: 4000, tank: 10_000 };
  const holds = (entry: AtlasEntry, held: number, rate = 0, hold = 10_000): AtlasEntry =>
    ({ ...entry, hydrogen: { held, hold, rate, at: T } satisfies HydrogenWord });
  const at = (atlas: Record<string, AtlasEntry>, id: string, now = T) => gridPowerAt(atlas, id, undefined, now)!;

  it('is not spoken of where there is none', () => {
    expect(at(atlasOf(room('hub', kW(6, 16))), 'hub')).not.toHaveProperty('hydrogen');
    // …nor where the machine was taken out long ago.
    expect(at(atlasOf(holds(room('hub', kW(6, 16)), 0, 0, 0)), 'hub')).not.toHaveProperty('hydrogen');
  });

  it('what is to spare goes in, as much as the machines take, and half comes back', () => {
    const hub = (use: number) => atlasOf(room('hub', { ...kW(use, 16), ...machine }));
    expect(at(hub(6), 'hub')).toMatchObject({ short: 0, hydrogen: { held: 0, hold: 10_000, takes: 4000, rate: 2000, gives: 0 } });
    expect(at(hub(15), 'hub').hydrogen).toMatchObject({ takes: 1000, rate: 500 });
    expect(at(hub(16), 'hub').hydrogen).toMatchObject({ takes: 0, rate: 0 });
  });

  it('a full tank takes no more', () => {
    expect(at(atlasOf(holds(room('hub', { ...kW(6, 16), ...machine }), 9000, 2000)), 'hub', T + HOUR).hydrogen).toMatchObject({ held: 10_000, takes: 0, rate: 0 });
  });

  it('the fuel cells of one module make up for the whole station, until it is empty', () => {
    const atlas = atlasOf(
      holds(room('hub', { ...kW(20, 16), ...machine }, { n: to('lab', 's') }), 500, -6000), room('lab', { ...kW(8, 6), ...cell }, { s: to('hub', 'n') }),
    );
    for (const id of ['hub', 'lab']) expect(at(atlas, id)).toMatchObject({ short: 0, hydrogen: { held: 500, gives: 6000, most: 10_000, rate: -6000 } });
    expect(at(atlas, 'hub', T + 0.08 * HOUR).short).toBe(0);
    expect(at(atlas, 'hub', T + 0.084 * HOUR)).toMatchObject({ short: 6000, hydrogen: { held: 0, gives: 0, rate: 0 } });
  });

  it('they do not start for nothing: what is lacking has to be within what they can give', () => {
    const hub = (use: number) => at(atlasOf(holds(room('hub', { ...kW(use, 16), ...machine, ...cell }), 6000)), 'hub');
    expect(hub(26)).toMatchObject({ short: 0, hydrogen: { gives: 10_000 } });
    expect(hub(27)).toMatchObject({ short: 11_000, hydrogen: { gives: 0, rate: 0 } });
  });

  it('shore power comes first, and hydrogen goes over no dock', () => {
    const [ship, station] = [{ ...kW(12, 8), ...machine, ...cell }, { ...kW(6, 7), ...machine, ...cell }];
    const atlas = docked(station, kW(6, 6), ship);
    atlas.ship = holds(atlas.ship, 5000);
    atlas.hub = holds(atlas.hub, 5000);
    expect(at(atlas, 'ship')).toMatchObject({ comes: 1000, short: 0, hydrogen: { held: 5000, gives: 3000 } });
    expect(at(atlas, 'hub')).toMatchObject({ comes: -1000, short: 0, hydrogen: { held: 5000, gives: 0, takes: 0 } });
    // …and a ship with none of its own is not helped out with the station's.
    expect(at(docked(station, kW(6, 6), kW(12, 8)), 'ship')).toMatchObject({ comes: 1000, short: 3000 });
  });

  it('tells also of the tanks across its docks, which fill with less while it draws on them', () => {
    const atlas = docked({ ...kW(6, 10), ...machine }, kW(6, 6), kW(9, 8));
    atlas.hub = holds(atlas.hub, 1000, 2000); // from when it had 4 kW to spare
    expect(at(atlas, 'ship')).toMatchObject({ comes: 1000, docked: [{ held: 1000, takes: 3000, rate: 1500, tanks: [{ roomId: 'hub' }] }] });
    expect(at(atlas, 'hub')).not.toHaveProperty('docked'); // the ship has no tanks
    expect(at(atlas, 'hub').hydrogen).toMatchObject({ rate: 1500 });
  });

  it('…and of those a ship further on draws on, but not of stations it has nothing to do with', () => {
    const atlas = docked({ ...kW(6, 6) }, kW(6, 6), { ...kW(6, 10), ...machine });
    atlas.hub.doors.w = to('tug', 'e', true);
    atlas.tug = room('tug', kW(8, 6), { e: to('hub', 'w', true) });
    atlas.far = room('far', { ...kW(6, 10), ...machine }, { n: to('pod', 's', true) });
    atlas.pod = room('pod', kW(8, 6), { s: to('far', 'n', true) });
    expect(at(atlas, 'tug').docked?.map(({ tanks }) => tanks[0].roomId)).toEqual(['ship']);
  });

  it('…but not where fuel cells are at work, nor where the shore power is off', () => {
    const short = docked({ ...kW(9, 6), ...machine, ...cell }, kW(6, 6), kW(6, 6));
    short.hub = holds(short.hub, 5000);
    expect(at(short, 'hub').hydrogen).toMatchObject({ gives: 3000 });
    expect(at(short, 'ship')).not.toHaveProperty('docked');
    const off = docked({ ...kW(6, 10), ...machine, shoreOff: ['e'] }, kW(6, 6), kW(9, 8));
    expect(at(off, 'ship')).not.toHaveProperty('docked');
  });

  it('where the last machine was taken out, what was in it is still to be written off', () => {
    const { hydrogen } = at(atlasOf(holds(room('hub', kW(6, 16)), 5000, 2000)), 'hub');
    expect(hydrogen).toMatchObject({ held: 0, hold: 0, gives: 0, takes: 0, rate: 0, tanks: [{ roomId: 'hub', hold: 0, word: { held: 5000 } }] });
  });

  it('a module not heard from keeps what was last said of its tanks', () => {
    const atlas = atlasOf(room('hub', { ...kW(6, 16), ...machine }, { n: to('lab', 's') }), holds(room('lab', undefined, { s: to('hub', 'n') }), 5000));
    expect(at(atlas, 'hub').hydrogen).toMatchObject({ hold: 10_000, tanks: [{ roomId: 'hub' }] });
  });
});
