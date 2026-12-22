/**
 * 🔧 The construction robots' labor, on the orbital clock
 *
 * Work on a module takes labor hours (Dorkmo's pick, 2026-10-03), and the
 * clock runs 60x: one labor hour is one real minute of one robot's work, and
 * more robots on a job finish it sooner.
 *
 * A job stores neither its crew nor its progress. Each robot keeps a record
 * of its own of the labor it did on the job, written when that robot starts
 * or stops working on it, or settled when the labor ran out (laborRanOut),
 * and the job's progress is the sum of them. So two clients changing two
 * robots at once never write the same value, and neither can credit one robot
 * with time that only the other knew it spent stopped. Progress is a pure
 * function of the clock: each robot's labor as of its last record, plus the
 * time the working ones have worked since, so the clock is never read
 * backwards and nothing has to be written while the robots simply work.
 *
 * moduleBuild.ts has the jobs, moduleBuildDoc.ts keeps the records.
 *
 * Pure: no DOM, no docs. Pinned by labor.test.ts.
 */

import { realMsFor } from './orbits';

/** Most robots that work on one job at once (a room holds few docks). */
export const MAX_CREW = 16;

const MAX_ID = 128;

/** A job as far as labor goes: a module's (or part of it), and when it was
 *  begun, so a later job on the same module counts none of this one's. */
export interface LaborJob {
  /** The module's room id, and which part of it (moduleBuild.ts siteOf). */
  roomId: string;
  startedAt: number;
  laborHours: number;
}

/** One robot's labor on one job, as the room doc stores it: what it had done
 *  as of `asOf`, and whether it has been working since. */
export interface Labor {
  roomId: string;
  /** The robot's charging dock. */
  dockId: string;
  /** The `startedAt` of the job it was done on. */
  startedAt: number;
  /** Labor done as of `asOf`, in real ms of this robot's work. */
  ms: number;
  asOf: number;
  /** Working since `asOf`. */
  working: boolean;
}

/** A job as read (readLabor): the labor its robots had done as of `asOf`, and
 *  the ones working on it since, sorted. */
export interface LaborRead extends LaborJob {
  doneMs: number;
  asOf: number;
  crew: string[];
}

/** Real ms one robot works for `hours` labor hours (the orbital clock). */
export function laborMsFor(hours: number): number {
  return realMsFor(hours * 3600);
}

const isId = (v: unknown, max = MAX_ID): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Shape guard for a robot's record (peer writes). A robot can't have worked
 *  longer than its job has been open. */
export function isLabor(v: unknown): v is Labor {
  if (typeof v !== 'object' || v === null) return false;
  const w = v as Partial<Labor>;
  return isId(w.roomId, 2 * MAX_ID) && isId(w.dockId)
    && isTime(w.startedAt) && isTime(w.ms) && isTime(w.asOf)
    && w.ms <= w.asOf - w.startedAt
    && typeof w.working === 'boolean';
}

/** The labor the job takes, in real ms of one robot's work. */
export function jobLaborMs(job: Pick<LaborJob, 'laborHours'>): number {
  return laborMsFor(job.laborHours);
}

/** Labor done by `now` (real ms of one robot's work), never past the total. */
export function workedMs(job: LaborRead, now: number): number {
  return Math.min(jobLaborMs(job), job.doneMs + job.crew.length * Math.max(0, now - job.asOf));
}

/** A robot's record once it starts (or starts again) on a job at `now`: its
 *  labor there so far kept, its clock running from then. A clock behind its
 *  last record starts it at that record instead. */
export function startWork(job: Pick<LaborJob, 'roomId' | 'startedAt'>, dockId: string, prior: Labor | undefined, now: number): Labor {
  const same = prior?.roomId === job.roomId && prior.startedAt === job.startedAt;
  const ms = same ? prior.ms : 0;
  return {
    roomId: job.roomId, dockId, startedAt: job.startedAt, ms,
    asOf: Math.max(now, job.startedAt + ms, same ? prior.asOf : 0),
    working: true,
  };
}

/** A working robot's record once it stops at `now`: the time since its last
 *  record is labor it did. A clock behind that record adds none. */
export function stopWork(work: Labor, now: number): Labor {
  const at = Math.max(now, work.asOf);
  return { ...work, ms: work.ms + (at - work.asOf), asOf: at, working: false };
}

const onJob = (job: LaborJob, work: Iterable<Labor>): Labor[] =>
  [...work].filter((w) => w.roomId === job.roomId && w.startedAt === job.startedAt);

/** The job with the labor of its robots' records folded in as of the latest
 *  of them, so workedMs and jobDueAt read it as one crew working since then.
 *  A robot outside the crew (workingCrew) adds what its record holds and no
 *  more. */
export function readLabor(job: LaborJob, work: Iterable<Labor>, active: ReadonlySet<string>): LaborRead {
  const mine = onJob(job, work);
  const asOf = mine.reduce((t, w) => Math.max(t, w.asOf), job.startedAt);
  const crew = workingCrew(mine, active);
  let done = 0;
  for (const w of mine) {
    done += w.ms;
    if (crew.has(w.dockId)) done += asOf - w.asOf;
  }
  return { ...job, doneMs: Math.min(jobLaborMs(job), done), asOf, crew: [...crew].sort() };
}

/** Which robots work on a job, from its records (`work`, all of the one job):
 *  those whose record says they work and that are still set to it (`active`),
 *  at most MAX_CREW of them, the earliest started first (then by dock id),
 *  the same on every client. One past them (two clients each started a robot
 *  at once) is not counted, so its time is never labor. */
export function workingCrew(work: Iterable<Labor>, active: ReadonlySet<string>): Set<string> {
  const working = [...work].filter((w) => w.working && active.has(w.dockId)).sort(byStart);
  return new Set(working.slice(0, MAX_CREW).map((w) => w.dockId));
}

/** Earliest started first, then by dock id: the same order on every client. */
function byStart(a: Labor, b: Labor): number {
  return a.asOf - b.asOf || (a.dockId < b.dockId ? -1 : a.dockId > b.dockId ? 1 : 0);
}

/** Its crew's records once a job's labor has run out by `now`: each robot of
 *  the crew stopped when the labor ran out, credited for its work up to then
 *  and never for the time since, which it spent back on its dock; all of them
 *  together never past the job's labor. That may end within a millisecond, by
 *  what the materials allow, and is rounded up: records keep whole ones. A
 *  part of one loses digits as it is added to the time of day, and the robot
 *  would have worked longer than its job was open (isLabor). None while labor
 *  is left at `now`. */
export function laborRanOut(job: LaborJob, work: Iterable<Labor>, active: ReadonlySet<string>, now: number): Labor[] {
  const mine = onJob(job, work);
  const read = readLabor(job, mine, active);
  const due = jobDueAt(read);
  if (due === null || due > now) return [];
  let left = jobLaborMs(job) - mine.reduce((t, w) => t + w.ms, 0);
  const out: Labor[] = [];
  for (const w of mine.filter((m) => read.crew.includes(m.dockId)).sort(byStart)) {
    const credit = Math.max(0, Math.min(due - w.asOf, Math.ceil(left)));
    left -= credit;
    out.push({ ...w, ms: w.ms + credit, asOf: w.asOf + credit, working: false });
  }
  return out;
}

/** When the labor runs out at the current crew, or null (labor left and
 *  nobody working). A job whose labor is all done is due as of then, crew or
 *  not. Deterministic, so every client ending the job says the same time. */
export function jobDueAt(job: LaborRead): number | null {
  const left = jobLaborMs(job) - job.doneMs;
  if (left <= 0) return job.asOf;
  return job.crew.length === 0 ? null : job.asOf + Math.ceil(left / job.crew.length);
}
