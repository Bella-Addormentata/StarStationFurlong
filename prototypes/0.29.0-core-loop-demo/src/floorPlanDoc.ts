/**
 * 🧱 Floor-plan doc — #66 S1 (door-slide), per brainstorming/floorplan-grid-plan.md
 *
 * One room-doc map `floorPlan` (furnitureDoc skeleton; T0 rebind):
 *   'meta'           → { v: 1 }
 *   `t:${i},${j}`    → TileRecord (seeded for forward-compat; S1 renders the
 *                      legacy square regardless — tiles activate in S3)
 *   `door:${DoorId}` → DoorPlacement { x, z } — the opening centre ON the
 *                      wall centerline, 0.5 m lattice.
 *
 * S1 CONSUMPTION MODEL — DELTAS, NOT ABSOLUTES: every anchor site (DOORS
 * walk targets, door 3D groups, vestibule/projection poses, exterior collars,
 * the north-door blocking zone) applies `placement − legacy` along the wall's
 * lateral axis to its own base value. Unmoved doors ⇒ delta 0 ⇒ bit-identical
 * legacy behavior (the plan's compatibility bar); the absolute derived
 * registry lands with S2's generation refactor.
 *
 * Gates (plan §6.2): owner-only UI on the write side; PAIRED doors cannot
 * move ("unpair first" — so #62 chain math never re-solves live); same-facing
 * slides only (a door's id IS its facing); 0.5 m lattice; clamped so the
 * opening + posts stay inside the wall run clear of corners.
 */

import * as Y from 'yjs';
import type { DoorId } from './doors';
import type { RoomShift } from './roomShift';
import {
  CUPOLA_WALLS,
  cupolaPlans,
  cupolaCornerClearance,
  clampOutOfCupolaCorners,
  type CupolaPlan,
  type CupolaWall,
} from './cupola';

export const DOOR_LATTICE = 0.5;
/** Legacy placements verbatim (doors.ts front points project onto the wall). */
export const LEGACY_PLACEMENTS: Record<DoorId, { x: number; z: number }> = {
  north: { x: 0, z: -6 },
  south: { x: 0, z: 6 },
  east: { x: 6, z: -0.5 },
  west: { x: -6, z: -0.5 },
};

/** The slide axis per facing: n/s doors slide in x, e/w doors slide in z. */
export function lateralOf(doorId: DoorId, p: { x: number; z: number }): number {
  return doorId === 'north' || doorId === 'south' ? p.x : p.z;
}

// ── 📐 Room dimensions (rectangular-rooms-plan.md — #66 R0) ──────────────────
// A room is a W×H rectangle of 6 m tiles, centred on the origin. Today's room
// is exactly 2×2 tiles (walls at ±6). `floorPlan.dims → { cols, rows }`; absent
// or malformed ⇒ default 2×2 (bit-identical legacy). Everything spatial derives
// from roomHalfExtents(): halfX = cols·3, halfZ = rows·3.
export const TILE_SIZE = 6;
export const ROOM_TILE_MIN = 1;
export const ROOM_TILE_MAX = 5; // envelope: up to 5×5 tiles = 30×30 m (owner ruling 2026-07-20)
/** The default room in tiles — 2×2 = today's 12×12 (halfX = halfZ = 6). */
export const DEFAULT_DIMS: RoomDims = { cols: 2, rows: 2 };

export interface RoomDims { cols: number; rows: number }

/** Shape guard for a stored size (peer writes). */
export function isRoomDims(v: unknown): v is RoomDims {
  if (typeof v !== 'object' || v === null) return false;
  const { cols, rows } = v as Partial<RoomDims>;
  return [cols, rows].every((n) => Number.isInteger(n) && n! >= ROOM_TILE_MIN && n! <= ROOM_TILE_MAX);
}

/** Cached half-extents in metres — read cheaply per-cell in the walkable bake;
 *  recomputed only when the floorPlan map changes (see recomputeRoomHalf). */
let roomHalf = { halfX: DEFAULT_DIMS.cols * TILE_SIZE / 2, halfZ: DEFAULT_DIMS.rows * TILE_SIZE / 2 };

const BASE_TILES = [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const;

let boundDoc: Y.Doc | null = null;
let planMap: Y.Map<unknown> | null = null;
/** The bound room's size as the station list has it (bindFloorPlan). */
let listedDims: RoomDims | null = null;
/** The bound room's state has arrived (roomPlanArrived). */
let planArrived = false;
/** How far the room's measure had moved when this page last looked (takeRoomShift). */
let shiftSeen: RoomShift = { x: 0, z: 0 };
const listeners = new Set<(mine: boolean) => void>();

function notify(mine: boolean): void {
  for (const l of [...listeners]) {
    try { l(mine); } catch (e) { console.error('[floorPlan] listener threw:', e); }
  }
}

function planChanged(mine = false): void {
  recomputeRoomHalf();
  notify(mine);
}

/** `listed`: the size the station list has for the room. It stands while the
 *  room can't say so itself: until its state arrives, and in a module robots
 *  built until its maker walks in and owns it. */
export function bindFloorPlan(doc: Y.Doc, listed?: RoomDims): void {
  boundDoc = doc;
  planMap = doc.getMap('floorPlan');
  planArrived = false;
  listedDims = isRoomDims(listed) ? { cols: listed.cols, rows: listed.rows } : null;
  shiftSeen = readMoved();
  planMap.observe((event) => planChanged(event.transaction.local));
  if (listedDims) doc.getMap('roomInfo').observe((event) => { if (event.keysChanged.has('owner')) planChanged(); });
  planChanged();
}

/** The state of the room of `doc` has arrived: what it doesn't say by now,
 *  nobody has said. */
export function roomPlanArrived(doc: Y.Doc): void {
  if (doc !== boundDoc || planArrived) return;
  planArrived = true;
  shiftSeen = readMoved();
  if (listedDims) planChanged();
}

/** Told of every change, and whether this game wrote it (`mine`). */
export function subscribeFloorPlan(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function docAlive(): boolean {
  return boundDoc !== null && !(boundDoc as { isDestroyed?: boolean }).isDestroyed && planMap !== null;
}

/** Idempotent (no-op once any tile key exists): meta + the 4 base tiles + the
 *  four LEGACY door placements verbatim, one transact. Called lazily at the
 *  first structure commit — existing docs never grow unprompted (plan §3.1).
 *  Also stamps the roomInfo.minClient advisory (plan §3.5 convention). */
export function seedFloorPlan(): void {
  if (!docAlive()) return;
  for (const key of planMap!.keys()) {
    if (typeof key === 'string' && key.startsWith('t:')) return; // already seeded
  }
  boundDoc!.transact(() => {
    planMap!.set('meta', { v: 1 });
    for (const [i, j] of BASE_TILES) planMap!.set(`t:${i},${j}`, {});
    for (const id of ['north', 'south', 'east', 'west'] as DoorId[]) {
      planMap!.set(`door:${id}`, { ...LEGACY_PLACEMENTS[id] });
    }
    const roomInfo = boundDoc!.getMap('roomInfo');
    if (!roomInfo.get('minClient')) roomInfo.set('minClient', '0.32.1');
  });
}

/** 🧱 #66 R1: the wall coordinate a door's opening sits on, DERIVED from the
 *  room size — n/s doors on the ±halfZ walls, e/w on the ±halfX walls. Default
 *  2×2 room ⇒ ±6, matching LEGACY_PLACEMENTS exactly. This replaces the S1
 *  hard-coded ±6 equality that silently reverted any door on a moved wall. */
function doorWallCoord(doorId: DoorId): number {
  const { halfX, halfZ } = roomHalfExtents();
  switch (doorId) {
    case 'north': return -halfZ;
    case 'south': return halfZ;
    case 'east': return halfX;
    case 'west': return -halfX;
  }
}

/** 🧱 #66 R1: the along-wall slide clamp for a door, derived from ITS wall's
 *  run — n/s doors slide in X (wall run 2·halfX), e/w in Z (run 2·halfZ). The
 *  opening + posts must stay clear of the corner (~2 m inset): ±4 in the
 *  default 2×2 room, ±1 on a wall one tile long. */
const DOOR_LATERAL_CLEARANCE = 2.0;
function doorLateralLimit(doorId: DoorId): number {
  return doorLateralLimitForWall(doorId === 'north' ? 'y-' : doorId === 'south' ? 'y+' : doorId === 'east' ? 'x+' : 'x-');
}

/** 🚪 #28 S6b (door editor): the same along-wall clamp keyed by WALL rather than
 *  a cardinal door id — a FREE door has no cardinal id, only its wall. n/s doors
 *  slide in X (run 2·halfX), e/w in Z (run 2·halfZ); opening + posts stay ~2 m
 *  clear of the corner. `half`: a room of another size than this one. */
export function doorLateralLimitForWall(
  wall: 'x+' | 'x-' | 'y+' | 'y-',
  { halfX, halfZ } = roomHalfExtents(),
): number {
  return Math.max(0, (wall === 'y-' || wall === 'y+' ? halfX : halfZ) - DOOR_LATERAL_CLEARANCE);
}

/** A door's default (un-slid) placement for the CURRENT room size: the derived
 *  wall coord plus the legacy lateral base. The read-side fallback — so an
 *  absent/malformed record degrades to THIS room's wall, not the old ±6. */
function defaultPlacement(doorId: DoorId): { x: number; z: number } {
  const legacy = LEGACY_PLACEMENTS[doorId];
  const wall = doorWallCoord(doorId);
  return doorId === 'north' || doorId === 'south'
    ? { x: legacy.x, z: wall }
    : { x: wall, z: legacy.z };
}

/**
 * 🚪 #91: the on-GRID lattice for a stored lateral. Stored values are
 * base-relative (delta = stored − legacy base), and a door's world centre is
 * `slotCentre + delta` — so a centre lands on an integer grid line exactly when
 * `stored − base` is an integer. For n/s the base is 0 (stored IS the centre);
 * for e/w the base is −0.5, so the on-grid stored values are the half-integers.
 * Note this parity depends only on the base, never on the active layout, so it
 * holds in the pairs layouts too.
 */
function snapStoredLateral(doorId: DoorId, lateral: number): number {
  const base = lateralOf(doorId, LEGACY_PLACEMENTS[doorId]);
  return Math.round(lateral - base) + base;
}

/** The same lattice, rounded TOWARD ZERO — for clamping. Snapping first and
 *  clamping second can land exactly ON the limit and off the lattice (the e/w
 *  lattice is the half-integers, the limit is a whole number); repairing that
 *  on read would then push it back OUT past the limit. Clamp inward instead. */
function clampStoredLateral(doorId: DoorId, lateral: number, limit: number): number {
  const base = lateralOf(doorId, LEGACY_PLACEMENTS[doorId]);
  if (lateral > limit) return Math.floor(limit - base) + base;
  if (lateral < -limit) return Math.ceil(-limit - base) + base;
  return lateral;
}

/** Owner UI: place a door's opening centre (lateral along its wall; the wall
 *  coordinate is pinned by the facing AND the room size). Snapped + clamped
 *  here as well as on read — write-side prevention, read-side repair. */
export function writeDoorPlacement(doorId: DoorId, lateral: number): void {
  if (!docAlive() || !Number.isFinite(lateral)) return;
  const snapped = snapStoredLateral(doorId, lateral);
  const limit = doorLateralLimit(doorId);
  const clamped = clampStoredLateral(doorId, snapped, limit);
  const wall = doorWallCoord(doorId);
  const p = doorId === 'north' || doorId === 'south'
    ? { x: clamped, z: wall }
    : { x: wall, z: clamped };
  boundDoc!.transact(() => {
    planMap!.set(`door:${doorId}`, p);
  });
}

/** Sanitized read of one door's placement (default when absent/malformed):
 *  finite, on the 0.5 lattice, within the lateral bound, wall coord exact. */
export function readDoorPlacement(doorId: DoorId): { x: number; z: number } {
  const fallback = defaultPlacement(doorId);
  if (!docAlive()) return fallback;
  const raw = planMap!.get(`door:${doorId}`) as Partial<{ x: number; z: number }> | undefined;
  if (!raw || typeof raw.x !== 'number' || typeof raw.z !== 'number'
    || !Number.isFinite(raw.x) || !Number.isFinite(raw.z)) return fallback;
  const northSouth = doorId === 'north' || doorId === 'south';
  const wall = northSouth ? raw.z : raw.x;
  const lateral = northSouth ? raw.x : raw.z;
  if (wall !== doorWallCoord(doorId)) return fallback;
  if (!Number.isFinite(lateral) || Math.abs(lateral) > doorLateralLimit(doorId)) return fallback;
  // 🚪 #91 READ-SIDE REPAIR: snap onto the on-grid lattice rather than trusting
  // whatever half-step the pre-#91 slider stored. A room authored before this
  // release keeps its doors — they just come back ON the grid line, without
  // needing a write (visitors have no write access to someone else's room).
  const repaired = clampStoredLateral(
    doorId,
    snapStoredLateral(doorId, lateral),
    doorLateralLimit(doorId),
  );
  if (repaired === lateral) return { ...raw } as { x: number; z: number };
  return northSouth ? { x: repaired, z: wall } : { x: wall, z: repaired };
}

/**
 * The S1 currency: per-door LATERAL DELTA from the legacy placement.
 * 0 everywhere ⇒ today's room, bit-identical.
 */
export function readDoorDeltas(): Record<DoorId, number> {
  const out = {} as Record<DoorId, number>;
  for (const id of ['north', 'south', 'east', 'west'] as DoorId[]) {
    out[id] = lateralOf(id, readDoorPlacement(id)) - lateralOf(id, LEGACY_PLACEMENTS[id]);
  }
  return out;
}

/**
 * 🚪 LEGACY READ ONLY — the retired slide store's residual value for a door.
 *
 * The `door:` keys used to be the live drag position for the four old door
 * ids, a SECOND position store beside the layout record. The fold (#18)
 * retired it: readAllDoorLayout adds this residue into a legacy-id record's
 * `lateral` at the read boundary, every consumer poses from the record alone,
 * and any NEW move writes the record and CLEARS this key. So this function's
 * only caller is the fold itself; when no pre-fold docs remain, it and the
 * `door:` keys delete together.
 */
export function doorSlideDelta(id: string): number {
  const deltas = readDoorDeltas() as Record<string, number | undefined>;
  return deltas[id] ?? 0;
}

/** 🚪 #18: a door's move now writes its RECORD; the old slide entry must go
 *  with it, or the read-boundary fold would re-add the stale slide on top of
 *  the freshly written absolute lateral and the door would jump. */
export function clearDoorSlide(doorId: string): void {
  if (!docAlive()) return;
  boundDoc!.transact(() => {
    planMap!.delete(`door:${doorId}`);
  });
}

// ── 📐 Room dimensions read/write ────────────────────────────────────────────

/** The room's size in tiles. Absent or malformed on EITHER axis ⇒ the whole
 *  thing falls back — a partially-written or hostile `dims` can never yield a
 *  lopsided room: to the station list's word while that stands
 *  (bindFloorPlan), else to DEFAULT_DIMS (2×2). */
export function readRoomDims(): RoomDims {
  if (!docAlive()) return { ...DEFAULT_DIMS };
  const raw = planMap!.get('dims');
  if (isRoomDims(raw)) return { cols: raw.cols, rows: raw.rows };
  const saysItself = planArrived && boundDoc!.getMap('roomInfo').has('owner');
  return { ...(listedDims && !saysItself ? listedDims : DEFAULT_DIMS) };
}

/** Cached half-extents in metres derived from the sanitized dims. Cheap enough
 *  to call per walkable-cell; the doc read happens only on recomputeRoomHalf. */
export function roomHalfExtents(): { halfX: number; halfZ: number } {
  return roomHalf;
}

function recomputeRoomHalf(): void {
  const { cols, rows } = readRoomDims();
  roomHalf = { halfX: cols * TILE_SIZE / 2, halfZ: rows * TILE_SIZE / 2 };
  roomCupolaPlan = OCTAGON_HULL ? cupolaPlans(roomHalf, readCupolaWalls()) : [];
}

// ── 🔭 Cupola end wall (cupola.ts) ───────────────────────────────────────────
// `floorPlan.cupola → { wall, walls? }`: which END walls are observation
// cupolas. Absent / malformed ⇒ none (every existing room, unchanged). A resize
// that turns an end into a side wall clears that end (writeRoomDims); a peer's
// invalid wall likewise renders plain.

/** The cupola is part of the octagon hull; the legacy flat-box room
 *  (`?octagon=0`) draws none, so it must not walk or place round one either.
 *  Same flag world.ts reads (no window under the unit tests ⇒ on). */
const OCTAGON_HULL =
  typeof window === 'undefined' || new URLSearchParams(window.location.search).get('octagon') !== '0';

/** Cached resolved cupolas for the current room size. */
let roomCupolaPlan: CupolaPlan[] = [];

/** The stored cupola walls, shape-guarded (peer data), or an empty list. */
export function readCupolaWalls(): CupolaWall[] {
  if (!docAlive()) return [];
  const raw = planMap!.get('cupola') as { wall?: unknown; walls?: unknown } | undefined;
  if (!raw || typeof raw !== 'object') return [];
  const isWall = (w: unknown): w is CupolaWall => typeof w === 'string' && CUPOLA_WALLS.includes(w as CupolaWall);
  // Both ends: exactly the two ends of one axis, with `wall` naming the first
  // (cupolaRecord). Anything else falls back to `wall` alone, which is what
  // an older build draws, so the two never disagree about a peer's record.
  const walls = raw.walls;
  if (
    Array.isArray(walls) && walls.length === 2 && isWall(walls[0]) && isWall(walls[1]) &&
    walls[0] !== walls[1] && walls[0][0] === walls[1][0] && (raw.wall === undefined || raw.wall === walls[0])
  ) {
    return [walls[0], walls[1]];
  }
  return isWall(raw.wall) ? [raw.wall] : [];
}

/** 🔭 The stored cupola walls that are end walls at the room's current size:
 *  the ones the hull draws (a dormant one, left by a racing resize, is not). */
export function endCupolaWalls(): CupolaWall[] {
  return readCupolaWalls().filter((wall) => cupolaPlans(roomHalf, wall).length > 0);
}

/** Legacy single-wall reader; new code should use readCupolaWalls. */
export function readCupolaWall(): CupolaWall | null {
  return readCupolaWalls()[0] ?? null;
}

/** Owner UI: set the room's cupola ends. The editor gates end walls and
 *  conflicts before writing. */
export function writeCupolaWalls(walls: readonly CupolaWall[]): void {
  if (!docAlive()) return;
  const valid = [...new Set(walls)].filter((wall) => CUPOLA_WALLS.includes(wall));
  boundDoc!.transact(() => {
    if (valid.length === 0) planMap!.delete('cupola');
    else planMap!.set('cupola', cupolaRecord(valid));
  });
}

/** The stored shape: `{ wall }` for one end; both ends also keep `wall` (the
 *  first) beside `walls`, so an older build still draws one of them. */
function cupolaRecord(walls: readonly CupolaWall[]): { wall: CupolaWall; walls?: CupolaWall[] } {
  return walls.length === 1 ? { wall: walls[0] } : { wall: walls[0], walls: [...walls] };
}

/** Legacy single-wall writer; new code should use writeCupolaWalls. */
export function writeCupolaWall(wall: CupolaWall | null): void {
  writeCupolaWalls(wall === null ? [] : [wall]);
}

/** The current room's cupolas resolved against its size. Cached — cheap enough
 *  for the per-cell walkable bake and the per-frame move clamps. */
export function roomCupolas(): CupolaPlan[] {
  return roomCupolaPlan;
}

/** Legacy single-cupola reader; new code should use roomCupolas. */
export function roomCupola(): CupolaPlan | null {
  return roomCupolaPlan[0] ?? null;
}

/** True when a plan point is walkable floor as far as the room's SHAPE goes:
 *  inside the walkable box and clear of any cupola's cut corners, with the
 *  same WALL_CLEARANCE. (Furniture is the obstacle map's business.) */
export function insideRoomWalk(x: number, z: number): boolean {
  const { boundX, boundZ } = roomWalkBounds();
  if (Math.abs(x) > boundX || Math.abs(z) > boundZ) return false;
  return roomCupolaPlan.every((plan) => cupolaCornerClearance(plan, x, z) >= WALL_CLEARANCE);
}

/** Clamp a plan point onto the walkable floor: the walkable box, then out of
 *  a cupola's cut corners (sliding along the glass). `half`, `cupolas`: a room
 *  of another shape than this one. */
export function clampToRoomWalk(x: number, z: number, half = roomHalf, cupolas: readonly CupolaPlan[] = roomCupolaPlan): { x: number; z: number } {
  const [boundX, boundZ] = [half.halfX - WALL_CLEARANCE, half.halfZ - WALL_CLEARANCE];
  const cx = Math.max(-boundX, Math.min(boundX, x));
  const cz = Math.max(-boundZ, Math.min(boundZ, z));
  let point = { x: cx, z: cz };
  for (let pass = 0; pass < cupolas.length; pass++) {
    for (const plan of cupolas) point = clampOutOfCupolaCorners(plan, point.x, point.z, WALL_CLEARANCE);
  }
  return point;
}

/**
 * 🧍 Clearance the AVATAR keeps from each wall plane, in metres — the one
 * number that decides how much of the rendered floor is actually WALKABLE.
 * Furniture placement is a separate and deliberately tighter number:
 * roomPlaceBounds() below stays at 1 m and this constant does not touch it.
 *
 * It replaces five call sites that each re-derived their own wall margin, at
 * three different values: the A* grid bake and computeReachable at half−1.0
 * (pathfinding), the player and NPC movement clamps at half−0.8 (player.ts,
 * npc.ts), and the first-person door threshold at half−0.85 (world.ts).
 * At 0.5 m cell centres the old grid bound put the outermost WALKABLE cell at
 * ±(half−1.25) while the floor mesh, the click plane and the edit grid all
 * render out to ±half — so the entire outer ring of grid tiles was drawn,
 * clickable-looking, and permanently dead. 0.5 m opens that ring: the
 * outermost cell centre lands at ±(half−0.75) and the room reads as one floor.
 *
 * 0.5 is safe against the shell: the octagon hull's vertical side walls and
 * end-cap wall bands are zero-thickness planes standing at exactly ±half from
 * y=0 to wallHeight (hullSection.computeOctagonProfile — the 45° chamfers are
 * roof and basement, above and below the avatar), so half a metre is pure
 * clearance at body height. Door frames sit in the wall plane and their
 * threshold plates are floor-flush.
 */
export const WALL_CLEARANCE = 0.5;

/**
 * The WALKABLE box: WALL_CLEARANCE inside each wall, per axis. Shared by the
 * A* grid bake (pathfinding), the manual-movement clamps (player, npc) and the
 * first-person door threshold (world), so those can never drift apart again.
 * Default 2×2 room ⇒ {6,6} ⇒ ±5.5.
 */
export function roomWalkBounds(): { boundX: number; boundZ: number } {
  const { halfX, halfZ } = roomHalf;
  return { boundX: halfX - WALL_CLEARANCE, boundZ: halfZ - WALL_CLEARANCE };
}

/**
 * The PLACEMENT box for EXTENT-LESS furniture origins — deliberately 1 m inside
 * each wall, i.e. a half metre tighter than the walkable box.
 *
 * 🧱 Pieces WITH a footprint no longer use it: their AABB is their real extent,
 * so editMode.validatePlacement lets it reach the wall line itself, and the
 * squares along the walls take furniture like any other (with this box they
 * were all refused). That check also keeps footprints out of doorway bands and
 * off hung wall panels, which this 1 m band used to do implicitly.
 *
 * Widening THIS box (to the walkable box or the wall) would break things:
 *  - it breaks the EXTENT-LESS kinds (footprint: null — rugs, cherry
 *    trees, wall decor), which are bounds-checked at their ORIGIN POINT with no
 *    AABB to catch their real size. Wall-hung photo decor documents its
 *    dependence on this exact number (see PhotoDecorSpec.zOff in furniture.ts:
 *    a 0.95 m reach parks the plane on the wall face only because the origin is
 *    clamped ≥1 m inside), and a rug or a tree canopy dropped at ±5.5 punches
 *    through the hull;
 *  - the door editor reserves a 1.0 m band into the room from each wall
 *    (doorOpeningAabb) and refuses doors whose band hits furniture — but the
 *    reverse test does not exist for extent-less items, since itemAabb returns
 *    null for them. A tree dropped at the wall would sit inside the sliding
 *    door leaves with no validator able to see it.
 */
export function roomPlaceBounds(): { boundX: number; boundZ: number } {
  const { halfX, halfZ } = roomHalf;
  return { boundX: halfX - 1.0, boundZ: halfZ - 1.0 };
}

/** Owner UI: set the room's rectangular size in 6 m tiles. Sanitized here as
 *  well as on read. Bumps meta.v→2 + minClient so a pre-rectangle client that
 *  loads a resized room is warned (it would render the legacy 2×2 walls). */
export function writeRoomDims(cols: number, rows: number): void {
  if (!docAlive() || !isRoomDims({ cols, rows })) return;
  boundDoc!.transact(() => {
    // 🔭 A resize that makes the cupola wall a SIDE wall ends the cupola —
    // kept dormant, it could come back over doors or windows placed on that
    // wall meanwhile, none of which validateCupolaWall ever saw. One already
    // dormant before this resize (a peer set it while another resized) is
    // just as stale, so it goes too.
    const currentCupolas = readCupolaWalls();
    const nextHalf = { halfX: cols * TILE_SIZE / 2, halfZ: rows * TILE_SIZE / 2 };
    const nextCupolas = currentCupolas.filter((wall) =>
      cupolaPlans(roomHalfExtents(), wall).length > 0 && cupolaPlans(nextHalf, wall).length > 0,
    );
    if (nextCupolas.length !== currentCupolas.length) {
      if (nextCupolas.length) {
        planMap!.set('cupola', cupolaRecord(nextCupolas));
      } else {
        planMap!.delete('cupola');
      }
    }
    planMap!.set('dims', { cols, rows });
    const nonDefault = cols !== DEFAULT_DIMS.cols || rows !== DEFAULT_DIMS.rows;
    if (nonDefault) {
      planMap!.set('meta', { v: 2 });
      const roomInfo = boundDoc!.getMap('roomInfo');
      roomInfo.set('minClient', '0.32.36');
    }
  });
}

// ── ↔️ The room's measure ────────────────────────────────────────────────────
// Every place in a room is measured from its module's middle. A module made
// longer or shorter at one end has its middle somewhere else, and everything
// in the room gets new numbers in the same transaction (moduleLengthDoc.ts).
// `floorPlan.moved → { x, z }` is the sum of all of that so far: a game with
// the room on its screen tells by it that nothing was moved about.
//
// Whoever has not heard of the last change still puts things down by the old
// numbers. So the record of a place keeps the sum and the room's size it goes
// by (`measure`), and is read as much further on as the sum has grown since.
// One that keeps none, an older game's, stands as it is.

type Measure = RoomShift & RoomDims;

const MAX_MOVED = 1e6;

function asShift(raw: unknown): RoomShift | null {
  const { x, z } = (raw ?? {}) as Partial<RoomShift>;
  return [x, z].every((v) => typeof v === 'number' && Math.abs(v) <= MAX_MOVED) ? { x: x!, z: z! } : null;
}

/** How far the measure of the room of `doc` has moved so far. */
function movedIn(doc: Y.Doc): RoomShift {
  return asShift(doc.getMap('floorPlan').get('moved')) ?? { x: 0, z: 0 };
}

const readMoved = (): RoomShift => (docAlive() ? movedIn(boundDoc!) : { x: 0, z: 0 });

function measureOf(doc: Y.Doc): Measure {
  const dims = doc === boundDoc ? readRoomDims() : doc.getMap('floorPlan').get('dims');
  const { cols, rows } = isRoomDims(dims) ? dims : DEFAULT_DIMS;
  return { ...movedIn(doc), cols, rows };
}

/** The record of a place in the room of `doc`, as the doc is to keep it. A
 *  game that waits for the room's state can't tell its measure yet. */
export function withMeasure<T extends object>(doc: Y.Doc, place: T): T & { measure?: Measure } {
  return doc === boundDoc && !planArrived ? place : { ...place, measure: measureOf(doc) };
}

/** The record of a place that the room of `doc` keeps, in the numbers the room
 *  has now. `move`: how a place of its kind moves along (roomShift.ts), in a
 *  room that had the size `was` and has the size `is`. */
export function placeNow<T extends object>(
  doc: Y.Doc, kept: T, move: (place: T, by: RoomShift, was: RoomDims, is: RoomDims) => T,
): T {
  const { measure, ...rest } = kept as T & { measure?: unknown };
  const place = rest as unknown as T;
  const moved = asShift(measure);
  if (!moved || !isRoomDims(measure)) return place;
  const now = measureOf(doc);
  const by = { x: now.x - moved.x, z: now.z - moved.z };
  const same = by.x === 0 && by.z === 0 && now.cols === measure.cols && now.rows === measure.rows;
  return same ? place : move(place, by, measure, now);
}

/** Where along `wall` a door of this room, now at `lateral`, was before the
 *  module was first made longer or shorter: the records of other rooms may
 *  still have it there. */
export function lateralBefore(wall: 'x+' | 'x-' | 'y+' | 'y-', lateral: number): number {
  const { x, z } = readMoved();
  return lateral - (wall[0] === 'x' ? z : x);
}

/** Give the room another length: its size, and by how much what stays where it
 *  is moves in the room's measure. First of all that is written, so whoever
 *  hears of the rest measures it in the new room. */
export function writeRoomLength({ cols, rows }: RoomDims, by: RoomShift): void {
  if (!docAlive()) return;
  const was = readMoved();
  boundDoc!.transact(() => {
    writeRoomDims(cols, rows);
    planMap!.set('moved', { x: was.x + by.x, z: was.z + by.z });
  });
}

/** By how much the room's measure moved since this was last asked, or null:
 *  what a game has on its screen moves along (World.followRoomShift). Whoever
 *  asks first has it. What a room's state says as it arrives is how it is, and
 *  no change. The room's new size counts from here on, whichever of its maps
 *  the page hears of first. */
export function takeRoomShift(): RoomShift | null {
  const now = readMoved();
  const by = { x: now.x - shiftSeen.x, z: now.z - shiftSeen.z };
  if (by.x === 0 && by.z === 0) return null;
  shiftSeen = now;
  recomputeRoomHalf();
  return planArrived ? by : null;
}
