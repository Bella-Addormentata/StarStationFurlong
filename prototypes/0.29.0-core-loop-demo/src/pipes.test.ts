/** 🔗 Which modules have hoses between them (pipes.ts), and what they share by that: water, CO₂, hydrogen for the fuel cells. */
import { describe, expect, it } from 'vitest';
import type { HydrogenWord } from './hydrogen';
import { bareDoor, type Carries, type HoseWord } from './hoseLine';
import { pipedGroups, pipedWith, unpiped } from './pipes';
import type { PowerNews } from './power';
import { airAndPowerAt } from './stationAir';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';
import { gridPowerAt } from './stationPower';
import { owedToOthers, shareWater } from './water';
import { waterBeside, waterOwed } from './waterHere';

const NOW = 1e12;
const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
const room = (roomId: string, doors: Record<string, AtlasDoor>, more: Partial<AtlasEntry> = {}): AtlasEntry => ({ roomId, name: roomId.toUpperCase(), doors, lastSeen: 1, ...more });
const atlasOf = (...rooms: AtlasEntry[]): Record<string, AtlasEntry> => Object.fromEntries(rooms.map((r) => [r.roomId, r]));
const hose = (a: string, b: string, carries: Carries = 'all', open = true, id = 'hose-1'): HoseWord => ({ id, at: 5, ends: [{ room: a, port: 0 }, { room: b, port: 1 }], carries, to: open ? 1 : null });

/** lab, hub and den in a row, and a ship at the hub's dock. */
const row = (words: Partial<Record<string, HoseWord[]>> = {}, more: Partial<Record<string, Partial<AtlasEntry>>> = {}): Record<string, AtlasEntry> => atlasOf(
  room('hub', { n: to('lab', 's'), s: to('den', 'n'), e: to('ship', 'w', true) }, { hoses: words.hub, ...more.hub }),
  room('lab', { s: to('hub', 'n') }, { hoses: words.lab, ...more.lab }),
  room('den', { n: to('hub', 's') }, { hoses: words.den, ...more.den }),
  room('ship', { w: to('hub', 'e', true) }, { hoses: words.ship, ...more.ship }),
);
const HULL = ['hub', 'lab', 'den'];
const BARE = bareDoor('hub', 'lab', 9);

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
    expect(pipedGroups(row({ hub: [BARE], lab: [hose('den', 'lab')] }), HULL, 'fuel')).toHaveLength(1);
    // One that was taken off again is none.
    expect(pipedGroups(row({ hub: [BARE, hose('hub', 'lab')], lab: [{ id: 'hose-1', at: 6, off: true }] }), HULL, 'fuel')).toHaveLength(2);
  });
});

describe('what goes only there', () => {
  const water = (brought: number, needs = 0, owes = 0): Partial<AtlasEntry> => ({ power: { use: 0, make: 0, water: { brought, pools: needs ? [{ needs, at: 1 }] : [], ...(owes && { owes }) } } as PowerNews });
  const waterAt = (atlas: Record<string, AtlasEntry>, id: string) =>
    shareWater([...waterBeside(atlas, id), { roomId: id, water: (atlas[id].power as PowerNews).water! }], id, waterOwed(atlas, id));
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
  it('is the CO₂, though the air is for all: scrubbers fill the tanks that hoses go to from them', () => {
    const air = (scrubs: number, hold: number): Partial<AtlasEntry> => ({ dims: { cols: 2, rows: 2 }, power: { use: 0, make: 0, co2Tank: hold, air: { builtIn: 2, oxygen: scrubs, scrubs, plants: 0, players: 0 } } });
    const more = { hub: air(4, 48_000), lab: air(2, 6000), den: {} };
    const at = (atlas: Record<string, AtlasEntry>, id: string) => airAndPowerAt(atlas, id, { cols: 2, rows: 2 }, 5, NOW).air!;
    expect(at(row({}, more), 'hub').co2).toMatchObject({ hold: 54_000, scrubs: 6, rate: 5000 });
    const [hub, lab] = ['hub', 'lab'].map((id) => at(row({ hub: [BARE] }, more), id));
    expect([hub.enoughFor, hub.co2, hub.co2Apart]).toMatchObject([at(row({}, more), 'hub').enoughFor, { hold: 48_000, scrubs: 4, rate: 4000 }, [{ hold: 6000, rate: 1000, tanks: [{ roomId: 'lab' }] }]]);
    expect(lab.co2).toEqual(hub.co2Apart![0]);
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
