/**
 * 🖥 The flight computer's CRT on a helm console (Dorkmo 2026-12-20: "one of
 * the CRT computers with furlong-dos on to the flight deck desk").
 *
 * The computer desk's monitor (crtDeskBuild.ts), a little over half its
 * size, in black and gray where the desk's is cream (Dorkmo 2026-12-21: "can
 * we make the CRTs black/gray when they are on the flight deck"), standing at the left end of the flight desk (the pilot's left),
 * turned to the pilot, where the docking computer's small screen stood: the
 * CRT runs the docking computer now (FLIGHT), so that screen goes while it
 * is there. Its tube shows the flight computer's own amber desktop
 * (helmCrtScreen.ts) through the arcade's tube shader, a red readout on its
 * chin says whether a PIN locks it.
 *
 * Whether a helm has one is the room's (flightComputerDoc.ts helmHasCrt);
 * the console's anim (furniture.ts buildHelmSticks) shows or hides it every
 * frame. The handle is filed by the helm's item id (helmCrtHandle), for the
 * terminal (helmCrtUI.ts) to say what is up. What the screen shows is this
 * game's alone, as at the desk.
 *
 * Local frame: the console's (rot 0), its pilot standing on −z.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';
import { crtFaceGeometry, crtScreenMaterial, crtTick, type CrtLook } from './arcadeCrt';
import { CRT_SCREEN_H, CRT_SCREEN_W, LED_H, LED_W, crtClock, type CrtAppPainter } from './crtDeskScreen';
import { paintHelmCrtIdle, paintHelmCrtInUse, paintHelmLed } from './helmCrtScreen';
import { brightnessLevel, brightnessLinear, crtScreenKey, knobTurn } from './crtBrightness';

export interface HelmCrtHandle {
  /** Show the CRT (true) or the docking computer's screen it replaces. */
  setInstalled(on: boolean): void;
  /** A PIN locks the computer (the idle screen and the readout say so). */
  setLocked(locked: boolean): void;
  /** The app up for this game's player at the helm (null: nobody), and how
   *  its window is painted. */
  setApp(app: string | null, paintApp?: CrtAppPainter | null): void;
  /** A phone sits in the dock (this game's player docked theirs). */
  setDocked(docked: boolean): void;
  update(dt: number): void;
}

const handles = new Map<string, HelmCrtHandle>();

/** The CRT of the helm console `itemId`, once built. */
export function helmCrtHandle(itemId: string): HelmCrtHandle | null {
  return handles.get(itemId) ?? null;
}

/** Where the CRT stands on the console: its base's centre on the desktop. */
const AT = { x: 0.64, z: 0.0 };
/** The desk monitor's size, scaled. */
const SCALE = 0.52;

/** The desk's tube look (crtDeskBuild.ts DESK_CRT_LOOK). */
const LOOK: CrtLook = {
  inset: [0.94, 0.93],
  lines: [CRT_SCREEN_W, CRT_SCREEN_H],
  warp: 0.05,
  scan: 0.34,
  glow: 0.18,
  saturation: 1.05,
  rest: [0.012, 0.005, 0.001],
};

/** The flight deck's case: a gray front round the tube, a near-black shell,
 *  base and vents behind it, light gray knobs (the desk's is cream). */
export const HELM_CRT_CASE = {
  front: 0x4a4d53,
  shell: 0x232427,
  trim: 0x18191b,
  bevel: 0x2c2e32,
  knob: 0x8c9096,
} as const;

/** The planet wallpaper (the desks' own, /assets/crt-desk-planet.png). */
let wallpaper: HTMLImageElement | null = null;
let wallpaperReady = false;
function loadWallpaper(): void {
  if (wallpaper || typeof Image === 'undefined') return;
  wallpaper = new Image();
  wallpaper.onload = () => { wallpaperReady = true; };
  wallpaper.src = '/assets/crt-desk-planet.png';
}

function pixelCanvas(w: number, h: number): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return { cv, ctx, tex };
}

/**
 * Build the CRT onto the helm console `itemId` (hidden until installed) and
 * file its handle. `replaces`: the docking computer's own screen, shown while
 * no CRT stands there.
 */
export function buildHelmCrt(
  m: BuildCtx['m'],
  attach: BuildCtx['attach'],
  itemId: string,
  deskTop: number,
  replaces: THREE.Object3D | null,
): HelmCrtHandle {
  loadWallpaper();
  const root = new THREE.Group();
  root.position.set(AT.x, deskTop, AT.z);
  // Turned to the pilot, who stands a metre out on −z at the console's middle.
  root.rotation.y = Math.atan2(-AT.x, -1 - AT.z);
  root.scale.setScalar(SCALE);
  root.visible = false;
  attach(root);
  // The monitor, built in the desk's own sizes with its front on +z and its
  // base's centre at the origin.
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  const FRAME_W = 0.62;
  const FRAME_H = 0.52;
  const FRAME_D = 0.07;
  const FRONT = 0.2;
  const MON_Y = 0.07 + FRAME_H / 2;
  const TUBE_W = 0.46;
  const TUBE_H = (TUBE_W * CRT_SCREEN_H) / CRT_SCREEN_W;
  const TUBE_Y = MON_Y + 0.04;
  const TUBE_Z = FRONT - 0.03;
  const WIN_W = TUBE_W + 0.024;
  const WIN_H = TUBE_H + 0.024;
  // Swivel base and neck.
  part(new THREE.BoxGeometry(0.34, 0.025, 0.28), m(HELM_CRT_CASE.trim, 0.6, 0.05), 0, 0.0125, 0);
  part(new THREE.CylinderGeometry(0.08, 0.1, 0.045, 16), m(HELM_CRT_CASE.trim, 0.6, 0.05), 0, 0.047, 0);
  // The back shell, tapering in two steps to the rear, with vents on top.
  const shellZ = FRONT - FRAME_D;
  part(new THREE.BoxGeometry(0.56, 0.47, 0.2), m(HELM_CRT_CASE.shell, 0.62, 0.05), 0, MON_Y + 0.005, shellZ - 0.1);
  part(new THREE.BoxGeometry(0.42, 0.36, 0.14), m(HELM_CRT_CASE.shell, 0.62, 0.05), 0, MON_Y + 0.02, shellZ - 0.27);
  for (let i = 0; i < 6; i++) {
    part(new THREE.BoxGeometry(0.34, 0.006, 0.012), m(HELM_CRT_CASE.trim, 0.8, 0.0), 0, MON_Y + 0.2405, shellZ - 0.04 - i * 0.026);
  }
  // The front frame round the tube's window.
  const frameMat = m(HELM_CRT_CASE.front, 0.55, 0.05);
  const fz = FRONT - FRAME_D / 2;
  const strip = (x0: number, x1: number, y0: number, y1: number) =>
    part(new THREE.BoxGeometry(x1 - x0, y1 - y0, FRAME_D), frameMat, (x0 + x1) / 2, (y0 + y1) / 2, fz);
  const fb = MON_Y - FRAME_H / 2;
  const ft = MON_Y + FRAME_H / 2;
  const wb = TUBE_Y - WIN_H / 2;
  const wt = TUBE_Y + WIN_H / 2;
  strip(-FRAME_W / 2, FRAME_W / 2, wt, ft);
  strip(-FRAME_W / 2, FRAME_W / 2, fb, wb);
  strip(-FRAME_W / 2, -WIN_W / 2, wb, wt);
  strip(WIN_W / 2, FRAME_W / 2, wb, wt);
  const bevel = m(HELM_CRT_CASE.bevel, 0.6, 0.05);
  for (const sx of [-1, 1]) {
    part(new THREE.BoxGeometry(0.012, WIN_H, 0.03), bevel, sx * (WIN_W / 2 - 0.006), TUBE_Y, FRONT - 0.03);
    part(new THREE.BoxGeometry(WIN_W, 0.012, 0.03), bevel, 0, TUBE_Y + sx * (WIN_H / 2 - 0.006), FRONT - 0.03);
  }
  part(new THREE.PlaneGeometry(WIN_W, WIN_H), m(0x070302, 0.95, 0), 0, TUBE_Y, TUBE_Z - 0.004);

  // The tube and its picture.
  const screen = pixelCanvas(CRT_SCREEN_W, CRT_SCREEN_H);
  const tube = new THREE.Mesh(crtFaceGeometry(TUBE_W, TUBE_H, 0.025), crtScreenMaterial(screen.tex, LOOK));
  tube.position.set(0, TUBE_Y, TUBE_Z);
  tube.onBeforeRender = () => crtTick(performance.now() / 1000);
  root.add(tube);

  // The chin: three knobs, the red readout and the power lamp. The first
  // two knobs turn the brightness (crtBrightness.ts, from the terminal's
  // chin); their pointers show where it stands.
  const chinY = (fb + wb) / 2;
  const pointers: THREE.Object3D[] = [];
  for (let i = 0; i < 3; i++) {
    const knob = part(new THREE.CylinderGeometry(0.019, 0.021, 0.022, 14), m(HELM_CRT_CASE.knob, 0.5, 0.2), -0.23 + i * 0.065, chinY, FRONT + 0.011);
    knob.rotation.x = Math.PI / 2;
    // A mark from the knob's middle to its rim, turned about the middle.
    const pivot = new THREE.Group();
    pivot.position.set(-0.23 + i * 0.065, chinY, FRONT + 0.023);
    root.add(pivot);
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.014, 0.004), m(HELM_CRT_CASE.shell, 0.6, 0.1));
    pointer.position.y = 0.01;
    pivot.add(pointer);
    if (i < 2) pointers.push(pivot);
  }
  const led = pixelCanvas(LED_W, LED_H);
  const ledW = 0.2;
  part(new THREE.BoxGeometry(ledW + 0.014, (ledW * LED_H) / LED_W + 0.014, 0.008), m(0x241c18, 0.5, 0.3), 0.13, chinY, FRONT + 0.002);
  const ledMat = new THREE.MeshBasicMaterial({ map: led.tex, transparent: true, opacity: 0, toneMapped: false });
  ledMat.userData.baseOpacity = 1;
  part(new THREE.PlaneGeometry(ledW, (ledW * LED_H) / LED_W), ledMat, 0.13, chinY, FRONT + 0.0065);
  const lamp = m(0xffb347, 0.4, 0, 0xff8a20, 1.2);
  part(new THREE.BoxGeometry(0.014, 0.014, 0.006), lamp, 0.27, chinY, FRONT + 0.003);

  let installed = false;
  let locked = false;
  let app: string | null = null;
  let paintApp: CrtAppPainter | null = null;
  let docked = false;
  let clock = crtClock(new Date());
  let blink = false;
  let blinkT = 0;
  let painted = '';
  const paint = () => {
    if (!installed) return;
    const key = `${app}|${docked}|${locked}|${clock}|${blink}|${wallpaperReady}`;
    if (key === painted) return;
    painted = key;
    if (app === null) paintHelmCrtIdle(screen.ctx, { clock, blink, locked }, wallpaperReady ? wallpaper : null);
    else paintHelmCrtInUse(screen.ctx, { app, docked, clock, blink, paintApp });
    screen.tex.needsUpdate = true;
    paintHelmLed(led.ctx, locked, clock);
    led.tex.needsUpdate = true;
  };

  // 🔆 This browser's brightness for the helm's tube, set on a change.
  let shownLevel = -1;
  const showBrightness = () => {
    const level = brightnessLevel(crtScreenKey(itemId, 'helm'));
    if (level === shownLevel) return;
    shownLevel = level;
    (tube.material as THREE.MeshBasicMaterial).color.setScalar(brightnessLinear(level));
    const turn = (-knobTurn(level) * Math.PI) / 180;
    for (const p of pointers) p.rotation.z = turn;
  };
  showBrightness();

  const handle: HelmCrtHandle = {
    setInstalled(on) {
      if (on === installed) return;
      installed = on;
      root.visible = on;
      if (replaces) replaces.visible = !on;
      painted = '';
      paint();
    },
    setLocked(l) {
      if (l === locked) return;
      locked = l;
      paint();
    },
    setApp(a, painter) {
      app = a;
      paintApp = painter ?? null;
      painted = '';
      paint();
    },
    setDocked(d) {
      docked = d;
      paint();
    },
    update(dt) {
      if (!installed) return;
      blinkT += dt;
      if (blinkT >= 0.5) {
        blinkT %= 0.5;
        blink = !blink;
        clock = crtClock(new Date());
      }
      paint();
      showBrightness();
    },
  };
  handles.set(itemId, handle);
  // 🧹 The helm taken away or the room left: World's removeFurnitureVisuals
  // runs every `dispose*` hook in the group, so the handle and its pictures
  // go with it.
  root.userData.disposeHelmCrt = () => {
    if (handles.get(itemId) === handle) handles.delete(itemId);
    screen.tex.dispose();
    led.tex.dispose();
  };
  return handle;
}
