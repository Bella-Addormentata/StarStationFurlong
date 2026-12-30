/**
 * 🧵 The garments that the player has drawn with SEW-CAD (crtSewApp.ts), as this browser keeps them: any of these can be
 * cut out and sewn at a SEWING BENCH.
 *
 * Pinned by cutsHere.test.ts.
 */

import { createDrawings, type Kept as KeptOne } from './keptDrawings';
import { asCut, type Cut } from './garment';

/** Most that are kept. */
export const MOST_CUTS = 40;
export type KeptCut = KeptOne<'cut', Cut>;

const { all: keptCuts, keep: keepCut, drop: dropCut, subscribe: subscribeCuts } = createDrawings({ key: 'ssf-cuts', field: 'cut', most: MOST_CUTS, as: asCut });
export { dropCut, keepCut, keptCuts, subscribeCuts };
