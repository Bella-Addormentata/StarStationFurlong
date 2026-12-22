/**
 * 🪐 Multi-Scale Zoom View and Context System - Phase 2
 *
 * Implements an interactive multi-scale system supporting keyboard manual view shifts
 * using standard "+" and "-" keys (or keyboard "= / -" triggers).
 *
 * Zoom levels / Views:
 *   1. FIRST PERSON — Zoomed inside the lobby platform.
 *   2. ROOM VIEW (DEFAULT) — Standard locked isometric 3D render of the platform.
 *   3. OUTSIDE ROOM — Outside grid of connected modules & node docking corridors.
 *   4. SPACE STATION — Grid structure of the entire H-shaped Space Station base.
 *   5. PLANET ORBIT — Lagrange orbits around Planet Sovereign, showcasing L1-L5 pockets.
 *   6. SOLAR SYSTEM — OpenTTD-style heliocentric grid of orbits and planets.
 *   7. GALAXY VIEW — Spiral starfield projection grid.
 *   8. UNIVERSE VIEW — Linked stellar nodes across deep expansion lines.
 *
 * Re-uses shared visual coordinate grids and projects 3D-shaded vectors on top.
 */

import * as THREE from 'three';
import { isExteriorOrbitView, setExteriorActive, setExteriorOrbitView } from './exteriorView';
import { deviceFocusOwnsCamera, isDeviceFocusActive } from './deviceFocus';
import { rotateIsoOffset } from './cameraRig';
import { STAND_EYE_OFFSET } from './player';
import { isFormFieldTarget } from './typingFocus';
import { FovZoom } from './firstPersonZoom';
import { isTurnKey, turnKeyDirection, turnYawStep } from './firstPersonTurn';

// Base (yaw-0) isometric offsets for the ortho levels — the camera rig
// (cameraRig.ts) swings these around Y by the current 45°-detent azimuth,
// so every level snap below lands on whatever angle the player rotated to.
/**
 * 👁️ First-person eye height above the player's mesh root.
 *
 * Delegates to the Player, which knows the active pose: the rig hangs off a
 * per-pose rootY, so a seated fox's head sits lower relative to its mesh root
 * than a standing one's. A flat 1.25 was correct only while every chair left
 * the mesh root on the floor and the two errors cancelled; chairs now carry a
 * real sitY, so the camera has to follow the pose. Falls back to the standing
 * offset whenever the player handle is not up yet.
 */
function eyeOffset(): number {
  const p = (window as any).world?.getPlayer?.();
  return typeof p?.getEyeOffset === 'function' ? p.getEyeOffset() : STAND_EYE_OFFSET;
}

const ISO_BASE_L2 = new THREE.Vector3(22, 26, 22);
const ISO_BASE_L3 = new THREE.Vector3(34, 38, 34);
const ISO_BASE_L4 = new THREE.Vector3(48, 54, 48);

/** 👁️ #328: a first-person view: where the eye is, which way it looks (the
 *  mouse-look's angles) and how wide. */
export interface FirstPersonView {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  fov: number;
}

export interface ZoomScaleDef {
  level: number;
  name: string;
  gridColor: string;
  focusId: string;
  fuelCostMultiplier: number;
  description: string;
}

export const ZOOM_LEVELS: ZoomScaleDef[] = [
  {
    level: 1,
    name: 'FIRST-PERSON CLONE CAMERA',
    gridColor: 'rgba(0, 212, 255, 0.25)',
    focusId: 'lobby-interior',
    fuelCostMultiplier: 0,
    description: 'Direct first-person ocular perspective. Interacting with local seats and terminals.',
  },
  {
    level: 2,
    name: 'ROOM VIEW (BASE COZY LOBBY)',
    gridColor: 'rgba(212, 168, 75, 0.18)',
    focusId: 'lobby-room',
    fuelCostMultiplier: 0,
    description: 'Standard isometric parallel-projection of current lounge. Interactive seat maps active.',
  },
  {
    level: 3,
    name: 'STATION VIEW (OUTSIDE)',
    gridColor: 'rgba(212, 80, 75, 0.22)',
    focusId: 'module-structures',
    fuelCostMultiplier: 1,
    description: 'Visual grid wireframe of connected module expansions. View of local capsule docking tunnels.',
  },
  {
    level: 4,
    name: 'SPACE STATION ENTIRE ASSEMBLY',
    gridColor: 'rgba(0, 230, 118, 0.20)',
    focusId: 'h-station',
    fuelCostMultiplier: 2,
    description: 'H-Shaped Sovereign modular platform outline. Visualizing solar panels and thruster rigs.',
  },
  {
    level: 5,
    name: 'PLANET ORBITAL LAGRANGE REGIONS',
    gridColor: 'rgba(255, 179, 0, 0.20)',
    focusId: 'sovereign-orbit',
    fuelCostMultiplier: 4,
    description: 'orbital path of Sovereign II. Tracking co-orbital stable slots L4 and L5.',
  },
  {
    level: 6,
    name: 'SOLAR SYSTEM HELIOCENTRIC COOMMS',
    gridColor: 'rgba(156, 39, 176, 0.20)',
    focusId: 'sol-prime-system',
    fuelCostMultiplier: 8,
    description: 'OpenTTD-style map tracking orbits of inner bodies and asteroid fields around Sol.',
  },
  {
    level: 7,
    name: 'GALAXY SPIRAL CLUSTER',
    gridColor: 'rgba(233, 30, 99, 0.15)',
    focusId: 'orion-arm',
    fuelCostMultiplier: 16,
    description: 'Spiral starfield coordinate grid of Orion-Cygnus arm. Uncharted hyper-lanes active.',
  },
  {
    level: 8,
    name: 'UNIVERSE SEED LINKAGES',
    gridColor: 'rgba(121, 85, 72, 0.18)',
    focusId: 'infinite-seed',
    fuelCostMultiplier: 32,
    description: 'Infinite serverless seed networks connecting clusters in deep expanding paths.',
  }
];

/** 🪐 Issue 218: level 3's second step, the planet view. */
const PLANET_VIEW_NAME = 'PLANET ORBIT VIEW';

// 🪐 Mouse-Look / Free Look states for First Person Level 1
let yaw = 0;   // Left-Right rotation (radians)
let pitch = 0; // Up-Down rotation (radians)
/** How far up or down the player can look, so the view cannot flip over. */
const MAX_PITCH = Math.PI * 0.45;
let initializedMouseLookOffset = false;
let perspectiveCamera: THREE.PerspectiveCamera | null = null;
/** 🔍 The free-look camera's field of view, before any wheel or pinch zoom. */
const FIRST_PERSON_FOV = 65;
/** 🔍 Wheel and pinch zoom of the free-look view; back to normal whenever
 *  the view leaves first person. */
const firstPersonFov = new FovZoom(FIRST_PERSON_FOV);
let firstPersonFovAt = 0;
/** 🧭 Q / E held down for keyboard turning in first person (firstPersonTurn.ts). */
const turnKeysHeld = new Set<string>();
let orthographicCamera: THREE.OrthographicCamera | null = null;

// 🟢 Transition / Animation states
let isTransitioningFirstPerson = false;
let transitionProgress = 0.0; // 0.0 to 1.0
let transitionStartPos = new THREE.Vector3();
let transitionTargetPos = new THREE.Vector3();

// Eyelid Blink state (for zooming out)
let isBlinking = false;
let blinkProgress = 0.0; // 0.0 to 1.0 (0=open, 0.5=fully closed, 1.0=fully open again)
let pendingZoomOutAction = false;

/** 🚪🔒 True while the view must stay first person (the sealed airlock: only
 *  the closed vestibule is drawn while the room is swapped behind it). */
let cameraModeLocked: () => boolean = () => false;
export function setCameraModeLock(locked: () => boolean): void {
  cameraModeLocked = locked;
}

// ── First-person pointer-lock click model (#49) ──────────────────────────────
// While LOCKED the mouse is hidden and drives look-around; a click frees the
// cursor for interaction (seats / doors / floor-walk raycasts in main.ts's
// onCanvasClick). A subsequent click on INACTIVE space (no interactive hit)
// re-engages the lock. Esc (browser-native unlock) degrades to the same
// unlocked-interaction state. This flag swallows the click event paired with
// the unlocking mousedown — its coordinates are frozen at the lock point and
// must never reach the raycaster.
// Timestamped (review F2): if the paired click never reaches onCanvasClick
// (stopPropagation surfaces, non-primary buttons), a stale flag must not eat
// the NEXT legitimate click — consumption honors it only within this window.
let fpUnlockClickPendingAt = 0;
const FP_UNLOCK_CLICK_TTL_MS = 300;

/**
 * M-dep of #33 (diegetic-maps ruling): levels 3–8 are non-diegetic canvas
 * fiction, deprecated in favour of in-world devices (M4 map table). zoomOut()
 * clamps at level 2 unless `?devzoom=1` (same URL-flag pattern as ?vestibule=
 * / ?deviceprops=). Levels 1↔2 — both ruling-compliant — keep working either
 * way, including the first-person transition and the eyelid blink. The
 * level 3–8 renderer below is deliberately KEPT: it stays demoable behind the
 * flag during the transition, and world.ts's capsule show-hide at level ≥ 3
 * remains the seed of the future exterior renderer.
 */
const DEVZOOM = new URLSearchParams(window.location.search).get('devzoom') === '1';

export class MultiScaleZoomView {
  private roomViewCallbacks: Array<() => void> = [];
  private overlay: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private currentLevel = 2; // Default Room View
  private starsSeed: Array<{ x: number; y: number; size: number }> = [];
  
  // Custom interactive worlds for selection details in upper views
  private sectorBodies: Array<{ id: string; name: string; type: string; ext: string; fuel: number; eta: number; x: number; y: number }> = [];
  private selectedSectorBody: any = null;

  constructor() {
    this.generateStars();
    this.generateSectorBodies();
  }

  private generateStars() {
    for (let i = 0; i < 150; i++) {
      this.starsSeed.push({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 1.5 + 0.5
      });
    }
  }

  private generateSectorBodies() {
    this.sectorBodies = [
      { id: 'world-aris', name: 'ARIS SECTOR', type: 'Volcanic Core', ext: 'Mineral Rich', fuel: 15, eta: 45, x: 200, y: 150 },
      { id: 'world-sovereign', name: 'SOVEREIGN CLUSTER', type: 'Terra World', ext: 'Atmosphere Pockets', fuel: 24, eta: 72, x: 450, y: 300 },
      { id: 'world-silent', name: 'THE SILENT BELT', type: 'Asteroid Field', ext: 'Debris Ore', fuel: 35, eta: 105, x: 300, y: 480 },
      { id: 'world-deep', name: 'OUTER REFUGE L5', type: 'Lagrange Anchor', ext: 'Uncharted', fuel: 50, eta: 150, x: 600, y: 220 }
    ];
  }

  public mount(parentEl: HTMLElement) {
    this.overlay = document.createElement('div');
    this.overlay.id = 'multiscale-zoom-overlay';
    this.overlay.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: transparent;
      z-index: 3500;
      pointer-events: none; /* Let clicks pass through to 3D when Zoom level <=2 */
      color: #d4a84b;
      font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
      box-sizing: border-box;
      user-select: none;
    `;

    // Visual Canvas UI
    this.canvas = document.createElement('canvas');
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
    this.canvas.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      z-index: 10;
      pointer-events: none;
    `;
    this.overlay.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // Overlay Header Indicator
    const indicator = document.createElement('div');
    indicator.id = 'zoom-hud-indicator';
    indicator.style.cssText = `
      position: absolute;
      top: 24px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(4, 8, 22, 0.90);
      padding: 10px 24px;
      border-radius: 20px;
      border: 1px solid rgba(212, 168, 75, 0.28);
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 1.5px;
      box-shadow: 0 4px 18px rgba(0,0,0,0.8);
      z-index: 100;
      text-align: center;
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.4s, visibility 0.4s;
    `;
    // No permanent info box (owner request): the pill starts hidden and only
    // TOASTS for a moment on an actual level change (updateViewContext) — so
    // the first-person controls hint still appears when you enter level 1,
    // then the screen goes clean again.
    this.overlay.appendChild(indicator);

    // Context Sidebar details for upper views (levels >= 3)
    const sidebar = document.createElement('div');
    sidebar.id = 'zoom-sidebar';
    // Starts below the top-right view cross (cameraRig, #223), which now
    // holds that corner from top 24px down to ~124px.
    sidebar.style.cssText = `
      position: absolute;
      top: 140px;
      right: 24px;
      width: 320px;
      background: rgba(4, 8, 22, 0.92);
      border: 1px solid rgba(212, 168, 75, 0.22);
      padding: 20px;
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.85);
      z-index: 100;
      display: none;
      flex-direction: column;
      gap: 12px;
      pointer-events: auto; /* Allow interactions on details cards */
    `;
    this.overlay.appendChild(sidebar);

    parentEl.appendChild(this.overlay);

    // Listeners for keyboard "+" and "-" zoom adjustments
    this.setupListeners();
  }

  private setupListeners() {
    // Free mouse-look handler inside Level 1 (First Person Perspective).
    // #49 click model: look-around runs ONLY while the pointer is locked.
    // Unlocked = interaction mode — the visible cursor must be able to travel
    // to seats/doors/floor without spinning the view. (The old unlocked
    // fallback steered the camera by absolute cursor offset, which made
    // clicking anything in first person impossible.)
    window.addEventListener('mousemove', (e) => {
      if (this.currentLevel !== 1) return;
      if (!document.pointerLockElement) return;

      // Accumulate rotation deltas based on mouse movement relative offsets
      const sensitivity = 0.003;

      yaw -= e.movementX * sensitivity;
      pitch -= e.movementY * sensitivity;

      // Constrain vertical look so the player cannot flip upside down
      pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
    });

    // #49 click model, unlock half: a click WHILE LOCKED frees the cursor for
    // interaction. The paired click event is swallowed via
    // fpUnlockClickPending (consumed by main.ts's onCanvasClick). Re-locking
    // on inactive-space clicks also lives in onCanvasClick — only it knows
    // whether the click hit anything interactive.
    window.addEventListener('mousedown', (e) => {
      if (this.currentLevel !== 1) return;
      // Primary button only (review F1): right/middle mousedown never fires a
      // paired click, so arming the swallow flag for them would eat the next
      // legitimate left click.
      if (e.button !== 0) return;
      if (document.pointerLockElement) {
        fpUnlockClickPendingAt = performance.now();
        document.exitPointerLock?.();
      }
    });

    window.addEventListener('keydown', (e) => {
      // Ignore toggling when focused in inputs. The event's TARGET, not
      // document.activeElement: an editor that replaceWith()s its input
      // before the event bubbles leaves activeElement on <body> (#31).
      if (isFormFieldTarget(e.target as HTMLElement | null)) {
        return;
      }

      // Suppress zoom hotkeys while the SpacePhone is open (#20 shell views
      // like home/contacts/bank hold no focused input, so the guard above no
      // longer covers the phone-open case on its own).
      if (document.getElementById('spacephone-container')?.classList.contains('active')) {
        return;
      }

      // Suppress zoom hotkeys while a device focus owns the camera (#33
      // D0.3 — the focus controller swaps in its own perspective camera;
      // a zoom level change mid-focus would fight it for the swap).
      if (isDeviceFocusActive()) {
        return;
      }

      // 🧭 Q / E turn the first-person view while held (the helm's stick
      // takes them first, in the capture phase, for strafing). In the room
      // view they turn the standing avatar in place, one facing per press.
      if (isTurnKey(e.code)) {
        turnKeysHeld.add(e.code);
        const dir = turnKeyDirection(e.code);
        if (this.currentLevel === 2 && !e.repeat && dir !== 0) {
          (window as any).world?.getPlayer()?.turnInPlace(dir);
        }
        return;
      }

      if (e.key === '-' || e.key === 'Subtract') {
        this.zoomOut();
      } else if (e.key === '+' || e.key === '=' || e.key === 'Add') {
        this.zoomIn();
      }
    });

    // Unguarded, like input.ts's keyup: a key let go anywhere stops the turn.
    window.addEventListener('keyup', (e) => {
      turnKeysHeld.delete(e.code);
    });
    window.addEventListener('blur', () => turnKeysHeld.clear());

    window.addEventListener('resize', () => {
      if (this.canvas) {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
      }
    });

    // Custom Canvas Click routing for upper views (level 3 is the 3D exterior
    // view — exteriorView.ts owns its clicks; the schematic starts at 4)
    window.addEventListener('click', (e) => {
      if (this.currentLevel <= 3 || !this.canvas) return;
      
      const rect = this.canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      // Handle interactive targets for levels >= 6 (Solar / Galaxy scale)
      if (this.currentLevel >= 6) {
        for (const item of this.sectorBodies) {
          const distance = Math.hypot(item.x - clickX, item.y - clickY);
          if (distance <= 20) {
            this.selectSectorBody(item);
            return;
          }
        }
      }
    });
  }

  public getLevel(): number {
    return this.currentLevel;
  }

  /** Enter level-1 first person from the normal room view, facing the seat. */
  public requestFirstPerson(faceAngle?: number): void {
    if ((this.currentLevel !== 1 && this.currentLevel !== 2) || isDeviceFocusActive()) return;
    if (faceAngle !== undefined) {
      yaw = faceAngle;
      pitch = 0;
    }
    if (this.currentLevel === 2) this.zoomIn();
  }

  /**
   * 🚶🧭 Turn the first-person look to `heading` (radians, same convention as
   * the mouse-look yaw), keeping the up/down tilt. Used on arrival through a
   * door so the view faces straight into the new room. Does nothing outside
   * first person: the room views have their own camera.
   */
  public faceFirstPersonHeading(heading: number): void {
    if (this.currentLevel !== 1 || !Number.isFinite(heading)) return;
    yaw = heading;
  }

  /**
   * 🚪🔒 Ease the first-person look toward `heading` over `dt` seconds, so a
   * scripted walk through a tube turns the view round its bends. `ease` is
   * the turn's time constant in seconds. Does nothing outside first person.
   */
  public steerFirstPersonHeading(heading: number, dt: number, ease = 0.25): void {
    if (this.currentLevel !== 1 || !Number.isFinite(heading) || !(dt > 0)) return;
    const d = Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw));
    yaw += d * (1 - Math.exp(-dt / ease));
  }

  /** 🚪🔒 The first-person look's heading; null outside first person. */
  public getFirstPersonHeading(): number | null {
    return this.currentLevel === 1 ? yaw : null;
  }

  /**
   * 👁️ #328: lend first person's picture to a device focus (deviceFocus.ts):
   * the view it eases in from, as the camera has it now. The level stays 1,
   * so the room keeps its look from the inside; tick() leaves the camera
   * alone until resumeFirstPerson. The pointer is freed for the device. Null
   * outside first person.
   */
  public lendFirstPerson(): FirstPersonView | null {
    if (this.currentLevel !== 1 || !perspectiveCamera) return null;
    // Still flying in from the room view: the device takes it from there.
    isTransitioningFirstPerson = false;
    const player = (window as any).world?.getPlayer?.();
    if (player?.mesh) player.mesh.visible = false;
    turnKeysHeld.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    fpUnlockClickPendingAt = 0;
    const ahead = perspectiveCamera.getWorldDirection(new THREE.Vector3());
    return {
      eye: perspectiveCamera.position.clone(),
      yaw: Math.atan2(ahead.x, ahead.z),
      pitch: Math.asin(Math.max(-1, Math.min(1, ahead.y))),
      fov: perspectiveCamera.fov,
    };
  }

  /** 👁️ #328: where first person will be when a device gives it back: the
   *  player's eye as they stand or sit, and the zoom they had. Null outside
   *  first person. */
  public firstPersonRest(): { eye: THREE.Vector3; fov: number } | null {
    if (this.currentLevel !== 1) return null;
    const at = (window as any).world?.getPlayer?.()?.getPosition?.();
    if (!at) return null;
    return { eye: new THREE.Vector3(at.x, at.y + eyeOffset(), at.z), fov: firstPersonFov.targetFov() };
  }

  /** 👁️ #328: the device is done with the picture: first person again, looking
   *  along `heading` and `tilt` (as it did before, when left out). */
  public resumeFirstPerson(heading = yaw, tilt = pitch): void {
    if (this.currentLevel !== 1) return;
    yaw = heading;
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, tilt));
    firstPersonFov.snap(); // the device's way back ended there (firstPersonRest)
    this.updateViewContext();
  }

  /** Return from level 1 to the orthographic room view, then run `onReady`. */
  public requestRoomView(onReady: () => void): void {
    if (this.currentLevel === 2) {
      onReady();
      return;
    }
    if (this.currentLevel !== 1 || isDeviceFocusActive()) return;
    this.roomViewCallbacks.push(onReady);
    if (!isBlinking && !pendingZoomOutAction) this.zoomOut();
  }

  /**
   * #49 pointer-lock click model: swallow the click event paired with the
   * mousedown that freed the cursor (its coordinates are frozen at the lock
   * point and must not raycast). main.ts's onCanvasClick calls this first
   * whenever a click lands at level 1; true = eat the click.
   */
  public consumeFirstPersonUnlockClick(): boolean {
    if (fpUnlockClickPendingAt === 0) return false;
    const fresh = performance.now() - fpUnlockClickPendingAt <= FP_UNLOCK_CLICK_TTL_MS;
    fpUnlockClickPendingAt = 0;
    return fresh; // stale flag (paired click never arrived) → don't eat this one
  }

  /**
   * Engage first-person pointer lock (mouse hidden, look-around live).
   * Called on entering level 1 (the zoom keydown is a user activation) and
   * by main.ts when an unlocked first-person click lands on inactive space.
   * Failures are non-fatal by design: Chrome refuses re-locks for ~1.25 s
   * after an Esc exit — the cursor simply stays free and the next
   * inactive-space click retries.
   */
  public requestFirstPersonPointerLock(): void {
    if (this.currentLevel !== 1) return;
    // Review F3: never grab the cursor while the welcome overlay is still up
    // (a '+' on the entry screen reaches level 1 pre-entry; locking there
    // vanishes the cursor over the overlay and arms a stale swallow flag).
    const welcome = document.getElementById('welcome');
    if (welcome && welcome.style.display !== 'none') return;
    fpUnlockClickPendingAt = 0;
    const el = window.gameRenderer?.renderer?.domElement;
    if (!el || document.pointerLockElement === el) return;
    try {
      // Modern browsers return a Promise; older ones return undefined.
      const req = el.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (req && typeof req.catch === 'function') {
        req.catch(() => { /* cooldown / permission — stay unlocked */ });
      }
    } catch { /* legacy sync API rejection — stay unlocked */ }
  }

  /**
   * Hotkey hint honouring the M-dep clamp — never advertise a dead key:
   * without ?devzoom=1, [-] only does anything at level 1 (back to the room).
   */
  private zoomHintText(): string {
    const parts: string[] = [];
    if (this.canZoomOut()) parts.push('[-] TO OUT');
    if (this.canZoomIn()) parts.push('[+] TO IN');
    let hint = `PRESS ${parts.join(' / ')}`;
    if (this.currentLevel === 1) {
      // #49 cursor model: click frees the cursor to interact; a click on
      // empty space re-locks it for look-around. WASD walks either way.
      hint += ' · WASD WALK · CLICK TOGGLES CURSOR/LOOK';
    }
    return hint;
  }

  /** Would [+] / the HUD + button do anything? (Device focus aside — the
   *  steps refuse that themselves.) */
  public canZoomIn(): boolean {
    return this.currentLevel > 1;
  }

  /** Would [-] / the HUD − button do anything? Room → exterior and station →
   *  planet view are normal play; past that only behind ?devzoom=1. */
  public canZoomOut(): boolean {
    if (this.currentLevel <= 2) return true;
    if (this.currentLevel === 3 && !isExteriorOrbitView()) return true;
    return DEVZOOM && this.currentLevel < 8;
  }

  /** ➕ #223: the HUD + button — one step in, exactly as the [+] key. */
  public stepIn(): void {
    this.zoomIn();
  }

  /** ➖ #223: the HUD − button — one step out, exactly as the [-] key. */
  public stepOut(): void {
    this.zoomOut();
  }

  /** 🚪🔒 In first person with the camera at the eye (not still flying in
   *  from the room view). */
  public isFirstPersonSettled(): boolean {
    return this.currentLevel === 1 && !isTransitioningFirstPerson;
  }

  /** 🔍 The free-look view's wheel / pinch zoom, while first person is
   *  settled (not mid-flight in from the room view); null otherwise. */
  public getFirstPersonZoom(): FovZoom | null {
    return this.isFirstPersonSettled() ? firstPersonFov : null;
  }

  private zoomIn() {
    // Device focus owns the camera — HUD zoom buttons must not steal it
    // (the keydown path is guarded upstream; this covers the buttons).
    if (isDeviceFocusActive() || cameraModeLocked()) return;
    // 🪐 Issue 218: in from the planet view is the station view, still level 3.
    if (this.currentLevel === 3 && isExteriorOrbitView()) {
      setExteriorOrbitView(false);
      this.showIndicator(ZOOM_LEVELS[2].name);
      return;
    }
    if (this.currentLevel > 1) {
      if (this.currentLevel === 2) {
        // Trigger smooth trajectory transition to Level 1 (First Person) from current camera position
        const { camera } = window.gameRenderer;
        if (camera) {
          isTransitioningFirstPerson = true;
          transitionProgress = 0.0;
          
          // Orthographic cameras don't have standard positions that match perspective coordinates due to parallel lines,
          // but we can generate an identical apparent starting point of the elevated three-quarter room view: (22, 26, 22)
          // swung to the camera rig's current 45°-detent azimuth (cameraRig.ts).
          // We start EXACTLY at the isometric offset relative to the player's core center.
          const playerPos = (window as any).world?.getPlayer()?.getPosition() || new THREE.Vector3(0, 0, 1.5);

          rotateIsoOffset(ISO_BASE_L2, transitionStartPos).add(playerPos);

          // 👁️ Target is the clone's EYE. The offset tracks the rig's pose
          // rather than assuming the standing skeleton — a seated fox's head
          // is lower relative to its mesh root, and its mesh root is now up on
          // the cushion (Player.getEyeOffset).
          transitionTargetPos.set(playerPos.x, playerPos.y + eyeOffset(), playerPos.z);
        }
      }
      this.currentLevel--;
      this.updateViewContext();
      if (this.currentLevel === 1) {
        // #49: entering first person engages pointer lock right away — mouse
        // hidden, look-around live (the zoom keydown is a user activation).
        this.requestFirstPersonPointerLock();
      }
    }
  }

  private zoomOut() {
    // Device focus owns the camera — see zoomIn() guard.
    if (isDeviceFocusActive() || cameraModeLocked()) return;
    if (this.currentLevel < 8) {
      if (this.currentLevel === 1) {
        // Trigger eyelid blink before returning to standard room view (Level 2)
        isBlinking = true;
        blinkProgress = 0.0;
        pendingZoomOutAction = true;
        return; // Pause zooming out until eyelids are fully closed at 0.5 progress
      }
      // 🛰️ Level 3 is now the REAL 3D exterior view (#65) — reachable in
      // normal play: [-] from the room view goes outside. 🪐 Issue 218: it
      // has two steps, our station alone, then [-] again to the planet view
      // with every station around the planet at one scale. The M-dep clamp
      // still guards the DEPRECATED 2D schematics (levels 4+, dev-flag only).
      if (this.currentLevel === 3 && !isExteriorOrbitView()) {
        setExteriorOrbitView(true);
        this.showIndicator(PLANET_VIEW_NAME);
        return;
      }
      if (this.currentLevel >= 3 && !DEVZOOM) return;
      this.currentLevel++;
      this.updateViewContext();
    }
  }

  /** 🛰️ #65 boot flow: open the session IN the exterior view (level 3) — the
   *  station from space is the opening shot; the ENTER ROOM bubble walks the
   *  player down to level 2 through the normal zoom-in path. */
  public bootIntoExterior(): void {
    this.currentLevel = 3;
    this.updateViewContext();
  }

  /** Last level the indicator toasted for — updateViewContext runs EVERY FRAME
   *  in first person, so the toast must fire on actual level CHANGES only. */
  private lastIndicatorLevel = 2; // matches the boot default → no toast at boot
  /** 🧹 Toast mute until the first MANUAL zoom away from the room (owner
   *  request: no text boxes during the boot sequence). */
  private indicatorUnlocked = false;
  private indicatorHideTimer: number | null = null;

  /** The level pill, shown for a moment (once unlocked; see below). */
  private showIndicator(name: string): void {
    const ind = this.indicatorUnlocked ? document.getElementById('zoom-hud-indicator') : null;
    if (!ind) return;
    ind.innerHTML = `
      <span style="color:#00d4ff;">LEVEL ${this.currentLevel}: ${name}</span>
      <span style="font-size:9px; color:rgba(212,168,75,0.5); display:block; margin-top:2px;">${this.zoomHintText()}</span>
    `;
    ind.style.opacity = '1';
    ind.style.visibility = 'visible';
    if (this.indicatorHideTimer !== null) window.clearTimeout(this.indicatorHideTimer);
    this.indicatorHideTimer = window.setTimeout(() => {
      this.indicatorHideTimer = null;
      ind.style.opacity = '0';
      ind.style.visibility = 'hidden'; // transitions out with the opacity
    }, 2_500);
  }

  private updateViewContext() {
    const def = ZOOM_LEVELS[this.currentLevel - 1];

    // Indicator TOAST (owner request: no permanent info box) — on a level
    // change, show the pill for a moment (it carries the controls hint, which
    // matters most entering first person), then fade back to a clean screen.
    if (def.level !== this.lastIndicatorLevel) {
      // 🧹 Boot silence (owner request): the toast stays MUTED until the
      // player, already in the room, manually zooms away from it (2→1 first
      // person or 2→3 space). The boot's automatic 2→3 flip and the first
      // ENTER ROOM descent (3→2) show nothing — the level tracker still
      // updates silently so the eventual unlock toasts the right change.
      if (!this.indicatorUnlocked
        && this.lastIndicatorLevel === 2
        && document.body.classList.contains('in-room')) {
        this.indicatorUnlocked = true;
      }
      this.lastIndicatorLevel = def.level;
      this.showIndicator(def.name);
    }

    // Adjust global 3D Three.js camera zooms dynamically
    const { camera, renderer } = window.gameRenderer;
    if (camera) {
      if (!orthographicCamera && camera instanceof THREE.OrthographicCamera) {
        orthographicCamera = camera;
      }

      if (this.currentLevel === 1) {
        // — FIRST PERSON perspective camera —
        if (!perspectiveCamera) {
          const aspect = window.innerWidth / window.innerHeight;
          perspectiveCamera = new THREE.PerspectiveCamera(FIRST_PERSON_FOV, aspect, 0.1, 1000);
          
          window.addEventListener('resize', () => {
            if (perspectiveCamera) {
              perspectiveCamera.aspect = window.innerWidth / window.innerHeight;
              perspectiveCamera.updateProjectionMatrix();
            }
          });
        }

        // Re-assign active camera in global renderer
        window.gameRenderer.camera = perspectiveCamera as any;

        // 🔍 Ease toward the wheel / pinch zoom (the projection matrix is
        // rebuilt at the end of this method).
        const now = performance.now();
        const fovDt = firstPersonFovAt > 0 ? Math.min(0.1, (now - firstPersonFovAt) / 1000) : 0;
        firstPersonFovAt = now;
        perspectiveCamera.fov = firstPersonFov.step(fovDt);

        // 🧭 Q / E turning, on the same frame clock as the zoom ease. A turn
        // held when chat, the phone or a device takes the keyboard is let go
        // there: the keydown guards only stop new presses.
        if (
          isFormFieldTarget(document.activeElement as HTMLElement | null) ||
          document.getElementById('spacephone-container')?.classList.contains('active') ||
          isDeviceFocusActive()
        ) {
          turnKeysHeld.clear();
        }
        yaw += turnYawStep(turnKeysHeld, fovDt);

        // Query the player's active position dynamically so we look FROM the player's head instead of at them.
        const playerPos = (window as any).world?.getPlayer()?.getPosition() || new THREE.Vector3(0, 0, 1.5);
        
        // Hide local character mesh so we don't look inside our own head bounds!
        const playerChar = (window as any).world?.getPlayer();
        if (playerChar && playerChar.mesh) {
          playerChar.mesh.visible = false;
          initializedMouseLookOffset = true;
        }

        // Camera position is directly on top of the player's eye height (Y=1.25)
        if (isTransitioningFirstPerson) {
          // Quadratic Bezier Curve trajectory instead of a straight linear vector!
          // We construct a curve starting from transitionStartPos, bending via a higher-elevation control point,
          // and terminating perfectly behind the back of the player's head.
          const ratio = transitionProgress;
          
          // Generate a smooth quadratic Bezier curve: B(t) = (1-t)^2 * P0 + 2(1-t)*t * P1 + t^2 * P2
          // Control point (P1) is placed above the midway line to cushion the downward descent
          const controlPos = new THREE.Vector3().addVectors(transitionStartPos, transitionTargetPos).multiplyScalar(0.5);
          controlPos.y += 12.0; // Cushion the initial dip from elevated room view

          const term1 = new THREE.Vector3().copy(transitionStartPos).multiplyScalar((1.0 - ratio) * (1.0 - ratio));
          const term2 = new THREE.Vector3().copy(controlPos).multiplyScalar(2.0 * (1.0 - ratio) * ratio);
          const term3 = new THREE.Vector3().copy(transitionTargetPos).multiplyScalar(ratio * ratio);
          
          const currentPos = new THREE.Vector3().add(term1).add(term2).add(term3);
          perspectiveCamera.position.copy(currentPos);

          // Smoothly look at the back of the head during initial approach, then shift to yaw orientation
          const eyeY = playerPos.y + eyeOffset();
          const lookStart = new THREE.Vector3(playerPos.x, playerPos.y + 0.6, playerPos.z);
          const lookEnd = new THREE.Vector3(playerPos.x + Math.sin(yaw) * Math.cos(pitch), eyeY + Math.sin(pitch), playerPos.z + Math.cos(yaw) * Math.cos(pitch));
          const currentLookTarget = new THREE.Vector3().lerpVectors(lookStart, lookEnd, ratio);
          perspectiveCamera.lookAt(currentLookTarget);

          // Render dynamic avatar mesh fading (opacity reduces as we approach)
          const playerChar = (window as any).world?.getPlayer();
          if (playerChar && playerChar.mesh) {
            playerChar.mesh.visible = true; // keep visible during transition
            const opacity = Math.max(0.0, 1.0 - ratio);
            playerChar.mesh.traverse((child: any) => {
              if (child instanceof THREE.Mesh && child.material) {
                child.material.transparent = true;
                // Scale by the material's design opacity (userData.baseOpacity,
                // e.g. the outfit visor ships at 0.35) instead of clobbering it.
                child.material.opacity = (child.material.userData.baseOpacity ?? 1) * opacity;
                child.material.needsUpdate = true;
              }
            });
          }
        } else {
          const fpEyeY = playerPos.y + eyeOffset();
          perspectiveCamera.position.set(playerPos.x, fpEyeY, playerPos.z);

          // Calculate target looking point based on yaw and pitch
          const targetX = playerPos.x + Math.sin(yaw) * Math.cos(pitch);
          const targetY = fpEyeY + Math.sin(pitch);
          const targetZ = playerPos.z + Math.cos(yaw) * Math.cos(pitch);

          perspectiveCamera.lookAt(targetX, targetY, targetZ);
        }
      } else {
        // 🔍 The next visit to first person starts at the normal view.
        firstPersonFov.reset();
        firstPersonFovAt = 0;

        // Exiting First Person — re-assign OrthographicCamera
        if (orthographicCamera) {
          window.gameRenderer.camera = orthographicCamera;
        }

        // Exit Pointer Lock if active
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        }
        // #49: never carry a pending unlock-click swallow out of level 1 —
        // it would silently eat the next room-view click.
        fpUnlockClickPendingAt = 0;

        // Restore character mesh visibility when zooming back out
        if (initializedMouseLookOffset) {
          const playerChar = (window as any).world?.getPlayer();
          if (playerChar && playerChar.mesh) {
            playerChar.mesh.visible = true;
            // Restore each material's design opacity (1.0 unless it declares
            // a userData.baseOpacity, like the translucent outfit visor).
            playerChar.mesh.traverse((child: any) => {
              if (child instanceof THREE.Mesh && child.material) {
                child.material.opacity = child.material.userData.baseOpacity ?? 1;
                child.material.needsUpdate = true;
              }
            });
          }
          initializedMouseLookOffset = false;
        }

        // Restore locked cinematic isometric elevated three-quarter room view, or handle external capsules view context (Level 3/4)
        if (orthographicCamera) {
          const aspect = window.innerWidth / window.innerHeight;
          const halfH_L2 = 14 / 2; // VIEW_SIZE = 14
          const halfW_L2 = halfH_L2 * aspect;

          if (this.currentLevel === 3) {
            // Elevated further back (Level 3 - Outside capsules view)
            const halfH_L3 = 22 / 2;
            const halfW_L3 = halfH_L3 * aspect;
            rotateIsoOffset(ISO_BASE_L3, orthographicCamera.position);
            orthographicCamera.lookAt(0, 0, 0);
            orthographicCamera.left = -halfW_L3;
            orthographicCamera.right = halfW_L3;
            orthographicCamera.top = halfH_L3;
            orthographicCamera.bottom = -halfH_L3;
          } else if (this.currentLevel === 4) {
            // Isometric perspective is carried into Level 4, but zoomed further back (Base assembly view)
            const halfH_L4 = 36 / 2;
            const halfW_L4 = halfH_L4 * aspect;
            rotateIsoOffset(ISO_BASE_L4, orthographicCamera.position);
            orthographicCamera.lookAt(0, 0, 0);
            orthographicCamera.left = -halfW_L4;
            orthographicCamera.right = halfW_L4;
            orthographicCamera.top = halfH_L4;
            orthographicCamera.bottom = -halfH_L4;
          } else if (this.currentLevel >= 5) {
            // Flat, complete top-down astronomical canvas overlay maps for systems, heliocentric solar zones, galaxies, and seeds (L5+)
            const halfH_L5 = 52 / 2;
            const halfW_L5 = halfH_L5 * aspect;
            orthographicCamera.position.set(0, 60, 0); // Flat Top-Down (Straight down looking on Y)
            orthographicCamera.lookAt(0, 0, 0);
            orthographicCamera.left = -halfW_L5;
            orthographicCamera.right = halfW_L5;
            orthographicCamera.top = halfH_L5;
            orthographicCamera.bottom = -halfH_L5;
          } else {
            // Standard close Room View (Level 2)
            // Fix squished projection: dynamically calculate left/right/top/bottom respecting the aspect ratio instead of hardcoding static squares!
            rotateIsoOffset(ISO_BASE_L2, orthographicCamera.position);
            orthographicCamera.lookAt(0, 0, 0);
            orthographicCamera.left = -halfW_L2;
            orthographicCamera.right = halfW_L2;
            orthographicCamera.top = halfH_L2;
            orthographicCamera.bottom = -halfH_L2;
          }
        }
      }
      if (window.gameRenderer.camera) {
        window.gameRenderer.camera.updateProjectionMatrix();
      }
    }

    // 🛰️ Level 3 is the 3D EXTERIOR VIEW (exteriorView.ts): hull + planet +
    // chains in the real scene, its own click routing. The 2D schematic
    // overlay + sidebar now start at level 4. Idempotent per-frame safe.
    setExteriorActive(def.level === 3);

    // Toggle pointer events and canvas overlays based on view layers
    if (this.overlay) {
      if (this.currentLevel > 3) {
        this.overlay.style.pointerEvents = 'auto'; // intercept clicks
        if (this.canvas) {
          this.canvas.style.pointerEvents = 'auto';
          this.canvas.style.display = 'block'; // Ensure canvas is visible for levels > 3
        }
        this.showSidebar(def);
      } else {
        this.overlay.style.pointerEvents = 'none'; // allow clicks to 3D world
        if (this.canvas) {
          this.canvas.style.pointerEvents = 'none';
          // Keep canvas displayed but transparent if blinking, otherwise hide / transparent
          if (!isBlinking) {
            this.canvas.style.display = 'none'; // Hide canvas of zoom layers when in room/FP (level <= 2)
          } else {
            this.canvas.style.display = 'block';
          }
        }
        const side = document.getElementById('zoom-sidebar');
        if (side) side.style.display = 'none';
      }
    }
  }

  private showSidebar(def: ZoomScaleDef) {
    const side = document.getElementById('zoom-sidebar');
    if (!side) return;

    side.style.display = 'flex';
    side.innerHTML = `
      <div>
        <span style="font-size:10px; color:rgba(212,168,75,0.5); text-transform:uppercase; display:block;">Active Level</span>
        <span style="font-size:14px; font-weight:800; color:#F0C060;">${def.name}</span>
      </div>
      <div>
        <p style="font-size:11px; line-height:1.4; color:rgba(212,168,75,0.8); margin:0;">${def.description}</p>
      </div>

      <div style="border-top: 1px solid rgba(212,168,75,0.12); padding-top:10px; margin-top:5px; font-size:11px;">
        <span style="font-size:10px; color:rgba(212,168,75,0.5); text-transform:uppercase; margin-bottom:4px; display:block;">Multiplier Specifications</span>
        <div style="display:flex; justify-content:space-between; background:rgba(0,212,255,0.05); padding:6px 10px; border-radius:4px;">
          <span>Hyperfuel Multiplier:</span>
          <span style="color:#00e676; font-weight:bold;">${def.fuelCostMultiplier}x</span>
        </div>
      </div>

      <div id="sector-details-box" style="display:none; border-top:1px solid rgba(212,168,75,0.18); padding-top:10px; display:flex; flex-direction:column; gap:6px;">
        <span style="font-size:10px; color:rgba(212,168,75,0.5); text-transform:uppercase;">Space-Scan Details</span>
        <div style="background:rgba(212,168,75,0.05); border:1px solid rgba(212,168,75,0.1); border-radius:6px; padding:10px; display:flex; flex-direction:column; gap:4px;">
          <span id="target-body-name" style="font-size:13px; font-weight:bold; color:#00d4ff;">--</span>
          <span id="target-body-type" style="font-size:11px; color:#F0C060;">--</span>
          <div style="display:flex; justify-content:space-between; font-size:10px; border-top:1px solid rgba(212,168,75,0.1); padding-top:5px; margin-top:4px;">
            <span>Fuel Overhead:</span>
            <span id="target-body-fuel" style="color:#ff1744; font-weight:bold;">-- LY</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:10px;">
            <span>Estimated travel:</span>
            <span id="target-body-eta" style="color:#00e676;">-- ticks</span>
          </div>
        </div>
      </div>
    `;
    
    this.selectedSectorBody = null;
  }

  private selectSectorBody(item: any) {
    this.selectedSectorBody = item;
    const bodyBox = document.getElementById('sector-details-box');
    const nameEl = document.getElementById('target-body-name');
    const typeEl = document.getElementById('target-body-type');
    const fuelEl = document.getElementById('target-body-fuel');
    const etaEl = document.getElementById('target-body-eta');

    if (bodyBox && nameEl && typeEl && fuelEl && etaEl) {
      bodyBox.style.display = 'flex';
      nameEl.textContent = item.name;
      typeEl.textContent = `${item.type} · ${item.ext}`;
      fuelEl.textContent = `${item.fuel} Helium-3`;
      etaEl.textContent = `${item.eta} sim-ticks`;
    }
  }

  public tick() {
    // 1. Advance First-Person Camera Trajectory (Y=1.25)
    if (isTransitioningFirstPerson) {
      transitionProgress += 0.035; // smooth increment rate
      if (transitionProgress >= 1.0) {
        transitionProgress = 1.0;
        isTransitioningFirstPerson = false;
        
        // Final hide of local character mesh upon arrival
        const playerChar = (window as any).world?.getPlayer();
        if (playerChar && playerChar.mesh) {
          playerChar.mesh.visible = false;
        }
      }
      this.updateViewContext();
    } else if (this.currentLevel === 1 && !deviceFocusOwnsCamera()) {
      // Force continuous rendering updates in first person so mouse look remains fluid
      this.updateViewContext();
    }

    // 2. Process Eyelid Blink Animation (on Zooming Out)
    if (isBlinking) {
      blinkProgress += 0.05; // blink speed
      if (blinkProgress >= 1.0) {
        isBlinking = false;
        blinkProgress = 0.0;
      } else if (blinkProgress >= 0.5 && pendingZoomOutAction && (cameraModeLocked() || isDeviceFocusActive())) {
        // 🚪🔒 Sealed in the airlock, or arrived at a device since the key was
        // pressed (#328): stay first person.
        pendingZoomOutAction = false;
        this.roomViewCallbacks.length = 0;
      } else if (blinkProgress >= 0.5 && pendingZoomOutAction) {
        // At mid-blink (eyes fully closed), execute the actual camera swap zoom out instantly!
        pendingZoomOutAction = false;
        this.currentLevel++;
        this.updateViewContext();
        const callbacks = this.roomViewCallbacks.splice(0);
        for (const callback of callbacks) callback();
      }
      this.renderBlinkOverlay();
    }

    if (this.currentLevel <= 3 || !this.canvas || !this.ctx) return; // 3 = 3D exterior, no schematic
    this.render();
  }

  private renderBlinkOverlay() {
    // We render the eyelid blink using a dedicated absolute canvas covering the screen fully
    if (!this.canvas || !this.ctx) return;
    const canvas = this.canvas;
    const ctx = this.ctx;

    // Use a temporary overlay style update if we are on Level 1 or 2 (which normally pass-through pointer-events)
    if (this.overlay) {
      this.overlay.style.pointerEvents = 'none';
      if (this.canvas) this.canvas.style.pointerEvents = 'none';
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Calculate vertical height of top and bottom eyelids based on blink progress
    // Eyelids fully meet at center (y = height/2) when progress = 0.5
    const halfH = canvas.height / 2;
    let multiplier = 0.0;

    if (blinkProgress <= 0.5) {
      // Closing: 0.0 -> 1.0 multiplier
      multiplier = blinkProgress / 0.5;
    } else {
      // Opening: 1.0 -> 0.0 multiplier
      multiplier = 1.0 - ((blinkProgress - 0.5) / 0.5);
    }

    const eyelidHeight = halfH * multiplier;

    ctx.fillStyle = '#01020a'; // warm space void tone black
    
    // Top eyelid
    ctx.fillRect(0, 0, canvas.width, eyelidHeight);
    
    // Bottom eyelid
    ctx.fillRect(0, canvas.height - eyelidHeight, canvas.width, eyelidHeight);

    // Subtle blur border highlight of the eyelids (Organic eye skin warm shadow)
    ctx.fillStyle = 'rgba(212, 168, 75, 0.05)';
    ctx.fillRect(0, eyelidHeight, canvas.width, 2);
    ctx.fillRect(0, canvas.height - eyelidHeight - 2, canvas.width, 2);
  }

  private render() {
    const canvas = this.canvas!;
    const ctx = this.ctx!;
    const def = ZOOM_LEVELS[this.currentLevel - 1];

    // Clear opaque grey background for scan interface
    ctx.fillStyle = 'rgba(7, 11, 28, 0.95)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw deep stars seed background
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    for (const s of this.starsSeed) {
      ctx.beginPath();
      ctx.arc(s.x * canvas.width, s.y * canvas.height, s.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // ── Grid representation (Lightly rendered coordinated grid layout) ──
    ctx.strokeStyle = def.gridColor;
    ctx.lineWidth = 1;
    const spacing = 40;
    for (let x = 0; x < canvas.width; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Draw circular scanner lines
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    ctx.strokeStyle = def.gridColor;
    ctx.setLineDash([5, 5]);
    for (let r = 80; r < canvas.width; r += 120) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw level-specific 3D-shaded vector structures
    this.drawLeveledStructures(ctx, cx, cy);
  }

  private drawLeveledStructures(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    switch (this.currentLevel) {
      case 3: // OUTSIDE ROOM (Module expansions & Docking corridors)
        ctx.strokeStyle = '#d84315';
        ctx.fillStyle = 'rgba(216, 67, 21, 0.15)';
        ctx.lineWidth = 2;
        
        // Draw square Lobby capsule
        ctx.strokeRect(cx - 50, cy - 50, 100, 100);
        ctx.fillRect(cx - 50, cy - 50, 100, 100);
        
        // Connected module pipelines
        ctx.beginPath();
        ctx.moveTo(cx - 50, cy); ctx.lineTo(cx - 110, cy);
        ctx.moveTo(cx + 50, cy); ctx.lineTo(cx + 110, cy);
        ctx.moveTo(cx, cy - 50); ctx.lineTo(cx, cy - 110);
        ctx.stroke();
        
        // Connected nodes
        ctx.beginPath();
        ctx.arc(cx - 120, cy, 10, 0, Math.PI * 2);
        ctx.arc(cx + 120, cy, 10, 0, Math.PI * 2);
        ctx.arc(cx, cy - 120, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();

        ctx.fillStyle = '#ff3d00';
        ctx.font = '10px monospace';
        ctx.fillText('LOBBY CAPSULE', cx, cy - 5);
        ctx.fillText('SOLAR MODULE', cx, cy - 138);
        break;

      case 4: // H-SHAPED SPACE STATION
        ctx.strokeStyle = '#00e676';
        ctx.fillStyle = 'rgba(0, 230, 118, 0.12)';
        ctx.lineWidth = 2;

        // Draw H-shape frame
        ctx.beginPath();
        // Left Verticle Module line
        ctx.moveTo(cx - 80, cy - 100); ctx.lineTo(cx - 80, cy + 100);
        // Right Verticle Module line
        ctx.moveTo(cx + 80, cy - 100); ctx.lineTo(cx + 80, cy + 100);
        // Central connecting corridor
        ctx.moveTo(cx - 80, cy); ctx.lineTo(cx + 80, cy);
        ctx.stroke();

        // Draw modular nodes
        const nodes = [
          {x: cx - 80, y: cy - 100}, {x: cx - 80, y: cy + 100},
          {x: cx + 80, y: cy - 100}, {x: cx + 80, y: cy + 100},
          {x: cx, y: cy} // center lobby
        ];
        for (const n of nodes) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fill();
        }

        // Draw solar panels
        ctx.fillStyle = 'rgba(0, 212, 255, 0.4)';
        ctx.fillRect(cx - 150, cy - 80, 50, 20);
        ctx.fillRect(cx + 100, cy - 80, 50, 20);

        ctx.fillStyle = '#00e676';
        ctx.font = '10px monospace';
        ctx.fillText('FUEL DECK', cx - 110, cy + 120);
        ctx.fillText('HABITATION DECK', cx + 110, cy + 120);
        break;

      case 5: // PLANET ORBITAL
        ctx.strokeStyle = '#ffb300';
        ctx.fillStyle = 'rgba(255, 179, 0, 0.1)';
        ctx.lineWidth = 1;

        // Draw Planet Sovereign at screen center
        ctx.beginPath();
        ctx.arc(cx, cy, 60, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(13, 71, 161, 0.4)';
        ctx.fill();

        // Lagrange Points
        const pts = [
          { name: 'L4 APEX', x: cx + 140, y: cy - 80 },
          { name: 'L5 REFUGE', x: cx - 140, y: cy + 80 },
          { name: 'L1 DECK', x: cx, y: cy - 100 }
        ];

        for (const p of pts) {
          ctx.beginPath();
          ctx.strokeStyle = '#00e676';
          ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(0, 230, 118, 0.1)';
          ctx.fill();

          ctx.fillStyle = '#ffb300';
          ctx.font = '9px "SF Mono"';
          ctx.fillText(p.name, p.x, p.y + 18);
        }
        break;

      case 6: // SOLAR SYSTEM (OpenTTD-style)
      case 7: // GALAXY ARM
      case 8: // UNIVERSE VIEW
        // Draw interactive sector bodies
        for (const item of this.sectorBodies) {
          // Highlight selected
          if (this.selectedSectorBody && this.selectedSectorBody.id === item.id) {
            ctx.beginPath();
            ctx.strokeStyle = '#00d4ff';
            ctx.arc(item.x, item.y, 16, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.fillStyle = item.id === 'world-sovereign' ? '#0d47a1' : '#d84315';
          ctx.arc(item.x, item.y, 10, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#ffe082';
          ctx.stroke();

          ctx.fillStyle = '#ffe082';
          ctx.font = '9px monospace';
          ctx.fillText(item.name, item.x, item.y + 22);
        }
        break;
    }
  }
}
