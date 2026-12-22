/**
 * 📡 What the rest of the station hears of a module being built
 * (moduleBuild.ts): a few numbers its room keeps in the station atlas, from
 * which the BUILD app on a computer desk anywhere on the station works out
 * how far it is by now. A crew works at a steady pace until the work or its
 * materials run out, so the numbers change only when the crew or the
 * materials do, and hold with nobody in the room.
 *
 * Pure: pinned by moduleBuildNews.test.ts. The numbers are peer-written, like
 * all of the atlas: cleanNews lets through what makes sense.
 */

import { laborMsFor } from './disassembly';
import { NEAR_HOURS, progressAt, workText, type BuildProgress, type ModuleBuild } from './moduleBuild';

export interface BuildNews {
  /** The new module's room id. */
  roomId: string;
  name: string;
  /** The door of the room it is built from. */
  doorId: string;
  /** Each step's labor hours. */
  steps: number[];
  /** Labor hours done by `asOf`, and as far as the materials reach. */
  done: number;
  reach: number;
  /** The robots at work on it since `asOf`. */
  crew: number;
  asOf: number;
}

export function newsOf(b: ModuleBuild): BuildNews {
  const { roomId, name, doorId, steps } = b.record;
  const crew = b.crew.length;
  return {
    roomId, name, doorId, steps: steps.map((s) => s.hours),
    done: crew > 0 ? b.since.hours : b.hours, reach: b.reach.hours, crew, asOf: b.since.at,
  };
}

/** The most builds one room's news lists. */
const MAX_NEWS = 16;
const MAX_TEXT = 128;
const MAX_HOURS = 8000;
const MAX_CREW = 16;

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT;
const isHours = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= MAX_HOURS;

/** A room's news as read off the wire: what makes sense of it, copied. */
export function cleanNews(v: unknown): BuildNews[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MAX_NEWS).flatMap((e: unknown) => {
    if (typeof e !== 'object' || e === null) return [];
    const n = e as Partial<BuildNews>;
    if (!isText(n.roomId) || !isText(n.name) || !isText(n.doorId)) return [];
    if (!Array.isArray(n.steps) || n.steps.length === 0 || n.steps.length > 8 || !n.steps.every((h) => isHours(h) && h > 0)) return [];
    if (!isHours(n.done) || !isHours(n.reach)) return [];
    if (typeof n.crew !== 'number' || !Number.isInteger(n.crew) || n.crew < 0 || n.crew > MAX_CREW) return [];
    if (typeof n.asOf !== 'number' || !Number.isFinite(n.asOf) || n.asOf < 0) return [];
    const { roomId, name, doorId, done, reach, crew, asOf } = n as BuildNews;
    return [{ roomId, name, doorId, steps: [...n.steps], done, reach, crew, asOf }];
  });
}

/** Where a build is by `now`, going by the news of it from `room`, and a line
 *  on it. */
export function readNews(n: BuildNews, room: string, now: number): { progress: BuildProgress; percent: number; stalled: boolean; status: string } {
  const total = n.steps.reduce((t, h) => t + h, 0);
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
