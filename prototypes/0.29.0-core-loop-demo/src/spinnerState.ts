/**
 * 🧵 How a SPINNING MACHINE stands, for its look (spinnerBuild.ts), its screen (spinScreen.ts), and what players do at it
 * (spinningHere.ts).
 */

import { inMachine } from './loads';
import { mixOf, yarnIn, type Spin } from './spinning';
import { gasAt, lastSpin, needsAt, spinAt } from './spinningDoc';
import type { Mix, YarnKind } from './yarn';

export interface SpinnerState {
  /** The recipe on its screen, or null for none. */
  needs: Mix | null;
  mix: Mix;
  /** What it spins just now… */
  run: Spin | null;
  /** …and what lies in it, once that is done, and what it spun last. */
  made: { yarn: YarnKind; spools: number } | null;
  last: Spin | null;
}
export function spinnerState(machine: string): SpinnerState {
  const [goods, run] = [inMachine(machine), spinAt(machine)];
  return { needs: needsAt(machine), mix: run?.mix ?? mixOf(goods, gasAt(machine)), run, made: run ? null : yarnIn(goods), last: lastSpin(machine) };
}
