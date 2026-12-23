/**
 * 🛸 The ore cutter's drone, and its beam: what flies out to a rock when
 * someone aboard uses the ore cutter (oreCutterBuild.ts is the console,
 * cutterView.ts the view from the drone).
 *
 * The other players' drones are drawn among the rocks by ringField.ts, each
 * hanging over the seam it cuts, and the mining robots' (robotDig.ts), which
 * are trimmed in teal. Pure Three.js.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { oreInfo } from './ore';
import type { OreKind } from './ore';

/** Where the beam leaves the drone, in its own frame (it looks along −Z). */
export const NOZZLE = new THREE.Vector3(0, -0.16, -0.62);

const HULL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.45, fog: false });
const LIGHTS = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
/** By its trim: what the light falls on, and what shines by itself. */
const shapes = new Map<number, [hull: THREE.BufferGeometry, lights: THREE.BufferGeometry]>();

/** A squat body, four thrusters on arms, a lens and the nozzle. */
function droneShape(trim: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const [white, dark] = [0xd9dee6, 0x2a313c];
  const at = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number): THREE.BufferGeometry => {
    const { r, g, b } = new THREE.Color(color);
    const colors = Array.from({ length: geometry.getAttribute('position').count }, () => [r, g, b]).flat();
    return geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)).translate(x, y, z);
  };
  const lens = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14).rotateX(Math.PI / 2);
  const nozzle = new THREE.CylinderGeometry(0.05, 0.09, 0.28, 10).rotateX(-Math.PI / 2);
  const corners = [-1, 1].flatMap((x) => [-1, 1].map((z) => [x, z]));
  return [
    mergeGeometries([
      at(new THREE.BoxGeometry(0.62, 0.36, 0.8), white, 0, 0, 0),
      at(new THREE.BoxGeometry(0.66, 0.08, 0.5), trim, 0, 0, 0.05),
      ...corners.map(([x, z]) => at(new THREE.BoxGeometry(0.34, 0.07, 0.07), dark, x * 0.42, 0.1, z * 0.3)),
      ...corners.map(([x, z]) => at(new THREE.CylinderGeometry(0.13, 0.17, 0.2, 10), dark, x * 0.62, 0.1, z * 0.3)),
      at(nozzle, dark, NOZZLE.x, NOZZLE.y, NOZZLE.z + 0.14),
    ]),
    mergeGeometries([
      ...corners.map(([x, z]) => at(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 10), 0x8fd0ff, x * 0.62, -0.01, z * 0.3)),
      at(lens, 0x9fe8ff, 0, 0.05, -0.43),
    ]),
  ];
}

/** A player's drone, or a robot's. All of a kind share one shape, which stays:
 *  there is nothing to dispose of. */
export function buildCutterDrone(robot = false): THREE.Group {
  const trim = robot ? 0x2fd6c3 : 0xd4a84b;
  if (!shapes.has(trim)) shapes.set(trim, droneShape(trim));
  const [hull, lights] = shapes.get(trim)!;
  const g = new THREE.Group();
  g.name = 'cutterDrone';
  g.add(new THREE.Mesh(hull, HULL), new THREE.Mesh(lights, LIGHTS));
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
