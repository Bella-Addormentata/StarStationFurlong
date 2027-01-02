/**
 * 🧬 Where clones come out in a room: the one tank of a clone vat, and the four of a quad vat, which
 * has them in a row with machinery at both ends (quadVatBuild.ts).
 *
 * Dorkmo (2027-01-01): "Perhaps we could make a highly advanced vat that is much more efficient per
 * clone, but costs substantialy more to construct? Perhaps it might have multiple vats, like 4 vats in a
 * row and machinery on either end?"
 *
 * Each tank makes one clone at a time, so the line (vatLine.ts) goes by tanks, and a quad vat has four of
 * them out at once. A clone vat's tank is called as the vat is, and those of a quad vat `<vat>#1` to
 * `#4`, from the control cabinet on.
 *
 * Pure, and it imports types only. Pinned by vatSpots.test.ts.
 */

import type { FurnitureItem, FurnitureKind } from './furniture';

/** The axes of a quad vat's tanks, from its middle along its row, m. */
export const QUAD_TANKS_AT = [-3, -1, 1, 3] as const;
/** Half as long as its floor is. */
export const QUAD_HALF = 5;

/** A tank in the room: its axis on the floor, and how far the floor of its vat goes on to either side of
 *  that, looking out of its door (vatGauge.ts). */
export interface VatSpot {
  x: number;
  z: number;
  left?: number;
  right?: number;
}

export interface VatTank extends VatSpot {
  id: string;
  /** The vat that it is one of. */
  item: string;
  /** Which way its door is. */
  facing: number;
}

export const isQuad = (kind: FurnitureKind): boolean => kind === 'quad-vat';

/** What its tanks are called, by the name and the kind of a vat. */
export const tankIds = (item: string, kind: FurnitureKind): string[] => (isQuad(kind) ? QUAD_TANKS_AT.map((_, i) => tankId(item, i + 1)) : [item]);
export const tankId = (item: string, tank?: number): string => (tank === undefined ? item : `${item}#${tank}`);

/** The vat that a tank is one of. (A clone vat may have a name like that itself: whoever asks looks for the tank among
 *  the vats first.) */
export const vatOfTank = (tank: string): string => tank.replace(/#[1-4]$/, '');
/** What the tanks of a vat may be called that is gone, whichever kind it was. `others`: the pieces that are still there. */
export const tanksOnceOf = (item: string, others: ReadonlyArray<Pick<FurnitureItem, 'id'>>): string[] =>
  [item, ...tankIds(item, 'quad-vat').filter((tank) => !others.some(({ id }) => id === tank))];

/** The tanks of all the vats among these, in the order in which they are taken: a quad vat's first, as they
 *  make four at a time. */
export const tanksAmong = (items: ReadonlyArray<Pick<FurnitureItem, 'id' | 'kind' | 'pos' | 'rot'>>): VatTank[] =>
  [...items.filter(({ kind }) => isQuad(kind)), ...items.filter(({ kind }) => kind === 'clone-vat')].flatMap(tanksOf);

/** The tanks of a vat that stands there. */
export function tanksOf({ id, kind, pos, rot }: Pick<FurnitureItem, 'id' | 'kind' | 'pos' | 'rot'>): VatTank[] {
  const facing = rot * (Math.PI / 2);
  if (!isQuad(kind)) return [{ id, item: id, x: pos.x, z: pos.z, facing }];
  return QUAD_TANKS_AT.map((at, i) => ({
    id: tankId(id, i + 1), item: id, facing,
    x: pos.x + Math.round(Math.cos(facing)) * at, z: pos.z - Math.round(Math.sin(facing)) * at,
    left: QUAD_HALF - at, right: QUAD_HALF + at,
  }));
}
