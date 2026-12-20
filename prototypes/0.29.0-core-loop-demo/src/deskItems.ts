/**
 * 🗄 Things that go on the computer desk and away in it (Dorkmo 2026-12-19:
 * "lets add an optional webcam item to the desk" … "perhaps we can open the
 * desk's drawer and pick up and put away desk items. click to pick up and
 * click to put down?" … "perhaps we can move the monitor, keyboard and mouse
 * also. also perhaps we could add a second monitor to the desk"; 2026-12-20:
 * "can we move the second monitor into the drawer, just make it look smaller
 * than it really is while in the drawer").
 *
 * Pure: where each item is (on the desktop at a spot, or in the drawer), how
 * much of the desktop it takes, whether a spot
 * is free, and what a click does. The desk draws them (crtDeskBuild.ts), the
 * room doc shares them (deskGearDoc.ts), and the desk's DESK view takes the
 * clicks (crtDeskUI.ts).
 *
 * Desk-local frame, as crtDeskBuild.ts builds it at rot 0: x across, z
 * toward the player standing at the front, metres; the desktop is 1.8 × 0.84
 * centred on the origin. A yaw turns an item's front (+z) toward +x.
 */

/** The movable desk items. */
export const DESK_ITEMS = ['monitor', 'keyboard', 'trackball', 'webcam', 'headphones', 'monitor2'] as const;
export type DeskItem = (typeof DESK_ITEMS)[number];

export function isDeskItem(v: unknown): v is DeskItem {
  return typeof v === 'string' && (DESK_ITEMS as readonly string[]).includes(v);
}

/** Where one item is: on the desktop (its centre), or in the drawer. (The
 *  second monitor used to wait on the floor under the desk; a record that
 *  still says so is read as the drawer, where it is kept now.) */
export type DeskPlace = { at: 'desk'; x: number; z: number } | { at: 'drawer' };

/** Every item's place on one desk. */
export type DeskPlaces = Record<DeskItem, DeskPlace>;

/** Where each item is put away: everything but the computer's own monitor
 *  and keyboard in the drawer (the second monitor too, drawn smaller there);
 *  those two nowhere (they stay on the desk, wherever on it). */
export const ITEM_STORE: Record<DeskItem, 'drawer' | null> = {
  monitor: null,
  keyboard: null,
  trackball: 'drawer',
  webcam: 'drawer',
  headphones: 'drawer',
  monitor2: 'drawer',
};

/** A new desk: everything where the desk always had it, the webcam and the
 *  second monitor in the drawer (both optional). */
export const DEFAULT_PLACES: DeskPlaces = {
  monitor: { at: 'desk', x: 0.05, z: -0.14 },
  keyboard: { at: 'desk', x: 0.01, z: 0.255 },
  trackball: { at: 'desk', x: 0.46, z: 0.25 },
  webcam: { at: 'drawer' },
  headphones: { at: 'desk', x: -0.66, z: -0.12 },
  monitor2: { at: 'drawer' },
};

/** The second monitor is a smaller set than the first. */
export const MONITOR2_SCALE = 0.72;

/** How much of the desktop each item takes: a circle, or a box (half its
 *  width across and half its depth, before it turns). */
export type ItemShape = { r: number } | { hw: number; hd: number };
export const ITEM_SHAPE: Record<DeskItem, ItemShape> = {
  monitor: { hw: 0.32, hd: 0.22 },
  keyboard: { hw: 0.29, hd: 0.1 },
  trackball: { hw: 0.075, hd: 0.07 },
  webcam: { r: 0.07 },
  headphones: { r: 0.13 },
  monitor2: { hw: 0.32 * MONITOR2_SCALE, hd: 0.22 * MONITOR2_SCALE },
};

/** What each is called on screen. */
export const ITEM_NAME: Record<DeskItem, string> = {
  monitor: 'MONITOR',
  keyboard: 'KEYBOARD',
  trackball: 'TRACKBALL',
  webcam: 'WEBCAM',
  headphones: 'HEADPHONES',
  monitor2: 'SECOND MONITOR',
};

/** The desktop's half sizes. */
export const DESK_HALF_W = 0.9;
export const DESK_HALF_D = 0.42;

interface Zone { x0: number; x1: number; z0: number; z1: number }

/** The fixed things on the desktop nothing can be put on (from
 *  crtDeskBuild.ts): the phone dock and the switch panel. */
export const FIXED_ZONES: readonly Zone[] = [
  { x0: -0.53, x1: -0.35, z0: 0.05, z1: 0.19 }, // phone dock
  { x0: 0.57, x1: 0.79, z0: -0.15, z1: 0.11 }, // switch panel
];

/** Whoever uses the desk stands here: the screens and the webcam turn to them. */
export const DESK_SEAT = { x: -0.03, z: 1.0 };
export function webcamFacing(x: number, z: number): number {
  return Math.atan2(DESK_SEAT.x - x, DESK_SEAT.z - z);
}

/** Which way an item on the desktop at (x, z) faces: the webcam turns to the
 *  seat, the monitors half way (a box that deep turned all the way would hang
 *  off the back of the desk), the headphones lie a little askew, the rest
 *  square. */
export function itemYaw(item: DeskItem, x: number, z: number): number {
  if (item === 'webcam') return webcamFacing(x, z);
  if (item === 'monitor' || item === 'monitor2') return webcamFacing(x, z) / 2;
  if (item === 'headphones') return 0.5;
  return 0;
}

// ── Footprints ───────────────────────────────────────────────────────────────

/** One footprint on the desktop: a circle, or a turned box. */
type Foot = { x: number; z: number; r: number } | { x: number; z: number; hw: number; hd: number; yaw: number };

function footOf(item: DeskItem, x: number, z: number): Foot {
  const s = ITEM_SHAPE[item];
  return 'r' in s ? { x, z, r: s.r } : { x, z, hw: s.hw, hd: s.hd, yaw: itemYaw(item, x, z) };
}

function zoneFoot(b: Zone): Foot {
  return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2, yaw: 0 };
}

/** A box's two axes in the desk's frame: its across (local x) and its front (local z). */
function axes(yaw: number): [[number, number], [number, number]] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [[c, -s], [s, c]];
}

/** A box's four corners in the desk's frame. */
export function boxCorners(x: number, z: number, hw: number, hd: number, yaw: number): Array<[number, number]> {
  const [u, v] = axes(yaw);
  const out: Array<[number, number]> = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    out.push([x + a * hw * u[0] + b * hd * v[0], z + a * hw * u[1] + b * hd * v[1]]);
  }
  return out;
}

/** How far a box reaches along a unit axis from its centre. */
function reach(f: Extract<Foot, { hw: number }>, ax: [number, number]): number {
  const [u, v] = axes(f.yaw);
  return f.hw * Math.abs(u[0] * ax[0] + u[1] * ax[1]) + f.hd * Math.abs(v[0] * ax[0] + v[1] * ax[1]);
}

function overlaps(a: Foot, b: Foot): boolean {
  if ('r' in a && 'r' in b) {
    const min = a.r + b.r;
    return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < min * min;
  }
  if ('r' in a || 'r' in b) {
    const c = ('r' in a ? a : b) as Extract<Foot, { r: number }>;
    const box = ('r' in a ? b : a) as Extract<Foot, { hw: number }>;
    // The circle's centre in the box's own frame, then the nearest point of the box.
    const [u, v] = axes(box.yaw);
    const dx = c.x - box.x;
    const dz = c.z - box.z;
    const lx = dx * u[0] + dz * u[1];
    const lz = dx * v[0] + dz * v[1];
    const nx = lx - Math.min(Math.max(lx, -box.hw), box.hw);
    const nz = lz - Math.min(Math.max(lz, -box.hd), box.hd);
    return nx * nx + nz * nz < c.r * c.r;
  }
  // Two boxes: apart if any of their four axes separates them.
  const d: [number, number] = [b.x - a.x, b.z - a.z];
  for (const ax of [...axes(a.yaw), ...axes(b.yaw)]) {
    const gap = Math.abs(d[0] * ax[0] + d[1] * ax[1]);
    if (gap >= reach(a, ax) + reach(b, ax)) return false;
  }
  return true;
}

function onDesktop(f: Foot): boolean {
  if ('r' in f) return Math.abs(f.x) <= DESK_HALF_W - f.r && Math.abs(f.z) <= DESK_HALF_D - f.r;
  return boxCorners(f.x, f.z, f.hw, f.hd, f.yaw).every(([x, z]) => Math.abs(x) <= DESK_HALF_W && Math.abs(z) <= DESK_HALF_D);
}

/**
 * Can `item` stand with its centre at (x, z)? Wholly on the desktop, clear of
 * the fixed things and of every other item on the desk.
 */
export function spotFree(item: DeskItem, x: number, z: number, places: DeskPlaces): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const f = footOf(item, x, z);
  if (!onDesktop(f)) return false;
  if (FIXED_ZONES.some((b) => overlaps(f, zoneFoot(b)))) return false;
  for (const other of DESK_ITEMS) {
    if (other === item) continue;
    const p = places[other];
    if (p.at !== 'desk') continue;
    if (overlaps(f, footOf(other, p.x, p.z))) return false;
  }
  return true;
}

/** Two players can each put a different item on the same free spot at once
 *  (each sees it free), and both places land in the room's document. Every
 *  reader settles that the same way: the monitor and the keyboard keep their
 *  spots first (they never leave the desk), then the item put down earlier
 *  (`movedAt`, then the items' own order); an item that loses goes back in
 *  the drawer, or, while the drawer is locked (`drawerLocked`), to the free
 *  spot on the desk nearest the one it lost, so a visitor can still reach
 *  it (the drawer only when the desk has no room left). A monitor or keyboard that
 *  loses to the other goes to where a new desk keeps it; when that is taken
 *  too, both go back to where a new desk keeps them, and the rest settle
 *  around them. */
export function settlePlaces(places: DeskPlaces, movedAt: Partial<Record<DeskItem, number>> = {}, drawerLocked = false): DeskPlaces {
  const once = settleOnce(places, movedAt, drawerLocked);
  if (once) return once;
  const home: DeskPlaces = { ...places, monitor: DEFAULT_PLACES.monitor, keyboard: DEFAULT_PLACES.keyboard };
  return settleOnce(home, { ...movedAt, monitor: 0, keyboard: 0 }, drawerLocked) ?? home;
}

/** The step of the grid nearestFreeSpot looks over (2.5 cm). */
const SPOT_STEP = 0.025;

/** The free spot for an item nearest (x, z): on the desktop, off the fixed
 *  zones, and clear by `clear`; every reader finds the same one (a fixed grid,
 *  ties to the first in its order). Null when there is none. */
function nearestFreeSpot(item: DeskItem, x: number, z: number, clear: (x: number, z: number) => boolean): { x: number; z: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  const nx = Math.floor(DESK_HALF_W / SPOT_STEP);
  const nz = Math.floor(DESK_HALF_D / SPOT_STEP);
  for (let i = -nx; i <= nx; i++) {
    for (let j = -nz; j <= nz; j++) {
      const sx = i * SPOT_STEP;
      const sz = j * SPOT_STEP;
      const d = (sx - x) ** 2 + (sz - z) ** 2;
      if (best && d >= best.d) continue;
      const f = footOf(item, sx, sz);
      if (!onDesktop(f) || FIXED_ZONES.some((b) => overlaps(f, zoneFoot(b))) || !clear(sx, sz)) continue;
      best = { x: sx, z: sz, d };
    }
  }
  return best && { x: best.x, z: best.z };
}

/** One pass of settlePlaces: null when a monitor or keyboard has nowhere to
 *  go. */
function settleOnce(places: DeskPlaces, movedAt: Partial<Record<DeskItem, number>>, drawerLocked: boolean): DeskPlaces | null {
  const out: DeskPlaces = { ...places };
  const rank = (k: DeskItem) => (ITEM_STORE[k] === null ? 0 : 1);
  const order = DESK_ITEMS.filter((k) => out[k].at === 'desk').sort(
    (a, b) => rank(a) - rank(b) || (movedAt[a] ?? 0) - (movedAt[b] ?? 0) || DESK_ITEMS.indexOf(a) - DESK_ITEMS.indexOf(b),
  );
  const kept: DeskItem[] = [];
  const clear = (item: DeskItem, x: number, z: number) =>
    kept.every((o) => {
      const q = out[o];
      return q.at !== 'desk' || !overlaps(footOf(item, x, z), footOf(o, q.x, q.z));
    });
  for (const item of order) {
    const p = out[item];
    if (p.at !== 'desk' || clear(item, p.x, p.z)) {
      kept.push(item);
      continue;
    }
    const store = ITEM_STORE[item];
    if (store) {
      // Locked in the drawer, a visitor could never get it back out: the
      // nearest free spot on the desk instead, while there is one.
      const spot = drawerLocked ? nearestFreeSpot(item, p.x, p.z, (x, z) => clear(item, x, z)) : null;
      if (spot) {
        out[item] = { at: 'desk', x: spot.x, z: spot.z };
        kept.push(item);
      } else out[item] = { at: store };
      continue;
    }
    const home = DEFAULT_PLACES[item];
    if (home.at !== 'desk' || !clear(item, home.x, home.z)) return null;
    out[item] = home;
    kept.push(item);
  }
  return out;
}

/** A place read from a peer, or null if it is not one this game would write. */
export function parsePlace(v: unknown): DeskPlace | null {
  if (typeof v !== 'object' || v === null) return null;
  const p = v as { at?: unknown; x?: unknown; z?: unknown };
  // 'under': where the second monitor used to wait; it is kept in the drawer now.
  if (p.at === 'drawer' || p.at === 'under') return { at: 'drawer' };
  if (p.at !== 'desk' || typeof p.x !== 'number' || typeof p.z !== 'number') return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  if (Math.abs(p.x) > DESK_HALF_W || Math.abs(p.z) > DESK_HALF_D) return null;
  return { at: 'desk', x: Math.round(p.x * 1000) / 1000, z: Math.round(p.z * 1000) / 1000 };
}

/** Is `place` one this item can have (the monitor is never in the drawer)? */
export function placeFits(item: DeskItem, place: DeskPlace): boolean {
  return place.at === 'desk' || ITEM_STORE[item] === place.at;
}

// ── Clicks ───────────────────────────────────────────────────────────────────

/** What the pointer is on in the DESK view. */
export type DeskPick =
  | { what: 'item'; item: DeskItem }
  | { what: 'drawer' }
  /** The drawer's front while the drawer is shut. */
  | { what: 'shut' }
  | { what: 'desk'; x: number; z: number }
  | { what: 'other' };

/** What a click does, from what the hand holds and what the pointer is on. */
export type DeskPress =
  | { act: 'take'; item: DeskItem }
  | { act: 'put-away'; item: DeskItem; to: 'drawer' }
  | { act: 'put-down'; item: DeskItem; x: number; z: number }
  | { act: 'no-room' }
  | { act: 'wrong-store'; item: DeskItem; to: 'drawer' }
  | { act: 'hint' }
  | { act: 'none' };

export function deskPress(hand: DeskItem | null, pick: DeskPick | null, places: DeskPlaces): DeskPress {
  if (!pick || pick.what === 'other' || pick.what === 'shut') return hand ? { act: 'hint' } : { act: 'none' };
  if (!hand) return pick.what === 'item' ? { act: 'take', item: pick.item } : { act: 'hint' };
  switch (pick.what) {
    case 'item':
      // The item in hand clicked again where it came from: nothing to do.
      if (pick.item === hand) return { act: 'none' };
      // Something lying in the drawer: that is a click on the drawer (the
      // webcam and the second monitor fill its front).
      if (places[pick.item].at === 'drawer') return deskPress(hand, { what: 'drawer' }, places);
      // Another item on the desk: one hand, so say so.
      return { act: 'hint' };
    case 'drawer':
      return ITEM_STORE[hand] === pick.what
        ? { act: 'put-away', item: hand, to: pick.what }
        : { act: 'wrong-store', item: hand, to: pick.what };
    case 'desk':
      return spotFree(hand, pick.x, pick.z, places)
        ? { act: 'put-down', item: hand, x: pick.x, z: pick.z }
        : { act: 'no-room' };
  }
}

/** Why an item won't go where it was clicked to go away. */
export function wrongStoreText(item: DeskItem): string {
  const name = ITEM_NAME[item];
  const store = ITEM_STORE[item];
  if (!store) return `THE COMPUTER NEEDS ITS ${name} ON THE DESK.`;
  return `THE ${name} GOES IN THE DRAWER.`;
}
