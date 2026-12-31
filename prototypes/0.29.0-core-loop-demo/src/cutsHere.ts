/**
 * 🧵 The garments that the player has drawn with SEW-CAD (crtSewApp.ts), as this browser keeps them: any of these can be
 * cut out and sewn at a SEWING BENCH.
 *
 * Pinned by cutsHere.test.ts.
 */

import { asCut, type Cut } from './garment';
import { createDrawings, keepDrawn, type Kept as KeptOne } from './keptDrawings';
import { cutKey } from './recipeBook';

/** Most that are kept. */
export const MOST_CUTS = 40;
export type KeptCut = KeptOne<'cut', Cut>;

const drawings = createDrawings({ key: 'ssf-cuts', field: 'cut', most: MOST_CUTS, as: asCut });
export const { all: keptCuts, keep: keepCut, drop: dropCut, subscribe: subscribeCuts } = drawings;
/** …as the player has drawn it just now. */
export const saveCut = (cut: Cut, id: string | null, now?: number): ReturnType<typeof keepCut> => keepDrawn(drawings, 'cut', cutKey, cut, id, now);
