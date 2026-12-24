/**
 * ☀️ Solar panels on the outside of a module.
 *
 * Dorkmo's ask (2026-12-24): solar panels made the way the fuel tanks outside
 * are (hullTank.ts). The three pictures with it show two kinds. Framed panels
 * lie along the hull, turned up to the light on the slopes. Wings reach out
 * from a joint on a wall, the roof or the underside: a lattice boom with long
 * sheets of cells on both sides of it.
 *
 * The sizes there are, the measures of one, and the room it takes are here;
 * where one can go is decided in hullFitting.ts, as for the tanks. What one
 * takes to build is in moduleSize.ts, and hullPanelParts.ts has what it looks
 * like.
 *
 * Pure: no DOM, no docs. The station's atlas reads it too, so it imports
 * nothing of the robots' jobs. Pinned by hullPanel.test.ts.
 */

import { ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';
import { SURFACES, middleOfSide, type HullSurface, type OctagonProfile, type SectionPoint } from './hullSection';

/** `flat` lies along the hull, `wing` reaches out from it. */
export type PanelKind = 'flat' | 'wing';

export interface PanelSize {
  kind: PanelKind;
  /** In metres: up the side of the hull for a flat one, along the module for a
   *  wing. */
  wide: number;
  /** In metres: along the module for a flat one, out from it for a wing. */
  long: number;
}

export interface HullPanel extends PanelSize {
  /** The side of the hull it is on… */
  side: HullSurface;
  /** …and where along the module its middle is. */
  along: number;
}

/** How wide a panel can be. A wing has one sheet of cells on each side of its
 *  boom, and two from 9 m. */
export const PANEL_WIDE: Record<PanelKind, readonly number[]> = { flat: [1.5, 3, 4.5, 6], wing: [6, 9, 12] };

/** The shortest and the longest panel, and what lies between two lengths. */
export const PANEL_LONG_MIN = 6;
export const PANEL_LONG_MAX = ROOM_TILE_MAX * TILE_SIZE;
export const PANEL_LONG_STEP: Record<PanelKind, number> = { flat: 2, wing: 6 };

/** The sides a wing can be on. */
export const WING_SIDES: readonly HullSurface[] = ['wall-neg', 'ridge', 'wall-pos', 'floor'];

/** Shape guard: a panel's size as a peer wrote it. */
export function isPanelSize({ kind, wide, long }: Partial<PanelSize>): boolean {
  return (kind === 'flat' || kind === 'wing') && PANEL_WIDE[kind].includes(wide!) && Number.isInteger(long)
    && long! >= PANEL_LONG_MIN && long! <= PANEL_LONG_MAX && long! % PANEL_LONG_STEP[kind] === 0;
}

export function isHullPanel(v: unknown): v is HullPanel {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Partial<HullPanel>;
  return isPanelSize(p) && (p.kind === 'wing' ? WING_SIDES : SURFACES).includes(p.side!)
    && typeof p.along === 'number' && Math.abs(p.along) <= PANEL_LONG_MAX;
}

/** The panels of a module as a peer tells of them: those that make sense, one
 *  to a side. */
export function cleanPanels(v: unknown): HullPanel[] {
  if (!Array.isArray(v)) return [];
  const panels = v.slice(0, SURFACES.length).filter(isHullPanel).map(({ side, kind, wide, long, along }) => ({ side, kind, wide, long, along }));
  return panels.filter(({ side }, i) => panels.findIndex((p) => p.side === side) === i);
}

/** What a side keeps free beside a flat panel, both edges together. */
const EDGES = 0.4;

/** The widest flat panel a side takes. */
export function widestOn(profile: OctagonProfile, side: HullSurface): number {
  const { wide } = middleOfSide(profile, side);
  return Math.max(...PANEL_WIDE.flat.filter((w) => w <= wide - EDGES + 1e-6));
}

// ── Its measures ─────────────────────────────────────────────────────────────

/** How high over the hull a flat panel's frame lies, and how thick it is. */
export const FLAT_HIGH = 0.72;
export const FRAME_THICK = 0.24;

/** On a slope a panel is turned up by this much, to the light: the edge of it
 *  that is lower down stands further off the hull. */
export const TILT = 0.46;

/** How far out of the hull a wing's inner crossbar is, and where its sheets
 *  begin. */
export const WING_ROOT = 3.4;
export const WING_CELLS = WING_ROOT + 0.3;

/** How thick the crossbars are, and the boom from side to side. */
export const CROSSBAR = 0.3;
export const BOOM = 0.8;

/** Half of what a wing's mount takes of its side, along the module and across,
 *  the clamps round it too. */
export const WING_MOUNT = 1.9;
const MOUNT_ACROSS = 1.45;
/** How far past the inner crossbar its collar holds the boom. */
const COLLAR = 0.6;

/** The foot a wing's mount has on the hull: how high it is, and half of how
 *  wide. On the roof and the underside it is round, and slim where the side is
 *  too narrow for the wide one. */
const FOOT_HIGH = 0.5;
const FOOT_ON_WALL = 1.95;
export const FOOT_WIDE = 1.85;
export const FOOT_SLIM = 1.14;

/** …on a side this wide; `upright`: on the roof or the underside. */
export const footOn = (sideWide: number, upright: boolean): number => (!upright ? FOOT_ON_WALL : sideWide / 2 > FOOT_WIDE ? FOOT_WIDE : FOOT_SLIM);

/** Half the width the boom has to itself, and the gap between two sheets. */
const MIDDLE = 0.85;
const BETWEEN = 0.42;
/** How far past the sheets a crossbar reaches. */
const BAR_END = 0.1;

/** The hub between two sheets on one side, from the boom. */
export const hubAt = (wide: number): number => (MIDDLE + wide / 2 - BAR_END) / 2;

/** The sheets of a wing on one side of the boom: their middles, from there,
 *  and how wide one is. */
export function sheetsOf(wide: number): { at: number[]; size: number } {
  const n = wide < 8 ? 1 : 2;
  const size = (wide / 2 - BAR_END - MIDDLE - (n - 1) * BETWEEN) / n;
  return { at: Array.from({ length: n }, (_, i) => MIDDLE + size / 2 + i * (size + BETWEEN)), size };
}

/** Where the cable runs on one side of the boom, from there: between the two
 *  sheets, or between the boom and the only one. */
export const cableAt = (wide: number): number => (sheetsOf(wide).at.length > 1 ? hubAt(wide) : (BOOM / 2 + MIDDLE) / 2);

/** How many square metres of cells a panel has. */
export function cellsOn({ kind, wide, long }: PanelSize): number {
  const across = kind === 'flat' ? wide : 2 * sheetsOf(wide).at.length * sheetsOf(wide).size;
  return Math.round(across * long);
}

/** The square metres of cells on all of these. */
export const cellArea = (panels: readonly PanelSize[]): number => panels.reduce((sum, panel) => sum + cellsOn(panel), 0);

/** The stands under a flat panel, in a row along the module. */
export const standsUnder = ({ long }: Pick<PanelSize, 'long'>): number => Math.max(2, Math.round(long / 3));

// ── The room it takes ────────────────────────────────────────────────────────

/** A stretch of a module's length, with what is there seen from its end. */
export interface Slab {
  outline: readonly SectionPoint[];
  from: number;
  to: number;
}

/** What a panel takes of the space by its module, in the module's own
 *  measure. */
export function panelSlabs(profile: OctagonProfile, { side, along, kind, wide, long }: HullPanel): Slab[] {
  const { at, out, wide: sideWide } = middleOfSide(profile, side);
  // Up the side, where it has a way up.
  const sign = out.a < 0 ? -1 : 1;
  const up: SectionPoint = { a: -out.y * sign, y: out.a * sign };
  /** `s` up the side from its middle and `h` out from it. */
  const spot = (s: number, h: number): SectionPoint => ({ a: at.a + up.a * s + out.a * h, y: at.y + up.y * s + out.y * h });
  const slab = (outline: readonly SectionPoint[], half: number): Slab => ({ outline, from: along - half, to: along + half });
  const box = (half: number, from: number, to: number) => [spot(-half, from), spot(half, from), spot(half, to), spot(-half, to)];
  if (kind === 'wing') {
    return [
      slab(box(footOn(sideWide, Math.abs(out.y) > 0.5), 0, FOOT_HIGH), WING_MOUNT),
      slab(box(MOUNT_ACROSS, 0, WING_ROOT + COLLAR), WING_MOUNT),
      slab(box(BOOM / 2, WING_ROOT - CROSSBAR / 2, wingEnd(long)), wide / 2),
    ];
  }
  const sloping = Math.abs(out.a) > 0.1 && Math.abs(out.y) > 0.1;
  const [sin, cos] = sloping ? [Math.sin(TILT), Math.cos(TILT)] : [0, 1];
  const half = wide / 2;
  const high = FLAT_HIGH + sin * half;
  /** `s` up the panel from its middle and `h` over its underside. */
  const on = (s: number, h: number) => spot(s * cos + h * sin, high - s * sin + h * cos);
  return [
    slab([on(-half, 0), on(half, 0), on(half, FRAME_THICK), on(-half, FRAME_THICK)], long / 2),
    slab([spot(-half * 0.75, 0), spot(half * 0.6, 0), on(half * 0.75, 0), on(-half * 0.85, 0)], long / 2),
  ];
}

/** How far out of the hull a wing ends, its outer crossbar too. */
export const wingEnd = (long: number): number => WING_CELLS + long + CROSSBAR;

/** How far a panel reaches out of the side it is on. */
export function panelReach({ kind, wide, long }: PanelSize): number {
  return kind === 'wing' ? wingEnd(long) : FLAT_HIGH + wide * Math.sin(TILT) + FRAME_THICK;
}

// ── Words ────────────────────────────────────────────────────────────────────

/** "3 m wide, 12 m long". */
export const panelSizeText = ({ wide, long }: PanelSize): string => `${wide} m wide, ${long} m long`;

/** "4 solar panels"; "2 solar wings" where they are nothing else. */
export function panelCount(panels: ReadonlyArray<Pick<PanelSize, 'kind'>>): string {
  const n = panels.length;
  return `${n} solar ${n > 0 && panels.every(({ kind }) => kind === 'wing') ? 'wing' : 'panel'}${n === 1 ? '' : 's'}`;
}

/** "166 m² of solar cells". */
export const cellsText = (panels: readonly PanelSize[]): string => `${cellArea(panels).toLocaleString('en-US')} m² of solar cells`;
