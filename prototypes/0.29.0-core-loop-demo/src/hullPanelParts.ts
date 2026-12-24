/**
 * ☀️ The pieces of the solar panels on the outside of a module (hullPanel.ts):
 * the ones to be seen of a finished one, which platedHull.ts draws with the
 * rest of the hull, and the same in the order the robots put them up, in the
 * steps moduleBuild.ts has: mounts, frames, cells and wiring.
 *
 * In the barrel's own frame, like all of the hull (moduleHullParts.ts).
 *
 * Geometry only: no DOM, nothing drawn. Pinned by hullPanelParts.test.ts.
 */

import * as THREE from 'three';
import { SURFACE_BY_EDGE, type NarrowAxis } from './hullSection';
import {
  BOOM, CROSSBAR, FLAT_HIGH, FOOT_SLIM, FRAME_THICK, TILT, WING_CELLS, WING_MOUNT, WING_ROOT, footOn, hubAt, sheetsOf, standsUnder, type HullPanel, type PanelSize,
} from './hullPanel';
import { OFF_WALL, type BuildPart, type Foot } from './moduleBuildParts';
import { OUT, lay, lengthwise, onSide, type Barrel, type PanelPart, type Piece } from './moduleHullParts';

/** A panel as it is on its module's barrel: the side by its number there, and
 *  where along the barrel its middle is. */
export interface BarrelPanel extends PanelSize {
  side: number;
  z: number;
}

export function panelOnBarrel(narrowAxis: NarrowAxis, { side, along, kind, wide, long }: HullPanel): BarrelPanel {
  const i = SURFACE_BY_EDGE.indexOf(side);
  return { side: narrowAxis === 'x' ? i : (12 - i) % 8, z: along, kind, wide, long };
}

type Part = Omit<BuildPart, 'step'>;
type Work = Pick<BuildPart, 'welds' | 'feet'> & { seam?: boolean };
type Steps = readonly [mounts: Part[], frames: Part[], cells: Part[], wiring: Part[]];

/** `n` stretches of equal length from `from` to `to`: their middles, and how
 *  long one is. */
function split(from: number, to: number, n: number): { at: number[]; size: number } {
  const size = (to - from) / n;
  return { at: Array.from({ length: n }, (_, i) => from + (i + 0.5) * size), size };
}

/** How wide a side of the barrel is. */
function sideWide({ outline }: Barrel, side: number): number {
  const [p, q] = [outline[side], outline[(side + 1) % 8]];
  return Math.hypot(q.a - p.a, q.y - p.y);
}

function piecesOf(b: Barrel, p: BarrelPanel): Steps {
  const out = OUT[p.side];
  const along = lengthwise(out);
  const aside = along.clone().cross(out);
  /** `x` along the module from the panel's middle, `y` out from the hull, `z`
   *  to the side. */
  const at = (x: number, y: number, z = 0) => onSide(b, p.side, 0, p.z, y).addScaledVector(along, x).addScaledVector(aside, z);
  const piece = (shape: PanelPart, look: number, where: THREE.Vector3, size: readonly [number, number, number], from: THREE.Vector3, work: Work, x = along): Part =>
    ({ shape, look, place: lay(where, x, out, size), from: from.clone(), seam: false, ...work });
  if (p.kind === 'wing') return wingOf(p, at, piece, out, aside, sideWide(b, p.side));
  // On a slope it is turned up to the light, off the hull at its lower edge.
  const slope = Math.abs(out.x) > 0.1 && Math.abs(out.y) > 0.1;
  const lower = !slope ? 0 : aside.y < 0 ? 1 : -1;
  const facing = out.clone().multiplyScalar(Math.cos(lower * TILT)).addScaledVector(aside, -Math.sin(lower * TILT));
  /** Over the panel's underside, `y` from it and `z` from its middle. */
  const middle = at(0, FLAT_HIGH + (Math.abs(lower) * Math.sin(TILT) * p.wide) / 2);
  const over = (x: number, y: number, z = 0) => middle.clone().addScaledVector(along, x).addScaledVector(facing, y).addScaledVector(along.clone().cross(facing), z);
  return flatOf(p, at, over, (shape, look, where, size, from, work, x = along) => ({ ...piece(shape, look, where, size, from, work, x), place: lay(where, x, from, size) }), out, facing, along, lower);
}

type At = (x: number, y: number, z?: number) => THREE.Vector3;
type MakePiece = (shape: PanelPart, look: number, where: THREE.Vector3, size: readonly [number, number, number], from: THREE.Vector3, work: Work, x?: THREE.Vector3) => Part;

/** How far past a panel's frame its pipe reaches, at each end. */
const LEAD = 0.55;

function flatOf({ wide, long }: BarrelPanel, at: At, over: At, piece: MakePiece, out: THREE.Vector3, facing: THREE.Vector3, along: THREE.Vector3, lower: number): Steps {
  const PIPE = 0.26;
  const half = long / 2 - LEAD - PIPE;
  const n = Math.max(1, Math.round(long / 7));
  const { at: middles, size } = split(-half, half, n);
  const onHull = (x: number, z = 0): Foot => ({ at: at(x, OFF_WALL, z), up: out.clone() });
  const onTop = (x: number): Foot => ({ at: over(x, FRAME_THICK), up: facing.clone() });
  const side = wide / 2;

  const stands = split(-half, half, standsUnder({ long })).at.map((x) => piece('panelStand', lower === 0 ? 0 : lower > 0 ? 1 : 2, at(x, 0), [0.16, FLAT_HIGH, wide], out, {
    welds: [-1, 1].map((s) => at(x, OFF_WALL, s * wide * 0.24)), feet: [onHull(x + 1), onHull(x + 1)],
  }));
  const frames = middles.map((x, i) => piece('panelFrame', i < n - 1 ? 1 : 0, over(x, FRAME_THICK / 2), [size, FRAME_THICK, wide], facing, {
    seam: true, welds: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => over(x + (s * size) / 2, FRAME_THICK, t * side)),
    feet: [i === 0 ? onHull(x) : onTop(x - size * 0.6)],
  }));
  const cells = middles.map((x, i) => piece('panelCells', i % 2, over(x, FRAME_THICK - 0.05), [size, 0.02, wide], facing, {
    seam: true, welds: [-1, 0, 1].map((s) => over(x + (s * size) / 2.2, FRAME_THICK, -side + 0.1)), feet: [onTop(x)],
  }));
  const wiring = [-1, 1].map((s) => piece('panelLead', 0, at(s * half, 0), [LEAD, FLAT_HIGH - 0.12, PIPE], out, {
    welds: [at(s * half, FLAT_HIGH), at(s * (half + LEAD), OFF_WALL)], feet: [onTop(s * (half - 1)), onHull(s * (half - 0.6), side * 0.5)],
  }, along.clone().multiplyScalar(s)));
  return [stands, frames, cells, wiring];
}

function wingOf({ wide, long }: BarrelPanel, at: At, piece: MakePiece, out: THREE.Vector3, face: THREE.Vector3, sideIs: number): Steps {
  const LENGTH = 6;
  const [from, to] = [WING_CELLS, WING_CELLS + long];
  const { at: lengths, size } = split(from, to, Math.max(1, Math.round(long / LENGTH)));
  const sheets = sheetsOf(wide);
  const upright = Math.abs(out.y) > 0.5;
  const onHull = (x: number): Foot => ({ at: at(x, OFF_WALL), up: out.clone() });
  /** On the boom, `y` out from the hull. */
  const onBoom = (y: number): Foot => ({ at: at(0, y, BOOM / 2), up: face.clone() });
  const ways = [-1, 1] as const;

  const foot = footOn(sideIs, upright);
  const joint = piece('wingJoint', !upright ? 0 : foot > FOOT_SLIM ? 1 : 2, at(0, 0), [1, 1, 1], out, {
    welds: ways.flatMap((s) => ways.map((t) => at(s * foot * 0.6, OFF_WALL + 0.1, t * foot * 0.6))), feet: ways.flatMap(() => [onHull(2.2), onHull(-2.2)]),
  });
  const crossbar = (y: number, foot: Foot) => piece('wingBar', sheets.at.length, at(0, y), [wide, CROSSBAR, CROSSBAR], face, {
    welds: ways.map((s) => at(s * 0.6, y, CROSSBAR / 2)), feet: [foot, foot],
  });
  const booms = lengths.map((y, i) => piece('wingBoom', 0, at(0, y), [BOOM, size, BOOM], face, {
    welds: ways.map((s) => at((s * BOOM) / 2, y - size / 2, BOOM / 2)),
    feet: ways.map(() => (i === 0 ? onHull(1.6) : onBoom(y - size / 2 - 1))),
  }));
  const cells = lengths.flatMap((y, i) => ways.flatMap((s) => sheets.at.map((x, k) => piece(
    'wingSheet', (upright ? 2 : 0) + ((i + (s > 0 ? k : 1 - k)) % 2), at(s * x, y), [sheets.size, size, 0.02], face, {
      seam: true, welds: [-1, 0, 1].map((t) => at(s * (x - sheets.size / 2), y + (t * size) / 2.2)), feet: [onBoom(y)],
    },
  ))));
  const ties = sheets.at.length < 2 ? [] : lengths.flatMap((y) => ways.map((s) => piece('wingTie', 0, at(s * hubAt(wide), y), [0.42, size, 0.05], face, {
    seam: true, welds: [-1, 1].map((t) => at(s * hubAt(wide), y + (t * size) / 2.2)), feet: [onBoom(y)],
  })));
  return [[joint], [crossbar(WING_ROOT, onHull(1.6)), ...booms, crossbar(to + 0.05, onBoom(to - 1))], cells, ties];
}

/** The space a panel takes by the hull. */
export function panelBox(b: Barrel, { side, z, kind, wide, long }: BarrelPanel): THREE.Box3 {
  const [reach, half] = kind === 'flat' ? [wide / 2 - 0.2, long / 2 - 0.05] : [footOn(sideWide(b, side), Math.abs(OUT[side].y) > 0.5) + 0.05, WING_MOUNT + 0.05];
  return new THREE.Box3().setFromPoints([-1, 1].flatMap((s) => [-1, 1].flatMap((t) => [0, FLAT_HIGH].map((y) => onSide(b, side, s * reach, z + t * half, y)))));
}

/** All there is to be seen of a finished panel. */
export function panelPieces(b: Barrel, p: BarrelPanel): Piece[] {
  return piecesOf(b, p).flat();
}

/** The pieces of these panels in building order, one panel after the other in
 *  each step. */
export function panelParts(b: Barrel, panels: readonly BarrelPanel[]): BuildPart[] {
  const all = panels.map((p) => piecesOf(b, p));
  return [0, 1, 2, 3].flatMap((step) => all.flatMap((p) => p[step]).map((part) => ({ ...part, step })));
}
