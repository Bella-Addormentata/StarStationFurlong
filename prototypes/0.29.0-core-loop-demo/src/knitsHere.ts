/**
 * 🧶 The patterns that the player has drawn with KNIT-CAD (crtKnitApp.ts), as this browser keeps them: a knitting
 * machine makes any of these, in the colours that it is loaded with.
 *
 * Pinned by knitsHere.test.ts.
 */

import { createDrawings, type Kept as KeptOne } from './keptDrawings';
import { asPattern, type Pattern } from './knit';

/** Most that are kept: some 60 KB. */
export const MOST_KNITS = 40;
export type Kept = KeptOne<'knit', Pattern>;

const { all: keptKnits, keep: keepKnit, drop: dropKnit, subscribe: subscribeKnits } = createDrawings({ key: 'ssf-knits', field: 'knit', most: MOST_KNITS, as: asPattern });
export { dropKnit, keepKnit, keptKnits, subscribeKnits };
