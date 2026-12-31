/**
 * 🏗️ A module under construction, as it hangs on the door it is built from,
 * or the rings that make one longer: the pieces of moduleBuildParts.ts, put
 * up one after another as the robots work, with a welding arm outside for
 * each robot at it (up to MAX_ARMS). What is taken apart comes down the other
 * way round. The look is Dorkmo's four pictures (2026-12-22), painted by
 * moduleBuildPaint.ts.
 *
 * World places the group at the end of the door's tube, says how far the
 * build is, and fades the whole like any module beside the room. Pieces that
 * are many alike are instances, so a whole module is a few dozen draws.
 */

import * as THREE from 'three';
import type { UnitsNow } from './buildUnits';
import { cupolaPlans, cupolaStripRun, type CupolaWall } from './cupola';
import type { FitPieces } from './fitPieces';
import type { HullFitting } from './hullFitting';
import { fittingParts } from './hullFittingParts';
import { panelShape } from './hullPanelShapes';
import { tankShape } from './hullTankShapes';
import type { RoomHalf } from './isoSurroundings';
import { MAX_ARMS, OFF_WALL, SET_DOWN, modulePieces, pieceDone, torchAt, type BuildPart } from './moduleBuildParts';
import {
  AXIS_Y, OUT, RING_INNER, RING_OUTER, barrelOf, onSide, turnedDoor, type Barrel, type HullDoor, type PanelPart, type PartShape, type Piece, type TankPart,
} from './moduleHullParts';
import { buildPicture, haloPicture, type PatchName } from './moduleBuildPaint';
import { Quads, WHOLE, allOver, bar, bentPath, box, joined, paintFlat, placed, tube, turned, type Range, type Vec } from './paintedGeometry';

/** The size a piece's place stretches it to. */
function sizeOf(p: Piece): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixScale(p.place);
}

// ── The pieces ───────────────────────────────────────────────────────────────

/** The pieces drawn as instances of one unit piece: the picture on each of
 *  its looks. */
const UNIT: Partial<Record<PartShape, (look: number) => THREE.BufferGeometry>> = {
  beam: () => box([1, 1, 1], [0, 0, 0], { out: 'beam', in: 'beam', side: 'beamSide', end: 'beamEnd' }),
  grate: () => box([1, 1, 1], [0, 0, 0], { out: 'grate', in: 'grate', side: 'steel', end: 'steel' }),
  blanket: (look) => box([1, 1, 1], [0, 0, 0], { out: look === 0 ? 'tan0' : 'tan1', in: 'inside', side: 'tan0', end: 'tan0' }),
  plate: (look) => box([1, 1, 1], [0, 0, 0], {
    out: (['plate', 'plateVent', 'wide', 'widePatched', 'dark'] as const)[look], in: 'dark', side: 'dark', end: 'dark',
  }),
};

/** The docking ring: a bolted flange with a lip round the opening. */
export const RING_PROFILE: readonly Range[] = [
  [RING_INNER, -0.25], [RING_INNER, 0.5], [RING_INNER + 0.24, 0.5], [RING_INNER + 0.24, 0.25],
  [RING_OUTER, 0.25], [RING_OUTER, -0.25], [RING_INNER, -0.25],
];

/** A lattice truss `long` metres by `wide` square, along x. */
function lattice(long: number, wide: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = wide / 2;
  const strut = (a: Vec, b: Vec, thick: number) => parts.push(bar(a, b, thick, 'steel'));
  const corners: Range[] = [[h, h], [h, -h], [-h, -h], [-h, h]];
  const bays = 4;
  corners.forEach(([y, z], i) => {
    const [y2, z2] = corners[(i + 1) % 4];
    strut([-long / 2, y, z], [long / 2, y, z], 0.11);
    for (let k = 0; k < bays; k++) {
      const x0 = -long / 2 + (k * long) / bays;
      const x1 = x0 + long / bays;
      strut(k % 2 === 0 ? [x0, y, z] : [x0, y2, z2], k % 2 === 0 ? [x1, y2, z2] : [x1, y, z], 0.07);
      strut([x1 - 0.05, y, z], [x1 - 0.05, y2, z2], 0.09);
    }
  });
  return joined(parts);
}

/** The geometry of an instanced piece's unit, or of one of a kind at its true
 *  size, in its place's frame. */
function shapeOf(p: Piece): THREE.BufferGeometry {
  const size = sizeOf(p);
  const look = p.look ?? 0;
  /** A ring's profile, as wide as this one is. */
  const wide = (profile: readonly Range[]): Range[] => profile.map(([r, h]) => [r * size.x, h]);
  const steel = allOver('steel');
  switch (p.shape) {
    case 'ring':
      return turned(wide(RING_PROFILE), ['dark', 'steel', 'steel', 'bolt', 'bolt', 'bolt'], 32);
    case 'port':
      return joined([
        box([4, 0.2, 3.95], [0, 0, -1.97], { out: 'plate', in: 'plate', side: 'steel', end: 'steel' }),
        // The module's door, shut, as the tube shows it at its far end.
        ...[-1, 1].map((s) => box([1.63, 0.04, 3.5], [s * 0.835, 0.11, -1.76], allOver('dark'))),
        box([0.04, 0.03, 3.5], [0, 0.11, -1.76], allOver('black')),
        placed(turned([[0, -0.5], [1.05, -0.5], [1.05, -0.4], [1.7, -0.4], [1.7, -0.1]], ['steel', 'dark', 'bolt', 'steel'], 20), 0, 0, -2),
      ]);
    case 'truss':
      return lattice(size.x, size.y);
    case 'cap': {
      // From its inner edge to the outer one.
      const at = (i: number) => p.path![i].toArray() as [number, number, number];
      const n = p.path!.length / 2;
      const q = new Quads();
      for (let k = 0; k + 1 < n; k++) q.quad(at(k), at(k + 1), at(n + k + 1), at(n + k), look === 0 ? 'plate' : 'tan0', [k / (n - 1), (k + 1) / (n - 1)]);
      return q.geometry();
    }
    case 'pipe':
      return tube(new THREE.LineCurve3(p.path![0], p.path![1]), 0.1, 'copper', 16);
    case 'cable': {
      const [a, sag, b] = p.path!;
      return tube(new THREE.QuadraticBezierCurve3(a, sag.clone().multiplyScalar(2).sub(a.clone().lerp(b, 0.5)), b), 0.045, look === 0 ? 'red' : 'black', 16, 6);
    }
    case 'conduit': {
      const path = p.path!;
      const patch = look === 0 ? 'copper' : 'greyPipe';
      const collar = (at: THREE.Vector3) => placed(
        turned([[0, 0.05], [0.24, 0.05], [0.24, -0.05], [0, -0.05]], ['steel', 'dark'], 10),
        ...at.toArray(),
        (g) => g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.from)),
      );
      return joined([
        tube(bentPath(path, 0.3), 0.12, patch, 72),
        collar(path[path.length - 1]),
        ...(p.path!.length === 4 ? [collar(path[0])] : []),
      ]);
    }
    case 'porthole': {
      const r = size.x / 2;
      return turned([[r * 0.68, -0.05], [r * 0.68, size.y / 2], [r, size.y / 2], [r, -size.y / 2]], ['dark', 'bolt', 'steel'], 14);
    }
    case 'panel': {
      const face = (['hatch', 'gauges', 'screens', 'vent'] as const)[look];
      const body = box([size.x, size.y, size.z], [0, 0, 0], { ...steel, out: face });
      if (look !== 1) return body;
      // The equipment box has a carrying handle at each end.
      const handle = (s: number, patch: PatchName) => tube(bentPath([
        [s * size.x * 0.5, 0.05, -0.4], [s * (size.x * 0.5 + 0.22), 0.05, -0.4], [s * (size.x * 0.5 + 0.22), 0.05, 0.4], [s * size.x * 0.5, 0.05, 0.4],
      ].map((v) => new THREE.Vector3(...v)), 0.1), 0.05, patch, 24, 6);
      return joined([body, handle(1, 'copper'), handle(-1, 'greyPipe')]);
    }
    case 'antenna': {
      const mast = (x: number, z: number, high: number) => [
        placed(turned([[0, 0.22], [0.14, 0.22], [0.14, 0], [0, 0]], ['steel', 'greyPipe'], 8), x, size.y / 2, z),
        tube(new THREE.LineCurve3(new THREE.Vector3(x, size.y / 2, z), new THREE.Vector3(x, size.y / 2 + high, z)), 0.045, 'greyPipe', 8, 6),
        placed(new THREE.SphereGeometry(0.09, 6, 5).toNonIndexed(), x, size.y / 2 + high, z, (g) => paintFlat(g, 'steel')),
      ];
      return joined([box([size.x, size.y, size.z], [0, 0, 0], { ...steel, out: 'hatch' }), ...mast(0.3, 0.2, 2.6), ...mast(-0.35, 0.1, 1.9)]);
    }
    case 'sidedoor':
      return joined([
        box([size.x, size.y, size.z], [0, 0, 0], { ...steel, out: 'door' }),
        // The step under it.
        tube(bentPath([[-0.7, 0.1, size.z / 2 - 0.1], [-0.7, 0.55, size.z / 2 + 0.1], [0.7, 0.55, size.z / 2 + 0.1], [0.7, 0.1, size.z / 2 - 0.1]].map((v) => new THREE.Vector3(...v)), 0.12), 0.06, 'greyPipe', 24, 6),
      ]);
    case 'window': {
      // A frame round the glass (glowOf), and bars across a long one.
      const RAIL = 0.14;
      const panes = Math.max(1, Math.round(size.x / 1.5));
      return joined([
        ...[-1, 1].map((s) => box([size.x, size.y, RAIL], [0, 0, (s * (size.z - RAIL)) / 2], steel)),
        ...Array.from({ length: panes + 1 }, (_, i) =>
          box([RAIL, size.y, size.z - 2 * RAIL], [(size.x - RAIL) * (i / panes - 0.5), 0, 0], steel)),
      ]);
    }
    case 'bellows': {
      const ribs: Range[] = [];
      for (let k = 0; k <= 12; k++) ribs.push([k % 2 === 0 ? RING_INNER - 0.35 : RING_INNER - 0.05, 0.1 + k * 0.1]);
      const ring: Range[] = [[RING_INNER - 0.35, 1.2], [RING_INNER - 0.35, 1.75], [RING_INNER + 0.3, 1.75], [RING_INNER + 0.3, 1.25], [RING_INNER - 0.35, 1.2]];
      const lugs = Array.from({ length: 8 }, (_, k) => {
        const g = box([0.75, 0.42, 0.16], [0, 1.5, RING_INNER * size.x + 0.36], { ...steel, side: 'bolt' });
        return g.rotateY((k * Math.PI) / 4);
      });
      // Behind it all, the shut hatch with its lamp (glowOf).
      const hatch: Range[] = [[RING_INNER - 0.35, 0.12], [1.35, 0.3], [1.35, 0.42], [0.6, 0.42], [0.6, 0.55], [0, 0.55]];
      return joined([
        turned(wide(ribs), ['dark', 'greyPipe'], 28), turned(wide(ring), ['dark', 'bolt', 'bolt', 'dark'], 28),
        turned(wide(hatch), ['steel', 'dark', 'bolt', 'dark', 'steel'], 20), ...lugs,
      ]);
    }
    case 'tankSkin':
    case 'tankEnd':
    case 'strap':
    case 'foot':
    case 'flange':
    case 'elbow':
      return tankShape(p.shape, size, look);
    case 'panelStand':
    case 'panelFrame':
    case 'panelCells':
    case 'panelLead':
    case 'wingJoint':
    case 'wingBar':
    case 'wingBoom':
    case 'wingSheet':
    case 'wingTie':
      return panelShape(p.shape, size, look);
    default:
      return UNIT[p.shape]!(look);
  }
}

/** Portholes, blue in the slopes and warm in the roof, windows, and the lamp
 *  on the hatch behind the bellows. */
const GLASS = [0x7cc8de, 0xd9a860];
const PANE = 0x4d8ea8;
const LAMP = 0xffd489;

/** What shines on a piece, in its place's frame at its true size. */
function glowOf(p: Piece): Array<{ glass: THREE.BufferGeometry; color: number }> {
  const size = sizeOf(p);
  const flat = (g: THREE.BufferGeometry, high: number) => g.rotateX(-Math.PI / 2).translate(0, high, 0);
  switch (p.shape) {
    case 'porthole': return [{ glass: flat(new THREE.CircleGeometry(size.x * 0.35, 18), 0.04), color: GLASS[p.look ?? 0] }];
    case 'window': {
      // Light falls across the glass at a slant.
      const [w, h] = [size.x - 0.1, size.z - 0.1];
      const slant = new THREE.PlaneGeometry(0.25 * Math.min(w, h), h);
      slant.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, (0.4 * Math.min(w, h)) / h, 0, 0, 0));
      return [
        { glass: flat(new THREE.PlaneGeometry(w, h), 0.04), color: PANE },
        { glass: flat(slant, 0.05), color: GLASS[0] },
      ];
    }
    case 'bellows': return [{ glass: flat(new THREE.CircleGeometry(0.42 * size.x, 18), 0.57), color: LAMP }];
    default: return [];
  }
}

/** Its place without its size, for a geometry at its true size. */
function spotOf(p: Piece): THREE.Matrix4 {
  const size = sizeOf(p);
  return p.place.clone().scale(new THREE.Vector3(1 / size.x, 1 / size.y, 1 / size.z));
}

/** Pieces that will never move again, as one geometry of painted steel and
 *  one of what shines on them, by its color. `plain`: other geometry to be
 *  of the same steel. */
export function mergedPieces(pieces: readonly Piece[], plain: readonly THREE.BufferGeometry[] = []): { steel: THREE.BufferGeometry; glass: THREE.BufferGeometry | null } {
  const steel = joined([
    ...pieces.map((p) => shapeOf(p).applyMatrix4(UNIT[p.shape] ? p.place : spotOf(p))),
    ...plain.map((g) => paintFlat(g.toNonIndexed(), 'steel')),
  ]);
  const lit = pieces.flatMap((p) => glowOf(p).map(({ glass, color }) => {
    const g = glass.applyMatrix4(spotOf(p)).toNonIndexed();
    glass.dispose();
    const { r, g: green, b } = new THREE.Color(color);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [r, green, b]).flat(), 3));
    return g;
  }));
  return { steel, glass: lit.length > 0 ? joined(lit) : null };
}

/** The painted steel every piece is made of. It lights itself a little, so
 *  that a module's dark side reads against space. */
export function buildSteel(): THREE.MeshStandardMaterial {
  const map = buildPicture();
  return new THREE.MeshStandardMaterial({
    map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: map ? 0.42 : 0,
    roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide, fog: false,
  });
}

// ── A welding arm ────────────────────────────────────────────────────────────

/** Arc colours: picture 1's two torches, orange and blue-white. */
const ARCS = [0xffa53d, 0xa8ddff];
const SPARKS = 18;
/** Its shoulder's height over its foot, and its torch's length. */
const SHOULDER = 0.56;
const TORCH = 0.5;
const X = new THREE.Vector3(1, 0, 0);

/** Does the straight way between two places outside a barrel go into it? */
function crosses(b: Barrel, from: THREE.Vector3, to: THREE.Vector3): boolean {
  const off = OUT.map((out, side) => {
    const wall = onSide(b, side, 0, 0).dot(out);
    return [from.dot(out) - wall, to.dot(out) - wall];
  });
  return [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => off.every(([a, z]) => a + (z - a) * t < OFF_WALL - 0.01));
}

class Arm {
  readonly group = new THREE.Group();
  private readonly foot: THREE.Mesh;
  private readonly elbow: THREE.Mesh;
  private readonly upper: THREE.Mesh;
  private readonly fore: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly sparks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly halo: THREE.Sprite;
  private readonly base = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly tip = new THREE.Vector3();
  private placed = false;
  private time: number;
  private nextSparks = 0;

  constructor(steel: THREE.Material, index: number) {
    this.time = index * 1.7;
    const mesh = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, steel);
      this.group.add(m);
      return m;
    };
    const drum = (r: number, wide: number) => turned([[0, wide / 2], [r, wide / 2], [r, -wide / 2], [0, -wide / 2]], ['bolt', 'dark', 'bolt'], 12).rotateX(Math.PI / 2);
    const link = (thick: number) => box([1, thick, thick * 0.8], [0.5, 0, 0], { ...allOver('beam'), end: 'steel' });
    this.foot = mesh(joined([
      box([0.8, 0.3, 0.8], [0, 0.02, 0], { ...allOver('hatch') }),
      box([0.38, 0.4, 0.38], [0, 0.3, 0], allOver('steel')),
      placed(drum(0.29, 0.52), 0, SHOULDER, 0),
    ]));
    this.upper = mesh(link(0.32));
    this.fore = mesh(link(0.26));
    this.elbow = mesh(drum(0.27, 0.46));
    this.head = mesh(joined([
      drum(0.2, 0.34),
      tube(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(TORCH, 0, 0)), 0.07, 'copper', 8, 6),
    ]));
    const arc = ARCS[index % ARCS.length];
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3));
    this.sparks = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({
      color: index % 2 === 0 ? 0xffc46b : 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      color: arc, map: haloPicture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    // Never quite opaque: a light has no solid look for a fade to end on.
    this.sparks.material.userData.baseOpacity = 0.95;
    this.halo.material.userData.baseOpacity = 0.95;
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks, this.halo);
  }

  /** Reach from `at` (its way up `up`) to `torch`. `barrel`: of a module that
   *  people are in. The arm is set down anew then where it has to turn to
   *  stand there, or the straight way goes through the room. */
  reach(dt: number, at: THREE.Vector3, up: THREE.Vector3, torch: THREE.Vector3, welding: boolean, barrel: Barrel | null): void {
    this.time += dt;
    const anew = !this.placed || (barrel && (this.up.dot(up) < 0.99 || crosses(barrel, this.base, at)));
    const ease = anew ? 1 : 1 - Math.exp(-dt * 4);
    this.placed = true;
    this.base.lerp(at, ease);
    this.up.lerp(up, ease).normalize();
    this.tip.lerp(torch, ease);

    const sideways = Math.abs(this.up.x) < 0.9 ? X : new THREE.Vector3(0, 0, 1);
    const right = sideways.clone().addScaledVector(this.up, -sideways.dot(this.up)).normalize();
    this.foot.matrixAutoUpdate = false;
    this.foot.matrix.makeBasis(right, this.up, right.clone().cross(this.up)).setPosition(this.base);

    // Shoulder, elbow and wrist: two links of one length, the elbow held up
    // off whatever the arm stands on, stretched where the way is too far.
    const shoulder = this.base.clone().addScaledVector(this.up, SHOULDER);
    const wrist = this.tip.clone().add(shoulder.clone().sub(this.tip).setLength(TORCH));
    const span = wrist.clone().sub(shoulder);
    const far = Math.max(0.05, span.length());
    const along = span.clone().divideScalar(far);
    const bend = this.up.clone().addScaledVector(along, -this.up.dot(along));
    if (bend.lengthSq() < 0.02) bend.copy(right).addScaledVector(along, -right.dot(along));
    bend.normalize();
    const link = Math.max(1.45, far * 0.56);
    const elbow = shoulder.clone().addScaledVector(span, 0.5).addScaledVector(bend, Math.sqrt(link * link - (far * far) / 4));
    const axis = along.clone().cross(bend);
    this.lay(this.upper, shoulder, elbow, axis);
    this.lay(this.fore, elbow, wrist, axis);
    this.lay(this.elbow, elbow, wrist, axis, 1);
    this.lay(this.head, wrist, this.tip, axis, 1);
    this.weld(welding && this.tip.distanceTo(torch) < 0.25);
  }

  /** With nothing in hand it stands as it is, its arc out. */
  rest(): void {
    this.weld(false);
  }

  private lay(m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, axis: THREE.Vector3, long?: number): void {
    const along = to.clone().sub(from);
    const length = along.length() || 1;
    along.divideScalar(length);
    m.matrixAutoUpdate = false;
    m.matrix.makeBasis(along, axis.clone().cross(along), axis).scale(new THREE.Vector3(long ?? length, 1, 1)).setPosition(from);
  }

  /** The arc and its sparks: it burns a couple of seconds, then rests. */
  private weld(on: boolean): void {
    const burning = on && this.time % 2.6 < 2.1;
    this.sparks.visible = burning;
    this.halo.visible = burning;
    if (!burning || this.time < this.nextSparks) return;
    this.nextSparks = this.time + 0.05;
    this.halo.position.copy(this.tip);
    this.halo.scale.setScalar(1.1 + Math.random() * 0.7);
    const at = this.sparks.geometry.getAttribute('position');
    const way = new THREE.Vector3();
    for (let i = 0; i < SPARKS; i++) {
      way.randomDirection();
      if (way.dot(this.up) < 0) way.negate(); // off what it welds
      const near = 0.12 + Math.random() * 0.35;
      const far = near + 0.08 + Math.random() * 0.3;
      at.setXYZ(i * 2, this.tip.x + way.x * near, this.tip.y + way.y * near, this.tip.z + way.z * near);
      at.setXYZ(i * 2 + 1, this.tip.x + way.x * far, this.tip.y + way.y * far, this.tip.z + way.z * far);
    }
    at.needsUpdate = true;
  }
}

// ── The site ─────────────────────────────────────────────────────────────────

/** One piece as drawn: an instance of its kind's mesh, or an object, or
 *  neither for a seam. */
interface Drawn {
  part: BuildPart;
  /** Its number among its step's pieces. */
  k: number;
  mesh?: THREE.InstancedMesh;
  index: number;
  object?: THREE.Object3D;
  done: number;
}

/** A fuel tank's pieces, and a solar panel's: as many alike as there are of
 *  them being built. */
const FITTING_PARTS: ReadonlySet<PartShape> = new Set<TankPart | PanelPart>([
  'tankSkin', 'tankEnd', 'strap', 'foot', 'flange', 'elbow',
  'panelStand', 'panelFrame', 'panelCells', 'panelLead', 'wingJoint', 'wingBar', 'wingBoom', 'wingSheet', 'wingTie',
]);
const isOneOfMany = ({ shape }: Piece): boolean => UNIT[shape] !== undefined || FITTING_PARTS.has(shape);

/** Pieces of one kind are instances of one mesh: a unit piece stretched to
 *  their sizes, or one at the size they all have. */
function kindOf(p: BuildPart): string {
  return UNIT[p.shape] ? `${p.shape}${p.look}` : `${p.shape}${p.look} ${sizeOf(p).toArray().map((m) => m.toFixed(3))}`;
}

export const smooth = (t: number) => t * t * (3 - 2 * t);
const GONE = new THREE.Matrix4().makeScale(0, 0, 0);
/** A piece that somebody else fitted is brought in and on in so long, s. */
const BRING_S = 1.4;

/** What the robots put together at a place, piece by piece. */
export interface Site {
  parts: readonly BuildPart[];
  /** The module's, which the pieces are laid out on. `turned`: it lies along x. */
  barrel: Barrel;
  turned: boolean;
  /** The work is on the outside of a module that people are in. */
  closed?: boolean;
}

/** A module of this half-size as a barrel, as far as it has walls. */
export function barrelIn({ halfX, halfZ }: RoomHalf, cupolas: readonly CupolaWall[]): Pick<Site, 'barrel' | 'turned'> {
  const turned = halfX > halfZ;
  const [wide, long] = turned ? [halfZ, halfX] : [halfX, halfZ];
  return { turned, barrel: barrelOf(wide, long, cupolaStripRun(cupolaPlans({ halfX, halfZ }, cupolas), long)) };
}

/** A module of this half-size, hanging on its door `birth`. One that is taken
 *  apart may have had a cupola since, and tanks and panels put on its outside,
 *  which come off before anything else does. */
export function moduleSite(half: RoomHalf, birth: HullDoor, cupolas: readonly CupolaWall[] = [], outside: readonly HullFitting[] = []): Site {
  const { barrel, turned } = barrelIn(half, cupolas);
  const pieces = modulePieces(barrel, turned ? turnedDoor(birth) : birth);
  const last = Math.max(...pieces.map(({ step }) => step));
  return { barrel, turned, parts: [...pieces, ...hullSite(half, cupolas, outside).parts.map((part) => ({ ...part, step: last }))] };
}

/** Fuel tanks or solar panels on the outside of a module of this half-size. */
export function hullSite(half: RoomHalf, cupolas: readonly CupolaWall[], outside: readonly HullFitting[]): Site {
  const { barrel, turned } = barrelIn(half, cupolas);
  return { barrel, turned, closed: true, parts: fittingParts(barrel, turned ? 'z' : 'x', outside) };
}

export class ModuleBuildView {
  readonly group = new THREE.Group();
  private readonly drawn: Drawn[] = [];
  private readonly counts: number[] = [];
  private readonly arms: Arm[] = [];
  private readonly steel: THREE.MeshStandardMaterial;
  /** Steps done, as drawn: it follows what World says. */
  private shown = -1;
  private hands = 1;
  /** Its barrel lies along the module, which may lie along x. */
  private readonly turn: number;
  /** Of a module that people are in. */
  private readonly inside: Barrel | null;

  constructor({ parts, barrel, turned, closed = false }: Site) {
    this.group.name = 'moduleBuild';
    this.steel = buildSteel();
    this.steel.alphaTest = 0.5; // the floor's grating
    this.turn = turned ? Math.PI / 2 : 0;
    this.inside = closed ? barrel : null;
    // All of it, with the room its bellows and antennas take: what the camera
    // must see to draw any of it.
    const whole = new THREE.Sphere(
      new THREE.Vector3(0, AXIS_Y, 0),
      Math.hypot(barrel.long, Math.max(...barrel.outline.map((p) => Math.hypot(p.a, p.y - AXIS_Y)))) + 3,
    );
    const at = new THREE.Vector3();
    const kinds = new Map<string, BuildPart[]>();
    for (const part of parts) {
      this.counts[part.step] = (this.counts[part.step] ?? 0) + 1;
      if (!isOneOfMany(part)) continue;
      whole.radius = Math.max(whole.radius, at.setFromMatrixPosition(part.place).distanceTo(whole.center) + sizeOf(part).length() / 2);
      const kind = kindOf(part);
      kinds.set(kind, [...(kinds.get(kind) ?? []), part]);
    }
    const meshes = new Map<string, { mesh: THREE.InstancedMesh; next: number }>();
    for (const [kind, alike] of kinds) {
      const mesh = new THREE.InstancedMesh(shapeOf(alike[0]), this.steel, alike.length);
      mesh.boundingSphere = whole;
      this.group.add(mesh);
      meshes.set(kind, { mesh, next: 0 });
    }
    const upTo: number[] = [];
    for (const part of parts) {
      const k = (upTo[part.step] = (upTo[part.step] ?? -1) + 1);
      if (part.shape === 'seam') {
        this.drawn.push({ part, k, index: 0, done: 0 });
        continue;
      }
      const kind = meshes.get(kindOf(part));
      if (kind) {
        kind.mesh.setMatrixAt(kind.next, GONE);
        this.drawn.push({ part, k, mesh: kind.mesh, index: kind.next++, done: 0 });
        continue;
      }
      const object = this.single(part);
      object.visible = false;
      this.group.add(object);
      this.drawn.push({ part, k, index: 0, object, done: 0 });
    }
    this.group.traverse((o) => { o.raycast = () => {}; });
  }

  /** How many steps are done, as drawn. */
  get steps(): number {
    return Math.max(0, this.shown);
  }

  /** Where the module stands, and how it is turned. */
  place(at: { x: number; z: number; rotY: number }): void {
    this.group.position.set(at.x, 0, at.z);
    this.group.rotation.y = at.rotY + this.turn;
  }

  /** A piece drawn on its own. Its geometry is at true size, so its place
   *  keeps only the turn and the spot. */
  private single(part: BuildPart): THREE.Object3D {
    const mesh = new THREE.Mesh(shapeOf(part), this.steel);
    mesh.matrixAutoUpdate = false;
    for (const { glass, color } of glowOf(part)) mesh.add(new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide })));
    return mesh;
  }

  /**
   * Draw the build `at` steps done (1.25: a quarter into the second), with
   * `robots` at it and `working` or waiting. It follows a step or so behind
   * small changes and jumps to large ones.
   */
  update(dt: number, at: number, robots: number, working: boolean): void {
    const last = this.counts.length;
    const goal = THREE.MathUtils.clamp(at, 0, last);
    const fresh = this.shown < 0;
    this.shown = fresh || Math.abs(goal - this.shown) > 0.12
      ? goal
      : this.shown + (goal - this.shown) * Math.min(1, dt * 2.5);
    // The holes in the picture stay holes, and nothing more, as World fades it.
    this.steel.alphaTest = Math.max(0.01, this.steel.opacity / 2);
    // A crew that stops leaves the pieces it was at as they are.
    if (working || fresh) this.hands = THREE.MathUtils.clamp(robots, 1, MAX_ARMS);
    const step = Math.min(last - 1, Math.floor(this.shown));
    const part = this.shown - step;
    const touched = new Set<THREE.InstancedMesh>();
    const inHand: Drawn[] = [];
    for (const d of this.drawn) {
      const [from, to] = d.part.during ?? WHOLE;
      let done = d.part.step < step ? 1 : d.part.step > step ? 0 : pieceDone(d.k, this.counts[step], (part - from) / (to - from), this.hands);
      // The truss comes off as the next step begins.
      if (d.part.jig && step > d.part.step) done = step > d.part.step + 1 ? 0 : SET_DOWN * Math.max(0, 1 - part * 10);
      if (done > 0 && done < 1 && !d.part.jig) inHand.push(d);
      if (done === d.done) continue;
      d.done = done;
      this.put(d);
      if (d.mesh) touched.add(d.mesh);
    }
    for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;

    const hands = this.hands;
    this.workArms(dt, goal >= last ? 0 : Math.min(hands, robots), (i) => inHand.find((d) => d.k % hands === i), working);
  }

  /**
   * 🧑‍🏭 The same of a module that players fit parts to by hand, too (buildUnits.ts): which parts are on `now`, and which the robots at work
   * have in hand. `pieces`: which of the pieces each part is (fitPieces.ts). `isOut`: the truss that holds the frame is out before there is
   * anything on it, for whoever comes to put it there.
   */
  updateFitted(dt: number, now: UnitsNow, pieces: FitPieces, robots: number, working: boolean, isOut = false): void {
    const fresh = this.shown < 0;
    this.shown = now.step;
    this.steel.alphaTest = Math.max(0.01, this.steel.opacity / 2);
    const share = new Map<number, number>();
    const inHand: Array<number | undefined> = [];
    for (const { no, done } of now.busy) {
      const its = pieces.of(no);
      its.forEach((piece, k) => share.set(piece, pieceDone(k, its.length, done, 1)));
      inHand.push(its.find((piece) => share.get(piece)! < 1));
    }
    const jigOut = now.step === 0 && (isOut || now.on.size > 0 || now.busy.length > 0);
    const touched = new Set<THREE.InstancedMesh>();
    this.drawn.forEach((d, i) => {
      const into = pieces.into(i);
      const isOn = d.part.jig ? jigOut : into.length > 0 ? into.every((no) => now.on.has(no)) : d.part.step < now.step;
      const goal = isOn ? 1 : d.part.jig ? 0 : share.get(i) ?? 0;
      const done = fresh ? goal : d.done + THREE.MathUtils.clamp(goal - d.done, -dt / 0.4, dt / BRING_S);
      if (done === d.done) return;
      d.done = done;
      this.put(d);
      if (d.mesh) touched.add(d.mesh);
    });
    for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;
    this.workArms(dt, Math.min(MAX_ARMS, robots, inHand.length), (i) => (inHand[i] === undefined ? undefined : this.drawn[inHand[i]]), working);
  }

  /** 🧑‍🏭 A piece that somebody held there until now is on: it doesn't come in from anywhere. */
  setOn(piece: number): void {
    const d = this.drawn[piece];
    if (!d || d.done === 1) return;
    d.done = 1;
    this.put(d);
    if (d.mesh) d.mesh.instanceMatrix.needsUpdate = true;
  }

  private workArms(dt: number, crew: number, pieceOf: (arm: number) => Drawn | undefined, working: boolean): void {
    while (this.arms.length < crew) {
      const arm = new Arm(this.steel, this.arms.length);
      arm.group.visible = false; // until there is a first piece to stand on
      arm.group.traverse((o) => { o.raycast = () => {}; });
      this.arms.push(arm);
      this.group.add(arm.group);
    }
    const torch = new THREE.Vector3();
    this.arms.forEach((arm, i) => {
      const at = pieceOf(i);
      arm.group.visible = i < crew && (at !== undefined || arm.group.visible);
      if (!arm.group.visible) return;
      if (!at) {
        arm.rest();
        return;
      }
      const { foot, welding } = torchAt(at.part, at.done, torch);
      arm.reach(dt, foot.at, foot.up, torch, working && welding, this.inside);
    });
  }

  /** Put a piece where it is by now: brought in from outside, then in place. */
  private put(d: Drawn): void {
    const { part, done } = d;
    const inPlace = smooth(THREE.MathUtils.clamp(done / SET_DOWN, 0, 1));
    const m = GONE.clone();
    if (done > 0) {
      const size = sizeOf(part);
      m.copy(part.place);
      if (!UNIT[part.shape]) m.scale(new THREE.Vector3(1 / size.x, 1 / size.y, 1 / size.z));
      if (inPlace < 1) {
        const at = new THREE.Vector3().setFromMatrixPosition(part.place).addScaledVector(part.from, (1 - inPlace) * 1.8);
        m.scale(new THREE.Vector3().setScalar(Math.min(1, 0.2 + inPlace * 1.6))).setPosition(at);
      }
    }
    if (d.mesh) d.mesh.setMatrixAt(d.index, m);
    if (d.object) {
      d.object.matrix.copy(m);
      d.object.visible = done > 0;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
      (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
    });
    this.group.removeFromParent();
  }
}
