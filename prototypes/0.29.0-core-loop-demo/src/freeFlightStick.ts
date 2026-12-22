/**
 * 🕹️ The flight stick (issue 203): keyboard and joystick input for a person
 * flying the ship by hand from the helm.
 *
 * While the stick is taken, the flight keys belong to it: a capture-phase
 * listener swallows their keydowns before the avatar's WASD (input.ts), the
 * camera rig's keys or the device focus see them, so flying never walks the
 * pilot away from the helm. Key-ups pass through, so nothing else is left
 * holding a key down. Esc still steps back from the helm as usual. An
 * overlay that takes the keyboard for itself (the TV theatre, the arcade
 * stage) asks the stick to stand aside while it is up (suspendStickKeys):
 * its own capture listener comes after the stick's and would never see a
 * keydown the stick had swallowed. A panel that only wants the keys typed
 * INTO it (the phone's TV remote) marks itself `data-stick-aside` instead,
 * and only WHILE IT IS ON SCREEN: a key whose target is inside it passes the
 * stick by, like a key typed in a text field, while a key pressed with
 * focus elsewhere — or on a control the panel left focused as it slid
 * offscreen, the mark gone with it — is still the stick's, so the pilot is
 * never walked away from the helm by a key that was not meant for the
 * panel. Such a panel must stop the flight keys it receives from bubbling
 * on to input.ts itself (isFlightKey says which). A plain list of buttons
 * (the phone's home screen) marks itself `data-stick-aside="list"`: only
 * ↑, ↓ and Space pressed in it pass the stick by, so W, A, S and D still fly
 * the ship with the phone out.
 *
 *   W / ↑  thrust forward        S / ↓  thrust back
 *   A / ←  turn left             D / →  turn right
 *   Q      slide left            E      slide right
 *   X / Space  brake (kill the ship's speed)
 *
 * A gamepad or joystick (the browser Gamepad API) adds to the keys: stick X
 * turns, stick Y thrusts (push forward to go forward), a second stick's X
 * (axis 2) slides, and the first button brakes.
 *
 * 🖥 So does the flight computer's on-screen stick (FLIGHT CONTROLS on a
 * helm's CRT, helmCrtControls.ts): the buttons held down there, through
 * setScreenStick. Like the keys, it flies only while the stick is taken.
 */

import type { StickInput } from './freeFlight';
import { isFormFieldTarget } from './typingFocus';

const BINDINGS: Array<[string[], string]> = [
  [['KeyW', 'ArrowUp'], 'thrust+'],
  [['KeyS', 'ArrowDown'], 'thrust-'],
  [['KeyA', 'ArrowLeft'], 'yaw-'],
  [['KeyD', 'ArrowRight'], 'yaw+'],
  [['KeyQ'], 'strafe-'],
  [['KeyE'], 'strafe+'],
  [['KeyX', 'Space'], 'brake'],
];
const ACTION_OF = new Map<string, string>();
for (const [codes, action] of BINDINGS) for (const code of codes) ACTION_OF.set(code, action);

/** What the on-screen stick's held buttons ask for (null: none held). */
let screenStick: StickInput | null = null;

/** The on-screen stick: what its held buttons ask for, or null when none
 *  is held (or its screen has gone). */
export function setScreenStick(input: StickInput | null): void {
  screenStick = input;
}

const screenStickDrops = new Set<() => void>();

/** Called when the stick lets go of the on-screen stick by itself (the
 *  window lost focus, an overlay stood the stick aside, the stick was
 *  released), so the screen can let go of its held buttons too. Returns the
 *  unsubscribe. */
export function onScreenStickDropped(cb: () => void): () => void {
  screenStickDrops.add(cb);
  return () => {
    screenStickDrops.delete(cb);
  };
}

/** Let go of the on-screen stick, and tell its screen. */
function dropScreenStick(): void {
  if (screenStick === null) return;
  screenStick = null;
  for (const cb of [...screenStickDrops]) {
    try {
      cb();
    } catch {
      /* a screen's own bookkeeping; the stick is let go either way */
    }
  }
}

/** A stick axis this close to centre reads as centred. */
const DEADZONE = 0.15;

let taken = false;
const held = new Set<string>();
/** How many overlays that take the keyboard are up above the helm: while
 *  any is, the flight keys pass the stick by. A count, as one may open above
 *  another (the phone over the theatre). */
let standingAside = 0;

/** The flight keys a list of buttons takes for itself. */
const LIST_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'Space']);

/** Whether the key was pressed with focus inside a panel marked
 *  `data-stick-aside` (the phone's TV remote): the key is the panel's. Of a
 *  "list" only LIST_KEYS are. */
function insideStandingAsidePanel(target: EventTarget | null, code: string): boolean {
  const el = target as HTMLElement | null;
  const panel = typeof el?.closest === 'function' ? el.closest<HTMLElement>('[data-stick-aside]') : null;
  return !!panel && (panel.dataset?.stickAside !== 'list' || LIST_KEYS.has(code));
}

/** Whether a key code is one the stick binds (W/A/S/D/Q/E/X, the arrows,
 *  Space): what a `data-stick-aside` panel must keep from reaching input.ts. */
export function isFlightKey(code: string): boolean {
  return ACTION_OF.has(code);
}

function onKeyDown(e: KeyboardEvent): void {
  if (!taken || standingAside > 0 || isFormFieldTarget(e.target as HTMLElement | null) || insideStandingAsidePanel(e.target, e.code)) return;
  const action = ACTION_OF.get(e.code);
  if (!action) return;
  held.add(e.code);
  e.preventDefault();
  e.stopImmediatePropagation();
}

function onKeyUp(e: KeyboardEvent): void {
  held.delete(e.code);
}

function onBlur(): void {
  held.clear();
  dropScreenStick();
}

/** Take the stick: the flight keys are the pilot's until releaseStickKeys. */
export function takeStickKeys(): void {
  if (taken) return;
  taken = true;
  held.clear();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
}

export function releaseStickKeys(): void {
  if (!taken) return;
  taken = false;
  held.clear();
  dropScreenStick();
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('keyup', onKeyUp, true);
  window.removeEventListener('blur', onBlur);
}

export function stickKeysTaken(): boolean {
  return taken;
}

/** An overlay that takes the keyboard has opened above the helm: the flight
 *  keys are its until the returned release is called (once; a second call
 *  does nothing). Keys held at that moment are let go, as on a blur, and so
 *  is the flight computer's on-screen stick, so nothing flies the ship from
 *  behind a dialog; the gamepad is not the
 *  keyboard and is untouched. Fine to call while the stick is not taken: a
 *  stick taken while the overlay is up stands aside the same. */
export function suspendStickKeys(): () => void {
  standingAside += 1;
  held.clear();
  dropScreenStick();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    standingAside -= 1;
  };
}

function axis(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) < DEADZONE) return 0;
  // Rescale past the deadzone so a stick still reaches full deflection.
  return Math.sign(v) * Math.min(1, (Math.abs(v) - DEADZONE) / (1 - DEADZONE));
}

/** The first connected gamepad or joystick, or null. */
function pad(): Gamepad | null {
  try {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads ?? []) if (p && p.connected) return p;
  } catch {
    /* no Gamepad API here */
  }
  return null;
}

/** Is a gamepad or joystick connected (the helm names it)? */
export function stickPadName(): string | null {
  const p = pad();
  return p ? p.id : null;
}

/** What the keys and the joystick ask for right now. */
export function readStick(): StickInput {
  const on = (action: string) => {
    for (const code of held) if (ACTION_OF.get(code) === action) return true;
    return false;
  };
  let thrust = (on('thrust+') ? 1 : 0) - (on('thrust-') ? 1 : 0);
  let yaw = (on('yaw+') ? 1 : 0) - (on('yaw-') ? 1 : 0);
  let strafe = (on('strafe+') ? 1 : 0) - (on('strafe-') ? 1 : 0);
  let brake = on('brake');
  // The on-screen stick stands aside with the keys: an overlay is above it.
  if (screenStick && standingAside === 0) {
    thrust += screenStick.thrust;
    yaw += screenStick.yaw;
    strafe += screenStick.strafe;
    if (screenStick.brake) brake = true;
  }
  const p = pad();
  if (p) {
    yaw += axis(p.axes[0]);
    thrust -= axis(p.axes[1]);
    strafe += axis(p.axes[2]);
    if (p.buttons[0]?.pressed) brake = true;
  }
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return { thrust: clamp(thrust), strafe: clamp(strafe), yaw: clamp(yaw), brake };
}
