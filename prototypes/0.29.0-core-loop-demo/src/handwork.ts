/**
 * ✂️ How the player's hand went the last time that they cut out a garment (sewing.ts), as this browser keeps it: whoever has
 * cut and sewn one by hand need not do that again for each more of the same, and gets it as it was then.
 *
 * Pinned by sewingHere.test.ts.
 */

import { TRAITS, piecesOf, type Cut, type PieceId } from './garment';
import type { Edges } from './garmentShape';

const KEY = 'ssf-handwork';
const MOST = 24;

/** The same for all that are cut alike, whatever they are called and of whatever fabric. */
const nameOf = ({ shape, lay }: Pick<Cut, 'shape' | 'lay'>): string =>
  [TRAITS.map((trait) => shape[trait]).join('.'), ...piecesOf(shape).map((id) => `${lay[id]?.x},${lay[id]?.y},${lay[id]?.turn}`)].join(' ');

type Line = { of: string; edges: Edges };
function all(): Line[] {
  try {
    const had: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return (Array.isArray(had) ? had : []).filter((one): one is Line => typeof one?.of === 'string' && typeof one.edges === 'object' && one.edges !== null);
  } catch {
    return [];
  }
}

/** How far off the lines each of its pieces was cut, before what their skill makes of that; null if they never have. */
export function lastTime(cut: Pick<Cut, 'shape' | 'lay'>): Edges | null {
  const [of, asEdge] = [nameOf(cut), (edge: unknown): readonly number[] => (Array.isArray(edge) && edge.every(Number.isFinite) ? edge as number[] : [])];
  const had = all().find((one) => one.of === of);
  return had ? Object.fromEntries(piecesOf(cut.shape).map((id): [PieceId, readonly number[]] => [id, asEdge(had.edges[id])])) : null;
}

export function rememberHand(cut: Pick<Cut, 'shape' | 'lay'>, edges: Edges): void {
  const of = nameOf(cut);
  try {
    localStorage.setItem(KEY, JSON.stringify([{ of, edges }, ...all().filter((one) => one.of !== of)].slice(0, MOST)));
  } catch { /* they do it by hand again */ }
}
