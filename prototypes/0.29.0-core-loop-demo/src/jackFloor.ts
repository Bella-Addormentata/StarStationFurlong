/**
 * 🛒 Where a pallet jack goes on the floor of a room. To lift something it goes in straight, at
 * the end of a long piece if there is room, with the fox behind it.
 *
 * Pinned by jackFloor.test.ts.
 */

import { SLIM, boxAt, farFrom, pieceBox, standBy } from './armsFloor';
import type { Spot } from './armsFloor';
import { FURNITURE_DEFS } from './furniture';
import type { Box, FurnitureItem, FurnitureKind, Rot } from './furniture';
import { HANDLE, ahead, behind, wrap } from './jackTrail';
import type { JackPose } from './jackTrail';
import { OBSTACLES } from './obstacles';
import { WHEELS_Z } from './palletJackBuild';
import { canWalkTo, walkCanEndAt } from './pathfinding';
import { MACHINE_RACK, rackFor } from './racks';

/** What is on the forks begins so far from the big wheels, m. */
const LOAD_Z = 0.36;
/** The jack takes up so much to either side of its middle before it is under something, m. */
const WIDE = 0.3;

/** Half of what a piece takes up along the forks. */
export function halfAlong(kind: FurnitureKind, turn: Rot): number {
  const { footprint } = FURNITURE_DEFS[kind];
  return footprint ? (turn % 2 ? footprint.w : footprint.d) / 2 : SLIM;
}

/** How far the middle of a piece on the forks is from the big wheels. */
export const loadFar = (kind: FurnitureKind, turn: Rot): number => LOAD_Z + halfAlong(kind, turn);

/** Does a piece that is turned like this lie along the forks, and so go through a door? */
export const isAlong = (kind: FurnitureKind, turn: Rot): boolean => halfAlong(kind, turn) >= halfAlong(kind, ((turn + 1) % 4) as Rot);

/** Where a fox stands, which way it looks, and where its jack is then. */
export interface AtJack extends Spot {
  faceAngle: number;
  jack: JackPose;
}

/** …to lift something. */
export interface LiftFrom extends AtJack {
  /** How the piece is turned on the forks then. */
  turn: Rot;
}

const overlap = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** 🏬 A crate goes in and out of a rack over the floor right before that: so far, m. */
const BEFORE_RACK = 1;

/** The nearest place from which a fox that is at `from` gets its jack under this piece, 🏬 or
 *  under a crate that comes out of a rack, or goes in there. Null where the furniture leaves
 *  none. */
export function standToLift(item: Pick<FurnitureItem, 'kind' | 'pos' | 'rot' | 'bay'>, from: Spot): LiftFrom | null {
  const under = boxAt(item.kind, item.pos, item.rot);
  const middle = { x: (under.x0 + under.x1) / 2, z: (under.z0 + under.z1) / 2 };
  const out = item.bay === undefined ? 0 : BEFORE_RACK;
  // (A rack is open before it and behind it, and not at its ends, 🗄️ and one for machines only
  // before it: the fox looks the other way than its front there.)
  const places = [0, 1, 2, 3].filter((quarter) => out === 0 || (rackFor(item.kind) === MACHINE_RACK ? quarter === item.rot : (quarter - item.rot) % 2 === 0)).map((quarter): LiftFrom & { way: number } => {
    const a = (quarter * Math.PI) / 2;
    const turn = ((item.rot - quarter + 4) % 4) as Rot;
    const wheels = ahead(middle, a + Math.PI, loadFar(item.kind, turn) + out);
    const fox = ahead(wheels, a + Math.PI, HANDLE);
    // (One that is lifted at its side has to be swung round first.)
    return { ...fox, faceAngle: a, jack: { ...wheels, a }, turn, way: Math.hypot(fox.x - from.x, fox.z - from.z) + (isAlong(item.kind, turn) ? 0 : 100) };
  });
  // Nothing stands between the fox and the piece.
  const free = ({ x, z, faceAngle, turn }: LiftFrom): boolean => {
    const edge = ahead({ x, z }, faceAngle, HANDLE + LOAD_Z + out);
    const [sx, sz] = turn % 2 === item.rot % 2 ? [WIDE, 0] : [0, WIDE];
    const between: Box = { x0: Math.min(x, edge.x) - sx, x1: Math.max(x, edge.x) + sx, z0: Math.min(z, edge.z) - sz, z1: Math.max(z, edge.z) + sz };
    return !OBSTACLES.some((box) => farFrom(middle, box) > 0 && overlap(box, between));
  };
  const best = places.filter(free).sort((p, q) => p.way - q.way).find((place) => canWalkTo(from, place));
  if (!best) return null;
  const { way, ...place } = best;
  return place;
}

/** The quarter turn next to the way that a jack points, and `more` of them. */
const quarters = ({ a }: JackPose, more = 0): Rot => (((Math.round(a / (Math.PI / 2)) + more + 4) % 4) as Rot);

/** Where what is on a jack would stand if it went straight down: its middle there, and how it
 *  is turned. */
export const underLoad = (jack: JackPose, kind: FurnitureKind, turn: Rot): Spot & { rot: Rot } => ({ ...ahead(jack, jack.a, loadFar(kind, turn)), rot: quarters(jack, turn) });

/** The same for the jack itself, as the piece of furniture that it is once nobody has it by
 *  the handle… */
export const underJack = (jack: JackPose): Spot & { rot: Rot } => ({ ...ahead(jack, jack.a, -WHEELS_Z), rot: quarters(jack) });

/** …and where one is that stands in the room. */
export function standingJack({ pos, rot }: Pick<FurnitureItem, 'pos' | 'rot'>): JackPose {
  const a = wrap((rot * Math.PI) / 2);
  return { ...ahead(pos, a, WHEELS_Z), a };
}

/** Where a fox that is at `from` takes hold of a jack that stands in the room: by the handle,
 *  or else from where it reaches it. Null when furniture leaves no way to it. */
export function standAtJack(item: FurnitureItem, from: Spot): AtJack | null {
  const jack = standingJack(item);
  const fox = ahead(jack, jack.a + Math.PI, HANDLE);
  if (canWalkTo(from, fox)) return { ...fox, faceAngle: jack.a, jack };
  const near = standBy(pieceBox(item), from);
  return near && { ...near, jack };
}

/** Where a jack comes from that a fox gets out of nowhere: from behind it, or, where there is no
 *  room for that, from its side, or from before it. */
export function besideFox(fox: Spot, facing: number): JackPose {
  const places = [0, 1, -1, 2].map((quarter) => behind(fox, facing + (quarter * Math.PI) / 2));
  return places.find((jack) => [0, 0.5, 1].every((far) => { const { x, z } = ahead(jack, jack.a, far); return walkCanEndAt(x, z); })) ?? places[0];
}
