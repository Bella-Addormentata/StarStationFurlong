/** 🤝 Three players in one room who swap ore and ice with each other, one of them at two computers
 *  or in two tabs, whose games lose touch with each other now and then. In a random order they lay
 *  out mats, put something down and take it back, say OK and take that back, and are cut off in
 *  the middle of it. A swap is only ever made of what both said OK to. And once they have all heard
 *  from each other, each has all that they had, less what they gave in those swaps, and all that
 *  they got. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' }, browser: 0 }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { bindCratesDoc, countBy, crates } from './cratesDoc';
import { settleCrates } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { oreTotal, type OreCount } from './ore';
import { PACK_LIMIT, packRoom, readPack } from './orePack';
import { canSwap, otherSide, sameSides, swapIds, type Side, type Sides } from './swaps';
import { bindSwapsDoc, dealAt } from './swapsDoc';
import { layOut, movePart, sayOk, swapWith, swaps, takeOkBack, takeWaiting, tendSwaps, type SwapNews } from './swapsHere';

const RUNS = 150;
const LIMIT_MS = 30_000;
const STEPS = 90;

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
const GAMES = [0, 1, 2, 3] as const;
const KINDS = ['iron', 'ice'] as const;
const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const stores = GAMES.map(() => new Map<string, string>());
/** The two of each mat, `a` first. */
const PAIRS = [[0, 1], [0, 2], [1, 2]] as const;
const matOfPair = (pair: readonly [number, number]) => swapIds('room', PEOPLE[pair[0]].key, PEOPLE[pair[1]].key);

type Both = [iron: number, ice: number];
const both = ({ iron, ice }: OreCount): Both => [iron, ice];
const plus = ([a, b]: Both, [c, d]: Both, times = 1): Both => [a + times * c, b + times * d];

class Room {
  readonly pick: (n: number) => number;
  readonly docs: Y.Doc[];
  readonly log: string[];
  /** The two that most of it is between. */
  readonly pair: readonly [number, number];
  /** Whose game each is, and in which browser: the last is somebody's other computer, or another
   *  tab of theirs, or nobody's. */
  readonly who: readonly number[];
  readonly browser: readonly number[];
  readonly games: readonly number[];
  /** What everybody had at first. */
  readonly start: Both[];
  /** Which sides somebody said OK to at a mat, in which round, and out of which browser. */
  readonly said: Array<{ mat: string; side: Side; n: number; to: Sides; browser: number }> = [];
  /** What the one who decides says OK to by now, by mat and browser: nothing, once they took that
   *  back, or changed something. */
  readonly stands = new Map<string, Sides>();
  game = 0;

  constructor(readonly seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    this.pair = PAIRS[this.pick(3)];
    const more = this.pair[this.pick(2)];
    this.games = seed % 3 === 0 ? [0, 1, 2] : GAMES;
    this.who = [0, 1, 2, more];
    this.browser = [0, 1, 2, seed % 3 === 1 ? 3 : more];
    const ids = [11, 22, 33, 44];
    this.docs = [4, 3, 2, 1].map((left) => Object.assign(new Y.Doc(), { clientID: ids.splice(this.pick(left), 1)[0] }));
    this.log = [`seed ${seed}, games ${this.docs.map((doc) => doc.clientID)} of ${this.who} in ${this.browser}`];
    for (const [i, store] of stores.entries()) {
      store.clear();
      store.set('ssf-ore-pack', JSON.stringify({ iron: this.pick(26), ice: this.pick(25), id: `pack${i}` }));
    }
    this.play(0);
    this.start = PEOPLE.map((_, i) => this.packs(i));
    writeFurnitureItem(sofa);
    this.meetAll();
  }

  /** All that a player has in their packs. */
  packs(i: number): Both {
    let sum: Both = [0, 0];
    for (const browser of new Set(this.games.filter((game) => this.who[game] === i).map((game) => this.browser[game]))) {
      player.browser = browser;
      sum = plus(sum, both(readPack()));
    }
    player.browser = this.browser[this.game];
    return sum;
  }
  /** This game is the one at work from here on. */
  play(game: number): void {
    this.game = game;
    player.me = PEOPLE[this.who[game]];
    player.browser = this.browser[game];
    bindFurnitureDoc(this.docs[game]);
    bindModuleBuildDoc(this.docs[game], 'room');
    bindCratesDoc(this.docs[game]);
    bindSwapsDoc(this.docs[game]);
  }
  meet(a: number, b: number): void {
    Y.applyUpdate(this.docs[b], Y.encodeStateAsUpdate(this.docs[a]));
    Y.applyUpdate(this.docs[a], Y.encodeStateAsUpdate(this.docs[b]));
  }
  meetAll(): void {
    // (Once along the row of them, and back.)
    const there = this.games.slice(1);
    for (const one of [...there, ...[...there].reverse()]) this.meet(one - 1, one);
  }
  /** Do this, or be cut off in the middle of it: whatever it does to the room is never heard of by
   *  anybody. */
  async orCut(what: () => Promise<unknown>): Promise<boolean> {
    const before = Y.encodeStateAsUpdate(this.docs[this.game]);
    const off = this.pick(7) === 0;
    await what();
    if (!off) return false;
    this.log.push('…and is cut off');
    this.docs[this.game] = Object.assign(new Y.Doc(), { clientID: this.docs[this.game].clientID + 100 });
    Y.applyUpdate(this.docs[this.game], before);
    this.play(this.game);
    return true;
  }
}

const show = ({ a, b }: Sides): string => `${both(a)} for ${both(b)}`;

async function step(room: Room): Promise<void> {
  const { pick, log, pair: two } = room;
  const mostly = pick(4) > 0;
  const games = room.games.filter((one) => !mostly || two.includes(room.who[one]));
  room.play(games[pick(games.length)]);
  const { game } = room;
  const other = PEOPLE[mostly ? two[0] + two[1] - room.who[game] : (room.who[game] + 1 + pick(2)) % 3];
  const { mat, side, deal, lie, ok: says, bound } = swapWith(other);
  const at = `${mat} ${room.browser[game]}`;
  const [kind, most] = [KINDS[pick(2)], pick(4) === 0 ? Infinity : 1 + pick(8)];
  const told = (what: string): void => { log.push(`${game} (${other.key}) ${what}`); };
  // (Every other time they do what leads to a swap.)
  const next = oreTotal(lie[side]) === 0 ? 3 : canSwap(lie) && !says[side] && !bound ? 10 : pick(2) === 0 ? 21 : 33;
  const what = pick(2) === 0 ? next : pick(34);
  if (what === 0) {
    if (pick(3) === 0) replaceAllFurniture([sofa]);
    else deleteFurnitureItem(mat);
    told('has the mat go');
  } else if (what < 3) {
    told(`lays out: ${JSON.stringify(layOut(other, () => ({ x: 1, z: 1 }), log.length))}`);
  } else if (what < 10) {
    const way = what < 8 ? 'in' : 'out';
    if (way === 'in' && !readAllFurniture().has(mat)) layOut(other, () => ({ x: 1, z: 1 }), log.length);
    let moved: number | string = 0;
    await room.orCut(async () => {
      moved = await movePart(other, way, kind, most, () => 60);
      told(`moves ${moved} ${kind} ${way}`);
    });
    if (typeof moved !== 'number') throw new Error(moved);
    if (moved > 0) room.stands.delete(at);
  } else if (what < 18) {
    const saw = { lie, deal };
    let ok: boolean | string = false;
    const off = await room.orCut(async () => {
      ok = await sayOk(other, saw);
      told(`says OK in round ${saw.deal.n} to ${show(saw.lie)}: ${ok}`);
    });
    if (typeof ok !== 'boolean') throw new Error(ok);
    if (ok && !off) {
      room.said.push({ mat, side, n: deal.n, to: saw.lie, browser: room.browser[game] });
      if (side === 'a') room.stands.set(at, saw.lie);
    }
  } else if (what === 18) {
    const off = await room.orCut(async () => {
      await takeOkBack(other);
      told('takes their OK back');
    });
    if (!off) room.stands.delete(at);
  } else if (what < 21) {
    await room.orCut(async () => {
      const out = await takeWaiting(other);
      if (typeof out === 'string') throw new Error(out);
      told(`takes ${both(out.took)}, and ${both(out.rest)} are left`);
    });
  } else if (what < 28) {
    // (Who is out of touch may think anything of who is where.)
    const [here, near] = [pick(4) > 0, pick(2) > 0];
    let news: SwapNews[] = [];
    await room.orCut(async () => {
      // (What their pack knows of is no news.)
      settleCrates();
      const before = PAIRS.map((pair) => dealAt(matOfPair(pair).mat).made.size);
      news = await tendSwaps({ isHere: () => here, isAt: () => near });
      told(`looks after the swaps, and hears of ${news.map((one) => `${one.is} ${one.other.key}`)}`);
      // Whoever makes one still says OK to that, at this very computer.
      for (const [i, pair] of PAIRS.entries()) {
        const [ids, own] = [matOfPair(pair), room.who[game]];
        const { made } = dealAt(ids.mat);
        if (made.size === before[i]) continue;
        const [n, sides] = [...made].at(-1)!;
        log.push(`…so round ${n} of ${ids.mat} is ${show(sides)}`);
        const story = log.join('\n');
        expect([here, pair[0]], story).toEqual([true, own]);
        const now = room.stands.get(`${ids.mat} ${room.browser[game]}`);
        // (Another tab may have taken it back that this one has not heard of.)
        if (room.seed % 3 !== 2) expect(now && sameSides(now, sides), story).toBe(true);
      }
    });
    if (news.some(({ is }) => is === 'done')) room.log.push('…that is, swapped');
  } else {
    const [met, all] = [room.games[pick(room.games.length)], pick(2) > 0];
    if (all) room.meetAll();
    else if (met !== game) room.meet(game, met);
    log.push(all ? 'all meet' : `${game} meets ${met}`);
  }
}

describe('🤝 swaps in a room of players who lose touch now and then', () => {
  beforeEach(() => {
    setRoomStateArrivedCheck(() => true);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('localStorage', { getItem: (k: string) => stores[player.browser].get(k) ?? null, setItem: (k: string, v: string) => { stores[player.browser].set(k, v); } });
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('each has what they had, less what they gave, and what they got for it, and nothing was swapped that both had not said OK to', async () => {
    let [made, again, owed, waits] = [0, 0, 0, 0];
    for (let seed = 1; seed <= RUNS; seed++) {
      const room = new Room(seed);
      for (let i = 0; i < STEPS; i++) await step(room);
      const alone = seed % 3 !== 1;
      const allDo = async (what: () => unknown): Promise<void> => {
        for (const game of room.games) {
          room.play(game);
          await what();
          room.meetAll();
        }
      };
      room.meetAll();
      await allDo(settleCrates);
      // Everybody is here again, and does what there is still to do.
      for (let i = 0; i < 3; i++) await allDo(() => tendSwaps({ isHere: () => true, isAt: () => true }));
      await allDo(async () => { for (const other of PEOPLE) if (other !== player.me) await takeWaiting(other); });
      room.play(0);
      const [first, story] = [crates(), room.log.join('\n')];
      const deals = PAIRS.map((pair) => dealAt(matOfPair(pair).mat));
      for (const game of room.games) {
        room.play(game);
        expect(crates(), story).toEqual(first);
        expect(PAIRS.map((pair) => dealAt(matOfPair(pair).mat)), story).toEqual(deals);
        expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
        for (const swap of swaps()) {
          const [own, others] = [swap.side, otherSide(swap.side)];
          // Nobody is kept from their side by an OK that nothing can come of any more.
          if (swap.bound) expect([swap.ok[own], swap.ok[others]], story).toEqual([true, false]);
          if (packRoom() > 0) expect(oreTotal(swap.waits[others]), story).toBe(0);
          else if (oreTotal(swap.waits[others]) > 0) waits++;
          const had = oreTotal(swap.owes.put) + oreTotal(swap.owes.get);
          if (had > 0) owed++;
          // (Who only plays in one browser never has anything twice, but where they left the one who
          // decides alone with their OK.)
          if (alone && swap.side === 'a') expect(had, story).toBe(0);
          if (alone) expect(oreTotal(swap.owes.get), story).toBe(0);
        }
      }
      // What is on the mats of each, and what they swapped, going by all that they ever did there.
      const [has, came] = [PEOPLE.map((_, i) => room.packs(i)), room.start.map((one) => [...one] as Both)];
      for (const [i, pair] of PAIRS.entries()) {
        const { a, b } = matOfPair(pair);
        const count = (id: string, of: number) => countBy(id, (key) => key === PEOPLE[of].key);
        for (const [side, own, other, from] of [['a', pair[0], pair[1], a], ['b', pair[1], pair[0], b]] as const) {
          const [put, took, gave] = [count(from, own), count(from, other), both(deals[i].gave[side])];
          has[own] = plus(plus(plus(has[own], both(put.in)), both(put.out), -1), gave, -1);
          has[other] = plus(plus(has[other], gave), both(took.out), -1);
          expect(oreTotal(took.in), story).toBe(0);
          came[own] = plus(came[own], gave, -1);
          came[other] = plus(came[other], gave);
        }
        for (const [n, sides] of deals[i].made) {
          made++;
          const mat = matOfPair(pair).mat;
          const okTo = (side: Side, at: (round: number) => boolean) => room.said.some((one) => one.mat === mat && one.side === side && at(one.n) && sameSides(one.to, sides));
          // (The OK of the one who decides goes over into the next round, if only the other's is off.)
          expect([okTo('a', (round) => round <= n), okTo('b', (round) => round === n), oreTotal(sides.a) > 0, oreTotal(sides.b) > 0], `${mat} ${n}\n${story}`).toEqual([true, true, true, true]);
        }
        if (deals[i].made.size > 1) again++;
      }
      expect(has, story).toEqual(came);
    }
    // (And all of that did happen.)
    expect([made > RUNS / 2, again > RUNS / 15, owed > 0, waits > 0], `${[made, again, owed, waits]}`).toEqual([true, true, true, true]);
  }, LIMIT_MS);
});
