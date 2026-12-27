/**
 * 📡 What the rest of the station hears of the work on a room's modules
 * (moduleBuild.ts): a few numbers its room keeps in the station atlas, from
 * which the BUILD app on a computer desk anywhere on the station works out
 * how far it is by now (moduleBuild.ts readNews). A crew works at a steady
 * pace until the work or its materials run out, then goes on to the next
 * build in line, so the numbers change only when the crew or the materials
 * do, and hold with nobody in the room.
 *
 * Pure: pinned by moduleBuildNews.test.ts. The numbers are peer-written, like
 * all of the atlas: cleanNews lets through what makes sense.
 *
 * Types are all it imports. The atlas loads it, and the rules of labor load
 * the list of stations, which loads the atlas.
 */

import type { BuildKind, ModuleBuild } from './moduleBuild';

export interface BuildNews {
  kind: BuildKind;
  /** The module's room id. */
  roomId: string;
  name: string;
  /** The door of the room it hangs on; absent for the room's own module, what
   *  is on its outside, and a vat in it. */
  doorId?: string;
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
  const { kind, roomId, name, steps } = b.record;
  const crew = b.crew.length;
  return {
    kind, roomId, name, ...('doorId' in b.record && { doorId: b.record.doorId }), steps: steps.map((s) => s.hours),
    done: crew > 0 ? b.since.hours : b.hours, reach: b.reach.hours, crew, asOf: b.since.at,
  };
}

/** The most builds one room's news lists. */
const MAX_NEWS = 16;
const MAX_TEXT = 128;
const MAX_HOURS = 8000;
const MAX_CREW = 16;

const KINDS: readonly unknown[] = ['new', 'apart', 'longer', 'shorter', 'tanks', 'tanksOff', 'panels', 'panelsOff', 'vat'] satisfies BuildKind[];
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT;
const isHours = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= MAX_HOURS;

/** A room's news as read off the wire: what makes sense of it, copied. */
export function cleanNews(v: unknown): BuildNews[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MAX_NEWS).flatMap((e: unknown) => {
    if (typeof e !== 'object' || e === null) return [];
    const n = e as Partial<BuildNews>;
    const atDoor = n.kind === 'new' || n.kind === 'apart';
    if (!KINDS.includes(n.kind) || !isText(n.roomId) || !isText(n.name) || (atDoor && !isText(n.doorId))) return [];
    if (!Array.isArray(n.steps) || n.steps.length === 0 || n.steps.length > 8 || !n.steps.every((h) => isHours(h) && h > 0)) return [];
    if (!isHours(n.done) || !isHours(n.reach)) return [];
    if (typeof n.crew !== 'number' || !Number.isInteger(n.crew) || n.crew < 0 || n.crew > MAX_CREW) return [];
    if (typeof n.asOf !== 'number' || !Number.isFinite(n.asOf) || n.asOf < 0) return [];
    const { kind, roomId, name, doorId, done, reach, crew, asOf } = n as BuildNews;
    return [{ kind, roomId, name, ...(atDoor && { doorId }), steps: [...n.steps], done, reach, crew, asOf }];
  });
}
