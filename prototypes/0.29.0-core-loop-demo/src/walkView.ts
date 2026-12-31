/**
 * 👩‍🚀 What the player sees out in space (walkSession.ts flies them): the station from outside, the planet that it goes around, themselves
 * in their suit with the rope or the hose that they are on, and whoever else is out there.
 *
 * It has a scene of its own. The others' foxes are World's, and are only in here while the picture is drawn. main.ts draws it in place of
 * the room while there is one (cutterView.ts cutterShot).
 */

import * as THREE from 'three';
import type { Line } from './airlock';
import type { OwnShot } from './cutterView';
import { buildLoad } from './fitLoad';
import { loadSavedLook, lookParts } from './foxLook';
import { renderSky } from './farOrbitView';
import type { FitSaid } from './handFitting';
import { tendHatchesOutside } from './hatchOutside';
import { farFrom, type Body } from './hullFitting';
import { buildPlanetInSky } from './moonGround';
import { SUN } from './moonLight';
import { disposeAll } from './platedHull';
import { RopeLine } from './ropeLine';
import { axesOf, type V3, type Walk } from './spacewalk';
import type { StationOutside } from './stationOutside';
import { deskView } from './hatchParts';
import { planetForRoom } from './stations';
import type { ChestRadio, SuitOn } from './suitBuild';
import { VoxelCharacter } from './voxelCharacter';

const FOV = 60;
/** From the soles to the middle of the torso, m. */
export const MIDDLE = 1.03;
/** Where the rope is hooked to the frame of the pack, from there. */
const HOOK = new THREE.Vector3(0, -0.46, -0.62);
/** The camera behind the player: how far back, up and to the side, so that they don't hide what is ahead. */
const BEHIND = { back: 4.7, up: 1.45, side: 1.35 } as const;
/** …and over their shoulder while they weld, so that they don't hide the spot either. */
const BESIDE = { back: 3.1, up: 1.7, side: 2.9 } as const;
/** The eyes, from the middle of the torso. */
const EYES = new THREE.Vector3(0, 0.72, 0.34);
const LINES: Readonly<Record<Exclude<Line, 'free'>, { r: number; color: number }>> = { rope: { r: 0.022, color: 0xb9a283 }, hose: { r: 0.045, color: 0x4d8fae } };

const vec = ({ x, y, z }: V3): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Somebody else who is out there, with the rope that they are on. */
export interface Other {
  id: string;
  body: THREE.Object3D;
  /** The middle of their torso, and how they are turned. */
  at: V3;
  yaw: number;
  pitch: number;
  line: Line;
  /** The parts for a module that they have with them, and the one that they fit (handFitting.ts). */
  fits?: FitSaid;
}

/** A tube through the points of a line, drawn anew in each frame. */
class RopeLook {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly rope: RopeLine;
  private static readonly SIDES = 6;
  constructor(from: V3, to: V3, readonly line: Exclude<Line, 'free'>) {
    const { r, color } = LINES[line];
    this.rope = new RopeLine(from, to);
    const many = this.rope.at.length / 3;
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(many * RopeLook.SIDES * 3), 3));
    const faces: number[] = [];
    for (let i = 0; i < many - 1; i++) {
      for (let s = 0; s < RopeLook.SIDES; s++) {
        const [a, b] = [i * RopeLook.SIDES + s, i * RopeLook.SIDES + ((s + 1) % RopeLook.SIDES)];
        faces.push(a, b, a + RopeLook.SIDES, b, b + RopeLook.SIDES, a + RopeLook.SIDES);
      }
    }
    geometry.setIndex(faces);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.userData.r = r;
  }
  show(): void {
    const { at } = this.rope;
    const many = at.length / 3;
    const [position, normal] = [this.mesh.geometry.attributes.position, this.mesh.geometry.attributes.normal] as THREE.BufferAttribute[];
    const [way, a, b] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < many; i++) {
      const [p, q] = [Math.max(0, i - 1) * 3, Math.min(many - 1, i + 1) * 3];
      way.set(at[q] - at[p], at[q + 1] - at[p + 1], at[q + 2] - at[p + 2]).normalize();
      a.set(0.31, 0.9, 0.17).cross(way).normalize();
      b.crossVectors(way, a);
      for (let s = 0; s < RopeLook.SIDES; s++) {
        const angle = (s / RopeLook.SIDES) * 2 * Math.PI;
        const [c, d] = [Math.cos(angle), Math.sin(angle)];
        const [nx, ny, nz] = [a.x * c + b.x * d, a.y * c + b.y * d, a.z * c + b.z * d];
        const r = this.mesh.userData.r as number;
        position.setXYZ(i * RopeLook.SIDES + s, at[i * 3] + nx * r, at[i * 3 + 1] + ny * r, at[i * 3 + 2] + nz * r);
        normal.setXYZ(i * RopeLook.SIDES + s, nx, ny, nz);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** How somebody is turned out there. */
export const turnOf = ({ yaw, pitch }: { yaw: number; pitch: number }): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ'));
/** Where the rope is hooked to them. */
const hookOf = (at: V3, turned: { yaw: number; pitch: number }): V3 => HOOK.clone().applyQuaternion(turnOf(turned)).add(vec(at));

export class WalkView implements OwnShot {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.06, 1500);
  private readonly skyCamera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1500);
  private readonly scene = new THREE.Scene();
  private readonly skyScene = new THREE.Scene();
  private readonly planet: THREE.Group;
  /** The player: turned around the middle of their torso. */
  private readonly body = new THREE.Group();
  private readonly fox: VoxelCharacter;
  private readonly ropes = new Map<string, RopeLook>();
  private others: readonly Other[] = [];
  /** Through their own visor, and not from behind. */
  inside = false;
  /** They hold on at the hatch: where that is on the hull, and which way it looks. */
  desk: { hull: V3; out: V3 } | null = null;
  /** What they are welding on by hand. */
  worksAt: V3 | null = null;
  /** What the camera is to keep out of, beside the station: hulls that are nearly closed. */
  shut: readonly Body[] = [];
  private readonly workAt = new THREE.Vector3();
  private leans = 0;
  private readonly eye = new THREE.Vector3();
  private settled = false;
  private clock = 0;

  constructor(private readonly station: StationOutside, roomId: string, suit: SuitOn, private readonly reels: (line: Exclude<Line, 'free'>) => V3, private readonly people: () => readonly Other[]) {
    const sun = new THREE.DirectionalLight(0xfff3e0, 3.4);
    sun.position.copy(SUN).multiplyScalar(100);
    const back = new THREE.DirectionalLight(0x86b4ff, 0.7);
    back.position.set(-1, -0.4, -0.2);
    this.scene.add(sun, back, new THREE.HemisphereLight(0x9fb8e4, 0x2b3a58, 1.25), station.group, this.body);
    // The planet is off to the side, a good way down (orbits.ts: the station's −x).
    this.planet = buildPlanetInSky(planetForRoom(roomId));
    this.planet.position.set(-46, -19, -9);
    this.skyScene.add(this.planet);
    // (It only takes that it can be added to.)
    this.fox = new VoxelCharacter(this.body as unknown as THREE.Scene);
    const look = loadSavedLook();
    this.fox.setLook(look && lookParts(look));
    this.fox.wearSuit(suit);
    this.fox.setState('float', 0);
    this.fox.masterGroup.position.y = -MIDDLE;
  }

  /** What they carry for a module that they build by hand, or nothing. */
  carry(said: FitSaid | null): void {
    this.fox.hold(said && buildLoad(said));
  }

  /** 📻 What the phone on their chest shows. */
  showRadio(radio: ChestRadio): void {
    this.fox.showRadio(radio);
  }

  /** Every frame, once the player has moved. */
  tick(walk: Walk, dt: number): void {
    this.clock += dt;
    this.body.position.set(walk.at.x, walk.at.y, walk.at.z);
    this.body.quaternion.copy(turnOf(walk));
    this.fox.setState('float', 0);
    this.fox.update();
    this.fox.burn(walk.burn);
    this.fox.masterGroup.visible = !this.inside && !this.desk;
    this.planet.rotation.y = this.clock * 0.004;
    tendHatchesOutside(this.station.group);
    this.look(walk, dt);
    this.others = this.people();
    this.tie('', walk.line, walk.at, walk, dt);
    for (const { id, line, at, yaw, pitch } of this.others) this.tie(id, line, at, { yaw, pitch }, dt);
    for (const [id, rope] of [...this.ropes]) {
      if (id === '' ? walk.line === rope.line : this.others.some((other) => other.id === id && other.line === rope.line)) continue;
      rope.dispose();
      this.ropes.delete(id);
    }
  }

  private tie(id: string, line: Line, at: V3, turned: { yaw: number; pitch: number }, dt: number): void {
    if (line === 'free') return;
    const [reel, hook] = [this.reels(line), hookOf(at, turned)];
    let look = this.ropes.get(id);
    if (look && look.line !== line) {
      look.dispose();
      look = undefined;
    }
    if (!look) {
      this.ropes.set(id, (look = new RopeLook(reel, hook, line)));
      this.scene.add(look.mesh);
    }
    look.rope.step(reel, hook, dt, (p) => this.far(p));
    look.show();
    // (They themselves are not to be seen there.)
    look.mesh.visible = id !== '' || !this.desk;
  }

  private far(p: V3): number {
    return [...this.station.bodies, ...this.shut].reduce((least, body) => Math.min(least, farFrom(body, p)), Infinity);
  }

  private look(walk: Walk, dt: number): void {
    if (this.desk) {
      const out = vec(this.desk.out);
      const { x, y, off } = deskView(true, FOV, this.camera.aspect);
      const at = vec(this.desk.hull).add(new THREE.Vector3(out.z * x, y, -out.x * x));
      const to = at.clone().addScaledVector(out, off);
      this.camera.position.lerp(to, 1 - Math.exp(-dt * 6));
      const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(to, at, new THREE.Vector3(0, 1, 0)));
      this.camera.quaternion.slerp(turn, 1 - Math.exp(-dt * 7));
      // (Back behind them in one go: on the way there is their own suit.)
      this.settled = false;
      return;
    }
    const { ahead, right, up } = axesOf(walk);
    if (this.inside) {
      this.camera.position.copy(EYES).applyQuaternion(this.body.quaternion).add(this.body.position);
      this.camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), vec(ahead), vec(up)));
      this.settled = false;
      return;
    }
    if (this.worksAt) this.workAt.copy(this.worksAt);
    this.leans += ((this.worksAt ? 1 : 0) - this.leans) * (1 - Math.exp(-dt * 4));
    const at = (way: keyof typeof BEHIND): number => THREE.MathUtils.lerp(BEHIND[way], BESIDE[way], this.leans);
    // (On a narrow screen there is nothing beside them to see: there it is over their head.)
    const aside = Math.min(1, Math.max(0, this.camera.aspect - 0.5) / 0.9);
    const back = vec(ahead).multiplyScalar(-at('back')).addScaledVector(vec(up), at('up') + this.leans * (1 - aside)).addScaledVector(vec(right), at('side') * aside);
    // Nearer, where a hull is behind them.
    let share = 1;
    const spot = new THREE.Vector3();
    while (share > 0.25 && this.far(spot.copy(this.body.position).addScaledVector(back, share)) < 0.25) share -= 0.08;
    spot.copy(this.body.position).addScaledVector(back, share);
    if (!this.settled) this.eye.copy(back.multiplyScalar(share));
    else this.eye.lerp(spot.sub(this.body.position), 1 - Math.exp(-dt * 7));
    this.settled = true;
    this.camera.position.copy(this.body.position).add(this.eye);
    const target = vec(ahead).multiplyScalar(16).addScaledVector(vec(up), 0.9).addScaledVector(vec(right), 0.6 * aside).add(this.body.position).lerp(this.workAt, this.leans);
    this.camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(this.camera.position, target, vec(up)));
  }

  draw(renderer: THREE.WebGLRenderer, main: THREE.Scene): void {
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
    renderer.render(this.skyScene, this.skyCamera);
    renderer.clearDepth();
    const from = this.others.map(({ body }) => [body, body.parent, body.visible] as const);
    for (const [body] of from) {
      this.scene.add(body);
      body.visible = true;
    }
    renderer.render(this.scene, this.camera);
    for (const [body, parent, visible] of from) {
      if (parent) parent.add(body);
      else body.removeFromParent();
      body.visible = visible;
    }
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    for (const rope of this.ropes.values()) rope.dispose();
    this.ropes.clear();
    this.fox.hold(null);
    this.fox.wearSuit(null);
    for (const part of [this.planet, this.body]) disposeAll(part);
    this.station.dispose();
    this.scene.clear();
    this.skyScene.clear();
  }
}
