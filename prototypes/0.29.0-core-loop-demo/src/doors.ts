/**
 * Doors — clickable walk-through targets for the four docking ports.
 *
 * Every door defines:
 *  - enabled   : false = rendered but not walkable (the north port sits
 *                behind the fireplace wall, so it can never be approached)
 *  - front     : the walkable stand-point just inside the room in front of
 *                the doorway (outside the inflated collision AABBs, so A* +
 *                collision can reach it)
 *  - through   : a scripted point past the threshold, outside the room —
 *                reached by a scripted walk that bypasses collision and the
 *                manual-movement BOUND clamp
 *  - faceAngle : 8-way logical facing toward the door while standing at
 *                `front` (atan2(nx, nz) convention: +z=0, +x=π/2, -z=π,
 *                -x=-π/2)
 *
 * Geometry matches the door groups placed by docking.ts buildPorts().
 */

import {
  physicalDoorPose, physicalDoorPoseOrNull, poseFromWall,
} from "./doorLayout";
import type { PhysicalDoorId } from "./doorLayout";
import type { DoorLayoutRecord } from "./doorLayoutDoc";

export type DoorId = PhysicalDoorId;

export interface DoorTarget {
  id: DoorId;
  enabled: boolean; // false = visible but not walkable (north/fireplace)
  front: { x: number; z: number }; // walkable stand point
  through: { x: number; z: number }; // scripted point past threshold
  faceAngle: number; // 8-way facing toward door from front
}

export const DOORS: DoorTarget[] = [
  {
    id: "north",
    enabled: false,
    front: { x: 0, z: -4.5 },
    through: { x: 0, z: -7.0 },
    faceAngle: Math.PI,
  },
  {
    id: "south",
    enabled: true,
    front: { x: 0, z: 4.5 },
    through: { x: 0, z: 7.0 },
    faceAngle: 0,
  },
  {
    // 🚪 #91: the e/w stand points used to sit at z −0.5 (the retired
    // EW_LATERAL quirk) — half a metre off the opening the player can see.
    // They are centred now, matching doorLayout.legacySlot.
    id: "west",
    enabled: true,
    front: { x: -4.5, z: 0 },
    through: { x: -7.0, z: 0 },
    faceAngle: -Math.PI / 2,
  },
  {
    id: "east",
    enabled: true,
    front: { x: 4.5, z: 0 },
    through: { x: 7.0, z: 0 },
    faceAngle: Math.PI / 2,
  },
];

/**
 * 🚪↔🛰️ #28 S4: reconcile DOORS MEMBERSHIP from the synced door-layout map
 * (doorLayoutDoc). Remove doors absent from the registry, add new ones; leave
 * existing entries alone — their position is (re)set by applyDoorSlideDeltas and
 * their runtime `enabled` is owned by the room (updateNorthDoorForFireplace /
 * casino). DOORS is mutated IN PLACE — never reassigned — because it is imported
 * as a live binding across the app (world / devMenu / editMode). For the steady
 * 4-cardinal state this is a no-op, so behaviour is identical to the old literal.
 */
export function rebuildDoors(records: Map<string, DoorLayoutRecord>): void {
  for (let i = DOORS.length - 1; i >= 0; i--) {
    if (!records.has(DOORS[i].id)) DOORS.splice(i, 1);
  }
  for (const rec of records.values()) {
    // Cardinal doors keep the legacy pose (east/west quirk + pairs layout); a
    // free/genId door derives from its wall + along-wall position.
    const isCardinal =
      rec.id === "north" ||
      rec.id === "south" ||
      rec.id === "east" ||
      rec.id === "west";
    const existing = DOORS.find((d) => d.id === rec.id);
    if (existing) {
      // 🚪 #28 S6c: a FREE door's along-wall position lives in ITS layout
      // record (the floorPlan slide store only knows cardinals), so a MOVED
      // free door must re-derive its walk points here — applyDoorSlideDeltas,
      // which repositions the cardinals, deliberately skips free ids. Runtime
      // `enabled` stays owned by the room, and cardinals stay untouched.
      if (!isCardinal) {
        const pose = poseFromWall(rec.wall, rec.lateral);
        existing.front.x = pose.front.x;
        existing.front.z = pose.front.z;
        existing.through.x = pose.through.x;
        existing.through.z = pose.through.z;
        existing.faceAngle = pose.faceAngle;
      }
      continue;
    }
    const pose = isCardinal
      ? physicalDoorPose(rec.id)
      : poseFromWall(rec.wall, rec.lateral);
    DOORS.push({
      id: rec.id as DoorId,
      enabled: rec.enabled ?? true,
      front: { x: pose.front.x, z: pose.front.z },
      through: { x: pose.through.x, z: pose.through.z },
      faceAngle: pose.faceAngle,
    });
  }
}

/** Find a door by its id, or null when the id is unknown. */
export function findDoor(id: string): DoorTarget | null {
  for (const door of DOORS) {
    if (door.id === id) return door;
  }
  return null;
}

// ── 🧱 #66 S1: door-slide — walk targets follow the placement ────────────────
// The active room layout owns each physical wall pose; floor-plan deltas move
// that pose along its wall. `enabled` remains owned by room behavior.
/** Re-derive every door's walk points from its slide delta (0 = legacy). */
/** 🚪 #18: re-derive every walk target from the pose snapshot — one currency
 *  (the record) for every door, where the old delta applier re-posed only the
 *  four legacy ids from the retired slide store. */
export function reposeDoorTargets(): void {
  for (const door of DOORS) {
    // Honest lookup, skip a miss (fold review F4): at the transit seam this
    // runs against the DEPARTED room's membership before rebuildDoors prunes
    // it — its free ids are in no snapshot, and the old delta applier
    // tolerated exactly that by skipping non-cardinals. The corrected state
    // lands synchronously two binds later; never warn or mangle meanwhile.
    const pose = physicalDoorPoseOrNull(door.id);
    if (!pose) continue;
    door.front.x = pose.front.x;
    door.front.z = pose.front.z;
    door.through.x = pose.through.x;
    door.through.z = pose.through.z;
    door.faceAngle = pose.faceAngle;
  }
}

/**
 * Hooks the player's door-walk sequence uses to drive the door hardware.
 * Keeps the Player decoupled from the docking system — World wires the two
 * together when it hands these hooks to navigateToDoor().
 */
export interface DoorSequenceHooks {
  /**
   * Ask the door to open. Returns false immediately when the request is
   * denied (locked port); otherwise the door starts sliding and calls
   * onOpened exactly once when fully open.
   */
  requestOpen(onOpened: () => void): boolean;
  /** Ask the door to slide closed (fire-and-forget). */
  requestClose(): void;
  /**
   * 🚪 Fired once when the walk in from the tube is done and the player is let
   * go. Not when something takes them away on the way in (Player.beamTo),
   * which only asks the door to close.
   */
  onInside?: () => void;
  /** Fired when the avatar reaches the `through` point past the threshold. */
  onThrough(): void;
  /**
   * Adapter transit branch point (T1 of issue #30), consulted right after
   * onThrough() at the THROUGH completion. Return true to walk on into the
   * docking vestibule (ADAPTER_OUT → ADAPTER_HOLD) instead of the PEEK
   * look-around; absent or false keeps the pre-T1 peek-and-return behavior
   * exactly. The hook is where the World spawns the vestibule visuals.
   */
  beginTransit?: () => boolean;
  /**
   * Fired exactly once when the avatar reaches the vestibule hold point and
   * enters ADAPTER_HOLD (T1). The room swap (leaveRoom→joinRoom) kicks off
   * here — mid-hold, behind the full-screen fade.
   */
  onAdapterHold?: () => void;
  /**
   * 🚪🔒 Consulted when ADAPTER_HOLD reaches its defensive timeout: true keeps
   * the avatar waiting in the vestibule instead of walking itself back in.
   * The airlock crossing sets it while both doors are sealed and the room is
   * being swapped behind them (the swap's own watchdog bounds the wait).
   */
  holdInVestibule?: () => boolean;
  /**
   * 🚪🔒 The walk from `through` along the tube to the hold point, in room
   * coordinates (the last entry IS the hold point), read as the avatar
   * enters ADAPTER_OUT. Absent or null: the classic short step out. A path
   * that bends is walked back the same way if the avatar returns.
   */
  vestibulePath?: () => Array<{ x: number; z: number }> | null;
}
