/**
 * 🗄 Things that go on the computer desk and away in its drawer (Dorkmo
 * 2026-12-19: "lets add an optional webcam item to the desk" … "perhaps we
 * can open the desk's drawer and pick up and put away desk items. click to
 * pick up and click to put down?").
 *
 * Pure: where each item is (on the desktop at a spot, or in the drawer),
 * whether a spot on the desktop is free, and what a click does. The desk
 * draws them (crtDeskBuild.ts), the room doc shares them (deskGearDoc.ts),
 * and the desk's DRAWER view takes the clicks (crtDeskUI.ts).
 *
 * Desk-local frame, as crtDeskBuild.ts builds it at rot 0: x across, z
 * toward the player standing at the front, metres; the desktop is 1.8 × 0.84
 * centred on the origin.
 */

/** The movable desk items, in the drawer's order. */
export const DESK_ITEMS = ['webcam', 'headphones'] as const;
export type DeskItem = (typeof DESK_ITEMS)[number];

export function isDeskItem(v: unknown): v is DeskItem {
  return typeof v === 'string' && (DESK_ITEMS as readonly string[]).includes(v);
}

/** Where one item is: on the desktop (its centre), or in the drawer. */
export type DeskPlace = { at: 'desk'; x: number; z: number } | { at: 'drawer' };

/** Every item's place on one desk. */
export type DeskPlaces = Record<DeskItem, DeskPlace>;

/** A new desk: the headphones lie where the desk always had them, and the
 *  webcam waits in the drawer (it is optional). */
export const DEFAULT_PLACES: DeskPlaces = {
  webcam: { at: 'drawer' },
  headphones: { at: 'desk', x: -0.66, z: -0.12 },
};

/** How much of the desktop each item takes: a circle of this radius. */
export const ITEM_RADIUS: Record<DeskItem, number> = { webcam: 0.07, headphones: 0.13 };

/** What each is called on screen. */
export const ITEM_NAME: Record<DeskItem, string> = { webcam: 'WEBCAM', headphones: 'HEADPHONES' };

/** The desktop's half sizes. */
export const DESK_HALF_W = 0.9;
export const DESK_HALF_D = 0.42;

interface Zone { x0: number; x1: number; z0: number; z1: number }

/** The fixed things on the desktop nothing can be put on (from crtDeskBuild.ts):
 *  the monitor, its keyboard and cable, the phone dock, the trackball and the
 *  switch panel. */
export const FIXED_ZONES: readonly Zone[] = [
  { x0: -0.27, x1: 0.37, z0: -0.37, z1: 0.07 }, // monitor
  { x0: -0.28, x1: 0.3, z0: 0.15, z1: 0.36 }, // keyboard
  { x0: -0.02, x1: 0.04, z0: 0.06, z1: 0.16 }, // keyboard cable
  { x0: -0.53, x1: -0.35, z0: 0.05, z1: 0.19 }, // phone dock
  { x0: 0.38, x1: 0.54, z0: 0.18, z1: 0.32 }, // trackball
  { x0: 0.57, x1: 0.79, z0: -0.15, z1: 0.11 }, // switch panel
];

function circleHitsZone(x: number, z: number, r: number, b: Zone): boolean {
  const dx = x - Math.min(Math.max(x, b.x0), b.x1);
  const dz = z - Math.min(Math.max(z, b.z0), b.z1);
  return dx * dx + dz * dz < r * r;
}

/**
 * Can `item` stand with its centre at (x, z)? Wholly on the desktop, clear of
 * the fixed things and of every other item on the desk.
 */
export function spotFree(item: DeskItem, x: number, z: number, places: DeskPlaces): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const r = ITEM_RADIUS[item];
  if (Math.abs(x) > DESK_HALF_W - r || Math.abs(z) > DESK_HALF_D - r) return false;
  if (FIXED_ZONES.some((b) => circleHitsZone(x, z, r, b))) return false;
  for (const other of DESK_ITEMS) {
    if (other === item) continue;
    const p = places[other];
    if (p.at !== 'desk') continue;
    const min = r + ITEM_RADIUS[other];
    if ((p.x - x) ** 2 + (p.z - z) ** 2 < min * min) return false;
  }
  return true;
}

/** A place read from a peer, or null if it is not one this game would write. */
export function parsePlace(v: unknown): DeskPlace | null {
  if (typeof v !== 'object' || v === null) return null;
  const p = v as { at?: unknown; x?: unknown; z?: unknown };
  if (p.at === 'drawer') return { at: 'drawer' };
  if (p.at !== 'desk' || typeof p.x !== 'number' || typeof p.z !== 'number') return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  if (Math.abs(p.x) > DESK_HALF_W || Math.abs(p.z) > DESK_HALF_D) return null;
  return { at: 'desk', x: Math.round(p.x * 1000) / 1000, z: Math.round(p.z * 1000) / 1000 };
}

/** The webcam turns to look at whoever stands at the desk's front. */
export const DESK_SEAT = { x: -0.03, z: 1.0 };
export function webcamFacing(x: number, z: number): number {
  return Math.atan2(DESK_SEAT.x - x, DESK_SEAT.z - z);
}

/** What the pointer is on in the DRAWER view. */
export type DeskPick =
  | { what: 'item'; item: DeskItem }
  | { what: 'drawer' }
  | { what: 'desk'; x: number; z: number }
  | { what: 'other' };

/** What a click does, from what the hand holds and what the pointer is on. */
export type DeskPress =
  | { act: 'take'; item: DeskItem }
  | { act: 'put-away'; item: DeskItem }
  | { act: 'put-down'; item: DeskItem; x: number; z: number }
  | { act: 'no-room' }
  | { act: 'hint' }
  | { act: 'none' };

export function deskPress(hand: DeskItem | null, pick: DeskPick | null, places: DeskPlaces): DeskPress {
  if (!pick || pick.what === 'other') return hand ? { act: 'hint' } : { act: 'none' };
  if (!hand) return pick.what === 'item' ? { act: 'take', item: pick.item } : { act: 'hint' };
  switch (pick.what) {
    case 'item':
      // The item in hand clicked again where it came from: nothing to do;
      // another item: one hand, so say so.
      return pick.item === hand ? { act: 'none' } : { act: 'hint' };
    case 'drawer':
      return { act: 'put-away', item: hand };
    case 'desk':
      return spotFree(hand, pick.x, pick.z, places)
        ? { act: 'put-down', item: hand, x: pick.x, z: pick.z }
        : { act: 'no-room' };
  }
}
