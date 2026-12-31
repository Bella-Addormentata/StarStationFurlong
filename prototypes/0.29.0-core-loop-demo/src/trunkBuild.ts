/**
 * 🧰 What is in the room's trunk, for whoever has it open: the tray with tools at its front
 * stays as it is, and behind it lies the ore and ice that players put in (trunksHere.ts), a lump
 * for each unit. 🔧 The tools that players made and put in there (trunksHere.ts) lie on those that are always there.
 *
 * World shows that with showTrunk. Local frame of the trunk (rot 0): its latches are at +z, and
 * whoever is at it looks down into it from there. Pinned by trunkBuild.test.ts.
 */

import * as THREE from 'three';
import type { Cargo } from './cargo';
import { CRATE_LIMIT } from './crates';
import type { BuildCtx } from './furniture';
import { noOre } from './ore';
import { oreLumps } from './oreLumps';
import type { OreLumps } from './oreLumps';
import type { MadeTool } from './tools';

/** The space for it, m: from the left to the right, from the floor up, and from the back to the
 *  tools. */
export const TRAY = { x: 0.45, floor: 0.07, top: 0.5, back: -0.25, front: 0.035 } as const;
/** How big a lump is, and from one to the next. */
const LUMP = 0.052;
const STEP = { x: 0.098, y: 0.084, z: 0.118 } as const;

/** Where each unit lies: nine side by side in two rows, and eight in the gaps between those,
 *  heaped up against the back, for the tools hide what lies low behind them. */
const HEAPED = [[0, 0], [0, 1], [1, 0], [0, 2], [1, 1], [1, 2]] as const;
const SPOTS = HEAPED.flatMap(([row, layer]) => Array.from({ length: layer === 1 ? 8 : 9 }, (_, i) => {
  const [across, n] = [Math.ceil(i / 2) * (i % 2 === 0 ? 1 : -1) + (layer === 1 ? 0.5 : 0), (row * 3 + layer) * 9 + i];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(across * STEP.x, TRAY.floor + LUMP + layer * STEP.y, TRAY.back + LUMP + 0.012 + row * STEP.z + ((n * 5) % 3) * 0.004),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(n * 1.7, n * 2.4, n * 0.9)), new THREE.Vector3(1, 0.9, 1),
  );
})).slice(0, CRATE_LIMIT);

export function buildTray({ m, place, attach }: Pick<BuildCtx, 'm' | 'place' | 'attach'>): void {
  const high = 0.25;
  place(new THREE.BoxGeometry(2 * TRAY.x, high, 0.016), m(0x2a3038, 0.8, 0.2), 0, TRAY.floor + high / 2, TRAY.front);
  const lumps = oreLumps(m, LUMP, SPOTS);
  attach(lumps.mesh);
  lumps.mesh.userData.oreLumps = lumps;
}

/** Where the tools lie that players made: over those of the tray (furniture.ts buildStorageTrunk). */
const TOOLS_AT = { y: 0.385, z: 0.105 } as const;

/** 🔧 The tools that players make: each lies on one of those on the tray, out of sight until there is one. (World shows every
 *  part of a piece in each frame, so it is the group around them that is hidden.) */
export function buildMadeTools({ m, attach }: Pick<BuildCtx, 'm' | 'attach'>): void {
  const [yellow, dark, steel, orange] = [m(0xf2b632, 0.5, 0.2), m(0x23282f, 0.7, 0.3), m(0xc9d2dc, 0.3, 0.8), m(0xe8760a, 0.6, 0.2)];
  const part = (geo: THREE.BufferGeometry, look: THREE.Material, x: number, z: number, turn = 0, y = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, look);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const lay = (tool: MadeTool, x: number, parts: THREE.Mesh[]): void => {
    const group = new THREE.Group();
    group.position.set(x, TOOLS_AT.y, TOOLS_AT.z);
    group.userData.madeTool = tool;
    group.visible = false;
    group.add(...parts);
    attach(group);
  };
  const bit = part(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8), steel, 0.09, -0.025);
  bit.rotation.z = Math.PI / 2;
  lay('driver', -0.28, [part(box(0.13, 0.03, 0.04), yellow, 0, -0.025), part(box(0.02, 0.034, 0.044), dark, 0.055, -0.025), part(box(0.034, 0.026, 0.06), dark, -0.03, 0.02), bit]);
  lay('gauge', 0.15, [part(box(0.19, 0.01, 0.016), steel, 0, 0.02), part(box(0.012, 0.01, 0.06), steel, -0.085, -0.012), part(box(0.012, 0.01, 0.05), steel, -0.02, -0.012), part(box(0.05, 0.014, 0.026), dark, -0.005, 0.02)]);
  const ring = (z: number): THREE.Mesh => {
    const mesh = part(new THREE.TorusGeometry(0.018, 0.006, 6, 14), orange, 0.055, z);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  lay('shears', -0.07, [part(box(0.12, 0.006, 0.014), steel, -0.02, 0, 0.2), part(box(0.12, 0.006, 0.014), steel, -0.02, 0, -0.2, 0.006), ring(-0.022), ring(0.022)]);
  const nozzle = part(new THREE.CylinderGeometry(0.006, 0.01, 0.06, 10), orange, 0.085, 0);
  nozzle.rotation.z = Math.PI / 2;
  lay('welder', 0.33, [part(box(0.09, 0.034, 0.036), yellow, 0, 0), part(box(0.03, 0.026, 0.05), dark, -0.025, 0.035), nozzle]);
}
/** Show what is in a trunk, 🔧 with those tools. */
export function showTrunk(item: THREE.Object3D, ore: Cargo = noOre(), tools: readonly MadeTool[] = []): void {
  item.traverse((part) => {
    (part.userData.oreLumps as OreLumps | undefined)?.show(ore);
    const { madeTool } = part.userData as { madeTool?: MadeTool };
    if (madeTool) part.visible = tools.includes(madeTool);
  });
}
