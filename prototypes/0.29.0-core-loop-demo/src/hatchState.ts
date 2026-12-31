/**
 * 🚪 How the airlock is doing that a hatch is part of, for how that looks (hatchBuild.ts). airlockHere.ts says so: the shapes of things
 * know nothing of the docs of a room.
 */

import type { Phase } from './airlock';

export interface HatchNow {
  phase: Phase;
  /** How much air there is, 0 to 1. */
  air: number;
  /** Can these pumps run at all here? */
  works: boolean;
}
export const CLOSED: HatchNow = { phase: 'air', air: 1, works: true };

let read: (hatch: string) => HatchNow = () => CLOSED;
export function setHatchReader(reader: typeof read): void {
  read = reader;
}
export const hatchNow = (hatch: string): HatchNow => read(hatch);
