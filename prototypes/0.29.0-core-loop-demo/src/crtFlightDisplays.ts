/**
 * ⛽🛰📡 Flight systems on the desk's small monitors (Dorkmo 2026-12-21: "then
 * maybe we can have some flight systems focused displays available in the
 * settings. like fuel levels and trajectory info etc.", with a picture of
 * small CRTs showing fuel tanks, a trajectory and a radar scope).
 *
 * Three pictures a small monitor can show (crtScreen2.ts FUEL, TRAJECTORY,
 * RADAR), of the craft the desk stands in: a station's module, or a ship.
 * They read what the helm's own instruments read (flightGoggles.ts
 * readCockpitFigures, readCockpitTraffic), so a desk anywhere aboard shows
 * the same figures the pilot sees.
 *
 * Pure painting at the tube's own pixels, inside the rect the monitor gives
 * (its glass under the bar), onto anything with fillStyle and fillRect.
 */

import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { fuelGauge, hudPeriod, hudRange, hudSpeed, modeLabel, type GoggleHudData } from './goggleHud';
import { PIXEL_ADVANCE, drawPixelText, fitPixelText, pixelTextWidth } from './pixelFont';
import { holding, type PropellantGauge, type Tank, type TankKind } from './propellants';

type Rect = { x: number; y: number; w: number; h: number };

/** The craft's place and the traffic round it, for TRAJECTORY and RADAR. */
export interface FlightTrack {
  planet: string | null;
  planetRadiusKm: number;
  /** The craft: its orbit's radius and where along it (radians). */
  here: { radiusKm: number; angle: number };
  /** Other craft in the craft's own frame, km: radial-out +x, prograde −z. */
  contacts: Array<{ name: string; kind: 'station' | 'ship'; x: number; z: number; km: number }>;
}

// ── Drawing ──────────────────────────────────────────────────────────────────

function dot(ctx: CrtScreenSurface, x: number, y: number, color: string, size = 1): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), size, size);
}

/** A line of single pixels; every `dash` pixels lit, then as many dark. */
function line(ctx: CrtScreenSurface, x0: number, y0: number, x1: number, y1: number, color: string, dash = 0): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  ctx.fillStyle = color;
  for (let i = 0; i <= n; i++) {
    if (dash > 0 && Math.floor(i / dash) % 2 === 1) continue;
    ctx.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 1, 1);
  }
}

/** A circle of single pixels; dotted when `every` > 1. */
function circle(ctx: CrtScreenSurface, cx: number, cy: number, r: number, color: string, every = 1): void {
  const n = Math.max(12, Math.round(2 * Math.PI * r));
  ctx.fillStyle = color;
  for (let i = 0; i < n; i += every) {
    const a = (i / n) * 2 * Math.PI;
    ctx.fillRect(Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), 1, 1);
  }
}

function disc(ctx: CrtScreenSurface, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  for (let j = -r; j <= r; j++) {
    const half = Math.floor(Math.sqrt(r * r - j * j));
    ctx.fillRect(Math.round(cx) - half, Math.round(cy) + j, half * 2 + 1, 1);
  }
}

function box(ctx: CrtScreenSurface, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
}

/** Text no wider than `w` pixels. */
function text(ctx: CrtScreenSurface, s: string, x: number, y: number, color: string, w = 999): void {
  drawPixelText(ctx, fitPixelText(s, Math.floor(w / PIXEL_ADVANCE)), x, y, color);
}

/** Lines centred in the rect, the first brighter: why there is no picture. */
function say(ctx: CrtScreenSurface, rect: Rect, lines: string[]): void {
  const top = rect.y + Math.floor(rect.h / 2) - lines.length * 6;
  lines.forEach((l, i) => {
    drawPixelText(ctx, l, rect.x + Math.floor((rect.w - pixelTextWidth(l)) / 2), top + i * 12, i === 0 ? AMBER.hot : AMBER.mid);
  });
}

/** Whether a blinking warning is lit now (half a second on, half off). */
const lit = (now: number) => Math.floor(now / 500) % 2 === 0;

/** A heading in whole degrees, three figures ("HDG 045°"). */
function heading(deg: number): string {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return `${String(d).padStart(3, '0')}°`;
}

/** A signed whole figure with the font's own minus. */
function signed(n: number, digits = 0): string {
  const v = n.toFixed(digits);
  return n > 0 ? `+${v}` : v;
}

// ── FUEL ─────────────────────────────────────────────────────────────────────

/** How full each tank is, 0..1, filled in order (the first tank first): ⚗️ those
 *  for both with fuel, and the others with what there is more of theirs. */
export function tankShares(fuel: number, tanks: readonly Tank[], propellants: readonly PropellantGauge[] = []): number[] {
  const left: Record<TankKind, number> = { fuel: Math.min(Math.max(0, Number.isFinite(fuel) ? fuel : 0), holding(tanks, 'fuel')), hydrogen: 0, oxygen: 0 };
  for (const { one, level } of propellants) left[one] = Math.max(0, level - left.fuel);
  return tanks.map(({ kind, holds }) => {
    const take = Math.min(holds, left[kind]);
    left[kind] -= take;
    return holds > 0 ? take / holds : 0;
  });
}

/** The most tanks FUEL draws one by one; past that it says how many more. */
const TANKS_SHOWN = 6;

/** The letter of each kind under its gauges. */
const TANK_LETTER: Record<TankKind, string> = { fuel: 'T', hydrogen: 'H', oxygen: 'O' };

/** FUEL: each tank's gauge, the reserve, the engines, a low-fuel warning, ⚗️ and
 *  how much hydrogen and oxygen there is where a tank is for one alone. */
export function paintFuelDisplay(ctx: CrtScreenSurface, rect: Rect, d: GoggleHudData | null, now = Date.now()): void {
  if (!d) {
    say(ctx, rect, ['NO FLIGHT DATA', 'THE HELM HAS NOT', 'REPORTED YET']);
    return;
  }
  const x = rect.x + 4;
  const y = rect.y + 2;
  text(ctx, 'FUEL', x, y, AMBER.white);
  const craft = d.craft.toUpperCase();
  text(ctx, craft, rect.x + rect.w - 4 - Math.min(pixelTextWidth(craft), 150), y, AMBER.mid, 150);
  if (!(d.capacity > 0)) {
    // The figures are this module's, as its own helm reads them.
    say(ctx, rect, ['NO FUEL TANKS', 'IN THIS MODULE']);
    return;
  }
  const g = fuelGauge(d.fuel, d.capacity);
  const shares = tankShares(d.fuel, d.tanks, d.propellants).slice(0, TANKS_SHOWN);
  // The tanks: upright gauges, ticked every quarter.
  const tw = 14;
  const gap = 6;
  const th = 96;
  const ty = y + 16;
  shares.forEach((share, i) => {
    const tx = x + 2 + i * (tw + gap);
    box(ctx, tx, ty, tw, th, AMBER.dim);
    const fill = Math.round((th - 4) * share);
    ctx.fillStyle = g.low ? AMBER.white : AMBER.hot;
    if (fill > 0) ctx.fillRect(tx + 2, ty + th - 2 - fill, tw - 4, fill);
    ctx.fillStyle = AMBER.deep;
    for (let q = 1; q < 4; q++) ctx.fillRect(tx + 2, ty + Math.round((th * q) / 4), tw - 4, 1);
    text(ctx, `${TANK_LETTER[d.tanks[i].kind]}${i + 1}`, tx + 1, ty + th + 2, AMBER.mid);
  });
  if (d.tanks.length > TANKS_SHOWN) text(ctx, `+${d.tanks.length - TANKS_SHOWN}`, x + 2 + TANKS_SHOWN * (tw + gap), ty + th - 8, AMBER.mid);
  // The figures, right of the tanks.
  const fx = x + 2 + shares.length * (tw + gap) + 10;
  const fw = rect.x + rect.w - 4 - fx;
  text(ctx, 'RESERVE', fx, ty, AMBER.mid, fw);
  const pct = `${Math.round(g.share * 100)}%`;
  drawPixelText(ctx, pct, fx, ty + 12, g.low ? AMBER.white : AMBER.hot, fw >= pixelTextWidth(pct, 3) ? 3 : 2);
  text(ctx, `${Math.round(Math.max(0, d.fuel))} / ${Math.round(d.capacity)}`, fx, ty + 46, AMBER.white, fw);
  text(ctx, `TANKS ${d.tanks.length}`, fx, ty + 62, AMBER.mid, fw);
  text(ctx, `ENGINES ${d.engines}`, fx, ty + 74, AMBER.mid, fw);
  let next = ty + 86;
  for (const { one, level, holds } of d.propellants ?? []) {
    text(ctx, `${TANK_LETTER[one]} ${Math.round(level)} / ${Math.round(holds)}`, fx, next, AMBER.mid, fw);
    next += 12;
  }
  if (d.burn && lit(now)) text(ctx, `BURN ${d.burn.toUpperCase()}`, fx, next, AMBER.white, fw);
  // The whole reserve along the foot, and the warning.
  const by = rect.y + rect.h - 20;
  const bw = rect.w - 8;
  box(ctx, x, by, bw, 8, AMBER.dim);
  ctx.fillStyle = g.low ? AMBER.white : AMBER.hot;
  const bf = Math.round((bw - 4) * g.share);
  if (bf > 0) ctx.fillRect(x + 2, by + 2, bf, 4);
  if (g.low) {
    if (lit(now)) text(ctx, 'FUEL LOW', x, by + 9, AMBER.white);
  } else {
    text(ctx, 'FUEL OK', x, by + 9, AMBER.mid);
  }
}

// ── TRAJECTORY ───────────────────────────────────────────────────────────────

/** How far out the craft's ring is drawn from a planet of radius `planetPx`
 *  (pixels): log-scaled, so a low orbit sits clear of the planet and a high
 *  one still fits. */
export function orbitRingPx(altitudeKm: number, planetPx: number, roomPx: number): number {
  const alt = Math.max(0, Number.isFinite(altitudeKm) ? altitudeKm : 0);
  const k = Math.min(1, Math.log10(1 + alt / 50) / Math.log10(1 + 40000 / 50));
  return planetPx + 5 + Math.round((roomPx - planetPx - 5) * k);
}

/** TRAJECTORY: the planet with the craft's orbit and where along it the craft
 *  is, beside its altitude, speed, period, heading and course. */
export function paintTrajectoryDisplay(ctx: CrtScreenSurface, rect: Rect, d: GoggleHudData | null, track: FlightTrack | null, now = Date.now()): void {
  if (!d) {
    say(ctx, rect, ['NO FLIGHT DATA', 'THE HELM HAS NOT', 'REPORTED YET']);
    return;
  }
  const x = rect.x + 4;
  const y = rect.y + 2;
  text(ctx, 'TRAJECTORY', x, y, AMBER.white);
  const mode = modeLabel(d.mode);
  text(ctx, mode, rect.x + rect.w - 4 - Math.min(pixelTextWidth(mode), 120), y, AMBER.mid, 120);
  // The plot: the planet, the craft's ring, the craft on it heading prograde.
  const size = Math.min(124, rect.h - 18);
  const cx = x + Math.floor(size / 2);
  const cy = y + 14 + Math.floor(size / 2);
  const planetPx = 22;
  const roomPx = Math.floor(size / 2) - 4;
  disc(ctx, cx, cy, planetPx, AMBER.deep);
  circle(ctx, cx, cy, planetPx, AMBER.dim);
  // The planet's name under the plot, as much of it as fits.
  if (d.planet) {
    const name = fitPixelText(d.planet.toUpperCase(), Math.floor(size / PIXEL_ADVANCE));
    drawPixelText(ctx, name, cx - Math.floor(pixelTextWidth(name) / 2), y + 16 + size, AMBER.mid);
  }
  if (track && d.altitudeKm !== null) {
    const ringPx = orbitRingPx(d.altitudeKm, planetPx, roomPx);
    // On a transfer the craft climbs or sinks along an ellipse this plot
    // doesn't draw yet: the ring is only its altitude now (dotted, ALT), and
    // no arrow points along it.
    const transfer = d.mode === 'transfer';
    circle(ctx, cx, cy, ringPx, AMBER.dim, transfer ? 4 : 2);
    // The planet frame seen from its north pole: x right, z down.
    const a = track.here.angle;
    const sx = cx + ringPx * Math.cos(a);
    const sy = cy - ringPx * Math.sin(a);
    if (transfer) drawPixelText(ctx, 'ALT', radarTagX(sx, pixelTextWidth('ALT'), x + size), Math.round(sy) - 4, AMBER.mid);
    else {
      // Prograde, along the ring as the angle grows.
      const px = -Math.sin(a);
      const py = -Math.cos(a);
      line(ctx, sx, sy, sx + px * 14, sy + py * 14, AMBER.hot);
    }
    dot(ctx, sx - 1, sy - 1, AMBER.white, 3);
  } else {
    drawPixelText(ctx, 'NO FIX', cx - Math.floor(pixelTextWidth('NO FIX') / 2), cy + planetPx + 8, AMBER.mid);
  }
  // The figures.
  const fx = x + size + 6;
  const fw = rect.x + rect.w - 4 - fx;
  const rows: Array<[string, string]> = [];
  if (d.altitudeKm !== null) rows.push([`ALT ${hudRange(d.altitudeKm)}`, AMBER.white]);
  if (d.speedKms !== null) rows.push([`VEL ${hudSpeed(d.speedKms)}`, AMBER.white]);
  if (d.periodS !== null && d.mode !== 'free' && d.mode !== 'transfer') rows.push([`PERIOD ${hudPeriod(d.periodS)}`, AMBER.hot]);
  if (d.headingDeg !== null) rows.push([`HDG ${heading(d.headingDeg)}`, AMBER.hot]);
  if (d.trim && (Math.abs(d.trim.dRadiusKm) > 1e-9 || Math.abs(d.trim.dPhaseDeg) > 1e-9)) {
    rows.push([`TRIM ${signed(d.trim.dRadiusKm)} KM`, AMBER.mid]);
    rows.push([`     ${signed(d.trim.dPhaseDeg, 1)}°`, AMBER.mid]);
  }
  if (d.free) {
    rows.push([`REL ${hudSpeed(d.free.relSpeedKms)}`, AMBER.hot]);
    if (d.free.nearest) rows.push([`NEAR ${d.free.nearest.toUpperCase()}`, AMBER.mid]);
    if (d.free.parked) rows.push(['PARKED', AMBER.mid]);
  }
  if (d.flight) {
    rows.push([`TO ${d.flight.to.toUpperCase()}`, AMBER.white]);
    rows.push([d.flight.phase === 'hold' ? `BURN IN ${d.flight.wait} S` : d.flight.phase === 'arrived' ? 'ARRIVED' : `ETA ${d.flight.remaining} S`, AMBER.hot]);
  } else if (d.plan) {
    rows.push([`PLAN ▸ ${d.plan.to.toUpperCase()}`, AMBER.mid]);
  }
  if (d.note) rows.push([d.note, AMBER.mid]);
  if (d.burn && lit(now)) rows.push([`BURN ${d.burn.toUpperCase()}`, AMBER.white]);
  rows.slice(0, 12).forEach(([s, color], i) => text(ctx, s, fx, y + 16 + i * 11, color, fw));
  // A transfer's progress along the foot.
  if (d.flight && d.flight.phase !== 'hold') {
    const by = rect.y + rect.h - 10;
    const bw = rect.w - 8;
    box(ctx, x, by, bw, 7, AMBER.dim);
    const f = Math.round((bw - 4) * Math.max(0, Math.min(1, d.flight.pct / 100)));
    ctx.fillStyle = AMBER.hot;
    if (f > 0) ctx.fillRect(x + 2, by + 2, f, 3);
  }
}

// ── RADAR ────────────────────────────────────────────────────────────────────

/** The ranges RADAR's scope steps through, km: up to across the highest
 *  orbit slots and back (two stations on opposite sides of the planet's
 *  farthest ring are under 400,000 km apart). */
export const RADAR_RANGES = [
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000,
] as const;

/** The scope's range: the smallest step that holds the three nearest contacts
 *  (all of them when fewer), with a little room; 50 km with nothing near. */
export function radarRange(distancesKm: readonly number[]): number {
  const near = [...distancesKm].filter((k) => Number.isFinite(k) && k >= 0).sort((a, b) => a - b).slice(0, 3);
  if (near.length === 0) return 50;
  const want = near[near.length - 1]! * 1.15;
  return RADAR_RANGES.find((r) => r >= want) ?? RADAR_RANGES[RADAR_RANGES.length - 1]!;
}

/** Where a mark's tag starts (a contact's name, TRAJECTORY's ALT): right of
 *  the mark, or left of it where it would run past the plot's edge into the
 *  text beside it. */
export function radarTagX(markX: number, tagW: number, scopeRight: number): number {
  return Math.round(markX + 4 + tagW > scopeRight ? markX - 4 - tagW : markX + 4);
}

/** RADAR: the craft at the scope's centre, prograde up, the stations and
 *  ships round it, a sweep going round; the nearest listed beside it. */
export function paintRadarDisplay(ctx: CrtScreenSurface, rect: Rect, track: FlightTrack | null, now = Date.now()): void {
  if (!track) {
    say(ctx, rect, ['NO RADAR FIX', 'NOT IN ORBIT', 'ROUND A PLANET']);
    return;
  }
  const r = Math.floor(Math.min(rect.h - 8, 168) / 2);
  const cx = rect.x + 4 + r;
  const cy = rect.y + Math.floor(rect.h / 2);
  const contacts = [...track.contacts].sort((a, b) => a.km - b.km);
  const range = radarRange(contacts.map((c) => c.km));
  // The scope: rings, the cross, the sweep with a fading wake.
  disc(ctx, cx, cy, r, AMBER.black);
  circle(ctx, cx, cy, r, AMBER.mid);
  circle(ctx, cx, cy, Math.round((r * 2) / 3), AMBER.dim, 3);
  circle(ctx, cx, cy, Math.round(r / 3), AMBER.dim, 3);
  line(ctx, cx - r, cy, cx + r, cy, AMBER.deep);
  line(ctx, cx, cy - r, cx, cy + r, AMBER.deep);
  const sweep = ((now / 1000) * 1.6) % (2 * Math.PI);
  const wake = [AMBER.deep, AMBER.dim, AMBER.mid];
  wake.forEach((color, i) => {
    const a = sweep - (wake.length - 1 - i) * 0.09;
    line(ctx, cx, cy, cx + r * Math.cos(a), cy + r * Math.sin(a), color);
  });
  // The craft: a caret pointing prograde.
  dot(ctx, cx, cy - 2, AMBER.white);
  dot(ctx, cx - 1, cy - 1, AMBER.white, 3);
  drawPixelText(ctx, 'PRO', cx - 8, cy - r + 3, AMBER.dim);
  // The contacts in range: stations square, ships a cross; the nearest named.
  let named = 0;
  for (const c of contacts) {
    if (c.km > range) continue;
    const sx = cx + (c.x / range) * r;
    const sy = cy + (c.z / range) * r;
    if ((sx - cx) ** 2 + (sy - cy) ** 2 > (r - 2) ** 2) continue;
    if (c.kind === 'station') dot(ctx, sx - 1, sy - 1, AMBER.white, 3);
    else {
      dot(ctx, sx, sy - 1, AMBER.hot);
      dot(ctx, sx - 1, sy, AMBER.hot, 3);
      dot(ctx, sx, sy + 1, AMBER.hot);
    }
    if (named < 3) {
      named++;
      const tag = c.name.toUpperCase().slice(0, 5);
      drawPixelText(ctx, tag, radarTagX(sx, pixelTextWidth(tag), cx + r), Math.round(sy) - 4, AMBER.hot);
    }
  }
  // The range, and the list.
  const lx = cx + r + 8;
  const lw = rect.x + rect.w - 2 - lx;
  text(ctx, 'RADAR', lx, rect.y + 2, AMBER.white, lw);
  text(ctx, `RNG ${hudRange(range)}`, lx, rect.y + 14, AMBER.hot, lw);
  text(ctx, 'CONTACTS', lx, rect.y + 32, AMBER.mid, lw);
  if (contacts.length === 0) text(ctx, 'NONE', lx, rect.y + 44, AMBER.dim, lw);
  contacts.slice(0, 6).forEach((c, i) => {
    const yy = rect.y + 44 + i * 22;
    text(ctx, `${c.kind === 'station' ? '■' : '+'} ${c.name.toUpperCase()}`, lx, yy, c.km <= range ? AMBER.white : AMBER.mid, lw);
    text(ctx, hudRange(c.km), lx + 8, yy + 10, AMBER.hot, lw - 8);
  });
}
