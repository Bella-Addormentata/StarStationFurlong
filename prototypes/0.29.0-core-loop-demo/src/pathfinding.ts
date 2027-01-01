/**
 * Pathfinding — A* with 8-directional movement
 *
 * Grid coordinates map to world space via:
 *   worldX = (gridCol - GRID_HALF) * CELL_SIZE
 *   worldZ = (gridRow - GRID_HALF) * CELL_SIZE
 *
 * Movement costs:
 *   straight step  = 1.0
 *   diagonal step  = √2 ≈ 1.414
 *
 * The obstacle map is derived from the same AABB list used for collision
 * resolution so pathfinding never routes the player through furniture. A
 * player's own walk is planned with the width of their body too (planWalk).
 */

import { OBSTACLES, PLAYER_R, playerFitsAt, resolveObstacles } from './obstacles';
import type { Box } from './obstacles';
import { clampToRoomWalk, insideRoomWalk, roomWalkBounds, ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';

// ── Grid constants ────────────────────────────────────────────────────────────
/** World-space size of each grid cell (metres) */
export const CELL_SIZE = 0.5;
/** The grid is SQUARE and static — sized once to cover the largest room the
 *  envelope allows (ROOM_TILE_MAX tiles ⇒ ±MAX_HALF m walls), plus a cell of
 *  margin, so `GRID_HALF`-as-origin-offset and the `r·GRID_SIZE+c` key math
 *  stay valid on both axes for any room up to the limit. Cells outside the
 *  CURRENT room's walkable box are simply baked blocked (see rebakeWalkableGrid).
 *  Default 2×2 room: only the ±5.5 cells are walkable, so A* cost is unchanged. */
const MAX_HALF = (ROOM_TILE_MAX * TILE_SIZE) / 2; // 15 m at 5×5 tiles
/** Number of cells along each axis (covers ±(MAX_HALF+1) m, rounded to even). */
export const GRID_SIZE = 2 * Math.ceil((MAX_HALF + 1) / CELL_SIZE);
/** Half-extent used to convert between grid and world coordinates */
export const GRID_HALF = GRID_SIZE / 2;

// ── Obstacle AABBs (world-space, imported from shared obstacles module) ────────
// Same boxes used by the player collision resolver, so the pathfinder
// never routes the player through furniture it would collide with.

// ── Pre-baked walkable grid ────────────────────────────────────────────────────
/**
 * walkable[row][col] === true  → cell centre is free of obstacles.
 * Baked once at module load; call rebakeWalkableGrid() again whenever
 * OBSTACLES changes (rows are refilled in place, so existing references to
 * the array stay valid).
 */
export const walkable: boolean[][] = [];

/**
 * 🤖 robotClear[row][col] === true → walkable AND all 8 neighbours walkable.
 * The grid only checks cell CENTRES, so a walker on a cell beside a table has
 * its middle just 0.25 m from the table edge — fine for the fox (it has its
 * own collision resolver), but a robot (≈0.35 m wide each side, no collision)
 * following that route visibly walks into the table. Robots plan on this
 * grid so they keep a cell of floor between themselves and any furniture,
 * game or wall. Rebaked together with `walkable`.
 */
export const robotClear: boolean[][] = [];

/** Re-bake the walkable grid from the current OBSTACLES list, in place. */
/** Bumped on every rebake — anything holding a planned path (a robot on
 *  its way somewhere) re-plans when this changes, so furniture dropped onto
 *  the route is walked round, not through (Copilot review, PR #169). */
let gridRevision = 0;
export function walkableGridRevision(): number {
  return gridRevision;
}

export function rebakeWalkableGrid(): void {
  gridRevision++;
  // Walkable box = WALL_CLEARANCE inside each wall, per axis (floorPlanDoc —
  // the shared source the player/npc clamps and the placement gate also read).
  // Default 2×2 room: half=6 ⇒ ±5.5, so the outermost cell centres (±5.25)
  // are walkable and the floor's outer ring is no longer dead space.
  for (let row = 0; row < GRID_SIZE; row++) {
    const cells = walkable[row] ?? (walkable[row] = []);
    for (let col = 0; col < GRID_SIZE; col++) {
      const wx = (col - GRID_HALF + 0.5) * CELL_SIZE;
      const wz = (row - GRID_HALF + 0.5) * CELL_SIZE;
      let blocked = false;
      for (const b of OBSTACLES) {
        if (wx > b.x0 && wx < b.x1 && wz > b.z0 && wz < b.z1) {
          blocked = true;
          break;
        }
      }
      // Also mark cells outside the walkable room boundary as blocked — the
      // box, and (🔭) a cupola's cut corners (floorPlanDoc.insideRoomWalk).
      if (!insideRoomWalk(wx, wz)) blocked = true;
      cells[col] = !blocked;
    }
  }
  for (let row = 0; row < GRID_SIZE; row++) {
    const clear = robotClear[row] ?? (robotClear[row] = []);
    for (let col = 0; col < GRID_SIZE; col++) {
      let ok = walkable[row][col];
      for (let dr = -1; ok && dr <= 1; dr++) {
        for (let dc = -1; ok && dc <= 1; dc++) {
          if (!walkable[row + dr]?.[col + dc]) ok = false;
        }
      }
      clear[col] = ok;
    }
  }
}

rebakeWalkableGrid();

// ── Coordinate conversions ────────────────────────────────────────────────────
/** Convert a world coordinate to the nearest grid column index. */
export function worldToCol(wx: number): number {
  return Math.floor(wx / CELL_SIZE + GRID_HALF);
}

/** Convert a world coordinate to the nearest grid row index. */
export function worldToRow(wz: number): number {
  return Math.floor(wz / CELL_SIZE + GRID_HALF);
}

/** Convert a grid column to its world-space X centre. */
export function colToWorld(col: number): number {
  return (col - GRID_HALF + 0.5) * CELL_SIZE;
}

/** Convert a grid row to its world-space Z centre. */
export function rowToWorld(row: number): number {
  return (row - GRID_HALF + 0.5) * CELL_SIZE;
}

/**
 * Nearest walkable cell to a WORLD point, searched in expanding Chebyshev
 * rings (ring 0 = the cell itself), returned as a world-space centre — or
 * null if nothing is walkable within `maxRing`. The one grid-snap primitive
 * (🏋️ the coach stage uses it; world.ts's older inline scans can migrate).
 */
export function nearestWalkableCell(
  wx: number,
  wz: number,
  maxRing: number,
  grid: boolean[][] = walkable,
): { x: number; z: number } | null {
  const r0 = worldToRow(wz);
  const c0 = worldToCol(wx);
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        if (grid[r0 + dr]?.[c0 + dc]) {
          return { x: colToWorld(c0 + dc), z: rowToWorld(r0 + dr) };
        }
      }
    }
  }
  return null;
}

/** How near a cell's centre a walker on a path takes it as reached, and
 *  steps onto it (player.ts). */
export const CELL_REACHED = 0.18;
/** The same for the exact spot a walk ends at. */
const GOAL_REACHED = 0.06;

/**
 * 🧍 Whether a walk can end right at (x, z). A free cell is not enough: the
 * walker goes with collisions on, and where the boxes round the spot hold
 * them off it, they would go on trying for good.
 */
export function walkCanEndAt(x: number, z: number): boolean {
  const row = worldToRow(z);
  const col = worldToCol(x);
  return walkable[row]?.[col] === true && endsAt(x, z);
}

function endsAt(x: number, z: number, boxes?: readonly Box[]): boolean {
  const held = resolveObstacles(x, z, boxes);
  // A centimetre to spare: right at that distance is not there yet.
  return Math.hypot(held.x - x, held.z - z) < (atCellCentre(x, z) ? CELL_REACHED : GOAL_REACHED) - 0.01;
}

/** 📐 The same in a room where these are all that one bumps into, as it is not yet: where a walk could end, and whether the cell there is free at all. */
export function walksAround(boxes: readonly Box[]): { canEndAt(x: number, z: number): boolean; isFree(x: number, z: number): boolean } {
  const isFree = (x: number, z: number): boolean => {
    const [cx, cz] = [colToWorld(worldToCol(x)), rowToWorld(worldToRow(z))];
    return insideRoomWalk(cx, cz) && !boxes.some((b) => cx > b.x0 && cx < b.x1 && cz > b.z0 && cz < b.z1);
  };
  return { isFree, canEndAt: (x, z) => isFree(x, z) && endsAt(x, z, boxes) };
}

const atCellCentre = (x: number, z: number): boolean =>
  x === colToWorld(worldToCol(x)) && z === rowToWorld(worldToRow(z));

/**
 * 🚪 Where to stand for something used from (wx, wz), a door's front: right
 * there when a walk can end there, or else at the nearest cell centre within
 * `reach` metres where one can, best of all one with room for the whole
 * player. Null when furniture leaves none.
 */
export function nearestStand(wx: number, wz: number, reach: number): { x: number; z: number } | null {
  if (walkCanEndAt(wx, wz)) return { x: wx, z: wz };
  const r0 = worldToRow(wz);
  const c0 = worldToCol(wx);
  const ring = Math.ceil(reach / CELL_SIZE);
  let roomy: { x: number; z: number; d: number } | null = null;
  let tight: { x: number; z: number; d: number } | null = null;
  for (let dr = -ring; dr <= ring; dr++) {
    for (let dc = -ring; dc <= ring; dc++) {
      const x = colToWorld(c0 + dc);
      const z = rowToWorld(r0 + dr);
      const d = Math.hypot(x - wx, z - wz);
      if (d > reach || !walkCanEndAt(x, z)) continue;
      if (!tight || d < tight.d) tight = { x, z, d };
      if ((!roomy || d < roomy.d) && playerFitsAt(x, z)) roomy = { x, z, d };
    }
  }
  const best = roomy ?? tight;
  return best && { x: best.x, z: best.z };
}

/**
 * Like nearestWalkableCell, but the cell must also be A*-REACHABLE from
 * `from`: a walkable cell isn't necessarily reachable (a furniture partition
 * can isolate an open patch), and a walker handed such a goal falls back to a
 * straight line through the obstruction. The start is snapped to solid ground
 * first — a bot on its dock or a fox in the vat stands on a non-walkable cell,
 * and findPath from there is spuriously empty. The start cell itself counts
 * as reachable. One A* per candidate ring cell: call it per decision, not per
 * frame.
 */
export function nearestReachableCell(
  wx: number,
  wz: number,
  maxRing: number,
  from: { x: number; z: number },
  grid: boolean[][] = walkable,
): { x: number; z: number } | null {
  const start = nearestWalkableCell(from.x, from.z, 3, grid);
  if (!start) return null;
  const sr = worldToRow(start.z);
  const sc = worldToCol(start.x);
  const r0 = worldToRow(wz);
  const c0 = worldToCol(wx);
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const r = r0 + dr;
        const c = c0 + dc;
        if (!grid[r]?.[c]) continue;
        if ((r === sr && c === sc) || findPath(sr, sc, r, c, grid).length > 0) {
          return { x: colToWorld(c), z: rowToWorld(r) };
        }
      }
    }
  }
  return null;
}

/**
 * 🤖 The cell of `grid` reachable from the cell at `from` (by the same
 * 8-way, no-corner-cut moves as findPath) whose centre is nearest the WORLD
 * point (wx,wz), or null when `from` isn't on the grid. One flood fill, so
 * it answers "as close as I can get" even when the goal sits in a different
 * floor patch far away — robots use it when furniture covers their goal.
 */
export function nearestReachableOnGrid(
  wx: number,
  wz: number,
  from: { x: number; z: number },
  grid: boolean[][],
): { x: number; z: number } | null {
  const sr = worldToRow(from.z);
  const sc = worldToCol(from.x);
  if (!grid[sr]?.[sc]) return null;
  const seen = new Set<number>([sr * GRID_SIZE + sc]);
  const queue: Array<[number, number]> = [[sr, sc]];
  let best = { r: sr, c: sc, d: Math.hypot(colToWorld(sc) - wx, rowToWorld(sr) - wz) };
  for (let i = 0; i < queue.length; i++) {
    const [r, c] = queue[i];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!grid[nr]?.[nc]) continue;
        if (dr !== 0 && dc !== 0 && (!grid[r + dr]?.[c] || !grid[r]?.[c + dc])) continue;
        const k = nr * GRID_SIZE + nc;
        if (seen.has(k)) continue;
        seen.add(k);
        queue.push([nr, nc]);
        const d = Math.hypot(colToWorld(nc) - wx, rowToWorld(nr) - wz);
        if (d < best.d) best = { r: nr, c: nc, d };
      }
    }
  }
  return { x: colToWorld(best.c), z: rowToWorld(best.r) };
}

/** 🤖 How far a robot's body reaches from its centre (the ×1.4 waiter). */
export const ROBOT_RADIUS = 0.35;

/**
 * 🤖 True when a robot centred at (x,z) touches no furniture, game or wall:
 * at least ROBOT_RADIUS from every obstacle box and inside the room's walk
 * box. Robot-clear cells guarantee this at their centres only; swerves and
 * the serve step-back move off centres, so they check the body itself.
 */
export function robotFits(x: number, z: number): boolean {
  if (!insideRoomWalk(x, z)) return false;
  for (const b of OBSTACLES) {
    const dx = Math.max(b.x0 - x, 0, x - b.x1);
    const dz = Math.max(b.z0 - z, 0, z - b.z1);
    if (dx * dx + dz * dz < ROBOT_RADIUS * ROBOT_RADIUS) return false;
  }
  return true;
}

/** 🤖 True when (x,z) lies inside any obstacle box (exact geometry, not
 *  cell centres). */
export function insideObstacle(x: number, z: number): boolean {
  for (const b of OBSTACLES) {
    if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return true;
  }
  return false;
}

/**
 * 🤖 Every cell of `grid` reachable from the cell at `from` (same moves as
 * findPath), as keys `row * GRID_SIZE + col`; empty when `from` isn't on it.
 */
export function reachableCells(from: { x: number; z: number }, grid: boolean[][]): Set<number> {
  const seen = new Set<number>();
  nearestReachableMatching(from, grid, (r, c) => {
    seen.add(r * GRID_SIZE + c);
    return false;
  });
  return seen;
}

/**
 * 🤖 Nearest cell (by walking distance over `grid`, same moves as findPath)
 * from the cell at `from` that satisfies `match`, with the route to it, or
 * null when none is reachable. Robots use it to step off cramped floor onto
 * clear floor without cutting across a table to get there.
 */
export function nearestReachableMatching(
  from: { x: number; z: number },
  grid: boolean[][],
  match: (row: number, col: number) => boolean,
): { cell: { x: number; z: number }; path: Array<{ x: number; z: number }> } | null {
  const sr = worldToRow(from.z);
  const sc = worldToCol(from.x);
  if (!grid[sr]?.[sc]) return null;
  const parent = new Map<number, number>([[sr * GRID_SIZE + sc, -1]]);
  const queue: Array<[number, number]> = [[sr, sc]];
  for (let i = 0; i < queue.length; i++) {
    const [r, c] = queue[i];
    if (match(r, c)) {
      const path: Array<{ x: number; z: number }> = [];
      for (let k = r * GRID_SIZE + c; k !== sr * GRID_SIZE + sc; k = parent.get(k)!) {
        path.unshift({ x: colToWorld(k % GRID_SIZE), z: rowToWorld(Math.floor(k / GRID_SIZE)) });
      }
      return { cell: { x: colToWorld(c), z: rowToWorld(r) }, path };
    }
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!grid[nr]?.[nc]) continue;
        if (dr !== 0 && dc !== 0 && (!grid[r + dr]?.[c] || !grid[r]?.[c + dc])) continue;
        const k = nr * GRID_SIZE + nc;
        if (parent.has(k)) continue;
        parent.set(k, r * GRID_SIZE + c);
        queue.push([nr, nc]);
      }
    }
  }
  return null;
}

/**
 * 🤖 Where a robot standing ON furniture (its dock) steps off to: the nearest
 * walkable cell within `maxRing` whose straight line from (wx,wz) crosses
 * only walkable floor or the furniture the robot is standing on — never a
 * neighbouring table. Null when there is no such cell.
 */
export function stepOffFurniture(
  wx: number,
  wz: number,
  maxRing: number,
): { x: number; z: number } | null {
  const under = OBSTACLES.filter((b) => wx > b.x0 && wx < b.x1 && wz > b.z0 && wz < b.z1);
  const r0 = worldToRow(wz);
  const c0 = worldToCol(wx);
  const candidates: Array<{ x: number; z: number; d: number }> = [];
  for (let dr = -maxRing; dr <= maxRing; dr++) {
    for (let dc = -maxRing; dc <= maxRing; dc++) {
      if (!walkable[r0 + dr]?.[c0 + dc]) continue;
      const x = colToWorld(c0 + dc);
      const z = rowToWorld(r0 + dr);
      candidates.push({ x, z, d: Math.hypot(x - wx, z - wz) });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  // Cells are judged by their centre, so a walkable cell can still hold the
  // corner of a neighbouring table: check the furniture itself too.
  const inside = (b: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): boolean =>
    x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
  const ok = (x: number, z: number): boolean =>
    under.some((b) => inside(b, x, z)) ||
    (walkable[worldToRow(z)]?.[worldToCol(x)] === true && !OBSTACLES.some((b) => inside(b, x, z)));
  for (const c of candidates) {
    const n = Math.max(1, Math.ceil(c.d / 0.1));
    let free = true;
    for (let i = 1; i <= n && free; i++) {
      free = ok(wx + ((c.x - wx) * i) / n, wz + ((c.z - wz) * i) / n);
    }
    if (free) return { x: c.x, z: c.z };
  }
  return null;
}

// ── A* implementation ─────────────────────────────────────────────────────────
interface Node {
  row: number;
  col: number;
  g: number;   // cost from start
  h: number;   // heuristic estimate to goal
  f: number;   // g + h
  parent: Node | null;
}

const SQRT2 = Math.SQRT2;

/** Octile distance heuristic — admissible for 8-directional grids. */
function octile(dr: number, dc: number): number {
  const mn = Math.min(dr, dc);
  const mx = Math.max(dr, dc);
  return SQRT2 * mn + (mx - mn);
}

/**
 * Run A* from (startRow, startCol) to (goalRow, goalCol).
 * Returns an ordered array of world-space waypoints [{ x, z }, …] from the
 * first step after the start position up to and including the goal, or an
 * empty array when no path exists. `grid` is the walk grid to plan on
 * (robots pass `robotClear`). `stepExtra` adds to what the step from one cell
 * to its neighbour costs (planWalk).
 */
export function findPath(
  startRow: number, startCol: number,
  goalRow:  number, goalCol:  number,
  grid: boolean[][] = walkable,
  stepExtra?: (row: number, col: number, toRow: number, toCol: number) => number,
): Array<{ x: number; z: number }> {
  // Clamp goal to grid bounds
  goalRow  = Math.max(0, Math.min(GRID_SIZE - 1, goalRow));
  goalCol  = Math.max(0, Math.min(GRID_SIZE - 1, goalCol));
  startRow = Math.max(0, Math.min(GRID_SIZE - 1, startRow));
  startCol = Math.max(0, Math.min(GRID_SIZE - 1, startCol));

  if (!grid[goalRow][goalCol]) return [];
  if (startRow === goalRow && startCol === goalCol) return [];

  const key = (r: number, c: number) => r * GRID_SIZE + c;

  const openSet  = new Map<number, Node>();
  const closedSet = new Set<number>();

  const startNode: Node = {
    row: startRow, col: startCol,
    g: 0,
    h: octile(Math.abs(goalRow - startRow), Math.abs(goalCol - startCol)),
    f: 0,
    parent: null,
  };
  startNode.f = startNode.g + startNode.h;
  openSet.set(key(startRow, startCol), startNode);

  // 8-directional neighbours
  const dirs = [
    [-1,  0, 1      ], [ 1,  0, 1      ], [ 0, -1, 1      ], [ 0,  1, 1      ],
    [-1, -1, SQRT2  ], [-1,  1, SQRT2  ], [ 1, -1, SQRT2  ], [ 1,  1, SQRT2  ],
  ] as const;

  while (openSet.size > 0) {
    // Find node with lowest f in open set
    let current: Node | null = null;
    for (const node of openSet.values()) {
      if (!current || node.f < current.f) current = node;
    }
    if (!current) break;

    const ck = key(current.row, current.col);
    openSet.delete(ck);
    closedSet.add(ck);

    // Goal reached — reconstruct path
    if (current.row === goalRow && current.col === goalCol) {
      const path: Array<{ x: number; z: number }> = [];
      let n: Node | null = current;
      while (n && (n.row !== startRow || n.col !== startCol)) {
        path.unshift({ x: colToWorld(n.col), z: rowToWorld(n.row) });
        n = n.parent;
      }
      return path;
    }

    for (const [dr, dc, cost] of dirs) {
      const nr = current.row + dr;
      const nc = current.col + dc;
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
      if (!grid[nr][nc]) continue;

      // For diagonal moves, require both cardinal neighbours to be walkable
      // (prevents cutting through obstacle corners)
      if (dr !== 0 && dc !== 0) {
        if (!grid[current.row + dr][current.col] ||
            !grid[current.row][current.col + dc]) continue;
      }

      const nk = key(nr, nc);
      if (closedSet.has(nk)) continue;

      const existing = openSet.get(nk);
      if (existing && current.g + cost >= existing.g) continue;

      const tentativeG = current.g + cost + (stepExtra?.(current.row, current.col, nr, nc) ?? 0);
      if (existing && tentativeG >= existing.g) continue;

      const h = octile(Math.abs(goalRow - nr), Math.abs(goalCol - nc));
      const node: Node = {
        row: nr, col: nc,
        g: tentativeG,
        h,
        f: tentativeG + h,
        parent: current,
      };

      openSet.set(nk, node);
    }
  }

  return []; // no path found
}

// ── The player's walk ─────────────────────────────────────────────────────────
// The grid above looks at cell centres against the raw boxes; a player's body
// is held PLAYER_R off every box. So a route over free cells can lead past an
// armchair where the body can't follow, and the walk would push at it for good.
// Their walks are planned with the body: from spot to spot where it fits, by
// legs it can take. Only where there is no such way does one keep a leg it
// can't, so that it still goes as near as it gets (player.ts gives up there).

type Spot = { x: number; z: number };

/** What a leg the body can't take adds: more than the longest way round. */
const HELD_COST = 10_000;
/** …one that pushes the body along the furniture, through a tight place… */
const SQUEEZE_COST = 2;
/** …and one that turns a corner on the way. */
const CORNER_COST = 0.5;

/**
 * 🧍 Where a player at (x, z) is after `step` metres straight toward `to`,
 * with collisions on: inside the room, and out of every box they would be in.
 * The walk along a path (player.ts) and the plan for it take the same step.
 */
export function walkStep(x: number, z: number, to: Spot, step: number): Spot {
  const dx = to.x - x;
  const dz = to.z - z;
  const dist = Math.hypot(dx, dz);
  if (dist === 0) return { x, z };
  const go = Math.min(step, dist) / dist;
  const { boundX, boundZ } = roomWalkBounds();
  const r1 = resolveObstacles(Math.max(-boundX, Math.min(boundX, x + dx * go)), z);
  const r2 = resolveObstacles(r1.x, Math.max(-boundZ, Math.min(boundZ, z + dz * go)));
  // 🔭 …and out of a cupola's cut corners.
  return clampToRoomWalk(r2.x, r2.z);
}

/** Where a player on a walk stands in a cell: at its centre, or beside the
 *  furniture that keeps them off it. The centre too where they fit nowhere. */
function cellSpot(row: number, col: number): Spot {
  const x = colToWorld(col);
  const z = rowToWorld(row);
  const held = resolveObstacles(x, z);
  // On the edge of the cell counts: a gap no wider than the body can lie there.
  const near = CELL_SIZE / 2 + 1e-6;
  const inCell = Math.abs(held.x - x) <= near && Math.abs(held.z - z) <= near;
  return inCell && standsAt(held) ? held : { x, z };
}

/** Whether a player's body fits right at a spot, in the room. */
const standsAt = ({ x, z }: Spot): boolean => playerFitsAt(x, z) && insideRoomWalk(x, z);

/** Whether the body passes straight from one spot to another: no box comes
 *  within PLAYER_R on the way (touching is fine). */
function clearLeg(from: Spot, to: Spot): boolean {
  const r = PLAYER_R - 1e-6;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  for (const b of OBSTACLES) {
    const x0 = b.x0 - r - from.x;
    const x1 = b.x1 + r - from.x;
    const z0 = b.z0 - r - from.z;
    const z1 = b.z1 + r - from.z;
    // Beside the whole leg: nearly every box.
    if (x0 >= Math.max(0, dx) || x1 <= Math.min(0, dx) || z0 >= Math.max(0, dz) || z1 <= Math.min(0, dz)) continue;
    // Otherwise it crosses the leg, unless that passes one of its corners:
    // out of the box on one axis before it is in it on the other.
    const enter = Math.max(0, dx && (dx > 0 ? x0 : x1) / dx, dz && (dz > 0 ? z0 : z1) / dz);
    const leave = Math.min(1, dx ? (dx > 0 ? x1 : x0) / dx : 1, dz ? (dz > 0 ? z1 : z0) / dz : 1);
    if (enter < leave) return false;
  }
  return true;
}

/** Whether the walk itself brings the body from one spot to another, pushed
 *  along the furniture, in short frames and in long ones. */
function squeezesBy(from: Spot, to: Spot): boolean {
  return [0.02, 0.05, 0.1].every((step) => {
    let at = from;
    for (let left = Math.hypot(to.x - from.x, to.z - from.z) * 1.5 + 0.2; left > 0; left -= step) {
      if (Math.hypot(to.x - at.x, to.z - at.z) < CELL_REACHED - 0.01) return true;
      at = walkStep(at.x, at.z, to, step);
    }
    return false;
  });
}

/** The leg from one spot to the next: what it adds to the length, and the
 *  corner of the furniture it turns, along one side of it and then the other. */
function legBetween(from: Spot, to: Spot): { extra: number; corner?: Spot } {
  if (clearLeg(from, to)) return { extra: 0 };
  for (const corner of [{ x: from.x, z: to.z }, { x: to.x, z: from.z }]) {
    if (insideRoomWalk(corner.x, corner.z) && clearLeg(from, corner) && clearLeg(corner, to)) {
      return { extra: CORNER_COST, corner };
    }
  }
  return { extra: squeezesBy(from, to) ? SQUEEZE_COST : HELD_COST };
}

/** The cell a player stands in. Flush against the south or east wall they are
 *  right on the edge of the next one, which is not floor any more. */
function cellUnder({ x, z }: Spot): [row: number, col: number] {
  return [worldToRow(z - Math.sign(z) * 1e-6), worldToCol(x - Math.sign(x) * 1e-6)];
}

function planLegs(from: Spot, to: Spot): { path: Spot[]; held: boolean } {
  const [sr, sc] = cellUnder(from);
  const spots = new Map<number, Spot>();
  // It ends right at `to` where they can stand: furniture can part a cell in
  // two, and its own spot be on the far side.
  if (standsAt(to)) spots.set(worldToRow(to.z) * GRID_SIZE + worldToCol(to.x), { x: to.x, z: to.z });
  spots.set(sr * GRID_SIZE + sc, from);
  const spotOf = (row: number, col: number): Spot => {
    const key = row * GRID_SIZE + col;
    let spot = spots.get(key);
    if (!spot) spots.set(key, (spot = cellSpot(row, col)));
    return spot;
  };
  const cells = findPath(sr, sc, worldToRow(to.z), worldToCol(to.x), walkable,
    (row, col, toRow, toCol) => legBetween(spotOf(row, col), spotOf(toRow, toCol)).extra);
  const path: Spot[] = [];
  let held = false;
  let at = from;
  for (const cell of cells) {
    const next = spotOf(worldToRow(cell.z), worldToCol(cell.x));
    const { extra, corner } = legBetween(at, next);
    if (extra === HELD_COST) held = true;
    if (corner) path.push(corner);
    path.push(next);
    at = next;
  }
  if (path.length === 0 && (sr !== worldToRow(to.z) || sc !== worldToCol(to.x))) return { path, held }; // no way at all
  // A walk that is to end right at a cell's centre may be held a little off
  // it, and takes it as reached from there (walkCanEndAt).
  if (!playerFitsAt(to.x, to.z) && atCellCentre(to.x, to.z) && walkCanEndAt(to.x, to.z)) path.push({ x: to.x, z: to.z });
  return { path, held };
}

/**
 * 🧍 The way for a player from where they are to `to`, or as near it in its
 * cell as they can stand, as waypoints for the walk (player.ts). Empty when
 * the cells don't connect, or when they are in that cell already, as with
 * findPath.
 */
export function planWalk(from: Spot, to: Spot): Spot[] {
  return planLegs(from, to).path;
}

/**
 * 🧍 Where a walk to a point on the floor ends: at the middle of its cell, or
 * as near that as the furniture lets a player stand. At the point itself where
 * furniture is between the two.
 */
export function floorSpot(x: number, z: number): Spot {
  const spot = cellSpot(worldToRow(z), worldToCol(x));
  return standsAt({ x, z }) && !clearLeg(spot, { x, z }) ? { x, z } : spot;
}

/**
 * 🧍 Whether a player at `from` can walk to `to`, body and all, and stand
 * right there. One who stands on furniture (in the clone vat) starts from the
 * floor by it.
 */
export function canWalkTo(from: Spot, to: Spot): boolean {
  if (!walkCanEndAt(to.x, to.z)) return false;
  const onFloor = insideRoomWalk(from.x, from.z) && !insideObstacle(from.x, from.z);
  const start = onFloor ? from : nearestWalkableCell(from.x, from.z, 3);
  if (!start) return false;
  const [row, col] = cellUnder(start);
  if (row === worldToRow(to.z) && col === worldToCol(to.x)) return true;
  const { path, held } = planLegs(start, to);
  return path.length > 0 && !held;
}

// ── Scratch-grid reachability (E3 of #25 — move-furniture connectivity gate) ──

/**
 * Flood-fill reachability over a SCRATCH grid baked from the given obstacle
 * list — the helper the edit-room plan promised for E3 validity (§2.4).
 * Entirely side-effect free: the real `walkable` grid is untouched, so a
 * candidate furniture layout can be probed without committing it.
 *
 * The scratch bake uses the exact rebakeWalkableGrid() rules (cell-centre
 * containment + the insideRoomWalk() boundary) and the flood fill expands with the
 * same 8-directional + corner-cut rule as findPath (a diagonal step requires
 * both flanking cardinal cells to be walkable), so "reachable" here means
 * precisely "A* could route there".
 *
 * Returns reachable[row][col], flooded from the cell containing
 * (startX, startZ). When the start cell itself is blocked in the scratch
 * grid, every cell reads unreachable.
 */
export function computeReachable(
  obstacles: readonly Box[],
  startX: number,
  startZ: number,
): boolean[][] {
  // Bake the scratch walkable grid (same rules as rebakeWalkableGrid).
  const scratch: boolean[][] = [];
  for (let row = 0; row < GRID_SIZE; row++) {
    const cells: boolean[] = [];
    for (let col = 0; col < GRID_SIZE; col++) {
      const wx = (col - GRID_HALF + 0.5) * CELL_SIZE;
      const wz = (row - GRID_HALF + 0.5) * CELL_SIZE;
      let blocked = false;
      for (const b of obstacles) {
        if (wx > b.x0 && wx < b.x1 && wz > b.z0 && wz < b.z1) {
          blocked = true;
          break;
        }
      }
      if (!insideRoomWalk(wx, wz)) blocked = true;
      cells.push(!blocked);
    }
    scratch.push(cells);
  }

  const reachable: boolean[][] = scratch.map((row) => row.map(() => false));
  const startRow = Math.max(0, Math.min(GRID_SIZE - 1, worldToRow(startZ)));
  const startCol = Math.max(0, Math.min(GRID_SIZE - 1, worldToCol(startX)));
  if (!scratch[startRow][startCol]) return reachable;

  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ] as const;

  reachable[startRow][startCol] = true;
  const stack: Array<[number, number]> = [[startRow, startCol]];
  while (stack.length > 0) {
    const [r, c] = stack.pop()!;
    for (const [dr, dc] of dirs) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
      if (!scratch[nr][nc] || reachable[nr][nc]) continue;
      // Corner-cut rule (mirrors findPath): a diagonal expansion needs both
      // flanking cardinal cells walkable.
      if (dr !== 0 && dc !== 0 && (!scratch[r + dr][c] || !scratch[r][c + dc])) continue;
      reachable[nr][nc] = true;
      stack.push([nr, nc]);
    }
  }
  return reachable;
}
