/**
 * ✈️ A paper plane (from the plan that Dorkmo picked, 2027-01-01: "Paper planes: fold a page and throw it across the room"): a loose page out of a player's
 * pack, or a blank sheet. It flies where their fox looks, lies on the floor then, and whoever picks it up has the page.
 *
 * How it flies, in every game by itself: the room only knows from where it was thrown and where it lies (planesHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by planes.test.ts.
 */

import { cargoList, type Cargo } from './cargo';
import type { CrateLabel } from './crates';
import { oreTotal } from './ore';

/** So far one flies at the most, m, and so near it may come down where there is no other place. */
export const [FARTHEST, NEAREST] = [7, 1];
/** As many lie in a room. */
export const MOST_PLANES = 24;

export interface Way {
  from: { x: number; z: number };
  to: { x: number; z: number };
  /** So high is the floor where it lies, m (furniture.ts deckAt). */
  floor?: number;
}
/** From the fox's paw, and as it lies on the floor, m. */
const [PAW, FLOOR] = [1.15, 0.03];
/** It is thrown a little upwards, and slides the last bit. */
const [RISE, TOUCHES] = [0.45, 0.86];
/** Its nose is never further up or down, rad, however near it comes down. */
const STEEP = 0.8;

const farOf = ({ from, to }: Way): number => Math.hypot(to.x - from.x, to.z - from.z);
/** So long it is in the air, s. */
export const secondsOf = (way: Way): number => 0.9 + farOf(way) / 4;
/** Which way it points, as it lies there, too. */
export const headingOf = ({ from, to }: Way): number => Math.atan2(to.x - from.x, to.z - from.z);

const heightAt = (part: number, floor: number): number => {
  const down = Math.min(1, part / TOUCHES);
  // (Flat at the end: it lands on its belly.)
  const lies = floor + FLOOR;
  return lies + (PAW - lies) * (1 - down * down * (3 - 2 * down)) + RISE * Math.sin(Math.PI * down) * (1 - down);
};
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Nose up, and the right wing up, rad. */
  pitch: number;
  roll: number;
  /** It lies on the floor. */
  lies: boolean;
}
/** Where it is so many seconds after it was thrown. */
export function poseAt(way: Way, s: number): Pose {
  const u = Math.max(0, Math.min(1, s / secondsOf(way)));
  // (Fast at first, and ever slower.)
  const part = 1 - (1 - u) ** 1.5;
  const at = (one: number, other: number): number => one + (other - one) * part;
  const step = 0.02;
  const high = (of: number): number => heightAt(of, way.floor ?? 0);
  const slope = (high(Math.min(1, part + step)) - high(part)) / (step * Math.max(1, farOf(way)));
  return {
    x: at(way.from.x, way.to.x), y: high(part), z: at(way.from.z, way.to.z),
    pitch: part >= TOUCHES ? 0 : Math.max(-STEEP, Math.min(STEEP, Math.atan(slope))), roll: part >= TOUCHES ? 0 : 0.35 * Math.sin(9 * u) * (1 - part / TOUCHES), lies: u >= 1,
  };
}

// ── In words ─────────────────────────────────────────────────────────────────

export const MANY_PLANES = `${MOST_PLANES} paper planes lie on the floor here. Pick some of them up first.`;
export const THROWN = '✈️ There it goes! Whoever picks it up has what you folded it out of.';
/** What whoever picks one up is told. `mine`: they threw it themselves. */
export function pickedUpWords({ took, rest }: { took: Cargo; rest: Cargo }, { by }: CrateLabel, mine: boolean): string {
  if (oreTotal(took) === 0) return oreTotal(rest) > 0 ? '✈️ Your pack is full, so the paper plane stays where it is.' : 'Somebody else has picked it up already.';
  return mine ? `✈️ You unfolded your paper plane: ${cargoList(took)}.` : `✈️ You unfolded a paper plane of ${by.name}’s: ${cargoList(took)}. You have it in your pack.`;
}
