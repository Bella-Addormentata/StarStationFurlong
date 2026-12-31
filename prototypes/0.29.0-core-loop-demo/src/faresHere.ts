/**
 * 🚕 The fare of a ride (marketRides.ts), which goes into a fare box as whoever is flown comes aboard: in ore, out of
 * their pack, as much as they said yes to.
 *
 * The box is a crate that nobody sees, in the record of the driver's ship (crates.ts fareIdOf), so nothing gets lost
 * that way, and nothing is there twice. It is the rider's until the two have flown to where they wanted to go, and the
 * driver's from then on. Neither of them has to do anything for that:
 *
 *  - The rider's game puts it in, once they are aboard, and says on it that they are on their way together.
 *  - As the ship docks at the right station after that, it says so on it, whichever game sees that first, or that of a
 *    rider who wakes up aboard there. The driver's game takes it out into their pack then, or once they come by next.
 *  - If the ride is off, or the ship is gone without them, it goes back into the rider's pack, wherever they are by then
 *    (over a line to the ship: gateLink.ts). Not in mid-flight, though: until it docks nobody knows where that ends.
 *
 * So a driver who has left them behind gets nothing, nor does anybody fly for nothing by calling it off just before
 * they are there. What doesn't fit into a pack waits in the box.
 *
 * Once a second, by ridesApp.ts ridesNews. Pinned by faresHere.test.ts, and with several games by faresRandom.test.ts.
 */

import type * as Y from 'yjs';
import { fareIdOf, isFare, noCount, type Crate, type CrateLabel } from './crates';
import { crateCountOf, crateOf, crates, cratesIn, noteCrateCount, writeCrate, writeLabel } from './cratesDoc';
import { forMe, inTurn, me, takeAll, thatFits, writeMove, type OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import type { GateRoom } from './gateLink';
import { getIdentityPub } from './keypair';
import { wantBoard } from './marketBoard';
import type { Fare, Lift, Ride } from './marketRides';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreList, oreTotal, type OreCount } from './ore';
import { cratedAll, moveCrated, packRoom, readPack, withPack } from './orePack';
import { storageOf } from './playersHere';
import { TOGETHER_MS, isOnWith, myRide, whoComes } from './ridesHere';
import { fareWords } from './ridesPage';
import { whereIs, type Standing } from './rideWays';
import { flightIn } from './shipDoc';

/** What main.ts does for it: as for rideGates.ts. */
export interface FareDeps {
  passTo(roomId: string): Promise<string | null>;
  visit(room: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean>;
}
let deps: FareDeps | null = null;
export const initFares = (all: FareDeps): void => { deps = all; };

/** Where the player is: at which station, by its welcome room, or null while they are on their way, and is the ship that
 *  they are aboard anywhere but at a gate: in flight, steered by hand, or waiting for one? */
export interface FaresAt extends Standing {
  station: string | null;
  isUnderWay: boolean;
}

// ── The boxes aboard ─────────────────────────────────────────────────────────

type Box = Crate & { label: CrateLabel & { fare: NonNullable<CrateLabel['fare']> } };
const isBox = (one: Crate | undefined): one is Box => one !== undefined && isFare(one.id) && one.label.fare !== undefined;
const isFull = (one: Crate | undefined): one is Box => isBox(one) && oreTotal(one.ore) > 0;
const isMine = ({ label }: Box): boolean => label.by.key === getIdentityPub();

/** (Not on a copy of the room from before, nor while they walk from one into the next.) */
const isIn = (room: string): boolean => roomStateHere() && room !== '' && buildRoomId() === room;
const boxesIn = (room: string): Box[] => (isIn(room) ? crates().filter(isFull) : []);
const boxOf = (lift: Lift): string => fareIdOf(lift.ship.room, { who: lift.who, lift: lift.entry.id });

/** What is not in the box yet of the fare for a ride on the ship that they are aboard. (Nothing any more once they were
 *  there together, though the driver has taken it out since.) */
function missing(lift: Lift): number {
  const box = crateOf(boxOf(lift));
  return !lift.fare || (isBox(box) && box.label.fare.there) ? 0 : Math.max(0, lift.fare.units - (box?.ore[lift.fare.kind] ?? 0));
}
/** Is what the driver asked for in the box, as the record of the ship has it that the player is aboard, or away from there
 *  as whoever put it in knows themselves? */
export function isPaid(lift: Lift): boolean {
  if (!lift.fare) return false;
  if (isIn(lift.ship.room)) return missing(lift) === 0;
  const mine = dueOf(boxOf(lift)) && cratedAll().crates.get(boxOf(lift));
  return !!mine && mine.in[lift.fare.kind] - mine.out[lift.fare.kind] >= lift.fare.units;
}
/** So much of what a driver asks for they have with them. */
export const hasWithThem = (fare: Fare): number => readPack()[fare.kind];

/** …with this on it, of what it says on the ride. */
const marked = ({ label }: Box, how: Pick<Box['label']['fare'], 'rode' | 'there'>): CrateLabel => {
  const { who, lift, at } = label.fare;
  return { ...label, fare: { who, lift, at, ...how } };
};
/** Have they come to where they wanted to go, on this ship; or did the rider say so? */
const areThere = ({ id, label: { fare } }: Box, station: string | null): boolean => (fare.rode === true && fare.at === station) || dueOf(id)?.isOver === true;
/** …or are they aboard there now, though their game was closed as they left? */
const wokeUpThere = ({ label: { fare } }: Box, station: string | null): boolean => fare.at === station && isOnWith(fare.lift) === true;

function markBoxes({ roomId, station, isUnderWay }: FaresAt): void {
  for (const box of boxesIn(roomId).filter((one) => !one.label.fare.there)) {
    const { rode } = box.label.fare;
    if (areThere(box, station) || wokeUpThere(box, station)) writeLabel(box.id, marked(box, { there: true }));
    else if (isUnderWay && isMine(box) && !rode) writeLabel(box.id, marked(box, { rode: true }));
    // (They came out somewhere else. On the next flight the rider may not be aboard.)
    else if (rode && !isUnderWay && station !== null) writeLabel(box.id, marked(box, {}));
  }
}

// ── What the player put down, until it is somebody's ─────────────────────────

/** A fare that they put into the box of a ship, since when, and how to get there: until it is theirs again, or the
 *  driver's. */
interface Due {
  id: string;
  ship: string;
  address: string;
  lift: string;
  since: number;
  /** They said themselves that they are there. */
  isOver?: true;
  /** When they were seen aboard last, in whichever tab of this browser. */
  aboard?: number;
  /** They have it out of the box again, or some of it, and the ship is still to hear so. */
  isOut?: true;
}
const KEY = 'ssf-fares';
const storage = storageOf();
let inMemory: string | null = null;
function dueNow(): Due[] {
  try {
    const all: unknown = JSON.parse(inMemory ?? storage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
function keep(all: readonly Due[]): void {
  const text = JSON.stringify(all);
  try {
    storage.setItem(KEY, text);
    inMemory = null;
  } catch {
    inMemory = text;
  }
}
const forget = ({ id }: Pick<Due, 'id'>): void => {
  keep(dueNow().filter((one) => one.id !== id));
  tries.delete(id);
};
const dueOf = (id: string): Due | undefined => dueNow().find((one) => one.id === id);
const change = (id: string, to: (one: Due) => Due): void => keep(dueNow().map((one) => (one.id === id ? to(one) : one)));

/** The rider says that they are there: the fare is the driver's, wherever the ship is. */
export function payAnyway(lift: Lift): void {
  const box = isIn(lift.ship.room) ? crateOf(boxOf(lift)) : undefined;
  // (They may have paid at another computer, and this one knows of it only by the box.)
  if (isBox(box) && isMine(box)) writeLabel(box.id, marked(box, { there: true }));
  change(boxOf(lift), (one) => ({ ...one, isOver: true }));
}

/** What there is to tell them. */
let news: string[] = [];
/** Is there a fare that they put down, or one in the box of the ship that they are aboard, or have they yet to hear of one? */
export const hasFares = (): boolean => news.length > 0 || dueNow().length > 0 || boxesIn(buildRoomId()).length > 0;

// ── In and out ───────────────────────────────────────────────────────────────

const told = new Set<string>();
const tellOnce = (what: string, words: string): void => {
  if (!told.has(what)) news.push(words);
  told.add(what);
};

const amount = (fare: Fare, units: number): OreCount => ({ ...noOre(), [fare.kind]: units });

/** Put it in, all of it: it is what they said yes to. */
async function put(ride: Ride, lift: Lift, fare: Fare): Promise<void> {
  const [id, ship] = [boxOf(lift), lift.ship.room];
  const isIn = await inTurn((): boolean => {
    // (Another tab may have been first.)
    const [now, units] = [Date.now(), missing(lift)];
    if (units === 0) return false;
    const label: CrateLabel = { by: me(), at: now, opens: [], fare: { who: { key: lift.who, name: lift.name }, lift: lift.entry.id, at: ride.to.at } };
    return writeMove({ id, label }, 'in', amount(fare, units), { also: () => {
      writeCrate(id, label);
      forget({ id });
      keep([...dueNow(), { id, ship, address: '', lift: lift.entry.id, since: now }]);
    } });
  });
  if (isIn !== true) return;
  news.push(`🚕 Your fare, ${fareWords(fare)}, is in the fare box. ${lift.name} gets it as you arrive together.`);
  // (Later on the game may not know the way there any more.)
  const address = await passTo(ship);
  if (address) change(id, (one) => ({ ...one, address }));
}

const restWords = (rest: OreCount | Crate['ore']): string => (oreTotal(rest) > 0 ? ' That is full now, and the rest waits in the fare box.' : '');
const backWords = ({ took, rest }: OutOf): string => `🚕 You have ${oreList(took)} of your fare back in your pack.${restWords(rest)}`;

/** Take out what is theirs, back if the ride is off, or as the driver's by now. */
async function takeOut(box: Box, isTheirs: (box: Crate) => boolean): Promise<void> {
  const out = await takeAll(box.id, isTheirs);
  if (typeof out === 'string' || oreTotal(out.took) === 0) return;
  news.push(isMine(box) ? backWords(out) : `🚖 You have ${oreList(out.took)} from ${box.label.by.name} for the ride in your pack.${restWords(out.rest)}`);
}

const passTo = async (room: string): Promise<string | null> => (await deps?.passTo(room).catch(() => null)) ?? null;

/** What the ship's own record says of a box, once that has all that the player's pack ever put in and took out: null where
 *  nobody answers. (It may never have heard of the box, if their game was cut off just then.) */
interface Seen {
  box?: Crate;
  count: ReturnType<typeof noCount>;
  isDocked: boolean;
}
async function look(one: Due, station: string | null): Promise<Seen | null> {
  let seen: Seen | null = null;
  for (const address of new Set([await passTo(one.ship), one.address])) {
    const isSent = !!address && await deps!.visit({ roomId: one.ship, address }, (doc) => {
      const { pack, crates: known } = cratedAll();
      const find = (): Crate | undefined => cratesIn(doc).find(({ id }) => id === one.id);
      const mine = known.get(one.id);
      if (mine) {
        if (!find()) writeLabel(one.id, mine.label, doc);
        noteCrateCount(one.id, pack, mine, doc);
      }
      const box = find();
      if (isBox(box) && areThere(box, station)) writeLabel(one.id, marked(box, { there: true }), doc);
      seen = { box: find(), count: crateCountOf(one.id, pack, doc), isDocked: (flightIn(doc)?.status ?? 'docked') === 'docked' };
      return true;
    });
    if (isSent) {
      change(one.id, ({ isOut: _, ...it }) => it);
      return seen;
    }
  }
  return null;
}

/** Have it back from a ship that they aren't aboard. (It is in the pack first, as ever. Until that ship is known to have
 *  heard of it, it is told again.) */
async function fetchBack(one: Due, station: string | null): Promise<void> {
  const first = await look(one, station);
  if (!first) return;
  const { box, count, isDocked } = first;
  if (!isFull(box) || box.label.fare.there) return forget(one);
  // (They were aboard as it left, and where that ends nobody knows yet. After two days it doesn't matter any more.)
  if (box.label.fare.rode && !isDocked && Date.now() - one.since < TOGETHER_MS) return;
  const took = await withPack((): OreCount | null => {
    // (Since they asked, another tab may have had it out, or they may have said that they are there.)
    const isOut = oreTotal(lessOre(cratedAll().crates.get(one.id)?.out ?? noOre(), count.out)) > 0;
    const fits = thatFits(box.ore, packRoom());
    if (isOut || dueOf(one.id)?.isOver || oreTotal(fits) === 0 || !moveCrated(box, one.ship, 'out', fits, () => count)) return null;
    change(one.id, (it) => ({ ...it, isOut: true }));
    return fits;
  });
  if (!took) return;
  const rest = lessOre(box.ore, took);
  news.push(backWords({ took, rest }));
  if ((await look(one, station)) && oreTotal(rest) === 0) forget(one);
}

// ── Once a second ────────────────────────────────────────────────────────────

/** When a ship was tried last, and how often: again after so long, and then after twice as long each time. */
const tries = new Map<string, { at: number; times: number }>();
const AGAIN_MS = 30_000;
const MOST_DOUBLED = 6;
/** Since when the ship is not to be seen where they are. (As they walk ashore it isn't, for a moment.) */
const goneSince = new Map<string, number>();
const GONE_MS = 20_000;
/** Aboard which of the ships this tab has them. */
const aboard = new Set<string>();
const TELL_ABOARD_MS = 10_000;
/** (A tab that nobody looks at gets its turn only once a minute.) */
const ABOARD_MS = 90_000;

function isDue(id: string, now: number): boolean {
  const { at, times } = tries.get(id) ?? { at: -Infinity, times: 0 };
  if (Math.abs(now - at) < AGAIN_MS * 2 ** Math.min(times - 1, MOST_DOUBLED)) return false;
  tries.set(id, { at: now, times: times + 1 });
  return true;
}

/** Which of those ships are there, and are they aboard? */
function lookAround(at: FaresAt, now: number): void {
  for (const { id, ship, since, aboard: last = -Infinity } of dueNow()) {
    if (whereIs(ship, at, since) !== null) goneSince.delete(id);
    else if (!goneSince.has(id)) goneSince.set(id, now);
    if (ship === at.roomId) {
      aboard.add(id);
      if (Math.abs(now - last) >= TELL_ABOARD_MS) change(id, (one) => ({ ...one, aboard: now }));
    } else if (aboard.delete(id)) change(id, ({ aboard: _, ...one }) => one);
  }
}
/** Is the ship gone that they were to be flown by? */
const isGone = ({ id }: Due, now: number): boolean => now - (goneSince.get(id) ?? now) >= GONE_MS;
const isAboard = ({ aboard: last = -Infinity }: Due, now: number): boolean => Math.abs(now - last) < ABOARD_MS;

/** What there is to do now for whoever is aboard… */
function jobAboard(at: FaresAt, now: number): (() => Promise<void>) | null {
  const isTheirs = (box: Crate): boolean => isBox(box) && oreTotal(forMe(box)) > 0 && (box.label.fare.there || (!at.isUnderWay && isOnWith(box.label.fare.lift) === false));
  const box = packRoom() > 0 && boxesIn(at.roomId).find(isTheirs);
  if (box) return () => takeOut(box, isTheirs);
  // (What is the driver's by now, or was, is no matter of theirs any more.)
  for (const one of dueNow()) if (isIn(one.ship)) {
    const mine = crateOf(one.id);
    if (!isFull(mine) || mine.label.fare.there) forget(one);
  }
  const [ride, lift] = [myRide(now), whoComes(now)];
  if (!ride || !lift?.fare || !isIn(lift.ship.room)) return null;
  const { fare } = lift;
  const units = missing(lift);
  if (units === 0) return null;
  if (hasWithThem(fare) >= units) return () => put(ride, lift, fare);
  tellOnce(`short ${lift.entry.id}`, `🚕 ${lift.name} asks for ${fareWords(fare)}, and you have ${hasWithThem(fare) || 'none'} with you. The fare box is empty, and they see that.`);
  return null;
}
/** …and for whoever isn't aboard any more, in no tab of theirs. */
function jobAway(at: FaresAt, now: number): (() => Promise<void>) | null {
  if (at.roomId === '') return null;
  const isWanted = (one: Due): boolean => one.isOver || one.isOut || (packRoom() > 0 && (isGone(one, now) || isOnWith(one.lift) === false));
  const one = dueNow().find((due) => !isAboard(due, now) && isWanted(due) && isDue(due.id, now));
  return one ? () => fetchBack(one, at.station) : null;
}

export function tendFares(at: FaresAt, now = Date.now()): string[] {
  // (Is the ride on? The board says that, also to a game that was started again since.)
  if (dueNow().length > 0) wantBoard();
  lookAround(at, now);
  markBoxes(at);
  for (const { id, label } of boxesIn(at.roomId).filter(({ label: { fare } }) => fare.who.key === getIdentityPub() && !fare.there)) {
    tellOnce(`${id} ${label.at}`, `🚖 ${label.by.name} is aboard, and the fare is in the fare box: ${oreList(crateOf(id)!.ore)}. You get it as you arrive together.`);
  }
  const job = jobAboard(at, now) ?? jobAway(at, now);
  void job?.().catch((e: unknown) => console.warn('[rides] the fare is where it was:', e));
  const all = news;
  news = [];
  return all;
}

export function forgetFaresForTest(): void {
  [deps, news, inMemory] = [null, [], null];
  told.clear();
  tries.clear();
  goneSince.clear();
  aboard.clear();
}
