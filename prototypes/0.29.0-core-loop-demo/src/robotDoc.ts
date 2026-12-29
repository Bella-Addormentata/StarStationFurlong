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
 * Mirrors the casinoDoc / gamesDoc binding: REBIND PER JOIN from main.ts
 * (bindRobotDoc beside bindCasinoDoc), with an OFFLINE FALLBACK to a page-local
 * doc so a solo owner can still program robots.
 */

import * as Y from 'yjs';
import { placeNow, withMeasure } from './floorPlanDoc';
import { placedFurnitureIn } from './furnitureDoc';
import { ORES } from './ore';
import type { OreKind } from './ore';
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
  ore?: OreKind;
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
  // 🏗️ A charging dock taken out of the layout ends its construction robot's
  // work for good (releaseRemovedDocks).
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
  if (config.ore === undefined || ORES.some((o) => o.kind === config.ore)) return config;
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

/** 🏗️⛏️ Does a stored config have its robot at work on `routine`: set to it,
 *  and not stopped? */
export function configWorksOn(value: unknown, routine: RobotRoutine): boolean {
  const config = asRobotConfig(value);
  return config?.routine === routine && config.parked !== true;
}

/** Is this charging dock placed in the doc's layout? Only then is there a
 *  robot: a config can outlive its dock. */
export function robotDockPlaced(doc: Y.Doc, dockId: string): boolean {
  return placedFurnitureIn(doc, dockId)?.kind === 'charging-dock';
}

/** Most entries robotsWorkingOn walks, whatever they hold: far more than a
 *  room's docks, so only a peer's junk reaches it. */
const MAX_ROBOT_MAP_SCAN = 1024;

/** 🏗️ The placed docks whose robots are at work on `routine`, in any room's
 *  doc: one bounded walk of the map. */
export function robotsWorkingOn(doc: Y.Doc, routine: RobotRoutine): Set<string> {
  const out = new Set<string>();
  let scanned = 0;
  for (const [key, value] of doc.getMap('robot').entries()) {
    if (++scanned > MAX_ROBOT_MAP_SCAN) break;
    if (!key.startsWith('cfg:') || !configWorksOn(value, routine)) continue;
    const dockId = key.slice(4);
    if (robotDockPlaced(doc, dockId)) out.add(dockId);
  }
  return out;
}

/** The dock's configured routine, or null if never programmed (defaults apply). */
export function readRobotConfig(dockId: string): RobotConfig | null {
  const map = ensureMap();
  const config = asRobotConfig(map.get(`cfg:${dockId}`));
  if (!config?.script) return config;
  return placeNow(map.doc!, config, (c, by) => ({ ...c, script: movedScript(c.script!, by) }));
}

/** The same in any room's doc, without its script. */
export function robotConfigIn(doc: Y.Doc, dockId: string): RobotConfig | null {
  return asRobotConfig(doc.getMap('robot').get(`cfg:${dockId}`));
}

/** Owner-only in practice (the programming UI gates on canEditRoom). */
export function writeRobotConfig(dockId: string, config: RobotConfig): void {
  const map = ensureMap();
  map.set(`cfg:${dockId}`, config.script ? withMeasure(map.doc!, config) : config);
}

/** Drop a dock's config (its dock was removed). */
export function clearRobotConfig(dockId: string): void {
  ensureMap().delete(`cfg:${dockId}`);
}

// ── 🏗️⛏️ A construction or mining robot and its dock ──────────────────────────

/** Is this a robot whose time is counted (labor.ts, robotDig.ts)? Its config
 *  goes with its dock, or the same dock put back later would count as having
 *  worked all the while. */
export function keepsHours(config: RobotConfig | null): boolean {
  return config?.routine === 'build' || config?.routine === 'dig';
}

/**
 * A charging dock taken out of the room's layout by a write that didn't
 * release its robot first (an older client's, or a peer's: this build's
 * REMOVE and templates release it): every client in the room sees the
 * removal and drops a construction or mining robot's config, so it leaves the
 * crew for good. Its labor since its last record goes with it (the crews
 * count placed docks only, moduleBuildDoc.ts and robotDigDoc.ts), and the
 * same dock put back later comes back unprogrammed, instead of rejoining the
 * crew as if it had worked all the time it was gone. A dock moved, or kept by
 * a write that replaces the layout, never left: it stays on the job. A removal
 * no client of this build saw is caught when one next comes into the room
 * (releaseOrphanedDocks). (A removal and a return made while no client of
 * this build was in the room leave the config as it was.)
 */
function releaseRemovedDocks(map: Y.Map<unknown>, event: Y.YMapEvent<unknown>): void {
  const doc = map.doc;
  if (!doc) return;
  const gone: string[] = [];
  event.changes.keys.forEach((change, dockId) => {
    if (change.action === 'add') return;
    if ((change.oldValue as { kind?: unknown } | null | undefined)?.kind !== 'charging-dock') return;
    if (change.action === 'update' && robotDockPlaced(doc, dockId)) return;
    if (keepsHours(asRobotConfig(map.get(`cfg:${dockId}`)))) gone.push(dockId);
  });
  if (gone.length > 0) release(doc, map, gone);
}

/**
 * The room's state has arrived (main.ts calls this once a visit, when it
 * has, however late): the config of a construction or mining robot whose dock
 * is not in the layout lost its dock while no client of this build was there
 * to see it go, so no removal ever released it. Its robot leaves the crew for
 * good now, so the same dock put back later starts unprogrammed, as after a
 * removal seen (releaseRemovedDocks), instead of its old record crediting all
 * the time it was gone. Unlike robotsWorkingOn, this walks the whole map: a
 * config behind a peer's junk would otherwise never be released. It runs once
 * a visit, so the walk is its whole cost.
 */
export function releaseOrphanedDocks(): void {
  const map = ensureMap();
  const doc = map.doc;
  if (!doc) return;
  const gone: string[] = [];
  for (const [key, value] of map.entries()) {
    if (key.startsWith('cfg:') && keepsHours(asRobotConfig(value)) && !robotDockPlaced(doc, key.slice(4))) gone.push(key.slice(4));
  }
  if (gone.length > 0) release(doc, map, gone);
}

function release(doc: Y.Doc, map: Y.Map<unknown>, dockIds: readonly string[]): void {
  doc.transact(() => {
    for (const dockId of dockIds) map.delete(`cfg:${dockId}`);
  });
}

// Console verification handle (the __ssfCasino precedent). Guarded: the
// module is also imported where there is no window (roomTemplates under
// vitest configures a template's docks through it).
if (typeof window !== 'undefined') {
  (window as unknown as { __ssfRobot: unknown }).__ssfRobot = {
    readRobotConfig,
    writeRobotConfig,
    clearRobotConfig,
  };
}
