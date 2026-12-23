/**
 * Camera Rig — 45° isometric view rotation.
 * Inputs: the top-right HUD cross's arrows, ←/→, and Shift+< / Shift+> hotkeys.
 *
 * The room camera has always been LOCKED to a single three-quarter angle
 * (renderer.ts parks it on the +X/+Z diagonal looking at the origin). That
 * lock hid whole sides of the location. This module keeps the lock's spirit
 * — fixed elevation, fixed radius, always looking at the room centre — but
 * lets the player swing the rig around the vertical axis in 45° detents so
 * every side of the room can be seen.
 *
 * Ownership rules (who moves which camera):
 *  - The rig repositions ONLY the orthographic room camera, and only while
 *    it is the live camera at zoom levels 2–4. Level 1 (first person),
 *    level 5+ (flat top-down maps) and device focus (#33) all swap in their
 *    own cameras / positions — the rig backs off automatically.
 *  - zoom.ts still owns frustum size and level-change snaps; it asks us for
 *    the rotated offset (rotateIsoOffset) so its snaps land on our azimuth.
 *  - input.ts keeps WASD screen-relative by rotating its world-space vector
 *    by getCameraYaw() — the same detent angle the camera uses.
 *  - Click-to-move / edit-mode raycasts need no help: they already go
 *    through the live camera every frame.
 *
 * Dependency shape: this module imports only three.js + hud so that zoom.ts,
 * input.ts and deviceFocus.ts can all import it without cycles. main.ts
 * injects the zoom-level / camera-busy probes at init (initCameraRig).
 */

import * as THREE from 'three';
import { showHint } from './hud';
import { isFormFieldTarget } from './typingFocus';

// ── Constants ─────────────────────────────────────────────────────────────────

const UP = new THREE.Vector3(0, 1, 0);

/** One detent of view rotation (45°). */
const STEP_RAD = Math.PI / 4;

/**
 * Exponential ease rate (s⁻¹) for the swing between detents — reaches ~95%
 * of a 45° step in ≈0.3 s, matching the snappy feel of the zoom transitions.
 */
const EASE_RATE = 10;

/** Snap-to-detent threshold — below this remaining arc we hard-lock (rad). */
const SNAP_EPS = 0.0005;

/**
 * Base (unrotated) camera offsets per orthographic zoom level. These mirror
 * the level snaps in zoom.ts updateViewContext — zoom.ts owns the radii and
 * frustum sizes; the rig only swings the offset around the Y axis. Levels
 * absent from this table (1, 5+) are never touched by the rig.
 */
const LEVEL_OFFSETS: Record<number, THREE.Vector3> = {
  2: new THREE.Vector3(22, 26, 22),
  3: new THREE.Vector3(34, 38, 34),
  4: new THREE.Vector3(48, 54, 48),
};

/**
 * Above the zoom overlay (3500) and the DEV button (4500) so the arrows stay
 * clickable on the dev-only L3/L4 views; below the SpacePhone (5000) and the
 * hint toast (6500).
 */
const ROT_Z = 4600;

/** Where the buttons end, in px from the window's top (24, three rows of 27,
 *  two gaps of 4). They lie over a focused device's panels (deviceFocus.ts,
 *  4500), so a panel in the same corner starts below this. */
export const VIEW_BUTTONS_BOTTOM_PX = 113;

// ── State ─────────────────────────────────────────────────────────────────────

interface RigGuards {
  /** Current MultiScaleZoomView level (2 = room view). */
  getZoomLevel: () => number;
  /** True while another controller owns the camera (device focus, #33). */
  isCameraBusy: () => boolean;
  /** 🎬 True while the space view drifts (exteriorView active) — the rig adds
   *  a stately continuous yaw so the station slowly rotates on screen.
   *  Injected like the other probes to stay import-cycle-free. */
  isExteriorDrifting?: () => boolean;
  /** ➕➖ #223: the HUD zoom buttons step the same levels as the +/- keys
   *  (MultiScaleZoomView). Injected, not imported: zoom.ts imports this. */
  zoom?: {
    stepIn: () => void;
    stepOut: () => void;
    canZoomIn: () => boolean;
    canZoomOut: () => boolean;
  };
}

/** 🎬 Exterior drift rate (rad/s) — one revolution ≈ 5 minutes. */
const EXT_DRIFT_RATE = 0.021;

/** Falling-edge tracker for the drift → detent re-snap. */
let wasDrifting = false;

let guards: RigGuards | null = null;

/** Detent count — unbounded integer so repeated turns never wrap mid-tween. */
let stepIndex = 0;
/** Eased yaw actually applied to the camera this frame (radians). */
let currentYaw = 0;
/** Yaw the tween is chasing: stepIndex * STEP_RAD (radians). */
let targetYaw = 0;

// ── 🧭 STATION BIAS (owner's R2: keep your facing across room transits) ──────
//
// The continuous rotation the STATION has accumulated under this traveler:
// walk out heading one way and in through a door on a differently-oriented
// wall, and the world "turned" by the difference — the module you saw rotated
// through the doorway arrives rendered axis-aligned. The bias rotates the
// CAMERA by that same difference, so on-screen your heading is continuous.
//
// DELIBERATELY a separate accumulator, never folded into targetYaw/stepIndex:
// the space-view drift re-snap does `stepIndex = Math.round(targetYaw /
// STEP_RAD)`, and a bias living inside targetYaw would be silently deleted by
// one trip to the space view. User detents stay quantised to 45°; the station
// frame stays continuous underneath them. Per-viewer by design — two players
// who arrived by different routes legitimately hold different headings.
/** Bias the tween is chasing. */
let stationBias = 0;
/** Eased bias applied this frame. */
let currentBias = 0;

const TAU = Math.PI * 2;
function normalizeAngle(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  if (r <= -Math.PI) r += TAU;
  return r;
}

/** 🧭 Accumulate a transit's rotation (radians) into the station frame. */
export function addStationBias(delta: number): void {
  const turned = stationBias + delta;
  stationBias = normalizeAngle(turned);
  // The eased bias wraps along with it, so the view turns by `delta`, not by
  // the rest of the circle the other way.
  currentBias += stationBias - turned;
}

/** 🧭 Zero the station frame — beam-ins and fresh joins have no transit
 *  history to preserve, and zero is the honest heading for them. */
export function resetStationBias(): void {
  stationBias = 0;
  currentBias = 0;
}

let leftBtn: HTMLButtonElement | null = null;
let rightBtn: HTMLButtonElement | null = null;
let zoomInBtn: HTMLButtonElement | null = null;
let zoomOutBtn: HTMLButtonElement | null = null;
let angleChip: HTMLDivElement | null = null;
/** The whole view HUD (rotate arrows, chip, zoom) — gated on body.in-room per frame. */
let hudWrap: HTMLDivElement | null = null;
/** Last availability pushed to the DOM — avoids per-frame style writes. */
let lastEnabledState: boolean | null = null;
const lastZoomState = { in: null as boolean | null, out: null as boolean | null };

/** Dim a HUD button that would do nothing right now. */
function setButtonEnabled(btn: HTMLButtonElement, enabled: boolean): void {
  btn.style.opacity = enabled ? '1' : '0.35';
  btn.style.cursor = enabled ? 'pointer' : 'default';
}

/** ➕➖ Grey out a zoom step that would do nothing (only touch DOM on flips). */
function refreshZoomButtons(): void {
  const zoom = guards?.zoom;
  if (!zoom) return;
  const busy = guards!.isCameraBusy();
  const canIn = !busy && zoom.canZoomIn();
  const canOut = !busy && zoom.canZoomOut();
  if (zoomInBtn && canIn !== lastZoomState.in) {
    lastZoomState.in = canIn;
    setButtonEnabled(zoomInBtn, canIn);
  }
  if (zoomOutBtn && canOut !== lastZoomState.out) {
    lastZoomState.out = canOut;
    setButtonEnabled(zoomOutBtn, canOut);
  }
}

// ── Public math API (consumed by zoom.ts / deviceFocus.ts / input.ts) ────────

/**
 * Snapped view yaw in radians (always a multiple of 45°). Input mapping uses
 * this rather than the eased value so WASD direction is deterministic the
 * moment a detent is chosen, not 0.3 s later.
 */
export function getCameraYaw(): number {
  // Bias included: WASD screen-mapping and the facing fades must speak the
  // yaw the camera is actually AT, or keys drift off screen-relative the
  // moment a transit rotates the frame.
  return targetYaw + stationBias;
}

/**
 * Yaw of the camera-forward direction on the GROUND plane, from the snapped
 * yaw the camera is actually AT (detent + station bias, see getCameraYaw —
 * an oriented door transit rotates the frame, and "face the screen" must
 * follow it): the base iso offset (1,1)/√2 rotated by that yaw reduces to
 * `yaw + π/4` (its XZ unit vector is `(sin, cos)` of this). Exported so
 * facing-the-camera consumers (🏋️ the coach's stage) stop hand-inlining the
 * `(cos±sin)·√½` transform — world.ts/docking.ts's fade math are older copies
 * that can adopt this too.
 */
export function getCameraForwardYaw(): number {
  return getCameraYaw() + Math.PI / 4;
}

/**
 * Rotate a base isometric offset by the rig's CURRENT (eased) yaw.
 * Non-mutating: `base` is copied into `out` (fresh vector by default).
 * Camera-flight code (zoom.ts first-person dive, deviceFocus eases) uses
 * this so transitions depart from / return to the on-screen azimuth even if
 * a detent tween is still settling.
 */
export function rotateIsoOffset(
  base: THREE.Vector3,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  return out.copy(base).applyAxisAngle(UP, currentYaw + currentBias);
}

/** 🎬 Where the rig puts the orthographic camera at `level`, from the point
 *  it looks at, turned to the rig's yaw: the arrival (arrivalSequence.ts)
 *  poses the camera the rig would, so it hands back without a jump. */
export function rotatedLevelOffset(
  level: 2 | 3 | 4,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  return rotateIsoOffset(LEVEL_OFFSETS[level], out);
}

// ── Rotation control ──────────────────────────────────────────────────────────

/** The rig only steers at ortho room scales (2–4) and never during focus. */
function canRotate(): boolean {
  if (!guards) return false;
  if (guards.isCameraBusy()) return false;
  const level = guards.getZoomLevel();
  return level >= 2 && level <= 4;
}

/**
 * Advance one 45° detent. dir = +1 swings the viewpoint clockwise around the
 * room (as seen from above), dir = -1 counter-clockwise.
 */
function rotateStep(dir: 1 | -1): void {
  if (!canRotate()) {
    showHint('VIEW ROTATION IS AVAILABLE IN ROOM VIEW ONLY');
    return;
  }
  stepIndex += dir;
  // 🎬 While the space view drifts, targetYaw has left the detent grid —
  // step RELATIVE to the drifting frame (never snap back to the grid).
  if (guards?.isExteriorDrifting?.()) {
    targetYaw += dir * STEP_RAD;
  } else {
    targetYaw = stepIndex * STEP_RAD;
  }
  refreshAngleChip();
}

/** Compass-style readout of the snapped azimuth: 0° · 45° · … · 315°. */
function refreshAngleChip(): void {
  if (!angleChip) return;
  const deg = ((stepIndex % 8) + 8) % 8 * 45;
  angleChip.textContent = `${deg}°`;
}

// ── Per-frame update (called from main.ts animate loop) ──────────────────────

/**
 * Ease the yaw toward the active detent and re-apply the orbit position to
 * the orthographic camera while the rig owns the view. Also keeps the HUD
 * arrows' enabled/disabled styling in sync with availability.
 */
export function updateCameraRig(deltaTime: number): void {
  // 🧹 Owner request: the rotate HUD waits for the first room entry. JS
  // enforcement per frame (belt) on top of the CSS body:not(.in-room) rule
  // (braces) — the inline display here must agree with the class gate.
  if (hudWrap) {
    hudWrap.style.display = document.body.classList.contains('in-room') ? 'grid' : 'none';
  }
  refreshZoomButtons();

  // 🎬 Space-view drift: a slow continuous yaw UNDER the detent machinery —
  // both yaws advance together so the user's 45° arrow steps still tween
  // relative to the drifting frame. Leaving the space view re-snaps the rig
  // to the nearest detent (the tween carries it there smoothly).
  const drifting = guards?.isExteriorDrifting?.() ?? false;
  if (drifting) {
    const drift = EXT_DRIFT_RATE * Math.max(0, deltaTime);
    currentYaw += drift;
    targetYaw += drift;
  } else if (wasDrifting) {
    // 🧭 Owner ruling (2026-09-21): entering a room ALWAYS lands on 0°. The
    // drift left targetYaw somewhere between detents, and rounding to the
    // nearest one meant the fox arrived at whatever angle the station happened
    // to be turned to — usually 45°, and the chip beside DEV said so. Snap to
    // the home detent instead; the tween below still carries the camera there
    // smoothly, and the readout follows.
    stepIndex = 0;
    // A long drift leaves whole turns on currentYaw; fold them away first so
    // the tween takes the short way to the same 0°, not every turn back
    // (Copilot review, PR #169).
    currentYaw = ((currentYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    targetYaw = 0;
    refreshAngleChip();
  }
  wasDrifting = drifting;

  // Tween — exponential approach with a hard snap at the end.
  const remaining = targetYaw - currentYaw;
  if (Math.abs(remaining) > SNAP_EPS) {
    currentYaw += remaining * Math.min(1, EASE_RATE * deltaTime);
  } else {
    currentYaw = targetYaw;
  }
  // The station bias eases the same way, on its own track — a transit's turn
  // settles as smoothly as a detent click, and neither tween disturbs the
  // other's target.
  const biasRemaining = stationBias - currentBias;
  if (Math.abs(biasRemaining) > SNAP_EPS) {
    currentBias += biasRemaining * Math.min(1, EASE_RATE * deltaTime);
  } else {
    currentBias = stationBias;
  }

  // Reflect availability in the HUD arrows (only touch DOM on flips).
  const enabled = canRotate();
  if (enabled !== lastEnabledState) {
    lastEnabledState = enabled;
    for (const btn of [leftBtn, rightBtn]) {
      if (btn) setButtonEnabled(btn, enabled);
    }
  }

  // Steer the camera only when the ortho room camera is live at levels 2–4.
  if (!guards || guards.isCameraBusy()) return;
  const level = guards.getZoomLevel();
  const base = LEVEL_OFFSETS[level];
  if (!base) return;

  const camera = window.gameRenderer?.camera;
  if (!(camera instanceof THREE.OrthographicCamera)) return;

  camera.position.copy(base).applyAxisAngle(UP, currentYaw + currentBias);
  camera.lookAt(0, 0, 0);
}

// ── Init: HUD buttons + arrow-key bindings ────────────────────────────────────

/**
 * Build the top-right view cross and bind ←/→ keys. Call once from main.ts
 * init, after the zoom view exists. #223 (owner request): zoom joins rotate
 * in one cross — + above, − below, ◀ angle ▶ across the middle — in the
 * top-right corner, across the top from the DEV button in the top-left.
 */
export function initCameraRig(rigGuards: RigGuards): void {
  guards = rigGuards;

  const wrap = document.createElement('div');
  hudWrap = wrap;
  wrap.id = 'camera-rotate-hud';
  wrap.style.cssText = `
    position: fixed;
    top: 24px;
    right: 24px;
    z-index: ${ROT_Z};
    display: grid;
    grid-template-columns: 34px minmax(42px, auto) 34px;
    grid-template-areas:
      ".    in   ."
      "left chip right"
      ".    out  .";
    gap: 4px;
    font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
    user-select: none;
  `;

  const makeButton = (glyph: string, title: string, area: string, act: () => void): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = glyph;
    btn.title = title;
    btn.style.cssText = `
      grid-area: ${area};
      width: 100%;
      padding: 6px 0;
      background: rgba(4, 8, 22, 0.95);
      border: 1px solid rgba(212, 168, 75, 0.28);
      border-radius: 8px;
      color: #d4a84b;
      font-family: inherit;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
    `;
    btn.addEventListener('mouseenter', () => {
      btn.style.borderColor = 'rgba(212, 168, 75, 0.65)';
      btn.style.color = '#f0c060';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.borderColor = 'rgba(212, 168, 75, 0.28)';
      btn.style.color = '#d4a84b';
    });
    btn.addEventListener('click', (e) => {
      // Never let a view click double as click-to-enter / canvas click.
      e.stopPropagation();
      btn.blur();
      act();
    });
    return btn;
  };

  leftBtn = makeButton('◀', 'Rotate view 45° left (← or <)', 'left', () => rotateStep(-1));
  rightBtn = makeButton('▶', 'Rotate view 45° right (→ or >)', 'right', () => rotateStep(1));
  const zoom = rigGuards.zoom;
  if (zoom) {
    zoomInBtn = makeButton('+', 'Zoom in (+)', 'in', () => zoom.stepIn());
    zoomOutBtn = makeButton('−', 'Zoom out (-)', 'out', () => zoom.stepOut());
  }

  angleChip = document.createElement('div');
  angleChip.title = 'View rotation';
  angleChip.style.cssText = `
    grid-area: chip;
    min-width: 42px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(4, 8, 22, 0.95);
    border: 1px solid rgba(212, 168, 75, 0.28);
    border-radius: 8px;
    color: rgba(212, 168, 75, 0.75);
    font-size: 11px;
    letter-spacing: 1px;
  `;

  for (const el of [zoomInBtn, leftBtn, angleChip, rightBtn, zoomOutBtn]) {
    if (el) wrap.appendChild(el);
  }
  document.body.appendChild(wrap);
  refreshAngleChip();
  refreshZoomButtons();

  // Keyboard complement: ←/→, plus Shift+< / Shift+> (owner request — the
  // SHIFT gate keeps the bare ,/. typing keys inert; matched via e.code so
  // the chord is layout-independent). One detent per press (ignore
  // auto-repeat), and stay out of the way of typing and of the SpacePhone
  // (same guard pattern as the zoom hotkeys in zoom.ts).
  window.addEventListener('keydown', (e) => {
    let dir: 1 | -1 | 0 = 0;
    if (e.key === 'ArrowLeft') dir = -1;
    else if (e.key === 'ArrowRight') dir = 1;
    else if (e.shiftKey && e.code === 'Comma') dir = -1;  // Shift+, → '<'
    else if (e.shiftKey && e.code === 'Period') dir = 1;  // Shift+. → '>'
    if (dir === 0) return;
    if (e.repeat) return;
    // A focused <select> turns its options with these arrows; so does a
    // range slider or a radio group.
    if (isFormFieldTarget(e.target as HTMLElement | null)) return;
    if (document.getElementById('spacephone-container')?.classList.contains('active')) return;
    if (!canRotate()) return; // silent — keys shouldn't toast like misclicks
    e.preventDefault();
    rotateStep(dir);
  });

  console.log('✅ Camera rig initialized (45° view rotation, top-right HUD)');
}
