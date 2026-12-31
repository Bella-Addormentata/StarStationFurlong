/**
 * 🚪 What one works an AIRLOCK HATCH by, inside and outside (Dorkmo, 2026-12-31: "If we make some levers and valves be the open and close,
 * and transfer air in and out, can we get rid of some of the buttons on the screen so it is just a display on info without buttons? Perhaps
 * a player could click on the end of the tether to attach and detach from it? Maybe we need to move the end on to a mounting pole to put it
 * closer to the door so the player can see it from inside?").
 *
 * A lever on the frame opens and shuts the hatch, a valve under the screen sets the pumps, and on a pole in the doorway hang the ends of
 * the tether and of the air hose. Here is where all of that is, and what somebody points at; hatchBuild.ts draws it, hatchScreen.ts says
 * what each does.
 *
 * Local frame of both sides: the hull is at z = 0, one looks at it from +z, and stands on y = 0. Pinned by hatchParts.test.ts.
 */

import * as THREE from 'three';
import type { DeviceTarget } from './devices';
import type { ScreenButton } from './screenButtons';
import type { At } from './suitKit';

export type HatchPart = 'lever' | 'valve' | 'rope' | 'hose' | 'door';
export const HATCH_PARTS: readonly HatchPart[] = ['lever', 'valve', 'rope', 'hose', 'door'];

/** The door: where its middle is, how wide and high it is, and how much of each corner is cut off. */
export const DOOR = { x: -0.28, y: 1.17, w: 1.06, h: 1.94, cut: 0.27 } as const;
/** The screens: the middle of the glass and how wide it is, inside and on the hull. */
export const HATCH_DESK = { x: 0.71, y: 1.57, z: 0.131, w: 0.44 } as const;
export const OUTER_DESK = { x: 0.71, y: 1.57, z: 0.105, w: 0.37 } as const;

/** How far the pole is off the middle of the door: outside that is to the left, so it is to the right from inside. */
const ASIDE = 0.36;
/** The lever's pivot, the middle of the valve's wheel, and the hooks on the pole. */
export interface HatchSide { lever: At; valve: At; hooks: Readonly<Record<'rope' | 'hose', At>> }
const side = (isOutside: boolean): HatchSide => {
  // (Inside there is only so much depth to a doorway.)
  const [x, z, front] = isOutside ? [DOOR.x - ASIDE, 0.46, 0.2] : [DOOR.x + ASIDE, 0.07, 0.13];
  return { lever: [0.345, 1.17, front], valve: [0.71, 0.98, 0.14], hooks: { rope: [x, 1.52, z], hose: [x, 1.1, z] } };
};
export const HATCH_SIDES = { inside: side(false), outside: side(true) } as const;
export const sideOf = (isOutside: boolean): HatchSide => HATCH_SIDES[isOutside ? 'outside' : 'inside'];

/** The lever is so long, m, and the wheel of the valve has this radius. */
export const [LEVER, WHEEL] = [0.27, 0.15];

/** How much room each of them takes, for a pointer or a thumb: its middle, and how wide, high and deep. */
export function boxOf(part: HatchPart, isOutside: boolean): { at: At; size: At } {
  const { lever, valve, hooks } = sideOf(isOutside);
  switch (part) {
    case 'lever': return { at: [lever[0], lever[1], lever[2] + 0.05], size: [0.2, 2 * LEVER + 0.12, 0.12] };
    case 'valve': return { at: valve, size: [2 * WHEEL + 0.08, 2 * WHEEL + 0.08, 0.14] };
    case 'door': return { at: [DOOR.x, DOOR.y, 0], size: [DOOR.w, DOOR.h, 0.04] };
    default: { const [x, y, z] = hooks[part]; return { at: [x, y - 0.09, z], size: [0.24, 0.36, 0.14] }; }
  }
}
/** The same as buttons, cm from the top left, for the arrow keys to go between them (screenButtons.ts). */
export function spotOf(part: HatchPart, isOutside: boolean): Pick<ScreenButton, 'x' | 'y' | 'w' | 'h'> {
  const { at: [x, y], size: [w, h] } = boxOf(part, isOutside);
  return { x: 100 * (x - w / 2), y: -100 * (y + h / 2), w: 100 * w, h: 100 * h };
}

/** All that belongs to it, for a click that is on none of them. */
const ALL = new THREE.Box3(new THREE.Vector3(-1.7, 0, -0.05), new THREE.Vector3(1.05, 2.5, 0.05));
const BOXES = [false, true].map((isOutside) => HATCH_PARTS.map((part) => {
  const { at, size } = boxOf(part, isOutside);
  return { part, box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...at), new THREE.Vector3(...size)) };
}));
/** What a ray meets first of a hatch that is there: one of those `parts`, null for something else of it, undefined for nothing. */
export function partAt(ray: THREE.Ray, hatch: THREE.Object3D, isOutside: boolean, parts: readonly HatchPart[]): HatchPart | null | undefined {
  hatch.updateWorldMatrix(true, false);
  const [here, at] = [ray.clone().applyMatrix4(hatch.matrixWorld.clone().invert()), new THREE.Vector3()];
  let [first, near]: [HatchPart | null, number] = [null, Infinity];
  for (const { part, box } of BOXES[isOutside ? 1 : 0]) {
    if (!parts.includes(part) || !here.intersectBox(box, at)) continue;
    const off = at.distanceTo(here.origin);
    if (off < near) [first, near] = [part, off];
  }
  return first ?? (here.intersectBox(ALL, at) ? null : undefined);
}

// ── What one sees of it who works it ─────────────────────────────────────────

/** From the pole to the far edge of the screen, and how high all of it is, m. */
const TALL = { y: 1.3, h: 1.4 } as const;
const RIGHT = HATCH_DESK.x + 0.28;
/** How far off one sees so much, m, by the angle of the camera. */
export const farOff = (w: number, h: number, fov: number, aspect: number): number => Math.max(h / 0.86, w / (0.94 * aspect)) / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
/** Where to look from: over which spot, and how far off. In a wide window one sees the whole doorway as well, on a phone that is held
 *  upright only as much of it as the pole needs. */
export function deskView(isOutside: boolean, fov: number, aspect: number): { x: number; y: number; off: number } {
  // (From inside the doorway goes on at the left of the pole: some of that to click on. Outside the pole is nearer, and so further to the side.)
  const left = sideOf(isOutside).hooks.rope[0] - 0.3;
  const off = farOff(RIGHT - left, TALL.h, fov, aspect);
  const shows = 0.94 * aspect * off * 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const middle = (RIGHT + Math.min(left, DOOR.x - DOOR.w / 2 - 0.15)) / 2;
  return { x: Math.max(middle, RIGHT - shows / 2), y: TALL.y, off };
}
/** (deviceFocus.ts FOCUS_FOV, which the shapes of things can't ask for.) */
const INSIDE_FOV = 50;
/** The view of the one inside, in a window of that shape. */
export function seenWhole<T extends Pick<DeviceTarget, 'eye' | 'anchor'>>(device: T, aspect: number): T {
  const { x, y, off } = deskView(false, INSIDE_FOV, aspect);
  const out = device.eye.clone().sub(device.anchor).setY(0).normalize();
  const anchor = device.anchor.clone().add(new THREE.Vector3(out.z, 0, -out.x).multiplyScalar(x)).setY(y);
  return { ...device, anchor, eye: anchor.clone().addScaledVector(out, off) };
}
