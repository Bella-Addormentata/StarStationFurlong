/**
 * 🛒 How a pallet jack goes with the fox that has it by the handle: pulled along behind it,
 * like a trailer, or pushed ahead. Its two big wheels keep their distance from the fox and
 * turn whichever way the handle points; the rollers under its forks only roll the way the
 * forks point.
 *
 * Nobody tells others where a jack is but once in a while: every game works it out like this
 * from the steps of the fox (jackView.ts).
 *
 * Pure: no DOM, no docs. Pinned by jackTrail.test.ts.
 */

export interface Spot {
  x: number;
  z: number;
}

/** Where a jack is: its big wheels on the floor, and which way its forks point, as an angle
 *  like the one a fox looks in. */
export interface JackPose extends Spot {
  a: number;
}

/** From the middle of a fox to the big wheels of the jack that it has by the handle, m. */
export const HANDLE = 0.95;
/** The handle turns so far to either side. */
const BEND = 1.3;
/** A fox that is this far from its jack didn't walk there. */
const JUMP = 1;

/** The same angle, from -π to π. */
export const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const toward = (from: Spot, to: Spot): number => Math.atan2(to.x - from.x, to.z - from.z);
/** So many metres from a spot, this way. */
export const ahead = ({ x, z }: Spot, way: number, far: number): Spot => ({ x: x + Math.sin(way) * far, z: z + Math.cos(way) * far });

/** Straight behind a fox that looks this way. */
export const behind = (fox: Spot, facing: number): JackPose => ({ ...ahead(fox, facing + Math.PI, HANDLE), a: wrap(facing + Math.PI) });

/** Is this jack out of reach of a fox there? */
export const outOfReach = (jack: Spot, fox: Spot): boolean => Math.abs(Math.hypot(jack.x - fox.x, jack.z - fox.z) - HANDLE) > JUMP;

/** Where the jack is once the fox has got to `fox`, a step on. `base`: how far its rollers
 *  are from its big wheels. */
export function trail(jack: JackPose, fox: Spot, base: number): JackPose {
  const out = jack.x === fox.x && jack.z === fox.z ? jack.a : toward(fox, jack);
  const at = ahead(fox, out, HANDLE);
  const forks = toward(at, ahead(jack, jack.a, base));
  // (Straight on, the forks point away from the fox.)
  const bend = Math.max(-BEND, Math.min(BEND, wrap(forks - out)));
  return { ...at, a: wrap(out + bend) };
}

/** Part of the way from one place to another, both by the same fox: round it, and never
 *  through it. */
export function swing(from: JackPose, to: JackPose, fox: Spot, part: number): JackPose {
  const [out0, out1] = [toward(fox, from), toward(fox, to)];
  const [bend0, bend1] = [wrap(from.a - out0), wrap(to.a - out1)];
  const out = out0 + wrap(out1 - out0) * part;
  return { ...ahead(fox, out, HANDLE), a: wrap(out + bend0 + (bend1 - bend0) * part) };
}
