/**
 * 🎨 Hull skins — the painted plating a module wears on the OUTSIDE of its
 * octagon barrel (the station view, the neighbours out a window, the adjacent
 * modules in the iso room view). The wallpaper presets (wallpaper.ts) cover
 * the inside walls; this is the same idea for the hull, one skin per module.
 *
 * Each skin resolves to a material spec (a tiling map, a tint per face band,
 * a finish, and the colours of the seam outline and the cupola frames) that
 * octagonHull.buildOctagonShell lays over its faces. `plain` is the flat
 * dark-blue shell the station wore before skins existed.
 *
 * The art is drawn with Canvas2D from a SEEDED generator, so every client
 * paints exactly the same plates, rivets and rust. Textures are built once
 * and CACHED at module scope: shells rebuild on every atlas change, and a
 * shared map is never disposed with a shell (disposing a material leaves its
 * map alone).
 *
 * UV convention (the hull's, see wallpaper.ts): strip faces carry UVs in
 * METRES, so a skin's tile covers TILE_M × TILE_M metres of hull at any
 * module size.
 */

import * as THREE from 'three';

export type HullSkinId = 'riveted' | 'rusty' | 'white' | 'plain';

/** Cycle order for the EDIT HULL picker. */
export const HULL_SKINS: readonly HullSkinId[] = ['riveted', 'rusty', 'white', 'plain'];

/** What a module wears until its owner picks something else. */
export const DEFAULT_HULL_SKIN: HullSkinId = 'riveted';

/** Labels for the picker. */
export const HULL_SKIN_LABELS: Record<HullSkinId, string> = {
  riveted: 'Riveted plate',
  rusty: 'Rusty plate',
  white: 'White blankets',
  plain: 'Plain hull',
};

/** Doc and gossip read guard: skins cross the peer trust boundary. */
export function isHullSkinId(v: unknown): v is HullSkinId {
  return typeof v === 'string' && (HULL_SKINS as readonly string[]).includes(v);
}

/** The skin `delta` steps (±1) from `current` in the picker's cycle, wrapping. */
export function stepHullSkin(current: HullSkinId, delta: number): HullSkinId {
  const n = HULL_SKINS.length;
  const i = Math.max(0, HULL_SKINS.indexOf(current));
  return HULL_SKINS[(((i + delta) % n) + n) % n];
}

/** A resolved skin: what the shell paints with. */
export interface HullSkinSpec {
  map: THREE.Texture;
  /** Multiplies the map per face band, so the roof, walls and basement read
   *  apart even under flat light. */
  tint: { roof: number; wall: number; basement: number };
  roughness: number;
  metalness: number;
  /** The seam outline round the barrel and its ends. */
  edge: number;
  /** The frame round each cupola pane. */
  frame: number;
  /** How much of the plating shows by its own light (emissive, tinted like
   *  the band), so a face turned from the light still reads as plating. */
  glow: number;
}

/** Metres of hull one tile of a skin covers (each way). */
export const TILE_M = 4;
/** Canvas pixels per tile side (64 px a metre). */
const TILE_PX = 256;
const PX_PER_M = TILE_PX / TILE_M;

// ── seeded drawing helpers ──────────────────────────────────────────────────

/** mulberry32: a small, fast, seeded generator (same numbers on every client). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rgb = [number, number, number];

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const rgb = (c: Rgb, d = 0, alpha = 1) =>
  alpha >= 1
    ? `rgb(${clamp255(c[0] + d)},${clamp255(c[1] + d)},${clamp255(c[2] + d)})`
    : `rgba(${clamp255(c[0] + d)},${clamp255(c[1] + d)},${clamp255(c[2] + d)},${alpha})`;

/** A rectangle that wraps round the tile's edges, so blotches and straps
 *  cross a seam between two tiles without a cut. */
function wrapRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  for (const ox of [0, -TILE_PX, TILE_PX]) {
    for (const oy of [0, -TILE_PX, TILE_PX]) {
      const rx = x + ox;
      const ry = y + oy;
      if (rx + w <= 0 || ry + h <= 0 || rx >= TILE_PX || ry >= TILE_PX) continue;
      ctx.fillRect(rx, ry, w, h);
    }
  }
}

interface Panel {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The tile's plates: rows a metre tall, each split into plates of 1, 1.5 or
 *  2 m, staggered row to row so the seams never line up into a grid. */
function plateLayout(rand: () => number): Panel[] {
  const rowPatterns: number[][] = [
    [2, 2],
    [1, 1.5, 1.5],
    [1.5, 1, 1.5],
    [1.5, 1.5, 1],
    [1, 2, 1],
    [2, 1, 1],
  ];
  const panels: Panel[] = [];
  for (let row = 0; row < TILE_M; row++) {
    const pattern = rowPatterns[Math.floor(rand() * rowPatterns.length)];
    // Stagger: start the row a half metre in now and then (wrapping).
    let x = (rand() < 0.5 ? 0.5 : 0) * PX_PER_M;
    for (const m of pattern) {
      panels.push({ x, y: row * PX_PER_M, w: m * PX_PER_M, h: PX_PER_M });
      x += m * PX_PER_M;
    }
  }
  return panels;
}

interface PlateLook {
  base: Rgb;
  /** ± per-plate shade spread. */
  spread: number;
  seam: Rgb;
  rivetLight: Rgb;
  rivetDark: Rgb;
  /** Chance a plate carries rust, and how much. */
  rustChance: number;
  rustSize: number;
  /** Chance a plate is a mismatched replacement (a different shade). */
  patchChance: number;
}

const RUST: Rgb[] = [
  [138, 84, 52],
  [160, 98, 58],
  [112, 70, 46],
  [176, 116, 70],
];

/** One rust blotch: a cluster of small squares round (cx, cy), wrapping. */
function rustBlotch(ctx: CanvasRenderingContext2D, rand: () => number, cx: number, cy: number, size: number): void {
  const n = Math.round(6 + size * 10 * rand());
  for (let i = 0; i < n; i++) {
    const r = size * PX_PER_M * 0.12 * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const s = 2 + Math.floor(rand() * 4);
    ctx.fillStyle = rgb(RUST[Math.floor(rand() * RUST.length)], 0, 0.45 + rand() * 0.4);
    wrapRect(ctx, Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.7), s, s);
  }
  // A short streak run off it.
  if (rand() < 0.6) {
    ctx.fillStyle = rgb(RUST[0], 0, 0.35);
    const len = 6 + Math.floor(rand() * 18);
    wrapRect(ctx, Math.round(cx), Math.round(cy), 2, len);
  }
}

/** A dark vent grille with slats, inside plate `p`. */
function vent(ctx: CanvasRenderingContext2D, look: PlateLook, p: Panel, rand: () => number): void {
  const w = Math.min(p.w - 24, 40 + Math.floor(rand() * 24));
  const h = 20 + Math.floor(rand() * 8);
  const x = Math.round(p.x + (p.w - w) / 2);
  const y = Math.round(p.y + (p.h - h) / 2);
  ctx.fillStyle = rgb(look.seam, -6);
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = rgb(look.base, 18);
  ctx.fillRect(x - 2, y + h, w + 4, 2);
  for (let sy = y + 2; sy < y + h - 1; sy += 4) {
    ctx.fillStyle = rgb(look.base, -30);
    ctx.fillRect(x + 2, sy, w - 4, 2);
  }
}

/** A raised hatch plate with its own bevel and corner rivets, inside `p`. */
function hatch(ctx: CanvasRenderingContext2D, look: PlateLook, p: Panel, rand: () => number): void {
  const w = Math.round(Math.min(p.w - 20, PX_PER_M * (0.6 + rand() * 0.6)));
  const h = Math.round(p.h - 22);
  const x = Math.round(p.x + (p.w - w) / 2);
  const y = Math.round(p.y + (p.h - h) / 2);
  ctx.fillStyle = rgb(look.seam);
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = rgb(look.base, 12);
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = rgb(look.base, 34);
  ctx.fillRect(x, y, w, 2);
  ctx.fillRect(x, y, 2, h);
  ctx.fillStyle = rgb(look.base, -26);
  ctx.fillRect(x, y + h - 2, w, 2);
  ctx.fillRect(x + w - 2, y, 2, h);
  for (const [rx, ry] of [
    [x + 4, y + 4],
    [x + w - 7, y + 4],
    [x + 4, y + h - 7],
    [x + w - 7, y + h - 7],
  ]) {
    ctx.fillStyle = rgb(look.rivetDark);
    ctx.fillRect(rx, ry, 3, 3);
    ctx.fillStyle = rgb(look.rivetLight);
    ctx.fillRect(rx, ry, 2, 2);
  }
}

/** A yellow-and-black hazard strip along the bottom of plate `p`. */
function hazard(ctx: CanvasRenderingContext2D, p: Panel): void {
  const w = Math.round(Math.min(p.w - 24, 72));
  const x = Math.round(p.x + 12);
  const y = Math.round(p.y + p.h - 18);
  ctx.fillStyle = '#1d1f22';
  ctx.fillRect(x - 1, y - 1, w + 2, 10);
  ctx.fillStyle = '#d8a823';
  // Diagonal bands: each pixel row shifts the 6-on, 6-off pattern by one.
  for (let r = 0; r < 8; r++) {
    for (let s = -12; s < w; s += 12) {
      const x0 = Math.max(0, s + r);
      const x1 = Math.min(w, s + r + 6);
      if (x1 > x0) ctx.fillRect(x + x0, y + r, x1 - x0, 1);
    }
  }
}

/** A small lit window slit (warm light from inside). */
function lamp(ctx: CanvasRenderingContext2D, look: PlateLook, p: Panel): void {
  const x = Math.round(p.x + p.w - 30);
  const y = Math.round(p.y + 14);
  ctx.fillStyle = rgb(look.seam);
  ctx.fillRect(x - 2, y - 2, 18, 10);
  ctx.fillStyle = '#e9a640';
  ctx.fillRect(x, y, 14, 6);
  ctx.fillStyle = '#ffd98a';
  ctx.fillRect(x, y, 14, 2);
}

/** Riveted steel plate (the default, after Dorkmo's concept art), or its rusty
 *  sibling: same plates, different look. */
function makePlateCanvas(look: PlateLook, seed: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = TILE_PX;
  cv.height = TILE_PX;
  const ctx = cv.getContext('2d')!;
  const rand = rng(seed);
  // Seams first: every plate is inset over this, leaving a dark joint.
  ctx.fillStyle = rgb(look.seam);
  ctx.fillRect(0, 0, TILE_PX, TILE_PX);
  const panels = plateLayout(rand);
  const features = panels.map(() => rand());
  panels.forEach((p, i) => {
    const patched = rand() < look.patchChance;
    const shade = (rand() * 2 - 1) * look.spread + (patched ? 14 : 0);
    const base: Rgb = patched ? [look.base[0] - 4, look.base[1] + 2, look.base[2] + 10] : look.base;
    // The plate (wrapping past the tile's right edge for a staggered row).
    ctx.fillStyle = rgb(base, shade);
    wrapRect(ctx, p.x + 2, p.y + 2, p.w - 4, p.h - 4);
    // Bevel: lit top-left, shaded bottom-right.
    ctx.fillStyle = rgb(base, shade + 26);
    wrapRect(ctx, p.x + 2, p.y + 2, p.w - 4, 2);
    wrapRect(ctx, p.x + 2, p.y + 2, 2, p.h - 4);
    ctx.fillStyle = rgb(base, shade - 28);
    wrapRect(ctx, p.x + 2, p.y + p.h - 4, p.w - 4, 2);
    wrapRect(ctx, p.x + p.w - 4, p.y + 2, 2, p.h - 4);
    // Grime: faint speckle.
    for (let k = 0; k < (p.w * p.h) / 220; k++) {
      ctx.fillStyle = rgb(base, shade - 22 - rand() * 18, 0.35);
      wrapRect(ctx, p.x + 4 + rand() * (p.w - 8), p.y + 4 + rand() * (p.h - 8), 1 + Math.floor(rand() * 2), 1);
    }
    // Rivets round the edge.
    const inset = 6;
    const wrapX = (x: number) => ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const drawRivets = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(2, Math.round(len / 16));
      for (let k = 0; k <= n; k++) {
        const x = wrapX(Math.round(x0 + ((x1 - x0) * k) / n));
        const y = Math.round(y0 + ((y1 - y0) * k) / n);
        ctx.fillStyle = rgb(look.rivetDark);
        ctx.fillRect(x, y, 3, 3);
        ctx.fillStyle = rgb(look.rivetLight);
        ctx.fillRect(x, y, 2, 2);
      }
    };
    drawRivets(p.x + inset, p.y + inset, p.x + p.w - inset - 3, p.y + inset);
    drawRivets(p.x + inset, p.y + p.h - inset - 3, p.x + p.w - inset - 3, p.y + p.h - inset - 3);
    drawRivets(p.x + inset, p.y + inset + 16, p.x + inset, p.y + p.h - inset - 19);
    drawRivets(p.x + p.w - inset - 3, p.y + inset + 16, p.x + p.w - inset - 3, p.y + p.h - inset - 19);
    // One feature on some plates: a raised hatch, a vent, a hazard strip, a lamp.
    const f = features[i];
    const inTile = p.x + p.w <= TILE_PX; // features never straddle the wrap
    if (inTile) {
      if (f < 0.18) hatch(ctx, look, p, rand);
      else if (f < 0.3) vent(ctx, look, p, rand);
      else if (f < 0.36 && p.w >= PX_PER_M * 1.5) hazard(ctx, p);
      else if (f < 0.42) lamp(ctx, look, p);
    }
    // Rust gathers at the edges and rivets.
    if (rand() < look.rustChance) {
      const blotches = 1 + Math.floor(rand() * (1 + look.rustSize * 2));
      for (let k = 0; k < blotches; k++) {
        const edge = rand() < 0.5;
        const cx = p.x + (edge ? (rand() < 0.5 ? 8 : p.w - 8) : 8 + rand() * (p.w - 16));
        const cy = p.y + (edge ? 8 + rand() * (p.h - 16) : rand() < 0.5 ? 8 : p.h - 8);
        rustBlotch(ctx, rand, cx, cy, look.rustSize);
      }
    }
  });
  return cv;
}

/** White thermal blankets (the space-station look): quilted cloth panels,
 *  stitched, strapped, with a few aged tan patches. */
function makeBlanketCanvas(seed: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = TILE_PX;
  cv.height = TILE_PX;
  const ctx = cv.getContext('2d')!;
  const rand = rng(seed);
  const seam: Rgb = [128, 132, 128];
  ctx.fillStyle = rgb(seam);
  ctx.fillRect(0, 0, TILE_PX, TILE_PX);
  for (const p of plateLayout(rand)) {
    const aged = rand() < 0.18;
    const base: Rgb = aged ? [214, 202, 176] : [230, 232, 226];
    const shade = (rand() * 2 - 1) * 5;
    ctx.fillStyle = rgb(base, shade);
    wrapRect(ctx, p.x + 2, p.y + 2, p.w - 4, p.h - 4);
    // Quilting: soft puffs between stitch lines every quarter metre.
    const q = PX_PER_M / 4;
    for (let sx = p.x + 2; sx < p.x + p.w - 2; sx += q) {
      for (let sy = p.y + 2; sy < p.y + p.h - 2; sy += q) {
        ctx.fillStyle = rgb(base, shade + 8, 0.7);
        wrapRect(ctx, sx + 3, sy + 3, q - 8, 3);
        ctx.fillStyle = rgb(base, shade - 16, 0.55);
        wrapRect(ctx, sx + 3, sy + q - 4, q - 6, 2);
      }
    }
    // Stitch lines.
    ctx.fillStyle = rgb(base, -38, 0.6);
    for (let sx = p.x + q; sx < p.x + p.w - 4; sx += q) {
      for (let sy = p.y + 4; sy < p.y + p.h - 4; sy += 4) wrapRect(ctx, Math.round(sx), sy, 1, 2);
    }
    for (let sy = p.y + q; sy < p.y + p.h - 4; sy += q) {
      for (let sx = p.x + 4; sx < p.x + p.w - 4; sx += 4) wrapRect(ctx, sx, Math.round(sy), 2, 1);
    }
    // A strap across some panels, with its buckle.
    if (rand() < 0.3) {
      const sx = Math.round(p.x + p.w * (0.3 + rand() * 0.4));
      ctx.fillStyle = '#8e938f';
      wrapRect(ctx, sx, p.y + 2, 6, p.h - 4);
      ctx.fillStyle = '#5b605d';
      wrapRect(ctx, sx - 1, Math.round(p.y + p.h / 2 - 4), 8, 8);
    }
    // A small grey pad (a handhold mount or a grapple fixture).
    if (rand() < 0.22) {
      const px = Math.round(p.x + 10 + rand() * (p.w - 30));
      const py = Math.round(p.y + 10 + rand() * (p.h - 30));
      ctx.fillStyle = '#6c716e';
      wrapRect(ctx, px, py, 8, 6);
      ctx.fillStyle = '#9da29e';
      wrapRect(ctx, px, py, 8, 2);
    }
  }
  return cv;
}

const RIVETED_LOOK: PlateLook = {
  base: [146, 156, 166],
  spread: 7,
  seam: [44, 50, 58],
  rivetLight: [210, 218, 224],
  rivetDark: [62, 70, 78],
  rustChance: 0.4,
  rustSize: 0.6,
  patchChance: 0.1,
};

const RUSTY_LOOK: PlateLook = {
  base: [128, 126, 122],
  spread: 10,
  seam: [44, 40, 36],
  rivetLight: [190, 168, 140],
  rivetDark: [70, 52, 40],
  rustChance: 0.95,
  rustSize: 1.6,
  patchChance: 0.18,
};

// ── shared texture cache (never disposed with a shell) ──────────────────────
const canvasCache = new Map<HullSkinId, HTMLCanvasElement>();
const texCache = new Map<HullSkinId, THREE.Texture>();

/** The skin's tile art (cached), or null for `plain`. */
export function hullSkinCanvas(id: HullSkinId): HTMLCanvasElement | null {
  if (id === 'plain') return null;
  const cached = canvasCache.get(id);
  if (cached) return cached;
  let cv: HTMLCanvasElement;
  switch (id) {
    case 'riveted':
      cv = makePlateCanvas(RIVETED_LOOK, 0x5f3a11);
      break;
    case 'rusty':
      cv = makePlateCanvas(RUSTY_LOOK, 0x2c71d4);
      break;
    case 'white':
      cv = makeBlanketCanvas(0x7a0e33);
      break;
  }
  canvasCache.set(id, cv);
  return cv;
}

function texFor(id: HullSkinId): THREE.Texture | null {
  const cached = texCache.get(id);
  if (cached) return cached;
  const cv = hullSkinCanvas(id);
  if (!cv) return null;
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / TILE_M, 1 / TILE_M); // UVs are metres
  // Crisp pixels up close; mip-mapped from the station view, where a module
  // is a few hundred pixels across and nearest sampling would shimmer.
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(id, tex);
  return tex;
}

/**
 * Resolve a skin to what the shell paints with, or `null` for `plain` (the
 * shell keeps its flat colours).
 */
export function resolveHullSkin(id: HullSkinId): HullSkinSpec | null {
  const map = texFor(id);
  if (!map) return null;
  switch (id) {
    case 'riveted':
      return {
        map,
        tint: { roof: 0xffffff, wall: 0xe4e8ec, basement: 0xb4bac2 },
        roughness: 0.72,
        metalness: 0.12,
        edge: 0x262c33,
        frame: 0x58626d,
        glow: 0.3,
      };
    case 'rusty':
      return {
        map,
        tint: { roof: 0xffffff, wall: 0xe6e2de, basement: 0xb6b0aa },
        roughness: 0.85,
        metalness: 0.1,
        edge: 0x2a241f,
        frame: 0x5e5650,
        glow: 0.3,
      };
    case 'white':
      return {
        map,
        tint: { roof: 0xffffff, wall: 0xe8e8e6, basement: 0xc2c4c0 },
        roughness: 0.92,
        metalness: 0.02,
        edge: 0x6e736f,
        frame: 0x8c918d,
        glow: 0.22,
      };
    default:
      return null;
  }
}
