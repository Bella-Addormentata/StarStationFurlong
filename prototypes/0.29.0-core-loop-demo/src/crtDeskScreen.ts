/**
 * 🖥 What the retro computer desk's CRT shows in the room (Dorkmo
 * 2026-12-19): a little amber desktop painted in big pixels with the desk's
 * own font, on a 256 × 192 canvas the tube blows up. Pure painting: the 3D
 * piece (crtDeskBuild.ts) owns the canvas and says when to paint.
 *
 * Two pictures:
 *  - idle: the planet wallpaper under the menu bar, the dock's state, the
 *    computer's programs and a blinking prompt to step up;
 *  - in use (this game's player at the desk): the app rail and the app that
 *    is up, as on the big screen, small.
 * Nobody else's use shows: what is on a desk's screen is the game of whoever
 * sits at it.
 */

import {
  PIXEL_ADVANCE,
  PIXEL_ICONS,
  PIXEL_PHONE_ART,
  drawPixelIcon,
  drawPixelText,
  fitPixelText,
  pixelTextWidth,
  type PixelIconId,
} from './pixelFont';

export const CRT_SCREEN_W = 256;
export const CRT_SCREEN_H = 192;

/** The amber phosphor, darkest to brightest. */
export const AMBER = {
  black: '#120801',
  deep: '#2a1404',
  dim: '#6b3709',
  mid: '#b8661a',
  hot: '#f29a2e',
  white: '#ffd58c',
} as const;

/** One app as the rail shows it. */
export interface CrtRailApp {
  id: string;
  icon: PixelIconId;
  title: string;
  /** Its short name, as under its icon on the rail. */
  label?: string;
  /** false: an app opened from elsewhere (SETTINGS, from the bar's gear),
   *  named on its window but not listed on the rail. */
  rail?: false;
}

export interface CrtScreenState {
  /** The rail, in order. */
  apps: readonly CrtRailApp[];
  /** The app up on this game's screen, or null: nobody here at the desk. */
  app: string | null;
  /** A phone sits in the dock. */
  docked: boolean;
  /** "14:32". */
  clock: string;
  /** The prompt's cursor is lit (it blinks). */
  blink: boolean;
  /** How the app up paints the window's inside, if it paints one itself
   *  (MAPS draws its map). */
  paintApp?: CrtAppPainter | null;
}

/** An app's own picture, painted into `rect` of the tube's canvas. */
export type CrtAppPainter = (ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }) => void;

/** The surface painted on: a canvas 2D context, as far as it is used here. */
export interface CrtScreenSurface {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage?(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
}

const BAR_H = 11;

function menuBar(ctx: CrtScreenSurface, clock: string): void {
  ctx.fillStyle = AMBER.hot;
  ctx.fillRect(0, 0, CRT_SCREEN_W, BAR_H);
  drawPixelText(ctx, '■ FURLONG-DOS', 3, 0, AMBER.black);
  drawPixelText(ctx, clock, CRT_SCREEN_W - 3 - pixelTextWidth(clock), 0, AMBER.black);
}

/** A window frame with its title bar and the _ □ × boxes, as on the big screen. */
function windowFrame(ctx: CrtScreenSurface, x: number, y: number, w: number, h: number, title: string): void {
  ctx.fillStyle = AMBER.mid;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
  ctx.fillStyle = AMBER.mid;
  ctx.fillRect(x + 1, y + 1, w - 2, 10);
  drawPixelText(ctx, fitPixelText(title, Math.floor((w - 30) / PIXEL_ADVANCE)), x + 3, y + 1, AMBER.black);
  for (let i = 0; i < 3; i++) {
    const bx = x + w - 9 - i * 8;
    ctx.fillStyle = AMBER.black;
    ctx.fillRect(bx, y + 3, 6, 6);
    ctx.fillStyle = AMBER.mid;
    ctx.fillRect(bx + 1, y + 4, 4, 4);
  }
}

/** The idle screen's line of programs, in at most `cols` letters: as many
 *  names as fit, and how many more there are. */
export function idleAppsLine(names: readonly string[], cols: number): string {
  if (names.length === 0) return 'NO PROGRAMS ON IT';
  for (let n = names.length; n > 0; n--) {
    const more = names.length - n;
    const line = `APPS: ${names.slice(0, n).join(' · ')}${more > 0 ? ` +${more}` : ''}`;
    if ([...line].length <= cols) return line;
  }
  return `APPS: ${names.length}`;
}

/** Paint the screen for `state`. `wallpaper` is the planet, once loaded. */
export function paintCrtScreen(
  ctx: CrtScreenSurface,
  state: CrtScreenState,
  wallpaper: CanvasImageSource | null,
): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(0, 0, CRT_SCREEN_W, CRT_SCREEN_H);
  menuBar(ctx, state.clock);

  if (state.app === null) {
    // Idle: the planet, the dock and the prompt.
    if (wallpaper && ctx.drawImage) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(wallpaper, 32, 18, 192, 108);
      ctx.globalAlpha = 1;
    }
    const y = 132;
    windowFrame(ctx, 24, y, 208, 54, 'DESK TERMINAL');
    drawPixelText(ctx, state.docked ? 'PHONE DOCK: PHONE IN' : 'PHONE DOCK: EMPTY', 30, y + 14, AMBER.hot);
    const names = state.apps.filter((a) => a.rail !== false).map((a) => a.label ?? a.title);
    drawPixelText(ctx, idleAppsLine(names, Math.floor((24 + 208 - 4 - 30) / PIXEL_ADVANCE)), 30, y + 25, AMBER.mid);
    const prompt = '▸ STEP UP TO LOG IN';
    const end = drawPixelText(ctx, prompt, 30, y + 38, AMBER.white);
    if (state.blink) {
      ctx.fillStyle = AMBER.white;
      ctx.fillRect(end + 1, y + 40, 5, 7);
    }
    return;
  }

  // In use: the rail and the app.
  const railX = 3;
  const rail = state.apps.filter((a) => a.rail !== false);
  // Closer together where there are many, so that the last one is still on the glass.
  const step = Math.min(24, Math.floor((CRT_SCREEN_H - 34) / Math.max(1, rail.length - 1)));
  rail.forEach((a, i) => {
    const y = 16 + i * step;
    const on = a.id === state.app;
    if (on) {
      ctx.fillStyle = AMBER.hot;
      ctx.fillRect(railX - 1, y - 1, 18, 18);
    }
    drawPixelIcon(ctx, PIXEL_ICONS[a.icon], railX, y, on ? AMBER.black : AMBER.mid);
  });
  const app = state.apps.find((a) => a.id === state.app);
  const wx = 24;
  const wy = 15;
  const ww = CRT_SCREEN_W - wx - 3;
  const wh = CRT_SCREEN_H - wy - 14;
  windowFrame(ctx, wx, wy, ww, wh, app?.title ?? 'DESK TERMINAL');
  const cx = wx + 6;
  const cy = wy + 16;
  if (state.app === 'phone') {
    drawPixelIcon(ctx, PIXEL_PHONE_ART, cx, cy + 4, state.docked ? AMBER.hot : AMBER.dim, 2);
    const tx = cx + 56;
    if (state.docked) {
      drawPixelText(ctx, 'PHONE DOCKED', tx, cy + 8, AMBER.white);
      drawPixelText(ctx, 'ITS APPS ARE ON', tx, cy + 24, AMBER.hot);
      drawPixelText(ctx, 'THE BIG SCREEN', tx, cy + 34, AMBER.hot);
    } else {
      drawPixelText(ctx, 'NO PHONE IN', tx, cy + 8, AMBER.white);
      drawPixelText(ctx, 'THE DOCK', tx, cy + 18, AMBER.white);
      drawPixelText(ctx, '▸ DOCK PHONE', tx, cy + 34, AMBER.hot);
    }
  } else if (state.paintApp) {
    state.paintApp(ctx, { x: wx + 1, y: wy + 11, w: ww - 2, h: wh - 12 });
  } else {
    drawPixelText(ctx, 'NOT INSTALLED YET', cx, cy + 8, AMBER.white);
    drawPixelText(ctx, 'COMING IN A LATER', cx, cy + 24, AMBER.mid);
    drawPixelText(ctx, 'UPDATE', cx, cy + 34, AMBER.mid);
  }
  // Status line.
  const status = state.docked ? 'DOCK ■ PHONE IN' : 'DOCK □ EMPTY';
  drawPixelText(ctx, status, wx, CRT_SCREEN_H - 12, AMBER.mid);
}

export const LED_W = 96;
export const LED_H = 22;

/** The red dot-matrix readout on the monitor's chin: the dock and the time. */
export function paintCrtLed(ctx: CrtScreenSurface, docked: boolean, clock: string): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#1a0202';
  ctx.fillRect(0, 0, LED_W, LED_H);
  drawPixelText(ctx, docked ? 'PHONE DOCKED' : 'DOCK EMPTY', 3, 0, '#ff3a1c');
  drawPixelText(ctx, `SYS OK ${clock}`, 3, 11, '#c22410');
}

/** "HH:MM" on a 24-hour clock, the terminal's own. */
export function crtClock(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
