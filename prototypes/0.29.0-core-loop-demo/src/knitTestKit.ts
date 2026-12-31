/** The patterns that every KNITTING MACHINE comes with, knitted of plain cotton yarn in four colours, and yarn to do that
 *  with: for the tests of what is made of fabric. */

import { dyed, type Yarns } from './knit';
import { PATTERNS } from './knitting';
import { plain } from './yarn';

export const COLOURS: Yarns = [plain('white'), plain('rust'), plain('blue'), plain('black')];
export const KNITS = PATTERNS.map((pattern) => dyed(pattern, COLOURS));
