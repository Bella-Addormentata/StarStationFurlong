/**
 * ✋ What a fox has in its arms, as it is seen there (arms.ts): the piece itself, before its
 * chest, with a paw at either side. The rig holds it (voxelCharacter.ts hold), in the game of
 * everybody in the room (peerLooks.ts).
 *
 * Pinned by heldView.test.ts.
 */

import * as THREE from 'three';
import type { Held } from './arms';
import { BOOK, buildBook } from './bookBuild';
import type { PrintKind } from './bookKinds';
import { showCrate } from './crateBuild';
import { FURNITURE_DEFS, disposeItemGroup } from './furniture';
import type { FurnitureKind, Rot } from './furniture';
import { showCan } from './gasCanBuild';
import { isAlong } from './jackFloor';
import { mountedGroup } from './platedHull';
import { PAW_REACH, SHOULDER } from './voxelCharacter';
import { buildCone } from './coneBuild';
import { GADGET_SHAPES, gadgetSkin } from './gadgetShapes';
import type { Stock } from './machining';
import { MATERIAL_LOOKS } from './materialShapes';
import { ROLL, buildRolls } from './rollBuild';
import type { RollKind } from './rollKinds';
import type { YarnKind } from './yarn';

/** How far the arms are lifted to hold something, radians, and where the paws are then, m
 *  over the floor. */
const LIFTED = -1.15;
const PAWS_Y = SHOULDER.y + PAW_REACH * -Math.cos(LIFTED);
/** How far out they go to either side, at least and at most. */
const PAWS_X = [0.16, 0.68] as const;
/** So far before its middle its belly ends, and its head. */
const BELLY_Z = 0.37;
const HEAD_Z = 0.62;
/** It holds nothing lower than this, and nothing over its chin that need not be. */
const LOWEST_Y = 0.35;
const CHIN_Y = 1.45;
/** The shade of a parasol is over its head (its ears go through), as long as the paws can hold
 *  the foot of it. */
const HEAD_Y = 2.6;
const HIGHEST_Y = 1;

/** Flowers and balloons are pictures on panes, far wider than what is to be seen on them: how
 *  deep they are where they touch the belly, and how wide between the paws. */
const PANES = { deep: 0.45, wide: 0.12 } as const;
const ON_PANES: ReadonlySet<FurnitureKind> = new Set([
  'smiley-bouquet', 'rose-bouquet', 'purple-bouquet', 'lavender-bouquet', 'birthday-balloons',
] as const);

/** Where an arm is as it holds something: its turns about x and z at the shoulder. */
export type ArmPose = Readonly<{ x: number; z: number }>;

export interface HeldView {
  /** The piece, where a fox that stands at the origin and looks along +z holds it. */
  readonly group: THREE.Group;
  /** 🛒 It is on the floor by the fox, and doesn't sway with it (jackView.ts). */
  readonly onFloor?: boolean;
  /** 📖 It has that in its paws as it sits, too. */
  readonly sits?: boolean;
  /** Its left arm and its right one. One that has none swings as it walks. */
  arms: readonly [ArmPose | null, ArmPose | null];
  dispose(): void;
}

/** How it is turned in the arms at first, in quarter turns: with its front to the fox, which
 *  is how it is of use to the player once it is set down. */
export function frontToFox(kind: FurnitureKind): Rot {
  const { device, seats } = FURNITURE_DEFS[kind];
  const front = seats?.[0]?.faceAngle ?? (device ? Math.atan2(device.front.x, device.front.z) : Math.PI);
  return (((Math.round((Math.PI - front) / (Math.PI / 2)) % 4) + 4) % 4) as Rot;
}

/** 🛒 The same on the forks of a pallet jack: lengthwise, so that it goes through a door. */
export function lengthwise(kind: FurnitureKind): Rot {
  const front = frontToFox(kind);
  return isAlong(kind, front) ? front : (((front + 1) % 4) as Rot);
}

/** The boxes around the parts of something that hangs on nothing. */
function partBoxes(piece: THREE.Object3D): THREE.Box3[] {
  const boxes: THREE.Box3[] = [];
  piece.updateMatrixWorld(true);
  piece.traverse((part) => { if (part instanceof THREE.Mesh) boxes.push(new THREE.Box3().setFromObject(part)); });
  return boxes;
}

const least = (boxes: readonly THREE.Box3[], side: 'x' | 'y' | 'z'): number => Math.min(...boxes.map(({ min }) => min[side]));
const most = (boxes: readonly THREE.Box3[], side: 'x' | 'y' | 'z'): number => Math.max(...boxes.map(({ max }) => max[side]));

/** Before the chest, both paws at it. */
function beforeChest(piece: THREE.Object3D, kind: FurnitureKind): HeldView['arms'] {
  const boxes = partBoxes(piece);
  const foot = least(boxes, 'y');
  const height = most(boxes, 'y') - foot;
  let low = Math.max(LOWEST_Y, Math.min(CHIN_Y - height, PAWS_Y - height / 2));
  /** Its parts between two heights over the floor, as it is held. */
  const between = (y0: number, y1: number) => boxes.filter(({ min, max }) => max.y - foot + low > y0 && min.y - foot + low < y1);
  // What is over its chin doesn't keep it from the belly.
  const body = between(0, CHIN_Y);
  const middle = (least(body, 'x') + most(body, 'x')) / 2;
  const ahead = BELLY_Z + (ON_PANES.has(kind) ? PANES.deep : -least(body, 'z'));
  const shade = boxes.filter(({ min }) => min.y - foot > HEAD_Y - HIGHEST_Y - 0.02 && min.z + ahead < HEAD_Z);
  if (shade.length > 0) low = Math.max(low, HEAD_Y - (least(shade, 'y') - foot));
  piece.position.set(-middle, low - foot, ahead);

  const grip = between(PAWS_Y - 0.1, PAWS_Y + 0.1);
  const wide = ON_PANES.has(kind) || grip.length === 0 ? PANES.wide : Math.max(most(grip, 'x') - middle, middle - least(grip, 'x'));
  const out = Math.asin((THREE.MathUtils.clamp(wide + 0.11, ...PAWS_X) - SHOULDER.x) / PAW_REACH);
  return [{ x: LIFTED, z: -out }, { x: LIFTED, z: out }];
}

const UP = new THREE.Vector3(0, 1, 0);

/** A long board that stands in a room lies in the arms: its nose ahead, to one side, back, or
 *  to the other, as it is turned. Along the fox it is under its right arm, and across it
 *  before its belly. */
function longBoard(piece: THREE.Object3D, kind: FurnitureKind, turn: Rot): HeldView['arms'] {
  piece.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  piece.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 2));
  if (turn % 2) {
    const arms = beforeChest(piece, kind);
    // (It is thin: both paws are behind it.)
    piece.position.z += 0.17;
    return arms;
  }
  piece.updateMatrix();
  const box = new THREE.Box3().setFromObject(piece);
  const middle = box.getCenter(new THREE.Vector3());
  piece.position.set(0.5 - middle.x, 0.92 - middle.y, 0.12 - middle.z);
  return [null, { x: 0, z: 0.5 }];
}

/** A piece on its way, as it stands in a room, at the origin; and how to let go of it. */
export function buildPiece({ kind, crate, turn = 0 }: Held): { piece: THREE.Group; dispose(): void } {
  const piece = mountedGroup({ id: 'in-arms', kind, pos: { x: 0, z: 0 }, rot: turn, movable: true });
  if (crate) (kind === 'gas-can' ? showCan : showCrate)(piece, crate);
  const lights: THREE.Light[] = [];
  piece.traverse((part) => {
    if (part instanceof THREE.Light) lights.push(part);
    // A click goes to what is behind it.
    if (part instanceof THREE.Mesh) part.raycast = () => {};
  });
  // (With one light more or less, everything in the room has to be made ready anew.)
  for (const light of lights) light.removeFromParent();
  return {
    piece,
    dispose() {
      disposeItemGroup(piece);
      for (const light of lights) light.dispose();
      piece.removeFromParent();
    },
  };
}

/** 🧵 A spool of yarn, between its paws. */
export function buildSpool(kind: YarnKind): HeldView {
  const cone = buildCone((color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  cone.show(kind);
  cone.group.scale.setScalar(1.5);
  cone.group.position.set(0, PAWS_Y + 0.04, BELLY_Z + 0.16);
  cone.group.traverse((part) => { if (part instanceof THREE.Mesh) part.raycast = () => {}; });
  const inwards = Math.asin((SHOULDER.x - 0.2) / PAW_REACH);
  return {
    group: new THREE.Group().add(cone.group),
    arms: [{ x: LIFTED, z: inwards }, { x: LIFTED, z: -inwards }],
    dispose() {
      disposeItemGroup(cone.group);
      cone.group.parent?.removeFromParent();
    },
  };
}

/** 🧱 So many metal blocks, between its paws, 📜 or hull plates, steel beams or copper pipes: one on the other. */
export function buildBlocks({ kind, units }: Stock): HeldView {
  const [long, high] = kind === 'block' ? [0.3, 0.12] : kind === 'plate' ? [0.42, 0.05] : [0.6, 0.08];
  const part = kind === 'block' ? null : MATERIAL_LOOKS[kind === 'pipe' ? 'copper' : kind];
  const [shape, skin, pile] = [
    part ? part.shape(long, high) : GADGET_SHAPES.block(long, high), part ? new THREE.MeshStandardMaterial({ color: part.skin[0], roughness: part.skin[1], metalness: part.skin[2] }) : gadgetSkin(), new THREE.Group(),
  ];
  for (let i = 0; i < units; i++) {
    const block = new THREE.Mesh(shape, skin);
    block.position.y = i * high;
    block.rotation.y = i % 2 ? 0.12 : -0.05;
    block.raycast = () => {};
    pile.add(block);
  }
  pile.position.set(0, PAWS_Y - high / 2, BELLY_Z + 0.1);
  const out = Math.asin((long / 2 + 0.06 - SHOULDER.x) / PAW_REACH);
  return {
    group: new THREE.Group().add(pile),
    arms: [{ x: LIFTED, z: -out }, { x: LIFTED, z: out }],
    dispose() {
      shape.dispose();
      skin.dispose();
      pile.parent?.removeFromParent();
    },
  };
}

/** 🧶 A roll of fabric, that lies across its arms. */
export function buildRoll(kind: RollKind): HeldView {
  const { mesh, show } = buildRolls((color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness }), 1);
  show([kind]);
  mesh.position.set(0, PAWS_Y + 0.05, BELLY_Z + ROLL.thick / 2 + 0.05);
  mesh.raycast = () => {};
  const group = new THREE.Group().add(mesh);
  return {
    group,
    arms: [{ x: LIFTED, z: -0.06 }, { x: LIFTED, z: 0.06 }],
    dispose() {
      disposeItemGroup(mesh);
      group.removeFromParent();
    },
  };
}

/** 📖 A book, or paper, between its paws. One that it reads is open. */
export function buildPrint(kind: PrintKind, open = false): HeldView {
  const { group: book, dispose } = buildBook(kind, open);
  book.position.set(0, PAWS_Y + (open ? 0.14 : 0.1), BELLY_Z + (open ? 0.2 : 0.1));
  const wide = open ? BOOK.wide : BOOK.wide / 2;
  const out = Math.asin((wide + 0.05 - SHOULDER.x) / PAW_REACH);
  const group = new THREE.Group().add(book);
  return {
    group,
    sits: true,
    arms: [{ x: LIFTED, z: -out }, { x: LIFTED, z: out }],
    dispose() {
      dispose();
      group.removeFromParent();
    },
  };
}

export function buildHeld(held: Held): HeldView {
  const { piece, dispose } = buildPiece(held);
  const { kind, turn = 0 } = held;
  const arms = kind === 'surfboard' ? longBoard(piece, kind, turn) : beforeChest(piece, kind);
  const group = new THREE.Group().add(piece);
  return {
    group,
    arms,
    dispose() {
      dispose();
      group.removeFromParent();
    },
  };
}
