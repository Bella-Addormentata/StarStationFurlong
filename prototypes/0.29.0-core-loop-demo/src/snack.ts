/**
 * 🍅 Something to eat in a fox's paw: what was picked at a plant rack (plants.ts), or a
 * slice of the birthday cake. It takes three bites, and each takes a piece of it. The
 * rig lifts the paw (voxelCharacter.ts), in the game of everybody in the room
 * (peerLooks.ts).
 *
 * Pinned by snack.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GREEN_LETTUCE, TOMATO, basilLeaves, lettuceLeaves, stem } from './cropShapes';
import type { CropName } from './plants';

export type SnackKind = CropName | 'cake';

/** What the player reads while the fox eats it. */
export const TASTES: Record<SnackKind, string> = {
  tomatoes: '🍅 Sweet, and still warm from the lights.',
  basil: '🌿 It smells like summer on Earth.',
  lettuce: '🥬 Crisp. Nobody had to fly it here.',
  cake: '🍰 A slice of birthday cake.',
};

export const isSnack = (v: unknown): v is SnackKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(TASTES, v);

/** What a player's entry in the room says of it, while they eat. */
export interface Eating {
  kind: SnackKind;
  /** When they began, in ms: it tells one from the next of its kind. */
  at: number;
}

/** That as read from an entry, or undefined if it makes no sense. */
export function cleanEating(v: unknown): Eating | undefined {
  const { kind, at } = (v ?? {}) as Partial<Eating>;
  return isSnack(kind) && typeof at === 'number' && Number.isFinite(at) ? { kind, at } : undefined;
}

/** So long the paw only holds it out, s, and so long each bite takes. */
const SHOWN_S = 0.6;
const BITE_S = 1.4;
export const BITES = 3;
/** All of it. */
export const SNACK_S = SHOWN_S + BITES * BITE_S;

export interface Bite {
  /** How far the arm is held out, 0 to 1… */
  out: number;
  /** …and how far from there up to the muzzle. */
  raise: number;
  /** How many bites are gone. */
  gone: number;
}

/** From 0 to 1 and back within one, 1 in the middle. */
const wave = (x: number): number => 0.5 - 0.5 * Math.cos(2 * Math.PI * x);

/** How it goes: held out first, then up for each bite, and down after the last; null
 *  once it is over. */
export function biteAt(t: number): Bite | null {
  if (t >= SNACK_S) return null;
  const bites = Math.max(0, t - SHOWN_S) / BITE_S;
  const [raise, gone] = [wave(bites), Math.floor(bites + 0.5)];
  return { out: gone === BITES ? raise : wave(Math.min(t / SHOWN_S, 0.5)), raise, gone };
}

const mesh = (geometry: THREE.BufferGeometry, color: number, emissive = 0): THREE.Mesh =>
  new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ color, emissive, emissiveIntensity: 0.3, side: THREE.DoubleSide }));

/** A small tomato with its leaves on top. */
function tomato(x: number, y: number, z: number): THREE.Mesh[] {
  const green = Array.from({ length: 5 }, (_, i) => new THREE.ConeGeometry(0.012, 0.05, 4).rotateZ(-1.2).translate(0.025, 0.062, 0).rotateY((i / 5) * 2 * Math.PI));
  const parts = [mesh(new THREE.SphereGeometry(0.07, 14, 10).scale(1, 0.9, 1), ...TOMATO), mesh(mergeGeometries(green), 0x4f9a3d, 0x2f6a24)];
  for (const part of parts) part.position.set(x, y, z);
  return parts;
}

/** What is between so far and so far from the tip of a slice of the cake on the table
 *  (furniture.ts): sponge, with buttercream in it and on top. */
const slice = (from: number, to: number): THREE.Mesh[] => ([
  [0, 0.07, 0xf0d29a], [0.07, 0.02, 0xfff6e6], [0.09, 0.07, 0xf0d29a], [0.16, 0.035, 0xc3e4e0],
] as const).map(([y, tall, color]) => {
  const plan = new THREE.Shape([[from, -from], [to, -to], [to, to], [from, from]].map(([along, across]) => new THREE.Vector2(across * 0.42, 0.15 - along)));
  return mesh(new THREE.ExtrudeGeometry(plan, { depth: tall, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0), color);
});

/** The pieces there are of each, by the bite that takes them. */
const PIECES: Record<SnackKind, () => THREE.Mesh[][]> = {
  tomatoes: () => [tomato(0, 0.16, 0), tomato(0.07, 0.05, 0), tomato(-0.07, 0.05, 0)],
  basil: () => {
    const [top, second, third, ...low] = basilLeaves();
    return [[...top, ...second], third, [...low.flat(), stem(0.2)]].map((leaves) => [mesh(mergeGeometries(leaves), 0x5cb558, 0x2f7a35)]);
  },
  lettuce: () => lettuceLeaves().map((leaves) => [mesh(mergeGeometries(leaves), ...GREEN_LETTUCE)]),
  cake: () => [slice(0, 0.14), slice(0.14, 0.22), slice(0.22, 0.3)],
};

/** One that is being eaten. */
export class Snack {
  public readonly group = new THREE.Group();
  private readonly pieces: THREE.Mesh[][];
  /** As performance.now() has it. (It takes no longer where the frames do, or where there
   *  are none, in a tab that is hidden.) */
  private readonly began: number;

  /** `gone`: for how long they have been at it, s. */
  constructor(kind: SnackKind, gone = 0) {
    this.began = performance.now() - Math.max(0, gone) * 1000;
    this.pieces = PIECES[kind]();
    this.group.add(...this.pieces.flat());
    // (Big enough to be seen across a room.)
    this.group.scale.setScalar(1.25);
  }

  /** Where the paw is now, or null once it is eaten up. */
  public step(): Bite | null {
    const at = biteAt((performance.now() - this.began) / 1000);
    this.pieces.forEach((piece, i) => { for (const part of piece) part.visible = at !== null && i >= at.gone; });
    return at;
  }

  public dispose(): void {
    this.group.removeFromParent();
    for (const part of this.pieces.flat()) {
      part.geometry.dispose();
      (part.material as THREE.Material).dispose();
    }
  }
}
