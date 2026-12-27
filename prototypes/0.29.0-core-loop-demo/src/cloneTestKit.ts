/**
 * 🧪🧬 For the tests of what is so before a clone takes anything (cloneCost.ts). That ends on a day
 * of the calendar, so by the real clock they would fail from that day on. No app code imports it.
 */

import { afterEach, beforeEach, vi } from 'vitest';
import { CLONE_DAY } from './cloneCost';

/** The day before that one, or now while none is set. */
export const BEFORE_CLONES_COST = CLONE_DAY === null ? Date.now() : (CLONE_DAY - 1) * 86_400_000;

/** Every test of this file, or of this block, is played then. */
export function playBeforeClonesCost(): void {
  beforeEach(() => {
    vi.setSystemTime(BEFORE_CLONES_COST);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
