/** ✋ Two rooms and three players, one in three tabs and one in two, whose games lose touch with
 *  each other now and then. In a random order they pick up chairs and crates, walk from one room
 *  to the other with them and set them down, put ore into the crates and take it out, and are
 *  cut off in the middle of it. Once they have all heard from each other, no unit of ore was
 *  lost or made up, no chair was lost, neither room is bare, and each game reads the same. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { ARMS_UNITS } from './arms';
import { confirmMoves, pickUp, setDown, settleMoves } from './armsHere';
import { CRATE_LIMIT } from './crates';
import { bindCratesDoc, crates } from './cratesDoc';
import { letOpen, mayPutOut, moveOre, newCrate, putOutAgain, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { ORES, eachOre, moreOre, noOre, oreTotal, type OreCount } from './ore';
import { PACK_LIMIT, inArms, movesMade, readPack } from './orePack';

const RUNS = 150;
const LIMIT_MS = 60_000;
const STEPS = 120;
const CHAIRS = 6;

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

let clock = 0;

const PEOPLE = [0, 1, 2].map((i) => ({ key: `key-${i}`, name: `Player ${i}` }));
/** Whose game each of the six is: the last three are other tabs. */
const OF_GAME = [0, 1, 2, 0, 0, 1];
const GAMES = [...OF_GAME.keys()];
const stores = PEOPLE.map(() => new Map<string, string>());

class Station {
  readonly pick: (n: number) => number;
  /** Each room as each game has it. */
  readonly docs: Y.Doc[][];
  readonly log: string[];
  /** Which room each game is in. */
  readonly at = [0, 0, 1, 1, 0, 1];
  game = 0;

  constructor(seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    const ids = [11, 22, 33, 44, 55, 66];
    const order = GAMES.map(() => ids.splice(this.pick(ids.length), 1)[0]);
    this.docs = [0, 1].map(() => order.map((clientID) => Object.assign(new Y.Doc(), { clientID })));
    this.log = [`seed ${seed}, games ${order}`];
    for (const [i, store] of stores.entries()) {
      store.clear();
      store.set('ssf-ore-pack', JSON.stringify({ iron: this.pick(30), ice: this.pick(20), id: `pack${i}` }));
    }
    for (const room of [0, 1]) {
      this.play(0, room);
      // (Every module has a computer on its wall, but for one or the other.)
      if (room === 0) writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 9 }, rot: 0, movable: true });
      for (let i = 0; i < CHAIRS / 2; i++) writeFurnitureItem({ id: `chair-${room}${i}`, kind: 'armchair-left', pos: { x: i, z: room }, rot: 0, movable: true });
      const put = newCrate(() => ({ x: 1, z: 5 }), room);
      if (typeof put !== 'string') letOpen(put.id, 'all');
    }
    this.meetAll();
  }

  /** This game is the one at work from here on, in this room. */
  play(game: number, room = this.at[game]): void {
    [this.game, this.at[game]] = [game, room];
    player.me = PEOPLE[OF_GAME[game]];
    const doc = this.docs[room][game];
    bindFurnitureDoc(doc);
    bindCratesDoc(doc);
    bindModuleBuildDoc(doc, `room-${room}`);
    bindMovesDoc(doc);
  }
  meet(a: number, b: number): void {
    for (const docs of this.docs) {
      for (const [from, to] of [[docs[a], docs[b]], [docs[b], docs[a]]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
  meetAll(): void {
    const next = GAMES.slice(0, -1);
    for (const one of [...next, ...next.reverse()]) this.meet(one, one + 1);
  }
  /** Whatever this does to the room is never heard of by anybody, as the tab closes. */
  async cut(what: () => Promise<unknown>): Promise<void> {
    const docs = this.docs[this.at[this.game]];
    const before = Y.encodeStateAsUpdate(docs[this.game]);
    const { clientID } = docs[this.game];
    await what();
    docs[this.game] = Object.assign(new Y.Doc(), { clientID: clientID + 100 });
    Y.applyUpdate(docs[this.game], before);
    this.play(this.game);
  }
}

/** For each player: what they hold, in the pack and in their arms. */
function held(): { ore: OreCount; chairs: number } {
  const was = player.me;
  const all = PEOPLE.map((one) => {
    player.me = one;
    const arms = inArms();
    return { ore: moreOre(readPack(), arms?.crate?.ore ?? noOre()), chairs: arms?.kind === 'armchair-left' ? 1 : 0 };
  });
  player.me = was;
  return { ore: all.map(({ ore }) => ore).reduce(moreOre), chairs: all.reduce((sum, { chairs }) => sum + chairs, 0) };
}

/** What there is in all, as this game knows it: the ore in packs, arms and crates, less what
 *  crates owe, and the chairs. */
function allThereIs(station: Station, game: number): { ore: OreCount; chairs: number } {
  let { ore, chairs } = held();
  for (const room of [0, 1]) {
    station.play(game, room);
    ore = crates().reduce((sum, crate) => eachOre((kind) => sum[kind] + crate.ore[kind] - crate.owes[kind]), ore);
    chairs += [...readAllFurniture().values()].filter(({ kind }) => kind === 'armchair-left').length;
  }
  return { ore, chairs };
}

async function step(station: Station): Promise<void> {
  const { pick, log } = station;
  station.play(pick(GAMES.length));
  const { game } = station;
  const all = crates();
  const crate = all[pick(all.length)];
  const beside: FindSpot = () => (pick(12) === 0 ? null : { x: pick(9), z: pick(9), rot: pick(4) as 0 | 1 | 2 | 3 });
  const around = { editsRoom: () => pick(9) > 0, inUse: () => pick(12) === 0, left: () => (pick(9) === 0 ? 0 : 60) };
  const orCut = async (what: () => Promise<void>): Promise<void> => {
    if (pick(6) > 0) return what();
    await station.cut(what);
    log.push('…and is cut off');
  };
  if (pick(3) === 0) {
    // What this room has of it by now, whoever keeps it has for good.
    const kept = (): number => movesMade().moves.filter((move) => move.kept).length;
    const before = kept();
    await confirmMoves(async () => true, clock += 6_000);
    if (kept() > before) log.push(`${game} knows that ${station.at[game]} has it`);
  }
  const what = pick(24);
  if (what < 9) {
    await orCut(async () => {
      if (inArms()) {
        const put = await setDown(beside, around);
        log.push(`${game} sets down: ${typeof put === 'string' ? put : `${put.what.id} as ${put.id}`}, in ${station.at[game]}`);
        return;
      }
      const pieces = [...readAllFurniture().keys()];
      const id = pieces[pick(pieces.length)];
      const got = await pickUp(id, around);
      log.push(`${game} picks up ${id}: ${typeof got === 'string' ? got : 'has it'}, in ${station.at[game]}`);
    });
  } else if (what < 12) {
    station.play(game, 1 - station.at[game]);
    log.push(`${game} walks to ${station.at[game]}`);
  } else if (what < 18) {
    if (!crate) return;
    const way = pick(2) === 0 ? 'in' : 'out';
    const { kind } = ORES[pick(2) === 0 ? 4 : 0];
    const most = 1 + pick(12);
    await orCut(async () => {
      const moved = await moveOre(crate.id, way, kind, most, { left: () => 60, back: noOre() });
      log.push(`${game} moves ${moved} ${kind} ${way}, crate ${crate.id}`);
    });
  } else if (what === 18) {
    const put = newCrate(beside, log.length);
    if (typeof put !== 'string') letOpen(put.id, 'all');
    log.push(`${game} puts ${typeof put === 'string' ? put : put.id} down`);
  } else if (what === 19) {
    if (crate?.stands) deleteFurnitureItem(crate.id);
    else if (crate && mayPutOut(crate, true)) putOutAgain(crate.id, beside);
    log.push(`${game} puts ${crate?.id} away, or out again`);
  } else if (what === 20) {
    // Edit mode moves something.
    const [id, piece] = [...readAllFurniture()][pick(readAllFurniture().size)];
    writeFurnitureItem({ id, kind: piece.kind, pos: { x: pick(9), z: pick(9) }, rot: piece.rot, movable: true });
    log.push(`${game} moves ${id} about`);
  } else {
    const other = pick(GAMES.length + 2);
    const all = other >= GAMES.length;
    if (all) station.meetAll();
    else if (other !== game) station.meet(game, other);
    log.push(all ? 'all meet' : `${game} meets ${other}`);
  }
}

/** Each game visits both rooms, and they all hear of it. */
function settleAll(station: Station): void {
  station.meetAll();
  for (const game of GAMES) for (const room of [0, 1]) { station.play(game, room); settleMoves(); }
  station.meetAll();
}
/** Both rooms as a game has them. */
const read = (station: Station, game: number) => [0, 1].map((room) => {
  station.play(game, room);
  return { crates: crates(), furniture: new Map([...readAllFurniture()].sort(([a], [b]) => (a < b ? -1 : 1))) };
});

describe('✋ two rooms, and players who carry things about and lose touch now and then', () => {
  beforeEach(() => {
    setRoomStateArrivedCheck(() => true);
    vi.stubGlobal('navigator', {});
    const store = (): Map<string, string> => stores[PEOPLE.indexOf(player.me)];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store().get(k) ?? null, setItem: (k: string, v: string) => { store().set(k, v); } });
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('no ore is lost or made up, no chair is lost, no room is bare, and each game reads the same once all have met', async () => {
    const seen = { lifted: 0, over: 0, twice: 0, owed: 0, kept: 0 };
    for (let seed = 1; seed <= RUNS; seed++) {
      const station = new Station(seed);
      const start = allThereIs(station, 0);
      expect(start.chairs).toBe(CHAIRS);
      station.at.splice(0, GAMES.length, 0, 0, 1, 1, 0, 1);
      for (let i = 0; i < STEPS; i++) await step(station);
      settleAll(station);
      const story = station.log.join('\n');
      const end = allThereIs(station, 0);
      expect(end.ore, story).toEqual(start.ore);
      expect(end.chairs, story).toBeGreaterThanOrEqual(CHAIRS);
      const first = read(station, 0);
      for (const game of GAMES) expect(read(station, game), story).toEqual(first);
      for (const { furniture } of first) expect(furniture.size, story).toBeGreaterThan(0);
      for (const one of PEOPLE) {
        player.me = one;
        expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
        expect(oreTotal(inArms()?.crate?.ore ?? noOre()), story).toBeLessThanOrEqual(ARMS_UNITS);
      }
      seen.lifted += station.log.filter((line) => line.includes('has it')).length;
      seen.over += station.log.filter((line) => / sets down: \S+ as /.test(line)).length;
      seen.kept += station.log.filter((line) => line.includes('knows that')).length;
      if (end.chairs > CHAIRS) seen.twice++;
      if (first.some((room) => room.crates.some(({ owes }) => oreTotal(owes) > 0))) seen.owed++;
    }
    // (The runs come to what they are for.)
    expect(seen.lifted).toBeGreaterThan(RUNS * 5);
    expect(seen.over).toBeGreaterThan(RUNS * 5);
    expect(seen.kept).toBeGreaterThan(RUNS * 5);
    expect([seen.twice, seen.owed].every((n) => n > 0)).toBe(true);
  }, LIMIT_MS);

  it('nothing at all is doubled among players who hear of each other at once', async () => {
    for (let seed = 1000; seed < 1000 + RUNS / 15; seed++) {
      const station = new Station(seed);
      const start = allThereIs(station, 0);
      for (let i = 0; i < STEPS; i++) {
        await step(station);
        station.meetAll();
        // (Who was cut off comes back before anybody does anything else.)
        settleAll(station);
      }
      const story = station.log.join('\n');
      expect(allThereIs(station, 0), story).toEqual(start);
      for (const room of read(station, 0)) for (const { ore, owes } of room.crates) {
        expect(oreTotal(owes), story).toBe(0);
        expect(oreTotal(ore), story).toBeLessThanOrEqual(CRATE_LIMIT);
      }
    }
  }, LIMIT_MS);
});
