/**
 * ⌖ The docking scope: the gate's port as the pilot sees it over the nose,
 * drawn in the tube's amber pixels (the flight computer's DOCKING app,
 * helmCrtDocking.ts, on the big screen and small on the tube in the room).
 * A docking port is a ring with a cross in its middle; the scope has a cross
 * of its own, and a pilot lines the two up. The ring grows as the ship comes
 * in, sits off the cross while the nose points elsewhere, and fills the
 * scope, its four latches shut, once the ship is docked.
 *
 * Pure painting, from what the helm knows: the size stands for the way left
 * to go (no scale is claimed), and nothing here flies the ship.
 */

import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { drawPixelText, fitPixelText, PIXEL_ADVANCE, pixelTextWidth } from './pixelFont';

export interface ScopeView {
  /** The port's ring, or null: no station to line up with. */
  port: {
    /** 0 far away … 1 docked. */
    near: number;
    /** How far off the cross, −1 … 1 of the scope (right, up). */
    dx: number;
    dy: number;
    /** Docked: the latches are shut. */
    shut: boolean;
  } | null;
  /** Moves the stars (seconds); 0 holds them still. */
  drift: number;
  /** The words in the corners: top left, top right, bottom left, bottom right. */
  corners: readonly [string, string, string, string];
}

export interface ScopeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The ring's radius for a port this near, in pixels, in a scope whose half
 *  height is `half`. */
export function ringRadius(near: number, half: number): number {
  const n = Math.min(1, Math.max(0, near));
  return Math.max(2, Math.round(2 + (half * 0.8 - 2) * n));
}

/** Every pixel of a circle of radius `r` about 0,0 (midpoint circle). */
export function circlePixels(r: number): Array<[number, number]> {
  const out = new Map<string, [number, number]>();
  const put = (x: number, y: number) => out.set(`${x},${y}`, [x, y]);
  let x = r;
  let y = 0;
  let err = 1 - r;
  while (x >= y) {
    for (const [a, b] of [[x, y], [y, x]] as const) {
      put(a, b);
      put(-a, b);
      put(a, -b);
      put(-a, -b);
    }
    y += 1;
    if (err < 0) err += 2 * y + 1;
    else {
      x -= 1;
      err += 2 * (y - x) + 1;
    }
  }
  return [...out.values()];
}

const STARS = 26;

/** Star `i` of the field: where it starts (−1 … 1 each way) and how bright. */
function star(i: number): { x: number; y: number; bright: boolean } {
  const a = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  const b = Math.sin(i * 269.5 + 83.3) * 43758.5453;
  return { x: (a - Math.floor(a)) * 2 - 1, y: (b - Math.floor(b)) * 2 - 1, bright: i % 5 === 0 };
}

export function paintDockScope(ctx: CrtScreenSurface, rect: ScopeRect, view: ScopeView): void {
  const { x: ox, y: oy, w, h } = rect;
  const cx = ox + Math.floor(w / 2);
  const cy = oy + Math.floor(h / 2);
  const half = Math.floor(Math.min(w, h) / 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(ox, oy, w, h);
  /** One pixel, kept inside the scope. */
  const dot = (x: number, y: number, size = 1) => {
    if (x < ox || y < oy || x + size > ox + w || y + size > oy + h) return;
    ctx.fillRect(x, y, size, size);
  };

  // The stars, streaming out from the cross while the ship is under way.
  for (let i = 0; i < STARS; i++) {
    const s = star(i);
    const out = view.drift === 0 ? 1 : 0.15 + ((Math.hypot(s.x, s.y) + view.drift * 0.05 + i * 0.037) % 1.1);
    const len = Math.hypot(s.x, s.y) || 1;
    const px = view.drift === 0 ? s.x : (s.x / len) * out;
    const py = view.drift === 0 ? s.y : (s.y / len) * out;
    ctx.fillStyle = s.bright ? AMBER.mid : AMBER.dim;
    dot(cx + Math.round((px * w) / 2), cy + Math.round((py * h) / 2));
  }

  // The scope's own cross: dashed, open in the middle, with range ticks.
  ctx.fillStyle = AMBER.dim;
  const gap = 5;
  for (let d = gap; d < Math.max(w, h) / 2; d += 1) {
    if (d % 4 === 3) continue;
    if (d < w / 2) { dot(cx + d, cy); dot(cx - d, cy); }
    if (d < h / 2) { dot(cx, cy + d); dot(cx, cy - d); }
  }
  ctx.fillStyle = AMBER.mid;
  for (let t = 16; t < half; t += 16) {
    for (let k = -2; k <= 2; k++) {
      dot(cx + t, cy + k);
      dot(cx - t, cy + k);
      dot(cx + k, cy + t);
      dot(cx + k, cy - t);
    }
  }

  const port = view.port;
  if (port) {
    const r = ringRadius(port.near, half);
    const reach = (size: number) => Math.max(0, size / 2 - 4);
    const px = cx + Math.round(Math.max(-1, Math.min(1, port.dx)) * reach(w));
    const py = cy - Math.round(Math.max(-1, Math.min(1, port.dy)) * reach(h));
    // The port: its rim (thicker as it comes near), the lip inside it, the
    // target's own cross and the four latches.
    ctx.fillStyle = port.shut ? AMBER.white : AMBER.hot;
    const rim = r > 22 ? 3 : r > 9 ? 2 : 1;
    for (let k = 0; k < rim; k++) for (const [dx, dy] of circlePixels(r - k)) dot(px + dx, py + dy);
    if (r > 8) {
      ctx.fillStyle = AMBER.mid;
      for (const [dx, dy] of circlePixels(Math.round(r * 0.68))) dot(px + dx, py + dy);
    }
    ctx.fillStyle = AMBER.white;
    const arm = Math.max(1, Math.round(r * 0.22));
    for (let d = -arm; d <= arm; d++) {
      dot(px + d, py);
      dot(px, py + d);
    }
    if (r > 6) {
      const size = Math.max(2, Math.round(r * 0.16));
      // Open, the latches stand off the rim; shut, they bite into it.
      const at = Math.round((port.shut ? r - size / 2 : r + size * 0.9) * Math.SQRT1_2);
      ctx.fillStyle = port.shut ? AMBER.white : AMBER.mid;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const lx = px + sx * at - Math.floor(size / 2);
        const ly = py + sy * at - Math.floor(size / 2);
        for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) dot(lx + a, ly + b);
      }
    }
  }

  // The corners' words, each on its own black, so the ring never hides them.
  const cols = Math.floor((w / 2 - 6) / PIXEL_ADVANCE);
  const word = (text: string, right: boolean, bottom: boolean) => {
    const shown = fitPixelText(text, cols);
    if (!shown) return;
    const tw = pixelTextWidth(shown);
    const tx = right ? ox + w - 3 - tw : ox + 3;
    const ty = bottom ? oy + h - 11 : oy + 2;
    ctx.fillStyle = AMBER.black;
    ctx.fillRect(tx - 1, ty, tw + 2, 10);
    drawPixelText(ctx, shown, tx, ty, AMBER.hot);
  };
  word(view.corners[0], false, false);
  word(view.corners[1], true, false);
  word(view.corners[2], false, true);
  word(view.corners[3], true, true);
}
