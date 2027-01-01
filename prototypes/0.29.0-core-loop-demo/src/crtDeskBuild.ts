/**
 * 🖥 The retro computer desk's 3D piece (Dorkmo 2026-12-19): "a desk with a
 * computer … a retro CRT look with an orangeish theme … a phone dock".
 *
 * A slate desk on a drawer pedestal, and on it, after the reference pictures:
 * a cream CRT monitor whose curved amber tube shows the desk's little pixel
 * desktop (crtDeskScreen.ts, through the arcade's tube shader, arcadeCrt.ts),
 * three knobs and a red dot-matrix readout on its chin; a cream keyboard; a
 * phone dock with a slot the SpacePhone stands in while docked; a trackball;
 * a switch panel with red-capped toggles; headphones left on the desk; a
 * webcam, 🖨 a printer and a smaller second monitor in the top drawer (the
 * monitor and the printer drawn
 * smaller still while it is in there), which the room's owner can padlock.
 * The monitors, keyboard, trackball, webcam and headphones each move as one
 * group, wherever the room doc says they are (deskItems.ts, deskGearDoc.ts);
 * the dock and the switch panel stay put.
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
import { readDeskPlaces, readDrawerLocked, readPrinting, readProgramInstalled, type Printing } from './deskGearDoc';
import { buildDeskPrinter, printAt } from './deskPrinterBuild';
import {
  DESK_ITEMS, ITEM_SHAPE, MONITOR2_SCALE, SMALL_MONITORS, SMALL_MONITOR_HEIGHT, itemYaw, stackedOn, standsAt,
  type DeskItem, type DeskPick, type DeskPlaces, type SmallMonitor,
} from './deskItems';
import { displayMode, paintScreen2 } from './crtScreen2';
import { brightnessLevel, brightnessLinear, crtScreenKey, knobTurn } from './crtBrightness';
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
 * VIDEO CHAT calls with or without the webcam (with it standing on the desk,
 * the fox copies your face; `needs` is kept for an app that can't run
 * without a desk item); BUILD lists the modules being built; GAMES has SNAKE;
 * CHAT ROOMS is the chat; MARKET has what players sell and look for. A new app
 * is one entry here and one mount in crtDeskUI.ts; one with `installed: false`
 * has its place on the rail and a window that says so.
 *
 * Which of them a desk's rail lists is the room owner's choice, desk by desk
 * (SETTINGS ▸ PROGRAMS; deskPrograms and deskRail below).
 */
export const CRT_DESK_APPS: readonly (CrtRailApp & { label: string; installed: boolean; blurb: string; needs?: 'webcam' })[] = [
  { id: 'phone', icon: 'phone', title: 'PHONE LINK', label: 'PHONE', installed: true, blurb: 'Your SpacePhone on the big screen.' },
  { id: 'maps', icon: 'maps', title: 'MAPS', label: 'MAPS', installed: true, blurb: 'The solar system and the known galaxy.' },
  { id: 'rooms', icon: 'chat', title: 'CHAT ROOMS', label: 'ROOMS', installed: true, blurb: 'This room, the lobby, your own rooms and your friends.' },
  { id: 'video', icon: 'video', title: 'VIDEO CHAT', label: 'VIDEO', installed: true, blurb: 'Call other clones as your fox. With the webcam on the desk, your fox copies your face.' },
  { id: 'build', icon: 'build', title: 'BUILD', label: 'BUILD', installed: true, blurb: 'The modules being built on this station.' },
  { id: 'games', icon: 'games', title: 'GAMES', label: 'GAMES', installed: true, blurb: 'Games to play at the desk.' },
  { id: 'knit', icon: 'knit', title: 'KNIT-CAD', label: 'KNIT', installed: true, blurb: 'Draw the pattern that a knitting machine makes.' },
  { id: 'sew', icon: 'sew', title: 'SEW-CAD', label: 'SEW', installed: true, blurb: 'Draw a garment, and lay its pieces on the fabric.' },
  { id: 'type', icon: 'type', title: 'TYPE', label: 'TYPE', installed: true, blurb: 'Write a book on what you are good at, and print it.' },
  { id: 'market', icon: 'market', title: 'MARKET', label: 'MARKET', installed: true, blurb: 'What players sell and look for, and where it is.' },
];

/** SETTINGS, opened by the gear on the terminal's bar rather than from the
 *  rail (Dorkmo 2026-12-20: "can we make a \"settings\" button with a gear,
 *  then we can show some icons for other options, starting with the lock
 *  menu"; crtSettingsApp.ts). */
export const CRT_DESK_SETTINGS = {
  id: 'settings',
  icon: 'settings',
  title: 'SETTINGS',
  label: 'SETTINGS',
  installed: true,
  blurb: 'This desk computer’s options.',
  rail: false,
} as const satisfies CrtRailApp & { label: string; installed: boolean; blurb: string };

/** The programs on this desk's computer (their ids, in rail order). */
export function deskPrograms(itemId: string): string[] {
  return CRT_DESK_APPS.filter((a) => readProgramInstalled(itemId, a.id)).map((a) => a.id);
}

/** What the rail lists: the computer's programs; the one that is up (`up`),
 *  removed meanwhile or not, until its player leaves it; and PHONE LINK as
 *  long as a phone is in the dock. */
export function deskRail(programs: readonly string[], up: string | null, docked: boolean): typeof CRT_DESK_APPS {
  return CRT_DESK_APPS.filter((a) => programs.includes(a.id) || a.id === up || (docked && a.id === 'phone'));
}

/** What a computer with these programs starts with, and where Esc goes back
 *  to: the first on its rail, or SETTINGS when there is none. */
export function deskHome(programs: readonly string[]): string {
  return programs[0] ?? CRT_DESK_SETTINGS.id;
}

// ── Size ─────────────────────────────────────────────────────────────────────

const DESK_W = 1.8;
const DESK_D = 0.84;
/** The desktop's upper face. */
export const CRT_DESK_TOP_Y = 0.74;
const TOP_T = 0.045;

/** The monitor: its centre across, the front face of its frame, the frame. */
const MON_X = 0.05;
/** Where the monitor first stood, front to back (deskItems.ts DEFAULT_PLACES). */
const MON_Z = -0.14;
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
/** How far the tube's glass bulges out at its centre. */
const GLASS_BULGE = 0.025;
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
type Slot = { x: number; y: number; z: number; ry: number; rx: number };
const DRAWER_SLOT: Partial<Record<DeskItem, Slot>> = {
  // The webcam and the small monitors at the front, where the open drawer
  // shows them; the headphones and the trackball further in.
  webcam: { x: -0.095, y: -0.012, z: -0.03, ry: 0, rx: -Math.PI / 2 },
  // The small monitors two by two, each on its back, its screen up (scaled
  // by DRAWER_SCALE).
  monitor2: { x: 0.11, y: -0.012, z: -0.01, ry: 0, rx: -Math.PI / 2 },
  monitor3: { x: 0.005, y: -0.012, z: -0.01, ry: 0, rx: -Math.PI / 2 },
  monitor4: { x: 0.11, y: -0.012, z: -0.1, ry: 0, rx: -Math.PI / 2 },
  monitor5: { x: 0.005, y: -0.012, z: -0.1, ry: 0, rx: -Math.PI / 2 },
  headphones: { x: 0.06, y: -0.064, z: -0.315, ry: Math.PI / 2, rx: 0 },
  trackball: { x: -0.095, y: -0.065, z: -0.37, ry: 0, rx: 0 },
  // (Behind the small monitors, which are low: the webcam would hide it.)
  printer: { x: 0.058, y: -0.064, z: -0.225, ry: 0, rx: 0 },
};
const NO_SLOT: Slot = { x: 0, y: -0.065, z: -0.2, ry: 0, rx: 0 };
/** Drawn smaller in the drawer than it is (Dorkmo 2026-12-20: "just make it
 *  look smaller than it really is while in the drawer"): its whole scale there. */
const DRAWER_SCALE: Partial<Record<DeskItem, number>> = { monitor2: 0.14, monitor3: 0.14, monitor4: 0.14, monitor5: 0.14, printer: 0.42 };

/** 🖨 Two players' clocks are no further apart than this, ms, as far as the printer goes. */
const CLOCKS_APART_MS = 120_000;

/** The DESK view (desk-local): over the whole desk and the open drawer, with
 *  room above for small monitors stacked two high. */
export const CRT_DESK_DRAWER_EYE = { x: -0.05, y: 2.02, z: 1.62 };
export const CRT_DESK_DRAWER_LOOK = { x: -0.05, y: 0.62, z: 0.02 };

/** The focus camera: where someone sitting there has their eyes, square to
 *  the big monitor's glass (the terminal is drawn on it in the room,
 *  crtGlass.ts), the small monitors either side and the keyboard in view. */
export const CRT_DESK_EYE = { x: MON_X, y: 1.29, z: 1.1 };
export const CRT_DESK_ANCHOR = { x: MON_X, y: 1.08, z: 0 };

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
export type DeskHand =
  | { at: 'desk'; x: number; z: number; ok: boolean }
  /** Over a small monitor it may (`ok`) be stacked on. */
  | { at: 'on'; on: SmallMonitor; ok: boolean }
  | { at: 'drawer' }
  | null;

/** World drives it every frame; the focused desk's UI tells it what is up. */
/** 🔆 A brightness knob on a monitor's chin: whose, and which way it turns
 *  the picture (the first knob down, the second up; crtBrightness.ts). */
export interface DeskKnob {
  screen: 'monitor' | SmallMonitor;
  dir: -1 | 1;
}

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
  /** The room's owner locked the drawer: a padlock hangs on it. */
  setDrawerLocked(locked: boolean): void;
  /** The programs on this computer (deskPrograms): the rail, and the idle screen's list. */
  setPrograms(programs: readonly string[]): void;
  /** The item in this player's hand (null: none), shown where setHand says. */
  setHeld(item: DeskItem | null): void;
  setHand(at: DeskHand): void;
  /** What a ray from the DRAWER view points at, or null when it misses. */
  pick(ray: THREE.Raycaster): DeskPick | null;
  /** 🔆 The brightness knob a ray meets first, if what it meets first is one
   *  (on a monitor out on the desk). */
  knobAt(ray: THREE.Raycaster): DeskKnob | null;
  /** The webcam's red lamp: lit while this player's camera is on. */
  setCameraLive(on: boolean): void;
  /** 🖨 What its printer is at, as the room doc has it. */
  setPrinting(printing: Printing | null): void;
  /** 📠 …and whether a fax lies in it that nobody has taken yet. */
  setFaxed(waits: boolean): void;
  /** A desk-local point in the world (for the DESK view's camera). */
  toWorld(p: { x: number; y: number; z: number }): THREE.Vector3;
  /** 🪟 The big monitor's lit picture in the world: its top left, top right,
   *  bottom right and bottom left corners, on a plane half way into the
   *  tube's bulge (the terminal is drawn there in the room, crtGlass.ts). */
  glassQuad(): [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** The second monitor's picture (the terminal shows a copy beside the big screen). */
  readonly screen2: HTMLCanvasElement;
  /** Every small monitor's picture, by monitor. */
  readonly screens: Readonly<Record<SmallMonitor, HTMLCanvasElement>>;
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

/** 📱 The desk's phone dock, as a piece of its own: a cream box with a slot
 *  in its top and a lamp on its front, and a phone standing in the slot
 *  while one is docked (the lamp green then, dim red without). */
export interface PhoneDockModel {
  /** The dock: its foot's centre at the origin, its front (the lamp) to +z. */
  group: THREE.Group;
  /** The phone standing in it (hidden while none is docked). */
  phone: THREE.Group;
  /** A phone in it and the lamp green, or empty and the lamp dim red. */
  setDocked(docked: boolean): void;
}

/** Build the desk's phone dock (the computer desk's own, and the helm's, Dorkmo
 *  2026-12-21: "update the phone dock at the helm so that it matches the one
 *  at the desk"). `screen` is what the standing phone shows: the desk's
 *  amber app list unless given. */
export function buildPhoneDockModel(m: BuildCtx['m'], screen?: THREE.Texture): PhoneDockModel {
  const group = new THREE.Group();
  group.name = 'phoneDock';
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(0.16, 0.05, 0.12), m(CREAM, 0.6, 0.05), 0, 0.025, 0);
  add(new THREE.BoxGeometry(0.1, 0.004, 0.034), m(0x0b0b0c, 0.9, 0), 0, 0.0505, -0.01);
  const lamp = add(new THREE.BoxGeometry(0.01, 0.008, 0.004), m(0x5a1208, 0.5, 0, 0xff2a10, 0.25), 0.055, 0.03, 0.061);
  const lampMat = lamp.material as THREE.MeshStandardMaterial;
  // The phone itself, standing in the slot: hidden until one is docked.
  const phone = new THREE.Group();
  phone.name = 'phoneDockPhone';
  phone.position.set(0, 0.05, -0.01);
  phone.rotation.x = -0.18;
  phone.visible = false;
  group.add(phone);
  add(new THREE.BoxGeometry(0.084, 0.16, 0.02), m(0x24272c, 0.55, 0.3), 0, 0.075, 0, phone);
  add(new THREE.PlaneGeometry(0.068, 0.116), pictureMaterial(screen ?? phoneScreenTexture()), 0, 0.08, 0.0105, phone);
  return {
    group,
    phone,
    setDocked(docked) {
      phone.visible = docked;
      lampMat.emissive.setHex(docked ? 0x30ff40 : 0xff2a10);
      lampMat.emissiveIntensity = docked ? 1.4 : 0.25;
    },
  };
}

/** 📠 In the printer on this desk a fax waits, or none any more. */
export function showFaxed(piece: THREE.Object3D, waits: boolean): void {
  piece.traverse((part) => (part.userData.crtDesk as CrtDeskHandle | undefined)?.setFaxed(waits));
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
  // The hasp below the handle, and the brass padlock the owner hangs on it.
  drawerPart(new THREE.BoxGeometry(0.03, 0.04, 0.006), m(GUNMETAL, 0.4, 0.6), 0, -0.01, 0.009);
  const padlock = new THREE.Group();
  padlock.position.set(0, -0.012, 0.016);
  const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.042, 0.014), m(0xd8b040, 0.3, 0.7));
  lockBody.position.y = -0.036;
  padlock.add(lockBody);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0035, 6, 14, Math.PI), m(0xc8ccd0, 0.3, 0.8));
  shackle.position.y = -0.015;
  padlock.add(shackle);
  const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.014, 0.002), m(0x1a1a1a, 0.8, 0));
  keyhole.position.set(0, -0.039, 0.0075);
  padlock.add(keyhole);
  padlock.visible = false;
  drawer.add(padlock);
  // The tray behind it: a felt-lined box.
  const trayW = pedW - 0.08;
  const trayD = 0.44;
  drawerPart(new THREE.BoxGeometry(trayW, 0.01, trayD), m(0x2a1d14, 0.95, 0), 0, -0.07, -trayD / 2 - 0.006);
  for (const sx of [-1, 1]) drawerPart(new THREE.BoxGeometry(0.012, 0.12, trayD), m(CREAM_DARK, 0.6, 0.05), sx * (trayW / 2 - 0.006), -0.015, -trayD / 2 - 0.006);
  drawerPart(new THREE.BoxGeometry(trayW, 0.12, 0.012), m(CREAM_DARK, 0.6, 0.05), 0, -0.015, -trayD - 0.006);
  // Right: a panel leg, and a modesty panel along the back.
  place(new THREE.BoxGeometry(0.05, legH, DESK_D - 0.08), m(SLATE_DARK, 0.65, 0.2), DESK_W / 2 - 0.045, legH / 2, -0.02);
  place(new THREE.BoxGeometry(DESK_W - pedW - 0.1, legH * 0.55, 0.03), m(SLATE_DARK, 0.65, 0.2), pedW / 2 + 0.02, legH - (legH * 0.55) / 2, -DESK_D / 2 + 0.06);

  // ── The monitors: the computer's own, and a smaller second one ──
  // Each is one group that moves as a whole (deskItems.ts): its origin on the
  // desktop under the monitor's centre, its front +z. The parts are placed
  // by their offset from where the desk first stood its monitor, (MON_X, MON_Z).
  const top = CRT_DESK_TOP_Y;
  interface MonitorSet {
    group: THREE.Group;
    tube: THREE.Mesh;
    /** The brightness knobs' pointers, turned to show it (crtBrightness.ts). */
    pointers: THREE.Object3D[];
    screenCtx: CanvasRenderingContext2D;
    screenTex: THREE.CanvasTexture;
    led: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null;
  }
  const buildMonitor = (withLed: boolean, screenId: 'monitor' | SmallMonitor): MonitorSet => {
    const group = new THREE.Group();
    const mp = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x - MON_X, y - top, z - MON_Z);
      group.add(mesh);
      return mesh;
    };
    // Swivel base and neck.
    mp(new THREE.BoxGeometry(0.34, 0.025, 0.28), m(CREAM_DARK, 0.6, 0.05), MON_X, top + 0.0125, MON_Z);
    mp(new THREE.CylinderGeometry(0.08, 0.1, 0.045, 16), m(CREAM_DARK, 0.6, 0.05), MON_X, top + 0.047, MON_Z);
    // The back shell, tapering in two steps toward the rear.
    const shellZ = FRAME_FRONT_Z - FRAME_D;
    mp(new THREE.BoxGeometry(0.56, 0.47, 0.2), m(CREAM, 0.62, 0.05), MON_X, MON_Y + 0.005, shellZ - 0.1);
    mp(new THREE.BoxGeometry(0.42, 0.36, 0.14), m(CREAM, 0.62, 0.05), MON_X, MON_Y + 0.02, shellZ - 0.27);
    // Vents along the top.
    for (let i = 0; i < 6; i++) {
      mp(new THREE.BoxGeometry(0.34, 0.006, 0.012), m(CREAM_DARK, 0.8, 0.0), MON_X, MON_Y + 0.2405, shellZ - 0.04 - i * 0.026);
    }
    // The front frame: strips round the tube's window.
    const frameMat = m(CREAM, 0.55, 0.05);
    const fz = FRAME_FRONT_Z - FRAME_D / 2;
    const strip = (x0: number, x1: number, y0: number, y1: number) =>
      mp(new THREE.BoxGeometry(x1 - x0, y1 - y0, FRAME_D), frameMat, MON_X + (x0 + x1) / 2, (y0 + y1) / 2, fz);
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
      mp(new THREE.BoxGeometry(0.012, WIN_H, 0.03), bevel, MON_X + sx * (WIN_W / 2 - 0.006), TUBE_Y, FRAME_FRONT_Z - 0.03);
      mp(new THREE.BoxGeometry(WIN_W, 0.012, 0.03), bevel, MON_X, TUBE_Y + sx * (WIN_H / 2 - 0.006), FRAME_FRONT_Z - 0.03);
    }
    mp(new THREE.PlaneGeometry(WIN_W, WIN_H), m(0x070302, 0.95, 0), MON_X, TUBE_Y, TUBE_Z - 0.004);

    // The tube and its picture.
    const [screenCv, screenCtx] = canvas2d(CRT_SCREEN_W, CRT_SCREEN_H);
    const screenTex = pixelTexture(screenCv);
    const tube = new THREE.Mesh(crtFaceGeometry(TUBE_W, TUBE_H, GLASS_BULGE), crtScreenMaterial(screenTex, DESK_CRT_LOOK));
    tube.position.set(0, TUBE_Y - top, TUBE_Z - MON_Z);
    tube.onBeforeRender = () => crtTick(performance.now() / 1000);
    group.add(tube);

    // The chin: knobs left; the red readout (the first monitor) or a grille,
    // and a power lamp, right. The first knob turns the picture down, the
    // second up (crtBrightness.ts); their pointers show where it stands.
    const chinY = (fb + wb) / 2;
    const pointers: THREE.Object3D[] = [];
    for (let i = 0; i < (withLed ? 3 : 2); i++) {
      const knob = mp(new THREE.CylinderGeometry(0.019, 0.021, 0.022, 14), m(0xc9c0a6, 0.5, 0.2), MON_X - 0.23 + i * 0.065, chinY, FRAME_FRONT_Z + 0.011);
      knob.rotation.x = Math.PI / 2;
      // The pointer: a mark from the knob's middle out to its rim, turned
      // about the middle, so either end of the scale reads at a glance.
      const pivot = new THREE.Group();
      pivot.position.set(MON_X - 0.23 + i * 0.065 - MON_X, chinY - top, FRAME_FRONT_Z + 0.023 - MON_Z);
      group.add(pivot);
      const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.014, 0.004), m(0x5a5446, 0.6, 0.1));
      pointer.position.y = 0.01;
      pivot.add(pointer);
      if (i < 2) {
        const knobFor: DeskKnob = { screen: screenId, dir: i === 0 ? -1 : 1 };
        knob.userData.crtKnob = knobFor;
        pointer.userData.crtKnob = knobFor;
        pointers.push(pivot);
      }
    }
    let led: MonitorSet['led'] = null;
    const ledW = 0.2;
    if (withLed) {
      const [ledCv, ledCtx] = canvas2d(LED_W, LED_H);
      const ledTex = pixelTexture(ledCv);
      mp(new THREE.BoxGeometry(ledW + 0.014, (ledW * LED_H) / LED_W + 0.014, 0.008), m(0x241c18, 0.5, 0.3), MON_X + 0.13, chinY, FRAME_FRONT_Z + 0.002);
      mp(new THREE.PlaneGeometry(ledW, (ledW * LED_H) / LED_W), pictureMaterial(ledTex), MON_X + 0.13, chinY, FRAME_FRONT_Z + 0.0065);
      led = { ctx: ledCtx, tex: ledTex };
    } else {
      for (let i = 0; i < 4; i++) {
        mp(new THREE.BoxGeometry(ledW * 0.8, 0.006, 0.004), m(CREAM_DARK, 0.8, 0), MON_X + 0.13, chinY - 0.018 + i * 0.012, FRAME_FRONT_Z + 0.002);
      }
    }
    mp(new THREE.BoxGeometry(0.014, 0.014, 0.006), m(0xffb347, 0.4, 0, 0xff8a20, 1.2), MON_X + 0.27, chinY, FRAME_FRONT_Z + 0.003);
    return { group, tube, pointers, screenCtx, screenTex, led };
  };

  const mon = buildMonitor(true, 'monitor');
  attach(mon.group);
  const { screenCtx, screenTex } = mon;
  const { ctx: ledCtx, tex: ledTex } = mon.led!;
  // Its warm glow on the desk and whoever stands at it, wherever it stands.
  const glow = new THREE.PointLight(0xff9a3a, 0, 1.6);
  addLight(glow, 0, TUBE_Y - 0.1 - top, 0.55 - MON_Z, 0.22);
  mon.group.add(glow);

  // The small monitors: the same set, smaller, each a display of the
  // player's choosing (crtScreen2.ts). They wait in the drawer until put on
  // the desk, or on top of one another.
  const smalls = Object.fromEntries(SMALL_MONITORS.map((k) => {
    const set = buildMonitor(false, k);
    set.group.scale.setScalar(MONITOR2_SCALE);
    attach(set.group);
    return [k, set];
  })) as Record<SmallMonitor, MonitorSet>;

  // ── The keyboard (its coiled cable runs off the back) ──
  const kbItem = new THREE.Group();
  attach(kbItem);
  const kb = new THREE.Group();
  kb.rotation.x = 0.06;
  kbItem.add(kb);
  const kbBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.032, 0.19), m(CREAM, 0.6, 0.05));
  kbBase.position.set(0, 0.016, 0);
  kb.add(kbBase);
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.166), pictureMaterial(keyboardTexture()));
  keys.rotation.x = -Math.PI / 2;
  keys.position.set(0, 0.0325, 0.004);
  kb.add(keys);
  const kbCable = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.06), m(0x2b2b2b, 0.8, 0));
  kbCable.position.set(0, 0.005, -0.125);
  kbItem.add(kbCable);

  // ── The phone dock ──
  const dockModel = buildPhoneDockModel(m);
  dockModel.group.position.set(DOCK_X, top, DOCK_Z);
  attach(dockModel.group);

  // ── The trackball ──
  const tb = new THREE.Group();
  attach(tb);
  const tbBase = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.13), m(CREAM, 0.6, 0.05));
  tbBase.position.set(0, 0.0175, 0);
  tb.add(tbBase);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), m(0x4a3434, 0.3, 0.15));
  ball.position.set(0, 0.045, -0.005);
  tb.add(ball);
  for (const sx of [-1, 1]) {
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.008, 0.03), m(CREAM_DARK, 0.6, 0.05));
    btn.position.set(sx * 0.04, 0.037, 0.05);
    tb.add(btn);
  }

  // ── The switch panel: two red-capped toggles and a dial ──
  const panel = new THREE.Group();
  // At the front right, by the trackball (deskItems.ts FIXED_ZONES), as in
  // Dorkmo's picture of the stacked flight displays: the back corners are
  // for stacks of small monitors.
  panel.position.set(0.7, top, 0.29);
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

  // ── The small things: headphones and the webcam ──
  const items: Record<DeskItem, THREE.Group> = { monitor: mon.group, keyboard: kbItem, trackball: tb } as Record<DeskItem, THREE.Group>;
  for (const k of SMALL_MONITORS) items[k] = smalls[k].group;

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

  // 🖨 The printer.
  const printer = buildDeskPrinter(m, CREAM, CREAM_DARK);
  items.printer = printer.group;

  for (const kind of DESK_ITEMS) {
    items[kind].traverse((o) => { o.userData.deskItem = kind; });
  }

  // Each item's size on the desk; some are drawn smaller in the drawer.
  const deskScale = Object.fromEntries(DESK_ITEMS.map((k) => [k, items[k].scale.x])) as Record<DeskItem, number>;

  // Where the item in hand may go down: an outline on the desktop under it,
  // a ring for the round things and a box for the rest, amber where it fits.
  // (One material, recoloured: it rides the furniture fade-in like the rest.
  // World shows every furniture mesh each frame, so each outline is hidden
  // by its group.)
  const ringMat = ctx.flat(0xf29a2e);
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  const ring = new THREE.Group();
  ring.add(ringMesh);
  ring.visible = false;
  attach(ring);
  const frame = new THREE.Group();
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.002, 1), ringMat);
    frame.add(bar);
    bars.push(bar);
  }
  frame.visible = false;
  attach(frame);
  /** Lay the box outline round a hw × hd footprint, 1.2 cm wide. */
  const shapeFrame = (hw: number, hd: number) => {
    const t = 0.012;
    const set = (bar: THREE.Mesh, x: number, z: number, w: number, d: number) => {
      bar.position.set(x, 0, z);
      bar.scale.set(w, 1, d);
    };
    set(bars[0]!, 0, -hd + t / 2, hw * 2, t);
    set(bars[1]!, 0, hd - t / 2, hw * 2, t);
    set(bars[2]!, -hw + t / 2, 0, t, hd * 2);
    set(bars[3]!, hw - t / 2, 0, t, hd * 2);
  };

  // ── Driving it ──
  let docked = false;
  let app: string | null = null;
  let paintApp: CrtAppPainter | null = null;
  let clock = '';
  let blink = true;
  let blinkT = 0;
  let programs: readonly string[] = deskPrograms(ctx.itemId);
  let painted = '';
  const paint = () => {
    const key = `${app}|${docked}|${clock}|${blink}|${wallpaperReady}|${programs.join()}`;
    if (key === painted) return;
    painted = key;
    const apps: readonly CrtRailApp[] = [...deskRail(programs, app, docked), CRT_DESK_SETTINGS];
    paintCrtScreen(screenCtx, { apps, app, docked, clock, blink, paintApp }, wallpaperReady ? wallpaper : null);
    screenTex.needsUpdate = true;
    paintCrtLed(ledCtx, docked, clock);
    ledTex.needsUpdate = true;
  };
  clock = crtClock(new Date());
  paint();

  // Each small monitor's picture: what this player picked for it, a few
  // times a second (ten while they sit at the desk); dark while it is in
  // the drawer.
  const smallT = Object.fromEntries(SMALL_MONITORS.map((k) => [k, { t: 0, dark: false }])) as Record<SmallMonitor, { t: number; dark: boolean }>;
  const paintSecond = (dt: number) => {
    const now = new Date();
    for (const k of SMALL_MONITORS) {
      const set = smalls[k];
      const at = smallT[k];
      if (!standsAt(places, k) && held !== k) {
        if (!at.dark) {
          paintScreen2(set.screenCtx, 'off', now, k);
          set.screenTex.needsUpdate = true;
          at.dark = true;
        }
        continue;
      }
      at.t += dt;
      if (!at.dark && at.t < (app ? 0.1 : 0.25)) continue;
      at.t = 0;
      at.dark = false;
      paintScreen2(set.screenCtx, displayMode(k), now, k);
      set.screenTex.needsUpdate = true;
    }
  };

  // The items: on the desktop, in the drawer, or in this player's hand.
  let places: DeskPlaces = readDeskPlaces(ctx.itemId);
  let held: DeskItem | null = null;
  let drawerOpen = false;
  let drawerOut = 0;
  /** 🖨 What the printer is at, how far, and when the last of that began by the room's record (null: nobody has looked yet). */
  let prints: { ms: number; all: number; sheets: number } | null = null;
  let printed: number | undefined | null = null;

  const putOnDesk = (kind: DeskItem, x: number, z: number, lift = 0) => {
    const g = items[kind];
    if (g.parent !== root) root.add(g);
    g.position.set(x, top + lift, z);
    g.rotation.set(0, itemYaw(kind, x, z), 0);
    g.scale.setScalar(deskScale[kind]);
  };
  const putInDrawer = (kind: DeskItem, lift = 0) => {
    const g = items[kind];
    const slot = DRAWER_SLOT[kind] ?? NO_SLOT;
    if (g.parent !== drawer) drawer.add(g);
    g.position.set(slot.x, slot.y + lift, slot.z);
    g.rotation.set(slot.rx, slot.ry, 0);
    g.scale.setScalar(DRAWER_SCALE[kind] ?? deskScale[kind]);
  };
  const layOut = () => {
    for (const kind of DESK_ITEMS) {
      if (kind === held) continue;
      const p = places[kind];
      // On the desk, or on top of the monitor it stands on (its yaw too).
      const st = standsAt(places, kind);
      if (st) putOnDesk(kind, st.x, st.z, SMALL_MONITOR_HEIGHT * st.level);
      else putInDrawer(kind);
      // Shut in the drawer, an item needs no drawing.
      items[kind].visible = p.at !== 'drawer' || drawerOut > 0.01;
    }
  };
  layOut();
  padlock.visible = readDrawerLocked(ctx.itemId);
  const pickables = (): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [deskTop, ...drawerParts];
    for (const kind of DESK_ITEMS) if (kind !== held && items[kind].visible) out.push(items[kind]);
    return out;
  };

  // 🔆 Each monitor's brightness (this browser's own, crtBrightness.ts): the
  // tube's picture dimmed or lifted through its material's colour, the knobs'
  // pointers turned to match. Checked every frame, set only on a change.
  const sets: Array<['monitor' | SmallMonitor, MonitorSet]> = [['monitor', mon], ...SMALL_MONITORS.map((k) => [k, smalls[k]] as ['monitor' | SmallMonitor, MonitorSet])];
  const shownLevel = new Map<string, number>();
  const showBrightness = () => {
    for (const [id, set] of sets) {
      const level = brightnessLevel(crtScreenKey(ctx.itemId, id));
      if (shownLevel.get(id) === level) continue;
      shownLevel.set(id, level);
      (set.tube.material as THREE.MeshBasicMaterial).color.setScalar(brightnessLinear(level));
      const turn = (-knobTurn(level) * Math.PI) / 180;
      for (const p of set.pointers) p.rotation.z = turn;
    }
  };
  showBrightness();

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
      paintSecond(dt);
      showBrightness();
      if (prints) {
        prints.ms += dt * 1000;
        const at = printAt(prints.ms, prints.all, prints.sheets);
        printer.show(at);
        if (!at) prints = null;
      }
    },
    setFaxed: (waits) => printer.holds(waits),
    setPrinting(printing) {
      if (printing?.t === printed) return;
      // (One that was at it before this player came is as far as the clocks say. For who sees it begin it begins now: two
      // clocks can be further apart than all of it takes.)
      const ago = printing ? Date.now() - printing.t : 0;
      const gone = printed === null ? Math.max(0, ago) : 0;
      printed = printing?.t;
      // (Nor is it at something from yesterday, that a room which is just being entered tells of.)
      prints = printing && Math.abs(ago) < CLOCKS_APART_MS ? { ms: gone, all: printing.ms, sheets: printing.sheets } : null;
      if (!prints) printer.show(null);
    },
    setDocked(d) {
      docked = d;
      dockModel.setDocked(d);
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
    setDrawerLocked(locked) {
      padlock.visible = locked;
    },
    setPrograms(p) {
      programs = p;
      paint();
    },
    setHeld(item) {
      held = item;
      ring.visible = false;
      frame.visible = false;
      layOut();
      if (item) items[item].visible = true;
    },
    setHand(at) {
      if (!held) return;
      const g = items[held];
      g.visible = true;
      ring.visible = false;
      frame.visible = false;
      if (at?.at === 'desk') {
        putOnDesk(held, at.x, at.z, 0.06);
        ringMat.color.setHex(at.ok ? 0xf29a2e : 0xff3a1c);
        const shape = ITEM_SHAPE[held];
        if ('r' in shape) {
          ring.visible = true;
          ring.scale.setScalar(shape.r);
          ring.position.set(at.x, top + 0.003, at.z);
        } else {
          frame.visible = true;
          shapeFrame(shape.hw, shape.hd);
          frame.position.set(at.x, top + 0.003, at.z);
          frame.rotation.set(0, itemYaw(held, at.x, at.z), 0);
        }
      } else if (at?.at === 'on') {
        // Held over the monitor it would stand on, a little above its top
        // (above the one on it already, when it carries one: not allowed).
        const st = standsAt(places, at.on);
        const top = stackedOn(places, at.on);
        const levels = st ? st.level + 1 + (top && top !== held ? 1 : 0) : 0;
        if (st) putOnDesk(held, st.x, st.z, SMALL_MONITOR_HEIGHT * levels + 0.04);
      } else if (at?.at === 'drawer') {
        putInDrawer(held, 0.06);
      }
    },
    pick(ray) {
      const hits = ray.intersectObjects(pickables(), true);
      for (const h of hits) {
        const item = h.object.userData.deskItem as DeskItem | undefined;
        if (item && item !== held) return { what: 'item', item };
        const part = h.object.userData.deskPart as string | undefined;
        if (part === 'drawer') return drawerOut > DRAWER_OUT / 2 ? { what: 'drawer' } : { what: 'shut' };
        if (part === 'top') {
          const local = root.worldToLocal(h.point.clone());
          return { what: 'desk', x: local.x, z: local.z };
        }
      }
      return hits.length > 0 ? { what: 'other' } : null;
    },
    knobAt(ray) {
      const hit = ray.intersectObjects(pickables(), true)[0];
      const knob = hit?.object.userData.crtKnob as DeskKnob | undefined;
      const item = hit?.object.userData.deskItem as DeskItem | undefined;
      // Not one in the hand or in the drawer.
      if (!knob || !item || item === held || places[item]?.at === 'drawer') return null;
      return knob;
    },
    setCameraLive(on) {
      tallyMat.emissiveIntensity = on ? 2.2 : 0.2;
      tallyMat.color.setHex(on ? 0xff3a1c : 0x5a1208);
    },
    toWorld(p) {
      root.updateWorldMatrix(true, false);
      return root.localToWorld(new THREE.Vector3(p.x, p.y, p.z));
    },
    glassQuad() {
      mon.tube.updateWorldMatrix(true, false);
      const hw = (TUBE_W * DESK_CRT_LOOK.inset[0]) / 2;
      const hh = (TUBE_H * DESK_CRT_LOOK.inset[1]) / 2;
      const z = GLASS_BULGE / 2;
      const at = (x: number, y: number) => mon.tube.localToWorld(new THREE.Vector3(x, y, z));
      return [at(-hw, hh), at(hw, hh), at(hw, -hh), at(-hw, -hh)];
    },
    screen2: smalls.monitor2.screenCtx.canvas,
    screens: Object.fromEntries(SMALL_MONITORS.map((k) => [k, smalls[k].screenCtx.canvas])) as Record<SmallMonitor, HTMLCanvasElement>,
  };
  handle.setPrinting(readPrinting(ctx.itemId));
  mon.tube.userData.crtDesk = handle;
  return handle;
}
