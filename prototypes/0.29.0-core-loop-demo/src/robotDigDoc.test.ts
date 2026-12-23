// robotDigDoc.ts tests: the robots of a ship as its games write them down, two
// games at it at once, and the ore out of the hoppers into the players' packs.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

/** The player whose game this is just now. */
const me = vi.hoisted(() => ({ id: 'ann' }));
vi.mock('./identity', () => ({ getPlayerId: () => me.id }));

import { setRoomStateArrivedCheck } from './croupier';
import { noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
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
/** TAKE at a robot's console. */
const take = (id: string, ore: OreKind, may = () => true) => emptyHopper(id, ore, may, () => HERE);
/** The player makes something of all the ore they have. */
function useUp(): void {
  const pack = JSON.parse(stores.get(me.id)?.get('ssf-ore-pack') ?? '{}');
  stores.set(me.id, new Map([['ssf-ore-pack', JSON.stringify({ ...pack, iron: 0, silica: 0 })]]));
}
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

  it('keep every hopper with ore in it, however many docks have come and gone', () => {
    dock(ship, 'a');
    tendRobotDig(HERE);
    at(NOON + 7 * MIN);
    const mine = `book:${ship.clientID}`;
    const { robots, ...book } = map().get(mine) as DigBook;
    const gone = Array.from({ length: 300 }, (_, i) => [`gone${i}`, { ...robots.a, hopper: `g${i}`, got: { iron: 3, silica: 1 }, works: false }]);
    map().set(mine, { ...book, robots: { ...Object.fromEntries(gone), ...robots } });
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect(Object.keys((map().get(mine) as DigBook).robots)).toHaveLength(302);
    expect([held('a'), held('gone299'), diggerAt('b')!.doing]).toEqual([7, 4, 'digging']);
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

/** A stream of numbers under 1, the same every run. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1_103_515_245) + 12_345) >>> 0;
    return (s >>> 8) / 0x1_00_0000;
  };
}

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
    const { hopper } = diggerAt('b')!.robot;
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
      expect([inside('a'), inside('b'), inside('c')]).toEqual([{ iron: 15, silica: 0 }, { iron: 0, silica: 25 }, { iron: 0, silica: 5 }]);
      expect(diggerAt('b')!.robot.hopper).toBe(hopper);
    }
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('come to the same whenever they meet, with all the ore that either wrote down (%i)', async (seed) => {
    const draw = draws(seed);
    const docks = [...'abcde'];
    const games = [ship, clone(ship)].map((doc, i) => ({ who: ['ann', 'ben'][i], doc, book: undefined as unknown, had: {} as Record<string, number>, took: {} as Record<string, number> }));
    let now = NOON - 2 * 60 * MIN;
    for (let round = 0; round < 12; round++) {
      for (let i = Math.floor(draw() * 9); i >= 0; i--) {
        at(now += Math.floor(draw() * 16 * MIN));
        const game = games[Math.floor(draw() * 2)];
        sit(game.who, game.doc);
        const id = docks[Math.floor(draw() * docks.length)];
        const ore = draw() < 0.5 ? 'iron' : 'silica';
        if (draw() < 0.4) dock(game.doc, id, { parked: draw() < 0.3, ...(draw() < 0.6 && { ore }) });
        else game.took[id] = (game.took[id] ?? 0) + (await take(id, ore))!;
        useUp();
        tendRobotDig(HERE);
        const book = map(game.doc).get(`book:${game.doc.clientID}`);
        if (book !== game.book) for (const d of docks) game.had[d] = held(d);
        game.book = book;
      }
      const [one, two] = games;
      meet(one.doc, two.doc);
      const seen = games.map(({ who, doc }) => (sit(who, doc), digNow()));
      expect(seen[0]).toEqual(seen[1]);
      for (const d of docks) {
        expect(held(d)).toBeLessThanOrEqual(HOPPER_LIMIT);
        for (const [game, other] of [[one, two], [two, one]]) expect(held(d)).toBeGreaterThanOrEqual((game.had[d] ?? 0) - (other.took[d] ?? 0));
      }
      // Written down as one it is still the same.
      const kept = () => docks.map((id) => diggerAt(id)?.robot).map((r) => r && [r.hopper, r.got, r.part]);
      const before = kept();
      dock(two.doc, `f${round}`);
      tendRobotDig(HERE);
      expect(kept()).toEqual(before);
      writeRobotConfig(`f${round}`, { routine: 'dance' });
      tendRobotDig(HERE);
      meet(one.doc, two.doc);
      for (const game of games) Object.assign(game, { book: map(game.doc).get(`book:${game.doc.clientID}`), had: {}, took: {} });
    }
  });

  it('go on from a book whose clock was days ahead, and leave it alone until there is more to say', async () => {
    dock(ship, 'a', { ore: 'iron' });
    const ahead = NOON + 30 * RING_DAY_MS;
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
    expect([readPack(), inside('a')]).toEqual([{ iron: 50, silica: 0 }, noOre()]);
    at(NOON + 97 * MIN);
    expect(held('a')).toBe(7);
    expect(await take('a', 'iron')).toBe(0); // the pack is full
    expect(held('a')).toBe(7);
  });

  it('gives what fits, and keeps the rest', async () => {
    at(NOON + 90 * MIN);
    for (let i = 0; i < 38; i++) stowOre('silica');
    expect(await take('a', 'iron')).toBe(12);
    expect([readPack(), inside('a')]).toEqual([{ iron: 12, silica: 38 }, { iron: 38, silica: 0 }]);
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

  it('is empty in the ship too when the game is cut off right after the pack was filled', async () => {
    at(NOON + 90 * MIN);
    const before = clone(ship);
    expect(await take('a', 'iron')).toBe(HOPPER_LIMIT);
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
    // Empty and gone: the next word on the robots is without it.
    dock(ship, 'b');
    tendRobotDig(HERE);
    expect(Object.keys((map().get(`book:${ship.clientID}`) as DigBook).robots)).toEqual(['b']);
  });

  it('is not full again for a game that has not heard that it was emptied and its dock taken away', async () => {
    at(NOON + 90 * MIN);
    const other = clone(ship);
    await take('a', 'iron');
    ship.getMap('furniture').delete('a');
    tendRobotDig(HERE);
    expect(diggerAt('a')).toBeNull();
    at(NOON + 95 * MIN);
    sit('ben', other);
    dock(other, 'b');
    tendRobotDig(HERE);
    expect(held('a')).toBe(HOPPER_LIMIT);
    meet(ship, other);
    expect(held('a')).toBe(0);
    tendRobotDig(HERE);
    expect([...digNow()!.book.robots.a ? ['a'] : [], ...keys('took', other)]).toHaveLength(1);
    expect(robotsDigging().has('a')).toBe(false);
  });
});
