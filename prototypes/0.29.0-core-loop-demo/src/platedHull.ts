/**
 * 🛰️ The outside of a module that robots built, finished: the plates, rings
 * and fittings its build ended with (Dorkmo 2026-12-22, the fourth picture),
 * where a module minted whole has octagonHull.ts's plain shell. The pieces
 * are moduleHullParts.ts's and their paint moduleBuildPaint.ts's, for the
 * module as it is by now: its size, its cupolas, its windows, and whatever
 * its doors and its hull carry.
 *
 * All of a hull is two or three meshes. Modules of one shape share their
 * geometry, and each has materials of its own, to fade by itself.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cupolaPlans, cupolaStripRun, type CupolaWall } from './cupola';
import type { DoorWall } from './doorLayoutDoc';
import type { Box } from './furniture';
import { SURFACE_BY_EDGE, computeOctagonProfile, sectionToWorld, surfaceEdge } from './hullSection';
import { buildSteel, mergedPieces } from './moduleBuildView';
import { OUT, barrelOf, finishedPieces, sheet, type HullDoor, type Piece } from './moduleHullParts';
import {
  buildOctagonShell, clampedOpenings, cupolaPanes, newGlassMaterial, type HullWindows, type OctagonShell, type OctagonShellStyle,
} from './octagonHull';
import { joinedDoorsOf, platedRooms, readAtlas, type AtlasPose } from './stationAtlas';

/** A finished module, in its room's own frame. */
export interface PlatedModule {
  halfX: number;
  halfZ: number;
  cupolas: readonly CupolaWall[];
  /** The doors with a tube or a docking port on them. */
  doors: readonly HullDoor[];
  windows?: HullWindows;
  /** The floor plans of what is mounted on its walls (hull.ts). */
  mounted?: readonly Box[];
}

/** The pieces lie in the barrel's frame. A room longer along x than z is that
 *  frame turned a quarter about y: these are its walls there, and which way
 *  `lateral` runs along them. */
const TURNED: Record<DoorWall, readonly [DoorWall, 1 | -1]> = {
  'x+': ['y+', -1], 'x-': ['y-', -1], 'y+': ['x-', 1], 'y-': ['x+', 1],
};

/** Painted steel, what shines on it, and a cupola's clear panes. */
interface Drawing {
  steel: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
  panes: THREE.BufferGeometry | null;
}

function draw({ halfX, halfZ, cupolas, doors, windows = {}, mounted = [] }: PlatedModule): Drawing {
  const profile = computeOctagonProfile({ halfX, halfZ });
  const turned = profile.narrowAxis === 'z';
  const toBarrel = new THREE.Matrix4().makeRotationY(turned ? -Math.PI / 2 : 0);
  const plans = cupolaPlans({ halfX, halfZ }, cupolas);
  const walled = cupolaStripRun(plans, profile.longHalf);
  const openings = SURFACE_BY_EDGE.flatMap((surface, i): Piece[] => {
    const strip = surfaceEdge(profile, surface);
    const out = OUT[turned ? (12 - i) % 8 : i];
    return clampedOpenings(windows[surface], strip, ...walled).map((o) => {
      const { x, y, z } = sectionToWorld(profile.narrowAxis, strip.p0.a + strip.dir.a * o.across, strip.p0.y + strip.dir.y * o.across, o.along);
      const at = new THREE.Vector3(x, y, z).applyMatrix4(toBarrel).addScaledVector(out, 0.05);
      const round = Math.abs(o.w - o.h) < 0.1 && o.r > 0.4 * o.w;
      return round
        ? sheet('porthole', at, out, [o.w + 0.35, 0.2, o.h + 0.35])
        : sheet('window', at, out, [o.w + 0.28, 0.16, o.h + 0.28]);
    });
  });
  const panes = cupolaPanes(plans).map(({ frame, glass }) => ({ frame: frame.applyMatrix4(toBarrel), glass: glass?.applyMatrix4(toBarrel) }));
  const clear = panes.flatMap(({ glass }) => glass ?? []);
  const { steel, glass } = mergedPieces(finishedPieces({
    barrel: barrelOf(profile.narrowHalf, profile.longHalf, walled),
    doors: turned ? doors.map(({ wall, lateral }) => ({ wall: TURNED[wall][0], lateral: lateral * TURNED[wall][1] })) : doors,
    ends: ([-1, 1] as const).filter((sign) => !plans.some((plan) => plan.sign === sign)),
    windows: openings,
    // Equipment stands on a wall, and out from it a little is in its way too.
    taken: mounted.map((b) => new THREE.Box3(
      new THREE.Vector3(b.x0 - 0.3, -0.6, b.z0 - 0.3), new THREE.Vector3(b.x1 + 0.3, 4.4, b.z1 + 0.3),
    ).applyMatrix4(toBarrel)),
  }), panes.map(({ frame }) => frame));
  return { steel, glow: glass, panes: clear.length > 0 ? mergeGeometries(clear, false) : null };
}

/** The last shapes drawn. The views from space and out of the windows are
 *  built again whenever anything on the station changes. */
const KEPT = 16;
const drawings = new Map<string, Drawing>();

function drawingOf(m: PlatedModule): Drawing {
  const key = JSON.stringify([m.halfX, m.halfZ, m.cupolas, m.doors, m.windows, m.mounted]);
  const drawing = drawings.get(key) ?? draw(m);
  drawings.delete(key); // to the end of the line
  drawings.set(key, drawing);
  for (const oldest of [...drawings.keys()].slice(0, -KEPT)) drawings.delete(oldest);
  return drawing;
}

export function buildPlatedHull(m: PlatedModule): OctagonShell {
  const { steel, glow, panes } = drawingOf(m);
  const group = new THREE.Group();
  group.name = 'platedHull';
  if (m.halfX > m.halfZ) group.rotation.y = Math.PI / 2;
  const add = (name: string, geometry: THREE.BufferGeometry | null, material: () => THREE.Material) => {
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material());
    mesh.name = name;
    group.add(mesh);
  };
  add('plated-hull', steel, buildSteel);
  add('plated-hull-glow', glow, () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  add('plated-hull-glass', panes, newGlassMaterial);
  return {
    group,
    dispose: () => {
      for (const mesh of group.children as THREE.Mesh[]) (mesh.material as THREE.Material).dispose();
      group.clear();
    },
  };
}

/** The hulls of the station's other modules as the atlas knows them, one at a
 *  time: plated if robots built the module, else plain, in `style`. */
export function atlasHulls(style: OctagonShellStyle = {}): (pose: AtlasPose) => { shell: OctagonShell; plated: boolean } {
  const atlas = readAtlas();
  const built = platedRooms(atlas);
  return ({ roomId, dims = { cols: 2, rows: 2 }, cupola = [] }) => {
    const half = { halfX: dims.cols * 3, halfZ: dims.rows * 3 };
    const plated = built.has(roomId);
    return {
      plated,
      shell: plated
        ? buildPlatedHull({ ...half, cupolas: cupola, doors: joinedDoorsOf(atlas, roomId) })
        : buildOctagonShell(half, style, {}, cupola),
    };
  };
}
