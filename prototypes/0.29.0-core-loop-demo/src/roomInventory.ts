/**
 * Room furniture inventory — issue #53 (remove furniture → inventory → re-place).
 *
 * A lightweight per-room list of furniture KINDS removed from the room in
 * edit mode, waiting to be re-placed. Deliberately NOT the storage trunk's
 * slots: those are 8 for tools + 4 for outfits, keyed to the ITEM_DEFS
 * catalogue (items.ts: hand-held items with icons and flavor text) —
 * furniture is a different shape entirely (an unbounded list of
 * FurnitureKind entries, no slot layout, no catalogue ids), so squeezing it
 * into the trunk's 12 slots would be dishonest. It gets its own store
 * instead (per-room localStorage key, defensive parsing, best-effort
 * writes).
 *
 * localStorage `ssf-room-inventory:<roomId>` — one key per room. LOCAL ONLY until E4 furniture
 * sync, with one honest quirk to note: the ROOM LAYOUT resets on reload
 * (FURNITURE is code-defined until E4 persistence) while this inventory
 * persists, so removing a BUILT-IN piece and reloading yields both the piece
 * (back at its default spot) and the inventory entry. E4's persisted layout
 * is what retires that duplication; documenting beats pretending.
 *
 * Every mutation fires a `ssf-room-inventory-changed` window CustomEvent so
 * live UIs (the DEV menu's INVENTORY section) can refresh without polling —
 * and without this module knowing any consumer exists.
 */

import { FURNITURE_DEFS } from './furniture';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { getDefaultRoomId } from './identity';

export interface RoomInventoryEntry {
  kind: FurnitureKind;
  /** Epoch ms when the piece was stowed (display/ordering only). */
  storedAt: number;
  /** What it was called, for one of those that KEEPS says. */
  id?: string;
  /** 🔌 A charging dock whose own robot isn't at it, if it ever had one: it brings none along as it
   *  comes back (robotDoc.ts leaveDockEmpty). */
  empty?: boolean;
}

/** 🧰 What is in a trunk goes by what that is called (trunksHere.ts), 📚 what is on a bookshelf, too, and 🗄️ what is in the
 *  drawers under a bunk bed by what the bed is (drawersHere.ts). It is there again as the piece
 *  comes back, if that is called the same then. (A table or a board that comes back is a new
 *  one, without what was on it.) */
const KEEPS: ReadonlySet<FurnitureKind> = new Set(['bunk-bed', 'storage-trunk', 'bookshelf']);

/** Fired on every add/take so open UIs can refresh (detail: { roomId }). */
export const ROOM_INVENTORY_EVENT = 'ssf-room-inventory-changed';

/** One key per room. */
export function roomInventoryKey(roomId: string): string {
  return `ssf-room-inventory:${roomId}`;
}

/**
 * Stable room id for per-room local state — the same window-global reader as
 * World.activeRoomId / devMenu.activeRoomId (main.ts publishes the bootstrap
 * roomId on join; getDefaultRoomId() is the per-install default fallback).
 */
export function activeRoomId(): string {
  const id = (window as unknown as { __ssfRoomId?: string }).__ssfRoomId;
  return typeof id === 'string' && id.length > 0 ? id : getDefaultRoomId();
}

/**
 * Load a room's furniture inventory. Unknown kinds are dropped (a catalogue
 * rename can never wedge the UI — same rule as items.ts asThings) and malformed
 * payloads collapse to empty. try/catch throughout: localStorage throws in
 * some privacy modes and stowage must never take the app down.
 */
export function loadRoomInventory(roomId: string): RoomInventoryEntry[] {
  try {
    const raw = localStorage.getItem(roomInventoryKey(roomId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: RoomInventoryEntry[] = [];
    for (const e of parsed) {
      const kind = (e as Partial<RoomInventoryEntry>)?.kind;
      if (typeof kind !== 'string' || !(kind in FURNITURE_DEFS)) continue;
      const { storedAt, id, empty } = e as Partial<RoomInventoryEntry>;
      entries.push({
        kind: kind as FurnitureKind,
        storedAt: typeof storedAt === 'number' ? storedAt : 0,
        ...(typeof id === 'string' && id !== '' && { id }),
        ...(empty === true && { empty }),
      });
    }
    return entries;
  } catch {
    return [];
  }
}

function saveRoomInventory(roomId: string, entries: RoomInventoryEntry[]): void {
  try {
    localStorage.setItem(roomInventoryKey(roomId), JSON.stringify(entries));
  } catch {
    /* local stowage is best-effort */
  }
  window.dispatchEvent(new CustomEvent(ROOM_INVENTORY_EVENT, { detail: { roomId } }));
}

/** Append a removed piece to the room inventory (edit mode's ✕ REMOVE). */
export function addToRoomInventory(roomId: string, { kind, id }: Pick<FurnitureItem, 'kind' | 'id'>, empty = false): void {
  const entries = loadRoomInventory(roomId);
  entries.push({ kind, storedAt: Date.now(), ...(KEEPS.has(kind) && { id }), ...(empty && { empty }) });
  saveRoomInventory(roomId, entries);
}

/**
 * Pop the entry at `index` — but only if it still holds `kind`, guarding a
 * stale UI row against a list that changed underneath it (another tab, or a
 * remove landing while the panel was open). Returns the entry, or null when
 * the row was stale.
 */
export function takeFromRoomInventory(
  roomId: string,
  index: number,
  kind: FurnitureKind,
): RoomInventoryEntry | null {
  const entries = loadRoomInventory(roomId);
  // Number.isInteger also rejects NaN, which slips past both < comparisons.
  if (!Number.isInteger(index) || index < 0 || index >= entries.length || entries[index].kind !== kind) {
    return null;
  }
  const [entry] = entries.splice(index, 1);
  saveRoomInventory(roomId, entries);
  return entry;
}
