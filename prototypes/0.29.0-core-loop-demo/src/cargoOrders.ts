/**
 * 📦🚏 Cargo orders: what the loader robots (loader.ts) do with a ferry at each stop of its route.
 *
 * Each stop has two, set at the helm with the rest of the route (helmRoute.ts):
 *
 *   UNLOAD  `here`     the crates that are sent to this station
 *           `all`      every crate aboard
 *           `pass`     the same, for the next ship: a crate keeps its address, and one without
 *                      goes in a rack that is marked OUT
 *           `none`     nothing
 *   LOAD    `waiting`  the crates for its next stops, and it leaves on time
 *           `full`     the same, and it stays until it can carry no more, or has waited `longest`
 *           `dig`      ⛏️ where there is ore to dig (digSites.ts): the same, and it stays until its
 *                      own mining robots can bring in no more, or for `longest` (digStop.ts)
 *           `none`     nothing: it leaves empty
 *
 * A stop that doesn't say has the first of each, so a route from before there were any does what
 * its passengers would do: it brings what is sent along with it, and leaves on time. (Unless loader
 * robots are still at it: it waits for them, ten minutes at most, pilotRoute.ts WORK_MS.)
 *
 * Pure: no DOM, no docs. Pinned by cargoOrders.test.ts.
 */

import { goesTo } from './freight';
import type { CrateLabel, Place } from './crates';

export type Unload = 'here' | 'all' | 'pass' | 'none';
export type Load = 'waiting' | 'full' | 'dig' | 'none';
export const UNLOADS: readonly Unload[] = ['here', 'all', 'pass', 'none'];
export const LOADS: readonly Load[] = ['waiting', 'full', 'dig', 'none'];

/** The orders of one stop, as its record has them: what it doesn't say is standard. */
export interface CargoOrders {
  unload?: Unload;
  load?: Load;
  /** With `full` and `dig`: how long it waits for that at most, s. */
  longest?: number;
}

/** An hour, unless its owner says otherwise; and what they can pick from, s. */
export const LONGEST = 3600;
export const LONGEST_CHOICES: readonly number[] = [600, 1800, LONGEST, 3 * 3600, 12 * 3600];
const LEAST_LONGEST = 60;
export const MOST_LONGEST = 24 * 3600;

export const unloadOf = ({ unload = 'here' }: CargoOrders): Unload => unload;
export const loadOf = ({ load = 'waiting' }: CargoOrders): Load => load;
export const longestOf = ({ longest = LONGEST }: CargoOrders): number => longest;

/** A stop's orders out of a record. What this version doesn't know is standard: the ferry flies. */
export function asCargoOrders(value: unknown): CargoOrders {
  const { unload, load, longest } = (value ?? {}) as Partial<Record<keyof CargoOrders, unknown>>;
  const [off, on] = [UNLOADS.find((one) => one === unload), LOADS.find((one) => one === load)];
  const most = Number.isFinite(longest) ? Math.min(MOST_LONGEST, Math.max(LEAST_LONGEST, longest as number)) : LONGEST;
  return {
    ...(off && off !== 'here' && { unload: off }), ...(on && on !== 'waiting' && { load: on }),
    ...((on === 'full' || on === 'dig') && most !== LONGEST && { longest: most }),
  };
}

/** One stay of a run at a stop, by a name. */
export const stayName = ({ startedAt }: { startedAt?: number | null }, { legSeq }: { legSeq: number }): string => `${startedAt ?? 0}:${legSeq}`;

/** The stop with these orders instead of what it had. */
export function withOrders<Stop extends CargoOrders>({ unload: _u, load: _l, longest: _w, ...stop }: Stop, orders: CargoOrders): Omit<Stop, keyof CargoOrders> & CargoOrders {
  return { ...stop, ...asCargoOrders(orders) };
}

// ── What goes where ──────────────────────────────────────────────────────────

/** A stop of a route, as far as its cargo goes. */
export interface CargoStop extends CargoOrders {
  berth?: { roomId: string };
}

/** Is that address in the station of this stop? */
export type IsIn<Stop> = (stop: Stop, place: Place) => boolean;

/** Is this crate set down where the ferry is now? */
export function comesOff<Stop extends CargoStop>(label: CrateLabel, stop: Stop, isIn: IsIn<Stop>): boolean {
  const order = unloadOf(stop);
  const to = goesTo(label);
  return order === 'all' || order === 'pass' || (order === 'here' && to !== null && isIn(stop, to));
}

/** Would it be set down at one of the `next` stops, if it was taken along? One with an address
 *  only there, whatever else is unloaded on the way. One without, wherever all is. (⛏️ Not where it
 *  docks nowhere.) */
export function isWanted<Stop extends CargoStop>(label: CrateLabel, next: readonly Stop[], isIn: IsIn<Stop>): boolean {
  const to = goesTo(label);
  return next.some((stop) => stop.berth && (to ? unloadOf(stop) !== 'none' && isIn(stop, to) : unloadOf(stop) === 'all' || unloadOf(stop) === 'pass'));
}

// ── In words ─────────────────────────────────────────────────────────────────

export const UNLOAD_WORDS: Record<Unload, string> = { here: 'FOR THIS STATION', all: 'EVERYTHING', pass: 'PASS ON', none: 'NOTHING' };
export const LOAD_WORDS: Record<Load, string> = { waiting: 'WHAT IS WAITING', full: 'WAIT UNTIL FULL', dig: 'DIG UNTIL FULL', none: 'NOTHING' };

/** What each comes to, for whoever is about to pick it. */
export const UNLOAD_HINTS: Record<Unload, string> = {
  here: 'Sets down the crates that are sent here.',
  all: 'Sets down every crate aboard.',
  pass: 'Sets down every crate for the next ship. Each keeps its address; one without goes in a rack marked OUT.',
  none: 'Keeps every crate aboard.',
};
export const LOAD_HINTS: Record<Load, string> = {
  waiting: 'Takes the crates for its next stops, and leaves on time.',
  full: 'Takes the crates for its next stops, and stays until it can carry no more.',
  dig: 'Its own mining robots dig, and it stays until they can bring in no more. They empty their hoppers into the crates in its racks.',
  none: 'Leaves empty.',
};

/** "10 min", "1 h". */
export const longestWords = (secs: number): string => (secs % 3600 === 0 ? `${secs / 3600} h` : `${Math.round(secs / 60)} min`);

/** The orders of a stop in a line of its route; '' for the standard ones. */
export function ordersWords(orders: CargoOrders): string {
  const [off, on] = [unloadOf(orders), loadOf(orders)];
  const says = [
    off === 'here' ? '' : off === 'pass' ? 'unload and pass on' : `unload ${off === 'all' ? 'everything' : 'nothing'}`,
    on === 'waiting' ? '' : on === 'none' ? 'leave empty' : `${on === 'dig' ? 'dig' : 'wait'} until full, ${longestWords(longestOf(orders))} at most`,
  ];
  return says.filter(Boolean).join(' · ');
}
