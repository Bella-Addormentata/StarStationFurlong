/** 🛢️ Two modules with tanks and three players, two of them in two tabs, who lose touch with the
 *  station now and then. In a random order they fill gas cans with hydrogen, oxygen, water and
 *  CO₂ out of the tanks of the module that they are in, empty them there, pour one into another,
 *  take them to the other module on a pallet jack, send some over through a hose, make fuel of ice
 *  and burn some, and are cut off in the middle of it. Once they have all heard from each other,
 *  there is as much of each in the tanks and the cans together as there was at first, with what was
 *  made and without what was burnt, and each game reads the same. */

import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
const tab = vi.hoisted(() => ({ has: true }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has }));

import { setAirHere, setAirLook } from './airState';
import { cargo } from './arms';
import { confirmMoves, getJack, isSettled, pickUp, setDown, settleMoves, type Around } from './armsHere';
import type { Cargo } from './cargo';
import { settleCo2 } from './co2Here';
import { isCan } from './crates';
import { bindCratesDoc, crates, crateOf } from './cratesDoc';
import { letOpen, newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { putOnHull } from './exteriorDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { FLUIDS, fluidOf, type Fluid } from './gasCan';
import { TANKS, allTanks, pourOver, pourable } from './gasCanHere';
import { dockIn } from './gasCanTestKit';
import { bringOver, sendOver, sendable, tanksBeyond, type FarSide } from './hoseHere';
import { FLOWS } from './hosePanel';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { inArms } from './orePack';
import { bindShipDoc, fuelDrawDeficit, readFuelLevel, readPropellants, readyFuel, refoldFuel, setFuelDrawMeter, writeFuelLevel } from './shipDoc';
import type { AirHere } from './stationAir';
import { bindStationAtlasDoc, harvestIntoAtlas, pushAtlasToDoc, readAtlas } from './stationAtlas';
import { tellTanks } from './tanksTold';
import { bindTapsDoc, noteTaps } from './tapsDoc';
import { bindWarehouseDoc } from './warehouseDoc';
import { bindWaterDoc, noteMelted, ownWater } from './waterDoc';
import { setWaterBeside, settleWater } from './waterHere';

const RUNS = 120;
const SEEDS = Array.from({ length: RUNS }, (_, i) => 1 + i);
const LIMIT_MS = 60_000;
const STEPS = 90;
/** What the engine's tanks of each module hold, … */
const CAPACITY = 1500;
/** …and those for CO₂, which are never full, nor empty. */
const HOLD = 90_000_000;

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

const PEOPLE = [0, 1, 2].map((i) => ({ key: `key-${i}`, name: `Player ${i}` }));
/** Whose game each of the five is: the last two are other tabs. */
const OF_GAME = [0, 1, 2, 0, 1];
const GAMES = [...OF_GAME.keys()];
const stores = PEOPLE.map(() => new Map<string, string>());
const piece = (id: string, kind: FurnitureItem['kind']): FurnitureItem => ({ id, kind, pos: { x: 4, z: 4 }, rot: 0, movable: true });
const METER = 'test-draws';
let clock = 0;

const roomName = (room: number): string => `room-${room}`;
let here = 0;
/** The air of a station that is this module alone, as main.ts works it out. */
function look(): void {
  const word = readAtlas()[roomName(here)]?.co2;
  setAirHere({ co2: { held: word?.held ?? 0, hold: HOLD, scrubs: 0, rate: 0, tanks: [{ roomId: roomName(here), hold: HOLD, ...(word && { word }) }] } } as unknown as AirHere);
}
function bind(doc: Y.Doc, room: number): void {
  here = room;
  bindModuleBuildDoc(doc, roomName(room));
  bindWaterDoc(doc);
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  bindTapsDoc(doc);
  bindStationAtlasDoc(doc, { roomId: roomName(room), isPassagePublic: () => true });
  const drawn = doc.getMap<number>('draws');
  setFuelDrawMeter(METER, { read: () => [...drawn.values()].reduce((a, b) => a + b, 0), subscribe: () => () => {} });
  look();
}
function meet(a: Y.Doc, b: Y.Doc): void {
  for (const [from, to] of [[a, b], [b, a]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

/** Two modules, and the games in them, as in armsRandom.test.ts. */
class Station {
  readonly pick: (n: number) => number;
  readonly log: string[];
  readonly rooms = [0, 1].map(() => new Y.Doc());
  readonly saved: Uint8Array[][] = PEOPLE.map(() => []);
  readonly docs: Y.Doc[] = [];
  readonly there: boolean[] = [];
  readonly at = [0, 0, 1, 1, 0];
  /** Which tab each player looks at, and which has their arms (armsTab.ts). */
  readonly looks = [0, 1, 2];
  readonly arms = [0, 1, 2];
  readonly out = PEOPLE.map(() => false);
  /** All that there should be of each. */
  readonly all: Record<Fluid, number> = { hydrogen: 0, oxygen: 0, water: 0, carbondioxide: 0 };
  readonly made = GAMES.map(() => [0, 0]);
  /** The other room as each game last heard of it, on its line to there. */
  readonly lines: Y.Doc[] = [];
  game = 0;

  constructor(seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    vi.spyOn(Math, 'random').mockImplementation(draws(~seed));
    this.log = [`seed ${seed}`];
    for (const [i, store] of stores.entries()) {
      store.clear();
      store.set('ssf-ore-pack', JSON.stringify({ id: `pack${i}` }));
    }
    for (const room of [1, 0]) {
      this.enter(0, room);
      writeFurnitureItem(piece('computer', 'wall-computer'));
      putOnHull(this.docs[0], { side: 'ridge', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
      const [fuel, ice, water, co2] = [100 + this.pick(400), 20 * this.pick(40), this.pick(80), 40_000_000];
      writeFuelLevel(fuel, CAPACITY);
      noteIceFuel('before', ice);
      noteMelted('before', water);
      harvestIntoAtlas({ roomId: roomName(room), name: roomName(room), doors: [] });
      const atlas = this.docs[0].getMap('atlas');
      atlas.set(roomName(room), { roomId: roomName(room), name: roomName(room), doors: {}, updatedAt: Date.now(), co2: { held: co2, hold: HOLD, rate: 0, at: Date.now() - 60_000 } });
      pushAtlasToDoc();
      for (const one of ['hydrogen', 'oxygen'] as const) this.all[one] += fuel + ice;
      this.all.water += water;
      this.all.carbondioxide += co2 / 1000;
      dockIn(this.docs[0], roomName(1 - room));
      this.log.push(`room ${room}: ${fuel} fuel, ${ice} of ice, ${water} water`);
      for (let i = 0; i < 2; i++) letOpen((newCrate(() => ({ x: i, z: 5 }), 10 * room + i, 'can') as { id: string }).id, 'all');
      this.tell(0);
    }
    for (const game of GAMES) this.enter(game, this.at[game]);
  }

  play(game: number): void {
    const who = OF_GAME[game];
    [this.game, player.me, tab.has] = [game, PEOPLE[who], this.arms[who] === game];
    setRoomStateArrivedCheck(() => this.there[game]);
    bind(this.docs[game], this.at[game]);
  }
  enter(game: number, room: number): void {
    const doc = Object.assign(new Y.Doc(), { clientID: 1 + this.pick(2 ** 30) });
    const saved = this.saved[OF_GAME[game]][room];
    if (saved) Y.applyUpdate(doc, saved);
    [this.docs[game], this.at[game], this.there[game]] = [doc, room, !!saved];
    delete this.lines[game];
    this.tell(game);
  }
  tell(game: number): void {
    const [doc, room, who] = [this.docs[game], this.at[game], OF_GAME[game]];
    if (!this.out[who]) meet(doc, this.rooms[room]);
    this.there[game] ||= !this.out[who];
    if (this.there[game]) this.saved[who][room] = Y.encodeStateAsUpdate(doc);
    this.play(game);
  }
  /** What every tab does once a second (main.ts tendBuilds). */
  async tick(game: number): Promise<void> {
    this.tell(game);
    if (!this.there[game]) return;
    settleWater();
    refoldFuel(CAPACITY);
    settleMoves();
    await confirmMoves(async () => {
      this.tell(game);
      return !this.out[OF_GAME[game]];
    }, clock += 6_000);
    settleCo2();
    tellTanks(true, false, clock, () => 0);
    this.tell(game);
    const was = this.game;
    this.play(this.arms[OF_GAME[game]]);
    if (isSettled()) this.arms[OF_GAME[game]] = this.looks[OF_GAME[game]];
    this.play(was);
  }
  /** The other room, by a line of this game's that may have been up for a while, or be cut off just
   *  as something is written there. */
  far(game: number, fresh: boolean, cut: boolean): FarSide {
    const other = 1 - this.at[game];
    const line = fresh || !this.lines[game] ? new Y.Doc() : this.lines[game];
    if (fresh || !this.lines[game]) meet(line, this.rooms[other]);
    this.lines[game] = line;
    return {
      roomId: roomName(other), joined: false, doc: () => line,
      write: async (change) => {
        change(line);
        delete this.lines[game];
        if (!cut) meet(line, this.rooms[other]);
        return !cut;
      },
    };
  }
  /** The tab closes in the middle of this: nobody ever hears what it did to the room, but the
   *  player's pack has it. */
  async cut(what: () => Promise<unknown>): Promise<void> {
    const { game } = this;
    const who = OF_GAME[game];
    const [room, saved] = [this.at[game], this.saved[who][this.at[game]]];
    await what();
    this.saved[who][room] = saved;
    this.enter(game, room);
    this.log.push('…and is cut off');
  }
}

const around: Around = { editsRoom: () => true, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };

async function step(station: Station): Promise<void> {
  const { pick, log } = station;
  const who = pick(PEOPLE.length);
  const game = station.looks[who];
  station.play(game);
  const orCut = async (what: () => Promise<void>): Promise<void> => {
    if (pick(6) === 0) await station.cut(what);
    else {
      await what();
      if (pick(3) > 0) station.tell(game);
    }
  };
  const cans = crates().filter(({ id, stands }) => isCan(id) && stands);
  const [can, other] = [cans[pick(cans.length)], cans[pick(cans.length)]];
  const at = { left: () => Infinity, editsRoom: () => true, back: noOre() };
  const what = !station.there[game] ? 14 + pick(5) : pick(22);
  if (what < 8) {
    if (!can) return;
    const way = pick(2) === 0 ? 'in' : 'out';
    const end = pick(5) === 0 && other.id !== can.id ? other.id : TANKS;
    const kinds = FLUIDS.filter(({ kind }) => pourable(can, way, kind, at, end) > 0);
    if (kinds.length === 0) return;
    const { kind, holds } = kinds[pick(kinds.length)];
    const most = [Infinity, holds / 2, holds / 10][pick(3)];
    await orCut(async () => { log.push(`${game} pours ${await pourOver(can.id, way, kind, most, at, end)} ${kind} ${way} ${can.id}, ${end}, in ${station.at[game]}`); });
  } else if (what < 11) {
    await orCut(async () => {
      if (cargo(inArms())) {
        const down = await setDown(() => ({ x: pick(9), z: pick(9) }), around);
        log.push(`${game} sets down ${typeof down === 'string' ? down : `${down.what.id} as ${down.id}`} in ${station.at[game]}`);
        return;
      }
      if (!inArms()) await getJack();
      if (!can) return;
      const up = await pickUp(can.id, around);
      log.push(`${game} lifts ${typeof up === 'string' ? up : up.id} in ${station.at[game]}`);
    });
  } else if (what === 11) {
    // (Only the room has this and what is burnt, so whoever does either is in touch with it. How that
    // goes when they are not is another story, iceFuelRandom.test.ts.)
    if (station.out[who]) return;
    const fuel = 20 * (1 + pick(10));
    station.made[game][station.at[game]] += fuel;
    noteIceFuel(`ice-${game}`, station.made[game][station.at[game]]);
    station.all.hydrogen += fuel;
    station.all.oxygen += fuel;
    station.tell(game);
    log.push(`${game} makes ${fuel} of ice in ${station.at[game]}`);
  } else if (what === 12) {
    const [level, amount] = [readFuelLevel(CAPACITY), 1 + pick(200)];
    if (amount > level || station.out[who]) return;
    readyFuel(amount, CAPACITY);
    const drawn = station.docs[game].getMap<number>('draws');
    drawn.set(`${game}`, (drawn.get(`${game}`) ?? 0) + fuelDrawDeficit(METER) + amount);
    station.all.hydrogen -= amount;
    station.all.oxygen -= amount;
    station.tell(game);
    log.push(`${game} burns ${amount} of ${level} in ${station.at[game]}`);
  } else if (what < 15) {
    station.enter(game, 1 - station.at[game]);
    log.push(`${game} walks to ${station.at[game]}`);
  } else if (what === 15) {
    station.out[who] = !station.out[who];
    station.tell(game);
    log.push(`${who} ${station.out[who] ? 'loses touch' : 'is in touch again'}`);
  } else if (what === 16) {
    const tabs = GAMES.filter((one) => OF_GAME[one] === who);
    station.looks[who] = tabs[pick(tabs.length)];
    log.push(`${who} looks at ${station.looks[who]}`);
  } else if (what < 19) {
    const one = GAMES[pick(GAMES.length)];
    await station.tick(one);
    log.push(`a second goes by for ${one}`);
  } else {
    if (station.out[who]) return;
    const far = station.far(game, pick(2) === 0, pick(4) === 0);
    const there = tanksBeyond(far, far.doc()!)?.tanks ?? [];
    const flows = FLOWS.filter((flow) => sendable(flow, allTanks(), there) > 0);
    if (flows.length === 0 || pick(8) === 0) {
      log.push(`${game} brings over what is on its way to ${1 - station.at[game]}: ${await bringOver(far)}`);
      return;
    }
    const flow = flows[pick(flows.length)];
    // (Of the CO₂ never all: what its tanks owed then would not show below.)
    const most = [flow === 'carbondioxide' ? 1000 : Infinity, 1 + pick(300), 1 + pick(20)][pick(3)];
    await orCut(async () => { log.push(`${game} sends ${JSON.stringify(await sendOver(flow, most, far, () => true))} ${flow} from ${station.at[game]}`); });
  }
}

/** What there is of each in a module as this game has it: in its tanks, below zero for what they owe,
 *  and in its cans. */
function read(doc: Y.Doc, room: number): { tanks: Record<Fluid, number>; cans: Array<[string, Cargo, Cargo, boolean]> } {
  // (In a copy, with so much more in them that whatever they owe is out of it.)
  const [copy, more] = [new Y.Doc(), 1_000_000];
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  bind(copy, room);
  const held = readAtlas()[roomName(room)].co2!.held / 1000;
  const cans = crates().map(({ id, ore, owes, stands }): [string, Cargo, Cargo, boolean] => [id, ore, owes, stands]).sort(([a], [b]) => (a < b ? -1 : 1));
  noteTaps('more', { in: noOre(), out: { ...noOre(), hydrogen: more, oxygen: more } });
  noteMelted('more', more);
  const { hydrogen, oxygen } = readPropellants(Infinity);
  return { tanks: { hydrogen: hydrogen - more, oxygen: oxygen - more, water: ownWater().brought - more, carbondioxide: held }, cans };
}

const before = FURNITURE.splice(0);
beforeEach(() => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores[PEOPLE.indexOf(player.me)].get(k) ?? null,
    setItem: (k: string, v: string) => { stores[PEOPLE.indexOf(player.me)].set(k, v); },
    removeItem: (k: string) => { stores[PEOPLE.indexOf(player.me)].delete(k); },
  });
  vi.stubGlobal('navigator', {});
  FURNITURE.splice(0, FURNITURE.length, ...Array.from({ length: CAPACITY / 100 }, (_, i) => piece(`tank-${i}`, 'fuel-tank')));
  setWaterBeside([]);
  setAirLook(look);
});
afterAll(() => {
  FURNITURE.splice(0, FURNITURE.length, ...before);
  setFuelDrawMeter(METER, null);
  setAirHere(null);
  setAirLook(() => {});
  vi.restoreAllMocks();
});

it('🛢️ nothing is lost or made up, whoever pours what where, and each game reads the same', async () => {
  let [poured, carried, sent] = [0, 0, 0];
  for (const seed of SEEDS) {
    const station = new Station(seed);
    const { log, all } = station;
    for (let i = 0; i < STEPS; i++) await step(station);
    // Each of them comes by both modules once more, and stays for some seconds.
    station.out.fill(false);
    for (let round = 0; round < 3; round++) {
      for (const game of GAMES) {
        station.enter(game, 1 - station.at[game]);
        await station.tick(game);
      }
    }
    for (let i = 0; i < 2; i++) for (const game of GAMES) await station.tick(game);
    const sums = { hydrogen: 0, oxygen: 0, water: 0, carbondioxide: 0 };
    const add = (cargo: Cargo, times = 1): void => { for (const { kind } of FLUIDS) sums[kind] += times * fluidOf(cargo, kind); };
    player.me = PEOPLE[0];
    const rooms = station.rooms.map((doc, room) => read(doc, room));
    for (const { tanks, cans } of rooms) {
      add(tanks as unknown as Cargo);
      for (const [, ore, owes] of cans) {
        add(ore);
        add(owes, -1);
      }
    }
    for (const one of PEOPLE) {
      player.me = one;
      const held = cargo(inArms())?.crate;
      if (held) add(held.ore);
    }
    const near = Object.fromEntries(Object.entries(sums).map(([kind, n]) => [kind, Math.round(n * 1000) / 1000]));
    expect(near, log.join('\n')).toEqual(all);
    for (const game of GAMES) {
      player.me = PEOPLE[OF_GAME[game]];
      expect(read(station.docs[game], station.at[game]), `${log.join('\n')}\ngame ${game}`).toEqual(rooms[station.at[game]]);
    }
    poured += log.filter((line) => / pours [1-9]/.test(line)).length;
    carried += log.filter((line) => /sets down can/.test(line)).length;
    sent += log.filter((line) => /sends {"units":[1-9]/.test(line)).length;
    // The buttons at a can say no more than there is.
    station.play(0);
    for (const tanks of allTanks()) expect(tanks.out, log.join('\n')).toBeLessThanOrEqual(Math.max(0, tanks.has));
    expect(crates().every(({ id }) => crateOf(id))).toBe(true);
  }
  // (Most of them do something.)
  expect([poured > 8 * SEEDS.length, carried > 3 * SEEDS.length, sent > 3 * SEEDS.length], `${poured}, ${carried}, ${sent}`).toEqual([true, true, true]);
}, LIMIT_MS);
