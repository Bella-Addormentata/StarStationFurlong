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
 * is written down beside that and never gets less: each computer that `a` ever made a swap at
 * has a count of its own, which nobody else adds to. So none is forgotten or counted twice,
 * whoever hears of what in whatever order. (And an OK is to a swap at one of them, as it might
 * be taken up at two that have not heard of each other.)
 * What is whose there comes of what each of the two did themselves. So whoever had something
 * twice, at two computers that had not heard of each other, makes up for that, and never the
 * other.
 *
 * Pure: no DOM, no docs. Pinned by swaps.test.ts, and with several games by swapsRandom.test.ts.
 */

import type { Crate, CrateCount, CrateLabel } from './crates';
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

/** What changed hands in the `n`th round, the last that was made at some computer, and all that
 *  did in the ones `before` it that were made there. */
export type Round = Sides & { n: number; before: Sides };

/** What came of all that the two ever said. */
export interface Deal {
  /** The round that is on. It is over as the swap is made, or `b` is let go. */
  n: number;
  /** The last one made at each computer that `a` ever made any at, by the pack they had there… */
  made: ReadonlyMap<string, Round>;
  /** …and all that either has given for good. */
  gave: Sides;
}

/** What there is to say OK to: what lies on either side in the round that is on, how many units
 *  the two ever `put` there, and which computer `a` is `at`, by their pack. (So any change ends an
 *  OK, though the same may lie there again right after: something had to be put there for that.) */
export interface Offer {
  deal: Pick<Deal, 'n'>;
  lie: Sides;
  put: number;
  at: string;
}

/** What one of them said in the `n`th round: OK `to` these two sides, if the swap is made `at` that
 *  computer, or that they don't, or not any more. And which pack they had with them: `a` is where
 *  that is. */
export interface Said {
  n: number;
  to: Sides | null;
  put: number;
  pack: string;
  at: string;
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
/** Which mat this is a side of, and which one. */
export const matOf = (id: string): string => `mat-${id.slice('swap-'.length, -1)}`;
export const sideOf = (id: string): Side => (id.endsWith('a') ? 'a' : 'b');
/** What it says on the other one, going by what it says on this. */
export function twinOf(id: string, { by, at, opens }: CrateLabel): Pick<Crate, 'id' | 'label'> | null {
  return opens !== 'all' && opens[0] ? { id: sidesOf(matOf(id))[otherSide(sideOf(id))], label: { by: opens[0], at, opens: [by] } } : null;
}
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
/** All that lies there, whosever it is by now, and what is owed there, as for any other crate. */
export const allOn = ({ lies, theirs, back, twice }: Shared): Pick<Crate, 'ore' | 'owes'> => ({ ore: moreOre(lies, theirs), owes: moreOre(back, twice) });

/** Is there anything to swap? Something for nothing is a present, and there are sacks for
 *  that (sacks.ts). */
export const canSwap = ({ a, b }: Sides): boolean => oreTotal(a) > 0 && oreTotal(b) > 0;

/** Is this an OK to what lies there now, and has lain there ever since, where `a` is now? */
export const isOk = (said: Said | undefined, { deal: { n }, lie, put, at }: Offer): boolean =>
  said?.n === n && said.to !== null && said.put === put && said.at === at && canSwap(lie) && sameSides(said.to, lie);

/** Can `b` not touch their side? Not once they said OK, until that round is over. */
export const isBound = (said: Said | undefined, { n }: Pick<Deal, 'n'>): boolean => said?.n === n;

/** What the game of `a` makes of it: the swap, if both say OK to what lies there; that `b` is let
 *  go, if they take their OK back or it was to something else; or null, nothing yet. */
export function decided(now: Offer, said: Partial<Record<Side, Said>>): 'swap' | 'let go' | null {
  if (!isBound(said.b, now.deal)) return null;
  if (!isOk(said.b, now)) return 'let go';
  return isOk(said.a, now) ? 'swap' : null;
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
  const round = (value ?? {}) as Partial<Record<keyof Round, unknown>>;
  const [sides, before] = [asSides(round), asSides(round.before)];
  return sides && before && isNumber(round.n) ? { n: round.n, ...sides, before } : null;
}

/** What came of it so far: something was swapped in these rounds, and in those that are `off`
 *  nothing was, as `b` was let go. The one after all of them is on. */
export function dealOf(made: Deal['made'] = new Map(), off: readonly number[] = []): Deal {
  const rounds = [...made.values()];
  const gave = (side: Side): OreCount => rounds.reduce((sum, { [side]: ore, before }) => moreOre(sum, moreOre(before[side], ore)), noOre());
  return { n: Math.max(-1, ...rounds.map(({ n }) => n), ...off) + 1, made, gave: { a: gave('a'), b: gave('b') } };
}

/** …and what comes of it as `a` makes the swap, with this pack: that is what lies there. */
export function swapped({ made, n }: Deal, pack: string, { a, b }: Sides): Deal {
  const { gave: before } = dealOf(new Map([...made].filter(([at]) => at === pack)));
  return dealOf(new Map(made).set(pack, { n, a, b, before }));
}

/** What one of them said, or undefined for anything else. */
export function asSaid(value: unknown): Said | undefined {
  const { n, to, put, pack, at } = (value ?? {}) as Partial<Record<keyof Said, unknown>>;
  return isNumber(n) && isNumber(put) && typeof pack === 'string' && typeof at === 'string' ? { n, to: asSides(to), put, pack, at } : undefined;
}
