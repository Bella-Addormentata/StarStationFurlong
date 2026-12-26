/**
 * 🤝 `swaps` map binding: what two players who swap something said to each other, and what came
 * of it (swaps.ts).
 *
 *   `said:<mat>:<side>` → what the player on that side said last: OK to what lay there, or that
 *                        they don't, or not any more. Nobody else writes that. For the one who
 *                        decides it also says at which computer they are
 *   `made:<mat>:<pack>` → what changed hands in the last round that the one who decides made with
 *                        this pack of theirs, and all that did in those they made with it before.
 *                        Only the game with that pack writes this, and it has it down as well
 *                        (orePack.ts), so it is the same or more each time
 *   `off:<mat>:<n>`     → nothing did in the `n`th round, as the other was let go. (Only the last
 *                        of these matters. The others are taken out.)
 *
 * What lies on either side is in a crate of its own (cratesDoc.ts), and where the mat is in the
 * `furniture` map.
 *
 * Rebinds per join from main.ts, like cratesDoc.
 */

import type * as Y from 'yjs';
import { asRound, asSaid, dealOf } from './swaps';
import type { Deal, Round, Said, Side } from './swaps';

const ROUND = /^(?:made:(mat-\w{1,16}):(\w{1,16})|off:(mat-\w{1,16}):(\d{1,15}))$/;

let boundDoc: Y.Doc | null = null;
/** What came of it at each mat. (Read once, for as long as nothing changes.) */
let seen: ReadonlyMap<string, Deal> | null = null;
const listeners = new Set<() => void>();
let changes = 0;

const swapsMap = (): Y.Map<unknown> | null => (boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true ? boundDoc.getMap('swaps') : null);

export function bindSwapsDoc(doc: Y.Doc): void {
  boundDoc = doc;
  const map = doc.getMap('swaps');
  // Before anybody hears of a change, or who hears of it first would still read the old list.
  doc.on('beforeObserverCalls', ({ changed }: Y.Transaction) => { if ((changed as ReadonlyMap<unknown, unknown>).has(map)) seen = null; });
  map.observe(() => {
    changes++;
    for (const listener of [...listeners]) listener();
  });
  changes++;
  seen = null;
}

/** Another number after anything changed here. */
export const swapsChanged = (): number => changes;

/** Told of everything that either of two says, and that comes of it. */
export function subscribeSwaps(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What came of it at each mat of the room that has this doc. */
export function dealsIn(doc: Y.Doc): ReadonlyMap<string, Deal> {
  const all = new Map<string, { made: Map<string, Round>; off: number[] }>();
  const at = (mat: string) => all.get(mat) ?? all.set(mat, { made: new Map(), off: [] }).get(mat)!;
  for (const [key, value] of doc.getMap('swaps').entries()) {
    const [, mat, pack, over, n] = ROUND.exec(key) ?? [];
    const round = mat ? asRound(value) : null;
    if (round) at(mat).made.set(pack, round);
    if (over) at(over).off.push(Number(n));
  }
  return new Map([...all].map(([mat, { made, off }]) => [mat, dealOf(made, off)]));
}

export const dealAt = (mat: string): Deal => (swapsMap() && (seen ??= dealsIn(boundDoc!)).get(mat)) ?? dealOf();
/** This was the last to be made with that pack. (Said again, by one that isn't sure that the room
 *  has heard, it is no news, nor if more was made with it since.) */
export function noteMade(mat: string, pack: string, round: Round): void {
  if ((dealAt(mat).made.get(pack)?.n ?? -1) < round.n) swapsMap()?.set(`made:${mat}:${pack}`, round);
}
/** Nothing did in this round, and it is over. */
export function noteOff(mat: string, n: number): void {
  const map = swapsMap();
  for (const key of [...map?.keys() ?? []]) if (key.startsWith(`off:${mat}:`)) map!.delete(key);
  map?.set(`off:${mat}:${n}`, true);
}

export const saidAt = (mat: string, side: Side): Said | undefined => asSaid(swapsMap()?.get(`said:${mat}:${side}`));
export function noteSaid(mat: string, side: Side, said: Said | null): void {
  if (said) swapsMap()?.set(`said:${mat}:${side}`, said);
  else swapsMap()?.delete(`said:${mat}:${side}`);
}
