/**
 * 🚪 How the airlock is doing that a hatch is part of, for how that looks (hatchBuild.ts). airlockHere.ts says so: the shapes of things
 * know nothing of the docs of a room.
 */

import type { Phase } from './airlock';

export interface HatchNow {
  phase: Phase;
  /** Is the hatch open? */
  open: boolean;
  /** How much air there is, 0 to 1, and how long until the pumps are done, s. */
  air: number;
  left: number;
  /** Why this module can't be an airlock at all, or null. */
  never: 'big' | 'vat' | null;
  /** Who is outside, by name, but for the player. */
  others: readonly string[];
}
export const CLOSED: HatchNow = { phase: 'air', open: false, air: 1, left: 0, never: null, others: [] };

let read: (hatch: string) => HatchNow = () => CLOSED;
export function setHatchReader(reader: typeof read): void {
  read = reader;
}
export const hatchNow = (hatch: string): HatchNow => read(hatch);
