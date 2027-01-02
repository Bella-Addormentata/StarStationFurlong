/**
 * 📍 Where a new piece of furniture can stand near the player, for whatever puts one there
 * without the player choosing the spot: the DEV menu (devMenu.ts), and a crate that is put
 * down (cratesHere.ts).
 */

import { SLIM, around, smallThere, standBy } from './armsFloor';
import { SEATS } from './seats';
import { DEVICES } from './devices';
import { DOORS } from './doors';
import { validatePlacement } from './editMode';
import type { PlacementContext } from './editMode';
import { roomHalfExtents, roomPlaceBounds } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS, deckAt, buildSeatList, deviceFrontFor, footprintAabb, isRoomTerminalKind, itemAabb, rotXZ, snapInteriorWall, snapItemPos } from './furniture';
import type { Box, FurnitureItem, Rot } from './furniture';
import { RUG_SIZE } from './knitting';
import { OBSTACLES } from './obstacles';
import { GRID_SIZE, computeReachable, walksAround, worldToCol, worldToRow } from './pathfinding';
import { fliesClear, solidAhead } from './planeBuild';
import { FARTHEST, NEAREST } from './planes';
import { PLAYER_R } from './player';
import type { Player } from './player';
import { neededFor } from './rackFloor';
import type { Needed } from './rackFloor';
import { QUAD_TANKS_AT } from './vatSpots';
import type { World } from './world';

/** What is looked for, one after the other: a spot with so many metres of room around it, no
 *  further from the player than `within`. */
export type Pass = Readonly<{ margin: number; within?: number }>;
const ANYWHERE: readonly Pass[] = [{ margin: 1 }, { margin: 0.5 }, { margin: 0 }];
/** For what the player means to walk up to next. */
const CLOSE_BY: readonly Pass[] = [{ margin: 1, within: 2.5 }, { margin: 0.5, within: 2.5 }, ...ANYWHERE];

/** So far before them a player puts something down for somebody, m. */
const AT_HAND = 0.9;

/** What else is asked of a spot: to be near this one and not the player, to have this many
 *  metres to each side free, for a piece without a footprint, and whatever `ok` says. */
export interface SpotWanted {
  near?: { x: number; z: number };
  pad?: number;
  ok?: (at: SpawnSpot) => boolean;
}

/** Where it stands, and which way it is turned, if that isn't as it was. */
export interface SpawnSpot {
  x: number;
  z: number;
  rot?: Rot;
}

/** Same seated-player fallback as editMode.localFloodOrigin. */
export function floodOrigin(player: Player): { x: number; z: number } {
  const seatedId = player.getSeatedSeatId();
  if (seatedId) {
    const seat = SEATS.find((s) => s.id === seatedId);
    if (seat) return { x: seat.front.x, z: seat.front.z };
  }
  const pos = player.getPosition();
  return { x: pos.x, z: pos.z };
}

/** Can one walk there from here, around these? */
function reachableFrom(origin: { x: number; z: number }, boxes: readonly Box[]): (p: { x: number; z: number }) => boolean {
  const reachable = computeReachable(boxes, origin.x, origin.z);
  return ({ x, z }) => {
    const [row, col] = [worldToRow(z), worldToCol(x)];
    return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && reachable[row][col];
  };
}

/**
 * Front points currently reachable from the origin that a spawn must keep
 * reachable (same set editMode.collectRequiredReachable guards for moves:
 * seat fronts, enabled door fronts, device fronts, 🏬 and one side of a rack).
 * 📐 In a room that is built from a blueprint the room's control panel makes way
 * (`panelMakesWay`).
 */
export function collectRequiredReachable(
  origin: { x: number; z: number },
  panelMakesWay = false,
): Needed[] {
  const isReachable = reachableFrom(origin, OBSTACLES);
  const pts: Needed[] = [];
  for (const seat of SEATS) {
    if (isReachable(seat.front)) pts.push({ x: seat.front.x, z: seat.front.z });
  }
  for (const door of DOORS) {
    if (door.enabled && isReachable(door.front)) pts.push({ x: door.front.x, z: door.front.z });
  }
  for (const device of DEVICES) {
    const kind = panelMakesWay && FURNITURE.find(({ id }) => id === device.id)?.kind;
    if (!kind || !isRoomTerminalKind(kind)) pts.push(...neededFor(device.id, device.front, isReachable));
  }
  return pts;
}

/**
 * Would the candidate footprint keep `margin` metres of breathing room from
 * every other obstacle box AND the walkable boundary? The A* grid bakes RAW
 * boxes while the player collides against boxes inflated by PLAYER_R, so a
 * flush spawn can put the new piece's own seat/device front in a
 * grid-walkable but physically impassable seam (the wedge trap documented at
 * furniture.ts's map-table entry). E3's drop gate deliberately allows flush
 * placement (the player chooses those seams consciously); a blind spawner
 * should not create them.
 */
function clearanceOk(item: FurnitureItem, pos: { x: number; z: number }, margin: number): boolean {
  if (margin <= 0) return true;
  const box = footprintAabb(item.kind, pos, item.rot);
  if (!box) return true; // decorative — never an obstacle, no seams to cause
  // Placement box: the shared furniture-placement box (default 2×2 ⇒ ±5).
  const { boundX: bX, boundZ: bZ } = roomPlaceBounds();
  if (box.x0 - margin < -bX || box.x1 + margin > bX || box.z0 - margin < -bZ || box.z1 + margin > bZ) {
    return false;
  }
  for (const other of FURNITURE) {
    const ob = itemAabb(other);
    if (!ob) continue;
    if (
      box.x0 - margin < ob.x1 && box.x1 + margin > ob.x0 &&
      box.z0 - margin < ob.z1 && box.z1 + margin > ob.z0
    ) {
      return false;
    }
  }
  return true;
}

/** 🤖 Half of a charging dock's round pad, in metres (buildChargingDock). */
const PAD_HALF = 0.62;

/** A piece with no footprint may stand in a sofa, as far as the drop gate goes, in the sea,
 *  on a robot's dock or where a player is. Is this part of the floor taken by any of them? */
export function padTaken(pad: Box, players: PlacementContext['playerPositions'] = []): boolean {
  const over = ({ x0, x1, z0, z1 }: Box): boolean => pad.x0 < x1 && pad.x1 > x0 && pad.z0 < z1 && pad.z1 > z0;
  return players.some((p) => over(around(p, PLAYER_R))) || OBSTACLES.some(over)
    || FURNITURE.some(({ kind, pos }) => kind === 'charging-dock' && over(around(pos, PAD_HALF)));
}

/**
 * Search outward from the player over the kind's snap lattice for the first
 * position validatePlacement approves (bounds → overlap → player clearance →
 * connectivity — the exact E3 drop gate). Three nearest-first passes relax a
 * breathing-room preference (1 m keeps derived fronts physically standable —
 * see clearanceOk — then 0.5 m, then flush) so the common spawn lands in open
 * space but a crowded room still fills up before rejecting. Returns null when
 * the room is genuinely full.
 *
 * 🚏 A WALL-MOUNTED kind (the departures board, a climbing rose) is hung on
 * the wall nearest each probe point instead — on its flush plane, facing
 * into the room, exactly as edit mode's drag snaps it (snapInteriorWall) —
 * and the spot carries that wall's rot. The floor lattice alone could only
 * put such a piece about half a metre out from the north wall, in mid-air.
 */
export function findSpawnSpot(world: World, item: FurnitureItem, passes = ANYWHERE, { near, pad = item.kind === 'charging-dock' ? PAD_HALF : 0, ok }: SpotWanted = {}): SpawnSpot | null {
  const player = world.getPlayer();
  const me = player.getPosition();
  const p = near ?? me;
  const ctx: PlacementContext = {
    playerPositions: [{ x: me.x, z: me.z }, ...world.getRemotePlayerPositions()],
    floodFrom: floodOrigin(player),
    requiredReachable: collectRequiredReachable(floodOrigin(player)),
  };
  // Dedupe raw probe points onto the snap lattice, then try nearest-first.
  // Probe range spans the whole room from any in-bounds player pos (≈2·half);
  // the spawn bound is 0.5 m inside each wall — a deliberately LOOSER
  // pre-filter than validatePlacement's placement box, which then rejects the
  // extra candidates. 🧱 #66 R1 — default 2×2 room ⇒ ±5.5.
  const { halfX, halfZ } = roomHalfExtents();
  const reach = Math.ceil(Math.max(...passes.map(({ within = Infinity }) => within))) + 1;
  const probeX = Math.min(reach, Math.ceil(2 * halfX)), probeZ = Math.min(reach, Math.ceil(2 * halfZ));
  const bX = halfX - 0.5, bZ = halfZ - 0.5;
  const seen = new Set<string>();
  const candidates: Array<SpawnSpot & { d: number }> = [];
  const wallMounted = !!FURNITURE_DEFS[item.kind].wallMount;
  for (let dx = -probeX; dx <= probeX; dx += 0.5) {
    for (let dz = -probeZ; dz <= probeZ; dz += 0.5) {
      if (wallMounted) {
        const w = snapInteriorWall(item.kind, p.x + dx, p.z + dz);
        if (!w) continue;
        const key = `${w.x},${w.z},${w.rot}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({ x: w.x, z: w.z, rot: w.rot, d: (w.x - p.x) ** 2 + (w.z - p.z) ** 2 });
        continue;
      }
      const s = snapItemPos(item.kind, item.rot, p.x + dx, p.z + dz);
      if (s.x < -bX || s.x > bX || s.z < -bZ || s.z > bZ) continue;
      const key = `${s.x},${s.z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ x: s.x, z: s.z, d: (s.x - p.x) ** 2 + (s.z - p.z) ** 2 });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const { margin, within = Infinity } of passes) {
    for (const c of candidates) {
      if (c.d > within ** 2) break;
      const probe = c.rot === undefined ? item : { ...item, rot: c.rot };
      const small = pad > 0 ? around(c, pad) : null;
      const takes = small ?? footprintAabb(item.kind, c, probe.rot);
      if ((ok && !ok(c)) || !clearanceOk(probe, { x: c.x, z: c.z }, margin) || (takes && smallThere(takes)) || (small && padTaken(small, ctx.playerPositions))) continue;
      if (validatePlacement(probe, { x: c.x, z: c.z }, probe.rot, ctx).ok) {
        return c.rot === undefined ? { x: c.x, z: c.z } : { x: c.x, z: c.z, rot: c.rot };
      }
    }
  }
  return null;
}

/** 📐 Could each of these be put where it says, one after the other? By the rules that the drop gate has for a piece in EDIT ROOM, as the room and who is in it
 *  are now, and the room's control panel makes way. Where they come into another room than they were arranged in (`anew`), somebody has to get to each seat and
 *  machine of theirs, too, and goes on getting there: to one seat of a sofa, at least. Whoever asks puts down what it says yes to. */
export function placementGate(world: World, anew: boolean): (piece: FurnitureItem) => boolean {
  const player = world.getPlayer();
  const { x, z } = player.getPosition();
  const from = floodOrigin(player);
  const needed = collectRequiredReachable(from, true);
  const ctx: PlacementContext = {
    playerPositions: [{ x, z }, ...world.getRemotePlayerPositions()],
    floodFrom: from,
    requiredReachable: needed,
    panelMakesWay: true,
    asItStood: true,
  };
  return (piece) => {
    const { kind, pos, rot } = piece;
    if (!validatePlacement(piece, pos, rot, ctx).ok) return false;
    const { seats, device } = FURNITURE_DEFS[kind];
    if (anew && (seats || device)) {
      const all = [...FURNITURE, piece];
      const boxes = all.flatMap((item) => itemAabb(item) ?? FURNITURE_DEFS[item.kind].obstacleBoxes?.(item, all) ?? []);
      const [isReachable, { canEndAt, isFree }] = [reachableFrom(from, boxes), walksAround(boxes)];
      // (As seats.ts and devices.ts have them, once it all stands. 🏊 The way to a hot tub is over the bridge of the pool that it is in.)
      const seatsOf = buildSeatList([...FURNITURE.filter((item) => item.kind === 'lazy-pool'), piece], canEndAt).filter(({ id }) => id.startsWith(`${piece.id}:`));
      const front = deviceFrontFor(kind, pos, rot, footprintAabb(kind, pos, rot), isFree);
      const fronts = [...seatsOf.map((seat) => seat.front), ...(front ? [front] : [])];
      const open = fronts.filter((at) => canEndAt(at.x, at.z) && isReachable(at));
      if (fronts.length > 0 && open.length === 0) return false;
      needed.push(...open.map((at) => ({ x: at.x, z: at.z })));
    }
    return true;
  };
}

/** 🎁 And for something that nobody bumps into: right in front of the player, or where they
 *  hand it to somebody who is over there, and where a fox gets to it. */
export function spotAtHand(world: World, item: FurnitureItem, to?: { x: number; z: number }): SpawnSpot | null {
  const player = world.getPlayer();
  const from = player.getPosition();
  const way = to ? Math.atan2(to.x - from.x, to.z - from.z) : player.getFacing();
  const near = { x: from.x + Math.sin(way) * AT_HAND, z: from.z + Math.cos(way) * AT_HAND };
  return findSpawnSpot(world, item, CLOSE_BY, { near, pad: SLIM, ok: (at) => standBy(around(at, SLIM), from) !== null });
}

/** ✈️ And for a paper plane: on free floor as far ahead of the player as one flies, where a fox gets to it, and with nothing in its way. Ahead is where their fox is drawn looking, or
 *  where they `look` themselves, through its eyes. */
export function spotAhead(world: World, item: FurnitureItem, look?: { x: number; z: number }): SpawnSpot | null {
  const player = world.getPlayer();
  const from = player.getPosition();
  const way = look ? Math.atan2(look.x, look.z) : player.getDrawnFacing();
  const inTheWay = solidAhead(world.furnitureGroups.values(), from, way);
  const ok = (at: SpawnSpot): boolean => Math.hypot(at.x - from.x, at.z - from.z) <= FARTHEST && standBy(around(at, SLIM), from) !== null && fliesClear({ from, to: at, floor: deckAt(FURNITURE, at) }, inTheWay);
  for (let far = FARTHEST; far >= NEAREST; far -= 0.5) {
    const spot = findSpawnSpot(world, item, [{ margin: 0, within: 0.6 }], { near: { x: from.x + Math.sin(way) * far, z: from.z + Math.cos(way) * far }, pad: SLIM, ok });
    if (spot) return spot;
  }
  return null;
}

/** 🛠️ And for one that belongs near a place in the room, wherever the player is. */
export const spotNear = (world: World, item: FurnitureItem, near: { x: number; z: number } | undefined): SpawnSpot | null =>
  findSpawnSpot(world, item, CLOSE_BY, near && { near });

/** 🧶 And for a rug: on free floor near the player, where all of it is to be seen, or if there is none so big, under
 *  whatever stands there. Not over another rug, or at least not over all of it. */
export function spotForRug(world: World, item: FurnitureItem): SpawnSpot | null {
  const { halfX, halfZ } = roomHalfExtents();
  const half = RUG_SIZE.w / 2;
  const rugs = FURNITURE.filter(({ kind, id }) => kind === item.kind && id !== item.id).map(({ pos }) => pos);
  const ok = (apart: number) => ({ x, z }: { x: number; z: number }): boolean => Math.abs(x) <= halfX - half && Math.abs(z) <= halfZ - half
    && rugs.every((other) => Math.max(Math.abs(other.x - x), Math.abs(other.z - z)) >= apart);
  for (const [pad, apart] of [[half, 2 * half], [0, 2 * half], [half, half], [0, half]] as const) {
    const spot = findSpawnSpot(world, item, CLOSE_BY, { ...(pad > 0 ? { pad } : {}), ok: ok(apart) });
    if (spot) return spot;
  }
  return findSpawnSpot(world, item, ANYWHERE, { ok: ok(half) }) ?? findSpawnSpot(world, item);
}

/** 🖼️ And for what hangs on a wall: in the free place nearest to the player, on a wall that is to be seen from where they `look` right now, if
 *  there is any place on one. */
export function spotOnWall(world: World, item: FurnitureItem, look?: { x: number; z: number }): SpawnSpot | null {
  const flush = [{ margin: 0 }];
  const isSeen = ({ rot = 0 }: SpawnSpot): boolean => {
    const out = rotXZ(0, 1, rot);
    return out.x * look!.x + out.z * look!.z < 0;
  };
  return (look && findSpawnSpot(world, item, flush, { ok: isSeen })) ?? findSpawnSpot(world, item, flush);
}

/** Where somebody at a machine looks at it from, and what they look at (devices.ts DeviceTarget). */
export type Sight = Readonly<Record<'eye' | 'anchor', { x: number; z: number }>>;
/** What stands this near to the line between the two is in their way, m. */
const IN_THE_WAY = 1;
function isInTheWay({ eye, anchor }: Sight, { x, z }: { x: number; z: number }): boolean {
  const [dx, dz] = [anchor.x - eye.x, anchor.z - eye.z];
  const along = Math.max(0, Math.min(1, ((x - eye.x) * dx + (z - eye.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - eye.x - along * dx, z - eye.z - along * dz) < IN_THE_WAY;
}

/** 🧬 Where one stands at a quad vat, from its middle: before the cabinet, and before each of its tanks. */
const BEFORE_QUAD = [-4.5, ...QUAD_TANKS_AT].map((x) => ({ x, z: 1.5 }));
/** And for a quad vat (or the site of one), which is five times as long as it is deep: turned whichever way there is a place for it
 *  where the floor before it is free as well, as four come out there at once. With its front to the player if it can be. */
export function spotForQuad(world: World, item: FurnitureItem): SpawnSpot | null {
  const me = world.getPlayer().getPosition();
  const { canEndAt } = walksAround(OBSTACLES);
  const spots = ([0, 1, 2, 3] as const).flatMap((rot) => {
    const before = BEFORE_QUAD.map((at) => rotXZ(at.x, at.z, rot));
    const spot = findSpawnSpot(world, { ...item, rot }, ANYWHERE, { ok: (c) => before.every((at) => canEndAt(c.x + at.x, c.z + at.z)) });
    if (!spot) return [];
    const [out, x, z] = [rotXZ(0, 1, rot), me.x - spot.x, me.z - spot.z];
    return [{ x: spot.x, z: spot.z, rot, behind: x * out.x + z * out.z <= 0, far: Math.hypot(x, z) }];
  });
  const [best] = spots.sort((a, b) => Number(a.behind) - Number(b.behind) || a.far - b.far);
  return best ? { x: best.x, z: best.z, rot: best.rot } : null;
}

/** The same for a piece that is as wide as it is deep: close by if there is room, and with
 *  its front to the player. `sight`: and, if there is any other spot, not in front of what they are at. */
export function spotFacingPlayer(world: World, item: FurnitureItem, sight?: Sight): SpawnSpot | null {
  const aside = sight ? findSpawnSpot(world, item, CLOSE_BY, { ok: (at) => !isInTheWay(sight, at) }) : null;
  const spot = aside ?? findSpawnSpot(world, item, CLOSE_BY);
  const front = FURNITURE_DEFS[item.kind].device?.front;
  if (!spot || !front) return spot;
  const p = world.getPlayer().getPosition();
  const far = (rot: Rot): number => {
    const { x, z } = rotXZ(front.x, front.z, rot);
    return Math.hypot(spot.x + x - p.x, spot.z + z - p.z);
  };
  return { ...spot, rot: ([0, 1, 2, 3] as const).reduce((best, rot) => (far(rot) < far(best) ? rot : best)) };
}
