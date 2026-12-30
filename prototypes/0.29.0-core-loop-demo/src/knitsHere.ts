/**
 * 🧶 The knits that the player has drawn with KNIT-CAD (crtKnitApp.ts), as this browser keeps them: a knitting
 * machine makes any of these.
 *
 * Pinned by knitsHere.test.ts.
 */

import { createDrawings, type Kept as KeptOne } from './keptDrawings';
import { asKnit, type Knit } from './knit';

/** Most that are kept: some 60 KB. */
export const MOST_KNITS = 40;
export type Kept = KeptOne<'knit', Knit>;

const { all: keptKnits, keep: keepKnit, drop: dropKnit, subscribe: subscribeKnits } = createDrawings({ key: 'ssf-knits', field: 'knit', most: MOST_KNITS, as: asKnit });
export { dropKnit, keepKnit, keptKnits, subscribeKnits };
