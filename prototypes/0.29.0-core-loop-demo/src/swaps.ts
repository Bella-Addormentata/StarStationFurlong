/**
 * 🤝 A swap between two players in one room: each puts something down on their side of a mat,
 * and once both have said OK to the same two sides, those change hands in the same moment.
 *
 * The two play on computers of their own and hear of each other late. So that nobody ever has
 * both sides, or neither, only one of them decides (`a`, the one whose key comes first): the
 * swap is made as that one's game finds both OKs to what lies there. Until then the other (`b`)
 * can't touch their side once they said OK, as the swap may have been made already. They can
 * take their OK back, but have to wait for the game of `a` to let them go.
 *
 * What lies there is counted as in two crates (crates.ts), one for each side. What was swapped
 * is written down beside that, by the round in which it was, and nothing is ever taken off that.
 * What is whose there comes of what each of the two did themselves. So whoever had something
 * twice, at two computers that had not heard of each other, makes up for that, and never the
 * other.
 *
 * Pure: no DOM, no docs. Pinned by swaps.test.ts, and with several games by swapsRandom.test.ts.
 */

import type { CrateCount } from './crates';
import { hash53 } from './hash53';
import { asOreCount, lessOre, moreOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';

export type Side = 'a' | 'b';
export const otherSide = (side: Side): Side => (side === 'a' ? 'b' : 'a');

/** Some ore and ice on either side. */
export type Sides = Record<Side, OreCount>;

/** How much of the floor the mat covers, m: each half of it is as wide as that and half as deep,
 *  and `a` has the one at its front. */
export const MAT = { w: 1, d: 1.7 } as const;

/** What changed hands in the `n`th round. */
export type Round = Sides & { n: number };

/** What came of all that the two ever said. */
export interface Deal {
  /** The round that is on. It is over as the swap is made, or `b` is let go. */
  n: number;
  /** What changed hands, by the round in which it did… */
  made: ReadonlyMap<number, Sides>;
  /** …and all that either has given for good. */
  gave: Sides;
}

/** What one of them said in the `n`th round: OK `to` these two sides, or that they take that
 *  back. And which pack they had with them, that is at which computer they were. */
export interface Said {
  n: number;
  to: Sides | null;
  pack: string;
}

/** What the mat of two players in this room is called, and their sides of it: the same in both
 *  their games, and another in every other room. */
export function swapIds(room: string, one: string, other: string): { mat: string } & Record<Side, string> {
  const mat = `mat-${hash53(JSON.stringify([room, ...[one, other].sort()]))}`;
  return { mat, ...sidesOf(mat) };
}
/** The sides of this one. */
export function sidesOf(mat: string): Record<Side, string> {
  const id = mat.slice('mat-'.length);
  return { a: `swap-${id}a`, b: `swap-${id}b` };
}
/** Which mat this is a side of. */
export const matOf = (side: string): string => `mat-${side.slice('swap-'.length, -1)}`;
/** Which side of it is this player's. */
export const sideFor = (me: string, other: string): Side => (me < other ? 'a' : 'b');

/** (Kinds that this version doesn't know, too.) */
const same = (one: OreCount, other: OreCount): boolean => oreTotal(lessOre(one, other)) + oreTotal(lessOre(other, one)) === 0;
export const sameSides = (one: Sides, other: Sides): boolean => same(one.a, other.a) && same(one.b, other.b);

/** What is whose on one side, going by all that its owner ever put there and took back, what of it
 *  was `given`, and how much of that the other `took`. */
export interface Shared {
  /** Lies there to be swapped. */
  lies: OreCount;
  /** Is the other's, and waits for them. */
  theirs: OreCount;
  /** Its owner took this back though it was given: it goes off what they put there next… */
  back: OreCount;
  /** …and the other took this twice: it goes off what is given to them next. */
  twice: OreCount;
}
export function shared({ in: put, out }: Pick<CrateCount, 'in' | 'out'>, given: OreCount, took: OreCount): Shared {
  const gone = moreOre(out, given);
  return { lies: lessOre(put, gone), theirs: lessOre(given, took), back: lessOre(gone, put), twice: lessOre(took, given) };
}

/** Is there anything to swap? Something for nothing is a present, and there are sacks for
 *  that (sacks.ts). */
export const canSwap = ({ a, b }: Sides): boolean => oreTotal(a) > 0 && oreTotal(b) > 0;

/** Is this an OK to what lies there now? */
export const isOk = (said: Said | undefined, { n }: Pick<Deal, 'n'>, lie: Sides): boolean => said?.n === n && said.to !== null && canSwap(lie) && sameSides(said.to, lie);

/** Can `b` not touch their side? Not once they said OK, until that round is over. */
export const isBound = (said: Said | undefined, { n }: Pick<Deal, 'n'>): boolean => said?.n === n;

/** What the game of `a` makes of it: the swap, if both say OK to what lies there; that `b` is let
 *  go, if they take their OK back or it was to something else; or null, nothing yet. */
export function decided(deal: Pick<Deal, 'n'>, lie: Sides, said: Partial<Record<Side, Said>>): 'swap' | 'let go' | null {
  if (!isBound(said.b, deal)) return null;
  if (!isOk(said.b, deal, lie)) return 'let go';
  return isOk(said.a, deal, lie) ? 'swap' : null;
}

// ── What others wrote ────────────────────────────────────────────────────────

const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Two sides out of a room's record, or null for anything else. */
export function asSides(value: unknown): Sides | null {
  const { a, b } = (value ?? {}) as Partial<Record<Side, unknown>>;
  const [one, other] = [a, b].map((side) => asOreCount(side, Number.MAX_SAFE_INTEGER));
  return one && other ? { a: one, b: other } : null;
}

/** What changed hands in a round, or null for anything else. */
export function asRound(value: unknown): Round | null {
  const [{ n }, sides] = [(value ?? {}) as { n?: unknown }, asSides(value)];
  return sides && isNumber(n) ? { n, ...sides } : null;
}

/** What came of it so far: `made` is all that was swapped, by the round, and in the rounds that
 *  are `off` nothing was, as `b` was let go. The one after all of those is on. */
export function dealOf(made: ReadonlyMap<number, Sides> = new Map(), off: Iterable<number> = []): Deal {
  const gave = (side: Side): OreCount => [...made.values()].reduce((sum, sides) => moreOre(sum, sides[side]), noOre());
  return { n: Math.max(-1, ...made.keys(), ...off) + 1, made, gave: { a: gave('a'), b: gave('b') } };
}

/** What one of them said, or undefined for anything else. */
export function asSaid(value: unknown): Said | undefined {
  const { n, to, pack } = (value ?? {}) as Partial<Record<keyof Said, unknown>>;
  return isNumber(n) && typeof pack === 'string' ? { n, to: asSides(to), pack } : undefined;
}
