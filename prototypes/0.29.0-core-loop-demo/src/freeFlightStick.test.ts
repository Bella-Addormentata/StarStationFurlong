/**
 * 🕹️ freeFlightStick — the flight keys and a gamepad or joystick (issue 203).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFlightKey, onScreenStickDropped, readStick, releaseStickKeys, setScreenStick, stickKeysTaken, stickPadName, suspendStickKeys, takeStickKeys } from './freeFlightStick';

type Listener = (e: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
let pads: Array<Partial<Gamepad> | null> = [];

beforeEach(() => {
  listeners.clear();
  pads = [];
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => { listeners.get(type)?.delete(fn); },
  });
  vi.stubGlobal('navigator', { getGamepads: () => pads });
});

afterEach(() => {
  releaseStickKeys();
  vi.unstubAllGlobals();
});

/** A key event as the window's listeners see it; says whether it was swallowed. */
function key(type: 'keydown' | 'keyup', code: string, target: unknown = null): boolean {
  let swallowed = false;
  const e = { code, target, preventDefault: () => { swallowed = true; }, stopImmediatePropagation: () => {} };
  for (const fn of listeners.get(type) ?? []) fn(e);
  return swallowed;
}

function gamepad(axes: number[], brake = false): Partial<Gamepad> {
  return { id: 'Test Stick', connected: true, axes, buttons: [{ pressed: brake, touched: brake, value: brake ? 1 : 0 }] as unknown as GamepadButton[] };
}

describe('the flight keys', () => {
  it('belong to the stick only while it is taken, and are swallowed then', () => {
    expect(key('keydown', 'KeyW')).toBe(false);
    expect(readStick().thrust).toBe(0);
    takeStickKeys();
    expect(stickKeysTaken()).toBe(true);
    expect(key('keydown', 'KeyW')).toBe(true);
    expect(key('keydown', 'KeyA')).toBe(true);
    expect(key('keydown', 'KeyE')).toBe(true);
    expect(readStick()).toEqual({ thrust: 1, yaw: -1, strafe: 1, brake: false });
    // Not a flight key: passes through.
    expect(key('keydown', 'KeyF')).toBe(false);
    key('keyup', 'KeyW');
    expect(readStick().thrust).toBe(0);
    expect(key('keydown', 'Space')).toBe(true);
    expect(readStick().brake).toBe(true);
    releaseStickKeys();
    expect(stickKeysTaken()).toBe(false);
    expect(listeners.get('keydown')?.size ?? 0).toBe(0);
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
  });

  it('leave a text field alone, and are all let go when the window loses focus', () => {
    takeStickKeys();
    expect(key('keydown', 'KeyW', { tagName: 'INPUT' })).toBe(false);
    expect(readStick().thrust).toBe(0);
    key('keydown', 'ArrowUp');
    key('keydown', 'ArrowRight');
    expect(readStick()).toMatchObject({ thrust: 1, yaw: 1 });
    for (const fn of listeners.get('blur') ?? []) fn({});
    expect(readStick()).toMatchObject({ thrust: 0, yaw: 0 });
  });

  it('stand aside while an overlay that takes the keyboard is up — keys held then let go — and are the stick\'s again once every overlay has released', () => {
    takeStickKeys();
    key('keydown', 'KeyW');
    expect(readStick().thrust).toBe(1);
    const theatre = suspendStickKeys(); // the TV theatre opens over the helm
    expect(readStick().thrust).toBe(0); // the W held as it opened is let go
    expect(key('keydown', 'KeyW')).toBe(false); // the theatre's own listener sees it: nothing flies the ship
    expect(readStick().thrust).toBe(0);
    const phone = suspendStickKeys(); // the phone, above the theatre
    theatre(); // the theatre closes first…
    expect(key('keydown', 'KeyA')).toBe(false); // …the phone is still up
    theatre(); // a second release of the same overlay counts for nothing
    phone();
    expect(key('keydown', 'KeyA')).toBe(true);
    expect(readStick().yaw).toBe(-1);
    // An overlay up before the stick is taken stands it aside the same.
    releaseStickKeys();
    const stage = suspendStickKeys();
    takeStickKeys();
    expect(key('keydown', 'KeyW')).toBe(false);
    stage();
    expect(key('keydown', 'KeyW')).toBe(true);
  });

  it('let a key typed into a panel marked data-stick-aside through (the phone\'s TV remote), and keep every other key', () => {
    takeStickKeys();
    const remote = { tagName: 'BUTTON', closest: (sel: string) => (sel === '[data-stick-aside]' ? {} : null) };
    expect(key('keydown', 'ArrowDown', remote)).toBe(false); // the remote's own ↓, not thrust
    expect(key('keydown', 'Space', remote)).toBe(false); // presses the remote's button, not the brake
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
    const world = { tagName: 'CANVAS', closest: () => null };
    expect(key('keydown', 'KeyW', world)).toBe(true); // focus back on the world with the phone still up: the pilot flies
    expect(readStick().thrust).toBe(1);
    expect(key('keydown', 'KeyW', { tagName: 'DIV' })).toBe(true); // a target with no closest() is the world's too
  });

  it('let only ↑, ↓ and Space through to a list of buttons (the phone\'s home screen), so the pilot still steers', () => {
    takeStickKeys();
    const tile = { tagName: 'BUTTON', closest: () => ({ dataset: { stickAside: 'list' } }) };
    for (const code of ['ArrowUp', 'ArrowDown', 'Space']) expect(key('keydown', code, tile), code).toBe(false);
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
    for (const code of ['KeyW', 'ArrowRight']) expect(key('keydown', code, tile), code).toBe(true);
    expect(readStick()).toMatchObject({ thrust: 1, yaw: 1 });
  });

  it('names the flight keys a standing-aside panel must hold back from input.ts', () => {
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyX', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) expect(isFlightKey(code)).toBe(true);
    for (const code of ['Tab', 'Escape', 'Enter', 'KeyF', 'KeyK']) expect(isFlightKey(code)).toBe(false);
  });
});

describe('a gamepad or joystick', () => {
  it('turns on X, thrusts on Y pushed forward, slides on the second X, and brakes on the first button', () => {
    expect(stickPadName()).toBeNull();
    pads = [null, gamepad([1, -1, -1], true)];
    expect(stickPadName()).toBe('Test Stick');
    expect(readStick()).toEqual({ thrust: 1, yaw: 1, strafe: -1, brake: true });
  });

  it('reads a centred stick inside the deadzone as still, and still reaches full deflection past it', () => {
    pads = [gamepad([0.1, -0.14, 0.05])];
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
    pads = [gamepad([0.575, 0, 0])];
    expect(readStick().yaw).toBeCloseTo(0.5, 9);
  });

  it('adds to the keys, clamped to full deflection', () => {
    takeStickKeys();
    key('keydown', 'KeyD');
    pads = [gamepad([1, 0, 0])];
    expect(readStick().yaw).toBe(1);
    pads = [gamepad([-1, 0, 0])];
    expect(readStick().yaw).toBe(0);
  });

  it('is skipped when disconnected, or when the browser has no Gamepad API', () => {
    pads = [{ ...gamepad([1, 1, 1], true), connected: false }];
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
    vi.stubGlobal('navigator', {});
    expect(stickPadName()).toBeNull();
    vi.stubGlobal('navigator', { getGamepads: () => { throw new Error('blocked'); } });
    expect(readStick().brake).toBe(false);
  });
});

describe("the flight computer's on-screen stick", () => {
  it('adds what its held buttons ask for to the keys, and is let go with the stick', () => {
    takeStickKeys();
    key('keydown', 'KeyW');
    setScreenStick({ thrust: 1, yaw: -1, strafe: 1, brake: false });
    expect(readStick()).toEqual({ thrust: 1, yaw: -1, strafe: 1, brake: false });
    setScreenStick({ thrust: 0, yaw: 0, strafe: 0, brake: true });
    expect(readStick()).toEqual({ thrust: 1, yaw: 0, strafe: 0, brake: true });
    releaseStickKeys();
    expect(readStick()).toEqual({ thrust: 0, yaw: 0, strafe: 0, brake: false });
  });

  it('is let go when the window loses focus or an overlay stands the stick aside, and tells its screen', () => {
    let drops = 0;
    const off = onScreenStickDropped(() => { drops += 1; });
    takeStickKeys();
    setScreenStick({ thrust: 1, yaw: 0, strafe: 0, brake: false });
    expect(readStick().thrust).toBe(1);
    for (const fn of listeners.get('blur') ?? []) fn({}); // THRUST held as the window loses focus
    expect(readStick().thrust).toBe(0);
    expect(drops).toBe(1);
    setScreenStick({ thrust: 0, yaw: 1, strafe: 0, brake: false });
    const phone = suspendStickKeys(); // the phone comes up over the helm mid-hold
    expect(readStick().yaw).toBe(0);
    expect(drops).toBe(2);
    setScreenStick({ thrust: 0, yaw: 1, strafe: 0, brake: false }); // a press behind the phone
    expect(readStick().yaw).toBe(0); // stands aside with the keys
    phone();
    expect(readStick().yaw).toBe(1);
    off();
    releaseStickKeys();
    expect(drops).toBe(2); // unsubscribed
    expect(readStick().yaw).toBe(0);
  });
});
