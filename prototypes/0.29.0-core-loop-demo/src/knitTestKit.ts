/** The patterns that every KNITTING MACHINE comes with, in the colours that it is loaded with at first: for the tests of
 *  what is made of fabric. */

import { YARNS_AT_FIRST, dyed } from './knit';
import { PATTERNS } from './knitting';

export const KNITS = PATTERNS.map((pattern) => dyed(pattern, YARNS_AT_FIRST));
