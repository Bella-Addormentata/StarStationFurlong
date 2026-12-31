/**
 * 🧵 What each of the three sewn layers of a space suit is for (suitCut.ts), which fabric it is cut out of, and what goes into it before its
 * seams are sewn: a real one has some 90 m of thin tubes with cooling water in the innermost layer, and foil against heat and cold in
 * the outermost.
 *
 * Pure. Pinned by suitCut.test.ts.
 */

import { countsOf, type Knit } from './knit';
import type { Materials } from './moduleBuild';
import type { SuitLayer } from './suitCut';
import { yarnOf } from './yarn';

export interface LayerInfo {
  /** With its article. */
  name: string;
  icon: string;
  does: string;
  /** What it has to be cut out of, for whoever chooses that. */
  fabric: string;
  /** How much of that has to stretch, a half for what is only half synthetic, 0 to 1. */
  stretchy: number;
  /** What goes into it, and what doing so is called. */
  lining: Materials;
  line: string;
}

const of = (insulation: number, copper: number): Materials => ({ beam: 0, plate: 0, insulation, copper });

export const LAYERS: Readonly<Record<SuitLayer, LayerInfo>> = {
  cooling: {
    name: 'a cooling suit', icon: '💧', does: 'The innermost layer of a space suit: cool water runs through thin tubes in it.', fabric: 'It has to lie close, so a third of the fabric at least has to be stretchy yarn.', stretchy: 0.33,
    lining: of(0, 4), line: 'LAY IN THE WATER TUBES',
  },
  pressure: {
    name: 'a pressure suit', icon: '🎈', does: 'The middle layer of a space suit: it holds the air in. Each of its seams is sewn twice.', fabric: 'Only synthetic fabric is airtight: nearly all of it has to be stretchy yarn.', stretchy: 0.9,
    lining: of(2, 0), line: 'LAY IN THE AIRTIGHT LINING',
  },
  outer: {
    name: 'an outer suit', icon: '🧑‍🚀', does: 'The outermost layer of a space suit, against heat, cold and dust. What is knitted on it is what everybody sees.', fabric: 'Any fabric will do.', stretchy: 0,
    lining: of(4, 0), line: 'LAY IN THE INSULATION',
  },
};

/** How much of a fabric is synthetic, 0 to 1. */
export function syntheticIn({ yarns, stitches }: Pick<Knit, 'yarns' | 'stitches'>): number {
  const all = countsOf(stitches);
  const share = { cotton: 0, blend: 0.5, synthetic: 1 } as const;
  return all.reduce((sum, n, no) => sum + n * share[yarnOf(yarns[no])?.fiber ?? 'cotton'], 0) / Math.max(1, all.reduce((sum, n) => sum + n, 0));
}
/** Can that layer be cut out of it? */
export const fabricFits = (layer: SuitLayer, knit: Pick<Knit, 'yarns' | 'stitches'>): boolean => syntheticIn(knit) >= LAYERS[layer].stretchy - 1e-9;
