/**
 * 🎨 The painted steel a module under construction is made of: one picture
 * with a patch for each kind of surface, after Dorkmo's four pictures
 * (2026-12-22): grey riveted steel with dark seams and rust, tan insulation,
 * copper pipes, floor grating. Under them is the gold foil of the fuel tanks
 * outside, after the three pictures of issue 500, and the solar panels', after
 * three more (2026-12-24). ⚗️ A tank for hydrogen is in silver, one for oxygen
 * in blue, 💧 one for water in the green of the sea, 🌫️ and one for CO₂ in violet.
 * moduleBuildView.ts, hullTankShapes.ts and hullPanelShapes.ts map their pieces
 * onto the patches, so the whole site is one material.
 *
 * Painted once, the same on every client (its own seeded noise).
 */

import * as THREE from 'three';
import { TANK_COLOR, type HullTankKind } from './hullTank';

/** The painted picture's size, pixels. */
const WIDE = 1024;
const HIGH = 4096;

/** A patch: left, top, width, height in pixels. */
type Patch = readonly [number, number, number, number];

/** Every patch keeps clear of its neighbours by this much, so that a small
 *  picture on screen doesn't bleed one into the next. */
const GUTTER = 4;

export const PATCHES = {
  beam: [0, 0, 512, 64],
  beamSide: [0, 64, 512, 64],
  beamEnd: [512, 0, 64, 64],
  steel: [576, 0, 64, 64],
  dark: [640, 0, 64, 64],
  bolt: [704, 0, 64, 64],
  copper: [768, 0, 256, 32],
  greyPipe: [768, 32, 256, 32],
  red: [768, 64, 128, 32],
  black: [768, 96, 128, 32],
  bellows: [512, 64, 256, 64],
  plate: [0, 128, 256, 256],
  plateVent: [256, 128, 256, 256],
  wide: [512, 128, 512, 256],
  widePatched: [0, 384, 512, 256],
  tan0: [512, 384, 256, 256],
  tan1: [768, 384, 256, 256],
  grate: [0, 640, 256, 256],
  inside: [256, 640, 256, 256],
  door: [512, 640, 192, 288],
  gauges: [704, 640, 256, 192],
  hatch: [704, 832, 192, 192],
  screens: [896, 832, 128, 192],
  vent: [0, 896, 128, 128],
  // The gold of the fuel tanks. Foil goes on round a tank from one patch to
  // the next without a seam.
  foil: [0, 1024, 512, 256],
  foilSmooth: [512, 1024, 512, 256],
  pleats: [0, 1280, 512, 256],
  goldEnd: [512, 1280, 256, 256],
  goldStrap: [768, 1280, 256, 64],
  steelStrap: [768, 1344, 256, 64],
  label: [768, 1408, 128, 64],
  brass: [896, 1408, 64, 64],
  brassBolt: [960, 1408, 64, 64],
  fuelPipe: [768, 1472, 256, 32],
  // The solar panels: a field of eight cells by four, and six metres of a
  // wing's sheet, with pale lines between its cells and with orange ones.
  cells: [0, 1536, 512, 256],
  sheet: [512, 1536, 512, 256],
  sheetGold: [0, 1792, 512, 256],
  goldRail: [512, 1792, 64, 256],
  darkRail: [576, 1792, 256, 64],
  steelLight: [576, 1856, 64, 64],
  gusset: [640, 1856, 64, 64],
  pale: [704, 1856, 64, 64],
  boom: [768, 1856, 64, 64],
  // The foil again, ⚗️ for tanks for hydrogen and for oxygen alone, 💧 for water
  // 🌫️ and for CO₂.
  silver: [0, 2048, 512, 256],
  silverSmooth: [512, 2048, 512, 256],
  silverPleats: [0, 2304, 512, 256],
  silverEnd: [512, 2304, 256, 256],
  labelH2: [768, 2304, 128, 64],
  labelO2: [896, 2304, 128, 64],
  blue: [0, 2560, 512, 256],
  blueSmooth: [512, 2560, 512, 256],
  bluePleats: [0, 2816, 512, 256],
  blueEnd: [512, 2816, 256, 256],
  labelH2O: [768, 2816, 128, 64],
  labelCO2: [896, 2816, 128, 64],
  green: [0, 3072, 512, 256],
  greenSmooth: [512, 3072, 512, 256],
  greenPleats: [0, 3328, 512, 256],
  greenEnd: [512, 3328, 256, 256],
  violet: [0, 3584, 512, 256],
  violetSmooth: [512, 3584, 512, 256],
  violetPleats: [0, 3840, 512, 256],
  violetEnd: [512, 3840, 256, 256],
} as const satisfies Record<string, Patch>;

export type PatchName = keyof typeof PATCHES;

/** What a tank is covered with: its foil on a fat one and pulled tight round a
 *  thin one, the ends of each, and the label on its straps. */
export interface TankSkin {
  foil: PatchName;
  smooth: PatchName;
  pleats: PatchName;
  end: PatchName;
  label: PatchName;
}

export const TANK_SKINS: Record<HullTankKind, TankSkin> = {
  fuel: { foil: 'foil', smooth: 'foilSmooth', pleats: 'pleats', end: 'goldEnd', label: 'label' },
  hydrogen: { foil: 'silver', smooth: 'silverSmooth', pleats: 'silverPleats', end: 'silverEnd', label: 'labelH2' },
  oxygen: { foil: 'blue', smooth: 'blueSmooth', pleats: 'bluePleats', end: 'blueEnd', label: 'labelO2' },
  water: { foil: 'green', smooth: 'greenSmooth', pleats: 'greenPleats', end: 'greenEnd', label: 'labelH2O' },
  co2: { foil: 'violet', smooth: 'violetSmooth', pleats: 'violetPleats', end: 'violetEnd', label: 'labelCO2' },
};

/** Where (u, v), each 0 to 1 over a patch from its bottom left, is in the
 *  whole picture. */
export function onPatch(name: PatchName, u: number, v: number): [number, number] {
  const [x, y, w, h] = PATCHES[name];
  return [
    (x + GUTTER / 2 + u * (w - GUTTER)) / WIDE,
    1 - (y + GUTTER / 2 + (1 - v) * (h - GUTTER)) / HIGH,
  ];
}

const INK = '#1b222a';
const STEEL = '#8d979e';
const STEEL_LIGHT = '#a8b2b8';
const STEEL_DARK = '#65717a';
const GROOVE = '#46515a';
const RUST = ['#a35f37', '#8c4d2b', '#b9774a'];

/** Small repeatable noise (mulberry32). */
function noise(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;

/** A steel surface: flat grey with a few lighter and darker brush marks. */
function steel(ctx: Ctx, [x, y, w, h]: Patch, rnd: () => number, base = STEEL): void {
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  const marks = Math.round((w * h) / 900);
  for (let i = 0; i < marks; i++) {
    ctx.globalAlpha = 0.16 + rnd() * 0.2;
    ctx.fillStyle = rnd() < 0.55 ? STEEL_LIGHT : STEEL_DARK;
    const mw = 6 + rnd() * w * 0.16;
    ctx.fillRect(x + rnd() * (w - mw), y + rnd() * h, mw, 2 + rnd() * h * 0.05);
  }
  ctx.globalAlpha = 1;
}

/** Rust: a ragged patch, running down in streaks on a plate. */
function rust(ctx: Ctx, [x, y, w, h]: Patch, rnd: () => number, spots: number, streaks: boolean): void {
  for (let i = 0; i < spots; i++) {
    const wide = 14 + rnd() * 34;
    const cx = x + 8 + rnd() * (w - wide - 16);
    const cy = y + 8 + rnd() * h * 0.7;
    ctx.fillStyle = RUST[Math.floor(rnd() * RUST.length)];
    for (let k = 0; k < 9; k++) {
      ctx.globalAlpha = 0.22 + rnd() * 0.4;
      const bw = 3 + rnd() * wide * 0.35;
      const bx = cx + rnd() * (wide - bw);
      const down = streaks ? 6 + rnd() * 40 : 4 + rnd() * h * 0.35;
      const by = cy + rnd() * 6;
      ctx.fillRect(bx, by, bw, Math.min(down, y + h - by - 6));
    }
  }
  ctx.globalAlpha = 1;
}

function outline(ctx: Ctx, [x, y, w, h]: Patch, thick: number, color = INK): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = thick;
  ctx.strokeRect(x + thick / 2, y + thick / 2, w - thick, h - thick);
}

function rivet(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = STEEL_LIGHT;
  ctx.beginPath();
  ctx.arc(x - r * 0.12, y - r * 0.12, r * 0.62, 0, Math.PI * 2);
  ctx.fill();
}

/** Rivets round the edge of a plate. */
function rivets(ctx: Ctx, [x, y, w, h]: Patch, across: number, up: number, inset: number, r: number): void {
  for (let i = 0; i < across; i++) {
    const px = x + inset + (i * (w - 2 * inset)) / (across - 1);
    rivet(ctx, px, y + inset, r);
    rivet(ctx, px, y + h - inset, r);
  }
  for (let i = 1; i < up - 1; i++) {
    const py = y + inset + (i * (h - 2 * inset)) / (up - 1);
    rivet(ctx, x + inset, py, r);
    rivet(ctx, x + w - inset, py, r);
  }
}

function panel(ctx: Ctx, p: Patch, fill: string, thick = 4): void {
  ctx.fillStyle = fill;
  ctx.fillRect(...p);
  outline(ctx, p, thick);
}

/** A round porthole or knob. */
function disc(ctx: Ctx, x: number, y: number, r: number, fill: string, ink = 4): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = ink;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function paint(ctx: Ctx): void {
  const rnd = noise(20261222);
  const p = PATCHES;

  // Beams: rivets at the ends, a sunk web along the sides.
  for (const [patch, web] of [[p.beam, false], [p.beamSide, true]] as const) {
    const [x, y, w, h] = patch;
    steel(ctx, patch, rnd, web ? STEEL_DARK : STEEL_LIGHT);
    rust(ctx, patch, rnd, 5, false);
    if (web) {
      ctx.fillStyle = GROOVE;
      ctx.fillRect(x + 54, y + 18, w - 108, h - 36);
      outline(ctx, [x + 54, y + 18, w - 108, h - 36], 4);
    } else {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#c4cccf';
      ctx.fillRect(x, y + 8, w, 6);
      ctx.globalAlpha = 1;
    }
    outline(ctx, patch, 7);
    ctx.fillStyle = INK;
    for (const cut of [44, w - 47]) ctx.fillRect(x + cut, y, 3, h);
    for (const at of [22, w - 22]) {
      rivet(ctx, x + at, y + 20, 7);
      rivet(ctx, x + at, y + h - 20, 7);
    }
  }
  // Its end: a hollow square.
  steel(ctx, p.beamEnd, rnd, STEEL_LIGHT);
  ctx.fillStyle = '#12171c';
  ctx.fillRect(p.beamEnd[0] + 17, p.beamEnd[1] + 17, 30, 30);
  outline(ctx, p.beamEnd, 6);

  steel(ctx, p.steel, rnd);
  steel(ctx, p.dark, rnd, '#39434c');
  steel(ctx, p.bolt, rnd, STEEL_LIGHT);
  ctx.fillStyle = INK;
  ctx.fillRect(p.bolt[0], p.bolt[1], 64, 6);
  ctx.fillRect(p.bolt[0], p.bolt[1] + 58, 64, 6);
  rivet(ctx, p.bolt[0] + 32, p.bolt[1] + 32, 10);

  // Pipes and cables: a dark edge, a shine along the top.
  const tube = ([x, y, w, h]: Patch, dark: string, mid: string, shine: string, clamps: number) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, dark);
    g.addColorStop(0.3, mid);
    g.addColorStop(0.45, shine);
    g.addColorStop(0.6, mid);
    g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < clamps; i++) {
      const cx = x + ((i + 0.5) * w) / clamps;
      ctx.fillStyle = INK;
      ctx.fillRect(cx - 7, y, 14, h);
      ctx.fillStyle = STEEL_LIGHT;
      ctx.fillRect(cx - 4, y, 8, h);
    }
  };
  tube(p.copper, '#6b3218', '#b9653a', '#e7996a', 2);
  tube(p.fuelPipe, '#5e2c17', '#ad5f3a', '#e7a077', 0);
  tube(p.greyPipe, '#434d55', '#8d979e', '#c3cbcf', 2);
  tube(p.red, '#5d2412', '#a5502c', '#c9703f', 0);
  tube(p.black, '#14191e', '#39424a', '#59646d', 0);
  // Bellows: dark ribs, one of them copper.
  {
    const [x, y, w, h] = p.bellows;
    for (let i = 0; i < 8; i++) {
      const g = ctx.createLinearGradient(0, y + (i * h) / 8, 0, y + ((i + 1) * h) / 8);
      g.addColorStop(0, '#14181c');
      g.addColorStop(0.5, i === 5 ? '#a5602f' : '#59626a');
      g.addColorStop(1, '#14181c');
      ctx.fillStyle = g;
      ctx.fillRect(x, y + (i * h) / 8, w, h / 8);
    }
  }

  // Hull plates, single and double, with rust running down them.
  for (const [patch, spots, across] of [[p.plate, 2, 5], [p.plateVent, 2, 5], [p.wide, 3, 9], [p.widePatched, 3, 9]] as const) {
    const [x, y, w, h] = patch;
    steel(ctx, patch, rnd, across === 5 ? STEEL : '#96a0a6');
    rust(ctx, patch, rnd, spots, true);
    if (patch === p.wide) {
      ctx.fillStyle = INK;
      ctx.fillRect(x + w / 2 - 2, y, 4, h);
    }
    if (patch === p.plateVent) {
      const vent: Patch = [x + 150, y + 60, 70, 84];
      panel(ctx, vent, STEEL_DARK);
      ctx.fillStyle = INK;
      for (let k = 0; k < 4; k++) ctx.fillRect(vent[0] + 12, vent[1] + 14 + k * 17, 46, 7);
    }
    if (patch === p.widePatched) {
      const patchOn: Patch = [x + 300, y + 70, 130, 96];
      panel(ctx, patchOn, STEEL_LIGHT);
      rivets(ctx, patchOn, 3, 2, 15, 6);
    }
    outline(ctx, patch, 7);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#ccd3d6';
    ctx.fillRect(x + 9, y + 9, w - 18, 4);
    ctx.globalAlpha = 1;
    rivets(ctx, patch, across, 5, 24, 7);
  }

  // Insulation: tan, creased and torn-edged.
  [p.tan0, p.tan1].forEach((patch) => {
    const [x, y, w, h] = patch;
    ctx.fillStyle = '#c0934f';
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 60; i++) {
      ctx.globalAlpha = 0.25 + rnd() * 0.3;
      ctx.fillStyle = rnd() < 0.5 ? '#dcb673' : '#94692f';
      const r = 8 + rnd() * 26;
      ctx.beginPath();
      ctx.ellipse(x + r + rnd() * (w - 2 * r), y + r + rnd() * (h - 2 * r), r, r * (0.25 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#6f4d22';
    ctx.lineWidth = 3;
    for (let i = 0; i < 9; i++) {
      let px = x + rnd() * w;
      let py = y + rnd() * h;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let k = 0; k < 3; k++) {
        px = Math.min(x + w - 4, Math.max(x + 4, px + (rnd() - 0.5) * 70));
        py = Math.min(y + h - 4, Math.max(y + 4, py + (rnd() - 0.5) * 50));
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    outline(ctx, patch, 6, '#4a3417');
  });

  // Floor grating: a frame and bars, and nothing between them.
  {
    const [x, y, w, h] = p.grate;
    ctx.clearRect(x, y, w, h);
    ctx.fillStyle = '#79848b';
    const cols = 12;
    const rows = 9;
    for (let i = 0; i <= cols; i++) ctx.fillRect(x + (i * (w - 7)) / cols, y, 7, h);
    for (let i = 0; i <= rows; i++) ctx.fillRect(x, y + (i * (h - 8)) / rows, w, 8);
    outline(ctx, p.grate, 16, STEEL_LIGHT);
    outline(ctx, p.grate, 5);
    outline(ctx, [x + 14, y + 14, w - 28, h - 28], 3);
  }

  // The side door, with its porthole and handle.
  {
    const [x, y, w, h] = p.door;
    steel(ctx, p.door, rnd, STEEL_LIGHT);
    outline(ctx, p.door, 7);
    const leaf: Patch = [x + 24, y + 24, w - 48, h - 40];
    steel(ctx, leaf, rnd);
    rust(ctx, [leaf[0], leaf[1] + leaf[3] * 0.6, leaf[2], leaf[3] * 0.4], rnd, 3, true);
    outline(ctx, leaf, 6);
    ctx.fillStyle = INK;
    ctx.fillRect(x + w / 2 - 2, leaf[1], 4, leaf[3]);
    disc(ctx, x + w / 2 - 14, y + 92, 33, STEEL_LIGHT, 5);
    disc(ctx, x + w / 2 - 14, y + 92, 21, '#4fa3c4', 4);
    ctx.fillStyle = '#c9ecf6';
    ctx.fillRect(x + w / 2 - 26, y + 80, 9, 16);
    panel(ctx, [x + w - 58, y + 130, 14, 34], STEEL_DARK, 3);
  }

  // Inside: panelled walls, with a pipe tray along the bottom.
  {
    const [x, y, w, h] = p.inside;
    steel(ctx, p.inside, rnd, '#566169');
    for (const [px, py, pw, ph] of [[14, 14, 110, 100], [136, 14, 106, 46], [136, 72, 106, 42], [14, 128, 228, 60]]) {
      steel(ctx, [x + px, y + py, pw, ph], rnd, '#5f6b73');
      outline(ctx, [x + px, y + py, pw, ph], 3, '#262e36');
    }
    ctx.fillStyle = '#7a4a2c';
    ctx.fillRect(x, y + 206, w, 14);
    ctx.fillStyle = '#434d55';
    ctx.fillRect(x, y + 226, w, 12);
    ctx.fillStyle = '#5fd38a';
    ctx.fillRect(x + 150, y + 26, 16, 10);
    ctx.fillStyle = '#d98b3f';
    ctx.fillRect(x + 174, y + 26, 10, 10);
    outline(ctx, [x, y, w, h], 4);
  }

  // An equipment box's face: a gauge glass, a plate and a label.
  {
    const [x, y] = p.gauges;
    steel(ctx, p.gauges, rnd, STEEL_LIGHT);
    rust(ctx, p.gauges, rnd, 2, true);
    outline(ctx, p.gauges, 7);
    rivets(ctx, p.gauges, 3, 2, 20, 6);
    panel(ctx, [x + 44, y + 52, 74, 78], STEEL_DARK, 5);
    panel(ctx, [x + 56, y + 64, 50, 54], '#b9ced6', 4);
    ctx.fillStyle = '#e7f4f8';
    ctx.fillRect(x + 62, y + 70, 12, 26);
    panel(ctx, [x + 150, y + 104, 70, 34], '#c08a4c', 4);
    ctx.fillStyle = '#5a3a18';
    for (let k = 0; k < 3; k++) ctx.fillRect(x + 160, y + 112 + k * 8, 44, 3);
    ctx.save();
    ctx.translate(x + 184, y + 68);
    ctx.rotate(Math.PI / 4);
    panel(ctx, [-15, -15, 30, 30], '#c96a43', 4);
    ctx.restore();
  }
  // A cover plate, small screens, a vent.
  steel(ctx, p.hatch, rnd, STEEL_LIGHT);
  rust(ctx, p.hatch, rnd, 2, true);
  outline(ctx, p.hatch, 7);
  rivets(ctx, p.hatch, 2, 2, 24, 8);
  steel(ctx, p.screens, rnd, STEEL_LIGHT);
  outline(ctx, p.screens, 6);
  panel(ctx, [p.screens[0] + 26, p.screens[1] + 24, 76, 70], '#6fd0e6', 5);
  panel(ctx, [p.screens[0] + 26, p.screens[1] + 108, 76, 40], '#d07a3a', 5);
  rivet(ctx, p.screens[0] + 40, p.screens[1] + 168, 6);
  rivet(ctx, p.screens[0] + 88, p.screens[1] + 168, 6);
  steel(ctx, p.vent, rnd, STEEL);
  outline(ctx, p.vent, 6);
  ctx.fillStyle = INK;
  for (let k = 0; k < 4; k++) ctx.fillRect(p.vent[0] + 22, p.vent[1] + 24 + k * 22, 84, 10);

  paintTanks(ctx);
  paintSolar(ctx);
}

// ── Foil ─────────────────────────────────────────────────────────────────────

/** A foil's color, and what light and dark there is on it. */
interface Foil {
  base: string;
  light: string;
  dark: string;
  deep: string;
  shine: string;
  ink: string;
}

const GOLD_INK = '#36200d';
const FOILS: Record<HullTankKind, Foil> = {
  fuel: { base: TANK_COLOR.fuel, light: '#e4b652', dark: '#a8742c', deep: '#7a5022', shine: '#fbdf86', ink: GOLD_INK },
  hydrogen: { base: TANK_COLOR.hydrogen, light: '#cfd7dd', dark: '#8a949f', deep: '#5f6973', shine: '#fafdff', ink: '#1d242c' },
  oxygen: { base: TANK_COLOR.oxygen, light: '#86b8df', dark: '#4376a5', deep: '#2c527a', shine: '#d2ecfb', ink: '#10233a' },
  water: { base: TANK_COLOR.water, light: '#6fc7ba', dark: '#2d7a74', deep: '#1c5552', shine: '#d3f7ee', ink: '#0c2b2b' },
  co2: { base: TANK_COLOR.co2, light: '#b5a0d6', dark: '#6b5692', deep: '#4a3a69', shine: '#ebe1fb', ink: '#1f172e' },
};

type Point = readonly [number, number];

function fillPolygon(ctx: Ctx, points: readonly Point[], color: string, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

function line(ctx: Ctx, points: readonly Point[], color: string, width: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Paint a patch that goes on from its right edge at its left one: `draw`
 *  hands out its shapes, and what reaches past an edge comes in at the other. */
function goingRound(ctx: Ctx, [x, y, w, h]: Patch, shapes: ReadonlyArray<(ctx: Ctx) => void>): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const round = w - GUTTER;
  for (const shape of shapes) {
    for (const turn of [-1, 0, 1]) {
      ctx.save();
      ctx.translate(x + turn * round, y);
      shape(ctx);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** How one layer of crumpled foil lies: that many facets round the patch and
 *  that many up it, one row slanting this way and the next that way by so many
 *  of them, and how `strong` it shows. */
interface Crumple {
  round: number;
  up: number;
  slant: number;
  strong: number;
}

/** Crumpled foil: the points of a lattice, each knocked out of its place and up
 *  or down a little, and the facets between them light or dark as they face. */
function crumpled([, , w, h]: Patch, { base, light, dark, deep, shine }: Foil, { round, up, slant, strong }: Crumple, rnd: () => number): Array<(ctx: Ctx) => void> {
  const [cw, ch] = [(w - GUTTER) / round, h / up];
  const knocked = Array.from({ length: up + 1 }, () => Array.from({ length: round }, () => [(rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.9, rnd()]));
  const point = (i: number, k: number) => {
    const [x, y, z] = knocked[k][i % round];
    return [(i + x + (k % 2) * slant) * cw, (k + y) * ch, z] as const;
  };
  const shapes: Array<(ctx: Ctx) => void> = [];
  for (let k = 0; k < up; k++) {
    for (let i = 0; i < round; i++) {
      for (const [a, b, c] of [[point(i, k), point(i + 1, k), point(i, k + 1)], [point(i + 1, k), point(i + 1, k + 1), point(i, k + 1)]]) {
        const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const area = ux * vy - uy * vx || 1;
        // How steeply it rises towards the light, which comes over a corner.
        const lit = ((uz * vy - vz * uy) * cw * 0.6 - (ux * vz - vx * uz) * ch * 0.8) / area;
        const [color, alpha] = lit > 0.62 ? [shine, 0.95] : lit > 0.2 ? [light, 0.8] : lit < -0.8 ? [deep, 0.6] : lit < -0.35 ? [dark, 0.7] : [base, 0];
        if (alpha > 0) shapes.push((ctx) => fillPolygon(ctx, [a, b, c].map(([x, y]): Point => [x, y]), color, alpha * strong));
      }
    }
  }
  return shapes;
}

/** Where the light catches a fold, or where one is in the dark: a bent streak
 *  that starts and ends in a point, `thick` at its widest. */
function streak([x, y]: Point, way: number, long: number, thick: number, color: string, alpha: number, rnd: () => number): (ctx: Ctx) => void {
  const BENDS = 3 + Math.floor(rnd() * 2);
  const spine: Point[] = [];
  let [px, py] = [x - (Math.cos(way) * long) / 2, y - (Math.sin(way) * long) / 2];
  const first = rnd() < 0.5 ? 1 : -1;
  for (let i = 0; i <= BENDS; i++) {
    spine.push([px, py]);
    const turn = way + (i % 2 === 0 ? first : -first) * (0.25 + rnd() * 0.55);
    const step = (long / BENDS) * (0.7 + rnd() * 0.6);
    px += Math.cos(turn) * step;
    py += Math.sin(turn) * step;
  }
  const beside = (side: number): Point[] => spine.map(([sx, sy], i) => {
    const out = side * thick * Math.sin((Math.PI * i) / BENDS) * (0.2 + rnd() * 0.6);
    return [sx - Math.sin(way) * out, sy + Math.cos(way) * out];
  });
  const points = [...beside(1), ...beside(-1).reverse()];
  return (ctx) => fillPolygon(ctx, points, color, alpha);
}

const allOf = (color: string) => (ctx: Ctx) => {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);
};

function paintFoil(ctx: Ctx, kind: HullTankKind, rnd: () => number): void {
  const color = FOILS[kind];
  const { base, light, dark, deep, shine, ink } = color;
  const [wrapped, smooth, pleats, end] = (['foil', 'smooth', 'pleats', 'end'] as const).map((part): Patch => PATCHES[TANK_SKINS[kind][part]]);

  // Foil as it is wrapped round a fat tank, crumpled, and pulled tight round
  // a thin one. The left and right of the patch go round the tank.
  for (const patch of [wrapped, smooth]) {
    const [, , w, h] = patch;
    const shapes = [
      allOf(base),
      ...crumpled(patch, color, { round: 6, up: 3, slant: 0.5, strong: 0.5 }, rnd),
    ];
    // Folds run along the tank more than round it.
    const fold = (count: number, long: number, thick: number, color: string, alpha: number) => {
      for (let i = 0; i < count; i++) {
        const way = Math.PI / 2 + (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.75);
        shapes.push(streak([rnd() * w, h * (0.08 + rnd() * 0.84)], way, long * (0.6 + rnd() * 0.8), thick * (0.6 + rnd() * 0.8), color, alpha, rnd));
      }
    };
    fold(16, 130, 34, dark, 0.6);
    fold(9, 100, 20, deep, 0.5);
    fold(20, 130, 30, light, 0.8);
    fold(17, 110, 15, shine, 0.95);
    // The next length of foil begins at a pulled-in seam: two on a thin tank.
    shapes.push((c) => {
      for (const [from, to] of [[0, 26], [h, h - 26]]) {
        const g = c.createLinearGradient(0, from, 0, to);
        g.addColorStop(0, `${ink}99`);
        g.addColorStop(1, `${ink}00`);
        c.fillStyle = g;
        c.fillRect(0, Math.min(from, to), w, 26);
      }
      c.fillStyle = ink;
      for (const y of patch === wrapped ? [0, h - 5] : [0, h - 5, 14, h - 17]) c.fillRect(0, y, w, patch === wrapped ? 5 : 3);
    });
    goingRound(ctx, patch, shapes);
  }

  // The end of a fat tank, from its last strap at the bottom to the flange at
  // the top: the foil is gathered there, in pleats.
  {
    const [, , w, h] = pleats;
    const shapes = [allOf(base), ...crumpled(pleats, color, { round: 12, up: 3, slant: 0.2, strong: 0.7 }, rnd)];
    const PLEATS = 11;
    for (let i = 0; i < PLEATS; i++) {
      const x = ((i + 0.2 + rnd() * 0.6) * w) / PLEATS;
      const long = h * (0.35 + rnd() * 0.5);
      const lean = (rnd() - 0.5) * 26;
      const at = (t: number, off = 0): Point => [x + lean * t + off + Math.sin(t * 5 + i) * 3, long * t];
      const down = [0, 0.25, 0.5, 0.75, 1];
      const wide = 11 + rnd() * 12;
      const side = (s: number): Point[] => [...down.map((t) => at(t)), ...[...down].reverse().map((t) => at(t, s * wide * Math.sin(Math.PI * (0.25 + 0.75 * t))))];
      shapes.push((c) => {
        fillPolygon(c, side(-1), deep, 0.7);
        fillPolygon(c, side(1), rnd() < 0.6 ? shine : light, 0.9);
        line(c, down.map((t) => at(t)), ink, 3, 0.85);
      });
    }
    goingRound(ctx, pleats, shapes);
  }

  // The end of a thin one: smooth, riveted on, with a seam round it.
  {
    const [, , w, h] = end;
    const shapes = [allOf(base), ...crumpled(end, color, { round: 3, up: 5, slant: 0.6, strong: 0.5 }, rnd)];
    shapes.push((c) => {
      c.fillStyle = ink;
      c.fillRect(0, h * 0.52, w, 4);
      c.fillRect(0, h * 0.52 + 10, w, 3);
      for (let k = 0; k < 8; k++) {
        c.beginPath();
        c.arc(((k + 0.5) * w) / 8, h * 0.52 + 26, 4, 0, Math.PI * 2);
        c.fill();
      }
    });
    goingRound(ctx, end, shapes);
  }
}

function paintTanks(ctx: Ctx): void {
  const rnd = noise(500);
  const p = PATCHES;
  paintFoil(ctx, 'fuel', rnd);

  // Straps, with the light along them; a dark edge against the foil.
  const strap = ([x, y, w, h]: Patch, dark: string, base: string, light: string) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, dark);
    g.addColorStop(0.2, base);
    g.addColorStop(0.42, light);
    g.addColorStop(0.6, base);
    g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 9; i++) {
      ctx.globalAlpha = 0.25 + rnd() * 0.25;
      ctx.fillStyle = rnd() < 0.5 ? light : dark;
      ctx.fillRect(x + rnd() * (w - 40), y + 8 + rnd() * (h - 22), 14 + rnd() * 26, 4 + rnd() * 6);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, w, 7);
    ctx.fillRect(x, y + h - 7, w, 7);
  };
  strap(p.goldStrap, '#5b4026', '#9c7848', '#e2c791');
  strap(p.steelStrap, '#4b545c', STEEL, '#bcc5ca');
  /** What is in the tank, on a steel strap. A figure in it is a small one. */
  const label = (patch: Patch, text: string, color: string) => {
    strap(patch, '#4b545c', STEEL, '#bcc5ca');
    const [x, y, w, h] = patch;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const letters = [...text].map((letter) => {
      const small = /\d/.test(letter);
      const font = `bold ${h * (small ? 0.34 : text.length > 3 ? 0.44 : 0.56)}px monospace`;
      ctx.font = font;
      return { letter, small, font, wide: ctx.measureText(letter).width };
    });
    let at = x + (w - letters.reduce((sum, { wide }) => sum + wide, 0)) / 2;
    for (const { letter, small, font, wide } of letters) {
      ctx.font = font;
      ctx.fillText(letter, at, small ? y + h * 0.64 : y + h / 2 + 1);
      at += wide;
    }
  };
  label(p.label, 'FUEL', '#8a4b2c');

  for (const patch of [p.brass, p.brassBolt]) {
    const [x, y, w, h] = patch;
    ctx.fillStyle = '#86683f';
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 10; i++) {
      ctx.globalAlpha = 0.3 + rnd() * 0.3;
      ctx.fillStyle = rnd() < 0.5 ? '#c3a366' : '#5b4226';
      ctx.fillRect(x + rnd() * 40, y + rnd() * h, 10 + rnd() * 22, 3 + rnd() * 5);
    }
    ctx.globalAlpha = 1;
  }
  {
    const [x, y, w, h] = p.brassBolt;
    ctx.fillStyle = GOLD_INK;
    ctx.fillRect(x, y, w, 5);
    ctx.fillRect(x, y + h - 5, w, 5);
    disc(ctx, x + w / 2, y + h / 2, 10, '#e2c78d', 4);
  }

  paintFoil(ctx, 'hydrogen', noise(501));
  paintFoil(ctx, 'oxygen', noise(502));
  paintFoil(ctx, 'water', noise(503));
  paintFoil(ctx, 'co2', noise(504));
  label(p.labelH2, 'H2', '#2a333c');
  label(p.labelO2, 'O2', '#1f4f82');
  label(p.labelH2O, 'H2O', '#14605b');
  label(p.labelCO2, 'CO2', '#4f3a7a');
}

// ── Solar cells ──────────────────────────────────────────────────────────────

const CELL = '#32315a';
const CELL_DARK = '#28274a';
const CELL_LIGHT = '#6483b0';
const PALE = '#c3cad3';
const HEM = '#c98a4e';

/** Where the sky shines on the cells: soft patches of light, on the slant. */
function sheen(ctx: Ctx, [x, y, w, h]: Patch, spots: ReadonlyArray<readonly [x: number, y: number, r: number, strong: number]>): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (const [sx, sy, r, strong] of spots) {
    ctx.save();
    ctx.translate(x + sx * w, y + sy * h);
    ctx.rotate(-0.5);
    ctx.scale(1.5, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * h);
    g.addColorStop(0, CELL_LIGHT);
    g.addColorStop(1, 'rgba(100,131,176,0)');
    ctx.globalAlpha = strong;
    ctx.fillStyle = g;
    ctx.fillRect(-r * h, -r * h, 2 * r * h, 2 * r * h);
    ctx.restore();
  }
  ctx.restore();
}

function paintSolar(ctx: Ctx): void {
  const rnd = noise(1224);
  const p = PATCHES;

  // A field of square cells with their corners cut off, three thin wires down
  // each, on a pale sheet.
  {
    const [x, y, w, h] = p.cells;
    ctx.fillStyle = PALE;
    ctx.fillRect(x, y, w, h);
    const [cols, rows] = [8, 4];
    // As onPatch has it: the cells are where the gutter ends.
    const [cw, ch] = [(w - GUTTER) / cols, (h - GUTTER) / rows];
    const shape = (i: number, k: number): Point[] => {
      const [l, t] = [x + GUTTER / 2 + i * cw + 1.4, y + GUTTER / 2 + k * ch + 1.4];
      const [r, b, cut] = [l + cw - 2.8, t + ch - 2.8, 6];
      return [[l + cut, t], [r - cut, t], [r, t + cut], [r, b - cut], [r - cut, b], [l + cut, b], [l, b - cut], [l, t + cut]];
    };
    const every = Array.from({ length: rows * cols }, (_, n) => shape(n % cols, Math.floor(n / cols)));
    for (const cell of every) fillPolygon(ctx, cell, rnd() < 0.3 ? CELL_DARK : CELL, 1);
    ctx.save();
    ctx.beginPath();
    for (const cell of every) cell.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.clip();
    sheen(ctx, p.cells, [[0.36, 0.55, 0.62, 0.8], [0.9, 0.3, 0.5, 0.55]]);
    for (const cell of every) {
      const [left, top] = [cell[7][0], cell[0][1]];
      for (const at of [0.27, 0.5, 0.73]) line(ctx, [[left + at * (cw - 2.8), top], [left + at * (cw - 2.8), top + ch]], '#8f9dbb', 1.5, 0.6);
    }
    ctx.restore();
  }

  // A wing's sheet: small cells, a stronger line round every four by four, and
  // an orange hem along both sides.
  for (const [patch, strong, faint] of [[p.sheet, '#a9b4c8', '#66719a'], [p.sheetGold, '#b98550', '#66719a']] as const) {
    const [x, y, w, h] = patch;
    ctx.fillStyle = CELL;
    ctx.fillRect(x, y, w, h);
    const HEMMED = 17;
    const [cols, rows] = [20, 8];
    const [cw, ch] = [w / cols, (h - 2 * HEMMED) / rows];
    for (let i = 0; i < cols; i++) {
      for (let k = 0; k < rows; k++) {
        if (rnd() < 0.7) continue;
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = CELL_DARK;
        ctx.fillRect(x + i * cw, y + HEMMED + k * ch, cw, ch);
      }
    }
    ctx.globalAlpha = 1;
    // Light at one end, on the slant: two lengths meet there.
    {
      const g = ctx.createLinearGradient(x + w * 0.38, y + h * 0.95, x + w, y + h * 0.5);
      g.addColorStop(0, 'rgba(100,131,176,0)');
      g.addColorStop(0.55, 'rgba(100,131,176,0.35)');
      g.addColorStop(1, 'rgba(100,131,176,0.95)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }
    const down = (i: number, color: string, width: number) => line(ctx, [[x + i * cw, y], [x + i * cw, y + h]], color, width);
    const over = (k: number, color: string, width: number) => line(ctx, [[x, y + HEMMED + k * ch], [x + w, y + HEMMED + k * ch]], color, width);
    for (let i = 0; i <= cols; i++) if (i % 4 !== 0) down(i, faint, 2);
    for (let k = 1; k < rows; k++) if (k !== 4) over(k, faint, 2);
    const wide = patch === p.sheet ? 3.2 : 4.4;
    for (let i = 0; i <= cols; i += 4) down(i, strong, wide);
    over(4, strong, wide);
    for (const [top, inner] of [[y, y + HEMMED], [y + h - HEMMED, y + h - HEMMED]]) {
      ctx.fillStyle = HEM;
      ctx.fillRect(x, top, w, HEMMED);
      for (let i = 0; i < 26; i++) {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = rnd() < 0.5 ? '#e6ae74' : '#97602f';
        ctx.fillRect(x + rnd() * (w - 26), top + rnd() * (HEMMED - 4), 10 + rnd() * 16, 3);
      }
      ctx.globalAlpha = 1;
      line(ctx, [[x, inner], [x + w, inner]], '#4c321d', 2);
    }
  }

  // The gold rail between two lengths of a panel, and the dark side of its
  // frame.
  {
    const [x, y, w, h] = p.goldRail;
    ctx.fillStyle = '#c9a463';
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 16; i++) {
      ctx.globalAlpha = 0.35 + rnd() * 0.3;
      ctx.fillStyle = rnd() < 0.5 ? '#ecd49a' : '#8a6836';
      ctx.fillRect(x + 6 + rnd() * 30, y + rnd() * (h - 30), 8 + rnd() * 16, 10 + rnd() * 24);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = GOLD_INK;
    ctx.fillRect(x, y, 9, h);
    ctx.fillRect(x + w - 9, y, 9, h);
    for (const at of [0.2, 0.5, 0.8]) ctx.fillRect(x, y + at * h, w, 4);
  }
  {
    const [x, y, w, h] = p.darkRail;
    steel(ctx, p.darkRail, rnd, '#4a535c');
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, w, 9);
    ctx.fillRect(x, y + h - 9, w, 9);
  }
  steel(ctx, p.steelLight, rnd, '#9aa4aa');
  steel(ctx, p.boom, rnd, '#737b7d');
  {
    const [x, y, w, h] = p.gusset;
    ctx.fillStyle = '#a06a33';
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#c58f4e';
    ctx.fillRect(x + 12, y + 10, 26, 34);
    ctx.globalAlpha = 1;
    outline(ctx, p.gusset, 5, GOLD_INK);
  }
  ctx.fillStyle = PALE;
  ctx.fillRect(...p.pale);
}

let picture: THREE.CanvasTexture | null = null;

/** The painted picture, made on first use; null without a page to paint on
 *  (the tests). */
export function buildPicture(): THREE.Texture | null {
  if (picture || typeof document === 'undefined') return picture;
  const cv = document.createElement('canvas');
  cv.width = WIDE;
  cv.height = HIGH;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  paint(ctx);
  picture = new THREE.CanvasTexture(cv);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 8;
  return picture;
}

let halo: THREE.CanvasTexture | null = null;

/** A soft round light, for the welding arcs. */
export function haloPicture(): THREE.Texture | null {
  if (halo || typeof document === 'undefined') return halo;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  halo = new THREE.CanvasTexture(cv);
  return halo;
}
