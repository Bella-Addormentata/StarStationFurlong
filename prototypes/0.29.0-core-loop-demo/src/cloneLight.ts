/**
 * 🧬✨ The fox as a figure of light: the pattern of a clone, before there is a
 * body (owner, 2026-12-26: "an artistic video sequence for first time players as
 * they create their character and begin the cloning process").
 *
 * The fox chooser shows it in an empty tank (foxChooser.ts), and the film of the
 * first cloning (cloningFilm.ts) breaks it into points of light and builds the
 * body from them. Both take the player's own fox, the rig that the game draws
 * (voxelCharacter.ts), so whatever they choose shows at once.
 */

import * as THREE from 'three';
import type { VoxelCharacter } from './voxelCharacter';

/** The colour of the light, over the fox's own. */
export const LIGHT = 0x8fe9ff;

/** What the light's shaders follow, shared by all parts of one fox. */
export interface LightUniforms {
  uTime: { value: number };
  /** The figure is gone below this height (metres): it breaks up from its feet. */
  uCut: { value: number };
}

export const lightUniforms = (): LightUniforms => ({ uTime: { value: 0 }, uCut: { value: -10 } });

/** A steady noise in 0..1 for any place, the same in the figure's shader and in
 *  the points' (GLSL). */
export const GLSL_HASH = `
float lightHash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}`;

/**
 * Draw `rig` as light. Its materials become copies of their own that glow, so
 * nothing the game shares between foxes changes. A look set later (`setLook`)
 * colours them too, if none was set before: a rig works a look's shades out from
 * the colours that it finds on a material the first time.
 */
export function lightUp(rig: VoxelCharacter, uniforms: LightUniforms): void {
  const made = new Map<THREE.Material, THREE.Material>();
  rig.masterGroup.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let lit = made.get(mesh.material);
    if (!lit) {
      lit = mesh.material.clone();
      glow(lit, uniforms);
      made.set(mesh.material, lit);
    }
    mesh.material = lit;
  });
}

function glow(material: THREE.Material, uniforms: LightUniforms): void {
  const outline = material.side === THREE.BackSide;
  const drawn = !!(material as THREE.MeshBasicMaterial).map; // the face, drawn on a patch
  material.transparent = true;
  if (outline) {
    (material as THREE.MeshBasicMaterial).color.setHex(LIGHT);
    material.opacity = 0.5;
    material.depthWrite = false;
    material.blending = THREE.AdditiveBlending;
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLightAt;\nvarying vec3 vLightNormal;\nvarying vec3 vLightEye;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vLightAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vLightNormal = normalize(normalMatrix * normal);
        vLightEye = -mvPosition.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLightAt;
        varying vec3 vLightNormal;
        varying vec3 vLightEye;
        uniform float uTime;
        uniform float uCut;
        ${GLSL_HASH}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        float cutAt = uCut + (lightHash(floor(vLightAt * 26.0)) - 0.5) * 0.5;
        if (vLightAt.y < cutAt) discard;
        ${outline || drawn ? '' : `
        float rim = pow(1.0 - abs(dot(normalize(vLightNormal), normalize(vLightEye))), 2.2);
        float line = 0.93 + 0.07 * sin(vLightAt.y * 95.0 - uTime * 5.0);
        float sweep = smoothstep(0.16, 0.0, abs(fract(vLightAt.y * 0.26 - uTime * 0.22) - 0.5) * 3.8);
        vec3 light = vec3(0.27, 0.81, 1.0);
        gl_FragColor.rgb = (mix(gl_FragColor.rgb, diffuseColor.rgb, 0.45) * 0.85 + light * (0.03 + rim * 0.6 + sweep * 0.2)) * line;
        gl_FragColor.a *= 0.74 + rim * 0.26;`}
        gl_FragColor.rgb += vec3(0.5, 0.9, 1.0) * smoothstep(0.22, 0.0, vLightAt.y - cutAt) * step(-5.0, uCut);`,
      );
  };
  // Materials with the same source would share one program, made from the first one's shader.
  material.customProgramCacheKey = () => `clone-light-${outline ? 'outline' : drawn ? 'drawn' : 'fur'}`;
}

/** Points on the outside of a fox: three numbers each, in metres from the floor
 *  between its feet, and the colour there (linear). */
export interface FoxPoints {
  at: Float32Array;
  colour: Float32Array;
  count: number;
}

/** A steady stream of numbers in 0..1. */
export function steadyRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The colour of a drawn patch at (u, v), or null where nothing is drawn. */
type Drawn = (u: number, v: number) => THREE.Color | null;

function readDrawn(map: THREE.Texture | null | undefined): Drawn | null {
  const canvas = map?.image as HTMLCanvasElement | undefined;
  try {
    const { width, height } = canvas!;
    const { data } = canvas!.getContext('2d')!.getImageData(0, 0, width, height);
    return (u, v) => {
      const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
      const y = Math.min(height - 1, Math.max(0, Math.floor((1 - v) * height)));
      const i = (y * width + x) * 4;
      return data[i + 3] < 128 ? null : new THREE.Color().setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace);
    };
  } catch {
    return null; // no picture to read: the fur under it has points of its own
  }
}

/** The drawn face is small and what one looks at, so it gets this many times the
 *  points that its size alone would give it. */
const FACE_SHARE = 5;

/** `count` points spread evenly over what one sees of `rig`, as it stands now. */
export function pointsOn(rig: VoxelCharacter, count: number, random = steadyRandom(7)): FoxPoints {
  interface Face { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; colour: THREE.Color; drawn: Drawn | null; uv: number[] | null }
  const faces: Face[] = [];
  const upTo: number[] = [];
  let area = 0;
  rig.masterGroup.updateMatrixWorld(true);
  const side = new THREE.Vector3();
  const other = new THREE.Vector3();
  rig.masterGroup.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.side === THREE.BackSide) return;
    const { color, map } = mesh.material as THREE.MeshBasicMaterial;
    const drawn = map ? readDrawn(map) : null;
    if (!color || (map && !drawn)) return;
    const { position, uv } = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    const n = index ? index.count : position.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
      const [a, b, c] = ids.map((id) => new THREE.Vector3().fromBufferAttribute(position, id).applyMatrix4(mesh.matrixWorld));
      const size = side.subVectors(b, a).cross(other.subVectors(c, a)).length() / 2;
      if (!(size > 0)) continue;
      area += size * (drawn ? FACE_SHARE : 1);
      faces.push({ a, b, c, colour: color, drawn, uv: drawn && uv ? ids.flatMap((id) => [uv.getX(id), uv.getY(id)]) : null });
      upTo.push(area);
    }
  });
  const at = new Float32Array(count * 3);
  const colour = new Float32Array(count * 3);
  let made = 0;
  for (let tries = 0; made < count && tries < count * 8 && faces.length > 0; tries++) {
    const want = random() * area;
    let lo = 0;
    let hi = upTo.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (upTo[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    const f = faces[lo];
    let u = random();
    let v = random();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const w = 1 - u - v;
    let c: THREE.Color | null = f.colour;
    if (f.drawn) c = f.uv ? f.drawn(f.uv[0] * w + f.uv[2] * u + f.uv[4] * v, f.uv[1] * w + f.uv[3] * u + f.uv[5] * v) : null;
    if (!c) continue;
    at[made * 3] = f.a.x * w + f.b.x * u + f.c.x * v;
    at[made * 3 + 1] = f.a.y * w + f.b.y * u + f.c.y * v;
    at[made * 3 + 2] = f.a.z * w + f.b.z * u + f.c.z * v;
    colour.set([c.r, c.g, c.b], made * 3);
    made++;
  }
  return { at: at.subarray(0, made * 3), colour: colour.subarray(0, made * 3), count: made };
}

/** The cubes that such points fill, `size` metres wide each: their middles and
 *  the colour of what is in them, from the feet up. */
export function cubesOf({ at, colour, count }: FoxPoints, size: number): FoxPoints {
  const cells = new Map<string, { x: number; y: number; z: number; r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => Math.round(at[i * 3 + k] / size));
    const key = `${x},${y},${z}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { x, y, z, r: 0, g: 0, b: 0, n: 0 }));
    cell.r += colour[i * 3];
    cell.g += colour[i * 3 + 1];
    cell.b += colour[i * 3 + 2];
    cell.n++;
  }
  const all = [...cells.values()].sort((p, q) => p.y - q.y || p.x - q.x || p.z - q.z);
  return {
    at: Float32Array.from(all.flatMap((c) => [c.x * size, c.y * size, c.z * size])),
    colour: Float32Array.from(all.flatMap((c) => [c.r / c.n, c.g / c.n, c.b / c.n])),
    count: all.length,
  };
}

/** A round, soft light. */
export function haloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 16; i++) fade.addColorStop(i / 16, `rgba(255,255,255,${((1 - i / 16) ** 3.2).toFixed(4)})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** For the shaders of the tank's own parts: where on them, and seen from where. */
export const PLAIN_VERTEX = `
varying vec2 vUv;
varying vec3 vNormalAt;
varying vec3 vEye;
varying vec3 vAt;
void main() {
  vUv = uv;
  vAt = position;
  vNormalAt = normalMatrix * normal;
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  vEye = -seen.xyz;
  gl_Position = projectionMatrix * seen;
}`;

/** The glass of a tank, `r` metres wide from its middle: its two edges and the
 *  light on it, and nothing else that one could see. */
export function tankGlass(r: number, height: number): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
  return new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, height, 64, 1, true),
    new THREE.ShaderMaterial({
      vertexShader: PLAIN_VERTEX,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fragmentShader: `varying vec2 vUv; varying vec3 vNormalAt; varying vec3 vEye;
        void main() {
          vec3 n = normalize(vNormalAt);
          float rim = pow(1.0 - abs(dot(n, normalize(vEye))), 3.0);
          float shine = smoothstep(0.045, 0.0, abs(n.x + 0.62)) * 0.4 + smoothstep(0.02, 0.0, abs(n.x + 0.5)) * 0.22 + smoothstep(0.03, 0.0, abs(n.x - 0.74)) * 0.25;
          shine *= smoothstep(0.02, 0.12, vUv.y) * smoothstep(0.98, 0.86, vUv.y);
          vec3 light = vec3(0.5, 0.85, 0.95) * (rim * 0.5 + shine * 0.55);
          gl_FragColor = vec4(light, max(light.g, 0.02));
          #include <colorspace_fragment>
        }`,
    }),
  );
}
