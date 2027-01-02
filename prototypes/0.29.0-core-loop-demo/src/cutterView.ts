/**
 * 🔦 What the ore cutter's drone sees: a rock close up, the beam on its seam,
 * sparks, and the ship it came from beyond, in open space or on the moon
 * (cutterSession.ts flies it and does the digging).
 *
 * The rocks are the field's own (digField.ts), borrowed into a scene of this
 * view's for as long as it is up: same rocks, same turn, same dug seams, same
 * drones of the others at work, under a harder light. The drone keeps station
 * over the rock's turning ground, so the seam holds still in the picture and
 * the sky goes round.
 *
 * main.ts draws it in place of the room while there is one (cutterShot).
 */

import * as THREE from 'three';
import { buildBeam, spotMap } from './cutterDrone';
import { renderSky } from './farOrbitView';
import { oreInfo } from './ore';
import type { DugKind } from './ore';
import { HEATED } from './oreDig';
import { ownHull } from './platedHull';
import type { DigField } from './digField';
import { CRYSTALS, courseAt, crystalsOf } from './oreRocks';
import type { V3 } from './oreRocks';
import { heatColor, onRock } from './oreRocks3d';
import type { RockModel } from './oreRocks3d';
import { SUN } from './moonLight';

const FOV = 50;
/** How high the drone hangs over the ground, m. */
const ALTITUDE = { least: 5.5, start: 9, most: 17 };
/** Flying from rock to rock, s, and how wide of the straight line, m. */
const FLIGHT_S = 1.5;
const DETOUR_M = 13;
/** On the moon it keeps off the ground, and off the very top of a rock, where
 *  it would spin: how high its direction from the rock's centre may be. */
const LOWEST = 0.2;
const HIGHEST = 0.97;
/** The beam leaves the drone low on its right, in the camera's frame. */
const NOZZLE_AT = new THREE.Vector3(0.62, -0.62, -0.9);
/** Its picture swings round after the seam once the cut is this far out of the
 *  middle, m over the ground. */
const SLACK_M = 2.4;

const UPRIGHT: Readonly<THREE.Vector3> = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3();
const Q = new THREE.Quaternion();
const vec = (v: V3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);

/** Sparks and splinters: points that fly, fade and are used again. */
class Sparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly at = new Float32Array(Sparks.MOST * 3);
  private readonly tint = new Float32Array(Sparks.MOST * 3);
  private readonly fly = Array.from({ length: Sparks.MOST }, () => new THREE.Vector3());
  private readonly left = new Float32Array(Sparks.MOST);
  private readonly full = new Float32Array(Sparks.MOST);
  private readonly color = Array.from({ length: Sparks.MOST }, () => new THREE.Color());
  private next = 0;
  private static readonly MOST = 220;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.at, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.tint, 3));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 0.17, map: spotMap(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    this.points.frustumCulled = false;
  }

  throw(from: THREE.Vector3, out: THREE.Vector3, color: THREE.Color, speed: number, lasts: number): void {
    const i = this.next;
    this.next = (this.next + 1) % Sparks.MOST;
    from.toArray(this.at, i * 3);
    this.fly[i].copy(out).multiplyScalar(speed * (0.4 + Math.random()));
    this.fly[i].add(X.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(speed * 1.3));
    this.color[i].copy(color);
    this.left[i] = this.full[i] = lasts * (0.5 + 0.8 * Math.random());
  }

  tick(dt: number): void {
    for (let i = 0; i < Sparks.MOST; i++) {
      this.left[i] = Math.max(0, this.left[i] - dt);
      const glow = this.full[i] > 0 ? this.left[i] / this.full[i] : 0;
      for (const [j, k] of (['x', 'y', 'z'] as const).entries()) this.at[i * 3 + j] += this.fly[i][k] * dt;
      this.tint[i * 3] = this.color[i].r * glow;
      this.tint[i * 3 + 1] = this.color[i].g * glow;
      this.tint[i * 3 + 2] = this.color[i].b * glow;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/** A piece of ore on its way from the rock to the drone's hold. */
interface Chunk {
  mesh: THREE.Mesh;
  fly: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

/** The mark over a seam's front unit: a ring of five, one piece to a crystal,
 *  each bright once its crystal is cut through. */
interface Mark {
  group: THREE.Group;
  pieces: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>;
}

export class CutterView {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 1200);
  private readonly skyCamera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1200);
  private readonly scene = new THREE.Scene();
  private readonly headlight = new THREE.PointLight(0xfff1dc, 480, 80, 2);
  private readonly glare = new THREE.PointLight(0xffa050, 0, 8, 2);
  /** Everything that happens at the rock, in the rock's own frame. */
  private readonly fx = new THREE.Group();
  private readonly beam = buildBeam();
  private readonly sparks = new Sparks();
  private readonly chunkShapes: Record<DugKind, THREE.BufferGeometry> = {
    iron: new THREE.DodecahedronGeometry(0.16, 0), silica: new THREE.OctahedronGeometry(0.15, 0), copper: new THREE.BoxGeometry(0.22, 0.22, 0.22),
    anorthite: new THREE.CylinderGeometry(0.17, 0.17, 0.1, 6), ice: new THREE.IcosahedronGeometry(0.17, 0), dryice: new THREE.BoxGeometry(0.17, 0.15, 0.28),
    cobalt: new THREE.OctahedronGeometry(0.16, 0), gold: new THREE.DodecahedronGeometry(0.14, 0), willemite: new THREE.CylinderGeometry(0.09, 0.09, 0.26, 6),
  };
  private chunks: Chunk[] = [];
  private marks: Mark[] = [];
  private readonly ship = ownHull();
  private at = 0;
  /** Over which ground the drone hangs, which way is up in its picture, and
   *  how high it is (wanted, and now). */
  private readonly over = new THREE.Vector3(0, 0, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private height = ALTITUDE.start;
  private wanted = ALTITUDE.start;
  /** Where it is gliding to on this rock, if anywhere. */
  private goal: THREE.Vector3 | null = null;
  private flight: { from: THREE.Vector3; turn: THREE.Quaternion; t: number } | null = null;
  private shake = 0;
  private clock = 0;
  private readonly ray = new THREE.Raycaster();
  /** The camera in the rock's frame, as of the last tick. */
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Quaternion();

  constructor(readonly field: DigField) {
    const sun = new THREE.DirectionalLight(0xffeed8, 4.4);
    sun.position.copy(SUN);
    // The moon is bright by itself.
    if (field.site === 'moon') this.headlight.intensity /= 3;
    this.scene.add(sun, new THREE.HemisphereLight(0x8fb0e4, 0x3a2c22, 1.1), this.headlight);
    this.fx.add(this.beam.group, this.sparks.points, this.glare);
    this.beam.group.visible = false;
    this.scene.add(this.ship.group);
    // It sets out from beside the ship.
    const first = X.copy(field.models[0].group.position).normalize().multiplyScalar(10).add(new THREE.Vector3(0, 6, 0));
    this.camera.position.copy(first);
  }

  get rock(): RockModel {
    return this.field.models[this.at];
  }

  get rockIndex(): number {
    return this.at;
  }

  /** Fly to a rock, to hang over `dir`. */
  flyTo(rockIndex: number, dir: V3): void {
    this.at = rockIndex;
    this.over.copy(vec(dir)).normalize();
    this.level();
    this.goal = null;
    this.flight = { from: this.camera.position.clone(), turn: this.camera.quaternion.clone(), t: 0 };
    // Until it has flown anywhere it looks where it is going.
    if (this.clock === 0) {
      this.flight.turn.setFromRotationMatrix(new THREE.Matrix4().lookAt(this.camera.position, this.rock.group.position, new THREE.Vector3(0, 1, 0)));
    }
    this.rock.group.add(this.fx);
    this.buildMarks();
  }

  /** Is it still on its way? */
  get flying(): boolean {
    return this.flight !== null;
  }

  /** Glide round this rock to hang over `dir`. */
  glideTo(dir: V3): void {
    this.goal = this.inReach(vec(dir).normalize());
  }

  /** The nearest direction to one that it can hang in. */
  private inReach(dir: THREE.Vector3): THREE.Vector3 {
    if (this.field.site !== 'moon') return dir;
    const y = THREE.MathUtils.clamp(dir.y, LOWEST, HIGHEST);
    if (y === dir.y) return dir;
    const flat = Math.hypot(dir.x, dir.z);
    const k = Math.sqrt(1 - y * y) / Math.max(1e-6, flat);
    return flat < 1e-6 ? dir.set(Math.sqrt(1 - y * y), y, 0) : dir.set(dir.x * k, y, dir.z * k);
  }

  /** Swing round the rock: right and up, in radians. */
  turn(right: number, up: number): void {
    this.goal = null;
    if (this.field.site === 'moon') {
      // Round the upright, and as far along the ground as anywhere else.
      this.over.applyAxisAngle(UPRIGHT, right / Math.hypot(this.over.x, this.over.z)).normalize();
    } else this.over.applyAxisAngle(this.up, right).normalize();
    this.level();
    const side = X.crossVectors(this.up, this.over).normalize().clone();
    this.over.applyAxisAngle(side, -up).normalize();
    this.up.applyAxisAngle(side, -up);
    this.level();
  }

  /** Swing it as if the ground were dragged by this many pixels. */
  drag(dx: number, dy: number, heightPx: number): void {
    const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * this.height) / Math.max(1, heightPx) / this.rock.rock.radius;
    this.turn(-dx * perPx, dy * perPx);
  }

  /** Higher or lower, by a factor. */
  climb(by: number): void {
    this.wanted = Math.min(ALTITUDE.most, Math.max(ALTITUDE.least, this.wanted * by));
  }

  /** Keep `up` square to where it hangs. On the moon that is up from the
   *  ground. */
  private level(): void {
    this.inReach(this.over);
    if (this.field.site === 'moon') this.up.copy(UPRIGHT);
    this.up.addScaledVector(this.over, -this.up.dot(this.over));
    if (this.up.lengthSq() < 1e-4) this.up.set(this.over.y, this.over.z, this.over.x).cross(this.over);
    this.up.normalize();
  }

  /** Glide a share of the way toward a direction. */
  private ease(to: THREE.Vector3, share: number): void {
    Q.setFromUnitVectors(this.over, to);
    Q.slerp(new THREE.Quaternion(), 1 - share);
    this.over.applyQuaternion(Q).normalize();
    this.up.applyQuaternion(Q);
    this.level();
  }

  /** Every frame. `cutting` is the seam under the beam, for the picture to
   *  follow. */
  tick(dt: number, cutting: { seam: number; gone: number } | null): void {
    this.clock += dt;
    const { rock, group } = this.rock;
    if (this.goal) {
      this.ease(this.goal, 1 - Math.exp(-dt * 4));
      if (this.over.angleTo(this.goal) < 0.01) this.goal = null;
    } else if (cutting) {
      const seam = rock.seams[cutting.seam];
      const front = vec(courseAt(seam, Math.min(seam.units, cutting.gone + 0.5)));
      const out = this.over.angleTo(front) * rock.radius - SLACK_M;
      if (out > 0) this.ease(front, Math.min(0.5, dt * 0.5 * Math.min(2, out)));
    }
    this.height += (this.wanted - this.height) * (1 - Math.exp(-dt * 6));
    this.shake = Math.max(0, this.shake - dt * 2.5);

    // Where the drone is over the rock, then in the scene.
    this.eye.copy(this.over).multiplyScalar(rock.radius + this.height);
    this.look.setFromRotationMatrix(new THREE.Matrix4().lookAt(this.eye, new THREE.Vector3(), this.up));
    const place = this.eye.clone().applyQuaternion(group.quaternion).add(group.position);
    const turn = Q.copy(group.quaternion).multiply(this.look);
    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + dt / FLIGHT_S);
      const s = this.flight.t * this.flight.t * (3 - 2 * this.flight.t);
      this.camera.position.lerpVectors(this.flight.from, place, s);
      this.camera.position.y += DETOUR_M * Math.sin(Math.PI * s) * Math.min(1, this.flight.from.distanceTo(place) / 60);
      this.camera.quaternion.slerpQuaternions(this.flight.turn, turn, s);
      if (this.flight.t >= 1) this.flight = null;
    } else {
      this.camera.position.copy(place);
      this.camera.quaternion.copy(turn);
    }
    if (this.shake > 0) {
      const by = 0.05 * this.shake;
      this.camera.position.add(X.set(Math.sin(this.clock * 71) * by, Math.sin(this.clock * 83 + 1) * by, Math.sin(this.clock * 67 + 2) * by));
    }
    this.headlight.position.copy(this.camera.position);
    this.sparks.tick(dt);
    this.tickChunks(dt);
  }

  // ── Aiming ─────────────────────────────────────────────────────────────────

  /** Where the ground is under a point of the picture (−1 to 1 each way), in
   *  the rock's own frame, or null off the rock. */
  groundAt(x: number, y: number): THREE.Vector3 | null {
    this.camera.updateMatrixWorld();
    this.rock.body.updateWorldMatrix(true, false);
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = this.ray.intersectObject(this.rock.body, false)[0];
    return hit ? this.rock.group.worldToLocal(hit.point) : null;
  }

  // ── Showing ────────────────────────────────────────────────────────────────

  /** The beam on the ground at `spot`, or off. */
  strike(spot: THREE.Vector3 | null, ore: DugKind, biting: boolean): void {
    this.beam.group.visible = spot !== null;
    this.glare.intensity = spot ? 26 : 0;
    if (!spot) return;
    const from = NOZZLE_AT.clone().applyQuaternion(this.look).add(this.eye);
    this.beam.setOre(ore);
    this.beam.aim(from, spot, this.clock);
    this.glare.color.set(oreInfo(ore).color);
    this.glare.position.copy(spot).multiplyScalar(1 + 0.6 / Math.max(1, spot.length()));
    const out = X.copy(spot).normalize().clone();
    const hot = biting ? heatColor(ore, 0.55) : new THREE.Color(0.7, 0.6, 0.5);
    for (let i = 0; i < (biting ? 2 : 1); i++) if (Math.random() < 0.8) this.sparks.throw(spot, out, hot, biting ? 2.6 : 1.3, 0.6);
  }

  /** A unit comes loose: its crystals burst and fly to the drone. */
  burst(seam: number, unit: number, clean: boolean): void {
    const { rock } = this.rock;
    const ore = rock.seams[seam].ore;
    this.shake = 1;
    for (const at of crystalsOf(rock.seams[seam], unit)) {
      const from = onRock(rock, at, 0.2);
      const out = vec(at);
      for (let i = 0; i < (clean ? 9 : 5); i++) this.sparks.throw(from, out, heatColor(ore, clean ? 0.95 : 0.6), clean ? 4.2 : 3, clean ? 1.1 : 0.8);
      const mesh = new THREE.Mesh(this.chunkShapes[ore], new THREE.MeshStandardMaterial({
        color: new THREE.Color(oreInfo(ore).color).multiplyScalar(0.55), emissive: oreInfo(ore).color, emissiveIntensity: 0.3,
        roughness: 0.5, flatShading: true, fog: false,
      }));
      mesh.position.copy(from);
      mesh.scale.setScalar(0.7 + 0.7 * Math.random());
      this.fx.add(mesh);
      this.chunks.push({
        mesh, age: 0,
        fly: out.multiplyScalar(1.6 + Math.random()).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2)),
        spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      });
    }
  }

  private tickChunks(dt: number): void {
    // Into the hold, just under the picture.
    const hold = new THREE.Vector3(0, -1.1, -0.6).applyQuaternion(this.look).add(this.eye);
    this.chunks = this.chunks.filter((chunk) => {
      const { mesh, fly, spin } = chunk;
      chunk.age += dt;
      if (chunk.age > 0.45) {
        const pull = X.subVectors(hold, mesh.position);
        const far = pull.length();
        if (far < 0.8 || chunk.age > 2.4) {
          mesh.removeFromParent();
          (mesh.material as THREE.Material).dispose();
          return false;
        }
        fly.lerp(pull.multiplyScalar((9 + 10 * (chunk.age - 0.45)) / far), Math.min(1, dt * 5));
      }
      mesh.position.addScaledVector(fly, dt);
      mesh.rotation.x += spin.x * dt;
      mesh.rotation.y += spin.y * dt;
      mesh.rotation.z += spin.z * dt;
      return true;
    });
  }

  private buildMarks(): void {
    this.clearMarks();
    this.marks = this.rock.rock.seams.map((seam) => {
      const group = new THREE.Group();
      const pieces = Array.from({ length: CRYSTALS }, (_, i) => {
        const gap = 0.16;
        const geometry = new THREE.RingGeometry(0.86, 0.98, 14, 1, Math.PI / 2 - ((i + 1) * 2 * Math.PI) / CRYSTALS + gap / 2, (2 * Math.PI) / CRYSTALS - gap);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
          color: oreInfo(seam.ore).color, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -200,
        }));
        group.add(mesh);
        return mesh;
      });
      this.fx.add(group);
      return { group, pieces };
    });
  }

  private clearMarks(): void {
    for (const { group, pieces } of this.marks) {
      group.removeFromParent();
      for (const piece of pieces) {
        piece.geometry.dispose();
        piece.material.dispose();
      }
    }
    this.marks = [];
  }

  /** Mark where a seam is to be cut next, with how far that is; none once it
   *  is dug out. `heat` is the front unit's crystals'. */
  mark(seam: number, gone: number, heat: readonly number[] | null, near: boolean): void {
    const { rock } = this.rock;
    const mark = this.marks[seam];
    if (!mark) return;
    mark.group.visible = gone < rock.seams[seam].units;
    if (!mark.group.visible) return;
    const at = courseAt(rock.seams[seam], gone + 0.5);
    mark.group.position.copy(onRock(rock, at, 0.35));
    mark.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec(at));
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 3.2 + seam);
    mark.group.scale.setScalar(near ? 1 : 1 + 0.07 * pulse);
    for (const [i, piece] of mark.pieces.entries()) {
      const h = heat?.[i] ?? 0;
      piece.material.opacity = h >= 1 ? 1 : (near ? 0.55 : 0.28 + 0.22 * pulse) + 0.35 * h;
      piece.material.color.set(oreInfo(rock.seams[seam].ore).color).lerp(new THREE.Color(0xffffff), h >= 1 ? 0.85 : h * 0.4);
    }
  }

  /** Where each crystal under the beam is: the front unit's, then the next
   *  one's; null for one that is not there. */
  crystals(seam: number, gone: number): Array<THREE.Vector3 | null> {
    const { rock } = this.rock;
    const s = rock.seams[seam];
    return Array.from({ length: HEATED }, (_, i) => {
      const unit = gone + Math.floor(i / CRYSTALS);
      return unit < s.units ? onRock(rock, courseAt(s, unit + ((i % CRYSTALS) + 0.5) / CRYSTALS), 0.1) : null;
    });
  }

  /** The picture. `main` is the room's scene, for its sky. */
  draw(renderer: THREE.WebGLRenderer, main: THREE.Scene): void {
    if (this.field.group.parent !== this.scene) this.scene.add(this.field.group);
    const size = renderer.getSize(new THREE.Vector2());
    for (const camera of [this.camera, this.skyCamera]) {
      camera.aspect = size.x / Math.max(1, size.y);
      camera.updateProjectionMatrix();
    }
    this.skyCamera.quaternion.copy(this.camera.quaternion);
    renderSky(renderer, main, this.skyCamera);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  /** The rocks go back to the room's scene. */
  dispose(main: THREE.Scene): void {
    if (this.field.group.parent === this.scene) main.add(this.field.group);
    this.clearMarks();
    for (const { mesh } of this.chunks) (mesh.material as THREE.Material).dispose();
    this.chunks = [];
    this.fx.removeFromParent();
    this.beam.dispose();
    this.sparks.dispose();
    for (const shape of Object.values(this.chunkShapes)) shape.dispose();
    this.ship.dispose();
    this.scene.clear();
  }
}

/** Something that has the picture instead of the room: this drone, or 👩‍🚀 somebody out in space (walkView.ts). */
export interface OwnShot {
  draw(renderer: THREE.WebGLRenderer, main: THREE.Scene): void;
}
let live: OwnShot | null = null;

/** The view that has the picture now (main.ts). */
export function cutterShot(): OwnShot | null {
  return live;
}

/** Give the picture to a view, or back to the room. */
export function setCutterShot(view: OwnShot | null): void {
  live = view;
}
