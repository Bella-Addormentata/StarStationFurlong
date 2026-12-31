/** Layers of a space suit, sewn as far off their lines as one says, and the boxes that its parts come in: for the tests of suits. */

import { suitCuts } from './cuts';
import type { CrateLabel, Named } from './crates';
import { recipeFor } from './benchRecipes';
import { EDGE_SPOTS, GARMENT, piecesOf, type Garment } from './garment';
import { dyed, type Yarns } from './knit';
import { KNITS } from './knitTestKit';
import { PATTERNS, goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { SUIT_PARTS, isSuitGear, type SuitPart } from './suit';
import { SUIT_LAYERS, type SuitLayer } from './suitCut';
import { plain } from './yarn';

const STRETCHY: Yarns = [plain('white', 'synthetic'), plain('rust', 'synthetic'), plain('blue', 'synthetic'), plain('black', 'synthetic')];
/** What nothing but synthetic yarn went into. */
export const TIGHT = dyed(PATTERNS[1], STRETCHY);

export function layerOf(layer: SuitLayer, by: Named, off = 0): Garment {
  const cut = suitCuts()[SUIT_LAYERS.indexOf(layer)];
  return { cut, knit: layer === 'outer' ? KNITS[1] : TIGHT, by, ...(off && { edges: Object.fromEntries(piecesOf(cut.shape).map((id) => [id, Array(EDGE_SPOTS).fill(off)])) }) };
}
export const wholeSuit = (by: Named, off = 0): ReadonlyMap<SuitPart, Garment | null> => new Map(SUIT_PARTS.map((part) => [part, isSuitGear(part) ? null : layerOf(part, by, off)]));

/** What the label says of a box with that in it. */
export function holdsOf(part: SuitPart, by: Named, off = 0): NonNullable<CrateLabel['holds']> {
  if (!isSuitGear(part)) {
    const garment = layerOf(part, by, off);
    return { kind: GARMENT, parts: noMaterials(), goods: goodsOf(garment.knit), garment };
  }
  return { kind: part, parts: recipeFor(part)!.needs };
}
