/**
 * 🚪 The airlock of the room the player is in (airlock.ts): whether it can be one, setting its pumps, opening its hatch, and that the air
 * comes back as soon as somebody is in there who has no space suit on.
 *
 * Pinned by airlockHere.test.ts.
 */

import { FULL, MOST_LOCK, airIn, doorsShut, hatchOpen, hatchSet, phaseOf, turned, untilDone, type Lock, type NotPumped } from './airlock';
import { roomStateHere } from './croupier';
import { roomHalfExtents } from './floorPlanDoc';
import { readAllFurniture } from './furnitureDoc';
import { setHatchReader } from './hatchState';
import { lowPower } from './powerState';
import { lockNow, noteLock } from './suitDoc';
import { suitOn } from './suitsHere';

const has = (kind: string): boolean => [...readAllFurniture().values()].some((piece) => piece.kind === kind);
/** Which way its pumps are set. (A room without a hatch is full of air.) */
export const lockHere = (): Lock => (has('airlock-hatch') ? lockNow() : FULL);

/** Who of the others in the room has no suit on, by what they are called (main.ts says so). */
let others: () => readonly string[] = () => [];
export function setSuitless(read: typeof others): void {
  others = read;
}
/** …and who of them is outside. */
let outside: () => readonly string[] = () => [];
export function setOutside(read: typeof outside): void {
  outside = read;
}
/** Those without a suit, and the player, '', if they have none. */
const without = (): string[] => [...(suitOn() ? [] : ['']), ...others()];

/** Why this module can't be an airlock at all, or null. */
export function whyNoAirlock(): 'big' | 'vat' | null {
  const { halfX, halfZ } = roomHalfExtents();
  return 2 * Math.max(halfX, halfZ) > MOST_LOCK ? 'big' : has('clone-vat') || has('quad-vat') ? 'vat' : null;
}
/** Why the air can't be pumped out now, or null. */
export function whyNotPumped(): NotPumped | null {
  const why = whyNoAirlock() ?? (roomStateHere() ? null : 'coming');
  if (why) return why;
  const bare = without();
  return bare.length > 0 ? { without: bare } : lowPower() ? 'power' : null;
}

/** Pump it out. Anybody may who is in there. */
export function pumpOut(now = Date.now()): NotPumped | null {
  const why = whyNotPumped();
  if (!why) noteLock(turned(lockHere(), 'space', now));
  return why;
}
/** Let the air in again: that always works, and takes no power. */
export function letAirIn(now = Date.now()): void {
  if (roomStateHere() && lockHere().to === 'space') noteLock(turned(lockHere(), 'air', now));
}
/** Open the hatch, or shut it. It opens only with no air in there. */
export function setHatch(open: boolean, now = Date.now()): void {
  const is = lockHere();
  const next = hatchSet(is, open, now);
  if (roomStateHere() && next !== is) noteLock(next);
}
/** Once a second: nobody stays in there without a suit. Who that is for, if it was just let in for them. */
export function tendAirlock(now = Date.now()): readonly string[] | null {
  if (!roomStateHere() || lockHere().to !== 'space') return null;
  const bare = without();
  if (bare.length === 0 && whyNoAirlock() === null) return null;
  letAirIn(now);
  return bare;
}

/** Is there too little air for the inner doors to open? */
export const doorsLocked = (now = Date.now()): boolean => doorsShut(lockHere(), now);
export const isHatchOpen = (now = Date.now()): boolean => has('airlock-hatch') && hatchOpen(lockHere(), now);

setHatchReader(() => {
  const [lock, now] = [lockHere(), Date.now()];
  return { phase: phaseOf(lock, now), open: hatchOpen(lock, now), air: airIn(lock, now), left: untilDone(lock, now), never: whyNoAirlock(), others: outside() };
});
