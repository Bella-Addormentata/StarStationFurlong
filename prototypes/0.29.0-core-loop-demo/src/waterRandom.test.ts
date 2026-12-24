/** 💧 The water of a station of two modules and of a ship at its dock, with three
 *  players, one of them in two tabs, whose games lose touch with each other now and
 *  then, or are closed before the others heard from them. In a random order they
 *  dig ice, melt it, take some out again, make fuel of it, and put pools, racks and
 *  water tanks in and take them out. Once all have heard from each other, every ice
 *  that was dug is there once. */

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
  readonly log: string[];
  private clients = 0;
  private things = 0;

  constructor(readonly seed: number, private readonly inTouch: boolean) {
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
      const { ids: _, sown: __, ...water } = ownWater();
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
    const who = pick(4);
    this.play(who);
    const room = ROOMS[this.at[who]];
    const did = (what: string): void => { log.push(`${who} in ${room}: ${what}`); };
    const had = waterHere();
    const ids = ownWater().ids;
    switch (pick(12)) {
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
        if (this.inTouch) expect(waterHere().left, log.join('\n')).toBeLessThanOrEqual(Math.max(had.left, had.tanks));
        break;
      }
      case 4: case 5: {
        const full = packRoom();
        const took = await takeIce(() => true);
        did(`takes ${took}`);
        if (this.inTouch) expect([took, waterHere().left, waterHere().has], log.join('\n')).toEqual([Math.min(had.own, full), had.left - (took as number), had.has]);
        break;
      }
      case 6: did(`makes fuel of the water of ${await fuelFromWater(() => true)}`); break;
      case 7: did(`makes fuel of ${await fuelFromIce()}`); break;
      case 8: {
        const id = pick(2) === 0 ? ids[pick(ids.length || 1)] : undefined;
        const item: FurnitureItem = { id: `t${++this.things}`, kind: KINDS[pick(3)], pos: { x: 0, z: 0 }, rot: 0, movable: true };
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
        writeFuelLevel(pick(2) * 100, tanksHere().capacity);
        const to = pick(3);
        did(`flies on, and goes to ${ROOMS[to]}`);
        this.play(who, to);
        settleWater();
        settleIceFuel();
        break;
      }
      default:
        if (this.inTouch || pick(3) > 0) {
          const other = (who + 1 + pick(3)) % 4;
          this.meet(who, other, pick(2) === 0 ? [this.at[who]] : undefined);
          did(`${who} and ${other} meet`);
        } else this.close(who);
    }
    if (this.inTouch) this.meetAll();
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
      const station = new Station(seed, false);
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

  it('never gives out more than went in there, nor takes in more than has room, while all are in touch', async () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed, true);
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
