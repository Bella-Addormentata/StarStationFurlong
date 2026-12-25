/**
 * 🛒 A pallet jack lifts a piece of furniture, as the player sees it who does it: it swings
 * round until its forks are under it, and a few strokes of the handle raise it. The others see
 * the jack go there, and then the piece on its forks (jackView.ts).
 *
 * And a piece that is set down goes the little way from where it was on the forks to where it
 * stands from then on.
 *
 * Pinned by jackLift.test.ts.
 */

import type * as THREE from 'three';
import type { Held } from './arms';
import { furnitureVisualYaw } from './furniture';
import type { FurnitureItem } from './furniture';
import { wrap } from './jackTrail';
import type { JackPose } from './jackTrail';
import { RAISED } from './jackView';
import type { Drawn, JackView } from './jackView';

/** So many strokes get a piece up, and each takes so long, s. */
const STROKES = 3;
const STROKE_S = 0.42;
/** In this time it is down again if it stays there after all, and in this one it is where it is
 *  set down. */
const DROP_S = 0.25;
const GLIDE_S = 0.4;

const smooth = (part: number): number => part * part * (3 - 2 * part);

/** A piece as it is seen in the room, while there is one. */
type Seen = () => Pick<THREE.Object3D, 'position' | 'rotation'> | undefined;

export class JackLift {
  private s = 0;
  private up = 0;
  private drops = false;

  /** `what`: how the piece will lie on the forks, `to`: where the jack is then. */
  constructor(private readonly jack: JackView, what: Held, to: JackPose, private readonly piece: Seen) {
    jack.under = what;
    jack.up = 0;
    jack.swingTo(to);
  }

  /** It isn't lifted after all. */
  drop(): void {
    this.drops = true;
  }

  /** A step on: 'up' from when the piece is all the way up, and 'over' once it is down again. */
  step(delta: number): 'going' | 'up' | 'over' {
    const { jack } = this;
    if (this.drops) this.up = Math.max(0, this.up - delta / DROP_S);
    else if (!jack.swings) this.s += delta;
    const strokes = Math.min(STROKES, this.s / STROKE_S);
    const part = strokes % 1;
    if (!this.drops) this.up = (Math.floor(strokes) + smooth(part)) / STROKES;
    jack.up = this.up;
    jack.stroke = this.drops ? 0 : (1 - Math.cos(2 * Math.PI * part)) / 2;
    const piece = this.piece();
    if (piece) piece.position.y = this.up * RAISED;
    if (!this.drops) return strokes < STROKES ? 'going' : 'up';
    if (this.up > 0) return 'going';
    this.end();
    return 'over';
  }

  /** The piece is on the floor of the room, or not in there any more, and the jack goes by what
   *  is on it again. */
  end(): void {
    const piece = this.piece();
    if (piece) piece.position.y = 0;
    [this.jack.under, this.jack.up, this.jack.stroke] = [null, null, 0];
  }
}

export class Glide {
  private s = 0;

  constructor(readonly id: string, private readonly from: Drawn) {}

  /** A step on. True once it stands where the room has it. */
  step(delta: number, item: FurnitureItem | undefined, piece: ReturnType<Seen>): boolean {
    if (!item || !piece) return true;
    this.s += delta;
    const [{ from }, yaw] = [this, furnitureVisualYaw(item)];
    const left = 1 - smooth(Math.min(1, this.s / GLIDE_S));
    piece.position.set(item.pos.x + (from.x - item.pos.x) * left, from.y * left, item.pos.z + (from.z - item.pos.z) * left);
    piece.rotation.y = yaw + wrap(from.yaw - yaw) * left;
    return left === 0;
  }
}
