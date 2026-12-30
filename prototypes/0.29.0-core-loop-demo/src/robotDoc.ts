/**
 * 🤖 `robot` map binding — per-dock ROBOT ROUTINE config (#77 Phase C s3).
 *
 * The room doc carries a `robot` Y.Map. Each placed charging-dock's robot has a
 * configured routine (owner-programmed at the dock's console), keyed by the dock
 * item id: `cfg:<dockId>` → { routine }. Whole-value LWW; only the owner writes
 * it (the programming UI gates on canEditRoom). All clients read it so every
 * client runs each dock's robot the same way — behaviour is CONFIGURED, not
 * inferred from room contents.
 *
 * 🔌 Several robots can share a dock (Dorkmo 2026-12-29: "a robot that arrive
 * to charge puts their hand on the shoulder of the robot that is already
 * charging … that way we dont have to have a bunch of chargers"). A dock comes
 * with one robot, which goes by the dock's own id. A robot that belongs to
 * another dock than that has `bot:<robotId>` → { dock, since, ...what cfg:
 * would hold } in place of `cfg:<robotId>`: one that moved over, or one that
 * never had a dock of its own. A dock of '' is a robot that was sent away while
 * the dock it came with still stands, 🔧 or a dock that came without one. (A key
 * of its own, as a game from before this throws out the `cfg:` of a construction
 * robot with no dock by its name.)
 *
 * 🔧 A robot that was built here, at a dock's console, has `made:<robotId>` too:
 * who had it built, when its dock began on it, how long that takes, what it took of
 * the room's materials, and once it is, that it is ready (Made). It is one only as
 * long as it has both. What it took is out of the room's materials for just as long
 * (moduleBuildDoc.ts), so they are back however it went. The docks work by
 * themselves, one robot at a time each.
 *
 * Mirrors the casinoDoc / gamesDoc binding: REBIND PER JOIN from main.ts
 * (bindRobotDoc beside bindCasinoDoc), with an OFFLINE FALLBACK to a page-local
 * doc so a solo owner can still program robots.
 */

import * as Y from 'yjs';
import { asNamed } from './crates';
import type { Named } from './crates';
import { placeNow, withMeasure } from './floorPlanDoc';
import { placedFurnitureIn } from './furnitureDoc';
import { laborMsFor } from './labor';
import { isMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { MINED } from './ore';
import type { DugKind } from './ore';
import { movedScript } from './roomShift';

/** 🚀 'pilot' (robot pilot routes, design §2a): the Ship pilot routine. It holds
 *  no route: it makes the dock's robot ELIGIBLE to be named the ship's robot
 *  captain at the helm (shipPilot.ts), and while a running route names it the
 *  robot walks to the helm and the berth door and announces the timetable.
 *  Offered at the console only in a flight-capable module. An older client
 *  reads a config with an unknown routine as unprogrammed (isRobotConfig
 *  rejects it), so its copy of the robot serves drinks: it degrades, and
 *  nothing it reads is corrupted.
 *  🏗️ 'build': the room's construction robots. They work on whatever module is
 *  being built, taken apart or made longer or shorter here (moduleBuildDoc.ts),
 *  so the config names none.
 *  ⛏️ 'dig': the ship's mining robots, which dig for as long as the ship is
 *  among rocks with ore (robotDigDoc.ts). An older client's copy of one serves
 *  drinks. */
export type RobotRoutine = 'serve' | 'croupier' | 'idle' | 'custom' | 'coach' | 'dance' | 'pilot' | 'build' | 'dig' | 'load';

/** 🤖 #77C s4: one bounded step of an owner-authored routine (a chip list, NOT
 *  a DSL). The robot loops the list: walk to a spot, say a line, or pause. */
export type RobotStep =
  | { kind: 'goto'; x: number; z: number }
  | { kind: 'say'; text: string }
  | { kind: 'wait'; secs: number };

/** Hard cap on a custom script (keeps the synced record small + the loop cheap). */
export const MAX_SCRIPT_STEPS = 16;

export interface RobotConfig {
  routine: RobotRoutine;
  /** Only meaningful when routine === 'custom'. */
  script?: RobotStep[];
  /** 🤖 STOP/START (owner request): parked = the robot walks back to its dock and
   *  stands on it, OFF, overriding the routine. START (parked false/absent)
   *  resumes the routine. Independent of `routine` so it survives a routine edit. */
  parked?: boolean;
  /** ⛏️ The one ore a mining robot is after; any, without. Also independent of
   *  `routine`. */
  ore?: DugKind;
}

export const ROBOT_ROUTINES: readonly RobotRoutine[] = ['serve', 'croupier', 'idle', 'custom', 'coach', 'dance', 'pilot', 'build', 'dig', 'load'];

/** Human labels for the routine dropdown. */
export const ROUTINE_LABELS: Record<RobotRoutine, string> = {
  serve: 'Serve drinks',
  croupier: 'Table croupier',
  idle: 'Idle at dock',
  custom: 'Custom script',
  coach: '🏋️ Fitness coach',
  dance: '🎉 Party dancer',
  pilot: '🚀 Ship pilot',
  build: '🏗️ Construction',
  dig: '⛏️ Mining',
  load: '📦 Loader',
};

let boundDoc: Y.Doc | null = null;
let robotMap: Y.Map<unknown> | null = null;
const listeners = new Set<(mine: boolean) => void>();

function notify(mine: boolean): void {
  for (const listener of [...listeners]) {
    try {
      listener(mine);
    } catch (err) {
      console.error('[robot] listener threw during doc notify:', err);
    }
  }
}

function docAlive(): boolean {
  return (
    boundDoc !== null &&
    (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true
  );
}

export function bindRobotDoc(doc: Y.Doc): void {
  boundDoc = doc;
  const map = doc.getMap('robot');
  robotMap = map;
  map.observe((event) => notify(event.transaction.local));
  // 🏗️ A charging dock taken out of the layout ends the work of its construction
  // robots for good (releaseRemovedDocks).
  doc.getMap('furniture').observe((event) => releaseRemovedDocks(map, event));
  notify(false);
}

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive() || !robotMap) bindRobotDoc(new Y.Doc());
  return robotMap!;
}

/** Told of every change, and whether it is this game's own (`mine`). */
export function subscribeRobot(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Step guard — the script crosses the room-doc trust boundary (peer writes). */
export function isRobotStep(value: unknown): value is RobotStep {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as { kind?: unknown; x?: unknown; z?: unknown; text?: unknown; secs?: unknown };
  if (s.kind === 'goto') return Number.isFinite(s.x) && Number.isFinite(s.z);
  if (s.kind === 'say') return typeof s.text === 'string';
  if (s.kind === 'wait') return Number.isFinite(s.secs) && (s.secs as number) >= 0;
  return false;
}

/** A stored config, or null for anything else (peer writes). Taking a module
 *  apart was once a routine of its own; the construction robots do it now. An
 *  ore this version doesn't know is any. */
function asRobotConfig(value: unknown): RobotConfig | null {
  const c = value as (Omit<RobotConfig, 'routine'> & { routine?: unknown }) | null | undefined;
  const config = c?.routine === 'disassemble' ? { script: c.script, parked: c.parked, routine: 'build' } : value;
  if (!isRobotConfig(config)) return null;
  if (config.ore === undefined || MINED.some((o) => o.kind === config.ore)) return config;
  const { ore: _, ...rest } = config;
  return rest;
}

function isRobotConfig(value: unknown): value is RobotConfig {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Partial<RobotConfig>;
  if (
    typeof c.routine !== 'string' ||
    !(ROBOT_ROUTINES as readonly string[]).includes(c.routine)
  ) {
    return false;
  }
  if (c.script !== undefined) {
    if (!Array.isArray(c.script) || c.script.length > MAX_SCRIPT_STEPS) return false;
    if (!c.script.every(isRobotStep)) return false;
  }
  return c.parked === undefined || typeof c.parked === 'boolean';
}

/** 🏗️⛏️ Does what is kept of a robot have it at work on `routine`: set to
 *  that, and not stopped? */
export function configWorksOn(value: unknown, routine: RobotRoutine): boolean {
  const config = asRobotConfig(value);
  return config?.routine === routine && config.parked !== true;
}

/** Is this charging dock placed in the doc's layout? */
export function robotDockPlaced(doc: Y.Doc, dockId: string): boolean {
  return placedFurnitureIn(doc, dockId)?.kind === 'charging-dock';
}

// ── 🔌 Whose dock is whose ───────────────────────────────────────────────────

/** The most robots that one dock takes. */
export const MAX_AT_DOCK = 8;

const MAX_ID = 128;

/** Where a robot belongs that has no dock by its own name, or left that. */
type Berth = { dock: string; since: number };

function asBerth(value: unknown): Berth | null {
  const { dock, since } = (value ?? {}) as Partial<Berth>;
  if (typeof dock !== 'string' || dock.length > MAX_ID) return null;
  return { dock, since: Number.isFinite(since) ? since! : 0 };
}

/** What is kept of a robot, and where: under `bot:` with a dock of another
 *  name, or else under `cfg:`. */
function recordOf(map: Pick<Y.Map<unknown>, 'get'>, robotId: string): { key: string; value: unknown; berth: Berth | null } {
  const key = `bot:${robotId}`;
  const value = map.get(key);
  const berth = asBerth(value);
  return berth ? { key, value, berth } : { key: `cfg:${robotId}`, value: map.get(`cfg:${robotId}`), berth: null };
}

const dockOf = (map: Y.Map<unknown>, robotId: string): string => recordOf(map, robotId).berth?.dock ?? robotId;

/** The dock that a robot of this room belongs to, or null for one that was sent
 *  away. (Whether the dock still stands is not looked at.) */
export function robotHome(robotId: string): string | null {
  return dockOf(ensureMap(), robotId) || null;
}

/** Is there a robot by that name in the doc's room? Only while the dock that it
 *  belongs to stands there: what is kept of a robot can outlive its dock. */
export function robotIsIn(doc: Y.Doc, robotId: string): boolean {
  const dock = dockOf(doc.getMap('robot'), robotId);
  return dock !== '' && robotDockPlaced(doc, dock);
}

/** Most entries that a walk over the robots takes, whatever they hold: far more than a
 *  room's docks, so only a peer's junk reaches it. */
const MAX_ROBOT_MAP_SCAN = 1024;

// ── 🔧 Robots that were built here ───────────────────────────────────────────

/** What is kept of how a robot was built. A later version may keep more with it, and may
 *  have asked less for it than the recipe says (recipes.ts), of somebody who is good at it. */
export interface Made {
  /** Who had it built. */
  by: Named;
  /** When its dock began on it, or will: once it is done with the one before. */
  at: number;
  /** Labor hours that this takes (labor.ts). */
  hours: number;
  /** What it took of the room's materials, which is what it gives back. */
  took: Materials;
  /** It is ready: said by the first game that saw it so, as two computers may not agree on the time. */
  done?: boolean;
  /** 📈 It comes out broken, and does nothing until it is repaired (skills.ts). Nobody is told before it is `done`. */
  broken?: boolean;
  /** 📈 It counted for the skill of who had it built. */
  counted?: boolean;
}

/** What the names of robots that were built begin with. */
const BUILT = 'built-';
const madeKey = (robotId: string): string => `made:${robotId}`;
/** Most hours that a peer's record may say. */
const MAX_HOURS = 1000;

function asMade(value: unknown): Made | null {
  const { by, at, hours, took, done, broken, counted } = (value ?? {}) as Partial<Record<keyof Made, unknown>>;
  if (!isMaterials(took) || !Number.isFinite(at) || !Number.isFinite(hours) || (hours as number) <= 0 || (hours as number) > MAX_HOURS) return null;
  return { by: asNamed(by) ?? { key: '', name: 'Somebody' }, at: at as number, hours: hours as number, took, ...(done === true && { done }), ...(broken === true && { broken }), ...(counted === true && { counted }) };
}

/** Is it there to work? One that came with a dock always was. */
function isReady(map: Pick<Y.Map<unknown>, 'get'>, robotId: string): boolean {
  const made = asMade(map.get(madeKey(robotId)));
  return !made || (made.done === true && !made.broken);
}

/** When a robot is ready, by the clock. */
export const readyAt = ({ at, hours }: Pick<Made, 'at' | 'hours'>): number => at + laborMsFor(hours);

/** How a robot of this room was built, or is being built (`done` is not there yet). Null for one
 *  that came with a dock. */
export const madeOf = (robotId: string): Made | null => asMade(ensureMap().get(madeKey(robotId)));
export const isBeingBuilt = (robotId: string): boolean => !isReady(ensureMap(), robotId);
/** 📈 It is done, and came out broken: it stays in the frame that it was built in. */
export const isBroken = ({ done, broken }: Pick<Made, 'done' | 'broken'>): boolean => done === true && broken === true;

/** 📈 Somebody repaired it: it is ready. */
export function mended(robotId: string): void {
  const map = ensureMap();
  const { broken, ...made } = (map.get(madeKey(robotId)) ?? {}) as Made;
  if (broken) map.set(madeKey(robotId), made);
}

/** 📈 The robots that this player had built here, and that are done, count for their skill: each once, so they are
 *  marked. How those were built. */
export function countBuilt(by: string): Made[] {
  const map = ensureMap();
  const done = builtIn(map.doc!).robots.filter(({ made }) => made.done && !made.counted && made.by.key === by);
  if (done.length > 0) map.doc!.transact(() => { for (const { id } of done) noteMade(map, id, { counted: true }); });
  return done.map(({ made }) => made);
}

/** The robots that were built in this room, and those that still are, by any room's doc. `partial`:
 *  there is more in it than one walk takes, so there may be others. */
export function builtIn(doc: Y.Doc): { robots: Array<{ id: string; dock: string; made: Made }>; partial: boolean } {
  const map = doc.getMap('robot');
  const robots: Array<{ id: string; dock: string; made: Made }> = [];
  let scanned = 0;
  for (const [key, value] of map.entries()) {
    if (++scanned > MAX_ROBOT_MAP_SCAN) return { robots, partial: true };
    if (!key.startsWith('made:')) continue;
    const id = key.slice(5);
    const [made, dock] = [asMade(value), asBerth(map.get(`bot:${id}`))?.dock];
    if (made && dock) robots.push({ id, dock, made });
  }
  return { robots, partial: false };
}

/** Write something else about how a robot is built, and leave the rest of it as it is. */
const noteMade = (map: Y.Map<unknown>, robotId: string, is: Partial<Made>): void => {
  map.set(madeKey(robotId), { ...(map.get(madeKey(robotId)) as Made), ...is });
};

/** A dock begins on a robot, or will once it is done with those before it. False where it has as many
 *  as it takes. (What it takes of the room's materials: moduleBuildDoc.ts startRobot.) */
export function buildRobotAt(dockId: string, made: Omit<Made, 'at' | 'done' | 'counted'>, now = Date.now()): boolean {
  const map = ensureMap();
  const there = robotsAtDock(dockId);
  if (there.length >= MAX_AT_DOCK) return false;
  const before = there.flatMap((id) => madeOf(id) ?? []).filter(({ done }) => !done);
  const id = `${BUILT}${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  map.doc!.transact(() => {
    map.set(`bot:${id}`, { dock: dockId, since: now } satisfies Berth);
    map.set(madeKey(id), { ...made, at: Math.max(now, ...before.map(readyAt)) } satisfies Made);
  });
  return true;
}

/** Say of the robots that are ready by now that they are: in any room's doc, by whoever keeps that
 *  (also with nobody there: gateKeeper.ts). Was there one? */
export function finishRobotsIn(doc: Y.Doc, now = Date.now()): boolean {
  const ready = builtIn(doc).robots.filter(({ made }) => !made.done && readyAt(made) <= now);
  if (ready.length > 0) doc.transact(() => { for (const { id } of ready) noteMade(doc.getMap('robot'), id, { done: true }); });
  return ready.length > 0;
}

/** Keep the records of the robots that are built here, once a second (main.ts), and never on a copy of
 *  the room from before: those that are ready; those that waited for one which is no longer to be
 *  built; and what is left of a robot that one game took apart while another wrote something of it. */
export function tendRobots(now = Date.now()): void {
  const map = ensureMap();
  finishRobotsIn(map.doc!, now);
  const { robots, partial } = builtIn(map.doc!);
  const sooner: Array<[id: string, at: number]> = [];
  const free = new Map<string, number>();
  for (const { id, dock, made } of robots.filter((r) => !r.made.done).sort((a, b) => a.made.at - b.made.at || (a.id < b.id ? -1 : 1))) {
    const at = Math.min(made.at, free.get(dock) ?? now);
    if (at < made.at) sooner.push([id, at]);
    free.set(dock, Math.max(free.get(dock) ?? now, readyAt({ ...made, at })));
  }
  const left = partial ? [] : [...map.keys()].filter((key) => (
    key.startsWith('made:') ? !asBerth(map.get(`bot:${key.slice(5)}`))?.dock : key.startsWith(`bot:${BUILT}`) && !map.has(madeKey(key.slice(4)))));
  if (sooner.length + left.length === 0) return;
  map.doc!.transact(() => {
    for (const [id, at] of sooner) noteMade(map, id, { at });
    for (const key of left) map.delete(key);
  });
}

/** DEV menu: the robots that are being built here are ready. False when none is. */
export function skipRobotBuild(): boolean {
  const map = ensureMap();
  const { robots } = builtIn(map.doc!);
  map.doc!.transact(() => { for (const { id, made } of robots) if (!made.done) noteMade(map, id, { done: true }); });
  return robots.some(({ made }) => !made.done);
}

/** The robots of each of these docks: first the one that came with it, then
 *  the others in the order that they came. */
export function robotsAt(dockIds: readonly string[]): Map<string, string[]> {
  const map = ensureMap();
  const others = new Map<string, Array<{ id: string; since: number }>>(dockIds.map((dock) => [dock, []]));
  let scanned = 0;
  for (const [key, value] of map.entries()) {
    if (++scanned > MAX_ROBOT_MAP_SCAN) break;
    const berth = key.startsWith('bot:') ? asBerth(value) : null;
    if (berth) others.get(berth.dock)?.push({ id: key.slice(4), since: berth.since });
  }
  return new Map([...others].map(([dock, came]) => [dock, [
    ...(dockOf(map, dock) === dock ? [dock] : []),
    ...came.filter(({ id }) => id !== dock).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1)).map(({ id }) => id),
  ].slice(0, MAX_AT_DOCK)]));
}

export const robotsAtDock = (dockId: string): string[] => robotsAt([dockId]).get(dockId)!;

/** Have a robot charge at another dock from now on. It keeps its name, and with
 *  that its job and all that is counted of it. False where that dock is full, or
 *  🔧 the robot isn't ready. */
export function moveRobot(robotId: string, dockId: string, now = Date.now()): boolean {
  const map = ensureMap();
  const { value, berth } = recordOf(map, robotId);
  if ((berth?.dock ?? robotId) === dockId) return true;
  if (!isReady(map, robotId) || robotsAtDock(dockId).length >= MAX_AT_DOCK) return false;
  const { dock: _, since: __, ...kept } = (value ?? {}) as Record<string, unknown>;
  map.doc!.transact(() => {
    if (dockId === robotId) {
      map.delete(`bot:${robotId}`);
      if (asRobotConfig(kept)) map.set(`cfg:${robotId}`, kept);
    } else {
      map.set(`bot:${robotId}`, { ...kept, dock: dockId, since: now } satisfies Berth);
      map.delete(`cfg:${robotId}`);
    }
  });
  return true;
}

/** This dock comes without a robot of its own. Said before it is put down. */
export function leaveDockEmpty(dockId: string, now = Date.now()): void {
  ensureMap().set(`bot:${dockId}`, { dock: '', since: now } satisfies Berth);
}

/** 🛠️ And so does one that a player unpacks out of its box (movesDoc.ts), in any room's doc: once, however often
 *  that is written down again. */
export function unpackedEmpty(doc: Y.Doc, dockId: string, now = Date.now()): void {
  const map = doc.getMap('robot');
  if (!map.has(`bot:${dockId}`)) map.set(`bot:${dockId}`, { dock: '', since: now } satisfies Berth);
}

/** Send a robot away for good, with what it is set to. Its dock stays. (🔧 One that was
 *  built is taken apart: what it took is back among the room's materials, moduleBuildDoc.ts.) */
export function sendRobotAway(robotId: string): void {
  const map = ensureMap();
  clearIn(map, robotId); // on its own: its crew counts its work while it still belongs here
  if (robotDockPlaced(map.doc!, robotId)) leaveDockEmpty(robotId);
  else map.doc!.transact(() => forget(map, robotId));
}

/** Nothing is left of a robot that shared a dock. */
function forget(map: Y.Map<unknown>, robotId: string): void {
  for (const key of [`bot:${robotId}`, madeKey(robotId)]) map.delete(key);
}

/** 🏗️ The robots at work on `routine` whose docks are placed, in any room's
 *  doc: one bounded walk of the map. (🔧 One that is still being built can be
 *  set to something, and is at work on that as soon as it is ready.) */
export function robotsWorkingOn(doc: Y.Doc, routine: RobotRoutine): Set<string> {
  const out = new Set<string>();
  const map = doc.getMap('robot');
  let scanned = 0;
  for (const [key, value] of map.entries()) {
    if (++scanned > MAX_ROBOT_MAP_SCAN) break;
    if (!/^(cfg|bot):/.test(key) || !configWorksOn(value, routine)) continue;
    const robotId = key.slice(4);
    if (recordOf(map, robotId).key === key && robotIsIn(doc, robotId) && isReady(map, robotId)) out.add(robotId);
  }
  return out;
}

/** 🏗️ The robots that a change of the room's `robot` map put to `routine`, 🔧 as
 *  they were ready or were set to it, and those that it took off that. */
export function robotsPutTo(routine: RobotRoutine, event: Y.YMapEvent<unknown>): { joined: string[]; left: string[] } {
  const { keys } = event.changes;
  const before = { get: (key: string): unknown => (keys.has(key) ? keys.get(key)!.oldValue : event.target.get(key)) };
  const robots = new Set([...keys.keys()].filter((key) => /^(cfg|bot|made):/.test(key)).map((key) => key.slice(key.indexOf(':') + 1)));
  const [joined, left]: string[][] = [[], []];
  for (const id of robots) {
    const works = (map: Pick<Y.Map<unknown>, 'get'>): boolean => configWorksOn(recordOf(map, id).value, routine) && isReady(map, id);
    const [was, is] = [works(before), works(event.target)];
    if (was !== is) (is ? joined : left).push(id);
  }
  return { joined, left };
}

/** What a robot is set to, or null if never programmed (defaults apply). */
export function readRobotConfig(robotId: string): RobotConfig | null {
  const map = ensureMap();
  const { value, berth } = recordOf(map, robotId);
  const config = asRobotConfig(value);
  if (!config) return null;
  const kept = config.script ? placeNow(map.doc!, config, (c, by) => ({ ...c, script: movedScript(c.script!, by) })) : config;
  if (!berth) return kept;
  const { dock: _, since: __, ...own } = kept as RobotConfig & Berth;
  return own;
}

/** The same in any room's doc, without its script. */
export function robotConfigIn(doc: Y.Doc, robotId: string): RobotConfig | null {
  return asRobotConfig(recordOf(doc.getMap('robot'), robotId).value);
}

/** Owner-only in practice (the programming UI gates on canEditRoom). */
export function writeRobotConfig(robotId: string, config: RobotConfig): void {
  const map = ensureMap();
  const { key, berth } = recordOf(map, robotId);
  map.set(key, { ...(config.script ? withMeasure(map.doc!, config) : config), ...berth });
}

/** Drop what a robot is set to. It belongs where it did. */
export function clearRobotConfig(robotId: string): void {
  clearIn(ensureMap(), robotId);
}

function clearIn(map: Y.Map<unknown>, robotId: string): void {
  const { key, berth } = recordOf(map, robotId);
  if (berth) map.set(key, berth);
  else map.delete(key);
}

// ── 🏗️⛏️ A construction or mining robot and its dock ──────────────────────────

/** Is this a robot whose time is counted (labor.ts, robotDig.ts)? Its config
 *  goes with its dock, or the same dock put back later would count as having
 *  worked all the while. */
export function keepsHours(config: RobotConfig | null): boolean {
  return config?.routine === 'build' || config?.routine === 'dig';
}

/** The robots whose dock is one of these, by a walk of the whole map: one
 *  behind a peer's junk would otherwise never be let go. */
function belongingTo(map: Y.Map<unknown>, isOne: (dockId: string) => boolean): string[] {
  const robots = new Set<string>();
  for (const key of map.keys()) {
    if (!/^(cfg|bot):/.test(key)) continue;
    const id = key.slice(4);
    const dock = dockOf(map, id);
    if (dock !== '' && isOne(dock)) robots.add(id);
  }
  return [...robots];
}

/**
 * These docks are leaving the room, or are gone. A construction or mining
 * robot's config goes with its dock. So does everything of a robot that shared
 * it: a dock comes back from the inventory under another name. What the one
 * that came with a dock is set to otherwise stays, as ever. `mayReturn`: the
 * dock may be put back, so the others still belong there.
 */
function letGo(map: Y.Map<unknown>, isOne: (dockId: string) => boolean, mayReturn = false): void {
  const robots = belongingTo(map, isOne).filter((id) => {
    const { berth, value } = recordOf(map, id);
    return (berth && !mayReturn) || keepsHours(asRobotConfig(value));
  });
  if (robots.length === 0) return;
  // First what they are set to: a crew counts the work of one that leaves it
  // while it still belongs here (moduleBuildDoc.ts robotsChangedIn).
  map.doc!.transact(() => { for (const id of robots) clearIn(map, id); });
  if (!mayReturn) map.doc!.transact(() => { for (const id of robots) forget(map, id); });
}

/** A dock is about to be taken out of the room here: its robots leave their
 *  crews while it still stands, so the work they did is kept. */
export function releaseDock(dockId: string): void {
  letGo(ensureMap(), (id) => id === dockId);
}

/**
 * A charging dock taken out of the room's layout by a write that didn't
 * release its robots first (an older client's, or a peer's: this build's
 * REMOVE and templates do, releaseDock): every client in the room sees the
 * removal and drops a construction or mining robot's config, so it leaves the
 * crew for good. Its labor since its last record goes with it (the crews
 * count robots with a placed dock only, moduleBuildDoc.ts and robotDigDoc.ts), and the
 * same dock put back later comes back unprogrammed, instead of rejoining the
 * crew as if it had worked all the time it was gone. A dock moved, or kept by
 * a write that replaces the layout, never left: it stays on the job. (✍️ Where
 * nobody signed for the removal, the games put the dock back within seconds,
 * roomChangesDoc.ts: 🔌 so the robots that share it still belong to it.) A removal
 * no client of this build saw is caught when one next comes into the room
 * (releaseOrphanedDocks). (A removal and a return made while no client of
 * this build was in the room leave the config as it was.)
 */
function releaseRemovedDocks(map: Y.Map<unknown>, event: Y.YMapEvent<unknown>): void {
  const doc = map.doc;
  if (!doc) return;
  const gone = new Set<string>();
  event.changes.keys.forEach((change, dockId) => {
    if (change.action === 'add') return;
    if ((change.oldValue as { kind?: unknown } | null | undefined)?.kind !== 'charging-dock') return;
    if (change.action === 'update' && robotDockPlaced(doc, dockId)) return;
    gone.add(dockId);
  });
  if (gone.size > 0) letGo(map, (id) => gone.has(id), true);
}

/**
 * The room's state has arrived (main.ts calls this once a visit, when it
 * has, however late): the config of a construction or mining robot whose dock
 * is not in the layout lost its dock while no client of this build was there
 * to see it go, so no removal ever released it. Its robot leaves the crew for
 * good now, so the same dock put back later starts unprogrammed, as after a
 * removal seen (releaseRemovedDocks), instead of its old record crediting all
 * the time it was gone. It runs once a visit, so the walk is its whole cost.
 */
export function releaseOrphanedDocks(): void {
  const map = ensureMap();
  const doc = map.doc;
  if (doc) letGo(map, (id) => !robotDockPlaced(doc, id));
}

// Console verification handle (the __ssfCasino precedent). Guarded: the
// module is also imported where there is no window (roomTemplates under
// vitest configures a template's docks through it).
if (typeof window !== 'undefined') {
  (window as unknown as { __ssfRobot: unknown }).__ssfRobot = {
    readRobotConfig,
    writeRobotConfig,
    clearRobotConfig,
    robotsAtDock,
    moveRobot,
    madeOf,
  };
}
