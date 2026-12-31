/**
 * 👩‍🚀 Out in space in a suit (suit.ts): how thrusters move one about, what a rope or a hose does, bumping into the station, and the way
 * home by itself. Dorkmo, 2026-12-31: "users could get inside and fly around a station, perhaps tethered with a cord or air supply."
 *
 * Nothing slows one down out there but the thrusters: they push the same way for as long as they burn, and the brake pushes against
 * wherever one is drifting. What is in the cylinders is counted without a reserve, that is for flying home. So whoever is out of air or of
 * fuel, or too far off, comes home, and nobody is ever lost.
 *
 * All in the station's measure: the middle of the module is at 0, y is up, and one looks along (sin yaw, 0, cos yaw), turned up by the
 * pitch. Pure. Pinned by spacewalk.test.ts.
 */

import type { Line } from './airlock';
import { BURN } from './suit';

export interface V3 { x: number; y: number; z: number }

/** How far one gets, m: on the rope, on the hose, and free. */
export const REACH: Readonly<Record<Line, number>> = { rope: 30, hose: 15, free: 150 };
/** How hard the thrusters push, m/s², and how fast one gets with them, m/s. */
export const PUSH = 1.2;
export const FASTEST = 6;
/** How far around their middle somebody in a suit is, m. */
export const ROUND = 0.8;
/** Pulling oneself in, hand over hand: how fast, m/s. */
const PULL = 1.8;
/** This near to the hatch one can go in, m. */
export const NEAR_HATCH = 2.5;
/** With less air than it takes to come home, and this much, s, the suit does that. */
const SPARE_AIR = 25;
/** How fast that is, m/s, and after how long one is just taken in, s. */
const HOME_SPEED = 4;
const HOME_AT_MOST = 90;
const PITCH = 1.35;

/** What the player asks for: −1 to 1 each, in their own directions; turning in radians. */
export interface Asks { ahead: number; right: number; up: number; turn: number; tilt: number; brake: boolean; pull: boolean }
export const NOTHING: Asks = { ahead: 0, right: 0, up: 0, turn: 0, tilt: 0, brake: false, pull: false };

/** Why one is on the way home: they asked for that, their air is low, or they are too far off. */
export type Homeward = 'asked' | 'air' | 'far';

export interface Walk {
  at: V3;
  v: V3;
  yaw: number;
  pitch: number;
  line: Line;
  /** How long the air lasts, s, and how full the cylinders are, 0 to 1. */
  air: number;
  gas: number;
  home: { why: Homeward; since: number } | null;
  /** Which way the thrusters push now, in the player's own directions (right, up, ahead), or null while they are off. */
  burn: V3 | null;
  /** How hard they bumped into something in this step, m/s. */
  bump: number;
}

/** What is around them. */
export interface Outside {
  /** The spot before the hatch, and which way that looks. */
  door: V3;
  out: V3;
  /** Where the rope or the hose comes off its reel. */
  reel: V3;
  /** How far a spot is from the nearest thing, 0 inside it, m. */
  far(p: V3): number;
  /** Above and below everything there is, m. */
  over: number;
  below: number;
}

const add = (a: V3, b: V3, k = 1): V3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const less = (a: V3, b: V3): V3 => add(a, b, -1);
const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const long = (a: V3): number => Math.hypot(a.x, a.y, a.z);
const unit = (a: V3): V3 => { const by = long(a); return by < 1e-9 ? { x: 0, y: 1, z: 0 } : { x: a.x / by, y: a.y / by, z: a.z / by }; };
export const apart = (a: V3, b: V3): number => long(less(a, b));

/** The player's own directions, out in the station's measure. */
export function axesOf({ yaw, pitch }: Pick<Walk, 'yaw' | 'pitch'>): { ahead: V3; right: V3; up: V3 } {
  const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return { ahead: { x: s * cp, y: sp, z: c * cp }, right: { x: -c, y: 0, z: s }, up: { x: -s * sp, y: cp, z: -c * sp } };
}

/** Out of the hatch, with a little push. */
export const setOut = ({ door, out }: Outside, line: Line, air: number, gas: number): Walk => ({
  at: add(door, out, 0.3), v: { x: out.x * 0.7, y: 0, z: out.z * 0.7 }, yaw: Math.atan2(out.x, out.z), pitch: 0, line, air: line === 'hose' ? Infinity : air, gas, home: null, burn: null, bump: 0,
});

/** Take another line, or none: with the hose off again there is as much air in the suit as it holds, `full`. */
export function changeLine(walk: Walk, line: Line, full: number): void {
  if (line === walk.line) return;
  walk.air = line === 'hose' ? Infinity : walk.line === 'hose' ? full : walk.air;
  walk.line = line;
}

/** Can they go in from there? */
export const atHatch = (walk: Pick<Walk, 'at'>, { door }: Outside): boolean => apart(walk.at, door) < NEAR_HATCH;

/** How long the way home takes from there, s: a bit more than there and back over the top. */
export const wayHome = (walk: Pick<Walk, 'at'>, { door, over, below }: Outside): number => (apart(walk.at, door) * 1.4 + Math.min(Math.abs(over - walk.at.y), Math.abs(walk.at.y - below))) / HOME_SPEED + 8;

/** How far they have to turn yet to look at a spot, with no more than `most` of it now (rad). */
export function turnsTo({ at, yaw, pitch }: Pick<Walk, 'at' | 'yaw' | 'pitch'>, spot: V3, most: number): { turn: number; tilt: number } {
  const way = less(spot, at);
  const flat = Math.hypot(way.x, way.z);
  const tilt = Math.max(-PITCH, Math.min(PITCH, Math.atan2(way.y, flat))) - pitch;
  return { turn: flat < 0.05 ? 0 : turnTo(yaw, Math.atan2(way.x, way.z), most) - yaw, tilt: Math.max(-most, Math.min(most, tilt)) };
}

/** They hold on to something, and pull themselves up to it as near as `near`, m: without fuel, and at rest once they are there. */
export function pullUpTo(walk: Pick<Walk, 'at' | 'v'>, spot: V3, near: number, dt: number): void {
  const way = less(spot, walk.at);
  const off = long(way);
  const fast = off > near ? Math.min(1.8, (off - near) * 1.5) / off : 0;
  const share = 1 - Math.exp(-5 * dt);
  walk.v = { x: walk.v.x + (way.x * fast - walk.v.x) * share, y: walk.v.y + (way.y * fast - walk.v.y) * share, z: walk.v.z + (way.z * fast - walk.v.z) * share };
}

/** Which way out of whatever is near. */
function awayFrom(p: V3, far: Outside['far']): V3 {
  const e = 0.06;
  return unit({
    x: far({ ...p, x: p.x + e }) - far({ ...p, x: p.x - e }), y: far({ ...p, y: p.y + e }) - far({ ...p, y: p.y - e }), z: far({ ...p, z: p.z + e }) - far({ ...p, z: p.z - e }),
  });
}

/** Is the straight way there free, but for the last bit, where the hatch itself is? */
function isFree(from: V3, to: V3, far: Outside['far']): boolean {
  const all = apart(from, to);
  const way = unit(less(to, from));
  for (let s = 0.6; s < all - 1.6; s += 0.7) if (far(add(from, way, s)) < ROUND + 0.15) return false;
  return true;
}

/** Where to go next on the way home: straight there where that is free, otherwise over the station or under it, whichever is nearer. */
export function homeBy({ at }: Pick<Walk, 'at'>, { door, out, over, below, far }: Outside): V3 {
  if (isFree(at, door, far)) return door;
  const gate = add(door, out, 5);
  if (isFree(at, gate, far) && apart(at, gate) < 12) return gate;
  const lane = over - at.y <= at.y - below ? over : below;
  if (Math.abs(at.y - lane) > 1 && Math.hypot(at.x - gate.x, at.z - gate.z) > 1.5) {
    // (Out from under what is in the way there.)
    const aside = far(at) < 3 ? awayFrom(at, far) : { x: 0, y: 0, z: 0 };
    return { x: at.x + aside.x * 6, y: lane, z: at.z + aside.z * 6 };
  }
  return Math.hypot(at.x - gate.x, at.z - gate.z) > 1.5 ? { x: gate.x, y: lane, z: gate.z } : gate;
}

/** How much one turns toward a heading in a step. */
function turnTo(from: number, to: number, most: number): number {
  const off = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-most, Math.min(most, off));
}

/** A moment later. True once somebody on the way home is there. */
export function stepWalk(walk: Walk, asks: Asks, dt: number, around: Outside): boolean {
  walk.bump = 0;
  walk.air = Math.max(0, walk.air - dt);
  if (!walk.home && walk.air < wayHome(walk, around) + SPARE_AIR) walk.home = { why: 'air', since: 0 };
  if (!walk.home && walk.line === 'free' && apart(walk.at, around.door) > REACH.free) walk.home = { why: 'far', since: 0 };
  if (walk.home) flyHome(walk, dt, around);
  else fly(walk, asks, dt);
  if (asks.pull && !walk.home && walk.line !== 'free') pullIn(walk, dt, around);
  // (In small steps, so nobody gets into a wall.)
  const steps = Math.max(1, Math.ceil((long(walk.v) * dt) / 0.25));
  for (let i = 0; i < steps; i++) moveOn(walk, dt / steps, around);
  holdBack(walk, around);
  return walk.home !== null && (apart(walk.at, around.door) < 1 || walk.home.since > HOME_AT_MOST);
}

function fly(walk: Walk, asks: Asks, dt: number): void {
  walk.yaw += asks.turn;
  walk.pitch = Math.max(-PITCH, Math.min(PITCH, walk.pitch + asks.tilt));
  const { ahead, right, up } = axesOf(walk);
  let push = { x: asks.right, y: asks.up, z: asks.ahead };
  const speed = long(walk.v);
  if (asks.brake && long(push) < 0.05 && speed > 0.01) {
    const against = unit(walk.v);
    push = { x: -dot(against, right), y: -dot(against, up), z: -dot(against, ahead) };
  }
  const hard = Math.min(1, long(push));
  if (hard < 0.05 || walk.gas <= 0) {
    walk.burn = null;
    return;
  }
  const way = unit(push);
  // (A brake burns only for as long as there is something to stop.)
  const by = asks.brake && long({ x: asks.right, y: asks.up, z: asks.ahead }) < 0.05 ? Math.min(dt, speed / PUSH) : dt;
  walk.gas = Math.max(0, walk.gas - (by * hard) / BURN);
  walk.burn = { x: way.x * hard, y: way.y * hard, z: way.z * hard };
  const force = add(add({ x: right.x * way.x, y: right.y * way.x, z: right.z * way.x }, up, way.y), ahead, way.z);
  const next = add(walk.v, force, PUSH * hard * by);
  // Faster than that it gets nobody.
  const most = Math.max(FASTEST, speed);
  walk.v = long(next) > most ? add({ x: 0, y: 0, z: 0 }, unit(next), most) : next;
}

function flyHome(walk: Walk, dt: number, around: Outside): void {
  walk.home!.since += dt;
  const to = homeBy(walk, around);
  const way = less(to, walk.at);
  const off = long(way);
  const speed = to === around.door ? Math.min(HOME_SPEED, 0.4 + off * 0.5) : HOME_SPEED;
  const want = add({ x: 0, y: 0, z: 0 }, unit(way), speed);
  const lacks = less(want, walk.v);
  const by = Math.min(1, (2 * PUSH * dt) / Math.max(1e-6, long(lacks)));
  walk.v = add(walk.v, lacks, by);
  const flat = Math.hypot(way.x, way.z);
  if (flat > 0.5) walk.yaw = turnTo(walk.yaw, Math.atan2(way.x, way.z), 1.6 * dt);
  walk.pitch += (0 - walk.pitch) * Math.min(1, dt * 1.5);
  const { ahead, right, up } = axesOf(walk);
  walk.burn = long(lacks) > 0.15 ? { x: dot(unit(lacks), right), y: dot(unit(lacks), up), z: dot(unit(lacks), ahead) } : null;
}

/** Hand over hand along the rope. */
function pullIn(walk: Walk, dt: number, { door }: Outside): void {
  const want = add({ x: 0, y: 0, z: 0 }, unit(less(door, walk.at)), Math.min(PULL, 0.3 + apart(door, walk.at)));
  walk.v = add(walk.v, less(want, walk.v), Math.min(1, dt * 1.6));
}

function moveOn(walk: Walk, dt: number, { far }: Outside): void {
  const next = add(walk.at, walk.v, dt);
  const off = far(next);
  if (off >= ROUND) {
    walk.at = next;
    return;
  }
  // They slide along it, and bounce off a little.
  const away = off > 0 ? awayFrom(next, far) : unit(less(walk.at, next));
  const into = dot(walk.v, away);
  if (into < 0) {
    walk.v = add(walk.v, away, -into * 1.25);
    walk.bump = Math.max(walk.bump, -into);
  }
  walk.at = off > 0 ? add(next, away, ROUND - off) : walk.at;
}

/** The rope is only so long. */
function holdBack(walk: Walk, { reel }: Outside): void {
  if (walk.line === 'free') return;
  const [off, reach] = [less(walk.at, reel), REACH[walk.line]];
  const by = long(off);
  if (by <= reach) return;
  const away = unit(off);
  walk.at = add(reel, away, reach);
  const out = dot(walk.v, away);
  if (out > 0) walk.v = add(walk.v, away, -out * 1.2);
}
