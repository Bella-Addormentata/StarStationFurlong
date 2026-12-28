/**
 * 🖥🖥 What the computer desk's small monitors show (Dorkmo 2026-12-19:
 * "perhaps we could add a second monitor to the desk if we want to have
 * something else on display on a secondary screen"; 2026-12-21: "then maybe
 * we can have some flight systems focused displays available in the
 * settings. like fuel levels and trajectory info etc.").
 *
 * Each small monitor (monitor2 … monitor5, deskItems.ts) is a display, not a
 * second terminal: it shows one thing
 * of the player's choosing while the big screen runs any app, the map while
 * a game is up, say. SHOW on its chin steps through what it can show, and
 * the desk computer's SETTINGS ▸ DISPLAYS picks it too, a photo included; the choice is this player's, kept in the browser, as everything a desk's screen
 * shows is local to whoever looks at it.
 *
 * Pure painting on the same 256 × 192 canvas as the first tube (the 3D piece,
 * crtDeskBuild.ts, owns it; the full-screen terminal, crtDeskUI.ts, shows a
 * copy of it beside the big screen). The clock paints itself here; an app's
 * picture is registered by the module that owns the app (crtDeskUI.ts
 * registers MAPS, CHAT ROOMS, the call from VIDEO CHAT and MARKET), so the 3D piece
 * needs no app code.
 */

import { AMBER, CRT_SCREEN_H, CRT_SCREEN_W, type CrtScreenSurface } from './crtDeskScreen';
import { SMALL_MONITORS, type SmallMonitor } from './deskItems';
import { drawPixelText, pixelTextWidth } from './pixelFont';

/** What a small monitor can show, in SHOW's order: an app's picture, the
 *  clock, the craft's flight systems (crtFlightDisplays.ts: fuel, its
 *  trajectory, the traffic round it), a photo from the player's own
 *  SpacePhone (crtScreen2Image.ts), or nothing. */
export const SCREEN2_MODES = ['maps', 'chat', 'call', 'market', 'clock', 'fuel', 'trajectory', 'radar', 'image', 'off'] as const;
export type Screen2Mode = (typeof SCREEN2_MODES)[number];

export const SCREEN2_LABEL: Record<Screen2Mode, string> = {
  maps: 'MAP',
  chat: 'CHAT',
  call: 'CALL',
  market: 'MARKET',
  clock: 'CLOCK',
  fuel: 'FUEL',
  trajectory: 'TRAJECTORY',
  radar: 'RADAR',
  image: 'IMAGE',
  off: 'OFF',
};

/** The desk's secondary displays: its small monitors (Dorkmo 2026-12-21:
 *  "Perhaps we could allow for monitors to be stacked"), each with a choice
 *  of its own. */
export const DISPLAYS = SMALL_MONITORS;
export type Display = SmallMonitor;

/** Each display's number, as its bar and SETTINGS name it (SCREEN 2 …). */
export const DISPLAY_NUMBER: Record<Display, number> = { monitor2: 2, monitor3: 3, monitor4: 4, monitor5: 5 };

/** What each shows until the player picks: the second monitor the map, as it
 *  always did; the ones added with stacking the flight systems. */
export const DISPLAY_DEFAULT: Record<Display, Screen2Mode> = { monitor2: 'maps', monitor3: 'fuel', monitor4: 'trajectory', monitor5: 'radar' };

/** The second monitor keeps the keys it always had. */
const storeKey = (d: Display) => `ssf-desk-screen${DISPLAY_NUMBER[d]}`;
/** The photo IMAGE shows there: a shot's id on this browser's film roll. */
const imageKey = (d: Display) => `${storeKey(d)}-image`;

function isMode(v: unknown): v is Screen2Mode {
  return typeof v === 'string' && (SCREEN2_MODES as readonly string[]).includes(v);
}

function stored(key: string): unknown {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept for this visit only.
  }
}

const modes = new Map<Display, Screen2Mode>();
const images = new Map<Display, string | null>();

/** The player's choice for one display (its default until they pick). */
export function displayMode(d: Display): Screen2Mode {
  const known = modes.get(d);
  if (known) return known;
  const v = stored(storeKey(d));
  const m = isMode(v) ? v : DISPLAY_DEFAULT[d];
  modes.set(d, m);
  return m;
}

const modeListeners = new Set<(d: Display) => void>();

/** Called when a display's choice changes (SHOW on its chin, or SETTINGS),
 *  with which display. */
export function subscribeDisplays(listener: (d: Display) => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

function changed(d: Display): void {
  for (const listener of [...modeListeners]) {
    try {
      listener(d);
    } catch (err) {
      console.warn('[screen2] listener failed', err);
    }
  }
}

/** Pick what one display shows (SETTINGS ▸ DISPLAYS), kept in the browser. */
export function setDisplayMode(d: Display, m: Screen2Mode): void {
  if (!(DISPLAYS as readonly string[]).includes(d) || !isMode(m)) return;
  modes.set(d, m);
  store(storeKey(d), m);
  changed(d);
}

/** SHOW: the next thing for one display to show. Returns it. */
export function nextDisplayMode(d: Display): Screen2Mode {
  const i = SCREEN2_MODES.indexOf(displayMode(d));
  setDisplayMode(d, SCREEN2_MODES[(i + 1) % SCREEN2_MODES.length]!);
  return displayMode(d);
}

/** The photo IMAGE shows on one display (its film-roll id), or null: none
 *  picked yet. */
export function displayImageId(d: Display): string | null {
  if (images.has(d)) return images.get(d)!;
  const v = stored(imageKey(d));
  const id = typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null;
  images.set(d, id);
  return id;
}

/** Show a photo on one display (SETTINGS ▸ DISPLAYS): picks IMAGE there too. */
export function setDisplayImage(d: Display, id: string): void {
  if (!(DISPLAYS as readonly string[]).includes(d) || typeof id !== 'string' || !id || id.length > 200) return;
  images.set(d, id);
  store(imageKey(d), id);
  setDisplayMode(d, 'image');
}

// The second monitor by its old names.
export const screen2Mode = (): Screen2Mode => displayMode('monitor2');
export const setScreen2Mode = (m: Screen2Mode): void => setDisplayMode('monitor2', m);
export const nextScreen2Mode = (): Screen2Mode => nextDisplayMode('monitor2');
export const screen2ImageId = (): string | null => displayImageId('monitor2');
export const setScreen2Image = (id: string): void => setDisplayImage('monitor2', id);
/** Called when any display's choice changes. */
export const subscribeScreen2Mode = (listener: () => void): (() => void) => subscribeDisplays(() => listener());

/** Tests: forget the choices and the listeners. */
export function resetScreen2ForTest(): void {
  modes.clear();
  images.clear();
  modeListeners.clear();
}

/** How a display's picture is painted: inside `rect`, for `display`. */
export type Screen2Painter = (ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }, display: Display) => void;

const painters = new Map<Screen2Mode, Screen2Painter>();

/** The module that owns a picture gives it (crtDeskUI.ts: MAPS, CHAT ROOMS,
 *  CALL, the flight systems, a photo). */
export function registerScreen2Painter(m: Screen2Mode, painter: Screen2Painter): void {
  painters.set(m, painter);
}

const BAR_H = 11;
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const two = (n: number) => String(n).padStart(2, '0');

/** The clock: the time big, the seconds and the date under it. */
function paintClock(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }, now: Date): void {
  const hm = `${two(now.getHours())}:${two(now.getMinutes())}`;
  const scale = Math.max(1, Math.min(6, Math.floor((rect.w - 16) / pixelTextWidth(hm))));
  const tw = pixelTextWidth(hm) * scale;
  const cx = rect.x + Math.floor(rect.w / 2);
  const ty = rect.y + Math.floor(rect.h / 2) - Math.floor((9 * scale) / 2) - 10;
  const label = 'STATION TIME';
  drawPixelText(ctx, label, cx - Math.floor(pixelTextWidth(label) / 2), ty - 14, AMBER.mid);
  drawPixelText(ctx, hm, cx - Math.floor(tw / 2), ty, AMBER.white, scale);
  const ss = `:${two(now.getSeconds())}`;
  drawPixelText(ctx, ss, cx - Math.floor(pixelTextWidth(ss, 2) / 2), ty + 9 * scale + 4, AMBER.hot, 2);
  const date = `${DAYS[now.getDay()]} ${two(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  drawPixelText(ctx, date, cx - Math.floor(pixelTextWidth(date) / 2), ty + 9 * scale + 26, AMBER.hot);
  // A seconds bar along the foot, a pixel a second.
  const bw = Math.min(rect.w - 16, 120);
  const bx = cx - Math.floor(bw / 2);
  const by = rect.y + rect.h - 8;
  ctx.fillStyle = AMBER.deep;
  ctx.fillRect(bx, by, bw, 3);
  ctx.fillStyle = AMBER.mid;
  ctx.fillRect(bx, by, Math.round((bw * now.getSeconds()) / 59), 3);
}

/**
 * Paint the second monitor showing `m` (whole canvas). OFF leaves the glass
 * dark; a picture whose app has not registered says NO SIGNAL.
 */
export function paintScreen2(ctx: CrtScreenSurface, m: Screen2Mode, now = new Date(), display: Display = 'monitor2'): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(0, 0, CRT_SCREEN_W, CRT_SCREEN_H);
  if (m === 'off') return;
  ctx.fillStyle = AMBER.hot;
  ctx.fillRect(0, 0, CRT_SCREEN_W, BAR_H);
  drawPixelText(ctx, `SCREEN ${DISPLAY_NUMBER[display]} · ${SCREEN2_LABEL[m]}`, 3, 0, AMBER.black);
  const hm = `${two(now.getHours())}:${two(now.getMinutes())}`;
  drawPixelText(ctx, hm, CRT_SCREEN_W - 3 - pixelTextWidth(hm), 0, AMBER.black);
  const rect = { x: 2, y: BAR_H + 2, w: CRT_SCREEN_W - 4, h: CRT_SCREEN_H - BAR_H - 4 };
  if (m === 'clock') {
    paintClock(ctx, rect, now);
    return;
  }
  const painter = painters.get(m);
  if (painter) {
    painter(ctx, rect, display);
    return;
  }
  const say = 'NO SIGNAL';
  drawPixelText(ctx, say, rect.x + Math.floor((rect.w - pixelTextWidth(say)) / 2), rect.y + Math.floor(rect.h / 2) - 4, AMBER.mid);
}
