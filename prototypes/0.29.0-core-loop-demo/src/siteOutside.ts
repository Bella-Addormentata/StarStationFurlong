/**
 * 👻 A module that is being built, as somebody outside in a space suit sees it (fitOutside.ts): what is on it by now, the parts that go on next as
 * ghosts in their places, and the part that one holds there, with the spots where it is welded on.
 *
 * It is drawn as in the room (moduleBuildView.ts), and stands where its room, its door and the tube at that put it.
 */

import * as THREE from 'three';
import { buildConnectorChain, buildVestibule, connectorCentreline, projectionPoseFromWall, setVestibuleOpacity } from './adapter';
import { tubeBodies } from './atlasTubes';
import { halfAlongWall, moduleHalves } from './doorMatch';
import { unitsAt } from './handFitHere';
import { hullBody, type Body } from './hullFitting';
import { computeOctagonProfile } from './hullSection';
import type { UnitsNow } from './buildUnits';
import { fitPieces, type FitPieces } from './fitPieces';
import type { DoorWall } from './doorLayoutDoc';
import type { RoomHalf } from './isoSurroundings';
import { jobIdOf, type DoorBuild, type ModuleBuild } from './moduleBuild';
import type { BuildPart } from './moduleBuildParts';
import { ModuleBuildView, buildSteel, mergedPieces, moduleSite } from './moduleBuildView';
import { disposeAll } from './platedHull';

/** The part that somebody has with them goes here… */
export const MINE = 0x39f0a8;
/** …and this is what else is to come. */
const TO_COME = 0x7fc8ff;
/** A click this much beside a piece still means it, m. */
const BESIDE = 0.18;

export interface Ghost { no: number; mine: boolean }

interface GhostLook {
  mine: boolean;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  /** Around each of its pieces, in the module's own measure. */
  boxes: THREE.Box3[];
}

function drop(object: THREE.Mesh<THREE.BufferGeometry, THREE.Material> | THREE.LineSegments<THREE.BufferGeometry, THREE.Material>): void {
  object.removeFromParent();
  object.geometry.dispose();
  object.material.dispose();
}

/** Where the door is that it hangs on, and how large the module of that is. */
export interface SiteDoor { wall: DoorWall; lateral: number; half: RoomHalf }

export class SiteOutside {
  readonly group = new THREE.Group();
  readonly view: ModuleBuildView;
  readonly name: string;
  readonly pieces: FitPieces;
  /** Its hull, once it is whole: until then one flies in and out between its beams. */
  readonly body: Body;
  /** …and the tube to it, which is there from the start. */
  readonly tubes: readonly Body[];
  now: UnitsNow;
  private readonly parts: readonly BuildPart[];
  /** Turned as the module itself is, whose barrel may lie along x. */
  private readonly over = new THREE.Group();
  private readonly ghosts = new Map<number, GhostLook>();
  private readonly held = new Map<number, THREE.Mesh<THREE.BufferGeometry, THREE.Material>>();
  private readonly tube: THREE.Object3D;
  private clock = 0;

  /** `room`: where the room stands that builds it, for whoever is out there. */
  constructor(public build: ModuleBuild<DoorBuild>, door: SiteDoor, room: { x: number; z: number; rotY: number }) {
    const { doorId, dims, pairing, name, steps } = build.record;
    const farWall = pairing.farWall ?? null;
    const half = moduleHalves(dims);
    const site = moduleSite(half, { wall: pairing.farWall ?? 'y-', lateral: pairing.farLateral ?? 0 });
    this.name = name;
    this.parts = site.parts;
    this.pieces = fitPieces(site.parts, steps);
    this.view = new ModuleBuildView(site);
    const pose = projectionPoseFromWall(door.wall, door.lateral, pairing.segments, farWall, pairing.farLateral ?? 0, farWall ? halfAlongWall(dims, farWall) : undefined, door.half);
    this.view.place(pose);
    const [s, c] = [Math.sin(room.rotY), Math.cos(room.rotY)];
    this.body = hullBody(computeOctagonProfile(half), { x: room.x + pose.x * c + pose.z * s, z: room.z - pose.x * s + pose.z * c, rotY: room.rotY + pose.rotY });
    this.over.position.copy(this.view.group.position);
    this.over.rotation.copy(this.view.group.rotation);
    this.tube = pairing.segments?.length ? buildConnectorChain(doorId, pairing.segments, door) : buildVestibule(doorId, door);
    (this.tube.userData as { isConnectorChain?: boolean }).isConnectorChain = false;
    setVestibuleOpacity(this.tube as THREE.Group, 1);
    this.group.name = `site-${jobIdOf(build.record)}`;
    this.group.position.set(room.x, 0, room.z);
    this.group.rotation.y = room.rotY;
    this.group.add(this.view.group, this.over, this.tube);
    this.group.updateMatrixWorld(true);
    this.tubes = tubeBodies(connectorCentreline(pairing.segments?.length ? pairing.segments : undefined, 1.2).points.map(({ x, z }) => this.tube.localToWorld(new THREE.Vector3(x, 0, z))));
    this.now = unitsAt(build);
  }

  get job(): string {
    return jobIdOf(this.build.record);
  }

  /** What there is of it by now. Whoever put a part on sees it there at once. */
  show(build: ModuleBuild<DoorBuild>, own: readonly number[] = []): void {
    this.build = build;
    this.now = unitsAt(build);
    for (const no of own) for (const piece of this.pieces.of(no)) if (this.pieces.into(piece).every((one) => this.now.on.has(one))) this.view.setOn(piece);
  }

  tick(dt: number): void {
    this.clock += dt;
    this.view.updateFitted(dt, this.now, this.pieces, this.build.crew.length, this.build.state === 'working', true);
    const beat = 0.5 + 0.5 * Math.sin(this.clock * 4);
    for (const { mine, mesh, lines } of this.ghosts.values()) {
      mesh.material.opacity = mine ? 0.2 + 0.16 * beat : 0.1;
      lines.material.opacity = mine ? 0.65 + 0.35 * beat : 0.4;
    }
  }

  /** Show these as ghosts, and no others. */
  haunt(ghosts: readonly Ghost[]): void {
    const wanted = new Map(ghosts.map((ghost) => [ghost.no, ghost.mine]));
    for (const [no, look] of [...this.ghosts]) {
      if (wanted.get(no) === look.mine) continue;
      drop(look.mesh);
      drop(look.lines);
      this.ghosts.delete(no);
    }
    for (const [no, mine] of wanted) if (!this.ghosts.has(no)) this.ghosts.set(no, this.ghostOf(no, mine));
  }

  private geometryOf(pieces: readonly number[]): THREE.BufferGeometry {
    const { steel, glass } = mergedPieces(pieces.map((piece) => this.parts[piece]));
    glass?.dispose();
    return steel;
  }

  private ghostOf(no: number, mine: boolean): GhostLook {
    const pieces = this.pieces.of(no);
    const boxes = pieces.map((piece) => {
      const one = this.geometryOf([piece]);
      one.computeBoundingBox();
      one.dispose();
      return one.boundingBox!.clone();
    });
    const color = mine ? MINE : TO_COME;
    const shape = this.geometryOf(pieces);
    // (Seen through what is before it: a part inside the hull has to be found, too.)
    const mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: !mine, side: THREE.DoubleSide, fog: false }));
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(shape, 35), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: !mine, fog: false }));
    mesh.renderOrder = 5;
    lines.renderOrder = 6;
    this.over.add(mesh, lines);
    return { mine, mesh, lines, boxes };
  }

  /** Which ghost a ray meets first, and how far off. */
  pick(ray: THREE.Ray): { no: number; far: number } | null {
    this.group.updateMatrixWorld();
    const local = ray.clone().applyMatrix4(this.over.matrixWorld.clone().invert());
    const at = new THREE.Vector3();
    let best: { no: number; far: number } | null = null;
    for (const [no, { mine, boxes }] of this.ghosts) {
      for (const box of boxes) {
        const hit = local.intersectBox(box.clone().expandByScalar(BESIDE), at);
        if (!hit) continue;
        // (One's own part goes before the others.)
        const far = local.origin.distanceTo(hit) - (mine ? 1 : 0);
        if (!best || far < best.far) best = { no, far };
      }
    }
    return best;
  }

  /** How far a spot is from a ghost, m. */
  farFrom(no: number, p: THREE.Vector3): number {
    const boxes = this.ghosts.get(no)?.boxes ?? [];
    const local = this.over.worldToLocal(p.clone());
    return boxes.reduce((least, box) => Math.min(least, box.distanceToPoint(local)), Infinity);
  }

  /** The middle of a part, out there. */
  middleOf(no: number): THREE.Vector3 {
    const at = new THREE.Vector3();
    const pieces = this.pieces.of(no);
    for (const piece of pieces) at.add(new THREE.Vector3().setFromMatrixPosition(this.parts[piece].place));
    return this.over.localToWorld(at.divideScalar(Math.max(1, pieces.length)));
  }

  /** So many spots where the part is welded on, the nearest to somebody first, and not all in the same place. */
  spotsOf(no: number, many: number, from: THREE.Vector3): THREE.Vector3[] {
    const local = this.over.worldToLocal(from.clone());
    const all = this.pieces.of(no).flatMap((piece) => this.parts[piece].welds.map((weld) => weld.clone())).sort((a, b) => a.distanceTo(local) - b.distanceTo(local));
    const found: THREE.Vector3[] = [];
    for (const apart of [0.8, 0.3, 0]) for (const weld of all) if (found.length < many && !found.includes(weld) && found.every((one) => one.distanceTo(weld) >= apart)) found.push(weld);
    while (found.length < many) found.push(this.over.worldToLocal(this.middleOf(no)));
    return found.map((spot) => this.over.localToWorld(spot));
  }

  /** Somebody holds these parts in their places: they are there, but not on yet. */
  hold(nos: readonly number[]): void {
    for (const [no, mesh] of [...this.held]) {
      if (nos.includes(no)) continue;
      drop(mesh);
      this.held.delete(no);
    }
    for (const no of nos) {
      if (this.held.has(no) || this.pieces.of(no).length === 0) continue;
      const mesh = new THREE.Mesh(this.geometryOf(this.pieces.of(no)), buildSteel());
      this.over.add(mesh);
      this.held.set(no, mesh);
    }
  }

  dispose(): void {
    this.haunt([]);
    this.hold([]);
    this.view.dispose();
    disposeAll(this.tube);
    this.group.removeFromParent();
  }
}
