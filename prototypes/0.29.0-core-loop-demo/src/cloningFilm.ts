/**
 * 🎬🧬 The film of the first cloning, over the shots of the arrival (owner,
 * 2026-12-26: "maybe we should have an artistic video sequence for first time
 * players as they create their character and begin the cloning process").
 *
 *  1. THE PATTERN: the fox that the player chose, as a figure of light, goes from
 *     the title to the middle of the screen, breaks up from its feet, and flies
 *     out into space as points of light;
 *  2. THE JOURNEY: they travel ahead of the camera, through the arrival's own
 *     shots of the sky, the planet and the station, and into its module;
 *  3. THE GROWING: inside the vat the water rises, and the body is built out of
 *     the light, cube by cube, from the feet up;
 *  4. THE FIRST LOOK: the eyes open, and the room is there, through green water
 *     and glass.
 *
 * The arrival (arrivalSequence.ts) says which shot plays and how far it is; this
 * draws what is on top of the game's own picture. Nothing here is recorded, so it
 * is always the player's own fox and their own room.
 */

import * as THREE from 'three';
import type { ArrivalFilm, FilmFrame } from './arrivalSequence';
import {
  GLSL_HASH, LIGHT, PLAIN_VERTEX, cubesOf, haloTexture, lightUniforms, lightUp, pointsOn, steadyRandom, tankGlass,
  type FoxPoints,
} from './cloneLight';
import { lookParts, type FoxLook } from './foxLook';
import { VoxelCharacter } from './voxelCharacter';

/** Where on the screen the fox stood on the title, in pixels. */
export interface FromRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const POINTS = 6500;
/** A cube of the growing body, metres wide. */
export const CUBE = 0.095;
/** How far in front of the camera the figure of light stands, metres. */
const STAND_OFF = 9.4;
const FOV = 40;
/** The middle of the fox, metres over the floor. */
const MIDDLE = 1.62;

/** When the parts of the growing happen, seconds into it. */
export const GROW = { water: 2.4, from: 0.9, cubes: 4.6, skin: 5.4, skinned: 7.1 } as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (v: number): number => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
/** How far `at` is on the way between two moments, eased. */
export const between = (from: number, to: number, at: number): number => smooth((at - from) / (to - from));

/** How open the eyes are, 0 to 1, `at` seconds into the first look: they open
 *  heavily, blink once, and shut again at its end. */
export function lids(at: number, seconds: number): number {
  const wake = between(0.15, 0.95, at) * 0.5;
  const blink = 1 - between(1, 1.12, at) + between(1.16, 1.5, at);
  const wide = between(1.16, 1.75, at) * 0.5;
  return clamp01((wake * blink + wide) * (1 - between(seconds - 0.3, seconds - 0.04, at)) * (at > 0 ? 1 : 0));
}

/** A heart's two beats, 0 to 1, `t` seconds after it began. */
export function heartbeat(t: number): number {
  if (t < 0) return 0;
  const x = t % 1.15;
  const beat = (at: number, size: number): number => size * Math.exp(-(((x - at) / 0.07) ** 2));
  return beat(0.12, 1) + beat(0.38, 0.65);
}

const SPECK_VERTEX = `
attribute vec3 aColour;
attribute vec4 aSeed;
uniform mat4 uFigure;
uniform vec3 uCentre;
uniform vec3 uAlong;
uniform float uTime, uBreak, uWide, uSize, uPx, uShow;
varying vec3 vColour;
varying float vShow;
void main() {
  vec3 home = (uFigure * vec4(position, 1.0)).xyz;
  // Its feet go first.
  float leaves = clamp(position.y / 3.3, 0.0, 1.0) * 0.62 + aSeed.x * 0.16;
  float gone = clamp((uBreak - leaves) / 0.22, 0.0, 1.0);
  float ease = gone * gone * (3.0 - 2.0 * gone);
  // They gather to the pattern of every living thing: two strands that wind round
  // each other, steps between them, and a little dust about.
  float part = fract(aSeed.x * 7.0);
  float strand = step(0.5, aSeed.z);
  float along = aSeed.y - 0.5;
  bool step1 = part > 0.68 && part < 0.88;
  if (step1) along = (floor(along * 26.0) + 0.5) / 26.0;
  float turn = part >= 0.88 ? fract(aSeed.w * 57.0) * 6.2832 + uTime * 0.3 : along * 15.0 + uTime * 0.9 + strand * 3.1416;
  float out1 = uWide * (part >= 0.88 ? 0.4 + aSeed.w * 2.6 : step1 ? aSeed.w : 1.0);
  vec3 way = normalize(uAlong);
  vec3 side = normalize(cross(way, abs(way.y) > 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, way);
  vec3 rough = (vec3(fract(aSeed.w * 13.0), fract(aSeed.w * 37.0), fract(aSeed.w * 71.0)) - 0.5) * uWide * (step1 ? 0.06 : 0.22);
  vec3 cloud = uCentre + uAlong * along + (side * cos(turn) + up * sin(turn)) * out1 + rough;
  // On the way there they are carried up and round.
  float swirl = aSeed.y * 6.2832 + uTime * 0.8;
  vec3 carried = vec3(sin(swirl + home.y) * 0.9, 0.5 + aSeed.w * 0.7, cos(swirl) * 0.8) * sin(ease * 3.1416);
  vec4 seen = modelViewMatrix * vec4(mix(home, cloud, ease) + carried, 1.0);
  gl_Position = projectionMatrix * seen;
  float twinkle = 0.65 + 0.35 * sin(uTime * (3.0 + aSeed.z * 5.0) + aSeed.y * 30.0);
  gl_PointSize = clamp(uPx * uSize * (0.5 + aSeed.w) / max(0.1, -seen.z), 1.0, 40.0);
  vec3 cool = vec3(0.2, 0.72, 1.0);
  vColour = mix(mix(aColour, cool, 0.35), step1 ? vec3(0.4, 0.75, 0.85) : mix(aColour * 1.1 + 0.05, cool, strand * 0.85 + 0.1), ease);
  vShow = uShow * mix(smoothstep(0.0, 0.05, uBreak - leaves + 0.05), twinkle * (step1 ? 0.55 : part >= 0.88 ? 0.5 : 0.8), ease)
    * mix(1.0, smoothstep(0.5, 0.36, abs(along)), ease);
}`;

const SPECK_FRAGMENT = `
varying vec3 vColour;
varying float vShow;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4((vColour * a * a * 0.75 + vec3(0.5) * pow(a, 9.0)) * vShow, 1.0);
  #include <colorspace_fragment>
}`;

const CUBE_VERTEX = `
attribute vec3 aAt;
attribute vec3 aColour;
attribute vec4 aSeed;
uniform float uGrow, uSkin;
varying vec3 vNormalAt;
varying vec3 vColour;
varying float vHot;
varying vec3 vEye;
void main() {
  float starts = clamp(aAt.y / 3.3, 0.0, 1.0) * 0.72 + aSeed.x * 0.1;
  float k = clamp((uGrow - starts) / 0.18, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - k, 3.0);
  // It comes down from the lid, round the body, to its place.
  float turn = aSeed.y * 6.2832 + (1.0 - ease) * (3.0 + aSeed.z * 3.0);
  float wide = 0.35 + aSeed.w * 0.75;
  vec3 from = vec3(cos(turn) * wide, 4.0 + aSeed.z * 0.4, sin(turn) * wide);
  vec3 way = vec3(cos(turn) * wide * (1.0 - ease), 0.0, sin(turn) * wide * (1.0 - ease));
  vec3 middle = mix(vec3(0.0, from.y, 0.0), aAt, ease) + way;
  // The skin closes over the cubes from the feet up.
  float skin = smoothstep(0.0, 0.28, uSkin - aAt.y);
  float size = (0.35 + 0.65 * ease) * step(0.001, k) * (1.0 - skin);
  float spin = (1.0 - ease) * (4.0 + aSeed.w * 6.0);
  mat3 roll = mat3(cos(spin), 0.0, -sin(spin), 0.0, 1.0, 0.0, sin(spin), 0.0, cos(spin));
  vec4 seen = modelViewMatrix * vec4(middle + roll * position * size, 1.0);
  gl_Position = projectionMatrix * seen;
  vNormalAt = normalMatrix * roll * normal;
  vEye = -seen.xyz;
  // Hot from its way there, it cools in its place, and glows again under the skin.
  float cools = clamp((uGrow - starts - 0.14) / 0.2, 0.0, 1.0);
  vHot = max(1.0 - cools * cools, smoothstep(-0.45, 0.0, uSkin - aAt.y) * 0.9);
  vColour = aColour;
}`;

const CUBE_FRAGMENT = `
varying vec3 vNormalAt;
varying vec3 vColour;
varying float vHot;
varying vec3 vEye;
void main() {
  vec3 n = normalize(vNormalAt);
  float lit = 0.12 + 0.5 * max(0.0, dot(n, normalize(vec3(0.5, 0.75, 0.45)))) + 0.16 * max(0.0, dot(n, normalize(vec3(-0.7, 0.1, 0.5))));
  float grey = dot(vColour, vec3(0.3, 0.55, 0.15));
  vec3 pale = mix(vec3(0.62, 0.72, 0.66), vColour, 0.2) * (0.7 + 0.6 * grey);
  float rim = pow(1.0 - abs(dot(n, normalize(vEye))), 2.0);
  vec3 body = pale * lit + vec3(0.015, 0.09, 0.05) + vec3(0.1, 0.55, 0.32) * rim * 0.5;
  gl_FragColor = vec4(mix(body, (vec3(0.32, 0.95, 0.8) + vColour * 0.35) * (0.55 + lit), clamp(vHot, 0.0, 1.0) * 0.9), 1.0);
  #include <colorspace_fragment>
}`;

const ON_SCREEN_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** The tank of the film, wide enough for the fox as it is: metres. */
const TANK = { r: 1.55, foot: 0.12, top: 4.1 } as const;

type Uniforms = Record<string, { value: unknown }>;

export class CloningFilm implements ArrivalFilm {
  private readonly light = new THREE.Scene();
  private readonly lightCamera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private readonly tank = new THREE.Scene();
  private readonly tankCamera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  private readonly look = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly figure: VoxelCharacter;
  private readonly body: VoxelCharacter;
  private readonly lit = lightUniforms();
  private readonly specks: Uniforms;
  private readonly cubes: Uniforms;
  private readonly water: Uniforms;
  private readonly bubbles: Uniforms;
  private readonly seen: Uniforms;
  private readonly dark: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly halo: THREE.Sprite;
  private readonly heart: THREE.Sprite;
  private readonly waterTop: THREE.Mesh;
  private readonly waterBody: THREE.Mesh;
  private readonly skinAt = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private readonly made: Array<{ dispose(): void }> = [];
  private readonly size = new THREE.Vector2();
  private picture: THREE.FramebufferTexture | null = null;
  private now: FilmFrame | null = null;
  private time = 0;

  constructor(look: FoxLook, private readonly from: FromRect | null) {
    const parts = lookParts(look);
    // ── The figure, and its points ──
    this.figure = new VoxelCharacter(this.light);
    this.figure.setState('idle', 0);
    this.figure.setLook(parts);
    this.figure.update();
    const points = pointsOn(this.figure, POINTS);
    lightUp(this.figure, this.lit);
    this.lights(this.light, 1);
    this.specks = {
      uFigure: { value: new THREE.Matrix4() }, uCentre: { value: new THREE.Vector3() }, uAlong: { value: new THREE.Vector3(0, 1, 0) },
      uTime: { value: 0 }, uBreak: { value: 0 }, uWide: { value: 1 }, uSize: { value: 0.05 }, uPx: { value: 800 }, uShow: { value: 1 },
    };
    this.light.add(this.speckled(points, this.specks));
    const haloMap = this.keep(haloTexture());
    const glowing = (colour: number): THREE.Sprite => {
      const s = new THREE.Sprite(this.keep(new THREE.SpriteMaterial({ map: haloMap, color: colour, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, opacity: 0 })));
      s.renderOrder = 20;
      return s;
    };
    // The dark of the title, which the sky comes out of.
    this.dark = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(2, 2)), this.keep(new THREE.ShaderMaterial({
      uniforms: { uDark: { value: 0 } }, vertexShader: ON_SCREEN_VERTEX, transparent: true, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform float uDark; void main() { gl_FragColor = vec4(0.001, 0.002, 0.006, uDark); }',
    })));
    this.dark.frustumCulled = false;
    this.dark.renderOrder = -10;
    this.light.add(this.dark);
    this.halo = glowing(LIGHT);
    this.light.add(this.halo);

    // ── The tank ──
    this.body = new VoxelCharacter(this.tank);
    this.body.setState('idle', 0);
    this.body.setLook(parts);
    this.body.setPallor(1);
    this.body.setCallFace(ASLEEP);
    this.body.masterGroup.position.y = TANK.foot;
    this.body.masterGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const own = mesh.material.clone(); // some are shared by every fox in the game
      own.clippingPlanes = [this.skinAt];
      mesh.material = this.keep(own);
    });
    this.lights(this.tank, 0.62);
    const deep = new THREE.PointLight(0x39ff8a, 7, 9);
    deep.position.set(0, 3.4, 1.6);
    this.tank.add(deep);
    this.cubes = { uGrow: { value: 0 }, uSkin: { value: -5 } };
    this.tank.add(this.cubed(cubesOf(points, CUBE), this.cubes));
    this.water = { uTime: { value: 0 }, uLevel: { value: 0 } };
    [this.waterBody, this.waterTop] = this.buildTank();
    this.bubbles = { uTime: { value: 0 }, uLevel: { value: 0 }, uPx: { value: 800 } };
    this.tank.add(this.bubbled());
    this.heart = glowing(0x9dffd0);
    this.heart.position.set(0, TANK.foot + 1.2, 0.55);
    this.tank.add(this.heart);

    // ── The first look ──
    this.seen = { uRoom: { value: null }, uOpen: { value: 0 }, uClear: { value: 0 }, uTime: { value: 0 }, uWide: { value: 1 } };
    const eyes = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(2, 2)), this.keep(new THREE.ShaderMaterial({ uniforms: this.seen, vertexShader: ON_SCREEN_VERTEX, fragmentShader: LOOK_FRAGMENT, depthTest: false, depthWrite: false })));
    eyes.frustumCulled = false;
    this.look.add(eyes);
  }

  private keep<T extends { dispose(): void }>(thing: T): T {
    this.made.push(thing);
    return thing;
  }

  /** The three lights of the title's fox (foxChooser.ts). */
  private lights(scene: THREE.Scene, k: number): void {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x39445a, 0.5 * k));
    for (const [colour, strength, x, y, z] of [[0xffffff, 2.5, 3.5, 6, 4.5], [0x9fb4d8, 0.45, -4, 2.5, -1], [0xffffff, 1.15, -2.5, 4, -4.5]]) {
      const sun = new THREE.DirectionalLight(colour, strength * k);
      sun.position.set(x, y, z);
      scene.add(sun);
    }
  }

  private seeds(count: number, seed: number): THREE.BufferAttribute {
    const random = steadyRandom(seed);
    return new THREE.BufferAttribute(Float32Array.from({ length: count * 4 }, () => random()), 4);
  }

  private speckled({ at, colour, count }: FoxPoints, uniforms: Uniforms): THREE.Points {
    const geometry = this.keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
    geometry.setAttribute('aColour', new THREE.BufferAttribute(colour, 3));
    geometry.setAttribute('aSeed', this.seeds(count, 11));
    const material = this.keep(new THREE.ShaderMaterial({
      uniforms, vertexShader: SPECK_VERTEX, fragmentShader: SPECK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 10;
    return points;
  }

  private cubed({ at, colour, count }: FoxPoints, uniforms: Uniforms): THREE.Mesh {
    const box = this.keep(new THREE.BoxGeometry(CUBE * 0.94, CUBE * 0.94, CUBE * 0.94));
    const geometry = this.keep(new THREE.InstancedBufferGeometry());
    geometry.index = box.index;
    geometry.setAttribute('position', box.attributes.position);
    geometry.setAttribute('normal', box.attributes.normal);
    geometry.instanceCount = count;
    const each = (values: Float32Array, n: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(values, n);
    geometry.setAttribute('aAt', each(at, 3));
    geometry.setAttribute('aColour', each(colour, 3));
    const random = steadyRandom(23);
    geometry.setAttribute('aSeed', each(Float32Array.from({ length: count * 4 }, () => random()), 4));
    const mesh = new THREE.Mesh(geometry, this.keep(new THREE.ShaderMaterial({ uniforms, vertexShader: CUBE_VERTEX, fragmentShader: CUBE_FRAGMENT })));
    mesh.position.y = TANK.foot;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildTank(): [THREE.Mesh, THREE.Mesh] {
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number, order = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(this.keep(geometry), this.keep(material));
      mesh.position.y = y;
      mesh.renderOrder = order;
      this.tank.add(mesh);
      return mesh;
    };
    const metal = (hex: number, rough = 0.5): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.45 });
    // Behind everything: the dark hall, a little light in the middle.
    const back = add(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
      fragmentShader: `varying vec2 vUv; void main() {
        float d = length((vUv - vec2(0.5, 0.52)) * vec2(1.5, 1.15));
        gl_FragColor = vec4(mix(vec3(0.012, 0.055, 0.05), vec3(0.001, 0.004, 0.007), smoothstep(0.0, 0.75, d)), 1.0);
        #include <colorspace_fragment>
      }`,
      depthTest: false, depthWrite: false,
    }), 0, -10);
    back.frustumCulled = false;
    const { r, foot, top } = TANK;
    add(new THREE.CylinderGeometry(r + 0.22, r + 0.3, 0.3, 64), metal(0x2a3444), foot - 0.2);
    add(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.06, 64), metal(0x14181e, 0.9), foot - 0.03);
    add(new THREE.CylinderGeometry(r + 0.24, r + 0.16, 0.5, 64), metal(0x2a3444), top + 0.24);
    add(new THREE.CylinderGeometry(r * 0.4, r * 0.4, 0.5, 40), metal(0x3d4a5e), top + 0.7);
    for (const [y, wide] of [[foot - 0.03, r + 0.27], [top - 0.02, r + 0.15]]) {
      const ring = add(new THREE.TorusGeometry(wide, 0.018, 8, 96), new THREE.MeshBasicMaterial({ color: 0x5dffa0 }), y);
      ring.rotation.x = Math.PI / 2;
    }
    for (const side of [-1, 1]) {
      const pipe = add(new THREE.CylinderGeometry(0.07, 0.07, top - foot, 12), metal(0xb85c08), (top + foot) / 2);
      pipe.position.set(side * 0.85, (top + foot) / 2, -(r + 0.12));
    }
    // The water: what one sees of it is its rim, its rays and its top.
    const wet = add(new THREE.CylinderGeometry(r - 0.04, r - 0.04, 1, 64, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      uniforms: this.water, vertexShader: PLAIN_VERTEX, transparent: true, depthWrite: false,
      fragmentShader: `uniform float uTime, uLevel; varying vec2 vUv; varying vec3 vNormalAt; varying vec3 vEye;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormalAt), normalize(vEye))), 1.6);
          float y = vUv.y * uLevel;
          float rays = 0.5 + 0.5 * sin(vUv.x * 50.2655 + sin(y * 5.0 + uTime * 0.9) * 1.6 + uTime * 0.5);
          rays *= 0.5 + 0.5 * sin(vUv.x * 25.1327 - uTime * 0.7);
          vec3 green = mix(vec3(0.02, 0.36, 0.17), vec3(0.18, 0.95, 0.5), rim * 0.8 + rays * 0.12 * y);
          gl_FragColor = vec4(green, 0.2 + rim * 0.42 + rays * 0.07 * y);
          #include <colorspace_fragment>
        }`,
    }), foot, 6);
    const surface = add(new THREE.CircleGeometry(r - 0.04, 64), new THREE.ShaderMaterial({
      uniforms: this.water, vertexShader: PLAIN_VERTEX, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      fragmentShader: `uniform float uTime; varying vec3 vAt;
        void main() {
          float d = length(vAt.xy) / ${(r - 0.04).toFixed(3)};
          float ripple = sin(d * 26.0 - uTime * 5.0) * 0.5 + 0.5;
          gl_FragColor = vec4(vec3(0.3, 1.0, 0.62), 0.16 + ripple * 0.12 * (1.0 - d) + smoothstep(0.93, 1.0, d) * 0.6);
          #include <colorspace_fragment>
        }`,
    }), foot, 7);
    surface.rotation.x = -Math.PI / 2;
    // The glass, over it all.
    const glass = tankGlass(r, top - foot);
    this.keep(glass.geometry);
    this.keep(glass.material);
    glass.position.y = (top + foot) / 2;
    glass.renderOrder = 8;
    this.tank.add(glass);
    return [wet, surface];
  }

  private bubbled(): THREE.Points {
    const count = 170;
    const geometry = this.keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aSeed', this.seeds(count, 5));
    const points = new THREE.Points(geometry, this.keep(new THREE.ShaderMaterial({
      uniforms: this.bubbles, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 aSeed; uniform float uTime, uLevel, uPx; varying float vShow;
        void main() {
          float high = fract(aSeed.x + uTime * (0.16 + aSeed.w * 0.22));
          float turn = aSeed.y * 6.2832;
          float wide = ${(TANK.r - 0.16).toFixed(2)} * sqrt(aSeed.z);
          vec3 at = vec3(cos(turn) * wide + sin(uTime * 2.2 + aSeed.y * 40.0) * 0.05, ${TANK.foot} + high * uLevel, sin(turn) * wide);
          vec4 seen = modelViewMatrix * vec4(at, 1.0);
          gl_Position = projectionMatrix * seen;
          gl_PointSize = uPx * (0.012 + aSeed.w * aSeed.w * 0.05) / -seen.z;
          vShow = smoothstep(0.0, 0.05, high) * smoothstep(1.0, 0.94, high) * step(0.1, uLevel);
        }`,
      fragmentShader: `varying float vShow;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float a = smoothstep(1.0, 0.86, d) * (0.12 + smoothstep(0.55, 0.95, d) * 0.6) + smoothstep(0.3, 0.0, length(p - vec2(-0.35, -0.4))) * 0.9;
          gl_FragColor = vec4(vec3(0.6, 1.0, 0.8) * a * vShow, 1.0);
          #include <colorspace_fragment>
        }`,
    })));
    points.frustumCulled = false;
    points.renderOrder = 9;
    return points;
  }

  /** What to draw over the game's next picture, `dt` seconds after the last one. */
  pose(shot: FilmFrame, dt: number): void {
    this.now = shot;
    this.time += dt;
    if (shot.shot === 'grow') this.poseGrowing(shot);
    else if (shot.shot === 'look') this.poseLook(shot);
    else this.poseLight(shot);
  }

  private poseLight({ shot, at, of }: FilmFrame): void {
    const { specks, lit, figure, halo } = this;
    const p = at / of;
    const centre = specks.uCentre.value as THREE.Vector3;
    const along = specks.uAlong.value as THREE.Vector3;
    specks.uTime.value = lit.uTime.value = this.time;
    figure.masterGroup.visible = shot === 'space' && at < BROKEN;
    specks.uShow.value = 1;
    const dark = shot === 'space' ? 0.94 * (1 - smooth((at - 1.6) / (of - 2))) : 0;
    this.dark.material.uniforms.uDark.value = dark;
    this.dark.visible = dark > 0;
    let bright = 0;
    let wide = 9;
    if (shot === 'space') {
      const broken = clamp01((at - BREAKS) / (BROKEN - BREAKS));
      specks.uBreak.value = broken * 1.05;
      lit.uCut.value = broken > 0 ? this.figureCut(broken) : -10;
      if (broken === 0) specks.uShow.value = 0;
      // They gather where the fox stood, then lead on, a good way ahead.
      const away = smooth((at - 2.6) / (of - 2.6));
      centre.set(0, 0.1 * (1 - away), -away * AHEAD);
      along.lerpVectors(UPRIGHT, UNDER_WAY, away);
      specks.uWide.value = 0.85 + away * 0.35;
      specks.uSize.value = 0.05 + away * 0.05;
      bright = 0.42 * smooth((at - 2) / 3);
      this.placeFigure(at);
    } else if (shot === 'approach') {
      specks.uBreak.value = 2;
      const e = smooth(p);
      centre.set(0, 0, -AHEAD - 62 * e * e);
      along.copy(UNDER_WAY).multiplyScalar(1 + 1.6 * Math.sin(e * Math.PI));
      specks.uWide.value = 1.2 - 0.3 * e;
      specks.uSize.value = 0.1 + 0.2 * e;
      specks.uShow.value = 1 - 0.45 * e;
      bright = 0.42 + 0.4 * e;
      wide = 9 - e;
    } else {
      // Past the viewer's shoulder, and into the module in the middle.
      specks.uBreak.value = 2;
      const e = shot === 'atlas' ? smooth(at / DIVE) : 1;
      const in1 = smooth((at - DIVE + 0.5) / 0.8);
      centre.set(3.4 * (1 - e) ** 2, 2.3 * (1 - e) ** 1.5, 5 - 55 * e);
      along.set(-2.4, -1.6, -9).multiplyScalar(0.45 + Math.sin(e * Math.PI) * 1.2);
      specks.uWide.value = 0.8 - 0.3 * e;
      specks.uSize.value = 0.05 + 0.25 * e;
      specks.uShow.value = shot === 'atlas' ? (0.75 - 0.25 * e) * (1 - in1) : 0;
      const flash = Math.sin(clamp01((at - DIVE + 0.3) / 1.1) * Math.PI);
      bright = shot === 'atlas' ? 0.6 + 0.4 * flash - in1 * 0.3 : 0.3 * (1 - p);
      wide = shot === 'atlas' ? 7 + 9 * flash : 7;
    }
    halo.position.copy(centre);
    halo.scale.setScalar(wide);
    (halo.material as THREE.SpriteMaterial).opacity = clamp01(bright * (0.9 + 0.1 * Math.sin(this.time * 2.4)));
  }

  /** The height under which the figure has gone, as its points see it leave. */
  private figureCut(broken: number): number {
    return ((broken * 1.05 - 0.08) / 0.62) * 3.3 * (this.figure.masterGroup.scale.y || 1) + this.figure.masterGroup.position.y;
  }

  /** From its place on the title to the middle of the screen. */
  private placeFigure(at: number): void {
    const g = this.figure.masterGroup;
    this.figure.update();
    const seenHigh = 2 * STAND_OFF * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const move = smooth((at - 0.6) / 1.2); // once the title has gone
    let [x, y, scale] = [0, 0, 1];
    if (this.from && this.size.y > 0) {
      const perPx = seenHigh / this.size.y;
      x = (this.from.left + this.from.width / 2 - this.size.x / 2) * perPx;
      y = (this.size.y / 2 - (this.from.top + this.from.height / 2)) * perPx;
      scale = (this.from.height * perPx) / TITLE_SEES;
    }
    const now = THREE.MathUtils.lerp(scale, 1, move);
    g.scale.setScalar(now);
    g.position.set(x * (1 - move), y * (1 - move) - MIDDLE * now, 0);
    g.rotation.y = Math.sin(this.time * 0.6) * 0.35 * (1 - move * 0.4);
    g.updateMatrixWorld(true);
    (this.specks.uFigure.value as THREE.Matrix4).copy(g.matrixWorld);
  }

  private poseGrowing({ at, runs }: FilmFrame): void {
    const { body, tankCamera: cam } = this;
    const level = Math.max(0.001, (TANK.top - TANK.foot - 0.12) * between(0.2, GROW.water, at));
    this.water.uTime.value = this.bubbles.uTime.value = this.time;
    this.water.uLevel.value = this.bubbles.uLevel.value = level;
    this.waterBody.scale.y = level;
    this.waterTop.position.y = TANK.foot + level;
    this.cubes.uGrow.value = clamp01((at - GROW.from) / (GROW.cubes - GROW.from)) * 1.02;
    const skin = at < GROW.skin ? -5 : -0.4 + 4.3 * smooth((at - GROW.skin) / (GROW.skinned - GROW.skin));
    this.cubes.uSkin.value = skin;
    this.skinAt.constant = TANK.foot + skin - 0.12;
    body.update();
    body.masterGroup.visible = at >= GROW.skin;
    body.masterGroup.rotation.y = 0;
    const alive = runs - GROW.cubes;
    const beat = heartbeat(alive) * smooth(alive / 0.8);
    (this.heart.material as THREE.SpriteMaterial).opacity = 0.05 + beat * 0.5;
    this.heart.scale.setScalar(1.5 + beat * 0.7);
    this.heart.visible = alive > 0;
    // From its feet up to all of it, then slowly to its face.
    const up = smooth(at / GROW.cubes);
    const near = smooth((at - GROW.skin + 0.4) / 2.6);
    const turn = -0.42 + 0.42 * smooth(at / 6.5) + Math.sin(runs * 0.35) * 0.035;
    const far = THREE.MathUtils.lerp(THREE.MathUtils.lerp(7.2, 9.4, up), 6.1, near);
    const eye = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.7, 2.15, up), 2.4, near);
    cam.position.set(Math.sin(turn) * far, eye + 0.15, Math.cos(turn) * far);
    cam.lookAt(0, THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.95, 1.95, up), 2.3, near), 0);
  }

  private poseLook({ at, of, runs }: FilmFrame): void {
    this.seen.uOpen.value = lids(at, of);
    this.seen.uClear.value = between(0.4, 2.2, at);
    this.seen.uTime.value = runs;
  }

  /** Over the picture that the game has just drawn. */
  draw(renderer: THREE.WebGLRenderer): void {
    const shot = this.now;
    if (!shot || shot.shot === 'vat' || shot.shot === 'black') return;
    renderer.getSize(this.size);
    const { x: width, y: height } = this.size;
    const px = height * renderer.getPixelRatio();
    const autoClear = renderer.autoClear;
    const clipping = renderer.localClippingEnabled;
    renderer.autoClear = false;
    try {
      if (shot.shot === 'look') {
        this.takePicture(renderer);
        this.seen.uWide.value = width / Math.max(1, height);
        renderer.render(this.look, this.flat);
        return;
      }
      const growing = shot.shot === 'grow';
      const cam = growing ? this.tankCamera : this.lightCamera;
      cam.aspect = width / Math.max(1, height);
      // Upright screens see as much from side to side as wide ones need.
      cam.fov = growing ? tankFov(cam.aspect) : FOV;
      if (!growing) {
        cam.position.set(0, 0, STAND_OFF);
        cam.lookAt(0, 0, 0);
      }
      cam.updateProjectionMatrix();
      const reach = px / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
      this.specks.uPx.value = this.bubbles.uPx.value = reach;
      renderer.localClippingEnabled = true;
      renderer.clearDepth();
      renderer.render(growing ? this.tank : this.light, cam);
    } finally {
      renderer.autoClear = autoClear;
      renderer.localClippingEnabled = clipping;
    }
  }

  /** The room as the game has just drawn it, for the eyes to look at. */
  private takePicture(renderer: THREE.WebGLRenderer): void {
    const { width, height } = renderer.domElement;
    if (!this.picture || this.picture.image.width !== width || this.picture.image.height !== height) {
      this.picture?.dispose();
      this.picture = new THREE.FramebufferTexture(width, height);
      this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
      this.seen.uRoom.value = this.picture;
    }
    renderer.copyFramebufferToTexture(this.picture);
  }

  dispose(): void {
    this.now = null;
    this.picture?.dispose();
    for (const thing of this.made) thing.dispose();
    for (const fox of [this.figure, this.body]) {
      fox.masterGroup.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose(); // a fox builds its own
        const material = mesh.material as THREE.MeshBasicMaterial;
        material.map?.dispose();
        material.dispose();
      });
    }
  }
}

/** The fox sleeps until the end of the film. */
const ASLEEP = { yaw: 0, pitch: -7, roll: 0, eyeL: 0, eyeR: 0, brow: 0, mouth: 0, smile: 0.1 } as const;

/** How many metres the title's picture of the fox shows from top to bottom, at
 *  the fox (foxChooser.ts). */
export const TITLE_SEES = 4.07;
/** The figure begins to break up this long into the sky's shot, seconds, and has. */
const BREAKS = 1.5;
export const BROKEN = 4.2;
/** The light is in the module this long into the station's shot, seconds. */
const DIVE = 3.6;
/** How far ahead of the camera the light travels, metres past the figure's place,
 *  and how its strands lie: as the fox stood, then along their way. */
const AHEAD = 13;
const UPRIGHT = new THREE.Vector3(0.5, 4.6, 0.3);
const UNDER_WAY = new THREE.Vector3(-3.4, 3.6, -5);

/** The tank's camera: at least as wide as the tank, on any screen. */
export const tankFov = (aspect: number): number => {
  const half = Math.tan(THREE.MathUtils.degToRad(15));
  return THREE.MathUtils.radToDeg(2 * Math.atan(half * Math.max(1, 0.86 / Math.max(0.2, aspect))));
};

const LOOK_FRAGMENT = `
uniform sampler2D uRoom;
uniform float uOpen, uClear, uTime, uWide;
varying vec2 vUv;
${GLSL_HASH}
vec3 room(vec2 at) { return texture2D(uRoom, clamp(at, 0.002, 0.998)).rgb; }
void main() {
  vec2 p = (vUv - 0.5) * vec2(uWide, 1.0);
  // Water and curved glass bend what is behind them.
  vec2 bend = vec2(sin(vUv.y * 17.0 + uTime * 1.7) + 0.6 * sin(vUv.y * 41.0 - uTime * 2.3), cos(vUv.x * 15.0 + uTime * 1.3)) * 0.0045 * (2.2 - uClear);
  vec2 at = 0.5 + (vUv - 0.5) * (1.0 + 0.1 * dot(p, p)) + bend;
  float blur = 0.022 * (1.0 - uClear) + 0.0016;
  vec3 c = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996;
    c += room(at + vec2(cos(a) / uWide, sin(a)) * blur * sqrt(float(i) / 16.0));
  }
  c /= 16.0;
  // Green water, with light playing in it from above.
  float play = sin(p.x * 9.0 + sin(vUv.y * 4.0 + uTime) * 1.4 + uTime * 0.6) * sin(p.x * 21.0 - uTime * 0.8);
  c = mix(c * vec3(0.42, 1.0, 0.68) + vec3(0.0, 0.1, 0.05), c * vec3(0.66, 0.98, 0.84) + vec3(0.0, 0.035, 0.02), uClear);
  c += vec3(0.1, 0.42, 0.24) * max(0.0, play) * 0.16 * vUv.y;
  // The edges of the glass, to the left and the right.
  float side = abs(p.x) / (uWide * 0.5);
  c += vec3(0.35, 0.95, 0.7) * smoothstep(0.03, 0.0, abs(side - 0.86)) * 0.13;
  c *= 1.0 - 0.45 * smoothstep(0.62, 1.05, side);
  // A few bubbles go up before the eyes.
  for (int i = 0; i < 9; i++) {
    float n = float(i);
    float s = lightHash(vec3(n, 1.7, 3.1));
    vec2 b = vec2((lightHash(vec3(n, 5.3, 2.9)) - 0.5) * uWide * 0.9 + sin(uTime * 2.0 + n) * 0.012, fract(s + uTime * (0.14 + s * 0.16)) * 1.2 - 0.6);
    float r = 0.008 + 0.02 * lightHash(vec3(n, 8.1, 6.7));
    float d = length(p - b) / r;
    c += vec3(0.55, 1.0, 0.8) * (smoothstep(1.0, 0.85, d) * smoothstep(0.55, 0.95, d) * 0.5 + smoothstep(0.35, 0.0, length((p - b) / r - vec2(-0.35, 0.4))) * 0.8);
  }
  c *= 1.0 - 0.55 * dot(p, p);
  // The lids.
  float open = uOpen * (1.02 - 0.42 * pow(abs(p.x) / (uWide * 0.5), 2.0)) * 0.62;
  float lid = smoothstep(open + 0.02, open - 0.09 * uOpen - 0.004, abs(vUv.y - 0.5 + 0.02 * (1.0 - uOpen)));
  gl_FragColor = vec4(mix(vec3(0.006, 0.003, 0.003), c, lid * step(0.002, uOpen)), 1.0);
}`;
