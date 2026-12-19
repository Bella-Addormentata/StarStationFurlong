/**
 * 🖥 The retro computer desk's 3D piece (Dorkmo 2026-12-19): "a desk with a
 * computer … a retro CRT look with an orangeish theme … a phone dock".
 *
 * A slate desk on a drawer pedestal, and on it, after the reference pictures:
 * a cream CRT monitor whose curved amber tube shows the desk's little pixel
 * desktop (crtDeskScreen.ts, through the arcade's tube shader, arcadeCrt.ts),
 * three knobs and a red dot-matrix readout on its chin; a cream keyboard; a
 * phone dock with a slot the SpacePhone stands in while docked; a trackball;
 * a switch panel with red-capped toggles; headphones left on the desk.
 *
 * A 2 × 1 floor piece (a real obstacle). The player works it standing at the
 * front like the arcade cabinet; the full-screen terminal is crtDeskUI.ts.
 * The handle (`userData.crtDesk`, filed by furnitureHandles.ts) is how World
 * drives the screen each frame and how the focused desk shows a phone in its
 * dock. What the screen shows and whether a phone sits in the dock are this
 * game's alone: nobody else's desk changes.
 *
 * Local frame (rot 0): the desk's front, where the player stands, faces +z.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';
import { readDeskPlaces } from './deskGearDoc';
import { DESK_ITEMS, ITEM_RADIUS, webcamFacing, type DeskItem, type DeskPick, type DeskPlaces } from './deskItems';
import { crtFaceGeometry, crtScreenMaterial, crtTick, type CrtLook } from './arcadeCrt';
import {
  CRT_SCREEN_H,
  CRT_SCREEN_W,
  LED_H,
  LED_W,
  crtClock,
  paintCrtLed,
  paintCrtScreen,
  type CrtAppPainter,
  type CrtRailApp,
} from './crtDeskScreen';

// ── The apps the rail lists (their behaviour is crtDeskUI.ts's) ──────────────

/**
 * The desk's full-screen apps, in rail order. PHONE LINK is the dock's app.
 * VIDEO CHAT `needs` the webcam standing on the desk (it waits in the drawer);
 * GAMES has SNAKE; CHAT ROOMS is the chat. MARKET, named by Dorkmo for
 * later, has its place on the rail and a window that says it is not
 * installed yet, so a new app is one entry here and one mount in crtDeskUI.ts.
 */
export const CRT_DESK_APPS: readonly (CrtRailApp & { label: string; installed: boolean; blurb: string; needs?: 'webcam' })[] = [
  { id: 'phone', icon: 'phone', title: 'PHONE LINK', label: 'PHONE', installed: true, blurb: 'Your SpacePhone on the big screen.' },
  { id: 'maps', icon: 'maps', title: 'MAPS', label: 'MAPS', installed: true, blurb: 'The solar system and the known galaxy.' },
  { id: 'rooms', icon: 'chat', title: 'CHAT ROOMS', label: 'ROOMS', installed: true, blurb: 'This room, the lobby, your own rooms and your friends.' },
  { id: 'video', icon: 'video', title: 'VIDEO CHAT', label: 'VIDEO', installed: true, needs: 'webcam', blurb: 'Face to face with other clones, through the webcam on the desk.' },
  { id: 'games', icon: 'games', title: 'GAMES', label: 'GAMES', installed: true, blurb: 'Games to play at the desk.' },
  { id: 'market', icon: 'market', title: 'MARKET', label: 'MARKET', installed: false, blurb: 'Watch prices and trade.' },
];

// ── Size ─────────────────────────────────────────────────────────────────────

const DESK_W = 1.8;
const DESK_D = 0.84;
/** The desktop's upper face. */
export const CRT_DESK_TOP_Y = 0.74;
const TOP_T = 0.045;

/** The monitor: its centre across, the front face of its frame, the frame. */
const MON_X = 0.05;
const FRAME_W = 0.62;
const FRAME_H = 0.52;
const FRAME_D = 0.07;
const FRAME_FRONT_Z = 0.06;
const MON_Y = CRT_DESK_TOP_Y + 0.07 + FRAME_H / 2;
/** The tube, sitting a little high in the frame above the chin. */
const TUBE_W = 0.46;
const TUBE_H = (TUBE_W * CRT_SCREEN_H) / CRT_SCREEN_W;
const TUBE_Y = MON_Y + 0.04;
const TUBE_Z = FRAME_FRONT_Z - 0.03;
const WIN_W = TUBE_W + 0.024;
const WIN_H = TUBE_H + 0.024;

/** The dock, left of the keyboard. */
const DOCK_X = -0.44;
const DOCK_Z = 0.12;

/** The drawer pedestal on the left, and its top drawer (the one that opens). */
const PED_W = 0.44;
const PED_X = -DESK_W / 2 + PED_W / 2 + 0.02;
const DRAWER_Y = 0.57;
const DRAWER_Z = DESK_D / 2 - 0.054;
/** How far the top drawer slides out, open. */
const DRAWER_OUT = 0.34;
/** Where each item lies in the drawer (drawer-local: its front panel's centre). */
const DRAWER_SLOT: Record<DeskItem, { x: number; y: number; z: number; ry: number; rx: number }> = {
  webcam: { x: -0.085, y: -0.012, z: -0.08, ry: 0, rx: -Math.PI / 2 },
  headphones: { x: 0.075, y: -0.064, z: -0.2, ry: Math.PI / 2, rx: 0 },
};

/** The DRAWER view (desk-local): over the desk, the drawer open below. */
export const CRT_DESK_DRAWER_EYE = { x: -0.4, y: 1.76, z: 1.28 };
export const CRT_DESK_DRAWER_LOOK = { x: -0.32, y: 0.52, z: 0.12 };

/** The focus camera: over the shoulder of someone sitting there, the
 *  screen, the keyboard and the dock in view while it eases in and out. */
export const CRT_DESK_EYE = { x: MON_X - 0.08, y: 1.34, z: 1.0 };
export const CRT_DESK_ANCHOR = { x: MON_X - 0.06, y: 0.97, z: 0 };

/** The tube's look: the cabinets' shader on the desk's 256 × 192 picture,
 *  more glow and an amber resting colour. */
const DESK_CRT_LOOK: CrtLook = {
  inset: [0.94, 0.93],
  lines: [CRT_SCREEN_W, CRT_SCREEN_H],
  warp: 0.05,
  scan: 0.34,
  glow: 0.18,
  saturation: 1.05,
  rest: [0.012, 0.005, 0.001],
};

// ── Colours ──────────────────────────────────────────────────────────────────

const CREAM = 0xd3ccb6;
const CREAM_DARK = 0xb4ac94;
const SLATE = 0x56626d;
const SLATE_DARK = 0x353e47;
const GUNMETAL = 0x3a4046;
const RED_CAP = 0xa8301e;

// ── The handle ───────────────────────────────────────────────────────────────

/** Where the item in the player's hand is shown: over a spot on the desktop
 *  (`ok`: it may go down there), over the open drawer, or nowhere new. */
export type DeskHand = { at: 'desk'; x: number; z: number; ok: boolean } | { at: 'drawer' } | null;

/** World drives it every frame; the focused desk's UI tells it what is up. */
export interface CrtDeskHandle {
  update(dt: number): void;
  /** A phone sits in the dock (this game's player docked theirs). */
  setDocked(docked: boolean): void;
  /** The app up, and how it paints the tube's window, if it does. */
  setApp(app: string | null, paintApp?: CrtAppPainter | null): void;
  /** Where the desk's items are (the room doc's, deskGearDoc.ts). */
  setPlaces(places: DeskPlaces): void;
  /** Slide the top drawer open or shut (this game's own view). */
  setDrawerOpen(open: boolean): void;
  /** The item in this player's hand (null: none), shown where setHand says. */
  setHeld(item: DeskItem | null): void;
  setHand(at: DeskHand): void;
  /** What a ray from the DRAWER view points at, or null when it misses. */
  pick(ray: THREE.Raycaster): DeskPick | null;
  /** The webcam's red lamp: lit while this player's camera is on. */
  setCameraLive(on: boolean): void;
  /** A desk-local point in the world (for the DRAWER view's camera). */
  toWorld(p: { x: number; y: number; z: number }): THREE.Vector3;
}

/** The planet wallpaper (Dorkmo's pixel Earth, ambered), shared by every desk. */
let wallpaper: HTMLImageElement | null = null;
let wallpaperReady = false;
function loadWallpaper(): void {
  if (wallpaper || typeof Image === 'undefined') return;
  wallpaper = new Image();
  wallpaper.onload = () => { wallpaperReady = true; };
  wallpaper.src = '/assets/crt-desk-planet.png';
}

function pixelTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [cv, ctx];
}

/** An unlit picture material that fades in with the room. */
function pictureMaterial(tex: THREE.Texture): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, toneMapped: false });
  mat.userData.baseOpacity = 1;
  return mat;
}

/** The keyboard's keys, painted once: cream caps in rows, darker modifiers. */
function keyboardTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas2d(208, 64);
  ctx.fillStyle = '#8f8670';
  ctx.fillRect(0, 0, 208, 64);
  const cap = (x: number, y: number, w: number, tone: string) => {
    ctx.fillStyle = '#6f6754';
    ctx.fillRect(x, y + 1, w, 9);
    ctx.fillStyle = tone;
    ctx.fillRect(x, y, w - 1, 8);
  };
  const LIGHT = '#e6dcc0';
  const DARK = '#b5aa8c';
  // Function row, then four rows of letters; numeric pad on the right.
  for (let i = 0; i < 12; i++) cap(4 + i * 12 + Math.floor(i / 4) * 3, 2, 11, DARK);
  const rows: Array<Array<[number, string]>> = [
    [[11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [18, DARK]],
    [[16, DARK], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [13, DARK]],
    [[19, DARK], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [21, DARK]],
    [[24, DARK], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [11, LIGHT], [27, DARK]],
    [[16, DARK], [14, DARK], [78, LIGHT], [14, DARK], [16, DARK]],
  ];
  rows.forEach((row, r) => {
    let x = 4;
    for (const [w, tone] of row) { cap(x, 14 + r * 10, w, tone); x += w + 1; }
  });
  for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) cap(170 + c * 9, 14 + r * 10, 8, r === 0 ? DARK : LIGHT);
  // A red key or two, as on the reference board.
  ctx.fillStyle = '#b0402a';
  ctx.fillRect(4, 2, 10, 8);
  return pixelTexture(cv);
}

/** The docked phone's screen: a few amber lines, the phone's own app list. */
function phoneScreenTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas2d(28, 48);
  ctx.fillStyle = '#1a0c02';
  ctx.fillRect(0, 0, 28, 48);
  ctx.fillStyle = '#f29a2e';
  ctx.fillRect(2, 2, 24, 4);
  const lines = [18, 12, 20, 9, 16, 22, 11, 17];
  lines.forEach((w, i) => {
    ctx.fillStyle = i % 3 === 0 ? '#f29a2e' : '#9a5214';
    ctx.fillRect(3, 10 + i * 4, w, 2);
  });
  return pixelTexture(cv);
}

/** Build the desk into `ctx` and return its handle (also on the tube's userData). */
export function buildCrtDesk(ctx: BuildCtx): CrtDeskHandle {
  const { m, place, addLight, attach } = ctx;
  loadWallpaper();

  // ── The desk ──
  const deskTop = place(new THREE.BoxGeometry(DESK_W, TOP_T, DESK_D), m(SLATE, 0.6, 0.15), 0, CRT_DESK_TOP_Y - TOP_T / 2, 0);
  deskTop.userData.deskPart = 'top';
  const root = deskTop.parent!;
  // A darker edge band round the top.
  place(new THREE.BoxGeometry(DESK_W + 0.01, 0.018, 0.012), m(SLATE_DARK, 0.5, 0.3), 0, CRT_DESK_TOP_Y - TOP_T / 2, DESK_D / 2);
  const legH = CRT_DESK_TOP_Y - TOP_T;
  // Left: a drawer pedestal. The top drawer opens (the DRAWER view).
  const pedW = PED_W;
  const pedX = PED_X;
  place(new THREE.BoxGeometry(pedW, legH, DESK_D - 0.08), m(SLATE_DARK, 0.65, 0.2), pedX, legH / 2, -0.02);
  for (let i = 0; i < 2; i++) {
    const y = 0.13 + i * 0.22;
    place(new THREE.BoxGeometry(pedW - 0.05, 0.19, 0.012), m(CREAM_DARK, 0.55, 0.1), pedX, y, DESK_D / 2 - 0.054);
    place(new THREE.BoxGeometry(0.12, 0.018, 0.02), m(GUNMETAL, 0.4, 0.6), pedX, y + 0.05, DESK_D / 2 - 0.04);
  }
  const drawer = new THREE.Group();
  drawer.position.set(pedX, DRAWER_Y, DRAWER_Z);
  attach(drawer);
  const drawerParts: THREE.Mesh[] = [];
  const drawerPart = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.userData.deskPart = 'drawer';
    drawer.add(mesh);
    drawerParts.push(mesh);
    return mesh;
  };
  drawerPart(new THREE.BoxGeometry(pedW - 0.05, 0.19, 0.012), m(CREAM_DARK, 0.55, 0.1), 0, 0, 0);
  drawerPart(new THREE.BoxGeometry(0.12, 0.018, 0.02), m(GUNMETAL, 0.4, 0.6), 0, 0.05, 0.014);
  // The tray behind it: a felt-lined box.
  const trayW = pedW - 0.08;
  const trayD = 0.44;
  drawerPart(new THREE.BoxGeometry(trayW, 0.01, trayD), m(0x2a1d14, 0.95, 0), 0, -0.07, -trayD / 2 - 0.006);
  for (const sx of [-1, 1]) drawerPart(new THREE.BoxGeometry(0.012, 0.12, trayD), m(CREAM_DARK, 0.6, 0.05), sx * (trayW / 2 - 0.006), -0.015, -trayD / 2 - 0.006);
  drawerPart(new THREE.BoxGeometry(trayW, 0.12, 0.012), m(CREAM_DARK, 0.6, 0.05), 0, -0.015, -trayD - 0.006);
  // Right: a panel leg, and a modesty panel along the back.
  place(new THREE.BoxGeometry(0.05, legH, DESK_D - 0.08), m(SLATE_DARK, 0.65, 0.2), DESK_W / 2 - 0.045, legH / 2, -0.02);
  place(new THREE.BoxGeometry(DESK_W - pedW - 0.1, legH * 0.55, 0.03), m(SLATE_DARK, 0.65, 0.2), pedW / 2 + 0.02, legH - (legH * 0.55) / 2, -DESK_D / 2 + 0.06);

  // ── The monitor ──
  const top = CRT_DESK_TOP_Y;
  // Swivel base and neck.
  place(new THREE.BoxGeometry(0.34, 0.025, 0.28), m(CREAM_DARK, 0.6, 0.05), MON_X, top + 0.0125, -0.14);
  place(new THREE.CylinderGeometry(0.08, 0.1, 0.045, 16), m(CREAM_DARK, 0.6, 0.05), MON_X, top + 0.047, -0.14);
  // The back shell, tapering in two steps toward the rear.
  const shellZ = FRAME_FRONT_Z - FRAME_D;
  place(new THREE.BoxGeometry(0.56, 0.47, 0.2), m(CREAM, 0.62, 0.05), MON_X, MON_Y + 0.005, shellZ - 0.1);
  place(new THREE.BoxGeometry(0.42, 0.36, 0.14), m(CREAM, 0.62, 0.05), MON_X, MON_Y + 0.02, shellZ - 0.27);
  // Vents along the top.
  for (let i = 0; i < 6; i++) {
    place(new THREE.BoxGeometry(0.34, 0.006, 0.012), m(CREAM_DARK, 0.8, 0.0), MON_X, MON_Y + 0.2405, shellZ - 0.04 - i * 0.026);
  }
  // The front frame: strips round the tube's window.
  const frameMat = m(CREAM, 0.55, 0.05);
  const fz = FRAME_FRONT_Z - FRAME_D / 2;
  const strip = (x0: number, x1: number, y0: number, y1: number) =>
    place(new THREE.BoxGeometry(x1 - x0, y1 - y0, FRAME_D), frameMat, MON_X + (x0 + x1) / 2, (y0 + y1) / 2, fz);
  const fl = -FRAME_W / 2;
  const fr = FRAME_W / 2;
  const fb = MON_Y - FRAME_H / 2;
  const ft = MON_Y + FRAME_H / 2;
  const wl = -WIN_W / 2;
  const wr = WIN_W / 2;
  const wb = TUBE_Y - WIN_H / 2;
  const wt = TUBE_Y + WIN_H / 2;
  strip(fl, fr, wt, ft);
  strip(fl, fr, fb, wb);
  strip(fl, wl, wb, wt);
  strip(wr, fr, wb, wt);
  // A sunken bevel just inside the window, and the dark cavity behind the glass.
  const bevel = m(CREAM_DARK, 0.6, 0.05);
  for (const sx of [-1, 1]) {
    place(new THREE.BoxGeometry(0.012, WIN_H, 0.03), bevel, MON_X + sx * (WIN_W / 2 - 0.006), TUBE_Y, FRAME_FRONT_Z - 0.03);
    place(new THREE.BoxGeometry(WIN_W, 0.012, 0.03), bevel, MON_X, TUBE_Y + sx * (WIN_H / 2 - 0.006), FRAME_FRONT_Z - 0.03);
  }
  place(new THREE.PlaneGeometry(WIN_W, WIN_H), m(0x070302, 0.95, 0), MON_X, TUBE_Y, TUBE_Z - 0.004);

  // The tube and its picture.
  const [screenCv, screenCtx] = canvas2d(CRT_SCREEN_W, CRT_SCREEN_H);
  const screenTex = pixelTexture(screenCv);
  const tube = new THREE.Mesh(crtFaceGeometry(TUBE_W, TUBE_H, 0.025), crtScreenMaterial(screenTex, DESK_CRT_LOOK));
  tube.position.set(MON_X, TUBE_Y, TUBE_Z);
  tube.onBeforeRender = () => crtTick(performance.now() / 1000);
  attach(tube);
  // Its warm glow on the desk and whoever stands at it.
  addLight(new THREE.PointLight(0xff9a3a, 0, 1.6), MON_X, TUBE_Y - 0.1, 0.55, 0.22);

  // The chin: three knobs left, the red readout and a power lamp right.
  const chinY = (fb + wb) / 2;
  for (let i = 0; i < 3; i++) {
    const knob = place(new THREE.CylinderGeometry(0.019, 0.021, 0.022, 14), m(0xc9c0a6, 0.5, 0.2), MON_X - 0.23 + i * 0.065, chinY, FRAME_FRONT_Z + 0.011);
    knob.rotation.x = Math.PI / 2;
    place(new THREE.BoxGeometry(0.004, 0.026, 0.004), m(0x5a5446, 0.6, 0.1), MON_X - 0.23 + i * 0.065, chinY, FRAME_FRONT_Z + 0.023);
  }
  const [ledCv, ledCtx] = canvas2d(LED_W, LED_H);
  const ledTex = pixelTexture(ledCv);
  const ledW = 0.2;
  place(new THREE.BoxGeometry(ledW + 0.014, (ledW * LED_H) / LED_W + 0.014, 0.008), m(0x241c18, 0.5, 0.3), MON_X + 0.13, chinY, FRAME_FRONT_Z + 0.002);
  place(new THREE.PlaneGeometry(ledW, (ledW * LED_H) / LED_W), pictureMaterial(ledTex), MON_X + 0.13, chinY, FRAME_FRONT_Z + 0.0065);
  place(new THREE.BoxGeometry(0.014, 0.014, 0.006), m(0xffb347, 0.4, 0, 0xff8a20, 1.2), MON_X + 0.27, chinY, FRAME_FRONT_Z + 0.003);

  // ── The keyboard ──
  const kb = new THREE.Group();
  kb.position.set(MON_X - 0.04, top, 0.255);
  kb.rotation.x = 0.06;
  attach(kb);
  const kbBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.032, 0.19), m(CREAM, 0.6, 0.05));
  kbBase.position.set(0, 0.016, 0);
  kb.add(kbBase);
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.166), pictureMaterial(keyboardTexture()));
  keys.rotation.x = -Math.PI / 2;
  keys.position.set(0, 0.0325, 0.004);
  kb.add(keys);
  // Its coiled cable's straight run back to the monitor.
  place(new THREE.BoxGeometry(0.012, 0.01, 0.2), m(0x2b2b2b, 0.8, 0), MON_X - 0.04, top + 0.005, 0.07);

  // ── The phone dock ──
  place(new THREE.BoxGeometry(0.16, 0.05, 0.12), m(CREAM, 0.6, 0.05), DOCK_X, top + 0.025, DOCK_Z);
  place(new THREE.BoxGeometry(0.1, 0.004, 0.034), m(0x0b0b0c, 0.9, 0), DOCK_X, top + 0.0505, DOCK_Z - 0.01);
  const dockLamp = place(new THREE.BoxGeometry(0.01, 0.008, 0.004), m(0x5a1208, 0.5, 0, 0xff2a10, 0.25), DOCK_X + 0.055, top + 0.03, DOCK_Z + 0.061);
  const lampMat = dockLamp.material as THREE.MeshStandardMaterial;
  // The phone itself, standing in the slot: hidden until one is docked.
  const phone = new THREE.Group();
  phone.position.set(DOCK_X, top + 0.05, DOCK_Z - 0.01);
  phone.rotation.x = -0.18;
  phone.visible = false;
  attach(phone);
  const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.16, 0.02), m(0x24272c, 0.55, 0.3));
  phoneBody.position.y = 0.075;
  phone.add(phoneBody);
  const phoneFace = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.116), pictureMaterial(phoneScreenTexture()));
  phoneFace.position.set(0, 0.08, 0.0105);
  phone.add(phoneFace);

  // ── The trackball ──
  place(new THREE.BoxGeometry(0.15, 0.035, 0.13), m(CREAM, 0.6, 0.05), 0.46, top + 0.0175, 0.25);
  place(new THREE.SphereGeometry(0.036, 16, 12), m(0x4a3434, 0.3, 0.15), 0.46, top + 0.045, 0.245);
  for (const sx of [-1, 1]) place(new THREE.BoxGeometry(0.04, 0.008, 0.03), m(CREAM_DARK, 0.6, 0.05), 0.46 + sx * 0.04, top + 0.037, 0.3);

  // ── The switch panel: two red-capped toggles and a dial ──
  const panel = new THREE.Group();
  panel.position.set(0.68, top, -0.02);
  panel.rotation.x = 0.35;
  attach(panel);
  const panelBox = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.22), m(GUNMETAL, 0.55, 0.4));
  panelBox.position.y = 0.04;
  panel.add(panelBox);
  for (const sx of [-0.05, 0.0]) {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 6), m(0xb8bcbf, 0.3, 0.8));
    stem.position.set(sx, 0.08, -0.04);
    panel.add(stem);
    const capMesh = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.034, 0.02), m(RED_CAP, 0.5, 0.1));
    capMesh.position.set(sx, 0.1, -0.035);
    panel.add(capMesh);
  }
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.03, 18), m(0x2a2a2c, 0.45, 0.3));
  dial.position.set(0.055, 0.08, 0.04);
  panel.add(dial);

  // ── The desk's items: headphones and the webcam (deskItems.ts) ──
  const items = {} as Record<DeskItem, THREE.Group>;

  // Headphones: a band and two cups, lying flat.
  const hp = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.009, 6, 18, Math.PI), m(0x3a3d40, 0.5, 0.3));
  band.rotation.x = -Math.PI / 2;
  band.position.y = 0.012;
  hp.add(band);
  for (const sx of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 16), m(0x8f8a78, 0.5, 0.2));
    cup.position.set(sx * 0.085, 0.016, 0.01);
    hp.add(cup);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 16), m(0x2a2a2a, 0.8, 0));
    pad.position.set(sx * 0.085, 0.036, 0.01);
    hp.add(pad);
  }
  // Clicking between the cups still picks them up: an unseen disc over them.
  const hpHit = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  hpHit.position.y = 0.025;
  hp.add(hpHit);
  items.headphones = hp;

  // The webcam, after Dorkmo's picture: a cream box camera with a black lens
  // and a red lamp, on a post with a round foot, facing whoever sits there.
  const cam = new THREE.Group();
  const camFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.014, 18), m(CREAM_DARK, 0.6, 0.05));
  camFoot.position.y = 0.007;
  cam.add(camFoot);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), m(0xb8bcbf, 0.35, 0.7));
  post.position.y = 0.084;
  cam.add(post);
  const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), m(0x9a9ea2, 0.35, 0.7));
  knuckle.position.y = 0.158;
  cam.add(knuckle);
  const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.1), m(CREAM, 0.55, 0.05));
  camBody.position.set(0, 0.205, 0);
  cam.add(camBody);
  for (let i = 0; i < 3; i++) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, 0.05), m(CREAM_DARK, 0.8, 0));
    vent.position.set(-0.056, 0.19 + i * 0.014, -0.01);
    cam.add(vent);
  }
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.02, 20), m(0x26282b, 0.45, 0.3));
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(-0.008, 0.203, 0.06);
  cam.add(bezel);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.006, 20), m(0x0b1016, 0.12, 0.6, 0x1a2a3a, 0.35));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(-0.008, 0.203, 0.071);
  cam.add(lens);
  const tally = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.004), m(0x5a1208, 0.5, 0, 0xff2a10, 0.2));
  tally.position.set(0.038, 0.232, 0.051);
  cam.add(tally);
  const tallyMat = tally.material as THREE.MeshStandardMaterial;
  // A short run of cable off the back of its foot.
  const lead = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.006, 0.12), m(0x2b2b2b, 0.8, 0));
  lead.position.set(0, 0.003, -0.11);
  cam.add(lead);
  items.webcam = cam;

  for (const kind of DESK_ITEMS) {
    items[kind].traverse((o) => { o.userData.deskItem = kind; });
  }

  // Where the item in hand may go down: a ring on the desktop under it.
  // (One material, recoloured: it rides the furniture fade-in like the rest.
  // World shows every furniture mesh each frame, so the ring is hidden by
  // its group.)
  const ringMat = ctx.flat(0xf29a2e);
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  const ring = new THREE.Group();
  ring.add(ringMesh);
  ring.visible = false;
  attach(ring);

  // ── Driving it ──
  let docked = false;
  let app: string | null = null;
  let paintApp: CrtAppPainter | null = null;
  let clock = '';
  let blink = true;
  let blinkT = 0;
  let painted = '';
  const paint = () => {
    const key = `${app}|${docked}|${clock}|${blink}|${wallpaperReady}`;
    if (key === painted) return;
    painted = key;
    paintCrtScreen(screenCtx, { apps: CRT_DESK_APPS, app, docked, clock, blink, paintApp }, wallpaperReady ? wallpaper : null);
    screenTex.needsUpdate = true;
    paintCrtLed(ledCtx, docked, clock);
    ledTex.needsUpdate = true;
  };
  clock = crtClock(new Date());
  paint();

  // The items: on the desktop, in the drawer, or in this player's hand.
  let places: DeskPlaces = readDeskPlaces(ctx.itemId);
  let held: DeskItem | null = null;
  let drawerOpen = false;
  let drawerOut = 0;

  const putOnDesk = (kind: DeskItem, x: number, z: number, lift = 0) => {
    const g = items[kind];
    if (g.parent !== root) root.add(g);
    g.position.set(x, top + lift, z);
    g.rotation.set(0, kind === 'webcam' ? webcamFacing(x, z) : 0.5, 0);
  };
  const putInDrawer = (kind: DeskItem, lift = 0) => {
    const g = items[kind];
    const slot = DRAWER_SLOT[kind];
    if (g.parent !== drawer) drawer.add(g);
    g.position.set(slot.x, slot.y + lift, slot.z);
    g.rotation.set(slot.rx, slot.ry, 0);
  };
  const layOut = () => {
    for (const kind of DESK_ITEMS) {
      if (kind === held) continue;
      const p = places[kind];
      if (p.at === 'desk') putOnDesk(kind, p.x, p.z);
      else putInDrawer(kind);
      // Shut in the drawer, an item needs no drawing.
      items[kind].visible = p.at === 'desk' || drawerOut > 0.01;
    }
  };
  layOut();
  const pickables = (): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [deskTop, ...drawerParts];
    for (const kind of DESK_ITEMS) if (kind !== held && items[kind].visible) out.push(items[kind]);
    return out;
  };

  const handle: CrtDeskHandle = {
    update(dt) {
      // The drawer slides at about a metre a second.
      const want = drawerOpen ? DRAWER_OUT : 0;
      if (drawerOut !== want) {
        const step = dt * 1.1;
        drawerOut = drawerOut < want ? Math.min(want, drawerOut + step) : Math.max(want, drawerOut - step);
        drawer.position.z = DRAWER_Z + drawerOut;
        layOut();
      }
      blinkT += dt;
      if (blinkT >= 0.5) {
        blinkT %= 0.5;
        blink = !blink;
        clock = crtClock(new Date());
      }
      paint();
    },
    setDocked(d) {
      docked = d;
      phone.visible = d;
      lampMat.emissive.setHex(d ? 0x30ff40 : 0xff2a10);
      lampMat.emissiveIntensity = d ? 1.4 : 0.25;
      paint();
    },
    setApp(a, painter) {
      app = a;
      paintApp = painter ?? null;
      // A painting app's picture moves: paint it again even if nothing else changed.
      if (paintApp) painted = '';
      paint();
    },
    setPlaces(p) {
      places = p;
      layOut();
    },
    setDrawerOpen(open) {
      drawerOpen = open;
    },
    setHeld(item) {
      held = item;
      ring.visible = false;
      layOut();
      if (item) items[item].visible = true;
    },
    setHand(at) {
      if (!held) return;
      const g = items[held];
      g.visible = true;
      if (at?.at === 'desk') {
        putOnDesk(held, at.x, at.z, 0.06);
        const r = ITEM_RADIUS[held];
        ring.visible = true;
        ringMat.color.setHex(at.ok ? 0xf29a2e : 0xff3a1c);
        ring.scale.setScalar(r);
        ring.position.set(at.x, top + 0.003, at.z);
      } else if (at?.at === 'drawer') {
        putInDrawer(held, 0.06);
        ring.visible = false;
      }
    },
    pick(ray) {
      const hits = ray.intersectObjects(pickables(), true);
      for (const h of hits) {
        const item = h.object.userData.deskItem as DeskItem | undefined;
        if (item && item !== held) return { what: 'item', item };
        const part = h.object.userData.deskPart as string | undefined;
        if (part === 'drawer') return drawerOut > DRAWER_OUT / 2 ? { what: 'drawer' } : { what: 'other' };
        if (part === 'top') {
          const local = root.worldToLocal(h.point.clone());
          return { what: 'desk', x: local.x, z: local.z };
        }
      }
      return hits.length > 0 ? { what: 'other' } : null;
    },
    setCameraLive(on) {
      tallyMat.emissiveIntensity = on ? 2.2 : 0.2;
      tallyMat.color.setHex(on ? 0xff3a1c : 0x5a1208);
    },
    toWorld(p) {
      root.updateWorldMatrix(true, false);
      return root.localToWorld(new THREE.Vector3(p.x, p.y, p.z));
    },
  };
  tube.userData.crtDesk = handle;
  return handle;
}
