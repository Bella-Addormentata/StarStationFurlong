/**
 * 🔋 Hydrogen, a station's battery.
 *
 * Dorkmo's ask (2026-12-24): "Perhaps we could add a furniture machine for a
 * fuel cell system. This would allow for hydrogen to be used as a battery.
 * Paired with an electrolosis machine".
 *
 * An electrolysis machine takes power its station has to spare, splits water
 * with it and keeps the hydrogen in its tank; while the station is short, its
 * fuel cells make power of that hydrogen. Half of what goes in comes back.
 * Where the power goes, and when, is in stationPower.ts.
 *
 * What a tank holds is worked out from the clock, never counted down: a word on
 * a module's store says how much it held at a time and how fast that changed,
 * so it fills with nobody there too. It empties only while somebody is on the
 * station: a word on that counts for some minutes, and is said again for as long
 * as it lasts. The word is on the module's entry in the station atlas
 * (stationAtlas.ts), dated like its power: the later one counts, whichever way it
 * came round. Any game on the station that finds a word no longer right puts a
 * new one there (hydrogenHere.ts).
 *
 * Pure, and it imports nothing: the station's atlas loads it. Pinned by
 * hydrogen.test.ts.
 */

/** The most power one electrolysis machine takes for hydrogen, in watts. */
export const SPLIT_W = 4000;
/** What a fuel cell makes of hydrogen for each watt that went into it. */
export const GIVES_BACK = 0.5;
/** What the tank of one electrolysis machine holds, in the watt-hours a fuel
 *  cell makes of it: five hours to fill, and an evening's worth. */
export const TANK_WH = 10_000;
/** The most power one fuel cell gives, in watts. */
export const FUEL_CELL_W = 10_000;

/** What one module's tanks held at a time, and how that changes since. */
export interface HydrogenWord {
  /** Watt-hours at `at`. */
  held: number;
  /** The most they hold. */
  hold: number;
  /** Watts: what goes in, less than nothing for what goes out. */
  rate: number;
  /** In ms, like PowerNews.at. */
  at: number;
}

const HOUR_MS = 3_600_000;

/** Players leave, all at once perhaps, with nobody there to say that the power
 *  they needed isn't needed any more. So a word on tanks that empty counts for
 *  this long… */
export const EMPTIES_FOR_MS = 10 * 60_000;
/** …and is said again this often. */
export const SAID_AGAIN_MS = 5 * 60_000;

/** What the tanks hold at `now`. (Before the word's own time, on a clock that
 *  is behind: what they held then.) */
export function heldAt({ held, hold, rate, at }: HydrogenWord, now: number): number {
  const ms = Math.min(Math.max(0, now - at), rate < 0 ? EMPTIES_FOR_MS : Infinity);
  return Math.min(hold, Math.max(0, held + (rate * ms) / HOUR_MS));
}

/** The later of two words on one module's hydrogen, `a` where neither is. */
export const laterHydrogen = (a: HydrogenWord | undefined, b: HydrogenWord | undefined): HydrogenWord | undefined =>
  (a && (!b || b.at <= a.at) ? a : b);

/** More than any module has. */
const MAX = 1_000_000_000;

/** A word as read off the wire, or undefined if it makes no sense. */
export function cleanHydrogen(v: unknown): HydrogenWord | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { held, hold, rate, at } = v as Partial<HydrogenWord>;
  const amount = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= MAX;
  if (!amount(held) || !amount(hold) || held > hold) return undefined;
  if (typeof rate !== 'number' || !Number.isInteger(rate) || Math.abs(rate) > MAX) return undefined;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return undefined;
  return { held, hold, rate, at };
}

// ── The tanks of a station together ──────────────────────────────────────────

/** One module's tanks. */
export interface Tank {
  roomId: string;
  /** The most they hold now, by what stands in the module. */
  hold: number;
  /** The last word on what they held; undefined: nothing yet, so nothing is in
   *  them. */
  word?: HydrogenWord;
}

/** What is in them now. They are all as full as each other, so where some were
 *  taken out since the last word, their part of it went with them. */
export function inTank({ hold, word }: Tank, now: number): number {
  if (!word) return 0;
  const held = heldAt(word, now);
  return hold < word.hold ? (held * hold) / word.hold : held;
}

/** How fast that changes by the last word on it: not at all once it is full or
 *  empty, or the word no longer counts. */
function flowOf(tank: Tank, now: number): number {
  const { rate, at } = tank.word ?? { rate: 0, at: now };
  const held = inTank(tank, now);
  if (rate < 0) return held > 0 && now - at < EMPTIES_FOR_MS ? rate : 0;
  return held < tank.hold ? rate : 0;
}

/** Is it time to say again that this one empties? */
const toSayAgain = (tank: Tank, now: number): boolean => flowOf(tank, now) < 0 && now - tank.word!.at >= SAID_AGAIN_MS;

/**
 * The new words it takes for these tanks to fill at `rate` watts together (less
 * than nothing: to empty), by room; none while the words there are still say
 * so. What goes in is shared by the room there is in each, and what goes out by
 * what is in it, so they are all full, and all empty, at about the same time.
 */
export function hydrogenWords(tanks: readonly Tank[], rate: number, now: number): Record<string, HydrogenWord> {
  const room = (tank: Tank): number => (rate < 0 ? inTank(tank, now) : tank.hold - inTank(tank, now));
  const all = tanks.reduce((sum, tank) => sum + room(tank), 0);
  const shareOf = (tank: Tank): number => (all > 0 ? Math.round((rate * room(tank)) / all) || 0 : 0);
  const flow = tanks.reduce((sum, tank) => sum + flowOf(tank, now), 0);
  // A word is wrong that says something of other tanks than there are now (one
  // was put in, or taken out), and so is one by which a tank does nothing that
  // has its share: it may be new here, and the others would get all of it.
  const wrong = (tank: Tank): boolean => toSayAgain(tank, now)
    || (tank.word !== undefined && tank.word.hold !== tank.hold)
    || (flowOf(tank, now) === 0 && shareOf(tank) !== 0);
  // (The shares are whole watts: together they can be off by a few.)
  if (Math.abs(flow - rate) <= tanks.length && !tanks.some(wrong)) return {};
  const words: Record<string, HydrogenWord> = {};
  for (const tank of tanks) {
    const { roomId, hold, word } = tank;
    const next = shareOf(tank);
    if (!word && next === 0) continue;
    Object.defineProperty(words, roomId, {
      value: { held: inTank(tank, now), hold, rate: next, at: Math.max(now, (word?.at ?? 0) + 1) },
      enumerable: true, configurable: true, writable: true,
    });
  }
  return words;
}
