// robotDigDoc.ts tests: the robots of a ship as its games write them down, two
// games at it at once, and the ore out of the hoppers into the players' packs.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

/** The player whose game this is just now. */
const me = vi.hoisted(() => ({ id: 'ann' }));
vi.mock('./identity', () => ({ getPlayerId: () => me.id }));

import { setRoomStateArrivedCheck } from './croupier';
import { noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { bindOreDoc, digUnit, readDug } from './oreDoc';
import { emptyHopper } from './oreHaul';
import { readPack, stowOre } from './orePack';
import { RING_DAY_MS, seamsOfDay } from './ringRocks';
import { HOPPER_LIMIT, MAX_DIGGERS } from './robotDig';
import type { DigBook, ShipStay } from './robotDig';
import {
  bindRobotDigDoc, digNow, diggerAt, hopperFullAt, robotsDigging, robotsDug, skipDigHour, subscribeRobotDig, tendRobotDig,
} from './robotDigDoc';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import type { RobotConfig } from './robotDoc';

const DAY = 20_810;
const NOON = DAY * RING_DAY_MS + RING_DAY_MS / 2;
const MIN = 60_000;
const HERE: ShipStay = {};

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
const inside = (id: string): OreCount | undefined => diggerAt(id)?.ore;
const held = (id: string): number => oreTotal(inside(id) ?? noOre());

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
    expect(robotsDug(DAY)).toEqual(digNow()!.book.n);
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
  });

  it('dig the ore they are told to, from when they are told', () => {
    dock(ship, 'a', { ore: 'iron' });
    tendRobotDig(HERE);
    at(NOON + 10 * MIN);
    writeRobotConfig('a', { routine: 'dig', ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 15 * MIN);
    expect(inside('a')).toEqual({ iron: 10, silica: 5 });
    writeRobotConfig('a', { routine: 'dig', ore: 'silica', parked: true });
    tendRobotDig(HERE);
    at(NOON + 40 * MIN);
    expect(inside('a')).toEqual({ iron: 10, silica: 5 });
  });

  it('find what the players left them, and leave them the rest', () => {
    const silica = seamsOfDay(DAY).filter((s) => s.ore === 'silica');
    for (const s of silica.slice(1)) for (let i = 0; i < s.units; i++) digUnit(DAY, s.id);
    for (let i = 3; i < silica[0].units; i++) digUnit(DAY, silica[0].id);
    dock(ship, 'a', { ore: 'silica' });
    tendRobotDig(HERE);
    at(NOON + 60 * MIN);
    expect(inside('a')).toEqual({ iron: 0, silica: 3 });
    expect(readDug(DAY, [{ seams: silica }], robotsDug(DAY)).get(silica[0].id)).toBe(silica[0].units);
  });

  it('say when a hopper will be full', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    at(NOON + 20 * MIN);
    expect(hopperFullAt('a')).toBe(NOON + HOPPER_LIMIT * MIN);
    tendRobotDig(null);
    expect(hopperFullAt('a')).toBeUndefined();
    expect(hopperFullAt('b')).toBeUndefined();
  });

  it('are each at something, and those that dig at a seam', () => {
    dock(ship, 'a', { ore: 'iron' });
    dock(ship, 'b');
    expect(diggerAt('a')).toBeNull();
    tendRobotDig(null);
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['away', 0]);
    tendRobotDig({ from: NOON + 5 * MIN });
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['coming', 0]);
    at(NOON + 6 * MIN);
    writeRobotConfig('b', { routine: 'dance' });
    tendRobotDig(HERE);
    expect([diggerAt('a')!.doing, diggerAt('b')!.doing]).toEqual(['digging', 'idle']);
    expect(robotsDigging()).toEqual(new Map([['a', diggerAt('a')!.robot.at]]));
    at(NOON + 70 * MIN);
    expect([diggerAt('a')!.doing, robotsDigging().size]).toEqual(['full', 0]);
    for (const s of seamsOfDay(DAY)) if (s.ore === 'silica') for (let i = 0; i < s.units; i++) digUnit(DAY, s.id);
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
    expect(Object.values(robotsDug(DAY)).reduce((a, b) => a + b, 0)).toBe(HOPPER_LIMIT);
    expect(skipDigHour()).toBe(false);
  });

  it('are told of again when the records change, and what is cut by hand', () => {
    dock(ship, 'a', { ore: 'iron' });
    const heard = vi.fn();
    const stop = subscribeRobotDig(heard);
    tendRobotDig(HERE);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(held('a')).toBe(0);
    digUnit(DAY, seamsOfDay(DAY)[0].id);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    digUnit(DAY, seamsOfDay(DAY)[0].id);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('are none of a room that has none, whatever is in its map', () => {
    expect([digNow(), diggerAt('a'), robotsDug(DAY)]).toEqual([null, null, {}]);
    map().set('book:x', 'junk');
    map().set('book:y', { v: 9 });
    map().set('took:h1:p1', 'lots');
    map().set('else', {});
    expect(digNow()).toBeNull();
    tendRobotDig(HERE);
    expect(map().size).toBe(4);
  });
});

describe('the ship', () => {
  it('has the robots dig from when it lands to when it leaves, and brings home what they have', () => {
    dock(ship, 'a');
    tendRobotDig(null);
    at(NOON + 30 * MIN);
    expect(held('a')).toBe(0);
    const lands = NOON + 32 * MIN;
    tendRobotDig({ from: lands });
    at(lands + 12.5 * MIN);
    tendRobotDig({ from: lands });
    expect(held('a')).toBe(12);
    // Noticed a little after it left.
    const left = lands + 20 * MIN;
    at(left + 3 * MIN);
    tendRobotDig({ until: left });
    at(left + 300 * MIN);
    tendRobotDig(null);
    expect(held('a')).toBe(20);
  });

  it('is dug from while nobody is aboard', () => {
    dock(ship, 'a');
    dock(ship, 'b');
    tendRobotDig(HERE);
    at(NOON + 3 * RING_DAY_MS);
    // Someone comes aboard, days later, on their own copy.
    const later = clone(ship);
    sit('ben', later);
    expect([held('a'), held('b')]).toEqual([HOPPER_LIMIT, HOPPER_LIMIT]);
    tendRobotDig(HERE);
    expect([held('a'), held('b')]).toEqual([HOPPER_LIMIT, HOPPER_LIMIT]);
  });

  it('is left alone by a game that cannot tell where it is', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    const wrote = vi.fn();
    ship.on('update', wrote);
    at(NOON + 5 * MIN);
    tendRobotDig(undefined);
    expect(wrote).not.toHaveBeenCalled();
    expect(held('a')).toBe(5);
  });
});

describe('two games aboard', () => {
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
    expect(keys('book')).toHaveLength(2);
    at(NOON + 12 * MIN);
    const seen = [ship, other].map((doc) => {
      sit('ann', doc);
      return digNow()!.book;
    });
    expect(seen[0]).toEqual(seen[1]);
    // The first to look puts it in order, for both.
    tendRobotDig(HERE);
    expect(Object.keys(digNow()!.book.robots)).toEqual(['a', 'b', 'c']);
    meet(ship, other);
    expect(keys('book', ship)).toEqual(keys('book', other));
    const wrote = vi.fn();
    for (const doc of [ship, other]) {
      doc.on('update', wrote);
      sit('ann', doc);
      tendRobotDig(HERE);
      expect(held('a')).toBe(12);
    }
    expect(wrote).not.toHaveBeenCalled();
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
    expect(await emptyHopper('a', 'silica', HERE)).toBe(0);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(HOPPER_LIMIT);
    expect([readPack(), inside('a')]).toEqual([{ iron: 50, silica: 0 }, noOre()]);
    at(NOON + 97 * MIN);
    expect(held('a')).toBe(7);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(0); // the pack is full
    expect(held('a')).toBe(7);
  });

  it('gives what fits, and keeps the rest', async () => {
    at(NOON + 90 * MIN);
    for (let i = 0; i < 38; i++) stowOre('silica');
    expect(await emptyHopper('a', 'iron', HERE)).toBe(12);
    expect([readPack(), inside('a')]).toEqual([{ iron: 12, silica: 38 }, { iron: 38, silica: 0 }]);
  });

  it('keeps it all when the pack cannot be saved, or the ship is still coming in', async () => {
    at(NOON + 10 * MIN);
    full = true;
    expect(await emptyHopper('a', 'iron', HERE)).toBeNull();
    full = false;
    setRoomStateArrivedCheck(() => false);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(0);
    expect([readPack().iron, held('a')]).toEqual([0, 10]);
  });

  it('is left alone if the player has left the ship by the time the pack is free', async () => {
    at(NOON + 10 * MIN);
    let letGo!: () => void;
    const free = new Promise<void>((resolve) => { letGo = resolve; });
    vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => free.then(run) } });
    const coming = emptyHopper('a', 'iron', HERE);
    sit('ann', new Y.Doc());
    letGo();
    expect(await coming).toBe(0);
    expect(readPack().iron).toBe(0);
  });

  it('never gives the same ore twice to a player on an older copy of the ship', async () => {
    at(NOON + 90 * MIN);
    const older = clone(ship);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(HOPPER_LIMIT);
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), iron: 0 }));
    // Their other tab has not heard of it, but the pack is the same.
    sit('ann', older);
    expect(held('a')).toBe(HOPPER_LIMIT);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(0);
    meet(ship, older);
    expect([held('a'), readPack().iron]).toEqual([0, 0]);
  });

  it('is empty in the ship too when the game is cut off right after the pack was filled', async () => {
    at(NOON + 90 * MIN);
    const before = clone(ship);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(HOPPER_LIMIT);
    // The next visit finds the ship as it was before.
    at(NOON + 100 * MIN);
    sit('ann', before);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
    at(NOON + 104 * MIN);
    expect(held('a')).toBe(4);
  });

  it('has its count kept though an older version of the game wrote the pack since', async () => {
    at(NOON + 90 * MIN);
    await emptyHopper('a', 'iron', HERE);
    // v0.58.0 keeps no such count.
    const { took: _, ...pack } = JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!);
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...pack, iron: 0 }));
    at(NOON + 100 * MIN);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(10);
    tendRobotDig(HERE);
    expect(held('a')).toBe(0);
  });

  it('that two players empty at once makes up for it before it gives more', async () => {
    at(NOON + 90 * MIN);
    const other = clone(ship);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(HOPPER_LIMIT);
    sit('ben', other);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(HOPPER_LIMIT);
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

  it('stays with its ore when the dock is gone, and comes back with it', async () => {
    at(NOON + 10 * MIN);
    const placed = ship.getMap('furniture').get('a');
    ship.getMap('furniture').delete('a');
    tendRobotDig(HERE);
    at(NOON + 60 * MIN);
    tendRobotDig(HERE);
    expect(held('a')).toBe(10);
    ship.getMap('furniture').set('a', placed);
    expect(await emptyHopper('a', 'iron', HERE)).toBe(10);
    ship.getMap('furniture').delete('a');
    expect(keys('took')).toHaveLength(1);
    // Empty and gone: the next word on the robots is without it.
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect(Object.keys((map().get(`book:${ship.clientID}`) as DigBook).robots)).toEqual(['b']);
    expect(keys('took')).toEqual([]);
  });
});
