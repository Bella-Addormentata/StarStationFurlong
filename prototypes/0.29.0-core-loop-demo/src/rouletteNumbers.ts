/**
 * 🖥🎡 A roulette wheel's last numbers, as the screen in its table shows them
 * (rouletteCrt.ts): the same for everybody in the room, whoever saw them fall.
 *
 * The room's records of a round don't last. A players' table is trimmed to a
 * checkpoint every twenty rounds or after a quiet minute (computedTable.ts
 * TRIMS), and an owner-run one holds its newest result alone. So the numbers
 * are kept beside them, in the room's data (casinoDoc `nums:<tableId>`): a page
 * adds each result to that list once its ball lies still there
 * (casinoTableSession.ts showNumbers), and a guest who comes in late, or a
 * player back tomorrow, reads it.
 *
 * Of a round the room still holds, its own records say the number, whatever
 * the list says: a round decided another way (a rewrite) shows its new number
 * at once, and the list is mended after it.
 *
 * The list decides nothing. No bet, no result and no payout reads it; what a
 * changed client writes there is a wrong number on a screen, until the rounds
 * after it have pushed it off.
 */

/** How many numbers are kept, and shown. */
export const NUMBERS_KEPT = 12;

/** `nums:<tableId>`: the numbers of the table's incarnation `inc`, newest
 *  first, each with its round; and, while there is room for them, those of
 *  the incarnations before it (the wheel handed over to the owner's robot, or
 *  back to the players), whose rounds counted from 1 too. */
export interface KeptNumbers {
  inc: string;
  n: ReadonlyArray<readonly [round: number, pocket: number]>;
  old?: readonly number[];
}

/** What this page can say itself of a table's rounds. */
export interface WheelRounds {
  inc: string;
  /** Round → pocket of those it knows a number of. */
  known: ReadonlyMap<number, number>;
  /** The rounds up to this one the room holds no records of (the known ones
   *  aside): the list alone tells of them. */
  from: number;
  /** The last round whose number may show: no later one's ball lies still
   *  here yet. */
  upTo: number;
}

const isPocket = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 36;

/** The shape guard: the list crosses the room doc's trust boundary (anyone
 *  there can write anything). Null for junk, which reads as no list. */
export function asKeptNumbers(v: unknown): KeptNumbers | null {
  if (typeof v !== 'object' || v === null) return null;
  const { inc, n, old } = v as Partial<Record<keyof KeptNumbers, unknown>>;
  if (typeof inc !== 'string' || inc.length > 128) return null;
  if (!Array.isArray(n) || n.length > NUMBERS_KEPT) return null;
  let last = Infinity;
  for (const e of n) {
    if (!Array.isArray(e) || e.length !== 2 || !Number.isSafeInteger(e[0]) || e[0] < 1 || e[0] >= last || !isPocket(e[1])) return null;
    last = e[0];
  }
  if (old !== undefined && !(Array.isArray(old) && old.length <= NUMBERS_KEPT && old.every(isPocket))) return null;
  return v as KeptNumbers;
}

/** The numbers a list holds, newest first. */
export function numbersOf(k: KeptNumbers | null): number[] {
  return k ? [...k.n.map(([, pocket]) => pocket), ...(k.old ?? [])].slice(0, NUMBERS_KEPT) : [];
}

/** The numbers as this page should show them: its own rounds' over the
 *  room's list. */
export function numbersSeen(kept: KeptNumbers | null, w: WheelRounds): KeptNumbers {
  const same = kept?.inc === w.inc;
  const rounds = new Map<number, number>();
  if (same) for (const [r, pocket] of kept.n) if (r <= w.from) rounds.set(r, pocket);
  for (const [r, pocket] of w.known) rounds.set(r, pocket);
  const n = [...rounds].filter(([r]) => r <= w.upTo).sort((a, b) => b[0] - a[0]).slice(0, NUMBERS_KEPT);
  const old = (same ? kept.old ?? [] : numbersOf(kept)).slice(0, NUMBERS_KEPT - n.length);
  return { inc: w.inc, n, ...(old.length > 0 ? { old } : {}) };
}

/** Does the room's list lack what this page shows (`seen`), up to round
 *  `upTo`? Not when the list is ahead: another page's ball lay still first.
 *  Nor when the same numbers would only go over to an incarnation that has
 *  none of its own yet. */
export function listLacks(kept: KeptNumbers | null, seen: KeptNumbers, upTo: number): boolean {
  if (kept?.inc !== seen.inc) return seen.n.length > 0 || numbersOf(kept).join() !== numbersOf(seen).join();
  if (kept.n.length > 0 && kept.n[0][0] > upTo) return false;
  return JSON.stringify([kept.n, kept.old]) !== JSON.stringify([seen.n, seen.old]);
}

/** The pages in the room take turns at adding a round's number, over this
 *  long, so that one of them does it and the others find it done. */
export const NUMBERS_TURN_MS = 2_000;

/** When player `me`'s turn at round `r` of incarnation `inc` comes, from the
 *  moment its ball lies still there. */
export function numbersTurn(me: string, inc: string, r: number): number {
  let h = 2166136261;
  for (const ch of `${r}|${inc}|${me}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0) % NUMBERS_TURN_MS;
}
