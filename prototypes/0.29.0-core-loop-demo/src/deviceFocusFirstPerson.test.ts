/**
 * 👁️ A device used from first person (#328): deviceFocus.ts and zoom.ts
 * handing the camera to each other.
 *
 * dorkmo: "the casino atm/cashier cannot be clicked on while in first person.
 * You have to zoom out to isometric view first, then click on the atm, then
 * you are zoomed back in to first person to operate the machine." So the two
 * real modules are run together here: the focus flies from the player's own
 * eye, zoom level 1 stands all the while, and the same eye gets the picture
 * back, turned to the device. The room view's own way in and out is pinned
 * beside it, unchanged.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { stubDom } from './computedCrapsUiKit';
import type { DeviceTarget, DeviceUI } from './devices';
import type { Player } from './player';

const EYE = 1.25;
const FRAME = 1 / 60;

/** The cashier of the issue: 2 m along +z, its screen facing the player. */
const CASHIER: DeviceTarget = {
  id: 'cash',
  kind: 'cashier',
  front: { x: 1, z: 1 },
  faceAngle: 0,
  eye: new THREE.Vector3(1, 1.55, 1),
  anchor: new THREE.Vector3(1, 1.15, 2),
};

interface Hooks { onArrived: () => void; requestRelease: () => void }

function makePlayer() {
  const mesh = new THREE.Group();
  const fur = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mesh.add(fur);
  let hooks: Hooks | null = null;
  const player = {
    mesh,
    getPosition: () => mesh.position,
    getEyeOffset: () => EYE,
    navigateToDevice: (_d: DeviceTarget, h: Hooks) => { hooks = h; },
    releaseDevice: vi.fn(),
  };
  return { player, fur, arrive: () => { mesh.position.set(CASHIER.front.x, 0, CASHIER.front.z); hooks!.onArrived(); } };
}

async function setUp() {
  vi.resetModules();
  vi.useFakeTimers();
  const ortho = new THREE.OrthographicCamera(-7, 7, 7, -7);
  ortho.position.set(22, 26, 22);
  ortho.lookAt(0, 0, 0);
  const renderer = { camera: ortho as THREE.Camera, renderer: { domElement: null } };
  const { player, fur, arrive } = makePlayer();
  const listeners = new Map<string, (e: unknown) => void>();
  const body = stubDom({
    gameRenderer: renderer,
    world: { getPlayer: () => player },
    addEventListener: (type: string, fn: (e: unknown) => void) => { listeners.set(type, fn); },
  });
  const freed = vi.fn();
  Object.assign(document, { getElementById: () => null, pointerLockElement: null, exitPointerLock: freed });
  Object.assign(body, { classList: { contains: () => true } });
  const { MultiScaleZoomView } = await import('./zoom');
  const { deviceFocus } = await import('./deviceFocus');
  const zoom = new MultiScaleZoomView();
  (window as unknown as { multiScaleZoom: unknown }).multiScaleZoom = zoom;
  const ui = { mount: vi.fn(), unmount: vi.fn(), update: vi.fn() } satisfies DeviceUI;
  const frames = (n: number, each?: () => void): void => {
    for (let i = 0; i < n; i++) { deviceFocus.update(FRAME); zoom.tick(); each?.(); }
  };
  const open = (device: DeviceTarget = CASHIER): void => {
    deviceFocus.beginFocus(player as unknown as Player, device, ui);
    arrive();
  };
  const cam = (): THREE.Camera => renderer.camera;
  const heading = (): { yaw: number; pitch: number } => {
    const d = cam().getWorldDirection(new THREE.Vector3());
    return { yaw: Math.atan2(d.x, d.z), pitch: Math.asin(d.y) };
  };
  /** Into first person, settled at the eye, looking along `yaw`. */
  const firstPerson = (yaw = 0): void => {
    zoom.requestFirstPerson(yaw);
    frames(40);
    expect(zoom.isFirstPersonSettled()).toBe(true);
  };
  return { zoom, deviceFocus, player, fur, ui, ortho, freed, frames, open, cam, heading, firstPerson, listeners };
}

let g: Awaited<ReturnType<typeof setUp>>;
beforeEach(async () => { g = await setUp(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('👁️ #328: a device clicked in first person', () => {
  it("opens from the player's eye, with no look round from above", () => {
    g.firstPerson(0.4);
    const own = g.cam();
    g.open();
    expect(g.deviceFocus.getState()).toBe('FOCUSING');
    expect(g.cam()).not.toBe(own); // the focus camera has the picture…
    expect(g.cam().position.toArray()).toEqual(own.position.toArray()); // …from the same eye…
    expect(g.heading().yaw).toBeCloseTo(0.4, 5); // …looking the same way.
    let highest = 0;
    g.frames(40, () => { highest = Math.max(highest, g.cam().position.y); });
    expect(highest).toBeLessThan(1.6); // never up to the room view's camera
    expect(g.deviceFocus.getState()).toBe('FOCUSED');
    expect(g.ui.mount).toHaveBeenCalledTimes(1);
    expect(g.cam().position.toArray()).toEqual(CASHIER.eye.toArray());
    expect(g.player.mesh.visible).toBe(false);
  });

  it('stays zoom level 1 throughout, and the free look leaves the camera alone', () => {
    g.firstPerson();
    g.open();
    const focus = g.cam();
    g.frames(120, () => {
      expect(g.zoom.getLevel()).toBe(1);
      expect(g.cam()).toBe(focus);
    });
    expect(g.deviceFocus.getZoom()).not.toBeNull(); // the wheel is the device's
  });

  it('gives the picture back to the same eye, turned to the device', () => {
    g.firstPerson(2.5); // looking well away from it when they got there
    const own = g.cam();
    g.open();
    g.frames(40);
    g.deviceFocus.release();
    expect(g.ui.unmount).toHaveBeenCalledTimes(1);
    g.frames(40, () => { expect(g.player.mesh.visible).toBe(false); });
    expect(g.deviceFocus.getState()).toBe('IDLE');
    expect(g.cam()).toBe(own);
    expect(g.zoom.getLevel()).toBe(1);
    expect(g.cam().position.toArray()).toEqual([1, EYE, 1]);
    expect(g.heading().yaw).toBeCloseTo(0, 5);
    expect(g.heading().pitch).toBeCloseTo(Math.atan2(CASHIER.anchor.y - EYE, 1), 5);
    expect(g.player.releaseDevice).toHaveBeenCalledTimes(1);
    expect((g.fur.material as THREE.Material).opacity).toBeLessThan(0.1); // as first person left it
  });

  it('turns the short way round, smoothly, even from looking the other way', () => {
    g.firstPerson(-3);
    let last = -3;
    g.open();
    let most = 0;
    g.frames(40, () => {
      const { yaw } = g.heading();
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last))));
      last = yaw;
    });
    expect(last).toBeCloseTo(0, 5);
    expect(most).toBeLessThan(0.25); // 3 rad over 27 frames, eased: no jump
  });

  it('a table looked at from above leaves you looking across it, not at your feet', () => {
    g.firstPerson();
    g.open({ ...CASHIER, anchor: new THREE.Vector3(1, 0.3, 1.4) });
    g.frames(40);
    g.deviceFocus.release();
    g.frames(40);
    expect(g.heading().pitch).toBeCloseTo(-0.35, 5);
  });

  it('let go at once (a room swap) is first person again on the same frame', () => {
    g.firstPerson();
    const own = g.cam();
    g.open();
    g.frames(40);
    g.deviceFocus.forceRelease();
    expect(g.cam()).toBe(own);
    expect(g.player.mesh.visible).toBe(false);
    expect(g.deviceFocus.isActive()).toBe(false);
    expect(g.player.releaseDevice).toHaveBeenCalledTimes(1);
  });

  it('keeps the view until the trunk lid is up, and gives it back if it never was', () => {
    let ready: () => void = () => {};
    const closed = vi.fn();
    const trunk = { ...CASHIER, prepare: (go: () => void) => { ready = go; }, onRelease: closed };
    g.firstPerson();
    const own = g.cam();
    g.open(trunk);
    g.frames(10);
    expect(g.deviceFocus.getState()).toBe('PREPARING');
    expect(g.cam()).toBe(own);
    expect(g.deviceFocus.getCamera()).toBeNull(); // clicks still go by the view's own
    g.deviceFocus.release();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(g.cam()).toBe(own);
    g.open(trunk);
    ready();
    g.frames(40);
    expect(g.deviceFocus.getState()).toBe('FOCUSED');
  });

  it('a wheel zoom still settling as the device opens has settled when the view comes back', () => {
    const wide = (): number => (g.cam() as THREE.PerspectiveCamera).fov;
    const frame = (): void => { vi.advanceTimersByTime(1000 * FRAME); g.frames(1); };
    g.firstPerson();
    frame();
    g.zoom.getFirstPersonZoom()!.wheel(-300); // three notches in
    frame();
    g.open();
    for (let i = 0; i < 40; i++) frame();
    g.deviceFocus.release();
    let before = 0;
    while (g.deviceFocus.getState() !== 'IDLE') { before = wide(); frame(); }
    expect(Math.abs(wide() - before)).toBeLessThan(0.1);
    const back = wide();
    frame();
    expect(wide()).toBe(back);
  });

  it('a zoom out pressed just before arriving is dropped, not run under the device', () => {
    g.firstPerson();
    g.zoom.stepOut(); // the blink starts; the view changes when the lids meet
    const later = vi.fn();
    g.zoom.requestRoomView(later);
    g.open();
    const focus = g.cam();
    g.frames(60, () => { expect(g.cam()).toBe(focus); });
    expect(g.zoom.getLevel()).toBe(1);
    g.deviceFocus.release();
    g.frames(40);
    // Zooming out later does only that.
    g.zoom.stepOut();
    g.frames(40);
    expect(g.zoom.getLevel()).toBe(2);
    expect(g.cam()).toBe(g.ortho);
    expect(later).not.toHaveBeenCalled();
    expect(g.player.mesh.visible).toBe(true);
    expect((g.fur.material as THREE.Material).opacity).toBe(1);
  });

  it('frees a locked mouse for the device', () => {
    g.firstPerson();
    Object.assign(document, { pointerLockElement: {} });
    g.open();
    expect(g.freed).toHaveBeenCalledTimes(1);
  });

  it('what has to follow in the room view gets there by itself (EDIT ROOM)', () => {
    g.firstPerson();
    g.open();
    g.frames(40);
    const edit = vi.fn(() => { expect(g.zoom.getLevel()).toBe(2); });
    g.deviceFocus.releaseThen(() => g.zoom.requestRoomView(edit));
    g.frames(80);
    expect(edit).toHaveBeenCalledTimes(1);
    expect(g.cam()).toBe(g.ortho);
  });
});

describe('the room view opens devices as before', () => {
  it('flies in from above and back, the avatar fading out and in', () => {
    g.open();
    expect(g.cam().position.y).toBeCloseTo(26, 5);
    g.frames(40);
    expect(g.deviceFocus.getState()).toBe('FOCUSED');
    expect(g.player.mesh.visible).toBe(false);
    g.deviceFocus.release();
    expect(g.player.mesh.visible).toBe(true);
    g.frames(40);
    expect(g.cam()).toBe(g.ortho);
    expect(g.zoom.getLevel()).toBe(2);
    expect((g.fur.material as THREE.Material).opacity).toBe(1);
  });

  it('refuses from outside the station, and lets the player go', () => {
    vi.spyOn(g.zoom, 'getLevel').mockReturnValue(3);
    g.open();
    expect(g.deviceFocus.getState()).toBe('IDLE');
    expect(g.player.releaseDevice).toHaveBeenCalledTimes(1);
  });
});
