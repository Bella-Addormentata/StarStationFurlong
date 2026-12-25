/**
 * 🛒 A pallet jack that a fox has by the handle, as everybody sees it: it rolls along with
 * the fox (jackTrail.ts), the handle in its paws, with what it has lifted on its forks.
 *
 * The rig holds it, as it holds what is in the arms (voxelCharacter.ts hold), in the game of
 * everybody in the room. Pinned by jackView.test.ts.
 */

import * as THREE from 'three';
import type { Held } from './arms';
import { buildPiece } from './heldView';
import type { ArmPose, HeldView } from './heldView';
import { halfAlong, loadFar } from './jackFloor';
import { ahead, behind, outOfReach, swing, trail, wrap } from './jackTrail';
import type { JackPose, Spot } from './jackTrail';
import { FORKS_Y, LIFT, WHEELS_Z, jackLook, rollersAt } from './palletJackBuild';
import { PAW_REACH, SHOULDER } from './voxelCharacter';

/** The forks end this far before what is on them does, m. */
const SHORT = 0.35;
/** How high the piece stands over the floor as it is up. */
export const RAISED = FORKS_Y + LIFT;
/** So far before the middle of the fox are the paws that push it, and up to so much more as
 *  they pump, m. */
const PUSH = 0.34;
const PUMP = 0.2;
/** How far an arm is lifted that pulls it along, or has it at the side. */
const PULL = 0.8;
/** The paws are this far from the middle of the loop. */
const APART = 0.13;
/** How long a jack takes that is swung round to somewhere else, s: at least, and to the
 *  other side of the fox. */
const SWING_S = [0.35, 0.95] as const;

const smooth = (part: number): number => part * part * (3 - 2 * part);

/** Where something is in the room, how high over the floor, and how it is turned. */
export interface Drawn extends Spot {
  y: number;
  yaw: number;
}

export class JackView implements HeldView {
  readonly group = new THREE.Group();
  readonly onFloor = true;
  arms: [ArmPose | null, ArmPose | null] = [null, null];
  /** Where it is, once it was shown a first time. */
  pose: JackPose | null = null;
  /** How far the forks are up, 0 to 1, where something else than what is on them says so, and
   *  how far the handle is up for the next stroke of the pump. */
  up: number | null = null;
  stroke = 0;
  /** What it is about to lift: its forks get as long as that takes. */
  under: Held | null = null;

  private readonly body = new THREE.Group();
  private readonly jack = buildPiece({ kind: 'pallet-jack' });
  private readonly look = jackLook(this.jack.piece);
  private load: ReturnType<typeof buildPiece> | null = null;
  private held: Held = { kind: 'pallet-jack' };
  private at: JackPose | undefined;
  /** On its way to somewhere else, on the same fox's handle. */
  private going: { from: JackPose; to: JackPose; s: number; of: number } | null = null;
  /** The forks as they are now: how far up, how far out, and how what is on them is turned. */
  private raised = 0;
  private reach = 0;
  private turned = 0;
  private far = 0;
  /** Where the paws have the handle, from the middle of the fox, and which arm pulls it. */
  private grip: Spot | null = null;
  private rightPulls = true;

  constructor() {
    this.jack.piece.position.z = -WHEELS_Z;
    this.group.add(this.body.add(this.jack.piece));
  }

  /** This is on its forks, and it was there, as its player says. */
  show(held: Held): void {
    const [was, is] = [this.held.load, held.load];
    const kept = JSON.stringify([was?.kind, was?.crate]) === JSON.stringify([is?.kind, is?.crate]);
    this.held = held;
    if (!kept) {
      this.load?.dispose();
      this.load = is ? buildPiece(is) : null;
      if (this.load && is) {
        this.look.load.add(this.load.piece);
        [this.turned, this.far] = [((is.turn ?? 0) * Math.PI) / 2, loadFar(is.kind, is.turn ?? 0)];
      }
    }
    if (held.at && JSON.stringify(held.at) !== JSON.stringify(this.at)) this.swingTo(held.at);
    this.at = held.at;
  }

  /** Have it go there on the handle of the fox, which stands still. */
  swingTo(to: JackPose): void {
    if (!this.pose) return;
    const way = Math.abs(wrap(to.a - this.pose.a)) / Math.PI;
    this.going = { from: this.pose, to, s: 0, of: SWING_S[0] + (SWING_S[1] - SWING_S[0]) * way };
  }

  /** Is it still on its way there? */
  get swings(): boolean {
    return this.going !== null;
  }

  /** How what is on its forks is drawn now, or, with nothing on them, the jack itself. Null
   *  before it was shown a first time. */
  drawn(): Drawn | null {
    const { pose, load, raised, turned, far } = this;
    if (!pose) return null;
    return load ? { ...ahead(pose, pose.a, far), y: FORKS_Y + LIFT * raised, yaw: pose.a + turned } : { ...ahead(pose, pose.a, -WHEELS_Z), y: 0, yaw: pose.a };
  }

  /** Once a frame, after its fox has moved: that is there now and looks this way, and
   *  `group` goes by its place and its own turn, `yaw`. */
  step(fox: Spot, facing: number, yaw: number, size: number, delta: number): void {
    const { load } = this.held;
    const ease = Math.min(1, 9 * delta);
    const to = (is: number, wanted: number): number => (Math.abs(wanted - is) < 1e-3 ? wanted : is + (wanted - is) * ease);

    const over = load ?? this.under;
    const reach = over ? loadFar(over.kind, over.turn ?? 0) + halfAlong(over.kind, over.turn ?? 0) - SHORT : 0;
    this.raised = this.up ?? to(this.raised, load ? 1 : 0);
    this.reach = to(this.reach, reach);
    this.look.lift(this.raised);
    this.look.reach(this.reach);
    if (load && this.load) {
      const turned = ((load.turn ?? 0) * Math.PI) / 2;
      this.turned = to(this.turned, turned + 2 * Math.PI * Math.round((this.turned - turned) / (2 * Math.PI)));
      this.far = to(this.far, loadFar(load.kind, load.turn ?? 0));
      this.load.piece.position.z = this.far;
      this.load.piece.rotation.y = this.turned;
    }

    this.pose = this.next(fox, facing, delta);
    const { x, z, a } = this.pose;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const [dx, dz] = [x - fox.x, z - fox.z];
    this.body.position.set(dx * cos - dz * sin, 0, dx * sin + dz * cos);
    this.body.rotation.y = a - yaw;
    this.hold({ x: dx, z: dz }, facing, size, Math.min(1, 14 * delta));
  }

  /** Where it is a step on. */
  private next(fox: Spot, facing: number, delta: number): JackPose {
    const { pose, at, going } = this;
    if (!pose) return at && !outOfReach(at, fox) ? at : behind(fox, facing);
    if (outOfReach(pose, fox) || (going && outOfReach(going.to, fox))) {
      this.going = null;
      return outOfReach(pose, fox) ? behind(fox, facing) : pose;
    }
    if (going) {
      going.s += delta;
      if (going.s >= going.of) this.going = null;
      return swing(going.from, going.to, fox, smooth(Math.min(1, going.s / going.of)));
    }
    const next = trail(pose, fox, rollersAt(this.reach));
    this.look.roll(Math.hypot(next.x - pose.x, next.z - pose.z));
    return next;
  }

  /** The handle in the paws of the fox. `wheels`: from its middle to the big wheels. */
  private hold(wheels: Spot, facing: number, size: number, ease: number): void {
    // As the fox sees it, which looks along +z.
    const [cos, sin] = [Math.cos(facing), Math.sin(facing)];
    const seen = ({ x, z }: Spot): Spot => ({ x: x * cos - z * sin, z: x * sin + z * cos });
    const wide = SHOULDER.x * size;
    const from = seen(wheels);
    const way = Math.atan2(from.x, from.z);
    const both = Math.abs(way) < 1;
    // (Right behind it either arm would do: it stays the one that has it.)
    if (!both && Math.abs(way) < 2.6) this.rightPulls = way > 0;
    let wanted: Spot;
    if (both) {
      const far = PUSH + PUMP * this.stroke;
      wanted = { x: Math.sin(way) * far, z: Math.cos(way) * far };
    } else {
      const shoulder = this.rightPulls ? wide : -wide;
      const out = Math.atan2(from.x - shoulder, from.z);
      const far = PAW_REACH * size * Math.sin(PULL);
      wanted = { x: shoulder + Math.sin(out) * far, z: Math.cos(out) * far };
    }
    const world = { x: wanted.x * cos + wanted.z * sin, z: -wanted.x * sin + wanted.z * cos };
    this.grip = this.grip ? { x: this.grip.x + (world.x - this.grip.x) * ease, z: this.grip.z + (world.z - this.grip.z) * ease } : world;

    const [hx, hz] = [this.grip.x - wheels.x, this.grip.z - wheels.z];
    const y = this.look.handle(Math.atan2(hx, hz) - this.pose!.a, Math.hypot(hx, hz));
    const grip = seen(this.grip);
    const bar = seen({ x: hz, z: -hx });
    const long = Math.hypot(bar.x, bar.z) || 1;
    this.arms = [-1, 1].map((side): ArmPose | null => {
      if (!both && (side > 0) !== this.rightPulls) return null;
      const apart = both ? (APART * side * Math.sign(bar.x || 1)) / long : 0;
      const arm = new THREE.Vector3(grip.x + bar.x * apart - side * wide, y - SHOULDER.y * size, grip.z + bar.z * apart).normalize();
      return { x: Math.atan2(-arm.z, -arm.y), z: Math.asin(arm.x) };
    }) as [ArmPose | null, ArmPose | null];
  }

  dispose(): void {
    this.load?.dispose();
    this.jack.dispose();
    this.group.removeFromParent();
  }
}
