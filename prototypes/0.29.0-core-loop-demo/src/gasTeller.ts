/**
 * 🫙 Keeps the words on one of a station's gases right (gasWords.ts), from the room
 * the player is in: every game on a station does, and they agree, since they work it
 * out from the same atlas. main.ts asks for them about every three seconds, and puts
 * what they say in the atlas.
 *
 * Pinned by hydrogenHere.test.ts and co2Here.test.ts.
 */

import { SAID_AGAIN_MS, type GasTank, type GasWord } from './gasWords';

/** One game puts no two words there sooner after each other than this. And it
 *  says the same again only when that is due anyway, also where another game put
 *  something else in its place: the two don't agree (one of them may be older),
 *  and would go on for good. */
const APART_MS = 10_000;

/** Tanks that fill or empty together, and how fast. */
export interface GasStore {
  tanks: readonly GasTank[];
  rate: number;
}

/** What to put in the atlas now, by room; null: nothing. `clock`: one that nobody
 *  sets. */
export type GasTeller = (stores: readonly GasStore[], now?: number, clock?: number) => Record<string, GasWord> | null;

/** `wordsOf`: the new words that a store takes, if any. */
export function gasTeller(wordsOf: (tanks: readonly GasTank[], rate: number, now: number) => Record<string, GasWord>): GasTeller {
  let last: { said: string; at: number } | null = null;
  return (stores, now = Date.now(), clock = performance.now()) => {
    const words = stores.flatMap(({ tanks, rate }) => Object.entries(wordsOf(tanks, rate, now)));
    if (words.length === 0) return null;
    const said = JSON.stringify(stores.map(({ tanks, rate }) => [rate, tanks.map(({ roomId, hold }) => [roomId, hold])]));
    if (last && clock - last.at < (said === last.said ? SAID_AGAIN_MS : APART_MS)) return null;
    last = { said, at: clock };
    return Object.fromEntries(words);
  };
}
