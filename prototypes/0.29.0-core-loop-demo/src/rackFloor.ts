/**
 * 🏬 On the floor at a rack (racks.ts): where a fox stands for what is in it, and from where it
 * is seen then, on whichever side of the rack is nearer; and which of its bays a fox means that
 * looks at it, with a crate to put in. 🗄️ A rack for machines has all of that at its front.
 *
 * Pinned by rackFloor.test.ts.
 */

import * as THREE from 'three';
import { boxAt, standBy, standsIn } from './armsFloor';
import type { Spot } from './armsFloor';
import { pickPiece } from './firstPersonPick';
import { roomHalfExtents } from './floorPlanDoc';
import { FURNITURE, hangsAbove, rotXZ, viewsOf } from './furniture';
import type { Box, FurnitureItem, FurnitureKind, Rot } from './furniture';
import { OBSTACLES, playerFitsAt } from './obstacles';
import { canWalkTo, walkCanEndAt } from './pathfinding';
import { MACHINE_RACK, SLOT, asBay, bayPlace, highOf, isRack, leftOf, placesOf, rackFor, waysTo } from './racks';
import type { Bay, Place } from './racks';
import { freeBays } from './racksHere';

/** Where a fox stands, which way it looks, and from where it sees what it is there for. */
export interface RackView {
  front: Spot;
  faceAngle: number;
  eye: THREE.Vector3;
  anchor: THREE.Vector3;
}

type Piece = Pick<FurnitureItem, 'pos' | 'rot'>;

/** A spot as one has it who stands before the rack: how far to the left of the middle of this,
 *  as `x`, and how far before it, as −`z`. */
const seenFrom = ({ pos, rot }: Piece, { x, z }: Spot): Spot => rotXZ(x - pos.x, z - pos.z, ((4 - rot) % 4) as Rot);

/** What stands in the room, as it is drawn, by the name of the piece. */
type Drawn = ReadonlyMap<string, THREE.Object3D>;

/** So far from a wall one still sees something, m, and so far before the rack at one's back. */
const OFF_WALL = 0.2;
const OFF_PIECE = 0.3;
/** (From before what is nearer to it than that one would not see much of it. The rack itself is,
 *  too, with all that stands in it.) */
const NEAREST = 1.2;

/** …from this far out, high up, to the left of the middle, and at what. */
interface Look {
  left: number;
  high: number;
  out: number;
  at: { left: number; high: number };
}

/** The view of whoever comes from `from` to what is in this box of the rack, `wide` to either
 *  side of its middle. Where furniture leaves no floor before that nor behind it, they stand
 *  at one end of it. (🗄️ Or, at one for machines, still before it, but a little further to the
 *  side.) Null: there is no way to it at all. */
function viewOf(piece: FurnitureItem, box: Box, from: Spot, wide: number, look: Look, drawn: Drawn): RackView | null {
  const closed = piece.kind === MACHINE_RACK || rackFor(piece.kind) === MACHINE_RACK;
  const before = (at: Spot): boolean => !closed || seenFrom(piece, at).z < boxAt(piece.kind, { x: 0, z: 0 }, 0).z0;
  const stand = standBy(box, from, (at) => before(at) && Math.abs(seenFrom(piece, at).x) < wide) ?? standBy(box, from, before);
  if (!stand) return null;
  const { faceAngle, ...front } = stand;
  // (Behind it left and right change places.)
  const side = seenFrom(piece, front).z > 0 ? -1 : 1;
  const { halfX, halfZ } = roomHalfExtents();
  const there = (left: number, high: number, out: number): THREE.Vector3 => {
    const at = rotXZ(side * left, -side * out, piece.rot);
    const within = (v: number, half: number): number => THREE.MathUtils.clamp(v, OFF_WALL - half, half - OFF_WALL);
    return new THREE.Vector3(within(piece.pos.x + at.x, halfX), high, within(piece.pos.z + at.z, halfZ));
  };
  /** From only `part` of the way out, with what one looks at in the same place on the screen. */
  const view = (part: number): Pick<RackView, 'eye' | 'anchor'> => ({
    eye: there(look.left * part, THREE.MathUtils.lerp(look.at.high, look.high, part), look.out * part),
    anchor: there(look.at.left * part, look.at.high, 0),
  });
  const { eye, anchor } = view(1);
  const met = pickPiece(new THREE.Raycaster(anchor, eye.clone().sub(anchor).normalize(), NEAREST), drawn);
  const free = met ? (met.distance - OFF_PIECE) / eye.distanceTo(anchor) : 1;
  return { front, faceAngle, ...view(Math.min(Math.abs(seenFrom(piece, eye).z) / look.out, free)) };
}

/** At a rack. In an aisle, or before a wall, one sees it from nearer. */
export function rackView(rack: FurnitureItem, from: Spot, drawn: Drawn = new Map()): RackView | null {
  const [wide, look]: [number, Look] = rack.kind === MACHINE_RACK
    ? [0.5, { left: 0.6, high: 1.65, out: 2.9, at: { left: 0.55, high: 1.08 } }]
    : [1, { left: 0.75, high: 1.75, out: 3.1, at: { left: 0.62, high: 0.98 } }];
  return viewOf(rack, boxAt(rack.kind, rack.pos, rack.rot), from, wide, look, drawn);
}

/** At a crate that stands in one: one looks in between the shelves. 🗄️ Or at the front of a
 *  machine. */
export function bayView(piece: FurnitureItem, from: Spot, drawn: Drawn = new Map()): RackView | null {
  const high = highOf(piece);
  const middle = high + (placesOf(piece.kind) * SLOT.each) / 2;
  const [wide, look]: [number, Look] = rackFor(piece.kind) === MACHINE_RACK
    ? [0.5, { left: 0.4, high: middle + 0.35, out: 1.9, at: { left: 0.36, high: middle } }]
    : [0.7, { left: 0.45, high: high + 1.2, out: 2.1, at: { left: 0.38, high: high + 0.42 } }];
  return viewOf(piece, boxAt(piece.kind, piece.pos, piece.rot), from, wide, look, drawn);
}

/** 🎉 Where a fox stands to look at a banner: the first place for that which it gets to from here. Null: to none of them. */
export const bannerFront = ({ pos, rot }: Piece, from: Spot): Spot | null =>
  viewsOf(pos, rot).find((at) => walkCanEndAt(at.x, at.z) && playerFitsAt(at.x, at.z) && canWalkTo(from, at)) ?? null;

/** A place where a fox has to be able to stand, 🏬 or one of these others in place of it. */
export interface Needed extends Spot {
  or?: readonly Spot[];
}

/** ✈️ What lies on the floor is picked up from any side (standBy). */
const allAround = ({ x, z }: Spot): Spot[] =>
  Array.from({ length: 8 }, (_, i) => ({ x: x + 0.75 * Math.sin((i * Math.PI) / 4), z: z + 0.75 * Math.cos((i * Math.PI) / 4) }));

/** Where a fox has to get to for this piece, if it does now: to its `front`, 🏬 but to a rack
 *  from either side of it, as long as it can. (From the one that is shut now, too: what stands
 *  before that may be what is moved.) 🎉 And a banner it has to see from one of many. What stands in a rack is reached from there, and needs no
 *  place of its own. */
export function neededFor(id: string, front: Spot, isReachable: (at: Spot) => boolean): Needed[] {
  const item = FURNITURE.find((one) => one.id === id);
  if (item?.bay !== undefined) return [];
  const ways = !item ? [] : isRack(item.kind) ? waysTo(item.kind, { ...item.pos, rot: item.rot }) : hangsAbove(item.kind) ? viewsOf(item.pos, item.rot) : item.kind === 'paper-plane' ? allAround(item.pos) : [];
  if (ways.some((at) => isReachable(at) && !OBSTACLES.some((box) => standsIn(box, at)))) return [{ ...ways[0], ...(ways.length > 1 && { or: ways.slice(1) }) }];
  return isReachable(front) ? [{ x: front.x, z: front.z }] : [];
}

/** So near to its edge is a fox that puts something in a rack, m, no further than this past
 *  either end, and it looks that much toward it. */
const REACH = 1.4;
const PAST = 0.4;
const TOWARD = 0.5;

/** What stands in this rack, with where each of them is if the rack stands `at` this place. */
export const inRackAt = (rack: string, at: Place): Array<{ item: FurnitureItem; place: Place }> => FURNITURE.flatMap((item) => {
  const bay = asBay(item.bay);
  return bay?.rack === rack ? [{ item, place: bayPlace(at, bay.no, item.kind) }] : [];
});

/** A crate as it stands in a bay, 🗄️ or a machine in the slots from there up. */
export type InBay = FurnitureItem & { bay: string };

/** One of this `kind` in this bay, as the rack stands: the furniture is called like that here.
 *  Undefined where there is no such rack, or something in the bay already. */
export function pieceInBay(bay: string, kind: FurnitureKind = 'cargo-crate'): InBay | undefined {
  const at = asBay(bay);
  const rack = at && freeBays(at.rack, kind).includes(at.no) ? FURNITURE.find(({ id }) => id === at.rack) : undefined;
  if (!at || !rack) return undefined;
  const { rot, ...pos } = bayPlace({ ...rack.pos, rot: rack.rot }, at.no, kind);
  return { id: rack.id, kind, pos, rot, movable: true, bay };
}

/** The free bays for one of this `kind` that a fox reaches from there as it looks that way: the
 *  one that it looks at first, and the lower of two. */
export function baysAhead(from: Spot, facing: number, kind: FurnitureKind = 'cargo-crate'): Bay[] {
  const goesIn = rackFor(kind);
  return FURNITURE.filter((rack) => rack.kind === goesIn).flatMap((rack) => {
    const at = seenFrom(rack, from);
    const way = seenFrom({ pos: { x: 0, z: 0 }, rot: rack.rot }, { x: Math.sin(facing), z: Math.cos(facing) });
    const { x1, z1 } = boxAt(rack.kind, { x: 0, z: 0 }, 0);
    const far = Math.abs(at.z) - z1;
    // How much of the way that it looks goes straight to the rack.
    const toward = -Math.sign(at.z) * way.z;
    if (far < 0 || far > REACH || Math.abs(at.x) > x1 + PAST || toward < TOWARD || (goesIn === MACHINE_RACK && at.z > 0)) return [];
    const looksAt = at.x + (way.x / toward) * far;
    return freeBays(rack.id, kind).map((no) => ({ rack: rack.id, no, off: Math.abs(looksAt - leftOf(kind, no)) + far }));
  }).sort((a, b) => a.off - b.off).map(({ rack, no }) => ({ rack, no })); // (which leaves two that are as far off as they were)
}
