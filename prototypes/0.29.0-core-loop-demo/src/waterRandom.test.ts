/** 💧 The water of a station of two modules and of a ship at its dock, with three
 *  players, one of them in two tabs, whose games lose touch with each other now and
 *  then, or are closed before the others heard from them. In a random order they
 *  dig ice, melt it, take some out again, make fuel of it, and put pools, racks and
 *  water tanks in and take them out. Once all have heard from each other, every ice
 *  that was dug is there once. And so it is where clones are made of it (cloneHere.ts). */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const packs = vi.hoisted(() => {
  const held = { of: [new Map<string, string>()], now: 0 };
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => held.of[held.now].get(k) ?? null,
    setItem: (k: string, v: string) => { held.of[held.now].set(k, v); },
    removeItem: (k: string) => { held.of[held.now].delete(k); },
  };
  return held;
});

import * as Y from 'yjs';
import { leaveAir, setAirHere } from './airState';
import { CLONE_TAKES, tryCloneRules } from './cloneCost';
import { payForClone } from './cloneHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindExteriorDoc, putOnHull, readHullTanks, takeOffHull } from './exteriorDoc';
import { FURNITURE, type FurnitureItem, type FurnitureKind } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { SURFACES } from './hullSection';
import { FUEL_PER_ICE } from './iceFuel';
import { bindIceFuelDoc, iceFuelMade } from './iceFuelDoc';
import { fuelFromIce, fuelFromWater, settleIceFuel, tanksHere } from './iceFuelHere';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { packRoom, readPack, stowOre } from './orePack';
import { setGridHere } from './powerState';
import { bindShipDoc, writeFuelLevel } from './shipDoc';
import type { WaterHere } from './water';
import { bindWaterDoc, ownWater } from './waterDoc';
import { meltIce, setWaterBeside, settleWater, takeIce, waterHere, waterIn } from './waterHere';

/** How many random runs each test makes, and how long it may take. */
const RUNS = 60;
const LIMIT_MS = 30_000;
const STEPS = 50;

/** The first two are joined for good. */
const ROOMS = ['hub', 'lab', 'ship'] as const;
/** Whose pack each game goes by: the first player has two tabs open. */
const PLAYER = [0, 0, 1, 2];
const GAMES = [0, 1, 2, 3];
const KINDS: readonly FurnitureKind[] = ['classic-pool', 'hot-tub', 'plant-rack'];

/** What they do (Station.step) where it is about what is burnt: that, and fuel out of
 *  water, more often than not. */
const FLYING = [0, 2, 2, 6, 6, 6, 6, 10, 10, 10, 10, 11];
/** …and where it is about clones. */
const CLONING = [0, 0, 2, 2, 4, 8, 8, 8, 10, 11, 12, 12];

/** Numbers in [0, 1) that a seed gives, the same each time. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

class Station {
  readonly pick: (n: number) => number;
  /** Each game's copy of each room, and the room its player is in. */
  readonly docs: Y.Doc[][];
  readonly at = GAMES.map(() => 0);
  dug = 0;
  /** The fuel that was burnt in each room, where only the first game flies (`oneFlies`:
   *  all of them stay in the first room then, and one player has it to themselves). */
  readonly burnt = ROOMS.map(() => 0);
  readonly log: string[];
  private clients = 0;
  private things = 0;

  constructor(readonly seed: number, private readonly how: { inTouch?: boolean; oneFlies?: boolean; clones?: boolean } = {}) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    packs.of = PLAYER.map(() => new Map<string, string>());
    // (A pack has its name from the first time it is written.)
    PLAYER.forEach((player) => packs.of[player].set('ssf-ore-pack', JSON.stringify({ id: `p${player}` })));
    this.docs = GAMES.map(() => ROOMS.map(() => this.doc()));
    this.log = [`seed ${seed}`];
  }

  /** Which of two writes at once Yjs keeps goes by the games' numbers. */
  private doc(): Y.Doc {
    return Object.assign(new Y.Doc(), { clientID: 1000 * (1 + this.pick(1000)) + ++this.clients });
  }
  /** Game `who` is at work, in this room, and knows of the other rooms what its
   *  copies of them have. */
  play(who: number, room = this.at[who]): void {
    packs.now = PLAYER[who];
    this.at[who] = room;
    const beside = room > 1 ? [] : [1 - room].map((other) => {
      bindWaterDoc(this.docs[who][other]);
      const { ids: _, ...water } = ownWater();
      return { roomId: ROOMS[other], water };
    });
    const doc = this.docs[who][room];
    bindModuleBuildDoc(doc, ROOMS[room]);
    for (const bind of [bindWaterDoc, bindFurnitureDoc, bindExteriorDoc, bindShipDoc, bindIceFuelDoc]) bind(doc);
    setWaterBeside(beside);
  }
  meet(a: number, b: number, rooms: readonly number[] = [0, 1, 2]): void {
    for (const room of rooms) {
      Y.applyUpdate(this.docs[b][room], Y.encodeStateAsUpdate(this.docs[a][room]));
      Y.applyUpdate(this.docs[a][room], Y.encodeStateAsUpdate(this.docs[b][room]));
    }
  }
  meetAll(): void {
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [1, 2], [0, 1]]) this.meet(a, b);
  }
  /** Game `who` is closed. Opened again it has what another one has of the rooms:
   *  what nobody heard of yet is gone, but for what its pack knows. */
  close(who: number): void {
    const other = (who + 1 + this.pick(3)) % 4;
    this.docs[who] = ROOMS.map((_, room) => {
      const doc = this.doc();
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(this.docs[other][room]));
      return doc;
    });
    this.log.push(`${who} is closed, and hears from ${other}`);
  }

  async step(): Promise<void> {
    const { pick, log } = this;
    const who = pick(this.how.oneFlies ? 3 : 4);
    this.play(who);
    const room = ROOMS[this.at[who]];
    const did = (what: string): void => { log.push(`${who} in ${room}: ${what}`); };
    const had = waterHere();
    const ids = ownWater().ids;
    const what = pick(12);
    switch (this.how.oneFlies ? FLYING[what] : this.how.clones ? CLONING[what] : what) {
      case 0: case 1: {
        const units = Math.min(packRoom(), 1 + pick(50));
        for (let i = 0; i < units; i++) stowOre('ice');
        this.dug += units;
        did(`digs ${units}`);
        break;
      }
      case 2: case 3: {
        const id = pick(2) === 0 ? ids[pick(ids.length || 1)] : undefined;
        const put = await (id ? meltIce(() => waterIn(id)!.wants) : meltIce());
        did(`melts ${put}${id ? ` for ${id}` : ''}`);
        if (this.how.inTouch) expect(waterHere().left, log.join('\n')).toBeLessThanOrEqual(Math.max(had.left, had.tanks));
        break;
      }
      case 4: case 5: {
        const full = packRoom();
        const took = await takeIce(() => true);
        did(`takes ${took}`);
        if (this.how.inTouch) expect([took, waterHere().left, waterHere().has], log.join('\n')).toEqual([Math.min(had.own, full), had.left - (took as number), had.has]);
        break;
      }
      case 6: did(`makes fuel of the water of ${await fuelFromWater(() => true)}`); break;
      case 7: did(`makes fuel of ${await fuelFromIce()}`); break;
      case 8: {
        const id = pick(2) === 0 ? ids[pick(ids.length || 1)] : undefined;
        const kinds: readonly FurnitureKind[] = this.how.clones ? [...KINDS, 'clone-vat'] : KINDS;
        const item: FurnitureItem = { id: `t${++this.things}`, kind: kinds[pick(kinds.length)], pos: { x: 0, z: 0 }, rot: 0, movable: true };
        if (id) deleteFurnitureItem(id);
        else writeFurnitureItem(item);
        did(id ? `${id} goes` : `a ${item.kind} comes, ${item.id}`);
        break;
      }
      case 9: {
        const [tanks, doc] = [readHullTanks(), this.docs[who][this.at[who]]];
        const free = SURFACES.filter((side) => !tanks.some((t) => t.side === side));
        const off = pick(2) === 0 ? tanks[pick(tanks.length || 1)] : undefined;
        const up = { side: free[pick(free.length || 1)], across: 1.5, long: 6 + 2 * pick(10), along: 0, kind: 'water' as const, took: noMaterials(), job: `${++this.things}` };
        if (off) takeOffHull(doc, off);
        else if (free.length > 0) putOnHull(doc, up);
        did(off ? `the tank on ${off.side} goes` : `a tank ${up.long} m long comes on ${up.side}`);
        break;
      }
      case 10: {
        const { fuel, capacity } = tanksHere();
        const burns = !this.how.oneFlies ? fuel - pick(2) * 100 : who === 0 ? pick(fuel + 1) : 0;
        if (burns !== 0) writeFuelLevel(fuel - burns, capacity);
        this.burnt[this.at[who]] += burns;
        const to = this.how.oneFlies ? 0 : pick(3);
        did(`flies on ${burns} of ${fuel}, and goes to ${ROOMS[to]}`);
        this.play(who, to);
        settleWater();
        settleIceFuel();
        break;
      }
      case 12: {
        const plants = ({ has }: WaterHere): number[] => has.filter((_, i) => ownWater().pools[i].first);
        const theirs = plants(had);
        const { ice } = (await payForClone(room, null))!;
        did(`comes out as a clone of ${ice}`);
        // (The plants keep theirs, and a clone is never made of more than there is.)
        if (this.how.inTouch) expect([ice, waterHere().forClones, plants(waterHere())], log.join('\n')).toEqual([Math.min(CLONE_TAKES.ice, had.forClones), had.forClones - ice, theirs]);
        break;
      }
      default:
        if (this.how.inTouch || pick(3) > 0) {
          const other = (who + 1 + pick(3)) % 4;
          this.meet(who, other, pick(2) === 0 ? [this.at[who]] : undefined);
          did(`${who} and ${other} meet`);
        } else if (!this.how.oneFlies || who !== 0) this.close(who); // (What it burnt would never be heard of.)
    }
    if (this.how.inTouch) this.meetAll();
  }

  /** Every game is in every room once, and all hear of it. */
  settle(): void {
    for (const who of GAMES) {
      ROOMS.forEach((_, room) => {
        this.play(who, room);
        settleWater();
        settleIceFuel();
      });
    }
    this.meetAll();
  }
  /** …and what of it the clones are. */
  cloned(who: number): number {
    return sumOf(this.docs[who].flatMap((doc) => [...doc.getMap<number>('water')].map(([key, ice]) => (/^took:.*\.vat$/.test(key) ? ice : 0))));
  }
  /** Where all the ice is by now, as game `who` has it. */
  where(who: number): { packs: number[]; water: number[]; fuel: number[] } {
    const each = ROOMS.map((_, room) => {
      this.play(who, room);
      const { brought, owes = 0 } = ownWater();
      return { water: brought - owes, fuel: iceFuelMade() / FUEL_PER_ICE };
    });
    return { packs: [0, 1, 2].map((player) => { packs.now = player; return readPack().ice; }), water: each.map(({ water }) => water), fuel: each.map(({ fuel }) => fuel) };
  }
}

const sumOf = (of: readonly number[]): number => of.reduce((a, b) => a + b, 0);
/** None of the figures is more or less than it can be. */
const makesSense = ({ brought, needs, lacks, left, tanks, room, own, elsewhere, has, wants }: WaterHere): boolean =>
  [brought, needs, lacks, left, tanks, room, own, ...has, ...wants].every((n) => Number.isInteger(n) && n >= 0)
  && (left === 0 || lacks === 0) && has.every((n) => n <= needs) && own <= left && (own === left) === (elsewhere.length === 0);

const before = FURNITURE.splice(0);
afterAll(() => { FURNITURE.splice(0, FURNITURE.length, ...before); });
beforeEach(() => {
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  // Twenty small tanks in each of them, for the fuel of 100 ice.
  FURNITURE.splice(0, FURNITURE.length, ...Array.from({ length: 20 }, (_, i): FurnitureItem => ({ id: `f${i}`, kind: 'fuel-tank', pos: { x: 0, z: 0 }, rot: 0, movable: true })));
});

describe('💧 the water of a station and a ship', () => {
  it('has all the ice that was dug once, whoever lost touch with whom', async () => {
    const seen = { melted: 0, owing: 0, fuel: 0 };
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed);
      for (let i = 0; i < STEPS; i++) await station.step();
      station.meetAll();
      station.settle();
      station.settle();
      const all = station.where(0);
      const log = [...station.log, JSON.stringify({ dug: station.dug, ...all })].join('\n');
      for (const who of [1, 2, 3]) expect(station.where(who), log).toEqual(all);
      expect(sumOf([...all.packs, ...all.water, ...all.fuel]), log).toBe(station.dug);
      for (const room of [0, 1, 2]) {
        station.play(0, room);
        expect(makesSense(waterHere()), log).toBe(true);
      }
      seen.melted += Math.max(0, ...all.water);
      seen.owing += Number(all.water.some((n) => n < 0));
      seen.fuel += sumOf(all.fuel);
    }
    // All that can happen did, two who took the same water out among it.
    expect(Object.values(seen).every((n) => n > 0), JSON.stringify(seen)).toBe(true);
  }, LIMIT_MS);

  it('has no fuel over that nobody paid for, whichever of two tabs burnt what', async () => {
    // (Room for all there can be: what is too much for the tanks is lost.)
    FURNITURE.push(...Array.from({ length: 480 }, (_, i): FurnitureItem => ({ ...FURNITURE[0], id: `more${i}` })));
    let burnt = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed, { oneFlies: true });
      [2, 1, 0].forEach((room) => {
        station.play(0, room);
        putOnHull(station.docs[0][room], { side: 'ridge', across: 6, long: 30, along: 0, kind: 'water', took: noMaterials(), job: '0' });
        writeFuelLevel(0, tanksHere().capacity);
      });
      station.meetAll();
      for (let i = 0; i < STEPS; i++) await station.step();
      station.meetAll();
      station.settle();
      station.settle();
      const all = station.where(0);
      const log = [...station.log, JSON.stringify({ dug: station.dug, burnt: station.burnt, ...all })].join('\n');
      expect(sumOf([...all.packs, ...all.water, ...all.fuel]), log).toBe(station.dug);
      ROOMS.forEach((_, room) => {
        station.play(room, room);
        expect(tanksHere().fuel + station.burnt[room], log).toBe(all.fuel[room] * FUEL_PER_ICE);
      });
      burnt += sumOf(station.burnt);
    }
    expect(burnt).toBeGreaterThan(0);
  }, LIMIT_MS);

  it('has it once where clones are made of it as well, which take no more than the plants leave', async () => {
    tryCloneRules(true);
    setAirHere({ players: 1, here: 1, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 0, scarcer: null, takes: 0, takesHere: 0 });
    setGridHere({ modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0 });
    let cloned = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed, { clones: true, inTouch: seed % 2 === 0 });
      for (let i = 0; i < STEPS; i++) await station.step();
      station.meetAll();
      station.settle();
      station.settle();
      const all = station.where(0);
      const log = [...station.log, JSON.stringify({ dug: station.dug, cloned: station.cloned(0), ...all })].join('\n');
      for (const who of [1, 2, 3]) expect(station.where(who), log).toEqual(all);
      expect(sumOf([...all.packs, ...all.water, ...all.fuel]) + station.cloned(0), log).toBe(station.dug);
      cloned += station.cloned(0);
    }
    expect(cloned).toBeGreaterThan(100);
    tryCloneRules(false);
    leaveAir();
    setGridHere(null);
  }, LIMIT_MS);

  it('never gives out more than went in there, nor takes in more than has room, while all are in touch', async () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed, { inTouch: true });
      for (let i = 0; i < STEPS; i++) {
        await station.step();
        // (So no module owes any, and two that part have no more than before.)
        expect(station.where(i % 4).water.every((n) => n >= 0), station.log.join('\n')).toBe(true);
      }
      station.settle();
      const all = station.where(0);
      expect(sumOf([...all.packs, ...all.water, ...all.fuel]), station.log.join('\n')).toBe(station.dug);
    }
  }, LIMIT_MS);
});
