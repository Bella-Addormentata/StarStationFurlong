/**
 * 🛂 Asking a station for a gate (Dorkmo 2026-12-21: "do we need docking work
 * flows built into flight deck computers?", and their pick of docking on both
 * sides). A gate BY PERMISSION (doorPolicy `gateAccess: 'pass'`) admits the
 * captains its owner granted at that door, and any ship the station cleared
 * to dock there.
 *
 * An ask is one record in the GATE's own room doc, map `dockAsks`, keyed by
 * the gate's door and the ship's room. The ship's game writes it over a
 * background session (gateLink.ts), the station's owner answers on the same
 * record (the gate's door panel, or GATES at a station's helm:
 * stationGatesUI.ts), and the ship's game reads the answer over the session it
 * asked on. A DOCK is judged by it where every DOCK is judged, in the gate's
 * own room (farDoorWrite.applyFarDockRequest).
 *
 * Why not a door grant: a grant stands until it is taken back, and lets its
 * captain BUILD at that door. A clearance is one ship's, at one gate, for
 * CLEARED_MS, and for nothing but docking. It counts only while the gate is
 * BY PERMISSION: closing a gate, or reserving it, shuts it to cleared ships
 * too.
 *
 * Trust: as every door record in the dev phase (doorPolicy.ts), who may
 * answer is the game's own rule, not proven by a signature (#67 D3). The map
 * is peer-written, so every read is shape-checked and bounded. A room id is
 * no pass: an ask gives nobody a way into the ship.
 */

import * as Y from 'yjs';

/** How long an ask nobody answered stays on the station's list. */
export const ASK_MS = 24 * 3600_000;
/** How long an answer stands: a cleared ship may dock this long after it. */
export const CLEARED_MS = 24 * 3600_000;
/** How far ahead of this clock another game's may run. */
const MAX_SKEW_MS = 10 * 60_000;
const MAX_ID = 128;
const MAX_NAME = 40;
/** Most keys a read looks at, junk included: a station's gates and the ships
 *  asking for them fit well inside. */
const MAX_SCANNED = 512;
/** Most asks a list shows. */
export const MAX_ASKS = 32;

export type AskAnswer = 'cleared' | 'refused';

export interface DockAsk {
  /** The gate's door, in the room this record is in. */
  doorId: string;
  /** The ship's room id (never a pass to it). */
  ship: string;
  shipName: string;
  /** Who asks: their identity key and name, as they gave them. */
  pub: string;
  captain: string;
  at: number;
  answer?: AskAnswer;
  answeredAt?: number;
}

export function askKey(doorId: string, ship: string): string {
  return `${doorId}|${ship}`;
}

function isId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
}

function isMoment(v: unknown, now: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= now + MAX_SKEW_MS;
}

/** A peer-written name as one short line, or `fallback`. */
function cleanName(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  // Cut before the replace: a name may be megabytes long.
  const line = v.slice(0, 4 * MAX_NAME).replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...line].slice(0, MAX_NAME).join('') || fallback;
}

/** When an ask, or its answer, stops counting. */
export function askEndsAt(a: Pick<DockAsk, 'at' | 'answer' | 'answeredAt'>): number {
  return a.answer !== undefined && a.answeredAt !== undefined ? a.answeredAt + CLEARED_MS : a.at + ASK_MS;
}

/** The read boundary: one stored value as an ask, or null (junk, another
 *  key's record, an answer it cannot read). One that has ended is read too. */
function readRecord(key: string, v: unknown, now: number): DockAsk | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Partial<Record<keyof DockAsk, unknown>>;
  if (!isId(r.doorId) || !isId(r.ship) || key !== askKey(r.doorId, r.ship) || !isMoment(r.at, now)) return null;
  const out: DockAsk = {
    doorId: r.doorId,
    ship: r.ship,
    shipName: cleanName(r.shipName, 'Unnamed ship'),
    pub: isId(r.pub) ? r.pub : '',
    captain: cleanName(r.captain, 'Unknown captain'),
    at: r.at,
  };
  if (r.answer === undefined) return out;
  // Fails closed: an answer this build cannot read clears nobody.
  if ((r.answer !== 'cleared' && r.answer !== 'refused') || !isMoment(r.answeredAt, now)) return null;
  return { ...out, answer: r.answer, answeredAt: r.answeredAt };
}

function gone(doc: Y.Doc): boolean {
  return (doc as { isDestroyed?: boolean }).isDestroyed === true;
}

/** The asks a room holds, of one gate or of all: the ones still to answer
 *  first, then the ships cleared to dock, then the ones turned down, the
 *  newest first in each. Ended ones are left out. */
export function readAsksIn(doc: Y.Doc, now: number = Date.now(), doorId?: string): DockAsk[] {
  if (gone(doc)) return [];
  const out: DockAsk[] = [];
  let scanned = 0;
  for (const [key, v] of doc.getMap('dockAsks').entries()) {
    if (++scanned > MAX_SCANNED) break;
    const ask = readRecord(key, v, now);
    if (ask && (doorId === undefined || ask.doorId === doorId) && now < askEndsAt(ask)) out.push(ask);
  }
  const place = (a: DockAsk) => (a.answer === undefined ? 0 : a.answer === 'cleared' ? 1 : 2);
  return out
    .sort((a, b) => place(a) - place(b) || (b.answeredAt ?? b.at) - (a.answeredAt ?? a.at) || (a.ship < b.ship ? -1 : 1))
    .slice(0, MAX_ASKS);
}

/** This ship's ask at this gate, or null. Read on its own key, so no flood
 *  of the map hides it. */
export function askIn(doc: Y.Doc, doorId: string, ship: string, now: number = Date.now()): DockAsk | null {
  if (gone(doc)) return null;
  const key = askKey(doorId, ship);
  const ask = readRecord(key, doc.getMap('dockAsks').get(key), now);
  return ask && now < askEndsAt(ask) ? ask : null;
}

/** Has the station cleared this ship to dock at this gate? (Only a gate BY
 *  PERMISSION asks: the caller reads its access first.) */
export function clearedIn(doc: Y.Doc, doorId: string, ship: string, now: number = Date.now()): boolean {
  return ship !== '' && askIn(doc, doorId, ship, now)?.answer === 'cleared';
}

/** Drop the asks that have ended, so the map does not grow for good. Only
 *  records this build reads: another's stay. */
function pruneIn(map: Y.Map<unknown>, now: number): void {
  const ended: string[] = [];
  let scanned = 0;
  for (const [key, v] of map.entries()) {
    if (++scanned > MAX_SCANNED) break;
    const ask = readRecord(key, v, now);
    if (ask && now >= askEndsAt(ask)) ended.push(key);
  }
  for (const key of ended) map.delete(key);
}

/** A ship asks for a gate, in the gate's room. A new ask takes the place of
 *  the ship's last one there, its answer with it. `owner`: the captain owns
 *  the station, so nobody else need answer. False: no such names, or no doc. */
export function askForGate(
  doc: Y.Doc,
  who: Pick<DockAsk, 'doorId' | 'ship' | 'shipName' | 'pub' | 'captain'>,
  now: number = Date.now(),
  owner = false,
): boolean {
  if (gone(doc) || !isId(who.doorId) || !isId(who.ship)) return false;
  const map = doc.getMap('dockAsks');
  const ask: DockAsk = {
    doorId: who.doorId,
    ship: who.ship,
    shipName: cleanName(who.shipName, 'Unnamed ship'),
    pub: isId(who.pub) ? who.pub : '',
    captain: cleanName(who.captain, 'Unknown captain'),
    at: now,
    ...(owner ? { answer: 'cleared' as const, answeredAt: now } : {}),
  };
  doc.transact(() => {
    pruneIn(map, now);
    map.set(askKey(ask.doorId, ask.ship), ask);
  });
  return true;
}

/** The station answers. False when there is no such ask to answer. */
export function answerAskIn(doc: Y.Doc, doorId: string, ship: string, answer: AskAnswer, now: number = Date.now()): boolean {
  const ask = askIn(doc, doorId, ship, now);
  if (!ask) return false;
  doc.transact(() => {
    const map = doc.getMap('dockAsks');
    pruneIn(map, now);
    map.set(askKey(doorId, ship), { ...ask, answer, answeredAt: now });
  });
  return true;
}

/** Take an ask back (the ship), or a clearance (the station). */
export function dropAskIn(doc: Y.Doc, doorId: string, ship: string): void {
  if (gone(doc)) return;
  const map = doc.getMap('dockAsks');
  const key = askKey(doorId, ship);
  if (map.has(key)) doc.transact(() => map.delete(key));
}

// ── What the station's owner reads and presses ───────────────────────────────

export type AskAct = 'clear' | 'refuse' | 'revoke';

export const ASK_ACT_WORDS: Record<AskAct, string> = { clear: 'APPROVE', refuse: 'REFUSE', revoke: 'TAKE BACK' };

/** What an act leaves on the ask (answerDockAsk): null takes the clearance
 *  back, as if the ship had not asked. */
export const ASK_ACT_ANSWER: Record<AskAct, AskAnswer | null> = { clear: 'cleared', refuse: 'refused', revoke: null };

export interface AskRow {
  ask: DockAsk;
  text: string;
  acts: readonly AskAct[];
}

/** How long is left, in whole hours or minutes, rounded up. */
function leftWords(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.ceil(min / 60)} h`;
}

/** The ships asking for a gate, and the ones cleared to dock there, as its
 *  owner reads them (its door panel, and GATES at a helm). A ship turned down
 *  is not listed: it may ask again. */
export function askRows(asks: readonly DockAsk[], now: number = Date.now()): AskRow[] {
  return asks.flatMap((ask): AskRow[] => {
    if (ask.answer === 'refused') return [];
    return ask.answer === 'cleared'
      ? [{ ask, text: `${ask.shipName} may dock for another ${leftWords(askEndsAt(ask) - now)}`, acts: ['revoke'] }]
      : [{ ask, text: `${ask.shipName} (${ask.captain}) asks to dock`, acts: ['clear', 'refuse'] }];
  });
}

/** The asks still to answer that `told` does not know, and what it knows
 *  after them: the owner hears of each once. */
export function newAsks(asks: readonly DockAsk[], told: ReadonlySet<string>): { fresh: DockAsk[]; told: Set<string> } {
  const waiting = asks.filter((a) => a.answer === undefined);
  const id = (a: DockAsk) => `${askKey(a.doorId, a.ship)}|${a.at}`;
  return { fresh: waiting.filter((a) => !told.has(id(a))), told: new Set(waiting.map(id)) };
}

// ── The room this client stands in ───────────────────────────────────────────

let boundDoc: Y.Doc | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of [...listeners]) {
    try { l(); } catch (e) { console.error('[dockAsks] listener threw:', e); }
  }
}

export function bindDockAsks(doc: Y.Doc): void {
  boundDoc = doc;
  doc.getMap('dockAsks').observe(() => { if (boundDoc === doc) notify(); });
  notify();
}

/** Hears of an ask, an answer, and another room being bound. */
export function subscribeDockAsks(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function readDockAsks(doorId?: string, now: number = Date.now()): DockAsk[] {
  return boundDoc ? readAsksIn(boundDoc, now, doorId) : [];
}

/** Answer an ask in this room (null takes a clearance or a refusal back).
 *  Owner only: the caller checks. */
export function answerDockAsk(doorId: string, ship: string, answer: AskAnswer | null, now: number = Date.now()): void {
  if (!boundDoc) return;
  if (answer === null) dropAskIn(boundDoc, doorId, ship);
  else answerAskIn(boundDoc, doorId, ship, answer, now);
}
