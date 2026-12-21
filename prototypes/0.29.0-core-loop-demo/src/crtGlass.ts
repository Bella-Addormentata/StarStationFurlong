/**
 * 🖥🪟 The desk's terminal on the monitor's own glass, in the room (Dorkmo
 * 2026-12-21: "Lets try to make the screens so that we dont need to use the
 * full screen overlay, and the monitors are readable and usable while simply
 * looking at them in the 3d game, sort of liek craps and routllete"; picked:
 * the terminal fitted onto the 3D glass).
 *
 * The terminal stays the page it always was (every app, the keys, the docked
 * phone), laid out at a fixed size and drawn through a CSS `matrix3d` that
 * carries its four corners onto the four corners of the big monitor's
 * picture as the camera sees them, frame by frame (crtDeskUI.ts). The
 * browser hit-tests through the same transform, so a click on the glass is a
 * click on the terminal. The room shows round it: the small monitors with
 * their own pictures, the desk, the keyboard.
 *
 * FULL SCREEN puts the terminal back over the whole window, as before; the
 * choice is this browser's.
 */

/** A point on the page, CSS px from the viewport's top left. */
export interface PagePoint {
  x: number;
  y: number;
}

/**
 * The CSS transform that carries an element `w` × `h` (its transform origin
 * at its top left) onto the quad `q`: its top left, top right, bottom right
 * and bottom left corners, in that order. Null when the quad is no picture
 * of a rectangle seen from in front (folded, flat, from behind, or not
 * finite).
 */
export function quadMatrix3d(w: number, h: number, q: readonly PagePoint[]): string | null {
  if (!(w > 0) || !(h > 0) || q.length !== 4 || !q.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  if (!quadConvex(q)) return null;
  const [p0, p1, p2, p3] = q as [PagePoint, PagePoint, PagePoint, PagePoint];
  // Its corners go round clockwise on the page, as the element's own do;
  // the other way round is the glass seen from behind.
  if ((p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x) <= 0) return null;
  // The unit square onto the quad (Heckbert): x = (a u + b v + c) / (g u + h v + 1).
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-9) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const k = (dx1 * dy3 - dx3 * dy1) / den;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;
  // The element's own pixels onto the unit square, then the above, as CSS's
  // column-major matrix3d.
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, p0.x, p0.y, 0, 1];
  if (!m.every(Number.isFinite)) return null;
  return `matrix3d(${m.map((v) => +v.toPrecision(10)).join(',')})`;
}

/** Where `quadMatrix3d`'s transform puts the element's point (x, y). */
export function applyQuad(w: number, h: number, q: readonly PagePoint[], x: number, y: number): PagePoint | null {
  const t = quadMatrix3d(w, h, q);
  if (!t) return null;
  const m = t.slice('matrix3d('.length, -1).split(',').map(Number);
  const X = m[0]! * x + m[4]! * y + m[12]!;
  const Y = m[1]! * x + m[5]! * y + m[13]!;
  const W = m[3]! * x + m[7]! * y + m[15]!;
  return W > 0 ? { x: X / W, y: Y / W } : null;
}

/** The other way: the element's own point (CSS px from its top left) that a
 *  `matrix3d` transform (as quadMatrix3d gives) shows at page point (x, y).
 *  An app that works out where in its own box the pointer is (MAPS' picking
 *  and dragging) needs this: the box's bounding rectangle on the page is no
 *  longer the box once the glass is seen at a slant. Null when the point is
 *  past the glass's horizon. */
export function unapplyMatrix3d(transform: string, x: number, y: number): PagePoint | null {
  const inner = /^matrix3d\((.*)\)$/.exec(transform.trim());
  if (!inner) return null;
  const m = inner[1]!.split(',').map(Number);
  if (m.length !== 16 || !m.every(Number.isFinite)) return null;
  // On the element's plane (z = 0) the transform is the homography
  // [m0 m4 m12; m1 m5 m13; m3 m7 m15]: undo it by its adjugate.
  const [a, b, c] = [m[0]!, m[4]!, m[12]!];
  const [d, e, f] = [m[1]!, m[5]!, m[13]!];
  const [g, h, i] = [m[3]!, m[7]!, m[15]!];
  const A = e * i - f * h;
  const B = c * h - b * i;
  const C = b * f - c * e;
  const D = f * g - d * i;
  const E = a * i - c * g;
  const F = c * d - a * f;
  const G = d * h - e * g;
  const H = b * g - a * h;
  const I = a * e - b * d;
  const u = A * x + B * y + C;
  const v = D * x + E * y + F;
  const w = G * x + H * y + I;
  if (!(Math.abs(w) > 1e-12)) return null;
  const out = { x: u / w, y: v / w };
  // Past the horizon the same page point would come from behind the eye.
  if (!(g * out.x + h * out.y + i > 0)) return null;
  return Number.isFinite(out.x) && Number.isFinite(out.y) ? out : null;
}

/** Is the quad a convex one, its corners going round one way? (A picture
 *  of a rectangle in front of the camera always is.) */
export function quadConvex(q: readonly PagePoint[]): boolean {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** The terminal's own width on the glass: about a third again as wide as the
 *  glass looks, so its text reads at three quarters of the full-screen size,
 *  within sizes its apps are laid out for. The height follows the glass. */
export function glassLayoutWidth(projectedWidth: number): number {
  if (!Number.isFinite(projectedWidth) || projectedWidth <= 0) return GLASS_MIN_W;
  return Math.max(GLASS_MIN_W, Math.min(GLASS_MAX_W, Math.round(projectedWidth / 0.75)));
}
export const GLASS_MIN_W = 500;
export const GLASS_MAX_W = 1100;

// ── The player's choice ──────────────────────────────────────────────────────

/** In the room on the monitor's glass, or over the whole window. */
export type DeskView = 'room' | 'screen';

const VIEW_KEY = 'ssf-desk-view';

/** How this browser shows the desk's terminal: on the glass unless told. */
export function deskView(): DeskView {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_KEY) === 'screen' ? 'screen' : 'room';
  } catch {
    return 'room';
  }
}

export function setDeskView(v: DeskView): void {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // For this visit only.
  }
}
