/** 📦 Crates in one room with three players, one of them in two tabs, whose games lose touch
 *  with each other now and then. In a random order they put crates down and away, put ore in
 *  and take it out, and are cut off in the middle of it. Once they have all heard from each
 *  other, no unit was lost, none came from nowhere, and each game reads the same. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { CRATE_LIMIT, MAX_CRATES } from './crates';
import { bindCratesDoc, crates } from './cratesDoc';
import { letOpen, mayPutOut, moveOre, newCrate, putOutAgain, settleCrates, takeAway, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { ORES, eachOre, lessOre, moreOre, noOre, oreOf, oreTotal, type OreCount } from './ore';
import { PACK_LIMIT, readPack } from './orePack';

const RUNS = 150;
const LIMIT_MS = 30_000;
const STEPS = 60;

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
/** Whose game each of the four is: the last is another tab of the first's. */
const OF_GAME = [0, 1, 2, 0];
const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const stores = PEOPLE.map(() => new Map<string, string>());

class Room {
  readonly pick: (n: number) => number;
  readonly docs: Y.Doc[];
  readonly log: string[];
  /** What each game's player put into the crate they are at since they came to it. */
  readonly backs = OF_GAME.map(() => new Map<string, OreCount>());
  game = 0;

  constructor(seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    const ids = [11, 22, 33, 44];
    this.docs = [4, 3, 2, 1].map((left) => Object.assign(new Y.Doc(), { clientID: ids.splice(this.pick(left), 1)[0] }));
    this.log = [`seed ${seed}, games ${this.docs.map((doc) => doc.clientID)}`];
    for (const [i, store] of stores.entries()) {
      store.clear();
      store.set('ssf-ore-pack', JSON.stringify({ iron: this.pick(30), ice: this.pick(20), id: `pack${i}` }));
    }
    this.play(0);
    writeFurnitureItem(sofa);
    // One that is open to all from the start, as most are here.
    const put = newCrate(() => ({ x: 1, z: 1 }), 0);
    if (typeof put !== 'string') letOpen(put.id, 'all');
    this.meetAll();
  }

  /** This game is the one at work from here on. */
  play(game: number): void {
    this.game = game;
    player.me = PEOPLE[OF_GAME[game]];
    bindFurnitureDoc(this.docs[game]);
    bindCratesDoc(this.docs[game]);
  }
  meet(a: number, b: number): void {
    Y.applyUpdate(this.docs[b], Y.encodeStateAsUpdate(this.docs[a]));
    Y.applyUpdate(this.docs[a], Y.encodeStateAsUpdate(this.docs[b]));
  }
  meetAll(): void {
    for (const one of [0, 1, 2, 1, 0]) this.meet(one, one + 1);
  }
  /** Whatever this does to the room is never heard of by anybody, as the tab closes. */
  async cut(what: () => Promise<unknown>): Promise<void> {
    const before = Y.encodeStateAsUpdate(this.docs[this.game]);
    const { clientID } = this.docs[this.game];
    await what();
    this.docs[this.game] = Object.assign(new Y.Doc(), { clientID: clientID + 100 });
    Y.applyUpdate(this.docs[this.game], before);
    this.play(this.game);
  }
}

/** What every pack holds, and is in every crate, less what those owe. */
function allThereIs(): OreCount {
  const was = player.me;
  const packs = PEOPLE.map((one) => { player.me = one; return readPack(); }).reduce(moreOre);
  player.me = was;
  return crates().reduce((sum, { ore, owes }) => eachOre((kind) => sum[kind] + ore[kind] - owes[kind]), packs);
}

async function step(room: Room): Promise<void> {
  const { pick, log } = room;
  room.play(pick(4));
  const { game } = room;
  const all = crates();
  const crate = all[pick(all.length)];
  const beside = () => ({ x: pick(9), z: pick(9) });
  const what = pick(20);
  if (what < 1) {
    const put = newCrate(beside, log.length);
    if (typeof put !== 'string' && pick(3) > 0) letOpen(put.id, 'all');
    log.push(`${game} puts ${typeof put === 'string' ? put : put.id} down`);
  } else if (what < 13) {
    const way = pick(2) === 0 ? 'in' : 'out';
    const { kind } = ORES[pick(2) === 0 ? 4 : 0];
    const most = pick(3) === 0 ? Infinity : 1 + pick(12);
    const at: AtCrate = { left: () => 60, back: room.backs[game].get(crate.id) ?? noOre() };
    const move = async (): Promise<void> => {
      const moved = await moveOre(crate.id, way, kind, most, at);
      log.push(`${game} moves ${moved} ${kind} ${way} of ${most}, crate ${crate.id}`);
      if (typeof moved !== 'number') throw new Error(moved);
      room.backs[game].set(crate.id, (way === 'in' ? moreOre : lessOre)(at.back, oreOf({ [kind]: moved })));
    };
    if (pick(6) === 0) {
      await room.cut(move);
      log.push('…and is cut off');
    } else await move();
  } else if (what < 15) {
    const who = (['all', 'all', 'nobody', ...PEOPLE] as const)[pick(6)];
    letOpen(crate.id, who);
    log.push(`${game} lets ${typeof who === 'string' ? who : who.key} open ${crate.id}`);
  } else if (what === 15) {
    takeAway(crate.id, pick(2) === 0);
    log.push(`${game} takes ${crate.id} away`);
  } else if (what === 16) {
    if (pick(2) === 0) deleteFurnitureItem(crate.id);
    else replaceAllFurniture([sofa]);
    log.push(`${game} puts ${crate.id} away, or all of them`);
  } else if (what === 17) {
    if (mayPutOut(crate, pick(2) === 0)) putOutAgain(crate.id, beside);
    log.push(`${game} puts ${crate.id} out again`);
  } else {
    const other = pick(6);
    if (other > 3) room.meetAll();
    else if (other !== game) room.meet(game, other);
    log.push(other > 3 ? 'all meet' : `${game} meets ${other}`);
  }
}

describe('📦 crates in a room of players who lose touch now and then', () => {
  beforeEach(() => {
    setRoomStateArrivedCheck(() => true);
    vi.stubGlobal('navigator', {});
    const store = (): Map<string, string> => stores[PEOPLE.indexOf(player.me)];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store().get(k) ?? null, setItem: (k: string, v: string) => { store().set(k, v); } });
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('no unit is lost or made up, and each game reads the same once all have met', async () => {
    let [moved, owed, over] = [0, 0, 0];
    for (let seed = 1; seed <= RUNS; seed++) {
      const room = new Room(seed);
      const start = allThereIs();
      for (let i = 0; i < STEPS; i++) await step(room);
      room.meetAll();
      for (const game of [0, 1, 2, 3]) {
        room.play(game);
        settleCrates();
      }
      room.meetAll();
      room.play(0);
      const [first, story] = [crates(), room.log.join('\n')];
      expect(allThereIs(), story).toEqual(start);
      for (const game of [1, 2, 3]) {
        room.play(game);
        expect(crates(), story).toEqual(first);
      }
      for (const { ore, owes } of first) {
        expect(Math.min(...Object.values(ore), ...Object.values(owes)), story).toBeGreaterThanOrEqual(0);
        if (oreTotal(owes) > 0) owed++;
        if (oreTotal(ore) > CRATE_LIMIT) over++;
      }
      expect(first.filter(({ stands }) => stands).length).toBeLessThanOrEqual(MAX_CRATES + 4);
      for (const one of PEOPLE) {
        player.me = one;
        expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
      }
      moved += room.log.filter((line) => / moves [1-9]/.test(line)).length;
    }
    // (The runs come to what they are for: ore did move, some of it was taken twice, and
    // some crates have more in them than they hold, after two filled them at once.)
    expect(moved).toBeGreaterThan(RUNS * 5);
    expect([owed, over].every((n) => n > 0)).toBe(true);
  }, LIMIT_MS);
});
