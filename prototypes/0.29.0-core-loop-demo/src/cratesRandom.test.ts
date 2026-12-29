/** 📦 Crates in one room with three players, one of them in two tabs, whose games lose touch
 *  with each other now and then. In a random order they put crates down and away, put ore and
 *  the room's building materials in and take them out, 🎁 give each other something and take
 *  that, 🗄️ claim drawers under bunk beds that come and go, 🧰 share a trunk that comes and goes,
 *  and are cut off in the middle of it. Once they have all heard from each other, no unit was
 *  lost, none came from nowhere, each game reads the same, what was given stands there until
 *  somebody has it, and whatever is in a drawer its owner can have, as each can have what they
 *  put into the trunk. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { CARGO, unitsOf, type Cargo } from './cargo';
import { CRATE_LIMIT, MAX_CRATES, berthOf, bunkOf, isCrate, isDrawer, isSack, mayOpen } from './crates';
import { bindCratesDoc, countBy, crateOf, crates, drawerAt, drawersOf, hasBerth } from './cratesDoc';
import { letOpen, mayPutOut, moveCargo, newCrate, putOutAgain, settleCrates, takeAway, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { claimDrawer, emptyDrawer, freeDrawer, ownDrawers, tendDrawer } from './drawersHere';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { eachKind, noMaterials, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, cratedParts, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { lengthSteps } from './moduleSize';
import { eachOre, moreOre, noOre, oreTotal } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { give, sackFor, takeOut, tendSacks } from './sacksHere';
import { emptyTrunk, letTake, ownInTrunk, tendTrunks, trunkAt, useTrunk } from './trunksHere';

const RUNS = 150;
const LIMIT_MS = 30_000;
const STEPS = 75;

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
const BEDS = [0, 1].map((i) => ({ id: `bed-${i}`, kind: 'bunk-bed' as const, pos: { x: -3, z: 3 * i }, rot: 0 as const, movable: true }));
const TRUNK = { id: 'trunk', kind: 'storage-trunk' as const, pos: { x: 0, z: -3 }, rot: 0 as const, movable: true };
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
  /** 🗄️ Which drawers were claimed, in which turn, and when. */
  readonly claims: Array<{ berth: string; turn: number; at: number }> = [];
  /** 🧰 Was anybody ever let take out of the trunk what others put in? */
  let = false;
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
    for (const item of [sofa, ...BEDS, TRUNK]) writeFurnitureItem(item);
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
  const [all, sacks, drawers] = [isCrate, isSack, isDrawer].map((is) => crates().filter(({ id }) => is(id)));
  const crate = all[pick(all.length)];
  const beside = () => ({ x: pick(9), z: pick(9) });
  /** Do this, or be cut off in the middle of it. */
  const orCut = async (what: () => Promise<void>): Promise<boolean> => {
    const off = pick(6) === 0;
    await (off ? room.cut(what) : what());
    if (off) log.push('…and is cut off');
    return off;
  };
  const what = pick(40);
  if (what === 39) {
    if (readAllFurniture().has(TRUNK.id)) deleteFurnitureItem(TRUNK.id);
    else writeFurnitureItem(TRUNK);
    log.push(`${game} has the trunk go, or come back`);
  } else if (what === 38) {
    // (One of them is a guest, who has no say about that.)
    const [who, edits] = [(['all', 'nobody', ...PEOPLE] as const)[pick(5)], OF_GAME[game] !== 2];
    letTake(TRUNK.id, who, edits);
    room.let ||= edits && who !== 'nobody';
    log.push(`${game} would let ${typeof who === 'string' ? who : who.key} take anything out of the trunk`);
  } else if (what === 37) {
    await orCut(async () => {
      const out = await emptyTrunk(trunkAt(TRUNK.id)!.id);
      if (typeof out === 'string') throw new Error(out);
      log.push(`${game} has ${oreTotal(out.took)} of the trunk`);
    });
  } else if (what >= 34) {
    const [way, kind, most] = [pick(2) === 0 ? 'in' as const : 'out' as const, (['iron', 'ice'] as const)[pick(2)], pick(3) === 0 ? Infinity : 1 + pick(12)];
    await orCut(async () => {
      const moved = await moveCargo(useTrunk(TRUNK.id)!.id, way, kind, most, { left: () => 60, editsRoom: () => true, back: noOre() });
      if (typeof moved !== 'number') throw new Error(moved);
      log.push(`${game} moves ${moved} ${kind} ${way} of ${most}, the trunk`);
    });
  } else if (what === 33) {
    const news = tendDrawer();
    log.push(`${game} hears ${news ? Object.keys(news) : 'nothing'} of its drawer`);
  } else if (what >= 31 && drawers.length > 0) {
    const { id } = drawers[pick(drawers.length)];
    await orCut(async () => {
      const out = await emptyDrawer(id);
      if (typeof out === 'string') throw new Error(out);
      log.push(`${game} empties ${id} of ${oreTotal(out.took)}`);
    });
  } else if (what === 30) {
    const bed = BEDS[pick(2)];
    if (readAllFurniture().has(bed.id)) deleteFurnitureItem(bed.id);
    else writeFurnitureItem(bed);
    log.push(`${game} has ${bed.id} go, or come back`);
  } else if (what === 29 && drawers.length > 0) {
    const { id } = drawers[pick(drawers.length)];
    await orCut(async () => { freeDrawer(id, pick(2) === 0); });
    log.push(`${game} frees ${id}`);
  } else if (what >= 26) {
    const berth = berthOf(BEDS[pick(2)].id, pick(2) === 0 ? 0 : 1);
    if (!readAllFurniture().has(bunkOf(berth))) return;
    await orCut(async () => {
      const [at, why] = [log.length, claimDrawer(berth, log.length)];
      if (why === null) room.claims.push({ berth, turn: drawerAt(berth)!.label.turn!, at });
      log.push(`${game} claims ${berth}: ${why}`);
    });
  } else if (what >= 24) {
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
    const into = [...all, ...drawers][pick(all.length + drawers.length)];
    const at: AtCrate = { left: () => 60, editsRoom: () => OF_GAME[game] !== 2, back: room.backs[game].get(into.id) ?? noOre() };
    const move = async (): Promise<void> => {
      const moved = await moveCargo(into.id, way, kind, most, at);
      log.push(`${game} moves ${moved} ${kind} ${way} of ${most}, ${into.id}`);
      if (typeof moved !== 'number') throw new Error(moved);
      room.backs[game].set(into.id, at.back);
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
    let [moved, owed, over, short, given, waits, lost, had, late, own, shared] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let seed = 1; seed <= RUNS; seed++) {
      const room = new Room(seed);
      const start = allThereIs(room);
      let full = false;
      for (let i = 0; i < STEPS; i++) await step(room);
      room.meetAll();
      const allLook = (look: () => unknown): void => {
        for (const game of [0, 1, 2, 3]) {
          room.play(game);
          look();
        }
        room.meetAll();
      };
      for (const look of [settleCrates, tendSacks]) allLook(look);
      room.play(0);
      const [first, builds, story] = [crates(), readRoomBuilds(), room.log.join('\n')];
      expect(allThereIs(room), story).toEqual(start);
      for (const game of [1, 2, 3]) {
        room.play(game);
        expect(crates(), story).toEqual(first);
        expect(readRoomBuilds(), story).toEqual(builds);
      }
      const parts = pile(room);
      expect(builds.stock, story).toEqual(eachKind((kind) => Math.max(0, parts[kind])));
      if (Object.values(parts).some((n) => n < 0)) short++;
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
      expect(first.filter(({ id, stands }) => stands && !isSack(id)).length).toBeLessThanOrEqual(MAX_CRATES + 5);
      // (One sack at most for each two of them.)
      expect(new Set(first.filter(({ id }) => isSack(id)).map(({ label: { by, opens } }) => `${by.key} ${opens === 'all' ? '' : opens[0].key}`)).size).toBeLessThanOrEqual(6);
      for (const one of PEOPLE) {
        player.me = one;
        expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
      }
      const drawers = first.filter(({ id }) => isDrawer(id));
      const under = drawers.filter(({ stands }) => stands).map(({ label: { berth } }) => berth);
      expect(new Set(under).size, story).toBe(under.length);
      // (Whoever's is away, under a bed that is there, has left it, or somebody else was before them.)
      for (const { id, label: { berth = '', turn = 0, at }, stands } of drawers) {
        if (stands || !hasBerth(berth) || [...room.docs[0].getMap('crates').keys()].some((key) => key.startsWith(`left:${id}:${berth}:${turn}:`))) continue;
        const before = room.claims.some((claim) => claim.berth === berth && claim.turn === turn && claim.at < at) || (drawerAt(berth)?.label.turn ?? turn) < turn;
        expect(before, `${id}\n${story}`).toBe(true);
        late++;
      }
      // (Whoever has only one tab with the game never gets another.)
      for (const { key } of PEOPLE.slice(1)) expect(drawers.filter(({ label: { by } }) => by.key === key).length, story).toBeLessThanOrEqual(1);
      // There is a bed for each of them, and in it is what they had in their drawer.
      room.play(0);
      replaceAllFurniture([sofa, ...BEDS]);
      room.meetAll();
      allLook(tendDrawer);
      for (const [game, { key }] of PEOPLE.entries()) {
        room.play(game);
        expect(tendDrawer() ?? {}, story).not.toHaveProperty('more');
        const [mine] = ownDrawers();
        if (!mine) continue;
        if (!mine.stands) {
          const free = BEDS.flatMap(({ id }) => drawersOf(id).map((drawer, no) => (drawer ? null : berthOf(id, no as 0 | 1)))).find((berth) => berth !== null)!;
          expect(claimDrawer(free, room.log.length), story).toBeNull();
          lost++;
        }
        expect(ownDrawers()[0], story).toMatchObject({ id: mine.id, ore: mine.ore, stands: true });
        const space = PACK_LIMIT - oreTotal(readPack());
        expect(await emptyDrawer(mine.id), `${key}\n${story}`).toMatchObject({ took: expect.objectContaining({}) });
        const rest = oreTotal(crateOf(mine.id)!.ore);
        expect(rest, story).toBe(Math.max(0, oreTotal(mine.ore) - space));
        if (oreTotal(mine.ore) > rest) had++;
        room.meetAll();
      }
      // 🧰 As long as nobody was let do more, nobody took more out of the trunk than they had put
      // in, but whoever has two tabs, who may have taken the same twice. And whether it stands
      // there now or not, everybody can have what is for them.
      const { id: tray } = trunkAt(TRUNK.id)!;
      const [two, ...others] = PEOPLE.map(({ key }) => countBy(tray, (by) => by === key)).map(({ in: put, out }) => eachOre((kind) => out[kind] - put[kind]));
      if (!room.let) expect(others.map((more) => eachOre((kind) => Math.max(0, more[kind]))), story).toEqual([noOre(), noOre()]);
      if (seed % 3 > 0) deleteFurnitureItem(TRUNK.id);
      room.meetAll();
      for (const [game, { key }] of PEOPLE.entries()) {
        room.play(game);
        const trunk = trunkAt(TRUNK.id)!;
        const theirs = mayOpen(trunk.label, key) ? trunk.ore : ownInTrunk(trunk);
        const space = PACK_LIMIT - oreTotal(readPack());
        expect(tendTrunks() ?? noOre(), story).toEqual(trunk.stands ? noOre() : theirs);
        const out = await emptyTrunk(tray);
        expect(typeof out === 'string' ? out : oreTotal(out.took), `${key}\n${story}`).toBe(Math.min(space, oreTotal(theirs)));
        if (oreTotal(theirs) > space) full = true;
        else if (oreTotal(theirs) > 0) own++;
        room.meetAll();
      }
      // Then nothing is left in it, if it was all somebody's and they had room for it.
      if (!room.let && !full && Object.values(two).every((more) => more <= 0)) expect(trunkAt(TRUNK.id)!.ore, story).toEqual(noOre());
      if (room.let) shared++;
      room.play(0);
      expect(allThereIs(room), story).toEqual(start);
      moved += room.log.filter((line) => / moves [1-9]/.test(line)).length;
      given += room.log.filter((line) => / takes [1-9]\d* out/.test(line)).length;
    }
    // (The runs come to what they are for: things did move, some of them were taken twice, out
    // of a crate or the room's own, some crates have more in them than they hold, after two
    // filled them at once, some had their drawer put away, or something in it, and some had
    // something in the trunk, with everybody let take anything and without.)
    expect(moved).toBeGreaterThan(RUNS * 5);
    expect(given).toBeGreaterThan(RUNS);
    expect([owed, over, short, waits, lost, had, late, own, shared, RUNS - shared].every((n) => n > 0), `${[moved, owed, over, short, given, waits, lost, had, late, own, shared]}`).toBe(true);
  }, LIMIT_MS);
});
