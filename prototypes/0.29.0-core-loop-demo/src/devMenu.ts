/**
 * DEV MENU — TEMPORARY development panel (DEV1, owner request, demo phase).
 *
 * "add a temporary Development menu where players can add items to their
 *  inventory or the world for free at any time. new modules and vestibules
 *  and everything. … eventually this will be phased out. but for now we will
 *  need it for testing." — owner
 *
 * WILL BE REMOVED once the demo phase ends. Removal = delete this file, the
 * `#dev-menu-btn` line in index.html and the initDevMenu() call in main.ts —
 * nothing else in the codebase knows this module exists. To keep that true,
 * runtime furniture spawning REPLICATES World.registerFurnitureGroup's per-item
 * registration path here (the drive-handle list itself is shared through
 * registerFurnitureHandles in furnitureHandles.ts; World's private handle
 * collections are reached through a typed cast — the deliberate trade: a
 * temporary module bends, the permanent World API stays clean).
 *
 * Sections (scrollable):
 *  - ITEMS     : [+] per ITEM_DEFS entry → first free slot of the right tray
 *                in the room's storage trunk (local stowage, same store the
 *                trunk UI renders from).
 *  - OUTFITS   : [EQUIP] per OUTFITS entry → main.ts __setOutfit path.
 *  - FURNITURE : [+] per movable kind → spawns a NEW FurnitureItem at the
 *                nearest valid snapped spot to the player (validatePlacement
 *                search, outward), runs the full registration + rebake
 *                pipeline (obstacles → grid → seats → devices → replan), so
 *                the piece collides, paths, sits, focuses and edit-moves
 *                like built-in furniture — and syncs to the room (E4).
 *  - INVENTORY : pieces removed in edit mode (#53 — roomInventory.ts store),
 *                each with a PLACE button that re-spawns through the same
 *                machinery as FURNITURE and pops the inventory entry.
 *  - MODULES   : provision a module seed IF a transit build exposes
 *                window.__ssfProvisionModule (T1 of #30 — not on every
 *                branch); resilient either way.
 *  - BUILDING  : building materials for this room, construction robots (a
 *                charging dock whose robot builds modules), and a way to
 *                finish the building step under way (moduleBuildDoc.ts).
 *  - MINING    : mining robots for the ship, and an hour going by for them; ice
 *                for the player's pack, and full tanks
 *                (robotDigDoc.ts).
 *  - VESTIBULE : toggle the PR-A adapter vestibule preview outside the east
 *                door (cosmetic — same as the ?vestibule=east flag).
 *
 * Guard rails: NOT behind a URL flag (owner wants it always available in the
 * demo) but loudly temporary-labeled. Esc closes it (deferring to the phone /
 * device-focus / edit-mode Esc owners); backquote (`) toggles; it never
 * captures WASD (no key handlers beyond those two, buttons blur after click)
 * and opening it does not pause the game. z-index sits BELOW the phone.
 */

import * as THREE from 'three';
import {
  FURNITURE, FURNITURE_DEFS, buildItemGroup, snapItemPos, snapInteriorWall,
  footprintAabb, itemAabb, itemOccupancyBox,
} from './furniture';
import type { Box, FurnitureItem, FurnitureKind, Rot } from './furniture';
import { PLAYER_R } from './player';
// 🛰️ Hull space (exterior anchors + stacking) — moved out of furniture.ts.
import { findFreeExteriorSpot } from './hull';
import { validatePlacement, roomEdit } from './editMode';
import type { PlacementContext } from './editMode';
import { addFurniture, writeFurnitureItem } from './furnitureDoc';
// #45 board mirror: spawned game tables paint the doc's current game at once.
import { paintGameTable } from './chessSession';
import {
  ROOM_TEMPLATES, applyRoomTemplate, addRoomTemplateItems, exportCurrentRoomAsTemplate,
  findTemplate,
} from './roomTemplates';
import { readShipRoute, refuelShipRoute, routeRulesFlightNow } from './shipRoute';
import { subscribeShip, writeFuelLevel } from './shipDoc';
import { tanksLockedByRoute, templateSwapLockedByRoute, TANKS_LOCK_REFUSAL, TEMPLATE_SWAP_REFUSAL } from './routeParts';
import { getDefaultRoomId } from './identity';
import { isDeviceFocusActive } from './deviceFocus';
import { OBSTACLES, rebuildObstacles } from './obstacles';
import {
  computeReachable, rebakeWalkableGrid, GRID_SIZE, worldToCol, worldToRow,
} from './pathfinding';
import { roomHalfExtents, roomPlaceBounds } from './floorPlanDoc';
import { SEATS, rebuildSeats } from './seats';
import { rebuildStands } from './stands';
import { DEVICES, isShipReady, rebuildDevices } from './devices';
import { registerFurnitureHandles } from './furnitureHandles';
import type { FurnitureHandleSinks } from './furnitureHandles';
// 🏒 #115: a DEV-spawned air-hockey table must register with the session layer
// (the doc-echo reconcile no-ops on this local add, so World never sees it).
import { registerAirHockeyVisual } from './airHockeySession';
// 🐊 #185: the same for a DEV-spawned insatiable-alligators table.
import { registerAlligatorsVisual } from './alligatorsSession';
import { registerArcadeVisual } from './arcadeNesSession';
import { registerNativeArcadeVisual } from './arcadeNativeSession';
import { DOORS } from './doors';
import {
  ITEM_DEFS, getItemDef, loadTrunkState, saveTrunkState,
  TOOL_SLOT_COUNT, TOTAL_SLOT_COUNT,
} from './items';
import {
  loadRoomInventory, takeFromRoomInventory, ROOM_INVENTORY_EVENT,
} from './roomInventory';
import { OUTFITS } from './outfits';
import {
  partsCount, addParts, armedPreset, setArmedPreset, moduleLedger,
  autoAcceptEnabled, setAutoAccept, northDoorUnlocked, setNorthDoorUnlocked,
  subscribeStationParts, type PresetId,
} from './stationParts';
import {
  MATERIALS, addMaterialsTo, anyMaterials, billOf, eachKind, materialList, noMaterials, stepName, type MaterialKind, type Materials,
} from './moduleBuild';
import { addMaterials, readRoomBuilds, skipBuildStep, subscribeModuleBuilds, type RoomBuilds } from './moduleBuildDoc';
import { moduleBill } from './moduleSize';
import { whereToDig } from './digSites';
import { digNow, robotsDigging, skipDigHour, subscribeRobotDig } from './robotDigDoc';
import { readPack, stowOre, subscribePack, withPack } from './orePack';
import { tanksHere } from './iceFuelHere';
import { writeRobotConfig } from './robotDoc';
import { showHint } from './hud';
import type { World } from './world';
import type { Player } from './player';
import { isFormFieldTarget } from './typingFocus';
import { MAX_BOARDS_PER_ROOM, boardKindOf, countBoards } from './boardDoc';
import { MAX_CHALKBOARDS_PER_ROOM, countChalkboards, isChalkboardKind } from './chalkDoc';

// ── Palette: dashed AMBER — deliberately unlike any shipped UI ───────────────
const DEV_AMBER = '#FFB300';
const DEV_AMBER_DIM = 'rgba(255, 179, 0, 0.55)';
const DEV_BG = 'rgba(12, 9, 2, 0.94)';
/** Below the phone (#spacephone-container z-index 5000). */
const DEV_Z = 4500;

/** Fixed room structure — everything else in FURNITURE_DEFS is spawnable. */
const NON_SPAWNABLE: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'fireplace-wall', 'bar-corner', 'wall-computer',
]);

/** 🤖 Friendly dev-menu labels for kinds whose id doesn't read obviously. The
 *  charging dock IS how you place a robot — a placed dock spawns one robot at it
 *  (world.reconcileRobots), so label it so it's findable. */
const KIND_LABELS: Partial<Record<FurnitureKind, string>> = {
  'charging-dock': '🤖 ROBOT DOCK',
  'departures-board': '🚏 DEPARTURES BOARD',
  'corkboard': '📌 CORKBOARD (WALL)',
  'notice-case': '🔒 NOTICE CASE (WALL, OWNER POSTS)',
  'chalkboard': '🖍 CHALKBOARD (WALL)',
  'computer-desk': '🖥 RETRO COMPUTER DESK',
  'ore-cutter': '🔦 ORE CUTTER (SHIP, FOR ROCKS WITH ORE)',
  'workshop': '🏭 WORKSHOP (ORE INTO BUILDING MATERIALS)',
  'electrolysis-machine': '🫧 ELECTROLYSIS MACHINE (OXYGEN, HYDROGEN TO STORE, FUEL OF ICE)',
  'air-scrubber': '🌀 AIR SCRUBBER (TAKES CARBON OUT)',
  'plant-rack': '🌱 PLANT RACK (AIR FOR 1 MORE)',
  'fuel-cell': '🔋 FUEL CELL (POWER OF HYDROGEN)',
  'air-hockey-table': '🏒 AIR HOCKEY TABLE',
  'alligators-table': '🐊 INSATIABLE ALLIGATORS',
  'smiley-bouquet': '😊 SMILEY BOUQUET',
  'rose-bouquet': '🌹 ROSE BOUQUET',
  'purple-bouquet': '💜 PURPLE BOUQUET',
  'lavender-bouquet': '🪻 LAVENDER BOUQUET',
  'birthday-balloons': '🎈 BIRTHDAY BALLOONS',
  'birthday-balloons-wall': '🎈 BALLOONS (WALL-HUNG)',
  'coin-pusher': '🪙 COIN PUSHER',
  'smart-tv': '📺 SMART TV (WALL)',
  'tv-stand': '📺 TV ON A STAND',
  'arcade-cabinet': '🕹 ARCADE CABINET',
  'arcade-cabinet-2p': '🕹 ARCADE CABINET · 2 PLAYER',
  'arcade-cabinet-wide': '🕹🕹 DOUBLE-WIDE ARCADE (4 PLAYERS)',
  'faucet-dish': '🥣 FAUCET DISH (chia)',
  'cake-table': '🎂 CAKE TABLE',
  'gift-box': '🎁 GIFT BOX',
  'birthday-banner': '🎊 BIRTHDAY BANNER',
  'party-speaker': '🔊 PARTY SPEAKER',
  'dance-floor': '💃 DANCE FLOOR',
  'party-standing-table': '🍸 STANDING TABLE',
  'palm-tree': '🌴 PALM TREE',
  'parasol': '⛱️ PARASOL',
  'sun-lounger': '🛋️ SUN LOUNGER',
  'surfboard': '🏄 SURFBOARD',
  'beach-towel': '🏖️ BEACH TOWEL',
  'beach-ball': '🏐 BEACH BALL',
  'beach-crate': '📦 CRATE',
  'cooler': '🧊 COOLER',
  'tiki-torch': '🔥 TIKI TORCH',
  'tiki-bar-counter': '🍹 TIKI BAR COUNTER',
  'tiki-back-bar': '🍾 BACK BAR',
  'tiki-bar-stool': '🪑 BAR STOOL',
  'pergola-post': '🏛 PERGOLA POST',
  'pergola-roof': '✨ PERGOLA ROOF (LANTERNS)',
  'beach-river': '🌊 BEACH RIVER',
  'plank-bridge': '🌉 PLANK BRIDGE',
  'beach-sea': '🌊 BEACH SEA (corner)',
  'infinity-pool': '🏊 INFINITY POOL (front edge)',
  'tiki-parasol': '🏝️ TIKI PARASOL',
  'beach-raft': '🛶 RAFT',
  'jungle-plant': '🌿 JUNGLE PLANT',
  'climbing-rose': '🌹 CLIMBING ROSE (wall)',
};

type GetWorld = () => World | null;

/**
 * The private World collections registerFurnitureGroup feeds per item —
 * runtime spawning must feed the SAME ones so zoom-hide and light fades pick
 * the new piece up. (Deliberate private reach-through — see module header.)
 * The drive-handle sinks (wall-screen ticks, holo spins, trunk lids, table
 * tops, vats, slot visuals) are deliberately NOT mirrored field-by-field any
 * more — that mirror drifted (#117). World's private furnitureHandleSinks()
 * hands them out as one object and the shared list in furnitureHandles.ts
 * files into it, so a new handle kind cannot land in one path only; the
 * only name this cast must keep in sync for them is the method's.
 */
interface WorldInternals {
  platformGroup: THREE.Group;
  furnitureMeshes: THREE.Mesh[];
  furnitureLights: Array<{ light: THREE.PointLight; targetIntensity: number }>;
  furnitureHandleSinks(): FurnitureHandleSinks;
}

let getWorld: GetWorld = () => null;
let panel: HTMLDivElement | null = null;
let spawnCounter = 0;

// Vestibule preview state (mirrors main.ts's ?vestibule flag wiring).
let vestibule: THREE.Group | null = null;
let vestibuleZoomTimer: number | null = null;

// ── Small helpers ─────────────────────────────────────────────────────────────

function activeRoomId(): string {
  const id = (window as unknown as { __ssfRoomId?: string }).__ssfRoomId;
  return typeof id === 'string' && id.length > 0 ? id : getDefaultRoomId();
}

/** Same seated-player fallback as editMode.localFloodOrigin. */
function floodOrigin(player: Player): { x: number; z: number } {
  const seatedId = player.getSeatedSeatId();
  if (seatedId) {
    const seat = SEATS.find((s) => s.id === seatedId);
    if (seat) return { x: seat.front.x, z: seat.front.z };
  }
  const pos = player.getPosition();
  return { x: pos.x, z: pos.z };
}

/**
 * Front points currently reachable from the origin that a spawn must keep
 * reachable (same set editMode.collectRequiredReachable guards for moves:
 * seat fronts, enabled door fronts, device fronts).
 */
function collectRequiredReachable(
  origin: { x: number; z: number },
): Array<{ x: number; z: number }> {
  const reachable = computeReachable(OBSTACLES, origin.x, origin.z);
  const isReachable = (p: { x: number; z: number }): boolean => {
    const row = worldToRow(p.z);
    const col = worldToCol(p.x);
    return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && reachable[row][col];
  };
  const pts: Array<{ x: number; z: number }> = [];
  for (const seat of SEATS) {
    if (isReachable(seat.front)) pts.push({ x: seat.front.x, z: seat.front.z });
  }
  for (const door of DOORS) {
    if (door.enabled && isReachable(door.front)) pts.push({ x: door.front.x, z: door.front.z });
  }
  for (const device of DEVICES) {
    if (isReachable(device.front)) pts.push({ x: device.front.x, z: device.front.z });
  }
  return pts;
}

// ── ITEMS: add to the room trunk's local stowage ─────────────────────────────

function addItemToTrunk(itemDefId: string): void {
  const def = getItemDef(itemDefId);
  if (!def) return;
  const trunk = FURNITURE.find((i) => i.kind === 'storage-trunk');
  if (!trunk) {
    showHint('DEV: no storage trunk in this room.');
    return;
  }
  const roomId = activeRoomId();
  const state = loadTrunkState(roomId, trunk.id);
  const [start, end] = def.kind === 'tool'
    ? [0, TOOL_SLOT_COUNT]
    : [TOOL_SLOT_COUNT, TOTAL_SLOT_COUNT];
  let slot = -1;
  for (let i = start; i < end; i++) {
    if (state.slots[i] === null) { slot = i; break; }
  }
  if (slot === -1) {
    showHint(`DEV: ${def.kind === 'tool' ? 'TOOLS' : 'WARDROBE'} tray is full — trunk can't take ${def.name}.`);
    return;
  }
  state.slots[slot] = def.id;
  saveTrunkState(roomId, trunk.id, state);
  showHint(`DEV: +${def.icon} ${def.name} → storage trunk (slot ${slot + 1}).`);
}

// ── OUTFITS: equip through main.ts's boot path ───────────────────────────────

function equipOutfit(outfitId: string): void {
  const setOutfit = (window as unknown as { __setOutfit?: (id: string) => boolean }).__setOutfit;
  if (typeof setOutfit !== 'function') {
    showHint('DEV: outfit path not ready yet.');
    return;
  }
  const outfit = OUTFITS.find((o) => o.id === outfitId);
  showHint(setOutfit(outfitId)
    ? `DEV: equipped ${outfit?.name ?? outfitId}.`
    : `DEV: could not equip '${outfitId}'.`);
}

/** ⛽ Refuse, with a hint, a spawn or template that would change the ship's
 *  tanks while its route's timetable flies it (routeParts.tanksLockedByRoute;
 *  edit mode's REMOVE asks the same). */
function tanksLocked(after: readonly FurnitureItem[], what: string): boolean {
  let rules = false;
  try {
    rules = routeRulesFlightNow();
  } catch {
    rules = false;
  }
  if (!tanksLockedByRoute(FURNITURE, after, rules)) return false;
  showHint(`DEV: CAN'T ${what} — ${TANKS_LOCK_REFUSAL}.`, 3200);
  return true;
}

/** 🏗️ Refuse, with a hint, PLACE while the ship's route runs, a paused one
 *  included: a template replaces every piece in the room, the route's helm,
 *  engine, tanks and robot captain with them (routeParts.templateSwapLockedByRoute). */
function templateSwapLocked(): boolean {
  let route: ReturnType<typeof readShipRoute> = null;
  try {
    route = readShipRoute();
  } catch {
    route = null;
  }
  if (!templateSwapLockedByRoute(route)) return false;
  showHint(`DEV: CAN'T PLACE A TEMPLATE — ${TEMPLATE_SWAP_REFUSAL}.`, 3200);
  return true;
}

// ── FURNITURE: spawn a new registry item at the nearest valid snapped spot ───

function uniqueSpawnId(kind: FurnitureKind, prefix = 'dev'): string {
  let id: string;
  do {
    spawnCounter += 1;
    id = `${prefix}-${kind}-${spawnCounter}`;
  } while (FURNITURE.some((i) => i.id === id));
  return id;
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

/** A charging dock has no footprint, so the drop gate lets one stand in a sofa,
 *  in another dock or where a player is. The spawner keeps its pad clear of all
 *  three: a crew of robots gets a dock each to be seen on. */
function padTaken(item: FurnitureItem, at: { x: number; z: number }, players: PlacementContext['playerPositions']): boolean {
  if (item.kind !== 'charging-dock') return false;
  const over = (x0: number, x1: number, z0: number, z1: number) =>
    at.x - PAD_HALF < x1 && at.x + PAD_HALF > x0 && at.z - PAD_HALF < z1 && at.z + PAD_HALF > z0;
  const near = ({ x, z }: { x: number; z: number }, r: number) => over(x - r, x + r, z - r, z + r);
  return players.some((p) => near(p, PLAYER_R)) || FURNITURE.some((other) => {
    if (other.kind === 'charging-dock') return near(other.pos, PAD_HALF);
    const box = itemAabb(other);
    return !!box && over(box.x0, box.x1, box.z0, box.z1);
  });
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
function findSpawnSpot(world: World, item: FurnitureItem): { x: number; z: number; rot?: Rot } | null {
  const player = world.getPlayer();
  const p = player.getPosition();
  const ctx: PlacementContext = {
    playerPositions: [{ x: p.x, z: p.z }, ...world.getRemotePlayerPositions()],
    floodFrom: floodOrigin(player),
    requiredReachable: collectRequiredReachable(floodOrigin(player)),
  };
  // Dedupe raw probe points onto the snap lattice, then try nearest-first.
  // Probe range spans the whole room from any in-bounds player pos (≈2·half);
  // the spawn bound is 0.5 m inside each wall — a deliberately LOOSER
  // pre-filter than validatePlacement's placement box, which then rejects the
  // extra candidates. 🧱 #66 R1 — default 2×2 room ⇒ ±5.5.
  const { halfX, halfZ } = roomHalfExtents();
  const probeX = Math.ceil(2 * halfX), probeZ = Math.ceil(2 * halfZ);
  const bX = halfX - 0.5, bZ = halfZ - 0.5;
  const seen = new Set<string>();
  const candidates: Array<{ x: number; z: number; rot?: Rot; d: number }> = [];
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
  for (const margin of [1.0, 0.5, 0]) {
    for (const c of candidates) {
      const probe = c.rot === undefined ? item : { ...item, rot: c.rot };
      if (!clearanceOk(probe, { x: c.x, z: c.z }, margin) || padTaken(probe, c, ctx.playerPositions)) continue;
      if (validatePlacement(probe, { x: c.x, z: c.z }, probe.rot, ctx).ok) {
        return c.rot === undefined ? { x: c.x, z: c.z } : { x: c.x, z: c.z, rot: c.rot };
      }
    }
  }
  return null;
}

/**
 * Replicate World.registerFurnitureGroup's per-item registration for a
 * runtime spawn, then snap the fade-in to "done": we are post-morph, so
 * materials go straight to their design opacity (userData.baseOpacity ?? 1)
 * and point lights to their fade target.
 */
function registerSpawnedGroup(world: World, item: FurnitureItem): void {
  const w = world as unknown as WorldInternals;
  const group = buildItemGroup(item);
  w.platformGroup.add(group);
  world.furnitureGroups.set(item.id, group);
  // 🗂️ Same handle list as World.registerFurnitureGroup (furnitureHandles.ts);
  // taken fresh per spawn — see World.furnitureHandleSinks on caching.
  const sinks = w.furnitureHandleSinks();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      w.furnitureMeshes.push(obj);
      registerFurnitureHandles(sinks, item.id, obj);
      // Mirror World.registerFurnitureGroup (#45): paint the CURRENT doc
      // state so a spawned table shows any game already stored under this
      // id — the world's games listener only fires on the NEXT map change.
      // Read back the FILED handle, not obj.userData — see the note at the
      // World call site on why this side must not keep its own key list.
      const spawnedTop = sinks.gameTableTops.get(item.id);
      if (spawnedTop) paintGameTable(spawnedTop, item.id);
      // 🏒 #115 — mirrors World.registerFurnitureGroup's hand-off.
      const hockey = sinks.airHockeyVisuals.get(item.id);
      if (hockey) registerAirHockeyVisual(item.id, hockey, { x: item.pos.x, z: item.pos.z, rot: item.rot });
      const gators = sinks.alligatorsVisuals.get(item.id);
      if (gators) registerAlligatorsVisual(item.id, gators, { x: item.pos.x, z: item.pos.z, rot: item.rot });
      const arcade = sinks.arcadeCabinetVisuals.get(item.id);
      if (arcade) {
        registerArcadeVisual(item.id, arcade, { x: item.pos.x, z: item.pos.z });
        registerNativeArcadeVisual(item.id, arcade, { x: item.pos.x, z: item.pos.z });
      }
      const mat = obj.material as THREE.Material & { opacity: number };
      if ('opacity' in mat) {
        mat.opacity = (mat.userData.baseOpacity as number | undefined) ?? 1;
      }
      // 📸 same as World's reveal: alpha-tested cutouts render opaque —
      // alphaTest handles the keying without the transparent pass.
      if (mat.alphaTest > 0) mat.transparent = false;
    } else if (obj instanceof THREE.PointLight) {
      const targetIntensity = (obj.userData.targetIntensity as number) ?? 0;
      w.furnitureLights.push({ light: obj, targetIntensity });
      obj.intensity = targetIntensity;
    }
  });
}

/**
 * Registry push + world registration + the exact E3 commit pipeline (order
 * matters: seats AND devices bake world-space fronts/poses off the fresh
 * walkable grid), then replan — shared by the free-spawn (FURNITURE section)
 * and inventory re-place (#53 INVENTORY section) paths.
 */
/** Commit a BATCH the way commitSpawn commits one: every item pushed and
 *  built, then the obstacle / grid / seat / device rebuild ONCE and one doc
 *  transaction — ROSE WALLS hangs dozens at a time, and a full pipeline per
 *  rose stalled the frame and burst the network (Copilot review, PR #169). */
function commitSpawnMany(world: World, items: FurnitureItem[]): void {
  if (items.length === 0) return;
  for (const item of items) {
    FURNITURE.push(item);
    registerSpawnedGroup(world, item);
  }
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  rebuildStands(); // 🎰 a table's stands, the croupier's post among them
  rebuildDevices();
  world.getPlayer().onObstaclesChanged();
  world.refreshOutdoorFloor();
  if (items.some((i) => i.kind === 'charging-dock')) world.refreshRobots();
  addFurniture(items); // ids are already unique (uniqueSpawnId), so none are renamed
  if (roomEdit.isEditModeActive()) {
    roomEdit.forceExit();
    roomEdit.enter(world);
  }
}

function commitSpawn(world: World, item: FurnitureItem): void {
  FURNITURE.push(item);
  registerSpawnedGroup(world, item);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  // 🎰 …and its stands: the doc echo's reconcile no-ops on this local add, so
  // without this a spawned craps / roulette table has no croupier post and no
  // robot ever walks to it (until a reload rebuilt the list).
  rebuildStands();
  rebuildDevices();
  world.getPlayer().onObstaclesChanged();
  world.refreshOutdoorFloor(); // 🏊 a spawned pool hides the outdoor floor
  // 🤖 a placed charging-dock must spawn its robot NOW — the doc-echo reconcile
  // no-ops on this local add, so trigger the robot reconcile explicitly.
  if (item.kind === 'charging-dock') world.refreshRobots();
  // E4 (issue #60): publish the spawned piece so it syncs to everyone. AFTER
  // the local commit — the doc observer's reconcile then no-ops on the echo.
  writeFurnitureItem(item);
  // A live edit session indexed the raycast targets on enter — refresh it so
  // the new piece is immediately selectable/movable.
  if (roomEdit.isEditModeActive()) {
    roomEdit.forceExit();
    roomEdit.enter(world);
  }
}

/** The new piece's id, or null when it could not be placed. */
function spawnFurniture(kind: FurnitureKind): string | null {
  const world = getWorld();
  if (!world || !world.getClickPlane() || !world.isPlayerActive()) {
    showHint('DEV: enter the room first.');
    return null;
  }
  const item: FurnitureItem = {
    id: uniqueSpawnId(kind),
    kind,
    pos: { x: 0, z: 0 },
    rot: 0,
    movable: true,
  };
  if (tanksLocked([...FURNITURE, item], `SPAWN ${kind}`)) return null;
  // 📌 A room holds at most MAX_BOARDS_PER_ROOM corkboards and notice cases.
  if (boardKindOf(kind) && countBoards(FURNITURE) >= MAX_BOARDS_PER_ROOM) {
    showHint(`DEV: a room holds at most ${MAX_BOARDS_PER_ROOM} boards (corkboards and notice cases).`);
    return null;
  }
  // 🖍 …and at most MAX_CHALKBOARDS_PER_ROOM chalkboards.
  if (isChalkboardKind(kind) && countChalkboards(FURNITURE) >= MAX_CHALKBOARDS_PER_ROOM) {
    showHint(`DEV: a room holds at most ${MAX_CHALKBOARDS_PER_ROOM} chalkboards.`);
    return null;
  }
  // 🚀 Exterior-wall fittings mount on the hull, not the floor: hull.ts
  // searches the walls' outer lattices AND stackable faces (🛰️ a DEV-spawned
  // engine lands on the nearest free wall spot or tank stack automatically).
  const spot: { x: number; z: number; rot?: Rot; mountParent?: string } | null =
    FURNITURE_DEFS[kind].mount === 'exterior-wall'
      ? findFreeExteriorSpot(kind, item, world.getPlayer().getPosition())
      : findSpawnSpot(world, item); // 📺 interior wall kinds (the TV) hang on the wall it finds
  if (!spot) {
    showHint(`DEV: CAN'T SPAWN ${kind} — no valid spot (room is full).`);
    return null;
  }
  item.pos = { x: spot.x, z: spot.z };
  if (spot.rot !== undefined) item.rot = spot.rot;
  if (spot.mountParent !== undefined) item.mountParent = spot.mountParent;
  commitSpawn(world, item);
  showHint(`DEV: spawned ${item.id} at (${item.pos.x}, ${item.pos.z}) — synced to the room (E4).`);
  return item.id;
}

// ── BUILDING: materials and robots for new modules ───────────────────────────

/** How many of one material a press puts in the room. */
const MATERIAL_BUNDLE = 8;

/** What the jobs under way here are still short of together, or null. */
function stillShort({ builds, stock }: Pick<RoomBuilds, 'builds' | 'stock'>): Materials | null {
  const bill = builds.reduce((t, b) => addMaterialsTo(t, billOf(b.record.steps)), noMaterials());
  const short = eachKind((k) => Math.max(0, bill[k] - stock[k]));
  return anyMaterials(short) ? short : null;
}

/** Building materials for this room: a bundle of one kind, or without one all
 *  that the jobs here still need, else what a standard module takes. */
function addBuildingMaterials(kind?: MaterialKind): void {
  if (!getWorld()?.isPlayerActive()) {
    showHint('DEV: enter the room first.');
    return;
  }
  const more = kind ? { ...noMaterials(), [kind]: MATERIAL_BUNDLE } : stillShort(readRoomBuilds()) ?? moduleBill();
  addMaterials(more);
  showHint(`DEV: 🏗️ ${materialList(more)} put in this room.`);
}

/** 🤖 A charging dock whose robot builds modules. */
function addConstructionRobot(): void {
  const dockId = spawnFurniture('charging-dock');
  if (!dockId) return;
  writeRobotConfig(dockId, { routine: 'build' });
  showHint('DEV: 🤖 a construction robot joined this room. It works on any module being built or taken apart from here.');
}

function finishBuildStep(): void {
  showHint(skipBuildStep()
    ? 'DEV: ⏩ step finished. What it was short of is in the room too.'
    : 'DEV: the construction robots have nothing to do in this room.');
}

/** ⛏️ A charging dock whose robot digs ore, aboard a ship. */
function addMiningRobot(): void {
  if (!isShipReady()) {
    showHint('DEV: mining robots work from a ship: board one first.');
    return;
  }
  const dockId = spawnFurniture('charging-dock');
  if (!dockId) return;
  writeRobotConfig(dockId, { routine: 'dig' });
  showHint('DEV: ⛏️ a mining robot came aboard. It digs while the ship is where there is ore.');
}

function skipHourOfDigging(): void {
  showHint(skipDigHour()
    ? 'DEV: ⏩ the mining robots dug for an hour.'
    : 'DEV: no robot is digging from here just now.');
}

/** 🧊 Units per press, as many of them as the pack has room for. */
const ICE_BUNDLE = 10;

async function addIce(): Promise<void> {
  const added = await withPack(() => {
    let n = 0;
    while (n < ICE_BUNDLE && stowOre('ice')) n++;
    return n;
  });
  showHint(added > 0 ? `DEV: 🧊 ${added} ice in your pack.` : 'DEV: your pack is full.');
}

/** ⛽ This module's tanks full, for nothing. */
function fillTanks(): void {
  const { capacity } = tanksHere();
  if (capacity === 0) {
    showHint('DEV: there is no fuel tank in this module.');
    return;
  }
  // 🚏 A ferry on its route has a level of its own, which it gets at a stop.
  if (!refuelShipRoute(capacity)) {
    if (routeRulesFlightNow()) {
      showHint('DEV: the ferry is under way. Fill it at its next stop.');
      return;
    }
    writeFuelLevel(capacity, capacity);
  }
  showHint('DEV: ⛽ the tanks are full.');
}

/**
 * DEV rescue: restore the room's wall computer — the edit-mode entry point —
 * at its canonical south-wall flush mount (roomTemplates.ts). One per room and
 * wall-mounted, so the generic floor spawner deliberately excludes it
 * (NON_SPAWNABLE). A room without one gets it by itself when somebody who may
 * edit it is there (editMode.settleRoomPanels); this is for when that didn't
 * do. (Once placed it IS movable — edit mode wall-snaps it to any wall — but
 * never removable.) A unique id is essential: versions up to v0.59.0 take the
 * DEFAULT id "wall-computer" out of the room of whoever hosts it at every
 * start.
 */
/**
 * 🌹 ROSE WALLS (owner request 2026-09-25): hang climbing roses shoulder to
 * shoulder along the room's two most open walls — one per metre, so the
 * curtains join into one. A wall's open length is what is left after its
 * doorways, windows and anything standing against it (validatePlacement
 * covers doors and windows; a hedge in front would only hide the roses, so
 * furniture within a metre of the wall blocks the slot too). Additive: slots
 * already holding a rose are skipped, so a second press fills gaps, not more.
 */
function fillRoseWalls(): void {
  const world = getWorld();
  if (!world || !world.getClickPlane() || !world.isPlayerActive()) {
    showHint('DEV: enter the room first.');
    return;
  }
  const { halfX, halfZ } = roomHalfExtents();
  const INSET = 0.03; // the flush-mount plane (furniture.ts snapInteriorWall)
  const player = world.getPlayer().getPosition();
  const ctx: PlacementContext = {
    playerPositions: [{ x: player.x, z: player.z }, ...world.getRemotePlayerPositions()],
    floodFrom: floodOrigin(world.getPlayer()),
    requiredReachable: collectRequiredReachable(floodOrigin(world.getPlayer())),
  };
  // Every wall: its rot (furniture.ts WALL_MOUNT_ROT) and the pose of a slot
  // at `along` metres from the room centre.
  const walls: Array<{ name: string; rot: Rot; half: number; pose: (along: number) => { x: number; z: number } }> = [
    { name: 'north', rot: 0, half: halfX, pose: (a) => ({ x: a, z: -halfZ + INSET }) },
    { name: 'east', rot: 3, half: halfZ, pose: (a) => ({ x: halfX - INSET, z: a }) },
    { name: 'south', rot: 2, half: halfX, pose: (a) => ({ x: a, z: halfZ - INSET }) },
    { name: 'west', rot: 1, half: halfZ, pose: (a) => ({ x: -halfX + INSET, z: a }) },
  ];
  const blockedByFurniture = (pos: { x: number; z: number }, rot: Rot): boolean => {
    // A 1 m stretch of wall and the metre of floor in front of it.
    const alongX = rot % 2 === 0;
    const band = alongX
      ? { x0: pos.x - 0.5, x1: pos.x + 0.5, z0: Math.min(pos.z, pos.z - Math.sign(pos.z) * 1.0), z1: Math.max(pos.z, pos.z - Math.sign(pos.z) * 1.0) }
      : { z0: pos.z - 0.5, z1: pos.z + 0.5, x0: Math.min(pos.x, pos.x - Math.sign(pos.x) * 1.0), x1: Math.max(pos.x, pos.x - Math.sign(pos.x) * 1.0) };
    // Floor boxes AND wall slabs: the terminal has no footprint, but a rose
    // hung over it would hide the way back into EDIT ROOM.
    return FURNITURE.some((o) => {
      if (o.kind === 'climbing-rose') return false;
      const ob = itemOccupancyBox(o);
      return !!ob && band.x0 < ob.x1 && band.x1 > ob.x0 && band.z0 < ob.z1 && band.z1 > ob.z0;
    });
  };
  const probe: FurnitureItem = { id: 'rose-walls-probe', kind: 'climbing-rose', pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const plans = walls.map((w) => {
    const slots: Array<{ x: number; z: number }> = [];
    for (let a = -w.half + 0.5; a <= w.half - 0.5 + 1e-6; a += 1.0) {
      const pos = w.pose(a);
      const taken = FURNITURE.some((o) => o.kind === 'climbing-rose' && o.rot === w.rot && Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) < 0.9);
      if (taken || blockedByFurniture(pos, w.rot)) continue;
      if (!validatePlacement(probe, pos, w.rot, ctx).ok) continue;
      slots.push(pos);
    }
    return { ...w, slots };
  });
  plans.sort((a, b) => b.slots.length - a.slots.length);
  const chosen = plans.slice(0, 2).filter((p) => p.slots.length > 0);
  const batch: FurnitureItem[] = [];
  for (const w of chosen) {
    for (const pos of w.slots) {
      batch.push({ id: uniqueSpawnId('climbing-rose'), kind: 'climbing-rose', pos, rot: w.rot, movable: true });
    }
  }
  commitSpawnMany(world, batch);
  const placed = batch.length;
  showHint(placed
    ? `DEV: 🌹 hung ${placed} climbing roses along the ${chosen.map((w) => w.name).join(' and ')} wall${chosen.length > 1 ? 's' : ''} — synced to the room (E4).`
    : 'DEV: 🌹 no open wall for roses (doorways, windows and the hedge take every slot).', 5000);
}

function spawnWallComputer(): void {
  const world = getWorld();
  if (!world || !world.getClickPlane() || !world.isPlayerActive()) {
    showHint('DEV: enter the room first.');
    return;
  }
  if (FURNITURE.some((i) => i.kind === 'wall-computer')) {
    showHint('DEV: this room already has a wall computer.');
    return;
  }
  // Flush with THIS room's south wall — rooms resize via floorPlan (#66), so
  // the canonical z=5.97 (default halfZ 6 − 0.03 m mount inset) is derived,
  // not hard-coded, and x backs off the corner in narrow rooms.
  const { halfX, halfZ } = roomHalfExtents();
  const item: FurnitureItem = {
    id: uniqueSpawnId('wall-computer'),
    kind: 'wall-computer',
    pos: { x: Math.min(1.8, Math.max(0, halfX - 1.0)), z: halfZ - 0.03 },
    rot: 2,
    movable: true, // 🖥️ wall-snapped in edit mode; never removable
  };
  commitSpawn(world, item);
  showHint('DEV: 🖥️ wall computer restored.');
}

// ── INVENTORY: re-place furniture removed to the room inventory (#53) ────────

/**
 * PLACE button on a room-inventory row: re-spawn the stored KIND through the
 * exact spawn machinery above (nearest-valid-spot search, full placement
 * gate) and pop the entry. Ordering is deliberate: the entry is only taken
 * AFTER a spot is secured (a full room keeps the piece safely in inventory),
 * and the take re-checks the row's kind so a stale panel (list changed in
 * another tab / a remove landed while open) refuses rather than popping the
 * wrong entry. A re-placed piece gets a fresh `inv-` id — ids are not stable
 * across remove/re-place until E4 persistence (a removed trunk's stowage key
 * `ssf-trunk:<roomId>:<oldId>` is therefore orphaned; a re-placed trunk
 * seeds fresh contents — the TR-sync slice owns migrating that).
 */
function placeFromInventory(index: number, kind: FurnitureKind): void {
  const world = getWorld();
  if (!world || !world.getClickPlane() || !world.isPlayerActive()) {
    showHint('DEV: enter the room first.');
    return;
  }
  const item: FurnitureItem = {
    id: uniqueSpawnId(kind, 'inv'),
    kind,
    pos: { x: 0, z: 0 },
    rot: 0,
    movable: true,
  };
  if (tanksLocked([...FURNITURE, item], `PLACE ${kind}`)) return;
  // 📌 A room holds at most MAX_BOARDS_PER_ROOM corkboards and notice cases.
  if (boardKindOf(kind) && countBoards(FURNITURE) >= MAX_BOARDS_PER_ROOM) {
    showHint(`DEV: a room holds at most ${MAX_BOARDS_PER_ROOM} boards (corkboards and notice cases).`);
    return;
  }
  // 🖍 …and at most MAX_CHALKBOARDS_PER_ROOM chalkboards.
  if (isChalkboardKind(kind) && countChalkboards(FURNITURE) >= MAX_CHALKBOARDS_PER_ROOM) {
    showHint(`DEV: a room holds at most ${MAX_CHALKBOARDS_PER_ROOM} chalkboards.`);
    return;
  }
  // 🚀 Exterior-wall fittings re-mount on the hull (same routing as spawn).
  const spot: { x: number; z: number; rot?: Rot; mountParent?: string } | null =
    FURNITURE_DEFS[kind].mount === 'exterior-wall'
      ? findFreeExteriorSpot(kind, item, world.getPlayer().getPosition())
      : findSpawnSpot(world, item);
  if (!spot) {
    showHint(`DEV: CAN'T PLACE ${kind} — no valid spot (room is full). Kept in inventory.`);
    return;
  }
  if (!takeFromRoomInventory(activeRoomId(), index, kind)) {
    refreshInventoryRows(); // stale row — resync the panel with the store
    showHint('DEV: inventory changed underneath the panel — try again.');
    return;
  }
  item.pos = { x: spot.x, z: spot.z };
  if (spot.rot !== undefined) item.rot = spot.rot;
  if (spot.mountParent !== undefined) item.mountParent = spot.mountParent;
  commitSpawn(world, item);
  showHint(`DEV: placed ${item.id} from room inventory at (${item.pos.x}, ${item.pos.z}).`);
}

// ── MODULES: provision a module seed IF a transit build exposes the handle ───

function provisionModuleAvailable(): boolean {
  return typeof (window as unknown as { __ssfProvisionModule?: unknown }).__ssfProvisionModule === 'function';
}

async function provisionModule(): Promise<void> {
  const fn = (window as unknown as { __ssfProvisionModule?: () => unknown }).__ssfProvisionModule;
  if (typeof fn !== 'function') {
    showHint('DEV: module provisioning requires a transit build (T1 of #30).');
    return;
  }
  try {
    const raw = await Promise.resolve(fn());
    const seed = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (!seed) {
      showHint('DEV: module provisioning returned no seed.');
      return;
    }
    // #52: the accept input moved into the phone — paste the seed into the
    // ACCESS app's ENTER WITH PASS field (Tab → 🚪 ACCESS → USE PASS).
    const passInput = document.getElementById('access-pass-input') as HTMLInputElement | null;
    if (passInput) passInput.value = seed;
    try {
      await navigator.clipboard.writeText(seed);
      showHint('DEV: module seed minted — copied to clipboard + the phone ACCESS app.');
    } catch {
      showHint(passInput
        ? 'DEV: module seed minted — pasted into the phone ACCESS app.'
        : 'DEV: module seed minted (clipboard unavailable).');
    }
  } catch (e) {
    console.warn('[devMenu] module provisioning failed:', e);
    showHint('DEV: module provisioning failed — see console.');
  }
}

// 🛰️ #79 P3 DEV: provision a FRESH standalone room (not docked to the current
// one) and beam into it as its OWNER — for authoring a new shared station.
function provisionStationAvailable(): boolean {
  return typeof (window as unknown as { __ssfProvisionStation?: unknown }).__ssfProvisionStation === 'function';
}

async function provisionStation(): Promise<void> {
  const fn = (window as unknown as { __ssfProvisionStation?: () => Promise<boolean> }).__ssfProvisionStation;
  if (typeof fn !== 'function') {
    showHint('DEV: new-station provisioning requires a transit build (T1 of #30).');
    return;
  }
  try {
    const ok = await fn();
    showHint(ok
      ? 'DEV: 🛰️ jumped into a fresh blank room you OWN — author it (add a clone-vat, keep one door), then Copy Invite to share it.'
      : 'DEV: new-station jump failed (busy or offline) — see console.');
  } catch (e) {
    console.warn('[devMenu] new-station provisioning failed:', e);
    showHint('DEV: new-station provisioning failed — see console.');
  }
}

// ── VESTIBULE: toggle the PR-A preview outside the east door ─────────────────

async function toggleVestibule(): Promise<void> {
  const scene = window.gameRenderer?.scene;
  if (!scene) {
    showHint('DEV: renderer not ready yet.');
    return;
  }
  if (vestibule) {
    if (vestibuleZoomTimer !== null) {
      window.clearInterval(vestibuleZoomTimer);
      vestibuleZoomTimer = null;
    }
    scene.remove(vestibule);
    // Free preview geometry/materials (the toggle can cycle many times).
    const disposed = new Set<THREE.BufferGeometry | THREE.Material>();
    vestibule.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !disposed.has(mesh.geometry)) {
        disposed.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat && !disposed.has(mat)) {
          disposed.add(mat);
          mat.dispose();
        }
      }
    });
    vestibule = null;
    refreshDynamicRows();
    showHint('DEV: vestibule preview removed.');
    return;
  }
  try {
    const adapter = await import('./adapter');
    vestibule = adapter.buildVestibule('east');
    scene.add(vestibule);
    // Honor the zoom-hide convention (same cadence as main.ts's flag preview).
    vestibuleZoomTimer = window.setInterval(() => {
      const zv = (window as unknown as { multiScaleZoom?: { getLevel?: () => number } }).multiScaleZoom;
      if (vestibule) vestibule.visible = !zv || typeof zv.getLevel !== 'function' || zv.getLevel() < 3;
    }, 250);
    refreshDynamicRows();
    showHint('DEV: vestibule preview spawned outside its door.');
  } catch (e) {
    console.warn('[devMenu] vestibule preview failed to load:', e);
    showHint('DEV: vestibule preview failed to load.');
  }
}

// ── Panel DOM ─────────────────────────────────────────────────────────────────

const ROW_STYLE = `
  display:flex; align-items:center; justify-content:space-between; gap:8px;
  padding:3px 2px; font-size:10px; letter-spacing:0.4px;
`;
const BTN_STYLE = `
  background:rgba(255,179,0,0.10); color:${DEV_AMBER};
  border:1px solid ${DEV_AMBER_DIM}; border-radius:4px;
  font-family:inherit; font-size:10px; font-weight:800; letter-spacing:1px;
  padding:3px 10px; cursor:pointer; flex-shrink:0;
`;
const SECTION_STYLE = `
  font-size:10px; font-weight:800; color:${DEV_AMBER}; letter-spacing:2px;
  border-bottom:1px dashed ${DEV_AMBER_DIM}; padding-bottom:4px;
  margin:10px 0 4px;
`;

function sectionHtml(title: string, note: string | null, rows: string[]): string {
  return `
    <div style="${SECTION_STYLE}">${title}${
      note ? ` <span style="font-weight:400; letter-spacing:0.5px; color:rgba(255,179,0,0.45); text-transform:none;">· ${note}</span>` : ''
    }</div>
    ${rows.join('')}
  `;
}

function buildPanel(): HTMLDivElement {
  const el = document.createElement('div');
  el.id = 'dev-menu-panel';
  // Opens BELOW the top-left DEV button (#223).
  el.style.cssText = `
    position: fixed;
    left: 24px;
    top: 64px;
    width: 300px;
    max-height: min(66vh, 620px);
    display: none;
    flex-direction: column;
    background: ${DEV_BG};
    border: 2px dashed ${DEV_AMBER};
    border-radius: 10px;
    color: ${DEV_AMBER};
    font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
    z-index: ${DEV_Z};
    box-shadow: 0 10px 48px rgba(0,0,0,0.85);
    box-sizing: border-box;
  `;

  const itemRows = ITEM_DEFS.map((def) => `
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${def.icon} ${def.name.toUpperCase()} <span style="color:rgba(255,179,0,0.4);">· ${def.kind}</span></span>
      <button type="button" data-dev-action="add-item" data-id="${def.id}" style="${BTN_STYLE}">+</button>
    </div>
  `);

  const outfitRows = OUTFITS.map((o) => `
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${o.name.toUpperCase()}</span>
      <button type="button" data-dev-action="equip-outfit" data-id="${o.id}" style="${BTN_STYLE}">EQUIP</button>
    </div>
  `);

  const spawnableKinds = (Object.keys(FURNITURE_DEFS) as FurnitureKind[])
    .filter((kind) => !NON_SPAWNABLE.has(kind));
  const furnitureRows = spawnableKinds.map((kind) => `
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${KIND_LABELS[kind] ?? kind.toUpperCase()}</span>
      <button type="button" data-dev-action="spawn-furniture" data-kind="${kind}" style="${BTN_STYLE}">+</button>
    </div>
  `);
  // 🖥️ Rescue row: the wall computer is fixed structure (NON_SPAWNABLE), but a
  // room that lost it needs a way back into EDIT ROOM.
  furnitureRows.unshift(`
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🌹 ROSE WALLS <span style="color:rgba(255,179,0,0.4);">· two open walls, one rose per metre</span></span>
      <button type="button" data-dev-action="rose-walls" title="Hang climbing roses shoulder to shoulder along the two most open walls" style="${BTN_STYLE}">+ ADD</button>
    </div>
  `);
  furnitureRows.unshift(`
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🖥️ WALL COMPUTER <span style="color:rgba(255,179,0,0.4);">· restore</span></span>
      <button type="button" data-dev-action="spawn-wall-computer" style="${BTN_STYLE}">+</button>
    </div>
  `);

  const moduleRow = `
    <div style="${ROW_STYLE}">
      <span id="dev-module-note" style="min-width:0;">MODULE SEED</span>
      <button type="button" id="dev-module-btn" data-dev-action="provision-module" style="${BTN_STYLE}">+ PROVISION</button>
    </div>
  `;

  // 🛰️ #79 P3: a FRESH standalone room (not docked here) you own, beamed into.
  const stationRow = `
    <div style="${ROW_STYLE}">
      <span id="dev-station-note" style="min-width:0;">🛰️ NEW STATION</span>
      <button type="button" id="dev-station-btn" data-dev-action="provision-station" style="${BTN_STYLE}">+ JUMP</button>
    </div>
  `;

  const vestibuleRow = `
    <div style="${ROW_STYLE}">
      <span>EAST-DOOR VESTIBULE (COSMETIC)</span>
      <button type="button" id="dev-vestibule-btn" data-dev-action="toggle-vestibule" style="${BTN_STYLE}">PREVIEW</button>
    </div>
  `;

  // 🧬 Re-run the clone-vat spawn ceremony (future death flow's entry point).
  const cloneRow = `
    <div style="${ROW_STYLE}">
      <span>CLONE-VAT SPAWN CEREMONY</span>
      <button type="button" data-dev-action="respawn-vat" style="${BTN_STYLE}">RESPAWN</button>
    </div>
  `;

  // 🏗️ Room templates — one-click place a whole authored room (RCT-style), or
  // EXPORT the current layout to the console to seed a new template in code.
  const templateRows = ROOM_TEMPLATES.map((t) => `
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${t.description}">${t.name.toUpperCase()}</span>
      <span style="display:flex; gap:4px; flex-shrink:0;">
        ${t.layout ? `<button type="button" data-dev-action="add-template" data-template="${t.id}" title="Add this set to the room — nothing is removed" style="${BTN_STYLE}">+ ADD</button>` : ''}
        <button type="button" data-dev-action="place-template" data-template="${t.id}" title="REPLACE every piece in the room with this template" style="${BTN_STYLE}">PLACE</button>
      </span>
    </div>
  `);
  templateRows.push(`
    <div style="${ROW_STYLE}">
      <span>SAVE THIS ROOM → CONSOLE</span>
      <button type="button" data-dev-action="export-template" style="${BTN_STYLE}">EXPORT</button>
    </div>
  `);

  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;
      padding:10px 12px 8px; border-bottom:2px dashed ${DEV_AMBER_DIM};">
      <span style="font-size:11px; font-weight:800; letter-spacing:1.5px;">⚠ DEV MENU — temporary, will be removed</span>
      <button type="button" data-dev-action="close" aria-label="Close dev menu" style="${BTN_STYLE} padding:1px 8px;">✕</button>
    </div>
    <div style="overflow-y:auto; padding:4px 12px 12px; min-height:0;">
      <div style="font-size:9px; color:rgba(255,179,0,0.45); letter-spacing:0.5px; padding-top:6px;">
        Free spawns for demo testing · toggle with the DEV button or the \` key · ESC closes
      </div>
      ${sectionHtml('ROOM TEMPLATES', 'one-click place · REPLACES the room', templateRows)}
      ${sectionHtml('ITEMS', 'into the room trunk', itemRows)}
      ${sectionHtml('OUTFITS', null, outfitRows)}
      ${sectionHtml('FURNITURE', 'synced to the room (E4)', furnitureRows)}
      ${sectionHtml('INVENTORY', 'removed furniture · local only', ['<div id="dev-inventory-rows"></div>'])}
      ${sectionHtml('CLONE', 'respawn at the vat (🧬)', [cloneRow])}
      ${sectionHtml('MODULES', null, [moduleRow, stationRow])}
      ${sectionHtml('BUILDING', 'new modules, in this room', ['<div id="dev-build-rows"></div>'])}
      ${sectionHtml('MINING', 'ore, ice and fuel', ['<div id="dev-dig-rows"></div>'])}
      ${sectionHtml('PARTS', 'station construction (#62)', ['<div id="dev-parts-rows"></div>'])}
      ${sectionHtml('VESTIBULE', null, [vestibuleRow])}
      ${sectionHtml('NAVIGATION', 'lost? beam straight home', [`
        <div style="${ROW_STYLE}">
          <span>🏠 GO HOME <span style="color:rgba(255,179,0,0.5);">· reload into your home station</span></span>
          <button type="button" data-dev-action="go-home" style="${BTN_STYLE}">GO</button>
        </div>
      `])}
    </div>
  `;

  // Panel clicks never reach the canvas click handler (same input-capture
  // rule as the device UIs) — a stray panel click must not release a device
  // focus, commit an edit-mode carry, or count as click-to-enter.
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-dev-action]');
    if (!btn) return;
    btn.blur(); // keep focus off buttons so Space/Enter can't re-trigger them
    switch (btn.dataset.devAction) {
      case 'close': setOpen(false); break;
      case 'go-home':
        // 🏠 Beam home: drop the resume-at-last-location pointer and reload
        // into a CLEAN URL. Stripping query + hash matters as much as the
        // localStorage key: a lingering ?seed= from an earlier link-visit
        // outranks the home fallback in bootstrapNetworking (URL import →
        // last-room → default), so a plain reload() would beam the player
        // right back into the foreign room they are trying to escape.
        try { localStorage.removeItem('ssf-last-room'); } catch { /* private mode */ }
        location.href = location.origin + location.pathname;
        break;
      case 'add-item': addItemToTrunk(btn.dataset.id ?? ''); break;
      case 'equip-outfit': equipOutfit(btn.dataset.id ?? ''); break;
      case 'spawn-furniture': spawnFurniture(btn.dataset.kind as FurnitureKind); break;
      case 'rose-walls': fillRoseWalls(); break;
      case 'spawn-wall-computer': spawnWallComputer(); break;
      case 'place-template': {
        const w = getWorld();
        if (!w || !w.isPlayerActive()) { showHint('DEV: enter the room first.'); break; }
        // Asked on the arming click and again on the confirming one.
        if (templateSwapLocked()) break;
        // ⚠️ Destructive: one click REPLACES every piece in the room, and one
        // stray click has already wiped a furnished home. Two-click arm/confirm:
        // the first click arms for 3 s (red ⚠), the second click executes.
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          const prevText = btn.textContent;
          const prevCss = btn.style.cssText;
          btn.textContent = '⚠ REPLACE ROOM?';
          btn.style.background = 'rgba(255,23,68,0.18)';
          btn.style.borderColor = 'rgba(255,23,68,0.5)';
          btn.style.color = '#ff8a80';
          window.setTimeout(() => {
            if (btn.dataset.armed !== '1') return; // already executed
            btn.dataset.armed = '';
            btn.textContent = prevText;
            btn.style.cssText = prevCss;
          }, 3000);
          break;
        }
        btn.dataset.armed = '';
        btn.textContent = 'PLACE'; // restore from the armed look (timeout skips executed buttons)
        btn.style.cssText = BTN_STYLE;
        const t = applyRoomTemplate(btn.dataset.template ?? '');
        if (!t) break;
        // Furniture rebuilds via the doc subscription (replaceAllFurniture);
        // re-derive the door anchors + wall coverage against the new layout.
        // The DOORS themselves stay put — a template furnishes a room, it does
        // not re-cut the station's connections (no room types).
        w.reconcileDoorPlacements();
        w.updateSideWallCoverage();
        showHint(`DEV: 🏗️ placed "${t.name}" — ${t.items.length} pieces.`);
        break;
      }
      // ➕ Additive: the room keeps everything it has, and a template with a
      // layout generator fits itself to the room's real size. Not destructive,
      // so no arm/confirm — that gate is there for PLACE, which wipes the room.
      case 'add-template': {
        const w = getWorld();
        if (!w || !w.isPlayerActive()) { showHint('DEV: enter the room first.'); break; }
        // Players (inflated by the collision radius) and every reachable
        // stand-point (plus the FINE-arrival epsilon) are ground the set
        // must leave alone — the same clearances validatePlacement demands.
        const me = w.getPlayer().getPosition();
        const around = (p: { x: number; z: number }, r: number): Box => ({ x0: p.x - r, z0: p.z - r, x1: p.x + r, z1: p.z + r });
        const keepClear: Box[] = [
          ...[{ x: me.x, z: me.z }, ...w.getRemotePlayerPositions()].map((p) => around(p, PLAYER_R + 0.1)),
          ...collectRequiredReachable(floodOrigin(w.getPlayer())).map((p) => around(p, PLAYER_R + 0.06)),
        ];
        const adding = findTemplate(btn.dataset.template ?? '');
        if (adding?.layout && tanksLocked([...FURNITURE, ...adding.layout(roomHalfExtents())], 'ADD A TEMPLATE')) break;
        const r = addRoomTemplateItems(btn.dataset.template ?? '', keepClear);
        if (!r) break;
        w.reconcileDoorPlacements();
        w.updateSideWallCoverage();
        showHint(
          r.skipped > 0
            ? `DEV: ➕ added ${r.placed} of "${r.name}" — ${r.skipped} didn't fit this room.`
            : `DEV: ➕ added ${r.placed} pieces of "${r.name}".`,
          5000,
        );
        break;
      }
      case 'export-template': {
        const w = getWorld();
        if (!w || !w.isPlayerActive()) { showHint('DEV: enter the room first.'); break; }
        const n = exportCurrentRoomAsTemplate();
        showHint(`DEV: 🏗️ ${n} pieces logged to the console.`);
        break;
      }
      case 'place-inventory':
        // Rows re-render synchronously on each place; a double-click's second
        // click lands on whatever row shifted up into the same spot and would
        // legitimately place THAT kind too (review F2) — first click only.
        if ((e as MouseEvent).detail > 1) break;
        placeFromInventory(Number(btn.dataset.index), btn.dataset.kind as FurnitureKind);
        break;
      case 'respawn-vat': {
        const w = getWorld();
        if (!w || !w.isPlayerActive()) { showHint('DEV: enter the room first.'); break; }
        showHint(w.respawnAtVat()
          ? 'DEV: 🧬 clone deployed — vat cycle running.'
          : 'DEV: no clone vat in this room — spawn one from FURNITURE first.');
        break;
      }
      case 'provision-module': void provisionModule(); break;
      case 'provision-station': void provisionStation(); break;
      case 'toggle-vestibule': void toggleVestibule(); break;
      case 'add-material': addBuildingMaterials(btn.dataset.kind as MaterialKind | undefined); break;
      case 'add-build-robot': addConstructionRobot(); break;
      case 'skip-build-step': finishBuildStep(); break;
      case 'add-mining-robot': addMiningRobot(); break;
      case 'skip-dig-hour': skipHourOfDigging(); break;
      case 'add-ice': void addIce(); break;
      case 'fill-tanks': fillTanks(); break;
      // ── #62 P4 PARTS actions ──
      case 'add-flex': addParts('flex', 4); refreshPartsRows(); break;
      case 'add-ext': addParts('ext', 2); refreshPartsRows(); break;
      case 'add-adapter': addParts('adapter', 2); refreshPartsRows(); break; // ⚓ #163: a dock is two halves
      case 'arm-preset': {
        const p = btn.dataset.preset as PresetId;
        setArmedPreset(armedPreset() === p ? null : p); // toggle
        refreshPartsRows();
        showHint(armedPreset()
          ? `DEV: ${armedPreset() === 'ring' ? 'RING LINK' : 'HUB SPOKE'} preset armed — opens prefilled in the door keypad.`
          : 'DEV: preset disarmed.');
        break;
      }
      case 'toggle-auto-accept': setAutoAccept(!autoAcceptEnabled()); refreshPartsRows(); break;
      case 'toggle-north-door': {
        setNorthDoorUnlocked(!northDoorUnlocked());
        // Flip the live door flag too (doors.ts reads the store at build; a
        // running session updates in place — fireplace overlap is cosmetic).
        const north = DOORS.find((d) => d.id === 'north');
        if (north) north.enabled = northDoorUnlocked();
        refreshPartsRows();
        showHint(northDoorUnlocked() ? 'DEV: fireplace door enabled (overlap is cosmetic).' : 'DEV: fireplace door disabled.');
        break;
      }
      case 'copy-seed': {
        const seed = btn.dataset.seed ?? '';
        if (seed) {
          void navigator.clipboard.writeText(seed)
            .then(() => showHint('DEV: module seed copied.'))
            .catch(() => showHint('DEV: clipboard unavailable — seed is in the ledger row title.'));
        }
        break;
      }
    }
  });

  document.body.appendChild(el);
  return el;
}

/**
 * Rebuild the INVENTORY section's rows from the live room-inventory store
 * (#53). Called on open, and by the ROOM_INVENTORY_EVENT listener whenever
 * the store mutates (edit-mode remove / PLACE pop) while the panel is open.
 */
function refreshInventoryRows(): void {
  if (!panel) return;
  const holder = panel.querySelector<HTMLElement>('#dev-inventory-rows');
  if (!holder) return;
  const entries = loadRoomInventory(activeRoomId());
  if (entries.length === 0) {
    holder.innerHTML = `
      <div style="${ROW_STYLE}">
        <span style="color:rgba(255,179,0,0.4);">empty — edit mode's ✕ REMOVE (X key) stows furniture here</span>
      </div>
    `;
    return;
  }
  holder.innerHTML = entries.map((entry, i) => `
    <div style="${ROW_STYLE}">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${entry.kind.toUpperCase()}${
        entry.storedAt > 0
          ? ` <span style="color:rgba(255,179,0,0.4);">· ${new Date(entry.storedAt).toLocaleTimeString()}</span>`
          : ''
      }</span>
      <button type="button" data-dev-action="place-inventory" data-index="${i}" data-kind="${entry.kind}" style="${BTN_STYLE}">PLACE</button>
    </div>
  `).join('');
}

/** #62 P4: rebuild the PARTS section rows (counts, presets, toggles, ledger). */
function refreshPartsRows(): void {
  const host = panel?.querySelector<HTMLElement>('#dev-parts-rows');
  if (!host) return;
  const preset = armedPreset();
  const onOff = (on: boolean) => on ? 'ON' : 'OFF';
  const ledger = moduleLedger();
  const ledgerRows = ledger.length === 0
    ? `<div style="font-size:9px; color:rgba(255,179,0,0.4); padding:2px 2px 0;">no minted modules yet — PROVISION adds them here</div>`
    : ledger.map((e) => `
        <div style="${ROW_STYLE}">
          <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${e.seed.replace(/"/g, '&quot;')}">📦 ${e.roomId.toUpperCase()}</span>
          <button type="button" data-dev-action="copy-seed" data-seed="${e.seed.replace(/"/g, '&quot;')}" style="${BTN_STYLE}">COPY</button>
        </div>
      `).join('');
  host.innerHTML = `
    <div style="${ROW_STYLE}">
      <span>🪗 FLEX JOINT <span style="color:rgba(255,179,0,0.5);">× ${partsCount('flex')}</span></span>
      <button type="button" data-dev-action="add-flex" style="${BTN_STYLE}">+4</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>🧵 EXTENSION <span style="color:rgba(255,179,0,0.5);">× ${partsCount('ext')}</span></span>
      <button type="button" data-dev-action="add-ext" style="${BTN_STYLE}">+2</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>⚓ DOCK ADAPTER HALF <span style="color:rgba(255,179,0,0.5);">× ${partsCount('adapter')}</span></span>
      <button type="button" data-dev-action="add-adapter" style="${BTN_STYLE}">+2</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>⭕ RING LINK <span style="color:rgba(255,179,0,0.4);">· flex+22.5 / ext×4 / flex+22.5</span></span>
      <button type="button" data-dev-action="arm-preset" data-preset="ring" style="${BTN_STYLE}${preset === 'ring' ? 'background:rgba(0,230,118,0.18); color:#00e676; border-color:rgba(0,230,118,0.5);' : ''}">${preset === 'ring' ? 'ARMED' : 'ARM'}</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>➰ HUB SPOKE <span style="color:rgba(255,179,0,0.4);">· flex 0 / ext×11 / flex 0</span></span>
      <button type="button" data-dev-action="arm-preset" data-preset="spoke" style="${BTN_STYLE}${preset === 'spoke' ? 'background:rgba(0,230,118,0.18); color:#00e676; border-color:rgba(0,230,118,0.5);' : ''}">${preset === 'spoke' ? 'ARMED' : 'ARM'}</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>🤝 AUTO-ACCEPT MY MODULES</span>
      <button type="button" data-dev-action="toggle-auto-accept" style="${BTN_STYLE}">${onOff(autoAcceptEnabled())}</button>
    </div>
    <div style="${ROW_STYLE}">
      <span>🚪 FIREPLACE DOOR</span>
      <button type="button" data-dev-action="toggle-north-door" style="${BTN_STYLE}">${onOff(northDoorUnlocked())}</button>
    </div>
    <div style="font-size:9px; font-weight:800; color:rgba(255,179,0,0.55); letter-spacing:1px; margin-top:6px;">MODULE LEDGER</div>
    ${ledgerRows}
  `;
}

const countOf = (n: number): string => `<span style="color:rgba(255,179,0,0.5);">× ${n}</span>`;
const rowOf = (label: string, button: string): string => `<div style="${ROW_STYLE}"><span>${label}</span>${button}</div>`;

/** 🏗️ Rebuild the BUILDING rows: the room's materials (what a build has set
 *  aside too), its construction robots, and the step under way. */
function refreshBuildRows(): void {
  const host = panel?.querySelector<HTMLElement>('#dev-build-rows');
  if (!host) return;
  const { builds, stock, robots } = readRoomBuilds();
  const open = builds.find((b) => b.state !== 'built');
  const short = stillShort({ builds, stock });
  host.innerHTML = [
    ...MATERIALS.map((m) => rowOf(
      `${m.icon} ${m.many.toUpperCase()} ${countOf(stock[m.kind])}`,
      `<button type="button" data-dev-action="add-material" data-kind="${m.kind}" style="${BTN_STYLE}">+${MATERIAL_BUNDLE}</button>`,
    )),
    rowOf(
      short ? '📦 ALL THE BUILDS HERE STILL NEED' : '📦 ALL FOR ONE MODULE, 12 × 12 M',
      `<button type="button" data-dev-action="add-material" title="${materialList(short ?? moduleBill())}" style="${BTN_STYLE}">+1 SET</button>`,
    ),
    rowOf(
      `🤖 CONSTRUCTION ROBOT ${countOf(robots.length)}`,
      `<button type="button" data-dev-action="add-build-robot" title="A robot dock set to Construction" style="${BTN_STYLE}">+1</button>`,
    ),
    open
      ? rowOf(`⏩ FINISH ${stepName(open.record.kind, open.progress.step)}`, `<button type="button" data-dev-action="skip-build-step" style="${BTN_STYLE}">FINISH</button>`)
      : rowOf('<span style="color:rgba(255,179,0,0.4);">nothing being built: a free door\'s computer › START BUILDING</span>', ''),
  ].join('');
}

/** ⛏️ Rebuild the MINING rows: the robots that dig from this ship and an hour
 *  going by for them, 🧊 the ice in the player's pack, ⛽ and what is in the
 *  tanks. Only when they say something new: a ship flown by hand burns fuel all
 *  the time. */
let digRows = '';
function refreshDigRows(): void {
  const host = panel?.querySelector<HTMLElement>('#dev-dig-rows');
  if (!host) return;
  const robots = Object.values(digNow()?.book.robots ?? {}).filter((r) => r.works);
  const { fuel, capacity } = tanksHere();
  const rows = [
    rowOf(
      `⛏️ MINING ROBOT ${countOf(robots.length)}`,
      `<button type="button" data-dev-action="add-mining-robot" title="A robot dock set to Mining" style="${BTN_STYLE}">+1</button>`,
    ),
    rowOf(
      robotsDigging().size > 0 ? '⏩ AN HOUR OF DIGGING' : `<span style="color:rgba(255,179,0,0.4);">none is digging: they do ${whereToDig()}</span>`,
      robotsDigging().size > 0 ? `<button type="button" data-dev-action="skip-dig-hour" style="${BTN_STYLE}">SKIP</button>` : '',
    ),
    rowOf(
      `🧊 ICE IN YOUR PACK ${countOf(readPack().ice)}`,
      `<button type="button" data-dev-action="add-ice" style="${BTN_STYLE}">+${ICE_BUNDLE}</button>`,
    ),
    rowOf(
      capacity > 0 ? `⛽ FUEL ${countOf(Math.floor(fuel))}` : '<span style="color:rgba(255,179,0,0.4);">no fuel tank in this module</span>',
      capacity > 0 ? `<button type="button" data-dev-action="fill-tanks" style="${BTN_STYLE}">FILL</button>` : '',
    ),
  ].join('');
  if (rows === digRows && host.firstChild) return;
  digRows = rows;
  host.innerHTML = rows;
}

/** Rows whose state depends on the live environment (module handle, preview). */
function refreshDynamicRows(): void {
  if (!panel) return;
  refreshInventoryRows();
  refreshPartsRows();
  refreshBuildRows();
  refreshDigRows();
  const moduleBtn = panel.querySelector<HTMLButtonElement>('#dev-module-btn');
  const moduleNote = panel.querySelector<HTMLElement>('#dev-module-note');
  if (moduleBtn && moduleNote) {
    const available = provisionModuleAvailable();
    moduleBtn.disabled = !available;
    moduleBtn.style.opacity = available ? '1' : '0.35';
    moduleBtn.style.cursor = available ? 'pointer' : 'not-allowed';
    moduleNote.innerHTML = available
      ? 'MODULE SEED'
      : 'MODULE SEED <span style="color:rgba(255,179,0,0.4);">· requires transit build</span>';
  }
  const stationBtn = panel.querySelector<HTMLButtonElement>('#dev-station-btn');
  const stationNote = panel.querySelector<HTMLElement>('#dev-station-note');
  if (stationBtn && stationNote) {
    const available = provisionStationAvailable();
    stationBtn.disabled = !available;
    stationBtn.style.opacity = available ? '1' : '0.35';
    stationBtn.style.cursor = available ? 'pointer' : 'not-allowed';
    stationNote.innerHTML = available
      ? '🛰️ NEW STATION'
      : '🛰️ NEW STATION <span style="color:rgba(255,179,0,0.4);">· requires transit build</span>';
  }
  const vestibuleBtn = panel.querySelector<HTMLButtonElement>('#dev-vestibule-btn');
  if (vestibuleBtn) vestibuleBtn.textContent = vestibule ? 'REMOVE' : 'PREVIEW';
}

function isOpen(): boolean {
  return panel !== null && panel.style.display !== 'none';
}

function setOpen(open: boolean): void {
  if (!panel) panel = buildPanel();
  panel.style.display = open ? 'flex' : 'none';
  if (open) refreshDynamicRows();
}

// ── Wiring: DEV button + backquote toggle + Esc close ────────────────────────

/**
 * The single entry point (called once from main.ts init). `getWorldRef`
 * defers World access to click time — the menu outlives any one World.
 */
export function initDevMenu(getWorldRef: GetWorld): void {
  getWorld = getWorldRef;

  // #62 P4: keep the PARTS rows live while the panel is open (the ledger grows
  // when provisioning from the docking pane; counts change as chips consume).
  subscribeStationParts(() => { if (isOpen()) refreshPartsRows(); });
  subscribeModuleBuilds(() => { if (isOpen()) refreshBuildRows(); });
  for (const subscribe of [subscribeRobotDig, subscribePack, subscribeShip]) subscribe(() => { if (isOpen()) refreshDigRows(); });

  // North-door unlock survives reloads — re-assert the live flag at init.
  if (northDoorUnlocked()) {
    const north = DOORS.find((d) => d.id === 'north');
    if (north) north.enabled = true;
  }

  const btn = document.getElementById('dev-menu-btn');
  if (btn) {
    // #223: top-left corner (the view cross holds the top-right).
    btn.style.cssText = `
      position: fixed;
      left: 24px;
      top: 24px;
      z-index: ${DEV_Z};
      background: ${DEV_BG};
      color: ${DEV_AMBER};
      border: 2px dashed ${DEV_AMBER};
      border-radius: 8px;
      font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 2px;
      padding: 6px 12px;
      cursor: pointer;
    `;
    btn.addEventListener('click', (e) => {
      // Never let the DEV toggle double as click-to-enter / canvas click.
      e.stopPropagation();
      (btn as HTMLElement).blur();
      setOpen(!isOpen());
    });
  }

  // #53: keep the INVENTORY rows honest while the panel is open — the store
  // mutates from OUTSIDE the panel too (edit mode's ✕ REMOVE / X key).
  window.addEventListener(ROOM_INVENTORY_EVENT, () => {
    if (isOpen()) refreshInventoryRows();
  });

  window.addEventListener('keydown', (e) => {
    if (isFormFieldTarget(e.target as HTMLElement | null)) {
      return; // typing ` or Esc in an input never drives the dev menu
    }
    if (e.code === 'Backquote') {
      e.preventDefault();
      setOpen(!isOpen());
      return;
    }
    if (e.key === 'Escape' && isOpen()) {
      // Defer to the established Esc owners (phone > device focus > edit
      // mode all have their own handlers); only a "plain" Esc closes us.
      if (document.getElementById('spacephone-container')?.classList.contains('active')) return;
      if (roomEdit.isEditModeActive()) return;
      if (isDeviceFocusActive()) return;
      setOpen(false);
    }
  });

  console.log('🛠️ DEV menu ready (temporary — DEV1, will be removed)');
}
