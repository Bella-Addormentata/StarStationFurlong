/**
 * 🔆 Each CRT's brightness, turned by the knobs on its chin (Dorkmo
 * 2026-12-21: "can we increase/decrease the brightness of the monitor by
 * clicking on the knobs on the front of the box").
 *
 * Every monitor has its own: the desk's big one, each small one, and the
 * helm's flight computer. The first knob on a chin turns it down a step, the
 * second turns it up; both knobs' pointers show where it stands. It is this
 * browser's own view, kept here (as the small monitors' SHOW picks are), not
 * the room's.
 *
 * The tube in the room is dimmed through its material's colour
 * (crtDeskBuild.ts, helmCrtBuild.ts); the terminal's screen and the small
 * monitors' copies beside it through a CSS brightness filter (crtDeskUI.ts,
 * helmCrtUI.ts).
 */

import type { SmallMonitor } from './deskItems';

/** A CRT whose brightness turns: the desk's monitors by their desk item, and the helm's. */
export type CrtScreenId = 'monitor' | SmallMonitor | 'helm';

/** Steps from the dimmest (0) to the brightest. */
export const BRIGHTNESS_MAX = 8;
/** Where every tube starts: as it was drawn before the knobs turned. */
export const BRIGHTNESS_DEFAULT = 6;

const KEY = 'ssf-crt-brightness';
const IDS: readonly CrtScreenId[] = ['monitor', 'monitor2', 'monitor3', 'monitor4', 'monitor5', 'helm'];

/** How bright the picture is at `level`: 1 at the default, from 0.4 to 1.2. */
export function brightnessFactor(level: number): number {
  return Math.round((0.4 + 0.1 * clampLevel(level)) * 100) / 100;
}

/** How far the knobs' pointers are turned at `level`, in degrees clockwise
 *  from straight up: −135 at the dimmest to +135 at the brightest. */
export function knobTurn(level: number): number {
  return -135 + (270 * clampLevel(level)) / BRIGHTNESS_MAX;
}

/** The level as a percentage of the brightest, for a tip. */
export function brightnessPercent(level: number): number {
  return Math.round((100 * clampLevel(level)) / BRIGHTNESS_MAX);
}

function clampLevel(level: number): number {
  return Number.isFinite(level) ? Math.max(0, Math.min(BRIGHTNESS_MAX, Math.round(level))) : BRIGHTNESS_DEFAULT;
}

function load(): Partial<Record<CrtScreenId, number>> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<CrtScreenId, number>> = {};
    for (const id of IDS) {
      const v = (parsed as Record<string, unknown>)[id];
      if (typeof v === 'number' && Number.isFinite(v)) out[id] = clampLevel(v);
    }
    return out;
  } catch {
    return {};
  }
}

let levels: Partial<Record<CrtScreenId, number>> | null = null;
const listeners = new Set<() => void>();

function current(): Partial<Record<CrtScreenId, number>> {
  if (!levels) levels = load();
  return levels;
}

/** Where `id`'s knobs stand (0 to BRIGHTNESS_MAX). */
export function brightnessLevel(id: CrtScreenId): number {
  return current()[id] ?? BRIGHTNESS_DEFAULT;
}

/** Turn `id` to `level` (clamped); listeners hear of a change. */
export function setBrightness(id: CrtScreenId, level: number): void {
  const next = clampLevel(level);
  if (brightnessLevel(id) === next) return;
  levels = { ...current(), [id]: next };
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(levels));
  } catch {
    /* A full or blocked store: the knob still turns for this visit. */
  }
  for (const fn of [...listeners]) fn();
}

/** A knob clicked: one step down (−1) or up (+1). Returns the new level. */
export function stepBrightness(id: CrtScreenId, dir: -1 | 1): number {
  setBrightness(id, brightnessLevel(id) + dir);
  return brightnessLevel(id);
}

/** Hear of every change to any monitor's brightness. */
export function subscribeBrightness(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests: forget what was read, so the store is read again. */
export function resetBrightnessForTest(): void {
  levels = null;
  listeners.clear();
}
