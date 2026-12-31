/**
 * Player Entity
 * Drives a rigged VoxelCharacter with hybrid WASD + point-and-click navigation.
 *
 * Navigation modes
 * ─────────────────
 *  MANUAL   — WASD moves the player in real-time (default, always interrupts)
 *  WAYPOINT — Player follows a pre-computed A* path node-by-node
 *
 * Sitting (click a chair)
 * ───────────────────────
 *  APPROACH → FINE → TURN → SIT_DOWN → SEATED → STAND_UP
 *  The avatar A*-walks to the seat's front point, fine-steps onto it, turns
 *  its back to the chair, slides into the seat (scripted — no collision),
 *  and sits. Any WASD input or a new click stands it up at the front point
 *  first, then resumes the requested route.
 *
 * Door walk-through (click a docking door)
 * ────────────────────────────────────────
 *  APPROACH → FINE → WAIT_OPEN → THROUGH → PEEK → RETURN
 *  The avatar A*-walks to the door's front point, fine-steps onto it, faces
 *  the door and asks it to open (via DoorSequenceHooks — the Player stays
 *  decoupled from the docking system). Once the door signals fully-open, a
 *  scripted walk (no collision, no BOUND clamp — same precedent as the
 *  SIT_DOWN slide) carries the avatar past the threshold, pauses for a peek,
 *  then walks it back inside and closes the door.
 *
 * Adapter transit (T1 of issue #30 — paired docking door)
 * ───────────────────────────────────────────────────────
 *  … THROUGH → ADAPTER_OUT → ADAPTER_HOLD  ⇢ (room swap) ⇢  ARRIVE_OPEN → ARRIVE
 *  At the THROUGH completion the optional hooks.beginTransit() is consulted:
 *  true branches into ADAPTER_OUT — a scripted walk onward from `through`
 *  into the docking vestibule — then ADAPTER_HOLD (idle at the hold point;
 *  hooks.onAdapterHold() fires once and the world runs the leaveRoom→joinRoom
 *  swap behind a full-screen fade). The arrival leg is started explicitly by
 *  the world via enterFromDoor(): spawn at the arrival door's `through`
 *  point, wait for the door to open (ARRIVE_OPEN), walk in to `front`
 *  (ARRIVE), close the door, navMode MANUAL. All WASD input and click
 *  navigation during ADAPTER_* and ARRIVE_* is swallowed — the stretch is
 *  fully scripted and (mid-swap) the room under the avatar is being replaced.
 *  ADAPTER_HOLD is timer-capped (8 s): if the swap never resolves, the
 *  avatar walks itself back inside (defensive — the transit driver has its
 *  own failure path that calls enterFromDoor on the departure door).
 *
 * Device focus (click a device — wall computer, trunk, …; #33 D0)
 * ────────────────────────────────────────────────────────────────
 *  APPROACH → FINE → TURN → ENGAGED
 *  The avatar A*-walks to the device's front point, fine-steps onto it, and
 *  turns to FACE the device (TOWARD it — the opposite of the seats'
 *  back-to-the-chair convention). ENGAGED fires hooks.onArrived() exactly
 *  once; the DeviceFocusController (deviceFocus.ts) then owns the camera and
 *  UI. While ENGAGED all movement is swallowed: WASD or a new click asks the
 *  controller to let go via hooks.requestRelease(), and the deferred action
 *  resumes when the controller's release ease completes and calls
 *  releaseDevice().
 *
 * WASD always takes priority: pressing any movement key immediately clears
 * the waypoint queue (and any sit/door/device approach) and reverts to MANUAL
 * mode. Two exceptions: the scripted THROUGH/PEEK/RETURN stretch outside the
 * room (WASD triggers/awaits the RETURN leg instead of moving, so MANUAL's
 * BOUND clamp can never grab the avatar outside the walls) and device
 * ENGAGED (WASD requests a camera release; movement resumes right after).
 */

import * as THREE from "three";
import { InputManager } from "./input";
import { updateDebugHUD, showHint } from "./hud";
import { VoxelCharacter, POSE_ROOT_Y, STAND_ROOT_Y } from "./voxelCharacter";
import type { WorkoutPose } from "./voxelCharacter";
import type { HeldView } from "./heldView";
import type { PackLook } from "./backpack";
import type { ChestRadio, SuitOn } from "./suitBuild";
import type { Garment } from "./garment";
import type { SnackKind } from "./snack";
import { WaypointReticle } from "./waypoint";
import { CELL_REACHED, floorSpot, planWalk, walkStep } from "./pathfinding";
import { roomWalkBounds, clampToRoomWalk } from "./floorPlanDoc";
import { movedDevice, movedSeat, movedSpot, type RoomShift } from "./roomShift";
import { OBSTACLES, PLAYER_R, resolveObstacles } from "./obstacles";
import {
  VAT_HOLD_ALONG,
  vatPallorAt,
  vatClearOfDoorAt,
  vatDoorClear,
  vatFallbackRelease,
  vatFloorY,
  vatFreeExitAlong,
  vatShutDoorReleaseAlong,
  vatSqueezeAt,
  vatStrandedRelease,
} from "./vatGauge";
import {
  POOL_WATER_Y,
  POOL_FLOOR_Y,
  POOL_SWIM_Y,
  HOT_TUB_WATER_Y,
  DIVE_TIME,
  DIVE_ARC_LIFT,
  FURNITURE,
  poolBasinAt,
  getPoolIsland,
  poolWaterContains,
  riverSwimWaypoints,
  riverClimbOut,
} from "./furniture";
import type { Seat } from "./seats";
import { findDoor, type DoorId, type DoorTarget, type DoorSequenceHooks } from "./doors";
import type { DeviceTarget, DeviceFocusHooks } from "./devices";

// ── Static obstacle AABB list (XZ plane) ─────────────────────────────────────
/** Collision radius (obstacles.ts) — re-exported for the E3 move-furniture
 *  player-overlap check. */
export { PLAYER_R };

/**
 * 👁️ First-person eye height above the mesh root while STANDING. The historical
 * zoom.ts literal, kept as the reference the seated offsets are measured from
 * (see Player.getEyeOffset).
 */
export const STAND_EYE_OFFSET = 1.25;

const SNAP_INCREMENT = Math.PI / 4;

function snapTo8Ways(angle: number): number {
  return Math.round(angle / SNAP_INCREMENT) * SNAP_INCREMENT;
}

// ── Navigation mode ───────────────────────────────────────────────────────────
type NavigationMode = "MANUAL" | "WAYPOINT";
/** Sitting sequence phases (NONE = regular navigation). */
type SitPhase =
  | "NONE"
  | "APPROACH"
  | "FINE"
  | "TURN"
  | "SIT_DOWN"
  | "SEATED"
  | "STAND_UP"
  | "DIVE"
  | "CLIMB_OUT"
  | "BRIDGE_IN"
  | "BRIDGE_OUT";
/** Door walk-through phases (NONE = regular navigation). ADAPTER_OUT /
 *  ADAPTER_HOLD are the departure half of an adapter transit; ARRIVE_OPEN /
 *  ARRIVE are the arrival half in the destination room (T1 of issue #30). */
type DoorPhase =
  | "NONE"
  | "APPROACH"
  | "FINE"
  | "WAIT_OPEN"
  | "THROUGH"
  | "PEEK"
  | "RETURN"
  | "ADAPTER_OUT"
  | "ADAPTER_HOLD"
  | "ARRIVE_OPEN"
  | "ARRIVE";
/** Device-focus phases (NONE = regular navigation). Mirrors DoorPhase. */
type DevicePhase = "NONE" | "APPROACH" | "FINE" | "TURN" | "ENGAGED";
export class Player {
  /** Root group — consumed by World to toggle visibility and read position. */
  public mesh: THREE.Group;

  private scene: THREE.Scene;
  private character: VoxelCharacter;
  private logicalAngle = 0;
  private readonly SPEED = 2.8;

  /** Manual-movement clamp — the SAME box the A* grid calls walkable
   *  (floorPlanDoc.roomWalkBounds: WALL_CLEARANCE inside each wall). Keeping
   *  WASD and click-nav on one number means every tile you can path to is a
   *  tile you can also walk to by hand. Default 2×2 room ⇒ {6,6} ⇒ ±5.5. */
  private roomBounds(): { boundX: number; boundZ: number } {
    return roomWalkBounds();
  }

  // ── Navigation state ───────────────────────────────────────────────────────
  private navMode: NavigationMode = "MANUAL";
  /** Ordered list of world-space waypoints remaining in the current path. */
  private waypointPath: Array<{ x: number; z: number }> = [];
  /** Arrival threshold (metres) — close enough to snap to the next node. */
  private readonly ARRIVE_DIST = CELL_REACHED;

  /** Active reticle shown at the final destination, or null when idle. */
  private reticle: WaypointReticle | null = null;
  // ── Sitting state ──────────────────────────────────────────────────────────────────────
  private sitPhase: SitPhase = "NONE";
  /** Seat being approached or occupied. */
  private sitTarget: Seat | null = null;
  /** 0→1 progress through SIT_DOWN / STAND_UP slides. */
  private sitAnim = 0;
  /** 🛏️ Mesh y at STAND_UP start — an interrupted bunk climb descends from
   *  wherever it actually got to, not from the full berth height. */
  private standStartY = 0;
  // ── 🌉 Scripted bridge walk (hot-tub seats with a `path`) ──────────────────
  /** Index into sitTarget.path during BRIDGE_IN / BRIDGE_OUT; -1 on the
   *  BRIDGE_OUT tail leg back to seat.front. */
  private sitPathIndex = 0;
  /** SIT_DOWN slide origin / STAND_UP return target when the seat was reached
   *  over a scripted path (the bridge crest); null ⇒ seat.front at floor y. */
  private sitSlideFrom: { x: number; y: number; z: number } | null = null;
  /** Hop apex above the straight crest→tub chord — clears the drum rim
   *  (cap ring torus top ≈ 0.72). */
  private readonly TUB_HOP_LIFT = 0.35;
  private turnTimer = 0;
  private readonly SIT_ANIM_TIME = 0.35;
  private readonly STAND_ANIM_TIME = 0.28;
  private readonly TURN_TIME = 0.15;
  // ── 🏊‍♂️ Dive state ────────────────────────────────────────────────────────
  /** Launch point captured at _beginDive (board tip, y = board height). */
  private diveFrom: { x: number; y: number; z: number } | null = null;
  /** 0→1 progress through the dive arc. */
  private diveAnim = 0;
  /** 💧 Wired by World: how much higher the water in the pool at this spot has
   *  to rise until it is full, in meters. Whoever is in it then (it was put in
   *  around them) stands on its floor until the water lifts them. */
  public poolLacks: ((x: number, z: number) => number) | null = null;
  /** 🏊 Wired by World: splash burst at water entry (big = dive, small = slide-in). */
  public onWaterEntry:
    | ((x: number, y: number, z: number, big: boolean) => void)
    | null = null;
  /** Fired once after a sit-down slide reaches its authored seat. */
  public onSeatSettled: ((seat: Seat) => void) | null = null;
  /**
   * 🪑 Wired by World: the seat to sit in NOW — `seat` itself while nobody
   * else is in it, another free spot on the same piece once someone is, null
   * when the piece is full (seatOccupancy.freeSeatFor). Asked at the front
   * point and again on the last step before sitting, because someone can sit
   * down in it while we walk over. Unwired ⇒ every seat is free.
   */
  public seatGate: ((seat: Seat) => Seat | null) | null = null;
  /** 🪑 Wired by World: the seat was taken on the way and nothing else on
   *  that piece was free, so the sit was called off. */
  public onSeatRefused: ((seat: Seat) => void) | null = null;
  // ── 🏊 Free-swim mode ─────────────────────────────────────────────────────
  /** True while freely swimming inside the pool basin (not seat-bound). */
  private swimMode = false;
  private readonly SWIM_SPEED = 1.5;
  /** CLIMB_OUT scripted glide+hop: from the water up onto the deck edge. */
  private climbFrom: { x: number; y: number; z: number } | null = null;
  private climbTo: { x: number; z: number } | null = null;
  private climbAnim = 0;
  private climbDuration = 0.45;
  /**
   * Deferred actions to resume after STAND_UP / door RETURN / device release
   * completes. At most one is ever non-null (every setter clears the rest).
   */
  private pendingDest: { x: number; z: number } | null = null;
  private pendingSeat: Seat | null = null;
  private pendingDoor: { door: DoorTarget; hooks: DoorSequenceHooks } | null =
    null;
  private pendingDevice: {
    device: DeviceTarget;
    hooks: DeviceFocusHooks;
  } | null = null;

  // ── Door walk-through state ────────────────────────────────────────────────
  private doorPhase: DoorPhase = "NONE";
  /** Door being approached / walked through. */
  private doorTarget: DoorTarget | null = null;
  /** Hooks wired by World — open/close the physical door, fire hints. */
  private doorHooks: DoorSequenceHooks | null = null;
  /** Phase timer (WAIT_OPEN timeout, PEEK dwell). */
  private doorTimer = 0;
  /**
   * Sequence counter guarding stale door-opened callbacks: incremented on
   * every navigateToDoor and _cancelDoor, captured when requestOpen is
   * issued, and compared when the completion callback fires.
   */
  private doorSeq = 0;
  private readonly DOOR_WAIT_TIMEOUT = 3.0;
  private readonly DOOR_PEEK_TIME = 0.7;

  // ── Adapter transit state (T1 of issue #30) ────────────────────────────────
  /**
   * Vestibule hold point for the current ADAPTER_OUT leg: `through` plus
   * ADAPTER_OUT_DIST further out along the door axis. The plan sketched
   * "~2.5 m further out", but that lands PAST the vestibule's outer portal
   * (the gangway spans the 6→9 band and `through` already sits at ±7.0), so
   * 1.2 m is used — the hold point centres in the outermost concertina bay,
   * visibly inside the tube.
   */
  private adapterOutTarget: { x: number; z: number } | null = null;
  private readonly ADAPTER_OUT_DIST = 1.2;
  /** 🚪🔒 walkIntoVestibule: stand at the threshold until the door is open
   *  (the walk skips collision, so it must not pass through moving leaves). */
  private adapterOutWaitingOpen = false;
  /** 🚪🔒 The rest of the walk along the tube after adapterOutTarget, and the
   *  points already walked (from `through`), so a walk back retraces the
   *  tube's bends instead of cutting through its walls. */
  private adapterOutPath: Array<{ x: number; z: number }> = [];
  private vestibuleTrail: Array<{ x: number; z: number }> = [];
  /** Defensive cap on ADAPTER_HOLD — the swap driver should always resolve
   *  (success or failure) via enterFromDoor long before this fires. */
  private readonly ADAPTER_HOLD_TIMEOUT = 8.0;

  // ── Device-focus state (#33 D0) ─────────────────────────────────────────────
  private devicePhase: DevicePhase = "NONE";
  /** Device being approached / engaged. */
  private deviceTarget: DeviceTarget | null = null;
  /** Hooks wired by the DeviceFocusController — arrival + release requests. */
  private deviceHooks: DeviceFocusHooks | null = null;
  /** Phase timer (TURN dwell — reuses TURN_TIME). */
  private deviceTimer = 0;
  /** 🧱 Seconds the FINE step has made no headway toward the device front —
   *  the "wedge": a neighbour's box plus PLAYER_R can put the exact front
   *  point out of reach (a palm beside the speaker, a table by the cake). */
  private deviceStuck = 0;

  // ── 🧬 Clone-vat spawn state (owner request — diegetic spawn point) ────────
  /** HOLD = frozen inside the tube; WAIT_CLEAR = door open but nowhere in
   *  the room to stand, so still held (retrying); WALK_OUT = scripted
   *  straight exit walk; RELAX = back to full size in place when the exit
   *  path was cut short; ORPHANED = the vat was removed mid-ceremony, so the
   *  clone is held where it stood until there is a free spot to release it. */
  private vatPhase:
    | "NONE"
    | "HOLD"
    | "WAIT_CLEAR"
    | "WALK_OUT"
    | "RELAX"
    | "ORPHANED" = "NONE";
  /** The vat's axis on the floor. The clone stands on the line from here
   *  through the door, and the clearance gauge (vatGauge.ts) that squeezes
   *  it is measured along that line. */
  private vatCentre = { x: 0, z: 0 };
  /** Door direction (= the clone's facing) — the line's heading. */
  private vatFacing = 0;
  /** Seals the vat behind the clone (door shut, then refill). Armed when the
   *  clone enters the tube; fires exactly once — the moment the clone is
   *  clear of the door's sweep, or at once when the cycle is abandoned — so a
   *  vat is never left open and dry. */
  private vatOnClear: (() => void) | null = null;
  /** Where this walk-out ends (metres from the axis): VAT_EXIT_ALONG unless
   *  a wall or furniture cuts the path short (vatFreeExitAlong). */
  private vatExitAlong = 0;
  /** RELAX: seconds in, and the squeeze / height it eases out from. */
  private vatRelaxT = 0;
  private vatRelaxFrom = { horizontal: 1, vertical: 1, y: 0 };
  private readonly VAT_RELAX_TIME = 0.4;
  /** 🧬 performance.now() when the clone left the vat and its colours began
   *  coming back; -1 when no fade is running (in the vat it is held fully
   *  pale). Wall-clock, not accumulated frame time: the fade runs its 30 s
   *  even while update() is gated off (station view, a hidden tab). */
  private pallorFrom = -1;
  /** 🦊 Since the vat last spawned this fox, and until it stands clear of
   *  the door at its own size (_holdShapeInVat). */
  private shapeHeldTillClear = false;
  /** WAIT_CLEAR / ORPHANED: seconds between tries for somewhere to step out to. */
  private readonly VAT_WAIT_RETRY = 0.5;
  /** WAIT_CLEAR: where on the door path the clone is held (to look from). */
  private vatWaitFrom = 0;
  /** Seconds spent in HOLD — watchdog releases a stranded clone (a vat
   *  animation that never calls walkOutOfVat must not soft-lock input). */
  private vatHoldTimer = 0;
  private readonly VAT_HOLD_TIMEOUT = 15;
  /** Deliberate first steps — slower than SPEED so the reveal reads. */
  private readonly VAT_WALK_SPEED = 1.6;

  // ── FINE stuck watchdog (E3 review F2) ─────────────────────────────────────
  /** Seconds without positional progress while in a FINE phase. */
  private fineStuckTimer = 0;
  /** Last frame's position — progress baseline for the watchdog. */
  private fineLastPos = { x: 0, z: 0 };
  /** No progress for this long in any FINE phase → give up (belt-and-braces). */
  private readonly FINE_STUCK_TIME = 1.5;
  /** Per-frame movement below this counts as "no progress". */
  private readonly FINE_STUCK_EPS = 0.005;
  /** Where the walk along a path last got on, and the seconds since. */
  private walkLastPos = { x: 0, z: 0 };
  private walkStuckTimer = 0;
  /** No headway along a path for this long → give up. Longer than a device
   *  approach takes to settle for where it is (_updateWaypoint). */
  private readonly WALK_STUCK_TIME = 2;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.character = new VoxelCharacter(scene);
    this.mesh = this.character.masterGroup;
    this.mesh.position.set(0, 0, 1.5);
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Request the player to navigate to a world-space destination (x, z).
   * Computes an A* path and switches to WAYPOINT mode.
   * While seated, the player stands up first and then continues the route.
   * No-ops when the destination is unreachable.
   */
  navigateTo(targetX: number, targetZ: number): void {
    // Mid adapter transit: fully scripted, room being swapped — swallow.
    if (this._inAdapterTransit()) return;
    // 🏊‍♂️ Mid dive arc / climb-out / 🌉 bridge walk (short scripted pool
    // moves) — swallow, same rule.
    if (this._inScriptedPoolMove()) return;
    // Engaged on a device: ask the focus controller to let go; the deferred
    // destination resumes when the release ease completes (releaseDevice).
    if (this.devicePhase === "ENGAGED") {
      this.pendingDest = { x: targetX, z: targetZ };
      this.pendingSeat = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      this.deviceHooks?.requestRelease();
      return;
    }
    // Mid door walk-through: defer until the scripted RETURN leg finishes.
    if (
      this.doorPhase === "THROUGH" ||
      this.doorPhase === "PEEK" ||
      this.doorPhase === "RETURN"
    ) {
      this.pendingDest = { x: targetX, z: targetZ };
      this.pendingSeat = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      if (this.doorPhase !== "RETURN") this._beginDoorReturn();
      return;
    }
    // 🏊 Free swim: in-basin targets are a straight swim; out-of-basin targets
    // climb out at the nearest edge first, then resume the walk.
    if (this.swimMode) {
      // 🏊 Shape-aware, not the basin RECTANGLE: the beach river's band bends
      // away from its own bounding box, and a rect test would swim someone
      // toward the dry sand at a bend.
      if (poolWaterContains(FURNITURE, targetX, targetZ)) {
        this.swimTo(targetX, targetZ);
      } else {
        this.pendingDest = { x: targetX, z: targetZ };
        this.pendingSeat = null;
        this.pendingDoor = null;
        this.pendingDevice = null;
        this._beginClimbOut(targetX, targetZ);
      }
      return;
    }
    // Door/device approaches not yet committed: abandon them and re-route.
    this._abortDoorApproach();
    this._cancelDeviceApproach();

    if (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") {
      this.pendingDest = { x: targetX, z: targetZ };
      this.pendingSeat = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      this._beginStandUp();
      return;
    }
    if (this.sitPhase === "STAND_UP") {
      // Re-target while standing: just swap the deferred destination.
      this.pendingDest = { x: targetX, z: targetZ };
      this.pendingSeat = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      return;
    }
    this._cancelSit();

    const pos = this.mesh.position;
    const path = planWalk(pos, floorSpot(targetX, targetZ));
    if (path.length === 0) {
      // Unreachable — but any door/sit approach cancelled above left its
      // waypoint path behind: stop rather than keep walking a route whose
      // purpose no longer exists.
      this._clearPath();
      return;
    }

    this._setPath(path);
    this.navMode = "WAYPOINT";

    // Replace reticle at the final destination
    if (this.reticle) {
      this.reticle.remove();
      this.reticle = null;
    }
    const last = path[path.length - 1];
    this.reticle = new WaypointReticle(this.scene, last.x, last.z);
  }

  /**
   * Request the player to sit on a seat: A*-walk to the seat's front point,
   * turn back-to-the-chair, and slide down onto it. While already seated on
   * another seat, stands up first and then walks over.
   */
  navigateToSeat(seat: Seat): void {
    // Mid adapter transit: fully scripted, room being swapped — swallow.
    if (this._inAdapterTransit()) return;
    // 🏊‍♂️ Mid dive arc / climb-out / 🌉 bridge walk (short scripted pool
    // moves) — swallow, same rule.
    if (this._inScriptedPoolMove()) return;
    // Engaged on a device: release the focus first, then walk over and sit.
    if (this.devicePhase === "ENGAGED") {
      this.pendingSeat = seat;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      this.deviceHooks?.requestRelease();
      return;
    }
    // Mid door walk-through: defer until the scripted RETURN leg finishes.
    if (
      this.doorPhase === "THROUGH" ||
      this.doorPhase === "PEEK" ||
      this.doorPhase === "RETURN"
    ) {
      this.pendingSeat = seat;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      if (this.doorPhase !== "RETURN") this._beginDoorReturn();
      return;
    }
    // Door/device approaches not yet committed: abandon them and re-route.
    this._abortDoorApproach();
    this._cancelDeviceApproach();

    // 🏊 Free swim: another water seat is just a spot to swim to; any other
    // seat means climbing out at the nearest edge first.
    if (this.swimMode) {
      if (seat.swim) {
        this.swimTo(seat.sit.x, seat.sit.z);
        return;
      }
      this.pendingSeat = seat;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      this._beginClimbOut(seat.front.x, seat.front.z);
      return;
    }

    // 🏊‍♂️ High dive: seated on the board and clicking a swim seat of the SAME
    // pool item → launch off the tip in a parabolic arc instead of climbing
    // down and wading in. (Seat ids are `${itemId}:${n}` — compare the prefix.)
    const itemOf = (id: string) => id.slice(0, id.lastIndexOf(":"));
    if (
      this.sitPhase === "SEATED" &&
      this.sitTarget?.dive &&
      seat.swim &&
      itemOf(this.sitTarget.id) === itemOf(seat.id)
    ) {
      this._beginDive(seat);
      return;
    }

    if (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") {
      if (this.sitTarget && this.sitTarget.id === seat.id) return; // already here
      this.pendingSeat = seat;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      this._beginStandUp();
      return;
    }
    if (this.sitPhase === "STAND_UP") {
      this.pendingSeat = seat;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.pendingDevice = null;
      return;
    }

    this._clearPath();
    this.sitTarget = seat;
    this.sitPhase = "APPROACH";
    this.navMode = "WAYPOINT";

    const pos = this.mesh.position;
    // May legitimately return an empty path when we're already standing on
    // the front cell — the APPROACH handler falls straight through to FINE.
    this._setPath(planWalk(pos, seat.front));

    this.reticle = new WaypointReticle(this.scene, seat.front.x, seat.front.z);
  }

  /**
   * Request a door walk-through: A*-walk to the door's front point, face it,
   * ask it to open (via hooks), step through, peek, and come back. While
   * seated the player stands up first; while already mid walk-through the
   * request is deferred until the current sequence returns inside.
   */
  navigateToDoor(door: DoorTarget, hooks: DoorSequenceHooks): void {
    // Mid adapter transit: fully scripted, room being swapped — swallow.
    if (this._inAdapterTransit()) return;
    // 🏊‍♂️ Mid dive arc / climb-out / 🌉 bridge walk (short scripted pool
    // moves) — swallow, same rule.
    if (this._inScriptedPoolMove()) return;
    // 🏊 Free swim: climb out at the edge nearest the door, then head over.
    if (this.swimMode) {
      this.pendingDoor = { door, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDevice = null;
      this._beginClimbOut(door.front.x, door.front.z);
      return;
    }
    // Engaged on a device: release the focus first, then walk to the door.
    if (this.devicePhase === "ENGAGED") {
      this.pendingDoor = { door, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDevice = null;
      this.deviceHooks?.requestRelease();
      return;
    }
    if (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") {
      this.pendingDoor = { door, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDevice = null;
      this._beginStandUp();
      return;
    }
    if (this.sitPhase === "STAND_UP") {
      // Re-target while standing: just swap the deferred action.
      this.pendingDoor = { door, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDevice = null;
      return;
    }
    // Same door already in progress → no-op. (Except during RETURN: a
    // re-click on the same door defers below and queues a fresh walk-through
    // that the RETURN-completion resume path picks up.)
    if (
      this.doorPhase !== "NONE" &&
      this.doorPhase !== "RETURN" &&
      this.doorTarget &&
      this.doorTarget.id === door.id
    )
      return;
    // Mid walk-through of a different door: return inside first, then go.
    if (
      this.doorPhase === "THROUGH" ||
      this.doorPhase === "PEEK" ||
      this.doorPhase === "RETURN"
    ) {
      this.pendingDoor = { door, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDevice = null;
      if (this.doorPhase !== "RETURN") this._beginDoorReturn();
      return;
    }

    this._abortDoorApproach();
    this._cancelDeviceApproach();
    this._cancelSit();
    this._clearPath();

    this.doorSeq++;
    this.doorTarget = door;
    this.doorHooks = hooks;
    this.doorPhase = "APPROACH";
    this.navMode = "WAYPOINT";

    const pos = this.mesh.position;
    // May legitimately return an empty path when we're already standing on
    // the front cell — the APPROACH handler falls straight through to FINE.
    this._setPath(planWalk(pos, door.front));

    this.reticle = new WaypointReticle(this.scene, door.front.x, door.front.z);
  }

  /**
   * Request a device focus (#33 D0): A*-walk to the device's front point,
   * fine-step onto it, turn TOWARD the device, and fire hooks.onArrived()
   * exactly once (the DeviceFocusController takes the camera from there).
   * A device built into the seat currently occupied can focus in place; other
   * devices make the player stand first. Mid door walk-through the request
   * defers until RETURN; an engaged device is released before re-routing.
   */
  navigateToDevice(device: DeviceTarget, hooks: DeviceFocusHooks): void {
    // Mid adapter transit: fully scripted, room being swapped — swallow.
    if (this._inAdapterTransit()) return;
    // 🏊‍♂️ Mid dive arc / climb-out / 🌉 bridge walk (short scripted pool
    // moves) — swallow, same rule.
    if (this._inScriptedPoolMove()) return;
    // Already engaged on this exact device → nothing to do.
    if (
      this.devicePhase === "ENGAGED" &&
      this.deviceTarget &&
      this.deviceTarget.id === device.id
    )
      return;
    // A built-in device can be operated from its matching seat. Keep both
    // state machines live: device focus owns input/camera while the seat keeps
    // the local and networked avatar in its seated pose.
    if (this.sitPhase === "SEATED" && this.sitTarget) {
      const separator = this.sitTarget.id.lastIndexOf(":");
      const seatItemId =
        separator >= 0 ? this.sitTarget.id.slice(0, separator) : "";
      if (seatItemId === device.id) {
        this._abortDoorApproach();
        this._cancelDeviceApproach();
        this._clearPath();
        this.pendingDevice = null;
        this.pendingSeat = null;
        this.pendingDest = null;
        this.pendingDoor = null;
        this.deviceTarget = device;
        this.deviceHooks = hooks;
        this.devicePhase = "ENGAGED";
        this.navMode = "MANUAL";
        hooks.onArrived();
        return;
      }
    }
    // 🏊 Free swim: climb out at the edge nearest the device, then walk over.
    if (this.swimMode) {
      this.pendingDevice = { device, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDoor = null;
      this._beginClimbOut(device.front.x, device.front.z);
      return;
    }
    // Engaged on a different device: release the focus first, then walk over.
    if (this.devicePhase === "ENGAGED") {
      this.pendingDevice = { device, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDoor = null;
      this.deviceHooks?.requestRelease();
      return;
    }
    // Mid door walk-through: defer until the scripted RETURN leg finishes.
    if (
      this.doorPhase === "THROUGH" ||
      this.doorPhase === "PEEK" ||
      this.doorPhase === "RETURN"
    ) {
      this.pendingDevice = { device, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDoor = null;
      if (this.doorPhase !== "RETURN") this._beginDoorReturn();
      return;
    }
    if (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") {
      this.pendingDevice = { device, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDoor = null;
      this._beginStandUp();
      return;
    }
    if (this.sitPhase === "STAND_UP") {
      // Re-target while standing: just swap the deferred action.
      this.pendingDevice = { device, hooks };
      this.pendingSeat = null;
      this.pendingDest = null;
      this.pendingDoor = null;
      return;
    }
    // Same device already being approached: adopt the caller's fresh hooks
    // (a re-click bumps the controller's deviceSeq — keeping the old closure
    // would make onArrived fire with a stale token and strand the avatar
    // ENGAGED with no camera) and keep walking.
    if (
      this.devicePhase !== "NONE" &&
      this.deviceTarget &&
      this.deviceTarget.id === device.id
    ) {
      this.deviceHooks = hooks;
      return;
    }

    this._abortDoorApproach();
    this._cancelDeviceApproach();
    this._cancelSit();
    this._clearPath();

    this.deviceTarget = device;
    this.deviceHooks = hooks;
    this.devicePhase = "APPROACH";
    this.navMode = "WAYPOINT";

    const pos = this.mesh.position;
    // May legitimately return an empty path when we're already standing on
    // the front cell — the APPROACH handler falls straight through to FINE.
    this._setPath(planWalk(pos, device.front));

    this.reticle = new WaypointReticle(
      this.scene,
      device.front.x,
      device.front.z,
    );
  }

  /**
   * Called by the DeviceFocusController when its release ease completes (or
   * on a force-release, or when it must decline an arrival). Clears any
   * device engagement/approach and resumes whatever interrupted it.
   */
  releaseDevice(): void {
    if (this.devicePhase === "NONE") return;
    if (this.devicePhase !== "ENGAGED") {
      // Approach never engaged — just abandon it (no pendings to resume:
      // anything that queued a pending also left APPROACH/FINE/TURN).
      this._cancelDeviceApproach();
      return;
    }
    this.devicePhase = "NONE";
    this.deviceTarget = null;
    this.deviceHooks = null;
    this.navMode = "MANUAL";

    // Resume whatever interrupted the engagement.
    if (this.pendingDevice) {
      const next = this.pendingDevice;
      this.pendingDevice = null;
      this.navigateToDevice(next.device, next.hooks);
    } else if (this.pendingDoor) {
      const next = this.pendingDoor;
      this.pendingDoor = null;
      this.navigateToDoor(next.door, next.hooks);
    } else if (this.pendingSeat) {
      const next = this.pendingSeat;
      this.pendingSeat = null;
      this.navigateToSeat(next);
    } else if (this.pendingDest) {
      const dest = this.pendingDest;
      this.pendingDest = null;
      this.navigateTo(dest.x, dest.z);
    }
  }

  /** Current device-focus phase (debug/verification handle). */
  getDevicePhase(): DevicePhase {
    return this.devicePhase;
  }

  /** Is the player still on the way to the device that they were sent to with
   *  these hooks, or at it? */
  isBoundFor(hooks: DeviceFocusHooks): boolean {
    return this.deviceHooks === hooks || this.pendingDevice?.hooks === hooks;
  }

  /**
   * 👁️ #328: where first person looks on the way to something that was
   * clicked, or null when on the way to nothing: at the device or the seat
   * while walking over; then, as the avatar turns its back to the chair to
   * sit, out the way the chair faces. `heading` follows the first-person
   * look's convention (radians), `ease` is the turn's time constant in
   * seconds: sitting down takes half a second and the turn is done by then.
   */
  getApproachLook(): { heading: number; ease: number } | null {
    const seat = this.sitTarget;
    if (seat && !seat.swim) {
      if (this.sitPhase === "TURN" || this.sitPhase === "SIT_DOWN") return { heading: seat.faceAngle, ease: 0.12 };
      if (this.sitPhase === "APPROACH" || this.sitPhase === "FINE") return { heading: this._headingTo(seat.sit, seat.faceAngle), ease: 0.25 };
      return null;
    }
    const device = this.deviceTarget;
    if (!device || this.devicePhase === "NONE" || this.devicePhase === "ENGAGED") return null;
    return { heading: this._headingTo(device.anchor, device.faceAngle), ease: 0.25 };
  }

  /** The heading from here to `at`, or `close` when standing right by it. */
  private _headingTo(at: { x: number; z: number }, close: number): number {
    const dx = at.x - this.mesh.position.x;
    const dz = at.z - this.mesh.position.z;
    return Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, dz) : close;
  }

  /**
   * Update player movement and character animation for the current frame.
   */
  update(deltaTime: number, inputManager: InputManager): void {
    const dir = inputManager.getMoveDirection();
    const manualInput = dir.x !== 0 || dir.z !== 0;

    // 🧬 A clone released short of the door's sweep seals its vat as soon as
    // it has walked clear (normally the walk-out itself does this), and a
    // fresh clone's colours ease back from the pallor grey.
    this._sealVatWhenClear();
    this._updatePallor();
    this._holdShapeInVat();

    // ── 🧬 Clone-vat spawn choreography: fully scripted (HOLD inside the
    //    tube while it drains/opens, then the straight walk-out). Input is
    //    swallowed like the adapter transit; control returns to MANUAL when
    //    the walk-out completes (or the HOLD watchdog releases it).
    if (this.vatPhase !== "NONE") {
      this._updateVatPhase(deltaTime);
      this.character.update();
      const vpos = this.mesh.position;
      updateDebugHUD("position", `${vpos.x.toFixed(1)}, ${vpos.z.toFixed(1)}`);
      updateDebugHUD("navmode", `VAT:${this.vatPhase}`);
      return;
    }

    // ── WASD always overrides navigation & sitting ──────────────────────────
    // (Outside the room — THROUGH/PEEK/RETURN — it triggers/awaits the
    //  scripted RETURN leg instead, so MANUAL never runs out there.)
    if (manualInput) {
      if (this.devicePhase === "ENGAGED") {
        // Swallow movement; ask the focus controller to let go (repeat calls
        // while the release ease runs are no-ops). Movement resumes as soon
        // as the controller calls releaseDevice(). Deferred actions drop —
        // WASD means "give me back control", same as the door RETURN rule.
        this.pendingDoor = null;
        this.pendingDest = null;
        this.pendingSeat = null;
        this.pendingDevice = null;
        this.deviceHooks?.requestRelease();
      } else if (this.doorPhase === "THROUGH" || this.doorPhase === "PEEK") {
        // Head back inside; input resumes once RETURN completes.
        this.pendingDoor = null;
        this.pendingDest = null;
        this.pendingSeat = null;
        this.pendingDevice = null;
        this._beginDoorReturn();
      } else if (
        this.doorPhase === "RETURN" ||
        this._inAdapterTransit() ||
        this._inScriptedPoolMove()
      ) {
        // Scripted return / adapter transit / 🏊‍♂️ dive arc in progress —
        // swallow input, drop deferred actions. (During ADAPTER_*/ARRIVE_* the
        // room under the avatar may be mid-swap; MANUAL must never run out
        // there. The dive lands in <1 s and control returns at the water.)
        this.pendingDoor = null;
        this.pendingDest = null;
        this.pendingSeat = null;
        this.pendingDevice = null;
      } else {
        // Door APPROACH / FINE / WAIT_OPEN and device APPROACH / FINE / TURN
        // (all safely inside the room, nothing engaged yet) — abort.
        if (this.doorPhase !== "NONE") this._abortDoorApproach();
        if (this.devicePhase !== "NONE") this._cancelDeviceApproach();
        if (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") {
          // Stand up at the chair front first; movement resumes right after.
          this.pendingDest = null;
          this.pendingSeat = null;
          this.pendingDoor = null;
          this.pendingDevice = null;
          this._beginStandUp();
        } else if (this.sitPhase !== "STAND_UP") {
          this.navMode = "MANUAL";
          this._clearPath();
          this._cancelSit();
        }
      }
    }

    if (this.doorPhase !== "NONE" && this.doorPhase !== "APPROACH") {
      // FINE / WAIT_OPEN / THROUGH / PEEK / RETURN are door-driven.
      // (Door APPROACH reuses the regular waypoint follower below.)
      this._updateDoorPhase(deltaTime);
    } else if (this.devicePhase !== "NONE" && this.devicePhase !== "APPROACH") {
      // FINE / TURN / ENGAGED are device-driven.
      // (Device APPROACH reuses the regular waypoint follower below.)
      this._updateDevicePhase(deltaTime);
    } else {
      switch (this.sitPhase) {
        case "FINE":
          this._updateFineApproach(deltaTime);
          break;
        case "TURN":
          this._updateTurn(deltaTime);
          break;
        case "SIT_DOWN":
          this._updateSitDown(deltaTime);
          break;
        case "SEATED":
          this._updateSeated();
          break;
        case "STAND_UP":
          this._updateStandUp(deltaTime);
          break;
        case "DIVE":
          this._updateDive(deltaTime);
          break;
        case "CLIMB_OUT":
          this._updateClimbOut(deltaTime);
          break;
        case "BRIDGE_IN":
        case "BRIDGE_OUT":
          this._updateBridgeWalk(deltaTime);
          break;
        default:
          if (this.navMode === "MANUAL") {
            this._updateManual(deltaTime, dir);
          } else {
            this._updateWaypoint(deltaTime);
          }
      }
    }

    // FINE stuck watchdog (E3 review F2): runs AFTER the phase updates so it
    // compares post-move positions.
    this._updateFineWatchdog(deltaTime);
    this._updateWalkWatchdog(deltaTime);

    // Animate the reticle if active
    if (this.reticle) {
      this.reticle.update(deltaTime);
    }

    // Advance the character's own animation clock
    this.character.update();

    // Push the HUD
    const pos = this.mesh.position;
    updateDebugHUD("position", `${pos.x.toFixed(1)}, ${pos.z.toFixed(1)}`);
    updateDebugHUD(
      "navmode",
      this.doorPhase !== "NONE"
        ? `DOOR:${this.doorPhase}`
        : this.devicePhase !== "NONE"
          ? `DEVICE:${this.devicePhase}`
          : this.sitPhase !== "NONE"
            ? this.sitPhase
            : this.navMode,
    );
  }

  /**
   * 🔭 The room's walkable SHAPE changed (a cupola set or cleared): step out
   * of a corner that is glass now, then replan any walk across the new grid.
   * Left alone mid door walk-through or seated — both are already off the
   * open floor on purpose.
   */
  public onWalkShapeChanged(): void {
    if (this.getActiveDoorId() === null && this.getSeatedSeatId() === null) {
      const p = this.mesh.position;
      const onFloor = clampToRoomWalk(p.x, p.z);
      p.x = onFloor.x;
      p.z = onFloor.z;
    }
    this.onObstaclesChanged();
  }

  /**
   * 📐 The room is measured from another middle now (World.followRoomShift):
   * every place this player has in mind moves along, so that sitting, a walk
   * to a device or through a tube, or a dive goes on as if nothing happened.
   * The door of a walk-through moves in place (doors.ts).
   */
  public shiftBy(by: RoomShift): void {
    const spot = <T extends { x: number; z: number }>(at: T): T => movedSpot(at, by);
    this.mesh.position.x += by.x;
    this.mesh.position.z += by.z;
    this.reticle?.shiftBy(by);
    this.waypointPath = this.waypointPath.map(spot);
    this.adapterOutPath = this.adapterOutPath.map(spot);
    this.vestibuleTrail = this.vestibuleTrail.map(spot);
    this.vatCentre = spot(this.vatCentre);
    this.fineLastPos = spot(this.fineLastPos);
    for (const key of ["sitSlideFrom", "diveFrom", "climbFrom"] as const) {
      const at = this[key];
      if (at) this[key] = spot(at);
    }
    for (const key of ["climbTo", "pendingDest", "adapterOutTarget"] as const) {
      const at = this[key];
      if (at) this[key] = spot(at);
    }
    for (const key of ["sitTarget", "pendingSeat"] as const) {
      const seat = this[key];
      if (seat) this[key] = movedSeat(seat, by);
    }
    if (this.deviceTarget) this.deviceTarget = movedDevice(this.deviceTarget, by);
    if (this.pendingDevice) this.pendingDevice.device = movedDevice(this.pendingDevice.device, by);
  }

  /** 🚪 The floor is another one: a walk to a door that stops at a place of its
   *  own before it (World.requestDoorWalkthrough) gets a new one there. */
  public reaimDoorWalks(standBefore: (door: DoorTarget) => { x: number; z: number }): void {
    for (const walk of [this.doorTarget, this.pendingDoor?.door]) {
      const door = walk && findDoor(walk.id);
      if (door && walk !== door) walk.front = standBefore(door);
    }
  }

  /** Returns the player's current world-space position. */
  getPosition(): THREE.Vector3 {
    return this.mesh.position.clone();
  }

  /**
   * Seat id currently occupied (SEATED, or mid SIT_DOWN slide), or null.
   * E3 of #25: the room editor uses it to detect "picking up the item I'm
   * sitting on" (seat ids are `${itemId}:${templateIndex}`).
   */
  public getSeatedSeatId(): string | null {
    return (this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN") &&
      this.sitTarget
      ? this.sitTarget.id
      : null;
  }

  /**
   * #63: true once the avatar is on (or sliding onto) a seat, so the movement
   * tick can broadcast a seated flag and peers render the seated pose instead of
   * an idle stand at the chair.
   */
  public isSeated(): boolean {
    return this.sitPhase === "SEATED" || this.sitPhase === "SIT_DOWN";
  }

  /**
   * #63: the seated world facing (seat.faceAngle — avatar's BACK to the backrest)
   * to broadcast so peers orient the sit pose correctly. 0 when not seated.
   */
  public getSeatedFacing(): number {
    return this.isSeated() && this.sitTarget ? this.sitTarget.faceAngle : 0;
  }

  /**
   * 🛏️ true while the occupied seat is a lie-down berth (bunk bed) — the
   * movement tick broadcasts it (flags bit2) so peers render the 'sleep'
   * pose instead of 'sit_chair'.
   */
  public isLying(): boolean {
    return this.isSeated() && this.sitTarget !== null && this.sitTarget.lie;
  }

  /**
   * 🏊 true while on (or sliding onto) a pool swim seat — the movement tick
   * broadcasts it (flags bit4) so peers render the 'swim' pose at POOL_SWIM_Y.
   */
  public isSwimming(): boolean {
    return (
      this.swimMode ||
      (this.isSeated() && this.sitTarget !== null && this.sitTarget.swim)
    );
  }

  /** 🏊 true while in FREE-SWIM mode (open movement inside the pool basin). */
  public isFreeSwimming(): boolean {
    return this.swimMode;
  }

  /**
   * 🏊‍♂️ true while mid dive arc — the movement tick broadcasts it (flags
   * bit5); peers replay the same parabola locally (the tick carries no y).
   * Note isSeated() is false during DIVE, so bit1 stays clear on the wire and
   * getSeatedSeatId() returns null (the editor's evict gate never fires).
   */
  public isDiving(): boolean {
    return this.sitPhase === "DIVE";
  }

  /** 🏊‍♂️ Arc heading while diving (packed into the tick yaw field). */
  public getDiveFacing(): number {
    return this.logicalAngle;
  }

  /** 🤖 Current logical heading (atan2(nx,nz) convention) — the waiter bot
   *  uses it to tell a fox walking UP TO the tray from one passing by. */
  public getFacing(): number {
    return this.logicalAngle;
  }

  /** 🏋️ Turn the standing fox to face a world point (follow-the-coach: the
   *  class faces its coach) — snapped to the same 8-way facings walking uses.
   *  The per-frame idle setState picks the new angle up immediately. */
  public faceToward(x: number, z: number): void {
    const p = this.mesh.position;
    this.logicalAngle = snapTo8Ways(Math.atan2(x - p.x, z - p.z));
  }

  /** 🧭 Q / E in the room view: turn the standing fox one 8-way facing in
   *  place, left (dir 1) or right (dir -1). Only while simply standing, so a
   *  walk, a seat or a door in progress keeps its own facing. Returns whether
   *  it turned. */
  public turnInPlace(dir: 1 | -1): boolean {
    if (!this.isStandingIdle()) return false;
    this.logicalAngle = snapTo8Ways(this.logicalAngle + dir * SNAP_INCREMENT);
    return true;
  }

  /** 🏋️ Follow-the-coach pose passthrough (see VoxelCharacter.setWorkoutPose). */
  public setWorkoutPose(pose: WorkoutPose | null): void {
    this.character.setWorkoutPose(pose);
  }

  /** 🏋️ Simply standing — the follow-the-coach gate. The idle ANIMATION alone
   *  isn't enough: seat turn/fine-approach, device engagement, door waits and
   *  the vat exit all show it too, and an escort walk from any of those would
   *  cancel the action. So: idle pose AND no interaction in flight. */
  public isStandingIdle(): boolean {
    return (
      this.character.getState() === "idle" &&
      this.sitPhase === "NONE" &&
      this.vatPhase === "NONE" &&
      this.deviceTarget === null &&
      this.doorTarget === null &&
      this.adapterOutTarget === null &&
      this.pendingDest === null
    );
  }

  /** 🍹 Waiter-bot serve: drive the fox's drink-hold arm pose (0 = reach
   *  forward, 1 = raised to the muzzle; null = release). */
  public setDrinkHold(raise: number | null): void {
    this.character.setDrinkHold(raise);
  }

  /** 🍅 The fox eats something out of its paw (snack.ts). */
  public eat(kind: SnackKind): void {
    this.character.eat(kind);
  }

  /** ✋ The fox has this in its arms from now on, or nothing (armsUI.ts). */
  public hold(held: HeldView | null): void {
    this.character.hold(held);
  }

  /** 🎒 The fox has a backpack on with this at its top, or none (backpack.ts). */
  /** 🧵 What the fox wears from now on (garment.ts). */
  public wearClothes(garment: Garment | null): void {
    this.character.wearClothes(garment);
  }

  public wearPack(look: PackLook | null): void {
    this.character.wearPack(look);
  }

  /** 👩‍🚀 The space suit that the fox is in from now on, or none (suitBuild.ts). */
  public wearSuit(parts: SuitOn | null): void {
    this.character.wearSuit(parts);
  }
  /** 📻 What the phone on its chest shows. */
  public showRadio(radio: ChestRadio): void {
    this.character.showRadio(radio);
  }

  /** 📞 On a phone call: the fox holds a phone to its ear (callCard.ts). */
  public setPhoneToEar(on: boolean): void {
    this.character.setPhoneToEar(on);
  }

  /** 🍹 World position of the fox's right paw — the drink rides in it. */
  public getPawWorldPos(target: THREE.Vector3): THREE.Vector3 {
    return this.character.getPawWorldPos(target);
  }

  /**
   * 🛏️ The occupied seat's root elevation (BUNK_TOP_Y for the top bunk,
   * BUNK_BOTTOM_Y for the bottom, 0 for every floor-level seat) — the tick
   * quantizes it to an "elevated" bit (flags bit3) for peers.
   */
  public getSeatedY(): number {
    return this.isSeated() && this.sitTarget ? this.sitTarget.sitY : 0;
  }

  /**
   * 👁️ Eye height ABOVE the mesh root, for the first-person camera.
   *
   * Not a constant, because the rig's head is not at a fixed height above the
   * root: each pose sets its own rootY (voxelCharacter STATES) and the whole
   * skeleton hangs off it, so a seated fox's head is (STAND_ROOT_Y − poseRootY)
   * lower than a standing one's. zoom.ts used a flat 1.25, which was invisible
   * only while every chair sat at mesh y 0 — the two errors cancelled. Now that
   * chairs carry a real sitY the camera would float ~0.6 m above the head, so
   * the offset has to track the pose the way the rig does.
   *
   * Seats that use a different pose get its drop: `lie` (bunks) uses 'sleep',
   * `swim` uses 'swim'. The dive pose is transient and keeps the standing eye.
   */
  public getEyeOffset(): number {
    if (!this.isSeated() || !this.sitTarget) return STAND_EYE_OFFSET;
    const pose = this.sitTarget.swim ? 'swim' : this.sitTarget.lie ? 'sleep' : 'sit_chair';
    return STAND_EYE_OFFSET - (STAND_ROOT_Y - POSE_ROOT_Y[pose]);
  }

  /**
   * Public eviction wrapping the stand-up path (E3 of #25): the room editor
   * calls it before carrying the item the local player is sitting on. Any
   * deferred action is dropped — the sit is over, nothing should resume —
   * and control returns to MANUAL once the stand-up slide completes.
   */
  public evictFromSeat(): void {
    if (this.sitPhase !== "SEATED" && this.sitPhase !== "SIT_DOWN") return;
    this.pendingDest = null;
    this.pendingSeat = null;
    this.pendingDoor = null;
    this.pendingDevice = null;
    this._beginStandUp();
  }

  /**
   * FINE stuck watchdog (E3 review F2, belt-and-braces): every FINE phase
   * (seat / door / device) drives toward an EXACT front point with collision
   * ON and a 0.06 arrival tolerance. The placement gate's stand-point check
   * keeps PROTECTED fronts clear, but the moved item's OWN rebaked fronts
   * are never validated and computeFront's nearest-walkable fallback can
   * pick a cell that is grid-walkable yet physically pinched by inflated
   * AABBs — a wedge that would otherwise idle-walk forever. No positional
   * progress for FINE_STUCK_TIME while in any FINE phase → abandon the
   * approach, back to MANUAL, with a hint.
   */
  private _updateFineWatchdog(deltaTime: number): void {
    const inFine =
      this.sitPhase === "FINE" ||
      this.doorPhase === "FINE" ||
      this.devicePhase === "FINE";
    const pos = this.mesh.position;
    if (!inFine) {
      this.fineStuckTimer = 0;
      this.fineLastPos.x = pos.x;
      this.fineLastPos.z = pos.z;
      return;
    }
    const moved = Math.hypot(
      pos.x - this.fineLastPos.x,
      pos.z - this.fineLastPos.z,
    );
    this.fineLastPos.x = pos.x;
    this.fineLastPos.z = pos.z;
    if (moved > this.FINE_STUCK_EPS) {
      this.fineStuckTimer = 0;
      return;
    }
    this.fineStuckTimer += deltaTime;
    if (this.fineStuckTimer < this.FINE_STUCK_TIME) return;
    this.fineStuckTimer = 0;
    this._giveUpWalk();
  }

  /**
   * 🧱 The same for the walk along a path. A path keeps a leg the body can't
   * take only where furniture leaves no other way (planWalk); there the walk
   * gets as near as it can, and would push at the furniture for good.
   */
  private _updateWalkWatchdog(deltaTime: number): void {
    const pos = this.mesh.position;
    const walking =
      this.navMode === "WAYPOINT" && this.waypointPath.length > 0 && !this.swimMode;
    if (!walking || Math.hypot(pos.x - this.walkLastPos.x, pos.z - this.walkLastPos.z) > 0.1) {
      this.walkStuckTimer = 0;
      this.walkLastPos.x = pos.x;
      this.walkLastPos.z = pos.z;
      return;
    }
    this.walkStuckTimer += deltaTime;
    if (this.walkStuckTimer < this.WALK_STUCK_TIME) return;
    this.walkStuckTimer = 0;
    this._giveUpWalk();
  }

  /** Wedged — abandon whichever approach is under way (at most one of these
   *  is non-NONE; the cancel helpers no-op for the others). */
  private _giveUpWalk(): void {
    this._abortDoorApproach();
    this._cancelDeviceApproach();
    this._cancelSit();
    this._clearPath();
    this.navMode = "MANUAL";
    showHint("Can't reach that spot.");
  }

  /*
   * E4 remote-apply hazards (recorded for the sync slice — review F4).
   * When a REMOTE furniture move arrives via the Yjs observer and is applied
   * through this same rebuild pipeline, onObstaclesChanged as written is NOT
   * sufficient:
   *  (a) it must no-op/defer while the local player is on a scripted
   *      outside-the-room leg (door THROUGH/PEEK/RETURN, and any future
   *      ADAPTER_* vestibule phases) — those legs ignore the grid by design,
   *      and replanning mid-leg would yank the avatar through geometry;
   *      defer the reconcile until the RETURN leg completes.
   *  (b) a remote move of a device the local player is FOCUSED on (or
   *      PREPARING toward) needs a deviceFocus force-release or camera
   *      re-anchor — the eye/anchor this session's controller holds were
   *      baked in world space and went stale the moment the item moved.
   *  (c) a remote-seated player must be evicted at COMMIT time by the
   *      observer (evictFromSeat before applying the move, stand-up to the
   *      PRE-move front point) — the local pickup-time eviction in
   *      editMode.beginCarry only covers the editing client.
   *  (d) a REMOTE removal can land while a pending seat or device is parked
   *      across ENGAGED-release/STAND_UP. onObstaclesChanged drops one whose
   *      target id matches the item, or the player would walk over and sit on
   *      air where the chair used to be.
   */

  /**
   * The furniture layout just changed under our feet (E3 of #25 — a move was
   * committed: OBSTACLES rebuilt, walkable grid rebaked, SEATS/DEVICES
   * rederived). Reconcile navigation state with the new layout:
   *
   *  - a seat approach (APPROACH/FINE/TURN) whose seat belongs to the moved
   *    item is cancelled — its derived Seat entry was rebaked, the held
   *    reference points at the OLD world pose;
   *  - a device approach (APPROACH/FINE/TURN) to the moved item is cancelled
   *    for the same reason (the DeviceTarget's front/eye/anchor were rebaked
   *    in world space — the #33 review's exact coordination point);
   *  - a door approach is never target-cancelled here — doors cannot move in
   *    E3 and the connectivity gate guarantees enabled door fronts stay
   *    reachable — but its APPROACH leg is replanned like any other path;
   *  - a surviving WAYPOINT path is replanned from the current position to
   *    its destination (the reticle point, or the approach target's front),
   *    since the old node list may now thread through the moved footprint.
   *    If the destination became unreachable the whole route is cancelled.
   *
   * SEATED and ENGAGED poses are left alone (the editor evicts a player
   * seated ON the moved item explicitly via evictFromSeat() at pickup), as
   * is the scripted door THROUGH/PEEK/RETURN stretch outside the room.
   */
  public onObstaclesChanged(movedItemId?: string): void {
    // 1. Cancel in-flight approaches whose target item moved.
    if (
      movedItemId !== undefined &&
      (this.devicePhase === "APPROACH" ||
        this.devicePhase === "FINE" ||
        this.devicePhase === "TURN") &&
      this.deviceTarget &&
      // (🗄️ Or it is one of the drawers under it: world.ts goToDrawer.)
      `${this.deviceTarget.id}/`.startsWith(`${movedItemId}/`)
    ) {
      this._cancelDeviceApproach();
      this.navMode = "MANUAL";
    }
    if (
      movedItemId !== undefined &&
      (this.sitPhase === "APPROACH" ||
        this.sitPhase === "FINE" ||
        this.sitPhase === "TURN") &&
      this.sitTarget &&
      this.sitTarget.id.startsWith(`${movedItemId}:`)
    ) {
      this._cancelSit();
      this._clearPath();
      this.navMode = "MANUAL";
    }
    // Nor does what was to come after they stood up, or came back from a door.
    if (movedItemId !== undefined) {
      if (`${this.pendingDevice?.device.id}/`.startsWith(`${movedItemId}/`)) this.pendingDevice = null;
      if (this.pendingSeat?.id.startsWith(`${movedItemId}:`)) this.pendingSeat = null;
    }
    // (Door approaches: nothing to cancel — see doc comment — fall through
    //  to the replan below.)

    // 2. Replan a surviving WAYPOINT leg across the new grid.
    if (this.navMode !== "WAYPOINT" || this.waypointPath.length === 0) return;

    const goal =
      this.sitPhase === "APPROACH" && this.sitTarget
        ? this.sitTarget.front
        : this.doorPhase === "APPROACH" && this.doorTarget
          ? this.doorTarget.front
          : this.devicePhase === "APPROACH" && this.deviceTarget
            ? this.deviceTarget.front
            : this.waypointPath[this.waypointPath.length - 1];

    const pos = this.mesh.position;
    const path = planWalk(pos, goal);
    if (path.length === 0) {
      // Destination unreachable in the new layout (or we already stand on
      // its cell — cancelling then is harmless): stop rather than walk a
      // stale node list through the moved footprint.
      this._abortDoorApproach();
      this._cancelDeviceApproach();
      this._cancelSit();
      this._clearPath();
      this.navMode = "MANUAL";
      return;
    }
    this._setPath(path);
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private _updateManual(deltaTime: number, dir: THREE.Vector3): void {
    const pos = this.mesh.position;
    const moving = dir.x !== 0 || dir.z !== 0;

    // 🏊 AUTO-SWIM: standing inside the pool basin at deck height — a
    // restored session position, a pre-obstacle walk-in, any edge case —
    // converts to swimming on the spot. Nobody walks on water.
    if (!this.swimMode) {
      const island = getPoolIsland(FURNITURE);
      if (
        poolWaterContains(FURNITURE, pos.x, pos.z) &&
        (!island || !this._insidePoolIsland(pos.x, pos.z, island))
      ) {
        this.swimMode = true;
        if (!this.poolLacks?.(pos.x, pos.z)) this.onWaterEntry?.(pos.x, POOL_WATER_Y, pos.z, false);
      }
    }

    // 🏊 Free swim: WASD paddles inside the basin — slower, clamped to the
    // water, swim pose throughout. Obstacle resolution is skipped (the pool's
    // own footprint AABB would eject the swimmer); the basin clamp IS the
    // collision. Self-heals to dry land if the pool vanished under us
    // (room swap / layout edit).
    if (this.swimMode) {
      const basin = poolBasinAt(FURNITURE, pos.x, pos.z); // the pool we are IN
      if (!basin) {
        this.swimMode = false;
        pos.y = 0;
        return;
      }
      if (moving) {
        const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
        const nx = dir.x / len;
        const nz = dir.z / len;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const nextX = Math.max(
          basin.x0,
          Math.min(basin.x1, pos.x + nx * this.SWIM_SPEED * deltaTime),
        );
        const nextZ = Math.max(
          basin.z0,
          Math.min(basin.z1, pos.z + nz * this.SWIM_SPEED * deltaTime),
        );
        // 🌊 The basin is a RECTANGLE; the water may not be (the river bends).
        // A step that would leave the water slides along it, or holds.
        const inWater = (x: number, z: number) => poolWaterContains(FURNITURE, x, z);
        const stepX = inWater(nextX, nextZ) ? nextX : inWater(nextX, pos.z) ? nextX : pos.x;
        const stepZ = inWater(stepX, nextZ) ? nextZ : pos.z;
        const resolved = this._resolvePoolIsland(stepX, stepZ);
        pos.x = resolved.x;
        pos.z = resolved.z;
      }
      this._keepAfloat(moving);
      return;
    }

    if (moving) {
      const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
      const nx = dir.x / len;
      const nz = dir.z / len;

      this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));

      const { boundX, boundZ } = this.roomBounds();
      const candX = Math.max(
        -boundX,
        Math.min(boundX, pos.x + nx * this.SPEED * deltaTime),
      );
      const candZ = Math.max(
        -boundZ,
        Math.min(boundZ, pos.z + nz * this.SPEED * deltaTime),
      );

      // Separate sliding resolution over Obstacles to prevent sticking on corners during walking (AABB Sliding)
      const r1 = resolveObstacles(candX, pos.z);
      const r2 = resolveObstacles(pos.x, candZ);

      // Apply movement independently if free on that vector
      if (r1.x === candX) {
        pos.x = candX;
      }
      if (r2.z === candZ) {
        pos.z = candZ;
      }
      // 🔭 A cupola's cut corners are glass, not floor: slide along it.
      const onFloor = clampToRoomWalk(pos.x, pos.z);
      pos.x = onFloor.x;
      pos.z = onFloor.z;

      this.character.setState("walk", this.logicalAngle);
    } else {
      this.character.setState("idle", this.logicalAngle);
    }
  }

  private _updateWaypoint(deltaTime: number): void {
    if (this.waypointPath.length === 0) {
      if (this.sitPhase === "APPROACH") {
        // Arrived at (or started on) the seat's front cell — fine-step next.
        this._removeReticle();
        this.sitPhase = "FINE";
        return;
      }
      if (this.doorPhase === "APPROACH") {
        // Arrived at (or started on) the door's front cell — fine-step next.
        this._removeReticle();
        this.doorPhase = "FINE";
        return;
      }
      if (this.devicePhase === "APPROACH") {
        // Arrived at (or started on) the device's front cell — fine-step next.
        this._removeReticle();
        this.devicePhase = "FINE";
        this.deviceStuck = 0;
        return;
      }
      if (this.swimMode) this._keepAfloat(false);
      else this.character.setState("idle", this.logicalAngle);
      this._clearPath();
      return;
    }

    const pos = this.mesh.position;
    const target = this.waypointPath[0];

    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (dist < this.ARRIVE_DIST) {
      // Snap to node and advance
      pos.x = target.x;
      pos.z = target.z;
      this.waypointPath.shift();

      if (this.waypointPath.length === 0) {
        if (this.sitPhase === "APPROACH") {
          this._removeReticle();
          this.sitPhase = "FINE";
          return;
        }
        if (this.doorPhase === "APPROACH") {
          this._removeReticle();
          this.doorPhase = "FINE";
          return;
        }
        if (this.devicePhase === "APPROACH") {
          this._removeReticle();
          this.devicePhase = "FINE";
          this.deviceStuck = 0;
          return;
        }
        this.character.setState("idle", this.logicalAngle);
        this._clearPath();
        return;
      }
    } else {
      // Move towards target
      const nx = dx / dist;
      const nz = dz / dist;

      this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));

      // 🏊 Free swim: straight-line paddle to the (basin-clamped) target —
      // no obstacles exist inside the water, so skip resolution entirely.
      if (this.swimMode) {
        const step = Math.min(this.SWIM_SPEED * deltaTime, dist);
        const resolved = this._resolvePoolIsland(
          pos.x + nx * step,
          pos.z + nz * step,
        );
        pos.x = resolved.x;
        pos.z = resolved.z;
        this._keepAfloat(true);
        return;
      }

      const step = Math.min(this.SPEED * deltaTime, dist);
      const fromX = pos.x;
      const fromZ = pos.z;
      const next = walkStep(pos.x, pos.z, target, step);
      pos.x = next.x;
      pos.z = next.z;

      // 🧱 Wedged on a device approach (owner report 2026-09-25): furniture
      // can leave the body no way to the front (planWalk) — the palm beside
      // the party speaker pinned the fox 0.2 m short of it and the panel
      // never opened. Two tiers, both only within arm's reach (1.6 m — a
      // table is reachable across a stool; the doc gate is what guards the
      // action itself):
      //  · on the LAST leg, no headway for half a second hands off to the
      //    fine step, which has the same tolerance;
      //  · with route still ahead, the same only after a long stall (1.5 s)
      //    — the route is given every chance to lead round the obstacle
      //    first (Copilot review, PR #169).
      if (this.devicePhase === "APPROACH" && this.deviceTarget) {
        const headway = Math.hypot(pos.x - fromX, pos.z - fromZ);
        this.deviceStuck = headway < step * 0.25 ? this.deviceStuck + deltaTime : 0;
        const toFront = Math.hypot(this.deviceTarget.front.x - pos.x, this.deviceTarget.front.z - pos.z);
        const stall = this.waypointPath.length <= 1 ? 0.5 : 1.5;
        if (this.deviceStuck > stall && toFront < 1.6) {
          this.waypointPath = [];
          this._removeReticle();
          this.devicePhase = "FINE";
          this.deviceStuck = 0;
          return;
        }
      }

      this.character.setState("walk", this.logicalAngle);
    }
  }

  /** Walk along `path` from here on, with all the time a new walk has. */
  private _setPath(path: Array<{ x: number; z: number }>): void {
    this.waypointPath = path;
    this.walkStuckTimer = 0;
    this.walkLastPos.x = this.mesh.position.x;
    this.walkLastPos.z = this.mesh.position.z;
  }

  /** Clear the waypoint queue and remove the reticle. */
  private _clearPath(): void {
    this.waypointPath = [];
    this._removeReticle();
  }

  private _removeReticle(): void {
    if (this.reticle) {
      this.reticle.remove();
      this.reticle = null;
    }
  }

  // ── Sitting sequence ────────────────────────────────────────────────────────────────

  /** Abandon any in-flight sit approach (does NOT stand up a seated player). */
  private _cancelSit(): void {
    if (
      this.sitPhase === "APPROACH" ||
      this.sitPhase === "FINE" ||
      this.sitPhase === "TURN"
    ) {
      this.sitPhase = "NONE";
      this.sitTarget = null;
    }
  }

  /** Walk straight from the last path cell onto the seat's exact front point. */
  private _updateFineApproach(deltaTime: number): void {
    const seat = this.sitTarget;
    if (!seat) {
      this.sitPhase = "NONE";
      return;
    }

    const pos = this.mesh.position;
    const dx = seat.front.x - pos.x;
    const dz = seat.front.z - pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (dist < 0.06) {
      pos.x = seat.front.x;
      pos.z = seat.front.z;
      // 🪑 Someone may have sat down while we walked over.
      const free = this._gateSeat(seat, false);
      if (!free) return;
      // 🌉 Seat reached over a scripted path (hot-tub bridge): WALK the
      // waypoints instead — the TURN pause is skipped, the crest hop into the
      // tub replaces it.
      if (free.path && free.path.length > 0) {
        this.sitPathIndex = 0;
        this.sitPhase = "BRIDGE_IN";
        return;
      }
      // Turn so the avatar's BACK faces the chair (i.e. face away from it).
      this.logicalAngle = free.faceAngle;
      this.turnTimer = 0;
      this.sitPhase = "TURN";
      this.character.setState("idle", this.logicalAngle);
      return;
    }

    const nx = dx / dist;
    const nz = dz / dist;
    this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
    const step = Math.min(this.SPEED * deltaTime, dist);
    const r = resolveObstacles(pos.x + nx * step, pos.z + nz * step);
    pos.x = r.x;
    pos.z = r.z;
    this.character.setState("walk", this.logicalAngle);
  }

  /** Brief pause while the facing snaps to back-to-the-chair. */
  private _updateTurn(deltaTime: number): void {
    const seat = this.sitTarget;
    if (!seat) {
      this.sitPhase = "NONE";
      return;
    }
    this.character.setState("idle", seat.faceAngle);
    this.turnTimer += deltaTime;
    if (this.turnTimer >= this.TURN_TIME) {
      // 🪑 Last look before committing: the seated flag goes up on the
      // slide's first frame, and from then on peers see this seat as ours.
      if (!this._gateSeat(seat, false)) return;
      this.sitAnim = 0;
      this.sitPhase = "SIT_DOWN";
    }
  }

  /**
   * 🪑 Ask the World's seatGate whether `seat` is still free. Returns the
   * seat to carry on with — `seat`, or a free spot on the same piece that is
   * reached the same way, which simply becomes the target (the four island
   * hot-tub spots share one approach and one bridge walk). Returns null when
   * this call has already dealt with it: re-routed to a free spot reached
   * some other way, or called the sit off because the piece is full — on the
   * spot, or, from the bridge crest (`atCrest`), by walking back to shore.
   */
  private _gateSeat(seat: Seat, atCrest: boolean): Seat | null {
    const next = this.seatGate ? this.seatGate(seat) : seat;
    if (next === seat) return seat;
    if (next && this._sameApproach(next, seat)) {
      this.sitTarget = next;
      return next;
    }
    if (atCrest && seat.path && seat.path.length > 0) {
      // Already up on the bridge: walk back down it (BRIDGE_OUT finishes the
      // way a stand-up from the tub does, at the shore front point).
      this._removeReticle();
      this.pendingSeat = null;
      this.sitSlideFrom = null;
      this.sitPathIndex = seat.path.length - 2;
      this.sitPhase = "BRIDGE_OUT";
      this.onSeatRefused?.(seat);
      return null;
    }
    this._clearPath();
    this.sitPhase = "NONE";
    this.sitTarget = null;
    this.navMode = "MANUAL";
    this.character.setState("idle", this.logicalAngle);
    if (next) this.navigateToSeat(next);
    else this.onSeatRefused?.(seat);
    return null;
  }

  /** Two seats walked to the same way: one front point, one scripted path. */
  private _sameApproach(a: Seat, b: Seat): boolean {
    const pa = a.path ?? [];
    const pb = b.path ?? [];
    return (
      Math.hypot(a.front.x - b.front.x, a.front.z - b.front.z) < 1e-6 &&
      pa.length === pb.length &&
      pa.every((p, i) => Math.hypot(p.x - pb[i].x, p.z - pb[i].z) < 1e-6)
    );
  }

  /** Scripted slide from the front point back onto the seat (no collision). */
  private _updateSitDown(deltaTime: number): void {
    const seat = this.sitTarget;
    if (!seat) {
      this.sitPhase = "NONE";
      this.sitSlideFrom = null;
      this.mesh.position.y = 0;
      return;
    }

    // 🌉 Bridge seats slide from the crest (sitSlideFrom); everything else
    // from the floor-level front point.
    const from = this.sitSlideFrom ?? {
      x: seat.front.x,
      y: 0,
      z: seat.front.z,
    };
    this.sitAnim = Math.min(1, this.sitAnim + deltaTime / this.SIT_ANIM_TIME);
    const t = this.sitAnim * this.sitAnim * (3 - 2 * this.sitAnim); // smoothstep
    const pos = this.mesh.position;
    pos.x = from.x + (seat.sit.x - from.x) * t;
    pos.z = from.z + (seat.sit.z - from.z) * t;
    // 🛏️ elevated berths rise with the slide; 🌉 a crest origin adds a
    // parabolic hop that clears the tub rim on the way in.
    pos.y =
      from.y +
      (seat.sitY - from.y) * t +
      (this.sitSlideFrom ? this.TUB_HOP_LIFT * 4 * t * (1 - t) : 0);
    this.character.setState(
      seat.swim ? "swim" : seat.lie ? "sleep" : "sit_chair",
      seat.faceAngle,
    );

    if (this.sitAnim >= 1) {
      this.sitPhase = "SEATED";
      this.onSeatSettled?.(seat);
      // 🌉 Plopped over the rim into the hot tub — a small splash at the tub
      // waterline sells the landing.
      if (this.sitSlideFrom) {
        this.onWaterEntry?.(seat.sit.x, HOT_TUB_WATER_Y, seat.sit.z, false);
      }
      // 🏊 Waded into a pool seat — splash, then hand off to FREE SWIM: the
      // water is open movement space, not a chair.
      if (seat.swim) {
        this.onWaterEntry?.(seat.sit.x, POOL_WATER_Y, seat.sit.z, false);
        this._enterSwimMode();
      }
    }
  }

  /** 🏊 In a pool: afloat, or on its floor where there is too little water. */
  private _keepAfloat(moving: boolean): void {
    const pos = this.mesh.position;
    const afloatY = POOL_SWIM_Y - (this.poolLacks?.(pos.x, pos.z) ?? 0);
    pos.y = Math.max(POOL_FLOOR_Y, afloatY);
    const swims = afloatY > POOL_FLOOR_Y;
    this.character.setState(swims ? "swim" : moving ? "walk" : "idle", this.logicalAngle);
  }

  /** 🏊 Water entries (slide-in / dive) end in free-swim, not a seat. */
  private _enterSwimMode(): void {
    this.sitPhase = "NONE";
    this.sitTarget = null;
    this.sitSlideFrom = null;
    this.swimMode = true;
    this.navMode = "MANUAL";
    this.mesh.position.y = POOL_SWIM_Y;
    this.character.setState("swim", this.logicalAngle);
  }

  private _updateSeated(): void {
    const seat = this.sitTarget;
    // 🛏️ Defensive guards that reset the phase must also ground the mesh —
    // a lost sitTarget on an elevated berth would otherwise strand the
    // avatar floating at mattress height.
    if (!seat) {
      this.sitPhase = "NONE";
      this.sitSlideFrom = null;
      this.mesh.position.y = 0;
      return;
    }
    this.character.setState(
      seat.swim ? "swim" : seat.lie ? "sleep" : "sit_chair",
      seat.faceAngle,
    );
  }

  // ── 🏊‍♂️ High-dive arc (board tip → pool water) ─────────────────────────────

  /** Launch off the dive board toward a swim seat of the same pool item. */
  private _beginDive(target: Seat): void {
    this._clearPath();
    const pos = this.mesh.position;
    this.diveFrom = { x: pos.x, y: pos.y, z: pos.z };
    this.sitTarget = target;
    this.diveAnim = 0;
    this.sitPhase = "DIVE";
    // Face along the arc (the rig snaps to 8 ways visually by itself).
    this.logicalAngle = Math.atan2(target.sit.x - pos.x, target.sit.z - pos.z);
  }

  /** 🏊 Straight-line swim to a point inside the basin (clamped). */
  public swimTo(tx: number, tz: number): void {
    if (!this.swimMode || this.sitPhase !== "NONE") return;
    const at = this.mesh.position;
    const basin = poolBasinAt(FURNITURE, at.x, at.z); // the pool we are IN
    if (!basin) return;
    const clampedX = Math.max(basin.x0, Math.min(basin.x1, tx));
    const clampedZ = Math.max(basin.z0, Math.min(basin.z1, tz));
    const destination = this._resolvePoolIsland(clampedX, clampedZ);
    this._clearPath();
    // 🌊 In a winding river the route follows the water (riverSwimWaypoints);
    // rectangular water keeps the island-aware straight path.
    const here = this.mesh.position;
    this.waypointPath =
      riverSwimWaypoints(FURNITURE, { x: here.x, z: here.z }, destination) ??
      this._swimPathAroundIsland(destination.x, destination.z);
    this.navMode = "WAYPOINT";
    this.reticle = new WaypointReticle(
      this.scene,
      destination.x,
      destination.z,
    );
  }

  private _insidePoolIsland(
    x: number,
    z: number,
    island: { x: number; z: number; rx: number; rz: number },
  ): boolean {
    const dx = (x - island.x) / island.rx;
    const dz = (z - island.z) / island.rz;
    return dx * dx + dz * dz < 1;
  }

  private _resolvePoolIsland(x: number, z: number): { x: number; z: number } {
    const island = getPoolIsland(FURNITURE);
    if (!island || !this._insidePoolIsland(x, z, island)) return { x, z };
    const dx = x - island.x;
    const dz = z - island.z;
    const angle =
      dx === 0 && dz === 0
        ? Math.atan2(
            this.mesh.position.z - island.z,
            this.mesh.position.x - island.x,
          )
        : Math.atan2(dz / island.rz, dx / island.rx);
    return {
      x: island.x + Math.cos(angle) * island.rx,
      z: island.z + Math.sin(angle) * island.rz,
    };
  }

  private _swimPathAroundIsland(
    tx: number,
    tz: number,
  ): Array<{ x: number; z: number }> {
    const island = getPoolIsland(FURNITURE);
    const start = this.mesh.position;
    if (!island) return [{ x: tx, z: tz }];

    let crossesIsland = false;
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      if (
        this._insidePoolIsland(
          start.x + (tx - start.x) * t,
          start.z + (tz - start.z) * t,
          island,
        )
      ) {
        crossesIsland = true;
        break;
      }
    }
    if (!crossesIsland) return [{ x: tx, z: tz }];

    const startAngle = Math.atan2(
      (start.z - island.z) / island.rz,
      (start.x - island.x) / island.rx,
    );
    const endAngle = Math.atan2(
      (tz - island.z) / island.rz,
      (tx - island.x) / island.rx,
    );
    const clockwise =
      ((endAngle - startAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const points: Array<{ x: number; z: number }> = [];
    const segments = Math.max(
      3,
      Math.ceil(Math.abs(clockwise) / (Math.PI / 5)),
    );
    for (let i = 1; i < segments; i++) {
      const angle = startAngle + clockwise * (i / segments);
      points.push({
        x: island.x + Math.cos(angle) * (island.rx + 0.18),
        z: island.z + Math.sin(angle) * (island.rz + 0.18),
      });
    }
    points.push({ x: tx, z: tz });
    return points;
  }

  /**
   * 🏊 Scripted glide + hop from the water onto the deck edge nearest the
   * requested target: swim-glides to the edge, rises onto the corridor in the
   * final stretch, then resumes whatever the climb was for (pending slots).
   */
  private _beginClimbOut(tx: number, tz: number): void {
    const pos = this.mesh.position;
    const basin = poolBasinAt(FURNITURE, pos.x, pos.z); // the pool we are IN
    this._clearPath();
    let ex = pos.x,
      ez = pos.z;
    // 🌊 A river's exit is its near bank, straight across the flow — not a
    // corner of the basin rectangle (which lies across the sand at a bend).
    const bank = riverClimbOut(FURNITURE, { x: pos.x, z: pos.z }, { x: tx, z: tz });
    if (bank) {
      ex = bank.x;
      ez = bank.z;
    } else if (basin) {
      // Exit over the side with the LARGER overshoot toward the target;
      // fall back to the nearest edge when the target is inside the basin.
      const dxOut =
        tx < basin.x0 ? basin.x0 - tx : tx > basin.x1 ? tx - basin.x1 : 0;
      const dzOut =
        tz < basin.z0 ? basin.z0 - tz : tz > basin.z1 ? tz - basin.z1 : 0;
      if (dxOut === 0 && dzOut === 0) {
        const dW = pos.x - basin.x0,
          dE = basin.x1 - pos.x;
        const dN = pos.z - basin.z0,
          dS = basin.z1 - pos.z;
        const min = Math.min(dW, dE, dN, dS);
        if (min === dE) {
          ex = basin.exit.x1;
          ez = pos.z;
        } else if (min === dW) {
          ex = basin.exit.x0;
          ez = pos.z;
        } else if (min === dS) {
          ez = basin.exit.z1;
          ex = pos.x;
        } else {
          ez = basin.exit.z0;
          ex = pos.x;
        }
      } else if (dxOut >= dzOut) {
        ex = tx > basin.x1 ? basin.exit.x1 : basin.exit.x0;
        ez = Math.max(basin.z0, Math.min(basin.z1, tz));
      } else {
        ez = tz > basin.z1 ? basin.exit.z1 : basin.exit.z0;
        ex = Math.max(basin.x0, Math.min(basin.x1, tx));
      }
    }
    this.climbFrom = { x: pos.x, y: pos.y, z: pos.z };
    this.climbTo = { x: ex, z: ez };
    const dist = Math.hypot(ex - pos.x, ez - pos.z);
    this.climbDuration = Math.max(0.35, 0.2 + dist * 0.3); // glide scales with distance
    this.climbAnim = 0;
    this.sitPhase = "CLIMB_OUT";
    this.logicalAngle = Math.atan2(ex - pos.x, ez - pos.z);
  }

  private _updateClimbOut(deltaTime: number): void {
    const from = this.climbFrom,
      to = this.climbTo;
    if (!from || !to) {
      this.sitPhase = "NONE";
      this.swimMode = false;
      this.mesh.position.y = 0;
      return;
    }

    this.climbAnim = Math.min(
      1,
      this.climbAnim + deltaTime / this.climbDuration,
    );
    const t = this.climbAnim * this.climbAnim * (3 - 2 * this.climbAnim); // smoothstep
    const pos = this.mesh.position;
    pos.x = from.x + (to.x - from.x) * t;
    pos.z = from.z + (to.z - from.z) * t;
    // Glide at water level, rise onto the deck over the final stretch.
    const rise = Math.max(0, (t - 0.66) / 0.34);
    pos.y = from.y * (1 - rise);
    this.character.setState(rise > 0 ? "idle" : "swim", this.logicalAngle);

    if (this.climbAnim >= 1) {
      pos.x = to.x;
      pos.z = to.z;
      pos.y = 0;
      this.swimMode = false;
      this.climbFrom = null;
      this.climbTo = null;
      this.sitPhase = "NONE";
      this.navMode = "MANUAL";
      // 💦 Exit ripple where the swimmer left the water.
      this.onWaterEntry?.(
        from.x + (to.x - from.x) * 0.7,
        POOL_WATER_Y,
        from.z + (to.z - from.z) * 0.7,
        false,
      );
      // Resume whatever the climb was for (mirrors _updateStandUp).
      if (this.pendingDevice) {
        const next = this.pendingDevice;
        this.pendingDevice = null;
        this.navigateToDevice(next.device, next.hooks);
      } else if (this.pendingDoor) {
        const next = this.pendingDoor;
        this.pendingDoor = null;
        this.navigateToDoor(next.door, next.hooks);
      } else if (this.pendingSeat) {
        const next = this.pendingSeat;
        this.pendingSeat = null;
        this.navigateToSeat(next);
      } else if (this.pendingDest) {
        const dest = this.pendingDest;
        this.pendingDest = null;
        this.navigateTo(dest.x, dest.z);
      }
    }
  }

  /** Scripted ballistic arc: linear x/z, t² fall with a small launch lift. */
  private _updateDive(deltaTime: number): void {
    const seat = this.sitTarget,
      from = this.diveFrom;
    if (!seat || !from) {
      this.sitPhase = "NONE";
      this.mesh.position.y = 0;
      return;
    }

    this.diveAnim = Math.min(1, this.diveAnim + deltaTime / DIVE_TIME);
    const t = this.diveAnim;
    const pos = this.mesh.position;
    // Hops UP off the tip (4t(1-t) lift), then accelerates down (t² chord).
    // Same constants replay the arc on remote replicas — see world.ts.
    pos.x = from.x + (seat.sit.x - from.x) * t;
    pos.z = from.z + (seat.sit.z - from.z) * t;
    pos.y =
      from.y + (seat.sitY - from.y) * t * t + DIVE_ARC_LIFT * 4 * t * (1 - t);
    this.character.setState("dive", this.logicalAngle);

    if (t >= 1) {
      pos.x = seat.sit.x;
      pos.z = seat.sit.z;
      pos.y = seat.sitY;
      this.diveFrom = null;
      this.onWaterEntry?.(pos.x, POOL_WATER_Y, pos.z, true); // 💦 big splash
      this._enterSwimMode(); // 🏊 surfaced — free swim from here
    }
  }

  /** Begin standing: reverse slide from the seat to its front point. */
  private _beginStandUp(): void {
    if (this.sitPhase !== "SEATED" && this.sitPhase !== "SIT_DOWN") return;
    this.sitAnim = 0;
    this.standStartY = this.mesh.position.y; // 🛏️ descend from the actual height
    this.sitPhase = "STAND_UP";
  }

  private _updateStandUp(deltaTime: number): void {
    const seat = this.sitTarget;
    if (!seat) {
      this.sitPhase = "NONE";
      this.sitSlideFrom = null;
      this.mesh.position.y = 0;
      return;
    }

    // 🌉 Bridge seats hop back OUT to the crest first; everything else steps
    // straight down to the floor-level front point.
    const to = this.sitSlideFrom ?? { x: seat.front.x, y: 0, z: seat.front.z };
    this.sitAnim = Math.min(1, this.sitAnim + deltaTime / this.STAND_ANIM_TIME);
    const t = this.sitAnim * this.sitAnim * (3 - 2 * this.sitAnim); // smoothstep
    const pos = this.mesh.position;
    pos.x = seat.sit.x + (to.x - seat.sit.x) * t;
    pos.z = seat.sit.z + (to.z - seat.sit.z) * t;
    // 🛏️ climb back down; 🌉 with the same rim-clearing hop, reversed.
    pos.y =
      this.standStartY +
      (to.y - this.standStartY) * t +
      (this.sitSlideFrom ? this.TUB_HOP_LIFT * 4 * t * (1 - t) : 0);
    this.character.setState("idle", seat.faceAngle);

    if (this.sitAnim >= 1) {
      pos.x = to.x;
      pos.z = to.z;
      pos.y = to.y;
      if (this.sitSlideFrom && seat.path && seat.path.length > 0) {
        // 🌉 Back on the crest — walk the arch down to the shore, then the
        // front point (BRIDGE_OUT finishes the stand and resumes pendings).
        this.sitSlideFrom = null;
        this.sitPathIndex = seat.path.length - 2;
        this.sitPhase = "BRIDGE_OUT";
        return;
      }
      this.logicalAngle = seat.faceAngle;
      this._finishStand();
    }
  }

  /**
   * Common tail of STAND_UP / BRIDGE_OUT: ground the avatar where it stands
   * (the seat's front point) and resume whatever interrupted the sit.
   */
  private _finishStand(): void {
    this.mesh.position.y = 0;
    this.sitTarget = null;
    this.sitSlideFrom = null;
    this.sitPhase = "NONE";
    this.navMode = "MANUAL";

    // Resume whatever interrupted the sit.
    if (this.pendingDevice) {
      const next = this.pendingDevice;
      this.pendingDevice = null;
      this.navigateToDevice(next.device, next.hooks);
    } else if (this.pendingDoor) {
      const next = this.pendingDoor;
      this.pendingDoor = null;
      this.navigateToDoor(next.door, next.hooks);
    } else if (this.pendingSeat) {
      const next = this.pendingSeat;
      this.pendingSeat = null;
      this.navigateToSeat(next);
    } else if (this.pendingDest) {
      const dest = this.pendingDest;
      this.pendingDest = null;
      this.navigateTo(dest.x, dest.z);
    }
  }

  /**
   * 🌉 Scripted bridge walk (no collision resolution — the deck crosses the
   * river/tub obstacle AABBs). BRIDGE_IN walks seat.path shore → crest, then
   * hands off to the SIT_DOWN rim hop; BRIDGE_OUT walks crest → shore → the
   * seat's front point and finishes the stand. y eases toward each
   * waypoint's deck height, so the fox visibly climbs and descends the arch.
   */
  private _updateBridgeWalk(deltaTime: number): void {
    const seat = this.sitTarget;
    const path = seat?.path;
    if (!seat || !path || path.length === 0) {
      // Defensive — a lost target mid-bridge grounds the mesh (mirrors the
      // other sit-phase guards).
      this.sitPhase = "NONE";
      this.sitTarget = null;
      this.sitSlideFrom = null;
      this.mesh.position.y = 0;
      return;
    }

    const inbound = this.sitPhase === "BRIDGE_IN";
    const pos = this.mesh.position;
    // BRIDGE_OUT's tail leg (index -1) returns to the front point on the shore.
    const target =
      this.sitPathIndex >= 0
        ? path[this.sitPathIndex]
        : { x: seat.front.x, y: 0, z: seat.front.z };

    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const step = this.SPEED * deltaTime;

    if (dist > step) {
      const nx = dx / dist;
      const nz = dz / dist;
      this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
      pos.x += nx * step;
      pos.z += nz * step;
      pos.y += (target.y - pos.y) * (step / dist); // ease along the arch
      this.character.setState("walk", this.logicalAngle);
      return;
    }

    // Waypoint reached — snap (including deck height) and advance.
    pos.x = target.x;
    pos.z = target.z;
    pos.y = target.y;

    if (inbound) {
      if (this.sitPathIndex < path.length - 1) {
        this.sitPathIndex++;
        return;
      }
      // Crest reached — hop from here over the rim into the tub, unless
      // someone took the spot during the walk (🪑 another free spot on the
      // tub is taken instead; a full tub sends us back down the bridge).
      if (!this._gateSeat(seat, true)) return;
      this.sitSlideFrom = { ...path[path.length - 1] };
      this.sitAnim = 0;
      this.sitPhase = "SIT_DOWN";
      return;
    }

    if (this.sitPathIndex >= 0) {
      this.sitPathIndex--; // next waypoint down the arch (front point at -1)
      return;
    }
    this._finishStand();
  }

  // ── Door walk-through sequence ──────────────────────────────────────────────

  /**
   * Abandon a door approach that hasn't crossed the threshold yet
   * (APPROACH / FINE / WAIT_OPEN only — never the scripted outside stretch).
   */
  private _cancelDoor(): void {
    if (
      this.doorPhase === "APPROACH" ||
      this.doorPhase === "FINE" ||
      this.doorPhase === "WAIT_OPEN"
    ) {
      this.doorSeq++;
      this.doorPhase = "NONE";
      this.doorTarget = null;
      this.doorHooks = null;
      this._removeReticle();
    }
  }

  /** _cancelDoor, but first re-closes a door we already asked to open. */
  private _abortDoorApproach(): void {
    if (this.doorPhase === "WAIT_OPEN" && this.doorHooks) {
      this.doorHooks.requestClose();
    }
    this._cancelDoor();
  }

  /** Turn around (scripted) and start walking back to the door's front point. */
  private _beginDoorReturn(): void {
    if (this.doorPhase !== "THROUGH" && this.doorPhase !== "PEEK") return;
    if (!this.doorTarget) return;
    this.logicalAngle = snapTo8Ways(this.doorTarget.faceAngle + Math.PI);
    this.doorPhase = "RETURN";
  }

  /** Drive the FINE / WAIT_OPEN / THROUGH / PEEK / RETURN door phases. */
  private _updateDoorPhase(deltaTime: number): void {
    const door = this.doorTarget;
    const hooks = this.doorHooks;
    if (!door || !hooks) {
      // Defensive: should be unreachable (state is only cleared with phase).
      this.doorPhase = "NONE";
      this.doorTarget = null;
      this.doorHooks = null;
      return;
    }

    const pos = this.mesh.position;

    switch (this.doorPhase) {
      // ── Straight-step onto the exact front point (collision ON) ───────────
      case "FINE": {
        const dx = door.front.x - pos.x;
        const dz = door.front.z - pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 0.06) {
          pos.x = door.front.x;
          pos.z = door.front.z;
          this.logicalAngle = door.faceAngle;
          this.character.setState("idle", this.logicalAngle);
          this.doorPhase = "WAIT_OPEN";
          this.doorTimer = 0;

          const seq = this.doorSeq;
          const accepted = hooks.requestOpen(() => {
            // Ignore stale completions from a cancelled/replaced sequence.
            if (seq !== this.doorSeq || this.doorPhase !== "WAIT_OPEN") return;
            this.doorPhase = "THROUGH";
          });
          if (!accepted) {
            // Denied (locked) — the hook already surfaced a hint.
            this._cancelDoor();
            this.navMode = "MANUAL";
          }
          return;
        }

        const nx = dx / dist;
        const nz = dz / dist;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const step = Math.min(this.SPEED * deltaTime, dist);
        const r = resolveObstacles(pos.x + nx * step, pos.z + nz * step);
        pos.x = r.x;
        pos.z = r.z;
        this.character.setState("walk", this.logicalAngle);
        return;
      }

      // ── Idle facing the door until it signals fully-open (3s timeout) ─────
      case "WAIT_OPEN": {
        this.character.setState("idle", this.logicalAngle);
        this.doorTimer += deltaTime;
        if (this.doorTimer > this.DOOR_WAIT_TIMEOUT) {
          hooks.requestClose();
          this._cancelDoor();
          this.navMode = "MANUAL";
        }
        return;
      }

      // ── Scripted walk past the threshold (no collision, no BOUND clamp —
      //    same precedent as the SIT_DOWN slide) ───────────────────────────────
      case "THROUGH": {
        const dx = door.through.x - pos.x;
        const dz = door.through.z - pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 0.06) {
          pos.x = door.through.x;
          pos.z = door.through.z;
          this.doorTimer = 0;
          this.character.setState("idle", door.faceAngle);
          hooks.onThrough();
          // T1 branch point: a paired door begins the adapter transit —
          // walk onward into the vestibule instead of the peek look-around.
          if (hooks.beginTransit && hooks.beginTransit()) {
            this._planAdapterOut(door, hooks);
            this.adapterOutWaitingOpen = false;
            this.doorPhase = "ADAPTER_OUT";
          } else {
            this.doorPhase = "PEEK";
          }
          return;
        }

        const nx = dx / dist;
        const nz = dz / dist;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const step = Math.min(this.SPEED * deltaTime, dist);
        pos.x += nx * step;
        pos.z += nz * step;
        this.character.setState("walk", this.logicalAngle);
        return;
      }

      // ── Brief look outside, then turn back ─────────────────────────────────
      case "PEEK": {
        this.character.setState("idle", door.faceAngle);
        this.doorTimer += deltaTime;
        if (this.doorTimer >= this.DOOR_PEEK_TIME) {
          this._beginDoorReturn();
        }
        return;
      }

      // ── Scripted walk back inside to the front point (no collision) ────────
      case "RETURN": {
        if (this.vestibuleTrail.length > 0) {
          this._stepBackThroughTube(pos, deltaTime);
          return;
        }
        const dx = door.front.x - pos.x;
        const dz = door.front.z - pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 0.06) {
          pos.x = door.front.x;
          pos.z = door.front.z;
          this.doorPhase = "NONE";
          this.doorTarget = null;
          this.doorHooks = null;
          this.navMode = "MANUAL";
          this.character.setState("idle", this.logicalAngle);
          hooks.requestClose();

          // Resume whatever interrupted the walk-through.
          if (this.pendingDevice) {
            const next = this.pendingDevice;
            this.pendingDevice = null;
            this.navigateToDevice(next.device, next.hooks);
          } else if (this.pendingDoor) {
            const next = this.pendingDoor;
            this.pendingDoor = null;
            this.navigateToDoor(next.door, next.hooks);
          } else if (this.pendingSeat) {
            const next = this.pendingSeat;
            this.pendingSeat = null;
            this.navigateToSeat(next);
          } else if (this.pendingDest) {
            const dest = this.pendingDest;
            this.pendingDest = null;
            this.navigateTo(dest.x, dest.z);
          }
          return;
        }

        const nx = dx / dist;
        const nz = dz / dist;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const step = Math.min(this.SPEED * deltaTime, dist);
        pos.x += nx * step;
        pos.z += nz * step;
        this.character.setState("walk", this.logicalAngle);
        return;
      }

      // ── T1: scripted walk onward into the vestibule (no collision) ─────────
      case "ADAPTER_OUT": {
        if (this.adapterOutWaitingOpen) {
          this.character.setState("idle", door.faceAngle);
          this.doorTimer += deltaTime;
          // A door that never reports open is walked through anyway rather
          // than leaving the player stuck in the doorway.
          if (this.doorTimer > this.DOOR_WAIT_TIMEOUT) this.adapterOutWaitingOpen = false;
          return;
        }
        let target = this.adapterOutTarget;
        if (!target) {
          // Defensive: target is always set with the phase.
          this.doorPhase = "ADAPTER_HOLD";
          this.doorTimer = 0;
          hooks.onAdapterHold?.();
          return;
        }
        let budget = this.SPEED * deltaTime;
        for (;;) {
          const dx = target.x - pos.x;
          const dz = target.z - pos.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          const next = this.adapterOutPath[0];
          if (next && dist <= budget) {
            // 🚪🔒 Past this point of the tube's walkway and on toward the
            // next in the same frame, so the walk never stalls between them.
            pos.x = target.x;
            pos.z = target.z;
            budget -= dist;
            this.vestibuleTrail.push(target);
            this.adapterOutPath.shift();
            this.adapterOutTarget = target = next;
            continue;
          }

          if (dist < 0.06) {
            pos.x = target.x;
            pos.z = target.z;
            this.adapterOutTarget = null;
            this.doorPhase = "ADAPTER_HOLD";
            this.doorTimer = 0;
            this.character.setState("idle", door.faceAngle);
            // Seal the departure door behind us; the swap runs during HOLD.
            hooks.requestClose();
            hooks.onAdapterHold?.();
            return;
          }

          const nx = dx / dist;
          const nz = dz / dist;
          this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
          const step = Math.min(budget, dist);
          pos.x += nx * step;
          pos.z += nz * step;
          this.character.setState("walk", this.logicalAngle);
          return;
        }
      }

      // ── T1: idle at the hold point while the room swap runs ────────────────
      case "ADAPTER_HOLD": {
        this.character.setState("idle", door.faceAngle);
        this.doorTimer += deltaTime;
        if (this.doorTimer > this.ADAPTER_HOLD_TIMEOUT && !hooks.holdInVestibule?.()) {
          // Defensive cap — the swap never resolved. Re-open the door and
          // walk back inside (RETURN's completion closes it and restores
          // MANUAL). enterFromDoor still takes over cleanly if the transit
          // driver eventually resolves (it bumps doorSeq and re-targets).
          hooks.requestOpen(() => {
            /* fire-and-forget re-open */
          });
          this.logicalAngle = snapTo8Ways(door.faceAngle + Math.PI);
          this.doorPhase = "RETURN";
        }
        return;
      }

      // ── T1 arrival: idle at `through` (outside) while the door opens ───────
      case "ARRIVE_OPEN": {
        this.character.setState("idle", this.logicalAngle);
        this.doorTimer += deltaTime;
        if (this.doorTimer > this.DOOR_WAIT_TIMEOUT) {
          // Door never signalled open — walk in anyway (scripted stretch;
          // being stuck outside the room would be strictly worse).
          this.doorPhase = "ARRIVE";
        }
        return;
      }

      // ── T1 arrival: scripted walk in from `through` to `front` ─────────────
      case "ARRIVE": {
        if (this.vestibuleTrail.length > 0) {
          this._stepBackThroughTube(pos, deltaTime);
          return;
        }
        const dx = door.front.x - pos.x;
        const dz = door.front.z - pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 0.06) {
          pos.x = door.front.x;
          pos.z = door.front.z;
          this.logicalAngle = snapTo8Ways(door.faceAngle + Math.PI); // face into the room
          this.doorPhase = "NONE";
          this.doorTarget = null;
          this.doorHooks = null;
          this.navMode = "MANUAL";
          this.character.setState("idle", this.logicalAngle);
          hooks.requestClose();
          hooks.onInside?.();
          // No pending resumes: everything queued before/during a transit is
          // deliberately dropped (enterFromDoor clears the pending slots).
          return;
        }

        const nx = dx / dist;
        const nz = dz / dist;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const step = Math.min(this.SPEED * deltaTime, dist);
        pos.x += nx * step;
        pos.z += nz * step;
        this.character.setState("walk", this.logicalAngle);
        return;
      }
    }
  }

  // ── Adapter transit (T1 of issue #30) ───────────────────────────────────────

  /** True while any adapter-transit door phase is active (departure hold or
   *  arrival walk-in) — all input and click navigation is swallowed then. */
  /** 🏊/🌉 Short scripted pool moves (dive arc, climb-out, bridge walk) —
   *  clicks and WASD are swallowed until they land (<~1.5 s). */
  private _inScriptedPoolMove(): boolean {
    return (
      this.sitPhase === "DIVE" ||
      this.sitPhase === "CLIMB_OUT" ||
      this.sitPhase === "BRIDGE_IN" ||
      this.sitPhase === "BRIDGE_OUT"
    );
  }

  private _inAdapterTransit(): boolean {
    return (
      this.doorPhase === "ADAPTER_OUT" ||
      this.doorPhase === "ADAPTER_HOLD" ||
      this.doorPhase === "ARRIVE_OPEN" ||
      this.doorPhase === "ARRIVE"
    );
  }

  /** Current door phase (debug/verification handle — mirrors getDevicePhase). */
  getDoorPhase(): DoorPhase {
    return this.doorPhase;
  }

  /** Public mirror of _inAdapterTransit for UI gates (#52 review): true while
   *  the adapter-transit choreography owns the avatar. */
  isInAdapterTransit(): boolean {
    return this._inAdapterTransit();
  }

  /**
   * 🚪🔒 Which way the scripted walk through a door's tube is heading right
   * now (atan2(dx, dz), the first-person look's convention): out along the
   * tube, back along its trail, or in through the arrival door. Null when it
   * is not walking one. First person turns the view with it.
   */
  getTubeWalkHeading(): number | null {
    const trailTop = this.vestibuleTrail[this.vestibuleTrail.length - 1];
    let target: { x: number; z: number } | null | undefined = null;
    if (this.doorPhase === "ADAPTER_OUT" && !this.adapterOutWaitingOpen) {
      target = this.adapterOutTarget;
    } else if (this.doorPhase === "ARRIVE") {
      target = trailTop ?? this.doorTarget?.front;
    } else if (this.doorPhase === "RETURN") {
      target = trailTop;
    }
    if (!target) return null;
    const dx = target.x - this.mesh.position.x;
    const dz = target.z - this.mesh.position.z;
    return dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : null;
  }

  /**
   * Door involved in the ACTIVE walk-through/transit sequence, or null (#51 —
   * the camera-facing door fade restores full opacity on a door while the
   * player approaches / crosses it).
   */
  public getActiveDoorId(): DoorId | null {
    return this.doorPhase !== "NONE" && this.doorTarget
      ? this.doorTarget.id
      : null;
  }

  /**
   * Arrival leg of an adapter transit (T1): take over whatever sequence is
   * active (normally ADAPTER_HOLD mid-swap), place the avatar at the door's
   * `through` point just outside the room (skipped when `spawnAtThrough` is
   * false — the failure path walks back in from the vestibule hold point it
   * already stands on), ask the door to open, walk in to `front`, close the
   * door, and hand back MANUAL control. Deferred actions are dropped: a
   * transit is a hard scene change, nothing queued before it survives.
   */
  enterFromDoor(
    door: DoorTarget,
    hooks: DoorSequenceHooks,
    spawnAtThrough = true,
    // 🚪🔒 The tube walk's arrival half: points from the door out along the
    // tube, the spawn LAST (instead of `through`); the walk-in retraces them.
    via?: ReadonlyArray<{ x: number; z: number }>,
  ): void {
    this.doorSeq++; // invalidate any in-flight requestOpen completion
    this._cancelSit();
    this._cancelDeviceApproach();
    this.pendingDest = null;
    this.pendingSeat = null;
    this.pendingDoor = null;
    this.pendingDevice = null;
    this._clearPath();

    this.doorTarget = door;
    this.doorHooks = hooks;
    this.adapterOutTarget = null;
    this.adapterOutPath = [];
    if (spawnAtThrough && via && via.length > 0) {
      const spawn = via[via.length - 1];
      this.mesh.position.x = spawn.x;
      this.mesh.position.z = spawn.z;
      this.vestibuleTrail = via.slice(0, -1).map((p) => ({ x: p.x, z: p.z }));
    } else if (spawnAtThrough) {
      this.mesh.position.x = door.through.x;
      this.mesh.position.z = door.through.z;
      this.vestibuleTrail = []; // a new room: nothing to retrace
    }
    this.logicalAngle = snapTo8Ways(door.faceAngle + Math.PI); // face inward
    this.character.setState("idle", this.logicalAngle);
    this.doorTimer = 0;
    this.doorPhase = "ARRIVE_OPEN";

    const seq = this.doorSeq;
    hooks.requestOpen(() => {
      // Ignore stale completions from a cancelled/replaced sequence.
      if (seq !== this.doorSeq || this.doorPhase !== "ARRIVE_OPEN") return;
      this.doorPhase = "ARRIVE";
    });
  }

  /** 🚪🔒 Where ADAPTER_OUT walks: the hooks' path along the tube when there
   *  is one, else the classic short step straight out past `through`. */
  private _planAdapterOut(door: DoorTarget, hooks: DoorSequenceHooks): void {
    const path = hooks.vestibulePath?.() ?? null;
    this.vestibuleTrail = [{ x: door.through.x, z: door.through.z }];
    if (path && path.length > 0) {
      this.adapterOutPath = path.map((p) => ({ x: p.x, z: p.z }));
      this.adapterOutTarget = this.adapterOutPath.shift()!;
      return;
    }
    this.adapterOutPath = [];
    const ox = Math.sin(door.faceAngle);
    const oz = Math.cos(door.faceAngle);
    this.adapterOutTarget = {
      x: door.through.x + ox * this.ADAPTER_OUT_DIST,
      z: door.through.z + oz * this.ADAPTER_OUT_DIST,
    };
  }

  /** 🚪🔒 Walking back in from the tube: retrace the walked points in reverse
   *  (the last one is `through`); the caller walks on to the door's front once
   *  the trail is used up. */
  private _stepBackThroughTube(pos: THREE.Vector3, deltaTime: number): void {
    let budget = this.SPEED * deltaTime;
    for (;;) {
      const target = this.vestibuleTrail[this.vestibuleTrail.length - 1];
      if (!target) return;
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist <= budget) {
        pos.x = target.x;
        pos.z = target.z;
        budget -= dist;
        this.vestibuleTrail.pop();
        continue;
      }
      const nx = dx / dist;
      const nz = dz / dist;
      this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
      pos.x += nx * budget;
      pos.z += nz * budget;
      this.character.setState("walk", this.logicalAngle);
      return;
    }
  }

  /**
   * 🚪🔒 First-person airlock entry: the player has walked into an OPEN
   * doorway themselves, so skip the approach and the THROUGH leg and carry
   * them straight on into the vestibule (ADAPTER_OUT → ADAPTER_HOLD, the same
   * legs the click path runs after THROUGH). Input is swallowed from here, as
   * for every adapter transit; the hold closes the door behind them and fires
   * hooks.onAdapterHold, which starts the swap.
   */
  walkIntoVestibule(door: DoorTarget, hooks: DoorSequenceHooks): void {
    this.doorSeq++; // invalidate any in-flight requestOpen completion
    this._cancelSit();
    this._cancelDeviceApproach();
    this.pendingDest = null;
    this.pendingSeat = null;
    this.pendingDoor = null;
    this.pendingDevice = null;
    this._clearPath();
    this._removeReticle();

    this.doorTarget = door;
    this.doorHooks = hooks;
    this._planAdapterOut(door, hooks);
    this.doorTimer = 0;
    this.doorPhase = "ADAPTER_OUT";
    this.adapterOutWaitingOpen = true;
    const seq = this.doorSeq;
    hooks.requestOpen(() => {
      if (seq !== this.doorSeq || this.doorPhase !== "ADAPTER_OUT") return;
      this.adapterOutWaitingOpen = false;
      this.doorTimer = 0;
    });
  }

  /**
   * ACCESS-pass beam-in (#52, dev phase): hard takeover that materializes
   * the avatar at (x, z), standing, in MANUAL control — no door walk, no
   * vestibule, no scripted leg; the transit curtain covers the jump. Mirrors
   * enterFromDoor's takeover discipline (invalidate in-flight door
   * callbacks, drop every pending/scripted sequence) plus two extras the
   * door path never needs: an ACTIVE sit is dropped outright (the phone
   * works while seated and a beamed clone must arrive standing — no
   * stand-up slide, the curtain hides the pose swap), and a mid-walk door
   * leg is closed behind us (the room geometry survives the swap, so an
   * abandoned open leaf would stay visibly open in the destination room).
   * A device ENGAGED state is NOT unwound here — the caller force-releases
   * the focus controller first (World.completeAccessBeamIn); the controller
   * owns the swapped camera and must restore it itself.
   */
  beamTo(x: number, z: number): void {
    this.doorSeq++; // invalidate any in-flight requestOpen completion
    this._cancelDeviceApproach();
    this.pendingDest = null;
    this.pendingSeat = null;
    this.pendingDoor = null;
    this.pendingDevice = null;
    this._clearPath();
    // Sit teardown: _cancelSit only covers the approach phases — drop
    // SIT_DOWN / SEATED / STAND_UP / 🌉 bridge walks too (idle pose restored
    // below).
    this.sitPhase = "NONE";
    this.sitTarget = null;
    this.sitSlideFrom = null;
    this.sitAnim = 0;
    // Door/adapter teardown: close whatever leaf a mid-walk leg left open
    // (closeDoor is idempotent), then drop the leg entirely.
    if (this.doorPhase !== "NONE") this.doorHooks?.requestClose();
    this.doorPhase = "NONE";
    this.doorTarget = null;
    this.doorHooks = null;
    this.adapterOutTarget = null;
    this.adapterOutPath = [];
    this.vestibuleTrail = [];
    this.doorTimer = 0;
    // 🧬 Vat teardown: a beam ends any spawn choreography — its vat seals
    // behind us — and drops the clearance squeeze (beginVatSpawn beams first,
    // then re-arms its own). A clone beamed out mid-ceremony is out of the
    // vat all the same: its colour starts coming back.
    if (this.vatPhase !== "NONE") this.pallorFrom = performance.now();
    this.vatPhase = "NONE";
    this._sealVat();
    this.mesh.scale.set(1, 1, 1);
    // 🦊 Beamed away from the vat: its own shape again (beginVatSpawn, which
    // beams first, holds it afresh).
    this.shapeHeldTillClear = false;

    this.mesh.position.x = x;
    this.mesh.position.z = z;
    this.mesh.position.y = 0; // 🛏️ a beam mid-bunk lands back on the floor
    this.logicalAngle = 0; // default spawn facing (constructor pose)
    this.character.setState("idle", this.logicalAngle);
    this.navMode = "MANUAL";
  }

  // ── 🧬 Clone-vat spawn choreography ─────────────────────────────────────────

  /**
   * Place the avatar inside the vat tube, frozen and facing the door: on the
   * interior pad, at the hold spot, squeezed to fit the tank (#165 — the fox
   * is far bigger than any tank, so vatGauge.ts scales it to the largest size
   * that clears the glass). Reuses beamTo's full teardown (any sit/door/
   * device/path state dies — including a previous spawn cycle, whose vat
   * seals), then enters the scripted HOLD — update() swallows all input until
   * the walk-out completes. World sequences the vat animation and calls
   * walkOutOfVat once the tank is drained and the door is open.
   *
   * `onSeal` shuts and refills the vat running this cycle. It is armed from
   * the start and fires exactly once: when the clone is clear of the door's
   * sweep, or at once if the cycle is abandoned (beam, abort, watchdog), so a
   * vat never keeps draining for a clone that has gone. Omitted when no cycle
   * runs yet (the boot hold, before the reveal).
   */
  public beginVatSpawn(
    centre: { x: number; z: number },
    faceAngle: number,
    onSeal?: () => void,
  ): void {
    this.beamTo(centre.x, centre.z);
    this.vatPhase = "HOLD";
    this.vatCentre = { x: centre.x, z: centre.z };
    this.vatHoldTimer = 0;
    this.vatFacing = faceAngle;
    this.vatOnClear = onSeal ?? null;
    this.logicalAngle = faceAngle;
    this._applyVatPose(VAT_HOLD_ALONG);
    this.shapeHeldTillClear = true;
    this.character.holdStandardShape(true); // from this frame on (update() keeps it)
    this.character.setState("idle", faceAngle);
    // 🧬 A fresh clone decants almost-white grey; its own colours come back
    // over VAT_PALLOR_FADE_S once it is out (_releaseVat starts the fade).
    this.pallorFrom = -1;
    this.character.setPallor(1);
  }

  /**
   * Release the HOLD and walk straight out through the door along the vat's
   * axis (collision OFF — the vat's own footprint is an obstacle, exactly
   * like the seat slides), squeezed through the doorway's hourglass gauge
   * and easing back to full size in the room. The walk ends at
   * VAT_EXIT_ALONG, or sooner where a wall or other furniture cuts the path
   * short (vatFreeExitAlong) — the clone then eases to full size where it
   * stands. Returns false when the HOLD was already released (its seal has
   * fired), so the caller knows no walk-out follows.
   */
  public walkOutOfVat(): boolean {
    if (this.vatPhase !== "HOLD") return false; // released meanwhile
    // Scan from where the clone actually stands — the hold spot inside the
    // tank — so nothing overlapping the vat is skipped.
    this._leaveVat(VAT_HOLD_ALONG);
    return true;
  }

  /**
   * Leave the open tank by the best route the room allows: walk out along
   * the door path (vatFreeExitAlong); else, the doorway being blocked, step
   * out at the nearest free spot (vatFallbackRelease) and let the door shut
   * once clear; else — nowhere in the room is free — stay held in the tank,
   * where the clone fits, and try again shortly (WAIT_CLEAR). The clone is
   * never released anywhere it would overlap the vat or other furniture.
   * `from` is where on the door path to look from (the plinth lip, or the
   * clone's current spot when re-planning mid-walk).
   */
  private _leaveVat(from: number): void {
    const exit = vatFreeExitAlong(
      this.vatCentre,
      this.vatFacing,
      OBSTACLES,
      this.roomBounds(),
      PLAYER_R,
      from,
    );
    if (exit !== null) {
      this.vatPhase = "WALK_OUT";
      this.vatExitAlong = exit;
      return;
    }
    const spot = this._fallbackSpot();
    if (spot) {
      this.mesh.position.x = spot.x;
      this.mesh.position.z = spot.z;
      this._releaseVat(); // the door shuts once the clone is clear of it
      return;
    }
    this.vatPhase = "WAIT_CLEAR";
    this.vatWaitFrom = from;
    this.vatHoldTimer = 0;
  }

  private _fallbackSpot(): { x: number; z: number } | null {
    return vatFallbackRelease(
      this.vatCentre,
      this.vatFacing,
      OBSTACLES,
      this.roomBounds(),
      PLAYER_R,
    );
  }

  /**
   * Out of a vat that did not open, or that others had for too long: the held
   * clone stands on a free spot in the room, rather than soft-locking the
   * session (or being left inside the glass); the vat, still shut, seals. With
   * nowhere free in the room it stays held and the watchdog re-arms.
   */
  public stepOutBesideVat(): void {
    if (this.vatPhase !== "HOLD") return;
    const spot = this._spotClearOfVat();
    this.vatHoldTimer = 0;
    if (!spot) return;
    this.mesh.position.x = spot.x;
    this.mesh.position.z = spot.z;
    this._releaseVat();
    this._sealVat();
  }

  /** The hold goes on for as long as the player has not looked into the room:
   *  that is no vat that fails to open. */
  public keepHeldInVat(): void {
    this.vatHoldTimer = 0;
  }

  /** True while the spawn choreography owns the avatar. */
  public isVatSpawning(): boolean {
    return this.vatPhase !== "NONE";
  }

  /** 🦊🦊 #345: the yaw this fox is drawn at (eight ways). */
  public getDrawnFacing(): number {
    return this.character.getFacing();
  }

  /** 🦊 How big this fox is drawn now (its look's size; 1 in the vat). */
  public getDrawnSize(): number {
    return this.character.getDrawnSize();
  }

  /** 🦊🦊 #345: squish this fox to fit beside others (foxSquish.ts); full
   *  size while the clone vat's own squeeze has it. */
  public squishTo(width: number, shift: number): void {
    if (this.vatPhase !== "NONE") this.character.squishTo(1, 0);
    else this.character.squishTo(width, shift);
  }

  /**
   * The vat this clone is bound to is being removed (edit mode, a synced
   * removal). A pending seal fires now, so nothing stays tied to the removed
   * vat, including after a short exit that released the clone before the door
   * sealed. A running ceremony ends too. The clone is not released on the
   * spot, because World calls this before the vat leaves the obstacle list,
   * and that spot may be inside other furniture. It is held where it stands
   * (ORPHANED), and the next update releases it there or at the nearest free
   * spot once the obstacles are rebuilt. If nowhere is free it stays held and
   * retries.
   */
  public abortVatSpawn(): void {
    // 🦊 The vat is going: no door left to clear. The standard shape still
    // holds while the clone is held (isVatBound), until it is released.
    this.shapeHeldTillClear = false;
    if (!this.isVatBound()) return;
    this._sealVat();
    if (this.vatPhase === "NONE") return; // already released: nothing to hold
    this.vatPhase = "ORPHANED";
    this.vatHoldTimer = this.VAT_WAIT_RETRY; // try on the very next update
  }

  /** Hand control back: full size, on the floor, MANUAL. Leaves a pending
   *  seal armed — update() fires it once the clone is clear of the door. */
  private _releaseVat(): void {
    this.vatPhase = "NONE";
    this.mesh.scale.set(1, 1, 1);
    this.mesh.position.y = 0;
    this.navMode = "MANUAL";
    this.pallorFrom = performance.now(); // out of the vat: colour starts coming back
  }

  /**
   * 🦊 The fox's shape (size and ears) as first drawn while the vat has it,
   * and after, until it stands clear of the door's sweep at its own size:
   * the vat's squeeze, its door and its release spots are measured for that
   * fox (vatGauge.ts), and the door may still be swinging shut. Then the
   * fox's own shape, eased in by the rig.
   */
  private _holdShapeInVat(): void {
    if (this.shapeHeldTillClear && !this.isVatBound()) {
      const pos = this.mesh.position;
      const distance = Math.hypot(pos.x - this.vatCentre.x, pos.z - this.vatCentre.z);
      if (vatClearOfDoorAt(distance, this.character.getLookSize())) this.shapeHeldTillClear = false;
    }
    this.character.holdStandardShape(this.isShapeHeld());
  }

  /** 🧬 Is the fox in the vat's own shape, and 🎒 without its backpack: in there, or not clear
   *  of its door yet? */
  public isShapeHeld(): boolean {
    return this.isVatBound() || this.shapeHeldTillClear;
  }

  /** 🧬 Ease a released clone's colours back from the pallor grey. */
  private _updatePallor(): void {
    if (this.pallorFrom < 0) return;
    const k = vatPallorAt((performance.now() - this.pallorFrom) / 1000);
    this.character.setPallor(k);
    if (k <= 0) this.pallorFrom = -1;
  }

  /**
   * The vat running this ceremony was moved or turned under the clone (edit
   * mode, a synced move — the group moves in place, the handle survives):
   * re-anchor to it. The clone keeps its progress along the door path, so a
   * held clone stays in the tank and a walking one stays in its doorway, and
   * the door-clearance check measures from where the door now is. A no-op
   * while the pose is unchanged (World calls it every frame).
   */
  public rebindVat(centre: { x: number; z: number }, faceAngle: number): void {
    // ORPHANED: that vat is gone. The clone is no longer tied to it, even if
    // an item with the same id comes back.
    if (!this.isVatBound() || this.vatPhase === "ORPHANED") return;
    if (
      centre.x === this.vatCentre.x &&
      centre.z === this.vatCentre.z &&
      faceAngle === this.vatFacing
    ) {
      return;
    }
    const pos = this.mesh.position;
    const along =
      (pos.x - this.vatCentre.x) * Math.sin(this.vatFacing) +
      (pos.z - this.vatCentre.z) * Math.cos(this.vatFacing);
    this.vatCentre = { x: centre.x, z: centre.z };
    this.vatFacing = faceAngle;
    if (this.vatPhase === "NONE") return; // released: the seal check re-aims
    this.logicalAngle = faceAngle;
    if (this.vatPhase === "RELAX") {
      // Mid-ease: keep the size it has reached, just move with the vat (the
      // next RELAX frame re-checks the spot before easing on).
      pos.x = centre.x + Math.sin(faceAngle) * along;
      pos.z = centre.z + Math.cos(faceAngle) * along;
    } else if (this.vatPhase === "WALK_OUT") {
      this._applyVatPose(along); // the next frame re-plans from here
    } else if (this.vatPhase === "WAIT_CLEAR") {
      this._applyVatPose(this.vatWaitFrom);
    } else {
      this._applyVatPose(VAT_HOLD_ALONG);
    }
    this.character.setState("idle", faceAngle);
  }

  /** Still tied to a vat: in its ceremony, or out but with its seal pending. */
  public isVatBound(): boolean {
    return this.vatPhase !== "NONE" || this.vatOnClear !== null;
  }

  /** Fire the pending vat seal, exactly once. */
  private _sealVat(): void {
    const seal = this.vatOnClear;
    this.vatOnClear = null;
    seal?.();
  }

  /** A clone released before it was clear of the door (short exit
   *  corridor): seal the vat as soon as it has walked out of the sweep,
   *  whichever way it faces. */
  private _sealVatWhenClear(): void {
    if (!this.vatOnClear) return;
    if (
      this.vatPhase === "HOLD" ||
      this.vatPhase === "WAIT_CLEAR" ||
      this.vatPhase === "WALK_OUT"
    ) {
      return;
    }
    const pos = this.mesh.position;
    const distance = Math.hypot(pos.x - this.vatCentre.x, pos.z - this.vatCentre.z);
    if (vatClearOfDoorAt(distance, this.mesh.scale.x)) this._sealVat();
  }

  /**
   * A collision-free spot outside the vat for a clone that must leave
   * without walking (HOLD watchdog). The door never opened and seals at once,
   * so the full-size clone must stand wholly past its sweep. That is on its
   * door path when the path reaches that far (vatShutDoorReleaseAlong), else
   * the nearest free spot (vatFallbackRelease). null when nowhere in the
   * room is free.
   */
  private _spotClearOfVat(): { x: number; z: number } | null {
    const along = vatShutDoorReleaseAlong(
      this.vatCentre,
      this.vatFacing,
      OBSTACLES,
      this.roomBounds(),
      PLAYER_R,
    );
    if (along === null) return this._fallbackSpot();
    return {
      x: this.vatCentre.x + Math.sin(this.vatFacing) * along,
      z: this.vatCentre.z + Math.cos(this.vatFacing) * along,
    };
  }

  /**
   * Stand the clone `along` metres out from the vat's axis toward its door:
   * on the pad or the floor (stepping down off the plinth lip) and scaled to
   * the hourglass gauge there — plan scale on x/z, height scale on y.
   */
  private _applyVatPose(along: number): void {
    const squeeze = vatSqueezeAt(along);
    this.mesh.position.x = this.vatCentre.x + Math.sin(this.vatFacing) * along;
    this.mesh.position.z = this.vatCentre.z + Math.cos(this.vatFacing) * along;
    this.mesh.position.y = vatFloorY(along);
    this.mesh.scale.set(squeeze.horizontal, squeeze.vertical, squeeze.horizontal);
  }

  private _updateVatPhase(deltaTime: number): void {
    if (this.vatPhase === "HOLD") {
      this.character.setState("idle", this.vatFacing);
      this.vatHoldTimer += deltaTime;
      // Watchdog: the vat never opened (handle lost mid-cycle?).
      if (this.vatHoldTimer >= this.VAT_HOLD_TIMEOUT) this.stepOutBesideVat();
      return;
    }
    if (this.vatPhase === "WAIT_CLEAR") {
      // Door open but nowhere to stand: stay held in the tank, retrying.
      this.character.setState("idle", this.vatFacing);
      this.vatHoldTimer += deltaTime;
      if (this.vatHoldTimer >= this.VAT_WAIT_RETRY) {
        this.vatHoldTimer = 0;
        this._leaveVat(this.vatWaitFrom);
      }
      return;
    }
    if (this.vatPhase === "ORPHANED") {
      // The vat was removed around the clone: no tank is left to clip, so
      // release it where it stands if that is free, else at the nearest free
      // spot. With nowhere free it stays held, retrying.
      this.character.setState("idle", this.logicalAngle);
      this.vatHoldTimer += deltaTime;
      if (this.vatHoldTimer >= this.VAT_WAIT_RETRY) {
        this.vatHoldTimer = 0;
        const spot = vatStrandedRelease(
          this.mesh.position,
          this.logicalAngle,
          OBSTACLES,
          this.roomBounds(),
          PLAYER_R,
        );
        if (spot) {
          this.mesh.position.x = spot.x;
          this.mesh.position.z = spot.z;
          this._releaseVat();
        }
      }
      return;
    }
    if (this.vatPhase === "RELAX") {
      // The spot must stay a valid release all the way through the ease: a
      // vat moved under the clone (rebindVat carries it along) or furniture
      // moved onto it re-plans like the walk-out — walk on, step out
      // elsewhere, or hold.
      const pos = this.mesh.position;
      const at =
        (pos.x - this.vatCentre.x) * Math.sin(this.vatFacing) +
        (pos.z - this.vatCentre.z) * Math.cos(this.vatFacing);
      if (
        vatFreeExitAlong(
          this.vatCentre,
          this.vatFacing,
          OBSTACLES,
          this.roomBounds(),
          PLAYER_R,
          at,
        ) === null
      ) {
        this._leaveVat(at);
        return;
      }
      // Short exit: ease back to full size and down onto the floor in place.
      this.vatRelaxT += Math.max(0, deltaTime);
      const k = Math.min(1, this.vatRelaxT / this.VAT_RELAX_TIME);
      const e = k * k * (3 - 2 * k);
      const from = this.vatRelaxFrom;
      this.mesh.scale.set(
        from.horizontal + (1 - from.horizontal) * e,
        from.vertical + (1 - from.vertical) * e,
        from.horizontal + (1 - from.horizontal) * e,
      );
      this.mesh.position.y = from.y * (1 - e);
      this.character.setState("idle", this.logicalAngle);
      if (k >= 1) this._releaseVat();
      return;
    }
    // WALK_OUT — straight constant-speed exit along the door axis, no
    // collision, no pathfinding; the gauge sizes the clone at every step.
    const pos = this.mesh.position;
    const along =
      (pos.x - this.vatCentre.x) * Math.sin(this.vatFacing) +
      (pos.z - this.vatCentre.z) * Math.cos(this.vatFacing);
    // Furniture can change mid-walk (owner edits, synced moves): re-plan the
    // end from where the clone now stands, every frame, so it is never
    // walked onto — or released at — a spot that has since been taken.
    const end = vatFreeExitAlong(
      this.vatCentre,
      this.vatFacing,
      OBSTACLES,
      this.roomBounds(),
      PLAYER_R,
      along,
    );
    if (end === null) {
      this._leaveVat(along); // step out elsewhere, or hold here
      return;
    }
    this.vatExitAlong = end;
    const next = Math.min(
      this.vatExitAlong,
      along + this.VAT_WALK_SPEED * Math.max(0, deltaTime),
    );
    this._applyVatPose(next);
    this.logicalAngle = this.vatFacing;
    // Door shuts (then the tank refills) the moment the tail is past it.
    if (vatDoorClear(next, this.mesh.scale.x)) this._sealVat();
    if (next >= this.vatExitAlong) {
      this.character.setState("idle", this.logicalAngle);
      const s = this.mesh.scale;
      if (s.x < 1 || s.y < 1 || pos.y > 0) {
        // Cut short by a wall or furniture: still squeezed here.
        this.vatPhase = "RELAX";
        this.vatRelaxT = 0;
        this.vatRelaxFrom = { horizontal: s.x, vertical: s.y, y: pos.y };
      } else {
        this._releaseVat(); // full size at the exit (the seal has fired)
      }
      return;
    }
    this.character.setState("walk", this.logicalAngle);
  }

  // ── Device-focus sequence (#33 D0) ──────────────────────────────────────────

  /**
   * Abandon a device approach that hasn't engaged yet (APPROACH/FINE/TURN
   * only — an ENGAGED device is released through the controller's ease via
   * releaseDevice()). Clearing the hooks here is what guards against stale
   * onArrived callbacks: TURN can only fire the hooks it still holds.
   */
  private _cancelDeviceApproach(): void {
    if (
      this.devicePhase === "APPROACH" ||
      this.devicePhase === "FINE" ||
      this.devicePhase === "TURN"
    ) {
      this.devicePhase = "NONE";
      this.deviceTarget = null;
      this.deviceHooks = null;
      this._removeReticle();
    }
  }

  /** Drive the FINE / TURN / ENGAGED device phases. */
  private _updateDevicePhase(deltaTime: number): void {
    const device = this.deviceTarget;
    const hooks = this.deviceHooks;
    if (!device || !hooks) {
      // Defensive: should be unreachable (state is only cleared with phase).
      this.devicePhase = "NONE";
      this.deviceTarget = null;
      this.deviceHooks = null;
      return;
    }

    const pos = this.mesh.position;

    switch (this.devicePhase) {
      // ── Straight-step onto the exact front point (collision ON) ───────────
      case "FINE": {
        const dx = device.front.x - pos.x;
        const dz = device.front.z - pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 0.06) {
          pos.x = device.front.x;
          pos.z = device.front.z;
          // Turn TOWARD the device (opposite of seats' back-to-chair rule).
          this.logicalAngle = device.faceAngle;
          this.character.setState("idle", this.logicalAngle);
          this.deviceTimer = 0;
          this.devicePhase = "TURN";
          return;
        }

        const nx = dx / dist;
        const nz = dz / dist;
        this.logicalAngle = snapTo8Ways(Math.atan2(nx, nz));
        const step = Math.min(this.SPEED * deltaTime, dist);
        const fromX = pos.x;
        const fromZ = pos.z;
        const r = resolveObstacles(pos.x + nx * step, pos.z + nz * step);
        pos.x = r.x;
        pos.z = r.z;
        // 🧱 Wedged short of the front point (owner report 2026-09-25: the
        // party speaker's front lay inside the palm beside it once the box
        // was inflated by PLAYER_R, so the fox stood 0.2 m off and the panel
        // never opened). No headway for a beat while already within arm's
        // reach counts as arrived; from further away we keep pushing.
        const headway = Math.hypot(pos.x - fromX, pos.z - fromZ);
        this.deviceStuck = headway < step * 0.25 ? this.deviceStuck + deltaTime : 0;
        if (this.deviceStuck > 0.4 && dist < 1.6) {
          this.deviceStuck = 0;
          this.logicalAngle = device.faceAngle;
          this.character.setState("idle", this.logicalAngle);
          this.deviceTimer = 0;
          this.devicePhase = "TURN";
          return;
        }
        this.character.setState("walk", this.logicalAngle);
        return;
      }

      // ── Brief pause while the facing snaps toward the device ──────────────
      case "TURN": {
        this.character.setState("idle", device.faceAngle);
        this.deviceTimer += deltaTime;
        if (this.deviceTimer >= this.TURN_TIME) {
          // ENGAGED before onArrived: the one-way TURN→ENGAGED transition is
          // what makes the arrival callback fire exactly once.
          this.devicePhase = "ENGAGED";
          hooks.onArrived();
        }
        return;
      }

      // ── Idle at the device until the controller releases us ───────────────
      case "ENGAGED": {
        if (this.sitPhase === "SEATED") this._updateSeated();
        else this.character.setState("idle", device.faceAngle);
        return;
      }
    }
  }
}
