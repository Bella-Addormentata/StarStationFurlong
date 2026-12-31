/**
 * 🤖📦 Loader robots, as they move a crate between a station's module and the ferry that is docked
 * there, by the orders of its stop (cargoOrders.ts).
 *
 * That is two rooms' docs, and nobody can write in both at once. A player has their pack for the
 * way between (arms.ts). A robot has none, and it is in no one game: whichever computer keeps the
 * gate (gateKeeper.ts) does what it does, or several of them, or one after another. So each haul is
 * written down in the room that the crate leaves, in its `hauls` map:
 *
 *   `<crate>`      → what it was, where it goes and what it is called there (Haul)
 *   `stay:<ship>`  → what the ferry has aboard at this stay, and whether it can carry more (Load):
 *                    in both rooms, for the departures board and for whoever keeps its timetable
 *
 * 1. The crate leaves the one room, and the haul is written down there, in one go.
 * 2. HAUL_MS later, which is how long the robot is on its way, it stands in the other room.
 * 3. The haul is marked as over.
 *
 * No two computers ever make two of it. All of them come to the same name for the crate in the
 * other room, by its last move in the first, and write the same under it. It is there as soon as
 * anybody knows of a move of it there, whatever became of it since, and then nobody brings it
 * again. If somebody else picked it up in the first room just as the robot did, it is theirs, as
 * what the robot had is less by what they have (`owes`). If the ferry is gone before the crate was
 * set down, it goes back to where it was; for that, too, a computer looks into both rooms.
 *
 * It only ever takes what is in no other hands: a crate that is sent to one of the ferry's next
 * stops, or one in a rack that is marked OUT, and it leaves them shut. It sets them down in racks,
 * and nowhere else. What a crate pays goes to the owner of the ferry.
 *
 * ⛏️ Where mining robots fill the crates (hoppers.ts), one that is sent nowhere waits until it is full,
 * and empty ones are wanted: those that come to an outpost go in a rack that is marked OUT first, to
 * be filled there. A ferry that digs itself keeps its empty ones, and takes some along out of the
 * racks marked OUT, as many as it can fill.
 *
 * All of it works on any two docs, not on those that are bound: the background program does it too.
 * Pinned by loaderDoc.test.ts, and with several computers that lose touch by loaderRandom.test.ts and
 * loaderHubRandom.test.ts.
 */

import type * as Y from 'yjs';
import { comesOff, isWanted, loadOf, unloadOf } from './cargoOrders';
import type { CargoStop, IsIn } from './cargoOrders';
import { CRATE_LIMIT, asCrateCount, asCrateLabel, asNamed, isCrate, noCount, payIdOf } from './crates';
import type { Crate, CrateLabel, Named } from './crates';
import { cratesIn, noteBack } from './cratesDoc';
import type { Cargo } from './cargo';
import { withMeasure } from './floorPlanDoc';
import { broughtBy, goesTo, paysTo } from './freight';
import { layoutIn } from './furnitureDoc';
import { hash53 } from './hash53';
import { hearBooksOf, tellOfBooksIn } from './booksTold';
import { leastOre, lessOre, moreOre, noOre, oreTotal } from './ore';
import { BAYS, RACK, asBay, bayOf, bayPlace } from './racks';
import type { Place as Spot } from './racks';
import { loadIn } from './robotDigDoc';
import { robotsWorkingOn } from './robotDoc';
import { hearRollsOf, tellOfRollsIn } from './rollsDoc';
import { plainOwnerKey } from './roomDeedDoc';
import { isOut } from './warehouseDoc';

/** So long a robot is on its way with a crate, ms. */
export const HAUL_MS = 8_000;
/** So long before the departure it takes up no other one: it is back out of the ferry by then. */
export const LAST_HAUL_MS = 20_000;
/** So long after it was taken up one goes back that the ferry has left behind, or left with. */
export const BACK_MS = 120_000;
/** So long a haul that is over is kept, and what there is of a crate that only robots ever moved. */
export const KEEP_MS = 24 * 3600_000;
/** Most robots that work at one gate. */
const MOST_ROBOTS = 4;

/** As whose moves and counts the robots' go down, by which way: a late word of the one never undoes
 *  the other (movesDoc.ts, crates.ts CrateCount). */
export const LOADER_IN = 'loaderin';
const [IN, OUT] = [LOADER_IN, 'loaderout'];

/** A room, and what is known of it. */
export interface Side {
  room: string;
  doc: Y.Doc;
}

/** Which racks one is for: those marked OUT, the others, or either, OUT first. */
type Racks = 'out' | 'in' | 'any';

/** One crate on its way from the room that has this to another. */
export interface Haul {
  /** When it was taken up, ms: with that it is this one, and no other of the same crate. */
  at: number;
  /** The room it goes to, what it is called there, and which racks it is for. */
  to: string;
  as: string;
  racks: Racks;
  /** At which stay of the ferry. */
  stay: string;
  /** What it says on it from there on, and what was in it. */
  label: CrateLabel;
  ore: Cargo;
  /** What of that the ferry's owner gets. */
  pays?: { to: Named; ore: Cargo };
  /** Its record here (furnitureDoc.ts), should it come back. */
  was: unknown;
  /** It is over: it is `there`, `back` here, or somebody else has it (`off`). */
  over?: 'there' | 'back' | 'off';
}

/** What a ferry has aboard, of what it can carry, at a stay: `full` if no crate that waits for it
 *  goes in any more. */
export interface Load {
  stay: string;
  units: number;
  limit: number;
  full: boolean;
  /** There are crates to move, and no rack to put them in: here, or aboard. */
  lacks?: 'here' | 'aboard';
  /** When the last one was taken up that is set down here, ms: whoever is here sees a robot bring it. */
  brings?: number;
  /** There is something left for robots to move here: it doesn't leave in the middle of that. */
  busy?: true;
}

const haulsOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('hauls');
const cratesOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('crates');
const movesOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('moves');

function asHaul(value: unknown): Haul | null {
  const { at, to, as, racks = 'any', stay, label, ore, pays, was, over } = (value ?? {}) as Partial<Record<keyof Haul, unknown>>;
  const [says, has] = [asCrateLabel(label), asCrateCount({ in: ore, out: {} })?.in];
  if (!Number.isSafeInteger(at) || typeof to !== 'string' || typeof as !== 'string' || !/^crate-\w{1,16}$/.test(as) || !says || !has) return null;
  const { to: payee, ore: pay } = (pays ?? {}) as { to?: unknown; ore?: unknown };
  const [who, gets] = [asNamed(payee), asCrateCount({ in: pay, out: {} })?.in];
  return {
    at: at as number, to, as, racks: racks as Racks, stay: String(stay), label: says, ore: has, was,
    ...(who && gets && { pays: { to: who, ore: gets } }), ...(over !== undefined && { over: over as Haul['over'] }),
  };
}

/** All the hauls that a room has down, by crate, the oldest first. */
export function haulsIn(doc: Y.Doc): Array<Haul & { id: string }> {
  const all = [...haulsOf(doc).entries()].flatMap(([id, value]) => {
    const haul = isCrate(id) ? asHaul(value) : null;
    return haul ? [{ id, ...haul }] : [];
  });
  return all.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

/** What a room has down of a ferry's load, or null. */
export function loadNoted(doc: Y.Doc, ship: string): Load | null {
  const { stay, units, limit, full, lacks, brings, busy } = (haulsOf(doc).get(`stay:${ship}`) ?? {}) as Partial<Record<keyof Load, unknown>>;
  return typeof stay === 'string' && Number.isFinite(units) && Number.isFinite(limit)
    ? { stay, units: units as number, limit: limit as number, full: full === true, ...((lacks === 'here' || lacks === 'aboard') && { lacks }), ...(Number.isSafeInteger(brings) && { brings: brings as number }), ...(busy === true && { busy }) } : null;
}

/** Can the ferry take no more at this stay, by its own doc? */
export function isFull({ room, doc }: Side, stay: string): boolean {
  const [noted, { units, limit }] = [loadNoted(doc, room), loadIn(doc)];
  return units >= limit || (noted?.stay === stay && noted.full);
}

/** Do robots here still have something to move at this stay, by its own doc? */
export function isBusy({ room, doc }: Side, stay: string): boolean {
  const noted = loadNoted(doc, room);
  return noted?.stay === stay && noted.busy === true;
}

/** The robots that load at this room's gates. */
export const loadersIn = (doc: Y.Doc): number => Math.min(MOST_ROBOTS, robotsWorkingOn(doc, 'load').size);

// ── What there is to do ──────────────────────────────────────────────────────

/** A crate that stands in a room, by whether its rack is marked OUT. */
interface Lot extends Crate {
  out: boolean;
}

interface Yard {
  lots: Lot[];
  racks: Array<{ id: string; out: boolean; at: Spot; free: number[] }>;
}

function yardIn({ doc }: Side): Yard {
  const layout = layoutIn(doc);
  const bays = new Map([...layout].flatMap(([id, { bay }]) => (asBay(bay) ? [[id, asBay(bay)!]] : [])));
  const taken = new Set([...bays.values()].map(({ rack, no }) => bayOf(rack, no)));
  const racks = [...layout].filter(([, { kind }]) => kind === RACK).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, at]) => ({ id, at, out: isOut(doc, id), free: BAYS.filter((no) => !taken.has(bayOf(id, no))) }));
  const isOutRack = new Map(racks.map(({ id, out }) => [id, out]));
  const lots = cratesIn(doc).filter(({ id, stands }) => stands && isCrate(id)).map((crate) => ({ ...crate, out: isOutRack.get(bays.get(crate.id)?.rack ?? '') === true }));
  return { lots, racks };
}

/** The racks of a room that one of these goes in, those to use first in front. */
const racksFor = ({ racks }: Yard, which: Racks): Yard['racks'] =>
  (which === 'any' ? [...racks.filter(({ out }) => out), ...racks.filter(({ out }) => !out)] : racks.filter(({ out }) => out === (which === 'out')));
const freeFor = (yard: Yard, which: Racks): number => racksFor(yard, which).reduce((sum, { free }) => sum + free.length, 0);

/** What the keeper of a gate sees of a ferry there, for its robots. */
export interface LoaderView {
  here: Side;
  /** The ferry, as who brings what it brings. */
  ship: Side & { who: Named };
  /** The stay it is docked for by its timetable, and at which stop; null: it isn't docked here. */
  stay: { name: string; stop: CargoStop } | null;
  /** The stops it goes to from here. */
  next: readonly CargoStop[];
  isIn: IsIn<CargoStop>;
  /** How many robots there are to take a crate up now. */
  robots: number;
  /** Where the ferries go that docked here before it and still load: they come first. */
  before: ReadonlyArray<readonly CargoStop[]>;
  now: number;
}

/** One thing to write down, and in which room. */
export interface LoaderStep {
  in: 'here' | 'ship';
  /** The same for as long as it is the same thing. */
  what: string;
  write(): void;
}

/** What the robots do next, and whether there is anything on its way, or to come. */
export interface LoaderLook {
  step: LoaderStep | null;
  busy: boolean;
}

const older = (a: Lot, b: Lot): number => (a.label.to?.at ?? a.label.at) - (b.label.to?.at ?? b.label.at) || (a.id < b.id ? -1 : 1);

/** ⛏️ Do robots here fill the crates? */
const digsIn = (doc: Y.Doc): boolean => robotsWorkingOn(doc, 'dig').size > 0;
const isEmpty = ({ ore, label }: Lot): boolean => oreTotal(ore) === 0 && !goesTo(label);
/** ⛏️ Is this ferry on its way to dig? */
const goesDigging = ({ next }: Pick<LoaderView, 'next'>): boolean => next.some((stop) => loadOf(stop) === 'dig');

/** The crates in the station's module that the ferry would take along, those that are sent
 *  somewhere first, the oldest before the others. */
export function waitingFor({ here, ship, stay, next, isIn, before }: LoaderView, yard = yardIn(here), aboard = yardIn(ship)): Lot[] {
  if (!stay || loadOf(stay.stop) === 'none') return [];
  // (What it has just set down here stays here.)
  const brought = new Set(haulsIn(ship.doc).filter((haul) => haul.stay === stay.name).map(({ as }) => as));
  const goes = (lot: Lot, to: readonly CargoStop[]): boolean => (goesTo(lot.label) !== null || lot.out) && isWanted(lot.label, to, isIn);
  const isReady = digsIn(here.doc) ? (lot: Lot) => goesTo(lot.label) !== null || oreTotal(lot.ore) >= CRATE_LIMIT : () => true;
  const all = yard.lots
    .filter((lot) => !brought.has(lot.id) && isReady(lot) && goes(lot, next) && !before.some((stops) => goes(lot, stops)))
    .sort((a, b) => Number(!goesTo(a.label)) - Number(!goesTo(b.label)) || older(a, b));
  if (!goesDigging({ next }) || digsIn(here.doc)) return all;
  // (On their way there already, or aboard.)
  const has = aboard.lots.filter(isEmpty).length + haulsIn(here.doc).filter((haul) => haul.to === ship.room && !haul.over && oreTotal(haul.ore) === 0).length;
  const more = Math.max(0, Math.floor(loadIn(ship.doc).limit / CRATE_LIMIT) - has);
  const empties = yard.lots.filter((lot) => lot.out && isEmpty(lot) && !brought.has(lot.id)).sort(older).slice(0, more);
  return [...all.filter((lot) => !isEmpty(lot)), ...empties];
}

/** What it says on a crate that a robot takes up. (One that had arrived goes on from there as any
 *  other.) */
function takenUp({ left: _left, ...label }: CrateLabel): CrateLabel {
  if (!label.came) return label;
  const { to: _to, came: _came, pays: _pays, paid: _paid, ...rest } = label;
  return rest;
}

/** What the robots at a gate do next with this ferry. Everybody who sees the same two rooms comes to
 *  the same. */
export function loaderLook(view: LoaderView): LoaderLook {
  const { here, ship, stay, isIn, robots, now } = view;
  const sides = [{ in: 'here', from: here, to: ship }, { in: 'ship', from: ship, to: here }] as const;
  const step = (where: 'here' | 'ship', what: string, write: () => void): LoaderLook => ({ step: { in: where, what, write }, busy: true });
  let onWay: Haul[] = [];
  let units = 0;

  // 1. What is on its way is set down, or goes back.
  for (const side of sides) {
    for (const haul of haulsIn(side.from.doc)) {
      if (haul.to !== side.to.room) continue;
      if (haul.over === 'off' && isOnAgain(side.from.doc, haul)) return step(side.in, `on ${haul.id} ${haul.at}`, () => goOn(side.from.doc, haul));
      if (haul.over) continue;
      const { id, at, as } = haul;
      if (movesOf(side.to.doc).has(as)) return step(side.in, `over ${id} ${at}`, () => end(side.from, haul, 'there'));
      // (Somebody else picked it up in that moment, and has the last word on it.)
      if (lastMoveOf(side.from.doc, id)?.pack !== OUT) return step(side.in, `off ${id} ${at}`, () => end(side.from, haul, 'off'));
      const has = carried(side.from.doc, haul);
      if (now - at >= HAUL_MS) {
        if (oreTotal(has) === 0 && oreTotal(haul.ore) > 0) return step(side.in, `off ${id} ${at}`, () => end(side.from, haul, 'off'));
        const yard = yardIn(side.to);
        if (stay && yard.racks.length > 0) return step(side.in === 'here' ? 'ship' : 'here', `put ${as}`, () => put(side.from, side.to, yard, haul, has, ship.who));
        if (stay || now - at >= BACK_MS) return step(side.in, `back ${id} ${at}`, () => end(side.from, haul, 'back'));
      }
      onWay = [...onWay, haul];
      if (side.in === 'here') units += oreTotal(has);
    }
  }

  // 2. What nobody has to know any more, or doesn't yet.
  for (const side of sides) {
    const ghost = ghostIn(side.from.doc);
    if (ghost) return step(side.in, `gone ${ghost.id}`, () => takeAway(side.from.doc, ghost.id, ghost.at));
    const told = arrivals(side.from.doc, side.to);
    if (told.length > 0) return step(side.in, `told ${told.map(({ id }) => id).join()}`, () => tell(side.from.doc, told));
    const old = haulsIn(side.from.doc).filter(({ over, at }) => over && now - at >= KEEP_MS).slice(0, 32);
    if (old.length > 0) return step(side.in, `old ${old[0].id}`, () => side.from.doc.transact(() => { for (const { id } of old) forget(side.from.doc, id); }));
  }
  if (!stay) return { step: null, busy: onWay.length > 0 };

  // 3. The next one is taken up: out of the ferry first.
  const [yard, aboard] = [yardIn(here), yardIn(ship)];
  const free = robots - onWay.length;
  const [toHere, toShip] = [here, ship].map(({ room }) => onWay.filter(({ to }) => to === room));
  const order = unloadOf(stay.stop);
  const keeps = goesDigging(view);
  // (What was taken aboard here stays aboard, though everything is unloaded.)
  const loaded = new Set(haulsIn(here.doc).filter((haul) => haul.to === ship.room && haul.stay === stay.name).map(({ as }) => as));
  const off = aboard.lots.filter((lot) => !loaded.has(lot.id) && comesOff(lot.label, stay.stop, isIn) && !(keeps && isEmpty(lot))).sort(older).map((lot): { lot: Lot; racks: Racks } => {
    if (isEmpty(lot) && digsIn(here.doc)) return { lot, racks: 'any' };
    const isHere = goesTo(lot.label) !== null && isIn(stay.stop, goesTo(lot.label)!);
    return { lot, racks: order !== 'pass' || isHere ? 'in' : goesTo(lot.label) ? 'any' : 'out' };
  });
  const next = off.find(({ racks }) => freeFor(yard, racks) > toHere.length);
  const load = loadIn(ship.doc);
  units += load.units;
  const waits = waitingFor(view, yard, aboard);
  const berths = freeFor(aboard, 'any') - toShip.length;
  const fits = berths > 0 ? waits.find(({ ore }) => units + oreTotal(ore) <= load.limit) : undefined;

  const brings = Math.max(...haulsIn(ship.doc).filter(({ to, stay: of }) => to === here.room && of === stay.name).map(({ at }) => at));
  const noted: Load = {
    stay: stay.name, units, limit: load.limit, full: units >= load.limit || (waits.length > 0 && !fits),
    ...(off.length > 0 && !next && toHere.length === 0 ? { lacks: 'here' as const } : waits.length > 0 && aboard.racks.length === 0 ? { lacks: 'aboard' as const } : {}),
    ...(brings > 0 && { brings }), ...((onWay.length > 0 || next || fits) && { busy: true as const }),
  };
  for (const side of sides) {
    if (JSON.stringify(loadNoted(side.from.doc, ship.room)) !== JSON.stringify(noted)) return step(side.in, `load ${JSON.stringify(noted)}`, () => haulsOf(side.from.doc).set(`stay:${ship.room}`, noted));
  }

  const take = (from: Side, to: Side, lot: Lot, more: Pick<Haul, 'label' | 'racks' | 'pays'>): LoaderLook =>
    step(from === here ? 'here' : 'ship', `take ${lot.id}`, () => takeUp(from, to, lot, { ...more, at: now, stay: stay.name }, ship.who));
  if (next && free > 0) {
    const { lot, racks } = next;
    const label = takenUp(lot.label);
    if (!goesTo(label) || !isIn(stay.stop, goesTo(label)!)) return take(ship, here, lot, { label, racks });
    // 📮 It has arrived, and pays the owner of the ferry, if it is known who that is.
    const owner = ownerIn(ship.doc);
    const pay = owner ? paysTo(lot, owner.key) : noOre();
    const pays = owner && oreTotal(pay) > 0 && { to: owner, ore: pay };
    return take(ship, here, lot, { label: broughtBy(label, pays ? owner : ship.who, pay), racks, ...(pays && { pays }) });
  }
  if (!next && fits && free > 0) return take(here, ship, fits, { label: takenUp(fits.label), racks: 'any' });
  return { step: null, busy: onWay.length > 0 || next !== undefined || fits !== undefined };
}

/** Whose the ferry is, by its own plain lines, as every computer has them. */
function ownerIn(doc: Y.Doc): Named | null {
  const name = (doc.getMap('players').get(String(doc.getMap('roomInfo').get('owner'))) as { name?: unknown } | undefined)?.name;
  return asNamed({ key: plainOwnerKey(doc), name });
}

// ── Doing it ─────────────────────────────────────────────────────────────────

/** Which move of whose pack was the last on this piece (movesDoc.ts). */
function lastMoveOf(doc: Y.Doc, id: string): { pack: string; n: number } | null {
  const [pack, n] = String(movesOf(doc).get(id) ?? '').split(':');
  return pack ? { pack, n: Number(n) } : null;
}
const noteMove = (doc: Y.Doc, id: string, pack: string, n: number): unknown => movesOf(doc).set(id, `${pack}:${n}:${doc.clientID}`);

/** What the robot has of it: less than there was if somebody else took of that in the same moment. */
const carried = (doc: Y.Doc, { id, ore }: Haul & { id: string }): Cargo => lessOre(ore, cratesIn(doc).find((crate) => crate.id === id)?.owes ?? noOre());

const countOf = (doc: Y.Doc, id: string, pack: string) => asCrateCount(cratesOf(doc).get(`pack:${id}:${pack}`)) ?? noCount();

/** A piece is gone from a room, by the robots' last word on it. */
function takeAway(doc: Y.Doc, id: string, at: number): void {
  doc.transact(() => {
    // (Nothing is written where something is only deleted: that has no last word. movesDoc.ts)
    doc.getMap('furniture').set(id, null);
    doc.getMap('furniture').delete(id);
    noteMove(doc, id, OUT, at);
  });
}

/** What a crate will be called in the room that a robot brings it to: the same whoever asks. (And by
 *  the move alone: several computers may have set it down here, each of them that one time.) */
const nextName = ({ room, doc }: Side, id: string): string => `crate-${hash53(JSON.stringify([room, id, lastMoveOf(doc, id)]))}`;

function takeUp(from: Side, to: Side, { id, label: was, ore }: Lot, haul: Omit<Haul, 'to' | 'as' | 'ore' | 'was'>, who: Named): void {
  const { doc } = from;
  doc.transact(() => {
    const as = nextName(from, id);
    haulsOf(doc).set(id, { ...haul, to: to.room, as, ore, was: doc.getMap('furniture').get(id) } satisfies Haul);
    takeAway(doc, id, haul.at);
    const { out } = countOf(doc, id, OUT);
    cratesOf(doc).set(`pack:${id}:${OUT}`, { in: noOre(), out: moreOre(out, ore), by: who.key });
    const sent = goesTo(was);
    if (sent) cratesOf(doc).set(`took:${id}`, { who, at: was.to!.at });
  });
}

function put({ doc: before }: Side, { room, doc }: Side, yard: Yard, { at, as, racks, label, pays }: Haul, has: Cargo, who: Named): void {
  const [all, some] = [racksFor(yard, racks), racksFor(yard, 'any')];
  // (Where somebody filled the last bay meanwhile it is on top of the rack: racks.ts settleBays.)
  const rack = [...all, ...some].find(({ free }) => free.length > 0) ?? [...all, ...some][0];
  const no = rack.free[0] ?? BAYS.length;
  // 🧶 (What is on rolls of fabric goes along, 📖 and what is in books.)
  hearRollsOf(before);
  hearBooksOf(before);
  doc.transact(() => {
    tellOfRollsIn(doc, has);
    tellOfBooksIn(doc, has);
    const gets = pays ? leastOre(pays.ore, has) : noOre();
    noteBack(label, doc);
    cratesOf(doc).set(`crate:${as}`, label);
    cratesOf(doc).set(`pack:${as}:${IN}`, { in: lessOre(has, gets), out: noOre(), by: who.key });
    const { x, z, rot } = bayPlace(rack.at, no);
    doc.getMap('furniture').set(as, withMeasure(doc, { kind: 'cargo-crate', x, z, rot, movable: true, bay: bayOf(rack.id, no) }));
    noteMove(doc, as, IN, at);
    if (!pays || oreTotal(gets) === 0) return;
    // 📮 (payHere.ts: what they earned here waits for them on the PACK page of their phone.)
    const payId = payIdOf(room, pays.to.key);
    if (!cratesOf(doc).has(`crate:${payId}`)) cratesOf(doc).set(`crate:${payId}`, { by: pays.to, at: 0, opens: [] } satisfies CrateLabel);
    cratesOf(doc).set(`pack:${payId}:r${hash53(as)}`, { in: gets, out: noOre(), by: pays.to.key });
  });
}

/** What a robot took out of a crate for this haul goes down as that, if it doesn't yet. (Nothing else
 *  that robots took out of it is still out.) */
function takeOut(doc: Y.Doc, id: string, { ore }: Pick<Haul, 'ore'>): void {
  const { out } = countOf(doc, id, OUT);
  if (oreTotal(lessOre(ore, out)) > 0) cratesOf(doc).set(`pack:${id}:${OUT}`, { in: noOre(), out: moreOre(out, lessOre(ore, out)), by: '' });
}

/** One that somebody else had picked up, as this room had it for a moment, while another computer had a
 *  robot take it up again: that one has the last word on it by now, so the haul isn't over. (Unless
 *  whoever it was has what was in it.) */
function isOnAgain(doc: Y.Doc, { id, ore: had }: Haul & { id: string }): boolean {
  if (lastMoveOf(doc, id)?.pack !== OUT || doc.getMap('furniture').has(id)) return false;
  const { ore, owes } = cratesIn(doc).find((crate) => crate.id === id) ?? { ore: noOre(), owes: noOre() };
  return oreTotal(had) === 0 || oreTotal(leastOre(had, lessOre(moreOre(ore, countOf(doc, id, OUT).out), owes))) > 0;
}
const goOn = (doc: Y.Doc, { id, over: _over, ...haul }: Haul & { id: string }): void => doc.transact(() => {
  haulsOf(doc).set(id, haul satisfies Haul);
  takeOut(doc, id, haul);
});

/** The haul is over, one way or the other. */
function end({ doc }: Side, { id, ...haul }: Haul & { id: string }, over: NonNullable<Haul['over']>): void {
  doc.transact(() => {
    haulsOf(doc).set(id, { ...haul, over });
    if (over === 'there') return takeOut(doc, id, haul);
    // Nobody took it out of the crate after all.
    const { out } = countOf(doc, id, OUT);
    cratesOf(doc).set(`pack:${id}:${OUT}`, { in: noOre(), out: lessOre(out, haul.ore), by: '' });
    if (over === 'off') return;
    for (const what of ['took', 'there', 'told']) cratesOf(doc).delete(`${what}:${id}`);
    doc.getMap('furniture').set(id, haul.was);
    noteMove(doc, id, IN, haul.at + 1);
  });
}

/** A crate that a robot took from here long ago and that stands here again, as some computer that
 *  was out of touch only now sets it down. */
const ghostIn = (doc: Y.Doc): (Haul & { id: string }) | undefined => haulsIn(doc).find(({ id, at, over }) => {
  const last = over === 'there' ? lastMoveOf(doc, id) : null;
  return last?.pack === IN && last.n < at && doc.getMap('furniture').has(id);
});

/** 📮 Those that left here with a robot and are where they were sent by now, as the other room knows,
 *  by who brought them: whose they are hears of it here (freightHere.ts). */
function arrivals(doc: Y.Doc, { room, doc: other }: Side): Array<{ id: string; who: Named; at: number }> {
  const note = (of: Y.Doc, what: string, id: string) => (cratesOf(of).get(`${what}:${id}`) ?? {}) as { who?: unknown; at?: unknown };
  return haulsIn(doc).flatMap(({ id, to, as, over, label }) => {
    const sent = label.to?.at;
    if (to !== room || over !== 'there' || sent === undefined || note(doc, 'took', id).at !== sent || note(doc, 'there', id).at === sent) return [];
    const on = asHaul(haulsOf(other).get(as));
    const there = note(other, 'there', as);
    const who = (on?.over === 'there' && on.label.came) || (there.at === sent && asNamed(there.who));
    return who ? [{ id, who, at: sent }] : [];
  });
}
const tell = (doc: Y.Doc, all: ReturnType<typeof arrivals>): void => doc.transact(() => {
  for (const { id, who, at } of all) cratesOf(doc).set(`there:${id}`, { who, at });
});

/** Nobody needs to know of that haul any more, nor of the crate, if a robot brought it here and one
 *  took it away again. */
function forget(doc: Y.Doc, id: string): void {
  haulsOf(doc).delete(id);
  const crates = cratesOf(doc);
  if (!crates.has(`pack:${id}:${IN}`) || doc.getMap('furniture').has(id)) return;
  for (const what of ['crate', 'took', 'there', 'told']) crates.delete(`${what}:${id}`);
  for (const key of [...crates.keys()].filter((one) => one.startsWith(`pack:${id}:`))) crates.delete(key);
  movesOf(doc).delete(id);
}
