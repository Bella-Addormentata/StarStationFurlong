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

import { isFairOnlyInc } from './computedFairOnly';

/** How many numbers are kept, and shown. */
export const NUMBERS_KEPT = 12;

/** `nums:<tableId>`: the numbers, by the incarnation of the table they fell in,
 *  each with its round there; the newest first in both. (A wheel handed over
 *  to the owner's robot, or back to the players, is a new incarnation, whose
 *  rounds count from 1 again.) By those names a page tells one number from
 *  another, and by `nth`, the count of the table's removals before it, which
 *  incarnation is the later one (latestFirst): whatever it hears of first,
 *  that the wheel changed hands or a list some other page has written since. */
export type KeptNumbers = ReadonlyArray<{
  readonly inc: string;
  readonly nth: number;
  readonly n: ReadonlyArray<readonly [round: number, pocket: number]>;
}>;

/** What this page can say itself of a table's rounds. */
export interface WheelRounds {
  /** The incarnation its wheel is in, and that one's `nth`. */
  inc: string;
  nth: number;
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
  if (!Array.isArray(v)) return null;
  let left = NUMBERS_KEPT;
  let before = Infinity;
  const incs = new Set<string>();
  for (const part of v as unknown[]) {
    if (typeof part !== 'object' || part === null) return null;
    const { inc, nth, n } = part as { inc?: unknown; nth?: unknown; n?: unknown };
    if (typeof inc !== 'string' || inc.length > 128 || incs.has(inc)) return null;
    incs.add(inc);
    if (!Number.isSafeInteger(nth) || (nth as number) < 0 || (nth as number) > before) return null;
    before = nth as number;
    if (!Array.isArray(n) || n.length === 0 || n.length > left) return null;
    left -= n.length;
    let last = Infinity;
    for (const e of n as unknown[]) {
      if (!Array.isArray(e) || e.length !== 2 || !Number.isSafeInteger(e[0]) || e[0] < 1 || e[0] >= last || !isPocket(e[1])) return null;
      last = e[0] as number;
    }
  }
  return v as KeptNumbers;
}

/** The numbers a list holds, newest first. */
export function numbersOf(k: KeptNumbers | null): number[] {
  return (k ?? []).flatMap(({ n }) => n.map(([, pocket]) => pocket));
}

type Part = KeptNumbers[number];

/** The order of two incarnations, the later one first. Each ends with its
 *  removal's mark before the next one opens, so the later one has more of them
 *  before it. Only a FAIR ONLY game ends without (casinoDoc computedIncEnded):
 *  the one after it has as many, so of two with as many the FAIR ONLY one is
 *  the earlier. */
const latestFirst = (a: Omit<Part, 'n'>, b: Omit<Part, 'n'>): number =>
  b.nth - a.nth || Number(isFairOnlyInc(a.inc)) - Number(isFairOnlyInc(b.inc));

/** What a list has of incarnation `inc`. */
const partOf = (k: KeptNumbers | null, inc: string): Part | undefined => k?.find((part) => part.inc === inc);

/** The round of a part's newest number (0: none). */
const newestOf = (part: Part | undefined): number => part?.n[0]?.[0] ?? 0;

/** Rounds with their numbers, newest first; of a round there twice, the
 *  later entry's. */
const inOrder = (n: Iterable<readonly [number, number]>): Part['n'] => [...new Map(n)].sort((a, b) => b[0] - a[0]);

/** The last `count` numbers of some incarnations. */
function lastOf(parts: KeptNumbers, count: number): KeptNumbers {
  let left = count;
  return [...parts].sort(latestFirst).map(({ inc, nth, n }) => {
    const some = n.slice(0, left);
    left -= some.length;
    return { inc, nth, n: some };
  }).filter(({ n }) => n.length > 0);
}

/** The most numbers a page keeps in mind of a wheel: those that show, and what
 *  it knows of but can't show yet. */
const KNOWN_MAX = 3 * NUMBERS_KEPT;

/** The room's list `kept`, newly read, and all this page knew before (`all`),
 *  as one: pages that write at the same time, or late, don't know of each
 *  other's numbers. Of a round in both the room's says the number; and
 *  nothing is left once the list is gone, as with a table taken out. */
export function merged(kept: KeptNumbers | null, all: KeptNumbers): KeptNumbers {
  if (!kept) return [];
  const parts = new Map(all.map((part) => [part.inc, part]));
  for (const { inc, nth, n } of kept) {
    const mine = parts.get(inc);
    parts.set(inc, { inc, nth: Math.max(nth, mine?.nth ?? 0), n: inOrder([...(mine?.n ?? []), ...n]) });
  }
  return lastOf([...parts.values()], KNOWN_MAX);
}

/** All a page knows (`k`) with its own rounds laid over it, one whose ball
 *  still rolls here too. A later incarnation than its own stays in it, for
 *  this page has yet to hear that the wheel changed hands; unless the wheel
 *  goes on here, which says that it hasn't. */
export function withRounds(k: KeptNumbers, w: WheelRounds): KeptNumbers {
  const was = partOf(k, w.inc);
  const n = inOrder([...(was?.n ?? []).filter(([r]) => r <= w.from), ...w.known]);
  const own: Part = { inc: w.inc, nth: Math.max(w.nth, was?.nth ?? 0), n };
  const goesOn = newestOf(own) > newestOf(was);
  return lastOf([own, ...k.filter((part) => part !== was && !(goesOn && latestFirst(part, own) < 0))], KNOWN_MAX);
}

/** What the room's list should say, by all this page knows: the last numbers,
 *  but none whose ball still rolls here. */
export function listDue(all: KeptNumbers, w: WheelRounds | null): KeptNumbers {
  return lastOf(all.map((part) => (part.inc === w?.inc ? { ...part, n: part.n.filter(([r]) => r <= w.upTo) } : part)), NUMBERS_KEPT);
}

/** The numbers that show: those, up to the incarnation this page's wheel is in. */
export function numbersSeen(all: KeptNumbers, w: WheelRounds | null): number[] {
  const own = w && { inc: w.inc, nth: Math.max(w.nth, partOf(all, w.inc)?.nth ?? 0) };
  return numbersOf(listDue(own ? all.filter((part) => latestFirst(part, own) >= 0) : all, w));
}

/** Does the room's list lack something of what it should say (`due`)? Not
 *  when it is ahead of this page, by no more rounds than it has room for:
 *  another page's ball lay still first. */
export function listLacks(kept: KeptNumbers | null, due: KeptNumbers, w: WheelRounds | null): boolean {
  const ahead = w ? newestOf(partOf(kept, w.inc)) - w.upTo : 0;
  return !(ahead > 0 && ahead <= NUMBERS_KEPT) && JSON.stringify(kept ?? []) !== JSON.stringify(due);
}

/** The pages in the room take turns at adding a round's number, over this
 *  long, so that one of them does it and the others find it done. */
export const NUMBERS_TURN_MS = 2_000;

/** When player `me`'s turn at the newest round of `list` comes, from the
 *  moment its ball lies still there. */
export function numbersTurn(me: string, list: KeptNumbers): number {
  let h = 2166136261;
  for (const ch of `${newestOf(list[0])}|${list[0]?.inc}|${me}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0) % NUMBERS_TURN_MS;
}
