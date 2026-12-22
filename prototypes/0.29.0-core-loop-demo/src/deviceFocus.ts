/**
 * Device-focus camera controller — D0.1/D0.3 of issue #33
 * (brainstorming/device-focus-and-storage-trunk-plan.md).
 *
 * Deliberately NOT zoom level 1's own camera: that one is a free-look follow
 * camera (mouselook, pointer lock, per-frame player-derived position) and a
 * device screen needs a FIXED pose and a free cursor. This controller owns its
 * own PerspectiveCamera (FOV 50), swapped in with zoom.ts's idiom (assign
 * `window.gameRenderer.camera = cam`), and eases it in from the view the
 * player is in and back out to it:
 *
 *  - the ROOM VIEW (zoom level 2, the ortho camera): the flight starts at
 *    `playerPos + (22, 26, 22)` — the exact isometric camera offset
 *    (renderer.ts:67) — so the first perspective frame visually matches the
 *    orthographic framing before easing down to the device eye.
 *  - FIRST PERSON (zoom level 1, #328): it starts at the player's own eye.
 *    zoom.ts lends the picture (lendFirstPerson) and gets it back, looking at
 *    the device, when the focus is over. The level stays 1 all the while, so
 *    the room keeps the look it has from the inside: walls and roof solid.
 *
 * State machine:  IDLE → WALKING → FOCUSING → FOCUSED → RELEASING → IDLE
 *
 *  - WALKING   : player.navigateToDevice() drives the DevicePhase machine;
 *                the view's own camera stays live, clicks route normally.
 *  - FOCUSING  : ~450 ms smoothstep ease from that view to the device
 *                eye/anchor. From the room view the avatar fades out on the
 *                way (zoom.ts:418–430 fade pattern); in first person it is
 *                hidden already, and stays so.
 *  - FOCUSED   : avatar mesh hidden (zoom.ts:387–391 pattern), DeviceUI
 *                mounted into the #device-ui-host overlay, ui.update(dt)
 *                driven every frame.
 *  - RELEASING : reverse ease back to the view it came from; on completion
 *                that view has its camera again and player.releaseDevice()
 *                resumes any deferred seat/door/dest.
 *
 * Every exit path (Esc, WASD, canvas click, re-route request, force-release)
 * funnels through release() / forceRelease(), so the view (restoreView) and
 * player.releaseDevice() come back in exactly two places. `deviceSeq` guards
 * stale onArrived callbacks across re-entrant focus requests (mirrors
 * player.ts doorSeq).
 *
 * Module singleton — exported as `deviceFocus`, with `isDeviceFocusActive()`
 * for the input guards in zoom.ts and main.ts.
 */

import * as THREE from 'three';
import { rotateIsoOffset } from './cameraRig';
import type { DeviceTarget, DeviceUI } from './devices';
import type { Player } from './player';
import { movedDevice, type RoomShift } from './roomShift';
import { isFormFieldTarget } from './typingFocus';
import { FovZoom } from './firstPersonZoom';
import type { MultiScaleZoomView } from './zoom';

/**
 * PREPARING (TR2 of #35) sits between arrival and the camera ease: devices
 * with a DeviceTarget.prepare hook (the trunk's lid swing) hold there — the
 * view's own camera still live — until prepare's onReady fires, then the
 * ease begins. Input is treated as focused during PREPARING (isActive() true:
 * +/-/m suppressed, canvas clicks release) so the camera can't be yanked to
 * another zoom level mid-choreography.
 */
type FocusState = 'IDLE' | 'WALKING' | 'PREPARING' | 'FOCUSING' | 'FOCUSED' | 'RELEASING';

/** Ease duration each way (seconds) — plan §D0.1. */
const EASE_TIME = 0.45;
/**
 * The yaw-0 isometric camera offset from the look target (renderer.ts:67).
 * Ease endpoints swing it through rotateIsoOffset() so the flight departs
 * from / returns to whatever 45° detent the camera rig is parked on.
 */
const ISO_OFFSET = new THREE.Vector3(22, 26, 22);
/** Scratch vector for the rotated offset (avoids per-ease allocation). */
const ROTATED_ISO = new THREE.Vector3();
/** The focus camera's field of view before any wheel or pinch zoom. */
export const FOCUS_FOV = 50;
/**
 * 👁️ #328: how far down first person looks when a device lets go of it. The
 * tables and the trunk have you looking steeply down; at this tilt the device
 * is still in view, and so is the room to walk off into.
 */
const RETURN_TILT_MIN = -0.35;

/** A direction to look in, and how far ahead the look point is. */
interface Look {
  yaw: number;
  pitch: number;
  reach: number;
}

/** The look from `eye` to `at`; `yaw` stands in when `at` is straight up or down. */
function lookTo(eye: THREE.Vector3, at: THREE.Vector3, yaw: number): Look {
  const dx = at.x - eye.x;
  const dy = at.y - eye.y;
  const dz = at.z - eye.z;
  const flat = Math.hypot(dx, dz);
  return {
    yaw: flat > 1e-3 ? Math.atan2(dx, dz) : yaw,
    pitch: Math.atan2(dy, flat),
    reach: Math.max(0.1, Math.hypot(flat, dy)),
  };
}

/** The zoom view's handle, read off window (zoom.ts imports this module). */
function zoomView(): Partial<MultiScaleZoomView> | undefined {
  return (window as unknown as { multiScaleZoom?: Partial<MultiScaleZoomView> }).multiScaleZoom;
}

class DeviceFocusController {
  private state: FocusState = 'IDLE';
  /**
   * Re-entrancy token guarding stale onArrived callbacks: incremented on
   * every beginFocus, captured into the hooks closure, and compared when the
   * player reports arrival (mirror of player.ts doorSeq).
   */
  private deviceSeq = 0;

  private player: Player | null = null;
  /** Target set by the latest beginFocus; consumed (once) at onArrived. */
  private nextTarget: { seq: number; device: DeviceTarget; ui: DeviceUI } | null = null;
  /** The device/UI currently owning the camera (FOCUSING/FOCUSED/RELEASING). */
  private active: { device: DeviceTarget; ui: DeviceUI } | null = null;
  private uiMounted = false;
  /**
   * Release-then-continue hook (#33 M2): runs exactly once after a release
   * completes (camera + avatar restored, player released) — the wall
   * computer's EDIT ROOM button uses it to enter edit mode outside the focus.
   * Cleared without running on forceRelease (morph restart / room swap must
   * not resurrect a deferred continuation).
   */
  private pendingReleaseContinuation: (() => void) | null = null;

  private focusCam: THREE.PerspectiveCamera | null = null;
  private orthoCam: THREE.OrthographicCamera | null = null;
  /** 👁️ #328: the focus came from first person and goes back to it. */
  private fromFirstPerson = false;
  private host: HTMLDivElement | null = null;

  // Ease state (positions + look targets are lerped with smoothstep)
  private easeT = 0;
  private easeFromPos = new THREE.Vector3();
  private easeToPos = new THREE.Vector3();
  private easeFromLook = new THREE.Vector3();
  private easeToLook = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  /** 👁️ #328: first person's ease turns the look instead of sliding its
   *  point: the player may be looking the other way when they get there, and
   *  the straight line between the two points would pass through the camera. */
  private easeTurn: { from: Look; to: Look } | null = null;
  /** 🗄 lookFrom's ease, and whether the view is away from the device's own. */
  private viewT = 1;
  private viewAway = false;
  private viewFromPos = new THREE.Vector3();
  private viewToPos = new THREE.Vector3();
  private viewFromLook = new THREE.Vector3();
  private viewToLook = new THREE.Vector3();
  /**
   * 🔍 Wheel / pinch zoom of the focused view (firstPersonZoom.ts). Kept from
   * one focus to the next, so a player who sized the craps felt or an arcade
   * screen to their screen finds it that way next time; the eases carry the
   * field of view in from and back out to FOCUS_FOV.
   */
  private readonly zoom = new FovZoom(FOCUS_FOV);
  private easeFromFov = FOCUS_FOV;
  private easeToFov = FOCUS_FOV;

  constructor() {
    // Esc precedence (plan §D0.3), stacked so it never fights existing owners:
    //  (1) a focused text input owns Esc — blur only if it is OUR input.
    //      Guard on e.target, not document.activeElement (#31's lesson: the
    //      room-name editor replaceWith()s the input before the event bubbles
    //      here, leaving activeElement on <body>).
    //  (2) phone open → #31's handler owns Esc.
    //  (3) otherwise Esc releases an active focus.
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (target && isFormFieldTarget(target)) {
        if (this.host && this.host.contains(target)) target.blur(); // blur only
        return;
      }
      if (document.getElementById('spacephone-container')?.classList.contains('active')) {
        return; // #31 owns Esc while the phone is open
      }
      if (this.state === 'PREPARING' || this.state === 'FOCUSING' || this.state === 'FOCUSED') {
        e.preventDefault();
        this.release();
      }
    });
  }

  /**
   * True while the focus sequence owns the view/input (PREPARING/FOCUSING/
   * FOCUSED/RELEASING). During PREPARING the view's own camera is technically
   * still live, but input must already behave as focused — see FocusState.
   */
  public isActive(): boolean {
    return this.state === 'PREPARING' || this.ownsCamera();
  }

  /** True while the picture is the focus camera's: isActive() but PREPARING. */
  public ownsCamera(): boolean {
    return this.state === 'FOCUSING' || this.state === 'FOCUSED' || this.state === 'RELEASING';
  }

  /** Id of the device currently focused (or being approached), or null. Its
   *  value is the furniture item id (buildDeviceList sets device.id = item.id),
   *  so callers can match it against a furniture item — issue #60 E4 uses this
   *  to drop a focus whose item a remote edit moved/removed. */
  public getActiveDeviceId(): string | null {
    return this.active?.device.id ?? null;
  }

  /** Perspective camera currently rendering the focused device, or null. */
  public getCamera(): THREE.PerspectiveCamera | null {
    return this.ownsCamera() ? this.focusCam : null;
  }

  /** 🦊👁 #345: the lines the focus camera looks along, from and to, so
   *  World can keep other players' foxes out of them (sightline.ts). While
   *  it flies in: from where it is now to what it looks at now (the eased
   *  position and look), and the device's eye to its anchor, where it is
   *  going, so whoever will stand in the way is gone before the screens
   *  fill the view rather than half way down. Once there, that line alone.
   *  Empty otherwise, from the moment the release ease begins. */
  public getViews(): Array<{ eye: THREE.Vector3; anchor: THREE.Vector3 }> {
    if (!this.active || !this.focusCam) return [];
    const there = { eye: this.active.device.eye, anchor: this.active.device.anchor };
    if (this.state === 'FOCUSED') {
      return this.viewAway || this.viewT < 1 ? [{ eye: this.focusCam.position, anchor: this.currentLook }] : [there];
    }
    if (this.state === 'FOCUSING') return [{ eye: this.focusCam.position, anchor: this.currentLook }, there];
    return [];
  }

  /** 🔍 The focused view's wheel / pinch zoom, once the camera has arrived
   *  at the device; null otherwise. */
  public getZoom(): FovZoom | null {
    return this.state === 'FOCUSED' ? this.zoom : null;
  }

  /**
   * 🗄 A second look from the focused device (the computer desk's DRAWER
   * view): ease the camera to `eye`, looking at `look`, or back to the
   * device's own view with null. Only while FOCUSED; a release eases out from
   * wherever the camera is. Returns false when there is no focused view.
   */
  public lookFrom(eye: THREE.Vector3 | null, look?: THREE.Vector3): boolean {
    if (this.state !== 'FOCUSED' || !this.active || !this.focusCam) return false;
    this.viewFromPos.copy(this.focusCam.position);
    this.viewFromLook.copy(this.currentLook);
    if (eye && look) {
      this.viewToPos.copy(eye);
      this.viewToLook.copy(look);
      this.viewAway = true;
    } else {
      this.viewToPos.copy(this.active.device.eye);
      this.viewToLook.copy(this.active.device.anchor);
      this.viewAway = false;
    }
    this.viewT = 0;
    return true;
  }

  /** Step a lookFrom ease (FOCUSED only). */
  private stepView(dt: number): void {
    if (this.viewT >= 1 || !this.focusCam) return;
    this.viewT = Math.min(1, this.viewT + dt / EASE_TIME);
    const t = this.viewT;
    const s = t * t * (3 - 2 * t);
    this.focusCam.position.lerpVectors(this.viewFromPos, this.viewToPos, s);
    this.currentLook.lerpVectors(this.viewFromLook, this.viewToLook, s);
    this.focusCam.lookAt(this.currentLook);
  }

  /** Forget any second look (a new focus, or the focus gone). */
  private resetView(): void {
    this.viewT = 1;
    this.viewAway = false;
  }

  /** 📐 The room's measure moved, and all that is in the room with it
   *  (World.followRoomShift): the picture of a device in use stays the same. */
  public shiftBy(by: RoomShift): void {
    if (this.active) this.active.device = movedDevice(this.active.device, by);
    if (this.nextTarget) this.nextTarget.device = movedDevice(this.nextTarget.device, by);
    const at = [
      this.easeFromPos, this.easeToPos, this.easeFromLook, this.easeToLook, this.currentLook,
      this.viewFromPos, this.viewToPos, this.viewFromLook, this.viewToLook,
    ];
    if (this.focusCam) at.push(this.focusCam.position);
    for (const p of at) p.set(p.x + by.x, p.y, p.z + by.z);
  }

  /** Current controller state (debug/verification handle). */
  public getState(): FocusState {
    return this.state;
  }

  /** Replace the UI while keeping the current focused camera/device in place. */
  public replaceFocusedUI(ui: DeviceUI): boolean {
    if (this.state !== 'FOCUSED' || !this.active || !this.host) return false;
    this.active.ui.unmount();
    this.active = { device: this.active.device, ui };
    ui.mount(this.host);
    return true;
  }

  /**
   * Walk the player to the device and focus on arrival. Safe to call from any
   * state: while another focus is active the player defers the request
   * (pendingDevice) and asks for a release first; while walking to a
   * different device the approach is re-routed.
   */
  public beginFocus(player: Player, device: DeviceTarget, ui: DeviceUI): void {
    // Re-focus of the device that is ALREADY mid-choreography (PREPARING/
    // FOCUSING/FOCUSED) must not bump deviceSeq — the player-side machine
    // no-ops for the same device without adopting new hooks, so a bumped seq
    // would orphan the in-flight onReady/onArrived and wedge the controller.
    // (Unreachable via canvas clicks today — they release first — but cheap
    // insurance for console calls and future callers.)
    if (this.state !== 'IDLE' && this.state !== 'WALKING' && this.active?.device.id === device.id) return;
    this.player = player;
    const seq = ++this.deviceSeq;
    this.nextTarget = { seq, device, ui };
    if (this.state === 'IDLE') this.state = 'WALKING';
    player.navigateToDevice(device, {
      onArrived: () => this.onArrived(seq),
      requestRelease: () => this.release(),
    });
  }

  /**
   * Begin the release ease (FOCUSED, mid-FOCUSING, or PREPARING). No-op in
   * every other state, so repeated WASD/click/Esc release requests are
   * harmless. Release-side device choreography (DeviceTarget.onRelease — the
   * trunk lid closing) is fired here and runs in PARALLEL with the camera
   * ease (plan §TR2: unmount → closeLid ∥ ease).
   */
  public release(): void {
    if (this.state === 'PREPARING') {
      // The camera was never swapped — just reverse the prepare choreography
      // and hand control straight back (no ease to run).
      this.active?.device.onRelease?.();
      this.state = 'IDLE';
      this.active = null;
      this.player?.releaseDevice();
      return;
    }
    if (this.state !== 'FOCUSED' && this.state !== 'FOCUSING') return;
    const player = this.player;
    if (!player || !this.focusCam) { this.forceRelease(); return; }

    if (this.uiMounted && this.active) {
      this.active.ui.unmount();
      this.uiMounted = false;
    }
    this.active?.device.onRelease?.(); // e.g. trunk lid close, parallel to the ease

    // Reverse ease from wherever the camera currently is.
    this.easeFromPos.copy(this.focusCam.position);
    this.easeFromLook.copy(this.currentLook);
    this.easeFromFov = this.focusCam.fov;
    this.easeT = 0;
    if (this.fromFirstPerson) {
      // 👁️ #328: back to the player's own eye, turned to the device.
      const back = this.firstPersonReturn();
      if (!back) { this.finishRelease(); return; } // that view is gone: nowhere to fly
      this.easeToPos.copy(back.eye);
      this.easeToFov = back.fov;
      this.easeTurn = { from: lookTo(this.easeFromPos, this.easeFromLook, back.look.yaw), to: back.look };
    } else {
      // Back to the exact iso offset over the player (who cannot move while
      // ENGAGED), on the camera rig's current rotation detent.
      const playerPos = player.getPosition();
      this.easeToPos.copy(playerPos).add(rotateIsoOffset(ISO_OFFSET, ROTATED_ISO));
      this.easeToLook.set(playerPos.x, playerPos.y + 0.6, playerPos.z);
      this.easeToFov = FOCUS_FOV;
      this.easeTurn = null;
      player.mesh.visible = true; // fades back in during the ease
    }
    this.state = 'RELEASING';
  }

  /**
   * Release the focus, then run `continuation` once the release has fully
   * completed (camera restored, player released) — additive #33 M2 hook for
   * the EDIT ROOM entry, which must not be nested inside a live focus. When
   * no focus is active the continuation runs immediately. It runs in the view
   * the focus came from: what needs the room view asks for it
   * (World.inRoomView).
   */
  public releaseThen(continuation: () => void): void {
    if (this.state !== 'FOCUSED' && this.state !== 'FOCUSING') {
      continuation();
      return;
    }
    this.pendingReleaseContinuation = continuation;
    this.release();
  }

  /**
   * Instant, no-ease teardown (morph restart / room swap — plan §D0.3).
   * Restores the view's camera + avatar and releases the player immediately.
   */
  public forceRelease(): void {
    this.pendingReleaseContinuation = null; // never resurrect across a force-release
    if (this.state === 'IDLE') return;
    if (this.uiMounted && this.active) {
      this.active.ui.unmount();
      this.uiMounted = false;
    }
    this.active?.device.onRelease?.(); // reverse any prepare choreography
    const hadCamera = this.ownsCamera();
    const look = hadCamera && this.fromFirstPerson ? this.firstPersonReturn()?.look : undefined;
    this.state = 'IDLE';
    this.active = null;
    this.nextTarget = null;
    this.resetView();
    if (hadCamera) this.restoreView(look);
    this.player?.releaseDevice();
  }

  /** Drive eases + the focused UI. Called every frame from World.update. */
  public update(dt: number): void {
    if (this.state === 'FOCUSING') {
      const s = this.stepEase(dt);
      if (!this.fromFirstPerson) this.applyAvatarOpacity(1 - s);
      if (this.easeT >= 1) {
        // Arrived at the device eye — hide the avatar (zoom.ts:387–391
        // pattern) and mount the UI.
        if (this.player) this.player.mesh.visible = false;
        this.zoom.snap();
        this.state = 'FOCUSED';
        if (this.active) {
          this.active.ui.mount(this.ensureHost());
          this.uiMounted = true;
        }
      }
    } else if (this.state === 'FOCUSED') {
      this.stepView(dt);
      if (this.focusCam) this.setFov(this.zoom.step(dt));
      this.active?.ui.update(dt);
    } else if (this.state === 'RELEASING') {
      const s = this.stepEase(dt);
      if (!this.fromFirstPerson) this.applyAvatarOpacity(s);
      if (this.easeT >= 1) this.finishRelease();
    }
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** Player has arrived at the device front, facing it (DevicePhase ENGAGED). */
  private onArrived(seq: number): void {
    // Stale arrival from a cancelled/replaced focus request → ignore.
    if (seq !== this.deviceSeq || !this.nextTarget || this.nextTarget.seq !== seq) return;

    // Only engage from the plain isometric room view (zoom level 2, the ortho
    // camera live) or from first person (level 1, #328). Otherwise let the
    // player go rather than corrupt the camera swap.
    const zoomLevel = zoomView()?.getLevel?.() ?? 2;
    const cam = window.gameRenderer?.camera;
    const roomCam = zoomLevel === 2 && cam instanceof THREE.OrthographicCamera ? cam : null;
    if (this.isActive() || (!roomCam && zoomLevel !== 1)) {
      this.nextTarget = null;
      if (this.state === 'WALKING') this.state = 'IDLE';
      this.player?.releaseDevice();
      return;
    }

    this.orthoCam = roomCam;
    this.fromFirstPerson = !roomCam;
    this.active = { device: this.nextTarget.device, ui: this.nextTarget.ui };
    this.nextTarget = null;

    // Pre-focus choreography (TR2): devices with a prepare hook (trunk lid)
    // hold in PREPARING — the view's camera live, avatar standing at the
    // device — until onReady, then the ease begins. deviceSeq guards a stale onReady
    // (release/re-route during the choreography bumps the seq).
    const device = this.active.device;
    if (device.prepare) {
      this.state = 'PREPARING';
      device.prepare(() => {
        if (seq !== this.deviceSeq || this.state !== 'PREPARING') return;
        this.startFocusing();
      });
      return;
    }
    this.startFocusing();
  }

  /** Swap to the focus camera and start the ease (from onArrived/PREPARING). */
  private startFocusing(): void {
    // Re-validate the camera: PREPARING suppresses zoom input (isActive()),
    // but if anything swapped the camera during the choreography, abort
    // cleanly instead of corrupting the restore-on-exit chain.
    const lent = this.active && this.fromFirstPerson ? zoomView()?.lendFirstPerson?.() ?? null : null;
    const inPlace = this.fromFirstPerson
      ? lent !== null
      : this.orthoCam !== null && window.gameRenderer?.camera === this.orthoCam;
    if (!this.active || !inPlace) {
      this.active?.device.onRelease?.();
      this.state = 'IDLE';
      this.active = null;
      this.player?.releaseDevice();
      return;
    }

    if (!this.focusCam) {
      this.focusCam = new THREE.PerspectiveCamera(
        FOCUS_FOV, window.innerWidth / window.innerHeight, 0.05, 1000,
      );
      window.addEventListener('resize', () => {
        if (this.focusCam) {
          this.focusCam.aspect = window.innerWidth / window.innerHeight;
          this.focusCam.updateProjectionMatrix();
        }
      });
    }

    const player = this.player;
    if (!player) return; // unreachable — beginFocus always sets it
    const { eye, anchor } = this.active.device;
    this.easeToPos.copy(eye);
    this.easeToLook.copy(anchor);
    if (lent) {
      // 👁️ #328: first person flies from the player's own eye.
      const to = lookTo(eye, anchor, lent.yaw);
      const from = { yaw: lent.yaw, pitch: lent.pitch, reach: Math.max(0.1, lent.eye.distanceTo(anchor)) };
      this.easeFromPos.copy(lent.eye);
      this.easeTurn = { from, to };
      this.easeFromFov = lent.fov;
    } else {
      // Iso-offset continuity: the perspective flight starts at the exact
      // apparent isometric viewpoint (at the rig's current rotation detent),
      // then eases down to the device eye.
      const playerPos = player.getPosition();
      this.easeFromPos.copy(playerPos).add(rotateIsoOffset(ISO_OFFSET, ROTATED_ISO));
      this.easeFromLook.set(playerPos.x, playerPos.y + 0.6, playerPos.z);
      this.easeTurn = null;
      this.easeFromFov = FOCUS_FOV;
    }
    this.easeToFov = this.zoom.targetFov();
    this.easeT = 0;
    this.state = 'FOCUSING';
    this.stepEase(0);
    (window.gameRenderer as { camera: THREE.Camera }).camera = this.focusCam;
    this.resetView();
  }

  /** Advance the current ease; positions the camera; returns smoothstep(t). */
  private stepEase(dt: number): number {
    this.easeT = Math.min(1, this.easeT + dt / EASE_TIME);
    const t = this.easeT;
    const s = t * t * (3 - 2 * t); // smoothstep
    if (this.focusCam) {
      this.focusCam.position.lerpVectors(this.easeFromPos, this.easeToPos, s);
      if (this.easeTurn) this.turnLook(this.easeTurn, s);
      else this.currentLook.lerpVectors(this.easeFromLook, this.easeToLook, s);
      this.focusCam.lookAt(this.currentLook);
      // 🔍 In: from the plain view to the player's zoom. Out: back to plain.
      this.setFov(this.easeFromFov + (this.easeToFov - this.easeFromFov) * s);
    }
    return s;
  }

  /** 👁️ Turn the look part way (`s`) from one direction to another, the short
   *  way round, from where the camera is now. */
  private turnLook({ from, to }: { from: Look; to: Look }, s: number): void {
    if (!this.focusCam) return;
    const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
    const yaw = from.yaw + turn * s;
    const pitch = from.pitch + (to.pitch - from.pitch) * s;
    const reach = from.reach + (to.reach - from.reach) * s;
    this.currentLook
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(reach)
      .add(this.focusCam.position);
  }

  /** 👁️ #328: where first person takes over again: the player's eye, turned to
   *  the device they were at. Null when that view is not there to go back to. */
  private firstPersonReturn(): { eye: THREE.Vector3; fov: number; look: Look } | null {
    const rest = zoomView()?.firstPersonRest?.() ?? null;
    if (!rest || !this.active) return null;
    const { anchor, faceAngle } = this.active.device;
    const look = lookTo(rest.eye, anchor, faceAngle);
    return { ...rest, look: { ...look, pitch: Math.max(RETURN_TILT_MIN, look.pitch) } };
  }

  private setFov(fov: number): void {
    if (!this.focusCam || this.focusCam.fov === fov) return;
    this.focusCam.fov = fov;
    this.focusCam.updateProjectionMatrix();
  }

  /** Give the picture back to the view the focus came from, and the avatar
   *  as that view shows it. `look`: which way first person looks from here. */
  private restoreView(look?: Look): void {
    if (this.fromFirstPerson) {
      zoomView()?.resumeFirstPerson?.(look?.yaw, look?.pitch);
      return;
    }
    if (this.orthoCam) {
      (window.gameRenderer as { camera: THREE.Camera }).camera = this.orthoCam;
    }
    if (this.player) {
      this.applyAvatarOpacity(1);
      this.player.mesh.visible = true;
    }
  }

  /** Restore the view's camera + avatar and hand control back to the player. */
  private finishRelease(): void {
    const look = this.fromFirstPerson ? this.easeTurn?.to : undefined;
    this.state = 'IDLE';
    this.active = null;
    this.resetView();
    this.restoreView(look);
    // releaseDevice resumes any deferred seat/door/dest/device request.
    this.player?.releaseDevice();
    // Release-then-continue (#33 M2): run AFTER the camera/player restore so
    // the continuation starts from the plain view.
    const continuation = this.pendingReleaseContinuation;
    this.pendingReleaseContinuation = null;
    continuation?.();
  }

  /** Avatar fade during the eases (zoom.ts:418–430 / 452–466 pattern). */
  private applyAvatarOpacity(opacity: number): void {
    const mesh = this.player?.mesh;
    if (!mesh) return;
    mesh.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const mat = child.material as THREE.Material & { opacity: number };
        mat.transparent = true;
        // Respect design opacity (e.g. the outfit visor's 0.35) — same contract
        // as zoom.ts's avatar fade. A blanket 1.0 restore would leave
        // translucent accessories permanently opaque after one focus cycle.
        mat.opacity = ((mat.userData?.baseOpacity as number) ?? 1) * opacity;
        mat.needsUpdate = true;
      }
    });
  }

  /** Full-screen inert overlay the DeviceUI panels mount into. */
  private ensureHost(): HTMLElement {
    if (!this.host) {
      this.host = document.createElement('div');
      this.host.id = 'device-ui-host';
      // pointer-events: none — the host itself never swallows canvas clicks;
      // each DeviceUI panel re-enables pointer-events and stops propagation
      // (plan §D0.3). z-index 4500: above the zoom overlay (3500), below the
      // SpacePhone (5000 — Tab stays live) and the docking pane (6000).
      this.host.style.cssText = 'position: fixed; inset: 0; z-index: 4500; pointer-events: none;';
      document.body.appendChild(this.host);
    }
    return this.host;
  }
}

/** Module singleton (plan §D0.1). */
export const deviceFocus = new DeviceFocusController();

/** Input-guard helper for zoom.ts (+/-) and main.ts ('m'). */
export function isDeviceFocusActive(): boolean {
  return deviceFocus.isActive();
}

/** 👁️ #328: first person's picture is lent to the device (zoom.ts's tick). */
export function deviceFocusOwnsCamera(): boolean {
  return deviceFocus.ownsCamera();
}

// Permanent debug handle (kept deliberately — used for runtime verification
// of the focus state machine from the console; see PR #33 D0 evidence).
(window as unknown as { __deviceFocus: DeviceFocusController }).__deviceFocus = deviceFocus;
