/**
 * 🧭 Flight plans: a trip priced on the desk's MAPS (crtMapsFuel.ts), kept as
 * a small file on the SpacePhone, shared in the room's chat and loaded at a
 * ship's helm to fly it.
 *
 * A plan names where it starts and where it goes (stations by their portable
 * id, so another player's game finds them too; planets by their own id), how
 * it flies (a ship's hop round one planet, or a station move between
 * planets) and what it cost when it was made. The window and the price are
 * worked out again wherever it is loaded: launch windows come round, so a
 * plan is the course, not a timetable. One made of an invite (travelHere.ts)
 * says where to, and is flown from wherever the ship is by then.
 *
 * The phone keeps the last PLANS_MAX plans in localStorage
 * (`ssf-flight-plans`), local to this browser like the camera's film roll;
 * where storage can't be written they last for the session. A plan read off
 * chat or storage is checked field by field (parseFlightPlan) before
 * anything uses it.
 */

/** Plans the phone keeps; the oldest goes when a new one would pass it. */
export const PLANS_MAX = 20;
/** A place's (or maker's) name as a plan keeps it, at most: as long as a
 *  station's name may be (stations.ts), so every listed place fits. */
const MAX_NAME = 64;
/** An id as a plan keeps it, at most. */
const MAX_ID = 160;
const STORAGE_KEY = 'ssf-flight-plans';

export interface FlightPlanEnd {
  kind: 'station' | 'planet';
  /** A station's portable id (stationDirectory.portableStationId), or a
   *  planet's id. */
  id: string;
  name: string;
  planetId: string;
}

export interface FlightPlan {
  v: 1;
  id: string;
  /** When it was made, Unix ms. */
  made: number;
  /** Who made it, as their name read then. */
  by: string;
  from: FlightPlanEnd;
  to: FlightPlanEnd;
  /** A ship's hop round one planet, or a station move between planets. */
  mode: 'hop' | 'move';
  /** Fuel it took when it was made (a move: by the station's thrusters). */
  fuel: number;
  /** Delta-v of its burns, km/s. */
  dvKmS: number;
  /** Real ms in flight. */
  flightMs: number;
  /** 🧭 It holds from any station around that planet: `from` is only where it
   *  was made. (A game that doesn't know this flies it from there alone.) */
  anyStart?: true;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

function parseEnd(raw: unknown): FlightPlanEnd | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind === 'station' || r.kind === 'planet' ? r.kind : null;
  const id = str(r.id, MAX_ID);
  const name = str(r.name, MAX_NAME);
  const planetId = str(r.planetId, MAX_ID);
  return kind && id && name && planetId ? { kind, id, name, planetId } : null;
}

/** A plan from anywhere (chat, storage, a peer): every field checked, or
 *  null. Names past their length are refused, never cut. */
export function parseFlightPlan(raw: unknown): FlightPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const id = str(r.id, 64);
  const made = num(r.made, 0, 8.64e15);
  const by = typeof r.by === 'string' && r.by.length <= MAX_NAME ? r.by : null;
  const from = parseEnd(r.from);
  const to = parseEnd(r.to);
  const mode = r.mode === 'hop' || r.mode === 'move' ? r.mode : null;
  const fuel = num(r.fuel, 0, 1e9);
  const dvKmS = num(r.dvKmS, 0, 1e4);
  const flightMs = num(r.flightMs, 0, 1e12);
  if (!id || made === null || by === null || !from || !to || !mode || fuel === null || dvKmS === null || flightMs === null) return null;
  if (from.id === to.id) return null;
  return { v: 1, id, made, by, from, to, mode, fuel: Math.round(fuel), dvKmS, flightMs, ...(r.anyStart === true ? { anyStart: true } : {}) };
}

/** "FURLONG LOBBY STATION → ARIS PRIME". */
export function planTitle(p: FlightPlan): string {
  return `${p.from.name} → ${p.to.name}`;
}

/** The line chat shows for a plan, and what an old game sees of it. */
export function planChatText(p: FlightPlan): string {
  return `🧭 FLIGHT PLAN: ${planTitle(p)} · ${p.mode === 'hop' ? 'SHIP HOP' : 'STATION MOVE'} · ${p.fuel} FUEL`;
}

/** A fresh id for a plan. */
export function newPlanId(): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `plan-${Date.now().toString(36)}-${rnd}`;
}

/** A real span as the terminal and the phone say it: its two largest units (2d 05h,
 *  3m 12s, 54s). */
export function spanText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${two(h)}h`;
  if (h > 0) return `${h}h ${two(m)}m`;
  if (m > 0) return `${m}m ${two(sec)}s`;
  return `${sec}s`;
}

// ── The phone's store ────────────────────────────────────────────────────────

let memory: FlightPlan[] | null = null;
let lasting = true;
const listeners = new Set<() => void>();

/** The plans as storage holds them now, or null with no storage to read. */
function fromStorage(): FlightPlan[] | null {
  // Blocked storage can throw from the localStorage getter itself, or from
  // getItem: either way there is none to read (this tab's list stands).
  let text: string | null;
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    text = store.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  let raw: unknown = null;
  try {
    raw = JSON.parse(text ?? 'null');
  } catch {
    raw = null; // junk where the plans should be: none to keep
  }
  const list = Array.isArray(raw) ? raw.map(parseFlightPlan).filter((p): p is FlightPlan => p !== null) : [];
  return list.slice(0, PLANS_MAX);
}

/** The phone's plans, read afresh from storage each time: another tab of the
 *  game may have saved or deleted one, and a save here builds on what is
 *  there now, never on an old copy (which would wipe that tab's change).
 *  Only while the last write could not reach storage does this tab's own
 *  list stand. */
function read(): FlightPlan[] {
  if (lasting || !memory) {
    const stored = fromStorage();
    if (stored) memory = stored;
  }
  return memory ?? [];
}

function write(list: FlightPlan[]): void {
  memory = list.slice(0, PLANS_MAX);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(memory));
    lasting = true;
  } catch {
    lasting = false;
  }
  tell();
}

function tell(): void {
  for (const cb of [...listeners]) {
    try { cb(); } catch { /* a listener's own trouble */ }
  }
}

/** Another tab's change reaches this one's listeners (the PLANS app, chat
 *  cards) through the browser's storage event. */
let watchingTabs = false;
function watchOtherTabs(): void {
  if (watchingTabs || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  watchingTabs = true;
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) tell();
  });
}

/** The plans on the phone, newest first. */
export function listPlans(): FlightPlan[] {
  return [...read()];
}

/** Is a plan with this id on the phone? */
export function hasPlan(id: string): boolean {
  return read().some((p) => p.id === id);
}

/** Keep `plan` on the phone (first in the list; one with the same id is
 *  replaced). Past PLANS_MAX the oldest goes. A plan the store would not
 *  read back (parseFlightPlan) is refused, so none is lost on reload:
 *  false then. */
export function savePlan(plan: FlightPlan): boolean {
  const clean = parseFlightPlan(plan);
  if (!clean) return false;
  write([clean, ...read().filter((p) => p.id !== clean.id)]);
  return true;
}

export function removePlan(id: string): void {
  write(read().filter((p) => p.id !== id));
}

/** False while the plans could not be written to storage (they last for the
 *  session only). */
export function plansAreLasting(): boolean {
  return lasting;
}

/** Called after every change to the phone's plans; returns a stop. */
export function onPlansChange(cb: () => void): () => void {
  watchOtherTabs();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Tests: forget what was read. */
export function resetPlansForTest(): void {
  memory = null;
  lasting = true;
  listeners.clear();
}

// ── Sharing in chat ──────────────────────────────────────────────────────────

/** How a plan goes into the room's chat: true once it is there. main.ts
 *  installs it (the chat lives there). */
export type PlanSharer = (plan: FlightPlan) => boolean;
let sharer: PlanSharer | null = null;

export function setPlanSharer(fn: PlanSharer | null): void {
  sharer = fn;
}

/** Put `plan` in the room's chat; false when there is no chat to put it in. */
export function sharePlan(plan: FlightPlan): boolean {
  // Only a plan others' games will read (parseFlightPlan) goes out.
  const clean = parseFlightPlan(plan);
  if (!clean) return false;
  try {
    return sharer ? sharer(clean) : false;
  } catch {
    return false;
  }
}

// ── At a ship's helm ─────────────────────────────────────────────────────────

/** What loading a plan at a ship's helm does: the destination to put the
 *  picker on, or why it can't be flown from here. */
export type HelmPlanLoad = { ok: true; destId: string } | { ok: false; why: string };

/**
 * Can a ship's helm fly `plan` from where it is? `at` is where the ship is
 * docked (this install's id and name), `choices` the destinations its picker
 * offers now, and `localId` turns a plan's portable station id into this
 * install's (stationDirectory.localStationId).
 */
export function planForHelm(
  plan: FlightPlan,
  at: { id: string; name: string },
  choices: readonly string[],
  localId: (id: string) => string,
): HelmPlanLoad {
  if (plan.mode !== 'hop') return { ok: false, why: 'A station move plan: a ship\'s helm flies hops between stations round one planet.' };
  if (plan.from.kind !== 'station') return { ok: false, why: `This plan starts in low orbit around ${plan.from.name}: a ship flies from a station.` };
  if (plan.to.kind !== 'station') return { ok: false, why: `This plan ends in low orbit around ${plan.to.name}: a ship flies to a station.` };
  if (!plan.anyStart && localId(plan.from.id) !== at.id) return { ok: false, why: `This plan starts at ${plan.from.name}, and the ship is at ${at.name}.` };
  const destId = localId(plan.to.id);
  if (!choices.includes(destId)) return { ok: false, why: `${plan.to.name} isn't a destination from here right now.` };
  return { ok: true, destId };
}
