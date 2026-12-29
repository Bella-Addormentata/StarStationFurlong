/** 🤝 Three players in one room who swap ore and ice with each other, one of them at two computers
 *  or in two tabs, whose games lose touch with each other now and then. In a random order they lay
 *  out mats, put something down and take it back, say OK and take that back, and are cut off in
 *  the middle of it, and now and then their room loses all that it knew. A swap is only ever made
 *  of what both said OK to, with nothing put there since, and once for each OK. And once they have all
 *  heard from each other, each has all that they had, less what they gave in those swaps, and all
 *  that they got. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' }, browser: 0 }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { bindCratesDoc, countBy, crates } from './cratesDoc';
import { settleCrates } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { oreTotal, type OreCount } from './ore';
import { PACK_LIMIT, cratedAll, packRoom, readPack } from './orePack';
import { canSwap, otherSide, sameSides, swapIds, type Side, type Sides } from './swaps';
import { bindSwapsDoc, dealAt } from './swapsDoc';
import { layOut, movePart, sayOk, swapWith, swaps, takeOkBack, takeWaiting, tendSwaps, type Around, type SwapNews } from './swapsHere';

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
const PAIRS: ReadonlyArray<readonly [number, number]> = [[0, 1], [0, 2], [1, 2]];
const matOfPair = (pair: readonly [number, number]) => swapIds('room', PEOPLE[pair[0]].key, PEOPLE[pair[1]].key);

type Both = [iron: number, ice: number];
const both = ({ iron, ice }: OreCount): Both => [iron, ice];
const plus = ([a, b]: Both, [c, d]: Both, times = 1): Both => [a + times * c, b + times * d];
const sum = (all: readonly Both[]): Both => all.reduce((so, one) => plus(so, one), [0, 0]);
/** All that the two of a mat ever put on their sides of it, as this game has it. (Not what they took
 *  back: somebody may have taken the same back at another computer, and what lies there is no
 *  other for that.) */
function putAt(pair: readonly [number, number]): number {
  const { a, b } = matOfPair(pair);
  const by = (id: string, of: number): number => oreTotal(countBy(id, (key) => key === PEOPLE[of].key).in);
  return by(a, pair[0]) + by(b, pair[1]);
}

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
  /** Which sides somebody said OK to at a mat, in which round, and how much was ever put there
   *  by then. `used`: something was swapped by that. */
  readonly said: Array<{ mat: string; side: Side; n: number; to: Sides; put: number; used?: boolean }> = [];
  /** All that was ever swapped, and at how many mats that was forgotten since by the room. */
  readonly made: Array<Sides & { mat: string }> = [];
  lost = 0;
  /** What the one who decides says OK to by now, by mat and browser: nothing, once they took that
   *  back, or changed something. */
  readonly stands = new Map<string, { to: Sides; put: number }>();
  /** Does the room lose all that it knew now and then? */
  readonly loses: boolean;
  game = 0;

  constructor(readonly seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    this.pair = PAIRS[this.pick(3)];
    const more = this.pair[this.pick(2)];
    this.games = seed % 3 === 0 ? [0, 1, 2] : GAMES;
    this.loses = seed % 5 === 0;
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
    this.furnish();
  }
  furnish(): void {
    writeFurnitureItem(sofa);
    this.meetAll();
  }
  /** Nobody was there for a while, and the room has nothing of all that any more: whoever comes in
   *  brings what their pack has down. */
  lose(): void {
    this.lost += new Set(this.made.map(({ mat }) => mat)).size;
    for (const [i, { clientID }] of this.docs.entries()) this.docs[i] = Object.assign(new Y.Doc(), { clientID: clientID + 1000 });
    this.stands.clear();
    this.play(this.game);
    this.furnish();
    this.log.push('the room has lost everything');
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

/** The game that is at work looks after the swaps. What it makes is what both say OK to, at this very
 *  computer. */
async function look(room: Room, around: Around): Promise<SwapNews[]> {
  // (What their pack knows of is no news.)
  settleCrates();
  const [own, browser] = [room.who[room.game], room.browser[room.game]];
  const mine = PAIRS.map((pair) => ({ pair, ...matOfPair(pair) })).filter(({ pair }) => pair.includes(own));
  const lastAt = (mat: string) => dealAt(mat).made.get(`pack${browser}`);
  const before = mine.map(({ mat }) => lastAt(mat)?.n);
  const news = await tendSwaps(around);
  room.log.push(`${room.game} looks after the swaps, and hears of ${news.map((one) => `${one.is} ${one.other.key}`)}`);
  for (const [i, { pair, mat }] of mine.entries()) {
    const is = lastAt(mat);
    if (!is || is.n === before[i]) continue;
    const [{ n, a, b }, put] = [is, putAt(pair)];
    room.made.push({ mat, a, b });
    room.log.push(`…so round ${n} of ${mat} is ${show({ a, b })}`);
    const story = room.log.join('\n');
    expect([around.isHere(''), around.amHere(), pair[0]], story).toEqual([true, true, own]);
    const isTo = (one?: { to: Sides; put: number }): boolean => one !== undefined && one.put === put && sameSides(one.to, { a, b });
    const by = room.said.find((one) => one.mat === mat && one.side === 'b' && one.n === n && !one.used && isTo(one));
    expect(by, story).toBeDefined();
    by!.used = true;
    // (Another tab may have taken it back that this one has not heard of.)
    if (room.seed % 3 !== 2) expect(isTo(room.stands.get(`${mat} ${browser}`)), story).toBe(true);
  }
  return news;
}

async function step(room: Room): Promise<void> {
  const { pick, log, pair: two } = room;
  const mostly = room.loses || pick(4) > 0;
  const games = room.games.filter((one) => !mostly || two.includes(room.who[one]));
  room.play(games[pick(games.length)]);
  const { game } = room;
  const other = PEOPLE[mostly ? two[0] + two[1] - room.who[game] : (room.who[game] + 1 + pick(2)) % 3];
  const saw = swapWith(other);
  const { mat, side, deal, lie, waits, ok: says, bound } = saw;
  const swapped = room.made.filter((one) => one.mat === mat).length;
  const at = `${mat} ${room.browser[game]}`;
  const [kind, most] = [KINDS[pick(2)], pick(4) === 0 ? Infinity : 1 + pick(8)];
  const told = (what: string): void => { log.push(`${game} (${other.key}) ${what}`); };
  // (Every other time they do what leads to a swap, or take what waits for them, and more often
  // where the room may lose that.)
  const next = oreTotal(waits[otherSide(side)]) > 0 && pick(2) === 0 ? 20 : oreTotal(lie[side]) === 0 ? 3 : canSwap(lie) && !says[side] && !bound ? 10 : pick(2) === 0 ? 21 : 33;
  const what = pick(room.loses ? 5 : 2) > 0 ? next : pick(34);
  // (Mostly once there is more to that than the last swap.)
  if (room.loses && pick(swapped > 1 ? 5 : 90) === 0) room.lose();
  else if (what === 0) {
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
    let ok: boolean | string = false;
    const off = await room.orCut(async () => {
      ok = await sayOk(other, saw);
      told(`says OK in round ${saw.deal.n} to ${show(saw.lie)}: ${ok}`);
    });
    if (typeof ok !== 'boolean') throw new Error(ok);
    if (ok && !off) {
      const is = { to: lie, put: putAt(PAIRS.find((pair) => matOfPair(pair).mat === mat)!) };
      room.said.push({ mat, side, n: deal.n, ...is });
      if (side === 'a') room.stands.set(at, is);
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
    const [here, near, seen] = [pick(4) > 0, pick(2) > 0, pick(6) > 0];
    let news: SwapNews[] = [];
    await room.orCut(async () => { news = await look(room, { isHere: () => here, amHere: () => seen, isAt: () => near }); });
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
    let [made, again, two, owed, waits, lost] = [0, 0, 0, 0, 0, 0];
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
      for (let i = 0; i < 3; i++) await allDo(() => look(room, { isHere: () => true, amHere: () => true, isAt: () => true }));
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
          // Their pack has every swap down that they heard of.
          const down = cratedAll().crates.get(swap.on[others])?.made;
          expect(Object.fromEntries([...swap.deal.made].map(([pack, { n }]) => [pack, (down?.[pack]?.n ?? -1) >= n])), story).toEqual(Object.fromEntries([...swap.deal.made].map(([pack]) => [pack, true])));
          // (Who only plays in one browser never has anything twice, but where they left the one who
          // decides alone with their OK, or came back first into a room that had lost everything,
          // and had not heard of the swap yet. The one who decides always knows.)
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
        // Nobody has given anything but in those that were made, and all that they did in each. (A room
        // that had lost them knows of all of them again, whoever was cut off as they made one.)
        const [there, { gave }] = [room.made.filter(({ mat }) => mat === matOfPair(pair).mat), deals[i]];
        expect([both(gave.a), both(gave.b)], story).toEqual((['a', 'b'] as const).map((side) => sum(there.map((one) => both(one[side])))));
        for (const { a: one, b: other } of there) expect([oreTotal(one) > 0, oreTotal(other) > 0], story).toEqual([true, true]);
        made += there.length;
        if (there.length > 1) again++;
        if (deals[i].made.size > 1) two++;
      }
      lost += room.lost;
      expect(has, story).toEqual(came);
      // Every unit of it is in a pack or on a mat, and nowhere twice, but for what is owed there.
      const [lies, owes] = [sum(crates().map(({ ore }) => both(ore))), sum(crates().map((crate) => both(crate.owes)))];
      expect(plus(plus(sum(PEOPLE.map((_, i) => room.packs(i))), lies), owes, -1), story).toEqual(sum(room.start));
    }
    // (And all of that did happen.)
    const seen = [made > RUNS / 2, again > RUNS / 15, two > 0, owed > 0, waits > 0, lost > 0];
    expect(seen, `${[made, again, two, owed, waits, lost]}`).toEqual(seen.map(() => true));
  }, LIMIT_MS);
});
