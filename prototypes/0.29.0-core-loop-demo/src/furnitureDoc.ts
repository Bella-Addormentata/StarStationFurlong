/**
 * 🪑 Furniture layout sync (issue #60 E4)
 *
 * The room's PLACED furniture layout lives in a room-doc `furniture` Y.Map,
 * keyed by furniture item id, so a joiner sees the host's arrangement on entry
 * and the owner's live edits (move / remove / DEV-spawn) propagate to everyone.
 * Before E4 the layout was a code-defined constant instantiated identically on
 * every client with edits kept local — a joiner always saw the default room.
 *
 * Ownership: edit mode is owner-gated, so only the room owner WRITES here. Any
 * value READ is still treated as untrusted (a peer could write junk) and
 * shape-checked by isFurnitureRecord before it drives the world.
 *
 * Rebinds per join exactly like players / games / roomInfo (main.ts T0 seam):
 * bindFurnitureDoc attaches to the FRESH doc and re-notifies subscribers, and
 * the previous doc's observers die with its doc.destroy() on leaveRoom.
 *
 * The removed-item personal inventory (roomInventory.ts) stays LOCAL — it is a
 * private stash, not shared room truth; only what is PLACED is synced here.
 */

import * as Y from 'yjs';
import { clonesCost } from './cloneCost';
import { isPlane } from './crates';
import { placeNow, withMeasure } from './floorPlanDoc';
import { DEFAULT_LOBBY_FURNITURE, FURNITURE_DEFS } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { pieceNow } from './moduleLength';
import { settleBays } from './racks';
import { isVat } from './water';
import { notePools } from './waterDoc';

/** Serializable placement — one per furniture item id. Plain JSON (no nested
 *  Y types), the same discipline as the players/games maps. */
export interface FurnitureRecord {
  kind: FurnitureKind;
  x: number;
  z: number;
  rot: Rot;
  /** false for fixed room structure (the wall computer). */
  movable: boolean;
  /** 🛰️ Hull stacking (hull.ts): id of the exterior item this one is mounted
   *  on. Absent ⇒ wall/interior. Plain string — LWW rides it like the rest. */
  mountParent?: string;
  /** 🏬 The bay of a rack that a crate stands in (racks.ts bayOf). */
  bay?: string;
}

let boundDoc: Y.Doc | null = null;
let furnitureMap: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  // Copy: a listener may unsubscribe mid-notify. Isolate: this runs inside the
  // Yjs observe callback — one throwing reconcile must not kill the others or
  // Yjs's transaction cleanup (same guard as gamesDoc).
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[furniture] listener threw during doc notify:', err);
    }
  }
}

/** Items the bound layout held until a change removed them, and those of
 *  them this page's own change removed. An item written over by one of
 *  another kind, or by what is no record, is removed as one deleted is: what
 *  stood under the id stands there no more (World.reconcileFurniture takes it
 *  down, and builds what the layout holds there now). */
let removedIds = new Set<string>();
let removedLocallyIds = new Set<string>();

/** Whether a change of a key took the item `was` out: the key holds a record
 *  of another kind now, or none. (What was no record was no item.) */
function tookOut(was: unknown, now: unknown): boolean {
  return isFurnitureRecord(was) && !(isFurnitureRecord(now) && now.kind === was.kind);
}

export function bindFurnitureDoc(doc: Y.Doc): void {
  boundDoc = doc;
  const map = doc.getMap('furniture');
  furnitureMap = map;
  removedIds = new Set();
  removedLocallyIds = new Set();
  const removedHere = removedIds;
  const removedLocally = removedLocallyIds;
  map.observe((event) => {
    event.changes.keys.forEach((change, id) => {
      const gone = change.action === 'delete' || (change.action === 'update' && tookOut(change.oldValue, map.get(id)));
      if (gone) removedHere.add(id);
      else removedHere.delete(id);
      if (gone && event.transaction.local) removedLocally.add(id);
      else removedLocally.delete(id);
    });
    notify();
  });
  notify(); // reconcile from the fresh doc (mirror of rebuildChatLog / bindGamesDoc)
}

/** Whether the bound room's layout held `id` and a change took it out (it
 *  deleted the record, or wrote one of another kind or junk over it), as
 *  opposed to an item of the room this page left, which the doc it joined
 *  never had (World.reconcileFurniture tells the two apart). */
export function layoutRemoved(id: string): boolean {
  return removedIds.has(id);
}

/** Whether that change was this page's own (a room template it applied, a
 *  doubled batch it cleared), not one it heard from another page. */
export function layoutRemovedHere(id: string): boolean {
  return removedLocallyIds.has(id);
}

/** Whether the item a page shows under an id stays: `records`
 *  (readAllFurniture) has a record under the id, and of the item's kind, or
 *  of another kind that no change of the bound layout wrote over the item
 *  (layoutRemoved). With no record the item goes. With one of another kind
 *  that a change this page heard or made put there, it goes as an item
 *  removed, and what the layout holds under the id is built in its place
 *  (World.reconcileFurniture: a page that came in while a sofa lay under a
 *  table's id shows the table once the table is put back). An item the page
 *  brought from the room it left stays as it was where the room it joined
 *  holds another kind under the id, as it always did: nothing here took it
 *  out, and its teardown would write to what the item that stands here keeps
 *  in the doc (a table's state and bets). No tool of a room writes one id
 *  for two kinds (ids carry the kind), so only a crafted record meets one.
 *  Where the item stands is not asked: a move keeps it. */
export function layoutKeeps(item: { id: string; kind: FurnitureKind }, records: ReadonlyMap<string, FurnitureRecord>): boolean {
  const record = records.get(item.id);
  return record !== undefined && (record.kind === item.kind || !removedIds.has(item.id));
}

export function subscribeFurniture(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the bound doc is usable (leaveRoom destroys the previous doc). */
function docAlive(): boolean {
  return (
    boundDoc !== null &&
    !(boundDoc as { isDestroyed?: boolean }).isDestroyed &&
    furnitureMap !== null
  );
}

const ROT_VALUES: readonly number[] = [0, 1, 2, 3];

/** Shape guard (doc reads cross a trust boundary — see module header). */
export function isFurnitureRecord(value: unknown): value is FurnitureRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<FurnitureRecord>;
  return (
    typeof r.kind === 'string' &&
    Object.prototype.hasOwnProperty.call(FURNITURE_DEFS, r.kind) &&
    Number.isFinite(r.x) &&
    Number.isFinite(r.z) &&
    ROT_VALUES.includes(r.rot as number) &&
    typeof r.movable === 'boolean' &&
    (r.mountParent === undefined || typeof r.mountParent === 'string')
    // (🏬 With whatever `bay` says it is one: settleBays goes by that only where it can.)
  );
}

/** Kinds whose movability is KIND-DERIVED, overriding the stored record flag.
 *  Migration seam (owner request, floor-plan work): rooms seeded before the
 *  fireplace became movable carry `movable: false` in their doc forever —
 *  the override frees them without touching stored data. */
const MOVABLE_KIND_OVERRIDE: Partial<Record<FurnitureKind, boolean>> = {
  'fireplace-wall': true,
  // Owner request (2026-07-18): the bar (stools ride along — they are part
  // of the build) moves and stows like everything else now.
  'bar-corner': true,
  // Owner request (2026-07-20): the pool + hot tub are movable/removable
  // furniture now — corrects any room doc still holding the old movable:false.
  'lazy-pool': true,
  'hot-tub': true,
  // 🖥️ Owner request: the room terminal is selectable + movable in edit mode
  // (wall-snapped — snapInteriorWall). Every room seeded before this shipped
  // holds `movable: false` for it, and without the override those rooms could
  // never move theirs. Movable ≠ removable: editMode.removeSelected still
  // refuses, because this panel is the only way back into EDIT ROOM.
  'wall-computer': true,
};

/** ✈️ A paper plane (planesHere.ts) is written down as the sack that it is as far as the records go, and its id says the
 *  rest. An older version of the game doesn't know its kind: it would take every one out of the room again that nobody
 *  signed (roomChangesDoc.ts), for everybody. */
const asWritten = (kind: FurnitureKind): FurnitureKind => (kind === 'paper-plane' ? 'gift-sack' : kind);
const asItIs = (id: string, piece: FurnitureRecord): FurnitureRecord => (piece.kind === 'gift-sack' && isPlane(id) ? { ...piece, kind: 'paper-plane' } : piece);

/** Snapshot the whole layout as id → validated record (malformed entries are
 *  skipped, not fatal — a bad peer write degrades to "that item is absent").
 *  🏬 A crate in a rack is where that is, and says `bay` only if there is one. */
export const readAllFurniture = (): Map<string, FurnitureRecord> => (docAlive() ? layoutIn(boundDoc!) : new Map());

/** The same of any room's doc. */
export function layoutIn(doc: Y.Doc): Map<string, FurnitureRecord> {
  const out = new Map<string, FurnitureRecord>();
  for (const [id, value] of doc.getMap('furniture').entries()) if (isFurnitureRecord(value)) out.set(id, asItIs(id, pieceOf(doc, value)));
  settleBays(out);
  return out;
}
/** One of them, as it is read (but for the rack that it may be in). */
export function pieceOf(doc: Y.Doc, value: FurnitureRecord): FurnitureRecord {
  const place = placeNow(doc, value, pieceNow);
  const override = MOVABLE_KIND_OVERRIDE[value.kind];
  return override === undefined ? place : { ...place, movable: override };
}

/** 🔧 The checked record placed under `id` in `doc`'s layout, or null. It
 *  reads the doc it is given, not the bound one: a reader bound to the same
 *  room doc (robotDoc's crews) sees the layout of that same moment. (🏬 A crate
 *  is where it was put down, whatever became of the rack that it says.) */
export function placedFurnitureIn(doc: Y.Doc, id: string): FurnitureRecord | null {
  const value = doc.getMap('furniture').get(id);
  return isFurnitureRecord(value) ? asItIs(id, placeNow(doc, value, pieceNow)) : null;
}

/** Is there such a piece in this room? (Without going through all that there is.) */
export const hasPiece = (id: string): boolean => docAlive() && placedFurnitureIn(boundDoc!, id) !== null;

/** Number of entries currently in the map (0 ⇒ unseeded — keep local defaults). */
export function furnitureDocSize(): number {
  return docAlive() ? furnitureMap!.size : 0;
}

function toRecord(item: FurnitureItem): FurnitureRecord {
  const rec: FurnitureRecord = {
    kind: asWritten(item.kind), x: item.pos.x, z: item.pos.z, rot: item.rot, movable: item.movable,
  };
  if (item.mountParent !== undefined) rec.mountParent = item.mountParent;
  if (item.bay !== undefined) rec.bay = item.bay;
  return withMeasure(boundDoc!, rec);
}

/** Everything in the layout by id, whatever place it is in. */
function kindsNow(): Map<string, FurnitureKind> {
  return new Map([...furnitureMap!].flatMap(([id, value]) => (isFurnitureRecord(value) ? [[id, value.kind] as const] : [])));
}

/** Change the layout, in one transaction, and note the pools that came or went
 *  with it: a new one is empty (waterDoc.ts). For a piece that was there before
 *  and still is, who picked it up or set it down last is written once more
 *  (movesDoc.ts): of two changes that did not hear of each other the same one
 *  has the last word in both maps then. */
function changeLayout(change: (map: Y.Map<unknown>) => void): void {
  if (!docAlive()) return;
  boundDoc!.transact((made) => {
    const before = kindsNow();
    change(furnitureMap!);
    const changed = made.changed as ReadonlyMap<unknown, ReadonlySet<string | null>>;
    const written = [...(changed.get(furnitureMap) ?? [])].filter((id) => id !== null);
    const now = kindsNow();
    notePools(boundDoc!, before, now, written);
    const moves = boundDoc!.getMap('moves');
    const noted = changed.get(moves);
    for (const id of written) if (before.has(id) && now.has(id) && !noted?.has(id)) moves.set(id, moves.get(id) ?? '');
  });
}

/** Publish one item's placement (spawn / move). Owner-only in practice. */
export function writeFurnitureItem(item: FurnitureItem): void {
  changeLayout((map) => map.set(item.id, toRecord(item)));
}

/** Remove one item from the shared layout (edit-mode ✕ REMOVE). */
export function deleteFurnitureItem(id: string): void {
  changeLayout((map) => map.delete(id));
}

/** Remove several items in ONE transaction (a losing + ADD batch, see
 *  roomTemplates.reconcileConcurrentAdds) — one reconcile, not one per item. */
export function deleteFurnitureItems(ids: readonly string[]): void {
  if (ids.length === 0) return;
  changeLayout((map) => {
    for (const id of ids) map.delete(id);
  });
}

/** ✍️ What stands under these ids is this again, null for nothing (roomChangesDoc.ts). */
export function changePieces(doc: Y.Doc, pieces: ReadonlyMap<string, unknown>): void {
  if (doc !== boundDoc) return;
  changeLayout((map) => {
    for (const [id, value] of pieces) {
      if (value === null) map.delete(id);
      else map.set(id, value);
    }
  });
}

/**
 * Owner-only seed: on the first claim of a room, publish the current (default)
 * layout so joiners converge to it. Idempotent — a no-op once the map has any
 * entry, so re-entering an already-seeded room never clobbers live edits.
 */
export function seedFurnitureDefaults(): void {
  if (!docAlive() || furnitureMap!.size > 0) return;
  boundDoc!.transact(() => {
    // The frozen manifest — NOT the live FURNITURE array, which mirrors the
    // room you came from (see DEFAULT_LOBBY_FURNITURE).
    for (const item of DEFAULT_LOBBY_FURNITURE.filter(isGiven)) {
      furnitureMap!.set(item.id, toRecord(item));
    }
  });
}

/** 🧬 Does a room get this piece of the default layout for nothing? From the day on that
 *  clones take anything it gets no clone vat: its robots build one (vatJob.ts). One that
 *  it has is its own. */
const isGiven = ({ id, kind }: FurnitureItem): boolean => !isVat(kind) || !clonesCost() || furnitureMap!.has(id);

/**
 * 🏗️ Room templates (dev tool): atomically REPLACE the whole room layout with
 * `items` — clear every existing record then place the template — in ONE
 * transaction, so the furniture reconcile rebuilds the room exactly once (no
 * per-item thrash) and every peer converges to the same layout. Owner-only in
 * practice, like the other writers.
 */
/**
 * ➕ ADD items to the room, keeping everything already in it.
 *
 * The additive sibling of replaceAllFurniture, and the one a template set
 * should normally use: a room's structure is fixed once it is built, so what
 * people actually do is put things IN the room they have, not swap the room
 * for a different one. Ids are made unique against what is already there, so
 * adding the same set twice gives two of everything rather than silently
 * overwriting the first. Returns the ids written.
 */
/** 🏷️ A tag no OTHER peer mints: the bound doc's Yjs client id (random per
 *  doc instance), for ids written by several peers into one map. addFurniture
 *  de-duplicates only against the local map — two peers adding the same set
 *  at once otherwise pick identical ids and the map's per-key LWW keeps one
 *  of each pair (Copilot review, PR #169). '' with no doc bound. */
export function peerIdTag(): string {
  return boundDoc ? boundDoc.clientID.toString(36) : '';
}

export function addFurniture(items: FurnitureItem[]): string[] {
  if (!docAlive()) return [];
  const taken = new Set(furnitureMap!.keys());
  const written: string[] = [];
  changeLayout((map) => {
    for (const item of items) {
      let id = item.id;
      for (let n = 2; taken.has(id); n++) id = `${item.id}-${n}`;
      taken.add(id);
      written.push(id);
      map.set(id, toRecord({ ...item, id }));
    }
  });
  return written;
}

export function replaceAllFurniture(items: FurnitureItem[]): void {
  changeLayout((map) => {
    for (const id of [...map.keys()]) map.delete(id);
    for (const item of items) map.set(item.id, toRecord(item));
  });
}

// The pristine default layout lives in furniture.ts as DEFAULT_LOBBY_FURNITURE
// (one frozen snapshot for every reader — the migration below, the new-room
// seed above, and the Grand Lobby template — rather than a private copy here
// and a live alias elsewhere).

/**
 * 🛋️ One-time floor-plan migration (owner request: nothing parked in front
 * of the paired doors): UPSERT every default item — snap the ones present in
 * the doc back to the current default arrangement AND add the ones missing
 * entirely (rooms seeded before newer defaults existed never received them:
 * the owner's lobby predated the clone vat, so the fox's spawn tube was
 * absent). Caller gates it with a roomInfo marker so it runs ONCE per room;
 * user-spawned items (unique ids) are untouched, and retired defaults are
 * purged separately right after (main.ts). Not the wall computer: the room may
 * have one under another id, and one without gets it from settleRoomPanels.
 */
export function migrateDefaultLayout(): void {
  if (!docAlive()) return;
  boundDoc!.transact(() => {
    for (const item of DEFAULT_LOBBY_FURNITURE.filter(isGiven)) {
      if (item.kind !== 'wall-computer') furnitureMap!.set(item.id, toRecord(item));
    }
  });
}

/** Default poses from BEFORE #165 grew the clone vat to 2×2 — the only poses
 *  relocateLegacyDefaultVat moves anything from. */
const LEGACY_VAT_POSE = { x: -4.7, z: -4.9, rot: 0 };
const LEGACY_CORNER_TREE_POSE = { x: -5.3, z: -5.3, rot: 0 };

/**
 * 🧬 One-time #165 migration: the clone vat is a 2×2 tank centred on the NW
 * corner square now. A room whose DEFAULT vat still sits at the old 1×1
 * default pose gets it moved to the new default, and the corner cherry tree
 * the bigger tank would swallow moves to its new default too — but only
 * while the tree is still at ITS old default and the vat now fills that
 * corner. Anything the owner moved, and DEV-spawned vats (unique ids), keep
 * their spot. Caller marker-gates it (main.ts), like migrateDefaultLayout.
 */
export function relocateLegacyDefaultVat(): void {
  if (!docAlive()) return;
  const vat = DEFAULT_LOBBY_FURNITURE.find((item) => item.id === 'clone-vat');
  const tree = DEFAULT_LOBBY_FURNITURE.find((item) => item.id === 'cherry-tree-back-left');
  if (!vat || !tree) return;
  const isAt = (id: string, pose: { x: number; z: number; rot: number }) => {
    const rec = furnitureMap!.get(id);
    return (
      isFurnitureRecord(rec) &&
      rec.x === pose.x &&
      rec.z === pose.z &&
      rec.rot === pose.rot
    );
  };
  boundDoc!.transact(() => {
    if (isAt(vat.id, LEGACY_VAT_POSE)) {
      furnitureMap!.set(vat.id, toRecord(vat));
    }
    if (
      isAt(vat.id, { x: vat.pos.x, z: vat.pos.z, rot: vat.rot }) &&
      isAt(tree.id, LEGACY_CORNER_TREE_POSE)
    ) {
      furnitureMap!.set(tree.id, toRecord(tree));
    }
  });
}
