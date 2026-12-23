/**
 * ⛏️ `oreDig` map binding — how much of the day's rocks (ringRocks.ts) is dug
 * here, by everyone aboard, and which seam each of them is at.
 *
 * It is in the ship's own room doc. The rocks themselves are never written:
 * every game works them out, and only what was taken is kept. One key to a
 * player and day, so players digging at once never overwrite each other:
 *
 *   `d<day>:<player>` → { v: 1, at, on?, n: { '<rock>:<seam>': units } }
 *
 * What is left of a seam is what it held less what all of them took. Two who
 * finish its last unit at the same moment both keep it: one unit too many now
 * and then, and nobody loses what they saw themselves dig.
 *
 * `on` is the seam that player's cutter is at, as of `at`, so the others see
 * its beam. A day that is over is cleared away by the next write.
 *
 * Rebinds per join from main.ts, like shipDoc.
 */

import * as Y from 'yjs';
import { getPlayerId } from './identity';
import type { RingRock } from './ringRocks';

/** Most entries one read walks, junk included: many more than the players a
 *  ship will ever have aboard in a day. */
const MAX_SCAN = 512;
const MAX_ID = 128;
/** A cutter is at its seam this long after its game last said so. */
export const ON_TTL_MS = 25_000;
/** While a player cuts, their game says so again at least this often. */
export const ON_BEAT_MS = 10_000;

interface DigRecord {
  v: 1;
  /** When it was last written (the writer's clock). */
  at: number;
  on?: string;
  n: Record<string, number>;
}

/** Units gone from each seam, by seam id; a seam nobody has touched is not in it. */
export type Dug = ReadonlyMap<string, number>;

let boundDoc: Y.Doc | null = null;
let digMap: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[ore] listener threw during doc notify:', err);
    }
  }
}

function docAlive(): boolean {
  return boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
}

export function bindOreDoc(doc: Y.Doc): void {
  boundDoc = doc;
  digMap = doc.getMap('oreDig');
  digMap.observe(() => notify());
  notify();
}

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive() || !digMap) bindOreDoc(new Y.Doc());
  return digMap!;
}

export function subscribeDig(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SEAM_ID = /^\d{1,2}:\d{1,2}$/;
const isUnits = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 1000;

/** What a value says, or null when it is no dig record. */
function recordOf(value: unknown): DigRecord | null {
  const r = value as Partial<DigRecord> | null | undefined;
  if (!r || typeof r !== 'object' || r.v !== 1 || typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
  if (!r.n || typeof r.n !== 'object') return null;
  const n: Record<string, number> = {};
  for (const [id, units] of Object.entries(r.n).slice(0, 100)) if (SEAM_ID.test(id) && isUnits(units)) n[id] = units;
  const on = typeof r.on === 'string' && SEAM_ID.test(r.on) ? r.on : undefined;
  return { v: 1, at: r.at, ...(on === undefined ? {} : { on }), n };
}

const keyOf = (day: number, player: string): string => `d${day}:${player}`;

/** The day and player a key names, or null for one that is not ours. */
function keyParts(key: string): { day: number; player: string } | null {
  const m = /^d(\d{1,7}):(.+)$/s.exec(key);
  return m && m[2].length <= MAX_ID ? { day: Number(m[1]), player: m[2] } : null;
}

/** Everyone's records of one day. */
function recordsOf(day: number): Map<string, DigRecord> {
  const out = new Map<string, DigRecord>();
  if (!docAlive() || !digMap) return out;
  let seen = 0;
  for (const [key, value] of digMap.entries()) {
    if (++seen > MAX_SCAN) break;
    const parts = keyParts(key);
    if (parts?.day !== day) continue;
    const record = recordOf(value);
    if (record) out.set(parts.player, record);
  }
  return out;
}

/** How much of the day's rocks is gone, all players together. */
export function readDug(day: number, rocks: readonly RingRock[]): Dug {
  const out = new Map<string, number>();
  const records = [...recordsOf(day).values()];
  for (const seam of rocks.flatMap((r) => r.seams)) {
    const taken = records.reduce((sum, r) => sum + (r.n[seam.id] ?? 0), 0);
    if (taken > 0) out.set(seam.id, Math.min(seam.units, taken));
  }
  return out;
}

/** Which seam each of the other players' cutters is at now. */
export function othersCutting(day: number, now = Date.now()): Map<string, string> {
  const me = getPlayerId();
  const out = new Map<string, string>();
  for (const [player, r] of recordsOf(day)) {
    if (player !== me && r.on !== undefined && Math.abs(now - r.at) < ON_TTL_MS) out.set(player, r.on);
  }
  return out;
}

/** Change this player's record of a day, and clear away the days before the
 *  last one. */
function writeMine(day: number, now: number, change: (mine: DigRecord) => DigRecord): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    const key = keyOf(day, getPlayerId());
    map.set(key, change(recordOf(map.get(key)) ?? { v: 1, at: now, n: {} }));
    for (const old of [...map.keys()].slice(0, MAX_SCAN)) {
      const parts = keyParts(old);
      if (parts && parts.day < day - 1) map.delete(old);
    }
  });
}

/** This player took a unit from a seam. */
export function digUnit(day: number, seam: string, now = Date.now()): void {
  writeMine(day, now, (mine) => ({
    v: 1, at: now, on: seam, n: { ...mine.n, [seam]: (mine.n[seam] ?? 0) + 1 },
  }));
}

/** This player's cutter is at this seam now, or (null) at none. */
export function cuttingAt(day: number, seam: string | null, now = Date.now()): void {
  if (seam === null && !recordsOf(day).get(getPlayerId())?.on) return;
  writeMine(day, now, ({ n }) => ({ v: 1, at: now, ...(seam === null ? {} : { on: seam }), n }));
}
