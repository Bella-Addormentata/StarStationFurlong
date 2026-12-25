/** 📦 Crates in one room with three players, one of them in two tabs, whose games lose touch
 *  with each other now and then. In a random order they put crates down and away, put ore and
 *  the room's building materials in and take them out, 🎁 give each other something and take
 *  that, and are cut off in the middle of it. Once they have all heard from each other, no unit
 *  was lost, none came from nowhere, each game reads the same, and what was given stands there
 *  until somebody has it. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { CARGO, unitsOf, type Cargo } from './cargo';
import { CRATE_LIMIT, MAX_CRATES, isSack } from './crates';
import { bindCratesDoc, crates } from './cratesDoc';
import { letOpen, mayPutOut, moveCargo, newCrate, putOutAgain, settleCrates, takeAway, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { eachKind, noMaterials, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, cratedParts, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { lengthSteps } from './moduleSize';
import { moreOre, noOre, oreTotal } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { give, sackFor, takeOut, tendSacks } from './sacksHere';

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
  /** The building materials that it has at first. */
  readonly given: Materials;
  /** What each game's player put into the crate they are at since they came to it. */
  readonly backs = OF_GAME.map(() => new Map<string, Cargo>());
  /** 🎁 The sacks that may be away with something in them: somebody put them away, or the room
   *  never heard of a gift as whoever gave it was cut off, or it was to make up for something,
   *  or two tabs of one player had put the same one out, each without the other. */
  readonly away = new Set<string>();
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
    this.given = { ...noMaterials(), beam: this.pick(60), copper: this.pick(20) };
    addMaterials(this.given);
    // (Some of it is for making the room longer, in every other run.)
    const [dims, to] = [{ cols: 2, rows: 2 }, { cols: 2, rows: 3 }];
    if (seed % 2 === 0) startModuleBuild({ kind: 'longer', roomId: 'room', name: 'Hub', dims, to, end: 'y+', steps: lengthSteps(dims, to) });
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
    bindModuleBuildDoc(this.docs[game], 'room');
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

/** The building materials that the room has of its own, going by what went into crates and
 *  came out again: less than none where two took the same ones while out of touch. */
const pile = (room: Room): Materials => stores.map((_, i) => cratedParts(`pack${i}`)).reduce((sum, { used, back }) => eachKind((kind) => sum[kind] - used[kind] + back[kind]), room.given);

/** What there is of each kind: in the packs, in the crates, less what those owe, and of the
 *  room's own. */
function allThereIs(room: Room): number[] {
  const was = player.me;
  const packs = PEOPLE.map((one) => { player.me = one; return readPack(); }).reduce(moreOre);
  player.me = was;
  const [own, all] = [pile(room), crates()];
  return CARGO.map(({ kind, part }) => all.reduce((sum, { ore, owes }) => sum + unitsOf(ore, kind) - unitsOf(owes, kind), unitsOf(packs, kind) + (part ? own[part] : 0)));
}

async function step(room: Room): Promise<void> {
  const { pick, log } = room;
  room.play(pick(4));
  const { game } = room;
  const [all, sacks] = [false, true].map((sack) => crates().filter(({ id }) => isSack(id) === sack));
  const crate = all[pick(all.length)];
  const beside = () => ({ x: pick(9), z: pick(9) });
  /** Do this, or be cut off in the middle of it. */
  const orCut = async (what: () => Promise<void>): Promise<boolean> => {
    const off = pick(6) === 0;
    await (off ? room.cut(what) : what());
    if (off) log.push('…and is cut off');
    return off;
  };
  const what = pick(26);
  if (what >= 24) {
    const friends = tendSacks();
    log.push(`${game} looks after the sacks, and hears that ${friends.map(({ name }) => name)} took theirs`);
  } else if (what >= 22 && sacks.length > 0) {
    const { id } = sacks[pick(sacks.length)];
    await orCut(async () => {
      const out = await takeOut(id);
      if (typeof out === 'string') throw new Error(out);
      log.push(`${game} takes ${oreTotal(out.took)} out of ${id}`);
    });
  } else if (what >= 20) {
    const friend = PEOPLE.filter(({ key }) => key !== player.me.key)[pick(2)];
    const owed = oreTotal(sackFor(friend.key)?.owes ?? noOre()) > 0;
    let id = '';
    const cut = await orCut(async () => {
      const given = await give(friend, (['iron', 'ice'] as const)[pick(2)], 1 + pick(9), () => 60, beside, log.length);
      if (typeof given !== 'number') throw new Error(given);
      id = sackFor(friend.key)?.id ?? '';
      log.push(`${game} gives ${given} to ${friend.key} in ${id}`);
    });
    if (cut || owed || OF_GAME[game] === 0) room.away.add(id);
  } else if (what < 1) {
    const put = newCrate(beside, log.length);
    if (typeof put !== 'string' && pick(3) > 0) letOpen(put.id, 'all');
    log.push(`${game} puts ${typeof put === 'string' ? put : put.id} down`);
  } else if (what < 13) {
    const way = pick(2) === 0 ? 'in' : 'out';
    const kind = (['iron', 'ice', 'beam', 'pipe'] as const)[pick(4)];
    const most = pick(3) === 0 ? Infinity : 1 + pick(12);
    // (One of them is a guest, who has no say about the room.)
    const at: AtCrate = { left: () => 60, editsRoom: () => OF_GAME[game] !== 2, back: room.backs[game].get(crate.id) ?? noOre() };
    const move = async (): Promise<void> => {
      const moved = await moveCargo(crate.id, way, kind, most, at);
      log.push(`${game} moves ${moved} ${kind} ${way} of ${most}, crate ${crate.id}`);
      if (typeof moved !== 'number') throw new Error(moved);
      room.backs[game].set(crate.id, at.back);
    };
    await orCut(move);
  } else if (what < 15) {
    const who = (['all', 'all', 'nobody', ...PEOPLE] as const)[pick(6)];
    letOpen(crate.id, who);
    log.push(`${game} lets ${typeof who === 'string' ? who : who.key} open ${crate.id}`);
  } else if (what === 15) {
    takeAway(crate.id, pick(2) === 0);
    log.push(`${game} takes ${crate.id} away`);
  } else if (what === 16) {
    const put = [crate, ...sacks][pick(1 + sacks.length)].id;
    if (pick(2) === 0) deleteFurnitureItem(put);
    else replaceAllFurniture([sofa]);
    for (const { id } of sacks) room.away.add(id);
    log.push(`${game} puts ${put} away, or all of them`);
  } else if (what === 17) {
    const put = [crate, ...sacks][pick(1 + sacks.length)];
    if (mayPutOut(put, pick(2) === 0)) putOutAgain(put.id, beside);
    log.push(`${game} puts ${put.id} out again`);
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
    let [moved, owed, over, short, given, waits] = [0, 0, 0, 0, 0, 0];
    for (let seed = 1; seed <= RUNS; seed++) {
      const room = new Room(seed);
      const start = allThereIs(room);
      for (let i = 0; i < STEPS; i++) await step(room);
      room.meetAll();
      for (const look of [settleCrates, tendSacks]) {
        for (const game of [0, 1, 2, 3]) {
          room.play(game);
          look();
        }
        room.meetAll();
      }
      room.play(0);
      const [first, builds, story] = [crates(), readRoomBuilds(), room.log.join('\n')];
      expect(allThereIs(room), story).toEqual(start);
      for (const game of [1, 2, 3]) {
        room.play(game);
        expect(crates(), story).toEqual(first);
        expect(readRoomBuilds(), story).toEqual(builds);
      }
      const own = pile(room);
      expect(builds.stock, story).toEqual(eachKind((kind) => Math.max(0, own[kind])));
      if (Object.values(own).some((n) => n < 0)) short++;
      for (const { id, ore, owes, stands } of first) {
        expect(Math.min(...Object.values(ore), ...Object.values(owes)), story).toBeGreaterThanOrEqual(0);
        if (isSack(id) && oreTotal(ore) === 0) expect(stands, `${id}\n${story}`).toBe(false);
        if (isSack(id) && oreTotal(ore) > 0 && !room.away.has(id)) {
          expect(stands, `${id}\n${story}`).toBe(true);
          waits++;
        }
        if (oreTotal(owes) > 0) owed++;
        if (oreTotal(ore) > CRATE_LIMIT) over++;
      }
      expect(first.filter(({ id, stands }) => stands && !isSack(id)).length).toBeLessThanOrEqual(MAX_CRATES + 4);
      // (One sack at most for each two of them.)
      expect(new Set(first.filter(({ id }) => isSack(id)).map(({ label: { by, opens } }) => `${by.key} ${opens === 'all' ? '' : opens[0].key}`)).size).toBeLessThanOrEqual(6);
      for (const one of PEOPLE) {
        player.me = one;
        expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
      }
      moved += room.log.filter((line) => / moves [1-9]/.test(line)).length;
      given += room.log.filter((line) => / takes [1-9]\d* out/.test(line)).length;
    }
    // (The runs come to what they are for: things did move, some of them were taken twice, out
    // of a crate or the room's own, and some crates have more in them than they hold, after two
    // filled them at once.)
    expect(moved).toBeGreaterThan(RUNS * 5);
    expect(given).toBeGreaterThan(RUNS);
    expect([owed, over, short, waits].every((n) => n > 0), `${[moved, owed, over, short, given, waits]}`).toBe(true);
  }, LIMIT_MS);
});
