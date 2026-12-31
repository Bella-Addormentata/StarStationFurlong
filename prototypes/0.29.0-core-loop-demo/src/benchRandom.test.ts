/** 🛠️ One room with a workbench, a workshop 🔌 and an electronics bench, and three players, one of them at two computers, who lose touch
 *  with the room now and then, and whose games close in the middle of what they do. In a random order they make
 *  building materials of ore, for the room or into crates of their own, make machines of them, work on those, call
 *  them off, unpack them or take them apart, 🔌 make motors and control boards for some of them, 🔧 put tools into the trunk and take them out again, 📈 repair those that came out broken, and move what is in the crates.
 *  Once they have all heard from each other, all that they had is there still, as ore, building materials or
 *  machines, but for what repairs took and pieces of ore that skill saved, and nothing is there twice. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
vi.mock('./deviceFocus', () => ({ deviceFocus: {} }));

import { settleMoves } from './armsHere';
import { callOffMake, endMake, ownMake, putTogether, repairBox, startMaking, takeApartBox, takeToolOut, tendSkills, toRepair, unpack, workOn } from './benchHere';
import { recipeFor, recipesAt } from './benchRecipes';
import { CARGO, GADGETS, NO_GADGETS, gadgetsIn, isGadget, unitsOf, type Cargo, type GadgetKind } from './cargo';
import { CRATE_LIMIT, boxOf } from './crates';
import { bindCratesDoc, crates, noteCrateCount } from './cratesDoc';
import { inTurn, isMine, letOpen, mayPutOut, moveCargo, newCrate, putOutAgain, settleCrates, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { MATERIALS, addMaterialsTo, eachKind, isMaterials, jobIdOf, noMaterials, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, makeBuilds, readRoomBuilds } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { ORES, noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { bindRobotDoc } from './robotDoc';
import { lostOf, piecesFor } from './skills';
import { isMadeTool } from './tools';
import { madeToolsIn } from './trunksHere';
import { bindWarehouseDoc } from './warehouseDoc';
import { RECIPES } from './workshop';
import { pressWorkshop } from './workshopSession';

const RUNS = 90;
const STEPS = 90;
const LIMIT_MS = 60_000;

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

/** Whose computer each of the four is: Player 0 has two, each with a pack of its own. */
const GAMES = [0, 1, 2, 0].map((who, game) => ({ me: { key: `key-${who}`, name: `Player ${who}` }, store: new Map<string, string>(), game }));
let clock = 0;

function bind(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindRobotDoc(doc);
}
function meet(a: Y.Doc, b: Y.Doc): void {
  for (const [from, to] of [[a, b], [b, a]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

class Room {
  readonly pick: (n: number) => number;
  readonly log: string[];
  readonly whole = new Y.Doc();
  readonly docs: Y.Doc[] = [];
  readonly out = GAMES.map(() => false);
  /** How often each machine came out of its box. */
  readonly unpacked = new Map<string, number>();
  /** 📈 What repairs took out of crates, and what of broken things was of no use any more. */
  spent = noMaterials();
  game = 0;

  constructor(seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    vi.spyOn(Math, 'random').mockImplementation(draws(~seed));
    this.log = [`seed ${seed}`];
    for (const { me, store, game } of GAMES) {
      store.clear();
      store.set('ssf-ore-pack', JSON.stringify({ ...oreOf({ iron: 14, silica: 8, copper: 14, anorthite: 14 }), id: `pack${game}` }));
      // (Somebody who is good at it, and two who are not. ⚒️ None of them saves ore, or there would be more of it.)
      if (me.key === 'key-1') store.set('ssf-skills', JSON.stringify({ metalwork: 0, assembly: piecesFor(45), saved: 0 }));
      this.docs[game] = this.fresh();
    }
    this.play(0);
    writeFurnitureItem({ id: 'bench', kind: 'workbench', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    writeFurnitureItem({ id: 'shop', kind: 'workshop', pos: { x: 5, z: 0 }, rot: 0, movable: true });
    writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 8, z: 0 }, rot: 0, movable: true });
    writeFurnitureItem({ id: 'fine', kind: 'electronics-bench', pos: { x: 11, z: 0 }, rot: 0, movable: true });
    addMaterials({ beam: 10 + this.pick(20), plate: 5 + this.pick(15), insulation: 1 + this.pick(8), copper: 10 + this.pick(20) });
    this.tell(0);
    // 🔌 (Two of them have some to begin with, or it would be long before a machine with any is made.)
    for (const game of [0, 1]) {
      this.tell(game);
      const { id } = newCrate(() => ({ x: 14, z: 2 + game * 2 }), 1) as { id: string };
      noteCrateCount(id, 'thinair', { in: { ...noOre(), motor: 5, board: 5 }, out: noOre() });
    }
    for (const { game } of [...GAMES, ...GAMES]) this.tell(game);
  }
  fresh = (): Y.Doc => Object.assign(new Y.Doc(), { clientID: 1 + this.pick(2 ** 30) });
  play(game: number): void {
    this.game = game;
    player.me = GAMES[game].me;
    bind(this.docs[game]);
  }
  tell(game: number): void {
    if (!this.out[game]) meet(this.docs[game], this.whole);
    this.play(game);
  }
  /** What every game does once a second. */
  tick(game: number): void {
    this.tell(game);
    settleMoves();
    settleCrates();
    this.tell(game);
  }
  /** The game closes in the middle of this, and starts anew with what the room knew of it before. */
  async cut(what: () => Promise<void>): Promise<void> {
    const { game } = this;
    const before = Y.encodeStateAsUpdate(this.docs[game]);
    await what();
    this.docs[game] = this.fresh();
    Y.applyUpdate(this.docs[game], before);
    this.log.push('…and is cut off');
    this.play(game);
  }
}

type All = Record<string, number>;

/** All that there is by the room's own word, in units of ore: what a building material is made of counts for that. */
function allThereIs(room: Room): All {
  const all: All = Object.fromEntries(ORES.map(({ kind }) => [kind, 0]));
  const part = (kind: string, n: number): void => {
    const { needs } = RECIPES.find(({ makes }) => makes === kind)!;
    for (const { kind: ore } of ORES) all[ore] += needs[ore] * n;
  };
  // 🔌 A motor is half of what two of them are made of.
  const gadget = (kind: GadgetKind, n: number): void => {
    if (n === 0) return;
    const { needs, gives } = recipeFor(kind)!;
    for (const { kind: of } of MATERIALS) part(of, (needs[of] * n) / gives!);
  };
  for (const { me, game } of GAMES) {
    player.me = me;
    room.game = game;
    const pack = readPack();
    for (const { kind } of ORES) all[kind] += pack[kind];
  }
  bind(room.whole);
  for (const { ore, owes } of crates()) {
    for (const { kind, part: of } of CARGO) {
      const units = unitsOf(ore, kind) - unitsOf(owes, kind);
      if (of) part(of, units);
      else if (isGadget(kind)) gadget(kind, units);
      else if (kind in all) all[kind] += units;
    }
  }
  // 🔌 (And one more than that came out for nothing, by who is good at it.)
  for (const [key, value] of room.whole.getMap('crates').entries()) {
    if (!key.endsWith(':bench')) continue;
    const { in: made } = value as { in: Cargo };
    for (const { kind } of GADGETS) if (unitsOf(made, kind) > 0) gadget(kind, recipeFor(kind)!.gives! - unitsOf(made, kind));
  }
  for (const { kind } of MATERIALS) part(kind, ownOf(room.whole)[kind]);
  // 📈 (What repairs took of the room's own is on record there: ownOf has it as gone.)
  for (const { kind } of MATERIALS) part(kind, room.spent[kind] + repairsIn(room.whole)[kind]);
  // A machine is what it was made of, each time that it was unpacked: whoever did that where another had
  // done it already has counted it out of its box again, which then owes that.
  for (const [id, { kind }] of readAllFurniture()) {
    const times = room.unpacked.get(id) ?? 0;
    for (const { kind: of } of MATERIALS) part(of, (recipeFor(kind)?.needs[of] ?? 0) * times);
    for (const { kind: of } of GADGETS) gadget(of, ((recipeFor(kind)?.also ?? NO_GADGETS)[of] ?? 0) * times);
  }
  return all;
}
/** The room's own building materials: less than none where two took the same ones while out of touch. */
function ownOf(doc: Y.Doc): Materials {
  let sum = noMaterials();
  for (const value of doc.getMap('moduleBuild').values()) {
    const { used, back } = value as { used?: Materials; back?: Materials };
    if (isMaterials(value)) sum = addMaterialsTo(sum, value);
    else if (used && back) sum = eachKind((kind) => sum[kind] - used[kind] + back[kind]);
  }
  return sum;
}

/** 📈 What repairs took of the room's own building materials. */
function repairsIn(doc: Y.Doc): Materials {
  return [...doc.getMap('moduleBuild').entries()].reduce((sum, [key, value]) => (key.startsWith('done:repair:') ? addMaterialsTo(sum, (value as { used: Materials }).used) : sum), noMaterials());
}

async function step(room: Room): Promise<string> {
  const { pick, log } = room;
  const game = pick(GAMES.length);
  room.play(game);
  clock += 1 + pick(20_000);
  const find: FindSpot = () => (pick(12) === 0 ? null : { x: 1 + pick(9), z: 3 + pick(9) });
  const edits = pick(3) > 0;
  const editsRoom = (): boolean => edits;
  const around = { editsRoom, barred: () => pick(15) === 0 };
  const left = (): number => (pick(12) === 0 ? 3 : Infinity);
  const benches = ['bench', 'shop', 'fine'];
  const standing = crates().filter(({ stands }) => stands);
  const crate = standing[pick(standing.length)];
  const boxes = standing.filter((one) => boxOf(one));
  const broken = boxes.find((one) => boxOf(one)!.broken);
  const what = broken && pick(3) === 0 ? (pick(2) === 0 ? 17 : 30) : pick(30);
  const box = (what === 17 && broken) || boxes[pick(boxes.length)];
  const orCut = async (what: () => Promise<void>): Promise<void> => {
    if (pick(7) === 0) await room.cut(what);
    else {
      await what();
      if (pick(3) > 0) room.tell(game);
    }
  };
  const say = (what: string): number => log.push(`${game} ${what}`);
  if (what < 3) {
    await orCut(async () => {
      const act = `${RECIPES[pick(RECIPES.length)].makes}:${pick(3) === 0 ? 'one' : 'all'}` as const;
      say(`presses ${act}: ${(await pressWorkshop(act, left, pick(3) === 0 ? 'room' : 'crate'))?.line}`);
    });
  } else if (what < 8) {
    await orCut(async () => {
      const at = benches[Math.max(0, pick(6) - 3)];
      const all = recipesAt(at === 'shop' ? 'workshop' : at === 'fine' ? 'electronics-bench' : 'workbench');
      const { makes } = all[pick(all.length)];
      say(`starts ${makes} at ${at}: ${await startMaking(at, makes, editsRoom, clock) ?? 'yes'}`);
    });
  } else if (what < 11) {
    const jobs = makeBuilds(undefined, clock);
    if (jobs.length === 0) return 'nothing';
    const { record } = jobs[pick(jobs.length)];
    clock += 60_000 * (1 + pick(9));
    say(`works on ${record.makes}: ${workOn(jobIdOf(record), 60_000 * 12, clock)}`);
    if (pick(3) > 0) room.tell(game);
  } else if (what < 14) {
    await orCut(async () => {
      for (const { record, state } of makeBuilds(undefined, clock)) if (state === 'built') say(`ends ${record.makes}: ${endMake(record, find) ?? 'yes'}`);
    });
  } else if (what === 14) {
    const tool = madeToolsIn('trunk')[0]?.crate;
    if (tool) await orCut(async () => { say(`takes ${tool.id} out of the trunk: ${takeToolOut(tool.id, find, edits) ?? 'yes'}`); });
    const own = ownMake(benches[pick(3)]);
    if (own) await orCut(async () => {
      callOffMake(own.record, find);
      say(`calls off ${own.record.makes}`);
    });
  } else if (what !== 30 && (what < 17 || what > 21) && box) {
    await orCut(async () => {
      const done = await unpack(box.id, find, around);
      // (🔧 A tool in the trunk is still in its box, as far as the records go.)
      if (typeof done !== 'string' && !isMadeTool(done.kind)) room.unpacked.set(done.id, (room.unpacked.get(done.id) ?? 0) + 1);
      say(typeof done !== 'string' && isMadeTool(done.kind) ? `puts ${box.id} in the trunk` : `unpacks ${box.id}: ${typeof done === 'string' ? done : done.id}`);
    });
  } else if (what === 17 && box) {
    await orCut(async () => {
      const holds = boxOf(box)!;
      const why = await takeApartBox(box.id);
      if (!why && holds.broken) room.spent = addMaterialsTo(room.spent, lostOf(holds.parts));
      say(`takes ${holds.broken ? 'broken ' : ''}${box.id} apart: ${why ?? 'yes'}`);
    });
  } else if (what === 30 && broken) {
    await orCut(async () => {
      const [needs, was] = [toRepair(broken, editsRoom)!.needs, repairsIn(room.docs[game])];
      const why = await repairBox(broken.id, editsRoom);
      const ofRoom = JSON.stringify(repairsIn(room.docs[game])) !== JSON.stringify(was);
      if (!why && !ofRoom) room.spent = addMaterialsTo(room.spent, needs);
      say(`repairs ${broken.id} ${ofRoom ? 'out of the room' : 'out of crates'}: ${why ?? 'yes'}`);
    });
  } else if (what === 18) {
    const put = newCrate(find, clock);
    say(`puts a crate down: ${typeof put === 'string' ? put : put.id}`);
    // (Some are for anybody, so that two of them have the same box in mind.)
    const own = standing.filter(isMine);
    if (own.length > 0) letOpen(own[pick(own.length)].id, 'all');
    const away = crates().filter((one) => mayPutOut(one, edits));
    if (away.length > 0) {
      const again = putOutAgain(away[pick(away.length)].id, find);
      say(`puts out again: ${typeof again === 'string' ? again : again.id}`);
    }
  } else if (what < 21 && crate) {
    await orCut(async () => {
      const [way, kind] = [pick(2) === 0 ? 'in' as const : 'out' as const, CARGO[pick(CARGO.length)].kind];
      say(`moves ${kind} ${way} ${crate.id}: ${await moveCargo(crate.id, way, kind, 1 + pick(20), { left, editsRoom, back: noOre() })}`);
    });
  } else if (what === 21) {
    room.out[game] = !room.out[game] && pick(2) === 0;
    say(room.out[game] ? 'loses touch' : 'is in touch');
    room.tell(game);
  }
  if (pick(4) === 0) room.tick(game);
  // 🔌 (What somebody made just now goes to the others of its kind by that, which is done before anything else is.)
  if (pick(4) === 0) {
    tendSkills();
    await inTurn(() => null);
  }
  const some = standing.filter(({ ore }) => gadgetsIn(ore).motor + gadgetsIn(ore).board > 0);
  if (some.length > 0 && pick(3) > 0) {
    const { id } = some[pick(some.length)];
    await orCut(async () => { say(`puts ${id} with the others: ${(await putTogether(id)) ? 'yes' : 'no'}`); });
  }
  return log.at(-1)!;
}

/** They all hear from each other, and what is done gets its box. */
function settleAll(room: Room): void {
  room.out.fill(false);
  for (let round = 0; round < 3; round++) for (const { game } of GAMES) room.tick(game);
}

beforeEach(() => {
  clock = 1_000_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => GAMES.find(({ me, game }) => me === player.me && game === games())!.store.get(k) ?? null,
    setItem: (k: string, v: string) => { GAMES.find(({ me, game }) => me === player.me && game === games())!.store.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
});
let now: Room;
const games = (): number => now.game;

describe('what players make at the benches of a room', () => {
  it('is all there in the end, as ore, building materials or machines, whoever lost touch or was cut off', async () => {
    const seen = { broken: 0, repaired: 0, gone: 0, made: 0, unpacked: 0, twice: 0, apart: 0, off: 0, crated: 0, cut: 0, stowed: 0, out: 0, fine: 0, gathered: 0, harder: 0 };
    for (let seed = 1; seed <= RUNS; seed++) {
      now = new Room(seed);
      const start = allThereIs(now);
      for (let i = 0; i < STEPS; i++) await step(now);
      settleAll(now);
      const story = now.log.join('\n');
      expect(allThereIs(now), story).toEqual(start);
      // Each game reads the same.
      const reads = [now.whole, ...now.docs].map((doc) => {
        bind(doc);
        return [crates(), new Map(readAllFurniture()), readRoomBuilds(clock).stock, makeBuilds(undefined, clock).map(({ record, hours }) => [record.box, hours])];
      });
      for (const read of reads) expect(read, story).toEqual(reads[0]);
      // What was unpacked stands there, and its box is gone.
      for (const id of now.unpacked.keys()) expect(readAllFurniture().has(id), `${id}\n${story}`).toBe(true);
      const count = (what: RegExp): number => now.log.filter((line) => what.test(line)).length;
      seen.made += count(/ ends .*: yes/);
      seen.unpacked += now.unpacked.size;
      seen.twice += [...now.unpacked.values()].filter((n) => n > 1).length;
      seen.apart += count(/ apart: yes/);
      seen.broken += count(/ repairs /);
      seen.repaired += count(/ repairs .*: yes/);
      seen.gone += count(/ takes broken .*: yes/);
      seen.off += count(/ calls off /);
      seen.crated += count(/, IN YOUR CRATE/);
      seen.cut += count(/cut off/);
      seen.stowed += count(/ puts .* in the trunk/);
      seen.fine += count(/ ends (motor|board): yes/);
      seen.gathered += count(/ with the others: yes/);
      seen.harder += count(/ ends (electrolysis|scrubber|air|fuel|plant).*: yes/);
      seen.out += count(/ out of the trunk: yes/);
    }
    for (const often of [seen.made, seen.unpacked, seen.crated, seen.cut]) expect(often, JSON.stringify(seen)).toBeGreaterThan(RUNS / 2);
    expect(Object.values(seen).every((n) => n > 0), JSON.stringify(seen)).toBe(true);
  }, LIMIT_MS);

  it('and nothing of it is ever owed, or in a crate that is too full, among players who hear of each other at once', async () => {
    for (let seed = 1000; seed < 1000 + RUNS / 4; seed++) {
      now = new Room(seed);
      const start = allThereIs(now);
      for (let i = 0; i < STEPS; i++) {
        await step(now);
        settleAll(now);
        const story = (): string => now.log.join('\n');
        bind(now.whole);
        for (const { ore, owes } of crates()) {
          if (CARGO.some(({ kind }) => unitsOf(owes, kind) > 0)) expect.fail(`owes\n${story()}`);
          if (CARGO.reduce((sum, { kind }) => sum + unitsOf(ore, kind), 0) > CRATE_LIMIT) expect.fail(`too full\n${story()}`);
        }
        expect(Math.max(0, ...now.unpacked.values()), 'unpacked twice').toBeLessThan(2);
      }
      expect(allThereIs(now), now.log.join('\n')).toEqual(start);
    }
  }, LIMIT_MS);
});
