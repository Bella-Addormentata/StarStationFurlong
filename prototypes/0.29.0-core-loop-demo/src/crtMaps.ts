/**
 * 🗺 MAPS, the computer desk's map app (Dorkmo 2026-12-19: "a maps app for
 * looking at the known parts of the universe and solar system. Perhaps
 * solar system can be in isometric view").
 *
 * Two maps, drawn in big amber pixels on the desk's CRT:
 *  - SOLAR SYSTEM: the sun, the planets, every station listed, the Lagrange
 *    pockets and the belt, where the shared orbital clock puts them, on an
 *    isometric grid (a 2:1 pixel diamond grid, turned in quarter turns).
 *    The holotable's own bodies and schematic distances (map.ts
 *    solarPlotBodies / plotOffset), so both maps always agree.
 *  - KNOWN SPACE: the galaxy on the same grid, dim and uncharted except the
 *    one system anyone has charted, SOL PRIME, in the Orion-Cygnus arm.
 *
 * Pure painting onto anything with fillStyle and fillRect, clipped to a
 * rectangle, so the big screen (crtMapsApp.ts) and the little tube in the
 * room (crtDeskScreen.ts) draw the same map. No DOM, no Three.
 */

import { AMBER } from './crtDeskScreen';
import { plotOffset, type MapBody } from './map';
import { drawPixelText, pixelTextWidth, type PixelSurface } from './pixelFont';

// ── What is on the map ───────────────────────────────────────────────────────

export type MapKind = 'star' | 'planet' | 'station' | 'lagrange' | 'belt';

/** One thing on the solar map, in map units on the plane (the sun at 0,0;
 *  x right and z down the holotable's top-down picture). */
export interface MapSpot {
  id: string;
  name: string;
  kind: MapKind;
  x: number;
  z: number;
  /** The orbit it rides: its centre and radius (none for the sun). */
  ring?: { x: number; z: number; r: number };
  /** A station's planet. */
  parentId?: string;
  description: string;
  /** The player's own station, or the planet it goes round. */
  here: boolean;
}

/** The solar map's things at `nowMs`, from the holotable's bodies. `hereId`
 *  is the player's station, if any. */
export function solarMapSpots(bodies: readonly MapBody[], nowMs: number, hereId: string | null): MapSpot[] {
  const at = new Map<string, { x: number; z: number }>();
  for (const b of bodies) {
    const p = plotOffset(bodies, b, nowMs);
    at.set(b.id, { x: p.dx, z: p.dy });
  }
  // A moving station's planet is the one placeAt names now: none on the way
  // between planets (it is in open space then, round no planet).
  const parentNow = (b: MapBody): string | undefined => (b.placeAt ? b.placeAt(nowMs).parentId : b.parentId);
  const hereBody = bodies.find((b) => b.id === hereId);
  const herePlanet = hereBody ? parentNow(hereBody) ?? null : null;
  const spots: MapSpot[] = [];
  for (const b of bodies) {
    const p = at.get(b.id)!;
    let ring: MapSpot['ring'];
    const parentId = b.type === 'station' ? parentNow(b) : undefined;
    if (b.type === 'planet' || b.type === 'lagrange' || b.type === 'asteroid-field') {
      ring = { x: 0, z: 0, r: b.orbitRadius };
    } else if (b.type === 'station') {
      const centre = parentId ? at.get(parentId) : undefined;
      if (centre) ring = { x: centre.x, z: centre.z, r: b.placeAt ? b.placeAt(nowMs).radius : b.orbitRadius };
    }
    spots.push({
      id: b.id,
      name: b.name,
      kind: b.type === 'asteroid-field' ? 'belt' : b.type,
      x: p.x,
      z: p.z,
      ...(ring ? { ring } : {}),
      ...(parentId ? { parentId } : {}),
      description: b.description,
      here: b.id === hereId || (b.type === 'planet' && b.id === herePlanet),
    });
  }
  return spots;
}

// ── The view ─────────────────────────────────────────────────────────────────

/** How a map is looked at: a quarter-turn count, pixels per map unit, and
 *  the map point at the middle of the picture. */
export interface MapView {
  rot: number;
  zoom: number;
  fx: number;
  fz: number;
}

/** Zoom steps above the fitted zoom. */
export const MAP_ZOOMS = [1, 1.6, 2.6, 4.2, 6.8] as const;

/** Map units from the middle to the edge each map has to show. */
export const SOLAR_EXTENT = 300;
export const GALAXY_EXTENT = 320;
/** The galaxy fills the picture at the first zoom: its faint arm tips may
 *  run off the sides, the part anyone can see does not. */
export const GALAXY_FIT = 240;

/** The zoom that shows `extent` map units each way from the middle of a
 *  `w` × `h` picture on the isometric grid. */
export function fitZoom(w: number, h: number, extent: number): number {
  const across = (w / 2 - 6) / (extent * Math.SQRT2);
  const down = (h / 2 - 12) / ((extent * Math.SQRT2) / 2);
  return Math.max(0.05, Math.min(across, down));
}

/**
 * Where map point (x, z), `y` pixels up off the plane, lands in a `w` × `h`
 * picture: turned `rot` quarter turns about the focus, then the 2:1
 * isometric diamond (a circle on the plane is an ellipse twice as wide as
 * it is tall).
 */
export function isoProject(view: MapView, w: number, h: number, x: number, z: number, y = 0): { sx: number; sy: number } {
  const q = ((Math.round(view.rot) % 4) + 4) % 4;
  let rx = x - view.fx;
  let rz = z - view.fz;
  for (let i = 0; i < q; i++) [rx, rz] = [-rz, rx];
  return {
    sx: w / 2 + (rx - rz) * view.zoom,
    sy: h / 2 + ((rx + rz) * view.zoom) / 2 - y,
  };
}

// ── Painting ─────────────────────────────────────────────────────────────────

/** What the maps paint onto: a canvas 2D context, as far as it is used. */
export interface MapSurface extends PixelSurface {
  globalAlpha: number;
}

/** The rectangle a map fills on its surface. */
export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A spot a click can land on: its centre on the surface and its reach. */
export interface MapHit {
  id: string;
  x: number;
  y: number;
  r: number;
}

/** A surface that only paints inside `rect`, with (0, 0) at its corner. */
function clipped(ctx: MapSurface, rect: MapRect): MapSurface {
  const surface = {
    get fillStyle() { return ctx.fillStyle; },
    set fillStyle(v: string | CanvasGradient | CanvasPattern) { ctx.fillStyle = v; },
    get globalAlpha() { return ctx.globalAlpha; },
    set globalAlpha(v: number) { ctx.globalAlpha = v; },
    fillRect(x: number, y: number, w: number, h: number) {
      const x0 = Math.max(0, Math.round(x));
      const y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(rect.w, Math.round(x + w));
      const y1 = Math.min(rect.h, Math.round(y + h));
      if (x1 > x0 && y1 > y0) ctx.fillRect(rect.x + x0, rect.y + y0, x1 - x0, y1 - y0);
    },
  };
  return surface;
}

const dot = (s: MapSurface, x: number, y: number, color: string) => {
  s.fillStyle = color;
  s.fillRect(Math.round(x), Math.round(y), 1, 1);
};

/** A pixel line, Bresenham, every `every`-th pixel lit (1: solid). */
function line(s: MapSurface, x0: number, y0: number, x1: number, y1: number, color: string, every = 1): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - x);
  const dy = -Math.abs(ty - y);
  const sx = x < tx ? 1 : -1;
  const sy = y < ty ? 1 : -1;
  let err = dx + dy;
  s.fillStyle = color;
  for (let n = 0; n < 4096; n++) {
    if (n % every === 0) s.fillRect(x, y, 1, 1);
    if (x === tx && y === ty) return;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** A circle on the plane, as its isometric ellipse of pixels; `gap` leaves
 *  every other pixel dark (a dotted orbit). */
function ring(
  s: MapSurface,
  project: (x: number, z: number) => { sx: number; sy: number },
  cx: number,
  cz: number,
  r: number,
  zoom: number,
  color: string,
  gap: boolean,
): void {
  const n = Math.max(24, Math.ceil(2 * Math.PI * r * zoom * 1.7));
  let last = '';
  let k = 0;
  s.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = project(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    const key = `${Math.round(p.sx)},${Math.round(p.sy)}`;
    if (key === last) continue;
    last = key;
    if (!gap || k % 2 === 0) s.fillRect(Math.round(p.sx), Math.round(p.sy), 1, 1);
    k++;
  }
}

/** A filled isometric ellipse (a shadow on the plane). */
function shadow(s: MapSurface, x: number, y: number, rx: number, color: string): void {
  const ry = Math.max(1, rx / 2);
  s.fillStyle = color;
  for (let j = -Math.ceil(ry); j <= Math.ceil(ry); j++) {
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (j / ry) ** 2)));
    if (half <= 0 && Math.abs(j) > 0) continue;
    s.fillRect(Math.round(x) - half, Math.round(y) + j, half * 2 + 1, 1);
  }
}

/** The 4 × 4 ordered-dither thresholds. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/** A sphere of radius `r` px centred at (x, y), shaded in `tones` (dark to
 *  bright) with ordered dither, lit from (lx, ly, lz) in picture space
 *  (y down, z toward the viewer). `glow` lights it from inside (the sun). */
function sphere(
  s: MapSurface,
  x: number,
  y: number,
  r: number,
  tones: readonly string[],
  light: { x: number; y: number; z: number },
  glow = false,
  texture?: (nx: number, ny: number) => number,
): void {
  const cx = Math.round(x);
  const cy = Math.round(y);
  const len = Math.hypot(light.x, light.y, light.z) || 1;
  const lx = light.x / len;
  const ly = light.y / len;
  const lz = light.z / len;
  for (let j = -r; j < r; j++) {
    for (let i = -r; i < r; i++) {
      const nx = (i + 0.5) / r;
      const ny = (j + 0.5) / r;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const nz = Math.sqrt(1 - d);
      let lum = glow ? 0.45 + 0.55 * nz : 0.12 + 0.88 * Math.max(0, nx * lx + ny * ly + nz * lz);
      if (texture) lum *= texture(nx, ny);
      const t = BAYER[((j + 64) % 4) * 4 + ((i + 64) % 4)]!;
      const idx = Math.max(0, Math.min(tones.length - 1, Math.floor(lum * (tones.length - 1) + t)));
      s.fillStyle = tones[idx]!;
      s.fillRect(cx + i, cy + j, 1, 1);
    }
  }
}

/** Text with a one-pixel dark edge so it reads over the grid. */
function drawLabelAt(s: MapSurface, text: string, left: number, y: number, color: string): void {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    drawPixelText(s, text, left + dx, y + dy, AMBER.black);
  }
  drawPixelText(s, text, left, y, color);
}

type Box = { l: number; t: number; r: number; b: number };

/** A name to place: text, where it asks to go, colour, and the pointer to
 *  use instead if it ends up below what it points at. */
type MapName = readonly [text: string, x: number, y: number, color: string, below?: { y: number; text: string }];

/**
 * Names, placed so none covers another or a body: each goes where it asks
 * unless that overlaps something already down, then a line below, a line
 * above, two below… (the first free place). A pointer (▼ YOU ARE HERE)
 * starts with its arrow over its spot, or ends with it (YOU ARE HERE ▼) when
 * that reads better at the right edge or is the free one; a name may sit
 * centred under its spot or end or start at it. Names are placed in
 * the order given, so the ones that matter most go first; past the first, a
 * name with no free place is left off rather than written over another (the
 * first takes the place it overlaps least). A name whose body is off the
 * picture is left off too (it would point at nothing).
 */
function placeLabels(
  s: MapSurface,
  names: ReadonlyArray<MapName>,
  w: number,
  h: number,
  blocked: ReadonlyArray<Box> = [],
): void {
  const taken: Box[] = [...blocked];
  const LINE = 10;
  const flip = (t: string) => `${t.slice(2)} ${t[0]}`;
  const overlap = (a: Box) =>
    taken.reduce((sum, o) => sum + Math.max(0, Math.min(a.r, o.r) - Math.max(a.l, o.l)) * Math.max(0, Math.min(a.b, o.b) - Math.max(a.t, o.t)), 0);
  names.forEach(([asked, x, y, color, below], i) => {
    if (x < 0 || x > w || y < -LINE || y > h) return;
    // The ways it may be written, with where each starts.
    type Form = { text: string; under?: string; width: number; left: number };
    const form = (text: string, under: string | undefined, want: (width: number) => number): Form => {
      const width = Math.max(pixelTextWidth(text), under ? pixelTextWidth(under) : 0);
      return { text, under, width, left: Math.max(1, Math.min(w - width - 1, Math.round(want(width)))) };
    };
    const forms: Form[] = [];
    if (asked.startsWith('▼') || asked.startsWith('▲')) {
      const first = form(asked, below?.text, () => x - 2);
      const last = form(flip(asked), below && flip(below.text), (width) => x + 3 - width);
      const fits = (f: Form, want: number) => f.left === Math.round(want);
      if (fits(first, x - 2)) forms.push(first);
      if (fits(last, x + 3 - last.width)) forms.push(last);
      if (!forms.length) forms.push(first);
    } else {
      // Centred under its spot, or else ending or starting at it.
      forms.push(
        form(asked, undefined, (width) => x - width / 2),
        form(asked, undefined, (width) => x + 4 - width),
        form(asked, undefined, () => x - 4),
      );
    }
    let best: { f: Form; top: number; cost: number } | null = null;
    search: for (const dy of [0, LINE, -LINE, 2 * LINE, -2 * LINE, 3 * LINE]) {
      for (const f of forms) {
        const cost = overlap({ l: f.left - 1, t: y + dy, r: f.left + f.width + 1, b: y + dy + LINE });
        if (!best || cost < best.cost) best = { f, top: y + dy, cost };
        if (cost === 0) break search;
      }
    }
    if (!best || (best.cost > 0 && i > 0)) return;
    const { f, top } = best;
    taken.push({ l: f.left - 1, t: top, r: f.left + f.width + 1, b: top + LINE });
    // A pointer pushed down past what it points at turns to point up.
    const text = below && f.under && top >= below.y ? f.under : f.text;
    drawLabelAt(s, text, f.left, top, color);
  });
}

/** The box a hit covers, for names to keep off. */
const hitBox = (hh: MapHit): Box => ({ l: hh.x - hh.r + 1, t: hh.y - hh.r + 1, r: hh.x + hh.r - 1, b: hh.y + hh.r - 1 });

/** Corner brackets round a selected spot. */
function brackets(s: MapSurface, x: number, y: number, r: number, color: string): void {
  const a = Math.round(r) + 3;
  const cx = Math.round(x);
  const cy = Math.round(y);
  s.fillStyle = color;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    s.fillRect(cx + sx * a, cy + sy * a, 1, 1);
    s.fillRect(cx + sx * a - sx, cy + sy * a, 1, 1);
    s.fillRect(cx + sx * a - 2 * sx, cy + sy * a, 1, 1);
    s.fillRect(cx + sx * a, cy + sy * a - sy, 1, 1);
    s.fillRect(cx + sx * a, cy + sy * a - 2 * sy, 1, 1);
  }
}

/** The isometric floor: a diamond grid of `tile` map units out to `extent`. */
function grid(s: MapSurface, view: MapView, w: number, h: number, tile: number, extent: number): void {
  const n = Math.floor(extent / tile);
  const e = n * tile;
  for (let i = -n; i <= n; i++) {
    const a = isoProject(view, w, h, i * tile, -e);
    const b = isoProject(view, w, h, i * tile, e);
    line(s, a.sx, a.sy, b.sx, b.sy, AMBER.deep);
    const c = isoProject(view, w, h, -e, i * tile);
    const d = isoProject(view, w, h, e, i * tile);
    line(s, c.sx, c.sy, d.sx, d.sy, AMBER.deep);
  }
}

/** Options for a painting: what is picked, the blink of its brackets, the
 *  time (for the sun's flicker and the belt's drift), and how much detail. */
export interface MapPaintOptions {
  selected?: string | null;
  blink?: boolean;
  /** Seconds, any origin. */
  t?: number;
  /** 0 fitted, up to MAP_ZOOMS.length − 1. */
  zoomStep?: number;
  /** Leave out the names (the little tube in the room). */
  noLabels?: boolean;
  /** A trip to draw, start to end, with its price written by it. */
  route?: { fromId: string; toId: string; tag?: string | null } | null;
}

const SUN_TONES = [AMBER.mid, AMBER.hot, AMBER.white] as const;
const PLANET_TONES = [AMBER.black, AMBER.deep, AMBER.dim, AMBER.mid, AMBER.hot, AMBER.white] as const;

/** Sizes on the picture, in pixels, by zoom step. */
function sizes(step: number) {
  return { sun: 7 + step * 3, planet: 4 + step * 2, lift: 6 + step * 3 };
}

/** A small seeded random, so the belt and the galaxy are the same every time. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The belt's rocks: angle and radius off the ring, fixed. */
const BELT_ROCKS = (() => {
  const rnd = seeded(280);
  return Array.from({ length: 260 }, () => ({ a: rnd() * Math.PI * 2, dr: (rnd() - 0.5) * 22, big: rnd() < 0.12 }));
})();

/**
 * Paint the solar map into `rect` of `ctx`. Returns where each spot was
 * drawn, for clicks.
 */
export function paintSolarMap(
  ctx: MapSurface,
  rect: MapRect,
  spots: readonly MapSpot[],
  view: MapView,
  opts: MapPaintOptions = {},
): MapHit[] {
  const s = clipped(ctx, rect);
  const { w, h } = rect;
  const step = opts.zoomStep ?? 0;
  const size = sizes(step);
  const t = opts.t ?? 0;
  const project = (x: number, z: number, y = 0) => isoProject(view, w, h, x, z, y);
  s.globalAlpha = 1;
  s.fillStyle = AMBER.black;
  s.fillRect(0, 0, w, h);
  grid(s, view, w, h, 40, SOLAR_EXTENT + 20);

  // A body's radius on the picture, and how high a planet's middle floats:
  // its stations go round it up there, not on the floor under it.
  const bodyR = (sp: MapSpot) => (sp.kind === 'star' ? size.sun : size.planet + (sp.id === 'planet-sovereign' ? 1 : 0));
  const liftOf = (planetId: string | undefined) => {
    const planet = spots.find((p) => p.id === planetId && p.kind === 'planet');
    return planet ? size.lift + bodyR(planet) : 0;
  };

  // Orbits: the planets' round the sun, the belt, the stations' round their planets.
  const drawn = new Set<string>();
  for (const sp of spots) {
    if (!sp.ring || sp.kind === 'lagrange') continue;
    const key = `${Math.round(sp.ring.x)},${Math.round(sp.ring.z)},${Math.round(sp.ring.r)}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    if (sp.kind === 'belt') {
      const drift = t * 0.002;
      for (const rock of BELT_ROCKS) {
        const p = project(Math.cos(rock.a + drift) * (sp.ring.r + rock.dr), Math.sin(rock.a + drift) * (sp.ring.r + rock.dr));
        dot(s, p.sx, p.sy, rock.big ? AMBER.mid : AMBER.dim);
        if (rock.big) dot(s, p.sx + 1, p.sy, AMBER.dim);
      }
      continue;
    }
    const station = sp.kind === 'station';
    if (station && step === 0 && !sp.here && sp.id !== opts.selected) continue;
    const lift = station ? liftOf(sp.parentId) : 0;
    ring(s, (x, z) => project(x, z, lift), sp.ring.x, sp.ring.z, sp.ring.r, view.zoom, AMBER.dim, true);
  }

  // Shadows and stalks first, then the bodies from the back forward; the
  // names last, over everything, so a body never covers one.
  const hits: MapHit[] = [];
  // Each name with how much it matters: the player's own place, then what
  // is picked, then the sun and planets, then the rest.
  const names: Array<{ pri: number; name: MapName }> = [];
  const name = (text: string, x: number, y: number, color: string, pri: number, below?: { y: number; text: string }) => {
    if (!opts.noLabels) names.push({ pri, name: [text, x, y, color, below] });
  };
  const pick = (sp: MapSpot, pri: number) => (sp.id === opts.selected ? 1 : pri);

  // A trip being priced: a dotted arc from where it starts to where it goes,
  // between the bodies themselves (a planet's middle, a station up at its
  // planet's height), under the bodies, its price written over its top.
  const middleOf = (sp: MapSpot): { x: number; y: number } => {
    const base = project(sp.x, sp.z);
    if (sp.kind === 'star' || sp.kind === 'planet') return { x: base.sx, y: base.sy - size.lift - bodyR(sp) };
    if (sp.kind === 'station') return { x: Math.round(base.sx), y: Math.round(base.sy - liftOf(sp.parentId)) };
    return { x: base.sx, y: base.sy };
  };
  const routeFrom = opts.route ? spots.find((sp) => sp.id === opts.route!.fromId) : undefined;
  const routeTo = opts.route ? spots.find((sp) => sp.id === opts.route!.toId) : undefined;
  if (routeFrom && routeTo && routeFrom !== routeTo && routeFrom.kind !== 'belt' && routeTo.kind !== 'belt') {
    const a = middleOf(routeFrom);
    const b = middleOf(routeTo);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    // Bowed up by a fifth of its length, like a flight's arc.
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2 - length / 5;
    const steps = Math.max(2, Math.ceil(length * 1.2));
    let top = { x: cx, y: Infinity };
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = (1 - u) * (1 - u) * a.x + 2 * u * (1 - u) * cx + u * u * b.x;
      const y = (1 - u) * (1 - u) * a.y + 2 * u * (1 - u) * cy + u * u * b.y;
      if (y < top.y) top = { x, y };
      // Dashes of three, by distance along the curve.
      if (Math.floor((i / 1.2) / 3) % 2 === 0) dot(s, x, y, AMBER.hot);
    }
    if (opts.route!.tag) name(opts.route!.tag, top.x, Math.round(top.y - 12), AMBER.white, 0.5);
  }

  const order = spots
    .filter((sp) => sp.kind !== 'belt')
    .map((sp) => ({ sp, base: project(sp.x, sp.z) }))
    .sort((a, b) => a.base.sy - b.base.sy);
  const sun = project(0, 0, size.lift + size.sun);
  for (const { sp, base } of order) {
    if (sp.kind === 'star' || sp.kind === 'planet') {
      const r = bodyR(sp);
      const top = base.sy - size.lift - r;
      shadow(s, base.sx, base.sy, r, AMBER.deep);
      for (let y = Math.round(base.sy) - 1; y > top + r; y -= 2) dot(s, base.sx, y, AMBER.dim);
      if (sp.kind === 'star') {
        sphere(s, base.sx, top, r, SUN_TONES, { x: 0, y: 0, z: 1 }, true);
        // The corona: a few sparks that move with time.
        const rnd = seeded(Math.floor(t * 4));
        for (let i = 0; i < 10; i++) {
          const a = rnd() * Math.PI * 2;
          const d = r + 1 + rnd() * 3;
          dot(s, base.sx + Math.cos(a) * d, top + Math.sin(a) * d, rnd() < 0.5 ? AMBER.hot : AMBER.mid);
        }
      } else {
        // Lit from the sun's side.
        const lx = sun.sx - base.sx;
        const ly = sun.sy - top;
        const seed = sp.id.length;
        sphere(s, base.sx, top, r, PLANET_TONES, { x: lx, y: ly, z: Math.hypot(lx, ly) * 0.35 + 1 }, false,
          (nx, ny) => 0.82 + 0.18 * Math.sin(nx * (5 + seed) + ny * 9 + seed));
      }
      hits.push({ id: sp.id, x: base.sx, y: top, r: r + 2 });
      if (opts.selected === sp.id && opts.blink !== false) brackets(s, base.sx, top, r, AMBER.white);
      name(sp.name, base.sx, Math.round(base.sy + r / 2 + 2), sp.here ? AMBER.white : AMBER.hot, pick(sp, 2));
      if (sp.here && sp.kind === 'planet' && step < 2) {
        name('▼ YOU ARE HERE', base.sx, Math.round(top - r - 15), AMBER.white, 0, { y: Math.round(top), text: '▲ YOU ARE HERE' });
      }
    } else if (sp.kind === 'station') {
      const shown = step > 0 || sp.here || sp.id === opts.selected;
      if (!shown) continue;
      const x = Math.round(base.sx);
      const y = Math.round(base.sy - liftOf(sp.parentId));
      // A little module: bigger once the map is close enough to tell.
      const half = step >= 2 ? 3 : 2;
      s.fillStyle = AMBER.black;
      s.fillRect(x - half, y - half, half * 2, half * 2);
      s.fillStyle = sp.here ? AMBER.white : AMBER.hot;
      s.fillRect(x - half + 1, y - half + 1, half * 2 - 2, half * 2 - 2);
      if (half > 2) {
        s.fillStyle = AMBER.black;
        s.fillRect(x - 1, y - 1, 2, 2);
      }
      hits.push({ id: sp.id, x, y, r: half + 2 });
      if (opts.selected === sp.id && opts.blink !== false) brackets(s, x, y, 1, AMBER.white);
      if (step >= 2 || sp.id === opts.selected || (sp.here && step >= 1)) {
        name(sp.name, x, y + half + 2, sp.here ? AMBER.white : AMBER.mid, pick(sp, 3));
      }
      if (sp.here && step >= 2) name('▼ YOU ARE HERE', x, y - half - 12, AMBER.white, 0, { y, text: '▲ YOU ARE HERE' });
    } else if (sp.kind === 'lagrange') {
      const x = Math.round(base.sx);
      const y = Math.round(base.sy);
      for (let i = -2; i <= 2; i++) {
        const k = 2 - Math.abs(i);
        dot(s, x + i, y - k, AMBER.mid);
        dot(s, x + i, y + k, AMBER.mid);
      }
      hits.push({ id: sp.id, x, y, r: 5 });
      if (opts.selected === sp.id && opts.blink !== false) brackets(s, x, y, 2, AMBER.white);
      name(sp.id === 'lagrange-l4' ? 'L4' : sp.id === 'lagrange-l5' ? 'L5' : sp.name, x, y + 4, AMBER.mid, pick(sp, 3));
    }
  }
  // The belt answers a click anywhere along its near side's middle.
  const belt = spots.find((sp) => sp.kind === 'belt');
  if (belt?.ring) {
    // The ring's nearest point to the viewer, whichever way the map is turned.
    let p = project(belt.ring.r, 0);
    for (let i = 1; i < 8; i++) {
      const q = project(Math.cos((i * Math.PI) / 4) * belt.ring.r, Math.sin((i * Math.PI) / 4) * belt.ring.r);
      if (q.sy > p.sy) p = q;
    }
    hits.push({ id: belt.id, x: p.sx, y: p.sy, r: 8 });
    name(belt.name, p.sx, Math.round(p.sy + 4), AMBER.mid, pick(belt, 3));
    if (opts.selected === belt.id && opts.blink !== false) brackets(s, p.sx, p.sy, 4, AMBER.white);
  }
  placeLabels(
    s,
    names.sort((a, b) => a.pri - b.pri).map((n) => n.name),
    w,
    h,
    hits.filter((hh) => hh.id !== belt?.id).map(hitBox),
  );
  return hits.map((hh) => ({ ...hh, x: hh.x + rect.x, y: hh.y + rect.y }));
}

// ── Known space ──────────────────────────────────────────────────────────────

/** Where SOL PRIME sits in the galaxy, in map units from the core. */
export const SOL_IN_GALAXY = { x: 175, z: 59 } as const;

interface GalaxyStar { x: number; z: number; b: number }

/** The galaxy's stars, generated once from a fixed seed: a bright core and
 *  two arms, a logarithmic spiral each. */
let galaxyCache: GalaxyStar[] | null = null;
export function galaxyStars(): GalaxyStar[] {
  if (galaxyCache) return galaxyCache;
  const rnd = seeded(1977);
  const stars: GalaxyStar[] = [];
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  for (let i = 0; i < 420; i++) {
    const r = Math.abs(gauss()) * 70;
    const a = rnd() * Math.PI * 2;
    stars.push({ x: Math.cos(a) * r, z: Math.sin(a) * r * 0.9, b: 0.55 + rnd() * 0.45 });
  }
  for (let i = 0; i < 2200; i++) {
    const arm = i % 2;
    const u = rnd();
    const theta = u * 4.4 + arm * Math.PI;
    const r = 28 * Math.exp(u * 2.33);
    const spread = 6 + r * 0.14;
    const a = theta + gauss() * 0.18;
    stars.push({
      x: Math.cos(a) * r + gauss() * spread,
      z: Math.sin(a) * r + gauss() * spread,
      b: Math.max(0.2, 0.9 - (r / GALAXY_EXTENT) * 0.45 + gauss() * 0.15),
    });
  }
  galaxyCache = stars;
  return stars;
}

/** The radius round SOL PRIME that has been charted. */
const CHARTED_R = 16;

/**
 * Paint the galaxy into `rect` of `ctx`: dim and uncharted but for SOL
 * PRIME. Returns where SOL PRIME and the core were drawn, for clicks.
 */
export function paintKnownSpace(
  ctx: MapSurface,
  rect: MapRect,
  view: MapView,
  opts: MapPaintOptions = {},
): MapHit[] {
  const s = clipped(ctx, rect);
  const { w, h } = rect;
  const project = (x: number, z: number, y = 0) => isoProject(view, w, h, x, z, y);
  s.globalAlpha = 1;
  s.fillStyle = AMBER.black;
  s.fillRect(0, 0, w, h);
  grid(s, view, w, h, 80, GALAXY_EXTENT);
  const tones = [AMBER.deep, AMBER.dim, AMBER.mid, AMBER.hot] as const;
  for (const st of galaxyStars()) {
    const p = project(st.x, st.z);
    const near = Math.hypot(st.x - SOL_IN_GALAXY.x, st.z - SOL_IN_GALAXY.z) < CHARTED_R;
    // Uncharted space stays a shade dimmer.
    const b = near ? Math.min(1, st.b + 0.35) : st.b * 0.8;
    dot(s, p.sx, p.sy, tones[Math.min(tones.length - 1, Math.floor(b * tones.length))]!);
  }
  // The core's glow.
  const core = project(0, 0);
  sphere(s, core.sx, core.sy - 2, 5 + (opts.zoomStep ?? 0), SUN_TONES, { x: 0, y: 0, z: 1 }, true);
  // SOL PRIME, ringed by the little charted bubble.
  const sol = project(SOL_IN_GALAXY.x, SOL_IN_GALAXY.z);
  ring(s, project, SOL_IN_GALAXY.x, SOL_IN_GALAXY.z, CHARTED_R, view.zoom, AMBER.hot, true);
  s.fillStyle = AMBER.white;
  s.fillRect(Math.round(sol.sx) - 1, Math.round(sol.sy) - 1, 3, 3);
  if (opts.selected === 'sol-prime' && opts.blink !== false) brackets(s, sol.sx, sol.sy, 2, AMBER.white);
  if (opts.selected === 'galactic-core' && opts.blink !== false) brackets(s, core.sx, core.sy - 2, 6, AMBER.white);
  if (!opts.noLabels) {
    const arm = project(196, 160);
    const names: Array<[string, number, number, string]> = [
      ['▼ YOU ARE HERE', sol.sx, Math.round(sol.sy - 16), AMBER.white],
      ['SOL PRIME', sol.sx, Math.round(sol.sy + 6), AMBER.white],
      ['GALACTIC CORE', core.sx, Math.round(core.sy + 6), AMBER.mid],
      ['ORION-CYGNUS ARM', arm.sx, Math.round(arm.sy), AMBER.mid],
    ];
    for (const [x, z] of [[-150, 60], [70, 175], [-90, -175]] as const) {
      const p = project(x, z);
      names.push(['UNCHARTED', p.sx, Math.round(p.sy), AMBER.dim]);
    }
    placeLabels(s, names, w, h, [
      { l: sol.sx - 2, t: sol.sy - 2, r: sol.sx + 3, b: sol.sy + 3 },
      { l: core.sx - 7, t: core.sy - 9, r: core.sx + 7, b: core.sy + 5 },
    ]);
  }
  return [
    { id: 'sol-prime', x: sol.sx + rect.x, y: sol.sy + rect.y, r: 7 },
    { id: 'galactic-core', x: core.sx + rect.x, y: core.sy - 2 + rect.y, r: 9 },
  ];
}

/** The spot a click at (x, y) lands on: the nearest within reach, or null. */
export function hitSpot(hits: readonly MapHit[], x: number, y: number): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const hh of hits) {
    const d = Math.hypot(hh.x - x, hh.y - y);
    if (d <= hh.r && d < bestD) {
      best = hh.id;
      bestD = d;
    }
  }
  return best;
}
