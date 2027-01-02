/**
 * Room-edit mode — E2 of issue #25 (brainstorming/edit-room-mode-plan.md §E2),
 * as AMENDED by issue #33 M2 (brainstorming/device-focus-and-storage-trunk-plan.md
 * §2 M2): there is NO HUD pencil button — the entry point is the EDIT ROOM
 * button inside the wall computer's focused UI (devices.ts
 * createRoomTerminalUI). Pressing it RELEASES the device focus first
 * (deviceFocus.releaseThen), then enters edit mode; exiting edit mode returns
 * to the plain isometric room view.
 *
 * E2 scope — selection/highlight SHELL (E3 adds movement):
 *  - world.setEditMode(true) shows the 1 m platform grid
 *  - raycast hover over MOVABLE furniture groups applies an emissive
 *    highlight tint (originals stored per-material and restored exactly)
 *  - click SELECTS an item (stronger tint + a floating label with the item
 *    id); click elsewhere deselects — and navigation is fully suppressed
 *    (main.ts routes edit-mode clicks here BEFORE the keypad → door → device
 *    passes); WASD stays live (the plan allows walking while editing)
 *  - Esc exits (same e.target guards as the other Esc handlers, deferring to
 *    the phone-open and device-focus owners)
 *  - force-exit on: zoom leaving level 2, the solar map overlay opening, and
 *    morph restart (world.startMorph calls forceExit, mirroring
 *    deviceFocus.forceRelease)
 *
 * E3 scope — click-carry-place (plan §E3 + §4 edge cases):
 *  - clicking the SELECTED movable item picks it up: the group follows the
 *    click-plane raycast point, snapped per the §2.6 parity rule
 *    (snapItemPos); the original obstacle STAYS in OBSTACLES until commit —
 *    no transient walk-through hole
 *  - green/red emissive tint reflects validatePlacement() (bounds → overlap
 *    → player clearance → scratch-grid connectivity), re-checked every frame
 *    (players keep moving under a held item)
 *  - click commits: item.pos/rot update → rebuildObstacles →
 *    rebakeWalkableGrid → rebuildSeats → rebuildDevices (THAT order —
 *    devices bake world-space eye/anchor poses off the walkable grid), then
 *    player.onObstaclesChanged(itemId) replans/cancels in-flight navigation
 *  - Esc / right-click cancels back to the exact origin (position, rotation
 *    and OBSTACLES untouched); R rotates a quarter-turn while carrying
 *  - picking up the item the local player sits on evicts them first via
 *    player.evictFromSeat() (plan §4.2)
 *  - forceExit() cancels a live carry before tearing down (plan §4.5)
 *
 * #53 scope — remove to room inventory:
 *  - with an item SELECTED (and no carry live), a floating ✕ REMOVE button
 *    under the selection label — or the X / Delete key — removes the item:
 *    despawn + deregister (world.removeFurnitureVisuals + FURNITURE splice),
 *    stow its kind in the per-room furniture inventory (roomInventory.ts),
 *    then the exact commit rebake pipeline. The DEV menu's INVENTORY section
 *    re-places stored pieces.
 *  - removal needs NO validity gate: deleting an obstacle only OPENS space —
 *    the walkable set strictly grows, so nothing reachable can become
 *    unreachable (the whole reason commitCarry needs validatePlacement is
 *    that a move also ADDS a box; removal never does).
 *
 * Module singleton — exported as `roomEdit`, with `isEditModeActive()` for
 * the click-routing guard in main.ts (mirrors deviceFocus.ts).
 */

import * as THREE from 'three';
import {
  FURNITURE, FURNITURE_DEFS, footprintAabb, itemAabb, snapItemPos,
  // 🖥️ Interior wall mounts (the room terminal).
  hangsAbove, isWallMounted, reachedBy, snapInteriorWall, wallMountBox, wallMountHalfWidth, wallMountHungOver,
  wallOf, wallOfMountRot, snapDockToWall, isRoomTerminalKind, isRoomAnchoredKind, deviceFrontFor, furnitureVisualYaw,
  viewsOf,
} from './furniture';
// 🛰️ Hull space (exterior mounts + stacking) — moved out of furniture.ts.
import {
  snapExteriorPos, validateExteriorPlacement, isExteriorPos,
  mountChildrenOf, mountDescendantsOf,
} from './hull';
import type { FurnitureItem, FurnitureKind, Rot, Box } from './furniture';
import { OBSTACLES, playerFitsAt, rebuildObstacles } from './obstacles';
import {
  computeReachable, rebakeWalkableGrid, walkable, GRID_SIZE,
  worldToCol, worldToRow, colToWorld, rowToWorld,
} from './pathfinding';
import {
  insideRoomWalk, roomHalfExtents, roomPlaceBounds, doorLateralLimitForWall, clearDoorSlide,
  roomCupolas, readCupolaWalls, writeCupolaWalls,
} from './floorPlanDoc';
import {
  cupolaPlan, cupolaEndWalls, cupolaWallSelections, cupolaWallsLabel,
  cupolaStripRun, type CupolaPlan, type CupolaWall,
} from './cupola';
import { roomViewHeight } from './isoSurroundings';
import { SEATS, rebuildSeats } from './seats';
import { rebuildStands } from './stands';
import { DEVICES, rebuildDevices } from './devices';
import {
  snapDoorLateral, wallAndLateralFromPoint, poseFromWall,
  DOOR_OPENING_WIDTH, DOOR_OPENING_HEIGHT, DOOR_POST_WIDTH, MIN_DOOR_GAP,
} from './doorLayout';
import type { PhysicalDoorPose } from './doorLayout';
import {
  writeDoorLayout, deleteDoorLayout, readAllDoorLayout, seedDoorLayoutDefaults,
  doorSetIsAuthoritative, doorDisplayName, defaultDoorLayoutRecords,
} from './doorLayoutDoc';
import type { DoorWall } from './doorLayoutDoc';
// 🪟 #80 S4: the window editor — placement math (windowLayout) + the synced set.
import {
  snapWindowAlong, clampWindowAlong, clampWindowAcross, windowFitsSurface,
  surfaceCenterWorld, surfaceBasis, autoWindowSize, windowSizeLimits,
  WINDOW_BOX_THICKNESS,
} from './windowLayout';
import {
  writeWindowLayout, deleteWindowLayout, readAllWindowLayout, WINDOW_DEFAULT,
} from './windowLayoutDoc';
import { blocksStand, boxesOverlap, cupolaClearsItem, doorClearOfCupola, doorOpeningAabb, windowInRun } from './roomFit';
import { floorFrom, wallStops, type Floor } from './panelSpot';
import { writeWallpaper, readAllWallpaper } from './wallpaperLayoutDoc';
import {
  AIR_HOCKEY_THEMES,
  AIR_HOCKEY_THEME_LABELS,
  AIR_HOCKEY_THEME_SPECS,
  hexCss,
  isAirHockeyThemeId,
} from './airHockeyTheme';
import { readAirHockeyTheme, writeAirHockeyTheme } from './airHockeyThemeDoc';
import {
  WALLPAPER_PRESETS, WALLPAPER_LABELS, stepWallpaperSurface,
  type WallpaperPresetId, type WallpaperSurface,
} from './wallpaper';
import { SURFACES, narrowAxisFor } from './hullSection';
import type { HullSurface } from './hullSection';
import { PLAYER_R } from './player';
import type { Player } from './player';
import { OUTLINE_MAT } from './voxelCharacter';
import { showHint } from './hud';
import { isDeviceFocusActive } from './deviceFocus';
import { writeFurnitureItem, deleteFurnitureItem, readAllFurniture } from './furnitureDoc';
import { RUG } from './knit';
import { knittingAt } from './knittingDoc';
import { metalJobAt } from './machiningDoc';
import { spinAt } from './spinningDoc';
import { isLoaded } from './loadsHere';
import { cuttingAt, sewingAt } from './sewingDoc';
import { boardKindOf, forgetBoard } from './boardDoc';
import { forgetChalkboard, isChalkboardKind } from './chalkDoc';
import { addToRoomInventory, activeRoomId } from './roomInventory';
// 🚀 The robot captain's dock stays while its ship's route runs (design §2a).
import { readRouteCaptainDockId, CAPTAIN_LOCK_REFUSAL } from './shipPilot';
// 🚏 …and so do a helm, engine and fuel tank, the same ones in every game.
import { readShipRoute } from './shipRoute';
import { madeOf, releaseDock, robotHome, robotsAtDock } from './robotDoc';
import { noOre, oreTotal } from './ore';
import { isCan, isSack, nameOf } from './crates';
import { crateOf, fullDrawersOf, partsOn } from './cratesDoc';
import { contentsOf } from './gasCan';
import { isMine } from './cratesHere';
import { putAwayWords } from './drawers';
import { trunkAwayWords } from './trunks';
import { BOOKSHELF, shelfAt } from './shelfHere';
import { shelfAwayWords } from './shelfPanel';
import { posterAwayWords } from './posterPanel';
import { ON_WALLS } from './postersHere';
import { matAwayWords } from './swapsHere';
import { ownInTrunk, trunkAt } from './trunksHere';
import { whoseWords } from './sacks';
import { forgetLogs } from './warehouseDoc';
import { goesAway } from './warehouseHere';
import { standsIn } from './armsFloor';
import { inRackAt, neededFor } from './rackFloor';
import type { Needed } from './rackFloor';
import { RACK, highOf, isRack, waysTo } from './racks';
import { diggerAt } from './robotDigDoc';
import { holdText, type HoldingBuild } from './moduleBuild';
import { doorHeldBy, makeBuilds } from './moduleBuildDoc';
import { aFitting, inRun } from './hullFitting';
import { doorRefusedByHull, fittingsToBe, sideTaken } from './hullJob';
import { routePortTaken, ROUTE_PORT_REFUSAL } from './routeParts';
import { routeKeeps } from './routeKeeps';
import type { World } from './world';
import { isFormFieldTarget } from './typingFocus';

// ── Owner gate (plan §1) ──────────────────────────────────────────────────────

export type RoomEditPermission = { ok: true } | { ok: false; reason: string };

/**
 * The isolated owner predicate. main.ts registers the real check at init:
 * S2's identity gate (ownsOrMay). 🔒 #141 retired the plan-§1
 * permissive `roomInfo.owner === 'Local-Clone'` fallback that used to sit
 * there — it granted owner authority to every peer at once, and this
 * predicate is the seam every edit-mode gate funnels through. Pre-S2 rooms
 * are read-only as a result. Default: permissive (offline = your room).
 */
let ownerPredicate: () => RoomEditPermission = () => ({ ok: true });

export function setRoomEditPermission(predicate: () => RoomEditPermission): void {
  ownerPredicate = predicate;
}

/** May the local player edit this room? (Consumed by the wall-computer UI.) */
export function canEditRoom(): RoomEditPermission {
  return ownerPredicate();
}

/**
 * 🔒 The narrower gate of main.ts's authority split: does the local player
 * hold this room's DEED (the raw owner, and nobody a company lets build)?
 * What can't be undone takes it: 🔧 #192, a module taken off the station.
 * main.ts registers the raw deed check (currentRoomDeedIsMine), as it does
 * for the sole-croupier election. Default: permissive (offline = your room).
 */
let deedPredicate: () => boolean = () => true;

export function setRoomDeedCheck(predicate: () => boolean): void {
  deedPredicate = predicate;
}

/** Does the local player hold this room's deed? */
export function holdsRoomDeed(): boolean {
  return deedPredicate();
}

/**
 * 🖱️ Context-menu world access: the right-click menu works OUTSIDE edit mode
 * (right-click an item in the plain room view → MOVE / DELETE), so it can't
 * rely on the `world` reference enter() captures. main.ts registers the live
 * world here at init, same idiom as setRoomEditPermission above.
 */
let worldProvider: (() => World | null) | null = null;

export function setEditWorldProvider(provider: () => World | null): void {
  worldProvider = provider;
}

// ── Placement validity (E3 of #25 — pure, reused by E4 remote-apply) ──────────

export interface PlacementContext {
  /** Every player position that must not be squashed (local + remotes). */
  playerPositions: ReadonlyArray<{ x: number; z: number }>;
  /** Connectivity flood-fill origin — the local player's position. */
  floodFrom: { x: number; z: number };
  /**
   * Front points that are CURRENTLY reachable and must stay so (seat and
   * device fronts, and door fronts where the caller guards those —
   * pre-filtered by the caller against the pre-move grid, excluding the moved
   * item's own fronts, which are rebaked after commit anyway). 🏬 Of a rack
   * one of its two sides has to stay so, 🎉 and of a banner one of the places
   * that it is seen from (rackFloor.ts neededFor).
   */
  requiredReachable: ReadonlyArray<Needed>;
  /**
   * 🖥️ The room's control panel makes way: the piece may stand where it
   * blocks the panel, as long as the walls have another place for it
   * (settleRoomPanels hangs it there after the drop). Left out, the panel is
   * guarded like any other device.
   */
  panelMakesWay?: boolean;
  /**
   * 📐 The piece stands as it stood in the room that a blueprint was drawn up
   * of (blueprintsHere.ts). One without a footprint may be as near to a wall
   * as it was there, and not 1 m inside it, if it is not before a doorway or a
   * panel; and one with a footprint may be as far INTO the wall as the map
   * table of the first lobby is.
   */
  asItStood?: boolean;
}

/** 📐 (The lobby's map table, 2 m deep, stands 0.7 m from the wall.) */
const INTO_WALL = 0.35;

export type PlacementVerdict = { ok: true } | { ok: false; reason: string };

/**
 * May `item` be placed at (pos, rot)? Checks, in order (plan §E3):
 *  1. bounds — a footprint AABB must stay inside the walls (it may stand
 *     flush against one); extent-less kinds are tested at their origin point
 *     against the PLACEMENT box instead (roomPlaceBounds: 1 m inside each
 *     wall, ±5 in the default room); wall mounts are exempt, because their
 *     origin sits on the wall plane and check 1b owns their rules
 *  1c. 🧱 a footprint stays out of every doorway's opening band and off every
 *     hung wall panel that doesn't make way for it (wallFixturesVerdict)
 *  1b. 🖥️ wall-mounted panels (the room terminal): the panel must clear the
 *     doorways and windows on its wall and must not be hung inside another
 *     item — see wallMountVerdict
 *  2. no AABB overlap with any OTHER item's current footprint (touching
 *     edges are fine — the trunk sits flush against the hearth by design)
 *  3. no player inside the footprint inflated by PLAYER_R (0.38)
 *  4. stand-point clearance (review F1): no requiredReachable point inside
 *     the footprint inflated by PLAYER_R + the FINE arrival tolerance —
 *     grid reachability alone is NOT standability (the FINE phases drive to
 *     the EXACT point with collision on, so a box edge within PLAYER_R of a
 *     front point wedges every approach even though the point's grid cell
 *     stays clear)
 *  5. connectivity: flood-fill a scratch grid with the moved footprint
 *     applied — every requiredReachable point must stay reachable from the
 *     local player's cell
 *  5a. 🏬 a rack must be open on one of its two sides itself: it may stand
 *     back to back with another, but nothing gets in or out of one that is
 *     shut in
 *  6. 🖥️ self-approach, WALL MOUNTS ONLY: a hung panel must keep a stand-point
 *     of its own. Its front is excluded from requiredReachable (it gets rebaked
 *     at the new spot), so without this the room terminal could be hung where
 *     it can be seen but never used — and that means losing edit mode itself,
 *     the one surface that could undo the move. Floor-standing devices are NOT
 *     gated here; the note at the check says why.
 *  7. 🖥️ a control panel the piece blocks (ctx.panelMakesWay) must have
 *     another place to go.
 *
 * The candidate box derives from the def footprint (footprintAabb), NOT a
 * per-item footprintOverride — a moved item sheds its legacy world-space
 * override on commit. Decorative items (footprint null — rugs, trees, pots)
 * get ONLY the bounds check and then return early: they never obstruct, so
 * overlap, player clearance, stand-point clearance AND connectivity are all
 * moot, and skipping the flood keeps them O(1) per carry frame (E5 refines
 * their layering/raycast niceties). The one footprint-null kind that does not
 * return early is the wall-mounted terminal: it skips 2–4 but still runs 1b,
 * 5 and 6.
 *
 * Pure: reads FURNITURE for the other items' current boxes, mutates nothing.
 */
export function validatePlacement(
  item: FurnitureItem,
  pos: { x: number; z: number },
  rot: Rot,
  ctx: PlacementContext,
): PlacementVerdict {
  // 🚀 Exterior-wall fittings route to the hull rules: they live OUTSIDE the
  // walkable square, so interior bounds / obstacle overlap / player clearance
  // / connectivity are all moot — nothing walks on the hull. Dual-mode
  // ('both') kinds route by WHERE the candidate pose is.
  const mount = FURNITURE_DEFS[item.kind].mount;
  if (mount === 'exterior-wall' || (mount === 'both' && isExteriorPos(pos))) {
    return validateExteriorPlacement(item, pos, rot);
  }

  // 🏝️ A room-anchored feature (the sea, the infinity pool) is derived from
  // the ROOM: dragging it would shift the mesh's offset and nothing else, so
  // it may only stay where it is (add it again to change it).
  if (
    isRoomAnchoredKind(item.kind) &&
    (Math.abs(pos.x - item.pos.x) > 1e-6 || Math.abs(pos.z - item.pos.z) > 1e-6 || rot !== item.rot)
  ) {
    return { ok: false, reason: 'a room feature — it goes where the room puts it' };
  }

  const box = footprintAabb(item.kind, pos, rot);
  // 🏝️ A kind with no footprint but a GENERATED blocked area (the sea, the
  // infinity pool, the river): its obstacle boxes at this pose are what the
  // overlap / clearance / connectivity checks below must see — without this
  // an anchored feature was added under players and through furniture
  // unchecked (Copilot review, PR #169).
  const generated = FURNITURE_DEFS[item.kind].obstacleBoxes;
  const featureBoxes: Box[] =
    !box && generated
      ? generated({ ...item, pos, rot }, FURNITURE.filter((o) => o.id !== item.id).concat([{ ...item, pos, rot }]))
      : [];
  const blocking: Box[] = box ? [box] : featureBoxes;
  // A room-sized feature's generated area must stay INSIDE the room: the
  // river's strips and floor cut follow its pose, and a pose dragged toward
  // a wall pushes them past the floor's edge (where the hole is no hole to
  // the triangulator and the strips block nothing real) — Copilot review,
  // PR #169. The sea and the pool touch the walls by construction (their
  // boxes carry a 1 cm seam), hence the tolerance.
  if (featureBoxes.length) {
    const { halfX: hx, halfZ: hz } = roomHalfExtents();
    const TOL = 0.05;
    if (featureBoxes.some((b) => b.x0 < -hx - TOL || b.x1 > hx + TOL || b.z0 < -hz - TOL || b.z1 > hz + TOL)) {
      return { ok: false, reason: 'it would run out of the room' };
    }
  }
  // …and an EXISTING feature's blocked area is generated the same way:
  // itemAabb is null for the sea / river / infinity pool, so their water was
  // invisible to the overlap and connectivity checks below.
  const blockedBy = (other: FurnitureItem): Box[] => {
    const ob = itemAabb(other);
    if (ob) return [ob];
    const gen = FURNITURE_DEFS[other.kind].obstacleBoxes;
    return gen ? gen(other, FURNITURE) : [];
  };

  // 1. Bounds — the footprint, or (decorative / wall-mounted) the origin point.
  //    🧱 A footprint may run right up to the wall: its AABB is its real
  //    extent, so the wall line itself is the limit, and the squares along
  //    the walls are floor like any other. (This used to be the 1 m placement
  //    box below, which left the whole outer ring of squares unplaceable for
  //    every piece that has a footprint.) What that 1 m band used to protect
  //    implicitly — doorways and hung wall panels — is checked explicitly at
  //    1c.
  //    Extent-less kinds keep the placement box (floorPlanDoc.roomPlaceBounds,
  //    1 m inside each wall): they are tested at their ORIGIN with no AABB to
  //    catch their real size; that function explains why.
  //    A wall-mounted panel's origin sits ON the wall plane, outside the
  //    walkable box by construction, so it is exempt: snapInteriorWall already
  //    clamps it to the wall and wallMountVerdict below owns its rules.
  //    So is a charging dock put against a wall (🔌 dockWallOf).
  const hangs = wallOf(item.kind, pos, rot) !== null;
  const { boundX: bX, boundZ: bZ } = roomPlaceBounds();
  if (box) {
    const { halfX, halfZ } = roomHalfExtents();
    const EPS = ctx.asItStood ? INTO_WALL : 1e-6;
    if (box.x0 < -halfX - EPS || box.x1 > halfX + EPS || box.z0 < -halfZ - EPS || box.z1 > halfZ + EPS) {
      return { ok: false, reason: 'out of bounds' };
    }
  } else if (!hangs && ctx.asItStood) {
    const { halfX, halfZ } = roomHalfExtents();
    if (Math.abs(pos.x) > halfX || Math.abs(pos.z) > halfZ) return { ok: false, reason: 'out of bounds' };
    const r = item.kind === 'casino-gold-wall' ? 0.9 : 0.4;
    const about: Box = { x0: pos.x - r, z0: pos.z - r, x1: pos.x + r, z1: pos.z + r };
    const verdict = wallFixturesVerdict(item, about);
    if (!verdict.ok) return verdict;
  } else if (!hangs) {
    if (pos.x < -bX || pos.x > bX || pos.z < -bZ || pos.z > bZ) {
      return { ok: false, reason: 'out of bounds' };
    }
  }
  // 1a. 🔭 …and out of a cupola's cut corners, with the same clearance as
  //     from the walls (none for a footprint, 1 m for an extent-less origin).
  //     A wall panel may not hang anywhere past where the taper starts (on
  //     the glass, or on side wall the taper removed).
  const cupolas = roomCupolas();
  if (cupolas.some((cupola) => !cupolaClearsItem(cupola, item.kind, pos, rot, box, featureBoxes))) {
    return { ok: false, reason: 'in the cupola glass' };
  }

  // 1b. 🖥️ Wall-mounted panel rules (doorways, windows, other furniture). A
  //     control panel that makes way does so for a rose curtain too.
  const others = ctx.panelMakesWay && !isRoomTerminalKind(item.kind)
    ? FURNITURE.filter((o) => !isRoomTerminalKind(o.kind))
    : FURNITURE;
  const wallVerdict = wallMountVerdict(item, pos, rot, others);
  if (!wallVerdict.ok) return wallVerdict;

  // 1c. 🧱 A footprint against a wall must leave its doorways and hung panels
  //     alone — the mirror of validateDoorPlacement check 2 and
  //     wallMountVerdict rule 1, which only guard the DOOR and PANEL paths.
  if (box) {
    const wallVerdict = wallFixturesVerdict(item, box, ctx.panelMakesWay);
    if (!wallVerdict.ok) return wallVerdict;
  }

  for (const b of blocking) {
    // 2. Overlap with every other item's CURRENT blocked area.
    for (const other of FURNITURE) {
      if (other.id === item.id) continue;
      for (const ob of blockedBy(other)) {
        if (b.x0 < ob.x1 && b.x1 > ob.x0 && b.z0 < ob.z1 && b.z1 > ob.z0) {
          return { ok: false, reason: `overlaps ${other.id}` };
        }
      }
    }

    // 3. Player clearance (footprint inflated by the collision radius).
    for (const p of ctx.playerPositions) {
      if (
        p.x > b.x0 - PLAYER_R && p.x < b.x1 + PLAYER_R &&
        p.z > b.z0 - PLAYER_R && p.z < b.z1 + PLAYER_R
      ) {
        return { ok: false, reason: 'a player is in the way' };
      }
    }

    // 4. Stand-point clearance (review F1): the FINE approach phases need to
    //    land within 0.06 of the EXACT front point while resolveObstacles
    //    keeps the player PLAYER_R away from every box — a candidate whose
    //    inflated extent swallows a protected front point is physically
    //    un-standable even when the point's grid cell stays walkable
    //    (concrete pre-fix wedge: armchair at (2.5,4.5) put its edge 0.03 m
    //    from the wall computer's front (1.8,4.97) — edit mode itself became
    //    unreachable, with no way to undo).
    for (const pt of ctx.requiredReachable) {
      // (🏬 Where any of several places will do, check 5 asks for one of them.)
      if (!pt.or && standsIn(b, pt)) {
        return { ok: false, reason: 'would block a stand-point' };
      }
    }
  }

  // An item that is not an obstacle can never be rejected for an obstruction
  // reason, so the remaining checks are skipped for it — the early-out the
  // footprint-less branch has always had. WALL MOUNTS are the exception: they
  // have no footprint, but check 6 has to confirm the panel can still be
  // walked up to. Without this guard, dragging a rug or a cherry tree would
  // bake a 64×64 scratch grid and flood-fill it EVERY FRAME of the carry
  // (revalidateCarry runs from update()), and devMenu's spawn search would do
  // it for each of ~500 candidates × 3 margin passes — all to compute a grid
  // that, with no candidate box in it, is identical to the pre-move one.
  if (blocking.length === 0 && !hangs) return { ok: true };

  // 5. Connectivity on a scratch grid: candidate box(es) + every OTHER item's
  //    current box (the original spot is vacated, the candidate is applied).
  const scratch: Box[] = [...blocking];
  for (const other of FURNITURE) {
    if (other.id === item.id) continue;
    scratch.push(...blockedBy(other));
  }
  const reachable = computeReachable(scratch, ctx.floodFrom.x, ctx.floodFrom.z);
  const isReachable = (x: number, z: number): boolean => {
    const row = worldToRow(z);
    const col = worldToCol(x);
    return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && reachable[row][col];
  };
  // 🏬 (At a rack anything may stand in one of the two, 🎉 and before a banner in all but one.)
  const isOpen = (at: { x: number; z: number }): boolean => isReachable(at.x, at.z) && !scratch.some((b) => standsIn(b, at));
  for (const pt of ctx.requiredReachable) {
    if (!(pt.or ? [pt, ...pt.or].some(isOpen) : isReachable(pt.x, pt.z))) {
      return { ok: false, reason: 'would seal off part of the room' };
    }
  }
  // 5a. 🏬 …and a rack itself is open on one of its sides, or nothing gets in there. (🗄️ One for
  // machines has one only, its front.)
  if (isRack(item.kind) && !waysTo(item.kind, { ...pos, rot }).some(isOpen)) {
    return { ok: false, reason: 'nobody could get to it there' };
  }
  // 5b. 🎉 …and a banner is seen from somewhere.
  if (hangsAbove(item.kind) && !viewsOf(pos, rot).some(isOpen)) return { ok: false, reason: 'nothing could stand in front of it there' };

  // 6. 🖥️ A WALL MOUNT's own stand-point must stay reachable. Its front is
  //    excluded from requiredReachable (it gets rebaked at the new spot), so
  //    without this the room terminal could be hung somewhere it can be seen
  //    but never used — and losing the terminal means losing edit mode itself,
  //    the one surface that could undo the move.
  //
  //    Scoped to wall mounts on purpose. The same wedge is possible for the
  //    FLOOR-standing devices (map table, storage trunk, game table, the casino
  //    tables, the clone vat, the helm console), but that is pre-existing
  //    behaviour and belongs in its own change.
  //
  //    The guard is load-bearing, not just a scoping preference — it is what
  //    keeps this check SOUND. A wall mount has no AABB, and computeFront
  //    returns the preferred point unchanged when aabb is null, under ANY
  //    predicate, so this gate and the post-commit buildDeviceList necessarily
  //    resolve the SAME point. A footprint device does have an AABB, and there
  //    the two disagree: this gate resolves the front against `isReachable`
  //    while buildDeviceList resolves it against `walkable`, a strict superset.
  //    A preferred front that is walkable-but-sealed therefore makes the gate
  //    fall back to some other reachable cell and PASS, while the commit keeps
  //    the sealed preferred point — approving the exact state the check exists
  //    to refuse. Widening to floor devices means fixing that first (predict
  //    the front against the scratch WALKABLE grid, then test reachability),
  //    which needs computeReachable to expose the grid it bakes internally.
  if (hangs && !hangsAbove(item.kind)) {
    // `box` is null here by construction (wall-mounted kinds declare
    // footprint: null); it is passed through so this call reads as literally
    // the same derivation buildDeviceList performs.
    const ownFront = deviceFrontFor(item.kind, pos, rot, box, isReachable);
    if (ownFront && !isReachable(ownFront.x, ownFront.z)) {
      return { ok: false, reason: 'nothing could stand in front of it there' };
    }
  }

  // 7. 🖥️ A control panel that makes way needs somewhere to go. Told by the
  //    width of a player's body, not by the cells above, which count a gap
  //    nobody fits through. The panel in hand is held to the same.
  if (ctx.panelMakesWay) {
    const after = [...FURNITURE.filter((o) => o.id !== item.id), { ...item, pos, rot, footprintOverride: undefined }];
    const floor = floorFrom(scratch, ctx.floodFrom);
    for (const panel of floor ? after.filter((o) => isRoomTerminalKind(o.kind)) : []) {
      if (panelIsClear(panel, after, floor!)) continue;
      if (panel.id === item.id) return { ok: false, reason: 'nobody could walk up to it there' };
      if (panelSpot(panel, after, floor!)) continue;
      // One that has nowhere to go already doesn't hold up the piece that
      // clears the way.
      const now = floorFrom(OBSTACLES, ctx.floodFrom);
      if (now && (panelIsClear(panel, FURNITURE, now) || panelSpot(panel, FURNITURE, now))) {
        return { ok: false, reason: "the room's control panel would have nowhere to go" };
      }
    }
  }

  return { ok: true };
}

/**
 * Nudge a connectivity flood origin onto a WALKABLE cell, returning the point
 * unchanged when its own cell is already walkable.
 *
 * computeReachable documents that flooding from a blocked cell makes EVERY
 * cell read unreachable — and both consumers break on that silently, in
 * OPPOSITE directions: collectRequiredReachable fails OPEN, returning an empty
 * required-points set (so the connectivity gate stops protecting anything and
 * a large item can be dropped across the only corridor, tinted green), while
 * validatePlacement check 6 fails CLOSED, refusing every position for a wall
 * mount.
 *
 * The player can genuinely stand on a blocked cell: the manual-movement clamp
 * stops them at exactly ±bound, and bound is always a multiple of 0.5 — i.e. a
 * cell EDGE — so worldToCol maps it to the cell 0.25 m further out, which the
 * grid bake marks blocked. Walking flush into the east or south wall and then
 * opening edit mode was enough to trigger it.
 *
 * The search is a widening Chebyshev ring over cell centres, each ring scanned
 * in raster order, returning the first walkable hit — so the substitute comes
 * from the smallest ring that has one, though not necessarily the nearest by
 * straight-line distance (a diagonal at 0.71 m is taken over an orthogonal
 * neighbour at 0.50 m). Immaterial here: every cell in the same connected
 * component floods identically, and the caller's own position, being inside
 * the room, always has a walkable cell within a ring or two.
 */
function nudgeToWalkable(p: { x: number; z: number }): { x: number; z: number } {
  const row = worldToRow(p.z), col = worldToCol(p.x);
  const inGrid = (r: number, c: number) => r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
  if (inGrid(row, col) && walkable[row][col]) return p;
  for (let ring = 1; ring <= 6; ring++) {
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue; // ring edge only
        const r = row + dr, c = col + dc;
        if (!inGrid(r, c) || !walkable[r][c]) continue;
        return { x: colToWorld(c), z: rowToWorld(r) };
      }
    }
  }
  // Nothing walkable within 6 rings — hand back the blocked point. Per the note
  // above this is the silent-failure case, and it is asymmetric: the required-
  // points set comes back EMPTY, so checks 4 and 5 iterate nothing and pass
  // trivially (the connectivity gate protects nothing and tints green); only
  // check 6 fails closed, and only for a wall mount. Unreachable in practice —
  // the search covers ~3 m in every direction from a point inside the room.
  return p;
}

/**
 * 🖥️ The wall-mount half of the drop gate — a no-op verdict for every kind
 * that isn't wall-mounted. A hung panel is not an obstacle, so none of the
 * footprint machinery applies to it; what it CAN do is end up somewhere
 * nonsensical.
 *
 * Rule 0 comes first and pins the pose to the wall its rot names:
 * validatePlacement exempts wall mounts from the interior bounds check, so
 * nothing else does, and every clearance test below measures against THAT
 * wall. Past that, these are the four ways:
 *
 *  1. across a DOORWAY — it would sit in the sliding leaves and the keypad.
 *     Measured against the live door set (currentDoorOpenings), so it tracks
 *     doors the owner has since added, moved or deleted;
 *  2. over a WINDOW — the same conflict the door editor already guards from
 *     the other side (validateDoorPlacement check 4), same 0.4 m margin;
 *  3. INSIDE another piece of furniture — the wall-flush pieces, whose boxes
 *     reach the wall plane: the bar's cabinet and shelf stack on the east
 *     wall, the storage trunk and game table on the south. Tested with the
 *     panel's swept slab (wallMountBox — the wall plane, inset 0.03 and 0.15
 *     deep either side) against the other items' itemAabb boxes. Note the
 *     reach of this rule: the gate caps every PLACED footprint at
 *     roomPlaceBounds (±5.0), a full 0.82 m short of the slab, so only
 *     hand-authored seed poses can ever trip it. It relies on those boxes
 *     being honest — the bar's legacy stool-strip override stopped at x=5.0
 *     while its mesh really reaches x=6.0, which hid it from this rule
 *     entirely until the override was dropped;
 *  4. somewhere it can be SEEN but never USED. Its stand-point is a fixed 1 m
 *     straight out from the panel, on the same 0.5 m lattice the wall snap
 *     uses, so it lands on a furniture edge remarkably often — an armchair at
 *     (4.5, 0.5) has the box x[4,5] z[0,1], and a terminal hung at z=1 on the
 *     east wall puts its front on that box's exact corner. The cell stays
 *     grid-walkable (validatePlacement check 6 passes) but the FINE approach
 *     drives to the EXACT point with collision on, so the avatar wedges 0.4 m
 *     short and the focus never engages — verified in the running app before
 *     this check existed. Same clearance, and the same reasoning, as the door
 *     editor's "must be REACHABLE" rule (validateDoorPlacement check 2b).
 *
 * Pure — it only reads the registry and the layout docs. `furniture`,
 * `openings`: what stands in the room and where its doors are, where that
 * isn't the registry or the layout as it is.
 */
function wallMountVerdict(
  item: FurnitureItem,
  pos: { x: number; z: number },
  rot: Rot,
  furniture: readonly FurnitureItem[] = FURNITURE,
  openings: readonly DoorOpening[] = currentDoorOpenings(),
): PlacementVerdict {
  const panel = wallMountBox(item.kind, pos, rot);
  if (!panel) return { ok: true };

  const wall = wallOfMountRot(rot);
  const alongWall = wall === 'y-' || wall === 'y+' ? pos.x : pos.z;
  const halfW = wallMountHalfWidth(item.kind);

  // 0. The pose must actually BE on the wall its rot claims. validatePlacement
  //    exempts wall mounts from the interior bounds check (their origin sits on
  //    the wall plane, outside the placement box by construction), so this is
  //    the only thing standing between a stale pose and a green tint: a room
  //    resized after the terminal was placed, or a doc-reconciled pose from a
  //    peer, leaves the panel hanging in mid-air with a rot that still names a
  //    wall. Everything below measures clearance against THAT wall, so an
  //    unanchored pose would be validated against geometry it is nowhere near.
  const { halfX, halfZ } = roomHalfExtents();
  const wallPlane = wall === 'y-' ? -halfZ : wall === 'y+' ? halfZ
    : wall === 'x-' ? -halfX : halfX;
  const across = wall === 'y-' || wall === 'y+' ? pos.z : pos.x;
  if (isWallMounted(item.kind) && (Math.abs(Math.abs(across) - Math.abs(wallPlane)) > 0.5 || Math.sign(across) !== Math.sign(wallPlane))) {
    return { ok: false, reason: 'it has to hang on a wall' };
  }

  // 1. Doorways on this wall.
  if (openings.some((opening) => doorwayTakes(opening, item.kind, pos, rot))) {
    return { ok: false, reason: 'a doorway needs that stretch of wall' };
  }

  // 2. Windows on this wall (octagon side walls only — the end caps carry
  //    none). Window records are indexed by hull SURFACE and furniture by
  //    wall, so both directions of this rule go through wallForSideSurface,
  //    which owns that translation; the window editor runs the mirror test.
  if (OCTAGON_HULL) {
    for (const rec of readAllWindowLayout().values()) {
      if (wallForSideSurface(rec.surface) !== wall || !reachedBy(item.kind, rec)) continue;
      if (Math.abs(rec.along - alongWall) < halfW + rec.w / 2 + WINDOW_PANEL_MARGIN) {
        return { ok: false, reason: 'a window is in the way' };
      }
    }
  }

  // 2b. Another wall mount on that stretch of wall. Wall mounts have no floor
  //     box, so rule 3 below never sees them: without this a rose could be
  //     hung over the terminal — ROSE WALLS or by hand — and hide the room's
  //     only way back into EDIT ROOM, and the terminal could be re-hung
  //     inside a rose curtain (Copilot review, PR #169). Decorative mounts
  //     are held to it too; it comes before their exemption.
  const hung = wallMountHungOver(item.kind, pos, rot, furniture, item.id);
  if (hung) return { ok: false, reason: `${hung.id} hangs there already` };

  // 🌹 A DECORATIVE wall mount (no device — the climbing rose) hangs above
  //    and behind whatever stands on the floor: a palm in front of it is the
  //    garden, not a conflict, and nobody needs to walk up to it. Rules 3 and
  //    4 exist so the terminal stays operable; they made the rose unplaceable
  //    on any wall lined with the beach set's hedge (owner report 2026-09-25).
  if (!FURNITURE_DEFS[item.kind].device) return { ok: true };

  // 3 + 4. Furniture occupying that stretch of wall, and furniture pinching
  //        the stand-point the panel would be used from. With no box of its own
  //        deviceFrontFor returns the PREFERRED front unchanged: a wall mount's
  //        front is a fixed offset straight out from the screen, and a fallback
  //        somewhere off to the side would face the avatar at a wall, not at the
  //        device. (🔌 A charging dock has a screen on both sides: the front is
  //        on the other one where nobody could stand on the first.)
  const canStand = (x: number, z: number): boolean => insideRoomWalk(x, z) && !furniture.some((other) => {
    const ob = other.id === item.id ? null : itemAabb(other);
    return !!ob && blocksStand(ob, { x, z });
  });
  const front = deviceFrontFor(item.kind, pos, rot, null, canStand);
  for (const other of furniture) {
    if (other.id === item.id) continue;
    const ob = itemAabb(other);
    if (!ob) continue;
    if (!hangsAbove(item.kind) && boxesOverlap(panel, ob)) return { ok: false, reason: `${other.id} is against that wall` };
    if (front && blocksStand(ob, front)) return { ok: false, reason: `${other.id} blocks the way up to it` };
  }

  return { ok: true };
}

/**
 * 🧱 May a footprint stand where it is, as far as the fixtures ON the walls
 * go? Its box must stay out of every doorway's opening band (doorOpeningAabb)
 * and must not stand inside a hung DEVICE panel (wallMountBox) — the mirror of
 * wallMountVerdict rule 3, which refuses to hang a device over furniture.
 * A DECORATIVE mount (the climbing rose) is skipped, as wallMountVerdict skips
 * rule 3 for it: it hangs above and behind what stands on the floor, so either
 * may come first. Needed since footprints may reach the wall (validatePlacement
 * check 1); before that the 1 m placement box kept every footprint out of both.
 * `panelMakesWay`: the room's control panel moves aside for it.
 */
function wallFixturesVerdict(item: FurnitureItem, box: Box, panelMakesWay = false): PlacementVerdict {
  for (const door of currentDoorOpenings()) {
    if (boxesOverlap(box, doorOpeningAabb(door.wall, door.lateral))) {
      return { ok: false, reason: `in the way of ${doorDisplayName(door.id)}` };
    }
  }
  for (const other of FURNITURE) {
    if (other.id === item.id || !FURNITURE_DEFS[other.kind].device) continue;
    if ((panelMakesWay && isRoomTerminalKind(other.kind)) || hangsAbove(other.kind)) continue;
    const panel = wallMountBox(other.kind, other.pos, other.rot);
    if (panel && boxesOverlap(box, panel)) {
      return { ok: false, reason: `in front of ${other.id} on the wall` };
    }
  }
  return { ok: true };
}

// ── 🖥️ The room's control panel makes way ────────────────────────────────────
//
// Dorkmo 2026-12-22: furniture may block a door, but the room's control panel
// moves by itself when something blocks it. It is the way into EDIT ROOM, so a
// room keeps one its players can walk up to.

/** The room's control panels. A room has one; a doc may hold more. */
const roomPanels = (): FurnitureItem[] => FURNITURE.filter((o) => isRoomTerminalKind(o.kind));

/** Does a doorway need the stretch of wall that something hangs on? The real
 *  opening plus a post each side — the same frame width validateDoorPlacement
 *  measures door-to-door gaps with. */
function doorwayTakes(door: Omit<DoorOpening, 'id'>, kind: FurnitureKind, pos: { x: number; z: number }, rot: Rot): boolean {
  const wall = wallOfMountRot(rot);
  const along = wall === 'y-' || wall === 'y+' ? pos.x : pos.z;
  return door.wall === wall
    && Math.abs(door.lateral - along) < DOOR_OPENING_WIDTH / 2 + DOOR_POST_WIDTH + wallMountHalfWidth(kind);
}

/** Can a panel be used where it hangs? Nothing stands in it or hangs over it,
 *  no doorway takes its stretch of wall, and a player can walk up to it
 *  (panelSpot.floorFrom). */
function panelIsClear(
  panel: FurnitureItem,
  furniture: readonly FurnitureItem[],
  floor: Pick<Floor, 'has'>,
): boolean {
  const slab = wallMountBox(panel.kind, panel.pos, panel.rot);
  const front = deviceFrontFor(panel.kind, panel.pos, panel.rot, null, () => true);
  if (!slab || !front || !floor.has(front)) return false;
  if (wallMountHungOver(panel.kind, panel.pos, panel.rot, furniture, panel.id)) return false;
  if (currentDoorOpenings().some((d) => doorwayTakes(d, panel.kind, panel.pos, panel.rot))) return false;
  return !furniture.some((o) => {
    const box = o.id === panel.id ? null : itemAabb(o);
    return !!box && boxesOverlap(slab, box);
  });
}

/** The place nearest to where a panel hangs that it can move to: one it could
 *  be hung at by hand, that a player can walk up to. Null when the walls have
 *  none. */
function panelSpot(
  panel: FurnitureItem,
  furniture: readonly FurnitureItem[],
  floor: Floor,
  openings: readonly DoorOpening[] = currentDoorOpenings(),
): { x: number; z: number; rot: Rot } | null {
  const cupolas = roomCupolas();
  const far = (s: { x: number; z: number }) => Math.hypot(s.x - panel.pos.x, s.z - panel.pos.z);
  return wallStops(panel.kind).sort((a, b) => far(a) - far(b)).find((s) => {
    const front = deviceFrontFor(panel.kind, s, s.rot, null, () => true);
    return !!front && floor.has(front)
      && cupolas.every((cupola) => cupolaClearsItem(cupola, panel.kind, s, s.rot, null))
      && wallMountVerdict(panel, s, s.rot, furniture, openings).ok;
  }) ?? null;
}

/** Where a player is on the floor: at the front of the seat they sit in, or
 *  else where they stand. */
function floorSpotOf(player: Player): { x: number; z: number } {
  const seatedId = player.getSeatedSeatId();
  const seat = seatedId ? SEATS.find((s) => s.id === seatedId) : undefined;
  const { x, z } = seat?.front ?? player.getPosition();
  return { x, z };
}

const WALL_NAMES: Record<DoorWall, string> = { 'y-': 'north', 'y+': 'south', 'x-': 'west', 'x+': 'east' };

/** Anywhere a player fits, whether or not they can get there. */
const ANY_FLOOR: Pick<Floor, 'has'> = { has: ({ x, z }) => insideRoomWalk(x, z) && playerFitsAt(x, z) };

/** The room as settleRoomPanels last left it, and where its panels hung. */
let panelsLookedAt = { room: '', hung: '' };

/** 🖥️ A room is joined, or joined again: its panels are looked at afresh. The
 *  player may come in on another side of its furniture than last time. */
export function forgetRoomPanels(): void {
  panelsLookedAt = { room: '', hung: '' };
}

/** Two players who hang one at the same time write one and the same item. Not
 *  the id "wall-computer": versions up to v0.59.0 take that out of the room of
 *  whoever hosts it, at every start. */
export const MODULE_COMPUTER_ID = 'module-computer';

/** 🖥️ The computer for a module that has none: on the south wall beside the
 *  middle, where the room sets have theirs, or as near to that as a player can
 *  walk up to. Null when the walls have no room for it. */
function missingPanel(floor: Floor): FurnitureItem | null {
  const { halfX, halfZ } = roomHalfExtents();
  const usual = { x: Math.min(1.8, Math.max(0, halfX - 1)), z: halfZ - 0.03 };
  const panel: FurnitureItem = { id: MODULE_COMPUTER_ID, kind: 'wall-computer', pos: usual, rot: 2, movable: true };
  const spot = panelSpot(panel, FURNITURE, floor);
  return spot && { ...panel, pos: { x: spot.x, z: spot.z }, rot: spot.rot };
}

/**
 * 🖥️ Every module has its computer on the wall, one that can be moved and not
 * removed (Dorkmo, 2026-12-24). A room without one, from before that was the
 * rule, gets one here. And where something blocks the one there is (a piece
 * put in front of it, a room set, a door, another player's change), it is hung
 * elsewhere. Run after a drop (commitCarry), after any change to the
 * furniture, the doors or the shape of the room, and on the way in. Only a
 * player who may edit the room does either, at the nearest place they can walk
 * up to.
 *
 * Returns what to tell the player ('' when there is nothing to tell), or null
 * when it is too early to say: a piece is in hand, the player isn't in the
 * room yet, or the room on screen isn't yet what its doc holds.
 */
export function settleRoomPanels(): string | null {
  const world = worldProvider?.();
  if (!world || !canEditRoom().ok) return '';
  const records = readAllFurniture();
  // An unseeded room has no layout of its own to write to.
  if (records.size === 0) return '';
  const shown = FURNITURE.every((o) => {
    const rec = records.get(o.id);
    return !!rec && rec.kind === o.kind && rec.x === o.pos.x && rec.z === o.pos.z && rec.rot === o.rot;
  });
  if (roomEdit.getCarriedId() || !world.isPlayerActive() || !shown || records.size !== FURNITURE.length) return null;
  const player = world.getPlayer();
  if (player.getActiveDoorId()) return null; // on the way through a door
  const floor = floorFrom(OBSTACLES, floorSpotOf(player));
  if (!floor) return null;

  const room = JSON.stringify([
    activeRoomId(), roomHalfExtents(), readCupolaWalls(), currentDoorOpenings(),
    FURNITURE.filter((o) => !isRoomTerminalKind(o.kind)).map((o) => [o.id, o.kind, o.pos, o.rot]),
  ]);
  const hung = () => JSON.stringify(roomPanels().map((o) => [o.id, o.pos, o.rot]));
  if (room === panelsLookedAt.room) {
    if (hung() === panelsLookedAt.hung) return '';
    // Only a panel moved, or went. One that nothing stands in front of stays there: two
    // players who may both edit, each in a part of the room the other can't
    // get to, would otherwise go on moving it to their own side.
    const panels = roomPanels();
    if (panels.length && panels.every((panel) => panelIsClear(panel, FURNITURE, ANY_FLOOR))) return '';
  }

  let said = '';
  if (!roomPanels().length) {
    const panel = missingPanel(floor);
    if (panel) writeFurnitureItem(panel); // on screen by the doc, as another player's would be
    said = panel
      ? `This module had no computer. One hangs on the ${WALL_NAMES[wallOfMountRot(panel.rot)]} wall now.`
      : 'This module has no computer, and no wall has room for one. Move something out of the way.';
  }
  for (const panel of roomPanels()) {
    if (panelIsClear(panel, FURNITURE, floor)) continue;
    const spot = panelSpot(panel, FURNITURE, floor);
    if (!spot) {
      said = "The room's control panel is blocked, and no wall has room for it. Move something out of its way.";
      continue;
    }
    const wall = wallOfMountRot(spot.rot);
    said = wall === wallOfMountRot(panel.rot)
      ? "The room's control panel moved along the wall, out of the way."
      : `The room's control panel moved to the ${WALL_NAMES[wall]} wall, out of the way.`;
    world.rehang(panel, spot, spot.rot);
    writeFurnitureItem(panel);
  }
  panelsLookedAt = { room, hung: hung() };
  return said;
}

// ── Door placement validity (#28 S6b — the door editor's add/tint gate) ───────

/** Mint a fresh free-door id suffix — crypto.randomUUID with the identity.ts
 *  fallback (unavailable outside secure contexts / on old engines; uniqueness,
 *  not security, is all we need). Callers prefix `d:` to mark a FREE door. */
function mintDoorId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch { /* fall through to the non-crypto shape */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

type DoorOpening = { id: string; wall: DoorWall; lateral: number };

/**
 * Every door's CURRENT opening as {wall, lateral}. 🚪 #18: one currency — a
 * record's wall+lateral IS the live physical pose for every door (the read
 * boundary shims un-migrated slots and folds legacy slide residue). #28 S6b.
 */
export function currentDoorOpenings(): DoorOpening[] {
  const openings: DoorOpening[] = [];
  // 🚪 #18: one currency — a record's wall+lateral IS the live physical pose
  // (the read boundary shims un-migrated slots and folds legacy slide
  // residue), so the old cardinal-only physical-pose detour is gone.
  const records = readAllDoorLayout();
  for (const rec of records.values()) {
    openings.push({ id: rec.id, wall: rec.wall, lateral: rec.lateral });
  }
  // 🚪 #91 PHANTOM OPENINGS: fold in the physical cardinal defaults ONLY when
  // the room is UNSEEDED (empty map ⇒ the 4 built-in doors still exist — the
  // same convention reconcileDoorLayout uses). This used to run for SEEDED
  // rooms too, so a cardinal the owner had DELETED went on blocking its old
  // slot forever: "there's a remnant of the old door and it stops me placing
  // one there" (#91). A seeded map is authoritative — a cardinal absent from
  // it does not exist. Read-path only, so it heals rooms already in that state.
  // 🚪 Only an UN-MIGRATED room conjures the four defaults. A room that has
  // declared an empty door set genuinely has no openings, and inventing four
  // would block the owner from placing their first door in any of those spots.
  if (!doorSetIsAuthoritative()) {
    for (const [id, rec] of defaultDoorLayoutRecords()) {
      openings.push({ id, wall: rec.wall, lateral: rec.lateral });
    }
  }
  return openings;
}

export type DoorPlacementVerdict = { ok: true } | { ok: false; reason: string };

/**
 * May a door of `size` sit on `wall` at along-wall `lateral`? Checks, in order:
 *  1. within the wall's lateral clamp (doorLateralLimitForWall — off the wall /
 *     too near a corner);
 *  2. its opening footprint clears every live furniture footprint (strict-
 *     inequality AABB overlap — a flush edge is fine, same rule as furniture).
 *     🖥️ The room's control panel makes way for it, as long as the walls have
 *     another place for the panel (settleRoomPanels hangs it there);
 *  3. its opening clears every OTHER door on the SAME wall (1-D interval gap:
 *     centres must be ≥ (w+w')/2 apart), excluding `excludeId`;
 *  4. 🪟 #80: its doorway (opening + posts) clears every WINDOW on that wall —
 *     the door-side mirror of world.windowClearsDoors (same 0.4 m margin),
 *     which only guards the WINDOW placement path; without this an added or
 *     moved door could slide under an existing window's cut;
 *  5. 🛢️ the long fuel tanks and ☀️ solar panels outside leave room for what
 *     comes to it.
 * Pure; drives the ADD gate and the S6c move drag's red/green tint. #28 S6b/S6c.
 */
export function validateDoorPlacement(
  wall: DoorWall,
  lateral: number,
  excludeId?: string,
): DoorPlacementVerdict {
  // 0. 🔭 A cupola wall is all glass — no doors on it.
  const cupolas = roomCupolas();
  if (cupolas.some((cupola) => cupola.wall === wall)) {
    return { ok: false, reason: 'the cupola wall takes no doors' };
  }

  // 1. On the wall, clear of the corners…
  if (Math.abs(lateral) > doorLateralLimitForWall(wall) + 1e-6) {
    return { ok: false, reason: 'too close to a corner' };
  }
  // 1b. 🔭 …and, on a side wall, clear of where a cupola starts tapering.
  if (cupolas.some((cupola) => !doorClearOfCupola(cupola, wall, lateral))) {
    return { ok: false, reason: 'too close to the cupola' };
  }

  // 2. No furniture in the opening…
  const box = doorOpeningAabb(wall, lateral);
  for (const item of FURNITURE) {
    // 🖥️ itemAabb is null for a WALL-MOUNTED panel (it is not a floor
    // obstacle), so it would slip through this loop invisibly — and then a
    // door could be added or dragged straight onto the hung room terminal,
    // the mirror image of the state wallMountVerdict rule 1 refuses. Test the
    // panel's own swept slab instead.
    if (isRoomTerminalKind(item.kind)) continue; // just below
    const ob = itemAabb(item) ?? wallMountBox(item.kind, item.pos, item.rot);
    if (!ob) continue;
    if (boxesOverlap(box, ob)) return { ok: false, reason: `blocked by ${item.id}` };
  }
  const inTheWay = roomPanels().filter((panel) => doorwayTakes({ wall, lateral }, panel.kind, panel.pos, panel.rot));
  if (inTheWay.length) {
    const player = worldProvider?.()?.getPlayer();
    const floor = player ? floorFrom(OBSTACLES, floorSpotOf(player)) : null;
    const openings = [...currentDoorOpenings().filter((o) => o.id !== excludeId), { id: '', wall, lateral }];
    const stuck = inTheWay.find((panel) => !floor || !panelSpot(panel, FURNITURE, floor, openings));
    if (stuck) return { ok: false, reason: `blocked by ${stuck.id}` };
  }

  // 2b. 🚪 #91 …and the door must be REACHABLE. Its walk target sits
  //     FRONT_INSET (1.5 m) inside the wall — deeper than the opening band —
  //     so a piece could clear the doorway and still stand exactly where the
  //     walk-through wants to put the player. The door then validated green,
  //     placed fine, and could never be used: the walk stalls at the obstacle
  //     and the watchdog abandons it. Same clearance the player collides at.
  const front = poseFromWall(wall, lateral).front;
  for (const item of FURNITURE) {
    const ob = itemAabb(item);
    if (ob && blocksStand(ob, front)) return { ok: false, reason: `${item.id} blocks the way in` };
  }

  // 3. Doors on the same wall must be MIN_DOOR_GAP apart, centre to centre
  //    (both openings share the wall axis, so this is a 1-D span test).
  //
  //    🚪 The rule used to be frame width — 2.6 m, just enough that two frames
  //    do not overlap inside the room. That was sufficient while only the four
  //    structural berths could dock. Now ANY door can grow a vestibule or take
  //    a docking adapter, and a door claims an exterior corridor as well as an
  //    interior opening, so the binding constraint moved outside: two docking
  //    envelopes need 2 × hull.EXT_DOOR_BAND = 3.6 m. The old rule approved
  //    pairs of doors that could never both be used.
  for (const other of currentDoorOpenings()) {
    if (other.id === excludeId) continue;
    if (other.wall !== wall) continue;
    if (Math.abs(other.lateral - lateral) < MIN_DOOR_GAP - 1e-6) {
      return {
        ok: false,
        reason: `too close to another door — doors need ${MIN_DOOR_GAP} m between centres so their docking envelopes clear`,
      };
    }
  }

  // 4. 🪟 #80: no window over the doorway. Windows only exist on the octagon
  //    SIDE walls (wall-neg / wall-pos on the narrow axis — square rooms:
  //    west / east); the door walls on the extrude axis are the hull's end
  //    caps and carry no windows. Reads the pure window records (this
  //    validator must stay pure) with the doorway span windowClearsDoors
  //    measures off the built group — half the physical opening plus a side
  //    post — and the same 0.4 m margin; `across` is ignored on both sides
  //    (any window on the wall claims its full along-span).
  if (OCTAGON_HULL) {
    const { halfX, halfZ } = roomHalfExtents();
    const sideSurface =
      narrowAxisFor(halfX, halfZ) === 'x'
        ? (wall === 'x-' ? 'wall-neg' : wall === 'x+' ? 'wall-pos' : null)
        : (wall === 'y-' ? 'wall-neg' : wall === 'y+' ? 'wall-pos' : null);
    if (sideSurface !== null) {
      const doorHalf = DOOR_OPENING_WIDTH / 2 + DOOR_POST_WIDTH; // opening + post
      const WINDOW_MARGIN = 0.4; // windowClearsDoors' MARGIN, mirrored
      for (const rec of readAllWindowLayout().values()) {
        if (rec.surface !== sideSurface) continue;
        if (Math.abs(rec.along - lateral) < doorHalf + rec.w / 2 + WINDOW_MARGIN) {
          return { ok: false, reason: 'a window is in the way' };
        }
      }
    }
  }

  // 5. 🛢️ No long fuel tank and ☀️ no solar panel outside, there or so far out
  //    over the wall that no module could come to the door.
  const outside = doorRefusedByHull(wall, lateral);
  return outside ? { ok: false, reason: outside } : { ok: true };
}

// ── 🔭 Cupola end wall (cupola.ts) ──────────────────────────────────────────

/** cupolaClearsItem for a piece already in the room. */
function cupolaClearsItemRecord(plan: CupolaPlan, item: FurnitureItem): boolean {
  const box = itemAabb(item);
  const gen = FURNITURE_DEFS[item.kind].obstacleBoxes;
  const featureBoxes = !box && gen ? gen(item, FURNITURE) : [];
  return cupolaClearsItem(plan, item.kind, item.pos, item.rot, box, featureBoxes);
}

export type CupolaVerdict = { ok: true } | { ok: false; reason: string };

/**
 * May the room's `wall` become a cupola? Pure; the 🔭 CUPOLA button's gate.
 *  1. it must be an END wall (where the module's octagon shows);
 *  2. no door on it — the owner removes it first (a docked door can't be);
 *  3. no side-wall door reaching into the taper;
 *  4. no furniture standing in the corners the cupola cuts off, and no wall
 *     panel hung past where it starts tapering;
 *  5. no hull window reaching into the taper, and nothing the robots put on
 *     the hull, 🛢️ long fuel tanks and ☀️ solar panels.
 */
export function validateCupolaWall(wall: CupolaWall): CupolaVerdict {
  const { halfX, halfZ } = roomHalfExtents();
  const plan = cupolaPlan({ halfX, halfZ }, wall);
  if (!plan) return { ok: false, reason: `the ${wall} wall is a side wall — only an end wall can be a cupola` };
  const openings = currentDoorOpenings();
  if (openings.some((o) => o.wall === wall)) {
    return { ok: false, reason: `remove the door on the ${wall} wall first` };
  }
  const intruder = openings.find((o) => !doorClearOfCupola(plan, o.wall, o.lateral));
  if (intruder) {
    return { ok: false, reason: `move ${doorDisplayName(intruder.id)} away from the ${wall} end first` };
  }
  for (const item of FURNITURE) {
    if (!cupolaClearsItemRecord(plan, item)) {
      return { ok: false, reason: `move ${item.id} away from the ${wall} end first` };
    }
  }
  // 5. …nor a hull window reaching into the taper (the strips end there).
  const [lo, hi] = cupolaStripRun(plan, plan.profile.longHalf);
  if ([...readAllWindowLayout().values()].some((rec) => !windowInRun(rec, [lo, hi]))) {
    return { ok: false, reason: `move the window near the ${wall} end first` };
  }
  const outside = fittingsToBe().find((f) => !inRun(f, [lo, hi]));
  if (outside) {
    return { ok: false, reason: `take off ${aFitting(outside).replace(/^an? /, 'the ')} outside that reaches to the ${wall} end first` };
  }
  return { ok: true };
}

/**
 * ⚖️ A cupola and a door, window or piece of furniture that conflicts with it,
 * written at the same moment by two players, can both land: each was checked
 * against a doc that did not yet hold the other. Every game reaches the same
 * verdict from the merged docs, so an editor's game clears the cupola (an
 * idempotent write) and the other change stands. A stored wall that is no
 * longer an end wall is cleared the same way. Run after any change to the
 * floor plan, doors, windows or furniture, and once on join; returns true
 * when it cleared.
 */
export function settleCupolaConflicts(): boolean {
  const walls = readCupolaWalls();
  if (!walls.length) return false;
  const valid = walls.filter((wall) => cupolaPlan(roomHalfExtents(), wall) && validateCupolaWall(wall).ok);
  if (valid.length === walls.length) return false;
  if (!canEditRoom().ok) return false;
  writeCupolaWalls(valid);
  return true;
}

// ── Window placement validity (#80 S4 — the window editor's add/tint gate) ─────

/** 🪟 #80: windows are holes in the octagon side walls, so the ＋ WINDOW
 *  affordance rides the same octagon flag world.ts reads. Octagon is now the
 *  DEFAULT hull — disable with `?octagon=0` (e.g. to compare the legacy box). */
const OCTAGON_HULL = new URLSearchParams(window.location.search).get('octagon') !== '0';

export type WindowPlacementVerdict = { ok: true } | { ok: false; reason: string };

/** 🪟 #80 S4/resize: metres per resize-key press, and the smallest a window may
 *  shrink to. The manual resize clamps to [MIN, surface limit]. */
const WINDOW_RESIZE_STEP = 0.25;
const WINDOW_MIN_SIZE = 0.5;

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Friendly labels for the surface selector chip. */
const SURFACE_LABEL: Record<HullSurface, string> = {
  'wall-neg': 'Wall −',
  'wall-pos': 'Wall +',
  'roof-neg': 'Eave −',
  'roof-pos': 'Eave +',
  ridge: 'Ridge (skylight)',
  'basement-neg': 'Chamfer −',
  'basement-pos': 'Chamfer +',
  floor: 'Floor (pool bottom)',
};

/** 🖼️ Labels for the wallpaper panel's Surface row (issue 326): the window
 *  chips, plus the two octagon end walls and the room floor. The `floor`
 *  strip is the basement floor under the deck, so here it says where it
 *  shows: through a pool. */
const WALLPAPER_SURFACE_LABEL: Record<WallpaperSurface, string> = {
  ...SURFACE_LABEL,
  'cap-neg': 'End wall −',
  'cap-pos': 'End wall +',
  deck: 'Room floor',
  floor: 'Pool bottom',
};

/**
 * May a `w`×`h` window sit on `surface` at (along, across)? A window only needs
 * to clear the OTHER windows on the SAME surface — a 2-D interval-overlap test
 * on their centres (|Δalong| < (w+w')/2 AND |Δacross| < (h+h')/2), since windows
 * can now stack on tall strips. `excludeId` skips the window being edited. The
 * run/edge clamps are applied by the caller before this, and octagonHull clamps
 * again when it cuts the hole. Furniture is irrelevant, but 🛢️ a long fuel tank
 * or ☀️ a solar panel outside would lie over the glass. Pure; drives both the ADD gate and the
 * ghost's red/green.
 */
export function validateWindowPlacement(
  surface: HullSurface,
  along: number,
  across: number,
  w: number,
  h: number,
  excludeId?: string,
): WindowPlacementVerdict {
  // A window bigger than the strip can't be cut (the hull drops overflowing
  // holes to avoid broken triangulation), so reject it here — the ghost reads
  // red instead of committing a window that would silently fail to render.
  if (!windowFitsSurface(surface, w, h)) {
    return { ok: false, reason: 'too big for this surface' };
  }
  for (const rec of readAllWindowLayout().values()) {
    if (rec.id === excludeId) continue;
    if (rec.surface !== surface) continue;
    if (
      Math.abs(rec.along - along) < (w + rec.w) / 2 &&
      Math.abs(rec.across - across) < (h + rec.h) / 2
    ) {
      return { ok: false, reason: 'overlaps another window' };
    }
  }
  // 🖥️ …and no cutting a hole through a hung panel. Furniture is otherwise
  // irrelevant to windows (they are holes in the shell, well above the floor),
  // but a WALL-MOUNTED panel hangs at that height on that surface — and it is
  // invisible to every furniture check here because its footprint is null.
  // The mirror of wallMountVerdict rule 2, which stops the panel moving onto a
  // window; without this the window could simply be cut over the panel.
  const wall = wallForSideSurface(surface);
  if (wall !== null) {
    for (const item of FURNITURE) {
      if (wallOf(item.kind, item.pos, item.rot) !== wall || !reachedBy(item.kind, { across, h })) continue;
      const itemAlong = wall === 'y-' || wall === 'y+' ? item.pos.x : item.pos.z;
      if (Math.abs(itemAlong - along) < w / 2 + wallMountHalfWidth(item.kind) + WINDOW_PANEL_MARGIN) {
        return { ok: false, reason: `${item.id} is on that wall` };
      }
    }
  }
  const outside = sideTaken(surface, along, w / 2);
  return outside ? { ok: false, reason: `${outside} is on the outside there` } : { ok: true };
}

/** Clear margin between a window cut and a wall-mounted panel (metres) — the
 *  same 0.4 m the door/window rules use between a doorway and a window. */
const WINDOW_PANEL_MARGIN = 0.4;

/**
 * The room wall a hull SIDE surface corresponds to, or null for the surfaces
 * that carry no wall-mounted furniture (roof, basement, and the end caps on
 * the extrude axis). Windows are indexed by hull surface while furniture is
 * placed against walls, so the two vocabularies have to meet somewhere; this
 * is the single place they do. Mirrors the sideSurface derivation in
 * validateDoorPlacement check 4 and wallMountVerdict rule 2, read backwards.
 */
function wallForSideSurface(surface: HullSurface): DoorWall | null {
  const { halfX, halfZ } = roomHalfExtents();
  const narrowIsX = narrowAxisFor(halfX, halfZ) === 'x';
  if (surface === 'wall-neg') return narrowIsX ? 'x-' : 'y-';
  if (surface === 'wall-pos') return narrowIsX ? 'x+' : 'y+';
  return null;
}

/** 🏗️ Why a door that the robots' work holds can't be moved. */
const doorStays = ({ kind }: HoldingBuild): string => `${holdText(kind)} It stays where it is until that is done.`;

/** 🔌 A charging dock whose own robot isn't at it: it brings none back out of the inventory. */
const isEmptyDock = ({ id, kind }: FurnitureItem): boolean => kind === 'charging-dock' && robotHome(id) !== id;

// ── Highlight tints ───────────────────────────────────────────────────────────

/** Hover: soft gold emissive wash (docking-terminal palette). */
const HOVER_EMISSIVE = 0xd4a84b;
const HOVER_INTENSITY = 0.28;
/** Selected: stronger, brighter gold. */
const SELECT_EMISSIVE = 0xf0c060;
const SELECT_INTENSITY = 0.65;
/** Carrying, current spot valid: green wash. */
const CARRY_VALID_EMISSIVE = 0x35d06a;
const CARRY_VALID_INTENSITY = 0.55;
/** Carrying, current spot invalid: red wash. */
const CARRY_INVALID_EMISSIVE = 0xe03636;
const CARRY_INVALID_INTENSITY = 0.6;

/** 🚪 #91: door centres live on the integer grid lines, so aligning a clamp
 *  edge inward is a plain floor/ceil. (Used to branch on door size.) */
const doorGridFloor = (v: number): number => Math.floor(v);
const doorGridCeil = (v: number): number => Math.ceil(v);

/** A material we can emissive-tint (MeshStandardMaterial and friends). */
type EmissiveMaterial = THREE.Material & { emissive: THREE.Color; emissiveIntensity: number };

function isEmissiveMaterial(mat: THREE.Material): mat is EmissiveMaterial {
  return (mat as Partial<EmissiveMaterial>).emissive instanceof THREE.Color;
}

class RoomEditController {
  private active = false;
  private world: World | null = null;

  /** Raycastable meshes of MOVABLE items AND door groups, rebuilt on enter(). */
  private raycastTargets: THREE.Mesh[] = [];
  /** mesh → owning furniture item id OR door id (see doorIds to disambiguate). */
  private meshToItem: Map<THREE.Object3D, string> = new Map();
  /** id → that item/door's meshes (tint application/removal). */
  private itemMeshes: Map<string, THREE.Mesh[]> = new Map();
  /** 🚪 #28 S6b: the ids in the index that are DOORS (not furniture) — so
   *  select/hover/remove branch to the door path (writeDoorLayout / deleteDoorLayout,
   *  no OBSTACLES/seat/inventory teardown). Rebuilt with the door raycast slice. */
  private doorIds: Set<string> = new Set();
  /** 🚪 #28 S6b: ADD-door sub-mode — the next floor click PLACES a door instead
   *  of selecting. Toggled by the ＋ DOOR button; reset on place / exit. */
  private addDoorMode = false;
  /** Door id armed for a LAST-door removal (two-click confirm) — see
   *  removeSelectedDoor. Cleared on any other removal or on exit. */
  private lastDoorRemovalArmed: string | null = null;
  /** 🚪 #28 S6b/ghost: the translucent door PREVIEW that follows the pointer
   *  while add-door is armed — a single reusable box mesh (built on arm, hidden
   *  on disarm, disposed on exit), tinted GREEN(valid)/RED(invalid) exactly like
   *  the furniture carry so doors and furniture feel the same. It is NEVER added
   *  to the raycast index or written to the door doc — pure transient visual. */
  private doorGhost: THREE.Mesh | null = null;
  /** 🚪 #28 S6b/ghost: the ghost's current snapped placement + its last verdict.
   *  The click commit reads THIS (not a fresh recompute) so the door drops
   *  exactly where the preview showed. Null while the ghost is hidden / the
   *  pointer is off the floor plane. */
  private ghostDoor: { wall: DoorWall; lateral: number; verdict: DoorPlacementVerdict } | null = null;

  /** 🪟 #80 S4: the ids in the index that are WINDOWS (not furniture/doors) — so
   *  select/hover/remove branch to the window path (writeWindowLayout /
   *  deleteWindowLayout). Rebuilt with the window raycast slice. */
  private windowIds: Set<string> = new Set();
  /** 🪟 #80 S4: ADD-window sub-mode — the next click PLACES a window on the
   *  ACTIVE surface (windowSurface) instead of selecting. Toggled by ＋ WINDOW. */
  private addWindowMode = false;
  /** 🪟 #80 S4: the hull surface the next window lands on. The pointer positions
   *  the window ON this surface's plane; the SURFACE selector chip cycles it.
   *  Fixed-iso camera (yaw only, no pitch) can't reach the horizontal ridge /
   *  floor by picking geometry, so the surface is chosen explicitly. */
  private windowSurface: HullSurface = 'wall-neg';
  /** 🪟 #80 S4: the translucent green/red window PREVIEW following the pointer
   *  while add-window is armed — one reusable box (built on arm, re-oriented on
   *  surface switch, hidden on disarm, disposed on exit). */
  private windowGhost: THREE.Mesh | null = null;
  /** 🪟 #80 S4: the ghost box's current geometry size, so it only rebuilds when
   *  the size changes (per surface / manual resize). */
  private windowGhostSize = { w: 0, h: 0 };
  /** 🪟 #80 S4/resize: a MANUAL size override for the ghost (null ⇒ auto-fit per
   *  surface). Set by the resize keys while arming; cleared on cycle / disarm /
   *  F. The committed window stores this size. */
  private windowSizeOverride: { w: number; h: number } | null = null;
  /** 🪟 #80 S4: the window ghost's current snapped placement + last verdict; the
   *  click commit reads THIS so the window drops where the preview showed. */
  private ghostWindow:
    | { surface: HullSurface; along: number; across: number; verdict: WindowPlacementVerdict }
    | null = null;

  private hoveredId: string | null = null;
  private selectedId: string | null = null;

  /**
   * Live carry (E3), or null. While non-null the group at `group` follows
   * the pointer (snapped); the registry item and OBSTACLES stay untouched
   * until commit, so cancel is a pure visual restore.
   */
  private carrying: {
    itemId: string;
    item: FurnitureItem;
    group: THREE.Group;
    /** 🛰️ Stack anchor at pickup — restored on cancel (the snap writes the
     *  CANDIDATE anchor straight onto the item so validate/commit read it). */
    originMountParent: string | undefined;
    candidatePos: { x: number; z: number };
    candidateRot: Rot;
    valid: boolean;
    /** Currently-reachable fronts that must survive the move (fixed for the
     *  whole carry — the pre-move grid can't change while we hold the item). */
    requiredReachable: Needed[];
    /** 🚪 The doors the player could walk to at pickup, to name the ones the
     *  item blocks once it is put down. */
    openDoors: string[];
    /** Flood origin captured at pickup — the per-frame fallback when the
     *  player's live cell is transiently blocked (mid stand-up slide). */
    floodOrigin: { x: number; z: number };
  } | null = null;

  /**
   * 🚪 #28 S6c: live door MOVE (drag-along-wall), or null. The furniture carry's
   * shape reduced to 1-D: while non-null the ACTUAL door group slides along its
   * OWN wall following the pointer (snapped + clamped), tinted with the same
   * green/red carry emissive. WALL-LOCKED by owner decision — the wall never
   * changes mid-drag (cross-wall moves are remove + re-add). Nothing is written
   * until the drop, so cancel is a pure re-pose from `originLateral`.
   */
  private doorDrag: {
    doorId: string;
    group: THREE.Group;
    /** The door's PHYSICAL wall — fixed for the whole drag (wall-locked).
     *  Physical currency for every door — the record's wall. */
    wall: DoorWall;
    originLateral: number;
    candidateLateral: number;
    valid: boolean;
  } | null = null;

  /**
   * Original emissive state, saved ONCE per material on first tint and
   * restored EXACTLY on clear (dedupe map — several meshes of one item may
   * share a material instance). Furniture materials only ever land here, but
   * the shared rig OUTLINE_MAT is guarded against anyway (#27's lesson).
   */
  private savedEmissive: Map<EmissiveMaterial, { hex: number; intensity: number }> = new Map();

  /** Floating label showing the selected item's id. */
  private labelEl: HTMLDivElement | null = null;
  /** Floating ✕ REMOVE button under the label (#53) — shown while selected. */
  private removeBtnEl: HTMLButtonElement | null = null;
  /** Persistent DONE EDITING button — the always-visible exit affordance
   *  (edit mode previously advertised only a transient "ESC exits" hint, so a
   *  swallowed Esc left the player with no obvious way out). */
  private exitBtnEl: HTMLButtonElement | null = null;
  /** 🚪 #28 S6b: persistent ＋ DOOR button (under DONE EDITING) — toggles the
   *  add-door sub-mode; its border/colour flip to green while armed. */
  private addDoorBtnEl: HTMLButtonElement | null = null;
  /** 🪟 #80 S4: persistent ＋ WINDOW button (under ＋ DOOR) — toggles the
   *  add-window sub-mode; only shown under the octagon-hull preview. */
  private addWindowBtnEl: HTMLButtonElement | null = null;
  /** 🖼️ #80 S6: persistent 🖼 WALLPAPER button (under ＋ WINDOW) — toggles the
   *  wall-covering sub-mode; only shown under the octagon-hull preview. */
  private wallpaperBtnEl: HTMLButtonElement | null = null;
  /** 🖼️ #80 S6: the wall-covering editor is armed (pick a surface + preset —
   *  applies live to the hull). Exclusive with add-door / add-window. */
  private wallpaperMode = false;
  /** The surface being re-skinned: any of the 8 strips, an end wall or the
   *  room floor (wallpaper.WALLPAPER_SURFACES). */
  private wallpaperSurface: WallpaperSurface = 'wall-neg';
  /** Whether the 🖼 WALLPAPER button belongs on screen for the current scope
   *  (interior + octagon) — so disarming add-window can restore it. */
  private wallpaperEligible = false;
  private labelAnchor = new THREE.Vector3();
  /** Top of the selected item's bounding box (label anchor height). */
  private selectedTopY = 0;

  /** 🖱️ Right-click context menu (MOVE / DELETE on a movable item). */
  private ctxMenuEl: HTMLDivElement | null = null;
  /** Dismiss listeners live only while the menu is open. */
  private ctxDismissPointer: ((e: PointerEvent) => void) | null = null;
  private ctxDismissKey: ((e: KeyboardEvent) => void) | null = null;
  /** Edit mode was auto-entered by a context-menu action — auto-exit when
   *  that action resolves (drop committed / cancelled / delete done). */
  private autoEntered = false;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  /** 🪟 #80 S4: scratch for the surface math-plane raycast (reused per move). */
  private windowPlane = new THREE.Plane();
  private windowAnchor = new THREE.Vector3();
  private windowHit = new THREE.Vector3();
  /** Last pointer position (client px) — lets the surface selector re-pose the
   *  ghost immediately on a surface switch, without waiting for a mousemove. */
  private lastPointer = { x: 0, y: 0, has: false };

  constructor() {
    // Esc precedence — same e.target guards as the phone (#31) and
    // device-focus (#33 D0.3) handlers, deferring to both owners:
    //  (1) a focused form field owns Esc (room-name editor, chat) —
    //      guard on e.target, not document.activeElement (#31's lesson).
    //  (2) phone open → #31's handler owns Esc.
    //  (3) device focus live → deviceFocus's handler owns Esc (can't overlap
    //      with edit mode by construction, but guard anyway).
    //  (4) otherwise Esc exits an active edit mode.
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.active) return;
      if (isFormFieldTarget(e.target as HTMLElement | null)) {
        return;
      }
      if (document.getElementById('spacephone-container')?.classList.contains('active')) {
        return; // #31 owns Esc while the phone is open
      }
      e.preventDefault();
      // E3: a live carry consumes the first Esc (cancel back to origin);
      // a second Esc then exits edit mode as before.
      if (this.carrying) {
        this.cancelCarry('user');
        return;
      }
      // 🚪 #28 S6c: a live door drag consumes the first Esc the same way
      // (cancel back to the origin lateral).
      if (this.doorDrag) {
        this.cancelDoorDrag('user');
        return;
      }
      // 🚪 #28 S6b: an armed add-door sub-mode consumes the first Esc too.
      if (this.addDoorMode) {
        this.setAddDoorMode(false);
        return;
      }
      // 🪟 #80 S4: ditto an armed add-window sub-mode.
      if (this.addWindowMode) {
        this.setAddWindowMode(false);
        return;
      }
      // 🖼️ #80 S6: ditto an armed wallpaper sub-mode.
      if (this.wallpaperMode) {
        this.setWallpaperMode(false);
        return;
      }
      this.exit();
    });

    // E3: right-click cancels a live carry (same restore path as Esc).
    // 🚪 #28 S6c: ditto a live door drag.
    // 🖱️ Otherwise, right-click on a movable item — in edit mode OR the plain
    // room view — opens the MOVE / DELETE context menu (owner-gated).
    window.addEventListener('contextmenu', (e) => {
      if (this.active && (this.carrying || this.doorDrag)) {
        e.preventDefault();
        if (this.carrying) this.cancelCarry('user');
        else this.cancelDoorDrag('user');
        return;
      }
      this.hideContextMenu();
      // Only right-clicks landing on the game canvas, in the plain isometric
      // view (zoom 2, ortho camera — the same preconditions as enter()).
      const canvas = window.gameRenderer?.renderer?.domElement;
      if (!canvas || e.target !== canvas) return;
      // The native context menu is never useful over the game canvas — suppress
      // it for every canvas right-click, including the early-return cases below.
      e.preventDefault();
      const zoomView = (window as unknown as { multiScaleZoom?: { getLevel?: () => number } }).multiScaleZoom;
      const camera = window.gameRenderer?.camera;
      if ((zoomView?.getLevel?.() ?? 2) !== 2 || !(camera instanceof THREE.OrthographicCamera)) return;
      const world = this.world ?? worldProvider?.();
      if (!world) return;
      const hit = this.active
        ? this.pickItemAt(e.clientX, e.clientY)
        : this.pickMovableItemAt(world, e.clientX, e.clientY);
      if (!hit || this.doorIds.has(hit) || this.windowIds.has(hit)) return; // furniture only — doors/windows have their own editors
      const perm = canEditRoom();
      if (!perm.ok) {
        showHint(perm.reason);
        return;
      }
      this.showContextMenu(hit, e.clientX, e.clientY);
    });

    // 🪟 #80 S4: [ / ] cycle the active window surface while add-window is armed.
    window.addEventListener('keydown', (e) => {
      if (!this.active || !this.addWindowMode) return;
      if (e.key !== '[' && e.key !== ']') return;
      if (isFormFieldTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      this.cycleWindowSurface(e.key === ']' ? 1 : -1);
    });

    // 🪟 #80 S4/resize: , . resize width · ↑ ↓ resize height · F re-apply auto-fit.
    // Active while ADD-window is armed (resizes the ghost) OR a window is selected
    // (resizes it live). Bare , . only — Shift+, . is the camera-rotation chord.
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const armed = this.addWindowMode;
      const selWin = !!this.selectedId && this.windowIds.has(this.selectedId);
      if (!armed && !selWin) return;
      let dw = 0;
      let dh = 0;
      let auto = false;
      if (e.key === ',' && !e.shiftKey) dw = -WINDOW_RESIZE_STEP;
      else if (e.key === '.' && !e.shiftKey) dw = WINDOW_RESIZE_STEP;
      else if (e.key === 'ArrowUp') dh = WINDOW_RESIZE_STEP;
      else if (e.key === 'ArrowDown') dh = -WINDOW_RESIZE_STEP;
      else if (e.key === 'f' || e.key === 'F') auto = true;
      else return;
      if (isFormFieldTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      if (armed) {
        if (auto) this.resetGhostAuto();
        else this.resizeGhost(dw, dh);
      } else {
        this.resizeSelectedWindow(dw, dh, auto);
      }
    });

    // E3: R rotates the carried item a quarter-turn CCW (cheap on the
    // existing rotXZ machinery — itemAabb/snapItemPos/buildSeatList already
    // understand rot, so this is candidateRot + group.rotation.y + re-snap).
    window.addEventListener('keydown', (e) => {
      if (!this.active || !this.carrying) return;
      if (e.key !== 'r' && e.key !== 'R') return;
      if (isFormFieldTarget(e.target as HTMLElement | null)) return;
      this.rotateCarry();
    });

    // #53: X / Delete removes the SELECTED item to the room inventory.
    // Not while carrying (nor mid door drag — 🚪 #28 S6c) — a held item must
    // be placed or cancelled first (Esc / right-click own that path), so the
    // origin restore stays a pure visual concern and removal always acts on a
    // committed registry pose.
    window.addEventListener('keydown', (e) => {
      if (!this.active || this.carrying || this.doorDrag || !this.selectedId) return;
      if (e.key !== 'x' && e.key !== 'X' && e.key !== 'Delete') return;
      if (isFormFieldTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      this.removeSelected();
    });
  }

  /** True while edit mode owns canvas clicks (guard in main.ts onCanvasClick). */
  public isEditModeActive(): boolean {
    return this.active;
  }

  /** Currently selected item id, or null (debug/verification handle). */
  public getSelectedId(): string | null {
    return this.selectedId;
  }

  /** Id of the item being carried, or null (debug/verification handle). */
  public getCarriedId(): string | null {
    return this.carrying?.itemId ?? null;
  }

  /** Whether the current carry position is a valid drop (debug/verification). */
  public isCarryValid(): boolean {
    return this.carrying?.valid ?? false;
  }

  /** Current snapped carry candidate pose, or null (debug/verification). */
  public getCarryCandidate(): { x: number; z: number; rot: Rot } | null {
    return this.carrying
      ? { ...this.carrying.candidatePos, rot: this.carrying.candidateRot }
      : null;
  }

  /** 🚪 #28 S6c: id of the door being dragged along its wall, or null. */
  public getDoorDragId(): string | null {
    return this.doorDrag?.doorId ?? null;
  }

  /** 🚪 #28 S6c: current snapped drag lateral + validity (debug/verification). */
  public getDoorDragCandidate(): { lateral: number; valid: boolean } | null {
    return this.doorDrag
      ? { lateral: this.doorDrag.candidateLateral, valid: this.doorDrag.valid }
      : null;
  }

  /** 🛰️ Hull scope active: camera pulled back + side walls dropped so the
   *  OUTSIDE of the module is visible and clickable. Same edit machinery. */
  private hullScope = false;
  private savedCameraZoom: number | null = null;

  /**
   * Enter edit mode from the plain isometric room view. Reached via the wall
   * computer's EDIT ROOM / EDIT HULL buttons AFTER the device focus has
   * released (deviceFocus.releaseThen continuation) — so the ortho camera is
   * live. `scope` 'hull' (owner request: "how do I edit the outside?") is the
   * SAME edit mode presented differently: the ortho camera zooms out to
   * frame the hull margin and the side walls hide, so exterior mounts and
   * stacks can be selected, carried and placed like any furniture.
   */
  public enter(world: World, scope: 'interior' | 'hull' = 'interior'): void {
    if (this.active) return;

    const perm = canEditRoom();
    if (!perm.ok) {
      showHint(perm.reason);
      return;
    }

    // Only from the plain isometric view: ortho camera live, zoom level 2
    // (same guard shape as deviceFocus.onArrived).
    const zoomView = (window as unknown as { multiScaleZoom?: { getLevel?: () => number } }).multiScaleZoom;
    const zoomLevel = zoomView?.getLevel?.() ?? 2;
    const camera = window.gameRenderer?.camera;
    if (zoomLevel !== 2 || !(camera instanceof THREE.OrthographicCamera)) {
      return;
    }

    this.world = world;
    this.active = true;
    if (scope === 'hull') {
      this.hullScope = true;
      this.savedCameraZoom = camera.zoom;
      const room = roomViewHeight(roomHalfExtents());
      camera.zoom *= room / (room + 13); // frame the room + a hull margin on every side
      camera.updateProjectionMatrix();
      world.setHullEditView(true);
    }
    this.buildRaycastIndex(world);
    window.addEventListener('mousemove', this.onMouseMove);
    world.setEditMode(true);
    this.showExitButton();
    // 🚪 #28 S6b: the ＋ DOOR affordance is interior-scope only (doors live on the
    // room walls, not the hull margin).
    if (scope !== 'hull') this.showAddDoorButton();
    // 🪟 #80 S4: the ＋ WINDOW affordance rides the octagon-hull preview only
    // (windows are holes in the octagon side walls) and is interior-scope.
    if (scope !== 'hull' && OCTAGON_HULL) this.showAddWindowButton();
    // 🖼️ #80 S6: the 🖼 WALLPAPER affordance is octagon-only + interior-scope too.
    if (scope !== 'hull' && OCTAGON_HULL) {
      this.wallpaperEligible = true;
      this.showWallpaperButton();
    }
    showHint(scope === 'hull'
      ? 'HULL EDIT — drag tanks/engines onto the walls or each other · stacks cap at 3 · X removes · DONE EDITING (or ESC) exits'
      : `EDIT MODE — click furniture / a door${OCTAGON_HULL ? ' / a window' : ''} to select · ＋ DOOR${OCTAGON_HULL ? ' / ＋ WINDOW / 🖼 WALLPAPER' : ''} · X removes · DONE EDITING (or ESC) exits`, 4000);
  }

  /** Leave edit mode: restore every tint, hide grid + label, detach hover. */
  public exit(): void {
    if (!this.active) return;
    this.autoEntered = false; // 🖱️ any explicit exit ends a context-menu session
    this.hideContextMenu();
    this.cancelCarry('teardown'); // E3: never exit with an item in hand
    this.cancelDoorDrag('teardown'); // 🚪 #28 S6c: nor with a door in hand
    this.setAddDoorMode(false); // 🚪 #28 S6b: drop any armed add-door sub-mode
    this.setAddWindowMode(false); // 🪟 #80 S4: drop any armed add-window sub-mode
    this.setWallpaperMode(false); // 🖼️ #80 S6: drop any armed wallpaper sub-mode
    this.wallpaperEligible = false;
    this.setHovered(null);
    this.setSelected(null);
    this.hideExitButton();
    this.hideAddDoorButton();
    this.hideAddWindowButton();
    this.hideWallpaperButton();
    this.disposeDoorGhost(); // 🚪 #28 S6b/ghost: no leaked preview after the session
    this.disposeWindowGhost(); // 🪟 #80 S4/ghost: ditto the window preview
    window.removeEventListener('mousemove', this.onMouseMove);
    this.setCanvasCursor('');
    // 🛰️ Undo the hull-scope presentation before the world reference drops.
    if (this.hullScope) {
      const camera = window.gameRenderer?.camera;
      if (camera instanceof THREE.OrthographicCamera && this.savedCameraZoom !== null) {
        camera.zoom = this.savedCameraZoom;
        camera.updateProjectionMatrix();
      }
      this.world?.setHullEditView(false);
      this.hullScope = false;
      this.savedCameraZoom = null;
    }
    this.world?.setEditMode(false);
    this.raycastTargets = [];
    this.meshToItem.clear();
    this.itemMeshes.clear();
    this.doorIds.clear();
    this.windowIds.clear();
    this.savedEmissive.clear();
    this.world = null;
    this.active = false;
  }

  /**
   * Instant teardown for external interruptions — morph restart
   * (world.startMorph), zoom leaving level 2, solar map opening. A live
   * carry cancels back to its origin first (plan §4.5 — the original
   * obstacle never left OBSTACLES, so this is a pure visual restore).
   */
  public forceExit(): void {
    this.cancelCarry('teardown');
    this.exit();
  }

  /**
   * Edit-mode click routing (from main.ts onCanvasClick, BEFORE the keypad →
   * door → device passes). Navigation is suppressed by the caller returning
   * early. Three-way:
   *  - carrying → the click is a COMMIT attempt at the (snapped) click point
   *  - clicking the already-SELECTED movable item → pick it up (E3)
   *  - otherwise → select / deselect (E2 behaviour)
   */
  public handleClick(event: MouseEvent): void {
    if (!this.active) return;

    if (this.carrying) {
      // Ignore clicks landing on HUD/overlay elements — only canvas clicks
      // count as a place attempt (mirrors the hover e.target guard).
      const canvas = window.gameRenderer?.renderer?.domElement;
      if (canvas && event.target !== canvas) return;
      // Track the click point first (a commit without a preceding mousemove —
      // e.g. synthetic clicks — must still place AT the click).
      this.updateCarryFromPointer(event.clientX, event.clientY);
      this.commitCarry();
      return;
    }

    // 🚪 #28 S6c: a live door drag — the click is a DROP attempt at the snapped
    // wall point (track first, mirroring the carry: a synthetic click with no
    // preceding mousemove must still drop AT the click).
    if (this.doorDrag) {
      const canvas = window.gameRenderer?.renderer?.domElement;
      if (canvas && event.target !== canvas) return;
      this.updateDoorDragFromPointer(event.clientX, event.clientY);
      this.commitDoorDrag();
      return;
    }

    // 🚪 #28 S6b: ADD-door sub-mode consumes the next canvas click to PLACE a
    // door at the (snapped) clicked wall point, instead of selecting.
    if (this.addDoorMode) {
      const canvas = window.gameRenderer?.renderer?.domElement;
      if (canvas && event.target !== canvas) return;
      this.tryPlaceDoorAt(event.clientX, event.clientY);
      return;
    }

    // 🪟 #80 S4: ADD-window sub-mode consumes the next canvas click to PLACE a
    // window at the (snapped) clicked side-wall point, instead of selecting.
    if (this.addWindowMode) {
      const canvas = window.gameRenderer?.renderer?.domElement;
      if (canvas && event.target !== canvas) return;
      this.tryPlaceWindowAt(event.clientX, event.clientY);
      return;
    }

    const hit = this.pickItemAt(event.clientX, event.clientY);
    if (hit && hit === this.selectedId) {
      // 🚪 #28 S6c: clicking the already-selected DOOR picks it up — the same
      // click-to-carry gesture as furniture, constrained to the door's wall.
      // (A selected WINDOW falls through to beginCarry, which no-ops on a
      // non-furniture id — windows don't drag.)
      if (this.doorIds.has(hit)) this.beginDoorDrag(hit);
      else this.beginCarry(hit);
      return;
    }
    this.setSelected(hit);
    // 🪟 #80 S4/resize: advertise the resize keys when a window is selected.
    if (hit && this.windowIds.has(hit)) {
      showHint('Window selected — , . / ↑ ↓ resize · F auto-fit · X removes', 3000);
    }
  }

  /**
   * Per-frame drive (called from World.update, next to deviceFocus.update):
   * force-exit when the view stops being the plain isometric room (zoom left
   * level 2 / solar map overlay opened) and reproject the selection label.
   */
  public update(): void {
    if (!this.active) return;

    const zoomView = (window as unknown as { multiScaleZoom?: { getLevel?: () => number } }).multiScaleZoom;
    if ((zoomView?.getLevel?.() ?? 2) !== 2) {
      this.forceExit();
      return;
    }
    const mapOverlay = document.getElementById('solarmap-overlay');
    if (mapOverlay && mapOverlay.style.display !== 'none' && mapOverlay.style.display !== '') {
      this.forceExit();
      return;
    }

    // E3: re-validate the carry every frame — the candidate spot is fixed
    // between mousemoves but PLAYERS keep walking (WASD stays live in edit
    // mode, and remotes move on their own), so validity can flip in place.
    if (this.carrying) this.revalidateCarry();

    this.updateLabelPosition();
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** Index the meshes of every MOVABLE furniture group AND every door group for
   *  raycasting (#28 S6b: doors are hoverable / selectable / removable too). */
  private buildRaycastIndex(world: World): void {
    this.raycastTargets = [];
    this.meshToItem.clear();
    this.itemMeshes.clear();
    this.doorIds.clear();
    this.windowIds.clear();
    for (const item of FURNITURE) {
      if (!item.movable) continue;
      const group = world.furnitureGroups.get(item.id);
      if (!group) continue;
      const meshes: THREE.Mesh[] = [];
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshes.push(obj);
          this.meshToItem.set(obj, item.id);
          this.raycastTargets.push(obj);
        }
      });
      this.itemMeshes.set(item.id, meshes);
    }
    this.indexDoorGroups(world);
    this.indexWindowGroups(world);
  }

  /**
   * 🚪 #28 S6b: add every door group's meshes to the raycast index (invisible
   * click box included — it still raycasts). Kept SEPARATE from the furniture
   * loop so onDoorLayoutChanged can rebuild just this slice after an add/remove
   * without disturbing furniture selection. Door ids land in `doorIds` so
   * select/hover/remove branch to the door path.
   */
  private indexDoorGroups(world: World): void {
    const groups = world.dockingSystem?.getDoorGroups();
    if (!groups) return;
    for (const [doorId, group] of groups) {
      const meshes: THREE.Mesh[] = [];
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshes.push(obj);
          this.meshToItem.set(obj, doorId);
          this.raycastTargets.push(obj);
        }
      });
      this.itemMeshes.set(doorId, meshes);
      this.doorIds.add(doorId);
    }
  }

  /**
   * 🚪 #28 S6b: rebuild ONLY the door slice of the raycast index from the current
   * door groups, preserving the current selection by id — called by
   * world.reconcileDoorLayout after a local/remote add/remove/rebuild (the door
   * doc observer fires it synchronously). Materials of a REMOVED door were
   * already disposed by syncDoorGroups, so this only drops stale map entries (no
   * tint restore on dead handles); a SURVIVING selected door keeps its
   * saved-emissive entry and gets its select tint re-asserted (its group may
   * have been rebuilt). Unlike the furniture reconcile's forceExit+enter, the
   * selection is NOT dropped on every edit.
   */
  public onDoorLayoutChanged(): void {
    const world = this.world;
    if (!this.active || !world) return;

    // 🚪 #28 S6c: a doorLayout change landing MID-DRAG is a REMOTE edit (our
    // own drop ends the drag before writing, so its echo never gets here with
    // one live). The reconcile that fired us may have re-posed, rebuilt or
    // disposed the dragged group, so the stashed origin is no longer the truth
    // to restore — drop the drag WITHOUT re-posing (abortDoorDrag) and let the
    // doc-derived pose stand. Runs BEFORE the slice re-index below drops the
    // old mesh handles, so the tint restore still finds them.
    this.abortDoorDrag();

    // Drop the previous door slice (map entries only — see method doc).
    const doorMeshSet = new Set<THREE.Object3D>();
    for (const id of this.doorIds) {
      const meshes = this.itemMeshes.get(id);
      if (meshes) for (const m of meshes) doorMeshSet.add(m);
      this.itemMeshes.delete(id);
    }
    for (const m of doorMeshSet) this.meshToItem.delete(m);
    this.raycastTargets = this.raycastTargets.filter((m) => !doorMeshSet.has(m));
    this.doorIds.clear();

    // Re-index the current door groups.
    this.indexDoorGroups(world);

    // A hovered/selected DOOR that vanished must let go of its (now disposed)
    // handles; a surviving selected door re-asserts its select tint. 🚪 #91:
    // the "did it survive?" test is class-agnostic (isKnownId) — it used to
    // recognise only furniture and doors, so ANY door change (including a
    // remote one, or our own slide echo) silently dropped a selected WINDOW
    // whose index entry the door-slice rebuild never touched.
    if (this.hoveredId && !this.isKnownId(this.hoveredId)) this.hoveredId = null;
    if (this.selectedId && this.doorIds.has(this.selectedId)) {
      this.applyTint(this.selectedId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else if (
      this.selectedId &&
      !this.isKnownId(this.selectedId) &&
      !world.furnitureGroups.has(this.selectedId)
    ) {
      this.setSelected(null);
    }
  }

  /**
   * 🪟 #80 S4: add every window click-box to the raycast index (the box is
   * invisible until hovered/selected but always raycasts). Kept SEPARATE from
   * the furniture/door loops so onWindowLayoutChanged can rebuild just this
   * slice after an add/remove. Window ids land in `windowIds` so select / hover
   * / remove branch to the window path.
   */
  private indexWindowGroups(world: World): void {
    for (const [windowId, group] of world.getWindowGroups()) {
      const meshes: THREE.Mesh[] = [];
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshes.push(obj);
          this.meshToItem.set(obj, windowId);
          this.raycastTargets.push(obj);
        }
      });
      this.itemMeshes.set(windowId, meshes);
      this.windowIds.add(windowId);
    }
  }

  /**
   * 🪟 #80 S4: rebuild ONLY the window slice of the raycast index from the
   * current window boxes — called by world.reconcileWindowLayout after a
   * local/remote add/remove (the window doc observer fires it synchronously).
   * The boxes are rebuilt FRESH (old geometry/material disposed), so this drops
   * the stale slice then re-indexes; a surviving selected window re-asserts its
   * highlight (its box was replaced). Mirrors onDoorLayoutChanged — the
   * selection is NOT dropped on every edit.
   */
  public onWindowLayoutChanged(): void {
    const world = this.world;
    if (!this.active || !world) return;

    // Drop the previous window slice (map entries only — handles already gone).
    const windowMeshSet = new Set<THREE.Object3D>();
    for (const id of this.windowIds) {
      const meshes = this.itemMeshes.get(id);
      if (meshes) for (const m of meshes) windowMeshSet.add(m);
      this.itemMeshes.delete(id);
    }
    for (const m of windowMeshSet) this.meshToItem.delete(m);
    this.raycastTargets = this.raycastTargets.filter((m) => !windowMeshSet.has(m));
    this.windowIds.clear();

    // Re-index the current window boxes.
    this.indexWindowGroups(world);

    // A hovered window that vanished lets go of its (disposed) handle; a
    // surviving hovered window re-asserts its wash (its box was rebuilt fresh /
    // un-washed, and the next setHovered would early-return on the unchanged id).
    if (this.hoveredId && !this.isKnownId(this.hoveredId)) {
      this.hoveredId = null;
    } else if (
      this.hoveredId &&
      this.windowIds.has(this.hoveredId) &&
      this.hoveredId !== this.selectedId
    ) {
      this.applyTint(this.hoveredId, HOVER_EMISSIVE, HOVER_INTENSITY);
    }
    // A surviving selected window re-asserts its highlight, and a selected window
    // that was removed (gone from every index) drops its selection.
    if (this.selectedId && this.windowIds.has(this.selectedId)) {
      this.applyTint(this.selectedId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else if (
      this.selectedId &&
      !this.isKnownId(this.selectedId) &&
      !world.furnitureGroups.has(this.selectedId)
    ) {
      this.setSelected(null);
    }
  }

  /** True when `id` is an indexed furniture item, door or window. */
  private isKnownId(id: string): boolean {
    return this.itemMeshes.has(id);
  }

  /** The 3D group for a furniture / door / window id (label anchor / bounds). */
  private groupForId(id: string): THREE.Group | undefined {
    return this.world?.furnitureGroups.get(id)
      ?? this.world?.dockingSystem?.getDoorGroups().get(id)
      ?? this.world?.getWindowGroups().get(id);
  }

  /** Raycast the movable-furniture meshes at a screen point → item id | null. */
  private pickItemAt(clientX: number, clientY: number): string | null {
    const camera = window.gameRenderer?.camera;
    if (!camera) return null;
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const hits = this.raycaster.intersectObjects(this.raycastTargets, false);
    if (hits.length === 0) return null;
    // 🌹 Prefer the first VISIBLE thing under the cursor. A door's click box
    // is invisible and fat (the opening + 0.6 m wide, 3.4 m tall, 0.5 m into
    // the room — docking.ts), so a wall climber hung beside a doorway sat
    // inside it and every click on the plant selected the door (owner report
    // 2026-09-25). The box still wins where nothing visible is under the
    // cursor — the doorway itself.
    // The box protrudes 0.25 m into the room, so from a side-on view it
    // intercepts rays on their way to a plant hanging next to the door — rays
    // whose PIXEL shows the plant. Hence: any visible hit anywhere along the
    // ray beats every invisible one; only when nothing visible is under the
    // cursor may the box claim the click, and then only over the doorway
    // proper (leaves + posts), never its 0.3 m side margins.
    // Likewise the door frame's glass (opacity 0.16–0.35): the plant shows
    // straight through it on screen, so an OPAQUE hit behind it is what the
    // cursor is on. Priority: opaque > translucent > the invisible box.
    const firstMat = (mesh: THREE.Mesh): THREE.Material | undefined => {
      const mat = mesh.material;
      return Array.isArray(mat) ? mat[0] : mat;
    };
    const isInvisible = (mesh: THREE.Mesh): boolean => firstMat(mesh)?.visible === false;
    const isTranslucent = (mesh: THREE.Mesh): boolean => {
      const m = firstMat(mesh);
      return !!m && m.transparent && m.opacity < 0.6;
    };
    const shown = hits.filter((h) => h.object.visible && !isInvisible(h.object as THREE.Mesh));
    const opaque = shown.find((h) => !isTranslucent(h.object as THREE.Mesh));
    if (opaque) return this.meshToItem.get(opaque.object) ?? null;
    if (shown.length) return this.meshToItem.get(shown[0].object) ?? null;
    for (const h of hits) {
      const mesh = h.object as THREE.Mesh;
      if (!mesh.visible) continue;
      const width = (mesh.geometry as THREE.BoxGeometry).parameters?.width;
      if (typeof width !== 'number' || !mesh.parent) return this.meshToItem.get(mesh) ?? null;
      const local = mesh.parent.worldToLocal(h.point.clone());
      const core = (width - 0.6) / 2 + DOOR_POST_WIDTH; // the opening plus a post each side
      if (Math.abs(local.x) <= core) return this.meshToItem.get(mesh) ?? null;
    }
    return null;
  }

  /** 🖱️ Ad-hoc raycast for the context menu OUTSIDE edit mode — the persistent
   *  index (buildRaycastIndex) only exists while active, so build a throwaway
   *  one over the movable furniture groups. Cheap: right-clicks are rare. */
  private pickMovableItemAt(world: World, clientX: number, clientY: number): string | null {
    const camera = window.gameRenderer?.camera;
    if (!camera) return null;
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const targets: THREE.Mesh[] = [];
    const meshToId = new Map<THREE.Object3D, string>();
    for (const item of FURNITURE) {
      if (!item.movable) continue;
      const group = world.furnitureGroups.get(item.id);
      if (!group) continue;
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          targets.push(obj);
          meshToId.set(obj, item.id);
        }
      });
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    return meshToId.get(hits[0].object) ?? null;
  }

  // ── 🖱️ Right-click context menu (MOVE / DELETE) ────────────────────────────

  private showContextMenu(itemId: string, clientX: number, clientY: number): void {
    this.hideContextMenu();
    const item = FURNITURE.find((i) => i.id === itemId);
    if (!item) return;

    const menu = document.createElement('div');
    menu.id = 'edit-context-menu';
    menu.style.cssText = `
      position:fixed; left:${clientX}px; top:${clientY}px; z-index:10000;
      min-width:150px; padding:6px; border-radius:8px;
      background:rgba(8,10,22,0.94); border:1px solid rgba(212,168,75,0.45);
      box-shadow:0 6px 24px rgba(0,0,0,0.55);
      font-family:monospace; font-size:11px; color:#f0c060;
      user-select:none;`;
    const btn = `display:block; width:100%; text-align:left; margin-top:4px;
      padding:6px 8px; border-radius:6px; cursor:pointer; font:inherit;
      background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); color:#f0c060;`;
    // 🖥️ The room terminal moves but never deletes (removeSelected explains
    // why) — offer MOVE only, rather than a DELETE that always refuses. Same
    // rule the floating REMOVE button follows: hidden, not disabled.
    const deleteBtn = isRoomTerminalKind(item.kind)
      ? ''
      : `<button type="button" data-ctx-action="delete" style="${btn} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;">🗑 DELETE</button>`;
    const hdr = `font-size:9px; letter-spacing:1px; color:rgba(212,168,75,0.55); padding:2px 4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;`;

    // 🎨 #184: an air-hockey table can be recoloured from here — the "table's
    // menu settings" the issue asked for. Owner-gated twice: the right-click
    // gate above refuses to OPEN this menu unless canEditRoom() passes, and
    // the click handler below re-reads it before ACTING, because this menu
    // stays open across theme writes and the open-time answer expires. The
    // kind is compared against the FurnitureKind union, so a rename breaks
    // the build rather than silently dropping the entry.
    const themeBtn = item.kind === 'air-hockey-table'
      ? `<button type="button" data-ctx-action="theme-open" style="${btn}">🎨 COLOUR…</button>`
      : '';

    /** Root view — MOVE / COLOUR / DELETE. */
    const rootView = (): string => `
      <div style="${hdr}">📦 ${item.kind.toUpperCase()}</div>
      <button type="button" data-ctx-action="move" style="${btn}">✥ MOVE</button>
      ${themeBtn}
      ${deleteBtn}`;

    /** Colour view — one row per preset, a felt swatch and a ✓ on the current
     *  one. Reads the doc live, so a peer's recolour shows the moment the
     *  menu is reopened. */
    const themeView = (): string => {
      const current = readAirHockeyTheme(itemId);
      const rows = AIR_HOCKEY_THEMES.map((id) => {
        const spec = AIR_HOCKEY_THEME_SPECS[id];
        const swatch = `<span style="display:inline-block; width:10px; height:10px; margin-right:6px;`
          + ` border-radius:2px; vertical-align:middle; background:${hexCss(spec.feltBase)};`
          + ` border:1px solid ${hexCss(spec.feltLines)};"></span>`;
        const tick = id === current ? '✓&nbsp;' : '&nbsp;&nbsp;&nbsp;';
        return `<button type="button" data-ctx-action="theme-set" data-ctx-theme="${id}"`
          + ` style="${btn}">${swatch}${tick}${AIR_HOCKEY_THEME_LABELS[id]}</button>`;
      }).join('');
      return `<div style="${hdr}">🎨 TABLE COLOUR</div>${rows}`
        + `<button type="button" data-ctx-action="theme-back" style="${btn}">← BACK</button>`;
    };

    /** Swap the body and re-fit — the colour view is taller than the root. */
    const render = (html: string): void => {
      menu.innerHTML = html;
      this.clampContextMenu(menu, clientX, clientY);
    };
    menu.innerHTML = rootView();

    // Keep menu clicks OUT of the window-level click routing (onCanvasClick
    // would raycast "through" the menu and deselect / navigate). contextmenu
    // also needs preventDefault or a right-click ON the menu pops the native
    // browser menu over ours.
    for (const type of ['click', 'pointerdown', 'contextmenu'] as const) {
      menu.addEventListener(type, (ev) => {
        ev.stopPropagation();
        if (type === 'contextmenu') ev.preventDefault();
      });
    }
    menu.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-ctx-action]');
      if (!el) return;
      const action = el.dataset.ctxAction;
      // 🔒 Re-read permission on EVERY action, not just when the menu opened.
      // The colour view below deliberately keeps the menu open so presets can
      // be compared against the puck, so the open-time answer can go stale
      // while the menu is still on screen. What can change it (the predicate
      // passed to setRoomEditPermission, in main.ts): a leave starting
      // (roomLeavesUnderWay), a peer writing roomInfo.owner, what the company
      // that it is lent to lets the player do, and the sync object going away on teardown
      // — that last one answers 'yes, offline rooms are yours'. So this can
      // swing either way, not just expire.
      //
      // What this covers: DELETE and the theme writes, which commit here and
      // now. MOVE is only STARTED here — ctxMove puts the item in hand and the
      // doc write happens later in commitCarry(), which re-reads the predicate
      // itself at the drop for exactly that reason.
      //
      // The shared helper carries the rest of the reasoning, including why
      // a refusal here also ends any live edit session, and why none of this
      // is enforcement.
      if (!this.mayWriteRoomDoc()) return;
      // 🎨 The two navigation actions swap the body and KEEP the menu open;
      // everything below commits and closes it.
      if (action === 'theme-open') return render(themeView());
      if (action === 'theme-back') return render(rootView());
      if (action === 'theme-set') {
        // Guarded rather than cast: the id round-trips through a DOM dataset
        // string, and the doc writer takes a union.
        const next = el.dataset.ctxTheme;
        if (isAirHockeyThemeId(next)) writeAirHockeyTheme(itemId, next);
        // STAY OPEN, re-rendered so the ✓ moves. The doc observer repaints the
        // table synchronously, so the owner sees each preset against the puck
        // immediately and can step through them — which is the whole point of
        // #184. Closing here would force a fresh right-click per comparison.
        // Click away or press Escape to dismiss, as with any other menu.
        return render(themeView());
      }
      this.hideContextMenu();
      // MOVE picks the item up at the ORIGINAL right-click point (closure
      // clientX/clientY) — the button click's own coords are the menu's screen
      // position, and keyboard-activated clicks report (0,0).
      if (action === 'move') this.ctxMove(itemId, clientX, clientY);
      else if (action === 'delete') this.ctxDelete(itemId);
    });
    document.body.appendChild(menu);
    this.clampContextMenu(menu, clientX, clientY); // once the size is known
    this.ctxMenuEl = menu;

    // Dismiss on any outside pointerdown (capture — before the game reacts)
    // or Esc; both listeners live only while the menu is open.
    this.ctxDismissPointer = (ev: PointerEvent) => {
      if (this.ctxMenuEl && ev.target instanceof Node && this.ctxMenuEl.contains(ev.target)) return;
      this.hideContextMenu();
    };
    this.ctxDismissKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation(); // the menu's Esc must not also exit edit mode
      this.hideContextMenu();
    };
    window.addEventListener('pointerdown', this.ctxDismissPointer, true);
    window.addEventListener('keydown', this.ctxDismissKey, true);
  }

  /**
   * Keep the menu inside the viewport. Re-run on every view swap, because the
   * colour view is taller than the root one and could otherwise hang off the
   * bottom. It re-anchors to the ORIGINAL right-click point first, so repeated
   * fits measure the same starting position instead of compounding and walking
   * the menu across the screen.
   */
  private clampContextMenu(menu: HTMLDivElement, clientX: number, clientY: number): void {
    menu.style.left = `${clientX}px`;
    menu.style.top = `${clientY}px`;
    const r = menu.getBoundingClientRect();
    if (r.right > window.innerWidth) menu.style.left = `${Math.max(0, window.innerWidth - r.width - 4)}px`;
    if (r.bottom > window.innerHeight) menu.style.top = `${Math.max(0, window.innerHeight - r.height - 4)}px`;
  }

  private hideContextMenu(): void {
    if (this.ctxDismissPointer) {
      window.removeEventListener('pointerdown', this.ctxDismissPointer, true);
      this.ctxDismissPointer = null;
    }
    if (this.ctxDismissKey) {
      window.removeEventListener('keydown', this.ctxDismissKey, true);
      this.ctxDismissKey = null;
    }
    this.ctxMenuEl?.remove();
    this.ctxMenuEl = null;
  }

  /** MOVE from the context menu: enter edit mode if needed, pick the item up,
   *  and snap it to the pointer right away — from there the normal carry flow
   *  owns it (mousemove follows, click commits, Esc/right-click cancels). */
  private ctxMove(itemId: string, clientX: number, clientY: number): void {
    const world = this.world ?? worldProvider?.();
    if (!world) return;
    if (!this.active) {
      this.enter(world);
      if (!this.active) return; // enter()'s own guards refused (hint already shown)
      this.autoEntered = true;
    }
    this.setSelected(itemId);
    this.beginCarry(itemId);
    if (!this.carrying) {
      // beginCarry refused (e.g. cargo mounted on it) — undo an auto-enter.
      if (this.autoEntered) {
        this.autoEntered = false;
        this.exit();
      }
      return;
    }
    this.updateCarryFromPointer(clientX, clientY);
  }

  /** DELETE from the context menu — the exact #53 remove-to-inventory path. */
  private ctxDelete(itemId: string): void {
    const world = this.world ?? worldProvider?.();
    if (!world) return;
    const auto = !this.active;
    if (auto) {
      this.enter(world);
      if (!this.active) return;
    }
    this.setSelected(itemId);
    this.removeSelected();
    if (auto) this.exit();
  }

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.active) return;
    // Only hover-test pointer positions actually over the game canvas —
    // moving across HUD panels/overlays must not highlight furniture
    // underneath them.
    const canvas = window.gameRenderer?.renderer?.domElement;
    if (canvas && e.target !== canvas) {
      this.setHovered(null);
      // 🚪 #28 S6b/ghost: a door preview must not linger under a HUD panel —
      // hide it while the pointer is off the canvas.
      if (this.addDoorMode) this.hideDoorGhost();
      // 🪟 #80 S4/ghost: ditto the window preview.
      if (this.addWindowMode) this.hideWindowGhost();
      return;
    }
    // E3: while carrying, the pointer drives the held item, not hover.
    if (this.carrying) {
      this.updateCarryFromPointer(e.clientX, e.clientY);
      return;
    }
    // 🚪 #28 S6c: while a door drag is live, the pointer slides the door.
    if (this.doorDrag) {
      this.updateDoorDragFromPointer(e.clientX, e.clientY);
      return;
    }
    // 🚪 #28 S6b: in ADD-door mode the pointer is arming a placement, not
    // hovering — keep the crosshair, don't tint anything under it, and drive
    // the translucent green/red door ghost (S6b/ghost) that follows the wall.
    if (this.addDoorMode) {
      this.setHovered(null);
      this.setCanvasCursor('crosshair');
      this.updateDoorGhostFromPointer(e.clientX, e.clientY);
      return;
    }
    // 🪟 #80 S4: in ADD-window mode the pointer arms a placement — drive the
    // translucent green/red window ghost that follows the side wall.
    if (this.addWindowMode) {
      this.setHovered(null);
      this.setCanvasCursor('crosshair');
      this.updateWindowGhostFromPointer(e.clientX, e.clientY);
      return;
    }
    this.setHovered(this.pickItemAt(e.clientX, e.clientY));
  };

  // ── Carry machinery (E3 of #25) ─────────────────────────────────────────────

  /** Pick up the (already selected) movable item — enter carry mode. */
  private beginCarry(itemId: string): void {
    const world = this.world;
    if (!world || this.carrying) return;
    const item = FURNITURE.find((i) => i.id === itemId);
    const group = world.furnitureGroups.get(itemId);
    if (!item || !group || !item.movable) return;

    // 🛰️ A stack base can't move with cargo on it — unstack outward-first.
    if (mountChildrenOf(itemId).length > 0) {
      showHint("CAN'T MOVE — something is mounted on it. Remove the outer layers first.", 2600);
      return;
    }
    // 🏬 A crate in a rack goes where that goes, 🗄️ and so does a machine.
    if (item.bay !== undefined) {
      showHint("CAN'T MOVE — it stands in a rack. Take it out in your arms, or with a pallet jack.", 3200);
      return;
    }

    const player = world.getPlayer();
    // Flood origin BEFORE any eviction: a player seated on the carried item
    // resolves to that seat's front point (where the stand-up slide lands).
    const floodOrigin = this.localFloodOrigin(player);
    // Plan §4.2: picking up the item the local player sits on evicts them
    // first (public stand-up path).
    const seatedId = player.getSeatedSeatId();
    if (seatedId && seatedId.startsWith(`${itemId}:`)) {
      player.evictFromSeat();
    }

    this.carrying = {
      itemId,
      item,
      group,
      originMountParent: item.mountParent,
      candidatePos: { ...item.pos },
      candidateRot: item.rot,
      valid: true,
      requiredReachable: this.collectRequiredReachable(itemId, floodOrigin),
      openDoors: world.doorsInReach(),
      floodOrigin,
    };
    this.setHovered(null);
    this.syncRemoveButton(); // #53: no removal mid-carry — hide the button
    this.revalidateCarry(true);
    this.setCanvasCursor('grabbing');
    showHint('CARRYING — click to place · R rotate · ESC cancel', 5000);
  }

  /** Track the click-plane raycast point, snapped to the placement lattice. */
  private updateCarryFromPointer(clientX: number, clientY: number): void {
    const c = this.carrying;
    const camera = window.gameRenderer?.camera;
    const plane = this.world?.getClickPlane();
    if (!c || !camera || !plane) return;
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const hits = this.raycaster.intersectObject(plane, false);
    if (hits.length === 0) return;
    // 🚀 Exterior-wall fittings snap to the nearest hull anchor — a wall's
    // OUTER mount line or a stackable item's outer face (🛰️ hull.ts). The
    // rot comes with the anchor — bells always face away. Dual-mode ('both')
    // kinds go exterior only while the pointer is beyond the walls.
    const mount = FURNITURE_DEFS[c.item.kind].mount;
    const px = hits[0].point.x, pz = hits[0].point.z;
    // 🖥️ INTERIOR wall mounts (the room terminal) are the mirror image: the
    // pointer picks a WALL, not a floor tile, and the rotation comes with the
    // wall so the screen always faces into the room. Same 1-D gesture as a
    // door drag — except the wall itself can change mid-carry, since a panel
    // (unlike a doorway) has no hole in the shell to keep aligned.
    // 🔌 A charging dock goes onto a wall that it is brought near to, and stands
    // free anywhere else.
    const m = c.item.kind === 'charging-dock' ? snapDockToWall(px, pz) : snapInteriorWall(c.item.kind, px, pz);
    if (m) {
      if (m.x === c.candidatePos.x && m.z === c.candidatePos.z && m.rot === c.candidateRot) return;
      c.candidatePos = { x: m.x, z: m.z };
      c.candidateRot = m.rot;
      c.group.position.set(m.x, 0, m.z);
      c.group.rotation.y = m.rot * (Math.PI / 2);
      this.revalidateCarry();
      return;
    }
    if (mount === 'exterior-wall' || (mount === 'both' && isExteriorPos({ x: px, z: pz }))) {
      const s = snapExteriorPos(c.item.kind, px, pz);
      if (s.x === c.candidatePos.x && s.z === c.candidatePos.z && s.rot === c.candidateRot
        && s.mountParent === c.item.mountParent) return;
      c.candidatePos = { x: s.x, z: s.z };
      c.candidateRot = s.rot;
      // The candidate anchor lives on the item so validate/commit read it;
      // cancelCarry restores originMountParent.
      if (s.mountParent !== undefined) c.item.mountParent = s.mountParent;
      else delete c.item.mountParent;
      c.group.position.set(s.x, 0, s.z);
      c.group.rotation.y = s.rot * (Math.PI / 2);
      this.revalidateCarry();
      return;
    }
    if (mount === 'both' && c.item.mountParent !== undefined) {
      delete c.item.mountParent; // back inside — the anchor is gone
    }
    const snapped = snapItemPos(c.item.kind, c.candidateRot, hits[0].point.x, hits[0].point.z);
    if (snapped.x === c.candidatePos.x && snapped.z === c.candidatePos.z) return;
    c.candidatePos = snapped;
    this.showCarried(c.itemId, c.group, c.candidatePos, c.candidateRot);
    this.revalidateCarry(); // immediate tint (update() re-checks per frame too)
  }

  /** Have a piece seen there, 🏬 and with a rack all that stands in it. */
  private showCarried(itemId: string, group: THREE.Object3D, { x, z }: { x: number; z: number }, rot: Rot): void {
    const seen = [{ id: itemId, group, x, y: 0, z, rot }, ...inRackAt(itemId, { x, z, rot }).map(({ item, place }) => ({
      ...place, id: item.id, group: this.world?.furnitureGroups.get(item.id), y: highOf(item),
    }))];
    for (const at of seen) {
      at.group?.position.set(at.x, at.y, at.z);
      if (at.group) at.group.rotation.y = furnitureVisualYaw(at);
    }
  }

  /** R: quarter-turn CCW; parity can swap for non-square footprints → re-snap. */
  private rotateCarry(): void {
    const c = this.carrying;
    if (!c) return;
    // 🖥️ Nor can wall-mounted panels — their facing IS their wall's.
    if (isWallMounted(c.item.kind)) {
      showHint('WALL MOUNT — faces into the room automatically; drag it to another wall instead.', 2600);
      return;
    }
    if (c.item.kind === 'charging-dock' && wallOf(c.item.kind, c.candidatePos, c.candidateRot)) {
      showHint('ON THE WALL — it faces into the room. Drag it out into the room to have it stand free, then R turns it.', 3200);
      return;
    }
    // 🚀 Exterior fittings can't rotate freely — the facing IS the anchor's.
    const rotMount = FURNITURE_DEFS[c.item.kind].mount;
    if (rotMount === 'exterior-wall' || (rotMount === 'both' && isExteriorPos(c.candidatePos))) {
      showHint('EXTERIOR MOUNT — faces away from its wall automatically; drag to another wall instead.', 2600);
      return;
    }
    c.candidateRot = ((c.candidateRot + 1) % 4) as Rot;
    c.candidatePos = snapItemPos(c.item.kind, c.candidateRot, c.candidatePos.x, c.candidatePos.z);
    this.showCarried(c.itemId, c.group, c.candidatePos, c.candidateRot);
    this.revalidateCarry(true);
  }

  /**
   * Commit the carry at the current candidate: registry write-through, then
   * the full rebake pipeline in the order the derivations depend on each
   * other — rebuildObstacles → rebakeWalkableGrid → rebuildSeats →
   * rebuildStands → rebuildDevices (seats, stands, AND devices bake
   * world-space fronts/poses off the fresh grid — the #33 review's
   * coordination point) — then
   * player.onObstaclesChanged(). Invalid spots reject with a hint and stay
   * in carry mode.
   */
  private commitCarry(): void {
    const c = this.carrying;
    const world = this.world;
    if (!c || !world) return;

    // 🔒 Re-authorise at the DROP, not at the pick-up. Only one of the two
    // entry points is checked anywhere near the pick-up: the context menu's
    // MOVE dispatches a few lines under the re-read in the menu's click
    // handler, so its answer is microseconds old. Edit mode's own grab is not
    // — beginCarry has no gate of its own and handleClick reaches it on the
    // strength of enter(), which may have run a whole session ago. The item
    // can then sit in hand for as long as the player likes while the deed
    // transfers or a leave begins, so this — the line that writes to the doc —
    // is where the question has to be asked again.
    //
    // The refusal cannot leave the item in hand: a player who has just lost
    // edit rights can no longer satisfy any placement verdict, so the carry
    // would never end. mayWriteRoomDoc() ends the session, and exit()'s
    // cancelCarry('teardown') puts the item back at its origin on the way out.
    if (!this.mayWriteRoomDoc()) return;

    const verdict = this.currentCarryVerdict();
    if (!verdict.ok) {
      c.valid = false;
      this.applyTint(c.itemId, CARRY_INVALID_EMISSIVE, CARRY_INVALID_INTENSITY);
      showHint(`CAN'T PLACE — ${verdict.reason}`, 2200);
      return;
    }

    c.item.pos = { ...c.candidatePos };
    c.item.rot = c.candidateRot;
    // A committed item sheds its E1 world-space footprintOverride: the
    // override encoded the ORIGINAL hand-authored obstacle (e.g. the
    // front-right lamp table's one-tile drift); from here on the derived
    // footprint — which matches the visual, and is what validatePlacement
    // just approved — is the honest obstacle.
    if (c.item.footprintOverride !== undefined) delete c.item.footprintOverride;

    this.showCarried(c.itemId, c.group, c.item.pos, c.item.rot);
    // (🏬 As the layout has them from now on, too: furnitureDoc.ts.)
    for (const { item, place: { rot, ...pos } } of inRackAt(c.itemId, { ...c.item.pos, rot: c.item.rot })) [item.pos, item.rot] = [pos, rot];

    rebuildObstacles();
    rebakeWalkableGrid();
    rebuildSeats();
    rebuildStands();
    rebuildDevices();
    world.getPlayer().onObstaclesChanged(c.itemId);
    world.refreshOutdoorFloor(); // 🏊 pool moved in/out → toggle the outdoor floor

    // E4 (issue #60): publish the new placement AFTER the local commit, so the
    // doc observer's reconcile finds local state already matching (self-echo
    // no-op) while remote peers apply the move.
    writeFurnitureItem(c.item);

    const itemId = c.itemId;
    this.carrying = null;
    // Back to the plain selected state (the item stays selected).
    if (this.selectedId === itemId) {
      this.applyTint(itemId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else {
      this.clearTint(itemId);
    }
    this.syncRemoveButton(); // #53: selection persists → button returns
    this.setCanvasCursor('');
    const open = world.doorsInReach();
    const shut = c.openDoors.filter((id) => !open.includes(id)).map(doorDisplayName);
    const told = [
      shut.length ? `It blocks the way to ${shut.join(' and ')}.` : '',
      settleRoomPanels() ?? '',
    ].filter(Boolean);
    showHint(['Placed.', ...told].join(' '), told.length ? 5000 : 1400);

    // 🖱️ A context-menu MOVE auto-entered edit mode — leave it again now the
    // drop landed (a wall-computer entry keeps the session open as before).
    if (this.autoEntered) {
      this.autoEntered = false;
      this.exit();
    }
  }

  /**
   * 🔒 The gate in front of every room-doc write in this class. Returns true
   * when the write may go ahead; on a refusal it closes the context menu,
   * ENDS the edit session and hints the reason, then returns false.
   *
   * WHY RE-READ AT ALL. `this.active` is set in exactly one place — enter(),
   * behind its own canEditRoom() — and cleared on exit, so it means "the
   * check passed once this session", not "it still passes". The predicate
   * main.ts installs (setRoomEditPermission) can change underneath a live
   * session: a leave starting (roomLeavesUnderWay), a peer writing
   * roomInfo.owner, a company letting them build or not, or the sync
   * object going away on teardown — that last one answers "yes, an offline
   * room is yours", so this can swing either way, not only expire. An item
   * can sit in hand, or a wallpaper panel stay open, for as long as the
   * player likes while any of that happens.
   *
   * WHY IT ENDS THE SESSION rather than just refusing the one write. If the
   * answer is no, it is no for everything else the session offers too — the X
   * button, ＋ DOOR, ＋ WINDOW, 🖼 WALLPAPER and the next pick-up (beginCarry
   * has no gate of its own; handleClick reaches it on the strength of
   * enter()). Refusing one write and leaving the rest on screen invites the
   * player to find that out one button at a time. exit() is also the complete
   * teardown for whatever was in flight: its cancelCarry('teardown') puts a
   * carried item back at its origin and its cancelDoorDrag('teardown') does
   * the same for a dragged door, both without a hint of their own, so the
   * reason shown below is the one the player reads. Re-entry is not blocked —
   * enter() asks the same question, so permission coming back is enough.
   *
   * It no-ops outside edit mode (exit() returns early when inactive), which is
   * the context menu's case: that menu works in the plain room view too.
   *
   * AND IT IS UI CORRECTNESS, NOT ENFORCEMENT. Nothing authorises a room-doc
   * write today — roomOwner.ts says so outright — so a modified client
   * ignores this entirely. What it buys is that an HONEST client stops
   * writing the moment its permission ends, by whichever key, button or menu
   * entry the player happens to reach for. editMode.test.ts holds the sweep
   * closed: it fails if a new writer appears in a method that does not come
   * through here.
   */
  private mayWriteRoomDoc(): boolean {
    const perm = canEditRoom();
    if (perm.ok) return true;
    this.hideContextMenu();
    this.exit(); // no-op when inactive; restores a carry / door drag when not
    showHint(perm.reason); // last, so the reason outlives any teardown hint
    return false;
  }

  /**
   * Cancel back to the exact origin. The registry item and OBSTACLES were
   * never touched during the carry, so this is a pure visual restore.
   *
   * `cause` is not a verbosity flag: 'user' means the player asked for the
   * cancel (Esc, right-click, DONE EDITING), which both says so and ends an
   * edit session a context-menu MOVE auto-entered; 'teardown' means we are
   * already on our way out (exit / forceExit / a refused write), where a hint
   * would be noise and re-entering exit() would recurse.
   */
  private cancelCarry(cause: 'user' | 'teardown'): void {
    const c = this.carrying;
    if (!c) return;
    // (Where it stands. That may be another place than the one it was picked up from: somebody
    // else moved it in the meantime, which is what ended this.)
    this.showCarried(c.itemId, c.group, c.item.pos, c.item.rot);
    // 🛰️ Restore the stack anchor the snap may have rewritten mid-carry.
    if (c.originMountParent !== undefined) c.item.mountParent = c.originMountParent;
    else delete c.item.mountParent;
    this.carrying = null;
    if (this.selectedId === c.itemId) {
      this.applyTint(c.itemId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else {
      this.clearTint(c.itemId);
    }
    this.syncRemoveButton(); // #53: selection persists → button returns
    this.setCanvasCursor('');
    if (cause === 'user') showHint('Move cancelled.', 1400);

    // 🖱️ USER-cancelled a context-menu MOVE (Esc / right-click / DONE
    // EDITING) → also leave the auto-entered edit session. The teardown
    // callers are excluded because they are already exiting: exit()'s own
    // cancelCarry('teardown') must not recurse back into exit().
    if (cause === 'user' && this.autoEntered) {
      this.autoEntered = false;
      this.exit();
    }
  }

  // ── Remove to room inventory (#53) ──────────────────────────────────────────

  /**
   * Remove the SELECTED item from the room and stow its kind in the per-room
   * furniture inventory (roomInventory.ts — the DEV menu's INVENTORY section
   * re-places it via the spawn machinery). Steps, in dependency order:
   *
   *  1. guards — movable only (structurally guaranteed: buildRaycastIndex
   *     only indexes movable items, so the wall computer can never be
   *     SELECTED — but fail closed anyway), no live carry (the X handler
   *     and button visibility already exclude it; re-checked here);
   *  2. a local player seated ON the item stands up first (the same
   *     evictFromSeat idiom as beginCarry, plan §4.2) — the stand-up slide
   *     targets the seat's front point, which stays valid: removal only
   *     OPENS space. (Remote seated players are the E4 observer's problem —
   *     see player.ts's E4 remote-apply hazards note.)
   *  3. selection/hover teardown BEFORE disposal — clearTint (via
   *     setSelected(null)) must restore saved emissive state while the
   *     materials still exist, and the raycast index must drop the meshes so
   *     no hover can touch freed handles;
   *  4. despawn + deregister — world.removeFurnitureVisuals (scene graph,
   *     geometry/material/texture disposal, furnitureMeshes/Lights,
   *     wallScreens/trunkLids/holoSpinners), then the FURNITURE splice;
   *  5. stow the KIND in the room inventory (pos/rot/id are not kept —
   *     re-placing searches for a fresh valid spot and mints a fresh id;
   *     local-only until E4, see roomInventory.ts's honesty note);
   *  6. the exact commit rebake pipeline + onObstaclesChanged(itemId) — the
   *     id argument cancels in-flight approaches to the removed item's seats
   *     and device front (their derived entries just vanished).
   *
   * NO validity check, deliberately: validatePlacement gates moves because a
   * move ADDS a footprint somewhere new; removal only deletes one, the
   * walkable set strictly grows, so every currently-reachable front stays
   * reachable and no player can end up inside an obstacle. A player standing
   * NEXT to the item just gains floor.
   *
   * Removing a device mid-focus is impossible locally: edit mode and device
   * focus are mutually exclusive by construction (EDIT ROOM releases the
   * focus before entering — deviceFocus.releaseThen — and canvas clicks
   * route here before the device pass while active). Dev-asserted below.
   */
  private removeSelected(): void {
    const world = this.world;
    const itemId = this.selectedId;
    if (!world || !itemId || this.carrying || this.doorDrag) return;

    // 🔒 Gated HERE rather than at the three call sites, because this is the
    // method that writes. Three paths reach it — the X / Delete keydown, the
    // context menu's DELETE, and the REMOVE button — and two of them arrive on
    // an answer that may be arbitrarily old (they test only `this.active`).
    // The menu's DELETE is already behind the gate in the menu click handler
    // and is re-asked here anyway, because "the method that writes" is the
    // property worth gating on rather than the caller's good manners.
    if (!this.mayWriteRoomDoc()) return;

    // 🚪 #28 S6b: a DOOR removal is its own, much shorter path — drop the layout
    // record (the reconcile removes the 3D group + walk target); NO
    // OBSTACLES/seat/inventory teardown, and gated on the door being unpaired.
    if (this.doorIds.has(itemId)) {
      this.removeSelectedDoor(itemId);
      return;
    }

    // 🪟 #80 S4: a WINDOW removal is its own short path — drop the layout record
    // (the reconcile removes the hole + glass + click-box); no OBSTACLES / seat /
    // inventory teardown, and no pairing gate (windows are passive).
    if (this.windowIds.has(itemId)) {
      this.removeSelectedWindow(itemId);
      return;
    }

    const item = FURNITURE.find((i) => i.id === itemId);
    if (!item) return;
    if (!item.movable) {
      showHint("CAN'T REMOVE — fixed room structure.", 2200);
      return;
    }
    // 🖥️ The room terminal is MOVABLE but never removable: its focused UI
    // hosts the EDIT ROOM button, so stowing it in the inventory would leave
    // the owner with no way back in to re-place it (only the DEV rescue
    // spawner could recover the room).
    if (isRoomTerminalKind(item.kind)) {
      showHint("CAN'T REMOVE — the room terminal is the way back into edit mode.", 2600);
      return;
    }
    // 🚀 The robot captain's charging dock (itself, or mounted under the item)
    // can't go while the ship's route runs: the route names it, and its robot
    // walks the helm and the berth door. Stop the route at the helm first.
    const captain = readRouteCaptainDockId();
    const captainDock = captain && robotHome(captain);
    if (captainDock && (itemId === captainDock || mountDescendantsOf(itemId).some((c) => c.id === captainDock))) {
      showHint(`CAN'T REMOVE — ${CAPTAIN_LOCK_REFUSAL}.`, 2800);
      return;
    }
    // 🧬 Nor the place where the robots build a clone vat: that is called off at its panel.
    if (item.kind === 'vat-site' || item.kind === 'quad-vat-site') {
      showHint("CAN'T REMOVE — the robots build a vat here. Click it outside EDIT ROOM to call that off.", 3200);
      return;
    }
    // 🔌 Nor a dock that several robots share: it goes with one, the others would be lost.
    const crew = item.kind === 'charging-dock' ? robotsAtDock(itemId) : [];
    if (crew.length > 1) {
      showHint(`CAN'T REMOVE — ${crew.length} robots charge here. Move them to another dock, or send them away, at its console first.`, 3600);
      return;
    }
    // 🔧 Nor one with a robot that was built here: the dock could not bring that back.
    if (crew.some(madeOf)) {
      showHint("CAN'T REMOVE — the robot that charges here was built. Move it to another dock, or take it apart, at this dock's console first.", 3600);
      return;
    }
    // ⛏️ Nor can a dock whose robot has ore in its hopper: that would go with it.
    if (crew.some((robot) => oreTotal(diggerAt(robot)?.ore ?? noOre()) > 0)) {
      showHint("CAN'T REMOVE — there is ore in this robot's hopper. TAKE it at the dock's console first.", 3200);
      return;
    }
    // 📦 Nor one's own crate, 🛢️ gas can or 🎁 sack with something in it. Somebody else's goes with
    // all that is in it, and they can put it out again (cratesHere.ts putOutAgain).
    // (🧶 A rug is rolled up, and put away as that, 🖼️ and so is a poster.)
    const crate = crateOf(itemId);
    const crated = oreTotal(crate?.ore ?? noOre());
    if (crate && crated > 0 && isMine(crate) && item.kind !== RUG && !ON_WALLS.includes(item.kind)) {
      showHint(`CAN'T REMOVE — there is something in your ${nameOf(itemId)}. ${isSack(itemId) ? 'Take that back' : isCan(itemId) ? 'Walk up to it and empty it' : 'Walk up to it and take that out'} first.`, 3200);
      return;
    }
    // 🗄️ Nor a bunk bed over one's own drawer, if there is something in that. Another player's
    // is put away with all that is in it, and stays theirs (drawersHere.ts).
    const drawers = fullDrawersOf(itemId);
    if (drawers.some(isMine)) {
      showHint("CAN'T REMOVE — there is something in your drawer under it. Take that out first.", 3200);
      return;
    }
    // 🧰 The same goes for what players put into a trunk (trunksHere.ts).
    const trunk = item.kind === 'storage-trunk' ? trunkAt(itemId) : null;
    if (trunk && oreTotal(ownInTrunk(trunk)) > 0) {
      showHint("CAN'T REMOVE — there is something of yours in this trunk. Take that out first.", 3200);
      return;
    }
    const left = trunk && oreTotal(trunk.ore) > 0 ? trunkAwayWords(trunk.ore) : '';
    // 📚 And for books on a shelf (shelfHere.ts).
    const shelf = item.kind === BOOKSHELF ? shelfAt(itemId) : null;
    if (shelf && oreTotal(ownInTrunk(shelf)) > 0) {
      showHint("CAN'T REMOVE — there is a book of yours on this shelf. Take that back first.", 3200);
      return;
    }
    const books = shelf && oreTotal(shelf.ore) > 0 ? shelfAwayWords(oreTotal(shelf.ore)) : '';
    // 🏬 Nor a rack with crates in it, 🗄️ or machines.
    if (inRackAt(itemId, { ...item.pos, rot: item.rot }).length > 0) {
      showHint(`CAN'T REMOVE — there are ${item.kind === RACK ? 'crates' : 'machines'} in this rack. Take them out first.`, 3200);
      return;
    }
    // 🛠️ Nor a bench that something is being made at.
    if (makeBuilds(itemId).length > 0 || spinAt(itemId) || knittingAt(itemId) || sewingAt(itemId) || cuttingAt(itemId) || metalJobAt(itemId)) {
      showHint("CAN'T REMOVE — something is being made here. Have it finished, or called off, first.", 3200);
      return;
    }
    // 🧵 …or that yarn is on, or in.
    if (isLoaded(itemId)) {
      showHint("CAN'T REMOVE — there is something in this machine. Take that out first.", 3200);
      return;
    }
    // 👩‍🚀 Nor a stand with parts of a space suit on it.
    if (partsOn(itemId).size > 0) {
      showHint("CAN'T REMOVE — there are parts of a space suit on this stand. Take them off first.", 3200);
      return;
    }
    // 🚏 Nor what the ship's route needs aboard, or flies on.
    const keeps = routeKeeps(itemId, new Set([itemId, ...mountDescendantsOf(itemId).map((c) => c.id)]));
    if (keeps) {
      showHint(`CAN'T REMOVE — ${keeps}.`, 3200);
      return;
    }
    if (import.meta.env.DEV && isDeviceFocusActive()) {
      console.error('[editMode] removeSelected during device focus — the edit-mode/device-focus mutual exclusion is broken');
    }

    // 2. Stand up a player sitting on the removed item (seat ids are
    //    `${itemId}:${templateIndex}` — same match as beginCarry).
    const player = world.getPlayer();
    const seatedId = player.getSeatedSeatId();
    if (seatedId && seatedId.startsWith(`${itemId}:`)) {
      player.evictFromSeat();
    }

    // 🛰️ 2b. REMOVAL CASCADES down the hull stack (deepest first): pulling a
    // tank out also removes everything mounted outboard of it — each layer
    // goes to the room inventory like the item itself, no floating orphans.
    const cascade = mountDescendantsOf(itemId);
    // 🔧🏗️ A robot taking a module apart, or building one, leaves the job's
    // crew with its dock, released while the dock is still in the layout (the
    // crew counts placed docks only), so the job keeps the work done so far.
    for (const d of [item, ...cascade]) {
      if (d.kind === 'charging-dock') releaseDock(d.id);
    }
    for (const child of cascade) {
      if (this.hoveredId === child.id) this.setHovered(null);
      const childMeshes = this.itemMeshes.get(child.id) ?? [];
      for (const mesh of childMeshes) this.meshToItem.delete(mesh);
      this.itemMeshes.delete(child.id);
      const childSet = new Set<THREE.Object3D>(childMeshes);
      this.raycastTargets = this.raycastTargets.filter((m) => !childSet.has(m));
      world.removeFurnitureVisuals(child.id);
      const ci = FURNITURE.findIndex((i) => i.id === child.id);
      if (ci !== -1) FURNITURE.splice(ci, 1);
      addToRoomInventory(activeRoomId(), child, isEmptyDock(child));
      deleteFurnitureItem(child.id);
    }

    // 3. Selection/hover teardown while the materials still exist.
    this.setSelected(null); // restores tint, hides label + button
    if (this.hoveredId === itemId) this.setHovered(null);
    const meshes = this.itemMeshes.get(itemId) ?? [];
    for (const mesh of meshes) this.meshToItem.delete(mesh);
    this.itemMeshes.delete(itemId);
    const meshSet = new Set<THREE.Object3D>(meshes);
    this.raycastTargets = this.raycastTargets.filter((m) => !meshSet.has(m));

    // 4. Despawn visuals + deregister world handles, then the registry.
    world.removeFurnitureVisuals(itemId);
    const idx = FURNITURE.findIndex((i) => i.id === itemId);
    if (idx !== -1) FURNITURE.splice(idx, 1);

    // 5. Stow in the per-room furniture inventory. 📦 Not a crate: that has its owner's
    // name on it, and comes from the PACK page of a phone. (🛢️ So does a gas can, 🎁 a sack, 🤝 a mat, 🖼️ or a poster.)
    const own = !['cargo-crate', 'gas-can', 'gift-sack', 'paper-plane', 'swap-mat', RUG, ...ON_WALLS].includes(item.kind);
    if (own) addToRoomInventory(activeRoomId(), item, isEmptyDock(item));

    // 6. The exact commit rebake pipeline (commitCarry's order — seats,
    //    stands, AND devices bake world-space fronts/poses off the fresh grid).
    rebuildObstacles();
    rebakeWalkableGrid();
    rebuildSeats();
    rebuildStands();
    rebuildDevices();
    player.onObstaclesChanged(itemId);
    world.refreshOutdoorFloor(); // 🏊 pool removed → restore the outdoor floor (no void)
    // 🤖 A removed charging-dock must dispose its robot NOW — the local
    // removal self-echoes as an empty doc diff, so the observer's
    // reconcileRobots never runs on THIS client (the exact mirror of the
    // commitSpawn dock fix in devMenu.ts; remote peers reconcile normally).
    if (item.kind === 'charging-dock' || cascade.some((c) => c.kind === 'charging-dock')) {
      world.refreshRobots();
    }

    // E4 (issue #60): drop it from the shared layout AFTER the local removal,
    // so the doc observer's reconcile sees local state already matching (a
    // self-echo no-op) while remote peers apply the removal.
    goesAway(itemId); // 🏬 (a crate out of a rack: its log says who did that)
    deleteFurnitureItem(itemId);
    // 📌 A board's notes go with it (#315).
    if (boardKindOf(item.kind)) forgetBoard(itemId);
    // 🖍 …and a chalkboard's marks with it.
    if (isChalkboardKind(item.kind)) forgetChalkboard(itemId);
    // 🏬 …and what a rack's log says.
    forgetLogs(itemId);

    if (!own) {
      showHint(item.kind === 'swap-mat' ? matAwayWords(itemId) : item.kind === RUG ? '🧶 The rug is rolled up and put away. It comes out again, as a roll in its box, from the PACK page of your phone.' : ON_WALLS.includes(item.kind) ? posterAwayWords(crate && !isMine(crate) ? crate.label.by.name : null) : crate && crated > 0
        ? `Put ${whoseWords(crate)} away, with ${contentsOf(crate)} in it. It comes out again from the PACK page of your phone, or theirs.`
        : `The empty ${nameOf(itemId)} is gone.`, 4200);
      return;
    }
    showHint(`Removed ${itemId}${cascade.length ? ` +${cascade.length} mounted layer${cascade.length === 1 ? '' : 's'}` : ''} → room inventory (DEV menu › INVENTORY re-places it).${putAwayWords(drawers)}${left}${books}`, 3200 + 2000 * (drawers.length + (left || books ? 1 : 0)));
  }

  // ── Door add / remove (#28 S6b — the door editor MVP) ───────────────────────

  /**
   * Remove the SELECTED door from the shared layout. Gated: a PAIRED door can't
   * be removed ("unpair first" — the same rule the slide code enforces, so #62
   * chain math never re-solves around a vanished door). Otherwise: restore its
   * tint + drop it from the index while its materials still exist, then
   * seedDoorLayoutDefaults() (idempotent — SEED-FIRST is critical: reconcile
   * removes any group not in the map, so a delete against an UNSEEDED room would
   * wipe all 4 cardinals) and deleteDoorLayout(). The doc observer's reconcile
   * then removes the 3D group + walk target and calls onDoorLayoutChanged.
   */
  private removeSelectedDoor(doorId: string): void {
    const world = this.world;
    if (!world) return;
    // 🚏 The running route's ship port: the keeper docks through it at every
    // stop, and in flight it is unpaired, so the check below would let it go.
    let route: ReturnType<typeof readShipRoute> = null;
    try {
      route = readShipRoute();
    } catch {
      route = null;
    }
    if (routePortTaken(doorId, route)) {
      showHint(`CAN'T REMOVE — ${ROUTE_PORT_REFUSAL}.`, 3200);
      return;
    }
    if (world.dockingSystem?.isDoorPaired(doorId)) {
      showHint('Unpair this door first (open its keypad), then remove it.', 2800);
      return;
    }
    // 🏗️ A module being built hangs off its door as a joined one does.
    const held = doorHeldBy(doorId);
    if (held) {
      showHint(`${holdText(held.kind)} Call that off first (open its keypad).`, 3200);
      return;
    }
    // 🚪 Removing the LAST door used to be refused outright, because an empty
    // doorLayout meant "this room was never migrated" everywhere it was read —
    // so emptying the map silently resurrected all four cardinals, for
    // everyone. The door-set marker tells those two states apart now, and a
    // fresh standalone station is BORN doorless, so refusing to reach zero by
    // deletion would forbid a state the app itself creates.
    //
    // Kept as a warning rather than a block: it is still a footgun (a doorless
    // room can only be left by beaming), so make the owner do it deliberately —
    // seed-first below guarantees the marker is written, so the delete can
    // never be mistaken for an un-migrated room.
    const layout = readAllDoorLayout();
    const isLastDoor = layout.size === 1 && layout.has(doorId);
    if (isLastDoor && !this.lastDoorRemovalArmed) {
      this.lastDoorRemovalArmed = doorId;
      showHint(
        'This is the room’s only door — removing it leaves no way to walk in or out. Click REMOVE again to confirm.',
        3600,
      );
      return;
    }
    this.lastDoorRemovalArmed = null;

    // Selection/hover teardown BEFORE the delete disposes the door's materials
    // (setSelected(null) → clearTint restores saved emissive on live handles).
    this.setSelected(null);
    if (this.hoveredId === doorId) this.setHovered(null);
    const meshes = this.itemMeshes.get(doorId) ?? [];
    for (const mesh of meshes) this.meshToItem.delete(mesh);
    this.itemMeshes.delete(doorId);
    const meshSet = new Set<THREE.Object3D>(meshes);
    this.raycastTargets = this.raycastTargets.filter((m) => !meshSet.has(m));
    this.doorIds.delete(doorId);

    // Publish the removal (seed-first — see method doc). The reconcile fired by
    // deleteDoorLayout also re-runs onDoorLayoutChanged, a harmless no-op now.
    seedDoorLayoutDefaults();
    deleteDoorLayout(doorId);
    showHint(`Removed ${doorDisplayName(doorId)}.`, 2000);
  }

  /**
   * Commit the ADD-door sub-mode at the GHOST's current spot. The green/red
   * ghost (S6b/ghost) already did the raycast → wall → snap → clamp → validate
   * every mousemove and stashed it in `ghostDoor`; a click just re-derives that
   * from the pointer (so a synthetic click with no preceding mousemove still
   * commits AT the pointer — mirrors commitCarry's updateCarryFromPointer-first
   * pattern) and drops the door. On success: seedDoorLayoutDefaults() (SEED-FIRST
   * — see removeSelectedDoor) then writeDoorLayout with a fresh `d:`-prefixed free
   * id, and leave add-mode (which hides the ghost). On failure: hint the reason
   * and STAY armed, keeping the (red) ghost so the owner can nudge to a clearer
   * spot.
   */
  private tryPlaceDoorAt(clientX: number, clientY: number): void {
    if (!this.mayWriteRoomDoc()) return; // 🔒 writeDoorLayout below
    // Re-derive the ghost pose at the click point (see method doc), then commit
    // from the stashed snapped wall/lateral so the door lands where it showed.
    this.updateDoorGhostFromPointer(clientX, clientY);
    const ghost = this.ghostDoor;
    if (!ghost) return; // pointer wasn't over the floor plane — nothing to place
    if (!ghost.verdict.ok) {
      showHint(`CAN'T ADD DOOR — ${ghost.verdict.reason}`, 2400);
      return; // stay armed so the owner can nudge to a clearer spot
    }

    seedDoorLayoutDefaults();
    const newDoorId = `d:${mintDoorId()}`;
    writeDoorLayout({
      id: newDoorId,
      wall: ghost.wall,
      lateral: ghost.lateral,
      size: 'large',
      enabled: true,
      placed: true,
    });
    this.setAddDoorMode(false); // hides the ghost (existing exit-add behaviour)
    showHint(`Added ${doorDisplayName(newDoorId)}.`, 2000);
  }

  // ── Door ghost preview (#28 S6b/ghost — furniture-like green/red follow) ─────

  /**
   * Lazily build (once) the reusable translucent door ghost and parent it to
   * the SAME group the real door groups + click plane live in — platformGroup,
   * reached via the click plane's parent so no new world API is needed (door
   * groups, furniture groups and the click plane are all children of it, and
   * its origin is the world origin, so poseFromWall's x/z map straight through).
   *
   * The box is sized like the door OPENING (docking.ts buildDoorGroup — #91's
   * single 2 m size) with a shallow depth, and its geometry is shifted DOWN 0.5 m
   * so the mesh ORIGIN coincides with the real door group's origin (that group
   * sits at world y=2 with its floor at local y=−2, i.e. opening centre at local
   * y=−0.5). Positioning the ghost at (pose.x, 2, pose.z) — exactly like the
   * door group — then drops it into the opening. MeshBasicMaterial (transparent,
   * unlit) coloured with the furniture carry's exact valid/invalid hexes, so the
   * preview reads the same as a carried piece. Returns null only if the world /
   * click plane isn't ready (never, while add-door is armed).
   */
  private ensureDoorGhost(): THREE.Mesh | null {
    if (this.doorGhost) return this.doorGhost;
    const parent = this.world?.getClickPlane()?.parent;
    if (!parent) return null;
    const geo = new THREE.BoxGeometry(DOOR_OPENING_WIDTH, DOOR_OPENING_HEIGHT, 0.5);
    geo.translate(0, -0.5, 0); // mesh origin → door-group origin (world y=2)
    const mat = new THREE.MeshBasicMaterial({
      color: CARRY_VALID_EMISSIVE, // furniture carry's green; flipped red on invalid
      transparent: true,
      opacity: 0.4,
      depthWrite: false, // a wash, not an occluder — don't z-fight the wall
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 3; // draw over the wall so the tint reads through
    parent.add(mesh);
    this.doorGhost = mesh;
    return mesh;
  }

  /**
   * Follow the pointer while add-door is armed: raycast the click plane → nearest
   * wall + along-wall lateral (wallAndLateralFromPoint) → snap to the parity grid
   * (snapDoorLateral) → clamp to the wall's corner-clear limit → pose the ghost
   * (poseFromWall) → validate (validateDoorPlacement) and tint green/red. Cheap
   * enough to run per mousemove — it reuses the one ghost mesh (no geometry
   * rebuild) and validateDoorPlacement is pure. Off the plane → hide the ghost.
   * Stashes {wall, lateral, verdict} in `ghostDoor` for the click commit.
   */
  private updateDoorGhostFromPointer(clientX: number, clientY: number): void {
    const world = this.world;
    const camera = window.gameRenderer?.camera;
    const plane = world?.getClickPlane();
    if (!world || !camera || !plane) return;
    const ghost = this.ensureDoorGhost();
    if (!ghost) return;
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const hits = this.raycaster.intersectObject(plane, false);
    if (hits.length === 0) { this.hideDoorGhost(); return; }

    const { wall, lateral } = wallAndLateralFromPoint(hits[0].point.x, hits[0].point.z);
    const snapped = snapDoorLateral('large', lateral);
    const limit = doorLateralLimitForWall(wall);
    // 🚪 #91: clamp INWARD onto the grid. A plain min/max against the limit
    // could hand back an off-grid lateral near a corner (the limit is not
    // necessarily a grid line for every room size), and that value was written
    // verbatim — one door half a tile out of step with all the others.
    const clamped = Math.max(doorGridCeil(-limit), Math.min(doorGridFloor(limit), snapped));
    const pose = poseFromWall(wall, clamped);
    ghost.position.set(pose.x, 2, pose.z); // world y=2 — matches the door group
    ghost.rotation.y = pose.frameYaw;
    ghost.visible = true;

    const verdict = validateDoorPlacement(wall, clamped);
    this.setDoorGhostColor(verdict.ok);
    this.ghostDoor = { wall, lateral: clamped, verdict };
  }

  /** Flip the ghost between the furniture carry's exact green (valid) and red
   *  (invalid) hexes. */
  private setDoorGhostColor(valid: boolean): void {
    const mat = this.doorGhost?.material as THREE.MeshBasicMaterial | undefined;
    if (mat) mat.color.setHex(valid ? CARRY_VALID_EMISSIVE : CARRY_INVALID_EMISSIVE);
  }

  /** Hide the reusable ghost (disarm / off-plane) — instance kept for re-arm. */
  private hideDoorGhost(): void {
    if (this.doorGhost) this.doorGhost.visible = false;
    this.ghostDoor = null;
  }

  /** Fully tear down the ghost (leaving edit mode): unparent + dispose the
   *  one-off geometry/material so nothing leaks after the session. */
  private disposeDoorGhost(): void {
    if (this.doorGhost) {
      this.doorGhost.parent?.remove(this.doorGhost);
      this.doorGhost.geometry.dispose();
      (this.doorGhost.material as THREE.Material).dispose();
      this.doorGhost = null;
    }
    this.ghostDoor = null;
  }

  // ── Door move (#28 S6c — drag an existing door along its wall) ───────────────

  /**
   * Pick up the (already selected) door — enter the 1-D drag. The furniture
   * beginCarry reduced to a wall: gated on the door being UNPAIRED (a docked
   * module follows its door — moving it would tear the pairing; the same rule
   * REMOVE and the keypad slider enforce), then the ACTUAL group becomes the
   * live preview, tinted with the carry green/red. The origin lateral is
   * stashed so Esc / right-click restores the exact pose with no doc write.
   *
   * Editor currency: `lateral` is always the door's world CENTRE along its
   * wall — which is exactly what the record stores (#18, one currency), so
   * the pickup reads the opening verbatim.
   */
  private beginDoorDrag(doorId: string): void {
    const world = this.world;
    if (!world || this.carrying || this.doorDrag) return;
    if (world.dockingSystem?.isDoorPaired(doorId)) {
      showHint('Unpair this door first (open its keypad), then move it.', 2800);
      return;
    }
    const held = doorHeldBy(doorId);
    if (held) {
      showHint(doorStays(held), 3200);
      return;
    }
    const group = world.dockingSystem?.getDoorGroups().get(doorId);
    const opening = currentDoorOpenings().find((o) => o.id === doorId);
    if (!group || !opening) return;

    // WALL-LOCK to the door's wall; opening.lateral is the world centre.
    // 🚪 #18: ONE currency — the record — for every door. The cardinal branch
    // that stashed baseCentre/storeShift to round-trip the retired floorPlan
    // slide store is gone with the store itself.
    const wall = opening.wall;
    const originLateral = opening.lateral;

    this.doorDrag = {
      doorId,
      group,
      wall,
      originLateral,
      candidateLateral: originLateral,
      valid: true,
    };
    this.setHovered(null);
    this.syncRemoveButton(); // no removal mid-drag — hide the button (#53 rule)
    this.revalidateDoorDrag(true);
    this.setCanvasCursor('grabbing');
    showHint('MOVING DOOR — slides along its wall · click to place · ESC cancel', 5000);
  }

  /**
   * The world pose for a dragged door at a centre `lateral` — pure
   * poseFromWall for every door (#18): the post-drop reconcile derives the
   * same pose from the same record, so the preview and the doc echo agree.
   */
  private doorDragPose(
    d: { wall: DoorWall },
    lateral: number,
  ): PhysicalDoorPose {
    return poseFromWall(d.wall, lateral);
  }

  /**
   * The drag's lateral clamp: the wall's corner-clear run, aligned inward onto
   * the grid so a clamped-at-the-edge candidate is still a legal door centre.
   */
  private doorDragClamp(d: { wall: DoorWall }): { lo: number; hi: number } {
    // 🚪 #18: the full wall run for every door. The cardinal intersection with
    // the retired store's own clamp — which silently cost every cardinal door
    // 3–4 m of an 8 m wall — died with the store.
    const limit = doorLateralLimitForWall(d.wall);
    return { lo: doorGridCeil(-limit), hi: doorGridFloor(limit) };
  }

  /**
   * Follow the pointer: raycast the click plane, project the hit onto the
   * door's OWN wall axis (n/s walls slide in x, e/w in z — which wall the
   * pointer is NEAREST is deliberately ignored; the wall never changes
   * mid-drag), snap to the door-size parity grid, clamp, re-pose the group and
   * re-validate. The furniture updateCarryFromPointer collapsed to 1-D.
   */
  private updateDoorDragFromPointer(clientX: number, clientY: number): void {
    const d = this.doorDrag;
    const camera = window.gameRenderer?.camera;
    const plane = this.world?.getClickPlane();
    if (!d || !camera || !plane) return;
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const hits = this.raycaster.intersectObject(plane, false);
    if (hits.length === 0) return;

    const raw = d.wall === 'y-' || d.wall === 'y+' ? hits[0].point.x : hits[0].point.z;
    // 🚪 #91: snap the world CENTRE straight onto the grid line. The #86 review
    // moved this into store currency to survive the round-trip, but for east /
    // west that shifted every snap by half a tile (storeShift is 0.5 there, not
    // the 0 the commit assumed) — a dragged e/w door could never sit ON a grid
    // line again, not even back at its default. The store now snaps
    // base-relative and every slot base is an integer, so a world-grid centre
    // round-trips exactly and the currency detour is gone.
    const snapped = snapDoorLateral('large', raw);
    const { lo, hi } = this.doorDragClamp(d);
    const clamped = Math.max(lo, Math.min(hi, snapped));
    if (clamped === d.candidateLateral) return;
    d.candidateLateral = clamped;
    const pose = this.doorDragPose(d, clamped);
    d.group.position.set(pose.x, 2, pose.z); // world y=2 — the door-group height
    d.group.rotation.y = pose.frameYaw;
    this.revalidateDoorDrag();
  }

  /** Re-check the candidate spot (self-excluded — the door must not collide
   *  with its own current opening) and retint on a verdict flip. */
  private revalidateDoorDrag(forceTint = false): void {
    const d = this.doorDrag;
    if (!d) return;
    const ok = validateDoorPlacement(d.wall, d.candidateLateral, d.doorId).ok;
    if (ok !== d.valid || forceTint) {
      d.valid = ok;
      this.applyTint(
        d.doorId,
        ok ? CARRY_VALID_EMISSIVE : CARRY_INVALID_EMISSIVE,
        ok ? CARRY_VALID_INTENSITY : CARRY_INVALID_INTENSITY,
      );
    }
  }

  /**
   * Drop the door at the current candidate lateral. A FRESH verdict gates the
   * drop (mirror of commitCarry — never trust the cached tint); an invalid
   * spot refuses with a hint and STAYS in the drag, exactly like furniture.
   *
   * On success the drag ends CLEANLY BEFORE the doc write: the write fires the
   * reconcile synchronously (repositionDoorGroups / reconcileDoorLayout →
   * onDoorLayoutChanged), and a still-live drag would read as "remote edit
   * mid-drag" and abort against our own echo. The group already sits at the
   * candidate pose, so the echo's re-position is a visual no-op — local
   * end-of-drag state never fights the reconcile.
   *
   * 🚪 #18 ONE WRITE for every door: the record (absolute lateral, placed) —
   * plus clearDoorSlide, so the read boundary's legacy fold cannot re-add a
   * stale drag on top. The split-write seam this block used to document (a
   * cardinal riding the retired floorPlan slide store) is deleted.
   */
  private commitDoorDrag(): void {
    const d = this.doorDrag;
    const world = this.world;
    if (!d || !world) return;
    // 🔒 Re-authorise at the DROP, for the same reason commitCarry does: the
    // drag may have been held open across a deed transfer or the start of a
    // leave. The refusal cannot strand the door either — exit()'s
    // cancelDoorDrag('teardown') re-poses it at its origin lateral.
    if (!this.mayWriteRoomDoc()) return;
    // 🏗️ Another player put the robots to work at it while it was in hand.
    const held = doorHeldBy(d.doorId);
    if (held) {
      this.cancelDoorDrag('teardown');
      showHint(doorStays(held), 3200);
      return;
    }

    const verdict = validateDoorPlacement(d.wall, d.candidateLateral, d.doorId);
    if (!verdict.ok) {
      d.valid = false;
      this.applyTint(d.doorId, CARRY_INVALID_EMISSIVE, CARRY_INVALID_INTENSITY);
      showHint(`CAN'T PLACE — ${verdict.reason}`, 2200);
      return;
    }

    const { doorId, wall, candidateLateral } = d;
    this.doorDrag = null;
    // Back to the plain selected state (the door stays selected, like a
    // placed furniture item).
    if (this.selectedId === doorId) {
      this.applyTint(doorId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else {
      this.clearTint(doorId);
    }
    this.syncRemoveButton();
    this.setCanvasCursor('');

    // SEED-FIRST trap: the reconcile removes any group not in the map, so a
    // layout write against an UNSEEDED room would wipe the built-in defaults.
    // Idempotent — same rule as add/remove (S6b).
    seedDoorLayoutDefaults();
    const rec = readAllDoorLayout().get(doorId);
    writeDoorLayout({
      ...(rec ?? { id: doorId, size: 'large' as const, enabled: true }),
      id: doorId,
      wall,
      lateral: candidateLateral,
      placed: true,
    });
    // 🚪 #18: the record is the sole position now — clear any residual slide
    // for a legacy id, or the read-boundary fold would re-add the old drag on
    // top of the freshly written absolute lateral and the door would jump.
    clearDoorSlide(doorId);
    showHint('Door moved.', 1400);
  }

  /**
   * Cancel back to the exact origin lateral (Esc / right-click / exit).
   * Nothing was written during the drag, so this is a pure visual re-pose —
   * the mirror of cancelCarry, and `cause` carries the same meaning there:
   * 'user' announces, 'teardown' is silent. A door drag has no auto-entered
   * session to end (the context menu is furniture-only), so that is the whole
   * difference here — the word is shared so the two mirrors cannot drift.
   */
  private cancelDoorDrag(cause: 'user' | 'teardown'): void {
    const d = this.doorDrag;
    if (!d) return;
    const pose = this.doorDragPose(d, d.originLateral);
    d.group.position.set(pose.x, 2, pose.z);
    d.group.rotation.y = pose.frameYaw;
    this.doorDrag = null;
    if (this.selectedId === d.doorId) {
      this.applyTint(d.doorId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else {
      this.clearTint(d.doorId);
    }
    this.syncRemoveButton();
    this.setCanvasCursor('');
    if (cause === 'user') showHint('Move cancelled.', 1400);
  }

  /**
   * Drop a live drag WITHOUT re-posing the group — for doc-driven reconciles
   * (onDoorLayoutChanged), where the reconcile's pose is authoritative and the
   * stashed origin may describe a door that was just moved, rebuilt or removed
   * by a remote peer. Tint restore only (harmless on disposed materials).
   */
  /**
   * 🚪 #28 S6c (#86 review): a floorPlan door-placement change landing MID-DRAG
   * is a REMOTE slide of a cardinal — the wall-computer slider or another
   * client's drag; our own drop ends the drag BEFORE the write, so its echo
   * never gets here with one live. world.reconcileDoorPlacements has just
   * re-posed the door groups underneath the drag, so the stashed origin is no
   * longer the truth Esc would restore. Mirror onDoorLayoutChanged: drop a live
   * CARDINAL drag without re-posing and let the doc-derived pose stand. A FREE
   * door's drag survives — the placement reconcile never touches free groups.
   */
  public onDoorPlacementsChanged(): void {
    // A remote floorPlan change re-poses doors under any live drag (the fold
    // reads it) — same abort rule for every door now.
    if (this.doorDrag) this.abortDoorDrag();
  }

  private abortDoorDrag(): void {
    const d = this.doorDrag;
    if (!d) return;
    this.doorDrag = null;
    if (this.selectedId === d.doorId) {
      this.applyTint(d.doorId, SELECT_EMISSIVE, SELECT_INTENSITY);
    } else {
      this.clearTint(d.doorId);
    }
    this.syncRemoveButton();
    this.setCanvasCursor('');
    showHint('Door move interrupted by a room edit.', 2000);
  }

  // ── Window add / remove (#80 S4 — the window editor MVP) ────────────────────

  /**
   * 🪟 #80 S4: remove the SELECTED window from the shared layout. No pairing gate
   * (windows are passive holes, unlike doors) and no seed-first hazard (windows
   * have no defaults — an empty map means no windows). Restore its highlight +
   * drop it from the index while its box still exists, then deleteWindowLayout();
   * the doc observer's reconcile rebuilds the hull (hole + glass gone) + the
   * click-boxes and re-runs onWindowLayoutChanged.
   */
  private removeSelectedWindow(windowId: string): void {
    const world = this.world;
    if (!world) return;

    // Teardown BEFORE the delete disposes the box's material (setSelected(null)
    // → clearTint hides the live box).
    this.setSelected(null);
    if (this.hoveredId === windowId) this.setHovered(null);
    const meshes = this.itemMeshes.get(windowId) ?? [];
    for (const mesh of meshes) this.meshToItem.delete(mesh);
    this.itemMeshes.delete(windowId);
    const meshSet = new Set<THREE.Object3D>(meshes);
    this.raycastTargets = this.raycastTargets.filter((m) => !meshSet.has(m));
    this.windowIds.delete(windowId);

    deleteWindowLayout(windowId);
    showHint(`Removed window ${windowId}.`, 2000);
  }

  /**
   * 🪟 #80 S4: commit the ADD-window sub-mode at the GHOST's current spot. Like
   * tryPlaceDoorAt, a click re-derives the ghost from the pointer (so a synthetic
   * click with no preceding mousemove still commits AT the pointer) then writes
   * the record. On success: writeWindowLayout with a fresh `w:`-prefixed id at the
   * default size, and leave add-mode (hides the ghost). On failure: hint + STAY
   * armed, keeping the red ghost so the owner can nudge to a clearer spot.
   */
  private tryPlaceWindowAt(clientX: number, clientY: number): void {
    if (!this.mayWriteRoomDoc()) return; // 🔒 writeWindowLayout below
    this.updateWindowGhostFromPointer(clientX, clientY);
    const ghost = this.ghostWindow;
    if (!ghost) return; // pointer wasn't over the surface plane
    if (!ghost.verdict.ok) {
      showHint(`CAN'T ADD WINDOW — ${ghost.verdict.reason}`, 2400);
      return; // stay armed so the owner can nudge to a clearer spot
    }

    const size = this.ghostSize(); // manual override, else roof auto-fit
    writeWindowLayout({
      id: `w:${mintDoorId()}`, // a plain uuid; the `w:` marks a window record
      surface: ghost.surface,
      along: ghost.along,
      across: ghost.across,
      w: size.w,
      h: size.h,
      r: WINDOW_DEFAULT.r,
      enabled: true,
    });
    this.setAddWindowMode(false); // hides the ghost
    showHint(`Window added on ${SURFACE_LABEL[ghost.surface]} — look outside.`, 2200);
  }

  // ── Window ghost preview (#80 S4/ghost — furniture-like green/red follow) ────

  /**
   * Lazily build (once) the reusable translucent window ghost, parented to the
   * SAME group the hull + click plane live in (platformGroup, via the click
   * plane's parent — world-origin frame, so surfaceCenterWorld maps straight
   * through). A default-sized box, coloured with the furniture carry's
   * valid/invalid hexes; ORIENTED to the active surface each frame.
   */
  private ensureWindowGhost(): THREE.Mesh | null {
    if (this.windowGhost) return this.windowGhost;
    const parent = this.world?.getClickPlane()?.parent;
    if (!parent) return null;
    // local x=w along uDir, y=h along vDir, z=thickness along the surface normal
    const size = this.ghostSize();
    const geo = new THREE.BoxGeometry(size.w, size.h, WINDOW_BOX_THICKNESS);
    this.windowGhostSize = { ...size };
    const mat = new THREE.MeshBasicMaterial({
      color: CARRY_VALID_EMISSIVE, // green; flipped red on invalid
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 3; // draw over the wall/glass so the tint reads through
    parent.add(mesh);
    this.windowGhost = mesh;
    return mesh;
  }

  /** Orient the ghost box to the ACTIVE surface's world frame (surfaceBasis). */
  private orientWindowGhost(): void {
    const ghost = this.windowGhost;
    if (!ghost) return;
    const { uDir, vDir, normal } = surfaceBasis(this.windowSurface);
    ghost.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(uDir, vDir, normal));
  }

  /** The ghost/placement size: a manual override, else the surface's auto-fit. */
  private ghostSize(): { w: number; h: number } {
    return this.windowSizeOverride ?? autoWindowSize(this.windowSurface);
  }

  /** Rebuild the ghost box geometry when its size changes (surface auto-fit or a
   *  manual resize). Roof panels auto-fit, so the ghost grows/shrinks per surface. */
  private resizeWindowGhost(): void {
    const ghost = this.windowGhost;
    if (!ghost) return;
    const size = this.ghostSize();
    if (size.w === this.windowGhostSize.w && size.h === this.windowGhostSize.h) return;
    ghost.geometry.dispose();
    ghost.geometry = new THREE.BoxGeometry(size.w, size.h, WINDOW_BOX_THICKNESS);
    this.windowGhostSize = { ...size };
  }

  // ── Manual resize (#80 S4/resize — keys ,/. width · ↑/↓ height · F auto-fit) ──

  /** Adjust the ARMED ghost's manual size by (dw, dh), clamped to the surface's
   *  limits, then re-pose. Sets windowSizeOverride so the committed window keeps it. */
  private resizeGhost(dw: number, dh: number): void {
    const base = this.ghostSize();
    const lim = windowSizeLimits(this.windowSurface);
    const w = clampNum(base.w + dw, WINDOW_MIN_SIZE, lim.maxW);
    const h = clampNum(base.h + dh, WINDOW_MIN_SIZE, lim.maxH);
    this.windowSizeOverride = { w, h };
    this.resizeWindowGhost();
    if (this.lastPointer.has) this.updateWindowGhostFromPointer(this.lastPointer.x, this.lastPointer.y);
    else this.orientWindowGhost();
    showHint(`Window ${w.toFixed(2)} × ${h.toFixed(2)} m · , . width · ↑ ↓ height · F auto-fit`, 1800);
  }

  /** F while arming: drop the override → back to the surface's auto-fit size. */
  private resetGhostAuto(): void {
    this.windowSizeOverride = null;
    this.resizeWindowGhost();
    if (this.lastPointer.has) this.updateWindowGhostFromPointer(this.lastPointer.x, this.lastPointer.y);
    else this.orientWindowGhost();
    const s = this.ghostSize();
    showHint(`Auto-fit ${s.w.toFixed(2)} × ${s.h.toFixed(2)} m`, 1500);
  }

  /**
   * Resize the SELECTED window by (dw, dh) — or re-apply auto-fit when `auto`.
   * Updates the record's w/h (clamped to the surface) and re-clamps its
   * along/across so a grown opening stays inside the strip, then writeWindowLayout
   * → the reconcile re-renders the hull + click-box live (selection persists).
   */
  private resizeSelectedWindow(dw: number, dh: number, auto: boolean): void {
    const id = this.selectedId;
    if (!id || !this.windowIds.has(id)) return;
    // 🔒 writeWindowLayout below. Gated after the cheap selection test so a
    // keypress with no window selected stays a no-op rather than a refusal.
    if (!this.mayWriteRoomDoc()) return;
    const rec = readAllWindowLayout().get(id);
    if (!rec) return;
    let w: number;
    let h: number;
    if (auto) {
      ({ w, h } = autoWindowSize(rec.surface));
    } else {
      const lim = windowSizeLimits(rec.surface);
      w = clampNum(rec.w + dw, WINDOW_MIN_SIZE, lim.maxW);
      h = clampNum(rec.h + dh, WINDOW_MIN_SIZE, lim.maxH);
    }
    const along = clampWindowAlong(rec.along, w);
    const across = clampWindowAcross(rec.surface, rec.across, h);
    // Gate the resize the SAME way as placement: a grown window must still clear
    // the other windows AND the doors on its wall (else '.' could grow it over a
    // door / neighbour). On reject, keep the current size + hint the reason.
    const verdict = validateWindowPlacement(rec.surface, along, across, w, h, id);
    if (!verdict.ok) {
      showHint(`Can't resize — ${verdict.reason}.`, 1800);
      return;
    }
    if (this.world && !this.world.windowClearsDoors(rec.surface, along, w)) {
      showHint("Can't resize — would overlap a door.", 1800);
      return;
    }
    writeWindowLayout({ ...rec, w, h, along, across });
    showHint(`Window ${w.toFixed(2)} × ${h.toFixed(2)} m${auto ? ' (auto-fit)' : ''}`, 1600);
  }

  /**
   * Follow the pointer while add-window is armed: intersect the pointer ray with
   * the ACTIVE surface's MATH PLANE (a plane raycast reaches every surface —
   * incl. the horizontal ridge / floor — regardless of occlusion, which a
   * geometry raycast can't under the fixed-iso, yaw-only camera). Decompose the
   * hit into (along, across) via the surface basis, snap to the 1 m lattice,
   * clamp, pose + orient the ghost, validate, tint green/red. Off the plane →
   * hide. Stashes {surface, along, across, verdict} for the click commit.
   */
  private updateWindowGhostFromPointer(clientX: number, clientY: number): void {
    const world = this.world;
    const camera = window.gameRenderer?.camera;
    if (!world || !camera) return;
    const ghost = this.ensureWindowGhost();
    if (!ghost) return;
    this.lastPointer = { x: clientX, y: clientY, has: true };
    this.pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, camera);

    const surface = this.windowSurface;
    const size = this.ghostSize(); // manual override, else roof auto-fit
    this.resizeWindowGhost();
    const { uDir, vDir, normal } = surfaceBasis(surface);
    const a = surfaceCenterWorld(surface, 0, 0);
    const anchor = this.windowAnchor.set(a.x, a.y, a.z);
    const plane = this.windowPlane.setFromNormalAndCoplanarPoint(normal, anchor);
    const hit = this.raycaster.ray.intersectPlane(plane, this.windowHit);
    if (!hit) { this.hideWindowGhost(); return; } // ray parallel to the surface

    const rel = hit.sub(anchor); // hit is windowHit; mutate in place
    const along = clampWindowAlong(snapWindowAlong(rel.dot(uDir)), size.w);
    const across = clampWindowAcross(surface, snapWindowAlong(rel.dot(vDir)), size.h);
    const c = surfaceCenterWorld(surface, along, across);
    ghost.position.set(c.x, c.y, c.z);
    this.orientWindowGhost();
    ghost.visible = true;

    let verdict = validateWindowPlacement(surface, along, across, size.w, size.h);
    // 🚪 A window on a side wall must clear the doors on that wall (checked
    // against the ACTUAL door groups, so it's right even for odd door layouts).
    if (verdict.ok && this.world && !this.world.windowClearsDoors(surface, along, size.w)) {
      verdict = { ok: false, reason: 'overlaps a door' };
    }
    this.setWindowGhostColor(verdict.ok);
    this.ghostWindow = { surface, along, across, verdict };
  }

  /** Flip the ghost between the furniture carry's green (valid) / red (invalid). */
  private setWindowGhostColor(valid: boolean): void {
    const mat = this.windowGhost?.material as THREE.MeshBasicMaterial | undefined;
    if (mat) mat.color.setHex(valid ? CARRY_VALID_EMISSIVE : CARRY_INVALID_EMISSIVE);
  }

  /** Hide the reusable ghost (disarm / off-plane) — instance kept for re-arm. */
  private hideWindowGhost(): void {
    if (this.windowGhost) this.windowGhost.visible = false;
    this.ghostWindow = null;
  }

  /** Fully tear down the window ghost (leaving edit mode). */
  private disposeWindowGhost(): void {
    if (this.windowGhost) {
      this.windowGhost.parent?.remove(this.windowGhost);
      this.windowGhost.geometry.dispose();
      (this.windowGhost.material as THREE.Material).dispose();
      this.windowGhost = null;
    }
    this.ghostWindow = null;
  }

  /**
   * 🪟 #80 S4: a window's only per-id mesh is its (normally hidden) click-box, so
   * highlight it by flipping that box's own translucent material on/off with the
   * hover/select colour — the window analogue of a door's emissive tint.
   * `intensity` doubles as the wash opacity (HOVER 0.28 / SELECT 0.65 read well);
   * 0 clears it back to hidden. Routed here from applyTint/clearTint by windowId.
   */
  private setWindowBoxTint(id: string, hex: number, intensity: number): void {
    const group = this.world?.getWindowGroups().get(id);
    if (!group) return;
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshBasicMaterial;
      if (intensity <= 0) {
        m.visible = false;
        m.opacity = 0;
        return;
      }
      m.color.setHex(hex);
      m.opacity = Math.min(0.6, intensity);
      m.visible = true;
    });
  }

  /** Validate the current candidate against live player positions. */
  private currentCarryVerdict(): PlacementVerdict {
    const c = this.carrying;
    const world = this.world;
    if (!c || !world) return { ok: false, reason: 'no carry in progress' };
    const player = world.getPlayer();
    const local = player.getPosition();

    // Per-frame flood origin: the player's live cell, unless it is blocked
    // in the CURRENT grid (transient — mid stand-up slide), then the origin
    // captured at pickup.
    let floodFrom = this.localFloodOrigin(player);
    const row = worldToRow(floodFrom.z);
    const col = worldToCol(floodFrom.x);
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE || !walkable[row][col]) {
      floodFrom = c.floodOrigin;
    }

    return validatePlacement(c.item, c.candidatePos, c.candidateRot, {
      playerPositions: [
        { x: local.x, z: local.z },
        ...world.getRemotePlayerPositions(),
      ],
      floodFrom,
      requiredReachable: c.requiredReachable,
      panelMakesWay: true,
    });
  }

  /** Re-check validity; retint green/red only when the verdict flips. */
  private revalidateCarry(forceTint = false): void {
    const c = this.carrying;
    if (!c) return;
    const ok = this.currentCarryVerdict().ok;
    if (ok !== c.valid || forceTint) {
      c.valid = ok;
      this.applyTint(
        c.itemId,
        ok ? CARRY_VALID_EMISSIVE : CARRY_INVALID_EMISSIVE,
        ok ? CARRY_VALID_INTENSITY : CARRY_INVALID_INTENSITY,
      );
    }
  }

  /**
   * The local player's connectivity origin: their position — or, while
   * seated (the sit point is INSIDE a footprint, so its cell is blocked),
   * the occupied seat's front point. Either way the result is nudged onto a
   * WALKABLE cell (nudgeToWalkable), because computeReachable flooding from a
   * blocked cell returns an all-false grid, and that failure is silent in the
   * worst possible direction — see collectRequiredReachable.
   */
  private localFloodOrigin(player: Player): { x: number; z: number } {
    return nudgeToWalkable(floorSpotOf(player));
  }

  /**
   * Snapshot the front points that are currently reachable from the flood
   * origin — the set a valid drop must preserve (plan §E3): every seat
   * front and every device front. Not the doors': furniture may block a door
   * (Dorkmo, 2026-12-22), and the drop says so. Nor the room's control
   * panel's, which makes way (validatePlacement check 7). The MOVED item's
   * own fronts are excluded — they are rebaked at its new position after
   * commit. Fixed for the whole carry: the pre-move grid cannot change while
   * the item is held (its original obstacle never leaves OBSTACLES).
   */
  private collectRequiredReachable(
    itemId: string,
    origin: { x: number; z: number },
  ): Needed[] {
    const reachable = computeReachable(OBSTACLES, origin.x, origin.z);
    const isReachable = (p: { x: number; z: number }): boolean => {
      const row = worldToRow(p.z);
      const col = worldToCol(p.x);
      return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && reachable[row][col];
    };
    const pts: Needed[] = [];
    for (const seat of SEATS) {
      if (seat.id.startsWith(`${itemId}:`)) continue;
      if (isReachable(seat.front)) pts.push({ x: seat.front.x, z: seat.front.z });
    }
    for (const device of DEVICES) {
      if (device.id === itemId || device.kind === 'roomTerminal') continue;
      pts.push(...neededFor(device.id, device.front, isReachable));
    }
    return pts;
  }

  private setHovered(itemId: string | null): void {
    if (itemId === this.hoveredId) return;
    // Clear the old hover tint (unless that item is selected — the selected
    // tint owns it).
    if (this.hoveredId && this.hoveredId !== this.selectedId) {
      this.clearTint(this.hoveredId);
    }
    this.hoveredId = itemId;
    if (this.hoveredId && this.hoveredId !== this.selectedId) {
      this.applyTint(this.hoveredId, HOVER_EMISSIVE, HOVER_INTENSITY);
    }
    this.setCanvasCursor(this.hoveredId ? 'pointer' : '');
  }

  private setSelected(itemId: string | null): void {
    if (itemId === this.selectedId) return;
    if (this.selectedId) {
      this.clearTint(this.selectedId);
      // The pointer may still be over the previously selected item — let the
      // next mousemove re-derive its hover tint rather than guessing here.
      if (this.hoveredId === this.selectedId) this.hoveredId = null;
    }
    this.selectedId = itemId;
    if (this.selectedId) {
      // Selected tint replaces any hover tint on the same item.
      this.clearTint(this.selectedId);
      if (this.hoveredId === this.selectedId) this.hoveredId = null;
      this.applyTint(this.selectedId, SELECT_EMISSIVE, SELECT_INTENSITY);
      this.showLabel(this.selectedId);
    } else {
      this.hideLabel();
    }
    this.syncRemoveButton();
  }

  /**
   * Apply an emissive tint to every tintable material of an item. Originals
   * are saved once per material (dedupe via the savedEmissive map keys);
   * non-emissive materials (MeshBasicMaterial rug/strip layers) are skipped,
   * as is the shared rig OUTLINE_MAT — furniture groups never contain it,
   * but guard anyway (#27's shared-material lesson).
   */
  private applyTint(itemId: string, emissive: number, intensity: number): void {
    // 🪟 #80 S4: windows have no emissive mesh — highlight their click-box wash.
    if (this.windowIds.has(itemId)) { this.setWindowBoxTint(itemId, emissive, intensity); return; }
    const meshes = this.itemMeshes.get(itemId);
    if (!meshes) return;
    const touched = new Set<THREE.Material>();
    for (const mesh of meshes) {
      const mat = mesh.material as THREE.Material;
      if (!mat || mat === (OUTLINE_MAT as THREE.Material) || touched.has(mat)) continue;
      touched.add(mat);
      if (!isEmissiveMaterial(mat)) continue;
      if (!this.savedEmissive.has(mat)) {
        this.savedEmissive.set(mat, {
          hex: mat.emissive.getHex(),
          intensity: mat.emissiveIntensity,
        });
      }
      mat.emissive.setHex(emissive);
      mat.emissiveIntensity = intensity;
    }
  }

  /** Restore the exact saved emissive state of every material of an item. */
  private clearTint(itemId: string): void {
    // 🪟 #80 S4: a window's highlight lives on its click-box — hide it again.
    if (this.windowIds.has(itemId)) { this.setWindowBoxTint(itemId, 0, 0); return; }
    const meshes = this.itemMeshes.get(itemId);
    if (!meshes) return;
    for (const mesh of meshes) {
      const mat = mesh.material as THREE.Material;
      if (!mat || !isEmissiveMaterial(mat)) continue;
      const saved = this.savedEmissive.get(mat);
      if (!saved) continue;
      mat.emissive.setHex(saved.hex);
      mat.emissiveIntensity = saved.intensity;
      this.savedEmissive.delete(mat);
    }
  }

  private showLabel(itemId: string): void {
    if (!this.labelEl) {
      this.labelEl = document.createElement('div');
      this.labelEl.id = 'room-edit-label';
      // Docking-terminal palette; fixed + reprojected every frame in update().
      this.labelEl.style.cssText = `
        position: fixed;
        transform: translate(-50%, -130%);
        padding: 3px 10px;
        background: rgba(4, 8, 22, 0.92);
        border: 1px solid rgba(240, 192, 96, 0.55);
        border-radius: 6px;
        color: #f0c060;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 11px;
        letter-spacing: 0.5px;
        white-space: nowrap;
        z-index: 4600;
        pointer-events: none;
      `;
      document.body.appendChild(this.labelEl);
    }
    this.labelEl.textContent = this.labelTextForItem(itemId);
    this.labelEl.style.display = 'block';

    const group = this.groupForId(itemId);
    this.selectedTopY = group
      ? new THREE.Box3().setFromObject(group).max.y
      : 1.0;
    this.updateLabelPosition();
  }

  private labelTextForItem(itemId: string): string {
    if (!this.doorIds.has(itemId)) return itemId;
    // Mid-drag the wall comes from the drag (the record lags the pointer);
    // otherwise the display name speaks for the door — authored label first,
    // generated wall name second, never a raw id.
    if (this.doorDrag?.doorId === itemId) return "🚪 MOVING…";
    return `🚪 ${doorDisplayName(itemId)}`;
  }

  private hideLabel(): void {
    if (this.labelEl) this.labelEl.style.display = 'none';
  }

  /**
   * Show the floating ✕ REMOVE button iff an item is SELECTED and no carry
   * is live (#53). The movable guard is structural — buildRaycastIndex only
   * indexes movable items, so a selected item is movable by construction —
   * but re-checked so a future selectable-but-fixed item fails closed
   * (hidden), matching the "button hidden, not disabled" rule.
   * 🖥️ The room terminal is the one selectable, movable item that is NOT
   * removable (removeSelected explains why), so it is excluded explicitly.
   */
  private syncRemoveButton(): void {
    // 🚪 #28 S6b / 🪟 #80 S4: a selected DOOR or WINDOW shows the REMOVE button
    // too (movable furniture OR any door OR any window — the selectable classes).
    const isDoor = this.selectedId ? this.doorIds.has(this.selectedId) : false;
    const isWindow = this.selectedId ? this.windowIds.has(this.selectedId) : false;
    const item = this.selectedId ? FURNITURE.find((i) => i.id === this.selectedId) : undefined;
    const removableItem = !!item && item.movable && !isRoomTerminalKind(item.kind);
    const show = this.active && !this.carrying && !this.doorDrag
      && (isDoor || isWindow || removableItem);
    if (!this.removeBtnEl) {
      if (!show) return;
      this.removeBtnEl = document.createElement('button');
      this.removeBtnEl.id = 'room-edit-remove-btn';
      this.removeBtnEl.type = 'button';
      this.removeBtnEl.textContent = '✕ REMOVE';
      this.removeBtnEl.title = 'Remove to room inventory (X / Delete)';
      // Label palette shifted to the carry-invalid red; sits UNDER the label
      // (label transform is -130%, this one +35% off the same anchor).
      this.removeBtnEl.style.cssText = `
        position: fixed;
        transform: translate(-50%, 35%);
        padding: 3px 10px;
        background: rgba(22, 4, 8, 0.92);
        border: 1px solid rgba(224, 84, 84, 0.65);
        border-radius: 6px;
        color: #e05454;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4600;
        cursor: pointer;
      `;
      // stopPropagation: a button click must never bubble to the window
      // click routing and double as a canvas click (same input-capture rule
      // as the device UIs and the DEV panel).
      this.removeBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        this.removeSelected();
      });
      document.body.appendChild(this.removeBtnEl);
    }
    this.removeBtnEl.style.display = show ? 'block' : 'none';
    if (show) this.updateLabelPosition();
  }

  /**
   * The persistent, always-visible EXIT affordance (top-centre) for the whole
   * edit session. Clicking it calls exit() DIRECTLY — bypassing the keydown
   * Esc handler and its guards — and blurs itself first so any input that had
   * stolen focus (which would also have been swallowing the Esc key and the
   * +/- zoom keys) is released as we leave. stopPropagation keeps the click
   * off the window canvas-click routing (same rule as the REMOVE button).
   */
  private showExitButton(): void {
    if (!this.exitBtnEl) {
      this.exitBtnEl = document.createElement('button');
      this.exitBtnEl.id = 'room-edit-exit-btn';
      this.exitBtnEl.type = 'button';
      this.exitBtnEl.textContent = '✓ DONE EDITING';
      this.exitBtnEl.title = 'Leave edit mode (or press Esc)';
      this.exitBtnEl.style.cssText = `
        position: fixed;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        padding: 8px 20px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(240, 192, 96, 0.75);
        border-radius: 8px;
        color: #f0c060;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 13px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4700;
        cursor: pointer;
      `;
      this.exitBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        // Mirror the Esc two-stage semantics: a click WHILE carrying cancels the
        // move back to origin first; the next click then leaves edit mode.
        if (this.carrying) { this.cancelCarry('user'); return; }
        if (this.doorDrag) { this.cancelDoorDrag('user'); return; } // 🚪 #28 S6c
        this.exit();
      });
      document.body.appendChild(this.exitBtnEl);
    }
    this.exitBtnEl.style.display = 'block';
  }

  private hideExitButton(): void {
    if (this.exitBtnEl) this.exitBtnEl.style.display = 'none';
  }

  /**
   * 🚪 #28 S6b: the persistent ＋ DOOR button (under DONE EDITING). Toggles the
   * add-door sub-mode; while armed its border/colour flip to green and the label
   * reads ✕ CANCEL DOOR. stopPropagation keeps the click off the window
   * canvas-click routing (same rule as the REMOVE / DONE EDITING buttons).
   */
  private showAddDoorButton(): void {
    if (!this.addDoorBtnEl) {
      this.addDoorBtnEl = document.createElement('button');
      this.addDoorBtnEl.id = 'room-edit-add-door-btn';
      this.addDoorBtnEl.type = 'button';
      this.addDoorBtnEl.title = 'Add a door — then click a wall to place it';
      this.addDoorBtnEl.style.cssText = `
        position: fixed;
        top: 56px;
        left: 50%;
        transform: translateX(-50%);
        padding: 6px 18px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(240, 192, 96, 0.7);
        border-radius: 8px;
        color: #f0c060;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4700;
        cursor: pointer;
      `;
      this.addDoorBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        this.setAddDoorMode(!this.addDoorMode);
      });
      document.body.appendChild(this.addDoorBtnEl);
    }
    this.addDoorBtnEl.style.display = 'block';
    this.syncAddDoorButton();
  }

  private hideAddDoorButton(): void {
    if (this.addDoorBtnEl) this.addDoorBtnEl.style.display = 'none';
  }

  /** Reflect the armed/idle add-door state onto the ＋ DOOR button. */
  private syncAddDoorButton(): void {
    const btn = this.addDoorBtnEl;
    if (!btn) return;
    if (this.addDoorMode) {
      btn.textContent = '✕ CANCEL DOOR';
      btn.style.color = '#35d06a';
      btn.style.borderColor = 'rgba(53, 208, 106, 0.85)';
    } else {
      btn.textContent = '＋ DOOR';
      btn.style.color = '#f0c060';
      btn.style.borderColor = 'rgba(240, 192, 96, 0.7)';
    }
  }

  /**
   * 🚪 #28 S6b: arm / disarm the add-door sub-mode. Arming clears any selection
   * (the next click PLACES, it doesn't select) and shows the how-to hint;
   * disarming restores the pointer cursor.
   */
  private setAddDoorMode(on: boolean): void {
    if (this.addDoorMode === on) {
      this.syncAddDoorButton();
      return;
    }
    this.addDoorMode = on;
    if (on) {
      this.setAddWindowMode(false); // 🪟 the add/wallpaper sub-modes are exclusive
      this.setWallpaperMode(false); // 🖼️ #80 S6
      this.setSelected(null);
      this.setHovered(null);
      this.setCanvasCursor('crosshair');
      // 🚪 #28 S6b/ghost: build the reusable preview now (invisible until the
      // first pointer move positions it on a wall).
      this.ensureDoorGhost();
      showHint('ADD DOOR — move to a wall (green = ok, red = blocked) · click to place · ＋/✕ to cancel', 3500);
    } else {
      this.setCanvasCursor('');
      // 🚪 #28 S6b/ghost: drop the preview when disarming (kept for re-arm).
      this.hideDoorGhost();
    }
    this.syncAddDoorButton();
  }

  // ── ＋ WINDOW button + add-window sub-mode (#80 S4) ──────────────────────────

  /**
   * 🪟 #80 S4: the persistent ＋ WINDOW button (under ＋ DOOR). Toggles the
   * add-window sub-mode; while armed its border/colour flip to green and the
   * label reads ✕ CANCEL WINDOW. Only shown under the octagon-hull preview.
   */
  private showAddWindowButton(): void {
    if (!this.addWindowBtnEl) {
      this.addWindowBtnEl = document.createElement('button');
      this.addWindowBtnEl.id = 'room-edit-add-window-btn';
      this.addWindowBtnEl.type = 'button';
      this.addWindowBtnEl.title = 'Add a window — then click a side wall to place it';
      this.addWindowBtnEl.style.cssText = `
        position: fixed;
        top: 92px;
        left: 50%;
        transform: translateX(-50%);
        padding: 6px 18px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(155, 212, 232, 0.7);
        border-radius: 8px;
        color: #9bd4e8;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4700;
        cursor: pointer;
      `;
      this.addWindowBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        this.setAddWindowMode(!this.addWindowMode);
      });
      document.body.appendChild(this.addWindowBtnEl);
    }
    this.addWindowBtnEl.style.display = 'block';
    this.syncAddWindowButton();
  }

  private hideAddWindowButton(): void {
    if (this.addWindowBtnEl) this.addWindowBtnEl.style.display = 'none';
  }

  /** Reflect the armed/idle add-window state onto the ＋ WINDOW button. */
  private syncAddWindowButton(): void {
    const btn = this.addWindowBtnEl;
    if (!btn) return;
    if (this.addWindowMode) {
      btn.textContent = '✕ CANCEL WINDOW';
      btn.style.color = '#35d06a';
      btn.style.borderColor = 'rgba(53, 208, 106, 0.85)';
    } else {
      btn.textContent = '＋ WINDOW';
      btn.style.color = '#9bd4e8';
      btn.style.borderColor = 'rgba(155, 212, 232, 0.7)';
    }
  }

  /**
   * 🪟 #80 S4: arm / disarm the add-window sub-mode. Arming disarms add-door (the
   * two are exclusive), clears any selection (the next click PLACES) and shows
   * the how-to hint; disarming restores the pointer cursor + hides the ghost.
   */
  private setAddWindowMode(on: boolean): void {
    if (this.addWindowMode === on) {
      this.syncAddWindowButton();
      return;
    }
    this.addWindowMode = on;
    if (on) {
      this.setAddDoorMode(false); // 🚪 the add/wallpaper sub-modes are exclusive
      this.setWallpaperMode(false); // 🖼️ #80 S6
      // The window surface selector sits where the 🖼 WALLPAPER button lives —
      // hide the button while armed so they don't overlap (restored on disarm).
      this.hideWallpaperButton();
      this.setSelected(null);
      this.setHovered(null);
      this.setCanvasCursor('crosshair');
      this.ensureWindowGhost();
      this.resizeWindowGhost(); // match the active surface's auto-fit size
      this.orientWindowGhost();
      this.showWindowSurfaceSelector();
      showHint('ADD WINDOW — ◀ ▶ (or [ ]) surface · , . / ↑ ↓ resize · F auto-fit · move to aim · click to place · ＋/✕ cancel', 4600);
    } else {
      this.setCanvasCursor('');
      this.hideWindowGhost();
      this.hideWindowSurfaceSelector();
      if (this.wallpaperEligible) this.showWallpaperButton(); // restore the 🖼 row
      this.windowSizeOverride = null; // next arm starts at the surface auto-fit
      // Drop the stale pointer sample so a re-arm + surface-cycle before the
      // next mousemove doesn't re-pose the ghost to an old screen point.
      this.lastPointer.has = false;
    }
    this.syncAddWindowButton();
  }

  // ── Window SURFACE selector (#80 S4 — reach all 8 strips) ───────────────────

  /** The floating ◀ [surface] ▶ chip shown while add-window is armed. */
  private windowSurfaceEl: HTMLDivElement | null = null;

  private showWindowSurfaceSelector(): void {
    if (!this.windowSurfaceEl) {
      const bar = document.createElement('div');
      bar.id = 'room-edit-window-surface';
      bar.style.cssText = `
        position: fixed;
        top: 128px;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 8px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(155, 212, 232, 0.6);
        border-radius: 8px;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.5px;
        color: #9bd4e8;
        z-index: 4700;
        white-space: nowrap;
      `;
      const mkArrow = (txt: string, delta: number): HTMLButtonElement => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = txt;
        b.style.cssText = `
          background: rgba(155, 212, 232, 0.14);
          border: 1px solid rgba(155, 212, 232, 0.5);
          border-radius: 5px;
          color: #9bd4e8;
          font: inherit;
          padding: 2px 8px;
          cursor: pointer;
        `;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          (e.currentTarget as HTMLButtonElement).blur();
          this.cycleWindowSurface(delta);
        });
        return b;
      };
      const label = document.createElement('span');
      label.id = 'room-edit-window-surface-label';
      label.style.cssText = 'min-width: 120px; text-align: center;';
      bar.appendChild(mkArrow('◀', -1));
      bar.appendChild(label);
      bar.appendChild(mkArrow('▶', 1));
      document.body.appendChild(bar);
      this.windowSurfaceEl = bar;
    }
    this.windowSurfaceEl.style.display = 'flex';
    this.syncWindowSurfaceSelector();
  }

  private hideWindowSurfaceSelector(): void {
    if (this.windowSurfaceEl) this.windowSurfaceEl.style.display = 'none';
  }

  private syncWindowSurfaceSelector(): void {
    const label = document.getElementById('room-edit-window-surface-label');
    if (label) label.textContent = SURFACE_LABEL[this.windowSurface];
  }

  /**
   * Cycle the active window surface by `delta` (wraps). Re-orients the ghost and
   * re-poses it at the last pointer position (so the preview jumps to the new
   * surface immediately, no mousemove needed).
   */
  private cycleWindowSurface(delta: number): void {
    const i = SURFACES.indexOf(this.windowSurface);
    this.windowSurface = SURFACES[(i + delta + SURFACES.length) % SURFACES.length];
    this.windowSizeOverride = null; // each surface starts at its auto-fit size
    this.syncWindowSurfaceSelector();
    this.resizeWindowGhost(); // roof panels auto-fit → the ghost grows/shrinks
    this.orientWindowGhost();
    if (this.lastPointer.has) {
      this.updateWindowGhostFromPointer(this.lastPointer.x, this.lastPointer.y);
    }
  }

  // ── 🖼 WALLPAPER button + wall-covering sub-mode (#80 S6) ────────────────────

  /**
   * 🖼️ #80 S6: the persistent 🖼 WALLPAPER button (under ＋ WINDOW). Toggles the
   * wall-covering sub-mode; while armed its border/colour flip to green and the
   * label reads ✕ CANCEL WALLPAPER. Octagon-only + interior-scope.
   */
  private showWallpaperButton(): void {
    if (!this.wallpaperBtnEl) {
      this.wallpaperBtnEl = document.createElement('button');
      this.wallpaperBtnEl.id = 'room-edit-wallpaper-btn';
      this.wallpaperBtnEl.type = 'button';
      this.wallpaperBtnEl.title = 'Re-skin a wall or the floor — pick a surface + covering';
      this.wallpaperBtnEl.style.cssText = `
        position: fixed;
        top: 128px;
        left: 50%;
        transform: translateX(-50%);
        padding: 6px 18px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(201, 163, 255, 0.7);
        border-radius: 8px;
        color: #c9a3ff;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4700;
        cursor: pointer;
      `;
      this.wallpaperBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        this.setWallpaperMode(!this.wallpaperMode);
      });
      document.body.appendChild(this.wallpaperBtnEl);
    }
    this.wallpaperBtnEl.style.display = 'block';
    this.syncWallpaperButton();
    this.showCupolaButton(); // 🔭 shares the 🖼 row (and its show/hide)
  }

  private hideWallpaperButton(): void {
    if (this.wallpaperBtnEl) this.wallpaperBtnEl.style.display = 'none';
    this.hideCupolaButton();
  }

  // ── 🔭 CUPOLA button — make an end wall an observation cupola (cupola.ts) ──

  private cupolaBtnEl: HTMLButtonElement | null = null;

  /** The 🔭 CUPOLA button, beside 🖼 WALLPAPER. Each click steps the room's
   *  cupola through OFF → first end wall → second end wall → OFF, skipping a
   *  wall validateCupolaWall refuses (and saying why). Applies live. */
  private showCupolaButton(): void {
    if (!this.cupolaBtnEl) {
      const btn = document.createElement('button');
      btn.id = 'room-edit-cupola-btn';
      btn.type = 'button';
      btn.title = 'Make an end wall an eight-sided glass cupola (no doors on it)';
      btn.style.cssText = `
        position: fixed;
        top: 128px;
        left: calc(50% + 92px);
        padding: 6px 14px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(155, 212, 232, 0.7);
        border-radius: 8px;
        color: #9bd4e8;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 1px;
        white-space: nowrap;
        z-index: 4700;
        cursor: pointer;
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLButtonElement).blur();
        this.cycleCupola();
      });
      document.body.appendChild(btn);
      this.cupolaBtnEl = btn;
    }
    this.cupolaBtnEl.style.display = 'block';
    this.syncCupolaButton();
  }

  private hideCupolaButton(): void {
    if (this.cupolaBtnEl) this.cupolaBtnEl.style.display = 'none';
  }

  /** 🔭 A floorPlan change (a peer set or cleared the cupola, or a resize)
   *  relabels the open 🔭 button. */
  public onFloorPlanChanged(): void {
    this.syncCupolaButton();
  }

  /** Label the button with the room's current cupola wall (or OFF). */
  private syncCupolaButton(): void {
    if (!this.cupolaBtnEl) return;
    const { halfX, halfZ } = roomHalfExtents();
    const active = new Set(roomCupolas().map((plan) => plan.wall));
    const walls = cupolaEndWalls(halfX, halfZ).filter((wall) => active.has(wall));
    this.cupolaBtnEl.textContent = walls.length ? `🔭 CUPOLA ${cupolaWallsLabel(walls)}` : '🔭 CUPOLA OFF';
  }

  /** Step to the next cupola setting that validates (OFF always does). */
  private cycleCupola(): void {
    // 🔒 The 🔭 button is only shown inside an edit session, so this was
    // gated at the moment the session started — but the button then stays on
    // screen, and a share revoked while it is up would let every later click
    // keep writing. Re-ask here, before the first write, which is the rule
    // every other room-doc write in this class already follows. The helper
    // also ends the session rather than refusing one click at a time, so the
    // button goes away instead of sitting there failing.
    if (!this.mayWriteRoomDoc()) return;
    const { halfX, halfZ } = roomHalfExtents();
    const ends = cupolaEndWalls(halfX, halfZ);
    const order = cupolaWallSelections(ends);
    const current = roomCupolas().map((plan) => plan.wall);
    const key = (walls: CupolaWall[]) => [...walls].sort().join('/');
    const start = order.findIndex((walls) => key(walls) === key(current));
    const refused: string[] = [];
    for (let step = 1; step <= order.length; step++) {
      const next = order[(start + step + order.length) % order.length];
      if (!next.length) {
        if (readCupolaWalls().length) writeCupolaWalls([]);
        showHint(refused.length ? `No cupola — ${refused.join('; ')}.` : 'Cupola removed — a plain end wall again.', 3600);
        break;
      }
      const verdicts = next.map(validateCupolaWall);
      const refusal = verdicts.find((verdict) => !verdict.ok);
      if (refusal && !refusal.ok) {
        refused.push(refusal.reason);
        continue;
      }
      writeCupolaWalls(next);
      showHint(next.length === 1
        ? `The ${next[0]} wall is a cupola now — no doors can go on it.`
        : `Both end walls (${cupolaWallsLabel(next)}) are cupolas now — no doors can go on them.`, 3000);
      break;
    }
    this.syncCupolaButton();
  }

  /** Reflect the armed/idle wallpaper state onto the 🖼 WALLPAPER button. */
  private syncWallpaperButton(): void {
    const btn = this.wallpaperBtnEl;
    if (!btn) return;
    if (this.wallpaperMode) {
      btn.textContent = '✕ CANCEL WALLPAPER';
      btn.style.color = '#35d06a';
      btn.style.borderColor = 'rgba(53, 208, 106, 0.85)';
    } else {
      btn.textContent = '🖼 WALLPAPER';
      btn.style.color = '#c9a3ff';
      btn.style.borderColor = 'rgba(201, 163, 255, 0.7)';
    }
  }

  /**
   * 🖼️ #80 S6: arm / disarm the wallpaper sub-mode. Arming disarms add-door /
   * add-window (all exclusive), clears any selection and shows the surface +
   * covering panel; a covering applies LIVE (writeWallpaper → the hull rebuilds
   * via world.reconcileWallpaper). Disarming just hides the panel.
   */
  private setWallpaperMode(on: boolean): void {
    if (this.wallpaperMode === on) {
      this.syncWallpaperButton();
      return;
    }
    this.wallpaperMode = on;
    if (on) {
      this.setAddDoorMode(false);
      this.setAddWindowMode(false);
      this.setSelected(null);
      this.setHovered(null);
      this.showWallpaperPanel();
      showHint('WALLPAPER — ◀ ▶ pick a surface + covering · applies live · 🖼/✕ to cancel', 4200);
    } else {
      this.hideWallpaperPanel();
    }
    this.syncWallpaperButton();
  }

  /** The floating two-row panel (Surface / Covering) shown while armed. */
  private wallpaperPanelEl: HTMLDivElement | null = null;

  private showWallpaperPanel(): void {
    if (!this.wallpaperPanelEl) {
      const panel = document.createElement('div');
      panel.id = 'room-edit-wallpaper-panel';
      panel.style.cssText = `
        position: fixed;
        top: 164px;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 6px 8px;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(201, 163, 255, 0.6);
        border-radius: 8px;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.5px;
        color: #c9a3ff;
        z-index: 4700;
        white-space: nowrap;
      `;
      const mkRow = (
        tag: string,
        labelId: string,
        onArrow: (delta: number) => void,
      ): HTMLDivElement => {
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; align-items: center; gap: 8px;';
        const mkArrow = (txt: string, delta: number): HTMLButtonElement => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = txt;
          b.style.cssText = `
            background: rgba(201, 163, 255, 0.14);
            border: 1px solid rgba(201, 163, 255, 0.5);
            border-radius: 5px;
            color: #c9a3ff;
            font: inherit;
            padding: 2px 8px;
            cursor: pointer;
          `;
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLButtonElement).blur();
            onArrow(delta);
          });
          return b;
        };
        const tagEl = document.createElement('span');
        tagEl.textContent = tag;
        tagEl.style.cssText = 'min-width: 62px; opacity: 0.75;';
        const label = document.createElement('span');
        label.id = labelId;
        label.style.cssText = 'min-width: 120px; text-align: center;';
        row.appendChild(tagEl);
        row.appendChild(mkArrow('◀', -1));
        row.appendChild(label);
        row.appendChild(mkArrow('▶', 1));
        return row;
      };
      panel.appendChild(
        mkRow('Surface', 'room-edit-wp-surface', (d) => this.cycleWallpaperSurface(d)),
      );
      panel.appendChild(
        mkRow('Covering', 'room-edit-wp-preset', (d) => this.cycleWallpaperPreset(d)),
      );
      document.body.appendChild(panel);
      this.wallpaperPanelEl = panel;
    }
    this.wallpaperPanelEl.style.display = 'flex';
    this.syncWallpaperPanel();
  }

  private hideWallpaperPanel(): void {
    if (this.wallpaperPanelEl) this.wallpaperPanelEl.style.display = 'none';
  }

  /** The covering currently painted on the active surface (`plain` if none). */
  private currentWallpaperPreset(): WallpaperPresetId {
    return readAllWallpaper().get(this.wallpaperSurface) ?? 'plain';
  }

  private syncWallpaperPanel(): void {
    const surfLabel = document.getElementById('room-edit-wp-surface');
    if (surfLabel) surfLabel.textContent = WALLPAPER_SURFACE_LABEL[this.wallpaperSurface];
    const presetLabel = document.getElementById('room-edit-wp-preset');
    if (presetLabel) presetLabel.textContent = WALLPAPER_LABELS[this.currentWallpaperPreset()];
  }

  /** Cycle which surface we're re-skinning (wraps); reloads its covering label. */
  private cycleWallpaperSurface(delta: number): void {
    // A cupola end is glass and takes no covering, so the row steps past it.
    const glass = roomCupolas().map((plan) => plan.cap);
    this.wallpaperSurface = stepWallpaperSurface(this.wallpaperSurface, delta, glass);
    this.syncWallpaperPanel();
  }

  /** Cycle the active surface's covering (wraps) and APPLY it live to the hull. */
  private cycleWallpaperPreset(delta: number): void {
    // 🔒 writeWallpaper below. Unlike the other sub-modes this one writes on
    // every ◀ ▶ press — the covering applies live — so the panel can sit open
    // across a permission change and keep writing. Gated before the cycle so a
    // refusal leaves the stored covering alone; mayWriteRoomDoc's exit() then
    // closes the panel, which is why nothing below needs to re-sync it.
    if (!this.mayWriteRoomDoc()) return;
    const cur = this.currentWallpaperPreset();
    const i = WALLPAPER_PRESETS.indexOf(cur);
    const next = WALLPAPER_PRESETS[(i + delta + WALLPAPER_PRESETS.length) % WALLPAPER_PRESETS.length];
    writeWallpaper(this.wallpaperSurface, next); // → world.reconcileWallpaper rebuilds
    this.syncWallpaperPanel();
  }

  /** Reproject the label (above) + REMOVE button (below) every frame. */
  private updateLabelPosition(): void {
    if (!this.labelEl || !this.selectedId || this.labelEl.style.display === 'none') return;
    const group = this.groupForId(this.selectedId);
    const camera = window.gameRenderer?.camera;
    if (!group || !camera) return;
    this.labelAnchor.set(group.position.x, this.selectedTopY + 0.12, group.position.z);
    this.labelAnchor.project(camera);
    const left = `${((this.labelAnchor.x + 1) / 2) * window.innerWidth}px`;
    const top = `${((1 - this.labelAnchor.y) / 2) * window.innerHeight}px`;
    this.labelEl.style.left = left;
    this.labelEl.style.top = top;
    if (this.removeBtnEl && this.removeBtnEl.style.display !== 'none') {
      this.removeBtnEl.style.left = left;
      this.removeBtnEl.style.top = top;
    }
  }

  private setCanvasCursor(cursor: string): void {
    const canvas = window.gameRenderer?.renderer?.domElement;
    if (canvas) canvas.style.cursor = cursor;
  }
}

/** Module singleton (mirrors deviceFocus). */
export const roomEdit = new RoomEditController();

/** Click-routing guard for main.ts onCanvasClick. */
export function isEditModeActive(): boolean {
  return roomEdit.isEditModeActive();
}

// Permanent debug handle (kept deliberately — used for runtime verification
// of the edit-mode shell from the console; mirrors __deviceFocus).
(window as unknown as { __roomEdit: RoomEditController }).__roomEdit = roomEdit;
