/**
 * 👩‍🚀 `suits` map binding, for what a room knows of its space suits and its airlock: how full the cylinders of the suit on a SUIT STAND are
 * (`gas:`), whether everybody in the room may use it (`lets:`), each by the piece that it is about; and
 * which way the pumps of its airlock are set (`lock`). What the suit is made of hangs on the stand in its boxes (cratesDoc.ts partsOn), and who is in it says so in their
 * players entry.
 *
 * Rebinds per join from main.ts.
 */

import type * as Y from 'yjs';
import { asLock, type Lock } from './airlock';

let boundDoc: Y.Doc | null = null;
const listeners = new Set<() => void>();
/** (Read anew only after something changed: it is asked for in every frame.) */
let read = new Map<string, unknown>();
let changes = 0;

export function bindSuitDoc(doc: Y.Doc): void {
  boundDoc = doc;
  const anew = (): void => {
    read = new Map();
    changes++;
    for (const listener of [...listeners]) listener();
  };
  anew();
  doc.getMap('suits').observe(anew);
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
export function subscribeSuits(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** Another number each time that something changed. */
export const suitsChanged = (): number => changes;

function said<T>(key: string, as: (value: unknown) => T): T {
  if (!docAlive()) return as(undefined);
  if (!read.has(key)) read.set(key, as(boundDoc!.getMap('suits').get(key)));
  return read.get(key) as T;
}
function say(key: string, value: unknown): void {
  if (!docAlive()) return;
  const map = boundDoc!.getMap('suits');
  if (value !== null) map.set(key, value);
  else if (map.has(key)) map.delete(key);
}

/** How full the cylinders are, 0 to 1. New ones are empty. */
export const gasIn = (stand: string): number => said(`gas:${stand}`, (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value as number)) : 0));
export const noteGasIn = (stand: string, share: number): void => say(`gas:${stand}`, share > 0 ? Math.round(share * 1000) / 1000 : null);

/** May everybody in the room use it? */
export const letsAll = (stand: string): boolean => said(`lets:${stand}`, (value) => value === true);
export const noteLetsAll = (stand: string, lets: boolean): void => say(`lets:${stand}`, lets || null);

/** (There is one for the room, however many hatches it has: it is all the same air.) */
export const lockNow = (): Lock => said('lock', asLock);
export const noteLock = (lock: Lock): void => say('lock', lock);

// ── Who is in them ───────────────────────────────────────────────────────────

/** Who of the others in the room is in which suit: what they are called, by the stand (main.ts says so)… */
let others: () => ReadonlyMap<string, string> = () => new Map();
export function setSuitWearers(read: typeof others): void {
  others = read;
}
/** …and which one the player is in (suitsHere.ts). */
let own: () => string | null = () => null;
export function setOwnSuit(read: typeof own): void {
  own = read;
}
/** Who is in it: '' for the player, null for nobody. */
export const wearerOf = (stand: string): string | null => (own() === stand ? '' : others().get(stand) ?? null);
