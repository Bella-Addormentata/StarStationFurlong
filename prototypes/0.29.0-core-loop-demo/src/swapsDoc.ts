/**
 * 🤝 `swaps` map binding: what two players who swap something said to each other, and what came
 * of it (swaps.ts).
 *
 *   `said:<mat>:<side>` → what the player on that side said last: OK to what lay there, or that
 *                        they take that back. Nobody else writes that
 *   `made:<mat>:<n>`    → what changed hands in the `n`th round. Written by the game of the one
 *                        who decides, and never again: it is what the other had said OK to, so
 *                        two computers of theirs would write the same
 *   `off:<mat>:<n>`     → nothing did in that round, as the other was let go. (Only the last of
 *                        these matters. The others are taken out.)
 *
 * What lies on either side is in a crate of its own (cratesDoc.ts), and where the mat is in the
 * `furniture` map.
 *
 * Rebinds per join from main.ts, like cratesDoc.
 */

import type * as Y from 'yjs';
import { asSaid, asSides, dealOf } from './swaps';
import type { Deal, Round, Said, Side, Sides } from './swaps';

const ROUND = /^(made|off):(mat-\w{1,16}):(\d{1,15})$/;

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

function dealsIn(map: Y.Map<unknown>): Map<string, Deal> {
  const all = new Map<string, { made: Map<number, Sides>; off: number[] }>();
  for (const [key, value] of map.entries()) {
    const [, what, mat, n] = ROUND.exec(key) ?? [];
    if (!what) continue;
    const at = all.get(mat) ?? all.set(mat, { made: new Map(), off: [] }).get(mat)!;
    const sides = asSides(value);
    if (what === 'off') at.off.push(Number(n));
    else if (sides) at.made.set(Number(n), sides);
  }
  return new Map([...all].map(([mat, { made, off }]) => [mat, dealOf(made, off)]));
}

export function dealAt(mat: string): Deal {
  const map = swapsMap();
  return (map && (seen ??= dealsIn(map)).get(mat)) ?? dealOf();
}
/** This changed hands. (Said again, by a pack that isn't sure that the room has heard, it is no
 *  news.) */
export function noteMade(mat: string, { n, a, b }: Round): void {
  if (!dealAt(mat).made.has(n)) swapsMap()?.set(`made:${mat}:${n}`, { a, b });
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
