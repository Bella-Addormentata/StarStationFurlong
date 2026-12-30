/**
 * 🔧 A robot that a charging dock puts together (robotDoc.ts Made), beside the line of those that charge
 * there. A frame stands round the spot, fed by a cable from the dock, and its bar goes up as the robot
 * under it gets one part after the other: from the soles up, then the arms, and the head last. Once it is
 * ready the frame is gone, and the same robot walks over to its place in line (world.ts).
 *
 * How far it is comes from the clock (dockBuildPanel.ts says the same), so every game shows it alike.
 */

import * as THREE from 'three';
import type { XZ } from './robotSpace';
import type { PoolWaiter } from './poolWaiter';

/** Half as wide as the frame is, m: its posts stand on the floor there. */
export const SITE_HALF = 0.68;
const HIGH = 3.1;
/** Up to its hips, m, a robot is put together by height, and from there on in the order that it is
 *  made of (poolWaiter.ts build). */
const HIPS = 1.38;
/** How long a part takes to come down to where it stays, as a share of all the time; and from how high, m. */
const PART = 0.035;
const FROM = 0.45;
/** As good as not there: a size of nothing at all has no inverse. */
const NONE = 1e-4;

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

export class RobotSite {
  /** All but the robot: the frame with its bar, the cable and the spark. */
  private readonly outside = new THREE.Group();
  private readonly frame = new THREE.Group();
  private readonly bar = new THREE.Group();
  private readonly spark: THREE.Mesh;
  private readonly parts: Part[];
  private shown = -1;
  private time = 0;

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
    this.parts = partsOf(bot.group);

    const metal = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.4, metalness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.5, metalness: 0.5 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xd99a2b, roughness: 0.7, metalness: 0.1 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x2fe6a0, roughness: 0.2, metalness: 0.1, emissive: 0x2fe6a0, emissiveIntensity: 1.2 });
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

    // The cable along the floor, from the foot of the dock.
    const far = Math.hypot(dock.x - at.x, dock.z - at.z);
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, Math.max(0.1, far - 0.5)), dark);
    cable.position.set((at.x + dock.x) / 2, 0.01, (at.z + dock.z) / 2);
    cable.rotation.y = Math.atan2(dock.x - at.x, dock.z - at.z);
    this.outside.add(this.frame, cable, this.spark);
    scene.add(this.outside);
    this.show(this.partDone());
  }

  private partDone(now = Date.now()): number {
    const { begins, ready } = this.when;
    return within((now - begins) / Math.max(1, ready - begins));
  }

  /** Once a frame. */
  update(dt: number): void {
    this.time += dt;
    this.show(this.partDone());
    const { time: t } = this;
    this.spark.scale.setScalar(this.shown < 1 && Math.sin(t * 31) + Math.sin(t * 47) > 0.2 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 90)) : NONE);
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
    this.bar.position.y = Math.min(HIGH - 0.1, top + 0.1);
    this.spark.position.copy(last.middle).setY(Math.min(last.top + 0.02, HIGH));
  }

  set visible(is: boolean) {
    this.outside.visible = this.bot.group.visible = is;
  }

  /** It is ready: here is the robot, whole. */
  finish(): PoolWaiter {
    this.show(1);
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

/** What there is to see of a robot, in the order that it is put together. */
function partsOf(robot: THREE.Object3D): Part[] {
  robot.updateMatrixWorld(true);
  const parts: Part[] = [];
  robot.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const box = new THREE.Box3().setFromObject(mesh);
    const parent = mesh.parent!;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    parts.push({
      mesh, at: mesh.position.clone(), size: mesh.scale.clone(), middle: box.getCenter(new THREE.Vector3()), top: box.max.y,
      up: up.divideScalar(parent.getWorldScale(new THREE.Vector3()).y),
    });
  });
  return parts.sort((a, b) => Math.min(a.top, HIPS) - Math.min(b.top, HIPS));
}
