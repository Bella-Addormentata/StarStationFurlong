/**
 * 🗺️ Station atlas — every module THIS CLIENT has seen (#62 P5 findings)
 *
 * The exterior view can only render what it knows, and the client holds ONE
 * room doc at a time — so the atlas accumulates knowledge by VISITATION
 * (the visitation-gossip pattern applied to topology): every room you join
 * contributes its identity (roomId, name, your pass/ledger seed for it when
 * known) and its DOOR RECORDS (address + chain geometry per door) to a local
 * store. Walk the octagon once and your atlas holds all eight modules; the
 * exterior then renders the WHOLE known station, and clicking a module from
 * space fills an open keypad's address box (the owner's close-the-ring flow).
 *
 * LOCAL, per-install (localStorage) — a personal map of where you've been.
 *
 * 🛰️ SHARED station atlas (owner request 2026-07-19): the room doc ALSO
 * carries an `atlas` map, two-way merged with the local store — every client
 * writes what it knows UP and merges what the doc knows DOWN, so each room's
 * doc converges toward the whole station's layout (the visitation-gossip
 * pattern applied to topology). A visiting ship that joins ANY room of the
 * station downloads the full map with the doc sync and renders the entire
 * station from space BEFORE docking anywhere.
 *
 * CREDENTIAL RULE — layout is public, admission is not: gossip carries
 * GEOMETRY AND NAMES ONLY. Seeds (passes) never travel between docs, with
 * one exception: a doc's OWN-ROOM entry may carry its seed and door seeds —
 * the same doc already exposes them via doorsDoc, so nothing new leaks —
 * and the top-level seed rides only while the room's passage policy is
 * public. Locally-earned seeds are never erased by seedless shared entries.
 */

import * as Y from 'yjs';
import type { DoorId } from './doors';
import type { ConnectorSegment, TubeAnchor } from './adapter';
import { isRoomDims, readRoomDims, type RoomDims } from './floorPlanDoc';
import type { DoorWall } from './doorLayoutDoc';
import { normalizeWall } from './doorLayoutDoc';
import { isAcceptableDoorKey } from './doorsDoc';
import { isDockChain, projectionPoseForDoor, projectionPoseFromWall } from './adapter';
import { halfAlongWall, moduleHalves } from './doorMatch';
import { poseFootprint } from './isoSurroundings';
import { CUPOLA_WALLS, type CupolaWall } from './cupola';
import { SURFACES } from './hullSection';
import { cleanPanels, type HullPanel } from './hullPanel';
import { cleanTanks, type HullTank } from './hullTank';
import { cleanNews, type BuildNews } from './moduleBuildNews';
import { cleanHoses, laterHoses, type HoseWord } from './hoseLine';
import { playersToTell } from './air';
import { cleanWord, laterWord, type GasWord } from './gasWords';
import { cleanPower, laterPower, type PowerNews } from './power';
import { seedWithoutCards } from './network/roomCap';

export interface AtlasDoor {
  /** The far room's SEED LINK (from the door record) — also the click-to-
   *  connect payload. */
  targetSeed: string;
  /** Far room id parsed from the seed link (graph key), '' if unparseable. */
  targetRoomId: string;
  segments?: ConnectorSegment[];
  /** May name a free `d:` door in the far room. */
  farDoor?: string;
  /** The far door's WALL (from the pairing record) — orients the far module. */
  farWall?: DoorWall;
  /** The far door's along-wall centre — shifts the far module sideways. */
  farLateral?: number;
  /** 🏗️ The far module's size as robots built it (doorsDoc `farDims`), for as
   *  long as nobody has been inside to say (dimsBehind). */
  farDims?: RoomDims;
  farYawDeg?: 0 | 45;
  /** 🧭 This door's OWN physical pose, harvested live by a client standing in
   *  the room that owns it. What lets everyone ELSE compose the station graph
   *  through this room: a hop used to pose a neighbour's door from the CURRENT
   *  room's snapshot, which was only ever right by coincidence. */
  wall?: DoorWall;
  lateral?: number;
  /** ⚓ A TRANSIENT berth (doorsDoc `transient`, #67 D2): a visiting ship's
   *  DOCK, not station structure. The exterior still draws the docked ship,
   *  but station grouping (atlasComponents) skips the edge — the station-side
   *  record can outlive the ship's departure (the dock never sees it leave),
   *  and a ship must not join, or bridge, the stations it calls at.
   *  Three states: true / false are KNOWN (a harvest, or gossip from a client
   *  that knows the flag); absent is UNKNOWN — gossip from an older client,
   *  which never sends it. Grouping asks isBerthDoor, which also counts any
   *  DOCK chain whatever this says (a dock is always transient); an unknown
   *  gangway groups like structure, as before. */
  transient?: boolean;
}

export interface AtlasEntry {
  roomId: string;
  name: string;
  /** A seed link that reaches THIS room, when we hold one (ledger/passes). */
  seed?: string;
  /** 🛑📐 #80: the room's tile dimensions, learned while we were IN it — lets
   *  the exterior view render each module at its TRUE size. Absent for rooms we
   *  only know as neighbours (stub entries) → the renderer falls back. */
  dims?: { cols: number; rows: number };
  /** 🔭 The module's cupola end walls (floorPlanDoc readCupolaWalls), learned
   *  while we were in it, so the atlas maps draw them (issue 219). Empty:
   *  known to have none; absent: not known (an older client's gossip, or a
   *  room never harvested), drawn plain. */
  cupola?: CupolaWall[];
  /** 🛢️ The fuel tanks on its outside (exteriorDoc.ts), for its hull wherever
   *  that is drawn (platedHull.ts), and for what they are in the way of. Empty:
   *  none; absent: not known. */
  tanks?: HullTank[];
  /** ☀️ The solar panels there, likewise. */
  panels?: HullPanel[];
  /** 🏗️ The modules being built at its doors (moduleBuildNews.ts), for the
   *  BUILD app elsewhere on the station. Empty: none; absent: not known. */
  builds?: BuildNews[];
  /** 🪢 The hoses on its ports, and those that were taken off last (hoseLine.ts), as far as we know. */
  hoses?: HoseWord[];
  /** ⚡ What the module uses and makes of power, and which of its docks have
   *  their shore power off (power.ts). Absent: not known. */
  power?: PowerNews;
  /** 🔋🌫️ The last word on the hydrogen in its tanks, and on the CO₂ (gasWords.ts).
   *  Absent: none yet. */
  hydrogen?: GasWord;
  co2?: GasWord;
  /** ⛏️ The last word on whether the module is parked among the rocks
   *  (stations.ts stationAmongRocks). Absent: nobody ever said it was. */
  rocks?: RocksWord;
  /** Keyed by DOOR ID — cardinal or free `d:`. */
  doors: Record<string, AtlasDoor>;
  /** ⚓🚦 The room's DOCK PORTS with their gate numbers, by door id — free
   *  or docked (a free port has no door record, so `doors` cannot say). Layout,
   *  not admission: public like the rest (credential rule above). Absent when
   *  unknown (an older client's gossip, a room never harvested, or one with
   *  a port not numbered yet: gatesUnknown). */
  gates?: Record<string, number>;
  /** ⚓🚦 Who may dock at each gate, by door id — only gates not open to all
   *  (closed, pass holders, or reserved for one ship's room). */
  gateAccess?: Record<string, AtlasGateAccess>;
  /** 🗺️ Who owns the module (roomInfo.owner), the name they go by there and
   *  their identity key, read while standing in it (#192: the holotable's
   *  station atlas shows a module's owner). Public like the room's name; the
   *  name is the players map's display name, peer-written and unverified, so
   *  it is a label only, and the key is public too (a players entry's keyB64).
   *  null: known to have no verifiable owner (none set, or the legacy
   *  marker); absent: not known. */
  owner?: AtlasOwner | null;
  /** 🔧 When the module was taken apart (#192, disassembly.ts): it is off
   *  the station and out of every map. The entry stays, doorless, as a
   *  tombstone so older gossip about the module can't bring it back; the
   *  maps never see it (readAtlas leaves it out, with every door still
   *  naming it). A harvest from inside the room rebuilds the entry without
   *  it: someone standing in the module is first-hand proof it is there. */
  dismantledAt?: number;
  /** 🔧 This install took the module apart (dismantleInAtlas): its own
   *  first-hand tombstone, which writeAtlas keeps however many others the
   *  pool holds, so older gossip can never bring back a module this install
   *  took apart. Never published (the push names each field it sends) nor
   *  read from gossip (the pull rebuilds entries), and a copy that brings
   *  the module back drops it with the tombstone. */
  dismantledHere?: true;
  /** 🔧 The tombstone this live copy brought the module back from (its
   *  dismantledAt): someone stood inside the module after it was taken
   *  apart, first-hand proof it is there. That tombstone gives way to this
   *  copy wherever the two meet, whatever their stamps (one stamped up to
   *  six hours ahead, or tied with the revival at that ceiling, would
   *  otherwise take the module back); a later one, from taking it apart
   *  again, is ranked by stamp as usual. Published with the copy. */
  revives?: number;
  /** ⚓🚦 The room has a dock port with no gate number yet (fitted before
   *  gates), so its gates are not known: `gates` is absent, and neither an
   *  older copy's list nor a peer's silence brings one back. Cleared by the
   *  next harvest or newer copy that lists them. */
  gatesUnknown?: true;
  /** GOSSIP freshness — derived from peers (`SharedAtlasEntry.updatedAt`).
   *  Use it to arbitrate MERGES and nothing else. It is peer-settable, so any
   *  ranking that decides what the player KEEPS or SEES must not read it:
   *  sorting a capped list by this hands a peer control of which of your own
   *  rooms survive the cap or reach the screen (#144). Use
   *  `compareAtlasRecency` for every such ordering. */
  lastSeen: number;
  /** LOCAL recency — when THIS install last had first-hand contact with the
   *  room (a visit, or first learning of it). No peer can set it, which is what
   *  makes it safe for eviction ordering. Optional: entries persisted before
   *  this field existed fall back to `lastSeen` in writeAtlas. */
  localSeenAt?: number;
  /** 🛰️ Set by seedAtlasDefaults: this entry's geometry came from the build's
   *  bundled default station, not from anything this install observed. It is
   *  what pushAtlasToDoc refuses to publish. Dropped the moment a harvest or a
   *  gossip pull rebuilds the entry — both construct it afresh. */
  bundled?: true;
}

/** ⛏️ Where a module is parked among the rocks (outpost.ts), as somebody aboard last found it. */
export interface RocksWord {
  /** The location id of that place (stations.ts siteAt), or null: it is there no longer. */
  site: string | null;
  /** In ms, like PowerNews.at. */
  at: number;
}

/** 🗺️ A module's owner as the atlas carries it (AtlasEntry.owner). */
export interface AtlasOwner {
  /** The roomInfo.owner value: a player id (or a legacy marker). */
  id: string;
  /** Their display name in that room's players map, when it was known. */
  name?: string;
  /** Their identity key in that room's players map (keyB64), when it was
   *  known: an owner back on a fresh player id is still matched by it, as
   *  the deed check matches one (disassembly.ts ownerIsMe). */
  key?: string;
}

/** Longest owner id / name / identity key the atlas keeps from gossip (an
 *  identity key is 43 characters: base64url of 32 bytes). */
const MAX_OWNER_ID = 128;
const MAX_OWNER_NAME = 64;
const MAX_OWNER_KEY = 64;

/** A peer-written owner, checked: an id of sane length, and a name and an
 *  identity key each kept only when it is a short string. Anything else is
 *  unknown (undefined). */
export function cleanAtlasOwner(v: unknown): AtlasOwner | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as { id?: unknown; name?: unknown; key?: unknown };
  if (typeof o.id !== 'string' || !o.id || o.id.length > MAX_OWNER_ID) return undefined;
  const name = typeof o.name === 'string' && o.name && o.name.length <= MAX_OWNER_NAME ? o.name : undefined;
  const key = typeof o.key === 'string' && o.key && o.key.length <= MAX_OWNER_KEY ? o.key : undefined;
  return { id: o.id, ...(name ? { name } : {}), ...(key ? { key } : {}) };
}

/** A peer-written owner field: null (known ownerless) passes as null, a
 *  sane owner as itself, anything else as undefined (unknown). */
function ownerOf(v: unknown): AtlasOwner | null | undefined {
  return v === null ? null : cleanAtlasOwner(v);
}

/** `owner`, with the name and identity key `known` holds for the SAME owner
 *  filled in where `owner` lacks them: a harvest made before the room's
 *  players map synced carries the owner's id alone, and must not wipe the
 *  key ownerIsMe knows them by (or publish the owner without it). A
 *  different owner, null or unknown is `owner` as it is. */
function withOwnerDetails(owner: AtlasOwner | null | undefined, known: AtlasOwner | null | undefined): AtlasOwner | null | undefined {
  if (!owner || !known || owner.id !== known.id) return owner;
  const name = owner.name ?? known.name;
  const key = owner.key ?? known.key;
  return { id: owner.id, ...(name ? { name } : {}), ...(key ? { key } : {}) };
}

/** Do two owner fields say the same (both unknown, both null, or the same
 *  id, name and key)? */
function sameOwner(a: AtlasOwner | null | undefined, b: AtlasOwner | null | undefined): boolean {
  return !a || !b ? a === b : a.id === b.id && a.name === b.name && a.key === b.key;
}

const KEY = 'ssf-station-atlas';
export const MAX_ENTRIES = 64;
/** 🔧 Tombstones of modules taken apart (AtlasEntry.dismantledAt) kept
 *  besides the MAX_ENTRIES rooms, in their own pool: visiting new rooms must
 *  never evict the record that keeps a module gone, or older gossip would
 *  bring it back. Small, doorless records. This caps the ones learned from
 *  gossip; the ones this install made (dismantledHere) are all kept. */
export const MAX_DISMANTLED = 64;

/** 🔧 Does `live` bring back the module `tomb` took off (AtlasEntry.revives
 *  names that very tombstone)? Then it outranks it whatever their stamps,
 *  in the pull, the push and withSharedAtlasOf alike. */
function revivesTomb(
  live: { dismantledAt?: number; revives?: number },
  tomb: { dismantledAt?: number },
): boolean {
  return live.dismantledAt === undefined && tomb.dismantledAt !== undefined && live.revives === tomb.dismantledAt;
}

/** 🔧 Of two tombstones of one room at the same stamp, is `a` the later
 *  dismantling (the larger dismantledAt)? Then it outranks `b`: where stamps
 *  can only tie (the six-hour ceiling), a module taken apart again after a
 *  copy brought it back must not lose to its first tombstone, which that old
 *  copy revives. The pull, the push, withSharedAtlasOf, the harvest and this
 *  session's unsaved tombstones all rank a tie this way. */
function laterTomb(a: { dismantledAt?: number }, b: { dismantledAt?: number }): boolean {
  return a.dismantledAt !== undefined && b.dismantledAt !== undefined && a.dismantledAt > b.dismantledAt;
}
/** 🚪 Doors kept per gossiped entry — the same cap doorsDoc.readAllDoors puts
 *  on a room's own pairings (MAX_PAIRINGS). A shared entry's `doors` is a
 *  peer-written object that isSharedAtlasEntry does not size-check, and every
 *  consumer walks it (atlasLayout, the exterior, the CONNECT matcher's claim
 *  scan), so without this one entry could carry an arbitrarily large set. */
export const MAX_DOORS_PER_ENTRY = 64;
/** ⚓🚦 Most shared-atlas entries withSharedAtlasOf reads from one room doc. */
const MAX_SHARED_SCAN = 256;
/** Raw `doors` keys a shared entry may carry before the whole entry is refused
 *  at ingest. An honest publisher never exceeds MAX_DOORS_PER_ENTRY (it pushes
 *  what readAllDoors read); the slack tolerates junk keys among real ones
 *  without letting one entry make every pull walk an unbounded object
 *  (review, round 3 — the kept-count cap alone still scanned it all). */
const MAX_RAW_DOORS_PER_ENTRY = 4 * MAX_DOORS_PER_ENTRY;

/** 🕒 How far ahead of OUR clock a peer's gossip stamp may sit before the whole
 *  shared entry is refused (#144). The comparison is against the reader's own
 *  clock and a browser mesh has no NTP guarantee, so this must cover honest
 *  skew — but whatever slack it allows is the head start an attacker keeps. */
export const MAX_GOSSIP_SKEW_MS = 6 * 60 * 60 * 1000;

export function roomIdFromSeed(seed: string): string {
  // REAL pass format (decodeBootstrapSeed): base64(JSON{ roomId, wtUrl, … }),
  // either raw or wrapped in a URL's ?seed= param. The #room= form is kept
  // last for the synthetic fixtures. (v0.32.4 shipped with ONLY the #room=
  // parse — every real edge decoded empty and the atlas graph never grew
  // past the current room; the owner's octagon caught it.)
  const tryB64 = (s: string): string => {
    try {
      const parsed = JSON.parse(atob(s));
      return typeof parsed?.roomId === 'string' ? parsed.roomId : '';
    } catch { return ''; }
  };
  try {
    const url = new URL(seed);
    const q = url.searchParams.get('seed');
    if (q) {
      const id = tryB64(q);
      if (id) return id;
    }
  } catch { /* not a URL — fall through */ }
  const direct = tryB64(seed);
  if (direct) return direct;
  const m = /[#&]room=([^&]+)/.exec(seed);
  return m ? decodeURIComponent(m[1]) : '';
}

/**
 * The atlas as every map sees it: rooms taken apart (dismantledAt) left out,
 * and with them every door record that still names one — a neighbour's
 * stale record, or gossip from before the job ended.
 */
export function readAtlas(): Record<string, AtlasEntry> {
  return visibleAtlas(readStoredAtlas());
}

/** 🔧 True when this install holds `roomId` as taken apart (a tombstone the
 *  maps never see). */
export function isDismantled(roomId: string): boolean {
  return ownValue(readStoredAtlas(), roomId)?.dismantledAt !== undefined;
}

/** 🔧 Every room this install holds as taken apart, read in one go: the
 *  rooms the maps leave out (visibleAtlas), for a check over many rooms. */
export function dismantledRoomIds(): Set<string> {
  const gone = new Set<string>();
  for (const e of Object.values(readStoredAtlas())) if (e?.dismantledAt !== undefined) gone.add(e.roomId);
  return gone;
}

/** 🔧 …and the ones it took apart itself: no gossip says so. */
export function dismantledHereIds(): Set<string> {
  const gone = new Set<string>();
  for (const e of Object.values(readStoredAtlas())) if (e?.dismantledHere === true) gone.add(e.roomId);
  return gone;
}

/** 🔧 A room whose record names a module by one of its doors. */
export interface NamingRoom {
  roomId: string;
  name: string;
  /** That door is a visiting ship's berth (isBerthDoor). */
  berth: boolean;
}

/** 🔧 Most shared-atlas entries one read of the rooms naming a module walks
 *  (sharedRoomsNaming): far more than the rooms a room's visitors know, so
 *  only a peer's junk reaches it. */
const MAX_NAMING_SCAN = 4096;

/**
 * 🔧 The rooms whose records in the bound room doc's shared atlas name
 * `roomId` by a door. The local atlas keeps only MAX_ENTRIES rooms (and
 * MAX_DOORS_PER_ENTRY doors of each), and a room it let go of may hold the
 * only record of a module's joint to it; the room doc keeps what every
 * visitor of the room published. A copy no newer than a whole record we
 * hold of the same room is passed over (ours says what its doors are, and
 * the maps already read it), as is a room taken apart. Null when one walk
 * can't read the whole map: a peer's junk could hide one.
 */
export function sharedRoomsNaming(roomId: string): NamingRoom[] | null {
  if (!sharedAlive()) return [];
  const stored = readStoredAtlas();
  const out: NamingRoom[] = [];
  let scanned = 0;
  for (const [rid, value] of sharedMap!.entries()) {
    if (++scanned > MAX_NAMING_SCAN) return null;
    if (rid === roomId || !isSharedAtlasEntry(value) || value.roomId !== rid || value.dismantledAt !== undefined) continue;
    const held = ownValue(stored, rid);
    if (held && held.lastSeen >= value.updatedAt
      && (held.dismantledAt !== undefined || Object.keys(held.doors ?? {}).length < MAX_DOORS_PER_ENTRY)) continue;
    for (const door of Object.values(value.doors)) {
      if (!door || door.targetRoomId !== roomId) continue;
      out.push({ roomId: rid, name: value.name, berth: isBerthDoor(door) });
      break;
    }
  }
  return out;
}

/** 🔧 Tombstones this install made that its store could not take (full, or
 *  privacy mode: writeAtlas swallows the error). Read as if stored for the
 *  rest of the session (readStoredAtlas), so this install's maps, merges and
 *  gate reads drop the module too, and published with every push, so the
 *  station's other visitors get it whatever the store does; saved by the
 *  first push after the store takes writes again (saveUnsavedTombs). */
const unsavedTombs = new Map<string, AtlasEntry>();

/** The atlas this install holds, tombstones included: what merges and gossip
 *  work on. The saved store (readSavedAtlas) with this session's unsaved
 *  tombstones in it, each unless the store holds a newer record of the room
 *  (or a copy that brought it back), which lets that tombstone go. */
function readStoredAtlas(): Record<string, AtlasEntry> {
  const saved = readSavedAtlas();
  if (unsavedTombs.size === 0) return saved;
  // No prototype: a room named `__proto__` is an ordinary own key here.
  const atlas: Record<string, AtlasEntry> = Object.assign(Object.create(null), saved);
  for (const [rid, tomb] of unsavedTombs) {
    if (supersedesTomb(ownValue(saved, rid), tomb)) unsavedTombs.delete(rid);
    else atlas[rid] = tomb;
  }
  return atlas;
}

/** Does the saved record of a room outrank this session's tombstone of it:
 *  the same tombstone or a newer one (at an equal stamp, any but an earlier
 *  dismantling: laterTomb), a newer live copy, or one that brought the
 *  module back (revivesTomb)? */
function supersedesTomb(saved: AtlasEntry | undefined, tomb: AtlasEntry): boolean {
  if (!saved) return false;
  if (revivesTomb(saved, tomb)) return true;
  return saved.dismantledAt !== undefined
    ? saved.lastSeen > tomb.lastSeen || (saved.lastSeen === tomb.lastSeen && !laterTomb(tomb, saved))
    : saved.lastSeen > tomb.lastSeen;
}

/** Save this session's unsaved tombstones, once the store takes writes
 *  again (the next read lets go of each one the store then holds). */
function saveUnsavedTombs(): void {
  if (unsavedTombs.size > 0) writeAtlas(readStoredAtlas());
}

/** 🔧 `atlas` without the rooms taken apart or the doors naming them. The
 *  same object back when there are none. */
export function visibleAtlas(atlas: Record<string, AtlasEntry>): Record<string, AtlasEntry> {
  const gone = new Set<string>();
  for (const e of Object.values(atlas)) if (e?.dismantledAt !== undefined) gone.add(e.roomId);
  if (gone.size === 0) return atlas;
  // No prototype: a room or door id off the wire such as `constructor` or
  // `__proto__` is an ordinary own key here, never an inherited value read
  // as its entry, nor a write that swaps the prototype.
  const out: Record<string, AtlasEntry> = Object.create(null);
  for (const [rid, e] of Object.entries(atlas)) {
    if (gone.has(rid)) continue;
    const doors = Object.entries(e?.doors ?? {});
    if (!doors.some(([, d]) => d && gone.has(d.targetRoomId))) {
      out[rid] = e;
      continue;
    }
    const kept: Record<string, AtlasDoor> = Object.create(null);
    for (const [id, d] of doors) if (!d || !gone.has(d.targetRoomId)) kept[id] = d;
    out[rid] = { ...e, doors: kept };
  }
  return out;
}

/** The atlas as this install's store holds it, tombstones included. Read
 *  through readStoredAtlas, which adds the ones the store could not take. */
function readSavedAtlas(): Record<string, AtlasEntry> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return Object.create(null);
    const obj = JSON.parse(raw);
    if (typeof obj !== 'object' || obj === null) return Object.create(null);
    // No prototype: a room id such as `__proto__` or `constructor` is an own
    // key like any other, never an inherited value, and writing one never
    // sets the map's prototype (writeAtlas defines each key outright).
    const atlas: Record<string, AtlasEntry> = Object.assign(Object.create(null), obj);
    // 🕒 Repair a store poisoned BEFORE the ingest bound shipped. `lastSeen`
    // persists in localStorage, so the isSharedAtlasEntry guard cannot reach it
    // — and it does not just sit there: pushAtlasToDoc republishes it as
    // `updatedAt` (`Math.max(entry.lastSeen, known.updatedAt + 1)`), so a
    // legacy far-future value would be broadcast into every room doc we join,
    // where the new validator then REFUSES the entry — leaving that room
    // unmergeable for everyone until the poison is cleared at its source.
    // Zeroing it is the self-heal: the entry survives, and the next honest
    // gossip outranks it (`prior.lastSeen >= value.updatedAt` no longer holds).
    // The repair must be PERSISTED, not just applied to the value we return.
    // The ceiling moves with the clock, so an in-memory-only fix is temporary:
    // a stamp seven hours ahead reads as 0 now and, an hour later, is back
    // under the ceiling and returns unrepaired — ready to be republished.
    const ceiling = Date.now() + MAX_GOSSIP_SKEW_MS;
    let repaired = false;
    for (const e of Object.values(atlas)) {
      if (typeof e?.lastSeen === 'number' && e.lastSeen > ceiling) { e.lastSeen = 0; repaired = true; }
      if (typeof e?.localSeenAt === 'number' && e.localSeenAt > ceiling) { e.localSeenAt = 0; repaired = true; }
      // 🚪 An oversized door set persisted by a build before the ingest cap
      // (MAX_DOORS_PER_ENTRY) would otherwise stay oversized forever: the
      // pull's `prior` guard can skip the entry, and writeAtlas caps rooms,
      // not doors (review, round 2). Truncate in entry order and PERSIST, the
      // same way as the stamp repair — every consumer walks this set.
      if (e && typeof e.doors === 'object' && e.doors !== null) {
        const ids = Object.keys(e.doors);
        if (ids.length > MAX_DOORS_PER_ENTRY) {
          for (const id of ids.slice(MAX_DOORS_PER_ENTRY)) delete e.doors[id];
          repaired = true;
        }
      }
    }
    if (repaired) writeAtlas(atlas);
    return atlas;
  } catch { return Object.create(null); }
}

/**
 * 🗄️ The ONE ordering for any capped or truncated view of the atlas — the
 * eviction sort, and every UI that slices a "most recent" list.
 *
 * Two tiers, and never the gossip stamp:
 *   1. FIRST-HAND — rooms we visited, or whose seed we were handed. They carry
 *      `localSeenAt`, which only this install ever writes.
 *   2. GOSSIP-ONLY — learned from a peer's shared atlas. No local stamp, so
 *      they rank below any first-hand room however fresh a peer claims to be.
 *
 * Sorting such a list by `lastSeen` instead hands a peer the decision (#144),
 * whether the cap is localStorage retention (64) or a picker's slice (24). A
 * single join absorbs a whole station's atlas, so that is not a rare edge.
 *
 * Legacy entries predate `localSeenAt` and land in tier 2, ordered among
 * themselves by `lastSeen` — an upgrade loses the distinction for old entries
 * rather than mis-ranking them.
 */
export function compareAtlasRecency(a: AtlasEntry, b: AtlasEntry): number {
  const rank = (e: AtlasEntry): [number, number] =>
    e.localSeenAt === undefined ? [0, e.lastSeen] : [1, e.localSeenAt];
  const [at, ar] = rank(a);
  const [bt, br] = rank(b);
  return bt !== at ? bt - at : br - ar;
}

/**
 * ⚓ Write down every berth the atlas only INFERS. berthDoorIds counts both
 * records of a connection as the berth when either end is one, but that
 * inference lives only while both records do: once the flagged end is
 * re-harvested without its dock (the ship cast off), the unflagged end left
 * behind would read as structure again and pull the ship back into the
 * station it left. So an unknown flag on an inferred berth is set to true
 * while the pair is still there to show it. A known flag, true or false, is
 * the room's own word and is left alone; a newer harvest of that room
 * replaces the guess.
 */
function markInferredBerths(atlas: Record<string, AtlasEntry>): void {
  for (const [roomId, doorIds] of berthDoorIds(atlas)) {
    const doors = atlas[roomId]?.doors;
    if (!doors) continue;
    for (const id of doorIds) {
      const door = doors[id];
      if (door && typeof door.transient !== 'boolean') door.transient = true;
    }
  }
}

function writeAtlas(atlas: Record<string, AtlasEntry>): void {
  try {
    // Before eviction, which can drop the flagged end of a berth too.
    markInferredBerths(atlas);
    // 🗄️ Evict in two tiers, and never on the gossip stamp. `lastSeen` is
    // derived from a peer's `updatedAt`, so ordering retention by it let a peer
    // float its own entries to the top of a 64-deep list and push out rooms the
    // player actually walked through (#144).
    //
    // Tier 1 — FIRST-HAND: rooms we visited, or whose seed we were handed.
    // They carry `localSeenAt`, which only this install ever writes.
    // Tier 2 — GOSSIP-ONLY: learned from a peer's shared atlas. No local stamp,
    // so they are evicted before any visited room regardless of how fresh a
    // peer claims they are. A single join absorbs a whole station's atlas, so
    // without this tiering one hop into a busy station could evict the player's
    // own history.
    //
    // Legacy entries written before the field existed have no stamp and so land
    // in tier 2, ordered among themselves by `lastSeen` — an upgrade loses the
    // visited/gossip distinction for old entries rather than mis-ranking them.
    //
    // 🔧 Tombstones (modules taken apart) are kept in a pool of their own,
    // ranked the same way: they never count against the rooms, and rooms
    // never push them out. The ones this install made are all kept: each is
    // a module its own robots took hours of labor to take apart, so they
    // grow only as fast as play does, and evicting one would let older
    // gossip bring back a module this install took apart. Gossiped ones
    // fill MAX_DISMANTLED.
    const all = Object.values(atlas);
    const tombs = all.filter((e) => e.dismantledAt !== undefined);
    const entries = [
      ...all.filter((e) => e.dismantledAt === undefined).sort(compareAtlasRecency).slice(0, MAX_ENTRIES),
      ...tombs.filter((e) => e.dismantledHere === true),
      ...tombs.filter((e) => e.dismantledHere !== true).sort(compareAtlasRecency).slice(0, MAX_DISMANTLED),
    ];
    const out: Record<string, AtlasEntry> = {};
    // Defined, not assigned: assigning a room id `__proto__` would set the
    // object's prototype, and the room would be left out of the store.
    for (const e of entries) {
      Object.defineProperty(out, e.roomId, { value: e, enumerable: true, writable: true, configurable: true });
    }
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch { /* privacy mode — the atlas degrades to the current room */ }
}

/** Merge the CURRENT room's knowledge in (called on join + door changes). */
export function harvestIntoAtlas(entry: {
  roomId: string;
  name: string;
  seed?: string;
  dims?: { cols: number; rows: number };
  /** 🔭 The room's cupola end walls; absent when unread (what we knew stands). */
  cupola?: readonly CupolaWall[];
  /** 🛢️☀️ The fuel tanks and solar panels on its outside; absent when unread,
   *  likewise. */
  tanks?: readonly HullTank[];
  panels?: readonly HullPanel[];
  /** 🏗️ The modules being built here; absent when unread, likewise. */
  builds?: readonly BuildNews[];
  /** 🪢 The hoses on its ports; absent when unread, likewise. */
  hoses?: readonly HoseWord[];
  /** ⚡ What it uses and makes of power; absent when unread, likewise. */
  power?: PowerNews;
  /** ⛏️ Where it is parked among the rocks, or null: nowhere there; absent when unread, likewise. */
  rocks?: string | null;
  doors: Array<{
    doorId: string; targetSeed: string; segments?: ConnectorSegment[];
    farDoor?: string; farWall?: DoorWall; farLateral?: number; farDims?: RoomDims; farYawDeg?: 0 | 45;
    wall?: DoorWall; lateral?: number; transient?: boolean;
  }>;
  /** ⚓🚦 The room's dock ports by door id → gate number (doorPolicy).
   *  Null when the room's gates are not known (a port here has no number
   *  yet, or a flood cut the port scan short): its older list is dropped
   *  rather than kept, since that list could hide the port. Absent says
   *  nothing: what we knew stands. */
  gates?: Record<string, number> | null;
  /** ⚓🚦 Non-open gate access by door id (doorPolicy readGateAccess). */
  gateAccess?: Record<string, AtlasGateAccess>;
  /** 🗺️ The room's owner (roomInfo.owner), their display name and identity
   *  key; null when the synced room has no verifiable owner; absent when
   *  unread. */
  owner?: AtlasOwner | null;
}): void {
  if (!entry.roomId) return;
  const atlas = readStoredAtlas();
  // Before this entry is replaced: an atlas saved before berths were written
  // down may hold a berth only this entry's old doors imply.
  markInferredBerths(atlas);
  const prior = atlas[entry.roomId];
  const doors: Record<string, AtlasDoor> = {};
  // 🚪 The first MAX_DOORS_PER_ENTRY in the order given (the room's own doors
  // come first, doorsDoc.readAllDoorsWithPhysical): however many records a
  // peer floods the room with, the entry, its write, its gossip and the stubs
  // it mints stay bounded.
  let kept = 0;
  for (const d of entry.doors) {
    if (kept >= MAX_DOORS_PER_ENTRY) break;
    kept++;
    doors[d.doorId] = {
      targetSeed: d.targetSeed,
      targetRoomId: roomIdFromSeed(d.targetSeed),
      segments: d.segments,
      farDoor: d.farDoor,
      farWall: d.farWall,
      farLateral: d.farLateral,
      ...(d.farDims && { farDims: d.farDims }),
      farYawDeg: d.farYawDeg,
      wall: d.wall,
      lateral: d.lateral,
      // A DOCK is always a berth (dockRules), whatever its record's flag says.
      ...(isDockChain(d.segments)
        ? { transient: true }
        : typeof d.transient === 'boolean' ? { transient: d.transient } : {}),
    };
  }
  const entryGates = entry.gates ? cleanGates(entry.gates) : undefined;
  const gatesUnknown = entry.gates === null || (entry.gates === undefined && prior?.gatesUnknown === true);
  // 🔧 Standing inside a module taken apart brings it back. This copy names
  // the tombstone it beats (revives): ours, or the one in the module's own
  // doc (bound: we are in it) when that one would otherwise take the module
  // back from what we hold (of two tombstones, the newer; at an equal stamp,
  // the later dismantling: laterTomb). It is stamped past it too, for
  // readers that rank by stamp alone. A copy that already brought the module
  // back keeps naming the tombstone it beat.
  const now = Date.now();
  const docCopy = sharedAlive() && sharedCtx?.roomId === entry.roomId ? sharedMap!.get(entry.roomId) : undefined;
  const docTomb = isSharedAtlasEntry(docCopy) && docCopy.roomId === entry.roomId && docCopy.dismantledAt !== undefined
    ? { dismantledAt: docCopy.dismantledAt, lastSeen: docCopy.updatedAt }
    : null;
  let tomb: { dismantledAt?: number; lastSeen: number } | null = prior?.dismantledAt !== undefined ? prior : null;
  if (docTomb && (tomb
    ? docTomb.lastSeen > tomb.lastSeen || (docTomb.lastSeen === tomb.lastSeen && laterTomb(docTomb, tomb))
    : !prior || !(revivesTomb(prior, docTomb) || prior.lastSeen > docTomb.lastSeen))) {
    tomb = docTomb;
  }
  const revives = tomb ? tomb.dismantledAt : prior?.revives;
  atlas[entry.roomId] = {
    roomId: entry.roomId,
    name: entry.name || prior?.name || 'Module',
    seed: entry.seed ?? prior?.seed,
    dims: entry.dims ?? prior?.dims,
    ...cupolaSpread(entry.cupola !== undefined ? cleanCupola(entry.cupola) : prior?.cupola),
    ...outsideSpread({ tanks: entry.tanks ?? prior?.tanks, panels: entry.panels ?? prior?.panels }),
    ...buildsSpread(entry.builds ?? prior?.builds),
    ...hosesSpread(entry.hoses ?? prior?.hoses),
    ...laterWords({
      power: entry.power ? powerFound(entry.power, prior?.power) : prior?.power, hydrogen: prior?.hydrogen, co2: prior?.co2,
      rocks: entry.rocks !== undefined ? rocksFound(entry.rocks, prior?.rocks) : prior?.rocks,
    }),
    doors,
    ...(entryGates ? { gates: entryGates } : !gatesUnknown && prior?.gates ? { gates: prior.gates } : {}),
    ...(entryGates
      ? (entry.gateAccess ? { gateAccess: cleanGateAccess(entry.gateAccess, entryGates) } : {})
      : !gatesUnknown && prior?.gateAccess ? { gateAccess: prior.gateAccess } : {}),
    ...(gatesUnknown ? { gatesUnknown: true as const } : {}),
    // 🗺️ A harvest that could not read the owner (not synced yet) keeps the
    // one we knew, like dims, and one that read only their id keeps the name
    // and key we knew for them (withOwnerDetails).
    // An explicit null (the synced room has no verifiable owner) clears it.
    ...ownerSpread(ownerOf(entry.owner) !== undefined ? withOwnerDetails(ownerOf(entry.owner), prior?.owner) : prior?.owner),
    ...(revives !== undefined ? { revives } : {}),
    lastSeen: tomb ? Math.min(Math.max(now, tomb.lastSeen + 1), now + MAX_GOSSIP_SKEW_MS) : now,
    // We are standing in it — the strongest possible local recency signal.
    localSeenAt: now,
  };
  // Stub entries for neighbors we now know exist (their seed reaches them —
  // clicking them from space can connect even before we ever visit).
  for (const d of Object.values(doors)) {
    if (!d || !d.targetRoomId || atlas[d.targetRoomId]) continue;
    atlas[d.targetRoomId] = {
      roomId: d.targetRoomId,
      name: 'Module',
      seed: d.targetSeed,
      ...(d.farDims && { dims: d.farDims }),
      doors: {},
      lastSeen: Date.now(),
      // NO local stamp. These targets come from the room doc's doors map, which
      // is explicitly untrusted ("any value READ is untrusted — a peer could
      // write junk", doorsDoc.ts:16-17), and the entry keeps up to
      // MAX_DOORS_PER_ENTRY = 64 of them — exactly MAX_ENTRIES. Stamping them
      // first-hand would let one peer write 64 fake pairings, have us mint 64
      // tier-1 stubs on join, and evict every room we had actually visited:
      // the precise attack this tiering exists to stop. A door we can see is
      // still only a peer's claim that it leads somewhere, so the stub stays
      // gossip-tier until we go.
    };
  }
  writeAtlas(atlas);
}

/**
 * ⚓🚦 A module's gates as read from its own doc without standing in it (a
 * station's helm and a ship's computer look at them over a session,
 * gateLink.ts): our copy of that module takes them, and so does the shared
 * atlas of the room we are in. A gate shut from the helm then reads shut on
 * every list, not only once somebody visits its module.
 *
 * Only the gates are news here: the module's doors stay as old as they were,
 * so the copy is stamped just past itself. It outranks the one it corrects,
 * and nothing anybody read in that module since. A module this list does not
 * hold is not added, and one taken apart has no gates to note.
 */
export function noteGatesInAtlas(
  roomId: string,
  read: { gates: Record<string, number>; gateAccess: Record<string, AtlasGateAccess> },
): void {
  const atlas = readStoredAtlas();
  const entry = ownValue(atlas, roomId);
  if (!entry || entry.dismantledAt !== undefined) return;
  const gates = cleanGates(read.gates);
  const gateAccess = cleanGateAccess(read.gateAccess, gates);
  const told = (g: Record<string, number> | undefined, a: Record<string, AtlasGateAccess> | undefined): string =>
    JSON.stringify(Object.keys(g ?? {}).sort().map((id) => [id, g![id], a?.[id]?.access ?? '', a?.[id]?.reservedFor ?? '']));
  if (entry.gates && told(entry.gates, entry.gateAccess) === told(gates, gateAccess)) return;
  entry.gates = gates;
  if (Object.keys(gateAccess).length > 0) entry.gateAccess = gateAccess;
  else delete entry.gateAccess;
  delete entry.gatesUnknown;
  entry.lastSeen = Math.min(entry.lastSeen + 1, Date.now() + MAX_GOSSIP_SKEW_MS);
  writeAtlas(atlas);
  pushAtlasToDoc();
}

/**
 * 🪢 The hoses on a module as read from its own doc without standing in it, by whoever is outside in a space suit (hoseOutside.ts): the
 * same, so everybody on the station sees one there as soon as it is on, or off again.
 */
export function noteHosesInAtlas(roomId: string, hoses: readonly HoseWord[]): void {
  const atlas = readStoredAtlas();
  const entry = ownValue(atlas, roomId);
  if (!entry || entry.dismantledAt !== undefined) return;
  const clean = heardHoses(hoses);
  if (JSON.stringify(entry.hoses ?? []) === JSON.stringify(clean)) return;
  entry.hoses = clean;
  entry.lastSeen = Math.min(entry.lastSeen + 1, Date.now() + MAX_GOSSIP_SKEW_MS);
  writeAtlas(atlas);
  pushAtlasToDoc();
}

/**
 * ⚡🔋 What was heard of the modules' power, hydrogen and CO₂, 🪢 and of their hoses, in the rooms next door,
 * whose documents are kept loaded, or was just worked out here (main.ts
 * tendPower): our copies take each later word, and so does the shared atlas of
 * the room we are in, so it goes on to the rooms beyond it. It keeps its own
 * date (PowerNews.at, GasWord.at), and the rest of a copy stays as it is.
 * A module this list does not hold is not added.
 */
export function notePowerInAtlas(heard: Readonly<Record<string, DatedNews & Partial<Pick<AtlasEntry, 'lastSeen'>>>>): void {
  const atlas = readStoredAtlas();
  let news = false;
  for (const entry of Object.values(atlas)) {
    if (entry.dismantledAt !== undefined) continue;
    news = takeLaterWords(entry, ownValue(heard, entry.roomId)) || news;
  }
  if (!news) return;
  writeAtlas(atlas);
  pushAtlasToDoc();
}

/**
 * 🔧 A module was taken apart (#192, disassembly.ts): its entry becomes a
 * doorless tombstone stamped now (first-hand: this client ended the job),
 * every map stops showing it (readAtlas), and the tombstone is published to
 * the bound room doc's shared atlas so the station's other visitors drop it
 * too. Its name and size are kept for the record.
 */
export function dismantleInAtlas(roomId: string, at: number): void {
  if (!roomId) return;
  const atlas = readStoredAtlas();
  const prior = ownValue(atlas, roomId);
  const now = Date.now();
  // Newer than any copy the doc holds, so the push below publishes it (and
  // within the bound every reader enforces: over a copy stamped at that
  // ceiling it ties instead, and a tie goes to the tombstone).
  const existing = sharedAlive() ? sharedMap!.get(roomId) : undefined;
  const docStamp = isSharedAtlasEntry(existing) ? existing.updatedAt + 1 : 0;
  const tomb: AtlasEntry = {
    roomId,
    name: prior?.name || 'Module',
    ...(prior?.dims ? { dims: prior.dims } : {}),
    ...cupolaSpread(prior?.cupola),
    doors: {},
    dismantledAt: at,
    dismantledHere: true,
    lastSeen: Math.min(Math.max(now, (prior?.lastSeen ?? 0) + 1, docStamp), now + MAX_GOSSIP_SKEW_MS),
    localSeenAt: now,
  };
  Object.defineProperty(atlas, roomId, { value: tomb, enumerable: true, writable: true, configurable: true });
  writeAtlas(atlas);
  // The doors are sealed and the job ended already, so the record must not
  // be lost to a store that could not take it (writeAtlas swallows that):
  // this session keeps it, and the push publishes it from here.
  if (ownValue(readSavedAtlas(), roomId)?.dismantledAt === at) unsavedTombs.delete(roomId);
  else unsavedTombs.set(roomId, tomb);
  pushAtlasToDoc();
}

/**
 * Record a reach-this-room seed learned elsewhere (ledger mints, passes).
 *
 * ⚠️ NO PRODUCTION CALLERS as of this commit — it predates #144 and the seed
 * paths (`addPass`, ledger mints) never wired up to it. So although a handed
 * seed *would* count as first-hand below, in practice `harvestIntoAtlas` is
 * the only thing that mints `localSeenAt` today: standing in a room is what
 * earns tier 1. Left as-is rather than wired here, which would be a behaviour
 * change beyond the retention fix.
 */
export function noteRoomSeed(roomId: string, name: string, seed: string): void {
  if (!roomId || !seed) return;
  const atlas = readStoredAtlas();
  const prior = atlas[roomId];
  atlas[roomId] = {
    roomId,
    name: name || prior?.name || 'Module',
    seed,
    doors: prior?.doors ?? {},
    lastSeen: prior?.lastSeen ?? Date.now(),
    // A seed we were handed is first-hand knowledge, but it says nothing new
    // about a room we already knew — so keep the prior recency when there is
    // one and only stamp on first learn.
    localSeenAt: prior?.localSeenAt ?? Date.now(),
    // 🔧 …nor that a module taken apart is back.
    ...(prior?.dismantledAt !== undefined ? { dismantledAt: prior.dismantledAt } : {}),
    ...(prior?.dismantledAt !== undefined && prior.dismantledHere ? { dismantledHere: true as const } : {}),
    // …nor that one brought back is gone again.
    ...(prior?.dismantledAt === undefined && prior?.revives !== undefined ? { revives: prior.revives } : {}),
  };
  writeAtlas(atlas);
}

/**
 * 🛰️ A build-time atlas entry — the shape defaultStation.atlas.json ships
 * (see defaultStation.ts). Geometry, names and the connection graph only: the
 * ONE seed a bundle may carry is the welcome room's own link, attached by
 * defaultStation.ts from its single link constant, never read from the file.
 */
export interface BundledAtlasEntry {
  roomId: string;
  name: string;
  dims?: { cols: number; rows: number };
  /** A reach-this-room link — the welcome room only (defaultStation.ts). */
  seed?: string;
  doors: Record<string, {
    targetRoomId: string;
    segments?: ConnectorSegment[];
    farDoor?: string;
    farWall?: DoorWall;
    farLateral?: number;
    farYawDeg?: 0 | 45;
    wall?: DoorWall;
    lateral?: number;
  }>;
}

/**
 * 🛰️ Merge a build's bundled station into the local atlas — at GOSSIP tier,
 * below everything this install learned itself. Called once per boot, so a
 * brand-new install renders the default station from space before the welcome
 * room's doc has synced (defaultStation.ts). Who outranks whom:
 *   · an entry with ANY first-hand recency (`localSeenAt`) or any door
 *     geometry is left exactly as it is — the bundle only fills rooms we know
 *     nothing about and neighbour stubs (a name, no doors, no size);
 *   · a filled entry keeps whatever gossip stamp it had, else `lastSeen: 0`,
 *     and never gains a local stamp — so the first honest gossip about it wins
 *     the pull's `prior.lastSeen >= updatedAt` check and it evicts before any
 *     visited room — and it is flagged `bundled`, which is what keeps
 *     pushAtlasToDoc from ever publishing it as something we observed.
 * The one thing it changes in an entry that stays: a seed that `current` has
 * another for, the pass of an earlier build (defaultStation.withoutFormerPass).
 * Returns the number of entries filled.
 */
export function seedAtlasDefaults(bundle: BundledAtlasEntry[], current: (seed: string) => string = (seed) => seed): number {
  const atlas = readStoredAtlas();
  let written = 0;
  let changed = false;
  for (const b of bundle) {
    if (!b.roomId) continue;
    const prior = atlas[b.roomId];
    const seed = prior?.seed && current(prior.seed);
    if (prior && seed !== prior.seed) {
      prior.seed = seed;
      changed = true;
    }
    // 🔧 …and a module known to be taken apart stays gone.
    if (prior && (prior.localSeenAt !== undefined || Object.keys(prior.doors).length > 0
      || prior.dismantledAt !== undefined)) continue;
    const doors: Record<string, AtlasDoor> = {};
    let kept = 0;
    for (const [d, door] of Object.entries(b.doors)) {
      if (kept >= MAX_DOORS_PER_ENTRY) break;
      if (!door || !door.targetRoomId) continue;
      doors[d] = {
        targetSeed: '',
        targetRoomId: door.targetRoomId,
        segments: door.segments,
        farDoor: door.farDoor,
        farWall: door.farWall,
        farLateral: door.farLateral,
        farYawDeg: door.farYawDeg,
        wall: door.wall,
        lateral: door.lateral,
      };
      kept++;
    }
    atlas[b.roomId] = {
      roomId: b.roomId,
      // A stub's placeholder name yields to the bundle's; a real one stays.
      name: prior?.name && prior.name !== 'Module' ? prior.name : (b.name || 'Module'),
      seed: prior?.seed || b.seed,
      dims: prior?.dims ?? b.dims,
      ...cupolaSpread(prior?.cupola),
      ...outsideSpread(prior),
      doors,
      lastSeen: prior?.lastSeen ?? 0,
      // Deliberately no localSeenAt: bundled knowledge is second-hand.
      bundled: true,
    };
    written++;
  }
  if (written || changed) writeAtlas(atlas);
  return written;
}

// ── ⚓🚦 Gates ─────────────────────────────────────────────────────────────────

/** The same ceiling doorPolicy.MAX_GATE holds (not imported: doorPolicy
 *  reads the layout doc, and this module stays free of doc bindings). */
const MAX_GATE_NUMBER = 99;

function isPlainGates(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    && !ownKeysExceed(v, MAX_RAW_DOORS_PER_ENTRY);
}

/** Only door id → integer gate pairs, at most MAX_GATE_NUMBER of them. Only
 *  ids a door can have (doorsDoc.isAcceptableDoorKey) count, so junk keys
 *  cannot use up the numbers ahead of a real gate. Every distinct number is
 *  taken first, so ports sharing a number (two stations joined, a peer's
 *  junk) can never push another gate out; a duplicate fills only room that
 *  is left. Pairs are taken in gate, then door order, so the same pairs in
 *  any order keep the same ports. */
function cleanGates(v: Record<string, unknown>): Record<string, number> {
  const pairs: Array<[string, number]> = [];
  for (const [doorId, gate] of Object.entries(v)) {
    if (!isAcceptableDoorKey(doorId)) continue;
    if (typeof gate !== 'number' || !Number.isInteger(gate) || gate < 1 || gate > MAX_GATE_NUMBER) continue;
    pairs.push([doorId, gate]);
  }
  pairs.sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  const out: Record<string, number> = {};
  const numbers = new Set<number>();
  const repeats: Array<[string, number]> = [];
  let kept = 0;
  for (const [doorId, gate] of pairs) {
    if (kept >= MAX_GATE_NUMBER) break;
    if (numbers.has(gate)) {
      repeats.push([doorId, gate]);
      continue;
    }
    numbers.add(gate);
    out[doorId] = gate;
    kept++;
  }
  for (const [doorId, gate] of repeats) {
    if (kept >= MAX_GATE_NUMBER) break;
    out[doorId] = gate;
    kept++;
  }
  return out;
}

/** ⚓🚦 A gate's access as the atlas carries it (doorPolicy GateAccess,
 *  minus 'open', which is the absence of a record). */
export interface AtlasGateAccess {
  access: 'pass' | 'reserved' | 'closed';
  /** With 'reserved': the one ship's room id. */
  reservedFor?: string;
}

/** Door id → access pairs a peer may send, cleaned and capped (one per gate
 *  number). Only doors of the cleaned `gates` count, so entries for other
 *  doors cannot crowd out a real gate's policy. A gate's access that cannot
 *  be read closes it (as doorPolicy reads a port's): only an explicit 'open'
 *  leaves it open. */
function cleanGateAccess(v: Record<string, unknown>, gates: Record<string, number>): Record<string, AtlasGateAccess> {
  const out: Record<string, AtlasGateAccess> = {};
  let kept = 0;
  for (const [doorId, raw] of Object.entries(v)) {
    if (kept >= MAX_GATE_NUMBER) break;
    if (!Object.prototype.hasOwnProperty.call(gates, doorId)) continue;
    const r = (typeof raw === 'object' && raw !== null ? raw : {}) as { access?: unknown; reservedFor?: unknown };
    if (r.access === 'open') continue;
    if (r.access === 'pass') out[doorId] = { access: 'pass' };
    else if (r.access === 'reserved' && typeof r.reservedFor === 'string'
      && r.reservedFor.length > 0 && r.reservedFor.length <= 128) {
      out[doorId] = { access: 'reserved', reservedFor: r.reservedFor };
    } else out[doorId] = { access: 'closed' };
    kept++;
  }
  return out;
}

/** Is a doc copy of a room stamped `updatedAt` a later word on it than our
 *  entry `prior`? Any is, where ours is missing or bundled. */
function docIsLater(prior: AtlasEntry | undefined, updatedAt: number): boolean {
  return !prior || prior.bundled === true || updatedAt > prior.lastSeen;
}

/** ⚓🚦 Whether a doc copy of a room stamped `updatedAt` decides its gates
 *  over our entry `prior` (pullSharedAtlas, withSharedAtlasOf): when ours is
 *  missing, bundled, older, or never heard of gates. A copy no newer than ours
 *  replaces nothing we know of them, our word that they are not known
 *  included. */
function docDecidesGates(prior: AtlasEntry | undefined, updatedAt: number): boolean {
  return docIsLater(prior, updatedAt) || (prior?.gates === undefined && !prior?.gatesUnknown);
}

/** One gate of a station: a dock port, its room and its number. */
export interface StationGate {
  roomId: string;
  doorId: string;
  gate: number;
  /** The atlas shows a pairing on this port's door (a ship is docked). */
  occupied: boolean;
  /** Who may dock there, when not every ship may. */
  access?: AtlasGateAccess['access'];
  reservedFor?: string;
}

/**
 * Every gate of the station `roomId` belongs to (its atlas component), in
 * gate order (ties by room, then door — a duplicate number is flagged at the
 * door panel, not fixed here).
 */
export function stationGates(atlas: Record<string, AtlasEntry>, roomId: string): StationGate[] {
  const out: StationGate[] = [];
  if (!roomId) return out;
  for (const rid of atlasComponent(atlas, roomId)) {
    const entry = atlas[rid];
    if (!entry?.gates) continue;
    for (const [doorId, gate] of Object.entries(entry.gates)) {
      const a = entry.gateAccess?.[doorId];
      out.push({
        roomId: rid, doorId, gate, occupied: !!entry.doors[doorId]?.targetRoomId,
        ...(a ? { access: a.access, ...(a.reservedFor ? { reservedFor: a.reservedFor } : {}) } : {}),
      });
    }
  }
  return out.sort((a, b) => a.gate - b.gate
    || (a.roomId < b.roomId ? -1 : a.roomId > b.roomId ? 1 : 0)
    || (a.doorId < b.doorId ? -1 : a.doorId > b.doorId ? 1 : 0));
}

/**
 * The gate number a port newly fitted in `roomId` takes: the lowest one no
 * other gate of its station uses. The room's own live gates (`own`, from its
 * doorPolicy) stand in for its atlas entry, which may be a harvest behind.
 * A room whose gates are not known lists none, and holds none to step over
 * unless a flood hid some of its ports: a port fitted while its room's gates
 * are not known stays unnumbered (doorPolicy.mayNumberNewPort).
 * Null when all MAX_GATE_NUMBER are taken.
 */
export function freeGateNumber(
  atlas: Record<string, AtlasEntry>,
  roomId: string,
  own: Record<string, number>,
): number | null {
  const taken = new Set<number>(Object.values(own));
  for (const g of stationGates(atlas, roomId)) if (g.roomId !== roomId) taken.add(g.gate);
  for (let g = 1; g <= MAX_GATE_NUMBER; g++) if (!taken.has(g)) return g;
  return null;
}

/**
 * ⚓🚦 freeGateNumber for a port fitted here and now: the local atlas with
 * the bound room doc's shared atlas folded in around `roomId`
 * (withSharedAtlasOf), since the local atlas keeps only MAX_ENTRIES rooms
 * and a room of this station it has let go may already hold a number.
 */
export function freeGateNumberHere(roomId: string, own: Record<string, number>): number | null {
  return freeGateNumber(atlasAround(roomId), roomId, own);
}

/** The local atlas, with the bound room doc's shared atlas folded in around
 *  `roomId` when one is bound (withSharedAtlasOf). */
function atlasAround(roomId: string): Record<string, AtlasEntry> {
  const doc = sharedDoc && (sharedDoc as { isDestroyed?: boolean }).isDestroyed !== true ? sharedDoc : null;
  return doc ? withSharedAtlasOf(doc, readAtlas(), roomId) : readAtlas();
}

/**
 * ⚓🚦 The number a gate renumbered by hand moves to: the next one from
 * `from` in the direction of `step` (+1 or -1) that no other port of the
 * station holds (the station read as freeGateNumberHere reads it) and no
 * other door of this room (`own`, keyed by door, `doorId` left out). Null
 * when nothing is free that way.
 */
export function steppedGateNumberHere(
  roomId: string,
  own: Record<string, number>,
  doorId: string,
  from: number,
  step: 1 | -1,
): number | null {
  const taken = new Set<number>();
  for (const g of stationGates(atlasAround(roomId), roomId)) if (g.roomId !== roomId) taken.add(g.gate);
  for (const [d, g] of Object.entries(own)) if (d !== doorId) taken.add(g);
  let gate = from + step;
  while (gate >= 1 && gate <= MAX_GATE_NUMBER && taken.has(gate)) gate += step;
  return gate >= 1 && gate <= MAX_GATE_NUMBER ? gate : null;
}

/**
 * ⚓🚦 `atlas` with a room doc's shared atlas folded in, for gate numbering in
 * a room this client may never have visited (a far DOCK's port). Only the
 * station around `roomId` is read: a walk from that room along its door
 * pairings (berths aside), looking each room up in the doc directly, so a
 * doc crowded with other stations' entries cannot push this one's out of
 * reach. A room the local atlas lacks comes from the doc; a known room gains
 * any door pairing it lacks (a newer doc copy's pairings replace ours door by
 * door), and the doc's gates or its word that they are not known, as
 * pullSharedAtlas arbitrates them (docDecidesGates), so the station walk
 * and the numbers taken both see what the far station has published. Peer
 * entries are shape-checked and capped as pullSharedAtlas does. Pure:
 * nothing is written.
 */
export function withSharedAtlasOf(
  doc: Y.Doc,
  atlas: Record<string, AtlasEntry>,
  roomId: string,
): Record<string, AtlasEntry> {
  // No prototype: a room id off the wire such as `constructor` or `__proto__`
  // is a room like any other, never an inherited value read as its entry,
  // and the tombstone of a room so named stands in `out` too.
  const out: Record<string, AtlasEntry> = Object.assign(Object.create(null), atlas);
  const shared = doc.getMap('atlas');
  // 🔧 Rooms known to be taken apart — in the atlas given, or in our stored
  // one (readAtlas leaves them out) — stand as tombstones unless the copy
  // given is newer. Only a newer doc copy of such a room counts below; an
  // older one is gossip from before the job ended.
  // (A copy that brought the module back outranks the very tombstone it
  // names, whatever their stamps: revivesTomb. Of two tombstones at an equal
  // stamp, the later dismantling stands: laterTomb.)
  const gone = new Map<string, AtlasEntry>();
  for (const e of [...Object.values(readStoredAtlas()), ...Object.values(atlas)]) {
    if (e?.dismantledAt === undefined) continue;
    const seen = gone.get(e.roomId);
    if (seen && (seen.lastSeen > e.lastSeen || (seen.lastSeen === e.lastSeen && !laterTomb(e, seen)))) continue;
    gone.set(e.roomId, e);
    const held = out[e.roomId];
    if (!held || (!revivesTomb(held, e) && (held.lastSeen < e.lastSeen
      || (held.lastSeen === e.lastSeen && !laterTomb(held, e))))) {
      out[e.roomId] = { roomId: e.roomId, name: e.name, doors: {}, dismantledAt: e.dismantledAt, lastSeen: e.lastSeen };
    }
  }
  const queued = new Set<string>([roomId]);
  const queue: string[] = [roomId];
  for (let i = 0; i < queue.length && i < MAX_SHARED_SCAN; i++) {
    const rid = queue[i];
    const value = shared.get(rid);
    const tomb = gone.get(rid);
    const stale = isSharedAtlasEntry(value) && !!tomb && !revivesTomb(value, tomb) && tomb.lastSeen >= value.updatedAt;
    if (isSharedAtlasEntry(value) && value.roomId === rid && value.dismantledAt !== undefined) {
      // 🔧 Taken apart: a tombstone, newer than what we hold (or as new as a
      // live copy: a tie goes to the tombstone, as in the pull), joins nothing.
      const held = out[rid];
      if (!held || (!revivesTomb(held, value) && (value.updatedAt > held.lastSeen
        || (value.updatedAt === held.lastSeen && (held.dismantledAt === undefined || laterTomb(value, held)))))) {
        out[rid] = { roomId: rid, name: value.name || 'Module', doors: {}, dismantledAt: value.dismantledAt, lastSeen: value.updatedAt };
      }
    } else if (isSharedAtlasEntry(value) && value.roomId === rid && !stale) {
      const doors: Record<string, AtlasDoor> = {};
      let kept = 0;
      let whole = true;
      for (const [d, door] of Object.entries(value.doors)) {
        if (kept >= MAX_DOORS_PER_ENTRY) { whole = false; break; }
        if (!door || typeof door.targetRoomId !== 'string' || !door.targetRoomId) continue;
        doors[d] = {
          targetSeed: '',
          targetRoomId: door.targetRoomId,
          segments: door.segments,
          farDoor: door.farDoor,
          ...doorGeometry(door, out[rid]?.doors[d]),
          ...(typeof door.transient === 'boolean' ? { transient: door.transient } : {}),
        };
        kept++;
      }
      const gates = value.gates !== undefined ? cleanGates(value.gates) : undefined;
      // 🔧 A tombstone held here is older than this copy (else it is stale,
      // above): the module is back, so the copy stands on its own.
      const prior = out[rid]?.dismantledAt === undefined ? out[rid] : undefined;
      if (!prior) {
        out[rid] = {
          roomId: rid,
          name: value.name || 'Module',
          doors,
          ...(gates ? { gates } : value.gatesUnknown === true ? { gatesUnknown: true as const } : {}),
          // (🪢 And which of its hoses are open: pipes.ts.)
          ...laterWords(value),
          // (Which of those reach goes by where the modules stand, and how big they are.)
          ...(value.dims && { dims: value.dims }),
          ...cupolaSpread(value.cupola && cleanCupola(value.cupola)),
          lastSeen: value.updatedAt,
        };
      } else {
        // A newer doc copy is the room's doors now, as pullSharedAtlas takes
        // it: a door it lacks was removed (keeping it would walk a module no
        // longer in the station). Our seed for a door still paired the same
        // way stays. An older copy only adds pairings we lack; so does a
        // newer one cut short at the door cap.
        const newer = value.updatedAt > prior.lastSeen;
        const withSeeds: Record<string, AtlasDoor> = {};
        for (const [d, door] of Object.entries(doors)) {
          const had = prior.doors[d];
          withSeeds[d] = had && had.targetRoomId === door.targetRoomId ? { ...door, targetSeed: had.targetSeed } : door;
        }
        const merged: AtlasEntry = {
          ...prior,
          doors: newer ? (whole ? withSeeds : { ...prior.doors, ...withSeeds }) : { ...doors, ...prior.doors },
          // ⚡🔋 The later word on its power and its gases, 🪢 and on each of its
          // hoses, whichever copy brings it.
          ...laterWords(prior, value),
          dims: newer ? value.dims ?? prior.dims : prior.dims ?? value.dims,
          ...cupolaSpread(newer ? (value.cupola && cleanCupola(value.cupola)) ?? prior.cupola : prior.cupola ?? (value.cupola && cleanCupola(value.cupola))),
          // (As new as what it took in: of several docs read one after
          // another, an older one's copy does not undo a newer one's.)
          lastSeen: Math.max(prior.lastSeen, value.updatedAt),
        };
        // Gates as pullSharedAtlas takes them: the doc's list, or its word
        // that they are not known, when the doc's copy decides them.
        if ((gates || value.gatesUnknown === true) && docDecidesGates(prior, value.updatedAt)) {
          delete merged.gates;
          delete merged.gateAccess;
          delete merged.gatesUnknown;
          if (gates) {
            merged.gates = gates;
            if (value.gateAccess !== undefined) merged.gateAccess = cleanGateAccess(value.gateAccess, gates);
          } else merged.gatesUnknown = true;
        }
        out[rid] = merged;
      }
    }
    for (const door of Object.values(out[rid]?.doors ?? {})) {
      if (!door || isBerthDoor(door) || queued.has(door.targetRoomId)) continue;
      queued.add(door.targetRoomId);
      queue.push(door.targetRoomId);
    }
  }
  // What the maps see: no room taken apart, and no door naming one.
  return visibleAtlas(out);
}

// ── 🪐 Connected components — what a STATION is ──────────────────────────────
//
// Which rooms make up a station is never stored: a station is the set of
// rooms joined by door pairings. These walks are the one definition of that
// set, shared by the default-station export (defaultStation.atlasForBundle)
// and the station registry (stations.ts), whose records — name, planet,
// orbit — sit on top of these components. Edges are walked both ways — a pairing recorded on
// either side joins the two rooms — and a door may name a room the atlas holds
// no entry for (a neighbour we only heard about); that room still belongs.
// TRANSIENT berths are not structure and join nothing: a visiting ship is not
// part of the station it docks at, and a stale berth left on the station side
// after the ship casts off can never bridge two stations through the ship.
// Both records of a berth count as the berth (berthDoorIds), however the
// other side happens to be flagged, and the atlas writes that down
// (markInferredBerths) so it outlives the flagged record.

/** ⚓ Is this door a visiting ship's berth rather than station structure?
 *  Flagged transient, or a DOCK — exactly two `dock` segments, which dockRules
 *  defines as always transient. The chain test is what catches docks recorded
 *  before the flag existed (persisted, or gossiped by an older client): their
 *  segments always travelled with them. */
export function isBerthDoor(door: Pick<AtlasDoor, 'transient' | 'segments'>): boolean {
  return door.transient === true || isDockChain(door.segments);
}

/**
 * ⚓ Every door record that is part of a berth, as room id → door ids. A
 * pairing is usually recorded on BOTH sides — the station room's door names
 * the ship, the ship's door names the room — and the two records are ONE
 * connection: when either side is a berth (isBerthDoor), so is the other,
 * so a stale or older-client record left unflagged on one side can never
 * join the ship to a station by itself.
 *
 * Records are matched per pair of rooms the way dockRules.findFarDoor finds
 * a connection's far end: a record's `farDoor` is the far room's own key for
 * its door, so a record naming one, or named by one, pairs with exactly that
 * record. Records naming no far door then pair across: a berth with a berth
 * opposite first (one connection flagged at both ends), and only a berth left
 * over with one unflagged record opposite. Whatever is left over is a
 * SEPARATE connection and keeps its own flag — a permanent gangway between
 * the same two rooms still joins them. (pairAtlasRecords does the matching;
 * the station plan's links read the same.)
 */
export function berthDoorIds(atlas: Record<string, AtlasEntry>): Map<string, Set<string>> {
  const berths = new Map<string, Set<string>>();
  const mark = (roomId: string, doorId: string) => {
    if (!berths.has(roomId)) berths.set(roomId, new Set());
    berths.get(roomId)!.add(doorId);
  };
  for (const { owners, sides, partners } of pairAtlasRecords(atlas)) {
    for (const [a, b] of partners) {
      if (isBerthDoor(a.door) || isBerthDoor(b.door)) {
        mark(owners[0], a.doorId);
        mark(owners[1], b.doorId);
      }
    }
    // Every record flagged itself, partnered or not.
    for (const i of [0, 1] as const) {
      for (const r of sides[i]) if (isBerthDoor(r.door)) mark(owners[i], r.doorId);
    }
  }
  return berths;
}

/** 🗺️ One room's record of a connection, as pairAtlasRecords files it. */
interface PairEnd {
  doorId: string;
  door: AtlasDoor;
}

/** 🗺️ The records two rooms hold of the connections between them. */
interface AtlasPair {
  /** The two rooms, sorted. */
  owners: [string, string];
  /** Each room's records naming the other, in `owners` order. */
  sides: [PairEnd[], PairEnd[]];
  /** The two ends of one connection, [owners[0]'s record, owners[1]'s]. */
  partners: Array<[PairEnd, PairEnd]>;
}

/**
 * 🗺️ Every pairing record in the atlas, filed under its (unordered) pair of
 * rooms, with the records that are the two ends of one connection partnered
 * (the matching berthDoorIds describes). Unnamed records the berth rules
 * leave over, unflagged on both sides, pair one for one: they mark no
 * berth, but a record left unpartnered is a connection only its own room
 * wrote down (farOnlyRecords).
 */
function pairAtlasRecords(atlas: Record<string, AtlasEntry>): AtlasPair[] {
  const pairs = new Map<string, AtlasPair>();
  for (const e of Object.values(atlas)) {
    if (!e?.roomId || !e.doors) continue;
    for (const [doorId, door] of Object.entries(e.doors)) {
      if (!door?.targetRoomId) continue;
      const owners: [string, string] = e.roomId < door.targetRoomId
        ? [e.roomId, door.targetRoomId]
        : [door.targetRoomId, e.roomId];
      const key = JSON.stringify(owners);
      let pair = pairs.get(key);
      if (!pair) pairs.set(key, pair = { owners, sides: [[], []], partners: [] });
      pair.sides[owners[0] === e.roomId ? 0 : 1].push({ doorId, door });
    }
  }

  for (const { sides, partners } of pairs.values()) {
    const partnered = new Set<PairEnd>();
    const partner = (i: 0 | 1, mine: PairEnd, theirs: PairEnd) => {
      partnered.add(mine);
      partnered.add(theirs);
      partners.push(i === 0 ? [mine, theirs] : [theirs, mine]);
    };
    // Named: `farDoor` picks out the other end exactly — the record's own
    // name first, else a record opposite naming it.
    for (const i of [0, 1] as const) {
      for (const r of sides[i]) {
        if (partnered.has(r)) continue;
        const open = sides[1 - i].filter((c) => !partnered.has(c));
        const t = open.find((c) => c.doorId === r.door.farDoor) ?? open.find((c) => c.door.farDoor === r.doorId);
        if (t) partner(i, r, t);
      }
    }
    // Unnamed: a berth flagged at both ends is one connection, so berths pair
    // with berths first; only a berth left over (flagged on one side alone)
    // takes one unflagged, unnamed record opposite.
    const loose = (i: number, berth: boolean) =>
      sides[i].filter((r) => r.door.farDoor === undefined && !partnered.has(r) && isBerthDoor(r.door) === berth);
    const [flagged0, flagged1] = [loose(0, true), loose(1, true)];
    for (let k = 0; k < Math.min(flagged0.length, flagged1.length); k++) partner(0, flagged0[k], flagged1[k]);
    for (const i of [0, 1] as const) {
      const unflagged = loose(1 - i, false);
      for (const r of loose(i, true)) {
        const t = unflagged.shift();
        if (!t) break;
        partner(i, r, t);
      }
    }
    // The unflagged rest, one for one.
    const [plain0, plain1] = [loose(0, false), loose(1, false)];
    for (let k = 0; k < Math.min(plain0.length, plain1.length); k++) partner(0, plain0[k], plain1[k]);
  }
  return [...pairs.values()];
}

/**
 * 🗺️ The connections only the far room wrote down: every record naming a
 * room that no record of that room's own partners, matched the way
 * berthDoorIds matches them (pairAtlasRecords), keyed by the room named.
 * One pass over the atlas.
 */
export function farOnlyRecords(
  atlas: Record<string, AtlasEntry>,
): Map<string, Array<{ fromRoomId: string; doorId: string; door: AtlasDoor }>> {
  const out = new Map<string, Array<{ fromRoomId: string; doorId: string; door: AtlasDoor }>>();
  for (const { owners, sides, partners } of pairAtlasRecords(atlas)) {
    if (owners[0] === owners[1]) continue;
    const partnered = new Set<PairEnd>(partners.flat());
    for (const i of [0, 1] as const) {
      for (const r of sides[i]) {
        if (partnered.has(r)) continue;
        const named = owners[1 - i];
        const list = out.get(named) ?? [];
        list.push({ fromRoomId: owners[i], doorId: r.doorId, door: r.door });
        out.set(named, list);
      }
    }
  }
  return out;
}

/** ⚓ One end of a berth: a door of a room. */
export interface BerthEnd {
  roomId: string;
  doorId: string;
}

/** ⚓ A docking as the atlas has it: both rooms' records of it, or the one
 *  record there is and the room it names. */
export type Berth = { both: true; ends: [BerthEnd, BerthEnd] } | { both: false; ends: [BerthEnd]; names: string };

/** ⚓ Every berth in the atlas (berthDoorIds, a docking each). A ship that left
 *  with nobody there to hear of it can leave a record that names it: one that
 *  stands alone. */
export function berthsIn(atlas: Record<string, AtlasEntry>): Berth[] {
  const out: Berth[] = [];
  for (const { owners, sides, partners } of pairAtlasRecords(atlas)) {
    const partnered = new Set<PairEnd>(partners.flat());
    const end = (i: 0 | 1, { doorId }: PairEnd): BerthEnd => ({ roomId: owners[i], doorId });
    for (const [a, b] of partners) if (isBerthDoor(a.door) || isBerthDoor(b.door)) out.push({ both: true, ends: [end(0, a), end(1, b)] });
    for (const i of [0, 1] as const) {
      for (const r of sides[i]) if (!partnered.has(r) && isBerthDoor(r.door)) out.push({ both: false, ends: [end(i, r)], names: owners[1 - i] });
    }
  }
  return out;
}

/** Which modules each of them is joined to for good, door to door: no docked ships. */
export function atlasAdjacency(atlas: Record<string, AtlasEntry>): Map<string, Set<string>> {
  const adjacent = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!adjacent.has(a)) adjacent.set(a, new Set());
    adjacent.get(a)!.add(b);
  };
  const berths = berthDoorIds(atlas);
  for (const e of Object.values(atlas)) {
    if (!e?.roomId || !e.doors) continue;
    const skip = berths.get(e.roomId);
    for (const [doorId, d] of Object.entries(e.doors)) {
      if (!d?.targetRoomId || skip?.has(doorId)) continue;
      link(e.roomId, d.targetRoomId);
      link(d.targetRoomId, e.roomId);
    }
  }
  return adjacent;
}

/** Does the atlas hold an entry of its own for this room? A door can name a
 *  room `constructor` or `__proto__`, and what such a name inherits is no
 *  entry. */
function hasEntry(atlas: Record<string, AtlasEntry>, roomId: string): boolean {
  return Object.prototype.hasOwnProperty.call(atlas, roomId) && !!atlas[roomId];
}

/** The cap counts rooms the atlas holds an entry for; unknown door targets
 *  are still walked (they are bounded by the per-entry door cap), so a room
 *  listing many unknown neighbours cannot crowd a real one out of its
 *  component and split one station into two. */
function walkComponent(
  atlas: Record<string, AtlasEntry>,
  adjacent: Map<string, Set<string>>,
  start: string,
): Set<string> {
  const component = new Set<string>([start]);
  let known = hasEntry(atlas, start) ? 1 : 0;
  const queue = [start];
  while (queue.length > 0) {
    const rid = queue.shift()!;
    for (const next of adjacent.get(rid) ?? []) {
      if (component.has(next)) continue;
      if (hasEntry(atlas, next)) {
        if (known >= MAX_ENTRIES) continue;
        known++;
      }
      component.add(next);
      queue.push(next);
    }
  }
  return component;
}

/** The connected component of `roomId`, capped at the atlas's own size in
 *  known rooms.
 *  Empty when the atlas holds no entry for the room. */
export function atlasComponent(atlas: Record<string, AtlasEntry>, roomId: string): Set<string> {
  if (!roomId || !hasEntry(atlas, roomId)) return new Set();
  return walkComponent(atlas, atlasAdjacency(atlas), roomId);
}

/** Every connected component of the atlas — one per station this install
 *  knows. Only rooms the atlas holds an ENTRY for start a component, so a
 *  door naming an unknown room never invents a station of its own. Order
 *  follows the atlas's entry order; callers that need a stable order sort. */
export function atlasComponents(atlas: Record<string, AtlasEntry>): Set<string>[] {
  const adjacent = atlasAdjacency(atlas);
  const seen = new Set<string>();
  const out: Set<string>[] = [];
  for (const e of Object.values(atlas)) {
    if (!e?.roomId || seen.has(e.roomId)) continue;
    const component = walkComponent(atlas, adjacent, e.roomId);
    for (const rid of component) seen.add(rid);
    out.push(component);
  }
  return out;
}

export interface AtlasPose {
  roomId: string;
  name: string;
  seed?: string;
  /** The module's true tile dims when known (learned by visiting it); absent
   *  for neighbours we've only heard about — the renderer falls back. */
  dims?: { cols: number; rows: number };
  /** 🔭 Its cupola end walls, when known (AtlasEntry.cupola). */
  cupola?: CupolaWall[];
  /** 🛢️☀️ The fuel tanks and solar panels on its outside, when known. */
  tanks?: HullTank[];
  panels?: HullPanel[];
  x: number;
  z: number;
  rotY: number;
  /** Graph distance from the current room (1 = direct neighbor). */
  hops: number;
}

/**
 * BFS the atlas from the current room, composing each hop's pose (the far
 * module's centre + orientation in the CURRENT room's frame) via the same
 * geometry the projections use. Returns every OTHER known module placed in
 * the world — the exterior renders these; the current room's real hull
 * stands at the origin.
 */
export function atlasLayout(currentRoomId: string, maxHops = 10): AtlasPose[] {
  return atlasPoses(readAtlas(), currentRoomId, { liveRoomId: currentRoomId, maxHops })
    .filter((p) => p.roomId !== currentRoomId);
}

/**
 * 🗺️ The same BFS from ANY root room (#192: the holotable draws a station
 * that may not be the one you stand in), the root included at the origin.
 * `liveRoomId` is the room this client stands in: its own doors pose from
 * the live snapshot, every other room's from its harvested wall + lateral.
 * `expand` stops the walk at a room (placed, but its doors not followed) —
 * the holotable places docked ships without walking on through them.
 * `reverse` also follows a pairing recorded only on the far room's side.
 * `berths` (berthDoorIds) are followed only from the rooms every other
 * record reaches, once that walk is done: a module the station's structure
 * joins is posed through it, never through a berth that also names it, and
 * a docked ship through its berth.
 */
/** 🗺️ `record[key]` when the record holds it as its own key, else undefined:
 *  a room or door id off the wire such as `constructor`, `__proto__` or
 *  `toString` names nothing an object merely inherits (an inherited value
 *  read as a room has no doors, and walking them throws). */
export function ownValue<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record !== undefined && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** 🧭 Where a connection from `ownerId` ends: the far module's wall (null when
 *  nobody knows it), how far along that wall, and how far that module reaches
 *  behind it (undefined while its size is not known). */
export interface FarEnd {
  farWall: DoorWall | null;
  farLateral: number;
  farHalf: number | undefined;
}

/** 🧭 The door a record of `ownerId`'s leads to, as the room there has it. */
function farDoorListed(
  atlas: Readonly<Record<string, AtlasEntry>>,
  ownerId: string,
  door: Pick<AtlasDoor, 'targetRoomId' | 'farDoor'>,
): AtlasDoor | undefined {
  // 🔗 farDoor inference (owner's octagon-render fix, 2026-07-19): a
  // record written by a manual INITIATE (far-door dropdown left empty)
  // carries NO farDoor — the pose then falls back to rotY = heading,
  // which inverts that arm's curvature in a ring walk (observed live:
  // seven 18.6 m hops and one 78 m chasm, the scattered-boxes render).
  // But the FAR room's own record pointing back at us NAMES the door —
  // infer it from the graph before composing the hop.
  const doors = ownValue(atlas, door.targetRoomId)?.doors ?? {};
  const id = door.farDoor ?? Object.entries(doors).find(([, r]) => r?.targetRoomId === ownerId)?.[0];
  return id ? ownValue(doors, id) : undefined;
}

/** 🧭 The same, if it leads back and the room there says where it is. That is
 *  the word that counts: `ownerId`'s record keeps a copy from when it was
 *  written, and a module made longer or shorter since has the door elsewhere
 *  along its wall. */
export function farDoorBack(
  atlas: Readonly<Record<string, AtlasEntry>>,
  ownerId: string,
  door: Pick<AtlasDoor, 'targetRoomId' | 'farDoor'>,
): (AtlasDoor & { wall: DoorWall }) | undefined {
  const known = farDoorListed(atlas, ownerId, door);
  return known?.wall && known.targetRoomId === ownerId ? { ...known, wall: known.wall } : undefined;
}

/**
 * 🧭 The far end of a door of `ownerId`'s: by the word of the room there, else
 * by the record, never guessed from the far door's id.
 */
export function farEndOf(
  atlas: Readonly<Record<string, AtlasEntry>>,
  ownerId: string,
  door: Pick<AtlasDoor, 'targetRoomId' | 'farDoor' | 'farWall' | 'farLateral' | 'farDims'>,
): FarEnd {
  const known = farDoorListed(atlas, ownerId, door);
  const own = farDoorBack(atlas, ownerId, door);
  const farWall = own?.wall ?? door.farWall ?? known?.wall ?? null;
  // An id listed on ANOTHER wall is a guess (docking.ts farDoorTakenBy), not
  // this door: its place along its own wall says nothing here.
  const listed = known?.wall === farWall ? known?.lateral : undefined;
  return {
    farWall,
    farLateral: own ? own.lateral ?? 0 : door.farLateral ?? listed ?? 0,
    // 🛑📐 The tube meets the module's TRUE face, so its centre sits this far
    // beyond the tube's end (review, round 8).
    farHalf: farWall ? halfAlongWall(dimsBehind(atlas, door), farWall) : undefined,
  };
}

/** 🛑📐 The size of the module a door leads to: what is known of the module
 *  itself, or else what it was built as. */
export function dimsBehind(
  atlas: Readonly<Record<string, AtlasEntry>>,
  door: Pick<AtlasDoor, 'targetRoomId' | 'farDims'>,
): RoomDims | undefined {
  return ownValue(atlas, door.targetRoomId)?.dims ?? door.farDims;
}

/** 🧭 One hop's pose: the module behind `ownerId`'s door `doorId`, centre and
 *  heading in `ownerId`'s own frame. `liveRoomId`'s doors pose from the live
 *  snapshot; every other room's from its harvested wall + lateral. */
function hopLocal(
  atlas: Record<string, AtlasEntry>,
  ownerId: string,
  doorId: DoorId,
  door: AtlasDoor,
  liveRoomId: string,
): { x: number; z: number; rotY: number } {
  // An unknown far wall (⇒ the hop faces the arrival heading) invents no
  // rotation.
  const { farWall, farLateral, farHalf } = farEndOf(atlas, ownerId, door);
  // The hop's pose in the FROM room's local frame → compose into world.
  // The CURRENT room's own doors use the LIVE pose (slide included); a
  // NEIGHBOUR room's door poses from its harvested wall+lateral, on a module
  // of its own size — this client's snapshot knows nothing about it. Old
  // gossip without geometry falls back to the live-pose path, which is the
  // pre-redo behaviour.
  return ownerId !== liveRoomId && door.wall !== undefined
    ? projectionPoseFromWall(
      door.wall, door.lateral ?? 0, door.segments, farWall, farLateral, farHalf, moduleHalves(ownValue(atlas, ownerId)?.dims),
    )
    : projectionPoseForDoor(doorId, door.segments, farWall, farLateral, farHalf);
}

/** 🧭 Where the tube of a module's door starts, for drawing it from another
 *  room: undefined when the atlas has no wall for the door. */
export function tubeAnchor(entry: Pick<AtlasEntry, 'dims'>, door: Pick<AtlasDoor, 'wall' | 'lateral'>): TubeAnchor | undefined {
  return door.wall !== undefined ? { wall: door.wall, lateral: door.lateral ?? 0, half: moduleHalves(entry.dims) } : undefined;
}

export function atlasPoses(
  atlas: Record<string, AtlasEntry>,
  rootRoomId: string,
  opts: {
    liveRoomId?: string;
    maxHops?: number;
    expand?: (roomId: string) => boolean;
    reverse?: boolean;
    berths?: ReadonlyMap<string, ReadonlySet<string>>;
  } = {},
): AtlasPose[] {
  const maxHops = opts.maxHops ?? 10;
  const currentRoomId = opts.liveRoomId ?? '';
  // Rooms are looked up by their own keys only (ownValue): a door may name
  // a room `constructor` or `__proto__`.
  const root = ownValue(atlas, rootRoomId);
  if (!root) return [];
  const placed = new Map<string, AtlasPose>();
  placed.set(rootRoomId, {
    roomId: rootRoomId,
    name: root.name,
    seed: root.seed,
    dims: root.dims,
    ...cupolaSpread(root.cupola),
    ...outsideSpread(root),
    x: 0, z: 0, rotY: 0, hops: 0,
  });
  const berths = opts.berths;
  const isBerth = (roomId: string, doorId: string) => berths?.get(roomId)?.has(doorId) === true;
  // One BFS from `queue`; `viaBerths` false leaves every berth record out.
  const walk = (queue: string[], viaBerths: boolean) => {
    while (queue.length > 0) {
      const fromId = queue.shift()!;
      const from = placed.get(fromId)!;
      if (from.hops >= maxHops) continue;
      if (opts.expand && fromId !== rootRoomId && !opts.expand(fromId)) continue;
      const entry = ownValue(atlas, fromId);
      if (!entry) continue;
      for (const [doorId, door] of Object.entries(entry.doors ?? {}) as Array<[DoorId, AtlasDoor]>) {
        if (!door || !door.targetRoomId || placed.has(door.targetRoomId)) continue;
        if (!viaBerths && isBerth(fromId, doorId)) continue;
        const local = hopLocal(atlas, fromId, doorId, door, currentRoomId);
        const cos = Math.cos(from.rotY), sin = Math.sin(from.rotY);
        const wx = from.x + local.x * cos + local.z * sin;
        const wz = from.z - local.x * sin + local.z * cos;
        const target = ownValue(atlas, door.targetRoomId);
        placed.set(door.targetRoomId, {
          roomId: door.targetRoomId,
          name: target?.name ?? 'Module',
          seed: target?.seed ?? door.targetSeed,
          dims: dimsBehind(atlas, door),
          ...cupolaSpread(target?.cupola),
          ...outsideSpread(target),
          x: wx,
          z: wz,
          rotY: from.rotY + local.rotY,
          hops: from.hops + 1,
        });
        queue.push(door.targetRoomId);
      }
      // 🗺️ A pairing recorded only on the FAR side (the station grouping counts
      // it, atlasComponent) still joins the two: pose the far room through its
      // own record of the door and invert that hop.
      if (!opts.reverse) continue;
      for (const other of Object.values(atlas)) {
        if (!other?.roomId || placed.has(other.roomId)) continue;
        const back = (Object.entries(other.doors ?? {}) as Array<[DoorId, AtlasDoor]>)
          .find(([doorId, d]) => d?.targetRoomId === fromId && (viaBerths || !isBerth(other.roomId, doorId)));
        if (!back) continue;
        // `from` in the other room's frame: from = other + R(other.rotY)·l.
        const l = hopLocal(atlas, other.roomId, back[0], back[1], currentRoomId);
        const rotY = from.rotY - l.rotY;
        const cos = Math.cos(rotY), sin = Math.sin(rotY);
        placed.set(other.roomId, {
          roomId: other.roomId,
          name: other.name,
          seed: other.seed,
          dims: other.dims,
          ...cupolaSpread(other.cupola),
          ...outsideSpread(other),
          x: from.x - (l.x * cos + l.z * sin),
          z: from.z - (-l.x * sin + l.z * cos),
          rotY,
          hops: from.hops + 1,
        });
        queue.push(other.roomId);
      }
    }
  };
  walk([rootRoomId], berths === undefined);
  // ⚓ Then the berths, from every room placed so far, in the order placed.
  if (berths) walk([...placed.keys()], true);
  return [...placed.values()];
}

// ── 🛰️ Module-overlap guard (#28 doors decouple, slice 2) ────────────────────
//
// The "automatic vestibule connector" (detectChainContact) is a match-to-
// CONNECT probe, NOT an anti-overlap guard — nothing today stops a new module
// being provisioned on top of an existing one. This tests a candidate module's
// footprint against the composed atlas poses. It keys off PORTS / atlas
// geometry (the same poses the exterior renders) — free doors never enter it.

/** 🧭 Where a module of this size stands at the end of a connection from one
 *  of this room's doors. */
export function moduleOnDoor(
  doorId: string,
  c: { segments?: ConnectorSegment[]; farWall?: DoorWall | null; farLateral?: number },
  dims?: { cols: number; rows: number },
): PlacedModule {
  const farWall = c.farWall ?? null;
  const pose = projectionPoseForDoor(doorId, c.segments, farWall, c.farLateral ?? 0, farWall ? halfAlongWall(dims, farWall) : undefined);
  return { ...pose, dims };
}

/** Two modules whose footprints share less than this along an edge stand side
 *  by side: a standard module counts as the uniform 11.8 box. */
const MODULE_SLACK = 0.1;

/** How close a candidate centre must be to an existing module centre to count
 *  as CONNECTING to that berth rather than colliding with a different module —
 *  mirrors detectChainContact's 4.5 m match radius (docking.ts). */
const MODULE_CONNECT_DIST = 4.5;

/** A module on the ground: its middle, its turn, and its size in tiles
 *  (absent: not known, so the default 2×2). */
export interface PlacedModule {
  x: number;
  z: number;
  rotY: number;
  dims?: { cols: number; rows: number };
}

function footprintOf(m: PlacedModule): Array<{ x: number; z: number }> {
  const { halfX, halfZ } = moduleHalves(m.dims);
  return poseFootprint(m, { halfX: halfX - MODULE_SLACK, halfZ: halfZ - MODULE_SLACK });
}

/** Separating-Axis overlap of two modules' floors. Strict separation
 *  (touching faces do NOT count) so flush berths / shared edges read as
 *  clear. Exact at any size and rotation — no inflated-AABB false positives
 *  for the 45° ring modules. */
export function modulesOverlap(a: PlacedModule, b: PlacedModule): boolean {
  const A = footprintOf(a), B = footprintOf(b);
  const axes = [a.rotY, a.rotY + Math.PI / 2, b.rotY, b.rotY + Math.PI / 2];
  const EPS = 1e-3; // flush contact separates cleanly despite fp noise
  for (const ang of axes) {
    // Along a module's own x or z (rotation.y: x → (cos, −sin)).
    const ax = Math.cos(ang), az = -Math.sin(ang);
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
    for (const p of A) { const d = p.x * ax + p.z * az; if (d < aMin) aMin = d; if (d > aMax) aMax = d; }
    for (const p of B) { const d = p.x * ax + p.z * az; if (d < bMin) bMin = d; if (d > bMax) bMax = d; }
    if (aMax <= bMin + EPS || bMax <= aMin + EPS) return false; // found a separating axis
  }
  return true;
}

/**
 * Would a module placed at `candidate` (a pose in the CURRENT room's frame —
 * e.g. projectionPoseForDoor's far-end pose) OVERLAP an existing station
 * module? Returns the clashed module ({roomId, name}) or null.
 *
 * A module within the connect radius of the candidate is the berth being
 * JOINED (skipped — that's a connection, not a collision, and matches
 * detectChainContact's match); a clash is a footprint overlap with a DIFFERENT,
 * farther module, or with the current room's own hull at the origin.
 * 🚏🤖 `joining` names the room the candidate IS (the station's gate keeper
 * docking a known ferry: gateKeeper.ts): then that module alone is skipped,
 * wherever the atlas has it, and every other one clashes however close.
 */
export function moduleOverlapAt(
  currentRoomId: string,
  candidate: PlacedModule,
  opts?: { connectDist?: number; maxHops?: number; joining?: string },
): { roomId: string; name: string } | null {
  if (!currentRoomId) return null;
  const connectDist = opts?.connectDist ?? MODULE_CONNECT_DIST;
  const atlas = readAtlas();
  const modules: Array<PlacedModule & { roomId: string; name: string }> = [
    { roomId: currentRoomId, name: atlas[currentRoomId]?.name ?? 'this module', x: 0, z: 0, rotY: 0, dims: readRoomDims() },
    ...atlasLayout(currentRoomId, opts?.maxHops ?? 8),
  ];
  const joining = opts?.joining;
  for (const mod of modules) {
    const isCurrent = mod.roomId === currentRoomId;
    if (joining !== undefined ? mod.roomId === joining
      : !isCurrent && Math.hypot(mod.x - candidate.x, mod.z - candidate.z) <= connectDist) continue;
    if (modulesOverlap(candidate, mod)) return { roomId: mod.roomId, name: mod.name };
  }
  return null;
}

// ── 🛰️ Shared station atlas — the `atlas` room-doc map (see module header) ───

/** Doc-side entry (plain JSON, keyed by roomId, whole-value LWW). */
interface SharedAtlasEntry {
  roomId: string;
  name: string;
  doors: Record<string, {
    targetRoomId: string;
    /** Present ONLY on a doc's own-room entry (doorsDoc exposes it anyway). */
    targetSeed?: string;
    segments?: ConnectorSegment[];
    farDoor?: string;
    farWall?: DoorWall;
    farLateral?: number;
    farDims?: RoomDims;
    farYawDeg?: 0 | 45;
    /** 🧭 This door's own physical pose — see AtlasDoor. */
    wall?: DoorWall;
    lateral?: number;
    /** ⚓ A transient berth — see AtlasDoor. Sent whenever KNOWN, false
     *  included, so a reader can tell "not a berth" from an older client's
     *  silence. */
    transient?: boolean;
  }>;
  /** 🛑📐 The module's true tile size. PUBLIC by owner ruling — anyone may see
   *  a module's outside: its size, its position and its connections. Only the
   *  SEED (the credential that dials you in) is access-controlled. */
  dims?: { cols: number; rows: number };
  /** 🔭 Cupola end walls (AtlasEntry.cupola). Public like dims: part of
   *  the module's outside. Sent whenever known, empty included, so a newer
   *  copy can say a cupola came off. */
  cupola?: CupolaWall[];
  /** 🛢️☀️ The fuel tanks and solar panels on its outside (AtlasEntry.tanks,
   *  panels). Public likewise. */
  tanks?: HullTank[];
  panels?: HullPanel[];
  /** 🏗️ The modules being built at its doors (AtlasEntry.builds). */
  builds?: BuildNews[];
  /** 🪢 The hoses on its ports (AtlasEntry.hoses). */
  hoses?: HoseWord[];
  /** ⚡ What it uses and makes of power (AtlasEntry.power). */
  power?: PowerNews;
  /** 🔋🌫️ The last word on its hydrogen and its CO₂ (AtlasEntry.hydrogen, co2). */
  hydrogen?: GasWord;
  co2?: GasWord;
  /** ⛏️ …and on whether it is parked among the rocks (AtlasEntry.rocks). */
  rocks?: RocksWord;
  /** ⚓🚦 Dock ports → gate numbers (AtlasEntry.gates). Public layout. */
  gates?: Record<string, number>;
  /** ⚓🚦 Non-open gate access (AtlasEntry.gateAccess). Public: a captain
   *  must know which gates admit them. */
  gateAccess?: Record<string, AtlasGateAccess>;
  /** 🗺️ The module's owner (AtlasEntry.owner), null when known ownerless.
   *  Public: the room doc already shows it to anyone inside. */
  owner?: AtlasOwner | null;
  /** 🔧 The module was taken apart (AtlasEntry.dismantledAt); its doors are
   *  empty. */
  dismantledAt?: number;
  /** 🔧 The tombstone this live copy brought the module back from
   *  (AtlasEntry.revives). */
  revives?: number;
  /** ⚓🚦 Sent without `gates` when the room's gates are not known
   *  (AtlasEntry.gatesUnknown): a newer copy saying so drops ours. Anything
   *  but true is silence. */
  gatesUnknown?: true;
  /** The dial-in credential. Rides only while a door that ACTUALLY EXISTS is
   *  set to public passage — this is the access restriction, and it is
   *  deliberately NOT the same question as "may you see this module". */
  seed?: string;
  updatedAt: number;
}

let sharedDoc: Y.Doc | null = null;
let sharedMap: Y.Map<unknown> | null = null;
let sharedCtx: { roomId: string; isPassagePublic: () => boolean } | null = null;
const sharedListeners = new Set<() => void>();

function sharedAlive(): boolean {
  return sharedDoc !== null
    && (sharedDoc as { isDestroyed?: boolean }).isDestroyed !== true
    && sharedMap !== null;
}

/** Shape guard — doc reads cross the peer trust boundary. */
function isSharedAtlasEntry(value: unknown): value is SharedAtlasEntry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Partial<SharedAtlasEntry>;
  return typeof e.roomId === 'string' && e.roomId.length > 0
    && typeof e.name === 'string'
    && typeof e.doors === 'object' && e.doors !== null
    // Counted with early exit, not Object.keys: that allocates an array of
    // every raw key before the comparison, so a huge peer object still cost
    // O(n) on every notification (review, round 5).
    && !ownKeysExceed(e.doors, MAX_RAW_DOORS_PER_ENTRY)
    // 🕒 `updatedAt` is peer-written and drives merge arbitration (pullSharedAtlas
    // skips on `prior.lastSeen >= value.updatedAt`). Unbounded, a planted
    // far-future stamp wins every future comparison and — before the retention
    // split below — pinned the top of the 64-deep eviction list too (#144).
    // This is a real ingest boundary (the doc is not the store; pullSharedAtlas
    // writes localStorage), so bounding here keeps the stored value stable
    // rather than time-varying. Whatever slack is allowed is the head start an
    // attacker keeps, hence hours rather than days.
    && typeof e.updatedAt === 'number'
    && Number.isFinite(e.updatedAt)
    && e.updatedAt <= Date.now() + MAX_GOSSIP_SKEW_MS
    && (e.seed === undefined || typeof e.seed === 'string')
    // 🛑📐 dims drives GEOMETRY straight into the exterior renderer, and this
    // value came off the wire from a peer. Bounded to the same envelope the
    // room editor enforces, so a hostile or buggy entry degrades to "we don't
    // know this module's size" (the renderer's existing fallback) instead of
    // asking Three.js for a 10-billion-tile hull.
    && (e.dims === undefined || isRoomDims(e.dims))
    // 🔭 Cupola walls feed the renderers too: a short list of wall names.
    && (e.cupola === undefined || isPlainCupola(e.cupola))
    // 🛢️☀️ …and so do fuel tanks and solar panels: cleanTanks and cleanPanels
    // read the items of a short list.
    && [e.tanks, e.panels].every((on) => on === undefined || (Array.isArray(on) && on.length <= SURFACES.length))
    // 🏗️ A short list; cleanNews reads its items.
    && (e.builds === undefined || (Array.isArray(e.builds) && e.builds.length <= MAX_DOORS_PER_ENTRY))
    // 🪢 The same for the hoses on it, and cleanHoses.
    && (e.hoses === undefined || (Array.isArray(e.hoses) && e.hoses.length <= MAX_DOORS_PER_ENTRY))
    // ⚓🚦 Gates ride as plain door-keyed maps, bounded like `doors`, so an
    // oversized peer value never becomes `known` (and never gets stringified).
    && (e.gates === undefined || isPlainGates(e.gates))
    && (e.gateAccess === undefined || isPlainGates(e.gateAccess))
    // 🗺️ An owner is a small object or absent; a malformed one is refused here
    // rather than half-read (cleanAtlasOwner checks its fields).
    && (e.owner === undefined || ownerOf(e.owner) !== undefined)
    // 🔧 When the module was taken apart, and the removal a copy brought it
    // back from: plain times, bounded above like updatedAt. Where stamps tie
    // at that ceiling, laterTomb ranks two tombstones by dismantledAt, so
    // one dated past it would outrank every later removal there, and a copy
    // naming it (revives) could then bring the module back after one.
    && (e.dismantledAt === undefined || isGossipTime(e.dismantledAt))
    && (e.revives === undefined || isGossipTime(e.revives));
}

/** A peer-written time the atlas compares: finite, not negative, and no
 *  further ahead of our clock than a gossip stamp may be. */
function isGossipTime(t: unknown): t is number {
  return typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= Date.now() + MAX_GOSSIP_SKEW_MS;
}

/** 🧭 Wall/lateral drive GEOMETRY straight into the exterior renderer, 🪢 and into
 *  which hoses reach (pipes.ts), and arrive from a peer — exact wall names and a
 *  finite lateral or they are dropped to "unknown" (the renderer's honest
 *  fallback). Same discipline as dims. Preserved from `prior` on a miss so gossip
 *  from an OLD client cannot erase geometry a NEW one already published.
 *  Either vocabulary in, axis labels out — this was compass-only after
 *  the axis rename, so gossiped door geometry was being dropped. */
function doorGeometry(door: SharedAtlasEntry['doors'][string], prior?: AtlasDoor): Pick<AtlasDoor, 'farWall' | 'farLateral' | 'farDims' | 'wall' | 'lateral'> {
  // Bounded like dims (F7): |lateral| ≤ 32 covers the largest room's wall run;
  // outside it, keep what we knew.
  // (What was known of the FAR end was of the room that the door led to then.)
  const far = prior?.targetRoomId === door.targetRoomId ? prior : undefined;
  const okLateral = (v: unknown): number | undefined => (Number.isFinite(v) && Math.abs(v as number) <= 32 ? (v as number) : undefined);
  return {
    farWall: normalizeWall(door.farWall) ?? far?.farWall,
    farLateral: okLateral(door.farLateral) ?? far?.farLateral,
    ...(isRoomDims(door.farDims) && { farDims: door.farDims }),
    wall: normalizeWall(door.wall) ?? prior?.wall,
    lateral: okLateral(door.lateral) ?? prior?.lateral,
  };
}

/** `{ owner }` when the owner is known (an owner or null), else nothing. */
function ownerSpread(owner: AtlasOwner | null | undefined): { owner?: AtlasOwner | null } {
  return owner !== undefined ? { owner } : {};
}

/** True once `obj` has more than `limit` own keys — stops counting there, so
 *  an oversized peer object is never enumerated past the bound. */
function ownKeysExceed(obj: object, limit: number): boolean {
  let n = 0;
  for (const k in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    if (++n > limit) return true;
  }
  return false;
}

/** 🔭 A gossiped cupola list: none, one wall, or the two ends of one axis
 *  (x-/x+ or y-/y+), the only pair a module can have. */
function isPlainCupola(v: unknown): v is CupolaWall[] {
  return Array.isArray(v) && v.length <= 2
    && v.every((w, i) => (CUPOLA_WALLS as readonly unknown[]).includes(w) && v.indexOf(w) === i)
    && (v.length < 2 || (v[0] as string)[0] === (v[1] as string)[0]);
}

/** 🔭 A cupola list copied out of whatever produced it, held to what
 *  isPlainCupola accepts: a cross-axis pair keeps its first wall. */
function cleanCupola(walls: readonly CupolaWall[]): CupolaWall[] {
  const out = walls.filter((w, i) => CUPOLA_WALLS.includes(w) && walls.indexOf(w) === i).slice(0, 2);
  return out.length === 2 && out[0][0] !== out[1][0] ? [out[0]] : out;
}

/** `{ cupola }` when the cupola walls are known (empty included), else nothing. */
function cupolaSpread(cupola: readonly CupolaWall[] | undefined): { cupola?: CupolaWall[] } {
  return cupola !== undefined ? { cupola: [...cupola] } : {};
}

/** `{ tanks }` when the fuel tanks outside are known (none included), and
 *  `{ panels }` when the solar panels are, as far as they make sense. A side
 *  has one of the two: where a tank is, a panel told of there is old news. A
 *  game that knows of tanks alone (v0.59.0) can have built over it, and says
 *  nothing of that. */
function outsideSpread({ tanks, panels }: { tanks?: readonly HullTank[]; panels?: readonly HullPanel[] } = {}): { tanks?: HullTank[]; panels?: HullPanel[] } {
  const [t, p] = [tanks && cleanTanks(tanks), panels && cleanPanels(panels)];
  return { ...(t && { tanks: t }), ...(p && { panels: p.filter(({ side }) => !t?.some((tank) => tank.side === side)) }) };
}

/** Does this copy of a module that still stands not know of the tanks or the
 *  panels on it, when the other does? */
const lacksOutside = (copy: { dismantledAt?: number; tanks?: unknown; panels?: unknown }, other: { tanks?: unknown; panels?: unknown }): boolean =>
  copy.dismantledAt === undefined && ((copy.tanks === undefined && other.tanks !== undefined) || (copy.panels === undefined && other.panels !== undefined));

/** `{ builds }` when what is being built there is known (nothing included),
 *  as much of it as makes sense; else nothing. */
function buildsSpread(builds: readonly BuildNews[] | undefined): { builds?: BuildNews[] } {
  return builds !== undefined ? { builds: cleanNews(builds) } : {};
}
/** 🪢 The same for the hoses on it: without those dated further ahead than any honest clock, which nobody's later word would ever replace. */
const heardHoses = (hoses: unknown): HoseWord[] => cleanHoses(hoses).filter(({ at }) => isGossipTime(at));
function hosesSpread(hoses: readonly HoseWord[] | undefined): { hoses?: HoseWord[] } {
  return hoses !== undefined ? { hoses: heardHoses(hoses) } : {};
}

/** ⚡ A module's power as a peer or the store has it. (One dated further ahead
 *  than any honest clock counts as the oldest there is, or no later word of
 *  the module's own would ever replace it.) */
function heardPower(news: unknown): PowerNews | undefined {
  const power = cleanPower(news);
  if (!power || power.at === undefined || isGossipTime(power.at)) return power;
  const { at: _, ...undated } = power;
  return undated;
}

/** 🔋🌫️ …and the last word on one of its gases, likewise. */
export function heardGas(news: unknown): GasWord | undefined {
  const word = cleanWord(news);
  return word && isGossipTime(word.at) ? word : undefined;
}

/** Longest location id the atlas keeps from gossip (the longest there is, `adrift:belt-ring/…:0`, has
 *  half as many characters). */
const MAX_PLACE_ID = 96;

/** ⛏️ …and on whether it is parked among the rocks. */
function heardRocks(news: unknown): RocksWord | undefined {
  if (typeof news !== 'object' || news === null) return undefined;
  const { site, at } = news as { site?: unknown; at?: unknown };
  if (site !== null && (typeof site !== 'string' || site === '' || site.length > MAX_PLACE_ID)) return undefined;
  return isGossipTime(at) ? { site, at } : undefined;
}

/** What a copy of a module says of itself that keeps a date of its own. */
interface DatedWords {
  power?: unknown;
  hydrogen?: unknown;
  co2?: unknown;
  rocks?: unknown;
  /** 🪢 (Each of these has one of its own.) */
  hoses?: unknown;
  /** …and when that copy was made, here or in a shared atlas. */
  lastSeen?: number;
  updatedAt?: number;
}

/** …as much of it as makes sense. */
type DatedNews = Pick<AtlasEntry, 'power' | 'hydrogen' | 'co2' | 'rocks' | 'hoses'>;
const GASES = ['hydrogen', 'co2'] as const;

const madeAt = ({ updatedAt, lastSeen = 0 }: DatedWords): number => updatedAt ?? lastSeen;
/** 🪢 Of what two copies of a module say of the hoses on it, the later, hose by hose (hoseLine.ts laterHoses): nothing where neither copy knows. */
function hosesOf(ours: DatedWords = {}, theirs: DatedWords = {}): HoseWord[] | undefined {
  const [a, b] = [ours, theirs].map(({ hoses }) => (hoses === undefined ? undefined : heardHoses(hoses)));
  const [ourTime, theirTime] = [madeAt(ours), madeAt(theirs)];
  return ourTime >= theirTime ? laterHoses(a, ourTime, b) : laterHoses(b, theirTime, a);
}

/** ⚡🔋⛏️ Of what one or two copies of a module say of its power, of each of its gases,
 *  and of whether it is parked among the rocks, the later that makes sense, `ours` where neither is; nothing where
 *  neither copy knows. */
function laterWords(ours: DatedWords | undefined, theirs?: DatedWords): DatedNews {
  const words: DatedNews = {};
  const power = laterPower(heardPower(ours?.power), heardPower(theirs?.power));
  if (power) words.power = power;
  for (const gas of GASES) {
    const word = laterWord(heardGas(ours?.[gas]), heardGas(theirs?.[gas]));
    if (word) words[gas] = word;
  }
  const rocks = laterWord(heardRocks(ours?.rocks), heardRocks(theirs?.rocks));
  if (rocks) words.rocks = rocks;
  const hoses = hosesOf(ours, theirs);
  if (hoses) words.hoses = hoses;
  return words;
}

/** Our copy of a module takes such a word where the other copy has a later one.
 *  True: it did. */
function takeLaterWords(entry: AtlasEntry, theirs: DatedWords | undefined): boolean {
  const power = heardPower(theirs?.power);
  let took = laterPower(entry.power, power) !== entry.power;
  if (took) entry.power = power;
  for (const gas of GASES) {
    const word = heardGas(theirs?.[gas]);
    if (laterWord(entry[gas], word) === entry[gas]) continue;
    entry[gas] = word;
    took = true;
  }
  const rocks = heardRocks(theirs?.rocks);
  if (laterWord(entry.rocks, rocks) !== entry.rocks) {
    entry.rocks = rocks;
    took = true;
  }
  // (🪢 Hose by hose, and nothing is taken out: what is on it at all goes with the copy itself, and with the room's own records.)
  const hoses = theirs?.hoses === undefined ? entry.hoses : laterHoses(entry.hoses, madeAt(entry), heardHoses(theirs.hoses));
  if (JSON.stringify(hoses) !== JSON.stringify(entry.hoses)) {
    entry.hoses = hoses;
    took = true;
  }
  return took;
}

/** ⛏️ Where among the rocks a module is, as just found inside it: the word we have where that says the
 *  same, else later than it. (Of one that nobody ever said was there, there is nothing to take back.) */
function rocksFound(site: string | null, known: RocksWord | undefined): RocksWord | undefined {
  if ((known?.site ?? null) === site) return known;
  const now = Date.now();
  return { site, at: Math.min(Math.max(now, (known?.at ?? 0) + 1), now + MAX_GOSSIP_SKEW_MS) };
}

/** ⚡ A module's power as just found inside it: as old as the word we have
 *  where that says the same, else later than it. (Who is in it has to be said
 *  again from time to time, or it no longer counts: air.ts.) */
function powerFound(found: PowerNews, known: PowerNews | undefined): PowerNews {
  const said = ({ at: _, shoreOff = [], air, ...rest }: PowerNews): string => JSON.stringify([
    [...shoreOff].sort(), air && [air.builtIn, air.oxygen, air.scrubs, air.plants, air.players],
    Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);
  const now = Date.now();
  if (known?.at !== undefined && said(known) === said(found) && !(found.air?.players && playersToTell(known.at, now))) return known;
  return { ...found, at: Math.min(Math.max(now, (known?.at ?? 0) + 1), now + MAX_GOSSIP_SKEW_MS) };
}

/** 🚪 Where tubes and docks meet a module's hull: its own paired doors, and
 *  the walls its neighbours' records end at (all there is to go by before
 *  anyone has been inside). */
export function joinedDoorsOf(atlas: Readonly<Record<string, AtlasEntry>>, roomId: string): Array<{ wall: DoorWall; lateral: number }> {
  const at = new Map<string, { wall: DoorWall; lateral: number }>();
  const add = (wall: DoorWall | undefined, lateral = 0) => {
    if (wall) at.set(`${wall} ${lateral.toFixed(1)}`, { wall, lateral });
  };
  for (const door of Object.values(ownValue(atlas, roomId)?.doors ?? {})) if (door) add(door.wall, door.lateral);
  for (const [id, entry] of Object.entries(atlas)) {
    for (const door of Object.values(entry.doors ?? {})) {
      if (door?.targetRoomId === roomId && !farDoorBack(atlas, id, door)) add(door.farWall, door.farLateral);
    }
  }
  return [...at.values()];
}

/**
 * Bind (or re-bind) the shared atlas to a room doc — main.ts T0 seam, beside
 * the games/furniture/casino bindings. Pulls immediately, pushes what this
 * client already knows, and re-pulls on every doc change.
 */
export function bindStationAtlasDoc(
  doc: Y.Doc,
  ctx: { roomId: string; isPassagePublic: () => boolean },
): void {
  sharedDoc = doc;
  sharedCtx = ctx;
  sharedMap = doc.getMap('atlas');
  sharedMap.observe(() => {
    pullSharedAtlas();
    // Copy + isolate (the furnitureDoc guard): renders must not kill the rest.
    for (const listener of [...sharedListeners]) {
      try {
        listener();
      } catch (err) {
        console.error('[atlas] shared listener threw during doc notify:', err);
      }
    }
  });
  pullSharedAtlas();
  pushAtlasToDoc();
}

/** Fires after every shared-atlas pull (main rebuilds an active exterior). */
export function subscribeSharedAtlas(listener: () => void): () => void {
  sharedListeners.add(listener);
  return () => sharedListeners.delete(listener);
}

/** Doc → localStorage. Never erases a locally-earned seed. */
function pullSharedAtlas(): void {
  if (!sharedAlive()) return;
  const atlas = readStoredAtlas();
  markInferredBerths(atlas); // before any entry is replaced, as in harvestIntoAtlas
  let changed = false;
  for (const [rid, value] of sharedMap!.entries()) {
    if (!isSharedAtlasEntry(value) || value.roomId !== rid) continue;
    // Our own entry only: what a room named `constructor` or `__proto__`
    // inherits has no doors, and reading it as a prior entry threw.
    const prior = hasEntry(atlas, rid) ? atlas[rid] : undefined;
    // Compared against what the value NORMALIZES to — the count of VALID
    // records, capped — never its raw key count: a stored 64 against a raw
    // 100, or a stored 1 against 100 malformed keys plus one valid, would
    // re-process the same entry on every notification (review, rounds 3–4).
    // The raw object is bounded by isSharedAtlasEntry, so this pass is too.
    let incoming = 0;
    for (const door of Object.values(value.doors)) {
      if (door && typeof door.targetRoomId === 'string' && door.targetRoomId) incoming++;
      if (incoming >= MAX_DOORS_PER_ENTRY) break;
    }
    // 🛰️ A BUNDLED prior (seedAtlasDefaults) never wins this comparison: it is
    // second-hand build data at `lastSeen: 0`, and 0 is a legitimate gossip
    // stamp — the #144 repair republishes a corrected legacy entry at
    // `updatedAt: 0`, which the `>=` below would otherwise let the bundle
    // outrank when the door counts tie, leaving the flag stuck forever
    // (review of #156, round 3). Any valid shared record replaces it.
    // 🔧 A tombstone of ours has no doors, yet it outranks any older copy:
    // the module was taken apart after that copy was written. And an
    // incoming tombstone is not outranked by a stub, however fresh: a door
    // naming the room is no news about the room itself. At an equal stamp
    // the tombstone wins either way (pushAtlasToDoc publishes it at a tie:
    // over a copy stamped at the six-hour ceiling it can do no better), and
    // of two tombstones, the later dismantling (laterTomb).
    const stub = Object.keys(prior?.doors ?? {}).length === 0 && prior?.localSeenAt === undefined;
    // 🔧 A copy that brought the module back outranks the tombstone it names,
    // whichever of the two we hold.
    if (prior && revivesTomb(prior, value)) continue;
    if (prior
      && !prior.bundled
      && !revivesTomb(value, prior)
      && prior.lastSeen >= value.updatedAt
      && (prior.dismantledAt !== undefined
        ? prior.lastSeen > value.updatedAt || !laterTomb(value, prior)
        : value.dismantledAt !== undefined
          ? !stub && prior.lastSeen > value.updatedAt
          : Object.keys(prior.doors).length >= incoming)) {
      // ⚓🚦 Our copy stands, but one harvested by an older build carries no
      // gates: take the doc's, and the access that rides with them, on their
      // own, so gate numbering sees them; or the doc's word that they are not
      // known (a port with no number yet), as docDecidesGates would. Not when
      // ours says the room's gates are not known: the doc's older list is
      // what that drops.
      if (prior.gates === undefined && !prior.gatesUnknown) {
        if (value.gates !== undefined && isPlainGates(value.gates)) {
          prior.gates = cleanGates(value.gates);
          if (value.gateAccess !== undefined && isPlainGates(value.gateAccess)) {
            prior.gateAccess = cleanGateAccess(value.gateAccess, prior.gates);
          }
          changed = true;
        } else if (value.gatesUnknown === true) {
          prior.gatesUnknown = true;
          delete prior.gateAccess;
          changed = true;
        }
      }
      // 🗺️ Likewise an owner our copy never learned (an older build's
      // harvest), or the name and key it lacks for the same owner.
      const owner = prior.owner === undefined ? ownerOf(value.owner) : withOwnerDetails(prior.owner, ownerOf(value.owner));
      if (owner !== undefined && !sameOwner(owner, prior.owner)) {
        prior.owner = owner;
        changed = true;
      }
      // 🔭 …and cupola walls our copy never learned (an older build's harvest).
      if (prior.cupola === undefined && value.cupola !== undefined && prior.dismantledAt === undefined) {
        prior.cupola = cleanCupola(value.cupola);
        changed = true;
      }
      // ⚡🔋 …and a later word on its power or one of its gases, however old the
      // rest of that copy.
      if (prior.dismantledAt === undefined && takeLaterWords(prior, value)) changed = true;
      // 🛢️☀️ …and the fuel tanks and solar panels on it.
      if (lacksOutside(prior, value)) {
        Object.assign(prior, outsideSpread({ ...value, ...outsideSpread(prior) }));
        changed = true;
      }
      continue;
    }
    const doors: Record<string, AtlasDoor> = {};
    let kept = 0;
    for (const [d, door] of Object.entries(value.dismantledAt !== undefined ? {} : value.doors)) {
      // Bounded (MAX_DOORS_PER_ENTRY): a room cannot honestly have more
      // pairings than doorsDoc reads back, so past the cap the rest is dropped,
      // deterministically, in entry order.
      if (kept >= MAX_DOORS_PER_ENTRY) break;
      if (!door || typeof door.targetRoomId !== 'string' || !door.targetRoomId) continue;
      doors[d] = {
        targetSeed: door.targetSeed ?? prior?.doors[d]?.targetSeed ?? '',
        targetRoomId: door.targetRoomId,
        segments: door.segments,
        farDoor: door.farDoor,
        ...doorGeometry(door, prior?.doors[d]),
        farYawDeg: door.farYawDeg,
        // A berth flag is exactly true or false. Anything else is an older
        // client's silence, and silence must not erase what we knew: keep the
        // prior value while the door still leads to the same room (review of
        // #171 — legacy gossip was clearing markers and re-merging stations).
        ...(typeof door.transient === 'boolean'
          ? { transient: door.transient }
          : prior?.doors[d]?.targetRoomId === door.targetRoomId
            && typeof prior?.doors[d]?.transient === 'boolean'
            ? { transient: prior.doors[d].transient }
            : {}),
      };
      kept++;
    }
    // ⚠️ This REBUILDS the entry rather than merging into it, so every field
    // must be named explicitly or it is destroyed. `dims` was not, which meant
    // a size learned by actually visiting a room was wiped the moment any peer
    // gossiped an entry for it. Prefer the incoming value, fall back to what we
    // already knew, and never regress to undefined.
    // ⚓🚦 Gates are peer-written: cleaned and capped. They follow recency, not
    // the door count that may have let an older copy in here: a copy no newer
    // than ours replaces nothing we know of them, our word that they are not
    // known included. Silence (an older client) keeps what we knew, like dims;
    // a newer copy saying they are not known drops our list.
    const docGates = docDecidesGates(prior, value.updatedAt);
    const listed = docGates && value.gates !== undefined && isPlainGates(value.gates)
      ? cleanGates(value.gates)
      : undefined;
    // 🏗️ …and of what is being built, and of the fuel tanks and solar panels
    // outside, the later word stands likewise: an older copy its doors let in
    // here brings no ended build back, and no tank that was taken off.
    const later = <T>(theirs: T | undefined, ours: T | undefined): T | undefined =>
      (docIsLater(prior, value.updatedAt) ? theirs ?? ours : ours ?? theirs);
    const gatesUnknown = !listed && ((docGates && value.gatesUnknown === true) || prior?.gatesUnknown === true);
    atlas[rid] = {
      roomId: rid,
      name: value.name || prior?.name || 'Module',
      seed: value.seed ?? prior?.seed,
      dims: value.dims ?? prior?.dims,
      // 🔭 Silence (an older client) keeps what we knew, like dims.
      ...cupolaSpread(value.cupola !== undefined ? cleanCupola(value.cupola) : prior?.cupola),
      ...(value.dismantledAt === undefined
        ? {
          ...outsideSpread({ tanks: later(value.tanks, prior?.tanks), panels: later(value.panels, prior?.panels) }),
          ...buildsSpread(later(value.builds, prior?.builds)),
          ...laterWords(prior, value),
        }
        : {}),
      doors,
      ...(listed ? { gates: listed } : !gatesUnknown && prior?.gates ? { gates: prior.gates } : {}),
      // Access rides with the gates it belongs to: a publisher that sent
      // gates sent every non-open access, so absent here means all open.
      ...(listed
        ? (value.gateAccess !== undefined && isPlainGates(value.gateAccess)
          ? { gateAccess: cleanGateAccess(value.gateAccess, listed) }
          : {})
        : !gatesUnknown && prior?.gateAccess ? { gateAccess: prior.gateAccess } : {}),
      ...(gatesUnknown ? { gatesUnknown: true as const } : {}),
      // 🗺️ Peer-written and checked; silence keeps what we knew, and so does
      // a copy naming the same owner without the name or key we knew.
      // (null: the publisher saw the room ownerless — that clears ours.)
      ...ownerSpread(ownerOf(value.owner) !== undefined ? withOwnerDetails(ownerOf(value.owner), prior?.owner) : prior?.owner),
      // 🔧 A newer copy saying the module was taken apart: the tombstone, and
      // no doors (a tombstone joins nothing, whatever its writer sent). Still
      // gone after this install took it apart: still its own to keep.
      ...(value.dismantledAt !== undefined ? { dismantledAt: value.dismantledAt } : {}),
      ...(value.dismantledAt !== undefined && prior?.dismantledAt !== undefined && prior.dismantledHere
        ? { dismantledHere: true as const }
        : {}),
      // A live copy keeps naming the tombstone it, or the copy it replaces,
      // brought the module back from.
      ...(value.dismantledAt === undefined
        ? value.revives !== undefined
          ? { revives: value.revives }
          : prior?.dismantledAt === undefined && prior?.revives !== undefined ? { revives: prior.revives } : {}
        : {}),
      lastSeen: Math.max(value.updatedAt, prior?.lastSeen ?? 0),
      // Gossip is SECOND-hand and must never mint local recency: stamping it
      // here would let one peer's station sweep outrank every room the player
      // actually walked through (#144). Carry a prior stamp forward when we
      // have one — that room was visited — and otherwise leave it absent, which
      // is what marks this entry gossip-only for eviction.
      localSeenAt: prior?.localSeenAt,
    };
    changed = true;
  }
  if (changed) writeAtlas(atlas);
}

/** ⚓ A doc entry with a berth flag added wherever it has none and our entry
 *  holds `transient: true` for the same door to the same room, or null when
 *  there is nothing to add. Nothing else in the doc's copy changes. */
function withBerthFlags(known: SharedAtlasEntry, entry: AtlasEntry): SharedAtlasEntry | null {
  let doors: SharedAtlasEntry['doors'] | null = null;
  for (const [id, door] of Object.entries(known.doors)) {
    const mine = entry.doors[id];
    if (!door || typeof door.transient === 'boolean' || mine?.transient !== true) continue;
    if (typeof door.targetRoomId !== 'string' || door.targetRoomId !== mine.targetRoomId) continue;
    doors ??= { ...known.doors };
    doors[id] = { ...door, transient: true };
  }
  return doors ? { ...known, doors } : null;
}

/**
 * localStorage → doc (called after every harvest). Gossip carries geometry +
 * names; SEEDS DO NOT TRAVEL — except the doc's own-room entry (see header).
 * Content-compared (stamp excluded) so re-joins don't churn the doc.
 */
export function pushAtlasToDoc(): void {
  saveUnsavedTombs();
  if (!sharedAlive() || !sharedCtx) return;
  const ctx = sharedCtx;
  const atlas = readStoredAtlas();
  sharedDoc!.transact(() => {
    for (const entry of Object.values(atlas)) {
      const isOwn = entry.roomId === ctx.roomId;
      const doorIds = Object.keys(entry.doors) as DoorId[];
      // Stubs add no geometry; ⚓🚦 one that knows a room's gates still has
      // something to carry.
      // 🔧 A tombstone (a module taken apart) has no doors and still travels.
      if (!isOwn && doorIds.length === 0 && entry.gates === undefined && !entry.gatesUnknown
        && entry.dismantledAt === undefined) continue;
      // 🛰️ Never publish what this install never observed: an entry the
      // build's bundled default station wrote (seedAtlasDefaults) would reach
      // every room we join as if we had seen it. The room we are standing in
      // included — until a harvest of its SYNCED replica rebuilds the entry,
      // it is still second-hand. (A repaired legacy stamp is a different
      // case: that entry WAS observed, and #144 republishes it at 0 so honest
      // gossip outranks it.)
      if (entry.bundled) continue;
      const existing = sharedMap!.get(entry.roomId);
      const known = isSharedAtlasEntry(existing) ? existing : null;
      // 🔧 Between a tombstone and a live copy, the tombstone wins a tie, as
      // the pull and withSharedAtlasOf rank them: over a copy stamped at the
      // six-hour ceiling, dismantleInAtlas can only tie it, and the module
      // must still come off. Between two tombstones, the later dismantling
      // wins a tie (laterTomb).
      // A copy that brought the module back outranks the tombstone it names,
      // whatever their stamps (revivesTomb).
      const knownAsNew = !!known && !revivesTomb(entry, known) && (revivesTomb(known, entry)
        || (entry.dismantledAt !== undefined && (known.dismantledAt === undefined || laterTomb(entry, known))
          ? known.updatedAt > entry.lastSeen
          : known.updatedAt >= entry.lastSeen));
      // ⚓🚦 A doc copy with no gate state (an older client's, or a stub)
      // gains what we know of the gates, a list or that they are not known,
      // even when it is otherwise as new as ours: its own doors are kept, and
      // only the gate state is added. (Live copies only: a module taken apart
      // has no gates to give or take.)
      const onlyGates = !!known && !isOwn && (entry.gates !== undefined || entry.gatesUnknown === true)
        && known.gates === undefined
        && known.gatesUnknown !== true
        && entry.dismantledAt === undefined && known.dismantledAt === undefined
        && knownAsNew
        && Object.keys(known.doors).length >= doorIds.length;
      // (A tombstone there as new as ours stands whatever doors ours has: the
      // module came off after ours was written.)
      if (known && !isOwn && !onlyGates
        && knownAsNew
        && (known.dismantledAt !== undefined || Object.keys(known.doors).length >= doorIds.length)) {
        // The doc's copy is at least as new as ours, so ours stays unsent,
        // except for a berth we know and that copy has no flag for (an
        // inferred berth is written down, markInferredBerths). That flag goes
        // onto the DOC's copy, its geometry untouched, so a client joining
        // after the ship casts off still reads the stale end as a berth.
        // 🗺️ An owner we know and that copy lacks (an older client's) goes
        // onto it the same way, and so do the name and key we know for the
        // owner it names. (Not onto a tombstone: no map shows its owner, and
        // the write would only race a copy that brings it back.)
        const flagged = withBerthFlags(known, entry);
        const docOwner = ownerOf(known.owner);
        const owner = docOwner === undefined ? entry.owner : withOwnerDetails(docOwner, entry.owner);
        const owned = known.dismantledAt === undefined && owner !== undefined && !sameOwner(owner, docOwner);
        // 🔭 …and so do cupola walls we know and that copy lacks.
        const domed = known.dismantledAt === undefined && known.cupola === undefined && entry.cupola !== undefined;
        // 🛢️☀️ …and the fuel tanks and solar panels.
        const fitted = lacksOutside(known, entry);
        // ⚡🔋 …and a later word on its power or one of its gases, wherever we
        // heard it.
        const words = laterWords(known, entry);
        const powered = known.dismantledAt === undefined && JSON.stringify(words) !== JSON.stringify(laterWords(known));
        if (flagged || owned || domed || fitted || powered) {
          sharedMap!.set(entry.roomId, {
            ...(flagged ?? known),
            ...(owned ? { owner } : {}),
            ...(domed ? cupolaSpread(entry.cupola) : {}),
            ...(fitted ? outsideSpread({ ...entry, ...outsideSpread(known) }) : {}),
            ...(powered ? words : {}),
            updatedAt: Math.min(known.updatedAt + 1, Date.now() + MAX_GOSSIP_SKEW_MS),
          });
        }
        continue;
      }
      const doors: SharedAtlasEntry['doors'] = {};
      for (const d of doorIds) {
        const door = entry.doors[d];
        if (!door || !door.targetRoomId) continue;
        doors[d] = {
          targetRoomId: door.targetRoomId,
          segments: door.segments,
          farDoor: door.farDoor,
          farWall: door.farWall,
          farLateral: door.farLateral,
          ...(door.farDims && { farDims: door.farDims }),
          farYawDeg: door.farYawDeg,
          wall: door.wall,
          lateral: door.lateral,
          // Known either way ⇒ published either way; unknown stays unsent.
          ...(typeof door.transient === 'boolean' ? { transient: door.transient } : {}),
          // 🔑 A door's seed travels whatever the posture, so it travels with
          // the route alone: a docked module's pass carries its members' node
          // cards, and a public room's audience gets no contact key out of it
          // (#231 P6b, #272 review round 12; the room's own seed below, too).
          ...(isOwn && door.targetSeed ? { targetSeed: seedWithoutCards(door.targetSeed) } : {}),
        };
      }
      const rec: SharedAtlasEntry = {
        roomId: entry.roomId,
        name: onlyGates ? known!.name : entry.name,
        // (With 171's inferred berth flags applied, as the skip path does.)
        doors: onlyGates ? (withBerthFlags(known!, entry)?.doors ?? known!.doors) : doors,
        ...(onlyGates && known!.dims ? { dims: known!.dims } : {}),
        // 🛑📐 Size travels with the connection graph. Without this a peer
        // renders every module it has not personally visited at the fallback
        // size, so the station's shape was only ever right for rooms you had
        // walked through yourself.
        ...(!onlyGates && entry.dims ? { dims: entry.dims } : {}),
        // 🔭 Cupolas travel with the size, so every atlas map draws them.
        ...cupolaSpread(onlyGates ? known!.cupola : entry.cupola),
        // 🛢️☀️🏗️ The fuel tanks and solar panels outside, and what is being
        // built there, for the station's other computers: the doc's own word of
        // them where that is as new as ours.
        ...outsideSpread(!isOwn && knownAsNew ? { ...outsideSpread(entry), ...outsideSpread(known) } : entry),
        ...buildsSpread(!isOwn && knownAsNew ? known!.builds ?? entry.builds : entry.builds),
        ...laterWords(entry, known ?? undefined),
        // (🪢 In the room itself its own records are the last word on its hoses.)
        ...(isOwn && entry.hoses ? hosesSpread(entry.hoses) : {}),
        // ⚓🚦 Gates travel with the layout, so a board or an arriving ship in
        // any room of the station knows every gate.
        ...(entry.gates ? { gates: entry.gates } : entry.gatesUnknown ? { gatesUnknown: true as const } : {}),
        ...(entry.gates && entry.gateAccess && Object.keys(entry.gateAccess).length > 0
          ? { gateAccess: entry.gateAccess }
          : {}),
        // 🗺️ The owner travels with the layout (the holotable's atlas card).
        // A doc copy that keeps its own gains the name and key we know for
        // that same owner, as in the skip above.
        ...ownerSpread(onlyGates && known!.owner !== undefined ? withOwnerDetails(ownerOf(known!.owner), entry.owner) : entry.owner),
        // 🔧 The module was taken apart: the tombstone travels like the layout.
        ...(entry.dismantledAt !== undefined ? { dismantledAt: entry.dismantledAt } : {}),
        // …and so does the one a copy brought it back from.
        ...(entry.dismantledAt === undefined && entry.revives !== undefined ? { revives: entry.revives } : {}),
        // 🧭 F5 (redo review): MONOTONIC, not just lastSeen. A corrective
        // re-push with the same second's stamp would lose the LWW tie against
        // the poisoned entry it is correcting (pull skips on >=); bumping past
        // the known stamp guarantees a content change always propagates.
        // 🕒 Clamped to the SAME ceiling the ingest guard enforces. The `+1`
        // monotonic bump (F5) exists so a corrective re-push always outranks
        // the record it corrects, but unclamped it can land one millisecond
        // past the bound — and then our own isSharedAtlasEntry, and every peer
        // on a similar clock, refuses the record we just wrote. A writer must
        // never emit what its own reader rejects.
        //
        // ⚠️ Accepted degradation, stated precisely — an earlier version of
        // this comment claimed it "self-resolves", which is wrong.
        //
        // When `known.updatedAt` is AT the ceiling, the clamp returns that same
        // value, so the record we publish ties instead of out-ranking. A peer
        // already holding the boundary-stamped entry then skips it
        // (`prior.lastSeen >= value.updatedAt`, same door count) and our
        // correction does not reach them. It is not lost: once our clock passes
        // the stamp, `known.updatedAt + 1` fits under the ceiling again and the
        // correction propagates — but only at the NEXT push, and pushes are
        // event-driven (join, door change), never on a timer. Time passing
        // alone changes nothing.
        //
        // Reaching this needs an existing record stamped a full 6h into our
        // future, which an honest clock does not produce; it is the adversarial
        // and badly-skewed edge. Publishing a record no peer can ingest would
        // be worse, and the ceiling cannot be beaten from below — bounding the
        // stamp, out-ranking an adversary sitting at the bound, and having
        // peers accept the result are not simultaneously satisfiable. A
        // scheduled retry at the moment the ceiling clears would close it; that
        // is a timer this module does not currently own.
        updatedAt: Math.min(
          known ? Math.max(entry.lastSeen, known.updatedAt + 1) : entry.lastSeen,
          Date.now() + MAX_GOSSIP_SKEW_MS,
        ),
      };
      // 🔑 The seed travels only while passage is public — and then with every
      // member's node card struck (#231 P6b, #272 review round 11): the stored
      // seed may be a pass minted while the room was private, cards and all,
      // and a public room's audience gets routes, never contact keys. The
      // pull writes the doc's copy back over the stored seed, which only the
      // helm uses, to fly here; passes are minted from the live member hints,
      // never from it, so nothing is lost with the cards.
      if (isOwn && entry.seed && ctx.isPassagePublic()) rec.seed = seedWithoutCards(entry.seed);
      if (known
        && JSON.stringify({ ...known, updatedAt: 0 }) === JSON.stringify({ ...rec, updatedAt: 0 })) continue;
      sharedMap!.set(entry.roomId, rec);
    }
  });
}
