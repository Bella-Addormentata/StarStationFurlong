/**
 * 🗄 Where each computer desk's items are (Dorkmo 2026-12-19: "an optional
 * webcam item to the desk" … "open the desk's drawer and pick up and put away
 * desk items").
 *
 * A sibling of airHockeyThemeDoc: a room-doc `deskGear` Y.Map keyed by the
 * desk's ITEM ID and the item (`<desk id>|webcam`), each record holding the
 * place of an item that has been moved (deskItems.ts: on the desktop at a
 * spot, or in the drawer). Everyone in the room sees the same desks, a
 * joiner included. An item with no place stored is where a new desk keeps it
 * (DEFAULT_PLACES: the monitor, keyboard, trackball and headphones on the
 * desk, the webcam and the second monitor in the drawer), so every desk
 * placed before this needs no migration. A record is not cleaned up when its
 * desk is deleted, as with the table skins: it is tiny, and a stale key is
 * inert.
 *
 * Anyone in the room may move a desk's items (Dorkmo 2026-12-20: "let any
 * user rearrange the desk items … this way any user can sit down and use the
 * computer and make a webcam call or chat, sort of like a internet cafe
 * vibe"). The room's owner may lock the drawer, which starts unlocked ("we
 * can allow the room owner to lock the drawers, but it should be unlocked by
 * default"): then only they take things out of it or put them in. The lock
 * is one more record in the map (`<desk id>|lock`); who is the owner is the
 * room editor's question (canEditRoom in practice), installed by main.ts with
 * setDeskOwnerCheck. As with every room-doc write today, an honest client
 * keeps to it; nothing in the doc enforces it.
 *
 * Which programs are on the desk's computer is here too (Dorkmo 2026-12-31:
 * "change when programs are installed and show up on the side bar? That way
 * a computer can be focused on what it is normally used for"): a record for
 * each program that was ever removed or added back (`<desk id>|app:<program>`),
 * so two changes at once never undo each other. A program with no record is
 * on the computer: the desks from before keep all of theirs, and a program
 * new to the game shows up by itself. The room's owner picks them, as with
 * the lock.
 *
 * Rebinds per join at the main.ts seam. Reads cross the peer trust boundary
 * and each place is shape-checked (parsePlace). Each record also carries when
 * it was written (`t`), so two items put on one spot at once are settled the
 * same way by every reader (settlePlaces).
 */

import * as Y from 'yjs';
import { DEFAULT_PLACES, DESK_ITEMS, ITEM_NAME, parsePlace, placeFits, settlePlaces, stackedOn, type DeskItem, type DeskPlace, type DeskPlaces } from './deskItems';

export type DeskGearPermission = { ok: true } | { ok: false; reason: string };

let boundDoc: Y.Doc | null = null;
let gearMap: Y.Map<unknown> | null = null;
let unobserve: (() => void) | null = null;
const listeners = new Set<() => void>();
/** Is this player the room's owner (who may lock the drawer)? Offline is
 *  your own room, as in the room editor. */
let ownerCheck: () => DeskGearPermission = () => ({ ok: true });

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

/** Called whenever any desk's items move, or its lock or programs change.
 *  Returns the unsubscribe. */
export function subscribeDeskGear(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Who owns the room, for the drawer's lock and the computer's programs
 *  (main.ts installs canEditRoom). */
export function setDeskOwnerCheck(predicate: () => DeskGearPermission): void {
  ownerCheck = predicate;
}

/** May this player lock and unlock the drawers (the room's owner)? */
export function mayLockDrawers(): DeskGearPermission {
  try {
    return ownerCheck();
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
 *  (settlePlaces: the item that loses stays on the desk where it can). */
export function readDeskPlaces(itemId: string): DeskPlaces {
  const { places, movedAt } = readWrittenPlaces(itemId);
  return settlePlaces(places, movedAt);
}

/** The places as written in the room's document (📠 or in that of another
 *  room), before settling, and when each was written. */
function readWrittenPlaces(itemId: string, map: Y.Map<unknown> | null = docAlive() ? gearMap : null): { places: DeskPlaces; movedAt: Partial<Record<DeskItem, number>> } {
  const out: DeskPlaces = { ...DEFAULT_PLACES };
  const movedAt: Partial<Record<DeskItem, number>> = {};
  if (!map || !itemId) return { places: out, movedAt };
  for (const kind of DESK_ITEMS) {
    const rec = map.get(deskGearKey(itemId, kind));
    if (typeof rec !== 'object' || rec === null) continue;
    const r = rec as { itemId?: unknown; item?: unknown; place?: unknown; t?: unknown };
    if (r.itemId !== itemId || r.item !== kind) continue;
    const place = parsePlace(r.place);
    // A place this item can't have (the monitor in the drawer) is ignored.
    if (!place || !placeFits(kind, place)) continue;
    out[kind] = place;
    movedAt[kind] = typeof r.t === 'number' && Number.isFinite(r.t) ? r.t : 0;
  }
  return { places: out, movedAt };
}

/** The map key of a desk's drawer lock. */
export function deskLockKey(itemId: string): string {
  return `${itemId}|lock`;
}

/** Has the room's owner locked this desk's drawer? Unlocked until they do. */
export function readDrawerLocked(itemId: string): boolean {
  if (!docAlive() || !itemId) return false;
  const rec = gearMap!.get(deskLockKey(itemId));
  if (typeof rec !== 'object' || rec === null) return false;
  const r = rec as { itemId?: unknown; locked?: unknown };
  return r.itemId === itemId && r.locked === true;
}

/** May this player take things out of the drawer and put them in: when it
 *  is unlocked, or when they own the room. */
export function mayUseDrawer(itemId: string): boolean {
  return !readDrawerLocked(itemId) || mayLockDrawers().ok;
}

/** Lock or unlock a desk's drawer: the room's owner only. Returns why not,
 *  or null when written. */
export function setDrawerLocked(itemId: string, locked: boolean): string | null {
  const perm = mayLockDrawers();
  if (!perm.ok) return 'ONLY THE ROOM\'S OWNER CAN LOCK THE DRAWER.';
  if (boundDoc === null) bindDeskGearDoc(new Y.Doc());
  if (!docAlive() || !itemId) return 'NOT IN A ROOM.';
  boundDoc!.transact(() => {
    gearMap!.set(deskLockKey(itemId), { itemId, locked, t: Date.now() });
  });
  return null;
}

/** The map key of one program on one desk's computer. */
export function deskProgramKey(itemId: string, program: string): string {
  return `${itemId}|app:${program}`;
}

/** Is this program on this desk's computer? It is until the room's owner removes it. */
export function readProgramInstalled(itemId: string, program: string): boolean {
  if (!docAlive() || !itemId) return true;
  const rec = gearMap!.get(deskProgramKey(itemId, program));
  if (typeof rec !== 'object' || rec === null) return true;
  const r = rec as { itemId?: unknown; app?: unknown; installed?: unknown };
  return !(r.itemId === itemId && r.app === program && r.installed === false);
}

/** May this player add and remove programs (the room's owner, as for the lock)? */
export function mayChangePrograms(): DeskGearPermission {
  return mayLockDrawers();
}

/** Add a program to a desk's computer or remove it: the room's owner only.
 *  Returns why not, or null when written. */
export function setProgramInstalled(itemId: string, program: string, installed: boolean): string | null {
  if (!mayChangePrograms().ok) return "ONLY THE ROOM'S OWNER CAN ADD AND REMOVE PROGRAMS.";
  if (boundDoc === null) bindDeskGearDoc(new Y.Doc());
  if (!docAlive() || !itemId) return 'NOT IN A ROOM.';
  if (readProgramInstalled(itemId, program) === installed) return null;
  boundDoc!.transact(() => {
    gearMap!.set(deskProgramKey(itemId, program), { itemId, app: program, installed, t: Date.now() });
  });
  return null;
}

/** 🖨 What a desk's printer was told to print last: when, ms, how long all of it takes, ms, and how many stacks of paper it is. */
export interface Printing { t: number; ms: number; sheets: number }
/** No longer than this at a time, ms. */
const MOST_PRINTING_MS = 60_000;
export const deskPrintKey = (itemId: string): string => `${itemId}|print`;
export function readPrinting(itemId: string): Printing | null {
  if (!docAlive() || !itemId) return null;
  const r = (gearMap!.get(deskPrintKey(itemId)) ?? {}) as Partial<Record<'itemId' | 't' | 'ms' | 'sheets', unknown>>;
  if (r.itemId !== itemId || !Number.isFinite(r.t) || !Number.isFinite(r.ms) || (r.ms as number) <= 0 || (r.ms as number) > MOST_PRINTING_MS) return null;
  return Number.isInteger(r.sheets) && (r.sheets as number) > 0 && (r.sheets as number) <= 20 ? { t: r.t as number, ms: r.ms as number, sheets: r.sheets as number } : null;
}
/** It begins to print now, for everybody in the room to see. What stopPrinting needs to know which that was. */
export function tellPrinting(itemId: string, ms: number, sheets: number, t = Date.now(), doc: Y.Doc | null = null): number {
  if (boundDoc === null) bindDeskGearDoc(new Y.Doc());
  if (itemId && (doc || docAlive())) (doc?.getMap<unknown>('deskGear') ?? gearMap!).set(deskPrintKey(itemId), { itemId, t, ms, sheets });
  return t;
}
/** 📠 The desks that have a printer on them for whoever looks at them, in this room or that of another doc. (This file can't ask whether such a desk is there: furniture.ts has its
 *  desk from crtDeskBuild.ts, and that reads from here. So faxHere.ts asks.) */
export function desksWithPrinter(doc: Y.Doc | null = docAlive() ? boundDoc : null): string[] {
  const map = doc?.getMap<unknown>('deskGear');
  return [...map?.entries() ?? []].flatMap(([key, value]) => {
    const { itemId, item } = (value ?? {}) as Partial<Record<'itemId' | 'item', unknown>>;
    if (item !== 'printer' || typeof itemId !== 'string' || key !== deskGearKey(itemId, item)) return [];
    const { places, movedAt } = readWrittenPlaces(itemId, map);
    return settlePlaces(places, movedAt).printer.at === 'desk' ? [itemId] : [];
  }).sort();
}
/** …and does no longer, unless somebody else has begun something on it since. */
export function stopPrinting(itemId: string, t: number): void {
  if (docAlive() && readPrinting(itemId)?.t === t) gearMap!.delete(deskPrintKey(itemId));
}

/** Is the webcam standing on this desk (its VIDEO CHAT can see you)? */
export function deskHasWebcam(itemId: string): boolean {
  return readDeskPlaces(itemId).webcam.at === 'desk';
}

/**
 * Move one item on one desk: anyone may, but only the owner takes things out
 * of a locked drawer or puts them in. Returns why not, or null when written.
 */
export function setDeskPlace(itemId: string, item: DeskItem, place: DeskPlace): string | null {
  if (!mayUseDrawer(itemId) && (place.at === 'drawer' || readDeskPlaces(itemId)[item].at === 'drawer')) {
    return 'THE DRAWER IS LOCKED.';
  }
  // Offline from the start (no node, no room joined): the desks keep their
  // items in a document of this visit's own, as the room editor works
  // offline. Joining a room binds the room's.
  if (boundDoc === null) bindDeskGearDoc(new Y.Doc());
  if (!docAlive() || !itemId) return 'NOT IN A ROOM.';
  const clean = parsePlace(place);
  if (!clean) return 'THAT IS NOT ON THE DESK.';
  if (!placeFits(item, clean)) return "IT DOESN'T GO THERE.";
  // Only a move that stays where it is put: every reader settles the written
  // places (a peer's move not seen here yet aside), and one that would at once
  // be settled somewhere else is refused rather than shown done. Nothing
  // else is written but the base below (next): the rest stay as they were put.
  const t = Date.now();
  const written = readWrittenPlaces(itemId);
  const shownNow = settlePlaces(written.places, written.movedAt);
  const same = (a: DeskPlace, b: DeskPlace) => JSON.stringify(a) === JSON.stringify(b);
  // A monitor with another on top moves only once that one is off: one put
  // there by another player while this one was in hand stops the drop too.
  const top = stackedOn(shownNow, item);
  if (top && !same(shownNow[item], clean)) return `TAKE ${ITEM_NAME[top]} OFF THE TOP FIRST.`;
  const places: DeskPlaces = { ...written.places, [item]: clean };
  const movedAt = { ...written.movedAt, [item]: t };
  // Onto a monitor shown somewhere other than where it was put (it came down
  // off a stack, or lost its spot when two players put things down at once):
  // it is put down where it stands first, as the player sees it and as if
  // they had moved it there, so the new one stands where it was put on it.
  let pin: DeskPlace | null = null;
  if (clean.at === 'on') {
    const shown = shownNow[clean.on];
    const at = shown.at === 'desk' ? parsePlace(shown) : null;
    if (at && !same(written.places[clean.on], at)) {
      pin = at;
      places[clean.on] = pin;
      movedAt[clean.on] = t;
    }
  }
  const after = settlePlaces(places, movedAt);
  if (!same(after[item], clean) || (pin && clean.at === 'on' && !same(after[clean.on], pin))) return "IT WON'T STAY THERE.";
  boundDoc!.transact(() => {
    if (pin && clean.at === 'on') gearMap!.set(deskGearKey(itemId, clean.on), { itemId, item: clean.on, place: pin, t });
    gearMap!.set(deskGearKey(itemId, item), { itemId, item, place: clean, t });
  });
  return null;
}

/** Tests: forget the doc, the owner check and the listeners. */
export function resetDeskGearForTest(): void {
  unobserve?.();
  unobserve = null;
  boundDoc = null;
  gearMap = null;
  listeners.clear();
  ownerCheck = () => ({ ok: true });
}
