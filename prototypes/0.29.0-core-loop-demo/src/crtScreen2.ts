/**
 * 🖥🖥 What the computer desk's second monitor shows (Dorkmo 2026-12-19:
 * "perhaps we could add a second monitor to the desk if we want to have
 * something else on display on a secondary screen").
 *
 * The second monitor is a display, not a second terminal: it shows one thing
 * of the player's choosing while the big screen runs any app, the map while
 * a game is up, say. SHOW on its chin steps through what it can show, and
 * the desk computer's SETTINGS ▸ DISPLAYS picks it too, a photo included; the choice is this player's, kept in the browser, as everything a desk's screen
 * shows is local to whoever looks at it.
 *
 * Pure painting on the same 256 × 192 canvas as the first tube (the 3D piece,
 * crtDeskBuild.ts, owns it; the full-screen terminal, crtDeskUI.ts, shows a
 * copy of it beside the big screen). The clock paints itself here; an app's
 * picture is registered by the module that owns the app (crtDeskUI.ts
 * registers MAPS, CHAT ROOMS and the call from VIDEO CHAT), so the 3D piece
 * needs no app code.
 */

import { AMBER, CRT_SCREEN_H, CRT_SCREEN_W, type CrtAppPainter, type CrtScreenSurface } from './crtDeskScreen';
import { drawPixelText, pixelTextWidth } from './pixelFont';

/** What the second monitor can show, in SHOW's order: an app's picture, the
 *  clock, a photo from the player's own SpacePhone (crtScreen2Image.ts), or
 *  nothing. */
export const SCREEN2_MODES = ['maps', 'chat', 'call', 'clock', 'image', 'off'] as const;
export type Screen2Mode = (typeof SCREEN2_MODES)[number];

export const SCREEN2_LABEL: Record<Screen2Mode, string> = { maps: 'MAP', chat: 'CHAT', call: 'CALL', clock: 'CLOCK', image: 'IMAGE', off: 'OFF' };

const STORE_KEY = 'ssf-desk-screen2';
/** The photo IMAGE shows: a shot's id on this browser's film roll. */
const IMAGE_KEY = 'ssf-desk-screen2-image';

function isMode(v: unknown): v is Screen2Mode {
  return typeof v === 'string' && (SCREEN2_MODES as readonly string[]).includes(v);
}

let mode: Screen2Mode | null = null;

/** The player's choice (the map until they pick another). */
export function screen2Mode(): Screen2Mode {
  if (mode) return mode;
  let stored: unknown = null;
  try {
    stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
  } catch {
    stored = null;
  }
  mode = isMode(stored) ? stored : 'maps';
  return mode;
}

const modeListeners = new Set<() => void>();

/** Called when the choice changes (SHOW on the chin, or SETTINGS). */
export function subscribeScreen2Mode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

let imageId: string | null | undefined;

/** The photo IMAGE shows (its film-roll id), or null: none picked yet. */
export function screen2ImageId(): string | null {
  if (imageId !== undefined) return imageId;
  let stored: unknown = null;
  try {
    stored = typeof localStorage !== 'undefined' ? localStorage.getItem(IMAGE_KEY) : null;
  } catch {
    stored = null;
  }
  imageId = typeof stored === 'string' && stored.length > 0 && stored.length <= 200 ? stored : null;
  return imageId;
}

/** Show a photo (SETTINGS ▸ DISPLAYS): picks IMAGE too. */
export function setScreen2Image(id: string): void {
  if (typeof id !== 'string' || !id || id.length > 200) return;
  imageId = id;
  try {
    localStorage.setItem(IMAGE_KEY, id);
  } catch {
    // Kept for this visit only.
  }
  setScreen2Mode('image');
}

/** Pick what to show (SETTINGS ▸ DISPLAYS), kept in the browser. */
export function setScreen2Mode(m: Screen2Mode): void {
  if (!isMode(m)) return;
  mode = m;
  try {
    localStorage.setItem(STORE_KEY, mode);
  } catch {
    // Kept for this visit only.
  }
  for (const listener of [...modeListeners]) {
    try {
      listener();
    } catch (err) {
      console.warn('[screen2] listener failed', err);
    }
  }
}

/** SHOW: the next thing to show. Returns it. */
export function nextScreen2Mode(): Screen2Mode {
  const i = SCREEN2_MODES.indexOf(screen2Mode());
  setScreen2Mode(SCREEN2_MODES[(i + 1) % SCREEN2_MODES.length]!);
  return screen2Mode();
}

/** Tests: forget the choice and the listeners. */
export function resetScreen2ForTest(): void {
  mode = null;
  imageId = undefined;
  modeListeners.clear();
}

const painters = new Map<Screen2Mode, CrtAppPainter>();

/** The module that owns an app gives its picture (crtDeskUI.ts: MAPS, CHAT ROOMS, CALL). */
export function registerScreen2Painter(m: Screen2Mode, painter: CrtAppPainter): void {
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
export function paintScreen2(ctx: CrtScreenSurface, m: Screen2Mode, now = new Date()): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(0, 0, CRT_SCREEN_W, CRT_SCREEN_H);
  if (m === 'off') return;
  ctx.fillStyle = AMBER.hot;
  ctx.fillRect(0, 0, CRT_SCREEN_W, BAR_H);
  drawPixelText(ctx, `SCREEN 2 · ${SCREEN2_LABEL[m]}`, 3, 0, AMBER.black);
  const hm = `${two(now.getHours())}:${two(now.getMinutes())}`;
  drawPixelText(ctx, hm, CRT_SCREEN_W - 3 - pixelTextWidth(hm), 0, AMBER.black);
  const rect = { x: 2, y: BAR_H + 2, w: CRT_SCREEN_W - 4, h: CRT_SCREEN_H - BAR_H - 4 };
  if (m === 'clock') {
    paintClock(ctx, rect, now);
    return;
  }
  const painter = painters.get(m);
  if (painter) {
    painter(ctx, rect);
    return;
  }
  const say = 'NO SIGNAL';
  drawPixelText(ctx, say, rect.x + Math.floor((rect.w - pixelTextWidth(say)) / 2), rect.y + Math.floor(rect.h / 2) - 4, AMBER.mid);
}
