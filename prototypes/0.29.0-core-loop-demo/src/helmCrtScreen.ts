/**
 * 🖥 What a flight computer's CRT shows in the room (Dorkmo 2026-12-20: "one
 * of the CRT computers with furlong-dos on to the flight deck desk"). Pure
 * painting on the desk's 256 × 192 amber screen (crtDeskScreen.ts), in the
 * desk's pixel font: the 3D piece (helmCrtBuild.ts) owns the canvas.
 *
 *  - idle: the planet wallpaper, a FLIGHT COMPUTER window that says whether
 *    a PIN locks it, and a blinking prompt;
 *  - in use (this game's player at the helm): the app rail and the app up,
 *    as on the big screen (crtDeskScreen.paintCrtScreen), its window painted
 *    with the lines the terminal hands it (paintLinesApp).
 */

import { drawPixelIcon, drawPixelText, fitPixelText, PIXEL_ADVANCE, PIXEL_ICONS, pixelTextWidth, type PixelIconId } from './pixelFont';
import {
  AMBER,
  CRT_SCREEN_H,
  CRT_SCREEN_W,
  LED_H,
  LED_W,
  paintCrtScreen,
  type CrtAppPainter,
  type CrtRailApp,
  type CrtScreenSurface,
} from './crtDeskScreen';

/**
 * The flight computer's apps, in rail order. FLIGHT is the helm itself (the
 * panels that popped up over the room before); FLIGHT CONTROLS the cockpit
 * (helmCrtControls.ts); DOCKING the docking scope and the stations' gates
 * (helmCrtDocking.ts); PHONE LINK and MAPS are the desk's. Off the rail:
 * SETTINGS, from the gear on the bar (the computer's own options, as at the
 * desk), and the LOGIN a PIN puts up.
 */
export const HELM_CRT_APPS: readonly (CrtRailApp & { label: string; blurb: string })[] = [
  { id: 'flight', icon: 'flight', title: 'FLIGHT', label: 'FLIGHT', blurb: 'The helm: the ship, fuel and docking, flight plans, the route and station keeping.' },
  { id: 'controls', icon: 'stick', title: 'FLIGHT CONTROLS', label: 'STICK', blurb: 'The cockpit: what the craft is doing, and its main controls.' },
  { id: 'docking', icon: 'docking', title: 'DOCKING', label: 'DOCKING', blurb: 'Docking, live: dock, undock and ask for a gate, or run your own station\u2019s gates.' },
  { id: 'phone', icon: 'phone', title: 'PHONE LINK', label: 'PHONE', blurb: 'Your SpacePhone on the big screen: LOAD INTO HELM from its PLANS.' },
  { id: 'maps', icon: 'maps', title: 'MAPS', label: 'MAPS', blurb: 'The solar system and the known galaxy.' },
  { id: 'settings', icon: 'settings', title: 'SETTINGS', label: 'SETTINGS', blurb: 'This flight computer\u2019s options.', rail: false },
  { id: 'login', icon: 'lock', title: 'LOGIN', label: 'LOGIN', blurb: 'The PIN, to fly this ship.', rail: false },
];

/**
 * ⚙ SETTINGS' options (Dorkmo 2026-12-20: "yes lets put all computer's own
 * settings under the settings menu"), shown as icons as at the desk: LOCK
 * first (the PIN), then REMOVE (take the CRT off the helm).
 */
export const HELM_SETTINGS_OPTIONS: readonly { id: 'lock' | 'remove'; icon: PixelIconId; label: string; blurb: string }[] = [
  { id: 'lock', icon: 'lock', label: 'LOCK', blurb: 'The PIN that lends this ship to whoever knows it.' },
  { id: 'remove', icon: 'power', label: 'REMOVE', blurb: 'Take this computer off the helm: its panels pop up over the room again.' },
];

export interface HelmCrtIdle {
  clock: string;
  blink: boolean;
  /** A PIN locks the computer. */
  locked: boolean;
}

const BAR_H = 11;

function menuBar(ctx: CrtScreenSurface, clock: string): void {
  ctx.fillStyle = AMBER.hot;
  ctx.fillRect(0, 0, CRT_SCREEN_W, BAR_H);
  drawPixelText(ctx, '■ FURLONG-DOS', 3, 0, AMBER.black);
  drawPixelText(ctx, clock, CRT_SCREEN_W - 3 - pixelTextWidth(clock), 0, AMBER.black);
}

function frame(ctx: CrtScreenSurface, x: number, y: number, w: number, h: number, title: string): void {
  ctx.fillStyle = AMBER.mid;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
  ctx.fillRect(x + 1, y + 1, w - 2, 10);
  drawPixelText(ctx, fitPixelText(title, Math.floor((w - 8) / PIXEL_ADVANCE)), x + 3, y + 1, AMBER.black);
}

/** The screen while nobody here stands at the helm. */
export function paintHelmCrtIdle(ctx: CrtScreenSurface, s: HelmCrtIdle, wallpaper: CanvasImageSource | null): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(0, 0, CRT_SCREEN_W, CRT_SCREEN_H);
  menuBar(ctx, s.clock);
  if (wallpaper && ctx.drawImage) {
    ctx.globalAlpha = 0.85;
    ctx.drawImage(wallpaper, 32, 18, 192, 108);
    ctx.globalAlpha = 1;
  }
  drawPixelIcon(ctx, PIXEL_ICONS.flight, 12, 20, AMBER.white, 2);
  const y = 132;
  frame(ctx, 24, y, 208, 54, 'FLIGHT COMPUTER');
  drawPixelText(ctx, s.locked ? 'LOCKED: PIN NEEDED' : 'OPEN: NO PIN SET', 30, y + 14, s.locked ? AMBER.white : AMBER.hot);
  drawPixelText(ctx, 'FLIGHT · STICK · DOCKING · PHONE', 30, y + 25, AMBER.mid);
  const end = drawPixelText(ctx, s.locked ? '▸ STEP UP AND LOG IN' : '▸ STEP UP TO FLY', 30, y + 38, AMBER.white);
  if (s.blink) {
    ctx.fillStyle = AMBER.white;
    ctx.fillRect(end + 1, y + 40, 5, 7);
  }
}

/** An app's window on the tube, painted as a few lines of text (the
 *  terminal hands them over: the craft's figures, the PIN's state). */
export function paintLinesApp(lines: readonly string[]): CrtAppPainter {
  return (ctx, rect) => {
    const max = Math.floor((rect.w - 8) / PIXEL_ADVANCE);
    const rows = Math.floor((rect.h - 6) / 11);
    lines.slice(0, rows).forEach((line, i) => {
      drawPixelText(ctx, fitPixelText(line, max), rect.x + 5, rect.y + 4 + i * 11, i === 0 ? AMBER.white : AMBER.hot);
    });
  };
}

/** The screen while this game's player is at the helm. */
export function paintHelmCrtInUse(
  ctx: CrtScreenSurface,
  s: { app: string; docked: boolean; clock: string; blink: boolean; paintApp: CrtAppPainter | null },
): void {
  paintCrtScreen(ctx, { apps: HELM_CRT_APPS, app: s.app, docked: s.docked, clock: s.clock, blink: s.blink, paintApp: s.paintApp }, null);
}

/** The red readout on the chin: the lock and the time. */
export function paintHelmLed(ctx: CrtScreenSurface, locked: boolean, clock: string): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#1a0202';
  ctx.fillRect(0, 0, LED_W, LED_H);
  drawPixelText(ctx, locked ? 'PIN LOCKED' : 'PIN OFF', 3, 0, '#ff3a1c');
  drawPixelText(ctx, `FLT OK ${clock}`, 3, 11, '#c22410');
}
