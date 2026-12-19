/**
 * 🖱 The desk's mouse pointer (Dorkmo 2026-12-19: "When docked and zoomed
 * into the screen, the users' mouse should become the mouse pointer on the
 * screen for use on the crt").
 *
 * At the computer desk the player's own mouse pointer becomes a pixel one
 * while it is over the amber screen: the terminal's glass and the phone in
 * its dock. Off the glass (the cream case, its knobs and buttons) it is the
 * ordinary pointer again, as a real mouse leaves a real screen.
 *
 * It is the real pointer, drawn by the system, so it never lags: the art is
 * painted onto canvases once (two pixels a cell, four for sharp screens) and
 * given to CSS `cursor`. Three shapes, as the page itself asks for them: an
 * arrow, a pointing hand where the page's own pointer would be a hand
 * (buttons, phone tiles, links), and a text bar over a text field.
 *
 * Off the glass (Dorkmo, 09:03 UTC: "render the pointer at the edge of the
 * screen closest to where the pointer [is], a bit like when a pointer stops
 * at the edge of a desktop screen") the screen keeps its own arrow, parked
 * at the nearest point just inside its rounded edge. It stays whole there
 * (a desktop would cut it off at the right and bottom edges, leaving a
 * speck of a tip nobody can find on a dark screen). That one is drawn on the screen,
 * under its scanlines; the mouse itself is the ordinary pointer again, so
 * the knobs, the dock and POWER are still there to point at.
 */

/** A pointer's art: 'o' outline, '#' fill, '.' clear; hotspot in cells. */
export interface CrtCursorArt {
  rows: readonly string[];
  hotspot: { x: number; y: number };
}

export const CRT_CURSORS = {
  arrow: {
    rows: [
      'o...........',
      'oo..........',
      'o#o.........',
      'o##o........',
      'o###o.......',
      'o####o......',
      'o#####o.....',
      'o######o....',
      'o#######o...',
      'o########o..',
      'o#####ooooo.',
      'o##o##o.....',
      'o#o.o##o....',
      'oo..o##o....',
      'o....o##o...',
      '.....o##o...',
      '......oo....',
    ],
    hotspot: { x: 0, y: 0 },
  },
  hand: {
    rows: [
      '......oo........',
      '.....o##o.......',
      '.....o##o.......',
      '.....o##o.......',
      '.....o##ooo.....',
      '.....o##o##oo...',
      '.....o##o##o#oo.',
      '..oo.o##o##o#o#o',
      '.o##oo#########o',
      '.o###o#########o',
      '..o############o',
      '...o###########o',
      '...o##########o.',
      '....o#########o.',
      '....o########o..',
      '.....o#######o..',
      '.....ooooooooo..',
    ],
    hotspot: { x: 6, y: 0 },
  },
  text: {
    rows: [
      'ooooooo',
      'o#####o',
      'ooo#ooo',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      '..o#o..',
      'ooo#ooo',
      'o#####o',
      'ooooooo',
    ],
    hotspot: { x: 3, y: 8 },
  },
} as const satisfies Record<string, CrtCursorArt>;

export type CrtCursorKind = keyof typeof CRT_CURSORS;

/** CSS pixels per art cell: the terminal's pixel font is drawn two to a pixel. */
export const CRT_CURSOR_SCALE = 2;

/** The amber the pointer is drawn in, and its outline and halo. */
const FILL = '#f29a2e';
const LINE = '#120801';
const HALO = 'rgba(242,154,46,0.3)';

/** What a canvas needs to paint a pointer. */
export interface CursorSurface {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
}

/** The painted size of `art` at `scale` device pixels a cell: one clear cell
 *  of halo all round. */
export function crtCursorSize(art: CrtCursorArt, scale: number): { w: number; h: number } {
  const cols = Math.max(...art.rows.map((r) => r.length));
  return { w: (cols + 2) * scale, h: (art.rows.length + 2) * scale };
}

/**
 * Paint `art` with its first cell at (scale, scale): a faint amber halo on
 * the clear cells around the outline (the screen's glow), then the outline,
 * then the fill.
 */
export function paintCrtCursor(ctx: CursorSurface, art: CrtCursorArt, scale: number): void {
  const at = (r: number, c: number) => art.rows[r]?.[c] ?? '.';
  const rows = art.rows.length;
  const cols = Math.max(...art.rows.map((r) => r.length));
  ctx.fillStyle = HALO;
  for (let r = -1; r <= rows; r++) {
    for (let c = -1; c <= cols; c++) {
      if (at(r, c) !== '.') continue;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (at(r + dr, c + dc) === 'o') { near = true; break; }
        }
      }
      if (near) ctx.fillRect((c + 1) * scale, (r + 1) * scale, scale, scale);
    }
  }
  for (const [tone, color] of [['o', LINE], ['#', FILL]] as const) {
    ctx.fillStyle = color;
    for (let r = 0; r < rows; r++) {
      const row = art.rows[r]!;
      for (let c = 0; c < row.length; c++) {
        if (row[c] === tone) ctx.fillRect((c + 1) * scale, (r + 1) * scale, scale, scale);
      }
    }
  }
}

/**
 * Which pointer to draw over an element, from the pointer the page itself
 * gives it: a hand where that is a hand, a text bar where it is a text bar
 * (or `auto` over a text field, where the browser would draw one), else the
 * arrow.
 */
export function crtCursorKind(pageCursor: string, textField: boolean): CrtCursorKind {
  if (pageCursor === 'pointer') return 'hand';
  if (pageCursor === 'text' || pageCursor === 'vertical-text') return 'text';
  if (pageCursor === 'auto' && textField) return 'text';
  return 'arrow';
}

/**
 * Where the screen draws a pointer that is off it: the nearest point at
 * least `inset` in from the edge of a `w` × `h` rounded rectangle with
 * corner radii `rx` × `ry`, in the screen's own coordinates. A point already
 * inside stays where it is. In a corner the pointer goes to the arc along
 * the line from that corner's centre, which for a round corner is the
 * nearest point.
 */
export function parkOnScreen(
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  ry: number,
  inset: number,
): { x: number; y: number } {
  let px = Math.min(Math.max(x, inset), w - inset);
  let py = Math.min(Math.max(y, inset), h - inset);
  const ex = rx - inset;
  const ey = ry - inset;
  if (ex > 0 && ey > 0) {
    const cx = px < rx ? rx : px > w - rx ? w - rx : null;
    const cy = py < ry ? ry : py > h - ry ? h - ry : null;
    if (cx !== null && cy !== null) {
      const d = Math.hypot((x - cx) / ex, (y - cy) / ey);
      if (d > 1) {
        px = cx + (x - cx) / d;
        py = cy + (y - cy) / d;
      }
    }
  }
  return { x: px, y: py };
}

// ── On the page ──────────────────────────────────────────────────────────────

/** Where the pixel pointer is drawn: the terminal's glass and the docked phone. */
const SCOPES = ['.crtd-screen', '#spacephone-container.docked'] as const;
const ATTR = 'data-crt-cursor';
const STYLE_ID = 'crt-desk-cursor';
const TEXT_FIELDS = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], '
  + 'input[type="url"], input[type="tel"], input[type="password"], input[type="number"], [contenteditable=""], [contenteditable="true"]';

function cursorUrl(art: CrtCursorArt, scale: number): string {
  const { w, h } = crtCursorSize(art, scale);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  paintCrtCursor(ctx, art, scale);
  return cv.toDataURL('image/png');
}

/** The stylesheet: one rule a pointer, chosen by the body's attribute.
 *  `!important` because the phone's own buttons set their pointers inline. */
function cursorCss(): string {
  const out: string[] = [];
  for (const kind of Object.keys(CRT_CURSORS) as CrtCursorKind[]) {
    const art = CRT_CURSORS[kind];
    const one = cursorUrl(art, CRT_CURSOR_SCALE);
    const two = cursorUrl(art, CRT_CURSOR_SCALE * 2);
    if (!one) return '';
    // The hotspot in CSS pixels, past the halo cell.
    const x = (art.hotspot.x + 1) * CRT_CURSOR_SCALE;
    const y = (art.hotspot.y + 1) * CRT_CURSOR_SCALE;
    const sel = SCOPES.flatMap((s) => [`body[${ATTR}="${kind}"] ${s}`, `body[${ATTR}="${kind}"] ${s} *`]).join(',\n');
    out.push(`${sel} {
  cursor: url(${one}) ${x} ${y}, default !important;
  cursor: -webkit-image-set(url(${one}) 1x, url(${two}) 2x) ${x} ${y}, default !important;
}`);
  }
  return out.join('\n');
}

let installs = 0;

/** Over an element in scope, pick the pointer the page would show there. */
function onPointerOver(e: PointerEvent): void {
  if (e.target instanceof Element) pickFor(e.target);
}

/** An element under the mouse changed its own pointer (a map's spot came
 *  under it): pick the pixel pointer for it again. */
export function refreshCrtCursor(el: Element): void {
  if (installs > 0) pickFor(el);
}

function pickFor(t: Element): void {
  if (!SCOPES.some((s) => t.closest(s))) return;
  const body = document.body;
  // The page's own pointer, read with ours lifted for the moment.
  body.removeAttribute(ATTR);
  const page = getComputedStyle(t).cursor;
  body.setAttribute(ATTR, crtCursorKind(page, Boolean(t.closest(TEXT_FIELDS))));
}

/** The parked arrow: hidden until the mouse first moves off the glass. */
const PARK_INSET = 1;

/**
 * Keep the screen's arrow at its edge while the mouse is off the glass.
 * Returns the function that takes it away again.
 */
export function parkCrtCursor(screen: HTMLElement): () => void {
  const art = CRT_CURSORS.arrow;
  const one = cursorUrl(art, CRT_CURSOR_SCALE);
  if (!one) return () => {};
  const two = cursorUrl(art, CRT_CURSOR_SCALE * 2);
  const size = crtCursorSize(art, CRT_CURSOR_SCALE);
  const hx = (art.hotspot.x + 1) * CRT_CURSOR_SCALE;
  const hy = (art.hotspot.y + 1) * CRT_CURSOR_SCALE;
  // How far the arrow reaches right of and below its tip: the room it
  // needs inside the edge to stay whole.
  const reachX = (Math.max(...art.rows.map((r) => r.length)) - art.hotspot.x) * CRT_CURSOR_SCALE;
  const reachY = (art.rows.length - art.hotspot.y) * CRT_CURSOR_SCALE;
  const img = document.createElement('img');
  img.className = 'crtd-parked';
  img.alt = '';
  img.src = one;
  if (two) img.srcset = `${one} 1x, ${two} 2x`;
  img.width = size.w;
  img.height = size.h;
  img.setAttribute('aria-hidden', 'true');
  // Under the scanlines (z 5) and the glass (z 6), over everything else.
  img.style.cssText = 'position:absolute; left:0; top:0; z-index:4; pointer-events:none; image-rendering:pixelated; display:none;';
  screen.append(img);

  // The corner radii, read once: "26px 32px" from `26px / 32px`.
  const radius = getComputedStyle(screen).borderTopLeftRadius.split(' ').map((v) => parseFloat(v) || 0);
  const rx = radius[0] ?? 0;
  const ry = radius[1] ?? rx;

  const onMove = (e: PointerEvent) => {
    const t = e.target;
    if (t instanceof Element && SCOPES.some((sc) => t.closest(sc))) {
      // On the glass the mouse is the screen's pointer itself.
      img.style.display = 'none';
      return;
    }
    const r = screen.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const p = parkOnScreen(e.clientX - r.left, e.clientY - r.top, r.width - reachX, r.height - reachY, rx, ry, PARK_INSET);
    img.style.transform = `translate(${Math.round(p.x - hx)}px, ${Math.round(p.y - hy)}px)`;
    img.style.display = 'block';
  };
  window.addEventListener('pointermove', onMove, { capture: true, passive: true });
  return () => {
    window.removeEventListener('pointermove', onMove, { capture: true });
    img.remove();
  };
}

/** Turn the pixel pointer on (the desk's terminal mounts). Counted, so a
 *  second desk's terminal coming up first does not turn it off early. */
export function installCrtCursor(): void {
  installs++;
  if (installs > 1) return;
  if (!document.getElementById(STYLE_ID)) {
    const css = cursorCss();
    if (css) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = css;
      document.head.appendChild(style);
    }
  }
  document.body.setAttribute(ATTR, 'arrow');
  document.addEventListener('pointerover', onPointerOver, true);
}

/** Back to the ordinary pointer everywhere (the terminal unmounts). */
export function removeCrtCursor(): void {
  if (installs === 0) return;
  installs--;
  if (installs > 0) return;
  document.removeEventListener('pointerover', onPointerOver, true);
  document.body.removeAttribute(ATTR);
}
