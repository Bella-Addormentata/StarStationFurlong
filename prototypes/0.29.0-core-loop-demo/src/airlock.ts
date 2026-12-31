/**
 * 🚪 An airlock: a small module with a hatch to space (Dorkmo, 2026-12-31: "We might also need to come up with a method for using a small
 * dedicated module as an air lock that can be sealed or open to space"). Its pumps take the air out into the station's tanks, and let it
 * in again. The hatch can be opened only once there is none, and the inner doors only as long as there is enough.
 *
 * What the room knows is only which way the pumps were set last, when, how much air there was then, and whether the hatch was opened since:
 * every game works out the rest by itself. Nobody comes to harm: the pumps don't run while somebody is in there without a suit, and if
 * somebody comes in without one, the hatch shuts and they turn back.
 *
 * Pure: no DOM, no docs. Pinned by airlock.test.ts.
 */

/** So long it takes to pump all of the air out, and to let it in again, s. */
export const [PUMP_S, FILL_S] = [20, 10];
/** With less than this the inner doors stay shut. */
export const ENOUGH = 0.95;

/** Which way the pumps go, from when on, ms, how much air there was, 0 to 1, and whether the hatch is open. */
export interface Lock { to: 'space' | 'air'; at: number; from: number; open: boolean }
export const FULL: Lock = { to: 'air', at: 0, from: 1, open: false };

export function asLock(value: unknown): Lock {
  if (!value || typeof value !== 'object') return FULL;
  const { to, at, from, open } = value as Record<string, unknown>;
  if ((to !== 'space' && to !== 'air') || !Number.isFinite(at) || !Number.isFinite(from)) return FULL;
  return { to, at: at as number, from: Math.min(1, Math.max(0, from as number)), open: to === 'space' && open === true };
}

/** How much air is in there, 0 to 1. (By a clock that is behind the one that set the pumps nothing has happened yet.) */
export function airIn({ to, at, from }: Lock, now: number): number {
  const gone = Math.max(0, now - at) / 1000;
  return to === 'space' ? Math.max(0, from - gone / PUMP_S) : Math.min(1, from + gone / FILL_S);
}
/** Set them the other way: from what is in there now, with the hatch shut. */
export const turned = (lock: Lock, to: Lock['to'], now: number): Lock => (lock.to === to ? lock : { to, at: Math.round(now), from: Math.round(airIn(lock, now) * 1000) / 1000, open: false });

export type Phase = 'air' | 'pumping' | 'space' | 'filling';
export function phaseOf(lock: Lock, now: number): Phase {
  const air = airIn(lock, now);
  if (lock.to === 'space') return air <= 0 ? 'space' : 'pumping';
  return air >= 1 ? 'air' : 'filling';
}
export const hatchOpen = (lock: Lock, now: number): boolean => lock.open && phaseOf(lock, now) === 'space';
/** The hatch open or shut: with any air in there it stays shut. */
export const hatchSet = (lock: Lock, open: boolean, now: number): Lock => (lock.open === open || (open && phaseOf(lock, now) !== 'space') ? lock : { ...lock, open });
export const doorsShut = (lock: Lock, now: number): boolean => airIn(lock, now) < ENOUGH;
/** How long until it is done, s. */
export function untilDone(lock: Lock, now: number): number {
  const air = airIn(lock, now);
  return Math.ceil(lock.to === 'space' ? air * PUMP_S : (1 - air) * FILL_S);
}

/** The biggest module that can be one: the smallest that is built, m along each side. */
export const MOST_LOCK = 6.5;
/** Why the pumps don't take the air out: the module is too big, somebody might come to life in there, there is too little power, the room is
 *  still on its way, or these have no suit on (the player is ''). */
export type NotPumped = 'big' | 'vat' | 'power' | 'coming' | { without: readonly string[] };
/** How one gets around outside: tied to the station by a rope, on a hose with air, or free. */
export const LINES = ['rope', 'hose', 'free'] as const;
export type Line = (typeof LINES)[number];
