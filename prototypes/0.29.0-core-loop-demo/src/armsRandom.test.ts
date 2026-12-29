/** ✋ Two rooms and three players, one with the game open in three tabs and one in two, who lose
 *  touch with the station now and then. In a random order they pick up chairs and crates, get
 *  pallet jacks and lift sofas with them, too, walk from one room to the other with all that and
 *  set it down, put ore and a room's building materials into the crates and take them out, look
 *  at another tab, and are cut off in the middle of it. Once they have all heard from each
 *  other, no unit of all that was lost or made up, no chair or sofa was lost, neither room is
 *  bare, and each game reads the same. 🏬 In some of the stories there is a rack in each room,
 *  too: crates go in and out of its bays, and it is moved about or lifted by others meanwhile.
 *  The room gets a share of what goes in there, once for each unit, and not everybody may use it
 *  all the time. 📮 In others they send their crates to the other room, for whoever goes there to
 *  take along, and hear who did, and those get what the crate pays, each time, and no more. 🧬 And in
 *  others they beam to the other room, or start their game there, and all that they had with them
 *  stays where they were, for them to take back. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'key-0', name: 'Player 0' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.key, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
const tab = vi.hoisted(() => ({ has: true }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has }));

import { ARMS_UNITS, cargo } from './arms';
import { confirmMoves, getJack, isSettled, jackInHand, letGo, pickUp, setDown, settleMoves } from './armsHere';
import { CARGO, unitsOf, type Cargo } from './cargo';
import { CRATE_LIMIT, isCrate, isPay, payIdOf, shareIdOf } from './crates';
import type { Crate, CrateLabel } from './crates';
import { bindCratesDoc, countBy, crateOf, crates, isOnItsWay, noteCrateCount, whoFreighted } from './cratesDoc';
import { isMine, letOpen, mayPutOut, mayTakeBack, moveCargo, newCrate, payFor, putOutAgain, sendTo, settleCrates, takeBack, takeShare, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { goesTo, paysNow, wayOf } from './freight';
import { tendFreight } from './freightHere';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { carriedNow, fetchWaiting, isNothing, leaveIn, leaveThings, leftElsewhere, takeAgain, tendLeft, waitingHere } from './leftBehind';
import { eachKind, noMaterials, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, cratedParts } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { eachOre, moreOre, noOre, oreOf, oreTotal, type OreCount } from './ore';
import { PACK_LIMIT, cratedAll, inArms, movesMade, readPack, waiting } from './orePack';
import { earned, takePay } from './payHere';
import { BAYS, asBay, bayOf, bayPlace } from './racks';
import { freeBays } from './racksHere';
import { PARTS, SHARES, oreIn } from './warehouse';
import { bindWarehouseDoc, logsOf, shareNoted, usersNoted } from './warehouseDoc';
import { askShare, letUse } from './warehouseHere';

const RUNS = 150;
/** Three runs in which something gets lost without a rule that matters in few others: a tab
 *  keeps the arms until its room has what it did; whoever moves a piece in edit mode writes
 *  that in both maps; and all that is in a crate goes along on a jack, though two filled it at
 *  the same time and got more into it than it holds. */
const RARE = [100567, 311469, 111216];
const SEEDS = [...Array.from({ length: RUNS }, (_, i) => 1 + i), ...RARE];
const LIMIT_MS = 60_000;
const STEPS = 120;
const CHAIRS = 6;
const SOFAS = 2;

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

/** Two rooms, and the games in them. Whoever keeps a room has it as it is, and each game has its
 *  own copy of the room that it is in, for as long as it is in there. */
class Station {
  readonly pick: (n: number) => number;
  readonly log: string[];
  readonly rooms = [0, 1].map(() => new Y.Doc());
  /** …and as each player's browser has them, whichever tab was the last in there (roomCache.ts). */
  readonly saved: Uint8Array[][] = PEOPLE.map(() => []);
  readonly docs: Y.Doc[] = [];
  /** Has it got anything there to go by? */
  readonly there: boolean[] = [];
  /** Which room each game is in. */
  readonly at = [0, 0, 1, 1, 0, 1];
  /** Which tab each player looks at, and which has their arms (armsTab.ts). */
  readonly looks = [0, 1, 2];
  readonly arms = [0, 1, 2];
  /** The building materials that each room has at first. */
  readonly given: Materials[] = [];
  /** Who has lost touch with the station, in all of their tabs. */
  readonly out = PEOPLE.map(() => false);
  game = 0;
  /** 🏬 With racks: could whoever did something last edit the room? */
  edits = false;
  /** 📮 With crates that are sent somewhere: which one each trip was about, whatever that is called
   *  by now, and what it was called then; and every time that somebody lifted one, or set it down
   *  where it goes, or heard of either. And each time that one ended, that way or as whose crate it is
   *  wanted something else. And what it had to pay whom in which room then, and what they had no room
   *  for. And who got what out of one, as it should say and as it says, each time it changed hands. */
  readonly trips = {
    of: new Map<string, readonly [string, string]>(), lifted: [] as Array<{ crate: string; id: string; key: string }>, there: [] as string[], heard: [] as string[], arrived: [] as string[], off: new Set<string>(),
    paid: [] as Array<{ key: string; room: number; due: OreCount; rest: OreCount }>, says: [] as Array<readonly [CrateLabel['paid'], CrateLabel['paid']]>,
  };

  constructor(seed: number, readonly racks = false, readonly freight = false, readonly beams = false) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    // (What is new gets the same names each time, too.)
    vi.spyOn(Math, 'random').mockImplementation(draws(~seed));
    this.log = [`seed ${seed}`];
    for (const [i, store] of stores.entries()) {
      store.clear();
      const iron = this.pick(PACK_LIMIT);
      store.set('ssf-ore-pack', JSON.stringify({ iron, ice: this.pick(PACK_LIMIT - iron), id: `pack${i}` }));
    }
    for (const room of [1, 0]) {
      this.enter(0, room);
      // (Every module has a computer on its wall, but for one or the other.)
      if (room === 0) writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 9 }, rot: 0, movable: true });
      for (let i = 0; i < CHAIRS / 2; i++) writeFurnitureItem({ id: `chair-${room}${i}`, kind: 'armchair-left', pos: { x: i, z: room }, rot: 0, movable: true });
      writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 9, z: 9 }, rot: 0, movable: true });
      if (racks) {
        writeFurnitureItem({ id: `rack-${room}`, kind: 'cargo-rack', pos: { x: 4, z: 4 }, rot: 0, movable: true });
        askShare(SHARES[1 + room], true);
        // (In some, nobody but who may edit the room has any use of them at first.)
        if (seed % 3 === 0) letUse('nobody', true);
      }
      const put = newCrate(() => ({ x: 1, z: 5 }), room) as { id: string };
      if (!freight) letOpen(put.id, 'all');
      // (Somebody else has put something into it before.)
      const ice = this.pick(CRATE_LIMIT);
      noteCrateCount(put.id, 'before', { in: { ...oreOf({ ice }), beam: this.pick(CRATE_LIMIT - ice) }, out: noOre() });
      addMaterials(this.given[room] = { ...noMaterials(), beam: this.pick(40), copper: this.pick(20) });
      this.tell(0);
    }
    for (const game of GAMES) this.enter(game, this.at[game]);
  }

  /** This game is the one at work from here on. */
  play(game: number): void {
    const who = OF_GAME[game];
    [this.game, player.me, tab.has] = [game, PEOPLE[who], this.arms[who] === game];
    bind(this.docs[game], this.at[game]);
    setRoomStateArrivedCheck(() => this.there[game]);
  }
  /** It comes into this room, with what the browser knows of it. */
  enter(game: number, room: number): void {
    const doc = Object.assign(new Y.Doc(), { clientID: 1 + this.pick(2 ** 30) });
    const saved = this.saved[OF_GAME[game]][room];
    if (saved) Y.applyUpdate(doc, saved);
    [this.docs[game], this.at[game], this.there[game]] = [doc, room, !!saved];
    this.tell(game);
  }
  /** It hears of all that the others did in its room, and they of what it did, unless it has
   *  lost touch. */
  tell(game: number): void {
    const [doc, room, who] = [this.docs[game], this.at[game], OF_GAME[game]];
    if (!this.out[who]) meet(doc, this.rooms[room]);
    this.there[game] ||= !this.out[who];
    if (this.there[game]) this.saved[who][room] = Y.encodeStateAsUpdate(doc);
    this.play(game);
  }
  /** What every tab does once a second (main.ts tendBuilds), looked at or not. */
  async tick(game: number): Promise<void> {
    this.tell(game);
    if (this.beams) {
      settleCrates();
      tendLeft();
    }
    settleMoves();
    await confirmMoves(async () => {
      this.tell(game);
      return !this.out[OF_GAME[game]];
    }, clock += 6_000);
    this.tell(game);
    for (const news of this.freight ? tendFreight(() => () => false) : []) {
      if (news.kind === 'here') throw new Error('It is no ship.');
      this.trips.heard.push(`${news.kind} ${news.place.name} ${news.who.key}`);
      this.log.push(`${game} hears that ${news.who.key} ${news.kind} ${news.place.name}`);
    }
    if (this.freight) this.tell(game);
    this.passOn(OF_GAME[game]);
  }
  /** The arms go along to the tab that their player looks at, once the one that has them has
   *  nothing left to say. */
  passOn(who: number): void {
    const was = this.game;
    this.play(this.arms[who]);
    if (isSettled()) this.arms[who] = this.looks[who];
    this.play(was);
  }
  /** The tab closes in the middle of this. Nobody ever hears what it did to the room, nor what
   *  it had not told, but for the browser. The player goes on in this one or that. */
  async cut(what: () => Promise<unknown>): Promise<void> {
    const { game } = this;
    const who = OF_GAME[game];
    const [room, saved] = [this.at[game], this.saved[who][this.at[game]]];
    await what();
    this.saved[who][room] = saved;
    const tabs = GAMES.filter((one) => OF_GAME[one] === who);
    this.looks[who] = tabs[this.pick(tabs.length)];
    if (this.arms[who] === game) this.arms[who] = this.looks[who];
    this.enter(game, room);
    this.log.push(`…and is cut off, and goes on in ${this.looks[who]}`);
  }
}

function bind(doc: Y.Doc, room: number): void {
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindModuleBuildDoc(doc, `room-${room}`);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
}

function meet(a: Y.Doc, b: Y.Doc): void {
  for (const [from, to] of [[a, b], [b, a]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

interface All { units: number[]; chairs: number; sofas: number; racks: number }
const count = (pieces: Iterable<{ kind: string }>, what: string): number => [...pieces].filter(({ kind }) => kind === what).length;

/** What there is in all, as whoever keeps the rooms knows it: the units of each kind in packs,
 *  arms and crates, without what those owe, and of the rooms' own building materials; and the
 *  chairs, sofas and racks. */
function allThereIs(station: Station): All {
  const [units, rooms] = [CARGO.map(() => 0), read(station)];
  const add = (cargo: Cargo, times = 1): void => { for (const [i, { kind }] of CARGO.entries()) units[i] += times * unitsOf(cargo, kind); };
  const inHand = PEOPLE.flatMap((one) => {
    player.me = one;
    const what = cargo(inArms());
    add(readPack());
    const all = [...(what ? [what] : []), ...waiting().map((one) => cargo(one.what) ?? one.what)];
    for (const { crate } of all) if (crate) add(crate.ore);
    return all;
  });
  for (const { crates, own } of rooms) {
    for (const { ore, owes } of crates) {
      add(ore);
      add(owes, -1);
    }
    for (const [i, { part }] of CARGO.entries()) if (part) units[i] += own[part];
  }
  const pieces = [...inHand, ...rooms.flatMap(({ furniture }) => [...furniture.values()])];
  return { units, chairs: count(pieces, 'armchair-left'), sofas: count(pieces, 'sofa-back'), racks: count(pieces, 'cargo-rack') };
}

/** What the steps are, in a story that is about the crates and the racks alone (as `what` has it, in
 *  step). */
const CRATES_ONLY = [0, 0, 0, 0, 10, 14, 14, 14, 14, 19, 20, 23, 26, 39, 41];
/** …or about crates that go from one room to the other. */
const FREIGHT = [0, 0, 0, 0, 0, 10, 10, 14, 19, 20, 23, 25, 26, 28, 28, 50, 50, 60];

/** Whose that crate is and since when, which stays the same wherever it goes. */
const whichOne = (id: string): string | undefined => {
  const { by, at } = crateOf(id)?.label ?? {};
  return by && `${by.key} ${at}`;
};
/** 📮 Who got how much of what out of it, as it says there. */
const paidOf = ({ paid }: Partial<CrateLabel> = {}): CrateLabel['paid'] => paid && { who: paid.who, ore: eachOre((kind) => paid.ore[kind]) };

async function step(station: Station, ofCrates = station.freight): Promise<void> {
  const { pick, log } = station;
  const who = pick(PEOPLE.length);
  const tabs = GAMES.filter((one) => OF_GAME[one] === who);
  // (Two windows side by side are both looked at.)
  const game = pick(6) === 0 ? tabs[pick(tabs.length)] : station.looks[who];
  station.play(game);
  const all = crates().filter(({ id, stands }) => isCrate(id) && (stands || !ofCrates));
  const crate = all[pick(all.length)];
  const onFloor: FindSpot = () => (pick(12) === 0 ? null : { x: pick(9), z: pick(9), rot: pick(4) as 0 | 1 | 2 | 3 });
  const beside: FindSpot = (item) => {
    const spot = onFloor(item);
    if (!spot || !station.racks || item.kind !== 'cargo-crate' || pick(4) === 0) return spot;
    const [rack, bays] = [...readAllFurniture()].flatMap(([id, { kind }]) => (kind === 'cargo-rack' ? [[id, freeBays(id)] as const] : [])).at(-1) ?? ['', []];
    // (Most take the first one, so that two who are out of touch often have the same in mind.)
    return bays.length > 0 ? { ...spot, bay: bayOf(rack, bays[pick(3) === 0 ? pick(bays.length) : 0]) } : spot;
  };
  station.edits = station.racks && pick(5) > 1;
  const around = { editsRoom: () => (station.racks ? station.edits : pick(9) > 0), inUse: () => pick(12) === 0, kept: () => null, barred: () => false, left: () => (pick(9) === 0 ? 0 : 60), isAt: ({ room }: { room: string }) => room === `room-${station.at[game]}` };
  const here = `, in ${station.at[game]}`;
  const orCut = async (what: () => Promise<void>): Promise<void> => {
    if (pick(6) === 0) await station.cut(what);
    else {
      await what();
      if (pick(3) > 0) station.tell(game);
    }
  };
  // (There is nothing to do in a room that hasn't come in yet, but to go on.)
  const only = station.freight ? FREIGHT : CRATES_ONLY;
  const [held] = station.freight ? [cargo(inArms())?.crate] : [];
  const to = held && goesTo(held.label);
  // (Whoever has one with them that is sent somewhere goes there with it, more often than not.)
  const onTheirWay = to && pick(3) > 0 ? (around.isAt(to) ? 0 : 10) : null;
  // (And who has something to get takes it now and then.)
  const due = station.freight && oreTotal(earned().ore) > 0 && pick(3) === 0 ? 60 : null;
  const beams = station.beams && pick(4) === 0 ? 70 + pick(3) : null;
  const what = !station.there[game] ? 25 + pick(8) : beams ?? onTheirWay ?? due ?? (ofCrates ? only[pick(only.length)] : pick(station.racks ? 42 : 33));
  if (what === 70) {
    // They beam to the other room, or that comes to nothing, or they are cut off on the way.
    const [from, fails, was] = [station.at[game], pick(4) === 0, JSON.stringify(carriedNow())];
    await orCut(async () => {
      const stayed = await leaveThings({ find: beside, around, official: pick(3) === 0 });
      // Nothing goes along, but for what is with another tab of theirs.
      expect(isNothing(carriedNow()), log.join('\n')).toBe(true);
      if (fails) {
        await takeAgain(stayed, around);
        // (Somebody else may have it by now, or not let them pick it up.)
        const now = carriedNow();
        expect(JSON.stringify(stayed.down === undefined ? now : { ...now, held: JSON.parse(was).held }), log.join('\n')).toBe(was);
      }
      log.push(`${game} beams away${fails ? ', and not after all' : ''}, without ${was}: ${stayed.crate}, ${stayed.down}, ${stayed.waits}${here}`);
    });
    if (fails || station.at[game] !== from) return;
    station.tell(game);
    station.enter(game, 1 - from);
  } else if (what === 71) {
    await orCut(async () => {
      const [mine, waits] = [crates().filter(mayTakeBack), waitingHere()];
      if (waits.length > 0) log.push(`${game} has it in their arms again: ${await fetchWaiting(waits[pick(waits.length)].n) ?? 'yes'}${here}`);
      if (mine.length === 0) return;
      const back = await takeBack(mine[pick(mine.length)].id);
      log.push(`${game} takes back ${typeof back === 'string' ? back : oreTotal(back.took)}${here}`);
    });
  } else if (what === 72) {
    // Their game starts in the other room, and they have that open only.
    const from = station.at[game];
    station.tell(game);
    station.enter(game, 1 - from);
    await leaveIn(`room-${from}`);
    expect(isNothing(carriedNow()), log.join('\n')).toBe(true);
    log.push(`${game} starts in ${1 - from}, and not in ${from}`);
  } else if (what === 60) {
    await orCut(async () => {
      // (They make room for it first.)
      if (crate) await moveCargo(crate.id, 'in', pick(2) === 0 ? 'iron' : 'ice', 20, { left: () => 60, editsRoom: () => true, back: noOre() });
      const took = await takePay();
      log.push(`${game} takes what they earned: ${typeof took === 'string' ? took : oreTotal(took.took)}${here}`);
    });
  } else if (what === 50) {
    const own = all.filter((one) => isMine(one));
    if (own.length === 0) return;
    const [{ id, label }, room] = [own[pick(own.length)], `room-${1 - station.at[game]}`];
    sendTo(id, pick(5) === 0 ? null : { station: room, room, name: `trip-${log.length}` }, log.length);
    station.trips.of.set(`trip-${log.length}`, [whichOne(id)!, id]);
    const was = goesTo(label);
    if (was && wayOf(crateOf(id)!.label) !== wayOf(label)) station.trips.off.add(was.name);
    // (Most pay something of what there is in it.)
    const { iron, ice } = crateOf(id)!.ore;
    if (pick(6) > 0) payFor(id, pick(9) === 0 ? noOre() : oreOf({ [iron > ice ? 'iron' : 'ice']: 1 + pick(30) }));
    log.push(`${game} sends ${id}: ${crateOf(id)?.label.to?.name}, for ${oreTotal(crateOf(id)?.label.pays ?? noOre())}${here}`);
  } else if (what > 40) {
    if (pick(3) === 0) askShare(SHARES[pick(3)], true);
    else letUse((['all', 'all', 'nobody', ...PEOPLE] as const)[pick(6)], true);
    log.push(`${game} says what holds: ${JSON.stringify([shareNoted(), usersNoted()])}${here}`);
  } else if (what > 38) {
    await orCut(async () => {
      const took = await takeShare(() => true);
      log.push(`${game} takes the share: ${typeof took === 'string' ? took : oreTotal(took.took)}${here}`);
    });
  } else if (what < 9) {
    await orCut(async () => {
      if (cargo(inArms())) {
        const put = await setDown(beside, around);
        log.push(`${game} sets down: ${typeof put === 'string' ? put : `${put.what.id} as ${put.id}`}${here}`);
        const { to: goes } = typeof put === 'string' ? {} : crateOf(put.id)?.label.came ? crateOf(put.id)!.label : {};
        if (goes) station.trips.arrived.push(goes.name);
        if (typeof put === 'string') return;
        const { what: { crate }, rest, came } = put;
        const due = eachOre((kind) => (came ? Math.min(crate!.label.pays?.[kind] ?? 0, crate!.ore[kind]) : 0));
        station.trips.says.push([oreTotal(due) > 0 ? { who: player.me, ore: due } : paidOf(crate?.label), paidOf(crateOf(put.id)?.label)]);
        if (!came) return;
        station.trips.there.push(`there ${goes!.name} ${player.me.key}`);
        station.trips.paid.push({ key: player.me.key, room: station.at[game], due, rest });
        return;
      }
      const pieces = [...readAllFurniture().keys()].filter((id) => !ofCrates || id.startsWith('crate-'));
      const id = pieces[pick(pieces.length)] ?? 'none';
      const [crate, paid] = [whichOne(id), paidOf(crateOf(id)?.label)];
      const got = await pickUp(id, around);
      if (typeof got !== 'string' && got.crate?.label.to) station.trips.says.push([paid, paidOf(got.crate.label)]);
      if (crate && typeof got !== 'string') station.trips.lifted.push({ crate, id, key: player.me.key });
      const heaped = typeof got !== 'string' && oreTotal(got.crate?.ore ?? noOre()) > CRATE_LIMIT;
      log.push(`${game} ${jackInHand() ? 'lifts' : 'picks up'} ${id}${heaped ? ', heaped' : ''}: ${typeof got === 'string' ? got : 'has it'}${here}`);
    });
  } else if (what < 13) {
    station.tell(game);
    station.enter(game, 1 - station.at[game]);
    log.push(`${game} walks to ${station.at[game]}`);
  } else if (what < 19 || what > 32) {
    if (!crate) return;
    const way = pick(2) === 0 ? 'in' : 'out';
    const kind = (['iron', 'ice', 'beam', 'pipe'] as const)[pick(ofCrates ? 2 : 4)];
    const most = 1 + pick(pick(3) === 0 ? 50 : 12);
    const edits = !station.racks || pick(6) === 0;
    station.edits = edits;
    await orCut(async () => {
      const moved = await moveCargo(crate.id, way, kind, most, { left: () => 60, editsRoom: () => edits, back: noOre() });
      log.push(`${game} moves ${moved} ${kind} ${way}, crate ${crate.id}`);
    });
  } else if (what === 19) {
    const put = newCrate(beside, log.length);
    if (typeof put !== 'string' && (!station.freight || pick(4) === 0)) letOpen(put.id, station.freight ? PEOPLE[pick(3)] : 'all');
    log.push(`${game} puts ${typeof put === 'string' ? put : put.id} down${here}`);
  } else if (what === 20) {
    if (crate?.stands) deleteFurnitureItem(crate.id);
    else if (crate && mayPutOut(crate, true)) putOutAgain(crate.id, onFloor);
    log.push(`${game} puts ${crate?.id} away, or out again${here}`);
  } else if (what === 21) {
    // Edit mode moves something.
    const [id, piece] = [...readAllFurniture()][pick(readAllFurniture().size)];
    // (But for a crate in a rack, which goes where that goes.)
    if (piece.bay !== undefined) return;
    writeFurnitureItem({ id, kind: piece.kind, pos: { x: pick(9), z: pick(9) }, rot: piece.rot, movable: true });
    log.push(`${game} moves ${id} about${here}`);
  } else if (what < 25) {
    await orCut(async () => {
      if (jackInHand()) log.push(`${game} lets go of a jack: ${await letGo(beside)}${here}`);
      else log.push(`${game} gets a jack: ${await getJack() ?? 'has one'}`);
    });
  } else if (what === 25) {
    station.out[who] = !station.out[who];
    log.push(`player ${who} ${station.out[who] ? 'loses touch' : 'is back in touch'}`);
    // (All tabs of a browser talk to the same node.)
    for (const one of tabs) station.tell(one);
  } else if (what === 26) {
    station.looks[who] = tabs[pick(tabs.length)];
    station.passOn(who);
    log.push(`player ${who} looks at ${station.looks[who]}, and ${station.arms[who]} has the arms`);
  } else {
    await station.tick(pick(2) === 0 ? game : tabs[pick(tabs.length)]);
  }
}

/** Whoever did something last is back in touch, and if they were `cutOff` they look into both rooms,
 *  and all the others hear of it. */
async function settleLast(station: Station, cutOff: boolean): Promise<void> {
  station.out.fill(false);
  station.tell(station.game);
  const game = station.arms[OF_GAME[station.game]];
  for (const room of cutOff ? [1 - station.at[game], station.at[game]] : []) {
    station.enter(game, room);
    await station.tick(game);
  }
  await station.tick(game);
  for (const one of GAMES) station.tell(one);
}

/** Everybody is back in touch, and looks into both rooms, and they all hear of it. */
async function settleAll(station: Station): Promise<void> {
  station.out.fill(false);
  for (const game of GAMES) station.tell(game);
  for (let i = 0; i < 2; i++) {
    for (const game of GAMES) for (const room of [1 - station.at[game], station.at[game]]) {
      station.enter(game, room);
      await station.tick(game);
    }
  }
  for (const game of GAMES) station.tell(game);
}
/** 🏬 Of the crates in each room, by what they are called there, and of the one that each player has
 *  with them: how many units of ore and ice are in it, and for how many of those the room that it
 *  is in, or comes from, has had its share. And what each room asks for, and what it got. */
interface Shared {
  rooms: Array<{ crates: Map<string, { units: number; settled: number; inRack: boolean }>; asks: number; gave: number; tally: number }>;
  arms: Array<{ id: string; room: number; units: number; settled: number } | null>;
}
function shares(station: Station): Shared {
  const rooms = station.rooms.map((doc, room) => {
    bind(doc, room);
    const furniture = readAllFurniture();
    const all = crates().filter(({ id }) => isCrate(id)).map(({ id, ore }) => {
      const [units, { in: into, tally = 0 }] = [oreIn(ore), countBy(id, () => true)];
      return [id, { units, settled: units - Math.min(units, Math.max(0, oreIn(into) - tally)), inRack: asBay(furniture.get(id)?.bay) !== null }] as const;
    });
    const { in: gave, tally = 0 } = countBy(shareIdOf(`room-${room}`), () => true);
    return { crates: new Map(all), asks: shareNoted(), gave: oreTotal(gave), tally };
  });
  const arms = PEOPLE.map((one) => {
    player.me = one;
    const what = cargo(inArms());
    return what?.crate ? { id: what.id, room: Number(what.room.slice('room-'.length)), units: oreIn(what.crate.ore), settled: what.settled ?? 0 } : null;
  });
  return { rooms, arms };
}

/** Both rooms as whoever keeps them has them. */
const read = (station: Station) => station.rooms.map((doc, room) => {
  bind(doc, room);
  setRoomStateArrivedCheck(() => true);
  return whole(station.given[room]);
});
/** …with the building materials that it has of its own: less than none where two took the same
 *  ones while out of touch. */
const whole = (given: Materials) => ({
  crates: crates(), furniture: new Map([...readAllFurniture()].sort(([a], [b]) => (a < b ? -1 : 1))),
  own: stores.map((_, i) => cratedParts(`pack${i}`)).reduce((sum, { used, back }) => eachKind((kind) => sum[kind] - used[kind] + back[kind]), given),
  rules: [shareNoted(), usersNoted()],
  logs: new Map([...readAllFurniture()].filter(([, { kind }]) => kind === 'cargo-rack').map(([id]) => [id, new Map(logsOf(id).map(({ by, lines }) => [by.key, lines]))])),
});

describe('✋ 🛒 two rooms, and players who carry and pull things about and lose touch now and then', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', {});
    const store = (): Map<string, string> => stores[PEOPLE.indexOf(player.me)];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store().get(k) ?? null, setItem: (k: string, v: string) => { store().set(k, v); } });
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  /** All of a story, from its first step until everybody has met. */
  async function play(station: Station) {
    const start = allThereIs(station);
    expect([start.chairs, start.sofas]).toEqual([CHAIRS, SOFAS]);
    for (let i = 0; i < STEPS; i++) await step(station);
    await settleAll(station);
    const story = station.log.join('\n');
    const end = allThereIs(station);
    expect(end.units, story).toEqual(start.units);
    expect(end.chairs, story).toBeGreaterThanOrEqual(CHAIRS);
    expect(end.sofas, story).toBeGreaterThanOrEqual(SOFAS);
    expect(end.racks, story).toBeGreaterThanOrEqual(start.racks);
    const last = read(station);
    for (const { furniture } of last) expect(furniture.size, story).toBeGreaterThan(0);
    for (const game of GAMES) {
      station.play(game);
      expect(whole(station.given[station.at[game]]), story).toEqual(last[station.at[game]]);
    }
    for (const one of PEOPLE) {
      player.me = one;
      expect(oreTotal(readPack()), story).toBeLessThanOrEqual(PACK_LIMIT);
      expect(oreTotal(inArms()?.crate?.ore ?? noOre()), story).toBeLessThanOrEqual(ARMS_UNITS);
      expect(inArms()?.load?.kind, story).not.toBe('pallet-jack');
      expect(movesMade().moves, story).toEqual([]);
    }
    return { story, end, last };
  }

  it('no unit is lost or made up, no chair or sofa is lost, no room is bare, and each game reads the same once all have met', async () => {
    const seen = { carried: 0, lifted: 0, heaped: 0, over: 0, stood: 0, twice: 0, owed: 0, short: 0, passed: 0 };
    for (const seed of SEEDS) {
      const station = new Station(seed);
      const { end, last } = await play(station);
      const times = (what: RegExp): number => station.log.filter((line) => what.test(line)).length;
      seen.carried += times(/ picks up .* has it/);
      seen.lifted += times(/ lifts .* has it/);
      seen.heaped += times(/, heaped: has it/);
      seen.over += times(/ sets down: \S+ as /);
      seen.stood += times(/ a jack: stands/);
      seen.passed += times(/ looks at /);
      if (end.chairs > CHAIRS) seen.twice++;
      if (last.some((room) => room.crates.some(({ owes }) => oreTotal(owes) > 0))) seen.owed++;
      if (last.some(({ own }) => Object.values(own).some((n) => n < 0))) seen.short++;
    }
    // (The runs come to what they are for.)
    for (const often of [seen.carried, seen.lifted, seen.over]) expect(often).toBeGreaterThan(RUNS * 3);
    for (const often of [seen.stood, seen.passed]) expect(often).toBeGreaterThan(RUNS);
    expect([seen.heaped, seen.twice, seen.owed, seen.short].every((n) => n > 0)).toBe(true);
  }, LIMIT_MS);

  it('🏬 nor with a rack in each room: a crate has a bay of its own there, wherever the rack goes, or stands on the floor', async () => {
    const seen = { in: 0, beside: 0, fell: 0, lifted: 0, full: 0, shared: 0, took: 0, kept: 0, noted: 0 };
    for (let seed = 5000; seed < 5000 + RUNS / 2; seed++) {
      const station = new Station(seed, true);
      const { story, last } = await play(station);
      for (const [room, { furniture }] of last.entries()) {
        const bays = [...furniture.values()].flatMap(({ bay }) => bay ?? []);
        expect(new Set(bays).size, story).toBe(bays.length);
        for (const { kind, bay, ...place } of furniture.values()) {
          const at = asBay(bay);
          if (!at) continue;
          const rack = furniture.get(at.rack)!;
          expect([kind, rack?.kind], story).toEqual(['cargo-crate', 'cargo-rack']);
          expect(place, story).toEqual({ ...bayPlace(rack, at.no), movable: true });
          seen.in++;
          // Nothing is on top while there is room under it.
          if (at.no >= BAYS.length) expect(bays, story).toContain(bayOf(at.rack, at.no - 2));
        }
        // (Some are on the floor by now, and some not in the bay that they were put in, as another has that.)
        station.rooms[room].getMap<{ bay?: string }>('furniture').forEach(({ bay }, id) => {
          const is = furniture.get(id)?.bay;
          if (bay !== is) seen[is === undefined ? 'fell' : 'beside']++;
        });
        // Of ten units that went in, no more than one went to the room.
        bind(station.rooms[room], room);
        const wentIn = (id: string): number => oreIn(countBy(id, () => true).in);
        const [share, all] = [wentIn(shareIdOf(`room-${room}`)), crates().filter(({ id }) => id.startsWith('crate-')).reduce((sum, { id }) => sum + wentIn(id), 0)];
        expect(share * 10, story).toBeLessThanOrEqual(all);
        // (Every tenth or twentieth of each player's, wherever they were cut off, and at whichever tab.)
        for (const { key } of PEOPLE) {
          const { in: gave, tally = 0 } = countBy(shareIdOf(`room-${room}`), (by) => by === key);
          expect(oreTotal(gave), story).toBe(Math.floor(tally / PARTS));
        }
        seen.shared += share;
        seen.noted += [...last[room].logs.values()].flatMap((log) => [...log.values()].flat()).length;
      }
      seen.took += station.log.filter((line) => /takes the share: [1-9]/.test(line)).length;
      seen.kept += station.log.filter((line) => /sets down: racks/.test(line)).length;
      seen.lifted += station.log.filter((line) => / lifts rack-.* has it/.test(line)).length;
      seen.full += station.log.filter((line) => / lifts rack-.*: crates/.test(line)).length;
    }
    for (const often of [seen.in, seen.lifted, seen.full, seen.shared, seen.noted]) expect(often, JSON.stringify(seen)).toBeGreaterThan(RUNS / 20);
    expect([seen.beside, seen.fell, seen.took, seen.kept].every((n) => n > 0), JSON.stringify(seen)).toBe(true);
  }, LIMIT_MS);

  it('🏬 each unit gives its share once, as it goes in a rack, of players who hear of each other at once, wherever they are cut off', async () => {
    const seen = { gave: 0, again: 0, late: 0 };
    for (let seed = 7000; seed < 7000 + RUNS / 5; seed++) {
      const station = new Station(seed, true);
      let was = shares(station);
      for (let i = 0; i < STEPS; i++) {
        const from = station.log.length;
        await step(station, true);
        const last = station.log.slice(from).join('\n');
        const cutOff = last.includes('and is cut off');
        await settleLast(station, cutOff);
        const [now, story] = [shares(station), station.log.join('\n')];
        /** The crate that somebody had with them until now, and what it is called where it is. */
        const put = was.arms.find((arms, who) => arms && !now.arms[who]);
        const [, id, into] = / sets down: \S+ as (\S+), in (\d)/.exec(last) ?? [];
        for (const [who, arms] of now.arms.entries()) {
          if (arms) expect(arms.settled, story).toBe((was.arms[who] ?? was.rooms[arms.room].crates.get(arms.id))?.settled);
        }
        for (const [room, { crates, tally, gave }] of now.rooms.entries()) {
          const { asks, ...then } = was.rooms[room];
          let fresh = gave - then.gave;
          for (const [of, { units, settled, inRack }] of crates) {
            const { units: had, settled: before } = then.crates.get(of) ?? { units: 0, settled: 0 };
            const along = put?.room === room && of === id && Number(into) === room ? put.settled : 0;
            // What goes in has given it if that is in a rack, and on the floor only what had before.
            // What has not goes out again first.
            expect(settled, `${story}\n${of}`).toBe(units < had ? Math.min(before, units) : before + (inRack ? units - had : along));
            if (!inRack || units < had) continue;
            fresh += units - had - along;
            if (along > 0) seen.again++;
          }
          expect(tally - then.tally, story).toBe(asks === 0 || station.edits ? 0 : fresh * PARTS / asks);
          seen.gave += gave - then.gave;
          if (gave > then.gave && cutOff) seen.late++;
        }
        was = now;
      }
    }
    expect([seen.gave > RUNS / 15, seen.again > RUNS / 15, seen.late > 0], JSON.stringify(seen)).toEqual([true, true, true]);
  }, LIMIT_MS);

  it('📮 a crate that is sent to the other room gets there with whoever takes it along, and whose it is hears who did', async () => {
    const seen = { took: 0, there: 0, heardTook: 0, heardThere: 0, own: 0, self: 0, again: 0, away: 0, still: 0, paid: 0, waited: 0, tookIt: 0, said: 0 };
    for (let seed = 9000; seed < 9000 + RUNS; seed++) {
      const station = new Station(seed, seed % 3 === 0, true);
      const { story, last } = await play(station);
      const { of, lifted, there, heard, arrived, off, paid } = station.trips;
      const times = (all: readonly string[], one: string): number => all.filter((other) => other === one).length;
      /** (Whoever has lost touch may not know that the one they lift is sent somewhere by now. The room
       *  does, and tells whose it is that they have it. Nor may they know that it is another one that is
       *  called the same by now.) */
      const lifts = (trip: string, key: string): number => {
        const [which, called] = of.get(trip) ?? [];
        return lifted.filter((one) => one.key === key && (one.crate === which || one.id === called)).length;
      };
      /** Every one that hasn't arrived, or not for now. (Two who are out of touch may both have taken it
       *  along. Then one can be there, and the other still on its way.) */
      const going = [...last.flatMap(({ crates: all }) => all.filter(({ stands }) => stands)), ...PEOPLE.flatMap((one) => {
        player.me = one;
        return cargo(inArms())?.crate ?? [];
      })].map(({ label }) => label).filter((label) => goesTo(label));
      const isGoing = ({ label }: Crate): boolean => going.some((one) => wayOf(one) === wayOf(label));
      // Nobody hears of what nobody did, nor more often than it was done, in each of their games.
      for (const one of new Set(heard)) {
        const [what, trip, key] = one.split(' ');
        expect(times(heard, one), `${one}\n${story}`).toBeLessThanOrEqual((what === 'took' ? lifts(trip, key) : times(there, one)) * 3);
      }
      // Each says who got what out of it on the way that it is on.
      expect(station.trips.says.map(([, does]) => does), story).toEqual(station.trips.says.map(([should]) => should));
      seen.said += station.trips.says.filter(([should]) => should).length - paid.filter(({ due }) => oreTotal(due) > 0).length;
      for (const [room, { crates: here }] of last.entries()) {
        // Each player has got what the crates that they brought here had to pay, or it waits for them.
        const owes = here.filter(({ id }) => isPay(id)).map((one) => oreTotal(one.owes));
        expect(Math.max(0, ...owes), story).toBe(0);
        for (const one of PEOPLE) {
          player.me = one;
          bind(station.rooms[room], room);
          const [id, due] = [payIdOf(`room-${room}`, one.key), paid.filter(({ key, room: at }) => key === one.key && at === room).reduce((sum, { due: more }) => moreOre(sum, more), noOre())];
          // (The room needn't hear of what went straight on into the pack, as nothing lies there then.)
          const [{ in: told }, own] = [countBy(id, () => true), cratedAll().crates.get(id)?.in ?? noOre()];
          expect(eachOre((kind) => Math.max(told[kind], own[kind])), `${one.key} in ${room}\n${story}`).toEqual(eachOre((kind) => due[kind]));
        }
        for (const crate of here) {
          const { by, to, came } = crate.label;
          if (!to) continue;
          bind(station.rooms[room], room);
          const [isThere, note] = [to.room === `room-${room}`, whoFreighted('took', crate)];
          // Whatever is where it goes says who brought it, and they did. (Whose it is needn't be told.)
          if (crate.stands || came) expect(came !== undefined, `${crate.id}\n${story}`).toBe(isThere);
          if (came) expect(oreTotal(paysNow(crate)), story).toBe(0);
          if (came?.key === by.key) seen.self++;
          else if (came) {
            expect(there, story).toContain(`there ${to.name} ${came.key}`);
            seen[heard.includes(`there ${to.name} ${came.key}`) ? 'heardThere' : 'own']++;
          }
          if (note) expect([note.key === by.key, lifts(to.name, note.key) > 0], story).toEqual([false, true]);
          // One that never got there, or left there again each time, is on its way still, whoever was here
          // and knew it was there before.
          const again = to.again ?? 0;
          if (note && !crate.stands && going.some((one) => wayOf(one) === wayOf(crate.label) && (one.to?.again ?? 0) === again)
            && times(arrived, to.name) === again && !off.has(to.name)) {
            expect(isOnItsWay(crate), `${crate.id}\n${story}`).toBe(true);
            seen.still++;
          }
          // What somebody took along is on its way for its owner until it is there, or here again, whoever
          // has it by then, and whatever they do with it.
          if (!isOnItsWay(crate)) continue;
          expect(here.filter((one) => one.stands && wayOf(one.label) === wayOf(crate.label)), `${crate.id}\n${story}`).toEqual([]);
          if (!isGoing(crate)) expect([times(arrived, to.name), off.has(to.name)], `${crate.id}\n${story}`).toEqual([0, false]);
          seen.away++;
        }
      }
      seen.took += [...of].filter(([, [one]]) => lifted.some(({ crate }) => crate === one)).length;
      seen.there += there.length;
      seen.heardTook += heard.filter((one) => one.startsWith('took')).length;
      seen.paid += paid.filter(({ due }) => oreTotal(due) > 0).length;
      seen.waited += paid.filter(({ rest }) => oreTotal(rest) > 0).length;
      seen.tookIt += station.log.filter((line) => /takes what they earned: [1-9]/.test(line)).length;
      if (new Set(there).size < there.length) seen.again++;
    }
    expect(Object.values(seen).every((n) => n > 0), JSON.stringify(seen)).toBe(true);
  }, LIMIT_MS);

  it('🧬 what they had with them stays where they beam out, and they find all of it there again', async () => {
    const seen = { beamed: 0, down: 0, listed: 0, not: 0, fetched: 0, back: 0, starts: 0, waits: 0 };
    for (let seed = 12_000; seed < 12_000 + RUNS; seed++) {
      const station = new Station(seed, seed % 3 === 0, false, true);
      const { story, last } = await play(station);
      const times = (what: RegExp): number => station.log.filter((line) => what.test(line)).length;
      seen.beamed += times(/ beams away, without/);
      seen.down += times(/ beams away.*: \S+, [^u, ]\S*, undefined/);
      seen.listed += times(/ beams away.*, undefined, \d+/);
      seen.not += times(/ beams away, and not after all/);
      seen.fetched += times(/ in their arms again: yes/);
      seen.back += times(/ takes back [1-9]/);
      seen.starts += times(/ starts in /);
      // What a player's own computer says of what waits for them in the other room is so, where nobody
      // else had anything to do with it.
      for (const [room, { crates: all }] of last.entries()) for (const one of PEOPLE) {
        player.me = one;
        bind(station.rooms[room], room);
        const byOthers = (id: string): number => {
          const { in: into, out } = countBy(id, (by) => by !== one.key);
          return oreTotal(into) + oreTotal(out);
        };
        if (all.some(({ id, label }) => label.left && label.by.key === one.key && byOthers(id) > 0)) continue;
        const lies = all.filter(mayTakeBack).reduce((sum, { ore }) => moreOre(sum, ore), noOre());
        bind(station.rooms[1 - room], 1 - room);
        const says = leftElsewhere().get(`room-${room}`);
        expect(eachOre((kind) => says?.ore[kind] ?? 0), `${one.key} in ${room}\n${story}`).toEqual(eachOre((kind) => lies[kind]));
        if (says) seen.waits++;
      }
    }
    expect(Object.values(seen).every((n) => n > RUNS / 10), JSON.stringify(seen)).toBe(true);
  }, LIMIT_MS);

  it.each([false, true])('nothing at all is doubled among players who hear of each other at once (and beam: %s)', async (beams) => {
    for (let seed = 1000; seed < 1000 + RUNS / 15; seed++) {
      const station = new Station(seed, false, false, beams);
      const start = allThereIs(station);
      for (let i = 0; i < STEPS; i++) {
        await step(station);
        // (Who was cut off comes back before anybody does anything else.)
        await settleAll(station);
      }
      const story = station.log.join('\n');
      expect(allThereIs(station), story).toEqual(start);
      for (const { crates, own } of read(station)) {
        expect(Math.min(...Object.values(own)), story).toBeGreaterThanOrEqual(0);
        for (const { ore, owes } of crates) {
          expect(oreTotal(owes), story).toBe(0);
          expect(oreTotal(ore), story).toBeLessThanOrEqual(CRATE_LIMIT);
        }
      }
    }
  }, LIMIT_MS);
});
