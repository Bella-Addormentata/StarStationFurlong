/**
 * 🛸 The ore cutter's drone, and its beam: what flies out to a rock when
 * someone aboard uses the ore cutter (oreCutterBuild.ts is the console,
 * cutterView.ts the view from the drone).
 *
 * The other players' drones are drawn among the rocks by ringField.ts, each
 * hanging over the seam it cuts. Pure Three.js.
 */

import * as THREE from 'three';
import { oreInfo } from './ore';
import type { OreKind } from './ore';

/** Where the beam leaves the drone, in its own frame (it looks along −Z). */
export const NOZZLE = new THREE.Vector3(0, -0.16, -0.62);

/** The drone: a squat body, four thrusters on arms, a lens and the nozzle. */
export function buildCutterDrone(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'cutterDrone';
  const white = new THREE.MeshStandardMaterial({ color: 0xd9dee6, roughness: 0.45, metalness: 0.35, fog: false });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.55, metalness: 0.6, fog: false });
  const amber = new THREE.MeshStandardMaterial({ color: 0xd4a84b, roughness: 0.4, metalness: 0.5, fog: false });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(0.62, 0.36, 0.8), white, 0, 0, 0);
  add(new THREE.BoxGeometry(0.66, 0.08, 0.5), amber, 0, 0, 0.05);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      add(new THREE.BoxGeometry(0.34, 0.07, 0.07), dark, x * 0.42, 0.1, z * 0.3);
      add(new THREE.CylinderGeometry(0.13, 0.17, 0.2, 10), dark, x * 0.62, 0.1, z * 0.3);
      add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 10), new THREE.MeshBasicMaterial({ color: 0x8fd0ff, fog: false }), x * 0.62, -0.01, z * 0.3);
    }
  }
  const lens = add(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, fog: false }), 0, 0.05, -0.43);
  lens.rotation.x = Math.PI / 2;
  const nozzle = add(new THREE.CylinderGeometry(0.05, 0.09, 0.28, 10), dark, NOZZLE.x, NOZZLE.y, NOZZLE.z + 0.14);
  nozzle.rotation.x = -Math.PI / 2;
  return g;
}

export interface CutterBeam {
  readonly group: THREE.Group;
  /** From `a` to `b` in the group's parent, flickering with `t` (s). */
  aim(a: THREE.Vector3, b: THREE.Vector3, t: number): void;
  setOre(ore: OreKind): void;
  dispose(): void;
}

/** A soft round spot, painted once and shared. */
let spotTexture: THREE.Texture | null = null;
export function spotMap(): THREE.Texture | null {
  if (spotTexture || typeof document === 'undefined') return spotTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  spotTexture = new THREE.CanvasTexture(canvas);
  return spotTexture;
}

/** The cutting beam: a white core in a glow of the ore's colour, and a glare
 *  where it strikes. */
export function buildBeam(): CutterBeam {
  const group = new THREE.Group();
  group.name = 'cutterBeam';
  const tube = (radius: number, opacity: number): THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial> => {
    const geometry = new THREE.CylinderGeometry(radius, radius * 0.7, 1, 8, 1, true);
    geometry.translate(0, 0.5, 0);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const core = tube(0.022, 0.95);
  const glow = tube(0.075, 0.34);
  const glare = new THREE.Sprite(new THREE.SpriteMaterial({
    map: spotMap(), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  group.add(glare);
  const up = new THREE.Vector3(0, 1, 0);
  const along = new THREE.Vector3();
  return {
    group,
    aim(a, b, t) {
      along.subVectors(b, a);
      const length = along.length() || 1;
      const flicker = 0.86 + 0.14 * Math.sin(t * 61) * Math.sin(t * 37);
      for (const [mesh, wide] of [[core, 1], [glow, flicker]] as const) {
        mesh.position.copy(a);
        mesh.quaternion.setFromUnitVectors(up, along.clone().divideScalar(length));
        mesh.scale.set(wide, length, wide);
      }
      glare.position.copy(b);
      glare.scale.setScalar(0.85 * flicker);
    },
    setOre(ore) {
      glow.material.color.set(oreInfo(ore).color);
      glare.material.color.set(oreInfo(ore).color).lerp(new THREE.Color(0xffffff), 0.45);
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of [core, glow]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      glare.material.dispose();
    },
  };
}
