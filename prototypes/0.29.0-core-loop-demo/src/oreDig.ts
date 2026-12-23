/**
 * 🔦 Cutting ore by hand: how a beam works its way along a seam.
 *
 * A unit of ore hangs on the five crystals along its stretch (ringRocks.ts).
 * The beam heats the crystals near where it points; with all five of a unit
 * cut through, the unit comes loose. A seam is dug from its start, and the
 * beam also warms the unit behind the front one, so a steady hand can sweep on
 * from one to the next.
 *
 * What skill earns is speed, up to a top rate no hand can beat: the beam puts
 * out so much heat a second and no more, and it does all it can while it points
 * right at a crystal that is not cut yet. Off to the side, or lagging behind on
 * the ones already cut, some of it is lost. So the way to go fast is to move
 * along with the glow. It never earns more ore: a seam holds what it holds.
 *
 * Pure: no DOM, no Three, no docs. Pinned by oreDig.test.ts.
 */

import { CRYSTALS } from './ringRocks';

/** Units a minute with nothing lost. */
export const TOP_RATE = 4;
/** Crystals the beam can cut through in a second. */
const POWER = (TOP_RATE * CRYSTALS) / 60;
/** It heats at full strength within the first of these of where it points, and
 *  not at all past the second, m. */
const FULL_M = 0.2;
const NONE_M = 0.75;
/** A crystal nobody heats is cold again after this long, s. */
const COOL_S = 25;
/** Units under the beam at once: the front one and the next. */
const IN_REACH = 2;
/** Crystals under the beam at once. */
export const HEATED = IN_REACH * CRYSTALS;
/** A unit cut with less than this share of its heat lost is a clean cut. */
const CLEAN = 0.2;

/** A seam being cut: how far along it is dug, and how hot it is there. */
export interface Cut {
  /** Units gone from the seam's start: the front unit's number. */
  gone: number;
  /** 0 (cold) to 1 (cut through) for each crystal of the front unit, then of
   *  the one after it. */
  heat: number[];
  /** Crystals' worth of heat put out since the last unit came loose, and how
   *  much of it was lost. */
  spent: number;
  lost: number;
}

export function newCut(gone: number): Cut {
  return { gone, heat: Array.from({ length: HEATED }, () => 0), spent: 0, lost: 0 };
}

/** The beam on for `dt` seconds. `off` is how far each crystal in `heat` is
 *  from where it points, m; Infinity for one that is not there. */
export function heatBy(cut: Cut, dt: number, off: readonly number[]): void {
  // How well it points at each crystal that is not cut through yet.
  const near = off.map((d, i) => (cut.heat[i] >= 1 ? 0 : Math.min(1, Math.max(0, (NONE_M - d) / (NONE_M - FULL_M)))));
  const aim = Math.max(...near);
  const out = POWER * dt;
  cut.spent += out;
  // The nearest take the most of it.
  const shares = near.map((n) => n * n);
  const sum = shares.reduce((a, b) => a + b, 0);
  let kept = 0;
  cut.heat = cut.heat.map((h, i) => {
    const gets = sum > 0 ? (out * aim * shares[i]) / sum : 0;
    const next = Math.min(1, h + gets);
    kept += next - h;
    return next;
  });
  cut.lost += out - kept;
  coolBy(cut, dt, (i) => shares[i] > 0);
}

/** `dt` seconds of cooling for the crystals the beam is not on. One that is
 *  cut through stays so. */
export function coolBy(cut: Cut, dt: number, heated: (i: number) => boolean = () => false): void {
  cut.heat = cut.heat.map((h, i) => (h >= 1 || heated(i) ? h : Math.max(0, h - dt / COOL_S)));
}

/** Is the front unit loose? */
export function isLoose(cut: Cut): boolean {
  return cut.heat.slice(0, CRYSTALS).every((h) => h >= 1);
}

/** The front unit is taken: on to the next. Says whether it was a clean cut. */
export function takeLoose(cut: Cut): boolean {
  const clean = cut.lost <= cut.spent * CLEAN;
  cut.gone += 1;
  cut.heat = [...cut.heat.slice(CRYSTALS), ...Array.from({ length: CRYSTALS }, () => 0)];
  cut.spent = 0;
  cut.lost = 0;
  return clean;
}

/** Someone else dug here too: `gone` units are gone by now. The heat already
 *  in the front unit goes on to the next, so nobody's work is lost. */
export function catchUp(cut: Cut, gone: number): void {
  for (; cut.gone < gone; cut.gone++) {
    const [front, next] = [cut.heat.slice(0, CRYSTALS), cut.heat.slice(CRYSTALS)];
    cut.heat = [...front.map((h, i) => Math.max(h, next[i])), ...Array.from({ length: CRYSTALS }, () => 0)];
  }
}
