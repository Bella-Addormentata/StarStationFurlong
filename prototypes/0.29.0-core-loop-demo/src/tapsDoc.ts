/**
 * 🛢️ `taps` map binding: what players took out of the tanks of this module into gas cans
 * (gasCan.ts), and poured into them out of cans, or sent over a hose (hoseHere.ts).
 *
 *   `pack:<pack>` → all the hydrogen, oxygen and CO₂ that the player with this pack ever took out
 *                   of the tanks here (`in`: into a can), and all that they poured into them (`out`)
 *   `co2`         → the last word on the CO₂ in the tanks that says how much of that it has in it
 *                   (gasWords.ts GasWord): one of a game from before gas cans doesn't, and two games
 *                   that were out of touch may put an older one in the atlas again
 *   `tanks`       → what the tanks have, for a player next door who holds a hose to them
 *                   (tanksTold.ts)
 *   `dock:<door>` → ⛽ the last dock at that door at which the tanks filled up by themselves
 *                   (autoRefuel.ts): the module on the other side, and when it was made
 *
 * It is counted as for a crate (crates.ts CrateCount), and the pack has the same count
 * (orePack.ts pour), which this one follows (gasCanHere.ts): no two games ever write over each
 * other's, and what one was cut off from writing comes on its player's next visit. What is in the
 * tanks has it in it as soon as anybody's game knows both (shipDoc.ts Tapped, co2Here.ts).
 *
 * 💧 Water is not among it: the `water` map counts that, by packs that are called `<pack>.can`
 * (gasCanHere.ts), where a game from before gas cans finds it too.
 *
 * Rebinds per join from main.ts, right after shipDoc, whose tanks it is about.
 */

import type * as Y from 'yjs';
import { asCrateCount, moreCount, mostCount, noCount, type CrateCount } from './crates';
import { fluidOf, type Fluid } from './gasCan';
import type { GasWord } from './gasWords';
import { ofEach } from './propellants';
import { FUEL_METER_MAX, setTaps } from './shipDoc';
import { heardGas } from './stationAtlas';

/** Those that are counted here. */
const TAPPED: readonly Fluid[] = ['hydrogen', 'oxygen', 'carbondioxide'];

let boundDoc: Y.Doc | null = null;
let all: CrateCount | null = null;
const listeners = new Set<() => void>();

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindTapsDoc(doc: Y.Doc): void {
  boundDoc = doc;
  all = null;
  doc.getMap('taps').observe(() => {
    if (boundDoc !== doc) return;
    all = null;
    for (const listener of [...listeners]) listener();
  });
  setTaps(() => ({ went: ofEach((one) => tapped('in', one)), came: ofEach((one) => tapped('out', one)) }), (listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  });
}

/** All that ever went out of the tanks here into cans ('in'), or came into them out of cans, of
 *  one kind. */
export function tapped(way: 'in' | 'out', kind: Fluid): number {
  if (!docAlive()) return 0;
  all ??= allTapsIn(boundDoc!);
  return Math.min(fluidOf(all[way], kind), FUEL_METER_MAX);
}

/** …of the module that this is a copy of, of every kind. Every entry is walked, as for the ice
 *  (iceFuelDoc.ts). */
export const allTapsIn = (doc: Y.Doc): CrateCount =>
  [...doc.getMap('taps').entries()].flatMap(([key, value]) => (key.startsWith('pack:') ? asCrateCount(value) ?? [] : [])).reduce(moreCount, noCount());

/** How much of it the module has down for one pack… */
export const tapsOf = (pack: string): CrateCount => (docAlive() ? tapsIn(boundDoc!, pack) : noCount());
/** …or the one that this is a copy of. */
export const tapsIn = (doc: Y.Doc, pack: string): CrateCount => asCrateCount(doc.getMap('taps').get(`pack:${pack}`)) ?? noCount();

/** Note all that one pack's player ever took and poured here, as the pack has it: written where
 *  the module has less down. (Only what is counted here, whatever else is in it.) */
export function noteTaps(pack: string, counts: CrateCount): void {
  if (docAlive()) noteTapsIn(boundDoc!, pack, counts);
}
/** …or in the module that this is a copy of. */
export function noteTapsIn(doc: Y.Doc, pack: string, counts: CrateCount): void {
  const was = tapsIn(doc, pack);
  const is = mostCount(was, counts);
  if (!TAPPED.some((kind) => fluidOf(is.in, kind) > fluidOf(was.in, kind) || fluidOf(is.out, kind) > fluidOf(was.out, kind))) return;
  const only = (way: 'in' | 'out') => Object.fromEntries(TAPPED.flatMap((kind) => (fluidOf(is[way], kind) > 0 ? [[kind, fluidOf(is[way], kind)]] : [])));
  doc.getMap('taps').set(`pack:${pack}`, { in: only('in'), out: only('out') });
  // (Whoever writes the tanks' record in the same go reads the sum before the map says that it changed.)
  all = null;
}

/** 🌫️ The last word on the CO₂ here that says how much of all that it has in it (co2Here.ts). */
export function lastTold(): GasWord | undefined {
  const word = docAlive() ? heardGas(boundDoc!.getMap('taps').get('co2')) : undefined;
  return word?.cans === undefined ? undefined : word;
}
export function noteTold(word: GasWord): void {
  if (docAlive()) boundDoc!.getMap('taps').set('co2', word);
}

/** What the tanks of the module that this is a copy of have, as it says itself, whatever that is
 *  (tanksTold.ts)… */
export const tanksWordIn = (doc: Y.Doc): unknown => doc.getMap('taps').get('tanks');
/** …and this one. */
export const tanksWord = (): unknown => (docAlive() ? tanksWordIn(boundDoc!) : undefined);
export function noteTanksWord(word: object): void {
  if (docAlive()) boundDoc!.getMap('taps').set('tanks', word);
}

/** ⛽ A dock, by the module on the other side and when it was made (doorsDoc.ts dockedAt). */
export interface DockMade {
  roomId: string;
  at: number;
}

/** ⛽ Have the tanks filled up by themselves at this dock already (autoRefuel.ts)? 'some': a game
 *  began with it, and there may be more in the station's other modules for the owner's to get. */
export function filledAt(doorId: string, { roomId, at }: DockMade): 'all' | 'some' | undefined {
  const last = docAlive() ? (boundDoc!.getMap('taps').get(`dock:${doorId}`) as Partial<DockMade & { some: true }> | null | undefined) : undefined;
  return last?.roomId === roomId && last.at === at ? (last.some ? 'some' : 'all') : undefined;
}
/** …they have now. */
export function noteFilledAt(doorId: string, { roomId, at }: DockMade, how: 'all' | 'some' = 'all'): void {
  if (docAlive()) boundDoc!.getMap('taps').set(`dock:${doorId}`, { roomId, at, ...(how === 'some' && { some: true }) });
}
