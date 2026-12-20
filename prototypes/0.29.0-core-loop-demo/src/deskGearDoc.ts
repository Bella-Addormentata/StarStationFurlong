/**
 * 🗄 Where each computer desk's items are (Dorkmo 2026-12-19: "an optional
 * webcam item to the desk" … "open the desk's drawer and pick up and put away
 * desk items").
 *
 * A sibling of airHockeyThemeDoc: a room-doc `deskGear` Y.Map keyed by the
 * desk's ITEM ID and the item (`<desk id>|webcam`), each record holding the
 * place of an item that has been moved (deskItems.ts: on the desktop at a
 * spot, in the drawer, or under the desk). Everyone in the room sees the same
 * desks, a joiner included. An item with no place stored is where a new desk
 * keeps it (DEFAULT_PLACES: the monitor, keyboard, trackball and headphones
 * on the desk, the webcam in the drawer, the second monitor under the desk),
 * so every desk placed before this needs no migration. A record is not cleaned up when its desk is deleted, as with the
 * table skins: it is tiny, and a stale key is inert.
 *
 * Who may move a desk's items is the room editor's question (canEditRoom in
 * practice): main.ts installs the gate with setDeskGearGate and the desk asks
 * it before writing. As with every room-doc write today, an honest client
 * keeps to it; nothing in the doc enforces it.
 *
 * Rebinds per join at the main.ts seam. Reads cross the peer trust boundary
 * and each place is shape-checked (parsePlace). Each record also carries when
 * it was written (`t`), so two items put on one spot at once are settled the
 * same way by every reader (settlePlaces).
 */

import * as Y from 'yjs';
import { DEFAULT_PLACES, DESK_ITEMS, parsePlace, placeFits, settlePlaces, type DeskItem, type DeskPlace, type DeskPlaces } from './deskItems';

export type DeskGearPermission = { ok: true } | { ok: false; reason: string };

let boundDoc: Y.Doc | null = null;
let gearMap: Y.Map<unknown> | null = null;
let unobserve: (() => void) | null = null;
const listeners = new Set<() => void>();
/** Offline is your own room, as in the room editor. */
let gate: () => DeskGearPermission = () => ({ ok: true });

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[deskGear] listener threw during doc notify:', err);
    }
  }
}

export function bindDeskGearDoc(doc: Y.Doc): void {
  unobserve?.();
  boundDoc = doc;
  const map = doc.getMap<unknown>('deskGear');
  gearMap = map;
  const onChange = () => notify();
  map.observe(onChange);
  unobserve = () => map.unobserve(onChange);
  notify();
}

/** Called whenever any desk's items move. Returns the unsubscribe. */
export function subscribeDeskGear(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Who may move desk items (main.ts installs canEditRoom). */
export function setDeskGearGate(predicate: () => DeskGearPermission): void {
  gate = predicate;
}

export function mayChangeDeskGear(): DeskGearPermission {
  try {
    return gate();
  } catch {
    return { ok: false, reason: "CAN'T TELL WHO OWNS THIS ROOM RIGHT NOW." };
  }
}

function docAlive(): boolean {
  return boundDoc !== null && !(boundDoc as { isDestroyed?: boolean }).isDestroyed && gearMap !== null;
}

/** The map key of one item on one desk: each item has its own, so two
 *  players moving different items at once never undo each other. */
export function deskGearKey(itemId: string, item: DeskItem): string {
  return `${itemId}|${item}`;
}

/** Every item's place on one desk: what the doc says, else the default,
 *  with two items put on one spot at once settled alike for every reader
 *  (settlePlaces). */
export function readDeskPlaces(itemId: string): DeskPlaces {
  const out: DeskPlaces = { ...DEFAULT_PLACES };
  if (!docAlive() || !itemId) return out;
  const movedAt: Partial<Record<DeskItem, number>> = {};
  for (const kind of DESK_ITEMS) {
    const rec = gearMap!.get(deskGearKey(itemId, kind));
    if (typeof rec !== 'object' || rec === null) continue;
    const r = rec as { itemId?: unknown; item?: unknown; place?: unknown; t?: unknown };
    if (r.itemId !== itemId || r.item !== kind) continue;
    const place = parsePlace(r.place);
    // A place this item can't have (the monitor in the drawer) is ignored.
    if (!place || !placeFits(kind, place)) continue;
    out[kind] = place;
    movedAt[kind] = typeof r.t === 'number' && Number.isFinite(r.t) ? r.t : 0;
  }
  return settlePlaces(out, movedAt);
}

/** Is the webcam standing on this desk (its VIDEO CHAT can see you)? */
export function deskHasWebcam(itemId: string): boolean {
  return readDeskPlaces(itemId).webcam.at === 'desk';
}

/**
 * Move one item on one desk. Returns why not when the gate refuses or there
 * is no room to write to; null when written (or already there).
 */
export function setDeskPlace(itemId: string, item: DeskItem, place: DeskPlace): string | null {
  const perm = mayChangeDeskGear();
  if (!perm.ok) return perm.reason;
  // Offline from the start (no node, no room joined): the desks keep their
  // items in a document of this visit's own, as the room editor works
  // offline. Joining a room binds the room's.
  if (boundDoc === null) bindDeskGearDoc(new Y.Doc());
  if (!docAlive() || !itemId) return 'NOT IN A ROOM.';
  const clean = parsePlace(place);
  if (!clean) return 'THAT IS NOT ON THE DESK.';
  if (!placeFits(item, clean)) return "IT DOESN'T GO THERE.";
  boundDoc!.transact(() => {
    gearMap!.set(deskGearKey(itemId, item), { itemId, item, place: clean, t: Date.now() });
  });
  return null;
}

/** Tests: forget the doc, the gate and the listeners. */
export function resetDeskGearForTest(): void {
  unobserve?.();
  unobserve = null;
  boundDoc = null;
  gearMap = null;
  listeners.clear();
  gate = () => ({ ok: true });
}
