/**
 * 🥽 The flight goggles' heads-up display (flightGoggles.ts): a fighter
 * pilot's HUD in the visor's red, drawn over the outside view.
 *
 *   top      heading tape, the craft's name, the station clock
 *   left     speed tape (true orbital speed; relative speed when flown by hand)
 *   right    altitude tape
 *   centre   the nose (waterline mark), the flight path marker (where the
 *            craft is really going), a caret toward the planet, and a box on
 *            every station or ship in view with its name and range
 *   bottom   FUEL on the left, the flight's status on the right
 *
 * The figures come in as plain data (GoggleHudData, read by the goggles a
 * few times a second) and the screen marks as plain points (HudMarks, from
 * this frame's cameras), so everything here but drawHud is pure and tested.
 */

import type { ViewerFrom } from './farOrbitView';
import type { PropellantGauge, Tank } from './propellants';

/** What the craft is doing, as the HUD names it. */
export type GoggleMode =
  | 'station'        // a station's helm: the station keeps its orbit
  | 'docked'         // a ship docked at a station
  | 'orbit'          // a ship resting in open orbit
  | 'ring'           // a ship among the rocks of the Silent Ring
  | 'moon'           // a ship on the ground of a moon
  | 'free'           // flown by hand (free flight)
  | 'transfer'       // on a transfer between stations
  | 'redocking'      // arrived, docking
  | 'interplanetary' // a station moving to another planet
  | 'unknown';       // nothing known yet (offline, before the first join)

/** Is a point (normalised device coordinates, −1..1, y up) inside the
 *  visor's lenses? A rounded square (|x/0.88|⁴ + |y/0.8|⁴ < 1), as the
 *  frame covers the corners, less the nose bridge at the bottom middle
 *  (flightGoggles' LENS_PATH: its arch tops out at y ≈ −0.54 in the middle
 *  and widens to |x| ≈ 0.22 at the frame's foot), with a little margin. */
export function inLenses(x: number, y: number): boolean {
  if ((x / 0.88) ** 4 + (y / 0.8) ** 4 >= 1) return false;
  const BRIDGE_TOP = -0.5;
  return !(y < BRIDGE_TOP && Math.abs(x) < 0.1 + (BRIDGE_TOP - y) * 0.75);
}

/** The craft's mode, as the far source placed the viewer (so its gates
 *  hold here too: a module bolted in keeps no free pose, and a ship resting
 *  in open orbit is adrift though its room is listed as a one-room station).
 *  `follows`: the room follows its flight record; `steers`: this helm keeps
 *  the station. */
export function modeFor(
  source: { mode: 'planet'; viewerFrom: ViewerFrom } | { mode: 'sun' } | null,
  rec: { status: string } | null,
  follows: boolean,
  steers: boolean,
): GoggleMode {
  if (!source) return 'unknown';
  if (source.mode === 'sun') return 'interplanetary';
  if (source.viewerFrom === 'free') return 'free';
  if (source.viewerFrom === 'transfer') return 'transfer';
  if (source.viewerFrom === 'ring' || source.viewerFrom === 'moon') return source.viewerFrom;
  if (rec?.status === 'redocking' && follows) return 'redocking';
  if (source.viewerFrom === 'adrift') return 'orbit';
  return steers ? 'station' : 'docked';
}

export interface GoggleHudData {
  craft: string;
  mode: GoggleMode;
  planet: string | null;
  altitudeKm: number | null;
  /** True orbital speed, km per orbital second. */
  speedKms: number | null;
  /** Where the nose points, degrees on the planet's fixed frame. */
  headingDeg: number | null;
  /** Orbital seconds per revolution at this altitude. */
  periodS: number | null;
  fuel: number;
  capacity: number;
  /** All its tanks (shipTanks.ts), ⚗️ and what there is of hydrogen and of
   *  oxygen where one of them is for one alone. */
  tanks: readonly Tank[];
  propellants?: readonly PropellantGauge[];
  engines: number;
  /** A station's trim against its slot. */
  trim?: { dRadiusKm: number; dPhaseDeg: number } | null;
  /** A burn firing now ("RAISE"), blinking. */
  burn?: string | null;
  /** Flown by hand. */
  free?: {
    zone: 'open' | 'approach' | 'dock';
    relSpeedKms: number;
    capKms: number;
    nearest: string | null;
    parked: boolean;
    stick: boolean;
  } | null;
  /** On a transfer: where to, and how far along. */
  flight?: { to: string; phase: 'hold' | 'fly' | 'arrived'; wait: number; remaining: number; pct: number } | null;
  /** One more line (a move under way, say). */
  note?: string | null;
  /** 🧭 The flight plan loaded at the helm (helmPlanLink.ts): its title and
   *  where DEPART will fly. */
  plan?: { title: string; to: string } | null;
}

/** A point on screen, CSS px. */
export interface HudPoint {
  x: number;
  y: number;
}

export interface HudTarget extends HudPoint {
  name: string;
  kind: 'station' | 'ship';
  distanceKm: number;
  /** 🧭 The destination of the flight plan loaded at the helm. */
  planned?: boolean;
}

export interface HudMarks {
  /** Where the nose points (null: behind the camera). */
  nose: HudPoint | null;
  /** Where the craft is going. */
  path: HudPoint | null;
  /** Toward the planet's centre: on screen, or an edge caret's angle. */
  planet: { at: HudPoint; onScreen: boolean; angle: number } | null;
  targets: HudTarget[];
  /** 🧭 Toward the loaded plan's destination, while it is off screen. */
  plan?: { at: HudPoint; angle: number; name: string; distanceKm: number } | null;
}

export const HUD_RED = '#ff2a1c';
export const HUD_RED_MID = '#c4180e';
export const HUD_RED_DIM = '#6e0a05';

const MODE_LABELS: Record<GoggleMode, string> = {
  station: 'STATION KEEPING',
  docked: 'DOCKED',
  orbit: 'OPEN ORBIT',
  ring: 'THE SILENT RING',
  moon: 'ON THE MOON',
  free: 'FREE FLIGHT',
  transfer: 'TRANSFER',
  redocking: 'DOCKING',
  interplanetary: 'INTERPLANETARY',
  unknown: 'NO FIX',
};

export function modeLabel(mode: GoggleMode): string {
  return MODE_LABELS[mode];
}

const ZONE_LABELS = { open: 'OPEN SPACE', approach: 'APPROACH ZONE', dock: 'DOCKING ZONE' } as const;

/** A whole number with thousands commas. */
function whole(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Speed on the orbital clock: m/s under 1 km/s. */
export function hudSpeed(kms: number): string {
  return Math.abs(kms) < 1 ? `${Math.round(kms * 1000)} M/S` : `${kms.toFixed(2)} KM/S`;
}

/** A range: metres under 1 km, one decimal under 100 km. */
export function hudRange(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} M`;
  if (km < 100) return `${km.toFixed(1)} KM`;
  return `${whole(km)} KM`;
}

/** Orbital seconds as orbital minutes: "PERIOD 92.6 MIN". */
export function hudPeriod(periodS: number): string {
  const min = periodS / 60;
  return min < 600 ? `${min.toFixed(1)} MIN` : `${(min / 60).toFixed(1)} H`;
}

/** The fuel gauge: share full, the figure, and whether it runs low. */
export function fuelGauge(fuel: number, capacity: number): { share: number; text: string; low: boolean } {
  if (!(capacity > 0)) return { share: 0, text: 'NO TANKS', low: true };
  const f = Math.max(0, Math.min(capacity, Number.isFinite(fuel) ? fuel : 0));
  const share = f / capacity;
  return { share, text: `${Math.round(share * 100)}%  ${whole(f)}/${whole(capacity)}`, low: share < 0.2 };
}

/** The status block's lines, top to bottom. */
export function statusLines(d: GoggleHudData): string[] {
  const lines: string[] = [`MODE ${modeLabel(d.mode)}`];
  if (d.planet) lines.push(`PLANET ${d.planet.toUpperCase()}`);
  if (d.periodS !== null && d.mode !== 'free' && d.mode !== 'transfer') lines.push(`PERIOD ${hudPeriod(d.periodS)}`);
  if (d.trim && (Math.abs(d.trim.dRadiusKm) > 1e-9 || Math.abs(d.trim.dPhaseDeg) > 1e-9)) {
    const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '±');
    lines.push(`TRIM ${sign(d.trim.dRadiusKm)}${Math.abs(d.trim.dRadiusKm).toFixed(0)} KM ${sign(d.trim.dPhaseDeg)}${Math.abs(d.trim.dPhaseDeg).toFixed(1)}°`);
  }
  if (d.free) {
    lines.push(ZONE_LABELS[d.free.zone]);
    lines.push(`REL ${hudSpeed(d.free.relSpeedKms)} / CAP ${hudSpeed(d.free.capKms)}`);
    if (d.free.nearest) lines.push(`NEAREST ${d.free.nearest.toUpperCase()}`);
    if (d.free.parked) lines.push('PARKED');
    else if (!d.free.stick) lines.push('STICK FREE · T TAKES IT');
  }
  if (d.flight) {
    lines.push(`TO ${d.flight.to.toUpperCase()}`);
    if (d.flight.phase === 'hold') lines.push(`BURN IN ${d.flight.wait} S`);
    else if (d.flight.phase === 'arrived') lines.push('ARRIVED');
    else lines.push(`ETA ${d.flight.remaining} S`);
  }
  if (d.plan && !d.flight) {
    lines.push(`PLAN → ${d.plan.to.toUpperCase()}`);
    lines.push('DEPART FLIES IT');
  }
  if (d.note) lines.push(d.note.toUpperCase());
  return lines;
}

/** Ticks of a moving tape: every `step` within `span` either side of
 *  `value`, each with its offset from the centre (−1..1) and whether it is
 *  a labelled one (every `labelEvery` steps). */
export function tapeTicks(
  value: number,
  step: number,
  span: number,
  labelEvery = 1,
): Array<{ value: number; offset: number; label: boolean }> {
  if (!(step > 0) || !(span > 0) || !Number.isFinite(value)) return [];
  const out: Array<{ value: number; offset: number; label: boolean }> = [];
  const first = Math.ceil((value - span) / step);
  const last = Math.floor((value + span) / step);
  for (let i = first; i <= last && out.length < 400; i++) {
    const v = i * step;
    out.push({ value: v, offset: (v - value) / span, label: ((i % labelEvery) + labelEvery) % labelEvery === 0 });
  }
  return out;
}

/** The heading tape's ticks: every 5° within `spanDeg` of the heading,
 *  labelled every 10° as a fighter's tape is ("03" for 030°). */
export function headingTicks(headingDeg: number, spanDeg = 30): Array<{ deg: number; offset: number; label: string | null }> {
  return tapeTicks(headingDeg, 5, spanDeg, 2).map((t) => {
    const deg = ((Math.round(t.value) % 360) + 360) % 360;
    return { deg, offset: t.offset, label: t.label ? String(Math.round(deg / 10)).padStart(2, '0') : null };
  });
}

/** A tape's step for a value: a round step giving a handful of ticks. */
export function tapeStep(span: number): number {
  const raw = span / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}

/** Where a caret toward an off-screen point sits on the HUD's edge: the
 *  point on an ellipse of radii (rx, ry) about the centre at `angle`
 *  (radians, screen y down). */
export function edgeCaret(cx: number, cy: number, rx: number, ry: number, angle: number): HudPoint {
  return { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

const FONT = "'SF Mono','Monaco','Consolas',monospace";

function font(px: number, weight = 600): string {
  return `${weight} ${Math.round(px)}px ${FONT}`;
}

/** Draw the whole HUD on a cleared 2D context, sized w × h CSS px (the
 *  context already scaled for the device's pixels). `nowMs` blinks warnings
 *  and runs the clock. */
export function drawHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  d: GoggleHudData,
  marks: HudMarks,
  nowMs: number,
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  const u = Math.max(0.7, Math.min(w / 1280, h / 800) * 1.0);
  const blinkOn = Math.floor(nowMs / 450) % 2 === 0;
  ctx.lineWidth = Math.max(1, 1.5 * u);
  ctx.strokeStyle = HUD_RED;
  ctx.fillStyle = HUD_RED;
  ctx.shadowColor = 'rgba(255, 40, 20, 0.7)';
  ctx.shadowBlur = 5 * u;
  ctx.textBaseline = 'middle';

  const cx = w / 2;
  const cy = h / 2;

  // ── Heading tape (top centre) ──
  const tapeW = w * 0.34;
  const tapeY = h * 0.13;
  if (d.headingDeg !== null) {
    ctx.font = font(11 * u);
    ctx.textAlign = 'center';
    ctx.beginPath();
    for (const t of headingTicks(d.headingDeg)) {
      const x = cx + t.offset * tapeW / 2;
      const len = t.label ? 10 * u : 5 * u;
      ctx.moveTo(x, tapeY);
      ctx.lineTo(x, tapeY - len);
      if (t.label) ctx.fillText(t.label, x, tapeY - 18 * u);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, tapeY + 3 * u);
    ctx.lineTo(cx - 6 * u, tapeY + 11 * u);
    ctx.lineTo(cx + 6 * u, tapeY + 11 * u);
    ctx.closePath();
    ctx.fill();
    ctx.font = font(13 * u, 700);
    const hdg = String(Math.round(d.headingDeg) % 360).padStart(3, '0');
    boxText(ctx, hdg, cx, tapeY + 24 * u, 46 * u, 18 * u);
  }

  // ── Speed (left) and altitude (right) tapes ──
  const tapeH = h * 0.36;
  if (d.speedKms !== null) {
    const span = d.speedKms >= 1 ? 0.5 : 0.05;
    const fast = span >= 0.5;
    verticalTape(ctx, w * 0.2, cy, tapeH, d.speedKms, span, 'left', u,
      (v) => (fast ? v.toFixed(1) : String(Math.round(v * 1000))),
      (v) => (fast ? v.toFixed(2) : String(Math.round(v * 1000))));
    ctx.font = font(10 * u);
    ctx.textAlign = 'right';
    ctx.fillText(d.speedKms >= 1 ? 'SPD KM/S' : 'SPD M/S', w * 0.2 - 8 * u, cy - tapeH / 2 - 14 * u);
  }
  if (d.altitudeKm !== null) {
    verticalTape(ctx, w * 0.8, cy, tapeH, d.altitudeKm, 50, 'right', u, (v) => whole(v), (v) => whole(v));
    ctx.font = font(10 * u);
    ctx.textAlign = 'left';
    ctx.fillText('ALT KM', w * 0.8 + 8 * u, cy - tapeH / 2 - 14 * u);
  }

  // ── Targets ──
  ctx.font = font(10 * u);
  for (const t of marks.targets) {
    const s = (t.kind === 'station' ? 11 : 7) * u;
    ctx.strokeStyle = t.kind === 'station' ? HUD_RED : HUD_RED_MID;
    ctx.fillStyle = ctx.strokeStyle;
    corners(ctx, t.x, t.y, s);
    // 🧭 The plan's destination: a diamond round its brackets, tagged, its
    // name clear of the diamond.
    const r = s * 2;
    const labelX = t.x + (t.planned ? r : s) + 4 * u;
    ctx.textAlign = 'left';
    ctx.fillText(t.name.toUpperCase().slice(0, 24), labelX, t.y - 6 * u);
    ctx.fillText(hudRange(t.distanceKm), labelX, t.y + 7 * u);
    if (t.planned) {
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - r);
      ctx.lineTo(t.x + r, t.y);
      ctx.lineTo(t.x, t.y + r);
      ctx.lineTo(t.x - r, t.y);
      ctx.closePath();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText('PLAN', t.x, t.y - r - 5 * u);
    }
  }
  if (marks.plan) {
    // 🧭 Off screen: an open caret toward the plan's destination.
    const p = marks.plan;
    const c = Math.cos(p.angle), sn = Math.sin(p.angle);
    const at = (fx: number, fy: number) => [p.at.x + (fx * c - fy * sn) * u, p.at.y + (fx * sn + fy * c) * u] as const;
    ctx.strokeStyle = HUD_RED;
    ctx.fillStyle = HUD_RED;
    ctx.beginPath();
    ctx.moveTo(...at(-6, -9));
    ctx.lineTo(...at(6, 0));
    ctx.lineTo(...at(-6, 9));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(...at(-12, -9));
    ctx.lineTo(...at(0, 0));
    ctx.lineTo(...at(-12, 9));
    ctx.stroke();
    const inward = Math.cos(p.angle) < 0 ? 1 : -1;
    ctx.textAlign = inward > 0 ? 'left' : 'right';
    ctx.fillText(`PLAN ${p.name.toUpperCase().slice(0, 20)}`, p.at.x + inward * 18 * u, p.at.y - 6 * u);
    ctx.fillText(hudRange(p.distanceKm), p.at.x + inward * 18 * u, p.at.y + 7 * u);
  }
  ctx.strokeStyle = HUD_RED;
  ctx.fillStyle = HUD_RED;

  // ── Planet caret ──
  if (marks.planet) {
    const p = marks.planet;
    ctx.font = font(10 * u);
    if (p.onScreen) {
      ctx.beginPath();
      ctx.arc(p.at.x, p.at.y, 5 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.textAlign = 'center';
      if (d.planet) ctx.fillText(d.planet.toUpperCase(), p.at.x, p.at.y + 14 * u);
    } else {
      // A triangle pointing along the angle (its corners turned by hand).
      const c = Math.cos(p.angle), s = Math.sin(p.angle);
      const at = (fx: number, fy: number) => [p.at.x + (fx * c - fy * s) * u, p.at.y + (fx * s + fy * c) * u] as const;
      ctx.beginPath();
      ctx.moveTo(...at(13, 0));
      ctx.lineTo(...at(-5, -5));
      ctx.lineTo(...at(-1, 0));
      ctx.lineTo(...at(-5, 5));
      ctx.closePath();
      ctx.fill();
      // The name on the caret's inner side, toward the screen's centre.
      const inward = Math.cos(p.angle) < 0 ? 1 : -1;
      ctx.textAlign = inward > 0 ? 'left' : 'right';
      ctx.fillText(d.planet ? d.planet.toUpperCase() : 'PLANET', p.at.x + inward * 16 * u, p.at.y);
    }
  }

  // ── Nose and flight path marker ──
  if (marks.nose) {
    const { x, y } = marks.nose;
    const s = 9 * u;
    ctx.beginPath();
    ctx.moveTo(x - 3 * s, y);
    ctx.lineTo(x - 1.4 * s, y);
    ctx.lineTo(x - 0.7 * s, y + 0.8 * s);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 0.7 * s, y + 0.8 * s);
    ctx.lineTo(x + 1.4 * s, y);
    ctx.lineTo(x + 3 * s, y);
    ctx.stroke();
  }
  if (marks.path) {
    const { x, y } = marks.path;
    const r = 6 * u;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 2.6, y);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + r * 2.6, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y - r * 2);
    ctx.stroke();
  }

  // ── Top corners: the visor's name and the craft; the clock ──
  ctx.textAlign = 'left';
  ctx.font = font(13 * u, 800);
  ctx.fillText('◢◤ RED-SIGHT', w * 0.15, h * 0.2);
  ctx.font = font(11 * u);
  ctx.fillStyle = HUD_RED_MID;
  ctx.fillText(d.craft.toUpperCase().slice(0, 28), w * 0.15, h * 0.2 + 18 * u);
  ctx.fillStyle = HUD_RED;
  ctx.textAlign = 'right';
  ctx.font = font(12 * u, 700);
  ctx.fillText(clock(nowMs), w * 0.85, h * 0.2 + 18 * u);

  // ── Fuel (bottom left) ──
  const fx = w * 0.11;
  let fy = h * 0.7;
  const g = fuelGauge(d.fuel, d.capacity);
  ctx.textAlign = 'left';
  ctx.font = font(11 * u, 700);
  ctx.fillText('FUEL', fx, fy);
  const segs = 20;
  const segW = 7 * u;
  const segH = 12 * u;
  const lit = Math.round(g.share * segs);
  for (let i = 0; i < segs; i++) {
    const x = fx + 44 * u + i * (segW + 2 * u);
    if (i < lit) ctx.fillRect(x, fy - segH / 2, segW, segH);
    else {
      ctx.strokeStyle = HUD_RED_DIM;
      ctx.strokeRect(x + 0.5, fy - segH / 2 + 0.5, segW - 1, segH - 1);
      ctx.strokeStyle = HUD_RED;
    }
  }
  fy += 18 * u;
  ctx.font = font(11 * u);
  ctx.fillText(g.text, fx, fy);
  fy += 16 * u;
  ctx.fillStyle = HUD_RED_MID;
  ctx.fillText(`TANKS ${d.tanks.length} · ENGINES ${d.engines}`, fx, fy);
  ctx.fillStyle = HUD_RED;
  if (g.low && blinkOn) {
    fy += 20 * u;
    ctx.font = font(13 * u, 800);
    ctx.fillText(d.capacity > 0 ? '▲ LOW FUEL' : '▲ NO FUEL TANKS', fx, fy);
  }

  // ── Status (bottom right) ──
  ctx.textAlign = 'right';
  ctx.font = font(11 * u);
  let sy = h * 0.7;
  const lines = statusLines(d);
  for (const [i, line] of lines.entries()) {
    ctx.font = i === 0 ? font(12 * u, 800) : font(11 * u);
    ctx.fillText(line, w * 0.89, sy);
    sy += 16 * u;
  }
  if (d.flight && d.flight.phase !== 'hold') {
    const bw = 150 * u;
    const bx = w * 0.89 - bw;
    ctx.strokeRect(bx, sy - 5 * u, bw, 9 * u);
    ctx.fillRect(bx + 2 * u, sy - 3 * u, (bw - 4 * u) * Math.max(0, Math.min(1, d.flight.pct / 100)), 5 * u);
    sy += 16 * u;
  }
  if (d.burn && blinkOn) {
    ctx.font = font(13 * u, 800);
    ctx.fillText(`◆ BURN ${d.burn.toUpperCase()}`, w * 0.89, sy + 4 * u);
  }

  // ── How to use it (bottom, dim) ──
  ctx.font = font(10 * u);
  ctx.fillStyle = HUD_RED_DIM;
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';
  ctx.fillText('G TAKE OFF · DRAG LOOK · WHEEL ZOOM · C RECENTRE', w * 0.15, h * 0.84);
  ctx.restore();
}

/** The station clock: UTC hours, minutes and seconds. */
function clock(nowMs: number): string {
  const t = new Date(nowMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())} UTC`;
}

/** Text in a box, centred on (x, y). */
function boxText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, bw: number, bh: number): void {
  ctx.strokeRect(x - bw / 2, y - bh / 2, bw, bh);
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 1);
}

/** Corner brackets around a point: a target box. */
function corners(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const k = s * 0.45;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    ctx.moveTo(x + sx * s, y + sy * (s - k));
    ctx.lineTo(x + sx * s, y + sy * s);
    ctx.lineTo(x + sx * (s - k), y + sy * s);
  }
  ctx.stroke();
}

/** A vertical moving tape with the value boxed at its middle; ticks on the
 *  side away from the screen's centre. */
function verticalTape(
  ctx: CanvasRenderingContext2D,
  x: number,
  cy: number,
  height: number,
  value: number,
  span: number,
  side: 'left' | 'right',
  u: number,
  label: (v: number) => string,
  boxLabel: (v: number) => string,
): void {
  const out = side === 'left' ? -1 : 1;
  const step = tapeStep(span * 2);
  ctx.beginPath();
  ctx.moveTo(x, cy - height / 2);
  ctx.lineTo(x, cy + height / 2);
  ctx.font = font(10 * u);
  ctx.textAlign = side === 'left' ? 'right' : 'left';
  for (const t of tapeTicks(value, step / 2, span, 2)) {
    const y = cy - t.offset * height / 2;
    if (Math.abs(y - cy) < 12 * u) continue;
    const len = t.label ? 9 * u : 5 * u;
    ctx.moveTo(x, y);
    ctx.lineTo(x + out * len, y);
    if (t.label && t.value >= 0) ctx.fillText(label(t.value), x + out * (len + 4 * u), y);
  }
  ctx.stroke();
  const bw = 74 * u;
  const bh = 20 * u;
  const bx = side === 'left' ? x - bw - 6 * u : x + 6 * u;
  ctx.strokeRect(bx, cy - bh / 2, bw, bh);
  ctx.beginPath();
  // A pointer from the box to the tape.
  ctx.moveTo(x, cy);
  ctx.lineTo(x + out * 6 * u, cy - 5 * u);
  ctx.lineTo(x + out * 6 * u, cy + 5 * u);
  ctx.closePath();
  ctx.fill();
  ctx.font = font(13 * u, 700);
  ctx.textAlign = 'center';
  ctx.fillText(boxLabel(value), bx + bw / 2, cy + 1);
}
