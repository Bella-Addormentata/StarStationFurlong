/**
 * 🫙 What the gas tanks of a station hold, worked out from the clock and never
 * counted down: 🔋 hydrogen (hydrogen.ts) and 🌫️ CO₂ (co2.ts).
 *
 * A word on a module's tanks says how much they held at a time and how fast that
 * changed. One way a gas goes with nobody there too. The other way it goes only
 * while somebody is on the station, who needs what comes out or breathes out what
 * goes in: a word on that counts for some minutes, and is said again for as long as
 * it lasts. The word is on the module's entry in the station atlas
 * (stationAtlas.ts), dated like its power: the later one counts, whichever way it
 * came round. Any game on the station that finds a word no longer right puts a new
 * one there (gasTeller.ts).
 *
 * 🛢️ What goes into gas cans and comes out of them is counted in the module's own records
 * (tapsDoc.ts), and a word says how much of that it has in it. So where two who knew nothing of
 * each other each said something of the tanks, and only the later word counts, the module's own
 * game sees what is missing there, and puts it right.
 *
 * Pure, and it imports nothing: the station's atlas loads it. Pinned by
 * hydrogen.test.ts and co2.test.ts.
 */

/** What one module's tanks held at a time, and how that changes since. */
export interface GasWord {
  /** How much at `at`. */
  held: number;
  /** The most they hold. */
  hold: number;
  /** What goes in within an hour, less than nothing for what goes out. */
  rate: number;
  /** In ms, like PowerNews.at. */
  at: number;
  /** 🛢️ How much of what ever came in out of gas cans, less what went out in them, it has in it. A
   *  word of a game that knows nothing of those doesn't say (co2Here.ts settleCo2). */
  cans?: number;
}

/** The way a gas goes only while somebody is there. */
export type Manned = 'in' | 'out';

const HOUR_MS = 3_600_000;

/** Players leave, all at once perhaps, with nobody there to say that it goes no
 *  further. So a word on what takes somebody there counts for this long… */
export const COUNTS_FOR_MS = 10 * 60_000;
/** …and is said again this often. */
export const SAID_AGAIN_MS = 5 * 60_000;

const isManned = (rate: number, manned: Manned): boolean => (manned === 'in' ? rate > 0 : rate < 0);

/** What the tanks hold at `now`. (Before the word's own time, on a clock that
 *  is behind: what they held then.) */
export function heldAt({ held, hold, rate, at }: GasWord, now: number, manned: Manned): number {
  const ms = Math.min(Math.max(0, now - at), isManned(rate, manned) ? COUNTS_FOR_MS : Infinity);
  return Math.min(hold, Math.max(0, held + (rate * ms) / HOUR_MS));
}

/** The later of two words on one module's tanks (or on anything else that is dated), `a` where
 *  neither is. */
export const laterWord = <Word extends { at: number }>(a: Word | undefined, b: Word | undefined): Word | undefined => (a && (!b || b.at <= a.at) ? a : b);

/** More than any module has. */
const MAX = 1_000_000_000;

/** A word as read off the wire, or undefined if it makes no sense. */
export function cleanWord(v: unknown): GasWord | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { held, hold, rate, at, cans } = v as Partial<GasWord>;
  const amount = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= MAX;
  if (!amount(held) || !amount(hold) || held > hold) return undefined;
  if (typeof rate !== 'number' || !Number.isInteger(rate) || Math.abs(rate) > MAX) return undefined;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return undefined;
  return { held, hold, rate, at, ...(typeof cans === 'number' && Math.abs(cans) <= MAX && { cans }) };
}

// ── The tanks of a station together ──────────────────────────────────────────

/** One module's tanks. */
export interface GasTank {
  roomId: string;
  /** The most they hold now, by what there is of them. */
  hold: number;
  /** The last word on what they held; undefined: nothing yet, so nothing is in
   *  them. */
  word?: GasWord;
}

/** What is in them now. They are all as full as each other, so where some were
 *  taken away since the last word, their part of it went with them. */
export function inTank({ hold, word }: GasTank, now: number, manned: Manned): number {
  if (!word) return 0;
  const held = heldAt(word, now, manned);
  return hold < word.hold ? (held * hold) / word.hold : held;
}

/** How fast that is to change by the last word on it: not at all once the word no
 *  longer counts… */
const rateOf = ({ word }: GasTank, now: number, manned: Manned): number =>
  (word && !(isManned(word.rate, manned) && now - word.at >= COUNTS_FOR_MS) ? word.rate : 0);

/** …and how fast it does: not at all once it is full, or empty. */
function flowOf(tank: GasTank, now: number, manned: Manned): number {
  const [rate, held] = [rateOf(tank, now, manned), inTank(tank, now, manned)];
  return (rate < 0 ? held > 0 : held < tank.hold) ? rate : 0;
}

/** A new word on one: later than the last, whatever the clock here says. */
const wordOn = ({ hold, word }: GasTank, held: number, rate: number, now: number, cans = word?.cans): GasWord =>
  ({ held, hold, rate, at: Math.max(now, (word?.at ?? 0) + 1), ...(cans !== undefined && { cans }) });

/** 🛢️ The new word on one by which it has `cans` in it, all that ever came in out of gas cans less what
 *  went out in them, and not `had`, as the last one; null where that comes to nothing. What a full
 *  tank has no room for, or an empty one owes, is made up for as soon as it can be, but no less than
 *  `least` of it at a time: that may go on for hours, and everybody gets every word. */
export function withCans(tank: GasTank, had: number, cans: number, now: number, manned: Manned, least: number): GasWord | null {
  const held = inTank(tank, now, manned);
  const is = Math.min(tank.hold, Math.max(0, held + cans - had));
  const enough = Math.max(1, Math.min(least, Math.abs(cans - had)));
  return Math.abs(is - held) < enough - 0.5 ? null : wordOn(tank, is, rateOf(tank, now, manned), now, had + is - held);
}

/**
 * The new words it takes for these tanks to fill at `rate` together (less than
 * nothing: to empty), by room; none while the words there are still say so. What
 * goes in is shared by the room there is in each, and what goes out by what is in
 * it, so they are all full, and all empty, at about the same time.
 */
export function gasWords(tanks: readonly GasTank[], rate: number, now: number, manned: Manned): Record<string, GasWord> {
  const inside = (tank: GasTank): number => inTank(tank, now, manned);
  const flowIn = (tank: GasTank): number => flowOf(tank, now, manned);
  const room = (tank: GasTank): number => (rate < 0 ? inside(tank) : tank.hold - inside(tank));
  const all = tanks.reduce((sum, tank) => sum + room(tank), 0);
  const shareOf = (tank: GasTank): number => (all > 0 ? Math.round((rate * room(tank)) / all) || 0 : 0);
  const flow = tanks.reduce((sum, tank) => sum + flowIn(tank), 0);
  // Is it time to say this again?
  const isOld = (tank: GasTank): boolean => isManned(flowIn(tank), manned) && now - tank.word!.at >= SAID_AGAIN_MS;
  // A word is wrong that says something of other tanks than there are now (one
  // was put up, or taken away), and so is one by which a tank does nothing that
  // has its share: it may be new here, and the others would get all of it.
  const wrong = (tank: GasTank): boolean => isOld(tank)
    || (tank.word !== undefined && tank.word.hold !== tank.hold)
    || (flowIn(tank) === 0 && shareOf(tank) !== 0);
  // (The shares are whole numbers: together they can be off by a few.)
  if (Math.abs(flow - rate) <= tanks.length && !tanks.some(wrong)) return {};
  return Object.fromEntries(tanks.filter((tank) => tank.word || shareOf(tank) !== 0).map((tank) => [tank.roomId, wordOn(tank, inside(tank), shareOf(tank), now)]));
}

/** The new words by which so much is gone out of these tanks at once, the same part of
 *  what is in each, and all else goes on; null where there is not as much. */
export function takenOut(tanks: readonly GasTank[], amount: number, now: number, manned: Manned): Record<string, GasWord> | null {
  const all = tanks.reduce((sum, tank) => sum + inTank(tank, now, manned), 0);
  // (What is in them is worked out by the millisecond, and rounded.)
  if (amount > all + 0.001) return null;
  const stays = Math.max(0, 1 - amount / all);
  return Object.fromEntries(tanks.map((tank) => [tank, inTank(tank, now, manned)] as const).filter(([, held]) => held > 0)
    .map(([tank, held]) => [tank.roomId, wordOn(tank, held * stays, rateOf(tank, now, manned), now)]));
}
