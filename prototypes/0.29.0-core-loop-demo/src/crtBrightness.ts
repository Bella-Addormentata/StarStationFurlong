/**
 * 🔆 Each CRT's brightness, turned by the knobs on its chin (Dorkmo
 * 2026-12-21: "can we increase/decrease the brightness of the monitor by
 * clicking on the knobs on the front of the box").
 *
 * Every monitor has its own: the big one on each desk, each of its small
 * ones, and each helm's flight computer, by the room, the piece of furniture
 * and the monitor's part in it (crtScreenKey). The room is in it because a
 * piece's id is only the room's own (every room's first desk from the
 * inventory is inv-computer-desk-1). The first knob on a chin turns it down
 * a step, the second turns it up (the keys - and = too, for the big screen);
 * both knobs' pointers show where it stands. It is this browser's own view,
 * kept here (as the small monitors' SHOW picks are), not the room's: each
 * monitor under its own key, so two open games turning different monitors
 * never undo each other.
 *
 * The tube in the room is dimmed through its material's colour
 * (crtDeskBuild.ts, helmCrtBuild.ts, by brightnessLinear, the same change as
 * the screen's); the terminal's screen, the small monitors' copies beside it
 * and the phone in the dock through a CSS brightness filter (crtDeskUI.ts,
 * helmCrtUI.ts, by brightnessFactor).
 */

import type { SmallMonitor } from './deskItems';
import { getDefaultRoomId } from './identity';

/** A monitor's part in its furniture: the desk's big one, a small one, the helm's. */
export type CrtRole = 'monitor' | SmallMonitor | 'helm';

/** One monitor: its room, its furniture's item id and its part (crtScreenKey). */
export type CrtScreenKey = string;

/** Steps from the dimmest (0) to the brightest. */
export const BRIGHTNESS_MAX = 8;
/** Where every tube starts: as it was drawn before the knobs turned. */
export const BRIGHTNESS_DEFAULT = 6;

const PREFIX = 'ssf-crt-brightness:';

/** The room the player is in: main.ts publishes it on every join, as the
 *  trunk's and the inventory's own per-room keys read it (world.ts,
 *  roomInventory.ts activeRoomId), and before then this install's own room. */
function activeRoom(): string {
  const id = (globalThis as { __ssfRoomId?: unknown }).__ssfRoomId;
  return typeof id === 'string' && id.length > 0 ? id : getDefaultRoomId();
}

/** The monitor `role` of the furniture `itemId` in `room` (the room the
 *  player is in, unless told). */
export function crtScreenKey(itemId: string, role: CrtRole, room: string = activeRoom()): CrtScreenKey {
  return `${room}|${itemId}|${role}`;
}

/** How bright the picture is at `level`, as the eye sees it: 1 at the
 *  default, from 0.4 to 1.2 (a CSS brightness() on the screen). */
export function brightnessFactor(level: number): number {
  return Math.round((0.4 + 0.1 * clampLevel(level)) * 100) / 100;
}

/** The same change for a tube in the room, whose colour is multiplied
 *  before the renderer turns it into screen colour (sRGB): the factor in
 *  linear light, so the room's tube and the window's screen match. */
export function brightnessLinear(level: number): number {
  return Math.pow(brightnessFactor(level), 2.2);
}

/** How far the knobs' pointers are turned at `level`, in degrees clockwise
 *  from straight up: −135 at the dimmest to +135 at the brightest. */
export function knobTurn(level: number): number {
  return -135 + (270 * clampLevel(level)) / BRIGHTNESS_MAX;
}

/** The picture's brightness at `level` as a percentage of how it was drawn
 *  (100 at the default), for a tip or a label. */
export function brightnessPercent(level: number): number {
  return Math.round(brightnessFactor(level) * 100);
}

function clampLevel(level: number): number {
  return Number.isFinite(level) ? Math.max(0, Math.min(BRIGHTNESS_MAX, Math.round(level))) : BRIGHTNESS_DEFAULT;
}

function storage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readStored(key: CrtScreenKey): number {
  try {
    const raw = storage()?.getItem(PREFIX + key);
    const v = raw === null || raw === undefined ? NaN : Number(raw);
    return raw !== null && raw !== undefined && raw.trim() !== '' && Number.isFinite(v) ? clampLevel(v) : BRIGHTNESS_DEFAULT;
  } catch {
    return BRIGHTNESS_DEFAULT;
  }
}

const levels = new Map<CrtScreenKey, number>();
const listeners = new Set<() => void>();
let watching: ((e: StorageEvent) => void) | null = null;

/** Another open game turned a monitor: take its level, and tell listeners.
 *  Started with the first level read, so a level kept here never goes stale
 *  (the room's tube reads it every frame, with nothing subscribed). */
function watchOtherTabs(): void {
  if (watching || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  watching = (e: StorageEvent) => {
    if (!e.key?.startsWith(PREFIX)) return;
    const key = e.key.slice(PREFIX.length);
    if (!levels.has(key)) return;
    const next = readStored(key);
    if (levels.get(key) === next) return;
    levels.set(key, next);
    for (const fn of [...listeners]) fn();
  };
  window.addEventListener('storage', watching);
}

/** Where `key`'s knobs stand (0 to BRIGHTNESS_MAX). */
export function brightnessLevel(key: CrtScreenKey): number {
  let level = levels.get(key);
  if (level === undefined) {
    watchOtherTabs();
    level = readStored(key);
    levels.set(key, level);
  }
  return level;
}

/** Turn `key` to `level` (clamped); listeners hear of a change. */
export function setBrightness(key: CrtScreenKey, level: number): void {
  const next = clampLevel(level);
  if (brightnessLevel(key) === next) return;
  levels.set(key, next);
  try {
    storage()?.setItem(PREFIX + key, String(next));
  } catch {
    /* A full or blocked store: the knob still turns for this visit. */
  }
  for (const fn of [...listeners]) fn();
}

/** A knob clicked: one step down (−1) or up (+1). Returns the new level. */
export function stepBrightness(key: CrtScreenKey, dir: -1 | 1): number {
  setBrightness(key, brightnessLevel(key) + dir);
  return brightnessLevel(key);
}

/** Hear of every change to any monitor's brightness. */
export function subscribeBrightness(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests: forget what was read, so the store is read again. */
export function resetBrightnessForTest(): void {
  levels.clear();
  listeners.clear();
  if (watching && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('storage', watching);
  }
  watching = null;
}
