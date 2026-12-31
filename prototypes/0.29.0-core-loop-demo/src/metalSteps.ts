/**
 * ⚙️ The steps of all that is made on the metal machines (machining.ts), wherever they are written down: turning.ts has those of a LATHE, milling.ts
 * those of a MILL, 📜 rolling.ts those of a SHEET ROLLER and bending.ts those of a PIPE BENDER.
 *
 * Pure: no DOM, no docs. Pinned by metalSteps.test.ts.
 */

import { BENDING, createBending, readTube, tubeText, tubeTo } from './bending';
import type { HandStep, MetalPart, StepWords } from './machining';
import { MILLING, createMilling, milledText, milledTo, readMilled } from './milling';
import { ROLLING, createRolling, readRolled, rolledText, rolledTo } from './rolling';
import { TURNING, createTurning, readTurned, turnedText, turnedTo } from './turning';

export const stepWords = (part: MetalPart): readonly StepWords[] =>
  (part === 'valve' ? MILLING : part === 'panel' ? ROLLING : part === 'squaretube' || part === 'roundtube' ? BENDING : TURNING[part]);

/** The next step of that, by hand. `slip`: how much of what goes too far gets into the metal (machining.ts slipOf). */
export function handFor(part: MetalPart, step: number, metal: string, slip: number): HandStep {
  if (part === 'valve') return createMilling(step, readMilled(metal, step), slip);
  if (part === 'panel') return createRolling(step, readRolled(metal, step), slip);
  if (part === 'squaretube' || part === 'roundtube') return createBending(part, step, readTube(metal, part, step), slip);
  return createTurning(part, step, readTurned(metal, part, step), slip);
}

/** The metal before a step, as text, with all of those before it done well. */
export const metalBefore = (part: MetalPart, step: number): string => (part === 'valve' ? milledText(milledTo(step)) : part === 'panel' ? rolledText(rolledTo(step), step)
  : part === 'squaretube' || part === 'roundtube' ? tubeText(tubeTo(part, step), step) : turnedText(turnedTo(part, step)));
