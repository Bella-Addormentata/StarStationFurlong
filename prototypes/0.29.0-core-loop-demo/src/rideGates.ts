/**
 * 🚪 The gates at both ends of a ride, and what opens them for the ship that comes (rideHandover.ts).
 *
 * As soon as a driver says that they come, the rider's game looks up a gate at each of the two stations, gives them a
 * pass to its module, and asks for the ones BY PERMISSION on their behalf: one of the rider's own takes that ship from
 * then on (gateAsk.ts), and another one's owner hears of it. The driver's game keeps the passes, puts the stations on
 * the list of its helms, and both flights into PLANS, for as long as the ride goes on.
 *
 * A pass is for good: a player who was given one can go in there from then on, whatever this game does. So the page
 * says so before the rider picks somebody (ridesPage.ts), and nothing here pretends to take it back.
 *
 * Once a second, by ridesApp.ts ridesNews. Pinned by rideGates.test.ts.
 */

import type * as Y from 'yjs';
import { dockPortsIn, gateAccessIn } from './doorPolicy';
import { readDoorFrom } from './doorsDoc';
import { gateAdmits } from './dockRules';
import { PLANS_MAX, hasPlan, listPlans, removePlan, savePlan } from './flightPlan';
import { leaveAsk, type GateAsked } from './gateAsk';
import type { GateRoom } from './gateLink';
import type { Lift, Ride, Stop } from './marketRides';
import { learnSummary, summaryToTell } from './planetSummary';
import { storageOf } from './playersHere';
import { gatesOf, handoverText, passOf, readHandover, seedOf, type GateEnd } from './rideHandover';
import { comingFor, handOver, handedOver, myRide, waitsForPasses, whoComes } from './ridesHere';
import { gatesAt } from './rideWays';
import { isBerthDoor, noteGatesInAtlas, ownValue, roomIdFromSeed } from './stationAtlas';
import { listStations, type StationRecord } from './stations';
import { planBetween, planTo } from './travelHere';

/** What main.ts does for it. */
export interface GateDeps {
  /** A pass to a module that another player can go by, or null. */
  passTo(roomId: string): Promise<string | null>;
  /** Change a module's record, over a line to it that is up for as long as that takes (gateLink.ts): true once it has
   *  the change. */
  visit(room: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean>;
  playerName(): string;
}
let deps: GateDeps | null = null;
export const initRideGates = (all: GateDeps): void => { deps = all; };

const stationAt = (at: string): StationRecord | undefined => listStations().find(({ welcomeRoomId }) => welcomeRoomId === at);

// ── Whoever is picked up ─────────────────────────────────────────────────────

/** Where that ship can dock at this station: a free gate that takes any ship first, and one BY PERMISSION last. */
function gateAt(station: StationRecord): { room: string; address: string; asks: boolean } | null {
  const rank = ({ access, occupied }: { access?: string; occupied?: boolean }): number => (access === 'pass' ? 2 : 0) + (occupied ? 1 : 0);
  const [gate] = gatesAt(station).sort((one, other) => rank(one) - rank(other));
  return gate ? { room: roomIdFromSeed(gate.address), address: gate.address, asks: gate.access === 'pass' } : null;
}

async function endAt({ at }: Stop, now: number): Promise<GateEnd | null> {
  const station = stationAt(at);
  const gate = station && gateAt(station);
  const seed = gate && ((await deps?.passTo(gate.room)) ?? gate.address);
  const pass = seed ? passOf(seed) : null;
  // (By the name that they see: a station that was named after it was first shared goes by its room's.)
  return station && pass ? { station: { ...summaryToTell(station, now), name: station.name }, pass } : null;
}

/** What this game does for whoever comes: by the offer and what it is, when it was tried last, and is it done? What isn't
 *  is tried again after so long. */
const tries = new Map<string, { at: number; isDone: boolean }>();
const AGAIN_MS = 30_000;
function isDue(key: string, now: number): boolean {
  const last = tries.get(key);
  if (last && (last.isDone || Math.abs(now - last.at) < AGAIN_MS)) return false;
  tries.set(key, { at: now, isDone: false });
  return true;
}

async function giveTo(lift: Lift, ride: Ride, now: number): Promise<void> {
  const [from, to] = await Promise.all([endAt(ride.from, now), endAt(ride.to, now)]);
  const text = from && to && handoverText({ from, to });
  if (text) handOver(text, lift);
}

/** The gate in this module that such a ship would dock at, as its own record has it: one that takes it already first. */
function doorFor(doc: Y.Doc, { ship, who }: Lift): string | undefined {
  // (A door with another module on it for good is no gate any more.)
  const ports = dockPortsIn(doc).map(({ doorId }) => ({ doorId, door: readDoorFrom(doc, doorId), access: gateAccessIn(doc, doorId, who, ship.room) }))
    .filter(({ door }) => !door?.paired || isBerthDoor(door))
    .sort((one, other) => Number(one.door?.paired ?? false) - Number(other.door?.paired ?? false));
  return (ports.find(({ access }) => gateAdmits(access, ship.room)) ?? ports.find(({ access }) => access.access === 'pass'))?.doorId;
}

async function askAt(stop: Stop, lift: Lift, key: string): Promise<void> {
  const station = stationAt(stop.at);
  const gate = station && gateAt(station);
  if (!gate?.asks || !deps) return;
  let said: Exclude<GateAsked, 'unheard'> = 'shut';
  const isSent = await deps.visit({ roomId: gate.room, address: gate.address }, (doc) => {
    const door = doorFor(doc, lift);
    if (door !== undefined) said = leaveAsk(doc, gate.room, door, lift.ship.room, Date.now(), { pub: lift.who, captain: lift.name, shipName: lift.ship.name });
    return true;
  });
  if (!isSent) return;
  tries.set(key, { at: 0, isDone: true });
  if ((said as GateAsked) === 'asked') news.push(`🚕 The gate at ${stop.name} docks ships BY PERMISSION only. Its owner was asked to let ${lift.name} dock.`);
  if ((said as GateAsked) === 'shut') news.push(`🚕 The gate at ${stop.name} is closed to ships now, so ${lift.name} can't dock there.`);
}

function tendRider(now: number): void {
  const [ride, lift] = [myRide(now), whoComes(now)];
  if (!ride || !lift) return;
  if (waitsForPasses(now) && isDue(`${lift.entry.id} passes`, now)) {
    void giveTo(lift, ride, now).catch((e: unknown) => console.warn('[rides] no passes to give:', e));
  }
  for (const stop of [ride.from, ride.to]) {
    const key = `${lift.entry.id} ${stop.at}`;
    if (isDue(key, now)) void askAt(stop, lift, key).catch((e: unknown) => console.warn('[rides] no answer from that gate:', e));
  }
}

// ── Whoever comes ────────────────────────────────────────────────────────────

const KEY = 'ssf-ride-gates';
const storage = storageOf();
/** The passes of so many modules are kept, the latest. */
const MOST_PASSES = 40;

/** What this computer has from its rides: passes, the ride that it has the last of them from, and the plans that it made
 *  for that. */
interface Kept {
  passes: Record<string, string>;
  lift: string;
  plans: string[];
}
function readKept(): Kept {
  try {
    const { passes, lift, plans } = Object(JSON.parse(storage.getItem(KEY) ?? 'null')) as Partial<Kept>;
    return { passes: { ...passes }, lift: String(lift ?? ''), plans: Array.isArray(plans) ? plans : [] };
  } catch {
    return { passes: {}, lift: '', plans: [] };
  }
}
let kept: Kept | null = null;
const keptNow = (): Kept => (kept ??= readKept());
function keep(next: Partial<Kept>): void {
  kept = { ...keptNow(), ...next };
  try {
    storage.setItem(KEY, JSON.stringify(kept));
  } catch { /* (It has them for as long as the game runs.) */ }
}

/** The pass to a module that a rider gave them. */
export const passFromRide = (roomId: string): string | undefined => ownValue(keptNow().passes, roomId);

/** Do they have what they need for the ride that they are on? */
export const hasPasses = (lift: Lift): boolean => keptNow().lift === lift.entry.id;
/** …and is the flight with their rider in PLANS? */
export function hasPlanFor({ to }: Pick<Lift, 'to'>): boolean {
  const there = stationAt(to);
  return !!there && !!planTo(there);
}

/** Put both flights into PLANS: the one to them, from where the ship is, if it is at a station, and the one with them.
 *  (What was there already they made themselves, and it stays, also where the list is full.) Which were put there. */
function planned({ from, to }: Ride, ship: StationRecord | null, now: number): string[] {
  const [there, on] = [stationAt(from.at), stationAt(to.at)];
  const pairs = [[ship, there], [there, on]];
  return pairs.flatMap(([start, end]) => {
    const plan = start && end ? planBetween(start, end, deps?.playerName() ?? '', now) : null;
    return plan && !hasPlan(plan.id) && listPlans().length < PLANS_MAX && savePlan(plan) ? [plan.id] : [];
  });
}

function tendDriver(now: number, ship: StationRecord | null): string[] {
  const { lift: last, plans } = keptNow();
  if (plans.length > 0 && comingFor(now)?.lift.entry.id !== last) {
    plans.forEach(removePlan);
    keep({ plans: [] });
  }
  const got = last === comingFor(now)?.lift.entry.id ? null : handedOver(now);
  const all = got && readHandover(got.text, got.ride, now);
  if (!all) return [];
  const passes = { ...keptNow().passes };
  for (const { station, pass } of [all.from, all.to]) {
    learnSummary(station, now);
    // (Last in the order, also where there was one.)
    delete passes[pass.room];
    passes[pass.room] = seedOf(pass);
  }
  // (No flight is planned before the passes are there: the list has the gates by them.)
  keep({ passes: Object.fromEntries(Object.entries(passes).slice(-MOST_PASSES)), lift: got.lift.entry.id });
  for (const { station, pass } of [all.from, all.to]) {
    // (They were in that module before it had the gate: what they saw there themselves would count.)
    const known = stationAt(station.welcomeRoomId);
    if (known && !gatesAt(known).some(({ address }) => roomIdFromSeed(address) === pass.room)) noteGatesInAtlas(pass.room, gatesOf(station));
  }
  keep({ plans: planned(got.ride, ship, now) });
  return [`🚖 ${got.ride.name} gave you passes to ${got.ride.from.name} and ${got.ride.to.name}.${hasPlanFor(got.lift) ? ' Where to fly is in PLANS on your phone.' : ''}`];
}

// ── Once a second ────────────────────────────────────────────────────────────

/** What there is to tell them, from what comes later. */
let news: string[] = [];

/** `ship`: the station where the ship is that they come with, or null while it flies, or if they aren't aboard. */
export function tendGates(ship: StationRecord | null, now = Date.now()): string[] {
  tendRider(now);
  const all = [...news, ...tendDriver(now, ship)];
  news = [];
  return all;
}

export function forgetRideGatesForTest(): void {
  [kept, news, deps] = [null, [], null];
  tries.clear();
}
