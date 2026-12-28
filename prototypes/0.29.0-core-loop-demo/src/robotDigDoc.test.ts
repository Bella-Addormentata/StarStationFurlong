// robotDigDoc.ts tests: the robots of a ship as its games write them down, games
// at it that lost touch, and the ore out of the hoppers into the players' packs.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

/** The player whose game this is just now. */
const me = vi.hoisted(() => ({ id: 'ann' }));
vi.mock('./identity', () => ({ getPlayerId: () => me.id }));

import type { Cargo } from './cargo';
import { MOST_CRATED } from './crates';
import { unitsInCrates } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { billOf, noMaterials } from './moduleBuild';
import { MAX_BUILD_SCAN, addMaterials, bindModuleBuildDoc, startModuleBuild } from './moduleBuildDoc';
import { lengthSteps } from './moduleSize';
import { ORES, noOre, oreOf, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { newCut } from './oreDig';
import { bindOreDoc, cuttingAt, digUnit, readDug } from './oreDoc';
import { bringIn, emptyHopper } from './oreHaul';
import { readPack, stowOre } from './orePack';
import { CRYSTALS, ROCK_DAY_MS, rockDay, seamsOfDay } from './oreRocks';
import type { SeamOre } from './oreRocks';
import { HOPPER_LIMIT, MAX_DIGGERS } from './robotDig';
import type { DigBook, Digger, ShipStay } from './robotDig';
import {
  bindRobotDigDoc, digNow, diggerAt, fullAt, robotsDigging, robotsDug, shipLoad, skipDigHour, subscribeRobotDig, tendRobotDig,
} from './robotDigDoc';
import { bindRobotDoc, clearRobotConfig, robotsWorkingOn, subscribeRobot, writeRobotConfig } from './robotDoc';
import type { RobotConfig } from './robotDoc';
import type { DigSite } from './stations';

const DAY = 20_820;
const NOON = DAY * ROCK_DAY_MS + ROCK_DAY_MS / 2;
const MIN = 60_000;
const SITES: DigSite[] = ['ring', 'moon'];
/** The ship, at the Silent Ring. */
const HERE = { site: 'ring' } satisfies ShipStay;
/** The same, for a game that can't tell whether it is there still. */
const UNSURE = { ...HERE, unsure: true } satisfies ShipStay;
/** A flight to the rocks. */
const FLIGHT_MS = 90_000;

/** The size of a ship, in tiles of 6 × 6 m; the biggest carries more ore than
 *  most tests are about. */
const BIGGEST = { cols: 5, rows: 5 };
const resize = (doc: Y.Doc, cols: number, rows: number): void => { doc.getMap('floorPlan').set('dims', { cols, rows }); };

/** So many units in the ship's one crate (cratesDoc.ts). */
function stock(doc: Y.Doc, units: number, parts: Partial<Cargo> = {}): void {
  doc.getMap('crates').set('crate:crate-1', { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: 'all' });
  doc.getMap('crates').set('pack:crate-1:p', { in: { iron: units, ...parts }, out: {} });
}

/** Each player's browser has its own storage. */
const stores = new Map<string, Map<string, string>>();
let full = false;
let ship: Y.Doc;

/** A game aboard: its copy of the ship, with that player at it. */
function sit(who: string, doc: Y.Doc): void {
  me.id = who;
  bindRobotDoc(doc);
  bindOreDoc(doc);
  bindRobotDigDoc(doc);
}
const clone = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};
/** Two games that have not heard of each other meet. */
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}
const dock = (doc: Y.Doc, id: string, config: Partial<RobotConfig> = {}): void => {
  doc.getMap('furniture').set(id, { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  writeRobotConfig(id, { routine: 'dig', ...config });
};
const map = (doc = ship) => doc.getMap('oreRobots');
const keys = (what: string, doc = ship) => [...map(doc).keys()].filter((k) => k.startsWith(`${what}:`));
const at = (ms: number) => vi.setSystemTime(ms);
/** TAKE at a robot's console. */
const take = (id: string, ore: OreKind, may = () => true) => emptyHopper(id, ore, may, () => HERE);
/** The player makes something of all the ore they have. */
function useUp(): void {
  const pack = JSON.parse(stores.get(me.id)?.get('ssf-ore-pack') ?? '{}');
  stores.set(me.id, new Map([['ssf-ore-pack', JSON.stringify({ ...pack, ...noOre() })]]));
}
const inside = (id: string): OreCount | undefined => diggerAt(id)?.ore;
const held = (id: string): number => oreTotal(inside(id) ?? noOre());
/** What a robot took of today's rocks: a book from before may have those of its
 *  own day. */
const ofToday = ({ n }: Digger): Record<string, number> => (rockDay(digNow()!.book.at) === rockDay(Date.now()) ? n : {});
/** Units gone from the day's rocks by robots. */
const gone = (): number => Object.values(robotsDug(DAY)).reduce((a, b) => a + b, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(NOON);
  stores.clear();
  full = false;
  setRoomStateArrivedCheck(() => true);
  vi.stubGlobal('navigator', {});
  const store = () => stores.get(me.id) ?? stores.set(me.id, new Map()).get(me.id)!;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store().get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store().set(k, v);
    },
  });
  ship = new Y.Doc();
  resize(ship, BIGGEST.cols, BIGGEST.rows);
  sit('ann', ship);
});

describe('the robots of a ship', () => {
  it('are written down as they start, and never while they dig', () => {
    tendRobotDig(HERE);
    expect(map().size).toBe(0);
    dock(ship, 'a');
    tendRobotDig(HERE);
    expect(keys('book')).toEqual([`book:${ship.clientID}`]);
    const wrote = vi.fn();
    ship.on('update', wrote);
    for (let m = 1; m <= 40; m++) {
      at(NOON + m * MIN);
      tendRobotDig(HERE);
      expect(held('a')).toBe(m);
    }
    expect(wrote).not.toHaveBeenCalled();
    expect([robotsDug(DAY), gone()]).toEqual([diggerAt('a')!.robot.n, 40]);
    expect(robotsDug(DAY + 1)).toEqual({});
  });

  it('are those set to digging that have a dock and are not stopped, sixteen at most', () => {
    dock(ship, 'a');
    dock(ship, 'b', { parked: true });
    dock(ship, 'c', { routine: 'serve' });
    writeRobotConfig('nowhere', { routine: 'dig' });
    tendRobotDig(HERE);
    expect(Object.keys(digNow()!.book.robots)).toEqual(['a']);
    for (let i = 0; i < 2 * MAX_DIGGERS; i++) dock(ship, `m${i}`);
    tendRobotDig(HERE);
    expect(Object.keys(digNow()!.book.robots)).toHaveLength(MAX_DIGGERS);
  });

  it('dig whatever their dock is called', () => {
    for (const id of ['constructor', 'toString']) {
      expect(diggerAt(id)).toBeNull();
      dock(ship, id);
    }
    tendRobotDig(HERE);
    expect([diggerAt('constructor')?.doing, diggerAt('valueOf')]).toEqual(['digging', null]);
    at(NOON + 5 * MIN);
    expect([held('constructor'), held('toString')]).toEqual([5, 5]);
    // But for the one name that no book has room for: nobody writes one for it.
    dock(ship, '__proto__');
    const other = clone(ship);
    sit('ben', other);
    const wrote = vi.fn();
    other.on('update', wrote);
    tendRobotDig(HERE);
    expect([held('constructor'), wrote.mock.calls]).toEqual([5, []]);
  });

  it('dig the ore they are told to, from when they are told', () => {
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 10 * MIN);
    writeRobotConfig('a', { routine: 'dig', ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 15 * MIN);
    expect(inside('a')).toEqual(oreOf({ iron: 10, silica: 5 }));
    writeRobotConfig('a', { routine: 'dig', ore: 'silica', parked: true });
    tendRobotDig(HERE);
    at(NOON + 40 * MIN);
    expect(inside('a')).toEqual(oreOf({ iron: 10, silica: 5 }));
  });

  it.each(['edit mode', 'an older game'])('stop as their dock is taken away, by %s, though nobody is aboard a moment later', async (by) => {
    // main.ts
    const off = subscribeRobot((mine) => { if (mine) tendRobotDig(HERE); });
    dock(ship, 'a', { ore: 'iron' });
    at(NOON + 12.5 * MIN);
    expect(await take('a', 'iron')).toBe(12);
    if (by === 'edit mode') clearRobotConfig('a');
    ship.getMap('furniture').delete('a');
    off();
    at(NOON + 5 * 60 * MIN);
    sit('ben', clone(ship));
    expect([diggerAt('a')!.doing, held('a'), gone()]).toEqual(['idle', 0, 12]);
  });

  it('find what the players left them, and leave them the rest', () => {
    const silica = seamsOfDay(DAY, 'ring').filter((s) => s.ore === 'silica');
    for (const s of silica.slice(1)) for (let i = 0; i < s.units; i++) digUnit(DAY, s.id);
    for (let i = 3; i < silica[0].units; i++) digUnit(DAY, silica[0].id);
    dock(ship, 'a', { ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 60 * MIN);
    expect(inside('a')).toEqual(oreOf({ silica: 3 }));
    expect(readDug(DAY, [{ seams: silica }], robotsDug(DAY)).get(silica[0].id)).toBe(silica[0].units);
  });

  it('say when a hopper will be full, or the ship', () => {
    resize(ship, 1, 3);
    dock(ship, 'a');
    tendRobotDig(HERE);
    at(NOON + 20 * MIN);
    expect(fullAt('a')).toEqual({ hopper: NOON + HOPPER_LIMIT * MIN });
    dock(ship, 'b');
    tendRobotDig(HERE);
    // 20 units in one, and 55 more for the two of them.
    expect(fullAt('b')).toEqual({ ship: NOON + 48 * MIN });
    expect([20, 47, 48, 90].map((m) => shipLoad(NOON + m * MIN).units)).toEqual([20, 74, 75, 75]);
    tendRobotDig(null);
    expect([fullAt('a'), fullAt('c')]).toEqual([{}, {}]);
  });

  it('stop when the ship can carry no more, and dig on once ore is taken out, or the ship is bigger', async () => {
    resize(ship, 1, 2);
    expect(shipLoad()).toEqual({ robots: 0, units: 0, crates: 0, parts: 0, limit: 50 });
    for (const id of 'ab') dock(ship, id, { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 60 * MIN);
    expect([shipLoad(), diggerAt('a')!.doing, robotsDigging().size]).toEqual([{ robots: 2, units: 50, crates: 0, parts: 0, limit: 50 }, 'laden', 0]);
    expect(await take('a', 'iron')).toBe(25);
    expect([shipLoad().units, diggerAt('b')!.doing]).toEqual([25, 'digging']);
    at(NOON + 90 * MIN);
    expect([held('a'), held('b')]).toEqual([13, 37]);
    // It is made longer: that is written down once.
    resize(ship, 1, 3);
    const wrote = vi.fn();
    ship.on('update', wrote);
    for (let m = 0; m < 30; m++) {
      at(NOON + (90 + m) * MIN);
      tendRobotDig(HERE);
    }
    expect([shipLoad(), wrote.mock.calls.length]).toEqual([{ robots: 2, units: 75, crates: 0, parts: 0, limit: 75 }, 1]);
    // One that is told to do something else keeps what it has, and its place.
    writeRobotConfig('b', { routine: 'dance' });
    tendRobotDig(HERE);
    at(NOON + 200 * MIN);
    expect([shipLoad(), held('b'), diggerAt('a')!.doing]).toEqual([{ robots: 1, units: 75, crates: 0, parts: 0, limit: 75 }, 50, 'laden']);
  });

  it('stop when it can carry no more with what is in its crates, and that is written down once', () => {
    resize(ship, 1, 2);
    stock(ship, 20);
    expect(shipLoad()).toEqual({ robots: 0, units: 20, crates: 20, parts: 0, limit: 50 });
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 40 * MIN);
    expect([shipLoad(), diggerAt('a')!.doing, held('a')]).toEqual([{ robots: 1, units: 50, crates: 20, parts: 0, limit: 50 }, 'laden', 30]);
    // Somebody takes ore out of the crate: there is room from then on, not before.
    stock(ship, 12);
    const wrote = vi.fn();
    ship.on('update', wrote);
    for (let m = 40; m < 60; m++) {
      at(NOON + m * MIN);
      tendRobotDig(HERE);
    }
    expect([shipLoad(), held('a'), wrote.mock.calls.length]).toEqual([{ robots: 1, units: 50, crates: 12, parts: 0, limit: 50 }, 38, 1]);
    expect(fullAt('a')).toEqual({});
    // However much somebody says there is in it, that too is written down once.
    stock(ship, 9e15);
    wrote.mockClear();
    for (let s = 0; s < 5; s++) tendRobotDig(HERE);
    expect([shipLoad().crates, unitsInCrates(ship), wrote.mock.calls.length]).toEqual([MOST_CRATED, MOST_CRATED, 1]);
  });

  it('🛢️ stop when it can carry no more with what is in its gas cans, and that is written down once', () => {
    resize(ship, 1, 2);
    stock(ship, 5);
    const fill = (inside: Record<string, number>): void => {
      ship.getMap('crates').set('crate:can-1', { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: 'all' });
      ship.getMap('crates').set('pack:can-1:p', { in: inside, out: {} });
    };
    // 20 hydrogen come of one unit of ice, and weigh as much. An empty can weighs nothing here.
    fill({});
    expect(shipLoad()).toEqual({ robots: 0, units: 5, crates: 5, parts: 0, limit: 50 });
    fill({ hydrogen: 390 });
    expect(shipLoad()).toEqual({ robots: 0, units: 25, crates: 5, parts: 0, cans: 20, limit: 50 });
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 40 * MIN);
    expect([shipLoad().units, diggerAt('a')!.doing, held('a')]).toEqual([50, 'laden', 25]);
    // It is emptied into the tanks: there is room from then on.
    fill({ hydrogen: 100 });
    const wrote = vi.fn();
    ship.on('update', wrote);
    for (let m = 40; m < 60; m++) {
      at(NOON + m * MIN);
      tendRobotDig(HERE);
    }
    expect([shipLoad(), held('a'), wrote.mock.calls.length]).toEqual([{ robots: 1, units: 50, crates: 5, parts: 0, cans: 5, limit: 50 }, 40, 1]);
    // However much somebody says there is in it, that too is written down once.
    fill({ water: 9e15, oxygen: 9e15 });
    wrote.mockClear();
    for (let s = 0; s < 5; s++) tendRobotDig(HERE);
    expect([shipLoad().cans, unitsInCrates(ship), wrote.mock.calls.length]).toEqual([MOST_CRATED, MOST_CRATED, 1]);
  });

  it('stop when it can carry no more with its building materials either, but for those that a build aboard will use', () => {
    resize(ship, 1, 2);
    stock(ship, 5);
    bindModuleBuildDoc(ship, 'ship');
    addMaterials({ ...noMaterials(), beam: 14, copper: 6 });
    expect(shipLoad()).toEqual({ robots: 0, units: 25, crates: 5, parts: 20, limit: 50 });
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 40 * MIN);
    expect([shipLoad(), diggerAt('a')!.doing, held('a')]).toEqual([{ robots: 1, units: 50, crates: 5, parts: 20, limit: 50 }, 'laden', 25]);
    // It is to be made longer: what that takes is as good as part of the ship.
    const [dims, to] = [{ cols: 1, rows: 2 }, { cols: 1, rows: 3 }];
    expect(billOf(lengthSteps(dims, to))).toMatchObject({ beam: 6, copper: 5 });
    startModuleBuild({ kind: 'longer', roomId: 'ship', name: 'Bus', dims, to, end: 'y+', steps: lengthSteps(dims, to) });
    tendRobotDig(HERE);
    expect([shipLoad(), diggerAt('a')!.doing]).toEqual([{ robots: 1, units: 39, crates: 5, parts: 9, limit: 50 }, 'digging']);
    at(NOON + 60 * MIN);
    expect([shipLoad().units, held('a'), diggerAt('a')!.doing]).toEqual([50, 36, 'laden']);
    // Those in a crate are building materials, too: nothing gets lighter by taking them out of there.
    stock(ship, 5, { beam: 8, pipe: 1 });
    expect(shipLoad()).toMatchObject({ crates: 5, parts: 9 + 9, units: 59 });
    stock(ship, 5);
    // However many somebody says there are, that is written down once.
    addMaterials({ ...noMaterials(), beam: 1e6, plate: 1e6 });
    const wrote = vi.fn();
    ship.on('update', wrote);
    for (let s = 0; s < 5; s++) tendRobotDig(HERE);
    expect([shipLoad().units, wrote.mock.calls.length]).toEqual([MOST_CRATED + 36, 1]);
  });

  it('stop, too, when the ship has so many records of its building materials that nobody can tell how many there are', () => {
    resize(ship, 1, 2);
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 10 * MIN);
    const map = ship.getMap('moduleBuild');
    for (let i = 0; i < MAX_BUILD_SCAN; i++) map.set(`stock:p${i}`, noMaterials());
    tendRobotDig(HERE);
    expect([shipLoad().units, diggerAt('a')!.doing]).toEqual([10, 'digging']);
    map.set('stock:one-more', noMaterials());
    tendRobotDig(HERE);
    at(NOON + 30 * MIN);
    expect([diggerAt('a')!.doing, held('a')]).toEqual(['laden', 10]);
    const { units, limit } = shipLoad();
    expect(units).toBeGreaterThan(limit);
  });

  it('have the ship at the size that it says itself, or the usual one while it says none that makes sense', () => {
    for (const dims of [undefined, null, 'big', { cols: 3 }, { cols: 9, rows: 9 }, { cols: 1.5, rows: 2 }]) {
      ship.getMap('floorPlan').set('dims', dims);
      expect(shipLoad().limit).toBe(100);
    }
    resize(ship, 1, 1);
    expect(shipLoad().limit).toBe(25);
  });

  it('are each at something, and those that dig at a seam', () => {
    dock(ship, 'a', { ore: 'iron' });
    dock(ship, 'b');
    expect(diggerAt('a')).toBeNull();
    tendRobotDig(null);
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['away', 0]);
    tendRobotDig({ ...HERE, from: NOON + 5 * MIN });
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['coming', 0]);
    at(NOON + 6 * MIN);
    writeRobotConfig('b', { routine: 'dance' });
    tendRobotDig(HERE);
    expect([diggerAt('a')!.doing, diggerAt('b')!.doing]).toEqual(['digging', 'idle']);
    expect(robotsDigging()).toEqual(new Map([['a', diggerAt('a')!.seam]]));
    at(NOON + 70 * MIN);
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['full', 0]);
    for (const s of seamsOfDay(DAY, 'ring')) if (s.ore === 'silica') for (let i = 0; i < s.units; i++) digUnit(DAY, s.id);
    dock(ship, 'c', { ore: 'silica' });
    tendRobotDig(HERE);
    expect(diggerAt('c')!.doing).toBe('bare');
  });

  it('can have an hour go by from the DEV menu', () => {
    expect(skipDigHour()).toBe(false);
    dock(ship, 'a');
    tendRobotDig(HERE);
    expect(skipDigHour()).toBe(true);
    expect([held('a'), diggerAt('a')!.doing]).toEqual([HOPPER_LIMIT, 'full']);
    expect(gone()).toBe(HOPPER_LIMIT);
    expect(skipDigHour()).toBe(false);
  });

  it('are told of again when the records change, and what is cut by hand', () => {
    dock(ship, 'a', { ore: 'iron' });
    const heard = vi.fn();
    const stop = subscribeRobotDig(heard);
    tendRobotDig(HERE);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(held('a')).toBe(0);
    digUnit(DAY, seamsOfDay(DAY, 'ring')[0].id);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    digUnit(DAY, seamsOfDay(DAY, 'ring')[0].id);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('keep every hopper with ore in it, however many docks have come and gone', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    at(NOON + 7 * MIN);
    const mine = `book:${ship.clientID}`;
    const { robots, ...book } = map().get(mine) as DigBook;
    const left = Array.from({ length: 300 }, (_, i) => [`gone${i}`, { ...robots.a, got: oreOf({ iron: 3, silica: 1 }), works: false, gone: true }]);
    map().set(mine, { ...book, robots: { ...Object.fromEntries(left), ...robots } });
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect(Object.keys((map().get(mine) as DigBook).robots)).toHaveLength(302);
    expect([held('a'), held('gone299'), diggerAt('b')!.doing]).toEqual([7, 4, 'digging']);
    // What went with the docks takes up no room.
    expect(shipLoad().units).toBe(7);
  });

  it('are none of a room that has none, whatever is in its map', () => {
    expect([digNow(), diggerAt('a'), robotsDug(DAY)]).toEqual([null, null, {}]);
    map().set('book:x', 'junk');
    map().set('book:y', { v: 9 });
    map().set('took:1:p1:s1:h1', 'lots');
    map().set('else', {});
    expect(digNow()).toBeNull();
    tendRobotDig(HERE);
    expect(map().size).toBe(4);
    // What it can't read, such as a later game's, it leaves alone.
    dock(ship, 'a');
    tendRobotDig(HERE);
    expect(keys('book')).toEqual(['book:x', 'book:y', `book:${ship.clientID}`]);
    expect(diggerAt('a')!.doing).toBe('digging');
  });
});

describe('the ship', () => {
  it('has the robots dig from when it lands to when it leaves, and brings home what they have', () => {
    dock(ship, 'a');
    tendRobotDig(null);
    at(NOON + 30 * MIN);
    expect(held('a')).toBe(0);
    const lands = NOON + 32 * MIN;
    tendRobotDig({ ...HERE, from: lands });
    at(lands + 12.5 * MIN);
    tendRobotDig({ ...HERE, from: lands });
    expect(held('a')).toBe(12);
    // Noticed a little after it left.
    const left = lands + 20 * MIN;
    at(left + 3 * MIN);
    tendRobotDig({ ...HERE, until: left });
    at(left + 300 * MIN);
    tendRobotDig(null);
    expect(held('a')).toBe(20);
  });

  it('is dug from while nobody is aboard', () => {
    dock(ship, 'a');
    dock(ship, 'b');
    tendRobotDig(HERE);
    at(NOON + 3 * ROCK_DAY_MS);
    // Someone comes aboard, days later, on their own copy.
    const later = clone(ship);
    sit('ben', later);
    expect([held('a'), held('b')]).toEqual([HOPPER_LIMIT, HOPPER_LIMIT]);
    tendRobotDig(HERE);
    expect([held('a'), held('b')]).toEqual([HOPPER_LIMIT, HOPPER_LIMIT]);
  });

  it('is dug from as before when somebody is back days later, and at the cutter before all else', async () => {
    const docks = Array.from({ length: MAX_DIGGERS }, (_, i) => `s${i}`);
    for (const id of docks) dock(ship, id, { ore: 'silica' });
    tendRobotDig(HERE);
    for (const s of seamsOfDay(DAY, 'ring')) if (s.ore === 'silica') for (let i = 0; i < s.units; i++) digUnit(DAY, s.id);
    at(NOON + 3 * ROCK_DAY_MS);
    // Three more days' silica is not enough to fill them all.
    const all = () => docks.reduce((sum, id) => sum + held(id), 0);
    const found = all();
    expect(found).toBeLessThan(MAX_DIGGERS * HOPPER_LIMIT - 100);
    const cut = async (days: number): Promise<void> => {
      const loose = Object.assign(newCut(0), { spent: CRYSTALS });
      loose.heat.fill(1, 0, CRYSTALS);
      const iron = seamsOfDay(DAY + days, 'ring').find((s) => s.ore === 'iron')!;
      expect(await bringIn(loose, iron, DAY + days, () => true)).toMatchObject({ unit: 0 });
    };
    const kept = () => [...ship.getMap('oreDig').keys()].map((key) => Number(key.slice(1, key.indexOf(':'))) - DAY);
    cuttingAt(DAY + 3, '0:0');
    expect(all()).toBe(found);
    await cut(3);
    expect([all(), kept()]).toEqual([found, [0, 3]]);
    // Once they are written down as of today, that day is done with.
    tendRobotDig(HERE);
    await cut(3);
    expect([all(), kept()]).toEqual([found, [3]]);
    // And so is any with none of them at work.
    for (const id of docks) writeRobotConfig(id, { routine: 'idle' });
    tendRobotDig(HERE);
    at(NOON + 6 * ROCK_DAY_MS);
    await cut(6);
    expect(kept()).toEqual([6]);
  });

  it('has them dig the rocks where it is, at the Ring or on the moon', async () => {
    dock(ship, 'a');
    dock(ship, 'b', { ore: 'iron' });
    tendRobotDig({ site: 'moon' });
    at(NOON + 10 * MIN);
    expect([inside('a'), inside('b'), diggerAt('b')!.doing, diggerAt('b')!.site]).toEqual([oreOf({ anorthite: 10 }), noOre(), 'bare', 'moon']);
    // What the players cut there is gone for them, and is still counted as cut
    // when the ship is at the other rocks, the same day.
    const seams = seamsOfDay(DAY, 'moon');
    for (const s of seams) for (let i = robotsDug(DAY)[s.id] ?? 0; i < s.units; i++) digUnit(DAY, s.id);
    expect(diggerAt('a')!.doing).toBe('bare');
    tendRobotDig(null);
    tendRobotDig(HERE);
    at(NOON + 15 * MIN);
    expect([held('a') - 10, inside('b'), diggerAt('b')!.site]).toEqual([5, oreOf({ iron: 5 }), 'ring']);
    expect(await take('a', 'anorthite')).toBe(10);
    tendRobotDig({ site: 'moon' });
    at(NOON + 30 * MIN);
    expect([held('a'), diggerAt('a')!.doing]).toEqual([5, 'bare']);
    // New ones the next day.
    at((DAY + 1) * ROCK_DAY_MS + 5 * MIN);
    expect(inside('a')!.anorthite).toBe(5);
  });

  it('is away from any rocks for a game from before the moon, whose books tell the others nothing wrong', () => {
    dock(ship, 'a');
    tendRobotDig({ site: 'moon' });
    at(NOON + 20 * MIN);
    // That game knows nothing of the word `site`, and takes the place itself for
    // open space.
    const older = clone(ship);
    const [key] = keys('book', older);
    const { site: _, ...known } = map(older).get(key) as DigBook;
    map(older).set(key, known);
    sit('ben', older);
    const wrote = vi.fn();
    older.on('update', wrote);
    tendRobotDig(null);
    expect([diggerAt('a')!.doing, held('a'), wrote.mock.calls]).toEqual(['away', 0, []]);
    // It empties nothing, and stops nobody.
    sit('ann', ship);
    tendRobotDig({ site: 'moon' });
    expect(held('a')).toBe(20);
  });

  it('is left alone by a game that cannot tell where it is', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    const wrote = vi.fn();
    ship.on('update', wrote);
    at(NOON + 5 * MIN);
    tendRobotDig(UNSURE);
    expect(wrote).not.toHaveBeenCalled();
    expect(held('a')).toBe(5);
  });
});

/** A stream of numbers under 1, the same every run. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1_103_515_245) + 12_345) >>> 0;
    return (s >>> 8) / 0x1_00_0000;
  };
}

describe('days on end', () => {
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('leave the robots with what they have dug by then, whatever is done aboard and by whom (%i)', async (seed) => {
    const draw = draws(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(draw() * list.length)];
    const docks = Array.from({ length: MAX_DIGGERS }, (_, i) => `d${i}`);
    // After one ore alone, it takes them days to fill their hoppers, or the ship.
    const { kind: ore, site: home } = pick(ORES);
    for (const id of docks) if (draw() < 0.8) dock(ship, id, { ore });
    const size = (): [number, number] => pick([[1, 1], [1, 3], [2, 4], [5, 5]]);
    if (draw() < 0.6) resize(ship, ...size());
    tendRobotDig(HERE);
    const games = ['ann', 'ben'].map((who, i) => ({ who, doc: i === 0 ? ship : clone(ship) }));
    let stay: ShipStay = { site: home };
    let now = DAY * ROCK_DAY_MS;
    /** Units cut by hand, by day and seam. */
    const cut = new Map<string, number>();
    /** All that each robot ever dug, and what it took of today's rocks. */
    const dug = () => docks.map((id) => diggerAt(id)?.robot).map((r) => r && [r.got, ofToday(r)]);
    for (let step = 0; step < 25; step++) {
      const { units: held, limit } = shipLoad();
      const how = draw();
      at(now += how < 0.5 ? draw() * 15 * MIN : how < 0.7 ? draw() * 12 * 60 * MIN : draw() * 4 * ROCK_DAY_MS);
      const { who, doc } = pick(games);
      sit(who, doc);
      // One that was made shorter may have more in it than it can carry, and
      // then nothing is added.
      expect(shipLoad().units).toBeLessThanOrEqual(Math.max(held, limit));
      const before = dug();
      const day = rockDay(now);
      const seams = seamsOfDay(day, stay?.site ?? home);
      const isLeft = ({ id, units }: SeamOre): boolean => units > (readDug(day, [{ seams }], robotsDug(day)).get(id) ?? 0);
      const [id, what] = [pick(docks), draw()];
      if (what < 0.5) {
        const wanted = seams.filter((s) => s.ore === ore || draw() < 0.2);
        for (let i = Math.floor(draw() * 40); i >= 0 && stay && wanted.length > 0; i--) {
          const seam = pick(wanted);
          if (!isLeft(seam)) continue;
          const loose = Object.assign(newCut(0), { spent: CRYSTALS });
          loose.heat.fill(1, 0, CRYSTALS);
          expect(await bringIn(loose, seam, day, () => true)).toMatchObject({ unit: 0 });
          useUp();
          cut.set(`${day} ${seam.id}`, (cut.get(`${day} ${seam.id}`) ?? 0) + 1);
        }
      } else if (what < 0.65) dock(doc, id, { parked: draw() < 0.2, ...(draw() < 0.8 && { ore }) });
      else if (what < 0.9) {
        for (const each of docks) {
          await emptyHopper(each, draw() < 0.8 ? ore : 'iron', () => true, () => stay);
          useUp();
        }
      } else if (what < 0.93) resize(doc, ...size());
      else if (what < 0.96) stock(doc, Math.floor(draw() * 120));
      else stay = stay ? null : { site: draw() < 0.8 ? home : pick(SITES) };
      if (what >= 0.5 || draw() < 0.3) tendRobotDig(stay);
      for (let i = 0; i < 2; i++) meet(games[0].doc, games[1].doc);
      for (const game of games) {
        sit(game.who, game.doc);
        const after = dug();
        expect(after).toEqual(after.map((r, i) => r && (before[i] ?? [noOre(), {}])));
      }
      for (const { id: seam, units } of seams) expect((robotsDug(day)[seam] ?? 0) + (cut.get(`${day} ${seam}`) ?? 0)).toBeLessThanOrEqual(units);
    }
    // Neither did they dig what the players cut.
    for (const { kind, site } of ORES) {
      let there = 0;
      for (let day = DAY; day <= rockDay(now); day++) {
        for (const s of seamsOfDay(day, site)) if (s.ore === kind) there += s.units - (cut.get(`${day} ${s.id}`) ?? 0);
      }
      expect(docks.reduce((sum, d) => sum + (diggerAt(d)?.robot.got[kind] ?? 0), 0)).toBeLessThanOrEqual(there);
    }
  });
});

describe('games aboard that lost touch', () => {
  it('come to the same robots, whichever wrote last', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    const other = clone(ship);
    at(NOON + 10 * MIN);
    dock(ship, 'b');
    tendRobotDig(HERE);
    at(NOON + 11 * MIN);
    sit('ben', other);
    dock(other, 'c');
    tendRobotDig(HERE);
    meet(ship, other);
    // Each has the other's word beside its own, and there is nothing to add.
    at(NOON + 12 * MIN);
    const wrote = vi.fn();
    const seen = [ship, other].map((doc) => {
      sit('ann', doc);
      doc.on('update', wrote);
      tendRobotDig(HERE);
      expect([keys('book').length, held('a'), held('b'), held('c')]).toEqual([2, 12, 2, 1]);
      return digNow();
    });
    expect(seen[0]).toEqual(seen[1]);
    expect(wrote).not.toHaveBeenCalled();
    // The next word on them is one for both.
    writeRobotConfig('c', { routine: 'dance' });
    tendRobotDig(HERE);
    meet(ship, other);
    for (const doc of [ship, other]) expect(keys('book', doc)).toEqual([`book:${other.clientID}`]);
  });

  it('forget no robot, and no ore, that only one of them knew of', async () => {
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    const other = clone(ship);
    at(NOON + 80 * MIN);
    dock(ship, 'b', { ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 90 * MIN);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    // Out of touch with that one, the other game takes a's hopper for full.
    at(NOON + 100 * MIN);
    sit('ben', other);
    dock(other, 'c', { ore: 'silica' });
    tendRobotDig(HERE);
    expect([held('a'), diggerAt('b')]).toEqual([HOPPER_LIMIT, null]);
    meet(ship, other);
    at(NOON + 105 * MIN);
    for (const doc of [ship, other]) {
      sit('ben', doc);
      expect([inside('a'), inside('b'), inside('c')]).toEqual([oreOf({ iron: 15 }), oreOf({ silica: 25 }), oreOf({ silica: 5 })]);
      // All of it is gone from the rocks, with what was taken out.
      expect(gone()).toBe(HOPPER_LIMIT + 15 + 25 + 5);
    }
  });

  it('have nothing in a hopper from before it was emptied, though one had it full on record by then', async () => {
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    const other = clone(ship);
    at(NOON + 80 * MIN);
    dock(ship, 'b', { ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 90 * MIN);
    sit('ben', other);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    meet(ship, other);
    for (const doc of [ship, other]) {
      sit('ben', doc);
      expect([held('a'), held('b'), gone()]).toEqual([0, 10, HOPPER_LIMIT + 10]);
    }
    at(NOON + 95 * MIN);
    expect([held('a'), held('b')]).toEqual([5, 15]);
  });

  it.each([['two players', 'ben'], ['one player, in two tabs', 'ann']])('take no more out of a hopper than went in, though each gave the robot its first job: %s', async (_, second) => {
    dock(ship, 'a', { routine: 'dance' });
    const other = clone(ship);
    for (const [doc, who] of [[ship, 'ann'], [other, second]] as const) {
      sit(who, doc);
      at(NOON);
      writeRobotConfig('a', { routine: 'dig', ore: 'iron' });
      tendRobotDig(HERE);
      at(NOON + 60 * MIN);
      expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
      useUp();
    }
    at(NOON + 70 * MIN);
    meet(ship, other);
    const seen = [ship, other].map((doc) => (sit('ann', doc), diggerAt('a')!.robot));
    expect(seen[0]).toEqual(seen[1]);
    // An hour's digging and what both took of it: that is made up for first.
    expect([seen[0].got.iron, seen[0].out.iron, held('a')]).toEqual([60, 2 * HOPPER_LIMIT, 0]);
    at(NOON + 115 * MIN);
    expect(held('a')).toBe(5);
  });

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('come to the same whenever they meet: all that any of three wrote down as dug, and no more than there was time for (%i)', async (seed) => {
    const draw = draws(seed);
    const docks = [...'abcde'];
    // In every other trip the third of them is the first player's other tab.
    const games = ['ann', 'ben', seed % 2 ? 'cat' : 'ann'].map((who, i) => ({ who, doc: i === 0 ? ship : clone(ship), book: undefined as unknown, got: new Map<string, number>() }));
    // Of two that wrote at once, the one with the higher number has its way.
    for (const { doc } of games) doc.clientID = Math.floor(draw() * 2 ** 32);
    /** Where a game takes the ship to be: its flight is on record in the ship. */
    const stayOf = (doc: Y.Doc): ShipStay => {
      const stay = doc.getMap<ShipStay>('flight').get('stay');
      return stay === undefined ? HERE : stay;
    };
    let now = DAY * ROCK_DAY_MS;
    /** It leaves the rocks, is home, sets out for them or for others, and rests
     *  there. */
    const fly = (doc: Y.Doc): void => {
      const stay = stayOf(doc);
      const next: ShipStay = !stay ? { site: SITES[Math.floor(draw() * 2)], from: now + FLIGHT_MS }
        : stay.until ? null : stay.from && draw() < 0.4 ? { site: stay.site } : { site: stay.site, until: now };
      doc.getMap<ShipStay>('flight').set('stay', next);
    };
    const dugBy = (id: string): number => oreTotal(diggerAt(id)?.robot.got ?? noOre());
    /** All that was taken out of each hopper, and the longest its robot can have
     *  dug: while any game had it at work, and it wasn't full for all that all
     *  of them took. */
    const taken = new Map<string, number>();
    const most = new Map<string, number>();
    const wait = (ms: number): void => {
      for (const id of new Set(games.flatMap(({ doc }) => [...robotsWorkingOn(doc, 'dig')]))) {
        const before = most.get(id) ?? 0;
        most.set(id, Math.max(before, Math.min(before + ms, (HOPPER_LIMIT + (taken.get(id) ?? 0)) * MIN)));
      }
      at(now += ms);
    };
    // Most of them are all on one day, so that everything dug is gone from the
    // same rocks; every third goes on for days.
    const forDays = seed % 3 === 0;
    const seams = SITES.flatMap((site) => seamsOfDay(DAY, site));
    for (let round = 0; round < 14; round++) {
      if (forDays && draw() < 0.4) wait(Math.floor(draw() * 1.5 * ROCK_DAY_MS));
      for (let i = Math.floor(draw() * 9); i >= 0; i--) {
        wait(Math.floor(draw() * 11 * MIN));
        const game = games[Math.floor(draw() * 3)];
        sit(game.who, game.doc);
        const id = docks[Math.floor(draw() * docks.length)];
        const ore = ORES[Math.floor(draw() * ORES.length)].kind;
        const what = draw();
        if (draw() < 0.08) resize(game.doc, 1 + Math.floor(draw() * 3), 1);
        if (draw() < 0.08) stock(game.doc, Math.floor(draw() * 60));
        if (what < 0.35) dock(game.doc, id, { parked: draw() < 0.3, ...(draw() < 0.6 && { ore }) });
        else if (what < 0.45 && held(id) === 0) game.doc.getMap('furniture').delete(id);
        else if (what > 0.9) fly(game.doc);
        else {
          const before = clone(game.doc);
          taken.set(id, (taken.get(id) ?? 0) + (await emptyHopper(id, ore, () => true, () => stayOf(game.doc)))!);
          useUp();
          // The page may be gone before the ship has word of that. The player's
          // next one, sooner or later, finds it as it was.
          if (draw() < 0.2) {
            before.clientID = Math.floor(draw() * 2 ** 32);
            Object.assign(game, { doc: before, book: undefined });
            continue;
          }
        }
        tendRobotDig(stayOf(game.doc));
        const book = map(game.doc).get(`book:${game.doc.clientID}`);
        if (book && book !== game.book) for (const d of docks) game.got.set(d, dugBy(d));
        game.book = book;
      }
      // All of them meet, or all but one.
      const out = Math.floor(draw() * 4);
      const met = games.filter((_, i) => i !== out);
      const talk = (): void => { for (const a of met) for (const b of met) if (a !== b) meet(a.doc, b.doc); };
      talk();
      talk();
      const seen = met.map(({ who, doc }) => (sit(who, doc), digNow()));
      for (const run of seen) expect(run).toEqual(seen[0]);
      for (const game of met) for (const [id, units] of game.got) expect(dugBy(id)).toBeGreaterThanOrEqual(units);
      for (const [id, { got, n, part }] of Object.entries(seen[0]?.book.robots ?? {})) {
        expect(held(id)).toBeLessThanOrEqual(HOPPER_LIMIT);
        // A book is ahead by as much as a flight there takes.
        expect(oreTotal(got) * MIN + part).toBeLessThanOrEqual((most.get(id) ?? 0) + FLIGHT_MS);
        // What went into the hopper came off the rocks.
        for (const { kind: ore } of forDays ? [] : ORES) {
          expect(seams.filter((s) => s.ore === ore).reduce((sum, s) => sum + (n[s.id] ?? 0), 0)).toBe(got[ore]);
        }
      }
      // Written down as one it is still the same, but for what the player's other
      // tab took.
      const kept = () => docks.map((id) => diggerAt(id)?.robot).map((r) => r && [r.got, r.out, ofToday(r), r.part]);
      tendRobotDig(UNSURE);
      const before = kept();
      dock(met[met.length - 1].doc, `f${round}`);
      tendRobotDig(UNSURE);
      expect(kept()).toEqual(before);
      writeRobotConfig(`f${round}`, { routine: 'dance' });
      // They agree on where the ship is now, and soon have no more to write.
      const tend = (): void => { for (const { who, doc } of met) { sit(who, doc); tendRobotDig(stayOf(doc)); } };
      for (let k = 0; k < 2; k++) { tend(); talk(); }
      // What any of them took is out of the hoppers.
      if (met.length === games.length) for (const id of docks) if (diggerAt(id)) expect(oreTotal(diggerAt(id)!.robot.out)).toBe(taken.get(id) ?? 0);
      const wrote = vi.fn();
      for (const { doc } of met) doc.on('update', wrote);
      tend();
      expect(wrote).not.toHaveBeenCalled();
      // Between them they may have put more in the ship than it can carry, and
      // then nothing is added.
      const { units, limit } = shipLoad();
      expect(shipLoad(now + 40 * MIN).units).toBeLessThanOrEqual(Math.max(units, limit));
      for (const game of met) {
        game.doc.off('update', wrote);
        Object.assign(game, { book: map(game.doc).get(`book:${game.doc.clientID}`), got: new Map(docks.map((id) => [id, dugBy(id)])) });
      }
    }
  });

  it.each(['are at work', 'were all stopped'])('are all read, however many there are, and then written down as one, though the robots %s', (how) => {
    // The first of twenty to write is the one that then hears of all the others.
    const docs = [ship, ...Array.from({ length: 19 }, () => clone(ship))];
    docs.forEach((doc, i) => {
      at(NOON + i * 20_000);
      sit(doc === ship ? 'ann' : 'ben', doc);
      dock(doc, `d${i}`, { ore: 'iron' });
      tendRobotDig(HERE);
      at(NOON + 8 * MIN);
      if (how === 'were all stopped') writeRobotConfig(`d${i}`, { routine: 'dance' });
      tendRobotDig(HERE);
    });
    for (const doc of docs.slice(1)) meet(ship, doc);
    sit('ann', ship);
    const dug = () => docs.map((_, i) => diggerAt(`d${i}`)?.robot.got.iron);
    const minutes = docs.map((_, i) => Math.floor(8 - i / 3));
    expect(dug()).toEqual(minutes);
    // By its next look the ship has left, and one of them was told to stop.
    at(NOON + 60 * MIN);
    writeRobotConfig('d0', { routine: 'dance' });
    tendRobotDig({ ...HERE, until: NOON + 8 * MIN });
    expect([keys('book').length, dug(), diggerAt('d0')!.doing]).toEqual([1, minutes, 'idle']);
  });

  it('have what both players took out of a hopper made up for, though its dock was gone for a day', async () => {
    for (const id of 'ab') dock(ship, id, { ore: 'iron' });
    tendRobotDig(HERE);
    const games = [['ann', ship], ['ben', clone(ship)]] as const;
    at(NOON + 60 * MIN);
    for (const [who, doc] of games) {
      sit(who, doc);
      expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
      doc.getMap('furniture').delete('a');
      tendRobotDig(HERE);
    }
    // For all that each of them knows, it is done with.
    at(NOON + ROCK_DAY_MS);
    for (const [who, doc] of games) {
      sit(who, doc);
      tendRobotDig(HERE);
    }
    meet(ship, games[1][1]);
    sit('ann', ship);
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS + 60 * MIN);
    expect(held('a')).toBe(10);
  });

  it('go on from a book whose clock was days ahead, and leave it alone until there is more to say', async () => {
    dock(ship, 'a', { ore: 'iron' });
    const ahead = NOON + 30 * ROCK_DAY_MS;
    at(ahead);
    tendRobotDig(HERE);
    at(ahead + 8 * MIN);
    dock(ship, 'b');
    tendRobotDig(HERE);
    // The next visit has the right time.
    at(NOON);
    const later = clone(ship);
    sit('ann', later);
    const wrote = vi.fn();
    later.on('update', wrote);
    for (let m = 0; m <= 5; m++) {
      at(NOON + m * MIN);
      tendRobotDig(HERE);
      expect(held('a')).toBe(8 + m);
      // Of today's rocks they took only this: b is at them too.
      expect(gone()).toBe(2 * m);
    }
    expect(wrote).not.toHaveBeenCalled();
    expect(await take('a', 'iron')).toBe(13);
    const third = clone(later);
    at(NOON + 9 * MIN);
    sit('ben', third);
    expect(held('a')).toBe(4);
  });

  it('are not at sea by a day: a book from a clock that is hours ahead waits for that time', () => {
    dock(ship, 'a');
    at(NOON + 5 * 60 * MIN);
    tendRobotDig(HERE);
    at(NOON);
    sit('ben', ship);
    expect(diggerAt('a')!.doing).toBe('coming');
  });

  it('have one book when both wrote at the very same moment', () => {
    const other = clone(ship);
    dock(ship, 'a');
    tendRobotDig(HERE);
    sit('ben', other);
    dock(other, 'a');
    tendRobotDig(HERE);
    meet(ship, other);
    at(NOON + 3 * MIN);
    const [one, two] = [ship, other].map((doc) => {
      sit('ann', doc);
      return digNow()!.book.robots.a;
    });
    expect(one).toEqual(two);
  });
});

describe('a hopper', () => {
  beforeEach(() => {
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
  });

  it('is emptied into the pack, and is dug full again', async () => {
    at(NOON + 90 * MIN);
    expect(await take('a', 'silica')).toBe(0);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    expect([readPack(), inside('a')]).toEqual([oreOf({ iron: 50 }), noOre()]);
    at(NOON + 97 * MIN);
    expect(held('a')).toBe(7);
    expect(await take('a', 'iron')).toBe(0); // the pack is full
    expect(held('a')).toBe(7);
  });

  it('is one robot\'s alone, whatever its dock is called', async () => {
    for (const id of ['set:a', 'set:b']) dock(ship, id, { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 10 * MIN);
    for (const id of ['set:a', 'set:b']) expect(await take(id, 'iron')).toBe(10);
    expect([held('set:a'), held('set:b'), held('a')]).toEqual([0, 0, 10]);
  });

  it('gives what fits, and keeps the rest', async () => {
    at(NOON + 90 * MIN);
    for (let i = 0; i < 38; i++) stowOre('silica');
    expect(await take('a', 'iron')).toBe(12);
    expect([readPack(), inside('a')]).toEqual([oreOf({ iron: 12, silica: 38 }), oreOf({ iron: 38 })]);
  });

  it('keeps it all when the pack cannot be saved, or the ship is still coming in', async () => {
    at(NOON + 10 * MIN);
    full = true;
    expect(await take('a', 'iron')).toBeNull();
    full = false;
    setRoomStateArrivedCheck(() => false);
    expect(await take('a', 'iron')).toBe(0);
    expect([readPack().iron, held('a')]).toEqual([0, 10]);
  });

  it.each(['has left the ship', 'may not empty it any more'])('is left alone if the player %s by the time the pack is free', async (why) => {
    at(NOON + 10 * MIN);
    let letGo!: () => void;
    const free = new Promise<void>((resolve) => { letGo = resolve; });
    vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => free.then(run) } });
    let may = true;
    const coming = take('a', 'iron', () => may);
    if (why === 'has left the ship') sit('ann', new Y.Doc());
    else may = false;
    letGo();
    expect(await coming).toBe(0);
    sit('ann', ship);
    expect([readPack().iron, held('a')]).toEqual([0, 10]);
  });

  it('never gives the same ore twice to a player on an older copy of the ship', async () => {
    at(NOON + 90 * MIN);
    const older = clone(ship);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    useUp();
    // Their other tab has not heard of it, but the pack is the same.
    sit('ann', older);
    expect(held('a')).toBe(HOPPER_LIMIT);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
    expect(await take('a', 'iron')).toBe(0);
    meet(ship, older);
    expect([held('a'), readPack().iron]).toEqual([0, 0]);
  });

  it('has out of it all that a player took in two tabs, though the player is not back since', async () => {
    const [other, third] = [clone(ship), clone(ship)];
    for (const [doc, units] of [[ship, 20], [other, 10]] as const) {
      at(Date.now() + units * MIN);
      sit('ann', doc);
      tendRobotDig(HERE);
      expect(await take('a', 'iron')).toBe(units);
      useUp();
    }
    at(NOON + 40 * MIN);
    sit('ben', third);
    dock(third, 'b');
    tendRobotDig(HERE);
    for (const doc of [ship, other, ship]) meet(doc, third);
    const counts = () => keys('took', third).map((k) => (map(third).get(k) as OreCount).iron).sort();
    expect([counts(), diggerAt('a')!.robot.out.iron, held('a')]).toEqual([[20, 30], 30, 10]);
    expect(await take('a', 'iron')).toBe(10);
    expect([diggerAt('a')!.robot.out.iron, held('a')]).toEqual([40, 0]);
    // As that player takes more, there is one count of it again.
    at(NOON + 45 * MIN);
    sit('ann', third);
    expect(await take('a', 'iron')).toBe(5);
    expect(counts()).toEqual([10, 35]);
  });

  it('has nothing taken out of it before the ship has heard of its robot', async () => {
    const other = clone(ship);
    dock(ship, 'b', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 3 * MIN);
    expect(await take('b', 'iron')).toBe(3);
    // The player's other tab gives that robot its first job as well.
    sit('ann', other);
    tendRobotDig(HERE);
    expect(keys('took', other)).toEqual([]);
    dock(other, 'b', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 8 * MIN);
    tendRobotDig(HERE);
    expect(held('b')).toBe(2);
    // What went into the hopper came off the rocks, wherever they meet.
    meet(ship, other);
    const { got, out, n } = diggerAt('b')!.robot;
    expect([got.iron, Object.values(n).reduce((a, b) => a + b, 0), out.iron]).toEqual([8, 8, 3]);
  });

  it('has the higher count of each ore, by the room or by the pack', async () => {
    at(NOON + 10 * MIN);
    await take('a', 'iron');
    const pack = JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!);
    const [hopper] = Object.keys(pack.took);
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...pack, took: { [hopper]: { iron: 4, silica: 3 } } }));
    tendRobotDig(HERE);
    expect(map().get(keys('took')[0])).toEqual(oreOf({ iron: 10, silica: 3 }));
  });

  it.each([['as it was', 0], ['by another name', 1], ['by twenty more names', 20]])('is empty in the ship too when the game is cut off right after the pack was filled, and next finds the ship %s', async (_, others) => {
    at(NOON + 90 * MIN);
    const before = clone(ship);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    at(NOON + 100 * MIN);
    for (let i = 0; i < others; i++) {
      // A game that knew nothing of this one began a book of its own.
      const other = new Y.Doc();
      sit('ben', other);
      dock(other, 'b');
      tendRobotDig(HERE);
      meet(before, other);
    }
    sit('ben', before);
    for (const id of ['c', 'd']) {
      dock(before, id);
      tendRobotDig(HERE); // makes one book of sixteen at a time
    }
    expect(keys('book', before)).toHaveLength(1);
    sit('ann', before);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
    at(NOON + 104 * MIN);
    expect(held('a')).toBe(4);
  });

  it('has its count kept though an older version of the game wrote the pack since', async () => {
    at(NOON + 90 * MIN);
    await take('a', 'iron');
    // v0.58.0 keeps no such count.
    const { took: _, ...pack } = JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!);
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...pack, iron: 0 }));
    at(NOON + 100 * MIN);
    expect(await take('a', 'iron')).toBe(10);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
  });

  it('that two players empty at once makes up for it before it gives more', async () => {
    at(NOON + 90 * MIN);
    const other = clone(ship);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    sit('ben', other);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    meet(ship, other);
    for (const [doc, who] of [[ship, 'ann'], [other, 'ben']] as const) {
      sit(who, doc);
      tendRobotDig(HERE);
      expect(held('a')).toBe(0);
    }
    meet(ship, other);
    at(NOON + 130 * MIN);
    expect(held('a')).toBe(0);
    at(NOON + 150 * MIN);
    expect(held('a')).toBe(10);
  });

  it('has as much to make up for when its dock is back after a day or two', async () => {
    at(NOON + 90 * MIN);
    const other = clone(ship);
    for (const [doc, who] of [[ship, 'ann'], [other, 'ben']] as const) {
      sit(who, doc);
      expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    }
    meet(ship, other);
    other.getMap('furniture').delete('a');
    dock(other, 'b');
    for (const day of [0, 1, 2]) {
      at(NOON + day * ROCK_DAY_MS + 90 * MIN);
      tendRobotDig(HERE);
    }
    dock(other, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(Date.now() + 60 * MIN);
    expect(held('a')).toBe(10);
  });

  it('has as much to make up for though its dock went before the ship heard of it', async () => {
    at(NOON + 10 * MIN);
    const before = clone(ship);
    // The first to empty it is cut off right then, and back the next day.
    for (const [doc, who] of [[ship, 'ann'], [before, 'ben']] as const) {
      sit(who, doc);
      expect(await take('a', 'iron')).toBe(10);
    }
    before.getMap('furniture').delete('a');
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS);
    sit('ann', before);
    tendRobotDig(HERE);
    dock(before, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS + 15 * MIN);
    expect(held('a')).toBe(5);
  });

  it('stays with its ore when the dock is gone, and comes back with it', async () => {
    at(NOON + 10 * MIN);
    const placed = ship.getMap('furniture').get('a');
    ship.getMap('furniture').delete('a');
    tendRobotDig(HERE);
    at(NOON + 60 * MIN);
    tendRobotDig(HERE);
    expect(held('a')).toBe(10);
    ship.getMap('furniture').set('a', placed);
    expect(await take('a', 'iron')).toBe(10);
    ship.getMap('furniture').delete('a');
    // Empty and gone, it is still on record, like what it took of the rocks.
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect([diggerAt('a')!.doing, held('a'), gone()]).toEqual(['idle', 0, 10]);
    // Back another day, it goes on with nothing in it.
    at(NOON + ROCK_DAY_MS);
    tendRobotDig(HERE);
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS + 3 * MIN);
    expect(held('a')).toBe(3);
  });

  it('has out of it what a later version took of an ore that this one does not know', () => {
    const got = { ...noOre(), tin: 8 };
    const [key] = keys('book');
    const book = map().get(key) as DigBook;
    map().set(key, { ...book, robots: { a: { ...book.robots.a, got } } });
    map().set(`took:1:later:${book.ships[0]}:a`, { tin: 3 });
    map().set(`took:1:another:${book.ships[0]}:a`, { tin: 4 });
    expect(inside('a')).toMatchObject({ tin: 1 });
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect((map().get(`book:${ship.clientID}`) as DigBook).robots.a).toMatchObject({ got: { tin: 8 }, out: { tin: 7 } });
  });

  it('is not another ship\'s, though its dock goes by the same name', async () => {
    at(NOON + 60 * MIN);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
    useUp();
    const second = new Y.Doc();
    sit('ann', second);
    dock(second, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 70 * MIN);
    tendRobotDig(HERE);
    expect(held('a')).toBe(10);
    expect(await take('a', 'iron')).toBe(10);
    sit('ann', ship);
    tendRobotDig(HERE);
    expect(held('a')).toBe(10);
  });

  it('is not full again for a game that has not heard that it was emptied and its dock taken away', async () => {
    at(NOON + 90 * MIN);
    const other = clone(ship);
    await take('a', 'iron');
    ship.getMap('furniture').delete('a');
    dock(ship, 'b');
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS);
    tendRobotDig(HERE);
    at(NOON + ROCK_DAY_MS + 5 * MIN);
    sit('ben', other);
    dock(other, 'c');
    tendRobotDig(HERE);
    expect(held('a')).toBe(HOPPER_LIMIT);
    meet(ship, other);
    expect(held('a')).toBe(0);
    tendRobotDig(HERE);
    expect(robotsDigging().has('a')).toBe(false);
    expect(keys('took', other)).toHaveLength(1);
  });
});
