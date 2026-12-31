/**
 * 🧵 What a SPINNING MACHINE is at (yarn.ts has what comes out of what). Players put raw materials into it by hand
 * (spinningHere.ts), with a recipe on its screen or without one, and turn on the valves for CO₂ and hydrogen. Then it spins
 * by itself, a spool every half minute.
 *
 * Pure: no DOM, no docs. Pinned by spinningHere.test.ts.
 */

import { asNamed, type Named } from './crates';
import { noOre, spoolsIn, type OreCount } from './ore';
import { GASES, STUFFS, asMix, has, isAllIn, isGas, spoolsOf, spun, type Gas, type Mix, type Solid, type YarnKind } from './yarn';

/** What it is spinning, or spun last. */
export interface Spin {
  /** Who began. */
  by: Named;
  /** When, in ms. */
  at: number;
  /** All that is in it. */
  mix: Mix;
  /** The crate that has the solid part of that (loadsDoc.ts). */
  load: string;
}
export function asSpin(value: unknown): Spin | null {
  const { by, at, mix, load } = (value ?? {}) as Partial<Record<keyof Spin, unknown>>;
  const [who, what] = [asNamed(by), asMix(mix)];
  return who && what && spun(what) && Number.isFinite(at) && typeof load === 'string' && load.length <= 64 ? { by: who, at: at as number, mix: what, load } : null;
}

export const SPOOL_MS = 30_000;
/** How much of it is done, 0 to 1. (Whoever began may have a clock that is ahead.) */
export const partSpun = ({ at, mix }: Pick<Spin, 'at' | 'mix'>, now: number): number => Math.min(1, Math.max(0, (now - at) / (spoolsOf(mix) * SPOOL_MS)));
export const isSpun = (one: Pick<Spin, 'at' | 'mix'>, now: number): boolean => partSpun(one, now) >= 1;

export type Gases = Readonly<Record<Gas, number>>;
export const NO_GAS: Gases = { co2: 0, hydrogen: 0 };

const SOLIDS = STUFFS.map(({ stuff }) => stuff).filter((stuff): stuff is Solid => !isGas(stuff));
/** All that is in a machine: what players put in, and what its valves are set to. */
export const mixOf = (goods: Readonly<OreCount>, gas: Gases): Mix =>
  Object.fromEntries([...SOLIDS.map((stuff) => [stuff, goods[stuff]] as const), ...GASES.map((stuff) => [stuff, gas[stuff]] as const)].filter(([, n]) => n > 0));
/** The part of a mix that comes out of packs, as goods. */
export const solidsOf = (mix: Mix): OreCount => ({ ...noOre(), ...Object.fromEntries(SOLIDS.map((stuff) => [stuff, has(mix, stuff)])) });

/** The yarn that is in there, or null. (There is one kind of it at a time, but for what two put in at once who hadn't heard of each other.) */
export function yarnIn(goods: Readonly<OreCount>): { yarn: YarnKind; spools: number } | null {
  const [yarn] = spoolsIn(goods);
  return yarn ? { yarn, spools: goods[yarn] } : null;
}

/** Is it all that the recipe says, and no more? Without one: is there anything to spin? */
export const isReady = (mix: Mix, needs: Mix | null): boolean => spun(mix) !== null && (!needs || (isAllIn(mix, needs) && isAllIn(needs, mix)));
