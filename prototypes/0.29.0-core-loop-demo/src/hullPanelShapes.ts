/**
 * ☀️ The shapes of the solar panels on the outside of a module, after
 * Dorkmo's three pictures (2026-12-24): framed panels that lie along the hull,
 * and wings that reach out from it on a lattice boom, their cells on long
 * sheets with an orange hem between two crossbars.
 *
 * Each shape is made for the size of its piece, in the piece's own frame: x
 * along the module, y out of the hull. hullPanelParts.ts has the pieces.
 *
 * Geometry only, painted by moduleBuildPaint.ts.
 */

import * as THREE from 'three';
import { BOOM, FOOT_SLIM, FOOT_WIDE, TILT, WING_ROOT, hubAt } from './hullPanel';
import type { PanelPart } from './moduleHullParts';
import type { PatchName } from './moduleBuildPaint';
import { Quads, allOver, bar, bentPath, box, joined, tube, turned, type Range, type Vec } from './paintedGeometry';

/** What stands on the hull ends this far off its plane, or it shows through
 *  the walls of the room (hullTankShapes.ts has the same). */
const CLEAR = 0.02;

// ── A panel along the hull ───────────────────────────────────────────────────

/** How wide the rail round it is, and the gold one between two lengths. */
const RAIL = 0.2;
const SEAM = 0.16;
/** About the size of one cell, and how many along make up a panel. */
const CELL = 0.8;
const CELLS = 3;
/** How many cells the painted patch has, along and across. */
const PAINTED: Range = [8, 4];

const edged = (patch: PatchName, side: PatchName = patch) => ({ ...allOver(side), out: patch });

/** A length of a panel's frame, open in the middle. `look` 1: another length
 *  goes on from its far end, behind a gold rail. */
function frame({ x: long, y: thick, z: wide }: THREE.Vector3, look: number): THREE.BufferGeometry {
  const rails = [-1, 1].map((s) => box([long, thick, RAIL], [0, 0, (s * (wide - RAIL)) / 2], edged('steelStrap', 'darkRail')));
  const end = (s: number) => box([RAIL, thick, wide - 2 * RAIL], [(s * (long - RAIL)) / 2, 0, 0], edged('steel', 'darkRail'));
  // What the cells lie on, and closes it from below.
  const back = box([long - 0.02, 0.04, wide - 0.02], [0, -thick / 2 + 0.03, 0], allOver('dark'));
  const bolts = [-1, 1].flatMap((s) => [-1, 1].map((t) =>
    box([RAIL * 0.9, 0.02, RAIL * 0.9], [(s * (long - RAIL)) / 2, thick / 2 + 0.01, (t * (wide - RAIL)) / 2], allOver('bolt'))));
  const seam = look === 1
    ? [box([SEAM, thick + 0.05, wide - 2 * RAIL + 0.04], [long / 2, 0.02, 0], { ...allOver('brass'), out: 'goldRail' })]
    : [];
  return joined([...rails, end(-1), end(1), back, ...bolts, ...seam]);
}

/** The cells of a length, as they lie in its frame. */
function cells({ x: long, z: wide }: THREE.Vector3, look: number): THREE.BufferGeometry {
  const [w, d] = [long - 2 * RAIL, wide - 2 * RAIL];
  const panels = Math.max(1, Math.round(w / (CELL * CELLS)));
  const across = Math.max(1, Math.round(d / CELL));
  const each = w / panels;
  const LINE = 0.07;
  const q = new Quads();
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < panels; i++) {
    const [x0, x1] = [-w / 2 + i * each, -w / 2 + (i + 1) * each];
    // Another part of the patch for each, so that no two next to each other
    // shine alike.
    const from = ((i + look) * CELLS) % (PAINTED[0] - CELLS + 1);
    const strips = Math.ceil(across / PAINTED[1]);
    for (let k = 0; k < strips; k++) {
      const rows = Math.min(PAINTED[1], across - k * PAINTED[1]);
      const [z0, z1] = [d / 2 - (d * k * PAINTED[1]) / across, d / 2 - (d * (k * PAINTED[1] + rows)) / across];
      q.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], 'cells',
        [from / PAINTED[0], (from + CELLS) / PAINTED[0]], [0, rows / PAINTED[1]]);
    }
    if (i > 0) parts.push(box([LINE, 0.02, d], [x0, 0.006, 0], allOver('pale')));
  }
  const rim = [
    ...[-1, 1].map((s) => box([w, 0.02, LINE], [0, 0.006, (s * (d - LINE)) / 2], allOver('pale'))),
    ...[-1, 1].map((s) => box([LINE, 0.02, d], [(s * (w - LINE)) / 2, 0.006, 0], allOver('pale'))),
  ];
  return joined([q.geometry(), ...parts, ...rim]);
}

/** What a panel stands on: a rail under it from side to side on two legs, with
 *  copper plates between them and the hull. Its origin is on the hull; `y` is
 *  how high the panel's underside is at its near edge. `look` 1: it is turned
 *  up, away from the hull towards +z, and 2 towards −z. */
function stand({ x: thick, y: high, z: wide }: THREE.Vector3, look: number): THREE.BufferGeometry {
  const tilt = look === 0 ? 0 : TILT;
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
  /** Under the panel, `t` of its half width from its middle. */
  const under = (t: number, off = 0): Range => [high + (wide / 2) * sin * (1 + t) - off * cos, (wide / 2) * cos * t + off * sin];
  const near = look === 0 ? -0.6 : -0.8;
  const legs: Array<readonly [foot: number, head: Range]> = [[near * 0.75, under(near, 0.1)], [0.42, under(0.72, 0.1)]];
  const at = (x: number, [y, z]: Range): Vec => [x, y, z];
  const g = joined([
    bar(at(0, under(-0.9, 0.07)), at(0, under(0.9, 0.07)), thick, 'steel'),
    ...legs.flatMap(([foot, head]) => [
      box([thick * 2.6, 0.08, 0.5], [0, CLEAR + 0.04, (foot * wide) / 2], { ...allOver('steel'), out: 'bolt' }),
      bar([0, 0.1, (foot * wide) / 2], at(0, head), thick * 0.8, 'steel'),
    ]),
    gusset(thick * 0.45, [[0.08, (legs[0][0] * wide) / 2], under(near + 0.5, 0.12), legs[0][1]]),
    gusset(thick * 0.45, [[0.08, (legs[1][0] * wide) / 2], legs[1][1], under(0.25, 0.12)]),
  ]);
  return look === 2 ? g.rotateY(Math.PI) : g;
}

/** A plate of copper, `thick`, with its corners at these (y, z). */
function gusset(thick: number, [a, b, c]: readonly [Range, Range, Range]): THREE.BufferGeometry {
  const q = new Quads();
  const at = (x: number, [y, z]: Range): Vec => [x, y, z];
  for (const x of [-thick / 2, thick / 2]) q.quad(at(x, a), at(x, b), at(x, c), at(x, c), 'gusset');
  return q.geometry();
}

/** The cable's way from under a panel's end into the hull: a drum, and a copper
 *  pipe from it. `x`: how far it reaches past the panel. */
function lead({ x: reach, y: high, z: wide }: THREE.Vector3): THREE.BufferGeometry {
  const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  const r = wide / 2;
  const drum = turned([[0, 0.16], [2.1 * r, 0.16], [2.1 * r, 0], [1.6 * r, 0], [1.6 * r, -0.6]], ['brassBolt', 'brass', 'brass', 'steel'], 10)
    .rotateZ(-Math.PI / 2).translate(0, high, 0);
  const collar = (at: number) => turned([[0, 0.09], [1.7 * r, 0.09], [1.7 * r, 0], [0, 0]], ['brass', 'brass', 'brass'], 10).translate(reach, at, 0);
  return joined([
    drum,
    tube(bentPath([V(0, high), V(reach, high), V(reach, CLEAR)], 2.6 * r), r, 'fuelPipe', 24),
    collar(CLEAR), collar(high * 0.42),
  ]);
}

// ── A wing ───────────────────────────────────────────────────────────────────

/** The joint a wing turns on. `look` 0 is bolted to a wall, 1 stands on the
 *  roof or hangs from the underside, 2 does so on a slim foot. */
function joint(look: number): THREE.BufferGeometry {
  const collar = turned(
    [[0, WING_ROOT - 0.75], [0.62, WING_ROOT - 0.75], [0.74, WING_ROOT - 0.68], [0.74, WING_ROOT + 0.52], [0.66, WING_ROOT + 0.58], [0.5, WING_ROOT + 0.58], [0.5, WING_ROOT + 0.3], [0, WING_ROOT + 0.3]],
    ['steelLight', 'steelLight', 'steelStrap', 'steelLight', 'steelLight', 'dark', 'dark'], 18,
  );
  if (look === 0) {
    return joined([
      box([2.7, 0.1, 3.3], [0, CLEAR + 0.05, 0], edged('plate', 'steel')),
      ...doorway(),
      box([2.05, 0.2, 2.05], [0, CLEAR + 0.24, 0], edged('hatch', 'steel')),
      turned([[0.96, 0.3], [0.96, 0.95], [0.86, 1.04], [0.52, 1.04]], ['bolt', 'steelLight', 'dark'], 16),
      turned([[0.5, 1.0], [0.5, WING_ROOT - 0.7]], ['steelLight'], 16),
      turned([[0.5, 1.95], [0.7, 1.95], [0.7, 2.3], [0.5, 2.3]], ['dark', 'steelStrap', 'dark'], 16),
      collar,
    ]);
  }
  const cheek = (s: number) => {
    const [out, back] = [s * 0.66, s * 0.46];
    const face: Range[] = [[0.98, 0.72], [0.98, -0.72], [2.0, -0.42], [2.28, -0.2], [2.28, 0.2], [2.0, 0.42]];
    const q = new Quads();
    const at = (x: number, i: number): Vec => [x, face[i][0], face[i][1]];
    for (const x of [out, back]) {
      q.quad(at(x, 0), at(x, 1), at(x, 2), at(x, 5), 'steelLight');
      q.quad(at(x, 5), at(x, 2), at(x, 3), at(x, 4), 'steel');
    }
    face.forEach((_, i) => q.quad(at(back, i), at(out, i), at(out, (i + 1) % 6), at(back, (i + 1) % 6), 'dark'));
    const hub = turned([[0, 0.1], [0.26, 0.1], [0.26, -0.1]], ['bolt', 'steelStrap'], 12).rotateZ(-s * Math.PI / 2).translate(s * 0.7, 1.95, 0);
    return joined([q.geometry(), hub]);
  };
  const rim = look === 1 ? [FOOT_WIDE, 1.42, 1.32] : [FOOT_SLIM, 1.08, 1.05];
  return joined([
    turned([[0, CLEAR], [rim[0], CLEAR], [rim[0], 0.34], [rim[1], 0.34], [rim[1], 0.46], [rim[2], 0.72], [1.02, 0.72], [1.02, 0.98], [0, 0.98]],
      ['dark', 'steelStrap', 'bolt', 'dark', 'steelLight', 'steel', 'steelStrap', 'steel'], 22),
    cheek(-1), cheek(1),
    box([0.86, 0.9, 0.7], [0, 1.95, 0], allOver('steel')),
    turned([[0.46, 2.2], [0.46, WING_ROOT - 0.7]], ['steelLight'], 14),
    collar,
  ]);
}

/** The frame round a joint on a wall, like a doorway's, its corners cut off. */
function doorway(): THREE.BufferGeometry[] {
  const [x, z, cut] = [1.45, 1.8, 0.7];
  const corners: Range[] = [[-x + cut, -z], [x - cut, -z], [x, -z + cut], [x, z - cut], [x - cut, z], [-x + cut, z], [-x, z - cut], [-x, -z + cut]];
  return corners.map((from, i) => {
    const to = corners[(i + 1) % corners.length];
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]) + 0.12;
    return box([long, 0.42, 0.3], [0, CLEAR + 0.21, 0], edged('steelLight', 'steelStrap'))
      .rotateY(-Math.atan2(to[1] - from[1], to[0] - from[0])).translate((from[0] + to[0]) / 2, 0, (from[1] + to[1]) / 2);
  });
}

/** A crossbar from side to side of a wing, with a block where the two sheets
 *  on one side meet. `look`: how many sheets there are on each side. */
function crossbar({ x: wide, y: thick }: THREE.Vector3, look: number): THREE.BufferGeometry {
  const LENGTH = 3;
  const n = Math.max(1, Math.round(wide / LENGTH));
  const paint = { ...allOver('steelStrap'), end: 'steel' as const };
  const lengths = Array.from({ length: n }, (_, i) => box([wide / n, thick, thick], [wide * ((i + 0.5) / n - 0.5), 0, 0], paint));
  const blocks = look > 1 ? [-1, 1].map((s) => box([0.5, thick * 1.6, thick * 1.6], [s * hubAt(wide), 0, 0], allOver('bolt'))) : [];
  return joined([...lengths, ...blocks]);
}

/** A length of the boom, a lattice along y. */
function boom({ y: long }: THREE.Vector3): THREE.BufferGeometry {
  const h = BOOM / 2;
  const bays = Math.max(1, Math.round(long / 0.86));
  const corners: Range[] = [[h, h], [h, -h], [-h, -h], [-h, h]];
  const parts: THREE.BufferGeometry[] = [];
  corners.forEach(([x, z], i) => {
    const [x2, z2] = corners[(i + 1) % 4];
    parts.push(bar([x, -long / 2, z], [x, long / 2, z], 0.075, 'boom'));
    for (let k = 0; k < bays; k++) {
      const [y0, y1] = [-long / 2 + (k * long) / bays, -long / 2 + ((k + 1) * long) / bays];
      parts.push(bar([x, y0, z], [x2, y0, z2], 0.05, 'boom'));
      parts.push(k % 2 === 0 ? bar([x, y0, z], [x2, y1, z2], 0.045, 'boom') : bar([x2, y0, z2], [x, y1, z], 0.045, 'boom'));
    }
  });
  return joined(parts);
}

/** A length of a sheet of cells, to be seen from both sides. `look` 0 and 1
 *  have pale lines between the cells, 2 and 3 orange ones. The light on it
 *  comes from its far end, on the odd ones from the near one: one after the
 *  other they shine where they meet. */
function sheet({ x: wide, y: long }: THREE.Vector3, look: number): THREE.BufferGeometry {
  const [u0, u1] = look % 2 === 0 ? [0, 1] : [1, 0];
  const [w, l] = [wide / 2, long / 2];
  // The patch lies with the length of the sheet along it.
  return new Quads().quad([-w, -l, 0], [-w, l, 0], [w, l, 0], [w, -l, 0], look < 2 ? 'sheet' : 'sheetGold', [u0, u1]).geometry();
}

/** What runs between two sheets: a dark cable, and the clips that hold them to
 *  it. */
function tie({ x: wide, y: long }: THREE.Vector3): THREE.BufferGeometry {
  const clips = Math.max(1, Math.round(long / 0.75));
  return joined([
    bar([0, -long / 2, 0], [0, long / 2, 0], 0.09, 'black'),
    ...Array.from({ length: clips }, (_, i) => box([wide, 0.05, 0.05], [0, long * ((i + 0.5) / clips - 0.5), 0], allOver('dark'))),
  ]);
}

/** A panel's piece at its true size. */
export function panelShape(shape: PanelPart, size: THREE.Vector3, look: number): THREE.BufferGeometry {
  switch (shape) {
    case 'panelStand': return stand(size, look);
    case 'panelFrame': return frame(size, look);
    case 'panelCells': return cells(size, look);
    case 'panelLead': return lead(size);
    case 'wingJoint': return joint(look);
    case 'wingBar': return crossbar(size, look);
    case 'wingBoom': return boom(size);
    case 'wingSheet': return sheet(size, look);
    case 'wingTie': return tie(size);
  }
}
