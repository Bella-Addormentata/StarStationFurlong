/**
 * 🔧 A robot that a charging dock puts together (robotDoc.ts Made), beside the line of those that charge
 * there. A frame stands round the spot, fed by a cable from the dock, and its bar goes up as the machine
 * under it gets one part after the other: the legs from the soles up, a frame of steel and copper pipes, then
 * the arms, and the head last. All that goes over the machine, a face, hair and clothes, it has at once in
 * the moment that it is ready. Then the frame is gone, and the same robot walks over to its place in line
 * (world.ts).
 *
 * 📈 One that comes out broken stays in there: it leans, its bar and lamps are red, and sparks fly, until it is
 * repaired (skills.ts).
 *
 * How far it is comes from the clock (dockBuildPanel.ts says the same), so every game shows it alike.
 */

import * as THREE from 'three';
import type { XZ } from './robotSpace';
import type { PoolWaiter } from './poolWaiter';

/** Half as wide as the frame is, m: its posts stand on the floor there. */
export const SITE_HALF = 0.68;
const HIGH = 3.1;
/** So high up its hips, shoulders and neck are, in its own measure. What is further out than ARMS_OUT between the
 *  hips and the neck is an arm, and reaches down from its shoulder: it comes once that is there. */
const [HIPS, SHOULDERS, NECK] = [1.1, 1.6, 1.7];
const ARMS_OUT = 0.1;
/** How long a part takes to come down to where it stays, as a share of all the time; and from how high, m:
 *  that is out of the bar. */
const PART = 0.035;
const FROM = 0.16;
/** As good as not there: a size of nothing at all has no inverse. */
const NONE = 1e-4;

/** The color of its lamps, while all is well, and if not. */
const [GOOD, BAD] = [0x2fe6a0, 0xff4a36];
/** How far one that is broken leans over, radians. */
const LEANS = 0.1;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const within = (t: number): number => Math.min(1, Math.max(0, t));

interface Part {
  mesh: THREE.Mesh;
  at: THREE.Vector3;
  size: THREE.Vector3;
  /** Straight up, as its parent sees that, for as far as it comes down. */
  up: THREE.Vector3;
  /** Its middle in the room, and how high it reaches. */
  middle: THREE.Vector3;
  top: number;
}

/** What holds the legs, the arms and the ear cups of it together: how large that is and where, in its own measure. */
const INSIDE: ReadonlyArray<{ of: 'steel' | 'copper' | 'glow'; size: [w: number, h: number, d: number]; at: [x: number, y: number, z: number] }> = [
  { of: 'steel', size: [0.3, 0.12, 0.15], at: [0, 1.06, 0] },
  { of: 'copper', size: [0.06, 0.52, 0.06], at: [0, 1.36, -0.03] },
  { of: 'copper', size: [0.03, 0.42, 0.03], at: [-0.08, 1.32, 0.03] },
  { of: 'copper', size: [0.03, 0.42, 0.03], at: [0.08, 1.32, 0.03] },
  { of: 'steel', size: [0.24, 0.035, 0.17], at: [0, 1.24, 0] },
  { of: 'steel', size: [0.26, 0.035, 0.18], at: [0, 1.35, 0] },
  { of: 'steel', size: [0.29, 0.035, 0.19], at: [0, 1.46, 0] },
  { of: 'steel', size: [0.42, 0.07, 0.12], at: [0, 1.6, 0] },
  { of: 'copper', size: [0.05, 0.2, 0.05], at: [0, 1.72, 0] },
  { of: 'steel', size: [0.24, 0.24, 0.22], at: [0, 1.93, 0] },
  { of: 'glow', size: [0.18, 0.035, 0.02], at: [0, 1.95, 0.12] },
];

export class RobotSite {
  /** All but the robot: the frame with its bar, what is inside the robot, the cable and the spark. */
  private readonly outside = new THREE.Group();
  private readonly frame = new THREE.Group();
  private readonly bar = new THREE.Group();
  private readonly spark: THREE.Mesh;
  private readonly parts: Part[];
  /** What goes over it in the end, and how large that is. */
  private readonly covers: Array<{ mesh: THREE.Mesh; size: THREE.Vector3 }>;
  private readonly inner = new THREE.Group();
  private readonly glow = new THREE.MeshStandardMaterial({ color: GOOD, roughness: 0.2, metalness: 0.1, emissive: GOOD, emissiveIntensity: 1.2 });
  private shown = -1;
  private time = 0;
  private broken = false;

  /** `bot` stands at `at` for as long as it is built, turned to `faceAngle`; `begins` and `ready` are when. */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly bot: PoolWaiter,
    readonly at: XZ,
    faceAngle: number,
    dock: XZ,
    public when: { begins: number; ready: number },
  ) {
    bot.standStill(faceAngle);
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.4, metalness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.5, metalness: 0.5 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xd99a2b, roughness: 0.7, metalness: 0.1 });
    const { glow, inner } = this;
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.4, metalness: 0.25 });
    const copper = new THREE.MeshStandardMaterial({ color: 0xc9783f, roughness: 0.4, metalness: 0.25 });
    const add = (to: THREE.Object3D, size: [number, number, number], mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
      mesh.position.set(x, y, z);
      to.add(mesh);
      return mesh;
    };
    for (const side of [-1, 1]) {
      add(this.frame, [0.07, HIGH, 0.07], metal, side * SITE_HALF, HIGH / 2, 0);
      add(this.frame, [0.2, 0.04, 0.34], dark, side * SITE_HALF, 0.02, 0);
      add(this.frame, [0.012, HIGH - 0.3, 0.02], glow, side * (SITE_HALF - 0.04), HIGH / 2, 0);
      // What rides up the post.
      add(this.bar, [0.13, 0.16, 0.13], dark, side * SITE_HALF, 0, 0);
      // The corners of it, as wherever something is built in a room.
      for (const end of [-1, 1]) {
        add(this.frame, [0.24, 0.032, 0.05], amber, side * 0.46, 0.016, end * 0.56);
        add(this.frame, [0.05, 0.032, 0.24], amber, side * 0.56, 0.016, end * 0.46);
      }
    }
    add(this.frame, [2 * SITE_HALF, 0.08, 0.08], metal, 0, HIGH, 0);
    add(this.bar, [2 * SITE_HALF, 0.06, 0.06], metal, 0, 0, 0);
    this.spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
    this.frame.add(this.bar);
    this.frame.position.set(at.x, 0, at.z);
    this.frame.rotation.y = faceAngle;
    const { position, rotation, scale } = bot.group;
    inner.position.copy(position);
    inner.rotation.copy(rotation);
    inner.scale.copy(scale);
    const inside = INSIDE.map(({ of, size, at: [x, y, z] }) => add(inner, size, { steel, copper, glow }[of], x, y, z));

    // The cable along the floor, from the foot of the dock.
    const far = Math.hypot(dock.x - at.x, dock.z - at.z);
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, Math.max(0.1, far - 0.5)), dark);
    cable.position.set((at.x + dock.x) / 2, 0.01, (at.z + dock.z) / 2);
    cable.rotation.y = Math.atan2(dock.x - at.x, dock.z - at.z);
    this.outside.add(this.frame, inner, cable, this.spark);
    scene.add(this.outside);

    const meshes: THREE.Mesh[] = [];
    bot.group.traverseVisible((thing) => { if (thing instanceof THREE.Mesh) meshes.push(thing); });
    this.parts = partsOf([...meshes.filter((mesh) => bot.isMachine(mesh)), ...inside], bot.group);
    this.covers = meshes.filter((mesh) => !bot.isMachine(mesh)).map((mesh) => ({ mesh, size: mesh.scale.clone() }));
    this.show(this.partDone());
    for (const { mesh } of this.covers) mesh.scale.setScalar(NONE);
  }

  /** 📈 It came out broken. */
  get isBroken(): boolean {
    return this.broken;
  }

  set isBroken(is: boolean) {
    if (is === this.broken) return;
    this.broken = is;
    for (const group of [this.bot.group, this.inner]) group.rotation.z = is ? LEANS : 0;
    this.glow.color.set(is ? BAD : GOOD);
    this.glow.emissive.copy(this.glow.color);
  }

  private partDone(now = Date.now()): number {
    if (this.broken) return 1;
    const { begins, ready } = this.when;
    return within((now - begins) / Math.max(1, ready - begins));
  }

  /** Once a frame. */
  update(dt: number): void {
    this.time += dt;
    this.show(this.partDone());
    const { time: t } = this;
    // (Of a broken one now here, now there, and with a rest between.)
    const at = Math.floor(t * 0.7);
    if (this.broken) this.spark.position.copy(this.parts[(at * 7) % this.parts.length].middle);
    const flies = this.broken ? t * 0.7 - at < 0.45 : this.shown < 1;
    this.spark.scale.setScalar(flies && Math.sin(t * 31) + Math.sin(t * 47) > 0.2 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 90)) : NONE);
  }

  private show(done: number): void {
    if (done === this.shown) return;
    this.shown = done;
    let top = 0;
    let last = this.parts[0];
    for (const [i, part] of this.parts.entries()) {
      const there = within((done - (i / this.parts.length) * (1 - PART)) / PART);
      part.mesh.scale.copy(part.size).multiplyScalar(there > 0 ? 0.4 + 0.6 * smooth(there) : NONE);
      part.mesh.position.copy(part.at).addScaledVector(part.up, FROM * (1 - smooth(there)));
      if (there <= 0) continue;
      top = Math.max(top, part.top);
      last = part;
    }
    this.bar.position.y = Math.min(HIGH - 0.1, top + FROM);
    this.spark.position.copy(last.middle).setY(Math.min(last.top + 0.02, HIGH));
  }

  set visible(is: boolean) {
    this.outside.visible = this.bot.group.visible = is;
  }

  /** It is ready: here is the robot, whole. */
  finish(): PoolWaiter {
    this.show(1);
    this.isBroken = false;
    for (const { mesh, size } of this.covers) mesh.scale.copy(size);
    this.clearAway();
    return this.bot;
  }

  /** It is not to be built any more. */
  dispose(): void {
    this.clearAway();
    this.bot.dispose();
  }

  private clearAway(): void {
    this.scene.remove(this.outside);
    this.outside.traverse((thing) => {
      if (!(thing instanceof THREE.Mesh)) return;
      thing.geometry.dispose();
      (thing.material as THREE.Material).dispose();
    });
  }
}

/** These, in the order that they are put together. */
function partsOf(meshes: readonly THREE.Mesh[], robot: THREE.Object3D): Part[] {
  robot.updateMatrixWorld(true);
  return meshes.map((mesh) => {
    const parent = mesh.parent!;
    parent.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(mesh);
    const middle = box.getCenter(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    const [low, own] = [middle.clone().setY(box.min.y), middle.clone()].map((at) => robot.worldToLocal(at));
    return {
      turn: Math.abs(own.x) > ARMS_OUT && own.y > HIPS && own.y < NECK ? SHOULDERS : low.y,
      part: {
        mesh, at: mesh.position.clone(), size: mesh.scale.clone(), middle, top: box.max.y,
        up: up.divideScalar(parent.getWorldScale(new THREE.Vector3()).y),
      },
    };
  }).sort((a, b) => a.turn - b.turn).map(({ part }) => part);
}
