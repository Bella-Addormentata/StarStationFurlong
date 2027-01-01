/** 🔗 Which modules have hoses between them (pipes.ts), and what they share by that: water, CO₂, hydrogen for the fuel cells. */
import { describe, expect, it } from 'vitest';
import type { HydrogenWord } from './hydrogen';
import { bareDoor, type Carries, type HoseWord } from './hoseLine';
import { isPiped, pipedGroups, pipedWith, storeOf, unpiped } from './pipes';
import type { PowerNews } from './power';
import { airAndPowerAt } from './stationAir';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';
import { gridPowerAt } from './stationPower';
import { owedToOthers, shareWater, type WaterNews } from './water';
import { waterBeside, waterMoved, waterOwed } from './waterHere';

const SMALL = { cols: 1, rows: 1 };

const NOW = 1e12;
const WALLS = { n: 'y-', s: 'y+', e: 'x+', w: 'x-' } as const;
const to = (targetRoomId: string, farDoor: keyof typeof WALLS, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
const room = (roomId: string, doors: Partial<Record<keyof typeof WALLS, AtlasDoor>>, more: Partial<AtlasEntry> = {}): AtlasEntry => ({
  roomId, name: roomId.toUpperCase(), lastSeen: 1, dims: SMALL, ...more,
  doors: Object.fromEntries(Object.entries(doors).map(([id, door]) => [id, { ...door, wall: WALLS[id as keyof typeof WALLS], lateral: 0 }])),
});
const atlasOf = (...rooms: AtlasEntry[]): Record<string, AtlasEntry> => Object.fromEntries(rooms.map((r) => [r.roomId, r]));
const hose = (a: string, b: string, carries: Carries = 'all', open = true, ports = [0, 1]): HoseWord =>
  ({ id: 'hose-1', at: 5, ends: [{ room: a, port: ports[0] }, { room: b, port: ports[1] }], carries, to: open ? 1 : null });

/** lab, hub and den in a row, and a ship at the hub's dock. */
const row = (words: Partial<Record<string, HoseWord[]>> = {}, more: Partial<Record<string, Partial<AtlasEntry>>> = {}): Record<string, AtlasEntry> => atlasOf(
  room('hub', { n: to('lab', 's'), s: to('den', 'n'), e: to('ship', 'w', true) }, { hoses: words.hub, ...more.hub }),
  room('lab', { s: to('hub', 'n') }, { hoses: words.lab, ...more.lab }),
  room('den', { n: to('hub', 's') }, { hoses: words.den, ...more.den }),
  room('ship', { w: to('hub', 'e', true) }, { hoses: words.ship, ...more.ship }),
);
const HULL = ['hub', 'lab', 'den'];
const BARE = bareDoor('hub', 'lab', 9);
/** Past the hub, from the den's near end to the lab's. */
const ROUND = hose('den', 'lab', 'all', true, [0, 2]);

describe('which modules have hoses between them', () => {
  it('are all that are joined for good, where nothing else is down: as in every station from before', () => {
    expect(pipedGroups(row(), HULL, 'water')).toEqual([['den', 'hub', 'lab']]);
    expect([pipedWith(row(), 'hub', 'fuel'), unpiped(row(), 'hub')]).toEqual([['den', 'hub', 'lab'], []]);
    // A docked ship is none of them, and nor is one that nobody knows.
    expect([pipedWith(row(), 'ship', 'fuel'), pipedWith(row(), 'constructor', 'fuel'), pipedGroups(row(), [], 'fuel')]).toEqual([['ship'], ['constructor'], []]);
  });
  it('not one that players built by hand, until a hose goes there that is open and carries it', () => {
    for (const words of [{ hub: [BARE] }, { lab: [BARE] }]) expect(pipedGroups(row(words), HULL, 'water')).toEqual([['den', 'hub'], ['lab']]);
    expect(unpiped(row({ hub: [BARE] }), 'lab')).toEqual([{ room: 'hub', lacks: ['fuel', 'water', 'carbondioxide'], shut: [] }]);
    expect(unpiped(row({ hub: [BARE], lab: [hose('hub', 'lab', 'water', false)] }), 'hub')).toEqual([{ room: 'lab', lacks: ['fuel', 'water', 'carbondioxide'], shut: ['water'] }]);
    expect(pipedGroups(row({ hub: [BARE, hose('hub', 'lab', 'all', false)] }), HULL, 'water')).toHaveLength(2);
    const wet = row({ hub: [BARE], lab: [hose('lab', 'hub', 'water')] });
    expect([pipedGroups(wet, HULL, 'water').length, pipedGroups(wet, HULL, 'fuel').length, unpiped(wet, 'hub')]).toEqual([1, 2, [{ room: 'lab', lacks: ['fuel', 'carbondioxide'], shut: [] }]]);
    // (It can go to another module than the one next door, too.)
    expect(pipedGroups(row({ hub: [BARE], lab: [ROUND] }), HULL, 'fuel')).toHaveLength(1);
    // One that was taken off again is none.
    expect(pipedGroups(row({ hub: [BARE, hose('hub', 'lab')], lab: [{ id: 'hose-1', at: 6, off: true }] }), HULL, 'fuel')).toHaveLength(2);
  });
  it('not by one whose ends have come too far apart, as the module in between got longer', () => {
    const at = (rows: number): Record<string, AtlasEntry> => row({ hub: [BARE], lab: [ROUND] }, { hub: { dims: { cols: 1, rows } } });
    expect([1, 3, 1].map((rows) => pipedGroups(at(rows), HULL, 'fuel').length)).toEqual([1, 2, 1]);
    expect(isPiped(at(3), 'lab', 'hub', 'fuel')).toBe(false);
  });
  it('as two of them can tell by what is down in either, or in records that are read', () => {
    const fitted = hose('hub', 'lab');
    expect([row(), row({ hub: [bareDoor('hub', 'den', 7)] })].map((atlas) => isPiped(atlas, 'hub', 'lab', 'fuel'))).toEqual([true, true]);
    for (const at of ['hub', 'lab']) {
      const words = [[BARE], [BARE, hose('hub', 'lab', 'all', false)], [BARE, hose('hub', 'lab', 'water')], [BARE, fitted]];
      expect(words.map((all) => isPiped(row({ [at]: all }), 'lab', 'hub', 'fuel'))).toEqual([false, false, false, true]);
    }
    expect([isPiped(row(), 'lab', 'hub', 'fuel', [BARE]), isPiped(row({ lab: [BARE] }), 'lab', 'hub', 'fuel', [fitted])]).toEqual([false, true]);
  });
  it('and so which of the tanks are for a module', () => {
    const [own, far] = pipedGroups(row({ hub: [BARE] }), HULL, 'fuel').map((rooms) => ({ rooms }));
    expect([undefined, 'lab', 'den', 'hub', 'ship'].map((from) => storeOf(from, own, [far]))).toEqual([own, far, own, own, undefined]);
    expect([undefined, 'lab', 'den'].map((from) => storeOf(from, undefined, [far]))).toEqual([undefined, far, undefined]);
  });
});

describe('what goes only there', () => {
  const water = (brought: number, needs = 0, owes = 0): Partial<AtlasEntry> => ({ power: { use: 0, make: 0, water: { brought, pools: needs ? [{ needs, at: 1 }] : [], ...(owes && { owes }) } } as PowerNews });
  const waterAt = (atlas: Record<string, AtlasEntry>, id: string) =>
    shareWater([...waterBeside(atlas, id), { roomId: id, water: (atlas[id].power as PowerNews).water! }], id, waterOwed(atlas, id), waterMoved(atlas, id));
  it('is the water', () => {
    const more = { hub: water(10), lab: water(3, 30), den: water(0) };
    expect(waterAt(row({}, more), 'lab')).toMatchObject({ modules: 3, brought: 13, has: [13] });
    expect(waterAt(row({ hub: [BARE] }, more), 'lab')).toMatchObject({ modules: 1, brought: 3, has: [3], lacks: 27 });
    expect(waterAt(row({ hub: [BARE] }, more), 'hub')).toMatchObject({ modules: 2, left: 10 });
  });
  it('which is there once: what the one took of the other’s stays gone as the hose comes off', () => {
    const more = { hub: water(10), lab: water(0, 0, 4), den: water(3) };
    expect([waterAt(row({}, more), 'hub').left, waterAt(row({ hub: [BARE] }, more), 'hub').left, waterAt(row({ hub: [BARE] }, more), 'lab')]).toMatchObject([9, 9, { left: 0, lacks: 4 }]);
    const of = (roomId: string, brought: number, owes = 0) => [{ roomId, water: { brought, owes, pools: [] } }];
    const groups = [of('a', 3), of('b', 0, 5), of('c', 4), of('d', 9)];
    expect(groups.map(([{ roomId }]) => owedToOthers(groups, roomId))).toEqual([3, 0, 2, 0]);
  });
  it('and what it took stays its own affair: ice that melts there later is for that module', () => {
    const wet = (news: Partial<WaterNews>): Partial<AtlasEntry> => ({ power: { use: 0, make: 0, water: { brought: 0, pools: [], ...news } } as PowerNews });
    const left = (lab: Partial<WaterNews>, hoses: HoseWord[] = [BARE]): number[] => {
      const atlas = row({ hub: hoses }, { hub: wet({ brought: 10 }), lab: wet(lab), den: wet({}) });
      // (All of its own can be taken out again in either.)
      if (hoses.length > 0) for (const id of ['hub', 'lab']) expect(waterAt(atlas, id)).toMatchObject({ own: waterAt(atlas, id).left, elsewhere: [] });
      return ['hub', 'lab'].map((id) => waterAt(atlas, id).left);
    };
    // A clone in the lab took 4 while the hose was open…
    expect(left({ owes: 4, lent: { hub: 4 } }, [])).toEqual([6, 6]);
    expect(left({ owes: 4, lent: { hub: 4 } })).toEqual([6, 0]);
    // …and then somebody put 2, and 7 ice in.
    expect(left({ owes: 2, lent: { hub: 4 } })).toEqual([6, 2]);
    expect(left({ brought: 3, lent: { hub: 4 } })).toEqual([6, 7]);
    expect(left({ brought: 3, lent: { hub: 4 } }, [])).toEqual([13, 13]);
    // (A module that has left the station since has taken its water along.)
    expect(left({ owes: 2, lent: { gone: 4 } })).toEqual([8, 0]);
  });
  it('is the CO₂, though the air is for all: scrubbers fill the tanks that hoses go to from them', () => {
    const air = (scrubs: number, hold: number): Partial<AtlasEntry> => ({ dims: { cols: 2, rows: 2 }, power: { use: 0, make: 0, co2Tank: hold, air: { builtIn: 2, oxygen: scrubs, scrubs, plants: 0, players: 0 } } });
    const more = { hub: air(4, 48_000), lab: air(2, 6000), den: {} };
    const at = (atlas: Record<string, AtlasEntry>, id: string) => airAndPowerAt(atlas, id, { cols: 2, rows: 2 }, 5, NOW).air!;
    expect(at(row({}, more), 'hub').co2).toMatchObject({ hold: 54_000, scrubs: 6, rate: 5000 });
    const [hub, lab] = ['hub', 'lab'].map((id) => at(row({ hub: [BARE] }, more), id));
    expect([hub.enoughFor, hub.co2, hub.co2Apart]).toMatchObject([at(row({}, more), 'hub').enoughFor, { hold: 48_000, scrubs: 4, rate: 4000 }, [{ hold: 6000, rate: 1000, tanks: [{ roomId: 'lab' }] }]]);
    expect(lab.co2).toEqual(hub.co2Apart![0]);
    // (It goes on through a module that we only know of by the doors to it, as power and water do.)
    const { hub: _, ...known } = row({ lab: [bareDoor('lab', 'gone', 5)] }, { ...more, den: air(1, 7000) });
    expect(at(known, 'lab').co2).toMatchObject({ hold: 13_000, scrubs: 3, rooms: ['den', 'hub', 'lab'] });
  });
  it('is the hydrogen, though the power is for all: fuel cells run on the tanks that hoses go to from them', () => {
    const word = (held: number): HydrogenWord => ({ held, hold: 10_000, rate: 0, at: NOW });
    const power = (use: number, make: number, more: Partial<PowerNews> = {}): PowerNews => ({ use, make, ...more });
    const at = (words: HoseWord[], news: Record<string, PowerNews>, hydrogen: Record<string, HydrogenWord>, id = 'hub') =>
      gridPowerAt(row({ hub: words }, Object.fromEntries(HULL.map((one) => [one, { power: news[one], hydrogen: hydrogen[one] }]))), id, undefined, NOW)!;
    const short = { hub: power(9000, 4000, { fuelCells: 5000 }), lab: power(0, 0, { tank: 10_000 }), den: power(0, 0) };
    // The cells stand in the hub, and the tank in the lab.
    expect(at([], short, { lab: word(8000) })).toMatchObject({ short: 0, hydrogen: { gives: 5000, held: 8000 } });
    expect(at([BARE], short, { lab: word(8000) })).toMatchObject({ short: 5000, hydrogen: { gives: 0, held: 0 }, apart: [{ gives: 0, held: 8000, rate: 0 }] });
    // Each side has its own of both: together they are enough.
    const both = { ...short, hub: power(9000, 4000, { fuelCells: 3000, tank: 10_000 }), lab: power(0, 0, { fuelCells: 3000, tank: 10_000 }) };
    expect(at([BARE], both, { hub: word(1000), lab: word(8000) })).toMatchObject({ short: 0, hydrogen: { gives: 3000, held: 1000 }, apart: [{ gives: 2000, held: 8000 }] });
    expect(at([BARE], both, { hub: word(1000), lab: word(0) })).toMatchObject({ short: 5000, hydrogen: { gives: 0 }, apart: [{ gives: 0 }] });
    // And what there is to spare fills the one after the other.
    const spare = { hub: power(0, 5000, { split: 4000, tank: 10_000 }), lab: power(0, 0, { split: 4000, tank: 10_000 }), den: power(0, 0) };
    expect(at([BARE], spare, { hub: word(0), lab: word(0) })).toMatchObject({ hydrogen: { takes: 4000 }, apart: [{ takes: 1000 }] });
  });
});
