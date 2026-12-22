/**
 * 🏗️ Building a new module, step by step
 *
 * A new module used to stand at the end of its tube the moment it was asked
 * for. Dorkmo's ask (2026-12-22): it runs through building steps, the steps
 * take time (less with more construction robots), and the work goes only as
 * far as the building materials allow. The four steps are Dorkmo's four
 * pictures: the bare octagon frame, the docking rings and the floor grating,
 * the hull plates over insulation and pipes, and the finished module.
 *
 * A build starts at a door of the room and belongs to that room: its record,
 * the room's materials and its robots' labor are in the room's own doc
 * (moduleBuildDoc.ts). Labor is counted the way the Disassemble job counts it
 * (disassembly.ts): each robot keeps its own record, one labor hour is one
 * real minute of one robot's work on the orbital clock, and progress is a
 * pure function of the clock, so a build goes on while nobody is looking and
 * every player sees the same.
 *
 * What the materials allow is a ceiling on that labor (reachOf): a step with
 * half its beams at hand gets half way, and the robots wait there.
 *
 * Pure: no DOM, no docs. Pinned by moduleBuild.test.ts.
 */

import type { DisassemblyJob, DisassemblyJobRecord, DisassemblyWork } from './disassembly';
import { jobFromWork, laborMsFor, workedMs } from './disassembly';
import type { DoorPairing } from './doorsDoc';
import type { BuildNews } from './moduleBuildNews';

// ── Building materials ───────────────────────────────────────────────────────

export type MaterialKind = 'beam' | 'plate' | 'insulation' | 'copper';

/** A count of each building material. */
export type Materials = Record<MaterialKind, number>;

export interface MaterialInfo {
  kind: MaterialKind;
  icon: string;
  one: string;
  many: string;
}

export const MATERIALS: readonly MaterialInfo[] = [
  { kind: 'beam', icon: '🔩', one: 'steel beam', many: 'steel beams' },
  { kind: 'plate', icon: '🛡️', one: 'hull plate', many: 'hull plates' },
  { kind: 'insulation', icon: '🟫', one: 'insulation blanket', many: 'insulation blankets' },
  { kind: 'copper', icon: '🟠', one: 'copper pipe', many: 'copper pipes' },
];

const KINDS: readonly MaterialKind[] = MATERIALS.map((m) => m.kind);

export function noMaterials(): Materials {
  return { beam: 0, plate: 0, insulation: 0, copper: 0 };
}

/** One set of counts out of whatever `of` says for each kind. */
function eachKind(of: (kind: MaterialKind) => number): Materials {
  const out = noMaterials();
  for (const kind of KINDS) out[kind] = of(kind);
  return out;
}

export function addMaterialsTo(a: Materials, b: Materials): Materials {
  return eachKind((k) => a[k] + b[k]);
}

export function anyMaterials(m: Materials): boolean {
  return KINDS.some((k) => m[k] > 0);
}

/** "8 hull plates and 1 copper pipe"; '' for none at all. */
export function materialList(m: Materials): string {
  const parts = MATERIALS.filter((i) => m[i.kind] > 0).map((i) => `${m[i.kind]} ${m[i.kind] === 1 ? i.one : i.many}`);
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Most of one material a single count may say (peer-written numbers). */
export const MAX_MATERIAL = 1_000_000;

/** Shape guard: a set of counts crosses the room-doc trust boundary. Every
 *  kind is there, a whole number, and no kind this build does not know: a
 *  newer game's extra material would otherwise be left out of the sum. */
export function isMaterials(v: unknown): v is Materials {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  return Object.keys(m).every((k) => (KINDS as readonly string[]).includes(k))
    && KINDS.every((k) => Number.isInteger(m[k]) && (m[k] as number) >= 0 && (m[k] as number) <= MAX_MATERIAL);
}

// ── The steps ────────────────────────────────────────────────────────────────

/** What one step of one build takes. Kept in the build's own record: a build
 *  under way, and the materials a finished one used, stay what they were when
 *  a later version of the game tunes these numbers. */
export interface BuildStepCost {
  /** Labor hours: real minutes of one robot's work. */
  hours: number;
  needs: Materials;
}

export interface BuildStep extends BuildStepCost {
  name: string;
  /** What the robots do in it. */
  does: string;
}

const needs = (m: Partial<Materials>): Materials => ({ ...noMaterials(), ...m });

/** The standard module's steps. Together 48 labor hours, twice what taking
 *  the same module apart costs: 48 real minutes for one robot, 12 for four. */
export const BUILD_STEPS: readonly BuildStep[] = [
  { name: 'FRAME', does: 'welding the ribs and beams', hours: 12, needs: needs({ beam: 16 }) },
  { name: 'RINGS AND FLOOR', does: 'hanging the docking rings and laying the floor grating', hours: 8, needs: needs({ beam: 8, plate: 8 }) },
  { name: 'HULL AND WIRING', does: 'riveting hull plates over insulation, pipes and wires', hours: 16, needs: needs({ plate: 16, insulation: 8, copper: 8 }) },
  { name: 'FIT-OUT', does: 'closing the last plates and fitting portholes, boxes and the bellows', hours: 12, needs: needs({ plate: 8, copper: 8 }) },
];

/** The steps as a new build's record keeps them. */
export function standardSteps(): BuildStepCost[] {
  return BUILD_STEPS.map((s) => ({ hours: s.hours, needs: { ...s.needs } }));
}

export function stepName(step: number): string {
  return BUILD_STEPS[step]?.name ?? `STEP ${step + 1}`;
}

export function totalHours(steps: readonly Pick<BuildStepCost, 'hours'>[]): number {
  return steps.reduce((t, s) => t + s.hours, 0);
}

/** Everything the steps take together. */
export function billOf(steps: readonly BuildStepCost[]): Materials {
  return steps.reduce((t, s) => addMaterialsTo(t, s.needs), noMaterials());
}

/** All it takes to build one standard module. */
export function moduleBill(): Materials {
  return billOf(BUILD_STEPS);
}

const MAX_STEPS = 8;
const MAX_STEP_HOURS = 1000;

/** Shape guard for a record's steps (peer writes). */
export function isBuildSteps(v: unknown): v is BuildStepCost[] {
  return Array.isArray(v) && v.length > 0 && v.length <= MAX_STEPS && v.every((s: unknown) => {
    if (typeof s !== 'object' || s === null) return false;
    const c = s as Partial<BuildStepCost>;
    return typeof c.hours === 'number' && c.hours > 0 && c.hours <= MAX_STEP_HOURS
      && isMaterials(c.needs);
  });
}

// ── A build ──────────────────────────────────────────────────────────────────

/** An open build, as the room doc keeps it. It is gone once the module is
 *  joined to the door, or called off. */
export interface ModuleBuildRecord {
  /** The new module's room id: the build's own name too. */
  roomId: string;
  /** What it is to be (a room template's name): a label. */
  name: string;
  /** This room's door it is built from. */
  doorId: string;
  /** The connection the door gets when the module is done: its seed link, the
   *  tube or dock between them, and which of its walls faces us. */
  pairing: DoorPairing;
  steps: BuildStepCost[];
  startedAt: number;
  /** Labor hours the DEV menu waved through: as good as worked. */
  waived?: number;
}

/** How far the materials at hand let a build get. */
export interface BuildReach {
  /** Labor hours from the start. */
  hours: number;
  /** The step they give out in; steps.length when they last to the end. */
  step: number;
  /** What more that step needs. */
  short: Materials;
}

/**
 * The steps take their materials in order, and within a step in even amounts:
 * with half the beams the frame gets half way. So a step gets as far as its
 * scarcest material, and no later step starts before it is whole.
 */
export function reachOf(steps: readonly BuildStepCost[], have: Materials): BuildReach {
  let left = { ...have };
  let hours = 0;
  for (let i = 0; i < steps.length; i++) {
    const { needs: n, hours: h } = steps[i];
    const part = Math.min(1, ...KINDS.filter((k) => n[k] > 0).map((k) => left[k] / n[k]));
    hours += h * part;
    if (part < 1) return { hours, step: i, short: eachKind((k) => Math.max(0, n[k] - left[k])) };
    left = eachKind((k) => left[k] - n[k]);
  }
  return { hours, step: steps.length, short: noMaterials() };
}

/** The room's materials shared out: the oldest build takes what it still
 *  needs first, the next one what that leaves, so a build started later never
 *  holds up one under way. */
export function shareOut(stock: Materials, builds: readonly ModuleBuildRecord[]): Map<string, Materials> {
  let left = { ...stock };
  const out = new Map<string, Materials>();
  for (const b of builds) {
    const bill = billOf(b.steps);
    const have = eachKind((k) => Math.min(bill[k], left[k]));
    out.set(b.roomId, have);
    left = eachKind((k) => left[k] - have[k]);
  }
  return out;
}

/** Oldest first, the same order on every client. */
export function byAge(a: ModuleBuildRecord, b: ModuleBuildRecord): number {
  return a.startedAt - b.startedAt || (a.roomId < b.roomId ? -1 : a.roomId > b.roomId ? 1 : 0);
}

/** The robots' part of a build's first `hours` as a robot job: the same shape
 *  the Disassemble job counts, so the two count a robot's work alike. */
export function laborJob(b: ModuleBuildRecord, hours: number): DisassemblyJobRecord {
  return {
    roomId: b.roomId, name: b.name, doorId: b.doorId, laborHours: Math.max(0, hours - (b.waived ?? 0)),
    startedAt: b.startedAt, doneMs: 0, asOf: b.startedAt,
  };
}

/** Where some labor gets a build. */
export interface BuildProgress {
  /** The step under way; steps.length once all of them are done. */
  step: number;
  /** How much of that step is done, 0 to 1. */
  part: number;
  /** How much of the whole build is done, 0 to 1. */
  whole: number;
}

/** Labor this close to a step's end counts as its end: the robots' work is
 *  kept in milliseconds and a step's in hours. */
export const NEAR_HOURS = 1e-6;

export function progressAt(steps: readonly Pick<BuildStepCost, 'hours'>[], hours: number): BuildProgress {
  const total = totalHours(steps);
  let left = Math.min(total, Math.max(0, hours));
  const whole = left / total;
  for (let i = 0; i < steps.length; i++) {
    if (left < steps[i].hours - NEAR_HOURS) return { step: i, part: left / steps[i].hours, whole };
    left -= steps[i].hours;
  }
  return { step: steps.length, part: 0, whole: 1 };
}

/** What a build is doing.
 *  - `working`: robots are on it;
 *  - `materials`: it can get no further with the materials in the room;
 *  - `robots`: there is no construction robot to work on it;
 *  - `queued`: the room's robots are on another build;
 *  - `built`: all its labor is done and it waits to be joined to its door. */
export type BuildState = 'working' | 'materials' | 'robots' | 'queued' | 'built';

/** A build as read at one moment. */
export interface ModuleBuild {
  record: ModuleBuildRecord;
  state: BuildState;
  /** The robots at work on it (their charging docks), sorted. */
  crew: string[];
  progress: BuildProgress;
  /** The materials set aside for it, and how far they reach. */
  have: Materials;
  reach: BuildReach;
  /** Labor hours done, and how many of them by the last change to its crew:
   *  between two changes each robot adds an hour an hour. */
  hours: number;
  since: { at: number; hours: number };
}

export interface BuildFacts {
  have: Materials;
  /** Its robots' labor records. */
  work: Iterable<DisassemblyWork>;
  /** The room's construction robots that are not stopped. */
  robots: ReadonlySet<string>;
  now: number;
}

/** A build's labor job as far as its materials reach, with its crew. */
export function jobToReach(b: ModuleBuildRecord, reach: BuildReach, f: Pick<BuildFacts, 'work' | 'robots'>): DisassemblyJob {
  return jobFromWork(laborJob(b, reach.hours), f.work, f.robots);
}

/** Read one build. A robot counts as at work while its record says so and
 *  there is still something it can do: at the end of the materials it waits. */
export function readBuild(b: ModuleBuildRecord, f: BuildFacts): ModuleBuild {
  const reach = reachOf(b.steps, f.have);
  const job = jobToReach(b, reach, f);
  const hoursBy = (at: number) => (b.waived ?? 0) + workedMs(job, at) / laborMsFor(1);
  const hours = hoursBy(f.now);
  const progress = progressAt(b.steps, hours);
  const canGoOn = hours < reach.hours - NEAR_HOURS;
  const crew = canGoOn ? job.crew : [];
  const state: BuildState = progress.step >= b.steps.length ? 'built'
    : !canGoOn ? 'materials'
      : crew.length > 0 ? 'working'
        : f.robots.size === 0 ? 'robots' : 'queued';
  return { record: b, state, crew, progress, have: f.have, reach, hours, since: { at: job.asOf, hours: hoursBy(job.asOf) } };
}

// ── Words ────────────────────────────────────────────────────────────────────

const minutes = (hours: number, crew: number): number => Math.max(1, Math.ceil((laborMsFor(hours) / crew) / 60_000));

/** Percent done, never 100 before it is. */
export function percentDone(b: ModuleBuild): number {
  return b.state === 'built' ? 100 : Math.min(99, Math.floor(b.progress.whole * 100));
}

/** What more the build's stalled step needs; '' when it isn't stalled. */
export function shortList(b: ModuleBuild): string {
  return b.state === 'materials' ? materialList(b.reach.short) : '';
}

/** The build a room's robots are on, for the ones waiting their turn. */
export function busyWith(builds: readonly ModuleBuild[]): string | undefined {
  return builds.find((b) => b.state === 'working')?.record.name;
}

/** One line on where a build stands, for the door panel, the robot console
 *  and the station's BUILD list. `blocked` says why a built module can't be
 *  joined to its door yet; `busyWith` names the build its robots are on. */
export function buildStatusText(b: ModuleBuild, opts: { blocked?: string | null; busyWith?: string } = {}): string {
  switch (b.state) {
    case 'built':
      return opts.blocked ? `Built. Not joined to the door yet: ${opts.blocked}.` : 'Built. Joining it to the door.';
    case 'materials':
      return `Out of materials. This step needs ${shortList(b)} more.`;
    case 'robots':
      return 'No construction robot in this room to work on it.';
    case 'queued':
      return opts.busyWith ? `Waiting its turn: the robots are on ${opts.busyWith}.` : 'Waiting its turn.';
    case 'working':
      return workText(b.crew.length, b.reach.hours - b.hours, b.reach.step >= b.record.steps.length);
  }
}

/** A crew of `n` with `hours` of labor before them: to the end, or to where
 *  the materials give out. */
export function workText(n: number, hours: number, toEnd: boolean): string {
  const robots = `${n} robot${n === 1 ? '' : 's'} at work`;
  const min = minutes(hours, n);
  return toEnd ? `${robots}, about ${min} min to go.` : `${robots}. The materials last about ${min} min more.`;
}

/** All the labor hours of a build in the news. */
const newsHours = (n: BuildNews): number => n.steps.reduce((t, h) => t + h, 0);

/** The news of all a room's builds, oldest first, with its robots where they
 *  are by `now`: once they can get no further on one build they go on to the
 *  next in line, whether anyone is there or not (moduleBuildDoc.ts tendIn). */
export function movedOn(news: readonly BuildNews[], now: number): BuildNews[] {
  let free: Pick<BuildNews, 'crew' | 'asOf'> | null = null;
  return news.map((n) => {
    const left = Math.max(0, Math.min(newsHours(n), n.reach) - n.done);
    const on = n.crew === 0 && free && left > NEAR_HOURS ? { ...n, crew: free.crew, asOf: Math.max(free.asOf, n.asOf) } : n;
    if (on.crew === 0) return on;
    const out = on.asOf + laborMsFor(left) / on.crew;
    free = out <= now ? { crew: on.crew, asOf: out } : null;
    return on;
  });
}

/** Where a build at another module is by `now`, going by the news of it from
 *  `room` (movedOn), and a line on it. */
export function readNews(n: BuildNews, room: string, now: number): { progress: BuildProgress; percent: number; stalled: boolean; status: string } {
  const total = newsHours(n);
  const reach = Math.min(total, n.reach);
  const hours = Math.min(reach, n.done + (n.crew * Math.max(0, now - n.asOf)) / laborMsFor(1));
  const progress = progressAt(n.steps.map((h) => ({ hours: h })), hours);
  const built = progress.step >= n.steps.length;
  const working = n.crew > 0 && hours < reach - NEAR_HOURS;
  return {
    progress,
    percent: built ? 100 : Math.min(99, Math.floor(progress.whole * 100)),
    stalled: !built && !working,
    status: built ? `Built. It is joined to its door when someone who may build there is in ${room}.`
      : working ? workText(n.crew, reach - hours, reach >= total - NEAR_HOURS)
        : hours >= reach - NEAR_HOURS ? `Out of materials in ${room}.`
          : 'No robot is on it now.',
  };
}

/** What a construction robot last said: the build, where it stood, and what
 *  it was doing. */
export interface BuildAnnouncement {
  roomId: string;
  step: number;
  state: BuildState;
}

/** The line a crew robot says now, and what it has then said; null when it
 *  has said it already. It speaks as a step begins, and when the materials
 *  give out. */
export function buildAnnouncement(b: ModuleBuild, said: BuildAnnouncement | undefined): { text: string; said: BuildAnnouncement } | null {
  if (b.state !== 'working' && b.state !== 'materials') return null;
  const now: BuildAnnouncement = { roomId: b.record.roomId, step: b.progress.step, state: b.state };
  if (said && said.roomId === now.roomId && said.step === now.step && said.state === now.state) return null;
  const text = b.state === 'materials' ? `🏗️ Out of materials. I need ${shortList(b)} more.`
    : `🏗️ ${stepName(b.progress.step)}: ${BUILD_STEPS[b.progress.step]?.does ?? 'on to the next step'}.`;
  return { text, said: now };
}
