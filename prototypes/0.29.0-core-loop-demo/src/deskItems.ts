/**
 * 🗄 Things that go on the computer desk and away in it (Dorkmo 2026-12-19:
 * "lets add an optional webcam item to the desk" … "perhaps we can open the
 * desk's drawer and pick up and put away desk items. click to pick up and
 * click to put down?" … "perhaps we can move the monitor, keyboard and mouse
 * also. also perhaps we could add a second monitor to the desk"; 2026-12-20:
 * "can we move the second monitor into the drawer, just make it look smaller
 * than it really is while in the drawer"; 2026-12-21: "Perhaps we could
 * allow for monitors to be stacked"; 2026-12-31: "Perhaps we could add a
 * paper printer to the CRT desk drawer").
 *
 * Pure: where each item is (on the desktop at a spot, on top of a small
 * monitor, or in the drawer), how much of the desktop it takes, whether a
 * spot is free, and what a click does. The desk draws them (crtDeskBuild.ts), the
 * room doc shares them (deskGearDoc.ts), and the desk's DESK view takes the
 * clicks (crtDeskUI.ts).
 *
 * Desk-local frame, as crtDeskBuild.ts builds it at rot 0: x across, z
 * toward the player standing at the front, metres; the desktop is 1.8 × 0.84
 * centred on the origin. A yaw turns an item's front (+z) toward +x.
 */

/** The movable desk items. */
export const DESK_ITEMS = ['monitor', 'keyboard', 'trackball', 'webcam', 'headphones', 'monitor2', 'monitor3', 'monitor4', 'monitor5', 'printer'] as const;
export type DeskItem = (typeof DESK_ITEMS)[number];

export function isDeskItem(v: unknown): v is DeskItem {
  return typeof v === 'string' && (DESK_ITEMS as readonly string[]).includes(v);
}

/** The small monitors beside the computer's own: displays of the player's
 *  choosing (crtScreen2.ts), each one stackable on another. */
export const SMALL_MONITORS = ['monitor2', 'monitor3', 'monitor4', 'monitor5'] as const;
export type SmallMonitor = (typeof SMALL_MONITORS)[number];

export function isSmallMonitor(v: unknown): v is SmallMonitor {
  return typeof v === 'string' && (SMALL_MONITORS as readonly string[]).includes(v);
}

/** Where one item is: on the desktop (its centre), on top of a small monitor
 *  standing on the desk (small monitors only, two high), or in the drawer.
 *  (The second monitor used to wait on the floor under the desk; a record
 *  that still says so is read as the drawer, where it is kept now.) */
export type DeskPlace = { at: 'desk'; x: number; z: number } | { at: 'on'; on: SmallMonitor } | { at: 'drawer' };

/** Every item's place on one desk. */
export type DeskPlaces = Record<DeskItem, DeskPlace>;

/** Where each item is put away: everything but the computer's own monitor
 *  and keyboard in the drawer (the small monitors too, drawn smaller there);
 *  those two nowhere (they stay on the desk, wherever on it). */
export const ITEM_STORE: Record<DeskItem, 'drawer' | null> = {
  monitor: null,
  keyboard: null,
  trackball: 'drawer',
  webcam: 'drawer',
  headphones: 'drawer',
  monitor2: 'drawer',
  monitor3: 'drawer',
  monitor4: 'drawer',
  monitor5: 'drawer',
  printer: 'drawer',
};

/** A new desk: everything where the desk always had it, the webcam, the
 *  small monitors and 🖨 the printer in the drawer (all optional). */
export const DEFAULT_PLACES: DeskPlaces = {
  monitor: { at: 'desk', x: 0.05, z: -0.14 },
  keyboard: { at: 'desk', x: 0.01, z: 0.255 },
  trackball: { at: 'desk', x: 0.46, z: 0.25 },
  webcam: { at: 'drawer' },
  headphones: { at: 'desk', x: -0.72, z: 0.27 },
  monitor2: { at: 'drawer' },
  monitor3: { at: 'drawer' },
  monitor4: { at: 'drawer' },
  monitor5: { at: 'drawer' },
  printer: { at: 'drawer' },
};

/** The small monitors are a smaller set than the computer's own: about half
 *  its width once two stand on either side of it, as in Dorkmo's picture of
 *  the stacked flight displays (2026-12-21; 0.72 before). */
export const MONITOR2_SCALE = 0.62;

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
  monitor3: { hw: 0.32 * MONITOR2_SCALE, hd: 0.22 * MONITOR2_SCALE },
  monitor4: { hw: 0.32 * MONITOR2_SCALE, hd: 0.22 * MONITOR2_SCALE },
  monitor5: { hw: 0.32 * MONITOR2_SCALE, hd: 0.22 * MONITOR2_SCALE },
  printer: { hw: 0.2, hd: 0.13 },
};

/** What each is called on screen. */
export const ITEM_NAME: Record<DeskItem, string> = {
  monitor: 'MONITOR',
  keyboard: 'KEYBOARD',
  trackball: 'TRACKBALL',
  webcam: 'WEBCAM',
  headphones: 'HEADPHONES',
  monitor2: 'MONITOR 2',
  monitor3: 'MONITOR 3',
  monitor4: 'MONITOR 4',
  monitor5: 'MONITOR 5',
  printer: 'PRINTER',
};

/** The desktop's half sizes. */
export const DESK_HALF_W = 0.9;
export const DESK_HALF_D = 0.42;

interface Zone { x0: number; x1: number; z0: number; z1: number }

/** The fixed things on the desktop nothing can be put on (from
 *  crtDeskBuild.ts): the phone dock and the switch panel. The switch panel
 *  sits at the front right (it stood at the back right before 2026-12-21),
 *  so both back corners can take a stack of small monitors. */
export const FIXED_ZONES: readonly Zone[] = [
  { x0: -0.53, x1: -0.35, z0: 0.05, z1: 0.19 }, // phone dock
  { x0: 0.59, x1: 0.81, z0: 0.17, z1: 0.41 }, // switch panel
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
  if (item === 'monitor' || isSmallMonitor(item)) return webcamFacing(x, z) / 2;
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
 *  (`movedAt`, then the items' own order); an item that loses goes to the
 *  free spot on the desk nearest the one it lost, where whoever put it down
 *  still finds it (a locked drawer would keep a visitor from it), and into
 *  the drawer only when the desk has no room left. The drawer's lock plays
 *  no part, so locking or unlocking never moves anything. A monitor or keyboard that
 *  loses to the other goes to where a new desk keeps it; when that is taken
 *  too, both go back to where a new desk keeps them, and the rest settle
 *  around them. */
export function settlePlaces(places: DeskPlaces, movedAt: Partial<Record<DeskItem, number>> = {}): DeskPlaces {
  const once = settleOnce(places, movedAt);
  if (once) return settleStacks(once, movedAt);
  const home: DeskPlaces = { ...places, monitor: DEFAULT_PLACES.monitor, keyboard: DEFAULT_PLACES.keyboard };
  return settleStacks(settleOnce(home, { ...movedAt, monitor: 0, keyboard: 0 }) ?? home, movedAt);
}

// ── Stacks ───────────────────────────────────────────────────────────────────

/** How high a small monitor stands on the desk, swivel foot to the top of its
 *  shell: one stacked on it stands that much higher (crtDeskBuild.ts). */
export const SMALL_MONITOR_HEIGHT = 0.575 * MONITOR2_SCALE;

/** The small monitor standing on top of `base`, if one is. */
export function stackedOn(places: DeskPlaces, base: DeskItem): SmallMonitor | null {
  for (const m of SMALL_MONITORS) {
    const p = places[m];
    if (p.at === 'on' && p.on === base) return m;
  }
  return null;
}

/** Where a small monitor's feet are on the desktop: its own spot, or its
 *  base's when it stands on one. Null in the drawer. */
export function standsAt(places: DeskPlaces, item: DeskItem): { x: number; z: number; level: number } | null {
  const p = places[item];
  if (p.at === 'desk') return { x: p.x, z: p.z, level: 0 };
  if (p.at === 'on') {
    const b = places[p.on];
    return b.at === 'desk' ? { x: b.x, z: b.z, level: 1 } : null;
  }
  return null;
}

/** Where a monitor knocked off a stack goes when the desk has no room. */
const STACK_FALLBACK = { x: 0, z: -0.25 };

/** Settle the stacks the same way for every reader: a small monitor stays on
 *  top of another only while that one stands on the desk (two high at most)
 *  and nothing put there earlier stands on it already (`movedAt`, then the
 *  items' own order). One that can't stay comes down to the free spot on the
 *  desk nearest where its stack stands, or into the drawer when the desk is
 *  full. A monitor that came down stands on the desk like any other, so one
 *  put on top of it stays: each is decided once what it stands on is (a base
 *  on the desk first, then one that came down; in a ring of them each on
 *  the next, the one put there first comes down and the rest follow). */
function settleStacks(places: DeskPlaces, movedAt: Partial<Record<DeskItem, number>>): DeskPlaces {
  const out: DeskPlaces = { ...places };
  let pending = SMALL_MONITORS.filter((m) => out[m].at === 'on').sort(
    (a, b) => (movedAt[a] ?? 0) - (movedAt[b] ?? 0) || DESK_ITEMS.indexOf(a) - DESK_ITEMS.indexOf(b),
  );
  const carrying = new Set<DeskItem>();
  /** Where a stack on `base` stands on the desk: the base's spot, or its own
   *  base's when it is stacked itself. */
  const footing = (base: DeskItem): { x: number; z: number } => {
    const b = out[base];
    if (b.at === 'desk') return b;
    const bb = b.at === 'on' ? out[b.on] : null;
    return bb?.at === 'desk' ? bb : STACK_FALLBACK;
  };
  const comeDown = (m: SmallMonitor, base: DeskItem) => {
    const near = footing(base);
    const clear = (x: number, z: number) =>
      DESK_ITEMS.every((o) => {
        const q = out[o];
        return o === m || q.at !== 'desk' || !overlaps(footOf(m, x, z), footOf(o, q.x, q.z));
      });
    const spot = nearestFreeSpot(m, near.x, near.z, clear);
    out[m] = spot ? { at: 'desk', x: spot.x, z: spot.z } : { at: 'drawer' };
  };
  while (pending.length > 0) {
    // Decided only against what earlier rounds decided, so two on the same
    // base are always weighed in the same round, the earlier first.
    const undecided = new Set<DeskItem>(pending);
    const next: SmallMonitor[] = [];
    for (const m of pending) {
      const on = (out[m] as Extract<DeskPlace, { at: 'on' }>).on;
      // What it stands on is not decided yet: the next round.
      if (on !== m && undecided.has(on)) {
        next.push(m);
        continue;
      }
      if (on !== m && out[on].at === 'desk' && !carrying.has(on)) carrying.add(on);
      else comeDown(m, on);
    }
    if (next.length === pending.length) {
      // Nothing decided: a ring, each on the next (one put on another that
      // had come down off it). The ring's earliest put there comes down,
      // and the rest are decided after it, so the latest move stays.
      const waiting = new Set<DeskItem>(next);
      const onOf = (m: DeskItem) => {
        const q = out[m];
        return q.at === 'on' ? q.on : null;
      };
      const inRing = (m: SmallMonitor) => {
        let at = onOf(m);
        for (let i = 0; i < next.length && at && waiting.has(at); i++) {
          if (at === m) return true;
          at = onOf(at);
        }
        return false;
      };
      // `next` keeps the order of `pending`: earliest put there first.
      const first = next.find(inRing) ?? next[0]!;
      comeDown(first, (out[first] as Extract<DeskPlace, { at: 'on' }>).on);
      pending = next.filter((m) => m !== first);
      continue;
    }
    pending = next;
  }
  return out;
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
function settleOnce(places: DeskPlaces, movedAt: Partial<Record<DeskItem, number>>): DeskPlaces | null {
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
      // The nearest free spot on the desk, while there is one.
      const spot = nearestFreeSpot(item, p.x, p.z, (x, z) => clear(item, x, z));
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
  if (p.at === 'on') {
    const on = (v as { on?: unknown }).on;
    return isSmallMonitor(on) ? { at: 'on', on } : null;
  }
  if (p.at !== 'desk' || typeof p.x !== 'number' || typeof p.z !== 'number') return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  if (Math.abs(p.x) > DESK_HALF_W || Math.abs(p.z) > DESK_HALF_D) return null;
  return { at: 'desk', x: Math.round(p.x * 1000) / 1000, z: Math.round(p.z * 1000) / 1000 };
}

/** Is `place` one this item can have (the monitor is never in the drawer;
 *  only a small monitor stands on another, never on itself)? */
export function placeFits(item: DeskItem, place: DeskPlace): boolean {
  if (place.at === 'on') return isSmallMonitor(item) && isSmallMonitor(place.on) && place.on !== item;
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
  /** A small monitor in hand onto another standing on the desk. */
  | { act: 'stack'; item: SmallMonitor; on: SmallMonitor }
  /** Onto a monitor that is stacked itself, or already carries one. */
  | { act: 'too-high'; item: DeskItem }
  /** A monitor with another on top: that one comes off first. */
  | { act: 'top-first'; item: DeskItem; top: SmallMonitor }
  | { act: 'no-room' }
  | { act: 'wrong-store'; item: DeskItem; to: 'drawer' }
  | { act: 'hint' }
  | { act: 'none' };

export function deskPress(hand: DeskItem | null, pick: DeskPick | null, places: DeskPlaces): DeskPress {
  if (!pick || pick.what === 'other' || pick.what === 'shut') return hand ? { act: 'hint' } : { act: 'none' };
  if (!hand) {
    if (pick.what !== 'item') return { act: 'hint' };
    const top = stackedOn(places, pick.item);
    return top ? { act: 'top-first', item: pick.item, top } : { act: 'take', item: pick.item };
  }
  switch (pick.what) {
    case 'item': {
      // The item in hand clicked again where it came from: nothing to do.
      if (pick.item === hand) return { act: 'none' };
      const at = places[pick.item].at;
      // Something lying in the drawer: that is a click on the drawer (the
      // webcam and the small monitors fill its front).
      if (at === 'drawer') return deskPress(hand, { what: 'drawer' }, places);
      // A small monitor onto another: on top of it, two high at most.
      // (Back onto the one it was taken off is a stack too.)
      if (isSmallMonitor(hand) && isSmallMonitor(pick.item)) {
        const top = stackedOn(places, pick.item);
        return at === 'desk' && (top === null || top === hand)
          ? { act: 'stack', item: hand, on: pick.item }
          : { act: 'too-high', item: pick.item };
      }
      // Another item on the desk: one hand, so say so.
      return { act: 'hint' };
    }
    case 'drawer':
      return ITEM_STORE[hand] === pick.what
        ? { act: 'put-away', item: hand, to: pick.what }
        : { act: 'wrong-store', item: hand, to: pick.what };
    case 'desk': {
      if (spotFree(hand, pick.x, pick.z, places)) return { act: 'put-down', item: hand, x: pick.x, z: pick.z };
      const near = snapSpot(hand, pick.x, pick.z, places);
      return near ? { act: 'put-down', item: hand, x: near.x, z: near.z } : { act: 'no-room' };
    }
  }
}

/** How far a put-down slides, when the spot clicked is taken, to the nearest
 *  free one (8 cm): a monitor fits in beside another without a pixel-perfect
 *  click. */
export const SNAP_REACH = 0.08;

/** The free spot for `item` nearest (x, z) within SNAP_REACH, on the same
 *  2.5 cm grid every reader uses; null when there is none. */
function snapSpot(item: DeskItem, x: number, z: number, places: DeskPlaces): { x: number; z: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  for (let i = Math.ceil((x - SNAP_REACH) / SPOT_STEP); i <= Math.floor((x + SNAP_REACH) / SPOT_STEP); i++) {
    for (let j = Math.ceil((z - SNAP_REACH) / SPOT_STEP); j <= Math.floor((z + SNAP_REACH) / SPOT_STEP); j++) {
      const sx = Math.round(i * SPOT_STEP * 1000) / 1000;
      const sz = Math.round(j * SPOT_STEP * 1000) / 1000;
      const d = (sx - x) ** 2 + (sz - z) ** 2;
      if (d > SNAP_REACH ** 2 || (best && d >= best.d)) continue;
      if (spotFree(item, sx, sz, places)) best = { x: sx, z: sz, d };
    }
  }
  return best && { x: best.x, z: best.z };
}

/** Why an item won't go where it was clicked to go away. */
export function wrongStoreText(item: DeskItem): string {
  const name = ITEM_NAME[item];
  const store = ITEM_STORE[item];
  if (!store) return `THE COMPUTER NEEDS ITS ${name} ON THE DESK.`;
  return `THE ${name} GOES IN THE DRAWER.`;
}
