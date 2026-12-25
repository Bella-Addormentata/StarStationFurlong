/**
 * 🛒 A pallet jack lifts a piece of furniture, as the player sees it who does it: it swings
 * round until its forks are under it, and a few strokes of the handle raise it. The others see
 * the jack go there, and then the piece on its forks (jackView.ts).
 *
 * And a piece that is set down goes the little way from where it was on the forks to where it
 * stands from then on.
 *
 * 🏬 A crate comes out of a rack onto the forks right before that, and goes in there from them.
 *
 * Pinned by jackLift.test.ts.
 */

import type * as THREE from 'three';
import type { Held } from './arms';
import { furnitureVisualYaw } from './furniture';
import type { FurnitureItem, Rot } from './furniture';
import { underLoad } from './jackFloor';
import { wrap } from './jackTrail';
import type { JackPose } from './jackTrail';
import { RAISED } from './jackView';
import type { Drawn, JackView } from './jackView';
import { highOf } from './racks';

/** So many strokes get a piece up, and each takes so long, s. */
const STROKES = 3;
const STROKE_S = 0.42;
/** In this time it is down again if it stays there after all, and in this one it is where it is
 *  set down. */
const DROP_S = 0.25;
const GLIDE_S = 0.4;
/** 🏬 …or in a rack. */
const RACK_S = 0.9;

const smooth = (part: number): number => part * part * (3 - 2 * part);

/** A piece as it is seen in the room… */
type Piece = Pick<THREE.Object3D, 'position' | 'rotation'>;
/** …and as it stands there now, while there is one. */
type There = () => readonly [item: FurnitureItem | undefined, piece: Piece | undefined];

/** Where a piece is that stands in the room. */
const standing = (item: FurnitureItem): Drawn => ({ ...item.pos, y: highOf(item), yaw: furnitureVisualYaw(item) });

/** Have it on its way from one place to another: so much of the height, and of the turn, and of the rest. */
function put(piece: Piece, from: Drawn, to: Drawn, up: number, on: number): void {
  piece.position.set(from.x + (to.x - from.x) * on, from.y + (to.y - from.y) * up, from.z + (to.z - from.z) * on);
  piece.rotation.y = to.yaw + wrap(from.yaw - to.yaw) * (1 - up);
}

/** 🏬 The same between the forks and the bay of a rack: up and round first, and then in between its posts. */
const putInRack = (piece: Piece, forks: Drawn, bay: Drawn, part: number): void =>
  put(piece, forks, bay, smooth(Math.min(1, 2 * part)), smooth(Math.max(0, 2 * part - 1)));

export class JackLift {
  private s = 0;
  private up = 0;
  private drops = false;
  /** 🏬 Where the crate is on the forks that comes out of a rack. */
  private readonly forks: Drawn | null;

  /** `turn`: how the piece will lie on the forks, `to`: where the jack is then. */
  constructor(private readonly jack: JackView, item: FurnitureItem, turn: Rot, to: JackPose, private readonly there: There) {
    const what: Held = { kind: item.kind, turn };
    this.forks = item.bay === undefined ? null : { ...underLoad(to, item.kind, turn), y: RAISED, yaw: to.a + (turn * Math.PI) / 2 };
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
    this.show(this.drops ? this.up : strokes / STROKES);
    if (!this.drops) return strokes < STROKES ? 'going' : 'up';
    if (this.up > 0) return 'going';
    this.end();
    return 'over';
  }

  /** The piece as far up as the forks are; 🏬 or, for so much of the time, out of its rack,
   *  wherever that is by now. */
  private show(part: number): void {
    const [item, piece] = this.there();
    if (item && piece && this.forks) putInRack(piece, this.forks, standing(item), 1 - part);
    else if (piece) piece.position.y = this.up * RAISED;
  }

  /** The piece is where it stands in the room, or not in there any more, and the jack goes by
   *  what is on it again. */
  end(): void {
    this.up = 0;
    this.show(0);
    [this.jack.under, this.jack.up, this.jack.stroke] = [null, null, 0];
  }
}

export class Glide {
  private s = 0;

  constructor(readonly id: string, private readonly from: Drawn) {}

  /** A step on. True once it stands where the room has it. */
  step(delta: number, item: FurnitureItem | undefined, piece: Piece | undefined): boolean {
    if (!item || !piece) return true;
    this.s += delta;
    const inRack = item.bay !== undefined;
    const part = Math.min(1, this.s / (inRack ? RACK_S : GLIDE_S));
    if (inRack) putInRack(piece, this.from, standing(item), part);
    else put(piece, this.from, standing(item), smooth(part), smooth(part));
    return part === 1;
  }
}
