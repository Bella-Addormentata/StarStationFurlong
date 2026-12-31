/**
 * 🚕 The fare of a ride (marketRides.ts), which goes into a fare box as whoever is flown comes aboard: in ore, out of
 * their pack, as much as they said yes to.
 *
 * The box is a crate that nobody sees, in the record of the driver's ship (crates.ts fareIdOf), so nothing gets lost
 * that way, and nothing is there twice. It is the rider's until the two have flown to where they wanted to go, and the
 * driver's from then on. Neither of them has to do anything for that:
 *
 *  - The rider's game puts it in, once they are aboard, and says on it that they are on their way together.
 *  - As the ship docks at the right station after that, it says so on it, whichever game sees that first. The driver's
 *    game takes it out into their pack then, or once they come by next.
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
import { inTurn, me, takeAll, thatFits, writeMove, type OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import type { GateRoom } from './gateLink';
import { getIdentityPub } from './keypair';
import { wantBoard } from './marketBoard';
import type { Fare, Lift, Ride } from './marketRides';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreList, oreTotal, type OreCount } from './ore';
import { cratedAll, moveCrated, packRoom, readPack, withPack } from './orePack';
import { storageOf } from './playersHere';
import { isOnWith, myRide, whoComes } from './ridesHere';
import { fareWords } from './ridesPage';
import { whereIs, type Standing } from './rideWays';

/** What main.ts does for it: as for rideGates.ts. */
export interface FareDeps {
  passTo(roomId: string): Promise<string | null>;
  visit(room: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean>;
}
let deps: FareDeps | null = null;
export const initFares = (all: FareDeps): void => { deps = all; };

/** Where the player is: at which station, by its welcome room, or null while they are on their way, and is the ship that
 *  they are aboard in flight? */
export interface FaresAt extends Standing {
  station: string | null;
  isUnderWay: boolean;
}

// ── The boxes aboard ─────────────────────────────────────────────────────────

type Box = Crate & { label: CrateLabel & { fare: NonNullable<CrateLabel['fare']> } };
const isBox = (one: Crate | undefined): one is Box => one !== undefined && isFare(one.id) && one.label.fare !== undefined;
const isFull = (one: Crate | undefined): one is Box => isBox(one) && oreTotal(one.ore) > 0;
const isMine = ({ label }: Box): boolean => label.by.key === getIdentityPub();
const isForMe = ({ label: { fare } }: Box): boolean => fare.who.key === getIdentityPub();

/** (Not on a copy of the room from before, nor while they walk from one into the next.) */
const isIn = (room: string): boolean => roomStateHere() && room !== '' && buildRoomId() === room;
const boxesIn = (room: string): Box[] => (isIn(room) ? crates().filter(isFull) : []);
const boxOf = (lift: Lift): string => fareIdOf(lift.ship.room, { who: lift.who, lift: lift.entry.id });

/** Is what the driver asked for in the box, for a ride on the ship that the player is aboard? */
export function isPaid(lift: Lift): boolean {
  const box = isIn(lift.ship.room) ? crateOf(boxOf(lift)) : undefined;
  return lift.fare !== null && box !== undefined && box.ore[lift.fare.kind] >= lift.fare.units;
}
/** So much of what a driver asks for they have with them. */
export const hasWithThem = (fare: Fare): number => readPack()[fare.kind];

/** …with this on it, of what it says on the ride. */
const marked = (box: Box, { rode, there }: Pick<Box['label']['fare'], 'rode' | 'there'>): CrateLabel => {
  const { who, lift, at } = box.label.fare;
  return { ...box.label, fare: { who, lift, at, ...(rode && { rode }), ...(there && { there }) } };
};
/** Have they come to where they wanted to go, on this ship; or did the rider say so? */
const areThere = (box: Box, station: string | null): boolean => (box.label.fare.rode === true && box.label.fare.at === station) || (isMine(box) && dueNow().some(({ id, isOver }) => id === box.id && isOver));

function markBoxes({ roomId, station, isUnderWay }: FaresAt): void {
  for (const box of boxesIn(roomId).filter((one) => !one.label.fare.there && (isMine(one) || isForMe(one)))) {
    const { rode } = box.label.fare;
    if (areThere(box, station)) writeLabel(box.id, marked(box, { rode, there: true }));
    else if (isUnderWay && isMine(box) && !rode) writeLabel(box.id, marked(box, { rode: true }));
    // (They came out somewhere else. On the next flight the rider may not be aboard.)
    else if (rode && station !== null) writeLabel(box.id, marked(box, {}));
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
  goneSince.delete(id);
};

/** The rider says that they are there: the fare is the driver's, wherever the ship is. */
export function payAnyway(lift: Lift): void {
  keep(dueNow().map((one) => (one.id === boxOf(lift) ? { ...one, isOver: true } : one)));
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

const amount = (fare: Fare, units = fare.units): OreCount => ({ ...noOre(), [fare.kind]: units });
const missing = (fare: Fare, id: string): number => Math.max(0, fare.units - (crateOf(id)?.ore[fare.kind] ?? 0));

/** Put it in, all of it: it is what they said yes to. */
async function put(ride: Ride, lift: Lift, fare: Fare): Promise<void> {
  const [id, address] = [boxOf(lift), (await deps?.passTo(lift.ship.room).catch(() => null)) ?? ''];
  const isIn = await inTurn((): boolean => {
    const [now, units] = [Date.now(), missing(fare, id)];
    if (units === 0 || hasWithThem(fare) < units || isOnWith(lift.entry.id) !== true) return false;
    const label: CrateLabel = { by: me(), at: now, opens: [], fare: { who: { key: lift.who, name: lift.name }, lift: lift.entry.id, at: ride.to.at } };
    keep([...dueNow().filter((one) => one.id !== id), { id, ship: lift.ship.room, address, lift: lift.entry.id, since: now }]);
    return writeMove({ id, label }, 'in', amount(fare, units), { also: () => writeCrate(id, label) });
  });
  if (isIn === true) news.push(`🚕 Your fare, ${fareWords(fare)}, is in the fare box. ${lift.name} gets it as you arrive together.`);
}

const restWords = (rest: OreCount | Crate['ore']): string => (oreTotal(rest) > 0 ? ' That is full now, and the rest waits in the fare box.' : '');
const backWords = ({ took, rest }: OutOf): string => `🚕 You have ${oreList(took)} of your fare back in your pack.${restWords(rest)}`;

/** Take out what is theirs, back if the ride is off, or as the driver's by now. */
async function takeOut(box: Box): Promise<void> {
  const isBack = isMine(box) && !box.label.fare.there;
  const out = await takeAll(box.id, ({ label: { fare } }) => (fare?.there === true) !== isBack);
  if (typeof out === 'string' || oreTotal(out.took) === 0) return;
  news.push(isBack ? backWords(out) : `🚖 You have ${oreList(out.took)} from ${box.label.by.name} for the ride in your pack.${restWords(out.rest)}`);
  if (isBack && oreTotal(out.rest) === 0) forget(box);
}

/** What the ship's own record says of a box, once that has all that the player's pack ever put in and took out: null where
 *  nobody answers. */
async function look(one: Due, station: string | null): Promise<{ box?: Crate; count: ReturnType<typeof noCount> } | null> {
  const address = one.address || (await deps?.passTo(one.ship).catch(() => null));
  let seen: { box?: Crate; count: ReturnType<typeof noCount> } | null = null;
  const isSent = !!address && await deps!.visit({ roomId: one.ship, address }, (doc) => {
    const { pack, crates: known } = cratedAll();
    noteCrateCount(one.id, pack, known.get(one.id) ?? noCount(), doc);
    const find = (): Crate | undefined => cratesIn(doc).find(({ id }) => id === one.id);
    const box = find();
    if (isBox(box) && !box.label.fare.there && areThere(box, station)) writeLabel(one.id, marked(box, { ...box.label.fare, there: true }), doc);
    seen = { box: find(), count: crateCountOf(one.id, pack, doc) };
    return true;
  });
  return isSent ? seen : null;
}

/** Have it back from a ship that they aren't aboard. (It is in the pack first, as ever. Until that ship is known to have
 *  heard of it, it is told again.) */
async function fetchBack(one: Due, station: string | null): Promise<void> {
  const first = await look(one, station);
  if (!first) return;
  const { box, count } = first;
  if (!isFull(box) || box.label.fare.there) return forget(one);
  const took = await withPack((): OreCount | null => {
    const fits = thatFits(box.ore, packRoom());
    return oreTotal(fits) > 0 && moveCrated(box, one.ship, 'out', fits, () => count) ? fits : null;
  });
  if (!took) return;
  const rest = lessOre(box.ore, took);
  news.push(backWords({ took, rest }));
  if ((await look(one, station)) && oreTotal(rest) === 0) forget(one);
}

// ── Once a second ────────────────────────────────────────────────────────────

/** One thing at a time. */
let isBusy = false;
/** When a ship was tried last, and how often: again after so long, and then after twice as long each time. */
const tries = new Map<string, { at: number; times: number }>();
const AGAIN_MS = 30_000;
const MOST_DOUBLED = 6;
/** Since when the ship is not to be seen where they are. (As they walk ashore it isn't, for a moment.) */
const goneSince = new Map<string, number>();
const GONE_MS = 20_000;

function isDue(id: string, now: number): boolean {
  const { at, times } = tries.get(id) ?? { at: -Infinity, times: 0 };
  if (Math.abs(now - at) < AGAIN_MS * 2 ** Math.min(times - 1, MOST_DOUBLED)) return false;
  tries.set(id, { at: now, times: times + 1 });
  return true;
}

/** Is the ship gone that they were to be flown by? */
function isGone(one: Due, at: FaresAt, now: number): boolean {
  if (whereIs(one.ship, at, one.since) !== null) goneSince.delete(one.id);
  else if (!goneSince.has(one.id)) goneSince.set(one.id, now);
  return now - (goneSince.get(one.id) ?? now) >= GONE_MS;
}

/** What there is to do now for whoever is aboard… */
function jobAboard(at: FaresAt, now: number): (() => Promise<void>) | null {
  const room = packRoom();
  const boxes = boxesIn(at.roomId);
  const isBack = (box: Box): boolean => isMine(box) && !at.isUnderWay && isOnWith(box.label.fare.lift) === false;
  const box = room > 0 && boxes.find((one) => (one.label.fare.there ? isForMe(one) : isBack(one)));
  if (box) return () => takeOut(box);
  // (What is the driver's by now, or was, is no matter of theirs any more.)
  for (const one of dueNow()) if (one.ship === at.roomId && isIn(at.roomId)) {
    const mine = crateOf(one.id);
    if (!isFull(mine) || mine.label.fare.there) forget(one);
  }
  const [ride, lift] = [myRide(now), whoComes(now)];
  if (!ride || !lift?.fare || !isIn(lift.ship.room) || lift.ship.room !== at.roomId || at.station === ride.to.at) return null;
  const { fare } = lift;
  const units = missing(fare, boxOf(lift));
  if (units === 0) return null;
  if (hasWithThem(fare) >= units) return () => put(ride, lift, fare);
  tellOnce(`short ${lift.entry.id}`, `🚕 ${lift.name} asks for ${fareWords(fare)}, and you have ${hasWithThem(fare) || 'none'} with you. The fare box is empty, and they see that.`);
  return null;
}
/** …and for whoever isn't aboard any more. */
function jobAway(at: FaresAt, now: number): (() => Promise<void>) | null {
  if (at.roomId === '' || packRoom() === 0) return null;
  const one = dueNow().find((due) => due.ship !== at.roomId && (isGone(due, at, now) || isOnWith(due.lift) === false) && isDue(due.id, now));
  return one ? () => fetchBack(one, at.station) : null;
}

export function tendFares(at: FaresAt, now = Date.now()): string[] {
  // (Is the ride on? The board says that, also to a game that was started again since.)
  if (dueNow().length > 0) wantBoard();
  markBoxes(at);
  for (const { id, label } of boxesIn(at.roomId).filter((box) => isForMe(box) && !box.label.fare.there)) {
    tellOnce(`${id} ${label.at}`, `🚖 ${label.by.name} is aboard, and the fare is in the fare box: ${oreList(crateOf(id)!.ore)}. You get it as you arrive together.`);
  }
  const job = isBusy ? null : jobAboard(at, now) ?? jobAway(at, now);
  if (job) {
    isBusy = true;
    void job().catch((e: unknown) => console.warn('[rides] the fare is where it was:', e)).finally(() => { isBusy = false; });
  }
  const all = news;
  news = [];
  return all;
}

export function forgetFaresForTest(): void {
  [deps, news, isBusy, inMemory] = [null, [], false, null];
  told.clear();
  tries.clear();
  goneSince.clear();
}
